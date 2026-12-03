# CENTRIC – Arbeitsstand

Stand: 2026-12-03 06:25 Europe/Berlin · Koordinator: lokale Claude-Code-Sitzung auf dem Lenovo (`DESKTOP-TO0I59E`)

## Versionen
- Entwicklung: `acc45/steuerung-archiv` @ `4729d7b5`
- App live: `centric-dp:4729d7b` (Image-ID `sha256:39437c1cd475…`, über `compose.override.yml`), healthy, umgestellt 2026-12-03 05:18 UTC. Enthält Registrierungs-/Konto-Oberfläche (Schalter weiter aus), Sicherheitsfixes S1/S2 Verlustweg, Stichtag P2-27 (`CENTRIC_SCHICHTMODELL_WIRKUNG_AB`), Auskunft P2-25.
- Website live: Fassung aus `a8609474`, `/opt/proxy/sites/centric-website-a/releases/20261203T050747081449229Z-3211513`, öffentlich byte-gleich geprüft
- Rückweg App: `centric-dp:a860947` (davor `3085d90`, `053e668`), Anker `data/zustand/.env/compose.override.yml.vor-<ST>` im App-Verzeichnis (ST in `~/letzte-umstellung.txt`)
- Rückweg Website: `website-zurueck.sh 20261203T050747081449229Z-3211513` mit `WEB_DIR_HOST=/opt/proxy/sites/centric-website-a`
- Sicherung: `CENTRIC_PROD_IMAGE` zeigt auf das laufende Bild; Lauf 05:18 UTC ok; Ablage-Prüfung auf Datenkopie ohne Befund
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
| 1 | sonnet | Live-Prüfsuite (Selbststart-Prüfbetrieb, alle Rollen/Bereiche, Mandantengrenze) | läuft |
| 2 | opus | Vorprüfung ab Stichtag; Altfehler inventur/import/intelligence | läuft |
| 3 | sonnet | Pakete/Module freischaltbar, Erreichbarkeit je Rolle; Schreiber App.jsx/navigation.js | läuft |
| 4 | sonnet | Referenz-Tokens, Instrument Sans, Website im neuen Design; Schreiber Tokens/Schrift/website | läuft |
| 5 | sonnet | Testbetrieb für registrierte Konten | läuft |
| 6b | opus | Passwort-Zurücksetzen per Mail | läuft |
Produktionsänderungen: nur der Koordinator.

## Funktionsübersicht
`docs/CENTRIC-FUNKTIONEN.md` (122 Zeilen; Stand vor Live-Prüfung: alle „ungeprüft“).

## Blocker
- Mailweg: SMTP-Postfach (IONOS) fehlt in der Produktions-`.env` → Registrierung, Mailbestätigung, Mail-Benachrichtigungen.
- Hilfe-Assistent „an“: kein Antwortdienst/Anbieter (Entscheidung E-25/E-26).

## Berichte
Nächster Zweistundenbericht: Job `d8d6b32c`, Termin 08:17.
