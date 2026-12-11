# Betreiberaufgaben (konsolidierte Liste)

Stand 2026-11-29 (Nachführung der bereits erledigten Betreiberhandlungen; Betreiberbefehl 2026-11-29) · Basis `integration/release-v4` (fe1e28de) · Art: reine Dokumentation. Diese Liste gibt nichts frei, ändert keinen
Code, keinen Workflow und keinen Status. Sie ersetzt die Einzelverweise in den Quellen nicht, sondern bündelt sie.
Jede Handlung nennt ihre Fundstelle (`Datei:Abschnitt`). Was in den Quellen nicht eindeutig steht, ist als **unklar** gekennzeichnet.
Hosts, Adressen, Schlüssel und Kontaktdaten stehen bewusst nicht in diesem Dokument.

## Klassen

| Klasse | Bedeutung |
|---|---|
| B | einmalige Mitwirkung des Betreibers (Einrichtung, Handlung am System, Entscheidung festhalten) |
| C | ausdrückliche Produktionsfreigabe (Merge nach `main`, Bildbau, Freigabedatei, Auslieferung, produktive Aktivierung) |
| D | externe fachliche oder rechtliche Prüfung (Kanzlei, Datenschutz, Mitbestimmung, Sicherheitsanbieter) |

Klasse A (autonom) steht nicht in der Liste, siehe Fußzeile.

## Betreiberentscheidungen 2026-11-29 (2)

Zweiter Entscheidungsblock des 2026-11-29 (Betreiberbefehl). Er ergänzt den ersten Block
(`ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md`, Abschnitt „ENTSCHIEDEN 2026-11-29“) und gilt sinngemäß wie folgt:

1. Der Hauptagent arbeitet dauerhaft im Modus Medium. Keine weiteren Meta-Analysen und keine Spar-Werkzeuge ohne konkreten Bedarf.
2. Ein kontrollierter Sitzungswechsel des Hauptagenten ist genehmigt: vorher eine Übergabe, nur zu einem übergabefesten Zeitpunkt,
   keine Gesprächshistorie wird übertragen.
3. User-Skills werden nach Relevanz klassifiziert und nur reversibel aus dem CENTRIC-Kontext genommen; für den Betreiber entsteht eine
   Connectorliste. Andere Kontoeinstellungen werden nicht geändert.
4. Die kontrollierte Bereinigung nachweislich verwaister Git-Worktrees ist genehmigt: kein Force, kein `git clean`, Zweifelsfälle bleiben.
5. B-4 (Planer-Berechnung) ist als ausgelagerte Architektur genehmigt: Worker, begrenzte Warteschlange, Mandantenlimits, Fairness,
   Deduplizierung, Fortschritt, Abbruch, Laufzeit- und Speichergrenzen, Umgang mit veralteten Grundlagen, Neuprüfung vor der Übernahme,
   keine Rechteumgehung, Verhalten bei Worker-Ausfall; kein Redis und kein Kubernetes ohne Not. **Die endgültigen Kapazitätsgrenzen
   erst nach einer Messung auf produktionsnaher Umgebung: FREIGABE OFFEN.** Der Planer war damit zunächst AUS (`PLANER_AN`). Nachtrag 2026-11-30: Mit dem
   Betreiberauftrag 29./30.11. (erster IONOS-Testrelease, synthetische Testbetriebe) ist `PLANER_AN = true` (ebenso `PLANER_AGGREGATE_AN`); die Kapazitätsfreigabe bleibt offen.
6. Die Sicherheitsprioritäten laufen weiter. Die fachlich-rechtliche Freigabe belegter Arbeitszeit-Ausnahmen erfolgt separat.
   Eine unbelegte Ruhezeitverkürzung ist nie zulässig.
7. Es gibt einen eigenständigen Release-Arbeitsstrang mit den Aufgabenklassen A (autonom), B (einmalige Mitwirkung),
   C (Produktionsfreigabe), D (extern fachlich-rechtlich). Keine Gate-Umgehung, keine pauschale P0/P1-Ausnahme, kein ungeprüfter Merge
   nach `main`, kein Deployment ohne Freigabe.
8. Es gibt eine einzige konsolidierte Betreiberliste (dieses Dokument). Die Entscheidungen zu PR #634 (E-3, E-5, rechtliche Fragen) stehen im Abschnitt „Entschieden 2026-11-29 (PR #634)“; die verbleibenden externen Fragen im Abschnitt danach. Ursprünglich standen sie mit
   Optionen und Empfehlung (inzwischen entschieden, siehe oben).
9. Unabhängige Arbeiten werden nicht künstlich serialisiert.

Hinweis zur Belegbarkeit: Die Punkte 1 bis 4 und 7 bis 9 sind Prozess- und Arbeitsregeln des Betreibers; sie haben im Repository keine
weitere Fundstelle als diesen Abschnitt. Punkt 5 und 6 ergänzen `MESSUNG-LAST-PLANER.md` (Entscheidungsblock) und
`KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` (Abschnitt 0).

## Bereits entschieden (wird hier nicht erneut gefragt)

Quelle: `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md`, Abschnitt „ENTSCHIEDEN 2026-11-29“, Nr. 1 bis 9; Statushinweise in
`KONZEPT-KLEINGRUPPEN.md` (Abschnitt 0) und `KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` (Abschnitt 0).
Die Entscheidungen vom 2026-11-29 zu PR #634 stehen im Abschnitt „Entschieden 2026-11-29 (PR #634)“ weiter unten.

- Option C (Entwurf getrennt vom veröffentlichten Plan), E-1. Sofortänderungen weiter möglich, als neue Version mit gezielter
  Benachrichtigung, E-2 (Texte und Einzelheiten 5.3 offen). Migration je Betrieb nur nach ausdrücklicher Bestätigung, mit und ohne
  Planfreigabe, E-3 (Verfahren) und E-4. WP-23 wiedergeöffnet, E-6. Persönliche Benutzerkennung als Grundsatz, E-5 (Grundsatz).
- Kleingruppen: Mindestgröße k = 5 verbindlich; Differenzbildung, wiederholte Abfragen, Filterkombinationen und indirekte
  Identifizierbarkeit sind zu berücksichtigen; keine pauschalen neuen personenbezogenen Einsichten.
- Sicherheitsprioritäten (Reihenfolge) nach Nr. 8; Änderungen mit rechtlichen oder erheblichen betrieblichen Auswirkungen brauchen
  vor der Produktivaktivierung eine gesonderte fachliche Prüfung.
- `PLANER_AN` und `PLANER_AGGREGATE_AN` sind seit dem Betreiberauftrag 29./30.11.2026 im Code AN (Nachtrag 2026-11-30); die Architekturgenehmigung ist keine Produktionsfreigabe, die Kapazitätsfreigabe bleibt offen.

## Übersicht, nach Blockadewirkung geordnet

Stufe 1 blockiert den Erstwechsel `v4-r1` (Release-Gates G1 bis G10). Stufe 2 blockiert den Livegang mit echten Nutzern. Stufe 3 blockiert
die Produktivaktivierung neuer Funktionen. Stufe 4 sind Workflow-Patches, die der Betreiber bündelt (kein Gate, aber CI-Lücken).

| Nr | Kl. | Handlung | Stufe | Status (2026-11-29) |
|---|---|---|---|---|
| H-01 | B | Branch-Schutz und Code-Owner-Review (F9) | 1 | TEILWEISE ERLEDIGT |
| H-02 | B | Schreib-Deploy-Key klären (B-4/O-5) | 1 | ERLEDIGT, FORMALER NACHWEIS FEHLT |
| H-03 | B | Speicherziel für Sicherung außer Haus (B-7) | 1 | NICHT ERFORDERLICH |
| H-04 | B | Sicherung außer Haus einrichten und laufen lassen | 1 | ERLEDIGT, AKTUALITÄTSPRÜFUNG NÖTIG |
| H-05 | B | Restore-Probe | 1 | ERLEDIGT, FORMALER NACHWEIS FEHLT |
| H-06 | B | Probe K0–K11 auf einer Kopie (B-8/B-11, O-4) | 1 | TATSÄCHLICH OFFEN |
| H-07 | B | Widerrufbuch-Sicherung und -Probe (BE-3), Erstwechsel-Ausnahme | 1 | TATSÄCHLICH OFFEN |
| H-08 | B | Workflow-Patches GATE-EW3 und RST-5 übernehmen | 1 | TATSÄCHLICH OFFEN |
| H-09 | B | Variable `STAGING_GATE_AKTIV=true` setzen | 1 | TATSÄCHLICH OFFEN |
| H-10 | B | Staging-Lauf am Kandidaten-Digest (Migrationsprobe, G5) | 1 | TATSÄCHLICH OFFEN |
| H-11 | B | Rückweg-Entscheidungen O-1/O-2 (G7) | 1 | TATSÄCHLICH OFFEN |
| H-12 | B | Umgebung `produktion` mit Freigabeschutz (B-3) | 1 | ERLEDIGT UND BELEGT |
| H-13 | C | G8/G9: Fertigstellung oder einzeln begründete Annahmen | 1 | TATSÄCHLICH OFFEN |
| H-14 | C | Merge des Kandidaten nach `main` (B-9) | 1 | TATSÄCHLICH OFFEN |
| H-15 | C | Bildbau auslösen (`deploy.yml`) | 1 | TATSÄCHLICH OFFEN |
| H-16 | C | Vorlagen-Hashes quittieren und Listen-PR mergen (G3, G4, G10) | 1 | TATSÄCHLICH OFFEN |
| H-17 | C | Freigabedatei `v4-r1.freigabe.json` committen, Migration freigeben (G5, G10) | 1 | TATSÄCHLICH OFFEN |
| H-18 | B | VPS vorbereiten, Deploy-Schlüssel, Variablen und Secrets (B-5) | 1 | TEILWEISE ERLEDIGT (berichtigt 2026-11-30: GitHub-Teil belegt, Server-Teil offen) |
| H-19 | C | Auslieferung auslösen | 1 | TATSÄCHLICH OFFEN |
| H-20 | C | Live-Abnahme, 24-h-Beobachtung, Rückweg-Entscheidung | 1 | TATSÄCHLICH OFFEN |
| H-21 | B | Monitoring und externe Alarmierung (E-8) | 2 | TATSÄCHLICH OFFEN |
| H-22 | B | Mail und Push (E-9) | 2 | TEILWEISE ERLEDIGT |
| H-23 | B | Dienstleisterverträge und AV-Verträge (E-32) | 2 | TEILWEISE ERLEDIGT |
| H-24 | D | Rechtstexte final (E-18) | 2 | TATSÄCHLICH OFFEN |
| H-25 | D | Arbeits- und datenschutzrechtliche Gesamtprüfung (E-30) | 2 | TATSÄCHLICH OFFEN |
| H-26 | D | Externe Sicherheitsprüfung / Pentest (E-17) | 2 | TATSÄCHLICH OFFEN |
| H-27 | D | Monatsabschluss-Korrekturrevisionen, lohn-/buchhalterische Anforderungen (E-29) | 2 | TATSÄCHLICH OFFEN |
| H-28 | B | Pilotvertrag, Mitbestimmung im Pilotbetrieb (E-31, E-19, E-24) | 2 | TATSÄCHLICH OFFEN |
| H-29 | B | Geräte- und Sichtabnahme (E-2 bis E-6, V4-4) | 2 | TATSÄCHLICH OFFEN |
| H-30 | D | Rechtsprüfung Arbeitszeit-Ausnahmen (R-1 bis R-10) | 3 | TATSÄCHLICH OFFEN |
| H-31 | D | Datenschutz und Mitbestimmung Kleingruppen (Q-2 bis Q-4) | 3 | TATSÄCHLICH OFFEN |
| H-32 | D | Mitbestimmung, KI-VO und DSFA für Entwurfsmodell und Intelligence | 3 | TATSÄCHLICH OFFEN |
| H-33 | C | Produktive Aktivierung neuer Funktionen (`PLANER_AN`, Entwurfsmodell, Migration) | 3 | TATSÄCHLICH OFFEN |
| H-34 | B | Workflow-Patches in `pruefung.yml` (K4, RST-5, E2E-Fehlerkontext) | 4 | TATSÄCHLICH OFFEN |
| H-35 | B | Weitere Workflow-Patches (Website W3b, RST-3) | 4 | TATSÄCHLICH OFFEN |
| H-36 | B | Workflow-Härtung `deploy.yml` (REL-2, Anhang A) | 4 | TATSÄCHLICH OFFEN |

Zahl der Handlungen: B 21, C 8, D 7, zusammen 36.

Reihenfolge der Vollauslieferung auf dem bestehenden Server (V-0 bis V-12, je Schritt Aktion, Ort, Wert, Voraussetzung, Erfolg, Freischaltung, Rückweg, mit Verweis auf H-nn): Abschnitt „Vollauslieferung (Stand 2026-11-29 abends)“ weiter unten. Er ist keine zweite Liste.

Status je Handlung (Stand 2026-11-29, H-18 berichtigt 2026-11-30; ein Status je Handlung; Beleg jeweils in der Zeile „Status“ der Handlung): ERLEDIGT UND BELEGT 1 (H-12) · ERLEDIGT, AKTUALITÄTSPRÜFUNG NÖTIG 1 (H-04) · ERLEDIGT, FORMALER NACHWEIS FEHLT 2 (H-02, H-05) · TEILWEISE ERLEDIGT 4 (H-01, H-18, H-22, H-23) · TATSÄCHLICH OFFEN 27 (H-06 bis H-11, H-13 bis H-17, H-19 bis H-21, H-24 bis H-36) · NICHT ERFORDERLICH 1 (H-03). Summe 36. Unterschieden wird zwischen fehlender Einrichtung, fehlendem Nachweis und fehlender Aktualitätsprüfung; bereits Eingerichtetes wird nicht neu geplant. Die bereinigte Kurzliste der wirklich verbleibenden Handlungen steht am Anfang des Abschnitts „Sicherung und G6 (Stand 2026-11-29)“ unmittelbar vor Stufe 1.

---

## Sicherung und G6 (Stand 2026-11-29)

Diese Liste bleibt die einzige Betreiberliste. Bereits eingerichtete Infrastruktur (VPS, restic, Acronis, Sicherungsaufträge, Umgebung `produktion`, Ruleset auf `main`, entfernter Deploy-Key) wird nicht neu geplant, sondern nur bestätigt, geprüft oder gehärtet. Quellen der Statusangaben: Betreiberaussagen vom 2026-11-22 und 2026-11-25, lesende API-Abfragen des Maschinenkontos vom 2026-11-29 und die Repository-Dokumente. Hosts, Zugangsdaten und Schlüssel stehen hier nicht.

### Nur diese Handlungen verbleiben tatsächlich

| Handlung | Was fehlt tatsächlich | Warum die vorhandene Lösung noch nicht reicht | Mit vorhandener Infrastruktur? | Bestätigen oder neu einrichten? | Kosten | Erfüllt |
|---|---|---|---|---|---|---|
| Acronis prüfen und härten (H-04, H-05, H-07) | externer Löschschutz (Immutable), 2FA und Administratorrechte, Vollständigkeit des restic-Repositorys im Plan, aktueller externer Erfolg, Wiederherstellbarkeit von Konfiguration und Geheimnissen, RPO/RTO | Es gibt nur Betreiberaussagen vom 2026-11-22 und keine Nachweisdateien im Repository; Löschschutz und 2FA sind unbelegt | ja (vorhandener Acronis-Plan, vorhandene Backup-Konsole) | prüfen und härten, nicht neu einrichten | keine bekannt; nur bei Speicher über 100 GB ein Mehrpreis, Preis nicht belegt | G6 |
| Nachweise ins Repository (H-02, H-05) | aktuelle Betreiberbestätigung zum Deploy-Key; Statusdateien vom Prüftag unter `docs/acc45/releases/<id>/nachweise/` | G6 liest nur diese drei Dateien aus HEAD | ja | bestätigen | keine bekannt | G6 |
| Beschluss „Acronis statt Object Storage“ festhalten (H-03) | nur der Eintrag in `ENTSCHEIDUNGSLISTE.md` (P3-7, P3-8) | Betreiberentscheidung 2026-11-25 und 2026-11-29 liegt vor, war aber nur hier vermerkt | ja | bestätigen (mit diesem PR erfolgt) | keine | G6 |
| Rulesets `integration-release-v4` und `koordination-lease`, `update`-Regel auf `main` samt Bypass-Frage (H-01) | zwei Rulesets, `update`-Regel (E14); Entscheidung, ob der Betreiber für sich einen Bypass braucht (kein Bypass für das Maschinenkonto) | `update` kann den eigenen Merge sperren; deshalb erst nach dem Wirkungstest 6a und PR #637 (CODEOWNERS) | ja (GitHub-Einstellungen) | ergänzen; das `main`-Ruleset nicht neu einrichten | keine | G2, E14 |
| Patches GATE-EW3 und RST-5 samt `STAGING_GATE_AKTIV` (H-08, H-09) | Übernahme in `staging-gate.yml`; Variable setzen | Ohne beide Patches liefert das Staging-Gate keine `migrationsprobe` | ja (Runner, keine Dauerdienste) | neu (noch nie getan) | keine bekannt | G5, G6 (E6/E7) |
| Nach Vorliegen eines Kandidaten: Staging-Lauf, K0 bis K11, O-1/O-2, Statusdateien ins Repository, Freigabedatei (H-06, H-10, H-11, H-13 bis H-17) | alles; es gibt keinen Kandidaten, keinen Digest, kein `docs/acc45/releases/` | hängt am Kandidaten | ja | neu | keine bekannt | G3 bis G10 |
| Nach dem V4-Start: Widerrufbuch-Job und -Probe (H-07) | Sicherung der Widerrufbücher, Probe | Produktion läuft noch ohne Widerrufbücher; bis dahin Erstwechsel-Ausnahme E1 bis E15 (bis 2026-12-31 UTC) | ja (Acronis-Plan, lokales restic-Repository) | neu | keine bekannt | G6 |

Alle weiteren Handlungen (H-18 bis H-36 außer den oben genannten; bei H-18 nur noch der Server-Teil) bleiben tatsächlich offen; sie hängen am Kandidaten, an Verträgen oder an externen Prüfungen und sind in den Stufen unten beschrieben. Nicht mehr offen sind H-12 (belegt) und H-03 (in der alten Form nicht erforderlich); für H-02, H-04 und H-05 fehlt nur Nachweis oder Aktualitätsprüfung.

### (a) Was G6 genau liest

`werkzeug/release-pruefung.mjs` (`g6Sicherung`, Nachweise über `nachweiseAusQuelle`) liest drei JSON-Dateien aus HEAD unter `docs/acc45/releases/<id>/nachweise/`:

- `letzte-erfolgreiche.json`: `snapshot_id` nichtleer, `dateien` größer 0, Zeitstempel höchstens 26 Stunden alt.
- `probe-status.json`: `art` = `wiederherstellungsprobe`, `ergebnis` = `ok`, höchstens 35 Tage alt, `abweichend` 0, `fehlend` 0.
- `widerrufbuch-probe-status.json`: `art` = `widerrufbuch-probe`, höchstens 35 Tage alt; ersetzt durch die Erstwechsel-Ausnahme mit den Bedingungen E1 bis E15 (nur `v4-r1`, gültig bis 2026-12-31 UTC), wenn die Freigabedatei sie trägt. Sicherung und Restore-Probe laufen auch mit Ausnahme immer (E11).

### (b) Fünf verschiedene Nachweise (verbindlich getrennt)

| Nachweis | Status 2026-11-29 | Beleg |
|---|---|---|
| erfolgreiche lokale restic-Sicherung | ERLEDIGT, AKTUALITÄTSPRÜFUNG NÖTIG | Betreiberaussage 2026-11-22: täglich 02:30, 192 Dateien, `restic check` ok; erster planmäßiger Folgelauf (2026-11-23) und aktuelle Statusdateien ungeprüft |
| erfolgreiche EXTERNE Acronis-Sicherung | ERLEDIGT, AKTUALITÄTSPRÜFUNG NÖTIG | Betreiberaussage 2026-11-22: verschlüsselter Plan für `sicherung/lokal`, täglich 04:00 UTC, 14 Stände; kein Nachweis im Repository, aktueller Erfolg ungeprüft |
| erfolgreiche Wiederherstellungsprobe | ERLEDIGT, FORMALER NACHWEIS FEHLT | 2026-11-22: lokal 192/192, extern aus Acronis 192/192; Datei `g6-acronis-probe.json` nur auf dem Server |
| technisch belegter Löschschutz (Immutable) | TATSÄCHLICH OFFEN | keine Quelle; Prüfung in der Backup-Konsole nötig |
| Widerrufbuch-Sicherung | TATSÄCHLICH OFFEN | erst nach Einführung des V4-Stands möglich; bis dahin Ausnahme E1 bis E15 |

Klartext: **Eine aktuelle lokale Statusdatei ist KEIN Nachweis einer aktuellen externen Sicherung.**

### (c) Warum G6 die Nachweise heute nicht anerkennt

FORMAL:

- Die drei Dateien liegen nicht im Repository; `docs/acc45/releases/` existiert nicht.
- Der Stand vom 2026-11-22 ist für die 26-Stunden-Grenze zu alt.
- Das Format sieht Acronis nicht vor (siehe (e)).

TECHNISCH (inhaltlich zu belegen, unabhängig vom Format):

- Löschschutz (Immutable) und 2FA bei Acronis sind unbelegt.
- Vollständigkeit: Liegt das restic-Repository der Ablage tatsächlich im Acronis-Plan (`sicherung/lokal`)?
- Getrennte Zugänge für Ablage und Widerrufbücher (P3-6 c).
- Widerrufbuch nach Einführung des neuen Produktionsstands: eigenes lokales restic-Repository und stündliche Außer-Haus-Kopie (Minute ungleich 17), Datenverlustgrenze höchstens 1 Stunde (BE-3). `zustand/` und `schluessel-epoche.json` kommen nie in den Plan.
- Wiederherstellbarkeit der Konfiguration und der Geheimnisse, ohne deren Inhalt zu speichern: Pfeffer und `.env` nur im Passwortmanager oder verschlüsselten Tresor des Betreibers, nie in GitHub, KI-Transkripten oder ungeschützten Nachweisen.
- RPO und RTO sind festzuhalten (heute nicht belegt).

### (d) Kleinste noch nötige Prüfungen

Wer: jeweils der Betreiber (nur er hat Zugang zur Backup-Konsole und zum Server). Wo: Backup-Konsole nach den Leseschritten L1 bis L9 und den Härtungsschritten H2 bis H6 des Prüfberichts vom 2026-11-25 (sinngemäß; Pfad hier nicht genannt) beziehungsweise Server. Keine Absenkung der Anforderungen allein wegen Kosten.

| Prüfung | Aufwand (Schätzung) | Erfüllt |
|---|---|---|
| aktueller externer Erfolg: erster planmäßiger (2026-11-23) und letzter Lauf in der Konsole ansehen | gering, lesend | Nachweis externe Sicherung (G6, Aktualität) |
| Vollständigkeit: liegt das restic-Repository der Ablage im Plan `sicherung/lokal`? | gering, lesend | Sicherungsumfang |
| Löschschutz (Immutable) prüfen, falls nicht vorhanden aktivieren | gering bis mittel, ändernd | Löschschutz (P3-6 b) |
| 2FA und Administratorrechte der Konsole | gering, lesend und ändernd | Zugangsschutz |
| Wiederherstellbarkeit von Konfiguration und Geheimnissen bestätigen (nur Ablageort, kein Inhalt) | gering | Notfallwiederherstellung |
| Widerrufbuch-Sicherung nach Einführung (Job, stündliche Außer-Haus-Kopie, Probe) | mittel, nach V4-Start | G6 Widerrufbuch, BE-3 |
| RPO und RTO festhalten | gering | Betriebsnachweis |

### (e) Kann das bestehende G6-Format die Acronis-Lösung abbilden?

- Wiederherstellungsprobe: ja. `probe-status.json` beschreibt die Probe, kein Werkzeug; die Probe aus Acronis passt hinein, sofern sie als Datei im Repository liegt.
- „Letzte erfolgreiche Sicherung“: `letzte-erfolgreiche.json` bildet nur die lokale restic-Statusdatei ab.
- EXTERNER Erfolg: dafür hat `g6Sicherung` kein Feld. Eine bloße Umbenennung der lokalen Statusdatei wäre kein Nachweis.

**Vorschlag zur Betreiberfreigabe (nicht umgesetzt, keine Gate-Änderung):** kleinste gleichwertige Anpassung: ein optionales Feld `extern: { anbieter, zeit, ergebnis, dateien }` in `letzte-erfolgreiche.json`, das G6 bei vorhandener Acronis-Entscheidung zusätzlich mit höchstens 26 Stunden prüft. Der Wert muss aus der Konsole oder dem Plan stammen; erfundene oder abgeleitete Nachweise sind ausgeschlossen. Ob und wann das umgesetzt wird, entscheidet der Betreiber.

