import { FastifyReply, FastifyRequest } from 'fastify';
import { PaymentProviderRegistry, GlobalFiatProviderRegistry, isPlaceholderAccountName } from '@kudi/payment-providers';
import { ReceiptGenerator } from '@kudi/receipts';
import { GlobalFiatCurrency, KYCTier, WithdrawalStatus } from '@kudi/types';
import { validateCryptoAddress } from '@kudi/chains-core';
import { LedgerService } from '../../services/ledgerService';
import { RateService } from '../../services/rateService';
import { ChainRegistryService } from '../../services/chainRegistryService';
import { getFeeConfig, extractFiatFeeFromGrossNGN, calculateCryptoFeeUSDC } from '../../services/feeConfigService';
import { errorResponse, successResponse } from '../../utils/response';
import { verifyPin, generateReference } from '../../utils/hash';
import { getAuthenticatedUser } from '../../utils/authGuards';
import { buildDailyLimitCheck, buildSingleLimitCheck, formatDailyLimitMessage, formatSingleLimitMessage, parseDailyLimitError } from '../../utils/dailyLimits';
import { SolanaListener, SelfCustodyProvider, resolveGasPaymentMode } from '@kudi/chains';
import { prisma } from '@kudi/database';
import { apiConfig } from '@kudi/config';
import { ethers } from 'ethers';

export class PayoutController {
  constructor(
    private paymentRegistry: PaymentProviderRegistry,
    private ledgerService: LedgerService,
    private rateService: RateService,
    private chainRegistryService?: ChainRegistryService,
    private globalFiatRegistry?: GlobalFiatProviderRegistry
  ) { }

