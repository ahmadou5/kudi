import { prisma } from '@kudi/database';
import type { RateSourceData } from '@kudi/types';

export interface FxRateResult {
  from: string;
  to: string;
  rate: number;
  updatedAt: string;
  isStale: boolean;
}

interface FxCacheEntry {
  rate: number;
  fetchedAt: number;
}

export interface RateState {
  currentRateNGN: number;
  rawP2PRateNGN: number;
  spreadPercentage: number;
  sources: RateSourceData[];
  binanceP2PRate?: number;
  bybitP2PRate?: number;
  lastUpdated: string;
  isStale: boolean;
  isManualOverride: boolean;
  paused: boolean;
  manualOverrideRate?: number;
}

const RATE_TIMEOUT_MS = 10_000;
const APP_CONFIG_RATE_SPREAD = 'rate_spread_pct';
const APP_CONFIG_RATE_PAUSED = 'rate_engine_paused';
const APP_CONFIG_RATE_OVERRIDE = 'rate_manual_override';

export class RateService {
  private state: RateState = {
    currentRateNGN: 1585.50,
    rawP2PRateNGN: 1600.00,
    spreadPercentage: 0.9,
    sources: [],
    lastUpdated: new Date(0).toISOString(),
    // Mark boot fallback as stale until the first live/DB rate fetch succeeds
    isStale: true,
    isManualOverride: false,
    paused: false
  };

  private rateUpdateListeners: Array<(state: RateState) => void> = [];
  private fxCache = new Map<string, FxCacheEntry>();
  private readonly FX_CACHE_TTL_MS = 5 * 60 * 1000;
  private lastRefreshAttemptAt = 0;
  private readonly REFRESH_MIN_INTERVAL_MS = 30_000;

  public getRateState(): RateState {
    return {
      ...this.state,
      sources: [...this.state.sources],
    };
  }

  public getCurrentRate(): number {
    return this.state.currentRateNGN;
  }

  public isPaused(): boolean {
    return this.state.paused;
  }

  /**
   * Loads persisted spread, pause flag, and manual override from AppConfig at startup.
   */
  public async loadPersistedConfig(): Promise<void> {
    try {
      const rows = await prisma.appConfig.findMany({
        where: {
          key: { in: [APP_CONFIG_RATE_SPREAD, APP_CONFIG_RATE_PAUSED, APP_CONFIG_RATE_OVERRIDE] }
        }
      });

      for (const row of rows) {
        try {
          const parsed = JSON.parse(row.value);
          if (row.key === APP_CONFIG_RATE_SPREAD && typeof parsed?.spreadPercentage === 'number' && Number.isFinite(parsed.spreadPercentage)) {
            this.state.spreadPercentage = parsed.spreadPercentage;
          }
          if (row.key === APP_CONFIG_RATE_PAUSED && typeof parsed?.paused === 'boolean') {
            this.state.paused = parsed.paused;
          }
          if (row.key === APP_CONFIG_RATE_OVERRIDE && typeof parsed?.newRateNGN === 'number' && parsed.newRateNGN > 0) {
            this.state.currentRateNGN = parsed.newRateNGN;
            this.state.manualOverrideRate = parsed.newRateNGN;
            this.state.isManualOverride = true;
            this.state.isStale = false;
            this.state.lastUpdated = parsed.updatedAt || row.updatedAt.toISOString();
          }
        } catch {
          // Ignore malformed JSON
        }
      }
    } catch (err: any) {
      console.warn('[RateService] Failed to load persisted rate config:', err?.message || err);
    }
  }

  public async setPaused(paused: boolean): Promise<RateState> {
    this.state.paused = Boolean(paused);
    this.state.lastUpdated = new Date().toISOString();
    try {
      await prisma.appConfig.upsert({
        where: { key: APP_CONFIG_RATE_PAUSED },
        update: { value: JSON.stringify({ paused: this.state.paused, updatedAt: this.state.lastUpdated }) },
        create: { key: APP_CONFIG_RATE_PAUSED, value: JSON.stringify({ paused: this.state.paused, updatedAt: this.state.lastUpdated }) }
      });
    } catch (err: any) {
      console.warn('[RateService] Failed to persist rate_engine_paused:', err?.message || err);
    }
    this.notifyListeners();
    return this.getRateState();
  }

