import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Problem } from '../common/problem';

/** What a staff member may do in the Master Workplace. The master may do everything. */
export const STAFF_PERMISSIONS = ['communities', 'moderation', 'payouts', 'support', 'privacy', 'sources', 'codes', 'analytics'] as const;
export type StaffPermission = (typeof STAFF_PERMISSIONS)[number];
export type StaffAccess = { isMaster: boolean; permissions: StaffPermission[] };

/** Who is calling. Attached to every request by the AuthGuard. */
export type Actor =
  | { kind: 'user'; siteId: string; userId: string; sessionId: string; staffRole?: string | null; staff?: StaffAccess | null }
  | { kind: 'site'; siteId: string; userId: string | null; externalUserId: string | null }
  | { kind: 'anonymous'; siteId: null; userId: null };

/**
 * - required (default): a signed-in user or a partner site
 * - public: anyone; credentials are read if present
 * - user: a signed-in user only
 * - site: a partner site key only
 * - staff: a signed-in staff member
 */
export type AuthMode = 'required' | 'public' | 'user' | 'site' | 'staff';
export const AUTH_MODE = 'ijobs:auth-mode';

export const Auth = (mode: AuthMode) => SetMetadata(AUTH_MODE, mode);
export const Public = () => Auth('public');

export const CurrentActor = createParamDecorator((_: unknown, ctx: ExecutionContext): Actor => {
  return ctx.switchToHttp().getRequest().actor;
});

/** The person the request is about. Partner sites must name their user with X-Site-User. */
export function userIdOf(actor: Actor): string {
  if (actor.kind === 'user') return actor.userId;
  if (actor.kind === 'site') {
    if (!actor.externalUserId) throw Problem.badRequest('site_user_required', 'Add X-Site-User to act for one of your users');
    if (!actor.userId) {
      throw Problem.notFound('site_user_not_linked', 'This user has not been linked yet. Call POST /partner/users first.');
    }
    return actor.userId;
  }
  throw Problem.unauthorized();
}

/** A stable key for things like Idempotency-Key scoping. */
export function actorScope(actor: Actor): string {
  if (actor.kind === 'user') return `user:${actor.userId}`;
  if (actor.kind === 'site') return `site:${actor.siteId}:${actor.externalUserId ?? '-'}`;
  return 'anonymous';
}

/** Staff-only actions: the guard has already checked the person is staff; this checks they may do this. */
export function requirePermission(actor: Actor, ...any: StaffPermission[]) {
  const staff = actor.kind === 'user' ? actor.staff : null;
  if (staff?.isMaster) return;
  if (!staff || !any.some((p) => staff.permissions.includes(p))) {
    throw Problem.forbidden('permission_required', 'You don’t have permission to do this. Ask the i-jobs master.');
  }
}

/** Only the master: staff, settings, the activity log. */
export function requireMaster(actor: Actor) {
  if (!(actor.kind === 'user' && actor.staff?.isMaster)) throw Problem.forbidden('master_only', 'Only the i-jobs master can do this');
}

export function staffOf(actor: Actor): StaffAccess {
  if (actor.kind !== 'user' || !actor.staff) throw Problem.forbidden('staff_only', 'Only i-jobs staff can do this');
  return actor.staff;
}
