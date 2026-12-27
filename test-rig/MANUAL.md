# Cursor Cat — manual checks on Windows

The automated rig (`npm test`) covers the main process (against a fake Electron) and the renderer (in headless Chromium). These need a real Windows desktop. Run them after any change to `src/main.js`, `src/hittest.js`, or the window setup. About 10 minutes.

| # | Check | How | Pass |
|---|---|---|---|
| 1 | **No trails** | Sweep the pointer end to end along the taskbar for 60 s | No ghost copies of the cat behind it |
| 2 | **Tray icon** | Look by the clock, and in the `^` overflow | Sharp cat face at 100 / 125 / 150 / 200 % scaling, light and dark taskbar |
| 3 | **One menu, two doors** | Left-click the tray icon; right-click the cat | Both show: version · Pause · Mute · Volume · Coat · Size · Display (two or more) · Hide during full-screen apps · Start with Windows · Quit |
| 4 | **Clicks pass through** | Click taskbar buttons and desktop icons *right next to and under* the cat | They work. Nothing is blocked anywhere on the strip |
| 5 | **The cat never steals focus** | Type in Notepad, double-click the cat, keep typing | Typing still lands in Notepad; the cat meows |
| 6 | **Resting pointer stays yours** | Rest the pointer on a button near the bottom of a window; let the cat walk under it; click without moving | The click hits the *button*, not the cat |
| 7 | **Pointing at the cat** | Nudge the pointer onto the cat, hold 1 s | Purr + ♥. Double-click → meow |
| 8 | **Eyes** | Move the pointer high up the screen | The cat looks up at it |
| 9 | **Pause** | Menu → Pause kitten; move around; right-click the sleeping cat | It sleeps and stays put; its menu offers Resume |
| 10 | **One cat only** | Double-click `Start Cursor Cat.bat` while it's running | No second cat — the running one waves "!" |
| 11 | **Quit** | Menu → Quit Cursor Cat | A goodbye wave, then it's gone (tray icon too) |
| 12 | **Display change** | Change scaling or resolution while it runs | Feet land back on the taskbar line; clicks still pass through |
| 13 | **Stacking** | Open Start, the notification centre, a borderless-fullscreen game | Note what the cat sits above; nothing gets blocked |
| 14 | **CPU** | Task Manager: 10 min idle, then 10 min of normal mouse work | Record both numbers here — the target is < 5 % |
| 15 | **Sound** | Meow and purr audible; Mute silences both | |
| 16 | **Cold start** | Fresh folder: `Start Cursor Cat.bat`; then `Add To Startup.bat` + log off/on + manual launch | One cat, no errors |
| 17 | **Start with Windows** | Turn it on in the menu, sign out and in; then turn it off and repeat | The cat starts the first time, not the second |
| 18 | **Size and display** | Try each size; with two displays, move the cat to the other, then unplug it | Feet stay on the taskbar line; the cat comes back to the main display |
| 19 | **Full screen** | Play a video full screen, then leave it; repeat with a game | The cat is gone within a second or two, and comes back after |
| 20 | **The .exe** | Run `Cursor-Cat-<version>.exe`; turn on Start with Windows; sign out and in | Starts without a setup step, both times |

Last run: _not yet run for v1.3_
