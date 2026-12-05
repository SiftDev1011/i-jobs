import { ActionButton } from '@/app/app/_parts/action-button';
import { cancelFreeAccess } from '@/app/actions/studio';
import { engine, must } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import f from '../feed/feed.module.css';
import { RequestFreeAccess } from '../_parts/free-access-parts';
import { Head } from '../_parts/head';
import { loadStudio } from '../_parts/load';

export const metadata = { title: 'Free access' };

const WORD: Record<string, string> = { pending: 'Waiting for i-jobs', approved: 'Approved', rejected: 'Not approved', cancelled: 'Withdrawn', revoked: 'Ended by i-jobs' };

export default async function FreeAccess({ params }: { params: Promise<{ slug: string }> }) {
  const c = await loadStudio((await params).slug);
  const data = must(await (await engine()).GET('/owner/communities/{communityId}/free-access', { params: { path: { communityId: c.id } } }));
  const waitingRequest = data.items.find((r) => r.status === 'pending');
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-NG')} ${n === 1 ? one : many}`;

  return (
    <>
      <Head eyebrow="People" title="Free access" lead="Ask i-jobs for free days for your members, for example while payments aren’t open yet or for a launch. i-jobs approves each request." />
      <div className={f.grid}>
        <div className={f.col}>
          {c.status !== 'active'
            ? <div className={f.card}><p className={f.help}>You can ask for free access once your community is approved.</p></div>
            : waitingRequest
              ? <div className={f.card}><h2 className={f.h2}>Request sent</h2><p className={f.help}>i-jobs looks at requests, usually within a day, and you’ll get a notification when they decide. You can withdraw it below, or send another once it’s decided.</p></div>
              : <RequestFreeAccess id={c.id} waiting={data.waiting_to_pay} maxWindowDays={data.limits.max_window_days} />}
        </div>

        <section className={f.card} aria-labelledby="asked">
          <h2 className={f.h2} id="asked">Your requests</h2>
          {data.items.length === 0 ? <p className={f.help}>None yet.</p> : (
            <ul className={f.jobs}>
              {data.items.map((r) => (
                <li key={r.id} className={f.job} data-status={r.status}>
                  <span>
                    <b>{r.days} free days</b><span className={f.tag}>{WORD[r.status] ?? r.status}</span><br />
                    <span className={f.meta}>
                      {[r.include_waiting ? 'Members waiting to pay' : null, r.new_joiners_until ? `people who join until ${dateLabel(r.new_joiners_until)}` : null].filter(Boolean).join(' and ')}
                      {` · up to ${plural(r.max_people, 'person', 'people')}`}
                    </span><br />
                    <span className={f.meta}>Asked {dateLabel(r.created_at)}{r.decided_at ? ` · decided ${dateLabel(r.decided_at)}` : ''}</span>
                  </span>
                  {r.status === 'pending' && <div className={f.acts}><ActionButton run={cancelFreeAccess.bind(null, c.id, r.id)} label="Withdraw" busy="…" done="Withdrawn" confirm="Withdraw this request?" /></div>}
                  {(r.status === 'approved' || r.status === 'revoked') && (
                    <span className={f.meta} style={{ gridColumn: '1/-1' }}>
                      {plural(r.people.granted, 'person has', 'people have')} had free access; {r.people.on_free_days_now.toLocaleString('en-NG')} on free days now.
                      {r.taking_new_joiners ? ' New joiners still get it.' : ''}
                    </span>
                  )}
                  {r.decision_note && <span className={f.meta} style={{ gridColumn: '1/-1', color: 'var(--ink-2)' }}>i-jobs: {r.decision_note}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
