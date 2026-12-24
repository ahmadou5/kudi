/**
 * Side-effect-free barrel exporting real API modules for automated verification
 * (`node --test apps/api/tests/*.test.mjs`) without booting the Fastify server.
 */

export {
  hashPin,
  verifyPin,
  hashPinAsync,
  verifyPinAsync,
  hashPassword,
  verifyPassword,
  hashPasswordAsync,
  verifyPasswordAsync,
  generateReference
} from './utils/hash';

export {
  signAccessToken,
  signRefreshToken,
  revokeTokenJti,
  isTokenRevoked,
  clearMemoryRevocations
} from './utils/jwt';

export {
  checkPinLockout,
  recordPinFailure,
  clearPinFailures
} from './utils/pinLockout';

export {
  dailyLimitForTier,
  singleLimitForTier,
  buildSingleLimitCheck,
  exceedsSingleLimit,
  buildDailyLimitCheck,
  setComplianceLimitOverrides,
  resetComplianceLimitOverrides,
  parseDailyLimitError
} from './utils/dailyLimits';

export { escapeCsvCell } from './utils/csv';

export { BillsController } from './modules/bills/bills.controller';
export { resolveNigerianBankName } from './modules/payout/payout.controller';
export { hashIdentityNumber } from './modules/kyc/kyc.controller';
export { formatCheck } from './lib/identityVerification';
export { createSquadVirtualAccount } from './lib/squad';
export { isMonnifyConfigured } from './lib/monnify';

export {
  PayoutReconcilerService,
  RECONCILABLE_PROVIDERS,
  RECONCILABLE_PENDING_STATUSES
} from './services/payoutReconcilerService';

export { RateService } from './services/rateService';

export {
  isPrivateOrBlockedHost,
  validateRpcUrl,
  ChainRegistryError
} from './services/chainRegistryService';

export {
  getDefaultFeeConfig,
  calculateFiatFeeNGN,
  extractFiatFeeFromGrossNGN,
  calculateCryptoFeeUSDC
} from './services/feeConfigService';
