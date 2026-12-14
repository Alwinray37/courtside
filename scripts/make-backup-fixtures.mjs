// Generates backup fixtures from the current static app, through its real UI.
// The React app must import these files without losing meaning (see BACKLOG.md, Phase 0).
//
//   npm run build && node scripts/make-backup-fixtures.mjs
//
// Writes tests/fixtures/backups/*.json and tests/fixtures/local-storage/*.json.
// Regenerate only on purpose: the committed files are the compatibility contract.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const OUT = new URL('../tests/fixtures/', import.meta.url);
const PORT = 4175;
const BASE = `http://127.0.0.1:${PORT}/courtside/`;

// Fictional roster: two setters, three middles, a hitter who also plays opposite, two liberos, a DS.
const ROSTER = [
  '1, Avery Stone, S',
  '2, Blake Rivera, S',
  '3, Casey Nguyen, OH',
  '4, Devon Price, OH',
  '5, Emery Ford, M',
  '6, Finley Hart, M',
  '7, Gray Lopez, OPP, lefty',
  '8, Harper Quinn, OH/OPP, back row',
  '9, Indigo Shaw, M',
  '10, Jules Park, L',
  '11, Kai Brooks, L',
  '12, Logan Reed, DS, passer',
].join('\n');

const server = await preview({ preview: { host: '127.0.0.1', port: PORT, strictPort: true } });
const browser = await chromium.launch();
const errors = [];

async function freshPage() {
  // service workers off: each context starts from an empty browser, like a first visit
  const ctx = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block', viewport: { width: 1100, height: 1000 } });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE);
  await page.getByRole('heading', { name: 'Courtside' }).waitFor();
  return page;
}

async function goHome(page) {
  if (!(await page.locator('.tcard').count())) await page.locator('[data-act="home"]').click();
  await page.locator('.tcard').first().waitFor();
}

async function download(page, button) {
  await goHome(page);
  await page.locator('.home .more summary').click();
  await page.getByRole('button', { name: 'Backup & restore' }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: button }).click();
  const text = await readFile(await (await dl).path(), 'utf8');
  await page.locator('[data-act="bk-close"]').click();
  return JSON.parse(text);
}

async function save(rel, data) {
  const url = new URL(rel, OUT);
  await mkdir(new URL('.', url), { recursive: true });
  await writeFile(url, JSON.stringify(data, null, 2) + '\n');
  console.log('wrote', url.pathname.replace(/.*\/tests\//, 'tests/'));
}

async function dragToken(page, index, dx, dy) {
  const box = await page.locator('.bd-court .tok').nth(index).boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(300);
}

try {
  // 1. First visit: just the sample team (5-1 and 6-2 lineups, libero, DS sub).
  const p1 = await freshPage();
  await save('backups/sample-team.json', await download(p1, /All my teams/));
  await p1.context().close();

  // 2. A coach's own team with a lineup in every system, plus real edits.
  const page = await freshPage();
  await page.getByRole('button', { name: '+ Add your team' }).click();
  await page.fill('#tName', 'Fixture Club 16U');
  await page.fill('#tSeason', '2026-27');
  await page.fill('#tRoster', ROSTER);
  await page.locator('[data-act="tdlg-create"]').click();
  await page.getByRole('tab', { name: 'Roster' }).waitFor();

  for (const sys of ['5-1', '5-2', '6-2', '4-2']) {
    await page.locator('[data-act="new"]').click();
    await page.fill('#dName', `Fixture ${sys}`);
    await page.locator(`[data-sys="${sys}"]`).click();
    await page.locator('[data-act="dlg-build"]').click();
    const err = page.locator('.panel .err-text');
    if (await err.count()) throw new Error(`${sys}: ${await err.textContent()}`);
    await page.getByRole('tab', { name: 'Board' }).waitFor();
  }

  // Board edits on the 5-1: drag in rotation 1, an attack line in rotation 2, libero for OH saved.
  await page.locator('.lineups [data-lu]').first().click();
  await page.getByRole('tab', { name: 'Board' }).click();
  await dragToken(page, 0, 40, 25);
  await page.locator('.stepper [data-r="2"]').click(); await page.waitForTimeout(800);
  await page.locator('.bd-court .tok').nth(2).click(); await page.waitForTimeout(300);
  await page.check('input[name="bdlib"][value="oh"]');
  await page.locator('[data-act="bd-lib-save"]').click();

  // A finished set (saves liveStart on the lineup), then a set left in progress.
  await page.getByRole('tab', { name: 'Live set' }).click();
  await page.fill('#liveThem', 'Rivals VBC');
  await page.getByRole('button', { name: 'We receive' }).click();
  await page.getByRole('button', { name: 'Point for us' }).click();
  page.once('dialog', d => d.accept());
  await page.locator('[data-act="live-reset"]').click();
  await page.getByRole('button', { name: 'We serve' }).click();
  await page.getByRole('button', { name: 'Point for us' }).click();
  await page.getByRole('button', { name: 'Point for them' }).click();

  // Rename after creation.
  await page.locator('.top details.more summary').click();
  await page.locator('.top [data-act="team-edit"]').click();
  await page.fill('#tName', 'Fixture Club 16U Gold');
  await page.locator('[data-act="tdlg-save"]').click();

  // Raw browser storage, exactly as current users have it (guest-mode migration input).
  await page.waitForTimeout(400);
  const ls = await page.evaluate(() => ({ db: localStorage.getItem('courtside-v1'), live: localStorage.getItem('courtside-live') }));
  await save('local-storage/courtside-v1.json', JSON.parse(ls.db));
  await save('local-storage/courtside-live.json', JSON.parse(ls.live));

  // "Just <team>" is offered inside a team, so download it from there
  await page.locator('.top details.more summary').click();
  await page.getByRole('button', { name: 'Backup & restore' }).click();
  const one = page.waitForEvent('download');
  await page.getByRole('button', { name: /Just Fixture Club 16U Gold/ }).click();
  await save('backups/custom-four-systems.json', JSON.parse(await readFile(await (await one).path(), 'utf8')));
  await page.locator('[data-act="bk-close"]').click();
  await save('backups/all-teams.json', await download(page, /All my teams/));
  await page.context().close();

  if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
} finally {
  await browser.close();
  await new Promise(r => server.httpServer.close(r));
}
