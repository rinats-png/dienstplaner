# WP-16c — Monatsabschluss: Korrekturrevisionen nach bestätigtem Lohnexport

Basis 46dd93b, Branch `feature/wp16c-stempelkette`. Ersetzt den Verweis „Korrekturprozess erforderlich“ in
`server/lib/monatsabschluss.mjs` (`wiederoeffnen`) durch einen Revisionsprozess. Offene Fachfragen: `wp16c-fragen.md`.

## Ablauf (Server)

1. **Abschluss** (Revision 1) und **Lohnexport bestätigen** wie bisher (WP-16).
2. **`korrektur-beginnen`** (`POST /api/monatsabschluss`, nur Leitung/Probierraum `org.edit`; `anlass` aus `KORREKTUR_ANLAESSE`, `grund` 10–500 Zeichen).
   Voraussetzung: bestätigter Lohnexport, reproduzierbares Freeze, Abdruck unverändert, bestätigte Lohnzeilen reproduzierbar
   (sonst 409 `KORREKTUR_BASIS_FEHLT` / `ABDRUCK_ABWEICHEND` / `KORREKTUR_BASIS_ABWEICHEND`, Letzteres nur mit `basisAbweichung:true`).
   Wirkung: Die exportierte Revision N wird **unverändert** in `revisionen[]` abgelegt (Kennung, Abdruck, Zeitpunkt, Berechtigte,
   Exportstatus, ausgegebene Lohnzeilen kompakt `[Personalnummer, Lohnart, Stunden]`), der Monat wird für Korrekturen geöffnet (Freeze
   verworfen wie beim Wiederöffnen, `istNeu` im Verlauf), `revision` = N+1, `korrektur = { offen, anlass, wer, am, freigabe:null }`,
   Verlaufsereignis `korrektur-beginn`. Korrekturen laufen danach wie nach dem Wiederöffnen (Ereignisse am Stempel mit `nachWiederoeffnung`).
3. **Änderungen** an Ist/Plan durch Leitung/Planung über die vorhandenen Wege (jetzt nicht gesperrt).
4. **`korrektur-freigeben`** (nur `org.edit`, **zweite Person**): ohne `differenz` 409 `KORREKTUR_DIFFERENZ_FEHLT` mit der Vorschau
   (`differenz: {abdruck, n, summe}`); mit der Prüfsumme der gesehenen Differenz wird die Freigabe gespeichert, gebunden an Differenz **und**
   Ist-Stand (`abdruck`). Jede weitere Änderung macht sie ungültig.
5. **`abschliessen`**: rechnet die Differenz (neue Lohnzeilen − abgelegte Revision je Personalnummer/Lohnart). Nicht leer ⇒ ohne gültige
   Freigabe 409 `KORREKTUR_FREIGABE_ERFORDERLICH` (nichts wird geschlossen). Leer ⇒ keine Freigabe nötig. Ergebnis: Revision N+1,
   `korrektur.offen:false`, `korrektur.differenz`.
6. **Korrekturexport**: `exportZeilenFuer(m, monat)` liefert ab Revision 2 nur die Differenzzeilen („Korrektur R2 zu R1: …“, Dateiname `…_korrektur_r2_…`);
   Oberfläche (`datevSaetze`) und Server (`lohnexportBestaetigen`, `lohnexportVergleich`) rechnen mit dieser einen Funktion. Bestätigung wie beim
   Erstexport (`korrekturZu` im Ereignis); danach wieder gegen einfaches Wiederöffnen gesperrt; weitere Korrektur = Revision 3 gegen die volle Revision 2.
7. **Keine Frist.** Maßgeblich ist der Exportstatus (Test: 500 Tage später).

