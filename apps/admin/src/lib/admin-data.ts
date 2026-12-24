export type KpiCard = {
  label: string;
  value: string;
  delta: string;
  tone: 'primary' | 'success' | 'warning' | 'muted';
  description?: string;
};

export type NormalizedSweepStatus =
  | 'SWEPT'
  | 'PENDING'
  | 'PROCESSING'
  | 'FAILED'
  | 'BLOCKED'
  | 'UNKNOWN';

export function normalizeSweepStatus(raw?: string | null): NormalizedSweepStatus {
  const upper = (raw || '').trim().toUpperCase();
  if (!upper) return 'PENDING';
  if (upper === 'SWEPT' || upper === 'CONFIRMED' || upper === 'COMPLETED') return 'SWEPT';
  if (upper === 'FAILED' || upper === 'SWEEP_FAILED') return 'FAILED';
  if (upper === 'BLOCKED' || upper === 'SWEEP_BLOCKED') return 'BLOCKED';
  if (upper === 'PROCESSING' || upper === 'SWEEP_PROCESSING') return 'PROCESSING';
  if (upper === 'PENDING' || upper === 'SWEEP_PENDING') return 'PENDING';
  return 'UNKNOWN';
}

export function isSweptStatus(raw?: string | null): boolean {
  return normalizeSweepStatus(raw) === 'SWEPT';
}

export function isSweepRetryableStatus(raw?: string | null): boolean {
  const s = normalizeSweepStatus(raw);
  return s === 'FAILED' || s === 'BLOCKED';
}

export function isSweepProcessingStatus(raw?: string | null): boolean {
  return normalizeSweepStatus(raw) === 'PROCESSING';
}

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
  walletCount?: number;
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
  status: string;
  failureReason?: string;
  flagged?: boolean;
  flagReason?: string | null;
  flaggedAt?: string | null;
  flaggedBy?: string | null;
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
  chain: string;
  txHash: string;
  token: string;
  amount: number;
  confirmations: number;
  status: 'CONFIRMED' | 'PENDING' | 'FAILED' | string;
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
  phoneNumber?: string;
  bvn: string;
  nin: string;
  requestedTier: 'UNVERIFIED' | 'TIER_1' | 'TIER_2';
  currentTier?: 'UNVERIFIED' | 'TIER_1' | 'TIER_2' | string;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  livenessConfidenceScore: number | null;
  documentType: string;
  kycMethod?: string | null;
  kycProvider?: string | null;
  rejectionReason?: string | null;
  submittedAt: string;
};

export type AdminPayoutRailId = 'MONNIFY' | 'SQUAD' | 'BACHS';

export type AdminPayoutRail = {
  id: AdminPayoutRailId | string;
  name: string;
  active: boolean;
  balanceNGN: number;
  latencyMs: number;
  successRate: number;
  supportedRails: string[];
  configured?: boolean;
  missingCredentials?: string[];
  priority?: number;
};

export type AdminRateState = {
  currentRateNGN: number;
  blendedMarketRate: number;
  rawP2PRateNGN?: number;
  binanceP2PRate: number | null;
  bybitP2PRate: number | null;
  spreadMarginPct: number;
  spreadPercentage?: number;
  isOverridden: boolean;
  isManualOverride?: boolean;
  isPaused?: boolean;
  paused?: boolean;
  pausedAt?: string | null;
  isStale?: boolean;
  source?: string;
  overrideExpiry?: string;
  lastPolledAt: string;
  lastUpdated?: string;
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
  minDeposit?: number | null;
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

export type UpdateChainPayload = {
  name?: string;
  rpcUrl?: string;
  rpcUrlFallback?: string | null;
  tokenContractAddress?: string;
  treasuryAddress?: string | null;
  confirmationThreshold?: number;
  explorerTxUrlTemplate?: string;
  minDeposit?: number | null;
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
  failoverOrder?: string[];
  tier1DailyLimitNGN?: number;
  maxDailySpendLimitNGN: number;
  rateSpreadToleranceBps: number;
  treasuryAddresses?: {
    solana?: string;
    monad?: string;
    stellar?: string;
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

export type AdminReconciliationChainRow = {
  chain: string;
  depositCount: number;
  depositedUSDC: number;
  sweptUSDC: number;
  unsweptUSDC: number;
};

export type AdminReconciliationPayoutRow = {
  provider: string;
  currency?: string;
  count: number;
  amountUSDC: number;
  amountFiat: number;
  feeFiat?: number;
};

export type AdminReconciliationSummary = {
  generatedAt?: string | null;
  window?: { from?: string | null; to?: string | null };
  totalCryptoDepositsUSDC: number;
  totalCryptoSweptUSDC: number;
  totalCryptoWithdrawalsUSDC: number;
  totalNgnPayoutsUSDC: number;
  totalNgnPayoutsNGN: number;
  totalGlobalPayoutsUSDC: number;
  totalPayoutsDisbursedUSDC: number;
  totalUserLiabilitiesUSDC: number;
  netDeltaUSDC: number;
  unbackedExposureUSDC: number;
  byChain: AdminReconciliationChainRow[];
  byProvider: AdminReconciliationPayoutRow[];
  status?: 'BALANCED' | 'DRIFT' | 'EXPOSURE' | string;
};

export type AdminListenerHeartbeat = {
  workerName: string;
  chain?: string | null;
  status: 'HEALTHY' | 'STALE' | 'ERROR' | 'DOWN' | 'OFFLINE' | string;
  lastHeartbeatAt: string | null;
  ageSeconds?: number | null;
  lastBlock?: number | string | null;
  errorCount?: number;
  lastError?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type AdminListenerHealthResponse = {
  workers: AdminListenerHeartbeat[];
  chains: Record<string, AdminListenerHeartbeat>;
  healthyCount: number;
  staleCount: number;
  errorCount: number;
  checkedAt?: string | null;
};

export type AdminCustodyChainSummary = {
  chain: string;
  walletCount: number;
  depositedUSDC: number;
  sweptUSDC: number;
  unsweptUSDC: number;
  treasuryAddress?: string | null;
};

export type AdminCustodySummary = {
  custodyTrack: string;
  custodyProvider?: string;
  totalWallets: number;
  totalUserBalanceUSDC: number;
  totalReservedUSDC: number;
  totalDepositedUSDC: number;
  totalUnsweptUSDC: number;
  chains: AdminCustodyChainSummary[];
  treasuryVaults: Array<{
    chain: string;
    address: string;
    nativeSymbol?: string;
    nativeBalance?: number | null;
    floatToken?: string;
    floatBalance?: number | null;
  }>;
};

const DEMO_MODE =
  process.env.NODE_ENV !== 'production' &&
  process.env.NEXT_PUBLIC_ADMIN_ALLOW_DEMO_DATA === 'true';

async function adminFetch<T>(path: string, fallback: T): Promise<T> {
  try {
    const response = await fetch('/api/admin' + path, {
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
    });

    if (response.ok) {
      const payload = await response.json();
      if (payload?.demoFallback && DEMO_MODE) return fallback;
      if (payload?.demoFallback && !DEMO_MODE) return fallback;
      if (payload?.data !== undefined) return payload.data as T;
      if (payload?.success === false) throw new Error(payload.message || 'Admin API failed');
      if (payload !== undefined && payload !== null) return payload as T;
    }
  } catch (error) {
    console.warn('[AdminData] Live admin fetch failed:', path, error instanceof Error ? error.message : error);
  }

  // Always return the caller's typed safe fallback (mock only when DEMO_MODE is true;
  // callers pass clean empty/zero typed structures when DEMO_MODE is false).
  return fallback;
}

async function adminMutate<T>(
  path: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown
): Promise<T> {
  const response = await fetch('/api/admin' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.success === false) {
    const message =
      (typeof payload?.error?.message === 'string' && payload.error.message) ||
      (typeof payload?.message === 'string' && payload.message) ||
      (typeof payload?.error === 'string' && payload.error) ||
      `Request failed (${response.status})`;
    throw new Error(message);
  }

  return (payload?.data ?? payload) as T;
}

// ─── MOCK / DEMO DATASETS (USED ONLY WHEN DEMO_MODE === true) ─────────

const fallbackKpis: KpiCard[] = [
  { label: '24h Processed Volume', value: '₦48,250,000', delta: '+18.4%', tone: 'primary', description: '$30,441 USDC disbursed to NGN' },
  { label: 'Active Custody Wallets', value: '1,428', delta: '+12.1%', tone: 'success', description: 'Monad + Solana + Stellar' },
  { label: 'Live Exchange Rate', value: '₦1,585.50', delta: '+0.4%', tone: 'warning', description: 'Blended Binance & Bybit P2P' },
  { label: 'Active Payout Rail', value: 'Bachs VA', delta: '99.5%', tone: 'muted', description: 'Failover: Bachs → Monnify → Squad' },
];

const fallbackVolumeChart = [
  { label: 'Mon', usdc: 14200, ngn: 22507000 },
  { label: 'Tue', usdc: 18900, ngn: 29956500 },
  { label: 'Wed', usdc: 23100, ngn: 36613500 },
  { label: 'Thu', usdc: 28500, ngn: 45172500 },
  { label: 'Fri', usdc: 34200, ngn: 54207000 },
  { label: 'Sat', usdc: 39800, ngn: 63083000 },
  { label: 'Sun', usdc: 48250, ngn: 76476250 },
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
    payoutProvider: 'MONNIFY',
    status: 'SUCCESS',
    createdAt: '2026-09-12 02:45:10',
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
    createdAt: '2026-09-12 02:18:22',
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
    payoutProvider: 'BACHS',
    status: 'PENDING',
    createdAt: '2026-09-12 01:54:05',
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
    createdAt: '2026-09-11 23:30:18',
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
    payoutProvider: 'MONNIFY',
    status: 'FAILED',
    failureReason: 'Destination bank network timeout during NIP transfer settlement',
    createdAt: '2026-09-11 21:12:00',
  },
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
    sweepStatus: 'CONFIRMED',
    sweepAttemptCount: 1,
    createdAt: '2026-09-12 02:30:00',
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
    sweepStatus: 'FAILED',
    sweepError: 'Privy RPC timeout awaiting signature',
    sweepAttemptCount: 4,
    nextSweepAttemptAt: '2026-09-12 02:05:12',
    createdAt: '2026-09-12 01:50:12',
  },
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
      { chain: 'Solana', address: '6Z2k9mQvR7xP4nL8wT1yB3cF5hJ2dK9sA4eU7mQ8p', custodyType: 'PRIVY_SERVER' },
    ],
    virtualAccounts: [
      { bankName: 'Wema Bank (Kudi VA)', accountNumber: '8031234567', accountName: 'Kudi/Chinedu Okafor' },
    ],
    createdAt: '2026-08-15',
    lastActive: '10 mins ago',
  },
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
    submittedAt: '2026-09-12 01:20:00',
  },
];

