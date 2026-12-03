import { flushRateLimits, signIn, startApp, TestCtx, uniqueEmail } from './helpers';

const TAG = Date.now().toString(36);

describe('Master Workplace', () => {
  let ctx: TestCtx;
  let master: Awaited<ReturnType<typeof signIn>>;
  let owner: Awaited<ReturnType<typeof signIn>>;
  let communityA: { id: string; code: string };
  let communityB: { id: string; code: string };
  const q = async (text: string, params: unknown[] = []) => (await ctx.admin.query(text, params)).rows;
  const community = async (name: string) => {
    const code = `${name.slice(0, 3).toUpperCase()}-${TAG}`;
    const id = (await q(
      `INSERT INTO communities (owner_user_id, name, slug, invite_code, price_kobo, platform_share_bps, status) VALUES ($1, $2, $3, $4, 500000, 3000, 'active') RETURNING id`,
      [owner.userId, `${name} ${TAG}`, `${name.toLowerCase()}-${TAG}`, code],
    ))[0].id;
    return { id, code };
  };

  beforeAll(async () => {
    ctx = await startApp();
    master = await signIn(ctx);
    owner = await signIn(ctx);
    await q(`INSERT INTO owner_profiles (user_id, legal_name, id_type, id_number_hash) VALUES ($1, 'Kemi Ade', 'nin', $2)`, [owner.userId, `h-${TAG}-${owner.userId}`]);
    // The old way of adding an admin still works: the role becomes master with every permission.
    await q(`INSERT INTO staff_members (user_id, role) VALUES ($1, 'admin')`, [master.userId]);
    communityA = await community('Alpha');
    communityB = await community('Bravo');
  });
  afterAll(async () => {
    await q(`UPDATE platform_settings SET value = 'false' WHERE key = 'registration_codes_required'`);
    await ctx.close();
  });
  beforeEach(() => flushRateLimits(ctx));

  it('an admin added the old way is the master, and /me says so', async () => {
    expect((await ctx.http().get('/v1/me').set(master.auth).expect(200)).body.staff).toEqual({
      is_master: true, permissions: ['communities', 'moderation', 'payouts', 'support', 'privacy', 'sources', 'codes', 'analytics'],
    });
    expect((await ctx.http().get('/v1/me').set(owner.auth).expect(200)).body.staff).toBeNull();
    expect((await ctx.http().get('/v1/master/me').set(master.auth).expect(200)).body).toMatchObject({ is_master: true, all_permissions: { codes: 'Registration codes' } });
    expect((await ctx.http().get('/v1/master/me').set(owner.auth).expect(403)).body.code).toBe('staff_only');
    // Old roles map to permissions too.
    const mod = await signIn(ctx);
    await q(`INSERT INTO staff_members (user_id, role) VALUES ($1, 'moderator')`, [mod.userId]);
    expect((await ctx.http().get('/v1/master/me').set(mod.auth).expect(200)).body).toMatchObject({ is_master: false, permissions: ['communities', 'moderation', 'support'] });
    expect((await ctx.http().get('/v1/admin/payouts').set(mod.auth).expect(403)).body.code).toBe('permission_required');
    await ctx.http().get('/v1/admin/moderation').set(mod.auth).expect(200);
  });

  let staffer: Awaited<ReturnType<typeof signIn>>;

  it('the master invites a staff member, who accepts with the invited email only', async () => {
    const email = uniqueEmail('staff');
    const invite = await ctx.http().post('/v1/master/staff/invites').set(master.auth).send({ email, permissions: ['codes'] }).expect(201);
    expect(invite.body).toMatchObject({ email, permissions: ['codes'] });
    const mail = ctx.mail.outbox.at(-1)!;
    expect(mail).toMatchObject({ to: email, subject: 'You’re invited to the i-jobs Master Workplace' });
    expect(mail.text).toContain('- Registration codes');
    const token = mail.text.match(/\/master\/invite\/([A-Za-z0-9_-]+)/)![1];

    // Someone else with the link can't use it.
    const stranger = await signIn(ctx);
    expect((await ctx.http().get(`/v1/master/invites/${token}`).set(stranger.auth).expect(200)).body).toMatchObject({ email, email_matches: false, permissions: ['codes'] });
    expect((await ctx.http().post(`/v1/master/invites/${token}/accept`).set(stranger.auth).expect(403)).body.code).toBe('invite_email_mismatch');
    // Only the master manages staff.
    expect((await ctx.http().post('/v1/master/staff/invites').set(stranger.auth).send({ email: uniqueEmail(), permissions: [] }).expect(403)).body.code).toBe('staff_only');

    staffer = await signIn(ctx, email);
    expect((await ctx.http().post(`/v1/master/invites/${token}/accept`).set(staffer.auth).expect(200)).body).toMatchObject({ user_id: staffer.userId, is_master: false, permissions: ['codes'], invited_by: null });
    expect((await ctx.http().post(`/v1/master/invites/${token}/accept`).set(staffer.auth).expect(409)).body.code).toBe('invite_used');
    expect((await ctx.http().post('/v1/master/staff/invites').set(master.auth).send({ email, permissions: [] }).expect(409)).body.code).toBe('already_staff');

    // What they can and can't open.
    await ctx.http().get('/v1/master/codes').set(staffer.auth).expect(200);
    expect((await ctx.http().get('/v1/master/overview').set(staffer.auth).expect(403)).body.code).toBe('permission_required');
    expect((await ctx.http().get('/v1/master/staff').set(staffer.auth).expect(403)).body.code).toBe('master_only');
    expect((await ctx.http().put('/v1/master/settings/registration_codes_required').set(staffer.auth).send({ value: true }).expect(403)).body.code).toBe('master_only');
    expect((await ctx.http().get('/v1/master/settings').set(staffer.auth).expect(200)).body).toEqual({ registration_codes_required: false });

    const team = (await ctx.http().get('/v1/master/staff').set(master.auth).expect(200)).body;
    expect(team.members.find((m: any) => m.user_id === staffer.userId)).toMatchObject({ email, permissions: ['codes'] });
    expect(team.invites.find((v: any) => v.email === email)).toBeUndefined();
  });

  it('the master changes permissions, and can’t be changed or removed', async () => {
    expect((await ctx.http().put(`/v1/master/staff/${staffer.userId}`).set(master.auth).send({ permissions: ['codes', 'analytics'] }).expect(200)).body.permissions).toEqual(['codes', 'analytics']);
    await ctx.http().get('/v1/master/overview').set(staffer.auth).expect(200);
    expect((await ctx.http().put(`/v1/master/staff/${staffer.userId}`).set(master.auth).send({ permissions: ['everything'] }).expect(400)).body.code).toBe('invalid_request');
    expect((await ctx.http().delete(`/v1/master/staff/${master.userId}`).set(master.auth).expect(403)).body.code).toBe('master_locked');
  });

  it('an invitation can be cancelled', async () => {
    const email = uniqueEmail('later');
    const v = (await ctx.http().post('/v1/master/staff/invites').set(master.auth).send({ email, permissions: ['support'] }).expect(201)).body;
    const token = ctx.mail.outbox.at(-1)!.text.match(/\/master\/invite\/([A-Za-z0-9_-]+)/)![1];
    await ctx.http().delete(`/v1/master/staff/invites/${v.id}`).set(master.auth).expect(204);
    const person = await signIn(ctx, email);
    expect((await ctx.http().post(`/v1/master/invites/${token}/accept`).set(person.auth).expect(404)).body.code).toBe('invite_not_found');
  });

  it('registration codes: off by default, then needed to join once the master switches them on', async () => {
    const free = await signIn(ctx);
    await ctx.http().post('/v1/join').set(free.auth).send({ code: communityA.code }).expect(201);
    expect((await ctx.http().get('/v1/features').expect(200)).body.registration_codes).toBe(false);

    expect((await ctx.http().put('/v1/master/settings/registration_codes_required').set(master.auth).send({ value: 'yes' }).expect(400)).body.code).toBe('invalid_setting');
    expect((await ctx.http().put('/v1/master/settings/registration_codes_required').set(master.auth).send({ value: true }).expect(200)).body).toEqual({ registration_codes_required: true });
    expect((await ctx.http().get('/v1/features').expect(200)).body.registration_codes).toBe(true);
    expect((await ctx.http().get(`/v1/join/${communityA.code}`).expect(200)).body.registration_code_required).toBe(true);

    // Staff with "codes" make them: one exact code for community A, and a batch for any community.
    const one = (await ctx.http().post('/v1/master/codes').set(staffer.auth).send({ code: `ALPHA-${TAG}`, label: 'Launch', community_id: communityA.id, max_uses: 1 }).expect(201)).body.items[0];
    expect(one).toMatchObject({ code: `ALPHA-${TAG}`, status: 'active', community: { id: communityA.id }, max_uses: 1, used_count: 0, label: 'Launch' });
    expect((await ctx.http().post('/v1/master/codes').set(staffer.auth).send({ code: `ALPHA-${TAG}` }).expect(409)).body.code).toBe('code_taken');
    const batch = (await ctx.http().post('/v1/master/codes').set(master.auth).send({ count: 5, prefix: 'lagos', max_uses: 3, label: `Batch ${TAG}` }).expect(201)).body.items;
    expect(batch).toHaveLength(5);
    expect(batch.every((c: any) => /^LAGOS-[A-Z2-9]{6}$/.test(c.code) && c.community === null)).toBe(true);
    await ctx.http().post('/v1/master/codes').set(owner.auth).send({ count: 1 }).expect(403);

    const a = await signIn(ctx);
    expect((await ctx.http().post('/v1/join').set(a.auth).send({ code: communityA.code }).expect(422)).body).toMatchObject({ code: 'registration_code_required', errors: [{ field: 'registration_code' }] });
    expect((await ctx.http().post('/v1/join').set(a.auth).send({ code: communityA.code, registration_code: 'NOPE-1234' }).expect(422)).body.code).toBe('registration_code_invalid');
    expect((await ctx.http().post('/v1/join').set(a.auth).send({ code: communityB.code, registration_code: one.code }).expect(422)).body.title).toBe('This registration code is for a different community');
    // Codes aren't case-sensitive.
    await ctx.http().post('/v1/join').set(a.auth).send({ code: communityA.code, registration_code: one.code.toLowerCase() }).expect(201);
    expect((await q(`SELECT used_count FROM registration_codes WHERE id = $1`, [one.id]))[0].used_count).toBe(1);

    const b = await signIn(ctx);
    expect((await ctx.http().post('/v1/join').set(b.auth).send({ code: communityA.code, registration_code: one.code }).expect(422)).body.code).toBe('registration_code_used_up');
    // A code for any community works in both, up to its uses; asking to join (search) needs one too.
    expect((await ctx.http().post(`/v1/communities/${communityB.id}/join-requests`).set(b.auth).send({}).expect(422)).body.code).toBe('registration_code_required');
    await ctx.http().post(`/v1/communities/${communityB.id}/join-requests`).set(b.auth).send({ registration_code: batch[0].code }).expect(201);
    await ctx.http().post('/v1/join').set(b.auth).send({ code: communityA.code, registration_code: batch[0].code }).expect(201);
    expect((await q(`SELECT used_count FROM registration_codes WHERE id = $1`, [batch[0].id]))[0].used_count).toBe(2);

    // Someone who already joined a community with a code doesn't need another to come back.
    await q(`UPDATE memberships SET status = 'cancelled' WHERE user_id = $1 AND community_id = $2`, [a.userId, communityA.id]);
    await ctx.http().post('/v1/join').set(a.auth).send({ code: communityA.code }).expect(201);

    // A switched-off code stops working, and works again when switched back on.
    expect((await ctx.http().post(`/v1/master/codes/${batch[1].id}/disable`).set(staffer.auth).expect(200)).body.status).toBe('disabled');
    const c = await signIn(ctx);
    expect((await ctx.http().post('/v1/join').set(c.auth).send({ code: communityA.code, registration_code: batch[1].code }).expect(422)).body.title).toBe('This registration code has been switched off');
    await ctx.http().post(`/v1/master/codes/${batch[1].id}/enable`).set(staffer.auth).expect(200);
    await ctx.http().post('/v1/join').set(c.auth).send({ code: communityA.code, registration_code: batch[1].code }).expect(201);

    // Expired codes don't work.
    await q(`UPDATE registration_codes SET expires_at = now() - interval '1 minute' WHERE id = $1`, [batch[2].id]);
    const d = await signIn(ctx);
    expect((await ctx.http().post('/v1/join').set(d.auth).send({ code: communityA.code, registration_code: batch[2].code }).expect(422)).body.title).toBe('This registration code has expired');

    // The list, its filters and who used a code (first names only).
    const list = (await ctx.http().get(`/v1/master/codes?q=${encodeURIComponent(`Batch ${TAG}`)}`).set(staffer.auth).expect(200)).body;
    expect(list.items).toHaveLength(5);
    expect(list.items.find((x: any) => x.id === batch[2].id).status).toBe('expired');
    const usedUp = (await ctx.http().get(`/v1/master/codes?status=used_up&community_id=${communityA.id}`).set(staffer.auth).expect(200)).body.items;
    expect(usedUp.map((x: any) => x.id)).toEqual([one.id]);
    const paged = (await ctx.http().get(`/v1/master/codes?q=${encodeURIComponent(`Batch ${TAG}`)}&limit=2`).set(staffer.auth).expect(200)).body;
    const rest = (await ctx.http().get(`/v1/master/codes?q=${encodeURIComponent(`Batch ${TAG}`)}&limit=10&cursor=${paged.next_cursor}`).set(staffer.auth).expect(200)).body;
    expect(new Set([...paged.items, ...rest.items].map((x: any) => x.id)).size).toBe(5);
    const uses = (await ctx.http().get(`/v1/master/codes/${batch[0].id}/uses`).set(staffer.auth).expect(200)).body;
    expect(uses.items).toHaveLength(2);
    expect(Object.keys(uses.items[0]).sort()).toEqual(['community', 'first_name', 'id', 'used_at']);

    // Switched off again: no code needed.
    await ctx.http().put('/v1/master/settings/registration_codes_required').set(master.auth).send({ value: false }).expect(200);
    const e = await signIn(ctx);
    await ctx.http().post('/v1/join').set(e.auth).send({ code: communityB.code }).expect(201);
  });

  it('analytics: a range of days (weeks for a year) with headline figures and breakdowns', async () => {
    const res = (await ctx.http().get('/v1/master/overview?range=30').set(master.auth).expect(200)).body;
    expect(res).toMatchObject({ range: 30, unit: 'day', timezone: 'Africa/Lagos' });
    expect(res.series.labels).toHaveLength(30);
    for (const k of ['signups', 'memberships', 'revenue_kobo', 'platform_revenue_kobo', 'failed_payments', 'applications_sent', 'new_jobs', 'ai_tokens', 'registration_code_uses']) {
      expect(res.series[k]).toHaveLength(30);
    }
    const today = new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
    expect(res.series.labels.at(-1)).toBe(today);
    expect(res.series.signups.at(-1)).toBeGreaterThanOrEqual(8);
    expect(res.series.registration_code_uses.at(-1)).toBeGreaterThanOrEqual(4);
    expect(res.kpis.new_users.value).toBeGreaterThanOrEqual(8);
    expect(res.now.communities).toBeGreaterThanOrEqual(2);
    expect(res.breakdowns.top_communities.some((c: any) => c.id === communityA.id)).toBe(true);
    expect(res.breakdowns.membership_status.length).toBeGreaterThan(0);

    const year = (await ctx.http().get('/v1/master/overview?range=365').set(master.auth).expect(200)).body;
    expect(year.unit).toBe('week');
    expect(year.series.labels.length).toBeGreaterThanOrEqual(52);
    expect(new Date(`${year.series.labels[0]}T00:00:00Z`).getUTCDay()).toBe(1);
    await ctx.http().get('/v1/master/overview?range=12').set(master.auth).expect(400);
  });

  it('lists: communities, people and payments; and the activity log', async () => {
    const list = (await ctx.http().get(`/v1/master/communities?q=${TAG}`).set(master.auth).expect(200)).body;
    expect(list.items.map((c: any) => c.id).sort()).toEqual([communityA.id, communityB.id].sort());
    const detail = (await ctx.http().get(`/v1/master/communities/${communityA.id}`).set(master.auth).expect(200)).body;
    expect(detail).toMatchObject({ id: communityA.id, owner: { id: owner.userId, email: owner.email }, registration_codes: { count: 1, uses: 1 } });
    expect(detail.members.pending_payment).toBeGreaterThanOrEqual(3);

    const people = (await ctx.http().get(`/v1/master/people?q=${encodeURIComponent(owner.email)}`).set(master.auth).expect(200)).body.items;
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ id: owner.userId, is_owner: true, is_staff: false });
    await ctx.http().get(`/v1/master/people?q=${encodeURIComponent(owner.email)}`).set(staffer.auth).expect(403);
    await ctx.http().get('/v1/master/payments?status=succeeded').set(master.auth).expect(200);

    const log = (await ctx.http().get('/v1/master/activity?action=staff.').set(master.auth).expect(200)).body.items;
    expect(log.map((x: any) => x.action)).toEqual(expect.arrayContaining(['staff.invited', 'staff.joined', 'staff.permissions_changed', 'staff.invite_revoked']));
    const page1 = (await ctx.http().get('/v1/master/activity?limit=2').set(master.auth).expect(200)).body;
    const page2 = (await ctx.http().get(`/v1/master/activity?limit=2&cursor=${page1.next_cursor}`).set(master.auth).expect(200)).body;
    expect(Number(page2.items[0].id)).toBeLessThan(Number(page1.items[1].id));
  });

  it('a removed staff member loses access straight away', async () => {
    await ctx.http().delete(`/v1/master/staff/${staffer.userId}`).set(master.auth).expect(204);
    expect((await ctx.http().get('/v1/master/codes').set(staffer.auth).expect(403)).body.code).toBe('staff_only');
    expect((await ctx.http().get('/v1/me').set(staffer.auth).expect(200)).body.staff).toBeNull();
  });
});
