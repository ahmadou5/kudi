import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useAppPalette } from '../lib/theme';
import { haptics } from '../lib/haptics';
import { Typography } from '../constants/typography';
import { Spacing } from '../constants/spacing';
import { AppModal, useAppModal } from './ui/AppModal';
import { KudiLogo } from './ui/KudiLogo';

export function AppVersionFooter() {
  const palette = useAppPalette();
  const modal = useAppModal();

  const nativeVersion = Constants.expoConfig?.version || '1.0.0';
  const nativeBuild = Constants.expoConfig?.ios?.buildNumber || Constants.expoConfig?.android?.versionCode || '1';
  const sdkVersion = Constants.expoConfig?.sdkVersion;

  const handleShowVersionInfo = () => {
    haptics.tap();
    modal.show({
      title: 'Kudi Wallet',
      description: [
        `Version: ${nativeVersion} (Build ${nativeBuild})`,
        sdkVersion ? `Expo SDK: ${sdkVersion}` : null,
        'Updates are delivered through the App Store and Google Play.',
      ]
        .filter(Boolean)
        .join('\n'),
      type: 'info',
      primaryText: 'Done',
      onPrimaryPress: () => modal.hide(),
    });
  };

  return (
    <View style={styles.container}>
      <KudiLogo size={26} style={{ marginBottom: 6 }} />
      <Text style={[styles.metaText, { color: palette.textSecondary }]}>
        {`APP VERSION: ${nativeVersion} (${nativeBuild})`}
      </Text>
      <Text style={[styles.metaText, { color: palette.textSecondary }]}>
        RUNTIME: KUDI LIVE ENGINE
      </Text>

      <Pressable
        onPress={handleShowVersionInfo}
        accessibilityRole="button"
        accessibilityLabel="App version info"
        style={({ pressed }) => [styles.updateButton, pressed && { opacity: 0.65 }]}
      >
        <Text style={[styles.updateText, styles.underline, { color: palette.primary }]}>
          Version info
        </Text>
      </Pressable>

      <AppModal config={modal.config} onClose={modal.hide} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.lg,
    gap: 4,
  },
  metaText: {
    fontSize: 11,
    fontFamily: Typography.currencySub.fontFamily,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    textAlign: 'center',
    lineHeight: 15,
  },
  updateButton: {
    marginTop: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  updateText: {
    fontSize: 12,
    fontFamily: Typography.currencySub.fontFamily,
    textAlign: 'center',
  },
  underline: {
    textDecorationLine: 'underline',
  },
});
