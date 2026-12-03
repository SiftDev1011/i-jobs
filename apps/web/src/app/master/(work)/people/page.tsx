import { engine, must } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../master.module.css';
import { needs } from '../_parts/access';
import { Empty, Head } from '../_parts/head';

export const metadata = { title: 'People' };

const MEMBERSHIP: Record<string, string> = { active: 'paying', trialing: 'free week', pending_payment: 'waiting to pay', pending_approval: 'waiting for approval', past_due: 'payment late', cancelled: 'cancelled', expired: 'expired' };

export default async function People({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await needs('/master/people');
  const q = (await searchParams).q?.trim().slice(0, 120) ?? '';
  const found = q.length >= 2 ? must(await (await engine()).GET('/master/people', { params: { query: { q, limit: 30 } } })).items : null;
  return (
    <>
      <Head eyebrow="Operate" title="People" lead="Find someone by name, email, phone number or account id, to help them or answer a request." />
      <form className={m.search} action="/master/people" role="search">
        <input className="input" name="q" defaultValue={q} placeholder="ada@example.com, Ada Okafor, 0803…" aria-label="Find people" minLength={2} autoFocus={!q} />
        <button className="btn btn-green btn-sm">Find</button>
      </form>
      {found === null ? null : found.length === 0 ? <Empty title="Nobody matches">Check the spelling, or try their email address.</Empty> : (
        <div className={m.tableWrap}>
          <table className={m.table}>
            <thead><tr><th>Person</th><th>Contact</th><th>Communities</th><th>Sites</th><th>Joined</th></tr></thead>
            <tbody>
              {found.map((p) => (
                <tr key={p.id}>
                  <td style={{ minWidth: 180 }}>
                    <b className={m.strong}>{p.name ?? 'No name yet'}</b>{' '}
                    {p.is_staff && <span className={`${m.tag} ${m.tagMaster}`}>Staff</span>}{' '}
                    {p.is_owner && <span className={`${m.tag} ${m.tagInfo}`}>Owner</span>}{' '}
                    {p.deleted && <span className={`${m.tag} ${m.tagBad}`}>Deleted</span>}
                    {p.age_band && p.age_band !== 'adult' && p.age_band !== 'unknown' && <span className={`${m.tag} ${m.tagWarn}`}>{p.age_band === 'teen' ? '13–17' : 'Under 13'}</span>}
                    <div className={`${m.muted} ${m.mono}`} style={{ fontSize: 12 }}>{p.id}</div>
                  </td>
                  <td>{p.email ?? '—'}<div className={m.muted}>{p.phone ?? ''}</div></td>
                  <td>{(p.memberships ?? []).length === 0 ? <span className={m.muted}>None</span> : (p.memberships ?? []).map((x) => <div key={x.community?.id}>{x.community?.name} <span className={m.muted}>· {MEMBERSHIP[x.status ?? ''] ?? x.status}</span></div>)}</td>
                  <td className={m.muted}>{(p.sites ?? []).join(', ') || '—'}</td>
                  <td className={m.muted}>{dateLabel(p.joined_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