## Nachtrag Opus-Review (3513451 → Folgecommit)
- **Kritisch behoben:** `vorschau` war aus dem Rumpf setzbar (Umgehung der zweiten Person). Jetzt interner Parameter (`abschliessen(…, opt)`), im Handler Positivliste `MONATSABSCHLUSS_RUMPF`; HTTP-Test mit Planung, Leitung allein, Leitung+`vorschau` (Mutant „Rumpf-Feld wieder gelesen“ ⇒ rot).
- **Beginn ohne Personenkennung** ⇒ 403 `KORREKTUR_PERSON_NOETIG`.
- **Autoren:** Mitwirkende (PUT-Speicherer `korrektur.autoren` via `korrekturAutorVermerken` in `rechte.mjs`, Stempelkorrekturen, Antragsentscheidungen) geben nicht frei.
- **Zeitumstellung:** Ausnahme durch die Leitung mit Pflichtgrund statt harter Sperre (Herbst- und Frühjahrsnacht getestet), Spur-/Ereignisvermerk.
- **Freigabe sieht die Differenzzeilen** (nur `org.edit`); `monatskorrektur.jsx` zeigt sie.
- **Basisabweichung:** immer abgewiesen (`basisAbweichung` entfernt).
- Offen dokumentiert: Folgemonate, Zugänge ohne Person (`wp16c-fragen.md`).

## Dateien
`server/lib/monatsabschluss.mjs` (Kern), `server/lib/rechte.mjs` (`abschlussRecht`), `server/funktionen/daten.mjs` (Handler, Spur ohne Freitext/Tag),
`server/lib/aufbewahrung.mjs` (abgelegte Lohnzeilen nach Plandatenfrist gelöscht), `src/lib/fachlogik.js` (`datevSaetze`, Dateiname), `src/speicher.js`
(Client-Parameter), `src/ansichten/monatskorrektur.jsx` (neu), `RECHTEMATRIX.md`.

## Mount-Snippet (nicht eingehängt, bewusst)
In `src/ansichten/korrekturen.jsx` hinter `<Monatsabschluss sitz={sitz} ym={ym} akt={akt} />`:
```jsx
import { MonatsKorrektur } from "./monatskorrektur.jsx";
...
<MonatsKorrektur sitz={sitz} ym={ym} akt={akt} />
```
und in `src/App.jsx` neben `lohnexportBestaetigen` in `akt`:
```js
monatKorrektur: async (aktion, monat, extra = {}) => {
  try {
    const erg = await SP.monatsabschluss(aktion, monat, extra);
    upd((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
      : { ...m, monatsabschluss: { ...(m.monatsabschluss || {}), [monat]: erg.eintrag } }) }));
    melde(aktion === "korrektur-beginnen" ? "Korrektur begonnen — der exportierte Stand ist als Revision abgelegt." : "Freigabe gespeichert.");
    return { ok: true, ...erg };
  } catch (e) {
    if (e && e.code === "KORREKTUR_DIFFERENZ_FEHLT" && e.differenz) return { ok: false, differenz: e.differenz };
    melde((e && e.message) || "Der Schritt ließ sich nicht ausführen.");
    return { ok: false };
  }
},
```
Die Datei ist per eslint geprüft, aber nicht im Browser ausprobiert.

## Nachweis
`pruefungen/wp16c-korrekturrevision.test.js` (16 Tests: Bibliothek 14, HTTP-Weg 1 + Rechte). Mutanten gegen `monatsabschluss.mjs`: Freigabepflicht entfernt (5 rot), Beginner darf selbst freigeben (2 rot),
Freigabe nicht an Ist-Stand gebunden (1 rot), Export immer volle Zeilen (6 rot), Beginnen ohne Export (2 rot). „Freigabe nicht an Differenz gebunden“ bleibt grün: äquivalent, weil
der Ist-Stand-Abdruck das Freeze (einschließlich Lohnarten) deckt — Verteidigung in der Tiefe.
Abdeckung der Akzeptanz/Prüfpunkte: Revision 1 historisch (abgelegt, unverändert), neue Revision mit Zeitpunkt/Berechtigten/Anlass/Grund, Differenz, gekennzeichneter Korrekturexport,
Rechte (Planung/Mitarbeiter/Betriebsrat 403), Auditierung (Verlauf, Spur ohne Grund/Tag), zweite Freigabe, keine Frist, gesetzliche Berichtigung als Anlass, nachträgliche Offline-Stempel
(angenommen bei offener Korrektur, 409 `lohnexportiert` bei gesperrter Revision mit Vermerk am Abschluss), parallele Beginne (genau einer), Migration (Abschluss ohne `revision`, Freeze fehlt ⇒ fail-closed),
Vertrags-/Tarifparameter (Lohnart geändert ⇒ Differenz ⇒ Freigabe), PUT kann Revisionen nicht verändern, Sicht (Beschäftigte sehen nichts von Revisionen; Monat in Korrektur erscheint offen).

