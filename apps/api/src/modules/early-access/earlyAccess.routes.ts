import { FastifyInstance } from 'fastify';
import { requireAdmin } from '../../utils/authGuards';
import { EarlyAccessController } from './earlyAccess.controller';

const publicSignupRateLimit = {
  rateLimit: { max: 10, timeWindow: '15 minutes' },
};

export async function earlyAccessRoutes(
  server: FastifyInstance,
  controller: EarlyAccessController
) {
  // Public endpoint (used by apps/web Early Access modal & download page)
  server.post(
    '/api/v1/early-access',
    { config: publicSignupRateLimit },
    controller.submitInterest
  );
  server.post(
    '/api/early-access',
    { config: publicSignupRateLimit },
    controller.submitInterest
  );

  // Admin endpoints (proxied by apps/admin via /api/admin/early-access/*)
  server.get(
    '/api/v1/admin/early-access',
    { preHandler: requireAdmin },
    controller.listAdminSignups
  );
  server.get(
    '/api/admin/early-access',
    { preHandler: requireAdmin },
    controller.listAdminSignups
  );

  server.patch(
    '/api/v1/admin/early-access/:id',
    { preHandler: requireAdmin },
    controller.updateSignup
  );
  server.patch(
    '/api/admin/early-access/:id',
    { preHandler: requireAdmin },
    controller.updateSignup
  );

  server.delete(
    '/api/v1/admin/early-access/:id',
    { preHandler: requireAdmin },
    controller.deleteSignup
  );
  server.delete(
    '/api/admin/early-access/:id',
    { preHandler: requireAdmin },
    controller.deleteSignup
  );

  server.post(
    '/api/v1/admin/early-access/email',
    { preHandler: requireAdmin },
    controller.sendUpdateEmail
  );
  server.post(
    '/api/admin/early-access/email',
    { preHandler: requireAdmin },
    controller.sendUpdateEmail
  );
}

