'use client';

import * as React from 'react';
import { Search, X } from 'lucide-react';

export interface ChainInfo {
  id: 'solana' | 'monad' | 'stellar';
  name: string;
  token: string;
  logo: string;
  invertInDark?: boolean;
}

export interface TokenInfo {
  symbol: 'USDC' | 'AUSD';
  name: string;
  logo: string;
}

export interface BankLogoInfo {
  code: string;
  name: string;
  short: string;
  logo: string;
  fallbackBg: string;
  fallbackFg: string;
}

export const NIGERIAN_BANKS_API_URL = 'https://nigerianbanks.xyz/';

export const SUPPORTED_CHAINS: ChainInfo[] = [
  {
    id: 'solana',
    name: 'Solana',
    token: 'USDC (SPL)',
    logo: '/logos/solana.png',
  },
  {
    id: 'monad',
    name: 'Monad',
    token: 'AUSD · USDC',
    logo: '/logos/monad.png',
  },
  {
    id: 'stellar',
    name: 'Stellar',
    token: 'USDC (Stellar)',
    logo: '/logos/stellar.svg',
    invertInDark: true,
  },
];

export const SUPPORTED_TOKENS: TokenInfo[] = [
  { symbol: 'USDC', name: 'USD Coin', logo: '/logos/usdc.png' },
  { symbol: 'AUSD', name: 'Agora USD', logo: '/logos/ausd.png' },
];

/** Matches BANK_BRAND_META from apps/wallet/src/components/wallet/BankPickerModal.tsx */
const BANK_BRAND_META: Record<string, { bg: string; fg: string; badge: string; shortName?: string; localLogo?: string }> = {
  '058': { bg: '#DD4F05', fg: '#FFFFFF', badge: 'GTB', shortName: 'GTBank', localLogo: '/logos/gtbank.png' },
  '999992': { bg: '#1DCF9F', fg: '#0B132B', badge: 'OPay', shortName: 'OPay', localLogo: '/logos/banks/opay.png' },
  '50515': { bg: '#0361F0', fg: '#FFFFFF', badge: 'MP', shortName: 'Moniepoint', localLogo: '/logos/banks/moniepoint.png' },
  '999991': { bg: '#6E34FF', fg: '#FFFFFF', badge: 'Palm', shortName: 'PalmPay', localLogo: '/logos/banks/palmpay.png' },
  '044': { bg: '#FF6B00', fg: '#FFFFFF', badge: 'ACC', shortName: 'Access Bank', localLogo: '/logos/banks/access.png' },
  '057': { bg: '#E30613', fg: '#FFFFFF', badge: 'ZEN', shortName: 'Zenith Bank', localLogo: '/logos/zenith.png' },
  '50211': { bg: '#40196D', fg: '#FFFFFF', badge: 'K.', shortName: 'Kuda', localLogo: '/logos/banks/kuda.png' },
  '033': { bg: '#D91E2A', fg: '#FFFFFF', badge: 'UBA', shortName: 'UBA', localLogo: '/logos/banks/uba.png' },
  '011': { bg: '#003B65', fg: '#FFFFFF', badge: 'FBN', shortName: 'First Bank', localLogo: '/logos/banks/firstbank.png' },
  '035': { bg: '#9A0065', fg: '#FFFFFF', badge: 'WEM', shortName: 'Wema Bank', localLogo: '/logos/banks/wema.png' },
  '221': { bg: '#0033A1', fg: '#FFFFFF', badge: 'STB', shortName: 'Stanbic IBTC', localLogo: '/logos/banks/stanbic.png' },
  '070': { bg: '#008751', fg: '#FFFFFF', badge: 'FID', shortName: 'Fidelity Bank', localLogo: '/logos/banks/fidelity.png' },
  '214': { bg: '#5C2D91', fg: '#FFFFFF', badge: 'FCMB', shortName: 'FCMB' },
  '232': { bg: '#D71920', fg: '#FFFFFF', badge: 'STR', shortName: 'Sterling Bank' },
  '050': { bg: '#005B82', fg: '#FFFFFF', badge: 'ECO', shortName: 'Ecobank' },
  '101': { bg: '#FDB913', fg: '#0B132B', badge: 'PRV', shortName: 'Providus Bank' },
};

const POPULAR_CODES = [
  '058', '999992', '50515', '999991', '044', '057',
  '50211', '033', '011', '035', '221', '070',
];

const BANK_PALETTE = [
  '#0A84FF', '#30D158', '#FF9F0A', '#FF375F', '#BF5AF2',
  '#32ADE6', '#FF6961', '#5AC8FA', '#AC8E68', '#34C759',
];

function bankInitialColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return BANK_PALETTE[Math.abs(hash) % BANK_PALETTE.length];
}

function makeShortBadge(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 3).toUpperCase();
}

