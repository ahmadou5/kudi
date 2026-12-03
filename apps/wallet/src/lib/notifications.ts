import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { API_BASE_URL } from './sdk';
import { useAuthStore } from '../store/auth.store';

// Guard: setNotificationHandler crashes in Expo Go (no native module).
// Wrap in try/catch so the module loads safely even without a dev build.
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });

  if (Platform.OS === 'android') {
    Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#10B981',
    }).catch(() => {});
  }
} catch (err) {
  // Running in Expo Go without native push support — safe to ignore.
  console.warn('[Notifications] Native push module not available (Expo Go). Skipping handler setup.');
}

export async function registerPushToken(userId?: string): Promise<{ success: boolean; token?: string; error?: string }> {
  try {
    if (Platform.OS === 'web') {
      return { success: false, error: 'Push notifications not supported on web' };
    }

    // Gracefully bail out if the native module isn't available (Expo Go)
    let existingStatus: Notifications.PermissionStatus;
    try {
      const perms = await Notifications.getPermissionsAsync();
      existingStatus = perms.status;
    } catch {
      return { success: false, error: 'ExpoPushTokenManager native module not available. Use a development build.' };
    }

    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      return { success: false, error: 'Push notification permission was not granted' };
    }

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId ??
      undefined;

    let token: string | undefined;
    try {
      const tokenData = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
      token = tokenData.data;
    } catch (err: any) {
      return { success: false, error: `getExpoPushTokenAsync failed: ${err?.message}` };
    }

    if (token) {
      const accessToken = useAuthStore.getState().accessToken;
      if (!accessToken) {
        return { success: false, token, error: 'Not authenticated yet — push token will register after login' };
      }

      try {
        const res = await fetch(`${API_BASE_URL}/api/v1/auth/push-token`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`
          },
          body: JSON.stringify({ token, userId })
        });
        if (!res.ok) {
          console.warn('[PushToken] Server registration failed with status:', res.status);
          return { success: false, token, error: `Server returned ${res.status}` };
        }
      } catch (err: any) {
        console.warn('[PushToken] Server registration network error:', err?.message);
        return { success: false, token, error: err?.message };
      }
    }

    return { success: true, token };
  } catch (err: any) {
    console.warn('[PushToken] Unexpected error:', err?.message || err);
    return { success: false, error: err?.message || String(err) };
  }
}

export interface NotificationTarget {
  pathname: string;
  params?: Record<string, string>;
}

const handledNotificationIds = new Set<string>();

export function resolveNotificationTarget(
  data: Record<string, any> | undefined
): NotificationTarget | null {
  if (!data || typeof data !== 'object') return null;

  if (typeof data.route === 'string') {
    const trimmed = data.route.trim();
    if (trimmed.startsWith('/')) {
      return { pathname: trimmed };
    }
  }

  if (data.type === 'DEPOSIT_RECEIVED' || data.type === 'PAYMENT_RECEIVED') {
    if (data.txHash && data.amountUSDC !== undefined && data.amountUSDC !== null && data.amountUSDC !== '') {
      const tokenSymbol = String(data.tokenSymbol || 'USDC');
      const amountNum = Number(data.amountUSDC);
      const formattedAmount = Number.isFinite(amountNum) ? amountNum.toFixed(2) : String(data.amountUSDC);
      return {
        pathname: '/transaction-details',
        params: {
          id: String(data.txHash),
          ref: String(data.txHash),
          txHash: String(data.txHash),
          title: 'Deposit Received',
          amount: `+${formattedAmount} ${tokenSymbol}`,
          status: 'CONFIRMED',
          isDeposit: 'true',
          direction: 'deposit',
          chain: String(data.chain || ''),
          tokenSymbol,
        },
      };
    }
    return { pathname: '/(tabs)/history' };
  }

  return null;
}

export function subscribeNotificationTaps(
  onNavigate: (target: NotificationTarget) => void
): () => void {
  if (Platform.OS === 'web') {
    return () => {};
  }

  let active = true;
  let subscription: { remove: () => void } | null = null;

  const handleResponse = (response: Notifications.NotificationResponse | null | undefined) => {
    if (!active || !response) return;
    const id = response.notification?.request?.identifier;
    if (id && handledNotificationIds.has(id)) return;

    const data = response.notification?.request?.content?.data as Record<string, any> | undefined;
    const target = resolveNotificationTarget(data);
    if (!target) return;

    if (id) {
      handledNotificationIds.add(id);
    }
    onNavigate(target);
  };

  try {
    subscription = Notifications.addNotificationResponseReceivedListener(handleResponse);
  } catch (err: any) {
    console.warn('[Notifications] addNotificationResponseReceivedListener unavailable:', err?.message);
  }

  try {
    if (typeof Notifications.getLastNotificationResponseAsync === 'function') {
      Notifications.getLastNotificationResponseAsync()
        .then(handleResponse)
        .catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Notifications] getLastNotificationResponseAsync unavailable:', err?.message);
  }

  return () => {
    active = false;
    try {
      subscription?.remove();
    } catch {
      // non-fatal
    }
  };
}

export async function triggerLocalTestNotification(title?: string, body?: string): Promise<string | null> {
  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: title || 'Kudi Wallet Alert 🚀',
        body: body || 'Push notifications are fully active and configured on your device.',
        sound: 'default',
      },
      trigger: null,
    });
  } catch (err: any) {
    console.warn('[Notifications] scheduleNotificationAsync failed (needs dev build):', err?.message);
    return null;
  }
}
