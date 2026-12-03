import { Injectable } from '@nestjs/common';
import { RawBuilder, sql } from 'kysely';
import { Db } from '../db/db.service';

export type Range = 7 | 30 | 90 | 365;

/** Lagos is UTC+1 all year (no daylight saving), so its days are fixed offsets from UTC. */
const LAGOS_MS = 3600_000;
const DAY_MS = 86400_000;

const lagosDate = (t: number) => new Date(t + LAGOS_MS).toISOString().slice(0, 10);
/** Midnight in Lagos at the start of this calendar date, as an instant. */
const lagosMidnight = (date: string) => new Date(`${date}T00:00:00+01:00`);
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

const num = (v: unknown) => Number(v ?? 0);

/**
 * The numbers behind the Master Workplace overview: headline figures for the chosen range (with the
 * range before it to compare), daily series (weekly for a year) in Lagos days, and breakdowns.
 * Money is in kobo. Platform revenue is i-jobs' share from the ledger; revenue is everything members
 * and owners paid.
 */
@Injectable()
export class AnalyticsService {
  constructor(private readonly db: Db) {}

  async overview(range: Range) {
    const unit = range === 365 ? 'week' : 'day';
    const today = lagosDate(Date.now());
    const firstDay = unit === 'week' ? mondayOf(addDays(today, -(range - 1))) : addDays(today, -(range - 1));
    const from = lagosMidnight(firstDay);
    const to = new Date(lagosMidnight(today).getTime() + DAY_MS);
    const span = to.getTime() - from.getTime();
    const prevFrom = new Date(from.getTime() - span);

    const buckets: string[] = [];
    for (let d = firstDay; d <= today; d = addDays(d, unit === 'week' ? 7 : 1)) buckets.push(d);

    return this.db.asEngine(async (trx) => {
      /** One series: value per bucket of `at`, from `table` rows matching `where`. */
      const series = async (table: string, at: string, value: RawBuilder<unknown>, where: RawBuilder<unknown> = sql`true`) => {
        const rows = await sql<{ b: string; v: string }>`
          SELECT to_char(date_trunc(${unit}, ${sql.ref(at)} AT TIME ZONE 'Africa/Lagos'), 'YYYY-MM-DD') AS b, ${value} AS v
          FROM ${sql.table(table)}
          WHERE ${sql.ref(at)} >= ${from} AND ${sql.ref(at)} < ${to} AND ${where}
          GROUP BY 1`.execute(trx);
        const by = new Map(rows.rows.map((r) => [r.b, num(r.v)]));
        return buckets.map((b) => by.get(b) ?? 0);
      };
      /** AI use is kept per calendar day already. */
      const aiSeries = async () => {
        const rows = await sql<{ b: string; v: string }>`
          SELECT to_char(date_trunc(${unit}, day::timestamp), 'YYYY-MM-DD') AS b, sum(used_input_tokens + used_output_tokens) AS v
          FROM ai_usage_daily WHERE day >= ${firstDay}::date AND day <= ${today}::date GROUP BY 1`.execute(trx);
        const by = new Map(rows.rows.map((r) => [r.b, num(r.v)]));
        return buckets.map((b) => by.get(b) ?? 0);
      };
      /** One total for the range and for the range before it. */
      const compare = async (table: string, at: string, value: RawBuilder<unknown>, where: RawBuilder<unknown> = sql`true`) => {
        const r = await sql<{ now: string; prev: string }>`
          SELECT coalesce((SELECT ${value} FROM ${sql.table(table)} WHERE ${sql.ref(at)} >= ${from} AND ${sql.ref(at)} < ${to} AND ${where}), 0) AS now,
                 coalesce((SELECT ${value} FROM ${sql.table(table)} WHERE ${sql.ref(at)} >= ${prevFrom} AND ${sql.ref(at)} < ${from} AND ${where}), 0) AS prev`.execute(trx);
        return { value: num(r.rows[0]?.now), previous: num(r.rows[0]?.prev) };
      };

      const count = sql`count(*)`;
      const paid = sql`status = 'succeeded'`;
      const [
        signups, memberships, revenue, platform, failedPayments, applications, newJobs, aiTokens, codeUses,
        kSignups, kMemberships, kRevenue, kPlatform, kApplications, kNewJobs, kLinks,
      ] = await Promise.all([
        series('users', 'created_at', count, sql`deleted_at IS NULL`),
        series('memberships', 'created_at', count),
        series('payments', 'paid_at', sql`sum(amount_kobo)`, paid),
        series('ledger_entries', 'created_at', sql`-sum(amount_kobo)`, sql`account = 'platform_revenue'`),
        series('payments', 'created_at', count, sql`status = 'failed'`),
        series('applications', 'sent_at', count),
        series('jobs', 'first_seen_at', count),
        aiSeries(),
        series('registration_code_uses', 'used_at', count),
        compare('users', 'created_at', count, sql`deleted_at IS NULL`),
        compare('memberships', 'created_at', count),
        compare('payments', 'paid_at', sql`sum(amount_kobo)`, paid),
        compare('ledger_entries', 'created_at', sql`-sum(amount_kobo)`, sql`account = 'platform_revenue'`),
        compare('applications', 'sent_at', count),
        compare('jobs', 'first_seen_at', count),
        compare('site_accounts', 'linked_at', count),
      ]);

      const snapshot = (
        await sql<Record<string, string>>`SELECT
          (SELECT count(*) FROM users WHERE deleted_at IS NULL) AS users,
          (SELECT count(*) FROM memberships WHERE status = 'active') AS paying_members,
          (SELECT count(*) FROM memberships WHERE status = 'trialing') AS on_trial,
          (SELECT count(*) FROM communities WHERE status = 'active') AS communities,
          (SELECT count(*) FROM communities WHERE status = 'pending_review') AS communities_waiting,
          (SELECT count(*) FROM jobs WHERE status = 'live') AS live_jobs,
          (SELECT count(*) FROM moderation_items WHERE status IN ('open', 'in_review', 'escalated')) AS review_queue,
          (SELECT count(*) FROM support_tickets WHERE status IN ('open', 'waiting_human')) AS open_tickets,
          (SELECT coalesce(sum(amount_kobo), 0) FROM payouts WHERE status IN ('held', 'ready', 'processing')) AS payouts_due_kobo,
          (SELECT count(*) FROM registration_codes WHERE disabled_at IS NULL AND (expires_at IS NULL OR expires_at > now()) AND used_count < max_uses) AS active_codes`.execute(trx)
      ).rows[0];

      const [topCommunities, membershipStatus, jobsBySource, outcomes, partnerSites, joinSources, paymentsByPurpose] = await Promise.all([
        sql<{ id: string; name: string; slug: string; status: string; members: string; revenue: string }>`
          SELECT c.id, c.name, c.slug, c.status,
            (SELECT count(*) FROM memberships m WHERE m.community_id = c.id AND m.status IN ('active', 'trialing')) AS members,
            (SELECT coalesce(sum(p.amount_kobo), 0) FROM payments p WHERE p.community_id = c.id AND p.status = 'succeeded' AND p.paid_at >= ${from}) AS revenue
          FROM communities c WHERE c.status <> 'banned'
          ORDER BY members DESC, revenue DESC, c.name LIMIT 8`.execute(trx),
        sql<{ k: string; n: string }>`SELECT status::text AS k, count(*) AS n FROM memberships GROUP BY 1 ORDER BY 2 DESC`.execute(trx),
        sql<{ k: string; n: string }>`SELECT primary_source_key AS k, count(*) AS n FROM jobs WHERE status = 'live' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`.execute(trx),
        sql<{ k: string; n: string }>`SELECT status::text AS k, count(*) AS n FROM applications WHERE sent_at >= ${from} GROUP BY 1 ORDER BY 2 DESC`.execute(trx),
        sql<{ k: string; n: string; recent: string }>`
          SELECT s.name AS k, count(a.id) AS n, count(a.id) FILTER (WHERE a.linked_at >= ${from}) AS recent
          FROM sites s LEFT JOIN site_accounts a ON a.site_id = s.id GROUP BY s.name ORDER BY 2 DESC`.execute(trx),
        sql<{ k: string; n: string }>`SELECT source::text AS k, count(*) AS n FROM memberships WHERE created_at >= ${from} GROUP BY 1 ORDER BY 2 DESC`.execute(trx),
        sql<{ k: string; n: string; kobo: string }>`
          SELECT purpose::text AS k, count(*) AS n, coalesce(sum(amount_kobo), 0) AS kobo
          FROM payments WHERE status = 'succeeded' AND paid_at >= ${from} GROUP BY 1 ORDER BY 3 DESC`.execute(trx),
      ]);
      const pairs = (rows: { k: string; n: string }[]) => rows.map((r) => ({ key: r.k, count: num(r.n) }));

      return {
        range, unit, from: from.toISOString(), to: to.toISOString(), timezone: 'Africa/Lagos',
        kpis: {
          new_users: kSignups,
          new_memberships: kMemberships,
          revenue_kobo: kRevenue,
          platform_revenue_kobo: kPlatform,
          applications_sent: kApplications,
          new_jobs: kNewJobs,
          partner_links: kLinks,
        },
        now: Object.fromEntries(Object.entries(snapshot ?? {}).map(([k, v]) => [k, num(v)])),
        series: {
          labels: buckets,
          signups, memberships, revenue_kobo: revenue, platform_revenue_kobo: platform, failed_payments: failedPayments,
          applications_sent: applications, new_jobs: newJobs, ai_tokens: aiTokens, registration_code_uses: codeUses,
        },
        breakdowns: {
          top_communities: topCommunities.rows.map((r) => ({ id: r.id, name: r.name, slug: r.slug, status: r.status, members: num(r.members), revenue_kobo: num(r.revenue) })),
          membership_status: pairs(membershipStatus.rows),
          live_jobs_by_source: pairs(jobsBySource.rows),
          application_outcomes: pairs(outcomes.rows),
          partner_sites: partnerSites.rows.map((r) => ({ key: r.k, count: num(r.n), recent: num(r.recent) })),
          join_sources: pairs(joinSources.rows),
          payments_by_purpose: paymentsByPurpose.rows.map((r) => ({ key: r.k, count: num(r.n), kobo: num(r.kobo) })),
        },
      };
    });
  }
}
