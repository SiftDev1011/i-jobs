/** Master Workplace areas and the permissions that open them. The engine enforces the same rules; this only builds the menu. */
export type Permission = 'communities' | 'moderation' | 'payouts' | 'support' | 'privacy' | 'sources' | 'codes' | 'analytics';
export type Access = { isMaster: boolean; permissions: Permission[] };

export type AreaIcon = 'overview' | 'review' | 'community' | 'gift' | 'jobs' | 'people' | 'support' | 'privacy' | 'payments' | 'payouts' | 'codes' | 'sources' | 'ai' | 'team' | 'activity' | 'settings';

export const AREAS = [
  { href: '/master', label: 'Overview', icon: 'overview', group: null, any: ['analytics'] },
  { href: '/master/review', label: 'Review queue', icon: 'review', group: 'Operate', any: ['moderation', 'communities'] },
  { href: '/master/jobs', label: 'Post a job', icon: 'jobs', group: 'Operate', any: ['moderation'] },
  { href: '/master/communities', label: 'Communities', icon: 'community', group: 'Operate', any: ['communities', 'moderation', 'payouts', 'codes'] },
  { href: '/master/free-access', label: 'Free access', icon: 'gift', group: 'Operate', any: ['communities'] },
  { href: '/master/people', label: 'People', icon: 'people', group: 'Operate', any: ['support', 'privacy'] },
  { href: '/master/support', label: 'Support', icon: 'support', group: 'Operate', any: ['support'] },
  { href: '/master/data-requests', label: 'Data requests', icon: 'privacy', group: 'Operate', any: ['privacy'] },
  { href: '/master/payments', label: 'Payments', icon: 'payments', group: 'Money', any: ['payouts'] },
  { href: '/master/payouts', label: 'Payouts', icon: 'payouts', group: 'Money', any: ['payouts'] },
  { href: '/master/codes', label: 'Registration codes', icon: 'codes', group: 'Growth', any: ['codes'] },
  { href: '/master/sources', label: 'Job sources', icon: 'sources', group: 'Engine', any: ['sources'] },
  { href: '/master/ai-budget', label: 'AI budget', icon: 'ai', group: 'Engine', any: ['sources'] },
  { href: '/master/team', label: 'Team', icon: 'team', group: 'Master', any: [] },
  { href: '/master/activity', label: 'Activity log', icon: 'activity', group: 'Master', any: [] },
  { href: '/master/settings', label: 'Settings', icon: 'settings', group: 'Master', any: [] },
] as const satisfies readonly { href: string; label: string; icon: AreaIcon; group: string | null; any: readonly Permission[] }[];

export type AreaHref = (typeof AREAS)[number]['href'];

/** The master can do everything; areas with no permission listed are the master's alone. */
export const has = (a: Access, ...any: Permission[]) => a.isMaster || any.some((p) => a.permissions.includes(p));
export const canOpen = (a: Access, href: AreaHref) => {
  const area = AREAS.find((x) => x.href === href)!;
  return a.isMaster || (area.any.length > 0 && has(a, ...area.any));
};
export const openAreas = (a: Access) => AREAS.filter((x) => canOpen(a, x.href));

/** Words for each permission (the engine sends the same list from /master/me). */
export const PERMISSIONS: { key: Permission; label: string; hint: string }[] = [
  { key: 'analytics', label: 'Analytics', hint: 'The overview: growth, money and activity charts' },
  { key: 'moderation', label: 'Review queue', hint: 'Jobs, reports and appeals' },
  { key: 'communities', label: 'Communities', hint: 'Approve, suspend and ban communities' },
  { key: 'support', label: 'Support', hint: 'Help tickets and looking people up' },
  { key: 'privacy', label: 'Privacy', hint: 'Data exports and deletions' },
  { key: 'payouts', label: 'Money', hint: 'Payments and owner payouts' },
  { key: 'codes', label: 'Registration codes', hint: 'Make and switch off codes' },
  { key: 'sources', label: 'Job sources', hint: 'Sources and the AI budget' },
];
