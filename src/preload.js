// Cursor Cat — the only surface the page gets (sandboxed preload: contextBridge
// and ipcRenderer, nothing else).
const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel) => (cb) => { ipcRenderer.on(channel, (_e, ...args) => cb(...args)); };

contextBridge.exposeInMainWorld('catBridge', {
  onCursor: listen('cursor'),       // (x, y) display-local DIP — only when the pointer moved
  onPrefs: listen('prefs'),         // ({ sounds, paused, coat, volume, … })
  onBounds: listen('bounds'),       // ({ w, h, footY, footFromTop, scale })
  onHover: listen('hover'),         // (bool) main's hit-test: the user is pointing at the cat
  onHidden: listen('hidden'),       // (bool) the window is out of the way of a full-screen app
  onPing: listen('ping'),           // a second launch was attempted — show where you are
  onFarewell: listen('farewell'),   // Quit was chosen — wave goodbye
  getPrefs: () => ipcRenderer.invoke('get-prefs'),
  setRect: (r) => ipcRenderer.send('cat-rect', r),   // the cat's hit box, window-local DIP
  openMenu: () => ipcRenderer.send('open-menu')
});