## Invarianten
Stempel unveränderlich (der normale Speicherpfad bleibt gesperrt solange der Monat zu ist; während der Korrektur gilt die Korrekturereignis-Regel), Betriebsrat/Mitarbeiter sehen keine fremden Ist-Zeiten
und keine Revisionen (`abschlussStatus` unverändert), Spur append-only und ohne Personenbezug/Freitext, Drei-Wege-Merge und ETag-Pflicht unberührt (PUT mit ETag), alle Schritte unter der Raumsperre am
frischen Stand.

## Nachtrag Re-Review (Folgecommit)
Zentral statt je Endpunkt: `schreibkontext.mjs` (AsyncLocalStorage, im Handler einmal gesetzt) + Vorher/Nachher-Vergleich in `bestandSchreiben` (`korrekturAutorVermerken(altM, neuM, person)`): jeder Schreibweg (PUT, Stempeln, Korrektur, Antragsentscheidung …) vermerkt Mitwirkende — nur bei echter Änderung; ein PUT ohne Änderung blockiert nichts.
`zeit-bestaetigen` und `wiederherstellen` im Monat mit offener Korrektur: 409 `KORREKTUR_OFFEN`. Freigabe: nie bei eigener Personalnummer in der Differenz, nie bei `autorenVoll`, ohne Namen in der Antwort. Zeitumstellungs-Ausnahme: eigener Pflichtgrund, nie für die eigene Zeit.
Tests: `wp16c` 26 (HTTP: PUT ohne Änderung, Selbstauskunft, Wiederherstellen, Stempelkorrektur, Personalnummer; Bibliothek: Grenze, kein Vermerk ohne Änderung), `wp14c` 18. Mutanten (zentraler Vermerk entfernt 3 rot, Vermerk ohne Änderung 5 rot, Personalnummer-Sperre 1, Wiederherstellen-Sperre 1, Selbstauskunft-Sperre 1, autorenVoll 1).

## Nachtrag letzte Review-Runde
Mitwirkung nach Eingabe-Fingerabdruck (`korrekturFingerabdruck`), Vorfilter über Kern/Scherben-Hashes, Basis des Schreibers bei veraltetem Stand, Schnellpfad ohne laufende Korrektur; `"?"` sperrt die Freigabe; `korrektur-verwerfen` als Ausweg (Spur ohne Grund); Grenze 200. `wp16c`: 33 Tests, Mutanten (Fingerabdruck ignoriert 1 rot, `"?"` ohne Wirkung 2, Basis statt aktuellem Stand 1, Wiederherstellen-Sperre 1). Restrisiken: `wp16c-fragen.md` L1–L7.

## Nachtrag 2026-11-26: Nachweis Abschlusspfad (HTTP)
`pruefungen/wp16c-abschlusspfad.test.js` (2 Tests, in `pruefung:wp-nachtraege`): nach Abschluss und bestätigtem Lohnexport wird eine Ist-Änderung per PUT abgewiesen und der Bestand bleibt
byte-identisch; der Export (`exportZeilenFuer`) kommt aus dem Freeze, auch ein verändertes Ist ändert die Zeilen nicht; unberechtigte, unvollständige und anmeldelose Anfragen sowie Wiederöffnen nach Export
(Absagen) lassen den Bestand unverändert; Mandantentrennung: Abschluss/Wiederöffnen eines zweiten Betriebs derselben Ablage lässt Abschluss und Export des ersten unverändert (HTTP, zwei Mandanten).
Klasse C/D unverändert offen: E-29 (Kanzlei/Lohnbüro), Messung Offline/Migration/VPS.

## Nachtrag 2026-11-29: technische Abnahme (unabhängig von A-6, E-29, Fragen 1/3/5/6/7, R2, R7, L5)
Zahlen und Messumgebung (Celeron N4120, Windows, keine VPS-Werte): `WP-16c-MESSUNG.md`, Abschnitt „Nachtrag 2026-11-29“.
1. **HTTP-Pfad** (`werkzeug/wp16c-messung.mjs --http`, `zelleKorrekturServer`): 60 × 12, 150 × 24, 400 × 12 ohne Befund; alle
   Absagen (403 Beschäftigte/Beginner, 409 Wiederöffnen nach Export, zweiter Beginn, ohne Freigabe, Vorschau, falsche Prüfsumme,
   später Stempel `lohnexportiert`) und Erfolge wie erwartet. 400 × 36 nicht ausführbar (Speicher des Laptops). Voll-PUT über
   `RUMPF_MAX` (400 × 12: 7,51 MB ⇒ 413): Änderung nur über Teilweg (Schalter aus) oder Einzelwege — bekannter WP-48-Blocker,
   releaseblockierend für große Betriebe, kein neuer WP-16c-Befund. CI-Stichprobe 12 × 2: `pruefungen/wp16c-messung.test.js`.
