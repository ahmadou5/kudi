import {
  GlobalFiatCurrency,
  GlobalFiatProvider,
  GlobalFiatProviderId,
  GlobalPayoutRequest,
  GlobalPayoutResponse,
  GlobalVirtualAccountDetails,
  GlobalVirtualAccountRequest,
} from '@kudi/types';
import { BridgeProvider } from './bridge';
import { BvnkProvider } from './bvnk';
import { ClearJunctionProvider } from './clearJunction';

export interface GlobalFiatProviderRegistryConfig {
  bridgeApiKey?: string;
  bridgeBaseUrl?: string;
  bridgeDestinationWalletAddress?: string;
  bridgeDestinationPaymentRail?: string;
  bridgeCustomerId?: string;
  bvnkApiKey?: string;
  bvnkApiSecret?: string;
  bvnkBaseUrl?: string;
  bvnkMerchantId?: string;
  clearJunctionApiKey?: string;
  clearJunctionApiPassword?: string;
  clearJunctionBaseUrl?: string;
  activeProviders?: Partial<Record<GlobalFiatCurrency, GlobalFiatProviderId>>;
}

export class GlobalFiatProviderRegistry {
  private providers: Map<GlobalFiatProviderId, GlobalFiatProvider> = new Map();
  private activeByCurrency: Record<GlobalFiatCurrency, GlobalFiatProviderId> = {
    USD: GlobalFiatProviderId.BRIDGE,
    GBP: GlobalFiatProviderId.CLEAR_JUNCTION,
    EUR: GlobalFiatProviderId.CLEAR_JUNCTION,
  };
  private failoverByCurrency: Record<GlobalFiatCurrency, GlobalFiatProviderId[]> = {
    USD: [GlobalFiatProviderId.BRIDGE, GlobalFiatProviderId.BVNK, GlobalFiatProviderId.CLEAR_JUNCTION],
    GBP: [GlobalFiatProviderId.CLEAR_JUNCTION, GlobalFiatProviderId.BVNK],
    EUR: [GlobalFiatProviderId.CLEAR_JUNCTION, GlobalFiatProviderId.BRIDGE, GlobalFiatProviderId.BVNK],
  };

  constructor(config: GlobalFiatProviderRegistryConfig = {}) {
    this.registerProvider(
      new BridgeProvider(config.bridgeApiKey, config.bridgeBaseUrl, {
        destinationWalletAddress: config.bridgeDestinationWalletAddress,
        destinationPaymentRail: config.bridgeDestinationPaymentRail,
        defaultCustomerId: config.bridgeCustomerId,
      })
    );
    this.registerProvider(
      new BvnkProvider(config.bvnkApiKey, config.bvnkApiSecret, config.bvnkBaseUrl, config.bvnkMerchantId)
    );
    this.registerProvider(
      new ClearJunctionProvider(config.clearJunctionApiKey, config.clearJunctionApiPassword, config.clearJunctionBaseUrl)
    );

    if (config.activeProviders) {
      for (const currency of ['USD', 'GBP', 'EUR'] as GlobalFiatCurrency[]) {
        const candidate = config.activeProviders[currency];
        if (candidate && this.providers.has(candidate)) {
          const prov = this.providers.get(candidate)!;
          if (prov.supportedCurrencies.includes(currency)) {
            this.activeByCurrency[currency] = candidate;
          }
        }
      }
    }
  }

  public registerProvider(provider: GlobalFiatProvider): void {
    this.providers.set(provider.id, provider);
  }

  public getProvider(id: GlobalFiatProviderId): GlobalFiatProvider {
    const provider = this.providers.get(id);
    if (!provider) {
      throw new Error(`Global fiat provider ${id} is not registered.`);
    }
    return provider;
  }

  public getActiveProviderId(currency: GlobalFiatCurrency): GlobalFiatProviderId {
    return this.activeByCurrency[currency];
  }

  public getActiveProvider(currency: GlobalFiatCurrency): GlobalFiatProvider {
    return this.getProvider(this.activeByCurrency[currency]);
  }

  public setActiveProvider(currency: GlobalFiatCurrency, id: GlobalFiatProviderId | string): void {
    const normalized = (typeof id === 'string' ? id.toLowerCase() : id) as GlobalFiatProviderId;
    const provider = this.providers.get(normalized);
    if (!provider) {
      throw new Error(`Unknown global fiat provider: ${id}`);
    }
    if (!provider.supportedCurrencies.includes(currency)) {
      throw new Error(`${provider.name} does not support ${currency}.`);
    }
    this.activeByCurrency[currency] = normalized;
  }

  public getActiveMap(): Record<GlobalFiatCurrency, GlobalFiatProviderId> {
    return { ...this.activeByCurrency };
  }

  public listProviderSummaries() {
    return Array.from(this.providers.values()).map((p) => ({
      id: p.id,
      name: p.name,
      supportedCurrencies: p.supportedCurrencies,
      configured: p.isConfigured(),
      activeFor: (['USD', 'GBP', 'EUR'] as GlobalFiatCurrency[]).filter(
        (c) => this.activeByCurrency[c] === p.id
      ),
    }));
  }

  private orderedProvidersFor(currency: GlobalFiatCurrency): GlobalFiatProvider[] {
    const primary = this.activeByCurrency[currency];
    const order = [primary, ...this.failoverByCurrency[currency].filter((id) => id !== primary)];
    return order
      .map((id) => this.providers.get(id))
      .filter((p): p is GlobalFiatProvider => Boolean(p && p.supportedCurrencies.includes(currency)));
  }

  public async provisionVirtualAccountWithFailover(
    request: GlobalVirtualAccountRequest
  ): Promise<GlobalVirtualAccountDetails> {
    const providers = this.orderedProvidersFor(request.currency);
    const errors: string[] = [];

    for (const provider of providers) {
      if (!provider.isConfigured()) {
        errors.push(`${provider.name}: not configured`);
        continue;
      }
      try {
        return await provider.provisionVirtualAccount(request);
      } catch (err: any) {
        errors.push(`${provider.name}: ${err?.message || String(err)}`);
      }
    }

    throw new Error(
      `No configured ${request.currency} banking provider succeeded (${errors.join(' | ')}). Configure Bridge, BVNK, or Clear Junction API keys in Admin/Env.`
    );
  }

  public async initiatePayoutWithFailover(request: GlobalPayoutRequest): Promise<GlobalPayoutResponse> {
    const providers = this.orderedProvidersFor(request.currency);
    const errors: string[] = [];

    for (const provider of providers) {
      if (!provider.isConfigured()) {
        errors.push(`${provider.name}: not configured`);
        continue;
      }
      try {
        const res = await provider.initiatePayout(request);
        if (res.status !== 'failed') {
          return res;
        }
        errors.push(`${provider.name}: ${res.message || 'failed'}`);
      } catch (err: any) {
        errors.push(`${provider.name}: ${err?.message || String(err)}`);
      }
    }

    return {
      reference: request.reference,
      provider: this.activeByCurrency[request.currency],
      status: 'failed',
      message: `No configured ${request.currency} payout provider succeeded (${errors.join(' | ')}).`,
    };
  }
}

