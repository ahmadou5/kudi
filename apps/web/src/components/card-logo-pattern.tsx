'use client';

import * as React from 'react';
import { ShieldCheck } from 'lucide-react';
import { CurrencyLogo } from './currency-logo';

export type CardPatternVariant = 'chains' | 'rails' | 'fx' | 'banks' | 'compliance';

/** Crisp compact badge for Bachs VA primary rail */
function BachsRailNode({ className = '' }: { className?: string }) {
  return (
    <div
      className={`inline-flex items-center gap-2.5 rounded-2xl border border-border bg-background/95 px-3.5 py-2.5 shadow-lg ${className}`}
    >
      <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" fill="none" aria-hidden="true">
        <rect width="36" height="36" rx="9" fill="#111827" />
        <path
          d="M11 10h8c2.8 0 4.6 1.5 4.6 3.7 0 1.6-.9 2.8-2.3 3.3 1.8.5 3 1.8 3 3.8 0 2.6-2.1 4.2-5.1 4.2H11V10zm4 5.8h3.6c1.2 0 1.9-.5 1.9-1.4s-.7-1.4-1.9-1.4H15v2.8zm0 6.2h4c1.3 0 2.1-.6 2.1-1.6s-.8-1.6-2.1-1.6H15v3.2z"
          fill="#26CF7E"
        />
      </svg>
      <span className="text-xs font-bold tracking-tight text-foreground">Bachs VA</span>
    </div>
  );
}

/** Crisp compact badge for Squad by GTCO standby rail */
function SquadRailNode({ className = '' }: { className?: string }) {
  return (
    <div
      className={`inline-flex items-center gap-2.5 rounded-2xl border border-border bg-background/95 px-3.5 py-2.5 shadow-lg ${className}`}
    >
      <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" fill="none" aria-hidden="true">
        <rect width="36" height="36" rx="9" fill="#DD4F05" />
        <path
          d="M23 13.6c-.9-.9-2.4-1.4-4.2-1.4-2.1 0-3.3.7-3.3 1.9 0 1.1 1 1.7 3.6 2.2 3.9.8 6.2 2 6.2 5 0 3.2-2.7 5.2-6.7 5.2-3.1 0-5.7-1-7.2-2.7l2.2-2.6c1.2 1.2 2.8 1.9 5 1.9 1.9 0 3.1-.7 3.1-1.8 0-1.1-1-1.7-3.7-2.2-3.7-.7-6.1-1.9-6.1-4.9 0-3.1 2.6-5.2 6.5-5.2 2.7 0 4.9.8 6.4 2.2L23 13.6z"
          fill="#FFFFFF"
        />
      </svg>
      <span className="text-xs font-bold tracking-tight text-foreground">Squad GTCO</span>
    </div>
  );
}

const BANK_MOSAIC = [
  { name: 'GTBank', src: '/logos/gtbank.png', fallbackBg: '#DD4F05', short: 'GTB' },
  { name: 'OPay', src: '/logos/banks/opay.png', fallbackBg: '#1DCF9F', short: 'OP' },
  { name: 'Moniepoint', src: '/logos/banks/moniepoint.png', fallbackBg: '#0361F0', short: 'MP' },
  { name: 'PalmPay', src: '/logos/banks/palmpay.png', fallbackBg: '#6E34FF', short: 'PP' },
  { name: 'Access', src: '/logos/banks/access.png', fallbackBg: '#FF6B00', short: 'ACC' },
  { name: 'Zenith', src: '/logos/zenith.png', fallbackBg: '#E30613', short: 'ZEN' },
  { name: 'Kuda', src: '/logos/banks/kuda.png', fallbackBg: '#40196D', short: 'K.' },
  { name: 'UBA', src: '/logos/banks/uba.png', fallbackBg: '#D91E2A', short: 'UBA' },
  { name: 'First Bank', src: '/logos/banks/firstbank.png', fallbackBg: '#003B65', short: 'FBN' },
];

