'use client';

import { useActionState, useRef, useState } from 'react';
import { ActionButton } from '@/app/app/_parts/action-button';
import { deleteUpdate, editUpdate, pinUpdate, postUpdate } from '@/app/actions/studio';
import type { Result } from '@/lib/act';
import f from '../feed/feed.module.css';

export function NewUpdate({ id, live }: { id: string; live: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [r, act, pending] = useActionState<Result | null, FormData>(async (p, fd) => {
    const out = await postUpdate(id, p, fd);
    if (out.ok) { form.current?.reset(); setTitle(''); setBody(''); }
    return out;
  }, null);
  if (!live) return <div className={f.card}><p className={f.help}>You can post updates once your community is approved.</p></div>;
  return (
    <form ref={form} action={act} className={f.card} aria-labelledby="new-update">
      <div>
        <h2 className={f.h2} id="new-update">Post an update</h2>
        <p className={f.help}>Members see it in your space and get a notification. Up to 10 a day.</p>
      </div>
      <label className={f.field}>Title
        <input className="input" name="title" required minLength={3} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="CV clinic this Saturday" />
      </label>
      <label className={f.field}>Message
        <textarea className="input" name="body" required rows={6} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What’s happening, and what members should do." />
        <span className={f.help} style={{ alignSelf: 'flex-end' }}>{body.length}/4000</span>
      </label>
      <label className={f.pill} style={{ alignSelf: 'flex-start' }}><input type="checkbox" name="pinned" />Pin to the top of the space</label>
      <div className={f.save}>
        <button className="btn btn-green btn-sm" disabled={pending}>{pending ? 'Posting…' : 'Post to members'}</button>
        {r && (r.ok ? <span className="ok" role="status">Posted. Members have been notified.</span> : <span className="err" role="alert">{r.error}</span>)}
      </div>
    </form>
  );
}

export function UpdateActions({ id, update }: { id: string; update: { id: string; title: string; body: string; pinned: boolean } }) {
  const [editing, setEditing] = useState(false);
  const [r, act, pending] = useActionState<Result | null, FormData>(async (p, fd) => {
    const out = await editUpdate(id, update.id, p, fd);
    if (out.ok) setEditing(false);
    return out;
  }, null);
  return (
    <>
      <div className={f.acts}>
        <button type="button" className="btn btn-line btn-sm" onClick={() => setEditing((e) => !e)} aria-expanded={editing}>{editing ? 'Cancel' : 'Edit'}</button>
        <ActionButton run={() => pinUpdate(id, update.id, !update.pinned)} label={update.pinned ? 'Unpin' : 'Pin'} busy="…" />
        <ActionButton run={() => deleteUpdate(id, update.id)} label="Delete" busy="…" done="Deleted" confirm="Delete this update?" />
      </div>
      {editing && (
        <form action={act} className={f.pinForm} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <input className="input" name="title" defaultValue={update.title} required minLength={3} maxLength={120} aria-label="Title" />
          <textarea className="input" name="body" defaultValue={update.body} required rows={5} maxLength={4000} aria-label="Message" />
          <div className={f.save}>
            <button className="btn btn-green btn-sm" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
            {r && !r.ok && <span className="err" role="alert">{r.error}</span>}
          </div>
        </form>
      )}
    </>
  );
}
