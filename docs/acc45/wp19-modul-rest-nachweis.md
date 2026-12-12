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


## 4 Abnahme Anlagen (WP-19.10) und Kontinuierliche Schichtmodelle (WP-19.12), Teil von WP-19.13 (2026-12-09)

Branch `wp19/abnahme-0912`. Autonome Prüfung gegen die Akzeptanztests (f) in `WP19-MODULPLAN.md` Abschnitte 10 und 12, nur synthetische Daten.
**Kein Modulstatus geändert:** beide Module stehen unverändert auf „vorlaeufig“ (Registry, `abnahme` 2026-12-02); nichts in der Produktion
aktiviert. Dieser Abschnitt ersetzt weder die unabhängige Prüfung noch den Prüfbetrieb-Lauf (siehe 4.6).

**Belege.** Vitest `pruefungen/wp19-abnahme-anlagen-konti.test.js` (47 Tests, je Kriterium eine Kennung AN-1…AN-5, KO-1…KO-7 (AN-6, KO-8 und KO-9 im Browser bzw. Text); Server über den echten Handler
`server/funktionen/daten.mjs` mit Dateiablage im Wegwerfordner; Mutationsproben: Ausnahmetag ignorieren, „nicht bewertbar“ unterdrücken, alter Sonntagstext: je rot).
Browser `e2e/wp19-abnahme-anlagen-konti.spec.mjs` (sieben Abläufe je Viewport 360x740, 390x844, 768x1024, 1024x768, 28 Läufe grün; axe WCAG 2.2 AA ohne Ausnahme; eigene
Räume „abnahme“ in `e2e/module-testumgebung.mjs`, dort zusätzlich nur der Schalter der Schichtmodell-Pflege und ein Beschäftigten-Zugang auf eine vorhandene Person).
Die bisherigen Modul-Specs (`branchenmodule-ablauf`, `branchenmodule-rest`, 30 Läufe) und 98 Modul-, Branchen-, V4-3b- und E2E-Prüfdateien (1981 Tests) bleiben grün.
Alle Browserläufe isoliert (`werkzeug/isoliert.sh`).

### 4.1 Ergebnis je Kriterium

| Kennung | Kriterium (f) | Ergebnis | Beleg |
|---|---|---|---|
| AN-1 | Linie 2 Mo–Fr, Nacht 3, zwei eingeteilt: Hinweis mit Grundlage, Plan speicherbar | **erfüllt** (nach Behebung B-A1) | Engine-Weg `hindernisBefunde`: Stufe „hinweis“, `sperrt: false`; Quelle „Grundlage: …“ bzw. „Grundlage nicht hinterlegt“; Speichern der Einteilung 200 (HTTP) |
| AN-2 | Feiertagsausnahme „läuft nicht“: kein Bedarf | **erfüllt** | Unit und Engine; Browser: Ausnahme 25.12. „steht“ gespeichert, Serverstand |
| AN-3 | ohne Laufzeit „nicht bewertbar“, nie „erfüllt“ | **erfüllt** | Befund `offen: true` auch bei reichlich Personen; Übersicht ohne „läuft/steht“; Server speichert die Anlage ohne Laufzeitfeld |
| AN-4 | Rollen: Pflege nur `org.edit`/`pattern.edit`; Beschäftigte sehen Anlagenbedarf nicht | **teilweise** | Pflege: Leitung und Planung 200; Schichtverantwortung und Betriebsrat 403, Beschäftigte wirkungslos (200, verworfen); Browser: Planung pflegt, Betriebsrat und Beschäftigte sehen die Moduloberfläche nicht. **Sicht (B-A2, Entscheidung Variante B):** Beschäftigte und Schichtverantwortung erhalten von einer Anlage nur Kennung, Art, Name, Kennzeichen und Zuweisung (Positivliste in `server/lib/sicht.mjs`; für Kompetenzanzeigen über `betriebsmittelId` und die Auskunft), Mindestbesetzung, Laufzeit und `grundlage` nicht; der Betriebsrat erhält keine Betriebsmittel; Planung, Leitung und Kundenrolle vollständig; die Schichtverantwortung berechnet keine Anlagen-Hinweise mehr (nur Hinweise, nie sperrend). Geprüft in `pruefungen/ba2-anlagen-sicht.test.js`. Befund B-A2 behoben |
| AN-5 | parallele Kalenderbearbeitung → 409 | **erfüllt** | HTTP: zweiter Schreiber mit altem ETag 409 `konflikt`, Stand des ersten bleibt; Browser: Leitung und Planung, Konfliktdialog „Gleichzeitig bearbeitet“, kein stilles Überschreiben |
| AN-6 | UI 360 px Kalender | **erfüllt** | 360x740: kein Querscrollen, alle Bedienelemente im Sichtfenster, axe grün; Tastatur: Tab-Reihenfolge, Leertaste, Eingabetaste, Fokusrahmen (Datumsfelder: Teilfeldmarkierung des Browsers, nicht messbar) |
| KO-1 | Vollkonti, fünf Gruppen, FFSSNN----: Wochenstunden, Serie, Nachtserie, Versatz | **erfüllt** | 33,6 h, Serie 6, Nachtserie 2, Versatz 2 gleichmäßig; Browser zeigt dieselben Werte und den Vorschlag-Knopf |
| KO-2 | ohne Sollzeit kein Jahresabgleich, „Sollzeit nicht hinterlegt“ | **teilweise** | Funktion und Anzeige ohne Sollzeit erfüllt (Text „Sollzeit nicht hinterlegt“, B-K3). In der Anwendung greift aber die Registry-Vorgabe 40 h/8 h und rechnet den Abgleich, gekennzeichnet „Vorläufige Vorgabe, nicht vom Betrieb eingetragen“ (3eb86478, Produktentscheidung K2 c). Der Wortlaut von (f) („kein Abgleich“) ist damit nicht erfüllt, das Ziel „nicht unbemerkt aktiv“ schon. Entscheidung K2-A/B (4.5) |
| KO-3 | mit Sollzeit: Abweichung und Freischicht-Vorschlag; Übernahme nur ausdrücklich mit Bestätigung | **erfüllt** | 42 h gegen 40 h: +104 h/Jahr, 13 Freischichten als Vorschlag, `eingetragen: false`; Browser: Übernehmen, Namensschritt, Abbrechen (nichts gespeichert) bzw. „Schichtmodell anlegen“ (genau ein Modell, keine Zuordnung, nie rückwirkend); eigene Werte (38,5/7,7) entfernen den Vorbehalt |
| KO-4 | Sonntag: neutraler Hinweis | **erfüllt** (nach Behebung B-K1) | Text sagt „kann eine Ausnahme oder Bewilligung … erfordern … nichts über die Zulässigkeit“ |
| KO-5 | eine Rechnung: `modellPruefen` und Modul identische Kennzahlen (Vergleichstest) | **erfüllt für den Vergleich, offen für die Zusammenführung** | Alle Modellvorlagen (`MODELLE`) liefern identische Kennzahlen; der Code ist weiter doppelt (`src/lib/fachlogik.js` `modellPruefen`). Befund B-K2 |
| KO-6 | Rollen: nur `pattern.edit`; Einstellungen nur `org.edit` | **erfüllt** | Übernehmen: Leitung und Planung ja, Schichtverantwortung, Beschäftigte, Betriebsrat nein (wie der Server: (`org.edit` oder `pattern.edit`) und `staff.edit`); Einstellungen: Leitung ändert, Planung sieht nur |
| KO-7 | 40 h/8 h nicht unbemerkt aktiv (K2 c) | **erfüllt** | Hinweis mit beiden Werten und „keine allgemeingültige Vorgabe“; Browser prüft Anzeige und Wegfall mit eigenen Werten |
| KO-8 | UI 360 px | **erfüllt** | 360x740 ohne Querscrollen, Bedienelemente im Sichtfenster, axe grün |
| KO-9 | K1: Richtwerte 5/3 | **erfüllt in konservativer Fassung** | Nur Hinweis, als „ungeprüfter Richtwert“ gekennzeichnet (B-K4), keine Registerregel |
| – | Prüfbetrieb-Lauf (Staging, Pilotbetrieb) und unabhängiges Review | **nicht prüfbar** hier | siehe 4.6 |

### 4.2 Befunde und Behebung (klein, eindeutig, in diesem Zweig behoben)

| Kennung | Schwere | Befund | Behebung |
|---|---|---|---|
| B-A1 | mittel (fachlich) | A3 a: Feld „Grundlage der Mindestbesetzung“ fehlte (offene Lücke im Plan, Abschnitt 10 (b)); der Hinweis nannte keine Grundlage | Optionales Freitextfeld `grundlage` (3 bis 200 Zeichen nach Trimmen, wie die Freitexte von Lohnarten und Zuschlagsbasis) an der Anlage, Formprüfung am Server (`pruefeAnlage`), im Faden nur als Kennung (`planer-auftrag.mjs`, die Rechenkette liest es für die Quelle des Hinweises; Projektionsprüfung angepasst), Eingabefeld in der Pflegemaske, Quelle des Hinweises „Vorgabe des Betriebs, Grundlage: …“ bzw. „… Grundlage nicht hinterlegt“ (bei mehreren Anlagen: fehlt eine, wird es gesagt). Keine neue Rechtsbehauptung |
| B-K1 | mittel (rechtlich) | K3 a: Der Sonntagshinweis behauptete „nur mit einer Ausnahme nach §§ 10, 13 ArbZG zulässig“ (Zulässigkeitsaussage) | Neutrale Fassung (§§ 9 bis 13 ArbZG, „kann … erfordern“, „im Einzelfall zu prüfen“, „nichts über die Zulässigkeit“) |
| B-K3 | niedrig | Text ohne Sollzeit sagte nicht „Sollzeit nicht hinterlegt“ | Text angepasst |
| B-K4 | niedrig (Tatsachenbehauptung) | Die Hinweise nannten die Richtwerte 5/3 „arbeitswissenschaftlich empfohlen“ ohne geprüfte Quelle | „ungeprüfter Richtwert“, kein Gesetz; § 6 Abs. 1 ArbZG nennt keine Zahl (steht im Text) |

### 4.3 Offene Befunde (nicht behoben)

