'use client';

import * as React from 'react';
import { ShieldCheck } from 'lucide-react';

export type CardPatternVariant = 'chains' | 'rails' | 'fx' | 'banks' | 'compliance';

/** Crisp inline SVG badge for Bachs VA */
function BachsMark({ className = '' }: { className?: string }) {
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-xl border border-border/80 bg-background/80 px-3 py-2 ${className}`}
    >
      <svg viewBox="0 0 28 28" className="h-6 w-6 shrink-0" fill="none" aria-hidden="true">
        <rect width="28" height="28" rx="7" fill="#111827" />
        <path
          d="M9 8h6.2c2.1 0 3.5 1.1 3.5 2.8 0 1.2-.7 2.1-1.8 2.5 1.4.4 2.3 1.4 2.3 2.9 0 2-1.6 3.3-3.9 3.3H9V8zm3 4.5h2.8c.9 0 1.4-.4 1.4-1.1s-.5-1.1-1.4-1.1H12v2.2zm0 4.7h3.1c1 0 1.6-.4 1.6-1.2s-.6-1.2-1.6-1.2H12v2.4z"
          fill="#26CF7E"
        />
      </svg>
      <span className="text-xs font-bold tracking-tight text-foreground">Bachs VA</span>
    </div>
  );
}

/** Crisp inline SVG badge for Squad by GTCO */
function SquadMark({ className = '' }: { className?: string }) {
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-xl border border-border/80 bg-background/80 px-3 py-2 ${className}`}
    >
      <svg viewBox="0 0 28 28" className="h-6 w-6 shrink-0" fill="none" aria-hidden="true">
        <rect width="28" height="28" rx="7" fill="#DD4F05" />
        <path
          d="M17.8 10.6c-.7-.7-1.9-1.1-3.3-1.1-1.6 0-2.6.6-2.6 1.5 0 .9.8 1.3 2.8 1.7 3 .6 4.8 1.5 4.8 3.9 0 2.5-2.1 4.1-5.2 4.1-2.4 0-4.4-.8-5.6-2.1l1.7-2c.9.9 2.2 1.5 3.9 1.5 1.5 0 2.4-.5 2.4-1.4 0-.9-.8-1.3-2.9-1.7-2.9-.6-4.7-1.5-4.7-3.8 0-2.4 2-4.1 5.1-4.1 2.1 0 3.8.6 5 1.7l-1.4 1.8z"
          fill="#FFFFFF"
        />
      </svg>
      <div className="leading-none">
        <span className="block text-xs font-bold tracking-tight text-foreground">Squad</span>
        <span className="block text-[8px] uppercase tracking-widest text-muted-foreground mt-0.5">
          by GTCO
        </span>
      </div>
    </div>
  );
}

const BANK_TILES = [
  { name: 'GTBank', src: '/logos/gtbank.png' },
  { name: 'Zenith', src: '/logos/zenith.png' },
  { name: 'OPay', src: 'https://nigerianbanks.xyz/logo/paycom.png' },
  { name: 'Moniepoint', src: 'https://nigerianbanks.xyz/logo/moniepoint-mfb-ng.png' },
  { name: 'Access', src: 'https://nigerianbanks.xyz/logo/access-bank.png' },
  { name: 'Kuda', src: 'https://nigerianbanks.xyz/logo/kuda-bank.png' },
];

/**
 * Contextual, subtle, corner-masked logo watermark pattern for feature & walkthrough cards.
 * Keeps card copy crisp & WCAG AA legible while reinforcing each card's exact ecosystem.
 */
