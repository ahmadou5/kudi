/**
 * provider-solana - Solana SPL transfer logic
 *
 * Solana-specific transfer implementation using @solana/kit and Privy signing.
 * Handles SPL USDC transfers with associated token account (ATA) management,
 * live blockhash fetching, treasury fee routing, and sponsored transaction support.
 */

import { validateSolanaAddress } from '@kudi/provider-crypto';
import {
  createSolanaRpc,
  address as solanaAddress,
  getAddressEncoder,
  getProgramDerivedAddress,
  compileTransaction,
  pipe,
  createTransactionMessage,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstruction,
  type Blockhash
} from '@solana/kit';
import {
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS
} from '@solana-program/token';

const SYSTEM_PROGRAM = '11111111111111111111111111111111';
const SOLANA_MAINNET_CAIP2 = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const SOLANA_DEVNET_CAIP2 = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';

function parseTokenUnits(amount: number | string, decimals: number): bigint {
  const safeDecimals = Math.max(0, Math.floor(decimals));
  const fixed =
    typeof amount === 'number'
      ? Number.isFinite(amount)
        ? amount.toFixed(safeDecimals)
        : ''
      : String(amount).trim();
  if (!/^\d+(?:\.\d+)?$/.test(fixed)) {
    throw new Error(`[SolanaProvider] Invalid token amount: ${amount}`);
  }
  const [wholePart, fracPart = ''] = fixed.split('.');
  const paddedFrac = fracPart.slice(0, safeDecimals).padEnd(safeDecimals, '0');
  const scale = BigInt('1' + '0'.repeat(safeDecimals));
  return BigInt(wholePart) * scale + BigInt(paddedFrac || '0');
}

export interface SolanaTransferConfig {
  usdcMintAddress: string;
  rpcUrl: string;
  rpcUrlFallback?: string;
}

export interface SolanaTransferResult {
  txHash: string;
  isSponsored: boolean;
  gasWalletId?: string;
}

export class SolanaProvider {
  private usdcMintAddress: string;
  private rpcUrl: string;
  private rpcUrlFallback?: string;

  constructor(config: SolanaTransferConfig) {
    this.usdcMintAddress = config.usdcMintAddress;
    this.rpcUrl = config.rpcUrl;
    this.rpcUrlFallback = config.rpcUrlFallback;
  }

  public getConfig(): SolanaTransferConfig {
    return {
      usdcMintAddress: this.usdcMintAddress,
      rpcUrl: this.rpcUrl,
      rpcUrlFallback: this.rpcUrlFallback
    };
  }

  private getRpcUrls(): string[] {
    return [this.rpcUrl, this.rpcUrlFallback].filter((u): u is string => Boolean(u && u.trim()));
  }

  private async fetchLatestBlockhash(): Promise<{
    blockhash: Blockhash;
    lastValidBlockHeight: bigint;
  }> {
    const urls = this.getRpcUrls();
    if (urls.length === 0) {
      throw new Error('[SolanaProvider] No Solana RPC URL configured for getLatestBlockhash.');
    }

    let lastErr: unknown;
    for (const url of urls) {
      try {
        const rpc = createSolanaRpc(url);
        const { value } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
        if (value?.blockhash) {
          return {
            blockhash: value.blockhash,
            lastValidBlockHeight: BigInt(value.lastValidBlockHeight)
          };
        }
      } catch (err) {
        lastErr = err;
      }
    }

    throw new Error(
      `[SolanaProvider] Failed to fetch latest blockhash from Solana RPC: ${
        lastErr instanceof Error ? lastErr.message : String(lastErr ?? 'unknown error')
      }`
    );
  }

  private async checkAtaExists(ataAddress: ReturnType<typeof solanaAddress>): Promise<boolean> {
    const urls = this.getRpcUrls();
    for (const rpcUrl of urls) {
      try {
        const rpc = createSolanaRpc(rpcUrl);
        const info = await rpc.getAccountInfo(ataAddress, { encoding: 'jsonParsed' }).send();
        return (info as { value: unknown }).value !== null;
      } catch {
        // Try fallback RPC URL next.
      }
    }
    // Conservatively return false so CreateIdempotent ATA instruction is included (safe no-op if ATA exists).
    return false;
  }

