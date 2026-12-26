# E-8: Bereitschaft am 07.12.2026 (Fenster des Betreibers voraussichtlich 05:30–06:30 MEZ)

Ablauf: `E8-SMARTPHONE-ANLEITUNG.md` (Betreiber), `ABLAUF-E8-DEPLOY.md` (Koordinator). Bündel `90c04c40`, unverändert.

## Geprüft (03:36–03:37 UTC, nur lesend, außer der Sicherung)
| Punkt | Stand |
|---|---|
| `~/zugaenge-erneuern.py`, `~/zugaenge-kontrolle.mjs` | Prüfsummen beginnen `7d63626f`, `aef7f09e` (Soll) |
| Altes `verwalter-erneuern.py` | nicht vorhanden |
| `tmux`; `CENTRIC_ADMIN` in `.env` | vorhanden; 1 Zeile |
| Produktion | `centric-dp:5a1dca7b`, healthy; Platte 12 % belegt |
| Sicherung von Hand | Exit 0, `centric-sicherung-20261207T033717Z`, 1574 Dateien |
| Volllauf auf `90c04c40` (4a), 05:32 | alle Stufen gelaufen (nach `npm ci`), **2 Tests rot**: siehe unten |
| Bau des Bildes (4b) | nach grünem Volllauf; Produktion bleibt unberührt |

## Teil 4 (Schlüsselverwahrung K/W): heute nicht startklar
- V1: `geheimnis-anlegen.sh` und die übrigen W63-Skripte fehlen in `~/centric-sicherung/`.
- V5: `widerrufbuch.env` fehlt.
- V4: Speicherziel der Widerrufbücher ist nicht festgelegt und braucht eine eigene Freigabe.
- Empfehlung: Teil 4 heute auslassen (Teil 1–3 und 6 hängen nicht daran) und als eigenen Termin führen. Alternative: eigenes Verzeichnis auf dem VPS als Ziel (kostenfrei, aber ohne Trennung vom Server); dann V1/V5 vorab durch den Koordinator.

Teil 5 (Modulprüfung) wird laut Anleitung übersprungen.

## Volllauf: die zwei roten Tests (beide seit 07.12. rot, mit Uhr 06.12. grün)
| Test | Bewertung |
|---|---|
| `import-schichtzyklus-uebernahme` „Rückwirkung (Beginn heute)“ | Opus: reiner Testfehler. 03.01.2027 fällt ins Fenster, Befund „sonntagsfrei“ setzt „klären“; ausdrückliche Übernahme bleibt 422, nichts geschrieben |
| `w99-pool-basis` „ohne Modulfelder: exakt die Basis von vorher“ | Opus: reiner Testfehler. Der Leerbetrieb setzt `anker` auf den Montag der laufenden Woche; seit Mo 07.12. anderer Wert als der gepinnte Hash. Produkt verhält sich richtig |

Zwei frühere Fehlläufe lagen am Prüfaufbau (verlinktes bzw. kopiertes `node_modules`).
Ablaufblatt 4a verlangt „alles grün“: Auslieferung mit roten Tests nur nach ausdrücklicher Betreiberentscheidung. Bündel unverändert.

Nachzuprüfen nach E-8 (Opus, nicht belegt): Import-Übernahme prüft die Rückwirkung beim Schreiben offenbar nicht erneut gegen das aktuelle Datum.

Empfehlung des Koordinators: ausliefern mit dokumentierter Ausnahme für genau diese zwei Tests; Testkorrektur danach auf dem Arbeitszweig, Bündel unverändert. **Entscheidung des Betreibers offen.**

## Betreiberentscheidung 07.12. (nach 05:33 MEZ): „Los, Deploy mit dokumentierter Ausnahme“
Bedingungen: (1) Zugangserneuerung wie vorbereitet. (2) Vor dem Deployment beide roten Tests reproduzierbar als reine Datumsfehler nachweisen (isolierter Lauf mit kontrolliertem Datum bzw. korrigierten Testdaten, Bündel unverändert). (3) Zusätzlich korrektes Produktverhalten unter dem heutigen Datum nachweisen. (4) Bündel und Prüfsummen unverändert. (5) Ausnahmen mit Ursache, Nachweis, Risiko und Korrekturpflicht dokumentieren. (6) Probestart auf Datenkopie, Sicherung, Rückweg, Wiederherstellbarkeit vollständig prüfen. (7) Abbruch bei jeder weiteren Auffälligkeit, unklarem Nachweis oder fehlgeschlagenem Sicherheits- bzw. Wiederherstellungstest. (8) Nach dem Deployment Erreichbarkeit, Anmeldung, Rollenrechte, Mandantentrennung, Datenintegrität, Kernfunktionen prüfen. (9) Tests nachhaltig korrigieren. (10) E-8 erst abgeschlossen, wenn alle Abnahmekriterien belegt sind.
Teil 4 (Schlüsselverwahrung) ist ausgenommen und **offen**. Worker dürfen weiterarbeiten, ohne Deployment oder Messungen zu beeinträchtigen.

## Testausnahmen E-8 (Bedingung 5): Nachweis Opus/W224, 07.12.
Gilt nur für diese zwei Tests und nur für das Bündel `90c04c405787ad9e60d0b1536e51717af874f43e` (unverändert).

| | `import-schichtzyklus-uebernahme` „Rückwirkung (Beginn heute)“ | `w99-pool-basis` „ohne Modulfelder: Basis von vorher“ |
|---|---|---|
| Ursache | ab 07.12. liegt 03.01.2027 im 28-Tage-Fenster; Befund „freie Sonntage“ setzt „klären“, Rückwirkung wird in der Vorschau nicht gekennzeichnet | `anker` = Montag der laufenden Woche (07.12.), Pin stammt von 30.11. |
| Nachweis Datumsfehler | 3/3 rot (07.12.), 3/3 grün (Uhr 06.12.); korrigiert 3/3 grün und 245 künftige Daten (0–732 Tage) grün | ebenso: 3/3, 3/3, 3/3, 245/245 |
| Prüfschärfe | Mutation „Rückwirkungssperre entfernt“ wird erkannt | Mutation „anker nicht in der Basis“ wird erkannt |
| Produktverhalten heute | Beginn heute, −1, −30: 422 `RUECKWIRKEND`, Bestand byte-gleich; ohne ausdrückliche Zuordnung 0 Zuordnungen; Beginn morgen 200 | deterministisch; anderer Anker → andere Basis; Anker 30.11. → gepinnter Hash |
| Risiko | gering. Restschwäche: Zeile mit Befund wird in der Vorschau nicht als rückwirkend gekennzeichnet, Schreiben bleibt gesperrt | gering |
| Korrekturpflicht | `w224/e8-testdatum` `a015ffea` (nur die zwei Testdateien; 24/24 und 8/8); Integration nach E-8 mit Volllauf | ebenso |

`pruefungen/` gelangt nicht ins Bild (`.dockerignore`); die Korrektur ändert das Artefakt nicht.
