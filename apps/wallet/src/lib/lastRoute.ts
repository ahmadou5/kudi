import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { router as ExpoRouter } from 'expo-router';

type AppRouter = typeof ExpoRouter;

const LAST_ROUTE_KEY = 'kudi_last_route';
const DEFAULT_ROUTE = '/(tabs)';
const MAX_RESTORE_AGE_MS = 30 * 60 * 1000; // 30 minutes

const IGNORED_PREFIXES = [
  '/(auth)',
  '/welcome',
  '/auth-lock',
  '/qr-scanner',
  '/transaction-details'
];

const TAB_ROUTES = new Set([
  '/(tabs)',
  '/(tabs)/index',
  '/(tabs)/history',
  '/(tabs)/insights',
  '/(tabs)/card',
  '/history',
  '/insights',
  '/card'
]);

export function isRestorableRoute(pathname: string | null | undefined): pathname is string {
  if (!pathname || pathname === '/' || pathname === '/index') return false;
  return !IGNORED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export async function saveLastRoute(pathname: string): Promise<void> {
  if (!isRestorableRoute(pathname)) return;
  const payload = JSON.stringify({ pathname, savedAt: Date.now() });
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') localStorage.setItem(LAST_ROUTE_KEY, payload);
      return;
    }
    await SecureStore.setItemAsync(LAST_ROUTE_KEY, payload);
  } catch {
    // non-fatal
  }
}

export async function getRestorableRoute(maxAgeMs = MAX_RESTORE_AGE_MS): Promise<string> {
  try {
    const raw =
      Platform.OS === 'web'
        ? (typeof window !== 'undefined' ? localStorage.getItem(LAST_ROUTE_KEY) : null)
        : await SecureStore.getItemAsync(LAST_ROUTE_KEY);
    if (!raw) return DEFAULT_ROUTE;
    const parsed = JSON.parse(raw) as { pathname?: string; savedAt?: number };
    if (
      parsed?.pathname &&
      isRestorableRoute(parsed.pathname) &&
      typeof parsed.savedAt === 'number' &&
      Date.now() - parsed.savedAt <= maxAgeMs
    ) {
      return parsed.pathname;
    }
  } catch {
    // ignore malformed storage
  }
  return DEFAULT_ROUTE;
}

/**
 * Restores the user's last screen while preserving the Home (`/(tabs)`) back stack.
 *
 * Calling `router.replace('/settings')` directly wipes the root stack so the
 * user has nowhere to go back to. Instead, for any non-tab screen we seat
 * `/(tabs)` at the root first, then push the target route on top so Back always
 * returns cleanly to Home (and for `/settings/<subpage>`, returns to `/settings`
 * first).
 */
export async function restoreLastRoute(navRouter: AppRouter, maxAgeMs = MAX_RESTORE_AGE_MS): Promise<void> {
  const target = await getRestorableRoute(maxAgeMs);

  if (TAB_ROUTES.has(target)) {
    navRouter.replace(target as any);
    return;
  }

  // Seat Home tabs at the bottom of the stack first
  navRouter.replace(DEFAULT_ROUTE as any);

  setTimeout(() => {
    if (target.startsWith('/settings/') && target !== '/settings/index') {
      navRouter.push('/settings' as any);
      setTimeout(() => {
        navRouter.push(target as any);
      }, 20);
    } else {
      navRouter.push(target as any);
    }
  }, 0);
}

/** Safe back navigation that falls back to Home if the stack has no previous screen. */
export function safeGoBack(navRouter: AppRouter, fallback = DEFAULT_ROUTE): void {
  if (navRouter.canGoBack()) {
    navRouter.back();
  } else {
    navRouter.replace(fallback as any);
  }
}

export async function clearLastRoute(): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') localStorage.removeItem(LAST_ROUTE_KEY);
      return;
    }
    await SecureStore.deleteItemAsync(LAST_ROUTE_KEY);
  } catch {
    // non-fatal
  }
}

