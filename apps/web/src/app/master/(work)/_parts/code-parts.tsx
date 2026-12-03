'use client';

import { useActionState, useState } from 'react';
import { createCodes, setRegistrationCodesRequired } from '@/app/actions/master';
import type { Result } from '@/lib/act';
import m from '../../master.module.css';

export function NewCodes({ communities }: { communities: { id: string; name: string }[] }) {
  const [mode, setMode] = useState<'batch' | 'one'>('batch');
  const [r, act, pending] = useActionState<Result<{ codes: string[] }> | null, FormData>(createCodes, null);
  const [copied, setCopied] = useState(false);
  const made = r?.ok ? r.data?.codes ?? [] : [];
  const copy = async () => {
    try { await navigator.clipboard.writeText(made.join('\n')); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* select by hand */ }
  };
  return (
    <form action={act} className={m.card} style={{ gap: 16 }}>
      <div className={m.cardHead}>
        <div>
          <h2 className={m.cardTitle}>Make codes</h2>
          <p className={m.cardSub}>Hand these to people you want to let in. A code can be for one community or any, and used once or many times.</p>
        </div>
        <div className={m.seg} role="tablist" aria-label="Kind of code">
          <a href="#" role="tab" aria-selected={mode === 'batch'} aria-current={mode === 'batch' ? 'page' : undefined} onClick={(e) => { e.preventDefault(); setMode('batch'); }}>Generate</a>
          <a href="#" role="tab" aria-selected={mode === 'one'} aria-current={mode === 'one' ? 'page' : undefined} onClick={(e) => { e.preventDefault(); setMode('one'); }}>Choose the text</a>
        </div>
      </div>
      <input type="hidden" name="mode" value={mode} />
      <div className={`${m.grid} ${m.g4}`} style={{ gap: 12 }}>
        {mode === 'batch' ? (
          <>
            <label className="field-label">How many<input className="input" type="number" name="count" min={1} max={500} defaultValue={10} required /></label>
            <label className="field-label">Start with <span className="hint">(optional)</span><input className="input" name="prefix" maxLength={12} placeholder="LAGOS" style={{ textTransform: 'uppercase' }} /></label>
          </>
        ) : (
          <label className="field-label" style={{ gridColumn: 'span 2' }}>The code<input className="input" name="code" required minLength={4} maxLength={40} pattern="[A-Za-z0-9-]+" placeholder="TECHWEEK-2026" style={{ textTransform: 'uppercase' }} /></label>
        )}
        <label className="field-label">Uses per code<input className="input" type="number" name="max_uses" min={1} max={100000} defaultValue={1} required /></label>
        <label className="field-label">Works until <span className="hint">(optional)</span><input className="input" type="date" name="expires" /></label>
      </div>
      <div className={`${m.grid} ${m.g2}`} style={{ gap: 12 }}>
        <label className="field-label">For which community
          <select className="input" name="community_id" defaultValue="">
            <option value="">Any community</option>
            {communities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="field-label">Label <span className="hint">(for you; e.g. “Tech week flyers”)</span><input className="input" name="label" maxLength={120} /></label>
      </div>
      {r && !r.ok && <p className="err" role="alert">{r.error}</p>}
      {made.length > 0 && (
        <div className="ok" role="status" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span>{made.length === 1 ? 'Made 1 code.' : `Made ${made.length} codes.`}</span>
          <div className={m.codeList}>{made.slice(0, 60).map((c) => <code key={c} className={m.mono}>{c}</code>)}{made.length > 60 && <span>…and {made.length - 60} more</span>}</div>
          <div><button type="button" className="btn btn-line btn-sm" onClick={copy}>{copied ? 'Copied' : made.length === 1 ? 'Copy code' : 'Copy all'}</button></div>
        </div>
      )}
      <div><button className="btn btn-green btn-sm" disabled={pending}>{pending ? 'Making…' : mode === 'one' ? 'Make code' : 'Make codes'}</button></div>
    </form>
  );
}

export function RegistrationSwitch({ on, canChange }: { on: boolean; canChange: boolean }) {
  const [value, setValue] = useState(on);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const flip = async () => {
    setBusy(true); setErr(null);
    const r = await setRegistrationCodesRequired(!value);
    setBusy(false);
    if (r.ok) setValue(!value); else setErr(r.error);
  };
  return (
    <section className={m.card} aria-labelledby="reg-switch">
      <div className={m.switchRow}>
        <div>
          <h2 className={m.cardTitle} id="reg-switch">Codes needed to join: <span className={`${m.tag} ${value ? m.tagGood : ''}`}>{value ? 'On' : 'Off'}</span></h2>
          <p className={m.lead} style={{ fontSize: 14 }}>
            {value
              ? 'Anyone joining a community must enter a registration code. Selar codes still work on their own, and people who already joined with a code can come back without one.'
              : 'Anyone can join a community with its invite link or code. Turn this on to let people in only with a registration code.'}
          </p>
        </div>
        {canChange ? (
          <button type="button" className={`btn btn-sm ${value ? 'btn-line' : 'btn-green'}`} onClick={flip} disabled={busy} aria-pressed={value}>
            {busy ? 'Saving…' : value ? 'Turn off' : 'Turn on'}
          </button>
        ) : <span className={m.muted}>Only the master can switch this.</span>}
      </div>
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}
