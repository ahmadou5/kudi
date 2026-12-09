import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertTriangle, ArrowLeftRight, Fingerprint, ShieldCheck } from 'lucide-react-native';
import { useAppPalette, hexToRgba, mixColors } from '../../lib/theme';
import { Typography } from '../../constants/typography';
import { useKudiWallet } from '../../hooks/useKudiWallet';
import { useSendAuth } from '../../hooks/useSendAuth';
import { useAuthStore } from '../../store/auth.store';
import { haptics } from '../../lib/haptics';
import { EnterSection } from '../../lib/animations';
import { SendHeader } from './SendHeader';
import { AmountKeypad } from './AmountKeypad';
import { SummaryCard } from './SummaryCard';
import { SendSheet } from './SendSheet';
import { SwipeToSend } from './SwipeToSend';
import { CustomNumericKeypad } from '../ui/CustomNumericKeypad';
import { CurrencyLogo } from '../ui/CurrencyLogo';
import { TransactionResultModal } from '../TransactionResultModal';

const TITLE3_FONT = Typography.title3.fontFamily;
const MAX_AMOUNT_LENGTH = 9;

export type GlobalCurrency = 'USD' | 'GBP' | 'EUR';

const CURRENCY_META: Record<
  GlobalCurrency,
  {
    title: string;
    flag: string;
    symbol: string;
    railName: string;
    minAmount: number;
    quickAmounts: number[];
  }
> = {
  USD: {
    title: 'Send USD',
    flag: '🇺🇸',
    symbol: '$',
    railName: 'ACH / Fedwire',
    minAmount: 1,
    quickAmounts: [25, 100, 500],
  },
  GBP: {
    title: 'Send GBP',
    flag: '🇬🇧',
    symbol: '£',
    railName: 'UK Faster Payments',
    minAmount: 1,
    quickAmounts: [25, 100, 500],
  },
  EUR: {
    title: 'Send EUR',
    flag: '🇪🇺',
    symbol: '€',
    railName: 'SEPA Instant',
    minAmount: 1,
    quickAmounts: [25, 100, 500],
  },
};

const withCommas = (intPart: string) => intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

const formatSortCode = (raw: string) => {
  const digits = raw.replace(/\D/g, '').slice(0, 6);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
  return `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4)}`;
};

const formatIban = (raw: string) => {
  const clean = raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 34);
  return clean.replace(/(.{4})/g, '$1 ').trim();
};

