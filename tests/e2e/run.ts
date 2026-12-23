/**
 * Browser check of the whole event, against the production build, a real database and the real worker.
 * Needs Google Chrome and a build first: npm run build && npm run test:e2e
 * Screenshots go to tests/e2e/output.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import pg from 'pg';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import sharp from 'sharp';
import { ensureLocalEnv } from '../../scripts/lib-env';
import { startMailCatcher } from '../../scripts/lib-mail';
import { hashSetupCode } from '@/server/setup-code';
import { AI_PORT, chooseTeammates } from './open';

ensureLocalEnv();
await import('dotenv/config');
const { startLocalDb } = await import('../../scripts/lib-db');
const OUT = 'tests/e2e/output';
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.rmSync('.data/e2e-storage', { recursive: true, force: true });

const url = new URL(process.env.DATABASE_URL!);
const server = await startLocalDb(new URL(url));
url.pathname = '/techsara_e2e';
const root = new URL(url);
root.pathname = '/postgres';
const sql = new pg.Client({ connectionString: root.toString() });
await sql.connect();
await sql.query('DROP DATABASE IF EXISTS techsara_e2e WITH (FORCE)');
await sql.query('CREATE DATABASE techsara_e2e');
await sql.end();
const env = { ...process.env, DATABASE_URL: url.toString(), APP_URL: BASE, MAIL_CATCHER_URL: 'smtp://localhost:12025', STORAGE_DRIVER: 'local', LOCAL_STORAGE_DIR: './.data/e2e-storage', ADMIN_SETUP_CODE_HASH: hashSetupCode('E2E-SETUP-CODE'), AI_BASE_URL: `http://127.0.0.1:${AI_PORT}` };
if (spawnSync('npx prisma migrate deploy', { env, shell: true, stdio: 'pipe' }).status !== 0) throw new Error('Migration failed');
const { inbox } = await startMailCatcher(12025, 18026);
const db = new pg.Client({ connectionString: url.toString() });
await db.connect();

const children: ChildProcess[] = [];
let closing = false;
const start = (args: string[], log: string) => {
  const out = fs.openSync(`${OUT}/${log}.log`, 'w');
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', out, out] });
  child.on('exit', (code, signal) => closing || console.log(`  !! the ${log} process stopped by itself (${signal ?? code})`));
  children.push(child);
};
start(['--report-on-fatalerror', '--report-uncaught-exception', `--report-dir=${OUT}`, 'node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], 'web');
start(['node_modules/tsx/dist/cli.mjs', 'worker/index.ts'], 'worker');

let passed = 0;
const ok = (condition: unknown, what: string) => {
  if (!condition) throw new Error(`Check failed: ${what}`);
  passed++;
  console.log(`  ok  ${what}`);
};
type Maybe<T> = T | false | null | undefined;
const until = async <T>(what: string, fn: () => Promise<Maybe<T>> | Maybe<T>, ms = 30_000): Promise<T> => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) {
    const value = await fn();
    if (value) return value as T;
  }
  throw new Error(`Timed out waiting for: ${what}`);
};
const q = async (text: string, params: unknown[] = []) => (await db.query(text, params)).rows;
const mail = (n: string) => `demo.${n}@techsarasolutions.com`;

let browser: Browser | undefined;
const problems: string[] = [];
// Counts the greetings that really played to people (silence is a tenth of a second and does not count), and notes when each part of the doll's entrance began. The browser runs muted.
const VOICE = `(() => {
  const play = HTMLMediaElement.prototype.play;
  window.said = 0;
  window.acts = [];
  HTMLMediaElement.prototype.play = function () {
    const started = play.call(this);
    started.then(() => { if (this.src.startsWith('blob:') && !(this.duration < 1)) window.said++; }, () => {});
    return started;
  };
  new MutationObserver(() => {
    const act = document.querySelector('dialog.welcome')?.dataset.act;
    if (act && act !== window.acts.at(-1)) window.acts.push(act);
    // She comes out on every page load. Only the tests about her let her.
    const open = document.querySelector('dialog.welcome[open]');
    if (open && !sessionStorage.getItem('test-doll')) setTimeout(() => open.close());
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-act'] });
})()`;
async function person(options: Parameters<Browser['newContext']>[0] = {}) {
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 }, baseURL: BASE, ...options });
  await context.addInitScript({ content: VOICE });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (e) => problems.push(`${page.url()}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`${page.url()}: ${m.text()}`));
  return { context, page };
}
const shot = (page: Page, name: string, fullPage = true) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage });
const lastMail = () => inbox[0]?.id ?? 0;
const codeTo = async (to: string, after: number) => {
  const message = await until(`code for ${to}`, () => inbox.find((m) => m.to === to && m.id > after && / code for /.test(m.subject)));
  return /\b(\d{6})\b/.exec(message.text)![1];
};
const heard = (page: Page) => page.evaluate(() => (window as unknown as { said: number }).said);
const acts = (page: Page) => page.evaluate(() => (window as unknown as { acts: string[] }).acts.join(' '));
/** Past the doll to the page itself. */
const enter = async (page: Page) => {
  await page.locator('.portal-shell').waitFor();
  if (await page.locator('dialog.welcome').count()) await page.keyboard.press('Escape');
  await page.locator('dialog.welcome').waitFor({ state: 'detached' });
};
const withDoll = (page: Page, on = true) => page.evaluate((v) => (v ? sessionStorage.setItem('test-doll', '1') : sessionStorage.removeItem('test-doll')), on);
const knock = (page: Page) => page.getByRole('button', { name: 'Knock on the door' }).click({ timeout: 60_000 });
const seated = (page: Page) => page.locator("dialog.welcome[data-act='done']").waitFor({ timeout: 60_000 });
const loaded = (page: Page, selector: string, count: number) =>
  until(`${count} images in ${selector}`, () => page.locator(selector).evaluateAll((all, n) => all.length === n && all.every((i) => (i as HTMLImageElement).naturalWidth > 0), count));