export function CardLogoPattern({
  variant,
  className = '',
}: {
  variant: CardPatternVariant;
  className?: string;
}) {
  const maskStyle: React.CSSProperties = {
    maskImage: 'radial-gradient(ellipse 85% 85% at 88% 78%, black 18%, transparent 82%)',
    WebkitMaskImage: 'radial-gradient(ellipse 85% 85% at 88% 78%, black 18%, transparent 82%)',
  };

  if (variant === 'chains') {
    return (
      <div
        aria-hidden="true"
        style={maskStyle}
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none opacity-[0.16] dark:opacity-[0.22] transition-transform duration-500 group-hover:scale-[1.04] ${className}`}
      >
        <div className="absolute -right-8 -bottom-10 h-56 w-56 rounded-full border border-dashed border-border" />
        <div className="absolute right-6 bottom-6 flex items-center gap-3 -rotate-6">
          <div className="grid h-14 w-14 place-items-center rounded-2xl border border-border bg-background/90 p-2.5 shadow-sm">
            <img src="/logos/solana.png" alt="" className="h-full w-full object-contain" />
          </div>
          <div className="grid h-16 w-16 -translate-y-4 place-items-center rounded-2xl border border-border bg-background/90 p-3 shadow-sm">
            <img src="/logos/monad.png" alt="" className="h-full w-full object-contain" />
          </div>
          <div className="grid h-14 w-14 place-items-center rounded-2xl border border-border bg-background/90 p-2.5 shadow-sm">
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
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none opacity-[0.2] dark:opacity-[0.26] transition-transform duration-500 group-hover:scale-[1.04] ${className}`}
      >
        <div className="absolute right-4 bottom-6 flex flex-col items-end gap-2.5 -rotate-3">
          <BachsMark />
          <div className="flex items-center gap-2 pr-3">
            <span className="h-px w-8 bg-success/70" />
            <span className="text-[9px] font-bold uppercase tracking-widest text-success">
              Auto Failover
            </span>
            <span className="h-px w-6 bg-success/70" />
          </div>
          <SquadMark className="-translate-x-4" />
        </div>
      </div>
    );
  }

  if (variant === 'fx') {
    return (
      <div
        aria-hidden="true"
        style={maskStyle}
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none opacity-[0.17] dark:opacity-[0.23] transition-transform duration-500 group-hover:scale-[1.04] ${className}`}
      >
        <div className="absolute -right-6 -bottom-8 h-52 w-52 rounded-full border border-dashed border-border" />
        <div className="absolute right-5 bottom-6 flex items-center gap-2.5 -rotate-6">
          <div className="grid h-14 w-14 place-items-center rounded-full border border-border bg-background/90 p-2">
            <img src="/logos/usdc.png" alt="" className="h-full w-full rounded-full object-cover" />
          </div>
          <div className="grid h-14 w-14 -translate-y-4 place-items-center rounded-full border border-border bg-background/90 p-2">
            <img src="/logos/ausd.png" alt="" className="h-full w-full rounded-full object-cover" />
          </div>
          <div className="grid h-16 w-16 place-items-center rounded-full border border-success/50 bg-background/90 p-2 text-success font-bold text-2xl">
            <img
              src="/logos/ngnc-coin.png"
              alt=""
              className="h-full w-full rounded-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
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
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none opacity-[0.16] dark:opacity-[0.22] transition-transform duration-500 group-hover:scale-[1.04] ${className}`}
      >
        <div className="absolute right-4 bottom-4 grid grid-cols-3 gap-2 -rotate-6">
          {BANK_TILES.map((b) => (
            <div
              key={b.name}
              className="grid h-11 w-11 place-items-center rounded-xl border border-border/60 bg-white p-1.5 shadow-sm overflow-hidden"
            >
              <img
                src={b.src}
                alt=""
                className="h-full w-full object-contain"
                loading="lazy"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
            </div>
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
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none opacity-[0.16] dark:opacity-[0.22] transition-transform duration-500 group-hover:scale-[1.04] ${className}`}
    >
      <div className="absolute right-5 bottom-6 flex items-center gap-2.5 -rotate-3">
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background/90 px-3 py-2 text-[11px] font-bold text-foreground">
          <ShieldCheck className="h-4 w-4 text-success" />
          <span>Dojah</span>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background/90 px-3 py-2 text-[11px] font-bold text-foreground -translate-y-3">
          <ShieldCheck className="h-4 w-4 text-success" />
          <span>Sumsub</span>
        </div>
      </div>
    </div>
  );
}

