import React, { useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Search, SearchX, X } from 'lucide-react-native';
import { useAppPalette, hexToRgba } from '../../src/lib/theme';
import { Typography } from '../../src/constants/typography';
import { ActivityEmptyState } from '../../src/components/ActivityEmptyState';
import { useDepositRequestStore } from '../../src/store/deposit-request.store';
import { TransactionCard } from '../../src/components/TransactionCard';
import { useTransactions } from '../../src/hooks/useTransactions';
import { useKudiWallet } from '../../src/hooks/useKudiWallet';
import { mapApiTransactions, TransactionDirection } from '../../src/utils/transactionMapper';
import { EnterSection } from '../../src/lib/animations';
import { haptics } from '../../src/lib/haptics';

type HistoryFilter = 'all' | TransactionDirection;

const FILTER_CHIPS: Array<{ id: HistoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'deposit', label: 'Deposits' },
  { id: 'payout', label: 'Payouts' },
  { id: 'send', label: 'Crypto' },
  { id: 'convert', label: 'Conversions' },
];

function ActivitySkeleton({ palette }: { palette: any }) {
  return (
    <View style={[styles.skeletonCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <View style={styles.skeletonRow}>
        <View style={[styles.skeletonCircle, { backgroundColor: palette.border }]} />
        <View style={styles.skeletonTextStack}>
          <View style={[styles.skeletonBar, { width: 120, backgroundColor: palette.border }]} />
          <View style={[styles.skeletonBar, { width: 80, height: 10, backgroundColor: palette.border }]} />
        </View>
        <View style={[styles.skeletonBar, { width: 60, height: 16, backgroundColor: palette.border }]} />
      </View>
    </View>
  );
}

export default function HistoryTab() {
  const requestDeposit = useDepositRequestStore((s) => s.requestDeposit);
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const { data: apiTxs, isLoading, refetch, isRefetching } = useTransactions(50);
  const { userId, rateNGN, fxRates } = useKudiWallet();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [searchFocused, setSearchFocused] = useState(false);

  const historyItems = useMemo(
    () => mapApiTransactions(apiTxs, userId, rateNGN, fxRates),
    [apiTxs, userId, rateNGN, fxRates]
  );

  const filteredItems = useMemo(() => {
    let items = historyItems;
    if (filter !== 'all') {
      items = items.filter((t) => t.direction === filter);
    }
    const q = query.trim().toLowerCase();
    if (q) {
      items = items.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.subtitle || '').toLowerCase().includes(q) ||
          t.amount.toLowerCase().includes(q) ||
          (t.ref || '').toLowerCase().includes(q) ||
          (t.tokenSymbol || '').toLowerCase().includes(q) ||
          (t.chain || '').toLowerCase().includes(q)
      );
    }
    return items;
  }, [historyItems, filter, query]);

  const hasFilters = filter !== 'all' || query.trim().length > 0;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 110 }}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={isRefetching}
          onRefresh={() => refetch()}
          tintColor={palette.text}
          colors={[palette.primary]}
        />
      }
    >
      <EnterSection index={0}>
        <Text style={[Typography.title1, { color: palette.text }]}>Activities</Text>
      </EnterSection>

      {/* Lightweight Search & Category Filter Chips */}
      <EnterSection index={1}>
        <View style={styles.controlsWrap}>
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: palette.card,
                borderColor: searchFocused ? palette.text : palette.border,
                borderWidth: searchFocused ? 1.5 : 1,
              },
            ]}
          >
            <Search size={16} color={searchFocused ? palette.text : palette.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              placeholder="Search name, asset, amount or ref"
              placeholderTextColor={hexToRgba(palette.text, 0.38)}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              style={[Typography.currencySub, styles.searchInput, { color: palette.text }]}
            />
            {query.length > 0 && (
              <Pressable
                onPress={() => {
                  haptics.tap();
                  setQuery('');
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <X size={16} color={palette.textSecondary} />
              </Pressable>
            )}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
          >
            {FILTER_CHIPS.map((chip) => {
              const selected = filter === chip.id;
              return (
                <Pressable
                  key={chip.id}
                  onPress={() => {
                    if (selected) return;
                    haptics.tap();
                    setFilter(chip.id);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [
                    styles.chip,
                    selected
                      ? { backgroundColor: palette.text, borderColor: palette.text }
                      : { backgroundColor: palette.card, borderColor: palette.border },
                    pressed && { opacity: 0.75 },
                  ]}
                >
                  <Text
                    style={[
                      Typography.currencySub,
                      { fontSize: 12, color: selected ? palette.bg : palette.text },
                    ]}
                  >
                    {chip.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </EnterSection>

      <EnterSection index={2} style={filteredItems.length === 0 ? { flex: 1 } : undefined}>
        <View style={[{ gap: 12, marginTop: 14 }, filteredItems.length === 0 && { flex: 1 }]}>
          {isLoading && historyItems.length === 0 ? (
            <>
              <ActivitySkeleton palette={palette} />
              <ActivitySkeleton palette={palette} />
              <ActivitySkeleton palette={palette} />
            </>
          ) : filteredItems.length > 0 ? (
            filteredItems.map((item) => (
              <TransactionCard key={item.id || item.ref} item={item} />
            ))
          ) : historyItems.length === 0 ? (
            <ActivityEmptyState
              title="Nothing here yet"
              body="Every deposit, transfer and payout shows up here as soon as it settles."
              primaryLabel="Deposit"
              onPrimary={() => {
                router.push('/(tabs)');
                requestDeposit();
              }}
              secondaryLabel="Refresh"
              onSecondary={() => refetch()}
            />
          ) : (
            <View style={[styles.noMatchCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <View style={[styles.noMatchIcon, { backgroundColor: hexToRgba(palette.text, 0.07) }]}>
                <SearchX size={22} color={palette.textSecondary} />
              </View>
              <Text style={[Typography.bodyBold, { color: palette.text, marginTop: 4 }]}>
                No matching transactions
              </Text>
              <Text style={[Typography.footnote, { color: palette.textSecondary, textAlign: 'center', maxWidth: 250 }]}>
                Try a different search term or reset your category filter.
              </Text>
              {hasFilters && (
                <Pressable
                  onPress={() => {
                    haptics.tap();
                    setQuery('');
                    setFilter('all');
                  }}
                  style={({ pressed }) => [
                    styles.clearBtn,
                    { backgroundColor: palette.text },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <Text style={[Typography.currencySub, { fontSize: 12, color: palette.bg }]}>
                    Clear filters
                  </Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      </EnterSection>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  controlsWrap: {
    marginTop: 14,
    gap: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 22,
  },
  searchInput: {
    flex: 1,
    padding: 0,
    height: '100%',
    fontSize: 13,
  },
  chipsRow: {
    gap: 8,
    paddingRight: 4,
  },
  chip: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noMatchCard: {
    alignItems: 'center',
    paddingVertical: 30,
    paddingHorizontal: 22,
    borderRadius: 20,
    borderWidth: 1,
    gap: 6,
  },
  noMatchIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  clearBtn: {
    marginTop: 10,
    paddingHorizontal: 18,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonCard: {
    padding: 16,
    borderRadius: 18,
    borderWidth: 1
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12
  },
  skeletonCircle: {
    width: 40,
    height: 40,
    borderRadius: 20
  },
  skeletonTextStack: {
    flex: 1,
    gap: 8
  },
  skeletonBar: {
    height: 14,
    borderRadius: 6
  }
});

