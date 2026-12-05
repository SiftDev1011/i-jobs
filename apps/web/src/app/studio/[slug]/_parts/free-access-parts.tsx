'use client';

import { useActionState, useState } from 'react';
import { requestFreeAccess } from '@/app/actions/studio';
import type { Result } from '@/lib/act';
import f from '../feed/feed.module.css';
import { keepTyped } from '@/lib/keep-typed';

const DAY_CHOICES = [7, 14, 30];

/** YYYY-MM-DD for a date `days` from today, in Lagos. */
const ahead = (days: number) => new Date(Date.now() + days * 86400_000).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });

export function RequestFreeAccess({ id, waiting, maxWindowDays }: { id: string; waiting: number; maxWindowDays: number }) {
  const [days, setDays] = useState(14);
  const [custom, setCustom] = useState(false);
  const [includeWaiting, setIncludeWaiting] = useState(true);
  const [joiners, setJoiners] = useState(true);
  const [r, act, pending] = useActionState<Result | null, FormData>(requestFreeAccess.bind(null, id), null);

  return (
    <form onSubmit={keepTyped(act)} className={f.card} aria-labelledby="ask-free">
      <div>
        <h2 className={f.h2} id="ask-free">Ask for free access</h2>
        <p className={f.help}>i-jobs staff look at each request, usually within a day. Nothing changes for your members until it’s approved.</p>
      </div>

      <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <legend className={f.field} style={{ padding: 0, marginBottom: 6 }}>How many free days each</legend>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {DAY_CHOICES.map((d) => (
            <label key={d} className={f.pill}>
              <input type="radio" name="days_choice" checked={!custom && days === d} onChange={() => { setCustom(false); setDays(d); }} />{d} days
            </label>
          ))}
          <label className={f.pill}><input type="radio" name="days_choice" checked={custom} onChange={() => setCustom(true)} />Other</label>
        </div>
        {custom
          ? <input className="input" type="number" name="days" min={1} max={90} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Free days, 1 to 90" style={{ maxWidth: 140 }} />
          : <input type="hidden" name="days" value={days} />}
      </fieldset>

      <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <legend className={f.field} style={{ padding: 0, marginBottom: 6 }}>Who it covers</legend>
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14.5 }}>
          <input type="checkbox" name="include_waiting" checked={includeWaiting} onChange={(e) => setIncludeWaiting(e.target.checked)} style={{ marginTop: 3 }} />
          <span>Members waiting to pay now <span className={f.meta}>({waiting.toLocaleString('en-NG')} today)</span></span>
        </label>
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14.5 }}>
          <input type="checkbox" checked={joiners} onChange={(e) => setJoiners(e.target.checked)} style={{ marginTop: 3 }} />
          <span>People who join from now until a date</span>
        </label>
        {joiners && (
          <label className={f.field} style={{ marginLeft: 26 }}>Until
            <input className="input" type="date" name="new_joiners_until" required min={ahead(1)} max={ahead(maxWindowDays)} defaultValue={ahead(7)} style={{ maxWidth: 200 }} />
          </label>
        )}
      </fieldset>

      <label className={f.field}>At most this many people
        <input className="input" type="number" name="max_people" min={1} max={5000} defaultValue={Math.max(50, Math.min(5000, waiting + 200))} required style={{ maxWidth: 160 }} />
        <span className={f.help} style={{ fontWeight: 400 }}>Free access stops once this many people have it.</span>
      </label>

      <label className={f.field}>Why
        <textarea className="input" name="reason" rows={3} required minLength={3} maxLength={1000} placeholder="Payments aren’t open yet and 200 people from our group join on Monday." />
      </label>

      <p className={f.help}>Free days earn you nothing, and members pay as normal when their free days end.</p>
      <div className={f.save}>
        <button className="btn btn-green btn-sm" disabled={pending || (!includeWaiting && !joiners)}>{pending ? 'Sending…' : 'Send to i-jobs'}</button>
        {r && (r.ok ? <span className="ok" role="status">Sent. You’ll get a notification when i-jobs decides.</span> : <span className="err" role="alert">{r.error}</span>)}
      </div>
    </form>
  );
}
