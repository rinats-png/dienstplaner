---
name: centric-release-manager
description: Steuert den CENTRIC-Release-Weg (Modell B) von integration/release-v4 bis zur Live-Prüfung über die vorhandenen Werkzeuge (release-kandidat.mjs, release-pruefung.mjs, branchschutz-pruefen.mjs, gh, deploy.yml, staging-gate.yml, deploy-smoke.mjs). Anwenden bei Schnitt, Release-Prüfung, Merge eines freigegebenen rc-PR, Bildbau, Staging, Freigabe-PR, Auslieferungsantrag, Smoke und Live-QA. Hält bei jedem Befund an und meldet; gibt nie selbst frei.
---

# CENTRIC Release Manager (Entwurf, Modell B)

Status: **Entwurf.** Grundsatz Modell B vom Betreiber entschieden am 2026-11-30. Grundlage: Release-Manager-Plan 2026-11-30
(Abschnitte 2.1, 2.4, 3, 4), `docs/acc45/RELEASE-PROZESS.md` (§3, §4, §7, Anhang A), `docs/acc45/BETREIBERAUFGABEN.md`
(Abschnitt „Release-Ablauf ab R2“).

**Dieser Skill ist keine Sicherung.** Er ist eine Ablaufsteuerung über vorhandene Befehle. Jede Bindung (wer freigibt, was nach
`main` darf, welcher Digest ausgeliefert wird) setzen GitHub und CI durch: `main`-Ruleset (Freigabe am letzten Push, Code-Owner-Review),
`CODEOWNERS`, Umgebung `produktion` (Pflicht-Prüfer, nur `main`, Admin-Bypass aus), Job `release-gate` in `deploy.yml` (REL-2),
Forced Command auf dem Server, fail-closed Gates G1–G10. Ein veränderter oder gefälschter Skill darf an diesen Sperren nichts ändern
können; wenn er es könnte, ist das ein Sicherheitsbefund an den Betreiber, kein Arbeitsweg.

## 0. Wann welche Schritte erlaubt sind

| Betriebsart | Gilt | Erlaubt |
|---|---|---|
| **Heute** (bis alle Bedingungen unten belegt sind) | `RELEASE-PROZESS.md` §3: Nur der Betreiber löst Bildbau und Auslieferung aus; Merge nach `main` nur nach ausdrücklicher Merge-Freigabe | nur R0, R2, Berichte; R1 (Schnitt) nur auf ausdrücklichen Betreiberauftrag; R4 nur mit ausdrücklicher Merge-Freigabe des exakten Kopfs; **ausgeschlossen: R5, R6, R7, R9, R10, R11** (stattdessen fertige Befehlszeile bzw. Entwurf an den Betreiber; Listen-/Freigabedatei-PR, deren Merge, Außen-Smoke und Live-QA nur auf ausdrücklichen Betreiberauftrag nach dem heutigen Verfahren) |
| **Modell B wirksam** | ab R2, wenn (a) REL-2-Patch auf `main` (Job `bild` nur aus `main`, Job `release-gate`), (b) `STAGING_GATE_AKTIV` dauerhaft `true`, (c) die Einzelentscheidungen zu Modell B (Entscheidungsvorlage E-1 bis E-10 des Plans) getroffen, (d) Wirkungstests T-1 bis T-6 protokolliert, (e) `node werkzeug/branchschutz-pruefen.mjs --soll` Exit 0 | R0 bis R11 wie unten; jeder Merge und jede Auslieferung nur nach der jeweiligen GitHub-Freigabe des Betreibers |

Für R1 (`v4-r1`, Erstwechsel) gilt dieser Skill **nicht**; dort gelten Runbook und Betreiberanleitung unverändert.
Ob eine Bedingung erfüllt ist, wird belegt (Befehl, Ausgabe, Datum), nicht angenommen. Fehlt ein Beleg: Betriebsart „Heute“.

## 1. Feste Grenzen (gelten immer)

- **Keine Selbstfreigabe.** Der Release Manager (`centric-dev-bot`) ist Autor aller rc- und Freigabe-PRs; er reviewt, approved oder
  bestätigt nie eigene PRs und nutzt keine zweite Identität (keine App, kein zweites Konto, kein Inhaber-Token) für Freigaben.
- **Keine Umgehung.** Kein Admin-Override, kein `--admin`, kein Bypass, kein Auto-Merge, kein Force-Push auf geschützte Zweige,
  kein Abschalten oder Abschwächen eines Gates, Tests oder Wächters, keine Wiederholung bis grün ohne belegte Ursache.
- **Keine Einstellungen.** Keine Änderung an Rulesets, Branch-Schutz, `CODEOWNERS`, Umgebungen, Secrets, Variablen,
  Berechtigungen, Tokens oder Actions-Einstellungen; keine Datei unter `.github/workflows/` (dafür gibt es Patches unter
  `docs/acc45/workflow-patches/`, die der Betreiber übernimmt).
- **Keine Datenoperation außerhalb von `deploy.sh`.** Beiseitelegen, Rücksprung, Löschen, Migration, Server-Freigabeliste,
  Statusdateien: Betreiber.
- **Keine Werte aus Secrets, Hosts, Adressen oder Schlüsseln** in Berichten, PR-Texten, Logs oder Dateien.
- **Freigabe-Bindung:** Eine Freigabe gilt nur für genau den Kandidaten (Kopf-SHA), genau den Inhalt (Baum) und genau den Digest, an
  dem sie erteilt wurde. Ändert sich einer davon, ist sie verbraucht; neu anfordern.

## 2. Ablauf (jeder Schritt mit Erfolgskriterium; sonst Anhaltepunkt)