| Kennung | Schwere | Befund | Vorschlag |
|---|---|---|---|
| B-A2 | niedrig | Die Serverantwort enthielt für Beschäftigte und Schichtverantwortung die Anlagenfelder; (f) verlangt „sehen Anlagenbedarf nicht“ | Behoben (Betreiberentscheidung B-A2 = B): Positivliste je Rolle in `server/lib/sicht.mjs`, Tests `pruefungen/ba2-anlagen-sicht.test.js` |
| B-K2 | niedrig (Wartung) | `modellPruefen` (`src/lib/fachlogik.js`) und `kontiKennzahlen` sind zwei Rechnungen; heute identisch (Vergleichstest über alle Vorlagen), nicht zusammengeführt | Eigener Schnitt (0,5 PT); der Vergleichstest bleibt als Wächter |

### 4.4 Tarif- und Fachfragen K1 bis K3 und A3: konservative Annahmen (keine erfundenen Tarife oder Rechtsgrundlagen)

| Frage | Annahme im Code | Offen bei |
|---|---|---|
| FN-11 / A3: Welche Mindestbesetzung ist sicherheitsrelevant? | Der Wert ist eine Vorgabe des Betriebs; der Hinweis nennt die eingetragene Grundlage oder „Grundlage nicht hinterlegt“; höchstens „Hinweis“, nie Sperre | Kunde: Gefährdungsbeurteilung (kein Blocker) |
| FN-28 / K1: arbeitswissenschaftliche Richtwerte | 5 Dienste in Folge, 3 Nächte in Folge nur als Hinweis „ungeprüfter Richtwert, kein Gesetz“; keine Registerregel | Fachberater |
| FN-29 / K2: Jahres-/Wochenarbeitszeit, Freischichtdauer | Kein Tarif hinterlegt; 40 h und 8 h sind ausdrücklich „vorläufig, nicht vom Betrieb eingetragen“; Freischichten nur als Vorschlag, die Übernahme legt nie eine Freischicht an | Kunde, Tarifpartner |
| FN-30 / K3: Sonn-/Feiertagsausnahmen | Neutraler Hinweis ohne Aussage zur Zulässigkeit | Kanzlei, Kunde |

### 4.5 Betreiberentscheidungen

1. **K2-A/B: vorläufige Vorgaben 40 h/8 h.** A: Kennzeichnung beibehalten (Stand 3eb86478; der Abgleich wird mit sichtbarem Vorbehalt gerechnet). B: Standardwert entfernen, ohne
   eingetragene Werte kein Abgleich (Wortlaut von (f) und Plan Abschnitt 12 (b) K2; etwa 0,5 PT, berührt `server/lib/branchenmodule.mjs`). **Empfehlung A:** Das Ziel der
   Produktentscheidung K2 c („nicht unbemerkt“) ist erfüllt; B verbirgt eine nützliche Kennzahl bis zur Eingabe. Ohne Antwort bleibt A; das Modul bleibt „vorlaeufig“.
2. **B-A2: Sicht der Beschäftigten auf Anlagen.** Entschieden (Variante B) und umgesetzt: serverseitige Positivliste je Rolle, siehe Befund B-A2 und `RECHTEMATRIX.md`.

### 4.6 Offen für die Fertigstellung von WP-19.10, WP-19.12 und WP-19.13 (diese beiden Module)

- Unabhängige Prüfung (nicht die eigene Abnahme dieses Abschnitts) und Prüfbetrieb-Lauf (Staging mit synthetischen Daten, nicht in der Produktion).
- Entscheidung K2-A/B; optional B-K2 (B-A2 entschieden und umgesetzt).
- WP-19.13 insgesamt bleibt offen: Die übrigen zehn Module sind nicht Gegenstand dieses Abschnitts.

### 4.7 Hinweise zur Testumgebung (Review-Auflagen)

- `CENTRIC_SCHICHTMODELL_PFLEGE=true` steht jetzt in `moduleServerUmgebung` und gilt damit für alle Modul-Specs (`branchenmodule-ablauf`, `-rest` und die Abnahme-Spec), nur im Wegwerf-Testserver
  der Module (Marker, Wegwerf-Datenordner, nie im Bild); die Produktionsvorgabe bleibt AUS. Die älteren Specs wurden nach der Änderung erneut isoliert gefahren (grün).
- B-K2 (zwei Rechnungen, `modellPruefen` und `kontiKennzahlen`) bleibt als Wartungsrisiko offen; der Vergleichstest über alle Vorlagen ist der Wächter.

## 5 Abnahme Bereichsplan (WP-19.4) und Pflegequalifikation (WP-19.5), Teil von WP-19.13 (2026-12-10)

Zweig `p5/wp19-pflege-abnahme`. Autonome Prüfung gegen die Akzeptanztests (f) in `WP19-MODULPLAN.md` Abschnitte 4 und 5 und den Nachtrag 17, nur synthetische Daten.
**Kein Modulstatus geändert:** beide Module stehen unverändert auf „vorlaeufig“; nichts in der Produktion aktiviert. Dieser Abschnitt ersetzt weder die unabhängige
Prüfung noch den Prüfbetrieb-Lauf. Es wurde kein Produktcode geändert (kein Befund, der eine kleine eindeutige Behebung verlangt hätte).

**Belege.** Vitest `pruefungen/wp19-abnahme-pflege.test.js` (28 Tests, Kennungen BP-1…BP-8 und PQ-1…PQ-4 wie in der Tabelle 5.1; Server über den echten Handler `server/funktionen/daten.mjs` mit
Dateiablage im Wegwerfordner; eine Mutationsprobe: Betreuungserkennung abgeschaltet, PQ-4 rot). Browser `e2e/wp19-abnahme-pflege.spec.mjs` (sechs Abläufe je Viewport
360x740, 390x844, 768x1024, 1024x768, 24 Läufe grün; axe WCAG 2.2 AA ohne Ausnahme; eigene Räume „abnahme-pflege“ und eine Schichtverantwortung der Einheit in
`e2e/module-testumgebung.mjs` und `e2e/module-seed.mjs`, der gemeinsame Seed bleibt unverändert). Browserläufe isoliert (`werkzeug/isoliert.sh`).

### 5.1 Ergebnis je Kriterium

| Kennung | Kriterium (f) | Ergebnis | Beleg |
|---|---|---|---|
| BP-1 | Stationsleitung ordnet fünf Personen drei Wohnbereichen zu; Unterbesetzung Wohnbereich 2 → Hinweis, speicherbar | **erfüllt** | HTTP: Schichtverantwortung speichert 200; `bereichsLage` und Übersicht zeigen „fehlt“; Browser: Leitung legt drei Bereiche an, ordnet vier Personen zu, Text „1 von 2 besetzt — es fehlt eine Person“ |
| BP-1b | Person aus fremder Einheit → 403 mit Grund | **erfüllt** | HTTP 403 „gehört … nicht zu deinem Bereich“; Bereich einer fremden Einheit 403; Planung und Leitung ordnen einheitsübergreifend zu |
| BP-2 | Pflegekraft sieht Dienst und eigenen Wohnbereich, keine anderen Personen, keine Entwürfe | **erfüllt** (nach BP-B1, 5.7) | Server-Sicht (Beschäftigte erhalten nur den eigenen Eintrag, SV der anderen Einheit keinen; Entwürfe: BP-2c, `bestandFuerRolle` mit Entwurfsmonat, Mutationsprobe `eigenOhneEntwurf` entfernt → rot; Grenze siehe 5.6) und Oberfläche: Karte „Mein Bereich“ in „Mein Plan“ und „Meine Schichten“ (5.7) |
| BP-3 | Rettungsdienst-Profil `rettung` („Rettungsmittel/Wache“ statt „Wohnbereich“) | **offen (Betreiberentscheidung B3)** | Paketdarstellung und Profil sind vom Betreiber nicht entschieden (Nachtrag 17); Begriffe sind in `BEGRIFF` nach Branche hinterlegt, ein Profil `rettung` fehlt weiter. Hier nicht geprüft |
| BP-4 | Negativ: > 500 Änderungen, Tag außerhalb Fenster, Betriebsrat keine Einzelzuordnung | **erfüllt (strenger)** | Die Protokollgrenze greift früher: höchstens 100 Änderungen je Speichern der Schichtverantwortung (101 und 501 → 403, 100 → 200); Tag außerhalb ±731 Tage 403 für SV, Planung, Leitung; Betriebsrat: leere Zuordnung und 403 beim Schreiben; Beschäftigte wirkungslos |
| BP-5 | Parallele Änderungen zweier Schichtverantwortungen verschiedener Einheiten | **erfüllt** | HTTP: zweiter Schreiber mit altem Stand 409 `konflikt`, nach neuem Lesen 200, beide Einträge bleiben |
| BP-6 | UI 360 px, Zuordnen ohne Querscrollen | **erfüllt** | Alle vier Größen: kein Querscrollen, Bedienelemente im Sichtfenster, axe 0 |
| BP-7 | Rollenmatrix im Browser | **erfüllt** | Leitung und Planung pflegen und ordnen zu, Schichtverantwortung ordnet nur in der eigenen Einheit zu und pflegt keine Bereiche, Beschäftigte und Betriebsrat sehen keine Moduloberfläche, ihre Schreibversuche ändern den Stand nicht |
| BP-8 | Ausnahmeweg Art. 16/17, Archiv, Protokoll ohne Personenbezug | **erfüllt** | Art. 17 im Browser und über HTTP (Modul ausgeschaltet; genau die gewählte Zuordnung; Protokoll nur Art, Modul, Feld, Zahl, Grund, Aktenzeichen, Zeit, Kennung der Leitung, kein „Person|Tag“); Art. 16 über HTTP; Änderungsprotokoll nur für Leitung und Planung sichtbar; Archivieren ist gesperrt (423, `ARCHIV_ENTFERNEN_FREIGEGEBEN` aus), für alle anderen Rollen 403 |
| PQ-1 | Dienst mit 2 Fachkräften, 1 Assistenz, 1 Betreuungskraft: Verteilung, Betreuung gesondert, Fachkraftzählung unverändert | **erfüllt** | HTTP-Stand und Rechnung: Fachkräfte 2, Pflegekräfte 3, Betreuung 1; ohne die Betreuungskraft dieselben Zahlen; Browser zeigt „Fachkräfte: 2 · Pflegekräfte insgesamt: 3“ und „Betreuungskräfte (nicht als Pflegekräfte gezählt): 1“ |
| PQ-2 | Ohne Besetzungswert nur Kennzahl, kein Befund; mit Wert (`provisional`) Hinweis mit Quelle | **teilweise** | Erste Hälfte erfüllt (keine Registerregel, nur Kennzahl). Besetzungswerte als Regelwert (Q3 b) sind nicht gebaut: **offen, Fachpunkt** (Kanzlei/Fachberater, § 113c SGB XI) |
| PQ-3 | Niveau-Pflege nur Planung/Leitung; Beschäftigte sehen eigenes Niveau | **teilweise** | Zwei Lücken (PQ-B1): Umgesetzt ist nur die Leitung (`org.edit`): Planung, Schichtverantwortung, Betriebsrat 403, Beschäftigte still verworfen; Niveaus gehen nur an Planung und Leitung, an die übrigen als leere Liste (`sicht.mjs`: `pflegeNiveaus` WEG), eine Oberfläche für „Beschäftigte sehen eigenes Niveau“ gibt es nicht. Befund PQ-B1 (Wortlaut von (f) weicht ab, zwei Punkte) |
| PQ-4 | Q2 a: Betreuung nie als Fachkraft, Fachkraft nur als Fachkraft; Vorlage ohne Quelle nicht als „geprüft“ markierbar | **erfüllt (Q2 a); Vorlagen offen** | Server 403 für vier Fehlkombinationen auch für die Leitung; Maske benennt den Fehler und sperrt „Niveaus übernehmen“. Geprüfte Vorlagen je Versorgungsform (Q1 b) gibt es nicht: **offen, Fachpunkt** |
| PQ-5 | Regression PpUGV/PPP-RL | **erfüllt** | Lauf 2026-12-10 auf diesem Zweig: `ppugv`, `ppprl`, `modul-pflegequal*` (sechs Dateien) 203 von 203 Tests grün; zusätzlich `modul-bereichsplan*` (siehe 5.6) |
| – | Unabhängiges Review und Prüfbetrieb-Lauf | **nicht prüfbar** hier | siehe 5.4 |

