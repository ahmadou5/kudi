import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowDownUp, ArrowLeft, CheckCircle2, AlertCircle, Fingerprint, ShieldCheck } from 'lucide-react-native';
import { useAppPalette, hexToRgba, mixColors } from '../src/lib/theme';
import { Typography } from '../src/constants/typography';
import { Spacing } from '../src/constants/spacing';
import { useKudiWallet } from '../src/hooks/useKudiWallet';
import { useSendAuth } from '../src/hooks/useSendAuth';
import { useAuthStore } from '../src/store/auth.store';
import { sdk } from '../src/lib/sdk';
import { haptics } from '../src/lib/haptics';
import { EnterSection } from '../src/lib/animations';
import { CurrencyLogo } from '../src/components/ui/CurrencyLogo';
import { SendSheet } from '../src/components/send/SendSheet';
import { SummaryCard } from '../src/components/send/SummaryCard';
import { CustomNumericKeypad } from '../src/components/ui/CustomNumericKeypad';

type AssetCode = 'USDC' | 'USD' | 'GBP' | 'EUR' | 'NGN';

const TITLE3_FONT = Typography.title3.fontFamily;

const ASSETS: Array<{ code: AssetCode; flag: string; symbol: string; name: string }> = [
  { code: 'USDC', flag: '⚡', symbol: '$', name: 'USDC' },
  { code: 'USD', flag: '🇺🇸', symbol: '$', name: 'US Dollar' },
  { code: 'GBP', flag: '🇬🇧', symbol: '£', name: 'British Pound' },
  { code: 'EUR', flag: '🇪🇺', symbol: '€', name: 'Euro' },
  { code: 'NGN', flag: '🇳🇬', symbol: '₦', name: 'Naira' },
];

const getMeta = (code: AssetCode) => ASSETS.find((a) => a.code === code) || ASSETS[0];

