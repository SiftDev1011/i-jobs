import { expect, test, type Page } from '@playwright/test';
import { DEMO, errorsOf, one, signedInPage, sql, tag } from './helpers';

const DESC = 'We are hiring a remote customer support lead to run our help desk, train new agents and keep replies fast and kind. You will work with product and engineering every week.';

/** Staff post a job as i-jobs in the Master Workplace; it goes live at once, and they renew and take it down. */
test.describe.serial('jobs i-jobs posts', () => {
  const t = tag();
  let staff: Page;
  let jobId: string;

  test.afterAll(async () => {
    // Leave no live test jobs behind: they would show in every community's feed for the other tests.
    await sql(`UPDATE jobs SET status = 'removed' WHERE primary_source_key = 'ijobs_post' AND company_name LIKE $1`, [`% ${t}`]);
    if (staff) expect(errorsOf(staff)).toEqual([]);
  });

  test('staff post a job and it is live for everyone at once', async ({ browser }) => {
    staff = await signedInPage(browser, DEMO.staff, '/master/jobs');
    await expect(staff.getByRole('heading', { name: 'Post a job', level: 1 })).toBeVisible();
    await staff.getByRole('link', { name: 'Post a job' }).last().click();
    await expect(staff).toHaveURL(/\/master\/jobs\/new$/);
    await staff.fill('input[name=title]', `Support Lead ${t}`);
    await staff.fill('input[name=company_name]', `Acme ${t}`);
    await staff.fill('textarea[name=description]', DESC);
    await staff.getByLabel('Only people in some countries').check();
    await staff.fill('input[name=allowed_countries]', 'ng, gh');
    await staff.selectOption('select[name=employment_type]', 'full_time');
    await staff.getByLabel('By email (autopilot can apply)').check();
    await staff.fill('input[name=apply_email]', `jobs@acme-${t}.example`);
    await staff.fill('input[name=pay_min]', '1,200');
    await staff.fill('input[name=pay_max]', '1500');
    await staff.selectOption('select[name=pay_currency]', 'USD');
    await staff.fill('input[name=skills]', 'Zendesk, live chat');
    await staff.getByRole('button', { name: 'Post the job' }).click();
    await expect(staff).toHaveURL(/\/master\/jobs\/[0-9a-f-]+\?done=posted/);
    await expect(staff.getByRole('status')).toContainText('Posted.');
    jobId = staff.url().match(/jobs\/([0-9a-f-]{36})/)![1];
    expect(await one(`SELECT status, trust, primary_source_key, allowed_countries, apply_method, salary_min_minor::int AS lo, salary_currency FROM jobs WHERE id = $1`, [jobId]))
      .toEqual({ status: 'live', trust: 'verified_employer', primary_source_key: 'ijobs_post', allowed_countries: ['NG', 'GH'], apply_method: 'email', lo: 120000, salary_currency: 'USD' });

    const visitor = await browser.newPage();
    await visitor.goto(`/jobs/${jobId}`);
    await expect(visitor.locator('main')).toContainText(`Support Lead ${t}`);
    await visitor.close();
  });

  test('a post the scam check flags needs staff to confirm it', async () => {
    await staff.goto('/master/jobs/new');
    await staff.fill('input[name=title]', `Data Entry ${t}`);
    await staff.fill('input[name=company_name]', `Quick Cash ${t}`);
    await staff.fill('textarea[name=description]', `${DESC} Pay a registration fee before you start. Contact us on WhatsApp only. Earn $500 a day.`);
    await staff.fill('input[name=apply_url]', 'https://quickcash.example/apply');
    await staff.getByRole('button', { name: 'Post the job' }).click();
    await expect(staff.locator('.err[role=alert]')).toContainText('The scam check flagged this post');
    // Refused, but nothing typed is lost.
    await expect(staff.locator('input[name=title]')).toHaveValue(`Data Entry ${t}`);
    await expect(staff.locator('textarea[name=description]')).toHaveValue(/registration fee/);
    await staff.getByLabel(/it’s real. Post it anyway/).check();
    await staff.getByRole('button', { name: 'Post the job' }).click();
    await expect(staff).toHaveURL(/\?done=posted/);
  });

  test('staff edit, renew and take down a post', async () => {
    await staff.goto(`/master/jobs/${jobId}`);
    await staff.fill('input[name=title]', `Support Team Lead ${t}`);
    await staff.getByRole('button', { name: 'Save changes' }).click();
    await expect(staff).toHaveURL(/\?done=saved/);
    await expect(staff.getByRole('heading', { level: 1 })).toHaveText(`Support Team Lead ${t}`);
    await staff.getByRole('button', { name: 'Renew for 30 days' }).click();
    await expect(staff.getByText('Renewed')).toBeVisible();
    await staff.getByRole('button', { name: 'Take down' }).click();
    await staff.getByRole('button', { name: 'Take it down' }).click();
    await expect(staff.getByText('Taken down. Post it again if it comes back.')).toBeVisible();
    expect((await one(`SELECT status FROM jobs WHERE id = $1`, [jobId])).status).toBe('removed');
    await staff.goto('/master/jobs?status=ended');
    await expect(staff.locator('main')).toContainText(`Support Team Lead ${t}`);
  });
});
