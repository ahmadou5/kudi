/**
 * provider-stellar - Stellar transfer & gas-sponsorship logic
 *
 * Supports:
 * 1. Fee-Bump Transactions (CAP-15):
 *    - Build real Stellar Transaction XDR (PaymentOp for USDC/USDT/etc.)
 *    - User wallet signs via Privy Tier-2 `/raw_sign` (Ed25519)
 *    - Gas sponsor wallet wraps & signs FeeBumpTransaction (pays 100% of XLM gas)
 *    - Submit directly to Stellar Horizon `/transactions`
 *
 * 2. Sponsored Reserves (CAP-33 — Option A):
 *    - Atomically activates a new user Stellar wallet (`CreateAccount`, 0 XLM starting balance)
 *      and creates its stablecoin trustline(s) (`ChangeTrust`) with 100% of the 1.5 XLM
 *      base reserves sponsored by `PRIVY_STELLAR_GAS_WALLET`.
 *    - Users hold 0 XLM and can immediately receive & send stablecoins.
 */

import {
  ENVELOPE_TYPE_TX,
  ENVELOPE_TYPE_TX_FEE_BUMP,
  StellarAssetSpec,
  computeTransactionHash,
  encodeBeginSponsoringFutureReservesOp,
  encodeChangeTrustOp,
  encodeCreateAccountOp,
  encodeEndSponsoringFutureReservesOp,
  encodeFeeBumpEnvelope,
  encodeFeeBumpTransaction,
  encodePaymentOp,
  encodeTransactionEnvelopeV1,
  encodeTransactionV1,
  isValidStellarPublicKey
} from './xdr';

export * from './xdr';

export interface StellarTransferConfig {
  gasWalletId: string;
  gasWalletPubkey: string;
  network: 'testnet' | 'public';
  /** Horizon REST URL. Defaults to Stellar public/testnet Horizon. */
  horizonUrl?: string;
  /** Fallback Horizon REST URL for failover on timeout/5xx/429. */
  horizonUrlFallback?: string;
  /** Overrides PRIVY_APP_ID. Used for Privy wallets RPC auth. */
  privyAppId?: string;
  /** Overrides PRIVY_APP_SECRET. Used for Privy wallets RPC auth (Basic appId:appSecret). */
  privyAppSecret?: string;
  /** Overrides STELLAR_USDC_ISSUER. USDC issuer for the payment asset object. */
  usdcIssuer?: string;
}

export interface StellarTransferResult {
  feeBumpTxHash: string;
  baseTxXdr: string;
}

export interface SponsorAccountResult {
  txHash: string;
  alreadyActivated: boolean;
  sponsoredAssets: string[];
}

/** Testnet USDC issuer (Circle testnet). Overridable via STELLAR_USDC_ISSUER. */
export const TESTNET_USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
/** Public-network USDC issuer (Circle). Used when network is 'public'. */
export const MAINNET_USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';

const DEFAULT_TESTNET_HORIZON = 'https://horizon-testnet.stellar.org';
const DEFAULT_PUBLIC_HORIZON = 'https://horizon.stellar.org';

const DEFAULT_BASE_FEE_STROOPS = 1000; // 0.0001 XLM (10x min base fee for fast inclusion)
const DEFAULT_FEE_BUMP_STROOPS = BigInt(10_000); // 0.001 XLM max fee cap
const HORIZON_TIMEOUT_MS = 15_000;

export class StellarProvider {
  private gasWalletId: string;
  private gasWalletPubkey: string;
  private network: 'testnet' | 'public';
  private horizonUrl: string;
  private horizonUrlFallback?: string;
  private privyAppId: string;
  private privyAppSecret: string;
  private usdcIssuer: string;

