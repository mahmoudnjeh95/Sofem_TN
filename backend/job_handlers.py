"""Handlers of the background jobs (see jobs.py). Importing this module registers them."""
import base64
import smtplib

from jobs import PermanentJobError, RetryLater, handler
from resilience import CircuitOpenError, get_breaker
from utils.email_utils import send_document_email

# The mail server will never accept these however often we retry.
_PERMANENT_SMTP = (smtplib.SMTPAuthenticationError, smtplib.SMTPRecipientsRefused, smtplib.SMTPSenderRefused,
                   smtplib.SMTPNotSupportedError)


SMTP_BREAKER = ("smtp", 3, 120)       # name, consecutive failures before opening, seconds before one probe


def _smtp_down(e: BaseException) -> bool:
    """The mail SERVER is the problem (unreachable, timed out, dropped us), not this particular message."""
    return isinstance(e, OSError) and not isinstance(e, _PERMANENT_SMTP)


@handler("email", scrub=("pdf_b64",))
def email_job(payload: dict, job: dict) -> dict:
    pdf = base64.b64decode(payload["pdf_b64"]) if payload.get("pdf_b64") else None
    breaker = get_breaker(*SMTP_BREAKER)
    try:
        # While the mail server is down the circuit is open: every queued mail would otherwise wait out its own
        # 20 s timeout, one after the other, in the single worker thread.
        breaker.call(lambda: send_document_email(
            to=payload["to"], subject=payload["subject"], body=payload.get("body") or "",
            pdf_bytes=pdf, filename=payload.get("filename") or "document.pdf",
            from_name=payload.get("from_name") or "SOFEM"), counts_as_failure=_smtp_down)
    except CircuitOpenError as e:                   # known to be down: wait, without using up an attempt
        raise RetryLater(e.retry_after + 5, f"serveur mail indisponible, nouvel essai dans {e.retry_after} s")
    except ValueError as e:                         # not configured / bad input
        raise PermanentJobError(str(e))
    except _PERMANENT_SMTP as e:
        raise PermanentJobError(f"{e.__class__.__name__}: {e}")
    return {"to": payload["to"]}
