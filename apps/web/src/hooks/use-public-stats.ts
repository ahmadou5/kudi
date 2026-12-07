'use client';

import * as React from 'react';
import { SUPPORTED_CHAINS, type ChainInfo } from '@/components/ecosystem-logos';

export interface LivePublicStats {
  activeChains: ChainInfo[];
  activeChainCount: number;
  rateNGN: number;
  spreadPercentage: number;
  totalCompletedTransactions: number | null;
  completedPayouts: number | null;
  railReliabilityPct: number;
  medianSettlementSeconds: number;
  supportedBanksCount: number;
  isLive: boolean;
  updatedAt: string | null;
}

const DEFAULT_STATS: LivePublicStats = {
  activeChains: SUPPORTED_CHAINS,
  activeChainCount: SUPPORTED_CHAINS.length,
  rateNGN: 1585.5,
  spreadPercentage: 0.9,
  totalCompletedTransactions: null,
  completedPayouts: null,
  railReliabilityPct: 99.5,
  medianSettlementSeconds: 10,
  supportedBanksCount: 284,
  isLive: false,
  updatedAt: null,
};

function mapApiChainToChainInfo(raw: any): ChainInfo | null {
  if (!raw || typeof raw.id !== 'string') return null;
  const idLower = raw.id.toLowerCase();
  const typeUpper = String(raw.type || '').toUpperCase();

  if (idLower.includes('solana') || typeUpper === 'SOLANA') {
    return {
      id: 'solana',
      name: raw.shortName || raw.name || 'Solana',
      token: raw.tokenSymbol || 'USDC (SPL)',
      logo: '/logos/solana.png',
    };
  }
  if (idLower.includes('monad') || typeUpper === 'EVM') {
    const tokenList = Array.isArray(raw.tokens) && raw.tokens.length > 0
      ? raw.tokens.map((t: any) => t.symbol).filter(Boolean).join(' · ')
      : raw.tokenSymbol || 'AUSD · USDC';
    return {
      id: 'monad',
      name: raw.shortName || raw.name || 'Monad',
      token: tokenList,
      logo: '/logos/monad.png',
    };
  }
  if (idLower.includes('stellar') || typeUpper === 'STELLAR') {
    return {
      id: 'stellar',
      name: raw.shortName || raw.name || 'Stellar',
      token: raw.tokenSymbol || 'USDC (Stellar)',
      logo: '/logos/stellar.svg',
      invertInDark: true,
    };
  }
  return null;
}

export function usePublicStats() {
  const [stats, setStats] = React.useState<LivePublicStats>(DEFAULT_STATS);

  React.useEffect(() => {
    const rawBase = process.env.NEXT_PUBLIC_API_URL || 'https://api.usekudi.fun';
    const apiBase = rawBase.replace(/\/+$/, '');
    if (!apiBase) return;

    let cancelled = false;

    const load = async () => {
      try {
        const res = await fetch(`${apiBase}/api/v1/public/stats`, { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          const d = json?.data;
          if (!cancelled && d) {
            const mappedChains = Array.isArray(d.activeChains)
              ? d.activeChains
                  .map(mapApiChainToChainInfo)
                  .filter((c: ChainInfo | null): c is ChainInfo => c !== null)
              : [];

            setStats({
              activeChains: mappedChains.length > 0 ? mappedChains : SUPPORTED_CHAINS,
              activeChainCount:
                typeof d.activeChainCount === 'number' && d.activeChainCount > 0
                  ? d.activeChainCount
                  : mappedChains.length || SUPPORTED_CHAINS.length,
              rateNGN:
                typeof d.rate?.currentRateNGN === 'number' && d.rate.currentRateNGN > 0
                  ? d.rate.currentRateNGN
                  : DEFAULT_STATS.rateNGN,
              spreadPercentage:
                typeof d.rate?.spreadPercentage === 'number'
                  ? d.rate.spreadPercentage
                  : DEFAULT_STATS.spreadPercentage,
              totalCompletedTransactions:
                typeof d.transactions?.totalCompleted === 'number'
                  ? d.transactions.totalCompleted
                  : null,
              completedPayouts:
                typeof d.transactions?.completedPayouts === 'number'
                  ? d.transactions.completedPayouts
                  : null,
              railReliabilityPct:
                typeof d.railReliabilityPct === 'number'
                  ? d.railReliabilityPct
                  : DEFAULT_STATS.railReliabilityPct,
              medianSettlementSeconds:
                typeof d.medianSettlementSeconds === 'number' && d.medianSettlementSeconds > 0
                  ? d.medianSettlementSeconds
                  : DEFAULT_STATS.medianSettlementSeconds,
              supportedBanksCount:
                typeof d.supportedBanksCount === 'number' && d.supportedBanksCount > 0
                  ? d.supportedBanksCount
                  : DEFAULT_STATS.supportedBanksCount,
              isLive: true,
              updatedAt: d.updatedAt || null,
            });
            return;
          }
        }

        // Graceful fallback to existing /api/v1/chains if /public/stats is not deployed yet
        const chainRes = await fetch(`${apiBase}/api/v1/chains`, { cache: 'no-store' });
        if (chainRes.ok) {
          const cJson = await chainRes.json();
          const enabled = cJson?.data?.enabledChains;
          if (!cancelled && Array.isArray(enabled) && enabled.length > 0) {
            const mapped = enabled
              .map(mapApiChainToChainInfo)
              .filter((c: ChainInfo | null): c is ChainInfo => c !== null);
            if (mapped.length > 0) {
              setStats((prev) => ({
                ...prev,
                activeChains: mapped,
                activeChainCount: mapped.length,
                isLive: true,
              }));
            }
          }
        }
      } catch {
        // Keep clean defaults if API is unreachable
      }
    };

    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return stats;
}

