# Abgleich der Abschlussentscheidung vom 03.12.2026 mit dem Code (Lückenliste)

Grundlage: `docs/acc45/ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md`, Abschnitte 1 bis 9 (A-1 bis A-9), Code-Stand acc45 `c5803e6d`.
Bearbeiter: W8, nur Dokumentation, kein Produktcode. Jede Zeile wurde am Code nachgelesen (Datei:Zeile). Stichproben
habe ich zusätzlich selbst geprüft. Status: **umgesetzt**, **teilweise** oder **fehlt**. „Was fehlt“ nennt nur, was zur
Entscheidung noch fehlt. Schwerpunkt: A-5 bis A-8 und A-3 (P2-24 bis P2-31).

## Überblick

| Abschnitt | umgesetzt | teilweise | fehlt | Wichtigste Lücke |
|---|---|---|---|---|
| A-1 Kontowiederherstellung | 5 | 1 | 0 | Verfahren für Betriebe mit nur einer freigabeberechtigten Leitung |
| A-2 Wachbuch-Nachträge | 2 | 1 | 1 | Weg der Leitung mit Pflichtbegründung für ältere Nachträge; Schalter steht aus (heute 1 Tag) |
| A-3 Schichtmodelle (ohne P2-Tabelle) | 4 | 4 | 6 | Wirkung je Betrieb (Schalter global), Versionierung, Restore mit Schutz, P2-29/30/31 |
| A-4 P18 | 2 | 2 | 1 | Aktivierung je Betrieb mit dokumentierter Mitbestimmung |
| A-5 Lohnexport | 1 | 7 | 4 | Lohnart 1200 wählbar, Zuschlagsbasis, Storno/Neubuchung, eigene Aufbewahrung, Website-Texte |
| A-6 Arbeitnehmervertretungen | 1 | 5 | 1 | „Pausierung bei der Leitung verlangen“, BR/PR/MAV unterscheiden |
| A-7 Arbeitszeitrecht | 2 | 5 | 2 | Tarifbindung, R-1 bis R-10 als Fälle, Ausnahmemodell |
| A-8 Aufbewahrung | 4 | 8 | 3 | Frist je Eintragsart, Übergaben, Lohnunterlagen, Freigabeweg der Regeln |
| A-9 Kontaktformular | 2 | 1 | 0 | Pflichtfelder je Anliegen weichen vom Wortlaut ab |

**Sofort wirksame Widersprüche** (heute live oder bei jedem Einschalten wirksam):
1. **A-5, Website.** Sie bewirbt Lohnprogramm-Kompatibilität ohne echten Import (`website/build.py:920-921`, `:1527-1529`, `:138`). Der Lohnexport ist an (`server/lib/monatsabschluss.mjs:86`, `LOHNEXPORT_AN = true`).
2. **A-5/A-8, Aufbewahrung.** Lohnunterlagen laufen mit der Plandatenfrist ab (`server/lib/aufbewahrung.mjs:117`, `:310-322`). Eine eigene Regel fehlt.
3. **A-3, Planwirkung.** Der Schalter ist global (`server/lib/schalter.mjs:140`, `:159-172`). 01.02.2027 nur für Prüfbetrieb A ist nicht einstellbar: Wer die Wirkung einschaltet, schaltet sie für alle Betriebe ein.
4. **A-4, P18.** Einschalten nur global (`server/lib/entwurfsmodell.mjs:29`). Eine Aktivierung je Betrieb mit Mitbestimmungsnachweis fehlt.

## A-1 Kontowiederherstellung (E-7)

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| G-1 3 Eröffnungen je Zugang/Stunde, steigend bis 24 h, auch erfolgreiche, fail-closed | umgesetzt | `server/lib/schutz.mjs:476-481`; `server/lib/kontowiederherstellung-zugang.mjs:168`, `:256-260` | – |
| G-2 3 je Herkunft/Stunde | umgesetzt | `schutz.mjs:477`; `kontowiederherstellung-zugang.mjs:34-36` | Gezielte Pilot-Anpassung nicht vorbereitet (nur bei nachgewiesenen Fehlsperren gefordert) |
| G-3 ohne bestätigten Weg nur persönliche Prüfung/Rückruf, serverseitig | umgesetzt | `server/lib/kontowiederherstellung.mjs:339-344` | – |
| E7-1 Restore macht widerrufene Faktoren/Codes nie wieder gültig | umgesetzt (technisch) | `server/lib/kontowiderrufbuch.mjs:1-30`, `:74-86`; `server/lib/verlustbuch.mjs:15` | Nachweis „6 Schritte auf isolierter Kopie“ ist ein Ablauf, im Code nicht prüfbar; Nachweisdokument fehlt |
| E7-W 24 h, 15 min, zwei Freigebende mit frischem Faktor, keine Selbstfreigabe | teilweise | `kontowiederherstellung.mjs:70-83`, `:182-190`, `:312-338` | Gesondertes Verfahren für Betriebe mit nur einer freigabeberechtigten Leitung |
| E7-A Schalter `CENTRIC_KONTOWIEDERHERSTELLUNG` | umgesetzt | `kontowiederherstellung-zugang.mjs:59`, `:188`; `server/funktionen/einrichten.mjs:394-398` | – |

