import Link from 'next/link';
import { ActionButton } from '@/app/app/_parts/action-button';
import { setCodeDisabled } from '@/app/actions/master';
import { engine, must } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../master.module.css';
import { needs } from '../_parts/access';
import { NewCodes, RegistrationSwitch } from '../_parts/code-parts';
import { Empty, Head, Pills } from '../_parts/head';

export const metadata = { title: 'Registration codes' };

const STATUSES = [['', 'All'], ['active', 'Active'], ['used_up', 'Used up'], ['expired', 'Expired'], ['disabled', 'Switched off']] as const;
type Status = Exclude<(typeof STATUSES)[number][0], ''>;
const TONE: Record<string, string> = { active: m.tagGood, used_up: m.tagInfo, expired: m.tagWarn, disabled: m.tagBad };
const WORD: Record<string, string> = { active: 'Active', used_up: 'Used up', expired: 'Expired', disabled: 'Switched off' };

export default async function Codes({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; cursor?: string }> }) {
  const a = await needs('/master/codes');
  const sp = await searchParams;
  const status = STATUSES.some(([k]) => k && k === sp.status) ? (sp.status as Status) : undefined;
  const q = sp.q?.trim().slice(0, 80) || undefined;
  const api = await engine();
  const [list, settings, communities] = await Promise.all([
    api.GET('/master/codes', { params: { query: { ...(q ? { q } : {}), ...(status ? { status } : {}), ...(sp.cursor ? { cursor: sp.cursor } : {}), limit: 50 } } }).then(must),
    api.GET('/master/settings').then(must),
    api.GET('/master/communities', { params: { query: { status: 'active', limit: 200 } } }).then(must),
  ]);
  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ q, status, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/master/codes${p.size ? `?${p}` : ''}`;
  };
  const summary = list.summary ?? { total: 0, active: 0, uses: 0 };

  return (
    <>
      <Head eyebrow="Growth" title="Registration codes" lead={`${summary.active?.toLocaleString('en-NG')} active of ${summary.total?.toLocaleString('en-NG')} codes · used ${summary.uses?.toLocaleString('en-NG')} times in all.`} />
      <RegistrationSwitch on={settings.registration_codes_required} canChange={a.isMaster} />
      <NewCodes communities={(communities.items ?? []).map((c) => ({ id: c.id, name: c.name }))} />

      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-label="Codes">
        <div className={m.filters} style={{ justifyContent: 'space-between' }}>
          <Pills items={STATUSES.map(([k, l]) => ({ href: href({ status: k || undefined, cursor: undefined }), label: l, on: (status ?? '') === k }))} />
          <form className={m.search} action="/master/codes">
            {status && <input type="hidden" name="status" value={status} />}
            <input className="input" name="q" defaultValue={q} placeholder="Code, label or community" aria-label="Search codes" style={{ minWidth: 220 }} />
            <button className="btn btn-line btn-sm">Search</button>
          </form>
        </div>
        {(list.items ?? []).length === 0 ? <Empty title={q || status ? 'No codes match' : 'No codes yet'}>{q || status ? 'Try another search or filter.' : 'Make your first codes above.'}</Empty> : (
          <div className={m.tableWrap}>
            <table className={m.table}>
              <thead><tr><th>Code</th><th>For</th><th className={m.num}>Used</th><th>Works until</th><th>Status</th><th>Made</th><th /></tr></thead>
              <tbody>
                {list.items!.map((c) => (
                  <tr key={c.id}>
                    <td><Link href={`/master/codes/${c.id}`} className={`${m.mono} ${m.link}`}>{c.code}</Link>{c.label && <div className={m.muted}>{c.label}</div>}</td>
                    <td>{c.community?.name ?? <span className={m.muted}>Any community</span>}</td>
                    <td className={m.num}>{c.used_count.toLocaleString('en-NG')} <span className={m.muted}>/ {c.max_uses.toLocaleString('en-NG')}</span></td>
                    <td className={m.muted}>{c.expires_at ? dateLabel(c.expires_at) : 'No end'}</td>
                    <td><span className={`${m.tag} ${TONE[c.status] ?? ''}`}>{WORD[c.status] ?? c.status}</span></td>
                    <td className={m.muted}>{dateLabel(c.created_at)}{c.created_by ? ` · ${c.created_by}` : ''}</td>
                    <td className={m.num}>
                      {c.status === 'disabled'
                        ? <ActionButton run={setCodeDisabled.bind(null, c.id, false)} label="Switch on" busy="…" done="On" />
                        : <ActionButton run={setCodeDisabled.bind(null, c.id, true)} label="Switch off" busy="…" done="Off" confirm="Stop this code working?" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.next_cursor && <div><Link className="btn btn-line btn-sm" href={href({ cursor: list.next_cursor })}>More codes</Link></div>}
      </section>
    </>
  );
}
