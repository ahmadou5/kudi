/**
 * Kudi Core Domain & Abstraction Types
 */

// ==========================================
// 1. Custody Abstraction Types
// ==========================================

export enum CustodyTrack {
  TRACK_A_SELF_CUSTODY = 'TRACK_A_SELF_CUSTODY', // Privy / KMS self-managed keys (Hackathon Scope)
  TRACK_B_PARTNER = 'TRACK_B_PARTNER'            // Busha / Quidax VASP partner issued (Production)
}

export interface DepositWallet {
  address: string;
  chain: string; // 'solana' | 'monad-testnet' | EVM chain slug
  derivationPath?: string;
  publicKey?: string;
  metadata?: Record<string, unknown>;
}

export interface CustodyProvider {
  track: CustodyTrack;
  name: string;
  generateWallet(userId: string, chain: string): Promise<DepositWallet>;
  getWalletBalance(address: string, chain: string, tokenAddress?: string, tokenDecimals?: number): Promise<string>;
  verifyDepositTransaction(txHash: string, chain: string): Promise<{
    confirmed: boolean;
    amount: string;
    sender: string;
    tokenAddress: string;
    blockNumber?: number;
  }>;
}

// ==========================================
// 2. Payment Provider (Payout Rail) Abstraction Types
// ==========================================

export enum PaymentProviderId {
  MONNIFY = 'monnify',
  SQUAD = 'squad',
  BACHS = 'bachs'
}

export interface BankAccountResolution {
  accountNumber: string;
  bankCode: string;
  accountName: string;
  provider: PaymentProviderId;
}

export interface TransferRequest {
  reference: string;
  amountNGN: number;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  narration?: string;
}

export interface TransferResponse {
  reference: string;
  transferCode?: string;
  status: 'pending' | 'success' | 'failed';
  provider: PaymentProviderId;
  providerReference?: string;
  message?: string;
}

export interface PaymentProvider {
  id: PaymentProviderId;
  name: string;
  resolveAccount(accountNumber: string, bankCode: string): Promise<BankAccountResolution>;
  initiateTransfer(request: TransferRequest): Promise<TransferResponse>;
  checkTransferStatus(reference: string): Promise<TransferResponse>;
  listSupportedBanks(): Promise<Array<{ code: string; name: string }>>;
}

// ==========================================
// 2B. Global Fiat BaaS Provider Types (USD / GBP / EUR)
// ==========================================

export type GlobalFiatCurrency = 'USD' | 'GBP' | 'EUR';

export type WalletAssetCode = 'USDC' | 'NGN' | 'USD' | 'GBP' | 'EUR';

export type MultiCurrencyBalances = Record<WalletAssetCode, number>;

export enum GlobalFiatProviderId {
  BRIDGE = 'bridge',
  BVNK = 'bvnk',
  CLEAR_JUNCTION = 'clear_junction'
}

export interface GlobalVirtualAccountRequest {
  userId: string;
  currency: GlobalFiatCurrency;
  fullName: string;
  email: string;
  country?: string;
}

export interface GlobalVirtualAccountDetails {
  provider: GlobalFiatProviderId;
  currency: GlobalFiatCurrency;
  accountNumber: string;
  accountName: string;
  bankName: string;
  bankCode: string;
  railLabel: string;
  routingNumber?: string;
  iban?: string;
  bic?: string;
  sortCode?: string;
  bankAddress?: string;
  externalAccountId?: string;
  metadata?: Record<string, unknown>;
}

export interface GlobalPayoutRequest {
  reference: string;
  currency: GlobalFiatCurrency;
  amount: number;
  recipientName: string;
  /** USD ACH / Wire */
  routingNumber?: string;
  accountNumber?: string;
  accountType?: 'checking' | 'savings';
  bankName?: string;
  /** GBP Faster Payments */
  sortCode?: string;
  /** EUR SEPA */
  iban?: string;
  bic?: string;
  narration?: string;
}

export interface GlobalPayoutResponse {
  reference: string;
  status: 'pending' | 'success' | 'failed';
  provider: GlobalFiatProviderId;
  providerReference?: string;
  message?: string;
}

export interface GlobalFiatProvider {
  id: GlobalFiatProviderId;
  name: string;
  supportedCurrencies: GlobalFiatCurrency[];
  isConfigured(): boolean;
  provisionVirtualAccount(request: GlobalVirtualAccountRequest): Promise<GlobalVirtualAccountDetails>;
  initiatePayout(request: GlobalPayoutRequest): Promise<GlobalPayoutResponse>;
  checkPayoutStatus(reference: string): Promise<GlobalPayoutResponse>;
}

// ==========================================
// 3. Chain & Network Config Types
// ==========================================

export enum ChainType {
  SOLANA = 'solana',
  EVM = 'evm',
  STELLAR = 'stellar'
}

export interface ChainTokenConfig {
  symbol: string;
  name: string;
  /** ERC-20 contract address, Solana SPL mint address, or Stellar asset issuer (G... address). */
  contractAddress: string;
  decimals: number;
  logoUrl?: string;
  enabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  isDefault?: boolean;
}

