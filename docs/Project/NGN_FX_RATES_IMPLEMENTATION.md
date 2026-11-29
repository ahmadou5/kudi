# Naira (NGN) to Other Currencies Fetching — Architecture & Implementation Reference

This document provides the complete end-to-end architecture and full source code for how **Metropolis (Kudi)** fetches, caches, and displays **Naira (`NGN`) ↔ Foreign Currency (`USD`, `EUR`, `GBP`, `JPY`, `CAD`, `CHF`, `AUD`, `CNY`) and Stablecoin (`USDC`/`USDT`)** exchange rates across the Worker, API, SDK, and Mobile Wallet app.

---

## 1. End-to-End Architecture Overview

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ 1. Upstream FX & Crypto Providers                                            │
│    • OpenER-API:       https://open.er-api.com/v6/latest/{BASE}              │
│    • CoinGecko:        https://api.coingecko.com/api/v3/simple/price?...     │
│    • ExchangeRate-API: https://api.exchangerate-api.com/v4/latest/{BASE}     │
│    • Frankfurter:      https://api.frankfurter.app/latest?from={A}&to={B}    │
└───────────────────────────────┬──────────────────────────────┬───────────────┘
                                │                              │
         (Every 30s BullMQ job) │                              │ (On-demand pair query,
                                ▼                              │  5-min in-memory TTL)
┌───────────────────────────────────────────────┐              │
│ 2. Worker Rate Poller                         │              │
│    apps/worker/src/processors/                │              │
│    ratePollerProcessor.ts                     │              │
│    • Polls USD/USDT/USDC → NGN                │              │
│    • Applies 1% spread (rawRate * 0.99)       │              │
│    • Writes snapshot to Prisma `RateFeedLog`  │              │
└───────────────────────────────┬───────────────┘              │
                                │                              │
                                ▼                              ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ 3. API RateService (`apps/api/src/services/rateService.ts`)                  │
│    • `ensureFreshRate()` / `fetchLiveRate()`:                                │
│      Reads latest `RateFeedLog` (<15m old) or falls back to upstream APIs.   │
│    • `getFxRate(from, to)`:                                                  │
│      - Identity (`from === to`) → 1                                          │
│      - `USD ↔ NGN` → uses internal `currentRateNGN` (`ngnPerUsd` or `1/r`)   │
│      - Other pairs (`EUR→NGN`, `GBP→NGN`, etc.) → 5-min `fxCache` +          │
│        3-provider waterfall (OpenER-API → ExchangeRate-API → Frankfurter)    │
│        with stale-cache fallback if all providers fail.                      │
│                                                                              │
│    Endpoints (`apps/api/src/modules/admin/admin.routes.ts`):                 │
│    • GET /api/v1/rates/current          → Engine NGN/USD rate state          │
│    • GET /api/v1/rates/fx?from=X&to=Y   → Any currency pair FX rate          │
│    • POST /api/v1/admin/rate-override   → Manual admin rate override         │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ 4. Shared Contracts & SDK                                                    │
│    • `packages/api-contracts/src/index.ts` → `apiRoutes.rates.{current,fx}`  │
│    • `packages/sdk/src/index.ts`           → `sdk.getCurrentRates()`,        │
│                                              `sdk.getFxRate(from, to)`       │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ 5. Mobile Wallet Hooks & Screens (`apps/wallet`)                             │
│    • `src/constants/currencies.ts`    → `MAJOR_CURRENCIES` (8 fiat codes)    │
│    • `src/hooks/useMajorFxRates.ts`   → Parallel `Promise.allSettled` fetch  │
│                                         of `sdk.getFxRate(code, 'NGN')`      │
│    • `src/hooks/useKudiWallet.ts`     → 5s poll of `sdk.getCurrentRates()`   │
│    • `app/settings/rates.tsx`         → "Exchange rates" screen showing      │
│                                         `1 CODE = ₦X` and `₦1 = Y CODE`      │
│    • `src/components/BalanceCarousel.tsx` → Live NGN conversion & bank sheet │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Database Schema (`packages/database/prisma/schema.prisma`)

The worker persists USD/NGN rate snapshots to `RateFeedLog`, which the API reads on demand:

```prisma
model RateFeedLog {
  id          String   @id @default(uuid())
  source      String
  bidRate     Float
  askRate     Float
  blendedRate Float
  createdAt   DateTime @default(now())
}
```

