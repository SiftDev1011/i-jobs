import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Description } from '@/components/job-description';
import { JobHeader } from '@/components/job-header';
import { SimilarJobs } from '@/components/similar-jobs';
import { ApplyPanel } from '@/app/app/jobs/[id]/apply-panel';
import { ReportJob } from '@/app/app/jobs/[id]/report-job';
import j from '@/app/app/jobs/[id]/member-job.module.css';
import { engine, EngineError, maybe } from '@/lib/engine';
import { inside, loadSpace } from '../../_parts/load';
import s from '../../space.module.css';

export const metadata = { title: 'Job' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A job, inside the space: members apply from here without leaving their community. */
export default async function SpaceJob({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  if (!UUID.test(id)) notFound();
  const space = await loadSpace(slug);
  // Visitors get the public job page.
  if (!inside(space)) redirect(`/jobs/${id}`);
  const api = await engine();
  let job;
  try {
    job = maybe(await api.GET('/jobs/{jobId}', { params: { path: { jobId: id } } }));
  } catch (e) {
    if (e instanceof EngineError && e.status === 410) {
      return <div className={s.empty}><b>This job has closed.</b><Link className={s.more} href={`/community/${space.slug}/jobs`}>Back to the jobs</Link></div>;
    }
    throw e;
  }
  if (!job) notFound();
  const pick = (await api.GET('/spaces/{slug}/jobs', { params: { path: { slug: space.slug }, query: { limit: 1 } } })).data?.pinned?.find((p) => p.id === id);

  return (
    <>
      <p className={s.sub}><Link className={s.more} href={`/community/${space.slug}/jobs`}>Jobs</Link> / {job.company_name}</p>
      {pick?.note && (
        <p className={s.note} style={{ fontSize: 15 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 3l5 5-3 1-4 4 1 5-2 2-4-4-5 5-1-1 5-5-4-4 2-2 5 1 4-4z" /></svg>
          <span><b>{space.owner_first_name ?? 'The owner'} picked this:</b> {pick.note}</span>
        </p>
      )}
      <div className={j.layout}>
        <div className={j.headArea}><JobHeader job={job} /></div>
        <article className={j.body}>
          {job.trust === 'unverified' && <p className={s.notice}>We couldn&rsquo;t verify this employer. Never pay a fee, and don&rsquo;t share your BVN or bank details. Report the job if anything feels off.</p>}
          {job.skills?.length ? (
            <section>
              <h2 className={j.sec}>Skills</h2>
              <ul className={j.skills}>{job.skills.map((k) => <li key={k} className="tag t-blue">{k}</li>)}</ul>
            </section>
          ) : null}
          <section>
            <h2 className={j.sec}>Job description</h2>
            {job.description ? <Description text={job.description} /> : <p>{job.summary}</p>}
          </section>
          {job.source?.credit && <p className={s.sub}>Found {job.source.url ? <a href={job.source.url} target="_blank" rel="noopener noreferrer nofollow" style={{ textDecoration: 'underline' }}>{job.source.credit}</a> : job.source.credit}</p>}
          <ReportJob jobId={job.id} />
        </article>
        <aside className={j.side}>
          <ApplyPanel jobId={job.id} autopilot={!!job.apply?.autopilot_eligible} />
        </aside>
      </div>
      <SimilarJobs id={job.id} base={`/community/${space.slug}/jobs`} />
    </>
  );
}
