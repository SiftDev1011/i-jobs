import 'server-only';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { currentUser } from '@/lib/engine';
import { type Access, type AreaHref, canOpen, openAreas, type Permission } from './areas';

export { has } from './areas';

/** The signed-in staff member's access, or a 404 for everyone else (the Master Workplace doesn't advertise itself). */
export const masterAccess = cache(async (): Promise<Access & { name: string; email: string | null }> => {
  const me = await currentUser();
  if (!me?.staff) notFound();
  return {
    isMaster: me.staff.is_master,
    permissions: me.staff.permissions as Permission[],
    name: me.full_name?.trim() || me.email || 'Staff',
    email: me.email ?? null,
  };
});

/** Sends someone without access to this area to the first area they can open. */
export async function needs(href: AreaHref) {
  const a = await masterAccess();
  if (!canOpen(a, href)) redirect(openAreas(a)[0]?.href ?? '/master/waiting');
  return a;
}
