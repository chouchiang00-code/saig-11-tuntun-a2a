@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 请先安装 Node.js 24。
  pause
  exit /b 1
)
set "T02_TWO_REQUESTERS=1"
set "T02_DATA_DIR=%~dp0.runtime-dual"
set "T02_MODEL_MODE=off"
set "T02_POLICY_URL="
set "T02_MATCH_URL="
set "T02_CREDIT_URL="
set "PORT=8211"
echo 双发起人独立演示，使用本地规则。请保持窗口开启。
echo 进入 http://127.0.0.1:8211/ ，分别使用 A、AD 和 C 的角色码。
node server.mjs
if errorlevel 1 pause
endlocal