2. **Offline-Stempel bei offener Revision**: HTTP-Test (offline vor Beginn erfasst → Revision offen → Synchronisierung → kein
   Verlust, nie still bestätigt, Wiederholung ohne Doppel, Spur, über Freigabe in R2 und Korrekturexport; danach 409 mit Vermerk).
3. **Altbestand Schema 1/2** ohne Revisionsschema mit bestätigtem Export: 409 `KORREKTUR_BASIS_FEHLT` (Bibliothek und HTTP),
   Wiederöffnen/Freigabe/Stempel 409, Bestand byte-gleich. Echte Prod-Migration: Betreiber/G5.
4. **L6**: Fingerabdruck bei ~12 MB (400 × 12) ~4 s je Aufruf, ~8 s je Schreibvorgang während offener Korrektur; Grenze benannt,
   optionale Verkürzung, kein Defekt.
Tests: `wp16c-korrekturrevision` 35/35 (+2), `wp16c-messung` 5/5 (+1); drei Mutationen rot (siehe Messdokument).
Weiterhin offen (Betreiber/extern): E-29, A-6, Fachfragen, VPS-Messung (auch 400 × 36), Prod-Altbestand, Aktivierung WP-48-Teilweg.

**Offen, nicht entschieden (E-29, Frage 10 in `wp16c-fragen.md`):** Der Samstagszuschlag wird auf die Anwesenheit von 8 h gerechnet, nicht auf die Arbeitszeit von 7,5 h nach Pause; geplanter und gestempelter Dienst rechnen gleich. Der Test hält den IST-STAND fest, KEINE Entscheidung.

## V4.0-Schnitt: Lohnexport/Korrektur aus (Betreiberentscheidung 2026-11-29) — aufgehoben am 2026-11-29: Lohnexport aktiviert; Zuschlagsbasis vorläufig

**Aufhebung (Betreiberanweisung 2026-11-29 abends: Vollaktivierung aller Funktionen für berechtigte Rollen, auch Lohnexport und
Korrekturrevisionen).** `LOHNEXPORT_AN = true` (`server/lib/monatsabschluss.mjs`); `POST /api/monatsabschluss` nimmt `lohnexport` und
`korrektur-beginnen/-freigeben/-verwerfen` für die Leitung (`org.edit`) wieder an — Rolle (403), Bremse, Fachprüfung (Abschluss,
Exportstand, zweite Person bei der Freigabe), Mandantentrennung und Datenverlustschutz unverändert. Die Bremse bleibt als Notschalter im
Server (bei `false` 409 `LOHNEXPORT_NICHT_FREIGEGEBEN`). Die Bedienelemente („Lohnexport bestätigen“, „Korrektur nach Lohnexport“,
„Als CSV ausgeben“) sind wieder da und hängen nicht mehr an der Konstante; Handbuch, Hilfekorpus und der Korrekturtext (Verweis auf
`korrektur-beginnen`) sagen wieder den echten Zustand. G3: `RELEASE-UNFERTIG.json`, Eintrag `lohnexport`, Sollwert jetzt `true`
(Schutz gegen versehentliches Zurückschalten); `PLANER_AN` und `PLANER_AGGREGATE_AN` bleiben `false`. Prüfung: `pruefungen/v40-lohnexport-verfuegbar.test.js`
(früher `v40-schnitt-lohnexport-aus.test.js`; Mutationen „Rollenprüfung entfernt“ und Notschalter); die Bestandsprüfungen brauchen kein `vi.mock` mehr.

**Zuschlagsbasis vorläufig (extern offen, Frage WP16C-Q10/E-29):** Der Ist-Stand rechnet Zuschläge auf die Anwesenheit, nicht auf die
Arbeitszeit nach Pause; die Prüfung durch das Lohnbüro steht aus. Sichtbar gekennzeichnet („Zuschlagsbasis vorläufig: Prüfung durch das
Lohnbüro steht aus.“, `ZUSCHLAGSBASIS_HINWEIS`) in der Lohnausgabe, im Blatt zum Gegenlesen, in der Rückmeldung nach „Als CSV ausgeben“
und in der Zuschlags-CSV-Rückmeldung; Spaltenstruktur, Dateiname und Dateiinhalt der CSV bleiben unverändert (Importe lesen das Format).

