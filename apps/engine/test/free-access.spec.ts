import { flushRateLimits, signIn, startApp, TestCtx } from './helpers';

const TAG = `fa${Date.now().toString(36)}`;

/** Owners ask for free days for their members; staff approve, reject or revoke. */
describe('Free access', () => {
  let ctx: TestCtx;
  let owner: Awaited<ReturnType<typeof signIn>>;
  let moderator: Awaited<ReturnType<typeof signIn>>;
  let supportOnly: Awaited<ReturnType<typeof signIn>>;
  let communityId: string;
  let inviteCode: string;
  let approvalId: string;
  const q = async (text: string, params: unknown[] = []) => (await ctx.admin.query(text, params)).rows;
  const api = () => ctx.http();
  const own = (path = '') => `/v1/owner/communities/${communityId}/free-access${path}`;
  const status = async (userId: string, cid = communityId) =>
    (await q(`SELECT status, free_access_until, current_period_end FROM memberships WHERE user_id = $1 AND community_id = $2`, [userId, cid]))[0];
  const join = async (code = inviteCode) => {
    const u = await signIn(ctx);
    await api().post('/v1/join').set(u.auth).send({ code }).expect(201);
    return u;
  };

  beforeAll(async () => {
    ctx = await startApp();
    owner = await signIn(ctx);
    moderator = await signIn(ctx);
    supportOnly = await signIn(ctx);
    await q(`INSERT INTO staff_members (user_id, role) VALUES ($1, 'moderator')`, [moderator.userId]); // has `communities`
    await q(`INSERT INTO staff_members (user_id, role) VALUES ($1, 'support')`, [supportOnly.userId]); // does not
    await q(`UPDATE users SET full_name = 'Tunde Bello' WHERE id = $1`, [owner.userId]);
    await q(`INSERT INTO owner_profiles (user_id, legal_name, id_type, id_number_hash) VALUES ($1, 'Tunde Bello', 'nin', $2)`, [owner.userId, `h-${TAG}`]);
    inviteCode = `FA-${TAG}`;
    communityId = (await q(
      `INSERT INTO communities (owner_user_id, name, slug, invite_code, price_kobo, platform_share_bps, status) VALUES ($1, $2, $3, $4, 500000, 3000, 'active') RETURNING id`,
      [owner.userId, `Free ${TAG}`, `free-${TAG}`, inviteCode],
    ))[0].id;
    approvalId = (await q(
      `INSERT INTO communities (owner_user_id, name, slug, invite_code, price_kobo, platform_share_bps, status, approval_required) VALUES ($1, $2, $3, $4, 500000, 3000, 'active', true) RETURNING id`,
      [owner.userId, `Approve ${TAG}`, `approve-${TAG}`, `AP-${TAG}`],
    ))[0].id;
  });
  afterAll(() => ctx.close());
  beforeEach(() => flushRateLimits(ctx));

  it('an owner asks; only the owner and staff with the communities permission can act on it', async () => {
    const waiting = [await join(), await join()];
    const before = (await api().get(own()).set(owner.auth).expect(200)).body;
    expect(before).toMatchObject({ waiting_to_pay: 2, items: [], limits: { max_days: 90 } });

    // Nobody covered, a date in the past, someone else's community: refused.
    expect((await api().post(own()).set(owner.auth).send({ days: 14, max_people: 50, include_waiting: false, reason: 'Launch week' }).expect(422)).body.code).toBe('nobody_covered');
    expect((await api().post(own()).set(owner.auth).send({ days: 14, max_people: 50, include_waiting: true, new_joiners_until: new Date(Date.now() - 3600_000).toISOString(), reason: 'Launch week' }).expect(422)).body.code).toBe('date_in_past');
    expect((await api().post(own()).set(waiting[0].auth).send({ days: 14, max_people: 50, reason: 'Mine now' }).expect(404)).body.code).toBe('community_not_found');

    const until = new Date(Date.now() + 3 * 86400_000).toISOString();
    const r = (await api().post(own()).set(owner.auth).send({ days: 14, max_people: 3, include_waiting: true, new_joiners_until: until, reason: 'Payments are not open yet; 200 people join on Monday' }).expect(201)).body;
    expect(r).toMatchObject({ status: 'pending', days: 14, max_people: 3, requested_by: 'Tunde', people: { granted: 0, waiting_to_pay: 2 }, taking_new_joiners: false });
    // One waiting request at a time.
    expect((await api().post(own()).set(owner.auth).send({ days: 7, max_people: 5, reason: 'Again' }).expect(409)).body.code).toBe('request_pending');
    // Nothing granted until staff approve.
    expect((await status(waiting[0].userId)).status).toBe('pending_payment');

    expect((await api().get('/v1/master/free-access').set(supportOnly.auth).expect(403)).body.code).toBe('permission_required');
    expect((await api().get('/v1/master/free-access').set(owner.auth).expect(403)).body.code).toBe('staff_only');
    const list = (await api().get('/v1/master/free-access?status=pending').set(moderator.auth).expect(200)).body;
    expect(list.pending).toBeGreaterThanOrEqual(1);
    expect(list.items.find((i: { id: string }) => i.id === r.id)).toMatchObject({ community: { id: communityId }, reason: expect.stringMatching(/Monday/) });

    // Approving covers everyone waiting now.
    const approved = (await api().post(`/v1/master/free-access/${r.id}/approve`).set(moderator.auth).send({ note: 'OK for launch' }).expect(200)).body;
    expect(approved).toMatchObject({ status: 'approved', granted_now: 2, decision_note: 'OK for launch', taking_new_joiners: true, people: { granted: 2, on_free_days_now: 2 } });
    for (const w of waiting) {
      const m = await status(w.userId);
      expect(m.status).toBe('active');
      expect(new Date(m.free_access_until).getTime()).toBeGreaterThan(Date.now() + 13 * 86400_000);
      // They can use job matching now.
      expect((await api().get('/v1/me').set(w.auth).expect(200)).body.active_membership).toBeTruthy();
    }
    expect((await q(`SELECT type FROM notifications WHERE user_id = $1 AND type = 'membership.free_access'`, [waiting[0].userId])).length).toBe(1);
    expect((await q(`SELECT type FROM notifications WHERE user_id = $1 AND type = 'community.free_access'`, [owner.userId])).length).toBe(1);
    // No money moved; owners see free members apart from paying ones.
    expect(await q(`SELECT 1 FROM ledger_entries le JOIN payments p ON p.id = le.payment_id WHERE p.community_id = $1`, [communityId])).toEqual([]);
    expect((await q(`SELECT paid, free_access FROM community_funnel WHERE community_id = $1`, [communityId]))[0]).toEqual({ paid: '0', free_access: '2' });
    expect((await q(`SELECT count(*)::int AS n FROM audit_log WHERE subject_id = $1`, [r.id]))[0].n).toBe(2); // requested, approved

    // The window: a new joiner is covered at once, until the cap (3 people) is reached.
    const third = await join();
    expect((await status(third.userId)).status).toBe('active');
    const fourth = await join();
    expect((await status(fourth.userId)).status).toBe('pending_payment');
    expect((await api().get(own()).set(owner.auth).expect(200)).body.items[0]).toMatchObject({ people: { granted: 3 }, taking_new_joiners: false });
  });

  it('staff can revoke one person, or the whole request; revoking puts memberships back', async () => {
    const r = (await api().get(own()).set(owner.auth).expect(200)).body.items[0];
    const detail = (await api().get(`/v1/master/free-access/${r.id}`).set(moderator.auth).expect(200)).body;
    expect(detail.grants).toHaveLength(3);
    const [one, ...rest] = detail.grants;
    expect(one).toMatchObject({ active: true, email: expect.stringContaining('@') });

    expect((await api().post(`/v1/master/free-access/grants/${one.id}/revoke`).set(moderator.auth).send({ note: 'x' }).expect(400)).body.code).toBeDefined();
    const after = (await api().post(`/v1/master/free-access/grants/${one.id}/revoke`).set(moderator.auth).send({ note: 'Asked by the owner' }).expect(200)).body;
    expect(after.grants.find((g: { id: string }) => g.id === one.id)).toMatchObject({ active: false, revoke_note: 'Asked by the owner' });
    const back = (await q(`SELECT user_id FROM memberships WHERE id = $1`, [one.membership_id]))[0].user_id;
    expect(await status(back)).toMatchObject({ status: 'pending_payment', free_access_until: null, current_period_end: null });
    expect((await api().post(`/v1/master/free-access/grants/${one.id}/revoke`).set(moderator.auth).send({ note: 'Twice' }).expect(409)).body.code).toBe('already_revoked');

    // Someone pays during their free days: their paid period starts when the free days end...
    const payer = rest[0];
    const payerUser = (await q(`SELECT user_id, current_period_end FROM memberships WHERE id = $1`, [payer.membership_id]))[0];
    const freeEnd = new Date(payerUser.current_period_end).getTime();
    await q(`UPDATE memberships SET current_period_end = current_period_end + interval '30 days' WHERE id = $1`, [payer.membership_id]); // as a payment would
    // ...and revoking the whole request moves that paid period to start now instead.
    const revoked = (await api().post(`/v1/master/free-access/${r.id}/revoke`).set(moderator.auth).send({ note: 'Payments are open now' }).expect(200)).body;
    expect(revoked).toMatchObject({ status: 'revoked', revoked_now: 2, taking_new_joiners: false });
    const paid = await status(payerUser.user_id);
    expect(paid.status).toBe('active');
    expect(paid.free_access_until).toBeNull();
    const paidEnd = new Date(paid.current_period_end).getTime();
    expect(Math.abs(paidEnd - (freeEnd + 30 * 86400_000 - (freeEnd - Date.now())))).toBeLessThan(120_000);
    const other = (await q(`SELECT user_id FROM memberships WHERE id = $1`, [rest[1].membership_id]))[0].user_id;
    expect((await status(other)).status).toBe('pending_payment');
    expect((await q(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND type = 'membership.free_access_ended'`, [other]))[0].n).toBe(1);
    expect((await api().post(`/v1/master/free-access/${r.id}/revoke`).set(moderator.auth).send({ note: 'Again' }).expect(409)).body.code).toBe('not_approved');
  });

  it('owners can withdraw a waiting request; staff can turn one down with a reason', async () => {
    const a = (await api().post(own()).set(owner.auth).send({ days: 7, max_people: 10, reason: 'Try again' }).expect(201)).body;
    await api().delete(own(`/${a.id}`)).set(owner.auth).expect(204);
    expect((await api().delete(own(`/${a.id}`)).set(owner.auth).expect(404)).body.code).toBe('request_not_found');
    const b = (await api().post(own()).set(owner.auth).send({ days: 7, max_people: 10, reason: 'Once more' }).expect(201)).body;
    expect((await api().post(`/v1/master/free-access/${b.id}/reject`).set(moderator.auth).send({}).expect(400)).body.code).toBeDefined();
    const rejected = (await api().post(`/v1/master/free-access/${b.id}/reject`).set(moderator.auth).send({ note: 'Open payments first' }).expect(200)).body;
    expect(rejected).toMatchObject({ status: 'rejected', decision_note: 'Open payments first', decided_by: expect.any(String) });
    expect((await api().post(`/v1/master/free-access/${b.id}/approve`).set(moderator.auth).send({}).expect(409)).body.code).toBe('not_pending');
    const statuses = (await api().get(own()).set(owner.auth).expect(200)).body.items.map((i: { status: string }) => i.status);
    expect(statuses).toEqual(expect.arrayContaining(['cancelled', 'rejected', 'revoked']));
  });

  it('covers people the owner lets in during the window, and free days end without grace days', async () => {
    const own2 = `/v1/owner/communities/${approvalId}/free-access`;
    const r = (await api().post(own2).set(owner.auth).send({ days: 7, max_people: 10, include_waiting: false, new_joiners_until: new Date(Date.now() + 86400_000).toISOString(), reason: 'Approved members only' }).expect(201)).body;
    await api().post(`/v1/master/free-access/${r.id}/approve`).set(moderator.auth).send({}).expect(200);
    const u = await signIn(ctx);
    await api().post('/v1/join').set(u.auth).send({ code: `AP-${TAG}` }).expect(201);
    expect((await status(u.userId, approvalId)).status).toBe('pending_approval'); // not yet let in
    const m = (await q(`SELECT id FROM memberships WHERE user_id = $1 AND community_id = $2`, [u.userId, approvalId]))[0].id;
    expect((await api().post(`/v1/owner/communities/${approvalId}/members/${m}/approve`).set(owner.auth).expect(200)).body.status).toBe('active');

    // When the free days run out, access ends at once (no grace days: nothing was paid).
    await q(`UPDATE memberships SET current_period_end = now() - interval '1 minute', free_access_until = now() - interval '1 minute' WHERE id = $1`, [m]);
    const out = await ctx.app.get((await import('../src/communities/membership.service')).MembershipService).lifecycle();
    expect(out.free_access_ended).toBeGreaterThanOrEqual(1);
    expect((await status(u.userId, approvalId)).status).toBe('expired');
  });
});
