import { createServer } from 'node:http';
import type { BrowserContext, Page } from 'playwright-core';
import sharp from 'sharp';

/** The second way to give feedback, from the switch in the settings to the printed shirt. Needs an empty roster. */
type Kit = {
  a: Page;
  person: (options?: object) => Promise<{ context: BrowserContext; page: Page }>;
  q: (text: string, params?: unknown[]) => Promise<Record<string, any>[]>; // eslint-disable-line @typescript-eslint/no-explicit-any
  ok: (condition: unknown, what: string) => void;
  until: <T>(what: string, fn: () => Promise<T | false | null | undefined> | T | false | null | undefined, ms?: number) => Promise<T>;
  mail: (name: string) => string;
  inbox: { id: number; to: string; subject: string; text: string }[];
  lastMail: () => number;
  codeTo: (to: string, after: number) => Promise<string>;
  shot: (page: Page, name: string, fullPage?: boolean) => Promise<unknown>;
  enter: (page: Page) => Promise<void>;
  loaded: (page: Page, selector: string, count: number) => Promise<unknown>;
};
export const AI_PORT = 12080;

const IDEAS = [
  { symbol: 'lighthouse', title: 'Steady guide', line: 'The calm in every storm', detail: 'When it gets loud, everybody looks to you, and you already have a plan.' },
  { symbol: 'puzzle', title: 'Puzzle finisher', line: 'Finds the missing piece', detail: 'You stay with a hard problem until it makes sense to all of us.' },
  { symbol: 'cap', title: 'Makes it click', line: 'Explains it until it clicks', detail: 'Nobody ever feels slow when you are the one explaining.' },
];
const WORDS = [
  'Whenever the build breaks on a Friday evening, you stay calm, find the cause and explain it to the rest of us without blaming anybody.',
  'You explained the deployment to me three times and never made me feel slow. I now explain it to the new joiners the same way you did.',
  'Sabki madad karte ho, even when your own work is full. The team is simply nicer with you in it.',
];

