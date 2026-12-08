import { SESSION_COOKIE } from './session';

function getAuthToken(): string | null {
  if (typeof document !== 'undefined') {
    const match = document.cookie.match(new RegExp('(^| )' + SESSION_COOKIE + '=([^;]+)'));
    return match ? decodeURIComponent(match[2]) : null;
  }
  return null;
}

export type KpiCard = {
  label: string;
  value: string;
  delta: string;
  tone: 'primary' | 'success' | 'warning' | 'muted';
  description?: string;
};

export type AdminUser = {
  id: string;
  fullName: string;
  username?: string | null;
  avatarUrl?: string | null;
  email: string;
  phoneNumber: string;
  role?: string;
  status?: string;
  kycTier: 'UNVERIFIED' | 'TIER_1' | 'TIER_2';
  kycStatus: 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  kycMethod?: string | null;
  balanceUSDC: number;
  reservedUSDC?: number;
  liveRateNGN?: number;
  totalSpendNGN: number;
  spendCount: number;
  wallets: Array<{ chain: string; address: string; custodyType?: string }>;
  virtualAccounts: Array<{ bankName: string; accountNumber: string; accountName: string }>;
  recentSpends?: Array<{
    id: string;
    reference: string;
    amountUSDC: number;
    amountNGN: number;
    exchangeRateNGN: number;
    recipientBankCode: string;
    recipientAccountNumber: string;
    recipientAccountName: string;
    payoutProvider: string;
    status: string;
    createdAt: string;
  }>;
  recentDeposits?: Array<{
    id: string;
    chain: string;
    token: string;
    amount: number;
    txHash: string;
    status: string;
    createdAt: string;
  }>;
  recentWithdrawals?: Array<{
    id: string;
    reference: string;
    amountUSDC: number;
    feeUSDC?: number;
    toAddress: string;
    chain: string;
    status: string;
    txHash?: string | null;
    failureReason?: string | null;
    createdAt: string;
  }>;
  recentLedger?: Array<{
    id: string;
    type: string;
    amountUSDC: number;
    resultingBalanceUSDC: number;
    referenceId: string;
    createdAt: string;
  }>;
  createdAt: string;
  lastActive: string;
};

export type AdminSpendTransaction = {
  id: string;
  reference: string;
  userId: string;
  userName: string;
  userEmail: string;
  amountUSDC: number;
  exchangeRateNGN: number;
  amountNGN: number;
  feeNGN: number;
  recipientBankName: string;
  recipientBankCode: string;
  recipientAccountNumber: string;
  recipientAccountName: string;
  payoutProvider: string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  failureReason?: string;
  sweepStatus?: string;
  sweepTxHash?: string | null;
  sweepError?: string | null;
  sweepAttemptCount?: number;
  category?: 'FIAT_PAYOUT' | 'ONCHAIN_OUT' | 'DEPOSIT' | 'TRANSFER' | string;
  chain?: string | null;
  toAddress?: string | null;
  txHash?: string | null;
  createdAt: string;
};

export type AdminDeposit = {
  id: string;
  userId: string;
  userName: string;
  chain: 'Monad Testnet' | 'Solana' | 'Polygon';
  txHash: string;
  token: 'AUSD' | 'USDC';
  amount: number;
  confirmations: number;
  status: 'CONFIRMED' | 'PENDING';
  sweepStatus?: string;
  sweepTxHash?: string | null;
  sweepError?: string | null;
  sweepAttemptCount?: number;
  nextSweepAttemptAt?: string | null;
  sweptAt?: string | null;
  walletAddress?: string | null;
  privyWalletId?: string | null;
  /** Server-key presence across BOTH the Deposit row and the joined Wallet row. */
  walletCustody?: 'SERVER_CUSTODY' | 'NO_SERVER_KEY' | string;
  walletCustodyType?: string | null;
  createdAt: string;
};

export type AdminKycQueueItem = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  bvn: string;
  nin: string;
  requestedTier: 'TIER_1' | 'TIER_2';
  status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  livenessConfidenceScore: number;
  documentType: string;
  submittedAt: string;
};

export type AdminPayoutRail = {
  id: 'SQUAD' | 'BACHS';
  name: string;
  active: boolean;
  balanceNGN: number;
  latencyMs: number;
  successRate: number;
  supportedRails: string[];
};

export type AdminRateState = {
  currentRateNGN: number;
  blendedMarketRate: number;
  binanceP2PRate: number;
  bybitP2PRate: number;
  spreadMarginPct: number;
  isOverridden: boolean;
  isStale?: boolean;
  source?: string;
  overrideExpiry?: string;
  lastPolledAt: string;
  history?: Array<{
    source: string;
    bidRate: number;
    askRate: number;
    blendedRate: number;
    createdAt: string;
  }>;
};

export type ChainMode = 'SINGLE' | 'MULTI';

export type AdminChainToken = {
  symbol: string;
  name: string;
  contractAddress: string;
  decimals: number;
  logoUrl?: string;
  enabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  isDefault?: boolean;
};

export type AdminChainItem = {
  id: string;
  name: string;
  shortName?: string;
  type: 'EVM' | 'SOLANA' | 'STELLAR';
  evmChainId?: number | null;
  stellarNetwork?: 'testnet' | 'public';
  gasSponsored?: boolean;
  token: string;
  tokenSymbol?: string;
  tokenDecimals?: number;
  tokens?: AdminChainToken[];
  enabled: boolean;
  depositsEnabled?: boolean;
  withdrawalsEnabled?: boolean;
  rpcUrl: string;
  rpcUrlFallback?: string | null;
  contractAddress: string;
  tokenContractAddress?: string;
  treasuryAddress?: string;
  confirmationThreshold: number;
  explorerTxUrlTemplate?: string;
  explorerName?: string;
  color?: string;
  logoUrl?: string;
  isDefault?: boolean;
};

export type AdminChainsResponse = {
  chains: AdminChainItem[];
  mode: ChainMode;
  activeCount: number;
};

export type ToggleChainPatch = {
  enabled?: boolean;
  depositsEnabled?: boolean;
  withdrawalsEnabled?: boolean;
};

export type AddEvmChainPayload = {
  id: string;
  name: string;
  shortName: string;
  evmChainId: number;
  rpcUrl: string;
  rpcUrlFallback?: string;
  tokenContractAddress: string;
  tokenSymbol: string;
  tokenDecimals?: number;
  treasuryAddress?: string;
  confirmationThreshold?: number;
  explorerTxUrlTemplate: string;
  explorerName?: string;
  color?: string;
  enabled?: boolean;
  depositsEnabled?: boolean;
  withdrawalsEnabled?: boolean;
};


export type OperatorAlert = {
  id: string;
  type: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: string;
  title: string;
  body: string;
  reference?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
};

export type AdminNotification = {
  id: string;
  title: string;
  body: string;
  channel: 'PUSH' | 'EMAIL' | 'IN_APP';
  audience: 'ALL' | 'TIER_2' | 'ACTIVE_DEPOSITORS';
  sentAt: string;
  deliveredCount: number;
  targetedUsers?: number;
  pushSent?: number;
  pushFailed?: number;
  route?: string | null;
};

export type AdminSettings = {
  maintenanceMode: boolean;
  autoFailoverEnabled: boolean;
  maxDailySpendLimitNGN: number;
  rateSpreadToleranceBps: number;
  treasuryAddresses?: {
    solana: string;
    monad: string;
  };
  health: {
    fastifyApi: 'HEALTHY' | 'DEGRADED' | 'DOWN';
    postgresPrisma: 'HEALTHY' | 'DEGRADED' | 'DOWN';
    redisBullmq: 'HEALTHY' | 'DEGRADED' | 'DOWN';
    monadMetropolisRpc: 'HEALTHY' | 'DEGRADED' | 'DOWN';
    solanaRpc: 'HEALTHY' | 'DEGRADED' | 'DOWN';
  };
  auditLogs: Array<{ id: string; adminEmail: string; action: string; details: string; timestamp: string }>;
};

export type AdminDashboardSnapshot = {
  kpis: KpiCard[];
  volumeChart: Array<{ label: string; usdc: number; ngn: number }>;
  recentTransactions: AdminSpendTransaction[];
  recentDeposits: AdminDeposit[];
  rateState: AdminRateState;
  payoutRails: AdminPayoutRail[];
  custodyTrack: string;
  usersSummary: { total: number; tier1: number; tier2: number; verifiedKycPct: number };
};

