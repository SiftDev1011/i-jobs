import Link from 'next/link';
import { engine, must } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import m from '../../master.module.css';
import { needs } from '../_parts/access';
import { Empty, Head, Pills } from '../_parts/head';

export const metadata = { title: 'Post a job' };

const FILTERS = [['live', 'Live'], ['ended', 'Ended'], ['', 'All']] as const;
const STATE: Record<string, [string, string]> = { live: ['Live', m.tagGood], expired: ['Expired', m.tagWarn], removed: ['Taken down', m.tagBad], scam: ['Scam', m.tagBad] };

export default async function StaffJobs({ searchParams }: { searchParams: Promise<{ status?: string; cursor?: string }> }) {
  await needs('/master/jobs');
  const sp = await searchParams;
  const status = sp.status === undefined ? 'live' : sp.status === 'live' || sp.status === 'ended' ? sp.status : undefined;
  const list = must(await (await engine()).GET('/master/jobs', { params: { query: { ...(status ? { status } : {}), ...(sp.cursor ? { cursor: sp.cursor } : {}), limit: 50 } } }));
  const href = (s: string, cursor?: string) => `/master/jobs?status=${s}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
  const n = (v: number) => v.toLocaleString('en-NG');

  return (
    <>
      <Head eyebrow="Operate" title="Post a job" lead="Jobs i-jobs posts itself. They go live at once in job search, every community’s feed and matching.">
        <Link className="btn btn-green btn-sm" href="/master/jobs/new">Post a job</Link>
      </Head>
      <Pills items={FILTERS.map(([k, l]) => ({ href: href(k), label: l, on: (status ?? '') === k }))} />
      {list.items.length === 0 ? <Empty title={status === 'live' ? 'No live posts' : 'Nothing here'}>Jobs you post show up here.</Empty> : (
        <div className={m.tableWrap}>
          <table className={m.table}>
            <thead><tr><th>Job</th><th>Who can apply</th><th className={m.num}>Matched</th><th className={m.num}>Applied</th><th>Until</th><th>Status</th></tr></thead>
            <tbody>
              {list.items.map((j) => {
                const [word, tone] = STATE[j.status] ?? [j.status, ''];
                return (
                  <tr key={j.id}>
                    <td><Link className={m.link} href={`/master/jobs/${j.id}`}>{j.title}</Link><div className={m.muted}>{j.company_name}{j.posted_by ? ` · posted by ${j.posted_by}, ${dateLabel(j.created_at)}` : ''}</div></td>
                    <td className={m.muted}>{j.location_scope === 'restricted' ? j.allowed_countries.join(', ') : 'Anywhere'}</td>
                    <td className={m.num}>{n(j.matched)}</td>
                    <td className={m.num}>{n(j.applications)}</td>
                    <td className={m.muted}>{dateLabel(j.expires_at)}</td>
                    <td><span className={`${m.tag} ${tone}`}>{word}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {list.next_cursor && <div><Link className="btn btn-line btn-sm" href={href(status ?? '', list.next_cursor)}>More</Link></div>}
    </>
  );
}
