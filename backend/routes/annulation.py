"""Cancelling a document without losing what was written in its notes."""
from database import cancel_document, exe, q


def notes_avec_motif(notes, reason):
    """The notes of a cancelled document: its own notes, then the reason (the reason alone when it had none)."""
    old = (notes or "").strip()
    return f"{old}\nMotif d'annulation : {reason}" if old else reason


def cancel_keeping_notes(db, table: str, doc_id: int, reason: str) -> str:
    """database.cancel_document() puts the reason in `notes`, over the original text: put that text back."""
    row = q(db, f"SELECT notes FROM {table} WHERE id=%s", (doc_id,), fetch_one=True) or {}
    numero = cancel_document(db, table=table, doc_id=doc_id, reason=reason)
    exe(db, f"UPDATE {table} SET notes=%s WHERE id=%s", (notes_avec_motif(row.get("notes"), reason), doc_id))
    return numero
