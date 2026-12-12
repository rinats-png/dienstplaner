# CENTRIC – Sachlicher Stand

Aktueller Entwicklungs- und Produktionsstand: `docs/UEBERGABE-REL-2026-12-11.md`. Die frühere Arbeitssteuerung ist archiviert; diese Datei enthält nur noch den Schalterstand (von Tests gepinnt).

## Schalter live
An: `CENTRIC_DEMO`, `CENTRIC_SELBSTSTART`, `CENTRIC_TEILSPEICHERUNG`, `CENTRIC_ABSCHLUSS_SEGMENTWEISE`, `CENTRIC_ABSCHLUSS_OHNE_SPERRE`, `CENTRIC_IMPORT_AKTIV`, `CENTRIC_SCHICHTMODELL_PFLEGE`, `CENTRIC_HILFE_ASSISTENT=suche`; VAPID gesetzt.
Zurückgenommen (Befund Worker 2, 2026-12-03 06:05):
- `CENTRIC_SCHICHTMODELL_WIRKUNG=false` – rechnet sonst freigegebene Pläne rückwirkend um; Stichtag P2-27 ist gebaut; vor dem Einschalten fehlen noch Vorprüfung ab Stichtag (Worker 2), P2-28 Teilzeitprofil und eine Betreiberfreigabe des Stichtags.
- `CENTRIC_KONTOWIEDERHERSTELLUNG=0` – I.11, H1 und O1 erledigt (W18 03.12.: Nachweis `docs/acc45/WR-3-NACHWEIS.md` §11, Prüflücke O1 mit 47f60456 geschlossen); O1 wird nur mit `CENTRIC_ABLOESEBUCH=true` verhindert, beide Schalter gehören zusammen. Bleibt aus: WR-4 (Zweitfreigabe für `betreiber-2fa-zuruecksetzen`) braucht Betreiberentscheidung I.6.
- `CENTRIC_PUBLIC_REGISTRATION=false` – Oberfläche live; Mailweg SMTP funktioniert (seit 03.12. 09:12 MEZ; SMTP-Anmeldeprobe 04.12. ~07:55 MEZ aus dem Produktionscontainer (nur EHLO/AUTH/QUIT, keine Zustellung, keine Werte ausgegeben): AUTH 235). Einschalten der Registrierung ist eine eigene Freischaltung mit Live-Prüfung, kein Blocker mehr durch den Mailweg.
- `CENTRIC_HILFE_ASSISTENT=suche` statt `an` – kein Antwortdienst (Gateway) vorhanden.

