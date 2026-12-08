@echo off
rem Build the Windows installer. Run on a Windows PC with Node.js 22 installed.
rem Output: desktop-dist\ (installer .exe, latest.yml). Upload both to the update folder.
cd /d "%~dp0"
call npm install
if errorlevel 1 goto fail
call npm run dist
if errorlevel 1 goto fail
echo Done. See the desktop-dist folder.
pause
exit /b 0
:fail
echo Build failed.
pause
exit /b 1
