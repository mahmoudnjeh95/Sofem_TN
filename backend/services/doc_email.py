"""E-mail a document's PDF. One request body and one wording for every document type."""
from typing import Optional

from fastapi import HTTPException
from pydantic import BaseModel

from utils.email_utils import enqueue_email


class EmailRequest(BaseModel):
    to: str
    subject: Optional[str] = None
    message: Optional[str] = None


def send_document(db, data: EmailRequest, label: str, numero: str, pdf: bytes, company: str = "") -> dict:
    """Queued: sent by the background worker and retried if the mail server is down (failures: Admin > jobs)."""
    company = company or "SOFEM"
    subject = data.subject or f"{label} {numero} — {company}"
    body = data.message or f"Veuillez trouver ci-joint : {label} {numero}.\n\nCordialement,\n{company}"
    try:
        enqueue_email(db, to=data.to, subject=subject, body=body, pdf_bytes=pdf,
                      filename=f"{numero}.pdf", from_name=company)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, "to": data.to, "queued": True}