export default function ConvertScreen() {
  const palette = useAppPalette();
  const params = useLocalSearchParams<{ from?: string; to?: string }>();
  const { balances, fxRates, convertCurrency } = useKudiWallet();
  const { bioReady, authorize } = useSendAuth();
  const user = useAuthStore((s) => s.user);
  const localHasPin = useAuthStore((s) => s.hasPin);
  const accountHasPin = localHasPin || user?.hasPin === true;

  const initialFrom = (['USDC', 'USD', 'GBP', 'EUR', 'NGN'].includes(String(params.from || '').toUpperCase())
    ? String(params.from).toUpperCase()
    : 'USDC') as AssetCode;
  const initialTo = (['USDC', 'USD', 'GBP', 'EUR', 'NGN'].includes(String(params.to || '').toUpperCase()) &&
  String(params.to).toUpperCase() !== initialFrom
    ? String(params.to).toUpperCase()
    : initialFrom === 'USDC'
      ? 'USD'
      : 'USDC') as AssetCode;

  const [fromAsset, setFromAsset] = useState<AssetCode>(initialFrom);
  const [toAsset, setToAsset] = useState<AssetCode>(initialTo);
  const [amountText, setAmountText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Review + PIN / biometric confirmation sheet state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'review' | 'fingerprint' | 'pin'>('review');
  const [bioPrompting, setBioPrompting] = useState(false);
  const [enteredPin, setEnteredPin] = useState('');
  const [pinError, setPinError] = useState('');

  const fromMeta = getMeta(fromAsset);
  const toMeta = getMeta(toAsset);
  const availableFrom = balances[fromAsset] || 0;
  const numericAmount = parseFloat(amountText) || 0;

  const crossRate = useMemo(() => {
    const rFrom = fxRates[fromAsset] || 1;
    const rTo = fxRates[toAsset] || 1;
    return rTo / rFrom;
  }, [fxRates, fromAsset, toAsset]);

  const receivedAmount = useMemo(() => {
    if (!(numericAmount > 0)) return 0;
    return Math.round(numericAmount * crossRate * 100) / 100;
  }, [numericAmount, crossRate]);

  const insufficient = numericAmount > availableFrom + 1e-9;
  const canConvert = numericAmount > 0 && !insufficient && !submitting && fromAsset !== toAsset;

  const handleSwapDirection = () => {
    haptics.tap();
    setFromAsset(toAsset);
    setToAsset(fromAsset);
    setAmountText('');
    setError(null);
    setSuccessMsg(null);
  };

  const handleSelectFrom = (code: AssetCode) => {
    haptics.tap();
    if (code === toAsset) setToAsset(fromAsset);
    setFromAsset(code);
    setError(null);
    setSuccessMsg(null);
  };

  const handleSelectTo = (code: AssetCode) => {
    haptics.tap();
    if (code === fromAsset) setFromAsset(toAsset);
    setToAsset(code);
    setError(null);
    setSuccessMsg(null);
  };

  const handleQuickPct = (pct: number) => {
    haptics.tap();
    if (!(availableFrom > 0)) return;
    const val = Math.floor(availableFrom * pct * 100) / 100;
    setAmountText(val > 0 ? String(val) : '');
    setError(null);
  };

  const handleOpenReview = () => {
    if (!canConvert) return;
    haptics.tap();
    setError(null);
    setSuccessMsg(null);
    setAuthMode('review');
    setBioPrompting(false);
    setEnteredPin('');
    setPinError('');
    setSheetOpen(true);
  };

  const closeSheet = () => {
    if (submitting) return;
    setSheetOpen(false);
    setAuthMode('review');
    setBioPrompting(false);
    setEnteredPin('');
    setPinError('');
  };

  const executeConversionWithPin = async (pin: string) => {
    if (pin.length < 4) {
      setPinError('Please enter your complete 4-digit PIN');
      return;
    }
    if (!user?.id) {
      setPinError('Please sign in again to convert funds.');
      return;
    }

    setSubmitting(true);
    setPinError('');
    try {
      const verifyRes: any = await sdk.verifyPin(user.id, pin);
      if (!verifyRes?.success || verifyRes?.data?.verified === false) {
        haptics.notify('error');
        setSubmitting(false);
        setEnteredPin('');
        setAuthMode('pin');
        setPinError(verifyRes?.error?.message || verifyRes?.message || 'Incorrect transaction PIN');
        return;
      }

      if (useAuthStore.getState().pin !== pin) {
        void useAuthStore.getState().cacheLocalPin(pin);
      }

      const res = await convertCurrency(fromAsset, toAsset, numericAmount, pin);
      setSubmitting(false);

      if (!res.success) {
        haptics.notify('error');
        setSheetOpen(false);
        setAuthMode('review');
        setEnteredPin('');
        setError(res.message || 'Could not complete conversion');
        return;
      }

      haptics.notify('success');
      setSheetOpen(false);
      setAuthMode('review');
      setEnteredPin('');
      setSuccessMsg(
        `Converted ${fromMeta.symbol}${numericAmount.toFixed(2)} ${fromAsset} → ${toMeta.symbol}${(res.toAmount ?? receivedAmount).toFixed(2)} ${toAsset}`
      );
      setAmountText('');
    } catch (err: any) {
      haptics.notify('error');
      setSubmitting(false);
      setEnteredPin('');
      setPinError(err?.message || 'Could not verify PIN. Please check your connection.');
    }
  };

  const triggerFingerprintAuth = async () => {
    if (submitting || bioPrompting) return;
    setPinError('');
    setBioPrompting(true);
    try {
      const bioPin = await authorize(`Confirm ${fromAsset} → ${toAsset} conversion`);
      if (bioPin) {
        await executeConversionWithPin(bioPin);
        return;
      }
      setPinError('Biometrics not verified. Try again or use your PIN.');
    } finally {
      setBioPrompting(false);
    }
  };

  const handleConfirmReview = async () => {
    haptics.impact('medium');
    setPinError('');
    if (!accountHasPin) {
      setSheetOpen(false);
      router.push('/settings/set-pin');
      return;
    }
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
    if (next.length === 4) {
      void executeConversionWithPin(next);
    }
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
      const bioPin = await authorize(`Confirm ${fromAsset} → ${toAsset} conversion`);
      if (bioPin) await executeConversionWithPin(bioPin);
    })();
  };

  const insetBg = mixColors(palette.bg, palette.text, 0.04);
  const rateText = `1 ${fromAsset} ≈ ${crossRate >= 10 ? crossRate.toFixed(2) : crossRate.toFixed(4)} ${toAsset}`;

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.bg }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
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
        <Text style={[Typography.title2, { color: palette.text, flex: 1 }]}>Convert</Text>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {/* FROM CARD */}
          <EnterSection index={0}>
            <View style={[styles.box, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <View style={styles.boxHeader}>
                <Text style={[styles.t3, { fontSize: 11, color: hexToRgba(palette.text, 0.48), letterSpacing: 1 }]}>
                  FROM
                </Text>
                <Text style={[styles.t3, { fontSize: 11, color: palette.textSecondary }]}>
                  Available: {fromMeta.symbol}{availableFrom.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {fromAsset}
                </Text>
              </View>

              <View style={styles.chipRow}>
                {ASSETS.map((a) => {
                  const active = a.code === fromAsset;
                  return (
                    <Pressable
                      key={a.code}
                      onPress={() => handleSelectFrom(a.code)}
                      style={[
                        styles.assetChip,
                        {
                          backgroundColor: active ? palette.text : insetBg,
                          borderColor: active ? palette.text : palette.border,
                        },
                      ]}
                    >
                      <CurrencyLogo currency={a.code} size={16} />
                      <Text style={[styles.t3, { fontSize: 11, color: active ? palette.bg : palette.text }]}>
                        {a.code}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={[styles.amountRow, { backgroundColor: insetBg, borderColor: insufficient ? palette.error : palette.border }]}>
                <Text style={[styles.t3, { fontSize: 22, color: palette.textSecondary }]}>{fromMeta.symbol}</Text>
                <TextInput
                  value={amountText}
                  onChangeText={(t) => {
                    setAmountText(t.replace(/[^0-9.]/g, ''));
                    if (error) setError(null);
                    if (successMsg) setSuccessMsg(null);
                  }}
                  placeholder="0.00"
                  placeholderTextColor={hexToRgba(palette.text, 0.3)}
                  keyboardType="decimal-pad"
                  style={[styles.amountInput, { color: palette.text }]}
                />
              </View>

              <View style={styles.pctRow}>
                {[
                  { label: '25%', val: 0.25 },
                  { label: '50%', val: 0.5 },
                  { label: 'Max', val: 1 },
                ].map((p) => (
                  <Pressable
                    key={p.label}
                    onPress={() => handleQuickPct(p.val)}
                    style={[styles.pctChip, { backgroundColor: insetBg, borderColor: palette.border }]}
                  >
                    <Text style={[styles.t3, { fontSize: 11, color: palette.text }]}>{p.label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </EnterSection>

          {/* SWAP BUTTON */}
          <View style={styles.swapWrap}>
            <Pressable
              onPress={handleSwapDirection}
              accessibilityRole="button"
              accessibilityLabel="Swap currencies"
              style={({ pressed }) => [
                styles.swapBtn,
                { backgroundColor: palette.text, borderColor: palette.bg },
                pressed && { opacity: 0.8 },
              ]}
            >
              <ArrowDownUp size={18} color={palette.bg} />
            </Pressable>
          </View>

          {/* TO CARD */}
          <EnterSection index={1}>
            <View style={[styles.box, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <View style={styles.boxHeader}>
                <Text style={[styles.t3, { fontSize: 11, color: hexToRgba(palette.text, 0.48), letterSpacing: 1 }]}>
                  TO
                </Text>
                <Text style={[styles.t3, { fontSize: 11, color: palette.textSecondary }]}>
                  Balance: {toMeta.symbol}{(balances[toAsset] || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {toAsset}
                </Text>
              </View>

              <View style={styles.chipRow}>
                {ASSETS.map((a) => {
                  const active = a.code === toAsset;
                  return (
                    <Pressable
                      key={a.code}
                      onPress={() => handleSelectTo(a.code)}
                      style={[
                        styles.assetChip,
                        {
                          backgroundColor: active ? palette.text : insetBg,
                          borderColor: active ? palette.text : palette.border,
                        },
                      ]}
                    >
                      <CurrencyLogo currency={a.code} size={16} />
                      <Text style={[styles.t3, { fontSize: 11, color: active ? palette.bg : palette.text }]}>
                        {a.code}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={[styles.receiveDisplay, { backgroundColor: insetBg, borderColor: palette.border }]}>
                <Text style={[styles.t3, { fontSize: 24, color: receivedAmount > 0 ? palette.success : hexToRgba(palette.text, 0.35) }]}>
                  {toMeta.symbol}
                  {receivedAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </Text>
                <Text style={[styles.t3, { fontSize: 12, color: palette.textSecondary }]}>{toAsset}</Text>
              </View>

              <Text style={[styles.t3, { fontSize: 11, color: palette.textSecondary }]}>
                Indicative rate: {rateText} · Settles at live engine rate
              </Text>
            </View>
          </EnterSection>

          {(insufficient || error) && (
            <View style={[styles.banner, { backgroundColor: hexToRgba(palette.error, 0.12), borderColor: hexToRgba(palette.error, 0.32) }]}>
              <AlertCircle size={16} color={palette.error} />
              <Text style={[styles.t3, { fontSize: 12, color: palette.error, flex: 1 }]}>
                {insufficient ? `Insufficient ${fromAsset} balance` : error}
              </Text>
            </View>
          )}

          {successMsg && (
            <View style={[styles.banner, { backgroundColor: hexToRgba(palette.success, 0.12), borderColor: hexToRgba(palette.success, 0.32) }]}>
              <CheckCircle2 size={16} color={palette.success} />
              <Text style={[styles.t3, { fontSize: 12, color: palette.success, flex: 1 }]}>
                {successMsg}
              </Text>
            </View>
          )}

          <Pressable
            onPress={handleOpenReview}
            disabled={!canConvert}
            style={({ pressed }) => [
              styles.ctaBtn,
              { backgroundColor: canConvert ? palette.text : hexToRgba(palette.text, 0.14) },
              pressed && canConvert && { opacity: 0.85 },
            ]}
          >
            {submitting ? (
              <ActivityIndicator size="small" color={palette.bg} />
            ) : (
              <Text style={[styles.t3, { fontSize: 15, color: canConvert ? palette.bg : hexToRgba(palette.text, 0.38) }]}>
                Review Conversion
              </Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Review & PIN / Biometric Confirmation Sheet */}
      <SendSheet visible={sheetOpen} onClose={closeSheet} locked={submitting}>
        {authMode === 'fingerprint' ? (
          <View style={styles.bioCard}>
            <Text style={[styles.t3, { fontSize: 13, color: hexToRgba(palette.text, 0.5), textAlign: 'center' }]}>
              Converting {fromMeta.symbol}{numericAmount.toFixed(2)} {fromAsset}
            </Text>
            <Text style={[styles.sheetAmount, { color: palette.text }]}>
              {toMeta.symbol}{receivedAmount.toFixed(2)} {toAsset}
            </Text>

            <TouchableOpacity
              onPress={() => {
                haptics.tap();
                void triggerFingerprintAuth();
              }}
              disabled={submitting || bioPrompting}
              activeOpacity={0.8}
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
              {submitting ? 'Completing conversion…' : 'Confirm with Biometrics'}
            </Text>
            <Text
              style={[
                styles.t3,
                {
                  fontSize: 12,
                  color: pinError ? palette.error : palette.textSecondary,
                  textAlign: 'center',
                  marginTop: 4,
                },
              ]}
            >
              {pinError || 'Verify your identity to execute this conversion'}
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
              style={[styles.usePinBtn, { backgroundColor: insetBg, borderColor: palette.border }]}
            >
              <ShieldCheck size={15} color={palette.text} />
              <Text style={[styles.t3, { fontSize: 13, color: palette.text }]}>Use PIN instead</Text>
            </TouchableOpacity>
          </View>
        ) : authMode === 'pin' ? (
          <>
            <Text style={[styles.t3, { fontSize: 13, color: hexToRgba(palette.text, 0.5), textAlign: 'center' }]}>
              Converting {fromMeta.symbol}{numericAmount.toFixed(2)} {fromAsset} → {toAsset}
            </Text>
            <Text style={[styles.sheetAmount, { color: palette.text }]}>
              {toMeta.symbol}{receivedAmount.toFixed(2)} {toAsset}
            </Text>

            <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45), textAlign: 'center' }]}>
              Enter your security PIN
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
                  Verifying & converting…
                </Text>
              ) : pinError ? (
                <Text style={[styles.t3, { fontSize: 12, color: palette.error, textAlign: 'center' }]}>
                  {pinError}
                </Text>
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
              Confirm Conversion
            </Text>
            <Text style={[styles.sheetAmount, { color: palette.text }]}>
              {fromMeta.symbol}{numericAmount.toFixed(2)} {fromAsset} → {toMeta.symbol}{receivedAmount.toFixed(2)} {toAsset}
            </Text>

            <SummaryCard
              style={{ marginTop: 12, marginBottom: 16 }}
              rows={[
                { label: 'You convert', value: `${fromMeta.symbol}${numericAmount.toFixed(2)} ${fromAsset}` },
                { label: 'Indicative rate', value: rateText },
                { label: 'Settlement', value: 'Live engine rate (instant)' },
                {
                  label: 'Estimated receive',
                  value: `${toMeta.symbol}${receivedAmount.toFixed(2)} ${toAsset}`,
                  total: true,
                },
              ]}
            />

            {!accountHasPin && (
              <Text style={[styles.t3, { fontSize: 12, color: palette.warning, textAlign: 'center', marginBottom: 12 }]}>
                A 4-digit security PIN is required to confirm conversions.
              </Text>
            )}

            <Pressable
              onPress={() => void handleConfirmReview()}
              disabled={submitting}
              style={({ pressed }) => [
                styles.ctaBtn,
                { backgroundColor: palette.text },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={[styles.t3, { fontSize: 15, color: palette.bg }]}>
                {!accountHasPin
                  ? 'Set Up PIN to Convert'
                  : bioReady
                    ? 'Verify with Biometrics & Convert'
                    : 'Enter PIN to Convert'}
              </Text>
            </Pressable>
          </>
        )}
      </SendSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  t3: { fontFamily: TITLE3_FONT },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingTop: 8,
    paddingBottom: 36,
    gap: 12,
  },
  box: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  boxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  assetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 54,
  },
  amountInput: {
    flex: 1,
    fontFamily: TITLE3_FONT,
    fontSize: 22,
    paddingVertical: 8,
  },
  pctRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pctChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  swapWrap: {
    alignItems: 'center',
    marginVertical: -18,
    zIndex: 10,
  },
  swapBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiveDisplay: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  ctaBtn: {
    marginTop: 6,
    height: 54,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetAmount: {
    fontSize: 24,
    fontFamily: TITLE3_FONT,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    marginTop: 4,
  },
  groupLabel: {
    fontFamily: TITLE3_FONT,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 1.1,
    marginTop: 10,
  },
  pinDotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    marginTop: 14,
    marginBottom: 12,
  },
  pinDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
  },
  sheetErrorSlot: {
    minHeight: 20,
    justifyContent: 'center',
    marginBottom: 8,
  },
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

