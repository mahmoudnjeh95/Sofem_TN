"""
TEJ — monthly declaration of the withholding tax SOFEM made on its supplier payments, as the XML
file the DGI platform TEJ (teleservices / "Déclaration des certificats de retenue") imports.

    <DeclarationsRS VersionSchema="1.0">
      <Declarant> TypeIdentifiant, Identifiant, CategorieContribuable </Declarant>
      <ReferenceDeclaration> ActeDepot, AnneeDepot, MoisDepot </ReferenceDeclaration>
      <AjouterCertificats>
        <Certificat>                      one per withholding certificate (RS-…)
          <Beneficiaire> IdTaxpayer (MatriculeFiscal | AutreIdentifiantFiscal), Resident,
                         NometprenonOuRaisonsociale, Adresse, InfosContact </Beneficiaire>
          <DatePayement>dd/mm/yyyy</DatePayement>
          <Ref_certif_chez_declarant/>
          <ListeOperations><Operation IdTypeOperation="…"> AnneeFacturation, CNPC, P_Charge,
              MontantHT, TauxRS, TauxTVA, MontantTVA, MontantTTC, MontantRS, MontantNetServi
          </Operation></ListeOperations>
          <TotalPayement> TotalMontantHT … TotalMontantNetServi </TotalPayement>
        </Certificat>
      </AjouterCertificats>
    </DeclarationsRS>

Amounts are in millimes (integers). The operation code (IdTypeOperation, e.g. RS7_000001) comes
from TEJ's own list: it is set per nature of withholding in Paramètres › TEJ. The platform checks
the file on import and names any field it refuses.

Pure functions: the route (routes/tva.py) reads the data and the settings.
"""
from __future__ import annotations

import re
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional, Tuple
from xml.sax.saxutils import escape

# Paramètres keys of the operation code for each nature of withholding (fiscal.NATURES_RETENUE)
CODE_KEYS = {
    "ACHATS": "tej_code_achats",
    "HONORAIRES": "tej_code_honoraires",
    "LOYERS": "tej_code_loyers",
    "NON_RESIDENT": "tej_code_non_resident",
}

_PM = {"M", "E"}          # matricule category: personne morale / établissement secondaire


