import { prisma } from '@kudi/database';
import {
  applySpreadToRate,
  blendP2PQuotes,
  computeMedian,
  DEFAULT_RATE_SPREAD_PCT,
  extractBinanceP2PAdPrices,
  extractBybitP2PAdPrices,
  parseRateEnginePausedConfig,
  parseRateSpreadConfig,
  type P2PRateQuote
} from '../lib/helpers';
import { upsertOperatorAlert } from '../lib/alerts';

const RATE_FETCH_TIMEOUT_MS = 10_000;
const FX_CROSS_RATE_TTL_MS = 5 * 60_000;
const MIN_VALID_NGN_RATE = 500;

let lastCrossRatesFetchedAt = 0;

interface UpstreamRateResult {
  source: string;
  bidRate: number;
  askRate: number;
  rawRate: number;
}

export interface RatePollResult {
  rawP2PRate: number;
  blendedRate: number;
  bidRate?: number;
  askRate?: number;
  source?: string;
  paused?: boolean;
  isStale?: boolean;
}

async function fetchBinanceSide(asset: 'USDT' | 'USDC', tradeType: 'SELL' | 'BUY'): Promise<number | null> {
  const res = await fetch('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'KudiRateEngine/1.0'
    },
    body: JSON.stringify({
      asset,
      fiat: 'NGN',
      tradeType,
      rows: 10,
      page: 1,
      payTypes: [],
      publisherType: null
    }),
    signal: AbortSignal.timeout(RATE_FETCH_TIMEOUT_MS)
  });

  if (!res.ok) {
    throw new Error(`Binance P2P HTTP ${res.status} (${asset}/${tradeType})`);
  }

  const payload = await res.json();
  const prices = extractBinanceP2PAdPrices(payload, MIN_VALID_NGN_RATE);
  return computeMedian(prices);
}

async function fetchBinanceP2PQuote(): Promise<P2PRateQuote> {
  let lastErr: Error | null = null;
  for (const asset of ['USDT', 'USDC'] as const) {
    try {
      const [sellMedian, buyMedian] = await Promise.all([
        fetchBinanceSide(asset, 'SELL'),
        fetchBinanceSide(asset, 'BUY')
      ]);
      if (sellMedian !== null && buyMedian !== null) {
        return {
          source: `binance_p2p_${asset.toLowerCase()}`,
          bidRate: sellMedian,
          askRate: buyMedian
        };
      }
      lastErr = new Error(`Binance P2P returned incomplete ${asset}/NGN orderbook`);
    } catch (err: unknown) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr ?? new Error('Binance P2P unavailable');
}

async function fetchBybitSide(tokenId: 'USDT' | 'USDC', side: '0' | '1'): Promise<number | null> {
  const res = await fetch('https://api2.bybit.com/fiat/otc/item/online', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'KudiRateEngine/1.0'
    },
    body: JSON.stringify({
      tokenId,
      currencyId: 'NGN',
      side,
      size: '10',
      page: '1',
      payment: []
    }),
    signal: AbortSignal.timeout(RATE_FETCH_TIMEOUT_MS)
  });

  if (!res.ok) {
    throw new Error(`Bybit P2P HTTP ${res.status} (${tokenId}/side=${side})`);
  }

  const payload = await res.json();
  const prices = extractBybitP2PAdPrices(payload, MIN_VALID_NGN_RATE);
  return computeMedian(prices);
}