### 5.2 Befunde

| Kennung | Schwere | Befund | Vorschlag |
|---|---|---|---|
| BP-B1 | niedrig bis mittel (Lücke gegen (f)) | **geschlossen (5.7).** Beschäftigte sahen ihren eigenen Wohnbereich nirgends in der Oberfläche; die Server-Sicht lieferte ihn | Karte „Mein Bereich“ (`src/module/eigener-bereich.js`) in „Meine Schichten“ und in der Telefonansicht „Mein Plan“ |
| PQ-B1 | niedrig (Wortlaut) | (1) (f) verlangt Niveau-Pflege für Planung und Leitung, umgesetzt ist nur die Leitung. (2) (f) verlangt „Beschäftigte sehen eigenes Niveau“: `sicht.mjs` liefert `pflegeNiveaus` an Beschäftigte leer, es gibt keine Oberfläche und kein Personenniveau in der Sicht | Entscheidung der Rechtematrix beim Koordinator; Wortlaut anpassen oder Recht erweitern (Rechteänderung, nicht hier) |

### 5.3 Betreiber- und Fachpunkte (nicht entschieden, keine erfundenen Werte)

- **B3** (Rettungsdienst-Profil und Paketdarstellung), **Q1 b** (geprüfte Vorlagen je Versorgungsform), **Q3 b** (dokumentierte Besetzungswerte), **P2-33** (Positivliste der
  Betreuungskraft-Erkennung): bleiben Betreiber- bzw. Fachpunkte (`ENTSCHEIDUNGSLISTE.md`); die Module rechnen konservativ (nur Kennzahl, nie ein Befund ohne Wert, Hinweis statt Sperre).
- Archiv des Änderungsprotokolls (E-2, Vier-Augen-Ablauf): vorbereitet und gesperrt, bis der Betreiber den Schritt freigibt.

### 5.4 Offen für die Fertigstellung von WP-19.4, WP-19.5 und WP-19.13

- Unabhängige Prüfung (Opus-Review) und Prüfbetrieb-Lauf; PQ-B1 und die Punkte aus 5.3 (BP-B1 ist mit 5.7 geschlossen).
- WP-19.13 insgesamt bleibt offen: Die übrigen Module sind nicht Gegenstand dieses Abschnitts.

### 5.6 Läufe, Mutationsproben und Grenzen

- Läufe (2026-12-10, `--maxWorkers=2`): `wp19-abnahme-pflege` 28 grün; `ppugv`, `ppprl`, `modul-pflegequal*` 203 grün; `modul-bereichsplan*`, `prozess-wachen`, `doku`, `arbeitssitzung`, `e2e-module-testumgebung`, `wp19-abnahme-*`, `modul-abnahme*` grün; Browser 24 grün (nach der Umbenennung der Kennungen erneut 390x844 grün).
- Eigene Mutationsproben: Betreuungserkennung abgeschaltet (PQ-4 rot); `bereichsPlan` ohne Entwurfsfilter in `sicht.mjs` (BP-2c rot); beide zurückgesetzt.
- Mutationsproben des unabhängigen Reviews (elf, alle erkannt): Betreuung zählt als Pflegekraft; Schwelle 100 und Schwelle 500 der Änderungen; Q2 a aus; `sicht.mjs` `bereichsPlan` und `pflegeNiveaus`; Niveaurecht für Planung; `imBereich`; `eigeneBereiche` (Sammelangabe nach Bericht des Reviewers, hier nicht erneut gefahren).
- Grenzen: Der Entwurfsfilter ist im Code abgeschaltet (`ENTWURFSMODELL_AN` false), BP-2c prüft ihn deshalb auf der Ebene `bestandFuerRolle`, nicht über HTTP. Parallelität zweier Schichtverantwortungen verschiedener Einheiten nur über HTTP, im Browser mit Leitung/Planung nur bei den Anlagen. Art. 16 nur über HTTP. Qualifikationen der Personen kommen aus dem Seed, nicht aus der Oberfläche. Der Betrieb im Seed hat die Branche „Sicherheit“ mit gebuchtem Paket Pflege; Begriffe der Branche Pflege („Bereich“) sind gleich, ein Rettungsdienst-Profil ist nicht geprüft (BP-3).

### 5.5 Hinweise zur Testumgebung

- Eigene Räume `e2e-module-abnahme-pflege-<Projekt>` (Präfix `ABNAHME_PFLEGE_PRAEFIX`); nur dort die Schichtverantwortung `sv1` (Einheit e1) und Qualifikationen für vier Personen im Frühdienst
  (`pflegeAbnahmeErgaenzen`, rein, nur im Seed-Kindprozess). Der Seed der übrigen Räume ist unverändert.

### 5.7 BP-B1 geschlossen: eigener Bereich in „Meine Schichten“ (2026-12-10)

Zweig `bp1/eigener-bereich` (Basis `p5/wp19-pflege-abnahme`). Minimale Oberflächenänderung ohne Rechteänderung, ohne neue Farben, Formwerte oder Bausteine (vorhandene `Card`, `CardHead`, Tokens `C.*`).

- **Was:** Karte „Mein Bereich“ (`src/module/eigener-bereich.js`, createElement ohne JSX) mit dem Bereich je Tag der nächsten 28 Tage (Datum, Name des Bereichs, Dienstart). Eingehängt mit je einer Zeile in
  `src/ansichten/meineschichten.jsx` (Rechneransicht) und `src/ansichten/mobil.jsx` (`MPlan`, Telefonansicht, die Vorgabe der Beschäftigten im Schichtdienst).
- **Regeln:** nur wenn das Modul „bereichsplan“ laut Sicht wirkt (`modulWirktLautSicht`: Paket, Status, Schalter; ausgeschaltet, nicht gebucht oder geplant: keine Karte, die Seite ist byte-gleich zu der ohne Zuordnung);
  nur der eigene Schlüssel `<Person>|<Tag>` (auch bei voller Sicht nie eine fremde Zuordnung); nur Tage mit veröffentlichtem Dienst (kein Entwurf, keine Abwesenheit); unbekannte Kennung wird nie roh gezeigt;
  keine Eingabefelder und keine Knöpfe (nur lesen). Serverseitig unverändert (`sicht.mjs`: `bereichsPlan` „eigen“ ohne Entwurf, Bereiche der Einheiten).
- **Belege:** Vitest `pruefungen/bp1-eigener-bereich.test.js` (11 Tests: nur eigener Bereich in beiden Ansichten, Sicht der Beschäftigten ohne fremde Zuordnung, Modul aus/nicht gebucht, Hinweis ohne Zuordnung, Entwurfsmonat und Abwesenheit,
  unbekannte Kennung, nur lesen, keine Farb-/Formliterale, axe-Flächen und Räume der Browser-Spec). Mutationsproben (Test rot): Modulprüfung entfernt, Schlüssel der eigenen Person ersetzt; die Entwurfsprüfung `quelle === "entwurf"` ist doppelt
  gesichert (`personTag` liefert für Entwurfstage keinen Dienst) und daher nicht einzeln sichtbar. Browser `e2e/bp1-eigener-bereich.spec.mjs` (4 Abläufe je Viewport 390x844 und 1024x768, 8 Läufe grün, isoliert über `werkzeug/isoliert.sh`, ein Browserworker):
  Leitung schaltet ein, legt zwei Wohnbereiche an, ordnet zwei Personen zu; Beschäftigte sehen in „Mein Plan“ und „Meine Schichten“ nur „Wohnbereich 1“ (nicht den der anderen Person), kein Querscrollen, axe WCAG 2.2 AA ohne Ausnahme;
  nach dem Ausschalten keine Karte, Plan unverändert. Eigene Räume „abnahme-pflege-bereich“ (`e2e/module-testumgebung.mjs`, `e2e/module-seed.mjs`: Person p1 mit Rolle „mitarbeiter“ wie echte Beschäftigte, nur in diesen Räumen).