  public async ensureFreshRate(): Promise<number> {
    if (this.state.isManualOverride) return this.state.currentRateNGN;
    const now = Date.now();
    if (!this.state.isStale && now - this.lastRefreshAttemptAt < this.REFRESH_MIN_INTERVAL_MS) {
      return this.state.currentRateNGN;
    }
    this.lastRefreshAttemptAt = now;
    return this.fetchLiveRate();
  }

  public setRateOverride(newRateNGN: number): RateState {
    this.state.currentRateNGN = newRateNGN;
    this.state.manualOverrideRate = newRateNGN;
    this.state.isManualOverride = true;
    this.state.isStale = false;
    this.state.lastUpdated = new Date().toISOString();

    void prisma.appConfig.upsert({
      where: { key: APP_CONFIG_RATE_OVERRIDE },
      update: { value: JSON.stringify({ newRateNGN, updatedAt: this.state.lastUpdated }) },
      create: { key: APP_CONFIG_RATE_OVERRIDE, value: JSON.stringify({ newRateNGN, updatedAt: this.state.lastUpdated }) }
    }).catch((err: any) => console.warn('[RateService] Failed to persist manual override:', err?.message || err));

    this.notifyListeners();
    return this.getRateState();
  }

  public async clearRateOverride(): Promise<RateState> {
    this.state.isManualOverride = false;
    this.state.manualOverrideRate = undefined;
    this.lastRefreshAttemptAt = 0;

    await prisma.appConfig.delete({ where: { key: APP_CONFIG_RATE_OVERRIDE } }).catch(() => {});

    await this.fetchLiveRate();
    this.notifyListeners();
    return this.getRateState();
  }

  public setSpreadPercentage(spreadPercentage: number): RateState {
    this.state.spreadPercentage = spreadPercentage;
    if (!this.state.isManualOverride && this.state.rawP2PRateNGN > 0) {
      this.state.currentRateNGN = Number((this.state.rawP2PRateNGN * (1 - spreadPercentage / 100)).toFixed(2));
    }
    this.state.lastUpdated = new Date().toISOString();

    void prisma.appConfig.upsert({
      where: { key: APP_CONFIG_RATE_SPREAD },
      update: { value: JSON.stringify({ spreadPercentage, updatedAt: this.state.lastUpdated }) },
      create: { key: APP_CONFIG_RATE_SPREAD, value: JSON.stringify({ spreadPercentage, updatedAt: this.state.lastUpdated }) }
    }).catch((err: any) => console.warn('[RateService] Failed to persist spread:', err?.message || err));

    this.notifyListeners();
    return this.getRateState();
  }

  public onRateUpdate(listener: (state: RateState) => void) {
    this.rateUpdateListeners.push(listener);
  }

  private notifyListeners() {
    const snapshot = this.getRateState();
    this.rateUpdateListeners.forEach(listener => listener(snapshot));
  }

  public async fetchBinanceP2PRate(): Promise<number | null> {
    try {
      const res = await fetch('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'KudiRateEngine/1.0',
        },
        body: JSON.stringify({
          asset: 'USDT',
          fiat: 'NGN',
          tradeType: 'SELL',
          page: 1,
          rows: 5,
          payTypes: [],
          publisherType: null,
        }),
        signal: AbortSignal.timeout(RATE_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: Array<{ adv?: { price?: string } }> };
      const prices = (json.data || [])
        .map((item) => Number(item?.adv?.price))
        .filter((p) => Number.isFinite(p) && p > 500);
      if (prices.length === 0) return null;
      return prices.reduce((a, b) => a + b, 0) / prices.length;
    } catch {
      return null;
    }
  }

  public async fetchBybitP2PRate(): Promise<number | null> {
    try {
      const res = await fetch('https://api2.bybit.com/fiat/otc/item/online', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'KudiRateEngine/1.0',
        },
        body: JSON.stringify({
          userId: '',
          tokenId: 'USDT',
          currencyId: 'NGN',
          payment: [],
          side: '0',
          size: '5',
          page: '1',
          amount: '',
        }),
        signal: AbortSignal.timeout(RATE_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { result?: { items?: Array<{ price?: string }> } };
      const prices = (json.result?.items || [])
        .map((item) => Number(item?.price))
        .filter((p) => Number.isFinite(p) && p > 500);
      if (prices.length === 0) return null;
      return prices.reduce((a, b) => a + b, 0) / prices.length;
    } catch {
      return null;
    }
  }

  /**
   * Computes a blended average from available P2P quotes (Binance P2P + Bybit P2P).
   */
  public computeBlendedP2PRate(binanceRate: number | null, bybitRate: number | null): number | null {
    const valid = [binanceRate, bybitRate].filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 500);
    if (valid.length === 0) return null;
    const avg = valid.reduce((sum, v) => sum + v, 0) / valid.length;
    return Math.round(avg * 100) / 100;
  }

