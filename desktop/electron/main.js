'use strict';

const { app, BrowserWindow, dialog, ipcMain, Menu, Tray, shell } = require('electron');
const path = require('path');
const { spawn, execSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const log = require('electron-log');
const Store = require('electron-store');

// ─── Config store (persists across launches) ──────────────────────────────────
const store = new Store({
  defaults: {
    pg_host:     'localhost',
    pg_port:     5432,
    pg_user:     'postgres',
    pg_password: 'sofem123',
    pg_database: 'sofem_mes',
    server_port: 8000,
    first_run:   true,
  }
});

// ─── Logging ──────────────────────────────────────────────────────────────────
log.transports.file.level = 'info';
log.transports.console.level = 'debug';
Object.assign(console, log.functions);

// ─── Globals ─────────────────────────────────────────────────────────────────
let mainWindow  = null;
let splashWin   = null;
let serverProc  = null;
let tray        = null;
const SERVER_PORT = store.get('server_port');
const SERVER_URL  = `http://localhost:${SERVER_PORT}`;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getServerExePath() {
  // In production: bundled in resources/backend/server.exe
  // In dev: look for ../../backend_dist/server.exe relative to main.js
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'backend', 'server.exe');
  }
  return path.join(__dirname, '..', '..', 'backend_dist', 'server.exe');
}

function buildDatabaseUrl() {
  const h  = store.get('pg_host');
  const p  = store.get('pg_port');
  const u  = store.get('pg_user');
  const pw = store.get('pg_password');
  const db = store.get('pg_database');
  return `postgresql://${u}:${encodeURIComponent(pw)}@${h}:${p}/${db}`;
}

async function waitForServer(maxAttempts = 60, intervalMs = 1000) {
  for (let i = 0; i < maxAttempts; i++) {
    const alive = await new Promise(resolve => {
      const req = http.get(`${SERVER_URL}/api/health`, res => {
        resolve(res.statusCode === 200);
        res.resume();
      });
      req.on('error', () => resolve(false));
      req.setTimeout(800, () => { req.destroy(); resolve(false); });
    });
    if (alive) return true;
    await new Promise(r => setTimeout(r, intervalMs));
    if (splashWin && !splashWin.isDestroyed()) {
      splashWin.webContents.send('progress', Math.round((i / maxAttempts) * 80));
    }
  }
  return false;
}

function startServer() {
  const exe = getServerExePath();
  if (!fs.existsSync(exe)) {
    dialog.showErrorBox(
      'Serveur introuvable',
      `server.exe introuvable :\n${exe}\n\nVeuillez réinstaller l'application.`
    );
    app.quit();
    return;
  }

  const env = {
    ...process.env,
    DATABASE_URL: buildDatabaseUrl(),
    PORT:         String(SERVER_PORT),
    DESKTOP_MODE: '1',
    SOFEM_LOCAL:  '1',
  };

  log.info(`Starting server: ${exe}`);
  serverProc = spawn(exe, [], { env, detached: false, stdio: 'pipe' });

  serverProc.stdout.on('data', d => log.info(`[server] ${d.toString().trim()}`));
  serverProc.stderr.on('data', d => log.warn(`[server] ${d.toString().trim()}`));
  serverProc.on('exit', (code, signal) => {
    log.warn(`Server exited: code=${code} signal=${signal}`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('server-down');
    }
  });
}

function stopServer() {
  if (serverProc) {
    try {
      if (process.platform === 'win32') {
        execSync(`taskkill /PID ${serverProc.pid} /T /F`, { stdio: 'ignore' });
      } else {
        serverProc.kill('SIGTERM');
      }
    } catch (_) {}
    serverProc = null;
  }
}

// ─── Windows ──────────────────────────────────────────────────────────────────

function createSplash() {
  splashWin = new BrowserWindow({
    width: 480,
    height: 320,
    frame: false,
    transparent: true,
    resizable: false,
    center: true,
    alwaysOnTop: true,
    webPreferences: { contextIsolation: true },
  });
  splashWin.loadFile(path.join(__dirname, 'splash.html'));
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: 'SOFEM MES',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: {
      preload:          path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration:  false,
      webSecurity:      true,
    },
  });

  // Remove default menu in production
  if (app.isPackaged) Menu.setApplicationMenu(null);

  mainWindow.once('ready-to-show', () => {
    if (splashWin && !splashWin.isDestroyed()) splashWin.close();
    splashWin = null;
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('close', (e) => {
    if (tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(SERVER_URL)) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.loadURL(SERVER_URL);
}

function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'tray.ico');
  if (!fs.existsSync(iconPath)) return;

  tray = new Tray(iconPath);
  const menu = Menu.buildFromTemplate([
    { label: 'Afficher SOFEM MES', click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { type: 'separator' },
    { label: 'Quitter',            click: () => { tray = null; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip('SOFEM MES');
  tray.on('double-click', () => { mainWindow?.show(); mainWindow?.focus(); });
}

// ─── IPC handlers ─────────────────────────────────────────────────────────────

ipcMain.handle('get-config', () => store.store);
ipcMain.handle('set-config', (_, data) => { store.set(data); return true; });
ipcMain.handle('get-server-url', () => SERVER_URL);
ipcMain.handle('restart-server', async () => {
  stopServer();
  await new Promise(r => setTimeout(r, 1500));
  startServer();
  return await waitForServer(30, 1000);
});

// ─── App lifecycle ────────────────────────────────────────────────────────────

app.whenReady().then(async () => {
  createSplash();
  createTray();

  // Start backend
  startServer();

  if (splashWin && !splashWin.isDestroyed()) {
    splashWin.webContents.send('status', 'Démarrage du serveur…');
  }

  const ok = await waitForServer(90, 1000);
  if (!ok) {
    dialog.showErrorBox(
      'Impossible de démarrer',
      'Le serveur SOFEM MES n\'a pas pu démarrer dans le délai imparti.\n\n' +
      'Vérifiez que PostgreSQL est bien installé et en cours d\'exécution.\n' +
      `Port attendu : ${SERVER_PORT}`
    );
    app.quit();
    return;
  }

  if (splashWin && !splashWin.isDestroyed()) {
    splashWin.webContents.send('progress', 100);
    splashWin.webContents.send('status', 'Prêt !');
    await new Promise(r => setTimeout(r, 400));
  }

  createMainWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
});

app.on('before-quit', () => {
  tray = null;
  stopServer();
});

// Prevent multiple instances
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}
