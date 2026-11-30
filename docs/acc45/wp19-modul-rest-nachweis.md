# WP-19 Modul-Rest (E1) — Belegte Lückentabelle und erster Schnitt

Stand: 2026-11-30 · Branch `acc45/module-rest` gegen `integration/release-v4` (R2), Nachtrag R2 posten (§2a, Branch `acc45/posten-berichtigung`).
Release-Kandidat R1 bleibt unverändert. Zeilenangaben `:NNN` ohne Dateiname beziehen sich auf `server/lib/branchenmodule.mjs` (Stand nach dem Nachtrag).
**Kein Modulstatus geändert:** Alle zwölf Module stehen weiter auf `geplant`, ohne `abnahme` (`server/lib/branchenmodule.mjs`).
Status und `abnahme { datum, nachweis }` setzt allein der Betreiber (G8, `pruefeModulStatus`, `:1153`).

## 1 Tabelle je Modul (fertig / teilweise / fehlt)

Spalten: Server = Daten, Rechte (Positivkatalog `server/lib/sicht.mjs`, `RECHTEMATRIX.md`), Berechnung; UI = Moduloberfläche
`src/module/<modul>.jsx` (Einhängepunkt `src/module/index.js`); AUI = `ausnahmeUi` in der Registry; BS = Berichtigungsschema
(`berichtigungsWerte`); E2E = Browser-Ablauf; Entwurf = Abnahme-Entwurf (Vorlage ohne Datum/Nachweis).

| Modul | Server | UI | AUI | BS | E2E | Entwurf |
|---|---|---|---|---|---|---|
| posten | fertig: `modul-posten.mjs` (757 Z.), sicht `:640,649`, RM `:81-82`, Schreibwache `modul-altwege.mjs`; Handler-Test `modul-b1`, `modul-posten-wechsel` | fertig `posten.jsx` | **fertig (R2)** `:185` (Kennung und Postenwechsel, §2a) | fertig `:144` (`bekannterPostenOderWechsel`: bekannte Kennung oder gültiger Wechsel aus bekannten Posten) | Bedienweg im Testserver (`wp19-modul-aktivierung.md` §3) | fehlt |
| wachbuch | fertig: `modul-wachbuch.mjs`, sicht `:656`, RM `:84`; Mitbestimmung, BewachV-Frist; Fachfreigabe FN-01/02 offen | fertig `wachbuch.jsx` | fertig `:190` | fertig `:191` (nur Löschung) | Bedienweg im Testserver (`wp19-modul-aktivierung.md` §3) | fehlt |
| objektbericht | teilweise: nur Ausgabe (`modul-objektbericht.mjs`, CSV, keine Daten, kein Ausnahmeweg nötig); abhängig von posten (`:197`); OB-1/3/4 Rechtsgrundlage offen | fertig `objektbericht.jsx` | n. a. (keine Datenfelder) | n. a. | Bedienweg im Testserver (`wp19-modul-aktivierung.md` §3) | fehlt |
| bereichsplan | fertig: `modul-bereichsplan.mjs` (517 Z.), sicht `:78,747`, RM `:83`, Archiv/Protokoll-Tests | fertig `bereichsplan.jsx` | **neu fertig** `:204` (nur Textwerte) | fertig `:205` (bekannter Bereich) | fehlt | fehlt |
| pflegequal | teilweise: `modul-pflegequal.mjs`, sicht `:763`, RM `:90`; Defekt M-PQ1 (Betreuungskraft zählt als Pflegekraft, Fachfrage Q2a) offen | fertig `pflegequal.jsx` | fertig `:210` | n. a. (nur Sachfeld) | fehlt | fehlt |
| bereitschaftsdienst | fertig/teilweise: `modul-bereitschaftsdienst.mjs`, sicht `:753-754`, RM `:85-86`; Fachfragen R3/R4 offen | fertig `bereitschaftsdienst.jsx` | fertig `:218` | fertig `:218` (nur Löschung) | fehlt | fehlt |
| geteilterdienst | fertig: `modul-geteilterdienst.mjs`, Feld der Dienstart (Bestand), Schreibwache `modul-altwege.mjs`; keine Datenfelder | fertig `geteilterdienst.jsx` | n. a. | n. a. | fehlt | fehlt |
| funktionsdienst | fertig: `modul-funktionsdienst.mjs`, sicht `:757-758`, RM `:87-88` | fertig `funktionsdienst.jsx` | fertig `:236` | fertig `:236` | fehlt | fehlt |
| rotation | fertig: `modul-rotation.mjs`, sicht `:761`, RM `:89` | fertig `rotation.jsx` | fertig `:242` | fertig `:243` (nur Löschung) | fehlt | fehlt |
| anlagen | fertig: `modul-anlagen.mjs`, Betriebsmittel Art „anlage“ (Bestand), Schreibwache; keine Datenfelder | fertig `anlagen.jsx` | n. a. | n. a. | Bedienweg im Testserver (`wp19-modul-aktivierung.md` §3) | fehlt |
| maschinenqual | fertig: `modul-maschinenqual.mjs`, bestehende Kompetenzen; abhängig von anlagen (`:252`) | fertig `maschinenqual.jsx` | n. a. | n. a. | Bedienweg im Testserver (`wp19-modul-aktivierung.md` §3) | fehlt |
| kontimodelle | fertig: `modul-kontimodelle.mjs` (Rechnung; Assistent über `pattern.edit`), keine Daten | fertig `kontimodelle.jsx` | n. a. | n. a. | fehlt | fehlt |

