import {
  GlobalFiatCurrency,
  GlobalFiatProvider,
  GlobalFiatProviderId,
  GlobalPayoutRequest,
  GlobalPayoutResponse,
  GlobalVirtualAccountDetails,
  GlobalVirtualAccountRequest,
} from '@kudi/types';
import { PROVIDER_REQUEST_TIMEOUT_MS, isRealCredential } from './bankCodes';

const BRIDGE_BASE_URL_LIVE = 'https://api.bridge.xyz';
const BRIDGE_BASE_URL_SANDBOX = 'https://api.sandbox.bridge.xyz';

const BRIDGE_SUCCESS_STATUSES = new Set(['payment_processed', 'completed']);
const BRIDGE_FAILED_STATUSES = new Set([
  'returned',
  'failed',
  'canceled',
  'cancelled',
  'refunded',
  'error',
]);

export interface BridgeProviderOptions {
  destinationWalletAddress?: string;
  destinationPaymentRail?: string;
  defaultCustomerId?: string;
}

export type BridgeVirtualAccountRequest = GlobalVirtualAccountRequest & {
  customerId?: string;
};

export type BridgePayoutRequest = GlobalPayoutRequest & {
  customerId?: string;
  externalAccountId?: string;
  userId?: string;
  email?: string;
};

