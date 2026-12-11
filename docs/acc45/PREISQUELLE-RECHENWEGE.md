# Preisquelle und Rechenwege (Preisversion 2026-12-11)

Stand 11.12.2026, Paket „neue Preisversion und gemeinsame Preisquelle“ (Betreiberbeschluss 11.12.2026, Teil L Nr. 51–60). Nichts hier macht einen Preis buchbar; `PAKET_FREIGABEN` bleibt leer, die öffentliche Preisfreigabe hängt weiter von der Rechtsfreigabe ab.

## Versionen

| Version | Rolle | Unterschied |
|---|---|---|
| 2026-11-24 | historisch, Bestand ohne Versionsangabe | vorläufiges Modell, kein Rabatt, keine Intelligence |
| 2026-12-03 | historisch, unverändert (Prüfsumme im Test `preise-version-1211`) | Jahresrabatt 10 %, Pilotrabatt 20 % |
| 2026-12-11 | **aktuell** (`AKTUELLE_PREISVERSION`) | Jahresrabatt 15 %, Pilotrabatt 20 % für zwölf Vertragsmonate (ganze Monate ab dem Beginnmonat, nach 60 kostenlosen Pilottagen, erste zehn Pilotunternehmen), keine Kombination (der höchste gilt), Rabattumfang (Grundtarif, Planer, Standorte, Pakete), Zusatzpaket mit 4 € API-Budget bestätigt, Tarifzuordnung T6 ab Business und R7/R8 in allen Tarifen |

Ein Vertrag behält seine Version (`preisversionFuer`, Serverfelder `preisversion`, `preisversionZustimmungen`); der Wechsel braucht Zustimmung und wirkt ab dem Folgemonat. Neue Buchungen und Tarifwechsel nur unter der aktuellen Version (Bestandsregel 04.12.2026, `buchungPreisversionPruefen`).

## Die eine Rechnung

`preisRechnen(version, eingabe)` in `server/lib/preise.mjs` ist die einzige Preisarithmetik (Grundtarif, Planer, Standortstaffel, Pakete über `paketPosten`, Intelligence, Zusatzcredits, Rabatte). Alle anderen Wege rufen sie:

| Weg | Datei | Aufruf |
|---|---|---|
| Monatspreis eines Betriebs (Betreiberkonsole, `betreiberSicht`, Abrechnung) | `src/lib/fachlogik.js` `preis()` | `preisRechnen`; danach nur Sonderpreis, kostenlose Zeit, Aussetzung (`src/preisgestaltung.js` `monatspreis`) |
| Anteilig und Rechnung | `preisAnteilig()`, `baueRechnung()` | `preis()`; Nachlasszeile nach Art (Jahresvorauszahlung, Pilotrabatt, vereinbarter Nachlass), Intelligence-Posten aus der Quelle |
| App-Rechner (öffentlich und Verwaltung) | `src/stufen.js` `preisFuer()` (`src/main.jsx`, `src/ansichten/mandantenrechner.jsx`) | `preisRechnen`; Gruppierung der Pakete über `paketkosten()` = `paketPosten` |
| Standortzuschlag in der Anzeige | `src/standorte.js` | `standortZuschlagFuer` der Version |
| Website (`website/preise.json`, `website/build.py`) | `werkzeug/website-preise.mjs` | `websitePreise()` der Quelle |
| Gateway-Tarife und Zusatzpaket | `server/lib/intelligence/gateway/credits.mjs` | aus der aktuellen Version abgeleitet |
| Werkzeug Modulprüfung | `werkzeug/modulpruefung.mjs` | `preisRechnen` |
| Rechnungsprüfung am Server | `server/lib/rechnungsausgang.mjs` | liest Paketpreise und Enthaltenregeln der Version; prüft Positionen, rechnet keine Preise |

Gleichlauf-Beweis: `pruefungen/preise-gleichlauf.test.js`, Version und Rabatte: `pruefungen/preise-version-1211.test.js`, `pruefungen/preise-eigenschaften.test.js`.

Bekannte Restkopie: der Selbsttest der Anwendung (`src/pruefung.jsx`, wird nur auf Anforderung geladen) trägt noch ein eigenes, überholtes Preismodell je Standort für seine internen Prüfungen; er bestimmt keinen Preis eines Kunden.

## Rabatte (Nr. 58, 59)

