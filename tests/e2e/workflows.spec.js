// Full workflows a coach relies on. The React rebuild must pass the same checks.
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.errors = errors;
  await page.goto('.');
  await page.locator('.tcard [data-team]:not([data-act])').first().click();
});

test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
});

const spots = page => page.locator('.bd-court .tok').evaluateAll(gs => gs.map(g => `${g.dataset.id}@${g.getAttribute('transform')}`).join(' ') + ` lines:${document.querySelectorAll('.bd-court [data-line]').length}`);

async function drag(page, index, dx, dy) {
  await expect(page.locator('.bd-court.moving')).toHaveCount(0);      // wait for the slide animation
  const tok = page.locator('.bd-court .tok').nth(index);
  await tok.scrollIntoViewIfNeeded();
  const box = await tok.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 }); await page.mouse.up();
}

test('board edits save, and Undo steps back through each one to the original', async ({ page }) => {
  await page.getByRole('tab', { name: 'Board' }).click();
  const undo = page.locator('[data-act="bd-undo"]');
  await expect(undo).toBeDisabled();
  const s0 = await spots(page);

  await drag(page, 0, 60, 30);
  await expect.poll(() => spots(page)).not.toBe(s0);
  const s1 = await spots(page);
  await drag(page, 1, -50, 20);
  await expect.poll(() => spots(page)).not.toBe(s1);
  const s2 = await spots(page);
  await page.locator('.bd-court .tok').nth(2).click();              // tap: toggles an attack line
  await expect.poll(() => spots(page)).not.toBe(s2);
  const s3 = await spots(page);
  await page.locator('[data-act="bd-sr-reset"]').click();
  await page.locator('[data-act="bd-sr-reset-yes"]').click();
  await expect.poll(() => spots(page)).not.toBe(s3);

  // edits are saved: they survive a reload (undo history does not, by design)
  const s4 = await spots(page);
  await page.reload();
  await expect.poll(() => spots(page)).toBe(s4);
  await expect(undo).toBeDisabled();

  // make the same edits again, then undo each one
  await drag(page, 0, 40, 40);
  const t1 = await spots(page);
  await drag(page, 1, -40, 10);
  await expect.poll(() => spots(page)).not.toBe(t1);
  await undo.click();
  await expect.poll(() => spots(page)).toBe(t1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => spots(page)).toBe(s4);
  await expect(undo).toBeDisabled();
  await page.reload();
  await expect.poll(() => spots(page)).toBe(s4);
});

test('a full live set: setup, scoring, side-out rotation, sub, undo, reload, next set', async ({ page }) => {
  await page.getByRole('tab', { name: 'Live set' }).click();
  const slots = () => page.locator('.pzcourt .dchip').evaluateAll(cs => cs.map(c => c.dataset.drag).join(','));

  // setup: swap a bench player into a spot, starting rotation 2, opponent name
  const benchId = await page.locator('.bench .dchip').first().getAttribute('data-drag');
  await page.locator(`.bench .dchip[data-drag="${benchId}"]`).click();
  await page.locator('.pzcourt [data-drop="slot"]').first().click();
  await page.selectOption('#liveR', '2');
  await page.fill('#liveThem', 'Rivals');
  const start = await slots();
  expect(start).toContain(benchId);

  await page.getByRole('button', { name: 'We receive' }).click();
  const us = page.getByRole('button', { name: 'Point for us' });
  const them = page.getByRole('button', { name: 'Point for them' });
  const rot = page.getByRole('button', { name: 'Change rotation' });
  const notNow = async () => { if (await page.locator('[data-act="sub-no"]').count()) await page.locator('[data-act="sub-no"]').click(); };

  await expect(rot).toHaveText('2');
  await them.click(); await notNow();
  await expect(them).toHaveText('1');
  await expect(rot).toHaveText('2');                                  // they keep serving: no rotation
  await us.click(); await notNow();
  await expect(us).toHaveText('1');
  await expect(rot).toHaveText('3');                                  // side-out: we rotate
  await us.click(); await notNow();
  await expect(us).toHaveText('2');
  await expect(rot).toHaveText('3');                                  // we keep serving

  // substitution from the bench, then undo it
  await page.locator('[data-act="live-sub"]').first().click();
  await page.locator('[data-act="live-sub-pick"]').first().click();
  await expect(page.locator('.pill.mono')).toContainText('Subs 1 /');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.pill.mono')).toContainText('Subs 0 /');
  await expect(us).toHaveText('2');

  // the set survives a reload
  await page.reload();
  await expect(us).toHaveText('2');
  await expect(them).toHaveText('1');
  await expect(rot).toHaveText('3');
  await expect(page.locator('.log li').first()).toBeVisible();

  // next set starts from the same setup
  page.once('dialog', d => d.accept());
  await page.locator('[data-act="live-reset"]').click();
  await expect(page.locator('#liveR')).toHaveValue('2');
  await expect(page.locator('#liveThem')).toHaveValue('Rivals');
  expect(await slots()).toBe(start);
  await page.reload();
  await page.getByRole('tab', { name: 'Live set' }).click();
  expect(await slots()).toBe(start);
});