async function adminFetch<T>(path: string, fallback: T): Promise<T> {
  try {
    const token = getAuthToken();
    const response = await fetch('/api/admin' + path, {
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      cache: 'no-store'
    });

    if (response.ok) {
      const payload = await response.json();
      if (payload?.demoFallback && DEMO_MODE) return fallback;
      if (payload?.data) return payload.data as T;
      if (payload?.success === false) throw new Error(payload.message || 'Admin API failed');
      if (payload) return payload as T;
    }
  } catch (error) {
    console.warn('[AdminData] Live admin fetch failed:', path, error instanceof Error ? error.message : error);
  }

  if (DEMO_MODE) {
    return fallback;
  }

  // Demo mode OFF: return empty/zero state, NOT mock data
  if (Array.isArray(fallback)) return [] as T;
  // For objects, return a minimal empty structure matching the type
  return {} as T;
}
// ─── MOCK / FALLBACK DATASETS ──────────────────────────────────────────

const fallbackKpis: KpiCard[] = [
  { label: '24h Processed Volume', value: '₦48,250,000', delta: '+18.4%', tone: 'primary', description: '$30,441 USDC disbursed to NGN' },
  { label: 'Active Custody Wallets', value: '1,428', delta: '+12.1%', tone: 'success', description: 'Monad Metropolis + Solana SPL' },
  { label: 'Live Exchange Rate', value: '₦1,585.50', delta: '+0.4%', tone: 'warning', description: 'Blended Binance & Bybit P2P' },
  { label: 'Active Payout Rail', value: 'Bachs VA', delta: '99.5%', tone: 'muted', description: 'Failover: Squad → Bachs' }
];

const fallbackVolumeChart = [
  { label: 'Mon', usdc: 14200, ngn: 22507000 },
  { label: 'Tue', usdc: 18900, ngn: 29956500 },
  { label: 'Wed', usdc: 23100, ngn: 36613500 },
  { label: 'Thu', usdc: 28500, ngn: 45172500 },
  { label: 'Fri', usdc: 34200, ngn: 54207000 },
  { label: 'Sat', usdc: 39800, ngn: 63083000 },
  { label: 'Sun', usdc: 48250, ngn: 76476250 }
];

const fallbackTransactions: AdminSpendTransaction[] = [
  {
    id: 'sp_01',
    reference: 'KUDI_SPEND_1725423120001',
    userId: 'usr_01',
    userName: 'Chinedu Okafor',
    userEmail: 'chinedu@metropolis.dev',
    amountUSDC: 120.0,
    exchangeRateNGN: 1585.5,
    amountNGN: 190260.0,
    feeNGN: 50.0,
    recipientBankName: 'Access Bank PLC',
    recipientBankCode: '044',
    recipientAccountNumber: '0691234567',
    recipientAccountName: 'Chinedu Emmanuel Okafor',
    payoutProvider: 'PAYSTACK',
    status: 'SUCCESS',
    createdAt: '2026-09-12 02:45:10'
  },
  {
    id: 'sp_02',
    reference: 'KUDI_SPEND_1725423120002',
    userId: 'usr_02',
    userName: 'Amina Bello',
    userEmail: 'amina.bello@techmail.ng',
    amountUSDC: 450.0,
    exchangeRateNGN: 1585.5,
    amountNGN: 713475.0,
    feeNGN: 50.0,
    recipientBankName: 'Guaranty Trust Bank',
    recipientBankCode: '058',
    recipientAccountNumber: '0129876543',
    recipientAccountName: 'Amina Hadiza Bello',
    payoutProvider: 'SQUAD',
    status: 'SUCCESS',
    createdAt: '2026-09-12 02:18:22'
  },
  {
    id: 'sp_03',
    reference: 'KUDI_SPEND_1725423120003',
    userId: 'usr_03',
    userName: 'Femi Adeleke',
    userEmail: 'femi.adeleke@monadbuild.xyz',
    amountUSDC: 85.0,
    exchangeRateNGN: 1585.5,
    amountNGN: 134767.5,
    feeNGN: 50.0,
    recipientBankName: 'Kuda Bank',
    recipientBankCode: '50211',
    recipientAccountNumber: '2001122334',
    recipientAccountName: 'Femi Olumide Adeleke',
    payoutProvider: 'PAYSTACK',
    status: 'PENDING',
    createdAt: '2026-09-12 01:54:05'
  },
  {
    id: 'sp_04',
    reference: 'KUDI_SPEND_1725423120004',
    userId: 'usr_04',
    userName: 'Zainab Ibrahim',
    userEmail: 'zainab.ib@horizon.africa',
    amountUSDC: 2000.0,
    exchangeRateNGN: 1585.5,
    amountNGN: 3171000.0,
    feeNGN: 100.0,
    recipientBankName: 'Zenith Bank PLC',
    recipientBankCode: '057',
    recipientAccountNumber: '2119988776',
    recipientAccountName: 'Zainab Fatima Ibrahim',
    payoutProvider: 'SQUAD',
    status: 'SUCCESS',
    createdAt: '2026-09-11 23:30:18'
  },
  {
    id: 'sp_05',
    reference: 'KUDI_SPEND_1725423120005',
    userId: 'usr_05',
    userName: 'David Adeleke',
    userEmail: 'david.a@kudi.demo',
    amountUSDC: 50.0,
    exchangeRateNGN: 1585.5,
    amountNGN: 79275.0,
    feeNGN: 50.0,
    recipientBankName: 'United Bank for Africa',
    recipientBankCode: '033',
    recipientAccountNumber: '1023456789',
    recipientAccountName: 'David Adeleke',
    payoutProvider: 'PAYSTACK',
    status: 'FAILED',
    failureReason: 'Destination bank network timeout during NIP transfer settlement',
    createdAt: '2026-09-11 21:12:00'
  }
];

const fallbackDeposits: AdminDeposit[] = [
  {
    id: 'dep_01',
    userId: 'usr_01',
    userName: 'Chinedu Okafor',
    chain: 'Monad Testnet',
    txHash: '0x8f2a9c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b',
    token: 'AUSD',
    amount: 150.0,
    confirmations: 24,
    status: 'CONFIRMED',
    sweepStatus: 'SWEPT',
    sweepAttemptCount: 1,
    createdAt: '2026-09-12 02:30:00'
  },
  {
    id: 'dep_02',
    userId: 'usr_02',
    userName: 'Amina Bello',
    chain: 'Solana',
    txHash: '5K9vH...qN7x8z',
    token: 'USDC',
    amount: 500.0,
    confirmations: 32,
    status: 'CONFIRMED',
    sweepStatus: 'SWEEP_FAILED',
    sweepError: 'Privy RPC timeout awaiting signature',
    sweepAttemptCount: 4,
    nextSweepAttemptAt: '2026-09-12 02:05:12',
    createdAt: '2026-09-12 01:50:12'
  },
  {
    id: 'dep_03',
    userId: 'usr_03',
    userName: 'Femi Adeleke',
    chain: 'Monad Testnet',
    txHash: '0x4b7c1e9a2d3f...5f6a',
    token: 'AUSD',
    amount: 100.0,
    confirmations: 12,
    status: 'CONFIRMED',
    createdAt: '2026-09-12 01:30:45'
  },
  {
    id: 'dep_04',
    userId: 'usr_04',
    userName: 'Zainab Ibrahim',
    chain: 'Polygon',
    txHash: '0x7e2d9f...1a4c',
    token: 'USDC',
    amount: 2500.0,
    confirmations: 64,
    status: 'CONFIRMED',
    createdAt: '2026-09-11 22:15:30'
  }
];

