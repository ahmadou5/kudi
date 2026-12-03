'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { cn } from '@/lib/cn';

export interface BlobatarAvatarProps {
  avatarUrl?: string | null;
  seed: string;
  size?: number;
  alt?: string;
  className?: string;
}

type BlobPalette = {
  bgFrom: string;
  bgTo: string;
  bodyFrom: string;
  bodyMid: string;
  bodyTo: string;
  cheek: string;
  highlight: string;
};

const PALETTES: BlobPalette[] = [
  {
    bgFrom: '#064e3b',
    bgTo: '#022c22',
    bodyFrom: '#34d399',
    bodyMid: '#10b981',
    bodyTo: '#059669',
    cheek: '#a7f3d0',
    highlight: '#ecfdf5',
  },
  {
    bgFrom: '#312e81',
    bgTo: '#1e1b4b',
    bodyFrom: '#a78bfa',
    bodyMid: '#8b5cf6',
    bodyTo: '#6366f1',
    cheek: '#f5d0fe',
    highlight: '#f5f3ff',
  },
  {
    bgFrom: '#7c2d12',
    bgTo: '#431407',
    bodyFrom: '#fbbf24',
    bodyMid: '#f97316',
    bodyTo: '#ea580c',
    cheek: '#fed7aa',
    highlight: '#fffbeb',
  },
  {
    bgFrom: '#0c4a6e',
    bgTo: '#082f49',
    bodyFrom: '#38bdf8',
    bodyMid: '#0ea5e9',
    bodyTo: '#0284c7',
    cheek: '#bae6fd',
    highlight: '#f0f9ff',
  },
  {
    bgFrom: '#831843',
    bgTo: '#500724',
    bodyFrom: '#f472b6',
    bodyMid: '#ec4899',
    bodyTo: '#db2777',
    cheek: '#fbcfe8',
    highlight: '#fdf2f8',
  },
  {
    bgFrom: '#134e4a',
    bgTo: '#042f2e',
    bodyFrom: '#2dd4bf',
    bodyMid: '#14b8a6',
    bodyTo: '#0d9488',
    cheek: '#99f6e4',
    highlight: '#f0fdfa',
  },
  {
    bgFrom: '#3b0764',
    bgTo: '#1e1b4b',
    bodyFrom: '#e879f9',
    bodyMid: '#c026d3',
    bodyTo: '#9333ea',
    cheek: '#f5d0fe',
    highlight: '#fae8ff',
  },
  {
    bgFrom: '#365314',
    bgTo: '#1a2e05',
    bodyFrom: '#a3e635',
    bodyMid: '#84cc16',
    bodyTo: '#16a34a',
    cheek: '#d9f99d',
    highlight: '#f7fee7',
  },
];

function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createPrng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a smooth, closed organic blob path centered around (50, 53)
 * using Catmull-Rom to cubic Bezier conversion so curves stay plump and friendly.
 */
function generateBlobPath(rand: () => number): string {
  const numPoints = 8;
  const cx = 50;
  const cy = 53;
  const baseRadiusX = 30 + rand() * 4;
  const baseRadiusY = 29 + rand() * 4;
  const phase = rand() * Math.PI * 2;
  const points: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < numPoints; i++) {
    const angle = (i / numPoints) * Math.PI * 2 + phase;
    const wobble = 0.88 + rand() * 0.22;
    points.push({
      x: cx + Math.cos(angle) * baseRadiusX * wobble,
      y: cy + Math.sin(angle) * baseRadiusY * wobble,
    });
  }

  const tension = 0.22;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < numPoints; i++) {
    const p0 = points[(i - 1 + numPoints) % numPoints];
    const p1 = points[i];
    const p2 = points[(i + 1) % numPoints];
    const p3 = points[(i + 2) % numPoints];

    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return `${d} Z`;
}

