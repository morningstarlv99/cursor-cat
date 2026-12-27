// Cursor Cat v5 — flat kawaii TASKBAR cat (procedural, no image assets).
// Modelled on the reference: grey cap + ears on a white body, big glossy eyes,
// pink blush, thin outline. Lives on the taskbar line and walks left/right to
// follow the cursor; sleeps with Zzz, waves a paw, pops !, !? and heart emotes.
'use strict';

/* ---------------- constants ---------------- */
const U = 96;                 // cat unit (~ body+head height), before the size setting
let K = 1;                    // size setting: everything drawn, and the hit box, is scaled by this
// The window is a full-width strip that never moves; the cat travels by
// drawing itself at different x on the canvas (no moving-window ghost trails).
let winW = 1920, winH = 200, footFromTop = 165;   // updated from bounds

const COL = {
  body: '#FCFCFE', bodySh: '#EAECF1', bodyLine: '#43434D',
  cap: '#AAB0B9', capSh: '#949BA6', capLine: '#43434D',
  earIn: '#F4B2C6',
  eyeLine: '#34343C', iris: '#5AB0E8', irisDk: '#2E7EC6', eyeWhite: '#FFFFFF',
  blush: '#F7A9C5', nose: '#8A8A94',
  mouth: '#5A5A64', muzzle: '#F3939F', tongue: '#F2A6AE',
  tail: '#AAB0B9', tailLine: '#43434D',
  zzz: '#7FA6D6', emote: '#5A5A66', heart: '#F27D9B',
  bubble: '#FFFFFF', bubbleLine: '#C9CCD4',
  shadow: 'rgba(30,30,45,0.20)'
};

// Coats recolour the cap, ears and tail; everything else is shared.
const COATS = {
  grey:   { cap: '#AAB0B9', capSh: '#949BA6', tail: '#AAB0B9' },
  ginger: { cap: '#EFA65B', capSh: '#D98A3D', tail: '#EFA65B' },
  black:  { cap: '#5A5C68', capSh: '#484A55', tail: '#5A5C68' },
  cream:  { cap: '#E6CFAE', capSh: '#CFB48F', tail: '#E6CFAE' }
};
function applyCoat(name) { Object.assign(COL, Object.prototype.hasOwnProperty.call(COATS, name) ? COATS[name] : COATS.grey); }

/* ---------------- canvas ---------------- */
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const hit = document.getElementById('cat');
function fitCanvas() {
  const dpr = window.devicePixelRatio || 1;
  winW = window.innerWidth || winW; winH = window.innerHeight || winH;
  cv.width = winW * dpr; cv.height = winH * dpr;
  cv.style.width = winW + 'px'; cv.style.height = winH + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingQuality = 'high';
}
fitCanvas();
// Resizing wipes the canvas, and while paused no frame is coming to repaint it.
window.addEventListener('resize', () => { fitCanvas(); kick(); });

/* ---------------- helpers ---------------- */
function ell(x, y, rx, ry) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2); }
function stroke(w, c) { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); }

/* ---------------- state ---------------- */
const S = { SIT: 'sit', WALK: 'walk', RUN: 'run', SLEEP: 'sleep', WAVE: 'wave', MEOW: 'meow' };
let state = S.SIT, stateUntil = 0;
let pos = { x: 960 }, footY = 1032, vel = 0, facing = 1;
let cursor = { x: 960, y: 800 };
let cursorPrev = { x: 0, y: 0, t: performance.now() };
let cursorSeen = false;             // the first position is where the pointer IS, not a move
let cursorSpeed = 0, lastCursorMove = performance.now();
let moveAnchor = { x: 0, y: 0 };    // where the pointer was when it last counted as moving
let prefs = { sounds: true, paused: false, volume: 'normal' };
let hidden = false;                 // out of the way of a full-screen app: nothing to draw
let bounds = { w: 1920, h: 1080, footY: 1032, footFromTop: 165 };
let hovering = false, hoverStart = 0, purring = false;
let lastWave = 0, lastSurprise = 0;
let quitting = false;
let gaitPhase = 0, facingF = 1;     // gait phase (advanced by distance travelled) and eased facing, -1..1
const gaze = { x: 0, y: 0 };        // last pupil offset (read by the test rig)
let lastRectKey = '', lastRect = null;   // hit box last published to main.js

let SLEEP_AFTER = 8000;
const SPEED = { walk: 120, run: 460 };
const ARRIVE = 26, NEAR = 60, FAR = 520;
const STRIDE_WALK = U * 0.08, STRIDE_RUN = U * 0.215;   // px travelled per radian of gait phase
const FACE_GATE = 90;   // a resting cat only turns toward a pointer this far off (> NEAR: in practice never while sitting)
const MEOW_MS = 900;

let blinkNext = performance.now() + 2500, blinkT = -1;
let earNext = performance.now() + 4000, earSpring = 0, earVel = 0;
let emote = null;   // {sym, t0, dur}
let eyeGrad = null; // cached iris gradient (built once)

