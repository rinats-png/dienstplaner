# Stempelpfad unter Last – Analyse und Plan (W135)

Stand 05.12.2026. Nur Analyse, kein Produktcode.

**Anlass:** W133 (`wp48-nachweis.md`). Bei 50 parallelen Stempeln bekommen 82 % (150 × 36) bzw. 92 % (400 × 36) die Antwort 503 `SPEICHERN_BELEGT`.

**ALT und NEU:** ALT (`5a1dca7b`) und NEU verhalten sich gleich. Puffer, Senden und Anzeige sind seit ALT unverändert, der Serverweg hat dieselbe Gestalt. NEU kürzt mit den Häppchen (W131) nur die Blockade der Ereignisschleife, nicht die Haltezeit der Sperre. Die Haltezeit von ALT ist nicht gemessen.

## 1. Folgen für Nutzer heute
Gepinnt in `pruefungen/w135-stempel-503-folgen.test.js` (5 Tests, grün). Doppelungen prüfen `wp07b-stempel-500.test.js` und `stempelpuffer.test.js`.

- **Anzeige:**
  - 503 gilt als „vorübergehend“ (`stempelpuffer.js:156`).
  - Die Person liest „Einstempeln vorläufig (offline gespeichert) — wird gesendet, sobald Netz da ist.“ (`app/aktionen/zeiterfassung.js:51`), am Stempel steht „vorläufig (offline gespeichert)“ (`stempelvorgang.js:200`).
  - Das ist irreführend: Das Netz war da, der Server war belegt.
- **Wiederholung:**
  - Automatisch, mit derselben Kennung aus dem Gerätespeicher.
  - Nach `Retry-After` 5 s plus 0–20 % Streuung, ohne wachsenden Abstand (`stempelpuffer.js:208–215`).
  - Nur bei geöffneter Anwendung (`speicher.js:740–744`).
  - Der Client bricht nach 20 s ab (`speicher.js:788`; gemessen wurden bis 21 s). Das Ereignis gilt dann als offline (`stempelpuffer.js:215`).
- **Gespeicherte Uhrzeit** (`zeiterfassung.mjs:458–492`):
  - Bis 60 s nach dem Drücken gilt die Serverzeit des erfolgreichen Versuchs, ohne Markierung.
  - Später oder nach einem Abbruch gilt die ursprüngliche Gerätezeit mit `OFFLINE_ERFASST`.
  - Ab 15 min Verzug wird ein Ende zur Prüfung der Leitung (`offlineVerspaetet`).
  - Bei 400 × 36 dauert ein Schichtwechsel mit 50 Personen rechnerisch 4–5 min. Die meisten Stempel tragen dann die Gerätezeit mit Markierung.
- **Verlust oder Doppelung:**
  - Nicht still verloren: Wartendes bleibt auf dem Gerät, auch beim Abmelden (`stempelpuffer.js:230–238`).
  - Nicht doppelt: `ereignisFinden` prüft die Kennung unter der Sperre (`daten.mjs:2802`).
  - Restrisiko 1: Ist die Anwendung geschlossen, wartet der Stempel bis zum nächsten Öffnen.
  - Restrisiko 2: Ein erneutes Tippen endet mit 409 „schon eingestempelt“ und wird als „abgelehnt“ angezeigt. Das verwirrt, ist aber kein Datenfehler.
- **Nebenwirkung:** Planung und Abschluss desselben Raums warten in derselben Sperre. Bei 400 × 36 bekam auch der Abschluss 503.

## 2. Ursache
Ein Stempel liest und schreibt unter der Raumsperre den **ganzen Bestand**: `bestandLesenStreng` (`daten.mjs:2784`) und `bestandSchreiben` (`:3107`, ebenso `:2859`, `:2932`). Das kostet 2,1 s (150 × 36) bzw. 6,0 s (400 × 36).

Fachlich nötig ist nur:

| Prüfung | braucht |
|---|---|
| Rechte und Person (Sitzung, `personen`) | Kern |
| Idempotenz `ereignisFinden` (14 Tage) | `einstempeln` der Person, ≤ 2 Monatsscherben |
| `stempelZiel` (offener Vorgang, 20-h-Grenze), Doppelstempel, zweites Paar | Person, heute und Vortag |
| `abschlussSperre`, Geo, geplanter Dienst | Kern + Scherbe des Tages |
| ArbZG: Pause, Ruhezeit § 5 (`regelHinweise`, `:3034`), langer Dienst | `erfassung` der Person an Vortag und Folgetag, Kern |
| Schreiben | `einstempeln`/`erfassung` Person und Tag, ggf. Vortag (`KONFLIKT`), Vermerk im Kern |

Kern plus die Scherben des laufenden Monats und des Vormonats genügen. Bei 400 × 36 sind das rund 7 MB statt 107 MB. Andere Personen und ältere Monate liest keine Prüfung.

