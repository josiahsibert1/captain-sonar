@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (echo Install Node.js LTS from https://nodejs.org/ & pause & exit /b 1)
if not exist node_modules call npm install
if errorlevel 1 (echo Installation failed & pause & exit /b 1)
node server.js
pause
