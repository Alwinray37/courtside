import { expect, test } from '@playwright/test';

async function startGame(page, serve = 'We serve') {
  await page.goto('.');
  await page.locator('.tcard [data-team]:not([data-act])').first().click();
  await page.getByRole('tab', { name: 'Live set' }).click();
  await page.fill('#liveThem', 'Rivals');
  await page.getByRole('button', { name: serve }).click();
}
const us = page => page.getByRole('button', { name: 'Point for us' });
const them = page => page.getByRole('button', { name: 'Point for them' });
const skipSub = async page => { if (await page.locator('[data-act="sub-no"]').count()) await page.locator('[data-act="sub-no"]').click(); };

/** the modal fits the screen with nothing to scroll, and no outcome label is cut off */
async function expectFits(page, sel) {
  const r = await page.evaluate(s => {
    const p = document.querySelector(s), sh = p.closest('.sheet'), b = p.getBoundingClientRect();
    const cut = [...p.querySelectorAll('.pm-o')].filter(x => x.scrollWidth > x.clientWidth + 1 || x.getBoundingClientRect().height > 50).map(x => x.textContent);
    const small = [...p.querySelectorAll('.pm-o,.se-btns .btn')].filter(x => x.getBoundingClientRect().height < 44).map(x => x.textContent);
    return { top: b.top, bottom: b.bottom, vh: innerHeight, scroll: p.scrollHeight - p.clientHeight, sheet: sh.scrollHeight - sh.clientHeight, cut, small };
  }, sel);
  expect(r.top).toBeGreaterThanOrEqual(0);
  expect(r.bottom).toBeLessThanOrEqual(r.vh + 0.5);
  expect(r.scroll).toBeLessThanOrEqual(0);
  expect(r.sheet).toBeLessThanOrEqual(0);
  expect(r.cut).toEqual([]);
  expect(r.small).toEqual([]);
}

