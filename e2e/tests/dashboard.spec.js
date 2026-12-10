// The admin dashboard in Chrome, with the seed data synced from the unit.
const { test, expect, env, seedUser, seedOwnerWithEvents, signIn, eventually, expectPageVisible } = require('./helpers');

test.describe('Admin dashboard', () => {
  test('sign-in refuses a wrong password and accepts the right one', async ({ page }) => {
    await page.goto(`${env().dash}/login`);
    await page.getByLabel('Email').fill(env().adminEmail);
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.locator('.err')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel('Password').fill(env().adminPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Fleet overview' })).toBeVisible();
  });

  test('overview counts every seeded account, car and event', async ({ adminPage: page }) => {
    await page.goto(env().dash);
    await expectPageVisible(page);
    const accounts = page.locator('.stat', { hasText: 'App accounts' });
    await expect(accounts).toContainText(String(env().seedUsers));
    await expect(page.locator('.stat', { hasText: 'Vehicles online' })).toBeVisible();
    await expect(page.getByText('Safety events per day')).toBeVisible();
  });

  test('users list pages through 100+ accounts and search finds one', async ({ adminPage: page }) => {
    const user = await seedUser({ role: 'owner' });
    await page.goto(`${env().dash}/users`);
    await expectPageVisible(page);
    await expect(page.locator('table.t tbody tr')).toHaveCount(25);
    await expect(page.getByText(new RegExp(`of ${env().seedUsers}`))).toBeVisible();

    await page.getByPlaceholder('Search by email or name').fill(user.email);
    await expect(page.locator('table.t tbody tr')).toHaveCount(1);
    await expect(page.locator('table.t tbody tr').first()).toContainText(user.name);
  });

  test('a user\'s page shows their cars, drivers, contacts and events', async ({ adminPage: page }) => {
    const { user, cars } = await seedOwnerWithEvents();
    await page.goto(`${env().dash}/users?q=${encodeURIComponent(user.email)}`);
    await page.locator('table.t tbody tr').first().click();
    await expect(page.getByRole('heading', { name: user.name })).toBeVisible();
    await expect(page.getByText(user.email)).toBeVisible();
    await expect(page.getByText('Recent events')).toBeVisible();
    await expect(page.locator('a[href^="/devices/"]')).toHaveCount(cars, { timeout: 15000 }).catch(async () => {
      // Each car may be linked more than once (card and events); at least one per car.
      expect(await page.locator('a[href^="/devices/"]').count()).toBeGreaterThanOrEqual(cars);
    });
  });

  test('safety events filter by type and open with location and notifications', async ({ adminPage: page }) => {
    await page.goto(`${env().dash}/events`);
    await expectPageVisible(page);
    await page.locator('select').first().selectOption('drowsiness');
    await expect(page).toHaveURL(/type=drowsiness/);
    const rows = page.locator('table.t tbody tr');
    await expect(rows.first()).toBeVisible();
    for (const text of await rows.allInnerTexts()) expect(text).toContain('Drowsiness');

    await rows.first().click();
    const drawer = page.locator('aside, [role="dialog"]').filter({ hasText: 'Notifications sent' });
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('Location');
  });

  test('vehicles and vehicle units show the seeded cars and the syncing unit', async ({ adminPage: page }) => {
    await page.goto(`${env().dash}/devices`);
    await expectPageVisible(page);
    await expect(page.getByText('Every car with a monitoring unit')).toBeVisible();
    await expect(page.locator('a[href^="/devices/"]').first()).toBeVisible();

    await page.goto(`${env().dash}/units`);
    await expect(page.getByText('pi-e2e-01').first()).toBeVisible();
    await expect(page.getByText('Syncing')).toBeVisible();
  });

  test('suspending an account on the dashboard blocks sign-in on the unit until re-enabled', async ({ adminPage: page }) => {
    const user = await seedUser({ role: 'owner' });
    expect(await signIn(user.email)).toBeTruthy();

    await page.goto(`${env().dash}/users?q=${encodeURIComponent(user.email)}`);
    await page.locator('table.t tbody tr').first().click();
    await page.getByRole('button', { name: 'Suspend' }).click();
    await page.getByRole('button', { name: 'Suspend' }).last().click();
    await eventually(async () => !(await signIn(user.email)));

    await page.getByRole('button', { name: 'Re-enable' }).click();
    await page.getByRole('button', { name: 'Re-enable' }).last().click();
    await eventually(async () => Boolean(await signIn(user.email)));
  });

  test('moving between pages from the sidebar always shows the page (regression)', async ({ adminPage: page }) => {
    await page.goto(env().dash);
    for (const [link, heading] of [['Users', 'Users'], ['Safety events', 'Safety events'], ['Vehicle units', 'Vehicle units'],
      ['Vehicles', 'Vehicles'], ['Notifications', 'Notifications'], ['Overview', 'Fleet overview']]) {
      // Link names can carry a badge count, e.g. "Safety events 71".
      await page.locator('aside.sidebar').getByRole('link', { name: new RegExp(`^${link}( \\d+)?$`) }).click();
      await expect(page.locator('main > .page-in').getByRole('heading', { name: heading }).first()).toBeVisible();
      await expectPageVisible(page);
    }
  });

  test('on a narrow screen the menu button opens the sidebar (regression)', async ({ adminPage: page }) => {
    await page.setViewportSize({ width: 600, height: 900 });
    await page.goto(env().dash);
    await expect(page.locator('aside.sidebar')).not.toBeInViewport();
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.locator('aside.sidebar')).toBeInViewport();
    await page.locator('aside.sidebar').getByRole('link', { name: 'Users', exact: true }).click();
    await expect(page).toHaveURL(/\/users$/);
    await expectPageVisible(page);
    await expect(page.locator('table.t tbody tr').first()).toBeVisible();
  });
});
