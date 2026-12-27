@echo off
setlocal
cd /d "%~dp0"
title Cursor Cat launcher
set "ENGINE=45.8.2"

rem Node.js is only needed to download the engine; once the right one is here, just launch
call :ready
if not errorlevel 1 goto :launch

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is needed once to set up Cursor Cat. Trying automatic install...
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  if errorlevel 1 (
    echo.
    echo Automatic install failed. Please install Node.js LTS from https://nodejs.org
    echo then double-click this file again.
    pause
    exit /b 1
  )
  set "PATH=%PATH%;%ProgramFiles%\nodejs;%APPDATA%\npm"
)

rem --include=dev: electron is a devDependency; keep it even if npm is set to omit dev deps (NODE_ENV=production)
rem install.js: npm only fetches Electron's wrapper, this fetches the engine itself
echo First-time setup: downloading the kitten's engine ^(1-2 minutes^)...
call npm install --include=dev --no-audit --no-fund
if exist "node_modules\electron\install.js" node "node_modules\electron\install.js"
call :ready
if errorlevel 1 (
  echo Setup did not complete. Check your internet connection, and that Node.js is
  echo version 22.12 or newer ^(https://nodejs.org^), then try again.
  pause
  exit /b 1
)

:launch
start "" "node_modules\electron\dist\electron.exe" .
exit /b 0

rem succeeds when this version's engine and its one library are both in place
:ready
if not exist "node_modules\electron\dist\electron.exe" exit /b 1
if not exist "node_modules\koffi\package.json" exit /b 1
findstr /l /c:"%ENGINE%" "node_modules\electron\dist\version" >nul 2>nul
exit /b %errorlevel%