  public async fetchLiveRate(): Promise<number> {
    if (this.state.isManualOverride) return this.state.currentRateNGN;

    // 1. Check fresh DB RateFeedLog first (populated by worker rate-poller)
    try {
      const latestLog = await prisma.rateFeedLog.findFirst({
        orderBy: { createdAt: 'desc' }
      });
      if (latestLog && latestLog.blendedRate > 0) {
        const ageMs = Date.now() - new Date(latestLog.createdAt).getTime();
        if (ageMs < 15 * 60 * 1000) {
          const raw = Number(latestLog.bidRate) || Number(latestLog.blendedRate);
          this.state.rawP2PRateNGN = raw;
          this.state.binanceP2PRate = Number(latestLog.bidRate) || undefined;
          this.state.bybitP2PRate = Number(latestLog.askRate) || undefined;
          this.state.currentRateNGN =
            Math.round(raw * (1 - this.state.spreadPercentage / 100) * 100) / 100;
          this.state.lastUpdated = new Date(latestLog.createdAt).toISOString();
          this.state.isStale = false;
          this.notifyListeners();
          return this.state.currentRateNGN;
        }
      }
    } catch {
      // Ignore DB error, proceed to live APIs
    }

    // 2. Fetch Binance P2P & Bybit P2P in parallel for true blended Nigerian P2P market rate
    const nowTs = Date.now();
    const [binanceRate, bybitRate] = await Promise.all([
      this.fetchBinanceP2PRate(),
      this.fetchBybitP2PRate(),
    ]);

    const blendedP2P = this.computeBlendedP2PRate(binanceRate, bybitRate);
    if (blendedP2P !== null) {
      const sources: RateSourceData[] = [];
      if (binanceRate !== null) {
        sources.push({ source: 'binance_p2p', bidRate: binanceRate, askRate: binanceRate, timestamp: nowTs });
      }
      if (bybitRate !== null) {
        sources.push({ source: 'bybit_p2p', bidRate: bybitRate, askRate: bybitRate, timestamp: nowTs });
      }
      this.state.rawP2PRateNGN = blendedP2P;
      this.state.binanceP2PRate = binanceRate ?? undefined;
      this.state.bybitP2PRate = bybitRate ?? undefined;
      this.state.sources = sources;
      this.state.currentRateNGN = Math.round(blendedP2P * (1 - this.state.spreadPercentage / 100) * 100) / 100;
      this.state.lastUpdated = new Date().toISOString();
      this.state.isStale = false;
      this.notifyListeners();
      return this.state.currentRateNGN;
    }

    // 3. Fallback to global FX / crypto oracle APIs if P2P endpoints are rate-limited or unreachable
    const fallbackProviders: Array<{ source: RateSourceData['source']; fetch: () => Promise<number> }> = [
      {
        source: 'opener_api',
        fetch: async () => {
          const res = await fetch('https://open.er-api.com/v6/latest/USD', {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' },
            signal: AbortSignal.timeout(RATE_TIMEOUT_MS),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = Number(data?.rates?.NGN);
          if (Number.isFinite(rate) && rate > 500) return rate;
          throw new Error('Invalid rate payload from OpenER-API');
        }
      },
      {
        source: 'coingecko',
        fetch: async () => {
          const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=tether,usd-coin&vs_currencies=ngn', {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' },
            signal: AbortSignal.timeout(RATE_TIMEOUT_MS),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = Number(data?.tether?.ngn || data?.['usd-coin']?.ngn);
          if (Number.isFinite(rate) && rate > 500) return rate;
          throw new Error('Invalid rate payload from CoinGecko');
        }
      },
      {
        source: 'exchangerate_api',
        fetch: async () => {
          const res = await fetch('https://api.exchangerate-api.com/v4/latest/USD', {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' },
            signal: AbortSignal.timeout(RATE_TIMEOUT_MS),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = Number(data?.rates?.NGN);
          if (Number.isFinite(rate) && rate > 500) return rate;
          throw new Error('Invalid rate payload from ExchangeRate-API');
        }
      }
    ];

    for (const provider of fallbackProviders) {
      try {
        const rawPrice = await provider.fetch();
        this.state.rawP2PRateNGN = rawPrice;
        this.state.sources = [{ source: provider.source, bidRate: rawPrice, askRate: rawPrice, timestamp: Date.now() }];
        this.state.currentRateNGN = Math.round(rawPrice * (1 - this.state.spreadPercentage / 100) * 100) / 100;
        this.state.lastUpdated = new Date().toISOString();
        this.state.isStale = false;
        this.notifyListeners();
        return this.state.currentRateNGN;
      } catch {
        // Try next provider
      }
    }

    this.state.isStale = true;
    return this.state.currentRateNGN;
  }

  public async getFxRate(from: string, to: string): Promise<FxRateResult> {
    const normalFrom = from.toUpperCase();
    const normalTo = to.toUpperCase();

    if (normalFrom === normalTo || (normalFrom === 'USDC' && normalTo === 'USD') || (normalFrom === 'USD' && normalTo === 'USDC')) {
      return { from: normalFrom, to: normalTo, rate: 1, updatedAt: new Date().toISOString(), isStale: false };
    }

    const effectiveFrom = normalFrom === 'USDC' ? 'USD' : normalFrom;
    const effectiveTo = normalTo === 'USDC' ? 'USD' : normalTo;

    if ((effectiveFrom === 'NGN' && effectiveTo === 'USD') || (effectiveFrom === 'USD' && effectiveTo === 'NGN')) {
      const ngnPerUsd = await this.ensureFreshRate();
      const rate = effectiveFrom === 'NGN' ? 1 / ngnPerUsd : ngnPerUsd;
      return {
        from: normalFrom,
        to: normalTo,
        rate,
        updatedAt: this.state.lastUpdated,
        isStale: this.state.isStale,
      };
    }

    const cacheKey = `${effectiveFrom}:${effectiveTo}`;
    const cached = this.fxCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < this.FX_CACHE_TTL_MS) {
      return {
        from: normalFrom,
        to: normalTo,
        rate: cached.rate,
        updatedAt: new Date(cached.fetchedAt).toISOString(),
        isStale: false,
      };
    }

    const providers: Array<{ name: string; fetch: () => Promise<number> }> = [
      {
        name: 'OpenER-API',
        fetch: async () => {
          const res = await fetch(`https://open.er-api.com/v6/latest/${effectiveFrom}`, {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' },
            signal: AbortSignal.timeout(RATE_TIMEOUT_MS),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = Number(data?.rates?.[effectiveTo]);
          if (Number.isFinite(rate) && rate > 0) return rate;
          throw new Error(`No ${effectiveTo} rate in OpenER-API response`);
        },
      },
      {
        name: 'ExchangeRate-API',
        fetch: async () => {
          const res = await fetch(`https://api.exchangerate-api.com/v4/latest/${effectiveFrom}`, {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' },
            signal: AbortSignal.timeout(RATE_TIMEOUT_MS),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = Number(data?.rates?.[effectiveTo]);
          if (Number.isFinite(rate) && rate > 0) return rate;
          throw new Error(`No ${effectiveTo} rate in ExchangeRate-API response`);
        },
      },
      {
        name: 'Frankfurter',
        fetch: async () => {
          const res = await fetch(`https://api.frankfurter.app/latest?from=${effectiveFrom}&to=${effectiveTo}`, {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' },
            signal: AbortSignal.timeout(RATE_TIMEOUT_MS),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = Number(data?.rates?.[effectiveTo]);
          if (Number.isFinite(rate) && rate > 0) return rate;
          throw new Error(`No ${effectiveTo} rate in Frankfurter response`);
        },
      },
    ];

    for (const provider of providers) {
      try {
        const rate = await provider.fetch();
        this.fxCache.set(cacheKey, { rate, fetchedAt: Date.now() });
        return {
          from: normalFrom,
          to: normalTo,
          rate,
          updatedAt: new Date().toISOString(),
          isStale: false,
        };
      } catch {
        // Try next provider
      }
    }

    if (cached) {
      return {
        from: normalFrom,
        to: normalTo,
        rate: cached.rate,
        updatedAt: new Date(cached.fetchedAt).toISOString(),
        isStale: true,
      };
    }

    throw new Error(`Unable to fetch FX rate for ${normalFrom}→${normalTo} from any provider`);
  }
}
