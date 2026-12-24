import '../src/lib/polyfills';
import React, { useEffect } from 'react';
import { View, AppState, Platform } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '../src/lib/queryClient';
import { useWalletRealtimeSync } from '../src/hooks/useKudiWallet';
import { ThemeProvider } from '@react-navigation/native';
import { Stack, router, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { configureReanimatedLogger, ReanimatedLogLevel } from 'react-native-reanimated';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { useAppPalette, buildNavigationTheme, isLight } from '../src/lib/theme';
import { useAuthStore, AuthState } from '../src/store/auth.store';
import { usePreferencesStore, PreferencesState } from '../src/store/preferences.store';
import { useChainsStore } from '../src/store/chains.store';
import { connectSocket, disconnectSocket } from '../src/lib/socket';
import { hapticsDiagnostics } from '../src/lib/haptics';
import { saveLastRoute } from '../src/lib/lastRoute';
import { subscribeNotificationTaps } from '../src/lib/notifications';

import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PrivyProvider } from '@privy-io/expo';
import { AppModalProvider } from '../src/components/ui/AppModal';
import { MaintenanceOverlay } from '../src/components/MaintenanceOverlay';
import { FullOverlayLoader } from '../src/components/ui/FullOverlayLoader';

// Silence Reanimated 4 strict-mode warnings triggered internally by @gorhom/bottom-sheet v5
configureReanimatedLogger({
  level: ReanimatedLogLevel.warn,
  strict: false,
});

// Prevent splash screen from auto-hiding until fonts are loaded (Percel pattern)
SplashScreen.preventAutoHideAsync().catch(() => {});

const PRIVY_APP_ID = process.env.EXPO_PUBLIC_PRIVY_APP_ID || 'cmtmzjobd00t30dl1qgujdr3q';
const PRIVY_CLIENT_ID = process.env.EXPO_PUBLIC_PRIVY_CLIENT_ID || 'client-WY6d6pUg2dkvrS463vs1KCs3xcRyhb5D1N5o69okqGpzq';

function WalletRealtimeBootstrap() {
  useWalletRealtimeSync();
  return null;
}

const TAB_ROUTES = new Set([
  '/(tabs)',
  '/(tabs)/index',
  '/(tabs)/history',
  '/(tabs)/insights',
  '/(tabs)/card',
  '/history',
  '/insights',
  '/card',
]);

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono_400Regular: require('../assets/fonts/SpaceMono-Regular.ttf'),
    'Space Mono': require('../assets/fonts/SpaceMono-Regular.ttf'),
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
    Nunito_400Regular: require('../assets/fonts/Nunito-Regular.ttf'),
    Nunito_700Bold: require('../assets/fonts/Nunito-Bold.ttf'),
    Nunito: require('../assets/fonts/Nunito-Bold.ttf'),
    SmoochSans_800ExtraBold: require('../assets/fonts/SmoochSans-ExtraBold.ttf'),
    ShareTechMono_400Regular: require('../assets/fonts/ShareTechMono-Regular.ttf'),
    Inter_700Bold: require('../assets/fonts/Inter-Bold.ttf'),
    'Smooch Sans': require('../assets/fonts/SmoochSans-ExtraBold.ttf'),
    'Share Tech Mono': require('../assets/fonts/ShareTechMono-Regular.ttf'),
    'Inter': require('../assets/fonts/Inter-Bold.ttf'),
  });

  const palette = useAppPalette();
  const hydrateAuth = useAuthStore((s: AuthState) => s.hydrate);
  const hydratePreferences = usePreferencesStore((s: PreferencesState) => s.hydrate);
  const user = useAuthStore((s: AuthState) => s.user);
  const accessToken = useAuthStore((s: AuthState) => s.accessToken);
  const isAuthenticated = useAuthStore((s: AuthState) => s.isAuthenticated);
  const isUnlocked = useAuthStore((s: AuthState) => s.isUnlocked);
  const appLockEnabled = usePreferencesStore((s: PreferencesState) => s.appLockEnabled);
  const pathname = usePathname();

  useEffect(() => {
    if (isAuthenticated && isUnlocked && pathname) {
      void saveLastRoute(pathname);
    }
  }, [isAuthenticated, isUnlocked, pathname]);

  useEffect(() => {
    if (!loaded || !isAuthenticated || !isUnlocked) return;

    return subscribeNotificationTaps((target) => {
      try {
        if (TAB_ROUTES.has(target.pathname)) {
          router.push(target.pathname as any);
          return;
        }

        if (!router.canGoBack()) {
          router.replace('/(tabs)' as any);
          setTimeout(() => {
            router.push({ pathname: target.pathname as any, params: target.params });
          }, 0);
        } else {
          router.push({ pathname: target.pathname as any, params: target.params });
        }
      } catch (err) {
        console.warn('[Notifications] Deep-link navigation failed:', err);
      }
    });
  }, [loaded, isAuthenticated, isUnlocked]);

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    void hydrateAuth();
    void hydratePreferences();
    void useChainsStore.getState().hydrate();
  }, [hydrateAuth, hydratePreferences]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void useChainsStore.getState().hydrate();
      }
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (__DEV__) void hapticsDiagnostics();
  }, []);

  const backgroundedAtRef = React.useRef<number | null>(null);

  useEffect(() => {
    if (!appLockEnabled) {
      backgroundedAtRef.current = null;
      return;
    }
    const GRACE_MS = 30_000;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        backgroundedAtRef.current = Date.now();
      } else if (state === 'active') {
        const bgAt = backgroundedAtRef.current;
        backgroundedAtRef.current = null;
        if (bgAt && Date.now() - bgAt >= GRACE_MS) {
          const auth = useAuthStore.getState();
          // Only lock when there is a PIN to verify against and the app was
          // actually backgrounded beyond the grace window (so quick switches to
          // Gmail/clipboard or system biometric sheets never lock the user out).
          if (auth.isUnlocked && auth.hasPin) {
            auth.lock();
          }
        }
      }
    });
    return () => subscription.remove();
  }, [appLockEnabled]);

  useEffect(() => {
    if (isAuthenticated && user?.id) {
      connectSocket(user.id, accessToken);
    } else {
      disconnectSocket();
    }
  }, [isAuthenticated, user?.id, accessToken]);

  useEffect(() => {
    if (loaded) {
      void SplashScreen.hideAsync().catch(() => {});
    }
  }, [loaded]);


  if (!loaded) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.bg }} />
    );
  }

  const content = (
    <QueryClientProvider client={queryClient}>
      <WalletRealtimeBootstrap />
      <ThemeProvider value={buildNavigationTheme(palette)}>
        <AppModalProvider>
          <StatusBar style={isLight(palette.bg) ? 'dark' : 'light'} />
          <MaintenanceOverlay />
          <FullOverlayLoader />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(auth)" />
            <Stack.Screen name="auth-lock" />
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="qr-scanner" options={{ presentation: 'modal' }} />
            <Stack.Screen name="transaction-details" options={{ presentation: 'modal' }} />
          </Stack>
        </AppModalProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {Platform.OS === 'web' ? (
          content
        ) : (
          <PrivyProvider appId={PRIVY_APP_ID} clientId={PRIVY_CLIENT_ID}>
            {content}
          </PrivyProvider>
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

