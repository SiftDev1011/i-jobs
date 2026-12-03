'use client';

import { useState, useTransition } from 'react';
import { acceptInvite } from '@/app/actions/master';

export function AcceptInvite({ token }: { token: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <button className="btn btn-green btn-block" disabled={pending} onClick={() => start(async () => { const r = await acceptInvite(token); if (r && !r.ok) setErr(r.error); })}>
        {pending ? 'Joining…' : 'Accept and open the Master Workplace'}
      </button>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
