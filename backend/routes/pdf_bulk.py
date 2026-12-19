"""Bulk print: several documents (quotes, orders, invoices, delivery notes) merged into ONE PDF.

Each document is produced by the very same handler as its single-document PDF route, with the
caller's own session, so every per-document rule (roles of that screen, stock vs OF delivery
notes, invoice templates...) applies unchanged. A caller who may not print one of the kinds
asked for gets a 403 for the whole request: nothing is silently left out of the stack.
"""
from __future__ import annotations

import io
from typing import List, Literal

import anyio
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from pypdf import PdfWriter

from auth import get_current_user
from database import get_db

router = APIRouter(prefix="/api/documents", tags=["documents"])

MAX_DOCS = 50

Kind = Literal["devis", "commande", "facture", "bl"]


class BulkItem(BaseModel):
    kind: Kind
    id: int


class BulkPdfRequest(BaseModel):
    items: List[BulkItem] = Field(..., min_length=1)
    avec_prix: bool = False          # delivery notes only


def _roles(kind: str):
    """Roles of the screen that shows this kind of document (same lists as its PDF route)."""
    if kind in ("devis", "commande"):
        from routes.devis import SALES_ROLES
        return SALES_ROLES
    if kind == "facture":
        from routes.factures_bl import FINANCE_ROLES
        return FINANCE_ROLES
    from routes.bl import BL_PDF_ROLES
    return BL_PDF_ROLES


def _label(item: BulkItem) -> str:
    return {"devis": "Devis", "commande": "Commande", "facture": "Facture", "bl": "BL"}[item.kind] + f" #{item.id}"


def _render(item: BulkItem, user: dict, db, avec_prix: bool):
    if item.kind == "devis":
        from routes.devis import get_devis_pdf
        return get_devis_pdf(item.id, user=user, db=db)
    if item.kind == "commande":
        from routes.devis import get_commande_pdf
        return get_commande_pdf(item.id, user=user, db=db)
    if item.kind == "facture":
        from routes.factures_bl import facture_pdf
        return facture_pdf(item.id, user=user, db=db)
    from routes.bl import print_bl
    return print_bl(item.id, avec_prix=1 if avec_prix else 0, user=user, db=db)


async def _drain(resp) -> bytes:
    return b"".join([chunk async for chunk in resp.body_iterator])


def _bytes_of(resp) -> bytes:
    body = getattr(resp, "body", None)
    if isinstance(body, (bytes, bytearray)) and body:
        return bytes(body)
    return anyio.from_thread.run(_drain, resp)   # we run in the sync-route worker thread


@router.post("/pdf-bulk")
def pdf_bulk(data: BulkPdfRequest, user=Depends(get_current_user), db=Depends(get_db)):
    if len(data.items) > MAX_DOCS:
        raise HTTPException(400, f"Au plus {MAX_DOCS} documents par impression groupée")
    role = (user or {}).get("role")
    # Every kind is checked before any rendering starts.
    for item in data.items:
        if role not in _roles(item.kind):
            raise HTTPException(403, f"Accès refusé à ce type de document ({_label(item)})")
    seen, items = set(), []
    for item in data.items:                       # a document ticked twice is printed once
        if (item.kind, item.id) not in seen:
            seen.add((item.kind, item.id))
            items.append(item)
    writer = PdfWriter()
    for item in items:
        try:
            resp = _render(item, user, db, data.avec_prix)
            writer.append(io.BytesIO(_bytes_of(resp)))
        except HTTPException as e:
            raise HTTPException(e.status_code, f"{_label(item)} : {e.detail}")
    out = io.BytesIO()
    writer.write(out)
    out.seek(0)
    return StreamingResponse(out, media_type="application/pdf",
                             headers={"Content-Disposition": 'inline; filename="documents.pdf"'})
