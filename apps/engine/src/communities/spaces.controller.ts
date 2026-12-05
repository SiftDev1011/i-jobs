import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { Actor, Auth, CurrentActor, Public, userIdOf } from '../auth/actor';
import { Problem } from '../common/problem';
import { Uuid, ZodPipe } from '../common/zod';
import { StorageService } from '../storage/storage.service';
import { SpaceService } from './space.service';
import { FREE_ACCESS_LIMITS, FreeAccessService } from './free-access.service';
import { IMAGE_TYPES, StudioService } from './studio.service';

const Slug = z.string().regex(/^[a-z0-9-]{3,40}$/i);
const FeedQuery = z.object({ q: z.string().trim().max(200).optional(), cursor: z.string().max(500).optional(), limit: z.coerce.number().int().min(1).max(50).default(20) });

const CATEGORIES = ['engineering', 'data', 'design', 'product', 'marketing', 'sales', 'customer-support', 'writing', 'operations', 'finance', 'hr', 'education', 'health', 'legal', 'ngo', 'internships', 'other'] as const;
const EMPLOYMENT = ['full_time', 'part_time', 'contract', 'freelance', 'internship', 'graduate', 'temporary'] as const;
const Word = z.string().trim().min(2).max(40);

const BrandBody = z.object({
  tagline: z.string().trim().max(120).nullable().optional(),
  accent_color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #4546C6').nullable().optional(),
  welcome_message: z.string().trim().max(2000).nullable().optional(),
  remove_logo: z.boolean().optional(),
  remove_cover: z.boolean().optional(),
}).strict();
const UploadBody = z.object({
  kind: z.enum(['logo', 'cover']),
  content_type: z.enum(Object.keys(IMAGE_TYPES) as [keyof typeof IMAGE_TYPES, ...(keyof typeof IMAGE_TYPES)[]]),
  size_bytes: z.number().int().positive(),
}).strict();
const FinishBody = z.object({ upload_id: z.string().min(5).max(100) }).strict();
const FocusBody = z.object({
  categories: z.array(z.enum(CATEGORIES)).max(17).default([]),
  keywords: z.array(Word).max(15).default([]),
  exclude_keywords: z.array(Word).max(15).default([]),
  countries: z.array(z.string().regex(/^[A-Za-z]{2}$/)).max(10).default([]),
  employment_types: z.array(z.enum(EMPLOYMENT)).max(7).default([]),
}).strict();
const PickBody = z.object({ job_id: Uuid, kind: z.enum(['pinned', 'hidden']), note: z.string().trim().max(280).nullable().optional() }).strict();
const AnnouncementBody = z.object({ title: z.string().trim().min(3).max(120), body: z.string().trim().min(1).max(4000), pinned: z.boolean().default(false) }).strict();
const FreeAccessBody = z.object({
  days: z.number().int().min(1).max(FREE_ACCESS_LIMITS.maxDays),
  max_people: z.number().int().min(1).max(FREE_ACCESS_LIMITS.maxPeople),
  include_waiting: z.boolean().default(true),
  new_joiners_until: z.iso.datetime({ offset: true }).nullable().optional(),
  reason: z.string().trim().min(3).max(1000),
}).strict();
const AnnouncementEdit = z.object({ title: z.string().trim().min(3).max(120).optional(), body: z.string().trim().min(1).max(4000).optional(), pinned: z.boolean().optional() }).strict();

/** Signed-in people get their own view of a space; partner sites and visitors get the public one. */
const viewer = (a: Actor) => (a.kind === 'user' ? a.userId : null);

/**
 * Community spaces (/community/<slug>) and the Owner Studio's brand, feed and announcement tools.
 */
@Controller()
export class SpacesController {
  constructor(
    private readonly spaces: SpaceService,
    private readonly studio: StudioService,
    private readonly storage: StorageService,
    private readonly freeAccess: FreeAccessService,
  ) {}

  // ------------------------------------------------------------------ spaces

  @Public()
  @Get('spaces/:slug')
  space(@CurrentActor() a: Actor, @Param('slug', new ZodPipe(Slug)) slug: string) {
    return this.spaces.space(slug.toLowerCase(), viewer(a));
  }

  @Public()
  @Get('spaces/:slug/jobs')
  feed(@CurrentActor() a: Actor, @Param('slug', new ZodPipe(Slug)) slug: string, @Query(new ZodPipe(FeedQuery)) q: z.infer<typeof FeedQuery>) {
    return this.spaces.feed(slug.toLowerCase(), viewer(a), q);
  }

  @Public()
  @Get('spaces/:slug/announcements')
  announcements(@CurrentActor() a: Actor, @Param('slug', new ZodPipe(Slug)) slug: string) {
    return this.spaces.announcements(slug.toLowerCase(), viewer(a));
  }

