import { z } from 'zod';
import {
  GlobalFiatCurrency,
  MultiCurrencyBalances,
  PaymentProviderId,
  PublicChainConfig,
  WalletAssetCode
} from '@kudi/types';

export const apiRoutes = {
  health: '/api/v1/health',
  healthConfig: '/api/v1/health/config',
  healthSweep: '/api/health/sweep',
  chains: '/api/v1/chains',
  convert: '/api/v1/convert',
  public: {
    stats: '/api/v1/public/stats'
  },
  auth: {
    login: '/api/v1/auth/login',
    setupAdmin: '/api/v1/auth/setup-admin',
    logout: '/api/v1/auth/logout',
    privyAuthenticate: '/api/v1/auth/privy-authenticate',
    privySendOtp: '/api/v1/auth/privy-send-otp',
    privyVerifyOtp: '/api/v1/auth/privy-verify-otp',
    refresh: '/api/v1/auth/refresh',
    verifyPin: '/api/v1/auth/pin/verify',
    pushToken: '/api/v1/auth/push-token',
    testNotification: '/api/v1/auth/test-notification'
  },
  users: {
    register: '/api/v1/users/register',
    setPin: '/api/v1/users/set-pin',
    byId: (userId = ':userId') => `/api/v1/users/${userId}`,
    profile: (userId = ':userId') => `/api/v1/users/${userId}/profile`,
    balance: (userId = ':userId') => `/api/v1/users/${userId}/balance`,
    transactions: (userId = ':userId') => `/api/v1/users/${userId}/transactions`,
    virtualAccounts: (userId = ':userId') => `/api/v1/users/${userId}/virtual-accounts`,
    globalVirtualAccounts: (userId = ':userId') => `/api/v1/users/${userId}/virtual-accounts/global`,
    notifications: (userId = ':userId') => `/api/v1/users/${userId}/notifications`,
    markNotificationsRead: (userId = ':userId') => `/api/v1/users/${userId}/notifications/read-all`,
    markNotificationRead: (userId = ':userId', notificationId = ':notificationId') =>
      `/api/v1/users/${userId}/notifications/${notificationId}/read`,
    deleteAccount: (userId = ':userId') => `/api/v1/users/${userId}`,
    pushToken: '/api/v1/users/push-token'
  },
  kyc: {
    verifyId: '/api/v1/kyc/verify-id',
    session: '/api/v1/kyc/session',
    sessionStatus: '/api/v1/kyc/session/status',
    websdk: '/api/v1/kyc/session/websdk'
  },
  payout: {
    resolveAccount: '/api/v1/payout/resolve-account',
    banks: '/api/v1/payout/banks',
    spend: '/api/v1/payout/spend',
    global: '/api/v1/payout/global',
    spendUser: '/api/v1/payout/spend-user',
    spendOnChain: '/api/v1/payout/spend-onchain',
    sponsorOnChainTransfer: '/api/v1/payout/sponsor-onchain-transfer',
    cashout: '/api/v1/payout/cashout',
    cryptoStatus: (reference = ':reference') => `/api/v1/payout/crypto-status/${reference}`,
    receipt: (reference = ':reference') => `/api/v1/payout/receipt/${reference}`
  },
  deposits: {
    rescan: '/api/v1/deposits/rescan',
    balance: (address = ':address') => `/api/v1/deposits/balance/${address}`,
    treasury: '/api/v1/deposits/treasury'
  },
  webhooks: {
    monnify: '/api/v1/webhooks/monnify',
    squad: '/api/v1/webhooks/squad',
    korapay: '/api/v1/webhooks/korapay',
    bachs: '/api/v1/webhooks/bachs',
    privy: '/api/v1/webhooks/privy'
  },
  support: {
    tickets: '/api/v1/support/tickets',
    ticketById: (id = ':id') => `/api/v1/support/tickets/${id}`,
    ticketMessages: (id = ':id') => `/api/v1/support/tickets/${id}/messages`,
    publicTickets: '/api/v1/support/public/tickets'
  },
  careers: {
    positions: '/api/v1/careers/positions',
    applications: '/api/v1/careers/applications'
  },
  rates: {
    current: '/api/v1/rates/current',
    fx: '/api/v1/rates/fx'
  },
  admin: {
    dashboard: '/api/v1/admin/dashboard',
    users: '/api/v1/admin/users',
    userById: (userId = ':userId') => `/api/v1/admin/users/${userId}`,
    userStatus: (userId = ':userId') => `/api/v1/admin/users/${userId}/status`,
    userRole: (userId = ':userId') => `/api/v1/admin/users/${userId}/role`,
    kyc: '/api/v1/admin/kyc',
    kycDecision: (userId = ':userId') => `/api/v1/admin/kyc/${userId}/decision`,
    transactions: '/api/v1/admin/transactions',
    rates: '/api/v1/admin/rates',
    rateOverride: '/api/v1/admin/rate-override',
    rateSpread: '/api/v1/admin/rates/spread',
    config: '/api/v1/admin/config',
    maintenance: '/api/v1/admin/config/maintenance',
    identityProvider: '/api/v1/admin/config/identity-provider',
    sweepConfig: '/api/v1/admin/config/sweep',
    settings: '/api/v1/admin/settings',
    complianceSettings: '/api/v1/admin/settings/compliance',
    failoverSettings: '/api/v1/admin/settings/failover',
    feeSettings: '/api/v1/admin/settings/fees',
    deposits: '/api/v1/admin/deposits',
    drips: '/api/v1/admin/drips',
    treasury: '/api/v1/admin/treasury',
    sweepsHealth: '/api/v1/admin/sweeps/health',
    sweepRequeue: (signature = ':signature') => `/api/v1/admin/sweeps/${signature}/requeue`,
    sweepRecheck: (signature = ':signature') => `/api/v1/admin/sweeps/${signature}/recheck`,
    operatorAlerts: '/api/v1/admin/operator-alerts',
    resolveOperatorAlert: (id = ':id') => `/api/v1/admin/operator-alerts/${id}/resolve`,
    setActiveProvider: '/api/v1/admin/set-active-provider',
    rails: '/api/v1/admin/rails',
    globalProviders: '/api/v1/admin/global-providers',
    setGlobalProvider: '/api/v1/admin/set-global-provider',
    exportReconciliationCsv: '/api/v1/admin/reconciliation/export-csv',
    broadcast: '/api/v1/admin/broadcast',
    broadcasts: '/api/v1/admin/broadcasts',
    chains: '/api/v1/admin/chains',
    chainsMode: '/api/v1/admin/chains/mode',
    chainsTestRpc: '/api/v1/admin/chains/test-rpc',
    chainById: (chainId = ':chainId') => `/api/v1/admin/chains/${chainId}`,
    chainToggle: (chainId = ':chainId') => `/api/v1/admin/chains/${chainId}/toggle`,
    chainTokens: (chainId = ':chainId') => `/api/v1/admin/chains/${chainId}/tokens`,
    chainToken: (chainId = ':chainId', symbol = ':symbol') => `/api/v1/admin/chains/${chainId}/tokens/${symbol}`,
    supportTickets: '/api/v1/admin/support/tickets',
    supportTicketById: (id = ':id') => `/api/v1/admin/support/tickets/${id}`,
    supportTicketReply: (id = ':id') => `/api/v1/admin/support/tickets/${id}/reply`,
    careerPositions: '/api/v1/admin/careers/positions',
    careerPositionById: (id = ':id') => `/api/v1/admin/careers/positions/${id}`,
    careerApplications: '/api/v1/admin/careers/applications',
    careerApplicationById: (id = ':id') => `/api/v1/admin/careers/applications/${id}`
  },
  bills: {
    pay: '/api/v1/bills/pay'
  },
  referral: {
    overview: '/api/v1/referral/overview'
  }
} as const;

