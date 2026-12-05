import React, { useEffect, useState } from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { useChainsStore, findChain } from '../../store/chains.store';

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
      <View
        style={[
          styles.monogramBadge,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: '#0D0F14',
            borderWidth: 1,
            borderColor: '#14B6E7',
          },
        ]}
      >
        <Text
          style={[
            styles.monogramText,
            { color: '#14B6E7', fontSize: Math.max(8, Math.round(size * 0.4)) },
          ]}
          numberOfLines={1}
        >
          XLM
        </Text>
      </View>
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
    fontWeight: '800',
    letterSpacing: 0.2,
  },
});
