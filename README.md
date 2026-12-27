# Cursor Cat 🐾  · v1.3

A tiny **kawaii cat that lives on your taskbar** and follows your cursor along it — grey cap and ears, white body, big glossy eyes, pink blush. Fully procedural (drawn from math every frame, no image files), so it stays smooth on any refresh rate.

![The cat wakes up on a taskbar, runs after the pointer, waves, meows with a heart, then falls asleep again](docs/cursor-cat.gif)

It sits on the taskbar line, walks/dashes left–right to stay under your cursor, waves a paw when you hover near it, dozes with floating Zzz's when you're idle, and pops little **!** / **!?** and ♥ emote bubbles.

**New in 1.3:** choose the cat's **size**, its **volume** and which **display** it lives on · it steps out of the way of **full-screen** videos, slideshows and games · a single **.exe** that needs no setup · up-to-date Electron.

**New in 1.2:** four coats (grey, ginger, black, cream) and **Start with Windows**, both in the menu · the cat no longer dozes off while you move the pointer slowly, and it knows where a resting pointer is as soon as it starts · resizing the screen while it is paused no longer erases it · the purr fades out properly, comes back after unmuting, and stops when the cat falls asleep.

**New in 1.1:** its eyes actually follow your cursor (they used to stare slightly down), a real walk cycle instead of sliding, smoother turns and stops · clicking the cat never steals focus from the app you're in · **right-click the cat for its menu** (the hidden double-right-click-to-quit is gone) · only one cat can run at a time.

## Run it (Windows)

**Easiest:** download `Cursor-Cat-….exe` from the [latest release](https://github.com/morningstarlv99/cursor-cat/releases/latest) and double-click it. Nothing to install. Windows will say it doesn't recognise the app, because the file isn't signed (signing costs money): **More info → Run anyway**. Prefer to build it yourself? See [Build the .exe](#build-the-exe).

**From the source folder:** double-click **`Start Cursor Cat.bat`** — it launches instantly if the engine is already installed (otherwise it sets it up once, ~1–2 min). Want it at every login? Double-click **`Add To Startup.bat`** once.

Manual way:

1. Install Node.js LTS (22.12 or newer): https://nodejs.org (or `winget install OpenJS.NodeJS.LTS`)
2. In this folder: `npm install` then `npm start`

### Build the .exe

`npm install`, then `npm run dist`. The result is `dist/Cursor-Cat-<version>.exe`. GitHub does the same on every push (Actions → latest run → Artifacts), and attaches the .exe to a release when you publish one with a tag such as `v1.3.1`. That takes about 6 minutes.

## The menu and the tray icon

**Right-click the cat** — or left/right-click its tray icon — for **Pause kitten**, **Mute sounds**, **Volume**, **Coat**, **Size**, **Display** (with two or more), **Hide during full-screen apps**, **Start with Windows** and **Quit Cursor Cat**.

Cursor Cat puts a **cat-face icon in the Windows system tray** (bottom-right, by the clock). **Can't see it?** Windows 11 hides icons from new apps in the hidden-icons flyout by default. Click the **`^` chevron** left of the clock — the cat is in there. To pin it next to the clock permanently, either **drag it out** of the flyout onto the taskbar, or go to **Settings → Personalization → Taskbar → Other system tray icons** and switch **Cursor Cat** (it may be listed as *Electron*) to **On**.

The icon ships as a multi-resolution `.ico` (16/20/24/32/40/48/64/256 px), so it stays sharp at any display scaling instead of turning into a grey smudge.

## What it does

| Behavior | Trigger |
|---|---|
| Sits on the taskbar, eyes following your cursor | caught up under the cursor |
| Walks / dashes along the taskbar | cursor moves away horizontally |
| Waves a paw + "!" | you rest the cursor just above it |
| "!?" surprise | you flick the cursor fast |
| Dozes with Zzz | ~8 s of cursor stillness — wakes when you move |
| Meows + ♥ | double-click the cat |
| Purrs + ♥ | point at it for a second |
| Opens its menu | right-click the cat |
| Waves "!" | you start it again while it's already running — there's only ever one cat |
| Disappears, then comes back | an app fills its display, then closes or leaves full screen |
| Waves goodbye | Quit from the menu |

Sounds are synthesized (no audio files); mute them from the menu.

## Notes

- The cat rides the top edge of the taskbar and follows the cursor's horizontal position.
- **Clicks pass through.** The cat only catches the mouse while you've moved the pointer onto it. If it wanders under a pointer you left resting, your next click still goes to whatever is behind it. Clicking the cat never takes focus from the app you're in.
- One display at a time: the main one, or the one you pick. If that one is unplugged, the cat waits on the main display. Assumes a bottom taskbar (falls back to the work-area bottom for side/top taskbars).
- Can't draw over UAC prompts (OS limit).
- If the window renders black instead of transparent, update your GPU driver or run once with `npm start -- --disable-gpu`.

## Safety — what this app actually does

- **`Start Cursor Cat.bat`** (readable in Notepad): checks for Node.js → if missing, installs official Node.js LTS via Microsoft's `winget` → `npm install` downloads two pinned packages from the official npm registry, **Electron 45.8.2** (the engine, fetched from Electron's GitHub releases) and **koffi 3.5.1** (lets the cat ask Windows whether an app is full screen) → launches. **No admin rights requested.**
- **Zero network at runtime.** The cat is drawn in code; sounds are synthesized; no telemetry, no auto-update. The app also cuts itself off: no address resolves inside it, so not even Electron's own background requests get out, and `npm run smoke` checks that.
- **Touches only:** its own folder, a small `prefs.json` in `%APPDATA%\cursor-cat` (your menu choices), one Windows startup entry if you turn on **Start with Windows** (turning it off removes it), and the cursor position, which it checks about 60 times a second to follow you. Once a second it also checks the size and type of the window in front, to notice full-screen apps; never its title or contents. **No keyboard or mouse hooks.** It never reads files, keystrokes, or screen contents.
- Windows SmartScreen may warn on first run of a `.bat` — normal for any unsigned script; right-click → Edit to read it first.
- Plain-text source — audit `src/main.js`, `src/renderer.js`, `src/preload.js` anytime. The renderer runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and can't leave its own page.
- The .exe has Electron's developer switches turned off, so another program can't use it to run code of its own, and it refuses to start if the code inside has been altered.

