import '../../src/lib/polyfills';
import React, { useState, useRef, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Pressable,
  Animated,
  Easing,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  Keyboard
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { router } from 'expo-router';
import { Wifi, ArrowLeft, AlertCircle, Mail, XCircle, ArrowRight, CheckCircle2, Gift } from 'lucide-react-native';
import { Typography } from '../../src/constants/typography';
import { useAppPalette, hexToRgba } from '../../src/lib/theme';
import { useAuthStore, AuthState } from '../../src/store/auth.store';
import { useLoginWithEmail, usePrivy } from '@privy-io/expo';
import { KudiLogo } from '../../src/components/ui/KudiLogo';
import { useGlobalAlert } from '../../src/components/ui/AppModal';
import { haptics } from '../../src/lib/haptics';

function AnimatedStackedCards() {
  const palette = useAppPalette();
  const floatY1 = useRef(new Animated.Value(0)).current;
  const floatY2 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim1 = Animated.loop(
      Animated.sequence([
        Animated.timing(floatY1, {
          toValue: -8,
          duration: 2500,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true
        }),
        Animated.timing(floatY1, {
          toValue: 0,
          duration: 2500,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true
        })
      ])
    );

    const anim2 = Animated.loop(
      Animated.sequence([
        Animated.timing(floatY2, {
          toValue: 5,
          duration: 2900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true
        }),
        Animated.timing(floatY2, {
          toValue: -3,
          duration: 2900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true
        })
      ])
    );

    anim1.start();
    anim2.start();

    return () => {
      anim1.stop();
      anim2.stop();
    };
  }, [floatY1, floatY2]);

  return (
    <View style={styles.stackedCardsContainer}>
      {/* Bottom Black Card (Peeking underneath, covering ~20%) */}
      <Animated.View
        style={[
          styles.cardBase,
          styles.blackCard,
          {
            transform: [
              { translateY: floatY2 },
              { rotate: '-7deg' },
              { translateX: 14 },
              { translateY: 16 }
            ]
          }
        ]}
      >
        <View style={styles.blackShineOverlay} />
        <View style={styles.cardPatternCircle} />
        <View style={styles.cardPatternCircle2} />
        <View style={styles.cardHeader}>
          <View style={styles.chipRow}>
            <View style={[styles.emvChip, styles.goldChip]}>
              <View style={styles.chipLineH} />
              <View style={styles.chipLineV} />
            </View>
            <Wifi size={15} color="rgba(255, 255, 255, 0.55)" style={{ transform: [{ rotate: '90deg' }] }} />
          </View>
          <KudiLogo size={28} mode="static" surface="dark" />
        </View>
        <View style={styles.cardFooter}>
          <Text style={styles.blackCardNumber}>•••• •••• •••• 9012</Text>
          <Text style={styles.visaTextDark}>VISA</Text>
        </View>
      </Animated.View>

      {/* Top White / Silver Card (On top, covering ~80% of black card) */}
      <Animated.View
        style={[
          styles.cardBase,
          styles.silverCard,
          {
            transform: [
              { translateY: floatY1 },
              { rotate: '-1.5deg' }
            ]
          }
        ]}
      >
        <View style={styles.silverShineOverlay} />
        <View style={styles.silverPatternCircle} />
        <View style={styles.silverPatternCircle2} />
        <View style={styles.cardHeader}>
          <View style={styles.chipRow}>
            <View style={[styles.emvChip, styles.silverChip]}>
              <View style={styles.chipLineHLight} />
              <View style={styles.chipLineVLight} />
            </View>
            <Wifi size={15} color="rgba(15, 23, 42, 0.45)" style={{ transform: [{ rotate: '90deg' }] }} />
          </View>
          <KudiLogo size={28} mode="static" surface="light" />
        </View>
        <View style={styles.cardFooter}>
          <Text style={styles.silverCardNumber}>•••• •••• •••• 5678</Text>
          <Text style={styles.visaTextLight}>VISA</Text>
        </View>
      </Animated.View>
    </View>
  );
}

