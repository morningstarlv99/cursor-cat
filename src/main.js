// Cursor Cat — main process (taskbar strip).
// The window is a full-display-width, short transparent strip pinned to the
// taskbar line, and it NEVER moves horizontally — the cat travels by drawing
// itself at different x on the canvas (which clears each frame), so there are
// no moving-window ghost trails. Renders at native refresh (throttled when idle).
//
// Mouse: the strip is click-through and this process owns hit-testing. It polls
// the pointer every tick and lets the window catch the mouse only while you are
// deliberately pointing at the cat (the rule, and why, is in hittest.js). The
// window is also non-focusable, so even a click on the cat never pulls focus
// away from the app you're typing in.

const { app, BrowserWindow, screen, session, Tray, Menu, ipcMain, nativeImage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { nextSolid, strip } = require('./hittest');
const { createProbe } = require('./fullscreen');

const POLL_MS = 16;                 // pointer poll while the cat is awake
const POLL_PAUSED_MS = 100;         // paused: just enough to notice a right-click on the sleeping cat
const FULLSCREEN_MS = 1000;         // how often to look for a full-screen app
const FAREWELL_MS = 950;            // goodbye wave before the process exits
const APP_ID = 'com.morningstar.cursor-cat';

// The purr starts on hover and the goodbye meow on a menu click — neither is a
// gesture inside the page, so without this Chromium may leave audio suspended.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// This app never goes online, and these make sure of it: no address resolves, not
// even a numeric one, and no proxy is asked instead. It covers Chromium's own
// background requests as well as anything the page could try.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.commandLine.appendSwitch('no-proxy-server');

// Last-resort 16px cat face, so the tray can never end up as a blank square
// even if assets/ goes missing. Regenerate with tools/make_tray_icon.py.
const TRAY_FALLBACK = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAADGklEQVR42m2TMWxTZxDH//e+52fiYAfx4vdsS0G0uEkUJRgSKamMVDAxHaARQ/W2SmxkQAExdCsyjwV1YKqqygsghkpRllZyQjs0llHEaBWqPkEaIWiwkxjZ2E6wiB/vuw7BaUR7y53ufvfX6U4H/Gu0xxP+a/QBAwBQMpmMAgCp1NTQ5OTUNQAMAO/zBIA6DACenJy6lkpNDXWYTgFSsqdp/hvjyfRdAMK2bUlETERs27YEIMaT6bua5r8hJXu7E3SC4orjxXXDnU6fvXAqde6+rvfFmPkAMx/Q9b7YqdS5+9PpsxfiuuEWV5xdAdVxHAIA9qtmXzjsO58YdQtP/kiHz5x5bJqGBICNjYrSJVk/nxh1q5sNH/tVE8BfjuOQ2lGKGzHx+Pkz3JRtMfF5WsaiUV0IAQDwPA/ltTV588GvYuPvl4gbMfH7s+WdCSqVCgFAgEVEP/IRPj35GSuA2N7eZnq/a2YgYpqKYZreUuEBAuVyBAAqlQophULBy2azPghcjxph9OoHSVUFNE0jZhAzSNM0UlWBXv0gRY0wIHA9m836CoWCpwDgXO63cUAZTE6MyXazqty5fQ/lUgnB4H4Eg/tRLpVw5/Y9tJtVJTkxJgFlcKcHrABArVYfiESjvNWoyiu3ZnHx6gzMbsbwYBzDg3GY3YyLV2dw5dYsthpVGYlGuVarD+yeUUrUmJnmcwvkHkpivec48k9eY720ivXS6k7ccxzuoSTmcwvEzCQlagCgAoCmaUvNZrO1WVvfFzTD/PUPeeopPsQ3018CAH5ZfIjZ+lH0bT3npxsrxGqgpWnaEgAIy7LEwsJPb4583N+lal0n/VurbqL7FdmXv6KRYwkEQyEkDveiUfxZyrU/3/n8AZWl920+n5u3LEsIx3FgWZYYGzuaf/Gi/Inf33VsuP8wDY2MwG27sl5vcPudpOraS6q8ei1c1/3xxInRy4ZhKHNzc/LD7+LTp7+41Gq9nQHkQCgUAgA0m00AytNAYN93i4u57/fy9D/vzJlMJvDo0fLo5uabfgAIBruXE4n+om3brb0cAPwDXUNMm5gWKo4AAAAASUVORK5CYII=';

let win = null;
let tray = null;
let menu = null;
let disp = { ox: 0, oy: 0, w: 1920, h: 1080, footY: 1032 };
let winBounds = { x: 0, y: 0, width: 1920, height: strip(1).height };

// pointer + mouse ownership
let catRect = null;         // the cat's hit box in window-local DIP, published by the renderer
let rendererLive = false;   // false until the page has loaded, and while it is hung or crashed
let leaving = false;        // goodbye wave in progress
let solid = false;          // true = the window is currently catching the mouse
let lastCur = { x: null, y: null };
let resync = true;          // the page needs the pointer position even if the pointer is still
let pollTimer = null;

// full-screen apps
let probe = null;           // null = this system can't tell, so the menu doesn't offer it
let hidden = false;         // the cat is out of the way of a full-screen app
let lastProbe = 0;

const prefsPath = () => path.join(app.getPath('userData'), 'prefs.json');
const COATS = [['grey', 'Grey'], ['ginger', 'Ginger'], ['black', 'Black'], ['cream', 'Cream']];   // colours live in renderer.js
const SIZES = [['small', 'Small', 0.7], ['medium', 'Medium', 1], ['large', 'Large', 1.4]];
const VOLUMES = [['quiet', 'Quiet'], ['normal', 'Normal'], ['loud', 'Loud']];                     // levels live in renderer.js
const CHOICES = { coat: COATS, size: SIZES, volume: VOLUMES };
// display: a display id, or null for whichever display Windows calls the main one
let prefs = { sounds: true, paused: false, coat: 'grey', size: 'medium', volume: 'normal', display: null, hideFullscreen: true };
const scale = () => SIZES.find(([id]) => id === prefs.size)[2];
function loadPrefs() {
  try {
    const saved = JSON.parse(fs.readFileSync(prefsPath(), 'utf8'));
    // take only known keys with the right type, so a damaged file can't wedge the cat
    for (const k of ['sounds', 'paused', 'hideFullscreen']) if (typeof saved[k] === 'boolean') prefs[k] = saved[k];
    for (const k of Object.keys(CHOICES)) if (CHOICES[k].some(([id]) => id === saved[k])) prefs[k] = saved[k];
    if (Number.isFinite(saved.display)) prefs.display = saved.display;
  } catch (_) {}
}
function savePrefs() {
  const tmp = prefsPath() + '.tmp';   // write aside, then swap: a power cut can't leave a half-written file
  try { fs.writeFileSync(tmp, JSON.stringify(prefs)); fs.renameSync(tmp, prefsPath()); } catch (_) {}
}

// The chosen display, or the main one while it is unplugged (the choice is kept for when it returns).
function catDisplay() { return screen.getAllDisplays().find(d => d.id === prefs.display) || screen.getPrimaryDisplay(); }
function measure() {
  const d = catDisplay();
  const b = d.bounds, wa = d.workArea;
  const footY = (wa.y - b.y) + wa.height;   // taskbar top, display-local (bottom taskbar; else workArea bottom)
  disp = { ox: b.x, oy: b.y, w: b.width, h: b.height, footY };
  return disp;
}
function layout() {
  measure();
  const s = strip(scale());
  return { x: disp.ox, y: disp.oy + disp.footY - s.footFromTop, width: disp.w, height: s.height };
}

function send(channel, ...args) {
  try { if (win && !win.isDestroyed()) win.webContents.send(channel, ...args); } catch (_) {}
}

/* ---------------- window ---------------- */
function createWindow() {
  const L = layout();
  win = new BrowserWindow({
    x: L.x, y: L.y, width: L.width, height: L.height,
    useContentSize: true,
    transparent: true, frame: false, roundedCorners: false, thickFrame: false,
    resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, hasShadow: false,
    focusable: false,               // clicking the cat must never take focus from the app you're in
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false,
      spellcheck: false
    }
  });
  winBounds = win.getBounds();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Click-through. No {forward:true}: hit-testing happens here, so the page
  // doesn't need forwarded mouse moves — and Windows doesn't need a global
  // low-level mouse hook running inside this process all day.
  win.setIgnoreMouseEvents(true);
  solid = false;

  const wc = win.webContents;
  wc.on('did-finish-load', () => { rendererLive = true; sendBounds(); send('prefs', prefs); if (hidden) send('hidden', true); });
  wc.on('preload-error', (_e, _p, err) => fatal(`Cursor Cat couldn't connect to its window (${err && err.message}).`));
  wc.on('did-fail-load', (_e, code, desc) => { if (code !== -3) fatal(`Cursor Cat couldn't load its window (${desc}).`); });
  wc.on('render-process-gone', (_e, details) => onRendererGone(details));
  wc.on('will-navigate', (e) => e.preventDefault());            // it only ever shows its own page
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('unresponsive', () => { rendererLive = false; applySolid(false); });
  win.on('responsive', () => { rendererLive = true; });
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, 'index.html'));
}

