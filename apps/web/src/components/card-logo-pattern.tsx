'use client';

import * as React from 'react';
import { ShieldCheck } from 'lucide-react';

export type CardPatternVariant = 'chains' | 'rails' | 'fx' | 'banks' | 'compliance';

/** Crisp large badge for Bachs VA primary rail */
function BachsRailNode({ className = '' }: { className?: string }) {
  return (
    <div
      className={`inline-flex items-center gap-3 rounded-2xl border border-border bg-background/95 px-4 py-3 shadow-lg ${className}`}
    >
      <svg viewBox="0 0 36 36" className="h-9 w-9 shrink-0" fill="none" aria-hidden="true">
        <rect width="36" height="36" rx="10" fill="#111827" />
        <path
          d="M11 10h8c2.8 0 4.6 1.5 4.6 3.7 0 1.6-.9 2.8-2.3 3.3 1.8.5 3 1.8 3 3.8 0 2.6-2.1 4.2-5.1 4.2H11V10zm4 5.8h3.6c1.2 0 1.9-.5 1.9-1.4s-.7-1.4-1.9-1.4H15v2.8zm0 6.2h4c1.3 0 2.1-.6 2.1-1.6s-.8-1.6-2.1-1.6H15v3.2z"
          fill="#26CF7E"
        />
      </svg>
      <div className="leading-tight">
        <span className="block text-sm font-bold tracking-tight text-foreground">Bachs VA</span>
        <span className="block text-[9px] uppercase tracking-widest text-success font-bold mt-0.5">
          Primary Rail
        </span>
      </div>
    </div>
  );
}

/** Crisp large badge for Squad by GTCO standby rail */
function SquadRailNode({ className = '' }: { className?: string }) {
  return (
    <div
      className={`inline-flex items-center gap-3 rounded-2xl border border-border bg-background/95 px-4 py-3 shadow-lg ${className}`}
    >
      <svg viewBox="0 0 36 36" className="h-9 w-9 shrink-0" fill="none" aria-hidden="true">
        <rect width="36" height="36" rx="10" fill="#DD4F05" />
        <path
          d="M23 13.6c-.9-.9-2.4-1.4-4.2-1.4-2.1 0-3.3.7-3.3 1.9 0 1.1 1 1.7 3.6 2.2 3.9.8 6.2 2 6.2 5 0 3.2-2.7 5.2-6.7 5.2-3.1 0-5.7-1-7.2-2.7l2.2-2.6c1.2 1.2 2.8 1.9 5 1.9 1.9 0 3.1-.7 3.1-1.8 0-1.1-1-1.7-3.7-2.2-3.7-.7-6.1-1.9-6.1-4.9 0-3.1 2.6-5.2 6.5-5.2 2.7 0 4.9.8 6.4 2.2L23 13.6z"
          fill="#FFFFFF"
        />
      </svg>
      <div className="leading-tight">
        <span className="block text-sm font-bold tracking-tight text-foreground">Squad</span>
        <span className="block text-[9px] uppercase tracking-widest text-muted-foreground font-bold mt-0.5">
          GTCO Failover
        </span>
      </div>
    </div>
  );
}

const BANK_MOSAIC = [
  { name: 'GTBank', src: '/logos/gtbank.png', fallbackBg: '#DD4F05', short: 'GTB' },
  { name: 'OPay', src: 'https://nigerianbanks.xyz/logo/paycom.png', fallbackBg: '#1DCF9F', short: 'OP' },
  { name: 'Moniepoint', src: 'https://nigerianbanks.xyz/logo/moniepoint-mfb-ng.png', fallbackBg: '#0361F0', short: 'MP' },
  { name: 'PalmPay', src: 'https://nigerianbanks.xyz/logo/palmpay.png', fallbackBg: '#6E34FF', short: 'PP' },
  { name: 'Access', src: 'https://nigerianbanks.xyz/logo/access-bank.png', fallbackBg: '#FF6B00', short: 'ACC' },
  { name: 'Zenith', src: '/logos/zenith.png', fallbackBg: '#E30613', short: 'ZEN' },
  { name: 'Kuda', src: 'https://nigerianbanks.xyz/logo/kuda-bank.png', fallbackBg: '#40196D', short: 'K.' },
  { name: 'UBA', src: 'https://nigerianbanks.xyz/logo/united-bank-for-africa.png', fallbackBg: '#D91E2A', short: 'UBA' },
  { name: 'First Bank', src: 'https://nigerianbanks.xyz/logo/first-bank-of-nigeria.png', fallbackBg: '#003B65', short: 'FBN' },
];

