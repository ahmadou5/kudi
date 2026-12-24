import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Fingerprint,
  Inbox,
  Landmark,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react-native';
import { AmountKeypad } from '../../src/components/send/AmountKeypad';
import { useAppPalette, hexToRgba, mixColors, readableInk } from '../../src/lib/theme';
import { Typography } from '../../src/constants/typography';
import { PHONE_NUMBER_BANK_CODES } from '../../src/constants/banks';
import { useBanks } from '../../src/hooks/useBanks';
import { useKudiWallet } from '../../src/hooks/useKudiWallet';
import { useRecipientsStore, BankRecipient } from '../../src/store/recipients.store';
import { nairaInWords } from '../../src/utils/amountWords';
import { BankPickerModal, BankLogo } from '../../src/components/wallet/BankPickerModal';
import { CustomNumericKeypad } from '../../src/components/ui/CustomNumericKeypad';
import { CurrencyLogo } from '../../src/components/ui/CurrencyLogo';
import { AppModal, useAppModal } from '../../src/components/ui/AppModal';
import { TransactionResultModal } from '../../src/components/TransactionResultModal';
import { SendHeader } from '../../src/components/send/SendHeader';
import { SummaryCard } from '../../src/components/send/SummaryCard';
import { SendSheet } from '../../src/components/send/SendSheet';
import { SwipeToSend } from '../../src/components/send/SwipeToSend';
import { haptics } from '../../src/lib/haptics';
import { useSendAuth } from '../../src/hooks/useSendAuth';
import { EnterSection } from '../../src/lib/animations';
import { useChainsStore, calculateFiatFeeNGN } from '../../src/store/chains.store';
import { useAuthStore } from '../../src/store/auth.store';

const TITLE3_FONT = Typography.title3.fontFamily;

const MIN_NGN = 100;
const MAX_AMOUNT_LENGTH = 9;
const QUICK_AMOUNTS = [1000, 5000, 10000];
const RECENT_PREVIEW = 6;

