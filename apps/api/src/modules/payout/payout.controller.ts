import { FastifyReply, FastifyRequest } from 'fastify';
import {
  PaymentProviderRegistry,
  GlobalFiatProviderRegistry,
  NIGERIAN_BANKS,
  isPlaceholderAccountName
} from '@kudi/payment-providers';
import { ReceiptGenerator } from '@kudi/receipts';
import { GlobalFiatCurrency, KYCStatus, KYCTier, WithdrawalStatus } from '@kudi/types';
import { validateChainAddress } from '@kudi/chains-core';
import { LedgerService } from '../../services/ledgerService';
import { RateService } from '../../services/rateService';
import { ChainRegistryService } from '../../services/chainRegistryService';
import { getFeeConfig, extractFiatFeeFromGrossNGN, calculateCryptoFeeUSDC } from '../../services/feeConfigService';
import { errorResponse, successResponse } from '../../utils/response';
import { verifyPinAsync, generateReference } from '../../utils/hash';
import { checkPinLockout, clearPinFailures, recordPinFailure } from '../../utils/pinLockout';
import { getAuthenticatedUser } from '../../utils/authGuards';
import {
  buildDailyLimitCheck,
  buildSingleLimitCheck,
  formatDailyLimitMessage,
  formatSingleLimitMessage,
  loadComplianceLimitOverrides,
  parseDailyLimitError
} from '../../utils/dailyLimits';
import { SolanaListener, SelfCustodyProvider, StellarProvider } from '@kudi/chains';
import { sendPushNotification } from '../../lib/notifications';
import { prisma } from '@kudi/database';
import { apiConfig } from '@kudi/config';
import { ethers } from 'ethers';

export function resolveNigerianBankName(bankCode: string): string {
  const clean = String(bankCode || '').trim();
  if (!clean) return 'Bank Transfer';
  const match = NIGERIAN_BANKS.find((b) => b.code.toLowerCase() === clean.toLowerCase());
  return match?.name || clean;
}

export class PayoutController {
  constructor(
    private paymentRegistry: PaymentProviderRegistry,
    private ledgerService: LedgerService,
    private rateService: RateService,
    private chainRegistryService?: ChainRegistryService,
    private globalFiatRegistry?: GlobalFiatProviderRegistry
  ) {}

  private async verifyUserPinOrReply(
    request: FastifyRequest,
    reply: FastifyReply,
    userId: string,
    pin: string | undefined,
    pinHash: string | undefined
  ): Promise<boolean> {
    const lockout = await checkPinLockout(request.server, userId);
    if (lockout.locked) {
      void reply.status(429).send(
        errorResponse(
          'PIN_LOCKED',
          `Too many failed PIN attempts. Try again in ${Math.ceil((lockout.retryAfterSec || 900) / 60)} minute(s).`,
          429
        )
      );
      return false;
    }

    const valid = await verifyPinAsync(String(pin || '').trim(), pinHash);
    if (!valid) {
      const fail = await recordPinFailure(request.server, userId);
      if (fail.locked) {
        void reply.status(429).send(
          errorResponse('PIN_LOCKED', 'Too many failed PIN attempts. Your PIN has been locked for 15 minutes.', 429)
        );
        return false;
      }
      void reply.status(401).send(errorResponse('INVALID_PIN', 'Incorrect transaction PIN entered', 401));
      return false;
    }

    await clearPinFailures(request.server, userId);
    return true;
  }

