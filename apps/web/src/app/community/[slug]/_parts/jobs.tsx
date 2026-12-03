import { JobCard } from '@/components/job-card';
import type { SpaceJob } from './load';
import s from '../space.module.css';

/** A job in the space: the card, plus the owner's note on a pick or a "Shared by" line for the community's own posts. */
export function SpaceJobCard({ job, slug, community, owner }: { job: SpaceJob; slug: string; community: string; owner?: string | null }) {
  return (
    <div className={s.pick}>
      <JobCard job={job} base={`/community/${slug}/jobs`} />
      {job.note && (
        <p className={s.note}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 3l5 5-3 1-4 4 1 5-2 2-4-4-5 5-1-1 5-5-4-4 2-2 5 1 4-4z" /></svg>
          <span><b>{owner ?? 'The owner'}:</b> {job.note}</span>
        </p>
      )}
      {!job.note && job.from_community && <p className={s.ours}>Shared by {community}</p>}
    </div>
  );
}

export function JobGrid({ jobs, slug, community, owner }: { jobs: SpaceJob[]; slug: string; community: string; owner?: string | null }) {
  return <div className={s.grid}>{jobs.map((j) => <SpaceJobCard key={j.id} job={j} slug={slug} community={community} owner={owner} />)}</div>;
}
