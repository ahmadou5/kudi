import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '../store/auth.store';
import { sdk } from '../lib/sdk';

interface UserProfileData {
  user: {
    id: string;
    privyUserId?: string;
    email?: string;
    phoneNumber?: string;
    fullName?: string;
    username?: string;
    avatarUrl?: string;
    kycStatus?: string;
    kycTier?: string;
    hasPin?: boolean;
  };
  balanceUSDC: number;
  balanceNGN: number;
  dailyLimitNGN?: number;
  singleLimitNGN?: number;
  wallets: Array<{
    chain: string;
    address: string;
    metadata?: Record<string, any>;
  }>;
  virtualAccounts: Array<{
    accountNumber: string;
    accountName: string;
    bankName: string;
    bankCode: string;
    currency: string;
    provider: string;
    routingNumber?: string;
    iban?: string;
    bicSwift?: string;
    bic?: string;
    sortCode?: string;
    bankAddress?: string;
  }>;
}

export function useUserProfile() {
  const user = useAuthStore(s => s.user);
  const isAuthenticated = useAuthStore(s => s.isAuthenticated);

  return useQuery<UserProfileData>({
    queryKey: ['userProfile', user?.id],
    queryFn: async () => {
      if (!user?.id) throw new Error('User not logged in');
      const res = await sdk.getUserProfile(user.id);
      if (res && res.success && res.data) {
        const profileData = res.data as UserProfileData;
        // Sync newly provisioned wallets (e.g. Stellar backfill for existing users) into auth store
        if (Array.isArray(profileData.wallets) && profileData.wallets.length > 0) {
          const currentWallets = useAuthStore.getState().wallets;
          const currentKey = currentWallets.map((w) => `${w.chain}:${w.address}`).sort().join('|');
          const nextKey = profileData.wallets.map((w) => `${w.chain}:${w.address}`).sort().join('|');
          if (currentKey !== nextKey) {
            useAuthStore.getState().setWallets(
              profileData.wallets.map((w) => ({ chain: w.chain, address: w.address }))
            );
          }
        }
        // Keep KYC status/tier, hasPin, and avatar synced with fresh server profile
        const freshUser = profileData.user;
        const currentUser = useAuthStore.getState().user;
        if (freshUser && currentUser && currentUser.id === freshUser.id) {
          const nextKycTier = freshUser.kycTier ?? currentUser.kycTier;
          const nextKycStatus = freshUser.kycStatus ?? currentUser.kycStatus;
          const nextHasPin = typeof freshUser.hasPin === 'boolean' ? freshUser.hasPin : currentUser.hasPin;
          const nextAvatar = freshUser.avatarUrl ?? currentUser.avatarUrl;
          if (
            nextKycTier !== currentUser.kycTier ||
            nextKycStatus !== currentUser.kycStatus ||
            nextHasPin !== currentUser.hasPin ||
            nextAvatar !== currentUser.avatarUrl
          ) {
            useAuthStore.setState({
              user: {
                ...currentUser,
                kycTier: nextKycTier,
                kycStatus: nextKycStatus,
                hasPin: nextHasPin,
                avatarUrl: nextAvatar,
              },
            });
          }
        }
        return profileData;
      }

      const errorMessage =
        (res as any)?.error?.message ||
        (typeof res?.message === 'string' ? res.message : null) ||
        'Failed to load user profile';
      throw new Error(errorMessage);
    },
    refetchInterval: 15_000,
    enabled: isAuthenticated && !!user?.id
  });
}
