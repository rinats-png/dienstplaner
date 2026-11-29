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

Nichts in diesem Abschnitt ist entschieden. Ausgearbeitet für **einen Entscheidungsdurchgang**, geordnet nach Blockadewirkung (Zahl der freigeschalteten P0/P1-Pakete laut
`work-packages.json` `abhaengigkeiten`). Je Nr.: Frage, Optionen (Wortlaut der Quelle, nichts ergänzt), Empfehlung, Konsequenz, „schaltet frei“, Umfang und Dringlichkeit.
„Empfehlung (Quelle)“ ist die der Quelle; wo keine steht, steht „keine Empfehlung möglich“. Rechtsfragen stehen nur als Frage mit Prüfer-Rolle, ohne Bewertung.
**Bereits entschieden, nicht erneut gefragt:** Option C, E-1, E-2 (a), E-4, E-6, k = 5, Berücksichtigungspflicht E-B3, personengebundene Kennung als Grundsatz, B-4-Architektur,
Sitzungswechsel, Worktrees (siehe „Bereits entschieden“ oben).
Hinweis zur Schreibweise: „E-3“ und „E-5“ in diesem Abschnitt sind die Entscheidungen der Entwurfsvorlage; in `work-packages.json` tragen dieselben Kennungen andere Pakete (Geräteprüfung iOS/Tablet).

### Rangfolge nach Freischalt-Hebel

| Nr | Entscheidung | Schaltet frei (Pakete) | Blockiert Release | Mit wem |
|---|---|---|---|---|
| 1 | A-6 Lohnart 1200 | WP-16 (REVIEW) → WP-16c, WP-42a, WP-42R1, WP-19.3/19.6/19.7 | ja (Gate R1) | Lohnbüro |
| 2 | E-29 und WP-16c-Fragen 1, 3, 5, 6, 7, R2, R7, L5 | WP-16c (REVIEW) → WP-42a, WP-42R1, E-29 → WP-42 | ja (Gate R1, P0) | Lohnbüro, Steuerberatung, Kanzlei |
| 3 | E-3 Horizont und Rückweg-Frist | WP-23 (Migration T7), H-33 | nein (Aktivierung) | nur Betreiber |
| 4 | E-5 Frist 60 Tage, Selbststart (B3-3) | WP-23, WP-18/WP-44 (B3), H-33 | nein (Aktivierung) | nur Betreiber |
| 5 | F6a, F6b (WP-14c) | WP-14c (REVIEW) → WP-42a, WP-42R2 | Gate R2 | Betreiber, Rechtsprüfung für F6a |
| 6 | F15-2 Selbstfreigabe (WP-15) | WP-15 (REVIEW) → WP-42a, WP-42R2 | Gate R2 | nur Betreiber |
| 7 | PW-1 bis PW-5 (WP-19.1) | WP-19.1 → WP-19.2, WP-19.3, WP-19.13 → WP-19 → WP-42a | über WP-19 (indirekt) | nur Betreiber |
| 8 | Kleingruppen E-B1 bis E-B5, Q-2 bis Q-4 | Umsetzung Kleingruppen (WP-27/27c-Linie), H-31 | nein | Betreiber, Mitbestimmung, Rechtsprüfung |
| 9 | Arbeitszeit-Ausnahmen E-A1 bis E-A5, M1/M2/M3, R-1 bis R-10 | Umsetzung Ausnahmeregel (WP-22-Linie), H-30 | nein (unbelegte Verkürzung bleibt unzulässig) | Betreiber, Fachanwalt |
| 10 | B-4 Grenzwerte | Planer-Worker-Grenzen (WP-I7 → WP-I8, WP-I9), H-33 | nein | nur Betreiber |
| 11 | Aktivierungsbedingungen `PLANER_AN` | H-33 (Planer, Verbessern) | nein | Betreiber, Rechtsprüfung H-32 |
| 12 | E-2 Einzelheiten Mitteilungen | Texte/Versand Entwurfsmodell (WP-23) | nein | Betreiber nach Rechtsprüfung |

### Nr. 1 · A-6 Lohnart 1200 „Mehrarbeit“ (WP-16)

