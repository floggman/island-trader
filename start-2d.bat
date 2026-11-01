@echo off
title Island Trader 2D - Dev Server
echo Starte Island Trader 2D (ohne Three.js)...
echo Die Seite oeffnet sich unter http://localhost:5173/2d/
cd /d "%~dp0"
start "" http://localhost:5173/2d/
npm.cmd run dev
pause
