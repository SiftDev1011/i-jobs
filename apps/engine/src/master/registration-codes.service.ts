import { Injectable } from '@nestjs/common';
import { Kysely, sql, Transaction } from 'kysely';
import { decodeCursor, page } from '../common/cursor';
import { Problem } from '../common/problem';
import { randomChars } from '../communities/shared';
import { Db } from '../db/db.service';
import { DB } from '../db/schema';
import { SettingsService } from './settings.service';

export type CodeStatus = 'active' | 'disabled' | 'expired' | 'used_up';

export interface NewCodes {
  /** One code with this exact text, or `count` generated codes. */
  code?: string;
  count: number;
  /** Generated codes start with this, e.g. "LAGOS" → LAGOS-7K4P9Q. */
  prefix?: string;
  label?: string;
  community_id?: string | null;
  max_uses: number;
  expires_at?: string | null;
}

type Row = {
  id: string; code: string; label: string | null; community_id: string | null; community_name: string | null;
  max_uses: number; used_count: number; expires_at: unknown; disabled_at: unknown; created_at: unknown; created_by_name: string | null;
  created_key?: string;
};

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const firstName = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0] || null;

/**
 * Registration codes. When the master switches "registration_codes_required" on, joining a community
 * needs one of these: for one community or any, used once or many times, with an optional expiry.
 * Made by the master and staff who have the "codes" permission.
 */
@Injectable()
export class RegistrationCodesService {
  constructor(private readonly db: Db, private readonly settings: SettingsService) {}

  // ------------------------------------------------------------------ making and managing