**C1-Erkennungslauf:** Die Festfahr-Sorge entfällt (mit aktivem Korrekturweg lässt sich ein Altbestand mit Exportmarke oder laufender
Korrektur regulär weiterführen). `werkzeug/erkennung-lohnexport.mjs` bleibt als Altbestand-Prüfung auf einer Sicherungskopie: sie zählt
Monate mit Exportmarke, laufender Korrektur und Revisionen, damit die Leitung weiß, welche Monate nur noch über den Korrekturweg zu ändern sind.

*Der folgende Abschnitt beschreibt den aufgehobenen Schnitt (historisch; Konstante, 409-Sperre, ausgeblendete Oberfläche und der Zuschlags-CSV-Hinweis
„nicht zur Lohnabrechnung freigegeben“ gelten nicht mehr).*

V4.0 wird ohne aktivierten Lohnexport und ohne Korrekturrevision nach dem Lohnexport ausgeliefert (beide mit V4.1 nach externer
fachlicher Prüfung). Dienstplanung, Personal, Zeiterfassung, Arbeitszeitkonten und Monatsabschluss bleiben.

- **Schalter:** `LOHNEXPORT_AN = false` in `server/lib/monatsabschluss.mjs`, harte Konstante nach dem Muster `PLANER_AN`, nicht über
  die Umgebung schaltbar; G3 prüft den Sollwert (`docs/acc45/RELEASE-UNFERTIG.json`, Eintrag `lohnexport`; dort jetzt auch `planer`
  mit `PLANER_AN` und `PLANER_AGGREGATE_AN`). `RELEASE-SCHALTER.json` klassifiziert nur `CENTRIC_*`-Umgebungsnamen — kein Eintrag nötig.
- **Server:** `POST /api/monatsabschluss` mit `lohnexport`, `korrektur-beginnen`, `korrektur-freigeben`, `korrektur-verwerfen`: erst
  Rolle (403 unverändert), dann Bremse, dann 409 `LOHNEXPORT_NICHT_FREIGEGEBEN` mit Spur „nicht freigegeben“ — vor jedem Lesen oder
  Schreiben des Bestands, auch im segmentweisen Weg (WP-48.7). Gilt für alte Oberflächen und direkte Aufrufe. Andere Wege zum Export
  gibt es nach dem Stand der Prüfung nicht: `PUT /api/bestand` übernimmt `monatsabschluss` aus dem gespeicherten Stand. Einschränkung: beim
  Betreiber-PUT mit einem neuen Betrieb (`server/lib/rechte.mjs` ~1880–1895) wird `monatsabschluss`/`istEingefroren` nicht entfernt
  (Mangel bestand vorher; Wirkung fail-closed, nur Betreiber).
- **Vor dem Produktions-Release (C1):** Erkennungslauf auf einer Sicherungskopie: hat ein Betrieb `lohnexport` oder eine laufende
  `korrektur`? Wenn ja, Entscheidung des Betreibers; `korrektur-verwerfen` ist KEIN Ausweg (der Monat bliebe laufend).
  Werkzeug: `node werkzeug/erkennung-lohnexport.mjs <Pfad zur Sicherungskopie>` (nur lesend; Ausgang 0 = nichts, 2 = Fund mit Zählung und Monaten JJJJ-MM,
  1 = Fehler; gilt nur für Kopien, nie für Livedaten; Ergebnis dem Betreiber melden). Test: `pruefungen/erkennungslauf-lohnexport.test.js`.
- **Zuschlags-CSV in V4.0:** bleibt als Auswertung erreichbar (`exportZuschlaege`, Spalten und Dateiname unverändert); Rückmeldung und Titel der Ausgabe
  tragen „Auswertung der Zuschläge – nicht zur Lohnabrechnung freigegeben (V4.0 ohne Lohnexport)“ (`ZUSCHLAG_HINWEIS` in `src/app/aktionen/ausgaben.js`).
  Der alte Untertitel in `abrechnungsdaten.jsx` („Was die Lohnstelle braucht …“) bleibt wegen des Prüfsummen-Pins (`v4-3b-zeit`, Radiusstufen-Basis) unverändert — Entscheidung beim Betreiber.