export function mapBridgeTransferStatus(rawState: unknown): 'success' | 'failed' | 'pending' {
  const normalized = String(rawState ?? '').trim().toLowerCase();
  if (BRIDGE_SUCCESS_STATUSES.has(normalized)) return 'success';
  if (BRIDGE_FAILED_STATUSES.has(normalized)) return 'failed';
  return 'pending';
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = (fullName || 'Kudi User').trim().split(/\s+/).filter(Boolean);
  const firstName = parts[0] || 'Kudi';
  const lastName = parts.slice(1).join(' ') || 'User';
  return { firstName, lastName };
}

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
  private readonly destinationWalletAddress: string;
  private readonly destinationPaymentRail: string;
  private readonly defaultCustomerId: string;
  private readonly customerIdCache = new Map<string, string>();

  constructor(apiKey?: string, baseUrl?: string, options: BridgeProviderOptions = {}) {
    this.apiKey = (apiKey || process.env.BRIDGE_API_KEY || '').trim();
    const defaultBaseUrl =
      process.env.NODE_ENV === 'production' ? BRIDGE_BASE_URL_LIVE : BRIDGE_BASE_URL_SANDBOX;
    this.baseUrl = (baseUrl || process.env.BRIDGE_BASE_URL || defaultBaseUrl).replace(/\/$/, '');
    this.destinationWalletAddress = (
      options.destinationWalletAddress ||
      process.env.BRIDGE_DESTINATION_WALLET_ADDRESS ||
      process.env.KUDI_TREASURY_SOLANA_ADDRESS ||
      ''
    ).trim();
    this.destinationPaymentRail = (
      options.destinationPaymentRail ||
      process.env.BRIDGE_DESTINATION_PAYMENT_RAIL ||
      'solana'
    )
      .trim()
      .toLowerCase();
    this.defaultCustomerId = (
      options.defaultCustomerId ||
      process.env.BRIDGE_CUSTOMER_ID ||
      ''
    ).trim();
  }

  public isConfigured(): boolean {
    return isRealCredential(this.apiKey);
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    idempotencyKey?: string
  ): Promise<T> {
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
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS),
    });

    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      throw new Error(json?.message || json?.error || `Bridge HTTP ${res.status}`);
    }
    return json as T;
  }

  /**
   * Resolves a Bridge customer UUID for a Kudi user by checking the cache,
   * querying Bridge by email, or creating an individual Bridge customer.
   */
  public async ensureCustomer(params: {
    userId: string;
    fullName: string;
    email: string;
  }): Promise<string> {
    const emailKey = (params.email || '').trim().toLowerCase();
    const cached =
      this.customerIdCache.get(params.userId) ||
      (emailKey ? this.customerIdCache.get(`email:${emailKey}`) : undefined);
    if (cached) return cached;

    if (emailKey) {
      try {
        const lookup = await this.request<any>(
          'GET',
          `/v0/customers?email=${encodeURIComponent(emailKey)}`
        );
        const list: any[] = Array.isArray(lookup)
          ? lookup
          : Array.isArray(lookup?.data)
            ? lookup.data
            : [];
        const match =
          list.find((c) => String(c?.email || '').toLowerCase() === emailKey) || list[0];
        if (match?.id) {
          this.customerIdCache.set(params.userId, String(match.id));
          this.customerIdCache.set(`email:${emailKey}`, String(match.id));
          return String(match.id);
        }
      } catch {
        // Proceed to create customer when lookup is unavailable or returns 404
      }
    }

    const { firstName, lastName } = splitName(params.fullName);
    const created = await this.request<any>(
      'POST',
      '/v0/customers',
      {
        type: 'individual',
        first_name: firstName,
        last_name: lastName,
        email: params.email,
      },
      `kudi-cust-${params.userId}`
    );

    const customerId = created?.id ? String(created.id) : '';
    if (!customerId) {
      throw new Error('Bridge customer provisioning returned no customer id');
    }

    this.customerIdCache.set(params.userId, customerId);
    if (emailKey) {
      this.customerIdCache.set(`email:${emailKey}`, customerId);
    }
    return customerId;
  }

  public async provisionVirtualAccount(
    req: BridgeVirtualAccountRequest
  ): Promise<GlobalVirtualAccountDetails> {
    if (!this.supportedCurrencies.includes(req.currency)) {
      throw new Error(`Bridge does not support ${req.currency} virtual accounts.`);
    }

    const customerId =
      req.customerId?.trim() ||
      (await this.ensureCustomer({
        userId: req.userId,
        fullName: req.fullName,
        email: req.email,
      }));

    const currencyLower = req.currency.toLowerCase();
    const destination: Record<string, unknown> = {
      currency: 'usdc',
      payment_rail: this.destinationPaymentRail,
      ...(this.destinationWalletAddress ? { address: this.destinationWalletAddress } : {}),
    };

    const payload = {
      source: { currency: currencyLower },
      destination,
      developer_fee_percent: '0.0',
    };

    const data = await this.request<any>(
      'POST',
      `/v0/customers/${encodeURIComponent(customerId)}/virtual_accounts`,
      payload,
      `kudi-va-${customerId}-${req.currency}`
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
      bankAddress: instructions.bank_address || undefined,
      externalAccountId: data?.id,
      metadata: {
        bridgeCustomerId: customerId,
        virtualAccountId: data?.id,
        destinationPaymentRail: this.destinationPaymentRail,
      },
    };
  }

  private async createExternalAccount(
    customerId: string,
    req: BridgePayoutRequest
  ): Promise<string> {
    const isEur = req.currency === 'EUR';
    const cleanIban = (req.iban || '').replace(/\s+/g, '').toUpperCase();
    const externalAccountPayload = isEur
      ? {
          currency: 'eur',
          account_type: 'iban',
          bank_name: req.bankName || 'Recipient Bank',
          account_owner_name: req.recipientName,
          iban: {
            account_number: cleanIban,
            ...(req.bic ? { bic: req.bic.trim().toUpperCase() } : {}),
            country: cleanIban.slice(0, 2) || 'DE',
          },
        }
      : {
          currency: 'usd',
          account_type: 'us',
          bank_name: req.bankName || 'Recipient Bank',
          account_owner_name: req.recipientName,
          account: {
            routing_number: (req.routingNumber || '').replace(/\D/g, ''),
            account_number: (req.accountNumber || '').replace(/\D/g, ''),
            checking_or_savings: req.accountType || 'checking',
          },
        };

    const created = await this.request<any>(
      'POST',
      `/v0/customers/${encodeURIComponent(customerId)}/external_accounts`,
      externalAccountPayload,
      `kudi-ext-${req.reference}`
    );

    const externalAccountId = created?.id ? String(created.id) : '';
    if (!externalAccountId) {
      throw new Error('Bridge external account creation returned no external_account_id');
    }
    return externalAccountId;
  }

  public async initiatePayout(req: BridgePayoutRequest): Promise<GlobalPayoutResponse> {
    if (!this.supportedCurrencies.includes(req.currency)) {
      return {
        reference: req.reference,
        status: 'failed',
        provider: this.id,
        message: `Bridge does not support ${req.currency} payouts.`,
      };
    }

    try {
      let customerId = req.customerId?.trim() || this.defaultCustomerId;
      if (!customerId && req.userId && req.email) {
        customerId = await this.ensureCustomer({
          userId: req.userId,
          fullName: req.recipientName,
          email: req.email,
        });
      }

      if (!customerId) {
        return {
          reference: req.reference,
          provider: this.id,
          status: 'failed',
          message:
            'Bridge customerId (BRIDGE_CUSTOMER_ID) is required to create an external account and initiate payout.',
        };
      }

      const externalAccountId =
        req.externalAccountId?.trim() || (await this.createExternalAccount(customerId, req));

      const isEur = req.currency === 'EUR';
      const payload = {
        amount: req.amount.toFixed(2),
        on_behalf_of: customerId,
        source: {
          payment_rail: this.destinationPaymentRail,
          currency: 'usdc',
          ...(this.destinationWalletAddress ? { from_address: this.destinationWalletAddress } : {}),
        },
        destination: {
          payment_rail: isEur ? 'sepa' : 'ach',
          currency: req.currency.toLowerCase(),
          external_account_id: externalAccountId,
          wire_message: req.narration || `Kudi ${req.currency} transfer`,
        },
      };

      const data = await this.request<any>('POST', '/v0/transfers', payload, req.reference);
      return {
        reference: req.reference,
        provider: this.id,
        providerReference: data?.id || req.reference,
        status: mapBridgeTransferStatus(data?.state),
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

  public async checkPayoutStatus(providerReference: string): Promise<GlobalPayoutResponse> {
    try {
      const data = await this.request<any>(
        'GET',
        `/v0/transfers/${encodeURIComponent(providerReference)}`
      );
      return {
        reference: providerReference,
        provider: this.id,
        providerReference: data?.id || providerReference,
        status: mapBridgeTransferStatus(data?.state),
        message: data?.state,
      };
    } catch (err: any) {
      return {
        reference: providerReference,
        provider: this.id,
        providerReference,
        status: 'pending',
        message: err?.message || 'Could not verify Bridge transfer status',
      };
    }
  }
}
