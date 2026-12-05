'use client';

import { useActionState, useState } from 'react';
import { saveStaffJob } from '@/app/actions/master';
import type { Result } from '@/lib/act';
import type { Schemas } from '@/lib/engine';
import m from '../../master.module.css';
import { keepTyped } from '@/lib/keep-typed';

type Job = Schemas['StaffJob'];

const TYPES: [string, string][] = [['full_time', 'Full-time'], ['part_time', 'Part-time'], ['contract', 'Contract'], ['freelance', 'Freelance'], ['internship', 'Internship'], ['graduate', 'Graduate'], ['temporary', 'Temporary']];
const CATEGORIES: [string, string][] = [
  ['engineering', 'Engineering'], ['data', 'Data'], ['design', 'Design'], ['product', 'Product'], ['marketing', 'Marketing'], ['sales', 'Sales'],
  ['customer-support', 'Customer support'], ['writing', 'Writing'], ['operations', 'Operations'], ['finance', 'Finance'], ['hr', 'HR'],
  ['education', 'Education'], ['health', 'Health'], ['legal', 'Legal'], ['ngo', 'NGO'], ['internships', 'Internships'], ['other', 'Other'],
];
const PERIODS: [string, string][] = [['month', 'a month'], ['year', 'a year'], ['week', 'a week'], ['day', 'a day'], ['hour', 'an hour'], ['project', 'per project']];
const minorToText = (v: number | null | undefined) => (v == null ? '' : String(v / 100));
const lagosDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }) : '');

export function StaffJobForm({ job }: { job?: Job }) {
  const [scope, setScope] = useState<'worldwide' | 'restricted'>(job?.location_scope ?? 'worldwide');
  const [how, setHow] = useState<'link' | 'email'>(job?.apply_email ? 'email' : 'link');
  const [r, act, pending] = useActionState<Result | null, FormData>(saveStaffJob.bind(null, job?.id ?? null), null);
  const flagged = r && !r.ok && r.field === 'confirm_flags';

  return (
    <form onSubmit={keepTyped(act)} className={m.card} style={{ gap: 16 }} aria-label={job ? 'Edit the job' : 'Post a job'}>
      <div className={`${m.grid} ${m.g2}`} style={{ gap: 12 }}>
        <label className="field-label">Job title<input className="input" name="title" required minLength={3} maxLength={200} defaultValue={job?.title} placeholder="Customer Support Lead" /></label>
        <label className="field-label">Company<input className="input" name="company_name" required minLength={2} maxLength={120} defaultValue={job?.company_name} placeholder="Acme Ltd" /></label>
      </div>
      <label className="field-label">About the job <span className="hint">(at least 100 characters: what they’ll do, who you want, how it works)</span>
        <textarea className="input" name="description" required minLength={100} maxLength={20000} rows={10} defaultValue={job?.description} />
      </label>

      <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <legend className="field-label" style={{ padding: 0 }}>Who can apply</legend>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 14.5 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="radio" name="location_scope" value="worldwide" checked={scope === 'worldwide'} onChange={() => setScope('worldwide')} />Anyone, anywhere (remote)</label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="radio" name="location_scope" value="restricted" checked={scope === 'restricted'} onChange={() => setScope('restricted')} />Only people in some countries</label>
        </div>
        {scope === 'restricted' && <label className="field-label">Countries <span className="hint">(2-letter codes: NG, GH, KE)</span><input className="input" name="allowed_countries" required defaultValue={job?.allowed_countries.join(', ')} placeholder="NG, GH" style={{ maxWidth: 320, textTransform: 'uppercase' }} /></label>}
      </fieldset>

      <div className={`${m.grid} ${m.g3}`} style={{ gap: 12 }}>
        <label className="field-label">Kind of job
          <select className="input" name="employment_type" defaultValue={job?.employment_type ?? ''}>
            <option value="">Not stated</option>
            {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field-label">Area of work
          <select className="input" name="category" defaultValue={job?.category ?? ''}>
            <option value="">Work it out from the title</option>
            {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field-label">Deadline <span className="hint">(optional)</span><input className="input" type="date" name="deadline" defaultValue={lagosDate(job?.deadline_at)} /></label>
      </div>

      <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <legend className="field-label" style={{ padding: 0 }}>How to apply</legend>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 14.5 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="radio" name="apply_how" value="link" checked={how === 'link'} onChange={() => setHow('link')} />On a website</label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="radio" name="apply_how" value="email" checked={how === 'email'} onChange={() => setHow('email')} />By email (autopilot can apply)</label>
        </div>
        {how === 'link'
          ? <label className="field-label">Apply link<input className="input" name="apply_url" required maxLength={500} defaultValue={job?.apply_url ?? ''} placeholder="https://acme.com/careers/support-lead" /></label>
          : <label className="field-label">Email that takes applications<input className="input" type="email" name="apply_email" required maxLength={254} defaultValue={job?.apply_email ?? ''} placeholder="jobs@acme.com" /></label>}
      </fieldset>

      <div className={`${m.grid} ${m.g4}`} style={{ gap: 12 }}>
        <label className="field-label">Pay from <span className="hint">(optional)</span><input className="input" name="pay_min" inputMode="decimal" defaultValue={minorToText(job?.pay.min_minor)} /></label>
        <label className="field-label">Pay up to<input className="input" name="pay_max" inputMode="decimal" defaultValue={minorToText(job?.pay.max_minor)} /></label>
        <label className="field-label">Currency
          <select className="input" name="pay_currency" defaultValue={job?.pay.currency ?? 'NGN'}>
            {['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR', 'CAD'].map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="field-label">Per
          <select className="input" name="pay_period" defaultValue={job?.pay.period ?? 'month'}>
            {PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>
      <label className="field-label">Skills <span className="hint">(optional, separated by commas; they help matching)</span><input className="input" name="skills" defaultValue={job?.skills.join(', ')} placeholder="Zendesk, live chat, team leading" /></label>

      {r && !r.ok && <p className="err" role="alert">{r.error}</p>}
      {flagged && (
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14.5 }}>
          <input type="checkbox" name="confirm_flags" style={{ marginTop: 3 }} />
          <span>I’ve checked this job with the employer and it’s real. Post it anyway.</span>
        </label>
      )}
      <p className={m.muted}>{job ? 'Changes show straight away.' : 'It goes live straight away in job search, every community’s feed and matching, for 30 days (or to the deadline).'} Only post jobs you’ve checked are real.</p>
      <div><button className="btn btn-green btn-sm" disabled={pending}>{pending ? 'Saving…' : job ? 'Save changes' : 'Post the job'}</button></div>
    </form>
  );
}
