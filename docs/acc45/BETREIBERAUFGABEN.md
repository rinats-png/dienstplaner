# Betreiberaufgaben (konsolidierte Liste)

Stand 2026-11-29 · Basis `integration/release-v4` (fe1e28de) · Art: reine Dokumentation. Diese Liste gibt nichts frei, ändert keinen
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
   erst nach einer Messung auf produktionsnaher Umgebung: FREIGABE OFFEN.** Der Planer bleibt AUS (`PLANER_AN`).
6. Die Sicherheitsprioritäten laufen weiter. Die fachlich-rechtliche Freigabe belegter Arbeitszeit-Ausnahmen erfolgt separat.
   Eine unbelegte Ruhezeitverkürzung ist nie zulässig.
7. Es gibt einen eigenständigen Release-Arbeitsstrang mit den Aufgabenklassen A (autonom), B (einmalige Mitwirkung),
   C (Produktionsfreigabe), D (extern fachlich-rechtlich). Keine Gate-Umgehung, keine pauschale P0/P1-Ausnahme, kein ungeprüfter Merge
   nach `main`, kein Deployment ohne Freigabe.
8. Es gibt eine einzige konsolidierte Betreiberliste (dieses Dokument). Offene Entscheidungen (E-3, E-5, rechtliche Fragen) stehen mit
   Optionen, Empfehlung und Entscheidungsumfang im letzten Abschnitt.
9. Unabhängige Arbeiten werden nicht künstlich serialisiert.

Hinweis zur Belegbarkeit: Die Punkte 1 bis 4 und 7 bis 9 sind Prozess- und Arbeitsregeln des Betreibers; sie haben im Repository keine
weitere Fundstelle als diesen Abschnitt. Punkt 5 und 6 ergänzen `MESSUNG-LAST-PLANER.md` (Entscheidungsblock) und
`KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` (Abschnitt 0).

## Bereits entschieden (wird hier nicht erneut gefragt)

Quelle: `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md`, Abschnitt „ENTSCHIEDEN 2026-11-29“, Nr. 1 bis 9; Statushinweise in
`KONZEPT-KLEINGRUPPEN.md` (Abschnitt 0) und `KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` (Abschnitt 0).

- Option C (Entwurf getrennt vom veröffentlichten Plan), E-1. Sofortänderungen weiter möglich, als neue Version mit gezielter
  Benachrichtigung, E-2 (Texte und Einzelheiten 5.3 offen). Migration je Betrieb nur nach ausdrücklicher Bestätigung, mit und ohne
  Planfreigabe, E-3 (Verfahren) und E-4. WP-23 wiedergeöffnet, E-6. Persönliche Benutzerkennung als Grundsatz, E-5 (Grundsatz).
- Kleingruppen: Mindestgröße k = 5 verbindlich; Differenzbildung, wiederholte Abfragen, Filterkombinationen und indirekte
  Identifizierbarkeit sind zu berücksichtigen; keine pauschalen neuen personenbezogenen Einsichten.
- Sicherheitsprioritäten (Reihenfolge) nach Nr. 8; Änderungen mit rechtlichen oder erheblichen betrieblichen Auswirkungen brauchen
  vor der Produktivaktivierung eine gesonderte fachliche Prüfung.
- `PLANER_AN` und `PLANER_AGGREGATE_AN` bleiben AUS; die Architekturgenehmigung ist keine Produktionsfreigabe.

## Übersicht, nach Blockadewirkung geordnet

Stufe 1 blockiert den Erstwechsel `v4-r1` (Release-Gates G1 bis G10). Stufe 2 blockiert den Livegang mit echten Nutzern. Stufe 3 blockiert
die Produktivaktivierung neuer Funktionen. Stufe 4 sind Workflow-Patches, die der Betreiber bündelt (kein Gate, aber CI-Lücken).

| Nr | Kl. | Handlung | Stufe |
|---|---|---|---|
| H-01 | B | Branch-Schutz und Code-Owner-Review (F9) | 1 |
| H-02 | B | Schreib-Deploy-Key klären (B-4/O-5) | 1 |
| H-03 | B | Speicherziel für Sicherung außer Haus (B-7) | 1 |
| H-04 | B | Sicherung außer Haus einrichten und laufen lassen | 1 |
| H-05 | B | Restore-Probe | 1 |
| H-06 | B | Probe K0–K11 auf einer Kopie (B-8/B-11, O-4) | 1 |
| H-07 | B | Widerrufbuch-Sicherung und -Probe (BE-3), Erstwechsel-Ausnahme | 1 |
| H-08 | B | Workflow-Patches GATE-EW3 und RST-5 übernehmen | 1 |
| H-09 | B | Variable `STAGING_GATE_AKTIV=true` setzen | 1 |
| H-10 | B | Staging-Lauf am Kandidaten-Digest (Migrationsprobe, G5) | 1 |
| H-11 | B | Rückweg-Entscheidungen O-1/O-2 (G7) | 1 |
| H-12 | B | Umgebung `produktion` mit Freigabeschutz (B-3) | 1 |
| H-13 | C | G8/G9: Fertigstellung oder einzeln begründete Annahmen | 1 |
| H-14 | C | Merge des Kandidaten nach `main` (B-9) | 1 |
| H-15 | C | Bildbau auslösen (`deploy.yml`) | 1 |
| H-16 | C | Vorlagen-Hashes quittieren und Listen-PR mergen (G3, G4, G10) | 1 |
| H-17 | C | Freigabedatei `v4-r1.freigabe.json` committen, Migration freigeben (G5, G10) | 1 |
| H-18 | B | VPS vorbereiten, Deploy-Schlüssel, Variablen und Secrets (B-5) | 1 |
| H-19 | C | Auslieferung auslösen | 1 |
| H-20 | C | Live-Abnahme, 24-h-Beobachtung, Rückweg-Entscheidung | 1 |
| H-21 | B | Monitoring und externe Alarmierung (E-8) | 2 |
| H-22 | B | Mail und Push (E-9) | 2 |
| H-23 | B | Dienstleisterverträge und AV-Verträge (E-32) | 2 |
| H-24 | D | Rechtstexte final (E-18) | 2 |
| H-25 | D | Arbeits- und datenschutzrechtliche Gesamtprüfung (E-30) | 2 |
| H-26 | D | Externe Sicherheitsprüfung / Pentest (E-17) | 2 |
| H-27 | D | Monatsabschluss-Korrekturrevisionen, lohn-/buchhalterische Anforderungen (E-29) | 2 |
| H-28 | B | Pilotvertrag, Mitbestimmung im Pilotbetrieb (E-31, E-19, E-24) | 2 |
| H-29 | B | Geräte- und Sichtabnahme (E-2 bis E-6, V4-4) | 2 |
| H-30 | D | Rechtsprüfung Arbeitszeit-Ausnahmen (R-1 bis R-10) | 3 |
| H-31 | D | Datenschutz und Mitbestimmung Kleingruppen (Q-2 bis Q-4) | 3 |
| H-32 | D | Mitbestimmung, KI-VO und DSFA für Entwurfsmodell und Intelligence | 3 |
| H-33 | C | Produktive Aktivierung neuer Funktionen (`PLANER_AN`, Entwurfsmodell, Migration) | 3 |
| H-34 | B | Workflow-Patches in `pruefung.yml` (K4, RST-5, E2E-Fehlerkontext) | 4 |
| H-35 | B | Weitere Workflow-Patches (Website W3b, RST-3) | 4 |
| H-36 | B | Workflow-Härtung `deploy.yml` (REL-2, Anhang A) | 4 |

Zahl der Handlungen: B 21, C 8, D 7, zusammen 36.

---

## Stufe 1: Blocker des Erstwechsels `v4-r1`

