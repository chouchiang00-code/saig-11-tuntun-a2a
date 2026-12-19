@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 请先安装 Node.js 24，再运行启动文件。
  pause
  exit /b 1
)
if not defined PORT set "PORT=8011"
echo 请保留此窗口。看到角色码后，在浏览器打开 http://127.0.0.1:%PORT%/
node server.mjs
if errorlevel 1 pause
endlocal
