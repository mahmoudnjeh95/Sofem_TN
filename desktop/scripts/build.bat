@echo off
setlocal EnableDelayedExpansion

echo.
echo ================================================
echo   SOFEM MES v6.0 -- Build Desktop Installer
echo ================================================
echo.

:: ── Step 0 — check working directory ──────────────────────────
cd /d "%~dp0..\.."
if not exist "backend\main.py" (
    echo ERROR: Run this script from the repo root or desktop\scripts\
    exit /b 1
)

:: ── Step 1 — build FastAPI backend with PyInstaller ───────────
echo [1/4] Building server.exe with PyInstaller...
pip install pyinstaller --quiet
pyinstaller desktop\scripts\server.spec --distpath backend_dist --noconfirm --clean
if !ERRORLEVEL! NEQ 0 (
    echo ERROR: PyInstaller failed.
    exit /b 1
)
echo       server.exe built at backend_dist\server.exe
echo.

:: ── Step 2 — install Electron dependencies ────────────────────
echo [2/4] Installing Electron dependencies...
cd desktop\electron
call npm install --quiet
if !ERRORLEVEL! NEQ 0 (
    echo ERROR: npm install failed.
    exit /b 1
)
cd ..\..
echo.

:: ── Step 3 — copy assets placeholder if missing ────────────────
if not exist "desktop\electron\assets" mkdir "desktop\electron\assets"
if not exist "desktop\electron\assets\icon.ico" (
    echo WARNING: desktop\electron\assets\icon.ico not found.
    echo          Place your icon.ico there before building the final installer.
)

:: ── Step 4 — build Windows installer with electron-builder ─────
echo [3/4] Building Windows installer...
cd desktop\electron
call npx electron-builder --win --x64
if !ERRORLEVEL! NEQ 0 (
    echo ERROR: electron-builder failed.
    exit /b 1
)
cd ..\..
echo.

echo [4/4] Done!
echo.
echo Output: dist\SOFEM MES Setup*.exe
echo.
pause
