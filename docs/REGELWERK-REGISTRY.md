# Regelwerk-Registry und Regelbaukasten

Stand: Oktober 2026, ergänzt 2. November 2026 (Anhang H) und 1. Januar 2027 (Anhang I) · Regelstand der Anwendung: `REGELSTAND.version` in `src/regelwerk.js`

Dieses Dokument beschreibt, wie CENTRIC Regeln mit Herkunft, Prüfstatus und Gültigkeit führt und wie neue Regeln gerechnet werden. Es ist die Fortsetzung von `docs/intelligence/PLAN-WARNEN-VORGABEN-PLANVORSCHLAG.md` (Abschnitt 5.2, Regelbaukasten) und ändert keine Entscheidung daraus — insbesondere nicht E-19 bis E-21 in `docs/intelligence/CENTRIC-INTELLIGENCE.md`.

Code:

| Datei | Aufgabe |
|---|---|
| `src/regelregister.js` | Metadaten aller Regeln (Registry Light), Prüfstatus, Gültigkeit, Stufenbegrenzung |
| `server/lib/regelbaukasten.mjs` | Rechnet neue Regeln: Zählregel, Grenzregel, Besetzungsregel, Paarregel — für Oberfläche und Server (seit WP-19; `src/regelbaukasten.js` reicht weiter und löst Kennungen über das ganze Register auf) |
| `server/lib/regel-satz.mjs` | Übersetzt einen Satz mit festen Mustern in den Entwurf einer internen Vorgabe (F16). Rechnet und prüft selbst nicht: Prüfung und Testlauf kommen aus `server/lib/vorgaben.mjs` |
| `server/lib/regelbaukasten-erweitert.mjs` | Rechnet Muster-, Block-, Verteilungs- und Wunschregel mit denselben Bausteinen (WP-I3); `pruefeRegel` wertet alle acht Regelarten aus, `testlauf` fährt Fälle gegen eine Regel; `src/regelbaukasten.js` reicht die Funktionen weiter |
| `server/lib/regelgeltung.mjs` | Prüfstatus, Folgen, Geltung, Wirkung, Stufendeckel — eine Fassung, das Register reicht sie weiter (WP-19) |
| `server/lib/regelstatus.mjs` | Eine kanonische Darstellung des Prüfstatus (`geprueft`, `vorlaeufig`, `abgelaufen`, `zurueckgezogen`) und die Abbildung der Status je Herkunft (WP-19.0) |
| `server/lib/branchenkatalog.mjs`, `server/lib/branchenbefunde.mjs` | Branchenregeln (vorläufig, höchstens Hinweis) und ihre Befunde in `einteilungsBefunde` — nur aktive Module, Befundart `branche` sperrt nie (WP-19) |
| `src/beschaeftigung.js` | Beschäftigungsmodelle, an die sich Regeln binden |
| `src/regelwerk.js` | Bestand: Konstanten, `REGELSTAND`, Besetzungsprüfungen; reicht die Schutzprüfung weiter |
| `server/lib/schutzpruefung.mjs` | die eine Schutzprüfung (`schutzEinsatz`) samt Zeit-Helfern — für Oberfläche und Server (WP-11) |
| `server/lib/schutzdurchsetzung.mjs` | Server weist sperrende Einteilungen in `abweichungen` ab (WP-11) |
| `server/lib/bestaetigungen.mjs` | Befundkatalog (Kennung, Stufe, sperrt) und Mitteilung an die Leitung |
| `src/warnstufen.js` | Hinweis / Achtung / Rechtsverstoß, Bestätigungsprotokoll (E-19), trägt jetzt die Regelkennungen |
| `server/lib/regelregister.mjs`, `server/lib/regelregister-ablage.mjs` | Laufzeitregister der **Aufbewahrungsregeln** (N-07, nicht der Planungsregeln): Betreiber-Schreibweg hinter `CENTRIC_REGELREGISTER_SCHREIBEN`, Versionen, Hashkette, Vorschau; wirkt nicht auf Löschläufe (`LOESCHWIRKUNG_FREIGEGEBEN` = aus). Keine zweite Regelmaschine für Planung und Arbeitszeit |

Prüfungen: `npm run pruefung:register`, `pruefung:baukasten`, `pruefung:beschaeftigung` (Teil von `npm run pruefung`).

---

## 1. Warum es genau eine Regelmaschine gibt

Der Plan sieht einen Regelbaukasten vor, nicht mehrere Prüfmaschinen. Eine zweite Rechen- oder Rechtsmaschine neben der ersten würde zwei Wahrheiten erzeugen: Dieselbe Regel stünde an zwei Stellen, mit zwei Zahlen, und früher oder später widersprächen sie sich. Deshalb gilt:

- Eine Regel ist ein **Eintrag im Register** mit Parametern, kein eigener Code.
- Gerechnet wird von wenigen, fest geprüften **Regelarten** im Baukasten.
- Der Bestand (Ruhezeit, Pause, Tagesgrenze …) bleibt im Bestandscode. Der Baukasten weigert sich ausdrücklich, eine Bestandsregel (`legacy_verified`) zu rechnen — sie wird nicht ein zweites Mal gerechnet.
- Es gibt keine „CounterEngine", „LegalEngine", „ComplianceEngine" o. Ä. Ausdrucksstärke kommt durch neue Regelarten in derselben Maschine, nicht durch eine weitere.

## 2. Regelarten

| Regelart | Gerechnet | Beispiel |
|---|---|---|
| `zaehlregel` | ja | höchstens 26 Wochen in zwölf Monaten; höchstens 70 Arbeitstage im Kalenderjahr; mindestens 2 freie Wochenenden im Monat |
| `grenzregel` | ja | höchstens 20 Wochenstunden |
| `besetzungsregel` | ja | mindestens N Personen; mindestens N mit Qualifikation; mindestens x % mit Qualifikation; höchstens x % Hilfskräfte; Verhältnis A:B |
| `paarregel` | ja | A nur zusammen mit B |
| `musterregel`, `blockregel`, `verteilungsregel`, `wunschregel` | ja, gerechnet in `server/lib/regelbaukasten-erweitert.mjs` (`pruefeRegel`, WP-I3, Plan 5.2); genutzt von der Vorgaben-Verwaltung (`server/lib/vorgaben.mjs`, Testlauf); wirkt noch in keiner Planungsfunktion (WP-I5 offen, `server/lib/vorgaben.mjs`, Kopfkommentar) | Folge-/Blockmuster, Verteilung, Wünsche |
| `bestandsregel` und Bestandseinträge mit Art von oben | vom Bestandscode | die bisherigen Prüfungen |