Hinweis: `server/lib/kontowiederherstellung-zugang.mjs` gilt für `grep` als Binärdatei; Suchen dort mit `grep -a`.

## A-2 Wachbuch-Nachträge

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Beschäftigte bis 7 Kalendertage | teilweise | `server/lib/schalter.mjs:174-190` (`CENTRIC_WACHBUCH_NACHTRAG_ALT`, aus; Tage 2–31, Vorgabe 7); `server/lib/modul-wachbuchweg.mjs:132-138` | Schalter aus, heute gilt 1 Tag. 7 ist nur die Vorgabe, nicht fest. Die Frist gilt für alle Rollen gleich. |
| Ältere Nachträge nur Leitung mit Pflichtbegründung | fehlt | `modul-wachbuchweg.mjs:59`, `:115-138` | Leitungsweg nach Fristablauf und Begründungsfeld |
| Keine Nachträge zu Nachträgen | umgesetzt | `server/lib/modul-wachbuch.mjs:80` | – |
| Keine Rückdatierung, Ursprung unverändert, Zeit und Autor vom Server | umgesetzt | `modul-wachbuch.mjs:81`; `modul-wachbuchweg.mjs:124`, `:159` | – |

## A-3 Schichtmodelle und Wirkungsstichtage (präzisiert E-9)

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Stichtag je Betrieb | teilweise | `server/lib/schalter.mjs:140`, `:159-172`; `server/lib/schichtmodell-sperre.mjs:5-19`, `:50-57`, `:70-90` | `CENTRIC_SCHICHTMODELL_WIRKUNG` und `…_AB` sind global. Je Betrieb wird nur der Beginn abgeleitet und festgeschrieben (`schichtmodellWirkungAb`). Es fehlt ein Stichtag oder eine Freigabe, die der Betreiber je Betrieb setzt. |
| frühestens 01.01.2027 | umgesetzt | `schalter.mjs:157`, `:161` | – |
| nur Monatserster eines nicht abgeschlossenen, nicht freigegebenen Monats | umgesetzt | `schalter.mjs:161`; `server/lib/fachpruefung.mjs:264-291` | – |
| nichts rückwirkend | umgesetzt | `server/lib/schichtzuordnung.mjs:209-222`; `fachpruefung.mjs:244-249` | – |
| Vorprüfung je Betrieb | teilweise | `werkzeug/schichtmodell-wirkungsbeginn.mjs:1-24`, `:133` | Nur als Werkzeug auf einer Datenkopie für den ganzen Bestand, kein Vorprüfweg je Betrieb |
| Stichtag dokumentiert | teilweise | `server/funktionen/einrichten.mjs:449-457`; `schichtmodell-sperre.mjs:98-107` | In `/einrichten` sichtbar; es fehlt ein Nachweis des Festschreibens (wer, wann, Grundlage) |
| 01.02.2027 nur Prüfbetrieb A | fehlt | `schalter.mjs:140`, `:165`; `schichtmodell-sperre.mjs:70-90` | Erlaubnisliste je Betrieb, fail-closed. **Vorbedingung für das Einschalten.** |
| Versionierte Fassungen mit Gültigkeitsbeginn, Historie bleibt | fehlt | `schichtzuordnung.mjs:12`, `:209-213`, `:241` | Fassungsliste mit `gueltigAb`. Heute überschreibt eine Änderung die Definition, bei einem laufenden Modell gibt es 403 `RUECKWIRKEND`. |
| Restore erhält geschützte Zuordnungen | fehlt | `schichtzuordnung.mjs:505-536`; `server/funktionen/daten.mjs:4084-4089`, `:4129-4130` | Variante B (geschützte Abschnitte aus dem jetzigen Stand übernehmen); heute gibt es nur Bericht und Protokoll |
| Außergewöhnliche Datenrettung über dokumentierten Weg | fehlt | `daten.mjs:4084-4086` | Eigener Ausnahmeweg (Leitung, Grund, Protokoll) |
| Selbstauskunft mit Zuordnungen und Modelldefinitionen | umgesetzt | `server/lib/auskunft.mjs:143-168`, `:278-279` | – |
| Keine Offenlegung unveröffentlichter Entwürfe | umgesetzt (W71, P2-31 B; geprüft W201) | `schichtfolge-teilrollen.mjs` `schichtfolgeFuerSicht` (`istEntwurfstag` für `mitarbeiter`); Test `imp6-teilrollen` E1–E3 | – |
| Keine Offenlegung fremder Modellzuordnungen | umgesetzt (W201, P2-29 B, nur bei Planwirkung) | `schichtfolge-teilrollen.mjs` `schichtfolgeFuerSicht` (alle Personen der Sicht, kein `null` als Zuordnungsmarke), `aenderungAusserhalbFenster` + `daten.mjs` (403 `AUSSERHALB_SICHTFENSTER`); Test `w201-p2-29-teilrollen` | Restkanal: Regeln über mehrere Tage am Fensterrand rechnen weiter mit dem wahren Plan (Ruhezeit am ersten Fenstertag −60 gegen −61 und am letzten +90 gegen +91, Ausgleichszeiträume über den Rand); vor AN mit dem Datenschutzbeauftragten (offen). Schreibsperre außerhalb des Fensters ist Folgerung, nicht Wortlaut von B: Betreiberbestätigung offen (ENTSCHEIDUNGSLISTE P2-29) |
| Unklare Zuordnung → neutraler Klärungsfall | umgesetzt (W71 P6 (7), P2-30 B; geprüft W201) | `einsatz.mjs` (`schichtmodellLageTeilrolle`), `schichtfolgeFuerSicht` (`{ l: "k" }`, `{ l: "u" }`); Test `w71-p6-lage-teilrollen` L1–L4 | – |

