import Link from 'next/link';
import { engine, type Schemas } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import { JobGrid } from './_parts/jobs';
import { inside, loadSpace, signedIn } from './_parts/load';
import { Mark } from './_parts/mark';
import s from './space.module.css';

/** The space's home: for members, the welcome, the pinned update, the owner's picks and what's new; for everyone else, the about and a taste of the jobs. */
export default async function SpaceHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const space = await loadSpace(slug);
  const api = await engine({ anonymous: !(await signedIn()) });
  const members = inside(space);
  const [feed, updates] = await Promise.all([
    api.GET('/spaces/{slug}/jobs', { params: { path: { slug: space.slug }, query: { limit: 6 } } }).then((r) => r.data ?? null),
    members ? api.GET('/spaces/{slug}/announcements', { params: { path: { slug: space.slug } } }).then((r) => r.data?.items ?? []) : Promise.resolve([] as Schemas['Announcement'][]),
  ]);
  const pinned = feed?.pinned ?? [];
  const latest = feed?.items ?? [];
  const owner = space.owner_first_name;

  if (!members) {
    const pending = space.viewer.role === 'pending' && space.viewer.membership;
    return (
      <div className={s.cols}>
        <div className={s.stack}>
          {pending && (
            <div className={s.notice}>
              <span>You’ve started joining {space.name}. Finish to see every job and the owner’s updates.</span>
              <Link className={s.btnSpace} href={`/app/membership/${space.viewer.membership!.id}`}>Finish joining</Link>
            </div>
          )}
          {space.description && (
            <section className={s.sec} aria-labelledby="about">
              <h2 className={s.h2} id="about">About {space.name}</h2>
              <p className={s.about}>{space.description}</p>
            </section>
          )}
          <section className={s.sec} aria-labelledby="taste">
            <div className={s.secHead}>
              <h2 className={s.h2} id="taste">Jobs members are seeing</h2>
              <span className={s.sub}>A few of them. Members see every one.</span>
            </div>
            {pinned.length + latest.length === 0 ? <div className={s.empty}><b>New jobs arrive every day.</b><span>Join to get the ones that fit you.</span></div> : (
              <div className={s.lock}>
                <JobGrid jobs={[...pinned, ...latest].slice(0, 6)} slug={space.slug} community={space.name} owner={owner} />
                {space.status === 'active' && <div className={s.lockFade}><Link className={s.btnSpace} href={space.join_path}>Join to see every job</Link></div>}
              </div>
            )}
          </section>
        </div>
        <aside className={s.side}>
          <div className={s.card}>
            <h2 className={s.h2} style={{ fontSize: 17 }}>What members get</h2>
            <ul className={s.perks}>
              <Perk icon="M12 3l2.4 5 5.6.8-4 4 1 5.6-5-2.7-5 2.7 1-5.6-4-4 5.6-.8z" title={`Jobs picked by ${owner ?? 'the owner'}`} text="Pinned with a note on why each one is worth it." />
              <Perk icon="M4 12h4l3-8 4 16 3-8h2" title="Matches to your CV" text="i-jobs reads your CV and finds the remote jobs that fit." />
              <Perk icon="M5 12l4 4L19 6" title="Help applying" text="Ready-to-send applications, and autopilot when you want it." />
              <Perk icon="M4 6h16v10H8l-4 4z" title="Updates from the community" text="News and tips from the people who run it." />
            </ul>
            {space.status === 'active' && <Link className={s.btnSpace} href={space.join_path}>Join {space.name}</Link>}
            {!(await signedIn()) && <p className={s.sub}>Already a member? <Link className={s.more} href={`/sign-in?next=/community/${space.slug}`}>Sign in</Link></p>}
          </div>
        </aside>
      </div>
    );
  }

  const top = updates.find((u) => u.pinned) ?? updates[0];
  return (
    <div className={s.cols}>
      <div className={s.stack}>
        {space.welcome_message && (
          <section className={`${s.card} ${s.welcome}`} aria-label="Welcome">
            <p>{space.welcome_message}</p>
            <span className={s.from}><Mark name={space.name} url={space.brand.logo_url} size={26} style={{ borderRadius: 7 }} />{owner ? `${owner}, ${space.name}` : space.name}</span>
          </section>
        )}
        {top && <TopUpdate top={top} slug={space.slug} count={updates.length} className={s.onlyNarrow} />}
        {pinned.length > 0 && (
          <section className={s.sec} aria-labelledby="picks">
            <div className={s.secHead}>
              <h2 className={s.h2} id="picks">Picked by {owner ?? 'the owner'}</h2>
              <span className={s.sub}>Jobs worth your time this week</span>
            </div>
            <JobGrid jobs={pinned} slug={space.slug} community={space.name} owner={owner} />
          </section>
        )}
        <section className={s.sec} aria-labelledby="new">
          <div className={s.secHead}>
            <h2 className={s.h2} id="new">New in {space.name}</h2>
            <Link className={s.more} href={`/community/${space.slug}/jobs`}>See every job</Link>
          </div>
          {latest.length === 0 ? <div className={s.empty}><b>No new jobs here yet.</b><span>New ones arrive every day; check back soon.</span></div> : <JobGrid jobs={latest} slug={space.slug} community={space.name} owner={owner} />}
        </section>
      </div>
      <aside className={s.side}>
        {top && <TopUpdate top={top} slug={space.slug} count={updates.length} className={s.onlyWide} />}
        <section className={s.card} aria-labelledby="yours">
          <h2 className={s.h2} id="yours" style={{ fontSize: 17 }}>Your job search</h2>
          <nav className={s.links}>
            <Link href="/app/matches">Your matches <span aria-hidden="true">→</span></Link>
            <Link href="/app/queue">Apply queue <span aria-hidden="true">→</span></Link>
            <Link href="/app/applications">Applications <span aria-hidden="true">→</span></Link>
            <Link href="/app/profile">Profile &amp; CV <span aria-hidden="true">→</span></Link>
          </nav>
        </section>
        {space.description && (
          <section className={s.card} aria-labelledby="about">
            <h2 className={s.h2} id="about" style={{ fontSize: 17 }}>About</h2>
            <p className={s.about} style={{ fontSize: 14.5 }}>{space.description}</p>
          </section>
        )}
      </aside>
    </div>
  );
}

/** The pinned (or latest) update: beside the jobs on wide screens, above them on phones. */
function TopUpdate({ top, slug, count, className }: { top: Schemas['Announcement']; slug: string; count: number; className: string }) {
  return (
    <section className={`${s.update} ${top.pinned ? s.updatePinned : ''} ${className}`} aria-label={top.pinned ? 'Pinned update' : 'Latest update'}>
      <span className={s.updateMeta}>{top.pinned ? <span className={s.pinLabel}><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 3l5 5-3 1-4 4 1 5-2 2-4-4-5 5-1-1 5-5-4-4 2-2 5 1 4-4z" /></svg>Pinned</span> : 'Latest update'} · {dateLabel(top.created_at)}</span>
      <h3>{top.title}</h3>
      <p>{top.body.length > 360 ? `${top.body.slice(0, 360).trimEnd()}…` : top.body}</p>
      <Link className={s.more} href={`/community/${slug}/updates`}>{count > 1 ? `All ${count} updates` : 'Open updates'}</Link>
    </section>
  );
}

function Perk({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <li>
      <span className={s.perkIcon}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icon} /></svg></span>
      <span><b>{title}</b>{text}</span>
    </li>
  );
}