- **Bedienung und WCAG:** Die Karte ist ein benannter Bereich (`role="region"`, Name „Mein Bereich“) mit Liste; sie hat nichts Fokussierbares (kein Fokusproblem, kein Tastaturweg nötig); Text in den vorhandenen Tokenfarben.
  390x844 ohne waagrechten Überlauf.
- **Pins:** `v4-inventar --streng` ohne Befund (eine `.js`-Datei, wie `arbeitsplatz.js`, kein Eintrag in `ZUORDNUNG` nötig); V4-Radiusbasis und Zeilenpins unverändert grün; einzig `pruefungen/v4-3b-telefonschale.test.js` bekam die zwei neuen Stellen
  in `mobil.jsx` als `NACHTRAG_BP1` (Import und Renderzeile, wörtlich zurückgenommen wie `NACHTRAG_WACHBUCH`; nichts abgeschwächt). `meineschichten.jsx` ist nicht per Hash gepinnt.
- **Grenzen:** Betriebe mit anderer Branche (Feuerwehr, Rettung) sehen dieselbe Karte unter „Mein Bereich“ (der Name des Bereichs trägt die Branche, Wortwahl B3 bleibt offen); die Anzeige folgt dem Plan-Stand des Servers (keine eigene Rechnung).

## 6 Abnahme Geteilter Dienst, Stempelpfade (WP-19.7), Teil von WP-19.13 (2026-12-10)

Zweig `p10/wp19-7-geteilter-dienst`. Autonome Prüfung gegen die Akzeptanztests (f) in `WP19-MODULPLAN.md` Abschnitt 7, die Entscheidungen T1 bis T3
(`WP19-PRODUKTENTSCHEIDUNGEN-2026-11-03.md`) und die Betreiberentscheidung 04.12.2026 Nr. 3; nur synthetische Daten. **Kein Modulstatus geändert:** das Modul
steht unverändert auf „vorlaeufig“; nichts in der Produktion aktiviert. Dieser Abschnitt ersetzt weder die unabhängige Prüfung noch den Prüfbetrieb-Lauf.
**Produktcode (Nachtrag, Zweig `p10/gd-b1-b2-fix`):** GD-B1 und GD-B2 sind behoben (6.2): `daten.mjs` (Pause am zweiten Ende; Prüffunktion für den Abschluss),
`modul-stempelabschnitt.mjs`, `monatsabschluss.mjs` (optionale Prüffunktion in `offenePunkte`). `stempelintegritaet.mjs` und `zeiterfassung.mjs` blieben unberührt; Idempotenz, Einfrieren, Abschlusssperre und Protokollkette sind nicht verändert.

**Belege.** Vitest `pruefungen/wp19-abnahme-geteilter-dienst.test.js` (29 Tests, Kennungen GD-1 bis GD-13; Server über den echten Handler `server/funktionen/daten.mjs`
mit Dateiablage im Wegwerfordner, feste Uhr nur für `Date`; je Szenario ein eigener Raum oder eigene Personen). Mutationsprobe: wird `zweitesPaar` so verändert, dass nie ein
zweiter Beginn angenommen wird (`modul-stempelabschnitt.mjs`), werden zwölf der 29 Tests rot (zurückgesetzt, `git checkout`). Browser `e2e/wp19-abnahme-geteilter-dienst.spec.mjs`
(fünf Abläufe je Viewport 360x740, 390x844, 768x1024, 1024x768; axe WCAG 2.2 AA ohne Ausnahme; eigene Räume „abnahme-geteilt“ und eine zweite Beschäftigte in
`e2e/module-testumgebung.mjs` und `e2e/module-seed.mjs`, der gemeinsame Seed bleibt unverändert). Browserläufe isoliert (`werkzeug/isoliert.sh`). Die Einzelregeln
(Regel `zweitesPaar`, Ist-Rechnung, Zuschläge, Pausenpflicht, Korrekturen, Oberfläche der Leitung) belegen weiter `w56-d2-stempeln-abschnitte`, `modul-geteilterdienst*`
(Regression, hier nicht wiederholt); diese Abnahme prüft die durchgehenden Wege.

### 6.1 Ergebnis je Kriterium

| Kennung | Kriterium (f) bzw. Entscheidung | Ergebnis | Beleg |
|---|---|---|---|
| GD-1 | Ablauf 07–11 und 16–20: Kommen/Gehen je Abschnitt → Ist 8 h, Lücke keine Arbeitszeit, kein offener Stempel | **erfüllt** | vier Stempel über `/api/stempeln` (Abschnitt 1, 1, 2, 2), Ist-Zeit bestätigt mit `zweiterAbschnitt`, `istZeitFuer` 8 h |
| GD-1b | Monatsabschluss friert beide Abschnitte ein; Konto richtig | **erfüllt** | eingefrorenes Ist des Tages 8 h, Monatssumme Soll/Ist 8 h (`g`, `ig`) |
| GD-2 | Ein Paar über die Lücke → Hinweis „durchgehend“ | **erfüllt, mit Abweichung vom Wortlaut (f)** | Entscheidung 04.12. Nr. 3 geht vor: Prüffall `GETEILT_PRUEFEN`, Stempel unverändert, **keine** Kürzung auf die Abschnittsanteile, keine Pause erfunden, kein zweites Paar danach (409). (f) „nur Abschnittsanteile zählen“ ist damit überholt |
| GD-3 | Fehlendes zweites Paar → „ungeklärt“, nicht Planzeit | **erfüllt (GD-B2 umgesetzt)** | Es zählt nur das Gestempelte (4 h, nicht die Planzeit 8 h); am Monatsabschluss ist der Tag ein Prüffall (unvollständiger Stempel, 409 `ABSCHLUSS_PRUEFFAELLE`, Test GD-3b); die Leitung trägt das zweite Paar über die Korrektur nach (Ist 8 h, Original unverändert) |
| GD-4 | Korrektur nur des zweiten Paars → Original des ersten unberührt | **erfüllt** | beide Originalpaare in `einstempeln` unverändert, ein Korrekturereignis mit vorher und nachher; Planung darf, Schichtverantwortung, Betriebsrat, Beschäftigte 403; Selbstkorrektur gesperrt |
| GD-5 | Nachtzuordnung: zweiter Abschnitt bis 23:30 → Nachtanteil richtig | **erfüllt** | Rechenkern 30 min (23–6 Uhr) und eingefrorene Zuschläge des Monats 0,5 h bei 8 h Arbeitszeit |
| GD-6 | Verbindungsabbruch: offline „Gehen“ im Abschnitt 2, Netz zurück → genau ein Ereignis, Abschnitt 2, als offline gekennzeichnet | **erfüllt** | Wiederholung und zwei gleichzeitige Sendungen derselben Kennung: beide 200 `wiederholt`, die Kennung steht einmal im Stempel, `OFFLINE_ERFASST` nur am zweiten Paar; dieselbe Kennung für die andere Art 422 |
| GD-7 | Parallele Änderungen: Stempel und Leitungskorrektur gleichzeitig → kein Verlust | **erfüllt** | beide 200; zweites Ende und Korrekturereignis stehen im Stand, die Ist-Zeit trägt die Korrektur |
| GD-8 | Monat abgeschlossen → Stempel 409 `MONAT_ABGESCHLOSSEN` je Abschnitt | **erfüllt** | Abschluss nach laufendem Dienst am Monatsletzten (nur mit ausdrücklicher Bestätigung): Ende des ersten und des zweiten Paars 409, Ist-Daten unverändert, beide als abgewiesen vermerkt (der Vermerk des zweiten Paars nennt den Abschnitt, GD-B3) |
| GD-9 | Rollen: Schichtverantwortung, Betriebsrat sehen keine Stempel anderer; Auskunft | **erfüllt** | Serverstand ohne fremde Stempel und ohne deren Ereigniskennungen für Schichtverantwortung, Betriebsrat, Beschäftigte; Selbstauskunft enthält beide Paare; Auskunft über Dritte nur die Leitung; Browser: Betriebsrat ohne Stempel und Prüffall |
| GD-10 | Identität und Mandantentrennung | **erfüllt** | fremde `personId` im Rumpf ohne Wirkung; ein Stempel im Betrieb 2 ändert den Raum 1 nicht; Sitzung des falschen Betriebs 401/403/404 |
| GD-11 | Schreibweg der Dienstart (zweiter Abschnitt) | **erfüllt** | Leitung und Planung 200; ungültig (Überschneidung, fehlende Lücke, falsche Uhrzeit, über 24 h) 403; Schichtverantwortung und Betriebsrat 403, Beschäftigte wirkungslos; Modul aus oder Paket nicht gebucht 403 |
| GD-12 | Bestandsstempel unverändert (Migration) | **erfüllt** | ein Paar ohne `abschnitt2` wird nur ergänzt, das erste Paar bleibt Byte für Byte, fremde Altstempel bleiben |
| GD-13 | Pause beim zweiten Ausstempeln | **erfüllt (GD-B1 behoben)** | siehe 6.2: letzte Angabe ersetzt, Prüfung wie beim ersten Paar, Wiederholung derselben Kennung ändert nichts |
| BR-1 | Browser: Dienstart-Pflege, Stempeluhr je Abschnitt, Prüffall und Korrektur, Rollen, vier Größen | siehe 6.4 | `e2e/wp19-abnahme-geteilter-dienst.spec.mjs` |
| – | Offline-Puffer im echten Gerät (Service Worker), Neustart des Geräts | **nicht geprüft** | Geräte- und Offline-Test gehören zu WP-07/WP-21; hier nur der Serverweg mit Offline-Angaben |
| – | Unabhängiges Review und Prüfbetrieb-Lauf | **nicht prüfbar** hier | siehe 6.3 |

### 6.2 Befunde