  constructor(config: StellarTransferConfig) {
    this.gasWalletId = (config.gasWalletId || '').trim();
    this.gasWalletPubkey = (config.gasWalletPubkey || '').trim();
    this.network = config.network;
    this.horizonUrl = (
      config.horizonUrl ??
      process.env.STELLAR_HORIZON_URL ??
      (this.network === 'public' ? DEFAULT_PUBLIC_HORIZON : DEFAULT_TESTNET_HORIZON)
    ).replace(/\/+$/, '');
    const fallbackRaw = (
      config.horizonUrlFallback ??
      process.env.STELLAR_HORIZON_URL_FALLBACK ??
      ''
    ).replace(/\/+$/, '');
    this.horizonUrlFallback = fallbackRaw || undefined;
    this.privyAppId = (config.privyAppId ?? process.env.PRIVY_APP_ID ?? '').trim().replace(/^['"]|['"]$/g, '');
    this.privyAppSecret = (config.privyAppSecret ?? process.env.PRIVY_APP_SECRET ?? '').trim().replace(/^['"]|['"]$/g, '');
    this.usdcIssuer =
      config.usdcIssuer ??
      process.env.STELLAR_USDC_ISSUER ??
      (this.network === 'public' ? MAINNET_USDC_ISSUER : TESTNET_USDC_ISSUER);
  }

  public getConfig(): StellarTransferConfig {
    return {
      gasWalletId: this.gasWalletId,
      gasWalletPubkey: this.gasWalletPubkey,
      network: this.network,
      horizonUrl: this.horizonUrl,
      horizonUrlFallback: this.horizonUrlFallback,
      usdcIssuer: this.usdcIssuer
    };
  }

  private getHorizonUrls(): string[] {
    return [this.horizonUrl, this.horizonUrlFallback].filter(
      (u): u is string => Boolean(u && u.trim())
    );
  }

  /**
   * Network passphrase for the configured Stellar network.
   * Testnet uses "Test SDF Network ; September 2015"; public uses
   * "Public Global Stellar Network ; September 2015".
   */
  public networkPassphrase(): string {
    return this.network === 'testnet'
      ? 'Test SDF Network ; September 2015'
      : 'Public Global Stellar Network ; September 2015';
  }

  private hasPrivyCreds(): boolean {
    return Boolean(this.privyAppId && this.privyAppSecret);
  }

  private privyAuthHeaders(): Record<string, string> {
    const basic = Buffer.from(`${this.privyAppId}:${this.privyAppSecret}`).toString('base64');
    return {
      'Content-Type': 'application/json',
      'privy-app-id': this.privyAppId,
      Authorization: `Basic ${basic}`
    };
  }

  /**
   * Sign a 32-byte Stellar transaction hash via Privy Tier-2 `/raw_sign` (Ed25519).
   * Matches Pila's `privy.StellarRawSign`:
   *   POST https://api.privy.io/v1/wallets/{walletId}/raw_sign
   *   Body: { params: { hash: "0x..." } }
   * Returns a 64-byte signature Buffer.
   */
  private async privyRawSignHash(walletId: string, txHash: Buffer): Promise<Buffer> {
    if (!this.hasPrivyCreds() || !walletId) {
      throw new Error(
        '[StellarProvider] PRIVY_APP_ID, PRIVY_APP_SECRET, and walletId are required for Privy raw_sign.'
      );
    }
    const hashHex = `0x${txHash.toString('hex')}`;
    const url = `https://api.privy.io/v1/wallets/${walletId}/raw_sign`;
    const res = await fetch(url, {
      method: 'POST',
      headers: this.privyAuthHeaders(),
      body: JSON.stringify({ params: { hash: hashHex } }),
      signal: AbortSignal.timeout(HORIZON_TIMEOUT_MS)
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Privy wallets raw_sign failed: ${res.status} ${text.slice(0, 300)}`);
    }
    const json = (await res.json()) as { data?: { signature?: string }; signature?: string };
    const rawSig = json.data?.signature ?? json.signature;
    if (!rawSig) {
      throw new Error('Privy raw_sign response missing signature');
    }
    const cleanHex = rawSig.startsWith('0x') ? rawSig.slice(2) : rawSig;
    const sigBuf = Buffer.from(cleanHex, 'hex');
    if (sigBuf.length !== 64) {
      throw new Error(`Expected 64-byte Ed25519 signature from Privy, got ${sigBuf.length} bytes`);
    }
    return sigBuf;
  }

  /** Fetch a Stellar account's current sequence number and balances from Horizon with failover. */
  public async getAccount(address: string): Promise<{
    exists: boolean;
    sequence: bigint;
    balances: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }>;
  }> {
    const urls = this.getHorizonUrls();
    let lastErr: Error | null = null;

    for (const base of urls) {
      try {
        const res = await fetch(`${base}/accounts/${encodeURIComponent(address)}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(HORIZON_TIMEOUT_MS)
        });
        if (res.status === 404) {
          return { exists: false, sequence: BigInt(0), balances: [] };
        }
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          lastErr = new Error(`Horizon getAccount failed (${res.status}): ${text.slice(0, 200)}`);
          // Retry fallback on rate-limit or 5xx; fail fast on client 4xx (other than 429)
          if (res.status === 429 || res.status >= 500) continue;
          throw lastErr;
        }
        const data = (await res.json()) as {
          sequence?: string;
          balances?: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }>;
        };
        return {
          exists: true,
          sequence: BigInt(data.sequence || '0'),
          balances: Array.isArray(data.balances) ? data.balances : []
        };
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        if (base === urls[urls.length - 1]) throw lastErr;
      }
    }

    throw lastErr ?? new Error('Horizon getAccount failed: no Horizon endpoints configured');
  }

