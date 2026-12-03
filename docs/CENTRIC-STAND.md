# CENTRIC – Arbeitsstand

Stand: 2026-12-03 06:15 Europe/Berlin · Koordinator: lokale Claude-Code-Sitzung auf dem Lenovo (`DESKTOP-TO0I59E`)

## Versionen
- Entwicklung: `acc45/steuerung-archiv` @ `a8609474`
- App live: `centric-dp:a860947` (Image-ID `sha256:3f74b6e91099…`, über `compose.override.yml`), healthy, umgestellt 2026-12-03 05:08 UTC
- Website live: Fassung aus `a8609474`, `/opt/proxy/sites/centric-website-a/releases/20261203T050747081449229Z-3211513`, öffentlich byte-gleich geprüft
- Rückweg App: `centric-dp:3085d90` (davor `centric-dp:053e668`), Anker `data/zustand/.env/compose.override.yml.vor-<ST>` im App-Verzeichnis (ST in `~/letzte-umstellung.txt`)
- Rückweg Website: `website-zurueck.sh 20261203T050747081449229Z-3211513` mit `WEB_DIR_HOST=/opt/proxy/sites/centric-website-a`
- Sicherung: `CENTRIC_PROD_IMAGE` zeigt auf das laufende Bild; Lauf 05:08 UTC ok
- Bau: Docker auf dem Lenovo für `p15` gesperrt (keine Gruppe `docker`); Images werden auf dem VPS aus dem gepushten Commit gebaut.

## Schalter live
An: `CENTRIC_DEMO`, `CENTRIC_SELBSTSTART`, `CENTRIC_TEILSPEICHERUNG`, `CENTRIC_ABSCHLUSS_SEGMENTWEISE`, `CENTRIC_ABSCHLUSS_OHNE_SPERRE`, `CENTRIC_IMPORT_AKTIV`, `CENTRIC_SCHICHTMODELL_PFLEGE`, `CENTRIC_HILFE_ASSISTENT=suche`; VAPID gesetzt.
Zurückgenommen (Befund Worker 2, 2026-12-03 06:05):
- `CENTRIC_SCHICHTMODELL_WIRKUNG=false` – rechnet sonst freigegebene Pläne rückwirkend um; Stichtag P2-27 (Variante B) wird gebaut (Worker 2).
- `CENTRIC_KONTOWIEDERHERSTELLUNG=0` – unabhängiges Sicherheitsreview läuft (Worker 6b).
- `CENTRIC_PUBLIC_REGISTRATION=false` – Oberfläche fehlt (Worker 5 baut sie), Mailweg fehlt (Betreiber: SMTP-Postfach).
- `CENTRIC_HILFE_ASSISTENT=suche` statt `an` – kein Antwortdienst (Gateway) vorhanden.

## Zuständigkeiten (Worker)
| Nr | Modell | Auftrag | Status |
|---|---|---|---|
| 1 | sonnet | Live-Prüfsuite (Selbststart-Prüfbetrieb, alle Rollen/Bereiche, Mandantengrenze) | läuft |
| 2 | opus | Stichtag P2-27, Auskunft P2-25 | läuft |
| 3 | sonnet | Pakete/Module freischaltbar, Erreichbarkeit je Rolle; Schreiber App.jsx/navigation.js | läuft |
| 4 | sonnet | Referenz-Tokens, Instrument Sans, Website im neuen Design; Schreiber Tokens/Schrift/website | läuft |
| 5 | sonnet | Oberfläche Registrierung/Konto; Schreiber src/main.jsx | läuft |
| 6b | opus | Sicherheitsreview Kontowiederherstellung | läuft |
Produktionsänderungen: nur der Koordinator.

## Funktionsübersicht
`docs/CENTRIC-FUNKTIONEN.md` (122 Zeilen; Stand vor Live-Prüfung: alle „ungeprüft“).

## Blocker
- Mailweg: SMTP-Postfach (IONOS) fehlt in der Produktions-`.env` → Registrierung, Mailbestätigung, Mail-Benachrichtigungen.
- Hilfe-Assistent „an“: kein Antwortdienst/Anbieter (Entscheidung E-25/E-26).

## Berichte
Nächster Zweistundenbericht: Job `d8d6b32c`, Termin 08:17.