| P2 | Status | Beleg | Was fehlt |
|---|---|---|---|
| P2-24 (a) Pflege hinter Schalter | umgesetzt | `schalter.mjs:101`; `src/lib/schichtmodell-schalter.js:2` | – |
| P2-24 (b) Versionierung | fehlt | `schichtzuordnung.mjs:12`, `:209-213` | Fassungen mit Gültigkeitsbeginn (oben) |
| P2-25 Selbstauskunft | umgesetzt | `auskunft.mjs:143-168` | – |
| P2-26 Wiederherstellen | teilweise | `schichtzuordnung.mjs:519`; `daten.mjs:4087` | Variante B und Ausnahmeweg |
| P2-27 Stichtag | umgesetzt, aber global | `schalter.mjs:159-172`; `schichtmodell-sperre.mjs` | Je Betrieb (oben) |
| P2-28 Teilzeit/Urlaubskonto | umgesetzt | `fachpruefung.mjs:319-329`; `src/lib/fachlogik.js:1880` | – |
| P2-29 „eigene Zuordnung“ an Teilrollen | umgesetzt (W201, B) | `schichtfolge-teilrollen.mjs`, `daten.mjs`; Test `w201-p2-29-teilrollen` | Restkanal am Fensterrand (oben); DSB vor AN; Betreiberbestätigung der Schreibsperre |
| P2-30 Ersatzvorschlag Teilrollen | umgesetzt (W71 P6 (7), B) | `einsatz.mjs`, `fachpruefung.mjs` `schichtmodellLageTeilrolle`; Test `w71-p6-lage-teilrollen` | – |
| P2-31 Entwurfstage | umgesetzt (W71, B) | `schichtfolge-teilrollen.mjs` (`istEntwurfstag`); Test `imp6-teilrollen` E1–E3 | – |

P2-29 bis P2-31 wirken nur bei eingeschalteter Planwirkung. Sie müssen aber vor dem Einschalten gebaut sein.

**W201 (05.12.2026):** P2-30 B und P2-31 B waren seit W71 gebaut (Statuszeilen hier nachgezogen). P2-29 B ist jetzt gebaut,
ohne eigenen Schalter, weil alles nur bei `CENTRIC_SCHICHTMODELL_WIRKUNG` (live aus) wirkt. Bei AUS ist für Beschäftigte
nichts anders.
- `schichtfolgeServer` nennt alle Personen der Sicht mit Schichtfolge, an jedem Tag mit ihrem Dienst.
- `null` steht nur noch beim Entwurfstag (Beschäftigte) und beim Tag außerhalb der BR-Geltung, nie als Zuordnungsmarke.
- Außerhalb des Sichtfensters (heute −60 … +90 Tage) weist der Server Änderungen der Schichtverantwortung einheitlich ab
  (403 `AUSSERHALB_SICHTFENSTER`). Das geschieht vor jeder Schutzrechnung und unabhängig von Person und Zuordnung.
- Folge bei AN: Die Schichtverantwortung plant nur noch im Fenster, und Teilrollen sehen außerhalb des Fensters für niemanden
  einen Dienst (ENTSCHEIDUNGSLISTE P2-29, B).
