import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/icons';
import { brandTokens } from '@/lib/brand';
import { inside, loadSpace, mySpaces, signedIn } from './_parts/load';
import { Mark } from './_parts/mark';
import { SpaceSwitcher, SpaceTabs } from './_parts/nav';
import s from './space.module.css';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const space = await loadSpace((await params).slug);
  return {
    title: { template: `%s · ${space.name}`, default: space.name },
    description: space.tagline ?? space.description ?? `${space.name} on i-jobs: a verified job community.`,
    openGraph: { title: space.name, description: space.tagline ?? undefined, images: space.brand.cover_url ? [space.brand.cover_url] : space.brand.logo_url ? [space.brand.logo_url] : undefined },
    // Waiting, suspended and removed communities stay out of search engines.
    robots: space.status === 'active' ? undefined : { index: false, follow: false },
  };
}

/** A community's space: its colours, cover and logo, and tabs for its home, jobs and updates. */
export default async function SpaceLayout({ params, children }: { params: Promise<{ slug: string }>; children: React.ReactNode }) {
  const { slug } = await params;
  const space = await loadSpace(slug);
  const [spaces, signed] = await Promise.all([mySpaces(), signedIn()]);
  const role = space.viewer.role;
  const members = inside(space);

  return (
    <div className={s.page} style={brandTokens(space.brand.accent_color)}>
      <header className={s.bar}>
        <div className={`${s.wrap} ${s.barIn}`}>
          <Link href={signed ? '/app' : '/'} className={s.ij} aria-label="i-jobs home"><img src="/logo-header.png" alt="i-jobs" width={282} height={96} /><span>community</span></Link>
          <span className={s.barSpacer} />
          {signed ? (
            <>
              <SpaceSwitcher current={{ slug: space.slug, name: space.name, logo: space.brand.logo_url }} spaces={spaces.map((x) => ({ slug: x.slug, name: x.name, role: x.role, brand: x.brand }))} />
              <Link className={s.barLink} href="/app">Your i-jobs</Link>
            </>
          ) : (
            <>
              <Link className={s.barLink} href={`/sign-in?next=/community/${space.slug}`}>Sign in</Link>
              {space.status === 'active' && <Link className={s.btnSpace} style={{ padding: '8px 14px', fontSize: 14 }} href={space.join_path}>Join</Link>}
            </>
          )}
        </div>
      </header>

      <div className={s.hero}>
        {space.brand.cover_url ? <img src={space.brand.cover_url} alt="" /> : <span className={s.pattern} />}
      </div>

      <div className={s.wrap}>
        <div className={s.id}>
          <Mark name={space.name} url={space.brand.logo_url} size={104} className={s.logo} />
          <div className={s.idText}>
            <h1 className={s.name}>
              {space.name}
              {space.verified && <span className={s.verified}><Icon name="shield" />Verified</span>}
            </h1>
            {space.tagline && <p className={s.tagline}>{space.tagline}</p>}
            <p className={s.meta}>
              {space.member_count != null && <span><Icon name="users" />{space.member_count.toLocaleString('en-NG')} members</span>}
              {space.owner_first_name && <span>Run by {space.owner_first_name}</span>}
              <span>On i-jobs</span>
            </p>
          </div>
          <div className={s.idCta}>
            {role === 'owner' && <Link className={s.btnSpace} href={`/studio/${space.slug}`}>Open Owner Studio</Link>}
            {role === 'member' && <span className={s.chip}><Icon name="check" />You’re a member</span>}
            {role === 'pending' && space.viewer.membership && <Link className={s.btnSpace} href={`/app/membership/${space.viewer.membership.id}`}>Finish joining</Link>}
            {role === 'visitor' && space.status === 'active' && <Link className={s.btnSpace} href={space.join_path}>Join {space.name}</Link>}
          </div>
        </div>
        {space.status === 'suspended' && <p className={s.notice} style={{ marginTop: 18 }}>This community isn’t taking new members right now.</p>}
        {space.status === 'pending_review' && <p className={s.notice} style={{ marginTop: 18 }}>Only you can see this space until our team approves {space.name}.</p>}
        <SpaceTabs slug={space.slug} members={members} />
      </div>

      <main className={`${s.wrap} ${s.main}`} id="main">{children}</main>

      <footer className={s.foot}>
        <div className={`${s.wrap} ${s.footIn}`}>
          <span>{space.name} is a community on i-jobs. Never pay anyone to apply for a job.</span>
          <span style={{ display: 'flex', gap: 16 }}><Link href="/communities">Communities</Link><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/help">Help</Link></span>
        </div>
      </footer>
    </div>
  );
}
