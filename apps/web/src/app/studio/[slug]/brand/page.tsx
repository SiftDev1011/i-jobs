import { BrandForm } from '../_parts/brand-form';
import { Head } from '../_parts/head';
import { loadBrand, loadStudio } from '../_parts/load';

export const metadata = { title: 'Look and feel' };

export default async function Brand({ params }: { params: Promise<{ slug: string }> }) {
  const c = await loadStudio((await params).slug);
  const brand = await loadBrand(c.id);
  return (
    <>
      <Head eyebrow="Your space" title="Look and feel" lead={<>How <a href={`/community/${c.slug}`} style={{ textDecoration: 'underline' }}>your space</a> looks: pictures, colour and the words people read first.</>} />
      <BrandForm id={c.id} brand={{
        name: c.name, tagline: brand.tagline ?? null, accent_color: brand.accent_color ?? null, welcome_message: brand.welcome_message ?? null,
        description: c.description ?? null, logo_url: brand.logo_url ?? null, cover_url: brand.cover_url ?? null,
        limits: { logo: brand.image_limits.logo_bytes ?? 2 * 1024 * 1024, cover: brand.image_limits.cover_bytes ?? 5 * 1024 * 1024 },
      }} />
    </>
  );
}
