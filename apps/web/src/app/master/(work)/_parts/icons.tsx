import type { AreaIcon } from './areas';

/** Line icons for the Master Workplace (24px grid, 1.8 stroke). */
const PATHS: Record<AreaIcon | 'menu' | 'close' | 'external' | 'logout' | 'up' | 'down', string> = {
  overview: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  review: 'M9 11l2 2 4-4M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1z',
  community: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c.9-3.2 3.4-5 6.5-5s5.6 1.8 6.5 5M16 4.3a3.5 3.5 0 010 6.4M18 15.4c1.8.7 3 2.3 3.5 4.6',
  jobs: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3-5-3.5-5-1.2C7 7 9.5 7 12 7zM12 7c1.5-3 5-3.5 5-1.2C17 7 14.5 7 12 7z',
  people: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5',
  support: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.5M12 17h.01',
  privacy: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3',
  payments: 'M3 6h18v12H3zM3 10h18M7 15h3',
  payouts: 'M4 10l8-5 8 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18',
  codes: 'M15 7a3 3 0 11-2.8 4H4v3h2v-2h2v2h2v-2h2.2A3 3 0 1115 7z',
  sources: 'M4 6c0-1.1 3.6-2 8-2s8 .9 8 2-3.6 2-8 2-8-.9-8-2zM4 6v6c0 1.1 3.6 2 8 2s8-.9 8-2V6M4 12v6c0 1.1 3.6 2 8 2s8-.9 8-2v-6',
  ai: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z',
  team: 'M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3zM9 12l2 2 4-4',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6L6 18',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5',
  logout: 'M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l-5-5 5-5M5 12h11',
  up: 'M7 14l5-5 5 5',
  down: 'M7 10l5 5 5-5',
};
export type MasterIconName = keyof typeof PATHS;

export function MasterIcon({ name, size = 18 }: { name: MasterIconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
