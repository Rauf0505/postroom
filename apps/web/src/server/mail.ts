import type { Transporter } from 'nodemailer';
import { getEnv } from './env';
import { ServiceUnavailableError } from './errors';

interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * SMTP mail. Without SMTP it logs in non-production and refuses in production
 * rather than pretending an email was sent.
 */
export class MailService {
  private transporter: Transporter | null = null;

  private async getTransporter(): Promise<Transporter> {
    if (this.transporter) return this.transporter;
    const env = getEnv();
    const nodemailer = await import('nodemailer');
    this.transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT ?? 1025,
      secure: env.SMTP_SECURE === 'true',
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
      pool: true,
      maxConnections: 3,
    });
    return this.transporter;
  }

  async send(message: MailMessage): Promise<void> {
    const env = getEnv();
    if (!env.SMTP_HOST) {
      if (env.NODE_ENV === 'production') throw new Error('SMTP is not configured. Cannot send email in production.');
      console.warn(`[mail:dev] To: ${message.to} | ${message.subject}\n${message.text}`);
      return;
    }
    const transporter = await this.getTransporter();
    try {
      await transporter.sendMail({
        from: env.SMTP_FROM,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
    } catch (err) {
      console.error('[mail] SMTP send failed:', err instanceof Error ? err.message : String(err));
      throw new ServiceUnavailableError('Email could not be sent right now. Please try again in a moment.');
    }
  }
}

export const mail = new MailService();
