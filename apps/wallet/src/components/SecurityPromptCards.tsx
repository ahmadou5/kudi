import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Modal,
  Pressable,
  ActivityIndicator
} from 'react-native';
import { router } from 'expo-router';
import { ShieldCheck, Fingerprint, Lock } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppPalette, isLight, hexToRgba, readableInk } from '../lib/theme';
import { haptics } from '../lib/haptics';
import { useAuthStore, AuthState } from '../store/auth.store';
import { usePreferencesStore, PreferencesState } from '../store/preferences.store';
import { Spacing } from '../constants/spacing';
import { Typography } from '../constants/typography';
import { authenticateBiometric, getBiometricAvailability } from '../lib/localAuthentication';

type CardAction = 'pin' | 'lock';

/**
 * Security setup prompts presented in the custom KUDI bottom-sheet modal style
 * (matching AppModal):
 *  - PIN modal: shown while the account has no transaction PIN on the server.
 *  - App-lock/biometrics modal: shown once a PIN exists but fingerprint unlock
 *    (or the app lock itself) has not been enabled yet.
 * Waits until profile onboarding is complete so two modals never overlap.
 * Both dismiss for the rest of the session and re-appear on the next launch
 * if still unresolved.
 */
export const SecurityPromptCards = () => {
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const light = isLight(palette.bg);
  const user = useAuthStore((s: AuthState) => s.user);
  const localHasPin = useAuthStore((s: AuthState) => s.hasPin);
  const appLockEnabled = usePreferencesStore((s: PreferencesState) => s.appLockEnabled);
  const biometricsEnabled = usePreferencesStore((s: PreferencesState) => s.biometricsEnabled);
  const setAppLockEnabled = usePreferencesStore((s: PreferencesState) => s.setAppLockEnabled);
  const setBiometricsEnabled = usePreferencesStore((s: PreferencesState) => s.setBiometricsEnabled);

  const [dismissed, setDismissed] = useState<Set<CardAction>>(new Set());
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bioResolved, setBioResolved] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    getBiometricAvailability().then((a) => {
      setBioAvailable(a.available);
      setBioResolved(true);
    });
  }, []);

  const dismiss = (card: CardAction) => {
    if (enabling) return;
    setActionError(null);
    setDismissed((prev) => new Set(prev).add(card));
  };

  // Avoid colliding with ProfileOnboardingModal while profile setup is still incomplete
  if (!user || user.profileCompleted === false) {
    return null;
  }

  const serverHasPin = user.hasPin === true;
  const needsPinPrompt = !localHasPin && !serverHasPin && user.hasPin === false && !dismissed.has('pin');
  const canUseBiometrics = bioResolved && bioAvailable && !biometricsEnabled;
  // Require a local PIN cached on this device before offering biometrics/app-lock
  const showLockPrompt =
    bioResolved &&
    localHasPin &&
    (canUseBiometrics || !appLockEnabled) &&
    !dismissed.has('lock');

  const activePrompt: CardAction | null = needsPinPrompt
    ? 'pin'
    : showLockPrompt
      ? 'lock'
      : null;

  if (!activePrompt) {
    return null;
  }

  const isPin = activePrompt === 'pin';
  const primaryTextColor = readableInk(palette.primary);

  const handlePrimary = async () => {
    if (isPin) {
      dismiss('pin');
      router.push('/settings/set-pin');
      return;
    }

    if (!localHasPin) {
      dismiss('lock');
      router.push('/settings/set-pin');
      return;
    }

    setActionError(null);
    setEnabling(true);
    try {
      if (canUseBiometrics) {
        const success = await authenticateBiometric('Enable fingerprint unlock for Kudi');
        if (!success) {
          setActionError('Biometric authentication was not completed. You can try again anytime.');
          return;
        }
        setBiometricsEnabled(true);
        setAppLockEnabled(true);
      } else if (!appLockEnabled) {
        setAppLockEnabled(true);
      }
      setDismissed((prev) => new Set(prev).add('lock'));
    } finally {
      setEnabling(false);
    }
  };

  const title = isPin
    ? 'Secure your wallet'
    : canUseBiometrics
      ? 'Enable Fingerprint Unlock'
      : 'Enable App Lock';

  const description = isPin
    ? 'Create a 4-digit PIN to protect your money and confirm transactions.'
    : canUseBiometrics
      ? 'Unlock Kudi instantly with your fingerprint instead of typing your PIN.'
      : 'Ask for your PIN whenever Kudi opens or returns from the background.';

  const primaryLabel = isPin ? 'Set up PIN' : canUseBiometrics ? 'Enable' : 'Turn on';
  const secondaryLabel = isPin ? 'Later' : 'Not now';

  const iconTint = isPin ? palette.warning : palette.primary;
  const iconBg = hexToRgba(iconTint, light ? 0.18 : 0.14);

  return (
    <Modal
      transparent
      visible
      animationType="fade"
      onRequestClose={() => dismiss(activePrompt)}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => dismiss(activePrompt)}
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: palette.card,
              borderColor: palette.border,
              paddingBottom: Math.max(insets.bottom + 16, Spacing.xxl || 36)
            }
          ]}
        >
          {/* Icon */}
          <View style={[styles.iconWrap, { backgroundColor: iconBg }]}>
            {isPin ? (
              <ShieldCheck size={22} color={iconTint} />
            ) : canUseBiometrics ? (
              <Fingerprint size={22} color={iconTint} />
            ) : (
              <Lock size={22} color={iconTint} />
            )}
          </View>

          <Text style={[styles.title, { color: palette.text }]}>
            {title}
          </Text>

          <Text style={[styles.body, { color: palette.textSecondary }]}>
            {description}
          </Text>

          {actionError ? (
            <Text style={[styles.errorText, { color: palette.error }]}>
              {actionError}
            </Text>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              onPress={() => {
                haptics.tap();
                dismiss(activePrompt);
              }}
              disabled={enabling}
              style={({ pressed }) => [
                styles.secondary,
                {
                  backgroundColor: palette.bg,
                  borderColor: palette.border,
                  opacity: pressed || enabling ? 0.7 : 1
                }
              ]}
            >
              <Text style={[styles.secondaryText, { color: palette.text }]}>
                {secondaryLabel}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                haptics.tap();
                void handlePrimary();
              }}
              disabled={enabling}
              style={({ pressed }) => [
                styles.primary,
                {
                  backgroundColor: palette.primary,
                  opacity: pressed || enabling ? 0.85 : 1
                }
              ]}
            >
              {enabling ? (
                <ActivityIndicator size="small" color={primaryTextColor} />
              ) : (
                <Text style={[styles.primaryText, { color: primaryTextColor }]}>
                  {primaryLabel}
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.60)'
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    gap: 12
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center'
  },
  title: {
    fontSize: Typography.lg,
    fontFamily: Typography.family.display
  },
  body: {
    fontSize: Typography.sm,
    lineHeight: 20,
    fontFamily: Typography.family.sans
  },
  errorText: {
    fontSize: Typography.xs,
    lineHeight: 18,
    fontFamily: Typography.family.sans
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8
  },
  secondary: {
    flex: 1,
    minHeight: 52,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12
  },
  secondaryText: {
    fontSize: Typography.md,
    fontFamily: Typography.family.display
  },
  primary: {
    flex: 1,
    minHeight: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12
  },
  primaryText: {
    fontSize: Typography.md,
    fontFamily: Typography.family.display
  }
});
