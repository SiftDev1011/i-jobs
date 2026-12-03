'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { signOut } from '@/app/actions/auth';
import { type Access, AREAS, openAreas } from './areas';
import { MasterIcon } from './icons';
import m from '../../master.module.css';

/** The Master Workplace frame: a dark sidebar of the areas this person can open, and the work area. */
export function MasterShell({ access, name, children }: { access: Access; name: string; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const areas = openAreas(access);
  const groups = [...new Set(AREAS.map((a) => a.group))];
  const active = (href: string) => (href === '/master' ? path === '/master' : path === href || path.startsWith(`${href}/`));
  const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  const nav = (
    <>
      {groups.map((g) => {
        const items = areas.filter((a) => a.group === g);
        if (!items.length) return null;
        return (
          <div key={g ?? 'top'} className={m.navGroup}>
            {g && <p className={m.navLabel}>{g}</p>}
            {items.map((a) => (
              <Link key={a.href} href={a.href} className={`${m.navItem} ${active(a.href) ? m.navOn : ''}`} aria-current={active(a.href) ? 'page' : undefined}>
                <MasterIcon name={a.icon} />
                <span>{a.label}</span>
              </Link>
            ))}
          </div>
        );
      })}
    </>
  );

  return (
    <div className={m.shell}>
      <aside className={`${m.side} ${open ? m.sideOpen : ''}`}>
        <div className={m.brand}>
          <Link href={areas[0]?.href ?? '/master'} className={m.brandLogo} aria-label="Master Workplace home">
            <img src="/logo-header.png" alt="i-jobs" width={282} height={96} />
          </Link>
          <div>
            <p className={m.brandTitle}>Master Workplace</p>
            <p className={m.brandSub}>{access.isMaster ? 'Master' : 'Staff'}</p>
          </div>
          <button type="button" className={m.closeBtn} onClick={() => setOpen(false)} aria-label="Close menu"><MasterIcon name="close" /></button>
        </div>
        <nav className={m.nav} aria-label="Master Workplace">{nav}</nav>
        <div className={m.sideFoot}>
          <a className={m.openIjobs} href="/app">
            <MasterIcon name="external" size={16} />
            <span>Open i-jobs</span>
          </a>
          <div className={m.me}>
            <span className={m.avatar} aria-hidden="true">{initials || 'IJ'}</span>
            <span className={m.meText}><b>{name}</b><span>{access.isMaster ? 'The i-jobs master' : `${access.permissions.length} permission${access.permissions.length === 1 ? '' : 's'}`}</span></span>
            <form action={signOut}><button className={m.iconBtn} aria-label="Sign out" title="Sign out"><MasterIcon name="logout" size={17} /></button></form>
          </div>
        </div>
      </aside>
      {open && <button type="button" className={m.scrim} aria-label="Close menu" onClick={() => setOpen(false)} />}
      <div className={m.main}>
        <header className={m.topbar}>
          <button type="button" className={m.menuBtn} onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open}><MasterIcon name="menu" /></button>
          <span className={m.topTitle}>Master Workplace</span>
          <a className={m.topOpen} href="/app"><MasterIcon name="external" size={16} /><span>i-jobs</span></a>
        </header>
        <main className={m.work} id="main">{children}</main>
      </div>
    </div>
  );
}
