/**
 * Ask Paga for a few small payment requests, each shaped a little differently, and print what Paga
 * says to each. Use it when checkouts fail with a Paga error, to find the shape this Paga account
 * accepts. Nobody is charged: these are requests nobody pays, and they expire within the hour.
 * Paga may email the address you give once per request.
 *
 *   docker compose exec api node dist/scripts/paga-try.js you@example.com          # ₦100 each
 *   docker compose exec api node dist/scripts/paga-try.js you@example.com 500
 *
 * Keys come from the usual PAGA_* settings. Nothing is written to the database, and no key is printed.
 */
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../config/config';
import { PagaClient, RequestShape } from '../money/paga';

async function main() {
  const [email, amountArg] = process.argv.slice(2);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Usage: paga-try <your email> [amount in naira, default 100]');
    process.exit(1);
  }
  const amountNaira = Number(amountArg ?? 100);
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

  const shapes: { name: string; shape: RequestShape }[] = [
    { name: 'A. As the engine sent it before (long reference)', shape: { ...base, shortReference: false } },
    { name: 'B. Short reference (what the engine sends now)', shape: base },
    { name: 'C. B, pay page only (REQUEST_MONEY)', shape: { ...base, methods: ['REQUEST_MONEY'] } },
    { name: 'D. B, payer pays Paga\'s fee', shape: { ...base, payerFeeShare: 1 } },
    { name: 'E. B, without an expiry time', shape: { ...base, sendExpiry: false } },
    { name: 'F. B, bank transfer only (no pay page, just to compare)', shape: { ...base, methods: ['BANK_TRANSFER'] } },
  ];

  console.log(`Paga: ${config.PAGA_BASE_URL}   amount: ₦${amountNaira}   payer: ${email}`);
  console.log(`Engine's current settings: methods=${base.methods.join(',')}, payer fee share=${base.payerFeeShare}\n`);

  const results: { name: string; ok: boolean }[] = [];
  for (const { name, shape } of shapes) {
    const id = randomUUID();
    const request = {
      reference: id,
      amountKobo: Math.round(amountNaira * 100),
      payer: { name: 'i-jobs test', email, phone: null },
      description: 'i-jobs payment test',
      callbackUrl: `${config.PUBLIC_API_URL}/v1/hooks/paga`,
      redirectUrl: `${config.PUBLIC_APP_URL}/`,
      expiresAt: new Date(Date.now() + 3600_000),
    };
    try {
      const a = await paga.send(request, shape);
      const ok = a.status >= 200 && a.status < 300 && a.statusCode === '0';
      results.push({ name, ok });
      console.log(`${ok ? 'ACCEPTED' : 'refused '}  ${name}`);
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
    console.log('Paga refused every shape. The account itself may not be switched on for Collect API payment');
    console.log('requests yet. Ask Paga business support, and send them the "Paga said" lines above.');
  } else {
    console.log(`Accepted: ${accepted.map((r) => r.name.slice(0, 1)).join(', ')}. Send this output to your developer to set the engine to match.`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