| Kennung | Schwere | Befund | Vorschlag |
|---|---|---|---|
| GD-B1 | mittel | **Behoben (Zweig `p10/gd-b1-b2-fix`).** Vorher: eine am zweiten „Ausstempeln“ eingegebene Pause wurde weder gespeichert noch gekennzeichnet (Ist 11 h statt 10,5 h bei 06–09 und 10–18 mit 30 min Pause). Jetzt gilt die Entscheidung „letzte Angabe ersetzt“: die Pause wird als Tageswert an der Ist-Zeit (`erfassung.pause`) ersetzt, nicht addiert, und am zweiten Paar (`abschnitt2.pause`) als Original festgehalten; Prüfung wie beim ersten Paar (ganze Zahl 0 bis 180, kürzer als die Anwesenheit beider Paare; sonst Kennzeichen `PAUSE_UNGUELTIG` am zweiten Paar, Stempel bleibt, keine Pause übernommen); zu kurze Pause trägt `PAUSE_ZU_KURZ`. Ohne Angabe bleibt die bisherige Pause (erstes Paar, sonst Dienstart). Eine bestehende Korrektur der Ist-Zeit bleibt unberührt. Oberfläche (Review-Auflage): beim zweiten „Ausstempeln“ heißt das Feld „Pause des Tages“ und ist mit der schon erfassten Tagespause vorbelegt (Ist-Zeit, sonst Stempel des ersten Paars, sonst Dienstart), damit ein unberührter Vorgabewert keine abweichende Angabe überschreibt | Test GD-13 (acht Fälle) mit Mutationsnachweis. **Nachbesserung nach dem unabhängigen Nachreview:** (A1) Die Pausengrenze rechnet in allen Folgewegen mit der Anwesenheit beider Abschnitte (`pauseZuLang(…, zweiter)`): Ist-Rechnung (`istdaten.mjs`, damit auch `pauseAnwesenheitFaelle` des Monatsabschlusses), Korrektur (`stempelintegritaet.mjs`, eine Zeile: fünftes Argument), Korrekturantrag, Selbstauskunft „wie geplant“, Bestandsprüfung (`gestalt.mjs`) und das Stempeln selbst — eine am zweiten „Gehen“ angenommene Pause löst dort keinen Prüffall und keinen 422 mehr aus (Beispiel 20 + 30 min Anwesenheit, Pause 49: gültig, 50: ungültig). (S1) PAUSE_ZU_KURZ am zweiten Paar ist getestet. (S2) Offline: das noch wartende erste „Gehen“ trägt seine Pause am vorläufigen Eintrag; die Stempeluhr belegt das Feld beim zweiten Ausstempeln damit vor, statt die erste Angabe still durch die Pause der Dienstart zu ersetzen |
| GD-B2 | mittel (gleichrangig mit GD-B1) | **Umgesetzt (Zweig `p10/gd-b1-b2-fix`), Bestätigung des Betreibers erbeten.** Vorher: fehlte das zweite Paar ganz, blieb die Ist-Zeit des ersten Paars bestätigt (zählt nur das Gestempelte) und es gab weder Prüffall noch offenen Punkt am Monatsabschluss; (f) verlangt „ungeklärt“. **Einordnung:** Nr. 3 der Entscheidung vom 04.12.2026 regelt nur das Paar über die Lücke, **nicht** das fehlende zweite Paar; die Entscheidung zu B2 war offen, es gab keine Kollision mit Nr. 3. Die Umsetzung ist eine technische, an „Prüffall, keine Kürzung“ (Nr. 3) angelehnte Lösung: das Gestempelte bleibt unverändert, keine Kürzung, keine Planzeit, keine erfundene Pause. Jetzt zählt ein geplanter geteilter Dienst (Modul wirkt) mit gestempeltem ersten und ganz fehlendem zweiten Paar am Monatsabschluss als unvollständiger Stempel (`offenePunkte`, `offeneStempel`; Abschluss nur mit ausdrücklichem „trotzdem abschließen“, im Verlauf vermerkt). Die Leitung klärt über die Korrektur mit dem zweiten Abschnitt; ein Tag, an dem bewusst nur ein Paar gewollt war, schließt nur ausdrücklich (eine Korrektur ohne Änderung ist „nichts zu korrigieren“). Die Abschlusslogik kennt die Modulregistry weiterhin nicht: der Handler übergibt die Prüffunktion `zweitesPaarFehlt` (`zweitesPaarFehltPruefer`, `modul-stempelabschnitt.mjs`) nur bei wirkendem Modul. Ohne Modul, ohne geteilten Plandienst oder mit vollständigen Paaren ändert sich nichts. Altbestand: nach dem Einschalten des Moduls zählen geteilte Plantage mit nur einem Paar in noch offenen oder wiedergeöffneten Monaten als Prüffall; abgeschlossene Monate werden nicht neu bewertet (eingefrorener Stand und Prüfsumme unberührt). Die Liste „Stempel brauchen eine Korrektur“ nennt den Tag (Hinweis „zweites Stempelpaar fehlt“) und bietet im Formular leere Felder für den zweiten Abschnitt an: nachtragen, oder beide leer lassen = bewusst „nur ein Paar gewollt“ (`zweiterAbschnitt: null`, Original ohne zweites Paar bleibt, Ist-Zeit korrigiert, Prüffall aufgehoben; Test Server und Render). **Leistung (Nachreview A3):** Der Prüfer bricht ohne geteilte Dienstart früh ab, bestimmt den Plandienst einmal je Eintrag und liest die Abwesenheiten je Person; er liefert für jeden Eintrag dasselbe wie die Regel des Stempelns (Test). Messung `offenePunkte` mit identischen synthetischen Daten (30 Tage, 80 % geteilter Plan, alle Einträge mit erstem Paar, Median aus 5 Läufen, WSL2): 500 Personen / 15000 Stempel / 2000 Abwesenheiten: ohne Prüfer 17 ms, mit Prüfer vorher 807 ms, nachher 37 ms; 1000 Personen / 30000 Stempel / 10000 Abwesenheiten: ohne Prüfer 36 ms, mit Prüfer vorher 6758 ms, nachher 76 ms (gleiche Zählung: 8014 bzw. 14228). Gleichheit mit der Regel des Stempelns auch für Einträge mit Kennzeichen, gesetztem Endetag (auch über Mitternacht), Paar über die Lücke und Nachtdienst (Mutationen rot). Korrekturantrag und Selbstauskunft „wie geplant“ rechnen die Pausengrenze mit beiden Abschnitten (je ein Test 49 gültig, 50 ungültig; Mutationen rot). Der zusätzliche `pauseZuLang`-Teil im Handler ist ein Sicherheitsnetz: er weicht von der gemessenen Anwesenheit nur bei Geräteuhr- oder Zeitumstellungsabweichungen ab und ist nicht eigens getestet (redundant, keine Test-Mutation). Im Formular der Leitung steht beim fehlenden zweiten Paar der Hinweis, dass zwei leere Felder den Prüffall aufheben (der Grund steht am Korrekturereignis; die Hash- und Protokollkette sind unverändert). Test `wp19-gd-leistung.test.js` mit weiter Schranke (400 ms, die alte Rechnung liegt bei etwa 700 ms) | Test GD-3b (drei Fälle) mit Mutationsnachweis. Fachentscheidung des Betreibers: Prüffall (statt nur Hinweistext in (f)) bestätigen oder zurücknehmen |
| GD-B4 | niedrig (Oberfläche, nicht dieses Moduls) | **Nicht verifiziert:** Die Tabelle der Stempelbefunde (Abrechnungsdaten, acht Spalten) scrollt bei 360 und 390 px waagrecht; die Abnahme prüft dort deshalb nicht auf Querscrollen | eigenes Oberflächenpaket (Tabelle in Karten umbrechen), V4-Pins beachten |
| GD-B3 | niedrig | Der Vermerk eines abgewiesenen Stempels am Monatsabschluss (`abgewiesen`) nennt den Abschnitt nicht (Person, Tag, Art, Zeit) | **Behoben (2026-12-12, Zweig `fertig/stempel-1212`):** Der Vermerk des zweiten Paars trägt `abschnitt: 2` (das erste Paar und der Altbestand kein Feld); je Abschnitt ein eigener Eintrag, damit der zweite Stempel desselben Tages nicht in der Zählung des ersten untergeht. Anzeige am Monatsabschluss, in der Selbstauskunft der Oberfläche und in der Auskunft nach Art. 15. Test GD-8 und GD-B3 (`wp19-abnahme-geteilter-dienst.test.js`) |

### 6.3 Offene Punkte und Fachvorbehalte (nicht entschieden, keine erfundenen Werte)

- **FN-20** (Sonderfälle der Ruhezeit, Tarif), **FN-21** (Höchstspanne), **FN-22** (Nachtarbeit und Zuschläge bei zwei Abschnitten, Lohnexport der Modulzeiten): bleiben Fachpunkte
  (`WP19-OFFENE-FACHNACHWEISE.md`); das Modul rechnet konservativ (Hinweis statt Sperre, Spanne ohne Grenze, Nachtanteil je Abschnitt minutengenau).
- Offen für die Fertigstellung von WP-19.7 und WP-19.13: unabhängige Prüfung (Opus-Review), Prüfbetrieb-Lauf mit Gerät und Offline-Puffer (WP-07, WP-21), Bestätigung von GD-B2 (Prüffall „zweites Paar fehlt“) durch den Betreiber; GD-B1 ist behoben.
  WP-19.13 insgesamt bleibt offen: die übrigen Module sind nicht Gegenstand dieses Abschnitts.

### 6.4 Browser (Abnahme der Oberfläche)

**Lauf (2026-12-10, isoliert, ein Worker):** 20 von 20 grün (fünf Abläufe in 360x740, 390x844, 768x1024, 1024x768; axe WCAG 2.2 AA ohne Ausnahme auf vier Flächen). Abläufe: Leitung schaltet das Modul ein und legt den zweiten Abschnitt an (Überschneidung abgewiesen, nichts gespeichert; gültig: Server-Stand); Beschäftigte stempelt das begonnene zweite Paar aus (Ist-Zeit bestätigt mit zweitem Abschnitt, erstes Paar unverändert); zweite Beschäftigte stempelt für den zweiten Abschnitt ein; Leitung korrigiert den Prüffall „zweites Stempelpaar“ mit zweitem Abschnitt (Originalstempel unverändert, ein Korrekturereignis); Betriebsrat und Beschäftigte sehen keine fremden Stempel. Räume `e2e-module-abnahme-geteilt-<Projekt>` (Präfix `ABNAHME_GETEILT_PRAEFIX`) mit der zweiten Beschäftigten (`mitarbeiter2`, Person p2),
den Dienstarten „Geteilter Dienst“ (06:00–09:00 und 15:00–19:00) und „Tagdienst“ (07:00–11:00) und drei Beschäftigten mit erstem Stempelpaar am Abnahmetag
(`geteiltAbnahmeErgaenzen`, rein, nur im Seed-Kindprozess; geprüft in `wp19-abnahme-geteilter-dienst.test.js`, auch gegen den echten Handler). Der Seed der übrigen Räume ist unverändert.

