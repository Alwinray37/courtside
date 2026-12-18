import { expect, test } from '@playwright/test';
// E2E_ENTRY=next.html runs the same tests against the React app
const HOME = process.env.E2E_ENTRY || '.';
test('smoke: every view and dialog renders without errors', async ({ page }) => {
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(HOME);
  await page.locator('.tcard').first().click();
  for (const v of ['rot', 'roster', 'calls', 'live', 'board']) { await page.click(`[data-view="${v}"]`); await page.waitForTimeout(150); }
  await page.click('[data-view="rot"]');
  await page.locator('[data-open]').first().click();
  await expect(page.locator('[aria-label^="Rotation 1 editor"]')).toBeVisible();
  await page.click('[data-go="3"]');
  await page.locator('[data-opt="0"]').click();
  await page.locator('[data-act="use-opt"]').click();
  await page.locator('[data-act="opt-undo"]').click();
  await page.locator('[data-act="pass-pre"]').first().click();
  await page.click('[data-act="ed-view"] >> nth=1');
  await page.click('[data-act="close"]');
  await page.click('[data-act="edit"]');
  await expect(page.locator('[aria-label="Lineup setup"]')).toBeVisible();
  await page.click('[data-sys="6-2"]');
  await page.click('[data-act="ds-add"]');
  await page.click('[data-act="dlg-build"]');
  await page.waitForTimeout(200);
  await page.click('[data-view="calls"]');
  await page.locator('[data-sx="0.5"]').click();
  await page.locator('.rchip[data-set]').first().click();
  await page.click('[data-act="retarget-undo"]');
  await page.click('[data-view="rot"]');
  expect(errs).toEqual([]);
});
