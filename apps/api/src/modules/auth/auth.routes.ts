import { FastifyInstance } from 'fastify';
import { apiRoutes } from '@kudi/api-contracts';
import { AuthController } from './auth.controller';
import { requireAuth, requireAdmin, requireSelfParam } from '../../utils/authGuards';

const authStrictRateLimit = {
  rateLimit: { max: 10, timeWindow: '1 minute' },
};

const otpSendRateLimit = {
  rateLimit: { max: 5, timeWindow: '5 minutes' },
};

const pinRateLimit = {
  rateLimit: { max: 10, timeWindow: '1 minute' },
};

export async function authRoutes(
  server: FastifyInstance,
  controller: AuthController
) {
  server.post(apiRoutes.auth.login, { config: authStrictRateLimit }, controller.login);
  server.post('/api/auth/login', { config: authStrictRateLimit }, controller.login);
  server.post(apiRoutes.auth.setupAdmin, { config: authStrictRateLimit }, controller.setupAdmin);
  server.post('/api/auth/setup-admin', { config: authStrictRateLimit }, controller.setupAdmin);
  server.post(apiRoutes.auth.logout, { preHandler: requireAuth }, controller.logout);
  server.post('/api/auth/logout', { preHandler: requireAuth }, controller.logout);
  server.post(apiRoutes.auth.privyAuthenticate, { config: authStrictRateLimit }, controller.authenticatePrivy);
  server.post(apiRoutes.auth.privySendOtp, { config: otpSendRateLimit }, controller.sendPrivyOTP);
  server.post(apiRoutes.auth.privyVerifyOtp, { config: authStrictRateLimit }, controller.verifyPrivyOTP);
  server.post(apiRoutes.auth.refresh, { config: authStrictRateLimit }, controller.refreshToken);
  server.post(apiRoutes.auth.verifyPin, { preHandler: requireAuth, config: pinRateLimit }, controller.verifyPin);
  server.post(apiRoutes.users.register, { preHandler: requireAdmin }, controller.registerUser);
  server.post('/api/users/register', { preHandler: requireAdmin }, controller.registerUser);
  server.post(apiRoutes.users.setPin, { preHandler: requireAuth, config: pinRateLimit }, controller.setPin);
  server.post('/api/users/set-pin', { preHandler: requireAuth, config: pinRateLimit }, controller.setPin);
  server.get(apiRoutes.users.byId(), { preHandler: requireSelfParam('userId') }, controller.getUserProfile);
  server.get('/api/users/:userId', { preHandler: requireSelfParam('userId') }, controller.getUserProfile);
  server.patch(apiRoutes.users.byId(), { preHandler: requireSelfParam('userId') }, controller.updateUserProfile);
  server.post(apiRoutes.users.profile(), { preHandler: requireSelfParam('userId') }, controller.updateUserProfile);
  server.patch('/api/users/:userId', { preHandler: requireSelfParam('userId') }, controller.updateUserProfile);
  server.delete(apiRoutes.users.byId(), { preHandler: requireSelfParam('userId'), config: pinRateLimit }, controller.deleteAccount);
  server.delete('/api/users/:userId', { preHandler: requireSelfParam('userId'), config: pinRateLimit }, controller.deleteAccount);
  server.post(apiRoutes.auth.pushToken, { preHandler: requireAuth }, controller.registerPushToken);
  server.post(apiRoutes.users.pushToken, { preHandler: requireAuth }, controller.registerPushToken);
  server.post(apiRoutes.auth.testNotification, { preHandler: requireAdmin }, controller.testPushNotification);
  server.get(apiRoutes.users.notifications(), { preHandler: requireSelfParam('userId') }, controller.getUserNotifications);
  server.patch(apiRoutes.users.markNotificationsRead(), { preHandler: requireSelfParam('userId') }, controller.markAllNotificationsRead);
  server.patch(apiRoutes.users.markNotificationRead(), { preHandler: requireSelfParam('userId') }, controller.markNotificationRead);
}