export const TOP_NIGERIAN_BANKS: BankLogoInfo[] = [
  { code: '058', name: 'GTBank', short: 'GTB', logo: '/logos/gtbank.png', fallbackBg: '#DD4F05', fallbackFg: '#FFFFFF' },
  { code: '999992', name: 'OPay', short: 'OPay', logo: '/logos/banks/opay.png', fallbackBg: '#1DCF9F', fallbackFg: '#0B132B' },
  { code: '50515', name: 'Moniepoint', short: 'MP', logo: '/logos/banks/moniepoint.png', fallbackBg: '#0361F0', fallbackFg: '#FFFFFF' },
  { code: '999991', name: 'PalmPay', short: 'Palm', logo: '/logos/banks/palmpay.png', fallbackBg: '#6E34FF', fallbackFg: '#FFFFFF' },
  { code: '044', name: 'Access Bank', short: 'ACC', logo: '/logos/banks/access.png', fallbackBg: '#FF6B00', fallbackFg: '#FFFFFF' },
  { code: '057', name: 'Zenith Bank', short: 'ZEN', logo: '/logos/zenith.png', fallbackBg: '#E30613', fallbackFg: '#FFFFFF' },
  { code: '50211', name: 'Kuda', short: 'K.', logo: '/logos/banks/kuda.png', fallbackBg: '#40196D', fallbackFg: '#FFFFFF' },
  { code: '033', name: 'UBA', short: 'UBA', logo: '/logos/banks/uba.png', fallbackBg: '#D91E2A', fallbackFg: '#FFFFFF' },
  { code: '011', name: 'First Bank', short: 'FBN', logo: '/logos/banks/firstbank.png', fallbackBg: '#003B65', fallbackFg: '#FFFFFF' },
  { code: '035', name: 'Wema Bank', short: 'WEM', logo: '/logos/banks/wema.png', fallbackBg: '#9A0065', fallbackFg: '#FFFFFF' },
  { code: '221', name: 'Stanbic IBTC', short: 'STB', logo: '/logos/banks/stanbic.png', fallbackBg: '#0033A1', fallbackFg: '#FFFFFF' },
  { code: '070', name: 'Fidelity Bank', short: 'FID', logo: '/logos/banks/fidelity.png', fallbackBg: '#008751', fallbackFg: '#FFFFFF' },
];

// Session cache matching apps/wallet/src/hooks/useBanks.ts
let cachedBanks: BankLogoInfo[] | null = null;

/**
 * Fetches the live Nigerian bank directory + logo URLs from https://nigerianbanks.xyz/
 * (same source & fallback logic as apps/wallet/src/hooks/useBanks.ts).
 */
