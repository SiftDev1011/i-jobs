import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { engine, maybe, type Schemas } from '@/lib/engine';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/session';

export type Space = Schemas['Space'];
export type SpaceJob = Schemas['SpaceJob'];

export const signedIn = cache(async () => {
  const jar = await cookies();
  return !!(jar.get(ACCESS_COOKIE) || jar.get(REFRESH_COOKIE));
});

/** The space, as the signed-in person (or a visitor) sees it. 404 when it doesn't exist or isn't open to them. */
export const loadSpace = cache(async (slug: string): Promise<Space> => {
  if (!/^[a-z0-9-]{3,40}$/i.test(slug)) notFound();
  const api = await engine({ anonymous: !(await signedIn()) });
  const s = maybe(await api.GET('/spaces/{slug}', { params: { path: { slug: slug.toLowerCase() } } }));
  if (!s) notFound();
  return s;
});

export const mySpaces = cache(async (): Promise<Schemas['MySpace'][]> => {
  if (!(await signedIn())) return [];
  const r = await (await engine()).GET('/me/spaces');
  return r.data?.items ?? [];
});

export const inside = (s: Space) => s.viewer.role === 'member' || s.viewer.role === 'owner';
