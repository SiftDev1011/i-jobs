import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { randomToken } from '../common/crypto';
import { Problem } from '../common/problem';
import { AppConfig, CONFIG } from '../config/config';
import { Db } from '../db/db.service';
import { RedisService } from '../redis/redis.service';
import { StorageService } from '../storage/storage.service';
import { FeedFocus, SpaceService } from './space.service';

export const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const;
export type ImageType = keyof typeof IMAGE_TYPES;
/** Logos are small; covers are wide photos. */
export const IMAGE_LIMITS = { logo: 2 * 1024 * 1024, cover: 5 * 1024 * 1024 } as const;
const UPLOAD_TTL_SECONDS = 15 * 60;
const MAX_PINNED = 12;

export interface BrandInput {
  tagline?: string | null;
  accent_color?: string | null;
  welcome_message?: string | null;
  remove_logo?: boolean;
  remove_cover?: boolean;
}

/** What a file's first bytes say it is. */
export function sniffImage(b: Buffer): ImageType | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/**
 * The Owner Studio: how a community looks (logo, cover, colour, tagline, welcome), the job feed it
 * shapes (focus, pinned and hidden jobs) and announcements to members. Only the owner can use it.
 */
@Injectable()
export class StudioService {
  private readonly logger = new Logger('Studio');