export const GlobalSendFlow: React.FC<{ currency: GlobalCurrency }> = ({ currency }) => {
  const meta = CURRENCY_META[currency];
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const { balances, spendGlobalBank } = useKudiWallet();
  const { bioReady, authorize } = useSendAuth();

  const [step, setStep] = useState<1 | 2>(1);
  const [amount, setAmount] = useState('');

  // Rail-specific recipient fields
  const [recipientName, setRecipientName] = useState('');
  const [bankName, setBankName] = useState('');
  const [routingNumber, setRoutingNumber] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountType, setAccountType] = useState<'checking' | 'savings'>('checking');
  const [sortCode, setSortCode] = useState('');
  const [iban, setIban] = useState('');
  const [bic, setBic] = useState('');
  const [narration, setNarration] = useState('');

  // Review + Fingerprint / PIN sheet
  const [sheetOpen, setSheetOpen] = useState(false);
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

  const available = balances[currency] || 0;
  const numericAmount = parseFloat(amount) || 0;
  const fmtCurrency = (n: number) =>
    `${meta.symbol}${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const amountError = useMemo(() => {
    if (numericAmount > 0 && numericAmount < meta.minAmount) {
      return `Minimum transfer is ${meta.symbol}${meta.minAmount}`;
    }
    if (numericAmount > available + 1e-9) {
      return `Insufficient ${currency} balance — convert USDC first`;
    }
    return '';
  }, [numericAmount, available, currency, meta.minAmount, meta.symbol]);

  const canContinueAmount = numericAmount >= meta.minAmount && !amountError;

  const recipientReady = useMemo(() => {
    if (recipientName.trim().length < 2) return false;
    if (currency === 'USD') {
      return routingNumber.replace(/\D/g, '').length === 9 && accountNumber.replace(/\D/g, '').length >= 4;
    }
    if (currency === 'GBP') {
      return sortCode.replace(/\D/g, '').length === 6 && accountNumber.replace(/\D/g, '').length === 8;
    }
    const cleanIban = iban.replace(/\s+/g, '').toUpperCase();
    return cleanIban.length >= 15 && /^[A-Z]{2}[0-9A-Z]+$/.test(cleanIban);
  }, [currency, recipientName, routingNumber, accountNumber, sortCode, iban]);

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

  const handleBack = () => {
    if (step === 2) setStep(1);
    else router.back();
  };

  const handleOpenReview = () => {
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
      const bioPin = await authorize(`Confirm ${currency} transfer`);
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
    setEnteredPin('');
    setAuthMode('pin');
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

  const handleConfirmPin = async (pin: string) => {
    if (pin.length < 4) {
      setPinError('Please enter your 4-digit PIN');
      return;
    }
    setSubmitting(true);
    setPinError('');

    const res = await spendGlobalBank({
      currency,
      amount: numericAmount,
      recipientName: recipientName.trim(),
      routingNumber: currency === 'USD' ? routingNumber.replace(/\D/g, '') : undefined,
      accountNumber: currency === 'USD' || currency === 'GBP' ? accountNumber.replace(/\D/g, '') : undefined,
      accountType: currency === 'USD' ? accountType : undefined,
      bankName: bankName.trim() || undefined,
      sortCode: currency === 'GBP' ? sortCode.replace(/\D/g, '') : undefined,
      iban: currency === 'EUR' ? iban.replace(/\s+/g, '').toUpperCase() : undefined,
      bic: currency === 'EUR' && bic.trim() ? bic.trim().toUpperCase() : undefined,
      narration: narration.trim() || undefined,
      pin,
    });

    setSubmitting(false);

    if (!res.success && (res.code === 'INVALID_PIN' || /pin/i.test(res.message || ''))) {
      setEnteredPin('');
      setAuthMode('pin');
      setPinError(res.message || 'Incorrect transaction PIN');
      return;
    }

    setAuthMode('review');
    setEnteredPin('');
    setSheetOpen(false);
    await new Promise((r) => setTimeout(r, 250));

    if (res.success) {
      if (useAuthStore.getState().pin !== pin) {
        void useAuthStore.getState().cacheLocalPin(pin);
      }
      const isPending = res.status === 'pending';
      setResult({
        visible: true,
        type: isPending ? 'pending' : 'success',
        title: isPending ? `${currency} Transfer Submitted` : `${currency} Transfer Sent`,
        message: `${fmtCurrency(numericAmount)} to ${recipientName.trim()} via ${meta.railName}.`,
        amount: fmtCurrency(numericAmount),
        reference: res.reference,
      });
    } else {
      setResult({
        visible: true,
        type: 'failed',
        title: 'Transfer Failed',
        message: res.message || `Could not complete ${currency} transfer.`,
        amount: fmtCurrency(numericAmount),
      });
    }
  };

  const [intPart, decPart] = amount.split('.');
  const hasAmount = amount.length > 0;
  const insetBg = mixColors(palette.bg, palette.text, 0.04);
  const ctaBg = (enabled: boolean) => (enabled ? palette.text : hexToRgba(palette.text, 0.12));
  const ctaText = (enabled: boolean) => (enabled ? palette.bg : hexToRgba(palette.text, 0.38));
  const placeholder = hexToRgba(palette.text, 0.38);

  const amountDisplay = (
    <Text style={styles.amountRow}>
      <Text style={{ color: palette.text, fontFamily: TITLE3_FONT, fontSize: 40 }}>{meta.symbol}</Text>
      {hasAmount ? (
        <>
          <Text style={{ color: palette.text, fontFamily: TITLE3_FONT, fontSize: 43 }}>
            {withCommas(intPart || '0')}
          </Text>
          {decPart !== undefined ? (
            <Text style={{ color: palette.text, fontFamily: TITLE3_FONT, fontSize: 35 }}>.{decPart}</Text>
          ) : null}
        </>
      ) : (
        <Text style={{ color: hexToRgba(palette.text, 0.35), fontFamily: TITLE3_FONT, fontSize: 48 }}>0.00</Text>
      )}
    </Text>
  );

  return (
    <View style={[styles.container, { backgroundColor: palette.bg }]}>
      <SendHeader
        title={meta.title}
        onBack={handleBack}
        leading={<CurrencyLogo currency={currency} size={26} />}
      />

      <View style={styles.progressRow}>
        {[1, 2].map((seg) => (
          <TouchableOpacity
            key={seg}
            style={styles.progressSeg}
            disabled={seg === 1 && step === 1}
            onPress={() => seg === 1 && step === 2 && setStep(1)}
            activeOpacity={0.7}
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
        <View style={styles.flex}>
          <View style={styles.amountTop}>
            <EnterSection index={0}>
              <View style={[styles.balancePill, { borderColor: palette.border, backgroundColor: insetBg }]}>
                <Text style={[styles.t3, { fontSize: 13, color: hexToRgba(palette.text, 0.5) }]}>
                  {currency} Balance
                </Text>
                <Text style={[styles.t3, { fontSize: 13, color: palette.text }]}>
                  {fmtCurrency(available)}
                </Text>
              </View>
            </EnterSection>

            {available <= 0 && (
              <TouchableOpacity
                onPress={() => router.push({ pathname: '/convert', params: { from: 'USDC', to: currency } })}
                activeOpacity={0.8}
                style={[
                  styles.convertHint,
                  { backgroundColor: hexToRgba(palette.primary, 0.12), borderColor: hexToRgba(palette.primary, 0.32) },
                ]}
              >
                <ArrowLeftRight size={14} color={palette.primary} />
                <Text style={[styles.t3, { fontSize: 12, color: palette.primary }]}>
                  Convert USDC to {currency} first
                </Text>
              </TouchableOpacity>
            )}

            <EnterSection index={1}>
              <View style={styles.amountWrap}>{amountDisplay}</View>
            </EnterSection>

            <View style={{ minHeight: 20, justifyContent: 'center' }}>
              {amountError && hasAmount ? (
                <Text style={[styles.t3, { fontSize: 11, color: palette.error, textAlign: 'center' }]}>
                  {amountError}
                </Text>
              ) : null}
            </View>

            <EnterSection index={2}>
              <View style={styles.chipsRow}>
                {meta.quickAmounts.map((v) => {
                  const active = numericAmount === v;
                  return (
                    <TouchableOpacity
                      key={v}
                      onPress={() => {
                        haptics.tap();
                        setAmount(String(v));
                      }}
                      style={[
                        styles.chip,
                        {
                          borderColor: active ? palette.text : palette.border,
                          backgroundColor: active ? palette.text : insetBg,
                        },
                      ]}
                    >
                      <Text style={[styles.t3, { fontSize: 12, color: active ? palette.bg : palette.text }]}>
                        {meta.symbol}{v}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                <TouchableOpacity
                  onPress={() => {
                    haptics.tap();
                    setAmount(available > 0 ? String(available) : '');
                  }}
                  style={[styles.chip, { borderColor: palette.border, backgroundColor: insetBg }]}
                >
                  <Text style={[styles.t3, { fontSize: 12, color: palette.text }]}>Max</Text>
                </TouchableOpacity>
              </View>
            </EnterSection>

            <EnterSection index={3} style={{ alignSelf: 'stretch' }}>
              <SummaryCard
                style={{ marginTop: 4 }}
                rows={[
                  { label: 'Payment rail', value: meta.railName },
                  { label: 'Total debit', value: fmtCurrency(numericAmount), total: true },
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
              <Text style={[styles.t3, { fontSize: 15, color: ctaText(canContinueAmount) }]}>Continue</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={[styles.recipientContent, { paddingBottom: insets.bottom + 40 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <TouchableOpacity onPress={() => setStep(1)} activeOpacity={0.7} style={styles.recipientAmount}>
              {amountDisplay}
              <Text style={[styles.t3, { fontSize: 12, color: hexToRgba(palette.text, 0.4) }]}>
                Tap to edit amount · {meta.railName}
              </Text>
            </TouchableOpacity>

            <View style={{ gap: 12 }}>
              <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45) }]}>
                RECIPIENT DETAILS ({meta.railName})
              </Text>

              <TextInput
                value={recipientName}
                onChangeText={setRecipientName}
                placeholder="Recipient full name"
                placeholderTextColor={placeholder}
                autoCapitalize="words"
                style={[styles.input, { color: palette.text, backgroundColor: insetBg, borderColor: palette.border }]}
              />

              {currency === 'USD' && (
                <>
                  <TextInput
                    value={routingNumber}
                    onChangeText={(t) => setRoutingNumber(t.replace(/\D/g, '').slice(0, 9))}
                    placeholder="9-digit ABA routing number"
                    placeholderTextColor={placeholder}
                    keyboardType="number-pad"
                    maxLength={9}
                    style={[styles.input, { color: palette.text, backgroundColor: insetBg, borderColor: palette.border, letterSpacing: 1.2 }]}
                  />
                  <TextInput
                    value={accountNumber}
                    onChangeText={(t) => setAccountNumber(t.replace(/\D/g, '').slice(0, 17))}
                    placeholder="US bank account number"
                    placeholderTextColor={placeholder}
                    keyboardType="number-pad"
                    style={[styles.input, { color: palette.text, backgroundColor: insetBg, borderColor: palette.border, letterSpacing: 1.2 }]}
                  />
                  <View style={styles.toggleChips}>
                    {(['checking', 'savings'] as const).map((t) => {
                      const active = accountType === t;
                      return (
                        <TouchableOpacity
                          key={t}
                          onPress={() => {
                            haptics.tap();
                            setAccountType(t);
                          }}
                          style={[
                            styles.typeChip,
                            {
                              backgroundColor: active ? palette.text : insetBg,
                              borderColor: active ? palette.text : palette.border,
                            },
                          ]}
                        >
                          <Text style={[styles.t3, { fontSize: 12, color: active ? palette.bg : palette.text }]}>
                            {t === 'checking' ? 'Checking' : 'Savings'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <TextInput
                    value={bankName}
                    onChangeText={setBankName}
                    placeholder="Bank name (optional)"
                    placeholderTextColor={placeholder}
                    style={[styles.input, { color: palette.text, backgroundColor: insetBg, borderColor: palette.border }]}
                  />
                </>
              )}

              {currency === 'GBP' && (
                <>
                  <TextInput
                    value={sortCode}
                    onChangeText={(t) => setSortCode(formatSortCode(t))}
                    placeholder="Sort code (XX-XX-XX)"
                    placeholderTextColor={placeholder}
                    keyboardType="number-pad"
                    maxLength={8}
                    style={[styles.input, { color: palette.text, backgroundColor: insetBg, borderColor: palette.border, letterSpacing: 1.4 }]}
                  />
                  <TextInput
                    value={accountNumber}
                    onChangeText={(t) => setAccountNumber(t.replace(/\D/g, '').slice(0, 8))}
                    placeholder="8-digit UK account number"
                    placeholderTextColor={placeholder}
                    keyboardType="number-pad"
                    maxLength={8}
                    style={[styles.input, { color: palette.text, backgroundColor: insetBg, borderColor: palette.border, letterSpacing: 1.4 }]}
                  />
                </>
              )}

              {currency === 'EUR' && (
                <>
                  <TextInput
                    value={iban}
                    onChangeText={(t) => setIban(formatIban(t))}
                    placeholder="IBAN (e.g. DE89 3704 0044...)"
                    placeholderTextColor={placeholder}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    style={[styles.input, { color: palette.text, backgroundColor: insetBg, borderColor: palette.border, letterSpacing: 1 }]}
                  />
                  <TextInput
                    value={bic}
                    onChangeText={(t) => setBic(t.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 11))}
                    placeholder="BIC / SWIFT (optional)"
                    placeholderTextColor={placeholder}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    style={[styles.input, { color: palette.text, backgroundColor: insetBg, borderColor: palette.border }]}
                  />
                </>
              )}

              <TextInput
                value={narration}
                onChangeText={setNarration}
                placeholder="Payment reference (optional)"
                placeholderTextColor={placeholder}
                style={[styles.input, { color: palette.text, backgroundColor: insetBg, borderColor: palette.border }]}
              />
            </View>

            <TouchableOpacity
              disabled={!recipientReady}
              onPress={handleOpenReview}
              activeOpacity={0.85}
              style={[styles.primaryBtn, { backgroundColor: ctaBg(recipientReady), marginTop: 8 }]}
            >
              <Text style={[styles.t3, { fontSize: 15, color: ctaText(recipientReady) }]}>Review Transfer</Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      {/* REVIEW + FINGERPRINT + PIN SHEET */}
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
          <View style={styles.bioCard}>
            <Text style={[styles.t3, { fontSize: 13, color: hexToRgba(palette.text, 0.5), textAlign: 'center' }]}>
              You are sending
            </Text>
            <Text style={[styles.sheetAmount, { color: palette.text }]}>{fmtCurrency(numericAmount)}</Text>
            <Text style={[styles.t3, { fontSize: 12, color: palette.textSecondary, textAlign: 'center', marginTop: 4 }]} numberOfLines={1}>
              {recipientName.trim()} • {meta.railName}
            </Text>

            <TouchableOpacity
              onPress={() => void triggerFingerprintAuth()}
              disabled={submitting || bioPrompting}
              style={[
                styles.bioOrb,
                { backgroundColor: hexToRgba(palette.primary, 0.14), borderColor: hexToRgba(palette.primary, 0.4) },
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
                { fontSize: 12, color: pinError ? palette.error : palette.textSecondary, textAlign: 'center', marginTop: 4 },
              ]}
            >
              {pinError || 'Tap the fingerprint icon above to authorize'}
            </Text>

            <TouchableOpacity
              onPress={() => {
                haptics.tap();
                setPinError('');
                setEnteredPin('');
                setAuthMode('pin');
              }}
              style={[styles.usePinBtn, { backgroundColor: insetBg, borderColor: palette.border }]}
            >
              <ShieldCheck size={15} color={palette.text} />
              <Text style={[styles.t3, { fontSize: 13, color: palette.text }]}>Use PIN instead</Text>
            </TouchableOpacity>
          </View>
        ) : authMode === 'pin' ? (
          <>
            <Text style={[styles.t3, { fontSize: 13, color: hexToRgba(palette.text, 0.5), textAlign: 'center' }]}>
              You are sending
            </Text>
            <Text style={[styles.sheetAmount, { color: palette.text }]}>{fmtCurrency(numericAmount)}</Text>
            <Text style={[styles.t3, { fontSize: 12, color: palette.textSecondary, textAlign: 'center', marginBottom: 8 }]} numberOfLines={1}>
              {recipientName.trim()} • {meta.railName}
            </Text>
            <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45), textAlign: 'center' }]}>
              ENTER YOUR SECURITY PIN
            </Text>
            <View style={styles.pinDotsRow}>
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
            <View style={styles.sheetErrorSlot}>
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
              onBiometricPress={bioReady ? () => void triggerFingerprintAuth() : undefined}
            />
          </>
        ) : (
          <>
            <Text style={[styles.t3, { fontSize: 13, color: hexToRgba(palette.text, 0.5), textAlign: 'center' }]}>
              You are sending
            </Text>
            <Text style={[styles.sheetAmount, { color: palette.text }]}>{fmtCurrency(numericAmount)}</Text>

            <View
              style={[
                styles.warning,
                { backgroundColor: hexToRgba(palette.warning, 0.12), borderColor: hexToRgba(palette.warning, 0.3) },
              ]}
            >
              <AlertTriangle size={18} color={palette.warning} />
              <Text style={[styles.t3, { fontSize: 12, lineHeight: 18, color: palette.text, flex: 1 }]}>
                Double-check all recipient bank details. International transfers cannot be reversed.
              </Text>
            </View>

            <SummaryCard
              rows={[
                { label: 'Recipient', value: recipientName.trim() },
                { label: 'Rail', value: meta.railName },
                ...(currency === 'USD'
                  ? [
                      { label: 'Routing (ABA)', value: routingNumber },
                      { label: 'Account', value: accountNumber },
                    ]
                  : currency === 'GBP'
                    ? [
                        { label: 'Sort Code', value: sortCode },
                        { label: 'Account', value: accountNumber },
                      ]
                    : [
                        { label: 'IBAN', value: iban },
                        ...(bic ? [{ label: 'BIC / SWIFT', value: bic }] : []),
                      ]),
                { label: 'Total debit', value: fmtCurrency(numericAmount), total: true },
              ]}
            />

            <View style={styles.sheetErrorSlot} />
            <SwipeToSend
              label={bioReady ? 'Swipe to verify & send' : 'Swipe to send'}
              onComplete={handleSwipeComplete}
              loading={submitting}
            />
          </>
        )}
      </SendSheet>

      <TransactionResultModal
        visible={result.visible}
        type={result.type}
        title={result.title}
        message={result.message}
        amount={result.amount}
        reference={result.reference}
        onClose={() => {
          setResult((prev) => ({ ...prev, visible: false }));
          router.replace('/(tabs)');
        }}
        onViewReceipt={() => {
          setResult((prev) => ({ ...prev, visible: false }));
          router.replace('/(tabs)/history');
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  t3: { fontFamily: TITLE3_FONT },
  progressRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 20, paddingBottom: 10 },
  progressSeg: { flex: 1, height: 12, justifyContent: 'center' },
  progressSegBar: { height: 3, borderRadius: 2 },
  amountTop: { paddingHorizontal: 28, gap: 10, alignItems: 'center' },
  balancePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  convertHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  amountWrap: { minHeight: 72, justifyContent: 'center', alignItems: 'center' },
  amountRow: { textAlign: 'center' },
  chipsRow: { flexDirection: 'row', gap: 8, justifyContent: 'center', flexWrap: 'wrap' },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  bottom: { marginTop: 'auto', paddingHorizontal: 20, gap: 12 },
  primaryBtn: { height: 54, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  recipientContent: { paddingHorizontal: 20, paddingTop: 4, gap: 16 },
  recipientAmount: { alignItems: 'center', paddingVertical: 8, gap: 4 },
  groupLabel: { fontFamily: TITLE3_FONT, fontSize: 11, letterSpacing: 1.1 },
  input: {
    height: 54,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    fontFamily: TITLE3_FONT,
    fontSize: 14,
  },
  toggleChips: { flexDirection: 'row', gap: 10 },
  typeChip: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetAmount: {
    fontSize: 32,
    fontFamily: TITLE3_FONT,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 10,
  },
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
  sheetErrorSlot: { minHeight: 18, justifyContent: 'center', marginVertical: 6 },
  pinDotsRow: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginTop: 14, marginBottom: 12 },
  pinDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5 },
  bioCard: { alignItems: 'center', paddingTop: 4, paddingBottom: 8 },
  bioOrb: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    marginBottom: 16,
  },
  usePinBtn: {
    marginTop: 18,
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

