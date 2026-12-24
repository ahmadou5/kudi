import { useState, useRef, useEffect } from 'react';
import { create } from 'zustand';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TabType } from '../components/TabBar';
import { useAuthStore } from '../store/auth.store';
import { usePreferencesStore } from '../store/preferences.store';
import { useChainsStore, findChain } from '../store/chains.store';
import { sdk, authorizedApiFetch } from '../lib/sdk';
import { socket } from '../lib/socket';

type CryptoWithdrawalStatus = 'PENDING' | 'BROADCAST' | 'CONFIRMED' | 'FAILED' | 'CANCELLED';

interface CryptoSendResult {
  reference: string;
  status: CryptoWithdrawalStatus;
  txHash?: string;
  chain: string;
  toAddress: string;
  amountUSDC: string;
  newBalanceUSDC: string;
}

export interface DepositNotificationPayload {
  amountUSDC: number;
  chain: string;
  txHash?: string;
}

const useDepositNoticeStore = create<{
  depositNotification: DepositNotificationPayload | null;
  setDepositNotification: (payload: DepositNotificationPayload | null) => void;
}>()((set) => ({
  depositNotification: null,
  setDepositNotification: (depositNotification) => set({ depositNotification }),
}));

// Singleton guards so Socket.io listeners and push token registration never
// duplicate even if re-rendered or mounted across multiple screens.
let activeRealtimeUserId: string | null = null;
let lastPushRegisteredUserId: string | null = null;

/**
 * Mounts Socket.io realtime wallet listeners and registers the Expo push token
 * ONCE per authenticated user session. Call this exclusively from `app/_layout.tsx`.
 */
export function useWalletRealtimeSync() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id || '');
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const pushNotificationsEnabled = usePreferencesStore((s) => s.pushNotificationsEnabled);
  const prefsLoading = usePreferencesStore((s) => s.isLoading);

  useEffect(() => {
    if (!isAuthenticated || !userId) {
      lastPushRegisteredUserId = null;
      return;
    }
    if (prefsLoading || !pushNotificationsEnabled) return;
    if (lastPushRegisteredUserId === userId) return;

    lastPushRegisteredUserId = userId;
    void import('../lib/notifications').then(({ registerPushToken }) => {
      registerPushToken(userId).catch((err) => {
        console.warn('[PushToken] Registration error:', err);
      });
    });
  }, [isAuthenticated, userId, pushNotificationsEnabled, prefsLoading]);

  useEffect(() => {
    if (!isAuthenticated || !userId) {
      activeRealtimeUserId = null;
      return;
    }
    if (activeRealtimeUserId === userId) return;
    activeRealtimeUserId = userId;

    let bannerTimeout: ReturnType<typeof setTimeout> | null = null;

    const handleDepositReceived = (data: any) => {
      console.log('💰 [Socket] Deposit Received event:', data);

      // 1. Optimistically update balance cache immediately
      if (data?.newBalanceUSDC !== undefined) {
        queryClient.setQueryData(['balance', userId], (oldData: any) => {
          if (!oldData) return { balanceUSDC: String(data.newBalanceUSDC) };
          return {
            ...oldData,
            balanceUSDC: String(data.newBalanceUSDC),
          };
        });
      }

      // 2. Trigger immediate background refetch for balance, transactions, and notifications
      queryClient.refetchQueries({ queryKey: ['balance', userId] });
      queryClient.refetchQueries({ queryKey: ['transactions', userId] });
      queryClient.refetchQueries({ queryKey: ['notifications', userId] });

      if (data && data.amountUSDC) {
        const isFiat = Number(data.amountNGN) > 0;
        const matchedChain = !isFiat ? findChain(useChainsStore.getState().chains, data.chain) : undefined;
        const chainTitle = isFiat
          ? 'Bank Transfer'
          : matchedChain?.name || (data.chain === 'monad' ? 'Monad' : data.chain === 'stellar' ? 'Stellar' : 'Solana Network');
        const tokenLabel = matchedChain?.tokenSymbol || (data.chain === 'monad' ? 'AUSD' : 'USDC');
        useDepositNoticeStore.getState().setDepositNotification({
          amountUSDC: Number(data.amountUSDC),
          chain: isFiat ? 'ngn' : (data.chain || 'solana'),
          txHash: data.txHash || data.reference,
        });

        const bannerBody = isFiat
          ? `+₦${Math.round(Number(data.amountNGN)).toLocaleString('en-NG')} (+${Number(data.amountUSDC).toFixed(2)} USDC) received via bank transfer. Balance updated.`
          : `+${Number(data.amountUSDC).toFixed(2)} ${tokenLabel} landed on ${chainTitle}. Balance updated.`;

        const prefs = usePreferencesStore.getState();
        if (prefs.pushNotificationsEnabled && prefs.txAlertsEnabled) {
          void import('../lib/notifications').then(({ triggerLocalTestNotification }) => {
            triggerLocalTestNotification('Deposit Received', bannerBody).catch(() => {});
          });
        }

        if (bannerTimeout) clearTimeout(bannerTimeout);
        bannerTimeout = setTimeout(() => {
          useDepositNoticeStore.getState().setDepositNotification(null);
        }, 6000);
      }
    };

    const handleVirtualAccountReady = (data: any) => {
      const currency = String(data?.currency || '').toUpperCase();
      queryClient.refetchQueries({ queryKey: ['virtualAccounts', userId] });
      queryClient.refetchQueries({ queryKey: ['notifications', userId] });
      if (currency && usePreferencesStore.getState().pushNotificationsEnabled) {
        void import('../lib/notifications').then(({ triggerLocalTestNotification }) => {
          triggerLocalTestNotification(
            `Your ${currency} Account is Ready`,
            `Your ${currency} virtual account is active. You can now receive ${currency} transfers.`
          ).catch(() => {});
        });
      }
    };

    socket.on('deposit:received', handleDepositReceived);
    socket.on('virtual_account:ready', handleVirtualAccountReady);

    return () => {
      if (bannerTimeout) clearTimeout(bannerTimeout);
      socket.off('deposit:received', handleDepositReceived);
      socket.off('virtual_account:ready', handleVirtualAccountReady);
      if (activeRealtimeUserId === userId) {
        activeRealtimeUserId = null;
      }
    };
  }, [isAuthenticated, userId, queryClient]);
}

