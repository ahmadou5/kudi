import {
  GlobalFiatCurrency,
  GlobalFiatProvider,
  GlobalFiatProviderId,
  GlobalPayoutRequest,
  GlobalPayoutResponse,
  GlobalVirtualAccountDetails,
  GlobalVirtualAccountRequest,
} from '@kudi/types';

const CJ_DEFAULT_BASE_URL = 'https://sandbox.clearjunction.com';

/**
 * Clear Junction Global Fiat Provider (FCA-regulated UK / EU clearing partner used by Grey)
 * Supports GBP (Faster Payments), EUR (SEPA Instant), and USD (Wire / ACH).
 * Docs: https://docs.clearjunction.com
 */
export class ClearJunctionProvider implements GlobalFiatProvider {
  public readonly id = GlobalFiatProviderId.CLEAR_JUNCTION;
  public readonly name = 'Clear Junction';
  public readonly supportedCurrencies: GlobalFiatCurrency[] = ['GBP', 'EUR', 'USD'];

  private readonly apiKey: string;
  private readonly apiPassword: string;
  private readonly baseUrl: string;

  constructor(apiKey?: string, apiPassword?: string, baseUrl?: string) {
    this.apiKey = (apiKey || process.env.CLEAR_JUNCTION_API_KEY || '').trim();
    this.apiPassword = (apiPassword || process.env.CLEAR_JUNCTION_API_PASSWORD || '').trim();
    this.baseUrl = (baseUrl || process.env.CLEAR_JUNCTION_BASE_URL || CJ_DEFAULT_BASE_URL).replace(/\/$/, '');
  }

  public isConfigured(): boolean {
    return this.apiKey.length > 0 && this.apiPassword.length > 0;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!this.isConfigured()) {
      throw new Error('Clear Junction credentials (CLEAR_JUNCTION_API_KEY / CLEAR_JUNCTION_API_PASSWORD) are not configured.');
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        'X-API-KEY': this.apiKey,
        Date: new Date().toUTCString(),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      throw new Error(json?.messages?.[0]?.details || json?.message || `Clear Junction HTTP ${res.status}`);
    }
    return json as T;
  }

  public async provisionVirtualAccount(req: GlobalVirtualAccountRequest): Promise<GlobalVirtualAccountDetails> {
    const [firstName, ...rest] = (req.fullName || 'Kudi User').trim().split(/\s+/);
    const lastName = rest.join(' ') || 'User';

    const data = await this.request<any>('POST', '/v7/gate/allocate/v3/create/iban', {
      clientOrder: `kudi-va-${req.userId}-${req.currency}`,
      currency: req.currency,
      registrant: {
        clientCustomerId: req.userId,
        individual: {
          firstName,
          lastName,
          email: req.email,
        },
      },
    });

    const railMap: Record<GlobalFiatCurrency, string> = {
      GBP: 'FPS',
      EUR: 'SEPA',
      USD: 'ACH / Wire',
    };

    return {
      provider: this.id,
      currency: req.currency,
      accountNumber: req.currency === 'EUR' ? data?.iban || '' : data?.accountNumber || data?.iban || '',
      accountName: req.fullName,
      bankName: data?.bankName || 'Clear Junction Ltd',
      bankCode: data?.sortCode || data?.routingNumber || data?.bic || 'CLJUGB21',
      railLabel: railMap[req.currency],
      iban: data?.iban || undefined,
      bic: data?.bic || 'CLJUGB21',
      sortCode: data?.sortCode || undefined,
      routingNumber: data?.routingNumber || undefined,
      externalAccountId: data?.orderReference,
    };
  }

  public async initiatePayout(req: GlobalPayoutRequest): Promise<GlobalPayoutResponse> {
    const endpointMap: Record<GlobalFiatCurrency, string> = {
      GBP: '/v7/gate/payout/bankTransfer/fps',
      EUR: '/v7/gate/payout/bankTransfer/sepa',
      USD: '/v7/gate/payout/bankTransfer/wire',
    };

    const payload = {
      clientOrder: req.reference,
      currency: req.currency,
      amount: Number(req.amount.toFixed(2)),
      description: req.narration || `Kudi ${req.currency} transfer`,
      payee: {
        individual: {
          firstName: req.recipientName.split(' ')[0] || req.recipientName,
          lastName: req.recipientName.split(' ').slice(1).join(' ') || req.recipientName,
        },
      },
      payeeRequisite:
        req.currency === 'GBP'
          ? { sortCode: (req.sortCode || '').replace(/\D/g, ''), accountNumber: req.accountNumber }
          : req.currency === 'EUR'
            ? { iban: (req.iban || '').replace(/\s+/g, ''), bic: req.bic }
            : { routingNumber: req.routingNumber, accountNumber: req.accountNumber, bankName: req.bankName },
    };

    try {
      const data = await this.request<any>('POST', endpointMap[req.currency], payload);
      const st = String(data?.status || '').toLowerCase();
      return {
        reference: req.reference,
        provider: this.id,
        providerReference: data?.orderReference || req.reference,
        status: st === 'settled' || st === 'captured' ? 'success' : st === 'declined' || st === 'rejected' ? 'failed' : 'pending',
        message: data?.status || 'Payout submitted via Clear Junction',
      };
    } catch (err: any) {
      return {
        reference: req.reference,
        provider: this.id,
        status: 'failed',
        message: err?.message || 'Clear Junction payout failed',
      };
    }
  }

  public async checkPayoutStatus(reference: string): Promise<GlobalPayoutResponse> {
    try {
      const data = await this.request<any>('GET', `/v7/gate/status/payout/clientOrder/${encodeURIComponent(reference)}`);
      const st = String(data?.status || '').toLowerCase();
      return {
        reference,
        provider: this.id,
        providerReference: data?.orderReference || reference,
        status: st === 'settled' || st === 'captured' ? 'success' : st === 'declined' || st === 'rejected' ? 'failed' : 'pending',
        message: data?.status,
      };
    } catch (err: any) {
      return {
        reference,
        provider: this.id,
        status: 'pending',
        message: err?.message || 'Could not verify Clear Junction payout status',
      };
    }
  }
}

