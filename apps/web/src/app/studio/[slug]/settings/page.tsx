import { engine, features, must } from '@/lib/engine';
import u from '@/app/app/_ui/ui.module.css';
import { Head } from '@/app/studio/[slug]/_parts/head';
import { loadStudio } from '@/app/studio/[slug]/_parts/load';
import { SettingsForm } from '@/app/studio/[slug]/_parts/settings-form';

export const metadata = { title: 'Price and settings' };

export default async function Settings({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const c = await loadStudio(slug);
  const id = c.id;
  const [rules, f] = await Promise.all([(await engine()).GET('/owner/pricing-rules').then(must), features()]);
  return (
    <>
      <Head eyebrow="Settings" title={'Price and settings'} lead="What members pay, the free week, and who gets in." />
    <section className={u.section}>
      <div className={u.card}>
        <SettingsForm id={id} c={{
          description: c.description, priceNaira: (c.price?.amount_minor ?? 0) / 100, minNaira: rules.minimum_price.amount_minor / 100,
          period: c.billing_period ?? 'monthly', trial: !!c.trial_enabled, approval: !!c.approval_required, freeWeeks: f.free_weeks, share: c.platform_share_percent ?? rules.platform_share_percent,
        }} />
      </div>
      <p className={u.help}>To change your community’s name or link, contact support.</p>
    </section>
    </>
  );
}
