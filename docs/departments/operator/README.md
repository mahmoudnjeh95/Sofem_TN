# Shop floor (operators): user guide

[← All departments](../README.md)

The **operator screen** is a simple, large-button page for the people who run the machines. It is opened at `/operator` (the operator has **no menu**: only this screen). It works on a phone, a tablet or a workshop PC.

**Who:** a user with the role **Opérateur**, **linked to an operator record** (see [People](../people/README.md#give-an-operator-a-login)). Managers, the Workshop chief and the Supervisor can also open it to see an operator's view.

> The screenshots come from a demo database; the screen is French by default. **FR / EN** at the top switches the language and the sun icon switches light and dark mode.

## What operators see and what they do not

- **They see only their own operations**: the ones assigned to them. An operation assigned to someone else is refused ("cette opération ne vous est pas assignée").
- **They never see prices, costs or customers' amounts.**
- They cannot change the plan; they start, pause and finish their work and report problems.

---

## 1. The home screen

![Operator screen: shift, counters, tasks to start, alerts, materials](images/01-operator-home.png)

| Area | Meaning |
|---|---|
| **Bonjour, name / Shift depuis hh:mm** | Your name and the running time of your shift. The shift starts at your **first sign-in of the day** |
| **Clock, FR/EN, theme** | Current time, language, light/dark |
| **Terminer mon shift** | Ends your day (clock out). A sign-out button is next to it |
| **En cours / À démarrer / Terminées / Avancement** | Counters of your operations, and the percentage done |
| **À démarrer (n)** | Your next operations: work order, product, priority, **due date**, **quantity**, the operation name and the **machine** |
| **Alertes** | Real-time alerts for you (late order, material problem, message from the chief) |
| **Matières de la tâche en cours** | The materials needed for your current task |

The screen **refreshes by itself every 30 seconds** ("Actualisation automatique toutes les 30 s"), or press **Actualiser**.

---

## 2. Do a task

1. Find your operation under **À démarrer**. The **sequence is respected**: an operation that must wait for the previous one is greyed with a padlock and the line **"Attend : Découpe laser"** (the name of the operation to finish first).
2. Press **Démarrer** on the first available one. The timer runs; the order moves to *En cours* if it was not already. If the **machine is in maintenance or out of service**, SOFEM refuses to start and tells you why.
3. Need an interruption? An operation in progress can be **paused** (pause time is counted apart) and resumed later.
4. When done, press **Terminer** and confirm the **final duration** if asked. The next operation of the order becomes available.
5. Your **Terminées** counter and **Avancement** go up. When every operation of the work order is finished, the chief can complete the order.

Materials are taken from stock when production starts (company setting), so you do not need to record them.

---

## 3. Report a problem

Press **Signaler un problème**. Choose what it is:

![Report a problem: breakdown, need help, request, non-conformity](images/03-operator-report-problem.png)

| Type | Use it for |
|---|---|
| **Panne / problème** | A breakdown or a blocking problem on a machine or the job |
| **Besoin d'aide** | You need someone to help |
| **Demande** | A request (material, tool, information) |
| **Non-conformité** | A quality defect (see [Quality](../quality/README.md)) |

Type a **message** and press **Envoyer**. The message is **recorded in the activity log** with your name, the machine and the work order, for the workshop team to see. A reported defect can then be followed in *Qualité*.

---

## 4. End of day

Press **Terminer mon shift**, then sign out. Your attendance (arrival, duration) is kept for the Workshop chief ([People guide](../people/README.md#3-attendance-shifts)).

---

## Common situations

| Situation | Explanation |
|---|---|
| "Votre compte n'est pas rattaché à un opérateur. Contactez votre chef d'atelier." | The account is not linked to an operator record. The Manager links it ([People](../people/README.md)) |
| No task shown ("Aucune opération en attente") | Nothing is assigned to you yet; ask the Workshop chief |
| A task is locked with "Attend : …" | The previous operation must start first |
| Cannot start: machine unavailable | The machine is under maintenance or broken; tell the chief |

[← All departments](../README.md)
