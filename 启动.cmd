@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 is required. Install it and reopen this file.
  pause
  exit /b 1
)
node -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1)"
if errorlevel 1 (
  echo This demo requires Node.js 24 or later.
  pause
  exit /b 1
)
node server.mjs
if errorlevel 1 (
  echo If the port is busy, set PORT to a free local port.
  pause
  exit /b 1
)
