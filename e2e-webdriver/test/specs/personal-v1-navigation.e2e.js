import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { $, $$, browser } from '@wdio/globals';
import {
  focusWindowThatContainsMainSidebar,
  getNavigatorCurrentPath,
  openNavigatorFromSidebar,
  waitForNavigatorDirectoryListing,
} from '../helpers/main-window.js';

const normalizePath = value => value.replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();

async function waitForPath(target) {
  await browser.waitUntil(async () => normalizePath(await getNavigatorCurrentPath() || '') === normalizePath(target), {
    timeout: 30000,
    timeoutMsg: 'Navigator did not open the exact requested fixture path.',
  });
  await waitForNavigatorDirectoryListing();
}

async function editPath(target) {
  await $('.address-bar__edit-button').click();
  const input = $('[role="dialog"] input');
  await input.waitForDisplayed({ timeout: 15000 });
  await input.setValue(target);
  await browser.keys('Enter');
}

async function listEntryPaths() {
  const entries = await $$('[data-e2e-root="file-browser-entries"] [data-entry-path]');
  return Promise.all(entries.map(entry => entry.getAttribute('data-entry-path')));
}

describe('Personal V1 isolated navigation smoke', () => {
  let fixture;
  let left;
  let right;
  let alpha;
  let beta;

  before(() => {
    // Only files created by this test in a fresh OS temp directory are touched.
    fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'sigma-personal-navigation-'));
    left = path.join(fixture, 'left');
    right = path.join(fixture, 'right');
    fs.mkdirSync(left);
    fs.mkdirSync(right);
    alpha = path.join(left, 'alpha-中文.txt');
    beta = path.join(left, 'beta.txt');
    fs.writeFileSync(alpha, 'fixture only');
    fs.writeFileSync(beta, 'fixture only');
  });

  after(() => {
    if (fixture) fs.rmSync(fixture, { recursive: true, force: true });
  });

  it('uses the real address editor, directory columns, and name filter', async () => {
    await focusWindowThatContainsMainSidebar();
    await openNavigatorFromSidebar();
    await waitForNavigatorDirectoryListing();
    await editPath(left);
    await waitForPath(left);

    // The ancestor column contains the sibling directory. Click it through UI,
    // not by setting private navigator state; then return via the same editor.
    const toggle = $('.directory-columns__toggle');
    await toggle.waitForDisplayed({ timeout: 10000 });
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    let sibling;
    await browser.waitUntil(async () => {
      for (const entry of await $$('.directory-columns__entry')) {
        const title = await entry.getAttribute('title');
        if (title && normalizePath(title) === normalizePath(right)) {
          sibling = entry;
          return true;
        }
      }
      return false;
    }, { timeout: 30000, timeoutMsg: 'Sibling directory did not appear in the columns.' });
    await sibling.scrollIntoView();
    await sibling.click();
    await waitForPath(right);

    await editPath(left);
    await waitForPath(left);
    const rows = await $$('[data-e2e-root="file-browser-entries"] [data-entry-path]');
    assert.ok(rows.length >= 2, 'Expected both fixture files before filtering.');
    await rows[0].click();
    await browser.keys(['中', '文']);
    await browser.waitUntil(async () => {
      const paths = (await listEntryPaths()).map(normalizePath);
      return paths.includes(normalizePath(alpha)) && !paths.includes(normalizePath(beta));
    }, { timeout: 15000, timeoutMsg: 'Typed Chinese substring did not filter the current folder.' });

    await browser.keys('Escape');
    await browser.waitUntil(async () => {
      const paths = (await listEntryPaths()).map(normalizePath);
      return paths.includes(normalizePath(alpha)) && paths.includes(normalizePath(beta));
    }, { timeout: 15000, timeoutMsg: 'Escape did not restore both fixture rows.' });

    // Unavailable path is a visible error, not a previous suggestion being opened.
    const missing = path.join(fixture, 'not-created');
    await editPath(missing);
    await $('.address-bar-editor__submit-error').waitForDisplayed({ timeout: 30000 });
    assert.equal(normalizePath(await getNavigatorCurrentPath()), normalizePath(left));
    assert.equal(normalizePath(await $('[role="dialog"] input').getValue()), normalizePath(missing));
    await browser.keys('Escape');
  });
});