---

## Stufe 1: Blocker des Erstwechsels `v4-r1`

Ausgangslage (Stand dieser Basis): Es gibt kein Verzeichnis `docs/acc45/releases/`, also weder Freigabedatei noch Nachweise; die Zeile
`aktiv` in `deploy/FREIGEGEBENE-IMAGES.md` nennt `274bfa0`. Ein lesender Probelauf (2026-11-21) war NO-GO in allen zehn Gates
(`RELEASE-PROBELAUF-2026-11-21.md` Abschnitt 2; Stand älter als diese Basis, der Befund zu fehlenden Nachweisen und Freigabedatei gilt
unverändert). Die Reihenfolge unten folgt `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 3 (kritischer Pfad), soweit dort belegt.

### H-01 · B · Branch-Schutz und Code-Owner-Review (F9)

- **Status (Stand 2026-11-29):** TEILWEISE ERLEDIGT. Ruleset `CENTRIC-main-protection` auf `main` aktiv (Lesung per API 2026-11-29): Löschen und Nicht-Fast-Forward gesperrt, Pull-Request mit 1 Freigabe, Code-Owner-Review, Freigabe des letzten Pushs, Auflösung aller Threads, leere Bypass-Liste. FEHLT: Ruleset `integration-release-v4`, Ruleset `koordination-lease`, `update`-Regel auf `main` (E14; könnte den eigenen Merge sperren, daher Bypass-Frage: Entscheidung kein Bypass für das Maschinenkonto, der Betreiber entscheidet für sich), Pflicht-Checks auf `main` bewusst zurückgestellt. Weiterführung: PR #637 (CODEOWNERS) und Wirkungstest 6a. Fehlt hier also teils die Einrichtung, nicht der Nachweis.
- **Tun:** Je ein Ruleset für `main`, `integration/release-v4` und `koordination/lease` anlegen; Claude-Zugang ohne Administratorrecht
  einrichten (Entscheidung).
- **Wo:** GitHub, Repository, Settings, Rules, Rulesets.
- **Wert:** Rulesets `CENTRIC-main-protection` (vorhanden), `integration-release-v4`, `koordination-lease` (beide fehlen); Löschen und Force-Push sperren, Bypass-Liste leer,
  Enforcement `Active`; Pflicht-Checks wie in `BETREIBER-BRANCHSCHUTZ.md` Abschnitt 4 (13 Checks). Für `main` zusätzlich
  Code-Owner-Review und `update` (RUNBOOK E14). `.github/CODEOWNERS` liegt vor (Inhaber für `*`).
- **Vorher:** Wegwerf-Test nach Abschnitt 6 der Quelle; `node werkzeug/koordination.mjs status` (Halter, Epoche notieren).
- **Auswirkung:** Direkte Pushes und Force-Pushes auf die drei Branches entfallen, auch für den Inhaber; PRs brauchen die Checks.
- **Rückgängig:** Ruleset auf `disabled` stellen (Notausstieg, ändert keine Daten): `BETREIBER-BRANCHSCHUTZ.md` Abschnitt 7.
- **Schaltet frei:** Vier-Augen-Prinzip der Freigabedatei (E14 der Erstwechsel-Ausnahme), belastbare Review-Belege (G2), Stufe 1 der
  Release-Automatisierung (P2-47).
- **unklar:** Die Quelle `BETREIBER-BRANCHSCHUTZ.md` Abschnitt 4 setzt für `integration/release-v4` 0 erforderliche Freigaben und
  `require_code_owner_review: false`; `RUNBOOK-ERSTWECHSEL-V4R1.md` Abschnitt 2 (E14) verlangt Code-Owner-Review auch dort. Welche Fassung
  gilt, ist vor dem Setzen zu klären.
- **Quelle:** `BETREIBER-BRANCHSCHUTZ.md` Abschnitte 0 bis 8; `RELEASE-PROZESS.md` Abschnitte 5 und 7; `RUNBOOK-ERSTWECHSEL-V4R1.md` Abschnitt 2 (E14).

### H-02 · B · Schreib-Deploy-Key klären (B-4/O-5), dringend

- **Status (Stand 2026-11-29):** ERLEDIGT, FORMALER NACHWEIS FEHLT. Betreiberaussage 2026-11-25: schreibberechtigter Deploy-Key entfernt, keine Deploy-Keys vorhanden, Abruf des Servers per HTTPS funktioniert, `main` auf dem Server a5b49709. Das Maschinenkonto kann die Schlüsselliste nicht lesen (API 404). Es fehlt nur der formale Nachweis: eine kurze aktuelle Betreiberbestätigung genügt; keine Neueinrichtung, keine Löschung.
- **Tun:** Prüfen, ob der Schreib-Deploy-Key gebraucht wird; wenn nein löschen, wenn ja lesend neu anlegen.
- **Wo:** GitHub, Settings, Deploy keys; Prüfung auf dem Server nur lesend (Remotekonsole).
- **Wert:** kein Schlüssel mit `read_only: false`. Vor dem Löschen den öffentlichen Teil sichern und den Fingerabdruck abgleichen.
- **Vorher:** Inventur V-1 bis V-9 (REL-0) liegt vor; Git-Nutzung auf dem Server prüfen.
- **Auswirkung:** Wer den Schlüssel auf dem Server hat, kann nicht mehr auf `main` pushen. Der Auslieferungsweg ist nicht betroffen
  (der Server holt Bilder aus GHCR).
- **Rückgängig:** Schlüssel mit dem gesicherten öffentlichen Teil neu anlegen, nur lesend.
- **Schaltet frei:** Voraussetzung für Stufe 1 der Release-Automatisierung (Risiko R-GH-2).
- **Quelle:** `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 5.1; `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` Abschnitt 2.2 (B-4), 6 (O-5);
  `RELEASE-PROZESS.md` Abschnitt 7 (Zeile B-4).

### H-03 · B · Speicherziel für Sicherung außer Haus (B-7)

- **Status (Stand 2026-11-29):** NICHT ERFORDERLICH. In der Form „zwei Object-Storage-Buckets bestellen“ durch Betreiberentscheidung 2026-11-25 und 2026-11-29 überholt: Acronis (Cloud Backup) und restic statt Object Storage; keine zusätzliche kostenpflichtige Infrastruktur ohne nachgewiesenen Bedarf und ausdrückliche Zustimmung. Die Sicherheitsanforderungen (Löschschutz, getrennte Zugänge, Aufbewahrung) bleiben bestehen und werden im Abschnitt „Sicherung und G6 (Stand 2026-11-29)“ geführt. Entscheidungsliste P3-7/P3-8 entsprechend vermerkt.
- **Tun:** Zwei restic-Speicherziele (Bestand, Widerrufbücher) mit getrennten Zugängen und Löschschutz bestellen; Passwörter verwahren;
  Aufbewahrung entscheiden.
- **Wo:** IONOS-Konsole (Object Storage, zwei Buckets mit Object Lock Governance, zwei Nutzer, Policy, Lifecycle).
- **Wert:** Region eu-central-3 oder eu-central-4; Entscheidungen P3-8 (a) bis (f) vorher (Policy-Variante L oder S, Sperrfrist
  Vorschlag 30 Tage, Vertragsweg, Region); Probe S-6 auf Test-Buckets: Löschen einer Version wird verweigert.
- **Vorher:** Freigabe der Kosten und des Vertragswegs durch den Betreiber (P3-8).
- **Auswirkung:** Laufende Kosten (Hypothese der Quelle, nicht belegt); neue Zugangsdaten außerhalb des Repositorys.
- **Rückgängig:** Buckets verfallen lassen, Schlüssel widerrufen (je Schritt der Quelle).
- **Schaltet frei:** H-04, H-05, H-07 (G6).
- **unklar:** Ob die bestehende Acronis-Sicherung des Hosters als Ersatz für das restic-Ziel genügt, ist in den Repository-Quellen nicht
  entschieden; `IONOS-BESTANDSPRUEFUNG.md` bewertet „restic lokal + Cloud Backup“ als Notlösung, nicht empfohlen. Prüfauftrag liegt beim Betreiber.
- **Quelle:** `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 6.1; `EINRICHTUNGSKETTE-IONOS.md` Abschnitte 5.4, 8; `ENTSCHEIDUNGSLISTE.md` P3-8;
  `IONOS-BESTANDSPRUEFUNG.md` (Zeile O3).

### H-04 · B · Sicherung außer Haus einrichten und laufen lassen

- **Status (Stand 2026-11-29):** ERLEDIGT, AKTUALITÄTSPRÜFUNG NÖTIG. Betreiberaussage 2026-11-22: restic lokal täglich 02:30 (192 Dateien, Snapshot `c2738a45…`, `restic check` ok), monatliche Prüfung 04:15; Acronis-Agent mit verschlüsseltem Plan für `sicherung/lokal` täglich 04:00 UTC, 14 Stände. Nicht geprüft: Ergebnis des ersten planmäßigen Folgelaufs (2026-11-23) und der aktuellen Statusdateien. Eine lokale Statusdatei belegt keine aktuelle externe Sicherung.
- **Tun:** Sicherung auf dem Server einrichten und einmal von Hand laufen lassen; Fehlalarmprobe auslösen.
- **Wo:** Server (Remotekonsole), `docs/BETRIEB-SICHERUNG.md` Abschnitte 2.1 bis 2.9.
- **Wert:** `status.json` mit `ergebnis: ok` und `snapshot_id`, `dateien` größer 0; Alter höchstens 26 h zum Zeitpunkt der Endprüfung.
- **Vorher:** H-03 (S-6 bestanden).
- **Auswirkung:** Täglicher Lauf unter laufendem Dienst (mit Ruhezeit); Cron-Eintrag auf dem Server.
- **Rückgängig:** Cron-Zeilen auskommentieren; Sicherungen bleiben im Bucket, keine Löschung.
- **Schaltet frei:** G6 (`letzte-erfolgreiche.json`).
- **Quelle:** `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 6.2; `RELEASE-PROZESS.md` Abschnitt 4 (Phase 1), Abschnitt 2 (Fristen).

### H-05 · B · Restore-Probe

- **Status (Stand 2026-11-29):** ERLEDIGT, FORMALER NACHWEIS FEHLT. Betreiberaussage 2026-11-22: lokale Wiederherstellungsprobe 192/192, externe Probe aus Acronis 192/192, Testcontainer gesund. Die Nachweisdatei `g6-acronis-probe.json` liegt nur auf dem Server, nicht im Repository; G6 liest nur `docs/acc45/releases/<id>/nachweise/…`. Es fehlt nur die Überführung des Nachweises, keine Einrichtung.
- **Tun:** `~/centric-sicherung/wiederherstellung-probe.sh` ausführen und die Statusdatei anzeigen.
- **Wo:** Server (Remotekonsole), `docs/BETRIEB-SICHERUNG.md` Abschnitt 2.8.
- **Wert:** `Manifest-Abgleich: N gleich, 0 abweichend, 0 fehlend, 0 überzählig`; `art: wiederherstellungsprobe`, `ergebnis: ok`; höchstens 35 Tage alt.
- **Vorher:** H-04.
- **Auswirkung:** keine; die Probe ändert weder `data/` noch die laufende Anwendung.
- **Rückgängig:** nicht nötig.
- **Schaltet frei:** G6 (`probe-status.json`). Die drei Statusdateien gehören ohne Personendaten unter
  `docs/acc45/releases/<id>/nachweise/` (Betreiber committet oder gibt den Inhalt an Claude).
- **Quelle:** `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitte 6.3, 6.6; `RELEASE-PROZESS.md` Abschnitt 4 (Phase 1), Abschnitt 6 (G6).

### H-06 · B · Probe K0–K11 auf einer Kopie (B-8/B-11), Entscheidung O-4

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. K0 bis K11 auf einer Kopie laufen erst mit dem Kandidaten-Digest (H-15); kein Kandidat vorhanden.
- **Tun:** Vor dem ersten Wechsel die Probe K0 bis K11 auf einer isolierten Kopie ausführen; vorher entscheiden, ob eine Kopie echter
  Produktionsdaten verwendet werden darf (O-4).
- **Wo:** Docker Desktop des Betreibers (isoliert, keine Verbindung zur Produktion); `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` Abschnitt 4.
- **Wert:** O-4 a (echte Kopie mit Freigabe und Löschnachweis) oder b (nur synthetisch). Empfehlung der Quelle: a für K4/K6. Bilder nur
  per Digest. K1 „In Ordnung“, kein Personendatenfund in Ausgaben außerhalb der Umgebung.
- **Vorher:** Kandidaten-Digest (H-15) für K4 und K6; Skripte nur für K1, K3, K4, K7, K10 belegt (Quelle: „offen“).
- **Auswirkung:** liefert den Migrationsbericht für G5 und zeigt, ob ein Notbetrieb zulässig ist.
- **Rückgängig:** K11 (Kopie und Repositories löschen, Löschvermerk); die Produktion ist nie betroffen.
- **Schaltet frei:** G5 (Bericht), Entscheidungsgrundlage für H-11.
- **unklar:** Die Testdaten-Vorgabe des Betreibers und O-4 a widersprechen sich möglicherweise (echte Kopie); die Quelle verlangt die
  ausdrückliche Entscheidung.
- **Quelle:** `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 6.5; `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` Abschnitte 2.3 (B-8), 2.4 (B-11), 6 (O-4).

### H-07 · B · Widerrufbuch-Sicherung und -Probe (BE-3), Erstwechsel-Ausnahme

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Widerrufbuch-Sicherung und -Probe erst nach Einführung des V4-Stands sinnvoll; Produktion läuft noch mit `274bfa0` ohne Widerrufbücher. Bis dahin gilt die Erstwechsel-Ausnahme E1 bis E15 (bis 2026-12-31 UTC).
- **Tun:** Widerrufbuch-Sicherung einrichten (eigenes Repository, eigenes Passwort); für `v4-r1` die Ausnahme der Widerrufbuch-Probe
  nach den Bedingungen E1 bis E15 nutzen oder die Probe K10 auf der Kopie als Nachweis schriftlich anerkennen.
- **Wo:** `docs/BETRIEB-SICHERUNG.md` Abschnitt 7 (Server); Freigabedatei Feld `erstwechselAusnahme.widerrufbuchProbe`.
- **Wert:** `art: widerrufbuch-probe`, `ergebnis: ok`, höchstens 35 Tage. Ausnahme: nur Release `v4-r1`, nur vor T0, **nur bis 2026-12-31
  (Ende des Tages UTC)**; Staging-Funktionstest S1–S6 am Freigabe-Digest vorher, Probe binnen 24 h nach T0, Nachweis im Repository binnen 48 h.
