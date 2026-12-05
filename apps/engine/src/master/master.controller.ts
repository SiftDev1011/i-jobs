import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { Actor, Auth, CurrentActor, requireMaster, requirePermission, STAFF_PERMISSIONS, staffOf, userIdOf } from '../auth/actor';
import { Uuid, ZodPipe } from '../common/zod';
import { FreeAccessService } from '../communities/free-access.service';
import { AnalyticsService, Range } from './analytics.service';
import { DirectoryService } from './directory.service';
import { RegistrationCodesService } from './registration-codes.service';
import { SettingsService } from './settings.service';
import { PERMISSION_LABELS, StaffService } from './staff.service';

const Permissions = z.array(z.enum(STAFF_PERMISSIONS)).max(STAFF_PERMISSIONS.length);
const limit = z.coerce.number().int().min(1).max(200).default(50);
const Token = z.string().min(20).max(100).regex(/^[A-Za-z0-9_-]+$/);

const OverviewQuery = z.object({ range: z.enum(['7', '30', '90', '365']).default('30') });
const InviteBody = z.object({ email: z.email().max(254), permissions: Permissions }).strict();
const PermissionsBody = z.object({ permissions: Permissions }).strict();
const SettingBody = z.object({ value: z.unknown() }).strict();
const CodesQuery = z.object({
  q: z.string().max(80).optional(),
  status: z.enum(['active', 'disabled', 'expired', 'used_up']).optional(),
  community_id: Uuid.optional(),
  cursor: z.string().max(300).optional(),
  limit,
});
const NewCodesBody = z.object({
  code: z.string().trim().min(4).max(40).regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers and dashes').optional(),
  count: z.number().int().min(1).max(500).default(1),
  prefix: z.string().trim().max(12).regex(/^[A-Za-z0-9]*$/, 'Use letters and numbers').optional(),
  label: z.string().trim().max(120).optional(),
  community_id: Uuid.nullable().optional(),
  max_uses: z.number().int().min(1).max(100000).default(1),
  expires_at: z.iso.datetime({ offset: true }).nullable().optional(),
}).strict().refine((b) => !b.code || b.count === 1, { message: 'Choose one exact code, or a number of codes to generate', path: ['count'] });
const ActivityQuery = z.object({ cursor: z.string().max(100).optional(), limit, actor: Uuid.optional(), action: z.string().max(60).optional() });
const CommunitiesQuery = z.object({ q: z.string().max(80).optional(), status: z.enum(['active', 'banned', 'pending_review', 'suspended']).optional(), cursor: z.string().max(300).optional(), limit });
const PeopleQuery = z.object({ q: z.string().trim().min(2).max(120), limit: z.coerce.number().int().min(1).max(50).default(20) });
const PaymentsQuery = z.object({
  status: z.enum(['failed', 'pending', 'refunded', 'reversed', 'succeeded']).optional(),
  purpose: z.enum(['membership', 'code_batch']).optional(),
  q: z.string().max(120).optional(),
  cursor: z.string().max(300).optional(),
  limit,
});

const FreeAccessQuery = z.object({ status: z.enum(['pending', 'approved', 'rejected', 'cancelled', 'revoked']).optional(), cursor: z.string().max(300).optional(), limit });
const ApproveBody = z.object({ note: z.string().trim().max(1000).nullable().optional() }).strict();
const NoteBody = z.object({ note: z.string().trim().min(3, 'Say why, in a few words').max(1000) }).strict();

/**
 * The Master Workplace: the i-jobs master and staff. Every route needs a staff member; each checks the
 * permission it needs (the master can do everything). Managing staff, settings and the activity log
 * is for the master only. Accepting an invitation needs only a signed-in user.
 */
@Auth('staff')
@Controller('master')
export class MasterController {
  constructor(
    private readonly staff: StaffService,
    private readonly settings: SettingsService,
    private readonly codes: RegistrationCodesService,
    private readonly analytics: AnalyticsService,
    private readonly directory: DirectoryService,
    private readonly freeAccess: FreeAccessService,
  ) {}