## 3. Varianten
| | Kern | Aufwand | Fachrisiko | Rückweg zu ALT |
|---|---|---|---|---|
| **a1** Häppchen im bestehenden Pfad | senkt nur die Blockade, die Haltezeit bleibt O(Bestand); löst das 503 **nicht** (schon da, W131) | – | – | – |
| **a2** segmentweiser Stempel | Kern + 2 Monate lesen (`bestandLesenAuswahlStreng`), berührte Teile schreiben (`teileSchreiben`), Muster Abschluss Stufe a (`daten.mjs:3740–3762`); bei `null` (Altbestand, Journal, Korrektur) der volle Weg; Fachlogik unverändert | 2–3 PT + Orakeltests Voll gegen Segment (Monatswechsel, Nachtdienst, zweites Paar) | gering bis mittel: eine Prüfung, die doch weiter zurückblickt | Schalter aus; kein neues Format |
| **b** Stempeljournal je Person/Tag, spätere Einarbeitung | kurze Sperre; alle Leser (GET, Abschluss, Lohnexport, Auskunft, Löschlauf, Sicherung, Prüfsumme WP-06) müssen zusammenführen | 8–15 PT | hoch: doppelte Wahrheit, Rennen mit dem Abschluss | nur nach vollständiger Einarbeitung; ALT sieht das Journal nicht |
| **c** längere Sperrzeitgrenze oder Warteschlange | kein Durchsatzgewinn; aus 503 wird langes Warten, der Client bricht nach 20 s ab, und die Planung wartet mit; 15 s ist Zielwert 4.4 Nr. 4; eine echte Warteschlange ist b | klein | verschiebt das Ziel | trivial |
| **c′** nur Client | ehrliche Meldung bei 503/429 („Server ausgelastet – wird automatisch gesendet“), wachsender Abstand mit Streuung; keine Pins `v4-3b-*` betroffen | 0,5 PT | gering | trivial |

**Was a2 leisten muss:**
- Ziel 4.4 Nr. 4 heißt: 50 × Haltezeit < 15 s, also unter rund 0,3 s je Stempel.
- Geschätzt 0,2–0,5 s, nach dem Vergleich mit Abschluss Stufe b (0,2 s bei 400 × 36).
- Reicht das nicht, kommt der Lesecache je Stand aus WP-48.2 dazu.
- **d (Kombination):** a2 + c′. b nur, wenn a2 trotz Lesecache das Ziel verfehlt.

## 4. Empfehlung
- **Fertigstellung ohne Erweiterung: a2 + c′.**
  - 4.4 Nr. 2 und 4 nennen das Stempeln ausdrücklich. a2 nutzt vorhandene Bausteine, ohne neues Datenformat.
  - In 4.5 fehlt dafür ein Paket. Vorschlag: WP-48.6b, Opus, `daten.mjs` erst nach dem Review W128/W131.
  - Danach misst `--stempel` erneut, auch mit nachgespielten Wiederholungen.
- **Betreiberentscheidung nötig:**
  - ein eigener Schalter für a2 (`RELEASE-SCHALTER.json`) oder Anschluss an `CENTRIC_ABSCHLUSS_SEGMENTWEISE`;
  - Variante b (neues Speicherformat, Rückweg eingeschränkt);
  - jede Änderung an `SPERRE_ZEITGRENZE_MS` oder an den Zielen 4.4;
  - ob Betriebe ab etwa 150 Personen mit 36 Monaten Historie bis dahin in Betrieb gehen. Gemessen ist das bei 150 × 36 und 400 × 36: Dort scheitert heute schon ein Schichtwechsel mit 50 Personen an der Sperrzeitgrenze. Daten gehen nicht verloren, aber Stempel kommen verspätet an oder werden markiert.

## 5. Umsetzung W136 (Stand 05.12.2026)
- **c′:**
  - Bei 429 bzw. 503 `SPEICHERN_BELEGT` steht „vorläufig (Server ausgelastet, wird automatisch erneut gesendet)“.
  - Abstand: max(Retry-After, min(60 s, 2 s · 2^(n−1))) + 0–20 % Streuung (`stempelpuffer.js`, `stempelvorgang.js`).
  - Kennung und Zeitregel bleiben unverändert.
- **a2:**
  - Hinter `CENTRIC_STEMPEL_SEGMENTWEISE` (Vorgabe aus) in `lib/stempel-segmentweise.mjs` und `daten.mjs` (Stempelendpunkt).
  - Fenster: Eingang − 16 Tage bzw. Ereignistag − 3 Tage bis + 1 Tag.
  - Gleichwertigkeit, Zugriff, Rückfall und Rennen in `pruefungen/w136-stempel-segmentweise.test.js`.
  - Messung: `wp48-nachweis.md`, Nachtrag W136.
