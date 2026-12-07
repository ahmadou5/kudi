import { FastifyInstance } from 'fastify';
import { requireAdmin } from '../../utils/authGuards';
import { CareersController } from './careers.controller';

const publicApplyRateLimit = {
  rateLimit: { max: 10, timeWindow: '15 minutes' },
};

export async function careersRoutes(server: FastifyInstance, controller: CareersController) {
  // Public endpoints (used by apps/web/careers)
  server.get('/api/v1/careers/positions', controller.listPublicPositions);
  server.get('/api/careers/positions', controller.listPublicPositions);

  server.post(
    '/api/v1/careers/applications',
    { config: publicApplyRateLimit },
    controller.submitApplication
  );
  server.post(
    '/api/careers/applications',
    { config: publicApplyRateLimit },
    controller.submitApplication
  );

  // Admin endpoints (proxied by apps/admin via /api/admin/careers/*)
  server.get('/api/v1/admin/careers/positions', { preHandler: requireAdmin }, controller.listAdminPositions);
  server.get('/api/admin/careers/positions', { preHandler: requireAdmin }, controller.listAdminPositions);

  server.post('/api/v1/admin/careers/positions', { preHandler: requireAdmin }, controller.createPosition);
  server.post('/api/admin/careers/positions', { preHandler: requireAdmin }, controller.createPosition);

  server.patch('/api/v1/admin/careers/positions/:id', { preHandler: requireAdmin }, controller.updatePosition);
  server.patch('/api/admin/careers/positions/:id', { preHandler: requireAdmin }, controller.updatePosition);

  server.delete('/api/v1/admin/careers/positions/:id', { preHandler: requireAdmin }, controller.deletePosition);
  server.delete('/api/admin/careers/positions/:id', { preHandler: requireAdmin }, controller.deletePosition);

  server.get('/api/v1/admin/careers/applications', { preHandler: requireAdmin }, controller.listAdminApplications);
  server.get('/api/admin/careers/applications', { preHandler: requireAdmin }, controller.listAdminApplications);

  server.patch('/api/v1/admin/careers/applications/:id', { preHandler: requireAdmin }, controller.updateApplication);
  server.patch('/api/admin/careers/applications/:id', { preHandler: requireAdmin }, controller.updateApplication);

  server.delete('/api/v1/admin/careers/applications/:id', { preHandler: requireAdmin }, controller.deleteApplication);
  server.delete('/api/admin/careers/applications/:id', { preHandler: requireAdmin }, controller.deleteApplication);
}
