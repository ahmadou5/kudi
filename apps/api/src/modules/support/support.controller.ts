import { FastifyReply, FastifyRequest } from 'fastify';
import type { Server as SocketIOServer } from 'socket.io';
import { prisma } from '@kudi/database';
import { successResponse, errorResponse } from '../../utils/response';
import { getAuthenticatedUser } from '../../utils/authGuards';

const TICKET_CATEGORIES = new Set([
  'TRANSACTION_ISSUE',
  'DEPOSIT',
  'PAYOUT',
  'KYC',
  'ACCOUNT',
  'OTHER',
]);

const TICKET_STATUSES = new Set([
  'OPEN',
  'IN_PROGRESS',
  'WAITING_ON_USER',
  'RESOLVED',
  'CLOSED',
]);

const TICKET_PRIORITIES = new Set(['LOW', 'NORMAL', 'HIGH', 'URGENT']);

function cleanStr(val: unknown, maxLen = 500): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function generateTicketNumber(): string {
  const digits = Math.floor(1000 + Math.random() * 9000);
  const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const suffix = alpha[Math.floor(Math.random() * alpha.length)];
  return `KUD-${digits}${suffix}`;
}

export class SupportController {
  constructor(private readonly io?: SocketIOServer) {}

  private async upsertSupportAlert(params: {
    ticketId: string;
    ticketNumber: string;
    subject: string;
    senderName: string;
    category: string;
    transactionRef?: string | null;
    isReply?: boolean;
  }) {
    const severity =
      params.category === 'TRANSACTION_ISSUE' || params.category === 'PAYOUT' || params.category === 'DEPOSIT'
        ? 'WARNING'
        : 'INFO';
    const title = params.isReply
      ? `Reply on #${params.ticketNumber}: ${params.subject}`
      : `Support #${params.ticketNumber}: ${params.subject}`;
    const body = `${params.senderName}${params.transactionRef ? ` · Ref ${params.transactionRef}` : ''} (${params.category.replace('_', ' ')})`;

    try {
      await prisma.operatorAlert.upsert({
        where: {
          type_reference: {
            type: 'SUPPORT_TICKET',
            reference: params.ticketId,
          },
        },
        create: {
          type: 'SUPPORT_TICKET',
          severity,
          status: 'OPEN',
          title: title.slice(0, 140),
          body: body.slice(0, 240),
          reference: params.ticketId,
          metadata: JSON.stringify({
            href: `/support?ticket=${params.ticketId}`,
            ticketId: params.ticketId,
            ticketNumber: params.ticketNumber,
            category: params.category,
            transactionRef: params.transactionRef || null,
          }),
        },
        update: {
          status: 'OPEN',
          severity,
          title: title.slice(0, 140),
          body: body.slice(0, 240),
          acknowledgedAt: null,
        },
      });
    } catch {
      // Non-fatal
    }
  }

  private async resolveSupportAlert(ticketId: string) {
    try {
      await prisma.operatorAlert.updateMany({
        where: { type: 'SUPPORT_TICKET', reference: ticketId, status: { not: 'RESOLVED' } },
        data: { status: 'RESOLVED', acknowledgedAt: new Date() },
      });
    } catch {
      // Non-fatal
    }
  }

  // ─── AUTHENTICATED USER ENDPOINTS (WALLET APP) ─────────────────────────────

