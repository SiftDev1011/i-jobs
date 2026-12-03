import { redirect } from 'next/navigation';
import { engine } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import { inside, loadSpace } from '../_parts/load';
import s from '../space.module.css';

export const metadata = { title: 'Updates' };

export default async function SpaceUpdates({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const space = await loadSpace(slug);
  if (!inside(space)) redirect(`/community/${space.slug}`);
  const items = (await (await engine()).GET('/spaces/{slug}/announcements', { params: { path: { slug: space.slug } } })).data?.items ?? [];
  return (
    <section className={s.sec} aria-labelledby="updates" style={{ maxWidth: 760 }}>
      <div>
        <h2 className={s.h2} id="updates">Updates</h2>
        <p className={s.sub}>News and tips from {space.name}.</p>
      </div>
      {items.length === 0 ? <div className={s.empty}><b>No updates yet.</b><span>When there’s news, it shows here and in your notifications.</span></div> : items.map((u) => (
        <article key={u.id} className={`${s.update} ${u.pinned ? s.updatePinned : ''}`} id={u.id}>
          <span className={s.updateMeta}>{u.pinned && <><span className={s.pinLabel}><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 3l5 5-3 1-4 4 1 5-2 2-4-4-5 5-1-1 5-5-4-4 2-2 5 1 4-4z" /></svg>Pinned</span> · </>}{u.author ?? space.name} · {dateLabel(u.created_at, true)}</span>
          <h3>{u.title}</h3>
          <p>{u.body}</p>
        </article>
      ))}
    </section>
  );
}