  /** Who is signed in to the Master Workplace and what they can open. */
  @Get('me')
  me(@CurrentActor() a: Actor) {
    const s = staffOf(a);
    return { user_id: userIdOf(a), is_master: s.isMaster, permissions: s.isMaster ? [...STAFF_PERMISSIONS] : s.permissions, all_permissions: PERMISSION_LABELS };
  }

  // ------------------------------------------------------------------ analytics

  @Get('overview')
  overview(@CurrentActor() a: Actor, @Query(new ZodPipe(OverviewQuery)) q: z.infer<typeof OverviewQuery>) {
    requirePermission(a, 'analytics');
    return this.analytics.overview(Number(q.range) as Range);
  }

  // ------------------------------------------------------------------ staff (master only)

  @Get('staff')
  listStaff(@CurrentActor() a: Actor) {
    requireMaster(a);
    return this.staff.list();
  }

  @Post('staff/invites')
  invite(@CurrentActor() a: Actor, @Body(new ZodPipe(InviteBody)) b: z.infer<typeof InviteBody>) {
    requireMaster(a);
    return this.staff.invite(userIdOf(a), b.email, b.permissions);
  }

  @Delete('staff/invites/:inviteId')
  @HttpCode(204)
  async revokeInvite(@CurrentActor() a: Actor, @Param('inviteId', new ZodPipe(Uuid)) id: string) {
    requireMaster(a);
    await this.staff.revokeInvite(userIdOf(a), id);
  }

