import { FastifyReply, FastifyRequest } from 'fastify';
import type { Server as SocketIOServer } from 'socket.io';
import { LedgerService } from '../../services/ledgerService';
import { RateService } from '../../services/rateService';
import { GlobalFiatCurrency, KYCTier, WalletAssetCode } from '@kudi/types';
import { GlobalFiatProviderRegistry } from '@kudi/payment-providers';
import { sendPushNotification } from '../../lib/notifications';
import { errorResponse, successResponse } from '../../utils/response';
import { dailyLimitForTier } from '../../utils/dailyLimits';
import { getAuthenticatedUser } from '../../utils/authGuards';
import { generateReference, verifyPinAsync } from '../../utils/hash';
import { checkPinLockout, clearPinFailures, recordPinFailure } from '../../utils/pinLockout';

const VALID_ASSETS: WalletAssetCode[] = ['USDC', 'NGN', 'USD', 'GBP', 'EUR'];
const VALID_GLOBAL_CURRENCIES: GlobalFiatCurrency[] = ['USD', 'GBP', 'EUR'];

export class BalanceController {
  private lastKnownFx: { EUR: number; GBP: number } = { EUR: 0.92, GBP: 0.79 };

  constructor(
    private ledgerService: LedgerService,
    private rateService: RateService,
    private globalFiatRegistry?: GlobalFiatProviderRegistry,
    private io?: SocketIOServer
  ) {}

  private async getUsdRates(): Promise<Record<WalletAssetCode, number>> {
    const [ngnRate, eurFx, gbpFx] = await Promise.all([
      this.rateService.ensureFreshRate(),
      this.rateService.getFxRate('USD', 'EUR').catch(() => null),
      this.rateService.getFxRate('USD', 'GBP').catch(() => null),
    ]);

    if (eurFx && Number.isFinite(eurFx.rate) && eurFx.rate > 0) {
      this.lastKnownFx.EUR = eurFx.rate;
    }
    if (gbpFx && Number.isFinite(gbpFx.rate) && gbpFx.rate > 0) {
      this.lastKnownFx.GBP = gbpFx.rate;
    }

    return {
      USDC: 1,
      USD: 1,
      EUR: this.lastKnownFx.EUR,
      GBP: this.lastKnownFx.GBP,
      NGN: ngnRate,
    };
  }

  public getBalance = async (request: FastifyRequest, _reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const [balances, user, rates] = await Promise.all([
      this.ledgerService.getMultiCurrencyBalancesAsync(userId),
      this.ledgerService.getUserAsync(userId),
      this.getUsdRates(),
    ]);

    const balanceUSDC = balances.USDC;
    const tier = user?.kycTier || KYCTier.UNVERIFIED;
    const dailyLimitNGN = dailyLimitForTier(tier);
    const currentRate = rates.NGN;
    const spendableNGN = balanceUSDC * currentRate;

    return successResponse({
      userId,
      balanceUSDC: balanceUSDC.toFixed(2),
      balances: {
        USDC: Number(balances.USDC.toFixed(6)),
        NGN: Number(balances.NGN.toFixed(2)),
        USD: Number(balances.USD.toFixed(2)),
        GBP: Number(balances.GBP.toFixed(2)),
        EUR: Number(balances.EUR.toFixed(2)),
      },
      rates,
      currentRateNGN: currentRate,
      spendableNGN: Math.floor(spendableNGN),
      kycTier: tier,
      kycStatus: user?.kycStatus || 'NOT_STARTED',
      dailyLimitNGN,
      lastUpdated: this.rateService.getRateState().lastUpdated,
    });
  };

  public convertCurrency = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    if (!authUser?.userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication required', 401));
    }

    if (this.rateService.isPaused()) {
      return reply
        .status(503)
        .send(errorResponse('RATE_ENGINE_PAUSED', 'Currency conversion is temporarily paused while FX rates are under review.', 503));
    }

    const body = (request.body || {}) as {
      fromAsset?: string;
      toAsset?: string;
      amount?: number;
      pin?: string;
    };