- **Bestand mit Exportmarke** (Altbestand, Wiederherstellung, Import): unverändert fail-closed — Wiederöffnen 409
  `KORREKTUR_ERFORDERLICH`; `korrektur-*` trotz Exportmarke 409 `LOHNEXPORT_NICHT_FREIGEGEBEN`. Eine im Altbestand laufende Korrektur
  lässt sich weder freigeben noch verwerfen (Entscheidungsfrage an den Betreiber, unten).
- **Oberfläche:** „Lohnexport bestätigen“ (monatsabschluss.jsx), die Fläche „Korrektur nach Lohnexport“ (monatskorrektur.jsx) und
  „Als CSV ausgeben“ (lohnausgabe.jsx, mit Hinweis) fehlen; die Aktionen `lohnexportBestaetigen`, `monatKorrektur`, `exportDATEV` senden
  nichts. Summen je Lohnart, „Blatt zum Gegenlesen“, Zuschlags-Export, Vollexport, Auskunft, Sicherung und Aufbewahrung bleiben.
- **Lohnart 1200 (A-6):** Konto (`stundenkonto`, engine/plan.mjs) und Freeze-Salden rechnen ohne Lohnarten; aus `lohnrechnung.mjs`
  nutzt das Konto nur `gewertet` (Anrechnung der Dienstform), keine Lohnartennummer. Die Lohnzeile 1200 folgt dem Konto, nie umgekehrt
  — keine Entkopplung nötig (Test 7).
- **Prüfung:** `pruefungen/v40-lohnexport-verfuegbar.test.js` (in `pruefung:wp-nachtraege`); Mutation über einen Prüf-Getter
  (Konstante frei ⇒ dieselben Aufrufe 200). Die bestehenden Prüfungen des Lohnexport- und Korrekturwegs (nachtrag, nachtrag3/4,
  wp16c-*, wp48-7-*) geben `LOHNEXPORT_AN` nur in ihrer Datei frei (`vi.mock`), wie die Planer-Prüfungen `PLANER_AN`.

| Pfad | vorher | nachher | Test |
|---|---|---|---|
| `POST /api/monatsabschluss` `lohnexport`, `korrektur-*` | erreichbar (Leitung) | (Schnitt) 409 `LOHNEXPORT_NICHT_FREIGEGEBEN` nach Rolle/Bremse; seit 2026-11-29 wieder erreichbar (Leitung), 409 nur als Notschalter | v40 §2–5 |
| Wiederöffnen mit Exportmarke im Bestand | 409 `KORREKTUR_ERFORDERLICH` | unverändert | v40 §3 |
| Oberfläche Lohnexport/Korrektur/CSV | sichtbar | (Schnitt) ausgeblendet; seit 2026-11-29 wieder sichtbar | v40 §6, einbindung-korrektur-selbstauskunft |
| (a) `planer-vorschlag/-uebernahme/-verbessern*` | Rolle → Bremse → 409 `planer-nicht-freigegeben` → Spur | unverändert (dokumentierte Reihenfolge, Bremse und Spur gewollt) | intelligence-planer-*-aktion |
| (a) `planer-rueckgaengig`, `-liste` | unabhängig von `PLANER_AN` (C-4) | unverändert; ohne Übernahme keine Datensätze | intelligence-planer-rueckgaengig-liste |
| (b) Planvorschlag-Fläche `monatsplan.jsx` | sichtbar, Knopf aus („nicht freigegeben“) | nur mit `PLANER_AN` (Testbau der E2E-Umgebung: sichtbar) | v40 §6 |
| (b) `Anheftungen`, `PlanerVerteilung` | sichtbar | unverändert: Anheftungen wirken auf die Ersatzsuche (`engine/einsatz.mjs`), Verteilung zeigt eine aktive Vorgabe (WP-I5) | v40 §6 |
| (c) `kiSteuerungZusammen`, `vorgabenZusammen`, `anheftenZusammen` | ohne Schalter | unverändert: Vorgaben/Anheftungen wirken im Kern (vorgabenwirkung, einsatz), KI-Steuerung trägt die Betriebsrat-Pause | — |
| (d) `schichtzuordnungZusammen` | ohne Schalter | unverändert (P2-24 B: Schalter nur Anzeige; ohne `CENTRIC_SCHICHTMODELL_WIRKUNG` keine Planwirkung) | imp6-* |
| (e) `leerbetrieb.mjs` `planFreigabePflicht: true` | neue Betriebe mit Planfreigabe-Pflicht | unverändert, nur dokumentiert | — |

