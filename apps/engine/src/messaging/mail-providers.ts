import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';

/**
 * The email services the engine can send through, all with the same shape so MailService can try them
 * in order (MAIL_DRIVERS) and fall back to the next when one refuses or is down.
 */

export interface MailAttachment {
  filename: string;
  contentType: string;
  content: Buffer;
}

/** One message, in the form every service understands (plus the ready-made MIME for SES, when we have it). */
export interface ProviderMessage {
  /** "Name <address>" or a bare address. */
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  attachments?: MailAttachment[];
  /** SES only. */
  configurationSet?: string;
  /** A ready-made MIME message: SES sends it as is; the others use the parts above. */
  raw?: string;
}

export class ProviderError extends Error {
  constructor(
    readonly provider: string,
    /** True when the service refused this message (bad address, unverified sender, sandbox, limits). */
    readonly refusal: boolean,
    message: string,
    readonly status?: number,
  ) {
    super(`${provider}: ${message}`);
    this.name = 'ProviderError';
  }
}

export interface MailProvider {
  readonly name: string;
  /** Returns the service's message id. Throws ProviderError. */
  send(m: ProviderMessage): Promise<string>;
}

/** "i-jobs <no-reply@x>" → { name: "i-jobs", address: "no-reply@x" }. */
export function splitAddress(value: string): { name?: string; address: string } {
  const m = value.match(/^\s*"?([^"<]*?)"?\s*<\s*([^>\s]+)\s*>\s*$/);
  if (m) return { name: m[1].trim() || undefined, address: m[2] };
  return { address: value.trim() };
}

/** Plain text as simple HTML, for services that need an HTML part (Brevo). Links stay clickable. */
export function textToHtml(text: string): string {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const linked = esc.replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`);
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#16161d">${linked
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
    .join('')}</div>`;
}

type Fetch = typeof fetch;

async function postJson(provider: string, f: Fetch, url: string, headers: Record<string, string>, body: unknown) {
  let res: Response;
  try {
    res = await f(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new ProviderError(provider, false, `no answer (${(e as Error).message})`);
  }
  const text = await res.text().catch(() => '');
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    // 4xx (other than rate limits) means this message or this account was refused; 5xx and 429 mean try later.
    const refusal = res.status >= 400 && res.status < 500 && res.status !== 429;
    throw new ProviderError(provider, refusal, `HTTP ${res.status} ${text.slice(0, 300)}`, res.status);
  }
  return json;
}

/** Amazon SES (API v2). */
export class SesProvider implements MailProvider {
  readonly name = 'ses';
  private static readonly REFUSALS = new Set(['MessageRejected', 'MailFromDomainNotVerifiedException', 'AccountSuspendedException', 'SendingPausedException', 'LimitExceededException', 'TooManyRequestsException', 'BadRequestException']);
  constructor(readonly client: Pick<SESv2Client, 'send'>) {}

  async send(m: ProviderMessage): Promise<string> {
    const command = m.raw
      ? new SendEmailCommand({
          FromEmailAddress: m.from,
          Destination: { ToAddresses: [m.to] },
          ConfigurationSetName: m.configurationSet,
          Content: { Raw: { Data: Buffer.from(m.raw, 'utf8') } },
        })
      : new SendEmailCommand({
          FromEmailAddress: m.from,
          Destination: { ToAddresses: [m.to] },
          ReplyToAddresses: m.replyTo ? [m.replyTo] : undefined,
          ConfigurationSetName: m.configurationSet,
          Content: {
            Simple: {
              Subject: { Data: m.subject, Charset: 'UTF-8' },
              Body: {
                Text: { Data: m.text, Charset: 'UTF-8' },
                ...(m.html ? { Html: { Data: m.html, Charset: 'UTF-8' } } : {}),
              },
            },
          },
        });
    try {
      const out = await this.client.send(command);
      return out.MessageId ?? '';
    } catch (e) {
      const name = (e as { name?: string })?.name ?? 'Error';
      throw new ProviderError('ses', SesProvider.REFUSALS.has(name), `${name}: ${(e as Error).message}`);
    }
  }
}

/** Resend: https://resend.com/docs/api-reference/emails/send-email */
export class ResendProvider implements MailProvider {
  readonly name = 'resend';
  constructor(private readonly apiKey: string, private readonly f: Fetch = fetch) {}

  async send(m: ProviderMessage): Promise<string> {
    const json = await postJson(this.name, this.f, 'https://api.resend.com/emails', { Authorization: `Bearer ${this.apiKey}` }, {
      from: m.from,
      to: [m.to],
      subject: m.subject,
      text: m.text,
      ...(m.html ? { html: m.html } : {}),
      ...(m.replyTo ? { reply_to: m.replyTo } : {}),
      ...(m.headers ? { headers: m.headers } : {}),
      ...(m.attachments?.length
        ? { attachments: m.attachments.map((a) => ({ filename: a.filename, content: a.content.toString('base64'), content_type: a.contentType })) }
        : {}),
    });
    return String(json.id ?? '');
  }
}

/** Brevo: https://developers.brevo.com/reference/send-transac-email (needs an HTML part). */
export class BrevoProvider implements MailProvider {
  readonly name = 'brevo';
  constructor(private readonly apiKey: string, private readonly f: Fetch = fetch) {}

  async send(m: ProviderMessage): Promise<string> {
    const from = splitAddress(m.from);
    const json = await postJson(this.name, this.f, 'https://api.brevo.com/v3/smtp/email', { 'api-key': this.apiKey }, {
      sender: { email: from.address, ...(from.name ? { name: from.name.slice(0, 70) } : {}) },
      to: [{ email: m.to }],
      subject: m.subject,
      textContent: m.text,
      htmlContent: m.html ?? textToHtml(m.text),
      ...(m.replyTo ? { replyTo: { email: splitAddress(m.replyTo).address } } : {}),
      ...(m.headers ? { headers: m.headers } : {}),
      ...(m.attachments?.length ? { attachment: m.attachments.map((a) => ({ name: a.filename, content: a.content.toString('base64') })) } : {}),
    });
    return String(json.messageId ?? '');
  }
}

/** Zoho ZeptoMail: https://www.zoho.com/zeptomail/help/api/email-sending.html */
export class ZeptoMailProvider implements MailProvider {
  readonly name = 'zeptomail';
  constructor(
    private readonly token: string,
    private readonly url = 'https://api.zeptomail.com/v1.1/email',
    private readonly f: Fetch = fetch,
  ) {}

  async send(m: ProviderMessage): Promise<string> {
    const from = splitAddress(m.from);
    const token = this.token.replace(/^Zoho-enczapikey\s+/i, '');
    const json = await postJson(this.name, this.f, this.url, { Authorization: `Zoho-enczapikey ${token}` }, {
      from: { address: from.address, ...(from.name ? { name: from.name } : {}) },
      to: [{ email_address: { address: m.to } }],
      subject: m.subject,
      textbody: m.text,
      ...(m.html ? { htmlbody: m.html } : {}),
      ...(m.replyTo ? { reply_to: [{ address: splitAddress(m.replyTo).address }] } : {}),
      ...(m.headers ? { mime_headers: m.headers } : {}),
      ...(m.attachments?.length
        ? { attachments: m.attachments.map((a) => ({ name: a.filename, mime_type: a.contentType, content: a.content.toString('base64') })) }
        : {}),
    });
    return String(json.request_id ?? json.data?.[0]?.additional_info?.[0] ?? '');
  }
}
