"""SOFEM MES v6.0 — Email utility (SMTP)"""

import smtplib
import os
import logging
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.mime.base import MIMEBase
from email import encoders

logger = logging.getLogger("sofem-email")


def ensure_configured():
    """ValueError (message in French, shown to the user) when no SMTP account is configured."""
    if not os.getenv("SMTP_USER", "") or not os.getenv("SMTP_PASS", ""):
        raise ValueError(
            "Email non configure. Definissez SMTP_USER et SMTP_PASS "
            "dans les variables d'environnement Render."
        )


def enqueue_email(db, *, to: str, subject: str, body: str, pdf_bytes: bytes = None,
                  filename: str = "document.pdf", from_name: str = "SOFEM", user_id: int = None) -> int:
    """Queue an e-mail (sent by the background worker, retried when the mail server fails).
    Checks what can be known now (configuration, address) and raises ValueError so the user is told at once.
    Joins the caller's transaction: a rolled-back change never sends its mail."""
    import base64
    from jobs import enqueue
    ensure_configured()
    to = (to or "").strip()
    if "@" not in to or any(c in to for c in "\r\n,; "):
        raise ValueError("Adresse email invalide")
    payload = {"to": to, "subject": subject, "body": body, "filename": filename, "from_name": from_name}
    if pdf_bytes:
        payload["pdf_b64"] = base64.b64encode(pdf_bytes).decode("ascii")
    return enqueue(db, "email", payload, user_id=user_id)


def send_document_email(
    to: str,
    subject: str,
    body: str,
    pdf_bytes: bytes = None,
    filename: str = "document.pdf",
    from_name: str = "SOFEM",
):
    smtp_host = os.getenv("SMTP_HOST", "smtp.gmail.com")
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_user = os.getenv("SMTP_USER", "")
    smtp_pass = os.getenv("SMTP_PASS", "")
    ensure_configured()

    msg = MIMEMultipart()
    msg["From"]    = f"{from_name} <{smtp_user}>"
    msg["To"]      = to
    msg["Subject"] = subject
    msg.attach(MIMEText(body, "plain", "utf-8"))

    if pdf_bytes:
        part = MIMEBase("application", "pdf")
        part.set_payload(pdf_bytes)
        encoders.encode_base64(part)
        part.add_header("Content-Disposition", f'attachment; filename="{filename}"')
        msg.attach(part)

    with smtplib.SMTP(smtp_host, smtp_port, timeout=20) as server:
        server.ehlo()
        server.starttls()
        server.login(smtp_user, smtp_pass)
        server.sendmail(smtp_user, [to], msg.as_string())

    logger.info(f"Email envoye a {to}: {subject}")
