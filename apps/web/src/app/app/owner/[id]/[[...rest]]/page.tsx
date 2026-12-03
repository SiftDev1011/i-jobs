import { redirect } from 'next/navigation';
import { loadCommunity } from '../../_parts/load';

/** The community dashboard moved to the Owner Studio (/studio/<link name>). Old links still land in the right place. */
export default async function OldOwnerPages({ params, searchParams }: { params: Promise<{ id: string; rest?: string[] }>; searchParams: Promise<Record<string, string>> }) {
  const { id, rest = [] } = await params;
  const c = await loadCommunity(id);
  const q = new URLSearchParams(await searchParams);
  redirect(`/studio/${c.slug}${rest.length ? `/${rest.map(encodeURIComponent).join('/')}` : ''}${q.size ? `?${q}` : ''}`);
}