function BankMosaicTile({ bank }: { bank: (typeof BANK_MOSAIC)[number] }) {
  const [failed, setFailed] = React.useState(false);

  return (
    <div className="grid h-13 w-13 sm:h-14 sm:w-14 place-items-center rounded-2xl border border-border/70 bg-white p-2 shadow-md overflow-hidden">
      {failed ? (
        <span
          style={{ backgroundColor: bank.fallbackBg }}
          className="grid h-full w-full place-items-center rounded-xl text-[10px] font-bold text-white"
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
 * Constrained strictly ABOVE the bottom Spec/Capability bar (`bottom-14`) so artwork
 * never collides with footer metadata, while fading smoothly behind left-aligned copy.
 */
export function CardLogoPattern({
  variant,
  className = '',
}: {
  variant: CardPatternVariant;
  className?: string;
}) {
  const maskStyle: React.CSSProperties = {
    maskImage:
      'linear-gradient(105deg, transparent 28%, rgba(0,0,0,0.22) 54%, rgba(0,0,0,0.88) 80%, black 100%)',
    WebkitMaskImage:
      'linear-gradient(105deg, transparent 28%, rgba(0,0,0,0.22) 54%, rgba(0,0,0,0.88) 80%, black 100%)',
  };

  if (variant === 'chains') {
    return (
      <div
        aria-hidden="true"
        style={maskStyle}
        className={`pointer-events-none absolute inset-x-0 top-0 bottom-14 overflow-hidden select-none opacity-[0.36] dark:opacity-[0.44] transition-transform duration-500 ease-out group-hover:scale-[1.03] ${className}`}
      >
        <div className="absolute -right-14 -bottom-16 h-64 w-64 rounded-full border border-dashed border-border" />
        <div className="absolute right-3 bottom-3 flex items-end gap-2.5 -rotate-6">
          <div className="grid h-16 w-16 sm:h-20 sm:w-20 place-items-center rounded-2xl border border-border bg-background/95 p-3.5 shadow-xl">
            <img src="/logos/solana.png" alt="" className="h-full w-full object-contain" />
          </div>
          <div className="grid h-20 w-20 sm:h-24 sm:w-24 -translate-y-5 place-items-center rounded-3xl border border-success/40 bg-background/95 p-4 shadow-2xl">
            <img src="/logos/monad.png" alt="" className="h-full w-full object-contain" />
          </div>
          <div className="grid h-16 w-16 sm:h-20 sm:w-20 place-items-center rounded-2xl border border-border bg-background/95 p-3.5 shadow-xl">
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
        className={`pointer-events-none absolute inset-x-0 top-0 bottom-14 overflow-hidden select-none opacity-[0.38] dark:opacity-[0.46] transition-transform duration-500 ease-out group-hover:scale-[1.03] ${className}`}
      >
        <div className="absolute right-4 bottom-4 flex flex-col items-end gap-2 -rotate-2">
          <BachsRailNode />
          <div className="flex items-center gap-1.5 pr-4">
            <span className="h-px w-8 bg-success" />
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            <span className="h-px w-5 bg-success" />
          </div>
          <SquadRailNode className="-translate-x-4" />
        </div>
      </div>
    );
  }

  if (variant === 'fx') {
    return (
      <div
        aria-hidden="true"
        style={maskStyle}
        className={`pointer-events-none absolute inset-x-0 top-0 bottom-14 overflow-hidden select-none opacity-[0.42] dark:opacity-[0.5] transition-transform duration-500 ease-out group-hover:scale-[1.03] ${className}`}
      >
        <div className="absolute -right-12 -bottom-14 h-64 w-64 rounded-full border border-dashed border-border" />
        <div className="absolute right-3 bottom-3 grid grid-cols-3 gap-2 -rotate-6">
          <div className="grid h-14 w-14 sm:h-16 sm:w-16 place-items-center rounded-full border border-border bg-background/95 p-2 shadow-xl">
            <CurrencyLogo currency="USDC" size={40} />
          </div>
          <div className="grid h-14 w-14 sm:h-16 sm:w-16 -translate-y-3 place-items-center rounded-full border border-success/40 bg-background/95 p-2 shadow-2xl">
            <CurrencyLogo currency="USD" size={40} />
          </div>
          <div className="grid h-14 w-14 sm:h-16 sm:w-16 place-items-center rounded-full border border-border bg-background/95 p-2 shadow-xl">
            <CurrencyLogo currency="EUR" size={40} />
          </div>
          <div className="grid h-14 w-14 sm:h-16 sm:w-16 translate-x-3 place-items-center rounded-full border border-border bg-background/95 p-2 shadow-xl">
            <CurrencyLogo currency="GBP" size={40} />
          </div>
          <div className="grid h-14 w-14 sm:h-16 sm:w-16 translate-x-3 -translate-y-2 place-items-center rounded-full border border-success/40 bg-background/95 p-2 shadow-2xl">
            <CurrencyLogo currency="NGN" size={40} />
          </div>
          <div className="grid h-14 w-14 sm:h-16 sm:w-16 translate-x-3 place-items-center rounded-full border border-border bg-background/95 p-2 shadow-xl">
            <CurrencyLogo currency="AUSD" size={40} />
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
        className={`pointer-events-none absolute inset-x-0 top-0 bottom-14 overflow-hidden select-none opacity-[0.38] dark:opacity-[0.46] transition-transform duration-500 ease-out group-hover:scale-[1.03] ${className}`}
      >
        <div className="absolute -right-3 -bottom-2 grid grid-cols-3 gap-2 -rotate-12">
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
      className={`pointer-events-none absolute inset-x-0 top-0 bottom-14 overflow-hidden select-none opacity-[0.38] dark:opacity-[0.46] transition-transform duration-500 ease-out group-hover:scale-[1.03] ${className}`}
    >
      <div className="absolute -right-12 -bottom-14 h-56 w-56 rounded-full border border-dashed border-border" />
      <div className="absolute right-4 bottom-5 flex items-center gap-2.5 -rotate-3">
        <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-background/95 px-3.5 py-2.5 text-xs font-bold text-foreground shadow-lg">
          <ShieldCheck className="h-4 w-4 text-success" />
          <span>Dojah</span>
        </div>
        <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-background/95 px-3.5 py-2.5 text-xs font-bold text-foreground shadow-lg -translate-y-4">
          <ShieldCheck className="h-4 w-4 text-success" />
          <span>Sumsub</span>
        </div>
      </div>
    </div>
  );
}