const fallbackPayoutRails: AdminPayoutRail[] = [
  {
    id: 'BACHS',
    name: 'Bachs Virtual Accounts',
    active: true,
    balanceNGN: 15000000,
    latencyMs: 250,
    successRate: 99.5,
    configured: true,
    priority: 1,
    supportedRails: ['Virtual Accounts', 'Bank Transfer', 'Local Payment Methods'],
  },
  {
    id: 'MONNIFY',
    name: 'Monnify (Moniepoint)',
    active: false,
    balanceNGN: 20000000,
    latencyMs: 380,
    successRate: 99.2,
    configured: true,
    priority: 2,
    supportedRails: ['NIP Interbank', 'Dedicated Virtual Accounts', 'Instant Settlement'],
  },
  {
    id: 'SQUAD',
    name: 'Squad GTCO Payout',
    active: false,
    balanceNGN: 25100000,
    latencyMs: 510,
    successRate: 98.9,
    configured: true,
    priority: 3,
    supportedRails: ['GTCO Priority Rail', 'NIP Interbank', 'Dedicated Virtual Accounts'],
  },
];

const fallbackRateState: AdminRateState = {
  currentRateNGN: 1585.5,
  blendedMarketRate: 1583.3,
  binanceP2PRate: 1581.1,
  bybitP2PRate: 1585.5,
  spreadMarginPct: 0.9,
  isOverridden: false,
  isPaused: false,
  isStale: false,
  source: 'BLENDED_P2P',
  lastPolledAt: 'Just now (15s ago)',
  history: [],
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
    isDefault: true,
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
    isDefault: true,
  },
];

const fallbackNotifications: AdminNotification[] = [
  {
    id: 'nt_01',
    title: 'Monad Metropolis AUSD Deposit Live',
    body: 'Deposit Agora AUSD on Monad Testnet and enjoy sub-second off-ramping into your Naira account.',
    channel: 'PUSH',
    audience: 'ALL',
    sentAt: '2026-09-11 14:00',
    deliveredCount: 1420,
  },
];

const fallbackSettings: AdminSettings = {
  maintenanceMode: false,
  autoFailoverEnabled: true,
  failoverOrder: ['BACHS', 'MONNIFY', 'SQUAD'],
  tier1DailyLimitNGN: 50000,
  maxDailySpendLimitNGN: 10000000,
  rateSpreadToleranceBps: 150,
  treasuryAddresses: {
    solana: 'KudiTreasurySolanaDevnet11111111111111111111',
    monad: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    stellar: '',
  },
  health: {
    fastifyApi: 'HEALTHY',
    postgresPrisma: 'HEALTHY',
    redisBullmq: 'HEALTHY',
    monadMetropolisRpc: 'HEALTHY',
    solanaRpc: 'HEALTHY',
  },
  auditLogs: [],
};

function asNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asNullableNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function normalizeRateState(
  raw: (Partial<AdminRateState> & Record<string, unknown>) | null | undefined,
  fallback: AdminRateState
): AdminRateState {
  const src = raw || {};
  const currentRateNGN = asNumber(src.currentRateNGN, fallback.currentRateNGN);
  const blendedMarketRate = asNumber(
    src.blendedMarketRate ?? src.rawP2PRateNGN,
    fallback.blendedMarketRate
  );
  const spreadMarginPct = asNumber(
    src.spreadMarginPct ?? src.spreadPercentage,
    fallback.spreadMarginPct
  );
  const binanceP2PRate =
    src.binanceP2PRate !== undefined
      ? asNullableNumber(src.binanceP2PRate)
      : fallback.binanceP2PRate;
  const bybitP2PRate =
    src.bybitP2PRate !== undefined
      ? asNullableNumber(src.bybitP2PRate)
      : fallback.bybitP2PRate;

  return {
    currentRateNGN,
    blendedMarketRate,
    rawP2PRateNGN: asNumber(src.rawP2PRateNGN, blendedMarketRate),
    binanceP2PRate,
    bybitP2PRate,
    spreadMarginPct,
    spreadPercentage: spreadMarginPct,
    isOverridden: Boolean(src.isOverridden ?? src.isManualOverride ?? fallback.isOverridden),
    isManualOverride: Boolean(src.isManualOverride ?? src.isOverridden ?? fallback.isOverridden),
    isPaused: Boolean(src.isPaused ?? src.paused ?? fallback.isPaused),
    paused: Boolean(src.paused ?? src.isPaused ?? fallback.isPaused),
    pausedAt: typeof src.pausedAt === 'string' ? src.pausedAt : fallback.pausedAt ?? null,
    isStale: Boolean(src.isStale ?? fallback.isStale),
    source: asString(src.source, fallback.source || ''),
    overrideExpiry: typeof src.overrideExpiry === 'string' ? src.overrideExpiry : undefined,
    lastPolledAt: asString(src.lastPolledAt ?? src.lastUpdated, fallback.lastPolledAt),
    lastUpdated: asString(src.lastUpdated ?? src.lastPolledAt, fallback.lastPolledAt),
    history: Array.isArray(src.history)
      ? src.history.map((row: Record<string, unknown>) => ({
          source: asString(row?.source, 'ORACLE'),
          bidRate: asNumber(row?.bidRate, 0),
          askRate: asNumber(row?.askRate, 0),
          blendedRate: asNumber(row?.blendedRate, 0),
          createdAt: asString(row?.createdAt, ''),
        }))
      : fallback.history,
  };
}

function normalizeTransactionItem(
  tx: Partial<AdminSpendTransaction> & Record<string, unknown>,
  defaultRateNGN = 0
): AdminSpendTransaction {
  return {
    id: asString(tx.id, ''),
    reference: asString(tx.reference, asString(tx.id, '')),
    userId: asString(tx.userId, ''),
    userName: asString(tx.userName, ''),
    userEmail: asString(tx.userEmail, ''),
    amountUSDC: asNumber(tx.amountUSDC, 0),
    exchangeRateNGN: asNumber(tx.exchangeRateNGN, defaultRateNGN),
    amountNGN: asNumber(tx.amountNGN, 0),
    feeNGN: asNumber(tx.feeNGN, 0),
    recipientBankName: asString(tx.recipientBankName, ''),
    recipientBankCode: asString(tx.recipientBankCode, ''),
    recipientAccountNumber: asString(tx.recipientAccountNumber, ''),
    recipientAccountName: asString(tx.recipientAccountName, ''),
    payoutProvider: asString(tx.payoutProvider ?? tx.provider, ''),
    status: asString(tx.status, 'PENDING'),
    failureReason: typeof tx.failureReason === 'string' ? tx.failureReason : undefined,
    flagged: Boolean(tx.flagged ?? tx.flaggedSuspicious),
    flagReason: typeof tx.flagReason === 'string' ? tx.flagReason : null,
    flaggedAt: typeof tx.flaggedAt === 'string' ? tx.flaggedAt : null,
    flaggedBy: typeof tx.flaggedBy === 'string' ? tx.flaggedBy : null,
    sweepStatus: typeof tx.sweepStatus === 'string' ? tx.sweepStatus : undefined,
    sweepTxHash: typeof tx.sweepTxHash === 'string' ? tx.sweepTxHash : null,
    sweepError: typeof tx.sweepError === 'string' ? tx.sweepError : null,
    sweepAttemptCount:
      tx.sweepAttemptCount !== undefined ? asNumber(tx.sweepAttemptCount, 0) : undefined,
    category: typeof tx.category === 'string' ? tx.category : undefined,
    chain: typeof tx.chain === 'string' ? tx.chain : null,
    toAddress: typeof tx.toAddress === 'string' ? tx.toAddress : null,
    txHash: typeof tx.txHash === 'string' ? tx.txHash : null,
    createdAt: asString(tx.createdAt, ''),
  };
}

