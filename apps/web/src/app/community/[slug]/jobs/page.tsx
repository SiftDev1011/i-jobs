import Link from 'next/link';
import { engine } from '@/lib/engine';
import { JobGrid } from '../_parts/jobs';
import { inside, loadSpace, signedIn } from '../_parts/load';
import s from '../space.module.css';

export const metadata = { title: 'Jobs' };

/** Every job in the community's feed, picks first. Visitors see a taste and the way in. */
export default async function SpaceJobs({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; cursor?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const space = await loadSpace(slug);
  const members = inside(space);
  const q = sp.q?.trim().slice(0, 200) || undefined;
  const cursor = members ? sp.cursor : undefined;
  const feed = (await (await engine({ anonymous: !(await signedIn()) })).GET('/spaces/{slug}/jobs', {
    params: { path: { slug: space.slug }, query: { ...(q ? { q } : {}), ...(cursor ? { cursor } : {}), limit: 24 } },
  })).data;
  const pinned = feed?.pinned ?? [];
  const items = feed?.items ?? [];
  const owner = space.owner_first_name;
  const next = feed?.next_cursor ? `/community/${space.slug}/jobs?${new URLSearchParams({ ...(q ? { q } : {}), cursor: feed.next_cursor })}` : null;

  return (
    <>
      <div className={s.secHead}>
        <div>
          <h2 className={s.h2}>{q ? `Jobs matching “${q}”` : `Jobs in ${space.name}`}</h2>
          <p className={s.sub}>{members ? `Chosen for this community${owner ? ` by ${owner}` : ''}, newest first.` : 'A taste of what members see. Join to see every job.'}</p>
        </div>
        {members && (
          <form className={s.search} action={`/community/${space.slug}/jobs`} role="search">
            <input className="input" name="q" defaultValue={q} placeholder="Search these jobs" aria-label="Search jobs in this community" />
            <button className="btn btn-line btn-sm">Search</button>
          </form>
        )}
      </div>
      {cursor && <p className={s.sub}><Link className={s.more} href={`/community/${space.slug}/jobs${q ? `?q=${encodeURIComponent(q)}` : ''}`}>← Back to the newest</Link></p>}
      {pinned.length > 0 && (
        <section className={s.sec} aria-labelledby="picks">
          <h3 className={s.h2} style={{ fontSize: 17 }} id="picks">Picked by {owner ?? 'the owner'}</h3>
          <JobGrid jobs={pinned} slug={space.slug} community={space.name} owner={owner} />
        </section>
      )}
      <section className={s.sec} aria-label="Jobs">
        {pinned.length > 0 && items.length > 0 && <h3 className={s.h2} style={{ fontSize: 17 }}>Newest</h3>}
        {items.length === 0 && pinned.length === 0 ? (
          <div className={s.empty}><b>{q ? 'Nothing matches that search.' : 'No jobs here yet.'}</b>{q ? <span>Try a shorter word, or <Link className={s.more} href={`/community/${space.slug}/jobs`}>see every job</Link>.</span> : <span>New jobs arrive every day.</span>}</div>
        ) : members ? (
          <JobGrid jobs={items} slug={space.slug} community={space.name} owner={owner} />
        ) : (
          <div className={s.lock}>
            <JobGrid jobs={items} slug={space.slug} community={space.name} owner={owner} />
            {space.status === 'active' && <div className={s.lockFade}><Link className={s.btnSpace} href={space.join_path}>Join to see every job</Link></div>}
          </div>
        )}
      </section>
      {next && <div><Link className="btn btn-line" href={next}>More jobs</Link></div>}
    </>
  );
}