---

## 3. Worker Rate Poller (`apps/worker/src/processors/ratePollerProcessor.ts`)

Scheduled every **30 seconds** on the `rate-poller` BullMQ queue (`apps/worker/src/index.ts`).

```ts
import { prisma } from '@kudi/database';

async function fetchLiveExchangeRate(): Promise<{ rawRate: number; source: string }> {
  const providers = [
    {
      name: 'OpenER-API (USD/NGN)',
      fetch: async () => {
        const res = await fetch('https://open.er-api.com/v6/latest/USD', {
          headers: { 'User-Agent': 'KudiRateEngine/1.0' }
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as any;
        const rate = data?.rates?.NGN;
        if (rate && !isNaN(rate) && rate > 500) return Number(rate);
        throw new Error('Invalid rate payload from OpenER-API');
      }
    },
    {
      name: 'CoinGecko (USDT/USDC)',
      fetch: async () => {
        const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=tether,usd-coin&vs_currencies=ngn', {
          headers: { 'User-Agent': 'KudiRateEngine/1.0' }
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as any;
        const rate = data?.tether?.ngn || data?.['usd-coin']?.ngn;
        if (rate && !isNaN(rate) && rate > 500) return Number(rate);
        throw new Error('Invalid rate payload from CoinGecko');
      }
    },
    {
      name: 'ExchangeRate-API (USD/NGN)',
      fetch: async () => {
        const res = await fetch('https://api.exchangerate-api.com/v4/latest/USD', {
          headers: { 'User-Agent': 'KudiRateEngine/1.0' }
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as any;
        const rate = data?.rates?.NGN;
        if (rate && !isNaN(rate) && rate > 500) return Number(rate);
        throw new Error('Invalid rate payload from ExchangeRate-API');
      }
    }
  ];

  for (const provider of providers) {
    try {
      const rawRate = await provider.fetch();
      return { rawRate, source: provider.name };
    } catch (err: any) {
      console.warn(`[RateEngine] ⚠️ Provider ${provider.name} failed:`, err?.message || err);
    }
  }

  // Static baseline safety fallback if all live external APIs fail
  return { rawRate: 1585.50, source: 'STATIC_FALLBACK' };
}

export async function pollRateEngine(): Promise<{ rawP2PRate: number; blendedRate: number }> {
  console.log('📈 [Rate Engine] Polling live market rates (USDC/USDT -> NGN)...');

  const { rawRate, source } = await fetchLiveExchangeRate();
  const spreadMultiplier = 0.99; // 1% spread margin for liquidity buffer
  const blendedRate = Math.floor(rawRate * spreadMultiplier);

  console.log(`📊 [Rate Engine] Updated live rate (${source}): 1 USDC = ₦${blendedRate} NGN (Raw Market: ₦${rawRate.toFixed(2)})`);

  try {
    await prisma.rateFeedLog.create({
      data: {
        source,
        bidRate: rawRate,
        askRate: rawRate + 2,
        blendedRate: blendedRate,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`⚠️ [Rate Engine] RateFeedLog skip: ${msg}`);
  }

  return { rawP2PRate: rawRate, blendedRate };
}
```

---

## 4. Backend Rate & Multi-Currency FX Service (`apps/api/src/services/rateService.ts`)

Handles both the platform `USD ↔ NGN` settlement rate and general `from → to` FX queries (e.g., `EUR → NGN`, `GBP → NGN`, `NGN → USD`) with a 5-minute in-memory cache (`FX_CACHE_TTL_MS`) and 3-provider failover (`OpenER-API`, `ExchangeRate-API`, `Frankfurter`).

