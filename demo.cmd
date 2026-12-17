@echo off
setlocal
cd /d "%~dp0"
if not exist web\dist\menu.webp (
  call npm.cmd --prefix web run build
  if errorlevel 1 goto failed
)
powershell.exe -NoProfile -File "%~dp0start-demo.ps1"
if errorlevel 1 goto failed
exit /b 0
:failed
echo Could not launch demo. Check Wi-Fi and ports 5173 and 5180.
pause