const fmtNgn = (n: number) =>
  `₦${n.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const withCommas = (intPart: string) => intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

const shortBankName = (name: string) =>
  name
    .replace(/\s*\(.*?\)\s*/g, ' ')
    .replace(/\s*(Digital Services|Microfinance Bank|MFB)\s*$/i, '')
    .replace(/\s*\/.*$/, '')
    .trim();

const isPlaceholderName = (name?: string | null) => {
  if (!name) return true;
  const trimmed = name.trim();
  return (
    !trimmed ||
    /\bverified\s+(account|recipient|user)\b/i.test(trimmed) ||
    /^demo\s+account\b/i.test(trimmed) ||
    /^test\s+account\b/i.test(trimmed)
  );
};

type ListTab = 'recent' | 'saved';

export default function SendNgnScreen() {
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const isDark = palette.scheme === 'dark';
  const modal = useAppModal();
  const { bioReady, authorize } = useSendAuth();
  const { balanceUSDC, balances, rateNGN, resolveAccount, spendToBank } = useKudiWallet();
  const { banks, loading: banksLoading } = useBanks();

  const recentBank = useRecipientsStore((s) => s.recentBank);
  const savedBank = useRecipientsStore((s) => s.savedBank);
  const addRecentBank = useRecipientsStore((s) => s.addRecentBank);
  const saveBank = useRecipientsStore((s) => s.saveBank);
  const removeSavedBank = useRecipientsStore((s) => s.removeSavedBank);

  // Matches onchain.tsx: Step 1 = Amount, Step 2 = Recipient (Account + Bank)
  const [step, setStep] = useState<1 | 2>(1);

  // Step 1 – amount
  const [amount, setAmount] = useState('');

  // Step 2 – recipient account + bank
  const [accountNumber, setAccountNumber] = useState('');
  const [bankCode, setBankCode] = useState<string | null>(null);
  const [accountName, setAccountName] = useState<string | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [isResolving, setIsResolving] = useState(false);
  const [resolveNonce, setResolveNonce] = useState(0);
  const [accountFocused, setAccountFocused] = useState(false);
  const [bankPickerOpen, setBankPickerOpen] = useState(false);
  const [listTab, setListTab] = useState<ListTab>('recent');
  const [showAll, setShowAll] = useState(false);

  // Review sheet & inline Fingerprint / PIN
  const [sheetOpen, setSheetOpen] = useState(false);
  const [saveBeneficiary, setSaveBeneficiary] = useState(false);
  const [authMode, setAuthMode] = useState<'review' | 'fingerprint' | 'pin'>('review');
  const [bioPrompting, setBioPrompting] = useState(false);
  const [enteredPin, setEnteredPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    visible: boolean;
    type: 'success' | 'failed' | 'pending';
    title: string;
    message: string;
    amount?: string;
    reference?: string;
  }>({ visible: false, type: 'success', title: '', message: '' });

  const selectedBank = useMemo(
    () => (bankCode ? banks.find((b) => b.code === bankCode) || null : null),
    [bankCode, banks]
  );
  const cleanAccount = accountNumber.replace(/\D/g, '');
  const accountComplete = cleanAccount.length === 10;

  const fees = useChainsStore((s) => s.fees);
  const numericBalance = parseFloat(String(balanceUSDC)) || 0;
  const directNgnBalance = Number(balances?.NGN ?? 0);
  const balanceNGN = directNgnBalance + numericBalance * rateNGN;
  const numericAmount = parseFloat(amount) || 0;
  const activeFeeNGN = calculateFiatFeeNGN(numericAmount, fees);
  const totalNGN = numericAmount + (numericAmount > 0 ? activeFeeNGN : 0);
  const baseFeeNGN = calculateFiatFeeNGN(balanceNGN, fees);
  const maxAmountNGN = Math.floor(Math.max(0, balanceNGN - baseFeeNGN) * 100) / 100;
  const estimatedUSDC = rateNGN > 0 ? totalNGN / rateNGN : 0;

  const amountError = useMemo(() => {
    if (numericAmount > 0 && numericAmount < MIN_NGN) {
      return `Minimum transfer is ${fmtNgn(MIN_NGN).replace(/\.00$/, '')}`;
    }
    if (totalNGN > balanceNGN) return 'Insufficient balance';
    return '';
  }, [numericAmount, totalNGN, balanceNGN]);

  const canContinueAmount = numericAmount >= MIN_NGN && !amountError;
  const maxActive = maxAmountNGN > 0 && numericAmount === maxAmountNGN;

  // Likely banks for phone-number style accounts, shown until the user picks one.
  const suggestedBanks = useMemo(() => {
    if (!accountComplete || selectedBank) return [];
    if (!/^[789]/.test(cleanAccount)) return [];
    return banks.filter((b) => PHONE_NUMBER_BANK_CODES.includes(b.code));
  }, [accountComplete, selectedBank, cleanAccount, banks]);

  const prefilledKey = useRef<string | null>(null);

  // ── Resolve the account name once we have 10 digits + a bank ──
  useEffect(() => {
    if (prefilledKey.current === `${cleanAccount}:${bankCode}` && resolveNonce === 0) {
      // Applied from a saved/recent recipient whose real name is already known.
      return;
    }
    prefilledKey.current = null;
    setAccountName(null);
    setResolveError(null);
    if (!accountComplete || !bankCode) {
      setIsResolving(false);
      return;
    }
    let cancelled = false;
    setIsResolving(true);
    const timer = setTimeout(async () => {
      const name = await resolveAccount(cleanAccount, bankCode);
      if (cancelled) return;
      setIsResolving(false);
      if (name && !isPlaceholderName(name)) {
        setAccountName(name);
        setResolveError(null);
      } else {
        setAccountName(null);
        setResolveError('Could not verify account name. Check the account number and bank.');
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanAccount, bankCode, resolveNonce]);

  // ── Hardware back: step 2 → step 1 ──
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 2) {
        setStep(1);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [step]);

  // ── Animated error pill (matches onchain.tsx) ──
  const [intPart, decPart] = amount.split('.');
  const hasAmount = amount.length > 0;
  const visibleError = amountError && hasAmount ? amountError : '';
  const errorAnim = useRef(new Animated.Value(0)).current;
  const errorRise = errorAnim.interpolate({ inputRange: [0, 1], outputRange: [4, 0] });

  useEffect(() => {
    Animated.timing(errorAnim, {
      toValue: visibleError ? 1 : 0,
      duration: visibleError ? 200 : 140,
      useNativeDriver: true,
    }).start();
  }, [visibleError, errorAnim]);

  // ── Amount entry (matches onchain.tsx) ──
  const handleDigit = (d: string) => {
    setAmount((prev) => {
      if (prev.length >= MAX_AMOUNT_LENGTH) return prev;
      const [, dec] = prev.split('.');
      if (dec !== undefined && dec.length >= 2) return prev;
      if (prev === '0') return d === '0' ? prev : d;
      return prev + d;
    });
  };
  const handleDot = () => setAmount((prev) => (prev.includes('.') ? prev : (prev || '0') + '.'));
  const handleBackspace = () => setAmount((prev) => prev.slice(0, -1));

  const handleQuickAmount = (value: number) => {
    haptics.tap();
    setAmount(String(value));
  };

  const handleMax = () => {
    haptics.tap();
    setAmount(maxAmountNGN > 0 ? String(maxAmountNGN) : '');
  };

  const handleBack = () => {
    if (step === 2) setStep(1);
    else router.back();
  };

  const pickRecipient = (r: BankRecipient) => {
    haptics.tap();
    const hasRealName = !isPlaceholderName(r.name);
    if (hasRealName) {
      prefilledKey.current = `${r.accountNumber}:${r.bankCode}`;
      setAccountName(r.name.trim());
      setResolveError(null);
      setIsResolving(false);
    } else {
      // Never reuse legacy placeholder names — force fresh resolution
      prefilledKey.current = null;
      setAccountName(null);
      setResolveNonce((n) => n + 1);
    }
    setAccountNumber(r.accountNumber);
    setBankCode(r.bankCode);
  };

  const handleRemoveSaved = (r: BankRecipient) => {
    haptics.impact('light');
    modal.show({
      title: 'Remove Beneficiary',
      description: `Remove ${r.name} (${r.bankName}) from saved beneficiaries?`,
      type: 'warning',
      primaryText: 'Remove',
      onPrimaryPress: () => {
        removeSavedBank(r.id);
        modal.hide();
      },
      secondaryText: 'Cancel',
      onSecondaryPress: () => modal.hide(),
    });
  };

  // ── Review sheet & Fingerprint / PIN confirmation ──
  const handleOpenReview = () => {
    haptics.tap();
    setSaveBeneficiary(false);
    setAuthMode('review');
    setBioPrompting(false);
    setEnteredPin('');
    setPinError('');
    setSheetOpen(true);
  };

  const triggerFingerprintAuth = async () => {
    if (submitting || bioPrompting) return;
    setPinError('');
    setBioPrompting(true);
    try {
      const bioPin = await authorize('Confirm transfer');
      if (bioPin) {
        await handleConfirmPin(bioPin);
        return;
      }
      setPinError('Fingerprint not verified. Try again or use your PIN.');
    } finally {
      setBioPrompting(false);
    }
  };

  const handleSwipeComplete = async () => {
    setPinError('');
    if (bioReady) {
      setAuthMode('fingerprint');
      await triggerFingerprintAuth();
      return;
    }
    // Fingerprint unavailable → open the PIN card directly inside the sheet.
    setEnteredPin('');
    setAuthMode('pin');
  };

  const handlePasteAccount = async () => {
    haptics.tap();
    try {
      const clip = await Clipboard.getStringAsync();
      const digits = (clip || '').replace(/\D/g, '').slice(0, 10);
      if (digits.length > 0) {
        prefilledKey.current = null;
        setAccountNumber(digits);
      }
    } catch {
      // Ignore clipboard errors
    }
  };

  const handlePinDigit = (digit: string) => {
    if (submitting || enteredPin.length >= 4) return;
    haptics.tap();
    const next = enteredPin + digit;
    setEnteredPin(next);
    setPinError('');
    if (next.length === 4) void handleConfirmPin(next);
  };

  const handlePinBackspace = () => {
    if (submitting || enteredPin.length === 0) return;
    haptics.tap();
    setEnteredPin((prev) => prev.slice(0, -1));
    setPinError('');
  };

  const handleBiometricInPin = () => {
    void (async () => {
      if (submitting) return;
      const bioPin = await authorize('Confirm transfer');
      if (bioPin) await handleConfirmPin(bioPin);
    })();
  };

  const handleConfirmPin = async (pin: string) => {
    if (pin.length < 4) {
      setPinError('Please enter your complete 4-digit PIN');
      return;
    }
    if (!selectedBank || !accountName || isPlaceholderName(accountName)) {
      setPinError('Please verify the recipient account name before sending.');
      return;
    }

    setSubmitting(true);
    setPinError('');

    // The backend works in USDC; convert the NGN total (amount + fee) at the live rate, rounding up.
    const amountUSDC = Math.ceil((totalNGN / rateNGN) * 10000) / 10000;
    const fallbackRef = `KUDI_${Math.random().toString(36).substring(2, 9).toUpperCase()}`;
    const amountLabel = fmtNgn(numericAmount);

    try {
      const res = await spendToBank(amountUSDC, selectedBank.code, cleanAccount, accountName, pin);
      setSubmitting(false);

      if (!res.success && (res.code === 'INVALID_PIN' || /pin/i.test(res.message || ''))) {
        // Wrong PIN — keep the inline PIN pad open so the user can retry immediately.
        setEnteredPin('');
        setAuthMode('pin');
        setPinError(res.message || 'Incorrect transaction PIN entered');
        return;
      }

      setAuthMode('review');
      setEnteredPin('');
      setSheetOpen(false);
      await new Promise((r) => setTimeout(r, 300));

      if (res.success) {
        // Cache verified PIN locally so future transfers can use fingerprint automatically.
        if (useAuthStore.getState().pin !== pin) {
          void useAuthStore.getState().cacheLocalPin(pin);
        }
        const recipient = {
          name: accountName,
          accountNumber: cleanAccount,
          bankCode: selectedBank.code,
          bankName: shortBankName(selectedBank.name),
        };
        addRecentBank(recipient);
        if (saveBeneficiary) saveBank(recipient);

        const isPending = res.status === 'pending';
        setResult({
          visible: true,
          type: isPending ? 'pending' : 'success',
          title: isPending ? 'Transfer Submitted' : 'Transfer Successful',
          message: isPending
            ? `${amountLabel} to ${accountName} (${shortBankName(selectedBank.name)}) is being processed.`
            : `${amountLabel} sent to ${accountName} (${shortBankName(selectedBank.name)}).`,
          amount: amountLabel,
          reference: res.reference || fallbackRef,
        });
      } else {
        setResult({
          visible: true,
          type: 'failed',
          title: 'Transfer Failed',
          message: res.message || 'The transfer could not be completed.',
          amount: amountLabel,
          reference: fallbackRef,
        });
      }
    } catch (err) {
      setSubmitting(false);
      setEnteredPin('');
      setPinError(err instanceof Error ? err.message : 'Transfer execution failed.');
    }
  };

  const closeResult = () => {
    setResult((prev) => ({ ...prev, visible: false }));
    router.replace('/(tabs)');
  };

  // ── Amount display (matches onchain.tsx) ──
  const amountDisplay = (
    <Text
      style={styles.amountRow}
      accessibilityLabel={`Amount ${hasAmount ? amount : '0'} naira`}
    >
      <Text style={{ color: palette.text, fontFamily: Typography.currencySub.fontFamily, fontSize: 40 }}>
        ₦
      </Text>
      {hasAmount ? (
        <>
          <Text style={{ color: palette.text, fontFamily: Typography.currencySub.fontFamily, fontSize: 43 }}>
            {withCommas(intPart || '0')}
          </Text>
          {decPart !== undefined ? (
            <Text style={{ color: palette.text, fontFamily: Typography.currencySub.fontFamily, fontSize: 35 }}>
              .{decPart}
            </Text>
          ) : null}
        </>
      ) : (
        <Text style={{ color: hexToRgba(palette.text, 0.35), fontFamily: Typography.currencySub.fontFamily, fontSize: 48 }}>
          0.00
        </Text>
      )}
    </Text>
  );

  // ── Theme-derived styling (matches onchain.tsx) ──
  const insetBg = mixColors(palette.bg, palette.text, 0.04);
  const ctaBg = (enabled: boolean) => (enabled ? palette.text : hexToRgba(palette.text, 0.12));
  const ctaText = (enabled: boolean) => (enabled ? palette.bg : hexToRgba(palette.text, 0.38));
  const placeholder = hexToRgba(palette.text, 0.4);
  const activeTab = palette.primary;

  const accountReady = accountComplete && !!selectedBank && !!accountName && !isPlaceholderName(accountName) && !isResolving;
  const list = listTab === 'recent' ? recentBank : savedBank;
  const visibleList = showAll ? list : list.slice(0, RECENT_PREVIEW);

  return (
    <View style={[styles.container, { backgroundColor: palette.bg }]}>
      <SendHeader
        title="Send NGN"
        onBack={handleBack}
        leading={<CurrencyLogo currency="NGN" size={26} />}
      />

      <View style={styles.progressRow}>
        {[1, 2].map((seg) => (
          <TouchableOpacity
            key={seg}
            style={styles.progressSeg}
            disabled={seg === 1 && step === 1}
            onPress={() => {
              if (seg === 1 && step === 2) {
                haptics.tap();
                setStep(1);
              }
            }}
            activeOpacity={0.7}
            accessibilityRole="progressbar"
            accessibilityLabel={seg === 1 ? 'Amount step' : 'Recipient step'}
            accessibilityValue={{ now: step === seg ? 1 : 0, min: 0, max: 1 }}
          >
            <View
              style={[
                styles.progressSegBar,
                { backgroundColor: step >= seg ? palette.text : hexToRgba(palette.text, 0.12) },
              ]}
            />
          </TouchableOpacity>
        ))}
      </View>

      {step === 1 ? (
        // ───────────── STEP 1 · AMOUNT (matches onchain.tsx) ─────────────
        <View style={styles.flex}>
          <View style={styles.amountTop}>
            <EnterSection index={0}>
              <View style={[styles.balancePill, { borderColor: palette.border, backgroundColor: insetBg }]}>
                <Text style={[Typography.currencySub, { color: hexToRgba(palette.text, 0.5) }]}>Balance</Text>
                <Text style={[Typography.currencySub, { fontFamily: Typography.currencySub.fontFamily, color: palette.text }]}>
                  {fmtNgn(balanceNGN).replace(/\.00$/, '')}
                </Text>
              </View>
            </EnterSection>

            <EnterSection index={1}>
              <View style={styles.amountWrap}>{amountDisplay}</View>
            </EnterSection>

            <View style={styles.errorSlot} pointerEvents="none" accessibilityLiveRegion="polite">
              <Animated.View
                style={[
                  styles.errorPill,
                  {
                    opacity: errorAnim,
                    transform: [{ translateY: errorRise }],
                    backgroundColor: hexToRgba(palette.error, 0.12),
                    borderColor: hexToRgba(palette.error, 0.35),
                  },
                ]}
              >
                <Text style={[Typography.currencySub, { color: palette.error, textAlign: 'center', fontSize: 10 }]}>
                  {visibleError}
                </Text>
              </Animated.View>
            </View>

            <EnterSection index={2}>
              <View style={styles.chipsRow}>
                {QUICK_AMOUNTS.map((v) => {
                  const active = numericAmount === v;
                  return (
                    <TouchableOpacity
                      key={v}
                      onPress={() => handleQuickAmount(v)}
                      style={[
                        styles.chip,
                        {
                          borderColor: active ? palette.text : palette.border,
                          backgroundColor: active ? palette.text : insetBg,
                        },
                      ]}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text
                        style={{
                          color: active ? palette.bg : palette.text,
                          fontFamily: Typography.currencySub.fontFamily,
                          fontSize: 12,
                        }}
                      >
                        ₦{v.toLocaleString('en-NG')}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                <TouchableOpacity
                  onPress={handleMax}
                  style={[
                    styles.chip,
                    {
                      borderColor: maxActive ? palette.text : palette.border,
                      backgroundColor: maxActive ? palette.text : insetBg,
                    },
                  ]}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: maxActive }}
                >
                  <Text style={[Typography.currencySub, { color: maxActive ? palette.bg : palette.text }]}>
                    Max
                  </Text>
                </TouchableOpacity>
              </View>
            </EnterSection>

            <EnterSection index={3} style={{ alignSelf: 'stretch' }}>
              <SummaryCard
                style={styles.summary}
                rows={[
                  ...(numericAmount > 0 && rateNGN > 0
                    ? [{ label: 'Equivalent', value: `$${estimatedUSDC.toFixed(2)} USDC` }]
                    : []),
                  { label: 'Fee', value: fmtNgn(activeFeeNGN) },
                  { label: 'Total debit', value: fmtNgn(totalNGN), total: true },
                ]}
              />
            </EnterSection>
          </View>

          <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom + 16, 18) }]}>
            <AmountKeypad onDigit={handleDigit} onDot={handleDot} onBackspace={handleBackspace} />
            <TouchableOpacity
              disabled={!canContinueAmount}
              onPress={() => {
                haptics.tap();
                setStep(2);
              }}
              activeOpacity={0.85}
              style={[styles.primaryBtn, { backgroundColor: ctaBg(canContinueAmount) }]}
            >
              <Text style={[Typography.currencySub, { color: ctaText(canContinueAmount) }]}>
                Continue
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        // ───────────── STEP 2 · RECIPIENT (matches onchain.tsx) ─────────────
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={[styles.recipientContent, { paddingBottom: insets.bottom + 40 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <EnterSection index={0}>
              <TouchableOpacity
                onPress={() => {
                  haptics.tap();
                  setStep(1);
                }}
                activeOpacity={0.7}
                style={styles.recipientAmount}
                accessibilityRole="button"
                accessibilityLabel="Edit amount"
              >
                {amountDisplay}
                <Text style={[Typography.currencySub, { color: hexToRgba(palette.text, 0.4), fontSize: 12, textAlign: 'center' }]}>
                  Tap to edit amount
                </Text>
              </TouchableOpacity>
            </EnterSection>

            <EnterSection index={1}>
              <View style={{ gap: 10 }}>
                <View style={styles.fieldHeaderRow}>
                  <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45), paddingHorizontal: 0 }]}>
                    Recipient Bank Account
                  </Text>
                  <Text
                    style={[
                      styles.t3,
                      {
                        fontSize: 11,
                        color: accountComplete ? palette.success : hexToRgba(palette.text, 0.4),
                      },
                    ]}
                  >
                    {cleanAccount.length}/10 digits
                  </Text>
                </View>

                <View
                  style={[
                    styles.accountInputShell,
                    {
                      backgroundColor: insetBg,
                      borderColor: resolveError && accountComplete && selectedBank
                        ? palette.error
                        : accountComplete && accountName && !isPlaceholderName(accountName)
                          ? hexToRgba(palette.success, 0.5)
                          : accountFocused
                            ? palette.text
                            : palette.border,
                      borderWidth: accountFocused || (resolveError && accountComplete && selectedBank) ? 1.5 : 1,
                    },
                  ]}
                >
                  <TextInput
                    value={accountNumber}
                    onChangeText={(t) => {
                      prefilledKey.current = null;
                      setAccountNumber(t.replace(/\D/g, '').slice(0, 10));
                    }}
                    onFocus={() => setAccountFocused(true)}
                    onBlur={() => setAccountFocused(false)}
                    placeholder="0123456789"
                    placeholderTextColor={placeholder}
                    keyboardType="number-pad"
                    maxLength={10}
                    style={[styles.accountInputInner, { color: palette.text }]}
                  />
                  {accountNumber.length > 0 ? (
                    <TouchableOpacity
                      onPress={() => {
                        haptics.tap();
                        prefilledKey.current = null;
                        setAccountNumber('');
                      }}
                      hitSlop={8}
                      accessibilityLabel="Clear account number"
                      style={[styles.inputActionBtn, { backgroundColor: hexToRgba(palette.text, 0.08) }]}
                    >
                      <X size={14} color={palette.textSecondary} />
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      onPress={() => void handlePasteAccount()}
                      activeOpacity={0.75}
                      accessibilityLabel="Paste account number"
                      style={[styles.pastePill, { backgroundColor: palette.card, borderColor: palette.border }]}
                    >
                      <ClipboardPaste size={12} color={palette.text} />
                      <Text style={[styles.t3, { fontSize: 11, color: palette.text }]}>Paste</Text>
                    </TouchableOpacity>
                  )}
                </View>

                <TouchableOpacity
                  onPress={() => {
                    haptics.tap();
                    setBankPickerOpen(true);
                  }}
                  activeOpacity={0.8}
                  style={[styles.bankSelect, { backgroundColor: insetBg, borderColor: palette.border }]}
                >
                  {selectedBank ? (
                    <View style={styles.bankSelected}>
                      <BankLogo name={selectedBank.name} bankCode={selectedBank.code} size={26} />
                      <Text style={[styles.t3, { fontSize: 14, color: palette.text, flex: 1 }]} numberOfLines={1}>
                        {shortBankName(selectedBank.name)}
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.bankSelected}>
                      <Landmark size={18} color={placeholder} />
                      <Text style={[styles.t3, { fontSize: 14, color: placeholder, flex: 1 }]}>Select bank</Text>
                    </View>
                  )}
                  <ChevronDown size={20} color={palette.text} />
                </TouchableOpacity>

                {suggestedBanks.length > 0 ? (
                  <View style={[styles.suggestions, { backgroundColor: palette.card, borderColor: palette.border }]}>
                    {suggestedBanks.map((b) => (
                      <TouchableOpacity
                        key={b.code}
                        onPress={() => {
                          haptics.tap();
                          prefilledKey.current = null;
                          setBankCode(b.code);
                        }}
                        activeOpacity={0.7}
                        style={styles.suggestionRow}
                      >
                        <BankLogo name={b.name} bankCode={b.code} size={34} />
                        <Text style={[styles.t3, { fontSize: 14, color: palette.text }]}>{shortBankName(b.name)}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}

                {isResolving ? (
                  <View style={[styles.nameBox, { backgroundColor: insetBg, borderColor: palette.border }]}>
                    <ActivityIndicator size="small" color={palette.textSecondary} />
                    <Text style={[styles.t3, { fontSize: 13, color: palette.textSecondary }]}>Verifying account…</Text>
                  </View>
                ) : accountName && !isPlaceholderName(accountName) && accountComplete && selectedBank ? (
                  <View
                    style={[
                      styles.verifiedCard,
                      {
                        backgroundColor: hexToRgba(palette.success, isDark ? 0.12 : 0.1),
                        borderColor: isDark ? hexToRgba(palette.success, 0.35) : hexToRgba(palette.success, 0.28),
                      },
                    ]}
                  >
                    <View style={[styles.verifiedIconTile, { backgroundColor: hexToRgba(palette.success, 0.18) }]}>
                      <CheckCircle2 size={18} color={palette.success} />
                    </View>
                    <View style={styles.verifiedCopy}>
                      <Text style={[styles.t3, { fontSize: 10, letterSpacing: 1, color: hexToRgba(palette.success, 0.85) }]}>
                        VERIFIED RECIPIENT
                      </Text>
                      <Text style={[styles.t3, { fontSize: 14, color: palette.success, lineHeight: 20 }]} numberOfLines={2}>
                        {accountName}
                      </Text>
                    </View>
                  </View>
                ) : resolveError && accountComplete && selectedBank ? (
                  <View
                    style={[
                      styles.nameBox,
                      {
                        backgroundColor: hexToRgba(palette.error, 0.12),
                        borderColor: isDark ? hexToRgba(palette.error, 0.35) : hexToRgba(palette.error, 0.25),
                      },
                    ]}
                  >
                    <AlertTriangle size={16} color={palette.error} />
                    <Text style={[styles.t3, { fontSize: 12, color: palette.error, flex: 1, lineHeight: 18 }]}>
                      {resolveError}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        haptics.tap();
                        setResolveNonce((n) => n + 1);
                      }}
                      hitSlop={8}
                      accessibilityLabel="Retry verification"
                    >
                      <RefreshCw size={16} color={palette.error} />
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            </EnterSection>

            <EnterSection index={2}>
              <TouchableOpacity
                disabled={!accountReady}
                onPress={handleOpenReview}
                activeOpacity={0.85}
                style={[styles.primaryBtn, styles.cardBtn, { backgroundColor: ctaBg(accountReady) }]}
              >
                <Text style={[Typography.currencySub, { color: ctaText(accountReady) }]}>
                  Continue
                </Text>
              </TouchableOpacity>
            </EnterSection>

            {/* Recent / Saved beneficiaries */}
            <EnterSection index={3}>
              <View style={styles.tabsRow}>
                <View style={styles.tabs}>
                  {(['recent', 'saved'] as ListTab[]).map((t) => {
                    const active = listTab === t;
                    return (
                      <TouchableOpacity
                        key={t}
                        onPress={() => {
                          haptics.tap();
                          setListTab(t);
                          setShowAll(false);
                        }}
                        activeOpacity={0.8}
                        style={[
                          styles.tab,
                          active
                            ? { backgroundColor: activeTab, borderColor: activeTab }
                            : { backgroundColor: insetBg, borderColor: palette.border },
                        ]}
                      >
                        <Text
                          style={[
                            styles.t3,
                            { fontSize: 12, color: active ? readableInk(palette.primary) : palette.text },
                          ]}
                        >
                          {t === 'recent' ? 'Recent' : `Saved${savedBank.length > 0 ? ` · ${savedBank.length}` : ''}`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {list.length > RECENT_PREVIEW ? (
                  <TouchableOpacity onPress={() => { haptics.tap(); setShowAll((s) => !s); }} hitSlop={8}>
                    <Text style={[styles.t3, { fontSize: 12, color: palette.text }]}>
                      {showAll ? 'Show Less' : 'View All'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {visibleList.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <View style={[styles.emptyTile, { backgroundColor: hexToRgba(palette.text, 0.07) }]}>
                    <Inbox size={24} color={palette.textSecondary} />
                  </View>
                  <Text style={[styles.t3, { fontSize: 13, color: palette.textSecondary }]}>
                    {listTab === 'recent' ? 'No recent recipients yet' : 'No saved beneficiaries yet'}
                  </Text>
                  <Text style={[styles.t3, { fontSize: 11, color: hexToRgba(palette.text, 0.4), textAlign: 'center' }]}>
                    {listTab === 'recent'
                      ? 'Bank accounts you send to show up here'
                      : 'Beneficiaries you save after a transfer show up here'}
                  </Text>
                </View>
              ) : (
                <View style={[styles.groupCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
                  {visibleList.map((r, index) => (
                    <React.Fragment key={r.id}>
                      {index > 0 && <View style={[styles.rowDivider, { backgroundColor: palette.border }]} />}
                      <TouchableOpacity
                        onPress={() => pickRecipient(r)}
                        activeOpacity={0.7}
                        style={styles.savedRow}
                      >
                        <BankLogo name={r.bankName} bankCode={r.bankCode} size={38} />
                        <View style={styles.recipientInfo}>
                          <Text style={[styles.t3, { fontSize: 14, color: palette.text }]} numberOfLines={1}>
                            {r.name}
                          </Text>
                          <Text style={[styles.t3, { fontSize: 11, color: palette.textSecondary }]} numberOfLines={1}>
                            {r.bankName} • {r.accountNumber}
                          </Text>
                        </View>
                        {listTab === 'saved' ? (
                          <TouchableOpacity
                            onPress={() => handleRemoveSaved(r)}
                            hitSlop={10}
                            accessibilityLabel="Remove saved beneficiary"
                          >
                            <Trash2 size={18} color={palette.textSecondary} />
                          </TouchableOpacity>
                        ) : (
                          <ChevronRight size={18} color={palette.textSecondary} />
                        )}
                      </TouchableOpacity>
                    </React.Fragment>
                  ))}
                </View>
              )}
            </EnterSection>
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      {/* ───────────── REVIEW SHEET, FINGERPRINT & INLINE PIN ───────────── */}
      <SendSheet
        visible={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
          setAuthMode('review');
          setBioPrompting(false);
          setEnteredPin('');
          setPinError('');
        }}
        locked={submitting}
      >
        {authMode === 'fingerprint' ? (
          // ── Fingerprint confirmation card (when biometrics are available) ──
          <View style={styles.bioCard}>
            <Text style={[styles.t3, { fontSize: 13, color: hexToRgba(palette.text, 0.5), textAlign: 'center' }]}>
              You are sending
            </Text>
            <Text style={[styles.sheetAmount, { color: palette.text }]}>
              {fmtNgn(numericAmount)}
            </Text>
            {accountName && selectedBank ? (
              <Text
                style={[styles.t3, { fontSize: 12, color: palette.textSecondary, textAlign: 'center', marginTop: 4 }]}
                numberOfLines={1}
              >
                {accountName} • {shortBankName(selectedBank.name)}
              </Text>
            ) : null}

            <TouchableOpacity
              onPress={() => {
                haptics.tap();
                void triggerFingerprintAuth();
              }}
              disabled={submitting || bioPrompting}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Confirm transfer with fingerprint"
              style={[
                styles.bioOrb,
                {
                  backgroundColor: hexToRgba(palette.primary, 0.14),
                  borderColor: hexToRgba(palette.primary, 0.4),
                },
              ]}
            >
              {submitting || bioPrompting ? (
                <ActivityIndicator size="large" color={palette.primary} />
              ) : (
                <Fingerprint size={44} color={palette.primary} strokeWidth={1.6} />
              )}
            </TouchableOpacity>

            <Text style={[styles.t3, { fontSize: 15, color: palette.text, textAlign: 'center' }]}>
              {submitting ? 'Confirming transfer…' : 'Confirm with Fingerprint'}
            </Text>
            <Text
              style={[
                styles.t3,
                {
                  fontSize: 12,
                  color: pinError ? palette.error : palette.textSecondary,
                  textAlign: 'center',
                  lineHeight: 18,
                  marginTop: 4,
                  paddingHorizontal: 12,
                },
              ]}
            >
              {pinError || 'Tap the fingerprint icon above to authorize this transfer'}
            </Text>

            <TouchableOpacity
              onPress={() => {
                haptics.tap();
                setPinError('');
                setEnteredPin('');
                setAuthMode('pin');
              }}
              disabled={submitting}
              activeOpacity={0.75}
              style={[
                styles.usePinBtn,
                { backgroundColor: insetBg, borderColor: palette.border },
              ]}
            >
              <ShieldCheck size={15} color={palette.text} />
              <Text style={[styles.t3, { fontSize: 13, color: palette.text }]}>Use PIN instead</Text>
            </TouchableOpacity>
          </View>
        ) : authMode === 'pin' ? (
          // ── Inline PIN card inside the same sheet (fallback when fingerprint is unavailable or skipped) ──
          <>
            <Text style={[styles.t3, { fontSize: 13, color: hexToRgba(palette.text, 0.5), textAlign: 'center' }]}>
              You are sending
            </Text>
            <Text style={[styles.sheetAmount, { color: palette.text }]}>
              {fmtNgn(numericAmount)}
            </Text>
            {accountName && selectedBank ? (
              <Text
                style={[styles.t3, { fontSize: 12, color: palette.textSecondary, textAlign: 'center', marginBottom: 8, marginTop: 2 }]}
                numberOfLines={1}
              >
                {accountName} • {shortBankName(selectedBank.name)}
              </Text>
            ) : null}

            <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45), paddingHorizontal: 0, textAlign: 'center' }]}>
              Enter your security PIN
            </Text>

            <View style={styles.pinDotsRow} accessibilityLiveRegion="polite">
              {[0, 1, 2, 3].map((idx) => {
                const filled = idx < enteredPin.length;
                return (
                  <View
                    key={idx}
                    style={[
                      styles.pinDot,
                      {
                        borderColor: pinError ? palette.error : filled ? palette.primary : palette.border,
                        backgroundColor: filled ? palette.primary : 'transparent',
                      },
                    ]}
                  />
                );
              })}
            </View>

            <View style={styles.sheetErrorSlot} accessibilityLiveRegion="polite">
              {submitting ? (
                <Text style={[styles.t3, { fontSize: 12, color: palette.textSecondary, textAlign: 'center' }]}>
                  Confirming transfer…
                </Text>
              ) : pinError ? (
                <Text style={[styles.t3, { fontSize: 12, color: palette.error, textAlign: 'center' }]}>{pinError}</Text>
              ) : null}
            </View>

            <CustomNumericKeypad
              onPressDigit={handlePinDigit}
              onDelete={handlePinBackspace}
              disabled={submitting}
              onBiometricPress={bioReady ? handleBiometricInPin : undefined}
            />
          </>
        ) : (
          <>
            <Text style={[styles.t3, { fontSize: 13, color: hexToRgba(palette.text, 0.5), textAlign: 'center' }]}>
              You are sending
            </Text>
            <Text style={[styles.sheetAmount, { color: palette.text }]}>
              {fmtNgn(numericAmount)}
            </Text>
            <Text style={[styles.t3, styles.sheetWords, { fontSize: 12, color: palette.textSecondary }]}>
              {nairaInWords(numericAmount)}
            </Text>

            <View
              style={[
                styles.warning,
                {
                  backgroundColor: hexToRgba(palette.warning, 0.12),
                  borderColor: hexToRgba(palette.warning, 0.3),
                },
              ]}
            >
              <AlertTriangle size={20} color={palette.warning} />
              <Text style={[styles.t3, { fontSize: 12, lineHeight: 18, color: palette.text, flex: 1 }]}>
                Ensure you confirm all transaction details. Bank transfers are irreversible
              </Text>
            </View>

            <SummaryCard
              rows={[
                {
                  label: 'Bank name',
                  value: (
                    <View style={styles.bankValue}>
                      <Text style={[styles.sheetValue, { color: palette.text }]}>
                        {selectedBank ? shortBankName(selectedBank.name) : ''}
                      </Text>
                      {selectedBank ? <BankLogo name={selectedBank.name} bankCode={selectedBank.code} size={20} /> : null}
                    </View>
                  ),
                },
                { label: 'Account name', value: accountName || '' },
                { label: 'Account number', value: cleanAccount },
                { label: 'Exchange rate', value: `${fmtNgn(rateNGN)} / USDC` },
                ...(rateNGN > 0
                  ? [{ label: 'FX equivalent', value: `≈ $${estimatedUSDC.toFixed(2)} USDC` }]
                  : []),
                { label: 'Amount to send', value: fmtNgn(numericAmount) },
                { label: 'Fee', value: fmtNgn(activeFeeNGN) },
                { label: 'Total debit', value: fmtNgn(totalNGN), total: true },
              ]}
            />

            <View style={styles.toggleRow}>
              <Text style={[styles.t3, { color: palette.text, fontSize: 14 }]}>Save to beneficiaries</Text>
              <Switch
                value={saveBeneficiary}
                onValueChange={(val) => {
                  haptics.tap();
                  setSaveBeneficiary(val);
                }}
                trackColor={{ false: hexToRgba(palette.text, 0.16), true: palette.primary }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.sheetErrorSlot} accessibilityLiveRegion="polite">
              {pinError ? (
                <Text style={[styles.t3, { fontSize: 12, color: palette.error, textAlign: 'center' }]}>{pinError}</Text>
              ) : null}
            </View>

            <SwipeToSend
              label={bioReady ? 'Swipe to verify & send' : 'Swipe to send'}
              onComplete={handleSwipeComplete}
              loading={submitting}
            />
          </>
        )}
      </SendSheet>

      <BankPickerModal
        visible={bankPickerOpen}
        onClose={() => setBankPickerOpen(false)}
        banks={banks}
        banksLoading={banksLoading}
        selectedBankCode={bankCode || undefined}
        accountNumber={cleanAccount}
        onSelect={(b) => {
          prefilledKey.current = null;
          setBankCode(b.code);
        }}
      />

      <TransactionResultModal
        visible={result.visible}
        type={result.type}
        title={result.title}
        message={result.message}
        amount={result.amount}
        reference={result.reference}
        onClose={closeResult}
        onViewReceipt={() => {
          setResult((prev) => ({ ...prev, visible: false }));
          router.replace('/(tabs)/history');
        }}
      />

      <AppModal config={modal.config} onClose={modal.hide} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },

  progressRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 20, paddingBottom: 10 },
  progressSeg: { flex: 1, height: 12, justifyContent: 'center' },
  progressSegBar: { height: 3, borderRadius: 2 },

  // Step 1 – Amount (matches onchain.tsx)
  amountTop: { paddingHorizontal: 30, gap: 10, alignItems: 'center' },
  balancePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  amountWrap: { minHeight: 72, justifyContent: 'center', alignItems: 'center' },
  amountRow: { textAlign: 'center' },
  errorSlot: { alignSelf: 'stretch', height: 26, alignItems: 'center', justifyContent: 'center' },
  errorPill: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
  chipsRow: { flexDirection: 'row', gap: 8, justifyContent: 'center', flexWrap: 'wrap' },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  summary: { marginTop: 4 },
  bottom: { marginTop: 'auto', paddingHorizontal: 20, gap: 12 },

  // Step 2 – Recipient (matches onchain.tsx)
  t3: { fontFamily: TITLE3_FONT },
  recipientContent: { paddingHorizontal: 20, paddingTop: 4, gap: 16 },
  recipientAmount: { alignItems: 'center', paddingVertical: 8, gap: 4 },
  fieldHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  groupLabel: {
    fontFamily: TITLE3_FONT,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 1.1,
    paddingHorizontal: 4,
  },
  accountInputShell: {
    height: 56,
    borderRadius: 16,
    paddingLeft: 16,
    paddingRight: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  accountInputInner: {
    flex: 1,
    fontFamily: TITLE3_FONT,
    fontSize: 16,
    letterSpacing: 1.6,
    paddingVertical: 12,
  },
  inputActionBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pastePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  bankSelect: {
    height: 54,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  bankSelected: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  suggestions: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6, gap: 4 },
  suggestionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  nameBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  verifiedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  verifiedIconTile: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifiedCopy: {
    flex: 1,
    gap: 2,
  },

  primaryBtn: { height: 54, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  cardBtn: { marginTop: 2 },

  // Recent / Saved
  tabsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  tabs: { flexDirection: 'row', gap: 8 },
  tab: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  emptyWrap: { alignItems: 'center', paddingVertical: 28, gap: 6 },
  emptyTile: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  groupCard: { borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  rowDivider: { height: StyleSheet.hairlineWidth, marginLeft: 66 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  recipientInfo: { flex: 1, gap: 2 },

  // Review Sheet, Fingerprint & Inline PIN
  sheetAmount: {
    fontSize: 32,
    fontFamily: TITLE3_FONT,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    marginTop: 2,
  },
  sheetWords: { textAlign: 'center', marginTop: 2, marginBottom: 12 },
  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  bankValue: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sheetValue: { fontFamily: TITLE3_FONT, fontSize: 14 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  sheetErrorSlot: { minHeight: 20, justifyContent: 'center', marginBottom: 8 },
  pinDotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    marginTop: 14,
    marginBottom: 12,
  },
  pinDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5 },
  bioCard: {
    alignItems: 'center',
    paddingTop: 4,
    paddingBottom: 8,
  },
  bioOrb: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 22,
    marginBottom: 16,
  },
  usePinBtn: {
    marginTop: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 20,
    height: 46,
    borderRadius: 999,
    borderWidth: 1,
  },
});