Bekannter Rest (V4.0-Schnitt): die Selbsttest-Kopie `src/pruefung.jsx` (Z. ~3601) trägt noch den alten Text „Lohnausgabe erzeugt eine CSV-Datei …“; wegen des Prüfsummen-Pins (`v4-3b-selbsttest`) nicht geändert. Der Text ist intern (Selbsttest), nicht Teil der Oberfläche.

## Delta-Review 2026-12 (Urteil: ja mit Auflagen) und Nachpflege
Stand der Auflagen (Zweig `nachpflege/wp16c-delta`; nichts davon schaltet etwas ein, kein Produktivbezug):
- **Konsistenz Vorjahresscherben behoben:** Die Mitwirkenden einer Korrekturrevision (Vorfilter in `server/lib/bestand.mjs`, Stempelkorrekturen
  in `server/lib/monatsabschluss.mjs`) berücksichtigen alle Monate bis einschließlich des Korrekturmonats, ohne Jahresgrenze; den Rest entscheidet
  der Fingerabdruck (`korrekturFingerabdruck`). Änderung `023de49b` (Merge `fix/jahresgrenze-mitwirkende`). Test:
  `pruefungen/mitwirkende-vorjahresscherben.test.js` (verdrahtet in `pruefung:zeiterfassung`; zugleich Endsaldo des Vorjahres aus dem eingefrorenen Dezember).
- **Auflage 3, segmentweiser Abschluss und Vorjahresdaten:** Der Segmentweg (`CENTRIC_ABSCHLUSS_SEGMENTWEISE`/`_OHNE_SPERRE`, beide aus) las nur Januar bis zum Monat
  desselben Jahres. Ab 2027 beginnt das Konto mit dem Endsaldo des Vorjahres (`endsaldoSchritte`), der den Vorjahresdezember braucht; der Test
  `pruefungen/wp48-7-abschluss-vorjahr.test.js` (beide Wege nebeneinander, Dezember abgeschlossen bzw. offen) zeigte dort abweichende Salden und Prüfsummen.
  Behoben (klein, fail-closed): `abschlussAuswahl` liefert für Monate ab `ERSTES_UEBERTRAG_JAHR` keine Auswahl, der Abschluss nimmt den vollen Weg.
  Mutationsprobe: ohne die Zeile sind alle drei Fälle des Tests rot. Offen für eine spätere Aktivierung im Betrieb ab 2027: eine Auswahl, die die benötigten
  Vorjahresscherben liest (Vorjahresdezember, bei offenem Dezember das ganze Vorjahr und dessen Vorjahre); bis dahin bringt der Segmentweg ab 2027 keinen
  Leistungsgewinn. Der Vorfall ruht (Schalter aus), Sicherheitsrelevanz: nur Korrektheit der Salden, keine Rechte- oder Mandantengrenze.
- **Auflage 4, `exportZeilenFuer` nach Ablauf der Aufbewahrungsfrist:** Alle Aufrufer im Produktivpfad prüfen den Freeze vorher und geben nichts aus bzw. sagen ab
  (Oberfläche `datevSaetze`, `lohnexportVergleich` = „geloescht“, `lohnexportBestaetigen` 409, `korrekturBeginnen` 409 `KORREKTUR_BASIS_FEHLT`).
  Der unbewachte Aufruf ab Revision 2 rechnet gegen eine leere neue Fassung; das ist für den Abschluss einer laufenden Korrektur gewollt fail-closed
  (große Differenz, in der Regel zweite Person nötig; Ausnahmeweg: Anlass „gesetzlich“ mit Schalter an und genau einer freigabeberechtigten Person) und als erwartete Grenze mit Kommentar festgehalten. Test: `pruefungen/wp16c-exportzeilen-aufbewahrung.test.js`
  (verdrahtet in `pruefung:wp-nachtraege`; eine Mutation des Wächters „geloescht“ ist rot). Kein Codeeingriff nötig.
- **Auflage 5:** dieser Abschnitt.
