/**
 * Ask Paga for a few small payment requests, each shaped a little differently, and print what Paga
 * says to each. Use it when checkouts fail with a Paga error, to find the shape this Paga account
 * accepts. Nobody is charged: these are requests nobody pays, and they expire within the hour.
 * Paga may email the address you give once per request.
 *
 *   docker compose exec api node dist/scripts/paga-try.js you@yourdomain.com                       # ₦100 each
 *   docker compose exec api node dist/scripts/paga-try.js you@yourdomain.com --phone 08031234567   # also try with a phone
 *   docker compose exec api node dist/scripts/paga-try.js you@yourdomain.com --amount 500
 *
 * Keys come from the usual PAGA_* settings. Nothing is written to the database, and no key is printed.
 */
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../config/config';
import { PagaClient, pagaReference, RequestShape } from '../money/paga';

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const email = args[0];
  if (!email || email.startsWith('--') || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Usage: paga-try <your real email> [--phone 080...] [--amount 100]');
    process.exit(1);
  }
  if (/@(example\.(com|org|net)|test\.com)$/i.test(email)) {
    console.error(`Use a real email address you can read, not ${email}: Paga may refuse placeholder addresses.`);
    process.exit(1);
  }
  const phone = flag('--phone') ?? null;
  const amountNaira = Number(flag('--amount') ?? 100);
  if (!Number.isFinite(amountNaira) || amountNaira < 50) {
    console.error('Give the amount in naira, at least 50.');
    process.exit(1);
  }

  const config = loadConfig({ ...process.env });
  if (config.PAGA_DRIVER !== 'paga') {
    console.error(`PAGA_DRIVER is "${config.PAGA_DRIVER}". Set it to paga in .env (with the three keys), restart, then run this again.`);
    process.exit(1);
  }
  const paga = new PagaClient(config);
  const base = paga.shape;

  const shapes: { name: string; shape: RequestShape; withPhone?: boolean }[] = [
    { name: 'B. What the engine sends now', shape: base },
    { name: 'C. B, pay page only (REQUEST_MONEY)', shape: { ...base, methods: ['REQUEST_MONEY'] } },
    { name: 'D. B, payer pays Paga\'s fee', shape: { ...base, payerFeeShare: 1 } },
    { name: 'E. B, without an expiry time', shape: { ...base, sendExpiry: false } },
    { name: 'F. B, bank transfer only (no pay page, just to compare)', shape: { ...base, methods: ['BANK_TRANSFER'] } },
    { name: 'G. B, amount written "100.00" in body and hash', shape: { ...base, amountFormat: 'decimal-string' } },
    { name: 'H. B, amount 100 in body but "100.00" in the hash', shape: { ...base, amountFormat: 'hash-2dp' } },
    ...(phone ? [{ name: 'I. B, with your phone number too', shape: base, withPhone: true }] : []),
  ];

  // The keys, checked without showing them: a stray space or quote is a common copy-paste slip.
  const keyCheck = (name: string, v: string | undefined) => {
    const s = v ?? '';
    const issues = [/^\s|\s$/.test(s) ? 'SPACE at start/end' : '', /["']/.test(s) ? 'has QUOTES' : '', s ? '' : 'EMPTY'].filter(Boolean);
    return `${name}: ${s.length} characters${issues.length ? ` (${issues.join(', ')})` : ''}`;
  };
  console.log([keyCheck('PAGA_PUBLIC_KEY', config.PAGA_PUBLIC_KEY), keyCheck('PAGA_SECRET_KEY', config.PAGA_SECRET_KEY), keyCheck('PAGA_HASH_KEY', config.PAGA_HASH_KEY)].join('\n'));

  console.log(`Paga: ${config.PAGA_BASE_URL}   amount: ₦${amountNaira}   payer: ${email}${phone ? ` / ${phone}` : ''}`);
  console.log(`Engine's current settings: methods=${base.methods.join(',')}, payer fee share=${base.payerFeeShare}\n`);

  const results: { name: string; ok: boolean }[] = [];
  for (const { name, shape, withPhone } of shapes) {
    const id = randomUUID();
    const request = {
      reference: id,
      amountKobo: Math.round(amountNaira * 100),
      payer: { name: 'i-jobs test', email, phone: withPhone ? phone : null },
      description: 'i-jobs payment test',
      callbackUrl: `${config.PUBLIC_API_URL}/v1/hooks/paga`,
      redirectUrl: `${config.PUBLIC_APP_URL}/`,
      expiresAt: new Date(Date.now() + 3600_000),
    };
    try {
      const a = await paga.send(request, shape);
      const ok = a.status >= 200 && a.status < 300 && a.statusCode === '0';
      results.push({ name, ok });
      console.log(`${ok ? 'ACCEPTED' : 'refused '}  ${name}   [reference ${shape.shortReference ? pagaReference(id) : id}, ${new Date().toISOString()}]`);
      console.log(`          HTTP ${a.status}, statusCode ${a.statusCode ?? '-'}, "${a.statusMessage ?? ''}"${a.link ? `, pay page: ${a.link}` : ok ? ', no pay page' : ''}`);
      if (!ok) console.log(`          Paga said: ${a.text.slice(0, 300)}`);
    } catch (e) {
      results.push({ name, ok: false });
      console.log(`no answer ${name}: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }

  console.log('');
  const accepted = results.filter((r) => r.ok);
  if (!accepted.length) {
    console.log('Paga refused every shape. Most likely the account is not switched on for Collect API payment');
    console.log('requests yet, or the hash key does not match the live keys. Ask Paga business support, and send');
    console.log('them the references and times above with the "Paga said" lines (never the keys).');
  } else {
    console.log(`Accepted: ${accepted.map((r) => r.name.slice(0, 1)).join(', ')}. Send this output to your developer to set the engine to match.`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
