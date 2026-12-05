'use client';

import { useActionState, useState } from 'react';
import { approveFreeAccess, rejectFreeAccess, revokeFreeAccess, revokeFreeAccessGrant } from '@/app/actions/master';
import type { Result } from '@/lib/act';
import m from '../../master.module.css';

type Mode = null | 'approve' | 'reject';

/** Approve or turn down a waiting request (then the request's page says what happened). Turning down needs a reason: the owner gets it. */
export function Decide({ id, covers }: { id: string; covers: string }) {
  const [mode, setMode] = useState<Mode>(null);
  const [ra, approve, approving] = useActionState<Result<{ granted: number }> | null, FormData>(approveFreeAccess.bind(null, id), null);
  const [rr, reject, rejecting] = useActionState<Result | null, FormData>(rejectFreeAccess.bind(null, id), null);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-green btn-sm" onClick={() => setMode(mode === 'approve' ? null : 'approve')} aria-expanded={mode === 'approve'}>Approve</button>
        <button type="button" className="btn btn-line btn-sm" onClick={() => setMode(mode === 'reject' ? null : 'reject')} aria-expanded={mode === 'reject'}>Turn down</button>
      </div>
      {mode === 'approve' && (
        <form action={approve} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <p className={m.muted}>This gives free access straight away to {covers}.</p>
          <label className="field-label">Note to the owner <span className="hint">(optional)</span><input className="input" name="note" maxLength={1000} /></label>
          <div><button className="btn btn-green btn-sm" disabled={approving}>{approving ? 'Approving…' : 'Approve free access'}</button></div>
          {ra && !ra.ok && <p className="err" role="alert">{ra.error}</p>}
        </form>
      )}
      {mode === 'reject' && (
        <form action={reject} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label className="field-label">Why <span className="hint">(sent to the owner)</span><input className="input" name="note" required minLength={3} maxLength={1000} /></label>
          <div><button className="btn btn-line btn-sm" disabled={rejecting}>{rejecting ? 'Sending…' : 'Turn down'}</button></div>
          {rr && !rr.ok && <p className="err" role="alert">{rr.error}</p>}
        </form>
      )}
    </div>
  );
}

/** Ends approved free access for everyone it covers. */
export function RevokeAll({ id, onNow }: { id: string; onNow: number }) {
  const [open, setOpen] = useState(false);
  const [r, act, pending] = useActionState<Result<{ revoked: number }> | null, FormData>(revokeFreeAccess.bind(null, id), null);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div><button type="button" className="btn btn-line btn-sm" onClick={() => setOpen(!open)} aria-expanded={open}>Revoke free access</button></div>
      {open && (
        <form action={act} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <p className={m.muted}>No more new joiners get it, and {onNow === 1 ? 'the 1 person' : `the ${onNow.toLocaleString('en-NG')} people`} on free days now lose them. Anyone who paid keeps what they paid for.</p>
          <label className="field-label">Why <span className="hint">(sent to the owner)</span><input className="input" name="note" required minLength={3} maxLength={1000} /></label>
          <div><button className="btn btn-line btn-sm" disabled={pending}>{pending ? 'Revoking…' : 'Revoke for everyone'}</button></div>
          {r && !r.ok && <p className="err" role="alert">{r.error}</p>}
        </form>
      )}
    </div>
  );
}

/** Ends one person's free days. */
export function RevokeOne({ grantId, name }: { grantId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [r, act, pending] = useActionState<Result | null, FormData>(revokeFreeAccessGrant.bind(null, grantId), null);
  if (r?.ok) return <span className={m.muted} role="status">Revoked</span>;
  if (!open) return <button type="button" className="btn btn-line btn-sm" onClick={() => setOpen(true)}>Revoke</button>;
  return (
    <form action={act} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      <input className="input" name="note" required minLength={3} maxLength={1000} placeholder="Why" aria-label={`Why revoke free access for ${name}`} style={{ minWidth: 160, marginTop: 0 }} />
      <button className="btn btn-line btn-sm" disabled={pending}>{pending ? '…' : 'Revoke'}</button>
      <button type="button" className="btn btn-line btn-sm" onClick={() => setOpen(false)}>Cancel</button>
      {r && !r.ok && <span className="err" role="alert" style={{ flexBasis: '100%', textAlign: 'right' }}>{r.error}</span>}
    </form>
  );
}
