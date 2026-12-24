import {
  apiResponseSchema,
  apiRoutes,
  type ApiResponse,
  type AuthenticatePrivyRequest,
  type AuthResponseData,
  type BalanceResponseData,
  type CashoutRequest,
  type CashoutResponseData,
  type ConvertRequest,
  type ConvertResponseData,
  type CreateSupportTicketRequest,
  type CryptoStatusResponseData,
  type KycSessionData,
  type KycSessionStatusData,
  type LoginRequest,
  type LoginResponseData,
  type MaintenanceConfig,
  type NotificationsResponseData,
  type OverrideRateRequest,
  type PayBillRequest,
  type ProvisionGlobalVirtualAccountResponseData,
  type PublicChainsResponseData,
  type ReferralOverviewData,
  type ReplySupportTicketResponseData,
  type ResolveAccountRequest,
  type ResolveAccountResponseData,
  type SendCryptoResponseData,
  type SetActivePaymentProviderRequest,
  type SetMaintenanceConfigRequest,
  type SpendGlobalBankRequest,
  type SpendGlobalBankResponseData,
  type SpendOnChainRequest,
  type SpendToBankRequest,
  type SpendToUserRequest,
  type StartKycSessionRequest,
  type SupportTicketResponseData,
  type SupportTicketsResponseData,
  type TransactionsResponseData,
  type UpdateUserProfileRequest,
  type VerifyKycIdRequest,
  type VirtualAccountsResponseData
} from '@kudi/api-contracts';
import type { GlobalFiatCurrency } from '@kudi/types';

export interface KudiClientConfig {
  baseUrl: string;
}

export interface KudiAuthHandlers {
  onTokenRefreshed?: (accessToken: string) => void;
  onAuthExpired?: () => void;
}

export class KudiSDK {
  private baseUrl: string;
  private authToken: string | null = null;
  private refreshTokenValue: string | null = null;
  private authHandlers: KudiAuthHandlers = {};
  private refreshInFlight: Promise<boolean> | null = null;

  constructor(config: KudiClientConfig = { baseUrl: 'https://api.usekudi.fun' }) {
    let cleanUrl = (config?.baseUrl || '').trim().replace(/\/$/, '');
    if (cleanUrl.startsWith('hhttps://')) {
      cleanUrl = cleanUrl.replace('hhttps://', 'https://');
    }
    this.baseUrl = cleanUrl;
  }

  setAuthToken(token: string | null) {
    this.authToken = token;
  }

  setRefreshToken(token: string | null) {
    this.refreshTokenValue = token;
  }

  setAuthHandlers(handlers: KudiAuthHandlers) {
    this.authHandlers = handlers;
  }

  private handleAuthExpired() {
    this.authToken = null;
    this.refreshTokenValue = null;
    this.authHandlers.onAuthExpired?.();
  }