function normalizeDepositItem(
  dep: Partial<AdminDeposit> & Record<string, unknown>
): AdminDeposit {
  return {
    id: asString(dep.id, ''),
    userId: asString(dep.userId, ''),
    userName: asString(dep.userName, ''),
    chain: asString(dep.chain, 'Unknown'),
    txHash: asString(dep.txHash ?? dep.signature, ''),
    token: asString(dep.token ?? dep.tokenSymbol, 'USDC'),
    amount: asNumber(dep.amount ?? dep.amountUSDC, 0),
    confirmations: asNumber(dep.confirmations, 0),
    status: asString(dep.status, 'PENDING'),
    sweepStatus: typeof dep.sweepStatus === 'string' ? dep.sweepStatus : undefined,
    sweepTxHash: typeof dep.sweepTxHash === 'string' ? dep.sweepTxHash : null,
    sweepError: typeof dep.sweepError === 'string' ? dep.sweepError : null,
    sweepAttemptCount: asNumber(dep.sweepAttemptCount, 0),
    nextSweepAttemptAt:
      typeof dep.nextSweepAttemptAt === 'string' ? dep.nextSweepAttemptAt : null,
    sweptAt: typeof dep.sweptAt === 'string' ? dep.sweptAt : null,
    walletAddress: typeof dep.walletAddress === 'string' ? dep.walletAddress : null,
    privyWalletId: typeof dep.privyWalletId === 'string' ? dep.privyWalletId : null,
    walletCustody: typeof dep.walletCustody === 'string' ? dep.walletCustody : undefined,
    walletCustodyType:
      typeof dep.walletCustodyType === 'string' ? dep.walletCustodyType : null,
    createdAt: asString(dep.createdAt, ''),
  };
}

function normalizePayoutRailItem(
  rail: Partial<AdminPayoutRail> & Record<string, unknown>
): AdminPayoutRail {
  const rawId = asString(rail.id ?? rail.provider ?? rail.providerId, '').toUpperCase();
  return {
    id: rawId,
    name: asString(rail.name, rawId || 'Payout Rail'),
    active: Boolean(rail.active),
    balanceNGN: asNumber(rail.balanceNGN ?? rail.volumeNGN, 0),
    latencyMs: asNumber(rail.latencyMs, 0),
    successRate: asNumber(rail.successRate, 0),
    supportedRails: Array.isArray(rail.supportedRails)
      ? rail.supportedRails.map((s) => String(s))
      : [],
    configured:
      typeof rail.configured === 'boolean' ? rail.configured : undefined,
    missingCredentials: Array.isArray(rail.missingCredentials)
      ? rail.missingCredentials.map((s) => String(s))
      : undefined,
    priority:
      rail.priority !== undefined
        ? asNumber(rail.priority, 0)
        : rail.failoverPriority !== undefined
          ? asNumber(rail.failoverPriority, 0)
          : undefined,
  };
}

function normalizeDashboardSnapshot(
  snapshot: (Partial<AdminDashboardSnapshot> & Record<string, unknown>) | null | undefined,
  fallback: AdminDashboardSnapshot
): AdminDashboardSnapshot {
  const source = snapshot || {};
  const normalizedRate = normalizeRateState(
    source.rateState as (Partial<AdminRateState> & Record<string, unknown>) | undefined,
    fallback.rateState
  );

  // NEVER spread fallbackTransactions[0], fallbackDeposits[0], or fallbackPayoutRails[0]
  // underneath live API items — construct clean typed objects with empty/zero defaults.
  const recentTransactions = Array.isArray(source.recentTransactions)
    ? source.recentTransactions.map((tx) =>
        normalizeTransactionItem(
          (tx || {}) as Partial<AdminSpendTransaction> & Record<string, unknown>,
          normalizedRate.currentRateNGN
        )
      )
    : fallback.recentTransactions;

  const recentDeposits = Array.isArray(source.recentDeposits)
    ? source.recentDeposits.map((dep) =>
        normalizeDepositItem((dep || {}) as Partial<AdminDeposit> & Record<string, unknown>)
      )
    : fallback.recentDeposits;

  const payoutRails = Array.isArray(source.payoutRails)
    ? source.payoutRails
        .map((rail) =>
          normalizePayoutRailItem((rail || {}) as Partial<AdminPayoutRail> & Record<string, unknown>)
        )
        .filter((rail) => rail.id !== 'PAYSTACK')
    : fallback.payoutRails;

  return {
    kpis:
      Array.isArray(source.kpis) && source.kpis.length > 0 ? source.kpis : fallback.kpis,
    volumeChart: Array.isArray(source.volumeChart)
      ? source.volumeChart.map((point) => ({
          label: asString(point?.label, ''),
          usdc: asNumber(point?.usdc, 0),
          ngn: asNumber(point?.ngn, 0),
        }))
      : fallback.volumeChart,
    recentTransactions,
    recentDeposits,
    rateState: normalizedRate,
    payoutRails,
    custodyTrack: asString(source.custodyTrack, fallback.custodyTrack),
    usersSummary: {
      total: asNumber(source.usersSummary?.total, fallback.usersSummary.total),
      tier1: asNumber(source.usersSummary?.tier1, fallback.usersSummary.tier1),
      tier2: asNumber(source.usersSummary?.tier2, fallback.usersSummary.tier2),
      verifiedKycPct: asNumber(
        source.usersSummary?.verifiedKycPct,
        fallback.usersSummary.verifiedKycPct
      ),
    },
  };
}

// ─── LOADER FUNCTIONS ──────────────────────────────────────────────────

function emptyRateState(): AdminRateState {
  return {
    currentRateNGN: 0,
    blendedMarketRate: 0,
    binanceP2PRate: null,
    bybitP2PRate: null,
    spreadMarginPct: 0,
    isOverridden: false,
    isPaused: false,
    lastPolledAt: 'Never',
    history: [],
  };
}

function emptyDashboardSnapshot(liveRails: AdminPayoutRail[]): AdminDashboardSnapshot {
  return {
    kpis: [
      { label: '24h Processed Volume', value: '₦0', delta: '—', tone: 'primary', description: 'No data' },
      { label: 'Active Custody Wallets', value: '0', delta: '—', tone: 'success', description: 'No data' },
      { label: 'Live Exchange Rate', value: '₦0', delta: '—', tone: 'warning', description: 'No data' },
      { label: 'Active Payout Rail', value: '—', delta: '—', tone: 'muted', description: 'No data' },
    ],
    volumeChart: [],
    recentTransactions: [],
    recentDeposits: [],
    rateState: emptyRateState(),
    payoutRails: liveRails,
    custodyTrack: 'Unknown',
    usersSummary: { total: 0, tier1: 0, tier2: 0, verifiedKycPct: 0 },
  };
}

export async function loadDashboardSnapshot(): Promise<AdminDashboardSnapshot> {
  const liveRails = await loadPayoutRails();
  const snapshotFallback: AdminDashboardSnapshot = DEMO_MODE
    ? {
        kpis: fallbackKpis,
        volumeChart: fallbackVolumeChart,
        recentTransactions: fallbackTransactions,
        recentDeposits: fallbackDeposits,
        rateState: fallbackRateState,
        payoutRails: liveRails.length > 0 ? liveRails : fallbackPayoutRails,
        custodyTrack: 'Track A: Self-Custody (Privy Embedded Server Wallets)',
        usersSummary: {
          total: fallbackUsers.length,
          tier1: fallbackUsers.filter((u) => u.kycTier === 'TIER_1').length,
          tier2: fallbackUsers.filter((u) => u.kycTier === 'TIER_2').length,
          verifiedKycPct: 80,
        },
      }
    : emptyDashboardSnapshot(liveRails);

  const res = await adminFetch<AdminDashboardSnapshot>('/dashboard', snapshotFallback);
  const normalized = normalizeDashboardSnapshot(res, snapshotFallback);

  // Replace zeroed /dashboard placeholder payoutRails with live /api/admin/rails data
  const allDashboardRailsZeroed =
    normalized.payoutRails.length === 0 ||
    normalized.payoutRails.every(
      (r) => r.balanceNGN === 0 && r.latencyMs === 0 && r.successRate === 0
    );
  if (liveRails.length > 0 && (allDashboardRailsZeroed || normalized.payoutRails.length < liveRails.length)) {
    normalized.payoutRails = liveRails;
  }
  return normalized;
}