  public resolveAccount = async (request: FastifyRequest, reply: FastifyReply) => {
    const { accountNumber, bankCode } = (request.body || {}) as { accountNumber?: string; bankCode?: string };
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

  public listBanks = async (_request: FastifyRequest, _reply: FastifyReply) => {
    const activeProvider = this.paymentRegistry.getActiveProvider();
    const banks = await activeProvider.listSupportedBanks();
    return successResponse({ provider: activeProvider.id, banks });
  };

  public spendToBank = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { pin, amountUSDC, bankCode, accountNumber, accountName, narration } = (request.body || {}) as {
      userId?: string;
      pin?: string;
      amountUSDC?: number;
      bankCode?: string;
      accountNumber?: string;
      accountName?: string;
      narration?: string;
    };

    const userId = authUser?.userId;
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    if (this.rateService.isPaused()) {
      return reply
        .status(503)
        .send(errorResponse('RATE_ENGINE_PAUSED', 'Fiat payouts are temporarily paused while FX rates are under review.', 503));
    }

    const numericAmountUSDC = Number(amountUSDC);
    const cleanAccountNumber = String(accountNumber || '').replace(/\D/g, '');
    const cleanBankCode = String(bankCode || '').trim();
    if (!Number.isFinite(numericAmountUSDC) || numericAmountUSDC <= 0) {
      return reply.status(400).send(errorResponse('INVALID_AMOUNT', 'Transfer amount must be greater than zero', 400));
    }
    if (cleanAccountNumber.length !== 10 || !cleanBankCode) {
      return reply.status(400).send(errorResponse('INVALID_ACCOUNT_INPUT', 'A 10-digit account number and bank code are required', 400));
    }

    const user = await this.ledgerService.getUserAsync(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    if (!(await this.verifyUserPinOrReply(request, reply, userId, pin, user.pinHash))) {
      return;
    }

    await loadComplianceLimitOverrides();
    const currentRate = await this.rateService.ensureFreshRate();
    const tier = user.kycTier || KYCTier.UNVERIFIED;
    const feeCfg = await getFeeConfig();
    const dailyLimit = { ...buildDailyLimitCheck(tier, numericAmountUSDC, currentRate), sourceType: 'BANK_PAYOUT' };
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
      return reply.status(400).send(errorResponse('AMOUNT_TOO_SMALL', `Payout amount must exceed the ₦${feeNGN} withdrawal fee`, 400));
    }

    // Re-resolve recipient account name server-side before debiting/confirming.
    // Falls back gracefully to client accountName only if provider lookup is unavailable.
    let resolvedAccountName = String(accountName || '').trim();
    try {
      const resolution = await this.paymentRegistry.resolveAccountWithFailover(cleanAccountNumber, cleanBankCode);
      if (resolution?.accountName && !isPlaceholderAccountName(resolution.accountName)) {
        resolvedAccountName = resolution.accountName.trim();
      }
    } catch (resolveErr: unknown) {
      const errMsg = resolveErr instanceof Error ? resolveErr.message : String(resolveErr);
      const allUnconfigured = errMsg.includes('not configured');
      if (!allUnconfigured && !resolvedAccountName) {
        return reply.status(400).send(
          errorResponse('ACCOUNT_RESOLUTION_FAILED', 'Could not verify recipient account details. Please check and retry.', 400)
        );
      }
      console.warn(`[PayoutController] Server-side account re-resolution fallback for ${cleanAccountNumber.slice(-4)}: ${errMsg}`);
    }

    if (!resolvedAccountName || isPlaceholderAccountName(resolvedAccountName)) {
      return reply.status(400).send(errorResponse('INVALID_RECIPIENT', 'A valid verified recipient account name is required', 400));
    }

    const reference = generateReference('KUDI_SPEND');

    // 1. CRITICAL MONEY SAFETY: Debit balance & enforce daily limit atomically BEFORE any on-chain sweep or payout!
    let newBalance: number;
    try {
      newBalance = await this.ledgerService.debitBalanceAtomic({
        userId,
        amountUSDC: numericAmountUSDC,
        reference,
        type: 'SPEND_DEBIT',
        metadata: {
          title: 'Bank Payout',
          subtitle: `${resolvedAccountName} (${cleanAccountNumber})`,
          amountNGN,
          feeNGN,
          exchangeRateNGN: currentRate,
          recipientBankCode: cleanBankCode,
        },
        dailyLimit
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.startsWith('INSUFFICIENT_BALANCE:')) {
        const available = Number(message.split(':')[1] || 0);
        return reply
          .status(400)
          .send(errorResponse('INSUFFICIENT_BALANCE', `Requested spend ${numericAmountUSDC} USDC exceeds balance ${available.toFixed(2)} USDC`, 400));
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

    // 2. Initiate fiat transfer through active payment provider (with failover)
    try {
      const transferRes = await this.paymentRegistry.initiateTransferWithFailover({
        reference,
        amountNGN,
        bankCode: cleanBankCode,
        accountNumber: cleanAccountNumber,
        accountName: resolvedAccountName,
        narration
      });

      const normalizedStatus = String(transferRes.status || 'pending').toUpperCase() as 'PENDING' | 'SUCCESS' | 'FAILED';

      // Best-effort on-demand treasury sweep AFTER balance debit & payout acceptance (never blocks fiat payout; worker handles unswept float)
      let onChainTxHash: string | undefined;
      const userWallets = user.wallets || this.ledgerService.getUserWallets(userId) || [];
      const preferredWallet =
        userWallets.find((w) => w.chain === 'solana' && (w.privyWalletId || w.metadata?.privyWalletId)) ||
        userWallets.find((w) => (w.chain === 'monad' || w.chain === 'monad-testnet') && (w.privyWalletId || w.metadata?.privyWalletId)) ||
        userWallets.find((w) => w.chain.includes('stellar') && (w.privyWalletId || w.metadata?.privyWalletId));

      const privyWalletId = preferredWallet?.privyWalletId || (preferredWallet?.metadata?.privyWalletId as string | undefined);
      if (privyWalletId && preferredWallet) {
        const walletChain = preferredWallet.chain.toLowerCase();
        if (walletChain === 'solana' || walletChain === 'monad' || walletChain === 'monad-testnet') {
          const sweepChain: 'solana' | 'monad' = walletChain === 'solana' ? 'solana' : 'monad';
          const treasuryAddress =
            sweepChain === 'solana' ? apiConfig.KUDI_TREASURY_SOLANA_ADDRESS : apiConfig.KUDI_TREASURY_EVM_ADDRESS;
          if (treasuryAddress) {
            try {
              const selfCustody = new SelfCustodyProvider();
              const sendRes = await selfCustody.sendCrypto({
                treasuryWalletId: privyWalletId,
                fromAddress: preferredWallet.address,
                depositWalletId: preferredWallet.address,
                toAddress: treasuryAddress,
                amountUSDC: numericAmountUSDC,
                chain: sweepChain,
                gasPaymentMode: 'PRIVY_SPONSOR',
                idempotencyKey: reference,
                feeUSDC: 0
              });
              onChainTxHash = sendRes.txHash;
            } catch (err: unknown) {
              console.warn(`[PayoutController] On-demand ${sweepChain} sweep skipped (float model/worker will reconcile):`, err instanceof Error ? err.message : err);
            }
          }
        } else if (walletChain.includes('stellar') && apiConfig.KUDI_TREASURY_STELLAR_ADDRESS) {
          try {
            const stellarProvider = (request.server as any).providers?.stellar as StellarProvider | undefined;
            if (stellarProvider) {
              const res = await stellarProvider.executeSponsoredPayment({
                userWalletId: privyWalletId,
                userPubkey: preferredWallet.address,
                toAddress: apiConfig.KUDI_TREASURY_STELLAR_ADDRESS,
                amount: numericAmountUSDC.toFixed(7),
                assetCode: 'USDC',
                assetIssuer: apiConfig.STELLAR_USDC_ISSUER,
              });
              onChainTxHash = res.feeBumpTxHash;
            }
          } catch (err: unknown) {
            console.warn('[PayoutController] On-demand stellar sweep skipped:', err instanceof Error ? err.message : err);
          }
        }
      }

      const spendRecord = {
        reference,
        userId,
        amountUSDC: numericAmountUSDC.toFixed(2),
        exchangeRateNGN: currentRate,
        amountNGN,
        feeNGN,
        currency: 'NGN',
        recipientBankCode: cleanBankCode,
        recipientAccountNumber: cleanAccountNumber,
        recipientAccountName: resolvedAccountName,
        payoutProvider: String(transferRes.provider).toUpperCase(),
        providerReference: transferRes.providerReference,
        status: normalizedStatus,
        onChainTxHash,
        timestamp: new Date().toISOString()
      };

      await this.ledgerService.recordSpend(reference, spendRecord);

      if (normalizedStatus === 'SUCCESS') {
        void this.ledgerService.getUserPushTokenAsync(userId).then((token) => {
          if (!token) return;
          return sendPushNotification(token, 'SPEND_COMPLETED', {
            reference,
            amountNGN,
            amountUSDC: numericAmountUSDC,
            currency: 'NGN',
            recipientAccountName: resolvedAccountName,
          });
        }).catch(() => {});
      }

      return successResponse({
        ...spendRecord,
        newBalanceUSDC: newBalance.toFixed(2)
      });
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      await this.ledgerService.releaseSpendLimitEntry(reference, 'PAYOUT_FAILED');
      await this.ledgerService.creditBalanceAtomic({
        userId,
        amountUSDC: numericAmountUSDC,
        reference: `rev_${reference}`,
        type: 'SPEND_REVERSAL',
        metadata: {
          reference,
          reason: 'PAYOUT_FAILED',
          type: 'SPEND_REVERSAL',
          title: 'Bank Payout Reversal',
          subtitle: 'Restored to Balance',
        }
      });
      return reply
        .status(502)
        .send(errorResponse('PAYOUT_FAILED_REVERSED', `Payout failed: ${errorMessage}. Balance has been restored.`, 502));
    }
  };

  public spendToUser = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { toHandle, amountUSDC, pin } = (request.body || {}) as {
      fromUserId?: string;
      toHandle?: string;
      amountUSDC?: number;
      pin?: string;
    };

    const fromUserId = authUser?.userId;
    if (!fromUserId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    const numericAmount = Number(amountUSDC);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return reply.status(400).send(errorResponse('INVALID_AMOUNT', 'Transfer amount must be greater than zero', 400));
    }

    const cleanHandle = String(toHandle || '').trim();
    if (!cleanHandle) {
      return reply.status(400).send(errorResponse('INVALID_RECIPIENT', 'Recipient handle, email, or phone is required', 400));
    }

    const sender = await this.ledgerService.getUserAsync(fromUserId);
    if (!sender) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'Sender account not found', 404));
    }

