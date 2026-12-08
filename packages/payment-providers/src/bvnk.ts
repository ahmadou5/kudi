import {
  GlobalFiatCurrency,
  GlobalFiatProvider,
  GlobalFiatProviderId,
  GlobalPayoutRequest,
  GlobalPayoutResponse,
  GlobalVirtualAccountDetails,
  GlobalVirtualAccountRequest,
} from '@kudi/types';

const BVNK_DEFAULT_BASE_URL = 'https://api.sandbox.bvnk.com';

/**
 * BVNK Global Fiat & Stablecoin Provider
 * Supports USD (ACH / Wire), GBP (Faster Payments), and EUR (SEPA).
 * Docs: https://docs.bvnk.com
 */
export class BvnkProvider implements GlobalFiatProvider {
  public readonly id = GlobalFiatProviderId.BVNK;
  public readonly name = 'BVNK';
  public readonly supportedCurrencies: GlobalFiatCurrency[] = ['USD', 'GBP', 'EUR'];

  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly baseUrl: string;

  constructor(apiKey?: string, apiSecret?: string, baseUrl?: string) {
    this.apiKey = (apiKey || process.env.BVNK_API_KEY || '').trim();
    this.apiSecret = (apiSecret || process.env.BVNK_API_SECRET || '').trim();
    this.baseUrl = (baseUrl || process.env.BVNK_BASE_URL || BVNK_DEFAULT_BASE_URL).replace(/\/$/, '');
  }

  public isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!this.isConfigured()) {
      throw new Error('BVNK API key (BVNK_API_KEY) is not configured.');
    }

    const headers: Record<string, string> = {
      Authorization: `Hawk id="${this.apiKey}"`,
      'X-Api-Key': this.apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (this.apiSecret) {
      headers['X-Api-Secret'] = this.apiSecret;
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      throw new Error(json?.message || json?.error || `BVNK HTTP ${res.status}`);
    }
    return json as T;
  }

  public async provisionVirtualAccount(req: GlobalVirtualAccountRequest): Promise<GlobalVirtualAccountDetails> {
    const data = await this.request<any>('POST', '/api/v2/channel', {
      currency: req.currency,
      reference: `kudi-${req.userId}-${req.currency}`,
      customer: {
        name: req.fullName,
        email: req.email,
      },
    });

    const bank = data?.bankDetails || data?.depositDetails || {};
    const railMap: Record<GlobalFiatCurrency, string> = {
      USD: 'ACH / Wire',
      GBP: 'FPS',
      EUR: 'SEPA',
    };

    return {
      provider: this.id,
      currency: req.currency,
      accountNumber:
        req.currency === 'EUR'
          ? bank.iban || data?.uuid || ''
          : bank.accountNumber || data?.uuid || '',
      accountName: bank.accountHolderName || req.fullName,
      bankName: bank.bankName || `BVNK ${req.currency} Account`,
      bankCode: bank.sortCode || bank.routingNumber || bank.bic || 'BVNK',
      railLabel: railMap[req.currency],
      routingNumber: bank.routingNumber || undefined,
      iban: bank.iban || undefined,
      bic: bank.bic || undefined,
      sortCode: bank.sortCode || undefined,
      externalAccountId: data?.uuid || data?.id,
    };
  }

  public async initiatePayout(req: GlobalPayoutRequest): Promise<GlobalPayoutResponse> {
    try {
      const data = await this.request<any>('POST', '/api/v1/payout', {
        reference: req.reference,
        currency: req.currency,
        amount: Number(req.amount.toFixed(2)),
        beneficiary: {
          name: req.recipientName,
          accountNumber: req.accountNumber,
          routingNumber: req.routingNumber,
          accountType: req.accountType,
          bankName: req.bankName,
          sortCode: req.sortCode,
          iban: req.iban,
          bic: req.bic,
        },
        description: req.narration || `Kudi ${req.currency} payout`,
      });

      const statusRaw = String(data?.status || '').toUpperCase();
      return {
        reference: req.reference,
        provider: this.id,
        providerReference: data?.uuid || data?.id || req.reference,
        status: statusRaw === 'COMPLETE' || statusRaw === 'COMPLETED' ? 'success' : statusRaw === 'FAILED' || statusRaw === 'REJECTED' ? 'failed' : 'pending',
        message: data?.status || 'Payout initiated via BVNK',
      };
    } catch (err: any) {
      return {
        reference: req.reference,
        provider: this.id,
        status: 'failed',
        message: err?.message || 'BVNK payout failed',
      };
    }
  }

  public async checkPayoutStatus(reference: string): Promise<GlobalPayoutResponse> {
    try {
      const data = await this.request<any>('GET', `/api/v1/payout/${encodeURIComponent(reference)}`);
      const statusRaw = String(data?.status || '').toUpperCase();
      return {
        reference,
        provider: this.id,
        providerReference: data?.uuid || reference,
        status: statusRaw === 'COMPLETE' || statusRaw === 'COMPLETED' ? 'success' : statusRaw === 'FAILED' || statusRaw === 'REJECTED' ? 'failed' : 'pending',
        message: data?.status,
      };
    } catch (err: any) {
      return {
        reference,
        provider: this.id,
        status: 'pending',
        message: err?.message || 'Could not verify BVNK payout status',
      };
    }
  }
}

