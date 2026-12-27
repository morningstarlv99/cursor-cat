// Cursor Cat — notices when the app in front fills a whole display (a video, a
// slideshow, a game), so main.js can take the cat out of the way.
//
// Electron can't see other apps' windows, so this asks Windows directly (user32
// through koffi). It only reads the front window's size, style and class: never
// its title or contents. Anywhere but Windows, or if koffi can't load,
// createProbe() returns null and the menu simply doesn't offer the option.
'use strict';

const WS_MAXIMIZE = 0x01000000;
const WS_CAPTION = 0x00C00000;   // both bits set = Windows treats it as having a title bar
const SHELL = new Set([          // Windows' own full-display surfaces: desktop, Start, task view, Alt+Tab
  'Progman', 'WorkerW', 'Shell_TrayWnd', 'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow',
  'MultitaskingViewFrame', 'ForegroundStaging', 'TaskSwitcherWnd'
]);

// w: { rect, monitor, style, cls }, rects as { left, top, right, bottom } in physical pixels.
// A maximized window also fills the display when the taskbar auto-hides, so those don't count. The title
// bar flag alone proves nothing: Electron and Chromium keep it on borderless windows that have none.
function isFullScreen(w) {
  if (!w || SHELL.has(w.cls)) return false;
  if ((w.style & WS_MAXIMIZE) && (w.style & WS_CAPTION) === WS_CAPTION) return false;
  const r = w.rect, m = w.monitor;
  return r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom;
}

// → a function returning the full-screened display's rect (physical pixels), or null
function createProbe(platform = process.platform) {
  if (platform !== 'win32') return null;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    koffi.struct('CC_RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
    koffi.struct('CC_MONITORINFO', { cbSize: 'uint32_t', rcMonitor: 'CC_RECT', rcWork: 'CC_RECT', dwFlags: 'uint32_t' });
    const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()');
    const GetWindowRect = user32.func('int __stdcall GetWindowRect(intptr_t hwnd, _Out_ CC_RECT *rect)');
    const GetWindowLongW = user32.func('int32_t __stdcall GetWindowLongW(intptr_t hwnd, int index)');
    const GetClassNameW = user32.func('int __stdcall GetClassNameW(intptr_t hwnd, _Out_ uint16_t *name, int max)');
    const MonitorFromWindow = user32.func('intptr_t __stdcall MonitorFromWindow(intptr_t hwnd, uint32_t flags)');
    const GetMonitorInfoW = user32.func('int __stdcall GetMonitorInfoW(intptr_t monitor, _Inout_ CC_MONITORINFO *info)');
    const GWL_STYLE = -16, NEAREST = 2, zero = { left: 0, top: 0, right: 0, bottom: 0 };

    return () => {
      const hwnd = GetForegroundWindow();
      if (!hwnd) return null;
      const rect = {}, info = { cbSize: koffi.sizeof('CC_MONITORINFO'), rcMonitor: zero, rcWork: zero, dwFlags: 0 };
      if (!GetWindowRect(hwnd, rect) || !GetMonitorInfoW(MonitorFromWindow(hwnd, NEAREST), info)) return null;
      const name = new Uint16Array(128), len = GetClassNameW(hwnd, name, name.length);
      const cls = String.fromCharCode(...name.subarray(0, len));
      return isFullScreen({ rect, monitor: info.rcMonitor, style: GetWindowLongW(hwnd, GWL_STYLE), cls }) ? info.rcMonitor : null;
    };
  } catch (err) {
    console.error('[cursor-cat] full-screen check unavailable:', err.message);
    return null;
  }
}

module.exports = { isFullScreen, createProbe };