  /** Fetch a Stellar transaction status from Horizon `/transactions/{hash}` with failover. */
  public async getTransaction(txHash: string): Promise<{
    found: boolean;
    successful: boolean;
    ledger?: number;
    sourceAccount?: string;
  }> {
    const urls = this.getHorizonUrls();
    let lastErr: Error | null = null;

    for (const base of urls) {
      try {
        const res = await fetch(`${base}/transactions/${encodeURIComponent(txHash)}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(HORIZON_TIMEOUT_MS)
        });
        if (res.status === 404) {
          return { found: false, successful: false };
        }
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          lastErr = new Error(`Horizon getTransaction failed (${res.status}): ${text.slice(0, 200)}`);
          if (res.status === 429 || res.status >= 500) continue;
          throw lastErr;
        }
        const data = (await res.json()) as {
          successful?: boolean;
          ledger?: number;
          source_account?: string;
        };
        return {
          found: true,
          successful: data.successful === true,
          ledger: typeof data.ledger === 'number' ? data.ledger : undefined,
          sourceAccount: data.source_account
        };
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        if (base === urls[urls.length - 1]) throw lastErr;
      }
    }

    throw lastErr ?? new Error('Horizon getTransaction failed: no Horizon endpoints configured');
  }

  /** Submit a base64-encoded signed TransactionEnvelope XDR to Horizon `/transactions` with failover. */
  public async submitToHorizon(envelopeXdrBase64: string): Promise<{ hash: string; ledger?: number }> {
    const urls = this.getHorizonUrls();
    const body = new URLSearchParams({ tx: envelopeXdrBase64 });
    let lastErr: Error | null = null;

    for (const base of urls) {
      try {
        const res = await fetch(`${base}/transactions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
          signal: AbortSignal.timeout(HORIZON_TIMEOUT_MS)
        });
        const json = (await res.json().catch(() => ({}))) as {
          hash?: string;
          ledger?: number;
          title?: string;
          detail?: string;
          extras?: { result_codes?: unknown };
        };
        if (res.ok && json.hash) {
          return { hash: json.hash, ledger: json.ledger };
        }
        const codes = json.extras?.result_codes ? JSON.stringify(json.extras.result_codes) : '';
        lastErr = new Error(
          `Horizon submitTransaction failed (${res.status}): ${json.detail || json.title || 'unknown'} ${codes}`.trim()
        );
        // Only fail over on transient 429 / 5xx / 504 (tx timeout); do NOT retry deterministic 4xx ledger rejections
        if (res.status === 429 || res.status >= 500) {
          continue;
        }
        throw lastErr;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        // Deterministic 4xx thrown above must not retry on fallback
        if (lastErr.message.includes('Horizon submitTransaction failed (4') && !lastErr.message.includes('(429)')) {
          throw lastErr;
        }
        if (base === urls[urls.length - 1]) throw lastErr;
      }
    }

