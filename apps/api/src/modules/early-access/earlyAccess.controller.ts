import { FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../../lib/prisma';
import { sendTransactionalEmail } from '../../services/emailService';
import { errorResponse, successResponse } from '../../utils/response';

const ALLOWED_PLATFORMS = new Set(['ANDROID', 'IOS', 'BOTH']);
const ALLOWED_STATUSES = new Set(['WAITLISTED', 'INVITED', 'ACTIVE']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const HISTORY_CONFIG_KEY = 'early_access_email_history';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildBrandedEmailHtml(subject: string, messageBody: string, recipientName?: string | null): string {
  const greeting = recipientName ? `<p style="color:#e5e7eb;font-size:14px;margin:0 0 14px;">Hi ${escapeHtml(recipientName)},</p>` : '';
  return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px 24px;background-color:#0d0e12;color:#ffffff;border-radius:16px;border:1px solid #1f222e;">
      <div style="margin-bottom:20px;border-bottom:1px solid #1f222e;padding-bottom:16px;">
        <span style="display:inline-block;font-size:18px;font-weight:800;letter-spacing:0.08em;color:#ffffff;">KUDI</span>
        <span style="display:inline-block;margin-left:8px;font-size:11px;font-weight:700;color:#22c55e;text-transform:uppercase;letter-spacing:0.08em;">Early Access</span>
      </div>
      <h2 style="margin:0 0 14px;font-size:18px;line-height:1.35;color:#ffffff;">${escapeHtml(subject)}</h2>
      ${greeting}
      <div style="color:#d1d5db;font-size:14px;line-height:1.65;white-space:pre-wrap;">${escapeHtml(messageBody)}</div>
      <p style="color:#6b7280;font-size:12px;margin-top:28px;padding-top:16px;border-top:1px solid #1f222e;">
        You're receiving this because you joined the Kudi Early Access waitlist.
      </p>
    </div>
  `;
}

export class EarlyAccessController {
  // POST /api/v1/early-access (public)
  submitInterest = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = (request.body || {}) as Record<string, unknown>;
    const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
    const rawPlatform = typeof body.platform === 'string' ? body.platform.trim().toUpperCase() : 'ANDROID';
    const platform = ALLOWED_PLATFORMS.has(rawPlatform) ? rawPlatform : 'ANDROID';
    const source = typeof body.source === 'string' ? body.source.trim().slice(0, 60) || 'WEB' : 'WEB';

    if (!rawEmail || rawEmail.length > 180 || !EMAIL_REGEX.test(rawEmail)) {
      return reply
        .status(400)
        .send(errorResponse('INVALID_EMAIL', 'Please enter a valid email address.', 400));
    }

    try {
      const existing = await prisma.earlyAccessSignup.findUnique({ where: { email: rawEmail } });

      if (existing) {
        const updated = await prisma.earlyAccessSignup.update({
          where: { id: existing.id },
          data: {
            ...(fullName && !existing.fullName ? { fullName } : {}),
            platform: existing.platform === platform ? existing.platform : 'BOTH',
          },
        });

        return reply.status(200).send(
          successResponse(
            {
              id: updated.id,
              email: updated.email,
              platform: updated.platform,
              alreadyRegistered: true,
            },
            "You're already on the Kudi Early Access list — we'll email you as soon as your invite is ready."
          )
        );
      }

      const created = await prisma.earlyAccessSignup.create({
        data: {
          email: rawEmail,
          fullName: fullName || null,
          platform,
          source,
          status: 'WAITLISTED',
        },
      });

      // Best-effort confirmation email (non-blocking)
      void sendTransactionalEmail(
        created.email,
        "You're on the Kudi Early Access list",
        buildBrandedEmailHtml(
          "You're on the Kudi Early Access list",
          `Thanks for requesting early access to Kudi (${platform === 'BOTH' ? 'Android & iOS' : platform === 'IOS' ? 'iOS TestFlight' : 'Android'}).\n\nWe'll notify you as soon as the verified release build and invite link are ready.`,
          created.fullName
        ),
        `Thanks for requesting early access to Kudi! We'll email you as soon as your invite is ready.`
      ).catch(() => {});

      return reply.status(201).send(
        successResponse(
          {
            id: created.id,
            email: created.email,
            platform: created.platform,
            alreadyRegistered: false,
          },
          "You're on the Early Access list! We'll send updates straight to your inbox."
        )
      );
    } catch (err: any) {
      request.log.error(err);
      return reply
        .status(500)
        .send(errorResponse('EARLY_ACCESS_ERROR', 'Unable to save early access request right now.', 500));
    }
  };

  // GET /api/v1/admin/early-access
  listAdminSignups = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const [signups, historyRow] = await Promise.all([
        prisma.earlyAccessSignup.findMany({
          orderBy: { createdAt: 'desc' },
        }),
        prisma.appConfig.findUnique({ where: { key: HISTORY_CONFIG_KEY } }),
      ]);

      let emailHistory: Array<Record<string, unknown>> = [];
      if (historyRow?.value) {
        try {
          const parsed = JSON.parse(historyRow.value);
          if (Array.isArray(parsed)) emailHistory = parsed;
        } catch {
          // ignore malformed history
        }
      }

      const summary = {
        total: signups.length,
        waitlisted: signups.filter((s) => s.status === 'WAITLISTED').length,
        invited: signups.filter((s) => s.status === 'INVITED').length,
        active: signups.filter((s) => s.status === 'ACTIVE').length,
        android: signups.filter((s) => s.platform === 'ANDROID' || s.platform === 'BOTH').length,
        ios: signups.filter((s) => s.platform === 'IOS' || s.platform === 'BOTH').length,
      };

      return reply.send(
        successResponse({
          signups,
          summary,
          emailHistory,
        })
      );
    } catch (err: any) {
      request.log.error(err);
      return reply
        .status(500)
        .send(errorResponse('EARLY_ACCESS_LIST_FAILED', 'Failed to load early access signups.', 500));
    }
  };

  // PATCH /api/v1/admin/early-access/:id
  updateSignup = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const body = (request.body || {}) as Record<string, unknown>;

    const data: Record<string, unknown> = {};
    if (typeof body.status === 'string') {
      const normalized = body.status.trim().toUpperCase();
      if (!ALLOWED_STATUSES.has(normalized)) {
        return reply
          .status(400)
          .send(errorResponse('INVALID_STATUS', 'Status must be WAITLISTED, INVITED, or ACTIVE.', 400));
      }
      data.status = normalized;
    }
    if (typeof body.notes === 'string') {
      data.notes = body.notes.trim().slice(0, 1000) || null;
    }

    if (Object.keys(data).length === 0) {
      return reply
        .status(400)
        .send(errorResponse('NO_UPDATES', 'Provide status or notes to update.', 400));
    }

    try {
      const updated = await prisma.earlyAccessSignup.update({
        where: { id },
        data,
      });
      return reply.send(successResponse(updated, 'Early access signup updated.'));
    } catch (err: any) {
      if (err?.code === 'P2025') {
        return reply.status(404).send(errorResponse('NOT_FOUND', 'Signup not found.', 404));
      }
      request.log.error(err);
      return reply
        .status(500)
        .send(errorResponse('UPDATE_FAILED', 'Failed to update early access signup.', 500));
    }
  };

  // DELETE /api/v1/admin/early-access/:id
  deleteSignup = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    try {
      await prisma.earlyAccessSignup.delete({ where: { id } });
      return reply.send(successResponse({ id }, 'Early access signup removed.'));
    } catch (err: any) {
      if (err?.code === 'P2025') {
        return reply.status(404).send(errorResponse('NOT_FOUND', 'Signup not found.', 404));
      }
      request.log.error(err);
      return reply
        .status(500)
        .send(errorResponse('DELETE_FAILED', 'Failed to delete early access signup.', 500));
    }
  };

  // POST /api/v1/admin/early-access/email
  sendUpdateEmail = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = (request.body || {}) as Record<string, unknown>;
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const messageBody = typeof body.body === 'string' ? body.body.trim() : '';
    const audience = typeof body.audience === 'string' ? body.audience.trim().toUpperCase() : 'ALL';
    const recipientIds = Array.isArray(body.recipientIds)
      ? body.recipientIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      : [];
    const markInvited = Boolean(body.markInvited);

    if (!subject || subject.length < 2) {
      return reply
        .status(400)
        .send(errorResponse('INVALID_SUBJECT', 'Please enter an email subject.', 400));
    }
    if (!messageBody || messageBody.length < 4) {
      return reply
        .status(400)
        .send(errorResponse('INVALID_BODY', 'Please enter an email message.', 400));
    }

    try {
      let recipients;
      if (recipientIds.length > 0) {
        recipients = await prisma.earlyAccessSignup.findMany({
          where: { id: { in: recipientIds } },
        });
      } else {
        const where: Record<string, unknown> = {};
        if (audience === 'WAITLISTED' || audience === 'INVITED' || audience === 'ACTIVE') {
          where.status = audience;
        } else if (audience === 'ANDROID') {
          where.platform = { in: ['ANDROID', 'BOTH'] };
        } else if (audience === 'IOS') {
          where.platform = { in: ['IOS', 'BOTH'] };
        }
        recipients = await prisma.earlyAccessSignup.findMany({ where });
      }

      if (recipients.length === 0) {
        return reply
          .status(400)
          .send(errorResponse('NO_RECIPIENTS', 'No matching early access subscribers found.', 400));
      }

      let sent = 0;
      let failed = 0;
      const deliveredIds: string[] = [];

      // Bounded batches of 10 so we don't overwhelm Resend / SendGrid / SMTP
      for (let i = 0; i < recipients.length; i += 10) {
        const batch = recipients.slice(i, i + 10);
        const results = await Promise.all(
          batch.map(async (r) => {
            const html = buildBrandedEmailHtml(subject, messageBody, r.fullName);
            const ok = await sendTransactionalEmail(r.email, subject, html, messageBody).catch(() => false);
            return { id: r.id, ok };
          })
        );
        for (const res of results) {
          if (res.ok) {
            sent += 1;
            deliveredIds.push(res.id);
          } else {
            failed += 1;
          }
        }
      }

      const now = new Date();
      if (deliveredIds.length > 0) {
        await prisma.earlyAccessSignup.updateMany({
          where: { id: { in: deliveredIds } },
          data: {
            lastEmailedAt: now,
            ...(markInvited ? { status: 'INVITED' } : {}),
          },
        });
      }

      const record = {
        id: `ea_mail_${Date.now()}`,
        subject,
        body: messageBody,
        audience: recipientIds.length > 0 ? `SELECTED (${recipientIds.length})` : audience,
        targeted: recipients.length,
        sent,
        failed,
        markInvited,
        sentAt: now.toISOString(),
      };

      try {
        const existing = await prisma.appConfig.findUnique({ where: { key: HISTORY_CONFIG_KEY } });
        let history: Array<Record<string, unknown>> = [];
        if (existing?.value) {
          try {
            const parsed = JSON.parse(existing.value);
            if (Array.isArray(parsed)) history = parsed;
          } catch {}
        }
        history = [record, ...history].slice(0, 30);
        await prisma.appConfig.upsert({
          where: { key: HISTORY_CONFIG_KEY },
          create: { key: HISTORY_CONFIG_KEY, value: JSON.stringify(history) },
          update: { value: JSON.stringify(history) },
        });
      } catch {
        // non-fatal history persistence error
      }

      const note =
        sent === 0 && failed > 0
          ? 'Email provider is not configured (set RESEND_API_KEY, SENDGRID_API_KEY, or SMTP credentials in API env).'
          : `Sent ${sent} of ${recipients.length} early access update email${recipients.length === 1 ? '' : 's'}.`;

      return reply.send(successResponse(record, note));
    } catch (err: any) {
      request.log.error(err);
      return reply
        .status(500)
        .send(errorResponse('EMAIL_SEND_FAILED', 'Failed to send early access update emails.', 500));
    }
  };
}