def millimes(v) -> int:
    return int((Decimal(str(v or 0)) * 1000).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def taux(v) -> str:
    """19 → '19', 1.5 → '1.5'."""
    d = Decimal(str(v or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP).normalize()
    return format(d, "f")


def ddmmyyyy(d) -> str:
    if isinstance(d, str):
        d = date.fromisoformat(d[:10])
    return d.strftime("%d/%m/%Y")


def _x(v, n: int = 200) -> str:
    return escape(str(v or "").strip()[:n])


def _opt(indent: str, tag: str, v, n: int = 200) -> str:
    v = str(v or "").strip()
    return f"{indent}<{tag}>{_x(v, n)}</{tag}>\n" if v else ""


def compact_mf(mf: Optional[str]) -> str:
    """'1234567A/A/M/000' → '1234567AAM000' (the 13-character form TTN and TEJ use)."""
    return re.sub(r"[\s/.\-]+", "", str(mf or "")).upper()


def categorie(mf: Optional[str]) -> str:
    """PM (company) or PP (person) from the matricule's category letter (3rd part)."""
    v = compact_mf(mf)
    if len(v) >= 10:
        return "PM" if v[9] in _PM else "PP"
    return "PM"


def is_tunisia(pays: Optional[str]) -> bool:
    return (pays or "Tunisie").strip().lower() in ("tunisie", "tunisia", "tn")


def check(rows: List[dict], cfg: dict) -> List[str]:
    """What prevents the export (in French, shown to the user); empty when the file can be built."""
    problems = []
    if len(compact_mf(cfg.get("societe_mf"))) < 8:
        problems.append("Matricule fiscal de la société manquant (Paramètres › Société)")
    for r in rows:
        who = f"{r.get('numero_certificat') or 'RS'} ({r.get('fournisseur_nom') or '?'})"
        key = CODE_KEYS.get(r.get("nature") or "ACHATS")
        if not key or not str(cfg.get(key) or "").strip():
            problems.append(f"{who} : code d'opération TEJ de la nature « {r.get('nature')} » non renseigné "
                            "(Paramètres › Déclaration TEJ)")
        if not compact_mf(r.get("matricule_fiscal")):
            problems.append(f"{who} : matricule fiscal du fournisseur manquant")
    return list(dict.fromkeys(problems))


def build(year: int, month: int, rows: List[dict], cfg: dict) -> Tuple[bytes, str]:
    """(XML bytes, file name). ``rows``: one per withholding line, with the supplier invoice's
    montant_ht / montant_tva / taux_tva_fa / date_facture and the supplier's identity."""
    mf = compact_mf(cfg.get("societe_mf"))
    out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',
           '<DeclarationsRS VersionSchema="1.0">\n',
           "  <Declarant>\n",
           f"    <TypeIdentifiant>{_x(cfg.get('tej_type_identifiant') or '1', 1)}</TypeIdentifiant>\n",
           f"    <Identifiant>{_x(mf, 20)}</Identifiant>\n",
           f"    <CategorieContribuable>{_x(cfg.get('tej_categorie_declarant') or categorie(mf), 2)}</CategorieContribuable>\n",
           "  </Declarant>\n",
           "  <ReferenceDeclaration>\n",
           f"    <ActeDepot>{_x(cfg.get('tej_acte_depot') or '0', 1)}</ActeDepot>\n",
           f"    <AnneeDepot>{int(year)}</AnneeDepot>\n",
           f"    <MoisDepot>{int(month):02d}</MoisDepot>\n",
           "  </ReferenceDeclaration>\n",
           "  <AjouterCertificats>\n"]
    cnpc = _x(cfg.get("tej_cnpc") or "0", 10)
    pcharge = _x(cfg.get("tej_p_charge") or "0", 10)
    for r in rows:
        smf = compact_mf(r.get("matricule_fiscal"))
        resident = is_tunisia(r.get("pays")) and r.get("nature") != "NON_RESIDENT"
        out.append("    <Certificat>\n      <Beneficiaire>\n        <IdTaxpayer>\n")
        if resident:
            out += ["          <MatriculeFiscal>\n",
                    "            <TypeIdentifiant>1</TypeIdentifiant>\n",
                    f"            <Identifiant>{_x(smf, 20)}</Identifiant>\n",
                    f"            <CategorieContribuable>{categorie(smf)}</CategorieContribuable>\n",
                    "          </MatriculeFiscal>\n"]
        else:
            out += ["          <AutreIdentifiantFiscal>\n",
                    "            <TypeIdentifiant>5</TypeIdentifiant>\n",
                    f"            <Identifiant>{_x(smf, 40)}</Identifiant>\n",
                    _opt("            ", "Pays", r.get("pays")),
                    "            <CategorieContribuable>PM</CategorieContribuable>\n",
                    "          </AutreIdentifiantFiscal>\n"]
        out.append("        </IdTaxpayer>\n")
        out.append(f"        <Resident>{'1' if resident else '0'}</Resident>\n")
        out.append(f"        <NometprenonOuRaisonsociale>{_x(r.get('fournisseur_nom'), 200)}</NometprenonOuRaisonsociale>\n")
        out.append(_opt("        ", "Adresse", ", ".join(x for x in (r.get("adresse"), r.get("ville")) if x)))
        if (r.get("email") or "").strip() or (r.get("telephone") or "").strip():
            out += ["        <InfosContact>\n", _opt("          ", "AdresseMail", r.get("email")),
                    _opt("          ", "NumTel", r.get("telephone"), 30), "        </InfosContact>\n"]
        out.append("      </Beneficiaire>\n")
        out.append(f"      <DatePayement>{ddmmyyyy(r['date_paiement'])}</DatePayement>\n")
        out.append(f"      <Ref_certif_chez_declarant>{_x(r.get('numero_certificat') or r['id'], 50)}</Ref_certif_chez_declarant>\n")

        # The invoice the withholding was made on: HT + TVA = TTC; net served = TTC − RS.
        ht = millimes(r.get("montant_ht"))
        tva = millimes(r.get("montant_tva"))
        if ht == 0 and tva == 0:            # invoice without breakdown: the base is the TTC
            ht = millimes(r.get("base"))
        ttc = ht + tva
        rs = millimes(r.get("montant"))
        net = ttc - rs
        taux_tva = r.get("taux_tva_fa")
        if taux_tva is None:
            taux_tva = (Decimal(tva) * 100 / Decimal(ht)) if ht else 0
        annee_fact = str(r.get("date_facture") or r["date_paiement"])[:4]
        code = str(cfg.get(CODE_KEYS.get(r.get("nature") or "ACHATS", ""), "") or "").strip()
        out += ["      <ListeOperations>\n",
                f'        <Operation IdTypeOperation="{_x(code, 30)}">\n',
                f"          <AnneeFacturation>{_x(annee_fact, 4)}</AnneeFacturation>\n",
                f"          <CNPC>{cnpc}</CNPC>\n",
                f"          <P_Charge>{pcharge}</P_Charge>\n",
                f"          <MontantHT>{ht}</MontantHT>\n",
                f"          <TauxRS>{taux(r.get('taux'))}</TauxRS>\n",
                f"          <TauxTVA>{taux(taux_tva)}</TauxTVA>\n",
                f"          <MontantTVA>{tva}</MontantTVA>\n",
                f"          <MontantTTC>{ttc}</MontantTTC>\n",
                f"          <MontantRS>{rs}</MontantRS>\n",
                f"          <MontantNetServi>{net}</MontantNetServi>\n",
                "        </Operation>\n",
                "      </ListeOperations>\n",
                "      <TotalPayement>\n",
                f"        <TotalMontantHT>{ht}</TotalMontantHT>\n",
                f"        <TotalMontantTVA>{tva}</TotalMontantTVA>\n",
                f"        <TotalMontantTTC>{ttc}</TotalMontantTTC>\n",
                f"        <TotalMontantRS>{rs}</TotalMontantRS>\n",
                f"        <TotalMontantNetServi>{net}</TotalMontantNetServi>\n",
                "      </TotalPayement>\n",
                "    </Certificat>\n"]
    out += ["  </AjouterCertificats>\n", "</DeclarationsRS>"]
    name = f"{mf or 'SOFEM'}-{int(year)}-{int(month):02d}-{_x(cfg.get('tej_acte_depot') or '0', 1)}.xml"
    return "".join(out).encode("utf-8"), name
