#!/usr/bin/env node
/*
 * Cursor Cat test rig — `npm test` (or `node test-rig/test.js`).
 *
 *   main.test.js      main process against a fake Electron. Plain Node, no installs.
 *   renderer.test.js  the real renderer in src/harness.html, in a headless browser.
 *                     Needs Playwright: npm i -g playwright (it drives its own
 *                     Chromium, or the Edge or Chrome you already have).
 *
 * The renderer checks run in real time, so their sections run side by side, at
 * most four browsers at once: more would starve the frame-rate checks.
 *
 *   smoke.js          the real app in the real Electron; run it yourself with
 *                     `npm run smoke`, on Windows if you can.
 *
 * What only a real Windows desktop can show is listed in test-rig/MANUAL.md.
 */
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const MAX = 4;

const jobs = [['main', 'main.test.js'], ...['N', 'GH', 'AB', 'K', 'L', 'S', 'EF', 'CD', 'IP'].map(s => ['renderer ' + s, 'renderer.test.js', s])];
let failed = 0, skipped = 0, skipShown = false;
const run = ([name, file, ...args]) => new Promise((done) => {
  const p = spawn(process.execPath, [path.join(__dirname, file), ...args]);
  let out = '';
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', (code) => {
    if (code === 3) { skipped++; if (skipShown) return done(); skipShown = true; }
    console.log(out);
    if (code !== 0 && code !== 3) { failed++; console.log(`>> ${name} FAILED (exit ${code})\n`); }
    done();
  });
});
(async () => {
  const queue = jobs.slice();
  await Promise.all(Array.from({ length: MAX }, async () => { while (queue.length) await run(queue.shift()); }));
  console.log(failed ? `${failed} group(s) failed` : skipped ? 'main process green — renderer checks skipped (see above)' : 'all suites green');
  process.exitCode = failed ? 1 : 0;
})();
