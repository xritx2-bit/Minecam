@echo off
setlocal
cd /d "%~dp0"
node -e "process.exit(+process.versions.node.split('.')[0] < 20 ? 1 : 0)" >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 20 or newer from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)
if not exist "node_modules\.package-lock.json" (
  call npm ci
  if errorlevel 1 (
    echo Dependency installation failed. Check the npm error above.
    pause
    exit /b 1
  )
)
node server.mjs --open
if errorlevel 1 pause
