import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Animated,
  Dimensions,
  Modal,
  Pressable,
  NativeSyntheticEvent,
  NativeScrollEvent,
  Share,
  ActivityIndicator
} from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import QRCodeStyled from 'react-native-qrcode-styled';
import { Rect } from 'react-native-svg';
import { Copy, Check, ShieldCheck, Sparkles, Globe2, ArrowRight, ArrowLeftRight, X, QrCode, Share2, CheckCircle2, ChevronDown, ChevronUp, CopyIcon, LucideShare } from 'lucide-react-native';
import { useAppPalette, isLight, hexToRgba, mixColors, cardHue } from '../lib/theme';
import { Typography } from '../constants/typography';
import { useVirtualAccounts, useProvisionVirtualAccount, VirtualAccount } from '../hooks/useVirtualAccounts';
import { useUserProfile } from '../hooks/useUserProfile';
import { useAuthStore } from '../store/auth.store';
import { useDepositRequestStore } from '../store/deposit-request.store';
import {
  useChainsStore,
  getDepositChains,
  findChain,
  resolveWalletAddressForChain,
} from '../store/chains.store';
import { ChainLogo } from './ui/ChainLogo';
import { CurrencyLogo } from './ui/CurrencyLogo';
import { GorhomBottomSheet } from './ui/GorhomBottomSheet';
import { BalanceCardSkeleton } from './ui/AnimatedSkeleton';
import { AnimatedAmount, formatNaira, formatUsd } from './ui/AnimatedAmount';
import { sdk, authorizedApiFetch } from '../lib/sdk';
import { socket } from '../lib/socket';
import { haptics } from '../lib/haptics';
import { CardBackgroundPattern } from './ui/CardBackgroundPattern';
import { useGlobalAlert } from './ui/AppModal';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CONTAINER_PADDING = 14;
const CARD_GAP = 28;
const CARD_WIDTH = SCREEN_WIDTH - CONTAINER_PADDING * 2;

interface BalanceCarouselProps {
  balanceUSDC: string;
  balances?: { USDC: number; NGN: number; USD: number; GBP: number; EUR: number };
  fxRates?: { USDC: number; USD: number; EUR: number; GBP: number; NGN: number };
  rateNGN: number;
  depositNotification?: { amountUSDC: number; chain: string } | null;
  isLoading?: boolean;
}

function CardPattern({ hue }: { hue: string }) {
  const palette = useAppPalette();
  const light = isLight(palette.bg);
  return (
    <View style={styles.patternContainer} pointerEvents="none">
      <View style={[styles.patternRingOuter, { borderColor: hexToRgba(palette.text, light ? 0.05 : 0.06) }]} />
      <View style={[styles.patternRingInner, { borderColor: hexToRgba(palette.text, light ? 0.035 : 0.04) }]} />
      <View style={[styles.patternGlow, { backgroundColor: hexToRgba(hue, light ? 0.07 : 0.09) }]} />
    </View>
  );
}

