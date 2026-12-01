const assert = require('node:assert/strict');
const path = require('node:path');
const dotenv = require('dotenv');
const { chromium } = require('../../aslikaata_admin_fe/node_modules/playwright');

const env = dotenv.config({ path: path.join(__dirname, '.env') }).parsed;
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto('http://127.0.0.1:3013/login');
    await page.getByLabel('you@company.com').fill(env.ADMIN_BOOTSTRAP_EMAIL);
    await page.locator('input[type=password]').fill(env.ADMIN_BOOTSTRAP_PASSWORD);
    await page.getByRole('button', { name: /Sign In to Command Center/i }).click();
    await page.waitForURL('http://127.0.0.1:3013/', { timeout: 15000 });

    const notification = page.locator('a[href="/pickups?quick=unassigned&dispatchTools=1"]');
    assert.ok(await notification.count(), 'Expected the unassigned-pickup notification link');
    await notification.first().click();
    await page.waitForURL(/\/pickups\?quick=unassigned&dispatchTools=1/);
    await page.locator('#main-content').getByRole('heading', { name: 'Pickup Management' }).waitFor();

    await page.goto('http://127.0.0.1:3013/');
    await page.locator('#main-content a[href^="/pickups?"]').first().waitFor({ timeout: 15000 });
    const dashboardPickupHref = await page.locator('#main-content a[href^="/pickups?"]').first().getAttribute('href');
    await page.locator('#main-content a[href^="/pickups?"]').first().click();
    await page.waitForURL(/\/pickups\?/);
    assert.ok(page.url().includes(dashboardPickupHref));

    await page.goto('http://127.0.0.1:3013/calendar');
    await page.locator('#main-content').getByRole('heading', { name: 'Operations Calendar' }).waitFor({ timeout: 15000 });
    const calendarPickups = page.locator('a[href^="/pickups?pickup="]');
    let calendarCount = await calendarPickups.count();
    for (const date of ['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26']) {
      if (calendarCount) break;
      await page.getByLabel('Calendar focus date').fill(date);
      await page.waitForTimeout(900);
      calendarCount = await calendarPickups.count();
    }
    if (calendarCount) {
      const href = await calendarPickups.first().getAttribute('href');
      await calendarPickups.first().click();
      await page.waitForURL(/\/pickups\?pickup=/);
      assert.ok(page.url().includes(new URL(href, 'http://127.0.0.1').searchParams.get('pickup')));
    }

    await page.goto('http://127.0.0.1:3013/workforce');
    await page.getByRole('heading', { name: 'Employee Management' }).waitFor({ timeout: 15000 });
    await page.locator('tbody tr button', { hasText: 'Assignments' }).first().waitFor({ timeout: 15000 });
    await page.locator('tbody tr button', { hasText: 'Assignments' }).first().click();
    const workforceAssignment = page.getByRole('link', { name: 'Open pickup operations' });
    await workforceAssignment.waitFor({ timeout: 15000 });
    await workforceAssignment.click();
    await page.waitForURL(/\/pickups\?quick=assigned&dispatchTools=1/);
    assert.equal(errors.length, 0, errors.join('; '));
    console.log(JSON.stringify({ checks: 10, unassignedNotification: true, dashboardNavigation: true, calendarNavigation: calendarCount > 0, calendarPickupLinks: calendarCount, workforceNavigation: true, browserErrors: errors.length }));
  } finally {
    await browser.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