- **Frage:** Ist Lohnart 1200 der Kontostand zum Monatsende oder das Delta je Monat?
- **Optionen:** A Kontostand (Konto zum Monatsende, wie heute, Blatt „nicht über mehrere Monate addieren“). B Delta je Monat (Konto Monatsende minus Konto Vormonatsende); braucht das Konto des Vormonats im Freeze bzw. die bereits ausgegebene Mehrarbeit.
- **Empfehlung (Quelle):** bis zur Abstimmung mit dem Lohnbüro A.
- **Konsequenz:** A ändert nichts, Lohnbüro muss den Stand verstehen. B ändert Freeze und Export (Aufwand nicht beziffert) und betrifft eingefrorene Monate.
- **Schaltet frei:** WP-16 abnahmefähig (Rest mit WP-16c); darüber WP-16c, WP-42a, WP-42R1, WP-19.3/19.6/19.7; Teil von H-13.
- **Umfang/Dringlichkeit:** Betreiber mit Lohnbüro; blockiert Release (Gate R1) ja.
- **Quelle:** `wp16-nachweis.md` A-6; `ENTSCHEIDUNGSLISTE.md` A-6.

### Nr. 2 · E-29 und die offenen WP-16c-Fragen

- **E-29 (Frage):** Genügen die Korrekturrevisionen den Aufbewahrungs- und Berichtigungspflichten und der Revisionssicherheit (rechtlich und buchhalterisch)? **Option:** A externe Prüfung durch Kanzlei, Steuerberatung, Lohnbüro beauftragen (Dauer laut Quelle Wochen, P0); eine Alternative nennt die Quelle nicht. **Empfehlung (Quelle):** Anfrage stellen (H-27); Agenten können es nicht abnehmen. **Konsequenz:** ohne Prüfung bleibt WP-16c fail-closed; Beratungskosten (Hypothese der Quelle). Termin laut `BETREIBER-AUFGABEN-WEIHNACHTEN.md` 2026-10-23, überfällig.
- **Die Fragen unten:** Option A ist jeweils das gebaute restriktive Verhalten (bis zur Entscheidung in Kraft), Option B die in der Quelle genannte Alternative; „keine Empfehlung möglich“ bedeutet: die Quelle benennt nur die Frage. Rechtlich/buchhalterische Anteile gehören in die Prüfung E-29.

| Frage | Optionen | Empfehlung | Konsequenz |
|---|---|---|---|
| 1 Zweite Freigabe bei Einzelinhaber-Betrieb | A zweite Person mit `org.edit` bleibt Pflicht, Einzelinhaber kann lohnrelevante Korrekturen nicht abschließen. B Vertretung. C Betreiber-Freigabe (beide „z. B.“ der Quelle) | keine Empfehlung möglich: Quelle nennt „Entscheidung nötig“ | A: Einzelbetriebe blockiert; B/C: neuer Freigabeweg, Aufwand nicht beziffert |
| 3 Gesetzlich erforderliche Berichtigung | A gleiche Strecke, keine Abkürzung (Anlass `gesetzlich` nur Kennzeichnung). B Ausnahme von der zweiten Freigabe | keine Empfehlung möglich (Rechtsfrage, E-29) | B beschleunigt, senkt Vier-Augen-Schutz |
| 5 Heutige Lohnzeilen weichen von den bestätigten ab | A immer abweisen (`KORREKTUR_BASIS_ABWEICHEND`). B Weg über Betreiberklärung | keine Empfehlung möglich: Quelle: „Ein Weg ist offen“ | A: Fall (z. B. Anonymisierung) nicht korrigierbar; B: neuer Weg, Aufwand offen |
| 6 Aufbewahrung der abgelegten Lohnzeilen | A Löschung mit der Plandatenfrist, danach keine automatische Korrektur (`KORREKTUR_BASIS_FEHLT`). B längere Aufbewahrung (Frist nennt die Quelle nicht) | keine Empfehlung möglich (Steuerberatung: Revisionssicherheit gegen Aufbewahrungspflicht) | A datensparsam, Korrektur nach Frist von Hand; B mehr Personendaten länger |
| 7 Korrekturexport DATEV | A Differenz je Personalnummer/Lohnart mit positiven und negativen Stunden („Korrektur R2 zu R1“). B Storno/Neu-Buchungen | keine Empfehlung möglich (Lohnbüro) | Format wirkt auf Import beim Lohnbüro; Wechsel nach Freigabe aufwendig |
| R2 Zugänge ohne Person (Leitungs-Codes, Probierraum, `kunde`) | A fail-closed: können weder beginnen noch freigeben (403). B Zuordnung solcher Zugänge zu Personen | keine Empfehlung möglich: Quelle nennt keinen Zuordnungsweg | A: betroffene Betriebe brauchen persönliche Konten; B: Weg offen |
| R7 Folgemonate | A keine Markierung (wie gebaut). B Folgemonate als „Konto veraltet“ kennzeichnen | keine Empfehlung möglich: Quelle: „Klärung nötig“ | A: Konto bereits exportierter Folgemonate kann veralten, unbemerkt; B: Anzeige, Aufwand offen |
| L5 Verwerfen einer Korrektur | A wie gebaut: Änderungen am Ist bleiben, nächster Abschluss prüft Differenz. B echter Rückbau auf Revision N (Schnappschuss des Ist) | keine Empfehlung möglich: Quelle: „zu entscheiden“ | B größerer Eingriff in Speicher/Revision, Aufwand nicht beziffert |

