'use client';

import { useActionState, useState } from 'react';
import { ActionButton } from '@/app/app/_parts/action-button';
import { hideJob, pinJob, saveFocus, unpickJob } from '@/app/actions/studio';
import type { Result } from '@/lib/act';
import f from '../feed/feed.module.css';

export const CATEGORIES: [string, string][] = [
  ['engineering', 'Engineering'], ['data', 'Data'], ['design', 'Design'], ['product', 'Product'], ['marketing', 'Marketing'], ['sales', 'Sales'],
  ['customer-support', 'Customer support'], ['writing', 'Writing'], ['operations', 'Operations'], ['finance', 'Finance'], ['hr', 'HR'],
  ['education', 'Education'], ['health', 'Health'], ['legal', 'Legal'], ['ngo', 'NGO'], ['internships', 'Internships'], ['other', 'Other'],
];
export const TYPES: [string, string][] = [['full_time', 'Full time'], ['part_time', 'Part time'], ['contract', 'Contract'], ['freelance', 'Freelance'], ['internship', 'Internship'], ['graduate', 'Graduate'], ['temporary', 'Temporary']];
export const COUNTRIES: [string, string][] = [['NG', 'Nigeria'], ['GH', 'Ghana'], ['KE', 'Kenya'], ['ZA', 'South Africa'], ['EG', 'Egypt'], ['RW', 'Rwanda'], ['UG', 'Uganda'], ['TZ', 'Tanzania'], ['CM', 'Cameroon'], ['SN', 'Senegal'], ['ET', 'Ethiopia'], ['MA', 'Morocco']];

type Focus = { categories: string[]; keywords: string[]; exclude_keywords: string[]; countries: string[]; employment_types: string[] };

export function FocusForm({ id, focus }: { id: string; focus: Focus }) {
  const [r, act, pending] = useActionState<Result | null, FormData>(saveFocus.bind(null, id), null);
  const others = focus.countries.filter((c) => !COUNTRIES.some(([k]) => k === c));
  const pills = (name: string, options: [string, string][], value: string[]) => (
    <div className={f.pills}>
      {options.map(([k, label]) => (
        <label key={k} className={f.pill}><input type="checkbox" name={name} value={k} defaultChecked={value.includes(k)} />{label}</label>
      ))}
    </div>
  );
  return (
    <form action={act} className={f.card} aria-labelledby="focus">
      <div>
        <h2 className={f.h2} id="focus">What your feed focuses on</h2>
        <p className={f.help}>Your members see jobs that fit all of these. Leave a part empty for “any”. Jobs you post always show.</p>
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className={f.legend}>Kinds of work</legend>{pills('category', CATEGORIES, focus.categories)}</fieldset>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className={f.legend}>Open to people in</legend>{pills('country', COUNTRIES, focus.countries)}
        <label className={f.field} style={{ marginTop: 10, fontWeight: 400 }}>Other countries (2-letter codes, e.g. ZM, BW)
          <input className="input" name="other_countries" defaultValue={others.join(', ')} />
        </label>
        <p className={f.help}>Jobs open worldwide always count.</p>
      </fieldset>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className={f.legend}>Job types</legend>{pills('employment_type', TYPES, focus.employment_types)}</fieldset>
      <div className={f.two}>
        <label className={f.field}>Must mention any of
          <input className="input" name="keywords" defaultValue={focus.keywords.join(', ')} placeholder="figma, ui, product design" />
        </label>
        <label className={f.field}>Leave out jobs mentioning
          <input className="input" name="exclude_keywords" defaultValue={focus.exclude_keywords.join(', ')} placeholder="senior, crypto" />
        </label>
      </div>
      <div className={f.save}>
        <button className="btn btn-green btn-sm" disabled={pending}>{pending ? 'Saving…' : 'Save focus'}</button>
        {r && (r.ok ? <span className="ok" role="status">Saved. The preview shows your feed now.</span> : <span className="err" role="alert">{r.error}</span>)}
      </div>
    </form>
  );
}

/** Pin (with an optional note for members) or hide one job. */
export function JobPickActions({ id, jobId, pinned }: { id: string; jobId: string; pinned?: boolean }) {
  const [open, setOpen] = useState(false);
  const [r, act, pending] = useActionState<Result | null, FormData>(pinJob.bind(null, id, jobId), null);
  if (pinned) return <div className={f.acts}><ActionButton run={() => unpickJob(id, jobId)} label="Unpin" busy="…" done="Unpinned" /></div>;
  if (r?.ok) return <div className={f.acts}><span className="muted-sm" role="status">Pinned</span></div>;
  return (
    <>
      <div className={f.acts}>
        <button type="button" className="btn btn-line btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>Pin</button>
        <ActionButton run={() => hideJob(id, jobId)} label="Hide" busy="…" done="Hidden" />
      </div>
      {open && (
        <form action={act} className={f.pinForm}>
          <input className="input" name="note" maxLength={280} placeholder="Why it’s worth it (optional): “Great first remote role”" aria-label="Note for members" autoFocus />
          <button className="btn btn-green btn-sm" disabled={pending}>{pending ? 'Pinning…' : 'Pin to the top'}</button>
          {r && !r.ok && <span className="err" role="alert">{r.error}</span>}
        </form>
      )}
    </>
  );
}

export function UnhideButton({ id, jobId }: { id: string; jobId: string }) {
  return <ActionButton run={() => unpickJob(id, jobId)} label="Show again" busy="…" done="Showing" />;
}