    if (!(await this.verifyUserPinOrReply(request, reply, fromUserId, pin, sender.pinHash))) {
      return;
    }

    // Strict recipient lookup — NEVER auto-create ghost users
    const recipient = await this.ledgerService.findUserByHandleAsync(cleanHandle);
    if (!recipient) {
      return reply.status(404).send(
        errorResponse('RECIPIENT_NOT_FOUND', `No active Kudi account found for "${cleanHandle}".`, 404)
      );
    }

    // Block self-transfers
    if (recipient.id === fromUserId) {
      return reply.status(400).send(errorResponse('SELF_TRANSFER_BLOCKED', 'You cannot transfer funds to your own account.', 400));
    }

    await loadComplianceLimitOverrides();
    const transferRate = await this.rateService.ensureFreshRate();
    const transferTier = sender.kycTier || KYCTier.UNVERIFIED;
    const transferDailyLimit = { ...buildDailyLimitCheck(transferTier, numericAmount, transferRate), sourceType: 'INTER_APP_TRANSFER' };
    const transferSingleLimitCheck = buildSingleLimitCheck(transferTier, transferDailyLimit.amountNGN);
    if (transferSingleLimitCheck.singleLimitNGN <= 0 || transferSingleLimitCheck.amountNGN > transferSingleLimitCheck.singleLimitNGN) {
      return reply.status(403).send(errorResponse(
        'SINGLE_LIMIT_EXCEEDED',
        formatSingleLimitMessage(transferSingleLimitCheck.amountNGN, transferSingleLimitCheck.singleLimitNGN, transferTier),
        403
      ));
    }

    const reference = generateReference('KUDI_TRANSFER');
    try {
      const { newSenderBalance } = await this.ledgerService.transferBetweenUsersAtomic({
        fromUserId,
        toUserId: recipient.id,
        amountUSDC: numericAmount,
        reference,
        toHandle: cleanHandle,
        exchangeRateNGN: transferRate,
        dailyLimit: transferDailyLimit,
      });

      this.ledgerService.addNotification(
        recipient.id,
        'Transfer Received',
        `You received ${numericAmount.toFixed(2)} USDC from ${sender.fullName || sender.username || 'a Kudi user'}.`,
        'PAYMENT_RECEIVED',
        { amountUSDC: numericAmount, reference, fromUserId }
      );

      return successResponse({
        reference,
        recipientId: recipient.id,
        amountUSDC: numericAmount.toFixed(2),
        newBalanceUSDC: newSenderBalance.toFixed(2)
      }, 'Inter-app transfer successful');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.startsWith('INSUFFICIENT_BALANCE:')) {
        const available = Number(message.split(':')[1] || 0);
        return reply.status(400).send(errorResponse('INSUFFICIENT_BALANCE', `Insufficient balance. Available: ${available.toFixed(2)} USDC`, 400));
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
  };

  public spendOnChain = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { pin, amountUSDC, toAddress, chain } = (request.body || {}) as {
      userId?: string;
      pin?: string;
      amountUSDC?: number | string;
      toAddress?: string;
      chain?: string;
      feeUSDC?: number;
    };
    const numAmountUSDC = typeof amountUSDC === 'number' ? amountUSDC : parseFloat(String(amountUSDC || 0)) || 0;

