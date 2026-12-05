# F32 (W186): Geltungsbereich des Betriebsrats serverseitig

Grundlage: Betreiberentscheidung vom 05.12.2026, 11:00 (`ENTSCHEIDUNG-BETREIBER-2026-12-05-1100.md`, F32). Sie folgt auf F26/W171: `brGeltung` bestimmt die Einheit, `sichtGeltung` steht in der Antwort.

## Stand vorher

Ein Betriebsratszugang **ohne Personenbindung** bekam über `GET /api/bestand` den ganzen Betrieb in der Betriebsratssicht (`sicht.mjs`, Katalog `BETRIEB`, Spalte BR). Das galt für jede Sitzungseinheit: eindeutig, unklar und „ALLE“. Nur die Anzeige (Personaleinsatz) beschränkte sich auf die Einheit oder zeigte einen Hinweis.

## Jetzt

Der Filter `brGeltungFiltern` in `server/lib/sicht.mjs` wird in `bestandSicht` aufgerufen. Er gilt nur für den Betriebsrat ohne Person und wirkt nur auf die Antwort. Gespeichert wird nichts; Schreibwege sind nicht betroffen, weil der Betriebsrat außer der KI-Pause ohnehin nichts schreibt.

| Sitzungseinheit | Antwort |
|---|---|
| Genau eine Einheit E dieses Betriebs | **Personen:** alle, die je E angehörten (Zugehörigkeit, sonst `bereich`). **Einträge einer Person** (Schlüssel „Person\|Tag…“, Einträge mit `personId`, Listen von Personenkennungen) nur an Tagen, an denen die Person E angehörte. Das ist tagesgenau wie bei der Schichtverantwortung (WP-43). Ohne lesbaren Tag zählt, ob die Person je E angehörte. |
| `ALLE` | Ungefiltert wie bisher (ausdrücklich betriebsweit eingeräumt, `BR_BETRIEBSWEIT`). `sichtGeltung` bleibt `{ einheit: null }`, die Anzeige bleibt also wie nach F26. |
| Unklar: keine, leer, unbekannt, Einheit eines fremden Betriebs, doppelte Kennung | Keine Erweiterung: keine Einzelpersonendaten, nur die Mitglieder des Gremiums (siehe unten). Der Hinweis erscheint wie bisher. |
| Betriebsrat mit Person, alle anderen Rollen | Unverändert |

**Wahl im unklaren Fall:** Bisher lieferte der Server hier den ganzen Betrieb. Die Entscheidung sagt „keine automatische Erweiterung“ und im Zweifel „die minimal nötige Information“. Ein Zugang ohne eindeutige Einräumung bekommt deshalb keine Einzelpersonendaten. Das Recht des Betriebsrats auf Information wird dadurch nicht eingeschränkt: Ein korrekt eingeräumter Zugang (Einheit oder „ALLE“) oder ein personengebundener Zugang liefert die Daten weiter, und die Aggregate bleiben (unten).

**Was bleibt (Informationsrechte):**
- Alles ohne Personenbezug: Dienstarten, Einheiten samt Bedarf, Regelwerk, Monatsabschluss-Status.
- Die aggregierte Auswertung der Bestätigungen (`bestaetigungen`, mit Kleingruppenschutz).
- Die BR-Auswertung über ihren eigenen Weg (`/api/br-auswertung`). Sie wird nicht gefiltert, weil der Betriebsrat sie als Aggregat für den ganzen Betrieb braucht.

**Mitglieder des Betriebsrats** bleiben in `personen`, nur mit ihrem Personeneintrag aus der Betriebsratssicht. Ihre Tage außerhalb der Einheit sind nicht enthalten. Der Grund: Die Oberfläche führt eine Sitzung ohne Person als erste aktive Person der Rolle (`src/app/zugangssitzung.js`). Fehlte sie, käme statt des Hinweises die Meldung „keiner Person zugeordnet“.

**Teilweg:** Der Betriebsrat nutzt ihn nicht (`teilwegNutzbar`). Er bekommt keine Versionen, und ein Teilschreiben wird abgewiesen. Für Rollen, die den Teilweg nutzen, entstehen die Versionen wie bisher aus deren Sicht.

**Grenzen und offene Punkte:**
- Eine Person, die je der Einheit angehörte, erscheint mit ihrem Personeneintrag, auch wenn sie inzwischen woanders ist. Ihre Tage erscheinen nur, soweit sie in der Einheit lagen.
- Ob die Anzeige bei „ALLE“ den ganzen Betrieb zeigen soll statt des F26-Hinweises, ist eine eigene Frage. Hier ist nichts geändert.

**Tests:**
- `pruefungen/w186-br-geltung-server.test.js` deckt ab: Einheit A, Einheit B, ALLE, unklar (sieben Fälle), fremder Betrieb, personengebunden, andere Rollen, tagesgenauer Wechsel, Aggregate, Reinheit, HTTP und Teilweg.
- `pruefungen/w171-br-geltung.test.js`, Test „Sichtregeln unverändert“: Er vergleicht jetzt mit der betriebsweiten Sicht als Obermenge, weil die Antwort mit Einheit nicht mehr gleich der ohne ist (Begründung im Test).
