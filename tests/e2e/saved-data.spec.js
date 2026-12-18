// Current users' data lives in this browser's localStorage. Any change to the static app
// must still open it. The fixtures are real saved data from the current app.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
// E2E_ENTRY=next.html runs the same tests against the React app
const HOME = process.env.E2E_ENTRY || '.';

const raw = rel => readFileSync(new URL(`../fixtures/local-storage/${rel}`, import.meta.url), 'utf8');
const DB = raw('courtside-v1.json');
const LIVE = raw('courtside-live.json');

async function seed(page, entries) {
  // write the saved data before the app's first script runs, like a returning visitor
  await page.addInitScript(e => { if (!sessionStorage.getItem('seeded')) { for (const [k, v] of Object.entries(e)) localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, entries);
}

test('a returning user reopens their team mid-set, with nothing lost', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const saved = JSON.parse(DB), live = JSON.parse(LIVE);
  await seed(page, { 'courtside-v1': DB, 'courtside-live': LIVE });
  await page.goto(HOME);

  await expect(page.locator('.top .eyebrow')).toContainText(saved.teams[saved.cur].name);
  await expect(page.getByRole('tab', { name: 'Live set' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Point for us' })).toHaveText(String(live.us));
  await expect(page.getByRole('button', { name: 'Point for them' })).toHaveText(String(live.them));

  // every team is still there, and the stored teams are untouched by just opening the app
  await page.locator('[data-act="home"]').click();
  await expect(page.locator('.tcard')).toHaveCount(Object.keys(saved.teams).length);
  const after = JSON.parse(await page.evaluate(() => localStorage.getItem('courtside-v1')));
  for (const [id, t] of Object.entries(saved.teams)) {
    expect(after.teams[id].name).toBe(t.name);
    expect(after.teams[id].players).toEqual(t.players);
    expect(after.lineups[id]).toEqual(saved.lineups[id]);
  }
  expect(errors).toEqual([]);
});

test('data saved under the older storage key is read', async ({ page }) => {
  const saved = JSON.parse(DB);
  await seed(page, { 'svbc-lineup-builder-v1': DB });
  await page.goto(HOME);
  await expect(page.locator('.top .eyebrow')).toContainText(saved.teams[saved.cur].name);
});
