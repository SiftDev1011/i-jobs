import type { Metadata } from 'next';
import { brandTokens } from '@/lib/brand';
import { loadBrand, loadStudio, ownedCommunities } from './_parts/load';
import { StudioShell } from './_parts/shell';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const c = await loadStudio((await params).slug);
  return { title: { template: `%s · ${c.name} · Owner Studio`, default: `${c.name} · Owner Studio` }, robots: { index: false, follow: false } };
}

/** The Owner Studio for one community, in its own colours. */
export default async function StudioLayout({ params, children }: { params: Promise<{ slug: string }>; children: React.ReactNode }) {
  const { slug } = await params;
  const c = await loadStudio(slug);
  const [brand, all] = await Promise.all([loadBrand(c.id), ownedCommunities()]);
  return (
    <div style={brandTokens(brand.accent_color)}>
      <StudioShell slug={c.slug} name={c.name} logo={brand.logo_url ?? null} others={all.filter((x) => x.slug !== c.slug).map((x) => ({ slug: x.slug, name: x.name }))}>
        {children}
      </StudioShell>
    </div>
  );
}
