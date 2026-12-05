import { flushRateLimits, signIn, startApp, TestCtx } from './helpers';

const TAG = `sj${Date.now().toString(36)}`;
const DESC = 'We are hiring a remote customer support lead to run our help desk, train new agents and keep replies fast and kind. You will work with product and engineering every week.';

/** Jobs i-jobs staff post themselves in the Master Workplace. */
describe('Staff job posts', () => {
  let ctx: TestCtx;
  let moderator: Awaited<ReturnType<typeof signIn>>;
  let supportOnly: Awaited<ReturnType<typeof signIn>>;
  let member: Awaited<ReturnType<typeof signIn>>;
  let jobId: string;
  const q = async (text: string, params: unknown[] = []) => (await ctx.admin.query(text, params)).rows;
  const api = () => ctx.http();
  const body = (o: Record<string, unknown> = {}) => ({
    title: `Customer Support Lead ${TAG}`, company_name: `Acme ${TAG}`, description: DESC, location_scope: 'worldwide',
    employment_type: 'full_time', apply_email: `jobs@acme-${TAG}.example`, skills: ['Zendesk', 'Live chat', 'zendesk'], ...o,
  });

  beforeAll(async () => {
    ctx = await startApp();
    moderator = await signIn(ctx);
    supportOnly = await signIn(ctx);
    member = await signIn(ctx);
    await q(`INSERT INTO staff_members (user_id, role) VALUES ($1, 'moderator')`, [moderator.userId]);
    await q(`INSERT INTO staff_members (user_id, role) VALUES ($1, 'support')`, [supportOnly.userId]);
    await q(`UPDATE users SET full_name = 'Kemi Staff' WHERE id = $1`, [moderator.userId]);
  });
  afterAll(() => ctx.close());
  beforeEach(() => flushRateLimits(ctx));

  it('only staff with the moderation permission can post', async () => {
    expect((await api().post('/v1/master/jobs').set(member.auth).send(body()).expect(403)).body.code).toBe('staff_only');
    expect((await api().post('/v1/master/jobs').set(supportOnly.auth).send(body()).expect(403)).body.code).toBe('permission_required');
    expect((await api().get('/v1/master/jobs').set(supportOnly.auth).expect(403)).body.code).toBe('permission_required');
  });

  it('a post goes live at once, as a checked job everyone can find and autopilot can apply to', async () => {
    const r = (await api().post('/v1/master/jobs').set(moderator.auth).send(body()).expect(201)).body;
    jobId = r.id;
    expect(r).toMatchObject({ status: 'live', company_name: `Acme ${TAG}`, location_scope: 'worldwide', apply_email: `jobs@acme-${TAG}.example`, apply_url: null, skills: ['zendesk', 'live chat'] });
    expect(new Date(r.expires_at).getTime()).toBeGreaterThan(Date.now() + 29 * 86400_000);
    const row = (await q(`SELECT trust, category, primary_source_key, posted_by_user_id, apply_method FROM jobs WHERE id = $1`, [jobId]))[0];
    expect(row).toEqual({ trust: 'verified_employer', category: 'customer-support', primary_source_key: 'ijobs_post', posted_by_user_id: moderator.userId, apply_method: 'email' });
    // Public, credited to i-jobs, and in paid matching with autopilot allowed.
    expect((await api().get(`/v1/jobs/${jobId}`).expect(200)).body).toMatchObject({ id: jobId, title: `Customer Support Lead ${TAG}` });
    expect((await q(`SELECT autopilot_ok FROM matchable_jobs WHERE id = $1`, [jobId]))[0]).toEqual({ autopilot_ok: true });
    expect((await q(`SELECT action FROM audit_log WHERE subject_id = $1`, [jobId])).map((a) => a.action)).toEqual(['job.posted']);

    const list = (await api().get('/v1/master/jobs?status=live').set(moderator.auth).expect(200)).body;
    expect(list.items.find((i: { id: string }) => i.id === jobId)).toMatchObject({ posted_by: 'Kemi', applications: 0, status: 'live' });
  });

  it('refuses unclear posts, duplicates and flagged text unless staff confirm', async () => {
    expect((await api().post('/v1/master/jobs').set(moderator.auth).send(body()).expect(409)).body.code).toBe('duplicate_job');
    expect((await api().post('/v1/master/jobs').set(moderator.auth).send(body({ title: `Other ${TAG}`, location_scope: 'restricted' })).expect(422)).body.code).toBe('countries_required');
    expect((await api().post('/v1/master/jobs').set(moderator.auth).send(body({ title: `Both ${TAG}`, apply_url: 'https://acme.example/apply' })).expect(422)).body.code).toBe('one_apply_route');
    expect((await api().post('/v1/master/jobs').set(moderator.auth).send(body({ title: `None ${TAG}`, apply_email: null })).expect(422)).body.code).toBe('apply_route_required');
    expect((await api().post('/v1/master/jobs').set(moderator.auth).send(body({ title: `Short ${TAG}`, description: 'Too short' })).expect(400)).body.code).toBeDefined();

    const shady = body({ title: `Data Entry ${TAG}`, description: `${DESC} Pay a registration fee of N5,000 before you start. Contact us on WhatsApp only. Earn $500 a day.` });
    const flagged = (await api().post('/v1/master/jobs').set(moderator.auth).send(shady).expect(422)).body;
    expect(flagged.code).toBe('scam_flags');
    expect(flagged.title).toMatch(/flagged this post: .+/);
    const forced = (await api().post('/v1/master/jobs').set(moderator.auth).send({ ...shady, confirm_flags: true }).expect(201)).body;
    expect(forced.status).toBe('live');
    expect((await q(`SELECT meta->'flagged' AS flagged FROM audit_log WHERE subject_id = $1`, [forced.id]))[0].flagged.length).toBeGreaterThan(0);
  });

  it('staff edit, take down and renew their posts', async () => {
    await q(`UPDATE jobs SET embedded_at = now(), matched_at = now() WHERE id = $1`, [jobId]);
    const edited = (await api().put(`/v1/master/jobs/${jobId}`).set(moderator.auth).send(body({ title: `Support Team Lead ${TAG}`, location_scope: 'restricted', allowed_countries: ['ng', 'GH'], apply_email: null, apply_url: 'https://acme.example/careers/lead', category: 'operations' })).expect(200)).body;
    expect(edited).toMatchObject({ title: `Support Team Lead ${TAG}`, location_scope: 'restricted', allowed_countries: ['NG', 'GH'], apply_url: 'https://acme.example/careers/lead', apply_email: null, category: 'operations' });
    // A new title means it is matched again.
    expect((await q(`SELECT embedded_at, matched_at, apply_method FROM jobs WHERE id = $1`, [jobId]))[0]).toEqual({ embedded_at: null, matched_at: null, apply_method: 'external_link' });

    // Expired: renewing brings it back for another 30 days.
    await q(`UPDATE jobs SET status = 'expired', expires_at = now() - interval '1 hour' WHERE id = $1`, [jobId]);
    expect((await api().get('/v1/master/jobs?status=ended').set(moderator.auth).expect(200)).body.items.map((i: { id: string }) => i.id)).toContain(jobId);
    const renewed = (await api().post(`/v1/master/jobs/${jobId}/renew`).set(moderator.auth).expect(200)).body;
    expect(renewed.status).toBe('live');

    // Taking down uses the same route as any job; a taken-down post can't be renewed or edited.
    await api().post(`/v1/admin/jobs/${jobId}/takedown`).set(moderator.auth).send({ reason: 'closed' }).expect(204);
    expect((await api().post(`/v1/master/jobs/${jobId}/renew`).set(moderator.auth).expect(409)).body.code).toBe('job_removed');
    expect((await api().put(`/v1/master/jobs/${jobId}`).set(moderator.auth).send(body()).expect(409)).body.code).toBe('job_removed');
    expect((await api().get('/v1/master/jobs/00000000-0000-4000-8000-000000000000').set(moderator.auth).expect(404)).body.code).toBe('job_not_found');
  });
});
