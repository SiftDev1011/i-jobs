import Link from 'next/link';
import { engine, must } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../master.module.css';
import { has, needs } from '../_parts/access';
import { fmt } from '../_parts/fmt';
import { Empty, Head, Pills } from '../_parts/head';

export const metadata = { title: 'Communities' };

const STATUSES = [['', 'All'], ['active', 'Live'], ['pending_review', 'Waiting for approval'], ['suspended', 'Suspended'], ['banned', 'Banned']] as const;
type Status = Exclude<(typeof STATUSES)[number][0], ''>;
const COMMUNITY_TONE: Record<string, string> = { active: m.tagGood, pending_review: m.tagWarn, suspended: m.tagWarn, banned: m.tagBad };
const COMMUNITY_WORD: Record<string, string> = { active: 'Live', pending_review: 'Waiting', suspended: 'Suspended', banned: 'Banned' };

export default async function Communities({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; cursor?: string }> }) {
  const a = await needs('/master/communities');
  const sp = await searchParams;
  const status = STATUSES.some(([k]) => k && k === sp.status) ? (sp.status as Status) : undefined;
  const q = sp.q?.trim().slice(0, 80) || undefined;
  const r = must(await (await engine()).GET('/master/communities', { params: { query: { ...(q ? { q } : {}), ...(status ? { status } : {}), ...(sp.cursor ? { cursor: sp.cursor } : {}), limit: 50 } } }));
  const counts = (r.counts ?? {}) as Record<string, number>;
  const total = Object.values(counts).reduce((x, y) => x + y, 0);
  const canOpen = has(a, 'communities', 'moderation', 'payouts');
  const href = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams(Object.entries({ q, status, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/master/communities${s.size ? `?${s}` : ''}`;
  };
  return (
    <>
      <Head eyebrow="Operate" title="Communities" lead="Every community on i-jobs, its owner, members and what it has brought in." />
      <div className={m.filters} style={{ justifyContent: 'space-between' }}>
        <Pills items={STATUSES.map(([k, l]) => ({ href: href({ status: k || undefined, cursor: undefined }), label: l, on: (status ?? '') === k, count: k ? counts[k] ?? 0 : total }))} />
        <form className={m.search} action="/master/communities">
          {status && <input type="hidden" name="status" value={status} />}
          <input className="input" name="q" defaultValue={q} placeholder="Name, link or owner email" aria-label="Search communities" style={{ minWidth: 220 }} />
          <button className="btn btn-line btn-sm">Search</button>
        </form>
      </div>
      {(r.items ?? []).length === 0 ? <Empty title="No communities here" /> : (
        <div className={m.tableWrap}>
          <table className={m.table}>
            <thead><tr><th>Community</th><th>Owner</th><th>Status</th><th className={m.num}>Members</th><th className={m.num}>Price</th><th className={m.num}>Paid in</th><th>Started</th></tr></thead>
            <tbody>
              {r.items!.map((c) => (
                <tr key={c.id}>
                  <td style={{ minWidth: 180 }}>
                    {canOpen ? <Link className={m.link} href={`/master/communities/${c.id}`}><b>{c.name}</b></Link> : <b>{c.name}</b>}
                    {c.verified && <span className={`${m.tag} ${m.tagInfo}`} style={{ marginLeft: 6 }}>Verified</span>}
                    <div className={m.muted}>/{c.slug}{c.strikes ? ` · ${c.strikes} strike${c.strikes === 1 ? '' : 's'}` : ''}</div>
                  </td>
                  <td>{c.owner?.name ?? '—'}<div className={m.muted}>{c.owner?.email}</div></td>
                  <td><span className={`${m.tag} ${COMMUNITY_TONE[c.status] ?? ''}`}>{COMMUNITY_WORD[c.status] ?? c.status}</span></td>
                  <td className={m.num}>{fmt(c.members ?? 0, 'count')}</td>
                  <td className={m.num}>{fmt(c.price?.amount_minor ?? 0, 'naira')}<div className={m.muted}>{c.billing_period}</div></td>
                  <td className={m.num}>{fmt(c.revenue_kobo ?? 0, 'naira')}</td>
                  <td className={m.muted}>{dateLabel(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {r.next_cursor && <div><Link className="btn btn-line btn-sm" href={href({ cursor: r.next_cursor })}>More communities</Link></div>}
    </>
  );
}