export async function loadUsers(): Promise<AdminUser[]> {
  const rows = await adminFetch<AdminUser[]>('/users', DEMO_MODE ? fallbackUsers : []);
  return Array.isArray(rows)
    ? rows.map((u) => ({
        ...u,
        fullName: u.fullName || u.email || u.phoneNumber || u.id || 'Unnamed User',
        email: u.email || '',
        phoneNumber: u.phoneNumber || '',
        balanceUSDC: asNumber(u.balanceUSDC, 0),
        totalSpendNGN: asNumber(u.totalSpendNGN, 0),
        spendCount: asNumber(u.spendCount, 0),
        wallets: Array.isArray(u.wallets) ? u.wallets : [],
        virtualAccounts: Array.isArray(u.virtualAccounts) ? u.virtualAccounts : [],
        walletCount:
          typeof u.walletCount === 'number'
            ? u.walletCount
            : Array.isArray(u.wallets)
              ? u.wallets.length
              : 0,
      }))
    : [];
}

export async function getUserDetail(id: string): Promise<AdminUser | null> {
  const direct = await adminFetch<AdminUser | null>(
    '/users/' + encodeURIComponent(id),
    null
  );
  if (direct && typeof direct === 'object' && typeof direct.id === 'string' && direct.id.length > 0) {
    return {
      ...direct,
      fullName: direct.fullName || direct.email || direct.phoneNumber || direct.id,
      email: direct.email || '',
      phoneNumber: direct.phoneNumber || '',
      balanceUSDC: asNumber(direct.balanceUSDC, 0),
      totalSpendNGN: asNumber(direct.totalSpendNGN, 0),
      spendCount: asNumber(direct.spendCount, 0),
      wallets: Array.isArray(direct.wallets) ? direct.wallets : [],
      virtualAccounts: Array.isArray(direct.virtualAccounts) ? direct.virtualAccounts : [],
    };
  }
  if (DEMO_MODE) {
    return fallbackUsers.find((u) => u.id === id) ?? null;
  }
  return null;
}

export async function updateUserStatus(
  userId: string,
  status: 'ACTIVE' | 'FROZEN' | 'SUSPENDED',
  reason?: string
): Promise<{ userId: string; status: string }> {
  return adminMutate('/users/' + encodeURIComponent(userId) + '/status', 'POST', {
    status,
    ...(reason ? { reason } : {}),
  });
}

export async function submitKycDecision(
  userId: string,
  decision: 'VERIFIED' | 'REJECTED',
  tier?: 'UNVERIFIED' | 'TIER_1' | 'TIER_2',
  reason?: string
): Promise<{ userId: string; kycStatus: string; kycTier: string }> {
  return adminMutate('/kyc/' + encodeURIComponent(userId) + '/decision', 'POST', {
    decision,
    tier,
    reason,
  });
}

export async function setRateOverride(newRateNGN: number): Promise<{ rateState: Record<string, unknown> }> {
  return adminMutate('/rate-override', 'POST', { newRateNGN });
}

export async function clearRateOverride(): Promise<{ rateState: Record<string, unknown> }> {
  return adminMutate('/rate-override', 'DELETE');
}

export async function updateRateSpread(
  spreadPercentage: number
): Promise<{ spreadMarginPct: number; rateState: Record<string, unknown> }> {
  return adminMutate('/rates/spread', 'POST', { spreadPercentage });
}

export async function setRateEnginePaused(
  paused: boolean
): Promise<{ paused?: boolean; isPaused?: boolean; rateState?: Record<string, unknown> }> {
  return adminMutate('/rates/pause', 'POST', { paused });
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

const DEMO_GLOBAL_PROVIDERS: AdminGlobalProvidersState = {
  activeByCurrency: { USD: 'bridge', GBP: 'clear_junction', EUR: 'clear_junction' },
  providers: [
    { id: 'bridge', name: 'Bridge (Stripe)', supportedCurrencies: ['USD', 'EUR'], configured: false, activeFor: ['USD'] },
    { id: 'bvnk', name: 'BVNK', supportedCurrencies: ['USD', 'GBP', 'EUR'], configured: false, activeFor: [] },
    { id: 'clear_junction', name: 'Clear Junction', supportedCurrencies: ['GBP', 'EUR', 'USD'], configured: false, activeFor: ['GBP', 'EUR'] },
  ],
};

const EMPTY_GLOBAL_PROVIDERS: AdminGlobalProvidersState = {
  activeByCurrency: { USD: 'bridge', GBP: 'clear_junction', EUR: 'clear_junction' },
  providers: [],
};

export async function loadGlobalProviders(): Promise<AdminGlobalProvidersState> {
  return adminFetch<AdminGlobalProvidersState>(
    '/global-providers',
    DEMO_MODE ? DEMO_GLOBAL_PROVIDERS : EMPTY_GLOBAL_PROVIDERS
  );
}

export async function setActiveGlobalProvider(
  currency: 'USD' | 'GBP' | 'EUR',
  providerId: 'bridge' | 'bvnk' | 'clear_junction'
): Promise<AdminGlobalProvidersState> {
  return adminMutate<AdminGlobalProvidersState>('/set-global-provider', 'POST', {
    currency,
    providerId,
  });
}

export async function updateComplianceLimits(
  tier2DailyLimitNGN: number,
  tier1DailyLimitNGN?: number
): Promise<{ tier1DailyLimitNGN: number; tier2DailyLimitNGN: number }> {
  return adminMutate('/settings/compliance', 'POST', {
    tier2DailyLimitNGN,
    maxDailySpendLimitNGN: tier2DailyLimitNGN,
    ...(tier1DailyLimitNGN !== undefined ? { tier1DailyLimitNGN } : {}),
  });
}

export async function updateFailoverConfig(
  autoFailoverEnabled: boolean,
  failoverOrder?: string[]
): Promise<{ autoFailoverEnabled: boolean; failoverOrder: string[] }> {
  return adminMutate('/settings/failover', 'POST', {
    autoFailoverEnabled,
    ...(failoverOrder ? { failoverOrder } : {}),
  });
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
    await adminMutate('/users/' + encodeURIComponent(userId) + '/role', 'POST', { role });
    return true;
  } catch {
    return false;
  }
}

export async function loadTransactions(): Promise<AdminSpendTransaction[]> {
  const rows = await adminFetch<AdminSpendTransaction[]>(
    '/transactions',
    DEMO_MODE ? fallbackTransactions : []
  );
  return Array.isArray(rows)
    ? rows.map((tx) =>
        normalizeTransactionItem(tx as Partial<AdminSpendTransaction> & Record<string, unknown>)
      )
    : [];
}

export async function flagTransaction(
  id: string,
  flagged: boolean,
  reason?: string
): Promise<{ id: string; flagged: boolean; flagReason?: string | null; flaggedAt?: string | null }> {
  const res = await adminMutate<Record<string, unknown>>(
    '/transactions/' + encodeURIComponent(id) + '/flag',
    'POST',
    {
      flagged,
      ...(reason !== undefined && reason.trim() !== '' ? { reason: reason.trim() } : {}),
    }
  );
  return {
    id: asString(res?.id, id),
    flagged: Boolean(res?.flagged ?? res?.flaggedSuspicious ?? flagged),
    flagReason: typeof res?.flagReason === 'string' ? res.flagReason : null,
    flaggedAt: typeof res?.flaggedAt === 'string' ? res.flaggedAt : null,
  };
}

export async function getTransactionDetail(id: string): Promise<AdminSpendTransaction | null> {
  const txs = await loadTransactions();
  return txs.find((t) => t.id === id || t.reference === id) ?? null;
}

export async function loadDeposits(): Promise<AdminDeposit[]> {
  const rows = await adminFetch<AdminDeposit[]>('/deposits', DEMO_MODE ? fallbackDeposits : []);
  return Array.isArray(rows)
    ? rows.map((dep) => normalizeDepositItem(dep as Partial<AdminDeposit> & Record<string, unknown>))
    : [];
}

export async function requeueSweep(signature: string): Promise<{ signature: string; status: string }> {
  return adminMutate('/sweeps/' + encodeURIComponent(signature) + '/requeue', 'POST');
}