try {
  await until('web server', () => fetch(`${BASE}/api/health`).then((r) => r.ok, () => false), 60_000);
  browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--enable-gpu', '--use-angle=d3d11'] : ['--enable-unsafe-swiftshader']), '--autoplay-policy=document-user-activation-required'] });

  console.log('\nAccess before anyone exists');
  const guest = await person();
  for (const path of ['/admin', '/admin/employees', '/portal', '/portal/designs']) {
    await guest.page.goto(path);
    ok(guest.page.url().endsWith('/login'), `${path} sends a signed-out visitor to sign in`);
  }
  for (const path of ['/api/admin/roster/employees.csv', '/api/music']) ok((await guest.context.request.get(path)).status() === 401, `${path} refuses a signed-out visitor`);
  await guest.page.locator('canvas').waitFor();
  await guest.page.waitForTimeout(2500);
  await shot(guest.page, '01-sign-in');
  await guest.context.close();

  console.log('\nFirst admin');
  const boot = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/admin-bootstrap.ts', '--email', mail('admin'), '--name', 'Demo Admin'], { env, encoding: 'utf8' });
  const link = /(http\S+admin-link#\S+)/.exec(boot.stdout)?.[1];
  ok(link, 'the server console prints a one-time admin link');
  const admin = await person();
  await admin.page.goto(link!);
  await admin.page.getByRole('button', { name: 'Sign in as admin' }).click();
  await admin.page.waitForURL('**/admin');
  const replay = await person();
  await replay.page.goto(link!);
  await replay.page.getByRole('button', { name: 'Sign in as admin' }).click();
  await replay.page.getByText(/already used/).waitFor();
  ok(true, 'the admin link works once');
  await replay.context.close();

  const setup = await person();
  await setup.page.goto('/login');
  await setup.page.getByRole('button', { name: 'Use the admin setup code' }).click();
  await setup.page.getByLabel('Company email').fill(mail('admin'));
  await setup.page.getByLabel('Setup code').fill('nope');
  await setup.page.getByRole('button', { name: 'Sign in as admin' }).click();
  await setup.page.getByText(/setup code is not right/).waitFor();
  await setup.page.getByLabel('Setup code').fill('e2e-setup-code');
  await shot(setup.page, '01b-setup-code');
  await setup.page.getByRole('button', { name: 'Sign in as admin' }).click();
  await setup.page.waitForURL('**/admin');
  ok(true, 'the setup code signs the admin in without any email');
  await setup.context.close();

  const a = admin.page;
  const kit = { a, person, q, ok, until, mail, inbox, lastMail, codeTo, shot, enter, loaded };
  // npm run test:e2e -- --open checks only the second way to give feedback.
  if (process.argv.includes('--open')) {
    await chooseTeammates(kit);
    ok(!problems.length, `no browser errors${problems.length ? `:\n${[...new Set(problems)].join('\n')}` : ''}`);
    throw new Error('Only the second method was checked');
  }

  console.log('\n1. Import, register, publish');
  await a.goto('/admin/employees');
  await a.getByRole('button', { name: 'Import roster' }).click();
  const csv = fs.readFileSync('demo/roster.csv', 'utf8') + `X,Copy,${mail('nishtha').toUpperCase()},Engineering,,Yes\nY,Outsider,someone@gmail.com,Engineering,,Yes\n`;
  await a.getByLabel('CSV or Excel file').setInputFiles({ name: 'roster.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await a.getByText('Same email as row 4').waitFor();
  await a.getByText('@gmail.com is not an allowed domain').waitFor();
  await shot(a, '02-import-preview', false);
  await a.getByRole('button', { name: 'Import 3 people' }).click();
  await a.getByRole('link', { name: 'Nishtha Demo' }).waitFor();
  ok((await q('SELECT count(*)::int n FROM "Employee"'))[0].n === 3, 'three clean rows imported; duplicate and outside-domain rows skipped');

  // First the careful way, with an admin setting up the chain. Automatic chains are tested at the end.
  await a.goto('/admin/chains');
  await a.getByText('Waiting for Aarav Demo, Meera Demo, and Nishtha Demo to register.').waitFor();
  await shot(a, '02b-chains-automatic');
  await a.getByLabel('Start chains automatically').click();
  await a.getByText('Chains now wait for you to start them.').waitFor();
  const phoneView = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const people: Record<string, { context: BrowserContext; page: Page }> = {};
  for (const [name, full] of [['aarav', 'Aarav Demo'], ['meera', 'Meera Demo'], ['nishtha', 'Nishtha Demo']]) {
    const p = (people[name] = await person(name === 'nishtha' ? {} : phoneView));
    await p.page.goto('/register');
    ok((await p.page.getByLabel('Team name').getAttribute('placeholder')) === 'Jahnvi Team, Jaimin Team, Sakshi Team', `${full}: the team field shows the example names`);
    await p.page.getByLabel('Full name').fill(full);
    await p.page.getByLabel('Company email').fill(mail(name));
    await p.page.getByLabel('Company email').blur();
    await until('prefilled team', async () => (await p.page.getByLabel('Team name').inputValue()) === 'Sakshi Team');
    if (name === 'aarav') await shot(p.page, '03-register-mobile');
    if (name === 'aarav') await withDoll(p.page);
    const before = lastMail();
    await p.page.getByRole('button', { name: 'Email me a code' }).click();
    await p.page.getByLabel('6-digit code').fill(await codeTo(mail(name), before));
    await p.page.getByRole('button', { name: 'Continue' }).click();
    await p.page.waitForURL('**/portal');
    if (name === 'aarav') {
      const act = (a: string) => p.page.locator(`dialog.welcome[data-act='${a}']`).waitFor({ timeout: 60_000 });
      await act('knock');
      await shot(p.page, '04a-doll-house-mobile', false);
      await knock(p.page);
      await act('door');
      await act('speak');
      await p.page.waitForTimeout(1500);
      await shot(p.page, '04b-doll-middle-mobile', false);
      await seated(p.page);
      await p.page.waitForTimeout(2600);
      await shot(p.page, '04-welcome-mobile', false);
      ok((await acts(p.page)) === 'load knock door run speak aside done', 'after signing in there is a door to knock on, and the doll comes out, runs up, speaks and steps aside');
      ok((await p.page.locator('#welcome-words').innerText()).replace(/\s+/g, ' ').startsWith('Hey! Welcome Aarav to Techsara Feedback Chain & T-Shirt Reveal Event.'), 'the doll greets people by name');
      const button = (await p.page.getByRole('button', { name: 'Enter event' }).boundingBox())!;
      ok(button.y + button.height <= p.page.viewportSize()!.height, 'the enter button is in view on a phone without scrolling');
    }
    await withDoll(p.page, false);
    await enter(p.page);
    if (name === 'aarav') {
      await p.page.locator('main').getByText('Waiting for Meera Demo and Nishtha Demo to register.').waitFor();
      const circle = p.page.getByRole('list', { name: 'Who has registered in Sakshi Team' });
      ok((await circle.innerText()).replace(/\s+/g, ' ') === 'You Registered Meera Demo Not registered yet Nishtha Demo Not registered yet', 'the first to register sees that they are done, and who the team is waiting for');
      await p.page.waitForTimeout(1200);
      await shot(p.page, '04d-waiting-mobile', false);
      await circle.scrollIntoViewIfNeeded();
      await p.page.waitForTimeout(1200);
      await shot(p.page, '04e-waiting-circle-mobile', false);
      const wide = await person({ storageState: await p.context.storageState() });
      await wide.page.goto('/portal');
      await wide.page.locator('main').getByText('Waiting for Meera Demo and Nishtha Demo to register.').waitFor();
      await wide.page.waitForTimeout(1500);
      await shot(wide.page, '04f-waiting-desktop', false);
      await wide.page.getByRole('list', { name: 'Who has registered in Sakshi Team' }).scrollIntoViewIfNeeded();
      await wide.page.waitForTimeout(1500);
      await shot(wide.page, '04g-waiting-circle-desktop', false);
      await wide.context.close();
    }
  }
  ok((await q('SELECT count(*)::int n FROM "Employee" WHERE "registeredAt" IS NOT NULL'))[0].n === 3, 'all three registered by email code');
  await people.aarav.page.locator('main').getByText('Everyone in Sakshi Team has registered.').waitFor({ timeout: 6000 });
  ok((await people.aarav.page.getByRole('list', { name: 'Who has registered in Sakshi Team' }).innerText()).match(/Registered/g)!.length === 3, 'the first one saw the others arrive without touching the page');
  const late0 = await person();
  await late0.page.goto('/login');
  await late0.page.getByRole('button', { name: 'Email me a code' }).waitFor();
  ok((await late0.page.getByRole('button', { name: 'Use the admin setup code' }).count()) === 0, 'the setup code is gone once emailed codes work');
  await late0.page.route('**/login', async (route) => {
    if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 6500));
    await route.continue();
  });
  await late0.page.getByLabel('Company email').fill(mail('nobody'));
  await late0.page.getByRole('button', { name: 'Email me a code' }).click();
  await late0.page.getByText(/Still sending/).waitFor();
  await shot(late0.page, '04c-code-in-line', false);
  await late0.page.getByLabel('6-digit code').waitFor();
  ok(true, 'someone whose code takes long is asked to keep the page open, and then gets on');
  await late0.context.close();

  // First the careful way, with an admin checking each set. Automatic release is tested at the end.
  await a.goto('/admin/designs');
  await a.getByLabel('Send designs to employees automatically').click();
  await a.getByText('Designs now wait for you to release them.').waitFor();
  await a.goto('/admin/chains');
  await a.getByRole('button', { name: 'Set up chain' }).click();
  await a.waitForURL('**/admin/chains/*');
  const order0 = ['Aarav Demo', 'Meera Demo', 'Nishtha Demo'];
  await a.getByRole('heading', { name: 'Order' }).waitFor();
  for (const [target, name] of order0.entries()) {
    for (;;) {
      const names = await a.locator('section[aria-label="Chain order"] li span.font-medium').allTextContents();
      if (names.indexOf(name) <= target) break;
      await a.getByRole('button', { name: `Move ${name} up` }).click();
    }
  }
  await a.waitForTimeout(600);
  await shot(a, '05-chain-draft');
  await a.getByRole('button', { name: 'Publish now' }).click();
  await a.getByText('Chain published. The first turn is open.').waitFor();
  const statuses = async () => (await q('SELECT status::text s FROM "ChainTurn" WHERE status <> \'CANCELLED\' ORDER BY position')).map((r) => r.s).join();
  ok((await statuses()) === 'OPEN,PENDING,PENDING', 'A → B → C → A published with only the first turn open');

  console.log('\n2. Turns, overdue and extension');
  await people.meera.page.goto('/portal/feedback');
  await people.meera.page.getByText('Aarav Demo is writing now').waitFor();
  ok((await people.meera.page.locator('textarea').count()) === 0, 'the second person cannot write before their turn');
  await until('turn email', () => inbox.find((m) => m.to === mail('aarav') && /Your turn/.test(m.subject)));
  ok(true, 'the worker emailed the first person');
  await db.query('UPDATE "ChainTurn" SET "deadlineAt" = (now() AT TIME ZONE \'UTC\') - interval \'2 hours\' WHERE status = \'OPEN\'');
  await until('overdue alert', () => inbox.find((m) => m.to === mail('admin') && /Overdue: Aarav/.test(m.subject)), 40_000);
  ok(inbox.filter((m) => /Overdue/.test(m.subject)).length === 1, 'the admin got one overdue alert');
  await a.goto('/admin');
  const late = a.getByRole('link', { name: /Aarav Demo is 2 h.*overdue/ });
  await late.waitFor();
  await shot(a, '06-overview-overdue');
  await late.click();
  await a.getByRole('button', { name: 'Extend' }).click();
  await a.getByRole('button', { name: 'Save deadline' }).click();
  await a.getByText('Deadline extended.').waitFor();
  ok((await q('SELECT "deadlineAt" > (now() AT TIME ZONE \'UTC\') AS good FROM "ChainTurn" WHERE status = \'OPEN\''))[0].good, 'the extension moved the deadline and kept the turn open');
  ok((await q('SELECT count(*)::int n FROM "Activity" WHERE action = \'turn.deadline_changed\' AND before IS NOT NULL AND after IS NOT NULL'))[0].n === 1, 'the change is in the audit trail with old and new values');

  const write = async (name: string, strength: string, example: string, line: string) => {
    const { page } = people[name];
    await page.goto('/portal/feedback');
    await page.getByLabel(/one strength/).fill(strength);
    await page.getByLabel(/specific example/).fill(example);
    await page.getByLabel(/one short line/).fill(line);
    if (name === 'aarav') await shot(page, '07-feedback-mobile');
    await page.getByRole('button', { name: 'Review and submit' }).click();
    await page.getByRole('button', { name: 'Submit feedback' }).dblclick();
    await page.getByRole('heading', { name: /Your feedback for/ }).waitFor();
  };
  await people.meera.page.goto('/portal/feedback');
  await people.meera.page.getByText('Aarav Demo is writing now').waitFor();
  await people.nishtha.page.goto('/portal');
  await write('aarav', 'Generous teacher', 'Stayed late to walk two new joiners through the deployment process.', 'Explains it until it clicks');
  ok((await statuses()) === 'SUBMITTED,OPEN,PENDING', 'a double-clicked submit advanced exactly one turn');
  await people.meera.page.getByLabel(/one strength/).waitFor({ timeout: 6000 });
  ok(true, 'the next person’s open page turns into the form by itself, within seconds');
  await people.nishtha.page.locator('main').getByText('Meera Demo is writing now').first().waitFor({ timeout: 6000 });
  ok(true, 'and the rest of the team sees who is writing now');
  await people.meera.page.getByLabel(/one strength/).fill('Half a thought');
  let fetched = 0;
  people.meera.page.on('response', (r) => r.url().includes('/portal/feedback?_rsc') && fetched++);
  await q(`INSERT INTO "Activity" ("actorName", action, summary, "entityType", "entityId") SELECT 'Test', 'chain.revised', 'Test', 'Chain', id FROM "Chain"`);
  await until('the page to update', () => fetched > 0);
  await people.meera.page.waitForTimeout(800);
  ok((await people.meera.page.getByLabel(/one strength/).inputValue()) === 'Half a thought', 'an update leaves what someone is typing alone');
  await people.meera.page.goto('/portal');
  await people.meera.page.getByRole('heading', { name: /your turn/i }).waitFor();
  await shot(people.meera.page, '08-home-mobile');
  await write('meera', 'Calm problem solver', 'When the Friday release broke, she traced the fault and talked everyone through the fix.', 'Keeps her head when everything is on fire');
  const m = people.meera.page;
  await m.getByRole('button', { name: 'Edit feedback' }).click();
  await m.getByLabel(/specific example/).fill('When the Friday release broke, she found the fault in minutes and calmly talked everyone through the fix.');
  await m.waitForTimeout(500);
  await shot(m, '08b-edit-feedback-mobile', false);
  await m.getByRole('button', { name: 'Review changes' }).click();
  await m.getByRole('button', { name: 'Save changes' }).click();
  await m.getByText('Your changes are saved.').waitFor();
  await m.getByText('found the fault in minutes').waitFor();
  ok((await q('SELECT count(*)::int n FROM "Feedback" f JOIN "Employee" e ON e.id = f."authorId" WHERE e.email = $1', [mail('meera')]))[0].n === 2 && (await statuses()) === 'SUBMITTED,SUBMITTED,OPEN', 'submitted feedback can be changed, without reopening the turn');
  await people.nishtha.page.goto('/portal');
  await people.nishtha.page.getByRole('heading', { name: /your turn/i }).waitFor();
  await people.nishtha.page.waitForTimeout(600);
  await shot(people.nishtha.page, '09-home-desktop');
  await write('nishtha', 'Sharp eye for detail', 'Spotted the billing rounding error that three reviews had missed.', 'Finds the bug before it finds you');
  ok((await statuses()) === 'SUBMITTED,SUBMITTED,SUBMITTED', 'the circle is complete');

  console.log('\n3. Designs for Nishtha');
  const set = await until<{ id: string }>('designs from the worker', async () => (await q('SELECT s.id FROM "DesignSet" s JOIN "Employee" e ON e.id = s."employeeId" WHERE e.email = $1', [mail('nishtha')]))[0]);
  const specs = await q('SELECT d.slot, r.spec, r.id FROM "Design" d JOIN "DesignRevision" r ON r.id = d."currentRevisionId" WHERE d."setId" = $1 ORDER BY slot', [set.id]);
  ok(specs.length === 3 && new Set(specs.map((s) => s.spec.layout)).size === 3, 'exactly three designs with three layouts');
  ok(JSON.stringify(specs).includes('Keeps her head') && !JSON.stringify(specs).includes('Finds the bug'), 'they use what Nishtha received, not what she wrote');
  await people.nishtha.page.goto('/portal/designs');
  await people.nishtha.page.getByText('Your designs aren’t ready yet').waitFor();
  ok((await people.nishtha.context.request.get(`/api/art/${specs[1].id}/back`)).status() === 404, 'unreleased artwork is hidden from its own employee');

  console.log('\n6a. Logo and music in the dashboard');
  const logo = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="500"><path d="M60 80h380v90H300v270H200V170H60z" fill="#fff"/><circle cx="640" cy="260" r="140" fill="none" stroke="#a9dcff" stroke-width="60"/><path d="M900 80h760v90H900zM900 215h560v90H900zM900 350h660v90H900z" fill="#fff"/></svg>')).png().toBuffer();
  await a.goto('/admin/branding');
  await a.getByLabel('Logo for the website').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: logo });
  await a.getByRole('img', { name: 'Current logo for the website' }).waitFor();
  ok((await fetch(`${BASE}/api/logo`)).ok, 'the site logo is live');
  const brandView = await person();
  await brandView.page.goto('/login');
  await brandView.page.getByText('Techsara Consulting Pvt Ltd').first().waitFor();
  ok(await brandView.page.locator('main img').first().evaluate((el: HTMLImageElement) => el.naturalWidth > 0), 'the logo and the company name stand together on the sign-in page');
  await brandView.page.waitForTimeout(3500);
  await shot(brandView.page, '09b-sign-in-branded');
  await brandView.context.close();
  const site = a.getByTestId('site-shirt');
  await site.getByLabel('Space between logo and name').fill('1');
  await site.getByLabel('Up and down').fill('4');
  await site.getByLabel('Size').fill('6');
  await site.getByLabel('Left to right').fill('-2');
  await a.waitForTimeout(600);
  await site.screenshot({ path: `${OUT}/09c-website-shirt.png` });
  await site.getByRole('button', { name: 'Save website T-shirt' }).click();
  await a.getByText('Website T-shirt saved.').waitFor();
  const moved = await person();
  await moved.page.goto('/login');
  await moved.page.waitForTimeout(4500);
  await shot(moved.page, '09d-sign-in-moved');
  // The middle of the shirt, below the print and above the ribbon.
  const cloth = async () => {
    const { x, y, width, height } = (await moved.page.locator('section').first().locator('[aria-hidden=true]').last().boundingBox())!;
    const { channels } = await sharp(await moved.page.screenshot({ clip: { x: x + width * 0.45, y: y + height * 0.56, width: 20, height: 14 } })).stats();
    return channels.slice(0, 3).reduce((sum, c) => sum + c.mean, 0) / 3;
  };
  const shades: number[] = [];
  for (let i = 0; i < 14; i++) {
    shades.push(Math.round(await cloth()));
    if (i === 6) await shot(moved.page, '09e-sign-in-colour');
    await moved.page.waitForTimeout(1300);
  }
  ok(Math.max(...shades) > 170 && Math.min(...shades) < 90, `the website T-shirt changes through light and dark colours (${shades.join(' ')})`);
  await moved.context.close();
  ok((await q(`SELECT value->'siteShirt' v FROM "Setting" WHERE key = 'branding'`))[0].v.topIn === 4, 'the logo and name on the website T-shirt can be moved');
  await site.getByRole('button', { name: 'Reset' }).click();
  await site.getByRole('button', { name: 'Save website T-shirt' }).click();
  await until('the reset', async () => (await q(`SELECT value->'siteShirt' v FROM "Setting" WHERE key = 'branding'`))[0].v.topIn === 1.5);
  await a.getByLabel('For dark shirts').setInputFiles({ name: 'print.png', mimeType: 'image/png', buffer: logo });
  await a.getByRole('img', { name: 'Current for dark shirts' }).waitFor();
  const seconds = 8;
  const wav = Buffer.alloc(44 + 44100 * 2 * seconds);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(44100, 24); wav.writeUInt32LE(88200, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < 44100 * seconds; i++) wav.writeInt16LE(Math.round(Math.sin((i / 44100) * 2 * Math.PI * 220) * 3000), 44 + i * 2);
  await a.getByLabel('Upload track').setInputFiles({ name: 'theme.wav', mimeType: 'audio/wav', buffer: wav });
  await a.getByText('Current track: theme.wav').waitFor();
  await a.getByLabel('Default volume').fill('42');
  await a.getByRole('button', { name: 'Preview at this volume' }).click();
  await until('volume preview', () => a.getByTestId('music-panel').locator('audio').evaluate((el: HTMLAudioElement) => !el.paused && Math.abs(el.volume - 0.42) < 0.01));
  ok(true, 'the admin preview plays at the chosen volume');
  await a.getByRole('button', { name: 'Stop preview' }).click();
  await a.getByRole('button', { name: 'Save music settings' }).click();
  await a.getByText('Music settings saved.').waitFor();
  await a.getByRole('button', { name: /Apply to 3 draft sets/ }).click();
  await a.getByText('Drafts updated.').waitFor();
  await a.waitForTimeout(1500);
  await shot(a, '10-branding');

  console.log('\n6a2. Site colours');
  await a.getByRole('radio', { name: 'From your logo' }).waitFor();
  ok(true, 'a colour theme taken from the uploaded logo is on offer');
  await a.getByRole('radio', { name: 'Royal purple' }).click();
  await a.getByRole('radio', { name: 'Royal purple' }).scrollIntoViewIfNeeded();
  await shot(a, '10b-theme-picker', false);
  await a.getByRole('button', { name: 'Save event' }).click();
  await a.getByText('Event saved.').waitFor();
  const purple = await person({ storageState: await people.nishtha.context.storageState() });
  await purple.page.goto('/portal');
  await enter(purple.page);
  const colours = () => purple.page.evaluate(() => ['--bg', '--accent', '--ink', '--muted'].map((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()).join(' '));
  ok((await colours()) === '#13082a #c6a8ff #f0e8ff #aca3ce', 'the whole site turns purple, text colours included');
  ok((await purple.page.locator('meta[name=theme-color]').getAttribute('content')) === '#13082a', 'and so does the phone’s address bar');
  await purple.page.waitForTimeout(1500);
  await shot(purple.page, '10c-purple-home');
  await purple.page.setViewportSize({ width: 390, height: 844 });
  await purple.page.waitForTimeout(800);
  await shot(purple.page, '10d-purple-phone', false);
  await purple.context.close();
  await a.getByRole('radio', { name: 'Night blue' }).click();
  await a.getByRole('button', { name: 'Save event' }).click();
  await until('the blue theme again', async () => (await q(`SELECT value->>'background' v FROM "Setting" WHERE key = 'event'`))[0].v === '#071426');

  console.log('\n6b. T-shirt defaults');
  await a.goto('/admin/shirts');
  await a.getByRole('img', { name: 'Preview of this default design' }).waitFor();
  await a.waitForTimeout(700);
  await shot(a, '10a-front-logo');
  await a.getByLabel('Front design').selectOption({ label: 'Text' });
  await a.getByLabel('Front text').fill('Techsara\n2026');
  await a.getByRole('tab', { name: 'Design 3' }).click();
  await a.getByLabel('Lettering').selectOption({ label: 'Classic serif' });
  // Nothing saved yet: applying has to save first.
  await a.getByRole('button', { name: 'Use these designs for 3 people with designs already' }).click();
  await a.getByRole('button', { name: 'Save and apply' }).click();
  await a.getByText('Everyone who has not ordered now has these designs.').waitFor();
  const applied = await q('SELECT d.slot, r.spec FROM "Design" d JOIN "DesignRevision" r ON r.id = d."currentRevisionId"');
  ok(applied.length === 9 && applied.every((x) => x.spec.frontText?.text === 'Techsara\n2026' && (x.slot !== 3 || x.spec.font === 'serif')), 'the new front and lettering reached everyone');
  await a.getByRole('tab', { name: 'Front' }).click();
  await a.waitForTimeout(900);
  await a.getByRole('button', { name: 'Add shirt type' }).click();
  await a.getByLabel('Shirt type 2').fill('Oversized');
  await a.getByRole('button', { name: 'Save options' }).click();
  await a.getByText('Shirt options saved.').waitFor();
  await a.getByLabel('Default colour').selectOption({ label: 'Navy' });
  await a.getByRole('button', { name: 'Save employee choices' }).click();
  await a.getByText('Employee choices saved.').waitFor();
  await a.reload();
  ok((await a.getByLabel('Default colour').evaluate((el: HTMLSelectElement) => el.selectedOptions[0]?.text)) === 'Navy', 'choices made right after saving shirt options are kept');
  await a.getByRole('img', { name: 'Preview of this default design' }).waitFor();
  await a.waitForTimeout(600);
  await shot(a, '10b-shirt-defaults');

  await a.goto(`/admin/designs/${set.id}`);
  await a.getByRole('tab', { name: 'Design 2' }).click();
  await a.getByLabel('Headline').fill('Calm under fire');
  await a.getByText('Unsaved preview').waitFor();
  await shot(a, '11-design-editor');
  await a.getByRole('button', { name: 'Save new revision' }).click();
  await a.getByText('Revision 4', { exact: true }).waitFor();
  await a.getByRole('button', { name: 'Approve all three' }).click();
  await a.getByRole('button', { name: 'Release to employee' }).click();
  await a.getByText('Released. The employee gets an email.').waitFor();
  await until('designs email', () => inbox.find((m) => m.to === mail('nishtha') && /T-shirt has been released/.test(m.subject)));
  ok(true, 'reviewed, edited, approved, released and emailed');
  const designsMail = inbox.find((m) => m.to === mail('nishtha') && /T-shirt has been released/.test(m.subject))!;
  ok((designsMail.html.match(/src="data:image\/(png|jpeg);base64,/g) ?? []).length === 2 && !designsMail.html.includes('cid:'), 'the email carries the uploaded logo and a picture of the three shirts');

  console.log('\n4. Nishtha chooses Design 2, M, Navy');
  const n = people.nishtha.page;
  await n.goto('/portal/designs');
  await loaded(n, '[role=radio] img', 6);
  await n.getByRole('radio', { name: 'Design 2' }).click();
  await n.getByLabel('Size', { exact: true }).selectOption({ label: 'M' });
  ok((await n.getByLabel('Colour', { exact: true }).evaluate((el: HTMLSelectElement) => el.selectedOptions[0]?.text)) === 'Navy', 'the default colour is chosen in advance');
  await n.getByLabel('Shirt type').selectOption({ label: 'Oversized' });
  await n.waitForTimeout(2500);
  await shot(n, '12-choose');
  await n.getByRole('button', { name: 'Review my T-shirt' }).click();
  await n.getByRole('button', { name: 'Submit for Printing' }).waitFor();
  await n.waitForTimeout(400);
  await shot(n, '13-summary', false);
  await n.getByRole('button', { name: 'Submit for Printing' }).click();
  await n.waitForURL('**/portal/reveal');
  const reveal = n.getByTestId('reveal');
  const phase = () => reveal.getAttribute('data-phase');
  await until('reveal starts', async () => (await phase()) === 'playing', 60_000);
  await n.waitForTimeout(1800);
  await shot(n, '14-reveal-front', false);
  await until('reveal ends on the back', async () => (await phase()) === 'done', 120_000);
  await shot(n, '15-reveal-back', false);
  const [order] = await q('SELECT o.reference, o.id, r."designSlot", r.size, r."colourName", r.quantity, r."submittedAt", r."designRevisionId" FROM "ShirtOrder" o JOIN "OrderRevision" r ON r."orderId" = o.id');
  ok(order.designSlot === 2 && order.size === 'M' && order.colourName === 'Navy' && order.quantity === 1 && order.submittedAt, 'saved Design 2, M, Navy, quantity one, with a timestamp');
  await people.meera.page.goto('/portal/feedback');
  await people.meera.page.getByText('Nishtha has submitted their T-shirt for printing, so this is final now.').waitFor();
  ok(!(await people.meera.page.getByRole('button', { name: 'Edit feedback' }).count()), 'once Nishtha has submitted her T-shirt, feedback about her is final');
  // A browser with an empty cache, opened straight on the reveal, so every artwork request belongs to it.
  const fresh = await person({ storageState: await people.nishtha.context.storageState() });
  const textures: string[] = [];
  fresh.page.on('request', (r) => r.url().includes('/api/art/') && textures.push(r.url()));
  await fresh.page.goto('/portal/reveal');
  await until('the reveal’s artwork', () => textures.length >= 2);
  await fresh.context.close();
  ok(textures.length >= 2 && textures.every((t) => t.includes(order.designRevisionId)), 'the 3D textures come from the ordered artwork revision');
  await n.getByRole('button', { name: 'Replay' }).click();
  await until('replay', async () => (await phase()) === 'playing');
  ok(true, 'Replay restarts the reveal');

  console.log('\n6b. Music in the portal');
  const music = n.getByTestId('music');
  const audio = () => music.evaluate((el: HTMLAudioElement) => ({ paused: el.paused, volume: el.volume, muted: el.muted, time: el.currentTime }));
  ok((await audio()).paused, 'music never starts by itself');
  await n.getByRole('button', { name: 'Play music' }).click();
  await until('fade to the admin volume', async () => { const s = await audio(); return !s.paused && Math.abs(s.volume - 0.42) < 0.02; }, 60_000);
  ok(true, 'music plays at the admin volume after a click');
  await music.evaluate((el) => void ((el as unknown as { mark: number }).mark = 1));
  const t0 = (await audio()).time;
  await n.getByRole('link', { name: 'Home', exact: true }).click();
  await n.getByRole('heading', { name: /Great pick/ }).waitFor();
  const after = await music.evaluate((el: HTMLAudioElement) => ({ same: (el as unknown as { mark?: number }).mark === 1, paused: el.paused, time: el.currentTime }));
  ok(after.same && !after.paused && after.time !== t0, 'playback continues through navigation');
  await n.getByRole('button', { name: 'Mute music' }).click();
  await n.reload();
  await n.getByRole('button', { name: 'Unmute music' }).waitFor();
  ok((await audio()).muted, 'the mute choice is remembered after a reload');

  console.log('\n6c. Static reveal');
  const session = await people.nishtha.context.storageState();
  await until('the greetings to be recorded', async () => (await q(`SELECT count(*)::int n FROM "Asset" WHERE kind = 'VOICE'`))[0].n === 5, 180_000);
  const spoken = await people.nishtha.context.request.get('/api/greeting');
  const someone = await people.aarav.context.request.get('/api/greeting');
  const [hers, his] = [await spoken.body(), await someone.body()];
  ok(spoken.headers()['content-type'] === 'audio/wav' && hers.length > 6 * 48000 && hers.length < 14 * 48000 && !hers.equals(his), 'each person has their own recorded greeting');
  ok((await fetch(`${BASE}/api/greeting`)).status === 401, 'the greeting is for signed-in people only');
  ok((await (await fetch(`${BASE}/api/health?voice`)).json()).voice === 'ready', 'the health check says the voice is ready');
  await a.goto('/admin/branding');
  await a.getByTestId('voice-status').getByText('The doll’s voice is ready for everyone').waitFor();
  await a.getByTestId('voice-status').scrollIntoViewIfNeeded();
  await shot(a, '15d-voice-status', false);
  for (const sizes of [[[1920, 1080], [1440, 900], [1366, 650]], [[1024, 768], [820, 1180], [844, 390]], [[390, 664], [375, 553], [320, 568]]]) await Promise.all(sizes.map(async ([width, height]) => {
    const hello = await person({ viewport: { width, height }, storageState: { ...session, origins: [] } });
    // The test tool's own scripts count as clicks, so only a real one may.
    await hello.context.addInitScript({ content: "let tapped = false; addEventListener('pointerdown', () => (tapped = true), true); const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { return tapped ? play.call(this) : Promise.reject(new DOMException('', 'NotAllowedError')); }; sessionStorage.setItem('test-doll', '1');" });
    await hello.page.goto('/portal');
    await knock(hello.page);
    await hello.page.locator("dialog.welcome[data-act='speak']").waitFor({ timeout: 60_000 });
    await hello.page.waitForTimeout(900);
    const middle = await hello.page.locator('.doll').evaluate((el) => {
      const d = el.getBoundingClientRect();
      return Math.abs(d.left + d.width / 2 - innerWidth / 2) < 12 && d.top >= 0 && d.bottom <= innerHeight + 1 && d.height > Math.min(innerHeight * 0.7, innerWidth);
    });
    // Her words beside her, lighting up as she says them, fully on screen.
    await hello.page.waitForTimeout(1200);
    const bubble = await hello.page.locator('.say').evaluate((el) => {
      const b = el.getBoundingClientRect();
      return { inside: b.left >= 0 && b.right <= innerWidth + 1 && b.top >= 0 && b.bottom <= innerHeight + 1, lit: el.querySelectorAll('.said, .saying').length, faint: el.querySelectorAll('.coming').length };
    }).catch(() => null);
    if (width === 1440) await shot(hello.page, '15a-doll-middle', false);
    if (width === 390 || width === 844) await shot(hello.page, `15a-doll-words-${width}`, false);
    ok(bubble?.inside && bubble.lit > 0 && bubble.faint > 0, `her words show beside her as she says them, on screen at ${width} × ${height}`);
    await seated(hello.page);
    await hello.page.waitForTimeout(2800);
    await shot(hello.page, `15b-welcome-${width}`, false);
    const fit = await hello.page.locator('dialog[open]').evaluate((el) => {
      const [doll, title, button] = ['.doll', '#welcome-title', '.btn-primary'].map((s) => el.querySelector(s)!.getBoundingClientRect());
      const logo = el.querySelector('img');
      return { over: el.scrollWidth - el.clientWidth, button: document.activeElement === el.querySelector('.btn-primary') && button.bottom <= innerHeight, logo: !!logo && logo.naturalWidth > 0 && el.textContent!.includes('Techsara Consulting'), left: doll.left >= 0 && doll.left + doll.width / 2 < title.left + title.width / 2 && doll.right <= button.left + 12 };
    });
    ok(middle && (await heard(hello.page)) === 1, `the doll fills the middle of the screen and is heard at ${width} × ${height}`);
    ok(fit.over <= 0 && fit.logo && fit.left && fit.button, `then logo, company name and button are clear, with her on the left, at ${width} × ${height}`);
    await hello.context.close();
  }));
  // Nishtha muted the music earlier, which never mutes the doll. She has also entered the event, which these visitors have not.
  const arriving = { ...session, origins: session.origins.map((o) => ({ ...o, localStorage: o.localStorage.filter((x) => x.name !== 'techsara-entered') })) };
  const again = await person({ storageState: arriving });
  await again.context.addInitScript({ content: "sessionStorage.setItem('test-doll', '1')" });
  for (const time of ['opening the site', 'a refresh']) {
    await again.page.goto('/portal');
    await knock(again.page);
    await seated(again.page);
    ok((await heard(again.page)) === 1, `she comes out and is heard after ${time}, even with the music muted`);
  }
  ok((await again.page.getByRole('button', { name: /greeting/i }).count()) === 0, 'no speaker button sits on her');
  await again.page.locator('.doll').click();
  await until('her greeting again', async () => (await heard(again.page)) === 2);
  await again.page.locator('.say').waitFor();
  await again.page.waitForTimeout(1500);
  await shot(again.page, '15e-doll-words-again', false);
  ok(true, 'a tap on her plays it again, with her words beside her');
  await again.page.getByRole('button', { name: 'Enter event' }).click();
  await again.page.locator('dialog.welcome').waitFor({ state: 'detached' });
  for (const path of ['/portal', '/portal/designs']) {
    await again.page.goto(path);
    await again.page.locator('.portal-shell h1').first().waitFor();
    await again.page.waitForTimeout(1500);
    ok((await acts(again.page)) === '' && (await again.page.locator('.portal-shell').isVisible()), `after entering the event, a refresh of ${path} goes straight to the page`);
  }
  await again.context.close();
  const lost = await person({ storageState: arriving });
  await lost.context.addInitScript({ content: "sessionStorage.setItem('test-doll', '1')" });
  await lost.page.route('**/api/greeting*', (route) => route.fulfill({ status: 404 }));
  await lost.page.goto('/portal');
  await knock(lost.page);
  await lost.page.locator('.doll-caption').waitFor({ timeout: 60_000 });
  await shot(lost.page, '15c-doll-caption', false);
  ok((await lost.page.locator('.doll-caption').innerText()).includes('Welcome Nishtha'), 'if her recording cannot be fetched, her words are shown instead');
  await lost.context.close();
  // The missing recording was this test's own doing.
  problems.splice(0, problems.length, ...problems.filter((p) => !/\/portal: Failed to load resource.*404/.test(p)));
  const still = await person({ ...phoneView, storageState: arriving, reducedMotion: 'reduce' });
  await still.page.goto('/portal/reveal');
  await enter(still.page);
  await loaded(still.page, '[data-phase=static] img', 2);
  await until('the page without a fade', async () => (await still.page.locator('.portal-shell').evaluate((el) => getComputedStyle(el).opacity)) === '1', 1000);
  ok(true, 'the page shows at once when motion is reduced');
  await shot(still.page, '16-reveal-static-mobile');
  ok((await still.page.locator('canvas').count()) === 0, 'reduced motion shows the flat front and back');
  await still.context.close();
  const broken = await (await browser.newContext({ baseURL: BASE, storageState: arriving })).newPage();
  await broken.addInitScript({ content: VOICE });
  await broken.addInitScript({ content: VOICE });
  await broken.route('**/models/shirt.bin', (r) => r.abort());
  await broken.goto('/portal/reveal');
  await enter(broken);
  await loaded(broken, '[data-phase=static] img', 2);
  ok((await q('SELECT count(*)::int n FROM "OrderRevision"'))[0].n === 1, 'a failed 3D load falls back and keeps the order');
  await broken.context().close();

  console.log('\nEvery employee page, from small phones to desktop');
  const walker = await person({ storageState: session });
  await walker.page.goto('/portal');
  await enter(walker.page);
  for (const [width, height] of [[320, 568], [360, 740], [430, 932], [768, 1024], [844, 390], [1024, 768], [1920, 1080]]) {
    await walker.page.setViewportSize({ width, height });
    const wide: string[] = [];
    for (const path of ['/portal', '/portal/feedback', '/portal/designs', '/portal/reveal']) {
      await walker.page.goto(path);
      await walker.page.getByRole('heading', { level: 1 }).waitFor();
      const over = await walker.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 1) wide.push(`${path} by ${over}px`);
    }
    ok(!wide.length, `everything fits at ${width} × ${height}${wide.length ? `: ${wide.join(', ')}` : ''}`);
  }
  await walker.page.setViewportSize({ width: 1280, height: 800 });
  await walker.page.goto('/portal');
  await walker.page.locator('.stage canvas').waitFor();
  await walker.page.locator('.stage canvas').evaluate((el) => void ((el as unknown as { mark: number }).mark = 1));
  await walker.page.getByRole('link', { name: 'My T-shirt' }).click();
  await walker.page.getByRole('heading', { name: 'Choose your T-shirt' }).waitFor();
  ok(await walker.page.locator('.stage canvas').evaluate((el) => (el as unknown as { mark?: number }).mark === 1), 'one 3D shirt carries on from page to page');
  await walker.context.close();

  console.log('\nOwnership');
  const other = people.aarav.context.request;
  for (const path of [`/api/art/${order.designRevisionId}/back`, `/api/mockup/${order.designRevisionId}/back?colour=1b2a4a`, '/api/admin/roster/employees.csv', '/api/admin/export/x']) {
    ok((await other.get(path)).status() === 404, `another employee gets 404 for ${path.split('?')[0].replace(order.designRevisionId, '…')}`);
  }
  await people.aarav.page.goto('/admin/employees');
  ok(people.aarav.page.url().endsWith('/portal'), 'an employee opening the dashboard is sent back to the portal');

  console.log('\n5. Admin view and vendor export');
  const [{ id: nishthaId }] = await q('SELECT id FROM "Employee" WHERE email = $1', [mail('nishtha')]);
  await a.goto(`/admin/employees/${nishthaId}`);
  const chosen = a.getByTestId('chosen-shirt');
  const facts = await chosen.innerText();
  ok(['Design 2, revision 4', 'Oversized', 'Navy', order.reference].every((t) => facts.includes(t)) && /\nM\n/.test(facts) && /20\d\d, \d+:\d\d [ap]m IST/.test(facts), 'design, size, colour and timestamp are visible to the admin');
  const actions = await a.getByTestId('employee-activity').locator('li').evaluateAll((all) => all.map((li) => li.getAttribute('data-action')));
  const expected = ['roster.added', 'employee.registered', 'auth.signed_in', 'turn.opened', 'feedback.submitted', 'feedback.received', 'design.created', 'design.edited', 'design.approved', 'design.released', 'order.submitted', 'reveal.played', 'email.sent'];
  ok(expected.every((e) => actions.includes(e)), `the timeline covers ${expected.length} event types; missing: ${expected.filter((e) => !actions.includes(e)).join() || 'none'}`);
  await loaded(a, '[data-testid=chosen-shirt] img', 2);
  await shot(a, '17-employee-detail');
  await a.goto('/admin/orders');
  await a.getByRole('button', { name: 'Export 1 for vendor' }).click();
  await a.getByRole('button', { name: 'Create export' }).click();
  const download = a.getByRole('link', { name: 'Download ZIP' });
  await download.waitFor({ timeout: 90_000 });
  await shot(a, '18-orders');
  const zip = unzipSync(new Uint8Array(await (await admin.context.request.get((await download.getAttribute('href'))!)).body()));
  ok(Object.keys(zip).length === 6, 'the ZIP has the order sheet, notes, two print files and two mockups');
  const sheet = strFromU8(zip['orders.csv']);
  ok(sheet.includes(`${order.reference},1,,D2-r4,Oversized,Navy,#1b2a4a,M,1`), 'the order sheet matches the selection and artwork revision');
  ok(!/@techsara|Nishtha|talked everyone/.test(sheet + strFromU8(zip['README.txt'])), 'no names, emails or raw feedback in the sheet');
  const back = zip[`print/${order.reference}-R1_back.png`];
  const meta = await sharp(back).metadata();
  ok(meta.width === 3600 && meta.height === 4800 && meta.density === 300 && meta.hasAlpha, 'print files are 12 × 16 in at 300 DPI with transparency');
  const web = await (await people.nishtha.context.request.get(`/api/art/${order.designRevisionId}/back?tone=DARK`)).body();
  const small = (b: Uint8Array) => sharp(b).resize(300, 400).ensureAlpha().raw().toBuffer();
  const [x, y] = [await small(back), await small(web)];
  ok(x.reduce((sum, v, i) => sum + Math.abs(v - y[i]), 0) / x.length < 1.5, 'the print file matches the 3D texture');
  fs.writeFileSync(`${OUT}/vendor-back-mockup.jpg`, zip[`mockups/${order.reference}-R1_back.jpg`]);
  ok((await q('SELECT status::text s FROM "ShirtOrder"'))[0].s === 'EXPORTED', 'the order is marked Exported');

  await a.goto('/admin');
  const printed = await a.getByTestId('print-list').innerText();
  ok(printed.includes('Nishtha Demo') && printed.includes('Design 2, Oversized, size M, Navy'), 'the overview shows the final print list');
  await loaded(a, '[data-testid=print-list] img', 1);
  await shot(a, '18b-overview-print-list');
  const listed = await admin.context.request.get('/api/admin/print-list');
  ok(listed.ok() && (await listed.text()).includes('Nishtha Demo') && (await other.get('/api/admin/print-list')).status() === 404, 'the list downloads for admins only');

  console.log('\nEvery admin page, desktop and mobile');
  const phone = await person({ ...phoneView, storageState: await admin.context.storageState() });
  for (const path of ['/admin', '/admin/employees', '/admin/teams', '/admin/chains', '/admin/shirts', '/admin/designs', '/admin/orders', '/admin/email', '/admin/branding', '/admin/settings', '/admin/activity', `/admin/designs/${set.id}`]) {
    for (const [p, kind] of [[a, 'desktop'], [phone.page, 'mobile']] as const) {
      await p.goto(path);
      await p.getByRole('heading', { level: 1 }).waitFor();
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      ok(overflow <= 1, `${path.replace(set.id, '…')} fits on ${kind}${overflow > 1 ? ` (over by ${overflow}px)` : ''}`);
    }
    if (path === '/admin/email') {
      // Typed but never saved: the test button has to save it first.
      await a.getByLabel('Username').fill(mail('sender'));
      await a.getByRole('button', { name: 'Fill in Google’s settings' }).click();
      await a.getByLabel('Credential').fill('abcd efgh ijkl mnop');
      await a.getByRole('button', { name: 'Save and Send Test Email' }).click();
      await a.getByText(/Test email sent to/).waitFor();
      const [{ value: smtp }] = await q('SELECT value FROM "Setting" WHERE key = \'smtp\'');
      ok(smtp.host === 'smtp.gmail.com' && smtp.port === 587 && smtp.tls === 'starttls' && smtp.fromAddress === mail('sender') && smtp.passwordEnc && !smtp.passwordEnc.includes('abcd'), 'Send Test Email saves what was typed, with the password encrypted');
      ok(inbox.some((m) => /^Test email from/.test(m.subject)), 'the test email arrives');
      await a.getByText(/^Saved and encrypted/).waitFor();
      await a.frameLocator('iframe[title="Email preview"]').getByRole('link', { name: 'Write feedback' }).waitFor();
      ok(true, 'the email preview renders the message');
      await a.waitForTimeout(800);
    }
    if (path === '/admin/email' || path === '/admin/settings') await shot(a, `19${path.replaceAll('/', '-')}`);
    if (path === '/admin' || path === '/admin/orders') await shot(phone.page, `20${path.replaceAll('/', '-')}-mobile`);
  }
  await phone.context.close();

  console.log('\nFixed choices');
  await a.goto('/admin/shirts');
  await a.getByLabel('Default design', { exact: true }).selectOption({ label: 'Design 2' });
  await a.getByLabel('Employees can change the design').uncheck();
  await a.getByLabel('Employees can change the colour').uncheck();
  await a.getByRole('button', { name: 'Save employee choices' }).click();
  await a.getByText('Employee choices saved.').waitFor();
  await n.goto('/portal/designs');
  await loaded(n, '[role=radio] img', 2);
  ok((await n.getByLabel('Colour', { exact: true }).count()) === 0 && (await n.getByLabel('Size', { exact: true }).count()) === 1, 'the employee sees one design and a fixed colour, and still picks a size');
  await shot(n, '21-fixed-choices');

  console.log('\nAutomatic release');
  await a.goto('/admin/designs');
  await a.getByLabel('Send designs to employees automatically').click();
  await a.getByRole('button', { name: 'Turn on and send' }).click();
  await until('everyone released', async () => (await q('SELECT count(*)::int n FROM "DesignSet" WHERE status = \'RELEASED\''))[0].n === 3);
  await until('both emails', () => ['aarav', 'meera'].every((x) => inbox.some((m) => m.to === mail(x) && /T-shirt has been released/.test(m.subject))));
  ok(true, 'the other two get their designs and an email without any approval');
  await people.aarav.page.goto('/portal');
  await people.aarav.page.getByRole('heading', { name: /Pick your shirt/ }).waitFor();
  ok(true, 'and their home page asks them to pick');
  await shot(a, '22-auto-release');

  console.log('\nA whole life on the roster, voice included');
  const clips = async () => (await q(`SELECT count(*)::int n FROM "Asset" WHERE kind = 'VOICE'`))[0].n as number;
  const voices = (n: number, what: string) => until(`${n} recordings (${what})`, async () => (await clips()) === n, 240_000);
  const register = async (name: string, full: string, team = 'Sakshi Team') => {
    const p = (people[name] ??= await person()).page;
    await p.goto('/register');
    await withDoll(p);
    await p.getByLabel('Full name').fill(full);
    await p.getByLabel('Company email').fill(mail(name));
    await p.getByLabel('Company email').blur();
    await until('prefilled team', async () => (await p.getByLabel('Team name').inputValue()) === team);
    // People wait a minute between two codes. The test does not.
    await q('DELETE FROM "RateEvent"');
    const before = lastMail();
    await p.getByRole('button', { name: 'Email me a code' }).click();
    await p.getByLabel('6-digit code').fill(await codeTo(mail(name), before));
    await p.getByRole('button', { name: 'Continue' }).click();
    await p.waitForURL('**/portal');
  };
  const pickPerson = async (full: string) => {
    await a.goto('/admin/employees?show=all');
    await a.getByLabel(`Select ${full}`).check();
  };
  await voices(5, 'three people and the general greeting');
  await a.goto('/admin/employees');
  await a.getByRole('button', { name: 'Add employee' }).click();
  const form = a.getByRole('dialog');
  await form.getByLabel('Full name').fill('Kavya Demo');
  await form.getByLabel('Company email').fill(mail('kavya'));
  await form.getByLabel('Department').fill('Engineering');
  await form.getByLabel('Team (optional)').fill('Sakshi Team');
  await form.getByRole('button', { name: /Add|Save/ }).click();
  await a.getByText('Kavya Demo').first().waitFor();
  await voices(6, 'the new person');
  ok(true, 'adding an employee is enough for their greeting to be recorded');
  await register('kavya', 'Kavya Demo');
  await knock(people.kavya.page);
  await seated(people.kavya.page);
  ok((await heard(people.kavya.page)) === 1 && (await acts(people.kavya.page)) === 'load knock door run speak aside done', 'a new person knocks and is greeted aloud right after registering');
  await withDoll(people.kavya.page, false);
  await enter(people.kavya.page);

  // Someone who types another name than the roster has.
  await q('UPDATE "Employee" SET "fullName" = \'K Demo\' WHERE email = $1', [mail('kavya')]);
  await pickPerson('K Demo');
  await a.getByRole('button', { name: 'Re-enroll' }).click();
  await a.getByRole('dialog').getByRole('button', { name: 'Re-enroll' }).click();
  await a.getByText(/K Demo re-enrolled/).waitFor();
  await register('kavya', 'Devansh Demo');
  await voices(6, 'the name typed at registration, and the old one gone');
  ok((await q('SELECT "fullName" n FROM "Employee" WHERE email = $1', [mail('kavya')]))[0].n === 'Devansh Demo', 'a name typed at registration is recorded, and the old recording is removed');
  await knock(people.kavya.page);
  await seated(people.kavya.page);
  await withDoll(people.kavya.page, false);
  await enter(people.kavya.page);

  await pickPerson('Devansh Demo');
  await a.getByRole('button', { name: 'Disable account' }).click();
  await a.getByRole('dialog').getByRole('button', { name: 'Disable account' }).click();
  await until('disabled', async () => !(await q('SELECT active FROM "Employee" WHERE email = $1', [mail('kavya')]))[0].active);
  await people.kavya.page.goto('/portal');
  ok(people.kavya.page.url().endsWith('/login'), 'a disabled person is signed out at once');
  await q('DELETE FROM "RateEvent"');
  const quiet = lastMail();
  await people.kavya.page.getByLabel('Company email').fill(mail('kavya'));
  await people.kavya.page.getByRole('button', { name: 'Email me a code' }).click();
  await people.kavya.page.getByLabel('6-digit code').waitFor();
  await people.kavya.page.waitForTimeout(1500);
  ok(!inbox.some((m) => m.id > quiet && m.to === mail('kavya')), 'and gets no code');
  await voices(5, 'a disabled person needs none');
  await pickPerson('Devansh Demo');
  await a.getByRole('button', { name: 'Enable account' }).click();
  await until('enabled', async () => (await q('SELECT active FROM "Employee" WHERE email = $1', [mail('kavya')]))[0].active);
  await voices(6, 'enabled again');
  ok(true, 'disabling and enabling takes the recording away and brings it back');
  await q('DELETE FROM "RateEvent"');
  const tab = people.kavya.page;
  await tab.goto('/login');
  await withDoll(tab);
  const signIn = lastMail();
  await tab.getByLabel('Company email').fill(mail('kavya'));
  await tab.getByRole('button', { name: 'Email me a code' }).click();
  await tab.getByLabel('6-digit code').fill(await codeTo(mail('kavya'), signIn));
  await tab.getByRole('button', { name: 'Continue' }).click();
  await tab.waitForURL('**/portal');
  await knock(tab);
  await seated(tab);
  ok((await heard(tab)) === 1, 'they sign in again, and the doll greets them aloud');
  await withDoll(tab, false);
  await enter(tab);

  console.log('\nRe-enroll: the whole event a second time');
  await people.aarav.page.goto('/portal/designs');
  await a.goto('/admin/employees');
  await a.getByLabel('Select Aarav Demo').check();
  await shot(a, '23-people-selected');
  await a.getByRole('button', { name: 'Re-enroll' }).click();
  await a.getByText(/must register again with an email code/).waitFor();
  await shot(a, '24-reenroll-dialog', false);
  await a.getByRole('dialog').getByRole('button', { name: 'Re-enroll' }).click();
  await a.getByText(/Aarav Demo re-enrolled/).waitFor();
  await people.aarav.page.goto('/portal');
  ok(people.aarav.page.url().endsWith('/login'), 'a re-enrolled person is signed out');
  ok((await clips()) === 6, 'their recording stays, as they will be back');
  await a.goto('/admin/chains');
  await a.getByLabel('Start chains automatically').click();
  await a.getByText('Chains now start by themselves.').waitFor();
  await a.getByText('Waiting for Aarav Demo to register.').waitFor();
  await shot(a, '24b-chains-waiting');
  await a.waitForTimeout(7000);
  const running = async () => (await q('SELECT e."fullName" AS name FROM "ChainTurn" t JOIN "Chain" c ON c.id = t."chainId" JOIN "Employee" e ON e.id = t."authorId" WHERE c.status = \'ACTIVE\' ORDER BY 1')).map((r) => r.name).join();
  ok((await running()) === '', 'with automatic chains on, the team waits for the person who has not registered yet');
  const secondRound = lastMail();
  await register('aarav', 'Aarav Demo');
  await knock(people.aarav.page);
  await seated(people.aarav.page);
  ok((await heard(people.aarav.page)) === 1, 'the doll comes out and speaks again, in the same browser tab');
  await people.aarav.page.getByRole('button', { name: 'Enter event' }).click();
  await withDoll(people.aarav.page, false);
  await people.aarav.page.getByRole('heading', { name: /You’re in|Your turn/ }).waitFor();
  ok(true, 'and starts again from the beginning after registering');
  await until('the chain to start by itself', running);
  ok((await running()) === 'Aarav Demo,Devansh Demo', 'the chain starts by itself as soon as they register, with only the people who have no shirt');
  await a.getByText('Active', { exact: true }).waitFor({ timeout: 10_000 });
  ok(a.url().endsWith('/admin/chains'), 'and the admin’s open page shows it without a reload');
  const opener = (await q('SELECT e.email FROM "ChainTurn" t JOIN "Employee" e ON e.id = t."authorId" JOIN "Chain" c ON c.id = t."chainId" WHERE t.status = \'OPEN\' AND c.status = \'ACTIVE\''))[0].email;
  const pair = opener === mail('aarav') ? ['aarav', 'kavya'] : ['kavya', 'aarav'];
  await until('the second turn email', () => inbox.some((m) => m.id > secondRound && m.to === opener && /Your turn/.test(m.subject)));
  await write(pair[0], 'Fast learner', 'Picked up the billing system in a week and then taught it to the rest of us.', 'Learns it by Monday, teaches it by Friday');
  await until('the other turn', async () => (await q('SELECT e.email FROM "ChainTurn" t JOIN "Employee" e ON e.id = t."authorId" WHERE t.status = \'OPEN\''))[0]?.email === mail(pair[1]));
  await write(pair[1], 'Steady under pressure', 'Kept the release calm when two servers failed, and had both back within the hour.', 'The calm in every storm');
  await until('designs released again', () => ['aarav', 'kavya'].every((x) => inbox.some((m) => m.id > secondRound && m.to === mail(x) && /T-shirt has been released/.test(m.subject))), 90_000);
  ok(true, 'feedback, designs, release and emails all run again by themselves');
  // The earlier part left the choice of design and colour fixed for everyone.
  await q(`UPDATE "Setting" SET value = value || '{"designOpen":true,"colourOpen":true,"typeOpen":true,"ownPhoto":true}'::jsonb WHERE key = 'shirtChoice'`);
  const r2 = people.aarav.page;
  await r2.goto('/portal/designs');
  await loaded(r2, '[role=radio] img', 6);
  ok(!(await r2.locator('body').innerText()).includes('Finds the bug') && JSON.stringify(await q('SELECT r.spec FROM "Design" d JOIN "DesignRevision" r ON r.id = d."currentRevisionId" JOIN "DesignSet" s ON s.id = d."setId" JOIN "Employee" e ON e.id = s."employeeId" WHERE e.email = $1', [mail('aarav')])).includes(pair[0] === 'aarav' ? 'calm in every storm' : 'teaches it by Friday'), 'the new designs use only the new words');
  // This time he prints a photo of his own.
  const snapshot = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: '#7a3fd0' } })
    .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1800"><circle cx="1200" cy="900" r="520" fill="#ffd36e"/><circle cx="1020" cy="800" r="70" fill="#2b1a4a"/><circle cx="1380" cy="800" r="70" fill="#2b1a4a"/><path d="M930 1050q270 230 540 0" stroke="#2b1a4a" stroke-width="60" fill="none" stroke-linecap="round"/></svg>') }])
    .withMetadata({ orientation: 1, exif: { IFD0: { Model: 'Test Phone' } } }).jpeg({ quality: 90 }).toBuffer();
  const [chooser] = await Promise.all([r2.waitForEvent('filechooser'), r2.getByRole('button', { name: /^Your photo/ }).click()]);
  await chooser.setFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: snapshot });
  await r2.getByRole('radio', { name: 'Your photo' }).waitFor({ timeout: 60_000 });
  await loaded(r2, '[role=radio] img', 8);
  ok((await r2.getByRole('radio', { name: 'Your photo' }).getAttribute('aria-checked')) === 'true', 'an uploaded photo becomes a fourth choice, and is chosen');
  ok(!(await r2.getByRole('button', { name: /^Your photo/ }).count()), 'the upload tile gives way to the photo itself');
  await r2.getByLabel('Size', { exact: true }).selectOption({ label: 'L' });
  await r2.getByLabel('Colour', { exact: true }).selectOption({ label: 'White' });
  await r2.getByLabel('Shirt type').selectOption({ label: 'Round neck' });
  await r2.waitForTimeout(2500);
  await shot(r2, '22a-own-photo');
  const handset = await person({ viewport: { width: 390, height: 844 }, storageState: await people.aarav.context.storageState() });
  await handset.page.goto('/portal/designs');
  await loaded(handset.page, '[role=radio] img', 8);
  await handset.page.getByRole('radiogroup', { name: 'Designs' }).scrollIntoViewIfNeeded();
  await handset.page.waitForTimeout(800);
  await shot(handset.page, '22b-own-photo-phone', false);
  const overflow = await handset.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(overflow <= 0, 'four choices fit a phone without sideways scrolling');
  await handset.context.close();
  await r2.getByRole('button', { name: 'Review my T-shirt' }).click();
  await r2.getByRole('dialog').getByText('Your photo', { exact: true }).waitFor();
  await shot(r2, '22c-own-photo-summary', false);
  await r2.getByRole('button', { name: 'Submit for Printing' }).click();
  await r2.waitForURL('**/portal/reveal');
  await until('the order email', () => inbox.some((m) => m.id > secondRound && m.to === mail('aarav') && /^T-shirt order .* received/.test(m.subject)));
  await a.goto('/admin/orders');
  await a.getByText('Aarav Demo').first().waitFor();
  ok((await q('SELECT count(*)::int n FROM "ShirtOrder" o JOIN "Employee" e ON e.id = o."employeeId" WHERE e.email = $1', [mail('aarav')]))[0].n === 1, 'the second order is on the final print list, once');
  ok((await q('SELECT r."designSlot" FROM "OrderRevision" r JOIN "ShirtOrder" o ON o.id = r."orderId" JOIN "Employee" e ON e.id = o."employeeId" WHERE e.email = $1', [mail('aarav')]))[0].designSlot === 4, 'and it is the photo');
  await a.getByText(/Own photo, revision 1/).first().waitFor();
  ok(true, 'admins see it as Own photo');
  const stored = await q(`SELECT a.key FROM "Asset" a WHERE a.kind = 'PHOTO'`);
  ok(stored.length === 1 && !fs.readFileSync(`.data/e2e-storage/${stored[0].key}`).includes('Test Phone'), 'the stored photo has no camera details');

  // Devansh likes none of the designs and makes one of his own.
  const k = people.kavya.page;
  await k.goto('/portal/designs');
  await k.getByRole('link', { name: /Make your own/ }).click();
  await k.waitForURL('**/portal/designs/own');
  await k.getByLabel('Main line').fill('Ship it Friday');
  await k.getByLabel(/Smaller line/).fill('Calm, careful and always on time');
  await k.getByRole('radio', { name: /^Stacked/ }).click();
  const drawn = () => until('the picture of the design', async () => (await k.getByRole('button', { name: 'Use this design' }).isEnabled()) && (await k.getByAltText('The back of your design').count()) > 0, 30_000);
  await drawn();
  await k.waitForTimeout(600);
  await shot(k, '22d-own-design');
  const [image] = await Promise.all([k.waitForEvent('filechooser'), k.getByRole('button', { name: /Add an image/ }).click()]);
  await image.setFiles({ name: 'team-day.jpg', mimeType: 'image/jpeg', buffer: snapshot });
  await k.getByAltText('Your image').waitFor({ timeout: 30_000 });
  await k.waitForTimeout(800);
  await drawn();
  await k.waitForTimeout(600);
  await shot(k, '22e-own-design-image');
  ok(!(await k.getByRole('radio', { name: /^Stacked/ }).count()) && (await k.getByText(/logo on the front and the print colours stay/).isVisible()), 'with an image the style gives way, and the logo and colours are fixed');
  await k.getByRole('button', { name: 'Use this design' }).click();
  await k.waitForURL('**/portal/designs?pick=98');
  await k.getByRole('radio', { name: 'Your design' }).waitFor();
  ok((await k.getByRole('radio', { name: 'Your design' }).getAttribute('aria-checked')) === 'true', 'their own design joins the others, already chosen');
  await k.waitForTimeout(1500);
  await shot(k, '22g-own-design-chosen');
  // On a phone, the saved design opens again for changes.
  const roomy = await person({ viewport: { width: 390, height: 844 }, storageState: await people.kavya.context.storageState() });
  await roomy.page.goto('/portal/designs/own');
  await roomy.page.getByAltText('The back of your design').waitFor({ timeout: 30_000 });
  await roomy.page.waitForTimeout(800);
  await shot(roomy.page, '22f-own-design-phone');
  ok(await roomy.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'making a design fits a phone');
  await roomy.context.close();
  await k.getByLabel('Size', { exact: true }).selectOption({ label: 'M' });
  if (await k.getByLabel('Shirt type').count()) await k.getByLabel('Shirt type').selectOption({ label: 'Round neck' });
  await k.getByRole('button', { name: 'Review my T-shirt' }).click();
  await k.getByRole('dialog').getByText('Your design', { exact: true }).waitFor();
  await k.getByRole('button', { name: 'Submit for Printing' }).click();
  await k.waitForURL('**/portal/reveal');
  ok((await q('SELECT r."designSlot" FROM "OrderRevision" r JOIN "ShirtOrder" o ON o.id = r."orderId" JOIN "Employee" e ON e.id = o."employeeId" WHERE e.email = $1', [mail('kavya')]))[0].designSlot === 98, 'and goes to print like any other');

  console.log('\nDelete');
  await a.goto('/admin/employees');
  await a.getByLabel('Select everyone on this page').check();
  await a.getByRole('button', { name: 'Delete' }).click();
  await a.getByRole('button', { name: 'Delete permanently' }).click();
  await a.getByText('No employees here yet').waitFor();
  ok((await q('SELECT (SELECT count(*) FROM "Employee") + (SELECT count(*) FROM "Chain") + (SELECT count(*) FROM "Feedback") + (SELECT count(*) FROM "ShirtOrder") AS n'))[0].n === '0', 'deleting everyone leaves no test data behind');
  ok((await q(`SELECT count(*)::int n FROM "Asset" WHERE kind = 'PHOTO'`))[0].n === 0 && !stored.some((p) => fs.existsSync(`.data/e2e-storage/${p.key}`)), 'and their photos are deleted from storage');
  await voices(2, 'only the general greeting');
  ok(true, 'and nobody’s name stays recorded');
  for (const name of ['aarav', 'kavya', 'nishtha']) {
    await people[name].page.goto('/portal');
    if (!people[name].page.url().endsWith('/login')) throw new Error(`${name} is still signed in after being deleted`);
  }
  ok(true, 'and nobody is still signed in');
  await chooseTeammates(kit);
  // Pages that were open when their owner was signed out may still have asked for a picture.
  problems.splice(0, problems.length, ...problems.filter((p) => !/\/portal.*Failed to load resource.*401/.test(p)));
  ok(!problems.length, `no browser errors${problems.length ? `:\n${[...new Set(problems)].join('\n')}` : ''}`);
  console.log(`\n${passed} checks passed. Screenshots: ${OUT}`);
} catch (error) {
  console.error('\n', error);
  for (const [i, c] of (browser?.contexts() ?? []).entries()) for (const p of c.pages()) await p.screenshot({ path: `${OUT}/failure-${i}.png` }).catch(() => {});
  if (problems.length) console.error([...new Set(problems)].join('\n'));
  process.exitCode = 1;
} finally {
  await browser?.close();
  closing = true;
  children.forEach((c) => c.kill());
  await db.end();
  await server.stop();
  process.exit();
}