/* ---------------- sounds ---------------- */
let audio = null;
function ac() {
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === 'suspended') audio.resume().catch(() => {});
  return audio;
}
const VOLUME = { quiet: 0.35, normal: 1, loud: 2 };
let masterGain = null;
const level = () => VOLUME[prefs.volume] || 1;
function speaker(c) {   // every sound leaves through this one volume knob
  if (!masterGain) { masterGain = c.createGain(); masterGain.gain.value = level(); masterGain.connect(c.destination); }
  return masterGain;
}
function applyVolume() { if (masterGain) masterGain.gain.setTargetAtTime(level(), audio.currentTime, 0.03); }
function meowSound() {
  if (!prefs.sounds) return;
  const c = ac(), t = c.currentTime;
  const o1 = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), bp = c.createBiquadFilter();
  o1.type = 'sawtooth'; o2.type = 'sine'; bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 2.2;
  const f = [760, 900, 620, 440];
  o1.frequency.setValueAtTime(f[0], t);
  o1.frequency.linearRampToValueAtTime(f[1], t + 0.10);
  o1.frequency.linearRampToValueAtTime(f[2], t + 0.28);
  o1.frequency.linearRampToValueAtTime(f[3], t + 0.46);
  o2.frequency.setValueAtTime(f[0] * 2, t); o2.frequency.linearRampToValueAtTime(f[3] * 2, t + 0.46);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
  o1.connect(bp); o2.connect(bp); bp.connect(g); g.connect(speaker(c));
  o1.start(t); o2.start(t); o1.stop(t + 0.52); o2.stop(t + 0.52);
}
let purrNodes = null, purrBuf = null;
function purrStart() {
  if (!prefs.sounds || purrNodes) return;
  const c = ac(), t = c.currentTime;
  if (!purrBuf || purrBuf.sampleRate !== c.sampleRate) {   // 2 s of brown noise, built once — not on every hover
    const n = 2 * c.sampleRate, d = (purrBuf = c.createBuffer(1, n, c.sampleRate)).getChannelData(0);
    let last = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
  }
  const src = c.createBufferSource(); src.buffer = purrBuf; src.loop = true;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140;
  const g = c.createGain(); g.gain.value = 0.09;                 // the rumble: 0.09, wobbled by the LFO
  const out = c.createGain(); out.gain.value = 0;                // the fade, on its own gain so the LFO can't leak past it
  const lfo = c.createOscillator(); lfo.frequency.value = 24; const lg = c.createGain(); lg.gain.value = 0.06;
  lfo.connect(lg); lg.connect(g.gain);
  out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(1, t + 0.4);
  src.connect(lp); lp.connect(g); g.connect(out); out.connect(speaker(c)); src.start(); lfo.start();
  purrNodes = { src, lfo, out };
}
function purrStop() {
  if (!purrNodes) return;
  const { src, lfo, out } = purrNodes, t = ac().currentTime, from = out.gain.value;
  purrNodes = null;
  out.gain.cancelScheduledValues(t);
  out.gain.setValueAtTime(from, t);   // a ramp needs a starting point, or it jumps
  out.gain.linearRampToValueAtTime(0, t + 0.3);
  src.stop(t + 0.35); lfo.stop(t + 0.35);
}

/* ---------------- bridge ---------------- */
// If the preload failed, keep drawing a (still) cat rather than letting one
// TypeError abort the script into an invisible window — main.js tells the user.
const bridge = (() => {
  const noop = () => {};
  const inert = { onCursor: noop, onPrefs: noop, onBounds: noop, onHover: noop, onHidden: noop, onPing: noop, onFarewell: noop,
                  getPrefs: () => Promise.resolve({ sounds: false, paused: false }), setRect: noop, openMenu: noop };
  if (!window.catBridge) console.error('[cursor-cat] preload bridge missing: drawing an inert cat');
  return Object.assign(inert, window.catBridge || {});
})();

