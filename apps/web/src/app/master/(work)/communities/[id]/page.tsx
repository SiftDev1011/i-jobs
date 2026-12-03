import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { engine, maybe } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../../master.module.css';
import { has, needs } from '../../_parts/access';
import { fmt } from '../../_parts/fmt';
import { Head } from '../../_parts/head';
import { BanForm, CommunityVerify } from '../../_parts/review-parts';

export const metadata = { title: 'Community' };

const TONE: Record<string, string> = { active: m.tagGood, pending_review: m.tagWarn, suspended: m.tagWarn, banned: m.tagBad };
const WORD: Record<string, string> = { active: 'Live', pending_review: 'Waiting for approval', suspended: 'Suspended', banned: 'Banned' };
const MEMBERS: [string, string][] = [['active', 'Paying'], ['trialing', 'Free week'], ['pending_payment', 'Waiting to pay'], ['pending_approval', 'Waiting for approval'], ['past_due', 'Payment late'], ['cancelled', 'Cancelled'], ['expired', 'Expired']];

export default async function Community({ params }: { params: Promise<{ id: string }> }) {
  const a = await needs('/master/communities');
  if (!has(a, 'communities', 'moderation', 'payouts')) redirect('/master/communities');
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const c = maybe(await (await engine()).GET('/master/communities/{communityId}', { params: { path: { communityId: id } } }));
  if (!c) notFound();
  const members = (c.members ?? {}) as Record<string, number>;
  const v = c.verification as { decision?: string | null; submitted_at?: string; decided_at?: string | null; note?: string | null } | null;

  return (
    <>
      <p className={m.muted}><Link className={m.link} href="/master/communities">Communities</Link> / {c.name}</p>
      <Head title={c.name} lead={c.description ?? undefined}>
        <span className={`${m.tag} ${TONE[c.status] ?? ''}`}>{WORD[c.status] ?? c.status}</span>
        {c.status === 'active' && <a className="btn btn-line btn-sm" href={`/join/${c.slug}`} target="_blank" rel="noopener">Join page</a>}
      </Head>

      <section className={`${m.grid} ${m.g4}`}>
        <div className={m.kpi}><span className={m.kpiLabel}>Paying members</span><span className={m.kpiValue}>{fmt(members.active ?? 0, 'count')}</span><span className={m.kpiFoot}>{members.trialing ?? 0} on a free week</span></div>
        <div className={m.kpi}><span className={m.kpiLabel}>Paid in, all time</span><span className={m.kpiValue}>{fmt(c.money?.revenue_kobo ?? 0, 'naira')}</span><span className={m.kpiFoot}>Memberships and Selar codes</span></div>
        <div className={m.kpi}><span className={m.kpiLabel}>i-jobs share</span><span className={m.kpiValue}>{fmt(c.money?.platform_revenue_kobo ?? 0, 'naira')}</span><span className={m.kpiFoot}>{(c.platform_share_bps ?? 0) / 100}% of each payment</span></div>
        <div className={m.kpi}><span className={m.kpiLabel}>Owner earned</span><span className={m.kpiValue}>{fmt(c.money?.owner_earned_kobo ?? 0, 'naira')}</span><span className={m.kpiFoot}>Before payouts</span></div>
      </section>

      <section className={`${m.grid} ${m.g2}`}>
        <div className={m.card}>
          <h2 className={m.cardTitle}>Details</h2>
          <dl className={m.kv}>
            <dt>Link</dt><dd>/{c.slug} · invite code <span className={m.mono}>{c.invite_code}</span></dd>
            <dt>Price</dt><dd>{fmt(c.price?.amount_minor ?? 0, 'naira')} {c.billing_period}</dd>
            <dt>Free week</dt><dd>{c.trial_enabled ? 'Offered' : 'Not offered'}</dd>
            <dt>Approval</dt><dd>{c.approval_required ? 'Owner approves each member' : 'Anyone with the link'}</dd>
            <dt>Verified</dt><dd>{c.verified ? dateLabel(c.verified_at) : 'Not yet'}</dd>
            <dt>Strikes</dt><dd>{c.strikes ?? 0}</dd>
            <dt>Registration codes</dt><dd>{c.registration_codes?.count ?? 0} made for it, used {c.registration_codes?.uses ?? 0} times</dd>
            <dt>Started</dt><dd>{dateLabel(c.created_at)}</dd>
            {c.ban_reason && <><dt>Banned</dt><dd>{dateLabel(c.banned_at)}: {c.ban_reason}</dd></>}
          </dl>
          {(c.proof_links ?? []).length > 0 && (
            <div className={m.muted} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span>Proof the owner gave:</span>
              {c.proof_links!.map((l) => <a key={l} className={m.link} href={l} target="_blank" rel="noopener noreferrer nofollow" style={{ overflowWrap: 'anywhere' }}>{l}</a>)}
            </div>
          )}
        </div>
        <div className={m.card}>
          <h2 className={m.cardTitle}>Owner</h2>
          <dl className={m.kv}>
            <dt>Name</dt><dd>{c.owner?.name ?? '—'}</dd>
            <dt>Email</dt><dd>{c.owner?.email ?? '—'}</dd>
            <dt>Phone</dt><dd>{c.owner?.phone ?? '—'}</dd>
          </dl>
          <h2 className={m.cardTitle} style={{ marginTop: 8 }}>Members</h2>
          <div className={m.bars}>
            {MEMBERS.map(([k, label]) => {
              const max = Math.max(1, ...Object.values(members));
              return (
                <div key={k} className={m.barRow}>
                  <span>{label}</span>
                  <span className={m.barTrack}><i style={{ width: `${((members[k] ?? 0) / max) * 100}%` }} /></span>
                  <b>{members[k] ?? 0}</b>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {(c.recent_payments ?? []).length > 0 && (
        <section className={m.card}>
          <div className={m.cardHead}>
            <h2 className={m.cardTitle}>Latest payments</h2>
            {has(a, 'payouts') && <Link className={m.link} href={`/master/payments?q=${encodeURIComponent(c.name)}`}>All payments</Link>}
          </div>
          <div className={m.tableWrap} style={{ border: 0 }}>
            <table className={m.table}>
              <thead><tr><th>When</th><th>For</th><th>Payer</th><th className={m.num}>Amount</th><th>Status</th></tr></thead>
              <tbody>
                {c.recent_payments!.map((p) => (
                  <tr key={p.id}>
                    <td className={m.muted}>{dateLabel(p.paid_at ?? p.created_at, true)}</td>
                    <td>{p.purpose === 'code_batch' ? 'Selar codes' : 'Membership'}</td>
                    <td>{p.payer ?? '—'}</td>
                    <td className={m.num}>{fmt(p.amount_kobo, 'naira')}</td>
                    <td><span className={`${m.tag} ${p.status === 'succeeded' ? m.tagGood : p.status === 'failed' ? m.tagBad : m.tagWarn}`}>{p.status === 'succeeded' ? 'Paid' : p.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {has(a, 'communities') && c.status !== 'banned' && (
        <section className={m.card}>
          <h2 className={m.cardTitle}>{c.status === 'pending_review' ? 'Decide on this community' : 'Take action'}</h2>
          {v && <p className={m.muted}>Application sent {dateLabel(v.submitted_at)}{v.decision ? ` · last decision: ${v.decision.replace(/_/g, ' ')}` : ''}{v.note ? ` · “${v.note}”` : ''}</p>}
          {c.status === 'pending_review' && <CommunityVerify communityId={c.id} />}
          <details>
            <summary className={m.link} style={{ cursor: 'pointer', width: 'max-content' }}>Ban this community</summary>
            <div style={{ paddingTop: 10 }}><BanForm communityId={c.id} /></div>
          </details>
        </section>
      )}
    </>
  );
}
