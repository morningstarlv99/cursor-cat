@echo off
setlocal
set "SC=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Cursor Cat.lnk"
set "CCDIR=%~dp0"
rem Paths go through the environment so an apostrophe in a folder name can't break the command
powershell -NoProfile -Command "$ws=New-Object -ComObject WScript.Shell; $s=$ws.CreateShortcut($env:SC); $s.TargetPath=$env:CCDIR+'Start Cursor Cat.bat'; $s.WorkingDirectory=$env:CCDIR; $s.WindowStyle=7; try { $s.Save() } catch { exit 1 }"
if not errorlevel 1 (
  echo Done - Cursor Cat will start automatically when you log in.
  echo To undo: press Win+R, type shell:startup, delete "Cursor Cat".
) else (
  echo Could not create the startup shortcut.
)
pause
