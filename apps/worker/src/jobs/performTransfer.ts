export interface PerformTransferJob {
  userID: string;
  walletID: string;
  asset: string;
  toAddress: string;
  amount: number;
  chain: 'solana' | 'monad' | 'stellar';
  signingProvider?: string;
  /** Optional explicit source on-chain address; resolved from Wallet table when omitted. */
  fromAddress?: string;
  /** Optional dynamic transfer fee in USDC; defaults to configured USDC_FEE when omitted. */
  fee?: number;
}

export interface TransferMetadata {
  signingProvider: string;
  walletID: string;
  asset: string;
  toAddress: string;
  chain: string;
  duration: number;
  type?: string;
  fee?: number;
  txHash?: string;
  status?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PerformTransferResult {
  success: boolean;
  txHash?: string;
  status: 'completed' | 'failed';
  duration: number;
  metadata: TransferMetadata;
}
