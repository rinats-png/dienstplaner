# WP-19 Modul-Rest (E1) — Belegte Lückentabelle und erster Schnitt

Stand: 2026-11-30 · Branch `acc45/module-rest` gegen `integration/release-v4` (R2). Release-Kandidat R1 bleibt unverändert.
**Kein Modulstatus geändert:** Alle zwölf Module stehen weiter auf `geplant`, ohne `abnahme` (`server/lib/branchenmodule.mjs`).
Status und `abnahme { datum, nachweis }` setzt allein der Betreiber (G8, `pruefeModulStatus`, `:1139`).

## 1 Tabelle je Modul (fertig / teilweise / fehlt)

Spalten: Server = Daten, Rechte (Positivkatalog `server/lib/sicht.mjs`, `RECHTEMATRIX.md`), Berechnung; UI = Moduloberfläche
`src/module/<modul>.jsx` (Einhängepunkt `src/module/index.js`); AUI = `ausnahmeUi` in der Registry; BS = Berichtigungsschema
(`berichtigungsWerte`); E2E = Browser-Ablauf; Entwurf = Abnahme-Entwurf (Vorlage ohne Datum/Nachweis).

| Modul | Server | UI | AUI | BS | E2E | Entwurf |
|---|---|---|---|---|---|---|
| posten | fertig: `modul-posten.mjs` (691 Z.), sicht `:640,649`, RM `:81-82`, Schreibwache `modul-altwege.mjs`; Handler-Test `modul-b1`, `modul-posten-wechsel` | fertig `posten.jsx` | **fehlt für Postenwechsel** (kein `ausnahmeUi`, siehe §2) | Text: `:171` (bekannter Posten); Abschnittsliste fehlt | fehlt | fehlt |
| wachbuch | fertig: `modul-wachbuch.mjs`, sicht `:656`, RM `:84`; Mitbestimmung, BewachV-Frist; Fachfreigabe FN-01/02 offen | fertig `wachbuch.jsx` | fertig `:176` | fertig `:177` (nur Löschung) | fehlt | fehlt |
| objektbericht | teilweise: nur Ausgabe (`modul-objektbericht.mjs`, CSV, keine Daten, kein Ausnahmeweg nötig); abhängig von posten (`:183`); OB-1/3/4 Rechtsgrundlage offen | fertig `objektbericht.jsx` | n. a. (keine Datenfelder) | n. a. | fehlt | fehlt |
| bereichsplan | fertig: `modul-bereichsplan.mjs` (517 Z.), sicht `:78,747`, RM `:83`, Archiv/Protokoll-Tests | fertig `bereichsplan.jsx` | **neu fertig** `:190` (nur Textwerte) | fertig `:191` (bekannter Bereich) | fehlt | fehlt |
| pflegequal | teilweise: `modul-pflegequal.mjs`, sicht `:763`, RM `:90`; Defekt M-PQ1 (Betreuungskraft zählt als Pflegekraft, Fachfrage Q2a) offen | fertig `pflegequal.jsx` | fertig `:196` | n. a. (nur Sachfeld) | fehlt | fehlt |
| bereitschaftsdienst | fertig/teilweise: `modul-bereitschaftsdienst.mjs`, sicht `:753-754`, RM `:85-86`; Fachfragen R3/R4 offen | fertig `bereitschaftsdienst.jsx` | fertig `:204` | fertig `:204` (nur Löschung) | fehlt | fehlt |
| geteilterdienst | fertig: `modul-geteilterdienst.mjs`, Feld der Dienstart (Bestand), Schreibwache `modul-altwege.mjs`; keine Datenfelder | fertig `geteilterdienst.jsx` | n. a. | n. a. | fehlt | fehlt |
| funktionsdienst | fertig: `modul-funktionsdienst.mjs`, sicht `:757-758`, RM `:87-88` | fertig `funktionsdienst.jsx` | fertig `:222` | fertig `:222` | fehlt | fehlt |
| rotation | fertig: `modul-rotation.mjs`, sicht `:761`, RM `:89` | fertig `rotation.jsx` | fertig `:228` | fertig `:229` (nur Löschung) | fehlt | fehlt |
| anlagen | fertig: `modul-anlagen.mjs`, Betriebsmittel Art „anlage“ (Bestand), Schreibwache; keine Datenfelder | fertig `anlagen.jsx` | n. a. | n. a. | fehlt | fehlt |
| maschinenqual | fertig: `modul-maschinenqual.mjs`, bestehende Kompetenzen; abhängig von anlagen (`:238`) | fertig `maschinenqual.jsx` | n. a. | n. a. | fehlt | fehlt |
| kontimodelle | fertig: `modul-kontimodelle.mjs` (Rechnung; Assistent über `pattern.edit`), keine Daten | fertig `kontimodelle.jsx` | n. a. | n. a. | fehlt | fehlt |