bridge.getPrefs().then(p => { if (p) { prefs = p; applyCoat(p.coat); kick(); } }).catch(() => {});
bridge.onPrefs(p => {
  const wasPaused = prefs.paused; prefs = p;
  applyCoat(p.coat); applyVolume();
  if (!prefs.sounds) purrStop();
  else if (purring && !prefs.paused) purrStart();   // unmuted mid-purr
  if (!wasPaused && prefs.paused) { purrStop(); purring = false; }
  if (wasPaused && !prefs.paused) lastCursorMove = performance.now();   // resume awake, not instantly asleep
  kick();   // repaint even while paused: the coat may have changed
});
bridge.onBounds(b => { bounds = b; footY = b.footY; footFromTop = b.footFromTop || footFromTop; K = b.scale || 1; pos.x = Math.min(pos.x, b.w - U * K * 0.5); lastRectKey = ''; fitCanvas(); kick(); });
bridge.onCursor((x, y) => {
  const now = performance.now();
  if (!cursorSeen) { cursorSeen = true; cursorPrev.x = moveAnchor.x = x; cursorPrev.y = moveAnchor.y = y; cursor.x = x; cursor.y = y; kick(); }
  const dx = x - cursorPrev.x, dy = y - cursorPrev.y, dt = Math.max(1, now - cursorPrev.t);
  cursorSpeed = cursorSpeed * 0.8 + (Math.hypot(dx, dy) / (dt / 1000)) * 0.2;
  // Measured from where it last counted, not per tick: a slow move is still a move, a 3 px jitter is not.
  if (Math.hypot(x - moveAnchor.x, y - moveAnchor.y) > 3) { lastCursorMove = now; moveAnchor.x = x; moveAnchor.y = y; }
  cursorPrev.x = x; cursorPrev.y = y; cursorPrev.t = now; cursor.x = x; cursor.y = y;
  if (dx !== 0 || dy !== 0) kick();   // wake the render loop out of idle
});
// Hover comes from main.js's hit-test (hittest.js), which sees the pointer every
// tick — including while the cat walks under, or away from, a still pointer.
bridge.onHover(h => {
  if (h === hovering) return;
  hovering = h;
  if (h) hoverStart = performance.now();
  else { purrStop(); purring = false; }
  kick();
});
bridge.onHidden(h => {
  if (h === hidden) return;
  hidden = h;
  if (!h) { lastCursorMove = performance.now(); kick(); }   // back awake, like a resume
});
hit.addEventListener('dblclick', () => {
  if (prefs.paused || quitting) return;
  enter(S.MEOW, MEOW_MS); meowSound(); setEmote('♥', 1100); kick();
});
// right-click on the cat → the same menu as the tray icon (pause / mute / quit)
hit.addEventListener('contextmenu', (e) => { e.preventDefault(); bridge.openMenu(); });
window.addEventListener('contextmenu', (e) => e.preventDefault());
// a second launch → wave, so you can see where the (only) cat is
bridge.onPing(() => {
  if (prefs.paused || quitting) return;
  enter(S.WAVE, 1300); setEmote('!', 900); lastWave = performance.now(); kick();
});
// Quit chosen from the menu → wave goodbye; main.js exits on its own timer
bridge.onFarewell(() => {
  if (quitting) return;
  quitting = true; purrStop(); purring = false;
  enter(S.WAVE, 1000); setEmote('♥', 1000); meowSound(); kick();
});

/* ---------------- state machine ---------------- */
function enter(s, durMs) { state = s; stateUntil = durMs ? performance.now() + durMs : 0; }
function setEmote(sym, dur) { emote = { sym, t0: performance.now(), dur: dur || 900 }; }

function tick(now, dt) {
  if (now - cursorPrev.t > 120) cursorSpeed *= Math.pow(0.02, dt);
  const targetX = Math.max(U * K * 0.5, Math.min(bounds.w - U * K * 0.5, cursor.x));
  const dx = targetX - pos.x, adx = Math.abs(dx);
  const idleFor = now - lastCursorMove;

  if (hovering && now - hoverStart > 900 && !purring && state !== S.SLEEP) { purring = true; purrStart(); if (!emote) setEmote('♥', 1200); }
  if (!hovering && purring) { purring = false; purrStop(); }

  if (state === S.SLEEP) {
    if (idleFor < 900) { enter(S.SIT); setEmote('!', 700); }
  } else if (idleFor > SLEEP_AFTER && state === S.SIT && adx < NEAR) {
    enter(S.SLEEP);
    purring = false; purrStop();        // a pointer left on the cat must not purr all day
  }

  if (stateUntil && now > stateUntil) enter(S.SIT);

  const calm = state === S.SIT || state === S.WALK || state === S.RUN;
  if (calm) {
    const cursorLow = cursor.y > footY - U * K * 1.5;     // pointer hovering near the cat
    if (adx < 44 && cursorLow && cursorSpeed < 320 && now - lastWave > 3200) {
      enter(S.WAVE, 1300); setEmote('!', 900); lastWave = now;
    } else if (adx > FAR) { if (state !== S.RUN) state = S.RUN; }
    else if (adx > NEAR) { if (state === S.SIT) state = S.WALK; else if (state === S.RUN && adx < FAR * 0.6) state = S.WALK; }
    else if (state !== S.SIT && adx <= ARRIVE) enter(S.SIT);

    if (cursorSpeed > 1500 && now - lastSurprise > 2600) { setEmote('!?', 850); lastSurprise = now; }
  }

  // horizontal movement
  let speed = 0;
  if (state === S.WALK) speed = SPEED.walk * (adx > 240 ? 1.5 : 1);
  if (state === S.RUN) speed = SPEED.run;
  if (speed) {
    const dv = Math.sign(dx) * speed * Math.min(1, adx / 90);
    vel += (dv - vel) * Math.min(1, dt * 6);
  } else {
    vel *= Math.exp(-12 * dt);          // glide to a stop (refresh-rate independent) instead of halting dead
    if (Math.abs(vel) < 0.5) vel = 0;
  }
  pos.x += vel * dt;

  // Gait phase advances with distance travelled, not wall-clock time: the paws
  // plant instead of sliding, cadence follows speed, and nothing pops on WALK<->RUN.
  const sp = Math.abs(vel);
  gaitPhase = (gaitPhase + sp * dt / K / (STRIDE_WALK + (STRIDE_RUN - STRIDE_WALK) * Math.min(1, sp / SPEED.run))) % (Math.PI * 2);

  // Face the way it travels. A resting cat keeps the side it arrived on instead
  // of flipping each time the pointer wobbles across it; turns ease through zero.
  if (Math.abs(vel) > 10) facing = vel < 0 ? -1 : 1;
  else if (adx > FACE_GATE) facing = dx < 0 ? -1 : 1;
  facingF += (facing - facingF) * Math.min(1, dt * 10);

  pos.x = Math.max(U * K * 0.5, Math.min(bounds.w - U * K * 0.5, pos.x));
  return { adx, speedNow: sp };
}

