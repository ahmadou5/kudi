'use client';

import * as React from 'react';
import { Search, X } from 'lucide-react';

export interface ChainInfo {
  id: string;
  name: string;
  token: string;
  tokens: string[];
  logo: string | null;
  chainType?: 'SOLANA' | 'EVM' | 'STELLAR';
  invertInDark?: boolean;
}

export interface TokenInfo {
  symbol: string;
  name: string;
  logo: string | null;
}

export interface BankLogoInfo {
  code: string;
  name: string;
  short: string;
  logo: string;
  fallbackBg: string;
  fallbackFg: string;
}

export const NIGERIAN_BANKS_API_URL =
  (process.env.NEXT_PUBLIC_BANKS_DIRECTORY_URL || '').trim() || 'https://nigerianbanks.xyz/';

const BANKS_FETCH_TIMEOUT_MS = 3500;

export const SUPPORTED_CHAINS: ChainInfo[] = [
  {
    id: 'solana',
    name: 'Solana',
    token: 'USDC (SPL)',
    tokens: ['USDC'],
    logo: '/logos/solana.png',
    chainType: 'SOLANA',
  },
  {
    id: 'monad',
    name: 'Monad',
    token: 'AUSD · USDC',
    tokens: ['AUSD', 'USDC'],
    logo: '/logos/monad.png',
    chainType: 'EVM',
  },
  {
    id: 'stellar',
    name: 'Stellar',
    token: 'USDC (Stellar)',
    tokens: ['USDC'],
    logo: '/logos/stellar.svg',
    chainType: 'STELLAR',
    invertInDark: true,
  },
];

export const SUPPORTED_TOKENS: TokenInfo[] = [
  { symbol: 'USDC', name: 'USD Coin', logo: '/logos/usdc.png' },
  { symbol: 'AUSD', name: 'Agora USD', logo: '/logos/ausd.png' },
];

const KNOWN_CHAIN_FALLBACK_STYLE: Record<string, { bg: string; fg: string; abbr: string }> = {
  base: { bg: '#0052FF', fg: '#FFFFFF', abbr: 'BS' },
  'base-sepolia': { bg: '#0052FF', fg: '#FFFFFF', abbr: 'BS' },
  polygon: { bg: '#8247E5', fg: '#FFFFFF', abbr: 'PG' },
  'polygon-amoy': { bg: '#8247E5', fg: '#FFFFFF', abbr: 'PG' },
  arbitrum: { bg: '#28A0F0', fg: '#FFFFFF', abbr: 'AR' },
  optimism: { bg: '#FF0420', fg: '#FFFFFF', abbr: 'OP' },
  ethereum: { bg: '#627EEA', fg: '#FFFFFF', abbr: 'ET' },
  avalanche: { bg: '#E84142', fg: '#FFFFFF', abbr: 'AV' },
  bsc: { bg: '#F0B90B', fg: '#0B132B', abbr: 'BN' },
  celo: { bg: '#35D07F', fg: '#0B132B', abbr: 'CL' },
  linea: { bg: '#121212', fg: '#FFFFFF', abbr: 'LN' },
  scroll: { bg: '#FFEEDA', fg: '#0B132B', abbr: 'SC' },
};

function getChainFallbackVisual(chain: ChainInfo): { bg: string; fg: string; abbr: string } {
  const slug = chain.id.trim().toLowerCase();
  const exact = KNOWN_CHAIN_FALLBACK_STYLE[slug];
  if (exact) return exact;
  for (const [key, style] of Object.entries(KNOWN_CHAIN_FALLBACK_STYLE)) {
    if (slug.startsWith(`${key}-`) || slug === key) {
      return style;
    }
  }
  const letters = chain.name
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 2)
    .toUpperCase();
  return {
    bg: '#1F2937',
    fg: '#FFFFFF',
    abbr: letters || (chain.chainType === 'EVM' ? 'EV' : 'NW'),
  };
}

/** Matches BANK_BRAND_META from apps/wallet/src/components/wallet/BankPickerModal.tsx */
const BANK_BRAND_META: Record<
  string,
  { bg: string; fg: string; badge: string; shortName?: string; localLogo?: string }
