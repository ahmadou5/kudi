import axios from 'axios';
import { apiConfig } from '@kudi/config';
import { prisma } from '@kudi/database';
import { createMonnifyReservedAccount, isMonnifyConfigured } from './monnify';
import { createSquadVirtualAccount } from './squad';
import { createBachsVirtualAccount, isBachsConfigured, BachsCapabilityPendingError } from './bachs';
import { isSumsubConfigured, verifyViaSumsub } from './sumsub';
import { isRealCredential } from './placeholders';

/**
 * Supported identity verification providers (exactly two):
 *  - DOJAH  — GET https://api.dojah.io/api/v1/kyc/{bvn|nin}
 *  - SUMSUB — Nigeria Non-Doc (E-KYC) via https://api.sumsub.com
 *
 * The active provider is selected from the admin dashboard
 * (AppConfig key `identity_provider`), falling back to the
 * IDENTITY_PROVIDER env var, then to whichever provider is configured.
 */
export type IdentityProviderName = 'DOJAH' | 'SUMSUB';
export type IdentityCheckType = 'NIN' | 'BVN';
export type NgnVaProviderName = 'MONNIFY' | 'SQUAD' | 'BACHS';

export type ProvisionedVirtualAccount = {
  accountNumber: string;
  accountName: string;
  bankName: string;
  bankCode: string;
  provider: NgnVaProviderName;
  bachsAccountId?: string;
};

export type VerificationResult = {
  verified: boolean;
  name: string | null;
  dob: string | null;
  photo: string | null;
  message?: string;
  /** Which provider produced this result (SIMULATED = dev-only fake pass). */
  provider?: IdentityProviderName | 'SIMULATED';
  /** True when KYC passed and the banking partner is still activating the virtual account asynchronously. */
  vaPending?: boolean;
  virtualAccount?: ProvisionedVirtualAccount;
};

/**
 * Thrown when the identity check passed but no real virtual account could be
 * provisioned. Never fabricates an account number — the request must fail so
 * the user is never handed a number that cannot receive real credits.
 */
export class VaProvisioningError extends Error {
  readonly code = 'VA_PROVISIONING_FAILED';

  constructor(message: string) {
    super(message);
    this.name = 'VaProvisioningError';
  }
}

function normalizeIdentityProvider(value?: string | null): IdentityProviderName | null {
  const upper = value?.trim().toUpperCase();
  if (upper === 'DOJAH' || upper === 'SUMSUB') return upper;
  return null;
}

export function isDojahConfigured(): boolean {
  return isRealCredential(process.env.DOJAH_API_KEY) && isRealCredential(process.env.DOJAH_APP_ID);
}

export const IDENTITY_PROVIDER_CONFIG_KEY = 'identity_provider';

export type IdentityProviderStatus = {
  selected: IdentityProviderName | null;
  effective: IdentityProviderName | null;
  source: 'admin' | 'env' | 'auto' | 'none';
  configured: Record<IdentityProviderName, boolean>;
  updatedAt: string | null;
};

export async function getIdentityProviderStatus(): Promise<IdentityProviderStatus> {
  const configured: Record<IdentityProviderName, boolean> = {
    DOJAH: isDojahConfigured(),
    SUMSUB: isSumsubConfigured()
  };

  let selected: IdentityProviderName | null = null;
  let source: IdentityProviderStatus['source'] = 'none';
  let updatedAt: string | null = null;

  try {
    const row = await prisma.appConfig.findUnique({ where: { key: IDENTITY_PROVIDER_CONFIG_KEY } });
    if (row?.value) {
      const parsed = JSON.parse(row.value) as { provider?: string; updatedAt?: string };
      selected = normalizeIdentityProvider(parsed.provider);
      if (selected) {
        source = 'admin';
        updatedAt = parsed.updatedAt || row.updatedAt?.toISOString?.() || null;
      }
    }
  } catch {
    // DB unavailable — fall through to env selection
  }

  if (!selected) {
    selected = normalizeIdentityProvider(process.env.IDENTITY_PROVIDER);
    if (selected) source = 'env';
  }

  if (!selected) {
    selected = configured.DOJAH ? 'DOJAH' : configured.SUMSUB ? 'SUMSUB' : null;
    if (selected) source = 'auto';
  }

  let effective: IdentityProviderName | null = null;
  if (selected && configured[selected]) {
    effective = selected;
  } else if (selected) {
    const other: IdentityProviderName = selected === 'DOJAH' ? 'SUMSUB' : 'DOJAH';
    if (configured[other]) {
      console.warn(
        `[IdentityVerification] Selected identity provider ${selected} has no credentials — falling back to ${other}`
      );
      effective = other;
    }
  }

  return { selected, effective, source, configured, updatedAt };
}