Zeiträume der Zählregel: rollierend in Tagen, Wochen, Monaten (endet am Stichtag, der Stichtag zählt mit), Kalendermonat, Kalenderjahr. Zwei Ereignisse am selben Tag sind eines. Monatsrechnung folgt dem Kalender (Zwölf Monate bis 31.03.2026 beginnen am 01.04.2025; Schaltjahr und Monatsenden sind getestet).

Die Auswertung liefert immer einen von vier Zuständen:

| Zustand | Bedeutung |
|---|---|
| `erfuellt` | gerechnet, in Ordnung |
| `verletzt` | gerechnet, Grenze verletzt; mit Befund |
| `offen` | **nicht bewertbar**, weil Daten fehlen — nie „erfüllt". Gleiche Bedeutung wie `offen` in `aufgabeGedeckt()`. Der Befund ist ein Hinweis, der sagt, was fehlt. |
| `nicht_anwendbar` | außerhalb der Gültigkeit, Prüfstatus wirkt nicht, oder die Voraussetzung (Paarregel: niemand mit A) liegt nicht vor |

## 3. Metadaten der Registry (Registry Light)

Jeder Eintrag in `REGELN`:

| Feld | Inhalt |
|---|---|
| `id` | stabile Kennung, Form `AZ-RUHE-01` (Großbuchstaben/Ziffern, Endung zweistellig); wird nie umgenutzt |
| `bezeichnung` | Name in der Sprache der Anwender |
| `typ` | Regelart (siehe 2) |
| `ebene` | `bund`, `land`, `tarif`, `betrieb` — dieselben Ebenen wie `EBENEN` in `regelwerk.js` |
| `quelle`, `fundstelle` | Norm bzw. Dokument und Stelle (`ArbZG`, `§ 5 Abs. 1`). Betriebliche Festlegungen behaupten keine Rechtsquelle. |
| `gueltigAb`, `gueltigBis` | Gültigkeit; `null` = offen. Ohne Datum gilt eine Regel mit Grenzen **nicht** (fail-closed). |
| `pruefstatus` | siehe 5 |
| `geprueftAm`, `regelstand` | wann zuletzt geprüft; zu welchem `REGELSTAND` sie gehört (`null` bei vorläufigen) |
| `quellenURL`, `testIDs`, `reviewDatum` | optional (T-13): https-Adresse der Primärquelle, Kennungen der Tests/Fachtestfälle (`FACH-10` oder Testdatei), ISO-Datum der letzten Quellenprüfung. Ihre Form prüft `pruefeRegister`; gefüllt sind sie bisher für die ArbZG-Regeln mit festem Paragrafen und `AZ-NACHT-AUSGLEICH-01` — für die übrigen ist das eine offene Lücke, keine Prüfaussage |
| `scope` | `branche`, `bundesland`, `beschaeftigungsmodell` (je `null` = gilt für alle) |
| `hoechsteStufe` | Obergrenze der Bewertung dieser Regel (`null` bei Bestand: der Bestandscode entscheidet) |
| `folge` | getrennt von der Bewertung (siehe 4) |
| `parameter` | die Zahlen und Zeiträume der Regel |
| `anzeige` | nur Bestand: der bisherige Wortlaut der Rechtsquellen-Tabelle (`RECHTSQUELLE`) — wird aus dem Register erzeugt, ein Test beweist, dass er unverändert ist |

**Fundstellenpflicht (T-13).** Eine Regel der Ebene `bund`, `land` oder `tarif` mit Status `verified` oder `legacy_verified` muss eine `fundstelle` nennen; `pruefeRegister` meldet sonst „geprüft ohne Fundstelle“. Stand 2026-12-24 tragen 37 Regeln keine Fundstelle (`regelregister.test.js`, Ausnahmeliste mit Begründung): sechs betriebliche Bestandsregeln, 24 vorläufige betriebliche/Branchenregeln (inkl. `BEREITSCHAFT-RUHE-01` sowie der zwölf vorläufigen BE-12-Branchenregeln `TOUREN-*`, `LAGER-*`, `REVIER-*`, `WECHSEL-*`), sechs vorläufige Regeln mit genannter Quelle ohne Stelle (PPP-RL, DGUV V3, vier Tarifvorlagen) und `BES-FACHKRAFT-01`. Letztere wurde von `legacy_verified` auf `provisional` herabgestuft (Landesnorm je Bundesland nicht benannt); sie fällt damit aus dem Regelstand 2026.09, die Planprüfung selbst ist unverändert. Fundstellen werden nicht aus Vermutung ergänzt.

Die Bestandseinträge tragen als Parameter die **vorhandenen Konstanten** (`RUHEZEIT_GESETZ`, `HOECHST_TAG`, `FREIE_SONNTAGE_MIN` …), nicht neue Zahlen daneben.

## 4. Bewertung und Folge sind zwei Dinge

- **Bewertung** (Stufe): `hinweis` · `achtung` · `recht` (Rechtsverstoß). Namen aus `warnstufen.js`; keine neuen wie BLOCK/WARN.
- **Folge** (was danach geschieht): `keine` · `bestaetigung` · `nachweis` · `berechnung` · `bericht` · `freigabe`.

Ohne eigene Folge gilt E-19: Hinweis wird nur angezeigt (`keine`), Achtung und Rechtsverstoß verlangen eine Bestätigung (`bestaetigung`). Eine Regel kann eine andere Folge nennen (z. B. `nachweis`), ohne ihre Stufe zu ändern. Es gibt keine Sperre; auch die Folge `freigabe` ist nur vorbereitet (Mitbestimmungs-Workflow), nicht gebaut.