> = {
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
  '076': { bg: '#6C1D5F', fg: '#FFFFFF', badge: 'POL', shortName: 'Polaris Bank' },
  '032': { bg: '#009FDF', fg: '#FFFFFF', badge: 'UBN', shortName: 'Union Bank' },
  '215': { bg: '#006838', fg: '#FFFFFF', badge: 'UNI', shortName: 'Unity Bank' },
  '082': { bg: '#0B2D6B', fg: '#FFFFFF', badge: 'KEY', shortName: 'Keystone Bank' },
  '068': { bg: '#0072AA', fg: '#FFFFFF', badge: 'SCB', shortName: 'Standard Chartered' },
  '023': { bg: '#003B70', fg: '#FFFFFF', badge: 'CITI', shortName: 'Citibank Nigeria' },
  '301': { bg: '#006E3A', fg: '#FFFFFF', badge: 'JAIZ', shortName: 'Jaiz Bank' },
  '302': { bg: '#B91C1C', fg: '#FFFFFF', badge: 'TAJ', shortName: 'TAJ Bank' },
  '303': { bg: '#0E7490', fg: '#FFFFFF', badge: 'LOT', shortName: 'Lotus Bank' },
  '100': { bg: '#1D4ED8', fg: '#FFFFFF', badge: 'SUN', shortName: 'SunTrust Bank' },
  '102': { bg: '#0F172A', fg: '#FFFFFF', badge: 'TTB', shortName: 'Titan Trust Bank' },
  '103': { bg: '#B45309', fg: '#FFFFFF', badge: 'GLB', shortName: 'Globus Bank' },
  '104': { bg: '#1E3A8A', fg: '#FFFFFF', badge: 'PRX', shortName: 'Parallex Bank' },
  '105': { bg: '#7C2D12', fg: '#FFFFFF', badge: 'PRM', shortName: 'PremiumTrust Bank' },
  '565': { bg: '#4F46E5', fg: '#FFFFFF', badge: 'CBN', shortName: 'Carbon' },
  '51318': { bg: '#16A34A', fg: '#FFFFFF', badge: 'FM', shortName: 'FairMoney MFB' },
  '566': { bg: '#0EA5E9', fg: '#FFFFFF', badge: 'VFD', shortName: 'VFD Microfinance Bank' },
  '125': { bg: '#BE123C', fg: '#FFFFFF', badge: 'RUB', shortName: 'Rubies MFB' },
  '51310': { bg: '#0284C7', fg: '#FFFFFF', badge: 'SPK', shortName: 'Sparkle MFB' },
  '035A': { bg: '#9A0065', fg: '#FFFFFF', badge: 'ALAT', shortName: 'ALAT by WEMA' },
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

/** Built-in resilient Nigerian NIP bank directory used immediately and whenever upstream directory is unreachable. */
export const FALLBACK_NIGERIAN_BANKS: BankLogoInfo[] = [
  ...TOP_NIGERIAN_BANKS,
  { code: '214', name: 'FCMB', short: 'FCMB', logo: '', fallbackBg: '#5C2D91', fallbackFg: '#FFFFFF' },
  { code: '232', name: 'Sterling Bank', short: 'STR', logo: '', fallbackBg: '#D71920', fallbackFg: '#FFFFFF' },
  { code: '050', name: 'Ecobank', short: 'ECO', logo: '', fallbackBg: '#005B82', fallbackFg: '#FFFFFF' },
  { code: '101', name: 'Providus Bank', short: 'PRV', logo: '', fallbackBg: '#FDB913', fallbackFg: '#0B132B' },
  { code: '076', name: 'Polaris Bank', short: 'POL', logo: '', fallbackBg: '#6C1D5F', fallbackFg: '#FFFFFF' },
  { code: '032', name: 'Union Bank', short: 'UBN', logo: '', fallbackBg: '#009FDF', fallbackFg: '#FFFFFF' },
  { code: '215', name: 'Unity Bank', short: 'UNI', logo: '', fallbackBg: '#006838', fallbackFg: '#FFFFFF' },
  { code: '082', name: 'Keystone Bank', short: 'KEY', logo: '', fallbackBg: '#0B2D6B', fallbackFg: '#FFFFFF' },
  { code: '068', name: 'Standard Chartered', short: 'SCB', logo: '', fallbackBg: '#0072AA', fallbackFg: '#FFFFFF' },
  { code: '023', name: 'Citibank Nigeria', short: 'CITI', logo: '', fallbackBg: '#003B70', fallbackFg: '#FFFFFF' },
  { code: '301', name: 'Jaiz Bank', short: 'JAIZ', logo: '', fallbackBg: '#006E3A', fallbackFg: '#FFFFFF' },
  { code: '302', name: 'TAJ Bank', short: 'TAJ', logo: '', fallbackBg: '#B91C1C', fallbackFg: '#FFFFFF' },
  { code: '303', name: 'Lotus Bank', short: 'LOT', logo: '', fallbackBg: '#0E7490', fallbackFg: '#FFFFFF' },
  { code: '100', name: 'SunTrust Bank', short: 'SUN', logo: '', fallbackBg: '#1D4ED8', fallbackFg: '#FFFFFF' },
  { code: '102', name: 'Titan Trust Bank', short: 'TTB', logo: '', fallbackBg: '#0F172A', fallbackFg: '#FFFFFF' },
  { code: '103', name: 'Globus Bank', short: 'GLB', logo: '', fallbackBg: '#B45309', fallbackFg: '#FFFFFF' },
  { code: '104', name: 'Parallex Bank', short: 'PRX', logo: '', fallbackBg: '#1E3A8A', fallbackFg: '#FFFFFF' },
  { code: '105', name: 'PremiumTrust Bank', short: 'PRM', logo: '', fallbackBg: '#7C2D12', fallbackFg: '#FFFFFF' },
  { code: '565', name: 'Carbon', short: 'CBN', logo: '', fallbackBg: '#4F46E5', fallbackFg: '#FFFFFF' },
  { code: '51318', name: 'FairMoney MFB', short: 'FM', logo: '', fallbackBg: '#16A34A', fallbackFg: '#FFFFFF' },
  { code: '566', name: 'VFD Microfinance Bank', short: 'VFD', logo: '', fallbackBg: '#0EA5E9', fallbackFg: '#FFFFFF' },
  { code: '125', name: 'Rubies MFB', short: 'RUB', logo: '', fallbackBg: '#BE123C', fallbackFg: '#FFFFFF' },
  { code: '51310', name: 'Sparkle MFB', short: 'SPK', logo: '', fallbackBg: '#0284C7', fallbackFg: '#FFFFFF' },
  { code: '035A', name: 'ALAT by WEMA', short: 'ALAT', logo: '', fallbackBg: '#9A0065', fallbackFg: '#FFFFFF' },
];

// Session cache + single-attempt guard so an unreachable external host never blocks or spams retries
let cachedBanks: BankLogoInfo[] | null = null;
let directoryFetchAttempted = false;

/**
 * Provides the supported Nigerian NIP bank directory backed by a rich local fallback list,
 * with a timeout-guarded background enrichment fetch so third-party downtime never degrades the page.
 */
export function useNigerianBanks(liveBanksCount?: number) {
  const baselineCount =
    typeof liveBanksCount === 'number' && liveBanksCount > 0 ? liveBanksCount : 284;

  const [banks, setBanks] = React.useState<BankLogoInfo[]>(cachedBanks ?? FALLBACK_NIGERIAN_BANKS);
  const [directoryCount, setDirectoryCount] = React.useState<number>(
    cachedBanks ? cachedBanks.length : baselineCount
  );

  React.useEffect(() => {
    if (cachedBanks) {
      setBanks(cachedBanks);
      setDirectoryCount(cachedBanks.length);
      return;
    }
    if (directoryFetchAttempted) return;
    directoryFetchAttempted = true;

    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), BANKS_FETCH_TIMEOUT_MS);

    fetch(NIGERIAN_BANKS_API_URL, {
      signal: controller.signal,
      cache: 'force-cache',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled || !Array.isArray(json) || json.length === 0) return;
        const normalized: BankLogoInfo[] = [];
        const seen = new Set<string>();

        for (const raw of json) {
          if (!raw || typeof raw.code !== 'string' || typeof raw.name !== 'string') continue;
          const code = raw.code.trim();
          const name = raw.name.trim();
          if (!code || !name || seen.has(code)) continue;
          seen.add(code);

          const meta = BANK_BRAND_META[code];
          const logoUrl =
            meta?.localLogo ||
            (typeof raw.logo === 'string' && raw.logo.startsWith('https://')
              ? raw.logo
              : '');

          normalized.push({
            code,
            name: meta?.shortName || name,
            short: meta?.badge || makeShortBadge(name),
            logo: logoUrl,
            fallbackBg: meta?.bg || bankInitialColor(name),
            fallbackFg: meta?.fg || '#FFFFFF',
          });
        }

        if (normalized.length === 0) return;

        // Put popular banks first in canonical order, then merge remaining banks + any missing fallbacks
        const byCode = new Map(normalized.map((b) => [b.code, b]));
        const ordered: BankLogoInfo[] = [];
        const used = new Set<string>();

        for (const code of POPULAR_CODES) {
          const hit = byCode.get(code) || FALLBACK_NIGERIAN_BANKS.find((b) => b.code === code);
          if (hit) {
            ordered.push(hit);
            used.add(hit.code);
          }
        }
        for (const fb of FALLBACK_NIGERIAN_BANKS) {
          if (!used.has(fb.code)) {
            ordered.push(byCode.get(fb.code) || fb);
            used.add(fb.code);
          }
        }
        for (const b of normalized) {
          if (!used.has(b.code)) {
            ordered.push(b);
            used.add(b.code);
          }
        }

        cachedBanks = ordered;
        setBanks(ordered);
        setDirectoryCount(ordered.length);
      })
      .catch(() => {
        // Resilient local fallback directory is already active
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, []);

  const totalCount = Math.max(baselineCount, directoryCount);
  return { banks, totalCount };
}

export function ChainLogoAvatar({
  chain,
  size = 'sm',
}: {
  chain: ChainInfo;
  size?: 'xs' | 'sm' | 'md';
}) {
  const [failed, setFailed] = React.useState(!chain.logo);

  React.useEffect(() => {
    setFailed(!chain.logo);
  }, [chain.logo]);

  const dims = {
    xs: 'h-4 w-4 p-0.5 text-[7px]',
    sm: 'h-5 w-5 p-0.5 text-[8px]',
    md: 'h-7 w-7 p-1 text-[10px]',
  }[size];

  if (!chain.logo || failed) {
    const visual = getChainFallbackVisual(chain);
    return (
      <span
        style={{ backgroundColor: visual.bg, color: visual.fg }}
        title={chain.name}
        aria-label={chain.name}
        className={`inline-flex items-center justify-center rounded-full border border-border font-bold leading-none tracking-tighter shrink-0 ${dims}`}
      >
        {visual.abbr}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full border border-border bg-background overflow-hidden shrink-0 ${dims}`}
    >
      <img
        src={chain.logo}
        alt={chain.name}
        onError={() => setFailed(true)}
        className={`h-full w-full object-contain ${chain.invertInDark ? 'dark:invert' : ''}`}
        loading="lazy"
        decoding="async"
      />
    </span>
  );
}

export function ChainLogoStack({
  size = 'sm',
  chains = SUPPORTED_CHAINS,
}: {
  size?: 'xs' | 'sm' | 'md';
  chains?: ChainInfo[];
}) {
  const list = chains.length > 0 ? chains : SUPPORTED_CHAINS;
  const label = list.map((c) => c.name).join(', ');
  return (
    <span className="inline-flex items-center -space-x-1.5" aria-label={label}>
      {list.map((chain) => (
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
  const [failed, setFailed] = React.useState(!token.logo);

  React.useEffect(() => {
    setFailed(!token.logo);
  }, [token.logo]);

  const dims = {
    xs: 'h-4 w-4 text-[7px]',
    sm: 'h-5 w-5 text-[8px]',
    md: 'h-6 w-6 text-[9px]',
  }[size];

  if (!token.logo || failed) {
    return (
      <span
        aria-label={token.symbol}
        className={`inline-flex items-center justify-center rounded-full border border-border bg-muted font-bold text-foreground shrink-0 ${dims}`}
      >
        {token.symbol.slice(0, 2)}
      </span>
    );
  }

  return (
    <img
      src={token.logo}
      alt={token.symbol}
      onError={() => setFailed(true)}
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
 * Interactive Supported Nigerian Bank Rails panel powered by our resilient local
 * NIP bank directory with timeout-guarded live enrichment.
 */
export function SupportedBanksPanel({ supportedBanksCount }: { supportedBanksCount?: number }) {
  const { banks, totalCount } = useNigerianBanks(supportedBanksCount);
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