- **Vorher:** H-03, H-08 bis H-10 (S1–S6 laufen im Staging-Lauf).
- **Auswirkung:** Ohne belegte Probe oder Ausnahme ist G6 NO-GO. Die Ausnahme ist ab dem ersten tatsächlichen V4-Start verbraucht (F10).
- **Rückgängig:** Cron-Zeile auskommentieren. Ein nachweislicher Abbruch vor dem Start verbraucht die Ausnahme nicht.
- **Schaltet frei:** G6 für `v4-r1`; jeder Folge-Release erst nach `NACHHOL-GO` für `v4-r1`.
- **unklar:** Ob der Nachweis aus K10 auf der Kopie für G6 genügt, ist ausdrücklich eine Betreiberentscheidung (Quelle, Abschnitt 6.4).
- **Quelle:** `RELEASE-PROZESS.md` Abschnitt 8; `RUNBOOK-ERSTWECHSEL-V4R1.md` Abschnitte 2 und 4; `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 6.4.

### H-08 · B · Workflow-Patches GATE-EW3 und RST-5 übernehmen

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Patches GATE-EW3 und RST-5 sind nicht in `.github/workflows/staging-gate.yml` übernommen (Lesung dieser Basis).
- **Tun:** Zuerst GATE-EW3, danach RST-5 als Änderung von `.github/workflows/staging-gate.yml` übernehmen (`git apply` oder Web-Editor mit der Vollfassung).
- **Wo:** `docs/acc45/workflow-patches/gate-ew3/` und `docs/acc45/workflow-patches/rst-5/` (Patch, Vollfassung, README, Testplan, Rückbau).
- **Wert:** Reihenfolge fest; Aktivierung (H-09) bleibt getrennt. Ohne beide Patches liefert der Staging-Lauf kein `migrationsprobe`
  (E6 NO-GO). Der Stand dieser Basis enthält die Patches nicht (`staging-gate.yml` ohne `migrationsprobe`).
- **Vorher:** H-01 (damit die Übernahme als PR mit Review läuft); das Maschinenkonto ändert keine Dateien unter `.github/workflows/` (Entscheidung N-1).
- **Auswirkung:** Staging-Gate erzeugt S1–S6 und den Nachweis mit Digest-Bindung; läuft weiterhin nur von Hand.
- **Rückgängig:** `docs/acc45/workflow-patches/gate-ew3/RUECKBAU.md`.
- **Schaltet frei:** H-10, G5 (Migrationsprobe), G6 E6/E7.
- **Quelle:** `workflow-patches/gate-ew3/README.md`; `workflow-patches/rst-5/README.md`; `RST-5-nachweis.md` Abschnitte 3 und 4; `RELEASE-PROZESS.md` Abschnitt 4 (Pflichtnachweis Migration).

### H-09 · B · Variable `STAGING_GATE_AKTIV=true` setzen

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Repository-Variable `STAGING_GATE_AKTIV` nicht gesetzt (API-Lesung 2026-11-29: 0 Repository-Variablen).
- **Tun:** Repository-Variable setzen. Aktuell ist sie nicht gesetzt, das Staging-Gate daher aus.
- **Wo:** GitHub, Repository, Settings, Secrets and variables, Actions, Variables.
- **Wert:** Name `STAGING_GATE_AKTIV`, Wert `true` (`staging-gate.yml`: `if: vars.STAGING_GATE_AKTIV == 'true'`; Auslöser nur `workflow_dispatch`).
- **Vorher:** H-08 und der technischen Bereitschaft nach `workflow-patches/gate-ew3/TESTPLAN.md`.
- **Auswirkung:** Das Runner-Staging kann von Hand gestartet werden; kein Push-, Zeit- oder Workflow-Auslöser, keine Kosten für Dauerdienste.
- **Rückgängig:** Variable entfernen oder auf einen anderen Wert setzen (Quelle: `EINRICHTUNGSKETTE-IONOS.md` Zeile K-7, Rückweg „Variable entfernen“).
- **Schaltet frei:** H-10.
- **Quelle:** `.github/workflows/staging-gate.yml` (Kopf, Zeile `if`); `RELEASE-PROZESS.md` Abschnitte 2 (Kadenz) und 7; `ENTSCHEIDUNGSLISTE.md` C2, P2-47.

### H-10 · B · Staging-Lauf am Kandidaten-Digest

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Staging-Gate für V4 nie gelaufen; setzt H-08, H-09 und einen Kandidaten-Digest voraus.
- **Tun:** Workflow „Staging-Gate“ von Hand starten (`workflow_dispatch`) und den Nachweis des erfolgreichen Laufs unter
  `docs/acc45/releases/v4-r1/nachweise/` ablegen.
- **Wo:** GitHub, Actions, Staging-Gate, „Run workflow“; Eingabe `digest`.
- **Wert:** Digest des Kandidaten im Format `sha256:<64 hex>` (kein Tag). Nachweis höchstens 7 Tage alt; S1–S6 und `migrationsprobe` `ok`.
- **Vorher:** H-08, H-09, H-15 (Bild und Digest liegen vor).
- **Auswirkung:** Ein Lauf auf dem Runner mit synthetischen Daten; ändert nichts in der Produktion.
- **Rückgängig:** nicht nötig (flüchtige Umgebung).
- **Schaltet frei:** G5 (Migrationsprobe am exakten Digest), G6 E6 und E7.
- **Quelle:** `RELEASE-PROZESS.md` Abschnitt 4 (Pflichtnachweis Migration); `RUNBOOK-ERSTWECHSEL-V4R1.md` Abschnitt 2 (E6, E7); `RST-5-nachweis.md` Abschnitt 4.

### G5 Weg 2 · Betreiberfolge Staging-Gate (zu H-08, H-09, H-10; Betreiberentscheidung 2026-11-30)

Entschieden 2026-11-30: G5 über Weg 2 (Patches GATE-EW3 und RST-5 übernehmen, Prüfung am konkreten Release-Digest); Pfad 0 bleibt (kein Altdaten-Migrationsweg,
keine zusätzliche Serverinstanz, keine neue Freigabearchitektur). Staging ist nur der flüchtige Runner-Lauf (synthetische Daten, keine Dauerdienste, keine Kosten).
Das ist keine zweite Liste, sondern die Ausführungsreihenfolge von H-08, H-09 und H-10 (Patches vor dem Schnitt, Staging-Lauf nach dem Bildbau; V-4, V-6, V-7 verweisen darauf).
Stand der Prüfung (Integrationskopf `6806e084`): `git apply --check` für GATE-EW3 auf die heutige `staging-gate.yml` und danach für RST-5 auf das Ergebnis ist fehlerfrei; die Ergebnisse sind byte-gleich den Vollfassungen (`*.gepatcht.yml.txt`).

**Was belegt ist (Quellen in Klammern):**
- Die Datei `staging-gate.yml` liegt schon auf `main` (alte, ausgeschaltete Fassung) und ist damit als Workflow bekannt. Ein `workflow_dispatch`-Lauf nimmt die Workflow-Datei **des gewählten Refs**.
  Der Lauf geht auf `release/rc-v4-r1` (Schnitt S; Testplan WT-2); die Patches müssen also **vor dem Schnitt** auf `integration/release-v4` liegen und kommen mit dem rc-PR nach `main`. Ein eigener Patch-PR nach `main` ist nicht nötig. Nach dem Schnitt lässt G10 nur noch `docs/acc45/releases/` und `deploy/FREIGEGEBENE-IMAGES.md` zu.
  Der Schnitt `cc12237a` im Entwurf der Freigabedatei enthält die Patches nicht: Nach den Patch-Merges kommt ein **neuer Schnitt**, und `schnittCommit` im Entwurf wird neu gesetzt.
- Das Werkzeug verlangt für E7 `head_sha` = Kandidat M oder Schnitt S, Pfad `.github/workflows/staging-gate.yml`, Ereignis `workflow_dispatch`, Lauf `completed/success` (`werkzeug/release-pruefung.mjs`, E7); für E6 den Nachweis mit Bytes per SHA-256, `migrationsprobe` am Kandidaten-Digest und höchstens 7 Tage Alter.
- `STAGING_GATE_AKTIV` ist eine **Repository-Variable** (`if: vars.STAGING_GATE_AKTIV == 'true'` in `staging-gate.yml`), keine Datei. Ohne sie wird der Job übersprungen (kein Lauf, kein Nachweis).
- `.github/CODEOWNERS` (auf `integration/release-v4` vorhanden) schützt `/.github/`. Das Ruleset `integration-release-v4` fehlt laut H-01 (Stand 2026-11-29): Der Patch-PR braucht dort die CI, aber keinen zweiten Prüfer. Wird das Ruleset vorher gesetzt und verlangt Code-Owner-Review, braucht der PR einen Nicht-Autor als Prüfer. Auf `main` kommen `CODEOWNERS` mit dem rc-PR (Weg C); die Patches gehen nie als eigener PR nach `main`.
- Prüfung der Wächter in beiden Zuständen (Wegwerfkopie, 2026-11-30): Nach Nr. 1 grün. Nach Nr. 2 war `pruefungen/workflow-patch-ew3.test.js` rot (er kannte als „übernommen“ nur die EW3-Fassung, die RST-5-Fassung nicht), und damit der Patch-PR von Nr. 2 in `pruefung:staging-o2`. Der Test erkennt jetzt auch die RST-5-Vollfassung als übernommenen Stand (gleicher PR wie dieser Abschnitt); **dieser PR muss vor Nr. 2 in `integration/release-v4` sein.**

**Ausführungsreihenfolge (Betreiber; Claude startet keinen Workflow und ändert nichts unter `.github/workflows/`):**

| Nr | Was | Wo / Befehl | Erfolgskriterium | Rückweg |
|---|---|---|---|---|
| 1 | GATE-EW3 als PR gegen `integration/release-v4` | **Web-Editor:** Branches, New branch `betreiber/ew3-staging-gate` (Quelle `integration/release-v4`); `docs/acc45/workflow-patches/gate-ew3/staging-gate.gepatcht.yml.txt` öffnen, Raw, alles kopieren; `.github/workflows/staging-gate.yml` öffnen, Stift, Inhalt ersetzen (am Ende genau ein Zeilenumbruch), Commit auf den Branch (Nachricht `GATE-EW3: Staging-Gate S1–S6 und Bindung B-3 (Patch übernommen)`), Pull Request gegen `integration/release-v4`. **Terminal:** siehe Block 1 unten. | Reiter Files changed: nur `.github/workflows/staging-gate.yml`; CI grün (`pruefung:staging-o2`, `workflow-haertung`, `actions-pins`); danach mergen | `workflow-patches/gate-ew3/RUECKBAU.md`; Revert-PR |
| 2 | RST-5 als zweiter PR, erst **nach** dem Merge von Nr. 1 | wie Nr. 1 mit `docs/acc45/workflow-patches/rst-5/staging-gate.gepatcht.yml.txt`, Branch `betreiber/rst5-staging-gate`, Nachricht `RST-5: Migrationsprobe W-1…W-9 im Staging-Gate (Patch übernommen)`; Terminal: Block 2 unten | Files changed: nur die Workflow-Datei; CI grün; `grep -c migrationsprobe .github/workflows/staging-gate.yml` zeigt eine Zahl größer 0 | Revert-PR |
| 3 | Claude schneidet neu (Weg C, Anleitung 7.1) und setzt `schnittCommit`; Bildbau auf `main` nach dem rc-Merge | V-5, V-6 | `staging-gate.yml` auf `release/rc-v4-r1` und `main` enthält `migrationsprobe`; Bild mit Digest, Label `revision` = M | V-5, V-6 |
| 4 | `STAGING_GATE_AKTIV` setzen, erst unmittelbar vor dem Lauf (Aktivierungsentscheidung N-9) | **Web:** Settings, Secrets and variables, Actions, Variables, New repository variable, Name `STAGING_GATE_AKTIV`, Wert `true`. **Terminal:** `gh variable set STAGING_GATE_AKTIV --body true --repo rinats-png/dienstplaner` | `gh variable list --repo rinats-png/dienstplaner` zeigt `STAGING_GATE_AKTIV  true` | `gh variable delete STAGING_GATE_AKTIV --repo rinats-png/dienstplaner` |
| 5 | Staging-Gate am Release-Digest (Testplan WT-2). Eingabe nur `digest` (`sha256:<64 hex>`, kein Tag) | **Web:** Actions, Staging-Gate, Run workflow, „Use workflow from“ = Branch `release/rc-v4-r1`, Feld `digest`. **Terminal:** `gh workflow run staging-gate.yml --ref release/rc-v4-r1 -f digest=sha256:<64 hex> --repo rinats-png/dienstplaner`, dann `gh run list --workflow staging-gate.yml --limit 3` und `gh run watch <id>` | Lauf `completed/success` (bis ca. 90 min); im Log 14 Zeilen `✔` der Migrationsprobe und `MIGRATIONSPROBE-NACHWEIS … bestanden`; Artefakt `staging-nachweis`; `ergebnis: success`, `bindung: schnitt` | neuer Lauf am selben Digest (nur wiederholbar, solange der Nachweis nicht älter als 7 Tage werden muss) |
| 6 | Nachweis in die Freigabedatei (Claude legt den PR an, Betreiber gibt `lauf` und Digest an) | Lauf-Nummer notieren: `lauf` = `<run_id>-<run_attempt>`. `gh run download <run_id> -n staging-nachweis --repo rinats-png/dienstplaner`; Datei **unverändert** (byte-gleich) nach `docs/acc45/releases/v4-r1/nachweise/staging-nachweis.json`; `sha256sum` der Datei; in `v4-r1.freigabe.json` unter `erstwechselAusnahme.widerrufbuchProbe.staging` eintragen: `lauf`, `nachweis` (Pfad), `sha256`; außerdem `kandidatCommit` und `digest` (Entwurf: `docs/acc45/vorlagen/v4-r1.freigabe.ENTWURF.json`) | Endprüfung G5, G6 E6 und E7 ohne Grund (E6: Alter höchstens 7 Tage) | A-STG: neuer grüner Lauf am selben Digest |
| 7 | Variable wieder entfernen, sobald der Nachweis gebunden ist und kein weiterer Lauf geplant ist | wie Nr. 4, Rückweg | `gh variable list` ohne `STAGING_GATE_AKTIV` | Nr. 4 |

**Block 1 (Terminal, GATE-EW3; Arbeitsrechner mit git und gh, Inhaber-Anmeldung):**

```bash
git fetch origin
git switch -c betreiber/ew3-staging-gate origin/integration/release-v4
git apply --check docs/acc45/workflow-patches/gate-ew3/staging-gate.patch   # keine Ausgabe = passt
git apply docs/acc45/workflow-patches/gate-ew3/staging-gate.patch
git status --short            # genau: M .github/workflows/staging-gate.yml
git commit -am "GATE-EW3: Staging-Gate S1–S6 und Bindung B-3 (Patch übernommen)"
git push -u origin betreiber/ew3-staging-gate   # Workflow-Datei: Inhaber-Anmeldung (Token mit workflow-Scope)
gh pr create --base integration/release-v4 --head betreiber/ew3-staging-gate --title "GATE-EW3: Staging-Gate S1–S6 und Bindung B-3" --body "Patch aus docs/acc45/workflow-patches/gate-ew3/ übernommen (G5 Weg 2)."
```

**Block 2 (Terminal, RST-5; erst nach dem Merge von Block 1):**

```bash
git fetch origin
git switch -c betreiber/rst5-staging-gate origin/integration/release-v4
git apply --check docs/acc45/workflow-patches/rst-5/staging-gate.patch
git apply docs/acc45/workflow-patches/rst-5/staging-gate.patch
git status --short            # genau: M .github/workflows/staging-gate.yml
git commit -am "RST-5: Migrationsprobe W-1…W-9 im Staging-Gate (Patch übernommen)"
git push -u origin betreiber/rst5-staging-gate
gh pr create --base integration/release-v4 --head betreiber/rst5-staging-gate --title "RST-5: Migrationsprobe im Staging-Gate" --body "Patch aus docs/acc45/workflow-patches/rst-5/ übernommen (G5 Weg 2)."
```

Meldet `git apply --check` unter Windows einen Zeilenenden-Fehler: `git apply --cached --check …`, `git apply --cached …`, dann `git restore .github/workflows/staging-gate.yml`.
Mit `core.autocrlf=true` wandelt git die Nachweisdatei aus Nr. 6 beim Einchecken sonst in CRLF um und der SHA-256 stimmt nicht mehr (E6): dafür gilt `docs/acc45/releases/** -text` in `.gitattributes`, oder die Datei über „Add file, Upload files“ im Browser hochladen.

**Empfohlen vor Nr. 5, Testplan WT-1 (Docker im Runner ist nie gelaufen):** Das Staging-Gate hat noch nie einen Lauf mit echtem Docker auf dem Runner gehabt (`TESTPLAN.md`: S1–S3 örtlich nur ohne Docker; Risiko: Startprotokoll mit `WARNUNG`, Bind-Mounts).
Ein roter Lauf bleibt dauerhaft als Check-Run auf seinem Commit und macht G1 für diesen Kandidaten NO-GO (`TESTPLAN.md`). Deshalb ein Probelauf **abseits** des Kandidaten: Wegwerf-Branch `betreiber/wt1` mit einem zusätzlichen Commit (anderer SHA als der Schnitt),
Testbild über „Auslieferung“ mit `bauen=true`, `ausliefern=false` auf diesem Branch (Bildveröffentlichung nach GHCR ist eine eigene Betreiberentscheidung, `TESTPLAN.md`), dann Nr. 4 und Nr. 5 mit Ref `betreiber/wt1` und dem Digest des Testbilds (`bindung: gleich`). Rot ist dort ein Befund an Claude, kein Schaden für den Kandidaten.
WT-3 und WT-4 (absichtlich rot) nur auf Wegwerf-Branches. Grün auf WT-1 oder WT-2 ist Voraussetzung dafür, den Nachweis für die Freigabe zu verwenden (N-9).

**Testplan in Kürze (`workflow-patches/gate-ew3/TESTPLAN.md`):** WT-0 = CI des Patch-PR (automatisch). WT-1 = Lauf auf dem Commit des Testbilds. WT-2 = Lauf auf `release/rc-v4-r1` mit dem Digest des Bildes von M (Nr. 5; der eigentliche Nachweis). WT-3 anderer Baum, WT-4 Eingabe `latest` (beide absichtlich rot, nur Wegwerf-Branch). WT-5 Ref `main`, solange `main` = M. Die Läufe löst der Betreiber aus, Claude liest nur (`gh run view`, Artefakt, Felder nachrechnen).

**Nicht Teil dieser Folge (unabhängig, kein Blocker für G5):** der Schritt `pruefung:rst5-migrationsprobe` in `pruefung.yml` (H-34) und der Folge-PR von Claude nach WT-1 (Patchdateien entfernen, Tests umstellen).

### H-11 · B · Rückweg-Entscheidungen O-1 und O-2 (G7)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Entscheidungen O-1/O-2 nicht getroffen; keine Freigabedatei vorhanden.
- **Tun:** Festlegen und in der Freigabedatei (`rueckweg`) festhalten: Rolle von `274bfa0` beim ersten Wechsel (O-1) und Weg der Auslieferung (O-2).
- **Wo:** Freigabedatei, Feld `rueckweg: { strategie, entscheidungO1, entscheidungO2 }`.
- **Wert:** Für die erste Auslieferung von `274bfa0` ist nur `strategie: "r0"` GO (G7). Empfehlung der Quelle (Produktionsweg Abschnitt 6):
  O-1 a (`274bfa0` bis T0+24 h `vorherig`), O-2 a (erster Wechsel von Hand mit `deploy.sh`), danach b.
- **Vorher:** H-06 (K6/K7 zeigen, ob ein Notbetrieb zulässig ist).
- **Auswirkung:** Bei einem Fehler nach dem Anhalten gilt R0 (Ausfall bis zur Reparatur) statt Notbetrieb; bewusst bestätigen.
- **Rückgängig:** nicht zutreffend (Entscheidung je Release).
- **Schaltet frei:** G7.
- **unklar:** `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 5.4 folgt O-2 b (nur `workflow_dispatch`); `RELEASE-PROZESS.md` Abschnitt 3 nennt für den
  ersten Wechsel `deploy.sh` von Hand. Der Betreiber legt den Weg fest.
- **Quelle:** `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` Abschnitt 6 (O-1, O-2); `RELEASE-PROZESS.md` Abschnitte 3, 5, 6 (G7).

### H-12 · B · Umgebung `produktion` mit Freigabeschutz (B-3)

- **Status (Stand 2026-11-29):** ERLEDIGT UND BELEGT. API-Lesung 2026-11-29: Umgebung `produktion` vorhanden, Prüfer Betreiber, Administrator-Bypass aus, Deployment nur von Branch `main`; angelegt 2026-11-25. Keine Neueinrichtung.
- **Tun:** Umgebung anlegen. Variablen und Secrets noch nicht anlegen (erst H-18).
- **Wo:** GitHub, Settings, Environments, New environment.
- **Wert:** Name `produktion`; Required reviewers: Inhaber; „Allow administrators to bypass“ aus; „Prevent self-review“ nicht setzen, solange der
  Inhaber einziger Prüfer ist; Deployment branches: nur `main`.
- **Vorher:** keine; nötig für den Weg über `workflow_dispatch` (O-2 b), nicht für `deploy.sh` von Hand (siehe H-11, unklar).
- **Auswirkung:** Jede Auslieferung über den Workflow wartet auf die Freigabe des Prüfers; ohne Umgebung legt GitHub sie beim ersten Lauf ohne Prüfer an (Risiko R-GH-1).
- **Rückgängig:** Umgebung löschen (enthält noch keine Werte).
- **Schaltet frei:** H-19 über den Workflow.
- **Quelle:** `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 5.3; `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` Abschnitt 2.2 (B-3).

### H-13 · C · G8/G9: Fertigstellung oder einzeln begründete Annahmen

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Kein Kandidat; Vorschau G8/G9 erst mit Kandidat.
- **Tun:** Für jedes im Kandidaten berührte, unfertige P0/P1-Paket (G8) und jeden offenen P0/P1-Befund (G9) entweder die Fertigstellung abwarten
  oder die Annahme einzeln mit Grund in der Freigabedatei eintragen (`akzeptiertePakete`, `akzeptierteBefunde`, `akzeptierteCommits`, `reviewBestaetigt`).
- **Wo:** Freigabedatei; Vorschau über `node werkzeug/release-kandidat.mjs` (G8/G9-Vorschau, nur lesend).
- **Wert:** Keine pauschale Ausnahme; jede Annahme einzeln begründet. Heute sind in der SSOT 75 Pakete mit P0/P1 nicht fertig; welche davon im
  Kandidaten-Bereich liegen, ergibt die Vorschau (hier nicht ermittelt). Nach Betreiberbefehl ohne Repo-Beleg (Priorität/Status je laut SSOT): WP-48 (P0, IN_PROGRESS), WP-16c (P0, REVIEW), RST-5 (P1, REVIEW),
  REL-1 (P1, REVIEW). WP-23 und WP-ZEIT sind P2 und fallen nicht unter G8; ihre Fertigstellung ist Teil des Entwurfsmodells (siehe H-33).
- **Vorher:** H-14 (Kandidat), Vorprüfung (Phase 0).
- **Auswirkung:** Ein NO-GO wird nicht übersteuert; angenommen werden nur Pakete, deren Code hinter Schalter `AUS` liegt oder deren Restumfang
  der Betreiber ausdrücklich akzeptiert.
- **Rückgängig:** Eintrag aus der Freigabedatei entfernen (neuer Kandidat nötig, wenn die Datei schon gebunden ist).
- **Schaltet frei:** G8, G9.
- **unklar:** Die Quelle `RELEASE-PROBELAUF-2026-11-21.md` nennt 14 Pakete im damaligen Kandidaten; der heutige Satz ist nicht belegt. Die
  P1-Pakete REL-1 und RST-5 stehen im Status REVIEW: Ob Fertigstellung (Review, Merge) vor der Annahme erfolgt, ist offen.
- **Quelle:** `RELEASE-PROZESS.md` Abschnitte 2 (Nr. 4), 5, 6 (G8, G9); `RELEASE-PROBELAUF-2026-11-21.md` Abschnitt 3; `work-packages.json` (Status, abgefragt in dieser Fassung).

### H-14 · C · Merge des Kandidaten nach `main` (B-9)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Kein Kandidat, kein Release-PR.
- **Tun:** Den Release-PR (Kandidat M mit zwei Eltern: alter `main`-Kopf und Schnitt S, Baum gleich) mit Kopf-Pin mergen, nachdem Sie die Merge-Freigabe erteilt haben.
- **Wo:** GitHub, Pull Request `release/rc-<id>` nach `main` (Muster laut RELEASE-PROZESS.md; konkreter Name, z. B. `release/rc-v4-r1`, vorläufig); Vorbereitung durch Claude (`werkzeug/release-kandidat.mjs`).
- **Wert:** Merge-Commit, kein Squash (`--match-head-commit <SHA>`); Release-ID `v4-r1`.
- **Vorher:** H-01 (Branch-Schutz), H-13 (Vorschau ohne unerwartete NO-GO), Gates R1 bis R3 (`RELEASE-GATES-R1-R2-R3.md`).
- **Auswirkung:** `main` enthält den Kandidaten; erst dann kann der Bildbau starten. Claude merged nie nach `main`.
- **Rückgängig:** Revert-PR; ein einmal gebautes Bild bleibt unverändert, ein neuer Kandidat braucht neuen Schnitt und Digest.
- **Schaltet frei:** H-15.
- **Quelle:** `RELEASE-PROZESS.md` Abschnitte 2, 3, 7 (Zeile B-9); `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 7.

### H-15 · C · Bildbau auslösen

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Kein Bildbau für den Kandidaten; kein Digest.
- **Tun:** Workflow „Auslieferung“ (`deploy.yml`) von Hand starten mit `bauen=true` und `ausliefern=false`; danach Digest, Commit-Label und
  Provenienz festhalten (Claude prüft lesend).
- **Wo:** GitHub, Actions, Auslieferung, „Run workflow“, Branch `main`.
- **Wert:** `bauen=true`, `ausliefern=false`. Die Bildabfrage (`--bild-info`) darf höchstens 7 Tage alt sein.
- **Vorher:** H-14.
- **Auswirkung:** Ein Bild in GHCR mit festem Digest; keine Auslieferung. Den Bildbau löst nur der Betreiber aus (Claude startet keinen Deploy-Workflow).
- **Rückgängig:** Bild nicht verwenden; Zeile in der Freigabeliste auf `gesperrt` setzen (eigener Listen-PR).
- **Schaltet frei:** G4, H-10, H-16.
- **Quelle:** `RELEASE-PROZESS.md` Abschnitte 3 und 4 (Bildangaben); `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 8.

### H-16 · C · Vorlagen-Hashes quittieren und Listen-PR mergen (G3, G4, G10)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Keine Vorlagen-Hashes, kein Listen-PR (`deploy/FREIGEGEBENE-IMAGES.md`: `aktiv` weiter `274bfa0`).
- **Tun:** Die von Claude erzeugten Vorlagen-Hashes (`--vorlagen-hashes`) prüfen und in der Freigabedatei quittieren; den Listen-PR
  (Kandidat `aktiv`, `274bfa0` `vorherig`, voller Digest für `0861adee…` nachtragen) mergen.
- **Wo:** `docs/acc45/releases/v4-r1.freigabe.json` (`vorlagenHashes`); `deploy/FREIGEGEBENE-IMAGES.md`.
- **Wert:** Hash je Vorlage (Dockerfile, Compose, `.env.example` und weitere gebundene Dateien), SHA-256 über Modus und Bytes; nur online aus den Git-Objekten gültig.
- **Vorher:** H-15, H-14.
- **Auswirkung:** Nach dem Listen-PR ändert HEAD seit dem Kandidaten nur Listen- und Freigabepfade (G10).
- **Rückgängig:** Listen-PR zurücknehmen (Revert), solange nichts ausgeliefert ist.
- **Schaltet frei:** G3, G4, G10.
- **Quelle:** `RELEASE-PROZESS.md` Abschnitte 4 (Phase 2), 5 (Vorlagenbindung); `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` Abschnitt 2.2 (B-6).

### H-17 · C · Freigabedatei `v4-r1.freigabe.json` committen und Migration freigeben (G5, G10)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Es gibt kein Verzeichnis `docs/acc45/releases/`, also keine Freigabedatei.
- **Tun:** Die Freigabedatei selbst committen (Ziel F9: Claude legt den Entwurf als PR an, die Freigabe ist Ihr Code-Owner-Review als
  Nicht-Autor auf dem letzten Kopf); Migration nach G5 freigeben; die drei Nachweisdateien aus H-04, H-05, H-07 mit aufnehmen.
- **Wo:** `docs/acc45/releases/v4-r1.freigabe.json`; `docs/acc45/releases/v4-r1/nachweise/`.
- **Wert:** Felder nach `RELEASE-PROZESS.md` Abschnitt 5 (`kandidatCommit`, `schnittCommit`, `digest`, `basisCommit` = `274bfa0…`, `vorlagenHashes`,
  `rueckweg`, `migration: { freigegeben: true, abgedeckt: [W-1…W-9, STARTBLOCK], bericht }`, `erstwechselAusnahme` falls genutzt).
- **Vorher:** H-01, H-04, H-05, H-06, H-07, H-10, H-11, H-13, H-16.
- **Auswirkung:** Verbindliche Freigabe des Kandidaten; keine stille Änderung danach (neuer Kandidat nur nach den Gründen aus §2).
- **Rückgängig:** Datei vor dem ersten V4-Start entfernen oder den Kandidaten in der Liste `gesperrt` setzen; nach dem Start nur der Wiederholungspfad.
- **Schaltet frei:** G5, G6, G7, G10; die Endprüfung (Phase 2b, Exit 0).
- **Quelle:** `RELEASE-PROZESS.md` Abschnitte 5, 6 (G5, G10), 8; `RUNBOOK-ERSTWECHSEL-V4R1.md` Abschnitt 2 (E5, E14); `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitte 9.3, 10.

### H-18 · B · VPS vorbereiten, Deploy-Schlüssel, Variablen und Secrets (B-5)

- **Status (berichtigt 2026-11-30):** TEILWEISE ERLEDIGT. **GitHub-Teil erledigt:** In der Umgebung `produktion` sind die Variablen
  `DEPLOY_HOST`, `DEPLOY_USER` (angelegt 2026-11-29 gegen 22:45 UTC) und die Secrets `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` (gegen 22:53 UTC)
  vorhanden. Beleg: lesende Abfrage als `centric-dev-bot` am 2026-11-30 (Release-Manager-Plan, Abschnitt 1.1;
  `node werkzeug/branchschutz-pruefen.mjs --soll`, wertet nur Namen aus). Werte stehen bewusst nicht hier. **Server-Teil nicht belegt:**
  Betriebsdateien, `.env`, `zustand/`, Forced-Command-Zeile und Host-Schlüssel sind aus GitHub nicht prüfbar und bleiben offen (abhängig von H-16).
  Die frühere Angabe „keine Variablen und Secrets sichtbar“ (Stand 2026-11-29) ist überholt.
- **Tun:** Betriebsdateien des Listen-Commits auf den Server legen (alte Dateien mit Zeitstempel sichern); `.env` ergänzen; `zustand/` anlegen
  (Besitzer uid 1000, beschreibbar); eigenes Schlüsselpaar nur für Deploy, Forced-Command-Zeile, Host-Schlüssel festhalten; Variablen und Secrets
  nur in der Umgebung `produktion` anlegen.
- **Wo:** Server (Remotekonsole); GitHub, Environment `produktion`.
- **Wert:** Variablen `DEPLOY_HOST`, `DEPLOY_USER`; Secrets `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` (nur Namen hier); `CENTRIC_DATENSCHUTZLAUF` bewusst setzen,
  nicht `an` ohne Entscheidung; `NODE_ENV=production`. Checkliste zweiter Faktor (a) bis (e): `RELEASE-GATES-R1-R2-R3.md`.
- **Vorher:** H-12, H-16.
- **Auswirkung:** Der Workflow kann sich am Server anmelden; erster Wechsel von Hand braucht den Forced-Command-Teil (B-5) nicht.
- **Rückgängig:** Alte Betriebsdateien zurückkopieren; Variablen und Secrets löschen; Zeile in `authorized_keys` entfernen.
- **Schaltet frei:** H-19.
- **Quelle:** `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitte 12.1 bis 12.4; `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` Abschnitt 2.2 (B-5); `RELEASE-GATES-R1-R2-R3.md` (Checkliste zweiter Faktor).

### H-19 · C · Auslieferung auslösen

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Keine Freigabe, keine Auslieferung.
- **Tun:** Erst Trockenlauf (`--trocken` bzw. Trockenlauf des Workflows), dann echt: `deploy.sh` von Hand (erster Wechsel) oder `workflow_dispatch`
  „Auslieferung“ mit Umgebung `produktion` und Prüferfreigabe.
- **Wo:** Server (`deploy/deploy.sh`) oder GitHub, Actions, Auslieferung.
- **Wert:** Fehlerstrategie aus der Freigabedatei (`r0`); Digest wie in der Liste.
- **Vorher:** Endprüfung Exit 0 (Claude, Phase 2b); zusätzliche Sicherung des Wechsels außer Haus (Anleitung 14.3); Inventur am Wechseltag (14.0); H-17, H-18.
- **Auswirkung:** Erster V4-Start auf dem Produktionsbestand (T0): Startschreibvorgänge W-1 bis W-9 laufen, die Ausnahme der Widerrufbuch-Probe wird verbraucht.
- **Rückgängig:** R0 laut Rückweg-Entscheidungsbaum (Vorwärts-Reparatur; Datenrücksprung nur bei Datenschaden); Neustart mit demselben Digest nach Umgebungsursache ist kein neuer Kandidat.
- **Schaltet frei:** V4 in Produktion.
- **Quelle:** `RELEASE-PROZESS.md` Abschnitt 4 (Phasen 3 und 4), 8; `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 14; `RUNBOOK-ERSTWECHSEL-V4R1.md`.

### H-20 · C · Live-Abnahme, 24-h-Beobachtung, Rückweg-Entscheidung

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Setzt H-19 voraus.
- **Tun:** Go-Kriterien G-a bis G-f innerhalb von 60 min prüfen und mit Uhrzeit vermerken; 24 h beobachten (`/gesund`, Alarm; Außenabruf wiederholt);
  bei Abweichung nach Entscheidungsbaum handeln.
- **Wo:** `docs/acc45/PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` Abschnitt 3.6; `deploy/deploy-smoke.mjs` von außen.
- **Wert:** `SMOKE OK`; Zeitgrenzen 15 min / 60 min / 24 h (O-3: bestätigen oder ändern); Widerrufbuch-Probe binnen 24 h nach T0, Nachweis binnen 48 h (H-07).
- **Vorher:** H-19.
- **Auswirkung:** Abschluss des Erstwechsels; Mindestabstand 72 h bis zum nächsten Release.
- **Rückgängig:** R0 oder Vorwärts-Reparatur, Listenzeile `gesperrt`.
- **Schaltet frei:** Folge-Releases (neue Release-ID, `NACHHOL-GO` für `v4-r1`).
- **Quelle:** `RELEASE-PROZESS.md` Abschnitt 4 (Phasen 5 und 6), Abschnitt 2 (Kadenz); `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` Abschnitt 6 (O-3).

---

## Stufe 2: Blocker des Livegangs mit echten Nutzern

Hinweis zur Aktualität: Die Quellen dieser Stufe stammen aus `EXTERNE-ABNAHMEN-UEBERGABE.md` (2026-11-03/04) und `BETREIBERAUFGABEN-RELEASE.md` (2026-11-14).
Ihr Inhalt ist hier übernommen; ob einzelne Punkte seither erledigt sind, ist nicht überprüft (**unklar**). Die Kostenhinweise der Quellen sind Hypothesen.

### H-21 · B · Monitoring und externe Alarmierung (E-8)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Kein Beleg für einen eingerichteten externen Alarm-Ping (in den Quellen unklar); nach Betreiberaussage nicht bestätigt.
- **Tun:** Uptime- und Alarmdienst wählen (Datenschutz des Dienstes prüfen lassen); externen Check einrichten; Probealarm; Test „Container gestoppt“.
- **Wo:** Dienst nach Wahl; Webhook-Adresse nur in der Produktions-`.env` (`CENTRIC_ALARM_WEBHOOK`); `docs/BETRIEB-UEBERWACHUNG.md`, `docs/INCIDENT-RUNBOOK.md`.
- **Wert:** Check höchstens im Minutentakt, Alarm bei nicht 200 oder keiner Antwort in 10 s; Alarm in höchstens 5 Minuten nach gestopptem Container.
- **Vorher:** Livegang-Kandidat; Runbook mit der reagierenden Person durchgehen.
- **Auswirkung:** Externer Dienst erhält die Erreichbarkeit der Anwendung; Kosten und Vertrag je Anbieter.
- **Rückgängig:** Check und Webhook entfernen.
- **Schaltet frei:** Betriebsabnahme 3.5 (Livegang mit echten Nutzern).
- **Quelle:** `BETREIBERAUFGABEN-RELEASE.md` Abschnitt 2; `EXTERNE-ABNAHMEN-UEBERGABE.md` Zeile E-8.

### H-22 · B · Mail und Push (E-9)

- **Status (Stand 2026-11-29):** TEILWEISE ERLEDIGT. Mailweg entschieden (2026-11-07, `docs/FREIGABEPAKET-BETREIBER.md` F.4: vorhandenes IONOS-Postfach über SMTP, kein Zusatzanbieter). Offen: SPF/DKIM/DMARC, VAPID-Schlüsselpaar, Zustelltest (Android, iOS-PWA), Stufe der Adressbestätigung.
- **Tun:** Mailanbieter inklusive AV-Vertrag, Drittlandfrage und EU-Region entscheiden; Absenderdomain mit SPF, DKIM, DMARC; VAPID-Schlüsselpaar;
  Zustelltest (Android, installierte iOS-PWA); Entscheidung zur Stufe der Adressbestätigung.
- **Wo:** Anbieter und DNS-Verwaltung; Produktions-`.env` (privater VAPID-Schlüssel nur dort).
- **Wert:** Adressbestätigung `CENTRIC_MAILBESTAETIGUNG` Vorgabe aus; Reihenfolge Pfeffer, dann `angebot`, dann `pflicht` (Stufe `angebot` vor `pflicht`).
- **Vorher:** H-23 (AV-Vertrag); Rechtsprüfung des US-Anbieters, falls gewählt (D).
- **Auswirkung:** Produktiver Mail- und Push-Betrieb; Betriebsname und Adressen gehen an den Anbieter.
- **Rückgängig:** Anbieter-Konfiguration entfernen; Adressbestätigung bleibt aus.
- **Schaltet frei:** WP-30 (Betreiberentscheidung 2026-11-03: Pflichtteil der vollständigen Produktionsfreigabe).
- **Quelle:** `ENTSCHEIDUNGSLISTE.md` Zeile E-9; `BETREIBERAUFGABEN-RELEASE.md` Abschnitt 3; `EXTERNE-ABNAHMEN-UEBERGABE.md` Zeile E-9.

### H-23 · B · Dienstleisterverträge und AV-Verträge (E-32)

- **Status (Stand 2026-11-29):** TEILWEISE ERLEDIGT. Vertrag IONOS für Server und Backup besteht. Nicht belegt: AV-Vertrag und Unterauftragsverarbeiter für Acronis, Mail, Alarmdienst.
- **Tun:** Hoster, Mailanbieter, Uptime-/Alarmdienst, Speicherziel (und bei Intelligence den KI-Anbieter) vertraglich absichern; AV-Verträge abschließen;
  Drittlandprüfung veranlassen; Unterauftragsverarbeiter benennen.
- **Wo:** außerhalb des Repositorys (Verträge); Platzhalterliste `rechtliches/PLATZHALTER.md`.
- **Wert:** Alle tatsächlich eingesetzten Dienste müssen vertraglich gedeckt sein. Die Quellen nennen Anbieter nur als Entwurf; ob sie so gewählt werden, ist offen.
- **Vorher:** Anbieterwahl (H-03, H-21, H-22).
- **Auswirkung:** Vertragsbindung und Kosten; keine kostenpflichtige Beauftragung ohne ausdrückliche Genehmigung.
- **Rückgängig:** vertragsabhängig, nicht im Repository belegt.
- **Schaltet frei:** rechtliche Kette für echte Nutzer; Eingaben für H-24 und H-25.
- **Quelle:** `BETREIBERAUFGABEN-RELEASE.md` Abschnitt 5; `EXTERNE-ABNAHMEN-UEBERGABE.md` Zeile E-32.

### H-24 · D · Rechtstexte final (E-18)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Externe Prüfung nicht beauftragt oder nicht abgeschlossen (kein Beleg).
- **Tun:** Impressum, Datenschutzerklärung, AGB und Barrierefreiheitserklärung durch Kanzlei oder Datenschutzbeauftragte(n) prüfen lassen; Betreiberangaben
  und Verantwortlichen benennen; Ergebnis freigeben.
- **Wo:** Texte im Repository (Entwurf, WP-36); Rückmeldungen bleiben beim Betreiber, nicht im Repository.
- **Wert:** 0 Platzhalter (Prüfskript), schriftliche Rückmeldung der Kanzlei, Betreiberfreigabe.
- **Vorher:** Betreiberangaben (Firma, Register, Aufsichtsbehörde, Dienstleister); H-23.
- **Auswirkung:** Rechtstexte werden verbindlich; die Website hat einen eigenen Zyklus (P2-42, F5).
- **Rückgängig:** Texte zurücksetzen; Rechtsfolge außerhalb des Repositorys.
- **Schaltet frei:** echte Nutzer (E-18 „Rechtstexte final“); technische Auslieferung ist dadurch nicht blockiert.
- **Quelle:** `EXTERNE-ABNAHMEN-UEBERGABE.md` Zeile E-18; `BETREIBERAUFGABEN-RELEASE.md` Abschnitt 6.

### H-25 · D · Arbeits- und datenschutzrechtliche Gesamtprüfung (E-30)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Externe Prüfung nicht beauftragt oder nicht abgeschlossen (kein Beleg).
- **Tun:** Prüfauftrag an Kanzlei oder Datenschutzbeauftragte(n): Zeiterfassung, Geo, Betriebsrat-Auswertung, Beschäftigtendaten, Art. 9,
  JArbSchG/MuSchG-Fragen, DSFA-Bedarf; Bestellpflicht eines Datenschutzbeauftragten prüfen lassen.
- **Wo:** außerhalb des Repositorys; Unterlagengerüste unter `extern/`.
- **Wert:** schriftliche Rückmeldung; Ergebnis beim Betreiber.
- **Vorher:** H-23 (Dienstleister und Datenflüsse), Datenflussbeschreibungen aus dem Repository.
- **Auswirkung:** kann Funktionen beschränken (z. B. Aktivierung von Geo, Betriebsrat-Sichten).
- **Rückgängig:** nicht zutreffend.
- **Schaltet frei:** echte Nutzer; E-19 bedingt die Aktivierung betroffener Funktionen.
- **Quelle:** `BETREIBERAUFGABEN-RELEASE.md` Abschnitt 6; `EXTERNE-ABNAHMEN-UEBERGABE.md` Kopf (Nachtrag E-30 bis E-32).

### H-26 · D · Externe Sicherheitsprüfung / Pentest (E-17)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Externe Prüfung nicht beauftragt oder nicht abgeschlossen (kein Beleg).
- **Tun:** Anbieter anfragen, auswählen und schriftlich beauftragen (Verschwiegenheit rechtlich prüfen); Scope festlegen; Zugänge nur über einen sicheren
  Kanal übergeben; Befunde bewerten; Zugänge des Prüfstands sperren.
- **Wo:** außerhalb des Repositorys; Prüfstand: eingefrorener Stand mit Digest und synthetischen Daten.
- **Wert:** Bericht liegt vor, 0 offene P0/P1, P2/P3 nur mit Betreiberentscheid. Ausgeschlossen: Produktion mit echten Daten, VPS-Betriebssystem, fremde Infrastruktur,
  Social Engineering, Lastangriffe außer vereinbart. Das vorhandene `PENTEST.md` (2026-09-10) ist kein aktueller Nachweis.
- **Vorher:** Staging-Abnahme (H-10) mit eingefrorenem Bild; ausdrückliche Kosten- und Vertragsfreigabe.
- **Auswirkung:** Wochen Laufzeit (Hypothese der Quelle); Kosten offen.
- **Rückgängig:** Beauftragung nach Vertrag.
- **Schaltet frei:** Livegang mit echten Nutzern; BE-2 (A2/A3 nach dem Pilot) verlangt zusätzlich eine unabhängige Sicherheitsbestätigung.
- **Quelle:** `BETREIBERAUFGABEN-RELEASE.md` Abschnitt 4; `EXTERNE-ABNAHMEN-UEBERGABE.md` Zeile E-17.

### H-27 · D · Monatsabschluss-Korrekturrevisionen, lohn-/buchhalterische Anforderungen (E-29)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Externe Prüfung nicht beauftragt oder nicht abgeschlossen (kein Beleg).
- **Tun:** Lohn-/buchhalterische Detailanforderungen an die Korrekturrevisionen (WP-16c) mit Kanzlei, Steuerberatung oder Lohnbüro klären.
- **Wo:** außerhalb des Repositorys.
- **Wert:** Anforderungsliste; die Quelle nennt Wochen Dauer und stuft E-29 als P0 ein.
- **Vorher:** WP-16, WP-16c (REVIEW).
- **Auswirkung:** bestimmt, ob Abschluss und Lohnexport so freigegeben werden können.
- **Rückgängig:** nicht zutreffend.
- **Schaltet frei:** Fertigstellung WP-16c; Teil von H-13.
- **Quelle:** `EXTERNE-ABNAHMEN-UEBERGABE.md` Zeile E-29; `work-packages.json` (E-29: BLOCKED, P0).

### H-28 · B · Pilotvertrag, Mitbestimmung im Pilotbetrieb (E-31, E-19, E-24)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Keine Erledigung belegt.
- **Tun:** Pilotbetriebe auswählen (Pilot A Pflege, Pilot B Sicherheit laut Planung); Pilotvertrag, AV-Vertrag Pilot und Testdatenregeln abschließen;
  Kunde führt die Beteiligung des Betriebsrats; Leitung bestätigt im Produkt; Ansprechpartner benennen; Pilotabschluss nach zwei Wochen ohne P0/P1 bewerten.
- **Wo:** außerhalb des Repositorys; Unterlagen `PILOT-BETRIEBSKONZEPT.md`, `PILOT-DATENSCHUTZ-RAHMEN.md`, `docs/intelligence/MUSTER-BETRIEBSVEREINBARUNG.md`.
- **Wert:** Echtdaten erst nach E-31; E-19 bedingt (Aktivierung betroffener Funktionen).
- **Vorher:** H-23, H-24, H-25.
- **Auswirkung:** Echte Nutzer eines Betriebs; Verhandlung mit dem Betriebsrat des Kunden.
- **Rückgängig:** Pilotvereinbarung nach Vertrag.
- **Schaltet frei:** Pilot mit echten Nutzern (E-24).
- **Quelle:** `BETREIBERAUFGABEN-RELEASE.md` Abschnitt 8; `EXTERNE-ABNAHMEN-UEBERGABE.md` Zeilen E-19, E-24.

### H-29 · B · Geräte- und Sichtabnahme (E-2 bis E-6, V4-4)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Keine Erledigung belegt.
- **Tun:** Geräteläufe selbst ausführen oder eine Person benennen: Android (PWA, Offline-Stempeln), iOS (PWA, Offline-Stempeln; Gerät beschaffen oder leihen),
  Tablet, Desktop, Viewports 360/390/430 px, Offline und Wiederanlauf; Geo/GPS am Einsatzort (E-4) nur als Bedingung für die Aktivierung von Geo.
- **Wo:** Geräte des Betreibers; Plan `STAGING-PLAN-V4.md` Abschnitte 6.1 und 6.2.
- **Wert:** Auswertungsvorlage aus dem Repository; automatisierte Browser- und axe-Läufe laufen autonom (Klasse A).
- **Vorher:** Staging-Abnahme E-1 mit eingefrorenem Bild (H-10).
- **Auswirkung:** Abnahmeergebnis je Gerät; Befunde werden Pakete.
- **Rückgängig:** nicht zutreffend.
- **Schaltet frei:** Livegang (E-2, E-3, E-5, E-6 blockieren); Geo-Aktivierung (E-4).
- **unklar:** `V4-4` (Browser-/Smartphone-Sichtabnahme) steht in `DEPENDENCIES.md` als `IN_PROGRESS`; ein eigenes Betreiberprotokoll dafür ist in den
  gelesenen Quellen nicht ausgewiesen. Ob V4-4 vollständig in E-2 bis E-6 aufgeht, ist offen.
- **Quelle:** `BETREIBERAUFGABEN-RELEASE.md` Abschnitt 7; `EXTERNE-ABNAHMEN-UEBERGABE.md` Zeilen E-2 bis E-6; `DEPENDENCIES.md` (V4-4).

---

## Stufe 3: vor der Produktivaktivierung neuer Funktionen

Diese Handlungen blockieren nicht den Erstwechsel (die Funktionen bleiben hinter Schaltern `AUS`), sondern ihre Einschaltung. Die zugehörigen
Entscheidungen stehen im Abschnitt „Entschieden 2026-11-29 (PR #634)“.

### H-30 · D · Rechtsprüfung Arbeitszeit-Ausnahmen (R-1 bis R-10)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Externe Prüfung nicht beauftragt oder nicht abgeschlossen (kein Beleg).
- **Tun:** Offene Rechtsfragen R-1 bis R-10 durch eine fachkundige externe Stelle (Quelle: Betreiber und Fachanwalt) beantworten lassen; Primärquellen prüfen.
- **Wo:** außerhalb des Repositorys; Fragen in `KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` Abschnitt 5.3.
- **Wert:** schriftliche Bestätigung je Frage; unbelegte Ruhezeitverkürzung bleibt unzulässig.
- **Vorher:** Entscheidungen AZ-E-A1 bis AZ-E-A5 (entschieden, Abschnitt „Entschieden 2026-11-29 (PR #634)“); offen sind nur die Rechtsfragen R-1 bis R-10.
- **Auswirkung:** Voraussetzung dafür, dass eine Ausnahmeregel den Status `rechtlich_bestaetigt` erhalten kann.
- **Rückgängig:** nicht zutreffend.
- **Schaltet frei:** Produktivaktivierung belegter Ausnahmen; Umsetzung der Datenstruktur nach Abschnitt 6.1 der Quelle.
- **Quelle:** `KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` Abschnitte 0, 5.3, 6.1; `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` ENTSCHIEDEN Nr. 8.

### H-31 · D · Datenschutz und Mitbestimmung Kleingruppen (Q-2 bis Q-4)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Externe Prüfung nicht beauftragt oder nicht abgeschlossen (kein Beleg).
- **Tun:** Fragen Q-2 (Darf der Betriebsrat personenbezogene Verteilungen sehen?), Q-3 (Mitbestimmung bei Einführung der Auswertungen, § 87 Abs. 1 Nr. 6 BetrVG nur
  benannt) und Q-4 (Aufbewahrung des Abfrageprotokolls) prüfen lassen; Angemessenheit von k = 5 für Betriebsrat und Exporte (Q-1, Wert entschieden).
- **Wo:** außerhalb des Repositorys; `KONZEPT-KLEINGRUPPEN.md` Abschnitt 0 (Rechtlich offen).
- **Wert:** schriftliche Bewertung durch Datenschutz/Rechtsprüfung; Einsicht des Betriebsrats nur auf der bestehenden Berechtigungsgrundlage.
- **Vorher:** Entscheidungen KLEINGRUPPEN-E-B2 bis E-B5 (entschieden, Abschnitt „Entschieden 2026-11-29 (PR #634)“); offen sind nur die Fragen zu Verteilungsanzeige und Protokollfrist.
- **Auswirkung:** bestimmt Verteilungsanzeige und Protokollfrist.
- **Rückgängig:** nicht zutreffend.
- **Schaltet frei:** Umsetzung der Kleingruppen-Maßnahmen (7,5 bis 13,5 Personentage laut Quelle, nicht gemessen).
- **Quelle:** `KONZEPT-KLEINGRUPPEN.md` Abschnitt 0; `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` ENTSCHIEDEN Nr. 5.

### H-32 · D · Mitbestimmung, KI-VO und DSFA für Entwurfsmodell und Intelligence

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Externe Prüfung nicht beauftragt oder nicht abgeschlossen (kein Beleg).
- **Tun:** Bewertung durch die Rechtsprüfung (E-18, E-30): § 87 Abs. 1 Nr. 2 und Nr. 6 BetrVG für Veröffentlichung und Protokolle mit Benutzerkennung;
  KI-VO (Anhang III Nr. 4, Art. 26); bei Aktivierung von Intelligence zusätzlich DSFA (E-26), KI-Verordnung und Art. 22 DSGVO (E-27).
- **Wo:** außerhalb des Repositorys; `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` Abschnitt 5.2.
- **Wert:** Ergebnis beim Betreiber. Die Quelle benennt die Normen nur und entscheidet nichts vor.
- **Vorher:** H-25.
- **Auswirkung:** kann Mitteilungstexte (E-2, 5.3) und die Aktivierungsbedingungen verändern.
- **Rückgängig:** nicht zutreffend.
- **Schaltet frei:** Aktivierung von Entwurfsmodell und Intelligence.
- **Quelle:** `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` Abschnitte 5.2, 5.3; `EXTERNE-ABNAHMEN-UEBERGABE.md` Zeile E-26.

### H-33 · C · Produktive Aktivierung neuer Funktionen

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Keine Erledigung belegt; externe Prüfung nicht beauftragt.
- **Tun:** Je Funktion ausdrückliche Produktionsfreigabe erteilen: `PLANER_AN`, Entwurfsmodell (`ENTWURFSMODELL_AN`), produktive Migration der Betriebe (je Betrieb nach Bestätigung der Leitung).
- **Wo:** Code-Konstanten und Schalter laut `RELEASE-SCHALTER.json` / `RELEASE-UNFERTIG.json`; Freigabe der Migration in der Freigabedatei des jeweiligen Releases.
- **Wert:** Alle bleiben AUS, bis die Voraussetzungen erfüllt sind (Liste siehe Entscheidung „`PLANER_AN`“ unten).
- **Vorher:** Entscheidungen E-3, E-5 und Lastgrenzen; Fertigstellung von WP-23 (Entwurfsmodell), WP-ZEIT; H-30 bis H-32; Trockenlauf, Wiederherstellung und
  Rückwärtskompatibilität je Migration.
- **Auswirkung:** Funktionen werden für echte Nutzer wirksam; Migration ändert die Plansichtbarkeit je Betrieb.
- **Rückgängig:** Schalter AUS (Entwurfsmodell: Lesepfad ignoriert die neuen Strukturen, kein Datenrückbau nötig); Migration nur innerhalb der Rückweg-Frist (E-3 offen).
- **Schaltet frei:** Planer, Entwurfsmodell, Verbessern-Übernahme für Betriebe.
- **Quelle:** `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` ENTSCHIEDEN Nr. 2, 9 und Abschnitte 3.1 bis 3.4; `RELEASE-UNFERTIG.json`; `WP-I7-nachweis.md` (Vor der Freigabe von `PLANER_AN`).

---

## Stufe 4: Workflow-Patches (der Betreiber bündelt Änderungen unter `.github/workflows/`)

Hintergrund: Das Maschinenkonto ändert keine Dateien unter `.github/workflows/` (Entscheidung N-1; `workflow-patches/gate-ew3/README.md`). Patches liegen als Text
in den Nachweisen. Die vorläufigen Einträge in `pruefungen/ci-abdeckung-ausnahmen.json` entfallen, sobald der jeweilige Schritt im Workflow steht.

### H-34 · B · Workflow-Patches in `pruefung.yml` (K4, RST-5, E2E-Fehlerkontext)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Keine Erledigung belegt.
- **Tun:** Fünf Schritte in `.github/workflows/pruefung.yml` ergänzen: `pruefung:k4-altbestand` (K4-P3), `pruefung:k4-vorwaerts-reparatur` (K4-P4),
  `pruefung:k4-heuristik-zaehler` (K4-P2), `pruefung:rst5-migrationsprobe` (RST-5) und im Job `browser-abnahme` den Upload von `error-context.md` bei E2E-Fehlschlag.
- **Wo:** GitHub, Datei `.github/workflows/pruefung.yml`; Texte in `K4-P2-nachweis.md` (CI), `K4-P4-nachweis.md` (CI), `RST-5-nachweis.md` Abschnitt 4,
  `WP-I7-nachweis.md` Abschnitt „E2E-Stabilisierung“.
- **Wert:** Pfad `e2e/ergebnisse/artefakte/**/error-context.md` zusätzlich zu `e2e/ergebnisse/axe` und `e2e/ergebnisse/ergebnis.json`. Danach die Einträge in
  `pruefungen/ci-abdeckung-ausnahmen.json` entfernen.
- **Vorher:** H-01; Patch-Text je Quelle prüfen (K4-P3-Text steht laut Ausnahme „in der PR-Beschreibung“, nicht im Repository: **unklar**).
- **Auswirkung:** Mehr Prüfungen in der CI (Laufzeit, z. B. RST-5 etwa 2 Minuten); E2E-Fehlerkontexte werden als Artefakt hochgeladen.
- **Rückgängig:** Schritt wieder entfernen und den Ausnahmeeintrag zurücksetzen.
- **Schaltet frei:** Vollständige CI-Abdeckung der genannten Prüfungen.
- **Quelle:** `K4-P2-nachweis.md` Abschnitt CI; `K4-P4-nachweis.md` Abschnitt CI; `RST-5-nachweis.md` Abschnitte 3 und 4; `WP-I7-nachweis.md` (E2E-Stabilisierung);
  `pruefungen/ci-abdeckung-ausnahmen.json`.

### H-35 · B · Weitere Workflow-Patches (Website W3b, RST-3)

- **Status (Stand 2026-11-29):** TATSÄCHLICH OFFEN. Keine Erledigung belegt.
- **Tun:** `lieferkette.yml` (Job `caddy-vorlage`, Caddy-Rauchtest der Website-Site-Datei) und `betrieb-deploy.yml` (shellcheck `deploy/website/*.sh`) ergänzen; neuen Workflow
  `review-nachweis.yml` (REVIEW-NACHWEIS je Merge) einrichten.
- **Wo:** `WEBSITE-W3b-nachweis.md` Abschnitt 4; `RST-3-nachweis.md` Abschnitt 4.
- **Wert:** Für `review-nachweis.yml`: Maschinenkonto mit Recht zum Schreiben auf den Integrationsbranch, kein `workflow`-Scope nötig; Push muss vom Branch-Schutz
  für das Maschinenkonto zugelassen sein, sonst als PR (`RST-3-nachweis.md` Hinweis (a)).
- **Vorher:** H-01 (Vertrag zwischen Branch-Schutz und Maschinenkonto klären).
- **Auswirkung:** Website-Prüfung in der CI; automatische Review-Nachweise für G2 und Sammelbelegliste.
- **Rückgängig:** Workflow bzw. Schritt entfernen.
- **Schaltet frei:** G2-Nachweise ohne Einzelquittung (Ziel-Zustand P2-47); Website-Qualitätssicherung.
- **Quelle:** `WEBSITE-W3b-nachweis.md` Abschnitt 4; `RST-3-nachweis.md` Abschnitt 4.

### H-36 · B · Workflow-Härtung `deploy.yml` (REL-2, Anhang A)

- **Status (Stand 2026-11-30):** TATSÄCHLICH OFFEN. Neu: A.1, A.2 (mit Digest-Abgleich gegen die Freigabedatei) und A.4 liegen als
  Patch, Vollfassung, Testplan und Rückbau unter `docs/acc45/workflow-patches/rel-2/` bereit, mit Strukturtest
  (`pruefungen/workflow-patch-rel2.test.js`, `npm run pruefung:staging-o2`). Nicht übernommen; Übernahme nur durch Sie (Block 1, Nr. 1.1 im
  Abschnitt „Release-Ablauf ab R2“).
- **Tun:** Entscheiden, ob und wann der Vorschlag A.1 bis A.5 (Concurrency, Gate-Job `release-gate`, Smoke von außen, Bau nur aus `main`, keine Zeitpläne) als eigener PR mit
  Sicherheitsreview umgesetzt wird.
- **Wo:** `.github/workflows/deploy.yml`; Vorschlag in `RELEASE-PROZESS.md` Anhang A.
- **Wert:** nicht umgesetzt; REL-2 steht im Status BLOCKED.
- **Vorher:** H-01; Sicherheitsreview; Aktivierung nur nach Erstwechsel (Stufe 3 der Automatisierung braucht gesonderte Freigabe).
- **Auswirkung:** Der Workflow `deploy.yml` steuert den Produktionsweg; jede Änderung ist sicherheitskritisch.
- **Rückgängig:** Revert des PR.
- **Schaltet frei:** Release-Gate im Workflow selbst statt von Hand (REL-2, REL-3, REL-4).
- **Quelle:** `RELEASE-PROZESS.md` Anhang A und Abschnitt 7; `work-packages.json` (REL-2, REL-3, REL-4: BLOCKED).

---

## Vollauslieferung (Stand 2026-11-29 abends)

Betreiberauftrag 2026-11-29 abends: vollständiges CENTRIC mit allen Funktionen und V4-Design auf dem bestehenden IONOS-Server unter der
bestehenden App-Domain; danach Prüfung am ausgelieferten Stand mit synthetischen Daten, Playwright und den vorhandenen Prüfwerkzeugen
(Fehler reproduzieren, beheben, erneut ausliefern, nachprüfen). Dies ist **keine zweite Liste**: Die Schritte unten sind die Reihenfolge der
Handlungen, die nur der Betreiber ausführen kann, mit Verweis auf die ausführliche Handlung (H-nn) und die bestehenden Abschnitte
(`RELEASE-PROZESS.md` Abschnitt 4, `RUNBOOK-ERSTWECHSEL-V4R1.md`, `BETREIBER-ANLEITUNG-ERSTRELEASE.md`); nichts davon wird hier kopiert.
Hosts, Adressen und Werte stehen bewusst nicht im Dokument (Werte nur über sichere Kanäle). Claude bereitet alles ausführbar vor und führt
keinen Merge nach `main`, keinen Bildbau, keine Auslieferung und keinen Workflow-Start aus.

**Stand der Vorbereitung (Zahlen, `RELEASE-PROZESS.md` Abschnitt 4, Trockenlauf-Stand):** Kandidat noch nicht geschnitten; Trockenlauf auf `e01629d6`: G8-Vorschau 16 und G9-Vorschau 11 Blocker
(Annahmen/Fertigstellung, H-13), G5 zehn betroffene Startschreibvorgänge, neun Vorlagen mit Hash. Der Außenabruf ist `deploy/deploy-smoke.mjs`
(`RUNBOOK-ERSTWECHSEL-V4R1.md` Abschnitt 9).

**Offene Voraussetzungen in anderen Pull Requests (Stand 2026-11-29, per `gh pr view` gelesen):**
(1) PR #663 (Playwright-Gerüst für den echten Server: `npm run e2e:echtserver`, die Umgebungsvariablen `E2E_BASIS_URL` und `E2E_ECHTSERVER_BESTAETIGT`,
`WP-33-PLAYWRIGHT-AXE.md` Abschnitt 7) ist seit 2026-11-29 **gemergt**; das Skript `e2e:echtserver` steht in `package.json`. V-11 Punkt 3, V-12 und
Runbook Abschnitt 9 Punkt 3 sind damit verfügbar (Stand der Prüfung: der Kopf, auf dem dieser Abschnitt steht).
(2) **Entschieden 2026-11-30 (Weg C):** PR #658 (`CODEOWNERS` für `main`) ist geparkt. `CODEOWNERS` kommen zusammen mit dem Release-PR (V-5) nach `main`
(`BETREIBER-ANLEITUNG-ERSTRELEASE.md` 5.2, OF-6). V-5 hängt deshalb nicht an #658: beim Release-PR erzwingt GitHub keine Code-Owner-Freigabe (CODEOWNERS fehlen auf `main`; GitHub liest sie aus dem Zielbranch); ob GitHub sonst eine Freigabe erzwingt, hängt vom Ruleset ab (Soll laut `BETREIBER-BRANCHSCHUTZ.md` §5: 0 Freigaben oder 1 mit Admin-Bypass; Live-Zustand nicht geprüft). Die
Ersatzprüfung (unabhängige Prüfung und Ihre ausdrückliche Freigabe des exakten Kopfs vor dem Merge) ist Verfahren, nicht technisch erzwungen; der Kopf-Pin bindet nur den SHA. V-8 (Listen-PR, Freigabedatei-PR) folgt erst nach
dem Release-Merge und braucht dann den Code-Owner-Review als Nicht-Autor.

**Ausführungsreihenfolge des ersten Wechsels (Weg C; Verweise statt Kopie, Einzelheiten je V-Schritt):**

| Nr | Schritt (wer) | Erfolgskriterium | Verweis |
|---|---|---|---|
| 1 | Workflow-Patches GATE-EW3 und RST-5 als PR gegen `integration/release-v4` mergen (Betreiber), **vor dem Schnitt**: G10 lässt nach dem Kandidaten nur `docs/acc45/releases/` und `deploy/FREIGEGEBENE-IMAGES.md` zu | `staging-gate.yml` auf `integration/release-v4` enthält `migrationsprobe` | V-4 (H-08, H-09) |
| 2 | Zugang und 2FA des Betreibers (V-0a), Sicherung außer Haus des Altbestands, Restore-Probe und Widerrufbuch-Probe (Betreiber); **ohne** die Probe K0–K11: K4 und K6 brauchen den Kandidaten-Digest, den erst Schritt 5 liefert | Zugang mit Faktor bewiesen; Sicherung jünger als 26 h; drei Statusdateien | V-0, V-0a, V-2, Anleitung 6.1–6.4 und 6.6 |
| 3 | Schnitt: Trockenlauf des Werkzeugs auf dem endgültigen Integrationskopf, dann `release-kandidat.mjs --anlegen --ausfuehren` nur auf Ihren Auftrag (Claude) | `release/rc-v4-r1` gepusht, Entwurfs-PR gegen `main`, CI auf dem exakten Kopf grün | Anleitung 7.1 |
| 4 | rc-PR: unabhängige Prüfung, Freigabe des exakten Kopfs, „Ready for review“, Merge mit Kopf-Pin (Betreiber) | `origin/main` = Merge-Commit M; CI auf M grün (G1); danach nichts weiter nach `main` bis zum Bildbau | V-5 (H-14), Anleitung 7.2 |
| 5 | Workflow `Auslieferung`, Branch `main`, `bauen=true`, `ausliefern=false` (Betreiber) | Digest, Label `revision` = M, Provenienz; Vorprüfung `vorpruefungOk: true` | V-6 (H-15), Anleitung 8 |
| 6 | Staging-Gate am Digest (Betreiber) | S1–S6 und `migrationsprobe` `ok` | V-7 (H-10) |
| 7 | Probe K0–K11 auf einer Kopie, **nach dem Bildbau** (K4 und K6 brauchen den Kandidaten-Digest aus Schritt 5: Anleitung 6.5, OF-4, 8.2); K4 liefert den Migrationsbericht, den die Freigabedatei in Schritt 8 braucht (V-8, Anleitung 10) (Betreiber) | Probe bestanden; K4-Migrationsbericht liegt vor; K6/K7 ausgewertet | H-06, Anleitung 6.5 und 10 |
| 8 | Listen-PR (`FREIGEGEBENE-IMAGES.md`) und Freigabedatei-PR, **erst nach dem rc-Merge** (Claude legt an, Betreiber Code-Owner-Review als Nicht-Autor und Merge) | Endprüfung Exit 0 auf `main`-HEAD | V-8 (H-16, H-17), Anleitung 9 |
| 9 | Server vorbereiten, Umgebung `produktion` (Betreiber) | Anmeldung des Workflows, Inventur am Wechseltag ohne Abweichung | V-9, Anleitung 12 und 14.0 |
| 10 | Trockenlauf: Workflow `Auslieferung` mit `trocken=true` (ändert nichts, der Dienst läuft weiter; `deploy/deploy.sh` prüft nur Liste, Sperre, Status, `.env`, Docker und Digest und verlangt lediglich, dass ein `data/` existiert, ohne dessen Inhalt zu lesen; er braucht deshalb V-3 nicht und steht vor dem Beiseitelegen) (Betreiber, Claude liest den Plan) | Plan zeigt Ziel = Digest, Commit = M | V-10 (H-19), Anleitung 14.1 |
| 11 | Pfad 0 und echte Auslieferung nach `vorlagen/K4-NEUSTART-NACHWEIS.md` Abschnitt 4 (dort tragen die Schritte die Nummern **S-1 bis S-9**; S-1 bedeutet dort „Abschnitte 1–3 und N-Punkte vollständig ohne Widerspruch“, **nicht** „Dienst anhalten“): S-1 und S-2 (Formular vollständig; **S-2:** Dienst anhalten und Sicherung erneut prüfen), S-3 (`data/` beiseitelegen, neues leeres `data/`), S-4 (`zustand/`), S-5 (Konfiguration, Schlüssel, `CENTRIC_PFEFFER` unverändert); nach Ihrem Wort „Auslieferung freigegeben“ echt mit `trocken=false` (= S-6, T0 notieren), dann S-7 bis S-9 (Betreiber) | `SMOKE OK`, Container healthy, `env digest=<digest>` im Protokoll; S-1…S-9 abgehakt; Abbruch vor T0 nach Runbook 8 (A-VOR) | V-3, V-10, K4-NEUSTART-NACHWEIS §4 (S-1 bis S-9), Anleitung 14.2 |
| 12 | Außen-Smoke `CENTRIC_SMOKE_BASIS=https://<app-domain> node deploy/deploy-smoke.mjs`, Go-Kriterien G-a bis G-f in 60 min (Betreiber) | `SMOKE OK` von außen | V-11, Runbook 9 |
| 13 | Betreiberzugang mit 2FA am neuen Bestand, Testbetrieb und Testzugänge anlegen, Live-QA starten (Betreiber, dann Claude) | Zugang mit Faktor; `npm run e2e:echtserver -- --trocken`: „Umgebung in Ordnung“ | V-0a (S-7), V-12, V-11 (3) |


### V-0 · Rückfrage und Annahme „Pfad 0“: Altdaten werden beiseitegelegt, nicht gelöscht, nicht migriert (bitte bestätigen)

- **Annahme (Claude, ohne Freigabe):** Ihr Auftrag „Vorhandene Daten werden erhalten“ und Ihre Entscheidung vom 2026-11-25 („V4-Neustart sauber;
  `data/` wird beiseitegelegt, kein `rm`; keine Löschung ohne Freigabe“, `RUNBOOK-ERSTWECHSEL-V4R1.md` Abschnitt 8, K4 Pfad 0) werden so gelesen: Der
  heutige Bestand von `274bfa0b` bleibt **erhalten**, indem `data/` beiseitegelegt (verschoben) wird; V4 startet mit leerem `data/`. Eine Migration der
  Altdaten in V4 ist **nicht vorgesehen**, solange Sie nichts anderes sagen. Gelöscht wird nichts; Löschen des beiseitegelegten Bestands braucht eine eigene Freigabe.
- **Rückfrage (eine Antwort genügt):** (a) Bestätigen Sie „beiseitelegen, nicht migrieren“? Oder (b) soll der Altbestand doch in V4 übernommen werden
  (dann gilt der Migrationsweg mit Wiederholung der Probe K0–K11 und G5 für echte Daten statt Pfad 0; deutlich größerer Aufwand und Zeitbedarf)?
  Zusätzlich: Gehören die heutigen Betreiberzugänge (Betreibercode, Verwalterschlüssel, Betreiber-2FA) zum Beiseitelegen? Sie liegen in `data/` und
  gehen mit beiseite; der Weg für Betreiberzugang und Pflicht-2FA muss vor T0 nachgewiesen sein (Runbook Abschnitt 8, `ENTSCHEIDUNGSLISTE.md` Nachtrag 2026-11-25 b).
- **Wo:** Antwort im Gespräch; Festhalten in `ENTSCHEIDUNGSLISTE.md` und im Freigabeantrag (H-17).
- **Voraussetzung:** keine. **Erfolg:** Annahme (a) bestätigt oder (b) ausdrücklich verlangt.
- **Schaltet frei:** H-17, H-19 (Art des Wechsels), V-3 (Sicherung vor dem Beiseitelegen). **Rückweg:** Abbruch vor T0 (A-VOR) legt `data/` zurück (Runbook Abschnitt 8).

### V-0a · Neuen Betreiberzugang mit Pflicht-2FA anlegen und beweisen (Voraussetzung Z-A2, vor dem Beiseitelegen von `data/`)

Nachweis der Vorbereitung (Claude, nur synthetisch, 2026-11-29): Der Weg „leere Ablage → Ursprungsschlüssel → eigener Faktor → Betreibercode → Betreiber-Faktor →
Anmeldung → Wiederherstellungscode → alter Code abgewiesen“ lief lokal gegen einen echten Server (`node server.mjs`, `NODE_ENV=production`, leere
Wegwerf-Ablage, Neustart auf derselben Ablage eingeschlossen) mit 26 von 26 Prüfpunkten; das war ein Wegwerfskript gegen einen echten `node server.mjs`
und liegt nicht im Repository. Der Repository-Test `pruefungen/za2-betreiberzugang-neustart.test.js` (10 Prüfungen, ohne Netz) ruft dagegen die Handler direkt auf
(Handler-Test, kein Port, kein gestarteter Server) und bildet dieselbe Folge nach. Das ersetzt **nicht** Ihre Probe auf
dem Server und hakt Z-A2 nicht ab; das tun Sie.

**Wichtig vorab (aus dem Nachweis):** Die Betreiberkonsole ist erst nach der Anmeldung erreichbar, und die Anmeldung verlangt in Produktion schon den zweiten Faktor.
Den **ersten** Faktor richten Sie deshalb **vor** der Anmeldung ein: für den Ursprungsschlüssel in der Browser-Konsole (Schritte 2 und 3), für den
Betreibercode auf der Startseite (Schritt 4). Das ist Absicht und keine Sackgasse; ein Betreibercode ohne Faktor bekommt in Produktion keine Sitzung.

**Umgebungsvariablen (nur Namen, Werte nie hier):** `CENTRIC_ADMIN` (gesetzt, Z-A1), `CENTRIC_PFEFFER` (gesetzt und **unverändert**, S-5; ohne ihn lässt sich
kein Faktor einrichten, Fehler 503), `NODE_ENV=production` (kommt aus dem Bild, nicht aus der `.env`; `CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT` ist in Produktion
wirkungslos, die Pflicht gilt immer), `CENTRIC_VERTRAUTE_PROXYS` (wie bisher). Prüfen ohne Werte: Der Umgebungsbericht (Schritt 3) zeigt je Name nur ja oder nein.

**Vorher bereitlegen:** eine Authenticator-App auf dem Telefon; einen sicheren Ablageort (Papier im Tresor oder verschlüsselter Passwortmanager; die
Wiederherstellungscodes **nicht** im selben Eintrag wie den Betreibercode). **Nie** in Repository, Chat, Ticket, Mail oder Protokolle: Ursprungsschlüssel,
Betreibercode, Faktor-Geheimnisse (die 32 Zeichen für die App), Wiederherstellungscodes. Ein Wert, der doch dort landet, gilt als offengelegt (neu anlegen).

**Ablauf (erst auf einer leeren synthetischen Ablage, z. B. im Staging oder lokal; danach genauso nach dem Beiseitelegen, Schritt S-7):**

1. Auf `https://<app-domain>/` die Browser-Entwicklerwerkzeuge öffnen (Taste F12, Reiter „Konsole“). Verlangt der Browser, dass Sie erst „allow pasting“ tippen, tun Sie das.
   Die Zeilen unten fragen Werte per Fenster ab; sie stehen so nicht im Skript. Nach dem Ende die Seite neu laden (dann sind alle Werte aus dem Speicher des Tabs weg).
2. **Faktor für den Ursprungsschlüssel einrichten.** Einfügen und Enter:

       var h = { "content-type": "application/json", authorization: "Bearer " + prompt("Ursprungsschlüssel (CENTRIC_ADMIN)") };
       var g = await (await fetch("/einrichten/zweifaktor", { method: "POST", headers: h, body: JSON.stringify({ aktion: "beginnen" }) })).json();
       alert("In der App als Schlüssel eingeben (manuell, nur dieses eine Mal sichtbar): " + g.geheimnis);

   In der App ein neues Konto „CENTRIC Verwalter“ mit diesem Schlüssel anlegen (zeitbasiert). Dann den angezeigten 6-stelligen Code bestätigen:

       var f = await (await fetch("/einrichten/zweifaktor", { method: "POST", headers: h, body: JSON.stringify({ aktion: "bestaetigen", zweifaktor: prompt("Code aus der App") }) })).json();
       prompt("Zehn Wiederherstellungscodes: jetzt abschreiben und ablegen (Strg+C, dann Tresor)", (f.wiederherstellung || []).join("  "));

   **Erfolg:** Es erscheinen zehn Codes. Erscheint eine Meldung statt der Codes, siehe „Wenn etwas hakt“.
3. **Betreibercode anlegen** (Ursprungsschlüssel plus **neuer** Code aus der App; ein Code gilt nur einmal, also die nächsten 30 Sekunden abwarten):

       var a = await (await fetch("/einrichten", { method: "POST", headers: h, body: JSON.stringify({ name: "Betreiber", bestand: "betreiber-v4", rolle: "betreiber", person: null, betrieb: 0, zweifaktor: prompt("Neuer Code aus der App") }) })).json();
       prompt("Betreibercode (nur dieses eine Mal sichtbar): in den Tresor", a.zugangscode || JSON.stringify({ fehler: a.fehler }));

   **Erfolg:** Ein Code in der Form `XXXX-XXXX-XXXX`. Den Zustand der Umgebung prüfen Sie danach mit einem weiteren neuen Code:
   `fetch("/einrichten/umgebung", { headers: { ...h, "x-centric-zweifaktor": prompt("Neuer Code aus der App") } }).then(r => r.json()).then(a => alert(JSON.stringify(a.umgebung)))`;
   `pfeffer`, `ursprungsschluessel` und `zweifaktorPflicht` müssen `true` zeigen (Werte erscheinen nie).
   Optional (empfohlen; ob `CENTRIC_ADMIN` bleibt, entscheiden Sie nach S-7): ein benanntes Verwalterkonto über `POST /einrichten/verwalter` mit `{ neuerName: "<Name>", tage: 365, zweifaktor: "<neuer Code>" }`
   (`BEREITSTELLUNG.md` Abschnitt 5.1); der `V-`-Schlüssel braucht danach seinen eigenen Faktor.
4. **Faktor für den Betreibercode einrichten.** Seite neu laden, Startseite: „Ich habe einen Zugangscode“, dann unten „Zweiten Faktor einrichten oder verwalten“ (**nicht** „Betreiberkonsole“; dort gibt es diesen Knopf nicht).
   Betreibercode einfügen, „Stand abfragen“ (Erwartung: „nicht eingerichtet“ und Pflicht), „Einrichten“, das angezeigte Geheimnis als **zweites** Konto „CENTRIC Betreiber“ in die App eingeben,
   den Code aus der App eintragen, „Mit Code bestätigen“. **Erfolg:** Zehn Wiederherstellungscodes erscheinen (nur jetzt) und die Zeile zeigt nur „Stand: eingerichtet“. Die Zahl („· 10 Wiederherstellungscodes übrig“) erscheint erst nach erneutem „Stand abfragen“. Codes ablegen, dann die Seite verlassen.
   Der Feldhinweis zu „Zweiten Faktor einrichten oder verwalten“ nennt den Betreiber nicht; das ist eine Bedienlücke, die Anleitung gilt trotzdem (der Hinweis wird bewusst nicht im Code geändert, siehe Offene Punkte).
5. **Anmelden mit Faktor.** Startseite, unten „Betreiberkonsole“, Betreibercode eingeben, „Anmelden“. Es erscheint (erst jetzt) das Feld „Code aus der Authenticator-App“; den aktuellen Code eintragen, „Anmelden“.
   **Erfolg:** Die Betreiberkonsole öffnet sich. Ohne Code, mit falschem Code oder mit einem schon benutzten Code öffnet sich nichts (das ist richtig). Vor einer zweiten Anmeldung 30 Sekunden warten.
6. **Wiederherstellungscode-Pfad (einmal prüfen, verbraucht genau einen Code).** Abmelden (in der Seitenleiste nur ein Symbolknopf ohne Beschriftung; Titel und Zugänglichkeitsname „Abmelden“), wieder Schritt 5, im Feld „Code aus der Authenticator-App“ statt der 6 Ziffern einen der
   zehn Wiederherstellungscodes eintragen. **Erfolg:** Die Konsole öffnet sich; derselbe Code ein zweites Mal wird abgewiesen. Den benutzten Code im Ablageort durchstreichen (noch neun).
7. **S-8, Altzugang-Gegenbeweis ohne Notieren des Codes.** Erst **nach** dem Beiseitelegen (S-3) und dem Start (S-6): Startseite, „Betreiberkonsole“; den **alten** Betreibercode aus Ihrem Passwortmanager direkt in das Feld
   kopieren (nicht abtippen, nicht aufschreiben, nicht fotografieren), „Anmelden“. **Erfolg (= S-8 „ja“):** Meldung „Unbekannter Zugangscode“, keine Sitzung. Öffnet sich dagegen die Konsole: sofort abmelden, den Neustart **nicht** fortsetzen (Fehlerfall, Abbruchtabelle im Runbook).
   Ein Versuch genügt; mehrere falsche Versuche lösen die Anmeldebremse aus (laut `server/lib/schutz.mjs`, Zeile 322: 8 Versuche je 300 Sekunden, dann 300 Sekunden Sperre, bei Wiederholung steigend bis höchstens 7200 Sekunden). Vor dem Wechsel ist dieser Gegenbeweis mit dem echten Altcode nicht möglich (er gilt dort noch); im Probelauf ist er mit einem synthetischen Altcode belegt.

**Wenn etwas hakt:** `403` mit „einrichten“ bei Schritt 3 = der Ursprungsschlüssel hat noch keinen Faktor (Schritt 2 wiederholen); `401` mit „erforderlich“ = Code aus der App fehlt; „Dieser Code wurde schon verwendet“ = auf den nächsten
Code warten; `503` mit Hinweis auf `CENTRIC_PFEFFER` = Pfeffer fehlt oder ist geändert (nichts weiter versuchen, Pfeffer prüfen); `409` bei „Einrichten“ = eine Einrichtung läuft schon (15 Minuten warten oder offline zurücksetzen).

**Rückweg:** (1) Vor T0 jederzeit abbrechen: leeres `data/` beiseitelegen, ursprüngliches `data/` zurücklegen, `274bfa0` starten (Runbook Abschnitt 8, Pfad 0); der alte Betreiberzugang liegt dann wieder wie vorher vor.
(2) Gerät **und** Wiederherstellungscodes des Betreibercodes verloren: Dienst anhalten, `werkzeug/betreiber-2fa-zuruecksetzen.mjs --ja` mit Datenordner, Pfeffer und Betreibercode (Ablauf `docs/acc45/wp32d-nachweis.md`, Abschnitt „Wiederherstellung“).
(3) Für den Ursprungsschlüssel gibt es im Repository **kein** Offline-Werkzeug; dort sind die zehn Wiederherstellungscodes der einzige Weg. Beide Sätze Codes an getrennten Orten sichern, bevor Sie Z-A3 bestätigen.
Warum kein Ausweg über den Wert: Der Faktor hängt am Hash des Schlüssels (`server/lib/verwalter.mjs`, Zeilen 74 und 82: `zweifaktorId: hash(roh)`; `server/lib/zweifaktor.mjs` ab Zeile 363). Ein neuer `CENTRIC_ADMIN`-Wert mit Neustart ergäbe eine frische Kennung **ohne** Faktor.
`/einrichten/zweifaktor` ist von der Pflicht ausgenommen (`server/funktionen/einrichten.mjs`, Zeilen 100 bis 112 und 165 bis 168); der neue Schlüssel könnte seinen Faktor also neu einrichten. Ein Neustart mit neuem Wert ist damit ein
Notweg mit Wirkung auf die Sicherheit und braucht Ihre ausdrückliche Entscheidung. Das ist nur aus dem Quelltext gelesen, nicht ausgeführt. Ob der Betreibercode dadurch ungültig wird: nicht geprüft.
Rückweg für S-8: keiner nötig (lesende Probe, ein abgewiesener Anmeldeversuch).

**Offene Punkte (nichts angenommen):** Die Klickwege in Schritt 4 bis 6 sind aus dem Quelltext belegt (`src/main.jsx`, `src/betreiber-2fa.jsx`), die dahinterliegenden Serveraufrufe durch den Probelauf; ein
Browserdurchlauf der Oberfläche in Produktionsbauweise liegt nicht vor. Der Feldhinweis zu „Zweiten Faktor einrichten oder verwalten“ nennt den Betreiber nicht; er bleibt unverändert, weil `src/betreiber-2fa.jsx` in `pruefungen/v4-3b-einstieg.test.js` per Prüfsumme gepinnt ist. Die Anleitung führt den Hinweis.
Dass die Anmeldemaske „Betreiberkonsole“ keinen Einrichtungsknopf zeigt, ist eine Bedienlücke (kein Sicherheitsproblem); die kleinste Abhilfe wäre, den Knopf auch dort zu zeigen. Das ist nicht umgesetzt und wartet auf Ihre Entscheidung.

### V-1 · Server-Ist-Stand liefern (lesend)

- **Aktion:** Vier Ausgaben auf dem Server erzeugen und Claude übergeben (ohne `.env`-Werte): (1) `docker compose ps` im Betriebsverzeichnis,
  (2) laufender Digest (Digest = die eindeutige Prüfsumme des Bildes, geschrieben `sha256:…`; von außen nicht lesbar, `/gesund` nennt nur die Stufe). Den Weg nutzt die Inventur (Punkt 4): Sie liest die Bild-ID des Containers und danach `docker image inspect --format '{{.Id}} {{json .RepoDigests}} {{index .Config.Labels "org.opencontainers.image.revision"}}' <Bild-ID>`; `RepoDigests` ist der Digest aus der Registry, `.Image` allein ist nur die Bild-ID und kein Digest. Zusätzlich steht der Digest als Zeile `env digest=<digest>` in `betrieb-protokoll.log`,
  (3) die ersten Zeilen von `betrieb-protokoll.log` (Zeit, Skript, Ergebnis; das Protokoll, in das die Skripte jeden Wechsel schreiben), (4) die Inventur (`centric-inventur.sh`, REL-0; Einrichtung `VPS-ZUGANG-EINRICHTUNG.md`).
- **Wo:** Remotekonsole des Servers bzw. die Inventur über den Inventur-Schlüssel. **Wert:** Textausgaben, keine Schlüssel.
- **Voraussetzung:** Serverzugang. **Erfolg:** laufender Digest = Zeile `aktiv` in `deploy/FREIGEGEBENE-IMAGES.md` (Stand: `274bfa0b`); Inventur ohne Abweichung von `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` §2.1.
- **Schaltet frei:** Beurteilung von G4/G7 und H-18; ersetzt keine Prüfung. **Rückweg:** keiner nötig (lesend).

### V-2 · Sicherung, Restore-Probe, Widerrufbuch-Probe und Acronis-Befund: die drei Statusdateien

- **Aktion:** Die Nachweise nach H-04, H-05 und H-07 ablegen: `letzte-erfolgreiche.json`, `probe-status.json`, `widerrufbuch-probe-status.json` unter
  `docs/acc45/releases/v4-r1/nachweise/` (ohne Personendaten); den Acronis-Befund (Sicherungslauf und Wiederherstellungsprobe, Abschnitt „Sicherung und G6“ oben, Teile (a) bis (e)) beilegen.
- **Wo:** Server bzw. Acronis-Konsole; Dateien im Release-PR. **Wert:** Sicherung außer Haus jünger als 26 h, Restore-Probe und Widerrufbuch-Probe jünger als 35 Tage.
- **Voraussetzung:** V-0; Speicherweg nach H-03 (nicht erforderlich laut Stand). **Erfolg:** G6 liest die drei Dateien als gültig (Endprüfung Phase 2b).
- **Schaltet frei:** G6 (die Gate-Prüfung der Sicherung, gelesen in V-8), H-17, V-8. **Rückweg:** Sicherung erneut erzeugen; vor jedem Wechsel zusätzlich eine frische Sicherung außer Haus (Anleitung 14.3).

### V-3 · Pfad 0 vorbereiten: Sicherung der Altdaten vor dem Beiseitelegen und Bestandsverifikation

- **Aktion:** Vor T0 die Kopie von `data/` und `zustand/` außer Haus prüfen und die Bestandsverifikation (Punkte V-1…V-8 der Vorlage `vorlagen/K4-NEUSTART-NACHWEIS.md`, nicht dieser Liste) ausführen; dann erst beiseitelegen (verschieben auf demselben Datenträger, kein `rm`, kein `docker compose down -v`).
- **Wo:** Server; Vorlage `K4-NEUSTART-NACHWEIS.md`. **Wert:** Beiseite-Name mit Datum; `CENTRIC_PFEFFER` und Schlüssel bleiben unverändert.
- **Voraussetzung:** V-0 (a), V-2. **Erfolg:** Kopie wiederherstellbar belegt; Bestandsverifikation ohne Widerspruch (sonst Neustart abgebrochen, Befund melden).
- **Schaltet frei:** den echten Lauf von V-10 (H-19, Wechsel); der Trockenlauf braucht V-3 nicht (Tabelle oben, Schritt 10). **Rückweg:** A-VOR: leeres `data/` beiseite, ursprüngliches zurück (Runbook Abschnitt 8).

### V-4 · Workflow-Patches GATE-EW3 und RST-5 übernehmen, `STAGING_GATE_AKTIV` setzen (H-08, H-09)

- **Aktion:** Zuerst `docs/acc45/workflow-patches/gate-ew3/`, dann `docs/acc45/workflow-patches/rst-5/` in `.github/workflows/staging-gate.yml` übernehmen (PR mit Ihrem Review; das Maschinenkonto hat keinen workflow-Scope). Danach Repository-Variable `STAGING_GATE_AKTIV` = `true` setzen.
- **Wo:** GitHub, Pull Request bzw. Settings, Secrets and variables, Actions, Variables. **Wert:** Reihenfolge fest; Variable `true`.
- **Voraussetzung:** Branch-Schutz H-01 (damit die Übernahme als Pull Request mit Ihrem Review als Nicht-Autor läuft). Der PR geht gegen `integration/release-v4` (dort liegt `CODEOWNERS` schon) und muss **vor dem Schnitt** gemergt sein (Reihenfolge Nr. 1 oben); #658 wird dafür nicht gebraucht. **Erfolg:** `staging-gate.yml` enthält `migrationsprobe`; Staging-Gate startbar (nur von Hand).
- **Schaltet frei:** V-7 (Staging-Lauf, G5-Beleg). **Rückweg:** `workflow-patches/gate-ew3/RUECKBAU.md`; Variable entfernen.

### V-5 · Merge Kandidat `release/rc-v4-r1` nach `main` (Klasse C = nur nach Ihrer ausdrücklichen Freigabe; H-14)

- **Aktion:** Nach Ihrem Wort „Merge freigegeben“ den von Claude vorbereiteten Release-PR (Entwurf, Basis `main`; Anlage erst nach Ihrem Auftrag mit `release-kandidat.mjs --anlegen --ausfuehren`) als **Merge-Commit** mit Kopf-Pin mergen:
  `gh pr merge <nr> --merge --match-head-commit <40-stelliger SHA des Kandidaten-Kopfes>` (Kopf-Pin: GitHub merged nur, wenn der PR genau diesen Stand hat; Kopf-SHA aus dem PR-Text; kein Squash).
- **Wo:** GitHub, Branch `main` als Ziel. **Wert:** SHA = `kandidatCommit` der Freigabedatei. **Voraussetzung:** H-13 (G8/G9 entschieden), Gates R1–R3 (`RELEASE-GATES-R1-R2-R3.md`), unabhängige Prüfung und Ihre ausdrückliche Freigabe des exakten Kopfs (Weg C: auf `main` gibt es bis zu diesem Merge keine `CODEOWNERS`, GitHub erzwingt hier keine Code-Owner-Freigabe; kein Admin-Override; #658 geparkt).
- **Erfolg:** `main` enthält den Kandidaten; erst dann ist der Bildbau möglich. **Schaltet frei:** V-6. **Rückweg:** Revert-PR; ein gebautes Bild bleibt unverändert.

### V-6 · Bildbau (`deploy.yml`, `bauen=true`, `ausliefern=false`) und Bildangaben (Klasse C, H-15)

- **Aktion:** Actions, Workflow „Auslieferung“, „Run workflow“ auf Branch `main`, Eingaben `bauen=true`, `ausliefern=false`. Danach Digest (`sha256:…`), Commit-Label und Provenienz (Herkunftsnachweis: aus welchem Stand das Bild gebaut wurde) aus dem Lauf an Claude geben; Claude erzeugt die Bildangaben-Datei (`--bild-info`, höchstens 7 Tage alt, Anleitung Abschnitt 8) und führt die Vorprüfung (Phase 0) aus.
- **Wo:** GitHub, Actions. **Wert:** nur die zwei Eingaben. **Voraussetzung:** V-5. **Erfolg:** Bild in GHCR mit festem Digest; Label `org.opencontainers.image.revision` = Kandidat; Vorprüfung `vorpruefungOk: true`.
- **Schaltet frei:** V-7, V-8, G4. **Rückweg:** Bild nicht verwenden, Zeile `gesperrt` (eigener Listen-PR).

### V-7 · Staging-Lauf am Digest (H-10)

- **Aktion:** Workflow „Staging-Gate“ von Hand mit Eingabe `digest=<sha256:…>`; Nachweis nach `docs/acc45/releases/v4-r1/nachweise/`.
- **Wo:** GitHub, Actions. **Voraussetzung:** V-4, V-6. **Erfolg:** S1–S6 und `migrationsprobe` `ok`, Nachweis höchstens 7 Tage alt. **Schaltet frei:** V-8, G5, G6 E6/E7. **Rückweg:** keiner nötig (flüchtig, synthetisch).

### V-8 · G5-Migrationsfreigabe, Freigabedatei und Listen-PR (Klasse C, H-16, H-17)

- **Aktion:** (1) Listen-PR (Kandidat `aktiv`, `274bfa0b` `vorherig` oder `gesperrt`, voller Digest für `0861adee…`) mergen und die `vorlagenHashes` aus dem Trockenlauf quittieren. (2) **Nur Sie** committen `docs/acc45/releases/v4-r1.freigabe.json` (Entwurf legt Claude als PR an; Ihr Code-Owner-Review als Nicht-Autor auf dem letzten Kopf; wirkt erst nach dem Release-Merge, weil `CODEOWNERS` mit dem Release-PR nach `main` kommen, Weg C; beide PRs erst nach V-5) mit `migration: { freigegeben: true, abgedeckt: [W-1…W-9, STARTBLOCK], bericht }`, `rueckweg` (nur `r0`), den drei Nachweisdateien.
- **Wo:** GitHub, `docs/acc45/releases/`, `deploy/FREIGEGEBENE-IMAGES.md`. **Voraussetzung:** V-0, V-2, V-6, V-7, H-06 (Probe K0–K11, K4-Bericht für G5; nach dem Bildbau V-6), H-11 (Rückweg O-1/O-2).
- **Erfolg:** Endprüfung (Phase 2b) Exit 0 auf `main`-HEAD. **Schaltet frei:** G3, G4, G5, G6, G7, G10, V-9 und V-10. **Rückweg:** Listen-PR revertieren, Freigabedatei vor dem ersten V4-Start entfernen.

### V-9 · Server vorbereiten, Umgebung `produktion` freigeben (H-12, H-18)

- **Aktion:** Betriebsdateien des Listen-Commits auf den Server (alte mit Zeitstempel sichern), `.env` ergänzen, `zustand/` anlegen; Umgebung `produktion`: Variablen `DEPLOY_HOST`, `DEPLOY_USER`, Secrets `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` (laut lesender Abfrage 2026-11-30 schon angelegt, H-18; nur prüfen, ob sie zum Server passen); Prüferfreigabe der Umgebung `produktion` bereithalten.
- **Wo:** Server; GitHub, Environment `produktion` (Freigabeschutz belegt, H-12). **Voraussetzung:** V-8. **Erfolg:** Workflow kann sich anmelden; Trockenlauf ohne Fehler.
- **Schaltet frei:** V-10. **Rückweg:** Dateien zurückkopieren, Secrets löschen, `authorized_keys`-Zeile entfernen.

### V-10 · Auslieferung: erst trocken, dann echt (Klasse C, H-19)

- **Aktion:** Nur über den Workflow (`workflow_dispatch`, Umgebung `produktion`), wie `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 14.1 und 14.2; ein Aufruf von `deploy.sh` von Hand ist nicht vorgesehen. Zuerst der Trockenlauf (ändert nichts, zeigt nur den Plan): Actions, „Auslieferung“, „Run workflow“, **Branch `main`**, oder
  `gh workflow run deploy.yml --ref main -f bauen=false -f ausliefern=true -f digest=<sha256:…> -f bei_fehler=r0 -f trocken=true`.
  Nach dem Lesen des Plans und Ihrem Wort „Auslieferung freigegeben“ echt mit `-f trocken=false` (sonst gleiche Eingaben). In beiden Läufen wartet der Job `vps` auf **Ihre** Freigabe der Umgebung `produktion` („Review deployments“). Die Uhrzeit des echten Starts notieren (**T0**). Pfad 0: `data/` vor dem echten Lauf beiseitegelegt (V-3).
- **Wo:** GitHub, Actions. **Wert:** `bauen=false`, `ausliefern=true`, `digest=<sha256:…>` wie in der Liste, `bei_fehler=r0`, `trocken=true`, danach `trocken=false`. **Voraussetzung:** für den Trockenlauf V-8 (dort schon die Probe K0–K11 über den K4-Bericht, H-06), V-9 und die Inventur am Wechseltag (Anleitung 14.0); für den echten Lauf zusätzlich V-3 und eine frische Sicherung außer Haus. Grund: `deploy.sh --trocken` ändert nichts und verlangt nur ein vorhandenes `data/` (`deploy/deploy.sh`, Schritt 1); V-3 betrifft das Beiseitelegen von `data/`, das erst vor dem echten Lauf erfolgt.
- **Erfolg:** der automatische Funktionstest nach dem Start (Smoke) meldet `SMOKE OK`, Container healthy, Zeile `env digest=<digest>` in `betrieb-protokoll.log`.
- **Zeitkritisch nach T0 (`RUNBOOK-ERSTWECHSEL-V4R1.md` Abschnitt 3, N1 bis N4):** `t0.json` **sofort** an Claude; Merge dieser Datei **spätestens T0 + 12 h** (sonst gilt T0 als nicht belegt, Meldung A-FRIST); Widerrufbuch-Erstlauf (`widerrufbuch-sicherung.sh --erster-lauf`) **spätestens T0 + 2 h**; Widerrufbuch-Probe (`widerrufbuch-probe.sh`) **spätestens T0 + 24 h**; Merge der Nachhol-Ablage **spätestens T0 + 48 h**. Die Ausnahme gilt nur für die Release-ID genau `v4-r1` und nur bis 2026-12-31 23:59:59 UTC (Abschnitt 2, E1 und E9); zum Folge-Release mindestens 72 h Abstand (`RELEASE-PROZESS.md` Abschnitt 2, Kadenz).
- **Schaltet frei:** V-11. **Rückweg:** R0 (`deploy/abschalten.sh`), Vorwärts-Reparatur; Datenrücksprung nur bei Datenschaden (Runbook Abschnitte 4 und 6).

### V-11 · Live-Abnahme und Prüfung am ausgelieferten Stand (H-20)

- **Aktion:** Reihenfolge laut `RUNBOOK-ERSTWECHSEL-V4R1.md` Abschnitt 9: (1) Außen-Smoke über die echte Domain mit Protokolldatei, (2) Go-Kriterien G-a bis G-f in 60 Minuten, (3) mit dem synthetischen Testbetrieb `npm run e2e:echtserver` (V-12; #663 ist gemergt), (4) 24-Stunden-Beobachtung. Fehler: reproduzieren, beheben, neuer Kandidat/Bild, erneut ausliefern, nachprüfen (Kadenz `RELEASE-PROZESS.md` Abschnitt 2).
- **Zeitkritisch:** die Fristen nach T0 aus V-10 laufen parallel und gehen der Beobachtung vor.
- **Voraussetzung:** V-10; für Punkt 3 zusätzlich V-12 (PR #663 ist gemergt, siehe oben). **Erfolg:** `SMOKE OK` von außen; Go-Kriterien erfüllt; Playwright-Teilsatz grün; Alarm ruhig. **Schaltet frei:** Folge-Releases, Stufe 2 (Livegang mit echten Nutzern). **Rückweg:** R0 oder Vorwärts-Reparatur, Listenzeile `gesperrt`.

### V-12 · Testzugänge für den synthetischen Betrieb beschaffen (sicherer Kanal)

- **Zusätzliche Voraussetzung:** PR #663 gemergt (nur dort: `npm run e2e:echtserver`, `E2E_BASIS_URL`, `E2E_ECHTSERVER_BESTAETIGT`, `WP-33-PLAYWRIGHT-AXE.md` Abschnitt 7). Gegen den Code geprüft: Menüpunkt „Neuer Mandant“, Löschen im Mandantendetail, Löschlauf W-7. **Nicht gegen den Code geprüft:** Anlage von Personen und Zugangscodes je Rolle in der Konsole.
- **Aktion:** Nach dem Wechsel in der Betreiberkonsole („Neuer Mandant“) einen Testbetrieb mit Betriebsname `ZZ-E2E-<datum>` anlegen, darin je Rolle (mitarbeiter, subplaner, planer, leitung, betriebsrat) eine erfundene Person anlegen und je Person einen Zugangscode erzeugen (Konsole, Zugänge). Die Demo-Vorlage („Demo-Bestand anlegen“) füllt nur den eigenen Raum der Betreibersitzung und ist dafür ungeeignet. Die Codes geben Sie **nicht im Gespräch und nicht in Dateien des Repositorys**, sondern über den vereinbarten sicheren Kanal als Umgebungsvariable `CENTRIC_E2E_ZUGAENGE` (JSON `{"rolle":"code"}`) an den ausführenden Rechner; dazu `E2E_BASIS_URL=https://<app-domain>` und `E2E_ECHTSERVER_BESTAETIGT=<app-domain>`.
- **Offene Rückfrage:** Soll Claude den Testbetrieb samt Personen und Zugängen stattdessen selbst über die Produkt-API anlegen? Das braucht einen Betreiberzugang (mit zweitem Faktor) in der Umgebung des Prüfrechners und ist deshalb nicht vorbereitet; ohne Ihre ausdrückliche Anweisung legt Claude nichts an.
- **Testdaten befüllen (optional, für Live-QA vollständiger Abläufe):** Legen Sie den Testbetrieb in der Branche Pflege an und lassen Sie ihn leer; die fünf Rollenpersonen tragen den Vornamen `ZZ-E2E` (andere Namen oder Mailadressen außerhalb von `@example.invalid` lassen das Werkzeug abbrechen). Danach: erst `npm run e2e:echtserver-testbetrieb -- --pruefen` (liest nur und nennt, was geschrieben würde), dann mit `E2E_TESTBETRIEB_BEFUELLEN=ja npm run e2e:echtserver-testbetrieb` (zwölf erfundene Personen, zwei Einheiten, Bedarf, Plan eines künftigen, nicht freigegebenen Monats, Abwesenheiten, Vorgaben; nur über die Produkt-API mit dem Leitungszugang; ein zweiter Lauf ändert nichts). `kiSteuerung` setzt das Werkzeug nicht (Karte gesperrt, offene Betreiberentscheidung). Einzelheiten: `WP-33-PLAYWRIGHT-AXE.md` Abschnitt 7.
- **Planer im Testbetrieb einrichten (optional, für den Nutzerweg Planvorschlag/Übernahme/Rücknahme):** Der Planer ist im Code an (`PLANER_AN = true`, seit 2026-11-30), rechnet je Betrieb aber erst mit Hauptschalter, beantworteter Frage nach der Mitbestimmungsvertretung und Planerschalter. Hauptschalter und Frage stellt die Leitung seit PR `acc45/ki-steuerung-bedienweg` in der Oberfläche ein (Einstellungen → „Planer: Voraussetzungen im Betrieb“, unter der Planer-Karte; „Nein“ nur mit ausdrücklicher Erklärung; `docs/acc45/KI-STEUERUNG-BEDIENWEG.md`). Die Karte „Intelligence: Steuerung“ zeigt weiter „nicht verfügbar“. Ohne diesen Stand (vor dem Merge) setzt die Leitung des Testbetriebs sie einmal über `PUT /api/bestand` (Absicht `betrieb.an: true`, `betriebsratFrage.antwort: "nein"`, `planerSchalter.an: true`), Anleitung und Bedeutung der Antwort „nein“ in `WP-33-PLAYWRIGHT-AXE.md` Abschnitt 7 („Einrichtung eines Testbetriebs für den Planer“). „nein“ ist nur für den synthetischen Testbetrieb zutreffend; das Befüllungswerkzeug setzt diese Werte bewusst nicht. **Erfolg:** Im Monatsplan des Folgemonats zeigt „Planvorschlag“ keine fehlende Voraussetzung mehr, „Vorschlag erstellen“ liefert einen Vorschlag.
- **Wo:** Betreiberkonsole der App; Umgebung des Prüfrechners. **Wert:** Codes nur dort; die Suite prüft, dass jeder Zugang zu einem Betrieb mit dem Präfix `ZZ-E2E-` gehört, und bricht sonst ab.
- **Voraussetzung:** V-10 und #663 (s. o.). **Erfolg:** `npm run e2e:echtserver -- --trocken` meldet „Umgebung in Ordnung“. **Schaltet frei:** V-11 (3).
- **Aufräumen:** Der Löschlauf für abgelaufene Testbetriebe (W-7) erfasst nur selbst angelegte Testbetriebe (`t-`-Raum, Status `test`); den Betreiber-angelegten Testbetrieb `ZZ-E2E-…` löschen Sie nach der Abnahme in der Betreiberkonsole (Mandant öffnen, Knopf „Löschen“, zur Bestätigung den Mandantennamen eingeben; der Datenraum wird mitgelöscht) und widerrufen die Codes. **Rückweg:** Codes widerrufen, Raum löschen.

---

## Release-Ablauf ab R2 (Modell B, Ziel-Zustand, noch nicht wirksam)

Grundsatzentscheidung des Betreibers 2026-11-30: Ab R2 führt Claude als Release Manager (`centric-dev-bot`, Skill
`.claude/skills/centric-release-manager/SKILL.md`) den Release-Weg über die vorhandenen Werkzeuge aus; Sie geben auf GitHub frei.
Für `v4-r1` gilt unverändert die Ausführungsreihenfolge oben (Schritte 1 bis 13). Rollen und Wirksamkeitsbedingungen:
`RELEASE-PROZESS.md` §3 und §7 (Fortschreibung 2026-11-30). Die Einzelfragen der Entscheidungsvorlage (E-1 bis E-10 im
Release-Manager-Plan) sind hier nicht als entschieden dargestellt; E-8 (G10-Verschärfung) ist ausdrücklich offen.

**Einmalig (Block 1, wirksam ab R2; Vorschläge, nichts davon ist ausgeführt):**

| Nr | Was | Wo | Erfolg | Rückweg |
|---|---|---|---|---|
| 1.1 | Workflow-Patch REL-2 übernehmen (H-36) | `docs/acc45/workflow-patches/rel-2/README.md` (Weg A Web-Editor oder Weg B `git apply`), PR gegen `integration/release-v4` | CI grün; im PR nur `.github/workflows/deploy.yml` | Revert-PR |
| 1.2 | `STAGING_GATE_AKTIV` dauerhaft `true` | Repository-Variablen (Inhaber) | Variable steht auf `true` | Variable löschen |
| 1.3 | Actions-Einstellungen bestätigen: Workflow-Rechte „Read repository contents“, „Allow GitHub Actions to create and approve pull requests“ aus | Settings → Actions → General (für das Maschinenkonto nicht lesbar) | Angabe an Claude | – |
| 1.4 | Token des Maschinenkontos ohne `gist` neu ausstellen | Arbeitsrechner, als `centric-dev-bot` | `gh auth status` ohne `gist` | Scope wieder hinzufügen |
| 1.5 | Gate-Änderung G10 (nur falls E-8 = ja) und diese Doku freigeben | PR-Review | gemergt | Revert |
| 1.6 | Nach `NACHHOL-GO` von `v4-r1`: Entscheidung E-6 (`update`-Regel auf `main`) umsetzen; Pflicht-Checks als `required_status_checks` im `main`-Ruleset | Ruleset bearbeiten | `node werkzeug/branchschutz-pruefen.mjs --soll` Exit 0 | Ruleset-Änderung zurücknehmen |
| 1.7 | Wirkungstests T-1 bis T-6 einmal begleiten (T-2/T-3 im `TESTPLAN.md` von REL-2) | – | Protokoll | – |

Voraussetzung aus Block 0 (unabhängig von Modell B, schon H-01): Ruleset für `integration/release-v4` (Löschen, Force-Push,
Pull-Request mit Code-Owner-Review). Lesend am 2026-11-30: `integration/release-v4` hat keine Regeln, die Soll-Prüfung endet mit Exit 1.

**Je Release ab R2 (verbleibend bei Ihnen, geschätzt, nicht gemessen):**

| Sitzung | Handlung | Dauer |
|---|---|---|
| A | rc-PR ansehen (Files changed, Bericht über geänderte CODEOWNERS-Pfade), **Approve** am exakten Kopf | 5 bis 15 min |
| B | drei Statusdateien hochladen; Annahme-Gründe für offene Sicherheitsbefunde, falls vorhanden; Freigabe-PR **Approve**; Server-Freigabeliste ersetzen; Umgebung `produktion` **Approve** | 10 bis 20 min |

Der Ablauf hält an und meldet sich bei Ihnen bei jedem Anhaltepunkt (Skill Abschnitt 3: fehlgeschlagenes Gate, offene Risikoannahme,
kritischer Sicherheitsbefund, unerwartete Änderung des Release-Inhalts, irreversible Datenoperation, abweichende Sperren). Die
Entwicklung auf `integration/release-v4` läuft davon unberührt weiter. Rückkehr zum heutigen Verfahren ist jederzeit möglich.

---

## Entschieden 2026-11-29 (PR #634)

Verbindliche Betreiberentscheidungen zu den Entscheidungsvorlagen aus PR #634. Dieser Abschnitt ersetzt die frühere Liste „Offene Entscheidungen“ (Gruppen 1 bis 4, Teil A/B): Nichts hier Entschiedenes wird erneut als offen geführt. Eine Produktentscheidung ist keine Umsetzungsfreigabe und keine Produktivfreigabe: V4.1- und V4.2-Entscheidungen werden erst in der jeweiligen Version umgesetzt. Es gibt keine neue Backlog-Struktur; Pakete und Status stehen weiter nur in `work-packages.json`.

**Kennungen.** Kollidierende Kennungen tragen ein fachliches Präfix (z. B. ENTWURF-E-3, KENNUNG-E-5, MITTEILUNG-E-2, KLEINGRUPPEN-E-B1, AZ-E-A1, LOHN-A-6, WP14C-F6a, WP15-F15-2, WP19.1-PW-1, B4-1). In `work-packages.json` tragen E-3/E-5/E-2 teils andere Pakete (Geräteprüfung iOS/Tablet).

**Statusbegriffe** (je Frage mindestens einer, bei zwei Dimensionen beide):

| Status | Bedeutung |
|---|---|
| ENTSCHIEDEN | Der Betreiber hat entschieden; nichts mehr zu entscheiden. |
| TECHNISCH DELEGIERT | Claude prüft oder setzt um und belegt es; der Betreiber muss nichts tun. |
| EXTERNE BESTÄTIGUNG OFFEN | Eine Fachperson (Lohnbüro, Steuerberatung, Kanzlei) muss bestätigen; Anfragepakete am Ende. |
| TATSACHENINFORMATION FEHLT | Nur der Betreiber kennt die Tatsache (keine Entscheidung). |
| PRODUKTIVFREIGABE OFFEN | Aktivierung für echte Nutzer nur nach ausdrücklicher Betreiberfreigabe. |

**Stufen** (nur die zutreffende wird genannt): Produktentscheidung getroffen · Umsetzung genehmigt · implementiert · fachlich geprüft · für Release freigegeben · produktiv aktiviert. Hier erreicht keine Zeile mehr als „Umsetzung genehmigt“; „implementiert“ und höher belegt `work-packages.json` je Paket.

**Hinweis** vergleicht mit der früheren Quellenempfehlung dieses Dokuments: „folgt der Quelle“ oder „weicht ab: Grund“.

| ID | Fachliches Präfix und Kurzbezeichnung | Entscheidung | Status | Version | Hinweis |
|---|---|---|---|---|---|
| 1 | LOHN-V4.0 · V4.0-Umfang | Option A: V4.0 ohne Lohnexport und ohne Korrekturrevisionen (kommen mit V4.1). In V4.0 bleiben Planung, Personal, Zeiterfassung, Arbeitszeitkonten, Monatsabschluss, Wiederöffnen vor bestätigtem Export, Rollen/Mandanten. Kleinste Trennung: hart serverseitig, Korrekturaktionen gesperrt, UI, direkte API, alte Clients, Exportmarken/Altbestände, Backup/Restore, Gate-Bindung; bereits exportierte Monate behalten ihren Schutz. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen; Umsetzung genehmigt | V4.0 (Trennung), V4.1 (Funktion) | folgt der Quelle (Empfehlung A). Keine Einzelannahme WP-16/WP-16c; die kommt getrennt nach Umsetzung und Prüfung. |
| 1a | LOHN-A-6 · Lohnart 1200 (Frage ans Lohnbüro) | Das Lohnbüro muss bestätigen, ob Kontostand oder Monatszuwachs gewünscht ist. | **EXTERNE BESTÄTIGUNG OFFEN** | V4.1 | Paket 1, Frage 1. Nicht V4.0-relevant, solange Lohnexport aus ist. |
| 1b | LOHN-A-6 · Vorläufiger Stand | Bis zur Antwort: Kontostand zum Monatsende, kein Umbau auf Monatsdifferenz, Export bleibt aus. Prüfen, dass normale Arbeitszeitkonten korrekt bleiben. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen | V4.0 (Prüfung), V4.1 | folgt der Quelle (A, Quelle: vorläufiger Stand). Zusatz: Prüfauftrag Arbeitszeitkonten. |
| WP16C-Q10 | WP16C-Q10 · Zuschlagsgrundlage (Frage 10 in `wp16c-fragen.md`) | Keine Festlegung: Anwesenheitsdauer, Arbeitszeit nach Pause oder tariflich/rechtlich maßgebliche Größe, je Zuschlagsart, bestimmt die Fachperson. Der heutige Stand (Anwesenheitsdauer) ist keine Festlegung. | **EXTERNE BESTÄTIGUNG OFFEN** | V4.1 | Paket 1, Frage 4. Neue Frage; die Quelle führt sie als „OFFEN, nicht entschieden“. |
| 2a | KORREKTUR-E-29 · Gesamtprüfung | Externe Prüfung bleibt nötig; E-29 gilt nicht als erledigt, nur weil kein Gate sie erfasst. | **EXTERNE BESTÄTIGUNG OFFEN** | V4.1 | Paket 2, Frage 1 (H-27). folgt der Quelle. |
| 2b | KORREKTUR-2b · Einzelinhaber-Betrieb | Option A: zweite persönlich identifizierte Person nötig; keine pauschale Plattformbetreiber-Freigabe; ohne zweite Person bleibt der Weg gesperrt. Eine Ausnahme wäre später extern zu klären. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.1 | Quelle ohne Empfehlung („Entscheidung nötig“); Option A entspricht dem gebauten Stand. |
| 2c | KORREKTUR-Frage 3 · gesetzliche Berichtigungen | Bisheriger Weg, keine automatische Ausnahme von der zweiten Freigabe; der Weg ist aber nicht dauerhaft unmöglich und wird extern bestätigt. | **ENTSCHIEDEN** + **EXTERNE BESTÄTIGUNG OFFEN**<br>Produktentscheidung getroffen | V4.1 | Paket 2, Frage 2. Quelle: Rechtsfrage, keine Empfehlung; Entscheidung = gebauter Stand. |
| 2d | KORREKTUR-Frage 5 · abweichende Lohnzeilen | Restriktives Verhalten bleibt. Ein Sonderweg später nur mit Herkunft, Grund, Berechtigung und Prüfbarkeit; keine erfundenen Lohnwerte. | **ENTSCHIEDEN** + **EXTERNE BESTÄTIGUNG OFFEN**<br>Produktentscheidung getroffen | V4.1 | Paket 2, Frage 3. Quelle: keine Empfehlung; Entscheidung = gebauter Stand (A). |
| 2e | KORREKTUR-Frage 6 · Aufbewahrung Lohnzeilen | Keine eigene Frist festgelegt. Dienstplan, Arbeitszeit, Lohnexport, Korrekturen und Audit werden vor Aktivierung getrennt behandelt und geprüft. | **ENTSCHIEDEN** + **EXTERNE BESTÄTIGUNG OFFEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen | V4.1 | Paket 2, Frage 4. Quelle: keine Empfehlung. |
| 2f | KORREKTUR-Frage 7 · Korrekturformat | Differenzformat bleibt (deaktiviert); maßgeblich ist die Antwort des Lohnbüros. | **ENTSCHIEDEN** + **EXTERNE BESTÄTIGUNG OFFEN**<br>Produktentscheidung getroffen | V4.1 | Paket 1, Frage 2. folgt der Quelle (A, gebaut). |
| 2g | KORREKTUR-R7 · Folgemonate | Betroffene Folgemonate kennzeichnen („möglicherweise veraltet“); keine stille Änderung, keine automatische Neuübermittlung (Ausnahme: Datenintegritätsprobleme). | **ENTSCHIEDEN** + **EXTERNE BESTÄTIGUNG OFFEN**<br>Produktentscheidung getroffen | V4.1 | Paket 1, Frage 3 (Form des Hinweises). Quelle: keine Empfehlung; Kennzeichnung entspricht Option B. |
| 2h | KORREKTUR-R2 · Zugänge ohne Person | Option A: keine lohnrelevanten Aktionen ohne persönliche Kennung. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.1 | weicht ab: Quelle ordnete TECHNISCH ein (Claude: A); jetzt Betreiberentscheidung, Umfang auf „keine lohnrelevanten Aktionen ohne persönliche Kennung“ ausdrücklich gefasst. Option selbst folgt der Quelle. |
| 2i | KORREKTUR-L5 · Verwerfen einer Korrektur | Option A: Verwerfen macht Arbeitszeitkorrekturen nicht rückgängig; die Oberfläche muss klar sagen, was bleibt. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.1 | weicht ab: Option folgt der Quelle (TECHNISCH, A); neu ist die Pflicht zur klaren Anzeige und die Einstufung als Betreiberentscheidung. |
| 2j | WP16B-2j · Bereinigung der Ablage | Keine pauschale Bereinigung. Schwärzung bei Ausgabe ersetzt keine nötige Löschung; falls Fristen überschritten sind, kleinste rechtskonforme Bereinigung. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen | V4.0 (Prüfung Fristen) | weicht ab: Quelle ohne Empfehlung (heute: nur Schwärzen); Ergänzung: Prüfung auf überschrittene Fristen. |
| 3a | WP14C-F6a · ungeplanter 24-h-Einsatz | Keine Sonderfunktion in V4.0, keine pauschale Freigabe. Tatsächlich geleistete Arbeit wird nie verloren oder verkürzt; geplant, tatsächlich, Bewertung und Genehmigung bleiben getrennt. Behandlung extern. | **ENTSCHIEDEN** + **EXTERNE BESTÄTIGUNG OFFEN**<br>Produktentscheidung getroffen | V4.0 (keine Funktion), später | Paket 3, Fragen 1–2. folgt der Quelle (A, Abweisung bleibt); Zusatz: Grundsatz zur tatsächlich geleisteten Arbeit. |
| 3b | WP14C-F6b · Fehlstempel | Option A: bleibt Prüffall, keine Umwandlung in 0 h. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.0 | folgt der Quelle (Empfehlung A). |
| 3c | WP14C-F2 · Pause über Anwesenheit | Option A vorläufig: Prüffall; keine Übernahme der Planzeit als Ist; 0 h gilt nicht als bestätigt; die Leitung klärt über den Korrekturweg. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.0 | weicht ab: Option A folgt der Quelle; Zusatz: 0 h gilt nicht als bestätigt (Quelle: Wert bleibt 0 h, gekennzeichnet). |
| 4 | WP15-F15-2 · Selbstfreigabe Einpersonenbetrieb | Option A: keine allgemeine Selbstfreigabe, Vier-Augen bleibt. Gekennzeichnete Stempelkorrekturen bleiben, werden aber darauf geprüft, ob sie die Freigabesicherheit unbemerkt umgehen. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen; Umsetzung genehmigt (Prüfung) | V4.0 (Prüfung) | folgt der Quelle (A); Zusatz: Prüfauftrag zur Umgehung. |
| PW-1 | WP19.1-PW-1 · Postenplan-Protokoll | Nein: keine zusätzliche Vollprotokollierung. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.0 | folgt der Quelle. |
| PW-2 | WP19.1-PW-2 · Altrolle Kunde | Nein: keine neuen Rechte für die Altrolle. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.0 | folgt der Quelle. |
| PW-3 | WP19.1-PW-3 · Postenwechsel und Anheftung | Nein: ein Postenwechsel hebt eine Anheftung nicht auf. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.0 | folgt der Quelle. |
| PW-4 | WP19.1-PW-4 · Server-Prüfung Wechselzeitpunkt | Serverseitige Datenintegrität ist verbindlich. Prüfen, ob der reine Oberflächenschutz ungültige Zuweisungen zulässt; wenn ja, kleinste serverseitige Validierung gegen den aktuellen Dienststand, sonst nichts. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen; Umsetzung genehmigt | V4.0 (Prüfung) | weicht ab: Quelle empfahl „Nein“ (Oberfläche prüft vorab); Betreiber macht die Server-Integrität verbindlich. WP-19.1 wird nach den übrigen Kriterien abgeschlossen. |
| PW-5 | WP19.1-PW-5 · Planer je Posten | Nein: nach dem Marktstart prüfen. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | nach V4.2 | folgt der Quelle. |
| 6 | ENTWURF-E-3 · Horizont und Rückweg | Option A: Horizont vom laufenden Monat bis zum letzten Monat mit Einteilungen, mindestens der gesamte Folgemonat; die Leitung kann im Trockenlauf erweitern. Sichtbare Pläne dürfen nicht unsichtbar werden. Rückweg 14 Kalendertage, nur ohne neue Veröffentlichung oder entgegenstehende Änderungen. Option C bleibt. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.1 | folgt der Quelle (A); Zusatz: sichtbare Pläne nie unsichtbar. Umsetzung erst in V4.1. |
| 7a | KENNUNG-E-5 · Übergangsfrist | 60 Kalendertage ab Aktivierung je Betrieb (nicht global); sensible Aktionen bleiben persönlich. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.1 | folgt der Quelle (A, 60 Tage); Zusatz: je Betrieb, nicht global. |
| 7b | KENNUNG-E-5 · Selbststart | Option A: neue Betriebe ohne personenlose Planungscodes; die Leitung lädt Personen ein. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.1 | folgt der Quelle (A, Schritt B3-3). Der Auftrag nannte E-5 Selbststart als mögliche Abweichung; im Dokument stand A bereits als Empfehlung. |
| 8a | MITTEILUNG-E-2 · Rechtsgrundlagen | Rechtliche Grundlagen (Mitbestimmung, Datenschutz) extern; der Hinweis auf die CENTRIC-Mitwirkung wird vor Aktivierung rechtlich bestätigt. | **EXTERNE BESTÄTIGUNG OFFEN** | V4.1 | Paket 3, Fragen 17–20. folgt der Quelle. |
| 8b | MITTEILUNG-E-2 · Inhalt und Empfänger | Empfänger nur Betroffene und berechtigte Rollen. Inhalt: Tag, Dienst, alt/neu, Zeitpunkt, Verweis auf den eigenen Plan; keine Gründe, keine Daten Dritter, Push datensparsam. CENTRIC-Mitwirkung wird dokumentiert, die Verantwortung der bestätigenden Person nicht verschleiert. Wiederherstellung: kein unbemerktes Wirken, kontrollierter Abgleich, Mitteilungen erst nach Prüfung. Stammdaten nicht pauschal sperren, historische Pläne nicht still ändern. Auskunft nur wie rechtlich bestehend. Sondereinsätze/Ausschreibungen: Vorbereitung auf Entwurfstagen ok, verbindlich erst über Veröffentlichung. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.1 | Quelle nannte offene Punkte ohne Optionen und ohne Empfehlung; die Entscheidung füllt sie. Stammdaten-Sperre: Quelle fragte danach (Paket 3, Frage 20d), Entscheidung: keine pauschale Sperre. |
| 9a | KLEINGRUPPEN-E-B1 · k = 5 zentral | k = 5 zentral; der Betrieb darf erhöhen, nie unter 5; keine parallelen Konstanten. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.2 | folgt der Quelle (A); Zusatz: keine parallelen Konstanten. |
| 9b | KLEINGRUPPEN-E-B2 · Abgrenzung | Option A: operative personenbezogene Sicht und aggregierte Auswertung sind getrennt. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.2 | folgt der Quelle. |
| 9c | KLEINGRUPPEN-E-B3 · Maßnahmenpaket | Maßnahmenpaket bestätigt: Mindestgröße, Komplementärunterdrückung, Differenzbildung, Filterkombinationen, wiederholte Rückrechnung, eingefrorene Stände, zweckgebundene Gruppierungen, Abfragebegrenzung. Parameter autonom nach Messung, keine erfundenen Budgets. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen | V4.2 | weicht ab: Quelle: Claude legt konservative Zahlen jetzt fest; Entscheidung: Zahlen erst nach Messung, keine erfundenen Budgets. |
| 9d | KLEINGRUPPEN-E-B3/Q-4 · Protokollfrist | Protokoll datensparsam; die Frist wird extern geklärt, keine Verlängerung. | **ENTSCHIEDEN** + **EXTERNE BESTÄTIGUNG OFFEN**<br>Produktentscheidung getroffen | V4.2 | Paket 3, Frage 5. folgt der Quelle (Quelle: extern). |
| 9e | KLEINGRUPPEN-E-B4 · Verteilungsanzeige Betriebsrat | Bevorzugt aggregierte Verteilungsanzeige mit Kleingruppenschutz; keine pauschale Leistungs-/Verhaltensauswertung; personenbezogene Information nur mit bestätigter Grundlage. Die bereits erreichbare Verteilungsanzeige wird unabhängig vom Intelligence-Schalter geprüft; legt sie unberechtigt Personeninformationen offen, ist das eine Sicherheits-/Datenschutzfrage für V4.0 und nicht verschiebbar. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT** + **EXTERNE BESTÄTIGUNG OFFEN**<br>Produktentscheidung getroffen; Umsetzung genehmigt (Prüfung) | V4.0 (Prüfung), V4.2 | weicht ab: Quelle nannte nur Optionen (ausblenden / Aggregat / unverändert) ohne Empfehlung und verwies auf die Kanzlei; Betreiber entscheidet vorläufig für Aggregat und beauftragt die V4.0-Prüfung. Paket 3, Fragen 3, 4, 6. |
| 9f | KLEINGRUPPEN-E-B5 · Rundung/Rauschen | Keine Rundung und kein Rauschen bei Prüf-, Abrechnungs- und Nachweiswerten. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.2 | folgt der Quelle (A, außer rein statistische Kennzahlen ohne Nachweiszweck). |
| 10a | AZ-E-A1 · Datenobjekt Ausnahmeregel | Option A: eigenes Datenobjekt je Betrieb/Anwendungsbereich mit Rechtsgrundlage, Bereich, Voraussetzungen, Gültigkeit, Ausgleich, Prüfbeleg, Version, Freigabe, Aktivierung; wirkt nur, wenn vollständig und rechtlich bestätigt. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.1 | folgt der Quelle (A). |
| 10b | AZ-E-A2 · Betriebseinstellung Ruhezeit | Option A: die Betriebseinstellung kann verschärfen, aber keine Ausnahme erzeugen; #631/#635 bleiben. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.0 (bereits gebaut) | folgt der Quelle (A). |
| 10c | AZ-E-A3 · Betriebe unter 11 h | Strenger sicherer Grundwert (M1) mit kontrollierter Kommunikation: keine Übergangsfrist für unbelegte Verkürzung; gespeicherten und wirksamen Wert anzeigen, Betriebe informieren, Ist-Zeiten unverändert, keine Änderung veröffentlichter Einteilungen, nachweislich zulässige Sonderregelungen separat, keine pauschale Rechtswidrigkeitsaussage. Produktivmigration fachlich prüfen. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen | V4.0/V4.1 (Migration prüfen) | weicht ab: Quelle empfahl M2 (Prüfhinweis, Übergangsfrist); Betreiber wählt M1 ohne Übergangsfrist für Unbelegtes. |
| 10d | AZ-E-A4 · Ausgleich | Ausgleiche individuell je Person (Anspruch, Rechtsgrundlage, Frist, Erfüllung, Zuordnung; „nicht bewertbar“ ist nicht „erfüllt“). Definition extern; nicht in V4.0. | **ENTSCHIEDEN** + **EXTERNE BESTÄTIGUNG OFFEN**<br>Produktentscheidung getroffen | V4.1+ | Paket 3, Fragen 7–16. Quelle: extern, keine Empfehlung. |
| 10e | AZ-E-A5 · Tagesarbeitszeit | Tatsächlich geleistete Zeit wird vollständig erfasst und nie wegen eines Konflikts gelöscht oder verkürzt; Planungszulässigkeit getrennt; keine pauschale Genehmigung überlanger Dienste; Ausnahmemodell ab V4.1. Bereits erreichbare fachlich falsche Aussagen werden vor V4.0 geprüft. Der Merker „Rufbereitschaft“ reicht nicht, um tatsächlich geleistete Arbeit aus der Ruhezeitprüfung auszunehmen. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen; Umsetzung genehmigt (Prüfung) | V4.0 (Prüfung), V4.1+ | weicht ab: Quelle: A, die Entscheidung vom 03.11. („lange Dienste automatisch erlaubt, nur Hinweis“) bleibt unverändert; Betreiber stellt die Erfassung der tatsächlich geleisteten Zeit voran und schließt eine pauschale Genehmigung aus. |
| R-1…R-10 | AZ-R-1…R-10 · Rechtsfragen Ausnahmen | Zehn Rechtsfragen (Betriebsarten, Ausgleichsart und -frist, Deckung durch verlängerte Ruhezeit, Tarif, Rufbereitschaft, Durchschnitt, Mitbestimmung, Jugend/Mutterschutz) bleiben extern offen. | **EXTERNE BESTÄTIGUNG OFFEN** | V4.1+ | Paket 3, Fragen 7–16 (R-1 = Frage 7 … R-10 = Frage 16). Bis dahin gilt 11 h ohne Ausnahme. |
| 11a | B4-Pilotgröße | Größe des größten Pilotbetriebs ist nicht bekannt; Testszenarien 80/100/250 (angestrebt)/500 (Belastung), ohne Zusicherung. | **TATSACHENINFORMATION FEHLT** | V4.2 | Nur der Betreiber kennt die Zahl; die Szenarien sind keine Zusage. |
| B4-1 | B4-1 · Synchrone Berechnung | Keine produktive synchrone Berechnung; auch kleine Betriebe nutzen die Auslagerung, wenn keine sichere Alternative besteht; Grenzen nach Messung. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen | V4.2 | weicht ab: Quelle: Stufe 1 bis 120 Personen im Anfrageprozess. |
| B4-2 | B4-2 · Zeitlimit | 60 s sind nur ein vorläufiger Mess-/Konfigurationswert; Abbruch ohne Teilergebnis. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen | V4.2 | weicht ab: Quelle: 60 s hart; Entscheidung: vorläufig, nach Messung. |
| B4-3 | B4-3 · Zu große Betriebe | Verständlich abweisen, keine stille Reduktion. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.2 | folgt der Quelle (A). |
| B4-4 | B4-4 · Bremse | Globale, mandanten- und besitzerbezogene Grenzen, Fairness, Deduplizierung; Parameter nach Messung. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen | V4.2 | weicht ab: Quelle: je Besitzer; Entscheidung ergänzt globale und Mandantengrenzen. |
| B4-5 | B4-5 · Aufwandsbudget | Ein Aufwandsbudget ersetzt keine Laufzeit- oder Ressourcengrenze. | **ENTSCHIEDEN**<br>Produktentscheidung getroffen | V4.2 | folgt der Quelle (A, Auslagerung). |
| B4-6 | B4-6 · Blockade | Die 17-Sekunden-Blockade wird nicht akzeptiert; die Auslagerung ist Voraussetzung für die Planeraktivierung. Offene Befunde (Abbruch des Workers, Ergebnisgröße, Verwerfung) werden vor Anbindung/Aktivierung geschlossen. Schritt 2/3 bleiben V4.2. | **ENTSCHIEDEN** + **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen | V4.2 | folgt der Quelle. |
| 12a | PLANER_AN · Aktivierung | Option A: bleibt AUS. Aktivierung erst nach technischer Abnahme, Rollen-/Mandantenprüfung, Ressourcenbegrenzung, produktionsnaher Messung, fachlicher und Datenschutzprüfung, Mitbestimmung und dokumentierter Betreiberfreigabe; nie allein wegen grüner CI. | **ENTSCHIEDEN** + **PRODUKTIVFREIGABE OFFEN**<br>Produktentscheidung getroffen | V4.2 | folgt der Quelle (A); Zusatz: Liste der Voraussetzungen und „nie wegen grüner CI“. |
| 12b | PLANER_AN · Technische Voraussetzungen | Autonom im Intelligence-Strang: Besitz/Mandanten, personenlose Sitzungen, Auftragsgrenzen, Worker, Auskunft/Löschung, Rückgängig-Datensätze (Kennung mit wenig Datenpreisgabe, eindeutiger Besitz), Restore-Schutz, veraltete Grundlagen, Hauptschalter, serverseitige Neuberechnung, Browser-Abnahme. | **TECHNISCH DELEGIERT**<br>Produktentscheidung getroffen | V4.2 | folgt der Quelle. |

**Zählung** (49 Zeilen; eine Zeile mit zwei Dimensionen zählt je Status): ENTSCHIEDEN 42 · TECHNISCH DELEGIERT 14 · EXTERNE BESTÄTIGUNG OFFEN 14 · TATSACHENINFORMATION FEHLT 1 · PRODUKTIVFREIGABE OFFEN 1. Folgt der Quelle: 21 Zeilen. Weicht ab oder ergänzt: 12 Zeilen (2h, 2i, 2j, 3c, PW-4, 9c, 9e, 10c, 10e, B4-1, B4-2, B4-4).

### Prüfaufträge aus den Entscheidungen (technisch delegiert, release-relevant)

Diese Aufträge laufen autonom; sie sind keine Betreiberhandlung:
- KLEINGRUPPEN-E-B4 (9e): Ist die heute erreichbare Verteilungsanzeige für den Betriebsrat unabhängig vom Intelligence-Schalter nutzbar, und legt sie unberechtigt Personeninformationen offen? Wenn ja: Sicherheits-/Datenschutzfrage für V4.0, nicht verschiebbar.
- WP19.1-PW-4: Lässt der reine Oberflächenschutz ungültige Posten-Zuweisungen zu? Wenn ja: kleinste serverseitige Validierung gegen den aktuellen Dienststand, sonst nichts.
- WP15-F15-2: Umgehen gekennzeichnete Stempelkorrekturen unbemerkt die Freigabesicherheit?
- AZ-E-A5 (10e): Gibt es bereits erreichbare fachlich falsche Aussagen zur Tagesarbeitszeit oder Ruhezeit? Wird tatsächlich geleistete Arbeit gelöscht oder verkürzt? Der Merker „Rufbereitschaft“ genügt nicht, um tatsächlich geleistete Arbeit aus der Ruhezeitprüfung zu nehmen.
- LOHN-A-6 (1b): Bleiben die normalen Arbeitszeitkonten bei Lohnart 1200 korrekt?
- LOHN-V4.0 (1): Trennung Lohnexport/Korrekturen vollständig prüfen (serverseitig, direkte API, alte Clients, Exportmarken/Altbestände, Backup/Restore, Gate-Bindung).
- KORREKTUR-Frage 6 (2e) und WP16B (2j): Aufbewahrung und Bereinigung je Datenart getrennt prüfen; kleinste rechtskonforme Bereinigung nur bei überschrittenen Fristen.

### Grundsätze (gelten für alle Umsetzungen)

Tatsächlich geleistete Arbeit bleibt nachvollziehbar. Keine erfundenen Zeiten. Keine stillen Änderungen bestätigter Exporte. Keine unbegründete Löschung von Nachweisen. Keine unberechtigten Personenauswertungen. Keine unbelegten Ausnahmen. Keine Umgehung persönlicher Verantwortlichkeit. Keine automatischen Änderungen veröffentlichter Pläne durch Intelligence. Keine Umgehung von Freigaben. „Nicht bewertbar“ wird ausdrücklich ausgewiesen; es gibt keine positive Rechtsbewertung ohne Grundlage.

### Reihenfolge der Arbeit (verbindlich)

1. Sicherheitskorrekturen abschließen. 2. Trennung Lohn/Korrektur. 3. Deaktivierung von Intelligence nachweisen. 4. WP-19.1 und freigeschaltete Blocker. 5. 17 Blocker aus G8 und 11 aus G9 reduzieren. 6. WP-16/WP-16c technisch abschließen. 7. Einzelannahmen erst nach Beleg. 8. Betreiberhandlungen (Deploy-Key, Branch-Schutz, Sicherung, Staging) vorbereiten. 9. Kandidat, Digest, Migration, Restore. 10. Auslieferung erst nach Freigabe. Berichtsformat danach: dokumentierte Entscheidungen, verbleibende externe Fragen, beseitigte Blocker, abgeschlossene Pakete, nächste Betreiberhandlungen.

## Verbleibende offene Fragen (nur extern oder Tatsache)

Nichts davon ist eine Produktentscheidung des Betreibers. Der Betreiber leitet nur die drei Anfragepakete weiter (am Ende; je Adressat eine Anfrage, unverändert versendbar) und nennt die eine fehlende Tatsache. Die Spalte „V4.0-relevant“ sagt, ob die Antwort für den Release V4.0 gebraucht wird; sonst bestimmt die Antwort den Zeitpunkt der genannten Funktion.

| Thema | Paket, Frage | ID | V4.0-relevant | Bestimmt den Zeitpunkt von |
|---|---|---|---|---|
| Lohnexportformat und Lohnarten (Lohnart 1200) | Paket 1, Frage 1 | 1a | nein | Lohnexport (V4.1) |
| Korrekturformat | Paket 1, Frage 2 | 2f | nein | Korrekturexport (V4.1) |
| Hinweis „Konto veraltet“ in Folgemonaten | Paket 1, Frage 3 | 2g | nein | Korrekturen (V4.1) |
| Zuschlagsgrundlage (Anwesenheitsdauer, Arbeitszeit nach Pause oder tariflich/rechtlich maßgebliche Größe; je Zuschlagsart). Status: EXTERNE BESTÄTIGUNG OFFEN; der Ist-Stand (derzeit Anwesenheitsdauer) ist keine Festlegung | Paket 1, Frage 4 (neu; Quelle: `wp16c-fragen.md` Frage 10) | WP16C-Q10 | teilweise: Lohnexport und Korrekturen sind in V4.0 aus; die Zuschlags-CSV (`exportZuschlaege`, Personalnummer und Zuschlagswerte) ist als „Auswertung der Zuschläge – nicht zur Lohnabrechnung freigegeben (V4.0 ohne Lohnexport)“ erreichbar, ihre Zuschlagsbasis ist nicht festgelegt (Frage 10 offen) | Lohnexport und Zuschlagsberechnung (V4.1) |
| Buchhaltung, Steuer, Revisionssicherheit | Paket 2, Frage 1 | 2a | nein | Korrekturen (V4.1); H-27 |
| Gesetzlich erforderliche Berichtigungen | Paket 2, Frage 2 | 2c | nein | Korrekturen (V4.1) |
| Nicht reproduzierbare oder abweichende Lohnbestände | Paket 2, Frage 3 | 2d | nein | Sonderweg für Korrekturen (V4.1+). Der Einzelfall „Lohnzeilen nicht mehr reproduzierbar“ hat keine eigene Paketfrage (Quelle: Klärung mit dem Betreiber im Einzelfall) |
| Aufbewahrung und Löschung abgelegter Lohnzeilen | Paket 2, Frage 4 | 2e | nein | Aktivierung der Korrekturen (V4.1); die Prüfung der übrigen Datenarten läuft technisch |
| Ungeplanter 24-h-Einsatz | Paket 3, Fragen 1–2 | 3a | nein (V4.0: keine Funktion) | spätere Erfassungsfunktion |
| BR-Verteilungsanzeige, Mitbestimmung, Mindestgröße, Datenschutz | Paket 3, Fragen 3, 4, 6 | 9e | die technische Prüfung ja (Prüfauftrag oben), die Antwort nein | personenbezogene Information für den BR; Kleingruppen (V4.2) |
| Protokollfrist Abfrageprotokoll | Paket 3, Frage 5 | 9d | nein | Abfrageprotokoll (V4.2) |
| Arbeitszeit-Ausnahmen R-1 bis R-10 inkl. Rufbereitschaft, Mitbestimmung, Jugend-/Mutterschutz | Paket 3, Fragen 7–16 | R-1…R-10, 10d | nein (11 h gilt ohne Ausnahme) | Ausnahmeregeln und Ausgleichsverfolgung (V4.1+) |
| Mitbestimmung, BR-Information, KI-Verordnung, Datenschutz-Folgenabschätzung, Mitteilungen | Paket 3, Fragen 17–20 | 8a | nein | Entwurfsmodell, Mitteilungen (V4.1), Intelligence (V4.2) |
| Größe des größten Pilotbetriebs | Betreiber (Tatsache) | 11a | nein | Grenzen der Planer-Berechnung (V4.2) |
| Zeitpunkt der Planer-Aktivierung | Betreiberfreigabe nach Liste | 12a | nein | Aktivierung Planer (V4.2) |

Anzahl der Fragen in den Anfragepaketen: Paket 1 vier, Paket 2 vier, Paket 3 zwanzig (zusammen 28). Dazu eine Tatsachenangabe (11a) und eine Produktivfreigabe (12a). Die Kästen am Ende enthalten keine internen Kürzel; die Zuordnung zu den Kennungen steht nur in den Tabellen.

---

## Anfragepakete „An die Fachperson“ (je Adressat eine Anfrage, unverändert versendbar)

Hinweis für den Betreiber: Das Paket des Adressaten kopieren und senden. Die Pakete enthalten keine Namen, Adressen oder Zugangsdaten. Alle Fragen stammen aus den Quellen der jeweiligen Entscheidung; es steht keine Rechtsbewertung darin. Die Fragenummern sind die Verweise in den Tabellen oben. Jede Frage ist für sich allein verständlich; die Kästen enthalten keine internen Begriffe.

### Paket 1 · Lohnbüro (Fragen 1 bis 4; Ref 1a, 2f, 2g, WP16C-Q10 [neu: Frage 10 in `wp16c-fragen.md`])

> **Worum es geht.** CENTRIC ist eine Software für Dienstplanung und Zeiterfassung. Zum Monatsende soll sie eine Datei für Ihre Lohnabrechnung (DATEV-Format) mit Stunden je Personalnummer und Lohnart erzeugen, darunter Lohnart 1200 „Mehrarbeit“. Danach ist der Monat gesperrt. Spätere Änderungen laufen als gekennzeichnete Korrektur mit eigener Korrekturdatei und Freigabe durch eine zweite berechtigte Person. Wir möchten die Dateien so liefern, wie Ihr Büro sie braucht, und bitten um Ihre Angaben zu vier Punkten.
>
> **Fragen.**
> 1. Lohnart 1200 Mehrarbeit: Soll die Zeile (a) den Stand des Stundenkontos zum Monatsende enthalten (so ist es derzeit vorgesehen) oder (b) den Zuwachs des Monats (Stand Monatsende minus Stand Ende des Vormonats)?
> 2. Korrekturdatei: Erwarten Sie für eine nachträgliche Korrektur (a) die Differenz je Personalnummer und Lohnart mit positiven und negativen Stunden (so ist es derzeit vorgesehen) oder (b) Storno-Buchungen mit anschließenden Neubuchungen?
> 3. Wird ein Monat nachträglich korrigiert, ändert sich das Stundenkonto der bereits exportierten Folgemonate. Brauchen Sie dafür einen Hinweis, dass das Konto dieser Folgemonate nicht mehr aktuell ist (ja/nein), und wenn ja, in welcher Form?
> 4. Zuschläge (Samstag; gegebenenfalls auch Sonntag, Feiertag und Nacht): Bitte unterscheiden Sie drei Größen. (a) Die Anwesenheitsdauer von Schichtbeginn bis Schichtende (z. B. 8 Stunden). (b) Die tatsächliche Arbeitszeit nach Abzug der Pause (z. B. 7,5 Stunden). (c) Die rechtlich oder tariflich maßgebliche Zuschlagsgrundlage. Derzeit wird der Zuschlag für Samstagsarbeit auf die Größe (a) gerechnet; das ist nur eine Beschreibung des heutigen Stands, keine Festlegung. Auf welche Größe ist der Zuschlag im Lohnabrechnungsverfahren Ihres Betriebs zu rechnen, je Zuschlagsart? Bitte gegebenenfalls mit Hinweis auf Tarifvertrag oder Betriebsvereinbarung und mit einem Beispiel.
>
> **Antwortform.** Frage 1 und 2: Variante (a) oder (b) mit kurzer Begründung; bei Abweichung bitte ein Beispiel der erwarteten Zeile. Frage 3: Ja oder Nein; bei Ja die gewünschte Form des Hinweises. Frage 4: je Zuschlagsart (Samstag, Sonntag, Feiertag, Nacht) die Größe (a), (b) oder (c) mit Begründung und einem Beispiel der erwarteten Zeile.
> **Davon hängt ab.** Aufbau der Lohn- und Korrekturdatei sowie die Berechnung der Zuschläge.
> **Dringlichkeit.** Bitte früh beantworten. Die Antwort bestimmt, wann wir die Funktion „Lohnexport“ ausliefern.

### Paket 2 · Steuerberatung (Fragen 1 bis 4; Ref 2a, 2c, 2d, 2e)

> **Worum es geht.** CENTRIC ist eine Software für Dienstplanung und Zeiterfassung. Nach einem bestätigten Lohnexport sperrt sie das Wiederöffnen des Monats. Nachträgliche Änderungen laufen als Korrekturfassung: Die ursprüngliche Fassung bleibt unverändert abgelegt. Die neue Fassung hält Zeitpunkt, berechtigte Person, Grund und Differenz fest. Eine zweite berechtigte Person gibt frei, es entsteht eine gekennzeichnete Korrekturdatei, und für Korrekturen gibt es keine feste zeitliche Obergrenze. Die abgelegten Lohnzeilen (Personalnummer, Stunden) werden derzeit zusammen mit den übrigen Dienstplan- und Zeitdaten nach deren Aufbewahrungsfrist gelöscht (Voreinstellung 24 Monate, einstellbar, nicht darunter).
>
> **Fragen.**
> 1. Genügt dieses Verfahren den Aufbewahrungs- und Berichtigungspflichten und der Revisionssicherheit (rechtlich und buchhalterisch)? Wenn nein: was fehlt?
> 2. Gesetzlich erforderliche Berichtigungen laufen derzeit dieselbe Strecke mit zweiter Freigabe (nur zusätzlich gekennzeichnet). Ist eine Ausnahme von der zweiten Freigabe zulässig oder geboten?
> 3. Weichen die heutigen Lohnzeilen von den bestätigten ab (zum Beispiel weil eine Person anonymisiert wurde), weist die Software die Korrektur ab. Darf stattdessen eine schriftliche Erklärung des Betreibers die Korrektur ermöglichen, und was müsste sie mindestens enthalten?
> 4. Wie lange müssen die abgelegten Lohnzeilen mindestens aufbewahrt werden, und wie lange dürfen sie höchstens gespeichert werden (Datenschutz: nur so lange wie nötig)? Bitte schlagen Sie eine Dauer vor; die Voreinstellung von 24 Monaten ist keine Festlegung.
>
> **Antwortform.** Frage 1 bis 3: Ja oder Nein mit Begründung und Rechtsgrundlage; bei Frage 3 zusätzlich der Mindestinhalt der Erklärung. Frage 4: Dauer in Monaten oder Jahren (Mindest- und Höchstdauer) mit Rechtsgrundlage.
> **Davon hängt ab.** Fertigstellung der nachträglichen Korrekturen, Löschfristen und Freigabeweg.
> **Dringlichkeit.** Bitte früh beginnen. Wir rechnen mit einer Bearbeitungsdauer von mehreren Wochen; bitte nennen Sie uns Ihre voraussichtliche Bearbeitungszeit. Die Antwort bestimmt, ob und wann wir die Funktion „Lohnexport mit nachträglichen Korrekturen“ ausliefern.

### Paket 3 · Kanzlei (Arbeits-, Arbeitszeit- und Datenschutzrecht; Fragen 1 bis 20)

> **Worum es geht.** CENTRIC ist eine Software für Dienstplanung und Zeiterfassung. Die Fragen sind in vier Themen gegliedert (A bis D). Thema A ist früh nützlich, B bis D werden erst für spätere Versionen gebraucht und können gleichzeitig mitbeantwortet oder zurückgestellt werden; bitte nennen Sie in beiden Fällen die ungefähre Dauer.
>
> **A. Ungeplanter 24-Stunden-Einsatz (Fragen 1 bis 2).** Sind Beginn und Ende eines erfassten Einsatzes gleich, weist die Software den Eintrag ab, außer es war ein 24-Stunden-Dienst geplant.
> 1. Ist die Erfassung eines ungeplanten 24-Stunden-Einsatzes (eigenes Feld mit Plausibilitätsprüfung) arbeitszeitrechtlich zulässig?
> 2. Welche Höchstgrenzen des Arbeitszeitgesetzes sind dabei zu beachten, und welche Bedingungen (Bestätigung, Ausgleich) wären nötig?
>
> **B. Auswertungen für den Betriebsrat (Fragen 3 bis 6).** Auswertungen für den Betriebsrat und in Exporten kommen nur aus Gruppen von mindestens 5 Personen (entschieden). Ein Abfrageprotokoll soll festhalten, wer wann welche Auswertung abgefragt hat (Rolle, Betrieb, Ausgabeart, Zeitraum, Ergebnisstatus; keine Ergebniswerte, keine Personenkennungen). Heute zeigt eine Verteilungsanzeige dem Betriebsrat Namen mit Verteilungen (zum Beispiel, wie sich Dienste auf einzelne Personen verteilen).
> 3. Darf der Betriebsrat solche personenbezogenen Verteilungen sehen (Aufgaben nach BetrVG gegen Datenminimierung)? Soll die Anzeige (a) ausgeblendet, (b) auf zusammengefasste Werte aus Gruppen von mindestens 5 Personen umgestellt oder (c) unverändert gelassen werden?
> 4. Besteht bei Einführung dieser Auswertungen ein Mitbestimmungsrecht (§ 87 Abs. 1 Nr. 6 BetrVG)?
> 5. Wie lange darf oder soll das Abfrageprotokoll aufbewahrt werden?
> 6. Ist die Mindestgröße von 5 Personen für Auswertungen an den Betriebsrat und für Exporte angemessen? (Der Wert ist bereits festgelegt; wir bitten um Bestätigung oder Einwände.)
>
> **C. Ruhezeit-Ausnahmen (Fragen 7 bis 16).** CENTRIC prüft Ruhezeiten (11 Stunden als gesetzliche Grenze). Verkürzungen sollen nur mit hinterlegter, rechtlich bestätigter Ausnahmeregel und mit Verfolgung des Ausgleichs je Person zugelassen werden.
> 7. Welche Betriebsarten fallen unter die Ausnahme nach § 5 Abs. 2 ArbZG (Verkürzung der Ruhezeit)?
> 8. Welcher Art muss der Ausgleich für eine verkürzte Ruhezeit nach § 5 Abs. 2 ArbZG sein?
> 9. Welche Frist gilt für diesen Ausgleich (Kalendermonat, vier Wochen oder ein anderer Zeitraum)?
> 10. Kann der Ausgleich für eine verkürzte Ruhezeit durch eine an anderer Stelle verlängerte Ruhezeit gedeckt werden?
> 11. Welche Wirkung hat § 7 Abs. 1 Nr. 3 ArbZG (Abweichung durch Tarifvertrag) auf die Ruhezeit?
> 12. Können nicht tarifgebundene Arbeitgeber tarifliche Regelungen zur Ruhezeit nach § 7 ArbZG übernehmen?
> 13. Wie ist die Rufbereitschaft nach § 5 Abs. 3 ArbZG bei der Ruhezeit zu behandeln?
> 14. Welcher Bezugszeitraum gilt nach § 3 ArbZG für die Durchschnittsberechnung der Arbeitszeit?
> 15. Welche Beteiligung der Mitbestimmungsvertretung ist bei solchen Ausnahmeregeln nötig (§ 87 Abs. 1 Nr. 2 BetrVG)?
> 16. Wie verhalten sich solche Ausnahmen zum Jugendarbeitsschutzgesetz und zum Mutterschutzgesetz?
>
> **D. Entwurfsmodell und KI-Planung (Fragen 17 bis 20).** Dienstpläne sollen künftig zunächst als interner Entwurf bearbeitet werden, getrennt vom veröffentlichten Plan, den die Beschäftigten sehen. Veröffentlichungen und Protokolle tragen die persönliche Benutzerkennung. Optional soll es KI-gestützte Planungsvorschläge geben, die erst nach Bestätigung durch Menschen wirken. Kurzfristige Sofortänderungen an einem veröffentlichten Plan bleiben möglich und lösen gezielte Benachrichtigungen aus.
> 17. Besteht für die Veröffentlichung von Plänen und für Protokolle mit Benutzerkennung ein Mitbestimmungsrecht (§ 87 Abs. 1 Nr. 2 und Nr. 6 BetrVG)?
> 18. Welche Pflichten folgen für die KI-gestützte Planung aus der KI-Verordnung (Anhang III Nr. 4, Art. 26)?
> 19. Bei Aktivierung der KI-Planung: Ist eine Datenschutz-Folgenabschätzung nötig, und was folgt aus der KI-Verordnung und aus Art. 22 DSGVO?
> 20. Die Benachrichtigungen bei Sofortänderungen werfen mehrere Einzelfragen auf; bitte je Teilfrage beantworten:
>    a. Sind Text und Empfängerkreis der Benachrichtigungen zulässig und ausreichend?
>    b. Darf die Benachrichtigung den Hinweis enthalten, dass die Software an der Änderung mitgewirkt hat?
>    c. Darf bei Wiederherstellung eines früheren Planstands benachrichtigt werden, und wer ist zu informieren?
>    d. Darf die Änderung von Stammdaten (zum Beispiel Angaben zu Beschäftigten) gesperrt werden, solange der Plan eines Monats veröffentlicht ist?
>    e. Müssen Beschäftigte auf Anfrage Auskunft über Protokolleinträge erhalten, die ihre Person als Urheber einer Änderung nennen?
>    f. Ist die Vergabe offen ausgeschriebener Dienste an Tagen zulässig, für die nur ein Entwurf und noch kein veröffentlichter Plan besteht?
>
> **Antwortform.** Je Frage die passende Form. Frage 1, 4, 6, 10, 12, 15, 17, 19 und 20a bis 20f: Ja oder Nein, mit Bedingung, Begründung und Rechtsgrundlage (mit geprüfter Fassung). Frage 3: Auswahl (a), (b) oder (c) mit Begründung. Frage 2, 7, 8, 9, 11, 13, 14, 16, 18: Angabe (Grenzwert, Frist, Dauer oder Pflicht) mit Rechtsgrundlage. Frage 5: Dauer in Monaten oder Jahren. Bei Frage 8 bis 16 zusätzlich, ob Tarifpartner einzubinden sind.
> **Davon hängt ab.** Thema A: ob die Funktion gebaut wird (sonst bleibt die Abweisung). Thema B: Verteilungsanzeige, Protokollfrist, Umfang der Schutzmaßnahmen. Thema C: ob eine Ausnahmeregel als „rechtlich bestätigt“ gelten kann und wie Ausgleich verfolgt wird; bis dahin gilt 11 Stunden ohne Ausnahme. Thema D: Texte und Versand der Benachrichtigungen sowie Aktivierungsbedingungen von Entwurfsmodell und KI-Planung.
> **Dringlichkeit.** Thema A niedrig, B bis D mittel (kein Blocker für den ersten Release, vor Aktivierung der jeweiligen Funktion nötig).


### Weitere offene Betreiberentscheidungen

Diese stehen mit Optionen in `ENTSCHEIDUNGSLISTE.md` (u. a. P2-24 (b), P2-25 bis P2-28 zu IMP-6, P2-32, P2-36, P2-37, Website P2-42 bis P2-44) und wurden hier nicht
neu bewertet; ob sie noch offen sind, ist je Zeile dort zu prüfen (**unklar**). Die Website ist ein eigenes Release-Produkt mit eigenem Zyklus (`RELEASE-PROZESS.md` Abschnitt 2).

---

A: laufen autonom (Release-Arbeitsstrang). Dazu zählen: Entwicklung, Reviews, Integration, Kandidaten-Unterlagen (`release-kandidat.mjs`), Vorprüfung und Endprüfung (`release-pruefung.mjs`),
Vorlagen-Hashes erzeugen, Listen-PR als Entwurf, lesende Prüfungen (Branch-Schutz, Umgebung, Deploy-Keys), automatisierte Browser- und Barrierefreiheitsprüfungen, SSOT-Pflege,
Berichte. Claude löst nie Bildbau, Deployment oder Merge nach `main` aus.