## 5. Prüfstatus

| Status | Wirkung | Bedeutung |
|---|---|---|
| `verified` | voll | an der Primärquelle geprüft, mit Fundstelle |
| `legacy_verified` | voll | Bestand, bereits geprüft und im Regelstand; Umstellung **verhaltensneutral** |
| `provisional` | höchstens **Hinweis** | plausibel, aber noch nicht an der Primärquelle geprüft |
| `watchlist` | keine | beobachtet, wirkt zur Laufzeit nie |
| `deprecated` | keine | abgelöst |

`begrenzeStufe(regel, stufe)` ist die einzige Stelle, die entscheidet: vorläufig → höchstens Hinweis; watchlist/deprecated/unbekannt → kein Befund; geprüft → höchstens `hoechsteStufe`; eine Regel, die nicht im Register steht, bleibt unberührt (Bestandspfad).

## 6. Regel-ID und REGELSTAND

Zwei Fragen, zwei Antworten — sie ersetzen sich nicht:

- **`REGELSTAND`** (`version`, `stand`, `quellen`): *Welche Gesamtfassung des Regelwerks gilt?* Er wird im Bestätigungsprotokoll mitgeschrieben (E-20) und ist unverändert.
- **Regel-ID**: *Welche Regel, aus welcher Quelle, an welcher Fundstelle, mit welchem Prüfstatus?* Das Bestätigungsprotokoll hält zusätzlich `regelIds` je Eintrag fest; die bisherige Form der `befunde` ist unverändert (getestet).

`version`/`stand` bezeichnen den **Rechtsstand der Prüflogik** und stehen in jedem Protokolleintrag (E-20); `quellen` ist der erklärte Umfang. Wird nur die Quellenliste vervollständigt, ohne dass sich eine Prüfregel ändert, bleibt die Version, und `quellenstand` (Datum) hält die Korrektur fest. Ändert sich eine Prüfregel, wird die Version hochgezählt wie bisher. Die am 22.10.2026 nachgetragenen Quellen wirkten schon in 2026.09.

Eine Regel gehört über `regelstand` zu einer Fassung. `regelstandAbdeckung()` zeigt, wo `REGELSTAND.quellen` und das Register auseinanderliegen (Auskunft, kein Fehler).

## 7. Eine neue Regel hinzufügen

1. **Recherche** (Gesetz, Tarif, Behörde, Merkblatt).
2. **Anforderung** in einem Satz: wer, wann, was zählt, was passiert.
3. **Primärquelle prüfen** (Gesetzestext/Veröffentlichung selbst, nicht Sekundärquelle). Fundstelle notieren. Nicht belegt → nur `provisional` mit `pruefhinweis` oder auf die Watchlist.
4. **Geltungsbereich**: Branche, Bundesland, Beschäftigungsmodell, Gültigkeit.
5. **Regelart** wählen. Passt keine, ist das eine Entscheidung über den Baukasten — nicht über eine zweite Maschine.
6. **Testfälle zuerst**: knapp darunter, genau erreicht, knapp darüber, fehlende Daten, Randdaten.
7. **Eintragen** in `src/regelregister.js` (Form siehe 3).
8. **Regression**: `npm run pruefung`; bestehende Tests bleiben unverändert grün.
9. **Regelstand** aktualisieren (`REGELSTAND` in `regelwerk.js`; `regelstand` der Regel), erst wenn die Regel `verified` ist.

Eine neue Regel hebt nie stillschweigend eine bestehende auf (Priorität der Quellen: ausdrückliche Entscheidung, neueste Gesamtspezifikation, aktueller Plan, tatsächlicher Code, ältere Dokumente).

## 8. Quellen prüfen

- Erst die Primärquelle (Gesetz im Internet, Bundesgesetzblatt, Tarifvertrag, Behördenseite), dann Kommentare. Sekundäre Analysen (auch externe Gutachten und KI-Recherchen) sind Hinweise, keine Quelle.
- Zahlen, die sich jährlich ändern (Mindestlohn, Minijob-Grenze), nicht in Regeln festschreiben, solange die Pflege nicht geklärt ist.
- Fundstelle, Prüfdatum und Prüfer in der Regel festhalten. Ungeklärtes bleibt `provisional`.

## 9. Watchlist

`docs/legal/WATCHLIST.md` — **nur Dokumentation**. Kein Code liest sie. Ein Eintrag erzeugt zur Laufzeit nie einen Befund. Wird ein Thema belegt und gewollt, wird es zur Regel (Schritt 7), nicht „aktiviert".

## 10. Regression verhindern

- `pruefungen/hilfen/rechtsquelle-vorher.json` hält die frühere Rechtsquellen-Tabelle fest; der Test vergleicht sie mit der aus dem Register erzeugten.
- Jeder Schutzbefund (`schutzBefunde`) muss eine Registerregel haben.
- Bestandsregeln werden nicht begrenzt (`begrenzeStufe` lässt sie durch) und nicht vom Baukasten gerechnet.
- Alle vorhandenen Prüfungen (`pruefung:regeln`, `pruefung:warnen` u. a.) laufen unverändert.

## 11. Spätere Branchenpakete

Das Register trägt `scope.branche`. Ein Branchenpaket ist eine Gruppe von Regeln mit diesem Bereich, kein neuer Code. Seit WP-19 stehen Branchenregeln in `server/lib/branchenkatalog.mjs` (`REGELN_BRANCHEN`, im Register Teil von `REGELN`); jede gehört zu einem Modul aus `server/lib/branchenmodule.mjs`, ist bis zur Nutzerentscheidung vorläufig (höchstens Hinweis, `branchenregel()` erzwingt es) und wirkt nur, wenn das Modul im Betrieb eingeschaltet ist. Module und vorläufige Akzeptanzkriterien: `docs/acc45/wp19-module.md`. Zuerst vorgesehen: ambulante Pflege, sobald der Pilot bestätigt. Vorbereitet, nicht gebaut: Mitbestimmungs-Workflow (Folge `freigabe`).

## 12. Warum eine vorläufige Regel nie einen Rechtsverstoß erzeugt

