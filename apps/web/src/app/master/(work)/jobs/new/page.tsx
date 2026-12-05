import Link from 'next/link';
import { needs } from '../../_parts/access';
import { Head } from '../../_parts/head';
import { StaffJobForm } from '../../_parts/staff-job-form';

export const metadata = { title: 'Post a job' };

export default async function NewStaffJob() {
  await needs('/master/jobs');
  return (
    <>
      <Head eyebrow="Post a job" title="New job" lead="Post a job as i-jobs. It goes live at once for everyone, with no review.">
        <Link className="btn btn-line btn-sm" href="/master/jobs">All posts</Link>
      </Head>
      <StaffJobForm />
    </>
  );
}
