// Backups and saved browser data are how current users keep (and later move) their teams.
// These tests pin today's behavior against the fixtures in tests/fixtures (see its README).
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
// E2E_ENTRY=next.html runs the same tests against the React app
const HOME = process.env.E2E_ENTRY || '.';

const fixture = rel => new URL(`../fixtures/${rel}`, import.meta.url);
const readJSON = rel => JSON.parse(readFileSync(fixture(rel), 'utf8'));
const BACKUPS = ['sample-team.json', 'custom-four-systems.json', 'all-teams.json'];

// Restoring changes these on purpose; everything else must survive unchanged.
function normalizeTeam(t) {
  const { updatedAt, sampleV, ...rest } = t;
  return { ...rest, source: rest.source === 'sample' ? 'backup' : rest.source };
}

async function openBackupDialog(page) {
  if (!(await page.locator('.tcard').count())) await page.locator('[data-act="home"]').click();
  await page.locator('.home .more summary').click();
  await page.getByRole('button', { name: 'Backup & restore' }).click();
  await expect(page.getByRole('dialog', { name: 'Backup' })).toBeVisible();
}

async function restoreFile(page, rel) {
  await openBackupDialog(page);
  await page.setInputFiles('#bkFile', fixture(rel).pathname);
  await expect(page.getByRole('dialog', { name: 'Backup' }).locator('.alert')).toContainText('Restored');
  const msg = await page.getByRole('dialog', { name: 'Backup' }).locator('.alert').textContent();
  await page.locator('[data-act="bk-close"]').click();
  return msg;
}

async function downloadAll(page) {
  await openBackupDialog(page);
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: /All my teams/ }).click();
  const data = JSON.parse(readFileSync(await (await dl).path(), 'utf8'));
  await page.locator('[data-act="bk-close"]').click();
  return data;
}

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.errors = errors;
  await page.goto(HOME);
  await expect(page.getByRole('heading', { name: 'Courtside' })).toBeVisible();
});

test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
});

for (const file of BACKUPS) {
  test(`${file} restores, opens every lineup and exports unchanged`, async ({ page }) => {
    const src = readJSON(`backups/${file}`);
    expect(await restoreFile(page, `backups/${file}`)).toContain(`Restored ${Object.keys(src.teams).length} team`);

    // every team and lineup renders on the Board and Rotations views
    for (const [id, team] of Object.entries(src.teams)) {
      await page.locator(`.tcard[data-team="${id}"] [data-team]:not([data-act])`).click();
      for (const L of src.lineups[id]) {
        if (src.lineups[id].length > 1) await page.locator(`[data-lu="${L.id}"]`).click();
        await page.getByRole('tab', { name: 'Board' }).click();
        await expect(page.locator('.bd-court .tok')).toHaveCount(6);
        await page.getByRole('tab', { name: 'Rotations' }).click();
        await expect(page.locator('[data-rot-card]')).toHaveCount(6);
      }
      await expect(page.locator('.top .eyebrow')).toContainText(team.name);
      await page.locator('[data-act="home"]').click();
    }

    // the export holds the same teams, players, lineups and rotations
    const out = await downloadAll(page);
    expect(Object.keys(out).sort()).toEqual(['app', 'exportedAt', 'lineups', 'teams', 'v']);
    expect(out.app).toBe('courtside');
    for (const [id, team] of Object.entries(src.teams)) {
      expect(normalizeTeam(out.teams[id])).toEqual(normalizeTeam(team));
      expect(out.lineups[id]).toEqual(src.lineups[id]);
    }
  });
}

test('restoring a team you already have replaces it and keeps the others', async ({ page }) => {
  await restoreFile(page, 'backups/custom-four-systems.json');
  const before = await page.locator('.tcard').count();

  await page.locator('.tcard', { hasText: 'Fixture Club 16U Gold' }).getByRole('button', { name: 'Rename' }).click();
  await page.fill('#tName', 'Renamed locally');
  await page.locator('[data-act="tdlg-save"]').click();
  await expect(page.locator('.tcard', { hasText: 'Renamed locally' })).toBeVisible();

  expect(await restoreFile(page, 'backups/custom-four-systems.json')).toContain('1 replaced');
  await expect(page.locator('.tcard')).toHaveCount(before);
  await expect(page.locator('.tcard', { hasText: 'Fixture Club 16U Gold' })).toBeVisible();
  await expect(page.locator('.tcard', { hasText: 'Renamed locally' })).toHaveCount(0);
});

test('backups from the older app name restore, pasted as text', async ({ page }) => {
  const old = { ...readJSON('backups/custom-four-systems.json'), app: 'sunshine-lineup-builder' };
  await openBackupDialog(page);
  await page.locator('.pastebox summary').click();
  await page.fill('#bkPaste', JSON.stringify(old));
  await page.locator('[data-act="bk-paste"]').click();
  await expect(page.getByRole('dialog', { name: 'Backup' }).locator('.alert')).toContainText('Restored 1 team');
});

test('a file that is not a backup is refused and changes nothing', async ({ page }) => {
  await expect.poll(() => page.evaluate(() => localStorage.getItem('courtside-v1'))).not.toBeNull();   // first save is debounced
  const before = await page.evaluate(() => localStorage.getItem('courtside-v1'));
  await openBackupDialog(page);
  await page.locator('.pastebox summary').click();
  await page.fill('#bkPaste', '{"hello":"world"}');
  await page.locator('[data-act="bk-paste"]').click();
  await expect(page.getByRole('dialog', { name: 'Backup' }).locator('.alert')).toContainText('isn’t a lineup backup');
  expect(await page.evaluate(() => localStorage.getItem('courtside-v1'))).toBe(before);
});

test('an active live set is not included in a backup', async ({ page }) => {
  await page.locator('.tcard [data-team]:not([data-act])').first().click();
  await page.getByRole('tab', { name: 'Live set' }).click();
  await page.getByRole('button', { name: 'We serve' }).click();
  await page.getByRole('button', { name: 'Point for us' }).click();

  const out = await downloadAll(page);
  expect(Object.keys(out).sort()).toEqual(['app', 'exportedAt', 'lineups', 'teams', 'v']);
  expect(JSON.stringify(out)).not.toContain('"serving"');
});
