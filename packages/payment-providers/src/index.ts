import { PaymentProvider, PaymentProviderId, BankAccountResolution } from '@kudi/types';
import { SquadProvider } from './squad';
import { BachsProvider } from './bachs';
import { isPlaceholderAccountName } from './bankCodes';

export * from './squad';
export * from './bachs';
export * from './bankCodes';
export * from './bridge';
export * from './bvnk';
export * from './clearJunction';
export * from './globalRegistry';

export interface PaymentProviderRegistryConfig {
  squadSecretKey?: string;
  squadBaseUrl?: string;
  bachsSecretKey?: string;
  bachsBaseUrl?: string;
}

export class PaymentProviderRegistry {
  private providers: Map<PaymentProviderId, PaymentProvider> = new Map();
  private activeProviderId: PaymentProviderId = PaymentProviderId.BACHS;
  private failoverOrder: PaymentProviderId[] = [
    PaymentProviderId.SQUAD,
    PaymentProviderId.BACHS
  ];

  constructor(config: PaymentProviderRegistryConfig = {}) {
    this.registerProvider(new SquadProvider(config.squadSecretKey, config.squadBaseUrl));
    this.registerProvider(new BachsProvider(config.bachsSecretKey, config.bachsBaseUrl));
  }

  public registerProvider(provider: PaymentProvider): void {
    this.providers.set(provider.id, provider);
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

  public setFailoverOrder(order: PaymentProviderId[]): void {
    this.failoverOrder = order;
  }

  public getFailoverOrder(): PaymentProviderId[] {
    return this.failoverOrder;
  }

  public async resolveAccountWithFailover(accountNumber: string, bankCode: string): Promise<BankAccountResolution> {
    const errors: string[] = [];
    const providersToTry = [
      this.activeProviderId,
      ...this.failoverOrder.filter((id) => id !== this.activeProviderId)
    ];

    for (const providerId of providersToTry) {
      const provider = this.providers.get(providerId);
      if (!provider) continue;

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

  public async initiateTransferWithFailover(request: import('@kudi/types').TransferRequest): Promise<import('@kudi/types').TransferResponse> {
    const errors: string[] = [];

    // Attempt transfer starting with active provider, then iterate through failover order
    const providersToTry = [
      this.activeProviderId,
      ...this.failoverOrder.filter((id) => id !== this.activeProviderId)
    ];

    for (const providerId of providersToTry) {
      const provider = this.providers.get(providerId);
      if (!provider) continue;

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