  async create(by: string, input: NewCodes) {
    if (input.community_id) {
      const c = await this.db.k.selectFrom('communities').select('id').where('id', '=', input.community_id).executeTakeFirst();
      if (!c) throw Problem.notFound('community_not_found', 'There is no community here');
    }
    if (input.expires_at && new Date(input.expires_at).getTime() <= Date.now()) {
      throw Problem.badRequest('invalid_request', 'Some fields are missing or invalid', [{ field: 'expires_at', message: 'Choose a time in the future' }]);
    }
    const prefix = (input.prefix ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'IJ';
    const base = {
      label: input.label?.trim() || null,
      community_id: input.community_id ?? null,
      max_uses: input.max_uses,
      expires_at: input.expires_at ? new Date(input.expires_at) : null,
      created_by: by,
    };
    const ids = await this.db.asEngine(async (trx) => {
      const made: string[] = [];
      if (input.code) {
        const row = await trx.insertInto('registration_codes').values({ ...base, code: input.code.trim() })
          .onConflict((oc) => oc.column('code').doNothing()).returning('id').executeTakeFirst();
        if (!row) throw Problem.conflict('code_taken', 'This code already exists. Choose another.');
        made.push(row.id);
      } else {
        // Generated codes: 6 characters from 32 (a billion possibilities); a rare clash is simply retried.
        for (let tries = 0; made.length < input.count && tries < input.count * 3 + 10; tries++) {
          const want = input.count - made.length;
          const rows = await trx.insertInto('registration_codes')
            .values(Array.from({ length: want }, () => ({ ...base, code: `${prefix}-${randomChars(6)}` })))
            .onConflict((oc) => oc.column('code').doNothing()).returning('id').execute();
          made.push(...rows.map((r) => r.id));
        }
      }
      await trx.insertInto('audit_log').values({
        actor_user_id: by, actor_kind: 'staff', action: 'registration_codes.created', subject_type: 'registration_code', subject_id: made[0] ?? null,
        meta: JSON.stringify({ count: made.length, label: base.label, community_id: base.community_id, max_uses: base.max_uses }),
      }).execute();
      return made;
    });
    const rows = await this.rows(this.db.k).where('r.id', 'in', ids).orderBy('r.code').execute();
    return { items: rows.map((r) => this.view(r as Row)) };
  }

  async list(q: { q?: string; status?: CodeStatus; community_id?: string; cursor?: string; limit: number }) {
    let query = this.rows(this.db.k);
    if (q.q?.trim()) {
      const like = `%${q.q.trim().replace(/[%_\\]/g, '\\$&')}%`;
      query = query.where((eb) => eb.or([eb('r.code', 'ilike', like), eb('r.label', 'ilike', like), eb('c.name', 'ilike', like)]));
    }
    if (q.community_id) query = query.where('r.community_id', '=', q.community_id);
    if (q.status === 'disabled') query = query.where('r.disabled_at', 'is not', null);
    else if (q.status) {
      query = query.where('r.disabled_at', 'is', null);
      if (q.status === 'expired') query = query.where('r.expires_at', '<=', sql<Date>`now()`);
      else {
        query = query.where((eb) => eb.or([eb('r.expires_at', 'is', null), eb('r.expires_at', '>', sql<Date>`now()`)]));
        query = q.status === 'used_up' ? query.whereRef('r.used_count', '>=', 'r.max_uses') : query.whereRef('r.used_count', '<', 'r.max_uses');
      }
    }
    const after = decodeCursor(q.cursor);
    // The cursor keeps the exact timestamp (microseconds), as codes made together share one.
    if (after) query = query.where(sql<boolean>`(r.created_at, r.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
    const rows = (await query.orderBy('r.created_at', 'desc').orderBy('r.id', 'desc').limit(q.limit + 1).execute()) as Row[];
    const counts = await this.db.k.selectFrom('registration_codes').select([
      sql<number>`count(*)`.as('total'),
      sql<number>`count(*) FILTER (WHERE disabled_at IS NULL AND (expires_at IS NULL OR expires_at > now()) AND used_count < max_uses)`.as('active'),
      sql<number>`coalesce(sum(used_count), 0)`.as('uses'),
    ]).executeTakeFirstOrThrow();
    const p = page(rows, q.limit, (r) => ({ at: r.created_key!, id: r.id }));
    return {
      items: p.items.map((r) => this.view(r)),
      next_cursor: p.next_cursor,
      summary: { total: Number(counts.total), active: Number(counts.active), uses: Number(counts.uses) },
    };
  }

  async setDisabled(id: string, disabled: boolean, by: string) {
    const ok = await this.db.asEngine(async (trx) => {
      const row = await trx.updateTable('registration_codes').set({ disabled_at: disabled ? sql`now()` : null }).where('id', '=', id).returning('id').executeTakeFirst();
      if (!row) return false;
      await trx.insertInto('audit_log').values({ actor_user_id: by, actor_kind: 'staff', action: disabled ? 'registration_code.disabled' : 'registration_code.enabled', subject_type: 'registration_code', subject_id: id, meta: '{}' }).execute();
      return true;
    });
    if (!ok) throw Problem.notFound('code_not_found', 'There is no code here');
    const row = (await this.rows(this.db.k).where('r.id', '=', id).executeTakeFirstOrThrow()) as Row;
    return this.view(row);
  }

  /** Who used a code (first names only) and where. */
  async uses(id: string, limit = 100) {
    const code = await this.rows(this.db.k).where('r.id', '=', id).executeTakeFirst();
    if (!code) throw Problem.notFound('code_not_found', 'There is no code here');
    const rows = await this.db.k.selectFrom('registration_code_uses as u')
      .innerJoin('users as p', 'p.id', 'u.user_id').innerJoin('communities as c', 'c.id', 'u.community_id')
      .select(['u.id', 'u.used_at', 'p.full_name', 'c.id as community_id', 'c.name as community_name'])
      .where('u.code_id', '=', id).orderBy('u.used_at', 'desc').limit(limit).execute();
    return {
      code: this.view(code as Row),
      items: rows.map((r) => ({ id: r.id, first_name: firstName(r.full_name), community: { id: r.community_id, name: r.community_name }, used_at: iso(r.used_at) })),
    };
  }

  // ------------------------------------------------------------------ joining with a code

  /** Whether joining needs a code right now (for the join page and /features). */
  required(): Promise<boolean> {
    return this.settings.get('registration_codes_required');
  }

  /**
   * Before someone joins a community: null when no code is needed (the switch is off, or they already
   * joined this community with one), otherwise the checked code's id, to `use` in the same step as the join.
   */
  async check(userId: string, communityId: string, code: string | undefined): Promise<string | null> {
    if (!(await this.required())) return null;
    const usedBefore = await this.db.k.selectFrom('registration_code_uses').select('id').where('user_id', '=', userId).where('community_id', '=', communityId).executeTakeFirst();
    if (usedBefore) return null;
    if (!code?.trim()) {
      throw Problem.unprocessable('registration_code_required', 'Enter your registration code to join', [{ field: 'registration_code', message: 'A registration code is needed to join right now' }]);
    }
    const r = await this.db.k.selectFrom('registration_codes').selectAll().where('code', '=', code.trim()).executeTakeFirst();
    const bad = (title: string, c = 'registration_code_invalid') => Problem.unprocessable(c, title, [{ field: 'registration_code', message: title }]);
    if (!r) throw bad('This registration code doesn’t exist. Check it and try again.');
    if (r.disabled_at) throw bad('This registration code has been switched off');
    if (r.expires_at && new Date(r.expires_at as unknown as string).getTime() <= Date.now()) throw bad('This registration code has expired');
    if (r.community_id && r.community_id !== communityId) throw bad('This registration code is for a different community');
    if (r.used_count >= r.max_uses) throw bad('This registration code has been used up', 'registration_code_used_up');
    return r.id;
  }

  /** Counts the use, inside the join's transaction. Throws when the last use went to someone else a moment ago. */
  async use(trx: Transaction<DB>, codeId: string, userId: string, communityId: string, membershipId: string) {
    const inserted = await trx.insertInto('registration_code_uses').values({ code_id: codeId, user_id: userId, community_id: communityId, membership_id: membershipId })
      .onConflict((oc) => oc.columns(['code_id', 'user_id', 'community_id']).doNothing()).returning('id').executeTakeFirst();
    if (!inserted) return;
    const counted = await trx.updateTable('registration_codes').set({ used_count: sql`used_count + 1` })
      .where('id', '=', codeId).where('disabled_at', 'is', null).whereRef('used_count', '<', 'max_uses')
      .where((eb) => eb.or([eb('expires_at', 'is', null), eb('expires_at', '>', sql<Date>`now()`)]))
      .returning('id').executeTakeFirst();
    if (!counted) {
      throw Problem.unprocessable('registration_code_used_up', 'This registration code has been used up', [{ field: 'registration_code', message: 'This registration code has been used up' }]);
    }
  }

  // ------------------------------------------------------------------ helpers

  private rows(k: Kysely<DB>) {
    return k.selectFrom('registration_codes as r')
      .leftJoin('communities as c', 'c.id', 'r.community_id')
      .leftJoin('users as u', 'u.id', 'r.created_by')
      .select(['r.id', 'r.code', 'r.label', 'r.community_id', 'c.name as community_name', 'r.max_uses', 'r.used_count', 'r.expires_at', 'r.disabled_at', 'r.created_at', 'u.full_name as created_by_name', sql<string>`r.created_at::text`.as('created_key')]);
  }

  view(r: Row) {
    const expired = !!r.expires_at && new Date(r.expires_at as string).getTime() <= Date.now();
    const status: CodeStatus = r.disabled_at ? 'disabled' : expired ? 'expired' : r.used_count >= r.max_uses ? 'used_up' : 'active';
    return {
      id: r.id, code: r.code, label: r.label, status,
      community: r.community_id ? { id: r.community_id, name: r.community_name } : null,
      max_uses: r.max_uses, used_count: r.used_count,
      expires_at: iso(r.expires_at), disabled_at: iso(r.disabled_at), created_at: iso(r.created_at),
      created_by: firstName(r.created_by_name),
    };
  }
}
