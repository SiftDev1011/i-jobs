import { randomUUID } from 'node:crypto';
import { RedisService } from '../src/redis/redis.service';
import { StorageService } from '../src/storage/storage.service';
import { flushRateLimits, signIn, startApp, TestCtx } from './helpers';

const TAG = Date.now().toString(36);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);

describe('Community spaces and the Owner Studio', () => {
  let ctx: TestCtx;
  let owner: Awaited<ReturnType<typeof signIn>>;
  let member: Awaited<ReturnType<typeof signIn>>;
  let visitor: Awaited<ReturnType<typeof signIn>>;
  let communityId: string;
  let pendingId: string;
  const slug = `space-${TAG}`;
  const jobs: Record<string, string> = {};
  const q = async (text: string, params: unknown[] = []) => (await ctx.admin.query(text, params)).rows;

  async function addJob(title: string, o: { category?: string; source?: string; community?: string; employment?: string; ageDays?: number } = {}) {
    const rawId = randomUUID();
    const source = o.source ?? 'jobicy';
    await q(`INSERT INTO raw_postings (id, source_key, external_id, payload, content_hash, status) VALUES ($1::uuid, $2, $1::text, '{}', 'x', 'extracted')`, [rawId, source]);
    const id = (await q(
      `INSERT INTO jobs (title, company_name, description, location_scope, is_remote, employment_type, category, apply_method, apply_url, primary_source_key, status, first_seen_at, expires_at, community_id)
       VALUES ($1, 'Acme', $2, 'worldwide', true, $3, $4, 'external_link', 'https://acme.example/apply', $5, 'live', now() - make_interval(days => $6), now() + interval '20 days', $7) RETURNING id`,
      [`${title} ${TAG}`, `${title} ${TAG} description, long enough to be a real job post.`, o.employment ?? 'full_time', o.category ?? 'engineering', source, o.ageDays ?? 0, o.community ?? null],
    ))[0].id as string;
    await q(`INSERT INTO job_sources (job_id, raw_posting_id, source_key, source_url, is_primary) VALUES ($1, $2, $3, $4, true)`, [id, rawId, source, `https://${source}.example/${id}`]);
    return id;
  }
  const api = () => ctx.http();
  const studio = (path: string) => `/v1/owner/communities/${communityId}${path}`;
  beforeAll(async () => {
    ctx = await startApp();
    owner = await signIn(ctx);
    member = await signIn(ctx);
    visitor = await signIn(ctx);
    await q(`INSERT INTO owner_profiles (user_id, legal_name, id_type, id_number_hash) VALUES ($1, 'Tunde Bello', 'nin', $2)`, [owner.userId, `h-${TAG}`]);
    await q(`UPDATE users SET full_name = 'Tunde Bello' WHERE id = $1`, [owner.userId]);
    communityId = (await q(
      `INSERT INTO communities (owner_user_id, name, slug, invite_code, price_kobo, platform_share_bps, status, description) VALUES ($1, $2, $3, $4, 500000, 3000, 'active', 'Remote work for designers') RETURNING id`,
      [owner.userId, `Space ${TAG}`, slug, `SPC-${TAG}`],
    ))[0].id;
    pendingId = (await q(
      `INSERT INTO communities (owner_user_id, name, slug, invite_code, price_kobo, platform_share_bps, status) VALUES ($1, $2, $3, $4, 500000, 3000, 'pending_review') RETURNING id`,
      [owner.userId, `Waiting ${TAG}`, `waiting-${TAG}`, `WAI-${TAG}`],
    ))[0].id;
    await q(`INSERT INTO memberships (user_id, community_id, status, source, current_period_start, current_period_end) VALUES ($1, $2, 'active', 'invite_code', now(), now() + interval '20 days')`, [member.userId, communityId]);
    jobs.designA = await addJob('Product Designer', { category: 'design' });
    jobs.designB = await addJob('UI Designer Contract', { category: 'design', employment: 'contract', ageDays: 1 });
    jobs.engineer = await addJob('Backend Engineer', { category: 'engineering' });
    jobs.ours = await addJob('Community Ops Lead', { category: 'operations', source: 'community_paste', community: communityId });
    jobs.finds = await addJob('Designer Finds Only', { category: 'design', source: 'himalayas' });
  });
  afterAll(() => ctx.close());
  beforeEach(() => flushRateLimits(ctx));

  it('visitors see the brand, the about and a taste of the feed, with no prices', async () => {
    const s = (await api().get(`/v1/spaces/${slug}`).expect(200)).body;
    expect(s).toMatchObject({ id: communityId, slug, name: `Space ${TAG}`, description: 'Remote work for designers', owner_first_name: 'Tunde', member_count: null, join_path: `/join/${slug}`, viewer: { role: 'visitor', membership: null }, welcome_message: null });
    expect(JSON.stringify(s)).not.toMatch(/price|kobo|amount/);
    const feed = (await api().get(`/v1/spaces/${slug}/jobs`).expect(200)).body;
    expect(feed.preview).toBe(true);
    expect(feed.next_cursor).toBeNull();
    expect(feed.items.length).toBeLessThanOrEqual(6);
    expect((await api().get(`/v1/spaces/${slug}/announcements`).expect(403)).body.code).toBe('members_only');
    expect((await api().get(`/v1/spaces/${slug}/jobs?cursor=abc`).expect(200)).body.items).toEqual([]);
    // Signed in but not a member: still a visitor.
    expect((await api().get(`/v1/spaces/${slug}`).set(visitor.auth).expect(200)).body.viewer.role).toBe('visitor');
  });

  it('a community waiting for approval is only visible to its owner', async () => {
    await api().get(`/v1/spaces/waiting-${TAG}`).expect(404);
    expect((await api().get(`/v1/spaces/waiting-${TAG}`).set(owner.auth).expect(200)).body.viewer.role).toBe('owner');
    expect((await api().post(`/v1/owner/communities/${pendingId}/announcements`).set(owner.auth).send({ title: 'Hello there', body: 'Hi' }).expect(409)).body.code).toBe('community_not_live');
  });

  it('the owner brands the space: tagline, colour, welcome and pictures', async () => {
    const b = (await api().patch(studio('/brand')).set(owner.auth).send({ tagline: 'Designers who ship', accent_color: '#0E7C66', welcome_message: 'Welcome in! Start with the pinned jobs.' }).expect(200)).body;
    expect(b).toMatchObject({ tagline: 'Designers who ship', accent_color: '#0e7c66', welcome_message: 'Welcome in! Start with the pinned jobs.', logo_url: null, space_url: expect.stringContaining(`/community/${slug}`) });
    expect((await api().patch(studio('/brand')).set(owner.auth).send({ accent_color: 'green' }).expect(400)).body.code).toBe('invalid_request');
    await api().patch(studio('/brand')).set(member.auth).send({ tagline: 'Mine now' }).expect(404);

    const storage = ctx.app.get(StorageService);
    const redis = ctx.app.get(RedisService);
    // Too big is refused before uploading; a file that isn't a picture is refused after.
    expect((await api().post(studio('/media/uploads')).set(owner.auth).send({ kind: 'logo', content_type: 'image/png', size_bytes: 3 * 1024 * 1024 }).expect(422)).body.code).toBe('file_too_big');
    const fake = (await api().post(studio('/media/uploads')).set(owner.auth).send({ kind: 'logo', content_type: 'image/png', size_bytes: 20 }).expect(201)).body;
    const keyOf = async (uploadId: string) => JSON.parse((await redis.client.get(`imgupload:${uploadId}`))!).key as string;
    storage.memory.set(await keyOf(fake.upload_id), { body: Buffer.from('<svg onload=alert(1)>'), contentType: 'image/png' });
    expect((await api().post(studio('/media')).set(owner.auth).send({ upload_id: fake.upload_id }).expect(422)).body.code).toBe('invalid_image');

    const start = (await api().post(studio('/media/uploads')).set(owner.auth).send({ kind: 'logo', content_type: 'image/png', size_bytes: PNG.length }).expect(201)).body;
    expect(start.upload_url).toMatch(/^https?:/);
    const key = await keyOf(start.upload_id);
    expect(key).toMatch(new RegExp(`^community/${communityId}/logo-.+\\.png$`));
    expect((await api().post(studio('/media')).set(owner.auth).send({ upload_id: start.upload_id }).expect(409)).body.code).toBe('upload_missing');
    storage.memory.set(key, { body: PNG, contentType: 'image/png' });
    const logo = (await api().post(studio('/media')).set(owner.auth).send({ upload_id: start.upload_id }).expect(201)).body;
    expect(logo).toMatchObject({ kind: 'logo', url: expect.stringMatching(/\/v1\/media\/[0-9a-f-]{36}$/) });
    const img = await api().get(`/v1/media/${logo.id}`).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cache-control']).toContain('immutable');
    expect(Buffer.compare(img.body, PNG)).toBe(0);

    // A new logo replaces the old one, which is removed.
    const again = (await api().post(studio('/media/uploads')).set(owner.auth).send({ kind: 'logo', content_type: 'image/png', size_bytes: PNG.length }).expect(201)).body;
    storage.memory.set(await keyOf(again.upload_id), { body: PNG, contentType: 'image/png' });
    const logo2 = (await api().post(studio('/media')).set(owner.auth).send({ upload_id: again.upload_id }).expect(201)).body;
    await api().get(`/v1/media/${logo.id}`).expect(404);
    expect(storage.memory.has(key)).toBe(false);

    const s = (await api().get(`/v1/spaces/${slug}`).expect(200)).body;
    expect(s).toMatchObject({ tagline: 'Designers who ship', brand: { accent_color: '#0e7c66', logo_url: logo2.url, cover_url: null } });
    // Removing the logo.
    expect((await api().patch(studio('/brand')).set(owner.auth).send({ remove_logo: true }).expect(200)).body.logo_url).toBeNull();
    await api().get(`/v1/media/${logo2.id}`).expect(404);
  });

  it('members get the whole feed the owner shaped, with pins first and hidden jobs gone', async () => {
    // No focus yet: every job (paywall-friendly sources only), the community's own post included.
    let feed = (await api().get(`/v1/spaces/${slug}/jobs?limit=50`).set(member.auth).expect(200)).body;
    expect(feed.preview).toBe(false);
    const ids = () => feed.items.map((j: any) => j.id);
    expect(ids()).toEqual(expect.arrayContaining([jobs.designA, jobs.designB, jobs.engineer, jobs.ours]));
    expect(ids()).not.toContain(jobs.finds);
    expect(feed.items.find((j: any) => j.id === jobs.ours).from_community).toBe(true);

    // Focus on design: engineering drops out, the community's own post stays.
    const set = (await api().put(studio('/feed')).set(owner.auth).send({ categories: ['design'], exclude_keywords: ['contract'] }).expect(200)).body;
    expect(set.focus).toMatchObject({ categories: ['design'], exclude_keywords: ['contract'] });
    await api().put(studio('/feed')).set(owner.auth).send({ categories: ['astrology'] }).expect(400);
    feed = (await api().get(`/v1/spaces/${slug}/jobs?limit=50`).set(member.auth).expect(200)).body;
    expect(ids()).toContain(jobs.designA);
    expect(ids()).toContain(jobs.ours);
    expect(ids()).not.toContain(jobs.engineer);
    expect(ids()).not.toContain(jobs.designB); // "contract" is excluded

    // Pin one with a note, hide another.
    await api().post(studio('/picks')).set(owner.auth).send({ job_id: jobs.engineer, kind: 'pinned', note: 'Great first role' }).expect(204);
    await api().post(studio('/picks')).set(owner.auth).send({ job_id: jobs.designA, kind: 'hidden' }).expect(204);
    feed = (await api().get(`/v1/spaces/${slug}/jobs?limit=50`).set(member.auth).expect(200)).body;
    expect(feed.pinned).toEqual([expect.objectContaining({ id: jobs.engineer, note: 'Great first role' })]);
    expect(ids()).not.toContain(jobs.engineer);
    expect(ids()).not.toContain(jobs.designA);
    // Searching skips the pins and searches the stream.
    const search = (await api().get(`/v1/spaces/${slug}/jobs?q=ops`).set(member.auth).expect(200)).body;
    expect(search.pinned).toEqual([]);
    expect(search.items.map((j: any) => j.id)).toEqual([jobs.ours]);
    // Visitors see pins too, within the preview.
    expect((await api().get(`/v1/spaces/${slug}/jobs`).expect(200)).body.pinned[0].id).toBe(jobs.engineer);

    const studioFeed = (await api().get(studio('/feed')).set(owner.auth).expect(200)).body;
    expect(studioFeed.pinned).toEqual([expect.objectContaining({ job_id: jobs.engineer, note: 'Great first role', live: true })]);
    expect(studioFeed.hidden).toEqual([expect.objectContaining({ job_id: jobs.designA })]);
    await api().delete(studio(`/picks/${jobs.designA}`)).set(owner.auth).expect(204);
    await api().delete(studio(`/picks/${jobs.designA}`)).set(owner.auth).expect(404);
    await api().get(studio('/feed')).set(member.auth).expect(404);

    // Paging through the whole feed.
    const p1 = (await api().get(`/v1/spaces/${slug}/jobs?limit=1`).set(member.auth).expect(200)).body;
    expect(p1.items).toHaveLength(1);
    const p2 = (await api().get(`/v1/spaces/${slug}/jobs?limit=1&cursor=${encodeURIComponent(p1.next_cursor)}`).set(member.auth).expect(200)).body;
    expect(p2.pinned).toEqual([]);
    expect(p2.items[0].id).not.toBe(p1.items[0].id);
  });

  it('announcements: members are told, see them pinned first; visitors don’t', async () => {
    const first = (await api().post(studio('/announcements')).set(owner.auth).send({ title: 'Portfolio review Friday', body: 'Bring your best case study.' }).expect(201)).body;
    const pinned = (await api().post(studio('/announcements')).set(owner.auth).send({ title: 'Read this first', body: 'How we work here.', pinned: true }).expect(201)).body;
    expect(pinned).toMatchObject({ title: 'Read this first', pinned: true, author: 'Tunde' });
    const notes = await q(`SELECT type, title, data FROM notifications WHERE user_id = $1 AND type = 'community.announcement' ORDER BY created_at`, [member.userId]);
    expect(notes).toHaveLength(2);
    expect(notes[0]).toMatchObject({ title: `Space ${TAG}: Portfolio review Friday`, data: { community_slug: slug, announcement_id: first.id } });
    expect(await q(`SELECT 1 FROM notifications WHERE user_id = $1 AND type = 'community.announcement'`, [owner.userId])).toHaveLength(0);

    const list = (await api().get(`/v1/spaces/${slug}/announcements`).set(member.auth).expect(200)).body.items;
    expect(list.map((a: any) => a.id)).toEqual([pinned.id, first.id]);
    await api().get(`/v1/spaces/${slug}/announcements`).set(visitor.auth).expect(403);

    // Pinning another unpins the first; editing and deleting.
    await api().patch(studio(`/announcements/${first.id}`)).set(owner.auth).send({ pinned: true, title: 'Portfolio review moved to Saturday' }).expect(200);
    const after = (await api().get(studio('/announcements')).set(owner.auth).expect(200)).body.items;
    expect(after.filter((a: any) => a.pinned).map((a: any) => a.id)).toEqual([first.id]);
    expect(after[0].title).toBe('Portfolio review moved to Saturday');
    await api().delete(studio(`/announcements/${pinned.id}`)).set(owner.auth).expect(204);
    await api().delete(studio(`/announcements/${pinned.id}`)).set(owner.auth).expect(404);
    await api().post(studio('/announcements')).set(member.auth).send({ title: 'Not mine', body: 'x' }).expect(404);
    expect((await api().get(`/v1/spaces/${slug}/announcements`).set(member.auth).expect(200)).body.items).toHaveLength(1);
  });

  it('members see the welcome; everyone sees their spaces in the switcher', async () => {
    const s = (await api().get(`/v1/spaces/${slug}`).set(member.auth).expect(200)).body;
    expect(s.viewer).toMatchObject({ role: 'member', membership: { status: 'active' } });
    expect(s.welcome_message).toBe('Welcome in! Start with the pinned jobs.');
    const mine = (await api().get('/v1/me/spaces').set(member.auth).expect(200)).body.items;
    expect(mine).toEqual([expect.objectContaining({ slug, role: 'member', brand: expect.objectContaining({ accent_color: '#0e7c66' }) })]);
    const owned = (await api().get('/v1/me/spaces').set(owner.auth).expect(200)).body.items.map((x: any) => [x.slug, x.role]);
    expect(owned).toEqual(expect.arrayContaining([[slug, 'owner'], [`waiting-${TAG}`, 'owner']]));
    expect((await api().get('/v1/me/spaces').set(visitor.auth).expect(200)).body.items).toEqual([]);
    // The owner's dashboard links to the space.
    expect((await api().get(`/v1/owner/communities/${communityId}`).set(owner.auth).expect(200)).body.space_url).toMatch(new RegExp(`/community/${slug}$`));
  });
});
