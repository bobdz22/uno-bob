@echo off
title Uno Bob - online
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js from https://nodejs.org first. & pause & exit /b 1)
if not exist node_modules call npm install --omit=dev
node online.js
pause