Ein Rechtsverstoß heißt: „das Gesetz wird gebrochen" und löst Bestätigung, Begründung und Protokoll aus. Das darf CENTRIC nur behaupten, wo es die Quelle selbst geprüft hat. Eine vorläufige Regel ist eine Annahme; sie darf auffallen (Hinweis), aber nicht beschuldigen. Deshalb ist die Begrenzung keine Konvention, sondern in `begrenzeStufe` erzwungen und über alle vorläufigen Registereinträge getestet.

---

## Anhang A — Entwurf der Integration (Phase B)

**Erweiterte Strukturen:** Registry (`regelregister.js`), Baukasten (`regelbaukasten.js`), Beschäftigungsmodell (`beschaeftigung.js`, optionales Personenfeld `beschaeftigungsmodell` und `stundenGrenzeMonat`), Abwesenheitsarten in `ABW`, `regelId` an Befunden und `regelIds` im Bestätigungsprotokoll.

**Berührte Dateien:** `src/App.jsx` (Tabelle aus Register, `regelId`, Personalblatt, ABW, Antragslisten), `src/warnstufen.js` (`regelIds`), `server/lib/rechte.mjs` (zwei private Personenfelder), `package.json` (Skripte).

**Nicht berührt:** `src/regelwerk.js`, `src/tarifwerke.js`, Server-Speicherformat, Betriebs- und Tarifvorlagen, Deploy- und Infrastruktur.

**Migration:** keine Datenmigration. Neue Personenfelder sind optional; ohne sie gilt die Ableitung Vollzeit/Teilzeit. Unbekannte Modell- oder Abwesenheitskennungen aus einer neueren Fassung brechen nichts (`abwArt()` fällt zurück).

**Abwesenheitsarten:** `elternzeit`, `pflegezeit`, `familienpflegezeit`, `arbeitsverhinderung`, `mutterschutz`, `ehrenamt` (Feuerwehr/THW), `personalvertretung`, `berufsschule`, `atzfreistellung` — jeweils `selbst: false` (Beschäftigte beantragen sie nicht in der App), mit Norm. Das Feld `bezahlt` kennt drei Zustände (`true`, `false`, `"ungeklaert"`); die neuen Arten stehen auf `ungeklaert`, siehe Anhang C. CENTRIC rechnet keinen Lohn. Untersuchungs- und Stillzeiten (MuSchG) sind als Abwesenheit nicht abgebildet.

## Anhang B — Bewusst nicht als Regel

| Thema | Warum nicht |
|---|---|
| „Aufzugswärter je Schicht" | TRBS 3121 verlangt Erreichbarkeit/Notfallorganisation, keine Dauerbesetzung. |
| Brandschutzhelfer 5 % je Schicht | ASR A2.2: „in der Regel" 5 %, Bedarf nach Gefährdungsbeurteilung. Nur als vorläufiger Richtwert-Hinweis (`QUOTE-BRANDSCHUTZ-01`). |
| § 50 AMG: „Person anwesend, solange geöffnet" | Keine automatische Minutenbesetzung; höchstens vorläufig, derzeit nicht eingetragen. |

## Anhang C — Nachbesserungen nach dem ersten Bericht (Oktober 2026)

**Eine Schutzquelle für Planprüfung und Warndialog.** `schutzEinsatz()` in `src/regelwerk.js` setzt aus `schutzBefunde()` die Bewertung (Verbot → Rechtsverstoß, Pflicht auf Verlangen oder Ausnahme → Achtung). `pruefen()` (Prüfansicht) und `hindernisBefunde()` (Warndialog) lesen beide dort. Vorher kannte der Warndialog Jugendarbeitsschutz, Mutterschutz und SGB IX nicht — dieselbe Einteilung war in der Prüfansicht ein Befund und beim Einteilen unauffällig. Test: `pruefungen/konsistenz.test.js`.

**Nicht bewertbar ist nie erfüllt.** `aufgabeGedeckt()` meldet bei einer Aufgabe ohne Qualifikation `gedeckt: true, offen: true`. `pruefen()` übersprang das bei `gedeckt` und zeigte nichts; der `offen`-Zweig (`schwere: "warn"`) war unerreichbar. `aufgabeSchwere()` entscheidet jetzt: gedeckt und bewertbar → kein Befund, offen → Hinweis „nicht prüfbar", nicht gedeckt → Rechtsverstoß-Farbe. Der Zweig war also nicht überflüssig, sondern der Kontrollfluss falsch.

**Entgeltstatus.** `bezahlt` wird nur noch über `entgeltStatus()` (`src/abwesenheitsarten.js`) gelesen: `true` → bezahlt, `false` → unbezahlt, alles andere → ungeklärt, nie wie unbezahlt behandelt und nicht als Wahrheitswert gelesen (eine nichtleere Zeichenkette würde sonst gutgeschrieben). Das Stundenkonto (`istStunden`) schreibt für ungeklärte Tage nichts gut, zählt sie (`ungeklaert`) und die Prüfansicht meldet „Entgeltstatus der Abwesenheit nicht geklärt". Bestehende Arten sind unverändert.

**Regelstand und Register.** `REGELSTAND.quellen` wurde um die bereits wirkenden Quellen ergänzt (EFZG § 3, SGB V § 74 · SGB IX §§ 164, 207, Landesheimpersonalverordnung). `regelstandAbdeckung()` erkennt SGB-Bände jetzt einzeln. Ein Test verlangt, dass jede Quelle einer wirkenden Regel im Regelstand steht, und führt die zwei dokumentierten Ausnahmen (GewO § 34a hängt an den Qualifikationen des Betriebs, MiLoG § 17 an `aufbewahrung.js`).

**Fahrzeit, PPP-RL, Tarifvorlagen.** Eine Registerzeile je Regelgruppe mit Kennung und Quelle (`FAHRZEIT-*`, `PPPRL-01`, `TARIF-*`). Die Parameter verweisen auf die Konstanten der Module, die Tarifzeilen werden aus `TARIFWERKE` abgeleitet. Die Rechner bleiben in `fahrzeit.js`, `ppprl.js`, `tarifwerke.js`. Die Zeilen sind `provisional`, weil diese Quellen noch nicht im Regelstand stehen — eine ehrliche Auskunft, keine Abstufung der Berechnung.

