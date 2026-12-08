import React, { useMemo, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  ActivityIndicator,
  Pressable,
  RefreshControl,
  Image,
  ImageSourcePropType
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { safeGoBack } from '../src/lib/lastRoute';
import * as Clipboard from 'expo-clipboard';
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  ArrowDownCircle,
  ArrowUpCircle,
  BadgeCheck,
  Bell,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Inbox,
  LucideIcon,
  Mail,
  ShieldCheck,
  X
} from 'lucide-react-native';
import { useAppPalette, hexToRgba, readableInk, type AppPalette } from '../src/lib/theme';
import { Typography } from '../src/constants/typography';
import { Spacing } from '../src/constants/spacing';
import { useNotifications, type AppNotification } from '../src/hooks/useNotifications';
import { haptics } from '../src/lib/haptics';
import { GorhomBottomSheet } from '../src/components/ui/GorhomBottomSheet';
import { NotificationEmptyVisual } from '../src/components/NotificationEmptyVisual';
import { CardBackgroundPattern } from '../src/components/ui/CardBackgroundPattern';
import { ChainLogo } from '../src/components/ui/ChainLogo';
import { SummaryCard } from '../src/components/send/SummaryCard';
import { EnterSection } from '../src/lib/animations';

export type { AppNotification };

const TOKEN_LOGOS: Record<'usdc' | 'ausd' | 'ngn', ImageSourcePropType> = {
  usdc: require('../assets/logos/usdc.png'),
  ausd: require('../assets/logos/ausd.png'),
  ngn: require('../assets/logos/ngnc.png')
};

type NotificationFilter = {
  key: 'ALL' | 'UNREAD' | 'DEPOSITS';
  title: string;
  Icon: LucideIcon;
  predicate: (notification: AppNotification) => boolean;
};

function isDepositNotification(n: AppNotification): boolean {
  const t = (n.type || '').toUpperCase();
  const title = (n.title || '').toUpperCase();
  return t.includes('DEPOSIT') || t.includes('PAYMENT_RECEIVED') || title.includes('DEPOSIT');
}

function isTransferNotification(n: AppNotification): boolean {
  const t = (n.type || '').toUpperCase();
  return t.includes('SPEND') || t.includes('PAYOUT') || t.includes('TRANSFER') || t.includes('WITHDRAWAL');
}

function isSecurityNotification(n: AppNotification): boolean {
  const t = (n.type || '').toUpperCase();
  return t.includes('KYC') || t.includes('SECURITY') || t.includes('PIN');
}

const filters: NotificationFilter[] = [
  { key: 'ALL', title: 'All', Icon: Inbox, predicate: () => true },
  { key: 'UNREAD', title: 'Unread', Icon: Mail, predicate: (n) => !n.read },
  { key: 'DEPOSITS', title: 'Deposits', Icon: ArrowDownCircle, predicate: isDepositNotification }
];

interface ParsedNotificationDetails {
  cleanTitle: string;
  amountText: string | null;
  tokenSymbol: 'USDC' | 'AUSD' | 'NGN' | null;
  tokenLogo: ImageSourcePropType | null;
  chain: 'solana' | 'monad' | null;
  networkLabel: string | null;
  reference: string | null;
  categoryLabel: string;
  statusLabel: string;
  isDeposit: boolean;
  isTransfer: boolean;
  isFinancial: boolean;
  accentColor: string;
  Icon: LucideIcon;
}

function parseDataPayload(raw: AppNotification['data']): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? raw : {};
}