export const BalanceCarousel: React.FC<BalanceCarouselProps> = ({
  balanceUSDC,
  balances,
  fxRates,
  rateNGN,
  depositNotification,
  isLoading = false
}) => {
  const palette = useAppPalette();
  const isDark = !isLight(palette.bg);
  const { showAlert } = useGlobalAlert();
  const user = useAuthStore(s => s.user);
  const wallets = useAuthStore(s => s.wallets);
  const { data: profileData } = useUserProfile();
  const { data: virtualAccounts = [] } = useVirtualAccounts();
  const provisionAccount = useProvisionVirtualAccount();

  const cardHues = useMemo(
    () => ({
      usdc: cardHue('usdc', palette.primary, palette.scheme),
      ngn: cardHue('ngn', palette.primary, palette.scheme),
      usd: cardHue('usd', palette.primary, palette.scheme),
      eur: cardHue('eur', palette.primary, palette.scheme),
      gbp: cardHue('gbp', palette.primary, palette.scheme)
    }),
    [palette.primary, palette.scheme]
  );

  const [activeIndex, setActiveIndex] = useState<number>(0);
  const scrollViewRef = useRef<ScrollView>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [provisioningMap, setProvisioningMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const onReady = (data: any) => {
      const curr = String(data?.currency || '').toUpperCase();
      if (curr) setProvisioningMap((prev) => ({ ...prev, [curr]: false }));
    };
    const onFailed = (data: any) => {
      const curr = String(data?.currency || '').toUpperCase();
      if (curr) setProvisioningMap((prev) => ({ ...prev, [curr]: false }));
    };
    socket.on('virtual_account:ready', onReady);
    socket.on('virtual_account:failed', onFailed);
    return () => {
      socket.off('virtual_account:ready', onReady);
      socket.off('virtual_account:failed', onFailed);
    };
  }, []);

  const handleRequestGlobalAccount = async (currency: 'USD' | 'EUR' | 'GBP') => {
    if (kycTierNum < 2) {
      haptics.tap();
      router.push('/kyc');
      return;
    }
    if (!user?.id) {
      showAlert({
        title: 'Sign in required',
        description: 'Please sign in again and retry.',
        type: 'warning',
      });
      return;
    }
    haptics.tap();
    setProvisioningMap((prev) => ({ ...prev, [currency]: true }));
    try {
      const res = await authorizedApiFetch(
        `/api/v1/users/${encodeURIComponent(user.id)}/virtual-accounts/global`,
        {
          method: 'POST',
          body: JSON.stringify({ currency }),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        setProvisioningMap((prev) => ({ ...prev, [currency]: false }));
        showAlert({
          title: 'Account Setup',
          description: json?.message || json?.error?.message || `Could not start ${currency} account setup.`,
          type: 'error',
        });
        return;
      }
      haptics.notify('success');
      showAlert({
        title: `Setting up your ${currency} account`,
        description: `We're generating your ${currency} virtual account in the background. You can keep using Kudi — we'll send you a push notification as soon as it's ready.`,
        type: 'info',
      });
    } catch {
      setProvisioningMap((prev) => ({ ...prev, [currency]: false }));
      showAlert({
        title: 'Connection Error',
        description: 'Please check your internet connection and try again.',
        type: 'error',
      });
    }
  };

  // Dynamic chain registry for deposits
  const chains = useChainsStore(s => s.chains);
  const depositChains = useMemo(() => getDepositChains(chains), [chains]);

  // Bottom Sheet Modal State
  const [activeBottomSheet, setActiveBottomSheet] = useState<{
    type: 'crypto' | 'bank';
    cryptoChain?: string;
    bankData?: {
      currency: string;
      title: string;
      flag: string;
      bankName: string;
      accountNumber: string;
      accountName: string;
      extraFields: Array<{ label: string; value: string }>;
      transferType: string;
      /** True when the user has no real virtual account for this currency */
      unavailable?: boolean;
    };
  } | null>(null);

  const [selectedCryptoChain, setSelectedCryptoChain] = useState<string>(
    () => depositChains[0]?.id || 'solana'
  );
  const [networkDropdownOpen, setNetworkDropdownOpen] = useState(false);

  // Keep selected crypto chain valid whenever admin toggles/updates chains
  useEffect(() => {
    if (depositChains.length === 0) return;
    if (!depositChains.some(c => c.id === selectedCryptoChain)) {
      setSelectedCryptoChain(depositChains[0].id);
      setNetworkDropdownOpen(false);
    }
  }, [depositChains, selectedCryptoChain]);

  useEffect(() => {
    if (activeBottomSheet?.type === 'crypto' && depositChains.length <= 1 && networkDropdownOpen) {
      setNetworkDropdownOpen(false);
    }
  }, [activeBottomSheet?.type, depositChains.length, networkDropdownOpen]);

  // Live FX rate for bank sheet
  const [liveRate, setLiveRate] = useState<{ rate: number; updatedAt: Date } | null>(null);
  const [liveRateLoading, setLiveRateLoading] = useState(false);
  const livePulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(livePulseAnim, { toValue: 0.2, duration: 900, useNativeDriver: true }),
        Animated.timing(livePulseAnim, { toValue: 1, duration: 900, useNativeDriver: true }),
      ])
    ).start();
  }, []);

  useEffect(() => {
    const currency = activeBottomSheet?.type === 'bank' && activeBottomSheet.bankData?.currency;
    if (!currency) { setLiveRate(null); return; }
    if (currency === 'USD') { setLiveRate({ rate: 1, updatedAt: new Date() }); return; }
    setLiveRateLoading(true);
    sdk.getFxRate(currency, 'USD')
      .then(res => {
        if (res?.data?.rate) {
          setLiveRate({ rate: res.data.rate, updatedAt: new Date(res.data.updatedAt) });
        }
      })
      .catch(() => { })
      .finally(() => setLiveRateLoading(false));
  }, [activeBottomSheet?.bankData?.currency]);

  const handleShareCryptoAddress = async () => {
    if (!hasCryptoAddress) return;
    haptics.tap();
    try {
      await Share.share({
        message: `${currentTokenSymbol} Wallet Address (${currentChainName}): ${resolvedCryptoAddress}`,
      });
    } catch { }
  };

  const handleShareBankDetails = async () => {
    const data = activeBottomSheet?.bankData;
    if (!data || data.unavailable || !data.accountNumber) return;
    haptics.tap();
    const extrasText = data.extraFields.map((f) => `${f.label}: ${f.value}`).join('\n');
    const text = `Bank Name: ${data.bankName}\n${data.currency === 'EUR' ? 'IBAN' : 'Account Number'}: ${data.accountNumber}\nAccount Name: ${data.accountName}${extrasText ? `\n${extrasText}` : ''}`;
    try {
      await Share.share({
        message: `My Kudi ${data.title}:\n\n${text}`,
      });
    } catch { }
  };

  // Live KYC tier from profile query (avoids stale auth.store after KYC upgrade)
  const rawTier = profileData?.user?.kycTier || user?.kycTier;
  const rawStatus = profileData?.user?.kycStatus || user?.kycStatus;
  const kycTierNum =
    rawTier === '2' || rawTier === 'TIER_2'
      ? 2
      : rawTier === '1' || rawTier === 'TIER_1' || rawStatus === 'VERIFIED'
        ? 1
        : 0;

  const handleGenerateAccount = () => {
    haptics.tap();
    if (kycTierNum < 1) {
      router.push('/kyc');
      return;
    }
    if (!user?.id) {
      showAlert({
        title: 'Sign in required',
        description: 'Please sign in again and retry.',
        type: 'warning',
      });
      return;
    }
    provisionAccount.mutate(undefined, {
      onSuccess: (accounts) => {
        haptics.notify('success');
        if (accounts.length === 0) {
          showAlert({
            title: 'Request received',
            description: 'Your account is being prepared and should appear shortly.',
            type: 'info',
          });
        }
      },
      onError: (err) => {
        haptics.notify('error');
        showAlert({
          title: 'Could not generate account',
          description: err?.message || 'Please try again shortly.',
          type: 'error',
        });
      }
    });
  };

  // On-Chain & Naira balance calculations & deposit pulse animation
  const numericBalance = parseFloat(balanceUSDC) || 0;
  // NGN figure must use the authoritative NGN-per-USD rate from /users/:id/balance.
  // Include any direct converted NGN wallet balance so converting USDC → NGN never
  // causes the Naira card balance to drop or hide converted funds.
  const ngnEquivalent = numericBalance * rateNGN;
  const directNgnBalance = Number(balances?.NGN ?? 0);
  const totalSpendableNgn = directNgnBalance + ngnEquivalent;
  const totalUsdEquivalent = numericBalance + (rateNGN > 0 ? directNgnBalance / rateNGN : 0);
  const eurPerUsd = fxRates?.EUR && fxRates.EUR > 0 ? fxRates.EUR : 0;
  const gbpPerUsd = fxRates?.GBP && fxRates.GBP > 0 ? fxRates.GBP : 0;
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const glowAnim = useRef(new Animated.Value(0)).current;
  const badgeYAnim = useRef(new Animated.Value(20)).current;
  const badgeOpacityAnim = useRef(new Animated.Value(0)).current;
  const prevBalanceRef = useRef<number>(numericBalance);
  const [depositDelta, setDepositDelta] = useState<number | null>(null);

  useEffect(() => {
    const prev = prevBalanceRef.current;
    if (numericBalance > prev && prev !== 0) {
      const diff = numericBalance - prev;
      setDepositDelta(diff);

      Animated.parallel([
        Animated.sequence([
          Animated.spring(scaleAnim, { toValue: 1.03, friction: 5, tension: 140, useNativeDriver: true }),
          Animated.spring(scaleAnim, { toValue: 1, friction: 6, tension: 100, useNativeDriver: true })
        ]),
        Animated.sequence([
          Animated.timing(glowAnim, { toValue: 1, duration: 300, useNativeDriver: true }),
          Animated.timing(glowAnim, { toValue: 0, duration: 1200, useNativeDriver: true })
        ]),
        Animated.sequence([
          Animated.parallel([
            Animated.spring(badgeYAnim, { toValue: 0, friction: 6, tension: 120, useNativeDriver: true }),
            Animated.timing(badgeOpacityAnim, { toValue: 1, duration: 250, useNativeDriver: true })
          ]),
          Animated.delay(4000),
          Animated.parallel([
            Animated.timing(badgeYAnim, { toValue: -15, duration: 300, useNativeDriver: true }),
            Animated.timing(badgeOpacityAnim, { toValue: 0, duration: 300, useNativeDriver: true })
          ])
        ])
      ]).start(() => {
        badgeYAnim.setValue(20);
      });
    }
    prevBalanceRef.current = numericBalance;
  }, [numericBalance]);

  // Strict lookup of real virtual accounts without fallback demo mock data
  const ngnAccount: VirtualAccount | undefined = virtualAccounts.find(
    a => a.currency === 'NGN' || (a.bankName && a.bankName.toLowerCase().includes('gtb'))
  );

  const usdAccount: VirtualAccount | undefined = virtualAccounts.find(
    a => a.currency === 'USD'
  );

  const eurAccount: VirtualAccount | undefined = virtualAccounts.find(
    a => a.currency === 'EUR'
  );

  const gbpAccount: VirtualAccount | undefined = virtualAccounts.find(
    a => a.currency === 'GBP'
  );

  const cardsData = [
    { id: 'onchain', title: 'On-Chain', icon: '⚡' },
    { id: 'ngn', title: 'NGN Account', icon: '🇳🇬' },
    { id: 'usd', title: 'USD Account', icon: '🇺🇸' },
    { id: 'eur', title: 'EUR Account', icon: '🇪🇺' },
    { id: 'gbp', title: 'GBP Account', icon: '🇬🇧' }
  ];

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const contentOffsetX = event.nativeEvent.contentOffset.x;
    const index = Math.round(contentOffsetX / (CARD_WIDTH + CARD_GAP));
    if (index >= 0 && index < cardsData.length && index !== activeIndex) {
      setActiveIndex(index);
    }
  };

  const scrollToIndex = (index: number) => {
    setActiveIndex(index);
    scrollViewRef.current?.scrollTo({ x: index * (CARD_WIDTH + CARD_GAP), animated: true });
    haptics.tap();
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await Clipboard.setStringAsync(text);
      haptics.notify('success');
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Ignore transient clipboard errors
    }
  };

  const openCryptoDepositSheet = () => {
    haptics.impact('light');
    setActiveBottomSheet({ type: 'crypto', cryptoChain: selectedCryptoChain });
  };

  const getBankDataForCurrency = (currency: string) => {
    const fullName = user?.fullName || (user?.email?.split('@')[0] || 'Account Holder');

    const account = virtualAccounts.find(a => a.currency?.toUpperCase() === currency.toUpperCase());

    const meta: Record<string, { title: string; flag: string; transferType: string }> = {
      NGN: { title: 'NGN Virtual Bank Account', flag: '🇳🇬', transferType: 'Instant NIP Bank Transfer' },
      USD: { title: 'USD Virtual Bank Account', flag: '🇺🇸', transferType: 'ACH & Domestic Wire Transfer' },
      EUR: { title: 'EUR Virtual Bank Account', flag: '🇪🇺', transferType: 'SEPA & SEPA Instant Credit Transfer' },
      GBP: { title: 'GBP Virtual Bank Account', flag: '🇬🇧', transferType: 'FPS (Faster Payments System)' },
    };
    const currencyMeta = meta[currency] || {
      title: `${currency} Virtual Bank Account`,
      flag: '🌐',
      transferType: 'Bank Transfer',
    };

    // Live data only — never fabricate an account number or routing code the user doesn't own
    if (!account) {
      return {
        currency,
        title: currencyMeta.title,
        flag: currencyMeta.flag,
        bankName: '',
        accountNumber: '',
        accountName: fullName,
        extraFields: [] as Array<{ label: string; value: string }>,
        transferType: currencyMeta.transferType,
        unavailable: true,
      };
    }

    const routingNumber = account.routingNumber || account.metadata?.routingNumber;
    const iban = account.iban || account.metadata?.iban;
    const bicSwift = account.bicSwift || account.bic || account.metadata?.bicSwift || account.metadata?.bic;
    const sortCode = account.sortCode || account.metadata?.sortCode;
    const bankAddress = account.bankAddress || account.metadata?.bankAddress;

    const primaryAccountNumber =
      currency === 'EUR' ? (iban || account.accountNumber || '') : (account.accountNumber || '');

    const extraFields: Array<{ label: string; value: string }> = [];
    if (routingNumber) extraFields.push({ label: 'Routing Number', value: String(routingNumber) });
    if (iban && iban !== primaryAccountNumber) extraFields.push({ label: 'IBAN', value: String(iban) });
    if (bicSwift) extraFields.push({ label: 'BIC / SWIFT', value: String(bicSwift) });
    if (sortCode) extraFields.push({ label: 'Sort Code', value: String(sortCode) });
    if (bankAddress) extraFields.push({ label: 'Bank Address', value: String(bankAddress) });

    return {
      currency,
      title: currencyMeta.title,
      flag: currencyMeta.flag,
      bankName: account.bankName,
      accountNumber: primaryAccountNumber,
      accountName: account.accountName || fullName,
      extraFields,
      transferType: currencyMeta.transferType,
    };
  };

  const openBankDepositSheet = (accountOrCurrency: VirtualAccount | string | undefined, flag?: string, transferType?: string) => {
    haptics.impact('light');
    const currency = typeof accountOrCurrency === 'string' ? accountOrCurrency : (accountOrCurrency?.currency || 'NGN');
    const bankData = getBankDataForCurrency(currency);
    if (typeof accountOrCurrency === 'object' && accountOrCurrency) {
      if (flag) bankData.flag = flag;
      if (transferType) bankData.transferType = transferType;
    }
    setActiveBottomSheet({
      type: 'bank',
      bankData
    });
  };

  // External "open the deposit sheet" requests (empty state, other screens).
  // The sheet shown always matches the card the carousel is currently on.
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const depositRequest = useDepositRequestStore((s) => s.request);

  useEffect(() => {
    if (!depositRequest) return;
    const index = activeIndexRef.current;
    if (index === 0) {
      openCryptoDepositSheet();
    } else if (index === 1) {
      openBankDepositSheet(ngnAccount ?? 'NGN', '🇳🇬', 'Instant Local Bank Transfer');
    } else if (index === 2) {
      openBankDepositSheet(usdAccount ?? 'USD', '🇺🇸', 'ACH & Domestic Wire Transfer');
    } else if (index === 3) {
      openBankDepositSheet(eurAccount ?? 'EUR', '🇪🇺', 'SEPA Instant Transfer');
    } else {
      openBankDepositSheet(gbpAccount ?? 'GBP', '🇬🇧', 'FPS (Faster Payments System)');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depositRequest]);

  const activeCryptoChain = useMemo(
    () => findChain(depositChains, selectedCryptoChain) || depositChains[0] || chains[0],
    [depositChains, chains, selectedCryptoChain]
  );
  const resolvedCryptoAddress = resolveWalletAddressForChain(wallets, activeCryptoChain);
  const hasCryptoAddress = Boolean(resolvedCryptoAddress);
  const currentCryptoAddress =
    resolvedCryptoAddress || `Loading ${activeCryptoChain?.shortName || 'wallet'} address...`;
  const currentTokenSymbol = activeCryptoChain?.tokenSymbol || 'USDC';
  const currentChainName = activeCryptoChain?.name || activeCryptoChain?.shortName || 'Solana';
  const isSingleCryptoChain = depositChains.length <= 1;

  if (isLoading) {
    return (
      <View style={[styles.container, { paddingHorizontal: CONTAINER_PADDING }]}>
        <BalanceCardSkeleton />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Horizontal Cards ScrollView */}
      <ScrollView
        ref={scrollViewRef}
        horizontal
        snapToInterval={CARD_WIDTH + CARD_GAP}
        snapToAlignment="start"
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        contentContainerStyle={styles.scrollContent}
      >
        {/* CARD 1: On-Chain Wallet Balance */}
        <Animated.View
          style={[
            styles.card,
            {
              width: CARD_WIDTH,
              marginRight: CARD_GAP,
              backgroundColor: mixColors(palette.card, cardHues.usdc, 0.06),
              borderColor: hexToRgba(cardHues.usdc, 0.18),
              transform: [{ scale: scaleAnim }]
            }
          ]}
        >
          <Animated.View
            style={[
              styles.glowOverlay,
              {
                backgroundColor: palette.accent,
                opacity: glowAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, 0.18]
                })
              }
            ]}
            pointerEvents="none"
          />

          <CardBackgroundPattern
            glowColor={hexToRgba(palette.primary, isDark ? 0.08 : 0.05)}
            isDarkOverride={isDark}
          />
          <View style={styles.cardHeaderRow}>
            <View style={styles.badgeRow}>
              <CurrencyLogo currency="USDC" size={20} />
              <Text style={[Typography.title3, { color: palette.textSecondary, fontSize: 14 }]}>
                Balance
              </Text>
            </View>

            {depositDelta !== null && (
              <Animated.View
                style={[
                  styles.depositBadge,
                  {
                    backgroundColor: hexToRgba(palette.success, 0.15),
                    borderColor: palette.success,
                    opacity: badgeOpacityAnim,
                    transform: [{ translateY: badgeYAnim }]
                  }
                ]}
              >
                <Text style={[Typography.title3, { color: palette.success, fontSize: 14 }]}>
                  +${depositDelta.toFixed(2)} USDC
                </Text>
              </Animated.View>
            )}
          </View>

          <Text style={[Typography.currencyDisplay, styles.balanceValue, { color: palette.text }]}>
            $<AnimatedAmount
              value={numericBalance}
              format={formatUsd}
              color={palette.text}
              style={[Typography.currencyDisplay, styles.balanceValue]}
            />{' '}
            <Text style={[Typography.title2, { color: palette.textSecondary }]}>USDC</Text>
          </Text>
          <View style={styles.subBalanceBlock}>
            <Text style={[Typography.title3, { color: palette.success, lineHeight: 24 }]} numberOfLines={1} adjustsFontSizeToFit>
              ₦<AnimatedAmount
                value={ngnEquivalent}
                format={formatNaira}
                color={palette.success}
                style={[Typography.title3, { lineHeight: 24 }]}
              />{' '}
              NGN
            </Text>
            <Text style={[Typography.title3, { color: palette.textSecondary, fontSize: 12, lineHeight: 16 }]}>
              1 USDC = ₦<AnimatedAmount
                value={rateNGN}
                format={(n) => n.toFixed(2)}
                flash={false}
                color={palette.textSecondary}
                style={[Typography.title3, { fontSize: 12, lineHeight: 16 }]}
              />
            </Text>
          </View>

          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={openCryptoDepositSheet}
              style={[styles.actionBtn, { backgroundColor: palette.text, borderColor: palette.border }]}
              activeOpacity={0.8}
            >
              <Text style={[Typography.bodyBold, { color: palette.bg }]}>Deposit</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                haptics.tap();
                router.push({ pathname: '/send/onchain', params: { chain: selectedCryptoChain } });
              }}
              style={[styles.actionBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
              activeOpacity={0.8}
            >
              <Text style={[Typography.bodyBold, { color: palette.text }]}>Spend</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>

        {/* CARDS 2–5: 4-State Unified Fiat Balance Cards (Locked → Ready → Setting Up → Active) */}
        {[
          {
            key: 'ngn',
            flag: '🇳🇬',
            label: 'Naira Balance',
            code: 'NGN' as const,
            symbol: '₦',
            amount: totalSpendableNgn,
            format: formatNaira,
            subPrefix: '≈ $',
            subAmount: totalUsdEquivalent,
            subFormat: formatUsd,
            subCode: directNgnBalance > 0 ? `USDC (incl. ₦${formatNaira(directNgnBalance)} NGN)` : 'USDC',
            hue: cardHues.ngn,
            account: ngnAccount,
            railLabel: 'NUBAN',
            isKycReady: kycTierNum >= 1,
            kycLockedLabel: 'Tier 1',
            isProvisioning: !ngnAccount && provisionAccount.isPending,
            lockedHint: 'Verify Tier 1 KYC to get NUBAN',
            readyHint: 'Tap Get Account for instant NUBAN',
            activeDetail: ngnAccount ? `${ngnAccount.bankName} • ${ngnAccount.accountNumber}` : '',
            onUnlockOrGet: handleGenerateAccount,
            onReceive: () => openBankDepositSheet(ngnAccount, '🇳🇬', 'Instant Local Bank Transfer'),
            sendRoute: '/send/ngn' as const,
          },
          {
            key: 'usd',
            flag: '🇺🇸',
            label: 'USD Balance',
            code: 'USD' as const,
            symbol: '$',
            amount: Number(balances?.USD ?? 0),
            format: formatUsd,
            subPrefix: '≈ ₦',
            subAmount: Number(balances?.USD ?? 0) * rateNGN,
            subFormat: formatNaira,
            subCode: 'NGN',
            hue: cardHues.usd,
            account: usdAccount,
            railLabel: 'ACH',
            isKycReady: kycTierNum >= 2,
            kycLockedLabel: 'Tier 2',
            isProvisioning: !usdAccount && Boolean(provisioningMap.USD),
            lockedHint: 'Verify Tier 2 KYC to receive USD',
            readyHint: 'Tap Get Account for US ACH & Wire',
            activeDetail: usdAccount ? `${usdAccount.bankName} • ${usdAccount.accountNumber}` : '',
            onUnlockOrGet: () => void handleRequestGlobalAccount('USD'),
            onReceive: () => openBankDepositSheet(usdAccount, '🇺🇸', 'ACH & Domestic Wire Transfer'),
            sendRoute: '/send/usd' as const,
          },
          {
            key: 'eur',
            flag: '🇪🇺',
            label: 'EUR Balance',
            code: 'EUR' as const,
            symbol: '€',
            amount: Number(balances?.EUR ?? 0),
            format: formatUsd,
            subPrefix: '≈ $',
            subAmount: eurPerUsd > 0 ? Number(balances?.EUR ?? 0) / eurPerUsd : 0,
            subFormat: formatUsd,
            subCode: 'USDC',
            hue: cardHues.eur,
            account: eurAccount,
            railLabel: 'SEPA',
            isKycReady: kycTierNum >= 2,
            kycLockedLabel: 'Tier 2',
            isProvisioning: !eurAccount && Boolean(provisioningMap.EUR),
            lockedHint: 'Verify Tier 2 KYC to receive EUR',
            readyHint: 'Tap Get Account for SEPA IBAN',
            activeDetail: eurAccount ? `${eurAccount.bankName} • IBAN` : '',
            onUnlockOrGet: () => void handleRequestGlobalAccount('EUR'),
            onReceive: () => openBankDepositSheet(eurAccount, '🇪🇺', 'SEPA Instant Transfer'),
            sendRoute: '/send/eur' as const,
          },
          {
            key: 'gbp',
            flag: '🇬🇧',
            label: 'GBP Balance',
            code: 'GBP' as const,
            symbol: '£',
            amount: Number(balances?.GBP ?? 0),
            format: formatUsd,
            subPrefix: '≈ $',
            subAmount: gbpPerUsd > 0 ? Number(balances?.GBP ?? 0) / gbpPerUsd : 0,
            subFormat: formatUsd,
            subCode: 'USDC',
            hue: cardHues.gbp,
            account: gbpAccount,
            railLabel: 'FPS',
            isKycReady: kycTierNum >= 2,
            kycLockedLabel: 'Tier 2',
            isProvisioning: !gbpAccount && Boolean(provisioningMap.GBP),
            lockedHint: 'Verify Tier 2 KYC to receive GBP',
            readyHint: 'Tap Get Account for UK FPS',
            activeDetail: gbpAccount ? `${gbpAccount.bankName} • ${gbpAccount.accountNumber}` : '',
            onUnlockOrGet: () => void handleRequestGlobalAccount('GBP'),
            onReceive: () => openBankDepositSheet(gbpAccount, '🇬🇧', 'FPS (Faster Payments System)'),
            sendRoute: '/send/gbp' as const,
          },
        ].map((item, idx, arr) => {
          const isLast = idx === arr.length - 1;
          const isActive = Boolean(item.account);
          const statusDotColor = isActive ? palette.success : palette.warning;
          const statusLabel = isActive
            ? item.railLabel
            : item.isProvisioning
              ? 'Setting up'
              : item.isKycReady
                ? 'Ready'
                : item.kycLockedLabel;
          const detailLine = isActive
            ? item.activeDetail
            : item.isProvisioning
              ? "We'll alert you when your account is ready"
              : item.isKycReady
                ? item.readyHint
                : item.lockedHint;

          return (
            <View
              key={item.key}
              style={[
                styles.card,
                {
                  width: CARD_WIDTH,
                  marginRight: isLast ? 0 : CARD_GAP,
                  backgroundColor: mixColors(palette.card, item.hue, 0.06),
                  borderColor: hexToRgba(item.hue, 0.18),
                },
              ]}
            >
              <CardBackgroundPattern
                glowColor={hexToRgba(item.hue, isDark ? 0.09 : 0.06)}
                isDarkOverride={isDark}
              />

              <View style={styles.cardHeaderRow}>
                <View style={styles.badgeRow}>
                  <CurrencyLogo currency={item.code} size={20} />
                  <Text style={[Typography.title3, { color: palette.textSecondary, fontSize: 14 }]}>
                    {item.label}
                  </Text>
                </View>

                <View style={styles.minimalStatus}>
                  <View style={[styles.minimalStatusDot, { backgroundColor: statusDotColor }]} />
                  <Text style={[Typography.title3, { color: isActive ? palette.success : palette.textSecondary, fontSize: 11 }]}>
                    {statusLabel}
                  </Text>
                </View>
              </View>

              <Text style={[Typography.currencyDisplay, styles.balanceValue, { color: palette.text }]} numberOfLines={1} adjustsFontSizeToFit>
                {item.symbol}
                <AnimatedAmount
                  value={item.amount}
                  format={item.format}
                  color={palette.text}
                  style={[Typography.currencyDisplay, styles.balanceValue]}
                />{' '}
                <Text style={[Typography.title2, { color: palette.textSecondary }]}>{item.code}</Text>
              </Text>

              <View style={styles.subBalanceBlock}>
                <Text style={[Typography.title3, { color: palette.success, lineHeight: 24 }]} numberOfLines={1} adjustsFontSizeToFit>
                  {item.subPrefix}
                  <AnimatedAmount
                    value={item.subAmount}
                    format={item.subFormat}
                    color={palette.success}
                    style={[Typography.title3, { lineHeight: 24 }]}
                  />{' '}
                  {item.subCode}
                </Text>
                <Text style={[Typography.title3, { color: palette.textSecondary, fontSize: 12, lineHeight: 16 }]} numberOfLines={1}>
                  {detailLine}
                </Text>
              </View>

              {isActive ? (
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={item.onReceive}
                    style={[styles.actionBtn, { backgroundColor: palette.text, borderColor: palette.border }]}
                    activeOpacity={0.8}
                  >
                    <Text style={[Typography.bodyBold, { color: palette.bg }]}>Receive</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      haptics.tap();
                      router.push(item.sendRoute);
                    }}
                    style={[styles.actionBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
                    activeOpacity={0.8}
                  >
                    <Text style={[Typography.bodyBold, { color: palette.text }]}>Send</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      haptics.tap();
                      router.push({ pathname: '/convert', params: { from: 'USDC', to: item.code } });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Convert to ${item.code}`}
                    style={[styles.convertIconBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
                    activeOpacity={0.8}
                  >
                    <ArrowLeftRight size={17} color={palette.text} />
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={item.onUnlockOrGet}
                    disabled={item.isProvisioning}
                    style={[
                      styles.actionBtn,
                      {
                        backgroundColor: palette.text,
                        borderColor: palette.border,
                        opacity: item.isProvisioning ? 0.72 : 1,
                      },
                    ]}
                    activeOpacity={0.8}
                  >
                    {item.isProvisioning ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <ActivityIndicator size="small" color={palette.bg} />
                        <Text style={[Typography.bodyBold, { color: palette.bg }]}>Setting up…</Text>
                      </View>
                    ) : (
                      <Text style={[Typography.bodyBold, { color: palette.bg }]}>
                        {item.isKycReady ? 'Get Account' : 'Unlock'}
                      </Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      haptics.tap();
                      if (item.code === 'NGN') {
                        router.push('/send/ngn');
                      } else {
                        router.push({ pathname: '/convert', params: { from: 'USDC', to: item.code } });
                      }
                    }}
                    style={[styles.actionBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
                    activeOpacity={0.8}
                  >
                    <Text style={[Typography.bodyBold, { color: palette.text }]}>
                      {item.code === 'NGN' ? 'Send NGN' : 'Convert'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>

      {/* Pagination Pill Bar Indicator */}
      <View style={styles.paginationBar}>
        <View style={styles.dotsRow}>
          {cardsData.map((card, idx) => {
            const isActive = idx === activeIndex;
            return (
              <TouchableOpacity
                key={card.id}
                onPress={() => scrollToIndex(idx)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`Show ${card.title}`}
                style={[
                  styles.dotCap,
                  {
                    backgroundColor: isActive ? palette.text : hexToRgba(palette.text, isDark ? 0.2 : 0.15),
                    width: isActive ? 24 : 8
                  }
                ]}
              />
            );
          })}
        </View>
      </View>

      {/* GORHOM GESTURE BOTTOM SHEET DEPOSIT MODAL */}
      <GorhomBottomSheet
        visible={!!activeBottomSheet}
        onClose={() => {
          setActiveBottomSheet(null);
          setNetworkDropdownOpen(false);
        }}
        scrollable
      >
        {activeBottomSheet && (
          <View>
            <View style={styles.sheetHeader}>
              {/* Selector pill — static badge in single-chain crypto mode, tappable dropdown otherwise */}
              {activeBottomSheet.type === 'crypto' && isSingleCryptoChain ? (
                <View
                  style={[
                    styles.networkPill,
                    { backgroundColor: palette.border, borderColor: palette.border }
                  ]}
                >
                  <ChainLogo
                    chain={activeCryptoChain?.id || selectedCryptoChain}
                    logoUrl={activeCryptoChain?.logoUrl}
                    color={activeCryptoChain?.color}
                    shortName={activeCryptoChain?.shortName}
                    size={16}
                  />
                  <Text style={[Typography.caption, { color: palette.text }]}>
                    {activeCryptoChain?.shortName || 'Solana'}
                  </Text>
                </View>
              ) : (
                <TouchableOpacity
                  onPress={() => {
                    haptics.tap();
                    setNetworkDropdownOpen(prev => !prev);
                  }}
                  activeOpacity={0.75}
                  style={[
                    styles.networkPill,
                    { backgroundColor: palette.border, borderColor: palette.border }
                  ]}
                >
                  {activeBottomSheet.type === 'crypto' ? (
                    <ChainLogo
                      chain={activeCryptoChain?.id || selectedCryptoChain}
                      logoUrl={activeCryptoChain?.logoUrl}
                      color={activeCryptoChain?.color}
                      shortName={activeCryptoChain?.shortName}
                      size={16}
                    />
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <CurrencyLogo currency={activeBottomSheet.bankData?.currency || 'NGN'} size={16} />
                      <Text style={[Typography.title3, { color: palette.text, fontSize: 12 }]}>
                        {activeBottomSheet.bankData?.currency}
                      </Text>
                    </View>
                  )}
                  {networkDropdownOpen
                    ? <ChevronUp size={14} color={palette.textSecondary} />
                    : <ChevronDown size={14} color={palette.textSecondary} />
                  }
                </TouchableOpacity>
              )}

              {/* Deposit title — absolutely centered */}
              <Text
                style={[
                  Typography.title2,
                  {
                    color: palette.text,
                    fontSize: 20,
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    textAlign: 'center',
                    pointerEvents: 'none',
                    paddingVertical: 20,
                    paddingHorizontal: 20
                  }
                ]}
              >
                Deposit
              </Text>

              {/* Dropdown menu */}
              {networkDropdownOpen && (activeBottomSheet.type === 'bank' || !isSingleCryptoChain) && (
                <View
                  style={[
                    styles.dropdownMenu,
                    {
                      backgroundColor: palette.card,
                      borderColor: palette.border,
                      position: 'absolute',
                      top: 38,
                      left: 0,
                      zIndex: 100,
                      minWidth: 168
                    }
                  ]}
                >
                  {activeBottomSheet.type === 'crypto' ? (
                    <>
                      {depositChains.map(c => {
                        const isSelected = selectedCryptoChain === c.id;
                        return (
                          <TouchableOpacity
                            key={c.id}
                            onPress={() => {
                              setSelectedCryptoChain(c.id);
                              setNetworkDropdownOpen(false);
                              haptics.tap();
                            }}
                            style={[styles.dropdownItem, isSelected && { backgroundColor: palette.bg }]}
                          >
                            <ChainLogo
                              chain={c.id}
                              logoUrl={c.logoUrl}
                              color={c.color}
                              shortName={c.shortName}
                              size={18}
                            />
                            <View style={{ flex: 1 }}>
                              <Text style={[Typography.bodyBold, { color: palette.text }]} numberOfLines={1}>
                                {c.shortName}
                              </Text>
                              <Text style={[Typography.caption, { color: palette.textSecondary, fontSize: 10 }]}>
                                {c.tokenSymbol}
                              </Text>
                            </View>
                            {isSelected && <Check size={16} color={palette.success} />}
                          </TouchableOpacity>
                        );
                      })}
                    </>
                  ) : (
                    <>
                      {[
                        { currency: 'NGN', flag: '🇳🇬' },
                        { currency: 'USD', flag: '🇺🇸' },
                        { currency: 'EUR', flag: '🇪🇺' },
                        { currency: 'GBP', flag: '🇬🇧' }
                      ].map(item => {
                        const isSelected = activeBottomSheet.bankData?.currency === item.currency;
                        return (
                          <TouchableOpacity
                            key={item.currency}
                            onPress={() => {
                              const newBankData = getBankDataForCurrency(item.currency);
                              setActiveBottomSheet({ type: 'bank', bankData: newBankData });
                              setNetworkDropdownOpen(false);
                              haptics.tap();
                            }}
                            style={[
                              styles.dropdownItem,
                              isSelected && { backgroundColor: palette.bg }
                            ]}
                          >
                            <CurrencyLogo currency={item.currency} size={20} />
                            <Text style={[Typography.bodyBold, { color: palette.text, flex: 1, marginLeft: 6 }]}>
                              {item.currency}
                            </Text>
                            {isSelected && <Check size={16} color={palette.success} />}
                          </TouchableOpacity>
                        );
                      })}
                    </>
                  )}
                </View>
              )}
            </View>

            {/* MODE 1: ON-CHAIN CRYPTO BOTTOM SHEET (MATCHING REFERENCE SCREENSHOT) */}
            {activeBottomSheet.type === 'crypto' && (
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetContent}>
                {/* QR Code Container */}
                <View style={[styles.qrContainer, { borderColor: palette.border }]}>
                  {hasCryptoAddress ? (
                    <View style={{ position: 'relative' }}>
                      <QRCodeStyled
                        data={resolvedCryptoAddress}
                        size={180}
                        color={palette.text}
                        pieceBorderRadius={5}
                        isPiecesGlued={false}
                        outerEyesOptions={{ borderRadius: 14 }}
                        innerEyesOptions={{ borderRadius: 9 }}
                        renderBackground={() => (
                          <>
                            <Rect width="100%" height="100%" fill={palette.bg} rx={8} />
                          </>
                        )}
                      />
                      {/* Chain logo centered over QR */}
                      <View
                        style={{
                          position: 'absolute',
                          top: '50%',
                          left: '50%',
                          transform: [{ translateX: -18 }, { translateY: -18 }],
                          width: 36,
                          height: 36,
                          borderRadius: 5,
                          backgroundColor: palette.bg,
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        <ChainLogo
                          chain={activeCryptoChain?.id || selectedCryptoChain}
                          logoUrl={activeCryptoChain?.logoUrl}
                          color={activeCryptoChain?.color}
                          shortName={activeCryptoChain?.shortName}
                          size={30}
                        />
                      </View>
                    </View>
                  ) : (
                    <View style={{ width: 180, height: 180, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                      <ActivityIndicator size="large" color={palette.primary} />
                      <Text style={[Typography.caption, { color: palette.textSecondary, textAlign: 'center' }]}>
                        Preparing {activeCryptoChain?.shortName || 'wallet'} address…
                      </Text>
                    </View>
                  )}
                </View>

                {/* Wallet Address Box */}
                <View style={[styles.inputCardBox, { backgroundColor: palette.card, borderColor: palette.border, alignItems: 'center' }]}>
                  <Text style={[Typography.title2, { color: palette.textSecondary, marginBottom: 4, textAlign: 'center' }]}>
                    {`${activeCryptoChain?.shortName || 'Wallet'} Deposit Address`}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 10 }}>
                    <Text style={[Typography.currencyDisplay, { color: hasCryptoAddress ? palette.text : palette.textSecondary, flex: 1, fontSize: 13, textAlign: 'center' }]} numberOfLines={2} selectable={hasCryptoAddress}>
                      {currentCryptoAddress}
                    </Text>

                  </View>
                </View>

                {/* Accurate USDC Float Deposit Info Banner */}
                <View style={[styles.conversionAlertBox, { backgroundColor: hexToRgba(palette.success, isDark ? 0.12 : 0.08), borderColor: hexToRgba(palette.success, 0.3) }]}>
                  <Text style={[Typography.body, { color: palette.text, flex: 1, textAlign: 'center' }]}>
                    Your {currentTokenSymbol} deposits are credited to your USDC balance and can be spent or converted anytime at live rates.
                  </Text>
                </View>

                {/* Dual Action Buttons: Copy (Secondary) and Share (Primary) */}
                <View style={styles.dualActionRow}>
                  <TouchableOpacity
                    onPress={() => {
                      if (!hasCryptoAddress) return;
                      void copyToClipboard(resolvedCryptoAddress, 'sheet_crypto_addr');
                    }}
                    disabled={!hasCryptoAddress}
                    style={[
                      styles.secondaryActionBtn,
                      { backgroundColor: palette.card, borderColor: palette.border, opacity: hasCryptoAddress ? 1 : 0.45 }
                    ]}
                    activeOpacity={0.8}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10 }}>
                      <Text style={[Typography.body, { color: palette.text }]}>
                        {copiedField === 'sheet_crypto_addr' ? 'Copied' : 'Copy'}
                      </Text>
                      <Copy size={18} color={palette.text} />
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleShareCryptoAddress}
                    disabled={!hasCryptoAddress}
                    style={[
                      styles.secondaryActionBtn,
                      { backgroundColor: palette.card, borderColor: palette.border, opacity: hasCryptoAddress ? 1 : 0.45 }
                    ]}
                    activeOpacity={0.8}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10 }}>
                      <Text style={[Typography.body, { color: palette.text }]}>
                        Share
                      </Text>
                      <LucideShare size={18} color={palette.text} />
                    </View>

                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}

            {/* MODE 2: VIRTUAL BANK ACCOUNT BOTTOM SHEET */}
            {activeBottomSheet.type === 'bank' && activeBottomSheet.bankData && (
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetContent}>
                {activeBottomSheet.bankData.unavailable ? (
                  <View style={[styles.bankDetailsBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
                    <Text style={[Typography.bodyBold, { color: palette.text, textAlign: 'center' }]}>
                      No {activeBottomSheet.bankData.currency} account yet
                    </Text>
                    <Text style={[Typography.footnote, { color: palette.textSecondary, textAlign: 'center', marginTop: 8, lineHeight: 18 }]}>
                      A dedicated {activeBottomSheet.bankData.currency} account number is issued after identity verification. Only real account details are shown here.
                    </Text>
                  </View>
                ) : (
                  <View style={[styles.bankDetailsBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
                    <View style={styles.sheetDetailRow}>
                      <View>
                        <Text style={[Typography.title3, { color: palette.textSecondary }]}>Account name</Text>
                        <Text style={[Typography.display, { color: palette.text, fontSize: 18, lineHeight: 15 }]}>
                          {activeBottomSheet.bankData.accountName}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => copyToClipboard(activeBottomSheet.bankData!.accountName, 'sheet_bank_name')}
                      >
                        {copiedField === 'sheet_bank_name' ? (
                          <Check size={20} color={palette.success} />
                        ) : (
                          <Copy size={20} color={palette.textSecondary} />
                        )}
                      </TouchableOpacity>

                    </View>
                    <View style={styles.sheetDetailRow}>
                      <View>
                        <Text style={[Typography.title3, { color: palette.textSecondary }]}>
                          {activeBottomSheet.bankData.currency === 'EUR' ? 'IBAN Number' : 'Account Number'}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={[Typography.currencySub, { color: palette.text, fontSize: 18, lineHeight: 15 }]} selectable>
                            {activeBottomSheet.bankData.accountNumber}
                          </Text>

                        </View>
                      </View>
                      <TouchableOpacity
                        onPress={() => copyToClipboard(activeBottomSheet.bankData!.accountNumber, 'sheet_bank_acc')}
                      >
                        {copiedField === 'sheet_bank_acc' ? (
                          <Check size={20} color={palette.success} />
                        ) : (
                          <Copy size={20} color={palette.textSecondary} />
                        )}
                      </TouchableOpacity>

                    </View>
                    <View style={styles.sheetDetailRow}>
                      <View>
                        <Text style={[Typography.title3, { color: palette.textSecondary }]}>Bank</Text>
                        <Text style={[Typography.display, { color: palette.text, fontSize: 18, lineHeight: 17 }]}>
                          {activeBottomSheet.bankData.bankName}
                        </Text>
                      </View>

                    </View>



                    {activeBottomSheet.bankData.extraFields.map((field) => {
                      const fieldKey = `sheet_bank_${field.label}`;
                      return (
                        <View key={field.label} style={styles.sheetDetailRow}>
                          <View style={{ flex: 1, paddingRight: 10 }}>
                            <Text style={[Typography.title3, { color: palette.textSecondary }]}>{field.label}</Text>
                            <Text style={[Typography.display, { color: palette.text, fontSize: 16, lineHeight: 20 }]} selectable>
                              {field.value}
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={() => copyToClipboard(field.value, fieldKey)}
                          >
                            {copiedField === fieldKey ? (
                              <Check size={20} color={palette.success} />
                            ) : (
                              <Copy size={20} color={palette.textSecondary} />
                            )}
                          </TouchableOpacity>
                        </View>
                      );
                    })}

                  </View>
                )}

                {/* Live Rate Ticker */}
                <View style={[
                  styles.conversionAlertBox,
                  {
                    backgroundColor: hexToRgba(palette.text, 0.05),
                    borderColor: palette.border,
                    flexDirection: 'column',
                    gap: 6,
                    paddingVertical: 14,
                  }
                ]}>
                  {/* Header row */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                      <Animated.View style={{
                        width: 7, height: 7, borderRadius: 4,
                        backgroundColor: liveRateLoading ? palette.textSecondary : palette.success,
                        opacity: livePulseAnim
                      }} />
                      <Text style={[Typography.caption, { color: palette.textSecondary, fontSize: 11, letterSpacing: 0.5 }]}>
                        LIVE RATE
                      </Text>
                    </View>
                    {liveRate && (
                      <Text style={[Typography.caption, { color: palette.textSecondary, fontSize: 10 }]}>
                        {liveRate.updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </Text>
                    )}
                  </View>

                  {/* Rate display */}
                  {liveRateLoading ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={{ width: 80, height: 22, borderRadius: 4, backgroundColor: hexToRgba(palette.text, 0.07) }} />
                      <View style={{ width: 50, height: 14, borderRadius: 4, backgroundColor: hexToRgba(palette.text, 0.05) }} />
                    </View>
                  ) : liveRate ? (
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                      <Text style={[Typography.currencyMain, { color: palette.text, fontSize: 24, lineHeight: 28 }]}>
                        {`1 ${activeBottomSheet.bankData.currency}`}
                      </Text>
                      <Text style={[Typography.caption, { color: palette.textSecondary, fontSize: 13 }]}>
                        =
                      </Text>
                      <Text style={[Typography.currencyMain, { color: palette.success, fontSize: 22, lineHeight: 26 }]}>
                        {`$${liveRate.rate.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`}
                      </Text>
                    </View>
                  ) : (
                    <Text style={[Typography.footnote, { color: palette.textSecondary }]}>Rate unavailable</Text>
                  )}
                </View>

                {/* Dual Action Buttons: only show Copy & Share when a real account exists */}
                {!activeBottomSheet.bankData.unavailable && Boolean(activeBottomSheet.bankData.accountNumber) ? (
                  <View style={styles.dualActionRow}>
                    <TouchableOpacity
                      onPress={() => copyToClipboard(activeBottomSheet.bankData!.accountNumber, 'sheet_bank_acc')}
                      style={[styles.secondaryActionBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
                      activeOpacity={0.8}
                    >
                      <Text style={[Typography.bodyBold, { color: palette.text }]}>
                        {copiedField === 'sheet_bank_acc' ? 'Copied' : 'Copy Number'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={handleShareBankDetails}
                      style={[styles.primaryActionBtn, { backgroundColor: palette.text }]}
                      activeOpacity={0.85}
                    >
                      <Text style={[Typography.bodyBold, { color: palette.bg }]}>
                        Share Details
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity
                    onPress={() => {
                      haptics.tap();
                      setActiveBottomSheet(null);
                      router.push('/kyc');
                    }}
                    style={[styles.primaryActionBtn, { backgroundColor: palette.text }]}
                    activeOpacity={0.85}
                  >
                    <Text style={[Typography.bodyBold, { color: palette.bg }]}>
                      Complete Identity Verification
                    </Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            )}
          </View>
        )}
      </GorhomBottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 14,
    marginBottom: 6
  },
  scrollContent: {
    paddingHorizontal: CONTAINER_PADDING,
    paddingRight: CONTAINER_PADDING
  },
  card: {
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
    minHeight: 206,
    justifyContent: 'space-between'
  },
  subBalanceBlock: {
    marginBottom: 10,
    gap: 2
  },
  glowOverlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: 24
  },
  patternContainer: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden'
  },
  patternRingOuter: {
    position: 'absolute',
    right: -40,
    top: -40,
    width: 180,
    height: 180,
    borderRadius: 90,
    borderWidth: 1
  },
  patternRingInner: {
    position: 'absolute',
    right: -10,
    top: -10,
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 1
  },
  patternGlow: {
    position: 'absolute',
    right: 20,
    top: 20,
    width: 80,
    height: 80,
    borderRadius: 40
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5
  },
  depositBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1
  },
  minimalStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5
  },
  minimalStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3
  },
  balanceValue: {
    marginTop: 0,
    marginBottom: 3
  },
  subBalance: {
    marginBottom: 10
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4
  },
  actionBtn: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1
  },
  convertIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1
  },
  accountNumberContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 4
  },
  accountNumText: {
    fontFamily: Typography.title3.fontFamily,
    fontSize: 22,
    letterSpacing: 1
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1
  },
  kycPromptContainer: {
    flex: 1,
    justifyContent: 'space-between',
    paddingVertical: 4
  },
  kycPromptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 4
  },
  kycCtaBtn: {
    height: 44,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8
  },
  paginationBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: CONTAINER_PADDING,
    marginTop: 12
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  dotCap: {
    height: 6,
    borderRadius: 3
  },
  bottomSheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end'
  },
  bottomSheetCard: {
    width: '100%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingBottom: 32,
    borderWidth: 1,
    borderBottomWidth: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.25,
    shadowRadius: 16
  },
  dragHandleRow: {
    alignItems: 'center',
    paddingVertical: 10
  },
  dragHandle: {
    width: 36,
    height: 5,
    borderRadius: 2.5
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'center',
    minHeight: 36,
    marginBottom: 14,
    position: 'relative'
  },
  networkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    zIndex: 10
  },
  closeBtn: {
    padding: 6,
    borderRadius: 12
  },
  sheetContent: {
    gap: 12
  },
  networkTabRow: {
    flexDirection: 'row',
    gap: 10
  },
  networkTab: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  qrContainer: {
    alignSelf: 'center',
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    marginVertical: 4
  },
  addressBox: {
    borderRadius: 16,
    padding: 14,
    borderWidth: 1
  },
  bankDetailsBox: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    gap: 12
  },
  sheetDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  sheetPrimaryBtn: {
    height: 48,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4
  },
  inputCardBox: {

    padding: 14,

  },
  iconActionBtn: {
    padding: 4
  },
  dropdownMenu: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    marginTop: 4
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12
  },
  conversionAlertBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 4
  },
  dualActionRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
    marginBottom: 16
  },
  secondaryActionBtn: {
    flex: 1,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryActionBtn: {
    flex: 1,
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center'
  }
});
