import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql, Transaction } from 'kysely';
import { decodeCursor, page } from '../common/cursor';
import { Problem } from '../common/problem';
import { AppConfig, CONFIG } from '../config/config';
import { Db } from '../db/db.service';
import { DB } from '../db/schema';
import { addDays } from './shared';

export const FREE_ACCESS_LIMITS = { maxDays: 90, maxPeople: 5000, maxWindowDays: 60 } as const;

export interface FreeAccessInput {
  days: number;
  max_people: number;
  include_waiting: boolean;
  new_joiners_until?: string | null;
  reason: string;
}

type Trx = Transaction<DB>;
type RequestRow = { id: string; community_id: string; days: number; max_people: number; include_waiting: boolean; new_joiners_until: unknown; created_at: unknown; status: string };
type MembershipRow = { id: string; user_id: string; status: string; current_period_start: unknown; current_period_end: unknown; onboarding_step: string };

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const time = (v: unknown) => (v ? new Date(v as string).getTime() : 0);
const firstName = (full: string | null | undefined) => (full ?? '').trim().split(/\s+/)[0] || 'Member';
const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' });

/**
 * Free access: an owner asks i-jobs for free days for their members; staff approve, reject or revoke.
 *
 * A request covers members waiting to pay when it is approved (include_waiting), people who join
 * before new_joiners_until, or both, up to max_people. Each person covered gets a grant: their
 * membership turns active for `days`. No money moves (no ledger entries, nothing for the owner to
 * earn). Revoking puts each membership back as it was, or, if the person paid since, moves their paid
 * period forward so it starts now.
 */
@Injectable()
export class FreeAccessService {
  private readonly logger = new Logger('FreeAccess');