export const apiResponseSchema = z
  .object({
    success: z.boolean().optional(),
    message: z.string().optional(),
    data: z.unknown().optional(),
    error: z.unknown().optional()
  })
  .passthrough();

export type ApiResponse<T = any> = Omit<z.infer<typeof apiResponseSchema>, 'data' | 'error'> & {
  data?: T;
  error?: any;
};

// ==========================================
// Transfer Types (pila pattern - moved from SDK to api-contracts)
// ==========================================

export const transferMetadataSchema = z.object({
  signingProvider: z.string().default('privy'),
  walletId: z.string(),
  asset: z.string(),
  toAddress: z.string(),
  chain: z.string(),
  duration: z.number().optional(),
  type: z.string().optional(),
  fee: z.string().optional()
});

export type TransferMetadata = z.infer<typeof transferMetadataSchema>;

export const performTransferResultSchema = z.object({
  success: z.boolean(),
  txHash: z.string().optional(),
  status: z.enum(['completed', 'failed']),
  duration: z.number(),
  metadata: transferMetadataSchema
});

export type PerformTransferResult = z.infer<typeof performTransferResultSchema>;

export const updateTransferResultInputSchema = z.object({
  txID: z.string(),
  status: z.enum(['completed', 'failed']),
  txHash: z.string().optional(),
  createdAt: z.date().optional(),
  failureReason: z.string().optional()
});