export async function recheckSweep(signature: string): Promise<{ signature: string; status: string }> {
  return adminMutate('/sweeps/' + encodeURIComponent(signature) + '/recheck', 'POST');
}

export async function loadKycQueue(): Promise<AdminKycQueueItem[]> {
  const rows = await adminFetch<Array<AdminKycQueueItem & Record<string, unknown>>>(
    '/kyc',
    DEMO_MODE ? (fallbackKycQueue as Array<AdminKycQueueItem & Record<string, unknown>>) : []
  );
  return Array.isArray(rows)
    ? rows.map((item) => {
        const hasBvn = typeof item.hasBvn === 'boolean' ? item.hasBvn : undefined;
        const hasNin = typeof item.hasNin === 'boolean' ? item.hasNin : undefined;
        const bvnDisplay =
          typeof item.bvn === 'string' && item.bvn.trim().length > 0
            ? item.bvn
            : hasBvn === true
              ? 'On file (hashed)'
              : hasBvn === false
                ? 'Not submitted'
                : '—';
        const ninDisplay =
          typeof item.nin === 'string' && item.nin.trim().length > 0
            ? item.nin
            : hasNin === true
              ? 'On file (hashed)'
              : hasNin === false
                ? 'Not submitted'
                : '—';
        return {
          ...item,
          userName: item.userName || item.userEmail || item.userId || 'Applicant',
          userEmail: item.userEmail || '',
          bvn: bvnDisplay,
          nin: ninDisplay,
          requestedTier:
            item.requestedTier === 'TIER_2' || item.requestedTier === 'TIER_1' || item.requestedTier === 'UNVERIFIED'
              ? item.requestedTier
              : 'TIER_1',
          livenessConfidenceScore:
            typeof item.livenessConfidenceScore === 'number' && Number.isFinite(item.livenessConfidenceScore)
              ? item.livenessConfidenceScore
              : null,
          documentType:
            item.documentType ||
            item.kycMethod ||
            (hasBvn && hasNin
              ? 'BVN & NIN Verification'
              : hasBvn
                ? 'BVN Verification'
                : hasNin
                  ? 'NIN Verification'
                  : 'Identity Verification'),
          rejectionReason:
            typeof item.rejectionReason === 'string'
              ? item.rejectionReason
              : typeof item.kycRejectionReason === 'string'
                ? item.kycRejectionReason
                : null,
        };
      })
    : [];
}

export async function loadPayoutRails(): Promise<AdminPayoutRail[]> {
  const rows = await adminFetch<AdminPayoutRail[]>('/rails', DEMO_MODE ? fallbackPayoutRails : []);
  return Array.isArray(rows)
    ? rows
        .map((r) => normalizePayoutRailItem(r as Partial<AdminPayoutRail> & Record<string, unknown>))
        .filter((r) => r.id && r.id !== 'PAYSTACK')
    : [];
}

export async function loadRateEngineState(): Promise<AdminRateState> {
  const fallback = DEMO_MODE ? fallbackRateState : emptyRateState();
  const raw = await adminFetch<AdminRateState & Record<string, unknown>>('/rates', fallback);
  return normalizeRateState(raw, fallback);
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
      ? rawTokens.map((t: Record<string, unknown>) => ({
          symbol: String(t.symbol || 'USDC').toUpperCase(),
          name: String(t.name || t.symbol || 'USDC'),
          contractAddress: String(t.contractAddress || ''),
          decimals: typeof t.decimals === 'number' ? t.decimals : 6,
          logoUrl: typeof t.logoUrl === 'string' ? t.logoUrl : undefined,
          enabled: Boolean(t.enabled),
          depositsEnabled: t.depositsEnabled !== false,
          withdrawalsEnabled: t.withdrawalsEnabled !== false,
          isDefault: Boolean(t.isDefault),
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
            isDefault: true,
          },
        ];

  return {
    id: String(raw.id || ''),
    name: String(raw.name || raw.id || 'Unknown Chain'),
    shortName: typeof raw.shortName === 'string' && raw.shortName.length > 0 ? raw.shortName : undefined,
    type,
    evmChainId:
      typeof raw.evmChainId === 'number'
        ? raw.evmChainId
        : raw.evmChainId == null
          ? null
          : Number(raw.evmChainId) || null,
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
    treasuryAddress:
      typeof raw.treasuryAddress === 'string' && raw.treasuryAddress.length > 0
        ? raw.treasuryAddress
        : undefined,
    confirmationThreshold:
      typeof raw.confirmationThreshold === 'number'
        ? raw.confirmationThreshold
        : Number(raw.confirmationThreshold) || 12,
    minDeposit: asNullableNumber(raw.minDeposit),
    explorerTxUrlTemplate: typeof raw.explorerTxUrlTemplate === 'string' ? raw.explorerTxUrlTemplate : undefined,
    explorerName: typeof raw.explorerName === 'string' ? raw.explorerName : undefined,
    color: typeof raw.color === 'string' ? raw.color : undefined,
    logoUrl: typeof raw.logoUrl === 'string' ? raw.logoUrl : undefined,
    isDefault: typeof raw.isDefault === 'boolean' ? raw.isDefault : undefined,
  };
}

function normalizeChainsPayload(raw: unknown, fallback: AdminChainItem[]): AdminChainsResponse {
  let list: AdminChainItem[] = [];
  let mode: ChainMode | undefined;
  let activeCount: number | undefined;

  if (Array.isArray(raw)) {
    list = raw.map((item) => normalizeChainItem(item as Partial<AdminChainItem> & Record<string, unknown>));
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.chains)) {
      list = obj.chains.map((item) =>
        normalizeChainItem(item as Partial<AdminChainItem> & Record<string, unknown>)
      );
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
    activeCount: computedActive,
  };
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
    activeCount: normalized.activeCount,
  };
}

export async function updateChainConfig(
  chainId: string,
  payload: UpdateChainPayload
): Promise<{ chain?: AdminChainItem; chains: AdminChainItem[]; mode: ChainMode; activeCount: number }> {
  const data = await adminMutate<{ chain?: Record<string, unknown>; chains?: unknown[]; mode?: ChainMode; activeCount?: number }>(
    '/chains/' + encodeURIComponent(chainId),
    'PATCH',
    payload
  );
  const normalized = normalizeChainsPayload(data, []);
  return {
    chain: data?.chain ? normalizeChainItem(data.chain) : normalized.chains.find((c) => c.id === chainId),
    chains: normalized.chains,
    mode: normalized.mode,
    activeCount: normalized.activeCount,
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
    activeCount: normalized.activeCount,
  };
}

export async function deleteCustomChain(chainId: string): Promise<AdminChainsResponse> {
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
  cryptoWithdrawal: { flatUSDC: 0.01, percent: 0, minUSDC: 0, maxUSDC: null, chainOverrides: {} },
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
    createdAt: '2026-09-12T02:05:12Z',
  },
];

export async function loadOperatorAlerts(): Promise<OperatorAlert[]> {
  return adminFetch<OperatorAlert[]>('/operator-alerts', DEMO_MODE ? fallbackOperatorAlerts : []);
}

export async function loadNotifications(): Promise<AdminNotification[]> {
  return adminFetch<AdminNotification[]>('/broadcasts', DEMO_MODE ? fallbackNotifications : []);
}

const EMPTY_SETTINGS: AdminSettings = {
  maintenanceMode: false,
  autoFailoverEnabled: true,
  failoverOrder: [],
  tier1DailyLimitNGN: 50000,
  maxDailySpendLimitNGN: 5000000,
  rateSpreadToleranceBps: 0,
  treasuryAddresses: { solana: '', monad: '', stellar: '' },
  health: {
    fastifyApi: 'DOWN',
    postgresPrisma: 'DOWN',
    redisBullmq: 'DOWN',
    monadMetropolisRpc: 'DOWN',
    solanaRpc: 'DOWN',
  },
  auditLogs: [],
};

