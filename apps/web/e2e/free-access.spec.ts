import { expect, test, type Page } from '@playwright/test';
import { DEMO, errorsOf, one, signedInPage, sql, tag } from './helpers';

/**
 * Free access: an owner asks in the Owner Studio, staff approve it in the Master Workplace, someone
 * who joins gets free days at once, and staff revoke it. Uses its own owner and community so the
 * demo community the other tests use is untouched.
 */
test.describe.serial('free access', () => {
  const t = tag();
  const slug = `free-${t}`;
  const name = `Free Access Crew ${t}`;
  const invite = `FREE-${t}`.toUpperCase();
  let owner: Page;
  let staff: Page;
  let communityId: string;

  test.beforeAll(async () => {
    const o = await one<{ id: string }>(`INSERT INTO users (email, email_verified_at, full_name, age_band) VALUES ($1, now(), 'Bisi Owner', 'adult') RETURNING id`, [`fa.owner.${t}@example.com`]);
    await sql(`INSERT INTO owner_profiles (user_id, legal_name, id_type, id_number_hash) VALUES ($1, 'Bisi Owner', 'nin', $2)`, [o.id, `fa-${t}`]);
    communityId = (await one<{ id: string }>(
      `INSERT INTO communities (owner_user_id, name, slug, invite_code, price_kobo, platform_share_bps, status, verified_at) VALUES ($1, $2, $3, $4, 500000, 3000, 'active', now()) RETURNING id`,
      [o.id, name, slug, invite],
    )).id;
  });
  test.afterAll(async () => {
    for (const p of [owner, staff]) if (p) expect(errorsOf(p)).toEqual([]);
  });

  test('the owner asks for free days in the Owner Studio', async ({ browser }) => {
    owner = await signedInPage(browser, `fa.owner.${t}@example.com`, `/studio/${slug}`);
    await expect(owner.getByRole('navigation', { name: 'Owner Studio' }).getByRole('link', { name: /Free access/ })).toHaveAttribute('href', `/studio/${slug}/free-access`);
    await owner.goto(`/studio/${slug}/free-access`);
    await expect(owner.getByRole('heading', { name: 'Ask for free access' })).toBeVisible();
    await owner.getByText('30 days', { exact: true }).click();
    await owner.fill('textarea[name=reason]', 'Payments are not open yet and our group joins on Monday.');
    await owner.getByRole('button', { name: 'Send to i-jobs' }).click();
    await expect(owner.getByRole('heading', { name: 'Request sent' })).toBeVisible();
    await expect(owner.locator('main')).toContainText('notification when they decide');
    await expect(owner.getByText('Waiting for i-jobs')).toBeVisible();
    expect((await one(`SELECT days, status FROM free_access_requests WHERE community_id = $1`, [communityId]))).toEqual({ days: 30, status: 'pending' });
  });

  test('staff approve it in the Master Workplace', async ({ browser }) => {
    staff = await signedInPage(browser, DEMO.staff, '/master/free-access');
    const card = staff.locator('article', { hasText: name });
    await expect(card).toContainText('Payments are not open yet');
    await card.getByRole('button', { name: 'Approve', exact: true }).click();
    await card.locator('input[name=note]').fill('Good luck with the launch');
    await card.getByRole('button', { name: 'Approve free access' }).click();
    await expect(staff).toHaveURL(/\/master\/free-access\/[0-9a-f-]+\?done=approved/);
    await expect(staff.getByRole('status')).toContainText('Approved. Nobody was waiting yet');
    expect((await one(`SELECT status FROM free_access_requests WHERE community_id = $1`, [communityId])).status).toBe('approved');
  });

  test('someone who joins now gets free access straight away', async ({ browser }) => {
    const email = `fa.member.${t}@example.com`;
    await sql(`INSERT INTO users (email, email_verified_at, full_name, age_band) VALUES ($1, now(), 'Tobi Member', 'adult')`, [email]);
    const p = await signedInPage(browser, email, `/join/${invite}`);
    await p.getByRole('button', { name: /^Join/ }).click();
    await expect(p).toHaveURL(/\/app\?joined=/);
    const m = await one<{ id: string; status: string }>(`SELECT m.id, m.status FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1`, [email]);
    expect(m.status).toBe('active');
    await p.goto(`/app/membership/${m.id}`);
    await expect(p.getByText('with free access')).toBeVisible();
    expect(errorsOf(p)).toEqual([]);
    await p.context().close();

    await owner.reload();
    await expect(owner.locator('main')).toContainText('1 person has had free access');
    await expect(owner.locator('main')).toContainText('i-jobs: Good luck with the launch');
  });

  test('staff revoke it; the member loses the free days', async () => {
    const r = await one<{ id: string }>(`SELECT id FROM free_access_requests WHERE community_id = $1`, [communityId]);
    await staff.goto(`/master/free-access/${r.id}`);
    await expect(staff.locator('main')).toContainText('Tobi Member');
    await staff.getByRole('button', { name: 'Revoke free access' }).click();
    await staff.fill('input[name=note]', 'Payments are open now');
    await staff.getByRole('button', { name: 'Revoke for everyone' }).click();
    await expect(staff.getByRole('status')).toContainText('Revoked. 1 person lost their free days.');
    expect((await one(`SELECT m.status FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1`, [`fa.member.${t}@example.com`])).status).toBe('pending_payment');
  });
});
