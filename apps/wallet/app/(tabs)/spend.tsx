import React, { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowLeft, ChevronRight, Globe2, Landmark, Send } from 'lucide-react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppPalette, hexToRgba } from '../../src/lib/theme';
import { Typography } from '../../src/constants/typography';
import { Spacing } from '../../src/constants/spacing';
import { CurrencyLogo } from '../../src/components/ui/CurrencyLogo';
import { EnterSection } from '../../src/lib/animations';
import { haptics } from '../../src/lib/haptics';

const SEND_RAILS = [
  {
    id: 'ngn',
    title: 'Send NGN (Bank Transfer)',
    subtitle: 'Instant NIP payout to any Nigerian bank account',
    currency: 'NGN',
    route: '/send/ngn' as const,
  },
  {
    id: 'onchain',
    title: 'Send Crypto On-Chain',
    subtitle: 'Transfer USDC across Solana, Stellar & EVM networks',
    currency: 'USDC',
    route: '/send/onchain' as const,
  },
  {
    id: 'usd',
    title: 'Send USD (US Bank)',
    subtitle: 'ACH & domestic US wire transfers',
    currency: 'USD',
    route: '/send/usd' as const,
  },
  {
    id: 'eur',
    title: 'Send EUR (SEPA)',
    subtitle: 'SEPA & SEPA Instant transfers across Europe',
    currency: 'EUR',
    route: '/send/eur' as const,
  },
  {
    id: 'gbp',
    title: 'Send GBP (UK FPS)',
    subtitle: 'UK Faster Payments to any UK sort code & account',
    currency: 'GBP',
    route: '/send/gbp' as const,
  },
];

export default function SpendTab() {
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ address?: string }>();

  // Forward incoming scanned crypto addresses straight to the live on-chain send flow
  useEffect(() => {
    if (params.address && params.address.trim()) {
      router.replace({
        pathname: '/send/onchain',
        params: { address: params.address.trim() },
      });
    }
  }, [params.address]);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={{
        paddingHorizontal: Spacing.md,
        paddingTop: 12,
        paddingBottom: Math.max(insets.bottom + 24, 32),
        gap: 14,
      }}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerRow}>
        <TouchableOpacity
          onPress={() => {
            haptics.tap();
            router.back();
          }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={[styles.backButton, { backgroundColor: palette.card, borderColor: palette.border }]}
          activeOpacity={0.7}
        >
          <ArrowLeft size={20} color={palette.text} />
        </TouchableOpacity>
        <Text style={[Typography.title1, { color: palette.text }]}>Send Money</Text>
      </View>

      <EnterSection index={0}>
        <Text style={[Typography.footnote, { color: palette.textSecondary }]}>
          Choose a payout rail to send funds directly from your Kudi balance.
        </Text>
      </EnterSection>

      <EnterSection index={1}>
        <View style={[styles.groupCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
          {SEND_RAILS.map((rail, idx) => (
            <React.Fragment key={rail.id}>
              {idx > 0 && <View style={[styles.divider, { backgroundColor: palette.border }]} />}
              <TouchableOpacity
                onPress={() => {
                  haptics.tap();
                  router.push(rail.route);
                }}
                activeOpacity={0.75}
                style={styles.row}
                accessibilityRole="button"
                accessibilityLabel={rail.title}
              >
                <View style={[styles.iconTile, { backgroundColor: hexToRgba(palette.text, 0.06) }]}>
                  <CurrencyLogo currency={rail.currency} size={28} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={[Typography.bodyBold, { color: palette.text, fontSize: 14 }]} numberOfLines={1}>
                    {rail.title}
                  </Text>
                  <Text style={[Typography.footnote, { color: palette.textSecondary, marginTop: 2 }]} numberOfLines={1}>
                    {rail.subtitle}
                  </Text>
                </View>
                <ChevronRight size={18} color={palette.textSecondary} />
              </TouchableOpacity>
            </React.Fragment>
          ))}
        </View>
      </EnterSection>

      <EnterSection index={2}>
        <View style={[styles.infoStrip, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.infoItem}>
            <Landmark size={15} color={palette.primary} />
            <Text style={[Typography.footnote, { color: palette.textSecondary }]}>Bank Payouts</Text>
          </View>
          <View style={styles.infoItem}>
            <Send size={15} color={palette.success} />
            <Text style={[Typography.footnote, { color: palette.textSecondary }]}>On-Chain USDC</Text>
          </View>
          <View style={styles.infoItem}>
            <Globe2 size={15} color={palette.primary} />
            <Text style={[Typography.footnote, { color: palette.textSecondary }]}>Global Rails</Text>
          </View>
        </View>
      </EnterSection>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 4,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  divider: {
    height: 1,
    marginLeft: 66,
  },
  iconTile: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: {
    flex: 1,
  },
  infoStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  infoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