**Aufbewahrung (nur Dokumentation).** Rechnungen und Buchungsbelege acht Jahre (§ 147 Abs. 3 AO), Bücher, Inventare, Jahresabschlüsse zehn, Handels- und Geschäftsbriefe sechs. Geändert: `rechtliches/verarbeitungsverzeichnis.md` (Kundenrechnungen) und ein Kommentar in `App.jsx`. CENTRIC löscht keine Rechnungen selbst (`aufbewahrung.js`: sie liegen beim Betreiber); es gibt keine neue Löschlogik. Vor Veröffentlichung von der Steuerberatung bestätigen lassen.

## Anhang D — Begriffe

- „Verstoßregel" kommt weder im Plan, noch im Code, noch in E-19 bis E-21 vor. Kein Handlungsbedarf; im Code und in den Entscheidungen heißen die Bewertungen Hinweis, Achtung, Rechtsverstoß.
- „Blockregel" (Plan 5.2) meint einen Block zusammengehöriger Tage („Samstag und Sonntag dieselbe Dienstart"), nicht Blockieren. Seit E-19 sperrt CENTRIC nichts; der Name kann trotzdem missverstanden werden (etwa als „Regel, die blockiert"). **Spätere Namensentscheidung**, z. B. „Tagesblockregel" oder „Zusammenhangsregel". In diesem Schritt wird nichts umbenannt; die Regelart `blockregel` wird in `server/lib/regelbaukasten-erweitert.mjs` gerechnet (WP-I3).

## Anhang E — Prüfstatus der Quelle und Laufzeit eines Bestandsrechners

`provisional` sagt, wie gut die **Quelle** geprüft ist, und bremst neu eingeführte Regeln auf Hinweis. Fahrzeit, PPP-RL und Tarifvorlagen rechnen aber längst in getesteten Modulen. Ihre Registerzeilen tragen deshalb `laufzeit: "bestand"`: `begrenzeStufe()` stuft sie nicht herab, ihre Stufe bestimmt weiter das Modul (das das Register nicht einmal importiert). Watchlist und deprecated wirken weiterhin nicht. Test: `pruefungen/laufzeit.test.js`.

## Anhang F — Nicht Bestandteil dieses Stands, Follow-up

**Umgesetzt:** Registry Light, Prüfstatus, Quellenstand, Zähl-/Grenz-/Besetzungs-/Paarregel, gemeinsame Schutzprüfung, Korrektur „nicht bewertbar", Beschäftigungsmodelle, erweiterbare Abwesenheitsarten mit ungeklärtem Entgelt, Registerzuordnung für Fahrzeit, PPP-RL und Tarifvorlagen. **Vorbereitet:** Folge `freigabe` (Mitbestimmung), Branchenbereich im Geltungsbereich. **Geplant/später, nicht Teil des Codes:** Musterregel, Blockregel, Verteilungsregel, Wunschregel; Branchenpakete (zuerst ambulante Pflege, nach Pilotbestätigung); Mitbestimmungsworkflow. Das Register dokumentiert Quellen und Prüfstände; es ersetzt keine individuelle Rechtsprüfung und behauptet keine vollständige Branchen- oder Rechtskonformität.

**Konsolidierte Follow-up-Liste** (die einzige; nichts davon ist umgesetzt):

| Follow-up | Bereich | Primärquellenprüfung |
|---|---|---|
| Quellen der `provisional`-Registereinträge prüfen und aufwerten (Werkstudent, kurzfristige Beschäftigung, Brandschutzhelfer-Richtwert, Elektrofachkraft-Kopplung, Geburtsdatum-Meldung) | Registry | ja |
| PPP-RL: Richtwerte und Mindesterfüllung an der Richtlinie des G-BA prüfen | PPP-RL | ja |
| Fahr-/Lenkzeit: Grenzen gegen VO (EG) 561/2006 in der Fassung der VO (EU) 2020/1054 und FPersV prüfen | Fahrzeit | ja |
| Tarifvorlagen: Werte gegen die aktuellen Tarifabschlüsse prüfen (Stand der Vorlagen 2026-08) | Tarife | ja |
| Fahrzeit, PPP-RL, Tarife in den Regelstand aufnehmen (danach `provisional` auflösen) | REGELSTAND | ja |
| Entgeltwirkung der neun neuen Abwesenheitsarten klären | Stundenkonto | ja (Tarif, Lohnbuchhaltung) |
| Watchlist-Einträge verifizieren (`docs/legal/WATCHLIST.md`) | docs/legal | ja |
| Aufbewahrungsfrist Kundenrechnungen (acht Jahre, § 147 Abs. 3 AO) von der Steuerberatung bestätigen | Verarbeitungsverzeichnis | ja |
| Naming „Blockregel" (meint einen Tagesblock, nicht Blockieren) | Begriffe | nein |
| Branchenpakete später nach Kundenbedarf, zuerst ambulante Pflege nach Pilotbestätigung; Mitbestimmungsworkflow | Roadmap | ja (je Branche) |
| Bereinigung von `marketing/` auf `main` (35 Dateien; Inhalt liegt auf `marketing/material`) in einem eigenen Cleanup-PR, nicht in #7 | Repository | nein |

## Anhang G — Datenschutz und Fail-open (nach dem Review) — ÜBERHOLT

> **Überholt seit WP-11 (2. November 2026), maßgeblich ist Anhang H und `RECHTEMATRIX.md`.** Es gibt kein
> `PERSON_PRIVAT` mehr (die Positivkataloge in `server/lib/sicht.mjs` entscheiden), und das Betriebsratsprotokoll
> zeigt weder Datum noch Dienst noch Bestätigungszeit, sondern nur Zählwerte je Monat, Regel und Stufe. Der frühere
> Wortlaut ist hier nicht mehr wiedergegeben, damit er nicht für den aktuellen Stand gehalten wird.

- **Fehlendes Geburtsdatum** (gilt weiter, präzisiert): Ist es leer oder ungültig (auch ein Tag wie der 30.02.), meldet die Schutzprüfung bei einem Dienst, den Jugendliche nicht leisten dürften (zwischen 20 und 6 Uhr oder über 8,5 Stunden), „nicht bewertbar" als Hinweis (`JARBSCHG-DATEN-01`, vorläufig, höchstens Hinweis) — seit WP-11 auch für die Schichtverantwortung (Einsatzregel `alterNichtBewertbar`).


## Anhang H — Zusammenführung mit Kette B (WP-11, Stand 2. November 2026)

Dieser Anhang ersetzt die Aussagen von Anhang G, wo sie abweichen. Maßgeblich für Lese- und Schreibrechte ist
`RECHTEMATRIX.md` (Fußnoten ²¹–²⁵) mit ihren Prüfungen.

**Rechtsstand, Quellen, Datum.** Die Prüflogik rechnet nach `REGELSTAND.version` **2026.09** (Rechtsstand
`stand` **2026-09-09**); die Quellenliste wurde am **2026-10-22** vervollständigt (`quellenstand`), ohne dass sich eine
Prüfregel änderte. Jede Regel im Register trägt Quelle, Fundstelle, Prüfstatus, `geprueftAm` und Gültigkeit; der
Regelstand steht in jedem Protokolleintrag. Gesetzesänderungen nach dem 09.09.2026 sind nicht berücksichtigt, solange
`REGELSTAND` nicht neu gesetzt ist; die Beobachtungsliste steht in `docs/legal/WATCHLIST.md`.

**Grenzen der automatischen Bewertung.** CENTRIC prüft einen erklärten, begrenzten Umfang (`REGELSTAND.quellen`) und
leistet **keine Rechtsberatung**. Ein Plan ohne Befund ist nicht „rechtssicher", sondern ohne Befund in diesem Umfang.
Was nicht bewertbar ist (etwa ein fehlendes Geburtsdatum), meldet die Prüfung als „nicht bewertbar", nie als
„erfüllt". Vorläufige Regeln (`provisional`) erzeugen höchstens einen Hinweis. Tarifliche und betriebliche Vorgaben
gibt der Betrieb vor; ihre Richtigkeit prüft CENTRIC nicht. Betriebsvereinbarungen, behördliche Ausnahmen (§ 15
ArbZG) und Einwilligungen (§§ 5, 6 MuSchG) kennt die Anwendung nur, soweit der Betrieb sie als Grund bei einer
Bestätigung angibt — sie werden nicht geprüft.

**Eine Schutzprüfung.** `schutzEinsatz` (`server/lib/schutzpruefung.mjs`) ist die einzige Bewertung für
Jugendarbeitsschutz, Mutterschutz, Schwerbehinderung und die neutralen Einsatzregeln. Sie wählt den Datenweg
(Rohdaten mit Fundstelle für Planung und Leitung, Einsatzregeln ohne Merkmal für die Schichtverantwortung, ohne
Einsatzregeln sperrend) und bewertet: hart → Rechtsverstoß und **sperrt**, weich → Achtung, nicht bewertbar → Hinweis.
Planprüfung, Warndialog, Ersatzsuche und der Server lesen sie; `src/regelwerk.js` reicht sie nur weiter. Ein fehlendes
Geburtsdatum wird auch für die Schichtverantwortung als neutrale Regel `alterNichtBewertbar` abgeleitet
(`server/lib/planungsregeln.mjs`). Prüfung: `pruefungen/schutzpruefung-eine.test.js`.

**Warnen oder sperren.** Bis zur Fachentscheidung gilt die strenge Variante des Integrationsstands: Sperrend sind
harte Schutzbefunde, „nicht im Bestand", keine Nacht, kein Alleindienst, Höchstzahl Dienste je Woche, gesetzliche
Qualifikationen, Einweisung je Gerät und Ruhezeit unter 11 Stunden (`BEFUND_KATALOG.sperrt`,
`server/lib/bestaetigungen.mjs`; die Oberfläche liest dieselbe Spalte als `SPERR_REGELN`). Eine sperrende Regel lässt
sich nicht bestätigen. Der Server weist sperrende Einteilungen aus der Schutzprüfung und „nicht im Bestand" selbst ab
— ausdrücklich gesetzte (Dienstart aus dem neuen Stand, unbekannte sperrt) und mittelbar entstehende: Ändern sich
Dienstzeiten, Schichtfolge, Versatz oder Zugehörigkeit, rechnet er die nächsten 120 Tage für geschützte Personen nach
und weist ab, wenn ein sperrender Befund neu entsteht (Review F2; Teilzeit und Posten vereinfacht, im Zweifel streng;
Altbestand blockiert nicht). Ruhezeit, Einschränkungen, Qualifikationen und Einweisungen setzt bisher nur die
Oberfläche durch (offen).

**Fachprüfungen auf dem Server (WP-22, überholt den letzten Satz).** Die Prüfung einer Einteilung steht jetzt in
`server/lib/fachpruefung.mjs` (`einteilungsBefunde`) — eine Fassung für Oberfläche (`hindernisBefunde` liest sie mit
dem Plan der Oberfläche) und Server (`server/lib/schutzdurchsetzung.mjs` mit einer Planrechnung aus Abweichungen,
Schichtfolge, Teilzeit und Abwesenheiten). Das Regelwerk liegt dafür in `server/lib/regelwerk.mjs`; `src/regelwerk.js`
reicht es weiter. Der Server setzt durch: Bestand, Schutz, Einschränkungen, gesetzliche und betriebliche
Qualifikationen (`QUAL-SPERRE-01` über `verbindlichkeit`), Einweisungen (`KOMP-EINWEISUNG-01`), Ruhezeit (`AZ-RUHE-01`, Gesetz und Vorgabe
des Betriebs), Tagesgrenze (`AZ-TAG-01`, § 3 ArbZG, je Dienst über zehn Stunden, Katalog `tagesgrenze` — nach Nutzerentscheidung nur
ein Hinweis: keine Bestätigung, kein Protokoll, keine Mitteilung; ob eine Regelung nach § 7 ArbZG den langen Dienst trägt,
verantwortet der Betrieb; Rufbereitschaft zählt nicht und unterbricht keine Ruhezeit) und Mindestbesetzung (`BES-MINDEST-01`, Katalog `untergrenze`, Achtung).
Nur **neue** Befunde zählen; sperrende werden abgewiesen, warnende brauchen einen neuen Protokolleintrag zu Person, Tag
und Regel im selben Speichervorgang, sonst antwortet der Server 409 mit neutraler Befundliste. **Grenzen:** Posten und
die Feiertagsanhebung der Mindestbesetzung rechnet nur die Oberfläche; der Durchschnitt nach § 3 Satz 2 ArbZG (acht
Stunden über sechs Monate) und Dienste in Folge (`folge`) prüft der Server nicht je Einteilung; die Verfügbarkeit der
Person und Teilzeit-Wochentage bleiben Hinweise der Oberfläche. Nachweis: `docs/acc45/wp22-nachweis.md`.

**Nachtruhe 20–6 Uhr (Review F3).** `JARBSCHG-14` und `MUSCHG-05` prüfen jede Überschneidung eines Dienstes mit 20
bis 6 Uhr — vorher nur „Nachtdienst" (über zwei Stunden zwischen 23 und 6) oder Beginn vor 6 Uhr, obwohl der Text „20
bis 6 Uhr" sagte. **Bekannte Grenze:** Die Ausnahmen nach § 14 Abs. 2 bis 7 JArbSchG und § 5 Abs. 2 MuSchG (20–22 Uhr
mit Einwilligung, ärztlicher Unbedenklichkeit und Genehmigung) bildet die Anwendung nicht ab; sie meldet dann einen
sperrenden Befund, der rechtlich zulässig sein kann. Ob eine Einwilligung hinterlegt werden soll, ist eine offene
Fachentscheidung. Der Prüfstatus beider Regeln bleibt Bestand (sie sperren); die Grenze steht in `pruefhinweis`.

