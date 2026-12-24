import React, { useState, useRef, useEffect } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Linking,
  Pressable,
  ScrollView,
  Share,
} from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import {
  Copy,
  CheckCircle2,
  ExternalLink,
  ArrowLeft,
  ArrowLeftRight,
  BadgeCheck,
  BadgeAlert,
  BadgeX,
  LifeBuoy,
  Share2,
} from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useAppPalette, hexToRgba } from '../src/lib/theme';
import { Typography } from '../src/constants/typography';
import { ChainLogo } from '../src/components/ui/ChainLogo';
import { CurrencyLogo } from '../src/components/ui/CurrencyLogo';
import { useChainsStore, findChain } from '../src/store/chains.store';
import { sdk } from '../src/lib/sdk';
import { BankLogo } from '../src/components/wallet/BankPickerModal';
import { NIGERIAN_BANKS } from '../src/constants/banks';
import { CardBackgroundPattern } from '../src/components/ui/CardBackgroundPattern';
import { useGlobalAlert } from '../src/components/ui/AppModal';
import { TransactionTrack } from '../src/components/ui/TransactionTrack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { haptics } from '../src/lib/haptics';
import { EnterSection } from '../src/lib/animations';
import { truncateHash } from '../src/utils/AddressUtils';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable as any);
const TITLE3_FONT = Typography.title3.fontFamily;

type TransactionDetailsParams = {
  title?: string;
  subtitle?: string;
  amount?: string;
  secondaryAmount?: string;
  status?: string;
  date?: string;
  isDeposit?: string;
  chain?: string;
  tokenSymbol?: string;
  ref?: string;
  id?: string;
  txHash?: string;
  direction?: string;
  provider?: string;
  bankName?: string;
  bankCode?: string;
  fromAsset?: string;
  toAsset?: string;
  fromAmount?: string;
  toAmount?: string;
  rate?: string;
};

