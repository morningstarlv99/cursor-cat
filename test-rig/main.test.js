#!/usr/bin/env node
/*
 * Cursor Cat — main-process tests. Pure Node, no installs: src/main.js is loaded
 * against a fake `electron` module that records what it does, and every timer
 * main.js starts is captured so poll ticks and the farewell exit are driven
 * deterministically.
 *
 *   node test-rig/main.test.js
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');
const { EventEmitter } = require('events');

const MAIN = path.join(__dirname, '..', 'src', 'main.js');
const results = [];
const check = (id, name, ok, detail) => results.push({ id, name, ok: !!ok, detail: detail || '' });

/* ---------- captured timers (main.js uses setInterval for the poll, setTimeout for the exit) ---------- */
const realSetInterval = global.setInterval, realClearInterval = global.clearInterval, realSetTimeout = global.setTimeout;
const timers = new Map(); let timerId = 0;
function installTimers() {
  timers.clear();
  global.setInterval = (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms, kind: 'interval' }); return id; };
  global.clearInterval = (id) => { timers.delete(id); };
  global.setTimeout = (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms, kind: 'timeout' }); return id; };
}
function restoreTimers() { global.setInterval = realSetInterval; global.clearInterval = realClearInterval; global.setTimeout = realSetTimeout; }
const intervals = () => [...timers.values()].filter(t => t.kind === 'interval');
const pollTick = (n = 1) => { for (let i = 0; i < n; i++) intervals().forEach(t => t.fn()); };
function fireTimeouts() { for (const [id, t] of [...timers]) if (t.kind === 'timeout') { timers.delete(id); t.fn(); } }
const flush = () => new Promise(r => setImmediate(r));

/* ---------- fake electron ---------- */
function fakeElectron(opt = {}) {
  const log = { ignore: [], sends: [], quits: 0, trayPopups: 0, menuPopups: 0, dialogs: [], reloads: 0, windows: [], switches: {} };
  let cursor = { x: 0, y: 0 };
  const display = { id: 1, label: 'Built-in', size: { width: 1920, height: 1080 }, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1032 } };

  class WebContents extends EventEmitter {
    send(ch, ...a) { log.sends.push([ch, ...a]); }
    isDestroyed() { return false; }
    reload() { log.reloads++; }
    setWindowOpenHandler(fn) { log.windowOpen = fn; }
  }
  class BrowserWindow extends EventEmitter {
    constructor(o) { super(); this.opts = o; this.bounds = { x: o.x, y: o.y, width: o.width, height: o.height }; this.webContents = new WebContents(); log.windows.push(this); }
    getBounds() { return { ...this.bounds }; }
    setBounds(b) { this.bounds = { ...b }; }
    hide() { this.visible = false; } showInactive() { this.visible = true; }
    setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {}
    setIgnoreMouseEvents(ignore, o) { log.ignore.push({ ignore, forward: !!(o && o.forward) }); }
    loadFile() {}
    isDestroyed() { return false; }
  }
  const app = new EventEmitter();
  Object.assign(app, {
    commandLine: { appendSwitch: (k, v) => { log.switches[k] = v; } },
    requestSingleInstanceLock: () => opt.lock !== false,
    whenReady: () => Promise.resolve(),
    quit: () => { log.quits++; },
    getPath: () => opt.userData,
    getVersion: () => require('../package.json').version,
    isPackaged: !!opt.packaged,
    getAppPath: () => 'C:\\My Apps\\cursor-cat',
    getLoginItemSettings: () => ({ openAtLogin: !!log.login && log.login.openAtLogin }),
    setLoginItemSettings: (o) => { log.login = o; },
    setAppUserModelId() {}
  });
  const screen = new EventEmitter();
  Object.assign(screen, { getPrimaryDisplay: () => display, getAllDisplays: () => [display, ...(opt.more || [])], dipToScreenPoint: (p) => p, getCursorScreenPoint: () => ({ ...cursor }) });
  class Tray extends EventEmitter {
    constructor() { super(); if (opt.trayThrows) throw new Error('no tray here'); log.tray = this; }
    setContextMenu(m) { this.menu = m; } setToolTip() {}
    popUpContextMenu() { log.trayPopups++; }
  }
  const Menu = { buildFromTemplate: (items) => ({ items, popup: () => { log.menuPopups++; } }) };
  const handlers = {}, invokers = {};
  const ipcMain = { on: (ch, fn) => { handlers[ch] = fn; }, handle: (ch, fn) => { invokers[ch] = fn; } };
  const img = { isEmpty: () => false, resize() { return this; } };
  const nativeImage = { createFromPath: () => img, createFromDataURL: () => img };
  const session = { defaultSession: { setSpellCheckerEnabled: (v) => { log.spellcheck = v; }, setPermissionRequestHandler: (fn) => { log.permission = fn; } } };
  const dialog = { showMessageBox: (o) => { log.dialogs.push(o); return Promise.resolve({ response: 0 }); } };
  return {
    electron: { app, BrowserWindow, screen, session, Tray, Menu, ipcMain, nativeImage, dialog },
    log, handlers, invokers, app, screen, display,
    setCursor: (x, y) => { cursor = { x, y }; },
    get win() { return log.windows[0]; },
    menuItem: (label) => {
      const m = (log.tray && log.tray.menu) || null;
      return m && m.items.find(i => i.label && i.label.startsWith(label));
    }
  };
}

