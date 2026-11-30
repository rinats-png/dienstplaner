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
| posten | fertig: `modul-posten.mjs` (691 Z.), sicht `:640,649`, RM `:81-82`, Schreibwache `modul-altwege.mjs`; Handler-Test `modul-b1`, `modul-posten-wechsel` | fertig `posten.jsx` | **neu fertig** `:170` | fertig `:171` (bekannter Posten) | fehlt | fehlt |
| wachbuch | fertig: `modul-wachbuch.mjs`, sicht `:656`, RM `:84`; Mitbestimmung, BewachV-Frist; Fachfreigabe FN-01/02 offen | fertig `wachbuch.jsx` | fertig `:176` | fertig `:177` (nur Löschung) | fehlt | fehlt |
| objektbericht | teilweise: nur Ausgabe (`modul-objektbericht.mjs`, CSV, keine Daten, kein Ausnahmeweg nötig); abhängig von posten (`:183`); OB-1/3/4 Rechtsgrundlage offen | fertig `objektbericht.jsx` | n. a. (keine Datenfelder) | n. a. | fehlt | fehlt |
| bereichsplan | fertig: `modul-bereichsplan.mjs` (517 Z.), sicht `:78,747`, RM `:83`, Archiv/Protokoll-Tests | fertig `bereichsplan.jsx` | **neu fertig** `:190` | fertig `:191` (bekannter Bereich) | fehlt | fehlt |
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

## 2 Gemeinsame technische Lücke und gewählter Schnitt

Mit allen zwölf Modulen im Prüfmodus (`status: "vorlaeufig"` plus `abnahme`, nur Testkopie) meldete `pruefeModulStatus` genau zwei
Blocker: `posten` und `bereichsplan` haben Datenfelder, aber kein `ausnahmeUi` (`:1155`). Das blockierte auch `objektbericht`
(abhängig von `posten`). Der Ausnahmeweg Art. 16/17/18 selbst war vorhanden (generische Karte `src/module/kern.jsx`
`AusnahmewegKarte`, Schreibweg `modulschreibwege.mjs`, Wertschemata); es fehlte die Zusicherung des Modulpakets samt Beleg.

Geliefert: `ausnahmeUi: true` für `posten` (`:170`) und `bereichsplan` (`:190`); Prüfung
`pruefungen/modul-ausnahmeui-posten-bereichsplan.test.js` (läuft in der CI über `npm run pruefung:modulabnahme`):

- A Registry: Status unverändert `geplant`; alle zwölf im Prüfmodus ohne Blocker; Mutation ohne das Merkmal meldet genau die zwei.
- B Oberfläche: Zuordnungen berichtigbar, `objekte` nur löschbar, Wertschema, Karte rendert.
- C Server, Modul aus: Art. 17 und Art. 16 über `zusammenfuehren`, Protokoll ohne Personenbezug, Löschvermerk, nur das Benannte, manipulierte
  Rümpfe, andere Rollen (Planung, Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle) wirkungslos.
- D Server, Modul wirkend (Testkopie): Löschweg über den Ausnahmeweg; keine Berichtigung dort; ohne das Merkmal wird die Angabe abgewiesen.

Beobachtung (kein Fehler, dokumentiert): Wird das Sachfeld `objekte` gelöscht, bleiben Zuordnungen in `postenPlan` auf dessen Posten
bestehen und sind eigens über den Ausnahmeweg löschbar; es wird nichts still mitgelöscht.

## 3 Offen (Grund, nächster Schritt)

| Offen | Grund | Nächster Schritt |
|---|---|---|
| Status und `abnahme` je Modul | Betreiber setzt sie; Fachbefunde (M-PQ1, FN-01…05, FN-12…19, OB-1/3/4, R3/R4) | Betreiber nach `BETREIBERAUFGABEN.md`; Reihenfolge posten vor objektbericht, anlagen vor maschinenqual |
| Browser-E2E je Modul | Solange kein Modul wirkt, ist nichts zu sehen; ein Test mit gesetztem Status wäre ein Prüfmodus im Browser (in der Produktion nicht gebaut, `WP-19-MODULABNAHME.md` Abschn. 1) | Nach der ersten Statusvergabe im Testrelease: Spec im Muster von `e2e/v4-3b-branchenmodule-form.spec.mjs` mit synthetischem Betrieb |
| Abnahme-Entwurf | Kein Vorlagenmuster im Repository | Vorlage mit dem Betreiber abstimmen; erst dann ohne Datum/Nachweis anlegen |
| Ausnahmeweg-Karte bei wirkendem Modul | Karte erscheint nur bei ausgeschaltetem Modul (`kern.jsx`, `nurLesen`); Löschung bei wirkendem Modul geht nur serverseitig (getestet) | Oberflächenänderung in `kern.jsx`, eigener Schnitt (V4-3c) |
