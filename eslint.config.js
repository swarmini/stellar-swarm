// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Lint configuration: SonarSource's rules for JavaScript (the same ones
 * SonarQube and SonarCloud apply), run locally with `npm run lint`.
 */
const sonarjs = require('eslint-plugin-sonarjs');
const globals = require('globals');

module.exports = [
  { ignores: ['dist/**', 'node_modules/**', 'docs/**'] },
  sonarjs.configs.recommended,
  {
    // the game: plain browser scripts sharing window.StellarSwarm
    files: ['web/js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2020,
      sourceType: 'script',
      globals: { ...globals.browser },
    },
  },
  {
    // tests, build tools and this file: Node (CommonJS)
    files: ['tests/**/*.js', 'tools/**/*.js', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  {
    // page.evaluate() callbacks in these files run in the browser
    files: ['tests/e2e.js', 'tools/render-readme-art.js', 'tools/render-art.js', 'tools/lib/game-page.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser, StellarSwarm: 'readonly' } },
  },
];
