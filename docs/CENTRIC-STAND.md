# CENTRIC – Arbeitsstand

Stand: 2026-12-03 05:50 Europe/Berlin · Koordinator: lokale Claude-Code-Sitzung auf dem Lenovo (`DESKTOP-TO0I59E`)

## Versionen
- Entwicklung: `acc45/steuerung-archiv` (Basis `9e2c94ab`)
- Live App: `centric-dp:053e668` (über `compose.override.yml`), healthy
- Live Website: Stand vor Neubau (Fassung noch zu ermitteln)

## Zuständigkeiten (Worker)
| Nr | Rolle | Modell | Auftrag | Status |
|---|---|---|---|---|
| 1 | Auslieferung/Laufzeit | sonnet | Bild lokal bauen, Start mit allen Schaltern auf synthetischen Daten, Übertragungsweg | läuft |
| 2 | Server/Fachfunktionen | opus | Verdrahtung der Schalter serverseitig, fehlende Teile | läuft |
| 3 | App/Bedienbarkeit | sonnet | Erreichbarkeit aller Bereiche je Rolle, Module/Pakete freischaltbar | läuft |
| 4 | Design/Website | sonnet | Website-Bau, Barrierefreiheit; Designreferenz fehlt noch | läuft |
| 5 | Integrationen | sonnet | SMTP/Mail, VAPID/Push, Registrierung, Wiederherstellung, Import/Export | läuft |
| 6 | Vollständigkeit | sonnet | Funktionsübersicht aus Code und Doku | läuft |
Produktionsänderungen: nur der Koordinator.

## Funktionsübersicht
(wird von Worker 6 gefüllt)

## Blocker
- Designreferenzdateien liegen nicht auf dem Lenovo (Pfad angefragt).
- Mailweg: kein SMTP/Resend in der Produktions-`.env`.

## Berichte
Erster Zweistundenbericht fällig ca. 07:50.
