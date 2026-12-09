import { getEnv } from './env';

interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/**
 * SMTP mail. Without SMTP it logs in non-production and refuses in production
 * rather than pretending an email was sent.
 */
export class MailService {
  async send(message: MailMessage): Promise<void> {
    const env = getEnv();
    if (!env.SMTP_HOST) {
      if (env.NODE_ENV === 'production') throw new Error('SMTP is not configured. Cannot send email in production.');
      console.warn(`[mail:dev] To: ${message.to} | ${message.subject}\n${message.text}`);
      return;
    }
    const nodemailer = await import('nodemailer');
    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT ?? 1025,
      secure: env.SMTP_SECURE === 'true',
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    });
    await transporter.sendMail({ from: env.SMTP_FROM, to: message.to, subject: message.subject, text: message.text });
  }
}

export const mail = new MailService();
