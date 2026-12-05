'use client';

import { useActionState, useState } from 'react';
import { ActionButton } from '@/app/app/_parts/action-button';
import { renewStaffJob, takeDownStaffJob } from '@/app/actions/master';
import type { Result } from '@/lib/act';
import m from '../../master.module.css';

/** Renew (another 30 days) and take down, for a job i-jobs posted. */
export function StaffJobActions({ id, live, removed }: { id: string; live: boolean; removed: boolean }) {
  const [open, setOpen] = useState(false);
  const [r, act, pending] = useActionState<Result | null, FormData>(takeDownStaffJob.bind(null, id), null);
  if (removed) return <p className={m.muted}>Taken down. Post it again if it comes back.</p>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <ActionButton run={renewStaffJob.bind(null, id)} label={live ? 'Renew for 30 days' : 'Bring it back for 30 days'} busy="…" done="Renewed" />
        <button type="button" className="btn btn-line btn-sm" onClick={() => setOpen(!open)} aria-expanded={open}>Take down</button>
      </div>
      {open && (
        <form action={act} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="field-label">Why
            <select className="input" name="reason" defaultValue="closed">
              <option value="closed">Filled or closed</option>
              <option value="duplicate">Posted twice</option>
              <option value="scam">Turned out to be a scam</option>
              <option value="other">Something else</option>
            </select>
          </label>
          <button className="btn btn-line btn-sm" disabled={pending}>{pending ? 'Taking down…' : 'Take it down'}</button>
          {r && !r.ok && <p className="err" role="alert" style={{ flexBasis: '100%' }}>{r.error}</p>}
        </form>
      )}
    </div>
  );
}