export function isSimulatedAllowed() {
  if (apiConfig.NODE_ENV === 'production') return false;
  return apiConfig.IDENTITY_SIMULATE === 'true';
}

function tokensOf(value?: string | null): string[] {
  return (value ?? '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);
}

function namesOverlap(providedFirst?: string | null, providedLast?: string | null, recordName?: string | null): boolean {
  const given = new Set([...tokensOf(providedFirst), ...tokensOf(providedLast)]);
  const record = new Set(tokensOf(recordName));
  if (given.size === 0) return true;
  for (const token of given) {
    if (token.length >= 3 && record.has(token)) return true;
  }
  return false;
}

function normalizeDob(value?: string | null): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (isNaN(parsed.getTime())) return value;
  return parsed.toISOString().slice(0, 10);
}

export function formatCheck(idType: IdentityCheckType, idNumber: string): string | null {
  if (!/^\d{11}$/.test(idNumber)) {
    return `Invalid ${idType} format. ${idType} must be 11 digits.`;
  }
  return null;
}

async function verifyViaDojah(params: {
  checkType: IdentityCheckType;
  idNumber: string;
  firstName?: string;
  lastName?: string;
  dob?: string;
}): Promise<VerificationResult> {
  const endpoint = params.checkType === 'BVN' ? '/api/v1/kyc/bvn' : '/api/v1/kyc/nin';
  const dojahKey = (process.env.DOJAH_API_KEY || '').trim();
  const dojahBaseUrl = (
    process.env.DOJAH_BASE_URL ||
    (dojahKey.startsWith('test_') ? 'https://sandbox.dojah.io' : 'https://api.dojah.io')
  ).replace(/\/$/, '');
  const res = await axios.get(`${dojahBaseUrl}${endpoint}?${params.checkType === 'BVN' ? 'bvn' : 'nin'}=${params.idNumber}`, {
    headers: { Authorization: dojahKey, AppId: process.env.DOJAH_APP_ID },
    validateStatus: () => true,
    timeout: 20_000
  });
  const data = res.data?.entity;
  if (res.status >= 400 || !data) {
    const detail = res.data?.message || res.data?.error || `HTTP ${res.status}`;
    return {
      verified: false,
      name: null,
      dob: null,
      photo: null,
      provider: 'DOJAH',
      message: `Dojah ${params.checkType} lookup failed: ${detail}`
    };
  }

  const recordName = `${data.first_name ?? ''} ${data.last_name ?? ''}`.trim();
  const dob = normalizeDob(data.date_of_birth);

  if (params.dob && dob && normalizeDob(params.dob) !== dob) {
    return {
      verified: false,
      name: recordName,
      dob,
      photo: null,
      provider: 'DOJAH',
      message: `Date of birth does not match the ${params.checkType} record`
    };
  }

  if (!namesOverlap(params.firstName, params.lastName, recordName)) {
    return {
      verified: false,
      name: recordName,
      dob,
      photo: null,
      provider: 'DOJAH',
      message: `Name does not match the ${params.checkType} record`
    };
  }

  return {
    verified: true,
    name: recordName || `${params.firstName ?? ''} ${params.lastName ?? ''}`.trim() || 'Kudi User',
    dob,
    photo: data.image ?? null,
    provider: 'DOJAH',
    message: `Verified via Dojah (${params.checkType})`
  };
}