## Tests

`npm test` runs two suites, also run by GitHub on every push:

- **main** — the main process against a fake Electron. Plain Node, nothing to install.
- **renderer** — the real cat in `src/harness.html`, in a headless browser. Needs Playwright once: `npm i -g playwright` (it uses Playwright's Chromium, or the Edge or Chrome you already have; skipped with a note if there is none). Sections run side by side to save time.

`npm run smoke` starts the real app and works its menu. On Windows it also puts full-screen windows in front of it; GitHub runs that too, on a Windows machine.

What only a person at a Windows desktop can judge — trails, the tray icon, click-through and focus, CPU — is a 10-minute checklist in `test-rig/MANUAL.md`.

## Project layout

```
Start Cursor Cat.bat    launch (installs engine on first run)
Add To Startup.bat      run at login
package.json             app manifest (pinned versions, .exe build settings)
src/main.js              taskbar window, pointer poll, menu, tray
src/fullscreen.js        notices full-screen apps (Windows only)
src/hittest.js           when the strip may catch a click (shared with the tests)
src/renderer.js          the entire cat (drawn from math) + behavior + emotes
src/preload.js           secure bridge
src/index.html           canvas host
src/harness.html         dev/test harness (not needed to run)
assets/tray.ico          system-tray icon, 8 sizes (Windows picks per DPI)
assets/tray.png          256px icon (fallback / non-Windows)
tools/make_tray_icon.py  regenerates both icons from code
tools/packager/          the tool that builds the .exe, every part pinned by checksum
test-rig/                npm test, npm run smoke, the manual Windows checklist
.github/workflows/       tests and the .exe build on GitHub
```

`src/renderer.js` is the whole cat — tweak the `COL` palette or the constants near the top to restyle or retune (follow speed, wave frequency, idle-to-sleep time).

## Licence

MIT, see [LICENSE](LICENSE). Use it, change it, share it.