Belege der Spalten E2E und Entwurf: `e2e/` enthält keine Moduloberflächen-Spezifikation; `e2e/v4-3b-branchenmodule-form.spec.mjs`
liest nur die Verwaltungsansicht „Branchenmodule“ (`:7-9`: Moduloberflächen erscheinen nur mit eingeschaltetem Modul, Registry steht auf
`geplant`). Ein Abnahme-Entwurfsmuster gibt es im Repository nicht (Suche nach „Abnahme-Entwurf/-Vorlage“ ohne Treffer);
`docs/acc45/WP-19-MODULABNAHME.md` ist die erzeugte Rollen-/Prüfmodus-Matrix, keine Vorlage für `abnahme`.

## 2 Technische Lücke ausnahmeUi: bereichsplan geschlossen, posten bleibt Blocker

Mit allen zwölf Modulen im Prüfmodus (`status: "vorlaeufig"` plus `abnahme`, nur Testkopie) meldete `pruefeModulStatus` genau zwei
Blocker: `posten` und `bereichsplan` haben Datenfelder, aber kein `ausnahmeUi` (`:1155`). Der Ausnahmeweg Art. 16/17/18 selbst ist
vorhanden (generische Karte `src/module/kern.jsx` `AusnahmewegKarte`, Schreibweg `modulschreibwege.mjs`, Wertschemata).

**bereichsplan (behoben):** `ausnahmeUi: true` (`:190`). Die Werte von `bereichsPlan` sind Text (Bereichskennung); Karte, Server und
Wertschema (`bekannterBereich`) decken Löschung und Berichtigung ab. Beleg: `pruefungen/modul-ausnahmeui-posten-bereichsplan.test.js`
(läuft in der CI über `npm run pruefung:modulabnahme`): A Registry, B Oberfläche, C Server bei ausgeschaltetem Modul, D Server bei
wirkendem Modul (Prüfmodus, Testkopie): nur Löschung, Protokoll ohne Personenbezug, andere Rollen wirkungslos; Mutation ohne das Merkmal
wird abgewiesen.

**posten (NICHT behoben, belegte Lücke):** Ein `postenPlan`-Wert kann eine Liste von Abschnitten sein
(`[{posten},{ab,posten}]`, `postenAbschnitte`, `server/lib/modul-posten.mjs`). `eintraegeListe` (`src/module/ausnahmeweg.js`) zeigt
solche Einträge mit `berichtigbar: false`, die Karte bietet nur Löschen; der Server weist eine Berichtigung Liste→Liste ab (`bekannterPosten`
nimmt nur Text, „nicht zulässig“). Nach `wp19-0-nachweis.md` §12.2 muss ein Modul mit Personenfeldern aus Objekten seine Oberfläche
ergänzen, bevor es `ausnahmeUi` setzt; deshalb bleibt `posten` ohne das Merkmal und `pruefeModulStatus` meldet im Prüfmodus weiterhin den
Blocker `posten` (Test E hält das als bekannten Zustand fest; eine künftige Lösung muss ihn bewusst ändern). `objektbericht` hat keine
Datenfelder und wird nicht selbst gemeldet, kann aber ohne wirkendes `posten` nicht wirken (`abhaengigVon`, `modulAktiv`).
Entscheidung nötig (Betreiber): (a) Wertschema und Karte für Abschnittslisten ergänzen, oder (b) „Postenwechsel nur Löschung“ wie bei
`wachbuch`/`rotation` festlegen.