export type UpdateTransferResultInput = z.infer<typeof updateTransferResultInputSchema>;

export const updateTransferResultOutputSchema = z.object({
  success: z.boolean(),
  metadata: transferMetadataSchema,
  duration: z.number()
});

export type UpdateTransferResultOutput = z.infer<typeof updateTransferResultOutputSchema>;

// ==========================================
// Crypto Address Validation Schemas
// ==========================================

export const evmAddressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'Invalid EVM address');
export type EvmAddress = z.infer<typeof evmAddressSchema>;

export const solanaAddressSchema = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'Invalid Solana address');
export type SolanaAddress = z.infer<typeof solanaAddressSchema>;

export const stellarAddressSchema = z.string().regex(/^G[A-Z2-7]{55}$/, 'Invalid Stellar address');
export type StellarAddress = z.infer<typeof stellarAddressSchema>;

// ==========================================
// API Response Data Interfaces
// ==========================================

export interface AuthUserData {
  id: string;
  privyUserId?: string;
  email?: string;
  phoneNumber?: string;
  fullName?: string;
  username?: string;
  avatarUrl?: string;
  role?: string;
  status?: string;
  kycTier?: string;
  kycStatus?: string;
  kycMethod?: string;
  kycRejectionReason?: string | null;
  hasPin?: boolean;
  wallets?: Array<{ chain: string; address: string }>;
}

export interface AuthResponseData {
  user: AuthUserData;
  wallets?: Array<{ chain: string; address: string }>;
  accessToken: string;
  refreshToken?: string;
  tokens?: {
    accessToken: string;
    refreshToken?: string;
  };
}

export interface LoginResponseData {
  user: AuthUserData;
  tokens?: {
    accessToken: string;
    refreshToken?: string;
  };
  accessToken?: string;
  refreshToken?: string;
}

export interface BalanceResponseData {
  userId?: string;
  balanceUSDC: string;
  balances?: Partial<MultiCurrencyBalances>;
  rates?: Partial<Record<WalletAssetCode, number>>;
  currentRateNGN: number;
  spendableNGN?: number;
  kycTier?: string;
  kycStatus?: string;
  dailyLimitNGN?: number;
  lastUpdated?: string;
  wallets?: Array<{ chain: string; address: string }>;
}

export interface TransactionsResponseData {
  transactions: any[];
  total?: number;
}

export interface GlobalVirtualAccount {
  id?: string;
  userId?: string;
  accountNumber: string;
  accountName: string;
  bankName: string;
  bankCode: string;
  currency: string;
  provider: string;
  railLabel?: string;
  routingNumber?: string;
  iban?: string;
  sortCode?: string;
  bicSwift?: string;
  bic?: string;
  bankAddress?: string;
  metadata?: Record<string, any>;
  createdAt?: string;
}

