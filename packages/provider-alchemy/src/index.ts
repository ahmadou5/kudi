/**
 * provider-alchemy - EVM gas manager (Alchemy Wallet + sponsored transfers)
 *
 * EVM chain sponsorship using Alchemy Wallet infrastructure:
 * - Alchemy `wallet_prepareCalls` → gets signatureRequest
 * - Privy signs based on sigReq type (eth_signTypedData_v4, personal_sign, eip7702Auth)
 * - Alchemy `wallet_sendPreparedCalls` → broadcasts
 */

import { validateEVMAddress } from '@kudi/provider-crypto';

export interface AlchemyConfig {
  apiKey: string;
  gasPolicyId: string;
  walletId?: string;
}

export interface SponsoredTransferParams {
  toAddress: string;
  /** Human-readable decimal token amount (e.g. "10.5" USDC). */
  amount: string;
  chainId: number;
  /** ERC-20 token contract address (required at runtime). */
  tokenAddress?: string;
  /** Token decimal places (defaults to 6 for USDC/AUSD). */
  tokenDecimals?: number;
}

export interface PreparedCallRequest {
  signatureRequest: any;
  signature?: { type?: string; data: string } | string;
  type?: string;
  data?: any;
}

/**
 * Exact string-based decimal-to-base-units conversion using BigInt.
 * Safely handles fractional strings like "10.5" without floating-point drift
 * or `BigInt("10.5")` SyntaxError crashes.
 */
function parseDecimalToBaseUnits(amount: string, decimals: number): bigint {
  const safeDecimals = Math.max(0, Math.floor(decimals));
  const raw = String(amount ?? '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid decimal amount for sponsored transfer: ${amount}`);
  }
  const [wholePart, fracPart = ''] = raw.split('.');
  const scaledFrac = fracPart.slice(0, safeDecimals).padEnd(safeDecimals, '0');
  const scale = BigInt('1' + '0'.repeat(safeDecimals));
  const result = BigInt(wholePart) * scale + BigInt(scaledFrac || '0');
  if (result <= BigInt(0)) {
    throw new Error(`Sponsored transfer amount must be greater than zero: ${amount}`);
  }
  return result;
}

export class AlchemyProvider {
  private apiKey: string;
  private gasPolicyId: string;
  private walletId?: string;

  constructor(config: AlchemyConfig) {
    this.apiKey = (config.apiKey || '').trim();
    this.gasPolicyId = (config.gasPolicyId || '').trim();
    this.walletId = config.walletId?.trim();
  }

  public getConfig(): AlchemyConfig {
    return {
      apiKey: this.apiKey,
      gasPolicyId: this.gasPolicyId,
      walletId: this.walletId
    };
  }

  /**
   * Prepare a sponsored ERC-20 transfer call targeting `params.tokenAddress`.
   * Returns a signatureRequest that can be signed by Privy and submitted via
   * `sendPreparedCalls`.
   */
  public async prepareSponsoredTransfer(params: SponsoredTransferParams): Promise<{
    signatureRequest: any;
    requestType: 'eth_signTypedData_v4' | 'personal_sign' | 'eip7702Auth';
  }> {
    if (!validateEVMAddress(params.toAddress)) {
      throw new Error(`Invalid EVM recipient address: ${params.toAddress}`);
    }
    if (!params.tokenAddress || !validateEVMAddress(params.tokenAddress)) {
      throw new Error(
        `Invalid or missing ERC-20 tokenAddress for sponsored transfer: ${String(params.tokenAddress ?? '')}`
      );
    }
    if (!Number.isInteger(params.chainId) || params.chainId <= 0) {
      throw new Error(`Invalid EVM chainId for sponsored transfer: ${params.chainId}`);
    }

    // Encode ERC-20 transfer(address,uint256) — selector 0xa9059cbb
    const transferSelector = '0xa9059cbb';
    const normalizedRecipient = params.toAddress.trim().toLowerCase();
    const addressPadded = normalizedRecipient.slice(2).padStart(64, '0');

    const decimals = params.tokenDecimals ?? 6;
    const amountBigInt = parseDecimalToBaseUnits(params.amount, decimals);
    const amountPadded = amountBigInt.toString(16).padStart(64, '0');

    const gasPolicyId = this.gasPolicyId || process.env.ALCHEMY_GAS_POLICY_ID || '';

    const signatureRequest = {
      to: params.tokenAddress.trim(),
      value: '0x0',
      data: transferSelector + addressPadded + amountPadded,
      chainId: params.chainId,
      gasPolicyId
    };

    return {
      signatureRequest,
      requestType: 'eth_signTypedData_v4'
    };
  }

