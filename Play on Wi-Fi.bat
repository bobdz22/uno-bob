@echo off
title Uno Bob - home Wi-Fi
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js from https://nodejs.org first. & pause & exit /b 1)
if not exist node_modules call npm install --omit=dev
start "" http://localhost:3000
node server.js
pause