export interface VirtualAccountsResponseData {
  accounts: GlobalVirtualAccount[];
}

export interface ProvisionGlobalVirtualAccountResponseData {
  status?: 'provisioning' | 'active';
  currency?: GlobalFiatCurrency;
  message?: string;
  account?: GlobalVirtualAccount;
  alreadyExisted?: boolean;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
  data?: Record<string, any>;
}

export interface NotificationsResponseData {
  data: NotificationItem[];
  unreadCount: number;
}

export interface ResolveAccountRequest {
  accountNumber: string;
  bankCode: string;
}

export interface ResolveAccountResponseData {
  accountName: string;
  accountNumber: string;
  bankCode: string;
}

export interface SendCryptoResponseData {
  reference: string;
  status: string;
  chain: string;
  toAddress: string;
  amountUSDC: number | string;
  feeUSDC?: number;
  totalDebitUSDC?: string;
  newBalanceUSDC: string;
  message?: string;
}

export interface CashoutResponseData {
  reference: string;
  status: string;
  cashOutTxHash?: string;
  payoutTxId?: string;
  newBalanceUSDC: string;
  amountUSDC: number | string;
}

export interface CryptoStatusResponseData {
  reference: string;
  status: string;
  txHash?: string;
}

export interface ConvertResponseData {
  reference: string;
  fromAsset: WalletAssetCode | string;
  toAsset: WalletAssetCode | string;
  fromAmount: number;
  toAmount: number;
  rate: number;
  balances?: Partial<MultiCurrencyBalances>;
}

export interface SpendGlobalBankResponseData {
  reference: string;
  providerReference?: string;
  provider: string;
  status: string;
  currency: GlobalFiatCurrency;
  amount: number;
  newBalance?: number;
  recipientName: string;
}

export interface PublicChainsResponseData {
  chains: PublicChainConfig[];
  enabledChains: PublicChainConfig[];
}

// ==========================================
// Support Ticket Types
// ==========================================

export type SupportTicketCategory =
  | 'TRANSACTION_ISSUE'
  | 'DEPOSIT'
  | 'PAYOUT'
  | 'KYC'
  | 'ACCOUNT'
  | 'OTHER';

export type SupportTicketStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'WAITING_ON_USER'
  | 'RESOLVED'
  | 'CLOSED';

export interface SupportMessageItem {
  id: string;
  ticketId: string;
  senderType: 'USER' | 'ADMIN' | 'SYSTEM' | string;
  senderId?: string | null;
  senderName: string;
  body: string;
  createdAt: string;
}

export interface SupportTicketItem {
  id: string;
  ticketNumber: string;
  userId?: string | null;
  fullName?: string;
  email?: string;
  category: SupportTicketCategory | string;
  subject: string;
  transactionRef?: string | null;
  status: SupportTicketStatus | string;
  priority: string;
  source?: string;
  lastMessageAt: string;
  createdAt: string;
  updatedAt?: string;
  messageCount?: number;
  lastMessage?: SupportMessageItem | null;
  messages?: SupportMessageItem[];
}

export interface SupportTicketsResponseData {
  tickets: SupportTicketItem[];
}

export interface SupportTicketResponseData {
  ticket: SupportTicketItem;
}

export interface ReplySupportTicketResponseData {
  message: SupportMessageItem;
  ticket: SupportTicketItem;
}

// ==========================================
// Import/Export Request Types
// ==========================================

export type LoginRequest = {
  email?: string;
  identifier?: string;
  password: string;
};

export type LogoutRequest = {
  refreshToken?: string;
};

export type AuthenticatePrivyRequest = {
  privyToken?: string;
  privyUserId: string;
  email?: string;
  phoneNumber?: string;
  name?: string;
  referralCode?: string;
};

export type SendPrivyOtpRequest = {
  email: string;
};

export type VerifyPrivyOtpRequest = {
  email: string;
  code: string;
  referralCode?: string;
};

export type RefreshTokenRequest = {
  refreshToken: string;
};

export type RegisterUserRequest = {
  phoneNumber?: string;
  email?: string;
  referralCode?: string;
};