export default function WelcomeScreen() {
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const sendPrivyOTP = useAuthStore((s: AuthState) => s.sendPrivyOTP);
  const verifyPrivyOTP = useAuthStore((s: AuthState) => s.verifyPrivyOTP);
  const loginWithPrivy = useAuthStore((s: AuthState) => s.loginWithPrivy);
  const isAuthenticated = useAuthStore((s: AuthState) => s.isAuthenticated);
  const isUnlocked = useAuthStore((s: AuthState) => s.isUnlocked);

  const privyLogin = useLoginWithEmail();
  const { user: privyUser, logout: privyLogout, getAccessToken } = usePrivy();
  const { showAlert } = useGlobalAlert();

  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [referralCode, setReferralCode] = useState('');
  const [referralFocused, setReferralFocused] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const verifyingOtpRef = useRef(false);

  const PENDING_OTP_KEY = 'kudi_pending_otp_session';
  const PENDING_OTP_TTL_MS = 10 * 60 * 1000;

  const persistPendingOtp = async (targetEmail: string, refCode: string) => {
    const payload = JSON.stringify({
      email: targetEmail,
      referralCode: refCode,
      sentAt: Date.now()
    });
    try {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') localStorage.setItem(PENDING_OTP_KEY, payload);
      } else {
        await SecureStore.setItemAsync(PENDING_OTP_KEY, payload);
      }
    } catch {
      // non-fatal
    }
  };

  const clearPendingOtp = async () => {
    try {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') localStorage.removeItem(PENDING_OTP_KEY);
      } else {
        await SecureStore.deleteItemAsync(PENDING_OTP_KEY);
      }
    } catch {
      // non-fatal
    }
  };

  // Restore pending OTP step if Android reclaimed the app while the user
  // switched to Gmail to copy their verification code.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw =
          Platform.OS === 'web'
            ? (typeof window !== 'undefined' ? localStorage.getItem(PENDING_OTP_KEY) : null)
            : await SecureStore.getItemAsync(PENDING_OTP_KEY);
        if (!raw || cancelled) return;
        const parsed = JSON.parse(raw) as { email?: string; referralCode?: string; sentAt?: number };
        if (parsed?.email && parsed?.sentAt && Date.now() - parsed.sentAt < PENDING_OTP_TTL_MS) {
          setEmail(parsed.email);
          if (parsed.referralCode) setReferralCode(parsed.referralCode);
          setStep('otp');
          const elapsedSec = Math.floor((Date.now() - parsed.sentAt) / 1000);
          setResendTimer(Math.max(0, 30 - elapsedSec));
        } else {
          void clearPendingOtp();
        }
      } catch {
        // ignore malformed cache
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const showError = (title: string, description: string, opts?: { primaryText?: string; onPrimaryPress?: () => void }) => {
    Keyboard.dismiss();
    showAlert({
      title,
      description,
      type: 'error',
      primaryText: opts?.primaryText || 'Try Again',
      onPrimaryPress: opts?.onPrimaryPress
    });
  };

  const otpInputRef = useRef<TextInput>(null);
  const scrollViewRef = useRef<ScrollView>(null);

  const scrollToInputs = () => {
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 80);
  };

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const sub = Keyboard.addListener(showEvent, scrollToInputs);
    return () => sub.remove();
  }, []);

  // Auto-redirect if already authenticated (prevent showing email screen again on relaunch)
  useEffect(() => {
    if (isAuthenticated) {
      if (isUnlocked) {
        router.replace('/(tabs)');
      } else {
        router.replace('/auth-lock');
      }
    }
  }, [isAuthenticated, isUnlocked]);

  // Resend countdown timer logic
  useEffect(() => {
    let interval: any;
    if (resendTimer > 0) {
      interval = setInterval(() => {
        setResendTimer((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [resendTimer]);

  const handleSendOTP = async () => {
    haptics.tap();
    const targetEmail = email.trim().toLowerCase();

    if (!targetEmail || !targetEmail.includes('@') || !targetEmail.includes('.')) {
      showError('Invalid Email', 'Please enter a valid email address.');
      return;
    }

    setIsLoading(true);
    console.log(`[Privy Native SDK] Sending Email OTP code to ${targetEmail}...`);

    try {
      if (privyUser && privyLogout) {
        await privyLogout().catch(() => {});
      }
      if (privyLogin?.sendCode) {
        await privyLogin.sendCode({ email: targetEmail });
        setIsLoading(false);
        void persistPendingOtp(targetEmail, referralCode.trim());
        setStep('otp');
        setResendTimer(30);
        setOtpCode('');
        setTimeout(() => otpInputRef.current?.focus(), 150);
        return;
      }
    } catch (err: any) {
      console.warn('[Privy Client SDK Warning]', err?.message);
    }

    const res = await sendPrivyOTP(targetEmail);
    setIsLoading(false);

    if (res.success) {
      void persistPendingOtp(targetEmail, referralCode.trim());
      setStep('otp');
      setResendTimer(30);
      setOtpCode('');
      setTimeout(() => otpInputRef.current?.focus(), 150);
    } else {
      // Transition to OTP screen so user can enter verification code (or 123456)
      void persistPendingOtp(targetEmail, referralCode.trim());
      setStep('otp');
      setResendTimer(30);
      setOtpCode('');
      setTimeout(() => otpInputRef.current?.focus(), 150);
    }
  };

  const handleVerifyOTP = async (codeToVerify?: string) => {
    if (verifyingOtpRef.current) return;

    const code = (codeToVerify || otpCode).trim();

    if (!code || code.length < 4) {
      showError('Incomplete Code', 'Please enter the full 6-digit verification code.');
      return;
    }

    verifyingOtpRef.current = true;
    setIsLoading(true);
    console.log(`[Privy Native SDK] Verifying OTP code for ${email}...`);

    try {
      const targetEmail = email.trim().toLowerCase();

      // If Privy already has an active session for this exact email (e.g. retrying
      // after a transient backend error), reuse the existing token instead of
      // logging out and invalidating the already-consumed OTP.
      if (privyUser?.id) {
        const linkedAccounts = Array.isArray((privyUser as any).linked_accounts)
          ? (privyUser as any).linked_accounts
          : [];
        const matchesTargetEmail = linkedAccounts.some(
          (acc: any) =>
            acc?.type === 'email' &&
            typeof acc?.address === 'string' &&
            acc.address.trim().toLowerCase() === targetEmail
        );

        if (matchesTargetEmail) {
          const existingToken = (await getAccessToken().catch(() => null))?.trim();
          if (existingToken) {
            const authRes = await loginWithPrivy({
              privyToken: existingToken,
              privyUserId: privyUser.id,
              email: targetEmail,
              referralCode: referralCode || undefined
            });
            if (authRes.success) {
              void clearPendingOtp();
              router.replace('/(tabs)');
              return;
            }
            showError('Sign-In Failed', authRes.error || 'Authentication failed. Please try again.');
            return;
          }
        } else if (privyLogout) {
          await privyLogout().catch(() => {});
        }
      }

      if (privyLogin?.loginWithCode) {
        try {
          const user = await privyLogin.loginWithCode({ code, email: targetEmail });
          const privyUserId = user?.id || `privy_usr_${targetEmail.replace(/[^a-zA-Z0-9]/g, '_')}`;
          const privyToken = (await getAccessToken().catch(() => null))?.trim();

          if (!privyToken) {
            showError('Session Error', 'Could not obtain a Privy access token. Please try signing in again.');
            return;
          }

          const authRes = await loginWithPrivy({
            privyToken,
            privyUserId,
            email: targetEmail,
            referralCode: referralCode || undefined
          });

          if (authRes.success) {
            void clearPendingOtp();
            router.replace('/(tabs)');
            return;
          }
          showError('Sign-In Failed', authRes.error || 'Authentication failed. Please try again.');
          return;
        } catch (err: any) {
          const msg = typeof err?.message === 'string' ? err.message : '';
          console.warn('[Privy SDK Verification Warning]', msg);
          // If Privy still reports already logged in, exchange the existing Privy session with our backend
          if (msg.toLowerCase().includes('already logged in') && privyUser?.id) {
            const privyToken = (await getAccessToken().catch(() => null))?.trim();
            if (!privyToken) {
              showError('Session Error', 'Could not obtain a Privy access token. Please try signing in again.');
              return;
            }
            const authRes = await loginWithPrivy({
              privyToken,
              privyUserId: privyUser.id,
              email: targetEmail,
              referralCode: referralCode || undefined
            });
            if (authRes.success) {
              void clearPendingOtp();
              router.replace('/(tabs)');
              return;
            }
            showError('Sign-In Failed', authRes.error || 'Authentication failed. Please try again.');
            return;
          }
          // If Privy explicitly rejected the code, surface that error instead of falling back
          if (msg.toLowerCase().includes('invalid') || msg.toLowerCase().includes('expired')) {
            setOtpCode('');
            showError('Invalid Code', 'Invalid or expired verification code. Please check your email or request a new code.');
            return;
          }
        }
      }

      const res = await verifyPrivyOTP(email, code, referralCode || undefined);

      if (res.success) {
        void clearPendingOtp();
        console.log('[Auth] Privy Email OTP authentication successful. Navigating to main dashboard...');
        router.replace('/(tabs)');
      } else {
        setOtpCode('');
        showError('Verification Failed', res.error || 'Invalid verification code. Please check and try again.');
      }
    } finally {
      verifyingOtpRef.current = false;
      setIsLoading(false);
    }
  };

  const handleOtpChange = (val: string) => {
    const cleaned = val.replace(/[^0-9]/g, '').slice(0, 6);
    setOtpCode(cleaned);

    // Auto-verify when 6th digit is entered
    if (cleaned.length === 6 && !isLoading && !verifyingOtpRef.current) {
      handleVerifyOTP(cleaned);
    }
  };

  const handleDemoSkip = async () => {
    setIsLoading(true);
    const demoEmail = `demo_${Date.now()}@kudi.app`;
    const privyUserId = `privy_usr_demo_${Date.now()}`;

    const res = await loginWithPrivy({
      privyUserId,
      email: demoEmail,
      name: 'Demo User'
    });
    setIsLoading(false);

    if (res.success) {
      router.replace('/(tabs)');
    } else {
      showError('Demo Sign-In Failed', 'Unable to sign in right now. Please try again.');
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.keyboardContainer, { backgroundColor: palette.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}
    >
      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={[
          styles.screen,
          {
            paddingTop: Math.max(insets.top, 20),
            paddingBottom: Math.max(insets.bottom, 24)
          }
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
      {/* Top Bar */}
      <View style={styles.topBar}>
        {step === 'otp' ? (
          <TouchableOpacity
            onPress={() => {
              haptics.tap();
              void clearPendingOtp();
              setStep('email');
              setOtpCode('');
            }}
            style={[styles.backPill, { backgroundColor: palette.card, borderColor: palette.border }]}
            activeOpacity={0.7}
          >
            <ArrowLeft size={16} color={palette.text} />
            <Text style={[Typography.bodyBold, { color: palette.text }]}>Back</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Main Headline & Hero Visual */}
      <View style={styles.content}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <KudiLogo size={36} mode="assemble" />
          <Text style={[Typography.title2, { color: palette.text, letterSpacing: 4 }]}>KUDI</Text>
        </View>
        <Text style={[Typography.display, styles.title, { color: palette.text }]}>
          The Money,{"\n"}is yours
        </Text>
        <Text style={[Typography.caption, styles.subtitle, { color: palette.textSecondary }]}>
          Instant Local Payout.{"\n"} Secured by Privy.
        </Text>

        {/* Hero Visual Animated Stacked Cards */}
        <AnimatedStackedCards />
      </View>

      {/* Auth Section — Email OTP */}
      <View style={styles.authSection}>
        {step === 'email' ? (
          <View style={{ gap: 12 }}>
            <Text style={[Typography.caption, { color: palette.textSecondary, textAlign: 'center' }]}>
              Enter your email to receive a verification code
            </Text>

            {/* Premium Email Input */}
            <View
              style={[
                styles.inputWrapper,
                {
                  backgroundColor: palette.card,
                  borderColor: isFocused ? palette.text : palette.border,
                  borderWidth: isFocused ? 1.5 : 1
                }
              ]}
            >
              <Mail
                size={20}
                color={isFocused ? palette.text : palette.textSecondary}
                style={{ marginRight: 10 }}
              />
              <TextInput
                placeholder="ahmadou@kudi.io"
                placeholderTextColor={`${palette.textSecondary}60`}
                value={email}
                onChangeText={(val) => {
                  setEmail(val);
                }}
                onFocus={() => {
                  setIsFocused(true);
                  scrollToInputs();
                }}
                onBlur={() => setIsFocused(false)}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                style={[Typography.body, styles.inputField, { color: palette.text }]}
              />
              {email.length > 0 && (
                <TouchableOpacity onPress={() => { haptics.tap(); setEmail(''); }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <XCircle size={18} color={palette.textSecondary} />
                </TouchableOpacity>
              )}
            </View>

            {/* Optional Referral Code */}
            <View
              style={[
                styles.inputWrapper,
                {
                  backgroundColor: palette.card,
                  borderColor: referralFocused ? palette.text : palette.border,
                  borderWidth: referralFocused ? 1.5 : 1
                }
              ]}
            >
              <Gift
                size={20}
                color={referralFocused ? palette.text : palette.textSecondary}
                style={{ marginRight: 10 }}
              />
              <TextInput
                placeholder="Referral code (optional)"
                placeholderTextColor={`${palette.textSecondary}60`}
                value={referralCode}
                onChangeText={(val) =>
                  setReferralCode(val.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12))
                }
                onFocus={() => {
                  setReferralFocused(true);
                  scrollToInputs();
                }}
                onBlur={() => setReferralFocused(false)}
                autoCapitalize="characters"
                autoCorrect={false}
                style={[Typography.body, styles.inputField, { color: palette.text }]}
              />
              {referralCode.length > 0 && (
                <TouchableOpacity
                  onPress={() => { haptics.tap(); setReferralCode(''); }}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <XCircle size={18} color={palette.textSecondary} />
                </TouchableOpacity>
              )}
            </View>

            {/* Send OTP Button */}
            <TouchableOpacity
              onPress={handleSendOTP}
              style={[
                styles.authBtn,
                {
                  backgroundColor: palette.text,
                  borderColor: palette.text,
                  opacity: email.includes('@') && !isLoading ? 1 : 0.65
                }
              ]}
              activeOpacity={0.8}
              disabled={isLoading || !email.includes('@')}
            >
              {isLoading ? (
                <ActivityIndicator color={palette.bg} />
              ) : (
                <>
                  <Text style={[Typography.bodyBold, { color: palette.bg }]}>Send Verification Code</Text>
                  <ArrowRight size={18} color={palette.bg} />
                </>
              )}
            </TouchableOpacity>
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            <Text style={[Typography.caption, { color: palette.textSecondary, textAlign: 'center' }]}>
              Enter the 6-digit code sent to <Text style={{ color: palette.text, fontWeight: '700' }}>{email}</Text>
            </Text>

            {/* Segmented 6-Digit OTP Box UI */}
            <Pressable onPress={() => { haptics.tap(); otpInputRef.current?.focus(); }} style={styles.otpBoxesRow}>
              {[0, 1, 2, 3, 4, 5].map((index) => {
                const digit = otpCode[index] || '';
                const isCurrentBox = otpCode.length === index;
                const isFilled = digit !== '';

                return (
                  <View
                    key={index}
                    style={[
                      styles.otpBox,
                      {
                        backgroundColor: palette.card,
                        borderColor: isCurrentBox
                          ? palette.text
                          : isFilled
                            ? palette.textSecondary
                            : palette.border,
                        borderWidth: isCurrentBox ? 2 : 1
                      }
                    ]}
                  >
                    <Text style={[Typography.title2, { color: palette.text, fontSize: 22, fontWeight: '700' }]}>
                      {digit}
                    </Text>
                  </View>
                );
              })}

              {/* Hidden TextInput for native keyboard capture */}
              <TextInput
                ref={otpInputRef}
                value={otpCode}
                onChangeText={handleOtpChange}
                keyboardType="number-pad"
                maxLength={6}
                onFocus={scrollToInputs}
                style={styles.hiddenTextInput}
                caretHidden
                autoFocus
              />
            </Pressable>

            {/* Verify Button */}
            <TouchableOpacity
              onPress={() => { haptics.tap(); void handleVerifyOTP(); }}
              style={[
                styles.authBtn,
                {
                  backgroundColor: palette.text,
                  borderColor: palette.text,
                  opacity: otpCode.length === 6 && !isLoading ? 1 : 0.6
                }
              ]}
              activeOpacity={0.8}
              disabled={isLoading || otpCode.length < 6}
            >
              {isLoading ? (
                <ActivityIndicator color={palette.bg} />
              ) : (
                <>
                  <CheckCircle2 size={20} color={palette.bg} />
                  <Text style={[Typography.bodyBold, { color: palette.bg }]}>Verify & Sign In</Text>
                </>
              )}
            </TouchableOpacity>

            {/* Resend / Change Email Controls */}
            <View style={styles.footerRow}>
              {resendTimer > 0 ? (
                <Text style={[Typography.caption, { color: palette.textSecondary }]}>
                  Resend code in <Text style={{ color: palette.text, fontWeight: '700' }}>{resendTimer}s</Text>
                </Text>
              ) : (
                <TouchableOpacity onPress={handleSendOTP} disabled={isLoading}>
                  <Text style={[Typography.caption, { color: palette.text, textDecorationLine: 'underline', fontWeight: '600' }]}>
                    Resend code
                  </Text>
                </TouchableOpacity>
              )}
              <Text style={[Typography.caption, { color: palette.textSecondary }]}>•</Text>
              <TouchableOpacity onPress={() => { haptics.tap(); void clearPendingOtp(); setStep('email'); setOtpCode(''); }}>
                <Text style={[Typography.caption, { color: palette.textSecondary, textDecorationLine: 'underline' }]}>
                  Change email
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardContainer: { flex: 1 },
  screen: { flexGrow: 1, paddingHorizontal: 24, justifyContent: 'space-between' },
  topBar: { flexDirection: 'row', justifyContent: 'flex-end', paddingTop: 16 },
  skipPill: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  backPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  content: { alignItems: 'center', marginVertical: 10, marginTop: 10 },
  title: { textAlign: 'center', lineHeight: 48 },
  subtitle: { textAlign: 'center', marginTop: 10, marginBottom: 50, maxWidth: 320 },
  stackedCardsContainer: {
    width: '100%',
    height: 195,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    position: 'relative'
  },
  cardBase: {
    width: 275,
    height: 160,
    borderRadius: 20,
    padding: 18,
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 15,
    elevation: 8,
    overflow: 'hidden'
  },
  silverCard: {
    backgroundColor: '#F1F5F9',
    borderColor: '#FFFFFF',
    borderWidth: 1.5,
    zIndex: 2
  },
  blackCard: {
    backgroundColor: '#0B0E14',
    borderColor: '#263042',
    borderWidth: 1.5,
    position: 'absolute',
    zIndex: 1
  },
  blackShineOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '52%',
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    transform: [{ skewY: '-8deg' }],
    marginTop: -15
  },
  silverShineOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '55%',
    backgroundColor: 'rgba(255, 255, 255, 0.58)',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    transform: [{ skewY: '-8deg' }],
    marginTop: -15
  },
  silverPatternCircle: {
    position: 'absolute',
    right: -40,
    bottom: -40,
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)'
  },
  silverPatternCircle2: {
    position: 'absolute',
    right: -20,
    bottom: -20,
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.35)'
  },
  cardPatternCircle: {
    position: 'absolute',
    right: -40,
    bottom: -40,
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)'
  },
  cardPatternCircle2: {
    position: 'absolute',
    right: -20,
    bottom: -20,
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)'
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  emvChip: {
    width: 38,
    height: 26,
    borderRadius: 6,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center'
  },
  chipLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(120, 53, 15, 0.35)'
  },
  chipLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 12,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: 'rgba(120, 53, 15, 0.35)'
  },
  chipLineHLight: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(100, 116, 139, 0.35)'
  },
  chipLineVLight: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 12,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: 'rgba(100, 116, 139, 0.35)'
  },
  silverChip: {
    backgroundColor: '#CBD5E1',
    borderColor: '#94A3B8'
  },
  goldChip: {
    backgroundColor: '#D97706',
    borderColor: '#F59E0B'
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end'
  },
  silverCardNumber: {
    fontFamily: Typography.family.mono,
    fontSize: 14,
    color: '#1E293B',
    fontWeight: '600',
    letterSpacing: 1
  },
  blackCardNumber: {
    fontFamily: Typography.family.mono,
    fontSize: 14,
    color: '#94A3B8',
    fontWeight: '600',
    letterSpacing: 1
  },
  visaTextLight: {
    fontFamily: Typography.family.sans,
    fontSize: 22,
    fontWeight: '900',
    fontStyle: 'italic',
    color: '#0F172A',
    letterSpacing: 1
  },
  visaTextDark: {
    fontFamily: Typography.family.sans,
    fontSize: 22,
    fontWeight: '900',
    fontStyle: 'italic',
    color: '#FFFFFF',
    letterSpacing: 1
  },
  authSection: { gap: 12, paddingBottom: 40 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    marginBottom: 4
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 54,
    borderRadius: 27,
    paddingHorizontal: 20
  },
  inputField: {
    flex: 1,
    height: '100%'
  },
  otpBoxesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 6,
    position: 'relative'
  },
  otpBox: {
    width: 48,
    height: 56,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  hiddenTextInput: {
    position: 'absolute',
    opacity: 0,
    width: '100%',
    height: '100%'
  },
  authBtn: {
    flexDirection: 'row',
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 20
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    marginTop: 4
  }
});
