@echo off
rem ASCII only on purpose: Arabic is printed by the launcher (cmd can break on non-ASCII lines in .bat files).
chcp 65001 >nul 2>nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Install Node.js 22 LTS from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
node "%~dp0launcher.cjs"
pause
