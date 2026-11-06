@echo off
title Island Trader - Webserver
echo Baue die Webseite und starte einen lokalen Webserver...
cd /d "%~dp0"
call npm.cmd run build
if errorlevel 1 (
  echo.
  echo Build fehlgeschlagen!
  pause
  exit /b 1
)
start "" http://localhost:4173
npm.cmd run preview
pause
