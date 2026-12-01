import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useAuthStore, AuthState } from '../src/store/auth.store';
import { useAppPalette } from '../src/lib/theme';
import { KudiLogo } from '../src/components/ui/KudiLogo';

import { registerPushToken } from '../src/lib/notifications';
import { getRestorableRoute } from '../src/lib/lastRoute';

export default function IndexScreen() {
  const palette = useAppPalette();
  const isAuthenticated = useAuthStore((s: AuthState) => s.isAuthenticated);
  const isUnlocked = useAuthStore((s: AuthState) => s.isUnlocked);
  const isLoading = useAuthStore((s: AuthState) => s.isLoading);
  const hasPin = useAuthStore((s: AuthState) => s.hasPin);

  useEffect(() => {
    if (isLoading) return;

    if (isAuthenticated) {
      // Auto-register push token in background if permission is granted
      registerPushToken().catch(() => {});

      // Only gate behind the PIN screen when this device actually has a PIN set
      if (isUnlocked || !hasPin) {
        void getRestorableRoute().then((target) => {
          router.replace(target as any);
        });
      } else {
        router.replace('/auth-lock');
      }
    } else {
      router.replace('/(auth)/welcome');
    }
  }, [isLoading, isAuthenticated, isUnlocked, hasPin]);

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
