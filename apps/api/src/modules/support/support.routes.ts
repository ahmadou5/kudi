import { FastifyInstance } from 'fastify';
import { requireAdmin, requireAuth } from '../../utils/authGuards';
import { SupportController } from './support.controller';

const publicSupportRateLimit = {
  rateLimit: { max: 8, timeWindow: '15 minutes' },
};

export async function supportRoutes(server: FastifyInstance, controller: SupportController) {
  // Authenticated customer wallet endpoints
  server.get('/api/v1/support/tickets', { preHandler: requireAuth }, controller.listMyTickets);
  server.post('/api/v1/support/tickets', { preHandler: requireAuth }, controller.createMyTicket);
  server.get('/api/v1/support/tickets/:id', { preHandler: requireAuth }, controller.getMyTicket);
  server.post('/api/v1/support/tickets/:id/messages', { preHandler: requireAuth }, controller.replyMyTicket);

  // Public web support form endpoint
  server.post(
    '/api/v1/support/public/tickets',
    { config: publicSupportRateLimit },
    controller.createPublicTicket
  );

  // Admin Support Desk endpoints
  server.get('/api/v1/admin/support/tickets', { preHandler: requireAdmin }, controller.listAdminTickets);
  server.get('/api/admin/support/tickets', { preHandler: requireAdmin }, controller.listAdminTickets);

  server.get('/api/v1/admin/support/tickets/:id', { preHandler: requireAdmin }, controller.getAdminTicket);
  server.get('/api/admin/support/tickets/:id', { preHandler: requireAdmin }, controller.getAdminTicket);

  server.post('/api/v1/admin/support/tickets/:id/reply', { preHandler: requireAdmin }, controller.replyAdminTicket);
  server.post('/api/admin/support/tickets/:id/reply', { preHandler: requireAdmin }, controller.replyAdminTicket);

  server.patch('/api/v1/admin/support/tickets/:id', { preHandler: requireAdmin }, controller.updateAdminTicket);
  server.patch('/api/admin/support/tickets/:id', { preHandler: requireAdmin }, controller.updateAdminTicket);

  server.delete('/api/v1/admin/support/tickets/:id', { preHandler: requireAdmin }, controller.deleteAdminTicket);
  server.delete('/api/admin/support/tickets/:id', { preHandler: requireAdmin }, controller.deleteAdminTicket);
}