- Restkanal: Regeln über mehrere Tage am Fensterrand rechnen weiter mit dem wahren Plan außerhalb des Fensters, weil die
  Schutzregel nicht abgeschwächt wird. Betroffen sind:
  - die Ruhezeit am ersten Fenstertag (heute −60 gegen den Dienst an −61);
  - die Ruhezeit am letzten Fenstertag (+90 gegen +91);
  - Ausgleichszeiträume über Wochen, die über den Fensterrand reichen.
  Die Antwort (200 oder 403 der Schutzregel) verrät dann, ob am Tag außerhalb ein kollidierender Dienst liegt. Das gilt nur
  für Personen und Bereiche, die die Rolle schreiben darf. Vor AN mit dem Datenschutzbeauftragten klären (offen).
- Vermerk: Die Schreibsperre der Schichtverantwortung außerhalb des Fensters bei AN ist eine Folgerung aus B, nicht der Wortlaut von B; sie braucht die **Betreiberbestätigung**. Der DSB-Punkt vor AN (Restkanal) bleibt offen.

## A-4 P18 Entwurfsmodell und Planfreigabe

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Erste Veröffentlichung benachrichtigt alle Betroffenen | teilweise | `server/lib/plan-mitteilungen.mjs:7-9`, `:80`, `:90-92` | Benachrichtigt werden nur Personen mit mindestens einem künftigen Dienst im Monat. Wer nur freie Tage hat, bekommt nichts. Zu klären, ob „alle Betroffenen“ diese einschließt. |
| Keine Benachrichtigung bei unverändertem Plan, kein Mehrfachversand | umgesetzt | `plan-mitteilungen.mjs:16-19`, `:88`; `server/lib/plan-veroeffentlichen.mjs:139-141` | – |
| Bereichssicht, nur mit Freigaberecht veröffentlichen | umgesetzt | `plan-veroeffentlichen.mjs:28-33`, `:73` | – |
| KI-/Algorithmus-Kennzeichnung nur bei Mitwirkung | teilweise | `plan-mitteilungen.mjs:24-26` (`HINWEIS_MITWIRKUNG` vorbereitet, nie ausgegeben) | Vermerk, ob Planer/KI mitgewirkt hat, und die Ausgabe daran gebunden |
| Aktivierung je Betrieb mit dokumentierter Mitbestimmung (keine bloße Checkbox) | fehlt | `server/lib/entwurfsmodell.mjs:29` (`ENTWURFSMODELL_AN = false`, global); `daten.mjs:2041` | Aktivierung je Betrieb, strukturierter Nachweis (Vertretungsart, Vereinbarung, Datum) |

Die übrigen P18-Teile (Sofortweg, Einsatzzusagen, Runden) sind in Arbeit bei W7 und werden von W10 geprüft; sie sind hier nicht einzeln abgeglichen.

