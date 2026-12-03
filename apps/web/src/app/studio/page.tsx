import Link from 'next/link';
import { redirect } from 'next/navigation';
import { COMMUNITY_STATUS } from '@/lib/labels';
import { StatusChip } from '@/app/app/_parts/chip';
import u from '@/app/app/_ui/ui.module.css';
import { ownedCommunities } from './[slug]/_parts/load';

export const metadata = { title: 'Owner Studio', robots: { index: false, follow: false } };

/** One community opens its Studio; several get a list; none get the way to apply. */
export default async function StudioHome() {
  const list = await ownedCommunities();
  if (list.length === 1) redirect(`/studio/${list[0].slug}`);
  return (
    <main className={u.page}>
      <div className={u.head}>
        <div>
          <h1 className={u.h1}>Owner Studio</h1>
          <p className={u.lead}>Run your job community on i-jobs: its own branded space, the jobs it shows, updates to members, and what you earn.</p>
        </div>
      </div>
      {list.length === 0 ? (
        <div className={u.empty}>
          <p>You don’t run a community on i-jobs yet.</p>
          <Link className="btn btn-green btn-sm" href="/owners/apply">Apply to run one</Link>
        </div>
      ) : (
        <ul className={u.list}>
          {list.map((c) => (
            <li key={c.id}>
              <Link href={`/studio/${c.slug}`} className={`${u.card} ${u.row} ${u.between}`}>
                <span><b>{c.name}</b><br /><span className={u.muted}>/{c.slug} · code {c.invite_code}</span></span>
                <StatusChip value={c.status} map={COMMUNITY_STATUS} />
              </Link>
            </li>
          ))}
          <li><Link className="btn btn-line btn-sm" href="/owners/apply">Apply to run another</Link></li>
        </ul>
      )}
    </main>
  );
}
