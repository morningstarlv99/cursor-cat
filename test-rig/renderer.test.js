#!/usr/bin/env node
/*
 * Cursor Cat — renderer tests. Drives the real src/renderer.js inside
 * src/harness.html (which mirrors main.js: same pointer poll, same deduped
 * cursor stream, same hittest.js) in headless Chromium.
 *
 *   node test-rig/renderer.test.js          every section
 *   node test-rig/renderer.test.js BN       only sections B and N
 *
 * Needs Playwright:  npm i -g playwright  &&  npx playwright install chromium
 * Exits 3 (and says so) when Playwright isn't available.
 *
 * Not covered here — needs a real Windows desktop: DWM trails, the tray icon,
 * OS-level click-through and focus, taskbar/Start-menu stacking, DPI changes,
 * real CPU, audible sound, the .bat launchers. See MANUAL.md.
 */
'use strict';
const path = require('path');

function loadPlaywright() {
  for (const m of ['playwright', 'playwright-core']) { try { return require(m); } catch (_) {} }
  try {
    const root = require('child_process').execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    for (const m of ['playwright', 'playwright-core']) { try { return require(path.join(root, m)); } catch (_) {} }
  } catch (_) {}
  return null;
}
const pw = loadPlaywright();
if (!pw) {
  console.log('cursor-cat · renderer — SKIPPED: Playwright not found (npm i -g playwright && npx playwright install chromium)');
  process.exit(3);
}

const ONLY = process.argv[2] || '';
const want = (s) => !ONLY || ONLY.includes(s);
const HARNESS = path.join(__dirname, '..', 'src', 'harness.html');
const VW = 1280, VH = 800, TASKBAR = 48, FOOT_Y = VH - TASKBAR, FOOT_FROM_TOP = 165, PET_TOP = FOOT_Y - FOOT_FROM_TOP;
const U = 96, ARRIVE = 26, NEAR = 60, FAR = 520, SPEED_RUN = 460;
const STRIDE_WALK = U * 0.08, STRIDE_RUN = U * 0.215;
const HIGH_Y = 200;          // pointer parked high: never "low", never over the cat
const LOW_Y = FOOT_Y - 60;   // pointer just above the taskbar, at the cat's chest

const results = [];
const check = (id, name, ok, detail) => results.push({ id, name, ok: !!ok, detail: detail == null ? '' : String(detail) });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const unwrap = (a, b) => { let d = b - a; while (d < -Math.PI) d += 2 * Math.PI; while (d > Math.PI) d -= 2 * Math.PI; return d; };

