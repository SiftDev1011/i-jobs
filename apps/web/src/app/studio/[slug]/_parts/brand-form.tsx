'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useRef, useState } from 'react';
import { applyUploadedImage, imageUploadLink, removeImage, saveBrand } from '@/app/actions/studio';
import type { Result } from '@/lib/act';
import { accentAdvice, brandTokens, DEFAULT_ACCENT, initialsOf, validAccent } from '@/lib/brand';
import b from '../brand/brand.module.css';

/** Colours that look good on a job community: i-jobs indigo first, then a spread of hues. */
const PRESETS = ['#4546c6', '#0e7c66', '#0b6bcb', '#c2410c', '#b3261e', '#7c3aed', '#be185d', '#16161d'];

type Brand = { name: string; tagline: string | null; accent_color: string | null; welcome_message: string | null; description: string | null; logo_url: string | null; cover_url: string | null; limits: { logo: number; cover: number } };

/** Tokens for the live preview, named apart from the Studio's own (--space…) so the page doesn't recolour while choosing. */
function previewTokens(hex: string): React.CSSProperties {
  const t = brandTokens(hex);
  return { '--p': t['--space'], '--p-on': t['--space-on'], '--p-text': t['--space-text'], '--p-tint': t['--space-tint'], '--p-tint2': t['--space-tint-2'], '--p-deep': t['--space-deep'] } as React.CSSProperties;
}

export function BrandForm({ id, brand }: { id: string; brand: Brand }) {
  const [color, setColor] = useState(validAccent(brand.accent_color) ?? DEFAULT_ACCENT);
  const [hex, setHex] = useState(color);
  const [tagline, setTagline] = useState(brand.tagline ?? '');
  const [welcome, setWelcome] = useState(brand.welcome_message ?? '');
  const [about, setAbout] = useState(brand.description ?? '');
  const [r, act, pending] = useActionState<Result | null, FormData>(saveBrand.bind(null, id), null);
  const advice = accentAdvice(color);
  const style = previewTokens(color);

  const pick = (c: string) => { setColor(c); setHex(c); };

  return (
    <div className={b.layout} style={style}>
      <form action={act} className={b.form}>
        <section className={b.card} aria-labelledby="pics">
          <div>
            <h2 className={b.h2} id="pics">Pictures</h2>
            <p className={b.help}>A wide cover photo across the top of your space, and a square logo. PNG, JPEG or WebP.</p>
          </div>
          <div className={b.pics}>
            <Picture id={id} kind="cover" url={brand.cover_url} limit={brand.limits.cover} name={brand.name} />
            <Picture id={id} kind="logo" url={brand.logo_url} limit={brand.limits.logo} name={brand.name} />
          </div>
        </section>

        <section className={b.card} aria-labelledby="colour">
          <div>
            <h2 className={b.h2} id="colour">Colour</h2>
            <p className={b.help}>Used for buttons, tabs and highlights in your space and this Studio. Text always stays readable.</p>
          </div>
          <div className={b.swatches} role="group" aria-label="Suggested colours">
            {PRESETS.map((c) => <button key={c} type="button" className={b.swatch} style={{ background: c }} aria-label={c} aria-pressed={color === c} onClick={() => pick(c)} />)}
          </div>
          <div className={b.colorRow}>
            <input type="color" value={color} onChange={(e) => pick(e.target.value.toLowerCase())} aria-label="Choose any colour" />
            <input className="input" type="text" name="accent_color" value={hex} maxLength={7} spellCheck={false} aria-label="Colour code"
              onChange={(e) => { const v = e.target.value.trim().toLowerCase(); setHex(v); const ok = validAccent(v.startsWith('#') ? v : `#${v}`); if (ok) setColor(ok); }}
              onBlur={() => setHex(color)} />
            {color !== DEFAULT_ACCENT && <button type="button" className="btn btn-line btn-sm" onClick={() => pick(DEFAULT_ACCENT)}>Use i-jobs indigo</button>}
          </div>
          {advice && <p className={b.advice}>{advice}</p>}
        </section>

        <section className={b.card} aria-labelledby="words">
          <h2 className={b.h2} id="words">Words</h2>
          <label className={b.field}>Tagline <span className={b.help} style={{ fontWeight: 400 }}>One line under your name, for everyone.</span>
            <input className="input" name="tagline" value={tagline} maxLength={120} onChange={(e) => setTagline(e.target.value)} placeholder="Remote jobs for designers in Lagos" />
            <span className={b.count}>{tagline.length}/120</span>
          </label>
          <label className={b.field}>About <span className={b.help} style={{ fontWeight: 400 }}>Who it’s for and what jobs you share. Shown to visitors and in search.</span>
            <textarea className="input" name="description" rows={4} value={about} maxLength={1000} onChange={(e) => setAbout(e.target.value)} />
            <span className={b.count}>{about.length}/1000</span>
          </label>
          <label className={b.field}>Welcome message <span className={b.help} style={{ fontWeight: 400 }}>Only members see this, at the top of your space.</span>
            <textarea className="input" name="welcome_message" rows={5} value={welcome} maxLength={2000} onChange={(e) => setWelcome(e.target.value)} placeholder="Welcome! Start with the jobs I’ve pinned, and upload your CV so i-jobs can match you." />
            <span className={b.count}>{welcome.length}/2000</span>
          </label>
        </section>

        <div className={b.save}>
          <button className="btn btn-green" disabled={pending}>{pending ? 'Saving…' : 'Save changes'}</button>
          {r && (r.ok ? <span className="ok" role="status">Saved. Your space shows the changes now.</span> : <span className="err" role="alert">{r.error}</span>)}
        </div>
      </form>

      <aside className={b.preview} aria-label="Preview">
        <p className={b.pvLabel}><span>Preview</span><span>What members see</span></p>
        <div className={b.pvHero}>{brand.cover_url && <img src={brand.cover_url} alt="" />}</div>
        <div className={b.pvBody}>
          <span className={b.pvLogo}>{brand.logo_url ? <img src={brand.logo_url} alt="" /> : initialsOf(brand.name)}</span>
          <span className={b.pvName}>{brand.name}</span>
          {tagline && <span className={b.pvTag}>{tagline}</span>}
          <span className={b.pvBtn}>Join {brand.name}</span>
          <span className={b.pvTabs}><span>Home</span><span>Jobs</span><span>Updates</span></span>
          {welcome && <span className={b.pvWelcome}>{welcome}</span>}
          <span className={b.pvLink}>See every job →</span>
        </div>
      </aside>
    </div>
  );
}

