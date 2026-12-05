# F32 (W186): Geltungsbereich des Betriebsrats serverseitig

Grundlage: Betreiberentscheidung vom 05.12.2026, 11:00 (`ENTSCHEIDUNG-BETREIBER-2026-12-05-1100.md`, F32). Sie folgt auf F26/W171: `brGeltung` bestimmt die Einheit, `sichtGeltung` steht in der Antwort.

## Stand vorher

Ein Betriebsratszugang **ohne Personenbindung** bekam über `GET /api/bestand` den ganzen Betrieb in der Betriebsratssicht (`sicht.mjs`, Katalog `BETRIEB`, Spalte BR). Das galt für jede Sitzungseinheit: eindeutig, unklar und „ALLE“. Nur die Anzeige (Personaleinsatz) beschränkte sich auf die Einheit oder zeigte einen Hinweis.

## Schalter (Korrektur nach Opus-Prüfung)

Die Begrenzung steht **dunkel hinter `CENTRIC_BR_GELTUNG_SERVER`** (Vorgabe aus, nur genau `true`; registriert in `server/lib/schalter.mjs`, `RELEASE-SCHALTER.json` als `schalter-aus`, Betriebshandbuch, `.env.example` auskommentiert, `deploy/haertung-soll.json`, Inventur-Konsole).

**Ohne Schalter** gilt das Verhalten wie vor W186: Der Betriebsrat ohne Person bekommt den ganzen Betrieb in der Betriebsratssicht, `sichtGeltung` und der F26-Hinweis bleiben. Grund: Codes aus der Oberfläche entstehen mit `gruppe: null` (`daten.mjs`, Code-Anlage), und „ALLE“ kann nur der Verwalter über `/einrichten` setzen. Mit sofort wirksamer Begrenzung verlören **bestehende Betriebsratscodes sofort alle Einzelpersonendaten** — eine eigenmächtige Einschränkung gesetzlicher Informationsrechte (§ 80 BetrVG), die der Betreiber ausschließt.

### Einschaltvoraussetzung

Der Schalter wird erst eingeschaltet, wenn alle drei Punkte erledigt und festgehalten sind:

1. **Inventur der Betriebsratscodes:** alle Zugangscodes der Rolle `betriebsrat` je Raum und Betrieb, die **ohne Person** sind, mit ihrer Einheit (`gruppe`). Zu klären sind besonders Codes mit `gruppe: null`, leerer, unbekannter oder fremder Einheit — diese bekämen nach dem Einschalten keine Einzelpersonendaten mehr. Die Inventur liest nur (keine Codes, keine Geheimnisse im Bericht; nur Anzahl je Betrieb und Einheitsart).
2. **Einheit bzw. „ALLE“ setzen:** Für jeden betroffenen Code legt die Leitung fest, welcher Geltungsbereich eingeräumt ist. Der Weg:
   - **Einheit oder „ALLE“:** Die Oberfläche legt Codes nur mit `gruppe: null` an; eine Einheit oder „ALLE“ setzt heute nur der Verwalter über `/einrichten` (Verwalterschlüssel, Feld `gruppe`). Die Leitung nennt dem Verwalter schriftlich je Code die eingeräumte Einheit oder „ALLE“; der Verwalter legt den Code damit neu an, der alte wird widerrufen.
   - **Person:** Alternativ bindet die Leitung den Zugang an eine Person (personengebundener Betriebsrat; unverändert betriebsweit, nicht vom Schalter erfasst).
   - Ein Weg, auf dem die Leitung die Einheit selbst in der Oberfläche setzt, existiert noch nicht (offener Punkt; ohne ihn bleibt der Verwalterweg).
   - Bis alle Codes eine eindeutige Einräumung tragen, bleibt der Schalter aus.
3. **Betreiberbestätigung:** Der Betreiber bestätigt schriftlich, dass die Inventur vollständig ist, jeder Code eine Einheit, „ALLE“ oder eine Person trägt und die Betriebsräte der betroffenen Betriebe informiert sind. Erst danach wird `CENTRIC_BR_GELTUNG_SERVER=true` in der `.env` gesetzt und der Container neu erzeugt.

## Jetzt (mit Schalter)

Der Filter `brGeltungFiltern` in `server/lib/sicht.mjs` wird in `bestandSicht` aufgerufen. Er gilt nur für den Betriebsrat ohne Person und wirkt nur auf die Antwort. Gespeichert wird nichts; Schreibwege sind nicht betroffen, weil der Betriebsrat außer der KI-Pause ohnehin nichts schreibt.

