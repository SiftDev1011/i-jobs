import Link from 'next/link';
import { engine, must } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../master.module.css';
import { needs } from '../_parts/access';
import { fmt } from '../_parts/fmt';
import { Empty, Head, Pills } from '../_parts/head';

export const metadata = { title: 'Payments' };

const STATUSES = [['', 'All'], ['succeeded', 'Paid'], ['pending', 'Waiting'], ['failed', 'Failed'], ['refunded', 'Refunded'], ['reversed', 'Reversed']] as const;
type Status = Exclude<(typeof STATUSES)[number][0], ''>;
const TONE: Record<string, string> = { succeeded: m.tagGood, pending: m.tagWarn, failed: m.tagBad, refunded: '', reversed: m.tagBad };
const WORD: Record<string, string> = { succeeded: 'Paid', pending: 'Waiting', failed: 'Failed', refunded: 'Refunded', reversed: 'Reversed' };

export default async function Payments({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; cursor?: string }> }) {
  await needs('/master/payments');
  const sp = await searchParams;
  const status = STATUSES.some(([k]) => k && k === sp.status) ? (sp.status as Status) : undefined;
  const q = sp.q?.trim().slice(0, 120) || undefined;
  const r = must(await (await engine()).GET('/master/payments', { params: { query: { ...(status ? { status } : {}), ...(q ? { q } : {}), ...(sp.cursor ? { cursor: sp.cursor } : {}), limit: 50 } } }));
  const month = (r.last_30_days ?? {}) as Record<string, { count?: number; kobo?: number }>;
  const href = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams(Object.entries({ status, q, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/master/payments${s.size ? `?${s}` : ''}`;
  };
  return (
    <>
      <Head eyebrow="Money" title="Payments" lead="Every checkout through Paga: memberships and Selar code batches." />
      <section className={`${m.grid} ${m.g3}`} aria-label="Last 30 days">
        <div className={m.kpi}><span className={m.kpiLabel}>Paid in, last 30 days</span><span className={m.kpiValue}>{fmt(month.succeeded?.kobo ?? 0, 'naira')}</span><span className={m.kpiFoot}>{month.succeeded?.count ?? 0} payments</span></div>
        <div className={m.kpi}><span className={m.kpiLabel}>Failed, last 30 days</span><span className={m.kpiValue}>{month.failed?.count ?? 0}</span><span className={m.kpiFoot}>{fmt(month.failed?.kobo ?? 0, 'naira')} not collected</span></div>
        <div className={m.kpi}><span className={m.kpiLabel}>Still waiting</span><span className={m.kpiValue}>{month.pending?.count ?? 0}</span><span className={m.kpiFoot}>Started but not finished</span></div>
      </section>
      <div className={m.filters} style={{ justifyContent: 'space-between' }}>
        <Pills items={STATUSES.map(([k, l]) => ({ href: href({ status: k || undefined, cursor: undefined }), label: l, on: (status ?? '') === k }))} />
        <form className={m.search} action="/master/payments">
          {status && <input type="hidden" name="status" value={status} />}
          <input className="input" name="q" defaultValue={q} placeholder="Community or Paga reference" aria-label="Search payments" style={{ minWidth: 220 }} />
          <button className="btn btn-line btn-sm">Search</button>
        </form>
      </div>
      {(r.items ?? []).length === 0 ? <Empty title="No payments here" /> : (
        <div className={m.tableWrap}>
          <table className={m.table}>
            <thead><tr><th>When</th><th>For</th><th>Payer</th><th className={m.num}>Amount</th><th>Status</th><th>Reference</th></tr></thead>
            <tbody>
              {r.items!.map((p) => (
                <tr key={p.id}>
                  <td className={m.muted}>{dateLabel(p.paid_at ?? p.created_at, true)}</td>
                  <td>{p.community ? <Link className={m.link} href={`/master/communities/${p.community.id}`}>{p.community.name}</Link> : '—'}<div className={m.muted}>{p.purpose === 'code_batch' ? 'Selar codes' : 'Membership'}</div></td>
                  <td>{p.payer ?? '—'}</td>
                  <td className={m.num}><b>{fmt(p.amount_kobo, 'naira')}</b></td>
                  <td><span className={`${m.tag} ${TONE[p.status] ?? ''}`}>{WORD[p.status] ?? p.status}</span>{p.failure_reason && <div className={m.muted} style={{ maxWidth: 260 }}>{p.failure_reason}</div>}</td>
                  <td className={`${m.mono} ${m.muted}`} style={{ fontSize: 12.5 }}>{p.provider_ref ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {r.next_cursor && <div><Link className="btn btn-line btn-sm" href={href({ cursor: r.next_cursor })}>Older payments</Link></div>}
    </>
  );
}
