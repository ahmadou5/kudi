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
import { generateReference } from '../../utils/hash';

const VALID_ASSETS: WalletAssetCode[] = ['USDC', 'NGN', 'USD', 'GBP', 'EUR'];
const VALID_GLOBAL_CURRENCIES: GlobalFiatCurrency[] = ['USD', 'GBP', 'EUR'];

// Baseline USD cross-rates (1 USD = X currency); NGN always comes from live RateService
const DEFAULT_USD_CROSS = {
  USD: 1,
  USDC: 1,
  EUR: 0.92,
  GBP: 0.79,
};

export class BalanceController {
  constructor(
    private ledgerService: LedgerService,
    private rateService: RateService,
    private globalFiatRegistry?: GlobalFiatProviderRegistry,
    private io?: SocketIOServer
  ) {}

  private async getUsdRates(): Promise<Record<WalletAssetCode, number>> {
    const ngnRate = await this.rateService.ensureFreshRate();
    return {
      USDC: 1,
      USD: DEFAULT_USD_CROSS.USD,
      EUR: DEFAULT_USD_CROSS.EUR,
      GBP: DEFAULT_USD_CROSS.GBP,
      NGN: ngnRate,
    };
  }

  public getBalance = async (request: FastifyRequest, _reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const balances = await this.ledgerService.getMultiCurrencyBalancesAsync(userId);
    const balanceUSDC = balances.USDC;
    const user = this.ledgerService.getUser(userId);
    const tier = user?.kycTier || KYCTier.UNVERIFIED;
    const dailyLimitNGN = dailyLimitForTier(tier);
    const rates = await this.getUsdRates();
    const currentRate = rates.NGN;
    const spendableNGN = balanceUSDC * currentRate;

    return successResponse({
      userId,
      balanceUSDC: balanceUSDC.toFixed(2),
      balances: {
        USDC: Number(balances.USDC.toFixed(2)),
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

    const body = (request.body || {}) as {
      fromAsset?: string;
      toAsset?: string;
      amount?: number;
    };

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
    // Convert fromAsset -> USD -> toAsset
    const amountInUsd = amount / rates[fromAsset];
    const toAmount = Math.round(amountInUsd * rates[toAsset] * 100) / 100;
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
      fromAmount: Number(amount.toFixed(2)),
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

    const user = this.ledgerService.getUser(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }
    if (user.kycTier !== KYCTier.TIER_2) {
      return reply.status(403).send(
        errorResponse('KYC_TIER_2_REQUIRED', `Tier 2 KYC is required to provision a ${currency} virtual account.`, 403)
      );
    }

    // Check if user already has a virtual account for this currency
    const existing = await this.ledgerService.getUserVirtualAccountsAsync(userId);
    const match = existing.find((a) => a.currency.toUpperCase() === currency);
    if (match) {
      return successResponse({ account: match, alreadyExisted: true });
    }

    if (!this.globalFiatRegistry) {
      return reply.status(503).send(errorResponse('PROVIDER_UNAVAILABLE', 'Global fiat provider registry not initialized', 503));
    }

    // Kick off provisioning asynchronously so the user isn't blocked on the screen.
    // As soon as the partner returns the virtual account, we persist it, send a
    // push + in-app notification, and emit `virtual_account:ready` over Socket.io.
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
        };
        await this.ledgerService.addVirtualAccount(userId, saved);

        this.ledgerService.addNotification(
          userId,
          `Your ${currency} Account is Ready`,
          `Your dedicated ${currency} account (${details.bankName}) is active. You can now receive ${details.railLabel} transfers.`,
          'VIRTUAL_ACCOUNT_READY',
          { currency, bankName: details.bankName, accountNumber: details.accountNumber, railLabel: details.railLabel }
        );

        if (user.expoPushToken) {
          void sendPushNotification(user.expoPushToken, 'VIRTUAL_ACCOUNT_READY', {
            currency,
            bankName: details.bankName,
            accountNumber: details.accountNumber,
            railLabel: details.railLabel,
          }).catch(() => {});
        }

        this.io?.to(`user:${userId}`).emit('virtual_account:ready', {
          currency,
          account: { ...saved, ...details },
        });
      } catch (err: any) {
        const reason = err?.message || `Could not provision ${currency} virtual account.`;
        console.warn(`[BalanceController] Async ${currency} provisioning failed for ${userId}:`, reason);
        this.io?.to(`user:${userId}`).emit('virtual_account:failed', {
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