Ausgangslage (Stand dieser Basis): Es gibt kein Verzeichnis `docs/acc45/releases/`, also weder Freigabedatei noch Nachweise; die Zeile
`aktiv` in `deploy/FREIGEGEBENE-IMAGES.md` nennt `274bfa0`. Ein lesender Probelauf (2026-11-21) war NO-GO in allen zehn Gates
(`RELEASE-PROBELAUF-2026-11-21.md` Abschnitt 2; Stand älter als diese Basis, der Befund zu fehlenden Nachweisen und Freigabedatei gilt
unverändert). Die Reihenfolge unten folgt `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 3 (kritischer Pfad), soweit dort belegt.

### H-01 · B · Branch-Schutz und Code-Owner-Review (F9)

- **Tun:** Je ein Ruleset für `main`, `integration/release-v4` und `koordination/lease` anlegen; Claude-Zugang ohne Administratorrecht
  einrichten (Entscheidung).
- **Wo:** GitHub, Repository, Settings, Rules, Rulesets.
- **Wert:** Rulesets `main-schutz`, `integration-release-v4`, `koordination-lease`; Löschen und Force-Push sperren, Bypass-Liste leer,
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

- **Tun:** Sicherung auf dem Server einrichten und einmal von Hand laufen lassen; Fehlalarmprobe auslösen.
- **Wo:** Server (Remotekonsole), `docs/BETRIEB-SICHERUNG.md` Abschnitte 2.1 bis 2.9.
- **Wert:** `status.json` mit `ergebnis: ok` und `snapshot_id`, `dateien` größer 0; Alter höchstens 26 h zum Zeitpunkt der Endprüfung.
- **Vorher:** H-03 (S-6 bestanden).
- **Auswirkung:** Täglicher Lauf unter laufendem Dienst (mit Ruhezeit); Cron-Eintrag auf dem Server.
- **Rückgängig:** Cron-Zeilen auskommentieren; Sicherungen bleiben im Bucket, keine Löschung.
- **Schaltet frei:** G6 (`letzte-erfolgreiche.json`).
- **Quelle:** `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 6.2; `RELEASE-PROZESS.md` Abschnitt 4 (Phase 1), Abschnitt 2 (Fristen).

### H-05 · B · Restore-Probe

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

- **Tun:** Repository-Variable setzen. Aktuell ist sie nicht gesetzt, das Staging-Gate daher aus.
- **Wo:** GitHub, Repository, Settings, Secrets and variables, Actions, Variables.
- **Wert:** Name `STAGING_GATE_AKTIV`, Wert `true` (`staging-gate.yml`: `if: vars.STAGING_GATE_AKTIV == 'true'`; Auslöser nur `workflow_dispatch`).
- **Vorher:** H-08 und der technischen Bereitschaft nach `workflow-patches/gate-ew3/TESTPLAN.md`.
- **Auswirkung:** Das Runner-Staging kann von Hand gestartet werden; kein Push-, Zeit- oder Workflow-Auslöser, keine Kosten für Dauerdienste.
- **Rückgängig:** Variable entfernen oder auf einen anderen Wert setzen (Quelle: `EINRICHTUNGSKETTE-IONOS.md` Zeile K-7, Rückweg „Variable entfernen“).
- **Schaltet frei:** H-10.
- **Quelle:** `.github/workflows/staging-gate.yml` (Kopf, Zeile `if`); `RELEASE-PROZESS.md` Abschnitte 2 (Kadenz) und 7; `ENTSCHEIDUNGSLISTE.md` C2, P2-47.

### H-10 · B · Staging-Lauf am Kandidaten-Digest

- **Tun:** Workflow „Staging-Gate“ von Hand starten (`workflow_dispatch`) und den Nachweis des erfolgreichen Laufs unter
  `docs/acc45/releases/v4-r1/nachweise/` ablegen.
- **Wo:** GitHub, Actions, Staging-Gate, „Run workflow“; Eingabe `digest`.
- **Wert:** Digest des Kandidaten im Format `sha256:<64 hex>` (kein Tag). Nachweis höchstens 7 Tage alt; S1–S6 und `migrationsprobe` `ok`.
- **Vorher:** H-08, H-09, H-15 (Bild und Digest liegen vor).
- **Auswirkung:** Ein Lauf auf dem Runner mit synthetischen Daten; ändert nichts in der Produktion.
- **Rückgängig:** nicht nötig (flüchtige Umgebung).
- **Schaltet frei:** G5 (Migrationsprobe am exakten Digest), G6 E6 und E7.
- **Quelle:** `RELEASE-PROZESS.md` Abschnitt 4 (Pflichtnachweis Migration); `RUNBOOK-ERSTWECHSEL-V4R1.md` Abschnitt 2 (E6, E7); `RST-5-nachweis.md` Abschnitt 4.

### H-11 · B · Rückweg-Entscheidungen O-1 und O-2 (G7)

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

