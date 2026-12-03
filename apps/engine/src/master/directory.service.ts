import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { decodeCursor, page } from '../common/cursor';
import { Problem } from '../common/problem';
import { Db } from '../db/db.service';

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const firstName = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0] || null;
const like = (q: string) => `%${q.trim().replace(/[%_\\]/g, '\\$&')}%`;
const num = (v: unknown) => Number(v ?? 0);

/** Lists for the Master Workplace: communities, people and payments. */
@Injectable()
export class DirectoryService {
  constructor(private readonly db: Db) {}

  async communities(q: { q?: string; status?: string; cursor?: string; limit: number }) {
    return this.db.asEngine(async (trx) => {
      let query = trx.selectFrom('communities as c').innerJoin('users as o', 'o.id', 'c.owner_user_id')
        .select(['c.id', 'c.name', 'c.slug', 'c.status', 'c.verified_at', 'c.strike_count', 'c.price_kobo', 'c.billing_period', 'c.created_at', 'o.full_name as owner_name', 'o.email as owner_email'])
        .select(sql<string>`c.created_at::text`.as('key'))
        .select((eb) => [
          eb.selectFrom('memberships as m').select(sql<number>`count(*)`.as('n')).whereRef('m.community_id', '=', 'c.id').where('m.status', 'in', ['active', 'trialing']).as('members'),
          eb.selectFrom('payments as p').select(sql<number>`coalesce(sum(p.amount_kobo), 0)`.as('n')).whereRef('p.community_id', '=', 'c.id').where('p.status', '=', 'succeeded').as('revenue'),
        ]);
      if (q.q?.trim()) query = query.where((eb) => eb.or([eb('c.name', 'ilike', like(q.q!)), eb('c.slug', 'ilike', like(q.q!)), eb('o.email', 'ilike', like(q.q!))]));
      if (q.status) query = query.where('c.status', '=', q.status as never);
      const after = decodeCursor(q.cursor);
      if (after) query = query.where(sql<boolean>`(c.created_at, c.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
      const rows = await query.orderBy('c.created_at', 'desc').orderBy('c.id', 'desc').limit(q.limit + 1).execute();
      const counts = await sql<{ status: string; n: string }>`SELECT status::text, count(*) AS n FROM communities GROUP BY 1`.execute(trx);
      const p = page(rows, q.limit, (r) => ({ at: r.key, id: r.id }));
      return {
        items: p.items.map((r) => ({
          id: r.id, name: r.name, slug: r.slug, status: r.status, verified: !!r.verified_at, strikes: r.strike_count,
          price: { amount_minor: num(r.price_kobo), currency: 'NGN' }, billing_period: r.billing_period,
          owner: { name: r.owner_name, email: r.owner_email }, members: num(r.members), revenue_kobo: num(r.revenue), created_at: iso(r.created_at),
        })),
        next_cursor: p.next_cursor,
        counts: Object.fromEntries(counts.rows.map((r) => [r.status, num(r.n)])),
      };
    });
  }

  async community(id: string) {
    return this.db.asEngine(async (trx) => {
      const c = await trx.selectFrom('communities as c').innerJoin('users as o', 'o.id', 'c.owner_user_id')
        .select(['c.id', 'c.name', 'c.slug', 'c.description', 'c.status', 'c.verified_at', 'c.strike_count', 'c.ban_reason', 'c.banned_at', 'c.price_kobo', 'c.billing_period', 'c.platform_share_bps', 'c.trial_enabled', 'c.approval_required', 'c.invite_code', 'c.proof_links', 'c.created_at', 'o.id as owner_id', 'o.full_name as owner_name', 'o.email as owner_email', 'o.phone as owner_phone'])
        .where('c.id', '=', id).executeTakeFirst();
      if (!c) throw Problem.notFound('community_not_found', 'There is no community here');
      const [members, money, payments, verification, codes] = await Promise.all([
        sql<{ status: string; n: string }>`SELECT status::text, count(*) AS n FROM memberships WHERE community_id = ${id} GROUP BY 1`.execute(trx),
        sql<{ revenue: string; platform: string; payable: string }>`SELECT
            (SELECT coalesce(sum(amount_kobo), 0) FROM payments WHERE community_id = ${id} AND status = 'succeeded') AS revenue,
            (SELECT coalesce(-sum(l.amount_kobo), 0) FROM ledger_entries l JOIN payments p ON p.id = l.payment_id WHERE p.community_id = ${id} AND l.account = 'platform_revenue') AS platform,
            (SELECT coalesce(-sum(l.amount_kobo), 0) FROM ledger_entries l JOIN payments p ON p.id = l.payment_id WHERE p.community_id = ${id} AND l.account = 'owner_payable') AS payable`.execute(trx),
        trx.selectFrom('payments as p').innerJoin('users as u', 'u.id', 'p.user_id')
          .select(['p.id', 'p.purpose', 'p.status', 'p.amount_kobo', 'p.created_at', 'p.paid_at', 'u.full_name'])
          .where('p.community_id', '=', id).orderBy('p.created_at', 'desc').limit(10).execute(),
        trx.selectFrom('community_verifications').selectAll().where('community_id', '=', id).orderBy('submitted_at', 'desc').limit(1).executeTakeFirst(),
        trx.selectFrom('registration_codes').select([sql<number>`count(*)`.as('n'), sql<number>`coalesce(sum(used_count), 0)`.as('uses')]).where('community_id', '=', id).executeTakeFirst(),
      ]);
      const m = money.rows[0];
      return {
        id: c.id, name: c.name, slug: c.slug, description: c.description, status: c.status, verified: !!c.verified_at, verified_at: iso(c.verified_at),
        strikes: c.strike_count, ban_reason: c.ban_reason, banned_at: iso(c.banned_at),
        price: { amount_minor: num(c.price_kobo), currency: 'NGN' }, billing_period: c.billing_period, platform_share_bps: c.platform_share_bps,
        trial_enabled: c.trial_enabled, approval_required: c.approval_required, invite_code: c.invite_code, proof_links: c.proof_links ?? [],
        created_at: iso(c.created_at),
        owner: { id: c.owner_id, name: c.owner_name, email: c.owner_email, phone: c.owner_phone },
        members: Object.fromEntries(members.rows.map((r) => [r.status, num(r.n)])),
        money: { revenue_kobo: num(m?.revenue), platform_revenue_kobo: num(m?.platform), owner_earned_kobo: num(m?.payable) },
        recent_payments: payments.map((p) => ({ id: p.id, purpose: p.purpose, status: p.status, amount_kobo: num(p.amount_kobo), payer: firstName(p.full_name), created_at: iso(p.created_at), paid_at: iso(p.paid_at) })),
        verification: verification ? { decision: verification.decision ?? null, submitted_at: iso(verification.submitted_at), decided_at: iso(verification.decided_at), note: verification.reviewer_note ?? null } : null,
        registration_codes: { count: num(codes?.n), uses: num(codes?.uses) },
      };
    });
  }

  /** People by name, email or phone, for support. */
  async people(q: { q: string; limit: number }) {
    return this.db.asEngine(async (trx) => {
      const term = q.q.trim();
      const digits = term.replace(/[^0-9]/g, '');
      const rows = await trx.selectFrom('users as u')
        .select(['u.id', 'u.full_name', 'u.email', 'u.phone', 'u.status', 'u.age_band', 'u.created_at', 'u.deleted_at'])
        .select((eb) => [
          eb.exists(eb.selectFrom('staff_members as s').select('s.user_id').whereRef('s.user_id', '=', 'u.id')).as('is_staff'),
          eb.exists(eb.selectFrom('communities as c').select('c.id').whereRef('c.owner_user_id', '=', 'u.id')).as('is_owner'),
        ])
        .where((eb) => eb.or([
          eb('u.email', 'ilike', like(term)),
          eb('u.full_name', 'ilike', like(term)),
          ...(digits.length >= 5 ? [eb('u.phone', 'like', `%${digits}%`)] : []),
          ...(/^[0-9a-f-]{36}$/i.test(term) ? [eb('u.id', '=', term)] : []),
        ]))
        .orderBy('u.created_at', 'desc').limit(q.limit).execute();
      const ids = rows.map((r) => r.id);
      const memberships = ids.length
        ? await trx.selectFrom('memberships as m').innerJoin('communities as c', 'c.id', 'm.community_id')
          .select(['m.user_id', 'm.status', 'c.id', 'c.name']).where('m.user_id', 'in', ids).execute()
        : [];
      const sites = ids.length
        ? await trx.selectFrom('site_accounts as a').innerJoin('sites as s', 's.id', 'a.site_id').select(['a.user_id', 's.name']).where('a.user_id', 'in', ids).execute()
        : [];
      return {
        items: rows.map((r) => ({
          id: r.id, name: r.full_name, email: r.email, phone: r.phone, status: r.status, age_band: r.age_band,
          deleted: !!r.deleted_at, joined_at: iso(r.created_at), is_staff: !!r.is_staff, is_owner: !!r.is_owner,
          memberships: memberships.filter((m) => m.user_id === r.id).map((m) => ({ community: { id: m.id, name: m.name }, status: m.status })),
          sites: sites.filter((s) => s.user_id === r.id).map((s) => s.name),
        })),
      };
    });
  }

  async payments(q: { status?: string; purpose?: string; q?: string; cursor?: string; limit: number }) {
    return this.db.asEngine(async (trx) => {
      let query = trx.selectFrom('payments as p').innerJoin('users as u', 'u.id', 'p.user_id').leftJoin('communities as c', 'c.id', 'p.community_id')
        .select(['p.id', 'p.purpose', 'p.status', 'p.amount_kobo', 'p.provider', 'p.provider_ref', 'p.failure_reason', 'p.created_at', 'p.paid_at', 'u.full_name', 'c.id as community_id', 'c.name as community_name'])
        .select(sql<string>`p.created_at::text`.as('key'));
      if (q.status) query = query.where('p.status', '=', q.status as never);
      if (q.purpose) query = query.where('p.purpose', '=', q.purpose as never);
      if (q.q?.trim()) query = query.where((eb) => eb.or([eb('c.name', 'ilike', like(q.q!)), eb('p.provider_ref', '=', q.q!.trim())]));
      const after = decodeCursor(q.cursor);
      if (after) query = query.where(sql<boolean>`(p.created_at, p.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
      const rows = await query.orderBy('p.created_at', 'desc').orderBy('p.id', 'desc').limit(q.limit + 1).execute();
      const totals = await sql<{ status: string; n: string; kobo: string }>`
        SELECT status::text, count(*) AS n, coalesce(sum(amount_kobo), 0) AS kobo FROM payments WHERE created_at >= now() - interval '30 days' GROUP BY 1`.execute(trx);
      const p = page(rows, q.limit, (r) => ({ at: r.key, id: r.id }));
      return {
        items: p.items.map((r) => ({
          id: r.id, purpose: r.purpose, status: r.status, amount_kobo: num(r.amount_kobo), provider: r.provider, provider_ref: r.provider_ref,
          failure_reason: r.failure_reason, payer: firstName(r.full_name),
          community: r.community_id ? { id: r.community_id, name: r.community_name } : null,
          created_at: iso(r.created_at), paid_at: iso(r.paid_at),
        })),
        next_cursor: p.next_cursor,
        last_30_days: Object.fromEntries(totals.rows.map((r) => [r.status, { count: num(r.n), kobo: num(r.kobo) }])),
      };
    });
  }
}
