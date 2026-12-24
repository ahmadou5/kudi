import crypto from 'node:crypto';
import { FastifyReply, FastifyRequest } from 'fastify';
import type { Server as SocketIOServer } from 'socket.io';
import { prisma } from '@kudi/database';
import { escapeHtml } from '@kudi/receipts';
import { successResponse, errorResponse } from '../../utils/response';
import { getAuthenticatedUser } from '../../utils/authGuards';
import { sendTransactionalEmail } from '../../services/emailService';
import { sendPushNotification } from '../../lib/notifications';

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
  const digits = crypto.randomInt(100000, 1000000);
  const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const suffix = alpha[crypto.randomInt(0, alpha.length)];
  return `KUD-${digits}${suffix}`;
}

async function createTicketWithRetry<T>(creator: (ticketNumber: string) => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await creator(generateTicketNumber());
    } catch (err: any) {
      lastErr = err;
      if (err?.code === 'P2002') {
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export class SupportController {
  constructor(private readonly io?: SocketIOServer) {}

  private async recordAdminAudit(
    request: FastifyRequest,
    params: { action: string; targetType: string; targetId: string; details?: Record<string, unknown> }
  ): Promise<void> {
    const actor = getAuthenticatedUser(request);
    try {
      await prisma.adminAuditLog.create({
        data: {
          actorId: actor?.userId ?? null,
          actorEmail: actor?.email ?? (request.headers['x-admin-key'] ? 'admin-key' : null),
          action: params.action,
          targetType: params.targetType,
          targetId: params.targetId,
          details: params.details ? JSON.stringify(params.details) : null,
        },
      });
    } catch {
      // Non-fatal
    }
  }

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
        take: 100,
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

      const ticket = await createTicketWithRetry((ticketNumber) =>
        prisma.supportTicket.create({
          data: {
            ticketNumber,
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
        })
      );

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

      if (ticket.status === 'CLOSED') {
        return reply.status(400).send(
          errorResponse('TICKET_CLOSED', 'This support ticket is closed. Please open a new request if you still need help.', 400)
        );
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

      const priority =
        category === 'TRANSACTION_ISSUE' || category === 'PAYOUT' ? 'HIGH' : 'NORMAL';

      // Security: NEVER associate an unauthenticated public ticket with an existing userId by unverified email
      const ticket = await createTicketWithRetry((ticketNumber) =>
        prisma.supportTicket.create({
          data: {
            ticketNumber,
            userId: null,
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
                senderId: null,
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
        })
      );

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
      const query = (request.query || {}) as { status?: string; category?: string; limit?: string; offset?: string };
      const where: Record<string, unknown> = {};
      if (query.status && TICKET_STATUSES.has(query.status.toUpperCase())) {
        where.status = query.status.toUpperCase();
      }
      if (query.category && TICKET_CATEGORIES.has(query.category.toUpperCase())) {
        where.category = query.category.toUpperCase();
      }

      let limit = parseInt(query.limit || '50', 10);
      if (!Number.isFinite(limit) || limit <= 0) limit = 50;
      limit = Math.min(limit, 200);

      let offset = parseInt(query.offset || '0', 10);
      if (!Number.isFinite(offset) || offset < 0) offset = 0;

      const [tickets, total] = await Promise.all([
        prisma.supportTicket.findMany({
          where,
          orderBy: { lastMessageAt: 'desc' },
          take: limit,
          skip: offset,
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
        }),
        prisma.supportTicket.count({ where }),
      ]);

      return reply.send(successResponse({ tickets, total, limit, offset }));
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
      const existing = await prisma.supportTicket.findUnique({
        where: { id },
        include: { user: { select: { expoPushToken: true, email: true } } },
      });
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

      // Notify app customer via in-app Notification, Socket.io, AND Expo Push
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

          if (existing.user?.expoPushToken) {
            void sendPushNotification(existing.user.expoPushToken, 'SUPPORT_REPLY', {
              ticketId: existing.id,
              ticketNumber: existing.ticketNumber,
              body: text,
            }).catch(() => {});
          }
        } catch {
          // Non-fatal
        }
      }

      // Send transactional email reply to both web & app users with real email
      const recipientEmail = existing.email || existing.user?.email;
      if (recipientEmail && !recipientEmail.endsWith('@kudi.app')) {
        const html = `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; background: #0d0e12; color: #fff; border-radius: 12px;">
            <h2 style="margin-top:0;">Kudi Support · Ticket #${escapeHtml(existing.ticketNumber)}</h2>
            <p style="color:#9ca3af;">Subject: ${escapeHtml(existing.subject)}</p>
            <div style="background:#161b26; padding:16px; border-radius:10px; border:1px solid #262938; white-space:pre-wrap;">${escapeHtml(text)}</div>
            <p style="color:#6b7280; font-size:12px; margin-top:16px;">Replied by ${escapeHtml(adminName)} · Kudi Support</p>
          </div>
        `;
        void sendTransactionalEmail(
          recipientEmail,
          `Re: [Ticket #${existing.ticketNumber}] ${existing.subject}`,
          html,
          `${adminName}: ${text}`
        ).catch(() => {});
      }

      void this.resolveSupportAlert(existing.id);
      await this.recordAdminAudit(request, {
        action: 'SUPPORT_TICKET_REPLY',
        targetType: 'SUPPORT_TICKET',
        targetId: existing.id,
        details: { ticketNumber: existing.ticketNumber, oldStatus: existing.status, newStatus: nextStatus },
      });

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
      const existing = await prisma.supportTicket.findUnique({ where: { id }, select: { status: true, priority: true } });
      if (!existing) {
        return reply.status(404).send(errorResponse('NOT_FOUND', 'Support ticket not found', 404));
      }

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

      await this.recordAdminAudit(request, {
        action: 'SUPPORT_TICKET_UPDATE',
        targetType: 'SUPPORT_TICKET',
        targetId: id,
        details: { oldValue: existing, newValue: data },
      });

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
      const existing = await prisma.supportTicket.findUnique({ where: { id }, select: { ticketNumber: true } });
      await prisma.supportTicket.delete({ where: { id } });
      void this.resolveSupportAlert(id);
      await this.recordAdminAudit(request, {
        action: 'SUPPORT_TICKET_DELETE',
        targetType: 'SUPPORT_TICKET',
        targetId: id,
        details: { ticketNumber: existing?.ticketNumber ?? null },
      });
      return reply.send(successResponse({ deletedId: id }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('ADMIN_SUPPORT_DELETE_FAILED', err?.message || 'Could not delete ticket', 500));
    }
  };
}