export function useKudiWallet() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabType>('home');
  const user = useAuthStore((s) => s.user);
  const userId = user?.id || '';

  const [spendSuccess, setSpendSuccess] = useState<string | null>(null);
  const [cryptoSendResult, setCryptoSendResult] = useState<CryptoSendResult | null>(null);
  const depositNotification = useDepositNoticeStore((s) => s.depositNotification);
  const cryptoPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Clean up any active withdrawal polling timer when the consumer unmounts
  useEffect(() => {
    return () => {
      if (cryptoPollRef.current) {
        clearInterval(cryptoPollRef.current);
        cryptoPollRef.current = null;
      }
    };
  }, []);

  // Fetch live user balance from API
  const balanceQuery = useQuery({
    queryKey: ['balance', userId],
    queryFn: async () => {
      if (!userId) return null;
      const res = await sdk.getBalance(userId);
      return res?.data || null;
    },
    enabled: !!userId,
    refetchInterval: 10000
  });

  // Lightweight NGN rate poll (server holds the rate in memory; the worker
  // owns the upstream polling loop). Keeps the ₦ figures on the balance
  // cards moving in near-realtime between the slower balance refetches.
  const rateQuery = useQuery({
    queryKey: ['fx-rate', 'NGN'],
    queryFn: async () => {
      const res = await sdk.getCurrentRates();
      return res?.data || null;
    },
    refetchInterval: 5000,
    staleTime: 4000
  });

  // Fetch live user transactions activity feed from API
  const transactionsQuery = useQuery({
    queryKey: ['transactions', userId],
    queryFn: async () => {
      if (!userId) return [];
      const res = await sdk.getTransactions(userId);
      return res?.data?.transactions || [];
    },
    enabled: !!userId,
    refetchInterval: 10000
  });

  const balanceUSDC = balanceQuery.data?.balanceUSDC || '0.00';
  const rawBalances = (balanceQuery.data as any)?.balances || {};
  const balances = {
    USDC: Number(rawBalances.USDC ?? (parseFloat(balanceUSDC) || 0)),
    NGN: Number(rawBalances.NGN ?? 0),
    USD: Number(rawBalances.USD ?? 0),
    GBP: Number(rawBalances.GBP ?? 0),
    EUR: Number(rawBalances.EUR ?? 0),
  };
  // Prefer the dedicated 5s rate poll; fall back to the balance payload's
  // rate, then the static default.
  const rateNGN =
    (rateQuery.data as any)?.currentRateNGN ||
    balanceQuery.data?.currentRateNGN ||
    1585.50;
  const rawRates = (balanceQuery.data as any)?.rates || {};
  const fxRates = {
    USDC: 1,
    USD: Number(rawRates.USD ?? 1),
    EUR: Number(rawRates.EUR ?? 0.92),
    GBP: Number(rawRates.GBP ?? 0.79),
    NGN: rateNGN,
  };
  const dailyLimitNGN =
    typeof (balanceQuery.data as any)?.dailyLimitNGN === 'number'
      ? Number((balanceQuery.data as any).dailyLimitNGN)
      : undefined;
  const transactions = transactionsQuery.data || [];

  const resolveAccount = async (accountNumber: string, bankCode: string): Promise<string | null> => {
    try {
      const res = await sdk.resolveAccount(accountNumber, bankCode);
      const rawName =
        res?.data?.accountName ||
        (res?.data as any)?.account_name ||
        (res as any)?.accountName ||
        '';
      const cleaned = typeof rawName === 'string' ? rawName.trim() : '';
      const isPlaceholder =
        !cleaned ||
        /\bverified\s+(account|recipient|user)\b/i.test(cleaned) ||
        /^demo\s+account\b/i.test(cleaned) ||
        /^test\s+account\b/i.test(cleaned);
      if (res && res.success && !isPlaceholder) {
        return cleaned;
      }
      return null;
    } catch {
      return null;
    }
  };

  const spendToBank = async (
    amountUSDC: number,
    bankCode: string,
    accountNumber: string,
    accountName: string,
    pin: string,
    narration?: string
  ): Promise<{ success: boolean; status?: string; reference?: string; message?: string; code?: string }> => {
    const cleanName = String(accountName || '').trim();
    if (!cleanName || /\bverified\s+(account|recipient|user)\b/i.test(cleanName)) {
      return { success: false, message: 'Please verify the recipient account name before sending.' };
    }
    try {
      const res = await sdk.spendToBank({
        userId,
        pin,
        amountUSDC,
        bankCode,
        accountNumber,
        accountName: cleanName,
        narration: narration || 'Kudi Spend Payout'
      });

      if (res && res.success && res.data) {
        const data = res.data;
        const amountNGNStr = data.amountNGN ? `₦${data.amountNGN.toLocaleString()} NGN` : '';
        setSpendSuccess(`Successfully sent ${amountNGNStr}! Reference: ${data.reference || 'KUDI_SPEND'}`);
        queryClient.invalidateQueries({ queryKey: ['balance'] });
        queryClient.invalidateQueries({ queryKey: ['transactions'] });
        return { success: true, status: data.status, reference: data.reference };
      } else {
        const errorCode = res?.error?.code;
        const errorMsg = res?.error?.message || res?.message || 'Transaction failed';
        setSpendSuccess(`Spend Error: ${errorMsg}`);
        return { success: false, code: errorCode, message: errorMsg };
      }
    } catch (e: any) {
      const errorMsg = e?.message || 'Transaction could not be completed';
      setSpendSuccess(`Network error: ${errorMsg}`);
      return { success: false, message: errorMsg };
    }
  };

  /**
   * Send USDC on-chain to any external address.
   * Immediately debits balance + returns PENDING — then polls for CONFIRMED/FAILED.
   */
  const sendCrypto = async (params: {
    amountUSDC: number;
    toAddress: string;
    chain: string;
    pin: string;
    feeUSDC?: number;
  }): Promise<CryptoSendResult> => {
    const res = await sdk.sendCrypto({
      userId,
      pin: params.pin,
      amountUSDC: params.amountUSDC,
      toAddress: params.toAddress,
      chain: params.chain as any,
      feeUSDC: params.feeUSDC
    });

    if (!res || !res.success || !res.data) {
      throw new Error(res?.error?.message || res?.message || 'Crypto send failed');
    }

    const result: CryptoSendResult = {
      reference: res.data.reference,
      status: (res.data.status as CryptoWithdrawalStatus) || 'PENDING',
      chain: res.data.chain,
      toAddress: res.data.toAddress,
      amountUSDC: String(res.data.amountUSDC),
      newBalanceUSDC: String(res.data.newBalanceUSDC)
    };

    setCryptoSendResult(result);

    // Invalidate balance immediately (optimistic debit already happened on server)
    queryClient.invalidateQueries({ queryKey: ['balance'] });
    queryClient.invalidateQueries({ queryKey: ['transactions'] });

    // Start polling for status updates every 3 seconds
    if (cryptoPollRef.current) clearInterval(cryptoPollRef.current);
    cryptoPollRef.current = setInterval(async () => {
      try {
        const statusRes = await sdk.getCryptoWithdrawalStatus(result.reference);
        if (statusRes?.success && statusRes.data) {
          const updated: CryptoSendResult = {
            ...result,
            status: (statusRes.data.status as CryptoWithdrawalStatus) || 'PENDING',
            txHash: statusRes.data.txHash
          };
          setCryptoSendResult(updated);

          // Stop polling once terminal state reached
          if (
            statusRes.data.status === 'CONFIRMED' ||
            statusRes.data.status === 'FAILED' ||
            statusRes.data.status === 'CANCELLED'
          ) {
            if (cryptoPollRef.current) {
              clearInterval(cryptoPollRef.current);
              cryptoPollRef.current = null;
            }
            queryClient.invalidateQueries({ queryKey: ['balance'] });
            queryClient.invalidateQueries({ queryKey: ['transactions'] });
          }
        }
      } catch {
        // Silently ignore transient polling errors
      }
    }, 3000);

    return result;
  };

  const triggerRescan = async () => {
    try {
      await Promise.all([
        queryClient.refetchQueries({ queryKey: ['balance', userId] }),
        queryClient.refetchQueries({ queryKey: ['transactions', userId] }),
      ]);
    } catch {
      // Ignore transient errors
    }
  };

  const convertCurrency = async (
    fromAsset: 'USDC' | 'NGN' | 'USD' | 'GBP' | 'EUR',
    toAsset: 'USDC' | 'NGN' | 'USD' | 'GBP' | 'EUR',
    amount: number,
    pin?: string
  ): Promise<{ success: boolean; toAmount?: number; rate?: number; reference?: string; message?: string }> => {
    try {
      const res = await authorizedApiFetch('/api/v1/convert', {
        method: 'POST',
        body: JSON.stringify({ fromAsset, toAsset, amount, ...(pin ? { pin } : {}) }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        return { success: false, message: json?.message || json?.error?.message || 'Conversion failed' };
      }
      await queryClient.invalidateQueries({ queryKey: ['balance', userId] });
      await queryClient.invalidateQueries({ queryKey: ['transactions', userId] });
      return {
        success: true,
        toAmount: json?.data?.toAmount,
        rate: json?.data?.rate,
        reference: json?.data?.reference,
      };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Network error during conversion' };
    }
  };

  const provisionGlobalAccount = async (
    currency: 'USD' | 'GBP' | 'EUR'
  ): Promise<{ success: boolean; account?: any; message?: string }> => {
    if (!userId) return { success: false, message: 'Sign in required' };
    try {
      const res = await authorizedApiFetch(
        `/api/v1/users/${encodeURIComponent(userId)}/virtual-accounts/global`,
        {
          method: 'POST',
          body: JSON.stringify({ currency }),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        return { success: false, message: json?.message || json?.error?.message || `Could not provision ${currency} account` };
      }
      await queryClient.invalidateQueries({ queryKey: ['virtualAccounts', userId] });
      return { success: true, account: json?.data?.account };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Network error' };
    }
  };

  const spendGlobalBank = async (payload: {
    currency: 'USD' | 'GBP' | 'EUR';
    amount: number;
    recipientName: string;
    routingNumber?: string;
    accountNumber?: string;
    accountType?: 'checking' | 'savings';
    bankName?: string;
    sortCode?: string;
    iban?: string;
    bic?: string;
    narration?: string;
    pin: string;
  }): Promise<{ success: boolean; status?: string; reference?: string; provider?: string; message?: string; code?: string }> => {
    try {
      const res = await authorizedApiFetch('/api/v1/payout/global', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        return {
          success: false,
          code: json?.code || json?.error?.code,
          message: json?.message || json?.error?.message || `${payload.currency} transfer failed`,
        };
      }
      await queryClient.invalidateQueries({ queryKey: ['balance', userId] });
      await queryClient.invalidateQueries({ queryKey: ['transactions', userId] });
      return {
        success: true,
        status: json?.data?.status,
        reference: json?.data?.reference,
        provider: json?.data?.provider,
      };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Network error' };
    }
  };

  return {
    activeTab,
    setActiveTab,
    userId,
    balanceUSDC,
    balances,
    fxRates,
    rateNGN,
    dailyLimitNGN,
    transactions,
    isBalanceLoading: balanceQuery.isLoading,
    isTransactionsLoading: transactionsQuery.isLoading,
    refetchBalance: () => balanceQuery.refetch(),
    refetchTransactions: () => transactionsQuery.refetch(),
    triggerRescan,
    convertCurrency,
    provisionGlobalAccount,
    spendGlobalBank,
    spendSuccess,
    resolveAccount,
    spendToBank,
    sendCrypto,
    cryptoSendResult,
    setCryptoSendResult,
    depositNotification
  };
}