- **Tun:** Den Release-PR (Kandidat M mit zwei Eltern: alter `main`-Kopf und Schnitt S, Baum gleich) mit Kopf-Pin mergen, nachdem Sie die Merge-Freigabe erteilt haben.
- **Wo:** GitHub, Pull Request `release/rc-<id>` nach `main` (Muster laut RELEASE-PROZESS.md; konkreter Name, z. B. `release/rc-v4-r1`, vorläufig); Vorbereitung durch Claude (`werkzeug/release-kandidat.mjs`).
- **Wert:** Merge-Commit, kein Squash (`--match-head-commit <SHA>`); Release-ID `v4-r1`.
- **Vorher:** H-01 (Branch-Schutz), H-13 (Vorschau ohne unerwartete NO-GO), Gates R1 bis R3 (`RELEASE-GATES-R1-R2-R3.md`).
- **Auswirkung:** `main` enthält den Kandidaten; erst dann kann der Bildbau starten. Claude merged nie nach `main`.
- **Rückgängig:** Revert-PR; ein einmal gebautes Bild bleibt unverändert, ein neuer Kandidat braucht neuen Schnitt und Digest.
- **Schaltet frei:** H-15.
- **Quelle:** `RELEASE-PROZESS.md` Abschnitte 2, 3, 7 (Zeile B-9); `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Abschnitt 7.

### H-15 · C · Bildbau auslösen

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

- **Tun:** Uptime- und Alarmdienst wählen (Datenschutz des Dienstes prüfen lassen); externen Check einrichten; Probealarm; Test „Container gestoppt“.
- **Wo:** Dienst nach Wahl; Webhook-Adresse nur in der Produktions-`.env` (`CENTRIC_ALARM_WEBHOOK`); `docs/BETRIEB-UEBERWACHUNG.md`, `docs/INCIDENT-RUNBOOK.md`.
- **Wert:** Check höchstens im Minutentakt, Alarm bei nicht 200 oder keiner Antwort in 10 s; Alarm in höchstens 5 Minuten nach gestopptem Container.
- **Vorher:** Livegang-Kandidat; Runbook mit der reagierenden Person durchgehen.
- **Auswirkung:** Externer Dienst erhält die Erreichbarkeit der Anwendung; Kosten und Vertrag je Anbieter.
- **Rückgängig:** Check und Webhook entfernen.
- **Schaltet frei:** Betriebsabnahme 3.5 (Livegang mit echten Nutzern).
- **Quelle:** `BETREIBERAUFGABEN-RELEASE.md` Abschnitt 2; `EXTERNE-ABNAHMEN-UEBERGABE.md` Zeile E-8.

### H-22 · B · Mail und Push (E-9)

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

- **Tun:** Lohn-/buchhalterische Detailanforderungen an die Korrekturrevisionen (WP-16c) mit Kanzlei, Steuerberatung oder Lohnbüro klären.
- **Wo:** außerhalb des Repositorys.
- **Wert:** Anforderungsliste; die Quelle nennt Wochen Dauer und stuft E-29 als P0 ein.
- **Vorher:** WP-16, WP-16c (REVIEW).
- **Auswirkung:** bestimmt, ob Abschluss und Lohnexport so freigegeben werden können.
- **Rückgängig:** nicht zutreffend.
- **Schaltet frei:** Fertigstellung WP-16c; Teil von H-13.
- **Quelle:** `EXTERNE-ABNAHMEN-UEBERGABE.md` Zeile E-29; `work-packages.json` (E-29: BLOCKED, P0).

### H-28 · B · Pilotvertrag, Mitbestimmung im Pilotbetrieb (E-31, E-19, E-24)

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
Entscheidungen stehen im Abschnitt „Offene Entscheidungen“.

### H-30 · D · Rechtsprüfung Arbeitszeit-Ausnahmen (R-1 bis R-10)

- **Tun:** Offene Rechtsfragen R-1 bis R-10 durch eine fachkundige externe Stelle (Quelle: Betreiber und Fachanwalt) beantworten lassen; Primärquellen prüfen.
- **Wo:** außerhalb des Repositorys; Fragen in `KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` Abschnitt 5.3.
- **Wert:** schriftliche Bestätigung je Frage; unbelegte Ruhezeitverkürzung bleibt unzulässig.
- **Vorher:** Entscheidung E-A1 bis E-A5 (Abschnitt „Offene Entscheidungen“).
- **Auswirkung:** Voraussetzung dafür, dass eine Ausnahmeregel den Status `rechtlich_bestaetigt` erhalten kann.
- **Rückgängig:** nicht zutreffend.
- **Schaltet frei:** Produktivaktivierung belegter Ausnahmen; Umsetzung der Datenstruktur nach Abschnitt 6.1 der Quelle.
- **Quelle:** `KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` Abschnitte 0, 5.3, 6.1; `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` ENTSCHIEDEN Nr. 8.

### H-31 · D · Datenschutz und Mitbestimmung Kleingruppen (Q-2 bis Q-4)

- **Tun:** Fragen Q-2 (Darf der Betriebsrat personenbezogene Verteilungen sehen?), Q-3 (Mitbestimmung bei Einführung der Auswertungen, § 87 Abs. 1 Nr. 6 BetrVG nur
  benannt) und Q-4 (Aufbewahrung des Abfrageprotokolls) prüfen lassen; Angemessenheit von k = 5 für Betriebsrat und Exporte (Q-1, Wert entschieden).
- **Wo:** außerhalb des Repositorys; `KONZEPT-KLEINGRUPPEN.md` Abschnitt 0 (Rechtlich offen).
- **Wert:** schriftliche Bewertung durch Datenschutz/Rechtsprüfung; Einsicht des Betriebsrats nur auf der bestehenden Berechtigungsgrundlage.
- **Vorher:** Entscheidung E-B2 bis E-B5 (Abschnitt „Offene Entscheidungen“).
- **Auswirkung:** bestimmt Verteilungsanzeige und Protokollfrist.
- **Rückgängig:** nicht zutreffend.
- **Schaltet frei:** Umsetzung der Kleingruppen-Maßnahmen (7,5 bis 13,5 Personentage laut Quelle, nicht gemessen).
- **Quelle:** `KONZEPT-KLEINGRUPPEN.md` Abschnitt 0; `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` ENTSCHIEDEN Nr. 5.

### H-32 · D · Mitbestimmung, KI-VO und DSFA für Entwurfsmodell und Intelligence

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

## Offene Entscheidungen (mit Optionen, Empfehlung, Entscheidungsumfang)

Nichts in diesem Abschnitt ist entschieden. Der Betreiber muss **keine fachrechtliche Entscheidung** treffen: Jede Entscheidung ist genau einer der drei Einordnungen zugeordnet; gemischte Blöcke sind aufgespalten.
Aufbau: erst die vier Gruppen (Übersicht), dann die Detailblöcke mit Optionen und Wortlaut (Teil A: Wirkung auf V4.0, nach Blockadewirkung laut `work-packages.json` `abhaengigkeiten`; Teil B: **V4.1/V4.2, kein Release-Blocker**), zuletzt die Anfragepakete.
**Bereits entschieden, nicht erneut gefragt:** Option C, E-1, E-2 (a), E-4, E-6, k = 5, Berücksichtigungspflicht E-B3, personengebundene Kennung als Grundsatz, B-4-Architektur, Sitzungswechsel, Worktrees (siehe „Bereits entschieden“ oben).
Schreibweise: „E-3“ und „E-5“ sind hier die Entscheidungen der Entwurfsvorlage; in `work-packages.json` tragen dieselben Kennungen andere Pakete (Geräteprüfung iOS/Tablet).

### Legende

| Einordnung | Bedeutung für den Betreiber |
|---|---|
| **TECHNISCH** | Claude entscheidet autonom und begründet kurz; der Betreiber muss nichts tun. |
| **PRODUKT** | Der Betreiber entscheidet; Erklärung in Alltagssprache, Empfehlung nur, wo die Quellen sie tragen. |
| **EXTERNE FACHFRAGE** | Der Betreiber leitet nur das Anfragepaket weiter (Abschnitt „Anfragepakete“ am Ende); Claude bewertet nichts rechtlich. |

Kategorien der Maßnahme (zusätzlich je Maßnahme): **ZWINGEND FÜR RELEASE** · **NOTWENDIG FÜR SPÄTERE FUNKTION** · **SINNVOLL, ABER VERSCHIEBBAR** · **OPTIONAL** · **DERZEIT UNVERHÄLTNISMÄSSIG**.
### Vier Gruppen (jede Einzelfrage steht in genau einer)

Der Betreiber muss nicht alle Fragen gleichzeitig beantworten: nur **Gruppe 1** (klein, gewollt) ist jetzt zu entscheiden; **Gruppe 2** wird als Anfragepaket weitergeleitet (externe Wartezeit); **Gruppe 3** erledigt Claude; **Gruppe 4** hat keine unmittelbare Release-Wirkung.
Anzahl: Gruppe 1 = 2, Gruppe 2 = 8, Gruppe 3 = 10, Gruppe 4 = 18 (zusammen 38 Einzelfragen). Nach Typ: PRODUKT 16, TECHNISCH 10, EXTERNE FACHFRAGE 12 (davon 8 in Gruppe 2 und 4 in Gruppe 4 als später mitzusendende Anfrage).
Spalte „Detail“: Abschnitt mit Optionen und Wortlaut. Formale Kanten aus `abhaengigkeiten` gelten nur, wo „→“ steht; sonst ist es der Umsetzungs- oder H-Bezug ohne formale Kante.

#### Gruppe 1 · JETZT ENTSCHEIDEN (PRODUKT, releaseblockierend für V4.0)

| Ref | Entscheidung | Kategorie | Release-Wirkung V4.0 (Begründung) | Detail |
|---|---|---|---|---|
| 1 | V4.0 ohne Lohnexport und ohne Korrekturrevisionen ausliefern? (Empfehlung: ja, beides mit V4.1) | ZWINGEND FÜR RELEASE | Legt fest, ob V4.0 von den mehrere Wochen langen externen Antworten abhängt; trennbar, ca. 0,5 bis 1 PT | Nr. 1 |
| 5 | PW-1 bis PW-5 (Posten): Ist-Zustand bestätigen | ZWINGEND FÜR RELEASE (nur Bestätigung) | Nachweis WP-19.1 führt sie als offen → WP-19.13 → WP-19 → WP-42a | Nr. 5 |

In Gruppe 1 stehen nur Nr. 1 und PW-1 bis PW-5. Die Lohnexport-Einzelfragen (1b, 2b) und die externen Lohnfragen hängen an Nr. 1 und stehen deshalb in Gruppe 4 bzw. Gruppe 2.

#### Gruppe 2 · JETZT EXTERN KLÄREN (nur weiterleiten; Anfragepakete am Ende)

Die Fachfragen zu Lohnexport und Korrekturrevisionen (A-6, E-29, Fragen 3, 5, 6, 7, R7) werden jetzt weitergeleitet, weil die externe Wartezeit sofort beginnt. Die Antworten bestimmen den Zeitpunkt der Lohnexport-Funktion (V4.1; bei Option B in Nr. 1: Voraussetzung für V4.0).

| Ref | Frage | Adressat, Paket, Fragenummer | Kategorie | Detail |
|---|---|---|---|---|
| 1a | A-6 Lohnart 1200: Kontostand oder Monatszuwachs | Paket 1 (Lohnbüro), Frage 1 | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 1 |
| 2f | Frage 7 Korrekturexport: negative Stunden oder Storno/Neubuchung | Paket 1, Frage 2 | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 2 |
| 2g | R7 Folgemonate: Hinweis, dass das Konto nicht mehr aktuell ist | Paket 1, Frage 3 | SINNVOLL, ABER VERSCHIEBBAR | Nr. 2 |
| 2a | E-29 Gesamtprüfung Korrekturrevisionen | Paket 2 (Steuerberatung), Frage 1 | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 2 |
| 2c | Frage 3 gesetzlich erforderliche Berichtigung | Paket 2, Frage 2 | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 2 |
| 2d | Frage 5 abweichende Lohnzeilen, Betreibererklärung | Paket 2, Frage 3 | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 2 |
| 2e | Frage 6 Aufbewahrung abgelegter Lohnzeilen | Paket 2, Frage 4 | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 2 |
| 3a | F6a ungeplanter 24-h-Einsatz | Paket 3 (Kanzlei), Fragen 1–2 | SINNVOLL, ABER VERSCHIEBBAR | Nr. 3 |

#### Gruppe 3 · AUTONOM LÖSEN (Claude entscheidet; der Betreiber muss nichts tun)

| Ref | Entscheidung und Begründung (ein Satz) | Kategorie | Detail |
|---|---|---|---|
| 2h | R2 Zugänge ohne Person bleiben gesperrt (fail-closed): persönliche Kennung ist Grundsatz, ein Zuordnungsweg ist ein Sicherheitsentwurf. | SINNVOLL, ABER VERSCHIEBBAR | Nr. 2 |
| 2i | L5 Verwerfen bleibt wie gebaut; Rückbau nur, wenn Paket 2 ihn verlangt (größerer Eingriff). | SINNVOLL, ABER VERSCHIEBBAR | Nr. 2 |
| 9a | E-B1 Gate für alle aggregierten Ausgaben, je Betrieb nur erhöhbar (Empfehlung Quelle). | SINNVOLL, ABER VERSCHIEBBAR | Nr. 9 |
| 9b | E-B2 Gate nur für Aggregate; Planer und Verbessern bleiben unberührt. | SINNVOLL, ABER VERSCHIEBBAR | Nr. 9 |
| 9c | E-B3 Maßnahmenpaket empfohlen, Zahlen konservativ von Claude festgelegt und dokumentiert. | SINNVOLL, ABER VERSCHIEBBAR | Nr. 9 |
| 9f | E-B5 kein Rauschen, außer rein statistische Kennzahlen ohne Nachweiszweck. | OPTIONAL | Nr. 9 |
| 10a | E-A1 Datenobjekt „Ausnahmeregel“, wirkt nur mit `rechtlich_bestaetigt` (Empfehlung Quelle). | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 10 |
| 10b | E-A2 `einstellungen.ruhezeit` nur strengere Vorgabe, Rechtsgrenze 11 h (Empfehlung Quelle). | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 10 |
| 11b | B-4-1 bis B-4-6 Grenzen, Zeitlimit, Verhalten, Bremse, Zwischenlösung, Blockade nach Messung und genehmigter Architektur. | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 11 |
| 12b | `PLANER_AN` technische Voraussetzungen und Rückgängig-Kennung abarbeiten und belegen. | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 12 |

#### Gruppe 4 · SPÄTER ENTSCHEIDEN (V4.0-Folgefragen mit sicherem gebautem Verhalten sowie V4.1/V4.2/V4.3; kein Release-Blocker)

| Ref | Frage in einem Satz | Einordnung | Kategorie | Detail |
|---|---|---|---|---|
| 1b | A-6: bis zur Antwort des Lohnbüros bleibt Lohnart 1200 der Kontostand (nur relevant, falls Lohnexport in V4.0) | PRODUKT | SINNVOLL, ABER VERSCHIEBBAR (bei Option B in Nr. 1: ZWINGEND FÜR RELEASE) | Nr. 1 |
| 2b | WP-16c Frage 1: wer gibt Korrekturen im Einzelinhaber-Betrieb frei (nur relevant, falls Lohnexport in V4.0) | PRODUKT | SINNVOLL, ABER VERSCHIEBBAR (bei Option B in Nr. 1: ZWINGEND FÜR RELEASE) | Nr. 2 |
| 2j | WP-16b: Ablage zusätzlich bereinigen oder nur beim Lesen schwärzen? | PRODUKT | SINNVOLL, ABER VERSCHIEBBAR | Nr. 2 |
| 3b | F6b: Fehlstempel auf 0 h setzen? (heute Prüffall) | PRODUKT | SINNVOLL, ABER VERSCHIEBBAR | Nr. 3 |
| 3c | F2: Pause über Anwesenheit, 0 h oder Planzeit? | PRODUKT | SINNVOLL, ABER VERSCHIEBBAR | Nr. 3 |
| 4 | F15-2: Selbstfreigabe im Einpersonenbetrieb? (heute nein) | PRODUKT | SINNVOLL, ABER VERSCHIEBBAR | Nr. 4 |
| 6 | E-3 (Entwurfsmodell): Horizont und Rückweg-Frist (Vorschlag der Quelle: bis Folgemonat, 14 Tage) | PRODUKT | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 6 |
| 7a | E-5 (Entwurfsmodell): Übergangsfrist (Vorschlag der Quelle: 60 Tage) | PRODUKT | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 7 |
| 7b | E-5 (Entwurfsmodell): Selbststart ohne gemeinsamen Planungscode (B3-3) | PRODUKT | SINNVOLL, ABER VERSCHIEBBAR | Nr. 7 |
| 8a | E-2: Mitbestimmung/Datenschutz der Mitteilungen | EXTERN (Paket 3, Fragen 17–20; später stellbar) | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 8 |
| 8b | E-2: Texte und Empfänger der Mitteilungen | PRODUKT | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 8 |
| 9d | E-B3/Q-4: Protokollfrist des Abfrageprotokolls | EXTERN (Paket 3, Frage 5; später stellbar) | SINNVOLL, ABER VERSCHIEBBAR | Nr. 9 |
| 9e | E-B4/Q-2/Q-3: Verteilungsanzeige für den Betriebsrat | EXTERN (Paket 3, Fragen 3, 4, 6; später stellbar) | SINNVOLL, ABER VERSCHIEBBAR | Nr. 9 |
| 10c | E-A3: Migration M1/M2/M3 und Übergangsfrist | PRODUKT | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 10 |
| 10d | E-A4 und R-1 bis R-10 Arbeitszeit-Ausnahmen | EXTERN (Paket 3, Fragen 7–16; später stellbar) | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 10 |
| 10e | E-A5: Tagesgrenze, WP-22-Entscheidung neu bewerten? (Vorschlag der Quelle: nein) | PRODUKT | SINNVOLL, ABER VERSCHIEBBAR | Nr. 10 |
| 11a | B-4: Wie viele Personen hat der größte Pilotbetrieb? | PRODUKT | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 11 |
| 12a | `PLANER_AN`: Zeitpunkt der Aktivierung (erst nach erfüllter Liste) | PRODUKT | NOTWENDIG FÜR SPÄTERE FUNKTION | Nr. 12 |

Die vier Fachfragen in Gruppe 4 (8a, 9d, 9e, 10d) können im selben Paket 3 mitgeschickt werden, damit je Adressat nur eine Anfrage entsteht; ihre Antwort wird erst für V4.1/V4.2 gebraucht.

---

## Teil A: Entscheidungen mit Wirkung auf V4.0

### Nr. 1 · V4.0-Umfang: Lohnexport und Korrekturrevisionen (WP-16, WP-16c)

**Befund der Kandidatenauswertung:** Lohnexport und Korrekturrevisionen (WP-16c, Wiederöffnen nach Lohnexport) sind technisch von Dienstplanung, Zeiterfassung, Arbeitszeitkonto und Monatsabschluss trennbar. Ohne die Aktion `lohnexport` sind alle `korrektur-*`-Wege mit 409 unerreichbar; Abschluss, Ist-Sperre und Wiederöffnen vor dem Export bleiben. Ein vorhandener Schalter existiert nicht; nötig wäre eine neue harte Konstante (ca. 0,5 bis 1 PT). Das Gate G8 bleibt für WP-16/WP-16c NO-GO bis zum Paketabschluss oder bis zur Einzelannahme durch den Betreiber.

**1 · PRODUKT, ZWINGEND FÜR RELEASE.**
- **Worum es geht:** Soll Version 4.0 ohne die Lohnexport-Funktion und ohne nachträgliche Lohnkorrekturen erscheinen?
- **Optionen:** A Ja: Lohnexport und Korrekturen kommen mit V4.1, sobald die externen Antworten (Lohnbüro, Steuerberatung) vorliegen. B Nein: V4.0 enthält den Lohnexport.
- **Empfehlung:** A. Folge: V4.0 hängt nicht von den mehrere Wochen langen externen Antworten ab; Kunden mit Lohn-Anbindung bekommen die Funktion erst ab V4.1.
- **Was bei B passiert:** Das Release erscheint erst nach den externen Antworten; der Termin ist ungewiss. Zusätzlich werden 1b und 2b (Gruppe 4) zu Entscheidungen vor dem Release.
- **Einordnung:** ZWINGEND FÜR RELEASE (Entscheidung über den Umfang). Aufwand A: ca. 0,5 bis 1 PT (harte Konstante); B: Warten auf Dritte.
- **Quelle:** Kandidatenauswertung WP-16/WP-16c; `wp16-nachweis.md`; `wp16c-fragen.md`.

**1a · EXTERNE FACHFRAGE** (Paket 1, Lohnbüro; Wartezeit startet jetzt, die Antwort bestimmt den Zeitpunkt der Lohnexport-Funktion). Das Lohnbüro muss sagen, wie es die Zeile erwartet; die Entscheidung ist keine Produktfrage.
- **Optionen (Quelle):** A Kontostand zum Monatsende (heute). B Delta je Monat (Konto Monatsende minus Konto Vormonatsende); braucht das Konto des Vormonats im Freeze bzw. die bereits ausgegebene Mehrarbeit.
- **Von der Antwort abhängig:** bei B Änderung an Freeze und Export (Aufwand nicht beziffert); bei A nichts. Betrifft WP-16, WP-16c, WP-42a, WP-42R1, WP-48, WP-14c, WP-16b, WP-07b, WP-19.3/19.6/19.7; Teil von H-13.
- **Einordnung:** NOTWENDIG FÜR SPÄTERE FUNKTION (bei Option B in Nr. 1: ZWINGEND FÜR RELEASE). Problem: Lohnbüro könnte eine andere Zeile erwarten (falsche Lohnbuchung). Ohne Klärung bleibt (a). Aufwand: A keiner, B nicht beziffert. Kleinere Alternative: A mit Hinweistext „nicht über mehrere Monate addieren“ (bereits gebaut).

**1b · PRODUKT** (nur relevant, falls Lohnexport in V4.0; Gruppe 4).
- **Worum es geht:** Bis das Lohnbüro antwortet, muss festgelegt sein, was die Software ausgibt.
- **Optionen:** A Es bleibt der Stand des Stundenkontos zum Monatsende (heute, mit Hinweis im Blatt). B Der Monatszuwachs wird ausgegeben.
- **Empfehlung (Quelle):** A als vorläufiger Stand, weil nichts umgebaut werden muss und die Quelle bis zur Abstimmung A vorsieht.
- **Was bei B passiert:** Umbau von Freeze und Export, bereits abgeschlossene Monate müssten neu betrachtet werden.
- **Einordnung:** SINNVOLL, ABER VERSCHIEBBAR bei Option A in Nr. 1; ZWINGEND FÜR RELEASE (als Bestätigung von A, ohne Aufwand) bei Option B.
- **Quelle:** `wp16-nachweis.md` A-6; `ENTSCHEIDUNGSLISTE.md` A-6.

### Nr. 2 · Korrekturrevisionen Monatsabschluss (WP-16c), E-29 und WP-16b

Überwiegend extern; die Wartezeit startet jetzt, die Antworten werden für V4.1 gebraucht (Nr. 1). Das gebaute restriktive Verhalten gilt bis zur Antwort (fail-closed, `wp16c-fragen.md`).

| Ref | Einordnung | Frage | Optionen (Quelle) | Empfehlung | Was passiert |
|---|---|---|---|---|---|
| 2a E-29 | EXTERN Paket 2 | Genügt das Verfahren den Aufbewahrungs- und Berichtigungspflichten und der Revisionssicherheit? | Prüfung durch Kanzlei, Steuerberatung, Lohnbüro; Alternative nennt die Quelle nicht | Anfrage stellen (H-27); Dauer laut Quelle Wochen, P0 | ohne Prüfung bleibt WP-16c nicht abnahmefähig; Termin laut `BETREIBER-AUFGABEN-WEIHNACHTEN.md` 2026-10-23, überfällig |
| 2b Frage 1 | PRODUKT (nur relevant, falls Lohnexport in V4.0) | Wer gibt eine lohnrelevante Korrektur frei, wenn es nur eine Leitung gibt? | A zweite Person mit `org.edit` bleibt Pflicht (Einzelinhaber kann nicht abschließen). B Vertretung. C Betreiber-Freigabe | keine Empfehlung möglich: Quelle: „Entscheidung nötig“ | A: Einzelbetriebe können Lohnkorrekturen nicht abschließen; B/C: neuer Freigabeweg |
| 2c Frage 3 | EXTERN Paket 2 | Gesetzlich erforderliche Berichtigungen: Ausnahme von der zweiten Freigabe? | A gleiche Strecke ohne Abkürzung. B Ausnahme | nicht möglich (Rechtsfrage) | B senkt den Vier-Augen-Schutz |
| 2d Frage 5 | EXTERN Paket 2 | Heutige Lohnzeilen weichen von den bestätigten ab (z. B. Anonymisierung): Weg über Betreiberklärung? | A immer abweisen. B Betreiberklärung | nicht möglich | A: Fall nicht korrigierbar; B: neuer Weg |
| 2e Frage 6 | EXTERN Paket 2 | Wie lange bleiben abgelegte Lohnzeilen (Personalnummer, Stunden)? | A mit der Plandatenfrist gelöscht. B längere Frist (Länge nennt die Quelle nicht) | nicht möglich | A: Korrektur danach nicht mehr automatisch; B: Personendaten länger |
| 2f Frage 7 | EXTERN Paket 1 | Korrekturexport: negative Stunden oder Storno/Neubuchung? | A Differenz mit positiven und negativen Stunden. B Storno/Neu-Buchungen | nicht möglich (Lohnbüro) | Format muss zum Import beim Lohnbüro passen |
| 2g R7 | EXTERN Paket 1 | Folgemonate als „Konto veraltet“ kennzeichnen? | A keine Markierung. B Kennzeichnung | nicht möglich | A: Konto bereits exportierter Folgemonate kann unbemerkt veralten |
| 2h R2 | TECHNISCH | Zugänge ohne Person (Leitungs-Codes, Probierraum, `kunde`) | A bleiben gesperrt (fail-closed). B Zuordnung zu Personen | **Claude: A beibehalten.** Begründung: Persönliche Kennung ist als Grundsatz entschieden, ein Zuordnungsweg ist ein Sicherheits-Entwurf; fail-closed ist ohne Nachteil für V4.0, wenn betroffene Betriebe persönliche Konten nutzen | Betroffene Betriebe brauchen persönliche Konten für Korrekturen |
| 2i L5 | TECHNISCH | Verwerfen einer Korrektur: echter Rückbau? | A wie gebaut (Änderungen bleiben, nächster Abschluss prüft Differenz). B Rückbau auf Revision N (Ist-Schnappschuss) | **Claude: A beibehalten**, weil B ein größerer Eingriff in Speicher und Revision ist; B wird nur gebaut, wenn Paket 2 es verlangt. Der Betreiber kann widersprechen | Monat bleibt offen, nächster Abschluss braucht unbeteiligte zweite Person |

- **Frage 4** (exportierte Zeilen nicht mehr reproduzierbar, `KORREKTUR_BASIS_FEHLT`): kein Optionspaar; die Quelle verlangt Klärung mit dem Betreiber im Einzelfall.
- **2j WP-16b · PRODUKT:** Alte Spur-Zeilen werden beim Lesen geschwärzt (Aufbewahrung 30 Tage). Soll die Ablage zusätzlich bereinigt werden? A nein, nur beim Lesen schwärzen (heute). B Ablage zusätzlich bereinigen. Keine Empfehlung möglich (die Quelle nennt keine). Bei B Eingriff in die Ablage. SINNVOLL, ABER VERSCHIEBBAR.
- **Schaltet frei:** WP-16c → WP-42a, WP-42R1; E-29 → WP-42 (extern, P0). Teil von H-13, H-27.
- **Einordnung:** NOTWENDIG FÜR SPÄTERE FUNKTION für 2a bis 2f (Lohnexport-Funktion; bei Option B in Nr. 1 ZWINGEND FÜR RELEASE) (Problem: Lohnkorrekturen ohne Prüfung rechtlich/buchhalterisch ungeklärt; ohne: WP-16c nicht abnahmefähig; Aufwand: Beratung Wochen; kleinere Alternative: Korrekturen bleiben wie gebaut restriktiv; mit Option A in Nr. 1 entfallen sie aus V4.0). 2g bis 2i: SINNVOLL, ABER VERSCHIEBBAR (restriktives Verhalten ist sicher).
- **Quelle:** `wp16c-fragen.md`; `EXTERNE-ABNAHMEN-UEBERGABE.md` E-29.

### Nr. 3 · WP-14c Folgebefunde F6a, F6b, F2

**3a F6a · EXTERNE FACHFRAGE** (Paket 3, Fragen 1–2, Kanzlei). Ungeplanter echter 24-h-Einsatz: Feld `ganztag24` mit Plausibilitätsprüfung oder nicht. Optionen (Quelle): A nein (gebaut: Beginn = Ende wird 422 abgewiesen). B Feld einführen; die Zulässigkeit nach ArbZG-Höchstgrenzen braucht eine Fachentscheidung (Quelle). Die Prüfer-Rolle Kanzlei ist eine Ergänzung dieses Dokuments, die Quelle nennt keinen Prüfer. Abhängig: ob die Funktion gebaut wird. Einordnung: SINNVOLL, ABER VERSCHIEBBAR (Problem: ungeplante 24-h-Einsätze nicht erfassbar; ohne: Leitung plant sie vorab; V4.0: nein; Aufwand nicht beziffert; kleiner: A).

**3b F6b · PRODUKT.**
- **Worum es geht:** Was passiert mit einem Stempel, bei dem niemand gearbeitet hat (Fehlstempel)?
- **Optionen:** A Der Fall bleibt ein Prüffall, der den Monatsabschluss anhält, bis die Leitung ihn klärt (heute). B Die Leitung kann ihn auf „0 Stunden“ setzen (verwerfen).
- **Empfehlung:** A. Begründung: Grundsatz „restriktivstes Verhalten bis zur Entscheidung“ (`wp16c-fragen.md`); B berührt jede Stelle, die Erfassung liest.
- **Was bei B passiert:** Eingriff in die Erfassung, Aufwand nicht beziffert; Fehler könnten still verschwinden.
- **Einordnung:** SINNVOLL, ABER VERSCHIEBBAR (A ist sicher und gebaut).
**3c F2 · PRODUKT.**
- **Worum es geht:** Altdaten, in denen die Pause länger ist als die Anwesenheit.
- **Optionen:** A Wert bleibt 0 h, gekennzeichnet als Prüffall (heute). B Planzeit gilt stattdessen (Quelle: offen).
- **Empfehlung:** A (Grundsatz „restriktivstes Verhalten bis zur Entscheidung“). Bei B würde nicht gestempelte Zeit als Arbeit gelten.
- **Einordnung:** SINNVOLL, ABER VERSCHIEBBAR.

- **Schaltet frei:** WP-14c (REVIEW) → WP-42a, WP-42R2; ob F6a/F6b formal Voraussetzung der Gate-Kante sind, nennt die Quelle nicht (**unklar**). **Quelle:** `wp16c-fragen.md` F6a/F6b.

### Nr. 4 · F15-2 Selbstfreigabe im Einpersonenbetrieb (WP-15) · PRODUKT

- **Worum es geht:** Eine Leitung, die allein im Betrieb ist, kann ihre eigene Zeitmeldung nicht von einer zweiten Person freigeben lassen.
- **Optionen:** A Sie darf sie nicht selbst freigeben (heute); die eigene Zeit ändert sie nur über eine Stempelkorrektur mit Selbstfreigabe-Markierung. B Selbstfreigabe im Einpersonenfall erlauben (Ausgestaltung nennt die Quelle nicht).
- **Empfehlung:** A. Begründung: Grundsatz „restriktivstes Verhalten bis zur Entscheidung“ und Vier-Augen-Prinzip; ein Weg über die Stempelkorrektur besteht.
- **Was bei B passiert:** Ausnahme vom Vier-Augen-Prinzip; müsste gekennzeichnet werden.
- **Einordnung:** SINNVOLL, ABER VERSCHIEBBAR (Problem: Einpersonenbetriebe; ohne: Umweg Stempelkorrektur; V4.0: nein; kleiner: A).
- **Schaltet frei:** WP-15 (REVIEW) → WP-42a, WP-42R2. **Quelle:** `wp15-wp32d-fragen.md` F15-2.

### Nr. 5 · PW-1 bis PW-5 (WP-19.1 Posten, Sicherheitsdienst) · PRODUKT

- **Worum es geht:** Fünf Detailfragen zum Postenwechsel; die Quelle empfiehlt überall „Nein“, das entspricht dem heutigen Stand.
- **Empfehlung (Quelle):** durchgehend A. Der Wortlaut:

| Frage (Alltagssprache) | Option A (heute, Empfehlung Quelle) | Option B | Was bei B passiert |
|---|---|---|---|
| PW-1 Wird jede Änderung am Postenplan protokolliert? | Nein bis Bedarf | Ja | mehr Protokolldaten |
| PW-2 Darf die Altrolle „Kunde“ Postenwechsel anlegen? | Nein (Altrolle wird abgelöst) | Ja | Schreibrecht für eine auslaufende Rolle |
| PW-3 Hebt ein Postenwechsel eine Anheftung (#602) auf? | Nein | Ja | Posten und Dienst-Einteilung gekoppelt |
| PW-4 Prüft der Server beim Speichern, ob der Wechselzeitpunkt zum Dienst passt? | Nein (Oberfläche prüft vorab; der Dienst kann sich später ändern) | Ja | Speichern kann scheitern, wenn sich der Dienst ändert |
| PW-5 Plant der Planer künftig je Posten? | Nach Marktstart prüfen | Jetzt als eigener Umfang (WP-I*) | neuer Umfang, Aufwand nicht beziffert |

- **Einordnung:** ZWINGEND FÜR RELEASE (nur als Bestätigung des Ist-Zustands: die Nachweisdatei führt die Fragen als offen; Aufwand keiner; kleinere Alternative ist A, das bereits gebaut ist).
- **Schaltet frei:** Abschluss WP-19.1 → WP-19.2, WP-19.3, WP-19.13 → WP-19 → WP-42a. **Quelle:** `WP19-MODULPLAN.md` PW-1 bis PW-5; `WP-19-1-nachweis.md`.

---

## Teil B: V4.1/V4.2 — kein Release-Blocker

Alle Entscheidungen dieses Teils betreffen Entwurfsmodell, Kleingruppen, Arbeitszeit-Ausnahmen, Planer-Grenzen und `PLANER_AN`; die zugehörigen Funktionen bleiben bis dahin AUS.

### Nr. 6 · E-3 (Entwurfsmodell) Horizont der Erstversion und Rückweg-Frist (Betriebe ohne Planfreigabe) · PRODUKT

- **Worum es geht:** Wenn die Leitung eines Betriebs ohne Planfreigabe das neue Entwurfsmodell bestätigt, wird der heute sichtbare Stand als erste Version festgehalten; zu entscheiden sind „für wie viele Monate“ und „wie lange kann man zurück“. (Das Verfahren ist entschieden.)
- **Optionen:** A Vorschlag der Quelle: vom laufenden Monat bis einschließlich des letzten Monats mit gespeicherten Einteilungen, mindestens bis Ende des Folgemonats (in der Vorschau durch die Leitung erweiterbar); Rückweg 14 Tage, nur solange danach nichts veröffentlicht wurde. B andere Werte nennen (Alternativen nennt die Quelle nicht).
- **Empfehlung (Quelle):** A, weil der Horizont alle bereits geplanten Monate abdeckt.
- **Was bei B passiert:** Kürzerer Horizont: Monate dahinter bleiben „ohne Version“ (Entwurf), für Beschäftigte unsichtbar. Kürzerer Rückweg: weniger Zeit, eine Fehlbestätigung zu korrigieren; längerer: längerer Schwebezustand.
- **Einordnung:** NOTWENDIG FÜR SPÄTERE FUNKTION (Problem: Migration braucht Zahlen; ohne: keine Migration; V4.0: nein; Aufwand: keiner zusätzlich; kleiner: A).
- **Schaltet frei:** Umsetzung T7 in WP-23 (IN_PROGRESS), Bedingung für H-33; keine formale `abhaengigkeiten`-Kante. **Quelle:** `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` 0.4 (E-3), 3.3.

### Nr. 7 · E-5 (Entwurfsmodell) Übergangsfrist und Selbststart ohne gemeinsamen Planungscode · PRODUKT

**7a Übergangsfrist.**
- **Worum es geht:** Nach Einführung der persönlichen Kennung läuft eine Schonfrist, in der alte Zugänge weiter funktionieren.
- **Optionen:** A 60 Tage ab Aktivierung im Betrieb; danach gelten für neue Wege (Intelligence-Schreiben, Veröffentlichen im neuen Modell, Migration bestätigen) nur persönliche Zugänge; nichts wird entzogen. B andere Frist (Quelle nennt keine).
- **Empfehlung (Quelle):** A. **Was bei B passiert:** kürzer erhöht den Druck auf Bestandsbetriebe, länger verlängert den Zustand mit gemeinsamem Code.
- **Einordnung:** NOTWENDIG FÜR SPÄTERE FUNKTION.

**7b Selbststart (B3-3).**
- **Worum es geht:** Wer sich neu registriert, erhält heute einen gemeinsamen Planungscode ohne Person.
- **Optionen:** A künftig nicht mehr; die Leitung lädt nach der Erstanmeldung ein (Schritt B3-3, 1 bis 2 PT, nicht gemessen). B unverändert lassen (von der Quelle nicht als Option genannt, Ist-Zustand).
- **Empfehlung (Quelle):** A (Teil des Schrittplans B3-1 bis B3-4). **Was bei B passiert:** gemeinsamer Code bleibt möglich; Intelligence-Schreiben bleibt dort gesperrt.
- **Einordnung:** SINNVOLL, ABER VERSCHIEBBAR (kann nach der ersten Aktivierung folgen).
- **Schaltet frei:** B3-Schritte in WP-18/WP-44, WP-23; Bedingung für H-33. **Quelle:** `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` 0.4 (E-5), 4, 6.3.

### Nr. 8 · E-2 Einzelheiten der Mitteilungen bei Sofortänderungen

- **Entschieden:** Sofortänderungen weiter möglich, als neue Version mit gezielter Benachrichtigung.
- **8a EXTERNE FACHFRAGE** (Paket 3, Fragen 17–20): ob Mitteilungen und Protokolle mit Benutzerkennung mitbestimmungs- oder datenschutzrelevante Pflichten auslösen.
- **8b PRODUKT:** Texte und Empfänger der Mitteilungen (2.6), Hinweis auf CENTRIC-Mitwirkung, Mitteilung bei Wiederherstellung, Sperre für Stammdatenänderungen in Monaten mit Version, Auskunft über eigene `von`-Einträge, Sondereinsätze und Ausschreibungs-Vergabe an Entwurfstagen. Die Quelle nennt offene Punkte ohne Optionsliste, daher keine Empfehlung möglich; Betreiber entscheidet nach der Antwort aus Paket 3, Fragen 17–20.
- **Einordnung:** NOTWENDIG FÜR SPÄTERE FUNKTION. Schaltet frei: Text und Versand im Entwurfsmodell (WP-23), H-33.
- **Quelle:** `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` 0.4 (E-2), 2.6, 5.3.

### Nr. 9 · Kleingruppen (k = 5 entschieden)

Technisches entscheidet Claude, rechtlich/mitbestimmungsrelevantes geht in Paket 3, Fragen 3–6.

| Ref | Einordnung | Frage | Entscheidung / Optionen | Begründung |
|---|---|---|---|---|
| 9a E-B1 | TECHNISCH | Gilt Konstante und Gate für alle aggregierten Ausgaben an Rollen ohne operative Personensicht? | **Claude: A** ja, je Betrieb nur erhöhbar (Empfehlung Quelle). Quelloptionen zum Wert: (a) k = 3 beibehalten (Ist-Zustand), (c) k je Betrieb frei wählbar (nicht empfohlen); beide durch k = 5 überholt. (b) „k = 5 nur Ist-Daten, 3 für Plan-Zahlen“ widerspricht k = 5: **unklar** | einheitlicher Schutz, keine Ausnahmen |
| 9b E-B2 | TECHNISCH | Abgrenzung operative Personensicht gegen aggregierte Auswertung | **Claude: A** Abgrenzung bestätigen (Gate nur für Aggregate) | B (Gate auch für Leitung/Planung) bricht Planer, Verbessern, Ersatzsuche |
| 9c E-B3 | TECHNISCH | Maßnahmen und Budgets (Komplementärunterdrückung, eingefrorene Stände, feste Gruppierungen, Abfragebudget je Rolle und Zeitraum) | Maßnahmenpaket empfohlen (Quelle), Zahlen offen: **Claude legt konservative Zahlen fest** und dokumentiert sie; „nur Mindestgruppe“ ist laut Betreiber nicht ausreichend | entschiedene Berücksichtigungspflicht verlangt die Maßnahmen |
| 9d E-B3/Q-4 | EXTERN Paket 3, Fragen 3–6 | Protokollfrist (Löschfrist Abfrageprotokoll) | siehe Paket 3, Fragen 3–6 | Aufbewahrungsfrage |
| 9e E-B4/Q-2/Q-3 | EXTERN Paket 3, Fragen 3–6 | Verteilungsanzeige für den Betriebsrat: ausblenden, Aggregat mit Gate oder unverändert | siehe Paket 3, Fragen 3–6 | Betriebsrats-Aufgaben gegen Datenminimierung, Mitbestimmung |
| 9f E-B5 | TECHNISCH | Rundung/Rauschen | **Claude: A** nicht einführen, außer rein statistische Kennzahlen ohne Prüf- oder Nachweiszweck | Rauschen verfälscht Nachweiszahlen |

- **Einordnung:** SINNVOLL, ABER VERSCHIEBBAR (Problem: kleine Gruppen könnten indirekt erkennbar werden; ohne Maßnahme: k = 5 gilt nur dort, wo es schon umgesetzt ist; V4.0: nein; Aufwand 7,5 bis 13,5 PT, nicht gemessen; kleiner: nur Gate E-B1). 9f OPTIONAL.
- **Schaltet frei:** Umsetzung der Kleingruppen-Maßnahmen; Zuordnung offen (WP-27/WP-27c als Berührungspunkt, keine Kante); H-31. **Quelle:** `KONZEPT-KLEINGRUPPEN.md` Abschnitte 0, 2.

### Nr. 10 · Arbeitszeit-Ausnahmen

Entschieden ist nur die Reihenfolge der Sicherheitsprioritäten; eine unbelegte Ruhezeitverkürzung ist nie zulässig.

| Ref | Einordnung | Frage | Entscheidung / Optionen | Begründung |
|---|---|---|---|---|
| 10a E-A1 | TECHNISCH | Datenmodell der Ausnahmeregel | **Claude: A** Datenobjekt „Ausnahmeregel“ je Betrieb, wirkt nur bei `aktiv` und `rechtlich_bestaetigt` (Empfehlung Quelle); Alternativen (Einstellung mit Pflichttext; Variante der internen Vorgaben) wirken ohne Nachweis oder nie lockernd | Rollen (wer beantragt, wer bestätigt) schlägt Claude vor; Betreiber nur zur Kenntnis (Produktfrage, später) |
| 10b E-A2 | TECHNISCH | Bedeutung von `einstellungen.ruhezeit` | **Claude: A** nur die strengere Vorgabe (mindestens 11 h); technisch unter 11 verbieten würde Bestandsdaten brechen | Empfehlung Quelle |
| 10c E-A3 | PRODUKT | Was passiert mit Betrieben, die heute weniger als 11 h Ruhezeit eingestellt haben? | A (M2, Empfehlung Quelle): Prüfhinweis, jede Unterschreitung braucht eine Bestätigung, nach einer Übergangsfrist gilt 11 h fest. B (M1): sofort 11 h, kann laufende Pläne sperren. C (M3): nur Hinweis, kein Schutzgewinn. Länge der Frist nennt die Quelle nicht | Empfehlung: A, weil kein Betrieb plötzlich blockiert wird und trotzdem nichts still abgeschaltet wird. Bei B Betriebsstörung möglich; bei C bleibt die Verkürzung unbelegt |
| 10d E-A4, R-1 bis R-10 | EXTERN Paket 3, Fragen 7–16 | Art und Umfang des Ausgleichs; Rechtsfragen | siehe Paket 3, Fragen 7–16 | Rechtsprüfung |
| 10e E-A5 | PRODUKT | Soll die Entscheidung vom 03.11. „lange Dienste automatisch erlaubt, nur Hinweis“ neu bewertet werden? | A nein, bleibt unverändert; Tagesgrenze wird ins selbe Modell aufgenommen (Empfehlung Quelle). B Tagesgrenze später | Empfehlung: A, weil keine neue Entscheidung nötig ist; bei B verschiebt sich die Tagesgrenze |

- **Einordnung:** NOTWENDIG FÜR SPÄTERE FUNKTION (10a bis 10d; Problem: Ausnahmen von der 11-h-Regel ohne Beleg unzulässig; ohne: keine Ausnahmen, 11 h gilt; V4.0: nein; Aufwand nicht beziffert; kleiner: nur M2-Hinweise). 10e SINNVOLL, ABER VERSCHIEBBAR.
- **Schaltet frei:** Datenstruktur und Produktivaktivierung belegter Ausnahmen; Zuordnung offen (Verweis in WP-22); H-30. **Quelle:** `KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` Abschnitte 0, 3.6, 5.3, 6.1.

### Nr. 11 · B-4 Grenzwerte der Planer-Berechnung

Architektur entschieden; Lastmessung liegt vor (`MESSUNG-LAST-PLANER.md`, PR #626); Messung auf produktionsnaher Umgebung steht aus.

**11a PRODUKT (Tatsachenauskunft).** Wie viele Personen hat der größte Pilotbetrieb insgesamt? Die Annahme „20 bis 120 je Einheit“ ist nicht belegt; mehrere Einheiten (z. B. 3 × 100) brauchen die Auslagerung. Empfehlung: keine möglich (nur der Betreiber kennt die Zahl).

**11b TECHNISCH (Claude entscheidet; die Grenzen sind Empfehlung der Messung, Optionen wie in der Quelle).**
- **B-4-1 Stufengrenzen:** A Stufenmodell: Stufe 1 bis 120 im Anfrageprozess, Stufe 2 bis 250 mit Auslagerung, Stufe 3 nicht anbieten; Verbessern/Nachrechnen bis 150 (Empfehlung Quelle). B nur Stufe 1 für den Pilot (nicht nötig, falls 11a höchstens 120 ergibt).
- **B-4-2 Zeitlimit:** A 60 s hart mit Kennung `planer-zeitueberschreitung`, kein Teilergebnis, Rechnung in Worker/Kindprozess (Auslagerung; Empfehlung Quelle).
- **B-4-3 Über der Grenze:** A abweisen mit Hinweis (`betrieb-zu-gross`) statt still begrenzen.
- **B-4-4 Bremse je Besitzer:** A ein laufender Lauf je Betrieb, höchstens ein gleichzeitiger je Prozess, Mindestabstand 30 s, Antwort 429. B nur die vorhandene Zählbremse (120 je 60 s).
- **B-4-5 Zwischenlösung:** A Zeitlimit mit Auslagerung (B-4-2, Empfehlung Quelle). B Aufwandsbudget `opt.aufwand` als Alternative/Zwischenlösung: einfacher, kostet Güte, keine Zusicherung der Wanduhrzeit, gilt nicht für `planVerbessern`; nur, falls die Auslagerung nicht rechtzeitig steht.
- **B-4-6 Blockade aller Betriebe bis rund 17 s:** nicht hinnehmbar, daher Auslagerung (genehmigte Architektur) vor Aktivierung.
- **Begründung:** Gemessene Maxima 35,4 s bei 160 Personen; Limit 60 s liegt beim 1,5- bis 2-Fachen; die Architektur mit Worker ist genehmigt.
- **Einordnung:** NOTWENDIG FÜR SPÄTERE FUNKTION (Problem: Planerlauf kann den Server blockieren; ohne Grenze: Planer bleibt AUS; V4.0: nein; Aufwand: Teil WP-I7; kleiner: nur Stufe 1).
- **Schaltet frei:** Festsetzen der Grenzen im Planer-Worker (WP-I7 → WP-I8, WP-I9, WP-I26/I34/I37); Voraussetzung für `PLANER_AN` (H-33). **Quelle:** `MESSUNG-LAST-PLANER.md`.

### Nr. 12 · Aktivierung `PLANER_AN`

`PLANER_AN` und `PLANER_AGGREGATE_AN` bleiben AUS (entschieden); die Architekturgenehmigung ist keine Produktionsfreigabe.

**12a PRODUKT.**
- **Worum es geht:** Wann dürfen echte Nutzer den Planer verwenden?
- **Optionen:** A erst, wenn die Liste der Voraussetzungen (12b, Nr. 11, Rechtsprüfung H-32) erfüllt ist (Empfehlung der Quellen). Eine abweichende Option nennen die Quellen nicht.
- **Was bei früherer Aktivierung passiert:** nicht zulässig, solange Voraussetzungen offen sind.
- **Einordnung:** NOTWENDIG FÜR SPÄTERE FUNKTION; Klasse C (ausdrückliche Freigabe) → H-33.

**12b TECHNISCH (Claude erledigt und belegt):** T0 Sichtbarkeitssperre (laut WP-I7-Notiz umgesetzt, Beleg `WP-I7-nachweis.md` T0); C-1 Grenze je Besitzer; C-6 personenlose Sitzungen teilen den Besitz; D-3 `planerEinstieg` synchron (siehe Nr. 11); D-2 Art. 15/17 für `planerRueckgaengig`; Prüfung Intelligence-Hauptschalter und Mitbestimmungsfrage in `planerEinstieg` (Review #595 C7); Rückgängig-Kennung nach dem Neuladen (Quelle nennt keine Optionen; Claude wählt die Variante mit der geringsten Datenpreisgabe und dokumentiert sie). Die rechtlichen Teile hängen an Paket 3, Fragen 17–20.
- **Quelle:** `WP-I7-nachweis.md`; `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` 0.3.

---

## Anfragepakete „An die Fachperson“ (je Adressat eine Anfrage, unverändert versendbar)

Hinweis für den Betreiber: Das Paket des Adressaten kopieren und senden. Die Pakete enthalten keine Namen, Adressen oder Zugangsdaten. Alle Fragen stammen aus den Quellen der jeweiligen Entscheidung; es steht keine Rechtsbewertung darin. Die Fragenummern sind die Verweise in den Tabellen oben. Jede Frage ist für sich allein verständlich; die Kästen enthalten keine internen Begriffe.

### Paket 1 · Lohnbüro (Fragen 1 bis 3; Ref 1a, 2f, 2g)

> **Worum es geht.** CENTRIC ist eine Software für Dienstplanung und Zeiterfassung. Zum Monatsende soll sie eine Datei für Ihre Lohnabrechnung (DATEV-Format) mit Stunden je Personalnummer und Lohnart erzeugen, darunter Lohnart 1200 „Mehrarbeit“. Danach ist der Monat gesperrt. Spätere Änderungen laufen als gekennzeichnete Korrektur mit eigener Korrekturdatei und Freigabe durch eine zweite berechtigte Person. Wir möchten die Dateien so liefern, wie Ihr Büro sie braucht, und bitten um Ihre Angaben zu drei Punkten.
>
> **Fragen.**
> 1. Lohnart 1200 Mehrarbeit: Soll die Zeile (a) den Stand des Stundenkontos zum Monatsende enthalten (so ist es derzeit vorgesehen) oder (b) den Zuwachs des Monats (Stand Monatsende minus Stand Ende des Vormonats)?
> 2. Korrekturdatei: Erwarten Sie für eine nachträgliche Korrektur (a) die Differenz je Personalnummer und Lohnart mit positiven und negativen Stunden (so ist es derzeit vorgesehen) oder (b) Storno-Buchungen mit anschließenden Neubuchungen?
> 3. Wird ein Monat nachträglich korrigiert, ändert sich das Stundenkonto der bereits exportierten Folgemonate. Brauchen Sie dafür einen Hinweis, dass das Konto dieser Folgemonate nicht mehr aktuell ist (ja/nein), und wenn ja, in welcher Form?
>
> **Antwortform.** Frage 1 und 2: Variante (a) oder (b) mit kurzer Begründung; bei Abweichung bitte ein Beispiel der erwarteten Zeile. Frage 3: Ja oder Nein; bei Ja die gewünschte Form des Hinweises.
> **Davon hängt ab.** Aufbau der Lohn- und Korrekturdatei.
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