## 5 WP-19.3 M-OB1: serverseitige Rechnung, Endpunkt, Mindestaggregation des Objektberichts (2026-12-10)

**Stand: implementiert und mit gezielten Tests geprüft; unabhängiges Review (Opus) steht aus. Nicht integriert, nicht ausgeliefert, nicht produktiv abgenommen.** Das Modul bleibt unverändert „vorlaeufig“ und
wirkt je Betrieb nur mit Buchung, Einschalten, bestätigter Mitbestimmung und wirkendem Modul Posten (`modulAktiv`); keine Aktivierung, keine neue Umgebungsvariable, keine Registeränderung.

### 5.1 Umfang

| Teil | Stand | Beleg |
|---|---|---|
| Serverseitige Rechnung | umgesetzt: Der Bericht wird am Server auf der Sicht der Rolle (`bestandFuerAntwort`) gerechnet; die bestätigte Dienstzeit (OB-2) liegt jetzt im Serverkern `server/lib/modul-objektbericht-dienstzeit.mjs`, die Browser-Datei `src/module/dienstzeit.js` importiert ihn und behält nur die Sitzungsprüfung (verhaltensgleich, bestehende Tests grün) | `server/lib/modul-objektberichtweg.mjs`, `modul-objektbericht-dienstzeit.mjs` |
| Endpunkt | umgesetzt: `GET /api/objektbericht?objekt=…&von=…&bis=…[&format=csv]`, nur lesend, Handler in `server/funktionen/daten.mjs` (Abschnitt vor „Lohnarten“) | `RECHTEMATRIX.md` §2, `routen-inventar.test.js` |
| Mindestaggregation | umgesetzt als Verdichtung je Posten über den Zeitraum (`objektberichtVerdichtung`: Soll, bewertetes Soll, Ist, Fehlbestand, ungeklärte Zeilen) und **Hinweis bei kleinen Zahlen** (Soll unter 3, `OBJEKTBERICHT_MINDESTZAHL`). Der Wert 3 ist **vorläufig, fachlich zu entscheiden**; es wird nichts unterdrückt, nur gekennzeichnet. Der Hinweis steht im JSON (`verdichtung`) **und in der CSV** (Kopfzeile `Hinweis;…` und Spalte `Kleine Zahl` = ja je betroffener Zeile) | `modul-objektbericht.mjs` |
| CSV | `format=csv` liefert genau eine Antwort: die Datei (`csv`, mit UTF-8-Kennung am Anfang für Excel, wie die übrigen CSV-Ausgaben des Systems) und die `hinweise`, ohne den Bericht noch einmal als JSON. Die Browser-Ausgabe (`objektbericht-ausgabe.js`) schreibt dieselbe CSV ohne UTF-8-Kennung (Test pinnt Gleichheit mit `objektberichtCsv`); Angleichen bei der Umstellung der Oberfläche | E4 |
| PDF | **nicht umgesetzt** (keine neue Abhängigkeit; Layout und Datenschutzfilter nicht entschieden, OB-3) | — |
| Weitergabe an Dritte | **nicht umgesetzt** (OB-1/3/4, Rechtsgrundlage offen) | — |
| Anbindung der Oberfläche | **nicht umgesetzt**: `objektbericht-ausgabe.js` rechnet weiter im Browser (V4-Pin der Vorschau); der Endpunkt ist die vorgesehene Quelle für eine spätere Umstellung | — |
| N-OB2 (Nachträge als eigene Ereignisse) | nicht angefasst, bleibt offen | `NACHHOLREVIEW-WP19-MODULE-2026-11-13.md` |

### 5.2 Rechte und Grenzen (restriktivste Lesart, keine neuen Rechte)

- Wer: Leitung und Planung nach der **wirksamen Rolle der Sitzung** (wie `berichtZugriffFuer`). Alle anderen Rollen (auch Kundenrolle, Betreiber, Sicherungsschlüssel) 403, ohne Anmeldung 401. Die Rolle wird zweimal geprüft (Handler und Kern `objektberichtErzeugen`).
- Raum und Betrieb nur aus der Sitzung (`eigenerMandant`); die Abfrage kennt nur `objekt`, `von`, `bis`, `format` (alles andere 400, auch `mandant`, `rolle`, `raum`). Ein Objekt eines anderen Betriebs ist „unbekannt“ (404).
- Modul: `modulAktiv` auf dem **gespeicherten** Betrieb, nicht auf der Sicht; sonst 403 `OBJEKTBERICHT_MODUL_WIRKT_NICHT`.
- Inhalt: keine Personenfelder und kein Freitext (Positivliste unverändert, O1 a, O2 b); die Antwort trägt Objektname, Postenname, Zahlen, Ereignisse (Datum, Uhrzeit, Art). Keine Erfolgsspur im Protokoll, Absagen ohne Inhalt.
- Dienstzeit: nur bestätigte Ist-Erfassung, unbekannt heißt „ungeklärt“ (Ist und Fehlbestand `null`, nie 0), nie die Planzeit.
- Schreibt nichts (E10), reproduzierbar (E11), Antwort `no-store`.
- Sicherungsschlüssel (Rolle „leitung“, `nurSicherung`): 403. Das hält schon die Positivliste vor allen Wegen (nur Vollausgabe); der Handler prüft zusätzlich selbst. Mutationsnachweis: nur die Handlerprüfung entfernt bleibt grün (die Positivliste greift), Positivliste zugelassen plus Handlerprüfung entfernt ist rot (E6).
- Protokoll: keine Erfolgsspur. Weder die Matrix noch eine Konvention verlangen sie für lesende, aggregierte Wege (wie `klaerungsbericht`, `lohnfreigabe-wartend`); der Bericht enthält keine Personenangaben. Absagen werden ohne Inhalt protokolliert (Art „lesen“). Wird die Weitergabe an Dritte später freigegeben (OB-1/3/4), ist eine Erfolgsspur dann zu entscheiden.

### 5.2a Rechenaufwand begrenzen

Befund des Reviews: Die Rechnung rief die Dienstzeit je Posten neu auf und suchte je Person in der Personenliste; der Aufwand wuchs damit mit Posten mal Personen mal Tagen. Behoben:
(1) die Dienstzeit wird je Tag und Dienst nur einmal erfragt (`objektberichtDaten`) und in der Quelle je (Tag, Dienst) zwischengespeichert; (2) die Einteilung je Tag wird einmal gerechnet und die Person über einen Index gefunden (`kontext()`, gilt nur für eine Rechnung); (3) eigene knappe Grenze je Kennung `objektbericht` (20 Aufrufe je Minute, `server/lib/schutz.mjs`) zusätzlich zur Bestandsabrufgrenze; Zeitraum bleibt auf 62 Tage begrenzt. Die Browser-Quelle nutzt denselben Zwischenspeicher.

Messwerte (62 Tage, Kern allein, dieselbe Maschine, einmalige Messung; Dienste/Posten/Personen):

| Größe | vorher | nachher |
|---|---|---|
| 10 / 50 / 200 | 2887 ms | 73 ms |
| 20 / 100 / 500 | 26575 ms | 152 ms |
| 20 / 100 / 2000 | über 100 s (abgebrochen) | 480 ms |
| HTTP, 20 / 100 / 300 (Lesen, Sicht, Rechnung) | nicht gemessen (Kern allein schon über 10 s) | etwa 390 ms |

Prüfungen (`objektbericht-endpunkt.test.js`): L1 gleiche Antwort mit und ohne Zwischenspeicher und höchstens eine Frage je (Tag, Dienst) (deterministisch, ohne Uhr); L2 Kern 20/100/500 unter 3 s; L3 ein HTTP-Lauf unter 8 s und die eigene Grenze greift (429). Die Zeitschranken sind bewusst weit (über das Zehnfache der Messung), gemessen wird mit `performance.now()`, keine Systemuhr. Mutationsproben: Dienstzeit wieder je Posten, Bremse entfernt: jeweils rot.

### 5.3 Prüfungen

`npm run pruefung:objektbericht-dienstzeit` (darin `pruefungen/objektbericht-endpunkt.test.js`; das Skript läuft in der CI), 17 Tests, in `npm run pruefung` verdrahtet): E1 Leitung/Planung Zahlen und „ungeklärt“ (inkl. unbestätigter Erfassung), E2 Datensparsamkeit (JSON und CSV),
E3 Mindestaggregation, E4 CSV, E5 Gleichheit mit der Browser-Rechnung auf der Rollensicht, E6 Rollen, E7 Mandanten- und Raumtrennung, E8 Modulbedingungen, E9 Eingaben und Methoden, E10 schreibt nichts, E11 reproduzierbar, L1 bis L3 Rechenaufwand und eigene Bremse, Kern-Tests.
Dazu unverändert grün: `objektbericht-dienstzeit`, `objektbericht-ausgabe`, `modul-objektbericht`, `routen-inventar`, `rechtematrix(-zeilen)`, `sitzungsinventar`, `modul-rechte-wp19`, `prozess-wachen`; `tsc`, `eslint` (keine neuen Befunde), `werkzeug/v4-inventar.mjs --streng`.

Mutationsproben (lokal, zurückgenommen): Rolle `subplaner` zugelassen, Modulprüfung entfernt, erster statt eigener Betrieb, Abfragefelder `rolle`/`mandant`/`raum`/`betrieb` zugelassen, Prüfung „bestätigt“ entfernt: jeweils rot. Die Rollenprüfung im Handler allein zu entfernen bleibt grün
(Tiefenverteidigung: der Kern weist dieselbe Rolle ab); die Prüfung im Kern ist durch E6 und die Kern-Tests gepinnt.

### 5.4 Reviewerhinweise

