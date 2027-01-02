# WP-ZEIT — Betriebstag und Zeitzone: Analyse und Umsetzungsvertrag

**Status:** Phase 1 (Analyse + verbindlicher Umsetzungsvertrag). Nur Dokumentation, kein Produktionscode.
**Stand des Codes:** `origin/integration/release-v4` @ `c8be9e25` (Merge PR #294). Alle Fundstellen `Datei:Zeile` beziehen sich auf diesen Stand.
**Auslöser:** Betreiberentscheidung 2026-11-14 (verbindlich) und Befund P2: `src/stempelvorgang.js:120-137` wählt den Stempeltag nach dem Gerätedatum, der Server stempelt auf den Berliner Tag. E2E B7 schlug auf CI (UTC, 00:02 Berlin) fehl; PR #294 hat das nur testseitig behoben (`e2e/abnahme-b-ablaeufe.spec.mjs:118-123`, `:335-340`: `timezoneId: "Europe/Berlin"`).
**Ergänzung 2026-11-14 (Betreiber, verbindlich):** drei Zeitbegriffe streng getrennt (§ 1), Entscheidung Datensatz-Schnappschuss vs. versionierter Verlauf (§ 5), Regel gegen rückwirkende Zonenwechsel (§ 5.4), zusätzliche Regressionstests (§ 9).
**Umsetzungsstand:** ZEIT-E Teil **E6/Z47 umgesetzt** (Branch `feature/wp-zeit-e`, § 10.1) — Zuschläge in den Umstellungsnächten, `RECHEN_STAND` 3, nur offene Monate. Übrige ZEIT-E-Punkte: ICS-Zone und Auskunftserläuterung offen; Z56 und Z57 mit WP-ZEIT C/E-Rest umgesetzt (2026-11-22, § 13.2).

Kennzeichnung: **[V]** im Code verifiziert, **[A]** Annahme / nicht im Code verifizierbar (z. B. Laufzeitumgebung), **[E]** Entscheidung des Betreibers nötig (§ 11).

---

## 0. Kurzfassung

1. **Der Server ist schon weitgehend richtig.** `/api/stempeln` bestimmt den Tag seit WP-17 aus der eigenen Uhr in Europe/Berlin, ignoriert das Gerätedatum (nur Plausibilität, Markierung `GERAETEDATUM_ABWEICHEND`), speichert eindeutige UTC-Zeitpunkte (`startAm`/`endeAm`) und prüft Offline-Ereignisse gegen den Eingang (`server/lib/zeiterfassung.mjs:220-316`, `:367-486`; `server/funktionen/daten.mjs:1796-2105`) **[V]**.
2. **Die Oberfläche ist es nicht.** Ihr „heute" ist der Rechnertag des Geräts (`server/lib/engine/zeit.mjs:17` → `src/lib/datum.js:10`), und `stempelVorgang` rechnet damit „gestern/heute" (`src/stempelvorgang.js:120-136`), mischt das aber mit Berliner Zeitpunkten (`startZuordenbar`, `nachtdienstOffen`, `mitVorlaeufigen`). Folge: Ein Gerät außerhalb von Europe/Berlin sieht um Mitternacht den falschen Vorgang („Einstempeln" statt „Ausstempeln") **[V]**. Dazu ein Dutzend weiterer Stellen, die den Gerätetag für Anzeige und Angebote nutzen (§ 3).
3. **Die Zeitzone ist nirgends Einstellung, sondern an drei Stellen fest verdrahtet** (`zeiterfassung.mjs:62-64`, `planfreigabe.mjs:31-33`, `paketstand.mjs:126-127`) plus Anzeige- und Exportstellen. Die Sommerzeitrechnung (`server/lib/regelwerk.mjs:126-190`) kennt nur die EU-Regel auf der MEZ-Wanduhrachse — eine Zeitzone außerhalb der MEZ-Gruppe wäre heute fachlich falsch gerechnet **[V]**.
4. **Was fehlt:** ein explizites Zeitmodell am Datensatz (Version, Zone, Kalendertage, Eingang auch bei Online-Stempeln), eine geräteunabhängige Oberfläche, eine nachvollziehbare Plausibilitätsregel mit Begründungscodes und gemessener Abweichung, Tests in fremden Gerätezeitzonen, und ein Vertrag, der Altdaten nie neu deutet.
5. **Nebenbefunde:** (a) Sonn-/Feiertagszuschläge ignorieren die Zeitumstellung (`server/lib/isteinfrieren.mjs:209-230`, `tagesanteile`) — in der Herbstnacht Sa→So eine Stunde Sonntagszuschlag zu wenig, im Frühjahr eine zu viel **[V]**. (b) Server-seitige Aufrufe von `heute()` ohne `mitTagesdatum` nutzen die Prozesszeitzone (Container ohne `TZ` → vermutlich UTC) **[V/A]**. (c) Protokoll-Zeitstempel werden als lokale Anzeige-Texte ohne Zone gespeichert (`toLocaleString("de-DE")` in Server- und Client-Code) **[V]**.

**Umfang:** 62 Fundstellen in 41 Dateien (Tabelle § 3). **Aufwand gesamt:** 9–15 Personentage (§ 10).

---

## 1. Begriffe — drei Zeitbegriffe, streng getrennt (verbindlich)

| Begriff | Bedeutung | Feld(er) heute | Feld(er) Zeitmodell 2 | Quelle |
|---|---|---|---|---|
| **EREIGNISZEITPUNKT** | Eindeutiger UTC-Zeitpunkt, zu dem die Person gestempelt hat. Offline: der (berichtigte) Zeitpunkt des Geräts beim Drücken, nie der Eingang. | `startAm`, `endeAm` (ISO, UTC, `daten.mjs:1983-1985`); Rohwert Gerät nur offline in `offlineStart.geraetAm` / `offlineEnde.geraetAm` (`zeiterfassung.mjs:480-484`) | `startAm`/`endeAm` (unverändert, maßgeblich) + `zeitStart`/`zeitEnde` = `{ geraetAm, gesendetAm, eingegangenAm, quelle, versatzMs, plaus }` | Online: Server-Eingang (≤ 60 s nach Drücken, `ONLINE_FENSTER_MS`, `zeiterfassung.mjs:409`); offline: `erfasstAm` des Geräts, um den gemessenen Uhrversatz berichtigt, nie in der Zukunft (`:451-486`) |
| **EINGANGSZEITPUNKT** (`eingegangenAm`) | Serveruhr beim Eintreffen der Anfrage. **Nie** gleichgesetzt mit dem Ereigniszeitpunkt; getrennt gespeichert. | Nur offline: `offlineX.eingangAm`; online nicht gespeichert (`daten.mjs:1809`, `eingang` wird verworfen) | `zeitStart.eingegangenAm` / `zeitEnde.eingegangenAm` — immer | `new Date()` beim Eintreffen, vor der Raumsperre (`daten.mjs:1809`) |
| **BETRIEBLICHER KALENDERTAG** | Kalenderdatum des Ereigniszeitpunkts in der Betriebszeitzone, **die zum Ereigniszeitpunkt galt**. | implizit: Beginn = Schlüsseltag; Ende = `endeDatum`, falls ≠ Schlüsseltag (`daten.mjs:1989`), sonst Schlüsseltag | `startKalendertag`, `endeKalendertag` (immer gesetzt, `JJJJ-MM-TT`) | `betriebstag(ereigniszeitpunkt, zone)` |
| **ZUGEORDNETER SCHICHTTAG** | Der Diensttag, zu dem der Stempel gehört. Nachtdienst 22:00 an D bis 06:00 an D+1 → Schichttag D. | Schlüsselteil `personId|JJJJ-MM-TT` in `einstempeln`, `erfassung`, `istEingefroren` | unverändert der Schlüsselteil — **kein** redundantes Feld (eine Wahrheit) | `stempelZiel` (`zeiterfassung.mjs:278-316`) |

Dazu die **Wanduhrzeit** `start`/`ende` (`HH:MM` in der Betriebszeitzone, auf die Minute abgeschnitten, `uhrzeitBerlin`, `zeiterfassung.mjs:110-112`): abgeleitete Anzeige- und Rechengröße für Konto, Pausen, Zuschläge. Sie ist in der Herbstnacht mehrdeutig; eindeutig ist nur der Ereigniszeitpunkt.

**Invarianten (verbindlich, je als Test, § 9 T-INV):**
- I1 `startKalendertag === betriebstag(startAm, zeitzone)` und `endeKalendertag === betriebstag(endeAm, zeitzone)` zum Schreibzeitpunkt.
- I2 `start === wanduhr(startAm, zeitzone)` (Minute abgeschnitten), ebenso Ende.
- I3 `startKalendertag === Schichttag` (ein Beginn gehört immer zum Tag, an dem er liegt — `stempelZiel` Zweig `art === "start"`, `zeiterfassung.mjs:290-295`).
- I4 `endeKalendertag ∈ {Schichttag, Schichttag + 1}`; sonst ist der Stempel nicht zugeordnet worden (Fall B6.3: eigenes `START_FEHLT`).
- I5 `eingegangenAm ≥ startAm` bzw. `≥ endeAm` (nie in der Zukunft; `zeiterfassung.mjs:477`).
- I6 Abgeleitete Felder (Kalendertage, Wanduhrzeiten, Schichttag) werden **beim Schreiben** festgelegt und danach **nie** aus dem Zeitpunkt neu berechnet — auch nicht nach einer tzdata-Aktualisierung oder einem Zonenwechsel.

### 1.1 Welcher Datenweg nutzt welchen Begriff (Ist und Soll)

| Datenweg | Ereigniszeitpunkt | Kalendertag | Schichttag | Fundstelle |
|---|---|---|---|---|
| Zuordnung beim Stempeln (Beginn/Ende, Nachtdienst, 20-h-Grenze) | ja (Abstand, „jetzt") | ja (heute/gestern) | Ergebnis | `zeiterfassung.mjs:278-316`, `:125-136` |
| Idempotenz Offline-Ereignis | — | ja (Suchfenster) | ja (Schlüssel) | `zeiterfassung.mjs:492-504` |
| Monatsabschluss (Monatszugehörigkeit, Sperre, Prüfsumme) | — | — | **ja** (Monat des Schichttags) | `monatsabschluss.mjs:212-229`, `:257-275`; `daten.mjs:1917` |
| Pausen (Pflicht, zu lang) | gemessene Dauer (`dauerMin`) | — | ja (Tag für `bruttoAm`) | `daten.mjs:2024-2043`; `zeitregeln.mjs:44-47` |
| Dauer / Konto / Lohn | nur Prüfung (`gemesseneDauerMin`, `ZEITUMSTELLUNG`) | — | ja + Wanduhr `HH:MM` mit `dauerAm` | `istdaten.mjs:239-262`, `:299-304`; `regelwerk.mjs:179-190` |
| Zuschläge Nacht | — | — | ja + Wanduhr, Sommerzeit über `uhrversatz` | `isteinfrieren.mjs:202-207` |
| Zuschläge Sonntag/Feiertag/Samstag | — | **ja** (Teilung an Mitternacht der Wanduhr) | ja (Monat) | `isteinfrieren.mjs:209-230` |
| Korrekturen / Anträge | Prüfung „Ende nicht in der Zukunft" | — | ja (Schlüssel) | `korrekturworkflow.mjs:69-70`; `stempelintegritaet.mjs` |
| Selbstauskunft | — | ja (heute, 14 Tage zurück) | ja | `zeiterfassung.mjs:160-201`; `selbstauskunft.mjs:60-78` |
| Exporte (Lohnausgabe/DATEV, Zuschläge-CSV) | — | — | ja (Monat, eingefroren) | `monatsabschluss.mjs:643`; `src/app/aktionen/ausgaben.js:60-67` |
| Auskunft Art. 15 | alle Felder roh | alle | alle | `auskunft.mjs:238-239` |
| Planung / Plan-Ist-Abgleich | — | — | ja (Plantag = Schichttag) | `fachpruefung.mjs` `dienstAm`; `zeiterfassung.mjs:142-145` |
| Prüffall (Stempelbefunde) | Abweichungen (Versatz, Alter) | — | ja (Monat der Liste) | `istdaten.mjs:106-150`; `daten.mjs:2053-2058` |
| Aufbewahrung / Löschlauf | — | — | ja (Schlüsseltag gegen „heute") | `datenschutzlauf.mjs:157`; `stempelintegritaet.mjs` (Löschpflicht) |

---

## 2. Ist-Zustand: Datenmodell und Schnittstelle

### 2.1 Datensätze [V]
- `m.einstempeln["personId|JJJJ-MM-TT"]` — Original, unveränderlich (`stempelintegritaet.mjs:1-47`): `start`, `startAm`, `ende`, `endeAm`, `endeDatum?`, `ereignisStart?`/`ereignisEnde?` (Client-Ereigniskennung), `offlineStart?`/`offlineEnde?` = `{ offline, geraetAm, gesendetAm, eingangAm, versatzMs, zeitAm }`, Geo-Felder, `pause?`, `markierungen?`, `konfliktGrund?`, angehängt `korrekturen[]`, `antraege[]` (`daten.mjs:1982-1994`, `:2059`).
- `m.erfassung["personId|JJJJ-MM-TT"]` — abgeleitete Ist-Zeit `{ start, ende, bestaetigt, grund, pause?, ungeplant? }` mit `HH:MM`-Wanduhr (`daten.mjs:2081-2105`).
- `m.istEingefroren` — eingefrorenes Ist abgeschlossener Monate, Schlüssel `…|JJJJ-MM[-TT]` (`isteinfrieren.mjs:1-33`).
- `m.monatsabschluss[JJJJ-MM].abgewiesen[]` — nicht gespeicherte Stempel in abgeschlossene Monate `{ personId, datum, art, zeit, zeitAm, offline, ereignis, am }` (`monatsabschluss.mjs:36-38`; `daten.mjs:1919-1920`).
- Ältere Einträge haben keine `startAm` (`zeiterfassung.mjs:81-86`), und **vor WP-17 bestimmte das Gerät den Tag** (`zeiterfassung.mjs:222-228`). Altbestand ist also nicht einheitlich: Teile tragen den Gerätetag als Schlüssel. Ein Erkennungsmerkmal der Epoche gibt es nicht zuverlässig **[A]** — darum gilt für alle Altdaten: Schlüsseltag ist maßgeblich, so wie gespeichert (§ 6).

### 2.2 Schnittstelle Client → Server [V]
`POST /api/stempeln`, Rumpf aus `src/stempelpuffer.js:257-264` (`rumpfFuer`): `art`, `datum` (Gerätevorschlag, nur Plausibilität), `clientEventId` (UUID v4), `erfasstAm` (Geräteuhr, ISO UTC), `gesendetAm` (Geräteuhr beim Senden), `offline` (`navigator.onLine === false` beim Erfassen, `src/speicher.js:320-321`, oder Netzausfall beim Senden, `stempelpuffer.js:215`), `inhaber`, `lat/lon/accuracy` oder `positionGrund`, `pause`. **Keine** Zeitzone des Geräts, **kein** monotoner Hinweis, **kein** letzter Serverkontakt. Antwort: `datum` (Schichttag vom Server), `zeit`, `eintrag`, `erfassung`, `markierungen` — die Oberfläche spiegelt unter dem Servertag (`src/App.jsx:1526`, `stempelSchluessel`, `src/stempelvorgang.js:146-147`).

---

## 3. Fundstellentabelle (a)

Spalte „Basis": **G** = Gerätezeitzone, **P** = Prozesszeitzone des Servers, **B** = Europe/Berlin fest verdrahtet, **U** = UTC, **—** = zonenfrei (reiner Tagesstring / Zeitpunkt).
Spalte „Wirkung": **P1** fachlich falsche Werte möglich, **P2** falsche Anzeige/Angebot, **P3** Anzeige/Protokoll uneinheitlich, **ok** richtig (nur zentralisieren).

### 3.1 Oberfläche (src/)

| # | Ort | Was | Basis | Wirkung | Änderung |
|---|---|---|---|---|---|
| Z01 | `src/stempelvorgang.js:120-137` | `stempelVorgang`: gestern/heute aus übergebenem `heute`; offen/veraltet/nachtEnde | G (Tag) + B (Zeitpunkte) | **P2 Auslöser**: falscher Vorgang um Mitternacht | `heute` aus `betriebstag(jetzt, zone)` innen ableiten; Parameter nur noch für Tests |
| Z02 | `server/lib/engine/zeit.mjs:17` | `heute()` = `iso(new Date())` | G (Client) / P (Server) | P2 überall in der Oberfläche | `heute()` = `betriebstag(Date.now(), zoneDesBetriebs)`; Zone beim Laden der Sitzung setzen, Rückfall Europe/Berlin |
| Z03 | `src/lib/datum.js:10`, `:14-15` | Weiterreichung `heute`; `zeitpunktText` mit B | G / B | ok/P3 | Zone aus Betrieb statt fest |
| Z04 | `src/ansichten/stempeluhr.jsx:52`, `:73` | Vorgang mit `heute()`; „Einstempeln" mit `heute()` | G | P2 | wie Z01; `datum` nur Vorschlag |
| Z05 | `src/ansichten/mobil.jsx:93`, `:97`, `:210` | dito, mobile Stempelfläche | G | P2 | wie Z01 |
| Z06 | `src/ansichten/tagesstart.jsx:18-19`; `src/ansichten/prioritaeten.jsx:31`, `:40`; `src/lib/fachlogik.js:2261`, `:2270` | Vorgang/Karten „heute" | G | P2 | wie Z01 |
| Z07 | `src/stempelvorgang.js:22-41` | `mitVorlaeufigen`: vorläufige Stempel unter `heuteBerlin(erfasstAm)` | B | ok (aber fest) | Zone aus Betrieb |
| Z08 | `src/stempelvorgang.js:146-147` | Spiegelschlüssel, Rückfall auf Gerätedatum | G (nur Rückfall) | ok | Rückfall entfällt, wenn Server immer `datum` liefert |
| Z09 | `src/stempelpuffer.js:120-136` | `erfassen`: `erfasstAm` = Geräteuhr UTC; `datum` = Gerätevorschlag | U (Zeitpunkt) / G (Tag) | ok | zusätzlich `monotonMs`, `letzterKontaktAm` erfassen (§ 7) |
| Z10 | `src/stempelpuffer.js:257-264` | `rumpfFuer` — API-Vertrag | U | ok | Felder ergänzen (§ 4.3); `datum` bleibt optional |
| Z11 | `src/speicher.js:313-323` | `stempelErfassen`, Offline-Erkennung | — | ok | Serverkontakt (Date-Kopf letzter 2xx) merken |
| Z12 | `src/App.jsx:1526` | Spiegeln unter Servertag | — | ok | — |
| Z13 | `src/ansichten/stempelpuffer.jsx:27` | Anzeige `erfasstAm` ohne `timeZone` | G | P3 (andere Uhrzeit als Server) | Betriebszone |
| Z14 | `src/ansichten/monatsabschluss.jsx:32` | „laufender Monat" = `heute()` | G | P2 (Knopf an/aus; Server prüft B, `monatsabschluss.mjs:395`) | Betriebstag |
| Z15 | `src/ansichten/meineschichten.jsx:36-38`, `:176-178` | Tage, offene Erfassung gestern | G | P2 (Selbstauskunft angeboten, Server `heuteBerlin` lehnt ab) | Betriebstag |
| Z16 | `src/ansichten/korrekturen.jsx:68`, `:202` | `d0`; Anzeige `wann` ohne Zone | G | P2/P3 | Betriebstag/-zone |
| Z17 | `src/App.jsx:1444-1448`; `src/app/aktionen/plan.js:58`, `:146-148`, `:163`, `:428`, `:439`; `assistenz.js:29-182`; `begleitung.js:43-80`; `stammdaten.js:119-143`; `branchen.js:146`; `ausschreibung.js:84`; `src/lib/zustellung.js:107` | gespeicherte Protokoll-/Freigabe-Zeit als `toLocaleString("de-DE")` | G | P3, **persistiert ohne Zone** | ab ZEIT-E zusätzlich ISO-`am`; Alttexte nie umdeuten |
| Z18 | `src/module/kern.jsx:47` | `heuteTag` = `toISOString().slice(0,10)` | U | P2 (Modulansicht 00–01/02 Uhr Vortag) | Betriebstag |
| Z19 | `src/pruefung.jsx:50-59` | eigene Kopie `heute()` | G | [A] Nutzung prüfen | Betriebstag oder entfernen |
| Z20 | `src/lib/verlustweg.js:192-196`; `src/sicherungen-ui.js:41` | Anzeige B | B | ok (Betreiberanzeige) | bleibt Betreiberzone |

### 3.2 Server (server/)

| # | Ort | Was | Basis | Wirkung | Änderung |
|---|---|---|---|---|---|
| Z21 | `server/lib/zeiterfassung.mjs:62-64` | `heuteBerlin` (57 Aufrufe in 14 Dateien) | B | ok (fest) | `betriebstag(jetzt, zone)`; `heuteBerlin` bleibt als Alias mit Zone B |
| Z22 | `zeiterfassung.mjs:89-107` | `berlinVersatz`, `berlinZeitpunkt` (Wanduhr → Zeitpunkt; doppelte Herbststunde → spätere, Kommentar `:83-86`) | B | ok; Frühjahrslücke [A] nicht getestet | `zeitpunktAusWanduhr(tag, uhr, zone, {mehrdeutig})` |
| Z23 | `zeiterfassung.mjs:110-112` | `uhrzeitBerlin` | B | ok | Zone-Parameter |
| Z24 | `zeiterfassung.mjs:125-136` | `offenSeitMinuten`/`startZuordenbar` (Zeitpunkt, Rückfall Tag+Uhr) | — / B | ok | Rückfall mit Zone des Datensatzes |
| Z25 | `zeiterfassung.mjs:278-316` | `stempelZiel`: Schichttag, Gerätedatum ±2 min | B | ok | Zone des Betriebs zum Ereigniszeitpunkt |
| Z26 | `zeiterfassung.mjs:324-332` | `nachtdienstOffen` | B | ok | Zone |
| Z27 | `zeiterfassung.mjs:408-486` | `stempelEreignis`: Online-Fenster 60 s, Toleranz 5 min, max. 48 h, nie Zukunft | U | ok | um Plausibilitätsgründe/Hinweise erweitern (§ 7) |
| Z28 | `zeiterfassung.mjs:426-435` | `offlineVerspaetet` 15 min, Schalter `offlineStempelVertrauen` | U | ok | — |
| Z29 | `zeiterfassung.mjs:492-504` | Idempotenz-Suchfenster 14 Tage | — | ok | — |
| Z30 | `zeiterfassung.mjs:160-201` | `selbstauskunftPruefen` (heute B, 14 Tage) | B | ok | Zone |
| Z31 | `server/funktionen/daten.mjs:1809` | `eingang = new Date()` | U | **Lücke**: online nicht gespeichert | `zeitX.eingegangenAm` immer |
| Z32 | `daten.mjs:1865`, `:1881-1888` | Idempotenz-Tage; Klemmen Offline-Ende auf Beginn (≤ 5 min) | B | ok | Zone |
| Z33 | `daten.mjs:1889-1905` | `heute`, `zeit`, `stempelZiel` | B | ok | Zone + Version (§ 5) |
| Z34 | `daten.mjs:1917-1934` | Abschlusssperre nach Monat des Schichttags; `abgewiesen` | — | ok | `abgewiesen` um `zeitzonenVersion` ergänzen |
| Z35 | `daten.mjs:1982-1994` | Datensatzfelder | B/U | ok | Zeitmodell-2-Felder (§ 4) |
| Z36 | `daten.mjs:1999-2016` | `dauerMin`, `LANGER_DIENST`, `DAUER_NULL`, `ZEITUMSTELLUNG` | U/B | ok | `uhrDauerAbweichend` mit Zone |
| Z37 | `daten.mjs:2024-2043` | Pause, `PAUSE_ZU_LANG`, `regelHinweise` | B (über `bruttoAm`) | ok | — |
| Z38 | `daten.mjs:2053-2058`, `:2081-2105` | Prüffall-Ableitung, `erfassung` | — | ok | neue Plausibilitätscodes einhängen (§ 7.4) |
| Z39 | `daten.mjs:1277`, `:1440`, `:2228`, `:2401-2404` | `heuteBerlin()` für Auswertung, Löschlauf, Abschluss | B | ok | Zone |
| Z40 | `server/lib/regelwerk.mjs:132-190` | `letzterSonntag`/`uhrsprung`/`uhrversatz`/`dauerAm`/`bruttoAm`: **EU-Regel, MEZ-Wanduhr fest** | B (implizit) | ok für MEZ-Zonen; **falsch für alle anderen** | Bindung an Zonengruppe (E1); allgemeine tz-Rechnung nur mit E1-Option c |
| Z41 | `regelwerk.mjs:233-241` | `ruhezeitStunden` | B implizit | ok | — |
| Z42 | `server/lib/zeitregeln.mjs:44-62`, `:86-139` | `pauseZuLang`, `uhrDauerAbweichend`, `regelHinweise` (Nachbartage = Schichttage) | B implizit | ok | — |
| Z43 | `server/lib/istdaten.mjs:239-262`, `:269-278` | `istZeitFuer`/`pruefZeitFuer` (Schichttag, Wanduhr) | — | ok | Zeitmodell lesen (§ 6.2) |
| Z44 | `istdaten.mjs:299-304` | `gemesseneDauerMin` (Zeitpunkte) | U | ok | — |
| Z45 | `istdaten.mjs:145-150` | Prüffälle je Monat des Schichttags | — | ok | — |
| Z46 | `server/lib/isteinfrieren.mjs:202-207` | `nachtAnteilAm` mit Sommerzeit | B implizit | ok | — |
| Z47 | `isteinfrieren.mjs:209-230` | `tagesanteile`/`zuschlagTagAddieren`: Teilung an Wanduhr-Mitternacht **ohne Zeitumstellung** | B implizit | **P1 Nebenbefund**: So-/Feiertagsstunden ±1 h in den Umstellungsnächten | Minuten je Kalendertag mit `uhrversatz`; `RECHEN_STAND` 2 → 3 (`lohnrechnung.mjs:32`); nur offene Monate |
| Z48 | `isteinfrieren.mjs:186-188`; `server/lib/feiertage.mjs:9-41` | Feiertage je Bundesland (Tagesstring) | — | ok (deutsch) | bei E1-Option c: Land/Kalender |
| Z49 | `server/lib/monatsabschluss.mjs:212-229`, `:288-293`, `:368-370`, `:392-395` | Monat des Schichttags; `istAbdruck` über **alle** Felder; Monatsletzter offen; Abschluss erst nach Monatsende (B) | — / B | ok | Abdruck-Regel § 6.3 beachten |
| Z50 | `server/lib/korrekturworkflow.mjs:69-70` | Antrag: Ende nicht in der Zukunft (`berlinZeitpunkt`) | B | ok | Zone des Datensatzes |
| Z51 | `server/lib/selbstauskunft.mjs:60`, `:74`, `:115` | `berlinTag`, `endeDatum`-Abgleich | B | ok | Zone; v2: `endeKalendertag` |
| Z52 | `server/lib/stempelintegritaet.mjs:13-16`, `:175-195` | Original unveränderlich, generischer Feldvergleich | — | ok | neue Felder nur bei Anlage schreibbar (§ 6.3) |
| Z53 | `server/lib/planfreigabe.mjs:31-40` | `laufenderTag`, `sekundenBisTageswechsel` (Kopie) | B | ok (fest) | zentrales Modul |
| Z54 | `server/lib/paketstand.mjs:110-127` | `paketTag` (Abrechnungstag, Kopie) | B | ok | **bleibt Betreiberzone** (Abrechnung, G9) — nicht Betriebszone |
| Z55 | `server/funktionen/kalender.mjs:292-315` | ICS `TZID=Europe/Berlin`, `VTIMEZONE` fest | B | ok für B | Zone des Betriebs (nur MEZ-Gruppe, E1) |
| Z56 | `server/lib/engine/zeit.mjs:17` serverseitig ohne `mitTagesdatum`: `engine/plan.mjs:255`, `:258`; `engine/einsatz.mjs:120`; `server/lib/provisionierung.mjs:203` | Qualifikationsgültigkeit, Befunde, Eintritt der Leitungsperson | **P** (Container ohne `TZ`, `Dockerfile:60-64`, `deploy/compose.yml` ohne `TZ` → vermutlich UTC [A]) | P2: zwischen 00:00 und 01:00/02:00 Berlin Vortag | Betriebstag übergeben |
| Z57 | `server/lib/rechte.mjs:1899`; `bestaetigungen.mjs:149`, `:186`, `:206`, `:244`; `mitteilungen.mjs:148`; `sicherungen.mjs:212` | gespeicherte `zeit` als `toLocaleString("de-DE")` | **P** | P3 (persistiert, Zone unklar) | `timeZone` angeben; ISO daneben vorhanden (`erstellt`) |
| Z58 | `rechte.mjs:2222` | Dienstbuch-Uhrzeit B | B | ok | Zone |
| Z59 | `server/lib/auskunft.mjs:238-239` | Art.-15-Auskunft: Stempel und Ist roh | — | ok | neue Felder erscheinen (eigene Daten; Texte § 7.6) |
| Z60 | `server/lib/arbeitssitzung.mjs:422`, `:455`, `:600`, `:702`; `einladungen.mjs:320`, `:560`; `schutzdurchsetzung.mjs:254`, `:279`; `rechte.mjs:678`, `:1201`, `:1533`; `datenschutzlauf.mjs:157`; `server/funktionen/import.mjs:131`; `kalender.mjs:122`, `:378` | Berliner Tag für Eintritt/Austritt, Schichtkontext, Fachprüfung, Löschfrist, Import, Feed | B | ok | Zone |
| Z61 | `server/lib/modul-geteilterdienst.mjs:15-20` | Stempelmodell: **ein** Paar je Schichttag; zwei Abschnitte nicht angebunden | — | Grenze (Doppeldienst) | § 8.2 |
| Z62 | `server/lib/modul-bereichsplan.mjs:33` u. a. Module | `imFenster` mit `Date.now()` ± 2 Jahre | U | ok (grob) | — |

### 3.3 Tests, die die heutige Regel festschreiben [V]

| Test | Was | Bewertung / Änderung |
|---|---|---|
| `e2e/abnahme-b-ablaeufe.spec.mjs:118-123`, `:335-340` | `timezoneId: "Europe/Berlin"` — Umgehung des Befunds | Bleibt als ein Projekt; **zusätzlich** dieselben Abläufe in `UTC`, `America/New_York`, `Asia/Tokyo` (§ 9). Kein Abschwächen: die Pins werden erst entfernt bzw. vervielfacht, wenn ZEIT-C grün ist |
| `pruefungen/geo.test.js:178-333` | `stempelVorgang(m, p, heute, jetzt)` mit explizitem `heute` | bleibt gültig (Tag wird übergeben); neu: Fälle ohne `heute` mit fremder Prozesszone (§ 9 T-CL) |
| `pruefungen/stempel-oberflaeche.test.js:25-56` | W2/W3: Servertag-Schlüssel, nachtEnde | bleibt |
| `pruefungen/nachtdienst-ohne-einstempeln.test.js`, `stempelpuffer.test.js` | Vorgang, vorläufige Stempel | bleibt; plus Gerätezone-Varianten |
| `pruefungen/zeiterfassung.test.js:300-323`, `pruefungen/serverdatum.test.js` | Servertag, `GERAETEDATUM_ABWEICHEND`, DST-Nächte | bleibt unverändert (Regressionsanker mit Zone B) |

Es gibt **keinen** Test, der die Gerätedatum-Regel als *gewollt* festschreibt; die Regel ist ein Restzustand aus WP-I12 (`engine/zeit.mjs:1-10`: „Im Client ist das der Rechnertag, genau wie vorher").

---

## 4. Zielmodell — Datenmodell (verbindlich)

### 4.1 Betriebseinstellung und Zeitzonenverlauf
- `m.zeitzonenVerlauf`: **anhängende** Liste, mindestens ein Eintrag, nie geändert oder gelöscht:
  `{ version: 1, zone: "Europe/Berlin", gueltigAb: "<ISO UTC>", eingetragenAm: "<ISO UTC>", durchRolle: "leitung"|"kunde"|"system", protokollRef: "<Kennung des Protokolleintrags>", art: "anlage"|"wechsel"|"storno", stornoVon?: <version> }`.
  Keine Person, kein Name: Wer es war, steht im bestehenden Protokoll (sichtbar mit `audit.view`), verknüpft über `protokollRef`.
- Fehlt der Verlauf (Altbestand), gilt implizit `{ version: 1, zone: "Europe/Berlin", gueltigAb: -∞, art: "anlage", durchRolle: "system" }`. Er wird beim ersten Schreiben eines Zeitmodell-2-Stempels **einmalig** als Anlage-Eintrag geschrieben (kein Umschreiben anderer Daten).
- `zoneZum(m, zeitpunkt)` = letzter nicht stornierter Eintrag mit `gueltigAb ≤ zeitpunkt`.
- Validierung: IANA-Name, ≤ 64 Zeichen, `^[A-Za-z_]+(/[A-Za-z0-9_+\-]+){1,2}$`, muss von `Intl.DateTimeFormat` angenommen werden **und** in der Positivliste stehen (E1; Vorschlag Phase 1: nur `Europe/Berlin`). Verlauf ≤ 50 Einträge.
- Rechte: **keine neuen**. Ändern nur mit `org.edit` (Leitung, Kundenrolle — `rechte.mjs:58-66`, gleiches Muster wie `offlineStempelVertrauen`, `rechte.mjs:925-946`), über einen eigenen Serverweg (`/api/betrieb-zeitzone`), nie über das allgemeine Speichern: PUT behält den gespeicherten Verlauf (wie `OFFLINE_SCHALTER`). Betriebsrat, Beschäftigte, Schichtverantwortung, Planung: lesen nur die aktuelle Zone (für die Anzeige), nicht den Verlauf mit Protokollbezug.

### 4.2 Stempel-Datensatz Zeitmodell 2 (Obermenge von Zeitmodell 1)
Zusätzlich zu allen heutigen Feldern, **mit unveränderter Bedeutung** der heutigen Felder (`start`, `startAm`, `ende`, `endeAm`, `endeDatum` nur wenn ≠ Schichttag, `offlineStart/Ende` wie bisher):

```
zeitmodell: 2,
zeitzone: "Europe/Berlin",          // Schnappschuss, maßgeblich für diesen Datensatz
zeitzonenVersion: 1,                // Querverweis in m.zeitzonenVerlauf
startKalendertag: "JJJJ-MM-TT",     // beim Beginn gesetzt
endeKalendertag:  "JJJJ-MM-TT",     // beim Ende gesetzt, immer (auch wenn = Schichttag)
zeitStart: { quelle, geraetAm, gesendetAm, eingegangenAm, versatzMs, monotonAbweichungMs?, plaus },
zeitEnde:  { … wie zeitStart … }
```
- `quelle`: `"eingang"` (online, Serveruhr), `"geraet"` (offline, Geräteuhr innerhalb Toleranz), `"geraet_berichtigt"` (um Versatz berichtigt), `"eingang_ersatz"` (Gerätezeit unlesbar).
- `plaus`: `{ stufe: "unauffaellig"|"pruefen", gruende: ["ZUKUNFT", …], deltaMs: <Zahl|null> }` (§ 7).
- Das **Ende eines Vorgangs nutzt die Zone des Datensatzes** (`zeitzone` vom Beginn), nicht die beim Ende geltende — ein Datensatz hat genau eine Zone. Ein Ende ohne Beginn (`START_FEHLT`) bekommt die Zone zum Ereigniszeitpunkt des Endes.
- `m.erfassung[k]` bekommt **keine** neuen Felder (Rechenweg unverändert; die Zone liest der Rechner über den Stempel oder den Verlauf).
- `monatsabschluss[..].abgewiesen[]` bekommt `zeitzonenVersion`.

### 4.3 Schnittstelle (Erweiterung, abwärtskompatibel)
Rumpf zusätzlich, alle optional: `monotonMs` (ms seit letztem Serverkontakt nach `performance.now()`, nur innerhalb derselben Seitensitzung), `letzterKontaktAm` (ISO; die vom Server im letzten erfolgreichen Antwortkopf `Date` gemeldete Zeit — vom Server stammend, nicht von der Geräteuhr). **Nicht** gesendet wird die Gerätezeitzone (Datensparsamkeit; eine abweichende Gerätezone ist nicht auffällig, Regel 6). Der Server nimmt fehlende Felder hin (alte Bundles), wertet dann nur die bisherigen Prüfungen.
Antwort zusätzlich: `betriebstag` (heute in Betriebszone), `zeitzone` — damit die Oberfläche ohne Rechnerzone auskommt.

---

## 5. Zeitzonenversion — Entscheidung und Regeln (verbindlich)

### 5.1 Vergleich
| Kriterium | (A) Schnappschuss am Datensatz | (B) nur versionierter Verlauf | (C) Hybrid: Schnappschuss + Versionsnummer + Verlauf |
|---|---|---|---|
| Speicher | +~45 Byte je Stempel | +~200 Byte je Betrieb | +~60 Byte je Stempel + Verlauf |
| Manipulationsschutz | Teil des unveränderlichen Originals (`stempelintegritaet.mjs`), in `istAbdruck` | Verlauf zentral; ein PUT-Fehler oder eine Wiederherstellung verändert die Deutung **aller** Stempel | beides; Abweichung Schnappschuss ↔ Verlauf ist erkennbar (Integritätsbefund) |
| Altdaten | keine Felder → implizit Zeitmodell 1 / Berlin | implizite Version 1 | wie A |
| Reproduzierbarkeit Export | aus dem Datensatz allein | nur mit vollständigem Verlauf | aus dem Datensatz allein |
| Rückwirkungsrisiko | keines (Datensatz trägt seine Zone) | hoch: ein falscher `gueltigAb` deutet Stempel um | keines |
| Rücksprung auf `274bfa0` | altes Bild ignoriert unbekannte Felder; Vergleich generisch → verlustfrei bei Zone B | altes Bild kennt Verlauf nicht → harmlos bei Zone B | wie A |
| Datenschutz | keine Personendaten | keine, wenn ohne Person | keine (Person nur im Protokoll) |
| Nachvollziehbarkeit von Wechseln | nicht ersichtlich, wann/warum | ja | ja |

### 5.2 Entscheidung (bindend): **Hybrid (C)**
Jeder Zeitmodell-2-Stempel trägt `zeitzone` (maßgeblich) und `zeitzonenVersion`; der Betrieb führt `zeitzonenVerlauf` nur anhängend. Für das Lesen eines Datensatzes gilt ausschließlich sein Schnappschuss; der Verlauf bestimmt nur die Zone **neuer** Stempel und dient Prüfung und Nachweis. Weichen Schnappschuss und Verlauf (Version → Zone) voneinander ab, ist das ein Integritätsbefund für die Leitung — nie eine stille Umdeutung.

### 5.3 Unveränderlichkeit des Verlaufs
- Nur der Serverweg schreibt; PUT übernimmt den gespeicherten Verlauf (Muster `offlineSchalterZusammen`). Ein mitgeschickter abweichender Verlauf → 403 mit Protokolleintrag „abgewiesen".
- Anhängen nur am Ende, `version` streng +1, `eingetragenAm` vom Server; Storno ist ein neuer Eintrag (`art: "storno"`), nie ein Entfernen.
- Der Verlauf gehört zu den Ist-relevanten Feldern der Wiederherstellung: Beim Wiederherstellen bleibt der heutige Verlauf, wenn der wiederhergestellte kürzer ist (analog `monatsabschluss.mjs:21-22`).

### 5.4 Regel gegen rückwirkende Wechsel (bindend)
1. Ein Wechsel wirkt **nur vorwärts**: `gueltigAb > eingetragenAm`. Bestehende Datensätze behalten ihre Zone (Schnappschuss) — für immer.
2. **Abgeschlossene und revisionierte Monate**: gespeicherte Schichttage, Kalendertage, Wanduhrzeiten, eingefrorenes Ist und Exportzeilen sind maßgeblich und unveränderlich (bestehende Sperren `monatsabschluss.mjs:7-22`, Freeze `isteinfrieren.mjs`). Ein Zonenwechsel ändert dort nichts, auch keinen Abdruck.
3. **Offener Zeitraum**: bereits gespeicherte Stempel behalten ihre Zone; eine Neuberechnung geschieht nur über den bestehenden Korrekturweg (Ereignis am Stempel mit vorher/nachher, Wer, Wann, Grund — WP-06) bzw. die Korrekturrevision (WP-16c).
4. Zeitpunkt des Inkrafttretens — Optionen:
   - (a) sofort: einfachster Weg, aber ein Monat mit zwei Zonen; Nachtdienste in der Wechselnacht.
   - (b) **nur zum nächsten Monatsersten 00:00 (alte Zone)**, Eintrag mindestens 24 h vorher; offene Vorgänge über die Grenze behalten ihre Zone (Datensatzregel 4.2). → **Empfehlung.**
   - (c) nur, wenn kein offener Monat und kein offener Stempel existiert: praktisch nie erfüllbar im Schichtbetrieb.
5. Ein geplanter Wechsel lässt sich bis `gueltigAb` stornieren (Storno-Eintrag).
6. Protokoll: jeder Wechsel, jedes Storno, jede Abweisung ins Betriebsprotokoll (`protokoll("schreiben", …)`), Spur ohne Personenbezug.
7. Keine neuen Rechte (§ 4.1).

---

## 6. Rückwärtsverträglichkeit und Migration (verbindlich)

### 6.1 Keine Migration gespeicherter Stempel
Es wird **nichts** umgerechnet, nachgetragen oder überschrieben. Gründe: Regel 7 der Betreiberentscheidung; `stempelintegritaet.mjs` verbietet neue Originalfelder an bestehenden Stempeln; jedes neue Feld änderte `istAbdruck` (`monatsabschluss.mjs:279-293`) abgeschlossener Monate.

### 6.2 Leser
- `zeitmodellVon(e) = e && e.zeitmodell === 2 ? 2 : 1`.
- Zeitmodell 1: Schichttag = Schlüssel, Wanduhr `start`/`ende` in Europe/Berlin, `startAm`/`endeAm` optional, Ende-Kalendertag = `endeDatum ?? Schlüsseltag`. **Auch wenn der Schlüsseltag aus der Zeit vor WP-17 vom Gerät stammt**, gilt er wie gespeichert. Leser leiten für Zeitmodell 1 **nie** einen Kalendertag aus `startAm` neu ab und schreiben nie zurück.
- Zeitmodell 2: Felder wie gespeichert; Zone = `e.zeitzone`.
- Unbekanntes Zeitmodell (> 2): fail-closed — Anzeige „nicht lesbar", kein Rechnen, Befund für die Leitung.

### 6.3 Schreiber
- Neue Felder nur bei **Anlage** des Beginns bzw. beim Ende im selben Schreibvorgang (wie heute `ereignisEnde`/`offlineEnde`, `daten.mjs:1990-1994`).
- Gemischte Datensätze sind verboten: Ein Ende an einen Zeitmodell-1-Beginn wird wie heute geschrieben, ohne `zeitmodell`, `zeitEnde` oder `endeKalendertag`; der Datensatz bleibt vollständig Zeitmodell 1 (verbindlich, Test T-LEG-3).
- Zeitmodell 2 schreibt alle heutigen Felder weiter mit identischer Bedeutung → altes Bild und alte Leser rechnen identisch.

### 6.4 Rücksprung auf `274bfa0` (aktives Produktionsbild laut `deploy/FREIGEGEBENE-IMAGES.md:37`)
- Verlustfrei, **solange jede Zone Europe/Berlin ist**: Das alte Bild liest `start/ende/startAm/endeAm/endeDatum` wie bisher, ignoriert Zusatzfelder; der Integritätsvergleich ist generisch und akzeptiert Kopien mit den gespeicherten Werten (`stempelintegritaet.mjs:183-185`); `istAbdruck` bleibt gleich, weil sich keine Werte ändern.
- Stempel, die das alte Bild nach dem Rücksprung schreibt, sind Zeitmodell 1 — korrekt.
- **Sperre:** `deploy/ruecksprung.sh` (bzw. die Abgleichprüfung) muss den Rücksprung verweigern, wenn ein Betrieb eine Zone ≠ Europe/Berlin hat oder hatte (Verlauf). Mit Positivliste „nur Europe/Berlin" (E1 a) tritt das nie ein.
- [A] Ob das alte Bundle beim PUT Felder unbekannter Herkunft unverändert mitsendet, ist durch die generische Kopie wahrscheinlich, aber vor Freigabe in T-RB-1 zu belegen.

### 6.5 Schalter
Server-Umgebungsschalter `CENTRIC_ZEITMODELL` (`1` = heutiges Schreiben, `2` = Zeitmodell 2), Vorgabe in Produktion `1` bis zur Abnahme; Leser verstehen immer beide. Die Oberflächen-Korrektur (ZEIT-C) braucht keinen Schalter (keine Datenwirkung).

---

## 7. Plausibilität der Gerätezeit (c)

### 7.1 Grundsätze
- Technische Plausibilität, keine Verhaltens- oder Leistungsbewertung. Nie Ablehnung eines gültigen Offline-Stempels wegen der Zeit (Datenverlust ist schlimmer als ein Prüffall — wie `zeiterfassung.mjs:400-402`).
- Eine abweichende **Gerätezeitzone** ist nie auffällig (sie wird nicht einmal übertragen).
- Bestehende Prüfungen bleiben und werden nur um Begründungscodes und Messwerte ergänzt.

### 7.2 Regeln (Messgröße → Code → Stufe)
| Code | Bedingung | Schwelle (Vorgabe; Grenzen) | Stufe | heute schon? |
|---|---|---|---|---|
| `VERSATZ` | \|Eingang − gesendetAm\| | > 5 min (`UHR_TOLERANZ_MS`; 1–15 min) | pruefen (berichtigt) | ja (`GERAETEZEIT_ABWEICHEND`) |
| `ZUKUNFT` | berichtigte Ereigniszeit > Eingang | > 5 min (1–15) | pruefen, Zeit = Eingang | ja (in `GERAETEZEIT_ABWEICHEND` aufgegangen) |
| `SEHR_ALT` | Eingang − Ereigniszeit | > 48 h (`OFFLINE_MAX_ALTER_MS`; 24–168 h) | pruefen | ja (`OFFLINE_ALT`) |
| `SPAET` | Eingang − Ereigniszeit, offline | ≥ 15 min (`OFFLINE_SOFORT_MS`), außer Schalter | pruefen | ja (A1) |
| `VOR_KONTAKT` | Ereigniszeit < `letzterKontaktAm` − Toleranz | 2 min (1–10) | pruefen | **neu** — fängt „Uhr zurückgestellt, dann wieder richtig" (Auflage A1) |
| `UHRSPRUNG` | monotonMs − (Ereigniszeit − letzterKontaktAm); nur diese Richtung: die monotone Uhr steht im Ruhezustand still und kann zu wenig messen, nie zu viel | > 2 min (1–10); nur wenn beide Hinweise da | pruefen | **neu** |
| `REIHENFOLGE` | Ereigniszeit < Zeitpunkt des vorherigen Stempels derselben Person − Toleranz | 1 min (0–5); Klemmen ≤ 5 min bleibt (`daten.mjs:1876-1888`) | pruefen | teilweise (`START_VERALTET`/`DAUER_NULL`) |
| `UNLESBAR` | `erfasstAm` kein Zeitpunkt | — | pruefen, Zeit = Eingang | ja |
| `ZEITUMSTELLUNG` | Uhrzeit-Dauer ≠ gemessene Dauer > 30 min | `UHR_ABWEICHUNG_MINUTEN` | pruefen (nur Korrektur) | ja |
| — | Gerätezone ≠ Betriebszone | — | **nie** | — |

`deltaMs` = die für den ersten Grund gemessene Abweichung (gerundet auf Sekunden). Keine Koordinaten, keine Geräte-ID, kein Freitext.

### 7.3 Speicherort
`zeitStart.plaus` / `zeitEnde.plaus` im Stempel (Teil des unveränderlichen Originals). Für den Prüffall-Weg zusätzlich die vorhandenen `markierungen` (`GERAETEZEIT_ABWEICHEND`, `OFFLINE_ALT`) bzw. **ein** neues Kennzeichen `GERAETEZEIT_PRUEFEN` für die neuen Gründe; `OFFLINE_PRUEF_MARKIERUNGEN` (`zeiterfassung.mjs:414`) wird darum erweitert.

### 7.4 Prüffall-Weg
Wie heute: Eine Ist-Zeit mit Prüfkennzeichen wird `bestaetigt: false`, `grund: "OFFLINE_PRUEFEN: …"` (`daten.mjs:2101-2103`); `zurPruefung` (`istdaten.mjs:106-109`) erkennt sie; bis zur Bestätigung zählt die Planzeit vorläufig mit Hinweis (Regel M-14c-1 / W1, `istdaten.mjs:244-247`); Bestätigen nur mit `staff.edit`, nie die eigene Zeit (`pruefungen/stempel-oberflaeche.test.js:124`); Korrektur als Ereignis. Keine neuen Wege.

### 7.5 Sichtbarkeit (H8+, nicht erweitern)
`plaus` liegt im Stempel → dieselben Regeln wie `einstempeln`: Beschäftigte, Schichtverantwortung und Betriebsrat nur eigene (`server/lib/sicht.mjs:658`, `:1013`); Leitung/Planung alle. Kein neues Sammelfeld, keine Auswertung „Anzahl Auffälligkeiten je Person", keine Spur mit Messwerten (nur Anzahl, wie `spurHinweise`, `zeitregeln.mjs:73-76`).

### 7.6 Was die Person sieht (neutral)
- Stempeluhr nach Quittung: „Gespeichert. Die Leitung bestätigt diese Zeit noch, weil sie ohne Netz erfasst wurde."
- Bei `VOR_KONTAKT`/`UHRSPRUNG`/`ZUKUNFT`/`VERSATZ`: „Gespeichert. Die Uhr dieses Geräts ließ sich nicht sicher zuordnen — die Leitung bestätigt die Zeit."
- Nie „Manipulation", „Verdacht", „Verstoß". Die Leitung sieht Code und Messwert, mit dem Hinweis „technische Plausibilität, kein Vorwurf".

### 7.7 Einstellbarkeit, Mitbestimmung
Vorgaben im Code, Grenzen wie oben; Einstellbarkeit je Betrieb nur nach E4. § 87 Abs. 1 Nr. 6 BetrVG: Die Prüfung ist eine technische Einrichtung, die zur Überwachung geeignet ist — Einsatz im Betrieb mitbestimmungspflichtig; daher E5.

---

## 8. Auswirkungen (d)

### 8.1 Zuordnungsregeln und Randfälle (bindend; Zone Z = Zone des Datensatzes)
| Fall | Ereigniszeitpunkt | Kalendertag | Schichttag | Regel / Fundstelle |
|---|---|---|---|---|
| Beginn 23:59:59 an D | t | D | D | Beginn = Kalendertag (I3) |
| Beginn 00:00:01 an D+1 (Dienst D 22–06 geplant) | t | D+1 | D+1, Kennzeichen `UNGEPLANTER_DIENST` falls dort nichts geplant; Leitung korrigiert Zuordnung (B7) | `zeiterfassung.mjs:233-236` |
| Ende nach Mitternacht, offener Beginn D ≤ 20 h | t | D+1 (`endeKalendertag`) | D | `:296-299`, `daten.mjs:1989` |
| Ende, Beginn D > 20 h alt | t | D+1 | D+1 (`START_FEHLT`), D bekommt `KONFLIKT` | `:300-302`, `daten.mjs:2068-2077` |
| Ende ohne Beginn, Nachtdienst D geplant, ≤ Ende + 4 h | t | D+1 | D (`START_FEHLT`) | `:303-304`, `:324-332` |
| Ende außerhalb jedes Plans | t | heute | heute (`START_FEHLT`) | `:305-306` |
| Frühjahrslücke (2026-03-29 02:00–03:00 gibt es nicht) | eindeutig | eindeutig | wie oben | Wanduhr springt 01:59 → 03:00; Dauer aus Zeitpunkten |
| Herbstüberlappung (2026-10-25 02:00–02:59 zweimal) | eindeutig | eindeutig | wie oben | Wanduhr mehrdeutig → `ZEITUMSTELLUNG`-Prüffall (`daten.mjs:2012-2016`); Leser von Zeitmodell 1 ohne `startAm` nehmen die spätere Stunde (`zeiterfassung.mjs:83-86`) |
| Nachtdienst über die Umstellung | — | D, D+1 | D | Dauer 7 h / 9 h (`regelwerk.mjs:179-190`) |
| Nachtdienst über Monatsgrenze | — | 31., 1. | 31. → Monat des 31. (Konto, Zuschläge, Abschluss) | `monatsabschluss.mjs:212-229`; Abschluss blockiert, solange offen (`:368-370`, `:418`) |
| Nachtdienst über einen Zonenwechsel | — | in Zone des Beginns | D | Datensatzregel § 4.2 |
| Doppeldienst / zweiter Dienst am selben Schichttag | — | — | ein Paar je Schichttag: zweiter Beginn 409 `STEMPEL_SCHON_EINGESTEMPELT`/`AUSGESTEMPELT` | `daten.mjs:1951-1957`; geteilter Dienst nicht angebunden (`modul-geteilterdienst.mjs:15-20`) — **außerhalb WP-ZEIT**, Modell darf es nicht verbauen (Schlüssel bleibt, Abschnitte später) |

### 8.2 Bereiche
- **Monatsabschluss:** Monatszugehörigkeit bleibt Monat des Schichttags. Zeitmodell 2 ändert keine geschlossenen Monate (§ 5.4, § 6.1). `abgewiesen[]` bekommt `zeitzonenVersion`. Abschluss „erst nach Monatsende" mit Betriebstag statt `heuteBerlin` — bei Zone B identisch.
- **Pausen:** unverändert auf Wanduhr + `bruttoAm` des Schichttags; gemessene Dauer aus Zeitpunkten für `PAUSE_UNGUELTIG`.
- **Zuschläge:** Nacht korrekt mit Sommerzeit; Sonntag/Feiertag/Samstag **Befund Z47** (Umstellungsnächte ±1 h). Korrektur nur für offene Monate, `RECHEN_STAND` → 3; abgeschlossene Monate rechnen aus dem Freeze und bleiben byte-gleich. Feiertage bleiben deutsch je Bundesland.
- **Korrekturen:** Korrekturereignis trägt Wanduhrzeiten des Schichttags; neu `zeitzone` des Datensatzes im Ereignis (nur bei Zeitmodell 2). `korrekturworkflow.mjs:69-70` rechnet „Ende nicht in der Zukunft" mit der Zone des Datensatzes.
- **Exporte:** Lohnausgabe/DATEV aus dem Freeze (unverändert); Zuschläge-CSV wie Z47; ICS-Feed mit Betriebszone (`kalender.mjs:292-315`); Art.-15-Auskunft enthält die neuen Felder (eigene Daten) — Feldbeschreibung in die Auskunftserläuterung.
- **Plan-Ist-Abgleich:** Plantag = Schichttag (unverändert); `dienstAm` zonenfrei.
- **Schichtverantwortung:** Sichtregeln unverändert (H8+ Hotfix `f9ab17c6` auf `hotfix/stempel-datenschutz-sv` beachten: SV sieht nur eigene Stempel) — `plaus` erbt das.
- **Geo-Stempel:** Geo-Urteil hängt am Schichttag (`daten.mjs:1940`, `geo.mjs:203`, `:273`) — unverändert; Geodaten nie in `plaus`.

---

## 9. Testmatrix (e)

Art: **V** = vitest gegen echte Handler (`daten()` wie `pruefungen/serverdatum.test.js`) mit `vi.setSystemTime` (nur `Date`); **VC** = vitest Client-Logik mit `process.env.TZ` je Fall (eigener Vitest-Lauf je Zone, da `TZ` beim Start gelesen wird); **PW** = Playwright mit `timezoneId` + `page.clock`; **SV** = Serverlauf mit verschobener Serveruhr (Preload `--import werkzeug/uhr-vorlauf.mjs`, nur `NODE_ENV=test`, analog `werkzeug/betreiber-faktor-vorlauf.mjs`; ein `server/lib/uhr.mjs` gibt es noch nicht, vgl. `zeiterfassung.mjs:28-34`).

### 9.1 Kern
| Kennung | Fall | Art |
|---|---|---|
| T-DST-F1 | 2026-03-29: Beginn 01:50, Ende 03:10 → 20 min gemessen, Wanduhr 01:50/03:10, kein `ZEITUMSTELLUNG` | V |
| T-DST-F2 | 2026-03-28 22:00 → 03-29 06:00 Nachtdienst: 7 h, Nachtzuschlag 7 h, Schichttag 28. | V |
| T-DST-F3 | Wanduhr-Lücke: Korrektur „02:30" am 2026-03-29 → definierte Auflösung (Ablehnung oder 03:30 — im Test festschreiben, Z22 [A]) | V |
| T-DST-H1 | 2026-10-24 22:00 → 10-25 06:00: 9 h; Sonntagsanteil **7 h** (nach Z47-Korrektur; heute 6 h) | V |
| T-DST-H2 | Beginn erste 02:30 (00:30Z), Ende zweite 02:40 (01:40Z): 70 min, `ZEITUMSTELLUNG`-Prüffall | V |
| T-MN-1 | Beginn 23:59:59 Berlin → Schichttag D; 00:00:01 → D+1 | V |
| T-MN-2 | Ende 00:00:01 bei offenem Beginn 22:00 D → Schichttag D, `endeKalendertag` D+1 | V |
| T-GZ-UTC / -NY / -TYO / -KIR | Gerät in `UTC`, `America/New_York`, `Asia/Tokyo`, `Pacific/Kiritimati` (UTC+14): eingestempelt 23:30 Berlin, um 00:02 Berlin zeigt die Stempeluhr „Ausstempeln" (Befund P2); Kiritimati am Folgetag-Gerätedatum, New York am Vortag | VC + PW |
| T-UHR-P1 / -M1 / -T1 | Geräteuhr +1 h, −1 h, +1 Tag, online: Serverzeit maßgeblich, `GERAETEDATUM_ABWEICHEND` nur bei Tag ≠ | V |
| T-UHR-O1 | dasselbe offline: berichtigt (`quelle: geraet_berichtigt`), `VERSATZ`/`ZUKUNFT`, Prüffall | V |
| T-OFF-3T | 3 Tage offline (Beginn, Ende, Beginn, Ende), dann Sync: Ereigniszeiten erhalten, `eingegangenAm` getrennt, `SEHR_ALT`, je Tag richtiger Schichttag, Reihenfolge eingehalten | V + PW (`context.setOffline`, `page.clock`) |
| T-OFF-KONTAKT | Uhr zurückgestellt vor dem Offline-Stempel, vor dem Senden richtig: `VOR_KONTAKT` | V |
| T-OFF-SPRUNG | monotone Zeit passt nicht: `UHRSPRUNG`; ohne Hinweise (neu geladen): kein Kennzeichen | V |
| T-IDEM-1 | dieselbe `clientEventId` zweimal (Antwort verloren), zwei Reiter gleichzeitig: genau ein Stempel, zweite Antwort `wiederholt` | V (vorhanden erweitern) |
| T-IDEM-2 | Wiederholung nach Zonenwechsel: Antwort des ersten, Zone unverändert | V |
| T-ABS-1 | geschlossener Monat: Offline-Stempel hinein → 409, `abgewiesen` mit `zeitzonenVersion`; `istAbdruck` unverändert | V |
| T-ZS-1 | Zuschläge Sa 21:30 → So 07:15, Feiertag 24.→25.12., Monatsgrenze 31.10.→1.11. | V |
| T-EXP-1 | Lohnausgabe/DATEV und Zuschläge-CSV: Inhalt identisch für Zeitmodell-1-Daten vor/nach ZEIT-B | V |
| T-PAUSE-1 | Pause über Mitternacht und in beiden Umstellungsnächten | V |

### 9.2 Zusätzliche Regressionen (Betreiberergänzung)
| Kennung | Fall | Art |
|---|---|---|
| T-INV-1..6 | Invarianten I1–I6 (§ 1) über generierte Stempel (Zufall mit festem Startwert, inkl. DST-Nächte) | V |
| T-INV-7 | Zeitmodell 2 schreibt `start/ende/startAm/endeAm/endeDatum` bitgleich wie Zeitmodell 1 (Parallelrechnung) | V |
| T-ZW-1 | Zonenwechsel Monatsmitte (Option b: zum Monatsersten): geschlossene Monate byte-gleich (Abdruck, Freeze, Exportzeilen), offene Stempel behalten `zeitzonenVersion`, neue Stempel ab `gueltigAb` neue Version | V |
| T-ZW-2 | Wechsel mit `gueltigAb` in der Vergangenheit → abgewiesen; Wechsel ohne `org.edit` (Planung, BR, MA, SV) → 403; PUT mit verändertem Verlauf → 403 + Protokoll | V |
| T-ZW-3 | Zonenwechsel über eine DST-Nacht (Inkrafttreten 2026-11-01 und Gegenprobe 2027-03-28) | V |
| T-ZW-4 | Nachtdienst über das Inkrafttreten: Ende nutzt Zone des Beginns | V |
| T-ZW-5 | Storno vor `gueltigAb`: neuer Eintrag, alter bleibt sichtbar; nach `gueltigAb` kein Storno | V |
| T-HIST-1 | Verlauf nur anhängend: Ändern/Löschen/Umsortieren/Versionslücke über PUT, Wiederherstellen mit kürzerem Verlauf → abgewiesen bzw. heutiger Verlauf bleibt | V |
| T-HIST-2 | Schnappschuss ≠ Verlauf (manipulierte Ablage) → Integritätsbefund, keine Umdeutung | V |
| T-LEG-1 | Zeitmodell-1-Stempel (ohne `startAm`, mit/ohne `endeDatum`) werden nach dem Wechsel exakt wie vorher gelesen; kein Feld hinzugefügt | V |
| T-LEG-2 | Altstempel mit „Gerätetag" vor WP-17 (Schlüssel ≠ Berliner Tag von `startAm`): bleibt beim Schlüsseltag | V |
| T-LEG-3 | Ende an Zeitmodell-1-Beginn: Datensatz bleibt Zeitmodell 1 | V |
| T-EXP-2 | Export-Reproduzierbarkeit: Lohnausgabe, Zuschläge-CSV, Auskunft eines geschlossenen Monats vor und nach Zonenwechsel **bytegleich** (SHA-256) | V |
| T-RB-1 | Rücksprung: Bestand mit Zeitmodell-2-Stempeln (Zone B) mit dem Stand `274bfa0` lesen, stempeln, speichern (Serverlauf mit altem Code aus `git worktree`): kein 403, gleiche Konten, gleicher Abdruck | SV |
| T-RB-2 | Rücksprungsperre greift bei Zone ≠ B im Verlauf | V (Skript) |
| T-PRIV-1 | `plaus`/`zeitX` für BR, SV, MA nur eigene; Spur ohne Messwerte | V (vorhandene Sichttests erweitern) |
| T-CL-1 | Oberfläche ohne `heute`-Parameter: `stempelVorgang` in vier Prozesszonen gleich | VC |
| T-E2E-TZ | Projekte `tz-utc`, `tz-newyork`, `tz-tokyo` für B7 und Stempeluhr, `page.clock` auf 23:58 → 00:02 Berlin | PW |
| T-SRV-TZ | Serverlauf mit `TZ=Pacific/Kiritimati` und `TZ=UTC`: Tage, Abschluss, Qualifikationsgültigkeit (Z56) wie mit `TZ=Europe/Berlin` | SV |

### 9.3 Bestehende Tests, die sich ändern (nie abschwächen)
- `e2e/abnahme-b-ablaeufe.spec.mjs:118-123`, `:335-340`: Der Pin bleibt im Projekt „Berlin"; dieselben Tests laufen **zusätzlich** in fremden Zonen. Begründung: Der Pin hat einen Produktfehler verdeckt; er wird zum Gegenbeweis erweitert, nicht entfernt.
- `pruefungen/zeiterfassung.test.js` / `serverdatum.test.js`: Erwartungen bleiben; neue Felder werden zusätzlich geprüft (`toMatchObject` statt `toEqual` nur dort, wo ein Zeitmodell-2-Datensatz verglichen wird — mit eigener vollständiger Feldprüfung daneben).
- Zuschlagstests für Umstellungsnächte: Erwartung ändert sich mit Z47 (fachlich begründet: wirkliche Stunden); `RECHEN_STAND`-Test 2 → 3.

---

## 10. Umsetzungsplan (f)

| WP | Inhalt | Abhängig | Aufwand | Parallel |
|---|---|---|---|---|
| **ZEIT-A** Zeitbasis | `server/lib/betriebszeit.mjs`: `betriebstag`, `wanduhr`, `zeitpunktAusWanduhr`, `zoneZum`; `heuteBerlin`, `uhrzeitBerlin`, `berlinZeitpunkt`, `laufenderTag` als Aliase; Positivliste. Kein Verhaltenswechsel. | — | 0,5–1 PT | — |
| **ZEIT-C** Oberfläche (Schnellweg, behebt P2) | `heute()` aus Betriebszone; `stempelVorgang` ohne Gerätetag; Anzeigen Z13–Z18; Hinweise `monotonMs`/`letzterKontaktAm` erfassen | A | 1–2 PT | mit B |
| **ZEIT-B** Datenmodell | Zeitmodell 2, `zeitX.eingegangenAm`, Kalendertage, Zonen-Schnappschuss, `zeitzonenVerlauf`, Serverweg Zonenwechsel (hinter E1), Leser beider Modelle, Schalter `CENTRIC_ZEITMODELL`, Rücksprungsperre | A | 2–3 PT | mit C |
| **ZEIT-D** Plausibilität | Gründe/Messwerte, `GERAETEZEIT_PRUEFEN`, Prüffall-Anbindung, neutrale Texte, Leitungsanzeige | B | 1,5–2,5 PT | mit E |
| **ZEIT-E** Auswertungen/Exporte | Z47 Zuschläge DST + `RECHEN_STAND` 3; ICS-Zone; Z56 Server-`heute`; Z57 Protokollzeiten mit Zone; Auskunftserläuterung | A | 1–2 PT | mit D |
| **ZEIT-F** Tests | Matrix § 9, Playwright-Zonenprojekte, Uhr-Vorlauf für Serverläufe, T-RB-1 | B–E | 2–3 PT | teilweise vorziehen |
| **ZEIT-G** Reviews | Opus-Sicherheits-/Datenschutzreview (Ist-Zeiten-Sicht H8+, `plaus`, Verlauf-Unveränderlichkeit, Altdaten); unabhängiger Delta-Review je WP | je WP | 1 PT | — |

**Summe 9–15 PT.** Reihenfolge: A → (B ∥ C) → (D ∥ E) → F-Abschluss → G. C kann nach A allein ausgeliefert werden (keine Datenwirkung) und schließt den Befund P2.

**Review-Punkte:** nach A (keine Verhaltensänderung, Golden-Vergleich), nach B (Datenmodell, Rücksprung, Integrität — Opus), nach D (Datenschutz/Mitbestimmung — Opus), vor Freigabe (Gesamt).

**Risiken:**
1. **Altdaten-Umdeutung** — ein Leser rechnet Kalendertage aus `startAm` neu und verschiebt Altstempel (bes. Gerätetag-Epoche vor WP-17). Gegenmittel: I6, § 6.2, T-LEG-1/2, Golden-Vergleich über einen anonymisierten Bestand.
2. **Abdruck/Abschluss-Brüche** — neue Felder an bestehenden Datensätzen oder eine Rechenänderung (Z47) ändern Prüfsummen bzw. Exporte geschlossener Monate. Gegenmittel: Schreiben nur bei Anlage, Freeze-Pfad unberührt, T-ABS-1, T-EXP-2.
3. **Rücksprung/gemischter Betrieb** — eine Zone ≠ Berlin, dann Rücksprung auf `274bfa0`, rechnet neue Stempel falsch; ebenso eine Zone außerhalb der MEZ-Gruppe mit der fest verdrahteten EU-Sommerzeit (`regelwerk.mjs:126-190`). Gegenmittel: Positivliste nur Europe/Berlin (E1 a), Rücksprungsperre, T-RB-1/2.
Weitere: Fehlalarme der neuen Plausibilitätsregeln (Pilot mit Zählung, Schwellen konservativ); Mitbestimmung (E5); Testlaufzeit durch Zonenprojekte.

**Rollout / Rollback:** Staging mit `CENTRIC_ZEITMODELL=2`; Produktion zuerst ZEIT-A + ZEIT-C (risikoarm), dann B/D mit Schalter 1 → 2 nach Abnahme. Rückweg: Schalter auf 1 (Leser bleiben zweisprachig); Bildrücksprung auf `274bfa0` nur mit grüner Sperre (§ 6.4).

### 10.1 Stand ZEIT-E / E6 (Z47) — umgesetzt 2026-11-14, Branch `feature/wp-zeit-e`
Betreiberentscheidung E6 (2026-11-14, bindend): Korrektur jetzt für **offene** Abrechnungszeiträume; **abgeschlossene** Monate bleiben unverändert (keine Neuberechnung, keine stille Migration); historische Korrekturen nur über den kontrollierten Revisionsweg; Abrechnungstag bleibt Europe/Berlin (E7, unberührt); eingefrorene Abrechnungsgrundlagen bleiben; nur Europe/Berlin (E1 a).

- **Rechnung** (`server/lib/isteinfrieren.mjs`): `tagesanteile(datum, da, stand)` teilt ab Rechenstand 3 an der wirklichen Mitternacht (Zeitpunkte über `Intl.DateTimeFormat` mit `timeZone: "Europe/Berlin"`, `berlinZeitpunkt`); Dauer = Lohndauer (`bruttoAm`/`uhrversatz`), sodass Σ Tagesanteile = bezahlte Bruttodauer an jedem Tag (Test über 2026–2027). Für jede eindeutige Wanduhrzeit sind die Minuten exakt der Abstand der Zeitpunkte. Nachtstunden waren schon richtig und bleiben unverändert.
- **Review #303 (Beginn genau 02:00 am Umstellungstag, ≥ 22 h):** Der Beginn wurde für die Mitternachtsteilung anders aufgelöst als für die Dauer (`uhrversatz` zählt den Sprung bei Beginn = Sprungpunkt nicht). Folge vorher: Herbst 25.10.2026 02:00–00:30 → Folgetag **−30 min**; Frühjahr 29.03.2026 02:00–00:00 → 60 min fielen weg. Behoben ohne Kappung: der Beginn wird wie in `bruttoAm` als „nach dem Sprung" gelesen (`uhrversatz(…, von + 1)`), der Folgetag erhält Bruttodauer − erster Teil; Teile nie negativ, Σ = `bruttoAm`, Folgetag = Wanduhrminuten nach Mitternacht (Durchlauf 02:00–02:59 × 22–24 h an vier Umstellungstagen im Test). Im Herbst exakt die wirklichen Minuten (spätere 02:00); im Frühjahr folgt die Dauer weiter der Lohnrechnung (Z22).
- **Rechenstand:** `RECHEN_STAND` 2 → 3 (`server/lib/lohnrechnung.mjs`); der Abschluss schreibt `rv: 3` ins Verzeichnis.
- **Abgeschlossene Monate:** Schema ≥ 2 lesen weiter nur `z` aus dem Freeze; Altabschlüsse ohne `z` (Schema 1) rechnen mit dem Rechenstand ihres Abschlusses (`zuschlagStand`: `rv` ≥ 3, sonst Wanduhr-Teilung 2). Nachweis: Freeze, Zuschlagsstunden, Zuschlagswert und DATEV-Datei eines vor ZEIT-E abgeschlossenen Monats SHA-256-gleich zum Stand `d84e4a83` (`pruefungen/zeit-e-zuschlaege-dst.test.js`). Die Lohnausgabe nennt wie vorgesehen (N-d) „Abschluss mit Rechenstand 2 … Die eingefrorenen Werte gelten unverändert."
- **Revisionsschnittstelle (nicht neu gebaut):** Eine historische Korrektur eines abgeschlossenen Monats geschieht nur über Wiederöffnen mit Grund (`monatsabschluss.mjs wiederoeffnen`, protokolliert) und neuen Abschluss bzw. die Korrekturrevision WP-16c; der neue Abschluss friert mit dem dann gültigen Rechenstand ein (`rv: 3`, neue Kennung `stand`), Folgemonate melden „Vormonat geändert" (A-1). Kein Sammel-Umrechnen, kein Hintergrundlauf.
- **Vorher/nachher (offen, je Person):** Sa 24.10.2026 22:00 → So 25.10. 06:00: Sonntag 6 h → **7 h** (Samstag 2 h, Nacht 23–06 8 h unverändert). Sa 28.03.2026 22:00 → So 29.03. 06:00: Sonntag 6 h → **5 h**. Sa 30.10.2027 22:00 → So 31.10.2027 (Reformationstag, z. B. BB): Feiertag 6 h → **7 h**.
- **Folgearbeit:** `server/lib/betriebszeit.mjs` (PR #301, gemergt) bietet bisher nur Zeitpunkt → Betriebstag/Wanduhr, keine Abbildung Wanduhr → Zeitpunkt; `berlinZeitpunkt` bleibt daher lokal, bis die Zeitbasis eine solche Funktion mit derselben Auflösung (Lücke vorwärts, doppelte Stunde spät) hat. `src/pruefung.jsx` (Selbsttest-Seite) hat eine eigene Kopie der alten Teilung — nur Anzeige im Selbsttest, nicht abrechnungswirksam.
- **Offen (Z22 [A]):** Dienstbeginn/-ende in der Frühjahrslücke bzw. doppelten Herbststunde folgt weiter der Lohnrechnung (`uhrversatz`), nicht einer zweiten Lesart.

---

## 11. Entscheidungspunkte für den Betreiber

| # | Frage | Optionen | Empfehlung |
|---|---|---|---|
| **E1** | Welche Zeitzonen sind erlaubt? (Wirkung auf historische Daten, Rechnung, Rücksprung) | (a) nur Europe/Berlin — Einstellung sichtbar, fest; (b) MEZ-Gruppe mit EU-Regel (Wien, Zürich, …): rechnerisch identisch, Feiertage weiter deutsch; (c) beliebige IANA-Zone: allgemeine Sommerzeitrechnung, Feiertage je Land — eigenes Paket, +5–8 PT | **(a)** bis Weihnachten/Pilot; (c) nur auf Kundenbedarf |
| **E2** | Wann wird ein Zonenwechsel wirksam? | sofort / nächster Monatserster / nur ohne offene Monate (§ 5.4) | **nächster Monatserster**, ≥ 24 h Vorlauf, stornierbar |
| **E3** | Ereigniszeitpunkt online: Server- oder Geräteuhr? | Serveruhr (heute) / Geräteuhr | **Serveruhr** (≤ 60 s, manipulationsfest); Geräteuhr wird als `geraetAm` mitgespeichert |
| **E4** | Schwellen je Betrieb einstellbar? | nein / ja mit Grenzen (`org.edit`) | **nein** in Phase 1 (nur bestehender Schalter `offlineStempelVertrauen`) |
| **E5** | Mitbestimmung § 87 Abs. 1 Nr. 6 BetrVG für die Plausibilitätsprüfung | Hinweis in Pilotunterlagen / Muster-Betriebsvereinbarungsbaustein / keine Maßnahme | **Baustein + Hinweis**; Festlegung: nur technische Plausibilität, keine personenbezogene Häufigkeitsauswertung, gleiche Aufbewahrung wie Stempel |
| **E6** | Zuschlagskorrektur Umstellungsnächte (Z47) | jetzt mit `RECHEN_STAND` 3 für offene Monate / unverändert lassen | **jetzt**, nur offene Monate; geschlossene Monate bleiben (Freeze) |
| **E7** | Abrechnungstag (`paketTag`) | bleibt Betreiberzone Europe/Berlin / folgt Betriebszone | **bleibt Betreiberzone** (G9, Abrechnung unveränderlich) |
| **E8** | Gerätezeitzone übertragen/speichern? | nein / ja | **nein** (Datensparsamkeit, Regel 6) |

---

## 12. Quellen im Repository
Betreiberentscheidungen: dieser Auftrag (2026-11-14); `docs/acc45/NACHHOLREVIEW-STEMPELKETTE-2026-11-13.md`; Geo-Spezifikation B4–B7 (zitiert in `zeiterfassung.mjs`); WP-06/07/14/16/16c/17/43 (zitiert in den genannten Modulen); `deploy/FREIGEGEBENE-IMAGES.md:37`.
---

## 13. Betreiberentscheidungen E1–E8 (2026-11-14, bindend) und Umsetzungsstand

Die Entscheidungen ersetzen die Empfehlungen aus § 11 dort, wo sie abweichen.

| # | Entscheidung |
|---|---|
| E1 | Release 1: nur `Europe/Berlin`. Die Architektur nimmt die Zone als Parameter (späterer IANA-Verlauf möglich), nicht Teil des Umfangs. |
| E2 | Zonenwechsel frühestens zum nächsten Monatsersten, ≥ 24 h Vorlauf, geplanter Wechsel stornierbar, nie rückwirkend. |
| E3 | Online: Serveruhr maßgeblich; Gerätezeit nur zusätzlich als `geraetAm` (Plausibilität). Offline: ursprünglicher Ereigniszeitpunkt bleibt, Servereingang getrennt gespeichert. |
| E4 | Plausibilitätsschwellen **nicht** je Betrieb einstellbar. |
| E5 | Plausibilität nur für Datenintegrität; **keine** personenbezogene Häufigkeitsauswertung, keine Leistungs- oder Verhaltenskontrolle. Verständlicher Informationstext für Beschäftigte und einer für die Mitbestimmung des Betriebsrats (Dokumentation; ersetzt keine rechtliche Freigabe). |
| E6 | Zeitumstellung bei Sonn-/Feiertagszuschlägen (Z47) **jetzt** für offene Abrechnungszeiträume; abgeschlossene Monate unverändert, historische Korrekturen nur über die kontrollierte Revision. |
| E7 | Abrechnungstag bleibt Europe/Berlin; bestehende unveränderliche Abrechnungsgrundlagen bleiben. |
| E8 | Gerätezeitzone wird nicht als eigenes Personenmerkmal gespeichert; maßgeblich ist die Betriebszone; eine abweichende Gerätezone allein erzeugt **keinen** Prüffall. |

### 13.1 Umsetzungsstand

| Teilpaket | Stand |
|---|---|
| **T1 = ZEIT-A (Kern) + ZEIT-C (Kern)** | `server/lib/betriebszeit.mjs` (`betriebstag`, `wanduhr`, `montagDerWoche`, Positivliste `zoneErlaubt`, fail-closed); `heuteBerlin` als Alias; `heute()` der Planrechnung = Berliner Kalendertag in Browser und Server (Z02, mit Z04–Z06, Z14–Z16, Z56); `stempelVorgang` ohne Gerätetag (Z01); Modulansicht (Z18); `ankerMontag` (P3). Tests `pruefungen/betriebstag.test.js` (DST 2026-03-29/2026-10-25, Mitternacht, Nachtdienste, Prozesszonen UTC/Los Angeles/Auckland/Kiritimati). Keine Datenwirkung, keine Migration. |
| ZEIT-A Rest | `zeitpunktAusWanduhr` (Frühjahrslücke, Z22), `zoneZum` (mit ZEIT-B), `uhrzeitBerlin`/`berlinZeitpunkt`/`laufenderTag` als Aliase. |
| ZEIT-C Rest | Teilweise erledigt mit WP-ZEIT C/E-Rest (2026-11-22, § 13.2): Anzeigen Z13, Z16 `wann`, Z17 Protokolltexte (Aktionsdateien) und `seit` in `leerbetrieb.mjs`. Offen: Z17 in `src/App.jsx` (Konfliktzone), Z19 `src/pruefung.jsx` (Selbsttest, byte-genau festgelegt), Hinweise `monotonMs`/`letzterKontaktAm` erfassen, Playwright-Zonenprojekte (T-E2E-TZ). |
| ZEIT-B | offen — Zeitmodell 2, `eingegangenAm` immer, Zonenverlauf (E2), Schalter `CENTRIC_ZEITMODELL`, Rücksprungsperre. |
| ZEIT-D | offen — Plausibilitätsgründe (E3–E5, E8), Informationstexte Beschäftigte/Betriebsrat (E5). |
| ZEIT-E | **Z47 Zuschläge Zeitumstellung (E6) umgesetzt** (PR #303, `RECHEN_STAND` 3, § 10.1). Z57 Protokollzeiten und die Reste von Z56 (UTC-Tage in `rechte.mjs`, `bestaetigungen.mjs`, `provisionierung.mjs`, `leerbetrieb.mjs`) mit WP-ZEIT C/E-Rest (§ 13.2). Offen: ICS-Zone, Auskunftserläuterung. Z56 war mit T1 nicht ganz erledigt: `provisionierung.mjs` und die Schreibwege der Schichtverantwortung rechneten weiter mit dem UTC-Tag. |
| ZEIT-F / ZEIT-G | ZEIT-F teilweise (2026-11-24, Branch `acc45/zeit/zeit-f-zonenprojekte`, § 13.3): Playwright-Zonenprojekte `tz-utc`, `tz-newyork`, `tz-tokyo`, `tz-pagopago` (T-E2E-TZ, Teil) und Prozesszonen-Lauf `pruefung:zeit-f-zonen` (T-SRV-TZ, Teil). ZEIT-F Rest (Branch `acc45/zeit/zeit-f-rest`, § 13.3 „ZEIT-F Rest“): Abnahme B (Stempeluhr, B7) in fremden Zonen, Serverprozess mit verschobener Serveruhr (Mitternacht, beide Uhrsprünge, Abschluss, `seit`), Bestandsaufnahme der Matrix § 9. Offen: T-RB-1 (blockiert durch ZEIT-B Schritte 3/4), Matrixzeilen mit Zeitmodell 2, ZEIT-D oder Zonenwechsel; ZEIT-G Reviews. |

### Hinweise aus dem Review von T1 (2026-11-14)

- **Intl-Voraussetzung:** `heute()` (`betriebszeit.mjs`) braucht `Intl.DateTimeFormat` mit Zeitzonenunterstützung. Fehlt sie, wirft die Funktion einen Fehler; es gibt bewusst **keinen** Rückfall auf das Gerätedatum, weil der stille Rückfall genau den Fehler wieder einführen würde, den T1 behebt. Jeder unterstützte Browser (seit 2017) und die Server-Laufzeit erfüllen das. Vor einer Erweiterung des Browserumfangs ist das zu prüfen.
- **Leistung:** `heute()` rechnet bei jedem Aufruf `formatToParts` (der Formatierer ist gecacht). In heißen Schleifen (`plan.mjs` ~255/258) ist das nicht gemessen; bei Auffälligkeiten den Tageswert je Render einmal berechnen und weiterreichen.

### 13.2 Stand WP-ZEIT C/E-Rest (2026-11-22)

Umfang: Betriebstag (Europe/Berlin, E1/E7/E8) statt UTC-Tag oder Prozesszone in der Server-Fachlogik und in gespeicherten Zeittexten. Keine Änderung an Stempeln, `istAbdruck`, Freeze, Monatsabschluss und Zeitmodell. Nachweis: `pruefungen/zeit-c-e-rest-betriebstag.test.js` (Uhren 2026-03-29, 2026-10-25, 2026-11-22 jeweils 00:30 Berlin; Prozesszonen UTC, Pacific/Kiritimati, America/Los_Angeles).

- **P2 (rechtenah):** `eigeneEinheit`, `imEigenenBereich` und `einheitZusammen` (`rechte.mjs`) nehmen `heuteBerlin()`. Vorher galt beim Schreiben in der Stunde nach Mitternacht der Bereich von D−1, beim Lesen (`schichtSichtKontext`) der von D.
- **P3 UTC-Tage:** `leitungsperson` (`eintritt`, `zugehoerigkeit.ab`), `baueLeerenBetrieb` (`seit`), Notruf ohne Datum, Austritt-Filter (`leitungFuerBestaetigung`, `schutzKonfliktMitteilungen`), Tagesbremse der Bestätigungen (Tag der gespeicherten `zeit` jetzt als Berliner Kalendertag).
- **Z57:** Alle gespeicherten oder angezeigten Zeittexte mit `toLocaleString("de-DE")` oder `toLocaleTimeString("de-DE")` in den Server-Modulen und in den Aktionsdateien der Oberfläche (`stempelpuffer`, `korrekturen`, `notrufe`, `einladungen`, `src/app/aktionen/*`, `aushang`, `zustellung`, Lohnausgabe-Kopf) nennen `timeZone: "Europe/Berlin"`. Das Textformat bleibt gleich. Alte gespeicherte Texte bleiben unverändert (keine Migration).
- **„gestern“:** `daten.mjs` (Offline-Ende klemmen) bildet den Vortag als `tagePlus(heuteBerlin(jetzt0), -1)`.
- **Kein Fehler, nicht geändert:** `rechte.mjs` Zeile `istTag` (Formprüfung, kein „heute“).
- **Offen:** `src/ansichten/mobil.jsx` (Zeile 728, Uhrzeit nachgetragener Stempel) und `src/ansichten/speicherlage.jsx` (Zeile 309): V4-3b-Pins (byte-genau, `pruefungen/v4-3b-telefonschale.test.js`, `pruefungen/v4-3b-speicherlage.test.js`) verbieten die Änderung; Z17 in `src/App.jsx` (Konfliktzone, nicht angefasst); `src/pruefung.jsx` und Beispieldaten in `src/lib/fachlogik.js` (Spiegel zu `pruefung.jsx`, Erstellungszeit der Demo-Anträge); Zone des Containers (`TZ`) ist ein eigener Betriebspunkt und bleibt unverändert.

### 13.3 Stand ZEIT-F Zonenprojekte (2026-11-24)

Umfang: nur Tests, keine Änderung an Zeitlogik in `server/` oder `src/`, an `.github/workflows/` oder `deploy/*`.

- **T-E2E-TZ (Teil):** `e2e/zonen.mjs` und `playwright.config.mjs`: vier Projekte mit festgelegter Browser-Zeitzone (`tz-utc` UTC, `tz-newyork` America/New_York, `tz-tokyo` Asia/Tokyo, `tz-pagopago` Pacific/Pago_Pago), Telefon 390x844. Sie fahren nur `e2e/zeit-f-zonen.spec.mjs`; die acht Viewport-Projekte lassen diese Spec aus. `npm run e2e` (CI-Job `browser-abnahme`) fährt die Zonenprojekte ohne Workflow-Änderung mit; einzeln: `npx playwright test --project=tz-tokyo`.
  - **Z1:** Stempel am Berliner Tag über den Server; in jeder Zone zeigt „Heute“ dieses Datum und „Ausstempeln“, nie „Offener Dienst von gestern“. Pago Pago ist die einzige Zone, in der der Gerätetag am festen Abnahmezeitpunkt (10:00 Berlin) auf dem Vortag liegt (Vorbedingung im Test geprüft).
  - **Z2:** `page.clock` stellt die Browseruhr auf 23:58 und 00:02 Berlin; „Heute“ wechselt das Datum genau um Mitternacht Berlin (New York/UTC/Pago Pago um 00:02 noch Vortag, Tokio um 23:58 schon Folgetag). Nur lesend; die Serveruhr bleibt auf der Zeitbasis. `page.clock` nur in diesem Test (QS-ZEITABHAENGIGKEIT.md: sonst Versatz); die Abweichung zwischen Zeitbasis-Init-Skript und `page.clock` wird gemessen und ausgeglichen.
  - Ohne Browser: `pruefungen/zeit-f-zonenprojekte.test.js` (in `pruefung:e2e-flaechen`): Verdrahtung der Projekte, und dass die Zonen Gerätetag und Betriebstag an den geprüften Zeitpunkten wirklich trennen.
- **T-SRV-TZ (Teil):** `pruefungen/zeit-f-zonen.mjs` (`npm run pruefung:zeit-f-zonen`, verkettet in `pruefung:zeit-tagesformeln`) startet sechs Betriebstag-Prüfdateien (195 Fälle: `betriebstag`, `zeit-c-e-rest-betriebstag`, `p212-kalendertag`, `p212-client-kalendertag`, `serverdatum`, `qs-b8-zeitbasis`) je Zone in einem eigenen Prozess mit `TZ` (Europe/Berlin, Pacific/Kiritimati, Pacific/Pago_Pago; UTC läuft im CI-Normallauf). Erfasst auch Werte, die beim Laden eines Moduls aus der Prozesszone entstehen. Laufzeit in der CI 12 s für drei Zonen (Job `pruefen`, Lauf auf `7f2b9225`; lokal unter Windows 115 s).
- **Laufzeit Browser:** 8 Tests (4 Zonen × Z1/Z2), in der CI 19 s Testzeit (2 Arbeiter, also rund 10 s Wanduhr) im Job `browser-abnahme`, alle grün (Lauf auf `7f2b9225`); lokal 62 s inklusive Bau und Aufbau. Keine Workflow-Änderung und keine Betreiberentscheidung nötig.
- **Nachweis Mutation:** `heute()` (`server/lib/engine/zeit.mjs`) auf den Gerätetag gestellt, nur im Browserbau (`E2E_DIST`): 5 von 8 rot — Z2 in allen vier Zonen, Z1 in Pago Pago; Z1 in UTC/New York/Tokio bleibt grün (dort kein Tagesunterschied um 10:00 Berlin, erwartet). Dieselbe Mutation im Server: `pruefung:zeit-f-zonen` rot in allen drei Zonen (23 Fälle). Konfigurationstest rot ohne `testIgnore` und mit Pacific/Honolulu statt Pago Pago (Spielraum unter zwei Stunden).
- **Befund:** kein zonenabhängiges Verhalten gefunden. 17 Zeit-Prüfdateien (423 Fälle) grün unter TZ=UTC, Pacific/Kiritimati, Pacific/Pago_Pago, America/Los_Angeles und Europe/Berlin. Die Begrüßung über „Heute“ (`new Date().getHours()`, `src/ansichten/mobil.jsx`, `tagesstart.jsx`) folgt der Uhrzeit des Geräts; das ist keine Betriebstag-Aussage und bleibt unverändert (Hinweis, kein Befund).
- **Offen (ZEIT-F Rest):** B7 und die Stempeluhr-Tests der Abnahme B zusätzlich in fremden Zonen (§ 9.3; B7 schreibt, braucht eigenen Raum je Zone); Mitternacht mit verstellter SERVERuhr (eigener Testserver mit anderem Versatz); Abschluss und Qualifikationsgültigkeit (Z56) im Serverlauf (HTTP) statt nur in den Prüfdateien; T-RB-1; übrige Restmatrix § 9.

**Offene Punkte nach #510** (Review Opus zu PR #510, Kopf 0378e93a: FREIGABE; alle Hinweise niedrig, nicht blockierend; kein Statuswechsel, `reviewt` bleibt wie im SSOT):

- **H1 (Z1 fast tautologisch):** `e2e/zeit-f-zonen.spec.mjs` (Z1) trennt Gerätetag und Betriebstag bei 10:00 Berlin nur in Pago Pago; in `tz-utc`, `tz-newyork` und `tz-tokyo` ist der Gerätetag dort gleich dem Betriebstag. Echte Gegenproben sind Z1 in Pago Pago und Z2 in allen Zonen.
- **H2 (Mutationsnachweis der getrennten Prozesse):** Die Mutation `heute()` auf Gerätetag wird auch unter `TZ=Europe/Berlin` und im normalen UTC-Lauf rot, weil die Prüfdateien die Zone intern setzen. Der Zusatznutzen je Prozesszone in `pruefungen/zeit-f-zonen.mjs` (Werte, die beim Laden eines Moduls entstehen) ist plausibel, aber durch keine Mutation belegt.
- **H3 (Begrüßung):** `new Date().getHours()` in `src/ansichten/mobil.jsx` und `src/ansichten/tagesstart.jsx` nutzt die Geräteuhr. Keine Betriebstagsaussage, kosmetisch, nicht geändert.
- **H5 (echte Uhr):** Mit echter Uhr (Staging-Gate, Versatz 0) überspringt Z1 die Pago-Pago-Vorbedingung. Z1 und Z2 können scheitern, wenn Testtag und Tag der Oberfläche die Berliner Mitternacht überspannen. In der CI gilt eine feste Zeitbasis; dort ohne Wirkung.
- **H4 (erledigt):** Der veraltete Kommentar in `e2e/abnahme-b-ablaeufe.spec.mjs` (Stempeluhr, „Der Browser rechnet heute in seiner Ortszeit“) ist korrigiert (nur Text).
- **Weiter offen (technisch, ohne Betreiberentscheidung):** B7 und die Stempeltests der Abnahme B auch in Fremdzonen (B7 schreibt Daten: je Zone eigener Raum); Mitternacht bei verschobener Serveruhr (eigener Testserver mit anderem Versatz); Abschluss und Z56 im HTTP-Serverlauf; T-RB-1; Rest der Matrix § 9. → bearbeitet in „ZEIT-F Rest“ unten.

**ZEIT-F Rest (2026-11-24, Branch `acc45/zeit/zeit-f-rest`).** Umfang: nur Tests und Dokumentation. Keine Änderung an `server/`, `src/`, `.github/workflows/`, `deploy/*`, Registry oder Schaltern.

- **(1) Abnahme B in fremder Zone** (`e2e/zeit-f-abnahme-b-zonen.spec.mjs`, nur in den Zonenprojekten; `ZONEN_SPEC` in `e2e/zonen.mjs` deckt jetzt beide Zonen-Specs, die acht Viewport-Projekte lassen beide aus):
  - **ZS** Stempeluhr der Abnahme B (Beschäftigte mit Dienst am Berliner Tag, nicht gestempelt): „Heute“ zeigt den Betriebstag und „Einstempeln“, kein „Ausstempeln“ — in allen vier Zonen. Ohne axe (zonenunabhängig, läuft an den acht Viewports; die Ausnahmeliste kennt nur Viewport-Namen).
  - **ZB7** B7 „Stempeln ohne Netz“ nur in `tz-pagopago` (`B7_ZONENPROJEKT`): offline einstempeln → vorläufig, nichts auf dem Server; Netz zurück → genau ein Stempel am Berliner Tag und keiner am Gerätetag; Netzwechsel und Neuladen → weiterhin einer; „Ausstempeln“ und Ende am selben Stempel. Eigene Beschäftigte `b7-zone` (`e2e/umgebung.mjs` `ZONEN_ZUGAENGE`, Demo-Index 4) im Raum des Arbeiters: B7 schreibt nur auf diesen Stempel; ein eigener Raum je Zone ist damit nicht nötig.
  - **Wie viele Zusatzläufe:** 4 × ZS + 1 × ZB7. B7 in UTC, New York und Tokio wäre am festen Abnahmezeitpunkt (10:00 Berlin) derselbe Ablauf wie im Viewport-Projekt 390x844 (Gerätetag = Betriebstag, vgl. H1); dort übersprungen. Den Tageswechsel mit stempelndem Server deckt (2) ab.
  - **Laufzeit:** CI (Lauf 45375789676 auf `5dc6807a`, Job `browser-abnahme`): ZS 2,1–2,3 s je Zone, ZB7 4,7 s, zusammen 13,5 s Testzeit (2 Arbeiter, rund 7 s Wanduhr); Job gesamt 9:01 min (Vergleich `202b412b`: 11:14 min, Streuung größer als der Zusatz). Lokal (Windows) ZS 5–11 s, ZB7 14 s.
- **(2)+(3) Serverprozess mit verschobener Serveruhr** (`pruefungen/zeit-f-serveruhr.test.js`, `npm run pruefung:zeit-f-serveruhr`, verkettet in `pruefung:zeit-tagesformeln`, damit ohne Workflow-Änderung im CI-Job `pruefen`): `server.mjs` als eigener Prozess (Wegwerfablage, synthetische Personen), Prozesszone `TZ` = UTC, Pacific/Kiritimati (UTC+14), Etc/GMT+12 (UTC−12); Uhr über `e2e/uhr-vorlauf.mjs`; je Abschnitt Neustart auf derselben Ablage mit anderem Versatz, Anfragen über HTTP.
  - M: Beginn 23:58 Sa 14.11., Ende 00:01 So 15.11. Berlin → Schichttag 14.11., `endeDatum` 15.11.; Beginn 00:01 → 15.11. (T-MN-1/2).
  - F: 29.03.2026 Beginn 01:58 MEZ, Ende 03:01 MESZ → Wanduhr 01:58/03:01, kein `ZEITUMSTELLUNG` (T-DST-F1).
  - H: 25.10.2026 Beginn 02:58 MESZ, Ende 02:01 MEZ → Schichttag 25.10., Prüffall `ZEITUMSTELLUNG` (T-DST-H2).
  - A: 23:59 am 30.11. Berlin → November nicht abschließbar (422), leerer Betrieb `seit` 30.11.; 00:01 am 01.12. Berlin → November schließt (200), Dezember nicht (422), `seit` 01.12. In Kiritimati ist um 23:59 Berlin schon der 01.12., in UTC und Etc/GMT+12 um 00:01 Berlin noch der 30.11.
  - Z56 im engeren Sinn ist über HTTP nicht vollständig erreichbar: Eintritt der Leitungsperson (`provisionierung.mjs`) entsteht nur über die Selbstregistrierung (Konto), die Qualifikationsgültigkeit (`engine/plan.mjs`) hat keinen eigenen Serverweg mit sichtbarem Tageswert. Beide bleiben in den Prüfdateien je Prozesszone (`zeit-c-e-rest-betriebstag.test.js` in `pruefung:zeit-f-zonen`). Im HTTP-Lauf stehen stellvertretend Abschluss und `seit` (§ 13.2 P3).
  - Laufzeit: CI 11 s für drei Zonen (13 Tests, Job `pruefen`, Lauf 45375789676; Schritt „WP-ZEIT, Berlin-Tagesformeln“ 45 s statt 21 s auf `202b412b`); lokal (Windows) 47 s.
- **(4) T-RB-1: blockiert.** Der Plan (`ZEIT-B-STUFE1-PLAN.md` § 4 Schritt 5, § 5 Zeile 5, § 10 N1) verlangt einen Bestand mit Modell-2-Stempeln, den nur der Schreiber aus Schritt 4 erzeugt, und läuft (a) gegen das als `vorherig` gelistete Bild ≥ Schritt 4, (b) gegen `517993ca` nur als Lückenszenario. Schritt 3 (Fail-closed-Wächter) und Schritt 4 (Schreiber) sind nicht gemergt. Ein von Hand gebauter Modell-2-Datensatz wäre eine Erfindung des Formats vor dem Review von Schritt 4. Darum hier kein T-RB-1-Teil. Abhängigkeit: Schritt 5 nach Schritt 4.
- **(6) Kommentar** in `e2e/abnahme-b-ablaeufe.spec.mjs` (Block „Abläufe mit Schreibwirkung“, QS-6) korrigiert: „heute“ kommt seit ZEIT-C aus Serverlogik und Zeitbasis (`server/lib/engine/zeit.mjs` `heute()`); der Berliner Pin bleibt (§ 9.3). Nur Text; `pruefungen/zeit-f-zonenprojekte.test.js` prüft Pin und Text.
- **Nachweis Mutation:**
  - Browser (`E2E_DIST` mit gebautem Frontend, `heute()` auf Gerätetag, Server unverändert): 7 von 13 ausgeführten Zonentests rot — ZS und ZB7 in Pago Pago (ZB7 an „Ausstempeln nach dem Neuladen“: Stempel am Berliner Tag, Stempeluhr sucht am Gerätetag), Z1/Z2 wie in #510. ZS in UTC, New York, Tokio grün (dort kein Tagesunterschied, erwartet).
  - Serverprozess: `betriebstag()` auf Prozesstag → 8 von 12 rot (M und A in allen drei Zonen, F und H in Etc/GMT+12). Nur der Abschluss mit Prozesstag (`daten.mjs`, Aufruf von `abschliessen`) → A rot in allen drei Zonen (UTC/Etc/GMT+12 „nach“, Kiritimati „vor“ Monatsende). Nur `seit` als UTC-Tag (`leerbetrieb.mjs`) → A rot in allen drei Zonen. Damit ist auch H2 aus #510 für den Serverprozess belegt: Die Mutation wirkt je Prozesszone verschieden (F/H nur in UTC−12).
  - Verdrahtung: `pruefungen/zeit-f-zonenprojekte.test.js` rot mit dem alten Kommentar (vor der Korrektur), sonst grün.
- **Befund:** kein zonenabhängiges Verhalten in `server/` oder `src/` gefunden. Die Karte „Nachtdienst von gestern ohne Einstempeln“ für `stempeluhr-ein` ist planbasiert (Demo-Plan: Nachtdienst am Vortag) und in jeder Zone gleich — kein Befund.

**Bestandsaufnahme Matrix § 9 (Stand 2026-11-24).** „Belegt“ = Test mit dem beschriebenen Fall vorhanden (Datei genannt); „teilweise“ = verwandter Fall belegt, nicht der volle Fall der Zeile; „offen“ mit Grund. Zeilen mit Zeitmodell-2-Feldern (`zeitX`, Kalendertage, `zeitzonenVersion`, `plaus`) hängen an ZEIT-B Schritt 4 bzw. ZEIT-D; Zonenwechsel (T-ZW, T-HIST) ist nach E1 nicht Teil von Release 1 (Plan § 2.4, § 9).

| Kennung | Stand | Beleg / Grund |
|---|---|---|
| T-DST-F1 | belegt | `zeit-f-serveruhr.test.js` F (HTTP, 3 Prozesszonen), `zeit-b-handler.test.js`; verwandt `serverdatum.test.js` (Frühjahr 01:30–03:10 mit Pause) |
| T-DST-F2 | belegt | `zeit-matrix-schliessen.test.js` (Stempel über `daten()` mit fester Serveruhr: Schichttag 28.03., `endeDatum` 29.03., Ist 7 h gemessen; Zuschläge: Nachtfenster 22–06 = 7 h, Sa 2 h, So 5 h); verwandt `betriebstag.test.js`, `regelwerk.test.js` |
| T-DST-F3 | offen | Korrektur „02:30“ in der Lücke: Auflösung nicht festgeschrieben (Z22 [A], § 10.1 „Offen“) |
| T-DST-H1 | belegt | `zeit-e-zuschlaege-dst.test.js` (Sonntag 7 h, Z47) |
| T-DST-H2 | belegt | `serverdatum.test.js` (Herbst 02:30/02:20), `zeit-f-serveruhr.test.js` H (HTTP) |
| T-MN-1 | belegt | `betriebstag.test.js`, `zeit-b-handler.test.js`, `zeit-f-serveruhr.test.js` M |
| T-MN-2 | belegt (Modell 1) | `serverdatum.test.js` (Nachtdienst, `endeDatum`), `zeit-f-serveruhr.test.js` M; `endeKalendertag` offen (Schritt 4) |
| T-GZ-UTC/-NY/-TYO/-KIR | belegt | VC: `betriebstag.test.js`; PW: `e2e/zeit-f-zonen.spec.mjs`, `e2e/zeit-f-abnahme-b-zonen.spec.mjs` (UTC, New York, Tokio, Pago Pago; Kiritimati nur VC) |
| T-UHR-P1/-M1/-T1 | belegt (online) | `zeit-matrix-schliessen.test.js` (Gerätedatum einer Uhr +1 h, −1 h, +1 Tag, jeweils mittags, um 22:30/23:30 und 00:30/01:30 Berlin, Toleranz `GERAETE_TOLERANZ_MS` = 2 min an der Serverzeit (Grenzfälle 23:58:00/23:57:59 und 00:01:59/00:02:00), je Umstellungstag ein Fall (Frühjahr 03:30 MESZ mit +1 Tag; Herbst 02:30 MEZ in der doppelten Stunde, dort ist die Uhrzeit mehrdeutig und eindeutig nur `startAm`: keine volle Abdeckung der Umstellungsnacht für P1/M1): Tag und Uhrzeit vom Server, Markierung genau bei Tagesabweichung, nie eine Absage); verwandt `serverdatum.test.js` |
| T-UHR-O1 | teilweise (Modell 1) | `offline-stempeln.test.js` (Uhr ±1 h, `GERAETEZEIT_ABWEICHEND`); Grund für „nicht geschlossen“: es gibt keinen Offline-Versatz-Code der Gerätezeit: `quelle: geraet_berichtigt` und `ZUKUNFT` fehlen im Code; `VERSATZ` existiert nur als Prüfcode der Schichtzuordnung (`schichtzuordnung.mjs`, `MODELL_VERKUERZT_VERSATZ`), nicht als Uhrversatz; die Zeitcodes entstehen mit Schritt 4 bzw. ZEIT-D. Ein Test dafür wäre eine erfundene Abdeckung |
| T-OFF-3T | teilweise | `offline-stempeln.test.js` (Flugmodus, > 48 h, Nachtdienst offline), B7 im Browser; Grund für „nicht geschlossen“: `eingegangenAm` (nur in `zeitmodell.mjs` als Lesefeld, nie geschrieben) und `SEHR_ALT` fehlen im Schreibweg (Schritt 4); die Matrixzeile verlangt beide |
| T-OFF-KONTAKT / T-OFF-SPRUNG | offen | `VOR_KONTAKT`/`UHRSPRUNG` gibt es noch nicht (ZEIT-D) |
| T-IDEM-1 | belegt | `offline-stempeln.test.js` (Idempotenz, zwei Reiter), `abnahme-b-wiederholung.test.js` K1 |
| T-IDEM-2 | offen | Zonenwechsel nicht in Release 1 (E1) |
| T-ABS-1 | teilweise | Abschlusssperre und `abgewiesen` in `monatsabschluss-*.test.js`; Grund für „nicht geschlossen“: `abgewiesen` trägt keine `zeitzonenVersion` (Feld entsteht mit Schritt 4; heute nur `zeitAm`/`ereignis`, `daten.mjs` `abgewiesenVermerken`) |
| T-ZS-1 | belegt | `zeit-e-zuschlaege-dst.test.js`, `zeit-b-altdaten.test.js` |
| T-EXP-1 | belegt | `zeit-b-altdaten.test.js` (Golden-Anker Teil A) |
| T-PAUSE-1 | belegt | `zeit-matrix-schliessen.test.js` (Nachtdienst 22–06 mit 30 min Pause; gespeichert werden nur die Minuten, nicht die Lage der Pause, geprüft ist also „Nachtdienst über Mitternacht mit Pause“, nicht eine Pause an der Mitternacht; `istZeitFuer` rechnet mit `dauerAm` (Wanduhr plus `uhrversatz`): gewöhnliche Nacht Ist 7,5 h, Frühjahrsnacht 6,5 h, Herbstnacht 8,5 h; Planpause ohne Angabe); verwandt `serverdatum.test.js`, `pausenerfassung.test.js` |
| T-INV-1..6, T-INV-7 | offen | brauchen Zeitmodell-2-Schreiber (Schritt 4) |
| T-ZW-1..5, T-HIST-1/2 | offen | Zonenwechsel/Verlauf nicht in Release 1 (E1, Plan § 2.4) |
| T-LEG-1, T-LEG-2 | belegt | `zeitmodell.test.js` (Schritt 2) |
| T-LEG-3 | offen | Schritt 4 |
| T-EXP-2 | offen | Zonenwechsel (E1) |
| T-RB-1 | **blockiert** | ZEIT-B Schritte 3/4 (siehe (4)) |
| T-RB-2 | offen | Schritt 3 (neu gefasst, Plan § 5) |
| T-PRIV-1 | offen | `plaus`/`zeitX` gibt es noch nicht (Schritt 4, ZEIT-D) |
| T-CL-1 | belegt | `betriebstag.test.js` |
| T-E2E-TZ | belegt | `e2e/zeit-f-zonen.spec.mjs` (#510), `e2e/zeit-f-abnahme-b-zonen.spec.mjs` (B7 nur Pago Pago, siehe (1)) |
| T-SRV-TZ | belegt | `pruefungen/zeit-f-zonen.mjs` (#510), `pruefungen/zeit-f-serveruhr.test.js` (Tage, Abschluss, `seit`); Qualifikationsgültigkeit nur in Prüfdateien |

**Matrix schließen (2026-11-24, Branch `acc45/zeit/matrix-teilweise`, nur Test und Doku).** Neue Datei `pruefungen/zeit-matrix-schliessen.test.js` (12 Tests, in `pruefung:zeit-e`; Handler `daten()` mit fester Serveruhr, keine freie Uhr). Geschlossen: T-DST-F2, T-UHR-P1/-M1/-T1, T-PAUSE-1. Läuft grün unter TZ=UTC, Pacific/Kiritimati, Pacific/Pago_Pago, Europe/Berlin, America/Los_Angeles. Mutationen (nur Wegwerfkopie, zurückgesetzt): `betriebstag()` auf Prozesstag rot (UTC 1, Kiritimati 6, Pago Pago 8 Fälle; Berlin grün, erwartet); Zuschlag-Rechenstand 2 rot; Nachtanteil ohne Umstellungsversatz rot; `uhrversatz` = 0 rot (4 Fälle); Gerätedatum-Regel auf „ungleich heute“ rot (Toleranz-Test); `uhrzeitBerlin` auf Prozesszeit rot (11 Fälle). Befund: kein zonen- oder uhrabhängiges Fehlverhalten gefunden — Reichweite nur die geprüften Pfade (Stempeln über `daten()`, `zuschlagTagAddieren`, `istZeitFuer`) und die fünf Prozesszonen UTC, Pacific/Kiritimati, Pacific/Pago_Pago, Europe/Berlin, America/Los_Angeles; keine Aussage über übrige Pfade. Hinweis zur Methode: unter Git Bash wird `TZ` nicht an Node weitergegeben (Node meldet Europe/Berlin); Zonenläufe daher aus PowerShell (`$env:TZ`). Nicht geschlossen und Grund: T-UHR-O1, T-OFF-3T, T-ABS-1 (Felder und Codes fehlen bis ZEIT-B Schritt 4/ZEIT-D, siehe Tabelle); T-RB-1 blockiert (Schritte 3/4).

**Offen nach ZEIT-F Rest:** T-RB-1/T-RB-3 (Schritt 5 nach Schritt 4), alle Zeilen „offen“ oben mit ihrem Grund, die „teilweise“-Zeilen T-UHR-O1, T-OFF-3T, T-ABS-1 (hängen an Schritt 4/ZEIT-D; T-DST-F2, T-UHR-P1/-M1/-T1, T-PAUSE-1 sind seit „Matrix schließen“ belegt), ZEIT-G Reviews. Keine Betreiberfrage: kein zonenabhängiger Befund, keine Workflow-Änderung nötig.

### 13.4 Stand 2026-12-12 (Zweig `fertig/zeit-1212`)

- **ZEIT-B (Stufe 1):** Schritte 1 bis 5 im Code (Plan § 11); Schalter `CENTRIC_ZEITMODELL` genau 2, Vorgabe aus.
- **ZEIT-D:** im Stempelweg hinter `CENTRIC_ZEIT_PLAUSIBILITAET` (Plan § 11.2), Vorgabe aus, nur an Stempeln mit Zeitmodell 2; Rest: Client-Hinweise (`monotonMs`, `letzterKontaktAm`), Anzeige für die Leitung, Informationstexte (E5), Beteiligung der Vertretung.
- **ZEIT-D Rest (Zweig `fertig/zeit3-1212`):** Client-Hinweise und Anzeige für die Leitung gebaut, nur mit beiden Schaltern. Offen: Informationstexte (E5), Beteiligung der Vertretung; vor dem Einschalten Fehlalarme `UHRSPRUNG` prüfen (monotone Uhr steht auf manchen Geräten im Ruhezustand); das zweite Paar des geteilten Dienstes wird nicht geprüft.
- **ZEIT-D Nachbesserung (Zweig `fertig/zeit4-1212`):** `UHRSPRUNG` nur noch in der Richtung, die der Ruhezustand nicht erklärt (§ 7.2; eine vorgestellte Uhr erkennt dieser Grund damit nicht mehr, `ZUKUNFT`/`VERSATZ` bleiben). Das zweite Paar des geteilten Dienstes wird geprüft (`abschnitt2.zeitStart.plaus`/`zeitEnde.plaus`, Marke am Abschnitt).
- **ZEIT-E Rest:** Auskunftserläuterung gebaut (`auskunft.mjs`); ICS-Zone (Z55) ohne Wirkung bei E1 und nicht gebaut.
- **Matrix:** T-OFF-KONTAKT und T-OFF-SPRUNG serverseitig belegt (`zeit-d-plausibilitaet-stempelweg.test.js`, Handler, Zeitmodell 2 mit Schalter); T-PRIV-1 belegt (derselbe Test, `plaus` nur für Person und Leitung); T-LEG-3, T-ABS-1 und T-INV-7 sind in `zeitmodell-schreiber.test.js` benannt. T-RB-1 (a) braucht das als `vorherig` gelistete Bild (`CENTRIC_RUECKSPRUNG_BILD`) und bleibt Betreiberschritt; T-ZW/T-HIST/T-EXP-2/T-IDEM-2 bleiben offen (Zonenwechsel nicht in Release 1, E1). ZEIT-G (Opus-Review) steht aus.

## 14. Informationstexte zur Plausibilitätsprüfung (E5, 13.12.2026)

Ersetzt keine rechtliche Freigabe und keine Beteiligung der Vertretung; der Schalter bleibt aus.

- **Beschäftigte:** `PLAUS_INFO_TEXT` in `src/lib/zeit-hinweise.js`, sichtbar beim Stempeln („Uhrprüfung beim Stempeln“), sobald der Server die Prüfung meldet.
- **Vertretung (Baustein, fachlich zu prüfen):**
  1. Gegenstand: technische Plausibilitätsprüfung der Gerätezeit beim Stempeln. Zweck ausschließlich Richtigkeit der erfassten Zeit.
  2. Daten am Stempel: Uhrzeit des Geräts; bei Auffälligkeit zusätzlich Grund (fester Code) und gemessene Abweichung. Der letzte Serverkontakt und die Dauer seitdem werden geprüft, nicht gespeichert. Keine Gerätekennung, keine Gerätezeitzone, kein Freitext; kein Standort durch diese Prüfung.
  3. Sicht: die Person selbst (auch in der Auskunft), Leitung und Planung. Schichtverantwortung und Betriebsrat sehen nur ihre eigenen Stempel.
  4. Ausgeschlossen: Verhaltens- oder Leistungskontrolle und jede Auswertung der Häufigkeit je Person.
  5. Folgen: Kein Stempel wird wegen der Zeit abgelehnt. In bestimmten Fällen ist die Zeit bis zur Bestätigung durch die Leitung unbestätigt; die Prüfung ist kein Vorwurf.
  6. Aufbewahrung wie der Stempel. Abschalten über den Betriebsschalter; bereits gespeicherte Angaben bleiben unverändert am Stempel.

