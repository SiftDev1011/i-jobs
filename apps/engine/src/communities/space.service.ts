import { Inject, Injectable } from '@nestjs/common';
import { ExpressionBuilder, sql } from 'kysely';
import { decodeCursor, page } from '../common/cursor';
import { Problem } from '../common/problem';
import { AppConfig, CONFIG } from '../config/config';
import { Db } from '../db/db.service';
import { regionsOf } from '../ingest/places';
import { JobsService } from '../jobs/jobs.service';

export type SpaceRole = 'owner' | 'member' | 'pending' | 'visitor';

/** Membership states that open the whole space (past_due keeps access through the grace days). */
const MEMBER = ['active', 'trialing', 'past_due'];
const PENDING = ['pending_payment', 'pending_approval'];
/** Signed-out visitors and people not in the community see a taste of the feed. */
const PREVIEW = 6;
const MAX_PINNED = 12;

export interface FeedFocus {
  categories: string[];
  keywords: string[];
  exclude_keywords: string[];
  countries: string[];
  employment_types: string[];
}
export const EMPTY_FOCUS: FeedFocus = { categories: [], keywords: [], exclude_keywords: [], countries: [], employment_types: [] };

const firstName = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0] || null;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/** Words for websearch_to_tsquery: phrases in quotes, joined with "or". */
export function anyOf(words: string[]): string {
  return words.map((w) => w.replace(/["\\]/g, ' ').trim()).filter(Boolean).map((w) => (/\s/.test(w) ? `"${w}"` : w)).join(' or ');
}

/**
 * Community spaces at /community/<slug>: the branded home of each community. Members see the whole
 * job feed the owner shaped (pinned picks first, then the community's own posts and jobs matching
 * its focus) and the owner's announcements; everyone else sees the brand, the about and a taste of
 * the feed, with no prices.
 */
@Injectable()
export class SpaceService {
  constructor(
    private readonly db: Db,
    private readonly jobs: JobsService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  mediaUrl(id: string | null | undefined) {
    return id ? `${this.config.PUBLIC_API_URL}/v1/media/${id}` : null;
  }

  /** The community and how the viewer relates to it. Hidden unless live, except to its owner and members. */
  async access(slug: string, userId: string | null) {
    const c = await this.db.k.selectFrom('communities as c').innerJoin('users as o', 'o.id', 'c.owner_user_id')
      .select(['c.id', 'c.name', 'c.slug', 'c.description', 'c.status', 'c.verified_at', 'c.owner_user_id', 'c.tagline', 'c.accent_color',
        'c.welcome_message', 'c.logo_media_id', 'c.cover_media_id', 'c.invite_code', 'o.full_name as owner_name'])
      .where('c.slug', '=', slug).executeTakeFirst();
    if (!c) throw Problem.notFound('space_not_found', 'There is no community here');
    let role: SpaceRole = 'visitor';
    let membership: { id: string; status: string } | null = null;
    if (userId) {
      if (c.owner_user_id === userId) role = 'owner';
      const m = await this.db.k.selectFrom('memberships').select(['id', 'status']).where('user_id', '=', userId).where('community_id', '=', c.id).executeTakeFirst();
      if (m) {
        membership = { id: m.id, status: m.status };
        if (role !== 'owner') role = MEMBER.includes(m.status) ? 'member' : PENDING.includes(m.status) ? 'pending' : 'visitor';
      }
    }
    const inside = role === 'owner' || role === 'member';
    if (c.status === 'pending_review' && role !== 'owner') throw Problem.notFound('space_not_found', 'There is no community here');
    if (c.status === 'banned' && !inside) throw Problem.notFound('space_not_found', 'There is no community here');
    return { c, role, membership, inside };
  }

  async space(slug: string, userId: string | null) {
    const { c, role, membership, inside } = await this.access(slug, userId);
    const members = await this.db.k.selectFrom('memberships').select(sql<number>`count(*)`.as('n'))
      .where('community_id', '=', c.id).where('status', 'in', ['active', 'trialing', 'past_due']).executeTakeFirst();
    const count = Number(members?.n ?? 0);
    return {
      id: c.id, name: c.name, slug: c.slug, description: c.description, tagline: c.tagline, status: c.status,
      verified: !!c.verified_at,
      brand: { accent_color: c.accent_color, logo_url: this.mediaUrl(c.logo_media_id), cover_url: this.mediaUrl(c.cover_media_id) },
      owner_first_name: firstName(c.owner_name),
      // Small groups don't show a count, so nobody can tell who is in them.
      member_count: count >= 10 ? count : null,
      join_path: `/join/${c.slug}`,
      viewer: { role, membership },
      welcome_message: inside ? c.welcome_message : null,
    };
  }

  /** The member's spaces (and the owner's), for the switcher. */
  async mine(userId: string) {
    const rows = await this.db.k.selectFrom('communities as c')
      .leftJoin('memberships as m', (j) => j.onRef('m.community_id', '=', 'c.id').on('m.user_id', '=', userId))
      .select(['c.id', 'c.name', 'c.slug', 'c.status', 'c.tagline', 'c.accent_color', 'c.logo_media_id', 'c.owner_user_id', 'm.id as membership_id', 'm.status as membership_status'])
      .where((eb) => eb.or([
        eb('c.owner_user_id', '=', userId),
        eb.and([eb('m.id', 'is not', null), eb('m.status', 'in', [...MEMBER, ...PENDING] as never[])]),
      ]))
      .orderBy('c.name').execute();
    return {
      items: rows.filter((r) => r.owner_user_id === userId || r.status !== 'banned').map((r) => ({
        id: r.id, name: r.name, slug: r.slug, tagline: r.tagline, status: r.status,
        brand: { accent_color: r.accent_color, logo_url: this.mediaUrl(r.logo_media_id) },
        role: (r.owner_user_id === userId ? 'owner' : MEMBER.includes(r.membership_status ?? '') ? 'member' : 'pending') as SpaceRole,
        membership: r.membership_id ? { id: r.membership_id, status: r.membership_status } : null,
      })),
    };
  }

  async focus(communityId: string): Promise<FeedFocus> {
    const f = await this.db.k.selectFrom('community_feeds').selectAll().where('community_id', '=', communityId).executeTakeFirst();
    return f ? { categories: f.categories, keywords: f.keywords, exclude_keywords: f.exclude_keywords, countries: f.countries, employment_types: f.employment_types } : { ...EMPTY_FOCUS };
  }

  /**
   * The community's job feed. Members and the owner get every page: on the first page (without a
   * search) the owner's pinned picks come separately, then the stream: the community's own posts
   * and jobs matching its focus, newest first, minus anything pinned or hidden. Everyone else gets
   * the first few jobs only.
   */
  async feed(slug: string, userId: string | null, q: { q?: string; cursor?: string; limit: number }) {
    const { c, inside } = await this.access(slug, userId);
    return this.feedFor(c.id, inside, q);
  }

  async feedFor(communityId: string, inside: boolean, q: { q?: string; cursor?: string; limit: number }) {
    const focus = await this.focus(communityId);
    const limit = inside ? q.limit : PREVIEW;
    const displays = inside ? ['full'] : ['full', 'job_finds_only'];
    const first = !q.cursor;
    const after = inside ? decodeCursor(q.cursor) : null;
    if (!inside && q.cursor) return { pinned: [], items: [], next_cursor: null, preview: true, focus };

    const picks = await this.db.k.selectFrom('community_job_picks').select(['job_id', 'kind', 'note', 'created_at'])
      .where('community_id', '=', communityId).orderBy('created_at', 'desc').execute();
    const skip = picks.map((p) => p.job_id);
    const pinnedPicks = picks.filter((p) => p.kind === 'pinned').slice(0, MAX_PINNED);

    // Behind the membership only sources that allow a paywall; the free preview may also show job-finds-only sources.
    const live = () => {
      const b = this.jobs.base().select(['j.community_id']).where('j.status', '=', 'live').where('s.display', 'in', displays as never[]);
      return inside ? b.where('s.allow_paywall', '=', true) : b;
    };

    let pinned: ReturnType<JobsService['summary']>[] = [];
    if (first && !q.q?.trim() && pinnedPicks.length) {
      const rows = await live().where('j.id', 'in', pinnedPicks.map((p) => p.job_id)).execute();
      const byId = new Map(rows.map((r) => [r.id, r]));
      pinned = pinnedPicks.filter((p) => byId.has(p.job_id)).map((p) => ({ ...this.view(byId.get(p.job_id), communityId), note: p.note }));
      if (!inside) pinned = pinned.slice(0, 3);
    }

    let stream = live();
    if (skip.length) stream = stream.where('j.id', 'not in', skip);
    if (q.q?.trim()) stream = stream.where(sql<boolean>`j.search @@ websearch_to_tsquery('english', ${q.q.trim()})`);
    stream = stream.where((eb) => eb.or([eb('j.community_id', '=', communityId), this.matches(eb, focus)]));
    if (focus.exclude_keywords.length) {
      stream = stream.where((eb) => eb.or([
        eb('j.community_id', '=', communityId),
        sql<boolean>`NOT (j.search @@ websearch_to_tsquery('english', ${anyOf(focus.exclude_keywords)}))`,
      ]));
    }
    if (after) {
      stream = stream.where((eb: ExpressionBuilder<any, any>) =>
        eb.or([eb('j.first_seen_at', '<', after.at), eb.and([eb('j.first_seen_at', '=', after.at), eb('j.id', '<', after.id)])]),
      );
    }
    const take = inside ? limit : Math.max(0, limit - pinned.length);
    const rows = await stream.orderBy('j.first_seen_at', 'desc').orderBy('j.id', 'desc').limit(take + 1).execute();
    const p = page(rows, take, (r) => ({ at: new Date(r.first_seen_at as unknown as string).toISOString(), id: r.id }));
    return {
      pinned,
      items: p.items.map((r) => this.view(r, communityId)),
      next_cursor: inside ? p.next_cursor : null,
      preview: !inside,
      focus,
    };
  }

  /** Jobs matching the focus. Empty lists match everything. */
  private matches(eb: ExpressionBuilder<any, any>, f: FeedFocus) {
    const parts = [];
    if (f.categories.length) parts.push(eb('j.category', 'in', f.categories));
    if (f.employment_types.length) parts.push(eb('j.employment_type', 'in', f.employment_types));
    if (f.keywords.length) parts.push(sql<boolean>`j.search @@ websearch_to_tsquery('english', ${anyOf(f.keywords)})`);
    if (f.countries.length) {
      const codes = f.countries.map((x) => x.toUpperCase());
      const regions = [...new Set(codes.flatMap((x) => regionsOf(x)))];
      parts.push(eb.or([
        eb('j.location_scope', 'in', ['worldwide', 'unspecified']),
        sql<boolean>`j.allowed_countries && ${sql.val(codes)}::char(2)[]`,
        ...(regions.length ? [sql<boolean>`j.allowed_regions && ${sql.val(regions)}::text[]`] : []),
      ]));
    }
    return parts.length ? eb.and(parts) : sql<boolean>`true`;
  }

  private view(r: any, communityId: string) {
    return { ...this.jobs.summary(r), from_community: r.community_id === communityId, note: null as string | null };
  }

  /** Announcements, pinned first, for members and the owner. */
  async announcements(slug: string, userId: string | null, limit = 30) {
    const { c, inside } = await this.access(slug, userId);
    if (!inside) throw Problem.forbidden('members_only', 'Only members can see this community’s updates');
    return { items: await this.announcementRows(c.id, limit) };
  }

  async announcementRows(communityId: string, limit: number) {
    const rows = await this.db.k.selectFrom('community_announcements as a').leftJoin('users as u', 'u.id', 'a.created_by')
      .select(['a.id', 'a.title', 'a.body', 'a.pinned', 'a.created_at', 'a.updated_at', 'u.full_name'])
      .where('a.community_id', '=', communityId).where('a.deleted_at', 'is', null)
      .orderBy('a.pinned', 'desc').orderBy('a.created_at', 'desc').limit(limit).execute();
    return rows.map((a) => ({ id: a.id, title: a.title, body: a.body, pinned: a.pinned, author: firstName(a.full_name), created_at: iso(a.created_at), updated_at: iso(a.updated_at) }));
  }

  /** A picture, for GET /v1/media/:id. */
  async media(id: string) {
    return this.db.k.selectFrom('community_media').select(['storage_key', 'content_type']).where('id', '=', id).executeTakeFirst();
  }
}
