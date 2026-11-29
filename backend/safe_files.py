"""Safe handling of user-uploaded files (stored as base64 in the database).

Why this exists: the stored ``content_type`` was chosen by the uploader and used verbatim as the
response ``Content-Type``. A user who can upload could store ``text/html`` or ``image/svg+xml``
and have it execute in the application's origin when a manager opened it (stored XSS), and the
filename was put unescaped into ``Content-Disposition`` (quote / header injection).

Rules enforced here
- Upload: the declared type must be on an allow-list, and for PDFs / images the file's magic
  bytes must match what was declared (an HTML file labelled image/png is rejected).
- Download: the type is decided by sniffing the bytes, never by the stored value. Only PDF and
  PNG / JPEG / GIF / WebP may be shown inline; everything else is a forced download served as an
  opaque type. Always ``nosniff`` plus a sandboxing CSP, and the filename is sanitized.
"""
import re
from typing import Optional
from urllib.parse import quote

from fastapi import HTTPException
from fastapi.responses import Response

# Shown inline by the browser (safe: no scripting).
INLINE_TYPES = {
    "application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp",
}
# Accepted on upload but always served as a download.
DOWNLOAD_ONLY_TYPES = {
    "image/tiff", "text/plain", "text/csv", "application/zip",
    "application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}
ALLOWED_UPLOAD_TYPES = INLINE_TYPES | DOWNLOAD_ONLY_TYPES

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": "private, no-store",
}


def sniff_type(raw: bytes) -> Optional[str]:
    """Identify an inline-safe type from the file's leading bytes, or None."""
    head = raw[:16]
    if head.startswith(b"%PDF-"):
        return "application/pdf"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if head[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    return None


def clean_filename(name: Optional[str], default: str = "fichier") -> str:
    """Strip path parts, control characters and quotes; keep it short."""
    name = (name or "").replace("\\", "/").split("/")[-1]
    name = re.sub(r'[\x00-\x1f\x7f"<>|?*:;]', "_", name).strip(" .")
    return (name or default)[:150]


def _content_disposition(kind: str, filename: str) -> str:
    ascii_name = filename.encode("ascii", "replace").decode("ascii").replace("?", "_")
    return f"{kind}; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename)}"


def validate_upload(content_type: Optional[str], raw: bytes) -> str:
    """Raise HTTP 400 unless the declared type is allowed and (for PDF/images) matches the bytes.
    Returns the normalised content type to store."""
    ctype = (content_type or "").split(";")[0].strip().lower()
    if ctype not in ALLOWED_UPLOAD_TYPES:
        raise HTTPException(400, f"Type non autorisé: {content_type}")
    if ctype in INLINE_TYPES and sniff_type(raw) != ctype:
        raise HTTPException(400, "Le contenu du fichier ne correspond pas à son type déclaré")
    return ctype


def safe_file_response(raw: bytes, stored_type: Optional[str], filename: Optional[str],
                       download: bool = False) -> Response:
    """Build the response for a stored file. ``download=True`` forces a download even for PDFs/images."""
    name = clean_filename(filename)
    sniffed = sniff_type(raw)
    stored = (stored_type or "").split(";")[0].strip().lower()
    if sniffed and not download:
        return Response(content=raw, media_type=sniffed,
                        headers={**SECURITY_HEADERS, "Content-Disposition": _content_disposition("inline", name)})
    # Forced download. The stored type is only echoed when it is on the (non-scripting) allow-list.
    media = sniffed or (stored if stored in DOWNLOAD_ONLY_TYPES else "application/octet-stream")
    return Response(content=raw, media_type=media,
                    headers={**SECURITY_HEADERS, "Content-Disposition": _content_disposition("attachment", name)})
