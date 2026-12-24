import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { WebView } from 'react-native-webview';
import { Camera } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertCircle,
  BadgeInfo,
  ArrowLeft,
  Check,
  Copy,
  Lock,
  Phone,
  RefreshCw,
  ShieldCheck,
  Zap,
  X,
} from 'lucide-react-native';

import { useAppPalette, hexToRgba, readableInk } from '../src/lib/theme';
import { Typography } from '../src/constants/typography';
import { Spacing } from '../src/constants/spacing';
import { useAuthStore } from '../src/store/auth.store';
import { useUserProfile } from '../src/hooks/useUserProfile';
import { useKudiWallet } from '../src/hooks/useKudiWallet';
import { sdk } from '../src/lib/sdk';
import { AppModal, useAppModal } from '../src/components/ui/AppModal';
import { AnimatedSkeleton } from '../src/components/ui/AnimatedSkeleton';
import { EnterSection } from '../src/lib/animations';
import { haptics } from '../src/lib/haptics';

function splitFullName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const [firstName = '', ...rest] = parts;
  return {
    firstName,
    lastName: rest.join(' '),
  };
}

type KycFlowPhase = 'intro' | 'webview' | 'polling';

type SessionStatusResponse = {
  status: 'none' | 'pending' | 'approved' | 'rejected' | 'abandoned';
  provider?: string;
  message?: string;
  name?: string | null;
  tier?: string;
  virtualAccount?: {
    accountNumber: string;
    accountName: string;
    bankName: string;
    bankCode: string;
    provider: string;
  } | null;
  vaProvisioningFailed?: boolean;
  vaMessage?: string;
};