**Nachprüfung WP-11 (F3-Fehlalarm).** Ein Spätdienst 13–21 Uhr für eine 17-Jährige wurde hart gesperrt, obwohl § 14
Abs. 2 Nr. 2 JArbSchG Jugendlichen über 16 Jahren im mehrschichtigen Betrieb Arbeit bis 23 Uhr erlaubt (Pflege-
Auszubildende). Jetzt (`jugendNachtBewertung`, `server/lib/schutzpruefung.mjs`): unter 16 Jahren sperrt jede
Überschneidung mit 20–6 Uhr (`JARBSCHG-14`); ab 16 Jahren sperrt 23–6 Uhr einschließlich eines Beginns vor 6 Uhr
(`JARBSCHG-14`), 20–23 Uhr meldet `JARBSCHG-14-02` — ohne Einstellung „Achtung" mit Bestätigungspflicht, mit der
Betriebseinstellung `jugendschutz.mehrschichtig` (seit 06.12.2026, N-08 b, nur `org.edit`: Leitung; die Planung sieht und berücksichtigt sie) einen Hinweis. Ob der Betrieb tatsächlich
mehrschichtig arbeitet, prüft CENTRIC nicht. **Bekannte Grenze:** Die Branchenfenster des § 14 Abs. 2 bis 7
(Gaststätten und Schaustellergewerbe bis 22 Uhr, Bäckereien und Konditoreien ab 5 Uhr bzw. über 17 Jahren ab 4 Uhr,
Landwirtschaft ab 5 oder bis 21 Uhr, Bewilligungen nach Abs. 6 und 7) sind nicht modelliert; ein Bäckereibeginn um
5 Uhr sperrt weiterhin. Mutterschutz: siehe den folgenden Absatz.
**Einwilligung nach dem Mutterschutzgesetz (Nutzerentscheidung, 3. November 2026).** An der Person lassen sich
Einwilligungen erfassen (`mutterschutzEinwilligungen`): Art „nacht“ (§ 5 Abs. 2, 20–22 Uhr) oder „sonntag“ (§ 6 Abs. 1),
Zeitraum ab/bis, optional „behördliche Genehmigung liegt vor“ (§ 28). Im Zeitraum wird der jeweilige harte Befund zum
Hinweis (`MUSCHG-05-02`, `MUSCHG-06-01`); Nachtarbeit nach 22 Uhr bleibt hart, außerhalb des Zeitraums ist alles wieder
hart. Schreiben nur Planung, Leitung und Kundenrolle (wie die Schutzmerkmale); der Server prüft die Form und setzt
`geaendertAm`/`geaendertVon`. Sichtbar wie die Schutzmerkmale; die Person selbst sieht ihre eigenen. Die
Schichtverantwortung bekommt Einsatzregeln mit Zeitraum, nur ab heute (`einsatzfensterBis22`, `sonntagFreigegeben`). Restrisiko: Diese Regeln entstehen heute nur aus dem Mutterschutz — bei Erwachsenen lässt sich aus ihnen auf ihn schließen (DSFA, Betriebsvereinbarung). Änderungen an Schutzangaben werden immer gespeichert; widersprechende bestehende Einteilungen meldet der Server Planung und Leitung (Nachprüfung 9717ddf).
Ob ärztliche Unbedenklichkeit und Genehmigung tatsächlich vorliegen und die Einwilligung nicht widerrufen ist, prüft
CENTRIC nicht — das verantwortet der Betrieb. Feiertage prüft die Schutzprüfung nicht gesondert.