## A-5 Lohnexport

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Lohnarten und Zuschlagsgrundlagen je Betrieb konfigurierbar | teilweise | `server/lib/rechte.mjs:635-641` („lohnarten hat noch gar keinen Editor“); `server/lib/isteinfrieren.mjs:442`; `src/app/aktionen/assistenz.js:166-169` | Editor für Lohnarten fehlt. `src/ansichten/lohnausgabe.jsx:108` behauptet „sie lassen sich je Betrieb anpassen“. Ein Feld für die Zuschlagsgrundlage fehlt. |
| Lohnart 1200 als Kontostand oder Monatszuwachs | fehlt | `isteinfrieren.mjs:825`; `src/lib/fachlogik.js:3501`, `:3716` | Fest auf Kontostand. Es fehlen die Wahl je Betrieb, ein Rechenweg für den Zuwachs und das Einfrieren der Wahl. |
| Zuschläge nach Anwesenheit, Arbeitszeit oder belegter Tarifgrundlage | fehlt | `server/lib/monatsabschluss.mjs:90-93` (nur `ZUSCHLAGSBASIS_HINWEIS`); `lohnausgabe.jsx:74`; P2-23 | Basis-Feld je Regel, Rechenweg, neuer Rechenstand. Heute fest Anwesenheit ohne Pausenabzug. |
| Quellen, Gültigkeit, Änderungen nachvollziehbar | teilweise | `src/tarifwerke.js:278-281`; `isteinfrieren.mjs:440-442` | Quelle/Gültigkeit je Lohnart und Regel, Änderungsverlauf von `setzeZuschlag`/`loescheZuschlag` |
| Keine erfundenen DATEV- oder Gesetzesvorgaben | umgesetzt (Rest) | `server/lib/lohnrechnung.mjs:90-95`; `lohnausgabe.jsx:103-108`; `src/handbuch-inhalt.js:327` | Die eigene DATEV-Aussage in `lohnausgabe.jsx:104-105` („zwei Formate … mit vorgeschriebenem Kopfsatz“) belegen oder streichen |
| Differenz ±, Storno/Neubuchung, bestätigte Fassung bleibt, Korrekturfassungen | teilweise | `monatsabschluss.mjs:647-678`, `:686-693`, `:527-530`, `:748-759` | Storno und Neubuchung samt Wahl gegenüber der Differenz. Differenz und Revisionen sind gebaut. |
| Veraltete Folgemonate kennzeichnen | teilweise | `isteinfrieren.mjs:875-878`; `fachlogik.js:3653-3654`; `monatsabschluss.mjs:601-608` | Nur eine Warnung beim Ansehen oder Bestätigen, nur Lohnart 1200. Es fehlen ein gespeicherter Status an exportierten Folgemonaten und eine Übersicht. |
| Zweite Freigabe als Standard; Ausnahmeweg für gesetzliche Berichtigung | teilweise | `rechte.mjs:265-269`; `monatsabschluss.mjs:484-496`, `:773-823`, `:192-198` | Der erste Lohnexport geht mit einer Person. Der Anlass „gesetzlich“ ist nur eine Kennzeichnung, kein eigener Weg. |
| Nicht reproduzierbare Zeilen → dokumentierte Klärung | teilweise | `monatsabschluss.mjs:570-573`, `:733-745`; `isteinfrieren.mjs:796-797` | Nur Sperre und Text. Es fehlt ein Klärungsvorgang mit Status, Ergebnis und Verlauf. |
| Kompatibilität erst nach echtem Import bewerben | fehlt (Verstoß) | `website/build.py:920-921`, `:1527-1529`, `:138` | Website-Texte entschärfen, bis ein Probeimport dokumentiert ist |
| Lohnunterlagen getrennt aufbewahren | fehlt | `server/lib/aufbewahrung.mjs:117`, `:310-311`, `:42-43` | Eigene Regel für Freeze, exportierte Revisionen und Exportnachweise |
| CENTRIC bleibt Lohnvorbereitung | weitgehend | `lohnausgabe.jsx:16-19`, `:117-120`; `website/build.py:1495-1498` | „Ein Klick zur Lohnbuchhaltung“ zurücknehmen (siehe oben) |

Stark ist der Korrekturkern (WP-16/16c: Freeze, Prüfsummen, Differenzexport, Zweitperson bei Korrekturen). Es fehlt vor allem die Konfiguration (Lohnarten, 1200, Zuschlagsbasis, Quellen).

Nachtrag S7 (W21, 03.12.2026; A-5 ersetzt E-29): Storno/Neubuchung (W9-Lohn 6, `CENTRIC_LOHN_STORNO`), gespeicherter Vermerk an exportierten Folgemonaten mit Übersicht `veralteteFolgemonate` (W9-Lohn 7, `CENTRIC_LOHN_FOLGEMONATE`) und zweite Freigabe beim ersten Export (W9-Lohn 5, `CENTRIC_LOHN_ZWEITE_FREIGABE`) sind gebaut, alle drei Schalter stehen aus. Bei Korrekturen ist die zweite Freigabe (andere Person als Beginn und Mitwirkende) ohne Schalter Standard. S7 ergänzt: Folgemonate werden auch gekennzeichnet, wenn eine Korrektur nur Kontostände ändert, ohne eine Lohnzeile zu ändern; Eigenschaftstests der Korrekturrechnung (`pruefungen/korrektur-eigenschaften-s7.test.js`). Offen bleiben Entscheidungen: die drei Schalter als Standard und der Ausnahmeweg für gesetzliche Berichtigungen bei Korrekturen.

