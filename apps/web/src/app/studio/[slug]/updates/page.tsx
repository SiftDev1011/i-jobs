import { engine, must } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import f from '../feed/feed.module.css';
import { Head } from '../_parts/head';
import { loadStudio } from '../_parts/load';
import { NewUpdate, UpdateActions } from '../_parts/update-parts';

export const metadata = { title: 'Updates' };

export default async function Updates({ params }: { params: Promise<{ slug: string }> }) {
  const c = await loadStudio((await params).slug);
  const items = must(await (await engine()).GET('/owner/communities/{communityId}/announcements', { params: { path: { communityId: c.id } } })).items;
  return (
    <>
      <Head eyebrow="Your space" title="Updates" lead="News, tips and events for your members. One update can be pinned to the top of your space." />
      <div className={f.grid}>
        <div className={f.col}><NewUpdate id={c.id} live={c.status === 'active'} /></div>
        <section className={f.card} aria-labelledby="posted">
          <h2 className={f.h2} id="posted">Posted</h2>
          {items.length === 0 ? <p className={f.help}>Nothing posted yet.</p> : (
            <ul className={f.jobs}>
              {items.map((u) => (
                <li key={u.id} className={f.job}>
                  <span><b>{u.title}</b>{u.pinned && <span className={f.tag}>Pinned</span>}<br /><span className={f.meta}>{dateLabel(u.created_at, true)}</span></span>
                  <UpdateActions id={c.id} update={{ id: u.id, title: u.title, body: u.body, pinned: u.pinned }} />
                  <span className={f.meta} style={{ gridColumn: '1/-1', whiteSpace: 'pre-wrap', color: 'var(--ink-2)' }}>{u.body.length > 280 ? `${u.body.slice(0, 280)}…` : u.body}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