  constructor(
    private readonly db: Db,
    private readonly storage: StorageService,
    private readonly redis: RedisService,
    private readonly space: SpaceService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  private async owned(userId: string, communityId: string) {
    const c = await this.db.k.selectFrom('communities').selectAll().where('id', '=', communityId).where('owner_user_id', '=', userId).executeTakeFirst();
    if (!c) throw Problem.notFound('community_not_found', 'There is no community of yours here');
    if (c.status === 'banned') throw Problem.forbidden('community_banned', 'This community has been removed from i-jobs');
    return c;
  }

  private audit(trx: any, userId: string, communityId: string, action: string, meta: object = {}) {
    return trx.insertInto('audit_log').values({ actor_user_id: userId, actor_kind: 'user', action, subject_type: 'community', subject_id: communityId, meta: JSON.stringify(meta) }).execute();
  }

  // ------------------------------------------------------------------ brand

  async brand(userId: string, communityId: string) {
    const c = await this.owned(userId, communityId);
    return {
      name: c.name, slug: c.slug, description: c.description, tagline: c.tagline, accent_color: c.accent_color, welcome_message: c.welcome_message,
      logo_url: this.space.mediaUrl(c.logo_media_id), cover_url: this.space.mediaUrl(c.cover_media_id),
      space_url: `${this.config.PUBLIC_APP_URL}/community/${c.slug}`,
      image_limits: { logo_bytes: IMAGE_LIMITS.logo, cover_bytes: IMAGE_LIMITS.cover, types: Object.keys(IMAGE_TYPES) },
    };
  }

  async updateBrand(userId: string, communityId: string, b: BrandInput) {
    const c = await this.owned(userId, communityId);
    const drop: { id: string; key: string }[] = [];
    await this.db.asEngine(async (trx) => {
      await trx.updateTable('communities').set({
        ...(b.tagline !== undefined ? { tagline: b.tagline?.trim() || null } : {}),
        ...(b.accent_color !== undefined ? { accent_color: b.accent_color?.toLowerCase() || null } : {}),
        ...(b.welcome_message !== undefined ? { welcome_message: b.welcome_message?.trim() || null } : {}),
        ...(b.remove_logo ? { logo_media_id: null } : {}),
        ...(b.remove_cover ? { cover_media_id: null } : {}),
      }).where('id', '=', communityId).execute();
      for (const [flag, id] of [[b.remove_logo, c.logo_media_id], [b.remove_cover, c.cover_media_id]] as const) {
        if (flag && id) {
          const m = await trx.deleteFrom('community_media').where('id', '=', id).returning(['id', 'storage_key']).executeTakeFirst();
          if (m) drop.push({ id: m.id, key: m.storage_key });
        }
      }
      await this.audit(trx, userId, communityId, 'community.brand_changed', { fields: Object.keys(b) });
    });
    await this.forget(drop);
    return this.brand(userId, communityId);
  }

  /** A signed link for the browser to upload a logo or cover picture straight to storage. */
  async startUpload(userId: string, communityId: string, f: { kind: 'logo' | 'cover'; content_type: ImageType; size_bytes: number }) {
    await this.owned(userId, communityId);
    if (f.size_bytes > IMAGE_LIMITS[f.kind]) {
      throw Problem.unprocessable('file_too_big', `The ${f.kind === 'logo' ? 'logo' : 'cover picture'} must be ${IMAGE_LIMITS[f.kind] / 1024 / 1024} MB or smaller`);
    }
    const key = `community/${communityId}/${f.kind}-${randomUUID()}.${IMAGE_TYPES[f.content_type]}`;
    const uploadId = `img_${randomToken(16)}`;
    const url = await this.storage.uploadUrl(key, f.content_type, f.size_bytes);
    await this.redis.client.set(`imgupload:${uploadId}`, JSON.stringify({ userId, communityId, key, kind: f.kind, contentType: f.content_type }), 'EX', UPLOAD_TTL_SECONDS);
    return { upload_id: uploadId, upload_url: url, expires_at: new Date(Date.now() + UPLOAD_TTL_SECONDS * 1000).toISOString() };
  }

  /** After the upload: checks the file really is that picture, then uses it straight away. */
  async finishUpload(userId: string, communityId: string, uploadId: string) {
    const c = await this.owned(userId, communityId);
    const raw = await this.redis.client.get(`imgupload:${uploadId}`);
    const up = raw ? (JSON.parse(raw) as { userId: string; communityId: string; key: string; kind: 'logo' | 'cover'; contentType: ImageType }) : null;
    if (!up || up.userId !== userId || up.communityId !== communityId) throw Problem.notFound('upload_not_found', 'This upload has expired. Choose the picture again.');
    const stored = await this.storage.stat(up.key);
    if (!stored) throw Problem.conflict('upload_missing', 'The picture has not finished uploading yet');
    const bad = async (title: string) => {
      await this.storage.delete(up.key).catch(() => undefined);
      return Problem.unprocessable('invalid_image', title);
    };
    if (stored.size > IMAGE_LIMITS[up.kind]) throw await bad(`The picture must be ${IMAGE_LIMITS[up.kind] / 1024 / 1024} MB or smaller`);
    const head = await this.storage.get(up.key, IMAGE_LIMITS[up.kind] + 1);
    const kind = sniffImage(head);
    if (!kind) throw await bad('That file isn’t a PNG, JPEG or WebP picture');
    const old = up.kind === 'logo' ? c.logo_media_id : c.cover_media_id;
    const drop: { id: string; key: string }[] = [];
    const media = await this.db.asEngine(async (trx) => {
      const m = await trx.insertInto('community_media').values({
        community_id: communityId, kind: up.kind, storage_key: up.key, content_type: kind, size_bytes: stored.size, uploaded_by: userId,
      }).returning(['id']).executeTakeFirstOrThrow();
      await trx.updateTable('communities').set(up.kind === 'logo' ? { logo_media_id: m.id } : { cover_media_id: m.id }).where('id', '=', communityId).execute();
      if (old) {
        const gone = await trx.deleteFrom('community_media').where('id', '=', old).returning(['id', 'storage_key']).executeTakeFirst();
        if (gone) drop.push({ id: gone.id, key: gone.storage_key });
      }
      await this.audit(trx, userId, communityId, `community.${up.kind}_changed`);
      return m;
    });
    await this.redis.client.del(`imgupload:${uploadId}`);
    await this.forget(drop);
    return { id: media.id, kind: up.kind, url: this.space.mediaUrl(media.id) };
  }

  /** Old pictures are removed from storage once nothing uses them. */
  private async forget(items: { key: string }[]) {
    for (const m of items) await this.storage.delete(m.key).catch((e) => this.logger.warn(`couldn't delete ${m.key}: ${(e as Error).message}`));
  }

  // ------------------------------------------------------------------ the job feed

  async feed(userId: string, communityId: string) {
    const c = await this.owned(userId, communityId);
    const [focus, picks, preview] = await Promise.all([
      this.space.focus(communityId),
      this.db.k.selectFrom('community_job_picks as p').innerJoin('jobs as j', 'j.id', 'p.job_id')
        .select(['p.job_id', 'p.kind', 'p.note', 'p.created_at', 'j.title', 'j.company_name', 'j.status'])
        .where('p.community_id', '=', communityId).orderBy('p.created_at', 'desc').execute(),
      this.space.feedFor(communityId, true, { limit: 30 }),
    ]);
    return {
      slug: c.slug,
      focus,
      pinned: picks.filter((p) => p.kind === 'pinned').map((p) => ({ job_id: p.job_id, title: p.title, company_name: p.company_name, note: p.note, live: p.status === 'live', created_at: iso(p.created_at) })),
      hidden: picks.filter((p) => p.kind === 'hidden').map((p) => ({ job_id: p.job_id, title: p.title, company_name: p.company_name, live: p.status === 'live', created_at: iso(p.created_at) })),
      preview: { pinned: preview.pinned, items: preview.items, next_cursor: preview.next_cursor },
      max_pinned: MAX_PINNED,
    };
  }

  async setFocus(userId: string, communityId: string, f: FeedFocus) {
    await this.owned(userId, communityId);
    const clean = (xs: string[], n: number) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))].slice(0, n);
    const v = {
      categories: clean(f.categories, 17), keywords: clean(f.keywords.map((k) => k.toLowerCase()), 15),
      exclude_keywords: clean(f.exclude_keywords.map((k) => k.toLowerCase()), 15),
      countries: clean(f.countries.map((x) => x.toUpperCase()), 10), employment_types: clean(f.employment_types, 7),
    };
    await this.db.asEngine(async (trx) => {
      await trx.insertInto('community_feeds').values({ community_id: communityId, ...v, updated_by: userId })
        .onConflict((oc) => oc.column('community_id').doUpdateSet({ ...v, updated_by: userId, updated_at: sql`now()` })).execute();
      await this.audit(trx, userId, communityId, 'community.feed_changed', v);
    });
    return this.feed(userId, communityId);
  }

  async pick(userId: string, communityId: string, jobId: string, kind: 'pinned' | 'hidden', note?: string | null) {
    await this.owned(userId, communityId);
    const job = await this.db.k.selectFrom('jobs').select(['id', 'status']).where('id', '=', jobId).executeTakeFirst();
    if (!job || job.status !== 'live') throw Problem.notFound('job_not_found', 'There is no live job here');
    if (kind === 'pinned') {
      const n = await this.db.k.selectFrom('community_job_picks').select(sql<number>`count(*)`.as('n'))
        .where('community_id', '=', communityId).where('kind', '=', 'pinned').where('job_id', '<>', jobId).executeTakeFirst();
      if (Number(n?.n ?? 0) >= MAX_PINNED) throw Problem.conflict('too_many_pinned', `You can pin up to ${MAX_PINNED} jobs. Unpin one first.`);
    }
    const values = { kind, note: kind === 'pinned' ? note?.trim() || null : null, created_by: userId };
    await this.db.asEngine(async (trx) => {
      await trx.insertInto('community_job_picks').values({ community_id: communityId, job_id: jobId, ...values })
        .onConflict((oc) => oc.columns(['community_id', 'job_id']).doUpdateSet({ ...values, created_at: sql`now()` })).execute();
      await this.audit(trx, userId, communityId, `community.job_${kind}`, { job_id: jobId });
    });
  }

  async unpick(userId: string, communityId: string, jobId: string) {
    await this.owned(userId, communityId);
    const r = await this.db.asEngine((trx) => trx.deleteFrom('community_job_picks').where('community_id', '=', communityId).where('job_id', '=', jobId).executeTakeFirst());
    if (!Number(r.numDeletedRows)) throw Problem.notFound('pick_not_found', 'This job isn’t pinned or hidden');
  }

  // ------------------------------------------------------------------ announcements

  async announcements(userId: string, communityId: string) {
    await this.owned(userId, communityId);
    return { items: await this.space.announcementRows(communityId, 100) };
  }

  /** Posts an update; members (paying, on a free week, or in their grace days) get an in-app notice. */
  async announce(userId: string, communityId: string, a: { title: string; body: string; pinned: boolean }) {
    const c = await this.owned(userId, communityId);
    if (c.status !== 'active') throw Problem.conflict('community_not_live', 'You can post updates once your community is live');
    const recent = await this.db.k.selectFrom('community_announcements').select(sql<number>`count(*)`.as('n'))
      .where('community_id', '=', communityId).where('created_at', '>', sql<Date>`now() - interval '1 day'`).executeTakeFirst();
    if (Number(recent?.n ?? 0) >= 10) throw Problem.conflict('too_many_updates', 'You’ve posted 10 updates today. Try again tomorrow.');
    const id = await this.db.asEngine(async (trx) => {
      if (a.pinned) await trx.updateTable('community_announcements').set({ pinned: false }).where('community_id', '=', communityId).where('pinned', '=', true).execute();
      const row = await trx.insertInto('community_announcements').values({ community_id: communityId, title: a.title.trim(), body: a.body.trim(), pinned: a.pinned, created_by: userId })
        .returning('id').executeTakeFirstOrThrow();
      const site = await trx.selectFrom('sites').select('id').where('slug', '=', this.config.IJOBS_SITE_SLUG).executeTakeFirstOrThrow();
      await sql`
        INSERT INTO notifications (user_id, site_id, type, title, body, data)
        SELECT m.user_id, ${site.id}, 'community.announcement', ${`${c.name}: ${a.title.trim()}`.slice(0, 200)}, ${a.body.trim().slice(0, 280)},
               ${JSON.stringify({ community_slug: c.slug, announcement_id: row.id })}::jsonb
          FROM memberships m
         WHERE m.community_id = ${communityId} AND m.status IN ('active', 'trialing', 'past_due') AND m.user_id <> ${userId}`.execute(trx);
      await this.audit(trx, userId, communityId, 'community.announced', { announcement_id: row.id });
      return row.id;
    });
    return (await this.space.announcementRows(communityId, 100)).find((x) => x.id === id)!;
  }

  async editAnnouncement(userId: string, communityId: string, id: string, a: { title?: string; body?: string; pinned?: boolean }) {
    await this.owned(userId, communityId);
    await this.db.asEngine(async (trx) => {
      if (a.pinned) await trx.updateTable('community_announcements').set({ pinned: false }).where('community_id', '=', communityId).where('id', '<>', id).where('pinned', '=', true).execute();
      const r = await trx.updateTable('community_announcements').set({
        ...(a.title !== undefined ? { title: a.title.trim() } : {}),
        ...(a.body !== undefined ? { body: a.body.trim() } : {}),
        ...(a.pinned !== undefined ? { pinned: a.pinned } : {}),
      }).where('id', '=', id).where('community_id', '=', communityId).where('deleted_at', 'is', null).executeTakeFirst();
      if (!Number(r.numUpdatedRows)) throw Problem.notFound('announcement_not_found', 'There is no update here');
    });
    return (await this.space.announcementRows(communityId, 100)).find((x) => x.id === id)!;
  }

  async deleteAnnouncement(userId: string, communityId: string, id: string) {
    await this.owned(userId, communityId);
    const r = await this.db.asEngine((trx) => trx.updateTable('community_announcements').set({ deleted_at: sql`now()`, pinned: false })
      .where('id', '=', id).where('community_id', '=', communityId).where('deleted_at', 'is', null).executeTakeFirst());
    if (!Number(r.numUpdatedRows)) throw Problem.notFound('announcement_not_found', 'There is no update here');
  }
}