function formatBvnDisplay(digits: string): string {
  const clean = digits.replace(/\D/g, '').slice(0, 11);
  if (clean.length <= 4) return clean;
  if (clean.length <= 7) return `${clean.slice(0, 4)} ${clean.slice(4)}`;
  return `${clean.slice(0, 4)} ${clean.slice(4, 7)} ${clean.slice(7)}`;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export default function KYCScreen() {
  const palette = useAppPalette();
  const modal = useAppModal();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const { data: profileData, isLoading: profileLoading, refetch: refetchProfile } = useUserProfile();
  const { dailyLimitNGN: liveDailyLimitNGN } = useKudiWallet();

  // Hosted verification flow state
  const [flowPhase, setFlowPhase] = useState<KycFlowPhase>('intro');
  const [selectedTier, setSelectedTier] = useState<'tier1' | 'tier2'>('tier1');
  const [sessionUrl, setSessionUrl] = useState<string | null>(null);
  const [sessionProvider, setSessionProvider] = useState<string | null>(null);
  const [webviewKey, setWebviewKey] = useState(0);
  const [webviewLoading, setWebviewLoading] = useState(true);
  const [webviewError, setWebviewError] = useState<string | null>(null);
  const [startingSession, setStartingSession] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkTimedOut, setCheckTimedOut] = useState(false);
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const firstName = splitFullName(user?.fullName || '').firstName;
  const lastName = splitFullName(user?.fullName || '').lastName;

  const [upgradeModalVisible, setUpgradeModalVisible] = useState(false);
  const [forceEdit, setForceEdit] = useState(false);
  const [quickIdNumber, setQuickIdNumber] = useState('');
  const [quickIdType, setQuickIdType] = useState<'BVN' | 'NIN'>('BVN');
  const [quickSubmitting, setQuickSubmitting] = useState(false);

  // Loop guards
  const pollCancelRef = useRef(false);
  const pollRunningRef = useRef(false);

  // Animations
  const scaleAnim = useRef(new Animated.Value(0.8)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => () => {
    pollCancelRef.current = true;
  }, []);

  // Prefer fresh profile data over the auth store — the store is only
  // refreshed at login, so after a successful verification it stays stale.
  const kycTier = profileData?.user?.kycTier || user?.kycTier || 'UNVERIFIED';
  const kycStatus = profileData?.user?.kycStatus || user?.kycStatus || 'NOT_STARTED';

  const kycComplete = kycTier === 'TIER_2' || kycStatus === 'VERIFIED';
  const verificationPending = (kycStatus === 'PENDING' || submitted) && !kycComplete && !forceEdit;
  const verificationRejected = kycStatus === 'REJECTED' || kycStatus === 'SUSPENDED';

  // Write freshly fetched KYC state back into the auth store so every screen
  // (limits, profile, settings) sees the upgrade without a re-login.
  const syncUserKyc = (kyc: { kycStatus?: string; kycTier?: string }) => {
    const current = useAuthStore.getState().user;
    if (!current) return;
    useAuthStore.setState({ user: { ...current, ...kyc } });
  };

  // Auto-polling when pending
  useEffect(() => {
    if (!verificationPending) return;
    const interval = setInterval(() => {
      void refetchProfile();
    }, 4000);
    return () => clearInterval(interval);
  }, [verificationPending, refetchProfile]);

  useEffect(() => {
    if (kycComplete || verificationRejected) {
      setSubmitted(false);
      setForceEdit(false);
    }
  }, [kycComplete, verificationRejected]);

  // Verified animation
  useEffect(() => {
    if (kycComplete) {
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 6,
        tension: 80,
        useNativeDriver: true,
      }).start();
    }
  }, [kycComplete, scaleAnim]);

  // Pending pulse loop
  useEffect(() => {
    if (verificationPending) {
      const pulseLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.1,
            duration: 1000,
            easing: Easing.ease,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 1000,
            easing: Easing.ease,
            useNativeDriver: true,
          }),
        ])
      );
      const rotateLoop = Animated.loop(
        Animated.timing(rotateAnim, {
          toValue: 1,
          duration: 3000,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      );
      pulseLoop.start();
      rotateLoop.start();
      return () => {
        pulseLoop.stop();
        rotateLoop.stop();
      };
    }
  }, [verificationPending, pulseAnim, rotateAnim]);

  const copyToClipboard = async (text: string, label: string) => {
    haptics.tap();
    try {
      const Clipboard = await import('expo-clipboard');
      await Clipboard.setStringAsync(text);
      modal.alert(`${label} Copied!`, `${text} has been copied to your clipboard.`, 'success');
    } catch {
      modal.alert(label, text, 'info');
    }
  };

  const providerLabel = (provider?: string | null) =>
    provider === 'SUMSUB' ? 'Sumsub' : provider === 'DOJAH' ? 'Dojah' : null;

  async function finalizeApproved(data: SessionStatusResponse) {
    syncUserKyc({ kycStatus: 'VERIFIED', kycTier: data.tier || 'TIER_2' });
    setSubmitted(false);
    setSessionUrl(null);
    setFlowPhase('intro');
    await refetchProfile();
    const label = providerLabel(data.provider);
    const accountPart = data.virtualAccount
      ? 'Your Tier 2 limits and dedicated NGN account are now active.'
      : 'Your dedicated NGN account is being provisioned and will appear in a moment.';
    modal.show({
      title: 'Verification complete',
      description: `${label ? `Your identity has been verified via ${label}. ` : 'Your identity has been verified. '}${accountPart}`,
      type: 'success',
      primaryText: 'View Account',
      onPrimaryPress: () => {
        modal.hide();
      },
    });
  }

  /**
   * Polls the backend until it confirms the hosted-flow result with the
   * provider. The provider decides — the app only waits and reacts.
   */
  async function runPollingLoop(maxAttempts = 10, delayMs = 2500) {
    if (pollRunningRef.current) return;
    pollRunningRef.current = true;
    pollCancelRef.current = false;
    setChecking(true);
    setCheckTimedOut(false);
    try {
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (pollCancelRef.current) return;
        try {
          const res = await sdk.getKycSessionStatus();
          if (pollCancelRef.current) return;
          if (res?.success && res.data) {
            const data = res.data as SessionStatusResponse;
            if (data.status === 'approved') {
              await finalizeApproved(data);
              return;
            }
            if (data.status === 'rejected') {
              setFlowPhase('intro');
              modal.alert('Verification Failed', data.message || 'Your identity could not be verified. Please try again.', 'error');
              return;
            }
            if (data.status === 'abandoned') {
              setFlowPhase('intro');
              modal.alert('Verification Exited', data.message || 'You left the verification before finishing. Start again when you are ready.', 'info');
              return;
            }
            if (data.status === 'none') {
              setFlowPhase('intro');
              return;
            }
            setStatusHint(data.message || null);
          }
        } catch {
          // transient network/API error — keep polling
        }
        await sleep(delayMs);
      }
      if (!pollCancelRef.current) {
        setCheckTimedOut(true);
        setFlowPhase('polling');
      }
    } finally {
      pollRunningRef.current = false;
      if (!pollCancelRef.current) setChecking(false);
    }
  }

  const startVerification = async (skipConsent = false) => {
    haptics.tap();
    if (!skipConsent && !consent) {
      modal.alert('Consent required', 'Please tick the consent box to start verification.', 'warning');
      return;
    }

    // Request camera permission upfront on native devices so the hosted
    // selfie/liveness WebView can capture camera video without failing silently.
    if (Platform.OS !== 'web') {
      try {
        const perm = await Camera.requestCameraPermissionsAsync();
        if (!perm.granted) {
          modal.show({
            title: 'Camera Permission Needed',
            description: 'Camera access is required for the live ID and selfie check. Please allow camera access in Settings and try again.',
            type: 'warning',
            primaryText: 'Open Settings',
            onPrimaryPress: () => {
              modal.hide();
              void Linking.openSettings().catch(() => {});
            },
            secondaryText: 'Cancel',
            onSecondaryPress: () => modal.hide(),
          });
          return;
        }
      } catch {
        // If native camera module check fails, proceed and let WebView prompt
      }
    }

    setStartingSession(true);
    setWebviewError(null);
    setCheckTimedOut(false);
    setStatusHint(null);
    try {
      const res = await sdk.startKycSession({
        firstName: firstName || undefined,
        lastName: lastName || undefined,
        email: profileData?.user?.email || user?.email || undefined,
        phone: profileData?.user?.phoneNumber || undefined,
      });
      const data = res?.data as { provider?: string; url?: string | null } | undefined;
      if (!res?.success || !data) {
        modal.alert(
          'Could not start verification',
          res?.error?.message || res?.message || 'Please try again in a moment.',
          'error'
        );
        return;
      }
      setSessionProvider(data.provider || null);
      if (data.url) {
        setSessionUrl(data.url);
        setWebviewKey((k) => k + 1);
        setWebviewLoading(true);
        setFlowPhase('webview');
      } else {
        setFlowPhase('polling');
        void runPollingLoop();
      }
    } catch (err: any) {
      modal.alert('Connection Error', err?.message || 'Failed to start verification.', 'error');
    } finally {
      setStartingSession(false);
    }
  };

  const closeWebviewToPolling = () => {
    setFlowPhase('polling');
    void runPollingLoop(8, 2000);
  };

  const showPrivacyDetails = () => {
    haptics.tap();
    modal.alert(
      `How we protect your ${quickIdType}`,
      `Under CBN guidelines and the Nigeria Data Protection Act (NDPA 2023), your ${quickIdType} is encrypted in transit and at rest and shared only with our licensed KYC and banking partners to confirm your legal name, date of birth, and issue your personal NGN account. Kudi can never view your bank balances, read transactions, or debit your account.`,
      'info',
      'Got it'
    );
  };

  const handleDialIdUssd = () => {
    haptics.tap();
    const isNin = quickIdType === 'NIN';
    const dialCode = isNin ? '*346#' : '*565*0#';
    const telUri = isNin ? 'tel:*346%23' : 'tel:*565*0%23';
    Linking.openURL(telUri).catch(() => {
      modal.alert(
        `Check your ${quickIdType}`,
        `Dial ${dialCode} from the phone number linked to your ${isNin ? 'NIN' : 'bank account'}.`,
        'info'
      );
    });
  };

  const handleQuickVerify = async () => {
    haptics.tap();
    const cleanId = quickIdNumber.replace(/\D/g, '');
    const idFullName =
      quickIdType === 'NIN' ? 'National Identification Number (NIN)' : 'Bank Verification Number (BVN)';
    if (!/^\d{11}$/.test(cleanId)) {
      modal.alert(`Invalid ${quickIdType}`, `Please enter your complete 11-digit ${idFullName}.`, 'warning');
      return;
    }

    setQuickSubmitting(true);
    try {
      const parsed = user?.fullName ? splitFullName(user.fullName) : { firstName: '', lastName: '' };
      const res = await sdk.verifyKYCID({
        userId: user?.id || '',
        idNumber: cleanId,
        idType: quickIdType,
        firstName: firstName || parsed.firstName || '',
        lastName: lastName || parsed.lastName || '',
        dob: user?.dob || '',
      });

      setQuickSubmitting(false);
      if (res && res.success) {
        const tier = (res.data?.tier as string) || 'TIER_1';
        const verifiedName = (res.data as any)?.name as string | undefined;
        const verifiedDob = (res.data as any)?.dob as string | undefined;
        const vaPending = Boolean((res.data as any)?.vaPending) || !(res.data as any)?.virtualAccount;
        const current = useAuthStore.getState().user;
        if (current) {
          useAuthStore.setState({
            user: {
              ...current,
              kycStatus: 'VERIFIED',
              kycTier: tier,
              ...(verifiedName ? { fullName: verifiedName } : {}),
              ...(verifiedDob ? { dob: verifiedDob } : {}),
            },
          });
          if (verifiedName) {
            void useAuthStore.getState().updateProfile({
              fullName: verifiedName,
              ...(verifiedDob ? { dob: verifiedDob } : {}),
              profileCompleted: true,
            });
          }
        }
        setFlowPhase('intro');
        await refetchProfile();
        const provider = res.data?.provider === 'SUMSUB' ? 'Sumsub' : res.data?.provider === 'DOJAH' ? 'Dojah' : null;
        modal.show({
          title: 'Identity verified',
          description: vaPending
            ? `${provider ? `Verified via ${provider}. ` : ''}Your personal Naira account is activating in the background — you can keep using Kudi and we'll notify you as soon as it's ready.`
            : `${provider ? `Verified via ${provider}. ` : ''}Your Tier 1 limits (₦100,000/day) and dedicated NGN account are now active.`,
          type: 'success',
          primaryText: 'View Account',
          onPrimaryPress: () => {
            modal.hide();
          },
        });
      } else {
        const errMsg =
          (res as any)?.message ||
          (typeof res?.error === 'object' ? res?.error?.message : null) ||
          `Could not verify your ${quickIdType}. Double-check the 11 digits and try again.`;
        modal.alert('Verification Failed', errMsg, 'error');
      }
    } catch (err: any) {
      setQuickSubmitting(false);
      modal.alert('Connection Error', err?.message || 'Failed to submit verification. Please check your connection and try again.', 'error');
    }
  };

  const handleWebviewMessage = (event: any) => {
    try {
      const msg = JSON.parse(event?.nativeEvent?.data ?? 'null');
      if (!msg?.type) return;
      if (msg.type === 'approved' || msg.type === 'declined' || msg.type === 'error') {
        if (typeof msg.message === 'string' && msg.message) setStatusHint(msg.message);
        // Backend confirmation is the source of truth — close and poll.
        closeWebviewToPolling();
      }
    } catch {
      // non-JSON messages are ignored
    }
  };

  // While the WebView is open, quietly confirm with the backend so hosted
  // flows that report out-of-band (Dojah) auto-complete without extra taps.
  useEffect(() => {
    if (flowPhase !== 'webview') return;
    let cancelled = false;
    const check = async () => {
      try {
        const res = await sdk.getKycSessionStatus();
        if (cancelled || flowPhase !== 'webview' || !res?.success || !res.data) return;
        const data = res.data as SessionStatusResponse;
        if (data.status === 'approved') {
          setFlowPhase('polling');
          await finalizeApproved(data);
        } else if (data.status === 'rejected') {
          setFlowPhase('intro');
          modal.alert('Verification Failed', data.message || 'Your identity could not be verified.', 'error');
        } else if (data.status === 'abandoned') {
          setFlowPhase('intro');
          modal.alert('Verification Exited', data.message || 'The verification was exited before completion.', 'info');
        }
      } catch {
        // ignore — the explicit polling loop handles hard failures
      }
    };
    const first = setTimeout(() => void check(), 4000);
    const interval = setInterval(() => void check(), 6000);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flowPhase]);

  // Resume an in-flight hosted session (e.g. app was reopened mid-verification).
  // Skip if already upgraded to Tier 2 so we don't re-trigger completion alerts.
  useEffect(() => {
    if (kycTier === 'TIER_2') return;
    let cancelled = false;
    (async () => {
      try {
        const res = await sdk.getKycSessionStatus();
        if (cancelled || !res?.success || !res.data) return;
        const data = res.data as SessionStatusResponse;
        if (data.status === 'approved' && (data.tier === 'TIER_2' || kycTier !== 'TIER_1')) {
          await finalizeApproved(data);
        } else if (data.status === 'pending') {
          setSessionProvider(data.provider || null);
          setFlowPhase('polling');
          void runPollingLoop();
        }
      } catch {
        // no session / network issue — normal intro screen
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Spinner rotation while the hosted screen loads / result polling runs
  // (the pending view has its own loop for the same value).
  useEffect(() => {
    if (flowPhase !== 'webview' && !checking) return;
    const rotateLoop = Animated.loop(
      Animated.timing(rotateAnim, {
        toValue: 1,
        duration: 3000,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    rotateLoop.start();
    return () => rotateLoop.stop();
  }, [flowPhase, checking, rotateAnim]);

  if (profileLoading) {
    return <KycSkeleton palette={palette} />;
  }

  const hostedWebviewModal = (
    <Modal
      visible={flowPhase === 'webview'}
      animationType="slide"
      statusBarTranslucent
      onRequestClose={closeWebviewToPolling}
    >
      <View style={[styles.webviewRoot, { backgroundColor: palette.bg, paddingBottom: insets.bottom }]}>
        <View style={[styles.webviewHeader, { backgroundColor: palette.card, borderBottomColor: palette.border, paddingTop: insets.top }]}>
          <Pressable
            onPress={() => { haptics.tap(); closeWebviewToPolling(); }}
            style={[styles.closeIconButton, { backgroundColor: palette.bg, borderColor: palette.border }]}
          >
            <X size={16} color={palette.text} />
          </Pressable>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={[styles.webviewTitle, { color: palette.text }]}>
              {sessionProvider === 'SUMSUB' ? 'Sumsub' : 'Dojah'} Verification
            </Text>
            <Text style={[styles.webviewSubtitle, { color: palette.textSecondary }]}>Secure hosted screen</Text>
          </View>
          <View style={{ width: 32 }} />
        </View>

        <View style={{ flex: 1 }}>
          {sessionUrl ? (
            <WebView
              key={webviewKey}
              source={{
                uri: sessionUrl,
                // Host page requires the authenticated user's JWT — the
                // Sumsub token is minted server-side, never in the URL.
                headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
              }}
              originWhitelist={['*']}
              javaScriptEnabled
              domStorageEnabled
              scrollEnabled
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
              mediaCapturePermissionGrantType="grant"
              setSupportMultipleWindows={false}
              onLoadStart={() => {
                setWebviewLoading(true);
                setWebviewError(null);
              }}
              onLoadEnd={() => setWebviewLoading(false)}
              onError={(e) => setWebviewError(e.nativeEvent.description || 'The verification page failed to load.')}
              onHttpError={(e) =>
                setWebviewError(`The verification page returned an error (${e.nativeEvent.statusCode}).`)
              }
              onMessage={handleWebviewMessage}
              style={{ flex: 1, backgroundColor: palette.bg }}
            />
          ) : null}

          {webviewLoading && !webviewError && sessionUrl ? (
            <View style={[styles.webviewOverlay, { backgroundColor: palette.bg }]}>
              <Animated.View
                style={{
                  transform: [{ rotate: rotateAnim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
                }}
              >
                <RefreshCw size={32} color={palette.primary} />
              </Animated.View>
              <Text style={[styles.webviewOverlayText, { color: palette.textSecondary }]}>
                Opening secure verification…
              </Text>
            </View>
          ) : null}

          {webviewError ? (
            <View style={[styles.webviewOverlay, { backgroundColor: palette.bg }]}>
              <AlertCircle size={34} color={palette.error} />
              <Text style={[styles.webviewOverlayText, { color: palette.text }]}>Verification screen unavailable</Text>
              <Text style={[styles.webviewOverlaySub, { color: palette.textSecondary }]}>{webviewError}</Text>
              <Pressable
                onPress={() => {
                  haptics.tap();
                  setWebviewError(null);
                  setWebviewLoading(true);
                  setWebviewKey((k) => k + 1);
                }}
                style={({ pressed }) => [
                  styles.primaryAction,
                  { backgroundColor: palette.primary, marginTop: 6 },
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Text style={styles.primaryActionText}>Try Again</Text>
              </Pressable>
              <Pressable
                onPress={() => { haptics.tap(); closeWebviewToPolling(); }}
                style={({ pressed }) => [
                  styles.secondaryAction,
                  { backgroundColor: palette.bg, borderColor: palette.border },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={[styles.secondaryActionText, { color: palette.text }]}>Close</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );

  // 1. POLLING CONFIRMATION VIEW (must render even for Tier 1 users upgrading to Tier 2)
  if (flowPhase === 'polling') {
    return (
      <View
        style={[
          styles.screen,
          { backgroundColor: palette.bg, paddingHorizontal: Spacing.md, paddingTop: 38, paddingBottom: 40 + insets.bottom },
        ]}
      >
        <View style={styles.headerRow}>
          <Pressable
            style={[styles.backButton, { backgroundColor: palette.card, borderColor: palette.border }]}
            onPress={() => {
              haptics.tap();
              pollCancelRef.current = true;
              setFlowPhase('intro');
            }}
          >
            <ArrowLeft size={20} color={palette.text} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: palette.text }]}>Identity</Text>
          <View style={styles.headerSpacer} />
        </View>

        <View style={styles.stateCenter}>
          <Animated.View
            style={[
              styles.stateIcon,
              {
                backgroundColor: hexToRgba(palette.primary, 0.08),
                borderColor: hexToRgba(palette.primary, 0.24),
                transform: [
                  { rotate: rotateAnim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
                ],
              },
            ]}
          >
            <RefreshCw size={26} color={palette.primary} strokeWidth={2.2} />
          </Animated.View>

          <Text style={[styles.stateTitle, { color: palette.text }]}>
            {checkTimedOut ? 'Still processing' : 'Confirming your result'}
          </Text>
          <Text style={[styles.stateBody, { color: palette.textSecondary }]}>
            {statusHint ||
              (checkTimedOut
                ? 'The provider has not returned a decision yet. Most results arrive within a minute.'
                : 'Checking with the verification provider. This only takes a few seconds.')}
          </Text>

          <View style={styles.stateActions}>
            {checkTimedOut ? (
              <>
                <Pressable
                  onPress={() => { haptics.tap(); void runPollingLoop(10, 2500); }}
                  disabled={checking}
                  style={({ pressed }) => [
                    styles.primaryAction,
                    { width: '100%', backgroundColor: checking ? palette.border : palette.primary },
                    pressed && !checking ? { opacity: 0.9 } : null,
                  ]}
                >
                  <Text style={styles.primaryActionText}>{checking ? 'Checking\u2026' : 'Check Again'}</Text>
                </Pressable>
                <Pressable
                  onPress={() => void startVerification(kycComplete)}
                  disabled={startingSession}
                  style={({ pressed }) => [
                    styles.secondaryAction,
                    { width: '100%', backgroundColor: palette.card, borderColor: palette.border },
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text style={[styles.secondaryActionText, { color: palette.text }]}>
                    {startingSession ? 'Restarting\u2026' : 'Restart Verification'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    haptics.tap();
                    pollCancelRef.current = true;
                    setFlowPhase('intro');
                  }}
                  style={({ pressed }) => [styles.tertiaryAction, pressed && { opacity: 0.7 }]}
                >
                  <Text style={[styles.tertiaryActionText, { color: palette.textSecondary }]}>Not Now</Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                onPress={() => {
                  haptics.tap();
                  pollCancelRef.current = true;
                  setFlowPhase('intro');
                }}
                style={({ pressed }) => [styles.tertiaryAction, pressed && { opacity: 0.7 }]}
              >
                <Text style={[styles.tertiaryActionText, { color: palette.textSecondary }]}>Cancel</Text>
              </Pressable>
            )}
          </View>
        </View>

        {hostedWebviewModal}
        <AppModal config={modal.config} onClose={modal.hide} />
      </View>
    );
  }

  // 2. VERIFIED STATE VIEW (mount hostedWebviewModal too so Tier 1 -> Tier 2 upgrade opens seamlessly)
  if (kycComplete) {
    const virtualAcc = profileData?.virtualAccounts?.[0];

    const isTier2 = kycTier === 'TIER_2';
    const tierLabel = isTier2 ? 'Tier 2' : 'Tier 1';
    const defaultDaily = isTier2 ? 5_000_000 : 100_000;
    const effectiveDaily =
      liveDailyLimitNGN && liveDailyLimitNGN > 0
        ? liveDailyLimitNGN
        : profileData?.dailyLimitNGN && profileData.dailyLimitNGN > 0
          ? profileData.dailyLimitNGN
          : defaultDaily;
    const tierLimit = `₦${effectiveDaily.toLocaleString('en-NG')}`;
    const singleTxLimit = isTier2 ? '₦2,000,000' : '₦100,000';
    const tierColor = isTier2 ? palette.success : palette.primary;

    return (
      <ScrollView
        style={[styles.screen, { backgroundColor: palette.bg }]}
        contentContainerStyle={[styles.content, { paddingBottom: 40 + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <Pressable
            style={[styles.backButton, { backgroundColor: palette.card, borderColor: palette.border }]}
            onPress={() => { haptics.tap(); router.back(); }}
          >
            <ArrowLeft size={20} color={palette.text} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: palette.text }]}>Verification</Text>
          <View style={styles.headerSpacer} />
        </View>

        {/* Verified Badge Card */}
        <Animated.View style={[styles.verifiedCard, { backgroundColor: palette.card, borderColor: palette.border, transform: [{ scale: scaleAnim }] }]}>
          <View style={[styles.verifiedBadgeGlow, { backgroundColor: 'rgba(48,209,88,0.14)', borderColor: palette.success }]}>
            <ShieldCheck size={48} color={palette.success} />
          </View>
          <Text style={[styles.verifiedTitle, { color: palette.text }]}>Identity Verified</Text>
          <Text style={[styles.verifiedSub, { color: palette.textSecondary }]}>
            Your dedicated virtual bank account is fully active for instant NGN deposits and transfers.
          </Text>

          {/* Tier Status Badge */}
          <View style={[styles.tierBadgeRow, { backgroundColor: palette.bg, borderColor: palette.border }]}>
            <View style={[styles.tierDot, { backgroundColor: tierColor }]} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.tierBadgeLabel, { color: palette.textSecondary }]}>Current Tier</Text>
              <Text style={[styles.tierBadgeValue, { color: palette.text }]}>{tierLabel} · {tierLimit}/day · {singleTxLimit}/tx</Text>
            </View>
            <View style={[styles.tierBadgePill, { backgroundColor: hexToRgba(tierColor, 0.16), borderColor: tierColor }]}>
              <Text style={[styles.tierBadgePillText, { color: tierColor }]}>{tierLabel}</Text>
            </View>
          </View>

          {/* NUBAN Account Card */}
          {virtualAcc ? (
            <View style={[styles.nubanCard, { backgroundColor: palette.primary, borderColor: palette.primary }]}>
              <View style={styles.nubanCardHeader}>
                <Text style={[styles.nubanProviderLabel, { color: palette.bg }]}>{virtualAcc.bankName}</Text>
                <View style={[styles.activePill, { backgroundColor: hexToRgba(palette.bg, 0.14) }]}>
                  <Text style={[styles.activePillText, { color: palette.bg }]}>ACTIVE</Text>
                </View>
              </View>
              <View style={styles.nubanBody}>
                <Text style={[styles.nubanLabel, { color: hexToRgba(palette.bg, 0.7) }]}>ACCOUNT NUMBER</Text>
                <View style={styles.nubanRow}>
                  <Text style={[styles.nubanNumber, { color: palette.bg }]}>{virtualAcc.accountNumber}</Text>
                  <Pressable onPress={() => copyToClipboard(virtualAcc.accountNumber, 'Account Number')} style={[styles.copyBtn, { backgroundColor: hexToRgba(palette.bg, 0.12) }]}>
                    <Copy size={18} color={palette.bg} />
                  </Pressable>
                </View>
                <Text style={[styles.accountNameLabel, { color: hexToRgba(palette.bg, 0.8) }]}>Beneficiary: {virtualAcc.accountName || user?.fullName || 'Kudi User'}</Text>
              </View>
            </View>
          ) : (
            <View style={[styles.nubanCard, { backgroundColor: palette.card, borderColor: palette.border, borderStyle: 'dashed' }]}>
              <Text style={[styles.verifiedSub, { color: palette.textSecondary }]}>
                Your dedicated account number is being provisioned. It will appear here automatically.
              </Text>
              <Pressable
                onPress={() => { haptics.tap(); void refetchProfile(); }}
                style={({ pressed }) => [styles.secondaryAction, { backgroundColor: palette.bg, borderColor: palette.border }, pressed && { opacity: 0.85 }]}
              >
                <Text style={[styles.secondaryActionText, { color: palette.text }]}>Refresh</Text>
              </Pressable>
            </View>
          )}

          {/* Action buttons */}
          {!isTier2 && (
            <Pressable
              onPress={() => { haptics.tap(); setUpgradeModalVisible(true); }}
              style={({ pressed }) => [
                styles.primaryAction,
                { width: '100%', backgroundColor: palette.primary },
                pressed && { opacity: 0.9 },
              ]}
            >
              <Zap size={18} color={readableInk(palette.primary)} />
              <Text style={[styles.primaryActionText, { color: readableInk(palette.primary) }]}>Upgrade to Tier 2 (₦5,000,000/day)</Text>
            </Pressable>
          )}

          <Pressable
            onPress={() => { haptics.tap(); router.back(); }}
            style={({ pressed }) => [
              styles.secondaryAction,
              { width: '100%', backgroundColor: palette.bg, borderColor: palette.border },
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={[styles.secondaryActionText, { color: palette.text }]}>Back to Settings</Text>
          </Pressable>
        </Animated.View>

        {/* Upgrade Bottom Sheet Modal */}
        {!isTier2 && (
          <Modal
            visible={upgradeModalVisible}
            transparent
            animationType="slide"
            onRequestClose={() => setUpgradeModalVisible(false)}
          >
            <View style={styles.bottomSheetBackdrop}>
              <Pressable style={StyleSheet.absoluteFill} onPress={() => setUpgradeModalVisible(false)} />
              <View style={[styles.bottomSheetContainer, { backgroundColor: palette.card, borderColor: palette.border, paddingBottom: Spacing.xl + insets.bottom }]}>
                <View style={styles.dragHandle} />

                <View style={styles.sheetHeaderRow}>
                  <View style={[styles.upgradeIconWrap, { backgroundColor: hexToRgba(palette.primary, 0.14) }]}>
                    <Zap size={22} color={palette.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.upgradeTitle, { color: palette.text }]}>Upgrade to Tier 2</Text>
                    <Text style={[styles.upgradeSub, { color: palette.textSecondary }]}>
                      Complete hosted verification to unlock Tier 2 (₦5,000,000/day · ₦2,000,000/tx) & global USD, EUR, GBP accounts.
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => { haptics.tap(); setUpgradeModalVisible(false); }}
                    style={[styles.closeIconButton, { backgroundColor: palette.bg, borderColor: palette.border }]}
                  >
                    <X size={16} color={palette.text} />
                  </Pressable>
                </View>

                <Pressable
                  onPress={() => {
                    setUpgradeModalVisible(false);
                    void startVerification(true);
                  }}
                  disabled={startingSession}
                  style={({ pressed }) => [
                    styles.primaryAction,
                    { width: '100%', backgroundColor: !startingSession ? palette.primary : palette.border, marginTop: 6 },
                    pressed && !startingSession ? { opacity: 0.9 } : null,
                  ]}
                >
                  {startingSession ? <RefreshCw size={18} color={readableInk(palette.primary)} /> : <ShieldCheck size={18} color={readableInk(palette.primary)} />}
                  <Text style={[styles.primaryActionText, { color: readableInk(palette.primary) }]}>
                    {startingSession ? 'Opening secure screen…' : 'Upgrade via Hosted Verification'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </Modal>
        )}

        {hostedWebviewModal}
        <AppModal config={modal.config} onClose={modal.hide} />
      </ScrollView>
    );
  }

  // 3. PENDING VERIFICATION STATE VIEW
  if (verificationPending) {
    return (
      <ScrollView
        style={[styles.screen, { backgroundColor: palette.bg }]}
        contentContainerStyle={{ flexGrow: 1, padding: Spacing.md, paddingBottom: Spacing.xxl + insets.bottom }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <Pressable
            style={[styles.backButton, { backgroundColor: palette.card, borderColor: palette.border }]}
            onPress={() => { haptics.tap(); router.back(); }}
          >
            <ArrowLeft size={20} color={palette.text} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: palette.text }]}>Identity Verification</Text>
          <View style={styles.headerSpacer} />
        </View>

        <View style={{ flex: 1, justifyContent: 'center' }}>
          <View style={[styles.verifiedCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <Animated.View
              style={[
                styles.pendingBadgeWrap,
                { backgroundColor: hexToRgba(palette.warning, 0.12), borderColor: palette.warning, transform: [{ scale: pulseAnim }] },
              ]}
            >
              <BadgeInfo size={44} color={palette.warning} />
            </Animated.View>

            <Text style={[styles.verifiedTitle, { color: palette.text }]}>Verification in Progress</Text>
            <Text style={[styles.verifiedSub, { color: palette.textSecondary }]}>
              Your verification is still in progress. Your dedicated NUBAN will be assigned automatically once the
              provider returns a result.
            </Text>

            <Pressable
              onPress={async () => {
                haptics.tap();
                const res = await refetchProfile();
                const fresh = res.data?.user;
                if (fresh?.kycStatus === 'VERIFIED' || fresh?.kycTier === 'TIER_1' || fresh?.kycTier === 'TIER_2') {
                  syncUserKyc({ kycStatus: fresh.kycStatus, kycTier: fresh.kycTier });
                  modal.alert('Verification Complete!', 'Your identity has been verified successfully.', 'success');
                } else {
                  modal.alert('Verification Pending', 'Your details are still being processed. Please check back shortly.', 'info');
                }
              }}
              style={({ pressed }) => [styles.primaryAction, { width: '100%', backgroundColor: palette.primary, marginBottom: 8 }, pressed && { opacity: 0.9 }]}
            >
              <Text style={styles.primaryActionText}>Check Verification Status</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                haptics.tap();
                setForceEdit(true);
                setSubmitted(false);
                setFlowPhase('intro');
              }}
              style={({ pressed }) => [styles.secondaryAction, { width: '100%', backgroundColor: palette.bg, borderColor: palette.border, marginBottom: 8 }, pressed && { opacity: 0.85 }]}
            >
              <Text style={[styles.secondaryActionText, { color: palette.text }]}>Start New Verification</Text>
            </Pressable>

            <Pressable
              onPress={() => { haptics.tap(); router.back(); }}
              style={({ pressed }) => [styles.secondaryAction, { width: '100%', backgroundColor: palette.bg, borderColor: palette.border }, pressed && { opacity: 0.85 }]}
            >
              <Text style={[styles.secondaryActionText, { color: palette.text }]}>Back to Settings</Text>
            </Pressable>
          </View>
        </View>

        {hostedWebviewModal}
        <AppModal config={modal.config} onClose={modal.hide} />
      </ScrollView>
    );
  }

  // 4. UNIFIED COMPACT VERIFICATION SCREEN (Tier 1 BVN/NIN | Tier 2 Full ID)
  const cleanId = quickIdNumber.replace(/\D/g, '');
  const idReady = cleanId.length === 11;
  const canSubmitTier1 = consent && !quickSubmitting && idReady;
  const canSubmitTier2 = consent && !startingSession;

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: palette.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.compactContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <View style={styles.headerRow}>
          <Pressable
            style={[styles.backButton, { backgroundColor: palette.card, borderColor: palette.border }]}
            onPress={() => { haptics.tap(); router.back(); }}
          >
            <ArrowLeft size={20} color={palette.text} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: palette.text }]}>Verification</Text>
          <View style={styles.headerSpacer} />
        </View>

        {verificationRejected && (
          <View style={[styles.errorCard, { backgroundColor: hexToRgba(palette.error, 0.12), borderColor: palette.error }]}>
            <AlertCircle size={18} color={palette.error} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.errorTitle, { color: palette.error }]}>Verification failed</Text>
              <Text style={[styles.errorSub, { color: palette.text }]}>
                Double-check your details and try again.
              </Text>
            </View>
          </View>
        )}

        {/* Segmented Tier Switcher */}
        <EnterSection index={0}>
          <View style={[styles.tierSwitcher, { backgroundColor: palette.card, borderColor: palette.border }]}>
            {(
              [
                { id: 'tier1', label: 'Tier 1 · BVN / NIN' },
                { id: 'tier2', label: 'Tier 2 · Full ID' },
              ] as const
            ).map((tab) => {
              const active = selectedTier === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => {
                    haptics.tap();
                    setSelectedTier(tab.id);
                  }}
                  style={[
                    styles.tierTab,
                    active && { backgroundColor: palette.text },
                  ]}
                >
                  <Text
                    style={[
                      styles.tierTabText,
                      { color: active ? palette.bg : palette.textSecondary },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </EnterSection>

        {selectedTier === 'tier1' ? (
          <EnterSection index={1}>
            <View style={styles.compactSection}>
              <View style={{ gap: 4 }}>
                <Text style={[styles.compactTitle, { color: palette.text }]}>
                  Enter your {quickIdType}
                </Text>
                <Text style={[styles.introSub, { color: palette.textSecondary }]}>
                  Unlocks your NGN virtual account & bank transfers (₦100,000/day · ₦100,000/tx).
                </Text>
              </View>

              {/* BVN / NIN Selector */}
              <View style={[styles.idTypeRow, { backgroundColor: palette.card, borderColor: palette.border }]}>
                {(['BVN', 'NIN'] as const).map((idType) => {
                  const selected = quickIdType === idType;
                  return (
                    <Pressable
                      key={idType}
                      onPress={() => {
                        haptics.tap();
                        if (quickIdType !== idType) {
                          setQuickIdType(idType);
                          setQuickIdNumber('');
                        }
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      style={[
                        styles.idTypePill,
                        selected && { backgroundColor: hexToRgba(palette.primary, 0.16), borderColor: palette.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.idTypeText,
                          { color: selected ? palette.primary : palette.textSecondary },
                        ]}
                      >
                        {idType === 'BVN' ? 'BVN' : 'NIN'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={{ gap: 8 }}>
                <View style={styles.inputLabelRow}>
                  <Text style={[Typography.caption, { color: palette.textSecondary }]}>
                    11-digit {quickIdType} {cleanId.length > 0 ? `(${cleanId.length}/11)` : ''}
                  </Text>
                  <Pressable onPress={handleDialIdUssd} hitSlop={8} style={styles.inlineUssd}>
                    <Phone size={12} color={palette.primary} />
                    <Text style={[styles.inlineUssdText, { color: palette.primary }]}>
                      {quickIdType === 'NIN' ? 'Dial *346#' : 'Dial *565*0#'}
                    </Text>
                  </Pressable>
                </View>

                <TextInput
                  value={formatBvnDisplay(cleanId)}
                  onChangeText={(t) => setQuickIdNumber(t.replace(/\D/g, '').slice(0, 11))}
                  placeholder="1234 567 8901"
                  placeholderTextColor={palette.textSecondary}
                  keyboardType="number-pad"
                  maxLength={13}
                  style={[
                    styles.input,
                    {
                      backgroundColor: palette.card,
                      color: palette.text,
                      borderColor: idReady ? palette.success : palette.border,
                      letterSpacing: 1.2,
                    },
                  ]}
                />

                <View style={styles.inlineReassurance}>
                  <Lock size={13} color={palette.textSecondary} style={{ marginTop: 2 }} />
                  <Text style={[styles.inlineReassuranceText, { color: palette.textSecondary }]}>
                    {quickIdType === 'NIN'
                      ? 'Read-only NIMC verification under NDPA 2023. Used solely to confirm your legal identity.'
                      : 'Read-only NIBSS check. Kudi cannot view your bank balance or debit your account.'}
                  </Text>
                </View>
              </View>
            </View>
          </EnterSection>
        ) : (
          <EnterSection index={1}>
            <View style={styles.compactSection}>
              <View style={{ gap: 4 }}>
                <Text style={[styles.compactTitle, { color: palette.text }]}>Full verification</Text>
                <Text style={[styles.introSub, { color: palette.textSecondary }]}>
                  Unlocks ₦5,000,000/day (₦2,000,000/tx) & USD, EUR, GBP accounts.
                </Text>
              </View>

              <View style={[styles.compactChecklist, { backgroundColor: palette.card, borderColor: palette.border }]}>
                <View style={styles.checkItem}>
                  <ShieldCheck size={16} color={palette.primary} />
                  <Text style={[styles.checkItemText, { color: palette.text }]}>Government ID (NIN, Passport, or Driver's License)</Text>
                </View>
                <View style={[styles.checkDivider, { backgroundColor: palette.border }]} />
                <View style={styles.checkItem}>
                  <Zap size={16} color={palette.primary} />
                  <Text style={[styles.checkItemText, { color: palette.text }]}>Quick selfie check (~2 minutes)</Text>
                </View>
              </View>
            </View>
          </EnterSection>
        )}
      </ScrollView>

      {/* Bottom-pinned Consent + Primary CTA */}
      <View
        style={[
          styles.bottomFooter,
          { backgroundColor: palette.bg, paddingBottom: Math.max(insets.bottom + 14, 24) },
        ]}
      >
        <Pressable
          onPress={() => { haptics.tap(); setConsent((c) => !c); }}
          style={[
            styles.compactConsentRow,
            {
              backgroundColor: consent ? hexToRgba(palette.primary, 0.08) : palette.card,
              borderColor: consent ? hexToRgba(palette.primary, 0.3) : palette.border,
            },
          ]}
        >
          <View
            style={[
              styles.checkbox,
              {
                borderColor: consent ? palette.primary : palette.border,
                backgroundColor: consent ? palette.primary : 'transparent',
              },
            ]}
          >
            {consent ? <Check size={13} color={readableInk(palette.primary)} strokeWidth={3} /> : null}
          </View>
          <Text style={[styles.compactConsentText, { color: palette.textSecondary }]}>
            I consent to CBN-mandated verification under{' '}
            <Text
              onPress={showPrivacyDetails}
              style={{ color: palette.primary, textDecorationLine: 'underline' }}
            >
              NDPA 2023
            </Text>
            .
          </Text>
        </Pressable>

        {selectedTier === 'tier1' ? (
          <Pressable
            onPress={() => void handleQuickVerify()}
            disabled={!canSubmitTier1}
            style={({ pressed }) => [
              styles.primaryAction,
              { backgroundColor: canSubmitTier1 ? palette.primary : palette.border },
              pressed && canSubmitTier1 ? { opacity: 0.9 } : null,
            ]}
          >
            {quickSubmitting ? (
              <RefreshCw size={18} color={canSubmitTier1 ? readableInk(palette.primary) : palette.textSecondary} />
            ) : (
              <ShieldCheck size={18} color={canSubmitTier1 ? readableInk(palette.primary) : palette.textSecondary} />
            )}
            <Text
              style={[
                styles.primaryActionText,
                { color: canSubmitTier1 ? readableInk(palette.primary) : palette.textSecondary },
              ]}
            >
              {quickSubmitting ? 'Verifying…' : 'Verify & Activate'}
            </Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => void startVerification()}
            disabled={!canSubmitTier2}
            style={({ pressed }) => [
              styles.primaryAction,
              { backgroundColor: canSubmitTier2 ? palette.primary : palette.border },
              pressed && canSubmitTier2 ? { opacity: 0.9 } : null,
            ]}
          >
            {startingSession ? (
              <RefreshCw size={18} color={canSubmitTier2 ? readableInk(palette.primary) : palette.textSecondary} />
            ) : (
              <ShieldCheck size={18} color={canSubmitTier2 ? readableInk(palette.primary) : palette.textSecondary} />
            )}
            <Text
              style={[
                styles.primaryActionText,
                { color: canSubmitTier2 ? readableInk(palette.primary) : palette.textSecondary },
              ]}
            >
              {startingSession ? 'Opening…' : 'Continue to Verification'}
            </Text>
          </Pressable>
        )}
      </View>

      {/* Global App Modal */}
      <AppModal config={modal.config} onClose={modal.hide} />

      {/* Provider-hosted verification WebView */}
      {hostedWebviewModal}
    </KeyboardAvoidingView>
  );
}

function KycSkeleton({ palette }: { palette: any }) {
  return (
    <View style={[styles.screen, { backgroundColor: palette.bg, paddingHorizontal: Spacing.lg, paddingTop: Spacing.xxl }]}>
      <View style={{ gap: Spacing.lg }}>
        <View style={styles.headerRow}>
          <View style={[styles.backButton, { backgroundColor: palette.border }]} />
          <AnimatedSkeleton width={160} height={24} borderRadius={12} />
          <View style={styles.headerSpacer} />
        </View>
        <AnimatedSkeleton width="100%" height={140} borderRadius={24} />
        <AnimatedSkeleton width="100%" height={240} borderRadius={24} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: Spacing.md, paddingTop: 38, gap: Spacing.lg, paddingBottom: 60 },
  compactContent: { paddingHorizontal: Spacing.md, paddingTop: 38, gap: 18, paddingBottom: 24 },
  bottomFooter: { paddingHorizontal: Spacing.md, paddingTop: 12, gap: 12 },
  tierSwitcher: { flexDirection: 'row', borderRadius: 14, borderWidth: 1, padding: 4, gap: 4 },
  tierTab: { flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tierTabText: { fontSize: 13, fontFamily: Typography.currencySub.fontFamily },
  idTypeRow: { flexDirection: 'row', borderRadius: 12, borderWidth: 1, padding: 4, gap: 6 },
  idTypePill: { flex: 1, height: 36, borderRadius: 9, borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  idTypeText: { fontSize: 13, fontFamily: Typography.currencySub.fontFamily },
  compactSection: { gap: 14 },
  compactTitle: { fontSize: 24, fontFamily: Typography.currencySub.fontFamily, letterSpacing: -0.4 },
  inlineUssd: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  inlineUssdText: { fontSize: 12, fontFamily: Typography.currencySub.fontFamily },
  inlineReassurance: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, paddingHorizontal: 2, marginTop: 2 },
  inlineReassuranceText: { flex: 1, fontFamily: Typography.family.sans, fontSize: 11.5, lineHeight: 16 },
  compactChecklist: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 6 },
  checkItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  checkItemText: { flex: 1, fontFamily: Typography.family.sans, fontSize: 13 },
  checkDivider: { height: StyleSheet.hairlineWidth },
  compactConsentRow: { borderRadius: 14, borderWidth: 1, paddingVertical: 11, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  compactConsentText: { flex: 1, fontFamily: Typography.family.sans, fontSize: 12, lineHeight: 17 },
  headerRow: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 14 },
  headerTitle: { ...Typography.title1 },
  backButton: { width: 40, height: 40, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  headerSpacer: { width: 42 },
  introBlock: { gap: 10 },
  introTitle: { ...Typography.title1, letterSpacing: -0.5 },
  introSub: { fontFamily: Typography.family.sans, fontSize: 14, lineHeight: 20 },
  steps: { marginTop: 8 },
  stepRow: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', paddingVertical: 13 },
  stepDivider: { borderTopWidth: StyleSheet.hairlineWidth },
  stepNum: { width: 22, fontSize: Typography.md, fontFamily: Typography.currencySub.fontFamily },
  stepCopy: { flex: 1, gap: 3 },
  stepTitle: { fontSize: Typography.md, fontFamily: Typography.currencySub.fontFamily },
  stepBody: { fontFamily: Typography.family.sans, fontSize: Typography.xs, lineHeight: 17 },
  actionsBlock: { gap: 12 },
  trustLine: { fontFamily: Typography.family.sans, fontSize: 11, lineHeight: 15, textAlign: 'center', paddingHorizontal: 8 },
  reassuranceCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 16, borderWidth: 1, padding: 13, marginTop: 6 },
  reassuranceIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  reassuranceTitle: { fontSize: Typography.xs, fontFamily: Typography.currencySub.fontFamily },
  reassuranceBody: { fontFamily: Typography.family.sans, fontSize: 11.5, lineHeight: 16.5 },
  inputLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2 },
  ussdRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  ussdText: { fontFamily: Typography.family.sans, fontSize: 12 },
  input: { height: 52, borderRadius: 14, borderWidth: 1, paddingHorizontal: 16, fontFamily: Typography.family.mono, fontSize: Typography.md },
  consentRow: { borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  checkbox: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  consentCopy: { flex: 1, gap: 2 },
  consentTitle: { fontSize: Typography.xs, fontFamily: Typography.currencySub.fontFamily },
  consentBody: { fontFamily: Typography.family.sans, fontSize: 11, lineHeight: 15 },
  primaryAction: { minHeight: 54, borderRadius: 16, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primaryActionText: { color: '#FFF', fontSize: 13.5, fontFamily: Typography.currencySub.fontFamily, textAlign: 'center' },
  secondaryAction: { minHeight: 52, borderRadius: 16, borderWidth: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  secondaryActionText: { fontSize: 13.5, fontFamily: Typography.currencySub.fontFamily, textAlign: 'center' },
  tertiaryAction: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  tertiaryActionText: { fontSize: Typography.sm, fontFamily: Typography.currencySub.fontFamily },
  verifiedCard: { borderRadius: 28, borderWidth: 1, padding: Spacing.xl, gap: Spacing.lg, alignItems: 'center', width: '100%' },
  verifiedBadgeGlow: { width: 96, height: 96, borderRadius: 48, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  pendingBadgeWrap: { width: 88, height: 88, borderRadius: 44, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  verifiedTitle: { fontSize: 24, fontFamily: Typography.currencySub.fontFamily, textAlign: 'center', letterSpacing: -0.5 },
  verifiedSub: { fontFamily: Typography.family.sans, fontSize: Typography.sm, lineHeight: 21, textAlign: 'center' },
  nubanCard: { width: '100%', borderRadius: 20, borderWidth: 1, padding: Spacing.lg, gap: Spacing.md },
  nubanCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  nubanProviderLabel: { fontSize: Typography.sm, fontFamily: Typography.currencySub.fontFamily },
  activePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  activePillText: { fontSize: 10, fontFamily: Typography.currencySub.fontFamily, letterSpacing: 0.8 },
  nubanBody: { gap: 4 },
  nubanLabel: { fontSize: 10, fontFamily: Typography.currencySub.fontFamily, letterSpacing: 1 },
  nubanRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  nubanNumber: { fontSize: 30, fontFamily: Typography.currencySub.fontFamily, letterSpacing: 2 },
  copyBtn: { padding: 8, borderRadius: 10 },
  accountNameLabel: { fontSize: Typography.xs, fontFamily: Typography.family.medium, marginTop: 4 },
  tierBadgeRow: { flexDirection: 'row', alignItems: 'center', width: '100%', gap: 12, borderRadius: 16, borderWidth: 1, padding: Spacing.md },
  tierDot: { width: 10, height: 10, borderRadius: 5 },
  tierBadgeLabel: { fontSize: Typography.xs, fontFamily: Typography.family.medium, textTransform: 'uppercase', letterSpacing: 0.6 },
  tierBadgeValue: { fontSize: Typography.sm, fontFamily: Typography.currencySub.fontFamily, marginTop: 2 },
  tierBadgePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, borderWidth: 1 },
  tierBadgePillText: { fontSize: Typography.xs, fontFamily: Typography.currencySub.fontFamily, letterSpacing: 0.4 },
  bottomSheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  bottomSheetContainer: { borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, padding: Spacing.xl, gap: Spacing.md },
  dragHandle: { width: 36, height: 5, borderRadius: 2.5, alignSelf: 'center', marginBottom: 4 },
  sheetHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 4 },
  upgradeIconWrap: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  upgradeTitle: { fontSize: Typography.md, fontFamily: Typography.currencySub.fontFamily },
  upgradeSub: { fontSize: Typography.xs, lineHeight: 17, marginTop: 3 },
  closeIconButton: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  errorCard: { width: '100%', borderRadius: 18, borderWidth: 1, padding: Spacing.md, flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  errorTitle: { fontSize: Typography.sm, fontFamily: Typography.currencySub.fontFamily },
  errorSub: { fontSize: Typography.xs, lineHeight: 16, marginTop: 2 },
  stateCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  stateIcon: { width: 76, height: 76, borderRadius: 38, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  stateTitle: { fontSize: 20, lineHeight: 26, fontFamily: Typography.currencySub.fontFamily, textAlign: 'center' },
  stateBody: { fontSize: Typography.sm, lineHeight: 21, textAlign: 'center', maxWidth: 300 },
  stateActions: { width: '100%', gap: 8, marginTop: 8 },
  webviewRoot: { flex: 1 },
  webviewHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: Spacing.md, paddingTop: 12, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  webviewTitle: { fontSize: Typography.sm, fontFamily: Typography.currencySub.fontFamily },
  webviewSubtitle: { fontSize: 10, letterSpacing: 0.4, textTransform: 'uppercase', marginTop: 1 },
  webviewOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: Spacing.xl, zIndex: 2 },
  webviewOverlayText: { fontSize: Typography.sm, fontFamily: Typography.currencySub.fontFamily, textAlign: 'center' },
  webviewOverlaySub: { fontSize: Typography.xs, lineHeight: 16, textAlign: 'center' },
});