function sendBounds() {
  if (!win || win.isDestroyed()) return;
  catRect = null;                   // stale until the renderer re-publishes at the new geometry
  applySolid(false);
  win.setBounds(layout());
  winBounds = win.getBounds();
  const s = strip(scale());
  send('bounds', { w: disp.w, h: s.height, footY: disp.footY, footFromTop: s.footFromTop, scale: scale() });
  resync = true;                    // new page or new geometry: the last position we sent no longer holds
}

let crashTimes = [];
function onRendererGone(details) {
  rendererLive = false; catRect = null; applySolid(false);
  if (leaving || !win || win.isDestroyed()) return;
  const now = Date.now();
  crashTimes = crashTimes.filter(t => now - t < 60000);
  crashTimes.push(now);
  if (crashTimes.length <= 2) { win.webContents.reload(); return; }
  fatal(`The kitten's window keeps crashing (${details && details.reason}). Quit from the tray icon and start Cursor Cat again.`);
}

let fatalShown = false;
function fatal(msg) {
  console.error('[cursor-cat]', msg);
  if (fatalShown) return;
  fatalShown = true;
  Promise.resolve(dialog.showMessageBox({ type: 'error', title: 'Cursor Cat', message: msg, buttons: ['OK'] })).catch(() => {});
}

