@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "node_modules\" (
  echo Run 1-package-install.bat first.
  pause
  exit /b 1
)
echo [KH Card] Starting dev server on port 5189...
echo http://localhost:5189
call npm run dev
pause