export async function loadSystemSettings(): Promise<AdminSettings> {
  const fallback = DEMO_MODE ? fallbackSettings : EMPTY_SETTINGS;
  const raw = await adminFetch<Partial<AdminSettings>>('/settings', fallback);
  return {
    maintenanceMode: Boolean(raw?.maintenanceMode ?? fallback.maintenanceMode),
    autoFailoverEnabled:
      typeof raw?.autoFailoverEnabled === 'boolean'
        ? raw.autoFailoverEnabled
        : fallback.autoFailoverEnabled,
    failoverOrder: Array.isArray(raw?.failoverOrder)
      ? raw.failoverOrder
      : fallback.failoverOrder,
    tier1DailyLimitNGN: asNumber(raw?.tier1DailyLimitNGN, fallback.tier1DailyLimitNGN ?? 50000),
    maxDailySpendLimitNGN: asNumber(raw?.maxDailySpendLimitNGN, fallback.maxDailySpendLimitNGN),
    rateSpreadToleranceBps: asNumber(raw?.rateSpreadToleranceBps, fallback.rateSpreadToleranceBps),
    treasuryAddresses: {
      solana: raw?.treasuryAddresses?.solana ?? fallback.treasuryAddresses?.solana ?? '',
      monad: raw?.treasuryAddresses?.monad ?? fallback.treasuryAddresses?.monad ?? '',
      stellar: raw?.treasuryAddresses?.stellar ?? fallback.treasuryAddresses?.stellar ?? '',
    },
    health: {
      fastifyApi: raw?.health?.fastifyApi ?? fallback.health.fastifyApi,
      postgresPrisma: raw?.health?.postgresPrisma ?? fallback.health.postgresPrisma,
      redisBullmq: raw?.health?.redisBullmq ?? fallback.health.redisBullmq,
      monadMetropolisRpc: raw?.health?.monadMetropolisRpc ?? fallback.health.monadMetropolisRpc,
      solanaRpc: raw?.health?.solanaRpc ?? fallback.health.solanaRpc,
    },
    auditLogs: Array.isArray(raw?.auditLogs) ? raw.auditLogs : fallback.auditLogs,
  };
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
    updatedAt: null,
  };
  return adminFetch<AdminMaintenanceConfig>('/config/maintenance', fallback);
}

export async function updateMaintenanceConfig(config: {
  enabled: boolean;
  message?: string;
  estimatedMinutes?: number | null;
}): Promise<AdminMaintenanceConfig> {
  return adminMutate<AdminMaintenanceConfig>('/config/maintenance', 'POST', config);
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
        updatedAt: '2026-09-12T01:15:00Z',
      }
    : {
        provider: null,
        selected: null,
        source: 'none',
        configured: { DOJAH: false, SUMSUB: false },
        updatedAt: null,
      };
  return adminFetch<AdminIdentityProviderConfig>('/config/identity-provider', fallback);
}

export async function updateIdentityProviderConfig(
  provider: 'DOJAH' | 'SUMSUB'
): Promise<AdminIdentityProviderConfig> {
  return adminMutate<AdminIdentityProviderConfig>('/config/identity-provider', 'POST', { provider });
}

export type AdminSweepConfig = {
  mode: 'AUTO' | 'SPONSORED';
  gasPaymentMode?: 'PRIVY_SPONSOR' | 'TREASURY_FEE_PAYER' | string;
  /** Backend-resolved effective gas mode (DB value wins, validated union). */
  effectiveMode?: 'PRIVY_SPONSOR' | 'TREASURY_FEE_PAYER' | string;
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
    spentNativePerChain24h: Record<string, number>;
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
  status?: 'HEALTHY' | 'WARNING' | 'CRITICAL' | string;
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
  unbackedExposureUSDC?: number;
  unbackedByStatus?: Record<string, number>;
  latestSnapshotUnbackedUSDC?: number;
  alertThresholdUSDC?: number;
};

export async function loadSweepConfig(): Promise<AdminSweepConfig> {
  const fallback: AdminSweepConfig = {
    mode: 'AUTO',
    gasPaymentMode: 'TREASURY_FEE_PAYER',
    effectiveMode: 'TREASURY_FEE_PAYER',
    updatedAt: null,
  };
  return adminFetch<AdminSweepConfig>('/config/sweep', fallback);
}

export async function updateSweepConfig(
  mode: 'AUTO' | 'SPONSORED',
  gasPaymentMode?: 'PRIVY_SPONSOR' | 'TREASURY_FEE_PAYER'
): Promise<AdminSweepConfig> {
  return adminMutate<AdminSweepConfig>(
    '/config/sweep',
    'POST',
    gasPaymentMode ? { mode, gasPaymentMode } : { mode }
  );
}

const emptyDripLedger: DripLedger = {
  drips: [],
  totals: {
    last24h: { count: 0, confirmed: 0, failed: 0, pending: 0 },
    spentNativePerChain24h: { solana: 0, monad: 0, stellar: 0 },
  },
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
      cause: null,
    },
  ],
  totals: {
    last24h: { count: 14, confirmed: 12, failed: 1, pending: 1 },
    spentNativePerChain24h: { solana: 0.0175, monad: 0.135 },
  },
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
      lowRunway: false,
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
      lowRunway: true,
    },
  ],
};

const fallbackSweepHealth: SweepHealth = {
  status: 'HEALTHY',
  summary: {
    pendingUSDC: 320.0,
    processingUSDC: 150.0,
    sweptUSDC: 29471.0,
    failedUSDC: 500.0,
    blockedUSDC: 0.0,
    floatExposureUSDC: 970.0,
    unsupportedUSDC: 0.0,
    totalDeposits: 42,
    exhaustedCount: 1,
  },
  accessibility: [],
  staleProcessing: [],
  exhausted: [],
  unbackedExposureUSDC: 970.0,
  unbackedByStatus: { PENDING: 320.0, PROCESSING: 150.0, FAILED: 500.0 },
  latestSnapshotUnbackedUSDC: 970.0,
  alertThresholdUSDC: 5000.0,
};

function normalizeSweepHealth(raw: Record<string, unknown> | null | undefined): SweepHealth | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = (raw.summary as Record<string, unknown>) || {};
  const pendingUSDC = asNumber(s.pendingUSDC, 0);
  const processingUSDC = asNumber(s.processingUSDC, 0);
  const sweptUSDC = asNumber(s.sweptUSDC, 0);
  const failedUSDC = asNumber(s.failedUSDC, 0);
  const blockedUSDC = asNumber(s.blockedUSDC, 0);
  const floatExposureUSDC = asNumber(s.floatExposureUSDC, 0);
  const unsupportedUSDC = asNumber(s.unsupportedUSDC, 0);
  const exhausted = Array.isArray(raw.exhausted) ? (raw.exhausted as SweepHealth['exhausted']) : [];
  const totalDeposits = asNumber(s.totalDeposits, 0);
  const exhaustedCount = asNumber(s.exhaustedCount, exhausted.length);

  // Derive unbackedExposureUSDC cleanly when backend provides it or compute from unswept buckets
  const computedUnbacked = pendingUSDC + failedUSDC + blockedUSDC;
  const unbackedExposureUSDC =
    raw.unbackedExposureUSDC !== undefined
      ? asNumber(raw.unbackedExposureUSDC, computedUnbacked)
      : raw.latestSnapshotUnbackedUSDC !== undefined
        ? asNumber(raw.latestSnapshotUnbackedUSDC, computedUnbacked)
        : computedUnbacked;

  const alertThresholdUSDC =
    raw.alertThresholdUSDC !== undefined ? asNumber(raw.alertThresholdUSDC, 5000) : 5000;

  return {
    status: typeof raw.status === 'string' ? raw.status : undefined,
    summary: {
      pendingUSDC,
      processingUSDC,
      sweptUSDC,
      failedUSDC,
      blockedUSDC,
      floatExposureUSDC,
      unsupportedUSDC,
      totalDeposits,
      exhaustedCount,
    },
    accessibility: Array.isArray(raw.accessibility)
      ? (raw.accessibility as SweepHealth['accessibility'])
      : [],
    staleProcessing: Array.isArray(raw.staleProcessing)
      ? (raw.staleProcessing as SweepHealth['staleProcessing'])
      : [],
    exhausted,
    unbackedExposureUSDC,
    unbackedByStatus:
      raw.unbackedByStatus && typeof raw.unbackedByStatus === 'object'
        ? (raw.unbackedByStatus as Record<string, number>)
        : undefined,
    latestSnapshotUnbackedUSDC:
      raw.latestSnapshotUnbackedUSDC !== undefined
        ? asNumber(raw.latestSnapshotUnbackedUSDC, unbackedExposureUSDC)
        : unbackedExposureUSDC,
    alertThresholdUSDC,
  };
}

export async function loadDrips(chain?: string, limit = 200): Promise<DripLedger> {
  const params = new URLSearchParams();
  params.set('limit', String(Math.min(Math.max(limit, 1), 200)));
  if (chain) params.set('chain', chain);
  const ledger = await adminFetch<DripLedger>(
    '/drips?' + params.toString(),
    DEMO_MODE ? fallbackDripLedger : emptyDripLedger
  );
  const drips = Array.isArray(ledger?.drips) ? ledger.drips : [];
  const filtered = (chain ? drips.filter((d) => d.chain.toLowerCase() === chain.toLowerCase()) : drips).slice(0, limit);
  return { drips: filtered, totals: ledger?.totals || emptyDripLedger.totals };
}

export async function loadTreasury(): Promise<TreasurySnapshot> {
  return adminFetch<TreasurySnapshot>('/treasury', DEMO_MODE ? fallbackTreasury : { chains: [] });
}

