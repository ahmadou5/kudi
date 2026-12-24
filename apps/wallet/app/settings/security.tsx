import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { ArrowLeft, ChevronRight, Fingerprint, Key, KeyRound } from 'lucide-react-native';
import { useAppPalette, hexToRgba } from '../../src/lib/theme';
import { usePreferencesStore, PreferencesState } from '../../src/store/preferences.store';
import { useAuthStore } from '../../src/store/auth.store';
import { Typography } from '../../src/constants/typography';
import { Spacing } from '../../src/constants/spacing';
import {
  authenticateBiometricDetailed,
  getBiometricAvailability,
  type BiometricAvailability
} from '../../src/lib/localAuthentication';
import { useGlobalAlert } from '../../src/components/ui/AppModal';
import { EnterSection } from '../../src/lib/animations';
import { haptics } from '../../src/lib/haptics';

export default function SecurityScreen() {
  const palette = useAppPalette();
  const { showAlert } = useGlobalAlert();
  const appLockEnabled = usePreferencesStore((s: PreferencesState) => s.appLockEnabled);
  const setAppLockEnabled = usePreferencesStore((s: PreferencesState) => s.setAppLockEnabled);
  const biometricsEnabled = usePreferencesStore((s: PreferencesState) => s.biometricsEnabled);
  const setBiometricsEnabled = usePreferencesStore((s: PreferencesState) => s.setBiometricsEnabled);
  const hasPin = useAuthStore((s) => s.hasPin);
  const [bioState, setBioState] = useState<BiometricAvailability>({
    hasHardware: false,
    enrolled: false,
    available: false
  });
  const [bioChecking, setBioChecking] = useState(true);

  const refreshBiometrics = useCallback(async () => {
    const availability = await getBiometricAvailability();
    setBioState(availability);
    setBioChecking(false);
  }, []);

  useEffect(() => {
    void refreshBiometrics();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refreshBiometrics();
      }
    });
    return () => sub.remove();
  }, [refreshBiometrics]);

  const handleBiometricsToggle = async (enabled: boolean) => {
    haptics.tap();
    if (!enabled) {
      setBiometricsEnabled(false);
      return;
    }

    // Re-check live availability in case user just enrolled biometrics
    const latest = await getBiometricAvailability();
    setBioState(latest);

    if (!latest.hasHardware) {
      showAlert({
        title: 'Biometrics Unavailable',
        description: 'This device does not support fingerprint or face authentication.',
        type: 'info',
        primaryText: 'OK'
      });
      return;
    }

    if (!latest.enrolled) {
      showAlert({
        title: 'No Biometrics Enrolled',
        description: 'Please add a fingerprint or face unlock in your phone Settings first, then return here.',
        type: 'info',
        primaryText: 'OK'
      });
      return;
    }

    if (!hasPin) {
      showAlert({
        title: 'Set a PIN First',
        description: 'Create a 4-digit PIN first so you always have a fallback if biometrics cannot be used.',
        type: 'info',
        primaryText: 'Create PIN',
        secondaryText: 'Cancel',
        onPrimaryPress: () => router.push('/settings/set-pin')
      });
      return;
    }

    const result = await authenticateBiometricDetailed('Enable fingerprint / face unlock for Kudi');
    if (result.success) {
      setBiometricsEnabled(true);
      setAppLockEnabled(true);
    } else if (result.error && result.error !== 'user_cancel' && result.error !== 'system_cancel') {
      showAlert({
        title: 'Biometric Verification Failed',
        description: 'Could not verify your fingerprint or face. Please try again.',
        type: 'error',
        primaryText: 'OK'
      });
    }
  };

  const bioSubtitle = bioChecking
    ? 'Checking device support...'
    : !bioState.hasHardware
      ? 'Not supported on this device'
      : !bioState.enrolled
        ? 'Enroll fingerprint or face in phone Settings first'
        : !hasPin
          ? 'Set a 4-digit PIN first to enable biometrics'
          : 'Unlock the app without typing your PIN';

  const canEnableBio = bioState.available && hasPin;

  const handleAppLockToggle = (enabled: boolean) => {
    haptics.tap();
    if (!enabled) {
      setAppLockEnabled(false);
      return;
    }
    if (!hasPin) {
      showAlert({
        title: 'Set a PIN First',
        description: 'Create a 4-digit PIN before enabling passcode lock on launch.',
        type: 'info',
        primaryText: 'Create PIN',
        secondaryText: 'Cancel',
        onPrimaryPress: () => router.push('/settings/set-pin')
      });
      return;
    }
    setAppLockEnabled(true);
  };

  const tileTint = hexToRgba(palette.text, 0.07);
  const switchTrack = { false: hexToRgba(palette.text, 0.15), true: palette.success };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.bg }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            haptics.tap();
            router.back();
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
        <Text style={[Typography.title1, { color: palette.text }]}>Security</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <EnterSection index={0}>
          <Text style={[Typography.footnote, { color: hexToRgba(palette.text, 0.5), paddingHorizontal: 4 }]}>
            Protect your account and transactions
          </Text>
        </EnterSection>

        {/* ── Authentication ── */}
        <EnterSection index={1}>
          <View style={styles.group}>
            <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45) }]}>AUTHENTICATION</Text>
            <View style={[styles.groupCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <Pressable
                onPress={() => {
                  haptics.tap();
                  router.push('/settings/set-pin');
                }}
                accessibilityRole="button"
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: hexToRgba(palette.text, 0.05) }]}
              >
                <View style={[styles.iconTile, { backgroundColor: tileTint }]}>
                  <KeyRound size={19} color={palette.textSecondary} strokeWidth={1.9} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={[Typography.currencySub, { color: palette.text }]}>
                    {hasPin ? 'Change 4-Digit PIN' : 'Create 4-Digit PIN'}
                  </Text>
                  <Text style={[Typography.footnote, { color: hexToRgba(palette.text, 0.5) }]}>
                    {hasPin ? 'Update your transaction PIN' : 'Set a PIN to confirm transactions'}
                  </Text>
                </View>
                <ChevronRight size={17} color={hexToRgba(palette.text, 0.35)} />
              </Pressable>

              <View style={[styles.divider, { backgroundColor: palette.border }]} />

              <Pressable
                onPress={() => void handleBiometricsToggle(!biometricsEnabled)}
                accessibilityRole="switch"
                accessibilityState={{ checked: biometricsEnabled }}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: hexToRgba(palette.text, 0.05) }]}
              >
                <View style={[styles.iconTile, { backgroundColor: tileTint }]}>
                  <Fingerprint size={19} color={palette.textSecondary} strokeWidth={1.9} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={[Typography.currencySub, { color: palette.text }]}>Fingerprint / Face Unlock</Text>
                  <Text style={[Typography.footnote, { color: hexToRgba(palette.text, 0.5) }]}>
                    {bioSubtitle}
                  </Text>
                </View>
                <Switch
                  value={biometricsEnabled}
                  onValueChange={(v) => void handleBiometricsToggle(v)}
                  trackColor={switchTrack}
                  thumbColor="#FFFFFF"
                  style={!canEnableBio && !biometricsEnabled ? { opacity: 0.55 } : undefined}
                />
              </Pressable>

              <View style={[styles.divider, { backgroundColor: palette.border }]} />

              <Pressable
                onPress={() => handleAppLockToggle(!(appLockEnabled && hasPin))}
                accessibilityRole="switch"
                accessibilityState={{ checked: appLockEnabled && hasPin }}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: hexToRgba(palette.text, 0.05) }]}
              >
                <View style={[styles.iconTile, { backgroundColor: tileTint }]}>
                  <Key size={19} color={palette.textSecondary} strokeWidth={1.9} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={[Typography.currencySub, { color: palette.text }]}>Require Passcode on Launch</Text>
                  <Text style={[Typography.footnote, { color: hexToRgba(palette.text, 0.5) }]}>
                    {hasPin ? 'Lock app when sent to background' : 'Set a 4-digit PIN first to enable passcode lock'}
                  </Text>
                </View>
                <Switch
                  value={appLockEnabled && hasPin}
                  onValueChange={handleAppLockToggle}
                  trackColor={switchTrack}
                  thumbColor="#FFFFFF"
                  style={!hasPin ? { opacity: 0.55 } : undefined}
                />
              </Pressable>
            </View>
          </View>
        </EnterSection>
      </ScrollView>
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
  content: {
    paddingHorizontal: Spacing.md,
    paddingTop: 6,
    paddingBottom: 40,
    gap: 20
  },
  group: { gap: 8 },
  groupLabel: {
    fontFamily: Typography.family.mono,
    fontSize: 11,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
    paddingHorizontal: 4
  },
  groupCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden'
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 13
  },
  divider: {
    height: 1,
    marginLeft: 66
  },
  iconTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  rowCopy: { flex: 1 }
});
