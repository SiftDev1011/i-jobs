'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { brandTokens, initialsOf } from '@/lib/brand';
import s from '../space.module.css';

type MySpace = { slug: string; name: string; role: string; brand: { accent_color?: string | null; logo_url?: string | null } };

export function SpaceTabs({ slug, members }: { slug: string; members: boolean }) {
  const path = usePathname();
  const root = `/community/${slug}`;
  const tabs = [[root, 'Home'], [`${root}/jobs`, 'Jobs'], ...(members ? [[`${root}/updates`, 'Updates']] : [])];
  return (
    <nav className={s.tabs} aria-label="Community">
      {tabs.map(([href, label]) => {
        const on = href === root ? path === root : path.startsWith(href);
        return <Link key={href} href={href} aria-current={on ? 'page' : undefined}>{label}</Link>;
      })}
    </nav>
  );
}

/** Moves between the communities someone is in (and the ones they run). */
export function SpaceSwitcher({ current, spaces }: { current: { slug: string; name: string; logo?: string | null }; spaces: MySpace[] }) {
  const path = usePathname();
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (ref.current) ref.current.open = false; }, [path]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && ref.current) ref.current.open = false; };
    document.addEventListener('click', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', esc); };
  }, []);
  const tile = (name: string, logo: string | null | undefined, color: string | null | undefined, size = 26) => (
    <span className={s.mark} style={{ ...brandTokens(color), width: size, height: size, fontSize: Math.round(size * 0.4), borderRadius: 7 }} aria-hidden="true">
      {logo ? <img src={logo} alt="" width={size} height={size} /> : initialsOf(name)}
    </span>
  );
  const here = spaces.find((x) => x.slug === current.slug);
  return (
    <details className={s.switch} ref={ref}>
      <summary aria-label={`Switch community (now: ${current.name})`}>
        {tile(current.name, current.logo, here?.brand.accent_color ?? null)}
        <span>{current.name}</span>
      </summary>
      <div className={s.menu} role="menu">
        {spaces.length > 0 && <p className={s.menuLabel}>Your communities</p>}
        {spaces.map((x) => (
          <Link key={x.slug} role="menuitem" className={s.menuItem} href={`/community/${x.slug}`} aria-current={x.slug === current.slug ? 'page' : undefined}>
            {tile(x.name, x.brand.logo_url, x.brand.accent_color, 30)}
            <span><b style={{ fontWeight: 600 }}>{x.name}</b><small>{x.role === 'owner' ? 'You run this' : x.role === 'pending' ? 'Finish joining' : 'Member'}</small></span>
          </Link>
        ))}
        {spaces.length > 0 && <div className={s.menuSep} />}
        <Link role="menuitem" className={s.menuItem} href="/app">Your i-jobs: matches, applications, CV</Link>
        <Link role="menuitem" className={s.menuItem} href="/communities">Find another community</Link>
      </div>
    </details>
  );
}