```ts
import { prisma } from '@kudi/database';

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
  lastUpdated: string;
  isStale: boolean;
  isManualOverride: boolean;
}

export class RateService {
  private state: RateState = {
    currentRateNGN: 1585.50,
    rawP2PRateNGN: 1600.00,
    spreadPercentage: 0.9,
    lastUpdated: new Date().toISOString(),
    isStale: false,
    isManualOverride: false
  };

  private rateUpdateListeners: Array<(state: RateState) => void> = [];
  // In-memory FX cache: key = "EUR:NGN", value = { rate, fetchedAt }
  private fxCache = new Map<string, FxCacheEntry>();
  private readonly FX_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
  // Throttle for on-demand rate refresh (worker owns the actual polling loop)
  private lastRefreshAttemptAt = 0;
  private readonly REFRESH_MIN_INTERVAL_MS = 30_000;

  public getRateState(): RateState {
    return this.state;
  }

  public getCurrentRate(): number {
    return this.state.currentRateNGN;
  }

  public async ensureFreshRate(): Promise<number> {
    if (this.state.isManualOverride) return this.state.currentRateNGN;
    const now = Date.now();
    if (now - this.lastRefreshAttemptAt < this.REFRESH_MIN_INTERVAL_MS) {
      return this.state.currentRateNGN;
    }
    this.lastRefreshAttemptAt = now;
    return this.fetchLiveRate();
  }

  public setRateOverride(newRateNGN: number): RateState {
    this.state.currentRateNGN = newRateNGN;
    this.state.isManualOverride = true;
    this.state.lastUpdated = new Date().toISOString();
    this.notifyListeners();
    return this.state;
  }

  public onRateUpdate(listener: (state: RateState) => void) {
    this.rateUpdateListeners.push(listener);
  }

  private notifyListeners() {
    this.rateUpdateListeners.forEach(listener => listener(this.state));
  }

  public async fetchLiveRate(): Promise<number> {
    if (this.state.isManualOverride) return this.state.currentRateNGN;

    // 1. Check database rate feed log first (populated by worker rate engine)
    try {
      const latestLog = await prisma.rateFeedLog.findFirst({
        orderBy: { createdAt: 'desc' }
      });
      if (latestLog && latestLog.blendedRate > 0) {
        const ageMs = Date.now() - new Date(latestLog.createdAt).getTime();
        if (ageMs < 15 * 60 * 1000) { // Fresh within 15 mins
          this.state.rawP2PRateNGN = Number(latestLog.bidRate);
          this.state.currentRateNGN = Number(latestLog.blendedRate);
          this.state.lastUpdated = new Date(latestLog.createdAt).toISOString();
          this.state.isStale = false;
          this.notifyListeners();
          return this.state.currentRateNGN;
        }
      }
    } catch {
      // Ignore DB error, proceed to fetch directly from APIs
    }

    // 2. Direct provider fallback if DB log is missing/stale
    const providers = [
      {
        name: 'OpenER-API',
        fetch: async () => {
          const res = await fetch('https://open.er-api.com/v6/latest/USD', {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' }
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = data?.rates?.NGN;
          if (rate && !isNaN(rate) && rate > 500) return Number(rate);
          throw new Error('Invalid rate payload from OpenER-API');
        }
      },
      {
        name: 'CoinGecko',
        fetch: async () => {
          const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=tether,usd-coin&vs_currencies=ngn', {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' }
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = data?.tether?.ngn || data?.['usd-coin']?.ngn;
          if (rate && !isNaN(rate) && rate > 500) return Number(rate);
          throw new Error('Invalid rate payload from CoinGecko');
        }
      },
      {
        name: 'ExchangeRate-API',
        fetch: async () => {
          const res = await fetch('https://api.exchangerate-api.com/v4/latest/USD', {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' }
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = data?.rates?.NGN;
          if (rate && !isNaN(rate) && rate > 500) return Number(rate);
          throw new Error('Invalid rate payload from ExchangeRate-API');
        }
      }
    ];

    for (const provider of providers) {
      try {
        const rawPrice = await provider.fetch();
        this.state.rawP2PRateNGN = rawPrice;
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

  /**
   * Fetch a live FX rate for any currency pair (e.g. EUR→NGN, GBP→NGN, NGN→USD).
   * Results are cached for FX_CACHE_TTL_MS (5 minutes) to avoid hammering providers.
   */
  public async getFxRate(from: string, to: string): Promise<FxRateResult> {
    const normalFrom = from.toUpperCase();
    const normalTo = to.toUpperCase();

    // Identity
    if (normalFrom === normalTo) {
      return { from: normalFrom, to: normalTo, rate: 1, updatedAt: new Date().toISOString(), isStale: false };
    }

    // Special case: use our internal engine for NGN↔USD (most accurate for the platform)
    if ((normalFrom === 'NGN' && normalTo === 'USD') || (normalFrom === 'USD' && normalTo === 'NGN')) {
      const ngnPerUsd = this.getCurrentRate();
      const rate = normalFrom === 'NGN' ? 1 / ngnPerUsd : ngnPerUsd;
      return {
        from: normalFrom,
        to: normalTo,
        rate,
        updatedAt: this.state.lastUpdated,
        isStale: this.state.isStale,
      };
    }

    const cacheKey = `${normalFrom}:${normalTo}`;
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
          const res = await fetch(`https://open.er-api.com/v6/latest/${normalFrom}`, {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' },
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = data?.rates?.[normalTo];
          if (rate && !isNaN(rate) && rate > 0) return Number(rate);
          throw new Error(`No ${normalTo} rate in OpenER-API response`);
        },
      },
      {
        name: 'ExchangeRate-API',
        fetch: async () => {
          const res = await fetch(`https://api.exchangerate-api.com/v4/latest/${normalFrom}`, {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' },
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = data?.rates?.[normalTo];
          if (rate && !isNaN(rate) && rate > 0) return Number(rate);
          throw new Error(`No ${normalTo} rate in ExchangeRate-API response`);
        },
      },
      {
        name: 'Frankfurter',
        fetch: async () => {
          const res = await fetch(`https://api.frankfurter.app/latest?from=${normalFrom}&to=${normalTo}`, {
            headers: { 'User-Agent': 'KudiRateEngine/1.0' },
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as any;
          const rate = data?.rates?.[normalTo];
          if (rate && !isNaN(rate) && rate > 0) return Number(rate);
          throw new Error(`No ${normalTo} rate in Frankfurter response`);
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

    // All providers failed — return stale cache if we have one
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
```

---

## 5. Fastify API Routes & Controllers

### Routes (`apps/api/src/modules/admin/admin.routes.ts`)
```ts
server.get(apiRoutes.rates.current, controller.getCurrentRates);
server.get('/api/rates/current', controller.getCurrentRates);
server.get(apiRoutes.rates.fx, controller.getFxRate);
server.get('/api/rates/fx', controller.getFxRate);
server.post(apiRoutes.admin.rateOverride, { preHandler: requireAdmin }, controller.overrideRate);
```

### Controller Handlers (`apps/api/src/modules/admin/admin.controller.ts`)
```ts
public getCurrentRates = async (request: FastifyRequest, reply: FastifyReply) => {
  return successResponse(this.rateService.getRateState());
};

public getFxRate = async (request: FastifyRequest, reply: FastifyReply) => {
  const { from = 'USD', to = 'USD' } = request.query as { from?: string; to?: string };
  if (!from || !to) {
    return reply.status(400).send(errorResponse('INVALID_PARAMS', '`from` and `to` query params are required', 400));
  }
  try {
    const result = await this.rateService.getFxRate(from, to);
    return successResponse(result);
  } catch (err: any) {
    return reply.status(502).send(errorResponse('FX_UNAVAILABLE', err?.message || 'FX rate unavailable', 502));
  }
};
```

---

## 6. API Contracts & SDK Client

### `packages/api-contracts/src/index.ts`
```ts
export const apiRoutes = {
  // ...
  rates: {
    current: '/api/v1/rates/current',
    fx: '/api/v1/rates/fx'
  },
};
```

### `packages/sdk/src/index.ts`
```ts
async getCurrentRates() {
  const res = await this.send(`${apiRoutes.rates.current}`);
  return this.parseJson(res);
}

async getFxRate(from: string, to = 'USD') {
  const params = new URLSearchParams({ from, to });
  const res = await this.send(`${apiRoutes.rates.fx}?${params.toString()}`);
  return this.parseJson<{ from: string; to: string; rate: number; updatedAt: string; isStale: boolean }>(res);
}
```

---

## 7. Wallet Currency Constants & React Query Hooks

### Major Currencies List (`apps/wallet/src/constants/currencies.ts`)
```ts
export interface MajorCurrency {
  code: string;
  name: string;
  flag: string;
}

/** Fiat currencies the platform quotes against the Naira. */
export const MAJOR_CURRENCIES: MajorCurrency[] = [
  { code: 'USD', name: 'US Dollar', flag: '🇺🇸' },
  { code: 'EUR', name: 'Euro', flag: '🇪🇺' },
  { code: 'GBP', name: 'British Pound', flag: '🇬🇧' },
  { code: 'JPY', name: 'Japanese Yen', flag: '🇯🇵' },
  { code: 'CAD', name: 'Canadian Dollar', flag: '🇨🇦' },
  { code: 'CHF', name: 'Swiss Franc', flag: '🇨🇭' },
  { code: 'AUD', name: 'Australian Dollar', flag: '🇦🇺' },
  { code: 'CNY', name: 'Chinese Yuan', flag: '🇨🇳' }
];
```

### Parallel Multi-Currency Hook (`apps/wallet/src/hooks/useMajorFxRates.ts`)
Fetches how many `NGN` one unit of each major currency buys (`sdk.getFxRate(currency.code, 'NGN')`), resolving all pairs in parallel via `Promise.allSettled` so one failed currency never blocks the rest:

```ts
import { useQuery } from '@tanstack/react-query';
import { sdk } from '../lib/sdk';
import { MAJOR_CURRENCIES, MajorCurrency } from '../constants/currencies';

export interface CurrencyRate extends MajorCurrency {
  /** How many NGN one unit of `code` buys. */
  rate: number;
  updatedAt: string;
  isStale: boolean;
}

export function useMajorFxRates() {
  return useQuery<CurrencyRate[]>({
    queryKey: ['fx-rates', 'NGN', 'majors'],
    queryFn: async () => {
      const settled = await Promise.allSettled(
        MAJOR_CURRENCIES.map(async (currency: MajorCurrency) => {
          const res = await sdk.getFxRate(currency.code, 'NGN');
          const data = res?.data;
          if (!data?.rate || !isFinite(data.rate) || data.rate <= 0) {
            throw new Error(`Rate unavailable for ${currency.code}`);
          }
          return {
            ...currency,
            rate: data.rate,
            updatedAt: data.updatedAt,
            isStale: !!data.isStale
          };
        })
      );

      const rates = settled
        .filter((result): result is PromiseFulfilledResult<CurrencyRate> => result.status === 'fulfilled')
        .map((result) => result.value);

      if (rates.length === 0) throw new Error('Unable to load exchange rates');
      return rates;
    },
    staleTime: 30_000,
    refetchInterval: 60_000
  });
}
```

### Real-Time Wallet NGN Rate Poll (`apps/wallet/src/hooks/useKudiWallet.ts`)
```ts
const rateQuery = useQuery({
  queryKey: ['fx-rate', 'NGN'],
  queryFn: async () => {
    const res = await sdk.getCurrentRates();
    return res?.data || null;
  },
  refetchInterval: 5000,
  staleTime: 4000
});

const rateNGN =
  (rateQuery.data as any)?.currentRateNGN ||
  balanceQuery.data?.currentRateNGN ||
  1585.50;
```

---

## 8. Wallet UI Presentation (`apps/wallet/app/settings/rates.tsx`)

Displays both directions for every currency:
1. **Direct rate** (`1 CODE = ₦X,XXX.XX`): formatted via `formatNaira(rate.rate)`
2. **Inverse Naira rate** (`₦1 = 0.XXXX CODE`): computed via `1 / rate.rate` (`formatPerNaira(rate.rate)`)

```tsx
/** ₦ per unit, grouped, always 2 decimals — e.g. ₦1,585.50 */
const formatNaira = (value: number) =>
  `₦${value.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Inverse rate — ₦1 buys e.g. 0.000631 USD */
const formatPerNaira = (rate: number) => {
  const inverse = 1 / rate;
  const text = inverse >= 0.01 ? inverse.toFixed(4) : Number(inverse.toPrecision(3)).toString();
  return text;
};
```

In `BalanceCarousel.tsx` (`apps/wallet/src/components/BalanceCarousel.tsx`), when a user opens a virtual bank account deposit sheet (`NGN`, `USD`, `EUR`, `GBP`), it also fetches the live pair against `USD`:

```tsx
useEffect(() => {
  const currency = activeBottomSheet?.type === 'bank' && activeBottomSheet.bankData?.currency;
  if (!currency) { setLiveRate(null); return; }
  if (currency === 'USD') { setLiveRate({ rate: 1, updatedAt: new Date() }); return; }
  setLiveRateLoading(true);
  sdk.getFxRate(currency, 'USD')
    .then(res => {
      if (res?.data?.rate) {
        setLiveRate({ rate: res.data.rate, updatedAt: new Date(res.data.updatedAt) });
      }
    })
    .catch(() => {})
    .finally(() => setLiveRateLoading(false));
}, [activeBottomSheet?.bankData?.currency]);
```
