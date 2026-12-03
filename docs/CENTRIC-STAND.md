# CENTRIC – Arbeitsstand

Stand: 2026-12-03 09:10 Europe/Berlin · Koordinator: lokale Claude-Code-Sitzung auf dem Lenovo (`DESKTOP-TO0I59E`)

## Versionen
- Entwicklung: `acc45/steuerung-archiv` @ `1350351a`
- App live: `centric-dp:5b590d9` (Image-ID `sha256:e9c6c88e14e5…`), healthy, umgestellt 2026-12-03 09:17 UTC. Neu: Säulendiagramme und uv-Warn-/Rotfarben repariert (W8), 33 Belastbarkeit, 30/31 angeglichen (W8), 27/32/35 (W4), Telefon 43–45 + I-1/I-2 (W3), /gesund 503 bei nicht schreibbarem Zustand (W2), P18-1 bis P18-3b dunkel (ENTWURFSMODELL_AN=false; Reviews W6b ohne Restbefund). SMTP live (seit 08:12 UTC); alle Mailabläufe im isolierten Probecontainer Ende zu Ende grün (Registrierung, Rücksetzen, Mailbestätigung, Benachrichtigung). Öffentliche Registrierung weiter AUS (wartet auf Erneuerung der Betreiberzugänge). Kennzahlen 10:17: Funktionen 65,0 %, Design 74,2 % (mit Abnahme), gesamt 67,5 %. P18-4 wegen H-1 (Fachprüfung umgangen) nicht integriert, Fix 01e07d25 in Nachprüfung.
- Website live: Release `20261203T080556600104308Z-3279282`, Quellstand unverändert seit 7fdcb2d, 26/26 öffentlich byte-gleich (geprüft 08:44 UTC)
- Rückweg App: `centric-dp:0ed91cc` (davor `7fdcb2d`, `1688493`), Anker `*.vor-<ST>` im App-Verzeichnis (`~/letzte-umstellung.txt`)
- Rückweg Website: `website-zurueck.sh 20261203T071640980677226Z-3259029` mit `WEB_DIR_HOST=/opt/proxy/sites/centric-website-a`
- Sicherung: `CENTRIC_PROD_IMAGE` zeigt auf das laufende Bild; Lauf 08:05 UTC ok; Ablage-Prüfung auf Datenkopie ohne Befund
- Bau: Docker auf dem Lenovo für `p15` gesperrt (keine Gruppe `docker`); Images werden auf dem VPS aus dem gepushten Commit gebaut.

## Schalter live
An: `CENTRIC_DEMO`, `CENTRIC_SELBSTSTART`, `CENTRIC_TEILSPEICHERUNG`, `CENTRIC_ABSCHLUSS_SEGMENTWEISE`, `CENTRIC_ABSCHLUSS_OHNE_SPERRE`, `CENTRIC_IMPORT_AKTIV`, `CENTRIC_SCHICHTMODELL_PFLEGE`, `CENTRIC_HILFE_ASSISTENT=suche`; VAPID gesetzt.
Zurückgenommen (Befund Worker 2, 2026-12-03 06:05):
- `CENTRIC_SCHICHTMODELL_WIRKUNG=false` – rechnet sonst freigegebene Pläne rückwirkend um; Stichtag P2-27 ist gebaut; vor dem Einschalten fehlen noch Vorprüfung ab Stichtag (Worker 2), P2-28 Teilzeitprofil und eine Betreiberfreigabe des Stichtags.
- `CENTRIC_KONTOWIEDERHERSTELLUNG=0` – Review fertig (S1/S2 behoben); bleibt aus: Trägerbenachrichtigung I.11 fehlt, WR-4 offen, O1 (Rücksprung belebt ersetzten Faktor) und H1 offen.
- `CENTRIC_PUBLIC_REGISTRATION=false` – Oberfläche live; Mailweg fehlt (Betreiber: SMTP-Postfach).
- `CENTRIC_HILFE_ASSISTENT=suche` statt `an` – kein Antwortdienst (Gateway) vorhanden.