/* ================= THE FLAT KAWAII CAT ================= */
function drawCat(now, dt, lx, tele) {
  ctx.clearRect(0, 0, winW, winH);
  ctx.save();
  ctx.translate(lx, footFromTop); ctx.scale(K, K); ctx.translate(-lx, -footFromTop);   // size setting, growing from the feet
  drawParts(now, dt, lx, tele);
  ctx.restore();
}
function drawParts(now, dt, lx, tele) {
  const t = now / 1000;
  const ly = footFromTop;                    // feet sit on the taskbar line
  const speedNow = tele.speedNow;

  // envelopes
  if (now > blinkNext) { blinkT = now; blinkNext = now + 2600 + Math.random() * 3800; }
  let eyeOpen = 1;
  if (blinkT > 0) { const b = now - blinkT; if (b < 80) eyeOpen = 1 - b / 80; else if (b < 200) eyeOpen = (b - 80) / 120; else blinkT = -1; }
  if (now > earNext) { earVel += 2.4; earNext = now + 3600 + Math.random() * 5000; }
  const ed = Math.min(0.05, dt);            // real timestep → refresh-rate independent
  earSpring += earVel * ed; earVel += (-earSpring * 18 - earVel * 4) * ed;
  const breathe = Math.sin(t * (state === S.SLEEP ? 1.6 : 2.4)) * (state === S.SLEEP ? 0.045 : 0.015);

  // pupil tracking — cursor.y and footY are both display-local (the eyes sit
  // ~U*0.55 above the feet). Measuring from the window-local `ly` instead pinned
  // the gaze at full-down for nearly every pointer position.
  const pdx = Math.max(-1, Math.min(1, (cursor.x - lx) / 260)) * U * 0.05;
  const pdy = Math.max(-1, Math.min(0.6, (cursor.y - (footY - U * K * 0.55)) / 320)) * U * 0.05;
  gaze.x = pdx; gaze.y = pdy;

  // gait — phase from distance travelled (tick), amplitude from speed, so the
  // cat eases in and out of its walk instead of snapping between poses
  const gaitAmp = Math.min(1, speedNow / 60);
  const runK = Math.min(1, speedNow / SPEED.run);
  const reach = U * (0.07 + 0.04 * runK) * gaitAmp;     // paw swing along the line of travel
  const lift = U * (0.04 + 0.02 * runK) * gaitAmp;      // paw lift while it swings forward
  const bob = (1 - Math.cos(gaitPhase * 2)) * 0.5 * U * (0.02 + 0.03 * runK) * gaitAmp;
  const lean = Math.sign(vel) * (0.08 + 0.08 * runK) * gaitAmp;

  // ground shadow
  ctx.save();
  ctx.globalAlpha = state === S.SLEEP ? 0.9 : 1;
  ctx.fillStyle = COL.shadow;
  ell(lx, ly + U * 0.02, U * (0.34 + 0.05 * runK), U * 0.06); ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(lx, ly - bob);
  ctx.rotate(lean * 0.35);
  if (purring) ctx.translate(0, Math.sin(t * 40) * 0.4);

  if (state === S.SLEEP || prefs.paused) { drawSleep(t, breathe); ctx.restore(); drawEmote(now, lx, ly); paint(lx, ly); return; }

  const wave = state === S.WAVE;
  const waveAng = wave ? -2.15 + Math.sin((now % 380) / 380 * Math.PI * 2) * 0.4 : 0;
  const meowOpen = state === S.MEOW ? Math.sin(Math.min(1, (MEOW_MS - (stateUntil - now)) / MEOW_MS) * Math.PI) : 0;

  /* ---- tail (curl behind body, to the back side) ---- */
  ctx.save();
  ctx.scale(facingF, 1);                       // eased: the tail sweeps across on a turn
  ctx.strokeStyle = COL.tail; ctx.lineWidth = U * 0.13; ctx.lineCap = 'round';
  const tw = Math.sin(t * 3) * 0.12;
  ctx.beginPath();
  ctx.moveTo(-U * 0.28, -U * 0.14);
  ctx.quadraticCurveTo(-U * 0.5, -U * 0.10 + tw * U, -U * 0.44, -U * 0.34 + tw * U);
  ctx.stroke();
  ctx.strokeStyle = COL.tailLine; ctx.lineWidth = U * 0.13 + 3;
  ctx.globalCompositeOperation = 'destination-over';
  ctx.beginPath();
  ctx.moveTo(-U * 0.28, -U * 0.14);
  ctx.quadraticCurveTo(-U * 0.5, -U * 0.10 + tw * U, -U * 0.44, -U * 0.34 + tw * U);
  ctx.stroke();
  ctx.restore();

  /* ---- body (egg, wider at base) with outline ---- */
  ctx.save();
  ctx.scale(1 + breathe * 0.3, 1 + breathe);
  ctx.beginPath();
  // rounded egg: bottom wide, top a touch narrower
  ctx.moveTo(-U * 0.30, -U * 0.02);
  ctx.bezierCurveTo(-U * 0.36, -U * 0.30, -U * 0.24, -U * 0.52, 0, -U * 0.52);
  ctx.bezierCurveTo(U * 0.24, -U * 0.52, U * 0.36, -U * 0.30, U * 0.30, -U * 0.02);
  ctx.bezierCurveTo(U * 0.22, U * 0.05, -U * 0.22, U * 0.05, -U * 0.30, -U * 0.02);
  ctx.closePath();
  ctx.fillStyle = COL.body; ctx.fill();
  stroke(3, COL.bodyLine);
  // belly shade
  ctx.fillStyle = COL.bodySh;
  ell(0, -U * 0.08, U * 0.16, U * 0.10); ctx.fill();
  ctx.restore();

  /* ---- front paws: alternate lift-and-reach, each planted half the stride ---- */
  for (const side of [-1, 1]) {
    if (wave && side === facing) continue;      // that paw is the one up in the air, waving
    const ph = gaitPhase + (side > 0 ? Math.PI : 0);
    const px = side * U * 0.14 - facingF * reach * Math.cos(ph);
    const py = -U * 0.02 - Math.max(0, Math.sin(ph)) * lift;
    ctx.fillStyle = COL.body;
    ell(px, py, U * 0.11, U * 0.08); ctx.fill(); stroke(3, COL.bodyLine);
    ctx.strokeStyle = 'rgba(67,67,77,0.4)'; ctx.lineWidth = 1;   // toe-bean hint
    ctx.beginPath(); ctx.moveTo(px, py - U * 0.04); ctx.lineTo(px, py); ctx.stroke();
  }

  /* ---- head ---- */
  const headCy = -U * 0.72;
  const headR = U * 0.42;
  ctx.save();
  ctx.translate(0, headCy);

  // ears — clear rounded-triangle cat ears with a pink inner, leaning out,
  // with a spring twitch. Drawn behind the head so the base tucks in.
  const er = earSpring * 0.13;
  function ear(sx) {
    ctx.save();
    ctx.translate(sx * headR * 0.58, -headR * 0.64);
    ctx.rotate(sx * (0.36 + er));
    const bw = headR * 0.34, hg = headR * 0.62;
    // outer grey ear
    ctx.fillStyle = COL.cap;
    ctx.beginPath();
    ctx.moveTo(-bw, bw * 0.28);
    ctx.quadraticCurveTo(-bw * 0.85, -hg * 0.72, 0, -hg);
    ctx.quadraticCurveTo(bw * 0.85, -hg * 0.72, bw, bw * 0.28);
    ctx.quadraticCurveTo(0, bw * 0.72, -bw, bw * 0.28);
    ctx.closePath(); ctx.fill(); stroke(3, COL.capLine);
    // darker inner rim for depth
    ctx.fillStyle = COL.capSh;
    ctx.beginPath();
    ctx.moveTo(-bw * 0.66, bw * 0.12);
    ctx.quadraticCurveTo(-bw * 0.6, -hg * 0.6, 0, -hg * 0.82);
    ctx.quadraticCurveTo(bw * 0.6, -hg * 0.6, bw * 0.66, bw * 0.12);
    ctx.quadraticCurveTo(0, bw * 0.5, -bw * 0.66, bw * 0.12);
    ctx.closePath(); ctx.fill();
    // pink inner ear
    ctx.fillStyle = COL.earIn;
    ctx.beginPath();
    ctx.moveTo(-bw * 0.46, bw * 0.02);
    ctx.quadraticCurveTo(-bw * 0.42, -hg * 0.5, 0, -hg * 0.68);
    ctx.quadraticCurveTo(bw * 0.42, -hg * 0.5, bw * 0.46, bw * 0.02);
    ctx.quadraticCurveTo(0, bw * 0.34, -bw * 0.46, bw * 0.02);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ear(-1); ear(1);

  // head circle (white)
  ell(0, 0, headR, headR * 0.94); ctx.fillStyle = COL.body; ctx.fill(); stroke(3, COL.bodyLine);

  // grey cap on top with scalloped lower edge
  ctx.save();
  ell(0, 0, headR, headR * 0.94); ctx.clip();
  ctx.fillStyle = COL.cap;
  ctx.beginPath();
  ctx.moveTo(-headR * 1.05, -headR * 1.1);
  ctx.lineTo(headR * 1.05, -headR * 1.1);
  ctx.lineTo(headR * 1.05, -headR * 0.22);
  // scalloped bottom edge of the cap (sits on the forehead, above the eyes)
  const sc = 7;
  for (let i = sc; i >= 0; i--) {
    const x = -headR * 1.05 + (headR * 2.1) * (i / sc);
    const yy = -headR * 0.22 + ((i % 2 === 0) ? headR * 0.12 : -headR * 0.02);
    ctx.quadraticCurveTo(x + headR * 0.08, yy + headR * 0.05, x, yy);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();

  // eyes
  const eyeY = headR * 0.12, ex = headR * 0.42;
  drawEye(-ex, eyeY, headR * 0.24, headR * 0.30, eyeOpen, pdx, pdy);
  drawEye(ex, eyeY, headR * 0.24, headR * 0.30, eyeOpen, pdx, pdy);

  // blush
  if (eyeOpen > 0.35) {
    ctx.fillStyle = COL.blush;
    ell(-headR * 0.58, headR * 0.40, headR * 0.17, headR * 0.11); ctx.fill();
    ell(headR * 0.58, headR * 0.40, headR * 0.17, headR * 0.11); ctx.fill();
  }

  // nose + mouth
  ctx.fillStyle = COL.muzzle;
  ctx.beginPath();
  ctx.moveTo(-headR * 0.06, headR * 0.34); ctx.lineTo(headR * 0.06, headR * 0.34);
  ctx.quadraticCurveTo(0, headR * 0.42, -headR * 0.06, headR * 0.34); ctx.fill();
  if (meowOpen > 0.12) {
    ctx.fillStyle = COL.mouth; ell(0, headR * 0.52, headR * 0.11, headR * 0.14 * meowOpen); ctx.fill();
    ctx.fillStyle = COL.tongue; ell(0, headR * 0.52 + headR * 0.06 * meowOpen, headR * 0.06, headR * 0.07 * meowOpen); ctx.fill();
  } else {
    ctx.strokeStyle = COL.mouth; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, headR * 0.42);
    ctx.quadraticCurveTo(-headR * 0.10, headR * 0.52, -headR * 0.17, headR * 0.46);
    ctx.moveTo(0, headR * 0.42);
    ctx.quadraticCurveTo(headR * 0.10, headR * 0.52, headR * 0.17, headR * 0.46);
    ctx.stroke();
  }
  // whiskers
  ctx.strokeStyle = 'rgba(90,90,100,0.4)'; ctx.lineWidth = 1.4;
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    ctx.moveTo(s * headR * 0.55, headR * 0.34 + i * headR * 0.10);
    ctx.quadraticCurveTo(s * headR * 0.95, headR * 0.30 + i * headR * 0.12, s * headR * 1.15, headR * 0.26 + i * headR * 0.15);
    ctx.stroke();
  }
  ctx.restore(); // head

  /* ---- collar + bell (small, under chin) ---- */
  ctx.save();
  ctx.translate(0, headCy + headR * 0.86);
  ctx.fillStyle = '#7E5FC6'; ell(0, 0, U * 0.13, U * 0.035); ctx.fill();
  ctx.fillStyle = '#5D43A0'; ell(0, U * 0.012, U * 0.13, U * 0.018); ctx.fill();
  const jig = Math.sin(t * 9) * (speedNow > 20 || state === S.MEOW || wave ? U * 0.01 : 0);
  ctx.fillStyle = '#F0C65E'; ell(jig, U * 0.05, U * 0.042, U * 0.042); ctx.fill(); stroke(1.5, '#B5872C');
  ctx.strokeStyle = '#B5872C'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(jig - U * 0.018, U * 0.06); ctx.lineTo(jig + U * 0.018, U * 0.06); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.8)'; ell(jig - U * 0.006, U * 0.04, U * 0.01, U * 0.01); ctx.fill();
  ctx.restore();

  /* ---- waving paw raised beside the head (over everything) ---- */
  if (wave) {
    const sh = facing * U * 0.26;                    // shoulder x
    const wob = Math.sin((now % 380) / 380 * Math.PI * 2) * 0.35;
    ctx.save();
    ctx.translate(sh, -U * 0.46);                    // pivot at the shoulder
    ctx.rotate(facing * (0.2 + wob));                // arm swings up-and-out, waving
    // arm (outline drawn under)
    ctx.strokeStyle = COL.bodyLine; ctx.lineWidth = U * 0.13 + 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -U * 0.30); ctx.stroke();
    ctx.strokeStyle = COL.body; ctx.lineWidth = U * 0.13;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -U * 0.30); ctx.stroke();
    // paw
    ctx.fillStyle = COL.body; ell(0, -U * 0.32, U * 0.10, U * 0.09); ctx.fill(); stroke(3, COL.bodyLine);
    ctx.strokeStyle = 'rgba(67,67,77,0.4)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -U * 0.36); ctx.lineTo(0, -U * 0.32); ctx.stroke();
    ctx.restore();
  }

  ctx.restore(); // cat space
  drawEmote(now, lx, ly);
  paint(lx, ly);
}

