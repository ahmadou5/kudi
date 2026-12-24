import { KudiSDK } from '@kudi/sdk';

const PRODUCTION_API_URL = 'https://api.usekudi.fun';

function getApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (envUrl) {
    const normalized = envUrl.startsWith('hhttps://')
      ? envUrl.replace('hhttps://', 'https://')
      : envUrl;
    return normalized.replace(/\/+$/, '');
  }
  return PRODUCTION_API_URL;
}

export const API_BASE_URL = getApiBaseUrl();
console.log('[Kudi SDK] Target API_BASE_URL:', API_BASE_URL);

// Export single shared SDK instance across the app
export const sdk = new KudiSDK({
  baseUrl: API_BASE_URL
});

export interface ApiFetchAuthBridge {
  getAccessToken: () => string | null;
  getRefreshToken: () => string | null;
  onTokenRefreshed: (accessToken: string) => void;
  onAuthExpired: () => void;
}

let authBridge: ApiFetchAuthBridge | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function configureApiAuthBridge(bridge: ApiFetchAuthBridge) {
  authBridge = bridge;
}

async function refreshAccessTokenOnce(): Promise<string | null> {
  const refreshToken = authBridge?.getRefreshToken();
  if (!refreshToken) return null;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          authBridge?.onAuthExpired();
        }
        return null;
      }

      const json = await res.json().catch(() => null);
      const nextToken =
        typeof json?.data?.accessToken === 'string' && json.data.accessToken.trim()
          ? json.data.accessToken.trim()
          : null;

      if (!nextToken) return null;

      sdk.setAuthToken(nextToken);
      authBridge?.onTokenRefreshed(nextToken);
      return nextToken;
    } catch (err) {
      console.warn('[authorizedApiFetch] Token refresh failed:', (err as Error)?.message || err);
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/**
 * Authenticated fetch wrapper for endpoints called directly from the mobile app
 * (e.g. /api/v1/convert, /api/v1/payout/global, /api/v1/users/:id/virtual-accounts/global,
 * /api/v1/support/*). Automatically attaches the stored JWT and retries once after
 * refreshing the access token on 401 responses.
 */
export async function authorizedApiFetch(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const url = /^https?:\/\//i.test(path)
    ? path
    : `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;

  const buildHeaders = (token: string | null): Record<string, string> => {
    const incoming = init.headers;
    const base: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (incoming) {
      if (incoming instanceof Headers) {
        incoming.forEach((value, key) => {
          base[key] = value;
        });
      } else if (Array.isArray(incoming)) {
        for (const [key, value] of incoming) {
          base[key] = value;
        }
      } else {
        Object.assign(base, incoming);
      }
    }
    if (token) {
      base.Authorization = `Bearer ${token}`;
    }
    return base;
  };

  const initialToken = authBridge?.getAccessToken() ?? null;
  const firstResponse = await fetch(url, {
    ...init,
    headers: buildHeaders(initialToken),
  });

  if (firstResponse.status !== 401 || !authBridge?.getRefreshToken()) {
    return firstResponse;
  }

  const freshToken = await refreshAccessTokenOnce();
  if (!freshToken) {
    return firstResponse;
  }

  try {
    (firstResponse as any).body?.cancel?.();
  } catch {
    // Best-effort cleanup of superseded 401 response body
  }

  return fetch(url, {
    ...init,
    headers: buildHeaders(freshToken),
  });
}