Kandidaten je Monat: Jahresvorauszahlung (`preisgestaltung.jahresvorauszahlung = { ab }`, zwölf Monate ab dem Beginnmonat, danach regulär), Pilotrabatt (`preisgestaltung.pilotrabatt = { nummer, seit }`, Nummer 1 bis 10, ganze Monate), vereinbarter Nachlass (`rabattGrund`). Es gilt der höchste, nie die Summe. Er wirkt nur auf rabattfähige Posten (`rabatte.gilt`); Intelligence, Zusatzcredits, persönliche Einrichtung und Datenmigration sind es nie. Ein Sonderpreis ersetzt die Rechnung; Standardrabatte kommen darauf nicht hinzu.

## Intelligence je Betrieb (Nr. 56)

`server/lib/intelligence-buchung.mjs` (rein): `preisgestaltung.intelligence = { tarif, ab, bis?, zustimmung, zusatzpakete[] }`. Ohne ausdrückliche Zustimmung gilt nichts. Credits und API-Budget je Betrieb und Kalendermonat, kein Übertrag; Zusatzpaket (500 Credits, 15 €, 4 € Budget) nur für den gebuchten Monat. Durchsetzung im Gateway über `Limits` (`grenzenFuer`); das Gateway ist weiter nicht an die Produktion angeschlossen, es gibt keinen Schreibweg für Buchungen und keine externe API.

## Tarifzuordnung (Nr. 55)

`funktionen` der Version (`T6` ab Business, `R7`/`R8` ab Basis), Prüfung `tarifHatFunktion(version, tarif, nr)`. Heute sperrt kein Schreibweg nach Tarif (`docs/acc45/TARIFZUORDNUNG-VORSCHLAG.md`); die Zuordnung wirkt auf Angebot, Website und App-Rechner. Eine technische Sperre (zum Beispiel Betriebsmittel in Basis) würde bestehende Basis-Betriebe beschneiden und braucht eine eigene Entscheidung.

## Nachtrag nach dem Review (11.12.2026)

- Gateway-Zahlen: `server/lib/intelligence/gateway/credits.mjs` behält eigene Konstanten (Modulgrenze, `pruefungen/intelligence-gateway-grenzen.test.js`: keine Importe aus `server/lib/*.mjs`). Der Gleichlauf mit der Preisquelle 2026-12-11 (19/1000/8, 39/2500/20, 89/5000/35, Zusatzpaket 500/15/4) steht in `pruefungen/preise-intelligence-buchung.test.js`; weicht eine Zahl ab, wird er rot. Gebuchte Grenzen je Betrieb und Monat (mit Zusatzpaketen) kommen über den Haken `grenzenFuer(betrieb, monat)` von außen (`intelligenceGrenzen`).
- Sonderpreis: ersetzt nur Grundtarif, Planer, Standorte und Pakete. Gebuchte Intelligence und Zusatzcredits stehen daneben (nie rabattiert, eigene Rechnungszeilen); der vereinbarte Nachlass wirkt nur auf den Sonderpreis.
- Eingabeprüfung im Betreiber-PUT: `preisgestaltungVertragFehler` (Jahresvorauszahlung, Pilotrabatt, Intelligence) liefert 400 mit Code `PREISGESTALTUNG_UNGUELTIG`; unveränderte Angaben bleiben unberührt. Pilotnummern werden nur innerhalb des Raums auf Doppelte geprüft.

### Offene Punkte (bewusst nicht umgesetzt)

1. **Eindeutigkeit der Pilotnummer über alle Mandanten:** nicht prüfbar, ohne dass der Schreibweg Räume überblickt (Mandantentrennung). Entscheidung nötig: eine zentrale Vergabe (nur Betreiberbestand) oder Organisationsregel.
2. **C-4:** `freiBis` und Aussetzung setzen die Intelligence-Rechnung auf 0, das Gateway gewährt über `grenzenFuer` das gebuchte Kontingent weiter. Gewollt oder nicht (kostenfreie Nutzung der API-Budgets) ist offen; vor einer Aktivierung der Buchung zu klären.
3. **C-5:** Die Tarifzuordnung T6 (ab Business) ist nicht serverseitig erzwungen (`tarifHatFunktion` ist vorhanden, kein Schreibweg wendet sie an); vor der Freigabe der Funktion zu verdrahten.