  @Auth('user')
  @Get('me/spaces')
  mine(@CurrentActor() a: Actor) {
    return this.spaces.mine(userIdOf(a));
  }

  /** Community pictures. Each upload gets a new id, so they can be cached for good. */
  @Public()
  @Get('media/:mediaId')
  async media(@Param('mediaId', new ZodPipe(Uuid)) id: string, @Res() res: Response) {
    const m = await this.spaces.media(id);
    if (!m) throw Problem.notFound('media_not_found', 'There is no picture here');
    const body = await this.storage.get(m.storage_key, 6 * 1024 * 1024);
    res.setHeader('Content-Type', m.content_type);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.end(body);
  }

  // ------------------------------------------------------------------ Owner Studio

  @Auth('user')
  @Get('owner/communities/:communityId/brand')
  brand(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string) {
    return this.studio.brand(userIdOf(a), id);
  }

  @Auth('user')
  @Patch('owner/communities/:communityId/brand')
  setBrand(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(BrandBody)) b: z.infer<typeof BrandBody>) {
    return this.studio.updateBrand(userIdOf(a), id, b);
  }

  @Auth('user')
  @Post('owner/communities/:communityId/media/uploads')
  startUpload(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(UploadBody)) b: z.infer<typeof UploadBody>) {
    return this.studio.startUpload(userIdOf(a), id, b);
  }

  @Auth('user')
  @Post('owner/communities/:communityId/media')
  finishUpload(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(FinishBody)) b: z.infer<typeof FinishBody>) {
    return this.studio.finishUpload(userIdOf(a), id, b.upload_id);
  }

  @Auth('user')
  @Get('owner/communities/:communityId/feed')
  ownerFeed(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string) {
    return this.studio.feed(userIdOf(a), id);
  }

  @Auth('user')
  @Put('owner/communities/:communityId/feed')
  setFocus(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(FocusBody)) b: z.infer<typeof FocusBody>) {
    return this.studio.setFocus(userIdOf(a), id, b);
  }

  @Auth('user')
  @Post('owner/communities/:communityId/picks')
  @HttpCode(204)
  async pick(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(PickBody)) b: z.infer<typeof PickBody>) {
    await this.studio.pick(userIdOf(a), id, b.job_id, b.kind, b.note);
  }

  @Auth('user')
  @Delete('owner/communities/:communityId/picks/:jobId')
  @HttpCode(204)
  async unpick(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string, @Param('jobId', new ZodPipe(Uuid)) jobId: string) {
    await this.studio.unpick(userIdOf(a), id, jobId);
  }

  @Auth('user')
  @Get('owner/communities/:communityId/announcements')
  ownerAnnouncements(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string) {
    return this.studio.announcements(userIdOf(a), id);
  }

  @Auth('user')
  @Post('owner/communities/:communityId/announcements')
  announce(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(AnnouncementBody)) b: z.infer<typeof AnnouncementBody>) {
    return this.studio.announce(userIdOf(a), id, b);
  }

  @Auth('user')
  @Patch('owner/communities/:communityId/announcements/:announcementId')
  editAnnouncement(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string, @Param('announcementId', new ZodPipe(Uuid)) aid: string, @Body(new ZodPipe(AnnouncementEdit)) b: z.infer<typeof AnnouncementEdit>) {
    return this.studio.editAnnouncement(userIdOf(a), id, aid, b);
  }

  @Auth('user')
  @Delete('owner/communities/:communityId/announcements/:announcementId')
  @HttpCode(204)
  async deleteAnnouncement(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string, @Param('announcementId', new ZodPipe(Uuid)) aid: string) {
    await this.studio.deleteAnnouncement(userIdOf(a), id, aid);
  }

  // ------------------------------------------------------------------ free access

  @Auth('user')
  @Get('owner/communities/:communityId/free-access')
  freeAccessRequests(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string) {
    return this.freeAccess.forOwner(userIdOf(a), id);
  }

  @Auth('user')
  @Post('owner/communities/:communityId/free-access')
  requestFreeAccess(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(FreeAccessBody)) b: z.infer<typeof FreeAccessBody>) {
    return this.freeAccess.request(userIdOf(a), id, b);
  }

  @Auth('user')
  @Delete('owner/communities/:communityId/free-access/:requestId')
  @HttpCode(204)
  async cancelFreeAccess(@CurrentActor() a: Actor, @Param('communityId', new ZodPipe(Uuid)) id: string, @Param('requestId', new ZodPipe(Uuid)) rid: string) {
    await this.freeAccess.cancel(userIdOf(a), id, rid);
  }
}
