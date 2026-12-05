import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { safeEqual } from '../common/crypto';
import { Problem } from '../common/problem';
import { AppConfig, CONFIG } from '../config/config';

/**
 * Paga Collect: payment requests and their callbacks.
 * https://developer-docs.paga.com/docs/operations-1
 *
 * Confirmed against Paga's docs: Basic auth is publicKey:secretKey, and the request hash is
 * referenceNumber + amount + currency + payer.phoneNumber + payer.email + four payee fields (empty,
 * since we send none) + hash key. `node dist/scripts/paga-try.js` tries request shapes against the
 * live API when Paga refuses one.
 */
export interface PaymentRequest {
  reference: string;
  amountKobo: number;
  payer: { name: string; email?: string | null; phone?: string | null };
  description: string;
  callbackUrl: string;
  redirectUrl: string;
  expiresAt: Date;
}

export interface PaymentLink {
  checkoutUrl: string;
  providerRef: string;
  raw: unknown;
}

export interface PagaCallback {
  notificationId: string;
  statusCode: string;
  statusMessage?: string;
  externalReferenceNumber: string;
  state?: string;
  event?: string;
  outstandingBalance?: number | string | null;
  paymentAmount?: number | string;
  collectionFee?: number | string;
  hash: string;
  [k: string]: unknown;
}

const sha512 = (s: string) => createHash('sha512').update(s, 'utf8').digest('hex');
/** Paga wants the amount as a JSON number of naira (9000, or 9000.5), and hashes it written the same way. */
const naira = (kobo: number) => Math.round(kobo) / 100;

/**
 * The reference Paga gets for one of our payments: "IJ" + the first 20 hex digits of its id.
 * Paga's examples all use short references, and a 36-character id with dashes was refused live.
 * Callbacks come back with this as externalReferenceNumber (stored in payments.provider_ref).
 */
export const pagaReference = (paymentId: string) => `IJ${paymentId.replace(/-/g, '').slice(0, 20).toUpperCase()}`;

/** The parts of a request that Paga accounts differ on. The engine's comes from config; paga-try varies it. */
export interface RequestShape {
  methods: string[];
  payerFeeShare: number;
  sendExpiry: boolean;
  shortReference: boolean;
  /** How the amount is written: a JSON number (9000) in body and hash, as Paga's samples do; or "9000.00" in
   * both; or a number in the body but "9000.00" in the hash. Only paga-try uses the last two. */
  amountFormat?: 'number' | 'decimal-string' | 'hash-2dp';
}

export interface PagaAnswer {
  status: number;
  statusCode: string | null;
  statusMessage: string | null;
  referenceNumber: string;
  link: string | null;
  text: string;
}

@Injectable()
export class PagaClient {
  /** Test hook: what the fake driver "sent". */
  readonly fakeRequests: PaymentRequest[] = [];
  private readonly logger = new Logger('Paga');

  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  /** False with PAGA_DRIVER=off: payments aren't set up yet. */
  get enabled(): boolean {
    return this.config.PAGA_DRIVER !== 'off';
  }

  /** Call before creating anything a payment needs, so nothing is left half made. */
  assertEnabled(): void {
    if (!this.enabled) throw Problem.unavailable('payments_off', 'Payments open soon. Check back in a few days.');
  }

  /** The shape set in config: what every real checkout sends. */
  get shape(): RequestShape {
    return { methods: this.config.PAGA_PAYMENT_METHODS, payerFeeShare: this.config.PAGA_PAYER_FEE_SHARE, sendExpiry: true, shortReference: true, amountFormat: 'number' };
  }

  async requestPayment(r: PaymentRequest): Promise<PaymentLink> {
    this.assertEnabled();
    const shape = this.shape;
    const reference = shape.shortReference ? pagaReference(r.reference) : r.reference;
    if (this.config.PAGA_DRIVER === 'fake') {
      this.fakeRequests.push(r);
      // The web app's demo checkout (a relative link, so it works at any address the app is served from).
      return { checkoutUrl: `/demo-pay/${r.reference}`, providerRef: reference, raw: { fake: true } };
    }
    const failed = (why: string) => {
      this.logger.error(`Paga payment request ${r.reference} (sent as ${reference}) failed: ${why} | we sent ${describe(this.build(r, shape).body)}`);
      return Problem.unavailable('payment_provider_error', 'Paga didn’t accept the payment just now. Try again in a few minutes.');
    };
    let a: PagaAnswer;
    try {
      a = await this.send(r, shape);
    } catch (e) {
      throw failed(`no answer (${(e as Error).message})`);
    }
    if (a.status < 200 || a.status >= 300 || a.statusCode !== '0') throw failed(`HTTP ${a.status}: ${a.text.slice(0, 500)}`);
    if (!a.link) throw failed(`no payment link in the answer: ${a.text.slice(0, 500)}`);
    // Callbacks name the reference we sent, so that is what we store, whatever Paga echoes.
    return { checkoutUrl: a.link, providerRef: reference, raw: safeJson(a.text) };
  }

