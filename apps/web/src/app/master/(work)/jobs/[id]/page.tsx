import Link from 'next/link';
import { notFound } from 'next/navigation';
import { engine, maybe } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../../master.module.css';
import { needs } from '../../_parts/access';
import { Head } from '../../_parts/head';
import { StaffJobActions } from '../../_parts/staff-job-actions';
import { StaffJobForm } from '../../_parts/staff-job-form';

export const metadata = { title: 'Post a job' };

export default async function StaffJob({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string }> }) {
  await needs('/master/jobs');
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const job = maybe(await (await engine()).GET('/master/jobs/{jobId}', { params: { path: { jobId: id } } }));
  if (!job) notFound();
  const done = (await searchParams).done;
  const removed = job.status === 'removed' || job.status === 'scam';
  const state = job.status === 'live' ? `Live until ${dateLabel(job.expires_at)}` : removed ? 'Taken down' : `Ended ${dateLabel(job.expires_at)}`;

  return (
    <>
      <Head eyebrow="Post a job" title={job.title} lead={`${job.company_name} · ${state}`}>
        {job.status === 'live' && <Link className="btn btn-line btn-sm" href={`/jobs/${job.id}`} target="_blank">See it live</Link>}
        <Link className="btn btn-line btn-sm" href="/master/jobs">All posts</Link>
      </Head>
      {done === 'posted' && <p className="ok" role="status">Posted. It’s live now and will be matched to members within minutes.</p>}
      {done === 'saved' && <p className="ok" role="status">Saved.</p>}
      <section className={m.card} aria-label="Status"><StaffJobActions id={job.id} live={job.status === 'live'} removed={removed} /></section>
      {!removed && <StaffJobForm job={job} />}
    </>
  );
}
