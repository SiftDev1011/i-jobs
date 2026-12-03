import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { StaffPermission } from '../auth/actor';
import { randomToken, sha256Hex } from '../common/crypto';
import { Problem } from '../common/problem';
import { AppConfig, CONFIG } from '../config/config';
import { Db } from '../db/db.service';
import { MailService } from '../messaging/mail.service';

/** What each permission lets a staff member do, for emails and the invite page. */
export const PERMISSION_LABELS: Record<StaffPermission, string> = {
  communities: 'Approve, suspend and ban communities',
  moderation: 'Work the review queue (jobs, reports, appeals)',
  payouts: 'Payments and owner payouts',
  support: 'Help tickets and looking people up',
  privacy: 'Data requests (exports and deletions)',
  sources: 'Job sources and the AI budget',
  codes: 'Registration codes',
  analytics: 'Analytics',
};

const INVITE_DAYS = 7;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const firstName = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0] || null;

/** The master's team: staff members, their permissions, and invitations to join. */
@Injectable()
export class StaffService {
  constructor(
    private readonly db: Db,
    private readonly mail: MailService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  async list() {
    const [members, invites] = await Promise.all([
      this.db.k.selectFrom('staff_members as s').innerJoin('users as u', 'u.id', 's.user_id')
        .leftJoin('users as i', 'i.id', 's.invited_by')
        .select(['s.user_id', 'u.full_name', 'u.email', 's.is_master', 's.permissions', 's.created_at', 'i.full_name as invited_by_name'])
        .select((eb) => eb.selectFrom('audit_log').select(sql<Date>`max(at)`.as('at')).whereRef('actor_user_id', '=', 's.user_id').where('actor_kind', '=', 'staff').as('last_active_at'))
        .orderBy('s.is_master', 'desc').orderBy('s.created_at').execute(),
      this.db.k.selectFrom('staff_invites as v').leftJoin('users as i', 'i.id', 'v.invited_by')
        .select(['v.id', 'v.email', 'v.permissions', 'v.expires_at', 'v.created_at', 'i.full_name as invited_by_name'])
        .where('v.accepted_at', 'is', null).where('v.revoked_at', 'is', null)
        .orderBy('v.created_at', 'desc').execute(),
    ]);
    return {
      members: members.map((m) => ({
        user_id: m.user_id, name: m.full_name, email: m.email, is_master: m.is_master,
        permissions: m.permissions, joined_at: iso(m.created_at), invited_by: firstName(m.invited_by_name), last_active_at: iso(m.last_active_at),
      })),
      invites: invites.map((v) => this.inviteView(v)),
    };
  }

  /** Emails a link; whoever signs in with that address and accepts becomes staff with these permissions. */
  async invite(by: string, email: string, permissions: StaffPermission[]) {
    const address = email.trim().toLowerCase();
    const already = await this.db.k.selectFrom('staff_members as s').innerJoin('users as u', 'u.id', 's.user_id').select('s.user_id')
      .where(sql<boolean>`lower(u.email) = ${address}`).executeTakeFirst();
    if (already) throw Problem.conflict('already_staff', 'This person is already on your team');
    const token = randomToken(32);
    const invite = await this.db.asEngine(async (trx) => {
      // A new invitation replaces any earlier one still open for this address.
      await trx.updateTable('staff_invites').set({ revoked_at: sql`now()` }).where('email', '=', address).where('accepted_at', 'is', null).where('revoked_at', 'is', null).execute();
      const row = await trx.insertInto('staff_invites').values({
        email: address, permissions: [...new Set(permissions)], token_hash: sha256Hex(token), invited_by: by,
        expires_at: sql`now() + make_interval(days => ${INVITE_DAYS})`,
      }).returning(['id', 'email', 'permissions', 'expires_at', 'created_at']).executeTakeFirstOrThrow();
      await trx.insertInto('audit_log').values({ actor_user_id: by, actor_kind: 'staff', action: 'staff.invited', subject_type: 'staff_invite', subject_id: row.id, meta: JSON.stringify({ email: address, permissions }) }).execute();
      return row;
    });
    const inviter = await this.db.k.selectFrom('users').select('full_name').where('id', '=', by).executeTakeFirst();
    const link = `${this.config.PUBLIC_APP_URL}/master/invite/${token}`;
    const can = permissions.length ? permissions.map((p) => `- ${PERMISSION_LABELS[p]}`).join('\n') : '- Nothing yet: the master will choose what you can do.';
    await this.mail.send({
      to: address,
      subject: 'You’re invited to the i-jobs Master Workplace',
      text: `${firstName(inviter?.full_name) ?? 'The i-jobs master'} invited you to join the i-jobs team.\n\nYou’ll be able to:\n${can}\n\nAccept the invitation (sign in with this email address, ${address}):\n${link}\n\nThe link works for ${INVITE_DAYS} days. If you weren’t expecting this, ignore this email.`,
    });
    return this.inviteView({ ...invite, invited_by_name: inviter?.full_name ?? null });
  }

  async revokeInvite(by: string, id: string) {
    const ok = await this.db.asEngine(async (trx) => {
      const row = await trx.updateTable('staff_invites').set({ revoked_at: sql`now()` }).where('id', '=', id).where('accepted_at', 'is', null).where('revoked_at', 'is', null).returning('id').executeTakeFirst();
      if (row) await trx.insertInto('audit_log').values({ actor_user_id: by, actor_kind: 'staff', action: 'staff.invite_revoked', subject_type: 'staff_invite', subject_id: id, meta: '{}' }).execute();
      return !!row;
    });
    if (!ok) throw Problem.notFound('invite_not_found', 'There is no open invitation here');
  }

  /** What an invitation link offers, for the page that accepts it. */
  async invitePreview(token: string, userId: string) {
    const v = await this.openInvite(token);
    const me = await this.db.k.selectFrom('users').select('email').where('id', '=', userId).executeTakeFirstOrThrow();
    return {
      email: v.email,
      permissions: v.permissions,
      invited_by: firstName(v.invited_by_name),
      expires_at: iso(v.expires_at),
      email_matches: (me.email ?? '').toLowerCase() === v.email.toLowerCase(),
    };
  }

  async accept(token: string, userId: string) {
    const v = await this.openInvite(token);
    const me = await this.db.k.selectFrom('users').select(['email', 'status']).where('id', '=', userId).executeTakeFirstOrThrow();
    if ((me.email ?? '').toLowerCase() !== v.email.toLowerCase()) {
      throw Problem.forbidden('invite_email_mismatch', `This invitation is for ${v.email}. Sign in with that address to accept it.`);
    }
    await this.db.asEngine(async (trx) => {
      const claimed = await trx.updateTable('staff_invites').set({ accepted_at: sql`now()`, accepted_by: userId })
        .where('id', '=', v.id).where('accepted_at', 'is', null).where('revoked_at', 'is', null).returning('id').executeTakeFirst();
      if (!claimed) throw Problem.conflict('invite_used', 'This invitation has already been used');
      await trx.insertInto('staff_members').values({ user_id: userId, role: null, is_master: false, permissions: v.permissions, invited_by: v.invited_by })
        .onConflict((oc) => oc.column('user_id').doNothing()).execute();
      await trx.insertInto('audit_log').values({ actor_user_id: userId, actor_kind: 'staff', action: 'staff.joined', subject_type: 'user', subject_id: userId, meta: JSON.stringify({ invite_id: v.id, permissions: v.permissions }) }).execute();
    });
    return this.member(userId);
  }

  async setPermissions(by: string, userId: string, permissions: StaffPermission[]) {
    const target = await this.target(userId);
    const next = [...new Set(permissions)];
    await this.db.asEngine(async (trx) => {
      await trx.updateTable('staff_members').set({ permissions: next }).where('user_id', '=', userId).execute();
      await trx.insertInto('audit_log').values({ actor_user_id: by, actor_kind: 'staff', action: 'staff.permissions_changed', subject_type: 'user', subject_id: userId, meta: JSON.stringify({ from: target.permissions, to: next }) }).execute();
    });
    return this.member(userId);
  }

  /** Takes someone off the team. Their staff access ends with their next request. */
  async remove(by: string, userId: string) {
    await this.target(userId);
    await this.db.asEngine(async (trx) => {
      await trx.deleteFrom('staff_members').where('user_id', '=', userId).where('is_master', '=', false).execute();
      await trx.insertInto('audit_log').values({ actor_user_id: by, actor_kind: 'staff', action: 'staff.removed', subject_type: 'user', subject_id: userId, meta: '{}' }).execute();
    });
  }

  /** The activity log: everything staff did, newest first. */
  async activity(q: { cursor?: string; limit: number; actor?: string; action?: string }) {
    let query = this.db.k.selectFrom('audit_log as a').leftJoin('users as u', 'u.id', 'a.actor_user_id')
      .select(['a.id', 'a.at', 'a.action', 'a.actor_kind', 'a.actor_user_id', 'a.subject_type', 'a.subject_id', 'a.meta', 'u.full_name', 'u.email'])
      .where('a.actor_kind', '=', 'staff');
    if (q.actor) query = query.where('a.actor_user_id', '=', q.actor);
    if (q.action) query = query.where('a.action', 'like', `${q.action.replace(/[%_\\]/g, '\\$&')}%`);
    if (q.cursor) {
      const id = Number(Buffer.from(q.cursor, 'base64url').toString('utf8'));
      if (!Number.isSafeInteger(id)) throw Problem.badRequest('invalid_cursor', 'This page link is no longer valid. Start from the first page.');
      query = query.where('a.id', '<', String(id));
    }
    const rows = await query.orderBy('a.id', 'desc').limit(q.limit + 1).execute();
    const more = rows.length > q.limit;
    const items = rows.slice(0, q.limit);
    return {
      items: items.map((r) => ({
        id: String(r.id), at: iso(r.at), action: r.action,
        actor: r.actor_user_id ? { user_id: r.actor_user_id, name: r.full_name, email: r.email } : null,
        subject_type: r.subject_type, subject_id: r.subject_id, meta: r.meta ?? {},
      })),
      next_cursor: more ? Buffer.from(String(items[items.length - 1].id)).toString('base64url') : null,
    };
  }

  // ------------------------------------------------------------------ helpers

  private async openInvite(token: string) {
    const v = await this.db.k.selectFrom('staff_invites as v').leftJoin('users as i', 'i.id', 'v.invited_by')
      .select(['v.id', 'v.email', 'v.permissions', 'v.expires_at', 'v.accepted_at', 'v.revoked_at', 'v.invited_by', 'i.full_name as invited_by_name'])
      .where('v.token_hash', '=', sha256Hex(token)).executeTakeFirst();
    if (!v || v.revoked_at) throw Problem.notFound('invite_not_found', 'This invitation link doesn’t work. Ask the i-jobs master for a new one.');
    if (v.accepted_at) throw Problem.conflict('invite_used', 'This invitation has already been used');
    if (new Date(v.expires_at as unknown as string).getTime() <= Date.now()) throw Problem.notFound('invite_expired', 'This invitation has expired. Ask the i-jobs master for a new one.');
    return { ...v, permissions: v.permissions as StaffPermission[] };
  }

  private async target(userId: string) {
    const s = await this.db.k.selectFrom('staff_members').select(['user_id', 'is_master', 'permissions']).where('user_id', '=', userId).executeTakeFirst();
    if (!s) throw Problem.notFound('staff_not_found', 'This person isn’t on your team');
    if (s.is_master) throw Problem.forbidden('master_locked', 'The master’s access can’t be changed here');
    return s;
  }

  private async member(userId: string) {
    const all = await this.list();
    const m = all.members.find((x) => x.user_id === userId);
    if (!m) throw Problem.notFound('staff_not_found', 'This person isn’t on your team');
    return m;
  }

  private inviteView(v: { id: string; email: string; permissions: string[]; expires_at: unknown; created_at: unknown; invited_by_name: string | null }) {
    return { id: v.id, email: v.email, permissions: v.permissions, expires_at: iso(v.expires_at), created_at: iso(v.created_at), invited_by: firstName(v.invited_by_name) };
  }
}