(async () => {
  // Playwright's own Chromium if it is there, else the Edge or Chrome already installed
  const args = ['--autoplay-policy=no-user-gesture-required'];   // as main.js does
  let browser = null, why = '';
  for (const o of [{}, { channel: 'msedge' }, { channel: 'chrome' }]) { try { browser = await pw.chromium.launch({ ...o, args }); break; } catch (e) { why = String(e).split('\n')[0]; } }
  if (!browser) { console.log('cursor-cat · renderer — SKIPPED: no Chromium, Edge or Chrome to drive (' + why + ')'); process.exit(3); }
  const page = await browser.newPage({ viewport: { width: VW, height: VH } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  // loudness probe: everything the page plays also goes through an analyser
  await page.addInitScript(() => {
    const real = AudioNode.prototype.connect; let an = null;
    AudioNode.prototype.connect = function (to, ...r) {
      if (to === this.context.destination) { if (!an) { an = this.context.createAnalyser(); an.fftSize = 2048; } real.call(this, an); }
      return real.call(this, to, ...r);
    };
    window.__rms = () => { if (!an) return 0; const b = new Float32Array(2048); an.getFloatTimeDomainData(b); return Math.sqrt(b.reduce((s, v) => s + v * v, 0) / b.length); };
  });
  await page.goto(require('url').pathToFileURL(HARNESS).href);
  await page.waitForFunction(() => window.__ccDebug && __ccDebug.frames > 2 && __harness.rect, null, { timeout: 10000 });

  const drive = (x, y) => page.evaluate(([x, y]) => __driveCursor(x, y), [x, y]);
  const D = () => page.evaluate(() => {
    const d = __ccDebug;
    return { state: d.state, x: d.pos.x, footY: d.pos.y, facing: d.facing, facingF: d.facingF, vel: d.vel, phase: d.gaitPhase,
             gaze: d.gaze, hovering: d.hovering, purring: d.purring, rect: d.rect, emote: d.emote, frames: d.frames, tel: d.telemetry,
             solid: __harness.solid, solidLog: __harness.solidLog.slice(), menu: __harness.menuOpened };
  });
  async function until(pred, timeout = 6000, step = 25) {
    const t0 = Date.now();
    for (;;) { const d = await D(); if (pred(d)) return d; if (Date.now() - t0 > timeout) return null; await sleep(step); }
  }
  const clampX = (x) => Math.max(U / 2, Math.min(VW - U / 2, x));
  async function settle(x, y = HIGH_Y) {
    await drive(x, y);
    return until(d => d.state === 'sit' && Math.abs(d.vel) < 0.5 && Math.abs(d.x - clampX(x)) <= ARRIVE + 2, 9000);
  }
  // per-frame samples taken from the page's own rAF
  const sample = (ms) => page.evaluate((ms) => new Promise(res => {
    const out = [], t0 = performance.now();
    (function f() {
      const d = __ccDebug;
      out.push({ t: performance.now() - t0, x: d.pos.x, vel: d.vel, state: d.state, phase: d.gaitPhase, facing: d.facing, facingF: d.facingF, emote: d.emote });
      if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(out);
    })();
  }), ms);
  const ink = () => page.evaluate(() => {
    const cv = document.getElementById('cv'), c = cv.getContext('2d'), dpr = window.devicePixelRatio || 1;
    const W = cv.width, H = cv.height, a = c.getImageData(0, 0, W, H).data;
    let minX = W, minY = H, maxX = -1, maxY = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[(y * W + x) * 4 + 3] > 24) {
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    return { minX: minX / dpr, minY: minY / dpr, maxX: maxX / dpr, maxY: maxY / dpr };
  });
  const catPagePoint = async (dy = 60) => { const d = await D(); return { x: d.x, y: PET_TOP + FOOT_FROM_TOP - dy }; };

  /* ---------------- A: boot + geometry ---------------- */
  if (want('A')) {
    const d0 = await D(); await sleep(300); const d1 = await D();
    check('A1', 'boots: renderer running, bounds applied (footY from onBounds)', d0.footY === FOOT_Y && d1.frames > d0.frames, `footY=${d0.footY} frames ${d0.frames}→${d1.frames}`);
    await settle(640);
    await until(d => d.emote === null, 3000);
    const d = await D(), box = d.rect, k = await ink();
    check('A2', 'hit box published: 96 wide, centred on the cat, bottom exactly on the foot line (not in the taskbar)',
      box && box.w === 96 && Math.abs(box.x + 48 - d.x) <= 1 && box.y + box.h === FOOT_FROM_TOP, JSON.stringify(box));
    check('A3', 'hit box reaches the ear tips (top of the drawn ink)', box && k.minY >= box.y - 1, `ink top ${k.minY.toFixed(1)} vs box top ${box && box.y}`);
    check('A4', 'drawn cat ≈128 px tall (design size), strip transparent away from it',
      Math.abs((k.maxY - k.minY) - 128) <= 6 && k.minX > d.x - 70 && k.maxX < d.x + 70, `ink ${k.minX.toFixed(0)}..${k.maxX.toFixed(0)} × ${k.minY.toFixed(0)}..${k.maxY.toFixed(0)}`);
  }

  /* ---------------- B: following ---------------- */
  if (want('B')) {
    await settle(640);
    await drive(940, HIGH_Y);
    const w = await until(d => d.state === 'walk', 800);
    check('B1', `WALK when ${NEAR} < |dx| ≤ ${FAR}`, !!w);
    await settle(200);
    await drive(1150, HIGH_Y);
    const s = await sample(2600);
    const runIdx = s.findIndex(f => f.state === 'run');
    const toWalk = s.findIndex((f, i) => i > runIdx && runIdx >= 0 && f.state === 'walk');
    const adxAtSwitch = toWalk > 0 ? Math.abs(1150 - s[toWalk].x) : null;
    check('B2', `RUN when |dx| > ${FAR}`, runIdx >= 0 && runIdx < 10, `run at frame ${runIdx}`);
    check('B3', 'RUN→WALK hysteresis near FAR×0.6 (312 px)', adxAtSwitch != null && adxAtSwitch > 270 && adxAtSwitch <= 320, `switched at adx ${adxAtSwitch && adxAtSwitch.toFixed(0)}`);
    const steps = s.slice(1).map((f, i) => Math.abs(f.x - s[i].x));
    const maxStep = Math.max(...steps);
    check('B4', 'no teleport: per-frame step bounded by run speed', maxStep <= SPEED_RUN * 0.05 + 0.5, `max ${maxStep.toFixed(1)} px/frame`);
    const early = Math.abs(s[Math.min(6, s.length - 1)].x - s[0].x), late = Math.abs(s[Math.min(36, s.length - 1)].x - s[30].x);
    check('B5', 'eased start: ramps up rather than jumping to full speed', early < late, `first 6 frames ${early.toFixed(1)} px vs frames 30–36 ${late.toFixed(1)} px`);
    const fin = await until(d => d.state === 'sit' && Math.abs(d.vel) < 0.5, 6000);
    check('B6', `settles within ARRIVE (${ARRIVE} px) and sits`, fin && Math.abs(1150 - fin.x) <= ARRIVE, fin && `adx ${Math.abs(1150 - fin.x).toFixed(1)}`);
    const rest = await D();
    await drive(rest.x + 45, HIGH_Y);
    await sleep(700);
    const after = await D();
    check('B7', 'dead band: a 45 px nudge does not start a walk', after.state === 'sit' && Math.abs(after.x - rest.x) < 1);
  }

  /* ---------------- N: feel fixes ---------------- */
  if (want('N')) {
    // N1 gaze — the cat looks UP at a high pointer (v1.0 pinned it looking down)
    await settle(640);
    const c = await D();
    await drive(c.x + 20, 100); await sleep(150);
    const up = (await D()).gaze;
    await drive(c.x + 20, FOOT_Y - 10); await sleep(150);
    const low = (await D()).gaze;
    await drive(c.x - 50, 300); await sleep(150);
    const left = (await D()).gaze;
    check('N1', 'gaze: looks up at a high pointer, level/down at a low one, left when it is left',
      up.y < -3 && low.y > up.y + 3 && low.y >= 0 && left.x < 0 && up.x > 0, `up ${up.y.toFixed(2)}  low ${low.y.toFixed(2)}  left.x ${left.x.toFixed(2)}`);

    // N2 gait phase tracks distance travelled, and stands still with the cat
    await settle(200);
    await drive(700, HIGH_Y);
    const s = await sample(1800);
    let dPh = 0, dX = 0;
    for (let i = 1; i < s.length; i++) if (s[i].state === 'walk' && Math.abs(s[i].vel) > 60) { dPh += Math.abs(unwrap(s[i - 1].phase, s[i].phase)); dX += Math.abs(s[i].x - s[i - 1].x); }
    const ratio = dPh / Math.max(1, dX);
    await until(d => d.state === 'sit' && Math.abs(d.vel) < 0.5, 5000);
    const p0 = (await D()).phase; await sleep(500); const p1 = (await D()).phase;
    check('N2', 'gait phase advances with distance (paws plant), and stops when the cat stops',
      ratio > 1 / STRIDE_RUN * 0.9 && ratio < 1 / STRIDE_WALK * 1.1 && Math.abs(unwrap(p0, p1)) < 0.02,
      `${ratio.toFixed(4)} rad/px (expected ${(1 / STRIDE_RUN).toFixed(4)}–${(1 / STRIDE_WALK).toFixed(4)}), at rest Δ${Math.abs(unwrap(p0, p1)).toFixed(3)}`);

    // N3 no gait pop on RUN↔WALK
    await settle(150);
    await drive(1180, HIGH_Y);
    const r = await sample(2600);
    let worst = 0, where = -1;
    for (let i = 6; i < r.length; i++) if (r[i].state !== r[i - 1].state && (r[i].state === 'walk' || r[i].state === 'run')) {
      const prev = r.slice(i - 5, i).map((f, j, a) => j ? Math.abs(unwrap(a[j - 1].phase, f.phase)) : null).filter(v => v != null).sort((a, b) => a - b);
      const med = prev[Math.floor(prev.length / 2)] || 0.01, jump = Math.abs(unwrap(r[i - 1].phase, r[i].phase));
      if (jump / Math.max(med, 0.01) > worst) { worst = jump / Math.max(med, 0.01); where = i; }
    }
    check('N3', 'no gait pop at the RUN→WALK switch (phase step stays in line with its neighbours)', where >= 0 && worst < 1.6, `worst ratio ${worst.toFixed(2)} at frame ${where}`);

    // N4 a sitting cat doesn't flip-flop when the pointer wobbles across it
    const sat = await settle(640);
    let flips = 0, last = sat.facing;
    for (let i = 0; i < 30; i++) {
      await drive(sat.x + (i % 2 ? 35 : -35), HIGH_Y); await sleep(70);
      const d = await D(); if (d.facing !== last) { flips++; last = d.facing; }
    }
    const stillSitting = (await D()).state === 'sit';
    check('N4', 'pointer wobbling ±35 px across a sitting cat: no facing flips (v1.0: ~1 per wobble)', flips === 0 && stillSitting, `${flips} flips`);

    // N5 turns ease through zero instead of snapping
    await settle(300);
    await drive(1000, HIGH_Y); await sleep(500);
    await drive(80, HIGH_Y);
    const t = await sample(900);
    const mid = t.filter(f => Math.abs(f.facingF) < 0.8).length;
    check('N5', 'turning around sweeps through the middle (eased facing), ends facing left',
      mid >= 2 && t[t.length - 1].facingF < -0.95, `${mid} in-between frames, end ${t[t.length - 1].facingF.toFixed(2)}`);

    // N6 arrival glides to a stop instead of halting dead
    await settle(300);
    await drive(560, HIGH_Y);
    const g = await sample(3200);
    const k = g.findIndex((f, i) => i > 0 && f.state === 'sit' && g[i - 1].state !== 'sit');
    const vIn = k > 0 ? Math.abs(g[k].vel) : 0, vNext = k > 0 && g[k + 1] ? Math.abs(g[k + 1].vel) : 0;
    const glide = k > 0 ? Math.abs(g[Math.min(g.length - 1, k + 20)].x - g[k].x) : 0;
    check('N6', 'arrives with a short glide: no one-frame drop to zero', k > 0 && vIn > 5 && vNext > vIn * 0.6 && glide > 0.5,
      `v at sit ${vIn.toFixed(1)} → next ${vNext.toFixed(1)} px/s, glide ${glide.toFixed(1)} px`);
  }

  /* ---------------- C: edges ---------------- */
  if (want('C')) {
    await drive(0, HIGH_Y);
    const l = await until(d => d.state === 'sit' && Math.abs(d.vel) < 0.5 && d.x <= U / 2 + ARRIVE + 2, 12000);
    check('C1', 'left edge: never past U/2, rests near the wall', l && l.x >= U / 2 && l.x <= U / 2 + ARRIVE + 2, l && l.x.toFixed(1));
    await drive(VW + 300, HIGH_Y);
    const r = await until(d => d.state === 'sit' && Math.abs(d.vel) < 0.5 && d.x > VW / 2, 12000);
    check('C2', 'right edge with the pointer off-display: stays inside, rests near the wall', r && r.x <= VW - U / 2 && r.x >= VW - U / 2 - ARRIVE - 2, r && r.x.toFixed(1));
    check('C3', 'telemetry adx uses the clamped target (small at the wall, not hundreds)', r && r.tel.adx <= ARRIVE + 2, r && `adx ${r.tel.adx}`);
  }

  /* ---------------- D: sleep ---------------- */
  if (want('D')) {
    await page.evaluate(() => __ccDebug.setSleepAfter(1500));
    await settle(640);
    const s = await until(d => d.state === 'sleep', 4000);
    check('D1', 'sleeps after SLEEP_AFTER of stillness', !!s);
    const sx = (await D()).x;
    await drive(sx + 10, HIGH_Y + 40);
    const w = await until(d => d.state === 'sit' && d.emote === '!', 1500);
    check('D2', 'wakes on a pointer move → SIT + "!"', !!w);
    await drive(40, HIGH_Y); await sleep(200);
    await page.evaluate(() => __ccDebug.forceCursorIdle(5000));
    await sleep(400);
    const chase = await D();
    check('D3', 'never falls asleep mid-chase', chase.state === 'run' || chase.state === 'walk', chase.state);
    await page.evaluate(() => __ccDebug.setSleepAfter(8000));
  }

  /* ---------------- E: wave ---------------- */
  if (want('E')) {
    const c = await settle(640);
    await sleep(3300);                                   // clear any earlier wave cooldown
    await drive(c.x + 10, LOW_Y);
    const w = await until(d => d.state === 'wave', 1500);
    check('E1', 'waves when the pointer rests just above it', !!w);
    const seen = []; let prev = 'wave';
    const t0 = Date.now();
    while (Date.now() - t0 < 4200) { const d = await D(); if (d.state === 'wave' && prev !== 'wave') seen.push(Date.now() - t0); prev = d.state; await sleep(40); }
    check('E2', 'wave cooldown ≥ 3.2 s', seen.length <= 1 && (seen.length === 0 || seen[0] >= 3100), `re-waves at ${seen.join(', ')} ms`);
    await drive(c.x + 10, HIGH_Y); await sleep(3400);
    await drive(c.x + 12, 500);
    const none = await until(d => d.state === 'wave', 900);
    check('E3', 'no wave when the pointer is near but not low', !none);
  }

  /* ---------------- F: surprise ---------------- */
  if (want('F')) {
    await settle(640); await until(d => d.emote === null, 3000);
    for (let i = 0; i < 6; i++) await drive(i % 2 ? 900 : 380, HIGH_Y);
    const s = await until(d => d.emote === '!?', 600);
    check('F1', '"!?" on a fast flick', !!s);
    await until(d => d.emote === null, 1500);
    for (let i = 0; i < 6; i++) await drive(i % 2 ? 380 : 900, HIGH_Y);
    const again = await until(d => d.emote === '!?', 400);
    check('F2', '"!?" respects its 2.6 s cooldown', !again);
  }

  /* ---------------- G: the click-through contract ---------------- */
  if (want('G')) {
    await settle(300);
    await until(d => d.emote === null, 3000);
    const log0 = (await D()).solidLog.length;
    await drive(900, LOW_Y);                             // pointer parks low, far from the cat
    // (a low pointer makes it stop and wave ~40 px short — the pointer is still inside its box)
    const arrived = await until(d => d.state !== 'walk' && d.state !== 'run' && Math.abs(d.vel) < 0.5 && Math.abs(d.x - 900) < 44, 8000);
    await sleep(400);
    const g1 = await D();
    check('G1', 'cat walking under a RESTING pointer does not become clickable', arrived && g1.solidLog.length === log0 && !g1.hovering && !g1.solid,
      `solid changes: ${g1.solidLog.length - log0}`);
    const at = await D();
    await drive(Math.round(at.x) + 4, LOW_Y - 10);       // the user moves onto the cat
    const h = await until(d => d.hovering && d.solid, 500);
    const p = await until(d => d.purring, 1600);
    check('G2', 'moving onto the cat → hover; purr after ~0.9 s', !!h && !!p);
    await page.evaluate(() => __bounds(500));           // a "display change" moves the cat out from under the pointer
    const rel = await until(d => !d.solid && !d.hovering && !d.purring, 600);
    check('G3', 'cat leaving a still pointer releases the mouse and stops the purr', !!rel);
    await page.evaluate((w) => __bounds(w), VW);
    await settle(640);
    await page.evaluate((w) => __bounds(w), VW);          // same geometry: the cat doesn't move, main still forgot the box
    const rb = await until(() => true, 0) && await page.waitForFunction(() => !!__harness.rect, null, { timeout: 800 }).then(() => true, () => false);
    check('G5', 'after a display change the cat re-publishes its box (even when it did not move)', rb);
    const l0 = (await D()).solidLog.length;
    for (const x of [100, 300, 1000, 1200]) { await drive(x, LOW_Y - 30); await sleep(40); await drive(x + 1, LOW_Y - 30); }
    await drive(640, HIGH_Y);
    const g4 = await D();
    const spurious = g4.solidLog.slice(l0).filter(Boolean).length;
    check('G4', 'never solid anywhere else on the strip', spurious === 0, `${spurious} solid flips away from the cat`);
  }

  /* ---------------- H: clicks ---------------- */
  if (want('H')) {
    await settle(640); await until(d => d.emote === null, 3000);
    let pt = await catPagePoint();
    await page.mouse.dblclick(pt.x, pt.y);
    const m = await until(d => d.state === 'meow', 400);
    const e = (await D()).emote;
    check('H1', 'double-click on the cat → MEOW + ♥', !!m && e === '♥', `${m && m.state} ${e}`);
    const t0 = Date.now();
    const back = await until(d => d.state === 'sit', 2000, 15);
    const dur = Date.now() - t0;
    check('H2', 'MEOW returns to SIT after ~0.9 s', !!back && dur > 500 && dur < 1300, `${dur} ms`);
    await page.evaluate(() => __setPrefs({ sounds: true }));
    const errs0 = errors.length;
    pt = await catPagePoint(); await page.mouse.dblclick(pt.x, pt.y); await sleep(600);
    check('H3', 'meow with sound on: WebAudio path runs clean', errors.length === errs0);
    await until(d => d.state === 'sit' && d.emote === null, 2500);
    await page.evaluate(() => __setPrefs({ sounds: false, paused: true })); await sleep(150);
    pt = await catPagePoint(); await page.mouse.dblclick(pt.x, pt.y); await sleep(300);
    const pz = await D();
    check('H4', 'a paused (sleeping) cat ignores double-clicks', pz.state === 'sit' && pz.emote !== '♥', `${pz.state} ${pz.emote}`);
    await page.evaluate(() => __setPrefs({ paused: false })); await sleep(200);
    const m0 = (await D()).menu;
    pt = await catPagePoint(); await page.mouse.click(pt.x, pt.y, { button: 'right' }); await sleep(150);
    const j = await D();
    check('H5', 'right-click on the cat opens the menu — and nothing quits', j.menu === m0 + 1 && j.state !== 'wave', `menu ${m0}→${j.menu}, state ${j.state}`);
    pt = await catPagePoint(); await page.mouse.click(pt.x, pt.y, { button: 'right' }); await page.mouse.click(pt.x, pt.y, { button: 'right' }); await sleep(150);
    const j2 = await D();
    check('H6', 'double right-click is no longer a hidden quit', j2.state !== 'wave' && j2.menu === m0 + 3, `state ${j2.state}, menu opens ${j2.menu - m0}`);
  }

  /* ---------------- L: slow pointer, purr sound ---------------- */
  if (want('L')) {
    await settle(640);
    await drive(645, HIGH_Y);                                   // fresh movement first: settling may have taken longer than 1.5 s
    await page.evaluate(() => __ccDebug.setSleepAfter(1500));
    // 2 px per poll tick is ~125 px/s, back and forth within reach of the cat
    const creep = (ms) => page.evaluate((ms) => new Promise(res => {
      const t0 = performance.now(); let x = 640, d = 2, slept = false, woke = false;
      const id = setInterval(() => {
        x += d; if (x > 665 || x < 615) d = -d;
        __driveCursor(x, 200);
        if (__ccDebug.state === 'sleep') slept = true; else woke = true;
        if (performance.now() - t0 > ms) { clearInterval(id); res({ slept, woke }); }
      }, 16);
    }), ms);
    const c = await creep(3000);
    check('L1', 'does not fall asleep while the pointer moves slowly', !c.slept);
    await settle(640);
    const s = await until(d => d.state === 'sleep', 4000);
    const w = await creep(1000);
    check('L2', 'a slow pointer wakes a sleeping cat', !!s && w.woke, `slept ${!!s}`);
    await settle(640); await until(d => d.state === 'sleep', 4000);
    await page.evaluate(() => new Promise(res => { let i = 0; const id = setInterval(() => { __driveCursor(640 + (i % 2), 200); if (++i > 40) { clearInterval(id); res(); } }, 25); }));
    check('L3', 'a 1 px jitter does not wake it', (await D()).state === 'sleep');
    await page.evaluate(() => __ccDebug.setSleepAfter(8000));

    await page.evaluate(() => __setPrefs({ sounds: true }));
    await settle(640); await until(d => d.state === 'sit' && d.emote === null, 3000);
    const pt = await catPagePoint(); await drive(pt.x + 5, pt.y); await drive(pt.x + 6, pt.y);
    await until(d => d.purring, 2000); await sleep(700);
    const loud = (ms) => page.evaluate((ms) => new Promise(res => { const o = [], t0 = performance.now(); const id = setInterval(() => { const t = performance.now() - t0; o.push([t, __rms()]); if (t > ms) { clearInterval(id); res(o); } }, 10); }), ms);
    const mean = (a) => a.reduce((s, v) => s + v[1], 0) / Math.max(1, a.length);
    const on = mean(await loud(500));
    await page.evaluate(() => __setPrefs({ sounds: false })); await sleep(600);
    const muted = mean(await loud(200));
    await page.evaluate(() => __setPrefs({ sounds: true })); await sleep(600);
    const again = mean(await loud(500));
    check('L4', 'unmuting while it purrs brings the purr back', on > 0 && muted < on * 0.01 && again > on * 0.4, `on ${on.toExponential(1)}, muted ${muted.toExponential(1)}, unmuted ${again.toExponential(1)}`);
    await drive(pt.x + 6, HIGH_Y);
    const fade = await loud(420);
    const late = mean(fade.filter(v => v[0] > 270 && v[0] < 330)), gone = mean(fade.filter(v => v[0] > 400));
    check('L5', 'purr fades out smoothly (nearly silent by 0.3 s, not cut off)', late < again * 0.35 && gone < again * 0.02, `at 0.3 s ${(late / again).toFixed(2)}, at 0.4 s ${(gone / again).toFixed(2)} of full`);
    await page.evaluate(() => __setPrefs({ sounds: false }));
  }

  /* ---------------- I: loop + pause ---------------- */
  if (want('I')) {
    await settle(640); await until(d => d.emote === null && !d.hovering, 3000); await sleep(500);
    const f0 = (await D()).frames; await sleep(1000); const f1 = (await D()).frames;
    const idle = f1 - f0;
    await drive(100, HIGH_Y); await sleep(100);
    const a0 = (await D()).frames; await sleep(500); const a1 = (await D()).frames;
    const active = (a1 - a0) * 2;
    check('I1', 'throttles to ~20 fps when quiet, full rate when moving', idle >= 12 && idle <= 40 && active >= 45, `idle ${idle} fps, active ${active} fps`);
    await settle(640);
    await page.evaluate(() => __setPrefs({ paused: true })); await sleep(200);
    const z0 = (await D()).frames; await drive(900, HIGH_Y); await sleep(500); const z1 = (await D()).frames;
    check('I2', 'pause parks the loop (no frames, no following)', z1 - z0 <= 1, `${z1 - z0} frames while paused`);
    await page.evaluate(() => __ccDebug.setSleepAfter(1500));
    await page.evaluate(() => __setPrefs({ paused: false }));
    await settle(900); await sleep(200);
    await page.evaluate(() => __setPrefs({ paused: true })); await sleep(2200);
    await page.evaluate(() => __setPrefs({ paused: false })); await sleep(300);
    const r = await D();
    check('I3', 'resume after a long pause wakes up (not instantly asleep)', r.state !== 'sleep' && r.frames > z1, r.state);
    await page.evaluate(() => __ccDebug.setSleepAfter(8000));
  }

  /* ---------------- K: size, volume, out of the way ---------------- */
  if (want('K')) {
    for (const [scale, id] of [[1.4, 'K1'], [0.7, 'K2']]) {
      await page.evaluate(([w, k]) => __bounds(w, k), [VW, scale]);
      await settle(640); await until(d => d.emote === null, 3000); await sleep(100);
      const d = await D(), b = d.rect, k = await ink(), foot = Math.round(165 * scale);
      check(id, `size ${scale}: cat and hit box scale together, feet stay on the line, nothing clipped`,
        b.w === Math.round(96 * scale) && b.y + b.h === foot && Math.abs((k.maxY - k.minY) - 128 * scale) <= 8 && k.minY >= b.y - 1 && k.minY > 0,
        `box ${JSON.stringify(b)}, ink ${k.minY.toFixed(0)}..${k.maxY.toFixed(0)}`);
    }
    await page.evaluate(([w, k]) => __bounds(w, k), [VW, 1.4]);
    await settle(640); await page.evaluate(() => __ping()); await sleep(300);
    check('K3', 'the largest size still has room for its speech bubble', (await ink()).minY > 0, JSON.stringify(await ink()));
    await drive(0, HIGH_Y);
    const l = await until(d => d.state === 'sit' && Math.abs(d.vel) < 0.5 && d.x < 120, 9000);
    check('K4', 'large cat stops with its whole body on the display', l && l.x >= 96 * 1.4 / 2 - 0.5, l && l.x.toFixed(1));
    await page.evaluate((w) => __bounds(w), VW);

    await settle(640); await until(d => d.emote === null, 3000);
    await page.evaluate(() => __setPrefs({ sounds: true }));
    const pt = await catPagePoint(); await drive(pt.x + 5, pt.y); await drive(pt.x + 6, pt.y);
    await until(d => d.purring, 2000);
    const at = async (volume) => {
      await page.evaluate((volume) => __setPrefs({ volume }), volume); await sleep(700);
      return page.evaluate(() => new Promise(res => { let s = 0, n = 0; const id = setInterval(() => { s += __rms(); if (++n === 60) { clearInterval(id); res(s / n); } }, 12); }));
    };
    const quiet = await at('quiet'), normal = await at('normal'), loud = await at('loud');
    check('K5', 'volume: quiet < normal < loud, changing while it purrs', quiet > 0 && quiet < normal * 0.7 && loud > normal * 1.3, [quiet, normal, loud].map(v => v.toExponential(1)).join(' '));
    await page.evaluate(() => __setPrefs({ sounds: false, volume: 'normal' }));

    await settle(640);
    await page.evaluate(() => __hidden(true)); await sleep(150);
    const h0 = (await D()).frames; await drive(900, HIGH_Y); await sleep(500); const h1 = (await D()).frames;
    await page.evaluate(() => __hidden(false));
    const follows = await until(d => d.state === 'walk' || d.state === 'run', 1500);
    check('K6', 'behind a full-screen app it draws nothing; afterwards it carries on following', h1 === h0 && !!follows, `${h1 - h0} frames while hidden`);
  }

  /* ---------------- P, J: second launch, goodbye ---------------- */
  if (want('P')) {
    await settle(640); await sleep(3300);
    await page.evaluate(() => __ping());
    const p = await until(d => d.state === 'wave' && d.emote === '!', 500);
    check('P1', 'a second launch makes the cat wave "!"', !!p);
    await until(d => d.state === 'sit', 2500);
    await page.evaluate(() => __farewell());
    const f = await until(d => d.state === 'wave' && d.emote === '♥', 400);
    const x0 = (await D()).x; await drive(100, HIGH_Y); await sleep(400); const x1 = (await D()).x;
    check('J1', 'Quit → goodbye wave + ♥, and it stops following', !!f && Math.abs(x1 - x0) < 0.5);
  }

  /* ---------------- S: asleep, paused, coats ---------------- */
  if (want('S')) {
    const fresh = await browser.newPage({ viewport: { width: VW, height: VH } });
    await fresh.goto(require('url').pathToFileURL(HARNESS).href);
    const startled = await fresh.evaluate(() => new Promise(res => { let seen = false; const t0 = performance.now();
      (function f() { if (__ccDebug.emote === '!?') seen = true; if (performance.now() - t0 < 700) requestAnimationFrame(f); else res(seen); })(); }));
    await fresh.close();
    check('S1', 'starting up is not mistaken for a fast flick (no "!?")', !startled);

    await page.evaluate(() => { __ccDebug.setSleepAfter(3000); __setPrefs({ sounds: true }); });
    await settle(640); await until(d => d.emote === null, 3000);
    const c = await D();
    await drive(Math.round(c.x) + 6, LOW_Y); await drive(Math.round(c.x) + 5, LOW_Y);
    const purred = await until(d => d.purring, 2500);
    const asleep = await until(d => d.state === 'sleep', 7000); await sleep(600);
    const loud = await page.evaluate(() => __rms()); await until(d => d.emote === null, 2000);
    const f0 = (await D()).frames; await sleep(1000); const f1 = (await D()).frames;
    check('S2', 'pointer left on the cat: it falls asleep, stops purring and throttles', purred && asleep && loud < 1e-4 && f1 - f0 <= 40, `level ${loud.toExponential(1)}, ${f1 - f0} fps`);
    await page.evaluate(() => { __ccDebug.setSleepAfter(8000); __setPrefs({ sounds: false }); });

    await settle(640); await page.evaluate(() => __setPrefs({ paused: true })); await sleep(200);
    const capPixel = () => page.evaluate(() => { const cv = document.getElementById('cv'), d = window.devicePixelRatio || 1, p = __ccDebug.pos;
      return [...cv.getContext('2d').getImageData(Math.round(p.x * d), Math.round((165 - 96 * 0.77) * d), 1, 1).data].join(); });
    const grey = await capPixel();
    await page.evaluate(() => __setPrefs({ coat: 'ginger' })); await sleep(150);
    const ginger = await capPixel();
    await page.evaluate(() => __setPrefs({ coat: 'constructor' })); await sleep(150);
    check('S3', 'coat changes repaint at once, even paused; an unknown coat falls back to grey', grey === '170,176,185,255' && ginger === '239,166,91,255' && await capPixel() === grey, `${grey} → ${ginger}`);
    await page.setViewportSize({ width: VW - 40, height: VH }); await sleep(300);
    const k = await ink();
    check('S4', 'resizing the display while paused does not erase the cat', k.maxX > k.minX, `ink ${k.minX.toFixed(0)}..${k.maxX.toFixed(0)}`);
  }

  check('Z1', 'no uncaught page errors across the whole run', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();

  const pad = (s, n) => (s + ' '.repeat(n)).slice(0, n);
  console.log('cursor-cat · renderer (harness in a headless browser)' + (ONLY ? ' · sections ' + ONLY : ''));
  console.log('-'.repeat(74));
  for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${pad(r.id, 4)} ${r.name}${r.detail ? '  — ' + r.detail : ''}`);
  console.log('-'.repeat(74));
  const failed = results.filter(r => !r.ok).length;
  console.log(`${results.length - failed}/${results.length} renderer checks green`);
  process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
