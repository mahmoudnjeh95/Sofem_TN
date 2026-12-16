"""
Arabic text on SOFEM's PDF documents.

ReportLab draws glyphs left to right, one per character: Arabic needs its letters joined
(contextual forms, arabic_reshaper) and the line put in visual order (bidi). ``install()`` wraps
the canvas drawString / drawRightString / drawCentredString methods once, at import: any string
that contains Arabic is shaped, reordered and drawn with the Amiri font (SIL OFL, bundled in
static/fonts) at the current size; any other string is drawn exactly as before. So a customer
name, an address or a bilingual label typed in Arabic prints correctly on every document.
"""
from __future__ import annotations

import logging
import os
import re

from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as _canvas

logger = logging.getLogger("sofem-pdf")

_ARABIC = re.compile("[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]")
_FONTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static", "fonts")
AR_FONT, AR_FONT_BOLD = "Amiri", "Amiri-Bold"
_ready = None


def _register() -> bool:
    global _ready
    if _ready is None:
        try:
            pdfmetrics.registerFont(TTFont(AR_FONT, os.path.join(_FONTS, "Amiri-Regular.ttf")))
            pdfmetrics.registerFont(TTFont(AR_FONT_BOLD, os.path.join(_FONTS, "Amiri-Bold.ttf")))
            _ready = True
        except Exception as e:  # noqa: BLE001
            logger.warning(f"Arabic font unavailable: {e}")
            _ready = False
    return _ready


def has_arabic(text) -> bool:
    return bool(text) and isinstance(text, str) and bool(_ARABIC.search(text))


def shape(text: str) -> str:
    """Joined letters in visual (left-to-right drawing) order."""
    try:
        import arabic_reshaper
        try:
            from bidi import get_display
        except ImportError:  # python-bidi < 0.5
            from bidi.algorithm import get_display
        # Paragraph direction from the first strong letter: "Client : شركة…" stays left to right
        first = next((ch for ch in text if ch.isalpha()), "")
        return get_display(arabic_reshaper.reshape(text), base_dir="R" if has_arabic(first) else "L")
    except Exception as e:  # noqa: BLE001
        logger.warning(f"Arabic shaping unavailable: {e}")
        return text


def string_width(text: str, font: str, size: float) -> float:
    """Width of ``text`` as it will be drawn (Arabic strings with the Arabic font)."""
    if has_arabic(text) and _register():
        f = AR_FONT_BOLD if "Bold" in font else AR_FONT
        return pdfmetrics.stringWidth(shape(text), f, size)
    return pdfmetrics.stringWidth(text, font, size)


def _wrap(method):
    def draw(self, x, y, text, *args, **kwargs):
        if not has_arabic(text) or not _register():
            return method(self, x, y, text, *args, **kwargs)
        font, size = self._fontname, self._fontsize
        self.setFont(AR_FONT_BOLD if "Bold" in font else AR_FONT, size)
        try:
            return method(self, x, y, shape(text), *args, **kwargs)
        finally:
            self.setFont(font, size)
    draw._sofem_arabic = True
    return draw


def install():
    C = _canvas.Canvas
    for name in ("drawString", "drawRightString", "drawCentredString"):
        m = getattr(C, name)
        if not getattr(m, "_sofem_arabic", False):
            setattr(C, name, _wrap(m))


install()