/* ---------------- pointer + mouse ownership ---------------- */
function applySolid(s) {
  if (s === solid) return;
  solid = s;
  if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(!s);
  send('hover', s);
}

// Is a full-screen app on the cat's own display? One on another display is no reason to hide.
function fullScreenHere() {
  if (!probe || !prefs.hideFullscreen) return false;
  let m = null;
  try { m = probe(); } catch (_) {}
  if (!m) return false;
  const c = screen.dipToScreenPoint({ x: Math.round(disp.ox + disp.w / 2), y: Math.round(disp.oy + disp.h / 2) });
  return c.x >= m.left && c.x < m.right && c.y >= m.top && c.y < m.bottom;
}
function setHidden(h) {
  if (h === hidden || leaving || !win || win.isDestroyed()) return;
  hidden = h;
  applySolid(false);
  send('hidden', h);                // the page stops drawing while nobody can see it
  if (h) { win.hide(); return; }
  win.showInactive();               // back without taking focus
  win.setAlwaysOnTop(true, 'screen-saver');
  resync = true;
}

function pollCursor() {
  if (!win || win.isDestroyed()) return;
  const now = Date.now();
  if (now - lastProbe >= FULLSCREEN_MS || now < lastProbe) { lastProbe = now; setHidden(fullScreenHere()); }
  if (hidden) return;
  const p = screen.getCursorScreenPoint();
  const moved = p.x !== lastCur.x || p.y !== lastCur.y;
  // Evaluated every tick, not only when the pointer moves: the cat can walk
  // out from under a resting pointer, and the window must let go when it does.
  applySolid(nextSolid(solid, p.x - winBounds.x, p.y - winBounds.y, catRect, moved, rendererLive && !leaving));
  lastCur = { x: p.x, y: p.y };
  if ((!moved && !resync) || prefs.paused) return;   // a still pointer sends nothing, so both processes can idle
  resync = !rendererLive;           // keep trying until there is a page to hear it
  send('cursor', p.x - disp.ox, p.y - disp.oy);
}

