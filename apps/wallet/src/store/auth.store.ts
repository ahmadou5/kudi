import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { sdk, configureApiAuthBridge } from '../lib/sdk';
import { queryClient } from '../lib/queryClient';
import { clearLastRoute } from '../lib/lastRoute';
import { useRecipientsStore } from './recipients.store';

interface User {
  id: string;
  privyUserId?: string;
  email?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  dob?: string;
  avatarUrl?: string;
  phoneNumber?: string;
  kycTier?: string;
  kycStatus?: string;
  profileCompleted?: boolean;
  hasPin?: boolean;
}

interface WalletInfo {
  chain: string;
  address: string;
}

export interface AuthState {
  user: User | null;
  wallets: WalletInfo[];
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  isUnlocked: boolean;
  isLoading: boolean;
  pin: string;
  hasPin: boolean;

  hydrate: () => Promise<void>;
  sendPrivyOTP: (email: string) => Promise<{ success: boolean; error?: string }>;
  verifyPrivyOTP: (email: string, code: string, referralCode?: string) => Promise<{ success: boolean; error?: string }>;
  loginWithPrivy: (privyPayload: {
    privyToken?: string;
    privyUserId: string;
    email?: string;
    phoneNumber?: string;
    name?: string;
    referralCode?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  updateProfile: (data: {
    fullName?: string;
    firstName?: string;
    lastName?: string;
    username?: string;
    dob?: string;
    avatarUrl?: string;
    profileCompleted?: boolean;
  }) => Promise<{ success: boolean; error?: string }>;
  setWallets: (wallets: WalletInfo[]) => void;
  logout: () => Promise<void>;
  deleteAccount: (pin?: string) => Promise<{ success: boolean; error?: string }>;
  unlock: () => void;
  lock: () => void;
  verifyPin: (inputPin: string) => boolean;
  setPin: (newPin: string, currentPin?: string) => Promise<void>;
  cacheLocalPin: (verifiedPin: string) => Promise<void>;
  clearPin: () => Promise<void>;
}

const getSecureItem = async (key: string): Promise<string | null> => {
  try {
    if (Platform.OS === 'web') {
      return typeof window !== 'undefined' ? localStorage.getItem(key) : null;
    }
    return await SecureStore.getItemAsync(key);
  } catch (err) {
    console.warn(`SecureStore get error for key ${key}:`, err);
    return null;
  }
};

const setSecureItem = async (key: string, value: string): Promise<void> => {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') localStorage.setItem(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch (err) {
    console.warn(`SecureStore set error for key ${key}:`, err);
  }
};

const deleteSecureItem = async (key: string): Promise<void> => {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') localStorage.removeItem(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch (err) {
    console.warn(`SecureStore delete error for key ${key}:`, err);
  }
};

