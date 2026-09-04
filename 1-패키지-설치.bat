@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo [KH Card] npm install...
call npm install
if errorlevel 1 (
  echo.
  echo Install failed. Check Node.js.
  pause
  exit /b 1
)
echo.
echo Done. Run 2-app-run.bat next.
pause