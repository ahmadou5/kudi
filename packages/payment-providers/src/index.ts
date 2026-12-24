import {
  PaymentProvider,
  PaymentProviderId,
  BankAccountResolution,
  TransferRequest,
  TransferResponse
} from '@kudi/types';
import { MonnifyProvider } from './monnify';
import { SquadProvider } from './squad';
import { BachsProvider } from './bachs';
import { isPlaceholderAccountName } from './bankCodes';

export * from './monnify';
export * from './squad';
export * from './bachs';
export * from './bankCodes';
export * from './bridge';
export * from './bvnk';
export * from './clearJunction';
export * from './globalRegistry';

export interface PaymentProviderRegistryConfig {
  monnifyApiKey?: string;
  monnifySecretKey?: string;
  monnifyBaseUrl?: string;
  monnifySourceAccountNumber?: string;
  squadSecretKey?: string;
  squadBaseUrl?: string;
  bachsSecretKey?: string;
  bachsBaseUrl?: string;
  activeProvider?: PaymentProviderId | string;
  failoverOrder?: Array<PaymentProviderId | string>;
  autoFailoverEnabled?: boolean;
}

export interface PaymentProviderStatus {
  id: PaymentProviderId;
  name: string;
  configured: boolean;
  active: boolean;
  failoverPriority: number | null;
}

type ConfigurablePaymentProvider = PaymentProvider & {
  isConfigured?: () => boolean;
};

export class PaymentProviderRegistry {
  private providers: Map<PaymentProviderId, ConfigurablePaymentProvider> = new Map();
  private activeProviderId: PaymentProviderId = PaymentProviderId.BACHS;
  private failoverOrder: PaymentProviderId[] = [
    PaymentProviderId.MONNIFY,
    PaymentProviderId.SQUAD,
    PaymentProviderId.BACHS
  ];
  private autoFailoverEnabled: boolean = true;

  constructor(config: PaymentProviderRegistryConfig = {}) {
    this.registerProvider(
      new MonnifyProvider(
        config.monnifyApiKey,
        config.monnifySecretKey,
        config.monnifyBaseUrl,
        config.monnifySourceAccountNumber
      )
    );
    this.registerProvider(new SquadProvider(config.squadSecretKey, config.squadBaseUrl));
    this.registerProvider(new BachsProvider(config.bachsSecretKey, config.bachsBaseUrl));

    if (config.activeProvider) {
      this.setActiveProvider(config.activeProvider);
    }
    if (Array.isArray(config.failoverOrder) && config.failoverOrder.length > 0) {
      this.setFailoverOrder(config.failoverOrder);
    }
    if (typeof config.autoFailoverEnabled === 'boolean') {
      this.autoFailoverEnabled = config.autoFailoverEnabled;
    }
  }

  public registerProvider(provider: ConfigurablePaymentProvider): void {
    this.providers.set(provider.id, provider);
  }

  private isProviderConfigured(provider: ConfigurablePaymentProvider): boolean {
    if (typeof provider.isConfigured === 'function') {
      return provider.isConfigured();
    }
    return true;
  }

  public getActiveProvider(): PaymentProvider {
    const provider = this.providers.get(this.activeProviderId);
    if (!provider) {
      throw new Error(`Active payment provider ${this.activeProviderId} is not registered.`);
    }
    return provider;
  }

  public getProvider(id: PaymentProviderId): PaymentProvider {
    const provider = this.providers.get(id);
    if (!provider) {
      throw new Error(`Payment provider ${id} is not registered.`);
    }
    return provider;
  }

  public setActiveProvider(id: PaymentProviderId | string): void {
    const normalized = (typeof id === 'string' ? id.toLowerCase() : id) as PaymentProviderId;
    if (!this.providers.has(normalized)) {
      throw new Error(`Cannot set active provider to unregistered id: ${id}`);
    }
    this.activeProviderId = normalized;
  }

  public getActiveProviderId(): PaymentProviderId {
    return this.activeProviderId;
  }

  public setFailoverOrder(order: Array<PaymentProviderId | string>): void {
    const seen = new Set<PaymentProviderId>();
    const normalizedOrder: PaymentProviderId[] = [];

    for (const rawId of order) {
      const normalized = (
        typeof rawId === 'string' ? rawId.toLowerCase() : rawId
      ) as PaymentProviderId;
      if (!this.providers.has(normalized)) {
        throw new Error(`Cannot include unregistered provider in failover order: ${rawId}`);
      }
      if (!seen.has(normalized)) {
        seen.add(normalized);
        normalizedOrder.push(normalized);
      }
    }

    this.failoverOrder = normalizedOrder;
  }

  public getFailoverOrder(): PaymentProviderId[] {
    return [...this.failoverOrder];
  }

  public setAutoFailover(enabled: boolean): void {
    this.autoFailoverEnabled = Boolean(enabled);
  }

  public isAutoFailoverEnabled(): boolean {
    return this.autoFailoverEnabled;
  }

  public getProviderStatus(): PaymentProviderStatus[] {
    return Array.from(this.providers.values()).map((provider) => {
      const failoverIndex = this.failoverOrder.indexOf(provider.id);
      return {
        id: provider.id,
        name: provider.name,
        configured: this.isProviderConfigured(provider),
        active: this.activeProviderId === provider.id,
        failoverPriority: failoverIndex >= 0 ? failoverIndex + 1 : null
      };
    });
  }

  private getExecutionChain(): PaymentProviderId[] {
    if (!this.autoFailoverEnabled) {
      return [this.activeProviderId];
    }
    return [
      this.activeProviderId,
      ...this.failoverOrder.filter((id) => id !== this.activeProviderId)
    ];
  }

  public async resolveAccountWithFailover(
    accountNumber: string,
    bankCode: string
  ): Promise<BankAccountResolution> {
    const errors: string[] = [];
    const providersToTry = this.getExecutionChain();

    for (const providerId of providersToTry) {
      const provider = this.providers.get(providerId);
      if (!provider) continue;

      if (!this.isProviderConfigured(provider)) {
        errors.push(`${provider.name}: not configured`);
        continue;
      }

      try {
        const resolution = await provider.resolveAccount(accountNumber, bankCode);
        if (resolution?.accountName && !isPlaceholderAccountName(resolution.accountName)) {
          return {
            ...resolution,
            accountName: resolution.accountName.trim()
          };
        }
        errors.push(`${provider.name}: returned invalid or empty account name`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${provider.name}: ${msg}`);
      }
    }

    throw new Error(`All payout providers failed to resolve account: ${errors.join(' | ')}`);
  }

  public async initiateTransferWithFailover(request: TransferRequest): Promise<TransferResponse> {
    const errors: string[] = [];
    const providersToTry = this.getExecutionChain();

    for (const providerId of providersToTry) {
      const provider = this.providers.get(providerId);
      if (!provider) continue;

      if (!this.isProviderConfigured(provider)) {
        errors.push(`${provider.name}: not configured`);
        continue;
      }

      try {
        const response = await provider.initiateTransfer(request);
        if (response.status === 'success' || response.status === 'pending') {
          return response;
        }
        errors.push(`${provider.name}: ${response.message || 'Transfer failed'}`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${provider.name}: ${msg}`);
      }
    }

    throw new Error(`All payout providers in failover chain failed: ${errors.join(' | ')}`);
  }
}