function simulatedResult(params: {
  checkType: IdentityCheckType;
  firstName?: string;
  lastName?: string;
  dob?: string;
}): VerificationResult {
  const combinedName = `${params.firstName ?? 'Verified'} ${params.lastName ?? 'User'}`.trim();
  return {
    verified: true,
    name: combinedName,
    dob: params.dob ?? '1995-06-15',
    photo: null,
    provider: 'SIMULATED',
    message: `Verified identity (Simulated/Dev Mode — no ${params.checkType} provider configured)`
  };
}

/**
 * Runs only the identity check via the active provider (admin dashboard
 * selection -> env -> whichever of Dojah/Sumsub is configured).
 */
export async function verifyIdentityOnly(params: {
  userId: string;
  email?: string;
  checkType: IdentityCheckType;
  idNumber: string;
  firstName?: string;
  lastName?: string;
  dob?: string;
  preferredProvider?: IdentityProviderName;
}): Promise<VerificationResult> {
  const formatError = formatCheck(params.checkType, params.idNumber);
  if (formatError) {
    return { verified: false, name: null, dob: null, photo: null, message: formatError };
  }

  const status = await getIdentityProviderStatus();
  const provider: IdentityProviderName | null = params.preferredProvider ?? status.effective;

  try {
    if (provider === 'DOJAH') {
      return await verifyViaDojah(params);
    }

    if (provider === 'SUMSUB') {
      const outcome = await verifyViaSumsub({
        userId: params.userId,
        checkType: params.checkType,
        idNumber: params.idNumber,
        email: params.email,
        firstName: params.firstName,
        lastName: params.lastName,
        dob: params.dob
      });
      return { ...outcome, provider: 'SUMSUB' };
    }

    if (isSimulatedAllowed()) {
      return simulatedResult(params);
    }

    return {
      verified: false,
      name: null,
      dob: null,
      photo: null,
      message: `No ${params.checkType} verification provider configured (add DOJAH_API_KEY/DOJAH_APP_ID or SUMSUB_APP_TOKEN/SUMSUB_APP_SECRET)`
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { verified: false, name: null, dob: null, photo: null, message: `${params.checkType} verification failed: ${message}` };
  }
}

async function resolveActiveNgnProvider(explicit?: string): Promise<NgnVaProviderName> {
  const candidate = explicit?.trim().toUpperCase();
  if (candidate === 'MONNIFY' || candidate === 'SQUAD' || candidate === 'BACHS') {
    return candidate;
  }

  try {
    const primary = await prisma.providerConfiguration.findFirst({
      where: { enabled: true, provider: { in: ['monnify', 'squad', 'bachs'] } },
      orderBy: { priority: 'asc' }
    });
    const dbName = primary?.provider?.trim().toUpperCase();
    if (dbName === 'MONNIFY' || dbName === 'SQUAD' || dbName === 'BACHS') {
      return dbName;
    }
  } catch {
    // Fall back to config env
  }

  const envName = (apiConfig.ACTIVE_PAYMENT_PROVIDER || 'BACHS').toUpperCase();
  if (envName === 'MONNIFY' || envName === 'SQUAD' || envName === 'BACHS') {
    return envName;
  }
  return 'BACHS';
}

function hasConfiguredProvider(): boolean {
  return (
    isMonnifyConfigured() ||
    isRealCredential(apiConfig.SQUAD_SECRET_KEY) ||
    isBachsConfigured()
  );
}

function simulatedVirtualAccount(fullName: string, provider: NgnVaProviderName = 'BACHS'): ProvisionedVirtualAccount {
  return {
    accountNumber: `99${Math.floor(10000000 + Math.random() * 90000000)}`,
    accountName: `KUDI / ${fullName}`,
    bankName: 'Kudi Sandbox Bank (Simulated)',
    bankCode: '000',
    provider
  };
}

/**
 * Provisions a real NGN virtual account with the active payment provider
 * (MONNIFY | SQUAD | BACHS). Throws VaProvisioningError on failure.
 */
async function provisionVirtualAccount(params: {
  userId: string;
  email?: string;
  phone?: string;
  address?: string;
  checkType?: IdentityCheckType;
  idNumber?: string;
  fullName: string;
  firstName?: string;
  lastName?: string;
  dob?: string;
  activePaymentProvider?: string;
}): Promise<ProvisionedVirtualAccount> {
  const preferredProvider = await resolveActiveNgnProvider(params.activePaymentProvider);
  const customerEmail = params.email || `user_${params.userId}@kudi.app`;

  try {
    if (preferredProvider === 'MONNIFY') {
      if (!isMonnifyConfigured()) {
        throw new VaProvisioningError(
          'Monnify is the active provider but MONNIFY_API_KEY / MONNIFY_SECRET_KEY / MONNIFY_CONTRACT_CODE are not configured'
        );
      }
      const monnifyAcc = await createMonnifyReservedAccount(
        `KUDI_VA_${params.userId}`,
        params.fullName,
        customerEmail,
        params.checkType === 'BVN' && params.idNumber ? params.idNumber : undefined,
        params.checkType === 'NIN' && params.idNumber ? params.idNumber : undefined
      );
      return {
        accountNumber: monnifyAcc.accountNumber,
        accountName: monnifyAcc.accountName,
        bankName: monnifyAcc.bankName,
        bankCode: monnifyAcc.bankCode,
        provider: 'MONNIFY'
      };
    }

    if (preferredProvider === 'SQUAD') {
      if (!isRealCredential(apiConfig.SQUAD_SECRET_KEY)) {
        throw new VaProvisioningError('Squad is the active provider but SQUAD_SECRET_KEY is not configured');
      }
      const nameParts = params.fullName.trim().split(/\s+/).filter(Boolean);
      const squadAcc = await createSquadVirtualAccount({
        customerIdentifier: `KUDI_VA_${params.userId}`,
        firstName: params.firstName || nameParts[0] || '',
        lastName: params.lastName || nameParts.slice(1).join(' ') || '',
        mobileNum: params.phone,
        bvn: params.checkType === 'BVN' && params.idNumber ? params.idNumber : undefined,
        dob: params.dob,
        email: customerEmail,
        address: params.address
      });
      return {
        accountNumber: squadAcc.virtual_account_number,
        accountName: squadAcc.account_name,
        bankName: squadAcc.bank_name,
        bankCode: squadAcc.bank_code,
        provider: 'SQUAD'
      };
    }

    if (preferredProvider === 'BACHS') {
      if (!isBachsConfigured()) {
        throw new VaProvisioningError('Bachs is the active provider but BACHS_SECRET_KEY is not configured');
      }
      const bachsAcc = await createBachsVirtualAccount({
        userId: params.userId,
        fullName: params.fullName,
        email: customerEmail,
        firstName: params.firstName,
        lastName: params.lastName,
        bvn: params.checkType === 'BVN' && params.idNumber ? params.idNumber : undefined,
        dob: params.dob,
        phone: params.phone
      });
      return {
        accountNumber: bachsAcc.accountNumber,
        accountName: bachsAcc.accountName,
        bankName: bachsAcc.bankName,
        bankCode: bachsAcc.bankCode,
        provider: 'BACHS',
        bachsAccountId: bachsAcc.bachsAccountId
      };
    }

    throw new VaProvisioningError(`Unsupported ACTIVE_PAYMENT_PROVIDER: ${preferredProvider}`);
  } catch (err) {
    if (err instanceof VaProvisioningError || err instanceof BachsCapabilityPendingError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    throw new VaProvisioningError(`Virtual account provisioning failed: ${message}`);
  }
}

export async function verifyIdentityAndProvisionVirtualAccount(params: {
  userId: string;
  email?: string;
  phone?: string;
  address?: string;
  checkType: IdentityCheckType;
  idNumber: string;
  firstName?: string;
  lastName?: string;
  dob?: string;
  preferredProvider?: IdentityProviderName;
  activePaymentProvider?: string;
}): Promise<VerificationResult> {
  const verificationResult = await verifyIdentityOnly(params);
  if (!verificationResult.verified) {
    return verificationResult;
  }

  const fullName = verificationResult.name || `${params.firstName ?? ''} ${params.lastName ?? ''}`.trim() || 'Kudi User';
  const verifiedParts = fullName.trim().split(/\s+/).filter(Boolean);
  const verifiedFirstName = verifiedParts[0] || params.firstName;
  const verifiedLastName = verifiedParts.slice(1).join(' ') || params.lastName;
  const verifiedDob = verificationResult.dob || params.dob;

  if (!hasConfiguredProvider() && isSimulatedAllowed()) {
    const activeProvider = await resolveActiveNgnProvider(params.activePaymentProvider);
    verificationResult.virtualAccount = simulatedVirtualAccount(fullName, activeProvider);
    verificationResult.message = `${verificationResult.message ?? 'Verified'}; sandbox virtual account issued (dev only)`;
    return verificationResult;
  }

  try {
    verificationResult.virtualAccount = await provisionVirtualAccount({
      userId: params.userId,
      email: params.email,
      phone: params.phone,
      address: params.address,
      checkType: params.checkType,
      idNumber: params.idNumber,
      fullName,
      firstName: verifiedFirstName,
      lastName: verifiedLastName,
      dob: verifiedDob,
      activePaymentProvider: params.activePaymentProvider
    });
  } catch (err) {
    if (err instanceof BachsCapabilityPendingError) {
      // Persist pending Bachs account mapping so capability.updated webhook can auto-provision
      try {
        await prisma.appConfig.upsert({
          where: { key: `bachs_pending_va:${err.bachsAccountId}` },
          update: { value: JSON.stringify({ userId: params.userId, fullName, email: params.email, createdAt: Date.now() }) },
          create: { key: `bachs_pending_va:${err.bachsAccountId}`, value: JSON.stringify({ userId: params.userId, fullName, email: params.email, createdAt: Date.now() }) }
        });
      } catch {
        // non-fatal
      }
      verificationResult.vaPending = true;
      verificationResult.message = err.message;
      return verificationResult;
    }
    throw err;
  }

  return verificationResult;
}

export async function provisionVirtualAccountForExistingKyc(params: {
  userId: string;
  email?: string;
  phone?: string;
  address?: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  dob?: string;
  checkType?: IdentityCheckType;
  idNumber?: string;
  activePaymentProvider?: string;
}): Promise<ProvisionedVirtualAccount> {
  const fullName =
    params.fullName?.trim() ||
    `${params.firstName ?? ''} ${params.lastName ?? ''}`.trim() ||
    'Kudi User';

  if (!hasConfiguredProvider() && isSimulatedAllowed()) {
    const activeProvider = await resolveActiveNgnProvider(params.activePaymentProvider);
    return simulatedVirtualAccount(fullName, activeProvider);
  }

  try {
    return await provisionVirtualAccount({
      userId: params.userId,
      email: params.email,
      phone: params.phone,
      address: params.address,
      fullName,
      firstName: params.firstName,
      lastName: params.lastName,
      dob: params.dob,
      checkType: params.checkType,
      idNumber: params.idNumber,
      activePaymentProvider: params.activePaymentProvider
    });
  } catch (err) {
    if (err instanceof BachsCapabilityPendingError) {
      try {
        await prisma.appConfig.upsert({
          where: { key: `bachs_pending_va:${err.bachsAccountId}` },
          update: { value: JSON.stringify({ userId: params.userId, fullName, email: params.email, createdAt: Date.now() }) },
          create: { key: `bachs_pending_va:${err.bachsAccountId}`, value: JSON.stringify({ userId: params.userId, fullName, email: params.email, createdAt: Date.now() }) }
        });
      } catch {
        // non-fatal
      }
    }
    throw err;
  }
}
