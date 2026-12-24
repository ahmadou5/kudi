import {
  PaymentProvider,
  PaymentProviderId,
  BankAccountResolution,
  TransferRequest,
  TransferResponse
} from '@kudi/types';
import {
  NIGERIAN_BANKS,
  PROVIDER_REQUEST_TIMEOUT_MS,
  isPlaceholderAccountName,
  isRealCredential,
  toSquadBankCode
} from './bankCodes';

const SQUAD_BASE_URL_LIVE = 'https://api-d.squadco.com';
const SQUAD_BASE_URL_SANDBOX = 'https://sandbox-api-d.squadco.com';

const SQUAD_SUCCESS_STATUSES = new Set(['success', 'successful', 'completed']);
const SQUAD_FAILED_STATUSES = new Set([
  'failed',
  'declined',
  'reversed',
  'error',
  'rejected',
  'cancelled',
  'canceled'
]);

export function mapSquadTransferStatus(rawStatus: unknown): 'success' | 'failed' | 'pending' {
  const normalized = String(rawStatus ?? '').trim().toLowerCase();
  if (SQUAD_SUCCESS_STATUSES.has(normalized)) return 'success';
  if (SQUAD_FAILED_STATUSES.has(normalized)) return 'failed';
  return 'pending';
}

export class SquadProvider implements PaymentProvider {
  public readonly id = PaymentProviderId.SQUAD;
  public readonly name = 'Squad';

  private secretKey: string;
  private baseUrl: string;

  constructor(secretKey?: string, baseUrl?: string) {
    this.secretKey = (secretKey || '').trim();
    const defaultBaseUrl =
      process.env.NODE_ENV === 'production' ? SQUAD_BASE_URL_LIVE : SQUAD_BASE_URL_SANDBOX;
    this.baseUrl = (baseUrl?.trim() || defaultBaseUrl).replace(/\/$/, '');
  }

  public isConfigured(): boolean {
    return isRealCredential(this.secretKey);
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<BankAccountResolution> {
    if (!this.isConfigured()) {
      throw new Error('Squad secret key (SQUAD_SECRET_KEY) is not configured.');
    }

    const cleanAccount = String(accountNumber || '').replace(/\D/g, '');
    const cleanCode = String(bankCode || '').trim();
    const mappedCode = toSquadBankCode(cleanCode);
    const candidates = mappedCode !== cleanCode ? [mappedCode, cleanCode] : [cleanCode];

    let lastError: Error | null = null;
    for (const candidateCode of candidates) {
      try {
        const response = await fetch(`${this.baseUrl}/payout/account/lookup`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.secretKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify({
            account_number: cleanAccount,
            bank_code: candidateCode
          }),
          signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS)
        });

        const data = (await response.json().catch(() => ({}))) as any;
        if (!response.ok || (data?.status && data.status !== 200)) {
          throw new Error(
            `Squad Account Resolution Failed: ${data?.message || response.statusText}`
          );
        }

        const rawName = data?.data?.account_name ?? data?.account_name ?? '';
        const accountName = typeof rawName === 'string' ? rawName.trim() : '';
        if (isPlaceholderAccountName(accountName)) {
          throw new Error(
            'Squad Account Resolution Failed: provider returned no valid account name'
          );
        }

        return {
          accountNumber: data?.data?.account_number || cleanAccount,
          bankCode: candidateCode,
          accountName,
          provider: this.id
        };
      } catch (err: unknown) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw lastError || new Error('Squad Account Resolution Failed');
  }

  async initiateTransfer(request: TransferRequest): Promise<TransferResponse> {
    if (!this.isConfigured()) {
      return {
        reference: request.reference,
        status: 'failed',
        provider: this.id,
        message: 'Squad secret key (SQUAD_SECRET_KEY) is not configured.'
      };
    }

    try {
      const squadBankCode = toSquadBankCode(request.bankCode);
      const response = await fetch(`${this.baseUrl}/payout/transfer`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.secretKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          amount: Math.round(request.amountNGN * 100),
          bank_code: squadBankCode,
          account_number: request.accountNumber,
          account_name: request.accountName,
          transaction_reference: request.reference,
          remark: request.narration || 'Kudi Payout'
        }),
        signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS)
      });

      const data = (await response.json().catch(() => ({}))) as any;
      if (!response.ok || (data?.status !== undefined && data.status !== 200) || data?.success === false) {
        return {
          reference: request.reference,
          status: 'failed',
          provider: this.id,
          message: data?.message || response.statusText || 'Squad transfer failed'
        };
      }

      const txRef = data?.data?.transaction_reference || request.reference;
      const providerRef =
        data?.data?.squad_ref || data?.data?.transaction_reference || request.reference;
      const initialStatus = data?.data?.transaction_status
        ? mapSquadTransferStatus(data.data.transaction_status)
        : 'pending';

      // Squad settles asynchronously — confirm via transfer_successful / transfer_failed webhooks
      return {
        reference: request.reference,
        transferCode: txRef,
        status: initialStatus,
        provider: this.id,
        providerReference: providerRef,
        message: data?.message || undefined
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
    if (!this.isConfigured()) {
      throw new Error('Squad secret key (SQUAD_SECRET_KEY) is not configured.');
    }

    const response = await fetch(
      `${this.baseUrl}/payout/requery/${encodeURIComponent(reference)}`,
      {
        headers: {
          Authorization: `Bearer ${this.secretKey}`,
          Accept: 'application/json'
        },
        signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS)
      }
    );

    const data = (await response.json().catch(() => ({}))) as any;
    const rawStatus =
      data?.data?.transaction_status ?? data?.data?.status ?? data?.transaction_status;
    const status = response.ok ? mapSquadTransferStatus(rawStatus) : 'pending';

    return {
      reference,
      status,
      provider: this.id,
      providerReference:
        data?.data?.squad_ref || data?.data?.transaction_reference || undefined,
      message: data?.message || data?.data?.response_description || undefined
    };
  }

  async listSupportedBanks(): Promise<Array<{ code: string; name: string }>> {
    return NIGERIAN_BANKS.map((b) => ({ ...b }));
  }
}
