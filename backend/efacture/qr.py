"""
El Fatoora QR code ("CEV", cachet électronique visible) printed on an invoice TTN validated.

When TTN accepts a TEIF file it returns it signed, with a RefTtnVal block:

    <RefTtnVal>
      <ReferenceTTN refID="I-88">…</ReferenceTTN>
      <ReferenceDate>…</ReferenceDate>
      <ReferenceCEV>iVBORw0KGgo…</ReferenceCEV>      the QR code image, base64
    </RefTtnVal>

SOFEM keeps that file (factures.efacture_ttn_xml / avoirs.efacture_ttn_xml). The printed invoice
shows TTN's own QR image. When there is none (reference typed by hand after a portal upload, or an
answer without image), a QR code of the TTN reference is drawn instead, so the invoice still
carries a scannable reference.
"""
from __future__ import annotations

import base64
import io
import re
from typing import Optional

_CEV = re.compile(r"<(?:\w+:)?ReferenceCEV[^>]*>\s*([^<]+?)\s*</(?:\w+:)?ReferenceCEV>", re.S)
_DATE = re.compile(r"<(?:\w+:)?ReferenceDate[^>]*>(.*?)</(?:\w+:)?ReferenceDate>", re.S)
_MAGIC = (b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff", b"GIF8")


def cev_image(xml_ttn: Optional[str]) -> Optional[bytes]:
    """The QR image TTN put in the validated file, or None."""
    m = _CEV.search(xml_ttn or "")
    if not m:
        return None
    try:
        data = base64.b64decode(re.sub(r"\s+", "", m.group(1)), validate=False)
    except Exception:  # noqa: BLE001
        return None
    return data if data.startswith(_MAGIC) else None


def cev_text(xml_ttn: Optional[str]) -> Optional[str]:
    """ReferenceCEV when TTN sent the QR content as text rather than as an image."""
    m = _CEV.search(xml_ttn or "")
    if not m or cev_image(xml_ttn):
        return None
    v = m.group(1).strip()
    return v[:500] if v else None


def reference_date(xml_ttn: Optional[str]) -> str:
    m = _DATE.search(xml_ttn or "")
    return re.sub(r"<[^>]+>", "", m.group(1)).strip() if m else ""


def draw_ttn_qr(c, x: float, y: float, size: float, reference: Optional[str], xml_ttn: Optional[str],
                color=None) -> bool:
    """Draw the El Fatoora block with its bottom-left corner at (x, y): QR code of ``size``
    points and the TTN reference under it. False (nothing drawn) when the invoice has no TTN
    reference yet."""
    from reportlab.lib import colors
    from reportlab.lib.utils import ImageReader
    reference = (reference or "").strip()
    img = cev_image(xml_ttn)
    if not reference and img is None:
        return False
    label_h = 16
    if img is not None:
        try:
            c.drawImage(ImageReader(io.BytesIO(img)), x, y + label_h, size, size, preserveAspectRatio=True, mask="auto")
        except Exception:  # noqa: BLE001
            img = None
    if img is None:
        from reportlab.graphics import renderPDF
        from reportlab.graphics.barcode.qr import QrCodeWidget
        from reportlab.graphics.shapes import Drawing
        w = QrCodeWidget(cev_text(xml_ttn) or reference, barWidth=size, barHeight=size, barBorder=0)
        d = Drawing(size, size)
        d.add(w)
        renderPDF.draw(d, c, x, y + label_h)
    c.setFillColor(color or colors.HexColor("#6B7280"))
    c.setFont("Helvetica-Bold", 6.5)
    c.drawString(x, y + 9, "El Fatoora")
    if reference:
        c.setFont("Helvetica", 6.5)
        c.drawString(x, y + 2, f"Réf. TTN : {reference}"[:48])
    return True
