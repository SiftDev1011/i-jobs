import { redirect } from 'next/navigation';
import { currentUser, engine } from '@/lib/engine';
import { AppShell } from './_shell/app-shell';

/** Everything under /app needs a signed-in person. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await currentUser();
  if (!me) redirect('/sign-in?next=/app');
  const api = await engine();
  const [unread, spaces] = await Promise.all([
    api.GET('/me/notifications', { params: { query: { unread: true, limit: 1 } } }).then((r) => r.data?.unread_count ?? 0),
    api.GET('/me/spaces').then((r) => r.data?.items ?? []).catch(() => []),
  ]);
  const name = me.full_name?.trim() || me.email || me.phone || 'You';
  return <AppShell name={name} unread={unread} roles={{ owner: !!me.is_owner, employer: !!me.is_employer, staff: !!me.is_staff }}
    spaces={spaces.map((x) => ({ slug: x.slug, name: x.name, logo: x.brand.logo_url ?? null, accent: x.brand.accent_color ?? null, role: x.role }))}>{children}</AppShell>;
}
