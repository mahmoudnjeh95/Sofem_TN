# -*- mode: python ; coding: utf-8 -*-
# PyInstaller spec for SOFEM MES backend (server.exe)
# Run from repo root:  pyinstaller desktop/scripts/server.spec

import sys
from pathlib import Path

ROOT = Path(SPECPATH).parent.parent
BACKEND = ROOT / "backend"

a = Analysis(
    [str(BACKEND / "main.py")],
    pathex=[str(BACKEND)],
    binaries=[],
    datas=[
        (str(BACKEND / "static"),   "static"),
        (str(ROOT / "frontend"),    "frontend"),
        (str(BACKEND / "routes"),   "routes"),
    ],
    hiddenimports=[
        "psycopg2",
        "psycopg2.extensions",
        "psycopg2._psycopg",
        "passlib.handlers.bcrypt",
        "jose",
        "jose.jwt",
        "fastapi",
        "fastapi.middleware.cors",
        "uvicorn",
        "uvicorn.lifespan.on",
        "uvicorn.protocols.http.auto",
        "uvicorn.protocols.websockets.auto",
        "uvicorn.logging",
        "email.mime.text",
        "email.mime.multipart",
        "database_local",
        "database_postgres",
    ],
    hookspath=[],
    runtime_hooks=[],
    excludes=["tkinter", "test", "unittest"],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name="server",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,      # no console window — logs go to electron-log
    icon=str(ROOT / "desktop" / "electron" / "assets" / "icon.ico"),
    onefile=True,
)