export async function loadSweepHealth(): Promise<SweepHealth | null> {
  try {
    const response = await fetch('/api/admin/sweeps/health', {
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) return DEMO_MODE ? fallbackSweepHealth : null;
    const payload = await response.json();
    if (payload?.demoFallback) return DEMO_MODE ? fallbackSweepHealth : null;
    const raw = payload?.data ?? (payload?.success === false ? null : payload);
    return normalizeSweepHealth(raw);
  } catch (error) {
    console.warn('[AdminData] Live sweep health fetch failed:', error instanceof Error ? error.message : error);
    return DEMO_MODE ? fallbackSweepHealth : null;
  }
}

/**
 * Calls authenticated `/api/admin/sweeps/health` (replaces legacy 404 `/api/health/sweep`)
 * and returns normalized unbacked exposure, threshold cap, and status counts.
 */
export async function loadPublicSweepHealth(): Promise<SweepHealth | null> {
  if (DEMO_MODE) {
    return fallbackSweepHealth;
  }
  return loadSweepHealth();
}

export async function loadReconciliation(params?: {
  from?: string;
  to?: string;
}): Promise<AdminReconciliationSummary | null> {
  const qs = new URLSearchParams();
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  const query = qs.toString();
  const raw = await adminFetch<Record<string, unknown> | null>(
    `/reconciliation${query ? `?${query}` : ''}`,
    null
  );
  if (!raw || typeof raw !== 'object') return null;

  const depositsObj = (raw.deposits as Record<string, unknown>) || {};
  const payoutsObj = (raw.payouts as Record<string, unknown>) || {};
  const totalsObj =
    (raw.summary as Record<string, unknown>) ||
    (raw.totals as Record<string, unknown>) ||
    {};

  const rawByChain =
    (Array.isArray(raw.byChain) && raw.byChain) ||
    (Array.isArray(raw.depositsByChain) && raw.depositsByChain) ||
    (Array.isArray(depositsObj.byChain) && depositsObj.byChain) ||
    [];

  const byChain: AdminReconciliationChainRow[] = rawByChain.map((row: Record<string, unknown>) => ({
    chain: asString(row.chainLabel ?? row.chain, 'Unknown'),
    depositCount: asNumber(row.depositCount ?? row.count, 0),
    depositedUSDC: asNumber(row.depositedUSDC ?? row.totalUSDC ?? row.amountUSDC, 0),
    sweptUSDC: asNumber(row.sweptUSDC ?? row.confirmedUSDC, 0),
    unsweptUSDC: asNumber(row.unsweptUSDC ?? row.pendingUSDC, 0),
  }));

  const rawByProvider =
    (Array.isArray(raw.byProvider) && raw.byProvider) ||
    (Array.isArray(raw.payoutsByRail) && raw.payoutsByRail) ||
    (Array.isArray(raw.payoutsByProvider) && raw.payoutsByProvider) ||
    (Array.isArray(payoutsObj.byProvider) && payoutsObj.byProvider) ||
    [];

  const byProvider: AdminReconciliationPayoutRow[] = rawByProvider.map(
    (row: Record<string, unknown>) => ({
      provider: asString(row.provider ?? row.payoutProvider, 'UNKNOWN'),
      currency: asString(row.currency, 'NGN'),
      count: asNumber(row.count, 0),
      amountUSDC: asNumber(row.amountUSDC ?? row.totalUSDC, 0),
      amountFiat: asNumber(row.amountFiat ?? row.totalFiat ?? row.amountNGN ?? row.totalNGN, 0),
      feeFiat: asNumber(row.feeFiat ?? row.totalFee ?? row.feeNGN, 0),
    })
  );

  const sumChainDeposits = byChain.reduce((acc, c) => acc + c.depositedUSDC, 0);
  const sumChainSwept = byChain.reduce((acc, c) => acc + c.sweptUSDC, 0);
  const sumChainUnswept = byChain.reduce((acc, c) => acc + c.unsweptUSDC, 0);
  const sumGlobalPayoutsUSDC = byProvider
    .filter((p) => (p.currency || 'NGN').toUpperCase() !== 'NGN')
    .reduce((acc, p) => acc + p.amountUSDC, 0);
  const sumNgnPayoutsUSDC = byProvider
    .filter((p) => (p.currency || 'NGN').toUpperCase() === 'NGN')
    .reduce((acc, p) => acc + p.amountUSDC, 0);

  const totalCryptoDepositsUSDC = asNumber(
    raw.totalCryptoDepositsUSDC ??
      raw.totalDepositsUSDC ??
      totalsObj.totalConfirmedDepositsUSDC ??
      totalsObj.cryptoDepositsUSDC ??
      depositsObj.totalUSDC,
    sumChainDeposits
  );
  const totalCryptoSweptUSDC = asNumber(
    raw.totalCryptoSweptUSDC ??
      raw.totalSweptUSDC ??
      totalsObj.totalSweptUSDC ??
      totalsObj.sweptUSDC ??
      depositsObj.sweptUSDC,
    sumChainSwept
  );
  const totalCryptoWithdrawalsUSDC = asNumber(
    raw.totalCryptoWithdrawalsUSDC ??
      raw.totalWithdrawalsUSDC ??
      totalsObj.withdrawalsUSDC,
    0
  );
  const totalNgnPayoutsUSDC = asNumber(
    raw.totalNgnPayoutsUSDC ??
      totalsObj.ngnPayoutsUSDC ??
      payoutsObj.ngnUSDC,
    sumNgnPayoutsUSDC
  );
  const totalNgnPayoutsNGN = asNumber(
    raw.totalNgnPayoutsNGN ??
      totalsObj.totalPayoutsNGN ??
      totalsObj.ngnPayoutsNGN ??
      payoutsObj.totalNGN ??
      payoutsObj.ngnTotal,
    0
  );
  const totalGlobalPayoutsUSDC = asNumber(
    raw.totalGlobalPayoutsUSDC ?? totalsObj.globalPayoutsUSDC ?? payoutsObj.globalUSDC,
    sumGlobalPayoutsUSDC
  );
  const totalPayoutsDisbursedUSDC = asNumber(
    raw.totalPayoutsDisbursedUSDC ??
      raw.totalDisbursedUSDC ??
      totalsObj.totalPayoutsUSDC,
    totalNgnPayoutsUSDC + totalGlobalPayoutsUSDC
  );
  const totalUserLiabilitiesUSDC = asNumber(
    raw.totalUserLiabilitiesUSDC ??
      raw.totalLiabilityUSDC ??
      totalsObj.totalUserLiabilityUSDC ??
      totalsObj.userLiabilitiesUSDC,
    0
  );
  const netDeltaUSDC = asNumber(
    raw.netDeltaUSDC ??
      raw.deltaUSDC ??
      totalsObj.netFlowDeltaUSDC ??
      totalsObj.netDeltaUSDC,
    totalCryptoDepositsUSDC - totalPayoutsDisbursedUSDC - totalCryptoWithdrawalsUSDC - totalUserLiabilitiesUSDC
  );
  const unbackedExposureUSDC = asNumber(
    raw.unbackedExposureUSDC ?? totalsObj.unbackedExposureUSDC,
    sumChainUnswept
  );

  return {
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : null,
    window:
      raw.window && typeof raw.window === 'object'
        ? (raw.window as { from?: string | null; to?: string | null })
        : undefined,
    totalCryptoDepositsUSDC,
    totalCryptoSweptUSDC,
    totalCryptoWithdrawalsUSDC,
    totalNgnPayoutsUSDC,
    totalNgnPayoutsNGN,
    totalGlobalPayoutsUSDC,
    totalPayoutsDisbursedUSDC,
    totalUserLiabilitiesUSDC,
    netDeltaUSDC,
    unbackedExposureUSDC,
    byChain,
    byProvider,
    status: typeof raw.status === 'string' ? raw.status : undefined,
  };
}

export async function loadListenerHealth(): Promise<AdminListenerHealthResponse> {
  const empty: AdminListenerHealthResponse = {
    workers: [],
    chains: {},
    healthyCount: 0,
    staleCount: 0,
    errorCount: 0,
    checkedAt: null,
  };
  const raw = await adminFetch<Record<string, unknown> | null>('/listeners/health', null);
  if (!raw || typeof raw !== 'object') return empty;

  const rawWorkers = Array.isArray(raw.workers)
    ? raw.workers
    : Array.isArray(raw.heartbeats)
      ? raw.heartbeats
      : Array.isArray(raw.listeners)
        ? raw.listeners
        : [];

  const workers: AdminListenerHeartbeat[] = rawWorkers.map((w: Record<string, unknown>) => {
    const derivedStatus =
      typeof w.status === 'string' && w.status.length > 0
        ? w.status.toUpperCase()
        : typeof w.healthy === 'boolean'
          ? w.healthy
            ? 'HEALTHY'
            : 'STALE'
          : 'UNKNOWN';
    const roleLabel = asString(w.role, '');
    const hostLabel = asString(w.hostname, '');
    const workerName = asString(
      w.workerName ?? w.name ?? (roleLabel && hostLabel ? `${roleLabel} (${hostLabel})` : roleLabel || w.id),
      'worker'
    );
    const inferredChain =
      typeof w.chain === 'string'
        ? w.chain
        : typeof w.chainId === 'string'
          ? w.chainId
          : roleLabel || null;
    return {
      workerName,
      chain: inferredChain,
      status: derivedStatus,
      lastHeartbeatAt:
        typeof w.lastHeartbeatAt === 'string'
          ? w.lastHeartbeatAt
          : typeof w.lastSeen === 'string'
            ? w.lastSeen
            : typeof w.lastSeenAt === 'string'
              ? w.lastSeenAt
              : typeof w.updatedAt === 'string'
                ? w.updatedAt
                : null,
      ageSeconds: asNullableNumber(w.ageSeconds ?? w.staleSeconds),
      lastBlock:
        typeof w.lastBlock === 'number' || typeof w.lastBlock === 'string'
          ? w.lastBlock
          : null,
      errorCount: asNumber(w.errorCount, 0),
      lastError: typeof w.lastError === 'string' ? w.lastError : null,
      metadata:
        w.metadata && typeof w.metadata === 'object'
          ? (w.metadata as Record<string, unknown>)
          : null,
    };
  });

  const chainsMap: Record<string, AdminListenerHeartbeat> = {};
  if (raw.chains && typeof raw.chains === 'object' && !Array.isArray(raw.chains)) {
    for (const [key, val] of Object.entries(raw.chains as Record<string, Record<string, unknown>>)) {
      if (val && typeof val === 'object') {
        chainsMap[key.toLowerCase()] = {
          workerName: asString(val.workerName ?? val.name, key),
          chain: key,
          status: asString(val.status ?? val.rpcStatus, 'UNKNOWN').toUpperCase(),
          lastHeartbeatAt:
            typeof val.lastHeartbeatAt === 'string'
              ? val.lastHeartbeatAt
              : typeof val.lastSeen === 'string'
                ? val.lastSeen
                : typeof val.lastSeenAt === 'string'
                  ? val.lastSeenAt
                  : typeof raw.checkedAt === 'string'
                    ? raw.checkedAt
                    : null,
          ageSeconds: asNullableNumber(val.ageSeconds),
          lastBlock:
            typeof val.lastBlock === 'number' || typeof val.lastBlock === 'string'
              ? val.lastBlock
              : null,
          errorCount: asNumber(val.errorCount, 0),
          lastError: typeof val.lastError === 'string' ? val.lastError : null,
        };
      }
    }
  } else if (Array.isArray(raw.chains)) {
    for (const item of raw.chains as Array<Record<string, unknown>>) {
      const cid = asString(item.chainId ?? item.chain ?? item.id, '').toLowerCase();
      if (cid) {
        const rpcStatus = asString(item.status ?? item.rpcStatus, 'UNKNOWN').toUpperCase();
        chainsMap[cid] = {
          workerName: asString(item.workerName ?? item.name, cid),
          chain: cid,
          status: rpcStatus,
          lastHeartbeatAt:
            typeof item.lastHeartbeatAt === 'string'
              ? item.lastHeartbeatAt
              : typeof item.lastSeen === 'string'
                ? item.lastSeen
                : typeof item.lastSeenAt === 'string'
                  ? item.lastSeenAt
                  : typeof raw.checkedAt === 'string'
                    ? raw.checkedAt
                    : null,
          ageSeconds: asNullableNumber(item.ageSeconds),
          lastBlock:
            typeof item.lastBlock === 'number' || typeof item.lastBlock === 'string'
              ? item.lastBlock
              : null,
          errorCount: asNumber(item.errorCount, 0),
          lastError: typeof item.lastError === 'string' ? item.lastError : null,
        };
      }
    }
  }

  for (const w of workers) {
    if (w.chain && !chainsMap[w.chain.toLowerCase()]) {
      chainsMap[w.chain.toLowerCase()] = w;
    }
  }

  const allEntries = workers.length > 0 ? workers : Object.values(chainsMap);
  const healthyCount = asNumber(
    raw.healthyCount ?? raw.healthyWorkersCount,
    allEntries.filter((e) => e.status === 'HEALTHY' || e.status === 'ONLINE' || e.status === 'ACTIVE').length
  );
  const staleCount = asNumber(
    raw.staleCount,
    allEntries.filter((e) => e.status === 'STALE' || e.status === 'DEGRADED').length
  );
  const errorCount = asNumber(
    raw.errorCount,
    allEntries.filter((e) => e.status === 'ERROR' || e.status === 'DOWN' || e.status === 'OFFLINE').length
  );

  return {
    workers,
    chains: chainsMap,
    healthyCount,
    staleCount,
    errorCount,
    checkedAt: typeof raw.checkedAt === 'string' ? raw.checkedAt : null,
  };
}

export async function loadCustodySummary(): Promise<AdminCustodySummary | null> {
  const raw = await adminFetch<Record<string, unknown> | null>('/custody/summary', null);
  if (!raw || typeof raw !== 'object') {
    // Graceful fallback to /config for custodyTrack if /custody/summary is not yet available
    const cfg = await adminFetch<Record<string, unknown> | null>('/config', null);
    if (!cfg || typeof cfg !== 'object') return null;
    const track = asString(cfg.custodyTrack, '');
    if (!track) return null;
    return {
      custodyTrack: track,
      totalWallets: 0,
      totalUserBalanceUSDC: 0,
      totalReservedUSDC: 0,
      totalDepositedUSDC: 0,
      totalUnsweptUSDC: 0,
      chains: [],
      treasuryVaults: [],
    };
  }

  const rawChains = Array.isArray(raw.chains)
    ? raw.chains
    : Array.isArray(raw.byChain)
      ? raw.byChain
      : [];

  const chains: AdminCustodyChainSummary[] = rawChains.map((c: Record<string, unknown>) => ({
    chain: asString(c.chainLabel ?? c.chain ?? c.chainId, 'Unknown'),
    walletCount: asNumber(c.totalWallets ?? c.walletCount ?? c.wallets ?? c.count, 0),
    depositedUSDC: asNumber(c.depositedUSDC ?? c.totalDepositedUSDC ?? c.depositsUSDC, 0),
    sweptUSDC: asNumber(c.sweptUSDC ?? c.confirmedUSDC, 0),
    unsweptUSDC: asNumber(c.unsweptUSDC ?? c.pendingUSDC, 0),
    treasuryAddress: typeof c.treasuryAddress === 'string' ? c.treasuryAddress : null,
  }));

  const rawVaults = Array.isArray(raw.treasuryVaults)
    ? raw.treasuryVaults
    : Array.isArray(raw.vaults)
      ? raw.vaults
      : rawChains.filter((c: Record<string, unknown>) => Boolean(c.treasuryAddress));

  const treasuryVaults = rawVaults.map((v: Record<string, unknown>) => ({
    chain: asString(v.chainLabel ?? v.chain, 'Unknown'),
    address: asString(v.address ?? v.treasuryAddress, ''),
    nativeSymbol: typeof v.nativeSymbol === 'string' ? v.nativeSymbol : undefined,
    nativeBalance: asNullableNumber(v.nativeBalance ?? v.treasuryNativeBalance),
    floatToken: typeof v.floatToken === 'string' ? v.floatToken : undefined,
    floatBalance: asNullableNumber(v.floatBalance ?? v.treasuryFloatBalance),
  }));

  const totals = (raw.totals as Record<string, unknown>) || {};

  return {
    custodyTrack: asString(raw.custodyTrack ?? raw.track, 'Track A: Self-Custody'),
    custodyProvider: typeof raw.custodyProvider === 'string' ? raw.custodyProvider : undefined,
    totalWallets: asNumber(
      raw.totalWallets ?? totals.wallets,
      chains.reduce((acc, c) => acc + c.walletCount, 0)
    ),
    totalUserBalanceUSDC: asNumber(
      raw.totalUserBalanceUSDC ?? raw.totalAvailableUSDC ?? totals.availableUSDC,
      0
    ),
    totalReservedUSDC: asNumber(raw.totalReservedUSDC ?? totals.reservedUSDC, 0),
    totalDepositedUSDC: asNumber(
      raw.totalDepositedUSDC ?? totals.depositedUSDC,
      chains.reduce((acc, c) => acc + c.depositedUSDC, 0)
    ),
    totalUnsweptUSDC: asNumber(
      raw.totalUnsweptUSDC ?? totals.unsweptUSDC,
      chains.reduce((acc, c) => acc + c.unsweptUSDC, 0)
    ),
    chains,
    treasuryVaults,
  };
}