test('switching 6-2 / 5-1 mid-set keeps the same set and only changes the formation', async ({ page }) => {
  const tabs = page.locator('[data-lu]');
  await expect(tabs).toHaveCount(2);
  const [a, b] = [await tabs.nth(0).getAttribute('data-lu'), await tabs.nth(1).getAttribute('data-lu')];
  await page.getByRole('tab', { name: 'Live set' }).click();
  await page.getByRole('button', { name: 'We receive' }).click();
  const us = page.getByRole('button', { name: 'Point for us' }), them = page.getByRole('button', { name: 'Point for them' });
  const rot = page.getByRole('button', { name: 'Change rotation' });
  const notNow = async () => { if (await page.locator('[data-act="sub-no"]').count()) await page.locator('[data-act="sub-no"]').click(); };
  await us.click(); await notNow(); await them.click(); await notNow();
  const r = await rot.textContent();
  const base = () => page.locator('[data-act="live-sub"] b').allTextContents();
  const players = await base();

  const other = (await page.locator('[data-lu][aria-selected="true"]').getAttribute('data-lu')) === a ? b : a;
  await page.locator(`[data-lu="${other}"]`).click();
  await expect(us).toHaveText('1');                                   // same set: score, rotation and players stay
  await expect(them).toHaveText('1');
  await expect(rot).toHaveText(r);
  expect(await base()).toEqual(players);
  await expect(page.locator('.log li').first()).toContainText('Switched to');

  await page.getByRole('button', { name: 'Undo' }).click();          // undo steps back a point, not the lineup
  await expect(page.locator(`[data-lu="${other}"]`)).toHaveAttribute('aria-selected', 'true');
  await expect(us).toBeVisible();
});

test('Board shows the rule-problem summary and opens the rotation editor', async ({ page }) => {
  await expect(page.locator('[data-view="rot"]')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Board' }).click();
  await page.locator('[data-act="bd-edit"]').click();
  await expect(page.locator('[aria-label="Rotation 1 editor"]')).toBeVisible();
  await page.click('[data-act="close"]');
});

test('a planned sub is reversed at the opposite rotation, with the same popup', async ({ page }) => {
  await page.getByRole('tab', { name: 'Live set' }).click();
  const benchId = await page.locator('.bench .dchip').first().getAttribute('data-drag');
  const outId = await page.locator('.pzcourt .dchip').first().getAttribute('data-drag');
  await page.selectOption('#planIn', benchId);
  await page.selectOption('#planOut', outId);
  await page.selectOption('#planR', '2');
  await page.click('[data-act="plan-add"]');
  await expect(page.locator('.plan')).toContainText('R2 · back R5');
  await page.selectOption('#liveR', '1');
  await page.getByRole('button', { name: 'We receive' }).click();
  const us = page.getByRole('button', { name: 'Point for us' }), them = page.getByRole('button', { name: 'Point for them' });
  const rot = page.getByRole('button', { name: 'Change rotation' });
  const onCourt = () => page.locator('[data-act="live-sub"]').evaluateAll(() => JSON.parse(localStorage.getItem('courtside-live')).slots);

  await us.click();                                                   // side-out → R2: the planned sub comes up
  await expect(rot).toHaveText('2');
  await page.click('[data-act="sub-yes"]');
  expect(await onCourt()).toContain(benchId);
  for (const r of ['3', '4', '5']) { await them.click(); await us.click(); await expect(rot).toHaveText(r); if (r !== '5') await expect(page.locator('[data-act="sub-yes"]')).toHaveCount(0); }
  await expect(page.locator('#subPick')).toContainText('in for');      // R5: same popup, reversed
  await page.click('[data-act="sub-yes"]');
  expect(await onCourt()).toContain(outId);
  expect(await onCourt()).not.toContain(benchId);
  await expect(page.locator('.pill.mono')).toContainText('Subs 2 /');
});

test('a planned sub that was skipped is not reversed', async ({ page }) => {
  await page.getByRole('tab', { name: 'Live set' }).click();
  const benchId = await page.locator('.bench .dchip').first().getAttribute('data-drag');
  const outId = await page.locator('.pzcourt .dchip').first().getAttribute('data-drag');
  await page.selectOption('#planIn', benchId); await page.selectOption('#planOut', outId); await page.selectOption('#planR', '2');
  await page.click('[data-act="plan-add"]');
  await page.selectOption('#liveR', '1');
  await page.getByRole('button', { name: 'We receive' }).click();
  const us = page.getByRole('button', { name: 'Point for us' }), them = page.getByRole('button', { name: 'Point for them' });
  await us.click(); await page.click('[data-act="sub-no"]');
  for (let i = 0; i < 3; i++) { await them.click(); await us.click(); }
  await expect(page.getByRole('button', { name: 'Change rotation' })).toHaveText('5');
  await expect(page.locator('[data-act="sub-yes"]')).toHaveCount(0);
});
