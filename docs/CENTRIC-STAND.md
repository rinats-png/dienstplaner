# CENTRIC – Arbeitsstand

Stand: 2026-12-03 07:25 Europe/Berlin · Koordinator: lokale Claude-Code-Sitzung auf dem Lenovo (`DESKTOP-TO0I59E`)

## Versionen
- Entwicklung: `acc45/steuerung-archiv` @ `515db26c`
- App live: `centric-dp:d6556c8` (Image-ID `sha256:b84fa1ec0c1b…`), healthy, umgestellt 2026-12-03 06:21 UTC. Neu ggü. fcf7195: Push-Anmeldung in der Oberfläche repariert (P-1/P-2; vorher konnte kein Gerät Push einschalten), Importgrenze vor dem Senden (I-1). Neues Design (Tokens V2, Instrument Sans) seit fcf7195.
- Website live: Fassung aus `fcf7195` (neues Design, Instrument Sans), `/opt/proxy/sites/centric-website-a/releases/20261203T061831488452588Z-3234264`; alle 26 Dateien öffentlich byte-gleich geprüft
- Rückweg App: `centric-dp:fcf7195` (davor `35e335f`, `cefb619`, `4729d7b`, `a860947`, `3085d90`, `053e668`), Anker `*.vor-<ST>` im App-Verzeichnis (16 Anker, Platz 215 GB frei)
- Rückweg Website: `website-zurueck.sh 20261203T061831488452588Z-3234264` mit `WEB_DIR_HOST=/opt/proxy/sites/centric-website-a`
- Sicherung: `CENTRIC_PROD_IMAGE` zeigt auf das laufende Bild; Lauf 06:21 UTC ok; Ablage-Prüfung auf Datenkopie ohne Befund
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
| 1 | sonnet | Befunde Live-Suite: Selbststart-Zusatzcodes, 404 Rechtliches | läuft |
| 2 | opus | Playwright-Volllauf lokal (Vitest-Volllauf: 17 431 grün, 1 Umgebungsfall) | läuft |
| 3 | sonnet | App-Rahmen und Navigation nach Designreferenz | läuft |
| 4 | sonnet | (Tokens/Schrift/Website fertig) – Folgeauftrag | läuft |
| 5 | sonnet | Folgepunkte Push/Import (Klickziel, Umschaltkonflikt, Importrechte) | läuft |
| 6b | opus | Ablauf unbestätigter Konten, Testbetrieb-Anspruch normalisieren | läuft |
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