export type RegisterPushTokenRequest = {
  token: string;
};

export type UpdateUserProfileRequest = {
  fullName?: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  dob?: string;
  avatarUrl?: string;
  profileCompleted?: boolean;
};

export type SetPinRequest = {
  userId: string;
  pin: string;
};

export type VerifyPinRequest = SetPinRequest;

export type VerifyKycIdRequest = {
  userId: string;
  idNumber: string;
  idType: 'BVN' | 'NIN';
  firstName: string;
  lastName: string;
  dob: string;
  accountNumber?: string;
  bankCode?: string;
  address?: string;
};

export type StartKycSessionRequest = {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
};

export type KycSessionProvider = 'DOJAH' | 'SUMSUB' | 'SIMULATED';

export type KycSessionData = {
  provider: KycSessionProvider;
  /** Absolute URL of the provider-hosted verification flow (null in simulated mode). */
  url: string | null;
  expiresAt?: string;
};

export type KycSessionStatusValue = 'none' | 'pending' | 'approved' | 'rejected' | 'abandoned';

export type KycSessionStatusData = {
  status: KycSessionStatusValue;
  provider?: KycSessionProvider;
  message?: string;
  name?: string | null;
  tier?: string;
  virtualAccount?: {
    accountNumber: string;
    accountName: string;
    bankName: string;
    bankCode: string;
    provider: string;
  } | null;
  vaProvisioningFailed?: boolean;
};

export type SpendToBankRequest = {
  userId: string;
  pin?: string;
  amountUSDC: number;
  bankCode: string;
  accountNumber: string;
  accountName?: string;
  narration?: string;
};

export type SpendGlobalBankRequest = {
  currency: GlobalFiatCurrency;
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
  pin?: string;
};

export type ProvisionGlobalVirtualAccountRequest = {
  currency: GlobalFiatCurrency;
};

export type SpendToUserRequest = {
  fromUserId: string;
  toHandle: string;
  amountUSDC: number;
  pin?: string;
};

export type SpendOnChainRequest = {
  userId: string;
  pin?: string;
  amountUSDC: number;
  toAddress: string;
  /** Supports 'solana', 'monad', 'stellar', and any admin-configured EVM chain slug. */
  chain: string;
  feeUSDC?: number;
};

export type CashoutRequest = {
  userId: string;
  pin?: string;
  amountUSDC: number;
  walletAddress: string;
  type: 'CRYPTO' | 'NGN_PAYOUT';
  bankCode?: string;
  accountNumber?: string;
  accountName?: string;
  payoutProvider?: 'monnify' | 'squad' | 'bachs';
};

export type ConvertRequest = {
  fromAsset: WalletAssetCode | string;
  toAsset: WalletAssetCode | string;
  amount: number;
  pin?: string;
};

export type OverrideRateRequest = {
  newRateNGN: number;
};

export type PayBillRequest = {
  userId: string;
  pin?: string;
  billType: 'AIRTIME' | 'ELECTRICITY' | 'DATA';
  billerName: string;
  recipientIdentifier: string;
  amountNGN: number;
};

export type CreateSupportTicketRequest = {
  subject: string;
  message: string;
  category?: SupportTicketCategory | string;
  transactionRef?: string;
};

export type ReplySupportTicketRequest = {
  message: string;
};

export type SetActivePaymentProviderRequest = {
  providerId: PaymentProviderId;
};

export type MaintenanceConfig = {
  enabled: boolean;
  message?: string;
  estimatedMinutes?: number | null;
  updatedAt?: string;
};

export type SetMaintenanceConfigRequest = {
  enabled: boolean;
  message?: string;
  estimatedMinutes?: number | null;
};

// ==========================================
// Referral Types
// ==========================================

export interface ReferralInvitedUser {
  id: string;
  name: string;
  username?: string;
  avatarUrl?: string;
  joinedAt: string;
}

export interface ReferralOverviewData {
  code: string;
  invitedCount: number;
  invited: ReferralInvitedUser[];
}