export function useNigerianBanks() {
  const [banks, setBanks] = React.useState<BankLogoInfo[]>(cachedBanks ?? TOP_NIGERIAN_BANKS);
  const [totalCount, setTotalCount] = React.useState<number>(cachedBanks ? cachedBanks.length : 284);

  React.useEffect(() => {
    if (cachedBanks) {
      setBanks(cachedBanks);
      setTotalCount(cachedBanks.length);
      return;
    }

    let cancelled = false;
    fetch(NIGERIAN_BANKS_API_URL)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled || !Array.isArray(json) || json.length === 0) return;
        const normalized: BankLogoInfo[] = [];
        const seen = new Set<string>();

        for (const raw of json) {
          if (!raw || typeof raw.code !== 'string' || typeof raw.name !== 'string') continue;
          if (seen.has(raw.code)) continue;
          seen.add(raw.code);

          const meta = BANK_BRAND_META[raw.code];
          const logoUrl =
            meta?.localLogo ||
            (typeof raw.logo === 'string' && raw.logo.startsWith('http')
              ? raw.logo
              : raw.slug
              ? `https://nigerianbanks.xyz/logo/${raw.slug}.png`
              : '');

          normalized.push({
            code: raw.code,
            name: meta?.shortName || raw.name,
            short: meta?.badge || makeShortBadge(raw.name),
            logo: logoUrl,
            fallbackBg: meta?.bg || bankInitialColor(raw.name),
            fallbackFg: meta?.fg || '#FFFFFF',
          });
        }

        // Put popular banks first in canonical order
        const byCode = new Map(normalized.map((b) => [b.code, b]));
        const ordered: BankLogoInfo[] = [];
        const used = new Set<string>();
        for (const code of POPULAR_CODES) {
          const hit = byCode.get(code) || TOP_NIGERIAN_BANKS.find((b) => b.code === code);
          if (hit) {
            ordered.push(hit);
            used.add(hit.code);
          }
        }
        for (const b of normalized) {
          if (!used.has(b.code)) ordered.push(b);
        }

        cachedBanks = ordered;
        setBanks(ordered);
        setTotalCount(Math.max(ordered.length, 284));
      })
      .catch(() => {
        // Offline fallback already loaded
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return { banks, totalCount };
}

export function ChainLogoAvatar({
  chain,
  size = 'sm',
}: {
  chain: ChainInfo;
  size?: 'xs' | 'sm' | 'md';
}) {
  const dims = {
    xs: 'h-4 w-4 p-0.5',
    sm: 'h-5 w-5 p-0.5',
    md: 'h-7 w-7 p-1',
  }[size];

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full border border-border bg-background overflow-hidden shrink-0 ${dims}`}
    >
      <img
        src={chain.logo}
        alt={chain.name}
        className={`h-full w-full object-contain ${chain.invertInDark ? 'dark:invert' : ''}`}
        loading="lazy"
        decoding="async"
      />
    </span>
  );
}

export function ChainLogoStack({ size = 'sm' }: { size?: 'xs' | 'sm' | 'md' }) {
  return (
    <span className="inline-flex items-center -space-x-1.5" aria-label="Solana, Monad, and Stellar">
      {SUPPORTED_CHAINS.map((chain) => (
        <ChainLogoAvatar key={chain.id} chain={chain} size={size} />
      ))}
    </span>
  );
}

export function TokenLogoAvatar({
  token,
  size = 'sm',
}: {
  token: TokenInfo;
  size?: 'xs' | 'sm' | 'md';
}) {
  const dims = {
    xs: 'h-4 w-4',
    sm: 'h-5 w-5',
    md: 'h-6 w-6',
  }[size];

  return (
    <img
      src={token.logo}
      alt={token.symbol}
      className={`rounded-full object-cover shrink-0 ${dims}`}
      loading="lazy"
      decoding="async"
    />
  );
}

export function BankLogoChip({ bank }: { bank: BankLogoInfo }) {
  const isLocal = bank.logo.startsWith('/');
  const [loaded, setLoaded] = React.useState(isLocal);
  const [failed, setFailed] = React.useState(!bank.logo);

  return (
    <span className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground">
      <span className="relative grid h-5 w-5 shrink-0 place-items-center rounded-md overflow-hidden">
        {(!loaded || failed) && (
          <span
            aria-hidden="true"
            style={{ backgroundColor: bank.fallbackBg, color: bank.fallbackFg }}
            className="absolute inset-0 grid place-items-center rounded-md text-[8px] font-bold tracking-tight"
          >
            {bank.short.slice(0, 3)}
          </span>
        )}
        {!failed && bank.logo && (
          <span
            className={`absolute inset-0 grid place-items-center rounded-md bg-white p-0.5 border border-border/50 transition-opacity duration-200 ${
              loaded ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <img
              src={bank.logo}
              alt={bank.name}
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
              className="h-full w-full object-contain"
              loading="lazy"
              decoding="async"
            />
          </span>
        )}
      </span>
      <span className="truncate max-w-[160px]">{bank.name}</span>
    </span>
  );
}

/**
 * Interactive Supported Nigerian Bank Rails panel powered by the live
 * nigerianbanks.xyz directory (identical to apps/wallet/src/hooks/useBanks.ts).
 */
export function SupportedBanksPanel() {
  const { banks, totalCount } = useNigerianBanks();
  const [query, setQuery] = React.useState('');
  const [expanded, setExpanded] = React.useState(false);

  const normalized = query.trim().toLowerCase();
  const filtered = React.useMemo(() => {
    if (!normalized) return banks;
    return banks.filter(
      (b) => b.name.toLowerCase().includes(normalized) || b.code.includes(normalized)
    );
  }, [banks, normalized]);

  const visible = normalized
    ? filtered.slice(0, 24)
    : expanded
    ? filtered.slice(0, 36)
    : filtered.slice(0, 12);

  const remaining = Math.max(0, totalCount - visible.length);

  return (
    <div className="pt-5 border-t border-border space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
            Supported Nigerian Bank Rails
          </span>
          <span className="text-[11px] font-bold text-success">Instant NUBAN Lookup</span>
        </div>

        <div className="relative w-full sm:w-56">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${totalCount}+ banks...`}
            aria-label="Search supported Nigerian banks"
            className="w-full h-8 rounded-full border border-border bg-background pl-8 pr-7 text-[11px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear bank search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2.5">
        {visible.map((bank) => (
          <BankLogoChip key={`${bank.code}-${bank.name}`} bank={bank} />
        ))}
        {!normalized && remaining > 0 && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-bold text-success hover:bg-muted transition-colors cursor-pointer"
          >
            {expanded ? 'Show fewer' : `+${remaining} more NIP banks`}
          </button>
        )}
        {normalized && visible.length === 0 && (
          <p className="text-xs text-muted-foreground">
            No banks matched &ldquo;{query}&rdquo;.
          </p>
        )}
      </div>
    </div>
  );
}
