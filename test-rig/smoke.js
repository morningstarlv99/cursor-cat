/*
 * Cursor Cat — smoke test: the real app in the real Electron, on a real desktop.
 *
 *   npm run smoke            (quit Cursor Cat first)
 *
 * Loads src/main.js unchanged with its own throwaway profile, works its menu, and
 * looks at the results. On Windows it also opens full-screen and maximized windows
 * in front of it and turns "Start with Windows" on and off again.
 * Pictures of the cat go to test-rig/shots/.
 */
'use strict';
const { app, BrowserWindow, Menu, net, screen, dialog } = require('electron');
const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const WIN = process.platform === 'win32';
const SHOTS = path.join(__dirname, 'shots');
app.setName('cursor-cat-smoke');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'cc-smoke-')));
dialog.showMessageBox = (o) => { results.push(['no error dialogs', false, o.message]); return Promise.resolve({ response: 0 }); };

const results = [];
const check = (name, ok, detail) => results.push([name, !!ok, detail == null ? '' : String(detail)]);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 6000) { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(50)) { const v = await fn(); if (v) return v; } return null; }

let items = [];
const build = Menu.buildFromTemplate;
Menu.buildFromTemplate = (t) => { items = t; return build.call(Menu, t); };
const item = (label) => items.find(i => i.label && i.label.startsWith(label));
const pick = (menu, label) => item(menu).submenu.find(i => i.label.startsWith(label)).click();

function runKey() {
  try { return execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'], { encoding: 'utf8' }); } catch (_) { return ''; }
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const cat = await until(() => BrowserWindow.getAllWindows()[0]);
  const js = (code) => cat.webContents.executeJavaScript(code);
  const shot = async (name) => { const img = await cat.webContents.capturePage(); fs.writeFileSync(path.join(SHOTS, name + '.png'), img.toPNG()); return img; };
  await until(async () => !cat.webContents.isLoading() && await js('__ccDebug.frames > 5'));
  check('starts and draws', await js('__ccDebug.frames > 5'), process.versions.electron);

  // None of this is something the cat ever does; it would matter if something got into its page.
  let calls = 0;
  const server = http.createServer((_q, r) => { calls++; r.setHeader('Access-Control-Allow-Origin', '*'); r.end('hello'); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`, page = cat.webContents.getURL();
  await js(`fetch('${url}').catch(() => 0); new Image().src = '${url}'; 0`);
  await net.fetch(url).catch(() => 0);
  await sleep(500);
  check('nothing in the app can go online', calls === 0, `${calls} requests got out`);
  server.close();
  const other = pathToFileURL(path.join(__dirname, '..', 'src', 'harness.html')).href;
  await js(`window.open('${other}'); location.href = '${other}'; 0`).catch(() => 0);
  await sleep(500);
  check('the window cannot be sent to another page', cat.webContents.getURL() === page && BrowserWindow.getAllWindows().length === 1, `${BrowserWindow.getAllWindows().length} window(s)`);

  const foot = () => { const d = screen.getPrimaryDisplay(); return d.workArea.y + d.workArea.height; };
  for (const size of ['Large', 'Small', 'Medium']) {
    pick('Size', size); await sleep(500);
    const r = await js('__ccDebug.rect'), b = cat.getBounds();
    check(`${size}: feet on the taskbar line`, r && Math.abs(b.y + r.y + r.h - foot()) <= 1, JSON.stringify({ rect: r, window: b, line: foot() }));
    const img = await shot(size.toLowerCase()), px = img.toBitmap();
    let ink = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 24) ink++;
    check(`${size}: cat visible on a clear strip`, ink > 500 && ink < px.length / 4 * 0.2, `${ink} of ${px.length / 4} pixels`);
  }

  if (WIN) {
    check('Windows can be asked about full-screen apps', item('Hide during'));
    const front = async (o, go) => {
      const w = new BrowserWindow({ width: 800, height: 600, ...o });
      await w.loadURL('data:text/html,<title>front</title>');
      go(w); w.moveTop(); w.focus(); app.focus({ steal: true });
      await sleep(2500);
      return w;
    };
    let w = await front({}, w => w.maximize());
    check('stays for a maximized window', cat.isVisible() && w.isFocused(), `focused ${w.isFocused()}`);
    w.destroy();
    w = await front({}, w => w.setFullScreen(true));
    check('hides for a full-screen window', !cat.isVisible(), `focused ${w.isFocused()}`);
    w.destroy();
    check('comes back when it closes', await until(() => cat.isVisible(), 4000));
    w = await front({ frame: false }, w => w.setBounds(screen.getPrimaryDisplay().bounds));
    check('hides for a borderless window over the whole display', !cat.isVisible(), JSON.stringify(w.getBounds()));
    w.destroy(); await until(() => cat.isVisible(), 4000);

    const FOLDER = 'C:\\My Apps\\cursor cat';            // spaces are what breaks a badly quoted entry
    app.getAppPath = () => FOLDER;
    const before = runKey();
    item('Start with Windows').click();
    const on = runKey(), ticked = item('Start with Windows').checked;
    check('Start with Windows writes a startup entry with the folder quoted', on !== before && on.includes(`electron.exe" "${FOLDER}"`) && ticked,
      on.split(/\r?\n/).filter(l => l.includes('REG_SZ') && !before.includes(l)).join(' ').trim());
    item('Start with Windows').click();
    check('turning it off removes the entry', runKey() === before && !item('Start with Windows').checked);
  }
}

app.whenReady().then(() => sleep(300)).then(main).catch(e => check('smoke test ran to the end', false, e.stack)).then(() => {
  for (const [name, ok, detail] of results) console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  const failed = results.filter(r => !r[1]).length;
  console.log(`${results.length - failed}/${results.length} smoke checks green`);
  app.exit(failed ? 1 : 0);
});
require('../src/main.js');