export async function chooseTeammates({ a, person, q, ok, until, mail, inbox, lastMail, codeTo, shot, enter, loaded }: Kit) {
  console.log('\nEveryone picks teammates');
  const asked: string[] = [];
  const claude = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const good = request.headers.authorization === 'Bearer sk-ant-e2e-key';
      if (body) asked.push(body);
      const json = !good ? { type: 'error', error: { type: 'authentication_error', message: 'invalid' } }
        : body ? { id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: JSON.stringify({ ideas: IDEAS }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }
          : { type: 'model', id: 'claude-opus-5-5', display_name: 'Claude', created_at: '2026-01-01T00:00:00Z' };
      response.writeHead(good ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify(json));
    });
  }).listen(AI_PORT);
  const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const pages: Record<string, Page> = {};
  const crew: [string, string][] = [['nisha', 'Nishtha Sharma'], ['rohan', 'Rohan Mehta'], ['kabir', 'Kabir Singh'], ['isha', 'Isha Verma'], ['dev', 'Dev Patel']];
  try {
    await q('DELETE FROM "RateEvent"');
    const [team] = await q(`WITH d AS (INSERT INTO "Department" (id, name, "nameKey") VALUES ('open-d', 'Human Resources', 'human resources') RETURNING id) INSERT INTO "Team" (id, name, "nameKey", "departmentId") SELECT 'open-t', 'Ops Crew', 'ops crew', id FROM d RETURNING id, "departmentId"`);
    for (const [name, full] of crew) await q('INSERT INTO "Employee" (id, "fullName", email, "teamId", "departmentId", "enrolledAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, now() AT TIME ZONE \'UTC\', now())', [`open-${name}`, full, mail(name), team.id, team.departmentId]);
    await q(`UPDATE "Setting" SET value = value || '{"auto":true}'::jsonb WHERE key IN ('release', 'chains')`);

    await a.goto('/admin/settings');
    await a.getByRole('radio', { name: /Everyone picks teammates/ }).click();
    await a.getByLabel(/Teammates to write to/).waitFor();
    await a.waitForTimeout(400);
    await shot(a, '40-method-settings');
    await a.getByRole('button', { name: 'Switch to this' }).click();
    await a.getByText(/sees who wrote it/).waitFor();
    await shot(a, '41-method-dialog', false);
    await a.getByRole('button', { name: 'Switch now' }).click();
    await a.getByText(/Feedback now works like this/).waitFor();
    ok((await q(`SELECT value->>'kind' AS kind FROM "Setting" WHERE key = 'method'`))[0].kind === 'open', 'the admin switches the method in the event settings');
    await a.getByLabel('Claude API key').fill('sk-ant-wrong');
    await a.getByRole('button', { name: 'Check and save' }).click();
    await a.getByText(/Claude did not accept the API key/).waitFor();
    ok((await q(`SELECT count(*)::int n FROM "Setting" WHERE key = 'ai' AND value->>'keyEnc' IS NOT NULL`))[0].n === 0, 'a wrong API key is not saved');
    await a.getByLabel('Claude API key').fill('sk-ant-e2e-key');
    await a.getByRole('button', { name: 'Check and save' }).click();
    await a.getByText(/Key checked and saved/).waitFor();
    await a.getByRole('button', { name: 'Show an example' }).click();
    await a.getByText('Finds the missing piece').waitFor();
    await shot(a, '42-ai-settings');
    ok(!(await a.content()).includes('sk-ant-e2e-key') && !JSON.stringify(await q('SELECT value FROM "Setting"')).includes('sk-ant-e2e-key'), 'the key is stored encrypted and never shown again');

    const register = async (name: string, full: string, options: object) => {
      const { page } = await person(options);
      pages[name] = page;
      await page.goto('/register');
      await page.getByLabel('Full name').fill(full);
      await page.getByLabel('Company email').fill(mail(name));
      await page.getByLabel('Company email').blur();
      await until('prefilled team', async () => (await page.getByLabel('Team name').inputValue()) === 'Ops Crew');
      await q('DELETE FROM "RateEvent"');
      const before = lastMail();
      await page.getByRole('button', { name: 'Email me a code' }).click();
      await page.getByLabel('6-digit code').fill(await codeTo(mail(name), before));
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.waitForURL('**/portal');
      await enter(page);
    };
    const start = lastMail();
    for (const [i, [name, full]] of crew.entries()) await register(name, full, i === 1 ? phone : {});
    const me = pages.nisha;
    await me.locator('main').getByText('Write to 3 teammates.').waitFor();
    await until('the mail that asks to write', () => inbox.some((m) => m.id > start && m.to === mail('nisha') && m.subject === 'Your turn: write to 3 teammates'));
    ok(!inbox.some((m) => m.id > start && /^You’re in/.test(m.subject)), 'someone who registers is asked to write at once, by one email');
    await me.waitForTimeout(1500);
    await shot(me, '43-home-to-write', false);

    // Nishtha, on a computer: choose, write, send, next.
    await me.getByRole('link', { name: 'Write feedback' }).first().click();
    await me.getByRole('heading', { name: 'Write to 3 teammates' }).waitFor();
    await me.getByText('Who would you like to write to?').waitFor();
    ok((await me.locator('.mate').count()) === 4 && !(await me.locator('form').innerText()).includes('Nishtha'), 'the list has every teammate except oneself');
    await me.waitForTimeout(1500);
    await shot(me, '44-choose');
    const send = async (page: Page, to: string, text: string) => {
      const first = to.split(' ')[0];
      await page.getByRole('button', { name: new RegExp(to) }).click();
      await page.locator('#note').fill(text);
      await page.getByRole('button', { name: `Send to ${first}` }).click();
      await page.getByText(`Sent to ${first}.`).waitFor();
    };
    await me.getByRole('button', { name: /Rohan Mehta/ }).click();
    await me.getByLabel('What do you value most about working with Rohan?').fill('Too short');
    await me.getByRole('button', { name: 'Send to Rohan' }).click();
    await me.getByText('Write at least 20 characters, or add a photo.').waitFor();
    await me.locator('#note').fill(WORDS[0]);
    await me.getByRole('button', { name: 'Choose someone else' }).click();
    await me.getByText('Draft not sent yet').waitFor();
    await me.getByRole('button', { name: /Rohan Mehta/ }).click();
    ok((await me.locator('#note').inputValue()) === WORDS[0], 'what was typed stays when someone looks at another teammate');
    await me.waitForTimeout(1500);
    await shot(me, '45-write');
    await me.getByRole('button', { name: 'Send to Rohan' }).dblclick();
    await me.getByText('Sent to Rohan. 2 to go.').waitFor();
    await me.getByRole('heading', { name: 'Write to 2 more' }).waitFor();
    await until('three left to choose', async () => (await me.locator('.mate').count()) === 3);
    ok((await q(`SELECT count(*)::int n FROM "Feedback" WHERE "authorId" = 'open-nisha'`))[0].n === 1, 'a double click sends it once, and the next teammate can be chosen');
    await me.waitForTimeout(600);
    await shot(me, '46-sent-next');
    await send(me, 'Kabir Singh', WORDS[1]);
    await send(me, 'Isha Verma', WORDS[2]);
    await me.getByRole('heading', { name: 'Thank you' }).waitFor();
    await me.waitForTimeout(600);
    await shot(me, '47-all-written');

    // Her home page stays open while the others write about her, on a phone and a computer.
    await me.goto('/portal');
    await me.locator('main').getByText('Waiting for 3 more teammates to write about you.').waitFor();
    const r = pages.rohan;
    await r.goto('/portal');
    await r.getByRole('heading', { name: /Your turn/i }).waitFor();
    await r.waitForTimeout(1200);
    await shot(r, '48-home-mobile', false);
    await r.goto('/portal/feedback');
    await r.waitForTimeout(1200);
    await shot(r, '49-choose-mobile', false);
    await r.getByRole('button', { name: /Nishtha Sharma/ }).click();
    await r.locator('#note').fill(WORDS[0]);
    await r.waitForTimeout(500);
    await shot(r, '50-write-mobile', false);
    await r.getByRole('button', { name: 'Send to Nishtha' }).click();
    await r.getByText('Sent to Nishtha. 2 to go.').waitFor();
    await me.locator('main').getByText('Waiting for 2 more teammates to write about you.').waitFor({ timeout: 6000 });
    ok(true, 'her open page counts the letter within seconds');
    await pages.kabir.goto('/portal/feedback');
    await send(pages.kabir, 'Nishtha Sharma', WORDS[1]);
    await me.locator('main').getByText('Waiting for one more teammate to write about you.').waitFor({ timeout: 6000 });
    ok(!(await me.content()).includes('Friday evening') && !(await me.locator('#about-you').innerText()).match(/Rohan|Kabir/), 'before the third, neither the names nor the words are in her page');
    await me.locator('#about-you').scrollIntoViewIfNeeded();
    await me.waitForTimeout(1500);
    await shot(me, '51-sealed', false);
    const small = await person({ ...phone, storageState: await me.context().storageState() });
    await small.page.goto('/portal#about-you');
    await enter(small.page);
    await small.page.locator('#about-you').scrollIntoViewIfNeeded();
    await small.page.waitForTimeout(1500);
    await shot(small.page, '52-sealed-mobile', false);
    await a.goto('/admin/chains');
    await a.getByRole('heading', { name: 'Feedback', exact: true }).waitFor();
    await shot(a, '53-board');

    // Isha sends a photo with her words.
    const isha = pages.isha;
    const snapshot = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#1f6f8b' } })
      .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600"><rect x="300" y="900" width="1800" height="500" rx="60" fill="#f2c14e"/><circle cx="700" cy="600" r="220" fill="#fff"/><circle cx="1200" cy="560" r="240" fill="#fff"/><circle cx="1700" cy="600" r="220" fill="#fff"/></svg>') }]).jpeg({ quality: 88 }).toBuffer();
    await isha.goto('/portal/feedback');
    await isha.getByRole('button', { name: /Nishtha Sharma/ }).click();
    await isha.locator('#note').fill(WORDS[2]);
    const [chooser] = await Promise.all([isha.waitForEvent('filechooser'), isha.getByRole('button', { name: /Add a photo/ }).click()]);
    await chooser.setFiles({ name: 'team-day.jpg', mimeType: 'image/jpeg', buffer: snapshot });
    await isha.getByAltText('The photo you are sending').waitFor();
    await isha.waitForTimeout(600);
    await shot(isha, '53b-write-with-photo');
    await isha.getByRole('button', { name: 'Send to Nishtha' }).click();
    await isha.getByText('Sent to Nishtha.').waitFor();
    const letters = me.getByRole('list', { name: 'Feedback about you' });
    await letters.getByText('Rohan Mehta').waitFor({ timeout: 6000 });
    const read = await letters.innerText();
    ok(['Rohan Mehta', 'Kabir Singh', 'Isha Verma', ...WORDS].every((x) => read.includes(x)) && (await letters.locator('li').count()) === 3, 'with the third, her page shows who wrote and what, by itself');
    await loaded(me, '#about-you img[alt="A photo Isha Verma sent you"]', 1);
    ok(true, 'and the photo Isha sent, with her words');
    await me.waitForTimeout(800);
    await shot(me, '54-letters', false);
    await small.page.getByRole('list', { name: 'Feedback about you' }).getByText('Isha Verma').waitFor({ timeout: 6000 });
    await small.page.waitForTimeout(600);
    await shot(small.page, '55-letters-mobile', false);
    await until('the mail that she can read it', () => inbox.some((m) => m.id > start && m.to === mail('nisha') && m.subject === '3 teammates wrote about you'));
    ok(!inbox.some((m) => /Friday evening/.test(m.text)), 'an email tells her so, without the words');

    // Rohan changes his letter. Her open page shows the new words, and her T-shirt is made from them.
    const changed = 'Rohan here again: you turn every messy week into a plan, and nobody ever feels left behind.';
    await r.goto('/portal/feedback');
    await r.getByRole('button', { name: 'Edit your feedback for Nishtha Sharma' }).click();
    await r.getByLabel('Your feedback for Nishtha Sharma').fill(changed);
    await r.waitForTimeout(500);
    await shot(r, '55b-edit-letter-mobile', false);
    await r.getByRole('button', { name: 'Save changes' }).click();
    await r.getByText('Your feedback for Nishtha is saved.').waitFor();
    await letters.getByText(changed).waitFor({ timeout: 6000 });
    ok(!(await letters.innerText()).includes(WORDS[0]) && (await letters.locator('li').count()) === 3, 'a changed letter takes the place of the old one on her open page, by itself');
    ok((await q(`SELECT count(*)::int n FROM "Feedback" WHERE "authorId" = 'open-rohan' AND current`))[0].n === 1, 'and it still counts once');

    await until('her T-shirt', () => inbox.some((m) => m.id > start && m.to === mail('nisha') && /T-shirt has been released/.test(m.subject)), 60_000);
    ok(asked.length >= 2 && asked.slice(1).every((x) => !/Nishtha|Rohan|Kabir|techsara/i.test(JSON.parse(x).messages[0].content)), 'Claude writes the words, and reads no names');
    await me.locator('main').getByText('Your three designs are ready.').waitFor({ timeout: 6000 });
    // Rohan's change has her words written again. Choosing waits for those, as a refresh would.
    await until('her words written again', async () => (await q(`SELECT s.words IS NOT NULL AND bool_and(d."currentRevisionId" = d."approvedRevisionId") AS done FROM "DesignSet" s JOIN "Design" d ON d."setId" = s.id WHERE s."employeeId" = 'open-nisha' GROUP BY s.words`))[0]?.done, 60_000);
    await me.goto('/portal/designs');
    await loaded(me, '[role=radio] img', 8);
    ok(await me.getByRole('radio', { name: 'Photo from Isha' }).isVisible(), 'the photo Isha sent is a fourth choice for her T-shirt');
    await me.waitForTimeout(2500);
    await shot(me, '56-designs');
    await small.page.goto('/portal/designs');
    await loaded(small.page, '[role=radio] img', 8);
    await small.page.waitForTimeout(1500);
    await shot(small.page, '57-designs-mobile', false);
    // She puts Rohan's words, as he wrote them, on a design of their own.
    await me.getByRole('button', { name: /A teammate’s words/ }).click();
    const whose = me.getByRole('dialog');
    await whose.getByRole('radio', { name: /^Rohan Mehta/ }).click();
    await shot(me, '57b-choose-words', false);
    await whose.getByRole('button', { name: 'Put on my T-shirt' }).click();
    await me.getByRole('radio', { name: 'Words from Rohan' }).waitFor({ timeout: 30_000 });
    await loaded(me, '[role=radio] img', 10);
    ok((await me.getByRole('radio', { name: 'Words from Rohan' }).getAttribute('aria-checked')) === 'true', 'a teammate’s words, as written, become a choice of their own');
    ok(JSON.stringify(await q(`SELECT r.spec->'text' t FROM "Design" d JOIN "DesignRevision" r ON r.id = d."currentRevisionId" JOIN "DesignSet" s ON s.id = d."setId" WHERE s."employeeId" = 'open-nisha' AND d.slot = 99`)).includes('Rohan here again'), 'printed exactly as Rohan last wrote them');
    await me.waitForTimeout(2500);
    await shot(me, '57c-words-on-shirt');
    await me.getByRole('radio', { name: 'Design 1' }).click();
    await me.getByLabel('Size', { exact: true }).selectOption({ label: 'M' });
    await me.getByLabel('Colour', { exact: true }).selectOption({ label: 'White' });
    // Only asked when there is more than one.
    if (await me.getByLabel('Shirt type').count()) await me.getByLabel('Shirt type').selectOption({ label: 'Round neck' });
    await me.getByRole('button', { name: 'Review my T-shirt' }).click();
    await me.getByRole('button', { name: 'Submit for Printing' }).click();
    await me.waitForURL('**/portal/reveal');
    ok((await q(`SELECT r.spec->>'symbol' AS symbol FROM "ShirtOrder" o JOIN "OrderRevision" v ON v."orderId" = o.id JOIN "DesignRevision" r ON r.id = v."designRevisionId" WHERE o."employeeId" = 'open-nisha'`))[0].symbol === 'lighthouse', 'she orders the shirt with its symbol');

    const [set] = await q(`SELECT id FROM "DesignSet" WHERE "employeeId" = 'open-nisha'`);
    await a.goto(`/admin/designs/${set.id}`);
    await a.getByText(/Based on feedback from .*Words by Claude/).waitFor();
    await a.getByText('Change the symbol').click();
    await a.getByRole('radio', { name: 'rocket' }).click();
    await a.getByText('Unsaved preview').waitFor();
    await shot(a, '58-design-editor');
    await a.goto('/admin/employees');
    await a.getByText('3 written').first().waitFor();
    await shot(a, '59-employees');
    await a.goto('/admin/employees/open-nisha');
    await a.getByText('Wrote to Rohan Mehta').waitFor();
    await shot(a, '60-employee');
    await a.goto('/admin');
    await a.getByText('Feedback still to come').waitFor();
    await shot(a, '61-overview');
    await a.goto('/admin/shirts');
    await a.getByRole('tab', { name: 'Back: Design 2' }).click();
    await a.getByLabel('Print a symbol that fits the words').waitFor();
    await a.getByAltText('Preview of this default design').waitFor();
    await a.waitForTimeout(1500);
    await shot(a, '62-defaults');
    const tiny = await person({ ...phone, storageState: await a.context().storageState() });
    await tiny.page.goto('/admin/settings');
    await tiny.page.waitForTimeout(500);
    await shot(tiny.page, '63-settings-mobile');
    await tiny.page.goto('/admin/chains');
    await shot(tiny.page, '64-board-mobile');
    for (const path of ['/admin/settings', '/admin/chains']) {
      await tiny.page.goto(path);
      ok(await tiny.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${path} fits on a phone`);
    }
    for (const path of ['/portal', '/portal/feedback']) {
      await r.goto(path);
      ok(await r.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${path} fits on a phone`);
    }
    await tiny.context.close();
    await small.context.close();

    await a.goto('/admin/settings');
    await a.getByRole('radio', { name: /Feedback chain/ }).click();
    await a.getByRole('button', { name: 'Switch to this' }).click();
    await a.getByRole('button', { name: 'Switch now' }).click();
    await a.getByText(/Feedback now works like this/).waitFor();
    await pages.dev.goto('/portal');
    await until('a chain for the four without a T-shirt', async () => (await q(`SELECT count(*)::int n FROM "ChainTurn" t JOIN "Chain" c ON c.id = t."chainId" WHERE c.status = 'ACTIVE'`))[0].n === 4);
    ok(true, 'switching back starts feedback chains for those who have no T-shirt yet');
  } finally {
    claude.close();
  }
}