  /**
   * Build an unsigned Solana SPL token transfer transaction (base64 wire format) for Privy.
   *
   * - Includes recipient transfer (`sourceAta` → `destAta`)
   * - When `feeUSDC > 0` and a valid `treasuryAddress` distinct from `toAddress` is configured,
   *   routes the fee to `treasuryAta` (derived from `treasuryAddress`, never `destAta`).
   * - Fetches a live blockhash via `getLatestBlockhash` whenever `params.blockhash` is omitted.
   */
  public async buildTransferTransaction(params: {
    fromAddress: string;
    toAddress: string;
    amountUSDC: number;
    treasuryAddress?: string;
    treasuryWalletId?: string;
    feeUSDC?: number;
    tokenDecimals?: number;
    sponsor?: boolean;
    gasWalletPubkey?: string;
    blockhash?: { blockhash: string; lastValidBlockHeight: number | bigint };
  }): Promise<{ base64Tx: string; isSponsored: boolean; gasWalletId?: string }> {
    const {
      fromAddress,
      toAddress,
      amountUSDC,
      treasuryAddress,
      feeUSDC = 0.01,
      tokenDecimals = 6,
      sponsor = false,
      gasWalletPubkey,
      blockhash
    } = params;

    if (!validateSolanaAddress(fromAddress)) {
      throw new Error(`Invalid Solana from address: ${fromAddress}`);
    }
    if (!validateSolanaAddress(toAddress)) {
      throw new Error(`Invalid Solana to address: ${toAddress}`);
    }
    if (!validateSolanaAddress(this.usdcMintAddress)) {
      throw new Error(`Invalid Solana USDC mint address: ${this.usdcMintAddress}`);
    }

    const amountRaw = parseTokenUnits(amountUSDC, tokenDecimals);
    if (amountRaw <= BigInt(0)) {
      throw new Error(`[SolanaProvider] Transfer amount must be greater than zero: ${amountUSDC}`);
    }

    const feeRaw = feeUSDC > 0 ? parseTokenUnits(feeUSDC, tokenDecimals) : BigInt(0);
    const resolvedTreasuryAddress = (
      treasuryAddress ||
      process.env.KUDI_TREASURY_SOLANA_ADDRESS ||
      ''
    ).trim();

    const includeTreasuryFee =
      feeRaw > BigInt(0) &&
      Boolean(resolvedTreasuryAddress) &&
      resolvedTreasuryAddress !== toAddress.trim();

    if (includeTreasuryFee && !validateSolanaAddress(resolvedTreasuryAddress)) {
      throw new Error(`Invalid Solana treasury address: ${resolvedTreasuryAddress}`);
    }

    const mintPubkey = solanaAddress(this.usdcMintAddress);
    const signerAddr = solanaAddress(fromAddress);
    const recipientAddr = solanaAddress(toAddress);
    const addrEncoder = getAddressEncoder();

    const [derivedSourceAta] = await getProgramDerivedAddress({
      programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      seeds: [
        addrEncoder.encode(signerAddr),
        addrEncoder.encode(TOKEN_PROGRAM_ADDRESS),
        addrEncoder.encode(mintPubkey)
      ]
    });

    const [destAta] = await getProgramDerivedAddress({
      programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      seeds: [
        addrEncoder.encode(recipientAddr),
        addrEncoder.encode(TOKEN_PROGRAM_ADDRESS),
        addrEncoder.encode(mintPubkey)
      ]
    });

    const destAtaExists = await this.checkAtaExists(destAta);

    const instructions: any[] = [];

    if (!destAtaExists) {
      instructions.push({
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        accounts: [
          { address: signerAddr, role: 3 as const },
          { address: destAta, role: 1 as const },
          { address: recipientAddr, role: 0 as const },
          { address: mintPubkey, role: 0 as const },
          { address: solanaAddress(SYSTEM_PROGRAM), role: 0 as const },
          { address: TOKEN_PROGRAM_ADDRESS, role: 0 as const }
        ],
        data: new Uint8Array([1]) // CreateIdempotent
      });
    }

    const transferToRecipientIx = getTransferCheckedInstruction({
      source: derivedSourceAta,
      mint: mintPubkey,
      destination: destAta,
      authority: signerAddr,
      amount: amountRaw,
      decimals: tokenDecimals
    });
    instructions.push(transferToRecipientIx);

    if (includeTreasuryFee) {
      const treasuryAddr = solanaAddress(resolvedTreasuryAddress);
      const [treasuryAta] = await getProgramDerivedAddress({
        programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        seeds: [
          addrEncoder.encode(treasuryAddr),
          addrEncoder.encode(TOKEN_PROGRAM_ADDRESS),
          addrEncoder.encode(mintPubkey)
        ]
      });

      const treasuryAtaExists = await this.checkAtaExists(treasuryAta);
      if (!treasuryAtaExists) {
        instructions.push({
          programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
          accounts: [
            { address: signerAddr, role: 3 as const },
            { address: treasuryAta, role: 1 as const },
            { address: treasuryAddr, role: 0 as const },
            { address: mintPubkey, role: 0 as const },
            { address: solanaAddress(SYSTEM_PROGRAM), role: 0 as const },
            { address: TOKEN_PROGRAM_ADDRESS, role: 0 as const }
          ],
          data: new Uint8Array([1]) // CreateIdempotent
        });
      }

      const transferToTreasuryIx = getTransferCheckedInstruction({
        source: derivedSourceAta,
        mint: mintPubkey,
        destination: treasuryAta,
        authority: signerAddr,
        amount: feeRaw,
        decimals: tokenDecimals
      });
      instructions.push(transferToTreasuryIx);
    }

    // Fetch live blockhash right before compilation whenever omitted (never compile with empty blockhash)
    const lifetime = blockhash?.blockhash
      ? {
          blockhash: blockhash.blockhash as Blockhash,
          lastValidBlockHeight: BigInt(blockhash.lastValidBlockHeight)
        }
      : await this.fetchLatestBlockhash();

    let txMessage: any = pipe(
      createTransactionMessage({ version: 0 as const }),
      (tx) => setTransactionMessageFeePayer(signerAddr, tx),
      (tx) => setTransactionMessageLifetimeUsingBlockhash(lifetime, tx)
    );
    for (const ix of instructions) {
      txMessage = appendTransactionMessageInstruction(ix, txMessage);
    }

    const compiled = compileTransaction(txMessage);
    const msgBytes = compiled.messageBytes as unknown as Uint8Array;
    const numSigs = Object.keys(compiled.signatures).length || 1;
    const wireBytes = new Uint8Array(1 + numSigs * 64 + msgBytes.length);
    wireBytes[0] = numSigs;
    wireBytes.set(msgBytes, 1 + numSigs * 64);
    const base64Tx = Buffer.from(wireBytes).toString('base64');

    return {
      base64Tx,
      isSponsored: !!sponsor,
      gasWalletId: gasWalletPubkey
    };
  }

