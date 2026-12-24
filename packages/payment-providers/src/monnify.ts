import {
  PaymentProvider,
  PaymentProviderId,
  BankAccountResolution,
  TransferRequest,
  TransferResponse
} from '@kudi/types';
import {
  BANK_CODE_ALTERNATES,
  NIGERIAN_BANKS,
  PROVIDER_REQUEST_TIMEOUT_MS,
  isPlaceholderAccountName,
  isRealCredential
} from './bankCodes';

const MONNIFY_BASE_URL_LIVE = 'https://api.monnify.com';
const MONNIFY_BASE_URL_SANDBOX = 'https://sandbox.monnify.com';

const MONNIFY_SUCCESS_STATUSES = new Set(['SUCCESS', 'SUCCESSFUL', 'COMPLETED']);
const MONNIFY_FAILED_STATUSES = new Set([
  'FAILED',
  'REVERSED',
  'EXPIRED',
  'CANCELLED',
  'CANCELED',
  'REJECTED'
]);

export function mapMonnifyTransferStatus(rawStatus: unknown): 'success' | 'failed' | 'pending' {
  const normalized = String(rawStatus ?? '').trim().toUpperCase();
  if (MONNIFY_SUCCESS_STATUSES.has(normalized)) return 'success';
  if (MONNIFY_FAILED_STATUSES.has(normalized)) return 'failed';
  return 'pending';
}

export class MonnifyProvider implements PaymentProvider {
  public readonly id = PaymentProviderId.MONNIFY;
  public readonly name = 'Monnify';

  private apiKey: string;
  private secretKey: string;
  private baseUrl: string;
  private sourceAccountNumber: string;
  private cachedToken: { token: string; expiresAt: number } | null = null;

  constructor(
    apiKey?: string,
    secretKey?: string,
    baseUrl?: string,
    sourceAccountNumber?: string
  ) {
    this.apiKey = (apiKey || '').trim();
    this.secretKey = (secretKey || '').trim();
    const defaultBaseUrl =
      process.env.NODE_ENV === 'production' ? MONNIFY_BASE_URL_LIVE : MONNIFY_BASE_URL_SANDBOX;
    this.baseUrl = (baseUrl?.trim() || defaultBaseUrl).replace(/\/$/, '');
    this.sourceAccountNumber = (sourceAccountNumber || '').trim();
  }

  public isConfigured(): boolean {
    return isRealCredential(this.apiKey) && isRealCredential(this.secretKey);
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  private async getAccessToken(): Promise<string> {
    if (!this.isConfigured()) {
      throw new Error('Monnify credentials (MONNIFY_API_KEY / MONNIFY_SECRET_KEY) are not configured.');
    }

    if (this.cachedToken && Date.now() < this.cachedToken.expiresAt) {
      return this.cachedToken.token;
    }

    const authString = Buffer.from(`${this.apiKey}:${this.secretKey}`).toString('base64');
    const response = await fetch(`${this.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authString}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS)
    });

    const data = (await response.json().catch(() => ({}))) as any;
    const accessToken = data?.responseBody?.accessToken;
    if (!response.ok || data?.requestSuccessful === false || !accessToken) {
      throw new Error(`Monnify Auth Failed: ${data?.responseMessage || response.statusText}`);
    }

    const expiresInSec = Number(data?.responseBody?.expiresIn || 0);
    if (Number.isFinite(expiresInSec) && expiresInSec > 60) {
      this.cachedToken = {
        token: accessToken,
        expiresAt: Date.now() + (expiresInSec - 60) * 1000
      };
    }

    return accessToken;
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<BankAccountResolution> {
    const cleanAccount = String(accountNumber || '').replace(/\D/g, '');
    const cleanCode = String(bankCode || '').trim();
    const candidates = [cleanCode, ...(BANK_CODE_ALTERNATES[cleanCode] || [])];
    const token = await this.getAccessToken();

    let lastError: Error | null = null;
    for (const candidateCode of candidates) {
      try {
        const response = await fetch(
          `${this.baseUrl}/api/v1/disbursements/account/validate?accountNumber=${encodeURIComponent(
            cleanAccount
          )}&bankCode=${encodeURIComponent(candidateCode)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/json'
            },
            signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS)
          }
        );