  public resolveAccount = async (request: FastifyRequest, reply: FastifyReply) => {
    const { accountNumber, bankCode } = request.body as { accountNumber: string; bankCode: string };
    const cleanAccount = String(accountNumber || '').replace(/\D/g, '');
    const cleanBankCode = String(bankCode || '').trim();
    if (cleanAccount.length !== 10 || !cleanBankCode) {
      return reply.status(400).send(errorResponse('INVALID_ACCOUNT_INPUT', 'A 10-digit account number and bank code are required', 400));
    }

    try {
      const resolution = await this.paymentRegistry.resolveAccountWithFailover(cleanAccount, cleanBankCode);
      if (resolution?.accountName && !isPlaceholderAccountName(resolution.accountName)) {
        return successResponse({
          ...resolution,
          accountName: resolution.accountName.trim()
        });
      }
      throw new Error('Provider returned invalid or empty account name');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[PayoutController] resolveAccount failed across providers: ${msg}`);
      return reply.status(400).send(
        errorResponse(
          'ACCOUNT_RESOLUTION_FAILED',
          'Could not verify this account number with the selected bank. Please double-check and try again.',
          400
        )
      );
    }
  };

  public listBanks = async (request: FastifyRequest, reply: FastifyReply) => {
    const activeProvider = this.paymentRegistry.getActiveProvider();
    const banks = await activeProvider.listSupportedBanks();
    return successResponse({ provider: activeProvider.id, banks });
  };

  public spendToBank = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { pin, amountUSDC, bankCode, accountNumber, accountName, narration } = request.body as {
      userId?: string;
      pin?: string;
      amountUSDC: number;
      bankCode: string;
      accountNumber: string;
      accountName: string;
      narration?: string;
    };

    const userId = authUser?.userId;
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }
    const user = this.ledgerService.getUser(userId);
    if (!verifyPin(pin || '', user?.pinHash)) {
      return reply.status(401).send(errorResponse('INVALID_PIN', 'Incorrect transaction PIN entered', 401));
    }

    const currentRate = this.rateService.getCurrentRate();
    const tier = user?.kycTier || KYCTier.UNVERIFIED;
    const feeCfg = await getFeeConfig();
    const dailyLimit = { ...buildDailyLimitCheck(tier, amountUSDC, currentRate), sourceType: 'BANK_PAYOUT' };
    const grossAmountNGN = dailyLimit.amountNGN;
    const { feeNGN, netAmountNGN: amountNGN } = extractFiatFeeFromGrossNGN(grossAmountNGN, feeCfg);

    const singleLimitCheck = buildSingleLimitCheck(tier, grossAmountNGN);
    if (singleLimitCheck.singleLimitNGN <= 0 || singleLimitCheck.amountNGN > singleLimitCheck.singleLimitNGN) {
      return reply.status(403).send(errorResponse(
        'SINGLE_LIMIT_EXCEEDED',
        formatSingleLimitMessage(singleLimitCheck.amountNGN, singleLimitCheck.singleLimitNGN, tier),
        403
      ));
    }
    if (amountNGN <= 0) {
      return reply.status(400).send(errorResponse('AMOUNT_TOO_SMALL', `Payout amount must exceed the ₦${feeNGN} withdrawal fee`));
    }

    const reference = generateReference('KUDI_SPEND');

    // On-demand USDC transfer from User's Privy Deposit Wallet to Kudi Treasury
    const userWallets = this.ledgerService.getUserWallets(userId) || [];
    const preferredWallet = userWallets.find((w) => w.chain === 'solana') || userWallets[0];
    const privyWalletId = preferredWallet?.privyWalletId || (preferredWallet?.metadata?.privyWalletId as string | undefined);

    let onChainTxHash: string | undefined;
    // Platform fee is deducted on-chain (user wallet -> treasury) inside sendCrypto.
    // Only book it in the ledger when that send actually succeeded.
    let onChainFeeUSDC = 0;
    if (privyWalletId && preferredWallet) {
      const chain = preferredWallet.chain === 'solana' ? 'solana' : 'monad';
      const treasuryAddress = chain === 'solana' ? apiConfig.KUDI_TREASURY_SOLANA_ADDRESS : apiConfig.KUDI_TREASURY_EVM_ADDRESS;
      if (treasuryAddress) {
        try {
          const selfCustody = new SelfCustodyProvider();
          const sendRes = await selfCustody.sendCrypto({
            treasuryWalletId: privyWalletId,
            fromAddress: preferredWallet.address,
            depositWalletId: preferredWallet.address,
            toAddress: treasuryAddress,
            amountUSDC,
            chain: chain as 'solana' | 'monad',
            gasPaymentMode: 'PRIVY_SPONSOR',
            idempotencyKey: reference,
            feeUSDC: apiConfig.USDC_FEE
          });
          onChainTxHash = sendRes.txHash;
          onChainFeeUSDC = apiConfig.USDC_FEE ?? 0.01;
          console.log(`[PayoutController] 🏦 On-demand wallet transfer to treasury submitted: ${onChainTxHash} (${amountUSDC} USDC)`);
        } catch (err: unknown) {
          console.warn(`[PayoutController] ⚠️ On-demand wallet transfer to treasury warning/fallback:`, err instanceof Error ? err.message : err);
        }
      }
    }

    let newBalance: number;
    try {
      newBalance = await this.ledgerService.debitBalanceAtomic({
        userId,
        amountUSDC: amountUSDC + onChainFeeUSDC,
        reference,
        type: 'SPEND_DEBIT',
        metadata: {
          title: 'Bank Payout',
          subtitle: `${accountName || 'Bank Transfer'} (${accountNumber || ''})`,
          amountNGN,
          feeNGN,
          exchangeRateNGN: currentRate,
          recipientBankCode: bankCode,
          onChainTxHash,
          feeUSDC: onChainFeeUSDC
        },
        dailyLimit
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.startsWith('INSUFFICIENT_BALANCE:')) {
        const available = Number(message.split(':')[1] || 0);
        return reply
          .status(400)
          .send(errorResponse('INSUFFICIENT_BALANCE', `Requested spend ${amountUSDC} USDC exceeds balance ${available} USDC`));
      }
      const limitError = parseDailyLimitError(message);
      if (limitError) {
        return reply.status(403).send(errorResponse(
          'DAILY_LIMIT_EXCEEDED',
          formatDailyLimitMessage(limitError.amountNGN, limitError.spentTodayNGN, limitError.limitNGN, tier),
          403
        ));
      }
      return reply.status(500).send(errorResponse('BALANCE_DEBIT_FAILED', message, 500));
    }

    try {
      const transferRes = await this.paymentRegistry.initiateTransferWithFailover({
        reference,
        amountNGN,
        bankCode,
        accountNumber,
        accountName,
        narration
      });

      const spendRecord = {
        reference,
        userId,
        amountUSDC: amountUSDC.toFixed(2),
        exchangeRateNGN: currentRate,
        amountNGN,
        recipientBankCode: bankCode,
        recipientAccountNumber: accountNumber,
        recipientAccountName: accountName,
        payoutProvider: transferRes.provider,
        providerReference: transferRes.providerReference,
        status: transferRes.status,
        onChainTxHash,
        timestamp: new Date().toISOString()
      };

      this.ledgerService.recordSpend(reference, spendRecord);

      return successResponse({
        ...spendRecord,
        newBalanceUSDC: newBalance.toFixed(2)
      });
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      await this.ledgerService.releaseSpendLimitEntry(reference, 'PAYOUT_FAILED');
      await this.ledgerService.creditBalanceAtomic({
        userId,
        amountUSDC: amountUSDC + onChainFeeUSDC,
        reference: `rev_${reference}`,
        type: 'DEPOSIT_CREDIT',
        metadata: {
          reference,
          reason: 'PAYOUT_FAILED',
          type: 'SPEND_REVERSAL',
          title: 'Bank Payout Reversal',
          subtitle: 'Restored to Balance',
          feeUSDC: onChainFeeUSDC
        }
      });
      return reply
        .status(500)
        .send(errorResponse('PAYOUT_FAILED_REVERSED', `Payout failed: ${errorMessage}. Balance has been restored.`, 500));
    }
  };

  public spendToUser = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { toHandle, amountUSDC, pin } = request.body as {
      fromUserId?: string;
      toHandle: string;
      amountUSDC: number;
      pin?: string;
    };

    const fromUserId = authUser?.userId;
    if (!fromUserId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }
    const sender = this.ledgerService.getUser(fromUserId);
    if (!verifyPin(pin || '', sender?.pinHash)) {
      return reply.status(401).send(errorResponse('INVALID_PIN', 'Incorrect transaction PIN entered', 401));
    }

    // Resolve recipient
    let recipient = this.ledgerService.findUserByPrivyOrEmail(toHandle, toHandle, toHandle);
    if (!recipient) {
      // Find by ID prefix or create recipient user for demo
      recipient = this.ledgerService.getUser(toHandle) || this.ledgerService.registerUser(`usr_handle_${toHandle}`, undefined, `${toHandle}@kudi.app`);
    }

    const transferRate = this.rateService.getCurrentRate();
    const transferTier = sender?.kycTier || KYCTier.UNVERIFIED;
    const transferDailyLimit = { ...buildDailyLimitCheck(transferTier, amountUSDC, transferRate), sourceType: 'INTER_APP_TRANSFER' };
    const transferSingleLimitCheck = buildSingleLimitCheck(transferTier, transferDailyLimit.amountNGN);
    if (transferSingleLimitCheck.singleLimitNGN <= 0 || transferSingleLimitCheck.amountNGN > transferSingleLimitCheck.singleLimitNGN) {
      return reply.status(403).send(errorResponse(
        'SINGLE_LIMIT_EXCEEDED',
        formatSingleLimitMessage(transferSingleLimitCheck.amountNGN, transferSingleLimitCheck.singleLimitNGN, transferTier),
        403
      ));
    }
    const reference = generateReference('KUDI_TRANSFER');
    let newSenderBalance: number;
    try {
      newSenderBalance = await this.ledgerService.debitBalanceAtomic({
        userId: fromUserId,
        amountUSDC,
        reference,
        type: 'SPEND_DEBIT',
        metadata: {
          title: `Transfer to ${toHandle}`,
          subtitle: 'Kudi Inter-App Transfer',
          toUserId: recipient.id,
          amountNGN: transferDailyLimit.amountNGN,
          exchangeRateNGN: transferRate
        },
        dailyLimit: transferDailyLimit
      });
      await this.ledgerService.creditBalanceAtomic({
        userId: recipient.id,
        amountUSDC,
        reference: `rec_${reference}`,
        type: 'DEPOSIT_CREDIT',
        metadata: {
          title: 'Inter-App Transfer Received',
          subtitle: 'Kudi Transfer',
          fromUserId
        }
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.startsWith('INSUFFICIENT_BALANCE:')) {
        const available = Number(message.split(':')[1] || 0);
        return reply.status(400).send(errorResponse('INSUFFICIENT_BALANCE', `Insufficient balance. Available: ${available} USDC`));
      }
      const limitError = parseDailyLimitError(message);
      if (limitError) {
        return reply.status(403).send(errorResponse(
          'DAILY_LIMIT_EXCEEDED',
          formatDailyLimitMessage(limitError.amountNGN, limitError.spentTodayNGN, limitError.limitNGN, transferTier),
          403
        ));
      }
      return reply.status(500).send(errorResponse('TRANSFER_FAILED', message, 500));
    }

    this.ledgerService.recordTransaction({
      fromUserId,
      toUserId: recipient.id,
      amount: amountUSDC.toFixed(2),
      currency: 'USDC',
      reference,
      timestamp: new Date().toISOString(),
      metadata: {
        title: `Transfer to ${toHandle}`,
        subtitle: 'Kudi Inter-App Transfer',
        type: 'SPEND_INTER_APP'
      }
    });

    return successResponse({
      reference,
      recipientId: recipient.id,
      amountUSDC: amountUSDC.toFixed(2),
      newBalanceUSDC: newSenderBalance.toFixed(2)
    }, 'Inter-app transfer successful');
  };

  public spendOnChain = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { pin, amountUSDC, toAddress, chain, feeUSDC: requestedFeeUSDC } = request.body as {
      userId?: string;
      pin?: string;
      amountUSDC: number | string;
      toAddress: string;
      chain: string;
      feeUSDC?: number;
    };
    const numAmountUSDC = typeof amountUSDC === 'number' ? amountUSDC : parseFloat(String(amountUSDC || 0)) || 0;
    const feeCfg = await getFeeConfig();
    const feeUSDC = calculateCryptoFeeUSDC(numAmountUSDC, chain, feeCfg);

    // 1. PIN verification
    const userId = authUser?.userId;
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }
    const user = this.ledgerService.getUser(userId);
    if (!verifyPin(pin || '', user?.pinHash)) {
      return reply.status(401).send(errorResponse('INVALID_PIN', 'Incorrect transaction PIN entered', 401));
    }

    // 1b. Chain registry gating — reject disabled/unknown chains before any funds move
    const requestedChain = typeof chain === 'string' ? chain.trim().toLowerCase() : '';
    const chainCfg = this.chainRegistryService
      ? await this.chainRegistryService.getChainById(requestedChain)
      : undefined;
    if (this.chainRegistryService && (!chainCfg || !chainCfg.enabled || !chainCfg.withdrawalsEnabled)) {
      return reply.status(400).send(
        errorResponse('CHAIN_DISABLED', `"${chain}" withdrawals are currently disabled`, 400)
      );
    }
    const canonicalChain = chainCfg?.id || requestedChain;

    // 2. Address format validation — before any funds move
    const validationChain = chainCfg
      ? (chainCfg.type === 'SOLANA' ? 'solana' : 'evm')
      : canonicalChain;
    if (!validateCryptoAddress(toAddress, validationChain)) {
      return reply.status(400).send(
        errorResponse('INVALID_ADDRESS', `The address "${toAddress}" is not a valid ${canonicalChain} address.`, 400)
      );
    }

    // 3. Minimum send guard
    if (numAmountUSDC < 1.0) {
      return reply.status(400).send(
        errorResponse('BELOW_MINIMUM', 'Minimum crypto send is 1.00 USDC.', 400)
      );
    }

    // 4. Self-send guard — block sending to own deposit address
    const userWallets = this.ledgerService.getUserWallets(userId) || [];
    const isSelfSend = userWallets.some((w) => w.address.toLowerCase() === toAddress.toLowerCase());
    if (isSelfSend) {
      return reply.status(400).send(
        errorResponse('SELF_SEND_BLOCKED', 'You cannot send crypto to your own Kudi deposit address.', 400)
      );
    }

    // 6. Create withdrawal record + optimistic debit.
    // Crypto/onchain sends are exempt from KYC daily limits — only NGN/fiat rails are capped.
    const reference = generateReference('KUDI_ONCHAIN');
    let withdrawal;
    try {
      withdrawal = await this.ledgerService.createWithdrawal({
        reference,
        userId,
        amountUSDC: numAmountUSDC,
        feeUSDC,
        toAddress,
        chain: canonicalChain
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.startsWith('INSUFFICIENT_BALANCE:')) {
        const available = Number(message.split(':')[1] || 0);
        return reply.status(400).send(
          errorResponse('INSUFFICIENT_BALANCE', `Insufficient balance. Available: ${available.toFixed(2)} USDC`, 400)
        );
      }
      return reply.status(500).send(errorResponse('WITHDRAWAL_CREATE_FAILED', message, 500));
    }

    // 7. Worker picks up the durable DB withdrawal record asynchronously.
    console.log(`[PayoutController] 📤 Crypto withdrawal persisted: ${reference} | ${numAmountUSDC} USDC → ${toAddress.slice(0, 8)}... on ${canonicalChain}`);

    return successResponse({
      reference: withdrawal.reference,
      status: WithdrawalStatus.PENDING,
      chain: canonicalChain,
      toAddress,
      amountUSDC: numAmountUSDC.toFixed(2),
      feeUSDC,
      totalDebitUSDC: (numAmountUSDC + feeUSDC).toFixed(2),
      newBalanceUSDC: (await this.ledgerService.getBalanceAsync(userId)).toFixed(2),
      message: 'Your crypto send is being broadcast to the network. Check status using the reference.'
    }, 'Crypto send initiated');
  };

  public sponsorOnChainTransfer = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { userId, walletId, asset, toAddress, amount, chain } = request.body as {
      userId?: string;
      walletId: string;
      asset: string;
      toAddress: string;
      amount: number | string;
      chain: 'solana' | 'monad' | 'stellar';
    };

    const numAmount = typeof amount === 'number' ? amount : parseFloat(String(amount || 0)) || 0;

    // 1. PIN verification
    const pin = (request.body as any)?.pin as string | undefined;
    if (!pin) {
      return reply.status(401).send(errorResponse('INVALID_PIN', 'Transaction PIN is required', 401));
    }

    const userIdFromAuth = authUser?.userId as string;
    if (!userIdFromAuth) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }
    if (userIdFromAuth !== userId) {
      return reply.status(403).send(errorResponse('FORBIDDEN', 'User ID does not match authenticated user', 403));
    }
    const user = this.ledgerService.getUser(userIdFromAuth);
    if (!user || !verifyPin(pin, user.pinHash)) {
      return reply.status(401).send(errorResponse('INVALID_PIN', 'Incorrect transaction PIN entered', 401));
    }

    // 2. Address format validation — before any funds move
    if (!validateCryptoAddress(toAddress, chain)) {
      return reply.status(400).send(
        errorResponse('INVALID_ADDRESS', `The address "${toAddress}" is not a valid ${chain} address.`, 400)
      );
    }

    // 3. Minimum send guard
    if (numAmount < 1.0) {
      return reply.status(400).send(
        errorResponse('BELOW_MINIMUM', 'Minimum crypto send is 1.00 USDC.', 400)
      );
    }

    // 4. Self-send guard — block sending to own deposit address
    const userWallets = this.ledgerService.getUserWallets(userIdFromAuth) || [];
    const isSelfSend = userWallets.some((w) => w.address.toLowerCase() === toAddress.toLowerCase());
    if (isSelfSend) {
      return reply.status(400).send(
        errorResponse('SELF_SEND_BLOCKED', 'You cannot send crypto to your own Kudi deposit address.', 400)
      );
    }

    // 5. Sponsored on-chain transfer using the appropriate provider
    let txHash: string | undefined;
    let status: 'processing' | 'completed' | 'failed' = 'processing';

    try {
      if (chain === 'solana') {
        const solanaProvider = (request.server as any).providers.solana;
        const sendRes = await solanaProvider.sendCrypto({
          gasPaymentMode: 'PRIVY_SPONSOR',
          treasuryWalletId: walletId,
          fromAddress: userWallets[0]?.address || '',
          toAddress,
          amountUSDC: numAmount,
          chain: 'solana',
          idempotencyKey: generateReference('KUDI_SPONSOR'),
          feeUSDC: apiConfig.USDC_FEE,
        });
        txHash = sendRes.txHash;
        status = 'completed';
      } else if (chain === 'monad') {
        const alchemyProvider = (request.server as any).providers.alchemy as any;
        const prepareRes = await alchemyProvider.prepareSponsoredTransfer({
          gasPaymentMode: 'PRIVY_SPONSOR',
          toAddress,
          amount: numAmount.toString(),
          chainId: 10143, // monad chain ID
          tokenAddress: apiConfig.USDC_MINT_ADDRESS,
        });
        // Sign via Privy
        const privySignRes = await (request.server as any).providers.privy.signTransaction({
          type: prepareRes.requestType,
          request: prepareRes.signatureRequest,
        } as any);
        const sendRes = await alchemyProvider.sendPreparedCalls({
          signatureRequests: [{ signatureRequest: privySignRes }],
        } as any);
        if (sendRes.txHash) {
          txHash = sendRes.txHash;
          status = 'completed';
        }
      } else if (chain === 'stellar') {
        const stellarProvider = (request.server as any).providers.stellar as any;
        const baseTx = stellarProvider.buildBaseTransaction(toAddress, numAmount.toString());
        const signedXdr = await stellarProvider.signBaseTransaction({
          network: 'public',
          baseOperations: baseTx.baseOperations,
        } as any);
        const feeBumpRes = await stellarProvider.signFeeBumpTransaction(signedXdr.xdr);
        const submitRes = await stellarProvider.submitFeeBumpTransaction(feeBumpRes.xdr);
        txHash = submitRes.hash;
        status = 'completed';
      }
    } catch (err: unknown) {
      console.warn(`[PayoutController] ⚠️ Sponsored transfer error:`, err instanceof Error ? err.message : err);
      status = 'failed';
      txHash = undefined;
    }

    // 6. Record transfer in DB with TransferMetadata for idempotency
    const reference = generateReference('KUDI_SPONSOR_TRANSFER');
    try {
      await prisma.transfer.create({
        data: {
          userId: userIdFromAuth,
          walletId,
          asset,
          toAddress,
          amount: numAmount,
          status,
          txHash,
        },
      });
      await prisma.transferMetadata.create({
        data: {
          userId: userIdFromAuth,
          signingProvider: user?.privyUserId ? 'privy' : 'metaMask',
          walletId,
          asset,
          toAddress,
          amount: numAmount,
          type: 'SPONSORED_TRANSFER',
          fee: apiConfig.USDC_FEE ?? 0.001,
          txHash: txHash ? txHash : undefined,
          status: status as string,
        } as any,
      });
    } catch (dbErr: unknown) {
      console.warn('[PayoutController] ⚠️ DB record creation warning:', dbErr instanceof Error ? dbErr.message : String(dbErr));
      // Continue even if DB recording fails - the tx may still have been sent
    }

    return successResponse({
      txHash,
      status,
      amount: numAmount,
      asset,
      chain,
    }, 'Sponsored on-chain transfer initiated');
  };

  public getCryptoWithdrawalStatus = async (request: FastifyRequest, reply: FastifyReply) => {
    const { reference } = request.params as { reference: string };
    const withdrawal = await this.ledgerService.getWithdrawalAsync(reference);
    if (!withdrawal) {
      return reply.status(404).send(errorResponse('NOT_FOUND', `No withdrawal found for reference: ${reference}`, 404));
    }
    return successResponse(withdrawal);
  };

  public getReceipt = async (request: FastifyRequest, reply: FastifyReply) => {
    const { reference } = request.params as { reference: string };
    const spend = this.ledgerService.getSpend(reference);
    if (!spend) {
      return reply.status(404).send(errorResponse('NOT_FOUND', 'Receipt not found', 404));
    }

    const html = ReceiptGenerator.generateHTML({
      reference: spend.reference,
      timestamp: spend.timestamp,
      amountUSDC: spend.amountUSDC,
      exchangeRateNGN: spend.exchangeRateNGN,
      amountNGN: spend.amountNGN,
      feeNGN: spend.feeNGN ?? 0,
      recipientBank: spend.recipientBankCode === '058' ? 'GTBank' : spend.recipientBankCode,
      recipientAccountNumber: spend.recipientAccountNumber,
      recipientAccountName: spend.recipientAccountName,
      payoutProvider: spend.payoutProvider,
      status: spend.status
    });

    return reply.type('text/html').send(html);
  };

  public cashout = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const body = request.body as {
      userId?: string;
      pin?: string;
      amountUSDC: number;
      walletAddress: string;
      type: 'CRYPTO' | 'NGN_PAYOUT';
      bankCode?: string;
      accountNumber?: string;
      accountName?: string;
      payoutProvider?: 'squad' | 'bachs';
    };

    const userId = authUser?.userId;
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    if (!body.amountUSDC || body.amountUSDC < 0.1) {
      return reply.status(400).send(errorResponse('INVALID_AMOUNT', 'Minimum cashout amount is 0.1 USDC', 400));
    }

    if (body.type === 'NGN_PAYOUT' && (!body.bankCode || !body.accountNumber || !body.accountName)) {
      return reply.status(400).send(errorResponse('INVALID_PAYOUT_DETAILS', 'Bank code, account number, and account name are required for NGN payout', 400));
    }

    const user = this.ledgerService.getUser(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    if (!verifyPin(body.pin || '', user.pinHash)) {
      return reply.status(401).send(errorResponse('INVALID_PIN', 'Incorrect transaction PIN', 401));
    }

    // Verify wallet ownership
    const userWallets = this.ledgerService.getUserWallets(userId) || [];
    const wallet = userWallets.find(w => w.address.toLowerCase() === body.walletAddress.toLowerCase());
    if (!wallet) {
      return reply.status(400).send(errorResponse('WALLET_NOT_FOUND', 'Deposit wallet not found for user', 400));
    }

    const privyWalletId = wallet.privyWalletId || (wallet.metadata?.privyWalletId as string | undefined);
    if (!privyWalletId) {
      return reply.status(400).send(errorResponse('SELF_CUSTODY', 'Cannot cashout from self-custody wallet. Use external wallet.', 400));
    }

    // Check on-chain balance
    const chain = wallet.chain === 'solana' ? 'solana' : 'monad';
    const listener = new SolanaListener({
      rpcUrl: apiConfig.SOLANA_RPC_URL,
      rpcUrlFallback: apiConfig.SOLANA_RPC_URL_FALLBACK,
      usdcMintAddress: apiConfig.USDC_MINT_ADDRESS
    });
    let availableUSDC: number;
    if (chain === 'solana') {
      availableUSDC = await listener.getSolanaUSDCBalance(body.walletAddress);
    } else {
      // Monad/EVM: real ERC-20 AUSD balance check via ethers.
      const ERC20_BALANCE_ABI = [
        'function balanceOf(address account) view returns (uint256)',
        'function decimals() view returns (uint8)'
      ];
      try {
        const provider = new ethers.JsonRpcProvider(apiConfig.MONAD_RPC_URL);
        const token = new ethers.Contract(apiConfig.AUSD_TOKEN_ADDRESS, ERC20_BALANCE_ABI, provider);
        const [rawBalance, decimals] = await Promise.all([
          token.balanceOf(body.walletAddress),
          token.decimals().catch(() => 6)
        ]);
        availableUSDC = Number(ethers.formatUnits(rawBalance, decimals));
      } catch (evmErr: any) {
        console.warn('[PayoutController] EVM AUSD balance check failed:', evmErr?.message || evmErr);
        // Conservative guard: fail closed in production; otherwise proceed
        // through the normal insufficient-balance guard with a zero balance.
        if (apiConfig.NODE_ENV === 'production') {
          return reply.status(503).send(errorResponse('BALANCE_CHECK_UNAVAILABLE', 'On-chain balance verification unavailable, try again later', 503));
        }
        availableUSDC = 0;
      }
    }
    if (availableUSDC < body.amountUSDC) {
      return reply.status(400).send(errorResponse('INSUFFICIENT_BALANCE', `On-chain balance insufficient. Available: ${availableUSDC} USDC`, 400));
    }

    const reference = generateReference('KUDI_CASHOUT');
    const gasMode = apiConfig.GAS_PAYMENT_MODE || 'PRIVY_SPONSOR';
    const selfCustody = new SelfCustodyProvider();

    try {
      const treasuryAddress = chain === 'solana' ? apiConfig.KUDI_TREASURY_SOLANA_ADDRESS : apiConfig.KUDI_TREASURY_EVM_ADDRESS;
      if (!treasuryAddress) {
        return reply.status(500).send(errorResponse('CONFIG_ERROR', 'Treasury address not configured', 500));
      }

      // Build and send USDC transfer from deposit wallet to treasury
      const { txHash } = await selfCustody.sendCrypto({
        treasuryWalletId: privyWalletId,
        depositWalletId: body.walletAddress,
        toAddress: treasuryAddress,
        amountUSDC: body.amountUSDC,
        chain: chain as 'solana' | 'monad',
        gasPaymentMode: (gasMode === 'TREASURY_FEE_PAYER' ? 'TREASURY_FEE_PAYER' : 'PRIVY_SPONSOR'),
        idempotencyKey: reference,
        feeUSDC: apiConfig.USDC_FEE,
        feePayerAddress: treasuryAddress // NEW: treasury pays fees
      });

      // Wait for confirmation
      const confirmed = await selfCustody.waitForConfirmation(txHash, chain);
      if (!confirmed) {
        throw new Error(`Cashout transaction not confirmed: ${txHash}`);
      }

      // Deduct amount + platform fee from the user's balance.
      // sendCrypto always adds a fee transfer (sender -> treasury) regardless of
      // gas payment mode — the old 0.001 TREASURY_FEE_PAYER-only guess drifted
      // from the actual fee and left the ledger inflated.
      const feeCfg = await getFeeConfig();
      const feeUSDC = calculateCryptoFeeUSDC(body.amountUSDC, chain, feeCfg);
      const totalDebitUSDC = Math.round((body.amountUSDC + feeUSDC) * 1e6) / 1e6;

      await this.ledgerService.debitBalanceAtomic({
        userId,
        amountUSDC: totalDebitUSDC,
        reference,
        type: 'CASHOUT_CRYPTO',
        metadata: {
          chain,
          walletAddress: body.walletAddress,
          txHash,
          title: 'Cashout to Treasury',
          subtitle: `${chain.toUpperCase()} Network`,
          status: 'CONFIRMED',
          feeUSDC,
          totalDebitUSDC
        }
      });

      // Create cashout record in Deposit table
      await prisma.$executeRaw`
        INSERT INTO "Deposit" (id, "userId", "walletAddress", chain, "tokenSymbol", "amountUSDC", signature, "creditStatus", "cashOutType", "cashOutStatus", "cashOutTxHash", "createdAt", "updatedAt")
        VALUES (
          gen_random_uuid(),
          ${userId},
          ${body.walletAddress},
          ${chain},
          ${wallet.chain === 'solana' ? 'USDC' : 'AUSD'},
          ${body.amountUSDC},
          ${txHash},
          'CREDITED',
          ${body.type},
          'CONFIRMED',
          ${txHash},
          NOW(),
          NOW()
        )
      `;

      let payoutTxId: string | undefined;
      let payoutProvider: string | undefined;

      if (body.type === 'NGN_PAYOUT') {
        // Convert USDC to NGN
        const rate = this.rateService.getCurrentRate();
        const grossAmountNGN = Math.floor(body.amountUSDC * rate);
        const { feeNGN, netAmountNGN } = extractFiatFeeFromGrossNGN(grossAmountNGN, feeCfg);

        // Use existing payout provider failover
        const transferRes = await this.paymentRegistry.initiateTransferWithFailover({
          amountNGN: netAmountNGN,
          bankCode: body.bankCode!,
          accountNumber: body.accountNumber!,
          accountName: body.accountName!,
          narration: `Cashout ${body.amountUSDC} USDC`,
          reference: `CASHOUT_${reference}`
        });

        payoutTxId = transferRes.reference;
        payoutProvider = transferRes.provider;

        // Create SpendTransaction record
        this.ledgerService.recordSpend(`CASHOUT_${reference}`, {
          reference: `CASHOUT_${reference}`,
          userId,
          amountUSDC: body.amountUSDC,
          exchangeRateNGN: rate,
          amountNGN: netAmountNGN,
          feeNGN,
          recipientBankCode: body.bankCode!,
          recipientAccountNumber: body.accountNumber!,
          recipientAccountName: body.accountName!,
          payoutProvider: transferRes.provider,
          providerReference: transferRes.providerReference,
          status: 'PENDING'
        });
      }

      const newBalance = await this.ledgerService.getBalanceAsync(userId);

      return successResponse({
        reference,
        status: 'CONFIRMED',
        cashOutTxHash: txHash,
        payoutTxId,
        newBalanceUSDC: newBalance.toFixed(2),
        amountUSDC: body.amountUSDC
      }, 'Cashout completed successfully');

    } catch (err: any) {
      console.error('[PayoutController] Cashout failed:', err);

      // Record failed cashout
      await prisma.$executeRaw`
        INSERT INTO "Deposit" (id, "userId", "walletAddress", chain, "tokenSymbol", "amountUSDC", signature, "creditStatus", "cashOutType", "cashOutStatus", "cashOutTxHash", "createdAt", "updatedAt")
        VALUES (
          gen_random_uuid(),
          ${userId},
          ${body.walletAddress},
          ${chain},
          ${wallet.chain === 'solana' ? 'USDC' : 'AUSD'},
          ${body.amountUSDC},
          ${reference},
          'CREDITED',
          ${body.type},
          'FAILED',
          NULL,
          NOW(),
          NOW()
        )
      `;

      return reply.status(500).send(errorResponse('CASHOUT_FAILED', err.message || 'Cashout failed', 500));
    }
  };

  /**
   * POST /api/v1/payout/global
   * Executes a standalone-balance USD (ACH/Wire), GBP (FPS), or EUR (SEPA) payout
   * via the active GlobalFiatProviderRegistry rail (Bridge / BVNK / Clear Junction).
   */
  public spendGlobalBank = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    if (!authUser?.userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication required', 401));
    }

    const body = (request.body || {}) as {
      currency?: string;
      amount?: number;
      recipientName?: string;
      routingNumber?: string;
      accountNumber?: string;
      accountType?: 'checking' | 'savings';
      bankName?: string;
      sortCode?: string;
      iban?: string;
      bic?: string;
      narration?: string;
      pin?: string;
    };

    const currency = String(body.currency || '').toUpperCase() as GlobalFiatCurrency;
    if (!(['USD', 'GBP', 'EUR'] as GlobalFiatCurrency[]).includes(currency)) {
      return reply.status(400).send(errorResponse('INVALID_CURRENCY', 'Supported global currencies are USD, GBP, and EUR', 400));
    }

    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return reply.status(400).send(errorResponse('INVALID_AMOUNT', 'Transfer amount must be greater than zero', 400));
    }

    const recipientName = String(body.recipientName || '').trim();
    if (recipientName.length < 2) {
      return reply.status(400).send(errorResponse('INVALID_RECIPIENT', 'Recipient full name is required', 400));
    }

    // Rail-specific validation
    if (currency === 'USD') {
      const routing = String(body.routingNumber || '').replace(/\D/g, '');
      const acct = String(body.accountNumber || '').replace(/\D/g, '');
      if (routing.length !== 9 || acct.length < 4) {
        return reply.status(400).send(errorResponse('INVALID_USD_DETAILS', 'A 9-digit ABA routing number and valid US account number are required', 400));
      }
    } else if (currency === 'GBP') {
      const sort = String(body.sortCode || '').replace(/\D/g, '');
      const acct = String(body.accountNumber || '').replace(/\D/g, '');
      if (sort.length !== 6 || acct.length !== 8) {
        return reply.status(400).send(errorResponse('INVALID_GBP_DETAILS', 'A 6-digit UK sort code and 8-digit account number are required', 400));
      }
    } else if (currency === 'EUR') {
      const iban = String(body.iban || '').replace(/\s+/g, '').toUpperCase();
      if (iban.length < 15 || iban.length > 34 || !/^[A-Z]{2}[0-9A-Z]+$/.test(iban)) {
        return reply.status(400).send(errorResponse('INVALID_EUR_DETAILS', 'A valid SEPA IBAN is required', 400));
      }
    }

    const user = this.ledgerService.getUser(authUser.userId);
    if (!user || !verifyPin(body.pin || '', user.pinHash)) {
      return reply.status(401).send(errorResponse('INVALID_PIN', 'Incorrect transaction PIN entered', 401));
    }

    if (!this.globalFiatRegistry) {
      return reply.status(503).send(errorResponse('PROVIDER_UNAVAILABLE', 'Global payout providers are not initialized', 503));
    }

    const reference = generateReference(`GLB_${currency}`);
    const debit = await this.ledgerService.debitAssetAsync(authUser.userId, currency, amount, reference, {
      currency,
      recipientName,
      bankName: body.bankName,
    });

    if (!debit.success) {
      return reply.status(400).send(errorResponse('INSUFFICIENT_BALANCE', debit.error || `Insufficient ${currency} balance`, 400));
    }

    const payoutRes = await this.globalFiatRegistry.initiatePayoutWithFailover({
      reference,
      currency,
      amount,
      recipientName,
      routingNumber: body.routingNumber ? String(body.routingNumber).replace(/\D/g, '') : undefined,
      accountNumber: body.accountNumber ? String(body.accountNumber).replace(/\D/g, '') : undefined,
      accountType: body.accountType || 'checking',
      bankName: body.bankName,
      sortCode: body.sortCode ? String(body.sortCode).replace(/\D/g, '') : undefined,
      iban: body.iban ? String(body.iban).replace(/\s+/g, '').toUpperCase() : undefined,
      bic: body.bic ? String(body.bic).replace(/\s+/g, '').toUpperCase() : undefined,
      narration: body.narration,
    });

    if (payoutRes.status === 'failed') {
      // Refund standalone currency balance automatically
      await this.ledgerService.creditAssetAsync(authUser.userId, currency, amount, `${reference}_REFUND`, {
        reason: payoutRes.message || 'Global payout failed',
      });
      return reply.status(502).send(
        errorResponse('GLOBAL_PAYOUT_FAILED', payoutRes.message || `${currency} transfer could not be completed`, 502)
      );
    }

    return successResponse({
      reference,
      providerReference: payoutRes.providerReference,
      provider: payoutRes.provider,
      status: payoutRes.status,
      currency,
      amount: Number(amount.toFixed(2)),
      newBalance: debit.newBalance,
      recipientName,
    });
  };
}