const fallbackUsers: AdminUser[] = [
  {
    id: 'usr_01',
    fullName: 'Chinedu Okafor',
    email: 'chinedu@metropolis.dev',
    phoneNumber: '+2348031234567',
    role: 'USER',
    status: 'ACTIVE',
    kycTier: 'TIER_2',
    kycStatus: 'VERIFIED',
    kycMethod: 'BVN + NIN',
    balanceUSDC: 342.5,
    reservedUSDC: 0,
    liveRateNGN: 1585.5,
    totalSpendNGN: 1850000.0,
    spendCount: 14,
    wallets: [
      { chain: 'Monad Testnet', address: '0x1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b', custodyType: 'PRIVY_SERVER' },
      { chain: 'Solana', address: '6Z2k9mQvR7xP4nL8wT1yB3cF5hJ2dK9sA4eU7mQ8p', custodyType: 'PRIVY_SERVER' }
    ],
    virtualAccounts: [
      { bankName: 'Wema Bank (Kudi VA)', accountNumber: '8031234567', accountName: 'Kudi/Chinedu Okafor' }
    ],
    recentSpends: [
      {
        id: 'sp_01',
        reference: 'KUDI_SPEND_1725423120001',
        amountUSDC: 120.0,
        amountNGN: 190260.0,
        exchangeRateNGN: 1585.5,
        recipientBankCode: '044',
        recipientAccountNumber: '0691234567',
        recipientAccountName: 'Chinedu Emmanuel Okafor',
        payoutProvider: 'BACHS',
        status: 'SUCCESS',
        createdAt: '2026-09-12 02:45:10'
      },
      {
        id: 'sp_01b',
        reference: 'KUDI_SPEND_1725410020009',
        amountUSDC: 250.0,
        amountNGN: 396375.0,
        exchangeRateNGN: 1585.5,
        recipientBankCode: '058',
        recipientAccountNumber: '0123456789',
        recipientAccountName: 'Adaeze Okafor',
        payoutProvider: 'SQUAD',
        status: 'SUCCESS',
        createdAt: '2026-09-11 16:20:00'
      }
    ],
    recentDeposits: [
      {
        id: 'dep_01',
        chain: 'Monad Testnet',
        token: 'AUSD',
        amount: 150.0,
        txHash: '0x8f2a9c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b',
        status: 'CONFIRMED',
        createdAt: '2026-09-12 02:30:00'
      },
      {
        id: 'dep_01b',
        chain: 'Solana',
        token: 'USDC',
        amount: 312.5,
        txHash: '4xR9pL2mK7vN8qW3zT6yB1cF5hJ2dK9sA4eU7mQ8p',
        status: 'CONFIRMED',
        createdAt: '2026-09-11 11:10:00'
      }
    ],
    recentLedger: [
      {
        id: 'led_01',
        type: 'SPEND_DEBIT',
        amountUSDC: -120.0,
        resultingBalanceUSDC: 342.5,
        referenceId: 'KUDI_SPEND_1725423120001',
        createdAt: '2026-09-12 02:45:10'
      },
      {
        id: 'led_02',
        type: 'DEPOSIT_CREDIT',
        amountUSDC: 150.0,
        resultingBalanceUSDC: 462.5,
        referenceId: 'dep_01',
        createdAt: '2026-09-12 02:30:00'
      }
    ],
    createdAt: '2026-08-15',
    lastActive: '10 mins ago'
  },
  {
    id: 'usr_02',
    fullName: 'Amina Bello',
    email: 'amina.bello@techmail.ng',
    phoneNumber: '+2348129876543',
    kycTier: 'TIER_2',
    kycStatus: 'VERIFIED',
    balanceUSDC: 1250.0,
    totalSpendNGN: 5400000.0,
    spendCount: 29,
    wallets: [
      { chain: 'Solana', address: '9X4y...pL1q' },
      { chain: 'Monad Testnet', address: '0x9876543210fedcba9876543210fedcba98765432' }
    ],
    virtualAccounts: [
      { bankName: 'Wema Bank (Kudi VA)', accountNumber: '8129876543', accountName: 'Kudi/Amina Bello' }
    ],
    createdAt: '2026-08-20',
    lastActive: '25 mins ago'
  },
  {
    id: 'usr_03',
    fullName: 'Femi Adeleke',
    email: 'femi.adeleke@monadbuild.xyz',
    phoneNumber: '+2349051122334',
    kycTier: 'TIER_1',
    kycStatus: 'PENDING',
    balanceUSDC: 85.0,
    totalSpendNGN: 240000.0,
    spendCount: 3,
    wallets: [
      { chain: 'Monad Testnet', address: '0xabcdef0123456789abcdef0123456789abcdef01' }
    ],
    virtualAccounts: [],
    createdAt: '2026-09-01',
    lastActive: '1 hour ago'
  },
  {
    id: 'usr_04',
    fullName: 'Zainab Ibrahim',
    email: 'zainab.ib@horizon.africa',
    phoneNumber: '+2347012345678',
    kycTier: 'TIER_2',
    kycStatus: 'VERIFIED',
    balanceUSDC: 4800.0,
    totalSpendNGN: 12800000.0,
    spendCount: 42,
    wallets: [
      { chain: 'Solana', address: '4A1b...vN9k' },
      { chain: 'Monad Testnet', address: '0x554433221100ffeeddccbbaa9988776655443322' }
    ],
    virtualAccounts: [
      { bankName: 'Wema Bank (Kudi VA)', accountNumber: '7012345678', accountName: 'Kudi/Zainab Ibrahim' }
    ],
    createdAt: '2026-07-28',
    lastActive: '3 hours ago'
  },
  {
    id: 'usr_05',
    fullName: 'Tunde Bakare',
    email: 'tunde.b@sandbox.ng',
    phoneNumber: '+2348098765432',
    kycTier: 'UNVERIFIED',
    kycStatus: 'NOT_STARTED',
    balanceUSDC: 0.0,
    totalSpendNGN: 0.0,
    spendCount: 0,
    wallets: [
      { chain: 'Monad Testnet', address: '0x33221100ffeeddccbbaa99887766554433221100' }
    ],
    virtualAccounts: [],
    createdAt: '2026-09-10',
    lastActive: 'Yesterday'
  }
];

const fallbackKycQueue: AdminKycQueueItem[] = [
  {
    id: 'kyc_01',
    userId: 'usr_03',
    userName: 'Femi Adeleke',
    userEmail: 'femi.adeleke@monadbuild.xyz',
    bvn: '22334455667',
    nin: '11223344556',
    requestedTier: 'TIER_1',
    status: 'PENDING',
    livenessConfidenceScore: 98.6,
    documentType: 'NIN Slip & BVN Verification',
    submittedAt: '2026-09-12 01:20:00'
  },
  {
    id: 'kyc_02',
    userId: 'usr_06',
    userName: 'Emeka Nwosu',
    userEmail: 'emeka.nwosu@gmail.com',
    bvn: '22119988776',
    nin: '33445566778',
    requestedTier: 'TIER_2',
    status: 'PENDING',
    livenessConfidenceScore: 94.2,
    documentType: 'International Passport & Utility Bill',
    submittedAt: '2026-09-11 20:45:10'
  }
];

const fallbackPayoutRails: AdminPayoutRail[] = [
  {
    id: 'BACHS',
    name: 'Bachs Virtual Accounts',
    active: true,
    balanceNGN: 15000000,
    latencyMs: 250,
    successRate: 99.5,
    supportedRails: ['Virtual Accounts', 'Bank Transfer', 'Local Payment Methods']
  },
  {
    id: 'SQUAD',
    name: 'Squad GTCO Payout',
    active: false,
    balanceNGN: 25100000,
    latencyMs: 510,
    successRate: 98.9,
    supportedRails: ['GTCO Priority Rail', 'NIP Interbank', 'Dedicated Virtual Accounts']
  }
];

const fallbackRateState: AdminRateState = {
  currentRateNGN: 1585.5,
  blendedMarketRate: 1583.3,
  binanceP2PRate: 1581.1,
  bybitP2PRate: 1585.5,
  spreadMarginPct: 0.9,
  isOverridden: false,
  isStale: false,
  source: 'BLENDED_P2P',
  lastPolledAt: 'Just now (15s ago)',
  history: [
    { source: 'BLENDED_P2P', bidRate: 1576.2, askRate: 1580.4, blendedRate: 1578.3, createdAt: '2026-09-11T04:00:00Z' },
    { source: 'BLENDED_P2P', bidRate: 1577.1, askRate: 1581.0, blendedRate: 1579.05, createdAt: '2026-09-11T08:00:00Z' },
    { source: 'BLENDED_P2P', bidRate: 1578.8, askRate: 1583.2, blendedRate: 1581.0, createdAt: '2026-09-11T12:00:00Z' },
    { source: 'BLENDED_P2P', bidRate: 1579.5, askRate: 1584.1, blendedRate: 1581.8, createdAt: '2026-09-11T16:00:00Z' },
    { source: 'BLENDED_P2P', bidRate: 1580.4, askRate: 1584.8, blendedRate: 1582.6, createdAt: '2026-09-11T20:00:00Z' },
    { source: 'BLENDED_P2P', bidRate: 1581.1, askRate: 1585.5, blendedRate: 1583.3, createdAt: '2026-09-12T00:00:00Z' },
    { source: 'BLENDED_P2P', bidRate: 1581.9, askRate: 1586.2, blendedRate: 1584.05, createdAt: '2026-09-12T01:30:00Z' },
    { source: 'BLENDED_P2P', bidRate: 1582.3, askRate: 1586.9, blendedRate: 1585.5, createdAt: '2026-09-12T02:45:00Z' }
  ]
};

