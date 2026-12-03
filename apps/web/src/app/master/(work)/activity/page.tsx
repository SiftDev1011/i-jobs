import Link from 'next/link';
import { engine, must } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../master.module.css';
import { needs } from '../_parts/access';
import { Empty, Head, Pills } from '../_parts/head';

export const metadata = { title: 'Activity log' };

const KINDS = [['', 'Everything'], ['staff.', 'Team'], ['community.', 'Communities'], ['registration_code', 'Codes'], ['setting.', 'Settings'], ['payout', 'Payouts'], ['job', 'Jobs']] as const;

/** Plain words for what happened. */
const WHAT: Record<string, string> = {
  'staff.invited': 'invited someone to the team', 'staff.joined': 'joined the team', 'staff.permissions_changed': 'changed someone’s permissions',
  'staff.removed': 'removed someone from the team', 'staff.invite_revoked': 'cancelled an invitation', 'staff.made_master': 'was made the master',
  'setting.changed': 'changed a setting', 'registration_codes.created': 'made registration codes', 'registration_code.disabled': 'switched a code off',
  'registration_code.enabled': 'switched a code on', 'community.approved': 'approved a community', 'community.rejected': 'rejected a community',
  'community.needs_more_info': 'asked a community for more', 'community.banned': 'banned a community',
};
const what = (a: string) => WHAT[a] ?? a.replace(/[._]/g, ' ');

function detail(action: string, meta: Record<string, unknown>): string | null {
  if (action === 'setting.changed') return `${String(meta.key).replace(/_/g, ' ')}: ${meta.value ? 'on' : 'off'}`;
  if (action === 'staff.invited') return String(meta.email ?? '');
  if (action === 'registration_codes.created') return `${meta.count} code${meta.count === 1 ? '' : 's'}${meta.label ? ` · ${meta.label}` : ''}`;
  if (action === 'staff.permissions_changed') return `now: ${((meta.to as string[]) ?? []).join(', ') || 'nothing'}`;
  if (typeof meta.note === 'string' && meta.note) return meta.note;
  if (typeof meta.reason === 'string' && meta.reason) return meta.reason;
  return null;
}

export default async function Activity({ searchParams }: { searchParams: Promise<{ action?: string; cursor?: string }> }) {
  await needs('/master/activity');
  const sp = await searchParams;
  const action = KINDS.some(([k]) => k && k === sp.action) ? sp.action : undefined;
  const log = must(await (await engine()).GET('/master/activity', { params: { query: { ...(action ? { action } : {}), ...(sp.cursor ? { cursor: sp.cursor } : {}), limit: 50 } } }));
  const href = (p: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ action, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/master/activity${q.size ? `?${q}` : ''}`;
  };
  const items = log.items ?? [];
  return (
    <>
      <Head eyebrow="Master" title="Activity log" lead="Everything you and your team did, newest first." />
      <Pills items={KINDS.map(([k, l]) => ({ href: href({ action: k || undefined, cursor: undefined }), label: l, on: (action ?? '') === k }))} />
      {items.length === 0 ? <Empty title="Nothing here yet" /> : (
        <section className={m.card}>
          <ul className={m.timeline}>
            {items.map((e) => {
              const d = detail(e.action, (e.meta ?? {}) as Record<string, unknown>);
              return (
                <li key={e.id}>
                  <time dateTime={e.at}>{dateLabel(e.at, true)}</time>
                  <span>
                    <b>{e.actor?.name ?? e.actor?.email ?? 'Someone'}</b> {what(e.action)}
                    {d && <span className={m.muted}> · {d}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {log.next_cursor && <div><Link className="btn btn-line btn-sm" href={href({ cursor: log.next_cursor })}>Older</Link></div>}
    </>
  );
}