function stripTrailingEmoji(text: string): string {
  return (text || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectChain(chain?: string, fallbackText?: string): 'solana' | 'monad' | null {
  const raw = `${chain || ''} ${fallbackText || ''}`.toLowerCase();
  if (raw.includes('monad') || raw.includes('ausd')) return 'monad';
  if (raw.includes('solana') || raw.includes('usdc')) return 'solana';
  return null;
}

function detectTokenSymbol(
  data: Record<string, any>,
  chain: 'solana' | 'monad' | null,
  body: string
): 'USDC' | 'AUSD' | 'NGN' | null {
  const explicit = typeof data.tokenSymbol === 'string' ? data.tokenSymbol.toUpperCase() : '';
  if (explicit === 'AUSD') return 'AUSD';
  if (explicit === 'USDC') return 'USDC';
  if (explicit === 'NGN') return 'NGN';
  if (chain === 'monad' || body.toUpperCase().includes('AUSD')) return 'AUSD';
  if (chain === 'solana' || body.toUpperCase().includes('USDC')) return 'USDC';
  if (body.includes('₦') || body.toUpperCase().includes('NGN')) return 'NGN';
  return null;
}

function extractAmountText(
  data: Record<string, any>,
  body: string,
  tokenSymbol: 'USDC' | 'AUSD' | 'NGN' | null,
  isDeposit: boolean,
  isTransfer: boolean
): string | null {
  if (typeof data.amountUSDC === 'number' && Number.isFinite(data.amountUSDC)) {
    const sign = isDeposit ? '+' : isTransfer ? '-' : '';
    return `${sign}${data.amountUSDC.toFixed(2)} ${tokenSymbol || 'USDC'}`;
  }
  if (typeof data.amountNGN === 'number' && Number.isFinite(data.amountNGN)) {
    const sign = isDeposit ? '+' : isTransfer ? '-' : '';
    return `${sign}₦${data.amountNGN.toLocaleString('en-NG')}`;
  }

  const cryptoMatch = body.match(/([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*(USDC|AUSD|USD|SOL)/i);
  if (cryptoMatch) {
    const rawNum = cryptoMatch[1];
    const hasSign = rawNum.startsWith('+') || rawNum.startsWith('-');
    const sign = hasSign ? '' : isDeposit ? '+' : isTransfer ? '-' : '';
    return `${sign}${rawNum} ${cryptoMatch[2].toUpperCase()}`;
  }

  const ngnMatch = body.match(/(₦\s?\d+(?:,\d{3})*(?:\.\d+)?|NGN\s?\d+(?:,\d{3})*(?:\.\d+)?)/i);
  if (ngnMatch) {
    const raw = ngnMatch[1].replace(/\s+/g, '');
    const sign = isDeposit ? '+' : isTransfer ? '-' : '';
    return `${sign}${raw}`;
  }

  return null;
}

function getNotificationDetails(item: AppNotification, palette: AppPalette): ParsedNotificationDetails {
  const data = parseDataPayload(item.data);
  const isDeposit = isDepositNotification(item);
  const isTransfer = isTransferNotification(item);
  const isSecurity = isSecurityNotification(item);
  const isFinancial = isDeposit || isTransfer;

  const cleanTitle = stripTrailingEmoji(item.title) || item.title;
  const chain = detectChain(data.chain, `${item.title} ${item.body}`);
  const tokenSymbol = isFinancial ? detectTokenSymbol(data, chain, item.body || '') : null;
  const tokenLogo =
    tokenSymbol === 'AUSD'
      ? TOKEN_LOGOS.ausd
      : tokenSymbol === 'USDC'
        ? TOKEN_LOGOS.usdc
        : tokenSymbol === 'NGN'
          ? TOKEN_LOGOS.ngn
          : null;
  const amountText = extractAmountText(data, item.body || '', tokenSymbol, isDeposit, isTransfer);
  const networkLabel =
    chain === 'monad'
      ? 'Monad Testnet'
      : chain === 'solana'
        ? 'Solana Devnet'
        : tokenSymbol === 'NGN'
          ? 'Bank Transfer'
          : null;
  const reference =
    typeof data.txHash === 'string' && data.txHash
      ? data.txHash
      : typeof data.reference === 'string' && data.reference
        ? data.reference
        : typeof data.signature === 'string' && data.signature
          ? data.signature
          : null;

  if (isDeposit) {
    return {
      cleanTitle,
      amountText,
      tokenSymbol,
      tokenLogo,
      chain,
      networkLabel,
      reference,
      categoryLabel: 'Deposit',
      statusLabel: 'CREDITED',
      isDeposit: true,
      isTransfer: false,
      isFinancial: true,
      accentColor: palette.success,
      Icon: ArrowDownCircle
    };
  }

  if (isTransfer) {
    return {
      cleanTitle,
      amountText,
      tokenSymbol,
      tokenLogo,
      chain,
      networkLabel,
      reference,
      categoryLabel: 'Transfer',
      statusLabel: 'CONFIRMED',
      isDeposit: false,
      isTransfer: true,
      isFinancial: true,
      accentColor: palette.primary,
      Icon: ArrowUpCircle
    };
  }

  if (isSecurity) {
    return {
      cleanTitle,
      amountText,
      tokenSymbol: null,
      tokenLogo: null,
      chain: null,
      networkLabel: null,
      reference,
      categoryLabel: 'Security',
      statusLabel: 'VERIFIED',
      isDeposit: false,
      isTransfer: false,
      isFinancial: false,
      accentColor: palette.warning,
      Icon: ShieldCheck
    };
  }

  return {
    cleanTitle,
    amountText,
    tokenSymbol: null,
    tokenLogo: null,
    chain: null,
    networkLabel: null,
    reference,
    categoryLabel: 'Alert',
    statusLabel: item.read ? 'READ' : 'NEW',
    isDeposit: false,
    isTransfer: false,
    isFinancial: false,
    accentColor: palette.textSecondary,
    Icon: Bell
  };
}

function truncateHash(hash: string): string {
  if (hash.length <= 16) return hash;
  return `${hash.slice(0, 8)}…${hash.slice(-6)}`;
}

function formatRelativeTime(dateStr: string) {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatFullTimestamp(dateStr: string) {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  return (
    date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }) +
    ' · ' +
    date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit'
    })
  );
}

export default function NotificationsFeedScreen() {
  const palette = useAppPalette();
  const isDark = palette.scheme === 'dark';
  const {
    notifications,
    unreadCount,
    isLoading: loading,
    refetch,
    markRead,
    markAllRead
  } = useNotifications();

  const [filter, setFilter] = useState<NotificationFilter['key']>('ALL');
  const [selected, setSelected] = useState<AppNotification | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);

  const labelColor = hexToRgba(palette.text, 0.45);
  const ink = readableInk(palette.primary);

  const onRefresh = async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  };

  const handleOpenNotification = async (item: AppNotification) => {
    haptics.tap();
    setCopiedRef(false);
    setSelected(item);
    if (!item.read) {
      await markRead(item.id);
    }
  };

  const handleMarkAllRead = async () => {
    haptics.tap();
    setMarkingAll(true);
    try {
      await markAllRead();
    } finally {
      setMarkingAll(false);
    }
  };

  const handleCopyReference = async (ref: string) => {
    haptics.tap();
    await Clipboard.setStringAsync(ref);
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 1800);
  };

  const handleOpenReceipt = () => {
    if (!selected || !selectedDetails) return;
    haptics.tap();
    setSelected(null);

    if (selectedDetails.reference || selectedDetails.amountText) {
      router.push({
        pathname: '/transaction-details',
        params: {
          id: selected.id,
          ref: selectedDetails.reference || selected.id,
          txHash: selectedDetails.reference || '',
          title: selectedDetails.cleanTitle,
          subtitle: selectedDetails.networkLabel || selected.body,
          amount: selectedDetails.amountText || '$0.00',
          status: 'CONFIRMED',
          date: formatFullTimestamp(selected.createdAt),
          isDeposit: String(selectedDetails.isDeposit),
          direction: selectedDetails.isDeposit ? 'deposit' : 'send',
          chain: selectedDetails.chain || '',
          tokenSymbol: selectedDetails.tokenSymbol || 'USDC'
        }
      });
      return;
    }

    router.push('/(tabs)/history');
  };

  const activeFilter = filters.find((f) => f.key === filter) || filters[0];

  const filteredList = useMemo(() => {
    return notifications.filter(activeFilter.predicate);
  }, [notifications, activeFilter]);

  const selectedDetails = useMemo(() => {
    return selected ? getNotificationDetails(selected, palette) : null;
  }, [selected, palette]);

  const reviewRows = useMemo(() => {
    if (!selected || !selectedDetails) return [];
    const rows: Array<{ label: string; value: React.ReactNode }> = [
      { label: 'Type', value: selectedDetails.cleanTitle }
    ];

    if (selectedDetails.networkLabel) {
      rows.push({
        label: 'Network',
        value: (
          <View style={styles.networkRowValue}>
            {selectedDetails.chain && <ChainLogo chain={selectedDetails.chain} size={15} />}
            <Text style={[Typography.bodyBold, { color: palette.text }]} numberOfLines={1}>
              {selectedDetails.networkLabel}
            </Text>
          </View>
        )
      });
    }

    if (selectedDetails.tokenSymbol) {
      rows.push({ label: 'Asset', value: selectedDetails.tokenSymbol });
    }

    if (selectedDetails.reference) {
      rows.push({
        label: 'Reference',
        value: (
          <Pressable
            onPress={() => void handleCopyReference(selectedDetails.reference!)}
            accessibilityRole="button"
            accessibilityLabel="Copy reference"
            style={({ pressed }) => [
              styles.copyRefBtn,
              { backgroundColor: hexToRgba(palette.text, isDark ? 0.08 : 0.05) },
              pressed && { opacity: 0.7 }
            ]}
          >
            <Text style={[Typography.currencySub, { color: palette.text, fontSize: 12 }]}>
              {truncateHash(selectedDetails.reference)}
            </Text>
            {copiedRef ? (
              <Check size={13} color={palette.success} />
            ) : (
              <Copy size={13} color={palette.textSecondary} />
            )}
          </Pressable>
        )
      });
    }

    rows.push({
      label: 'Received',
      value: formatFullTimestamp(selected.createdAt)
    });

    return rows;
  }, [selected, selectedDetails, palette, isDark, copiedRef]);

  const sectionLabel = `${activeFilter.title} · ${filteredList.length}`;

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.bg }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            haptics.tap();
            safeGoBack(router);
          }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={12}
          style={({ pressed }) => [
            styles.backButton,
            { backgroundColor: palette.card, borderColor: palette.border },
            pressed && { opacity: 0.6 }
          ]}
        >
          <ArrowLeft size={20} color={palette.text} />
        </Pressable>
        <Text style={[Typography.title1, { color: palette.text }]}>Notifications</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={palette.text}
            colors={[palette.primary]}
          />
        }
      >
        <EnterSection index={0}>
          <View style={styles.filterRow}>
            {filters.map((f) => {
              const active = f.key === filter;
              const FilterIcon = f.Icon;
              const showCount = f.key === 'UNREAD' && unreadCount > 0;
              return (
                <Pressable
                  key={f.key}
                  onPress={() => {
                    haptics.tap();
                    setFilter(f.key);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={f.title}
                  style={({ pressed }) => [
                    styles.filterChip,
                    {
                      backgroundColor: active ? palette.primary : palette.card,
                      borderColor: active ? palette.primary : palette.border
                    },
                    pressed && { opacity: 0.85 }
                  ]}
                >
                  <FilterIcon
                    size={15}
                    strokeWidth={2}
                    color={active ? ink : palette.textSecondary}
                  />
                  <Text
                    style={[
                      Typography.title3,

                      { color: active ? ink : palette.text, fontSize: 12 }
                    ]}
                  >
                    {f.title}
                  </Text>
                  {showCount && (
                    <Text
                      style={[
                        Typography.currencySub,
                        {
                          fontSize: 11,
                          color: active ? ink : palette.primary
                        }
                      ]}
                    >
                      ({unreadCount})
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        </EnterSection>

        <EnterSection index={1}>
          <View style={styles.sectionRow}>
            <Text style={[styles.sectionLabel, { color: labelColor }]}>{sectionLabel}</Text>
            <Pressable
              onPress={handleMarkAllRead}
              disabled={markingAll || unreadCount === 0}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.markAllBtn,
                (markingAll || unreadCount === 0) && { opacity: 0.4 },
                pressed && !markingAll && unreadCount > 0 && { opacity: 0.6 }
              ]}
            >
              {markingAll ? (
                <ActivityIndicator size="small" color={palette.primary} />
              ) : (
                <>
                  <CheckCheck size={14} color={palette.primary} />
                  <Text style={[Typography.title3, { color: palette.primary, fontSize: 12 }]}>Mark all read</Text>
                </>
              )}
            </Pressable>
          </View>
        </EnterSection>

        <EnterSection index={2}>
          {loading ? (
            <View style={[styles.stateCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <ActivityIndicator size="large" color={palette.primary} />
              <Text style={[Typography.bodyBold, { color: palette.text, marginTop: 12 }]}>
                Loading notifications
              </Text>
              <Text style={[Typography.subhead, { color: palette.textSecondary }]}>
                Fetching your latest wallet activity...
              </Text>
            </View>
          ) : filteredList.length > 0 ? (
            <View style={styles.cardsStack}>
              {filteredList.map((item) => {
                const details = getNotificationDetails(item, palette);
                const ItemIcon = details.Icon;
                const statusBg = hexToRgba(details.accentColor, isDark ? 0.16 : 0.12);

                return (
                  <Pressable
                    key={item.id}
                    onPress={() => handleOpenNotification(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`${details.cleanTitle}. ${item.body}`}
                    style={({ pressed }) => [
                      styles.notifCard,
                      {
                        backgroundColor: palette.card,
                        borderColor: !item.read
                          ? hexToRgba(details.accentColor, 0.4)
                          : palette.border
                      },
                      pressed && { opacity: 0.78 }
                    ]}
                  >
                    <CardBackgroundPattern
                      glowColor={hexToRgba(details.accentColor, isDark ? 0.1 : 0.07)}
                      isDarkOverride={isDark}
                    />

                    <View style={styles.cardTopRow}>
                      <View style={styles.leftGroup}>
                        <View style={styles.iconWrapper}>
                          {details.tokenLogo ? (
                            <View
                              style={[
                                styles.brandContainer,
                                {
                                  backgroundColor: palette.card,
                                  borderColor: palette.border,
                                  borderWidth: 1
                                }
                              ]}
                            >
                              <Image
                                source={details.tokenLogo}
                                style={styles.logoImage}
                                resizeMode="contain"
                              />
                            </View>
                          ) : (
                            <View
                              style={[
                                styles.brandContainer,
                                { backgroundColor: statusBg }
                              ]}
                            >
                              <ItemIcon size={20} color={details.accentColor} strokeWidth={2} />
                            </View>
                          )}

                          {details.chain ? (
                            <View
                              style={[
                                styles.chainBadgeOverlay,
                                { backgroundColor: palette.bg, borderColor: palette.card }
                              ]}
                            >
                              <ChainLogo chain={details.chain} size={14} />
                            </View>
                          ) : details.isFinancial ? (
                            <View
                              style={[
                                styles.directionOverlay,
                                {
                                  backgroundColor: details.isDeposit ? palette.success : palette.primary,
                                  borderColor: palette.card
                                }
                              ]}
                            >
                              {details.isDeposit ? (
                                <ArrowDown size={9} color={readableInk(palette.success)} />
                              ) : (
                                <ArrowUp size={9} color={readableInk(palette.primary)} />
                              )}
                            </View>
                          ) : null}
                        </View>

                        <View style={styles.titleStack}>
                          <View style={styles.titleRow}>
                            <Text
                              style={[Typography.bodyBold, { color: palette.text, fontSize: 14, flexShrink: 1 }]}
                              numberOfLines={1}
                            >
                              {details.cleanTitle}
                            </Text>
                            {!item.read && (
                              <View
                                style={[
                                  styles.unreadDot,
                                  { backgroundColor: details.accentColor }
                                ]}
                              />
                            )}
                          </View>

                          {details.amountText ? (
                            <Text
                              style={[
                                Typography.currencySub,
                                {
                                  color: details.isDeposit ? palette.success : palette.text,
                                  fontSize: 14
                                }
                              ]}
                              numberOfLines={1}
                            >
                              {details.amountText}
                            </Text>
                          ) : (
                            <Text
                              style={[Typography.title3, { color: palette.textSecondary }]}
                              numberOfLines={1}
                            >
                              {item.body}
                            </Text>
                          )}
                        </View>
                      </View>

                      <View
                        style={[
                          styles.statusBadge,
                          {
                            backgroundColor: statusBg,
                            borderColor: hexToRgba(details.accentColor, 0.35)
                          }
                        ]}
                      >
                        <Text
                          style={[
                            Typography.title3,
                            { color: details.accentColor, fontSize: 10, letterSpacing: 0.5 }
                          ]}
                        >
                          {details.statusLabel}
                        </Text>
                        {details.isDeposit && <BadgeCheck size={12} color={details.accentColor} />}
                      </View>
                    </View>

                    {details.amountText && (
                      <Text
                        style={[
                          Typography.title3,
                          styles.cardMessage,
                          { color: palette.textSecondary }
                        ]}
                        numberOfLines={2}
                      >
                        {item.body}
                      </Text>
                    )}

                    <View style={[styles.cardFooter, { borderTopColor: hexToRgba(palette.text, 0.08) }]}>
                      <View style={styles.dateGroup}>
                        <Clock size={11} color={palette.textSecondary} />
                        <Text style={[Typography.currencySub, { color: palette.textSecondary, fontSize: 11 }]}>
                          {formatRelativeTime(item.createdAt)}
                        </Text>
                      </View>
                      {details.networkLabel && (
                        <Text style={[Typography.currencySub, { color: palette.textSecondary, fontSize: 11 }]}>
                          {details.networkLabel}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <View style={styles.emptyWrap}>
              <View
                style={[
                  styles.emptyCard,
                  { backgroundColor: palette.card, borderColor: palette.border }
                ]}
              >
                <NotificationEmptyVisual />

                <Text style={[Typography.title3, styles.emptyTitle, { color: palette.text }]}>
                  No notifications
                </Text>
                <Text
                  style={[Typography.subhead, styles.emptyBody, { color: hexToRgba(palette.text, 0.55) }]}
                >
                  {notifications.length > 0
                    ? 'Nothing here right now — the rest of your activity is under All.'
                    : 'Incoming deposits, transfers, and system alerts will appear here.'}
                </Text>

                <View style={styles.emptyActions}>
                  {notifications.length > 0 && (
                    <Pressable
                      onPress={() => {
                        haptics.tap();
                        setFilter('ALL');
                      }}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.primaryBtn,
                        { backgroundColor: palette.text, borderColor: palette.border },
                        pressed && { opacity: 0.85 }
                      ]}
                    >
                      <Text style={[Typography.bodyBold, { color: palette.bg }]}>
                        Show all
                      </Text>
                    </Pressable>
                  )}

                  <Pressable
                    onPress={() => {
                      haptics.tap();
                      void onRefresh();
                    }}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      notifications.length > 0 ? styles.secondaryBtn : styles.primaryBtn,
                      notifications.length > 0
                        ? { backgroundColor: palette.card, borderColor: palette.border }
                        : { backgroundColor: palette.text, borderColor: palette.border },
                      pressed && { opacity: 0.7 }
                    ]}
                  >
                    <Text
                      style={[
                        Typography.bodyBold,
                        { color: notifications.length > 0 ? palette.text : palette.bg }
                      ]}
                    >
                      Refresh
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>
          )}
        </EnterSection>
      </ScrollView>

      <GorhomBottomSheet
        visible={Boolean(selected)}
        onClose={() => setSelected(null)}
        scrollable
      >
        {selected && selectedDetails && (
          <View style={styles.reviewSheet}>
            <View style={styles.sheetHeader}>
              <Text style={[Typography.title3, { color: palette.text, flex: 1 }]} numberOfLines={1}>
                {selectedDetails.cleanTitle}
              </Text>
              <Pressable
                onPress={() => {
                  haptics.tap();
                  setSelected(null);
                }}
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={12}
                style={({ pressed }) => [
                  styles.closeBtn,
                  { backgroundColor: palette.card, borderColor: palette.border },
                  pressed && { opacity: 0.6 }
                ]}
              >
                <X size={18} color={palette.text} />
              </Pressable>
            </View>

            {/* Hero Card — matches TransactionDetails heroCard */}
            <View
              style={[
                styles.heroCard,
                { backgroundColor: palette.card, borderColor: palette.border }
              ]}
            >
              <CardBackgroundPattern
                glowColor={hexToRgba(selectedDetails.accentColor, isDark ? 0.12 : 0.08)}
                isDarkOverride={isDark}
              />

              <View style={styles.heroAvatarWrapper}>
                {selectedDetails.tokenLogo ? (
                  <>
                    <View
                      style={[
                        styles.heroTokenCircle,
                        {
                          backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
                          borderColor: palette.border
                        }
                      ]}
                    >
                      <Image
                        source={selectedDetails.tokenLogo}
                        style={styles.heroTokenImg}
                        resizeMode="contain"
                      />
                    </View>
                    {selectedDetails.chain && (
                      <View
                        style={[
                          styles.heroChainBadge,
                          { backgroundColor: palette.card, borderColor: palette.card }
                        ]}
                      >
                        <ChainLogo chain={selectedDetails.chain} size={18} />
                      </View>
                    )}
                  </>
                ) : (
                  <View
                    style={[
                      styles.heroTokenCircle,
                      {
                        backgroundColor: hexToRgba(selectedDetails.accentColor, isDark ? 0.16 : 0.12),
                        borderColor: hexToRgba(selectedDetails.accentColor, 0.3)
                      }
                    ]}
                  >
                    <selectedDetails.Icon size={26} color={selectedDetails.accentColor} strokeWidth={2} />
                  </View>
                )}
              </View>

              {selectedDetails.amountText && (
                <Text
                  style={[
                    Typography.currencyDisplay,
                    styles.heroAmount,
                    { color: selectedDetails.isDeposit ? palette.success : palette.text }
                  ]}
                >
                  {selectedDetails.amountText}
                </Text>
              )}

              <View
                style={[
                  styles.heroStatusBadge,
                  {
                    backgroundColor: hexToRgba(selectedDetails.accentColor, isDark ? 0.16 : 0.12),
                    borderColor: hexToRgba(selectedDetails.accentColor, 0.35)
                  }
                ]}
              >
                {selectedDetails.isFinancial && (
                  <BadgeCheck size={14} color={selectedDetails.accentColor} />
                )}
                <Text
                  style={[
                    Typography.currencySub,
                    { color: selectedDetails.accentColor, fontSize: 11, letterSpacing: 0.6 }
                  ]}
                >
                  {selectedDetails.statusLabel}
                </Text>
              </View>

              <Text
                style={[
                  Typography.title3,
                  styles.heroBody,
                  { color: palette.textSecondary }
                ]}
              >
                {selected.body}
              </Text>
            </View>

            {/* Review Summary Card — reuses Kudi's SummaryCard */}
            <SummaryCard rows={reviewRows} />

            <View style={styles.reviewActions}>
              {selectedDetails.isFinancial && (
                <Pressable
                  onPress={handleOpenReceipt}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.reviewSecondaryBtn,
                    { backgroundColor: palette.card, borderColor: palette.border },
                    pressed && { opacity: 0.75 }
                  ]}
                >
                  <Text style={[Typography.bodyBold, { color: palette.text }]}>
                    View Details
                  </Text>
                </Pressable>
              )}

              <Pressable
                onPress={() => {
                  haptics.tap();
                  setSelected(null);
                }}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.reviewPrimaryBtn,
                  { backgroundColor: palette.primary },
                  pressed && { opacity: 0.85 }
                ]}
              >
                <Text style={[Typography.bodyBold, { color: ink }]}>Done</Text>
              </Pressable>
            </View>
          </View>
        )}
      </GorhomBottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.md,
    paddingTop: 4,
    paddingBottom: 32,
    gap: 14
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 12,
    borderWidth: 1
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4
  },
  sectionLabel: {
    fontFamily: Typography.title3.fontFamily,
    fontSize: 11,
    letterSpacing: 1.6,
    textTransform: 'uppercase'
  },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 12
  },
  cardsStack: {
    gap: 12
  },
  notifCard: {
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 16,
    overflow: 'hidden',
    gap: 10
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1
  },
  iconWrapper: {
    position: 'relative',
    width: 40,
    height: 40
  },
  brandContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden'
  },
  logoImage: {
    width: 24,
    height: 24
  },
  chainBadgeOverlay: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center'
  },
  directionOverlay: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center'
  },
  titleStack: {
    flex: 1,
    gap: 2
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1
  },
  cardMessage: {
    lineHeight: 18
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth
  },
  dateGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5
  },
  stateCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center'
  },
  emptyCard: {
    flex: 1,
    minHeight: 300,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 26,
    paddingBottom: 22,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyTitle: {
    marginTop: 20,
    textAlign: 'center'
  },
  emptyBody: {
    marginTop: 6,
    maxWidth: 260,
    textAlign: 'center'
  },
  emptyActions: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
    marginTop: 22,
    width: '100%'
  },
  primaryBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 14,
    borderWidth: 1
  },
  secondaryBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 14,
    borderWidth: 1
  },
  reviewSheet: {
    gap: 14
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  heroCard: {
    borderRadius: 20,
    borderWidth: 1,
    paddingVertical: 20,
    paddingHorizontal: 18,
    alignItems: 'center',
    gap: 10,
    overflow: 'hidden'
  },
  heroAvatarWrapper: {
    position: 'relative',
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center'
  },
  heroTokenCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden'
  },
  heroTokenImg: {
    width: 34,
    height: 34
  },
  heroChainBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  heroAmount: {
    fontSize: 28,
    lineHeight: 34,
    textAlign: 'center'
  },
  heroStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1
  },
  heroBody: {
    textAlign: 'center',
    marginTop: 2,
    lineHeight: 19
  },
  networkRowValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  copyRefBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8
  },
  reviewActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2
  },
  reviewSecondaryBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  reviewPrimaryBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center'
  }
});