**Betriebsratsprotokoll.** Abweichend von Anhang G: Der Betriebsrat bekommt nur Zählwerte je Monat, Regel und Stufe,
unter 3 als „<3"; jede Schutzregel — auch der Jugendarbeitsschutz — heißt dort `schutz` (Kette B behandelt das Alter
als Schutzmerkmal). Die eigene Person bekommt die Rohfelder `mutterschutz`/`schwerbehindert` nicht über die
Planungsansicht; die Schichtverantwortung nur neutrale Einsatzregeln. `PERSON_PRIVAT` gibt es nicht mehr — die
Positivkataloge in `server/lib/sicht.mjs` entscheiden.

**Beschäftigungsmodell.** `beschaeftigungsmodell` und `stundenGrenzeMonat` sind einmal definiert: in
`EIGENE_PERSON` (`server/lib/sicht.mjs`, damit in `PERSONENFELDER`/`VOLL_PERSON`); die eigene Person sieht sie,
Planung und Leitung lesen und schreiben sie, sonst niemand (RECHTEMATRIX ²³). Die Oberfläche bietet die Felder nur mit
`staff.edit` an.

---

## Anhang I — Statusvermerk 01.01.2027 (Branchenpakete, 6-Zustands-Modell, Regelregister)

Dieser Anhang dokumentiert die Betreiberentscheidung vom `01.01.2027` ergänzend zu Anhang H, ohne den bestehenden
Prüfstatus einzelner Registereinträge (`verified`, `legacy_verified`, `provisional`) pauschal auf `geprueft` hochzustufen.
Die eine Regelmaschine (`src/regelregister.js`, `server/lib/branchenkatalog.mjs`, `server/lib/regelbaukasten*.mjs`) bleibt
unverändert die einzige Bewertungslogik.