  @Put('staff/:userId')
  setPermissions(@CurrentActor() a: Actor, @Param('userId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(PermissionsBody)) b: z.infer<typeof PermissionsBody>) {
    requireMaster(a);
    return this.staff.setPermissions(userIdOf(a), id, b.permissions);
  }

  @Delete('staff/:userId')
  @HttpCode(204)
  async removeStaff(@CurrentActor() a: Actor, @Param('userId', new ZodPipe(Uuid)) id: string) {
    requireMaster(a);
    await this.staff.remove(userIdOf(a), id);
  }

  @Get('activity')
  activity(@CurrentActor() a: Actor, @Query(new ZodPipe(ActivityQuery)) q: z.infer<typeof ActivityQuery>) {
    requireMaster(a);
    return this.staff.activity(q);
  }

  // ------------------------------------------------------------------ invitations (any signed-in user)

  @Auth('user')
  @Get('invites/:token')
  invitePreview(@CurrentActor() a: Actor, @Param('token', new ZodPipe(Token)) token: string) {
    return this.staff.invitePreview(token, userIdOf(a));
  }

  @Auth('user')
  @Post('invites/:token/accept')
  @HttpCode(200)
  accept(@CurrentActor() a: Actor, @Param('token', new ZodPipe(Token)) token: string) {
    return this.staff.accept(token, userIdOf(a));
  }

  // ------------------------------------------------------------------ settings

  /** Every staff member can see the switches; only the master changes them. */
  @Get('settings')
  allSettings() {
    return this.settings.all();
  }

  @Put('settings/:key')
  setSetting(@CurrentActor() a: Actor, @Param('key', new ZodPipe(z.string().max(60))) key: string, @Body(new ZodPipe(SettingBody)) b: z.infer<typeof SettingBody>) {
    requireMaster(a);
    return this.settings.set(key, b.value, userIdOf(a));
  }

  // ------------------------------------------------------------------ registration codes

  @Get('codes')
  listCodes(@CurrentActor() a: Actor, @Query(new ZodPipe(CodesQuery)) q: z.infer<typeof CodesQuery>) {
    requirePermission(a, 'codes');
    return this.codes.list(q);
  }

  @Post('codes')
  createCodes(@CurrentActor() a: Actor, @Body(new ZodPipe(NewCodesBody)) b: z.infer<typeof NewCodesBody>) {
    requirePermission(a, 'codes');
    return this.codes.create(userIdOf(a), b);
  }

  @Get('codes/:codeId/uses')
  codeUses(@CurrentActor() a: Actor, @Param('codeId', new ZodPipe(Uuid)) id: string) {
    requirePermission(a, 'codes');
    return this.codes.uses(id);
  }

  @Post('codes/:codeId/disable')
  @HttpCode(200)
  disableCode(@CurrentActor() a: Actor, @Param('codeId', new ZodPipe(Uuid)) id: string) {
    requirePermission(a, 'codes');
    return this.codes.setDisabled(id, true, userIdOf(a));
  }

  @Post('codes/:codeId/enable')
  @HttpCode(200)
  enableCode(@CurrentActor() a: Actor, @Param('codeId', new ZodPipe(Uuid)) id: string) {
    requirePermission(a, 'codes');
    return this.codes.setDisabled(id, false, userIdOf(a));
  }

  // ------------------------------------------------------------------ free access (owners ask, staff decide)

  @Get('free-access')
  freeAccessList(@CurrentActor() a: Actor, @Query(new ZodPipe(FreeAccessQuery)) q: z.infer<typeof FreeAccessQuery>) {
    requirePermission(a, 'communities');
    return this.freeAccess.list(q);
  }

  @Get('free-access/:requestId')
  freeAccessDetail(@CurrentActor() a: Actor, @Param('requestId', new ZodPipe(Uuid)) id: string) {
    requirePermission(a, 'communities');
    return this.freeAccess.detail(id);
  }

  @Post('free-access/:requestId/approve')
  @HttpCode(200)
  approveFreeAccess(@CurrentActor() a: Actor, @Param('requestId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(ApproveBody)) b: z.infer<typeof ApproveBody>) {
    requirePermission(a, 'communities');
    return this.freeAccess.approve(id, userIdOf(a), b.note);
  }

  @Post('free-access/:requestId/reject')
  @HttpCode(200)
  rejectFreeAccess(@CurrentActor() a: Actor, @Param('requestId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(NoteBody)) b: z.infer<typeof NoteBody>) {
    requirePermission(a, 'communities');
    return this.freeAccess.reject(id, userIdOf(a), b.note);
  }

  @Post('free-access/:requestId/revoke')
  @HttpCode(200)
  revokeFreeAccess(@CurrentActor() a: Actor, @Param('requestId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(NoteBody)) b: z.infer<typeof NoteBody>) {
    requirePermission(a, 'communities');
    return this.freeAccess.revokeRequest(id, userIdOf(a), b.note);
  }

  @Post('free-access/grants/:grantId/revoke')
  @HttpCode(200)
  revokeFreeAccessGrant(@CurrentActor() a: Actor, @Param('grantId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(NoteBody)) b: z.infer<typeof NoteBody>) {
    requirePermission(a, 'communities');
    return this.freeAccess.revokeGrant(id, userIdOf(a), b.note);
  }

  // ------------------------------------------------------------------ lists

  @Get('communities')
  communities(@CurrentActor() a: Actor, @Query(new ZodPipe(CommunitiesQuery)) q: z.infer<typeof CommunitiesQuery>) {
    requirePermission(a, 'communities', 'moderation', 'payouts', 'codes');
    return this.directory.communities(q);
  }

  @Get('communities/:communityId')
  community(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string) {
    requirePermission(a, 'communities', 'moderation', 'payouts');
    return this.directory.community(id);
  }

  @Get('people')
  people(@CurrentActor() a: Actor, @Query(new ZodPipe(PeopleQuery)) q: z.infer<typeof PeopleQuery>) {
    requirePermission(a, 'support', 'privacy');
    return this.directory.people(q);
  }

  @Get('payments')
  payments(@CurrentActor() a: Actor, @Query(new ZodPipe(PaymentsQuery)) q: z.infer<typeof PaymentsQuery>) {
    requirePermission(a, 'payouts');
    return this.directory.payments(q);
  }
}