## A-6 Arbeitnehmervertretungen

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Leserechte bleiben | umgesetzt | `server/lib/rechte.mjs:85`; `server/lib/sicht.mjs:1372`; `RECHTEMATRIX.md:652` | – |
| Standard aggregiert; Mindestgruppe 5, technisch, je Betrieb erhöhbar | teilweise | `server/lib/kleingruppe.mjs:15`, `:25-29`; `server/lib/br-auswertung.mjs:104`; `sicht.mjs:582` | k = 5 und `einstellungen.kleingruppeK` (nur erhöhbar) gebaut. Schreibprüfung seit W75 (`kleingruppe.mjs` `bestandKleingruppeFehler`: neu/geändert nur ganze Zahl 5–1000, sonst 422 `KLEINGRUPPE_UNGUELTIG`; `pruefungen/w75-kleingruppe-schreibweg.test.js`). Es fehlt das Eingabefeld. Der BR sieht den ganzen Plan je Person (`sicht.mjs:622`), der Standard ist also nicht rein aggregiert. Die Wortwahl stimmt (nirgends „gesetzliche Grenze“). |
| Schutz vor kombinierten Rückschlüssen | teilweise | `br-auswertung.mjs:33-45`, `:188-196`, `:240-258`, `:346-348` | Bestätigungszähler live, Differenz über zwei Abrufe (`sicht.mjs:575-577`, E-B3 offen). Kein allgemeiner Mehrfachabfrage-Schutz. |
| Datensparsame Lesesicht der Planungsvorgaben | teilweise | `server/lib/vorgaben.mjs:221-230`, `:62` (`VORGABEN_BETRIEBSRAT_LESEN = false`); `sicht.mjs:778` | Gebaut, aber aus. Der BR bekommt `[]`. |
| Protokollierung ohne Ergebniswerte | teilweise | `server/funktionen/daten.mjs:1643-1658`; `server/lib/ki-steuerung.mjs:36-37` | Erfolgreiche BR-Lesezugriffe werden nicht protokolliert (Zeile wer/wann/welche Ansicht, ohne Zahlen). W75: bewusst nicht gebaut — Betreiberfrage. A-6 verlangt nur „verhältnismäßige Protokollierung ohne Ergebniswerte“ (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 Z. 35), nicht ausdrücklich das Protokollieren von BR-Lesezugriffen. Protokollzeilen einer Person erreicht heute auch die Leitung (Auskunft Art. 15, `auskunft.mjs` `protokollZurPerson`); eine Aufzeichnung der BR-Tätigkeit, die der Arbeitgeber lesen kann, ist mitbestimmungs- und datenschutzrechtlich heikel. Zu entscheiden: ob, und wer liest (nur Betreiber bzw. BR selbst) |
| `CENTRIC_KI_BR_PAUSE` aus; Weg „Pausierung bei der Leitung verlangen“ | umgesetzt (W19, Zweig `w19/r15-pause`) | `server/lib/ki-steuerung.mjs` (`pauseVerlangen`, `mitVerlangenMitteilungen`); `src/ansichten/ki-steuerung.jsx`; `pruefungen/intelligence-steuerung-pause-verlangen*.test.js` | Schalter bleibt aus. Offen: Mail/Push der Mitteilung an die Leitung (heute an wie `krankmeldungEingegangen`), BR/PR/MAV-Bezeichnung (Zeile unten) |
| BR, Personalrat und MAV unterscheiden | fehlt | `src/lib/rollen.js:16`, `:51`; `src/main.jsx:35`, `:443`, `:575`; `server/lib/abwesenheitsarten.mjs:57` | Vertretungsart je Betrieb, Bezeichnung und Norm (BetrVG/BPersVG bzw. LPVG/MVG bzw. MAVO) in Rolle, Ansichten und Texten |

## A-7 Arbeitszeitrecht

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Konfigurierbare Regelarchitektur | teilweise | `server/lib/vorgaben.mjs:1-33`; `src/tarifwerke.js:1-38`, `:236`; `server/lib/bestaetigungen.mjs:45-81` | Datenmodell für gesetzliche Ausnahmen (`server/lib/regelwerk.mjs:283-285`: „noch kein Datenmodell“) |
| 11 h Standard; Ausnahmen nur mit prüfbarer Grundlage | teilweise | `regelwerk.mjs:292`, `:305-316`, `:322-333`; `bestaetigungen.mjs:60` | Ruhezeit erfüllt. Dienste über 10 h werden nur mit Hinweis zugelassen, ohne Grundlage (`bestaetigungen.mjs:72`). `jugendschutz.mehrschichtig` ist nur ein Merker (`rechte.mjs:1345`). |
| Ausgleich je Person nachvollziehen, Verstöße melden | teilweise | `regelwerk.mjs:497`, `:520-546`, `:603-621`; `src/lib/fachlogik.js:707-723` | Offene Ausgleichspflichten je Person (E-A4), Obergrenze für `ausgleichWochen` (`fachlogik.js:708`), aktive Meldung |
| Bereitschaft, Rufbereitschaft, Inanspruchnahme getrennt | umgesetzt | `server/lib/modul-bereitschaftsdienst.mjs:4-14`, `:47`, `:144-151` | Wirkung der Rufbereitschaft auf die Ruhezeit offen (R-7) |
| Arbeitszeitbewertung und Vergütung getrennt | umgesetzt (Modul) | `modul-bereitschaftsdienst.mjs:7-9`, `:144-151`; `src/tarifwerke.js:21-25` | Allgemeine Trennung in `lohnrechnung.mjs` nicht eigens geprüft |
| Keine Übertragung auf Nicht-Tarifgebundene | fehlt | kein Treffer für `tarifgebunden`/`tarifbindung`; `src/tarifwerke.js:255-281` (Tarifwerk je Betrieb) | Tarifbindungsmerkmal je Person oder Betrieb und Sperre tariflicher Abweichungen ohne Bindung (R-6) |
| Jugend- und Mutterschutz nicht per Einstellung umgehbar | teilweise | `server/lib/schutzpruefung.mjs:183-237`, `:293-307`; `bestaetigungen.mjs:46`; `server/lib/schutzdurchsetzung.mjs:1-30` | `jugendschutz.mehrschichtig` lockert ab 16 auf einen Hinweis (`rechte.mjs:1316-1347`). Gesetzlich gedeckt (§ 14 Abs. 2 JArbSchG), aber ohne Nachweis, und auch die Planung darf ihn setzen. |
| Lange Einsätze (24 h) dokumentierbar; Doku ≠ Prüfung ≠ Planung ≠ Ausnahme | teilweise | `server/lib/zeiterfassung.mjs:48-50`, `:181-185`, `:190`; `server/lib/zeitregeln.mjs:1-12` | 24 h Ist nur bei geplantem 24-h-Dienst. Die Dokumentation hängt an der Planung, ungeplante lange Einsätze sind nicht erfassbar. |
| R-1 bis R-10 an Fällen vorbereiten | fehlt | `docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md:366-378` (nur Fragen; Freigabe offen, `:12`, `:33`) | Je R-Frage ein Fallbeispiel bzw. Prüffall in `pruefungen/` (ohne Aktivierung) |

