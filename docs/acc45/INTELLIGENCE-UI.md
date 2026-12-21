# Intelligence-Oberfläche: Grundlage und Einhängepunkte

Stand 2026-11-12, Basis integration/release-v4. Alle Schalter bleiben aus; es gibt keinen Produktivaufruf eines Anbieters.

## Grundlage (hier umgesetzt)

`server/lib/intelligence/schemas.mjs` zählte mit `Buffer.byteLength`. Dieselbe Datei läuft über `ki-client.js` und `anzeige.js` im Browser (KiAntwort, WP-I17). Dort gibt es kein `Buffer`; die Zustände fertig, Rückfall und Injektion brachen. Jetzt zählt `server/lib/intelligence/bytes.mjs` (`byteLaenge`, TextEncoder, abhängigkeitsfrei). Ergebnis gleich zu `Buffer.byteLength`, auch für einzelne Surrogate (beide ersetzen durch U+FFFD, 3 Bytes). Übrige Node-APIs (`Buffer`, `process`, `node:`) in `src/ansichten/intelligence/*`, `schemas.mjs`, `felder.mjs`: keine. Prüfung: `pruefungen/intelligence-oberflaeche-browser.test.js` (`npm run pruefung:intelligence-browser`).

## Einhängepunkte: bewusst nichts eingehängt

KiAntwort, KiEntwurf, ki-client.js und anzeige.js sind ein **unverdrahtetes WP-I17-Legacy-Gerüst** (FB4-15): Es gibt **0 Aufrufer im Produktcode** (geprüft in `pruefungen/intelligence-oberflaeche.test.js`) und keine `/ki`-Serverroute. Die Dateien bleiben ausschließlich wegen bestehender WP-I17-, Browser-Abnahme-, `v4-3b-plan`- und Inventar-Pins (`werkzeug/v4-inventar.mjs`, `pruefungen/fixtures/v4-radiusstufen-basis.json`) erhalten.

| Komponente | Fehlt | Entscheidung |
|---|---|---|
| KiAntwort (F1/F2, I22) | Serverroute, die eine Gateway-Antwort im Schema von `antwortLesen` liefert; es gibt keine Route `/ki` (Grenztest `intelligence-gateway-grenzen` verbietet sie) | Route und Ansicht je Funktion, Produktfreigabe F1/F2 |
| Hilfe-Frage (F9, I23, PR 219) | nichts: `hilfe-frage.jsx` hat eine eigene Darstellung. `/api/hilfe/frage` liefert `modell: { status, text }`, nicht die Gateway-Antwort; KiAntwort würde dort nur doppeln | kein Einhängen; Umstellung nur mit Änderung des Antwortformats |
| Änderungsübersicht (F15, I24) | eingehängt (WP-I24 Rest): Weg `/api/planaenderungen` (Konstante `AENDERUNGEN_AN`, Betrieb, Rolle) und Karte `AenderungenKarte` in Prioritäten; ohne `verfuegbar: true` des Servers wird nichts gezeigt | erledigt, siehe `wp-i24-nachweis.md` |
| Ausfall-Vorschlag (F3, I20) | eingehängt (WP-I20 Rest): Weg `/api/ausfallvorschlag` (Konstante `AUSFALL_AN`, Betrieb, Rolle nur Leitung und Planung) und Karte `AusfallKarte` in Prioritäten; ohne `verfuegbar: true` des Servers wird nichts gezeigt | Weg und Karte erledigt, dunkel; Gateway-Text offen, siehe `wp-i20-nachweis.md` |
| Nachrichten-Werkstatt (F5, I30) | eingehängt (WP-I30 Rest): Weg `/api/nachrichtenwerkstatt` (Konstante `NACHRICHTENWERKSTATT_AN`, Betrieb F5, nur Leitung und Planung) und Karte `NachrichtenWerkstattKarte` in Prioritäten; ohne `verfuegbar: true` nichts | erledigt, dunkel; siehe `wp-i30-nachweis.md` |
| Fragen an Daten (F6, I31) | eingehängt (WP-I31 Rest): Weg `/api/fragendaten` (Konstante `FRAGENDATEN_AN`, Betrieb F6, nur Leitung und Planung) und Karte `FragenKarte` in Prioritäten | erledigt, dunkel; siehe `wp-i31-nachweis.md` |

Sobald eine Route besteht: KiAntwort dort einhängen, nur hinter dem Schalter der Funktion, und kein Wort „KI“ in der Oberfläche, solange die Funktion aus ist.