/* glossy-but-simple kawaii eye */
function drawEye(ex, ey, w, h, open, pdx, pdy) {
  if (open < 0.12) {
    ctx.strokeStyle = COL.eyeLine; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ex - w * 0.9, ey); ctx.quadraticCurveTo(ex, ey + h * 0.5, ex + w * 0.9, ey); ctx.stroke();
    return;
  }
  const oh = h * open;
  // dark eye base (big glossy)
  ctx.fillStyle = COL.eyeLine;
  ell(ex, ey, w, oh); ctx.fill();
  ctx.save();
  ell(ex, ey, w, oh); ctx.clip();
  // blue iris pool low — gradient built once in local eye space and reused
  if (!eyeGrad) { eyeGrad = ctx.createLinearGradient(0, -h, 0, h); eyeGrad.addColorStop(0, COL.irisDk); eyeGrad.addColorStop(1, COL.iris); }
  ctx.save(); ctx.translate(ex, ey); ctx.fillStyle = eyeGrad;
  ell(pdx * 0.5, oh * 0.28 + pdy * 0.5, w * 0.78, oh * 0.8); ctx.fill();
  ctx.restore();
  // big highlight top
  ctx.fillStyle = COL.eyeWhite;
  ell(ex - w * 0.32 + pdx * 0.3, ey - oh * 0.34, w * 0.30, oh * 0.34); ctx.fill();
  // small highlight
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ell(ex + w * 0.30 + pdx * 0.3, ey + oh * 0.32, w * 0.16, oh * 0.18); ctx.fill();
  ctx.restore();
}

