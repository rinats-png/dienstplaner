# CENTRIC – Arbeitsstand

Stand: 2026-12-03 08:10 Europe/Berlin · Koordinator: lokale Claude-Code-Sitzung auf dem Lenovo (`DESKTOP-TO0I59E`)

## Versionen
- Entwicklung: `acc45/steuerung-archiv` @ `609780b`
- App live: `centric-dp:609780b` (Image-ID `sha256:f1cae5660c23…`), healthy, umgestellt 2026-12-03 07:07 UTC. Neu ggü. 3f96696: Push-Klickziel öffnet die Ansicht, Push umschalten nur über /zustellung (kein Ganzspeichern, kein Konflikt), nach Import auf „Personal“, Verwaltung robust ohne optionale Listen, „Importieren“ nach derselben Regel wie der Server (W5; Review W6b ohne Befund). Startseiten, Schichtfarben usw. seit 3f96696.
- Website live: Fassung aus `fcf7195` (neues Design, Instrument Sans), `/opt/proxy/sites/centric-website-a/releases/20261203T061831488452588Z-3234264`; alle 26 Dateien öffentlich byte-gleich geprüft
- Rückweg App: `centric-dp:3f96696` (davor `ccdf15e`, `0db7ee1`, `722d247`, `d6556c8`, `fcf7195`), Anker `*.vor-<ST>` im App-Verzeichnis
- Rückweg Website: `website-zurueck.sh 20261203T061831488452588Z-3234264` mit `WEB_DIR_HOST=/opt/proxy/sites/centric-website-a`
- Sicherung: `CENTRIC_PROD_IMAGE` zeigt auf das laufende Bild; Lauf 07:07 UTC ok; Ablage-Prüfung auf Datenkopie ohne Befund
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
| 3 | sonnet | v4-visuell Beschäftigte (nurLeser), Monatsplan KPI + Aktionsleiste nach Referenz 08 | läuft |
| 4 | sonnet | Website gegen Referenz, vorschau.png neu | läuft |
| 5 | sonnet | Mail-Abläufe für SMTP-Freigabe vorbereiten (lokaler TLS-Empfänger, Live-Schrittliste) | läuft |
| 6b | opus | Vorrang: geführtes Skript + Smartphone-Anleitung zur Erneuerung aller Betreiberzugänge; danach Registrierungs-Freischaltprüfung | läuft |
| 7 | sonnet | Branchenmodule Ende zu Ende, Fehler beheben | läuft |
| 8 | sonnet | Funktions- und Designinventur (Kennzahlen für Berichte) | läuft |
Produktionsänderungen: nur der Koordinator.

## Funktionsübersicht
`docs/CENTRIC-FUNKTIONEN.md` (122 Zeilen; Stand vor Live-Prüfung: alle „ungeprüft“).

## Blocker
- Paketbeschreibungen (`server/lib/paketliste.mjs`) nennen weniger Module als nutzbar: Betreiberentscheidung offen.
- Mailweg: SMTP-Werte seit 05:58 UTC in der `.env` (`CENTRIC_MAIL_WEG=smtp`, smtp.ionos.de:465 tls), aber IONOS lehnt die Anmeldung ab (SMTP 535, IMAP ebenso) → Betreiber prüft Postfachpasswort. Registrierung bleibt aus.
- Betreiber-Zugangsdaten: aktiv „CENTRIC Hauptverwalter 2“ (2026-09-14), kein zweiter Faktor eingerichtet → Betreiber richtet Authenticator in der Maske ein, dann `python3 ~/verwalter-erneuern.py` auf dem VPS (Quelle `deploy/betreiber/verwalter-erneuern.py`).
- Hilfe-Assistent „an“: kein Antwortdienst/Anbieter (Entscheidung E-25/E-26).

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
