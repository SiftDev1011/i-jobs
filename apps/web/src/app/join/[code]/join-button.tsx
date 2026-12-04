'use client';

import { useActionState } from 'react';
import { joinCommunity, type JoinState } from '@/app/actions/membership';

export function JoinButton({ code, via, label, needsCode }: { code: string; via: 'invite_link' | 'invite_code'; label: string; needsCode?: boolean }) {
  const [state, act, pending] = useActionState<JoinState, FormData>(joinCommunity, null);
  return (
    <form action={act}>
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="via" value={via} />
      {needsCode && (
        <label className="field-label" style={{ marginBottom: 12 }}>Registration code
          <input className="input" name="registration_code" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} placeholder="e.g. LAGOS-7K4P9Q" aria-describedby="reg-code-hint" style={{ textTransform: 'uppercase' }} />
          <span className="hint" id="reg-code-hint">Joining needs a code right now. You got it from i-jobs or the community. If you joined this community with a code before, leave it empty.</span>
        </label>
      )}
      <button className="btn btn-green btn-block" disabled={pending}>{pending ? 'Joining…' : label}</button>
      {state?.error && <p className="err" role="alert">{state.error}</p>}
    </form>
  );
}
