import Link from 'next/link';
import { notFound } from 'next/navigation';
import { engine, maybe } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../../master.module.css';
import { needs } from '../../_parts/access';
import { Empty, Head } from '../../_parts/head';

export const metadata = { title: 'Registration code' };

export default async function CodeUses({ params }: { params: Promise<{ id: string }> }) {
  await needs('/master/codes');
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const r = maybe(await (await engine()).GET('/master/codes/{codeId}/uses', { params: { path: { codeId: id } } }));
  if (!r) notFound();
  const c = r.code;
  return (
    <>
      <p className={m.muted}><Link className={m.link} href="/master/codes">Registration codes</Link> / {c.code}</p>
      <Head title={c.code} lead={c.label ?? undefined} />
      <section className={m.card}>
        <dl className={m.kv}>
          <dt>For</dt><dd>{c.community?.name ?? 'Any community'}</dd>
          <dt>Used</dt><dd>{c.used_count} of {c.max_uses}</dd>
          <dt>Works until</dt><dd>{c.expires_at ? dateLabel(c.expires_at, true) : 'No end date'}</dd>
          <dt>Status</dt><dd>{c.status.replace('_', ' ')}</dd>
          <dt>Made</dt><dd>{dateLabel(c.created_at, true)}{c.created_by ? ` by ${c.created_by}` : ''}</dd>
        </dl>
      </section>
      <section className={m.card} aria-labelledby="uses">
        <h2 className={m.cardTitle} id="uses">Who used it</h2>
        {r.items.length === 0 ? <Empty title="Nobody yet" /> : (
          <ul className={m.timeline}>
            {r.items.map((u) => (
              <li key={u.id}><time>{dateLabel(u.used_at, true)}</time><span><b>{u.first_name ?? 'Someone'}</b> joined {u.community?.name}</span></li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