    const userId = authUser?.userId;
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    const user = await this.ledgerService.getUserAsync(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    if (!(await this.verifyUserPinOrReply(request, reply, userId, pin, user.pinHash))) {
      return;
    }

    const requestedChain = typeof chain === 'string' ? chain.trim().toLowerCase() : '';
    const chainCfg = this.chainRegistryService
      ? await this.chainRegistryService.getChainById(requestedChain)
      : undefined;
    if (this.chainRegistryService && (!chainCfg || !chainCfg.enabled || !chainCfg.withdrawalsEnabled)) {
      return reply.status(400).send(
        errorResponse('CHAIN_DISABLED', `"${chain || requestedChain}" withdrawals are currently disabled`, 400)
      );
    }
    const canonicalChain = chainCfg?.id || requestedChain;
    const feeCfg = await getFeeConfig();
    const feeUSDC = calculateCryptoFeeUSDC(numAmountUSDC, canonicalChain, feeCfg);

    // Address validation using @kudi/chains-core's validateChainAddress (supports Solana, Stellar G..., and all EVM chains)
    const cleanToAddress = String(toAddress || '').trim();
    const validationTarget = chainCfg
      ? chainCfg.type === 'SOLANA'
        ? 'solana'
        : chainCfg.type === 'STELLAR'
          ? 'stellar'
          : canonicalChain
      : canonicalChain;
    if (!validateChainAddress(cleanToAddress, validationTarget)) {
      return reply.status(400).send(
        errorResponse('INVALID_ADDRESS', `The address "${cleanToAddress}" is not a valid ${canonicalChain} address.`, 400)
      );
    }

    if (!Number.isFinite(numAmountUSDC) || numAmountUSDC < 1.0) {
      return reply.status(400).send(
        errorResponse('BELOW_MINIMUM', 'Minimum crypto send is 1.00 USDC.', 400)
      );
    }

    const userWallets = user.wallets || this.ledgerService.getUserWallets(userId) || [];
    const isSelfSend = userWallets.some((w) => w.address.toLowerCase() === cleanToAddress.toLowerCase());
    if (isSelfSend) {
      return reply.status(400).send(
        errorResponse('SELF_SEND_BLOCKED', 'You cannot send crypto to your own Kudi deposit address.', 400)
      );
    }

    const reference = generateReference('KUDI_ONCHAIN');
    let withdrawal;
    try {
      withdrawal = await this.ledgerService.createWithdrawal({
        reference,
        userId,
        amountUSDC: numAmountUSDC,
        feeUSDC,
        toAddress: cleanToAddress,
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

    return successResponse({
      reference: withdrawal.reference,
      status: WithdrawalStatus.PENDING,
      chain: canonicalChain,
      toAddress: cleanToAddress,
      amountUSDC: numAmountUSDC.toFixed(2),
      feeUSDC,
      totalDebitUSDC: (numAmountUSDC + feeUSDC).toFixed(2),
      newBalanceUSDC: (await this.ledgerService.getBalanceAsync(userId)).toFixed(2),
      message: 'Your crypto send is being broadcast to the network. Check status using the reference.'
    }, 'Crypto send initiated');
  };

  public sponsorOnChainTransfer = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { userId, walletId, asset, toAddress, amount, chain, pin } = (request.body || {}) as {
      userId?: string;
      walletId?: string;
      asset?: string;
      toAddress?: string;
      amount?: number | string;
      chain?: 'solana' | 'monad' | 'stellar';
      pin?: string;
    };

    const userIdFromAuth = authUser?.userId;
    if (!userIdFromAuth) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }
    if (userId && userIdFromAuth !== userId) {
      return reply.status(403).send(errorResponse('FORBIDDEN', 'User ID does not match authenticated user', 403));
    }

    const user = await this.ledgerService.getUserAsync(userIdFromAuth);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    if (!(await this.verifyUserPinOrReply(request, reply, userIdFromAuth, pin, user.pinHash))) {
      return;
    }

    const cleanChain = String(chain || '').trim().toLowerCase() as 'solana' | 'monad' | 'stellar';
    if (!['solana', 'monad', 'stellar'].includes(cleanChain)) {
      return reply.status(400).send(errorResponse('INVALID_CHAIN', 'Supported chains: solana, monad, stellar', 400));
    }

    const cleanToAddress = String(toAddress || '').trim();
    if (!validateChainAddress(cleanToAddress, cleanChain)) {
      return reply.status(400).send(
        errorResponse('INVALID_ADDRESS', `The address "${cleanToAddress}" is not a valid ${cleanChain} address.`, 400)
      );
    }

    const numAmount = typeof amount === 'number' ? amount : parseFloat(String(amount || 0)) || 0;
    if (!Number.isFinite(numAmount) || numAmount < 1.0) {
      return reply.status(400).send(errorResponse('BELOW_MINIMUM', 'Minimum crypto send is 1.00 USDC.', 400));
    }

    // Verify walletId strictly belongs to authUser.userId
    const cleanWalletId = String(walletId || '').trim();
    if (!cleanWalletId) {
      return reply.status(400).send(errorResponse('MISSING_WALLET_ID', 'walletId is required', 400));
    }

    const ownedWallet = await prisma.wallet.findFirst({
      where: {
        userId: userIdFromAuth,
        OR: [{ id: cleanWalletId }, { privyWalletId: cleanWalletId }, { address: cleanWalletId }],
      },
    });
    if (!ownedWallet) {
      return reply.status(403).send(
        errorResponse('WALLET_NOT_OWNED', 'The specified wallet does not belong to your account', 403)
      );
    }

    const privyWalletId = ownedWallet.privyWalletId || cleanWalletId;

    const userWallets = user.wallets || this.ledgerService.getUserWallets(userIdFromAuth) || [];
    if (userWallets.some((w) => w.address.toLowerCase() === cleanToAddress.toLowerCase())) {
      return reply.status(400).send(
        errorResponse('SELF_SEND_BLOCKED', 'You cannot send crypto to your own Kudi deposit address.', 400)
      );
    }

    const feeCfg = await getFeeConfig();
    const feeUSDC = calculateCryptoFeeUSDC(numAmount, cleanChain, feeCfg);
    const totalDebitUSDC = Math.round((numAmount + feeUSDC) * 1e6) / 1e6;
    const reference = generateReference('KUDI_SPONSOR');

    // Debit balance atomically BEFORE executing sponsored on-chain transfer
    try {
      await this.ledgerService.debitBalanceAtomic({
        userId: userIdFromAuth,
        amountUSDC: totalDebitUSDC,
        reference,
        type: 'CRYPTO_SEND_DEBIT',
        metadata: {
          title: `Sponsored Send (${cleanChain.toUpperCase()})`,
          subtitle: `${cleanToAddress.slice(0, 6)}...${cleanToAddress.slice(-4)}`,
          chain: cleanChain,
          toAddress: cleanToAddress,
          feeUSDC,
          totalDebitUSDC,
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('INSUFFICIENT_BALANCE:')) {
        const available = Number(msg.split(':')[1] || 0);
        return reply.status(400).send(
          errorResponse('INSUFFICIENT_BALANCE', `Insufficient balance. Available: ${available.toFixed(2)} USDC`, 400)
        );
      }
      return reply.status(500).send(errorResponse('BALANCE_DEBIT_FAILED', msg, 500));
    }

    const startedAt = Date.now();
    let txHash: string | undefined;
    let status: 'completed' | 'failed' = 'failed';
    let failureReason: string | undefined;

    try {
      const providers = (request.server as any).providers;
      if (cleanChain === 'solana') {
        const built = await providers.solana.buildTransferTransaction({
          fromAddress: ownedWallet.address,
          toAddress: cleanToAddress,
          amountUSDC: numAmount,
          treasuryAddress: apiConfig.KUDI_TREASURY_SOLANA_ADDRESS,
          feeUSDC,
          sponsor: true,
          gasWalletPubkey: apiConfig.PRIVY_SOLANA_GAS_WALLET_PUBKEY || undefined,
        });
        const sent = await providers.solana.sendTransaction(built.base64Tx, {
          walletId: privyWalletId,
          sponsor: true,
          gasWalletId: apiConfig.PRIVY_SOLANA_GAS_WALLET_ID || undefined,
          caip2: apiConfig.SOLANA_CAIP2,
        });
        txHash = sent.txHash;
        status = 'completed';
      } else if (cleanChain === 'monad') {
        const prepareRes = await providers.alchemy.prepareSponsoredTransfer({
          toAddress: cleanToAddress,
          amount: numAmount.toString(),
          chainId: apiConfig.MONAD_CHAIN_ID,
          tokenAddress: apiConfig.AUSD_TOKEN_ADDRESS,
          tokenDecimals: 6,
        });
        const appId = apiConfig.PRIVY_APP_ID;
        const appSecret = apiConfig.PRIVY_APP_SECRET;
        if (!appId || !appSecret) {
          throw new Error('Privy credentials required to sign EVM sponsored transfer');
        }
        const signResp = await fetch(`https://api.privy.io/v1/wallets/${privyWalletId}/rpc`, {
          method: 'POST',
          headers: {
            'privy-app-id': appId,
            Authorization: `Basic ${Buffer.from(`${appId}:${appSecret}`).toString('base64')}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            method: 'eth_signTypedData_v4',
            caip2: `eip155:${apiConfig.MONAD_CHAIN_ID}`,
            params: { typed_data: prepareRes.signatureRequest },
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!signResp.ok) {
          const errText = await signResp.text().catch(() => '');
          throw new Error(`Privy EVM signing failed (${signResp.status}): ${errText.slice(0, 200)}`);
        }
        const signJson = (await signResp.json()) as { data?: { signature?: string }; signature?: string };
        const signature = signJson.data?.signature || signJson.signature;
        if (!signature) {
          throw new Error('Privy EVM signing response missing signature');
        }
        const sendRes = await providers.alchemy.sendPreparedCalls([
          { signatureRequest: prepareRes.signatureRequest, signature },
        ]);
        if (!sendRes.txHash) {
          throw new Error('Alchemy sendPreparedCalls did not return a transaction hash');
        }
        txHash = sendRes.txHash;
        status = 'completed';
      } else if (cleanChain === 'stellar') {
        const res = await providers.stellar.executeSponsoredPayment({
          userWalletId: privyWalletId,
          userPubkey: ownedWallet.address,
          toAddress: cleanToAddress,
          amount: numAmount.toFixed(7),
          assetCode: (asset || 'USDC').toUpperCase(),
          assetIssuer: apiConfig.STELLAR_USDC_ISSUER,
        });
        txHash = res.feeBumpTxHash;
        status = 'completed';
      }
    } catch (err: unknown) {
      failureReason = err instanceof Error ? err.message : String(err);
      console.warn(`[PayoutController] Sponsored transfer error (${cleanChain}):`, failureReason);
      status = 'failed';
      txHash = undefined;

      // Refund debited balance on failure
      await this.ledgerService.creditBalanceAtomic({
        userId: userIdFromAuth,
        amountUSDC: totalDebitUSDC,
        reference: `rev_${reference}`,
        type: 'CRYPTO_SEND_REVERSAL',
        metadata: {
          reference,
          reason: failureReason,
          type: 'CRYPTO_SEND_REVERSAL',
          title: 'Sponsored Transfer Reversal',
          subtitle: 'Restored to Balance',
        },
      }).catch((refundErr) => console.error('[PayoutController] Critical refund error:', refundErr));
    }

    const durationMs = Math.max(1, Date.now() - startedAt);
    const assetName = (asset || 'USDC').toUpperCase();

    try {
      await prisma.transfer.create({
        data: {
          userId: userIdFromAuth,
          walletId: ownedWallet.id,
          asset: assetName,
          toAddress: cleanToAddress,
          amount: numAmount,
          status,
          txHash: txHash ?? null,
        },
      });
      await prisma.transferMetadata.create({
        data: {
          userId: userIdFromAuth,
          signingProvider: user.privyUserId ? 'privy' : 'server',
          walletId: ownedWallet.id,
          asset: assetName,
          toAddress: cleanToAddress,
          amount: numAmount,
          duration: durationMs,
          type: 'SPONSORED_TRANSFER',
          fee: feeUSDC,
          txHash: txHash ?? null,
          status,
        },
      });
    } catch (dbErr: unknown) {
      console.warn('[PayoutController] DB transfer record warning:', dbErr instanceof Error ? dbErr.message : String(dbErr));
    }

    if (status === 'failed') {
      return reply.status(502).send(
        errorResponse(
          'SPONSORED_TRANSFER_FAILED',
          `Sponsored on-chain transfer failed: ${failureReason || 'broadcast error'}. Your balance has been restored.`,
          502
        )
      );
    }

    return successResponse({
      reference,
      txHash,
      status,
      amount: numAmount,
      feeUSDC,
      asset: assetName,
      chain: cleanChain,
      durationMs,
    }, 'Sponsored on-chain transfer completed');
  };

  public getCryptoWithdrawalStatus = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    if (!authUser?.userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }
    const { reference } = request.params as { reference: string };
    const withdrawal = await this.ledgerService.getWithdrawalAsync(reference);
    if (!withdrawal) {
      return reply.status(404).send(errorResponse('NOT_FOUND', `No withdrawal found for reference: ${reference}`, 404));
    }
    if (withdrawal.userId !== authUser.userId && authUser.role?.toUpperCase() !== 'ADMIN') {
      return reply.status(403).send(errorResponse('FORBIDDEN', 'You are not authorized to view this withdrawal', 403));
    }
    return successResponse(withdrawal);
  };

  public getReceipt = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    if (!authUser?.userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }
    const { reference } = request.params as { reference: string };
    const spend = await this.ledgerService.getSpendAsync(reference);
    if (!spend) {
      return reply.status(404).send(errorResponse('NOT_FOUND', 'Receipt not found', 404));
    }
    if (spend.userId !== authUser.userId && authUser.role?.toUpperCase() !== 'ADMIN') {
      return reply.status(403).send(errorResponse('FORBIDDEN', 'You are not authorized to view this receipt', 403));
    }

    const html = ReceiptGenerator.generateHTML({
      reference: spend.reference,
      timestamp: spend.timestamp,
      amountUSDC: String(spend.amountUSDC),
      exchangeRateNGN: Number(spend.exchangeRateNGN),
      amountNGN: Number(spend.amountNGN),
      feeNGN: Number(spend.feeNGN ?? 0),
      currency: spend.currency || 'NGN',
      recipientBank:
        (spend.currency || 'NGN') === 'NGN'
          ? resolveNigerianBankName(spend.recipientBankCode)
          : spend.recipientBankCode || 'Global Bank Transfer',
      recipientAccountNumber: spend.recipientAccountNumber,
      recipientAccountName: spend.recipientAccountName,
      payoutProvider: spend.payoutProvider,
      status: spend.status
    });

    return reply.type('text/html; charset=utf-8').send(html);
  };

  public cashout = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const body = (request.body || {}) as {
      userId?: string;
      pin?: string;
      amountUSDC?: number;
      walletAddress?: string;
      type?: 'CRYPTO' | 'NGN_PAYOUT';
      bankCode?: string;
      accountNumber?: string;
      accountName?: string;
      payoutProvider?: 'monnify' | 'squad' | 'bachs';
    };

    const userId = authUser?.userId;
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    const amountUSDC = Number(body.amountUSDC);
    if (!Number.isFinite(amountUSDC) || amountUSDC < 0.1) {
      return reply.status(400).send(errorResponse('INVALID_AMOUNT', 'Minimum cashout amount is 0.1 USDC', 400));
    }

    if (body.type !== 'CRYPTO' && body.type !== 'NGN_PAYOUT') {
      return reply.status(400).send(errorResponse('INVALID_TYPE', 'Cashout type must be CRYPTO or NGN_PAYOUT', 400));
    }

    if (body.type === 'NGN_PAYOUT') {
      if (this.rateService.isPaused()) {
        return reply.status(503).send(
          errorResponse('RATE_ENGINE_PAUSED', 'NGN payouts are temporarily paused while FX rates are under review.', 503)
        );
      }
      if (!body.bankCode || !body.accountNumber || !body.accountName) {
        return reply.status(400).send(
          errorResponse('INVALID_PAYOUT_DETAILS', 'Bank code, account number, and account name are required for NGN payout', 400)
        );
      }
    }

    const user = await this.ledgerService.getUserAsync(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    if (!(await this.verifyUserPinOrReply(request, reply, userId, body.pin, user.pinHash))) {
      return;
    }

    const userWallets = user.wallets || this.ledgerService.getUserWallets(userId) || [];
    const wallet = userWallets.find((w) => w.address.toLowerCase() === String(body.walletAddress || '').toLowerCase());
    if (!wallet) {
      return reply.status(400).send(errorResponse('WALLET_NOT_FOUND', 'Deposit wallet not found for user', 400));
    }

    const privyWalletId = wallet.privyWalletId || (wallet.metadata?.privyWalletId as string | undefined);
    if (!privyWalletId) {
      return reply.status(400).send(errorResponse('SELF_CUSTODY', 'Cannot cashout from self-custody wallet. Use external wallet.', 400));
    }

    // Enforce single & daily limits on NGN_PAYOUT BEFORE any funds move
    let rate = 0;
    let dailyLimit: { amountNGN: number; limitNGN: number; sourceType: string } | undefined;
    if (body.type === 'NGN_PAYOUT') {
      await loadComplianceLimitOverrides();
      rate = await this.rateService.ensureFreshRate();
      const tier = user.kycTier || KYCTier.UNVERIFIED;
      dailyLimit = { ...buildDailyLimitCheck(tier, amountUSDC, rate), sourceType: 'CASHOUT_NGN_PAYOUT' };
      const singleCheck = buildSingleLimitCheck(tier, dailyLimit.amountNGN);
      if (singleCheck.singleLimitNGN <= 0 || singleCheck.amountNGN > singleCheck.singleLimitNGN) {
        return reply.status(403).send(
          errorResponse(
            'SINGLE_LIMIT_EXCEEDED',
            formatSingleLimitMessage(singleCheck.amountNGN, singleCheck.singleLimitNGN, tier),
            403
          )
        );
      }
    }

    const chainSlug = wallet.chain.toLowerCase();
    const chainCfg = this.chainRegistryService ? await this.chainRegistryService.getChainById(chainSlug) : undefined;
    const isSolana = chainSlug === 'solana' || chainCfg?.type === 'SOLANA';
    const isStellar = chainSlug.includes('stellar') || chainCfg?.type === 'STELLAR';
    const canonicalChain = chainCfg?.id || (isSolana ? 'solana' : isStellar ? 'stellar' : 'monad');

    // Verify on-chain balance for Solana, Stellar, or EVM
    let availableUSDC = 0;
    if (isSolana) {
      const listener = new SolanaListener({
        rpcUrl: chainCfg?.rpcUrl || apiConfig.SOLANA_RPC_URL,
        rpcUrlFallback: chainCfg?.rpcUrlFallback || apiConfig.SOLANA_RPC_URL_FALLBACK,
        usdcMintAddress: chainCfg?.tokenContractAddress || apiConfig.USDC_MINT_ADDRESS
      });
      availableUSDC = await listener.getSolanaUSDCBalance(wallet.address);
    } else if (isStellar) {
      const stellarProvider = (request.server as any).providers?.stellar as StellarProvider | undefined;
      if (!stellarProvider) {
        return reply.status(503).send(errorResponse('PROVIDER_UNAVAILABLE', 'Stellar provider unavailable', 503));
      }
      const acct = await stellarProvider.getAccount(wallet.address);
      const issuer = chainCfg?.tokenContractAddress || apiConfig.STELLAR_USDC_ISSUER;
      const usdcRow = acct.balances.find(
        (b) => b.asset_code?.toUpperCase() === 'USDC' && b.asset_issuer === issuer
      );
      availableUSDC = usdcRow ? Number(usdcRow.balance) : 0;
    } else {
      const ERC20_BALANCE_ABI = [
        'function balanceOf(address account) view returns (uint256)',
        'function decimals() view returns (uint8)'
      ];
      try {
        const provider = new ethers.JsonRpcProvider(chainCfg?.rpcUrl || apiConfig.MONAD_RPC_URL);
        const token = new ethers.Contract(
          chainCfg?.tokenContractAddress || apiConfig.AUSD_TOKEN_ADDRESS,
          ERC20_BALANCE_ABI,
          provider
        );
        const [rawBalance, decimals] = await Promise.all([
          token.balanceOf(wallet.address),
          token.decimals().catch(() => chainCfg?.tokenDecimals ?? 6)
        ]);
        availableUSDC = Number(ethers.formatUnits(rawBalance, decimals));
      } catch (evmErr: any) {
        console.warn('[PayoutController] EVM balance check failed:', evmErr?.message || evmErr);
        if (apiConfig.NODE_ENV === 'production') {
          return reply.status(503).send(errorResponse('BALANCE_CHECK_UNAVAILABLE', 'On-chain balance verification unavailable, try again later', 503));
        }
        availableUSDC = 0;
      }
    }

    if (availableUSDC + 1e-9 < amountUSDC) {
      return reply.status(400).send(errorResponse('INSUFFICIENT_BALANCE', `On-chain balance insufficient. Available: ${availableUSDC.toFixed(2)} USDC`, 400));
    }

    const reference = generateReference('KUDI_CASHOUT');
    const feeCfg = await getFeeConfig();
    const feeUSDC = calculateCryptoFeeUSDC(amountUSDC, canonicalChain, feeCfg);
    const totalDebitUSDC = Math.round((amountUSDC + feeUSDC) * 1e6) / 1e6;

    // Debit ledger (and reserve daily limit for NGN_PAYOUT) BEFORE broadcasting on-chain
    try {
      await this.ledgerService.debitBalanceAtomic({
        userId,
        amountUSDC: totalDebitUSDC,
        reference,
        type: 'CASHOUT_CRYPTO',
        metadata: {
          chain: canonicalChain,
          walletAddress: wallet.address,
          title: body.type === 'NGN_PAYOUT' ? 'Cashout to Bank' : 'Cashout to Treasury',
          subtitle: `${canonicalChain.toUpperCase()} Network`,
          feeUSDC,
          totalDebitUSDC,
        },
        dailyLimit,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('INSUFFICIENT_BALANCE:')) {
        const available = Number(msg.split(':')[1] || 0);
        return reply.status(400).send(errorResponse('INSUFFICIENT_BALANCE', `Insufficient ledger balance. Available: ${available.toFixed(2)} USDC`, 400));
      }
      const limitErr = parseDailyLimitError(msg);
      if (limitErr) {
        return reply.status(403).send(
          errorResponse(
            'DAILY_LIMIT_EXCEEDED',
            formatDailyLimitMessage(limitErr.amountNGN, limitErr.spentTodayNGN, limitErr.limitNGN, user.kycTier || KYCTier.UNVERIFIED),
            403
          )
        );
      }
      return reply.status(500).send(errorResponse('BALANCE_DEBIT_FAILED', msg, 500));
    }

    const refundCashoutDebit = async (reason: string) => {
      await this.ledgerService.releaseSpendLimitEntry(reference, reason).catch(() => {});
      await this.ledgerService.creditBalanceAtomic({
        userId,
        amountUSDC: totalDebitUSDC,
        reference: `rev_${reference}`,
        type: 'SPEND_REVERSAL',
        metadata: {
          reference,
          reason,
          type: 'SPEND_REVERSAL',
          title: 'Cashout Reversal',
          subtitle: 'Restored to Balance',
        },
      }).catch((refundErr) => console.error('[PayoutController] Cashout refund failed:', refundErr));
    };

    try {
      const treasuryAddress =
        chainCfg?.treasuryAddress ||
        (isSolana
          ? apiConfig.KUDI_TREASURY_SOLANA_ADDRESS
          : isStellar
            ? apiConfig.KUDI_TREASURY_STELLAR_ADDRESS
            : apiConfig.KUDI_TREASURY_EVM_ADDRESS);

      if (!treasuryAddress) {
        await refundCashoutDebit('CONFIG_ERROR');
        return reply.status(500).send(errorResponse('CONFIG_ERROR', `Treasury address not configured for ${canonicalChain}`, 500));
      }

      let txHash: string;
      if (isStellar) {
        const stellarProvider = (request.server as any).providers?.stellar as StellarProvider;
        const res = await stellarProvider.executeSponsoredPayment({
          userWalletId: privyWalletId,
          userPubkey: wallet.address,
          toAddress: treasuryAddress,
          amount: amountUSDC.toFixed(7),
          assetCode: 'USDC',
          assetIssuer: chainCfg?.tokenContractAddress || apiConfig.STELLAR_USDC_ISSUER,
        });
        txHash = res.feeBumpTxHash;
      } else {
        const selfCustody = new SelfCustodyProvider();
        const gasMode = apiConfig.GAS_PAYMENT_MODE || 'PRIVY_SPONSOR';
        const chainForCustody: 'solana' | 'monad' = isSolana ? 'solana' : 'monad';
        const sendResult = await selfCustody.sendCrypto({
          treasuryWalletId: privyWalletId,
          depositWalletId: wallet.address,
          fromAddress: wallet.address,
          toAddress: treasuryAddress,
          amountUSDC,
          chain: chainForCustody,
          gasPaymentMode: gasMode === 'TREASURY_FEE_PAYER' ? 'TREASURY_FEE_PAYER' : 'PRIVY_SPONSOR',
          idempotencyKey: reference,
          feeUSDC: apiConfig.USDC_FEE,
          feePayerAddress: treasuryAddress,
        });
        txHash = sendResult.txHash;
        const confirmed = await selfCustody.waitForConfirmation(txHash, chainForCustody);
        if (!confirmed) {
          throw new Error(`Cashout transaction not confirmed: ${txHash}`);
        }
      }

      let payoutTxId: string | undefined;
      if (body.type === 'NGN_PAYOUT') {
        const grossAmountNGN = Math.floor(amountUSDC * rate);
        const { feeNGN, netAmountNGN } = extractFiatFeeFromGrossNGN(grossAmountNGN, feeCfg);
        if (netAmountNGN <= 0) {
          throw new Error(`Cashout payout amount must exceed the ₦${feeNGN} withdrawal fee`);
        }

        const payoutRef = `CASHOUT_${reference}`;
        const transferRes = await this.paymentRegistry.initiateTransferWithFailover({
          amountNGN: netAmountNGN,
          bankCode: body.bankCode!,
          accountNumber: body.accountNumber!,
          accountName: body.accountName!,
          narration: `Cashout ${amountUSDC} USDC`,
          reference: payoutRef,
        });

        payoutTxId = transferRes.reference;
        await this.ledgerService.recordSpend(payoutRef, {
          reference: payoutRef,
          userId,
          amountUSDC,
          exchangeRateNGN: rate,
          amountNGN: netAmountNGN,
          feeNGN,
          currency: 'NGN',
          recipientBankCode: body.bankCode!,
          recipientAccountNumber: body.accountNumber!,
          recipientAccountName: body.accountName!,
          payoutProvider: String(transferRes.provider).toUpperCase(),
          providerReference: transferRes.providerReference,
          status: String(transferRes.status || 'PENDING').toUpperCase(),
        });
      }

      const newBalance = await this.ledgerService.getBalanceAsync(userId);
      return successResponse({
        reference,
        status: 'CONFIRMED',
        cashOutTxHash: txHash,
        payoutTxId,
        newBalanceUSDC: newBalance.toFixed(2),
        amountUSDC,
      }, 'Cashout completed successfully');
    } catch (err: any) {
      console.error('[PayoutController] Cashout failed, restoring ledger balance:', err?.message || err);
      await refundCashoutDebit(err?.message || 'CASHOUT_FAILED');
      return reply.status(502).send(
        errorResponse('CASHOUT_FAILED', `${err?.message || 'Cashout failed'}. Your balance has been restored.`, 502)
      );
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

    if (this.rateService.isPaused()) {
      return reply.status(503).send(
        errorResponse('RATE_ENGINE_PAUSED', 'Global fiat payouts are temporarily paused while FX rates are under review.', 503)
      );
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

    let recipientIdentifier = '';
    if (currency === 'USD') {
      const routing = String(body.routingNumber || '').replace(/\D/g, '');
      const acct = String(body.accountNumber || '').replace(/\D/g, '');
      if (routing.length !== 9 || acct.length < 4) {
        return reply.status(400).send(errorResponse('INVALID_USD_DETAILS', 'A 9-digit ABA routing number and valid US account number are required', 400));
      }
      recipientIdentifier = acct;
    } else if (currency === 'GBP') {
      const sort = String(body.sortCode || '').replace(/\D/g, '');
      const acct = String(body.accountNumber || '').replace(/\D/g, '');
      if (sort.length !== 6 || acct.length !== 8) {
        return reply.status(400).send(errorResponse('INVALID_GBP_DETAILS', 'A 6-digit UK sort code and 8-digit account number are required', 400));
      }
      recipientIdentifier = `${sort}-${acct}`;
    } else if (currency === 'EUR') {
      const iban = String(body.iban || '').replace(/\s+/g, '').toUpperCase();
      if (iban.length < 15 || iban.length > 34 || !/^[A-Z]{2}[0-9A-Z]+$/.test(iban)) {
        return reply.status(400).send(errorResponse('INVALID_EUR_DETAILS', 'A valid SEPA IBAN is required', 400));
      }
      recipientIdentifier = iban;
    }

    const user = await this.ledgerService.getUserAsync(authUser.userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    // Enforce KYC verification + Tier 2 requirement for global bank rails
    if (user.kycStatus !== KYCStatus.VERIFIED || user.kycTier !== KYCTier.TIER_2) {
      return reply.status(403).send(
        errorResponse('KYC_TIER_2_REQUIRED', `Verified Tier 2 KYC is required to execute ${currency} global bank payouts.`, 403)
      );
    }

    if (!(await this.verifyUserPinOrReply(request, reply, authUser.userId, body.pin, user.pinHash))) {
      return;
    }

    if (!this.globalFiatRegistry) {
      return reply.status(503).send(errorResponse('PROVIDER_UNAVAILABLE', 'Global payout providers are not initialized', 503));
    }

    // Compute USD & NGN equivalent to enforce single & daily compliance limits + platform fee
    await loadComplianceLimitOverrides();
    const ngnRate = await this.rateService.ensureFreshRate();
    let fxToUsd = 1;
    if (currency !== 'USD') {
      const fx = await this.rateService.getFxRate(currency, 'USD').catch(() => null);
      fxToUsd = fx?.rate || (currency === 'GBP' ? 1.27 : 1.08);
    }
    const amountUSDC = Math.round(amount * fxToUsd * 1e6) / 1e6;
    const equivalentNGN = Math.floor(amountUSDC * ngnRate);
    const tier = user.kycTier;
    const singleCheck = buildSingleLimitCheck(tier, equivalentNGN);
    if (singleCheck.singleLimitNGN <= 0 || singleCheck.amountNGN > singleCheck.singleLimitNGN) {
      return reply.status(403).send(
        errorResponse(
          'SINGLE_LIMIT_EXCEEDED',
          formatSingleLimitMessage(singleCheck.amountNGN, singleCheck.singleLimitNGN, tier),
          403
        )
      );
    }

    const dailyLimitCheck = buildDailyLimitCheck(tier, amountUSDC, ngnRate);
    const spentRows: Array<{ spentTodayNGN: number }> = await prisma.$queryRaw`
      SELECT COALESCE(SUM("amountNGN"), 0) AS "spentTodayNGN"
      FROM "SpendLimitEntry"
      WHERE "userId" = ${authUser.userId}
        AND "spentDate" = date_trunc('day', NOW())
        AND status = 'APPLIED'
    `;
    const spentTodayNGN = Math.floor(Number(spentRows[0]?.spentTodayNGN || 0));
    if (dailyLimitCheck.limitNGN <= 0 || spentTodayNGN + equivalentNGN > dailyLimitCheck.limitNGN) {
      return reply.status(403).send(
        errorResponse(
          'DAILY_LIMIT_EXCEEDED',
          formatDailyLimitMessage(equivalentNGN, spentTodayNGN, dailyLimitCheck.limitNGN, tier),
          403
        )
      );
    }

    const feeCfg = await getFeeConfig();
    const pctFee = Math.round(amount * (feeCfg.fiatWithdrawal.percent / 100) * 100) / 100;
    const flatInCurrency =
      ngnRate > 0 && fxToUsd > 0
        ? Math.round((feeCfg.fiatWithdrawal.flatNGN / ngnRate / fxToUsd) * 100) / 100
        : 0;
    const feeInCurrency = Math.round((pctFee + flatInCurrency) * 100) / 100;
    const netPayoutAmount = Math.round((amount - feeInCurrency) * 100) / 100;
    if (netPayoutAmount <= 0) {
      return reply.status(400).send(
        errorResponse('AMOUNT_TOO_SMALL', `Payout amount must exceed the ${currency} ${feeInCurrency.toFixed(2)} fee`, 400)
      );
    }

    const reference = generateReference(`GLB_${currency}`);
    const debit = await this.ledgerService.debitAssetAsync(authUser.userId, currency, amount, reference, {
      currency,
      recipientName,
      bankName: body.bankName,
      feeInCurrency,
    });

    if (!debit.success) {
      return reply.status(400).send(errorResponse('INSUFFICIENT_BALANCE', debit.error || `Insufficient ${currency} balance`, 400));
    }

    // Reserve daily spend limit entry
    await prisma.$executeRaw`
      INSERT INTO "SpendLimitEntry" (
        id, "userId", reference, "sourceType", "amountUSDC", "amountNGN", "limitNGN", "spentDate", status, metadata, "createdAt", "updatedAt"
      ) VALUES (
        gen_random_uuid(),
        ${authUser.userId},
        ${reference},
        ${`GLOBAL_PAYOUT_${currency}`},
        ${amountUSDC},
        ${equivalentNGN},
        ${dailyLimitCheck.limitNGN},
        date_trunc('day', NOW()),
        'APPLIED',
        ${JSON.stringify({ currency, amount, recipientName })},
        NOW(),
        NOW()
      )
      ON CONFLICT (reference) DO NOTHING
    `.catch(() => {});

    const refundGlobalDebit = async (reason: string) => {
      await this.ledgerService.releaseSpendLimitEntry(reference, reason).catch(() => {});
      await this.ledgerService.creditAssetAsync(authUser.userId, currency, amount, `${reference}_REFUND`, {
        reason,
      }).catch((refundErr) => console.error('[PayoutController] Global payout refund failed:', refundErr));
    };

    let payoutRes;
    try {
      payoutRes = await this.globalFiatRegistry.initiatePayoutWithFailover({
        reference,
        currency,
        amount: netPayoutAmount,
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
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      await refundGlobalDebit(msg);
      return reply.status(502).send(
        errorResponse('GLOBAL_PAYOUT_FAILED', `${currency} transfer failed: ${msg}. Balance has been restored.`, 502)
      );
    }

    if (payoutRes.status === 'failed') {
      await refundGlobalDebit(payoutRes.message || 'Global payout failed');
      return reply.status(502).send(
        errorResponse('GLOBAL_PAYOUT_FAILED', payoutRes.message || `${currency} transfer could not be completed`, 502)
      );
    }

    const normalizedStatus = String(payoutRes.status || 'PENDING').toUpperCase();
    await this.ledgerService.recordSpend(reference, {
      reference,
      userId: authUser.userId,
      amountUSDC,
      exchangeRateNGN: ngnRate,
      amountNGN: netPayoutAmount,
      feeNGN: feeInCurrency,
      currency,
      recipientBankCode: body.bankName || body.routingNumber || body.sortCode || currency,
      recipientAccountNumber: recipientIdentifier,
      recipientAccountName: recipientName,
      payoutProvider: String(payoutRes.provider).toUpperCase(),
      providerReference: payoutRes.providerReference,
      status: normalizedStatus,
      timestamp: new Date().toISOString(),
    });

    if (normalizedStatus === 'SUCCESS') {
      void this.ledgerService.getUserPushTokenAsync(authUser.userId).then((token) => {
        if (!token) return;
        return sendPushNotification(token, 'SPEND_COMPLETED', {
          reference,
          amount: netPayoutAmount,
          currency,
          recipientAccountName: recipientName,
        });
      }).catch(() => {});
    }

    return successResponse({
      reference,
      providerReference: payoutRes.providerReference,
      provider: payoutRes.provider,
      status: normalizedStatus,
      currency,
      amount: Number(netPayoutAmount.toFixed(2)),
      fee: feeInCurrency,
      newBalance: debit.newBalance,
      recipientName,
    });
  };
}