| Sitzungseinheit | Antwort |
|---|---|
| Genau eine Einheit E dieses Betriebs | **Personen:** alle, die je E angehörten (Zugehörigkeit, sonst `bereich`). **Einträge einer Person** (Schlüssel „Person\|Tag…“, Einträge mit `personId`, Listen von Personenkennungen) nur an Tagen, an denen die Person E angehörte. Das ist tagesgenau wie bei der Schichtverantwortung (WP-43). Ohne lesbaren Tag zählt, ob die Person je E angehörte. |
| `ALLE` | Ungefiltert wie bisher (ausdrücklich betriebsweit eingeräumt, `BR_BETRIEBSWEIT`). `sichtGeltung` bleibt `{ einheit: null }`, die Anzeige bleibt also wie nach F26. |
| Unklar: keine, leer, unbekannt, Einheit eines fremden Betriebs, doppelte Kennung | Keine Erweiterung: keine Einzelpersonendaten, nur die Mitglieder des Gremiums (siehe unten). Der Hinweis erscheint wie bisher. |
| Betriebsrat mit Person, alle anderen Rollen | Unverändert |

**Wahl im unklaren Fall:** Bisher lieferte der Server hier den ganzen Betrieb. Die Entscheidung sagt „keine automatische Erweiterung“ und im Zweifel „die minimal nötige Information“. Ein Zugang ohne eindeutige Einräumung bekommt deshalb keine Einzelpersonendaten. Das Recht des Betriebsrats auf Information wird dadurch nicht eingeschränkt: Ein korrekt eingeräumter Zugang (Einheit oder „ALLE“) oder ein personengebundener Zugang liefert die Daten weiter, und die Aggregate bleiben (unten).

**Positivliste der Felder (`BR_GELTUNG_REGELN`):** Jedes Feld, das der Katalog `BETRIEB` dem Betriebsrat gibt, hat eine ausdrückliche Regel. Ein Feld ohne Regel geht nicht hinaus (leer); ein künftiges Feld mit Personenkennungen geht also nicht von selbst durch. Ein Wachhund-Test vergleicht die Liste mit dem Katalog.

| Regel | Felder |
|---|---|
| Unverändert, ohne Personenkennung | Stammdaten, Regelwerk, Konfiguration (`id`, `name`, `einheiten`, `dienstarten`, `zyklus`, `einstellungen`, `matrix`, `qualifikationen`, `tarifwerk`, `vorgaben` u. a.), `belegung`, `therapie` (je Einheit), `monatsabschluss` (nur Status), `sichtIstDaten` |
| Unverändert, Handeln der Planung als Name (Text, keine Kennung) | `freigaben` (`durch`), `unterschreitungen` (`durch`), `aushang` (`von`, Schwarzes Brett für alle) |
| Unverändert, Aggregat | `bestaetigungen` (Kleingruppenschutz) |
| Schlüssel „Person\|Tag“ tagesgenau | `abweichungen`, `einsatzbereiche`, `planstaende` (je Monat) |
| Einträge mit `personId` im Zeitraum | `abwesenheiten`, `aenderungen`, `kompetenzen` (dazu `personIds` gefiltert), `einarbeitung` |
| Kennung neutralisiert (null) | `einarbeitung[].mentorId` außerhalb; `ausschreibungen[].vergebenAn` und `vergebenZeit` außerhalb (am Tag der Ausschreibung); `bewerbungen` nur im Geltungsbereich (für den Betriebsrat ohnehin leer) |
| Leer (eigene Sammlungen; ein Zugang ohne Person hat keine) | `nachrichten`, `notrufe`, `einstempeln`, `ansichten` |
| Eigene Regel | `personen` (oben) |

Offener Punkt für den Betreiber: Die Namen der handelnden Planung in `freigaben`, `unterschreitungen` und `aushang` bleiben stehen (Organisationshandeln, keine Personenkennung). Soll der Betriebsrat einer Einheit sie nicht sehen, braucht es eine eigene Entscheidung.

**Vom Server gerechneter Dienst (`schichtfolgeServer`):** Bei Planwirkung bekommen Teilrollen den Dienst der Personen ihrer Sicht. Mit Schalter rechnet der Server für den Betriebsrat ohne Person nur Personen und **Tage im Geltungsbereich** (`brGeltungTagFuer` → `schichtfolgeFuerSicht`, Option `tagSichtbar`): Tage außerhalb sind `null`, Personen ohne einen Tag in der Einheit fehlen.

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
- `pruefungen/w186-br-geltung-korrektur.test.js`: Schalter (Werte, Registrierung, Einschaltvoraussetzung), ohne Schalter wie bisher, Positivliste (Wachhund gegen den Katalog, unbekannte Felder, Ausschreibungen, Einarbeitung, Planstände, Änderungen, Kompetenzen, keine Kennung außerhalb in der ganzen Antwort), `brGeltungTagFuer` und `schichtfolgeFuerSicht` tagesgenau.
- `pruefungen/imp6-teilrollen.test.js`, G-W186: `schichtfolgeServer` über HTTP mit und ohne Schalter.
- `pruefungen/w171-br-geltung.test.js`, Test „Sichtregeln unverändert“: Er vergleicht jetzt mit der betriebsweiten Sicht als Obermenge, weil die Antwort mit Einheit nicht mehr gleich der ohne ist (Begründung im Test).