  /**
   * Exchange the stored refresh token for a fresh access token.
   * Deduped: concurrent 401s share a single refresh request.
   * Returns false without expiring the session on network failure.
   */
  private refreshAccessToken(): Promise<boolean> {
    if (!this.refreshTokenValue) return Promise.resolve(false);
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = (async () => {
      try {
        const res = await fetch(`${this.baseUrl}${apiRoutes.auth.refresh}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: this.refreshTokenValue })
        });
        if (!res.ok) {
          this.handleAuthExpired();
          return false;
        }
        const parsed = apiResponseSchema.parse(await res.json());
        const accessToken = (parsed.data as { accessToken?: string } | undefined)?.accessToken;
        if (!accessToken) return false;
        this.authToken = accessToken;
        this.authHandlers.onTokenRefreshed?.(accessToken);
        return true;
      } catch (err) {
        console.warn('[Kudi SDK] Token refresh failed:', (err as Error)?.message || err);
        return false;
      } finally {
        this.refreshInFlight = null;
      }
    })();

    return this.refreshInFlight;
  }

  private normalizeHeaders(input?: HeadersInit): Record<string, string> {
    const out: Record<string, string> = {};
    if (!input) return out;
    if (input instanceof Headers) {
      input.forEach((value, key) => {
        out[key] = value;
      });
      return out;
    }
    if (Array.isArray(input)) {
      for (const [key, value] of input) {
        out[key] = value;
      }
      return out;
    }
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined) {
        out[key] = String(value);
      }
    }
    return out;
  }

  private buildRequestHeaders(
    initHeaders: HeadersInit | undefined,
    opts: { skipAuth?: boolean; isRetry?: boolean }
  ): Record<string, string> {
    const callerHeaders = this.normalizeHeaders(initHeaders);
    const merged: Record<string, string> = {};

    let hasContentType = false;
    let hasCallerAuth = false;

    for (const [key, value] of Object.entries(callerHeaders)) {
      const lower = key.toLowerCase();
      if (lower === 'content-type') {
        hasContentType = true;
      }
      if (lower === 'authorization') {
        if (opts.skipAuth || opts.isRetry) {
          continue;
        }
        hasCallerAuth = true;
      }
      merged[key] = value;
    }

    if (!hasContentType) {
      merged['Content-Type'] = 'application/json';
    }

    if (!opts.skipAuth && this.authToken && (!hasCallerAuth || opts.isRetry)) {
      merged['Authorization'] = `Bearer ${this.authToken}`;
    }

    return merged;
  }

  /**
   * All requests go through here: caller `init.headers` are merged with default
   * JSON + auth headers on every attempt so a refreshed token is picked up, and
   * a 401 transparently triggers one refresh + retry before the response is
   * handed back to the caller.
   */
  private async send(
    path: string,
    init: RequestInit = {},
    opts: { skipRefresh?: boolean; skipAuth?: boolean } = {}
  ): Promise<Response> {
    const url = `${this.baseUrl}${path}`;
    const attempt = (isRetry: boolean): Promise<Response> =>
      fetch(url, {
        ...init,
        headers: this.buildRequestHeaders(init.headers, {
          skipAuth: opts.skipAuth,
          isRetry
        })
      });

    const res = await attempt(false);
    if (res.status !== 401 || opts.skipRefresh || !this.refreshTokenValue) {
      return res;
    }

    const refreshed = await this.refreshAccessToken();
    if (!refreshed) return res;

    try {
      (res as any).body?.cancel?.();
    } catch {
      // Discarding the superseded 401 body is best-effort
    }
    return attempt(true);
  }

  private getHeaders(customHeaders: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...customHeaders
    };
    if (this.authToken) {
      headers['Authorization'] = `Bearer ${this.authToken}`;
    }
    return headers;
  }

  private async parseJson<T = any>(res: Response): Promise<ApiResponse<T>> {
    const payload = await res.json();
    return apiResponseSchema.parse(payload) as ApiResponse<T>;
  }

  async getHealth() {
    const res = await this.send(`${apiRoutes.health}`);
    return this.parseJson(res);
  }

  async getPublicChains(): Promise<ApiResponse<PublicChainsResponseData>> {
    const res = await this.send(
      apiRoutes.chains,
      { method: 'GET' },
      { skipAuth: true, skipRefresh: true }
    );
    return this.parseJson<PublicChainsResponseData>(res);
  }

  async login(payload: LoginRequest): Promise<ApiResponse<LoginResponseData>> {
    const res = await this.send(
      apiRoutes.auth.login,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      { skipAuth: true, skipRefresh: true }
    );
    return this.parseJson<LoginResponseData>(res);
  }

  async logout(): Promise<ApiResponse<{ loggedOut?: boolean }>> {
    const refreshToken = this.refreshTokenValue ?? undefined;
    try {
      const res = await this.send(
        apiRoutes.auth.logout,
        {
          method: 'POST',
          body: JSON.stringify(refreshToken ? { refreshToken } : {})
        },
        { skipRefresh: true }
      );
      if (res.status === 204) {
        return { success: true, data: { loggedOut: true } };
      }
      const text = await res.text();
      if (!text) {
        return { success: res.ok, data: { loggedOut: res.ok } };
      }
      return apiResponseSchema.parse(JSON.parse(text)) as ApiResponse<{ loggedOut?: boolean }>;
    } finally {
      this.authToken = null;
      this.refreshTokenValue = null;
    }
  }

  async authenticatePrivy(payload: AuthenticatePrivyRequest): Promise<ApiResponse<AuthResponseData>> {
    const targetUrl = `${this.baseUrl}${apiRoutes.auth.privyAuthenticate}`;
    console.log('[Kudi SDK] Fetching Privy auth URL:', targetUrl);
    const res = await this.send(
      apiRoutes.auth.privyAuthenticate,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      { skipRefresh: true, skipAuth: true }
    );
    return this.parseJson<AuthResponseData>(res);
  }

  async sendPrivyOTP(email: string): Promise<ApiResponse<{ email: string; sent: boolean }>> {
    const res = await this.send(
      `${apiRoutes.auth.privySendOtp}`,
      {
        method: 'POST',
        body: JSON.stringify({ email })
      },
      { skipAuth: true, skipRefresh: true }
    );
    return this.parseJson<{ email: string; sent: boolean }>(res);
  }

  async verifyPrivyOTP(email: string, code: string, referralCode?: string): Promise<ApiResponse<AuthResponseData>> {
    const res = await this.send(
      `${apiRoutes.auth.privyVerifyOtp}`,
      {
        method: 'POST',
        body: JSON.stringify({ email, code, ...(referralCode ? { referralCode } : {}) })
      },
      { skipAuth: true, skipRefresh: true }
    );
    return this.parseJson<AuthResponseData>(res);
  }

  async refreshToken(refreshToken: string): Promise<ApiResponse<{ accessToken: string }>> {
    const res = await this.send(
      `${apiRoutes.auth.refresh}`,
      {
        method: 'POST',
        body: JSON.stringify({ refreshToken })
      },
      { skipRefresh: true, skipAuth: true }
    );
    return this.parseJson<{ accessToken: string }>(res);
  }

  async registerUser(phoneNumber: string, email: string, referralCode?: string) {
    const res = await this.send(
      `${apiRoutes.users.register}`,
      {
        method: 'POST',
        body: JSON.stringify({ phoneNumber, email, ...(referralCode ? { referralCode } : {}) })
      },
      { skipAuth: true, skipRefresh: true }
    );
    return this.parseJson(res);
  }

  async registerPushToken(token: string): Promise<ApiResponse<{ registered: boolean; userId: string }>> {
    const res = await this.send(apiRoutes.auth.pushToken, {
      method: 'POST',
      body: JSON.stringify({ token })
    });
    return this.parseJson<{ registered: boolean; userId: string }>(res);
  }

  async getReferralOverview(): Promise<ApiResponse<ReferralOverviewData>> {
    const res = await this.send(apiRoutes.referral.overview);
    return this.parseJson<ReferralOverviewData>(res);
  }

  async getUserProfile(userId: string) {
    const res = await this.send(`${apiRoutes.users.byId(userId)}`);
    return this.parseJson(res);
  }

  async updateUserProfile(userId: string, payload: UpdateUserProfileRequest) {
    const res = await this.send(`${apiRoutes.users.byId(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
    return this.parseJson(res);
  }

  async deleteAccount(userId: string, pin?: string) {
    const res = await this.send(`${apiRoutes.users.byId(userId)}`, {
      method: 'DELETE',
      headers: pin ? { 'x-transaction-pin': pin } : undefined,
      body: JSON.stringify(pin ? { pin } : {})
    });
    return this.parseJson(res);
  }

  async getBalance(userId: string): Promise<ApiResponse<BalanceResponseData>> {
    const res = await this.send(`${apiRoutes.users.balance(userId)}`);
    return this.parseJson<BalanceResponseData>(res);
  }

  async convertCurrency(payload: ConvertRequest): Promise<ApiResponse<ConvertResponseData>> {
    const res = await this.send(apiRoutes.convert, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson<ConvertResponseData>(res);
  }

  async getTransactions(
    userId: string,
    options: { limit?: number; offset?: number; type?: string } = {}
  ): Promise<ApiResponse<TransactionsResponseData>> {
    const params = new URLSearchParams();
    if (options.limit) params.append('limit', String(options.limit));
    if (options.offset) params.append('offset', String(options.offset));
    if (options.type) params.append('type', options.type);
    const queryString = params.toString() ? `?${params.toString()}` : '';

    const res = await this.send(`${apiRoutes.users.transactions(userId)}${queryString}`);
    return this.parseJson<TransactionsResponseData>(res);
  }

  async getVirtualAccounts(userId: string): Promise<ApiResponse<VirtualAccountsResponseData>> {
    const res = await this.send(`${apiRoutes.users.virtualAccounts(userId)}`);
    return this.parseJson<VirtualAccountsResponseData>(res);
  }

  async provisionVirtualAccount(userId: string): Promise<ApiResponse<VirtualAccountsResponseData>> {
    const res = await this.send(`${apiRoutes.users.virtualAccounts(userId)}`, {
      method: 'POST',
      body: JSON.stringify({})
    });
    return this.parseJson<VirtualAccountsResponseData>(res);
  }

  async provisionGlobalVirtualAccount(
    userId: string,
    currency: GlobalFiatCurrency
  ): Promise<ApiResponse<ProvisionGlobalVirtualAccountResponseData>> {
    const res = await this.send(apiRoutes.users.globalVirtualAccounts(userId), {
      method: 'POST',
      body: JSON.stringify({ currency })
    });
    return this.parseJson<ProvisionGlobalVirtualAccountResponseData>(res);
  }

  async getNotifications(userId: string): Promise<ApiResponse<NotificationsResponseData>> {
    const res = await this.send(`${apiRoutes.users.notifications(userId)}`);
    return this.parseJson<NotificationsResponseData>(res);
  }

  async markNotificationRead(userId: string, notificationId: string) {
    // Fastify rejects bodyless PATCH requests that declare
    // Content-Type: application/json (FST_ERR_CTP_EMPTY_JSON_BODY → 400), so
    // send an explicit empty JSON object.
    const res = await this.send(`${apiRoutes.users.markNotificationRead(userId, notificationId)}`, {
      method: 'PATCH',
      body: JSON.stringify({})
    });
    return this.parseJson(res);
  }

  async markAllNotificationsRead(userId: string) {
    const res = await this.send(`${apiRoutes.users.markNotificationsRead(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify({})
    });
    return this.parseJson(res);
  }

  async verifyKYCID(payload: VerifyKycIdRequest) {
    const res = await this.send(`${apiRoutes.kyc.verifyId}`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson(res);
  }

  async startKycSession(payload: StartKycSessionRequest = {}) {
    const res = await this.send(`${apiRoutes.kyc.session}`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson<KycSessionData>(res);
  }

  async getKycSessionStatus() {
    const res = await this.send(`${apiRoutes.kyc.sessionStatus}`, {
      method: 'GET'
    });
    return this.parseJson<KycSessionStatusData>(res);
  }

  async setPin(userId: string, pin: string, currentPin?: string) {
    const res = await this.send(`${apiRoutes.users.setPin}`, {
      method: 'POST',
      body: JSON.stringify({ userId, pin, ...(currentPin ? { currentPin } : {}) })
    });
    return this.parseJson(res);
  }

  async verifyPin(userId: string, pin: string) {
    const res = await this.send(`${apiRoutes.auth.verifyPin}`, {
      method: 'POST',
      body: JSON.stringify({ userId, pin })
    });
    return this.parseJson(res);
  }

  async getCurrentRates() {
    const res = await this.send(`${apiRoutes.rates.current}`);
    return this.parseJson(res);
  }

  async getFxRate(from: string, to = 'USD') {
    const params = new URLSearchParams({ from, to });
    const res = await this.send(`${apiRoutes.rates.fx}?${params.toString()}`);
    return this.parseJson<{ from: string; to: string; rate: number; updatedAt: string; isStale: boolean }>(res);
  }

  async getSupportedBanks() {
    const res = await this.send(`${apiRoutes.payout.banks}`);
    return this.parseJson(res);
  }

  async resolveAccount(
    accountNumber: ResolveAccountRequest['accountNumber'],
    bankCode: ResolveAccountRequest['bankCode']
  ): Promise<ApiResponse<ResolveAccountResponseData>> {
    const res = await this.send(`${apiRoutes.payout.resolveAccount}`, {
      method: 'POST',
      body: JSON.stringify({ accountNumber, bankCode })
    });
    return this.parseJson<ResolveAccountResponseData>(res);
  }

  async spendToBank(
    payload: SpendToBankRequest
  ): Promise<ApiResponse<{ reference?: string; status?: string; amountNGN?: number; message?: string }>> {
    const res = await this.send(`${apiRoutes.payout.spend}`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson<{ reference?: string; status?: string; amountNGN?: number; message?: string }>(res);
  }

  async spendGlobalBank(payload: SpendGlobalBankRequest): Promise<ApiResponse<SpendGlobalBankResponseData>> {
    const res = await this.send(apiRoutes.payout.global, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson<SpendGlobalBankResponseData>(res);
  }

  async spendToUser(payload: SpendToUserRequest) {
    const res = await this.send(`${apiRoutes.payout.spendUser}`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson(res);
  }

  async spendOnChain(payload: SpendOnChainRequest): Promise<ApiResponse<SendCryptoResponseData>> {
    const res = await this.send(`${apiRoutes.payout.spendOnChain}`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson<SendCryptoResponseData>(res);
  }

  /**
   * Send USDC on-chain from the user's Kudi balance to any external wallet.
   * Returns a reference and PENDING status immediately.
   * Poll getCryptoWithdrawalStatus() to track PENDING → BROADCAST → CONFIRMED.
   */
  async sendCrypto(payload: SpendOnChainRequest): Promise<ApiResponse<SendCryptoResponseData>> {
    const res = await this.send(`${apiRoutes.payout.spendOnChain}`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson<SendCryptoResponseData>(res);
  }

  async cashout(payload: CashoutRequest): Promise<ApiResponse<CashoutResponseData>> {
    const res = await this.send(apiRoutes.payout.cashout, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson<CashoutResponseData>(res);
  }

  /**
   * Poll the status of a crypto withdrawal by reference.
   * Status lifecycle: PENDING → BROADCAST → CONFIRMED | FAILED
   */
  async getCryptoWithdrawalStatus(reference: string): Promise<ApiResponse<CryptoStatusResponseData>> {
    const res = await this.send(`${apiRoutes.payout.cryptoStatus(reference)}`);
    return this.parseJson<CryptoStatusResponseData>(res);
  }

  async createSupportTicket(payload: CreateSupportTicketRequest): Promise<ApiResponse<SupportTicketResponseData>> {
    const res = await this.send(apiRoutes.support.tickets, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson<SupportTicketResponseData>(res);
  }

  async getSupportTickets(): Promise<ApiResponse<SupportTicketsResponseData>> {
    const res = await this.send(apiRoutes.support.tickets, {
      method: 'GET'
    });
    return this.parseJson<SupportTicketsResponseData>(res);
  }

  async getSupportTicket(ticketId: string): Promise<ApiResponse<SupportTicketResponseData>> {
    const res = await this.send(apiRoutes.support.ticketById(ticketId), {
      method: 'GET'
    });
    return this.parseJson<SupportTicketResponseData>(res);
  }

  async replySupportTicket(
    ticketId: string,
    message: string
  ): Promise<ApiResponse<ReplySupportTicketResponseData>> {
    const res = await this.send(apiRoutes.support.ticketMessages(ticketId), {
      method: 'POST',
      body: JSON.stringify({ message })
    });
    return this.parseJson<ReplySupportTicketResponseData>(res);
  }

  async overrideRate(newRateNGN: OverrideRateRequest['newRateNGN']) {
    const res = await this.send(`${apiRoutes.admin.rateOverride}`, {
      method: 'POST',
      body: JSON.stringify({ newRateNGN })
    });
    return this.parseJson(res);
  }

  async getReceiptHTML(reference: string): Promise<string> {
    const res = await this.send(`${apiRoutes.payout.receipt(reference)}`);
    return res.text();
  }

  async payBill(payload: PayBillRequest) {
    const res = await this.send(`${apiRoutes.bills.pay}`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson(res);
  }

  async exportAuditCSV(): Promise<string> {
    const res = await this.send(`${apiRoutes.admin.exportReconciliationCsv}`);
    return res.text();
  }

  async getAdminConfig() {
    const res = await this.send(`${apiRoutes.admin.config}`);
    return this.parseJson(res);
  }

  async setActivePaymentProvider(providerId: SetActivePaymentProviderRequest['providerId']) {
    const res = await this.send(`${apiRoutes.admin.setActiveProvider}`, {
      method: 'POST',
      body: JSON.stringify({ providerId })
    });
    return this.parseJson(res);
  }

  async getHealthConfig(): Promise<ApiResponse<{ maintenance: MaintenanceConfig }>> {
    const res = await this.send(`${apiRoutes.healthConfig}`);
    return this.parseJson<{ maintenance: MaintenanceConfig }>(res);
  }

  async getMaintenanceConfig(): Promise<ApiResponse<MaintenanceConfig>> {
    const res = await this.send(`${apiRoutes.admin.maintenance}`);
    return this.parseJson<MaintenanceConfig>(res);
  }

  async setMaintenanceConfig(payload: SetMaintenanceConfigRequest): Promise<ApiResponse<{ success: boolean }>> {
    const res = await this.send(`${apiRoutes.admin.maintenance}`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return this.parseJson<{ success: boolean }>(res);
  }
}
