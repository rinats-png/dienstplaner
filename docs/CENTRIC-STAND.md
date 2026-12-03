# CENTRIC – Arbeitsstand

Stand: 2026-12-03 07:40 Europe/Berlin · Koordinator: lokale Claude-Code-Sitzung auf dem Lenovo (`DESKTOP-TO0I59E`)

## Versionen
- Entwicklung: `acc45/steuerung-archiv` @ `0db7ee1`
- App live: `centric-dp:0db7ee1` (Image-ID `sha256:60ae95484b7a…`), healthy, umgestellt 2026-12-03 06:35 UTC. Neu ggü. 722d247: Selbststart-Zusatzcodes öffnen die App sofort (Platzhalterperson je Rolle, Leitungscode ohne Erstanmeldung – Abweichung vorläufig abgenommen, im Review W6b), Abfrage der Mailbestätigung nur bei eingeschaltetem Schalter (kein 404 mehr unter Rechtliches). Navigation nach Referenz seit 722d247, Push-Reparatur seit d6556c8, neues Design seit fcf7195.
- Website live: Fassung aus `fcf7195` (neues Design, Instrument Sans), `/opt/proxy/sites/centric-website-a/releases/20261203T061831488452588Z-3234264`; alle 26 Dateien öffentlich byte-gleich geprüft
- Rückweg App: `centric-dp:722d247` (davor `d6556c8`, `fcf7195`, `35e335f`, `cefb619`), Anker `*.vor-<ST>` im App-Verzeichnis
- Rückweg Website: `website-zurueck.sh 20261203T061831488452588Z-3234264` mit `WEB_DIR_HOST=/opt/proxy/sites/centric-website-a`
- Sicherung: `CENTRIC_PROD_IMAGE` zeigt auf das laufende Bild; Lauf 06:35 UTC ok; Ablage-Prüfung auf Datenkopie ohne Befund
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
| 1 | sonnet | Live-Suite L1/L3/L4 gegen Produktion 0db7ee1 (Befunde 1/2 behoben) | läuft |
| 2 | opus | Playwright-Volllauf lokal (Vitest-Volllauf: 17 431 grün, 1 Umgebungsfall) | läuft |
| 3 | sonnet | Rahmen-Tokens, Pillen zentrieren, Heute-Ansichten nach Referenz | läuft |
| 4 | sonnet | (Tokens/Schrift/Website fertig) – Folgeauftrag | läuft |
| 5 | sonnet | Folgepunkte Push/Import (Klickziel, Umschaltkonflikt, Importrechte) | läuft |
| 6b | opus | Sicherheitsreview aller heutigen Zusammenführungen | läuft |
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
