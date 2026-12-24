import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Rect } from 'react-native-svg';

export type CurrencyCode =
  | 'NGN'
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'JPY'
  | 'CAD'
  | 'CHF'
  | 'AUD'
  | 'CNY'
  | 'USDC'
  | 'USDT'
  | 'AUSD';

const FALLBACK_CURRENCY_BADGES: Record<string, { symbol: string; bg: string; fg: string }> = {
  JPY: { symbol: '¥', bg: '#BC002D', fg: '#FFFFFF' },
  CAD: { symbol: 'C$', bg: '#D80621', fg: '#FFFFFF' },
  CHF: { symbol: 'Fr', bg: '#DA291C', fg: '#FFFFFF' },
  AUD: { symbol: 'A$', bg: '#012169', fg: '#FFFFFF' },
  CNY: { symbol: '¥', bg: '#DE2910', fg: '#FFDE00' },
};

interface CurrencyLogoProps {
  currency: CurrencyCode | string;
  size?: number;
  ringColor?: string;
}

const USDC_LOGO = require('../../../assets/logos/usdc.png');
const AUSD_LOGO = require('../../../assets/logos/ausd.png');

/**
 * Circular currency & stablecoin logo component.
 * - Fiat currencies (NGN, USD, EUR, GBP) render crisp vector country flags clipped cleanly into a circle.
 * - Stablecoins (USDC, AUSD, USDT) render their official token logos clipped into a circle.
 */
