'use client';

import React, { useState } from 'react';

const CHAIN_LOGO_MAP: Record<string, string> = {
  solana: '/logos/solana.png',
  monad: '/logos/monad.png',
  stellar: '/logos/stellar.svg',
  base: '/logos/base.svg',
  polygon: '/logos/polygon.svg',
  arbitrum: '/logos/arbitrum.svg',
  optimism: '/logos/optimism.svg',
  bsc: '/logos/bsc.svg',
  bnb: '/logos/bsc.svg',
};

const TOKEN_LOGO_MAP: Record<string, string> = {
  usdc: '/logos/usdc.png',
  ausd: '/logos/ausd.png',
  usdt: '/logos/usdt.svg',
};

const TOKEN_COLOR_MAP: Record<string, string> = {
  usdc: '#2775CA',
  ausd: '#10B981',
  usdt: '#26A17B',
  eurc: '#1D4ED8',
  pyusd: '#0070BA',
};

function resolveChainLogo(chainId: string, logoUrl?: string): string | null {
  if (logoUrl) return logoUrl;
  const lower = (chainId || '').trim().toLowerCase();
  for (const [key, path] of Object.entries(CHAIN_LOGO_MAP)) {
    if (lower === key || lower.includes(key)) return path;
  }
  return null;
}

function resolveTokenLogo(symbol: string, logoUrl?: string): string | null {
  if (logoUrl) return logoUrl;
  const lower = (symbol || '').trim().toLowerCase();
  return TOKEN_LOGO_MAP[lower] || null;
}

export function ChainLogo({
  chainId,
  name,
  logoUrl,
  color = '#10B981',
  size = 24,
  className = '',
}: {
  chainId: string;
  name?: string;
  logoUrl?: string;
  color?: string;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = resolveChainLogo(chainId, logoUrl);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name || chainId}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className={`rounded-full object-cover shrink-0 ring-1 ring-border/60 bg-background ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }

  const label = (name || chainId || 'EV').replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase();
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full font-mono font-bold text-white shrink-0 ${className}`}
      style={{
        width: size,
        height: size,
        backgroundColor: color,
        fontSize: Math.max(9, Math.round(size * 0.4)),
      }}
      aria-label={name || chainId}
    >
      {label}
    </span>
  );
}

export function TokenLogo({
  symbol,
  logoUrl,
  size = 18,
  className = '',
}: {
  symbol: string;
  logoUrl?: string;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = resolveTokenLogo(symbol, logoUrl);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={symbol}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className={`rounded-full object-cover shrink-0 ring-1 ring-border/60 bg-background ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }

  const lower = (symbol || '').trim().toLowerCase();
  const bg = TOKEN_COLOR_MAP[lower] || '#64748B';
  const label = (symbol || '$').slice(0, 2).toUpperCase();

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full font-mono font-bold text-white shrink-0 ${className}`}
      style={{
        width: size,
        height: size,
        backgroundColor: bg,
        fontSize: Math.max(8, Math.round(size * 0.42)),
      }}
      aria-label={symbol}
    >
      {label}
    </span>
  );
}

