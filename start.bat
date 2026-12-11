@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0website\Alalamia-Express_website"
title Alalamia Express - Unified System

echo ==================================================
echo      Alalamia Express - Unified Local Server
echo ==================================================
echo.

if exist "%~dp0website\Alalamia-Express_website\.runtime\node24\node.exe" (
    set "PATH=%~dp0website\Alalamia-Express_website\.runtime\node24;%PATH%"
)

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js 24 is not found.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [INFO] Installing dependencies ^(first time only^)...
    call npm.cmd ci
    if errorlevel 1 (
        echo [ERROR] Failed to install dependencies.
        pause
        exit /b 1
    )
    echo.
)

echo Starting unified backend + Admin Dashboard + Restaurant Portal...
echo.
echo   Admin Dashboard   : http://127.0.0.1:5173
echo   Restaurant Portal : http://127.0.0.1:5174
echo   Unified API       : http://127.0.0.1:4170/api/health
echo.
echo   Flutter Emulator  : http://10.0.2.2:4170
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /i "IPv4"') do (
    for /f "tokens=* delims= " %%b in ("%%a") do echo   Flutter Phone WiFi: http://%%b:4170
)
echo.
echo   Demo Couriers     : omar / mariam / youssef / nour / karim (or R-101..R-105)
echo   Demo Password     : 123456
echo.
echo Press Ctrl+C to stop all services.
echo ==================================================
echo.

start "" /b cmd /c "timeout /t 4 /nobreak >nul & start http://127.0.0.1:5173 & start http://127.0.0.1:5174"

call npm.cmd run dev

echo.
echo Server stopped.
pause
