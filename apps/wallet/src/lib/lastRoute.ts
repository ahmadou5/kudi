import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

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

