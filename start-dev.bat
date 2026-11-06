@echo off
title Island Trader - Dev Server
echo Starte Island Trader im Entwicklungsmodus...
cd /d "%~dp0"
start "" http://localhost:5173
npm.cmd run dev
pause