/* ---- sleeping: curled-ish sit, closed eyes, breathing ---- */
function drawSleep(t, breathe) {
  ctx.save();
  ctx.scale(1 + breathe * 0.4, 1 + breathe);
  // body
  ctx.beginPath();
  ctx.moveTo(-U * 0.32, -U * 0.02);
  ctx.bezierCurveTo(-U * 0.38, -U * 0.26, -U * 0.24, -U * 0.44, 0, -U * 0.44);
  ctx.bezierCurveTo(U * 0.24, -U * 0.44, U * 0.38, -U * 0.26, U * 0.32, -U * 0.02);
  ctx.bezierCurveTo(U * 0.22, U * 0.05, -U * 0.22, U * 0.05, -U * 0.32, -U * 0.02);
  ctx.closePath(); ctx.fillStyle = COL.body; ctx.fill(); stroke(3, COL.bodyLine);
  // paws tucked
  ctx.fillStyle = COL.body; ell(-U * 0.12, -U * 0.02, U * 0.10, U * 0.06); ctx.fill(); stroke(3, COL.bodyLine);
  ell(U * 0.12, -U * 0.02, U * 0.10, U * 0.06); ctx.fill(); stroke(3, COL.bodyLine);
  // head lowered
  const hcy = -U * 0.52, hr = U * 0.36;
  ctx.save(); ctx.translate(0, hcy);
  // ears — rounded triangles with pink inner (match the awake style, relaxed)
  for (const sx of [-1, 1]) {
    ctx.save();
    ctx.translate(sx * hr * 0.56, -hr * 0.6);
    ctx.rotate(sx * 0.42);
    const bw = hr * 0.34, hg = hr * 0.58;
    ctx.fillStyle = COL.cap;
    ctx.beginPath();
    ctx.moveTo(-bw, bw * 0.28);
    ctx.quadraticCurveTo(-bw * 0.85, -hg * 0.72, 0, -hg);
    ctx.quadraticCurveTo(bw * 0.85, -hg * 0.72, bw, bw * 0.28);
    ctx.quadraticCurveTo(0, bw * 0.72, -bw, bw * 0.28);
    ctx.closePath(); ctx.fill(); stroke(2.5, COL.capLine);
    ctx.fillStyle = COL.earIn;
    ctx.beginPath();
    ctx.moveTo(-bw * 0.46, bw * 0.02);
    ctx.quadraticCurveTo(-bw * 0.42, -hg * 0.5, 0, -hg * 0.66);
    ctx.quadraticCurveTo(bw * 0.42, -hg * 0.5, bw * 0.46, bw * 0.02);
    ctx.quadraticCurveTo(0, bw * 0.34, -bw * 0.46, bw * 0.02);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ell(0, 0, hr, hr * 0.92); ctx.fillStyle = COL.body; ctx.fill(); stroke(3, COL.bodyLine);
  // cap
  ctx.save(); ell(0, 0, hr, hr * 0.92); ctx.clip();
  ctx.fillStyle = COL.cap; ctx.fillRect(-hr, -hr, hr * 2, hr * 0.95); ctx.restore();
  // closed happy eyes
  ctx.strokeStyle = COL.eyeLine; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(-hr * 0.38, hr * 0.12, hr * 0.16, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  ctx.beginPath(); ctx.arc(hr * 0.38, hr * 0.12, hr * 0.16, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  // blush
  ctx.fillStyle = COL.blush; ell(-hr * 0.56, hr * 0.34, hr * 0.16, hr * 0.10); ctx.fill(); ell(hr * 0.56, hr * 0.34, hr * 0.16, hr * 0.10); ctx.fill();
  // nose
  ctx.fillStyle = COL.muzzle; ell(0, hr * 0.34, hr * 0.05, hr * 0.035); ctx.fill();
  ctx.restore();
  ctx.restore();
  // floating Zzz
  ctx.fillStyle = COL.zzz; ctx.textAlign = 'center';
  for (let i = 0; i < 3; i++) {
    const p = ((t * 0.6 + i * 0.5) % 1.6);
    ctx.globalAlpha = Math.max(0, 1 - p / 1.6);
    ctx.font = `${U * (0.10 + i * 0.03)}px "Segoe UI", sans-serif`;
    ctx.fillText('z', U * (0.30 + i * 0.05), -U * (0.62 + p * 0.35));
  }
  ctx.globalAlpha = 1; ctx.textAlign = 'start';
}

/* ---- emote bubble above the cat ---- */
function drawEmote(now, lx, ly) {
  if (!emote) return;
  const age = now - emote.t0;
  if (age > emote.dur) { emote = null; return; }
  const inP = Math.min(1, age / 110), outP = Math.min(1, Math.max(0, (age - (emote.dur - 200)) / 200));
  const scale = (0.5 + 0.5 * (inP * (2 - inP))) * (1 - outP * 0.3);
  ctx.save();
  ctx.globalAlpha = 1 - outP;
  const bx = lx + U * 0.34, by = ly - U * 1.28;
  ctx.translate(bx, by); ctx.scale(scale, scale);
  // bubble
  ctx.fillStyle = COL.bubble; ctx.strokeStyle = COL.bubbleLine; ctx.lineWidth = 2;
  ell(0, 0, U * 0.24, U * 0.20); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-U * 0.06, U * 0.14); ctx.lineTo(-U * 0.16, U * 0.26); ctx.lineTo(U * 0.02, U * 0.16); ctx.closePath();
  ctx.fillStyle = COL.bubble; ctx.fill();
  if (emote.sym === '♥') {
    ctx.fillStyle = COL.heart;
    ctx.beginPath();
    const s = U * 0.11;
    ctx.moveTo(0, s * 0.35);
    ctx.bezierCurveTo(s * 0.5, -s * 0.5, s * 1.2, s * 0.35, 0, s * 1.05);
    ctx.bezierCurveTo(-s * 1.2, s * 0.35, -s * 0.5, -s * 0.5, 0, s * 0.35);
    ctx.fill();
  } else {
    ctx.fillStyle = COL.emote; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `bold ${U * 0.26}px "Segoe UI", sans-serif`;
    ctx.fillText(emote.sym, 0, U * 0.02);
    ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();
}

/* Hit box: the drawn cat from ear tips down to the foot line — never below it,
   so it can't reach into the taskbar. Published to main.js, which hit-tests the
   pointer against exactly this box (hittest.js). */
function paint(lx, ly) {
  const w = Math.round(U * K), h = Math.round(U * K * 1.30), x = Math.round(lx - w / 2), y = Math.round(ly - h);
  hit.style.transform = `translate(${x}px, ${y}px)`;
  const key = [x, y, w, h].join();
  if (key === lastRectKey) return;
  lastRectKey = key; lastRect = { x, y, w, h };
  hit.style.width = `${w}px`; hit.style.height = `${h}px`;
  bridge.setRect(lastRect);
}

/* ---------------- loop ----------------
   Full native refresh while the cat is doing something; when it's quiet
   (sitting/sleeping, cursor idle, no emote, not mid-blink) it throttles to
   ~20 fps so an all-day pet sips CPU/GPU. A cursor move (or state change)
   kicks it straight back to full smoothness. Fully parks only when paused. */
let lastT = performance.now(), running = false, idleTimer = null;
function isQuiet(now) {
  return !quitting && (!hovering || state === S.SLEEP) && emote === null && blinkT < 0 &&
         (state === S.SIT || state === S.SLEEP) &&
         (now - lastCursorMove) > 350 && Math.abs(vel) < 2;
}
let frameCount = 0;
function frame() {
  if (!running) return;
  if (hidden) { running = false; idleTimer = null; return; }
  idleTimer = null; frameCount++;
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  let tele = { adx: 0, speedNow: 0 };
  if (!prefs.paused && !quitting) tele = tick(now, dt);   // freeze behavior while waving goodbye
  const lx = pos.x;                                        // window spans full width → cat's screen x == canvas x
  drawCat(now, dt, lx, tele);
  if (prefs.paused) { running = false; return; }
  if (isQuiet(performance.now())) idleTimer = setTimeout(frame, 50);   // ~20 fps idle
  else requestAnimationFrame(frame);
}
function kick() {
  if (!running) { running = true; lastT = performance.now(); requestAnimationFrame(frame); return; }
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; lastT = performance.now(); requestAnimationFrame(frame); }
}

/* ---------------- debug hooks ---------------- */
window.__ccDebug = {
  get state() { return state; },
  get pos() { return { x: pos.x, y: footY }; },
  get facing() { return facing; },
  get facingF() { return facingF; },
  get vel() { return vel; },
  get gaitPhase() { return gaitPhase; },
  get gaze() { return { x: gaze.x, y: gaze.y }; },
  get hovering() { return hovering; },
  get purring() { return purring; },
  get rect() { return lastRect && { ...lastRect }; },
  get emote() { return emote ? emote.sym : null; },
  get frames() { return frameCount; },
  get telemetry() {
    const tx = Math.max(U * K * 0.5, Math.min(bounds.w - U * K * 0.5, cursor.x));   // same clamp tick() uses
    return { state, adx: Math.round(Math.abs(tx - pos.x)), speed: Math.round(cursorSpeed), idleFor: Math.round(performance.now() - lastCursorMove) };
  },
  setSleepAfter(ms) { SLEEP_AFTER = ms; },
  forceCursorIdle(msAgo) { lastCursorMove = performance.now() - msAgo; lastWave = performance.now(); },
  forceState(s, durMs) { enter(s, durMs || 3000); kick(); }
};

kick();