Belege der Spalten E2E und Entwurf (Stand vor acc45/module-e2e; Nachtrag siehe `wp19-modul-aktivierung.md`): `e2e/` enthielt keine Moduloberflächen-Spezifikation; `e2e/v4-3b-branchenmodule-form.spec.mjs`
liest nur die Verwaltungsansicht „Branchenmodule“ (`:7-9`: Moduloberflächen erscheinen nur mit eingeschaltetem Modul, Registry steht auf
`geplant`). Ein Abnahme-Entwurfsmuster gibt es im Repository nicht (Suche nach „Abnahme-Entwurf/-Vorlage“ ohne Treffer);
`docs/acc45/WP-19-MODULABNAHME.md` ist die erzeugte Rollen-/Prüfmodus-Matrix, keine Vorlage für `abnahme`.

## 2 Technische Lücke ausnahmeUi: bereichsplan geschlossen, posten mit R2 geschlossen (§2a)

Mit allen zwölf Modulen im Prüfmodus (`status: "vorlaeufig"` plus `abnahme`, nur Testkopie) meldete `pruefeModulStatus` genau zwei
Blocker: `posten` und `bereichsplan` haben Datenfelder, aber kein `ausnahmeUi` (heute `:1169`). Der Ausnahmeweg Art. 16/17/18 selbst ist
vorhanden (generische Karte `src/module/kern.jsx` `AusnahmewegKarte`, Schreibweg `modulschreibwege.mjs`, Wertschemata).

**bereichsplan (behoben):** `ausnahmeUi: true` (`:204`). Die Werte von `bereichsPlan` sind Text (Bereichskennung); Karte, Server und
Wertschema (`bekannterBereich`) decken Löschung und Berichtigung ab. Beleg: `pruefungen/modul-ausnahmeui-posten-bereichsplan.test.js`
(läuft in der CI über `npm run pruefung:modulabnahme`): A Registry, B Oberfläche, C Server bei ausgeschaltetem Modul, D Server bei
wirkendem Modul (Prüfmodus, Testkopie): nur Löschung, Protokoll ohne Personenbezug, andere Rollen wirkungslos; Mutation ohne das Merkmal
wird abgewiesen.

**posten (Stand vor R2 — inzwischen behoben, siehe §2a):** Ein `postenPlan`-Wert kann eine Liste von Abschnitten sein
(`[{posten},{ab,posten}]`, `postenAbschnitte`, `server/lib/modul-posten.mjs`). `eintraegeListe` (`src/module/ausnahmeweg.js`) zeigt
solche Einträge mit `berichtigbar: false`, die Karte bietet nur Löschen; der Server weist eine Berichtigung Liste→Liste ab (`bekannterPosten`
nimmt nur Text, „nicht zulässig“). Nach `wp19-0-nachweis.md` §12.2 muss ein Modul mit Personenfeldern aus Objekten seine Oberfläche
ergänzen, bevor es `ausnahmeUi` setzt; deshalb bleibt `posten` ohne das Merkmal und `pruefeModulStatus` meldet im Prüfmodus weiterhin den
Blocker `posten` (Test E hält das als bekannten Zustand fest; eine künftige Lösung muss ihn bewusst ändern). `objektbericht` hat keine
Datenfelder und wird nicht selbst gemeldet, kann aber ohne wirkendes `posten` nicht wirken (`abhaengigVon`, `modulAktiv`).
Betreiberentscheidung 2026-11-30: Option (a) — Wertschema und Karte für Abschnittslisten, keine pauschale Löschlösung (§2a).