1. Mandantentrennung: `daten.mjs` (Handler `pfad === "objektbericht"`) bildet `roh` über `eigenerMandant(angeglichen, s)` und `sicht` über `sichtBetrieb(bestandFuerAntwort(...), roh.id)`; prüfen, dass keine Angabe der Anfrage Betrieb, Raum oder Rolle beeinflusst.
2. Refactoring von `src/module/dienstzeit.js`: Kern verlagert nach `server/lib/modul-objektbericht-dienstzeit.mjs` (Server importiert nie aus `src/`). Verhalten gleich? `dienstzeitStand` prüft weiter Zugangsrolle und Betrieb der Sitzung; Tag-Prüfung vor dem Kern. Der Kern `dienstzeitImBetrieb` prüft **keine** Rolle — nur der Endpunkt und die Browser-Hülle dürfen ihn aufrufen.
3. Sicht der Rolle: Planung und Leitung haben kein `sichtIstDaten`, also ist jede Ist-Zeit verfügbar; sollte künftig eine Teilrolle den Weg bekommen (R-5, Schichtverantwortung), wirkt `istVerfuegbar` auf der Sicht automatisch — dann aber auch Rollen- und Posten-/Objektzuständigkeit neu entscheiden.
4. **Bedingung vor jeder Weitergabe (OB-1/3/4):** Der Hinweis zu kleinen Zahlen genügt dafür nicht. Ein Soll von 1 oder 2 legt Anwesenheit oder Abwesenheit einzelner Personen offen; vor einer Weitergabe an Dritte ist Unterdrücken oder Vergröbern (zum Beispiel Zusammenfassen über Posten oder Tage) nötig. Heute ist der Bericht nur für Planung und Leitung, deshalb genügt der Hinweis. Offene fachliche Punkte: Mindestzahl 3 (Modulplan 3 e: fachlich zu entscheiden); Kundenrolle bleibt 403 (wie `berichtZugriffFuer`), obwohl die Matrix sie sonst der Leitung gleichstellt; Demo-Sitzungen (Leitung/Planung) dürfen den Bericht der Demo-Daten lesen (wie die Browser-Ausgabe).
5. Bekannte Lücken: PDF, Weitergabe an Dritte, Oberflächen-Umstellung auf den Endpunkt, N-OB2, Browser-E2E des Endpunkts (nicht gefahren; der Weg ist eine reine API).

## 7 Abnahme Funktionsdienst (WP-19.8), Teil von WP-19.13 (2026-12-11)

Zweig `sammel/wp19-1112`. Autonome Prüfung gegen die Akzeptanztests (f) in `WP19-MODULPLAN.md` Abschnitt 8; nur synthetische Daten. **Kein Modulstatus geändert:** das Modul steht
unverändert auf „vorlaeufig“, der Betriebsschalter bleibt Vorgabe aus (nur im Wegwerfbetrieb der Tests an); nichts in der Produktion aktiviert. Dieser Abschnitt ersetzt weder die
unabhängige Prüfung noch den Prüfbetrieb-Lauf.

**Befund und Behebung (kleiner, eindeutiger Rest laut Paketnotiz).** `funktionsBefunde` (Besetzungs- und Qualifikationshinweise je Funktionsbereich, F2 a) hatte außerhalb von
Modul und Tests keinen Aufrufer: Die Hinweise erreichten die Einteilungsprüfung nie. Jetzt rechnet `branchenBefunde` (`server/lib/branchenbefunde.mjs`, Andockpunkt A2, drei Zeilen wie
bei den Posten) sie mit: nur bei wirkendem Modul (Paket, Schalter, Status), nur für eine Person mit Einteilung auf den Tag, nur als Hinweis der Befundart „branche“ (sperrt nie), ohne
Namen im Text. Die Nachrechnung des Servers (ohne Besetzung des Dienstes) rechnet unverändert keine Branchenbefunde. Keine Änderung an Rechten, Sicht, Schreibweg oder Registry.

**Belege.** `pruefungen/wp19-8-funktionsdienst-anbindung.test.js` (8 Tests, Einteilungsprüfung über `einteilungsBefunde`) und `pruefungen/wp19-abnahme-funktionsdienst.test.js`
(19 Tests, Kennungen FD-1 bis FD-7 und FD-1b; Server über den echten Handler `server/funktionen/daten.mjs` mit Dateiablage im Wegwerfordner, feste Uhr nur für `Date`). Beide in `npm run pruefung:modulabnahme`.

| Kennung | Kriterium (f) | Ergebnis |
|---|---|---|
| FD-1 / FD-1b | OP-Saal mit Soll 3 im Frühdienst, zwei zugeordnet → Hinweis | erfüllt: FD-1 rechnet mit der Besetzung aus dem Funktionsplan (Einteilungsprüfung), FD-1b über `hindernisBefunde` → `besetzung()` mit echter Schichtzuweisung (Abweichungen): nur wer in der Schicht steht und dem Bereich zugeordnet ist, zählt; der Kandidat, der noch nicht in der Schicht steht, zählt mit; Planeintrag ohne Schicht und anderer Bereich zählen nicht. „2 von 3 besetzt“, `FUNKTION-BESETZUNG-01`, Stufe hinweis, Befundart branche, sperrt nie, keine Person im Text; Person ohne Zuordnung und anderer Tag: nichts |
| FD-2 | Qualifikation „Fachweiterbildung OP“ fehlt → Hinweis mit Regel-ID und Prüfstatus `provisional` | erfüllt: `FUNKTION-QUAL-01`, Quelle „Vorgabe des Betriebs (vorläufig)“; mit Qualifikation und voller Besetzung kein Befund |
| FD-3 | Tagesaufgaben unverändert | erfüllt im Sinn: das Speichern der Zuordnung ändert außer den Modulfeldern und den Einstellungen nichts im Betrieb (Gleichheit des übrigen Betriebs); die Aufgabenfunktion selbst ist nicht berührt |
| FD-4 | Beschäftigte sehen eigenen Funktionsbereich; Betriebsrat keine Einzelzuordnung | erfüllt: Beschäftigte nur den eigenen Eintrag (die Bereichsliste mit Namen und Soll erhalten sie nicht, Matrix „nichts“; im Plan steht nur die Kennung des eigenen Bereichs), Betriebsrat keinen und kein Schreibweg (403); Schichtverantwortung und Beschäftigte schreiben wirkungslos oder abgewiesen (Stand unverändert); Bereiche nur durch die Leitung (Planung 403) |
| FD-5 | Aufwertung ohne Quelle unmöglich | erfüllt: ohne Prüfstatus, Quelle, Fundstelle, Fassung, gültig ab, Prüfzeitpunkt, vor Gültigkeit, zurückgezogen oder „recht“ bleibt es Hinweis; mit vollständig geprüftem Wert „Achtung“ mit Quelle im Befund (Kontrolle), nie eine Sperre |
| FD-6 | parallele Zuordnung zweier Planer → 409 | erfüllt: zweiter Schreiber mit altem Stand 409 „konflikt“, nichts überschrieben, nach neuem Lesen gehen beide Änderungen durch |
| FD-7 | Negativfälle des Schreibwegs (Ergänzung) | erfüllt: unbekannter Bereich, fremde Person, Tag außerhalb ±731 Tage, ungültiger Tag je 403; Bereich mit zugeordneten Personen nicht löschbar (Waisenschutz) |
| FD-8 | UI 360 px | erledigt (Browser, isoliert): `e2e/wp19-abnahme-funktionsdienst.spec.mjs`, zwei Abläufe je Viewport 360x740, 390x844, 768x1024, 1024x768 (eigene Räume „abnahme-funktion“): Leitung schaltet das Modul ein, pflegt „OP-Saal“ mit Soll 3 im Frühdienst, teilt zwei Personen ein, Übersicht „2 von 3 besetzt — es fehlt eine Person“ (ohne Namen); Planung teilt die dritte Person nur mit der Tastatur (Tab-Reihenfolge, Pfeiltaste) ein, Pflege der Bereiche bleibt der Leitung vorbehalten; kein Querscrollen, alle Bedienelemente in der Sichtbreite, axe WCAG 2.2 AA ohne Ausnahme; Serverstand je Schritt gegengeprüft |

**Mutationsproben (lokal, zurückgenommen, `git status` danach sauber).** Anbindung in `branchenbefunde.mjs` entfernt: 4 der 15 Tests der ersten Fassung rot (FD-1, FD-2, FD-5 zweimal) bzw. 2 der 8 Tests; Besetzung der Schicht in `hindernisBefunde` (`einsatz.mjs`) ignoriert: 3 FD-1b-Tests rot; Bereichsfilter in `funktionsBefunde` entfernt: FD-1b rot; `ist.push(person)` in `funktionsBefunde` entfernt: der Test „branchenBefunde direkt“ rot; Waisenschutz im Schreibweg
(`modul-wege.mjs`) aus: FD-7 rot; Prüfung „geprüft“ in `regelwertAnwenden` entfernt: FD-5 rot; `modulAktiv` in `funktionsBefunde` entfernt: Anbindungstest „Modul aus, Paket fehlt, geplant“ rot.
(Das Anhängen des Kandidaten in `hindernisBefunde` (`[...l, p]`) ist gleichwertig redundant zu `ist.push(person)` in `funktionsBefunde`: ohne eines von beiden bleibt das Ergebnis gleich, deshalb keine Mutation rot — gewollt doppelt. Die zweite Verteidigung `pruefeRegelwert` – „achtung“ nur geprüft – ist durch die erste verdeckt, deshalb dort keine Mutation rot; gewollte Tiefenverteidigung.)

**Verhaltensänderung bei gespeichertem Regelwert (Review, vor Rollout beachten).** Ist für `FUNKTION-QUAL-01` oder `FUNKTION-BESETZUNG-01` ein geprüfter Regelwert mit Stufe „achtung“ gespeichert
(`regelwertAnwenden`, `branchenmodule.mjs:714`), steigt der Befund jetzt auf „achtung“ (Rang ≥ 2). Damit wählen Automatikplaner und Ersatzvorschläge (`planer.mjs:212-213, 327`;
`ersatzfakten.mjs:97`) unqualifizierte Personen für den Bereich nicht mehr. Das ist gewollt (F2 a, wie bei den Posten), bisher aber unwirksam, weil die Befunde nie ankamen. Vor dem Rollout prüfen,
ob ein Produktionsbetrieb `funktionsdienst.an` gesetzt hat und einen Regelwert „achtung“ für diese Regeln führt. Ohne solchen Regelwert bleibt es bei Hinweisen, die nie sperren.