async function boot(opt = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-main-'));
  if (opt.prefs) fs.writeFileSync(path.join(userData, 'prefs.json'), JSON.stringify(opt.prefs));
  const f = fakeElectron({ ...opt, userData });
  f.userData = userData;
  installTimers();
  const origLoad = Module._load;
  Module._load = function (req) {
    if (req === 'electron') return f.electron;
    if (req === './fullscreen') return { createProbe: () => opt.probe || null };   // the real one is tested in windows.smoke.js
    return origLoad.apply(this, arguments);
  };
  try { delete require.cache[require.resolve(MAIN)]; require(MAIN); } finally { Module._load = origLoad; }
  await flush(); await flush();
  if (f.win && opt.load !== false) f.win.webContents.emit('did-finish-load');
  return f;
}
const fromCat = (f) => ({ sender: f.win.webContents });
const sendsOf = (f, ch) => f.log.sends.filter(s => s[0] === ch);
const lastIgnore = (f) => f.log.ignore[f.log.ignore.length - 1];
const isSolid = (f) => lastIgnore(f) && lastIgnore(f).ignore === false;
// window sits at y = 1032 - 165 = 867; a rect in window-local coords:
const RECT = { x: 912, y: 40, w: 96, h: 125 };            // cat centred at x 960, feet on the line
const inRect = (f, dx = 0) => f.setCursor(960 + dx, 867 + 100);   // a point inside RECT (screen coords)

