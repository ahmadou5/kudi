/**
 * Shared formatting utilities for Kudi Admin Console.
 * Guarantees tabular-friendly numbers, consistent NGN/USDC formatting,
 * standardized dates (relative + YYYY-MM-DD HH:mm), safe hash truncation,
 * and PII masking across every route.
 */

export function formatNGN(
  amount: number | null | undefined,
  options?: { decimals?: number; compact?: boolean; signed?: boolean }
): string {
  const n = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  const sign = options?.signed && n > 0 ? '+' : n < 0 ? '-' : '';
  const abs = Math.abs(n);

  if (options?.compact) {
    if (abs >= 1_000_000_000) return `${sign}₦${(abs / 1_000_000_000).toFixed(1)}B`;
    if (abs >= 1_000_000) return `${sign}₦${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
    if (abs >= 1_000) return `${sign}₦${(abs / 1_000).toFixed(0)}k`;
    return `${sign}₦${abs.toFixed(0)}`;
  }

  const decimals = options?.decimals ?? (abs % 1 !== 0 && abs < 10_000 ? 2 : 0);
  return `${sign}₦${abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatUSDC(
  amount: number | null | undefined,
  options?: { decimals?: number; signed?: boolean; suffix?: string }
): string {
  const n = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  const sign = options?.signed && n > 0 ? '+' : n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const decimals = options?.decimals ?? 2;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return options?.suffix ? `${sign}${formatted} ${options.suffix}` : `${sign}$${formatted}`;
}

export function formatCount(value: number | null | undefined): string {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return n.toLocaleString('en-US');
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export function truncateHash(hash: string | null | undefined, head = 8, tail = 6): string {
  if (!hash) return '—';
  const clean = hash.trim();
  if (clean.includes('...') || clean.includes('…')) return clean;
  if (clean.length <= head + tail + 3) return clean;
  return `${clean.slice(0, head)}…${clean.slice(-tail)}`;
}

/**
 * Truncates lengthy transaction references (such as raw on-chain hashes/signatures
 * or prefixed hash references) while keeping normal short references intact.
 */
export function truncateReference(
  reference: string | null | undefined,
  options?: { maxLength?: number; head?: number; tail?: number }
): string {
  if (!reference) return '—';
  const clean = reference.trim();
  if (!clean) return '—';
  if (clean.includes('...') || clean.includes('…')) return clean;

  const maxLength = options?.maxLength ?? 28;
  const head = options?.head ?? 10;
  const tail = options?.tail ?? 6;

  if (clean.length <= maxLength) return clean;

  // Preserve short human-readable prefix (e.g. DEP_0x... or KUDI_TX_5K9v...) and truncate the hash segment
  const prefixedHashMatch = clean.match(/^([A-Za-z][A-Za-z0-9_-]{0,13}[_:-])([A-Za-z0-9]{20,})$/);
  if (prefixedHashMatch) {
    const [, prefix, hashPart] = prefixedHashMatch;
    return `${prefix}${truncateHash(hashPart, head, tail)}`;
  }

  return truncateHash(clean, head, tail);
}

export function maskDocumentId(value: string | null | undefined, visibleTail = 4): string {
  if (!value) return '—';
  const clean = value.trim();
  if (clean.length <= visibleTail) return clean;
  return `${'•'.repeat(Math.min(clean.length - visibleTail, 7))}${clean.slice(-visibleTail)}`;
}

function parseDateSafe(input: string | Date | number | null | undefined): Date | null {
  if (!input) return null;
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : input;
  if (typeof input === 'number') {
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const str = String(input).trim();
  if (!str) return null;
  // Normalize "YYYY-MM-DD HH:mm:ss" into ISO-like string for consistent parsing
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(str) ? str.replace(' ', 'T') : str;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Standardized absolute date: YYYY-MM-DD HH:mm (24h).
 */
export function formatAbsoluteTime(input: string | Date | number | null | undefined, includeSeconds = false): string {
  const d = parseDateSafe(input);
  if (!d) return typeof input === 'string' && input.trim() ? input : '—';
  const datePart = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const timePart = `${pad2(d.getHours())}:${pad2(d.getMinutes())}${includeSeconds ? `:${pad2(d.getSeconds())}` : ''}`;
  return `${datePart} ${timePart}`;
}

export function formatShortDate(input: string | Date | number | null | undefined): string {
  const d = parseDateSafe(input);
  if (!d) return typeof input === 'string' && input.trim() ? input : '—';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Human-friendly relative timestamp with safe fallback for non-date strings.
 */
export function formatRelativeTime(input: string | Date | number | null | undefined): string {
  const d = parseDateSafe(input);
  if (!d) return typeof input === 'string' && input.trim() ? input : '—';
  const diffSec = Math.round((Date.now() - d.getTime()) / 1000);
  const absSec = Math.abs(diffSec);

  if (absSec < 45) return 'Just now';
  if (absSec < 3600) {
    const mins = Math.round(absSec / 60);
    return diffSec >= 0 ? `${mins}m ago` : `in ${mins}m`;
  }
  if (absSec < 86400) {
    const hrs = Math.round(absSec / 3600);
    return diffSec >= 0 ? `${hrs}h ago` : `in ${hrs}h`;
  }
  if (absSec < 86400 * 30) {
    const days = Math.round(absSec / 86400);
    return diffSec >= 0 ? `${days}d ago` : `in ${days}d`;
  }
  return formatShortDate(d);
}

export interface ChainExplorerHint {
  id: string;
  name?: string;
  shortName?: string;
  type?: 'EVM' | 'SOLANA' | 'STELLAR';
  stellarNetwork?: 'testnet' | 'public';
  explorerTxUrlTemplate?: string;
}

function matchChainHint(chain: string, chains?: ChainExplorerHint[]): ChainExplorerHint | undefined {
  if (!chains || chains.length === 0) return undefined;
  const lower = chain.trim().toLowerCase();
  return chains.find(
    (c) =>
      c.id.toLowerCase() === lower ||
      (c.name && c.name.toLowerCase() === lower) ||
      (c.shortName && c.shortName.toLowerCase() === lower) ||
      lower.includes(c.id.toLowerCase()) ||
      (c.shortName && lower.includes(c.shortName.toLowerCase()))
  );
}

/**
 * Resolves a chain-aware transaction explorer URL using configured chain templates first,
 * falling back cleanly across Solana, Stellar, Monad, Base, Polygon, Arbitrum, Optimism, and BSC.
 */
export function getExplorerTxUrl(
  chain: string | null | undefined,
  txHash: string | null | undefined,
  chains?: ChainExplorerHint[]
): string | null {
  if (!txHash) return null;
  const cleanHash = txHash.trim();
  if (!cleanHash) return null;
  const lower = (chain || '').trim().toLowerCase();

  const hint = matchChainHint(lower, chains);
  if (hint?.explorerTxUrlTemplate) {
    if (hint.explorerTxUrlTemplate.includes('{txHash}')) {
      return hint.explorerTxUrlTemplate.replace('{txHash}', encodeURIComponent(cleanHash));
    }
    return `${hint.explorerTxUrlTemplate.replace(/\/+$/, '')}/${encodeURIComponent(cleanHash)}`;
  }

  if (lower.includes('stellar')) {
    const net = lower.includes('public') || lower.includes('mainnet') ? 'public' : 'testnet';
    return `https://stellar.expert/explorer/${net}/tx/${encodeURIComponent(cleanHash)}`;
  }
  if (lower.includes('solana')) {
    const isDevnet = lower.includes('devnet');
    return `https://solscan.io/tx/${encodeURIComponent(cleanHash)}${isDevnet ? '?cluster=devnet' : ''}`;
  }
  if (lower.includes('monad')) {
    return `https://testnet.monadexplorer.com/tx/${encodeURIComponent(cleanHash)}`;
  }
  if (lower.includes('polygon')) {
    return `https://polygonscan.com/tx/${encodeURIComponent(cleanHash)}`;
  }
  if (lower.includes('base')) {
    return `https://basescan.org/tx/${encodeURIComponent(cleanHash)}`;
  }
  if (lower.includes('arbitrum')) {
    return `https://arbiscan.io/tx/${encodeURIComponent(cleanHash)}`;
  }
  if (lower.includes('optimism') || lower === 'op') {
    return `https://optimistic.etherscan.io/tx/${encodeURIComponent(cleanHash)}`;
  }
  if (lower.includes('bsc') || lower.includes('bnb')) {
    return `https://bscscan.com/tx/${encodeURIComponent(cleanHash)}`;
  }
  return `https://etherscan.io/tx/${encodeURIComponent(cleanHash)}`;
}

/**
 * Resolves a chain-aware address/account explorer URL.
 */
export function getExplorerAddressUrl(
  chain: string | null | undefined,
  address: string | null | undefined,
  chains?: ChainExplorerHint[]
): string | null {
  if (!address) return null;
  const cleanAddr = address.trim();
  if (!cleanAddr) return null;
  const lower = (chain || '').trim().toLowerCase();

  const hint = matchChainHint(lower, chains);
  if (hint?.explorerTxUrlTemplate && hint.explorerTxUrlTemplate.includes('/tx/')) {
    const replacement =
      hint.type === 'SOLANA' || hint.type === 'STELLAR' ? '/account/' : '/address/';
    return hint.explorerTxUrlTemplate
      .replace('/tx/', replacement)
      .replace('{txHash}', encodeURIComponent(cleanAddr));
  }

  if (lower.includes('stellar')) {
    const net = lower.includes('public') || lower.includes('mainnet') ? 'public' : 'testnet';
    return `https://stellar.expert/explorer/${net}/account/${encodeURIComponent(cleanAddr)}`;
  }
  if (lower.includes('solana')) {
    const isDevnet = lower.includes('devnet');
    return `https://solscan.io/account/${encodeURIComponent(cleanAddr)}${isDevnet ? '?cluster=devnet' : ''}`;
  }
  if (lower.includes('monad')) {
    return `https://testnet.monadexplorer.com/address/${encodeURIComponent(cleanAddr)}`;
  }
  if (lower.includes('polygon')) {
    return `https://polygonscan.com/address/${encodeURIComponent(cleanAddr)}`;
  }
  if (lower.includes('base')) {
    return `https://basescan.org/address/${encodeURIComponent(cleanAddr)}`;
  }
  if (lower.includes('arbitrum')) {
    return `https://arbiscan.io/address/${encodeURIComponent(cleanAddr)}`;
  }
  if (lower.includes('optimism') || lower === 'op') {
    return `https://optimistic.etherscan.io/address/${encodeURIComponent(cleanAddr)}`;
  }
  if (lower.includes('bsc') || lower.includes('bnb')) {
    return `https://bscscan.com/address/${encodeURIComponent(cleanAddr)}`;
  }
  return `https://etherscan.io/address/${encodeURIComponent(cleanAddr)}`;
}

/**
 * Returns the native gas symbol for a given chain identifier/label.
 */
export function getChainNativeSymbol(chain: string | null | undefined): string {
  const lower = (chain || '').trim().toLowerCase();
  if (lower.includes('solana')) return 'SOL';
  if (lower.includes('monad')) return 'MON';
  if (lower.includes('stellar')) return 'XLM';
  if (lower.includes('polygon')) return 'POL';
  if (lower.includes('bsc') || lower.includes('bnb')) return 'BNB';
  if (lower.includes('avalanche') || lower.includes('avax')) return 'AVAX';
  return 'ETH';
}


