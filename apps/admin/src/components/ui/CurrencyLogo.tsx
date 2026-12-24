'use client';

import * as React from 'react';

export type CurrencyCode = 'NGN' | 'USD' | 'EUR' | 'GBP' | 'USDC' | 'AUSD' | 'USDT';

export function CurrencyLogo({
  currency,
  size = 20,
  className = '',
}: {
  currency: CurrencyCode | string;
  size?: number;
  className?: string;
}) {
  const code = String(currency || '').toUpperCase();
  const clipId = React.useId();

  if (code === 'USDC') {
    return (
      <img
        src="/logos/usdc.png"
        alt="USDC"
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className={`inline-block shrink-0 rounded-full object-cover ring-1 ring-white/15 ${className}`}
      />
    );
  }

  if (code === 'AUSD') {
    return (
      <img
        src="/logos/ausd.png"
        alt="AUSD"
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className={`inline-block shrink-0 rounded-full object-cover ring-1 ring-white/15 ${className}`}
      />
    );
  }

  if (code === 'USDT') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-label="USDT"
        className={`inline-block shrink-0 rounded-full ring-1 ring-white/15 ${className}`}
      >
        <circle cx="16" cy="16" r="16" fill="#26A17B" />
        <path
          d="M17.92 17.38v-.01c-.11.01-.68.04-1.94.04-1.01 0-1.72-.03-1.97-.04v.01c-3.89-.17-6.8-.85-6.8-1.66s2.91-1.49 6.8-1.66v2.65c.26.02.98.06 1.99.06 1.21 0 1.81-.05 1.92-.06v-2.65c3.88.17 6.78.85 6.78 1.66s-2.9 1.49-6.78 1.66zm0-3.59v-2.37h5.43V7.8H8.65v3.62h5.43v2.37c-4.4.2-7.71 1.07-7.71 2.12s3.31 1.92 7.71 2.12v7.6h3.84v-7.6c4.39-.2 7.69-1.07 7.69-2.12s-3.3-1.92-7.69-2.12z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  if (code === 'NGN') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-label="NGN"
        className={`inline-block shrink-0 rounded-full ring-1 ring-white/15 ${className}`}
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="16" cy="16" r="16" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect x="0" y="0" width="10.67" height="32" fill="#008751" />
          <rect x="10.67" y="0" width="10.67" height="32" fill="#FFFFFF" />
          <rect x="21.33" y="0" width="10.67" height="32" fill="#008751" />
        </g>
      </svg>
    );
  }

  if (code === 'USD') {
    const stripeH = 32 / 13;
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-label="USD"
        className={`inline-block shrink-0 rounded-full ring-1 ring-white/15 ${className}`}
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="16" cy="16" r="16" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect x="0" y="0" width="32" height="32" fill="#FFFFFF" />
          {[0, 2, 4, 6, 8, 10, 12].map((i) => (
            <rect key={i} x="0" y={i * stripeH} width="32" height={stripeH} fill="#B22234" />
          ))}
          <rect x="0" y="0" width="15.5" height={stripeH * 7} fill="#3C3B6E" />
          {[
            [3.5, 3.2], [7.5, 3.2], [11.5, 3.2],
            [5.5, 6.2], [9.5, 6.2], [13.2, 6.2],
            [3.5, 9.2], [7.5, 9.2], [11.5, 9.2],
            [5.5, 12.2], [9.5, 12.2], [13.2, 12.2],
            [3.5, 15.0], [7.5, 15.0], [11.5, 15.0],
          ].map(([cx, cy], idx) => (
            <circle key={idx} cx={cx} cy={cy} r="0.95" fill="#FFFFFF" />
          ))}
        </g>
      </svg>
    );
  }

  if (code === 'EUR') {
    const stars = Array.from({ length: 12 }, (_, i) => {
      const angle = (i * 30 - 90) * (Math.PI / 180);
      return {
        cx: 16 + Math.cos(angle) * 9.2,
        cy: 16 + Math.sin(angle) * 9.2,
      };
    });
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-label="EUR"
        className={`inline-block shrink-0 rounded-full ring-1 ring-white/15 ${className}`}
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="16" cy="16" r="16" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect x="0" y="0" width="32" height="32" fill="#003399" />
          {stars.map((s, idx) => (
            <circle key={idx} cx={s.cx} cy={s.cy} r="1.25" fill="#FFCC00" />
          ))}
        </g>
      </svg>
    );
  }

  if (code === 'GBP') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-label="GBP"
        className={`inline-block shrink-0 rounded-full ring-1 ring-white/15 ${className}`}
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="16" cy="16" r="16" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect x="0" y="0" width="32" height="32" fill="#012169" />
          <line x1="0" y1="0" x2="32" y2="32" stroke="#FFFFFF" strokeWidth="6.2" />
          <line x1="32" y1="0" x2="0" y2="32" stroke="#FFFFFF" strokeWidth="6.2" />
          <line x1="0" y1="0" x2="32" y2="32" stroke="#C8102E" strokeWidth="2.4" />
          <line x1="32" y1="0" x2="0" y2="32" stroke="#C8102E" strokeWidth="2.4" />
          <rect x="12" y="0" width="8" height="32" fill="#FFFFFF" />
          <rect x="0" y="12" width="32" height="8" fill="#FFFFFF" />
          <rect x="13.5" y="0" width="5" height="32" fill="#C8102E" />
          <rect x="0" y="13.5" width="32" height="5" fill="#C8102E" />
        </g>
      </svg>
    );
  }

  return (
    <span
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.42)) }}
      className={`inline-grid shrink-0 place-items-center rounded-full bg-zinc-700 font-bold text-white ring-1 ring-white/15 ${className}`}
    >
      {code.slice(0, 3)}
    </span>
  );
}