const fallbackChains: AdminChainItem[] = [
  {
    id: 'monad-testnet',
    name: 'Monad Metropolis Testnet',
    shortName: 'Monad',
    type: 'EVM',
    evmChainId: 10143,
    token: 'AUSD',
    tokenSymbol: 'AUSD',
    tokenDecimals: 6,
    enabled: true,
    depositsEnabled: true,
    withdrawalsEnabled: true,
    rpcUrl: 'https://testnet-rpc.monad.xyz',
    contractAddress: '0x000000000000000000000000000000000000AUSD',
    treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    confirmationThreshold: 12,
    explorerTxUrlTemplate: 'https://testnet.monadexplorer.com/tx/{txHash}',
    explorerName: 'Monad Explorer',
    color: '#836EF9',
    isDefault: true
  },
  {
    id: 'solana-mainnet',
    name: 'Solana (Dedicated SPL)',
    shortName: 'Solana',
    type: 'SOLANA',
    evmChainId: null,
    token: 'USDC',
    tokenSymbol: 'USDC',
    tokenDecimals: 6,
    enabled: true,
    depositsEnabled: true,
    withdrawalsEnabled: true,
    rpcUrl: 'https://api.mainnet-beta.solana.com',
    contractAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    treasuryAddress: 'KudiTreasurySolanaDevnet11111111111111111111',
    confirmationThreshold: 32,
    explorerTxUrlTemplate: 'https://solscan.io/tx/{txHash}',
    explorerName: 'Solscan',
    color: '#14F195',
    isDefault: true
  },
  {
    id: 'polygon-pos',
    name: 'Polygon PoS',
    shortName: 'Polygon',
    type: 'EVM',
    evmChainId: 137,
    token: 'USDC',
    tokenSymbol: 'USDC',
    tokenDecimals: 6,
    enabled: false,
    depositsEnabled: true,
    withdrawalsEnabled: false,
    rpcUrl: 'https://polygon-rpc.com',
    contractAddress: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    confirmationThreshold: 64,
    explorerTxUrlTemplate: 'https://polygonscan.com/tx/{txHash}',
    explorerName: 'PolygonScan',
    color: '#8247E5',
    isDefault: false
  }
];

const fallbackNotifications: AdminNotification[] = [
  {
    id: 'nt_01',
    title: 'Monad Metropolis AUSD Deposit Live',
    body: 'Deposit Agora AUSD on Monad Testnet and enjoy sub-second off-ramping into your Naira account.',
    channel: 'PUSH',
    audience: 'ALL',
    sentAt: '2026-09-11 14:00',
    deliveredCount: 1420
  },
  {
    id: 'nt_02',
    title: 'Instant Tier 2 KYC Enabled',
    body: 'Upgrade your KYC with BVN verification to unlock ₦10,000,000 daily spend limits.',
    channel: 'IN_APP',
    audience: 'ALL',
    sentAt: '2026-09-10 09:30',
    deliveredCount: 1390
  }
];

const fallbackSettings: AdminSettings = {
  maintenanceMode: false,
  autoFailoverEnabled: true,
  maxDailySpendLimitNGN: 10000000,
  rateSpreadToleranceBps: 150,
  treasuryAddresses: {
    solana: 'KudiTreasurySolanaDevnet11111111111111111111',
    monad: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F'
  },
  health: {
    fastifyApi: 'HEALTHY',
    postgresPrisma: 'HEALTHY',
    redisBullmq: 'HEALTHY',
    monadMetropolisRpc: 'HEALTHY',
    solanaRpc: 'HEALTHY'
  },
  auditLogs: [
    {
      id: 'aud_01',
      adminEmail: 'admin@kudi.app',
      action: 'RATE_OVERRIDE',
      details: 'Set manual rate override to ₦1,585.50 (Spread buffer: 0.9%)',
      timestamp: '2026-09-12 01:00:23'
    },
    {
      id: 'aud_02',
      adminEmail: 'admin@kudi.app',
      action: 'FAILOVER_SWITCH',
      details: 'Confirmed Bachs as primary rail. Squad on hot standby.',
      timestamp: '2026-09-11 18:30:12'
    },
    {
      id: 'aud_03',
      adminEmail: 'compliance@kudi.app',
      action: 'KYC_TIER_UPGRADE',
      details: 'Approved TIER_2 KYC verification for usr_01 (Chinedu Okafor)',
      timestamp: '2026-09-11 15:12:44'
    }
  ]
};

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function normalizeDashboardSnapshot(snapshot: Partial<AdminDashboardSnapshot> | null | undefined, fallback: AdminDashboardSnapshot): AdminDashboardSnapshot {
  const source = snapshot || {};
  const fallbackRate = fallback.rateState;
  const rateState = source.rateState || fallbackRate;

  return {
    kpis: Array.isArray(source.kpis) && source.kpis.length > 0 ? source.kpis : fallback.kpis,
    volumeChart: Array.isArray(source.volumeChart) ? source.volumeChart.map((point, index) => ({
      label: asString(point?.label, fallback.volumeChart[index]?.label || ''),
      usdc: asNumber(point?.usdc, fallback.volumeChart[index]?.usdc || 0),
      ngn: asNumber(point?.ngn, fallback.volumeChart[index]?.ngn || 0)
    })) : fallback.volumeChart,
    recentTransactions: Array.isArray(source.recentTransactions) ? source.recentTransactions.map((tx, index) => ({
      ...(fallback.recentTransactions[index] || fallbackTransactions[0]),
      ...tx,
      amountUSDC: asNumber(tx?.amountUSDC, 0),
      exchangeRateNGN: asNumber(tx?.exchangeRateNGN, fallbackRate.currentRateNGN),
      amountNGN: asNumber(tx?.amountNGN, 0),
      feeNGN: asNumber(tx?.feeNGN, 0)
    })) : fallback.recentTransactions,
    recentDeposits: Array.isArray(source.recentDeposits) ? source.recentDeposits.map((dep, index) => ({
      ...(fallback.recentDeposits[index] || fallbackDeposits[0]),
      ...dep,
      amount: asNumber(dep?.amount, 0),
      confirmations: asNumber(dep?.confirmations, 0)
    })) : fallback.recentDeposits,
    rateState: {
      ...fallbackRate,
      ...rateState,
      currentRateNGN: asNumber(rateState.currentRateNGN, fallbackRate.currentRateNGN),
      blendedMarketRate: asNumber(rateState.blendedMarketRate, fallbackRate.blendedMarketRate),
      binanceP2PRate: asNumber(rateState.binanceP2PRate, fallbackRate.binanceP2PRate),
      bybitP2PRate: asNumber(rateState.bybitP2PRate, fallbackRate.bybitP2PRate),
      spreadMarginPct: asNumber(rateState.spreadMarginPct, fallbackRate.spreadMarginPct)
    },
    payoutRails: Array.isArray(source.payoutRails) ? source.payoutRails.map((rail, index) => ({
      ...(fallback.payoutRails[index] || fallbackPayoutRails[0]),
      ...rail,
      balanceNGN: asNumber(rail?.balanceNGN, 0),
      latencyMs: asNumber(rail?.latencyMs, 0),
      successRate: asNumber(rail?.successRate, 0),
      supportedRails: Array.isArray(rail?.supportedRails) ? rail.supportedRails : []
    })) : fallback.payoutRails,
    custodyTrack: asString(source.custodyTrack, fallback.custodyTrack),
    usersSummary: {
      total: asNumber(source.usersSummary?.total, fallback.usersSummary.total),
      tier1: asNumber(source.usersSummary?.tier1, fallback.usersSummary.tier1),
      tier2: asNumber(source.usersSummary?.tier2, fallback.usersSummary.tier2),
      verifiedKycPct: asNumber(source.usersSummary?.verifiedKycPct, fallback.usersSummary.verifiedKycPct)
    }
  };
}

// ─── LOADER FUNCTIONS ──────────────────────────────────────────────────

const DEMO_MODE =
  process.env.NODE_ENV !== 'production' &&
  process.env.NEXT_PUBLIC_ADMIN_ALLOW_DEMO_DATA === 'true';

function emptyDashboardSnapshot(liveRails: AdminPayoutRail[]): AdminDashboardSnapshot {
  return {
    kpis: [
      { label: '24h Processed Volume', value: '₦0', delta: '—', tone: 'primary', description: 'No data' },
      { label: 'Active Custody Wallets', value: '0', delta: '—', tone: 'success', description: 'No data' },
      { label: 'Live Exchange Rate', value: '₦0', delta: '—', tone: 'warning', description: 'No data' },
      { label: 'Active Payout Rail', value: '—', delta: '—', tone: 'muted', description: 'No data' }
    ],
    volumeChart: [],
    recentTransactions: [],
    recentDeposits: [],
    rateState: {
      currentRateNGN: 0,
      blendedMarketRate: 0,
      binanceP2PRate: 0,
      bybitP2PRate: 0,
      spreadMarginPct: 0,
      isOverridden: false,
      lastPolledAt: 'Never'
    },
    payoutRails: liveRails,
    custodyTrack: 'Unknown',
    usersSummary: { total: 0, tier1: 0, tier2: 0, verifiedKycPct: 0 }
  };
}

