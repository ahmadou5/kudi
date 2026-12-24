import { Resend } from 'resend';
import sgMail from '@sendgrid/mail';
import nodemailer from 'nodemailer';

interface SendOTPEmailParams {
  toEmail: string;
  otpCode: string;
}

function resolveResendFromEmail(): string {
  const configured = (process.env.RESEND_FROM || process.env.RESEND_FROM_EMAIL || '').trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    console.warn('[Email Service] RESEND_FROM is not configured in production; using noreply@kudi.app');
    return 'Kudi <noreply@kudi.app>';
  }
  return 'onboarding@resend.dev';
}

export async function sendTransactionalEmail(
  to: string,
  subject: string,
  html: string,
  text?: string
): Promise<boolean> {
  const recipient = (to || '').trim();
  if (!recipient || !recipient.includes('@')) {
    return false;
  }

  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const sendgridApiKey = (process.env.SENDGRID_API_KEY || '').trim();
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();

  // 1. Prioritize Resend if API Key present
  if (resendApiKey && resendApiKey.startsWith('re_')) {
    try {
      const resend = new Resend(resendApiKey);
      const fromEmail = resolveResendFromEmail();

      const data = await resend.emails.send({
        from: fromEmail,
        to: recipient,
        subject,
        html,
        ...(text ? { text } : {}),
      });

      if (data.error) {
        console.error('[Resend Mail Error]', data.error);
      } else {
        console.log(`[Email Service] Dispatched email via Resend to ${recipient} (ID: ${data.data?.id})`);
        return true;
      }
    } catch (err: any) {
      console.error('[Resend Exception Error]', err?.message || err);
    }
  }

  // 2. Try SendGrid if API Key present
  if (sendgridApiKey && sendgridApiKey.startsWith('SG.')) {
    try {
      sgMail.setApiKey(sendgridApiKey);
      const fromEmail = (process.env.SENDGRID_FROM_EMAIL || 'noreply@kudi.app').trim();
      await sgMail.send({
        to: recipient,
        from: fromEmail,
        subject,
        html,
        ...(text ? { text } : {}),
      });
      console.log(`[Email Service] Dispatched email via SendGrid to ${recipient}`);
      return true;
    } catch (err: any) {
      console.error('[SendGrid Mail Error]', err?.response?.body || err?.message || err);
    }
  }

  // 3. Try Nodemailer / Standard SMTP if configured
  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: Number(process.env.SMTP_PORT) === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });

      const fromEmail = (process.env.SMTP_FROM || 'noreply@kudi.app').trim();
      await transporter.sendMail({
        from: fromEmail,
        to: recipient,
        subject,
        text: text || subject,
        html,
      });

      console.log(`[Email Service] Dispatched email via SMTP to ${recipient}`);
      return true;
    } catch (err: any) {
      console.error('[SMTP Mail Error]', err?.message || err);
    }
  }

  console.warn('[Email Service] No active email provider configured (RESEND_API_KEY, SENDGRID_API_KEY, or SMTP_PASS).');
  return false;
}

export async function sendOTPEmail({ toEmail, otpCode }: SendOTPEmailParams): Promise<boolean> {
  const emailHtml = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px; background-color: #0d0e12; color: #ffffff; border-radius: 16px; border: 1px solid #1f222e;">
      <div style="text-align: center; margin-bottom: 24px;">
        <h1 style="color: #ffffff; font-size: 24px; font-weight: 800; margin: 0; letter-spacing: -0.5px;">KUDI</h1>
        <p style="color: #8f92a1; font-size: 14px; margin-top: 4px;">Self-Custodial Local Payouts</p>
      </div>
      <div style="background-color: #151821; border-radius: 12px; padding: 24px; text-align: center; border: 1px solid #262938;">
        <p style="color: #a0a5b5; font-size: 14px; margin-top: 0;">Your 6-digit verification code is:</p>
        <div style="font-size: 36px; font-weight: 900; letter-spacing: 8px; color: #3b82f6; margin: 16px 0; font-family: monospace;">${otpCode}</div>
        <p style="color: #6b7280; font-size: 12px; margin-bottom: 0;">Code expires in 10 minutes. Do not share this code with anyone.</p>
      </div>
    </div>
  `;

  return sendTransactionalEmail(
    toEmail,
    `${otpCode} is your Kudi security code`,
    emailHtml,
    `Your Kudi verification code is: ${otpCode}`
  );
}
