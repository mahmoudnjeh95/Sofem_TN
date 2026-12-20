"""Handlers of the background jobs (see jobs.py). Importing this module registers them."""
import base64
import smtplib

from jobs import PermanentJobError, handler
from utils.email_utils import send_document_email

# The mail server will never accept these however often we retry.
_PERMANENT_SMTP = (smtplib.SMTPAuthenticationError, smtplib.SMTPRecipientsRefused, smtplib.SMTPSenderRefused,
                   smtplib.SMTPNotSupportedError)


@handler("email", scrub=("pdf_b64",))
def email_job(payload: dict, job: dict) -> dict:
    pdf = base64.b64decode(payload["pdf_b64"]) if payload.get("pdf_b64") else None
    try:
        send_document_email(to=payload["to"], subject=payload["subject"], body=payload.get("body") or "",
                            pdf_bytes=pdf, filename=payload.get("filename") or "document.pdf",
                            from_name=payload.get("from_name") or "SOFEM")
    except ValueError as e:                         # not configured / bad input
        raise PermanentJobError(str(e))
    except _PERMANENT_SMTP as e:
        raise PermanentJobError(f"{e.__class__.__name__}: {e}")
    return {"to": payload["to"]}
