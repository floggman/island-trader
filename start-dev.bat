@echo off
title Island Trader - Dev Server
echo Starte Island Trader im Entwicklungsmodus...
echo Die Seite oeffnet sich unter http://localhost:5173
cd /d "%~dp0"
start "" http://localhost:5174
npm.cmd run dev
pause