function BankMosaicTile({
  bank,
}: {
  bank: (typeof BANK_MOSAIC)[number];
}) {
  const [failed, setFailed] = React.useState(false);

  return (
    <div className="grid h-14 w-14 sm:h-16 sm:w-16 place-items-center rounded-2xl border border-border/70 bg-white p-2 shadow-md overflow-hidden">
      {failed ? (
        <span
          style={{ backgroundColor: bank.fallbackBg }}
          className="grid h-full w-full place-items-center rounded-xl text-[11px] font-bold text-white"
        >
          {bank.short}
        </span>
      ) : (
        <img
          src={bank.src}
          alt=""
          className="h-full w-full object-contain"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

/**
 * Editorial, oversized, right-masked logo composition for feature & walkthrough cards.
 * Uses a directional radial/linear fade so left-aligned typography keeps 100% WCAG AA contrast
 * while the right side showcases crisp, high-craft product iconography.
 */
export function CardLogoPattern({
  variant,
  className = '',
}: {
  variant: CardPatternVariant;
  className?: string;
}) {
  // Smooth right-biased mask: completely clear over left text, rich & crisp on the right/bottom-right
  const maskStyle: React.CSSProperties = {
    maskImage:
      'linear-gradient(108deg, transparent 22%, rgba(0,0,0,0.28) 48%, rgba(0,0,0,0.92) 78%, black 100%)',
    WebkitMaskImage:
      'linear-gradient(108deg, transparent 22%, rgba(0,0,0,0.28) 48%, rgba(0,0,0,0.92) 78%, black 100%)',
  };

  if (variant === 'chains') {
    return (
      <div
        aria-hidden="true"
        style={maskStyle}
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none opacity-[0.42] dark:opacity-[0.5] transition-transform duration-500 ease-out group-hover:scale-[1.03] ${className}`}
      >
        {/* Architectural concentric orbital rings */}
        <div className="absolute -right-16 -bottom-20 h-72 w-72 rounded-full border border-dashed border-border" />
        <div className="absolute -right-6 -bottom-10 h-52 w-52 rounded-full border border-border/70" />

        {/* Oversized staggered chain medallions: Solana, Monad (hero center), Stellar */}
        <div className="absolute -right-3 bottom-4 flex items-end gap-3 -rotate-6">
          <div className="grid h-20 w-20 sm:h-24 sm:w-24 place-items-center rounded-3xl border border-border bg-background/95 p-4 shadow-xl">
            <img src="/logos/solana.png" alt="" className="h-full w-full object-contain" />
          </div>
          <div className="grid h-24 w-24 sm:h-28 sm:w-28 -translate-y-7 place-items-center rounded-3xl border border-success/40 bg-background/95 p-5 shadow-2xl">
            <img src="/logos/monad.png" alt="" className="h-full w-full object-contain" />
          </div>
          <div className="grid h-20 w-20 sm:h-24 sm:w-24 -translate-y-1 place-items-center rounded-3xl border border-border bg-background/95 p-4 shadow-xl">
            <img
              src="/logos/stellar.svg"
              alt=""
              className="h-full w-full object-contain dark:invert"
            />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'rails') {
    return (
      <div
        aria-hidden="true"
        style={maskStyle}
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none opacity-[0.48] dark:opacity-[0.56] transition-transform duration-500 ease-out group-hover:scale-[1.03] ${className}`}
      >
        <div className="absolute inset-0 kudi-dot-grid opacity-40" />
        <div className="absolute right-4 bottom-5 flex flex-col items-end gap-3 -rotate-2">
          <BachsRailNode />
          <div className="flex items-center gap-2 pr-6">
            <span className="h-px w-10 bg-success" />
            <span className="rounded-full border border-success/40 bg-background/95 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-widest text-success">
              Auto Failover
            </span>
            <span className="h-px w-6 bg-success" />
          </div>
          <SquadRailNode className="-translate-x-5" />
        </div>
      </div>
    );
  }

  if (variant === 'fx') {
    return (
      <div
        aria-hidden="true"
        style={maskStyle}
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none opacity-[0.44] dark:opacity-[0.52] transition-transform duration-500 ease-out group-hover:scale-[1.03] ${className}`}
      >
        <div className="absolute -right-14 -bottom-16 h-72 w-72 rounded-full border border-dashed border-border" />
        <div className="absolute -right-2 bottom-4 flex items-center gap-3 -rotate-6">
          <div className="grid h-20 w-20 sm:h-24 sm:w-24 place-items-center rounded-full border border-border bg-background/95 p-3 shadow-xl">
            <img src="/logos/usdc.png" alt="" className="h-full w-full rounded-full object-cover" />
          </div>
          <div className="grid h-20 w-20 sm:h-24 sm:w-24 -translate-y-7 place-items-center rounded-full border border-border bg-background/95 p-3 shadow-xl">
            <img src="/logos/ausd.png" alt="" className="h-full w-full rounded-full object-cover" />
          </div>
          <div className="grid h-24 w-24 sm:h-28 sm:w-28 place-items-center rounded-full border border-success/50 bg-background/95 p-2.5 shadow-2xl">
            <img
              src="/logos/ngnc-coin.png"
              alt=""
              className="h-full w-full rounded-full object-cover"
            />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'banks') {
    return (
      <div
        aria-hidden="true"
        style={maskStyle}
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none opacity-[0.42] dark:opacity-[0.5] transition-transform duration-500 ease-out group-hover:scale-[1.03] ${className}`}
      >
        <div className="absolute -right-4 -bottom-4 grid grid-cols-3 gap-2.5 -rotate-12">
          {BANK_MOSAIC.map((b) => (
            <BankMosaicTile key={b.name} bank={b} />
          ))}
        </div>
      </div>
    );
  }

  // compliance
  return (
    <div
      aria-hidden="true"
      style={maskStyle}
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none opacity-[0.45] dark:opacity-[0.52] transition-transform duration-500 ease-out group-hover:scale-[1.03] ${className}`}
    >
      <div className="absolute -right-12 -bottom-16 h-64 w-64 rounded-full border border-dashed border-border" />
      <div className="absolute right-5 bottom-6 flex flex-col items-end gap-2.5 -rotate-2">
        <div className="flex items-center gap-2.5">
          <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-background/95 px-4 py-2.5 text-xs font-bold text-foreground shadow-lg">
            <ShieldCheck className="h-5 w-5 text-success" />
            <span>Dojah</span>
          </div>
          <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-background/95 px-4 py-2.5 text-xs font-bold text-foreground shadow-lg -translate-y-3">
            <ShieldCheck className="h-5 w-5 text-success" />
            <span>Sumsub</span>
          </div>
        </div>
        <span className="rounded-full border border-success/40 bg-background/95 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-success shadow-sm">
          Tier 2 · Verified BVN/NIN
        </span>
      </div>
    </div>
  );
}
