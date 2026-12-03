import { loadConfig, mailDrivers, type AppConfig } from '../src/config/config';
import { Problem } from '../src/common/problem';
import { MailService } from '../src/messaging/mail.service';
import { BrevoProvider, ResendProvider, ZeptoMailProvider, splitAddress, textToHtml } from '../src/messaging/mail-providers';

/** Several email services in order (MAIL_DRIVERS): the first that accepts an email sends it. No real calls. */
type Call = { url: string; headers: Record<string, string>; body: any };
function fakeFetch(answers: Record<string, { status: number; body: unknown } | 'down'>) {
  const calls: Call[] = [];
  const f = (async (url: string, init: any) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const host = new URL(url).host;
    const a = answers[host];
    if (!a || a === 'down') throw new TypeError('fetch failed');
    return new Response(JSON.stringify(a.body), { status: a.status });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const config = (drivers: string) =>
  ({ MAIL_DRIVER: 'console', MAIL_DRIVERS: drivers, AWS_REGION: 'eu-north-1', MAIL_FROM_ACCOUNT: 'i-jobs <no-reply@mail.example.com>', SES_CONFIGURATION_SET_ACCOUNT: 'ijobs-account', RESEND_API_KEY: 're_test', BREVO_API_KEY: 'xkeysib-test', ZEPTOMAIL_TOKEN: 'zepto-test', ZEPTOMAIL_API_URL: 'https://api.zeptomail.com/v1.1/email', NODE_ENV: 'test' }) as AppConfig;

/** A MailService whose services use the fake fetch (and a fake SES). */
function service(drivers: string, f: typeof fetch, ses?: (cmd: any) => Promise<any>) {
  const mail = new MailService(config(drivers));
  for (const p of mail.providers as any[]) {
    if (p.name === 'ses') p.client = { send: ses ?? (async () => ({ MessageId: 'ses-1' })) };
    else p.f = f;
  }
  return mail;
}
const OK = {
  'api.resend.com': { status: 200, body: { id: 'rs-1' } },
  'api.brevo.com': { status: 201, body: { messageId: '<br-1@relay>' } },
  'api.zeptomail.com': { status: 201, body: { data: [{ code: 'EM_104', message: 'OK' }], request_id: 'zp-1' } },
};

describe('Email services in order, with fallbacks', () => {
  it('reads the order from MAIL_DRIVERS, or MAIL_DRIVER alone', () => {
    expect(mailDrivers({ MAIL_DRIVERS: 'resend, Brevo ,zeptomail,ses,resend' })).toEqual(['resend', 'brevo', 'zeptomail', 'ses']);
    expect(mailDrivers({ MAIL_DRIVER: 'ses', MAIL_DRIVERS: '' })).toEqual(['ses']);
    expect(() => mailDrivers({ MAIL_DRIVERS: 'resend,mailgun' })).toThrow(/mailgun/);
  });

  it('production refuses to start with a service listed but its key missing', () => {
    const base = { NODE_ENV: 'production', DATABASE_URL: 'postgres://x', REDIS_URL: 'redis://x', JWT_SECRET: 'x'.repeat(40), AUTH_PEPPER: 'y'.repeat(40) };
    expect(() => loadConfig({ ...base, MAIL_DRIVERS: 'resend,ses' } as any)).toThrow(/RESEND_API_KEY/);
    expect(() => loadConfig({ ...base, MAIL_DRIVERS: 'console' } as any)).toThrow(/MAIL_DRIVERS/);
  });

  it('sends each service the request its API expects', async () => {
    const { f, calls } = fakeFetch(OK);
    const mail = { to: 'ada@example.com', from: 'i-jobs <no-reply@mail.example.com>', subject: '123456 is your code', text: 'Your code is 123456.\n\nOpen https://example.com', replyTo: 'help@example.com' };
    expect(await new ResendProvider('re_test', f).send(mail)).toBe('rs-1');
    expect(await new BrevoProvider('xkeysib-test', f).send(mail)).toBe('<br-1@relay>');
    expect(await new ZeptoMailProvider('Zoho-enczapikey zepto-test', 'https://api.zeptomail.com/v1.1/email', f).send(mail)).toBe('zp-1');
    const [resend, brevo, zepto] = calls;
    expect(resend.url).toBe('https://api.resend.com/emails');
    expect(resend.headers.Authorization).toBe('Bearer re_test');
    expect(resend.body).toEqual({ from: mail.from, to: ['ada@example.com'], subject: mail.subject, text: mail.text, reply_to: 'help@example.com' });
    expect(brevo.url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(brevo.headers['api-key']).toBe('xkeysib-test');
    expect(brevo.body).toMatchObject({ sender: { email: 'no-reply@mail.example.com', name: 'i-jobs' }, to: [{ email: 'ada@example.com' }], subject: mail.subject, textContent: mail.text, replyTo: { email: 'help@example.com' } });
    expect(brevo.body.htmlContent).toContain('<a href="https://example.com">');
    expect(zepto.url).toBe('https://api.zeptomail.com/v1.1/email');
    expect(zepto.headers.Authorization).toBe('Zoho-enczapikey zepto-test');
    expect(zepto.body).toEqual({ from: { address: 'no-reply@mail.example.com', name: 'i-jobs' }, to: [{ email_address: { address: 'ada@example.com' } }], subject: mail.subject, textbody: mail.text, reply_to: [{ address: 'help@example.com' }] });
  });

  it('SES in its sandbox refuses: the next service sends the code', async () => {
    const { f, calls } = fakeFetch(OK);
    const mail = service('ses,resend,brevo', f, async () => { throw Object.assign(new Error('Email address is not verified.'), { name: 'MessageRejected' }); });
    expect(await mail.send({ to: 'ada@example.com', subject: 'Your code', text: '123456' })).toBe('rs-1');
    expect(calls.map((c) => new URL(c.url).host)).toEqual(['api.resend.com']);
  });

  it('a service that is down is skipped, and tried last for a while after', async () => {
    const { f, calls } = fakeFetch({ ...OK, 'api.resend.com': 'down' });
    const mail = service('resend,brevo,zeptomail', f);
    expect(await mail.send({ to: 'ada@example.com', subject: 'Your code', text: '123456' })).toBe('<br-1@relay>');
    expect(await mail.send({ to: 'bo@example.com', subject: 'Your code', text: '654321' })).toBe('<br-1@relay>');
    expect(calls.map((c) => new URL(c.url).host)).toEqual(['api.resend.com', 'api.brevo.com', 'api.brevo.com']);
  });

  it('when every service refuses, a clear 503; when one was down, an error to retry', async () => {
    const refused = fakeFetch({ 'api.resend.com': { status: 422, body: { message: 'invalid' } }, 'api.brevo.com': { status: 400, body: { code: 'invalid_parameter' } } });
    const err = await service('resend,brevo', refused.f).send({ to: 'x@example.com', subject: 's', text: 't' }).catch((e) => e);
    expect(err).toBeInstanceOf(Problem);
    expect(err).toMatchObject({ status: 503, code: 'email_not_sent' });
    const down = fakeFetch({ 'api.resend.com': { status: 422, body: {} }, 'api.brevo.com': { status: 503, body: {} } });
    const err2 = await service('resend,brevo', down.f).send({ to: 'x@example.com', subject: 's', text: 't' }).catch((e) => e);
    expect(err2).not.toBeInstanceOf(Problem);
    expect(err2.message).toMatch(/brevo: HTTP 503/);
  });

  it('application emails: SES gets the ready-made MIME; the others get the letter, the CV and the headers', async () => {
    const cv = Buffer.from('%PDF-1.4 test');
    const app = {
      from: 'ada.x7@remotehustle.name.ng', to: 'jobs@employer.example', raw: 'MIME', configurationSet: 'ijobs-relay',
      parts: { from: 'Ada Okafor <ada.x7@remotehustle.name.ng>', replyTo: 'ada.x7@remotehustle.name.ng', subject: 'Application: Support', text: 'Dear team…', headers: { 'X-Ijobs-Application': 'app-1' }, attachments: [{ filename: 'Ada_CV.pdf', contentType: 'application/pdf', content: cv }] },
    };
    let sesCommand: any;
    const ses = service('ses', fakeFetch(OK).f, async (cmd) => { sesCommand = cmd.input; return { MessageId: 'ses-9' }; });
    expect(await ses.sendRaw(app)).toBe('ses-9');
    expect(sesCommand).toMatchObject({ FromEmailAddress: app.from, ConfigurationSetName: 'ijobs-relay', Content: { Raw: { Data: Buffer.from('MIME') } } });

    const { f, calls } = fakeFetch(OK);
    const viaFallback = service('ses,zeptomail', f, async () => { throw Object.assign(new Error('not verified'), { name: 'MessageRejected' }); });
    expect(await viaFallback.sendRaw(app)).toBe('zeptomail:zp-1');
    expect(calls[0].body).toMatchObject({
      from: { address: 'ada.x7@remotehustle.name.ng', name: 'Ada Okafor' },
      reply_to: [{ address: 'ada.x7@remotehustle.name.ng' }],
      mime_headers: { 'X-Ijobs-Application': 'app-1' },
      attachments: [{ name: 'Ada_CV.pdf', mime_type: 'application/pdf', content: cv.toString('base64') }],
    });
  });

  it('helpers: addresses and plain text as HTML', () => {
    expect(splitAddress('i-jobs <no-reply@x.com>')).toEqual({ name: 'i-jobs', address: 'no-reply@x.com' });
    expect(splitAddress('"Ada O." <a@x.com>')).toEqual({ name: 'Ada O.', address: 'a@x.com' });
    expect(splitAddress('a@x.com')).toEqual({ address: 'a@x.com' });
    expect(textToHtml('Hi <b>\n\nCode 1')).toBe('<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#16161d"><p>Hi &lt;b&gt;</p><p>Code 1</p></div>');
  });
});