Beobachtung (kein Fehler, dokumentiert): Wird das Sachfeld `objekte` gelöscht, bleiben Zuordnungen in `postenPlan` auf dessen Posten
bestehen und sind eigens über den Ausnahmeweg löschbar; es wird nichts still mitgelöscht.

**Wirkung des Merkmals (C1, C2, ehrlich):**

- C2: `ausnahmeUi` ist nicht nur ein Kennzeichen. Es schaltet `loeschwegAktiv` frei (`modulschreibwege.mjs` `:324`): die Leitung darf dann
  auch bei einem NICHT ausgeschalteten Modul Daten über den Ausnahmeweg löschen (nur Löschen, protokolliert). Für `bereichsplan`: ein
  Modul mit Status `geplant` und gespeichertem `an: true` (nur über Wiederherstellen erreichbar, das Einschalten ist gesperrt, `:784`)
  lässt damit schon heute Löschungen der Leitung über den Ausnahmeweg zu. Das gilt ebenso für alle Module, die das Merkmal bereits trugen.
- C1: Ist eine Ausnahmeangabe für das eigene Modul gesetzt, entfällt die Bekannt-Prüfung (Waisenschutz) von `postenZusammen` und
  `bereichsplanZusammen` (`rechte.mjs` `:1710`, `:1716`, `bekannt: !ausnahmeFuer(...)`); so lässt sich z. B. `objekte` löschen, auch
  wenn `postenPlan` noch auf dessen Posten zeigt. Getestet und dokumentiert ist das nur für ein ausgeschaltetes Modul (Test C). Mit dem
  zurückgenommenen Merkmal ist der Löschweg für `posten` bei wirkendem Modul nicht eröffnet (Test D). Für `bereichsplan` ist er es
  (nur Löschung der Leitung, protokolliert); die Entfernung der Bekannt-Prüfung gilt dann auch bei wirkendem Modul und ist dort nicht
  eigens getestet. Weitere Module mit dem Merkmal (`wachbuch`, `pflegequal`, `bereitschaftsdienst`, `funktionsdienst`, `rotation`) sind von
  `:1710/:1716` nicht betroffen, öffnen aber über C2 denselben Löschweg bei wirkendem Modul; er ist nicht Teil dieses Schnitts.

## 3 Offen (Grund, nächster Schritt)

| Offen | Grund | Nächster Schritt |
|---|---|---|
| Status und `abnahme` je Modul | Betreiber setzt sie; Fachbefunde (M-PQ1, FN-01…05, FN-12…19, OB-1/3/4, R3/R4) | Betreiber nach `BETREIBERAUFGABEN.md`; Reihenfolge posten vor objektbericht, anlagen vor maschinenqual |
| Browser-E2E je Modul | Solange kein Modul wirkt, ist nichts zu sehen; ein Test mit gesetztem Status wäre ein Prüfmodus im Browser (in der Produktion nicht gebaut, `WP-19-MODULABNAHME.md` Abschn. 1) | Nach der ersten Statusvergabe im Testrelease: Spec im Muster von `e2e/v4-3b-branchenmodule-form.spec.mjs` mit synthetischem Betrieb |
| Abnahme-Entwurf | Kein Vorlagenmuster im Repository | Vorlage mit dem Betreiber abstimmen; erst dann ohne Datum/Nachweis anlegen |
| posten: Abschnittslisten (ausnahmeUi) | Berichtigung Liste→Liste fehlt in Wertschema und Karte (§2); Blocker `posten` bleibt | Betreiberentscheidung: (a) Wertschema + Karte ergänzen oder (b) „Postenwechsel nur Löschung“; erst danach `ausnahmeUi: true` für `posten` und Test E ändern |
| Ausnahmeweg-Karte bei wirkendem Modul | Karte erscheint nur bei ausgeschaltetem Modul (`kern.jsx`, `nurLesen`); Löschung bei wirkendem Modul geht nur serverseitig (getestet) | Oberflächenänderung in `kern.jsx`, eigener Schnitt (V4-3c) |