function startPoll() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(pollCursor, prefs.paused ? POLL_PAUSED_MS : POLL_MS);
}

const fromCat = (e) => !!win && !win.isDestroyed() && !!e && e.sender === win.webContents;

ipcMain.on('cat-rect', (e, r) => {
  if (!fromCat(e) || !r) return;
  const box = { x: Number(r.x), y: Number(r.y), w: Number(r.w), h: Number(r.h) };
  if (![box.x, box.y, box.w, box.h].every(Number.isFinite) || box.w <= 0 || box.h <= 0) return;
  catRect = box;
});
ipcMain.on('open-menu', (e) => { if (fromCat(e)) popMenu(); });
ipcMain.handle('get-prefs', () => prefs);

/* ---------------- prefs ---------------- */
function pushPrefs() { send('prefs', prefs); }
function setPaused(v) {
  prefs.paused = !!v; savePrefs();
  if (!prefs.paused) resync = true;   // re-sync the page on resume even if the pointer never moved
  startPoll(); pushPrefs(); rebuildMenu();
}
function setSounds(v) { prefs.sounds = !!v; savePrefs(); pushPrefs(); rebuildMenu(); }

function choose(key, id) { prefs[key] = id; savePrefs(); pushPrefs(); rebuildMenu(); }
function setSize(id) { choose('size', id); sendBounds(); }
function setDisplay(id) { choose('display', id); sendBounds(); }
function setHideFullscreen(v) { choose('hideFullscreen', !!v); lastProbe = 0; }   // take effect on the next poll

// Start with Windows. From source, the app folder is an argument to electron.exe. It is
// passed bare: Electron quotes arguments itself, and quotes of ours would end up in the path.
// The portable .exe unpacks itself to a temp folder, so point at the real file.
const loginItem = () => app.isPackaged
  ? { path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: [] }
  : { path: process.execPath, args: [app.getAppPath()] };
function startsAtLogin() { try { return !!app.getLoginItemSettings(loginItem()).openAtLogin; } catch (_) { return false; } }
function setStartAtLogin(v) {
  try { app.setLoginItemSettings({ ...loginItem(), openAtLogin: !!v }); } catch (err) { console.error('start at login failed:', err.message); }
  rebuildMenu();
}

/* ---------------- tray + menu ---------------- */
// Windows asks for 16/20/24/32/40px depending on the display scale, so hand it
// the multi-frame .ico and let it pick — resizing a single bitmap ourselves is
// what makes tray icons look like grey smudges on high-DPI screens.
function trayIcon() {
  const dir = path.join(__dirname, '..', 'assets');
  const files = process.platform === 'win32' ? ['tray.ico', 'tray.png'] : ['tray.png', 'tray.ico'];
  for (const f of files) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) continue;
    const img = nativeImage.createFromPath(p);
    if (img.isEmpty()) continue;
    if (f === 'tray.ico') return img;
    return img.resize({ width: 16, height: 16, quality: 'best' });
  }
  return nativeImage.createFromDataURL('data:image/png;base64,' + TRAY_FALLBACK);
}