export interface EVMChainConfig {
  id: string;
  name: string;
  chainId: number;
  type: ChainType.EVM;
  rpcUrl: string;
  rpcUrlFallback?: string;
  tokenContractAddress: string; // Primary USDC/AUSD contract address
  tokenSymbol: string;
  tokenDecimals: number;
  tokens?: ChainTokenConfig[];
  confirmationThreshold: number;
  enabled: boolean;
}

export interface SolanaChainConfig {
  id: string;
  name: string;
  type: ChainType.SOLANA;
  rpcUrl: string;
  rpcUrlFallback?: string;
  usdcMintAddress: string;
  tokens?: ChainTokenConfig[];
  confirmationThreshold: number;
  enabled: boolean;
}

export interface StellarChainConfig {
  id: string;
  name: string;
  type: ChainType.STELLAR;
  horizonUrl: string;
  horizonUrlFallback?: string;
  network: 'testnet' | 'public';
  usdcIssuer: string;
  tokens?: ChainTokenConfig[];
  confirmationThreshold: number;
  enabled: boolean;
}

export type ChainConfig = EVMChainConfig | SolanaChainConfig | StellarChainConfig;

export interface RuntimeChainConfig {
  id: string;
  name: string;
  shortName: string;
  type: 'SOLANA' | 'EVM' | 'STELLAR';
  evmChainId?: number;
  stellarNetwork?: 'testnet' | 'public';
  gasSponsored?: boolean;
  enabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  rpcUrl: string;
  rpcUrlFallback?: string;
  tokenContractAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  tokens?: ChainTokenConfig[];
  treasuryAddress: string;
  confirmationThreshold: number;
  explorerTxUrlTemplate: string;
  explorerName?: string;
  color?: string;
  logoUrl?: string;
  minDeposit?: string | number;
  speed?: string;
  isDefault?: boolean;
}

export type PublicChainConfig = Omit<
  RuntimeChainConfig,
  'rpcUrl' | 'rpcUrlFallback' | 'treasuryAddress'
>;

// ==========================================
// 4. Ledger & Transaction Types
// ==========================================

export enum LedgerEntryType {
  DEPOSIT_CREDIT = 'DEPOSIT_CREDIT',
  SPEND_DEBIT = 'SPEND_DEBIT',
  SPEND_REVERSAL = 'SPEND_REVERSAL',
  FEE_DEBIT = 'FEE_DEBIT',
  CRYPTO_SEND_DEBIT = 'CRYPTO_SEND_DEBIT',
  CRYPTO_SEND_REVERSAL = 'CRYPTO_SEND_REVERSAL'
}

// ==========================================
// 4b. Crypto Withdrawal Types
// ==========================================

export enum WithdrawalStatus {
  PENDING   = 'PENDING',    // Queued, not yet broadcast
  BROADCAST = 'BROADCAST',  // Tx hash obtained, awaiting confirmation
  CONFIRMED = 'CONFIRMED',  // Finalized on-chain
  FAILED    = 'FAILED',     // Error — balance rolled back
  CANCELLED = 'CANCELLED'   // Rejected pre-broadcast
}

export interface CryptoWithdrawal {
  id: string;
  reference: string;
  userId: string;
  amountUSDC: number;
  feeUSDC?: number;
  toAddress: string;
  chain: string;
  txHash?: string;
  blockNumber?: number;
  status: WithdrawalStatus;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerEntry {
  id: string;
  userId: string;
  type: LedgerEntryType;
  amountUSDC: string; // Stored in USDC float model
  resultingBalanceUSDC: string;
  referenceId: string; // Tx hash or spend reference
  timestamp: string;
  metadata?: Record<string, unknown>;
}

export enum SpendStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
  REVERSED = 'REVERSED'
}

export interface SpendTransaction {
  id: string;
  userId: string;
  reference: string;
  amountUSDC: string;
  exchangeRateNGN: number;
  amountNGN: number;
  feeNGN: number;
  recipientBankCode: string;
  recipientAccountNumber: string;
  recipientAccountName: string;
  payoutProvider: PaymentProviderId;
  status: SpendStatus;
  createdAt: string;
  updatedAt: string;
}

// ==========================================
// 5. Rate Engine Types
// ==========================================

export interface RateSourceData {
  source: 'binance_p2p' | 'bybit_p2p' | 'opener_api' | 'coingecko' | 'exchangerate_api';
  bidRate: number;
  askRate: number;
  timestamp: number;
}

export interface RateEngineState {
  currentRateNGN: number;       // Adjusted live rate (crypto -> NGN)
  rawP2PRateNGN: number;        // Raw average from Binance/Bybit
  spreadPercentage: number;     // e.g. 1.5% buffer
  sources: RateSourceData[];
  lastUpdated: string;
  isStale: boolean;
  paused?: boolean;
  manualOverrideRate?: number;
}

// ==========================================
// 6. User & KYC Types
// ==========================================

export enum KYCTier {
  UNVERIFIED = 'UNVERIFIED',
  TIER_1 = 'TIER_1', // BVN/NIN verified
  TIER_2 = 'TIER_2'  // Full selfie + liveness
}

export enum KYCStatus {
  NOT_STARTED = 'NOT_STARTED',
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
  REJECTED = 'REJECTED'
}

export interface UserProfile {
  id: string;
  phoneNumber: string;
  email: string;
  kycTier: KYCTier;
  kycStatus: KYCStatus;
  hasPin: boolean;
  createdAt: string;
}