    const user = await this.ledgerService.getUserAsync(authUser.userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    // Enforce transaction PIN with lockout protection
    const lockout = await checkPinLockout(request.server, authUser.userId);
    if (lockout.locked) {
      return reply.status(429).send(
        errorResponse(
          'PIN_LOCKED',
          `Too many failed PIN attempts. Try again in ${Math.ceil((lockout.retryAfterSec || 900) / 60)} minute(s).`,
          429
        )
      );
    }

    const pinValid = await verifyPinAsync(body.pin || '', user.pinHash);
    if (!pinValid) {
      const fail = await recordPinFailure(request.server, authUser.userId);
      if (fail.locked) {
        return reply.status(429).send(
          errorResponse('PIN_LOCKED', 'Too many failed PIN attempts. Your PIN has been locked for 15 minutes.', 429)
        );
      }
      return reply.status(401).send(errorResponse('INVALID_PIN', 'Incorrect transaction PIN entered', 401));
    }
    await clearPinFailures(request.server, authUser.userId);

    const fromAsset = String(body.fromAsset || '').toUpperCase() as WalletAssetCode;
    const toAsset = String(body.toAsset || '').toUpperCase() as WalletAssetCode;
    const amount = Number(body.amount);

    if (!VALID_ASSETS.includes(fromAsset) || !VALID_ASSETS.includes(toAsset)) {
      return reply.status(400).send(errorResponse('INVALID_ASSET', 'Supported assets: USDC, NGN, USD, GBP, EUR', 400));
    }
    if (fromAsset === toAsset) {
      return reply.status(400).send(errorResponse('SAME_ASSET', 'Source and target currencies must differ', 400));
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return reply.status(400).send(errorResponse('INVALID_AMOUNT', 'Amount must be greater than zero', 400));
    }

    const rates = await this.getUsdRates();
    const amountInUsd = amount / rates[fromAsset];
    const toFactor = toAsset === 'USDC' ? 1e6 : 100;
    const toAmount = Math.round(amountInUsd * rates[toAsset] * toFactor) / toFactor;
    const crossRate = rates[toAsset] / rates[fromAsset];

    if (!(toAmount > 0)) {
      return reply.status(400).send(errorResponse('AMOUNT_TOO_SMALL', 'Converted amount is too small', 400));
    }

    const reference = generateReference('CONV');
    const conv = await this.ledgerService.convertCurrencyAsync({
      userId: authUser.userId,
      fromAsset,
      toAsset,
      fromAmount: amount,
      toAmount,
      rate: crossRate,
      reference,
    });

    if (!conv.success) {
      return reply.status(400).send(errorResponse('CONVERSION_FAILED', conv.error || 'Could not convert currency', 400));
    }

    return successResponse({
      reference,
      fromAsset,
      toAsset,
      fromAmount: fromAsset === 'USDC' ? Number(amount.toFixed(6)) : Number(amount.toFixed(2)),
      toAmount,
      rate: Number(crossRate.toFixed(6)),
      balances: conv.balances,
    });
  };

  public provisionGlobalVirtualAccount = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const body = (request.body || {}) as { currency?: string };
    const currency = String(body.currency || '').toUpperCase() as GlobalFiatCurrency;

    if (!VALID_GLOBAL_CURRENCIES.includes(currency)) {
      return reply.status(400).send(errorResponse('INVALID_CURRENCY', 'Currency must be USD, GBP, or EUR', 400));
    }

    const user = await this.ledgerService.getUserAsync(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }
    if (user.kycTier !== KYCTier.TIER_2) {
      return reply.status(403).send(
        errorResponse('KYC_TIER_2_REQUIRED', `Tier 2 KYC is required to provision a ${currency} virtual account.`, 403)
      );
    }

    const existing = await this.ledgerService.getUserVirtualAccountsAsync(userId);
    const match = existing.find((a) => a.currency.toUpperCase() === currency);
    if (match) {
      return successResponse({ account: match, alreadyExisted: true });
    }

    if (!this.globalFiatRegistry) {
      return reply.status(503).send(errorResponse('PROVIDER_UNAVAILABLE', 'Global fiat provider registry not initialized', 503));
    }

    void (async () => {
      try {
        const details = await this.globalFiatRegistry!.provisionVirtualAccountWithFailover({
          userId,
          currency,
          fullName: user.fullName || user.email?.split('@')[0] || 'Kudi User',
          email: user.email || `${userId}@kudi.app`,
        });

        const saved = {
          accountNumber: details.accountNumber,
          accountName: details.accountName,
          bankName: details.bankName,
          bankCode: details.bankCode,
          currency: details.currency,
          provider: details.provider.toUpperCase(),
          routingNumber: details.routingNumber,
          iban: details.iban,
          sortCode: details.sortCode,
          bicSwift: details.bic,
          bic: details.bic,
          bankAddress: details.bankAddress,
          railLabel: details.railLabel,
          metadata: {
            ...(details.metadata || {}),
            railLabel: details.railLabel,
            ...(details.externalAccountId ? { externalAccountId: details.externalAccountId } : {}),
          },
        };
        await this.ledgerService.addVirtualAccount(userId, saved);

        this.ledgerService.addNotification(
          userId,
          `Your ${currency} Account is Ready`,
          `Your dedicated ${currency} account (${details.bankName}) is active. You can now receive ${details.railLabel} transfers.`,
          'VIRTUAL_ACCOUNT_READY',
          { currency, bankName: details.bankName, accountNumber: details.accountNumber, railLabel: details.railLabel }
        );

        const pushToken = await this.ledgerService.getUserPushTokenAsync(userId);
        if (pushToken) {
          void sendPushNotification(pushToken, 'VIRTUAL_ACCOUNT_READY', {
            currency,
            bankName: details.bankName,
            accountNumber: details.accountNumber,
            railLabel: details.railLabel,
          }).catch(() => {});
        }

        // Emit to the user's authenticated Socket.io room (`userId`)
        this.io?.to(userId).emit('virtual_account:ready', {
          currency,
          account: saved,
        });
      } catch (err: any) {
        const reason = err?.message || `Could not provision ${currency} virtual account.`;
        console.warn(`[BalanceController] Async ${currency} provisioning failed for ${userId}:`, reason);
        this.io?.to(userId).emit('virtual_account:failed', {
          currency,
          message: reason,
        });
      }
    })();

    return reply.status(202).send(
      successResponse({
        status: 'provisioning',
        currency,
        message: `We are setting up your ${currency} account. You will receive a push notification as soon as it is ready.`,
      })
    );
  };

  public getTransactions = async (request: FastifyRequest, _reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const transactions = await this.ledgerService.getUserTransactionsAsync(userId);
    return successResponse({ transactions, total: transactions.length });
  };

  public getVirtualAccounts = async (request: FastifyRequest, _reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const accounts = await this.ledgerService.getUserVirtualAccountsAsync(userId);
    return successResponse({ accounts });
  };
}