## A-8 Aufbewahrung und Datenschutz (FN-32)

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| FN-32 Modulprotokolle 24 Monate ab Erfassung | teilweise | `server/lib/branchenmodule.mjs:623` (`MODULPROTOKOLL_FRIST` 24, „vorlaeufig“), `:627`, `:695-714` | Fester Entwurfswert. Wachbuch und Objektbericht löscht der Lauf nicht (`branchenmodule.mjs:646`, `BEWACHV_FRISTTYPEN_BERECHENBAR = []`). |
| Nicht personenbezogene Nachweise: Nutzungsdauer + 24 Monate, je Eintragsart | fehlt | `branchenmodule.mjs:656-667`, `:867-869` | Frist je Eintragsart, Anker „Ende der Nutzung“, Trennung nach Personenbezug (Einträge tragen `von`) |
| Gesetzliche Pflichten geschützt | teilweise | `server/lib/aufbewahrung.mjs:84`, `:146`, `:231`, `:260-266` | Untergrenze nur für Plan-, Zeit- und Stempeldaten. Es fehlt ein Schutz für Lohn- und steuerrelevante Unterlagen. |
| Automatische endgültige Löschung erst nach Bestätigung | teilweise | `aufbewahrung.mjs:193-199` (`CENTRIC_DATENSCHUTZLAUF`, Vorgabe „vorschau“); `server/lib/regelstatus.mjs:97` | Modulregeln sind nur per Codeänderung freizugeben. Mit „an“ löschen Plan-, Stamm- und Gründedaten ohne eigene Freigabe je Regel. Ein Laufzeitregister der Regelfreigaben fehlt. |
| Jeder Löschlauf mit Nachweis (Zeit, Regel, Anzahl, Ergebnis, Fehler) ohne Personendaten | teilweise | `server/lib/datenschutzlauf.mjs:144-149`, `:181`, `:190`, `:232`; `aufbewahrung.mjs:617` | Regel-ID bzw. Fristwerte im Nachweis. Der manuelle Lauf (`server/lib/loeschlauf.mjs:166`) schreibt nur Text ins auf 200 gekappte Betriebsprotokoll. |
| Manuelle Archiventfernung gesperrt (E-2) | umgesetzt | `branchenmodule.mjs:593`; `server/lib/modul-bereichsplan.mjs:511`, `:539`, `:570` | – |
| Übergaben eigene Aufbewahrungsregel | fehlt | kein Treffer `uebergab` in `aufbewahrung.mjs`; `rechte.mjs:2377` | Frist und Löschung für `uebergaben` (ebenso `dienstbuch`) |
| Lohnunterlagen getrennt | fehlt | `aufbewahrung.mjs:310-322`; `isteinfrieren.mjs:705` | Eigene Frist (vgl. A-5) |
| Gesundheitsdaten nur mit Grundlage | teilweise | `server/lib/krankmeldung.mjs:47`, `:142`, `:160`, `:283-291`; `aufbewahrung.mjs:36-40` | Minimiert, nach 3 Monaten gelöscht. Es fehlen ein Nachweis der Rechtsgrundlage und ein Schutz gegen Diagnosen im Freitext `notiz`. |
| GPS aus, keine Dauerortung, nur Prüfergebnis | umgesetzt | `server/lib/geo.mjs:125`, `:316`; `src/stempelvorgang.js:62-68` | Rest: gerundete Entfernung gespeichert (nach 3 Monaten gelöscht, `aufbewahrung.mjs:109`, `:235`) |
| Unbestätigte Registrierungen 7 Tage | umgesetzt | `server/lib/accounts.mjs:442`, `:470`; `server/lib/aufraeumen.mjs:270` | Höherer Wert per Umgebung möglich (nur die Bereitschaftsprüfung meldet ihn, `registrierung-bereit.mjs:61-64`) |
| Missbrauchsschutz Testbetriebe minimiert 12 Monate | teilweise | `server/lib/provisionierung.mjs:369-373`, `:393`, `:431-454` | Minimiert (Hash). Es fehlt die Löschung nach 12 Monaten (`testanspruch:`), Befristung von `selbststarts` nicht belegt. |
| Export und Löschung nach Vertragsende | teilweise | `server/lib/sicherungen.mjs:410-440`; `daten.mjs:545-571`; `server/lib/raumloeschung.mjs:53` | Export und manuelle Löschung gebaut. Es fehlen ein Status Vertragsende, eine Frist und eine geplante Löschung. |
| Sicherungen mit nachvollziehbaren Zyklen | umgesetzt | `deploy/sicherung/sicherung-ausser-haus.sh:171-172`; `deploy/sicherung/README.md:5-7`; `datenschutzlauf.mjs:16-21` | In-App-Ausdünnen nur bei „an“ |
| Restore macht Löschungen und Widerrufe nicht unkontrolliert wieder wirksam | teilweise | `server/lib/widerrufbuch.mjs:1-35`; `sicherungen.mjs:203-235`, `:387-402`; `branchenmodule.mjs:730` | Widerrufe und Moduldaten-Löschvermerke sind abgesichert. Im Modus „vorschau“ kommen fristabgelaufene Daten zurück. Für einen restic-Komplett-Restore fehlt ein Löschverzeichnis (Raumlöschungen, Art. 17). |