**Registertext und Website (nicht geändert, erst mit dem produktiven Rollout).** Der Text „Qualifikationen je Bereich werden noch nicht geprüft“ (`server/lib/branchenmodule.mjs:249`,
`website/preise.json:201`) bleibt bis dahin stehen. Mit dem Rollout wären zu ändern: `server/lib/branchenmodule.mjs`, `website/preise.json` (erzeugt über `werkzeug/website-preise.mjs`),
`website/build.py` (Neubau), dieser Nachweis und gegebenenfalls der Pin in `pruefungen/modul-doku-drift.test.js` sowie die Vergleichsbasen unter `pruefungen/basis/`.

**Offen für die Fertigstellung von WP-19.8 und WP-19.13.**
- Unabhängige Prüfung (nicht die eigene Abnahme dieses Abschnitts; Schreibweg-Review kurz, Opus laut Plan 8 (g)) und Prüfbetrieb-Lauf (Staging mit synthetischen Daten).
- Browser-Abnahme der Oberfläche (FD-8): erledigt, siehe Tabelle und Abschnitt „Browserläufe FD-8/PO-8“ unten.
- Fachvorbehalt FN-23 (Qualifikationsvorgaben je Funktionsbereich, Fachberater/Kunde): kein Blocker für den Hinweisbetrieb; der Code rechnet konservativ (Hinweis, nie Sperre).
- Registertext und Website: siehe oben (Änderung erst mit dem Rollout).

## 8 Abnahme Posten (WP-19.1), Teil von WP-19.13 (2026-12-11)

Zweig `sammel/wp19-1112`. Autonome Prüfung gegen die Akzeptanztests (f) in `WP19-MODULPLAN.md` Abschnitt 1 und Abschnitt 18 (Postenwechsel); nur synthetische Daten. **Kein Modulstatus
geändert, kein Produktcode geändert:** das Modul steht unverändert auf „vorlaeufig“, der Betriebsschalter bleibt Vorgabe aus (nur im Wegwerfbetrieb der Tests an). Dieser Abschnitt
ersetzt weder die unabhängige Prüfung noch den Prüfbetrieb-Lauf; die Einzelregeln belegen weiter `modul-posten*`, `modul-posten-wechsel`, `wp19-1-pw4-wechselzeit`, `modul-b1-schreibweg`.

**Beleg.** `pruefungen/wp19-abnahme-posten.test.js` (21 Tests, Kennungen PO-1 bis PO-7 und PO-1b; Server über den echten Handler `server/funktionen/daten.mjs` mit Dateiablage im Wegwerfordner,
feste Uhr nur für `Date`), in `npm run pruefung:modulabnahme`.

| Kennung | Kriterium (f) | Ergebnis |
|---|---|---|
| PO-1 / PO-1b | Objekt mit drei Posten, Soll je Dienst; Unterbesetzung → Hinweis, speicherbar | erfüllt: PO-1 rechnet mit der Besetzung aus dem Postenplan (Einteilungsprüfung), PO-1b über `hindernisBefunde` → `besetzung()` mit echter Schichtzuweisung: nur wer in der Schicht steht und auf dem Posten eingeteilt ist, zählt, der Kandidat ohne Schicht zählt mit. Leitung legt das Objekt an, Planung teilt ein (200); „Pforte (Objekt Nord): 1 von 2 besetzt“ als Hinweis `POSTEN-BESETZUNG-01`, sperrt nie, ohne Namen; Lage Pforte 1/2, Streife 1/1, Tor 0/1 |
| PO-2 | Qualifikation abgelaufen → Hinweis mit Name | erfüllt: `POSTEN-QUAL-01` mit „Sachkunde § 34a“; gültiger Nachweis: kein Hinweis |
| PO-3 | Ablauf „wechselt Posten“ (06–14 Pforte, ab 10 Streife) | erfüllt: Wechsel speicherbar; Abschnitte Pforte 06:00–10:00 und Streife 10:00–14:00 sichtbar, ganzer Dienst und Abschnitt getrennt gezählt, keine Doppelzählung; Wechsel an einem Tag ohne Dienst oder nach Dienstende: 403 (PW-4) |
| PO-4 | Rollen | erfüllt: Beschäftigte nur eigener Eintrag, Betriebsrat keine Einzelzuordnung und 403 beim Schreiben; Schichtverantwortung und Beschäftigte ändern nichts (Schreibweg bleibt geschlossen, Betreiberentscheidung 26.11.). **Abweichung vom Wortlaut (f):** „SV ändert Postenzuordnung im eigenen Bereich am Tag“ ist nicht umgesetzt; die Betreiberentscheidung hält ihn geschlossen (Plan Abschnitt 1, Rückfrage 2) |
| PO-5 | Negativ | erfüllt: unbekannter Posten, Tag außerhalb ±731 Tage, ungültiger Tag, Soll über 99: 403; Altbestand auf einen unbekannten Posten bleibt unverändert gespeichert und blockiert neue Einträge nicht; Posten mit eingeteilten Personen nicht entfernbar |
| PO-6 | parallele Änderung zweier Planer → 409 | erfüllt: zweiter Schreiber 409 „konflikt“, nichts überschrieben, nach neuem Lesen gehen beide Änderungen durch |
| PO-7 | Alleinarbeit (P4) | erfüllt: Hinweis nur bei Einzelbesetzung, verweist auf die Gefährdungsbeurteilung, ohne Namen und ohne Zusage zu Notsignal oder Schutzmitteln; bei zwei Personen keiner |
| PO-8 | UI 360 px, Tastatur; E2E „Planung teilt zwei Personen zu, pflegt Alleinarbeit, Hinweis erscheint“ | erledigt (Browser, isoliert): `e2e/wp19-abnahme-posten.spec.mjs`, drei Abläufe je Viewport (vier Größen, eigene Räume „abnahme-posten“): Leitung schaltet ein; Planung pflegt Objekt mit Pforte (Soll 2) und Streife (Soll 1, Alleinarbeit mit Verweis auf die Gefährdungsbeurteilung), teilt zwei Personen zu („Pforte: 1 von 2 besetzt — es fehlt eine Person“), der Alleinarbeit-Hinweis erscheint erst mit der Einzelbesetzung, ohne Namen und ohne Zusage zu Notsignal; nur mit der Tastatur: Einteilung per Pfeiltaste, Postenwechsel (Uhrzeit, Posten, hinzufügen, entfernen; Abschnitte „Pforte von 06:00 bis 10:00 Uhr“, „Streife von 10:00 bis 14:00 Uhr“); kein Querscrollen, axe ohne Ausnahme. **Befund und Behebung beim ersten Lauf:** axe-Regel `list` (serious) an `ul[aria-label="Alleinarbeit"]`, weil die Listenelemente `role="note"` trugen (Produktfehler, Barrierefreiheit, weder Rechte noch Sicht); behoben durch Entfernen des Attributs in `src/module/posten-pflege.js` (eine Zeile, keine Fachlogik), gepinnt in `pruefungen/wp19-abnahme-e2e-fd-po.test.js` |

**Mutationsproben (lokal, zurückgenommen, `git status` danach sauber).** Serverprüfung PW-4 aus: PO-3 (Negativfälle) rot; Prüfung „bekannter Posten“ aus: PO-5 rot; Obergrenze Soll aus: PO-5 rot; Anbindung
der Posten-Befunde in `branchenbefunde.mjs` aus: PO-1 und PO-2 rot; Besetzung der Schicht in `hindernisBefunde` ignoriert und `besetzung()` zählt alle: je ein PO-1b-Test rot.

**Offen für die Fertigstellung von WP-19.1 und WP-19.13.** Unabhängige Prüfung der Abnahme (Opus, Datenmodell/Rechte, Teilreview #604 liegt für den Postenwechsel vor), Prüfbetrieb-Lauf (Browser-Abnahme PO-8 erledigt, siehe Abschnitt „Browserläufe FD-8/PO-8“); Fachfragen PW-1 bis PW-5 (entschieden 2026-11-29: PW-1/2/3/5 Nein, PW-4 Serverprüfung), FN-09 und FN-10 (Sachkunde je Postenart, Schutzmaßnahmen bei Alleinarbeit; Kunde, Fachberater; kein Blocker für den Hinweisbetrieb).

### Browserläufe FD-8/PO-8 (2026-12-11, Zweig `sammel/wp19-e2e-1112`)

Beide Specs laufen in der isolierten Testumgebung der Module (`e2e/module-testumgebung.mjs`, eigene Räume „abnahme-funktion“ und „abnahme-posten“ je Viewport; der gemeinsame Seed bleibt
unverändert). Kein Modulstatus geändert, nichts in der Produktion; nur synthetische Daten. Befehl, ein Browserlauf, ein Worker: `werkzeug/isoliert.sh --zeit 1800 -- npx playwright test e2e/wp19-abnahme-funktionsdienst.spec.mjs e2e/wp19-abnahme-posten.spec.mjs --trace off --workers=1`.
Ergebnis: **20 von 20 grün** (2 Abläufe FD-8 und 3 Abläufe PO-8 je Viewport 360x740, 390x844, 768x1024, 1024x768; 20 weitere Läufe der übrigen Projekte der Suite bewusst übersprungen,
wie bei den Specs Pflege und Geteilter Dienst), Laufzeit 2,9 Minuten (3 Minuten gesamt), zweimal in Folge identisch grün (kein Flackern); davor einzeln bei 360x740 und der eine rote Erstlauf
(PO-8, axe `list`, siehe oben; zwei weitere Rotläufe waren Testfehler: Zeitpunkt der Serverabfrage nach dem Einschalten und das Zeitfeld mit 12-Stunden-Segmenten, beides in der Spec behoben).
Dazu `pruefungen/wp19-abnahme-e2e-fd-po.test.js` (Flächen eindeutig, Räume, Seed unverändert, Registry „vorlaeufig“), aufgenommen in `npm run pruefung:modulabnahme`.
Die Läufe fanden bei hoher Rechnerlast (Load 10 bis 14) statt. Unabhängige Prüfung und Prüfbetrieb-Lauf bleiben offen.
