import { Inject, Injectable, Logger } from '@nestjs/common';
import { SESv2Client } from '@aws-sdk/client-sesv2';
import { Problem } from '../common/problem';
import { AppConfig, CONFIG, mailDrivers } from '../config/config';
import {
  BrevoProvider,
  MailAttachment,
  MailProvider,
  ProviderError,
  ResendProvider,
  SesProvider,
  ZeptoMailProvider,
} from './mail-providers';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  from?: string;
  replyTo?: string;
  configurationSet?: string;
}

/** An application email: the ready-made MIME for SES, and its parts for the other services. */
export interface RawMail {
  from: string;
  to: string;
  raw: string;
  configurationSet: string;
  parts?: {
    from: string;
    replyTo?: string;
    subject: string;
    text: string;
    headers?: Record<string, string>;
    attachments?: MailAttachment[];
  };
}

/** How long a service that just failed is tried last instead of first. */
const COOL_DOWN_MS = 10 * 60_000;

/**
 * Account emails (sign-in codes, alerts, parent approvals) and application emails from relay addresses.
 *
 * MAIL_DRIVERS lists the services to send through, in order (ses, resend, brevo, zeptomail). Each email
 * goes through the first that accepts it: when one refuses it (for example SES's sandbox, which only
 * sends to verified addresses) or is down, the next is tried. A service that just failed is tried last
 * for ten minutes. MAIL_DRIVER=console logs instead of sending and keeps an outbox for tests.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');
  readonly providers: MailProvider[];
  private readonly failedAt = new Map<string, number>();
  readonly outbox: OutgoingMail[] = [];
  /** Raw (MIME) messages sent with the console driver, for tests. */
  readonly rawOutbox: RawMail[] = [];

  constructor(@Inject(CONFIG) private readonly config: AppConfig) {
    this.providers = mailDrivers(config)
      .filter((d) => d !== 'console')
      .map((d): MailProvider => {
        switch (d) {
          case 'ses':
            return new SesProvider(new SESv2Client({ region: config.AWS_REGION }));
          case 'resend':
            return new ResendProvider(config.RESEND_API_KEY ?? '');
          case 'brevo':
            return new BrevoProvider(config.BREVO_API_KEY ?? '');
          case 'zeptomail':
            return new ZeptoMailProvider(config.ZEPTOMAIL_TOKEN ?? '', config.ZEPTOMAIL_API_URL);
        }
      });
  }

  async send(mail: OutgoingMail): Promise<string | undefined> {
    if (!this.providers.length) {
      this.outbox.push(mail);
      if (this.config.NODE_ENV !== 'test') this.logger.log(`[console mail] to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
      return undefined;
    }
    return this.deliver(mail.to, (p) =>
      p.send({
        from: mail.from ?? this.config.MAIL_FROM_ACCOUNT,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        replyTo: mail.replyTo,
        configurationSet: p.name === 'ses' ? (mail.configurationSet ?? this.config.SES_CONFIGURATION_SET_ACCOUNT) : undefined,
      }),
    );
  }

  /**
   * An application email. SES sends the ready-made MIME; the other services send its parts. Returns the
   * service's message id (prefixed with the service's name when it isn't SES, so SES bounce reports
   * still match theirs).
   */
  async sendRaw(m: RawMail): Promise<string> {
    if (!this.providers.length) {
      this.rawOutbox.push(m);
      return `console-${this.rawOutbox.length}-${Date.now()}`;
    }
    return this.deliver(m.to, async (p) => {
      if (p.name === 'ses') return p.send({ from: m.from, to: m.to, subject: '', text: '', raw: m.raw, configurationSet: m.configurationSet });
      if (!m.parts) throw new ProviderError(p.name, true, 'this email can only go through SES');
      return `${p.name}:${await p.send({ ...m.parts, to: m.to })}`;
    });
  }

  /** Tries each service in turn until one accepts the email. */
  private async deliver(to: string, attempt: (p: MailProvider) => Promise<string>): Promise<string> {
    const now = Date.now();
    const recent = (p: MailProvider) => now - (this.failedAt.get(p.name) ?? 0) < COOL_DOWN_MS;
    const order = [...this.providers.filter((p) => !recent(p)), ...this.providers.filter(recent)];
    const errors: unknown[] = [];
    for (const p of order) {
      try {
        const id = await attempt(p);
        this.failedAt.delete(p.name);
        if (errors.length) this.logger.log(`sent to ${hide(to)} through ${p.name} after ${errors.length} failed`);
        return id;
      } catch (e) {
        errors.push(e);
        this.failedAt.set(p.name, now);
        this.logger.warn(`${p.name} didn't send an email to ${hide(to)}: ${(e as Error).message.slice(0, 300)}`);
      }
    }
    // Nobody sent it. If every service refused this message, say so clearly (503); if any was down or
    // failed in another way, throw that error so queued work is retried.
    const other = errors.find((e) => !(e instanceof ProviderError && e.refusal));
    if (!other) {
      throw Problem.unavailable('email_not_sent', 'We couldn’t send an email to that address just now. Try again in a little while, or use a different address.');
    }
    if (other instanceof ProviderError && other.provider === 'ses' && errors.length === 1) {
      // Keep SES's own error name, as before.
      const name = other.message.match(/^ses: (\w+):/)?.[1];
      if (name) throw Object.assign(new Error(other.message), { name });
    }
    throw other;
  }
}

const hide = (to: string) => to.replace(/^(.).*@/, '$1…@');
