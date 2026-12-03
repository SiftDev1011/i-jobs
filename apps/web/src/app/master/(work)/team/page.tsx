import { ActionButton } from '@/app/app/_parts/action-button';
import { removeStaff, revokeInvite } from '@/app/actions/master';
import { engine, must } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../master.module.css';
import { needs } from '../_parts/access';
import { type Permission, PERMISSIONS } from '../_parts/areas';
import { Head } from '../_parts/head';
import { InviteForm, PermissionsForm } from '../_parts/team-parts';

export const metadata = { title: 'Team' };

const label = (p: string) => PERMISSIONS.find((x) => x.key === p)?.label ?? p;

export default async function Team() {
  await needs('/master/team');
  const team = must(await (await engine()).GET('/master/staff'));

  return (
    <>
      <Head eyebrow="Master" title="Team" lead="Everyone who works on i-jobs with you, and what each of them can open. Only you can invite people, change permissions or remove someone." />

      <InviteForm />

      <section className={m.card} aria-labelledby="members">
        <div className={m.cardHead}>
          <h2 className={m.cardTitle} id="members">On the team</h2>
          <span className={m.cardSub}>{team.members.length} {team.members.length === 1 ? 'person' : 'people'}</span>
        </div>
        <div className={m.tableWrap} style={{ border: 0 }}>
          <table className={m.table}>
            <thead><tr><th>Name</th><th>Can open</th><th>Joined</th><th>Last active</th><th /></tr></thead>
            <tbody>
              {team.members.map((s) => (
                <tr key={s.user_id}>
                  <td style={{ minWidth: 200 }}>
                    <b className={m.strong}>{s.name ?? s.email}</b>{' '}
                    {s.is_master && <span className={`${m.tag} ${m.tagMaster}`}>Master</span>}
                    <div className={m.muted}>{s.email}</div>
                  </td>
                  <td style={{ minWidth: 220 }}>
                    {s.is_master ? <span className={m.muted}>Everything</span> : s.permissions.length === 0 ? <span className={m.muted}>Nothing yet</span> : (
                      <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{s.permissions.map((p) => <span key={p} className={`${m.tag} ${m.tagInfo}`}>{label(p)}</span>)}</span>
                    )}
                    {!s.is_master && (
                      <details>
                        <summary className={m.link} style={{ cursor: 'pointer', fontSize: 13.5, marginTop: 6, width: 'max-content' }}>Change</summary>
                        <PermissionsForm userId={s.user_id} value={s.permissions as Permission[]} />
                      </details>
                    )}
                  </td>
                  <td className={m.muted}>{dateLabel(s.joined_at)}{s.invited_by ? ` · by ${s.invited_by}` : ''}</td>
                  <td className={m.muted}>{s.last_active_at ? dateLabel(s.last_active_at, true) : '—'}</td>
                  <td className={m.num}>
                    {!s.is_master && <ActionButton run={removeStaff.bind(null, s.user_id)} label="Remove" busy="Removing…" done="Removed" confirm={`Remove ${s.name?.split(' ')[0] ?? 'them'}?`} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {team.invites.length > 0 && (
        <section className={m.card} aria-labelledby="invites">
          <h2 className={m.cardTitle} id="invites">Waiting to accept</h2>
          <div className={m.tableWrap} style={{ border: 0 }}>
            <table className={m.table}>
              <thead><tr><th>Email</th><th>Will open</th><th>Link works until</th><th /></tr></thead>
              <tbody>
                {team.invites.map((v) => (
                  <tr key={v.id}>
                    <td><b className={m.strong}>{v.email}</b></td>
                    <td>{v.permissions.length ? v.permissions.map(label).join(', ') : <span className={m.muted}>Nothing yet</span>}</td>
                    <td className={m.muted}>{dateLabel(v.expires_at, true)}</td>
                    <td className={m.num}><ActionButton run={revokeInvite.bind(null, v.id)} label="Cancel" busy="Cancelling…" done="Cancelled" confirm="Cancel this invitation?" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