    throw lastErr ?? new Error('Horizon submitTransaction failed: no Horizon endpoints configured');
  }

  /**
   * CAP-33 Sponsored Account Activation & Stablecoin Trustline Setup (Option A).
   *
   * Atomically submits a single transaction where `PRIVY_STELLAR_GAS_WALLET`:
   *   1. Begins sponsoring future reserves for `userPubkey`
   *   2. Creates `userPubkey` with startingBalance = "0" (if not yet activated)
   *   3. Adds `ChangeTrust` for every requested stablecoin asset not yet trusted
   *   4. Ends sponsoring future reserves (signed by `userWalletId`)
   */
  public async sponsorAccountAndTrustline(params: {
    userWalletId: string;
    userPubkey: string;
    assets?: StellarAssetSpec[];
  }): Promise<SponsorAccountResult> {
    const assets: StellarAssetSpec[] =
      params.assets && params.assets.length > 0
        ? params.assets
        : [{ code: 'USDC', issuer: this.usdcIssuer }];

    if (!isValidStellarPublicKey(params.userPubkey)) {
      throw new Error(`Invalid user Stellar public key: ${params.userPubkey}`);
    }
    if (!params.userWalletId) {
      throw new Error('userWalletId is required for CAP-33 sponsorship');
    }
    if (!isValidStellarPublicKey(this.gasWalletPubkey) || !this.gasWalletId) {
      throw new Error(
        'PRIVY_STELLAR_GAS_WALLET_ID and a valid G... PRIVY_STELLAR_GAS_WALLET_PUBKEY are required for CAP-33 sponsorship'
      );
    }
    if (!this.hasPrivyCreds()) {
      throw new Error('PRIVY_APP_ID and PRIVY_APP_SECRET are required for CAP-33 sponsorship');
    }

    const userAcct = await this.getAccount(params.userPubkey);
    const missingAssets = assets.filter((asset) => {
      if (!asset.issuer) return false;
      return !userAcct.balances.some(
        (b) => b.asset_code?.toUpperCase() === asset.code.toUpperCase() && b.asset_issuer === asset.issuer
      );
    });

    if (userAcct.exists && missingAssets.length === 0) {
      return {
        txHash: '',
        alreadyActivated: true,
        sponsoredAssets: []
      };
    }

    const sponsorAcct = await this.getAccount(this.gasWalletPubkey);
    if (!sponsorAcct.exists) {
      throw new Error(
        `Stellar gas sponsor account ${this.gasWalletPubkey.slice(0, 8)}... is not funded on ${this.network}`
      );
    }

    const ops: Buffer[] = [
      encodeBeginSponsoringFutureReservesOp(params.userPubkey)
    ];

    if (!userAcct.exists) {
      ops.push(encodeCreateAccountOp(params.userPubkey, '0'));
    }

    for (const asset of missingAssets) {
      ops.push(encodeChangeTrustOp(asset, undefined, params.userPubkey));
    }

    ops.push(encodeEndSponsoringFutureReservesOp(params.userPubkey));

    const txXdr = encodeTransactionV1({
      sourceAccount: this.gasWalletPubkey,
      sequenceNumber: sponsorAcct.sequence + BigInt(1),
      feeStroops: DEFAULT_BASE_FEE_STROOPS * ops.length,
      operations: ops,
      timeoutSeconds: 60
    });

    const txHash = computeTransactionHash(txXdr, this.networkPassphrase(), ENVELOPE_TYPE_TX);

    // Dual-sign: sponsor signs outer tx + BeginSponsoring; user signs ChangeTrust + EndSponsoring
    const [sponsorSig, userSig] = await Promise.all([
      this.privyRawSignHash(this.gasWalletId, txHash),
      this.privyRawSignHash(params.userWalletId, txHash)
    ]);

    const envelope = encodeTransactionEnvelopeV1(txXdr, [
      { signerPublicKey: this.gasWalletPubkey, signatureBytes: sponsorSig },
      { signerPublicKey: params.userPubkey, signatureBytes: userSig }
    ]);

    const submitted = await this.submitToHorizon(envelope.toString('base64'));
    return {
      txHash: submitted.hash,
      alreadyActivated: userAcct.exists,
      sponsoredAssets: missingAssets.map((a) => a.code)
    };
  }

  /**
   * Build a real Stellar Payment Transaction (base64 XDR).
   * Fails closed if `sourceAccount`, `sequenceNumber`, `toAddress`, or `assetIssuer`
   * are missing/invalid — never generates synthetic placeholder XDR.
   */
  public buildBaseTransaction(
    toAddress: string,
    amount: string,
    assetIssuer?: string,
    options?: {
      assetCode?: string;
      sourceAccount?: string;
      sequenceNumber?: bigint;
      feeStroops?: number;
      timeoutSeconds?: number;
    }
  ): {
    baseOperations: any[];
    baseTxXdr: string;
    txBodyBase64: string;
    networkPassphrase: string;
    asset: { code: string; issuer: string; type: string };
  } {
    const code = (options?.assetCode || 'USDC').toUpperCase();
    const issuer = (assetIssuer ?? this.usdcIssuer).trim();

    if (!isValidStellarPublicKey(toAddress)) {
      throw new Error(`[StellarProvider] Invalid destination Stellar public key: ${toAddress}`);
    }
    if (!isValidStellarPublicKey(issuer)) {
      throw new Error(`[StellarProvider] Invalid Stellar asset issuer public key: ${issuer}`);
    }
    if (!options?.sourceAccount || !isValidStellarPublicKey(options.sourceAccount)) {
      throw new Error(
        '[StellarProvider] buildBaseTransaction requires a valid G... sourceAccount public key.'
      );
    }
    if (options.sequenceNumber === undefined) {
      throw new Error(
        '[StellarProvider] buildBaseTransaction requires a live sequenceNumber from Horizon.'
      );
    }

    const asset = {
      code,
      issuer,
      type: code.length <= 4 ? 'credit_alphanum4' : 'credit_alphanum12'
    };
    const baseOperations = [
      {
        type: 'payment',
        destination: toAddress,
        asset,
        amount
      }
    ];

    const networkPassphrase = this.networkPassphrase();
    const paymentOp = encodePaymentOp(toAddress, { code, issuer }, amount);
    const txBody = encodeTransactionV1({
      sourceAccount: options.sourceAccount,
      sequenceNumber: options.sequenceNumber,
      feeStroops: options.feeStroops ?? DEFAULT_BASE_FEE_STROOPS,
      operations: [paymentOp],
      timeoutSeconds: options.timeoutSeconds ?? 60
    });
    const unsignedEnvelope = encodeTransactionEnvelopeV1(txBody, []);

    return {
      baseOperations,
      baseTxXdr: unsignedEnvelope.toString('base64'),
      txBodyBase64: txBody.toString('base64'),
      networkPassphrase,
      asset
    };
  }

  /**
   * Build + sign a base Stellar payment transaction via Privy Tier-2 `/raw_sign` (Ed25519).
   * Fails closed if Privy credentials, `walletId`, or a valid `sourceAccount` are missing.
   */
  public async signBaseTransaction(baseTxOptions: {
    network?: 'testnet' | 'public';
    baseOperations: any[];
    walletId?: string;
    sourceAccount?: string;
    baseTxXdr?: string;
    txBodyBase64?: string;
  }): Promise<{ xdr: string }> {
    const walletId = (baseTxOptions.walletId ?? process.env.PRIVY_USER_WALLET_ID ?? '').trim();
    const sourceAccount = (baseTxOptions.sourceAccount ?? '').trim();
    const network = baseTxOptions.network ?? this.network;
    const passphrase =
      network === 'testnet'
        ? 'Test SDF Network ; September 2015'
        : 'Public Global Stellar Network ; September 2015';

    if (!this.hasPrivyCreds()) {
      throw new Error(
        '[StellarProvider] signBaseTransaction failed: PRIVY_APP_ID and PRIVY_APP_SECRET are required.'
      );
    }
    if (!walletId) {
      throw new Error(
        '[StellarProvider] signBaseTransaction failed: user walletId is required.'
      );
    }
    if (!isValidStellarPublicKey(sourceAccount)) {
      throw new Error(
        `[StellarProvider] signBaseTransaction failed: valid G... sourceAccount is required (got "${sourceAccount}").`
      );
    }

    let txBody: Buffer;
    if (baseTxOptions.txBodyBase64) {
      txBody = Buffer.from(baseTxOptions.txBodyBase64, 'base64');
    } else {
      const op = baseTxOptions.baseOperations?.[0];
      if (!op || op.type !== 'payment') {
        throw new Error('[StellarProvider] signBaseTransaction requires a payment operation.');
      }
      const acct = await this.getAccount(sourceAccount);
      if (!acct.exists) {
        throw new Error(`Source Stellar account ${sourceAccount.slice(0, 8)}... is not activated`);
      }
      const paymentOp = encodePaymentOp(
        op.destination,
        { code: op.asset?.code || 'USDC', issuer: op.asset?.issuer || this.usdcIssuer },
        String(op.amount)
      );
      txBody = encodeTransactionV1({
        sourceAccount,
        sequenceNumber: acct.sequence + BigInt(1),
        feeStroops: DEFAULT_BASE_FEE_STROOPS,
        operations: [paymentOp],
        timeoutSeconds: 60
      });
    }

    const txHash = computeTransactionHash(txBody, passphrase, ENVELOPE_TYPE_TX);
    const signatureBytes = await this.privyRawSignHash(walletId, txHash);
    const signedEnvelope = encodeTransactionEnvelopeV1(txBody, [
      { signerPublicKey: sourceAccount, signatureBytes }
    ]);
    return { xdr: signedEnvelope.toString('base64') };
  }

  /**
   * Wrap a signed inner TransactionEnvelope XDR in a CAP-15 FeeBumpTransaction
   * and sign it with `PRIVY_STELLAR_GAS_WALLET` via Privy `/raw_sign`.
   * Fails closed if credentials, gas wallet, or inner XDR envelope are invalid.
   */
  public async signFeeBumpTransaction(signedInnerEnvelopeXdrBase64: string): Promise<{ xdr: string }> {
    if (!this.hasPrivyCreds()) {
      throw new Error(
        '[StellarProvider] signFeeBumpTransaction failed: PRIVY_APP_ID and PRIVY_APP_SECRET are required.'
      );
    }
    if (!this.gasWalletId || !isValidStellarPublicKey(this.gasWalletPubkey)) {
      throw new Error(
        '[StellarProvider] signFeeBumpTransaction failed: PRIVY_STELLAR_GAS_WALLET_ID and valid G... PRIVY_STELLAR_GAS_WALLET_PUBKEY are required.'
      );
    }

    const innerBuf = Buffer.from(signedInnerEnvelopeXdrBase64 || '', 'base64');
    if (innerBuf.length < 4 || innerBuf.readInt32BE(0) !== ENVELOPE_TYPE_TX) {
      throw new Error(
        '[StellarProvider] signFeeBumpTransaction failed: expected valid ENVELOPE_TYPE_TX (2) base64 XDR envelope.'
      );
    }

    const feeBumpTx = encodeFeeBumpTransaction(
      this.gasWalletPubkey,
      DEFAULT_FEE_BUMP_STROOPS,
      innerBuf
    );
    const feeBumpHash = computeTransactionHash(
      feeBumpTx,
      this.networkPassphrase(),
      ENVELOPE_TYPE_TX_FEE_BUMP
    );
    const sponsorSig = await this.privyRawSignHash(this.gasWalletId, feeBumpHash);
    const feeBumpEnvelope = encodeFeeBumpEnvelope(feeBumpTx, [
      { signerPublicKey: this.gasWalletPubkey, signatureBytes: sponsorSig }
    ]);
    return { xdr: feeBumpEnvelope.toString('base64') };
  }

  /**
   * Submit a signed FeeBumpTransactionEnvelope (or TransactionEnvelope) XDR
   * directly to Stellar Horizon `/transactions`. Fails closed on invalid XDR.
   */
  public async submitFeeBumpTransaction(feeBumpXdrBase64: string): Promise<{ hash: string }> {
    const buf = Buffer.from(feeBumpXdrBase64 || '', 'base64');
    const isRealEnvelope =
      buf.length >= 4 &&
      (buf.readInt32BE(0) === ENVELOPE_TYPE_TX_FEE_BUMP || buf.readInt32BE(0) === ENVELOPE_TYPE_TX);

    if (!isRealEnvelope) {
      throw new Error(
        '[StellarProvider] submitFeeBumpTransaction failed: invalid Stellar TransactionEnvelope XDR.'
      );
    }

    const submitted = await this.submitToHorizon(feeBumpXdrBase64);
    return { hash: submitted.hash };
  }

  /**
   * High-level gas-sponsored Stellar payment (builds real XDR -> user signs -> sponsor fee-bumps -> Horizon submit).
   */
  public async executeSponsoredPayment(params: {
    userWalletId: string;
    userPubkey: string;
    toAddress: string;
    amount: string;
    assetCode?: string;
    assetIssuer?: string;
  }): Promise<StellarTransferResult> {
    if (!params.userWalletId) {
      throw new Error('[StellarProvider] executeSponsoredPayment requires userWalletId.');
    }
    if (!isValidStellarPublicKey(params.userPubkey)) {
      throw new Error(`[StellarProvider] Invalid source Stellar public key: ${params.userPubkey}`);
    }
    if (!isValidStellarPublicKey(params.toAddress)) {
      throw new Error(`[StellarProvider] Invalid destination Stellar public key: ${params.toAddress}`);
    }
    const numericAmount = Number(params.amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw new Error(`[StellarProvider] Invalid Stellar payment amount: ${params.amount}`);
    }

    const code = (params.assetCode || 'USDC').toUpperCase();
    const issuer = params.assetIssuer || this.usdcIssuer;
    const acct = await this.getAccount(params.userPubkey);
    if (!acct.exists) {
      throw new Error(`Stellar source account ${params.userPubkey.slice(0, 8)}... is not activated`);
    }

    const built = this.buildBaseTransaction(params.toAddress, params.amount, issuer, {
      assetCode: code,
      sourceAccount: params.userPubkey,
      sequenceNumber: acct.sequence + BigInt(1)
    });

    const signedBase = await this.signBaseTransaction({
      network: this.network,
      baseOperations: built.baseOperations,
      walletId: params.userWalletId,
      sourceAccount: params.userPubkey,
      baseTxXdr: built.baseTxXdr,
      txBodyBase64: built.txBodyBase64
    });

    const feeBumped = await this.signFeeBumpTransaction(signedBase.xdr);
    const submitted = await this.submitFeeBumpTransaction(feeBumped.xdr);

    return {
      feeBumpTxHash: submitted.hash,
      baseTxXdr: signedBase.xdr
    };
  }
}
