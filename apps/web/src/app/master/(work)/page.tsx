import Link from 'next/link';
import { redirect } from 'next/navigation';
import { engine, must, type Schemas } from '@/lib/engine';
import m from '../master.module.css';
import { has, masterAccess } from './_parts/access';
import { openAreas } from './_parts/areas';
import { BarChart, LineChart } from './_parts/charts';
import { fmt, type Format, longDate, SERIES, type Series } from './_parts/fmt';
import { Head } from './_parts/head';
import { MasterIcon } from './_parts/icons';

export const metadata = { title: 'Overview' };

const RANGES = [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '12 months']] as const;
type Range = (typeof RANGES)[number][0];

const WORDS: Record<string, string> = {
  active: 'Paying', trialing: 'On trial', pending_payment: 'Waiting to pay', pending_approval: 'Waiting for approval', past_due: 'Payment late', cancelled: 'Cancelled', expired: 'Expired',
  invite_link: 'Invite link', invite_code: 'Invite code', bulk_invite: 'Owner invited them', job_finds_page: 'Job finds page', search: 'Found in search', access_code: 'Selar code', switched: 'Switched community',
  sent: 'Sent', replied: 'Replied', interview: 'Interview', offer: 'Offer', hired: 'Hired', rejected: 'Rejected', no_response: 'No response', failed: 'Failed', scheduled: 'Scheduled', sending: 'Sending',
  membership: 'Memberships', code_batch: 'Selar code batches',
};
const word = (k: string) => WORDS[k] ?? k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export default async function Overview({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const a = await masterAccess();
  if (!has(a, 'analytics')) redirect(openAreas(a)[0]?.href ?? '/master/waiting');
  const sp = await searchParams;
  const range: Range = RANGES.some(([k]) => k === sp.range) ? (sp.range as Range) : '30';
  const o = must(await (await engine()).GET('/master/overview', { params: { query: { range } } })) as Schemas['MasterOverview'];
  const s = o.series as Required<NonNullable<Schemas['MasterOverview']['series']>>;
  const k = o.kpis as Required<NonNullable<Schemas['MasterOverview']['kpis']>>;
  const now = o.now as Record<string, number>;
  const b = o.breakdowns as Required<NonNullable<Schemas['MasterOverview']['breakdowns']>>;
  const unit = o.unit;
  const span = RANGES.find(([r]) => r === range)![1];
  const owners = s.revenue_kobo.map((v, i) => Math.max(0, v - (s.platform_revenue_kobo[i] ?? 0)));
  const first = a.name.split(/\s+/)[0];

  return (
    <>
      <Head eyebrow="Overview" title={a.isMaster ? `Welcome back, ${first}` : 'How i-jobs is doing'} lead={`The last ${span} in Lagos time, each figure compared with the ${span} before.`}>
        <nav className={m.seg} aria-label="Time range">
          {RANGES.map(([r, label]) => <Link key={r} href={r === '30' ? '/master' : `/master?range=${r}`} aria-current={r === range ? 'page' : undefined}>{label}</Link>)}
        </nav>
      </Head>

      <section className={`${m.grid} ${m.g4}`} aria-label="Headline figures">
        <Kpi label="i-jobs revenue" sub="Our 30% share" v={k.platform_revenue_kobo} format="naira" span={span} />
        <Kpi label="Paid in" sub="Memberships and Selar codes" v={k.revenue_kobo} format="naira" span={span} />
        <Kpi label="New people" v={k.new_users} format="count" span={span} />
        <Kpi label="New memberships" v={k.new_memberships} format="count" span={span} />
      </section>

      <section className={m.now} aria-label="Right now">
        <Now label="People" v={now.users} />
        <Now label="Paying members" v={now.paying_members} />
        <Now label="On a free week" v={now.on_trial} />
        <Now label="Live communities" v={now.communities} href={has(a, 'communities', 'moderation', 'payouts', 'codes') ? '/master/communities?status=active' : undefined} />
        <Now label="Waiting for approval" v={now.communities_waiting} href={has(a, 'communities', 'moderation') ? '/master/review?subject=community' : undefined} alert={now.communities_waiting > 0} />
        <Now label="Review queue" v={now.review_queue} href={has(a, 'communities', 'moderation') ? '/master/review' : undefined} alert={now.review_queue > 0} />
        <Now label="Open help tickets" v={now.open_tickets} href={has(a, 'support') ? '/master/support' : undefined} alert={now.open_tickets > 0} />
        <Now label="Payouts due" v={now.payouts_due_kobo} format="naira" href={has(a, 'payouts') ? '/master/payouts' : undefined} />
        <Now label="Live jobs" v={now.live_jobs} href={has(a, 'sources') ? '/master/sources' : undefined} />
        <Now label="Active codes" v={now.active_codes} href={has(a, 'codes') ? '/master/codes' : undefined} />
      </section>

      <section className={`${m.grid} ${m.g2}`}>
        <ChartCard
          wide title="Money in" sub={`Paid in per ${unit}, split into i-jobs’ share and what owners earn`}
          labels={s.labels} unit={unit} format="naira" kind="bar"
          series={[{ name: 'i-jobs share', data: s.platform_revenue_kobo }, { name: 'Owners’ share', data: owners }]}
          total={k.revenue_kobo.value}
        />
        <ChartCard
          title="Growth" sub={`New people and new memberships per ${unit}`}
          labels={s.labels} unit={unit} format="count" kind="line"
          series={[{ name: 'People', data: s.signups }, { name: 'Memberships', data: s.memberships }]}
        />
        <ChartCard
          title="Applications sent" sub={`For members, per ${unit}`}
          labels={s.labels} unit={unit} format="count" kind="bar"
          series={[{ name: 'Applications', data: s.applications_sent }]} total={k.applications_sent.value}
        />
        <ChartCard
          title="New jobs found" sub={`Jobs the engine found or employers posted, per ${unit}`}
          labels={s.labels} unit={unit} format="count" kind="line"
          series={[{ name: 'New jobs', data: s.new_jobs }]} total={k.new_jobs.value}
        />
        <ChartCard
          title="AI use" sub={`Tokens read and written, per ${unit}`}
          labels={s.labels} unit={unit} format="tokens" kind="bar"
          series={[{ name: 'Tokens', data: s.ai_tokens }]} total={s.ai_tokens.reduce((x, y) => x + y, 0)}
        />
        <ChartCard
          title="Payments that failed" sub={`Checkouts that didn’t go through, per ${unit}`}
          labels={s.labels} unit={unit} format="count" kind="bar"
          series={[{ name: 'Failed payments', data: s.failed_payments, color: SERIES[2] }]} total={s.failed_payments.reduce((x, y) => x + y, 0)}
        />
        <ChartCard
          title="Registration codes used" sub={`People who joined with a code, per ${unit}`}
          labels={s.labels} unit={unit} format="count" kind="bar"
          series={[{ name: 'Codes used', data: s.registration_code_uses, color: SERIES[1] }]} total={s.registration_code_uses.reduce((x, y) => x + y, 0)}
        />
      </section>

      <section className={`${m.grid} ${m.g3}`}>
        <Breakdown title="Memberships" sub="Everyone, by where they stand" rows={b.membership_status.map((r) => ({ key: r.key, count: r.count }))} />
        <Breakdown title="How people joined" sub={`New memberships in the last ${span}`} rows={b.join_sources.map((r) => ({ key: r.key, count: r.count }))} />
        <Breakdown title="What happened to applications" sub={`Sent in the last ${span}`} rows={b.application_outcomes.map((r) => ({ key: r.key, count: r.count }))} />
        <Breakdown title="Live jobs by source" sub="Where today’s jobs came from" rows={b.live_jobs_by_source.map((r) => ({ key: r.key, count: r.count }))} raw />
        <Breakdown title="Partner sites" sub={`People linked from each site (new in the last ${span})`} rows={b.partner_sites.map((r) => ({ key: r.key ?? '', count: r.count ?? 0, note: r.recent ? `+${r.recent}` : undefined }))} raw />
        <Breakdown title="What was paid for" sub={`Payments in the last ${span}`} rows={b.payments_by_purpose.map((r) => ({ key: r.key ?? '', count: r.kobo ?? 0, note: `${r.count} paid` }))} format="naira" />
      </section>

      <section className={m.card} aria-labelledby="top-communities">
        <div className={m.cardHead}>
          <h2 className={m.cardTitle} id="top-communities">Biggest communities</h2>
          <span className={m.cardSub}>By paying members and people on a free week; paid in over the last {span}</span>
        </div>
        {b.top_communities.length === 0 ? <p className={m.muted}>No communities yet.</p> : (
          <div className={m.tableWrap} style={{ border: 0 }}>
            <table className={m.table}>
              <thead><tr><th>Community</th><th>Status</th><th className={m.num}>Members</th><th className={m.num}>Paid in</th></tr></thead>
              <tbody>
                {b.top_communities.map((c) => (
                  <tr key={c.id}>
                    <td>{has(a, 'communities', 'moderation', 'payouts') ? <Link className={m.link} href={`/master/communities/${c.id}`}>{c.name}</Link> : c.name}</td>
                    <td><span className={`${m.tag} ${c.status === 'active' ? m.tagGood : c.status === 'pending_review' ? m.tagWarn : m.tagBad}`}>{({ active: 'Live', pending_review: 'Waiting', suspended: 'Suspended', banned: 'Banned' } as Record<string, string>)[c.status ?? ''] ?? c.status}</span></td>
                    <td className={m.num}>{fmt(c.members ?? 0, 'count')}</td>
                    <td className={m.num}>{fmt(c.revenue_kobo ?? 0, 'naira')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Kpi({ label, sub, v, format, span }: { label: string; sub?: string; v: { value: number; previous: number }; format: Format; span: string }) {
  const diff = v.value - v.previous;
  const pct = v.previous > 0 ? Math.round((diff / v.previous) * 100) : null;
  const cls = diff > 0 ? m.deltaUp : diff < 0 ? m.deltaDown : m.deltaFlat;
  const text = diff === 0 ? 'No change' : pct == null ? 'New' : `${Math.abs(pct)}%`;
  return (
    <div className={m.kpi}>
      <span className={m.kpiLabel}>{label}</span>
      <span className={m.kpiValue} title={fmt(v.value, format)}>{fmt(v.value, format, v.value >= 100_000_000 || (format !== 'naira' && v.value >= 100_000))}</span>
      <span className={m.kpiFoot}>
        <span className={`${m.delta} ${cls}`}>
          {diff !== 0 && <MasterIcon name={diff > 0 ? 'up' : 'down'} size={14} />}
          {text}
          <span className="sr-only">{diff > 0 ? ' up' : diff < 0 ? ' down' : ''} on the {span} before</span>
        </span>
        <span>was {fmt(v.previous, format, true)}{sub ? ` · ${sub}` : ''}</span>
      </span>
    </div>
  );
}

function Now({ label, v, format = 'count', href, alert }: { label: string; v: number; format?: Format; href?: string; alert?: boolean }) {
  const inner = <><span>{label}</span><b>{fmt(v ?? 0, format, true)}</b></>;
  const cls = `${m.nowItem} ${alert ? m.nowAlert : ''}`;
  return href ? <Link href={href} className={cls}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

function ChartCard({ title, sub, labels, unit, format, kind, series, total, wide }: {
  title: string; sub: string; labels: string[]; unit: 'day' | 'week'; format: Format; kind: 'line' | 'bar'; series: Series[]; total?: number; wide?: boolean;
}) {
  const Chart = kind === 'line' ? LineChart : BarChart;
  const empty = series.every((x) => x.data.every((v) => !v));
  return (
    <section className={`${m.card} ${wide ? m.span2 : ''}`} aria-label={title}>
      <div className={m.cardHead}>
        <div>
          <h2 className={m.cardTitle}>{title}</h2>
          <p className={m.cardSub}>{sub}</p>
        </div>
        {total != null && <b style={{ fontSize: 20, letterSpacing: '-0.02em' }}>{fmt(total, format)}</b>}
      </div>
      {series.length > 1 && (
        <div className={m.legend}>
          {series.map((x, i) => <span key={x.name}><i style={{ background: x.color ?? SERIES[i] }} />{x.name}</span>)}
        </div>
      )}
      {empty ? <p className={m.muted} style={{ padding: '24px 0' }}>Nothing yet in this time range.</p> : (
        <Chart labels={labels} series={series} format={format} unit={unit} label={`${title}: ${sub}`} height={wide ? 'tall' : undefined} />
      )}
      {!empty && (
        <details className={m.tableToggle}>
          <summary>Show as a table</summary>
          <div className={m.tableWrap} style={{ marginTop: 8, maxHeight: 280, overflowY: 'auto' }}>
            <table className={m.table}>
              <thead><tr><th>{unit === 'week' ? 'Week' : 'Day'}</th>{series.map((x) => <th key={x.name} className={m.num}>{x.name}</th>)}</tr></thead>
              <tbody>
                {labels.map((d, i) => (
                  <tr key={d}><td>{longDate(d, unit)}</td>{series.map((x) => <td key={x.name} className={m.num}>{fmt(x.data[i] ?? 0, format)}</td>)}</tr>
                )).reverse()}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

function Breakdown({ title, sub, rows, format = 'count', raw }: { title: string; sub: string; rows: { key: string; count: number; note?: string }[]; format?: Format; raw?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className={m.card} aria-label={title}>
      <div>
        <h2 className={m.cardTitle}>{title}</h2>
        <p className={m.cardSub}>{sub}</p>
      </div>
      {rows.length === 0 ? <p className={m.muted}>Nothing yet.</p> : (
        <div className={m.bars}>
          {rows.map((r) => (
            <div key={r.key} className={m.barRow}>
              <span title={raw ? r.key : word(r.key)}>{raw ? r.key : word(r.key)}</span>
              <span className={m.barTrack}><i style={{ width: `${(r.count / max) * 100}%` }} /></span>
              <b>{fmt(r.count, format, true)}{r.note && <span className={m.muted} style={{ fontWeight: 400, marginLeft: 6 }}>{r.note}</span>}</b>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
