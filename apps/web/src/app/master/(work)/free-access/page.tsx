import Link from 'next/link';
import { engine, must } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../master.module.css';
import { needs } from '../_parts/access';
import { covers } from '../_parts/free-access-words';
import { Decide, RevokeAll } from '../_parts/free-access-parts';
import { Empty, Head, Pills } from '../_parts/head';

export const metadata = { title: 'Free access' };

const STATUSES = [['pending', 'Waiting'], ['approved', 'Approved'], ['', 'All']] as const;
const TONE: Record<string, string> = { pending: m.tagWarn, approved: m.tagGood, rejected: m.tagBad, revoked: m.tagBad, cancelled: '' };
const WORD: Record<string, string> = { pending: 'Waiting', approved: 'Approved', rejected: 'Turned down', cancelled: 'Withdrawn', revoked: 'Revoked' };
const n = (v: number) => v.toLocaleString('en-NG');

export default async function FreeAccessQueue({ searchParams }: { searchParams: Promise<{ status?: string; cursor?: string }> }) {
  await needs('/master/free-access');
  const sp = await searchParams;
  const status = sp.status === undefined ? 'pending' : (['pending', 'approved'].includes(sp.status) ? (sp.status as 'pending' | 'approved') : undefined);
  const list = must(await (await engine()).GET('/master/free-access', { params: { query: { ...(status ? { status } : {}), ...(sp.cursor ? { cursor: sp.cursor } : {}), limit: 30 } } }));
  const href = (s: string, cursor?: string) => `/master/free-access?status=${s}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;

  return (
    <>
      <Head eyebrow="Operate" title="Free access" lead={list.pending ? `${n(list.pending)} ${list.pending === 1 ? 'request is' : 'requests are'} waiting for a decision.` : 'Owners ask for free days for their members. Nothing is waiting.'} />
      <Pills items={STATUSES.map(([k, l]) => ({ href: href(k), label: l, on: (status ?? '') === k, ...(k === 'pending' ? { count: list.pending } : {}) }))} />
      {list.items.length === 0 ? <Empty title={status === 'pending' ? 'Nothing waiting' : 'No requests here'}>{status === 'pending' ? 'New requests from owners show up here.' : 'Try another filter.'}</Empty> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {list.items.map((r) => (
            <article key={r.id} className={m.card} aria-labelledby={`fa-${r.id}`}>
              <div className={m.cardHead}>
                <div>
                  <h2 className={m.cardTitle} id={`fa-${r.id}`}><Link className={m.link} href={`/master/free-access/${r.id}`}>{r.community.name}</Link> · {r.days} free days</h2>
                  <p className={m.cardSub}>Asked by {r.requested_by} on {dateLabel(r.created_at, true)}</p>
                </div>
                <span className={`${m.tag} ${TONE[r.status] ?? ''}`}>{WORD[r.status] ?? r.status}</span>
              </div>
              <dl className={m.kv}>
                <dt>Covers</dt><dd>{covers(r)}</dd>
                <dt>Why</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{r.reason}</dd>
                {r.status !== 'pending' && <><dt>So far</dt><dd>{n(r.people.granted)} had it · {n(r.people.on_free_days_now)} on free days now{r.taking_new_joiners ? ' · still taking new joiners' : ''}</dd></>}
                {r.decided_at && <><dt>Decided</dt><dd>{dateLabel(r.decided_at, true)}{r.decided_by ? ` by ${r.decided_by}` : ''}{r.decision_note ? `: ${r.decision_note}` : ''}</dd></>}
              </dl>
              {r.status === 'pending' && <Decide id={r.id} covers={covers(r)} />}
              {r.status === 'approved' && <RevokeAll id={r.id} onNow={r.people.on_free_days_now} />}
            </article>
          ))}
        </div>
      )}
      {list.next_cursor && <div><Link className="btn btn-line btn-sm" href={href(status ?? '', list.next_cursor)}>More</Link></div>}
    </>
  );
}
