import { expect, test } from '@playwright/test';
import { DEMO, errorsOf, scrollsSideways, signIn, watchErrors } from './helpers';

/** Every kind of page fits a phone screen: nothing scrolls sideways (tables scroll inside their box). */
test.describe('on a phone', () => {
  test.beforeEach(({ page }) => { watchErrors(page); });
  test.afterEach(({ page }) => { expect(errorsOf(page)).toEqual([]); });

  test('public pages', async ({ page }) => {
    for (const path of ['/', '/jobs', '/communities', '/join/LTH-2048', '/help', '/employers', '/owners/apply', '/about', '/terms', '/sign-in']) {
      await page.goto(path);
      expect(await scrollsSideways(page), path).toBe(false);
    }
  });

  test('the landing hero search fits', async ({ page }) => {
    await page.goto('/');
    const box = await page.getByRole('searchbox', { name: 'Search jobs' }).first().boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });

  test('Owner Studio and space pages, the Studio menu, and the app’s More sheet', async ({ page }) => {
    await signIn(page, DEMO.owner);
    for (const tab of ['', '/brand', '/feed', '/updates', '/members', '/invites', '/free-access', '/jobs', '/earnings', '/codes', '/settings']) {
      await page.goto(`/studio/lagos-tech${tab}`);
      expect(await scrollsSideways(page), tab || 'overview').toBe(false);
    }
    // The Studio's menu opens from the top bar.
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('navigation', { name: 'Owner Studio' }).getByRole('link', { name: 'Job feed' }).click();
    await expect(page).toHaveURL(/\/studio\/lagos-tech\/feed$/);
    for (const path of ['/community/lagos-tech', '/community/lagos-tech/jobs', '/community/lagos-tech/updates']) {
      await page.goto(path);
      expect(await scrollsSideways(page), path).toBe(false);
    }
    await page.goto('/app');
    const tabs = page.getByRole('navigation', { name: 'App' }).last();
    await expect(tabs).toBeVisible();
    await tabs.getByRole('button', { name: 'More' }).click();
    await expect(page.getByRole('link', { name: 'Owner Studio' }).last()).toBeVisible();
  });

  test('Master Workplace pages, and its menu', async ({ page }) => {
    await signIn(page, DEMO.staff);
    for (const path of ['/master', '/master/review', '/master/communities', '/master/jobs', '/master/jobs/new', '/master/free-access', '/master/free-access?status=', '/master/people?q=demo', '/master/support', '/master/data-requests', '/master/payments', '/master/payouts', '/master/codes', '/master/sources', '/master/ai-budget', '/master/team', '/master/activity', '/master/settings']) {
      await page.goto(path);
      expect(await scrollsSideways(page), path).toBe(false);
    }
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('navigation', { name: 'Master Workplace' }).getByRole('link', { name: 'Team' }).click();
    await expect(page).toHaveURL(/\/master\/team$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Team');
  });
});