export async function loadDashboardSnapshot(): Promise<AdminDashboardSnapshot> {
  const liveRails = await loadPayoutRails();
  const snapshotFallback = DEMO_MODE
    ? {
        kpis: fallbackKpis,
        volumeChart: fallbackVolumeChart,
        recentTransactions: fallbackTransactions,
        recentDeposits: fallbackDeposits,
        rateState: fallbackRateState,
        payoutRails: liveRails,
        custodyTrack: 'Track A: Self-Custody (Privy Embedded Server Wallets)',
        usersSummary: {
          total: fallbackUsers.length,
          tier1: fallbackUsers.filter((u) => u.kycTier === 'TIER_1').length,
          tier2: fallbackUsers.filter((u) => u.kycTier === 'TIER_2').length,
          verifiedKycPct: 80
        }
      }
    : emptyDashboardSnapshot(liveRails);

  const res = await adminFetch<AdminDashboardSnapshot>('/dashboard', snapshotFallback);
  const normalized = normalizeDashboardSnapshot(res, snapshotFallback);
  if (!res.payoutRails || res.payoutRails === fallbackPayoutRails) {
    normalized.payoutRails = liveRails;
  }
  return normalized;
}

export async function loadUsers(): Promise<AdminUser[]> {
  return adminFetch<AdminUser[]>('/users', DEMO_MODE ? fallbackUsers : []);
}

export async function getUserDetail(id: string): Promise<AdminUser | null> {
  const direct = await adminFetch<AdminUser | null>('/users/' + encodeURIComponent(id), null);
  if (direct && direct.id) return direct;
  const users = await loadUsers();
  return users.find((u) => u.id === id) ?? null;
}

export async function updateUserStatus(
  userId: string,
  status: 'ACTIVE' | 'FROZEN' | 'SUSPENDED',
  reason?: string
): Promise<{ userId: string; status: string }> {
  return adminMutate('/users/' + encodeURIComponent(userId) + '/status', 'POST', { status, reason });
}

export async function submitKycDecision(
  userId: string,
  decision: 'VERIFIED' | 'REJECTED',
  tier?: 'UNVERIFIED' | 'TIER_1' | 'TIER_2',
  reason?: string
): Promise<{ userId: string; kycStatus: string; kycTier: string }> {
  return adminMutate('/kyc/' + encodeURIComponent(userId) + '/decision', 'POST', { decision, tier, reason });
}

export async function setRateOverride(newRateNGN: number): Promise<{ rateState: Record<string, unknown> }> {
  return adminMutate('/rate-override', 'POST', { newRateNGN });
}

export async function clearRateOverride(): Promise<{ rateState: Record<string, unknown> }> {
  return adminMutate('/rate-override', 'DELETE');
}

export async function updateRateSpread(spreadPercentage: number): Promise<{ spreadMarginPct: number; rateState: Record<string, unknown> }> {
  return adminMutate('/rates/spread', 'POST', { spreadPercentage });
}

export async function setActivePayoutProvider(providerId: string): Promise<Record<string, unknown>> {
  return adminMutate('/set-active-provider', 'POST', { providerId });
}

export interface AdminGlobalFiatProvider {
  id: 'bridge' | 'bvnk' | 'clear_junction';
  name: string;
  supportedCurrencies: Array<'USD' | 'GBP' | 'EUR'>;
  configured: boolean;
  activeFor: Array<'USD' | 'GBP' | 'EUR'>;
}

export interface AdminGlobalProvidersState {
  activeByCurrency: Record<'USD' | 'GBP' | 'EUR', 'bridge' | 'bvnk' | 'clear_junction'>;
  providers: AdminGlobalFiatProvider[];
}

export async function loadGlobalProviders(): Promise<AdminGlobalProvidersState> {
  try {
    const token = getAuthToken();
    const res = await fetch('/api/admin/global-providers', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: 'no-store',
    });
    const json = await res.json();
    if (res.ok && json?.data) {
      return json.data as AdminGlobalProvidersState;
    }
  } catch {
    // Fall back to default state when offline
  }
  return {
    activeByCurrency: { USD: 'bridge', GBP: 'clear_junction', EUR: 'clear_junction' },
    providers: [
      { id: 'bridge', name: 'Bridge (Stripe)', supportedCurrencies: ['USD', 'EUR'], configured: false, activeFor: ['USD'] },
      { id: 'bvnk', name: 'BVNK', supportedCurrencies: ['USD', 'GBP', 'EUR'], configured: false, activeFor: [] },
      { id: 'clear_junction', name: 'Clear Junction', supportedCurrencies: ['GBP', 'EUR', 'USD'], configured: false, activeFor: ['GBP', 'EUR'] },
    ],
  };
}

export async function setActiveGlobalProvider(
  currency: 'USD' | 'GBP' | 'EUR',
  providerId: 'bridge' | 'bvnk' | 'clear_junction'
): Promise<AdminGlobalProvidersState> {
  return adminMutate('/set-global-provider', 'POST', { currency, providerId }) as unknown as Promise<AdminGlobalProvidersState>;
}

export async function updateComplianceLimits(
  tier2DailyLimitNGN: number,
  tier1DailyLimitNGN?: number
): Promise<{ tier1DailyLimitNGN: number; tier2DailyLimitNGN: number }> {
  return adminMutate('/settings/compliance', 'POST', { tier2DailyLimitNGN, tier1DailyLimitNGN });
}

export async function updateFailoverConfig(
  autoFailoverEnabled: boolean,
  failoverOrder?: string[]
): Promise<{ autoFailoverEnabled: boolean; failoverOrder: string[] }> {
  return adminMutate('/settings/failover', 'POST', { autoFailoverEnabled, failoverOrder });
}

export async function resolveOperatorAlert(id: string): Promise<{ id: string; status: string }> {
  return adminMutate('/operator-alerts/' + encodeURIComponent(id) + '/resolve', 'POST');
}

export async function testChainRpc(
  rpcUrl: string,
  expectedChainId?: number
): Promise<{ ok: boolean; chainId?: number; latencyMs: number; error: string | null }> {
  return adminMutate('/chains/test-rpc', 'POST', { rpcUrl, expectedChainId });
}