  constructor(
    private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  // ------------------------------------------------------------------ owners

  async forOwner(userId: string, communityId: string) {
    await this.owned(userId, communityId);
    const [waiting, rows] = await Promise.all([
      this.db.k.selectFrom('memberships').select(sql<number>`count(*)`.as('n')).where('community_id', '=', communityId)
        .where('status', 'in', ['pending_payment', 'expired']).executeTakeFirstOrThrow(),
      this.db.asEngine((trx) => this.requestRows(trx).where('r.community_id', '=', communityId).orderBy('r.created_at', 'desc').limit(50).execute()),
    ]);
    return { waiting_to_pay: Number(waiting.n), limits: { max_days: FREE_ACCESS_LIMITS.maxDays, max_people: FREE_ACCESS_LIMITS.maxPeople, max_window_days: FREE_ACCESS_LIMITS.maxWindowDays }, items: rows.map((r) => this.view(r)) };
  }

  async request(userId: string, communityId: string, b: FreeAccessInput) {
    const c = await this.owned(userId, communityId);
    if (c.status !== 'active') throw Problem.conflict('community_not_active', 'Free access is for communities that are live on i-jobs');
    const until = b.new_joiners_until ? new Date(b.new_joiners_until) : null;
    if (!b.include_waiting && !until) throw Problem.unprocessable('nobody_covered', 'Choose members waiting to pay, people who join until a date, or both');
    if (until) {
      if (until.getTime() <= Date.now()) throw Problem.unprocessable('date_in_past', 'Pick a date in the future for new joiners');
      if (until.getTime() > addDays(new Date(), FREE_ACCESS_LIMITS.maxWindowDays).getTime()) {
        throw Problem.unprocessable('window_too_long', `New joiners can be covered for up to ${FREE_ACCESS_LIMITS.maxWindowDays} days ahead`);
      }
    }
    try {
      const row = await this.db.asEngine(async (trx) => {
        const r = await trx.insertInto('free_access_requests').values({
          community_id: communityId, requested_by: userId, days: b.days, max_people: b.max_people,
          include_waiting: b.include_waiting, new_joiners_until: until, reason: b.reason.trim(),
        }).returning('id').executeTakeFirstOrThrow();
        await this.audit(trx, userId, 'user', 'free_access.requested', r.id, { community_id: communityId, days: b.days, max_people: b.max_people });
        return r;
      });
      return this.one(row.id);
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw Problem.conflict('request_pending', 'You already have a request waiting for i-jobs to decide');
      throw e;
    }
  }

  async cancel(userId: string, communityId: string, requestId: string) {
    await this.owned(userId, communityId);
    const done = await this.db.asEngine(async (trx) => {
      const r = await trx.updateTable('free_access_requests').set({ status: 'cancelled' })
        .where('id', '=', requestId).where('community_id', '=', communityId).where('status', '=', 'pending').executeTakeFirst();
      if (Number(r.numUpdatedRows)) await this.audit(trx, userId, 'user', 'free_access.cancelled', requestId, { community_id: communityId });
      return Number(r.numUpdatedRows);
    });
    if (!done) throw Problem.notFound('request_not_found', 'There is no waiting request here');
  }

  // ------------------------------------------------------------------ staff

  async list(q: { status?: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'revoked'; cursor?: string; limit: number }) {
    const rows = await this.db.asEngine(async (trx) => {
      let query = this.requestRows(trx);
      if (q.status) query = query.where('r.status', '=', q.status);
      const after = decodeCursor(q.cursor);
      if (after) query = query.where(sql<boolean>`(r.created_at, r.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
      return query.orderBy('r.created_at', 'desc').orderBy('r.id', 'desc').limit(q.limit + 1).execute();
    });
    const pending = await this.db.asEngine((trx) => trx.selectFrom('free_access_requests').select(sql<number>`count(*)`.as('n')).where('status', '=', 'pending').executeTakeFirstOrThrow());
    const p = page(rows, q.limit, (r) => ({ at: r.created_key, id: r.id }));
    return { items: p.items.map((r) => this.view(r)), next_cursor: p.next_cursor, pending: Number(pending.n) };
  }

  /** One request with everyone it covers. Staff see full names and emails; owners never call this. */
  async detail(requestId: string) {
    const r = await this.one(requestId);
    const grants = await this.db.asEngine((trx) =>
      trx.selectFrom('free_access_grants as g').innerJoin('users as u', 'u.id', 'g.user_id')
        .select(['g.id', 'g.membership_id', 'g.days', 'g.free_until', 'g.created_at', 'g.revoked_at', 'g.revoke_note', 'u.full_name', 'u.email'])
        .where('g.request_id', '=', requestId).orderBy('g.created_at', 'desc').limit(5000).execute(),
    );
    return {
      ...r,
      grants: grants.map((g) => ({
        id: g.id, membership_id: g.membership_id, name: g.full_name ?? null, email: g.email ?? null, days: g.days,
        free_until: iso(g.free_until)!, granted_at: iso(g.created_at)!, revoked_at: iso(g.revoked_at), revoke_note: g.revoke_note,
        active: !g.revoked_at && time(g.free_until) > Date.now(),
      })),
    };
  }

  async approve(requestId: string, staffId: string, note?: string | null) {
    const granted = await this.db.asEngine(async (trx) => {
      const r = await this.lock(trx, requestId);
      if (r.status !== 'pending') throw Problem.conflict('not_pending', 'Only a waiting request can be approved');
      const c = await trx.selectFrom('communities').select(['status', 'name', 'owner_user_id']).where('id', '=', r.community_id).executeTakeFirstOrThrow();
      if (c.status !== 'active') throw Problem.conflict('community_not_active', 'This community is not live on i-jobs');
      await trx.updateTable('free_access_requests').set({ status: 'approved', decided_by: staffId, decided_at: sql`now()`, decision_note: note?.trim() || null }).where('id', '=', r.id).execute();
      // Members waiting now, and (for a window) anyone who joined while the request was waiting.
      let q = trx.selectFrom('memberships').select(['id', 'user_id', 'status', 'current_period_start', 'current_period_end', 'onboarding_step'])
        .where('community_id', '=', r.community_id).where('status', 'in', ['pending_payment', 'expired']);
      if (!r.include_waiting) q = q.where('created_at', '>=', r.created_at as Date);
      const people = await q.orderBy('created_at', 'asc').limit(r.max_people).execute();
      let n = 0;
      for (const m of people) if (await this.grant(trx, r, m, c.name)) n++;
      await this.audit(trx, staffId, 'staff', 'free_access.approved', r.id, { community_id: r.community_id, granted: n, note: note ?? null });
      await this.notifyUser(trx, c.owner_user_id, 'community.free_access', 'Free access approved',
        `i-jobs approved ${r.days} free days for ${c.name}.${n ? ` ${n} ${n === 1 ? 'member has' : 'members have'} it now.` : ''}${r.new_joiners_until ? ` People who join until ${day(new Date(r.new_joiners_until as string))} get it too.` : ''}`,
        { community_id: r.community_id, request_id: r.id });
      return n;
    });
    return { ...(await this.one(requestId)), granted_now: granted };
  }

  async reject(requestId: string, staffId: string, note: string) {
    await this.db.asEngine(async (trx) => {
      const r = await this.lock(trx, requestId);
      if (r.status !== 'pending') throw Problem.conflict('not_pending', 'Only a waiting request can be turned down');
      await trx.updateTable('free_access_requests').set({ status: 'rejected', decided_by: staffId, decided_at: sql`now()`, decision_note: note.trim() }).where('id', '=', r.id).execute();
      const c = await trx.selectFrom('communities').select(['name', 'owner_user_id']).where('id', '=', r.community_id).executeTakeFirstOrThrow();
      await this.audit(trx, staffId, 'staff', 'free_access.rejected', r.id, { community_id: r.community_id, note });
      await this.notifyUser(trx, c.owner_user_id, 'community.free_access', 'Free access not approved', `i-jobs did not approve free days for ${c.name}: ${note.trim()}`, { community_id: r.community_id, request_id: r.id });
    });
    return this.one(requestId);
  }

  /** Ends a request: no more new joiners, and everyone still on its free days loses them. */
  async revokeRequest(requestId: string, staffId: string, note: string) {
    const revoked = await this.db.asEngine(async (trx) => {
      const r = await this.lock(trx, requestId);
      if (r.status !== 'approved') throw Problem.conflict('not_approved', 'Only approved free access can be revoked');
      await trx.updateTable('free_access_requests').set({ status: 'revoked', decision_note: note.trim() }).where('id', '=', r.id).execute();
      const c = await trx.selectFrom('communities').select(['name', 'owner_user_id']).where('id', '=', r.community_id).executeTakeFirstOrThrow();
      const grants = await trx.selectFrom('free_access_grants').select('id').where('request_id', '=', r.id).where('revoked_at', 'is', null).execute();
      let n = 0;
      for (const g of grants) if (await this.revokeGrantIn(trx, g.id, staffId, note, c.name)) n++;
      await this.audit(trx, staffId, 'staff', 'free_access.revoked', r.id, { community_id: r.community_id, members: n, note });
      await this.notifyUser(trx, c.owner_user_id, 'community.free_access', 'Free access ended', `i-jobs ended the free days for ${c.name}: ${note.trim()}`, { community_id: r.community_id, request_id: r.id });
      return n;
    });
    return { ...(await this.one(requestId)), revoked_now: revoked };
  }

  async revokeGrant(grantId: string, staffId: string, note: string) {
    await this.db.asEngine(async (trx) => {
      const g = await trx.selectFrom('free_access_grants as g').innerJoin('communities as c', 'c.id', 'g.community_id')
        .select(['g.id', 'g.request_id', 'g.revoked_at', 'c.name']).where('g.id', '=', grantId).forUpdate().executeTakeFirst();
      if (!g) throw Problem.notFound('grant_not_found', 'There is no free access here');
      if (g.revoked_at) throw Problem.conflict('already_revoked', 'This free access was already revoked');
      await this.revokeGrantIn(trx, g.id, staffId, note, g.name);
      await this.audit(trx, staffId, 'staff', 'free_access.grant_revoked', g.request_id, { grant_id: g.id, note });
    });
    const r = await this.db.asEngine((trx) => trx.selectFrom('free_access_grants').select('request_id').where('id', '=', grantId).executeTakeFirstOrThrow());
    return this.detail(r.request_id);
  }

  // ------------------------------------------------------------------ joining

  /**
   * Called when someone becomes ready to pay in a community (joined, or let in by the owner). If an
   * approved request is still taking new joiners and has room, they get its free days at once.
   * Never throws: joining must not fail because of free access.
   */
  async onReadyToPay(membershipId: string) {
    try {
      return await this.db.asEngine(async (trx) => {
        const m = await trx.selectFrom('memberships as m').innerJoin('communities as c', 'c.id', 'm.community_id')
          .select(['m.id', 'm.user_id', 'm.status', 'm.current_period_start', 'm.current_period_end', 'm.onboarding_step', 'm.community_id', 'c.name'])
          .where('m.id', '=', membershipId).executeTakeFirst();
        if (!m || m.status !== 'pending_payment') return false;
        const open = await trx.selectFrom('free_access_requests').select('id').where('community_id', '=', m.community_id).where('status', '=', 'approved')
          .where('new_joiners_until', '>', sql<Date>`now()`).orderBy('created_at', 'asc').execute();
        for (const o of open) {
          const r = await this.lock(trx, o.id);
          if (await this.grant(trx, r, m, m.name)) return true;
        }
        return false;
      });
    } catch (e) {
      this.logger.error(`Free access for membership ${membershipId} failed: ${(e as Error).message}`);
      return false;
    }
  }

  // ------------------------------------------------------------------ inside

  /** Gives one person the request's free days, if it has room and they are not already on free days. */
  private async grant(trx: Trx, r: RequestRow, m: MembershipRow, communityName: string) {
    const used = await trx.selectFrom('free_access_grants').select(sql<number>`count(*)`.as('n')).where('request_id', '=', r.id).executeTakeFirstOrThrow();
    if (Number(used.n) >= r.max_people) return false;
    const already = await trx.selectFrom('free_access_grants').select('id').where('membership_id', '=', m.id).where('revoked_at', 'is', null)
      .where('free_until', '>', sql<Date>`now()`).executeTakeFirst();
    if (already) return false;
    const freeUntil = addDays(new Date(), r.days);
    const changed = await trx.updateTable('memberships').set({
      status: 'active', current_period_start: sql`now()`, current_period_end: freeUntil, free_access_until: freeUntil, reminded_for: null,
      onboarding_step: m.onboarding_step === 'joined' ? 'paid' : (m.onboarding_step as never),
    }).where('id', '=', m.id).where('status', 'in', ['pending_payment', 'expired']).executeTakeFirst();
    if (!Number(changed.numUpdatedRows)) return false;
    await trx.insertInto('free_access_grants').values({
      request_id: r.id, membership_id: m.id, user_id: m.user_id, community_id: r.community_id, days: r.days, free_until: freeUntil,
      previous_status: m.status as never, previous_period_start: (m.current_period_start as Date | null) ?? null, previous_period_end: (m.current_period_end as Date | null) ?? null,
    }).execute();
    await this.notifyUser(trx, m.user_id, 'membership.free_access', `Free access to ${communityName}`,
      `You can use job matching and autopilot free until ${day(freeUntil)}. Upload your CV to get your first matches.`, { membership_id: m.id });
    return true;
  }

  /** Takes one grant's free days back. Returns whether the person lost any days. */
  private async revokeGrantIn(trx: Trx, grantId: string, staffId: string, note: string, communityName: string) {
    const g = await trx.selectFrom('free_access_grants').selectAll().where('id', '=', grantId).executeTakeFirstOrThrow();
    const m = await trx.selectFrom('memberships').select(['id', 'user_id', 'status', 'current_period_end']).where('id', '=', g.membership_id).forUpdate().executeTakeFirst();
    await trx.updateTable('free_access_grants').set({ revoked_at: sql`now()`, revoked_by: staffId, revoke_note: note.trim() }).where('id', '=', g.id).execute();
    const freeUntil = time(g.free_until);
    if (!m || freeUntil <= Date.now()) return false; // the free days already ran out
    const end = time(m.current_period_end);
    if (m.status === 'active' && end > freeUntil + 60_000) {
      // They paid on top: their paid period started when the free days ended. Move it to start now.
      const newEnd = new Date(end - (freeUntil - Date.now()));
      await trx.updateTable('memberships').set({ current_period_end: newEnd, free_access_until: null }).where('id', '=', m.id).execute();
    } else if (m.status === 'active' || m.status === 'past_due') {
      const prevEnd = g.previous_period_end ? time(g.previous_period_end) : 0;
      await trx.updateTable('memberships').set({
        status: prevEnd > Date.now() ? 'active' : g.previous_status,
        current_period_start: g.previous_period_start as Date | null, current_period_end: g.previous_period_end as Date | null, free_access_until: null,
      }).where('id', '=', m.id).execute();
    } else {
      await trx.updateTable('memberships').set({ free_access_until: null }).where('id', '=', m.id).execute();
    }
    await this.notifyUser(trx, m.user_id, 'membership.free_access_ended', `Your free access to ${communityName} has ended`,
      `Pay for a membership to keep your matches and autopilot running with ${communityName}.`, { membership_id: m.id });
    return true;
  }

  private requestRows(trx: Trx) {
    return trx.selectFrom('free_access_requests as r')
      .innerJoin('communities as c', 'c.id', 'r.community_id')
      .innerJoin('users as o', 'o.id', 'r.requested_by')
      .leftJoin('users as d', 'd.id', 'r.decided_by')
      .select([
        'r.id', 'r.community_id', 'r.days', 'r.max_people', 'r.include_waiting', 'r.new_joiners_until', 'r.reason', 'r.status',
        'r.decided_at', 'r.decided_by', 'r.decision_note', 'r.created_at', 'c.name as community_name', 'c.slug as community_slug',
        'o.full_name as owner_name', 'd.full_name as decided_by_name',
        sql<string>`r.created_at::text`.as('created_key'),
        sql<number>`(SELECT count(*) FROM free_access_grants g WHERE g.request_id = r.id)`.as('granted'),
        sql<number>`(SELECT count(*) FROM free_access_grants g WHERE g.request_id = r.id AND g.revoked_at IS NULL AND g.free_until > now())`.as('active'),
        sql<number>`(SELECT count(*) FROM memberships m WHERE m.community_id = r.community_id AND m.status IN ('pending_payment', 'expired'))`.as('waiting'),
      ]);
  }

  private view(r: Awaited<ReturnType<ReturnType<FreeAccessService['requestRows']>['executeTakeFirstOrThrow']>>) {
    const until = r.new_joiners_until ? new Date(r.new_joiners_until as unknown as string) : null;
    const granted = Number(r.granted);
    return {
      id: r.id,
      community: { id: r.community_id, name: r.community_name, slug: r.community_slug },
      requested_by: firstName(r.owner_name),
      days: r.days, max_people: r.max_people, include_waiting: r.include_waiting,
      new_joiners_until: until?.toISOString() ?? null,
      taking_new_joiners: r.status === 'approved' && !!until && until.getTime() > Date.now() && granted < r.max_people,
      reason: r.reason, status: r.status,
      decided_at: iso(r.decided_at), decided_by: r.decided_by ? (r.decided_by_name ? firstName(r.decided_by_name) : 'i-jobs staff') : null, decision_note: r.decision_note,
      created_at: iso(r.created_at)!,
      people: { granted, on_free_days_now: Number(r.active), waiting_to_pay: Number(r.waiting) },
    };
  }

  private async one(requestId: string) {
    const r = await this.db.asEngine((trx) => this.requestRows(trx).where('r.id', '=', requestId).executeTakeFirst());
    if (!r) throw Problem.notFound('request_not_found', 'There is no free access request here');
    return this.view(r);
  }

  private async lock(trx: Trx, requestId: string): Promise<RequestRow> {
    const r = await trx.selectFrom('free_access_requests').select(['id', 'community_id', 'days', 'max_people', 'include_waiting', 'new_joiners_until', 'created_at', 'status'])
      .where('id', '=', requestId).forUpdate().executeTakeFirst();
    if (!r) throw Problem.notFound('request_not_found', 'There is no free access request here');
    return r as RequestRow;
  }

  private async owned(userId: string, communityId: string) {
    const c = await this.db.k.selectFrom('communities').select(['id', 'status']).where('id', '=', communityId).where('owner_user_id', '=', userId).executeTakeFirst();
    if (!c) throw Problem.notFound('community_not_found', 'There is no community of yours here');
    if (c.status === 'banned') throw Problem.forbidden('community_banned', 'This community has been removed from i-jobs');
    return c;
  }

  private audit(trx: Trx, actor: string, kind: 'user' | 'staff', action: string, requestId: string, meta: object) {
    return trx.insertInto('audit_log').values({ actor_user_id: actor, actor_kind: kind, action, subject_type: 'free_access_request', subject_id: requestId, meta: JSON.stringify(meta) }).execute();
  }

  private async notifyUser(trx: Trx, userId: string, type: string, title: string, body: string, data: object) {
    const site = await trx.selectFrom('sites').select('id').where('slug', '=', this.config.IJOBS_SITE_SLUG).executeTakeFirstOrThrow();
    await trx.insertInto('notifications').values({ user_id: userId, site_id: site.id, type, title, body, data: JSON.stringify(data) }).execute();
  }
}
