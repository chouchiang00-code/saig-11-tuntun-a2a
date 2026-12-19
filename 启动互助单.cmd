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
echo 请保留此窗口，看到角色码后打开下方实际显示的本机网址。
node server.mjs
if errorlevel 1 pause
endlocal