Beobachtung (kein Fehler, dokumentiert): Wird das Sachfeld `objekte` gelöscht, bleiben Zuordnungen in `postenPlan` auf dessen Posten
bestehen und sind eigens über den Ausnahmeweg löschbar; es wird nichts still mitgelöscht.

**Wirkung des Merkmals (C1, C2, ehrlich):**

- C2: `ausnahmeUi` ist nicht nur ein Kennzeichen. Es schaltet `loeschwegAktiv` frei (`modulschreibwege.mjs` `:324`): die Leitung darf dann
  auch bei einem NICHT ausgeschalteten Modul Daten über den Ausnahmeweg löschen (nur Löschen, protokolliert). Für `bereichsplan`: ein
  Modul mit Status `geplant` und gespeichertem `an: true` (nur über Wiederherstellen erreichbar, das Einschalten ist gesperrt, `:798`)
  lässt damit schon heute Löschungen der Leitung über den Ausnahmeweg zu. Das gilt ebenso für alle Module, die das Merkmal bereits trugen.
- C1: Ist eine Ausnahmeangabe für das eigene Modul gesetzt, entfällt die Bekannt-Prüfung (Waisenschutz) von `postenZusammen` und
  `bereichsplanZusammen` (`rechte.mjs` `:1712`, `:1719`; für posten über `postenAusnahmePruefungen`); so lässt sich z. B. `objekte` löschen, auch
  wenn `postenPlan` noch auf dessen Posten zeigt. Getestet und dokumentiert ist das nur für ein ausgeschaltetes Modul (Test C). Für `posten` ist
  der Löschweg bei wirkendem Modul seit R2 eröffnet; der Waisenschutz bleibt dort an (§2a). Für `bereichsplan` ist er es
  (nur Löschung der Leitung, protokolliert); die Entfernung der Bekannt-Prüfung gilt dann auch bei wirkendem Modul und ist dort nicht
  eigens getestet. Weitere Module mit dem Merkmal (`wachbuch`, `pflegequal`, `bereitschaftsdienst`, `funktionsdienst`, `rotation`) sind von
  `:1712/:1719` nicht betroffen, öffnen aber über C2 denselben Löschweg bei wirkendem Modul; er ist nicht Teil dieses Schnitts.

## 2a R2 posten: Berichtigung der Postenwechsel-Abschnittslisten (Option A, Betreiberentscheidung 2026-11-30)

Umgesetzt (Branch `acc45/posten-berichtigung`); Status bleibt `geplant`, keine `abnahme`. `pruefeModulStatus` meldet im Prüfmodus
(alle zwölf `vorlaeufig` mit Abnahme, nur Testkopie) keinen Blocker mehr; im echten Register wirkt weiter kein Modul.