/** Uploads straight to storage with a signed link, then the engine checks it and puts it to use. */
function Picture({ id, kind, url, limit, name }: { id: string; kind: 'logo' | 'cover'; url: string | null; limit: number; name: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const label = kind === 'logo' ? 'logo' : 'cover photo';

  async function upload(file: File | undefined) {
    if (!file) return;
    setErr(null);
    if (file.size > limit) { setErr(`The ${label} must be ${limit / 1024 / 1024} MB or smaller.`); return; }
    setBusy('Uploading…');
    const link = await imageUploadLink(id, { kind, type: file.type, size: file.size });
    if (!link.ok) { setBusy(null); setErr(link.error); return; }
    let put: Response;
    try {
      put = await fetch(link.data!.upload_url, { method: 'PUT', body: file, headers: { 'content-type': file.type } });
    } catch {
      setBusy(null); setErr('The upload didn’t finish. Check your connection and try again.'); return;
    }
    if (!put.ok) { setBusy(null); setErr(`Our file storage turned the upload away (error ${put.status}). Try again in a moment.`); return; }
    setBusy('Checking…');
    const done = await applyUploadedImage(id, link.data!.upload_id);
    setBusy(null);
    if (!done.ok) { setErr(done.error); return; }
    if (input.current) input.current.value = '';
    router.refresh();
  }

  async function remove() {
    setBusy('Removing…');
    const r = await removeImage(id, kind);
    setBusy(null);
    if (!r.ok) setErr(r.error); else router.refresh();
  }

  return (
    <div>
      <div className={kind === 'logo' ? b.logoBox : b.cover} aria-label={url ? `Your ${label}` : `No ${label} yet`} role="img">
        {url ? <img src={url} alt="" /> : kind === 'logo' ? initialsOf(name) : null}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => upload(e.target.files?.[0])} />
      <div className={b.picActions}>
        <button type="button" className="btn btn-line btn-sm" disabled={!!busy} onClick={() => input.current?.click()}>{url ? `Change ${label}` : `Add ${label}`}</button>
        {url && !busy && <button type="button" className="btn btn-line btn-sm" onClick={remove}>Remove</button>}
        {busy && <span className={b.busy} role="status">{busy}</span>}
      </div>
      <p className={b.help} style={{ marginTop: 6 }}>{kind === 'logo' ? 'Square, at least 256 × 256. Up to 2 MB.' : 'Wide, about 1600 × 450. Up to 5 MB.'}</p>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