(async () => {
  /* M1 — single instance */
  {
    const f = await boot({ lock: false });
    check('M1', 'second instance exits at once and creates no window', f.log.quits === 1 && f.log.windows.length === 0,
      `quits=${f.log.quits} windows=${f.log.windows.length}`);
  }

  /* M2..M5 — window shape and safety */
  const f = await boot();
  {
    const o = f.win.opts, wp = o.webPreferences;
    check('M2', 'window is non-focusable (a click on the cat never takes focus)', o.focusable === false, `focusable=${o.focusable}`);
    check('M3', 'renderer is isolated + sandboxed, no node', wp.contextIsolation === true && wp.nodeIntegration === false && wp.sandbox === true);
    check('M44', 'no spell-check dictionary download', wp.spellcheck === false && f.log.spellcheck === false);
    check('M45', 'the app is cut off from every network', f.log.switches['host-resolver-rules'] === 'MAP * ~NOTFOUND' && 'no-proxy-server' in f.log.switches);
    let stopped = false, granted = null;
    f.win.webContents.emit('will-navigate', { preventDefault: () => { stopped = true; } });
    f.log.permission(null, 'media', (v) => { granted = v; });
    check('M46', 'its page can go nowhere else, open nothing and get no permissions', stopped && f.log.windowOpen().action === 'deny' && granted === false);
    check('M4', 'strip: full width, feet 165 px down, only 10 px into the taskbar',
      o.width === 1920 && o.height === 175 && o.y === 1032 - 165, `w=${o.width} h=${o.height} y=${o.y}`);
    check('M5', 'starts click-through, and never asks for forwarded mouse (no global mouse hook)',
      f.log.ignore.length >= 1 && f.log.ignore[0].ignore === true && f.log.ignore.every(c => !c.forward));
    check('M6', 'audio autoplay allowed (purr starts on hover, not a page gesture)', f.log.switches['autoplay-policy'] === 'no-user-gesture-required');
    const iv = intervals();
    check('M7', 'one 16 ms pointer poll running after start', iv.length === 1 && iv[0].ms === 16, iv.map(t => t.ms).join(','));
  }

  /* M8..M11 — the click-through contract (hittest.js applied for real) */
  {
    f.handlers['cat-rect'](fromCat(f), RECT);
    inRect(f); pollTick();                         // first tick: pointer "moves" from nowhere
    f.log.ignore.length = 0; f.log.sends.length = 0;
    // fresh scenario: pointer rests outside, cat walks under it
    f.setCursor(400, 967); pollTick(3);
    f.handlers['cat-rect'](fromCat(f), { ...RECT, x: 352 });   // cat arrives beneath the resting pointer
    pollTick(5);
    check('M8', 'cat walking under a RESTING pointer does not catch the mouse', !f.log.ignore.some(c => c.ignore === false),
      `ignore calls: ${JSON.stringify(f.log.ignore)}`);
    f.setCursor(401, 967); pollTick();             // the user nudges onto the cat
    check('M9', 'moving onto the cat → solid + hover:true sent', isSolid(f) && sendsOf(f, 'hover').some(s => s[1] === true));
    f.handlers['cat-rect'](fromCat(f), { ...RECT, x: 700 });   // cat walks away from the still pointer
    pollTick();
    check('M10', 'cat leaving a still pointer → click-through again + hover:false', !isSolid(f) && sendsOf(f, 'hover').slice(-1)[0][1] === false);
    // display change while solid
    f.handlers['cat-rect'](fromCat(f), { ...RECT, x: 352 }); f.setCursor(402, 967); pollTick();
    const wasSolid = isSolid(f);
    f.screen.emit('display-metrics-changed');
    const releasedNow = !isSolid(f);
    f.setCursor(403, 967); pollTick(3);             // pointer still where the old box was
    check('M11', 'display change releases the mouse at once and forgets the stale box',
      wasSolid && releasedNow && !isSolid(f), `wasSolid=${wasSolid} releasedNow=${releasedNow} after=${!isSolid(f)}`);
    // hung renderer
    f.handlers['cat-rect'](fromCat(f), { ...RECT, x: 352 }); f.setCursor(404, 967); pollTick();
    const s1 = isSolid(f);
    f.win.emit('unresponsive');
    const s2 = !isSolid(f);
    f.setCursor(405, 967); pollTick();
    const s3 = !isSolid(f);
    f.win.emit('responsive'); f.setCursor(406, 967); pollTick();
    check('M12', 'hung renderer → click-through until it responds again', s1 && s2 && s3 && isSolid(f));
  }

  /* M13 — cursor stream is deduped and display-local */
  {
    f.log.sends.length = 0;
    pollTick(5);
    const none = sendsOf(f, 'cursor').length === 0;
    f.setCursor(1000, 500); pollTick(3);
    const c = sendsOf(f, 'cursor');
    check('M13', 'still pointer sends nothing; a move sends one display-local point', none && c.length === 1 && c[0][1] === 1000 && c[0][2] === 500,
      JSON.stringify(c));
  }

  /* M14..M16 — IPC hygiene and menu */
  {
    const before = JSON.stringify(f.log.ignore.length);
    f.handlers['cat-rect']({ sender: {} }, { x: 0, y: 0, w: 1920, h: 175 });   // foreign sender
    f.handlers['cat-rect'](fromCat(f), { x: 'NaN', y: 0, w: 10, h: 10 });          // garbage
    f.handlers['cat-rect'](fromCat(f), { x: 0, y: 0, w: -5, h: 10 });              // nonsense size
    f.setCursor(10, 900); pollTick();
    check('M14', 'cat-rect from a foreign sender or with bad numbers is ignored', !isSolid(f), before);
    const p0 = f.log.trayPopups;
    f.handlers['open-menu'](fromCat(f));
    f.handlers['open-menu']({ sender: {} });
    f.log.tray.emit('click');
    check('M15', 'right-click on the cat and tray left-click both open the menu; foreign sender ignored', f.log.trayPopups - p0 === 2, `popups=${f.log.trayPopups - p0}`);
    const labels = f.log.tray.menu.items.map(i => i.label).filter(Boolean);
    check('M16', 'menu: version header, pause, mute, quit', labels[0] === 'Cursor Cat ' + require('../package.json').version && labels.includes('Pause kitten') && labels.includes('Mute sounds') && labels.includes('Quit Cursor Cat'),
      labels.join(' | '));
  }

  /* M17..M19 — pause / resume / prefs */
  {
    f.menuItem('Pause kitten').click();
    const iv = intervals();
    const prefsMsg = sendsOf(f, 'prefs').slice(-1)[0];
    const saved = JSON.parse(fs.readFileSync(path.join(f.userData, 'prefs.json'), 'utf8'));
    check('M17', 'pause: poll slows to 100 ms, page told, prefs saved, menu flips to Resume',
      iv.length === 1 && iv[0].ms === 100 && prefsMsg[1].paused === true && saved.paused === true && !!f.menuItem('Resume kitten'));
    f.log.sends.length = 0;
    f.setCursor(1200, 500); pollTick(2);
    const noCursorWhilePaused = sendsOf(f, 'cursor').length === 0;
    f.handlers['cat-rect'](fromCat(f), { ...RECT, x: 352 }); f.setCursor(407, 967); pollTick();
    const canRightClickSleepingCat = isSolid(f);
    check('M18', 'paused: no cursor stream, but pointing at the sleeping cat still lets you right-click it', noCursorWhilePaused && canRightClickSleepingCat);
    f.log.sends.length = 0;
    f.menuItem('Resume kitten').click();
    pollTick();                                     // pointer has NOT moved since the last tick
    const iv2 = intervals();
    check('M19', 'resume: poll back to 16 ms and the page is re-synced even though the pointer never moved',
      iv2.length === 1 && iv2[0].ms === 16 && sendsOf(f, 'cursor').length === 1);
    f.menuItem('Mute sounds').click();
    const saved2 = JSON.parse(fs.readFileSync(path.join(f.userData, 'prefs.json'), 'utf8'));
    check('M20', 'mute persists to prefs.json and flips the menu label', saved2.sounds === false && !!f.menuItem('Unmute sounds'));
  }

  /* M21 — second instance */
  {
    f.log.sends.length = 0;
    f.app.emit('second-instance');
    check('M21', 'a second launch makes the running cat wave (ping)', sendsOf(f, 'ping').length === 1);
  }

  /* M22..M23 — renderer failure handling */
  {
    const r0 = f.log.reloads;
    f.handlers['cat-rect'](fromCat(f), { ...RECT, x: 352 }); f.setCursor(408, 967); pollTick();
    f.win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    const released = !isSolid(f);
    f.win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    const d0 = f.log.dialogs.length;
    f.win.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    check('M22', 'renderer crash: mouse released, reloaded twice, then the user is told', released && f.log.reloads - r0 === 2 && f.log.dialogs.length === d0 + 1,
      `reloads=${f.log.reloads - r0} dialogs=${f.log.dialogs.length - d0}`);
    f.win.webContents.emit('preload-error', {}, 'preload.js', new Error('boom'));
    check('M23', 'only one error dialog per run, however many failures', f.log.dialogs.length === d0 + 1);
  }

  /* M24 — quit with a goodbye wave */
  {
    const g = await boot();
    g.handlers['cat-rect'](fromCat(g), RECT); inRect(g); pollTick(); inRect(g, 1); pollTick();
    const solidBefore = isSolid(g);
    g.log.tray.menu.items.find(i => i.label === 'Quit Cursor Cat').click();
    const farewell = sendsOf(g, 'farewell').length === 1, notYet = g.log.quits === 0, released = !isSolid(g);
    inRect(g, 2); pollTick();
    const staysReleased = !isSolid(g);
    fireTimeouts();
    check('M24', 'Quit: mouse released, cat waves goodbye, process exits on its own timer',
      solidBefore && farewell && notYet && released && staysReleased && g.log.quits === 1);
  }

  /* M25 — quit while paused is immediate */
  {
    const g = await boot({ prefs: { paused: true, sounds: true } });
    g.log.tray.menu.items.find(i => i.label === 'Quit Cursor Cat').click();
    check('M25', 'Quit while paused exits immediately (no wave from a sleeping cat)', g.log.quits === 1 && sendsOf(g, 'farewell').length === 0);
    g.app.emit('second-instance');
    // (after quitting this is moot — covered separately below)
  }

  /* M26 — second instance while paused opens the menu instead */
  {
    const g = await boot({ prefs: { paused: true, sounds: true } });
    const p0 = g.log.trayPopups;
    g.app.emit('second-instance');
    check('M26', 'a second launch while paused pops the menu (so Resume is one click away)', g.log.trayPopups === p0 + 1 && sendsOf(g, 'ping').length === 0);
  }

  /* M27 — no tray available */
  {
    const g = await boot({ trayThrows: true });
    g.handlers['open-menu'](fromCat(g));
    check('M27', 'no tray (e.g. no system tray): right-click on the cat still opens the menu on the window', g.log.menuPopups === 1);
  }

  /* M28..M30 — the page is told where a still pointer is */
  {
    const g = await boot({ load: false });
    g.setCursor(700, 400); pollTick(3);                    // main polls before the page has loaded
    const s0 = sendsOf(g, 'cursor').length;
    g.win.webContents.emit('did-finish-load'); pollTick(3);
    const c = sendsOf(g, 'cursor').slice(s0);
    check('M28', 'page finishes loading while the pointer is still: it is sent the position, once', c.length === 1 && c[0][1] === 700 && c[0][2] === 400, JSON.stringify(c));
    const s1 = sendsOf(g, 'cursor').length;
    g.display.bounds.x = 100; g.display.workArea.x = 100;
    g.screen.emit('display-metrics-changed'); pollTick(3);
    const c1 = sendsOf(g, 'cursor').slice(s1);
    check('M29', 'display change under a still pointer: position re-sent in the new coordinates', c1.length === 1 && c1[0][1] === 600, JSON.stringify(c1));
  }
  {
    const g = await boot();
    inRect(g); pollTick();                                 // pointer rests where the cat will be
    g.log.tray.menu.items.find(i => i.label === 'Pause kitten').click(); pollTick();
    g.handlers['cat-rect'](fromCat(g), RECT);
    g.log.tray.menu.items.find(i => i.label === 'Resume kitten').click(); pollTick(2);
    check('M30', 'resume re-sync is not a move: a still pointer never makes the window catch the mouse', !isSolid(g));
  }

  /* M31, M32 — prefs.json */
  {
    const g = await boot({ prefs: { sounds: 'false', paused: 'no', coat: '__proto__', extra: 1 } });
    const p = g.invokers['get-prefs']();
    check('M31', 'damaged prefs values are ignored (defaults kept, nothing extra let in)', p.sounds === true && p.paused === false && p.coat === 'grey' && !('extra' in p), JSON.stringify(p));
    g.log.tray.menu.items.find(i => i.label === 'Mute sounds').click();
    check('M32', 'prefs are saved whole, with no temp file left behind',
      JSON.parse(fs.readFileSync(path.join(g.userData, 'prefs.json'), 'utf8')).sounds === false && fs.readdirSync(g.userData).length === 1, fs.readdirSync(g.userData).join(','));
  }

  /* M33 — coat */
  {
    const g = await boot();
    g.menuItem('Coat').submenu.find(i => i.label === 'Ginger').click();
    const saved = JSON.parse(fs.readFileSync(path.join(g.userData, 'prefs.json'), 'utf8'));
    const ticked = g.menuItem('Coat').submenu.filter(i => i.checked).map(i => i.label).join();
    check('M33', 'choosing a coat saves it, tells the page and moves the tick', saved.coat === 'ginger' && sendsOf(g, 'prefs').slice(-1)[0][1].coat === 'ginger' && ticked === 'Ginger', ticked);
  }

  /* M34 — start with Windows, offered only there */
  {
    const real = Object.getOwnPropertyDescriptor(process, 'platform');
    const as = (p) => Object.defineProperty(process, 'platform', { ...real, value: p });
    try {
      as('linux'); const other = await boot(), hidden = !other.menuItem('Start with Windows');
      as('win32'); const g = await boot(), item = () => g.menuItem('Start with Windows');
      const off = item().checked === false;
      item().click();
      const on = g.log.login.openAtLogin === true && g.log.login.args[0] === 'C:\\My Apps\\cursor-cat' && item().checked === true;
      item().click();
      check('M34', 'Start with Windows toggles both ways, passes the folder as one bare argument, and is hidden elsewhere', hidden && off && on && g.log.login.openAtLogin === false);
    } finally { Object.defineProperty(process, 'platform', real); }
  }

  /* M35 — the portable .exe unpacks to a temp folder, so login must start the real file */
  {
    const real = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { ...real, value: 'win32' });
    process.env.PORTABLE_EXECUTABLE_FILE = 'D:\\Tools\\Cursor Cat.exe';
    try {
      const g = await boot({ packaged: true });
      g.menuItem('Start with Windows').click();
      check('M35', 'portable .exe: Start with Windows points at the .exe itself, with no arguments',
        g.log.login.path === 'D:\\Tools\\Cursor Cat.exe' && g.log.login.args.length === 0, JSON.stringify(g.log.login));
    } finally { Object.defineProperty(process, 'platform', real); delete process.env.PORTABLE_EXECUTABLE_FILE; }
  }

  /* M36 — size */
  {
    const g = await boot();
    g.menuItem('Size').submenu.find(i => i.label === 'Large').click();
    const b = sendsOf(g, 'bounds').slice(-1)[0][1], w = g.win.bounds;
    check('M36', 'size: the strip grows with the cat and its feet stay on the taskbar line',
      b.scale === 1.4 && w.y + b.footFromTop === 1032 && w.height === b.h && b.h === 245, JSON.stringify([b, w]));
  }

  /* M37, M38 — which display */
  {
    const second = { id: 2, label: 'TV', size: { width: 2560, height: 1440 }, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1392 } };
    const more = [second], g = await boot({ more });
    const only = !(await boot()).menuItem('Display');
    g.menuItem('Display').submenu.find(i => i.label.includes('TV')).click();
    const moved = g.win.bounds.x === 1920 && g.win.bounds.width === 2560 && g.win.bounds.y === 1392 - 165;
    check('M37', 'display: offered only with two or more, and moves the cat to the chosen one', only && moved, JSON.stringify(g.win.bounds));
    more.pop(); g.screen.emit('display-removed');
    const home = g.win.bounds.x === 0 && !g.menuItem('Display');
    more.push(second); g.screen.emit('display-added');
    check('M38', 'unplugging that display brings the cat to the main one; plugging it in takes it back', home && g.win.bounds.x === 1920);
  }

  /* M39..M41 — full-screen apps */
  {
    let front = null, asked = 0;
    const full = { left: 0, top: 0, right: 1920, bottom: 1080 }, other = { left: 1920, top: 0, right: 3840, bottom: 1080 };
    const realNow = Date.now; let clock = 1e6; Date.now = () => clock;
    const second = () => { clock += 1001; pollTick(); };
    try {
      const g = await boot({ probe: () => { asked++; return front; } });
      g.handlers['cat-rect'](fromCat(g), RECT); second(); inRect(g); pollTick();
      const was = isSolid(g), a0 = asked;
      pollTick(20); const rare = asked === a0;
      front = other; second(); const stays = g.win.visible !== false;
      front = full; second();
      const gone = g.win.visible === false && !isSolid(g) && sendsOf(g, 'hidden').slice(-1)[0][1] === true;
      const c0 = sendsOf(g, 'cursor').length; g.setCursor(5, 5); pollTick(3);
      const silent = sendsOf(g, 'cursor').length === c0;
      check('M39', 'full-screen app on its display: hides, lets go of the mouse, sends nothing; one on another display is ignored', was && rare && stays && gone && silent, [was, rare, stays, gone, silent].join());
      front = null; second();
      check('M40', 'comes back when the app closes, and is told where the pointer is', g.win.visible === true && sendsOf(g, 'cursor').length === c0 + 1);
      front = full; second(); g.menuItem('Hide during').click(); pollTick();
      const back = g.win.visible === true && g.menuItem('Hide during').checked === false;
      check('M41', 'turning the option off brings it back at once; no option where Windows can\'t be asked', back && !(await boot()).menuItem('Hide during'));
    } finally { Date.now = realNow; }
  }

  /* M42 — what counts as full screen */
  {
    const { isFullScreen } = require('../src/fullscreen');
    const m = { left: 0, top: 0, right: 1920, bottom: 1080 }, w = (o) => ({ rect: m, monitor: m, style: 0, cls: 'Game', ...o });
    check('M42', 'full screen: covers the display, and is neither a maximized window nor the desktop',
      isFullScreen(w()) && isFullScreen(w({ style: 0x00CF0000 })) && !isFullScreen(w({ style: 0x01CF0000 })) && !isFullScreen(w({ cls: 'WorkerW' })) && !isFullScreen(w({ rect: { ...m, bottom: 1032 } })) && !isFullScreen(null));
  }

  /* M43 — the launcher asks for the engine this version uses */
  {
    const bat = fs.readFileSync(path.join(__dirname, '..', 'Start Cursor Cat.bat'), 'utf8'), pkg = require('../package.json');
    check('M43', 'Start Cursor Cat.bat checks for the same Electron version as package.json', bat.includes(`set "ENGINE=${pkg.devDependencies.electron}"`));
  }

  restoreTimers();
  /* report */
  const pad = (s, n) => (s + ' '.repeat(n)).slice(0, n);
  console.log('cursor-cat · main process (fake electron)');
  console.log('-'.repeat(74));
  for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${pad(r.id, 4)} ${r.name}${r.ok || !r.detail ? '' : '  — ' + r.detail}`);
  console.log('-'.repeat(74));
  const failed = results.filter(r => !r.ok).length;
  console.log(`${results.length - failed}/${results.length} main-process checks green`);
  process.exitCode = failed ? 1 : 0;
})().catch(e => { restoreTimers(); console.error(e); process.exitCode = 1; });
