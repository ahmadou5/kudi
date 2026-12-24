import { FastifyInstance } from 'fastify';
import { apiRoutes } from '@kudi/api-contracts';
import { AdminController } from './admin.controller';
import { createSystemMonitorHandlers } from './systemMonitor';
import { createMultiCurrencyMonitorHandlers } from './multiCurrencyMonitor';
import { requireAdmin } from '../../utils/authGuards';

const fundMutationRateLimit = {
  rateLimit: { max: 20, timeWindow: '1 minute' }
};

export async function adminRoutes(server: FastifyInstance, controller: AdminController) {
  server.get(apiRoutes.rates.current, controller.getCurrentRates);
  server.get('/api/rates/current', controller.getCurrentRates);
  server.get(apiRoutes.rates.fx, controller.getFxRate);
  server.get('/api/rates/fx', controller.getFxRate);

  server.get('/api/v1/admin/dashboard', { preHandler: requireAdmin }, controller.getDashboard);
  server.get('/api/admin/dashboard', { preHandler: requireAdmin }, controller.getDashboard);

  server.get('/api/v1/admin/users', { preHandler: requireAdmin }, controller.getUsers);
  server.get('/api/admin/users', { preHandler: requireAdmin }, controller.getUsers);
  server.get('/api/v1/admin/users/:userId', { preHandler: requireAdmin }, controller.getUserDetail);
  server.get('/api/admin/users/:userId', { preHandler: requireAdmin }, controller.getUserDetail);
  server.post('/api/v1/admin/users/:userId/status', { preHandler: requireAdmin }, controller.updateUserStatus);
  server.post('/api/admin/users/:userId/status', { preHandler: requireAdmin }, controller.updateUserStatus);
  server.post(apiRoutes.admin.userRole(), { preHandler: requireAdmin }, controller.updateUserRole);
  server.post('/api/admin/users/:userId/role', { preHandler: requireAdmin }, controller.updateUserRole);

  server.get('/api/v1/admin/kyc', { preHandler: requireAdmin }, controller.getKycQueue);
  server.get('/api/admin/kyc', { preHandler: requireAdmin }, controller.getKycQueue);
  server.post('/api/v1/admin/kyc/:userId/decision', { preHandler: requireAdmin }, controller.submitKycDecision);
  server.post('/api/admin/kyc/:userId/decision', { preHandler: requireAdmin }, controller.submitKycDecision);

  server.get('/api/v1/admin/transactions', { preHandler: requireAdmin }, controller.getTransactions);
  server.get('/api/admin/transactions', { preHandler: requireAdmin }, controller.getTransactions);
  server.post('/api/v1/admin/transactions/:id/flag', { preHandler: requireAdmin }, controller.flagTransaction);
  server.post('/api/admin/transactions/:id/flag', { preHandler: requireAdmin }, controller.flagTransaction);

  server.get('/api/v1/admin/payout/receipt/:reference', { preHandler: requireAdmin }, controller.getAdminReceipt);
  server.get('/api/admin/payout/receipt/:reference', { preHandler: requireAdmin }, controller.getAdminReceipt);

  server.get('/api/v1/admin/rates', { preHandler: requireAdmin }, controller.getAdminRates);
  server.get('/api/admin/rates', { preHandler: requireAdmin }, controller.getAdminRates);
  server.post(apiRoutes.admin.rateOverride, { preHandler: requireAdmin }, controller.overrideRate);
  server.post('/api/admin/rate-override', { preHandler: requireAdmin }, controller.overrideRate);
  server.delete('/api/v1/admin/rate-override', { preHandler: requireAdmin }, controller.clearRateOverride);
  server.delete('/api/admin/rate-override', { preHandler: requireAdmin }, controller.clearRateOverride);
  server.post('/api/v1/admin/rates/spread', { preHandler: requireAdmin }, controller.updateRateSpread);
  server.post('/api/admin/rates/spread', { preHandler: requireAdmin }, controller.updateRateSpread);
  server.post('/api/v1/admin/rates/pause', { preHandler: requireAdmin }, controller.pauseRateEngine);
  server.post('/api/admin/rates/pause', { preHandler: requireAdmin }, controller.pauseRateEngine);

  server.get(apiRoutes.admin.config, { preHandler: requireAdmin }, controller.getConfig);
  server.get('/api/admin/config', { preHandler: requireAdmin }, controller.getConfig);
  server.get(apiRoutes.admin.maintenance, { preHandler: requireAdmin }, controller.getMaintenanceConfig);
  server.get('/api/admin/config/maintenance', { preHandler: requireAdmin }, controller.getMaintenanceConfig);
  server.post(apiRoutes.admin.maintenance, { preHandler: requireAdmin }, controller.setMaintenanceConfig);
  server.post('/api/admin/config/maintenance', { preHandler: requireAdmin }, controller.setMaintenanceConfig);
  server.get(apiRoutes.admin.identityProvider, { preHandler: requireAdmin }, controller.getIdentityProviderConfig);
  server.get('/api/admin/config/identity-provider', { preHandler: requireAdmin }, controller.getIdentityProviderConfig);
  server.post(apiRoutes.admin.identityProvider, { preHandler: requireAdmin }, controller.setIdentityProviderConfig);
  server.post('/api/admin/config/identity-provider', { preHandler: requireAdmin }, controller.setIdentityProviderConfig);
  server.get('/api/admin/config/sweep', { preHandler: requireAdmin }, controller.getSweepConfig);
  server.get('/api/v1/admin/config/sweep', { preHandler: requireAdmin }, controller.getSweepConfig);
  server.post('/api/admin/config/sweep', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.setSweepConfig);
  server.post('/api/v1/admin/config/sweep', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.setSweepConfig);

  server.get('/api/admin/settings', { preHandler: requireAdmin }, controller.getSystemSettings);
  server.get('/api/v1/admin/settings', { preHandler: requireAdmin }, controller.getSystemSettings);
  server.post('/api/v1/admin/settings/compliance', { preHandler: requireAdmin }, controller.updateComplianceLimits);
  server.post('/api/admin/settings/compliance', { preHandler: requireAdmin }, controller.updateComplianceLimits);
  server.post('/api/v1/admin/settings/failover', { preHandler: requireAdmin }, controller.updateFailoverConfig);
  server.post('/api/admin/settings/failover', { preHandler: requireAdmin }, controller.updateFailoverConfig);
  server.get('/api/v1/admin/settings/fees', { preHandler: requireAdmin }, controller.getFeeConfig);
  server.get('/api/admin/settings/fees', { preHandler: requireAdmin }, controller.getFeeConfig);
  server.post('/api/v1/admin/settings/fees', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.updateFeeConfig);
  server.post('/api/admin/settings/fees', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.updateFeeConfig);

  server.get('/api/v1/admin/deposits', { preHandler: requireAdmin }, controller.getDeposits);
  server.get('/api/admin/deposits', { preHandler: requireAdmin }, controller.getDeposits);
  server.get('/api/v1/admin/drips', { preHandler: requireAdmin }, controller.getDrips);
  server.get('/api/admin/drips', { preHandler: requireAdmin }, controller.getDrips);
  server.get('/api/v1/admin/treasury', { preHandler: requireAdmin }, controller.getTreasury);
  server.get('/api/admin/treasury', { preHandler: requireAdmin }, controller.getTreasury);
  server.get('/api/v1/admin/sweeps/health', { preHandler: requireAdmin }, controller.getSweepHealth);
  server.get('/api/admin/sweeps/health', { preHandler: requireAdmin }, controller.getSweepHealth);
  server.get('/api/v1/admin/listeners/health', { preHandler: requireAdmin }, controller.getListenersHealth);
  server.get('/api/admin/listeners/health', { preHandler: requireAdmin }, controller.getListenersHealth);
  server.get('/api/v1/admin/custody/summary', { preHandler: requireAdmin }, controller.getCustodySummary);
  server.get('/api/admin/custody/summary', { preHandler: requireAdmin }, controller.getCustodySummary);

  server.get('/api/v1/admin/operator-alerts', { preHandler: requireAdmin }, controller.getOperatorAlerts);
  server.get('/api/admin/operator-alerts', { preHandler: requireAdmin }, controller.getOperatorAlerts);
  server.post('/api/v1/admin/operator-alerts/:id/resolve', { preHandler: requireAdmin }, controller.resolveOperatorAlert);
  server.post('/api/admin/operator-alerts/:id/resolve', { preHandler: requireAdmin }, controller.resolveOperatorAlert);

  server.post('/api/v1/admin/sweeps/:signature/requeue', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.requeueSweep);
  server.post('/api/admin/sweeps/:signature/requeue', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.requeueSweep);
  server.post('/api/v1/admin/sweeps/:signature/recheck', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.recheckSweep);
  server.post('/api/admin/sweeps/:signature/recheck', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.recheckSweep);

  server.post(apiRoutes.admin.setActiveProvider, { preHandler: requireAdmin }, controller.setActiveProvider);
  server.post('/api/admin/set-active-provider', { preHandler: requireAdmin }, controller.setActiveProvider);
  server.get('/api/v1/admin/rails', { preHandler: requireAdmin }, controller.getPayoutRails);
  server.get('/api/admin/rails', { preHandler: requireAdmin }, controller.getPayoutRails);
  server.get('/api/v1/admin/global-providers', { preHandler: requireAdmin }, controller.getGlobalProviders);
  server.get('/api/admin/global-providers', { preHandler: requireAdmin }, controller.getGlobalProviders);
  server.post('/api/v1/admin/set-global-provider', { preHandler: requireAdmin }, controller.setGlobalProvider);
  server.post('/api/admin/set-global-provider', { preHandler: requireAdmin }, controller.setGlobalProvider);

  server.get('/api/v1/admin/reconciliation', { preHandler: requireAdmin }, controller.getReconciliation);
  server.get('/api/admin/reconciliation', { preHandler: requireAdmin }, controller.getReconciliation);
  server.get(apiRoutes.admin.exportReconciliationCsv, { preHandler: requireAdmin }, controller.exportReconciliationCSV);
  server.get('/api/admin/reconciliation/export-csv', { preHandler: requireAdmin }, controller.exportReconciliationCSV);

  server.post('/api/v1/admin/broadcast', { preHandler: requireAdmin }, controller.sendBroadcast);
  server.post('/api/admin/broadcast', { preHandler: requireAdmin }, controller.sendBroadcast);
  server.get('/api/v1/admin/broadcasts', { preHandler: requireAdmin }, controller.getBroadcasts);
  server.get('/api/admin/broadcasts', { preHandler: requireAdmin }, controller.getBroadcasts);

  server.get('/api/v1/admin/chains', { preHandler: requireAdmin }, controller.getChains);
  server.get('/api/admin/chains', { preHandler: requireAdmin }, controller.getChains);
  server.post('/api/v1/admin/chains', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.addChain);
  server.post('/api/admin/chains', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.addChain);
  server.post('/api/v1/admin/chains/mode', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.setChainMode);
  server.post('/api/admin/chains/mode', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.setChainMode);
  server.post('/api/v1/admin/chains/test-rpc', { preHandler: requireAdmin }, controller.testChainRpc);
  server.post('/api/admin/chains/test-rpc', { preHandler: requireAdmin }, controller.testChainRpc);
  server.post('/api/v1/admin/chains/:chainId/toggle', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.toggleChain);
  server.post('/api/admin/chains/:chainId/toggle', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.toggleChain);
  server.patch('/api/v1/admin/chains/:chainId', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.updateChain);
  server.patch('/api/admin/chains/:chainId', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.updateChain);
  server.delete('/api/v1/admin/chains/:chainId', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.deleteChain);
  server.delete('/api/admin/chains/:chainId', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.deleteChain);
  server.patch('/api/v1/admin/chains/:chainId/tokens/:symbol', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.toggleChainToken);
  server.patch('/api/admin/chains/:chainId/tokens/:symbol', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.toggleChainToken);
  server.post('/api/v1/admin/chains/:chainId/tokens', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.addChainToken);
  server.post('/api/admin/chains/:chainId/tokens', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.addChainToken);
  server.delete('/api/v1/admin/chains/:chainId/tokens/:symbol', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.removeChainToken);
  server.delete('/api/admin/chains/:chainId/tokens/:symbol', { preHandler: requireAdmin, config: fundMutationRateLimit }, controller.removeChainToken);

  const systemMonitor = createSystemMonitorHandlers(server);
  server.get('/api/v1/admin/system/status', { preHandler: requireAdmin }, systemMonitor.getSystemStatus);
  server.get('/api/admin/system/status', { preHandler: requireAdmin }, systemMonitor.getSystemStatus);
  server.get('/api/v1/admin/system/logs', { preHandler: requireAdmin }, systemMonitor.getSystemLogs);
  server.get('/api/admin/system/logs', { preHandler: requireAdmin }, systemMonitor.getSystemLogs);

  const multiCurrencyMonitor = createMultiCurrencyMonitorHandlers();
  server.get('/api/v1/admin/multi-currency', { preHandler: requireAdmin }, multiCurrencyMonitor.getMultiCurrencyOverview);
  server.get('/api/admin/multi-currency', { preHandler: requireAdmin }, multiCurrencyMonitor.getMultiCurrencyOverview);
}
