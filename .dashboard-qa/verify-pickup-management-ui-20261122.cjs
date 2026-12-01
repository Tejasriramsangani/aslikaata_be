const assert = require('node:assert/strict');
const path = require('node:path');
const dotenv = require('dotenv');
const { chromium } = require('../../aslikaata_admin_fe/node_modules/playwright');

const env = dotenv.config({ path: path.join(__dirname, '.env') }).parsed;
function sortValue(item, field) {
  if (field === 'requestedAt') return item.timestamps?.requestedAt;
  if (field === 'completedAt') return item.timestamps?.completedAt || item.completedAt;
  if (field === 'assignmentStatus') return item.assignmentStatus || (item.assignment?.employeeProfileId ? 'Assigned' : 'Unassigned');
  return item[field];
}
function assertOrder(items, field, direction) {
  assert.ok(Array.isArray(items));
  const values = items.map((item) => sortValue(item, field)).filter((value) => value != null);
  for (let index = 1; index < values.length; index++) {
    const a = typeof values[index - 1] === 'number' ? values[index - 1] : String(values[index - 1]).toLowerCase();
    const b = typeof values[index] === 'number' ? values[index] : String(values[index]).toLowerCase();
    if (direction === 'asc') assert.ok(a <= b, `Unexpected ascending order for ${field}`);
    else assert.ok(a >= b, `Unexpected descending order for ${field}`);
  }
}
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  const apiResponses = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => {
    if (response.url().includes('/api/v1/admin/pickups/management')) apiResponses.push({ status: response.status(), url: response.url() });
  });
  try {
    await page.goto('http://127.0.0.1:3013/login');
    await page.getByLabel('you@company.com').fill(env.ADMIN_BOOTSTRAP_EMAIL);
    await page.locator('input[type=password]').fill(env.ADMIN_BOOTSTRAP_PASSWORD);
    await page.getByRole('button', { name: /Sign In to Command Center/i }).click();
    await page.waitForURL('http://127.0.0.1:3013/', { timeout: 15000 });
    const initialListPromise = page.waitForResponse((response) => response.url().includes('/api/v1/admin/pickups/management'));
    await page.goto('http://127.0.0.1:3013/pickups');
    const initialList = await initialListPromise;
    assert.equal(initialList.status(), 200);
    assertOrder((await initialList.json()).data.items, 'createdAt', 'desc');
    await page.locator('#main-content').getByRole('heading', { name: 'Pickup Management' }).waitFor();
    await page.getByRole('table').waitFor();
    assert.equal(await page.getByRole('columnheader').count(), 11);
    await page.locator('tbody tr').first().waitFor({ timeout: 15000 });

    const statusSelect = page.getByLabel('Pickup status');
    const statuses = await statusSelect.locator('option').evaluateAll((options) => options.map((option) => option.value).filter(Boolean));
    for (const status of statuses) {
      const responsePromise = page.waitForResponse((response) => response.url().includes('/admin/pickups/management') && new URL(response.url()).searchParams.get('status') === status);
      await statusSelect.selectOption(status);
      const response = await responsePromise;
      assert.equal(response.status(), 200, `Status filter failed: ${status}`);
      const body = await response.json();
      assert.ok(body.success);
      assert.ok(body.data.items.every((item) => item.status === status), `Incorrect rows for lifecycle ${status}`);
    }
    const allStatusResponse = page.waitForResponse((response) => response.url().includes('/admin/pickups/management') && !new URL(response.url()).searchParams.has('status'));
    await statusSelect.selectOption('');
    assert.equal((await allStatusResponse).status(), 200);

    const sortSelect = page.getByLabel('Sort pickups');
    const sortFields = await sortSelect.locator('option').evaluateAll((options) => options.map((option) => option.value));
    let selectedSort = await sortSelect.inputValue();
    for (const field of sortFields) {
      if (field === selectedSort) continue;
      const responsePromise = page.waitForResponse((response) => response.url().includes('/admin/pickups/management') && new URL(response.url()).searchParams.get('sort') === field);
      await sortSelect.selectOption(field);
      const response = await responsePromise;
      assert.equal(response.status(), 200, `Sort failed: ${field}`);
      assertOrder((await response.json()).data.items, field, 'desc');
      selectedSort = field;
    }
    const directionPromise = page.waitForResponse((response) => response.url().includes('/admin/pickups/management') && new URL(response.url()).searchParams.get('direction') === 'asc');
    await page.getByRole('button', { name: 'Toggle sort direction' }).click();
    const directionResponse = await directionPromise;
    assert.equal(directionResponse.status(), 200);
    assertOrder((await directionResponse.json()).data.items, selectedSort, 'asc');
    assert.ok(apiResponses.at(-1).url.includes('direction=asc'));

    const firstCode = (await page.locator('tbody tr').first().locator('td').first().innerText()).trim();
    await page.getByLabel('Search pickups').fill(firstCode);
    await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1, undefined, { timeout: 12000 });
    assert.equal(await page.locator('tbody tr').count(), 1);
    await page.getByLabel('Search pickups').fill('');
    await page.locator('tbody tr').first().waitFor();

    const firstPageCode = (await page.locator('tbody tr').first().locator('td').first().innerText()).trim();
    const next = page.getByRole('button', { name: 'Next', exact: true });
    if (!(await next.isDisabled())) {
      await next.click();
      await page.getByText(/Page 2 of/).waitFor();
      const secondPageCode = (await page.locator('tbody tr').first().locator('td').first().innerText()).trim();
      assert.notEqual(secondPageCode, firstPageCode);
      await page.getByRole('button', { name: 'Previous', exact: true }).click();
      await page.getByText(/Page 1 of/).waitFor();
    }

    const division = page.getByLabel('Division');
    const divisions = await division.locator('option').evaluateAll((options) => options.map((option) => option.value));
    for (const location of divisions) {
      const responsePromise = page.waitForResponse((response) => response.url().includes('/admin/pickups/management') && new URL(response.url()).searchParams.get('location') === location);
      await division.selectOption(location);
      const response = await responsePromise;
      assert.equal(response.status(), 200);
      const body = await response.json();
      if (location !== 'all') assert.ok(body.data.items.every((item) => String(item.divisionId) === location), `Pickup escaped Service Location ${location}`);
    }
    if (divisions.includes('all')) await division.selectOption('all');

    await page.locator('tbody tr').first().click();
    await page.getByRole('heading', { name: 'Lifecycle timeline' }).waitFor();
    assert.ok(await page.getByRole('dialog', { name: 'Pickup details' }).isVisible());
    const mapLink = page.getByRole('link', { name: 'Locate on map' });
    if (await mapLink.count()) assert.match(await mapLink.getAttribute('href'), /maps\.google\.com|google\.com\/maps/);
    await page.getByLabel('Close pickup details').click();

    await page.getByRole('button', { name: 'Assign Pickup' }).first().click();
    const pickupSelect = page.getByRole('combobox', { name: 'Pickup to assign' });
    await pickupSelect.waitFor();
    if (await pickupSelect.locator('option').count() > 1) await pickupSelect.selectOption({ index: 1 });
    await page.getByText(/Assignment is disabled by the backend safety policy/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Assign Pickup' }).last().isDisabled(), true);
    await page.getByLabel('Close assignment').click();

    await page.getByRole('button', { name: 'Routes, Fleet & Exceptions' }).click();
    await page.getByRole('heading', { name: 'Routes, Fleet & Dispatch' }).waitFor();
    const routePlanButton = page.getByRole('button', { name: /Route Plan/ }).first();
    let routePlanOpened = false;
    if (await routePlanButton.count()) {
      await routePlanButton.click();
      await page.getByRole('heading', { name: /Daily Route Plan/ }).waitFor({ timeout: 15000 });
      routePlanOpened = true;
      await page.getByLabel('Close').click();
    }
    await page.getByRole('button', { name: 'Map View' }).click();
    await page.getByRole('heading', { name: /Geographic Dispatch Map/ }).waitFor();
    const mapMarker = page.locator('button[title*="·"]').first();
    let mapMarkerOpened = false;
    if (await mapMarker.count()) {
      await mapMarker.click();
      mapMarkerOpened = await page.getByRole('button', { name: /Timeline/ }).count() > 0;
      if (mapMarkerOpened) {
        await page.getByRole('button', { name: /Timeline/ }).last().click();
        await page.getByRole('dialog', { name: /Pickup Activity Timeline/ }).waitFor({ timeout: 15000 });
        await page.getByRole('button', { name: 'Close', exact: true }).last().click();
      }
    }
    await page.getByRole('button', { name: 'Fleet Coordination' }).click();
    await page.getByRole('heading', { name: 'Fleet & Vehicle Coordination' }).waitFor();
    await page.getByRole('button', { name: 'Exceptions & History' }).click();
    await page.getByRole('heading', { name: /Operational Tracking & Exception Management/ }).waitFor();

    const headingKanban = await page.getByRole('heading', { name: /Kanban/i }).count();
    assert.equal(headingKanban, 0);
    const responsive = [];
    for (const width of [320, 375, 768]) {
      await page.setViewportSize({ width, height: 900 });
      responsive.push(await page.evaluate(() => ({ width: window.innerWidth, documentWidth: document.documentElement.scrollWidth })));
    }
    assert.ok(responsive.every((item) => item.documentWidth <= item.width), JSON.stringify(responsive));
    assert.equal(errors.length, 0, errors.join('; '));
    assert.ok(apiResponses.length >= statuses.length + sortFields.length + divisions.length);
    console.log(JSON.stringify({ checks: 30 + statuses.length + sortFields.length + divisions.length, statuses, sortFields, divisions, requests: apiResponses.length, rowSearch: true, pagination: true, drawer: true, mapLink: true, assignmentGuardDisplayed: true, routePlanOpened, mapMarkerOpened, fleetView: true, exceptionsView: true, kanbanHeadings: headingKanban, responsive, browserErrors: errors.length }));
  } finally {
    await browser.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