- **Schaltet frei:** WP-16c (REVIEW), dadurch WP-42a, WP-42R1; E-29 → WP-42 (extern, P0). Teil von H-13 und H-27.
- **Umfang/Dringlichkeit:** Betreiber mit Lohnbüro/Steuerberatung (Fragen 6, 7, Teile von 3), Kanzlei (3); blockiert Release (Gate R1) ja.
- **Quelle:** `wp16c-fragen.md`; `EXTERNE-ABNAHMEN-UEBERGABE.md` E-29.

### Nr. 3 · E-3 Horizont der Erstversion und Rückweg-Frist (Betriebe ohne Planfreigabe, B-2)

- **Frage:** Welche Zahlenwerte gelten für Horizont und Rückweg? (Verfahren ist entschieden: kontrolliert, mandantenweise, nur nach ausdrücklicher Bestätigung.)
- **Optionen:** A Vorschlag bestätigen: Horizont vom laufenden Monat bis einschließlich des letzten Monats mit gespeicherten Einteilungen, mindestens bis Ende des Folgemonats, im Trockenlauf durch die Leitung erweiterbar; Rückweg 14 Tage, nur solange danach nichts veröffentlicht wurde. B andere Werte nennen (die Quelle führt keine Alternativen).
- **Empfehlung (Quelle):** A.
- **Konsequenz:** A: Monate jenseits des Horizonts bleiben „ohne Version“ (Entwurf), im Trockenlauf sichtbar. Kürzerer Rückweg verringert die Korrekturchance nach Fehlbestätigung, längerer verlängert den Schwebezustand.
- **Schaltet frei:** Umsetzung T7 (Migration) in WP-23 (IN_PROGRESS), Bedingung für H-33 (Migration); formale `abhaengigkeiten` gibt es nicht.
- **Umfang/Dringlichkeit:** nur Betreiber; blockiert Release nein, blockiert Aktivierung der Migration.
- **Quelle:** `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` 0.4 (E-3), 3.3.

### Nr. 4 · E-5 Übergangsfrist und Selbststart ohne gemeinsamen Planungscode (B3-3)