export async function updateUserRole(userId: string, role: string): Promise<boolean> {
  try {
    const token = getAuthToken();
    const response = await fetch('/api/admin/users/' + encodeURIComponent(userId) + '/role', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({ role })
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function loadTransactions(): Promise<AdminSpendTransaction[]> {
  return adminFetch<AdminSpendTransaction[]>('/transactions', DEMO_MODE ? fallbackTransactions : []);
}

export async function getTransactionDetail(id: string): Promise<AdminSpendTransaction | null> {
  const txs = await loadTransactions();
  return txs.find((t) => t.id === id || t.reference === id) ?? null;
}

export async function loadDeposits(): Promise<AdminDeposit[]> {
  return adminFetch<AdminDeposit[]>('/deposits', DEMO_MODE ? fallbackDeposits : []);
}

export async function requeueSweep(signature: string): Promise<boolean> {
  try {
    const token = getAuthToken();
    const response = await fetch('/api/admin/sweeps/' + encodeURIComponent(signature) + '/requeue', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function recheckSweep(signature: string): Promise<boolean> {
  try {
    const token = getAuthToken();
    const response = await fetch('/api/admin/sweeps/' + encodeURIComponent(signature) + '/recheck', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function loadKycQueue(): Promise<AdminKycQueueItem[]> {
  return adminFetch<AdminKycQueueItem[]>('/kyc', DEMO_MODE ? fallbackKycQueue : []);
}

export async function loadPayoutRails(): Promise<AdminPayoutRail[]> {
  return adminFetch<AdminPayoutRail[]>('/rails', DEMO_MODE ? fallbackPayoutRails : []);
}

export async function loadRateEngineState(): Promise<AdminRateState> {
  return adminFetch<AdminRateState>('/rates', DEMO_MODE ? fallbackRateState : {
    currentRateNGN: 0,
    blendedMarketRate: 0,
    binanceP2PRate: 0,
    bybitP2PRate: 0,
    spreadMarginPct: 0,
    isOverridden: false,
    lastPolledAt: 'Never'
  });
}

function normalizeChainItem(raw: Partial<AdminChainItem> & Record<string, unknown>): AdminChainItem {
  const enabled = Boolean(raw.enabled);
  const tokenSymbol =
    typeof raw.tokenSymbol === 'string' && raw.tokenSymbol.length > 0
      ? raw.tokenSymbol
      : typeof raw.token === 'string' && raw.token.length > 0
        ? raw.token
        : 'USDC';
  const contractAddress =
    typeof raw.contractAddress === 'string' && raw.contractAddress.length > 0
      ? raw.contractAddress
      : typeof raw.tokenContractAddress === 'string'
        ? raw.tokenContractAddress
        : '';
  const type: 'EVM' | 'SOLANA' | 'STELLAR' =
    raw.type === 'SOLANA' || (typeof raw.id === 'string' && raw.id.toLowerCase().includes('solana'))
      ? 'SOLANA'
      : raw.type === 'STELLAR' || (typeof raw.id === 'string' && raw.id.toLowerCase().includes('stellar'))
        ? 'STELLAR'
        : 'EVM';

  const rawTokens = Array.isArray(raw.tokens) ? raw.tokens : [];
  const tokens: AdminChainToken[] =
    rawTokens.length > 0
      ? rawTokens.map((t: any) => ({
          symbol: String(t.symbol || 'USDC').toUpperCase(),
          name: String(t.name || t.symbol || 'USDC'),
          contractAddress: String(t.contractAddress || ''),
          decimals: typeof t.decimals === 'number' ? t.decimals : 6,
          logoUrl: typeof t.logoUrl === 'string' ? t.logoUrl : undefined,
          enabled: Boolean(t.enabled),
          depositsEnabled: t.depositsEnabled !== false,
          withdrawalsEnabled: t.withdrawalsEnabled !== false,
          isDefault: Boolean(t.isDefault)
        }))
      : [
          {
            symbol: tokenSymbol,
            name: tokenSymbol,
            contractAddress,
            decimals: typeof raw.tokenDecimals === 'number' ? raw.tokenDecimals : type === 'STELLAR' ? 7 : 6,
            enabled: true,
            depositsEnabled: typeof raw.depositsEnabled === 'boolean' ? raw.depositsEnabled : enabled,
            withdrawalsEnabled: typeof raw.withdrawalsEnabled === 'boolean' ? raw.withdrawalsEnabled : enabled,
            isDefault: true
          }
        ];

  return {
    id: String(raw.id || ''),
    name: String(raw.name || raw.id || 'Unknown Chain'),
    shortName: typeof raw.shortName === 'string' && raw.shortName.length > 0 ? raw.shortName : undefined,
    type,
    evmChainId: typeof raw.evmChainId === 'number' ? raw.evmChainId : raw.evmChainId == null ? null : Number(raw.evmChainId) || null,
    stellarNetwork: raw.stellarNetwork === 'public' || raw.stellarNetwork === 'testnet' ? raw.stellarNetwork : undefined,
    gasSponsored: typeof raw.gasSponsored === 'boolean' ? raw.gasSponsored : undefined,
    token: tokenSymbol,
    tokenSymbol,
    tokenDecimals: typeof raw.tokenDecimals === 'number' ? raw.tokenDecimals : type === 'STELLAR' ? 7 : 6,
    tokens,
    enabled,
    depositsEnabled: typeof raw.depositsEnabled === 'boolean' ? raw.depositsEnabled : enabled,
    withdrawalsEnabled: typeof raw.withdrawalsEnabled === 'boolean' ? raw.withdrawalsEnabled : enabled,
    rpcUrl: String(raw.rpcUrl || ''),
    rpcUrlFallback: typeof raw.rpcUrlFallback === 'string' ? raw.rpcUrlFallback : null,
    contractAddress,
    tokenContractAddress: contractAddress,
    treasuryAddress: typeof raw.treasuryAddress === 'string' && raw.treasuryAddress.length > 0 ? raw.treasuryAddress : undefined,
    confirmationThreshold: typeof raw.confirmationThreshold === 'number' ? raw.confirmationThreshold : Number(raw.confirmationThreshold) || 12,
    explorerTxUrlTemplate: typeof raw.explorerTxUrlTemplate === 'string' ? raw.explorerTxUrlTemplate : undefined,
    explorerName: typeof raw.explorerName === 'string' ? raw.explorerName : undefined,
    color: typeof raw.color === 'string' ? raw.color : undefined,
    logoUrl: typeof raw.logoUrl === 'string' ? raw.logoUrl : undefined,
    isDefault: typeof raw.isDefault === 'boolean' ? raw.isDefault : undefined
  };
}

function normalizeChainsPayload(
  raw: unknown,
  fallback: AdminChainItem[]
): AdminChainsResponse {
  let list: AdminChainItem[] = [];
  let mode: ChainMode | undefined;
  let activeCount: number | undefined;

  if (Array.isArray(raw)) {
    list = raw.map((item) => normalizeChainItem(item as Partial<AdminChainItem> & Record<string, unknown>));
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.chains)) {
      list = obj.chains.map((item) => normalizeChainItem(item as Partial<AdminChainItem> & Record<string, unknown>));
    }
    if (obj.mode === 'SINGLE' || obj.mode === 'MULTI') {
      mode = obj.mode;
    }
    if (typeof obj.activeCount === 'number' && Number.isFinite(obj.activeCount)) {
      activeCount = obj.activeCount;
    }
  }

  if (list.length === 0 && fallback.length > 0) {
    list = fallback.map((item) => normalizeChainItem(item as Partial<AdminChainItem> & Record<string, unknown>));
  }

  const computedActive = activeCount ?? list.filter((c) => c.enabled).length;
  const computedMode: ChainMode = mode ?? (computedActive <= 1 ? 'SINGLE' : 'MULTI');

  return {
    chains: list,
    mode: computedMode,
    activeCount: computedActive
  };
}

async function adminMutate<T>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<T> {
  const token = getAuthToken();
  const response = await fetch('/api/admin' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.success === false) {
    const message =
      (typeof payload?.message === 'string' && payload.message) ||
      (typeof payload?.error === 'string' && payload.error) ||
      `Request failed (${response.status})`;
    throw new Error(message);
  }

  return (payload?.data ?? payload) as T;
}

export async function loadChainsState(): Promise<AdminChainsResponse> {
  const fallback = DEMO_MODE ? fallbackChains : [];
  const raw = await adminFetch<AdminChainsResponse | AdminChainItem[]>('/chains', fallback);
  return normalizeChainsPayload(raw, fallback);
}

export async function loadChainConfigs(): Promise<AdminChainItem[]> {
  const state = await loadChainsState();
  return state.chains;
}

export async function toggleChainConfig(
  chainId: string,
  patch: ToggleChainPatch
): Promise<{ chain?: AdminChainItem; chains: AdminChainItem[]; mode: ChainMode; activeCount: number }> {
  const data = await adminMutate<{ chain?: Record<string, unknown>; chains?: unknown[]; mode?: ChainMode; activeCount?: number }>(
    '/chains/' + encodeURIComponent(chainId) + '/toggle',
    'POST',
    patch
  );
  const normalized = normalizeChainsPayload(data, []);
  return {
    chain: data?.chain ? normalizeChainItem(data.chain) : normalized.chains.find((c) => c.id === chainId),
    chains: normalized.chains,
    mode: normalized.mode,
    activeCount: normalized.activeCount
  };
}

export async function setChainMode(payload: {
  mode: ChainMode;
  chainId?: string;
  enabledChainIds?: string[];
}): Promise<AdminChainsResponse> {
  const data = await adminMutate<{ chains?: unknown[]; mode?: ChainMode; activeCount?: number }>(
    '/chains/mode',
    'POST',
    payload
  );
  return normalizeChainsPayload(data, []);
}

export async function addEvmChain(
  payload: AddEvmChainPayload
): Promise<{ chain?: AdminChainItem; chains: AdminChainItem[]; mode: ChainMode; activeCount: number }> {
  const data = await adminMutate<{ chain?: Record<string, unknown>; chains?: unknown[]; mode?: ChainMode; activeCount?: number }>(
    '/chains',
    'POST',
    payload
  );
  const normalized = normalizeChainsPayload(data, []);
  return {
    chain: data?.chain ? normalizeChainItem(data.chain) : normalized.chains.find((c) => c.id === payload.id),
    chains: normalized.chains,
    mode: normalized.mode,
    activeCount: normalized.activeCount
  };
}

export async function deleteCustomChain(
  chainId: string
): Promise<AdminChainsResponse> {
  const data = await adminMutate<{ chains?: unknown[]; mode?: ChainMode; activeCount?: number }>(
    '/chains/' + encodeURIComponent(chainId),
    'DELETE'
  );
  return normalizeChainsPayload(data, []);
}

export async function toggleChainToken(
  chainId: string,
  symbol: string,
  patch: { enabled?: boolean; depositsEnabled?: boolean; withdrawalsEnabled?: boolean }
): Promise<AdminChainsResponse> {
  const data = await adminMutate<{ chains?: unknown[]; mode?: ChainMode; activeCount?: number }>(
    '/chains/' + encodeURIComponent(chainId) + '/tokens/' + encodeURIComponent(symbol),
    'PATCH',
    patch
  );
  return normalizeChainsPayload(data, []);
}

export async function addChainToken(
  chainId: string,
  payload: {
    symbol: string;
    name?: string;
    contractAddress: string;
    decimals?: number;
    enabled?: boolean;
    depositsEnabled?: boolean;
    withdrawalsEnabled?: boolean;
  }
): Promise<AdminChainsResponse> {
  const data = await adminMutate<{ chains?: unknown[]; mode?: ChainMode; activeCount?: number }>(
    '/chains/' + encodeURIComponent(chainId) + '/tokens',
    'POST',
    payload
  );
  return normalizeChainsPayload(data, []);
}

export async function removeChainToken(
  chainId: string,
  symbol: string
): Promise<AdminChainsResponse> {
  const data = await adminMutate<{ chains?: unknown[]; mode?: ChainMode; activeCount?: number }>(
    '/chains/' + encodeURIComponent(chainId) + '/tokens/' + encodeURIComponent(symbol),
    'DELETE'
  );
  return normalizeChainsPayload(data, []);
}

export type AdminFeeConfig = {
  fiatWithdrawal: {
    flatNGN: number;
    percent: number;
    minNGN: number;
    maxNGN: number | null;
  };
  cryptoWithdrawal: {
    flatUSDC: number;
    percent: number;
    minUSDC: number;
    maxUSDC: number | null;
    chainOverrides?: Record<string, { flatUSDC?: number; percent?: number }>;
  };
  updatedAt?: string;
};

const DEFAULT_ADMIN_FEE_CONFIG: AdminFeeConfig = {
  fiatWithdrawal: { flatNGN: 20, percent: 0, minNGN: 0, maxNGN: null },
  cryptoWithdrawal: { flatUSDC: 0.01, percent: 0, minUSDC: 0, maxUSDC: null, chainOverrides: {} }
};

export async function loadFeeConfig(): Promise<AdminFeeConfig> {
  return adminFetch<AdminFeeConfig>('/settings/fees', DEFAULT_ADMIN_FEE_CONFIG);
}

export async function updateFeeConfig(payload: Partial<AdminFeeConfig>): Promise<AdminFeeConfig> {
  return adminMutate<AdminFeeConfig>('/settings/fees', 'POST', payload);
}


const fallbackOperatorAlerts: OperatorAlert[] = [
  {
    id: 'alt_01',
    type: 'SWEEP_EXHAUSTED',
    severity: 'HIGH',
    status: 'OPEN',
    title: 'Solana sweep retries exhausted for dep_02',
    body: 'Deposit 5K9vH...qN7x8z ($500.00 USDC) failed 4 sweep attempts due to Privy RPC timeout.',
    reference: 'dep_02',
    createdAt: '2026-09-12T02:05:12Z'
  },
  {
    id: 'alt_02',
    type: 'GAS_RUNWAY_LOW',
    severity: 'MEDIUM',
    status: 'OPEN',
    title: 'Monad treasury gas runway below 100 drips',
    body: 'Current MON balance covers ~82 sweep drips. Top up central EVM treasury vault.',
    reference: 'monad-testnet',
    createdAt: '2026-09-12T01:12:00Z'
  }
];

export async function loadOperatorAlerts(): Promise<OperatorAlert[]> {
  return adminFetch<OperatorAlert[]>('/operator-alerts', DEMO_MODE ? fallbackOperatorAlerts : []);
}

export async function loadNotifications(): Promise<AdminNotification[]> {
  return adminFetch<AdminNotification[]>('/broadcasts', DEMO_MODE ? fallbackNotifications : []);
}

export async function loadSystemSettings(): Promise<AdminSettings> {
  return adminFetch<AdminSettings>('/settings', DEMO_MODE ? fallbackSettings : {
    maintenanceMode: false,
    autoFailoverEnabled: true,
    maxDailySpendLimitNGN: 10000000,
    rateSpreadToleranceBps: 150,
    treasuryAddresses: { solana: '', monad: '' },
    health: {
      fastifyApi: 'DOWN',
      postgresPrisma: 'DOWN',
      redisBullmq: 'DOWN',
      monadMetropolisRpc: 'DOWN',
      solanaRpc: 'DOWN'
    },
    auditLogs: []
  });
}

export type AdminMaintenanceConfig = {
  enabled: boolean;
  message: string;
  estimatedMinutes: number | null;
  updatedAt?: string | null;
};

export async function loadMaintenanceConfig(): Promise<AdminMaintenanceConfig> {
  const fallback: AdminMaintenanceConfig = {
    enabled: false,
    message: '',
    estimatedMinutes: null,
    updatedAt: null
  };
  return adminFetch<AdminMaintenanceConfig>('/config/maintenance', fallback);
}

export async function updateMaintenanceConfig(config: {
  enabled: boolean;
  message?: string;
  estimatedMinutes?: number | null;
}): Promise<AdminMaintenanceConfig | null> {
  try {
    const res = await fetch('/api/admin/config/maintenance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config)
    });
    const json = await res.json();
    return json?.data ?? json;
  } catch (err) {
    console.error('Failed to update maintenance config', err);
    return null;
  }
}

export type AdminIdentityProviderConfig = {
  /** Provider actually used for new KYC checks (null = none configured). */
  provider: 'DOJAH' | 'SUMSUB' | null;
  /** Provider chosen via admin/env selection (may differ from `provider` if unconfigured). */
  selected: 'DOJAH' | 'SUMSUB' | null;
  source: 'admin' | 'env' | 'auto' | 'none' | string;
  configured: { DOJAH: boolean; SUMSUB: boolean };
  updatedAt?: string | null;
  warning?: string | null;
};

export async function loadIdentityProviderConfig(): Promise<AdminIdentityProviderConfig> {
  const fallback: AdminIdentityProviderConfig = DEMO_MODE
    ? {
        provider: 'DOJAH',
        selected: 'DOJAH',
        source: 'admin',
        configured: { DOJAH: true, SUMSUB: true },
        updatedAt: '2026-09-12T01:15:00Z'
      }
    : {
        provider: null,
        selected: null,
        source: 'none',
        configured: { DOJAH: false, SUMSUB: false },
        updatedAt: null
      };
  return adminFetch<AdminIdentityProviderConfig>('/config/identity-provider', fallback);
}

export async function updateIdentityProviderConfig(
  provider: 'DOJAH' | 'SUMSUB'
): Promise<AdminIdentityProviderConfig | null> {
  try {
    const res = await fetch('/api/admin/config/identity-provider', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider })
    });
    const json = await res.json();
    if (res.ok) return json?.data ?? json;
    console.error('Failed to update identity provider config:', json?.message || res.status);
    return null;
  } catch (err) {
    console.error('Failed to update identity provider config', err);
    return null;
  }
}

export type AdminSweepConfig = {
  mode: 'AUTO' | 'SPONSORED';
  gasPaymentMode?: 'TREASURY_FEE_PAYER' | string;
  /** Backend-resolved effective gas mode (DB value wins, validated union). */
  effectiveMode?: 'TREASURY_FEE_PAYER' | string;
  auditId?: string | null;
  receipt?: {
    changedBy: string;
    changedAt: string;
    previous: { mode: string; gasPaymentMode: string; effectiveMode: string; updatedAt?: string | null };
    new: { mode: string; gasPaymentMode: string; effectiveMode: string };
  } | null;
  updatedAt?: string | null;
};

export type DripFailureCause =
  | 'TREASURY_EMPTY'
  | 'PRIVY_DOWN'
  | 'SPONSORSHIP_OFF'
  | 'RPC_TIMEOUT'
  | 'UNKNOWN';

export type AdminDrip = {
  id: string;
  time: string;
  chain: string;
  walletAddress: string;
  amountNative: number;
  txHash: string;
  trigger: string;
  status: string;
  cause: DripFailureCause | null;
};

export type DripLedger = {
  drips: AdminDrip[];
  totals: {
    last24h: { count: number; confirmed: number; failed: number; pending: number };
    spentNativePerChain24h: { solana: number; monad: number };
  };
};

export type TreasuryChainSnapshot = {
  chain: string;
  nativeSymbol: string;
  treasuryAddress: string;
  nativeBalance: number | null;
  nativeError: string | null;
  floatToken: string;
  floatTokenAddress: string;
  floatBalance: number | null;
  floatError: string | null;
  dripAmount: number;
  dripThreshold: number;
  dripsRemaining: number | null;
  lowRunway: boolean;
};

export type TreasurySnapshot = {
  chains: TreasuryChainSnapshot[];
  error?: string;
};

export type SweepHealth = {
  summary: {
    pendingUSDC: number;
    processingUSDC: number;
    sweptUSDC: number;
    failedUSDC: number;
    blockedUSDC: number;
    floatExposureUSDC: number;
    unsupportedUSDC: number;
    totalDeposits: number;
    exhaustedCount: number;
  };
  accessibility: Array<{
    sweepStatus: string;
    chain: string;
    accessMode: string;
    count: number;
    amountUSDC: number;
  }>;
  staleProcessing: Array<{
    id: string;
    userId: string;
    chain: string;
    tokenSymbol: string;
    amountUSDC: number;
    signature: string;
    sweepAttemptCount: number;
    updatedAt: string;
    createdAt: string;
  }>;
  exhausted: Array<{
    id: string;
    userId: string;
    chain: string;
    tokenSymbol: string;
    amountUSDC: number;
    signature: string;
    sweepStatus: string;
    sweepError: string | null;
    sweepAttemptCount: number;
    nextSweepAttemptAt: string | null;
    createdAt: string;
  }>;
  // New fields from /api/health/sweep endpoint
  unbackedExposureUSDC?: number;
  unbackedByStatus?: Record<string, number>;
  latestSnapshotUnbackedUSDC?: number;
  alertThresholdUSDC?: number;
};

export async function loadSweepConfig(): Promise<AdminSweepConfig> {
  const fallback: AdminSweepConfig = {
    mode: 'AUTO',
    gasPaymentMode: 'PRIVY_SPONSOR',
    effectiveMode: 'PRIVY_SPONSOR',
    updatedAt: null
  };
  return adminFetch<AdminSweepConfig>('/config/sweep', fallback);
}

export async function updateSweepConfig(
  mode: 'AUTO' | 'SPONSORED',
  gasPaymentMode?: 'PRIVY_SPONSOR' | 'TREASURY_FEE_PAYER'
): Promise<AdminSweepConfig | null> {
  try {
    const token = getAuthToken();
    const res = await fetch('/api/admin/config/sweep', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(gasPaymentMode ? { mode, gasPaymentMode } : { mode })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.message || `Sweep config update failed (${res.status})`);
    return json?.data ?? json;
  } catch (err) {
    console.error('Failed to update sweep config', err);
    throw err;
  }
}

const emptyDripLedger: DripLedger = {
  drips: [],
  totals: {
    last24h: { count: 0, confirmed: 0, failed: 0, pending: 0 },
    spentNativePerChain24h: { solana: 0, monad: 0 }
  }
};

const fallbackDripLedger: DripLedger = {
  drips: [
    {
      id: 'drp_01',
      time: '2026-09-12T02:28:00Z',
      chain: 'monad',
      walletAddress: '0x1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b',
      amountNative: 0.015,
      txHash: '0x9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b',
      trigger: 'SWEEP_PREFLIGHT',
      status: 'CONFIRMED',
      cause: null
    },
    {
      id: 'drp_02',
      time: '2026-09-12T01:49:10Z',
      chain: 'solana',
      walletAddress: '9X4y8mQvR7xP4nL8wT1yB3cF5hJ2dK9sA4eU7pL1q',
      amountNative: 0.0025,
      txHash: '3mK9vH7xP4nL8wT1yB3cF5hJ2dK9sA4eU7pL1qN7x',
      trigger: 'SWEEP_RETRY',
      status: 'FAILED',
      cause: 'RPC_TIMEOUT'
    },
    {
      id: 'drp_03',
      time: '2026-09-11T23:12:44Z',
      chain: 'monad',
      walletAddress: '0x554433221100ffeeddccbbaa9988776655443322',
      amountNative: 0.015,
      txHash: '0x1f2e3d4c5b6a79887766554433221100aabbccdd',
      trigger: 'SWEEP_PREFLIGHT',
      status: 'CONFIRMED',
      cause: null
    }
  ],
  totals: {
    last24h: { count: 14, confirmed: 12, failed: 1, pending: 1 },
    spentNativePerChain24h: { solana: 0.0175, monad: 0.135 }
  }
};

const fallbackTreasury: TreasurySnapshot = {
  chains: [
    {
      chain: 'solana',
      nativeSymbol: 'SOL',
      treasuryAddress: 'KudiTreasurySolanaDevnet11111111111111111111',
      nativeBalance: 4.82,
      nativeError: null,
      floatToken: 'USDC',
      floatTokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      floatBalance: 18420.5,
      floatError: null,
      dripAmount: 0.0025,
      dripThreshold: 0.5,
      dripsRemaining: 1928,
      lowRunway: false
    },
    {
      chain: 'monad',
      nativeSymbol: 'MON',
      treasuryAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
      nativeBalance: 1.23,
      nativeError: null,
      floatToken: 'AUSD',
      floatTokenAddress: '0x000000000000000000000000000000000000AUSD',
      floatBalance: 12650.0,
      floatError: null,
      dripAmount: 0.015,
      dripThreshold: 1.5,
      dripsRemaining: 82,
      lowRunway: true
    }
  ]
};

const fallbackSweepHealth: SweepHealth = {
  summary: {
    pendingUSDC: 320.0,
    processingUSDC: 150.0,
    sweptUSDC: 29471.0,
    failedUSDC: 500.0,
    blockedUSDC: 0.0,
    floatExposureUSDC: 970.0,
    unsupportedUSDC: 0.0,
    totalDeposits: 42,
    exhaustedCount: 1
  },
  accessibility: [
    { sweepStatus: 'SWEPT', chain: 'monad', accessMode: 'SERVER_CUSTODY', count: 24, amountUSDC: 16200.0 },
    { sweepStatus: 'SWEPT', chain: 'solana', accessMode: 'SERVER_CUSTODY', count: 15, amountUSDC: 13271.0 },
    { sweepStatus: 'SWEEP_FAILED', chain: 'solana', accessMode: 'SERVER_CUSTODY', count: 1, amountUSDC: 500.0 }
  ],
  staleProcessing: [],
  exhausted: [
    {
      id: 'dep_02',
      userId: 'usr_02',
      chain: 'solana',
      tokenSymbol: 'USDC',
      amountUSDC: 500.0,
      signature: '5K9vH...qN7x8z',
      sweepStatus: 'SWEEP_FAILED',
      sweepError: 'Privy RPC timeout awaiting signature',
      sweepAttemptCount: 4,
      nextSweepAttemptAt: '2026-09-12T02:05:12Z',
      createdAt: '2026-09-12T01:50:12Z'
    }
  ],
  unbackedExposureUSDC: 970.0,
  unbackedByStatus: { PENDING: 320.0, PROCESSING: 150.0, SWEEP_FAILED: 500.0 },
  latestSnapshotUnbackedUSDC: 970.0,
  alertThresholdUSDC: 5000.0
};

export async function loadDrips(chain?: 'solana' | 'monad', limit = 200): Promise<DripLedger> {
  const params = new URLSearchParams();
  params.set('limit', String(Math.min(Math.max(limit, 1), 200)));
  if (chain) params.set('chain', chain);
  const ledger = await adminFetch<DripLedger>('/drips?' + params.toString(), DEMO_MODE ? fallbackDripLedger : emptyDripLedger);
  // Client-side backstop: the admin proxy forwards the path but not the query
  // string, so when served through it the server returns the unfiltered
  // default page — filter/slice locally so the UI is correct either way.
  const drips = Array.isArray(ledger?.drips) ? ledger.drips : [];
  const filtered = (chain ? drips.filter((d) => d.chain === chain) : drips).slice(0, limit);
  return { drips: filtered, totals: ledger?.totals || emptyDripLedger.totals };
}

export async function loadTreasury(): Promise<TreasurySnapshot> {
  return adminFetch<TreasurySnapshot>('/treasury', DEMO_MODE ? fallbackTreasury : { chains: [] });
}

export async function loadSweepHealth(): Promise<SweepHealth | null> {
  try {
    const token = getAuthToken();
    const response = await fetch('/api/admin/sweeps/health', {
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      cache: 'no-store'
    });
    if (!response.ok) return DEMO_MODE ? fallbackSweepHealth : null;
    const payload = await response.json();
    if (payload?.demoFallback) return DEMO_MODE ? fallbackSweepHealth : null;
    if (payload?.data) return payload.data as SweepHealth;
    if (payload && !payload.success) return DEMO_MODE ? fallbackSweepHealth : null;
    return payload as SweepHealth;
  } catch (error) {
    console.warn('[AdminData] Live sweep health fetch failed:', error instanceof Error ? error.message : error);
    return DEMO_MODE ? fallbackSweepHealth : null;
  }
}

export async function loadPublicSweepHealth(): Promise<Partial<SweepHealth> | null> {
  if (DEMO_MODE) {
    return fallbackSweepHealth;
  }
  try {
    const response = await fetch('/api/health/sweep', {
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store'
    });
    if (!response.ok) return DEMO_MODE ? fallbackSweepHealth : null;
    const payload = await response.json();
    if (payload?.data) return payload.data as Partial<SweepHealth>;
    return payload as Partial<SweepHealth>;
  } catch (error) {
    console.warn('[AdminData] Public sweep health fetch failed:', error instanceof Error ? error.message : error);
    return DEMO_MODE ? fallbackSweepHealth : null;
  }
}