  /** The request body and its hash header for one payment, in a given shape. */
  build(r: PaymentRequest, shape: RequestShape) {
    const amount = naira(r.amountKobo);
    const fmt = shape.amountFormat ?? 'number';
    const body: Record<string, unknown> & { referenceNumber: string; amount: number | string; currency: string } = {
      referenceNumber: shape.shortReference ? pagaReference(r.reference) : r.reference,
      amount: fmt === 'decimal-string' ? amount.toFixed(2) : amount,
      currency: 'NGN',
      payer: { name: r.payer.name, ...(r.payer.email ? { email: r.payer.email } : {}), ...(r.payer.phone ? { phoneNumber: r.payer.phone } : {}) },
      payee: { name: this.config.PAGA_PAYEE_NAME },
      ...(shape.sendExpiry ? { expiryDateTimeUTC: r.expiresAt.toISOString().replace(/\.\d{3}Z$/, '') } : {}),
      isSuppressMessages: false,
      payerCollectionFeeShare: shape.payerFeeShare,
      payeeCollectionFeeShare: Math.round((1 - shape.payerFeeShare) * 100) / 100,
      isAllowPartialPayments: false,
      isAllowOverPayments: false,
      callBackUrl: r.callbackUrl,
      redirectUrl: r.redirectUrl,
      paymentMethods: shape.methods,
    };
    const hash = sha512(
      [body.referenceNumber, fmt === 'number' ? String(amount) : amount.toFixed(2), body.currency, r.payer.phone ?? '', r.payer.email ?? '', '', '', '', '', this.config.PAGA_HASH_KEY].join(''),
    );
    return { body, hash };
  }

  /** Sends one payment request and reads Paga's answer without judging it (paga-try uses this directly). */
  async send(r: PaymentRequest, shape: RequestShape): Promise<PagaAnswer> {
    const { body, hash } = this.build(r, shape);
    const res = await fetch(`${this.config.PAGA_BASE_URL.replace(/\/+$/, '')}/paymentRequest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Basic ${Buffer.from(`${this.config.PAGA_PUBLIC_KEY}:${this.config.PAGA_SECRET_KEY}`).toString('base64')}`,
        hash,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text().catch(() => '');
    const json = safeJson(text) as any;
    const link = (json?.paymentMethods ?? []).find((m: any) => m?.name === 'REQUEST_MONEY')?.properties?.WebPaymentLink ?? null;
    return {
      status: res.status,
      statusCode: json?.statusCode === undefined || json?.statusCode === null ? null : String(json.statusCode),
      statusMessage: json?.statusMessage ?? null,
      referenceNumber: String(json?.referenceNumber ?? ''),
      link,
      text,
    };
  }

  /** SHA-512 of notificationId + statusCode + externalReferenceNumber + state + outstandingBalance (2 dp, omitted if null) + hash key. */
  verifyCallback(c: PagaCallback): boolean {
    if (!this.enabled || !c?.hash || !c.notificationId || !c.externalReferenceNumber) return false;
    const balance = c.outstandingBalance === null || c.outstandingBalance === undefined || c.outstandingBalance === '' ? '' : Number(c.outstandingBalance).toFixed(2);
    const expected = sha512(`${c.notificationId}${c.statusCode}${c.externalReferenceNumber}${c.state ?? ''}${balance}${this.config.PAGA_HASH_KEY ?? ''}`);
    return safeEqual(expected.toLowerCase(), String(c.hash).toLowerCase());
  }

  /** For tests and the fake driver: a correctly signed callback. */
  signCallback(c: Omit<PagaCallback, 'hash'>): PagaCallback {
    const cb = c as PagaCallback;
    const balance = c.outstandingBalance === null || c.outstandingBalance === undefined ? '' : Number(c.outstandingBalance).toFixed(2);
    return { ...cb, hash: sha512(`${c.notificationId}${c.statusCode}${c.externalReferenceNumber}${c.state ?? ''}${balance}${this.config.PAGA_HASH_KEY ?? ''}`) };
  }

  static isPaid(c: PagaCallback): boolean {
    return String(c.statusCode) === '0' && (c.event === undefined || c.event === 'PAYMENT_COMPLETE') && (c.state === undefined || /complete|success|paid/i.test(c.state));
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { notJson: text.slice(0, 500) };
  }
}

/** What we sent, for the log: everything that shapes the request, nothing secret and no contact details. */
function describe(b: Record<string, any>): string {
  const payer = b.payer ?? {};
  return [
    `reference=${b.referenceNumber} (${String(b.referenceNumber).length} chars)`,
    `amount=${b.amount} ${b.currency}`,
    `payer has ${[payer.email ? 'email' : '', payer.phoneNumber ? 'phone' : ''].filter(Boolean).join('+') || 'no contact'}`,
    `methods=${(b.paymentMethods ?? []).join(',')}`,
    `fees payer/payee=${b.payerCollectionFeeShare}/${b.payeeCollectionFeeShare}`,
    `expiry=${b.expiryDateTimeUTC ?? 'none'}`,
    `callback=${b.callBackUrl}`,
  ].join(', ');
}
