// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Opens the game in a Playwright browser context. Shared by the end-to-end
 * checks (tests/e2e.js) and the README artwork (tools/render-readme-art.js).
 */
const path = require('path');

const root = path.resolve(__dirname, '..', '..');

/** file:// URL of a page in the repository, e.g. 'web/index.html'. */
function pageUrl(page) {
  return 'file://' + path.resolve(root, page);
}

/**
 * @param {import('playwright').Browser} browser
 * @param {object} options
 * @param {string} options.url
 * @param {string} [options.hash] '#phone' or '#desktop' forces a format
 * @param {object} [options.context] Playwright context options (viewport, device...)
 * @param {Function} [options.initScript] runs in the page before the game loads
 * @returns {Promise<import('playwright').Page>} the page; `page.errors` collects page errors
 */
async function openGame(browser, { url, hash, context, initScript }) {
  const ctx = await browser.newContext(context);
  if (initScript) await ctx.addInitScript(initScript);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  await page.goto(url + (hash || ''));
  await page.evaluate(() => document.fonts.load('8px "Press Start 2P"'));
  return page;
}

module.exports = { root, pageUrl, openGame };
