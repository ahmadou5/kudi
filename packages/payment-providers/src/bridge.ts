import {
  GlobalFiatCurrency,
  GlobalFiatProvider,
  GlobalFiatProviderId,
  GlobalPayoutRequest,
  GlobalPayoutResponse,
  GlobalVirtualAccountDetails,
  GlobalVirtualAccountRequest,
} from '@kudi/types';

const BRIDGE_DEFAULT_BASE_URL = 'https://api.bridge.xyz';

/**
 * Bridge (by Stripe) Global Fiat Provider
 * Supports USD (ACH / Fedwire) and EUR (SEPA) virtual accounts & payouts.
 * Docs: https://apidocs.bridge.xyz
 */
export class BridgeProvider implements GlobalFiatProvider {
  public readonly id = GlobalFiatProviderId.BRIDGE;
  public readonly name = 'Bridge (Stripe)';
  public readonly supportedCurrencies: GlobalFiatCurrency[] = ['USD', 'EUR'];

  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(apiKey?: string, baseUrl?: string) {
    this.apiKey = (apiKey || process.env.BRIDGE_API_KEY || '').trim();
    this.baseUrl = (baseUrl || process.env.BRIDGE_BASE_URL || BRIDGE_DEFAULT_BASE_URL).replace(/\/$/, '');
  }

  public isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  private async request<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
    if (!this.isConfigured()) {
      throw new Error('Bridge API key (BRIDGE_API_KEY) is not configured.');
    }

    const headers: Record<string, string> = {
      'Api-Key': this.apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (idempotencyKey) {
      headers['Idempotency-Key'] = idempotencyKey;
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      throw new Error(json?.message || json?.error || `Bridge HTTP ${res.status}`);
    }
    return json as T;
  }

  public async provisionVirtualAccount(req: GlobalVirtualAccountRequest): Promise<GlobalVirtualAccountDetails> {
    if (!this.supportedCurrencies.includes(req.currency)) {
      throw new Error(`Bridge does not support ${req.currency} virtual accounts.`);
    }

    const currencyLower = req.currency.toLowerCase();
    const payload = {
      source: { currency: currencyLower },
      destination: {
        currency: 'usdc',
        payment_rail: 'solana',
      },
      developer_fee_percent: '0.0',
    };

    const data = await this.request<any>(
      'POST',
      `/v0/customers/${encodeURIComponent(req.userId)}/virtual_accounts`,
      payload,
      `kudi-va-${req.userId}-${req.currency}`
    );

    const instructions = data?.source_deposit_instructions || {};
    const isEur = req.currency === 'EUR';

    return {
      provider: this.id,
      currency: req.currency,
      accountNumber: isEur
        ? instructions.iban || data?.id || ''
        : instructions.bank_account_number || data?.id || '',
      accountName: instructions.bank_beneficiary_name || req.fullName,
      bankName: instructions.bank_name || (isEur ? 'Bridge SEPA Bank' : 'Lead Bank'),
      bankCode: instructions.bank_routing_number || instructions.bic || 'BRIDGE',
      railLabel: isEur ? 'SEPA' : 'ACH / Wire',
      routingNumber: instructions.bank_routing_number || undefined,
      iban: instructions.iban || undefined,
      bic: instructions.bic || undefined,
      externalAccountId: data?.id,
    };
  }

  public async initiatePayout(req: GlobalPayoutRequest): Promise<GlobalPayoutResponse> {
    if (!this.supportedCurrencies.includes(req.currency)) {
      return {
        reference: req.reference,
        status: 'failed',
        provider: this.id,
        message: `Bridge does not support ${req.currency} payouts.`,
      };
    }

    const isEur = req.currency === 'EUR';
    const payload = {
      amount: req.amount.toFixed(2),
      source: {
        payment_rail: 'solana',
        currency: 'usdc',
      },
      destination: {
        payment_rail: isEur ? 'sepa' : 'ach',
        currency: req.currency.toLowerCase(),
        account_owner_name: req.recipientName,
        ...(isEur
          ? { iban: req.iban, bic: req.bic }
          : {
              routing_number: req.routingNumber,
              account_number: req.accountNumber,
              checking_or_savings: req.accountType || 'checking',
            }),
        wire_message: req.narration || `Kudi ${req.currency} transfer`,
      },
    };

    try {
      const data = await this.request<any>('POST', '/v0/transfers', payload, req.reference);
      const state = String(data?.state || '').toLowerCase();
      return {
        reference: req.reference,
        provider: this.id,
        providerReference: data?.id || req.reference,
        status: state === 'payment_processed' ? 'success' : state === 'failed' || state === 'returned' ? 'failed' : 'pending',
        message: data?.state || 'Transfer submitted via Bridge',
      };
    } catch (err: any) {
      return {
        reference: req.reference,
        provider: this.id,
        status: 'failed',
        message: err?.message || 'Bridge payout failed',
      };
    }
  }

  public async checkPayoutStatus(reference: string): Promise<GlobalPayoutResponse> {
    try {
      const data = await this.request<any>('GET', `/v0/transfers/${encodeURIComponent(reference)}`);
      const state = String(data?.state || '').toLowerCase();
      return {
        reference,
        provider: this.id,
        providerReference: data?.id || reference,
        status: state === 'payment_processed' ? 'success' : state === 'failed' || state === 'returned' ? 'failed' : 'pending',
        message: data?.state,
      };
    } catch (err: any) {
      return {
        reference,
        provider: this.id,
        status: 'pending',
        message: err?.message || 'Could not verify Bridge transfer status',
      };
    }
  }
}

