import 'server-only';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { engine, maybe, must } from '@/lib/engine';

/** The owner's communities, once per request. */
export const ownedCommunities = cache(async () => must(await (await engine()).GET('/owner/communities')));

/** The owner's community by its link name (404 for anyone else's). */
export const loadStudio = cache(async (slug: string) => {
  if (!/^[a-z0-9-]{3,40}$/i.test(slug)) notFound();
  const mine = (await ownedCommunities()).find((c) => c.slug === slug.toLowerCase());
  if (!mine) notFound();
  const c = maybe(await (await engine()).GET('/owner/communities/{communityId}', { params: { path: { communityId: mine.id } } }));
  if (!c) notFound();
  return c;
});

export const loadBrand = cache(async (id: string) => must(await (await engine()).GET('/owner/communities/{communityId}/brand', { params: { path: { communityId: id } } })));