Hauptsächlich zu ändern: `CENTRIC_DATENSCHUTZLAUF` steht auf „vorschau“, die Regelkonstanten stehen auf „vorlaeufig“. Gebraucht wird ein Laufzeitweg zur dokumentierten Freigabe je Regel (Register, Übergabe als `regeln` an Vorschau und Räumen).

## A-9 Kontaktformular

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Pflicht Name, E-Mail, Anliegen | umgesetzt | `server/lib/kontakt.mjs:58-72` | – |
| Weiteres freiwillig | teilweise | `kontakt.mjs:26`, `:67`, `:99` | Betrieb (bei Vorführung) und Nachricht (mindestens 10 Zeichen, sonst) sind Pflicht. Das weicht ab, wenn „Anliegen“ nur die Auswahl meint. |
| Lokaler Spam- und Missbrauchsschutz | umgesetzt | `server/funktionen/kontakt.mjs:107`, `:118-121`; `server/lib/schutz.mjs:430` | – |

## Folgen für funktionen.json

Umgestellt auf `entschieden A-n (Betreiber 03.12.2026)` mit `blockerArt` = `umsetzung` werden nur Blocker, die bisher extern bzw. beim Betreiber offen waren und die diese Entscheidung auflöst:

| Nr. | bisher | jetzt |
|---|---|---|
| Z10 | extern: Grenzwerte der Kontowiederherstellung offen | A-1: G-1 bis G-3 entschieden; offen nur noch Einzelleitungsverfahren (E7-W) und Aktivierung (E7-A) |
| R15 | extern: `CENTRIC_KI_BR_PAUSE` rechtlich nicht freigegeben | A-6: Schalter bleibt aus; Weg „Pausierung bei der Leitung verlangen“ bauen |
| S6 | extern: kein amtliches DATEV-Format | A-5: Lohnvorbereitung mit konfigurierbaren Lohnarten, keine erfundenen DATEV-Vorgaben; Kompatibilität erst nach echtem Import bewerben |
| S7 | extern: E-29 externe Prüfung der Korrekturrevisionen | A-5: Korrekturverfahren entschieden (Differenz ±, Storno/Neubuchung, Korrekturfassungen, zweite Freigabe) |

Ein Blocker bleibt extern, nur sein Text verweist jetzt auf die Entscheidung: B1 (automatisches Löschen erst nach fachlicher und rechtlicher Bestätigung, A-8). Ebenfalls unverändert extern bleiben:
- R6: Die Rechtsprüfung E-30 bleibt.
- M2: Die Mitbestimmung beim Wachbuch bleibt offen; A-2 entscheidet nur die Nachträge.
- D13, D15, R16, R17: nicht berührt.

P6 (bereits `umsetzung`, E-9) bekommt den Verweis auf A-3.