- **Frage:** (1) Wie lang ist die Übergangsfrist? (2) Erzeugt der Selbststart künftig keinen Planungscode ohne Person?
- **Optionen (1):** A 60 Tage ab Aktivierung des Modells im Betrieb, danach gelten personengebunden nur die neuen Wege, nichts wird entzogen. B andere Frist (Quelle nennt keine).
- **Optionen (2):** A B3-3 umsetzen (Leitung lädt nach der Erstanmeldung ein). B Selbststart unverändert (heutiger Zustand).
- **Empfehlung (Quelle):** (1) 60 Tage; (2) B3-3 als Teil des Schrittplans B3-1 bis B3-4.
- **Konsequenz:** (1) kürzere Frist beschleunigt Umstellung, erzeugt Druck auf Bestandsbetriebe. (2) A: Aufwand 1 bis 2 PT (nicht gemessen), neue Betriebe erhalten sofort personengebundene Zugänge; B: gemeinsamer Code bleibt möglich, Intelligence-Schreiben bleibt dort gesperrt.
- **Schaltet frei:** B3-3/B3-4 in WP-18 (INTEGRATED, Einladungsweg) und WP-44 (BLOCKED, Altcodes/Rotation), WP-23; Bedingung für H-33.
- **Umfang/Dringlichkeit:** nur Betreiber; Bestands- und neue Betriebe; blockiert Release nein.
- **Quelle:** `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` 0.4 (E-5), 4 (B3-1 bis B3-4), 6.3.

### Nr. 5 · F6a, F6b (WP-14c)

- **F6a Frage:** Soll es für einen ungeplanten echten 24-h-Einsatz ein ausdrückliches Feld (`ganztag24`) mit Plausibilitätsprüfung geben? **Optionen:** A nein, Beginn = Ende bleibt ohne geplanten 24-h-Dienst 422. B Feld einführen; Zulässigkeit nach ArbZG-Höchstgrenzen braucht eine Fachentscheidung (Rechtsprüfung, Fachanwalt). **Empfehlung:** keine Empfehlung möglich: die Quelle legt A als gebaut fest, ohne zu empfehlen. **Konsequenz:** A: ungeplante 24-h-Einsätze nicht erfassbar; B: Rechts- und Mitbestimmungsfrage vorab.
- **F6b Frage:** Soll ein Fehlstempel ohne Arbeit auf 0 h gesetzt werden („verwerfen“)? **Optionen:** A nein, bleibt Prüffall `DAUER_NULL`, blockiert den Abschluss ohne „trotzdem“. B Verwerfen einführen (berührt jede Stelle, die `erfassung` liest). **Empfehlung:** keine Empfehlung möglich. **Konsequenz:** A: Leitung muss jeden Fall einzeln klären; B: Eingriff in die Erfassung, Aufwand nicht beziffert.
- **Schaltet frei:** WP-14c (REVIEW) → WP-42a, WP-42R2. Ob F6a/F6b formal Voraussetzung der Gate-Kante sind, nennt die Quelle nicht (**unklar**).
- **Umfang/Dringlichkeit:** Betreiber; F6a mit Rechtsprüfung; Gate R2.
- **Quelle:** `wp16c-fragen.md` (Folgebefunde F6a/F6b); `ABNAHME-V4-MATRIX.md` Zeile 10.

### Nr. 6 · F15-2 Selbstfreigabe im Einpersonenbetrieb (WP-15)

- **Frage:** Darf Leitung oder Planung die eigene Selbstauskunft freigeben, wenn es nur eine freigabeberechtigte Person gibt?
- **Optionen:** A nein (gebaut: Vier-Augen, 403); die eigene Zeit der Leitung ändert sich nur über Stempelkorrektur mit Selbstfreigabe-Markierung (WP-14). B Selbstfreigabe im Einpersonenfall erlauben (Ausgestaltung nennt die Quelle nicht).
- **Empfehlung:** keine Empfehlung möglich: Quelle nennt keine.
- **Konsequenz:** A: Einpersonenbetriebe nutzen Selbstauskunft für die eigene Zeit nicht. B: Ausnahme vom Vier-Augen-Prinzip, Kennzeichnung nötig.
- **Schaltet frei:** WP-15 (REVIEW) → WP-42a, WP-42R2.
- **Umfang/Dringlichkeit:** nur Betreiber; Gate R2.
- **Quelle:** `wp15-wp32d-fragen.md` F15-2; `ENTSCHEIDUNGSLISTE.md` F15-2.

### Nr. 7 · PW-1 bis PW-5 (WP-19.1 Posten)