## Zuständigkeiten (Worker)
| Nr | Modell | Auftrag | Status |
|---|---|---|---|
| 1 | sonnet | Live-Suite A2 gegen ccdf15e (0db7ee1-Lauf: 12 grün, Befund W1-L3 behoben) | läuft |
| 2 | opus | Playwright-Volllauf lokal (Vitest-Volllauf: 17 431 grün, 1 Umgebungsfall) | läuft |
| 3 | sonnet | Rahmenabweichungen aller Ansichten (Rubrik, H1-Größe, Kopfknöpfe, Telefon-Kopf), Start Intelligence/Halbkreis, Monatsplan Filter/Besetzung | läuft |
| 4 | sonnet | (Kontrast, Radius-Spec, Website fertig) – Folgeauftrag | läuft |
| 5 | sonnet | Exportwege Ende zu Ende (Mail-Ablaufprüfung fertig) | läuft |
| 6b | opus | Laufendes Sicherheitsreview der Design-Integrationen (W3/W4/W8) | läuft |
| 7 | sonnet | Branchenmodule Ende zu Ende, Fehler beheben | läuft |
| 8 | sonnet | Offene Referenzansichten 29/30/11/12 + Diagramme (Inventur fertig: 127 Funktionen, 13/47 Ansichten) | läuft |
Produktionsänderungen: nur der Koordinator.

## Funktionsübersicht
`docs/CENTRIC-FUNKTIONEN.md` (122 Zeilen; Stand vor Live-Prüfung: alle „ungeprüft“).

## Blocker
- Paketbeschreibungen (`server/lib/paketliste.mjs`) nennen weniger Module als nutzbar: Betreiberentscheidung offen.
- Mailweg: SMTP-Werte seit 05:58 UTC in der `.env` (`CENTRIC_MAIL_WEG=smtp`, smtp.ionos.de:465 tls), aber IONOS lehnt die Anmeldung ab (SMTP 535, IMAP ebenso) → Betreiber prüft Postfachpasswort. Registrierung bleibt aus.
- Betreiber-Zugangsdaten: aktiv „CENTRIC Hauptverwalter 2“ (2026-09-14), kein zweiter Faktor eingerichtet → Betreiber richtet Authenticator in der Maske ein, dann `python3 ~/verwalter-erneuern.py` auf dem VPS (Quelle `deploy/betreiber/verwalter-erneuern.py`).
- Hilfe-Assistent „an“: kein Antwortdienst/Anbieter (Entscheidung E-25/E-26).

## Vermerke
- Geteilte Dienste (E-6 D-1 bis D-1d, W12): Offene Vormonate ändern Plan- und Kontostunden bei geteilten Diensten, weil jetzt beide Abschnitte zählen. Das ist eine gewollte Korrektur. Geschlossene Monate bleiben eingefroren (Rechenstand 3 nennt sich in der Lohnausgabe, neue Abschlüsse Rechenstand 4).

## Berichte
Nächster Zweistundenbericht: Job `d8d6b32c`, Termin 08:17.

## Berichtsvorgaben (Betreiber, 2026-12-03 ~08:20, verbindlich ab dem nächsten Zweistundenbericht)

Jeder Bericht in `docs/berichte/JJJJ-MM-TT/HHmm-FORTSCHRITT.md` enthält zusätzlich:
1. Gesamtzahl der Funktionen, je Funktion Entwicklungs-, Live- und Prüfstatus (Quelle: `docs/kennzahlen/funktionen.json`, W8).
2. Prozentualer Gesamtfortschritt mit offengelegter Berechnungsgrundlage (`werkzeug/kennzahlen.mjs`).
3. Fertigstellungsprognose mit Zeitbereichen und voraussichtlichem Abschlussdatum.
4. Designfortschritt anhand aller Referenzansichten in `design/referenz/ansichten/` (`docs/kennzahlen/design.json`).
5. Tatsächlicher Einsatz der externen Repositories (Auftrag §9) und deren Nutzen – ehrlich, auch „nicht eingesetzt“.
6. Tokenverbrauch, Modellverteilung und Modellquoten, soweit messbar (Agent-Nutzungsangaben).
7. Veränderung der Prognose gegenüber dem vorherigen Bericht.
Kapazität alle zwei Stunden prüfen; Parallelität schrittweise erhöhen, wenn der Durchsatz steigt (seit 08:25: acht Worker).
