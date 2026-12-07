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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Inbox,
  RefreshCw,
  Trash2,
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
import { useAppModal } from '../../src/components/ui/AppModal';
import { TransactionResultModal } from '../../src/components/TransactionResultModal';
import { SendHeader } from '../../src/components/send/SendHeader';
import { SummaryCard } from '../../src/components/send/SummaryCard';
import { SendSheet } from '../../src/components/send/SendSheet';
import { SwipeToSend } from '../../src/components/send/SwipeToSend';
import { haptics } from '../../src/lib/haptics';
import { useSendAuth } from '../../src/hooks/useSendAuth';
import { EnterSection } from '../../src/lib/animations';
import { useChainsStore, calculateFiatFeeNGN } from '../../src/store/chains.store';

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
  const { balanceUSDC, rateNGN, resolveAccount, spendToBank } = useKudiWallet();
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

  // Review sheet & inline PIN (identical to onchain.tsx)
  const [sheetOpen, setSheetOpen] = useState(false);
  const [saveBeneficiary, setSaveBeneficiary] = useState(false);
  const [pinMode, setPinMode] = useState(false);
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
  const balanceNGN = numericBalance * rateNGN;
  const numericAmount = parseFloat(amount) || 0;
  const activeFeeNGN = calculateFiatFeeNGN(numericAmount, fees);
  const totalNGN = numericAmount + (numericAmount > 0 ? activeFeeNGN : 0);
  const baseFeeNGN = calculateFiatFeeNGN(balanceNGN, fees);
  const maxAmountNGN = Math.floor(Math.max(0, balanceNGN - baseFeeNGN) * 100) / 100;
  const estimatedUSDC = rateNGN > 0 ? numericAmount / rateNGN : 0;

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

  // ── Review sheet & inline PIN (identical to onchain.tsx) ──
  const handleOpenReview = () => {
    setSaveBeneficiary(false);
    setPinMode(false);
    setEnteredPin('');
    setPinError('');
    setSheetOpen(true);
  };

  const handleSwipeComplete = async () => {
    setPinError('');
    if (bioReady) {
      const bioPin = await authorize('Confirm transfer');
      if (bioPin) {
        // Biometric approved: send straight from the review sheet — no PIN step.
        await handleConfirmPin(bioPin);
        return;
      }
      // Cancelled / failed → fall through to the inline PIN pad.
    }
    // Show the PIN pad inside the review sheet instead of a second modal.
    setEnteredPin('');
    setPinMode(true);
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
        setPinError(res.message || 'Incorrect transaction PIN entered');
        return;
      }

      setPinMode(false);
      setEnteredPin('');
      setSheetOpen(false);
      await new Promise((r) => setTimeout(r, 300));

      if (res.success) {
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
        leading={
          <Image source={require('../../assets/logos/ngnc.png')} style={{ width: 26, height: 26, borderRadius: 13 }} />
        }
      />

      <View style={styles.progressRow}>
        {[1, 2].map((seg) => (
          <TouchableOpacity
            key={seg}
            style={styles.progressSeg}
            disabled={seg === 1 && step === 1}
            onPress={() => seg === 1 && step === 2 && setStep(1)}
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
              onPress={() => setStep(2)}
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
                onPress={() => setStep(1)}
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
                <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45), paddingHorizontal: 0 }]}>
                  Recipient Bank Account
                </Text>

                <TextInput
                  value={accountNumber}
                  onChangeText={(t) => {
                    prefilledKey.current = null;
                    setAccountNumber(t.replace(/\D/g, '').slice(0, 10));
                  }}
                  onFocus={() => setAccountFocused(true)}
                  onBlur={() => setAccountFocused(false)}
                  placeholder="Enter 10-digit account number"
                  placeholderTextColor={placeholder}
                  keyboardType="number-pad"
                  maxLength={10}
                  style={[
                    styles.input,
                    {
                      color: palette.text,
                      backgroundColor: insetBg,
                      borderColor: resolveError && accountComplete && selectedBank
                        ? palette.error
                        : accountFocused
                          ? palette.text
                          : palette.border,
                      borderWidth: accountFocused || (resolveError && accountComplete && selectedBank) ? 1.5 : 1,
                    },
                  ]}
                />

                <TouchableOpacity
                  onPress={() => setBankPickerOpen(true)}
                  activeOpacity={0.8}
                  style={[styles.bankSelect, { backgroundColor: insetBg, borderColor: palette.border }]}
                >
                  {selectedBank ? (
                    <View style={styles.bankSelected}>
                      <BankLogo name={selectedBank.name} bankCode={selectedBank.code} size={26} />
                      <Text style={[Typography.body, { color: palette.text, fontWeight: '600' }]} numberOfLines={1}>
                        {shortBankName(selectedBank.name)}
                      </Text>
                    </View>
                  ) : (
                    <Text style={[Typography.body, { color: placeholder, flex: 1 }]}>Select bank</Text>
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
                        <Text style={[Typography.bodyBold, { color: palette.text }]}>{shortBankName(b.name)}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}

                {isResolving ? (
                  <View style={[styles.nameBox, { backgroundColor: insetBg, borderColor: palette.border }]}>
                    <ActivityIndicator size="small" color={palette.textSecondary} />
                    <Text style={[Typography.body, { color: palette.textSecondary }]}>Verifying account…</Text>
                  </View>
                ) : accountName && !isPlaceholderName(accountName) && accountComplete && selectedBank ? (
                  <View
                    style={[
                      styles.nameBox,
                      {
                        backgroundColor: hexToRgba(palette.success, 0.12),
                        borderColor: isDark ? hexToRgba(palette.success, 0.35) : hexToRgba(palette.success, 0.25),
                      },
                    ]}
                  >
                    <CheckCircle2 size={18} color={palette.success} />
                    <Text style={[Typography.body, { color: palette.success, fontWeight: '700', flex: 1 }]} numberOfLines={2}>
                      {accountName}
                    </Text>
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
                    <Text style={[Typography.footnote, { color: palette.error, fontWeight: '600', flex: 1 }]}>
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
                            Typography.footnote,
                            { color: active ? readableInk(palette.primary) : palette.text, fontWeight: '600' },
                          ]}
                        >
                          {t === 'recent' ? 'Recent' : `Saved${savedBank.length > 0 ? ` · ${savedBank.length}` : ''}`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {list.length > RECENT_PREVIEW ? (
                  <TouchableOpacity onPress={() => setShowAll((s) => !s)} hitSlop={8}>
                    <Text style={[Typography.footnote, { color: palette.text, fontWeight: '600' }]}>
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
                  <Text style={[Typography.body, { color: palette.textSecondary }]}>
                    {listTab === 'recent' ? 'No recent recipients yet' : 'No saved beneficiaries yet'}
                  </Text>
                  <Text style={[Typography.footnote, { color: hexToRgba(palette.text, 0.4) }]}>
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
                          <Text style={[Typography.bodyBold, { color: palette.text }]} numberOfLines={1}>
                            {r.name}
                          </Text>
                          <Text style={[Typography.footnote, { color: palette.textSecondary }]} numberOfLines={1}>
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

      {/* ───────────── REVIEW SHEET & INLINE PIN (matches onchain.tsx) ───────────── */}
      <SendSheet
        visible={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
          setPinMode(false);
          setEnteredPin('');
          setPinError('');
        }}
        locked={submitting}
      >
        {pinMode ? (
          // ── Inline PIN pad inside the same sheet ──
          <>
            <Text style={[Typography.currencySub, { color: hexToRgba(palette.text, 0.45), textAlign: 'center' }]}>
              You are sending
            </Text>
            <Text style={[styles.sheetAmount, { color: palette.text }]}>
              {fmtNgn(numericAmount)}
            </Text>
            {accountName && selectedBank ? (
              <Text style={[Typography.footnote, { color: palette.textSecondary, textAlign: 'center', marginBottom: 6 }]} numberOfLines={1}>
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
                <Text style={[Typography.footnote, { color: palette.textSecondary, textAlign: 'center' }]}>
                  Confirming transfer…
                </Text>
              ) : pinError ? (
                <Text style={[Typography.footnote, { color: palette.error, textAlign: 'center' }]}>{pinError}</Text>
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
            <Text style={[Typography.currencySub, { color: hexToRgba(palette.text, 0.45), textAlign: 'center' }]}>
              You are sending
            </Text>
            <Text style={[styles.sheetAmount, { color: palette.text }]}>
              {fmtNgn(numericAmount)}
            </Text>
            <Text style={[Typography.currencySub, styles.sheetWords, { color: palette.textSecondary, fontFamily: Typography.currencySub.fontFamily }]}>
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
              <Text style={[Typography.body, { color: palette.text, flex: 1 }]}>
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
                { label: 'Amount to send', value: fmtNgn(numericAmount) },
                { label: 'Fee', value: fmtNgn(activeFeeNGN) },
                { label: 'Total debit', value: fmtNgn(totalNGN), total: true },
              ]}
            />

            <View style={styles.toggleRow}>
              <Text style={[Typography.bodyBold, { color: palette.text, fontSize: 15 }]}>Save to beneficiaries</Text>
              <Switch
                value={saveBeneficiary}
                onValueChange={setSaveBeneficiary}
                trackColor={{ false: hexToRgba(palette.text, 0.16), true: palette.primary }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.sheetErrorSlot} accessibilityLiveRegion="polite">
              {pinError ? (
                <Text style={[Typography.footnote, { color: palette.error, textAlign: 'center' }]}>{pinError}</Text>
              ) : null}
            </View>

            <SwipeToSend
              label="Swipe to send"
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
  recipientContent: { paddingHorizontal: 20, paddingTop: 4, gap: 16 },
  recipientAmount: { alignItems: 'center', paddingVertical: 8, gap: 4 },
  groupLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    paddingHorizontal: 4,
  },
  input: {
    height: 52,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 15,
    fontWeight: '500',
  },
  bankSelect: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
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
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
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

  // Review Sheet & Inline PIN (matches onchain.tsx)
  sheetAmount: {
    fontSize: 32,
    fontWeight: '700',
    fontFamily: Typography.currencySub.fontFamily,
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
  sheetValue: { fontSize: 14, fontWeight: '600' },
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
});