| Frage | Optionen | Empfehlung (Quelle) | Konsequenz |
|---|---|---|---|
| PW-1 Änderungsprotokoll für Postenplan-Änderungen (analog E1 Bereichsplan) | A nein bis Bedarf. B ja | A | B: mehr Protokolldaten, Spurbarkeit |
| PW-2 Darf die Kundenrolle (Altrolle) Postenwechsel anlegen? | A nein (heute). B ja | A (Altrolle wird abgelöst) | B: Schreibrecht für eine auslaufende Rolle |
| PW-3 Hebt ein Postenwechsel eine Anheftung (#602) auf? | A nein (heute). B ja | A | B koppelt Posten an die Dienst-Einteilung |
| PW-4 Prüft der Server den Wechselzeitpunkt beim Speichern gegen den Dienst des Tages? | A nein (heute nur Form; Bewertung fail-closed, Oberfläche prüft vorab). B ja | A (der Dienst kann sich nach dem Speichern ändern) | B: Speichern kann scheitern, wenn sich der Dienst ändert |
| PW-5 Postenbezogene Planung (Soll je Posten) durch Intelligence | A nach Marktstart prüfen. B jetzt als eigener Umfang in WP-I* | A | B: neuer Umfang, Aufwand nicht beziffert |

- **Schaltet frei:** Abschluss WP-19.1 (Nachweis führt PW-1 bis PW-5 als offen) → WP-19.2, WP-19.3, WP-19.13.
- **Umfang/Dringlichkeit:** nur Betreiber (Empfehlung durchgehend A, „Nein“ entspricht dem Ist-Zustand); WP-19.1 gehört zum Marktumfang (Entscheidung 2026-11-26); blockiert Release indirekt (WP-19.13 → WP-19 → WP-42a).
- **Quelle:** `WP19-MODULPLAN.md` Fachfragen PW-1 bis PW-5; `WP-19-1-nachweis.md`.

### Nr. 8 · Kleingruppen: E-B1 bis E-B5, Q-2 bis Q-4

Entschieden sind k = 5, die Berücksichtigungspflicht und der Verzicht auf pauschale neue personenbezogene Einsichten. Offen:

| Nr | Frage | Optionen | Empfehlung (Quelle) | Konsequenz |
|---|---|---|---|---|
| E-B1 | Geltungsbereich: Gilt eine zentrale Konstante und ein Aggregat-Gate für alle aggregierten Ausgaben an Rollen ohne operative Personensicht (Betriebsrat, Betreiber, KI-Anbieter, Exporte)? | A ja, je Betrieb nur erhöhbar. B Quelle (b): k = 5 nur für Ist-Daten, 3 für Plan-Zahlen (ob durch k = 5 erledigt: **unklar**) | A | A: einheitlicher Schutz, einzelne Auswertungen werden unterdrückt |
| E-B2 | Abgrenzung operative Personensicht (Leitung/Planung, Planer-Ergebnis) gegen aggregierte Auswertung | A Abgrenzung bestätigen (Gate nur für Aggregate). B Gate auch für Leitung/Planung | A | B bricht Planer, Verbessern, Ersatzsuche |
| E-B3 | Maßnahmen, Budgets, Protokollfrist: Komplementärunterdrückung, eingefrorene Stände, feste Gruppierungen, Abfragebudget je Rolle und Zeitraum, datensparsames Protokoll (Zahlen: Anzahl Auswertungen je Tag, Löschfrist) | A Maßnahmenpaket mit Zahlen festlegen. B nur Mindestgruppe (laut Betreiber nicht ausreichend) | keine Empfehlung möglich: Quelle nennt keine Zahlen | A: Betreiber nennt Budgets und Frist; Protokollfrist braucht Q-4 |
| E-B4 | Verteilungsanzeige (`staff.view`, mit Namen) für den Betriebsrat | A ausblenden (wie „Sondereinsätze“). B auf Aggregate mit Gate umstellen. C unverändert | keine Empfehlung möglich: Prüfauftrag, keine pauschale Freigabe | A/B nehmen dem BR eine Sicht; C belässt Personenbezug |
| E-B5 | Rundung/Rauschen | A nicht einführen, außer für rein statistische Kennzahlen ohne Prüf- oder Nachweiszweck. B Rauschen überall | A | B verfälscht Mitbestimmungs- und Nachweiszahlen |
| Q-2 bis Q-4 | Q-2 Darf der BR personenbezogene Verteilungen sehen? Q-3 Mitbestimmung bei Einführung der Auswertungen (§ 87 Abs. 1 Nr. 6 BetrVG, nur benannt). Q-4 Aufbewahrung des Abfrageprotokolls | Rechtsfragen, keine Optionen | keine Empfehlung möglich | Ergebnis bestimmt E-B4 und Protokollfrist |

- **Prüfer-Rolle:** Datenschutz/Rechtsprüfung (Q-2, Q-4, Angemessenheit k), Mitbestimmung (Q-3, E-B4); Fachanwalt oder Datenschutzbeauftragter: die Quelle nennt keine Person.
- **Schaltet frei:** Umsetzung der Kleingruppen-Maßnahmen (7,5 bis 13,5 PT, nicht gemessen); Zuordnung offen (WP-27/WP-27c als Berührungspunkt, kein neues Paket, keine `abhaengigkeiten`-Kante); H-31.
- **Umfang/Dringlichkeit:** Betreiber (E-B1 bis E-B3, E-B5), Betreiber und Mitbestimmung (E-B4), Rechtsprüfung (Q-2 bis Q-4); blockiert Release nein.
- **Quelle:** `KONZEPT-KLEINGRUPPEN.md` Abschnitte 0 und 2 (K-6 bis K-8).

### Nr. 9 · Arbeitszeit-Ausnahmen: E-A1 bis E-A5, Migration M1/M2/M3, R-1 bis R-10

Entschieden ist nur die Reihenfolge der Sicherheitsprioritäten; sie ist keine Wahl des Migrationswegs und keine Produktionsfreigabe. Eine unbelegte Ruhezeitverkürzung ist nie zulässig.

| Nr | Frage | Optionen | Empfehlung (Quelle) | Konsequenz |
|---|---|---|---|---|
| E-A1 | Datenmodell und Rollen der Ausnahmeregel | A Datenobjekt „Ausnahmeregel“ je Betrieb, wirkt nur bei `aktiv` und `rechtlich_bestaetigt` (wer beantragt, wer bestätigt: Betreiber legt fest). B Einstellung beibehalten mit Pflichttext (kein Nachweis). C Variante der internen Vorgaben (kann nur strenger wirken) | A | B/C ohne Nachweis oder ohne Ausnahmewirkung |
| E-A2 | Bedeutung von `einstellungen.ruhezeit` | A nur die strengere Vorgabe (mindestens 11 h), Rechtsgrenze immer 11 h außer wirksamer Ausnahmeregel. B Ist-Zustand. C unter 11 technisch verbieten (bricht Bestandsdaten) | A | C bricht Bestandsdaten |
| E-A3 | Migration und Übergangsfrist | M2 Prüfhinweis und bestätigungspflichtiger Befund „ohne belegte Ausnahme“, nach Frist 11 h als Recht. M1 sofort streng (kann laufende Pläne sperren). M3 unverändert, nur Hinweis (kein Schutzgewinn). Länge der Frist nennt die Quelle nicht | M2 | M1 Betriebsstörung möglich; M3 lässt Verkürzung unbelegt |
| E-A4 | Ausgleichsverfolgung | A Liste offener Ausgleiche je Person, nicht bewertbar ist nie „erfüllt“. B nur Zähler je Monat | A | B einfacher, nicht nachweisfähig; Art des Ausgleichs hängt an R-2 bis R-4 |
| E-A5 | Tagesarbeitszeit und Ausgleichszeitraum § 3 | A in dasselbe Modell, WP-22-Entscheidung „lange Dienste nur Hinweis“ bleibt unverändert. B Tagesgrenze später | A | B verschiebt die Tagesgrenze; WP-22 (Nutzerentscheidung 03.11.) nur bei Neubewertung berührt |

- **Rechtsfragen R-1 bis R-10:** R-1 Betriebsarten § 5 Abs. 2 ArbZG; R-2 Art des Ausgleichs; R-3 Frist (Kalendermonat oder vier Wochen); R-4 Deckung durch verlängerte Ruhezeit; R-5 § 7 Abs. 1 Nr. 3 ArbZG; R-6 Übernahme tariflicher Regelungen durch nicht tarifgebundene Arbeitgeber; R-7 Rufbereitschaft § 5 Abs. 3; R-8 Bezugszeitraum § 3; R-9 Beteiligung der Mitbestimmungsvertretung (§ 87 Abs. 1 Nr. 2 BetrVG, nur benannt); R-10 JArbSchG und MuSchG. **Prüfer:** Betreiber und Fachanwalt (extern), ArbZG-Fassungen an der Primärquelle; Tarifpartner nicht genannt. **Davon hängt ab:** ob eine Ausnahmeregel `rechtlich_bestaetigt` werden kann, und E-A4.
- **Schaltet frei:** Umsetzung der Datenstruktur und Produktivaktivierung belegter Ausnahmen; Zuordnung offen (Verweis in WP-22, kein neues Paket); H-30.
- **Umfang/Dringlichkeit:** Betreiber (E-A1 bis E-A3, E-A5), Rechtsprüfung (E-A4, R-1 bis R-10); blockiert Release nein.
- **Quelle:** `KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` Abschnitte 0, 3.6, 5.3, 6.1.

### Nr. 10 · B-4 Grenzwerte der Planer-Berechnung (Lastgrenzen)

Architektur ist entschieden; die Lastmessung liegt vor (`MESSUNG-LAST-PLANER.md`, PR #626), Messung auf produktionsnaher Umgebung steht aus. **Vorab zu beantworten:** Wie viele Personen hat der größte Pilotbetrieb insgesamt? (Annahme „20 bis 120 je Einheit“ ist nicht belegt; mehrere Einheiten, z. B. 3 × 100, brauchen Stufe 2.)

| Nr | Frage | Optionen | Empfehlung (Quelle) | Konsequenz |
|---|---|---|---|---|
| 1 | Stufengrenzen | A Stufenmodell: Stufe 1 bis 120 im Anfrageprozess, Stufe 2 bis 250 mit Auslagerung, Stufe 3 nicht anbieten; Verbessern/Nachrechnen bis 150. B nur Stufe 1 für den Pilot | A (Empfehlung, keine Entscheidung) | B: Betriebe über 120 erst später |
| 2 | Zeitlimit | A 60 s hart, Kennung `planer-zeitueberschreitung`, kein Teilergebnis. B anderer Wert (Quelle nennt keinen) | A | Limit gleich oder unter dem Maximum bricht langsame Läufe ab |
| 3 | Verhalten über der Grenze | A abweisen mit Hinweis (`betrieb-zu-gross`). B still begrenzen | A | B liefert unbemerkt schlechtere Vorschläge |
| 4 | Bremse je Besitzer | A ein laufender Lauf je Betrieb, höchstens ein gleichzeitiger je Prozess, Mindestabstand 30 s, Antwort 429. B nur vorhandene Zählbremse (120 je 60 s) | A (Ergänzung, FREIGABE OFFEN) | B: 120 Planläufe je Minute rechnerisch möglich |
| 5 | Zwischenlösung | A Aufwandsbudget `opt.aufwand` (nur Planer-Vorschlag und Bericht). B Zeitlimit mit Auslagerung (Nr. 2) | keine Empfehlung möglich: Quelle nennt A als Zwischenlösung, einfacher, kostet Güte, keine Zusicherung der Wanduhrzeit | A gilt nicht für `planVerbessern` |
| 6 | Blockade aller Betriebe bis rund 17 s im Pilot | A hinnehmbar. B nicht hinnehmbar (dann Auslagerung vor Aktivierung) | keine Empfehlung möglich | A: Pilot schneller; B: Rechenprozess muss vorher stehen |

- **Schaltet frei:** Festsetzen der Grenzen im Planer-Worker (WP-I7 → WP-I8, WP-I9, WP-I26/I34/I37); Voraussetzung für `PLANER_AN` (H-33).
- **Umfang/Dringlichkeit:** nur Betreiber (Zahlenwerte und Verhalten); blockiert Release nein (Planer bleibt AUS).
- **Quelle:** `MESSUNG-LAST-PLANER.md` Entscheidungsblock und „Vorschlag sicherer Grenzen“.

### Nr. 11 · Aktivierung `PLANER_AN` (Produktivfreigabe)

- **Frage:** Wann wird `PLANER_AN` aktiviert? `PLANER_AN` und `PLANER_AGGREGATE_AN` bleiben AUS (entschieden).
- **Optionen:** A nicht aktivieren, bis die Liste der Quellen erfüllt ist: T0 Sichtbarkeitssperre (laut WP-I7-Notiz umgesetzt, Beleg `WP-I7-nachweis.md` T0); C-1 Grenze je Besitzer; C-6 personenlose Sitzungen teilen den Besitz; D-3 `planerEinstieg` synchron (siehe Nr. 10); D-2 Art. 15/17 für `planerRueckgaengig`; Prüfung Intelligence-Hauptschalter und Mitbestimmungsfrage in `planerEinstieg` (Review #595 C7); Entscheidung zur Rückgängig-Kennung nach dem Neuladen (offen, Quelle nennt keine Optionen); Lastgrenzen (Nr. 10); Rechtsprüfung H-32. Eine abweichende Option nennen die Quellen nicht.
- **Empfehlung (Quelle):** A.
- **Konsequenz:** Planer bleibt für Nutzer aus, bis alle Punkte belegt sind.
- **Schaltet frei:** H-33 (Planer, Verbessern-Übernahme).
- **Umfang/Dringlichkeit:** Betreiber, Klasse C; blockiert Release nein.
- **Quelle:** `WP-I7-nachweis.md` (Vor der Freigabe von `PLANER_AN`); `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` 0.3.

### Nr. 12 · E-2 Einzelheiten (Mitteilungen bei Sofortänderungen)

- **Entschieden:** Sofortänderungen weiter möglich, als neue Version mit gezielter Benachrichtigung.
- **Frage:** Texte und Empfänger nach 2.6, Hinweis auf CENTRIC-Mitwirkung, Mitteilung bei Wiederherstellung, Sperre für Stammdatenänderungen in Monaten mit Version, Auskunft über eigene `von`-Einträge, Sondereinsätze und Ausschreibungs-Vergabe an Entwurfstagen.
- **Optionen und Empfehlung:** Die Quelle nennt offene Punkte ohne Optionsliste: keine Empfehlung möglich; fachlich/rechtlich klären (H-32).
- **Schaltet frei:** Text und Versand der Mitteilungen im Entwurfsmodell (WP-23).
- **Umfang/Dringlichkeit:** Betreiber nach Rechtsprüfung; blockiert Release nein.
- **Quelle:** `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` 0.4 (E-2), 2.6, 5.3.

### Weitere offene Betreiberentscheidungen

Diese stehen mit Optionen in `ENTSCHEIDUNGSLISTE.md` (u. a. P2-24 (b), P2-25 bis P2-28 zu IMP-6, P2-32, P2-36, P2-37, Website P2-42 bis P2-44) und wurden hier nicht
neu bewertet; ob sie noch offen sind, ist je Zeile dort zu prüfen (**unklar**). Die Website ist ein eigenes Release-Produkt mit eigenem Zyklus (`RELEASE-PROZESS.md` Abschnitt 2).

---

A: laufen autonom (Release-Arbeitsstrang). Dazu zählen: Entwicklung, Reviews, Integration, Kandidaten-Unterlagen (`release-kandidat.mjs`), Vorprüfung und Endprüfung (`release-pruefung.mjs`),
Vorlagen-Hashes erzeugen, Listen-PR als Entwurf, lesende Prüfungen (Branch-Schutz, Umgebung, Deploy-Keys), automatisierte Browser- und Barrierefreiheitsprüfungen, SSOT-Pflege,
Berichte. Claude löst nie Bildbau, Deployment oder Merge nach `main` aus.
