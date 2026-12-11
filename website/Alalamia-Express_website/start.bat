@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0"
title Alalamia Express

echo ==========================================
echo        Alalamia Express Launcher
echo ==========================================
echo.

if exist "%~dp0.runtime\node24\node.exe" (
    set "PATH=%~dp0.runtime\node24;%PATH%"
)

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js 24 from https://nodejs.org/ and try again.
    echo.
    pause
    exit /b 1
)

for /f "tokens=1 delims=." %%v in ('node -v') do set "NODE_MAJOR=%%v"
set "NODE_MAJOR=%NODE_MAJOR:v=%"

if %NODE_MAJOR% LSS 24 (
    echo [ERROR] Node.js 24 or newer is required.
    for /f %%v in ('node -v') do echo Current version: %%v
    echo This project uses Node.js 24 features ^(native TypeScript and node:sqlite^).
    echo Please install Node.js 24 from https://nodejs.org/ and run start.bat again.
    echo.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [INFO] Installing dependencies ^(first time only^)...
    call npm.cmd ci
    if errorlevel 1 (
        echo.
        echo [ERROR] Failed to install dependencies.
        pause
        exit /b 1
    )
    echo.
)

echo Starting all services...
echo.
echo   Admin Dashboard   : http://127.0.0.1:5173
echo   Restaurant Portal : http://127.0.0.1:5174
echo   Flutter Emulator  : http://10.0.2.2:4170
echo   API Health        : http://127.0.0.1:4170/api/health
echo.
echo Press Ctrl+C to stop all services.
echo ==========================================
echo.

start "" /b cmd /c "timeout /t 4 /nobreak >nul & start http://127.0.0.1:5173"

call npm.cmd run dev

echo.
echo Server stopped.
pause
