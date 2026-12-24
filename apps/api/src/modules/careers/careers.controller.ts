import { FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '@kudi/database';
import { successResponse, errorResponse } from '../../utils/response';
import { getAuthenticatedUser } from '../../utils/authGuards';

const POSITION_STATUSES = new Set(['OPEN', 'DRAFT', 'CLOSED']);
const APPLICATION_STATUSES = new Set(['NEW', 'REVIEWING', 'INTERVIEWING', 'HIRED', 'ARCHIVED']);

function cleanStr(val: unknown, maxLen = 500): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function cleanUrl(val: unknown): string | null {
  const s = cleanStr(val, 500);
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  // Auto-prefix https:// if user typed github.com/foo
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(s)) return `https://${s}`;
  return s;
}

export class CareersController {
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

  // ─── PUBLIC ENDPOINTS ──────────────────────────────────────────────────────

  public listPublicPositions = async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      const positions = await prisma.careerPosition.findMany({
        where: { status: 'OPEN' },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          title: true,
          department: true,
          location: true,
          employmentType: true,
          compensation: true,
          description: true,
          requirements: true,
          createdAt: true,
        },
      });
      return reply.send(successResponse({ positions }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('CAREERS_FETCH_FAILED', err?.message || 'Failed to load open positions', 500));
    }
  };

  public submitApplication = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = (request.body || {}) as Record<string, unknown>;
      const fullName = cleanStr(body.fullName ?? body.name, 140);
      const emailRaw = cleanStr(body.email, 180);
      const roleFocus = cleanStr(body.roleFocus ?? body.role, 180);
      const portfolioUrl = cleanUrl(body.portfolioUrl ?? body.link);
      const message = cleanStr(body.message ?? body.note, 3000);
      const positionId = cleanStr(body.positionId, 80);

      if (!fullName || fullName.length < 2) {
        return reply
          .status(400)
          .send(errorResponse('VALIDATION_ERROR', 'Please enter your full name.', 400));
      }

      if (!emailRaw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
        return reply
          .status(400)
          .send(errorResponse('VALIDATION_ERROR', 'Please enter a valid email address.', 400));
      }

      let resolvedPositionId: string | null = null;
      let resolvedRoleFocus = roleFocus;

      if (positionId) {
        const pos = await prisma.careerPosition.findUnique({
          where: { id: positionId },
          select: { id: true, title: true, status: true },
        });
        if (pos && pos.status === 'OPEN') {
          resolvedPositionId = pos.id;
          if (!resolvedRoleFocus) resolvedRoleFocus = pos.title;
        }
      }

      const created = await prisma.careerApplication.create({
        data: {
          fullName,
          email: emailRaw.toLowerCase(),
          roleFocus: resolvedRoleFocus,
          portfolioUrl,
          message,
          positionId: resolvedPositionId,
          status: 'NEW',
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          roleFocus: true,
          positionId: true,
          createdAt: true,
        },
      });

      // Notify Admin Ops Inbox via OperatorAlert (non-fatal)
      void prisma.operatorAlert
        .upsert({
          where: {
            type_reference: {
              type: 'CAREER_APPLICATION',
              reference: created.id,
            },
          },
          create: {
            type: 'CAREER_APPLICATION',
            severity: 'INFO',
            status: 'OPEN',
            title: `New intro: ${created.fullName}`,
            body: `${created.roleFocus || 'Talent Network'} · ${created.email}`,
            reference: created.id,
            metadata: JSON.stringify({
              href: '/careers',
              applicationId: created.id,
              email: created.email,
              roleFocus: created.roleFocus,
            }),
          },
          update: {
            status: 'OPEN',
            title: `New intro: ${created.fullName}`,
            body: `${created.roleFocus || 'Talent Network'} · ${created.email}`,
          },
        })
        .catch(() => {});

      return reply.status(201).send(successResponse({ application: created }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('APPLICATION_SUBMIT_FAILED', err?.message || 'Could not submit application', 500));
    }
  };

  // ─── ADMIN ENDPOINTS: POSITIONS ────────────────────────────────────────────

  public listAdminPositions = async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      const positions = await prisma.careerPosition.findMany({
        orderBy: [{ createdAt: 'desc' }],
        include: {
          _count: {
            select: { applications: true },
          },
        },
      });
      return reply.send(
        successResponse({
          positions: positions.map((p) => ({
            ...p,
            applicantCount: p._count.applications,
          })),
        })
      );
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('ADMIN_POSITIONS_FETCH_FAILED', err?.message || 'Failed to load positions', 500));
    }
  };

  public createPosition = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = (request.body || {}) as Record<string, unknown>;
      const title = cleanStr(body.title, 160);
      const department = cleanStr(body.department, 80) || 'Engineering';
      const location = cleanStr(body.location, 120) || 'Remote (Nigeria / Global)';
      const employmentType = cleanStr(body.employmentType, 60) || 'Full-time';
      const compensation = cleanStr(body.compensation, 120);
      const description = cleanStr(body.description, 5000);
      const requirements = cleanStr(body.requirements, 5000);
      const rawStatus = typeof body.status === 'string' ? body.status.toUpperCase() : 'OPEN';
      const status = POSITION_STATUSES.has(rawStatus) ? rawStatus : 'OPEN';

      if (!title || title.length < 2) {
        return reply
          .status(400)
          .send(errorResponse('VALIDATION_ERROR', 'Position title is required.', 400));
      }
      if (!description || description.length < 10) {
        return reply
          .status(400)
          .send(errorResponse('VALIDATION_ERROR', 'Position description is required (at least 10 characters).', 400));
      }

      const admin = getAuthenticatedUser(request);
      const created = await prisma.careerPosition.create({
        data: {
          title,
          department,
          location,
          employmentType,
          compensation,
          description,
          requirements,
          status,
          createdBy: admin?.userId || 'admin',
        },
      });

      await this.recordAdminAudit(request, {
        action: 'CAREER_POSITION_CREATE',
        targetType: 'CAREER_POSITION',
        targetId: created.id,
        details: { title: created.title, department: created.department, status: created.status },
      });

      return reply.status(201).send(
        successResponse({
          position: { ...created, applicantCount: 0 },
        })
      );
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('POSITION_CREATE_FAILED', err?.message || 'Failed to publish position', 500));
    }
  };

  public updatePosition = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = (request.params || {}) as { id: string };
      if (!id) {
        return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Position id is required', 400));
      }

      const existing = await prisma.careerPosition.findUnique({ where: { id } });
      if (!existing) {
        return reply.status(404).send(errorResponse('NOT_FOUND', 'Position not found', 404));
      }

      const body = (request.body || {}) as Record<string, unknown>;
      const data: Record<string, unknown> = {};

      if (body.title !== undefined) {
        const t = cleanStr(body.title, 160);
        if (!t) return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Title cannot be empty', 400));
        data.title = t;
      }
      if (body.department !== undefined) data.department = cleanStr(body.department, 80) || 'Engineering';
      if (body.location !== undefined) data.location = cleanStr(body.location, 120) || 'Remote (Nigeria / Global)';
      if (body.employmentType !== undefined) data.employmentType = cleanStr(body.employmentType, 60) || 'Full-time';
      if (body.compensation !== undefined) data.compensation = cleanStr(body.compensation, 120);
      if (body.description !== undefined) {
        const d = cleanStr(body.description, 5000);
        if (!d) return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Description cannot be empty', 400));
        data.description = d;
      }
      if (body.requirements !== undefined) data.requirements = cleanStr(body.requirements, 5000);
      if (body.status !== undefined) {
        const s = String(body.status).toUpperCase();
        if (!POSITION_STATUSES.has(s)) {
          return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Invalid position status', 400));
        }
        data.status = s;
      }

      const updated = await prisma.careerPosition.update({
        where: { id },
        data,
        include: {
          _count: { select: { applications: true } },
        },
      });

      await this.recordAdminAudit(request, {
        action: 'CAREER_POSITION_UPDATE',
        targetType: 'CAREER_POSITION',
        targetId: id,
        details: {
          oldValue: { title: existing.title, status: existing.status },
          newValue: data,
        },
      });

      return reply.send(
        successResponse({
          position: { ...updated, applicantCount: updated._count.applications },
        })
      );
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('POSITION_UPDATE_FAILED', err?.message || 'Failed to update position', 500));
    }
  };

  public deletePosition = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = (request.params || {}) as { id: string };
      if (!id) {
        return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Position id is required', 400));
      }

      const existing = await prisma.careerPosition.findUnique({ where: { id }, select: { id: true } });
      if (!existing) {
        return reply.status(404).send(errorResponse('NOT_FOUND', 'Position not found', 404));
      }

      await prisma.careerPosition.delete({ where: { id } });
      await this.recordAdminAudit(request, {
        action: 'CAREER_POSITION_DELETE',
        targetType: 'CAREER_POSITION',
        targetId: id,
      });
      return reply.send(successResponse({ deletedId: id }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('POSITION_DELETE_FAILED', err?.message || 'Failed to delete position', 500));
    }
  };

  // ─── ADMIN ENDPOINTS: APPLICATIONS ─────────────────────────────────────────

  public listAdminApplications = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const query = (request.query || {}) as { status?: string; positionId?: string };
      const where: Record<string, unknown> = {};
      if (query.status && APPLICATION_STATUSES.has(query.status.toUpperCase())) {
        where.status = query.status.toUpperCase();
      }
      if (query.positionId) {
        where.positionId = query.positionId;
      }

      const applications = await prisma.careerApplication.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          position: {
            select: {
              id: true,
              title: true,
              department: true,
              status: true,
            },
          },
        },
      });

      return reply.send(successResponse({ applications }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('APPLICATIONS_FETCH_FAILED', err?.message || 'Failed to load applications', 500));
    }
  };

  public updateApplication = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = (request.params || {}) as { id: string };
      if (!id) {
        return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Application id is required', 400));
      }

      const existing = await prisma.careerApplication.findUnique({ where: { id }, select: { id: true } });
      if (!existing) {
        return reply.status(404).send(errorResponse('NOT_FOUND', 'Application not found', 404));
      }

      const body = (request.body || {}) as Record<string, unknown>;
      const data: Record<string, unknown> = {};

      if (body.status !== undefined) {
        const s = String(body.status).toUpperCase();
        if (!APPLICATION_STATUSES.has(s)) {
          return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Invalid application status', 400));
        }
        data.status = s;
      }
      if (body.adminNotes !== undefined) {
        data.adminNotes = cleanStr(body.adminNotes, 3000);
      }

      const updated = await prisma.careerApplication.update({
        where: { id },
        data,
        include: {
          position: {
            select: {
              id: true,
              title: true,
              department: true,
              status: true,
            },
          },
        },
      });

      // Resolve Ops Inbox alert once admin reviews the application
      if (data.status && data.status !== 'NEW') {
        void prisma.operatorAlert
          .updateMany({
            where: { type: 'CAREER_APPLICATION', reference: id, status: { not: 'RESOLVED' } },
            data: { status: 'RESOLVED', acknowledgedAt: new Date() },
          })
          .catch(() => {});
      }

      await this.recordAdminAudit(request, {
        action: 'CAREER_APPLICATION_UPDATE',
        targetType: 'CAREER_APPLICATION',
        targetId: id,
        details: { newValue: data },
      });

      return reply.send(successResponse({ application: updated }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('APPLICATION_UPDATE_FAILED', err?.message || 'Failed to update application', 500));
    }
  };

  public deleteApplication = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = (request.params || {}) as { id: string };
      if (!id) {
        return reply.status(400).send(errorResponse('VALIDATION_ERROR', 'Application id is required', 400));
      }

      const existing = await prisma.careerApplication.findUnique({ where: { id }, select: { id: true } });
      if (!existing) {
        return reply.status(404).send(errorResponse('NOT_FOUND', 'Application not found', 404));
      }

      await prisma.careerApplication.delete({ where: { id } });
      void prisma.operatorAlert
        .updateMany({
          where: { type: 'CAREER_APPLICATION', reference: id, status: { not: 'RESOLVED' } },
          data: { status: 'RESOLVED', acknowledgedAt: new Date() },
        })
        .catch(() => {});
      await this.recordAdminAudit(request, {
        action: 'CAREER_APPLICATION_DELETE',
        targetType: 'CAREER_APPLICATION',
        targetId: id,
      });
      return reply.send(successResponse({ deletedId: id }));
    } catch (err: any) {
      return reply
        .status(500)
        .send(errorResponse('APPLICATION_DELETE_FAILED', err?.message || 'Failed to delete application', 500));
    }
  };
}
