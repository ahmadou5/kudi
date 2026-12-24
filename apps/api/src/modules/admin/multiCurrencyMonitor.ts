import { FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../../lib/prisma';

const TRACKED_ASSETS = ['USD', 'EUR', 'GBP', 'NGN', 'USDC'] as const;
const GLOBAL_CURRENCIES = ['USD', 'EUR', 'GBP'] as const;

interface ParsedConversionMetadata {
  fromAsset?: string;
  toAsset?: string;
  fromAmount?: number;
  toAmount?: number;
  rate?: number;
  resultingFromBalance?: number;
  resultingToBalance?: number;
}

function safeParseMetadata(raw?: string | null): ParsedConversionMetadata {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function createMultiCurrencyMonitorHandlers() {
  const getMultiCurrencyOverview = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = (request.query || {}) as {
      currency?: string;
      search?: string;
      limit?: string;
    };

    const currencyFilter = query.currency?.trim().toUpperCase() || 'ALL';
    const search = query.search?.trim().toLowerCase() || '';
    const parsedLimit = Number(query.limit);
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(200, Math.max(10, Math.floor(parsedLimit)))
      : 75;

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [balanceAgg, virtualAccountAgg, conversionRows, conversionCount24h, conversionCountAll, globalPayoutRows, recentVirtualAccounts] =
      await Promise.all([
        prisma.balanceAccount.groupBy({
          by: ['asset'],
          _sum: { availableUSDC: true, reservedUSDC: true },
          _count: { _all: true },
        }),
        prisma.virtualAccount.groupBy({
          by: ['currency', 'provider'],
          _count: { _all: true },
        }),
        prisma.ledgerEntry.findMany({
          where: { type: 'FX_CONVERT' },
          orderBy: { createdAt: 'desc' },
          take: limit,
          include: {
            user: {
              select: { id: true, email: true, fullName: true, username: true },
            },
          },
        }),
        prisma.ledgerEntry.count({
          where: { type: 'FX_CONVERT', createdAt: { gte: since24h } },
        }),
        prisma.ledgerEntry.count({
          where: { type: 'FX_CONVERT' },
        }),
        prisma.spendTransaction.findMany({
          where: {
            currency:
              currencyFilter !== 'ALL' &&
              (GLOBAL_CURRENCIES as readonly string[]).includes(currencyFilter)
                ? currencyFilter
                : { in: [...GLOBAL_CURRENCIES] },
          },
          orderBy: { createdAt: 'desc' },
          take: limit,
          include: {
            user: {
              select: { id: true, email: true, fullName: true, username: true },
            },
          },
        }),
        prisma.virtualAccount.findMany({
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: {
            user: {
              select: { id: true, email: true, fullName: true },
            },
          },
        }),
      ]);

    const balanceMap = new Map(
      balanceAgg.map((row) => [
        String(row.asset).toUpperCase(),
        {
          asset: String(row.asset).toUpperCase(),
          totalAvailable: Number(row._sum.availableUSDC || 0),
          totalReserved: Number(row._sum.reservedUSDC || 0),
          holdersCount: row._count._all,
        },
      ])
    );

    const vaCountByCurrency = new Map<string, number>();
    for (const row of virtualAccountAgg) {
      const curr = String(row.currency || 'NGN').toUpperCase();
      vaCountByCurrency.set(curr, (vaCountByCurrency.get(curr) || 0) + row._count._all);
    }

    const currencySummaries = TRACKED_ASSETS.map((asset) => {
      const entry = balanceMap.get(asset);
      return {
        asset,
        totalAvailable: entry?.totalAvailable ?? 0,
        totalReserved: entry?.totalReserved ?? 0,
        holdersCount: entry?.holdersCount ?? 0,
        virtualAccountsCount: vaCountByCurrency.get(asset) ?? 0,
      };
    });

    const conversions = conversionRows
      .map((row) => {
        const meta = safeParseMetadata(row.metadata);
        const fromAsset = String(meta.fromAsset || 'USDC').toUpperCase();
        const toAsset = String(meta.toAsset || 'NGN').toUpperCase();
        return {
          id: row.id,
          reference: row.referenceId,
          userId: row.userId,
          userName: row.user?.fullName || row.user?.username || row.user?.email || 'Unknown',
          userEmail: row.user?.email || '',
          fromAsset,
          toAsset,
          fromAmount: Number(meta.fromAmount ?? Math.abs(row.amountUSDC)),
          toAmount: Number(meta.toAmount ?? 0),
          rate: Number(meta.rate ?? 0),
          createdAt: row.createdAt.toISOString(),
        };
      })
      .filter((item) => {
        if (
          currencyFilter !== 'ALL' &&
          item.fromAsset !== currencyFilter &&
          item.toAsset !== currencyFilter
        ) {
          return false;
        }
        if (search) {
          const hay = `${item.userName} ${item.userEmail} ${item.reference} ${item.fromAsset} ${item.toAsset}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

    const globalPayouts = globalPayoutRows
      .map((row) => ({
        id: row.id,
        reference: row.reference,
        userId: row.userId,
        userName: row.user?.fullName || row.user?.username || row.user?.email || 'Unknown',
        userEmail: row.user?.email || '',
        currency: String(row.currency || 'USD').toUpperCase(),
        amountFiat: Number(row.amountNGN || 0),
        amountUSDC: Number(row.amountUSDC || 0),
        feeFiat: Number(row.feeNGN || 0),
        exchangeRate: Number(row.exchangeRateNGN || 0),
        recipientName: row.recipientAccountName,
        recipientAccount: row.recipientAccountNumber,
        recipientBankCode: row.recipientBankCode,
        provider: row.payoutProvider,
        status: row.status,
        failureReason: row.failureReason || null,
        createdAt: row.createdAt.toISOString(),
      }))
      .filter((item) => {
        if (!search) return true;
        const hay = `${item.userName} ${item.userEmail} ${item.reference} ${item.recipientName} ${item.currency} ${item.provider}`.toLowerCase();
        return hay.includes(search);
      });

    const virtualAccounts = recentVirtualAccounts
      .map((va) => ({
        id: va.id,
        userId: va.userId,
        userName: va.user?.fullName || va.user?.email || 'Unknown',
        userEmail: va.user?.email || '',
        currency: String(va.currency || 'NGN').toUpperCase(),
        provider: va.provider,
        bankName: va.bankName,
        accountName: va.accountName,
        accountNumber: va.accountNumber,
        iban: va.iban || null,
        routingNumber: va.routingNumber || null,
        sortCode: va.sortCode || null,
        createdAt: va.createdAt.toISOString(),
      }))
      .filter((va) => {
        if (currencyFilter !== 'ALL' && va.currency !== currencyFilter) return false;
        if (!search) return true;
        const hay = `${va.userName} ${va.userEmail} ${va.bankName} ${va.accountNumber} ${va.iban || ''} ${va.currency}`.toLowerCase();
        return hay.includes(search);
      });

    return reply.send({
      success: true,
      timestamp: new Date().toISOString(),
      totals: {
        conversions24h: conversionCount24h,
        conversionsAllTime: conversionCountAll,
        globalPayoutsCount: globalPayouts.length,
        globalVirtualAccountsCount:
          (vaCountByCurrency.get('USD') || 0) +
          (vaCountByCurrency.get('EUR') || 0) +
          (vaCountByCurrency.get('GBP') || 0),
      },
      currencies: currencySummaries,
      conversions,
      globalPayouts,
      virtualAccounts,
    });
  };

  return { getMultiCurrencyOverview };
}