const pinStorageKey = (userId: string) =>
  `kudi_user_pin_${userId.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

const AVATAR_WEB_KEY = 'kudi_user_avatar';

const isOversizedAvatar = (avatarUrl?: string | null): boolean =>
  typeof avatarUrl === 'string' &&
  (avatarUrl.startsWith('data:image/') || avatarUrl.length > 512);

/**
 * Strips oversized base64 `data:image/` strings before writing `kudi_user` to
 * SecureStore (which enforces a 2048-byte limit on native devices). The full
 * avatar remains in memory (and on web in a separate localStorage key) and is
 * restored from the backend profile on cold launch.
 */
const persistUser = async (user: User): Promise<void> => {
  const safeUser: User = isOversizedAvatar(user.avatarUrl)
    ? { ...user, avatarUrl: undefined }
    : user;
  await setSecureItem('kudi_user', JSON.stringify(safeUser));
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      if (isOversizedAvatar(user.avatarUrl) && user.avatarUrl) {
        localStorage.setItem(AVATAR_WEB_KEY, user.avatarUrl);
      } else {
        localStorage.removeItem(AVATAR_WEB_KEY);
      }
    } catch {
      // Ignore storage quota errors on web
    }
  }
};

const clearPersistedWebAvatar = () => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      localStorage.removeItem(AVATAR_WEB_KEY);
    } catch {
      // Non-fatal
    }
  }
};

export const useAuthStore = create<AuthState>()((set, get) => ({
  user: null,
  wallets: [],
  accessToken: null,
  refreshToken: null,
  isAuthenticated: false,
  isUnlocked: false,
  isLoading: true,
  pin: '',
  hasPin: false,

  hydrate: async () => {
    try {
      const storedToken = await getSecureItem('kudi_access_token');
      const storedRefreshToken = await getSecureItem('kudi_refresh_token');
      const storedUser = await getSecureItem('kudi_user');
      const storedWallets = await getSecureItem('kudi_wallets');

      if (storedToken && storedUser) {
        const parsedUser: User = JSON.parse(storedUser);
        let restoredAvatar = parsedUser.avatarUrl;
        if (!restoredAvatar && Platform.OS === 'web' && typeof window !== 'undefined') {
          try {
            restoredAvatar = localStorage.getItem(AVATAR_WEB_KEY) || undefined;
          } catch {
            // Non-fatal
          }
        }
        const user: User = restoredAvatar ? { ...parsedUser, avatarUrl: restoredAvatar } : parsedUser;
        const wallets = storedWallets ? JSON.parse(storedWallets) : [];
        sdk.setAuthToken(storedToken);
        sdk.setRefreshToken(storedRefreshToken);

        // Per-user PIN key; migrate the legacy unscoped key written by older builds
        let storedPin = await getSecureItem(pinStorageKey(user.id));
        if (!storedPin) {
          const legacyPin = await getSecureItem('kudi_user_pin');
          if (legacyPin) {
            storedPin = legacyPin;
            await setSecureItem(pinStorageKey(user.id), legacyPin);
          }
        }
        await deleteSecureItem('kudi_user_pin');

        set({
          user,
          wallets,
          accessToken: storedToken,
          refreshToken: storedRefreshToken,
          isAuthenticated: true,
          isUnlocked: false,
          isLoading: false,
          pin: storedPin || '',
          hasPin: !!storedPin
        });

        void useRecipientsStore.getState().hydrate(user.id);

        // Refresh server-side PIN status & stripped avatar once per launch
        if (user.hasPin === undefined || !user.avatarUrl) {
          void sdk
            .getUserProfile(user.id)
            .then((res: any) => {
              const fresh = res?.data?.user as User | undefined;
              const current = get().user;
              if (fresh && current?.id === fresh.id) {
                const updated: User = {
                  ...current,
                  ...(typeof fresh.hasPin === 'boolean' ? { hasPin: fresh.hasPin } : {}),
                  ...(fresh.avatarUrl && !current.avatarUrl ? { avatarUrl: fresh.avatarUrl } : {}),
                  ...(fresh.kycTier ? { kycTier: fresh.kycTier } : {}),
                  ...(fresh.kycStatus ? { kycStatus: fresh.kycStatus } : {}),
                };
                set({ user: updated });
                void persistUser(updated);
              }
            })
            .catch(() => {});
        }
      } else {
        set({ isAuthenticated: false, isLoading: false });
      }
    } catch (err) {
      console.error('Auth store hydration failed:', err);
      set({ isAuthenticated: false, isLoading: false });
    }
  },

  sendPrivyOTP: async (email: string) => {
    try {
      console.log('[AuthStore] Sending Privy OTP to:', email);
      const res = await sdk.sendPrivyOTP(email);
      if (res && (res.success || res.sent)) {
        return { success: true };
      }
      return { success: false, error: res?.error?.message || res?.message || 'Failed to send OTP code' };
    } catch (err: any) {
      console.error('[AuthStore] sendPrivyOTP error:', err);
      return { success: false, error: err?.message || 'Failed to send OTP code' };
    }
  },

  verifyPrivyOTP: async (email: string, code: string, referralCode?: string) => {
    try {
      set({ isLoading: true });
      console.log('[AuthStore] Verifying Privy OTP for:', email);
      const response = await sdk.verifyPrivyOTP(email, code, referralCode || undefined);
      console.log('[AuthStore] Verify OTP response:', response);

      if (response && response.success && response.data) {
        const { user, wallets, accessToken, refreshToken } = response.data;

        await setSecureItem('kudi_access_token', accessToken);
        if (refreshToken) await setSecureItem('kudi_refresh_token', refreshToken);
        await persistUser(user);
        if (wallets) await setSecureItem('kudi_wallets', JSON.stringify(wallets));

        sdk.setAuthToken(accessToken);
        sdk.setRefreshToken(refreshToken ?? null);

        const localPin = await getSecureItem(pinStorageKey(user.id));
        set({
          user,
          wallets: wallets || [],
          accessToken,
          refreshToken,
          isAuthenticated: true,
          isUnlocked: true,
          isLoading: false,
          pin: localPin || '',
          hasPin: !!localPin
        });

        void useRecipientsStore.getState().hydrate(user.id);

        return { success: true };
      } else {
        const errorMsg = response?.error?.message || response?.message || 'Invalid verification code';
        set({ isLoading: false });
        return { success: false, error: errorMsg };
      }
    } catch (err: any) {
      console.error('[AuthStore] verifyPrivyOTP error:', err);
      set({ isLoading: false });
      return { success: false, error: err?.message || 'Network connection failed' };
    }
  },

  loginWithPrivy: async (privyPayload) => {
    try {
      set({ isLoading: true });
      console.log('[AuthStore] Calling Privy auth payload:', privyPayload);
      const response = await sdk.authenticatePrivy(privyPayload);
      console.log('[AuthStore] Privy auth response:', response);

      if (response && response.success && response.data) {
        const { user, wallets, accessToken, refreshToken } = response.data;

        await setSecureItem('kudi_access_token', accessToken);
        if (refreshToken) await setSecureItem('kudi_refresh_token', refreshToken);
        await persistUser(user);
        if (wallets) await setSecureItem('kudi_wallets', JSON.stringify(wallets));

        sdk.setAuthToken(accessToken);
        sdk.setRefreshToken(refreshToken ?? null);

        const localPin = await getSecureItem(pinStorageKey(user.id));
        set({
          user,
          wallets: wallets || [],
          accessToken,
          refreshToken,
          isAuthenticated: true,
          isUnlocked: true,
          isLoading: false,
          pin: localPin || '',
          hasPin: !!localPin
        });

        void useRecipientsStore.getState().hydrate(user.id);

        return { success: true };
      } else {
        const errorMsg = response?.error?.message || response?.message || 'Privy authentication failed';
        set({ isLoading: false });
        return { success: false, error: errorMsg };
      }
    } catch (err: any) {
      console.error('Privy auth error details:', err?.message, err?.stack || err);
      set({ isLoading: false });
      return { success: false, error: err?.message || 'Network connection failed' };
    }
  },

  setWallets: (wallets: WalletInfo[]) => {
    set({ wallets });
    void setSecureItem('kudi_wallets', JSON.stringify(wallets));
  },

  logout: async () => {
    try {
      await sdk.logout();
    } catch {
      // Best-effort server token revocation before clearing local session
    }
    await deleteSecureItem('kudi_access_token');
    await deleteSecureItem('kudi_refresh_token');
    await deleteSecureItem('kudi_user');
    await deleteSecureItem('kudi_wallets');
    clearPersistedWebAvatar();
    await clearLastRoute();
    queryClient.clear();
    sdk.setAuthToken(null);
    sdk.setRefreshToken(null);
    useRecipientsStore.getState().clear();
    set({
      user: null,
      wallets: [],
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      isUnlocked: false,
      isLoading: false,
      pin: '',
      hasPin: false
    });
  },

  deleteAccount: async (pin?: string) => {
    const currentUser = get().user;
    if (!currentUser?.id) {
      return { success: false, error: 'No active user session found.' };
    }

    const effectivePin = pin || get().pin || undefined;

    try {
      const res: any = await sdk.deleteAccount(currentUser.id, effectivePin);
      if (!res || res.success === false) {
        const msg =
          res?.error?.message ||
          res?.message ||
          'Could not delete your account. Please try again.';
        return { success: false, error: msg };
      }
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Could not reach the server to delete your account.'
      };
    }

    await deleteSecureItem(pinStorageKey(currentUser.id));
    await useRecipientsStore.getState().purgeUser(currentUser.id);
    await get().logout();
    return { success: true };
  },

  unlock: () => {
    set({ isUnlocked: true });
  },

  updateProfile: async (data: {
    fullName?: string;
    firstName?: string;
    lastName?: string;
    username?: string;
    dob?: string;
    avatarUrl?: string;
    profileCompleted?: boolean;
  }) => {
    const currentUser = get().user;
    if (!currentUser) return { success: false, error: 'User not logged in' };

    const calculatedFullName =
      data.fullName ||
      (data.firstName && data.lastName
        ? `${data.firstName.trim()} ${data.lastName.trim()}`
        : currentUser.fullName);

    try {
      const res: any = await sdk.updateUserProfile(currentUser.id, {
        ...data,
        fullName: calculatedFullName
      });

      if (!res || res.success === false) {
        const errorMsg =
          res?.error?.message ||
          (typeof res?.message === 'string' ? res.message : null) ||
          'Failed to update profile. Please try again.';
        return { success: false, error: errorMsg };
      }

      const serverUser = res?.data?.user as Partial<User> | undefined;
      const updatedUser: User = {
        ...currentUser,
        ...data,
        ...(serverUser || {}),
        fullName: serverUser?.fullName || calculatedFullName,
        avatarUrl: data.avatarUrl ?? serverUser?.avatarUrl ?? currentUser.avatarUrl
      };

      set({ user: updatedUser });
      await persistUser(updatedUser);
      return { success: true };
    } catch (e: any) {
      console.warn('Failed to sync profile update with server:', e);
      return {
        success: false,
        error: e?.message || 'Could not reach the server to save your profile.'
      };
    }
  },

  lock: () => {
    set({ isUnlocked: false });
  },

  verifyPin: (inputPin: string) => {
    const storedPin = get().pin;
    if (!storedPin || !inputPin) return false;
    return inputPin === storedPin;
  },

  setPin: async (newPin: string, currentPin?: string) => {
    const currentUser = get().user;
    if (currentUser?.id) {
      const effectiveCurrentPin = currentPin || get().pin || undefined;
      let res: any;
      try {
        res = await sdk.setPin(currentUser.id, newPin, effectiveCurrentPin);
      } catch (e) {
        console.warn('Failed to sync PIN with server:', e);
        throw new Error('Could not save your PIN. Please check your connection and try again.');
      }
      if (res && res.success === false) {
        console.warn('PIN rejected by server:', res.message || res.error);
        throw new Error(res.message || 'Could not save your PIN. Please try again.');
      }
    }
    await setSecureItem(pinStorageKey(currentUser?.id || 'unknown'), newPin);
    await deleteSecureItem('kudi_user_pin');
    if (currentUser) {
      const updatedUser: User = { ...currentUser, hasPin: true };
      await persistUser(updatedUser);
      set({ user: updatedUser, pin: newPin, hasPin: true });
    } else {
      set({ pin: newPin, hasPin: true });
    }
  },

  cacheLocalPin: async (verifiedPin: string) => {
    if (verifiedPin.length !== 4) return;
    const currentUser = get().user;
    await setSecureItem(pinStorageKey(currentUser?.id || 'unknown'), verifiedPin);
    await deleteSecureItem('kudi_user_pin');
    set({ pin: verifiedPin, hasPin: true });
  },

  clearPin: async () => {
    const currentUser = get().user;
    if (currentUser?.id) {
      await deleteSecureItem(pinStorageKey(currentUser.id));
    }
    await deleteSecureItem('kudi_user_pin');
    set({ pin: '', hasPin: false });
  }
}));

// The SDK and authorizedApiFetch refresh on 401 by themselves; these hooks
// persist the new access token and end the local session when the refresh token
// is no longer accepted.
const handleTokenRefreshed = (accessToken: string) => {
  useAuthStore.setState({ accessToken });
  void setSecureItem('kudi_access_token', accessToken);
};

const handleAuthExpired = () => {
  console.warn('[AuthStore] Refresh token rejected — signing out');
  void useAuthStore.getState().logout();
};

sdk.setAuthHandlers({
  onTokenRefreshed: handleTokenRefreshed,
  onAuthExpired: handleAuthExpired,
});

configureApiAuthBridge({
  getAccessToken: () => useAuthStore.getState().accessToken,
  getRefreshToken: () => useAuthStore.getState().refreshToken,
  onTokenRefreshed: handleTokenRefreshed,
  onAuthExpired: handleAuthExpired,
});
