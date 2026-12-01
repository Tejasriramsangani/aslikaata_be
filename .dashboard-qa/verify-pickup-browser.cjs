const assert = require('node:assert/strict');
const path = require('node:path');
const dotenv = require('dotenv');
const { chromium } = require('../../aslikaata_admin_fe/node_modules/playwright');

const env = dotenv.config({ path: path.join(__dirname, '.env') }).parsed;
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  const requests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/admin/pickups/management')) requests.push(request.url());
  });
  try {
    await page.goto('http://127.0.0.1:3012/login');
    await page.getByLabel('you@company.com').fill(env.ADMIN_BOOTSTRAP_EMAIL);
    await page.locator('input[type=password]').fill(env.ADMIN_BOOTSTRAP_PASSWORD);
    await page.getByRole('button', { name: /Sign In to Command Center/i }).click();
    await page.waitForURL('http://127.0.0.1:3012/', { timeout: 15000 });
    await page.goto('http://127.0.0.1:3012/pickups');
    await page.locator('#main-content').getByRole('heading', { name: 'Pickup Management' }).waitFor();
    await page.getByText('36 matching pickups').waitFor({ timeout: 15000 });
    assert.ok(await page.getByRole('table').isVisible());
    assert.equal(await page.getByRole('columnheader').count(), 11);
    await page.getByLabel('Quick pickup filter').selectOption('unassigned');
    await page.getByText('11 matching pickups').waitFor();
    await page.getByLabel('Search pickups').fill('DOES-NOT-EXIST');
    await page.getByText('0 matching pickups').waitFor();
    await page.getByLabel('Search pickups').fill('');
    await page.getByText('11 matching pickups').waitFor();
    await page.getByRole('button', { name: 'Assign Pickup' }).first().click();
    await page.getByLabel('Search assignment pickups').fill('DOES-NOT-EXIST');
    await page.getByRole('option', { name: 'Select unassigned pickup' }).waitFor({ state: 'attached' });
    await page.getByLabel('Search assignment pickups').fill('');
    await page.getByRole('combobox', { name: 'Pickup to assign' }).locator('option').nth(1).waitFor({ state: 'attached' });
    await page.getByRole('combobox', { name: 'Pickup to assign' }).selectOption({ index: 1 });
    await page.getByText(/Assignment is disabled by the backend safety policy/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Assign Pickup' }).last().isDisabled(), true);
    await page.screenshot({ path: path.join(__dirname, 'pickup-management-desktop.png'), fullPage: true });
    await page.getByLabel('Close assignment').click();
    await page.locator('tbody tr').first().click();
    await page.locator('h2').first().waitFor();
    assert.ok(await page.getByRole('heading', { name: 'Lifecycle timeline' }).isVisible());
    await page.getByLabel('Close pickup details').click();
    await page.getByLabel('Division').selectOption({ index: 2 });
    await page.getByText('10 matching pickups').waitFor();
    await page.getByLabel('Division').selectOption({ index: 3 });
    await page.getByText('1 matching pickups').waitFor();
    await page.getByLabel('Division').selectOption('all');
    await page.getByText('11 matching pickups').waitFor();
    await page.getByRole('button', { name: 'Routes, Fleet & Exceptions' }).click();
    await page.getByRole('heading', { name: 'Routes, Fleet & Dispatch' }).waitFor();
    await page.getByRole('button', { name: /Fleet Coordination/ }).click();
    await page.getByRole('button', { name: /Exceptions & History/ }).click();
    await page.getByRole('button', { name: 'Hide dispatch tools' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(__dirname, 'pickup-management-mobile.png'), fullPage: true });
    assert.ok(requests.every((url) => url.startsWith('http://127.0.0.1:4113/api/v1/')));
    assert.equal(errors.length, 0, errors.join('; '));
    console.log(JSON.stringify({ checks: 20, apiRequests: requests.length, pageErrors: errors.length }));
  } finally {
    await browser.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
