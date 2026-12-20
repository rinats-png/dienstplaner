# Migrationsbericht `migration.bericht` (Vorlage, K4-P6)

Leere Vorlage nach Ablaufkarte B.6 ([PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md](../PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md) §4)
und Neustart-Kurzbericht Pfad 0 ([K4-NEUSTART-NACHWEIS.md](K4-NEUSTART-NACHWEIS.md), N-5n).
Maschinenlesbare Begleitform: [migration-bericht.schema.json](migration-bericht.schema.json),
strikter Fail-Closed-Prüfer: `werkzeug/migration-bericht-pruefen.mjs`.

**Pflichtregeln beim Ausfüllen:** Nur feste Aufzählungswerte, begrenzte Ganzzahlen, Ja/Nein, ISO-Zeitstempel (UTC),
Commit-SHAs, Bild-Digests und Raum-Aliasse (`R01`, `R02`, …) aus `werkzeug/k4-bericht.mjs` (K4-P1).
Nie Klarnamen, Raumschlüssel, Betriebsnamen, Mailadressen, Telefonnummern, Hosts, IP-Adressen, URLs,
Dateipfade, Zugangscodes oder Schlüssel. Alle `[…]` sind vor der Prüfung mit `migration-bericht-pruefen.mjs --markdown`
zu ersetzen (ohne `--vorlage` werden offene Platzhalter abgelehnt). Ein ausgefüllter Bericht auf echter Kopie
bleibt außerhalb des öffentlichen Repositories.

## 0. Kopf

- schema: `1`
- art: `migration.bericht`
- releaseId: `[release-id]`
- pfad: `[pfad-0-neustart | kundenmigration-k0-k11]`
- modus: `[trocken | synthetisch | lokal-docker]`
- basisCommit: `[<7..40 hex>]`
- kandidatCommit: `[<7..40 hex> | null]`
- kandidatDigest: `[sha256:<64 hex> | null]`
- datum: `[JJJJ-MM-TTTHH:MM:SSZ]`
- prueferRolle: `[betreiber | koordinator | ci-synthetisch | pruefer]`
- ergebnis: `[bestanden | fehlgeschlagen | abgebrochen | nicht_ausgefuehrt]`
- abgebrochenIn: `[K0..K11 | null]`

## 1. Ablauf K0–K11

| Schritt | Status | Exit erwartet | Exit tatsächlich | Dauer (s) | Befundcode |
|---|---|---|---|---|---|
| K0 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| ENTFAELLT_PFAD_0 \| ISOLATION_VERLETZT \| EXIT_UNERWARTET] |
| K1 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| ENTFAELLT_PFAD_0 \| SICHERUNG_FEHLER \| EXIT_UNERWARTET] |
| K2 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| ENTFAELLT_PFAD_0 \| EXIT_UNERWARTET] |
| K3 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| ENTFAELLT_PFAD_0 \| SICHERUNG_FEHLER \| EXIT_UNERWARTET] |
| K4 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| KENNUNG_KEIN_STRING \| ABGLEICH_ABWEICHUNG \| PROBE_FEHLGESCHLAGEN \| WRAPPER_ABGELEHNT] |
| K5 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| ENTFAELLT_PFAD_0 \| EXIT_UNERWARTET] |
| K6 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| ENTFAELLT_PFAD_0 \| ZWEIFAKTOR_ERWARTET_ABWESEND_274BFA0 \| EXIT_UNERWARTET] |
| K7 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| ENTFAELLT_PFAD_0 \| EPOCHE_ERNEUERT \| EXIT_UNERWARTET] |
| K8 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| ENTFAELLT_PFAD_0 \| EXIT_UNERWARTET] |
| K9 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| ENTFAELLT_PFAD_0 \| EXIT_UNERWARTET] |
| K10 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| ENTFAELLT_PFAD_0 \| EXIT_UNERWARTET] |
| K11 | [bestanden \| fehlgeschlagen \| abgebrochen \| nicht_ausgefuehrt \| entfaellt] | [0..255 \| null] | [0..255 \| null] | [0..86400 \| null] | [OK \| NICHT_AUSGEFUEHRT \| ENTFAELLT_PFAD_0 \| EXIT_UNERWARTET] |

## 2. Startschreibvorgänge (W-1…W-9, STARTBLOCK)

Hinweis zu Pfad 0 (leeres Daten- und Zustandsverzeichnis, siehe [RUNBOOK-ERSTWECHSEL-V4R1.md](../RUNBOOK-ERSTWECHSEL-V4R1.md) §8a):
W-1, W-2, W-4, W-5, W-7, W-8 und STARTBLOCK schreiben auch auf leerem Bestand; W-3, W-6 und W-9 schreiben beim Start nichts.

| Eintrag | Verhalten |
|---|---|
| STARTBLOCK | [schreibt \| schreibt_nicht \| nicht_geprueft] |
| W-1 | [schreibt \| schreibt_nicht \| nicht_geprueft] |
| W-2 | [schreibt \| schreibt_nicht \| nicht_geprueft] |
| W-3 | [schreibt \| schreibt_nicht \| nicht_geprueft] |
| W-4 | [schreibt \| schreibt_nicht \| nicht_geprueft] |
| W-5 | [schreibt \| schreibt_nicht \| nicht_geprueft] |
| W-6 | [schreibt \| schreibt_nicht \| nicht_geprueft] |
| W-7 | [schreibt \| schreibt_nicht \| nicht_geprueft] |
| W-8 | [schreibt \| schreibt_nicht \| nicht_geprueft] |
| W-9 | [schreibt \| schreibt_nicht \| nicht_geprueft] |

## 3. K4-Ergebnisse (über K4-P1 geschwärzt)

- wrapperFassung: `1`
- wrapperAngewandt: `[true | false]`
- entferntZeilen: `[0..9999999]`
- entferntMitStufenwort: `[0..9999999]`
- raeumeGezaehlt: `[0..9999999]`
- betriebskennungenExit: `[0..255 | null]`
- abgleichOk: `[true | false | null]`
- abgleichGleich: `[0..9999999 | null]`
- abgleichAbweichend: `[0..9999999 | null]`
- abgleichFehlend: `[0..9999999 | null]`
- abgleichNachStart: `[0..9999999 | null]`
- abgleichAusgelassen: `[0..9999999 | null]`
- migrationsprobeExit: `[0..255 | null]`
- k6Notbetrieb: `[zulaessig | unzulaessig | entfaellt_pfad_0 | nicht_geprueft]`
- k3DauerSekunden: `[0..86400 | null]`
- k7DauerSekunden: `[0..86400 | null]`
- k7EpocheErneuert: `[true | false | null]`

## 4. Sicherheitsbestätigungen

- netzGetrennt: `[true | false]`
- keineMailPushSchluessel: `[true | false]`
- datenschutzlaufNichtAn: `[true | false]`
- keineKlarnamenBestaetigt: `[true | false]`
- echtdatenVerwendet: `[true | false]`
- kopieGeloescht: `[true | false | null]`

## 5. Abschluss

- bemerkungsCodes: `[NEUSTART_LEERER_BESTAND_NACH_SICHERUNG | SYNTHETISCH_KEIN_ECHTDATENBELEG | DAUER_AUS_N3_RICHTWERT | ALTFORM_GEPRUEFT | KEIN_AUTOMATISCHER_RUECKSPRUNG | K6_2FA_NICHT_ABGEFRAGT | KOPF_OHNE_KANDIDATEN_DIGEST | TROCKENLAUF_OHNE_AUSFUEHRUNG | BLOCKIERT_VORBEDINGUNG_OFFEN]`
