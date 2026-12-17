# Atelier (opérateurs) : guide utilisateur

[← Tous les départements](../README.md)

L'**écran opérateur** est une page simple à gros boutons pour les personnes qui conduisent les machines. Il s'ouvre à `/operator` (l'opérateur n'a **aucun menu** : uniquement cet écran). Il fonctionne sur un téléphone, une tablette ou un PC d'atelier.

**Qui :** un utilisateur avec le rôle **Opérateur**, **lié à une fiche opérateur** (voir [Personnel](../people/README.md)). Les Responsables, le Chef d'atelier et le Superviseur peuvent aussi l'ouvrir pour voir la vue d'un opérateur.

> Les captures proviennent d'une base de démonstration ; l'écran est en français par défaut. **FR / EN** en haut change la langue et l'icône soleil bascule entre mode clair et sombre.

## Ce que voient les opérateurs, et ce qu'ils ne voient pas

- **Ils ne voient que leurs propres opérations** : celles qui leur sont affectées. Une opération affectée à quelqu'un d'autre est refusée (« cette opération ne vous est pas assignée »).
- **Ils ne voient jamais les prix, les coûts ni les montants des clients.**
- Ils ne peuvent pas changer le planning ; ils démarrent, mettent en pause et terminent leur travail et signalent les problèmes.

---

## 1. L'écran d'accueil

![Écran opérateur : équipe, compteurs, tâches à démarrer, alertes, matières](../../operator/images/01-operator-home.png)

| Zone | Signification |
|---|---|
| **Bonjour, nom / Shift depuis hh:mm** | Votre nom et la durée de votre équipe. L'équipe démarre à votre **première connexion du jour** |
| **Horloge, FR/EN, thème** | Heure actuelle, langue, clair/sombre |
| **Terminer mon shift** | Termine votre journée (pointage de sortie). Un bouton de déconnexion est à côté |
| **En cours / À démarrer / Terminées / Avancement** | Compteurs de vos opérations et pourcentage réalisé |
| **À démarrer (n)** | Vos prochaines opérations : ordre de fabrication, produit, priorité, **échéance**, **quantité**, nom de l'opération et **machine** |
| **Alertes** | Alertes en temps réel pour vous (ordre en retard, problème de matière, message du chef) |
| **Matières de la tâche en cours** | Les matières nécessaires à votre tâche en cours |

L'écran **s'actualise tout seul toutes les 30 secondes** (« Actualisation automatique toutes les 30 s »), ou appuyez sur **Actualiser**.

---

## 2. Faire une tâche

1. Trouvez votre opération sous **À démarrer**. **La séquence est respectée** : une opération qui doit attendre la précédente est grisée avec un cadenas et la ligne **« Attend : Découpe laser »** (le nom de l'opération à terminer d'abord).
2. Appuyez sur **Démarrer** sur la première disponible. Le chronomètre tourne ; l'ordre passe *En cours* s'il ne l'était pas. Si la **machine est en maintenance ou hors service**, SOFEM refuse de démarrer et vous dit pourquoi.
3. Besoin d'une interruption ? Une opération en cours peut être **mise en pause** (le temps de pause est compté à part) puis reprise plus tard.
4. Une fois terminé, appuyez sur **Terminer** et confirmez la **durée finale** si on vous la demande. L'opération suivante de l'ordre devient disponible.
5. Votre compteur **Terminées** et l'**Avancement** augmentent. Quand toutes les opérations de l'ordre sont terminées, le chef peut clôturer l'ordre.

Les matières sont prélevées en stock au démarrage de la production (paramètre de la société) : vous n'avez pas à les saisir.

---

## 3. Signaler un problème

Appuyez sur **Signaler un problème**. Choisissez de quoi il s'agit :

![Signaler un problème : panne, besoin d'aide, demande, non-conformité](../../operator/images/03-operator-report-problem.png)

| Type | À utiliser pour |
|---|---|
| **Panne / problème** | Une panne ou un problème bloquant sur une machine ou le travail |
| **Besoin d'aide** | Vous avez besoin que quelqu'un vous aide |
| **Demande** | Une demande (matière, outil, information) |
| **Non-conformité** | Un défaut de qualité (voir [Qualité](../quality/README.md)) |

Saisissez un **message** et appuyez sur **Envoyer**. Le message est **enregistré dans le journal d'activité** avec votre nom, la machine et l'ordre de fabrication, pour que l'équipe d'atelier le voie. Un défaut signalé peut ensuite être suivi dans *Qualité*.

---

## 4. Fin de journée

Appuyez sur **Terminer mon shift**, puis déconnectez-vous. Votre présence (arrivée, durée) est conservée pour le Chef d'atelier ([guide Personnel](../people/README.md)).

---

## Situations courantes

| Situation | Explication |
|---|---|
| « Votre compte n'est pas rattaché à un opérateur. Contactez votre chef d'atelier. » | Le compte n'est pas lié à une fiche opérateur. Le Responsable le lie ([Personnel](../people/README.md)) |
| Aucune tâche affichée (« Aucune opération en attente ») | Rien ne vous est encore affecté ; demandez au Chef d'atelier |
| Une tâche est verrouillée avec « Attend : … » | L'opération précédente doit d'abord démarrer |
| Démarrage impossible : machine indisponible | La machine est en maintenance ou en panne ; prévenez le chef |

[← Tous les départements](../README.md)
