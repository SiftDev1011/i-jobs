import Link from 'next/link';
import { notFound } from 'next/navigation';
import { engine, maybe } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../../master.module.css';
import { needs } from '../../_parts/access';
import { Decide, RevokeAll, RevokeOne } from '../../_parts/free-access-parts';
import { Empty, Head } from '../../_parts/head';
import { covers } from '../../_parts/free-access-words';

export const metadata = { title: 'Free access' };

export default async function FreeAccessDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string }> }) {
  await needs('/master/free-access');
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const r = maybe(await (await engine()).GET('/master/free-access/{requestId}', { params: { path: { requestId: id } } }));
  if (!r) notFound();
  const n = (v: number) => v.toLocaleString('en-NG');
  const people = (k: number, one: string, many: string) => `${n(k)} ${k === 1 ? `person ${one}` : `people ${many}`}`;
  const [what, count] = ((await searchParams).done ?? '').split('-');
  const k = Number(count) || 0;
  const done = what === 'approved' ? `Approved. ${k ? `${people(k, 'has', 'have')} free access now.` : 'Nobody was waiting yet; new joiners get it as they join.'}`
    : what === 'rejected' ? 'Turned down. The owner has been told why.'
      : what === 'revoked' ? `Revoked. ${k ? `${people(k, 'lost', 'lost')} their free days.` : 'Nobody was on free days.'} The owner has been told.`
        : null;

  return (
    <>
      <Head eyebrow="Free access" title={`${r.community.name} · ${r.days} free days`} lead={`Covers ${covers(r)}.`}>
        <Link className="btn btn-line btn-sm" href="/master/free-access">All requests</Link>
      </Head>
      {done && <p className="ok" role="status">{done}</p>}
      <section className={m.card} aria-label="Request">
        <dl className={m.kv}>
          <dt>Asked by</dt><dd>{r.requested_by}, {dateLabel(r.created_at, true)}</dd>
          <dt>Why</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{r.reason}</dd>
          <dt>So far</dt><dd>{n(r.people.granted)} had it · {n(r.people.on_free_days_now)} on free days now{r.taking_new_joiners ? ' · still taking new joiners' : ''}</dd>
          {r.decided_at && <><dt>Decided</dt><dd>{dateLabel(r.decided_at, true)}{r.decided_by ? ` by ${r.decided_by}` : ''}{r.decision_note ? `: ${r.decision_note}` : ''}</dd></>}
          <dt>Community</dt><dd><Link className={m.link} href={`/master/communities/${r.community.id}`}>{r.community.name}</Link></dd>
        </dl>
        {r.status === 'pending' && <Decide id={r.id} covers={covers(r)} />}
        {r.status === 'approved' && <RevokeAll id={r.id} onNow={r.people.on_free_days_now} />}
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-labelledby="covered">
        <h2 className={m.cardTitle} id="covered">People covered ({n(r.grants.length)})</h2>
        {r.grants.length === 0 ? <Empty title="Nobody yet">{r.status === 'pending' ? 'People get free access once you approve.' : 'Nobody has had free access from this request.'}</Empty> : (
          <div className={m.tableWrap}>
            <table className={m.table}>
              <thead><tr><th>Person</th><th>Free until</th><th>Since</th><th>Now</th><th /></tr></thead>
              <tbody>
                {r.grants.map((g) => (
                  <tr key={g.id}>
                    <td>{g.name ?? <span className={m.muted}>No name</span>}{g.email && <div className={m.muted}>{g.email}</div>}</td>
                    <td className={m.muted}>{dateLabel(g.free_until)}</td>
                    <td className={m.muted}>{dateLabel(g.granted_at)}</td>
                    <td>
                      {g.revoked_at
                        ? <span className={`${m.tag} ${m.tagBad}`} title={g.revoke_note ?? undefined}>Revoked</span>
                        : g.active ? <span className={`${m.tag} ${m.tagGood}`}>Free days</span> : <span className={m.tag}>Ended</span>}
                    </td>
                    <td className={m.num}>{g.active && <RevokeOne grantId={g.id} name={g.name ?? 'this person'} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
