/**
 * provider-privy - Privy Server Wallet REST API integration
 *
 * Manages embedded/server wallet creation via Privy's `/v1/wallets` REST API,
 * key quorum authorization options, and identity claim extraction.
 */

export type PrivyChainType = 'solana' | 'ethereum' | 'stellar';

const SUPPORTED_CHAIN_TYPES: ReadonlySet<PrivyChainType> = new Set([
  'ethereum',
  'solana',
  'stellar'
]);

export interface PrivyClientOptions {
  appID: string;
  appSecret: string;
}

export interface PrivyWalletResult {
  walletId: string;
  address: string;
  chainType: PrivyChainType;
  publicKey?: string;
}

export interface IdentityClaims {
  walletCredentials(chainType: PrivyChainType): {
    privateKey: string;
    publicKey: string;
  };
}

export class PrivyClient {
  private appID: string;
  private appSecret: string;

  constructor(options: PrivyClientOptions) {
    this.appID = (options.appID || '').trim().replace(/^['"]|['"]$/g, '');
    this.appSecret = (options.appSecret || '').trim().replace(/^['"]|['"]$/g, '');
  }

  /**
   * Create a server-managed wallet via Privy Server Wallet REST API
   * (`POST https://api.privy.io/v1/wallets`).
   *
   * Supports `'ethereum' | 'solana' | 'stellar'`. Fails closed if Privy
   * credentials are missing or the API request fails — never synthesizes
   * fake addresses or private keys.
   */
  public async createEmbeddedWallet(
    chainType: PrivyChainType,
    _userId?: string
  ): Promise<PrivyWalletResult> {
    if (!this.appID || !this.appSecret) {
      throw new Error(
        '[PrivyClient] Missing PRIVY_APP_ID / PRIVY_APP_SECRET credentials; cannot create wallet.'
      );
    }

    if (!SUPPORTED_CHAIN_TYPES.has(chainType)) {
      throw new Error(
        `[PrivyClient] Unsupported Privy chainType "${String(chainType)}". Expected ethereum, solana, or stellar.`
      );
    }

    const basicAuth = Buffer.from(`${this.appID}:${this.appSecret}`).toString('base64');
    const res = await fetch('https://api.privy.io/v1/wallets', {
      method: 'POST',
      headers: {
        'privy-app-id': this.appID,
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ chain_type: chainType }),
      signal: AbortSignal.timeout(15_000)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `[PrivyClient] Privy Server Wallet API error (${res.status}): ${errText.slice(0, 300)}`
      );
    }

    const json = (await res.json()) as {
      id?: string;
      address?: string;
      public_key?: string;
      data?: {
        id?: string;
        address?: string;
        public_key?: string;
      };
    };

    const walletId = json.id ?? json.data?.id;
    const address = json.address ?? json.data?.address;
    const publicKey = json.public_key ?? json.data?.public_key;

    if (!walletId || !address) {
      throw new Error(
        `[PrivyClient] Privy Server Wallet API response missing id or address: ${JSON.stringify(json).slice(0, 300)}`
      );
    }

    return {
      walletId,
      address,
      chainType,
      ...(publicKey ? { publicKey } : {})
    };
  }

  /**
   * Extract wallet credentials from identity claims using pila's pattern.
   * IdentityClaims.WalletCredentials(chainType) returns the key pair for signing.
   */
  public extractWalletCredentials(
    claims: IdentityClaims,
    chainType: PrivyChainType
  ): {
    privateKey: string;
    publicKey: string;
  } {
    return claims.walletCredentials(chainType);
  }

  /**
   * RPC auth opts per pila's rpcAuthOpts pattern.
   * Ensures authorization context for all Privy RPC requests.
   *
   * Reads live values from the environment (pila pattern):
   * - PRIVY_AUTHORIZATION_PRIVATE_KEY_B64: base64 authorization private key
   * - PRIVY_WALLET_OWNER_KEY_QUORUM_ID (fallback PRIVY_AUTHORIZATION_KEY_ID): key quorum id
   * - PRIVY_VERIFICATION_KEY_PEM: verification key PEM for JWT verification
   */
  public rpcAuthOpts(): {
    appID: string;
    authorizationPrivateKeyB64: string;
    keyQuorumID: string;
    verificationKeyPem: string;
  } {
    const authorizationPrivateKeyB64 = process.env.PRIVY_AUTHORIZATION_PRIVATE_KEY_B64 ?? '';
    const keyQuorumID =
      process.env.PRIVY_WALLET_OWNER_KEY_QUORUM_ID ?? process.env.PRIVY_AUTHORIZATION_KEY_ID ?? '';
    const verificationKeyPem = process.env.PRIVY_VERIFICATION_KEY_PEM ?? '';

    const missing: string[] = [];
    if (!authorizationPrivateKeyB64) missing.push('PRIVY_AUTHORIZATION_PRIVATE_KEY_B64');
    if (!keyQuorumID) missing.push('PRIVY_WALLET_OWNER_KEY_QUORUM_ID');
    if (!verificationKeyPem) missing.push('PRIVY_VERIFICATION_KEY_PEM');

    if (missing.length > 0) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error(
          `Privy rpcAuthOpts misconfigured: missing ${missing.join(', ')}. ` +
            `Set them in the environment per pila's pattern before starting.`
        );
      }
      console.warn(`[PrivyClient] Missing env vars for rpcAuthOpts: ${missing.join(', ')}`);
    }

    return {
      appID: this.appID,
      authorizationPrivateKeyB64,
      keyQuorumID,
      verificationKeyPem
    };
  }
}

