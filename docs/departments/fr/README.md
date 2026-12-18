# Guides utilisateur SOFEM par département (français)

Guides pas à pas avec captures d'écran et mode d'emploi, un dossier par département. Chaque guide est un fichier Markdown (`README.md`) ; les captures sont partagées avec la version anglaise. Les PDF sont dans [`pdf/`](pdf/) ; ils ne sont pas versionnés : générez-les avec `node scripts/build_guide_pdfs.cjs` (pandoc et Playwright requis).

| Département | Guide | PDF | Contenu |
|---|---|---|---|
| **Accueil, Ma journée, Pilotage** | [home/](home/README.md) | [PDF](pdf/Accueil-et-Pilotage.pdf) | Tableau de bord, notifications, approbations, calendrier, monitoring, analyses, rapports |
| **Ventes** | [sales/](sales/README.md) | [PDF](pdf/Ventes.pdf) | Clients, devis, commandes, bons de livraison, tarification |
| **Production** | [production/](production/README.md) | [PDF](pdf/Production.pdf) | Ordres de fabrication, opérations, planification, machines, maintenance |
| **Qualité** | [quality/](quality/README.md) | [PDF](pdf/Qualite.pdf) | Contrôles, non-conformités, actions correctives |
| **Achats** | [purchasing/](purchasing/README.md) | [PDF](pdf/Achats.pdf) | MRP, demandes d'achat, demandes de prix, bons de commande, réceptions, fournisseurs |
| **Stock** | [stock/](stock/README.md) | [PDF](pdf/Stock.pdf) | Inventaire, disponibilité, matériaux, produits et nomenclatures, variantes, entrepôts, traçabilité des lots |
| **Finance** | [finance/](finance/README.md) | [PDF](pdf/Finance.pdf) | Plus de 40 cas : créances, dettes, trésorerie, charges, paie, comptabilité, fiscalité, clôture mensuelle |
| **Personnel** | [people/](people/README.md) | [PDF](pdf/Personnel.pdf) | Employés, opérateurs, identifiants, présence |
| **Atelier (opérateurs)** | [operator/](operator/README.md) | [PDF](pdf/Atelier-Operateurs.pdf) | L'écran opérateur : démarrer, mettre en pause, terminer, signaler un problème |
| **Administration** | [administration/](administration/README.md) | [PDF](pdf/Administration.pdf) | Utilisateurs, rôles, MFA, paramètres, modèles, types d'opérations, audit, exploitation |

**Tout en un seul fichier :** [SOFEM-Guide-Utilisateur.pdf](pdf/SOFEM-Guide-Utilisateur.pdf) (Finance incluse).

Version anglaise : [../README.md](../README.md).

## Comment les départements travaillent ensemble

```
Ventes ──► commande ──► Production ──► Qualité ──► livraison ──► facture ──► Finance (paiement, comptabilité, fiscalité)
                            │  ▲
        matières            ▼  │ stock
                      Achats ◄──► Stock
Personnel : employés et opérateurs ──► paie (Finance) et affectation du travail (Production)
Administration : utilisateurs, rôles, paramètres, audit pour tout ce qui précède
```

Les captures proviennent d'une base de démonstration avec des données fictives. L'interface est en français par défaut ; le sélecteur **FR / EN / عربي** de la page d'accueil (ou le menu de votre nom) change la langue. En arabe, l'interface passe de droite à gauche ; les montants, numéros de documents et téléphones restent en chiffres latins. Certains cas de la Finance (avoirs fournisseurs, chèques émis, soldes d'ouverture, prévisions de trésorerie) n'existent que dans l'ancienne interface `/admin` ; les guides le précisent le cas échéant.
