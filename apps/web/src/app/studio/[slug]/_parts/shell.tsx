'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { signOut } from '@/app/actions/auth';
import { initialsOf } from '@/lib/brand';
import s from '../../studio.module.css';

const P: Record<string, string> = {
  overview: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  brand: 'M12 3a9 9 0 100 18c1.1 0 1.6-.9 1.2-1.8-.6-1.3.2-2.7 1.6-2.7H17a4 4 0 004-4c0-5-4-9.5-9-9.5zM7.5 11.5h.01M10 7.5h.01M15 7.5h.01',
  feed: 'M4 6h16M4 12h10M4 18h6M17 15l3 3-3 3',
  updates: 'M4 10v4a1 1 0 001 1h2l5 4V5L7 9H5a1 1 0 00-1 1zM16 9a4 4 0 010 6',
  members: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c.9-3.2 3.4-5 6.5-5s5.6 1.8 6.5 5M16 4.3a3.5 3.5 0 010 6.4M18 15.4c1.8.7 3 2.3 3.5 4.6',
  invites: 'M4 6h16v12H4zM4 7l8 6 8-6',
  jobs: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  earnings: 'M12 3v18M16.5 7.5c0-1.7-2-3-4.5-3s-4.5 1.3-4.5 3 2 2.6 4.5 3 4.5 1.3 4.5 3-2 3-4.5 3-4.5-1.3-4.5-3',
  codes: 'M15 7a3 3 0 11-2.8 4H4v3h2v-2h2v2h2v-2h2.2A3 3 0 1115 7z',
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3-5-3.5-5-1.2C7 7 9.5 7 12 7zM12 7c1.5-3 5-3.5 5-1.2C17 7 14.5 7 12 7z',
  settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  menu: 'M4 7h16M4 12h16M4 17h16',
  out: 'M14 5l7 7-7 7M21 12H9M5 4v16',
};
const Ico = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

const GROUPS: { label: string | null; items: { path: string; label: string; icon: string; fresh?: boolean }[] }[] = [
  { label: null, items: [{ path: '', label: 'Overview', icon: 'overview' }] },
  { label: 'Your space', items: [{ path: '/brand', label: 'Look and feel', icon: 'brand', fresh: true }, { path: '/feed', label: 'Job feed', icon: 'feed', fresh: true }, { path: '/updates', label: 'Updates', icon: 'updates', fresh: true }, { path: '/jobs', label: 'Post a job', icon: 'jobs' }] },
  { label: 'People', items: [{ path: '/members', label: 'Members', icon: 'members' }, { path: '/invites', label: 'Invites', icon: 'invites' }, { path: '/free-access', label: 'Free access', icon: 'gift', fresh: true }] },
  { label: 'Money', items: [{ path: '/earnings', label: 'Earnings', icon: 'earnings' }, { path: '/codes', label: 'Selar codes', icon: 'codes' }] },
  { label: null, items: [{ path: '/settings', label: 'Price and settings', icon: 'settings' }] },
];

export function StudioShell({ slug, name, logo, others, children }: { slug: string; name: string; logo: string | null; others: { slug: string; name: string }[]; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const root = `/studio/${slug}`;
  const on = (p: string) => (p === '' ? path === root : path === root + p || path.startsWith(`${root + p}/`));
  const mark = <span className={s.mark} aria-hidden="true">{logo ? <img src={logo} alt="" width={40} height={40} /> : initialsOf(name)}</span>;

  return (
    <div className={s.shell}>
      <aside className={`${s.side} ${open ? s.sideOpen : ''}`}>
        <Link href={root} className={s.brand}>
          {mark}
          <span className={s.brandText}><b>{name}</b><span>Owner Studio</span></span>
        </Link>
        {others.length > 0 && (
          <details className={s.switch}>
            <summary>Switch community</summary>
            <ul>{others.map((o) => <li key={o.slug}><Link href={`/studio/${o.slug}`}>{o.name}</Link></li>)}</ul>
          </details>
        )}
        <nav className={s.nav} aria-label="Owner Studio">
          {GROUPS.map((g, i) => (
            <div key={i} className={s.group}>
              {g.label && <p className={s.label}>{g.label}</p>}
              {g.items.map((it) => (
                <Link key={it.path} href={root + it.path} className={`${s.item} ${on(it.path) ? s.on : ''}`} aria-current={on(it.path) ? 'page' : undefined}>
                  <Ico d={P[it.icon]} />
                  <span>{it.label}</span>
                  {it.fresh && !on(it.path) && <span className={s.new}>New</span>}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className={s.foot}>
          <a className={s.view} href={`/community/${slug}`}>View your space</a>
          <div className={s.small}>
            <Link href="/app">Your i-jobs</Link>
            <form action={signOut}><button>Log out</button></form>
          </div>
        </div>
      </aside>
      {open && <button type="button" className={s.scrim} aria-label="Close menu" onClick={() => setOpen(false)} />}
      <div className={s.main}>
        <header className={s.top}>
          <button type="button" className={s.menuBtn} onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open}><Ico d={P.menu} size={22} /></button>
          <span className={s.topName}>{name}</span>
          <a className={s.topView} href={`/community/${slug}`}>View space</a>
        </header>
        <main className={s.work} id="main">{children}</main>
      </div>
    </div>
  );
}
