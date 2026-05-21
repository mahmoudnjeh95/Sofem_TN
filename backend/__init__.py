"""SOFEM MES backend package.

This small shim keeps the existing module layout working when the app is
imported from the repo root as `backend.main`.
"""

from __future__ import annotations

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
BACKEND_DIR_STR = str(BACKEND_DIR)

if BACKEND_DIR_STR not in sys.path:
    sys.path.insert(0, BACKEND_DIR_STR)