export const CurrencyLogo: React.FC<CurrencyLogoProps> = ({
  currency,
  size = 24,
  ringColor = 'rgba(255,255,255,0.14)',
}) => {
  const code = String(currency || '').toUpperCase();
  const clipId = `clip_${code}_${size}`;

  if (code === 'USDC') {
    return (
      <View style={[styles.wrap, { width: size, height: size, borderRadius: size / 2, borderColor: ringColor }]}>
        <Image source={USDC_LOGO} style={{ width: size, height: size, borderRadius: size / 2 }} resizeMode="cover" />
      </View>
    );
  }

  if (code === 'AUSD') {
    return (
      <View style={[styles.wrap, { width: size, height: size, borderRadius: size / 2, borderColor: ringColor }]}>
        <Image source={AUSD_LOGO} style={{ width: size, height: size, borderRadius: size / 2 }} resizeMode="cover" />
      </View>
    );
  }

  if (code === 'USDT') {
    return (
      <View style={[styles.wrap, { width: size, height: size, borderRadius: size / 2, borderColor: ringColor }]}>
        <Svg width={size} height={size} viewBox="0 0 32 32">
          <Circle cx="16" cy="16" r="16" fill="#26A17B" />
          <Path
            d="M17.92 17.38v-.01c-.11.01-.68.04-1.94.04-1.01 0-1.72-.03-1.97-.04v.01c-3.89-.17-6.8-.85-6.8-1.66s2.91-1.49 6.8-1.66v2.65c.26.02.98.06 1.99.06 1.21 0 1.81-.05 1.92-.06v-2.65c3.88.17 6.78.85 6.78 1.66s-2.9 1.49-6.78 1.66zm0-3.59v-2.37h5.43V7.8H8.65v3.62h5.43v2.37c-4.4.2-7.71 1.07-7.71 2.12s3.31 1.92 7.71 2.12v7.6h3.84v-7.6c4.39-.2 7.69-1.07 7.69-2.12s-3.3-1.92-7.69-2.12z"
            fill="#FFFFFF"
          />
        </Svg>
      </View>
    );
  }

  if (code === 'NGN') {
    return (
      <View style={[styles.wrap, { width: size, height: size, borderRadius: size / 2, borderColor: ringColor }]}>
        <Svg width={size} height={size} viewBox="0 0 32 32">
          <Defs>
            <ClipPath id={clipId}>
              <Circle cx="16" cy="16" r="16" />
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${clipId})`}>
            <Rect x="0" y="0" width="10.67" height="32" fill="#008751" />
            <Rect x="10.67" y="0" width="10.67" height="32" fill="#FFFFFF" />
            <Rect x="21.33" y="0" width="10.67" height="32" fill="#008751" />
          </G>
        </Svg>
      </View>
    );
  }

  if (code === 'USD') {
    const stripeH = 32 / 13;
    return (
      <View style={[styles.wrap, { width: size, height: size, borderRadius: size / 2, borderColor: ringColor }]}>
        <Svg width={size} height={size} viewBox="0 0 32 32">
          <Defs>
            <ClipPath id={clipId}>
              <Circle cx="16" cy="16" r="16" />
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${clipId})`}>
            <Rect x="0" y="0" width="32" height="32" fill="#FFFFFF" />
            {[0, 2, 4, 6, 8, 10, 12].map((i) => (
              <Rect key={i} x="0" y={i * stripeH} width="32" height={stripeH} fill="#B22234" />
            ))}
            <Rect x="0" y="0" width="15.5" height={stripeH * 7} fill="#3C3B6E" />
            {[
              [3.5, 3.2], [7.5, 3.2], [11.5, 3.2],
              [5.5, 6.2], [9.5, 6.2], [13.2, 6.2],
              [3.5, 9.2], [7.5, 9.2], [11.5, 9.2],
              [5.5, 12.2], [9.5, 12.2], [13.2, 12.2],
              [3.5, 15.0], [7.5, 15.0], [11.5, 15.0],
            ].map(([cx, cy], idx) => (
              <Circle key={idx} cx={cx} cy={cy} r="0.95" fill="#FFFFFF" />
            ))}
          </G>
        </Svg>
      </View>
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
      <View style={[styles.wrap, { width: size, height: size, borderRadius: size / 2, borderColor: ringColor }]}>
        <Svg width={size} height={size} viewBox="0 0 32 32">
          <Defs>
            <ClipPath id={clipId}>
              <Circle cx="16" cy="16" r="16" />
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${clipId})`}>
            <Rect x="0" y="0" width="32" height="32" fill="#003399" />
            {stars.map((s, idx) => (
              <Circle key={idx} cx={s.cx} cy={s.cy} r="1.25" fill="#FFCC00" />
            ))}
          </G>
        </Svg>
      </View>
    );
  }

  if (code === 'GBP') {
    return (
      <View style={[styles.wrap, { width: size, height: size, borderRadius: size / 2, borderColor: ringColor }]}>
        <Svg width={size} height={size} viewBox="0 0 32 32">
          <Defs>
            <ClipPath id={clipId}>
              <Circle cx="16" cy="16" r="16" />
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${clipId})`}>
            <Rect x="0" y="0" width="32" height="32" fill="#012169" />
            {/* White diagonal saltire */}
            <Line x1="0" y1="0" x2="32" y2="32" stroke="#FFFFFF" strokeWidth="6.2" />
            <Line x1="32" y1="0" x2="0" y2="32" stroke="#FFFFFF" strokeWidth="6.2" />
            {/* Red diagonal saltire */}
            <Line x1="0" y1="0" x2="32" y2="32" stroke="#C8102E" strokeWidth="2.4" />
            <Line x1="32" y1="0" x2="0" y2="32" stroke="#C8102E" strokeWidth="2.4" />
            {/* White St George cross border */}
            <Rect x="12" y="0" width="8" height="32" fill="#FFFFFF" />
            <Rect x="0" y="12" width="32" height="8" fill="#FFFFFF" />
            {/* Red St George cross */}
            <Rect x="13.5" y="0" width="5" height="32" fill="#C8102E" />
            <Rect x="0" y="13.5" width="32" height="5" fill="#C8102E" />
          </G>
        </Svg>
      </View>
    );
  }

  const badge = FALLBACK_CURRENCY_BADGES[code];
  const label = badge?.symbol || code.slice(0, 3) || '?';
  const fontSize = Math.max(9, Math.round(size * (label.length > 2 ? 0.28 : label.length === 2 ? 0.36 : 0.46)));

  return (
    <View
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderColor: ringColor,
          backgroundColor: badge?.bg || '#334155',
        },
      ]}
    >
      <Text
        style={{
          color: badge?.fg || '#FFFFFF',
          fontSize,
          fontWeight: '700',
          includeFontPadding: false,
          textAlign: 'center',
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