| Teil | Umsetzung | Beleg |
|---|---|---|
| Wertschema | `bekannterPostenOderWechsel` (`:144`): bekannte Kennung, oder Liste in gültiger Form (`postenAbschnitte`: 2 bis 8 Abschnitte, erster nur `{ posten }`, jeder weitere genau `{ ab, posten }`, Zeiten in Reihenfolge, Folgeposten verschieden), deren Posten alle im gespeicherten Betrieb vorkommen | `modul-posten-berichtigung.test.js` R, S |
| Registry | `ausnahmeUi: true` (`:185`); Oberfläche und Server getestet, kein bloßes Merkmal | R, U, S, W |
| Oberfläche | `src/module/ausnahmeweg.js`: Textform `po1; 14:00 po2` (`postenWertText`/`postenWertAusText`, `modul-posten.mjs`); `eintraegeListe` zeigt den Wechsel in Textform und markiert ihn berichtigbar, wenn die Textform ihn eindeutig wiedergibt (sonst nur löschbar); `ausnahmeAngabe` liest den berichtigten Wert, prüft Form, Gleichheit (nach Bedeutung) und das Wertschema. Kennung→Liste und Liste→Kennung gehen. `kern.jsx` (Karte) unverändert | U |
| Rechteprüfung | unverändert fail-closed: Ausnahmeweg nur mit `org.edit` (Leitung; nach Rollenmodell auch die Altrolle Kundenrolle, die aber keinen Postenwechsel anlegen oder ändern darf, W3 — ihre Berichtigung auf eine Abschnittsliste wird abgewiesen); Planung, Schichtverantwortung, Beschäftigte, Betriebsrat ändern nichts; ohne Angabe bleibt das nur lesbare Feld gesperrt | S, W |
| Dienstprüfung | `postenAusnahmePruefungen` (`modul-posten.mjs`, aufgerufen aus `rechte.mjs` ohne eigene Modulabfrage, G10) schaltet für eine Berichtigung über den Ausnahmeweg PW-4 ein (`postenZusammen`, Option `dienst`): ein berichtigter Wechsel muss zum Dienst der Person an dem Tag passen (Zeitpunkte echt innerhalb, Tag mit Dienst). Mutationsprobe: ohne die Option ginge der Wechsel durch | S |
| Waisenschutz | Berichtigung: Wertschema prüft gegen den gespeicherten Betrieb; Objekte lassen sich in derselben Übermittlung nicht ändern (nur lesbar, für `objekte` gibt es kein Wertschema) — kein Verweis auf einen Posten, den es nicht gibt. Löschweg bei wirkendem Modul (C2, durch `ausnahmeUi` neu für `posten`): `postenZusammen` Option `waisen` bleibt an — ein Objekt mit eingeteilten Posten ist nur zusammen mit diesen Einteilungen löschbar. Bei ausgeschaltetem Modul bleibt der dokumentierte Stand (Objekt löschbar, Zuordnungen eigens; §2 Beobachtung) | S, W, `modul-ausnahmeui-posten-bereichsplan.test.js` D |
| Revisionsspur | kein stilles Überschreiben: Modulprotokoll `moduldaten-berichtigung` (Modul, Feld, Anzahl, Grund, Aktenzeichen, Wann/Wer — kein Schlüssel Person/Tag, weder alter noch neuer Wert) und Berichtigungsvermerk (gehashte Kennung); beim Wiederherstellen einer älteren Sicherung kommt die alte Abschnittsliste nicht zurück | S |
| Bei wirkendem Modul | Berichtigung nicht über den Ausnahmeweg (wie bei `bereichsplan`); dort gilt die gewöhnliche Bearbeitung (Leitung/Planung, PW-4) | W |

Grenzen (ehrlich): Die Eingabe der Karte zeigt Posten-Kennungen, keine Postennamen, und ist nicht vorbelegt (die Karte `kern.jsx`
ist über `pruefungen/fixtures/v4-radiusstufen-basis.json` gepinnt und wurde nicht geändert; der bisherige Wert steht in Textform in
der Zeile darüber). Ob ein Wechsel zum Dienst passt, prüft die Oberfläche nicht vorab, nur der Server (403 mit Grund). Kein Browser-E2E
(kein Modul wirkt).

## 3 Offen (Grund, nächster Schritt)

| Offen | Grund | Nächster Schritt |
|---|---|---|
| Status und `abnahme` je Modul | Betreiber setzt sie; Fachbefunde (M-PQ1, FN-01…05, FN-12…19, OB-1/3/4, R3/R4) | Betreiber nach `BETREIBERAUFGABEN.md`; Reihenfolge posten vor objektbericht, anlagen vor maschinenqual |
| Browser-E2E je Modul | Fünf Module über einen Wegwerf-Testserver mit Modulen `vorlaeufig` (nur dort, Lade-Haken und Testbau; in der Produktion weiter kein Prüfmodus): `e2e/branchenmodule-ablauf.spec.mjs`, `docs/acc45/wp19-modul-aktivierung.md` | bereichsplan, pflegequal, bereitschaftsdienst, geteilterdienst, funktionsdienst, rotation, kontimodelle im selben Testserver ergänzen |
| Abnahme-Entwurf | Kein Vorlagenmuster im Repository | Vorlage mit dem Betreiber abstimmen; erst dann ohne Datum/Nachweis anlegen |
| posten: Karte mit Postennamen und Vorbelegung | Karte `kern.jsx` ist gepinnt (Pin-Fixture `v4-radiusstufen-basis.json`); Eingabe heute als Kennungen in Textform (§2a) | Nur mit Pin-Nachführung durch den Betreiber (V4-3c); fachlich nicht nötig für die Berichtigung |
| Ausnahmeweg-Karte bei wirkendem Modul | Karte erscheint nur bei ausgeschaltetem Modul (`kern.jsx`, `nurLesen`); Löschung bei wirkendem Modul geht nur serverseitig (getestet) | Oberflächenänderung in `kern.jsx`, eigener Schnitt (V4-3c) |