  /**
   * Submit signed prepared calls via Alchemy's `wallet_sendPreparedCalls` JSON-RPC method.
   *
   * Fails closed on missing credentials, network errors, or Alchemy JSON-RPC errors —
   * never fabricates fallback hashes.
   */
  public async sendPreparedCalls(
    signatureRequests: Array<PreparedCallRequest>
  ): Promise<{ success: boolean; txHash?: string }> {
    if (signatureRequests.length === 0) {
      return { success: false, txHash: undefined };
    }

    const apiKey = this.apiKey || (process.env.ALCHEMY_API_KEY || '').trim();
    const walletId =
      this.walletId ||
      (process.env.ALCHEMY_WALLET_ID || '').trim() ||
      (process.env.PRIVY_EVM_GAS_WALLET_ID || '').trim();
    const gasPolicyId = this.gasPolicyId || (process.env.ALCHEMY_GAS_POLICY_ID || '').trim();

    if (!apiKey) {
      throw new Error(
        '[AlchemyProvider] sendPreparedCalls failed: ALCHEMY_API_KEY is not configured.'
      );
    }

    const preparedCalls = signatureRequests.map((req) => {
      const rawSig = req.signature ?? req.signatureRequest?.signature;
      const normalizedSig =
        typeof rawSig === 'string'
          ? { type: 'secp256k1', data: rawSig }
          : rawSig;

      return {
        type: req.type ?? req.signatureRequest?.type ?? 'user-operation-v070',
        data: req.data ?? req.signatureRequest,
        ...(req.signatureRequest?.chainId ? { chainId: `0x${Number(req.signatureRequest.chainId).toString(16)}` } : {}),
        ...(walletId ? { walletId } : {}),
        ...(gasPolicyId ? { gasPolicyId } : {}),
        ...(normalizedSig ? { signature: normalizedSig } : {})
      };
    });

    const res = await fetch(`https://api.g.alchemy.com/v2/${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'wallet_sendPreparedCalls',
        params: preparedCalls
      }),
      signal: AbortSignal.timeout(15_000)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`[AlchemyProvider] wallet_sendPreparedCalls HTTP ${res.status}: ${errText.slice(0, 300)}`);
    }

    const json = (await res.json()) as {
      result?: {
        preparedCallIds?: string[];
        id?: string;
        transactionHash?: string;
        txHash?: string;
        hash?: string;
      };
      error?: { code?: number; message?: string };
    };

    if (json.error) {
      throw new Error(
        `[AlchemyProvider] wallet_sendPreparedCalls RPC error (${json.error.code ?? 'unknown'}): ${json.error.message ?? 'unknown'}`
      );
    }

    const transactionHash =
      json.result?.transactionHash ??
      json.result?.txHash ??
      json.result?.hash ??
      json.result?.preparedCallIds?.[0] ??
      json.result?.id;

    if (!transactionHash) {
      throw new Error(
        `[AlchemyProvider] wallet_sendPreparedCalls response missing transaction hash / call id: ${JSON.stringify(json).slice(0, 300)}`
      );
    }

    return { success: true, txHash: transactionHash };
  }
}