export function BlobatarAvatar({
  avatarUrl,
  seed,
  size = 36,
  alt = 'User avatar',
  className,
}: BlobatarAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');

  useEffect(() => {
    setImgError(false);
  }, [avatarUrl]);

  const trimmedUrl = avatarUrl?.trim() || '';
  const showImage = Boolean(trimmedUrl) && !imgError;

  const spec = useMemo(() => {
    const normalizedSeed = (seed || 'kudi-user').trim().toLowerCase();
    const h = hashSeed(normalizedSeed);
    const rand = createPrng(h);

    const palette = PALETTES[h % PALETTES.length];
    const blobPath = generateBlobPath(rand);
    const eyeSpread = 8.5 + rand() * 3.5;
    const eyeY = 48 + (rand() - 0.5) * 3;
    const eyeRadius = 3.2 + rand() * 1.1;
    const eyeStyle = Math.floor(rand() * 3); // 0: glossy round, 1: bright wide, 2: happy arc
    const mouthStyle = Math.floor(rand() * 3); // 0: gentle smile, 1: wide grin, 2: cute dot/o
    const tilt = (rand() - 0.5) * 10;

    return {
      palette,
      blobPath,
      eyeSpread,
      eyeY,
      eyeRadius,
      eyeStyle,
      mouthStyle,
      tilt,
    };
  }, [seed]);

  if (showImage) {
    return (
      <div
        className={cn(
          'relative shrink-0 overflow-hidden rounded-full border border-border/70 bg-muted',
          className
        )}
        style={{ width: size, height: size }}
      >
        <img
          src={trimmedUrl}
          alt={alt}
          width={size}
          height={size}
          onError={() => setImgError(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  const { palette, blobPath, eyeSpread, eyeY, eyeRadius, eyeStyle, mouthStyle, tilt } = spec;
  const bgGradId = `blob-bg-${safeId}`;
  const bodyGradId = `blob-body-${safeId}`;
  const shineGradId = `blob-shine-${safeId}`;

  const leftEyeX = 50 - eyeSpread;
  const rightEyeX = 50 + eyeSpread;

  return (
    <div
      className={cn(
        'relative shrink-0 overflow-hidden rounded-full border border-border/60 shadow-xs select-none',
        className
      )}
      style={{ width: size, height: size }}
      role="img"
      aria-label={alt}
      title={alt}
    >
      <svg
        viewBox="0 0 100 100"
        width={size}
        height={size}
        xmlns="http://www.w3.org/2000/svg"
        className="block h-full w-full"
      >
        <defs>
          <linearGradient id={bgGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={palette.bgFrom} />
            <stop offset="100%" stopColor={palette.bgTo} />
          </linearGradient>
          <linearGradient id={bodyGradId} x1="15%" y1="10%" x2="85%" y2="90%">
            <stop offset="0%" stopColor={palette.bodyFrom} />
            <stop offset="55%" stopColor={palette.bodyMid} />
            <stop offset="100%" stopColor={palette.bodyTo} />
          </linearGradient>
          <radialGradient id={shineGradId} cx="32%" cy="28%" r="50%">
            <stop offset="0%" stopColor={palette.highlight} stopOpacity="0.6" />
            <stop offset="100%" stopColor={palette.highlight} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Background */}
        <rect width="100" height="100" fill={`url(#${bgGradId})`} />

        {/* Subtle ambient halo */}
        <circle cx="50" cy="54" r="38" fill={palette.bodyMid} opacity="0.16" />

        {/* Blob character */}
        <g transform={`rotate(${tilt.toFixed(1)} 50 53)`}>
          <path d={blobPath} fill={`url(#${bodyGradId})`} />
          <path d={blobPath} fill={`url(#${shineGradId})`} />

          {/* Top-left glossy highlight */}
          <ellipse
            cx="37"
            cy="37"
            rx="9"
            ry="5"
            transform="rotate(-28 37 37)"
            fill={palette.highlight}
            opacity="0.38"
          />

          {/* Subtle cheeks */}
          <ellipse
            cx={leftEyeX - 4.5}
            cy={eyeY + 6.5}
            rx="4.2"
            ry="2.4"
            fill={palette.cheek}
            opacity="0.45"
          />
          <ellipse
            cx={rightEyeX + 4.5}
            cy={eyeY + 6.5}
            rx="4.2"
            ry="2.4"
            fill={palette.cheek}
            opacity="0.45"
          />

          {/* Eyes */}
          {eyeStyle === 2 ? (
            <g
              stroke="#0f172a"
              strokeWidth="2.8"
              strokeLinecap="round"
              fill="none"
            >
              <path
                d={`M ${(leftEyeX - 3.6).toFixed(1)} ${(eyeY + 1).toFixed(1)} Q ${leftEyeX.toFixed(1)} ${(eyeY - 4.2).toFixed(1)} ${(leftEyeX + 3.6).toFixed(1)} ${(eyeY + 1).toFixed(1)}`}
              />
              <path
                d={`M ${(rightEyeX - 3.6).toFixed(1)} ${(eyeY + 1).toFixed(1)} Q ${rightEyeX.toFixed(1)} ${(eyeY - 4.2).toFixed(1)} ${(rightEyeX + 3.6).toFixed(1)} ${(eyeY + 1).toFixed(1)}`}
              />
            </g>
          ) : (
            <g>
              {eyeStyle === 1 && (
                <>
                  <circle cx={leftEyeX} cy={eyeY} r={eyeRadius + 1.8} fill="#ffffff" opacity="0.92" />
                  <circle cx={rightEyeX} cy={eyeY} r={eyeRadius + 1.8} fill="#ffffff" opacity="0.92" />
                </>
              )}
              <circle cx={leftEyeX} cy={eyeY} r={eyeRadius} fill="#0f172a" />
              <circle cx={rightEyeX} cy={eyeY} r={eyeRadius} fill="#0f172a" />
              {/* Specular catchlights */}
              <circle
                cx={leftEyeX - eyeRadius * 0.34}
                cy={eyeY - eyeRadius * 0.34}
                r={eyeRadius * 0.36}
                fill="#ffffff"
              />
              <circle
                cx={rightEyeX - eyeRadius * 0.34}
                cy={eyeY - eyeRadius * 0.34}
                r={eyeRadius * 0.36}
                fill="#ffffff"
              />
            </g>
          )}

          {/* Mouth */}
          {mouthStyle === 0 && (
            <path
              d={`M 45 ${(eyeY + 9.5).toFixed(1)} Q 50 ${(eyeY + 14.5).toFixed(1)} 55 ${(eyeY + 9.5).toFixed(1)}`}
              stroke="#0f172a"
              strokeWidth="2.4"
              strokeLinecap="round"
              fill="none"
            />
          )}
          {mouthStyle === 1 && (
            <path
              d={`M 43.5 ${(eyeY + 8.5).toFixed(1)} Q 50 ${(eyeY + 16).toFixed(1)} 56.5 ${(eyeY + 8.5).toFixed(1)}`}
              stroke="#0f172a"
              strokeWidth="2.5"
              strokeLinecap="round"
              fill="none"
            />
          )}
          {mouthStyle === 2 && (
            <ellipse
              cx="50"
              cy={eyeY + 11}
              rx="2.6"
              ry="2.2"
              fill="#0f172a"
              opacity="0.88"
            />
          )}
        </g>
      </svg>
    </div>
  );
}