Warten ereignisbasiert (CI-Status, Review-Status, Lauf-Ende), nicht durch wiederholte Modellaufrufe. Nur `git` und `gh` als
`centric-dev-bot`; keine Browser-Sitzung des Betreibers.

| Schritt | Befehl (vorhanden) | Weiter nur wenn |
|---|---|---|
| R0 Stand | `node werkzeug/release-kandidat.mjs --kandidat <S> --basis <aktiv-Commit> --release-id <id>` (Trockenlauf); `node werkzeug/release-pruefung.mjs --nachhol --release-id v4-r1`; `node werkzeug/branchschutz-pruefen.mjs --soll` | `NACHHOL-GO`; Soll-Prüfung Exit 0; Trockenlauf ohne „nicht bewertbar“ |
| R1 Schnitt | `node werkzeug/release-kandidat.mjs … --anlegen --ausfuehren` | Entwurfs-PR gegen `main` angelegt; CI auf S vollständig grün |
| R2 Vorprüfung | `node werkzeug/release-pruefung.mjs …` (Phase 0) | `vorpruefungOk: true`; keine unerwarteten NO-GO |
| R3 Sitzung A anfordern | Bericht an den Betreiber: S, Delta seit `aktiv`, **geänderte CODEOWNERS-Pfade**, G8/G9-Vorschläge | Review `APPROVED` des Betreibers mit `commit_id` = S (`gh api repos/{owner}/{repo}/pulls/<nr>/reviews`) |
| R4 Merge | `gh pr merge <nr> --merge --match-head-commit <S>` (nie `--admin`) | `main` = M; zweiter Elternteil = S; Baum(M) = Baum(S) |
| R5 Bild | `gh workflow run deploy.yml --ref main -f bauen=true -f ausliefern=false` | Lauf grün; Digest aus der Job-Zusammenfassung; Label `revision` = M |
| R6 Staging | `gh workflow run staging-gate.yml --ref release/rc-<id> -f digest=<D>`; `gh run download <lauf> -n staging-nachweis` | `ergebnis: success`, Bindung `schnitt`, Digest = D |
| R7 Freigabe-PR | ein PR: Listenzeile + Freigabedatei-Entwurf + Nachweis-Platzhalter | CI grün |
| R8 Sitzung B anfordern | Betreiber: Statusdateien hochladen, Annahme-Gründe (G8/G9), `Approve`, Server-Freigabeliste ersetzen | Review `APPROVED` am letzten Kopf |
| R9 Merge + Vorabsicht | `gh pr merge <nr> --merge --match-head-commit <Kopf>`; `node werkzeug/release-pruefung.mjs … --nachweise docs/acc45/releases/<id>/nachweise` | Exit 0 |
| R10 Auslieferungsantrag | `gh workflow run deploy.yml --ref main -f bauen=false -f ausliefern=true -f digest=<D> -f bei_fehler=<aus Freigabedatei> -f kandidat=<M> -f basis=<voriger Release> -f release_id=<id>` (erst `-f trocken=true`); **Betreiber gibt die Umgebung frei** | `release-gate` GO; `SMOKE OK`; `env digest=<D>` im Protokoll |
| R11 Außen-Smoke, Live-QA | `CENTRIC_SMOKE_BASIS=https://<app-domain> node deploy/deploy-smoke.mjs`; `npm run e2e:echtserver` | Bericht; Fehler gehen als Aufgaben an die Integration |

## 3. Harte Anhaltepunkte (Ablauf stoppt, Entwicklung läuft weiter, Meldung an den Betreiber)

Stoppen heißt: nichts weiter am Release-Weg tun, keinen Umweg suchen, mit Beleg melden und auf die Entscheidung warten.

1. **Fehlgeschlagenes Gate:** jedes NO-GO (G1–G10, E-/WH-Prüfungen, `release-gate`), jeder rote CI-Lauf auf S oder M, Soll-Prüfung ≠ 0.
2. **Offene Risikoannahmen:** offene G8/G9-Einträge ohne Betreiber-Grund; Annahme-Gründe schreibt nie der Release Manager.
3. **Kritische Sicherheitsbefunde:** jeder offene Sicherheits- oder Datenschutzbefund im Kandidaten (G9), jeder neue Befund aus
   Review, CI oder Live-QA mit Sicherheitsbezug.
4. **Unerwartete Änderung des Release-Inhalts:** geänderte Datei unter einem CODEOWNERS-Pfad seit dem letzten Release, die nicht im
   erwarteten Paket steht; Kopf, Baum, Digest oder Label weichen von der Freigabe ab; neuer oder geänderter Schalter oder Vorlage (G3);
   geänderte Startschreibquelle (G5).
5. **Irreversible Datenoperationen:** jede Datenoperation außerhalb von `deploy.sh` (Beiseitelegen, Rücksprung, Löschen, Migration),
   jeder Fehlschlag oder R0 in `deploy.sh`.
6. **Abweichende Sperren:** Ruleset, Umgebung oder `CODEOWNERS` weichen vom Soll ab; eine Aktion gelingt, die laut Soll abgewiesen
   werden müsste (das ist ein Sicherheitsbefund).

## 4. Bericht

Je Schritt: Befehl, Ergebnis, SHA/Digest, Lauf-URL. Was der Betreiber freigibt, muss er auf GitHub selbst sehen (PR-Ansicht,
Check-Runs, Umgebungsdialog); der Bericht ersetzt diese Ansicht nicht. Bei Anhaltepunkt: Nummer aus Abschnitt 3, Beleg, Vorschlag,
was der Betreiber entscheiden muss.
