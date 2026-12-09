import React, { useEffect, useState } from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg';
import { useChainsStore, findChain } from '../../store/chains.store';
import { Typography } from '../../constants/typography';

interface ChainLogoProps {
  chain: string;
  size?: number;
  logoUrl?: string;
  color?: string;
  shortName?: string;
}

function getMonogram(label: string): string {
  const cleaned = label.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleaned.length >= 2) return cleaned.slice(0, 2);
  if (cleaned.length === 1) return cleaned;
  return 'EV';
}

export const ChainLogo: React.FC<ChainLogoProps> = ({
  chain,
  size = 20,
  logoUrl,
  color,
  shortName,
}) => {
  const chains = useChainsStore((s) => s.chains);
  const matched = findChain(chains, chain);

  const effectiveLogoUrl = logoUrl || matched?.logoUrl;
  const effectiveColor = color || matched?.color || '#3B82F6';
  const effectiveShortName = shortName || matched?.shortName || chain;

  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [effectiveLogoUrl]);

  const normalized = (chain || '').toLowerCase();

  if (normalized.includes('solana') || normalized === 'sol') {
    return (
      <Image
        source={require('../../../assets/logos/solana.png')}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        resizeMode="contain"
      />
    );
  }

  if (normalized.includes('monad')) {
    return (
      <Image
        source={require('../../../assets/logos/monad.png')}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        resizeMode="contain"
      />
    );
  }

  if (normalized.includes('stellar') || normalized === 'xlm') {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Circle cx="32" cy="32" r="32" fill="#0D0F14" />
        <Path
          d="M50.5 18.8L44.7 21.8L20.5 34.1C20.2 33.4 20.1 32.7 20.1 32C20.1 25.4 25.4 20.1 32 20.1C34.9 20.1 37.6 21.1 39.7 22.9L43.2 21.1C40.3 18.4 36.3 16.7 32 16.7C23.5 16.7 16.7 23.5 16.7 32C16.7 33.3 16.9 34.6 17.2 35.8L13.5 37.7V41.5L18.9 38.7L20.4 38L44.6 25.7L50.5 22.7V18.8Z"
          fill="#FFFFFF"
        />
        <Path
          d="M50.5 25.5L45.1 28.3L43.6 29L19.4 41.3L13.5 44.3V48.2L19.3 45.2L43.5 32.9C43.8 33.6 43.9 34.3 43.9 35C43.9 41.6 38.6 46.9 32 46.9C29.1 46.9 26.4 45.9 24.3 44.1L20.8 45.9C23.7 48.6 27.7 50.3 32 50.3C40.5 50.3 47.3 43.5 47.3 35C47.3 33.7 47.1 32.4 46.8 31.2L50.5 29.3V25.5Z"
          fill="#14B6E7"
        />
      </Svg>
    );
  }

  if (normalized.includes('base')) {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Circle cx="32" cy="32" r="32" fill="#0052FF" />
        <Path
          d="M31.9 48C40.8 48 48 40.8 48 32C48 23.2 40.8 16 31.9 16C23.5 16 16.6 22.5 16 30.7H37.1V33.3H16C16.6 41.5 23.5 48 31.9 48Z"
          fill="#FFFFFF"
        />
      </Svg>
    );
  }

  if (normalized.includes('polygon') || normalized === 'matic' || normalized === 'pol') {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Circle cx="32" cy="32" r="32" fill="#8247E5" />
        <Path
          d="M41.3 25.8C40.6 25.4 39.7 25.4 39 25.8L33.7 28.9L30.1 31L24.8 34.1C24.1 34.5 23.2 34.5 22.5 34.1L18.3 31.6C17.6 31.2 17.2 30.4 17.2 29.6V24.7C17.2 23.9 17.6 23.1 18.3 22.7L22.5 20.3C23.2 19.9 24.1 19.9 24.8 20.3L29 22.7C29.7 23.1 30.1 23.9 30.1 24.7V27.8L33.7 25.7V22.6C33.7 21.8 33.3 21 32.6 20.6L24.9 16.1C24.2 15.7 23.3 15.7 22.6 16.1L14.8 20.6C14.1 21 13.7 21.8 13.7 22.6V31.6C13.7 32.4 14.1 33.2 14.8 33.6L22.6 38.1C23.3 38.5 24.2 38.5 24.9 38.1L30.2 35L33.8 32.9L39.1 29.8C39.8 29.4 40.7 29.4 41.4 29.8L45.6 32.2C46.3 32.6 46.7 33.4 46.7 34.2V39.1C46.7 39.9 46.3 40.7 45.6 41.1L41.4 43.5C40.7 43.9 39.8 43.9 39.1 43.5L34.9 41.1C34.2 40.7 33.8 39.9 33.8 39.1V36L30.2 38.1V41.2C30.2 42 30.6 42.8 31.3 43.2L39.1 47.7C39.8 48.1 40.7 48.1 41.4 47.7L49.2 43.2C49.9 42.8 50.3 42 50.3 41.2V32.2C50.3 31.4 49.9 30.6 49.2 30.2L41.3 25.8Z"
          fill="#FFFFFF"
        />
      </Svg>
    );
  }

  if (normalized.includes('arbitrum') || normalized === 'arb') {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Circle cx="32" cy="32" r="32" fill="#213147" />
        <Path d="M32 14L47 22.7V40.3L32 49L17 40.3V22.7L32 14Z" stroke="#96BEDC" strokeWidth="2.5" fill="none" />
        <Path d="M34.5 23L42.5 39.5L38.3 42L32.2 29.2L26.5 41L22.5 38.8L30.2 23H34.5Z" fill="#28A0F0" />
        <Path d="M37.5 23L44.5 37.5L41.8 39.1L35.4 25.8L37.5 23Z" fill="#FFFFFF" />
      </Svg>
    );
  }

  if (normalized.includes('optimism') || normalized === 'op') {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Circle cx="32" cy="32" r="32" fill="#FF0420" />
        <SvgText x="32" y="39" textAnchor="middle" fill="#FFFFFF" fontWeight="900" fontSize="22">
          OP
        </SvgText>
      </Svg>
    );
  }

  if (normalized.includes('bsc') || normalized.includes('bnb')) {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Circle cx="32" cy="32" r="32" fill="#F0B90B" />
        <Path
          d="M32 16L37.5 21.5L27.5 31.5L22 26L32 16ZM42 26L47.5 31.5L32 47L16.5 31.5L22 26L32 36L42 26ZM16.5 31.5L21 27L25.5 31.5L21 36L16.5 31.5ZM32 27.5L36.5 32L32 36.5L27.5 32L32 27.5Z"
          fill="#FFFFFF"
        />
      </Svg>
    );
  }

  if (effectiveLogoUrl && !imageError) {
    return (
      <Image
        source={{ uri: effectiveLogoUrl }}
        onError={() => setImageError(true)}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        resizeMode="contain"
      />
    );
  }

  const initials = getMonogram(effectiveShortName);

  return (
    <View
      style={[
        styles.monogramBadge,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: effectiveColor,
        },
      ]}
    >
      <Text
        style={[
          styles.monogramText,
          { fontSize: Math.max(8, Math.round(size * 0.42)) },
        ]}
        numberOfLines={1}
      >
        {initials}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  monogramBadge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  monogramText: {
    color: '#FFFFFF',
    fontFamily: Typography.title3.fontFamily,
    letterSpacing: 0.2,
  },
});