  /**
   * Sign and broadcast a serialized Solana transaction via Privy REST API
   * (`POST https://api.privy.io/v1/wallets/{walletId}/rpc`, method `signAndSendTransaction`).
   *
   * Fails closed if credentials, walletId, or broadcast fail — never returns fake hashes.
   */
  public async sendTransaction(
    base64Tx: string,
    params: {
      /** Privy wallet ID of the signing user/treasury wallet. */
      walletId?: string;
      sponsor?: boolean;
      gasWalletId?: string;
      gasWalletPubkey?: string;
      caip2?: string;
    }
  ): Promise<{ txHash: string; isSponsored: boolean }> {
    const appId = (process.env.PRIVY_APP_ID || '').trim().replace(/^['"]|['"]$/g, '');
    const appSecret = (process.env.PRIVY_APP_SECRET || '').trim().replace(/^['"]|['"]$/g, '');
    const signingWalletId = (
      params.walletId ||
      params.gasWalletId ||
      process.env.PRIVY_SOLANA_GAS_WALLET_ID ||
      ''
    ).trim();

    if (!appId || !appSecret || !signingWalletId) {
      throw new Error(
        '[SolanaProvider] sendTransaction failed: PRIVY_APP_ID, PRIVY_APP_SECRET, and signing walletId are required.'
      );
    }

    const defaultCaip2 =
      process.env.SOLANA_CAIP2 ||
      (process.env.NODE_ENV === 'production' ? SOLANA_MAINNET_CAIP2 : SOLANA_DEVNET_CAIP2);
    const caip2 = (params.caip2 || defaultCaip2).trim();
    if (!caip2.startsWith('solana:')) {
      throw new Error(`[SolanaProvider] Invalid Solana CAIP-2 identifier: ${caip2}`);
    }

    const res = await fetch(`https://api.privy.io/v1/wallets/${signingWalletId}/rpc`, {
      method: 'POST',
      headers: {
        'privy-app-id': appId,
        Authorization: `Basic ${Buffer.from(`${appId}:${appSecret}`).toString('base64')}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        method: 'signAndSendTransaction',
        caip2,
        ...(params.sponsor ? { sponsor: true } : {}),
        params: { transaction: base64Tx, encoding: 'base64' }
      }),
      signal: AbortSignal.timeout(15_000)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`[SolanaProvider] Privy signAndSendTransaction HTTP ${res.status}: ${errText.slice(0, 300)}`);
    }

    const json = (await res.json()) as {
      hash?: string;
      signature?: string;
      transactionHash?: string;
      data?: { hash?: string; signature?: string; transactionHash?: string };
    };

    const txHash =
      json.data?.hash ??
      json.hash ??
      json.data?.signature ??
      json.signature ??
      json.data?.transactionHash ??
      json.transactionHash;

    if (!txHash) {
      throw new Error(
        `[SolanaProvider] Privy signAndSendTransaction response missing transaction hash: ${JSON.stringify(json).slice(0, 300)}`
      );
    }

    return { txHash, isSponsored: !!params.sponsor };
  }
}