  public listMyTickets = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    if (!authUser?.userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    try {
      const tickets = await prisma.supportTicket.findMany({
        where: { userId: authUser.userId },
        orderBy: { lastMessageAt: 'desc' },
        include: {
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          _count: { select: { messages: true } },
        },
      });

      return reply.send(
        successResponse({
          tickets: tickets.map((t) => ({
            id: t.id,
            ticketNumber: t.ticketNumber,
            category: t.category,
            subject: t.subject,
            transactionRef: t.transactionRef,
            status: t.status,
            priority: t.priority,
            lastMessageAt: t.lastMessageAt,
            createdAt: t.createdAt,
            messageCount: t._count.messages,
            lastMessage: t.messages[0] || null,
          })),
        })
      );
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('SUPPORT_LIST_FAILED', err?.message || 'Failed to load tickets', 500));
    }
  };

  public createMyTicket = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    if (!authUser?.userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    try {
      const body = (request.body || {}) as Record<string, unknown>;
      const subject = cleanStr(body.subject, 160);
      const message = cleanStr(body.message, 3000);
      const transactionRef = cleanStr(body.transactionRef, 120);
      const rawCategory = typeof body.category === 'string' ? body.category.toUpperCase() : 'TRANSACTION_ISSUE';
      const category = TICKET_CATEGORIES.has(rawCategory) ? rawCategory : 'TRANSACTION_ISSUE';

      if (!subject || subject.length < 3) {
        return reply
          .status(400)
          .send(errorResponse('VALIDATION_ERROR', 'Please enter a short subject for your request.', 400));
      }
      if (!message || message.length < 5) {
        return reply
          .status(400)
          .send(errorResponse('VALIDATION_ERROR', 'Please describe the issue so our team can help.', 400));
      }

      const user = await prisma.user.findUnique({
        where: { id: authUser.userId },
        select: { id: true, fullName: true, email: true, username: true },
      });

      const fullName = user?.fullName || user?.username || 'Kudi User';
      const email = user?.email || 'no-email@kudi.app';
      const priority =
        category === 'TRANSACTION_ISSUE' || category === 'PAYOUT' ? 'HIGH' : 'NORMAL';

      const ticket = await prisma.supportTicket.create({
        data: {
          ticketNumber: generateTicketNumber(),
          userId: authUser.userId,
          fullName,
          email,
          category,
          subject,
          transactionRef,
          status: 'OPEN',
          priority,
          source: 'APP',
          lastMessageAt: new Date(),
          messages: {
            create: {
              senderType: 'USER',
              senderId: authUser.userId,
              senderName: fullName,
              body: message,
            },
          },
        },
        include: {
          messages: { orderBy: { createdAt: 'asc' } },
        },
      });

      void this.upsertSupportAlert({
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        subject: ticket.subject,
        senderName: fullName,
        category: ticket.category,
        transactionRef: ticket.transactionRef,
      });

      return reply.status(201).send(successResponse({ ticket }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('SUPPORT_CREATE_FAILED', err?.message || 'Could not create support request', 500));
    }
  };

  public getMyTicket = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    if (!authUser?.userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    const { id } = (request.params || {}) as { id: string };
    try {
      const ticket = await prisma.supportTicket.findFirst({
        where: { id, userId: authUser.userId },
        include: {
          messages: { orderBy: { createdAt: 'asc' } },
        },
      });

      if (!ticket) {
        return reply.status(404).send(errorResponse('NOT_FOUND', 'Support ticket not found', 404));
      }

      return reply.send(successResponse({ ticket }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('SUPPORT_GET_FAILED', err?.message || 'Failed to load ticket', 500));
    }
  };

  public replyMyTicket = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    if (!authUser?.userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    const { id } = (request.params || {}) as { id: string };
    const body = (request.body || {}) as Record<string, unknown>;
    const text = cleanStr(body.message ?? body.body, 3000);

    if (!text) {
      return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Message cannot be empty.', 400));
    }

    try {
      const ticket = await prisma.supportTicket.findFirst({
        where: { id, userId: authUser.userId },
      });
      if (!ticket) {
        return reply.status(404).send(errorResponse('NOT_FOUND', 'Support ticket not found', 404));
      }

      const [createdMessage, updatedTicket] = await prisma.$transaction([
        prisma.supportMessage.create({
          data: {
            ticketId: ticket.id,
            senderType: 'USER',
            senderId: authUser.userId,
            senderName: ticket.fullName,
            body: text,
          },
        }),
        prisma.supportTicket.update({
          where: { id: ticket.id },
          data: {
            status: ticket.status === 'WAITING_ON_USER' || ticket.status === 'RESOLVED' ? 'OPEN' : ticket.status,
            lastMessageAt: new Date(),
          },
        }),
      ]);

      void this.upsertSupportAlert({
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        subject: ticket.subject,
        senderName: ticket.fullName,
        category: ticket.category,
        transactionRef: ticket.transactionRef,
        isReply: true,
      });

      return reply.status(201).send(successResponse({ message: createdMessage, ticket: updatedTicket }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('SUPPORT_REPLY_FAILED', err?.message || 'Could not send message', 500));
    }
  };

  // ─── PUBLIC WEB SUPPORT ENDPOINT ───────────────────────────────────────────

  public createPublicTicket = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = (request.body || {}) as Record<string, unknown>;
      const fullName = cleanStr(body.fullName ?? body.name, 140);
      const email = cleanStr(body.email, 180);
      const subject = cleanStr(body.subject, 160);
      const message = cleanStr(body.message, 3000);
      const transactionRef = cleanStr(body.transactionRef, 120);
      const rawCategory = typeof body.category === 'string' ? body.category.toUpperCase() : 'TRANSACTION_ISSUE';
      const category = TICKET_CATEGORIES.has(rawCategory) ? rawCategory : 'TRANSACTION_ISSUE';

      if (!fullName || fullName.length < 2) {
        return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Please enter your full name.', 400));
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Please enter a valid email address.', 400));
      }
      if (!subject || subject.length < 3) {
        return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Please enter a subject.', 400));
      }
      if (!message || message.length < 5) {
        return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Please describe your issue.', 400));
      }

      // Link to an existing user account if their email matches
      const matchedUser = await prisma.user.findUnique({
        where: { email: email.toLowerCase() },
        select: { id: true },
      });

      const priority =
        category === 'TRANSACTION_ISSUE' || category === 'PAYOUT' ? 'HIGH' : 'NORMAL';

      const ticket = await prisma.supportTicket.create({
        data: {
          ticketNumber: generateTicketNumber(),
          userId: matchedUser?.id || null,
          fullName,
          email: email.toLowerCase(),
          category,
          subject,
          transactionRef,
          status: 'OPEN',
          priority,
          source: 'WEB',
          lastMessageAt: new Date(),
          messages: {
            create: {
              senderType: 'USER',
              senderId: matchedUser?.id || null,
              senderName: fullName,
              body: message,
            },
          },
        },
        select: {
          id: true,
          ticketNumber: true,
          subject: true,
          status: true,
          createdAt: true,
        },
      });

      void this.upsertSupportAlert({
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        subject: ticket.subject,
        senderName: fullName,
        category,
        transactionRef,
      });

      return reply.status(201).send(successResponse({ ticket }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('SUPPORT_CREATE_FAILED', err?.message || 'Could not submit support request', 500));
    }
  };

  // ─── ADMIN SUPPORT DESK ENDPOINTS ──────────────────────────────────────────

  public listAdminTickets = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const query = (request.query || {}) as { status?: string; category?: string };
      const where: Record<string, unknown> = {};
      if (query.status && TICKET_STATUSES.has(query.status.toUpperCase())) {
        where.status = query.status.toUpperCase();
      }
      if (query.category && TICKET_CATEGORIES.has(query.category.toUpperCase())) {
        where.category = query.category.toUpperCase();
      }

      const tickets = await prisma.supportTicket.findMany({
        where,
        orderBy: { lastMessageAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phoneNumber: true,
              kycTier: true,
              status: true,
            },
          },
          messages: {
            orderBy: { createdAt: 'asc' },
          },
        },
      });

      return reply.send(successResponse({ tickets }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('ADMIN_SUPPORT_LIST_FAILED', err?.message || 'Failed to load support tickets', 500));
    }
  };

  public getAdminTicket = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = (request.params || {}) as { id: string };
    try {
      const ticket = await prisma.supportTicket.findUnique({
        where: { id },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phoneNumber: true,
              kycTier: true,
              status: true,
            },
          },
          messages: { orderBy: { createdAt: 'asc' } },
        },
      });
      if (!ticket) {
        return reply.status(404).send(errorResponse('NOT_FOUND', 'Ticket not found', 404));
      }
      return reply.send(successResponse({ ticket }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('ADMIN_SUPPORT_GET_FAILED', err?.message || 'Failed to load ticket', 500));
    }
  };

  public replyAdminTicket = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = (request.params || {}) as { id: string };
    const body = (request.body || {}) as Record<string, unknown>;
    const text = cleanStr(body.message ?? body.body, 4000);
    const rawStatus = typeof body.status === 'string' ? body.status.toUpperCase() : 'WAITING_ON_USER';
    const nextStatus = TICKET_STATUSES.has(rawStatus) ? rawStatus : 'WAITING_ON_USER';

    if (!text) {
      return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Reply message cannot be empty.', 400));
    }

    try {
      const existing = await prisma.supportTicket.findUnique({ where: { id } });
      if (!existing) {
        return reply.status(404).send(errorResponse('NOT_FOUND', 'Support ticket not found', 404));
      }

      const admin = getAuthenticatedUser(request);
      const adminName = cleanStr(body.senderName, 80) || 'Kudi Support';

      const [createdMessage, updatedTicket] = await prisma.$transaction([
        prisma.supportMessage.create({
          data: {
            ticketId: existing.id,
            senderType: 'ADMIN',
            senderId: admin?.userId || 'admin',
            senderName: adminName,
            body: text,
          },
        }),
        prisma.supportTicket.update({
          where: { id: existing.id },
          data: {
            status: nextStatus,
            lastMessageAt: new Date(),
          },
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phoneNumber: true,
                kycTier: true,
                status: true,
              },
            },
            messages: { orderBy: { createdAt: 'asc' } },
          },
        }),
      ]);

      // Notify the customer inside the mobile wallet app + real-time Socket.io
      if (existing.userId) {
        try {
          const notif = await prisma.notification.create({
            data: {
              userId: existing.userId,
              title: `Support Reply · #${existing.ticketNumber}`,
              body: text.slice(0, 180),
              type: 'SUPPORT_REPLY',
              data: JSON.stringify({
                ticketId: existing.id,
                ticketNumber: existing.ticketNumber,
                route: '/settings/support',
              }),
            },
          });

          this.io?.to(existing.userId).emit('support:reply', {
            ticketId: existing.id,
            ticketNumber: existing.ticketNumber,
            message: createdMessage,
          });
          this.io?.to(existing.userId).emit('notification:new', notif);
        } catch {
          // Non-fatal
        }
      }

      // Mark ops alert resolved since admin responded
      void this.resolveSupportAlert(existing.id);

      return reply.status(201).send(successResponse({ message: createdMessage, ticket: updatedTicket }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('ADMIN_SUPPORT_REPLY_FAILED', err?.message || 'Could not send reply', 500));
    }
  };

  public updateAdminTicket = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = (request.params || {}) as { id: string };
    const body = (request.body || {}) as Record<string, unknown>;
    const data: Record<string, unknown> = {};

    if (body.status !== undefined) {
      const s = String(body.status).toUpperCase();
      if (!TICKET_STATUSES.has(s)) {
        return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Invalid ticket status', 400));
      }
      data.status = s;
    }
    if (body.priority !== undefined) {
      const p = String(body.priority).toUpperCase();
      if (!TICKET_PRIORITIES.has(p)) {
        return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Invalid ticket priority', 400));
      }
      data.priority = p;
    }

    try {
      const updated = await prisma.supportTicket.update({
        where: { id },
        data,
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phoneNumber: true,
              kycTier: true,
              status: true,
            },
          },
          messages: { orderBy: { createdAt: 'asc' } },
        },
      });

      if (data.status === 'RESOLVED' || data.status === 'CLOSED') {
        void this.resolveSupportAlert(id);
      }

      return reply.send(successResponse({ ticket: updated }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('ADMIN_SUPPORT_UPDATE_FAILED', err?.message || 'Could not update ticket', 500));
    }
  };

  public deleteAdminTicket = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = (request.params || {}) as { id: string };
    try {
      await prisma.supportTicket.delete({ where: { id } });
      void this.resolveSupportAlert(id);
      return reply.send(successResponse({ deletedId: id }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('ADMIN_SUPPORT_DELETE_FAILED', err?.message || 'Could not delete ticket', 500));
    }
  };
}
