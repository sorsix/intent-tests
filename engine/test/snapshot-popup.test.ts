// A pop-up in an overlay (a date or time picker's panel, an autocomplete's suggestions) is named "open calendar" or
// "open pop-up" whether it was opened from a dialog or straight from the page. From the page it is only named: the
// page's own fields stay listed, since such a pop-up usually has no backdrop and the person can still use them.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from '@playwright/test';

process.env.AT_APP_DIR = fileURLToPath(new URL('./fixture/', import.meta.url));
process.env.AT_DECIDER = 'stub';
const { snapshot } = await import('../src/snapshot.ts');

let browser: Browser;
let page: Page;
before(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
after(async () => {
  await browser?.close();
});

const overlay = (pane: string) =>
  `<div class="cdk-overlay-container" style="position:fixed;inset:0;pointer-events:none">
    <div class="cdk-overlay-pane" style="position:absolute;top:120px;left:40px;pointer-events:auto">${pane}</div></div>`;
const timePicker = `<div role="grid" aria-label="Time"><button aria-label="expand_less">^</button>
  <input aria-label="Hours" value="10"><button aria-label="expand_more">v</button></div><button>OK</button>`;
const form = `<main><section><h2>Session Details</h2><label>Session Name <input></label>
  <button aria-label="Start time">schedule</button><button>Save</button></section></main>`;

async function sections(html: string) {
  await page.setContent(html);
  const snap = await snapshot(page);
  return Object.fromEntries(snap.elements.map((e) => [e.name, e.section ?? '']));
}

test('a picker opened from the page names its buttons, and the page stays listed', async () => {
  const s = await sections(form + overlay(timePicker));
  assert.equal(s.OK, 'open calendar');
  assert.equal(s.expand_more, 'open calendar');
  assert.equal(s.Save, 'Session Details');
  assert.ok('Session Name' in s, 'the page fields are still listed');
});

test('a pop-up without a grid opened from the page is an open pop-up', async () => {
  const s = await sections(
    form + overlay('<div role="listbox"><button>City Hospital</button></div>'),
  );
  assert.equal(s['City Hospital'], 'open pop-up');
});

test('an overlay without controls (a tooltip) names nothing', async () => {
  const s = await sections(form + overlay('<div role="tooltip">Pick a start time</div>'));
  assert.equal(s.Save, 'Session Details');
  assert.ok(!Object.values(s).includes('open pop-up'));
});

test('an overlay pane that holds a dialog is not a pop-up of the page', async () => {
  // A non-modal panel rendered as a dialog in an overlay pane: its buttons keep their own section.
  const s = await sections(
    form +
      overlay(
        '<div role="dialog" aria-label="Filters"><h3>Filters</h3><button>Apply</button></div>',
      ),
  );
  assert.notEqual(s.Apply, 'open pop-up');
});

test('a picker opened from a dialog is still the only thing listed', async () => {
  await page.setContent(
    `${form}<div role="dialog" aria-modal="true" aria-label="Modify Event" style="width:600px">
      <button aria-label="Start time">schedule</button><button>Save changes</button></div>` +
      overlay(timePicker),
  );
  const snap = await snapshot(page);
  const s = Object.fromEntries(snap.elements.map((e) => [e.name, e.section ?? '']));
  assert.equal(s.OK, 'open calendar');
  assert.ok(!('Save changes' in s), 'the dialog behind the picker is not listed');
  assert.ok(!('Save' in s), 'the page behind the dialog is not listed');
});
