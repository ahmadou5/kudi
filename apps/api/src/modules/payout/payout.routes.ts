import { FastifyInstance } from 'fastify';
import { apiRoutes } from '@kudi/api-contracts';
import { PayoutController } from './payout.controller';
import { requireAuth } from '../../utils/authGuards';

const payoutRateLimit = {
  rateLimit: { max: 15, timeWindow: '1 minute' },
};

export async function payoutRoutes(server: FastifyInstance, controller: PayoutController) {
  server.post(apiRoutes.payout.resolveAccount, { preHandler: requireAuth }, controller.resolveAccount);
  server.post('/api/payout/resolve-account', { preHandler: requireAuth }, controller.resolveAccount);
  server.get(apiRoutes.payout.banks, { preHandler: requireAuth }, controller.listBanks);
  server.get('/api/payout/banks', { preHandler: requireAuth }, controller.listBanks);
  server.post(apiRoutes.payout.spend, { preHandler: requireAuth, config: payoutRateLimit }, controller.spendToBank);
  server.post('/api/payout/spend', { preHandler: requireAuth, config: payoutRateLimit }, controller.spendToBank);
  server.post(apiRoutes.payout.global, { preHandler: requireAuth, config: payoutRateLimit }, controller.spendGlobalBank);
  server.post('/api/payout/global', { preHandler: requireAuth, config: payoutRateLimit }, controller.spendGlobalBank);
  server.post(apiRoutes.payout.spendUser, { preHandler: requireAuth, config: payoutRateLimit }, controller.spendToUser);
  server.post('/api/payout/spend-user', { preHandler: requireAuth, config: payoutRateLimit }, controller.spendToUser);
  server.post(apiRoutes.payout.spendOnChain, { preHandler: requireAuth, config: payoutRateLimit }, controller.spendOnChain);
  server.post('/api/payout/spend-onchain', { preHandler: requireAuth, config: payoutRateLimit }, controller.spendOnChain);
  server.post(apiRoutes.payout.sponsorOnChainTransfer, { preHandler: requireAuth, config: payoutRateLimit }, controller.sponsorOnChainTransfer);
  server.post('/api/payout/sponsor', { preHandler: requireAuth, config: payoutRateLimit }, controller.sponsorOnChainTransfer);
  server.post(apiRoutes.payout.cashout, { preHandler: requireAuth, config: payoutRateLimit }, controller.cashout);
  server.post('/api/payout/cashout', { preHandler: requireAuth, config: payoutRateLimit }, controller.cashout);
  server.get(apiRoutes.payout.cryptoStatus(), { preHandler: requireAuth }, controller.getCryptoWithdrawalStatus);
  server.get('/api/payout/crypto-status/:reference', { preHandler: requireAuth }, controller.getCryptoWithdrawalStatus);
  server.get(apiRoutes.payout.receipt(), { preHandler: requireAuth }, controller.getReceipt);
  server.get('/api/payout/receipt/:reference', { preHandler: requireAuth }, controller.getReceipt);
}