export default function TransactionDetailsScreen() {
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const isDark = palette.scheme === 'dark';
  const { showAlert } = useGlobalAlert();
  const params = useLocalSearchParams<TransactionDetailsParams>();
  const chains = useChainsStore((s) => s.chains);

  const [copied, setCopied] = useState(false);
  const [sharingReceipt, setSharingReceipt] = useState(false);
  const copyResetTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reducedMotion = useReducedMotion();
  const explorerScale = useSharedValue(1);

  const explorerBtnStyle = useAnimatedStyle(() => ({
    transform: [{ scale: explorerScale.value }],
  }));

  useEffect(() => {
    return () => {
      if (copyResetTimeout.current) clearTimeout(copyResetTimeout.current);
    };
  }, []);

  if (Object.keys(params).length === 0) {
    return (
      <View style={[styles.container, { backgroundColor: palette.bg, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <Pressable
            onPress={() => {
              haptics.tap();
              router.back();
            }}
            hitSlop={12}
            style={({ pressed }) => [
              styles.closeBtn,
              { backgroundColor: palette.card, borderColor: palette.border },
              pressed && { opacity: 0.6 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowLeft size={20} color={palette.text} />
          </Pressable>
          <Text style={[Typography.title3, { color: palette.text }]}>Transaction Details</Text>
          <View style={{ width: 40 }} />
        </View>

        <View style={styles.notFoundContainer}>
          <View style={[styles.notFoundIconCircle, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <BadgeAlert size={28} color={palette.textSecondary} />
          </View>
          <Text style={[Typography.title3, { color: palette.text, marginTop: 16 }]}>
            Transaction not found
          </Text>
          <Text style={[styles.t3, { fontSize: 12, color: palette.textSecondary, marginTop: 6, textAlign: 'center', lineHeight: 18 }]}>
            We couldn't load details for this transaction. Go back and try opening it again.
          </Text>
        </View>
      </View>
    );
  }

  // Parse passed params
  const title = params.title || 'Transaction Details';
  const subtitle = params.subtitle || '';
  const amount = params.amount || '$0.00';
  const secondaryAmount = params.secondaryAmount || '';
  const rawStatus = params.status || 'CONFIRMED';
  const isSuccess = ['SUCCESS', 'COMPLETED', 'CONFIRMED', 'DONE'].includes(rawStatus.toUpperCase());
  const isPending = ['PENDING', 'PROCESSING', 'BROADCAST'].includes(rawStatus.toUpperCase());
  const status = isSuccess ? 'CONFIRMED' : rawStatus.toUpperCase();

  const date = params.date || 'Recently';
  const isDeposit = params.isDeposit === 'true' || amount.startsWith('+');
  const chain = params.chain || '';
  const tokenSymbol = (params.tokenSymbol || (amount.includes('AUSD') ? 'AUSD' : 'USDC')).toUpperCase();
  const direction =
    (params.direction as 'deposit' | 'send' | 'payout' | 'convert') ||
    (String(params.ref || '').startsWith('CONV') ? 'convert' : isDeposit ? 'deposit' : 'send');
  const isConvert = direction === 'convert';
  const isPayout = direction === 'payout';
  const bankName = params.bankName || '';
  const bankCode = params.bankCode || '';
  const fromAsset = (params.fromAsset || 'USDC').toUpperCase();
  const toAsset = (params.toAsset || tokenSymbol || 'USD').toUpperCase();

  const bankMatch = NIGERIAN_BANKS.find((bank) => bank.code === bankCode);
  const bankSlug = bankMatch?.slug || undefined;
  const txHash =
    !isConvert && !isPayout
      ? params.txHash || (params.ref && (params.ref.startsWith('0x') || params.ref.length > 25) ? params.ref : '')
      : '';
  const ref = params.txHash || params.ref || params.id || 'REF_UNKNOWN';

  const chainLookupKey =
    chain ||
    (tokenSymbol === 'AUSD'
      ? 'monad'
      : subtitle.toLowerCase().includes('stellar')
        ? 'stellar'
        : subtitle.toLowerCase().includes('solana')
          ? 'solana'
          : '');
  const chainCfg = !isConvert && !isPayout ? findChain(chains, chainLookupKey) : undefined;
  const resolvedChainId = chainCfg?.id || '';
  const hasChainBadge = !isConvert && !isPayout && Boolean(chainCfg);

  const explorerUrl: string | null =
    txHash && !isConvert && !isPayout && chainCfg?.explorerTxUrlTemplate
      ? chainCfg.explorerTxUrlTemplate.replace('{txHash}', txHash)
      : null;

  const explorerLabel = chainCfg
    ? `View on ${chainCfg.explorerName || `${chainCfg.shortName} Explorer`}`
    : 'View on Explorer';

  const networkDisplayName = isConvert
    ? 'Instant FX Conversion'
    : chainCfg
      ? chainCfg.name
      : isPayout
        ? bankName || `${tokenSymbol} Bank Rail`
        : 'Bank Transfer';

  const handleShareReceipt = async () => {
    if (sharingReceipt) return;
    haptics.tap();
    setSharingReceipt(true);

    const buildFallbackText = () => {
      const lines = [
        'Kudi Transaction Receipt',
        '------------------------',
        `Type: ${isConvert ? 'Currency Conversion' : title}`,
        `Amount: ${amount}`,
        ...(secondaryAmount ? [`Details: ${secondaryAmount}`] : []),
        `Status: ${status}`,
        `${isPayout ? 'Rail' : 'Network'}: ${networkDisplayName}`,
        ...(isConvert
          ? [`Pair: ${fromAsset} → ${toAsset}`]
          : [`Asset: ${tokenSymbol}`]),
        `Date: ${date}`,
        `Reference: ${ref}`,
        ...(explorerUrl ? [`Explorer: ${explorerUrl}`] : []),
      ];
      return lines.join('\n');
    };

    try {
      let receiptText = buildFallbackText();
      if (ref && ref !== 'REF_UNKNOWN') {
        try {
          const html = await sdk.getReceiptHTML(ref);
          if (typeof html === 'string' && html.trim().startsWith('<')) {
            const stripped = html
              .replace(/<style[\s\S]*?<\/style>/gi, '')
              .replace(/<script[\s\S]*?<\/script>/gi, '')
              .replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6])[^>]*>/gi, '\n')
              .replace(/<[^>]+>/g, ' ')
              .replace(/&nbsp;/g, ' ')
              .replace(/&amp;/g, '&')
              .replace(/&#8358;/g, '₦')
              .replace(/[ \t]+\n/g, '\n')
              .replace(/\n{3,}/g, '\n\n')
              .replace(/[ \t]{2,}/g, ' ')
              .trim();
            if (stripped.length > 20) {
              receiptText = stripped;
            }
          }
        } catch {
          // Fall back cleanly to structured plain-text receipt
        }
      }
      await Share.share({
        title: `Kudi Receipt — ${ref}`,
        message: receiptText,
      });
    } catch {
      // User dismissed share sheet or share unavailable
    } finally {
      setSharingReceipt(false);
    }
  };

  const handleCopyRef = async () => {
    await Clipboard.setStringAsync(ref);
    haptics.impact('light');
    setCopied(true);
    copyResetTimeout.current = setTimeout(() => setCopied(false), 2200);
  };

  const handleOpenExplorer = () => {
    if (!explorerUrl) return;
    haptics.tap();
    Linking.openURL(explorerUrl).catch(() => {
      showAlert({
        title: 'Unable to open link',
        description: 'Please check your connection and try again.',
        type: 'error',
      });
    });
  };

  const statusBg = isSuccess
    ? hexToRgba(palette.success, 0.14)
    : isPending
      ? hexToRgba(palette.warning, 0.14)
      : hexToRgba(palette.error, 0.14);

  const statusColor = isSuccess ? palette.success : isPending ? palette.warning : palette.error;

  return (
    <View style={[styles.container, { backgroundColor: palette.bg, paddingTop: insets.top }]}>
      {/* Top Header Bar */}
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            haptics.tap();
            router.back();
          }}
          hitSlop={12}
          style={({ pressed }) => [
            styles.closeBtn,
            { backgroundColor: palette.card, borderColor: palette.border },
            pressed && { opacity: 0.6 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={20} color={palette.text} />
        </Pressable>
        <Text style={[Typography.title3, { color: palette.text }]}>
          {isConvert ? 'Conversion Receipt' : 'Transaction Details'}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom + 24, 32) }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Main Hero Card */}
        <EnterSection index={0}>
          <View style={[styles.heroCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <CardBackgroundPattern
              glowColor={hexToRgba(statusColor, isDark ? 0.12 : 0.08)}
              isDarkOverride={isDark}
            />

            {/* Currency / Bank / Convert Avatar */}
            <View style={styles.avatarWrapper}>
              {isConvert ? (
                <View style={styles.convertAvatarRow}>
                  <CurrencyLogo currency={fromAsset} size={44} />
                  <View style={[styles.convertArrowPill, { backgroundColor: palette.bg, borderColor: palette.border }]}>
                    <ArrowLeftRight size={14} color={palette.text} />
                  </View>
                  <CurrencyLogo currency={toAsset} size={44} />
                </View>
              ) : isPayout && tokenSymbol === 'NGN' && bankCode ? (
                <BankLogo name={bankName || 'Bank'} bankCode={bankCode} slug={bankSlug} size={52} />
              ) : (
                <>
                  <CurrencyLogo currency={tokenSymbol} size={56} />
                  {hasChainBadge && (
                    <View style={[styles.chainBadgeCircle, { backgroundColor: palette.card, borderColor: palette.card }]}>
                      <ChainLogo
                        chain={resolvedChainId}
                        logoUrl={chainCfg?.logoUrl}
                        color={chainCfg?.color}
                        shortName={chainCfg?.shortName}
                        size={20}
                      />
                    </View>
                  )}
                </>
              )}
            </View>

            {/* Amount Display */}
            <Text
              style={[
                Typography.currencyDisplay,
                styles.heroAmount,
                { color: isDeposit || isConvert ? palette.success : palette.text },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {amount}
            </Text>

            {!!secondaryAmount && (
              <Text style={[styles.t3, { color: palette.textSecondary, fontSize: 12 }]}>
                {secondaryAmount}
              </Text>
            )}

            {/* Status Badge */}
            <View style={[styles.statusBadge, { backgroundColor: statusBg, borderColor: hexToRgba(statusColor, 0.35) }]}>
              {isSuccess && <BadgeCheck size={14} color={statusColor} />}
              {isPending && <BadgeAlert size={14} color={statusColor} />}
              {!isSuccess && !isPending && <BadgeX size={14} color={statusColor} />}
              <Text style={[styles.t3, { color: statusColor, fontSize: 11, letterSpacing: 0.6 }]}>
                {status}
              </Text>
            </View>
          </View>
        </EnterSection>

        {/* Status Tracker (Outgoing Send / Payout only) */}
        {!isDeposit && !isConvert && (
          <EnterSection index={1}>
            <View style={[styles.trackerCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <CardBackgroundPattern
                glowColor={hexToRgba(statusColor, isDark ? 0.1 : 0.07)}
                isDarkOverride={isDark}
              />
              <TransactionTrack
                type={isSuccess ? 'success' : isPending ? 'pending' : 'failed'}
                title="Status"
                labels={
                  isSuccess
                    ? ['Requested', 'Processing', 'Completed']
                    : isPending
                      ? ['Requested', 'Processing', 'Pending']
                      : ['Requested', 'Processing', 'Failed']
                }
                sublabels={
                  isSuccess
                    ? ['Submitted', 'Network', 'Finalized']
                    : isPending
                      ? ['Submitted', 'Network', 'Awaiting']
                      : ['Submitted', 'Network', 'Rejected']
                }
              />
            </View>
          </EnterSection>
        )}

        {/* Info Rows Card */}
        <EnterSection index={2}>
          <View style={[styles.detailsContainer, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <CardBackgroundPattern
              glowColor={hexToRgba(statusColor, isDark ? 0.07 : 0.04)}
              isDarkOverride={isDark}
            />

            <View style={styles.infoRow}>
              <Text style={[styles.t3, { color: palette.textSecondary, fontSize: 13 }]}>Type</Text>
              <Text style={[styles.t3, { color: palette.text, fontSize: 13, maxWidth: '65%', textAlign: 'right' }]} numberOfLines={1}>
                {isConvert ? 'Currency Conversion' : title}
              </Text>
            </View>

            <View style={[styles.divider, { backgroundColor: palette.border }]} />

            {isConvert ? (
              <>
                <View style={styles.infoRow}>
                  <Text style={[styles.t3, { color: palette.textSecondary, fontSize: 13 }]}>Pair</Text>
                  <Text style={[styles.t3, { color: palette.text, fontSize: 13 }]}>
                    {fromAsset} → {toAsset}
                  </Text>
                </View>

                {!!params.rate && (
                  <>
                    <View style={[styles.divider, { backgroundColor: palette.border }]} />
                    <View style={styles.infoRow}>
                      <Text style={[styles.t3, { color: palette.textSecondary, fontSize: 13 }]}>Rate</Text>
                      <Text style={[styles.t3, { color: palette.text, fontSize: 13 }]}>
                        1 {fromAsset} = {Number(params.rate).toFixed(4)} {toAsset}
                      </Text>
                    </View>
                  </>
                )}
              </>
            ) : (
              <>
                <View style={styles.infoRow}>
                  <Text style={[styles.t3, { color: palette.textSecondary, fontSize: 13 }]}>
                    {isPayout ? 'Rail' : 'Network'}
                  </Text>
                  <View style={styles.rowRightGroup}>
                    {hasChainBadge && (
                      <ChainLogo
                        chain={resolvedChainId}
                        logoUrl={chainCfg?.logoUrl}
                        color={chainCfg?.color}
                        shortName={chainCfg?.shortName}
                        size={16}
                      />
                    )}
                    <Text style={[styles.t3, { color: palette.text, fontSize: 13 }]} numberOfLines={1}>
                      {networkDisplayName}
                    </Text>
                  </View>
                </View>

                <View style={[styles.divider, { backgroundColor: palette.border }]} />

                <View style={styles.infoRow}>
                  <Text style={[styles.t3, { color: palette.textSecondary, fontSize: 13 }]}>Asset</Text>
                  <View style={styles.rowRightGroup}>
                    <CurrencyLogo currency={tokenSymbol} size={16} />
                    <Text style={[styles.t3, { color: palette.text, fontSize: 13 }]}>{tokenSymbol}</Text>
                  </View>
                </View>
              </>
            )}

            <View style={[styles.divider, { backgroundColor: palette.border }]} />

            <View style={styles.infoRow}>
              <Text style={[styles.t3, { color: palette.textSecondary, fontSize: 13 }]}>Date & Time</Text>
              <Text style={[styles.t3, { color: palette.text, fontSize: 13 }]} numberOfLines={1}>
                {date}
              </Text>
            </View>

            <View style={[styles.divider, { backgroundColor: palette.border }]} />

            {/* Reference Row */}
            <View style={styles.infoRow}>
              <Text style={[styles.t3, { color: palette.textSecondary, fontSize: 13 }]}>Reference</Text>
              <TouchableOpacity
                onPress={handleCopyRef}
                activeOpacity={0.7}
                style={styles.copyBtn}
                accessibilityRole="button"
                accessibilityLabel={copied ? 'Reference copied' : 'Copy reference'}
              >
                <Text style={[styles.t3, { color: copied ? palette.success : palette.text, fontSize: 12 }]} numberOfLines={1}>
                  {copied ? 'Copied' : truncateHash(ref)}
                </Text>
                {copied ? (
                  <CheckCircle2 size={14} color={palette.success} />
                ) : (
                  <Copy size={14} color={palette.textSecondary} />
                )}
              </TouchableOpacity>
            </View>
          </View>
        </EnterSection>

        {/* Actions: Share Receipt + Optional Block Explorer CTA + Compact Need Help Pill */}
        <EnterSection index={3}>
          <View style={styles.actionsBlock}>
            <TouchableOpacity
              onPress={() => void handleShareReceipt()}
              disabled={sharingReceipt}
              activeOpacity={0.8}
              style={[
                styles.shareReceiptBtn,
                {
                  backgroundColor: explorerUrl ? palette.card : palette.text,
                  borderColor: explorerUrl ? palette.border : palette.text,
                },
                sharingReceipt && { opacity: 0.7 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Share transaction receipt"
            >
              {sharingReceipt ? (
                <ActivityIndicator size="small" color={explorerUrl ? palette.text : palette.bg} />
              ) : (
                <>
                  <Share2 size={16} color={explorerUrl ? palette.text : palette.bg} />
                  <Text style={[styles.t3, { fontSize: 14, color: explorerUrl ? palette.text : palette.bg }]}>
                    Share Receipt
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {!!explorerUrl && (
              <AnimatedPressable
                onPress={handleOpenExplorer}
                onPressIn={() => {
                  if (reducedMotion) return;
                  explorerScale.value = withSpring(0.97, { damping: 20, stiffness: 400 });
                }}
                onPressOut={() => {
                  if (reducedMotion) return;
                  explorerScale.value = withSpring(1, { damping: 20, stiffness: 400 });
                }}
                style={[styles.explorerBtn, { backgroundColor: palette.text }, explorerBtnStyle]}
                accessibilityRole="button"
                accessibilityLabel={explorerLabel}
              >
                <ExternalLink size={16} color={palette.bg} />
                <Text style={[styles.t3, { fontSize: 14, color: palette.bg }]}>{explorerLabel}</Text>
              </AnimatedPressable>
            )}

            <TouchableOpacity
              onPress={() => {
                haptics.tap();
                router.push({
                  pathname: '/settings/support',
                  params: {
                    txRef: String(params.txHash || params.ref || params.id || ''),
                    category: isPayout ? 'PAYOUT' : isDeposit ? 'DEPOSIT' : 'TRANSACTION_ISSUE',
                  },
                });
              }}
              activeOpacity={0.75}
              style={[
                styles.helpPill,
                {
                  backgroundColor: hexToRgba(palette.text, isDark ? 0.05 : 0.04),
                  borderColor: palette.border,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Report an issue with this transaction"
            >
              <LifeBuoy size={14} color={palette.textSecondary} />
              <Text style={[styles.t3, { fontSize: 12, color: palette.textSecondary }]}>
                Need help with this transaction?
              </Text>
            </TouchableOpacity>
          </View>
        </EnterSection>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  t3: { fontFamily: TITLE3_FONT },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notFoundContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  notFoundIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 14,
  },
  heroCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  avatarWrapper: {
    position: 'relative',
    marginBottom: 4,
  },
  convertAvatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  convertArrowPill: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chainBadgeCircle: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAmount: {
    marginTop: 4,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 4,
  },
  trackerCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    overflow: 'hidden',
  },
  detailsContainer: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    gap: 12,
    overflow: 'hidden',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionsBlock: {
    marginTop: 6,
    gap: 12,
    alignItems: 'stretch',
  },
  explorerBtn: {
    height: 52,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  shareReceiptBtn: {
    height: 52,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  helpPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
  },
});