const radios = (key, set) => CHOICES[key].map(([id, label]) => ({ label, type: 'radio', checked: prefs[key] === id, click: () => set(id) }));
function displayItems() {
  const all = screen.getAllDisplays();
  if (all.length < 2) return [];
  const using = all.some(d => d.id === prefs.display) ? prefs.display : null;
  const item = (label, id) => ({ label, type: 'radio', checked: using === id, click: () => setDisplay(id) });
  return [{ label: 'Display', submenu: [item('Main display', null),
    ...all.map((d, i) => item(`${i + 1}: ${d.label || 'Display'} (${d.size.width} × ${d.size.height})`, d.id))] }];
}

function rebuildMenu() {
  menu = Menu.buildFromTemplate([
    { label: 'Cursor Cat ' + app.getVersion(), enabled: false },
    { type: 'separator' },
    { label: prefs.paused ? 'Resume kitten' : 'Pause kitten', click: () => setPaused(!prefs.paused) },
    { label: prefs.sounds ? 'Mute sounds' : 'Unmute sounds', click: () => setSounds(!prefs.sounds) },
    { label: 'Volume', submenu: radios('volume', id => choose('volume', id)) },
    { label: 'Coat', submenu: radios('coat', id => choose('coat', id)) },
    { label: 'Size', submenu: radios('size', setSize) },
    ...displayItems(),
    ...(probe ? [{ label: 'Hide during full-screen apps', type: 'checkbox', checked: prefs.hideFullscreen, click: () => setHideFullscreen(!prefs.hideFullscreen) }] : []),
    ...(process.platform === 'win32' ? [{ label: 'Start with Windows', type: 'checkbox', checked: startsAtLogin(), click: () => setStartAtLogin(!startsAtLogin()) }] : []),
    { type: 'separator' },
    { label: 'Quit Cursor Cat', click: () => quitApp() }
  ]);
  if (tray) tray.setContextMenu(menu);
}

// One menu, two doors: the tray icon, and right-clicking the cat itself.
function popMenu() {
  if (tray) { try { tray.popUpContextMenu(); return; } catch (_) {} }
  if (menu && win && !win.isDestroyed()) menu.popup({ window: win });
}

function buildTray() {
  try {
    tray = new Tray(trayIcon());
  } catch (err) {
    console.error('tray icon failed:', err.message);
    tray = null;
  }
  rebuildMenu();
  if (!tray) return;
  tray.setToolTip('Cursor Cat — click for options');
  // Windows does nothing on a left-click by default, which reads as broken.
  tray.on('click', () => popMenu());
}

function quitApp() {
  if (leaving) return;
  leaving = true;
  applySolid(false);
  if (!win || win.isDestroyed() || !rendererLive || prefs.paused || hidden) { app.quit(); return; }
  send('farewell');                          // the cat waves goodbye…
  setTimeout(() => app.quit(), FAREWELL_MS); // …and we leave whether or not the page answers
}

/* ---------------- start ---------------- */
function start() {
  app.setAppUserModelId(APP_ID);   // distinct Windows identity for the tray entry
  session.defaultSession.setSpellCheckerEnabled(false);         // or Chromium tries to download a dictionary
  session.defaultSession.setPermissionRequestHandler((_wc, _what, answer) => answer(false));
  loadPrefs();
  probe = createProbe();
  createWindow();
  buildTray();
  startPoll();
  const displaysChanged = () => { sendBounds(); rebuildMenu(); };
  for (const ev of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(ev, displaysChanged);
}

// One cat, ever. A second launch (the .bat double-clicked twice, or Startup plus
// a manual start) exits at once, and the running cat waves so you can find it.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (prefs.paused) popMenu(); else send('ping'); });
  app.whenReady().then(start);
  app.on('window-all-closed', () => app.quit());
}
