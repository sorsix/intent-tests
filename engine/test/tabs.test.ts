// `switch to the new tab` and `switch back to the first tab` in a real browser with the stub decider: a link with
// target="_blank" opens a tab in the same window (same cookies), and the steps move there only when the test says so.
// The new tab is the one tab the steps have not been in yet; none or several fail instead of guessing.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from '@playwright/test';
import type { ParsedStep, Step } from '../src/parse.ts';

const app = fileURLToPath(new URL('./fixture/', import.meta.url));
process.env.AT_APP_DIR = app;
Object.assign(process.env, { AT_DECIDER: 'stub', AT_MIN_LOOKS: '1', AT_SETTLE_MS: '0' });
const { StepRunner } = await import('../src/steps.ts');

const ORIGIN = 'http://tabs.test';
const pages: Record<string, string> = {
  '/calendar': `
    <h1>Calendar</h1>
    <a href="/session/7" target="_blank">See more...</a>
    <button type="button" onclick="window.open('/session/1'); window.open('/session/2')">Open both</button>
    <button type="button">Nothing</button>`,
  '/session/7': `<h1>Session Details</h1><p id="who"></p>
    <script>document.getElementById('who').textContent = document.cookie</script>`,
  '/session/1': '<h1>One</h1>',
  '/session/2': '<h1>Two</h1>',
};

let browser: Browser;
let context: BrowserContext;
let page: Page;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
});

async function fresh(): Promise<void> {
  await context?.close();
  context = await browser.newContext();
  await context.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: pages[new URL(route.request().url()).pathname] ?? 'not found',
    }),
  );
  await context.addCookies([{ name: 'user', value: 'nurse', url: ORIGIN }]);
  page = await context.newPage();
  await page.goto(`${ORIGIN}/calendar`);
}

const info = {
  title: 'tabs',
  testId: 'tabs',
  retry: 0,
  annotations: [],
  project: { name: 'parallel' },
  attach: async () => undefined,
} as unknown as TestInfo;

let n = 0;
const step = (s: Step, text: string): ParsedStep =>
  ({ ...s, number: ++n, label: String(n), file: 'x.md', line: n, text }) as ParsedStep;
const click = (target: string) => step({ kind: 'click', target }, `click ${target}`);
const newTab = () => step({ kind: 'tab', tab: 'new' }, 'switch to the new tab');
const firstTab = () => step({ kind: 'tab', tab: 'first' }, 'switch back to the first tab');
const outcome = (runner: InstanceType<typeof StepRunner>) => runner.records.at(-1)!.outcome;

test('switch to the new tab continues in the tab a link opened, as the same user', async () => {
  await fresh();
  const runner = new StepRunner(page, info);
  await runner.run(click('the "See more..." link'));
  assert.equal(new URL(runner.page.url()).pathname, '/calendar', 'a click alone stays in its tab');
  await runner.run(newTab());
  assert.notEqual(runner.page, page);
  assert.equal(new URL(runner.page.url()).pathname, '/session/7');
  assert.equal(await runner.page.textContent('#who'), 'user=nurse');
  assert.equal(outcome(runner), 'now in the new tab (http://tabs.test/session/7)');

  await runner.run(firstTab());
  assert.equal(runner.page, page);
  assert.equal(outcome(runner), 'now in the first tab (http://tabs.test/calendar)');
});

test('switch back to the first tab fails when the steps are already there', async () => {
  await fresh();
  const runner = new StepRunner(page, info);
  await assert.rejects(runner.run(firstTab()), /already in the first tab/);
});

test('a tab the steps have been in is no longer "the new tab"', async () => {
  await fresh();
  const runner = new StepRunner(page, info);
  await runner.run(click('the "See more..." link'));
  await runner.run(click('the "Nothing" button'));
  await runner.run(newTab());
  assert.equal(new URL(runner.page.url()).pathname, '/session/7', 'a step in between is fine');
  await runner.run(firstTab());
  await assert.rejects(
    runner.run(newTab()),
    /No new tab opened: every tab of this window has been switched to already/,
  );
  assert.equal(runner.page, page);
});

test('a step that opened two tabs makes "the new tab" ambiguous', async () => {
  await fresh();
  const runner = new StepRunner(page, info);
  await runner.run(click('the "Open both" button'));
  await assert.rejects(runner.run(newTab()), /2 new tabs are open .* is ambiguous/);
  assert.equal(runner.page, page);
});
