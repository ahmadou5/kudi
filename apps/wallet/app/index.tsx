import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useAuthStore, AuthState } from '../src/store/auth.store';
import { usePreferencesStore, PreferencesState } from '../src/store/preferences.store';
import { useAppPalette } from '../src/lib/theme';
import { KudiLogo } from '../src/components/ui/KudiLogo';
import { restoreLastRoute } from '../src/lib/lastRoute';

export default function IndexScreen() {
  const palette = useAppPalette();
  const isAuthenticated = useAuthStore((s: AuthState) => s.isAuthenticated);
  const isUnlocked = useAuthStore((s: AuthState) => s.isUnlocked);
  const isLoading = useAuthStore((s: AuthState) => s.isLoading);
  const hasPin = useAuthStore((s: AuthState) => s.hasPin);
  const unlock = useAuthStore((s: AuthState) => s.unlock);
  const appLockEnabled = usePreferencesStore((s: PreferencesState) => s.appLockEnabled);
  const prefsLoading = usePreferencesStore((s: PreferencesState) => s.isLoading);

  useEffect(() => {
    if (isLoading || prefsLoading) return;

    if (isAuthenticated) {
      // Only gate behind the PIN screen when App Lock is enabled AND this device has a PIN set
      if (isUnlocked || !hasPin || !appLockEnabled) {
        if (!isUnlocked) unlock();
        void restoreLastRoute(router);
      } else {
        router.replace('/auth-lock');
      }
    } else {
      router.replace('/(auth)/welcome');
    }
  }, [isLoading, prefsLoading, isAuthenticated, isUnlocked, hasPin, appLockEnabled, unlock]);

  return (
    <View style={[styles.container, { backgroundColor: palette.bg }]}>
      <KudiLogo size={72} mode="loader" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  }
});
