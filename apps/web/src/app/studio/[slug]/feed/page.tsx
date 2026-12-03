import { engine, must } from '@/lib/engine';
import { timeAgo, typeLabel } from '@/lib/format';
import { FocusForm, JobPickActions, UnhideButton } from '../_parts/feed-parts';
import { Head } from '../_parts/head';
import { loadStudio } from '../_parts/load';
import f from './feed.module.css';

export const metadata = { title: 'Job feed' };

type Row = { id: string; title: string; company_name: string; employment_type?: string | null; first_seen_at?: string | null; from_community?: boolean };

/** Shape the jobs members see: a focus, pinned picks with notes, and jobs hidden from the feed. */
export default async function Feed({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ find?: string }> }) {
  const c = await loadStudio((await params).slug);
  const find = (await searchParams).find?.trim().slice(0, 120) || '';
  const api = await engine();
  const [feed, found] = await Promise.all([
    api.GET('/owner/communities/{communityId}/feed', { params: { path: { communityId: c.id } } }).then(must),
    find ? api.GET('/jobs', { params: { query: { q: find, limit: 10 } } }).then((r) => r.data?.items ?? []) : Promise.resolve([]),
  ]);
  const pinnedIds = new Set(feed.pinned.map((p) => p.job_id));
  const hiddenIds = new Set(feed.hidden.map((p) => p.job_id));
  const preview = [...(feed.preview.items ?? [])] as Row[];
  const meta = (j: Row) => [j.company_name, typeLabel(j.employment_type), j.first_seen_at ? timeAgo(j.first_seen_at) : null].filter(Boolean).join(' · ');

  return (
    <>
      <Head eyebrow="Your space" title="Job feed" lead="Choose what kind of jobs your members see first, pin the ones you’d recommend, and hide the ones you wouldn’t." />
      <div className={f.grid}>
        <div className={f.col}>
          <FocusForm id={c.id} focus={{ categories: feed.focus.categories ?? [], keywords: feed.focus.keywords ?? [], exclude_keywords: feed.focus.exclude_keywords ?? [], countries: feed.focus.countries ?? [], employment_types: feed.focus.employment_types ?? [] }} />

          <section className={f.card} aria-labelledby="now">
            <div>
              <h2 className={f.h2} id="now">Your feed now</h2>
              <p className={f.help}>The newest jobs your members see after your pins. Pin one to put it at the top with a note, or hide it.</p>
            </div>
            {preview.length === 0 ? <p className={f.help}>No jobs fit this focus right now. Try fewer filters.</p> : (
              <ul className={f.jobs}>
                {preview.map((j) => (
                  <li key={j.id} className={f.job}>
                    <a href={`/community/${c.slug}/jobs/${j.id}`} target="_blank" rel="noopener"><b>{j.title}</b>{j.from_community && <span className={f.tag}>Yours</span>}<br /><span className={f.meta}>{meta(j)}</span></a>
                    <JobPickActions id={c.id} jobId={j.id} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className={f.col}>
          <section className={f.card} aria-labelledby="pinned">
            <div>
              <h2 className={f.h2} id="pinned">Pinned <span className={f.count}>{feed.pinned.length}/{feed.max_pinned ?? 12}</span></h2>
              <p className={f.help}>At the top of your space, with your note. The newest pin comes first.</p>
            </div>
            {feed.pinned.length === 0 ? <p className={f.help}>Nothing pinned yet.</p> : (
              <ul className={f.jobs}>
                {feed.pinned.map((p) => (
                  <li key={p.job_id} className={f.job}>
                    <span><b>{p.title}</b><br /><span className={f.meta}>{p.company_name}{p.live ? '' : ' · closed, members no longer see it'}</span></span>
                    <JobPickActions id={c.id} jobId={p.job_id!} pinned />
                    {p.note && <span className={f.note}>{p.note}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={f.card} aria-labelledby="find">
            <div>
              <h2 className={f.h2} id="find">Find a job to pin</h2>
              <p className={f.help}>Search every job on i-jobs, even ones outside your focus.</p>
            </div>
            <form className={f.search} action={`/studio/${c.slug}/feed#find`} role="search">
              <input className="input" name="find" defaultValue={find} placeholder="customer support, Figma" aria-label="Search jobs to pin" />
              <button className="btn btn-line btn-sm">Search</button>
            </form>
            {find && (found.length === 0 ? <p className={f.help}>No jobs match “{find}”.</p> : (
              <ul className={f.jobs}>
                {found.map((j) => (
                  <li key={j.id} className={f.job}>
                    <span><b>{j.title}</b><br /><span className={f.meta}>{meta(j as Row)}</span></span>
                    {pinnedIds.has(j.id) ? <span className={f.meta}>Pinned</span> : hiddenIds.has(j.id) ? <span className={f.meta}>Hidden</span> : <JobPickActions id={c.id} jobId={j.id} />}
                  </li>
                ))}
              </ul>
            ))}
          </section>

          {feed.hidden.length > 0 && (
            <section className={f.card} aria-labelledby="hidden">
              <h2 className={f.h2} id="hidden">Hidden</h2>
              <ul className={f.jobs}>
                {feed.hidden.map((p) => (
                  <li key={p.job_id} className={f.job}>
                    <span><b>{p.title}</b><br /><span className={f.meta}>{p.company_name}</span></span>
                    <UnhideButton id={c.id} jobId={p.job_id!} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