test('log points by player, finish a set, start set 2, and see the game stats', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await startGame(page);
  await expect(page.locator('.setline')).toContainText('Set 1 · to 25');

  // a kill for the player in zone 4, then a hitting error for her
  await page.locator('[data-act="live-sub"]').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.locator('[data-act="stat"][data-code="kill"]').click();
  await expect(us(page)).toHaveText('1');
  await expect(page.locator('.lastpts li').first()).toContainText('Kill');
  await page.locator('[data-act="live-sub"]').first().click();
  await expect(page.getByRole('dialog')).toContainText('1 K · 0 err this set');
  await page.locator('[data-act="stat"][data-code="hit_err"]').click();
  await skipSub(page);
  await expect(them(page)).toHaveText('1');

  // team buttons: their error / their untouched kill
  await page.locator('[data-act="opp-error"]').click(); await skipSub(page);
  await expect(us(page)).toHaveText('2');
  await page.locator('[data-act="opp-kill"]').click(); await skipSub(page);
  await expect(them(page)).toHaveText('2');

  // undo takes the last point off
  await page.locator('[data-act="undo"]').click();
  await expect(them(page)).toHaveText('1');
  await expect(page.locator('.lastpts li')).toHaveCount(3);

  // reloading mid-set restores everything
  await page.reload();
  await expect(us(page)).toHaveText('2');
  await expect(them(page)).toHaveText('1');
  await expect(page.locator('.lastpts li')).toHaveCount(3);
  const rot = await page.getByRole('button', { name: 'Change rotation' }).textContent();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Change rotation' })).toHaveText(rot);

  // run the set out to 25
  for (let i = 0; i < 23; i++) { await page.locator('[data-act="opp-error"]').click(); await skipSub(page); }
  const end = page.getByRole('dialog', { name: 'Set complete' });
  await expect(end).toBeVisible();
  await expect(end.locator('.se-title')).toContainText('Set 1 ·');
  await expect(end.locator('.se-title')).toContainText('25-1');

  // undo from the set-complete screen reopens the set, then win it again
  await end.locator('[data-act="set-undo"]').click();
  await expect(end).toBeHidden();
  await expect(us(page)).toHaveText('24');
  await page.locator('[data-act="opp-error"]').click(); await skipSub(page);
  await end.locator('[data-act="set-save"]').click();

  // set 2 starts from the setup screen, as part of the same game
  await expect(page.locator('.gamebar')).toContainText('Game vs Rivals · sets 1-0 · Set 2 to 25');
  await page.getByRole('button', { name: 'We receive' }).click();
  await expect(page.locator('.setline')).toContainText('Set 2 · to 25 · sets 1-0');
  for (let i = 0; i < 25; i++) { await page.locator('[data-act="opp-error"]').click(); await skipSub(page); }
  const over = page.getByRole('dialog', { name: 'Game over' });
  await expect(over.locator('.se-title')).toContainText('wins 2-0');
  await over.locator('[data-act="set-save"]').click();

  // saved game: stats view opens, with set filters
  await expect(page.locator('.gs-title h2')).toContainText('vs Rivals');
  await expect(page.locator('.gs-title')).toContainText('W 2-0');
  await expect(page.locator('[data-act="game-filter"]')).toHaveCount(3);
  await expect(page.locator('.ptable tbody tr[data-act="player-row"]').first()).toBeVisible();
  await page.locator('[data-act="game-filter"][data-f="1"]').click();
  await expect(page.locator('.kpi').first()).toContainText('25-1');
  await page.locator('[data-act="player-row"]').first().click();
  await expect(page.locator('.pexp')).toBeVisible();

  // games list, then delete with a confirmation
  await page.locator('[data-act="games-back"]').click();
  await expect(page.locator('.gl-row')).toHaveCount(1);
  await expect(page.locator('.gl-row')).toContainText('W 2-0');
  await expect(page.locator('.gl-row')).toContainText('25-1, 25-0');
  await page.locator('[data-act="game-del"]').click();
  await page.locator('[data-act="game-del-yes"]').click();
  await expect(page.locator('.gl-row')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a game in progress can be resumed from the Games tab after the set is ended early', async ({ page }) => {
  await startGame(page, 'We receive');
  for (let i = 0; i < 3; i++) { await page.locator('[data-act="opp-error"]').click(); await skipSub(page); }
  // drop the live set (as if it was lost), keeping the saved game
  await page.evaluate(() => localStorage.removeItem('courtside-live'));
  await page.reload();
  await page.getByRole('tab', { name: 'Games' }).click();
  await expect(page.locator('.gl-row')).toContainText('Live 0-0');
  await page.locator('[data-act="game-resume"]').click();
  await page.locator('[data-act="live-resume"]').click();
  await expect(us(page)).toHaveText('3');
  await expect(page.locator('.setline')).toContainText('Set 1');
});

for (const [name, vp] of [['phone SE', { width: 375, height: 667 }], ['iPad landscape', { width: 1180, height: 820 }], ['iPad portrait', { width: 820, height: 1180 }]]) {
  test(`player modal and set-complete modal fit without scrolling (${name})`, async ({ page }) => {
    await page.setViewportSize(vp);
    await startGame(page);
    await page.locator('[data-act="live-sub"]').first().click();
    await expectFits(page, '.panel.pm');
    await page.locator('[data-act="live-sub-close"]').click();
    for (let i = 0; i < 12; i++) {   // a mix of outcomes so the review lists are full
      const code = ['kill', 'ace', 'block_kill', 'tip', 'dump', 'aced', 'serve_err', 'hit_err', 'blocked', 'shank', 'net_line', 'ball_handling'][i];
      await page.locator('[data-act="live-sub"]').nth(i % 6).click();
      await page.locator(`[data-act="stat"][data-code="${code}"]`).click(); await skipSub(page);
    }
    await page.locator('[data-act="opp-kill"]').click(); await skipSub(page);
    for (let i = 0; i < 40 && !(await page.getByRole('dialog', { name: 'Set complete' }).count()); i++) { await page.locator('[data-act="opp-error"]').click(); await skipSub(page); }
    await expect(page.getByRole('dialog', { name: 'Set complete' })).toBeVisible();
    await expectFits(page, '.panel.setend');
  });
}