        const data = (await response.json().catch(() => ({}))) as any;
        if (!response.ok || data?.requestSuccessful === false) {
          throw new Error(
            `Monnify Account Resolution Failed: ${data?.responseMessage || response.statusText}`
          );
        }

        const rawName = data?.responseBody?.accountName ?? '';
        const accountName = typeof rawName === 'string' ? rawName.trim() : '';
        if (isPlaceholderAccountName(accountName)) {
          throw new Error(
            'Monnify Account Resolution Failed: provider returned no valid account name'
          );
        }

        return {
          accountNumber: data?.responseBody?.accountNumber || cleanAccount,
          bankCode: candidateCode,
          accountName,
          provider: this.id
        };
      } catch (err: unknown) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw lastError || new Error('Monnify Account Resolution Failed');
  }

  async initiateTransfer(request: TransferRequest): Promise<TransferResponse> {
    try {
      const token = await this.getAccessToken();
      const response = await fetch(`${this.baseUrl}/api/v2/disbursements/single`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          amount: Number(request.amountNGN.toFixed(2)),
          reference: request.reference,
          narration: request.narration || 'Kudi Instant Payout',
          destinationBankCode: request.bankCode,
          destinationAccountNumber: request.accountNumber,
          currency: 'NGN',
          sourceAccountNumber: this.sourceAccountNumber
        }),
        signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS)
      });

      const data = (await response.json().catch(() => ({}))) as any;
      if (!response.ok || data?.requestSuccessful === false) {
        return {
          reference: request.reference,
          status: 'failed',
          provider: this.id,
          message: data?.responseMessage || response.statusText || 'Monnify payout failed'
        };
      }

      const body = data?.responseBody;
      const mappedStatus = mapMonnifyTransferStatus(body?.status);

      return {
        reference: request.reference,
        transferCode: body?.reference || request.reference,
        status: mappedStatus,
        provider: this.id,
        providerReference: body?.transactionReference || body?.reference || request.reference,
        message: body?.statusDescription || data?.responseMessage || undefined
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        reference: request.reference,
        status: 'failed',
        provider: this.id,
        message
      };
    }
  }

  async checkTransferStatus(reference: string): Promise<TransferResponse> {
    const token = await this.getAccessToken();
    const response = await fetch(
      `${this.baseUrl}/api/v2/disbursements/single/summary?reference=${encodeURIComponent(reference)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json'
        },
        signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS)
      }
    );

    const data = (await response.json().catch(() => ({}))) as any;
    const body = data?.responseBody;
    const status =
      response.ok && data?.requestSuccessful !== false
        ? mapMonnifyTransferStatus(body?.status)
        : 'pending';

    return {
      reference,
      status,
      provider: this.id,
      providerReference: body?.transactionReference || body?.reference || undefined,
      message: body?.statusDescription || data?.responseMessage || undefined
    };
  }

  async listSupportedBanks(): Promise<Array<{ code: string; name: string }>> {
    if (this.isConfigured()) {
      try {
        const token = await this.getAccessToken();
        const response = await fetch(`${this.baseUrl}/api/v1/banks`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json'
          },
          signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS)
        });

        const data = (await response.json().catch(() => ({}))) as any;
        const raw: Array<Record<string, unknown>> = Array.isArray(data?.responseBody)
          ? data.responseBody
          : [];
        const banks = raw
          .map((b) => ({
            code: String(b?.code ?? '').trim(),
            name: String(b?.name ?? '').trim()
          }))
          .filter((b) => b.code && b.name);

        if (response.ok && data?.requestSuccessful !== false && banks.length > 0) {
          return banks;
        }
      } catch {
        // Fall back to shared Nigerian bank directory
      }
    }

    return NIGERIAN_BANKS.map((b) => ({ ...b }));
  }
}