- **Zentrale Grundstruktur vs. kundenseitige Selbstverwaltung:** Verifizierte öffentliche Vorlagen und die Grundstruktur
  werden zentral gepflegt; betriebliche, tarifliche und landesrechtliche Einzelwerte verwaltet der Kunde selbst (**keine
  persönliche Betreiberfreigabe je Kunde**; Teilfreigaben je Regelgruppe; dauerhaftes Externbudget `0,00 €`).
- **6-Zustands-Parameter-Modell:** Fach-/Regelparameter werden künftig einheitlich in sechs Zustände eingeordnet:
  `zentral_geprueft`, `betrieblich_bestaetigt`, `nicht_anwendbar`, `noch_ungeklaert`, `abgelaufen`,
  `bewusst_nicht_vereinbart`. Offene oder nicht öffentliche Werte erzwingen keine globale Aktivierungssperre und bleiben
  bis zur Klärung im Hinweisbetrieb (`provisional`, `sperrt: false`).
- **`T1–T10`-Klassifikation (Tarifquellen-Klassifikationscodes, keine Tarifsätze):** Im Quelltext definiert in
  `server/lib/tarifdaten/quellen-klassifikation-2027.mjs` (`QUELLEN_KLASSIFIKATION_CODES`, Stand `2027-01-01`).
  `T1`–`T10` klassifizieren **Tarifquellen und offene Registerpunkte** (z. B. primärquellenverifiziert, öffentlich
  beschaffbar, kundenseitig zu bestätigen, nicht öffentlich, nicht einschlägig, Wiedervorlage, Drift, technische Lücke
  `T9 = 0`, Fachfreigabe `T10`) — es handelt sich ausdrücklich **nicht** um zehn konkrete Tarif- oder Lohnsätze.
  *(Historischer Stand `1cfbd06e4` führte die Einzeldefinitionen noch nicht separat im Repo.)*
- **Aufbewahrungs-Regelregister (`server/lib/regelregister.mjs`, nicht Planungsregeln):** Laut Betriebs-/Releasestand
  `01.01.2027` ist `CENTRIC_REGELREGISTER_WIRKSAM=true` seit **App `#220`** mit externem Hash-Anker
  (`REGISTER_ANKER_DATEI = "regelregister-anker.json"`, HMAC-Siegel) und Not-Aus (`CENTRIC_BETREIBER_FREIGABEN_NOTAUS`)
  aktiv. Im Repository-Quelltext (`server/lib/regelregister.mjs`, `server/lib/betreiber-freigaben-leser.mjs`,
  `docs/acc45/RELEASE-SCHALTER.json`) bleibt der Fail-Closed-Default **`false`**. **`CENTRIC_LOESCHWIRKUNG_FREIGABE` /
  `LOESCHWIRKUNG_FREIGEGEBEN` bleibt unverändert `false`** (keine produktive Löschwirkung für vorläufige Fristen, insb.
  `FN-01`, `FN-02`, `FN-32`).
- **Z5-Paketstatus `8/8` & Branchenregeln:** Alle 8 aktiven Branchenpakete (`industrie`, `pflege`, `sicherheit`, `klinik`,
  `ambulante_pflege`, `logistik`, `werk_objektschutz`, `komplexe_wechselschicht`) stehen in `server/lib/paketstand.mjs` /
  `server/lib/paketstand-basis.mjs` (`PAKET_FREIGABEN`) auf **Zustand 5**; 13 Pakete sind zurückgestellt, Freizeit/Sport
  liegt außerhalb des Umfangs. Alle 25 Einträge in `REGELN_BRANCHEN` (`server/lib/branchenkatalog.mjs`) bleiben bis zur
  persönlichen Verabschiedung von `G4/FN-34` auf `pruefstatus: "provisional"` / `hoechsteStufe: "hinweis"`.
- **Fachnachweise & Restpakete:** Vollständiger Einzelabgleich der 14 ausdrücklich genannten Fachnachweise (`1/14`
  abgeschlossen/entschieden [`FN-12`, 16 LRV weiter `wert: null`], `8/14` Hinweisbetrieb, `5/14` offen [`FN-01`, `FN-02`,
  `FN-16`, `FN-29`, `FN-32`]), `G4/FN-34` (offen) sowie `BP-PB35-REST-01..05` (inkl. `E7.2` JArbSchG § 13 hart seit
  `2026-12-31`) in [`docs/acc45/FACHNACHWEISE-ABGLEICH-2027-01-01.md`](acc45/FACHNACHWEISE-ABGLEICH-2027-01-01.md).
- **Wichtige Korrekturhinweise:** Bestehende Aussagen in Anhang H zu `CENTRIC_REGELREGISTER_WIRKSAM` oder einzelnen
  Schutzregeln dürfen nicht als pauschale `geprueft`-Aussage für vorläufige Branchenregeln gelesen werden; für
  `JArbSchG § 13` gilt seit `E7.2` (`2026-12-31`) verbindlich die harte 12-Stunden-Sperre für Jugendliche `< 18`.
