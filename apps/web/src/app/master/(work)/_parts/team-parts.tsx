'use client';

import { useActionState } from 'react';
import { inviteStaff, setStaffPermissions } from '@/app/actions/master';
import type { Result } from '@/lib/act';
import m from '../../master.module.css';
import { type Permission, PERMISSIONS } from './areas';

export function PermissionChecks({ value = [] }: { value?: string[] }) {
  return (
    <fieldset style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <legend className="field-label" style={{ marginBottom: 8 }}>What they can open</legend>
      <div className={m.permGrid}>
        {PERMISSIONS.map((p) => (
          <label key={p.key} className={m.perm}>
            <input type="checkbox" name="permission" value={p.key} defaultChecked={value.includes(p.key)} />
            <span><b>{p.label}</b><span>{p.hint}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function InviteForm() {
  const [r, act, pending] = useActionState<Result<{ email: string }> | null, FormData>(inviteStaff, null);
  return (
    <form action={act} className={m.card} style={{ gap: 16 }} key={r?.ok ? r.data?.email : 'form'}>
      <div>
        <h2 className={m.cardTitle}>Invite someone</h2>
        <p className={m.cardSub}>They get an email with a link that works for 7 days. They sign in with that address and accept.</p>
      </div>
      <label className="field-label" style={{ maxWidth: 420 }}>Their email
        <input className="input" type="email" name="email" required autoComplete="off" placeholder="name@example.com" />
      </label>
      <PermissionChecks value={['support']} />
      {r && (r.ok ? <p className="ok" role="status">Invitation sent to {r.data?.email}.</p> : <p className="err" role="alert">{r.error}</p>)}
      <div><button className="btn btn-green btn-sm" disabled={pending}>{pending ? 'Sending…' : 'Send invitation'}</button></div>
    </form>
  );
}

export function PermissionsForm({ userId, value }: { userId: string; value: Permission[] }) {
  const [r, act, pending] = useActionState<Result | null, FormData>(setStaffPermissions.bind(null, userId), null);
  return (
    <form action={act} style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 10 }}>
      <PermissionChecks value={value} />
      {r && (r.ok ? <p className="ok" role="status">Saved. It applies from their next click.</p> : <p className="err" role="alert">{r.error}</p>)}
      <div><button className="btn btn-green btn-sm" disabled={pending}>{pending ? 'Saving…' : 'Save permissions'}</button></div>
    </form>
  );
}