async function fetchBybitP2PQuote(): Promise<P2PRateQuote> {
  let lastErr: Error | null = null;
  for (const tokenId of ['USDT', 'USDC'] as const) {
    try {
      // On Bybit OTC API: side "0" = user sells crypto for NGN (bid), side "1" = user buys crypto with NGN (ask)
      const [bidMedian, askMedian] = await Promise.all([
        fetchBybitSide(tokenId, '0'),
        fetchBybitSide(tokenId, '1')
      ]);
      if (bidMedian !== null && askMedian !== null) {
        return {
          source: `bybit_p2p_${tokenId.toLowerCase()}`,
          bidRate: bidMedian,
          askRate: askMedian
        };
      }
      lastErr = new Error(`Bybit P2P returned incomplete ${tokenId}/NGN orderbook`);
    } catch (err: unknown) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr ?? new Error('Bybit P2P unavailable');
}

async function fetchLiveExchangeRate(): Promise<{ result: UpstreamRateResult | null; errors: string[] }> {
  const errors: string[] = [];

  // Primary Tier: Binance P2P + Bybit P2P blended average (real bid & ask)
  const p2pResults = await Promise.allSettled([fetchBinanceP2PQuote(), fetchBybitP2PQuote()]);
  const p2pQuotes: P2PRateQuote[] = [];

  for (const settled of p2pResults) {
    if (settled.status === 'fulfilled') {
      p2pQuotes.push(settled.value);
    } else {
      const msg = settled.reason instanceof Error ? settled.reason.message : String(settled.reason);
      errors.push(msg);
      console.warn(`[RateEngine] ⚠️ P2P source failed: ${msg}`);
    }
  }

  const blendedP2P = blendP2PQuotes(p2pQuotes);
  if (blendedP2P) {
    return {
      result: {
        source: blendedP2P.source,
        bidRate: blendedP2P.bidRate,
        askRate: blendedP2P.askRate,
        rawRate: blendedP2P.midRate
      },
      errors
    };
  }

  // Fallback Tier: OpenER-API / CoinGecko / ExchangeRate-API ONLY if both P2P sources failed
  const fallbackProviders: Array<{ name: string; fetchRate: () => Promise<number> }> = [
    {
      name: 'opener_api',
      fetchRate: async () => {
        const res = await fetch('https://open.er-api.com/v6/latest/USD', {
          headers: { 'User-Agent': 'KudiRateEngine/1.0' },
          signal: AbortSignal.timeout(RATE_FETCH_TIMEOUT_MS)
        });
        if (!res.ok) throw new Error(`OpenER-API HTTP ${res.status}`);
        const data = (await res.json()) as { rates?: { NGN?: number } };
        const rate = Number(data?.rates?.NGN);
        if (Number.isFinite(rate) && rate >= MIN_VALID_NGN_RATE) return rate;
        throw new Error('Invalid NGN rate payload from OpenER-API');
      }
    },
    {
      name: 'coingecko',
      fetchRate: async () => {
        const res = await fetch(
          'https://api.coingecko.com/api/v3/simple/price?ids=tether,usd-coin&vs_currencies=ngn',
          {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' },
            signal: AbortSignal.timeout(RATE_FETCH_TIMEOUT_MS)
          }
        );
        if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
        const data = (await res.json()) as {
          tether?: { ngn?: number };
          'usd-coin'?: { ngn?: number };
        };
        const rates = [Number(data?.tether?.ngn), Number(data?.['usd-coin']?.ngn)].filter(
          (r) => Number.isFinite(r) && r >= MIN_VALID_NGN_RATE
        );
        if (rates.length > 0) {
          return Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 100) / 100;
        }
        throw new Error('Invalid NGN rate payload from CoinGecko');
      }
    },
    {
      name: 'exchangerate_api',
      fetchRate: async () => {
        const res = await fetch('https://api.exchangerate-api.com/v4/latest/USD', {
          headers: { 'User-Agent': 'KudiRateEngine/1.0' },
          signal: AbortSignal.timeout(RATE_FETCH_TIMEOUT_MS)
        });
        if (!res.ok) throw new Error(`ExchangeRate-API HTTP ${res.status}`);
        const data = (await res.json()) as { rates?: { NGN?: number } };
        const rate = Number(data?.rates?.NGN);
        if (Number.isFinite(rate) && rate >= MIN_VALID_NGN_RATE) return rate;
        throw new Error('Invalid NGN rate payload from ExchangeRate-API');
      }
    }
  ];

  for (const provider of fallbackProviders) {
    try {
      const rawRate = Math.round((await provider.fetchRate()) * 100) / 100;
      return {
        result: {
          source: provider.name,
          // Spot FX fallbacks publish a single mid-market rate; never fabricate an artificial ask offset
          bidRate: rawRate,
          askRate: rawRate,
          rawRate
        },
        errors
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${provider.name}: ${msg}`);
      console.warn(`[RateEngine] ⚠️ Fallback provider ${provider.name} failed: ${msg}`);
    }
  }

  return { result: null, errors };
}

/**
 * Fetch and cache live USD -> EUR / GBP cross-rates in `AppConfig('fx_cross_rates')`
 * so the API and mobile app never rely on hardcoded 0.92 / 0.79 estimates.
 */
export async function pollFxCrossRates(force = false): Promise<{ EUR: number; GBP: number; updatedAt: string } | null> {
  const now = Date.now();
  if (!force && lastCrossRatesFetchedAt > 0 && now - lastCrossRatesFetchedAt < FX_CROSS_RATE_TTL_MS) {
    return null;
  }

  const providers: Array<{ name: string; url: string }> = [
    { name: 'OpenER-API', url: 'https://open.er-api.com/v6/latest/USD' },
    { name: 'ExchangeRate-API', url: 'https://api.exchangerate-api.com/v4/latest/USD' },
    { name: 'Frankfurter', url: 'https://api.frankfurter.app/latest?from=USD&to=EUR,GBP' }
  ];

  for (const provider of providers) {
    try {
      const res = await fetch(provider.url, {
        headers: { 'User-Agent': 'KudiRateEngine/1.0' },
        signal: AbortSignal.timeout(RATE_FETCH_TIMEOUT_MS)
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { rates?: { EUR?: number; GBP?: number } };
      const eur = Number(data?.rates?.EUR);
      const gbp = Number(data?.rates?.GBP);
      if (Number.isFinite(eur) && eur > 0 && Number.isFinite(gbp) && gbp > 0) {
        const payload = {
          EUR: Math.round(eur * 10_000) / 10_000,
          GBP: Math.round(gbp * 10_000) / 10_000,
          updatedAt: new Date().toISOString()
        };
        await prisma.appConfig.upsert({
          where: { key: 'fx_cross_rates' },
          update: { value: JSON.stringify(payload) },
          create: { key: 'fx_cross_rates', value: JSON.stringify(payload) }
        });
        lastCrossRatesFetchedAt = now;
        console.log(
          `💱 [Rate Engine] Updated fx_cross_rates (${provider.name}): 1 USD = €${payload.EUR} EUR | £${payload.GBP} GBP`
        );
        return payload;
      }
    } catch (err: unknown) {
      console.warn(
        `[RateEngine] ⚠️ Cross-rate fetch via ${provider.name} failed:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return null;
}

async function loadAdminRateSettings(): Promise<{ spreadPercentage: number; paused: boolean }> {
  try {
    const configs = await prisma.appConfig.findMany({
      where: { key: { in: ['rate_spread_pct', 'rate_engine_paused'] } }
    });
    const byKey = new Map(configs.map((row) => [row.key, row.value]));
    return {
      spreadPercentage: parseRateSpreadConfig(byKey.get('rate_spread_pct'), DEFAULT_RATE_SPREAD_PCT),
      paused: parseRateEnginePausedConfig(byKey.get('rate_engine_paused'))
    };
  } catch (err: unknown) {
    console.warn(
      `[RateEngine] ⚠️ Failed to load admin rate config from AppConfig (using defaults):`,
      err instanceof Error ? err.message : String(err)
    );
    return { spreadPercentage: DEFAULT_RATE_SPREAD_PCT, paused: false };
  }
}

export async function pollRateEngine(): Promise<RatePollResult> {
  // Always keep USD/EUR/GBP cross-rates refreshed independently (throttled every 5m)
  const crossRatesPromise = pollFxCrossRates().catch((err: unknown) => {
    console.warn('[RateEngine] Cross-rate refresh warning:', err instanceof Error ? err.message : String(err));
    return null;
  });

  const { spreadPercentage, paused } = await loadAdminRateSettings();
  if (paused) {
    await crossRatesPromise;
    console.log('⏸️ [Rate Engine] Rate engine paused by admin config (rate_engine_paused) — skipping live rate write.');
    return { rawP2PRate: 0, blendedRate: 0, paused: true, isStale: false };
  }

  console.log(`📈 [Rate Engine] Polling live market rates (USDC/USDT -> NGN, spread=${spreadPercentage}%)...`);

  const [{ result, errors }] = await Promise.all([fetchLiveExchangeRate(), crossRatesPromise]);

  // Fail loudly without polluting RateFeedLog with a synthetic static fallback row
  if (!result) {
    const summary = errors.join('; ') || 'All upstream rate providers unreachable';
    console.error(
      `❌ [Rate Engine] All upstream FX rate sources failed — NOT writing synthetic fallback into RateFeedLog: ${summary}`
    );

    await upsertOperatorAlert({
      type: 'RATE_FEED_DOWN',
      severity: 'CRITICAL',
      title: 'Live NGN FX Rate Feeds Down',
      body: `All upstream NGN rate sources failed (Binance P2P, Bybit P2P, OpenER-API, CoinGecko, ExchangeRate-API). Last known live rate remains active without writing a static fallback. Errors: ${summary.slice(0, 500)}`,
      reference: 'rate-poller',
      metadata: {
        errors,
        failedAt: new Date().toISOString()
      }
    });

    throw new Error(`[RateEngine] All upstream FX sources failed: ${summary}`);
  }

  const blendedRate = applySpreadToRate(result.rawRate, spreadPercentage);

  console.log(
    `📊 [Rate Engine] Updated live rate (${result.source}): 1 USDC = ₦${blendedRate.toFixed(2)} NGN ` +
    `(Bid: ₦${result.bidRate.toFixed(2)}, Ask: ₦${result.askRate.toFixed(2)}, Mid: ₦${result.rawRate.toFixed(2)}, Spread: ${spreadPercentage}%)`
  );

  try {
    await prisma.rateFeedLog.create({
      data: {
        source: result.source,
        bidRate: result.bidRate,
        askRate: result.askRate,
        blendedRate
      }
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`⚠️ [Rate Engine] RateFeedLog write failed: ${msg}`);
  }

  return {
    rawP2PRate: result.rawRate,
    blendedRate,
    bidRate: result.bidRate,
    askRate: result.askRate,
    source: result.source,
    paused: false,
    isStale: false
  };
}
