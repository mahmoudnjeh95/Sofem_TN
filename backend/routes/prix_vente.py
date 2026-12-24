"""POST /api/prix-vente/{source}/{ligne_id}: change a unit selling price (HT) at any stage. ADMIN and MANAGER only.

The rules are in routes/prix_vente_rules.py. ``/apercu`` runs the same change and rolls it back, to show what it does."""
from decimal import Decimal
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from auth import get_current_user, require_roles_decorator
from database import get_db, preview_rollback, transaction
from routes.prix_vente_rules import changer_prix

router = APIRouter(prefix="/api/prix-vente", tags=["prix-vente"])


class PrixChange(BaseModel):
    prix_unitaire_ht: Decimal = Field(gt=0, le=Decimal("9999999.999"))
    motif: Optional[str] = Field(None, max_length=500)
    # The price the user saw: refused when someone changed it meanwhile
    ancien_prix: Optional[Decimal] = None


def _json(v):
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, dict):
        return {k: _json(x) for k, x in v.items()}
    return [_json(x) for x in v] if isinstance(v, list) else v


Source = Literal["commande", "of", "bl", "facture"]
MANAGERS = [Depends(require_roles_decorator(["ADMIN", "MANAGER"]))]


@router.post("/{source}/{ligne_id}/apercu", dependencies=MANAGERS)
def preview_price(source: Source, ligne_id: int, data: PrixChange, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """What the change would do. Nothing is saved."""
    return _json(preview_rollback(db, lambda: changer_prix(
        db, source, ligne_id, data.prix_unitaire_ht, "Aperçu", user, request, data.ancien_prix)))


@router.post("/{source}/{ligne_id}", dependencies=MANAGERS)
def change_price(source: Source, ligne_id: int, data: PrixChange, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """``ligne_id``: the line of the order / delivery note / invoice, or the work order itself."""
    motif = (data.motif or "").strip()
    if len(motif) < 5:
        raise HTTPException(400, "Motif obligatoire (5 caractères minimum)")
    with transaction(db):
        return _json(changer_prix(db, source, ligne_id, data.prix_unitaire_ht, motif, user, request, data.ancien_prix))
