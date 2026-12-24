import React from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Smartphone } from 'lucide-react-native';
import { useAppPalette, hexToRgba } from '../../src/lib/theme';
import { Typography } from '../../src/constants/typography';
import { Spacing } from '../../src/constants/spacing';
import { EnterSection } from '../../src/lib/animations';
import { haptics } from '../../src/lib/haptics';

export default function AirtimeBillScreen() {
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: palette.bg,
          paddingTop: Math.max(insets.top + 12, 24),
          paddingBottom: Math.max(insets.bottom + 24, 32),
        },
      ]}
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            haptics.tap();
            router.back();
          }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={12}
          style={({ pressed }) => [
            styles.backBtn,
            { backgroundColor: palette.card, borderColor: palette.border },
            pressed && { opacity: 0.65 },
          ]}
        >
          <ArrowLeft size={20} color={palette.text} />
        </Pressable>
        <Text style={[Typography.title2, { color: palette.text }]}>Bills & Airtime</Text>
      </View>

      <View style={styles.center}>
        <EnterSection index={0}>
          <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <View style={[styles.iconWrap, { backgroundColor: hexToRgba(palette.primary, 0.14) }]}>
              <Smartphone size={32} color={palette.primary} />
            </View>
            <View style={[styles.badge, { backgroundColor: hexToRgba(palette.warning, 0.14) }]}>
              <Text style={[Typography.caption, { color: palette.warning, letterSpacing: 1 }]}>
                COMING SOON
              </Text>
            </View>
            <Text style={[Typography.title2, { color: palette.text, textAlign: 'center' }]}>
              Bills & Airtime Coming Soon
            </Text>
            <Text style={[Typography.body, { color: palette.textSecondary, textAlign: 'center', lineHeight: 21 }]}>
              Airtime, mobile data, and utility bill payments are launching in an upcoming release. In the meantime, you can send NGN instantly to any Nigerian bank account.
            </Text>

            <Pressable
              onPress={() => {
                haptics.tap();
                router.replace('/(tabs)');
              }}
              accessibilityRole="button"
              accessibilityLabel="Back to Home"
              style={({ pressed }) => [
                styles.ctaBtn,
                { backgroundColor: palette.text },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={[Typography.bodyBold, { color: palette.bg }]}>Back to Home</Text>
            </Pressable>
          </View>
        </EnterSection>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: Spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    flex: 1,
    justifyContent: 'center',
  },
  card: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  iconWrap: {
    width: 68,
    height: 68,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  ctaBtn: {
    marginTop: 8,
    width: '100%',
    height: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
