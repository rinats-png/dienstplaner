# F8 – Vorgabengrenze Enterprise: „unbegrenzt“ gegen Wirkgrenze 50 (W115)

Stand 04.12.2026, Zweig `w115/f8-vorgaben` von `acc45/steuerung-archiv` @ `2c43cb3f`. Dies ist nur eine Analyse: kein Code, keine Website-Texte, keine Schalter.
Befund aus `docs/acc45/F8-ABNAHME-BUDGETS.md` Fall 3 (W84).

## 1. Wo genau
| Ebene | Aussage | Datei:Zeile |
|---|---|---|
| Tarifdefinition | `VORGABEN_STUFENGRENZE = { basis: 5, pro: 25, enterprise: Infinity }`; Entscheidung E-21 „Enterprise unbegrenzt“ | `server/lib/vorgaben.mjs:56`, `docs/intelligence/CENTRIC-INTELLIGENCE.md:962` |
| Speichergrenze (alle Stufen) | höchstens 200 Vorgaben je Betrieb (Entwurf, aktiv, inaktiv) | `server/lib/vorgaben.mjs:37`, Prüfung `:288` |
| Aktivierungsgrenze je Stufe | Abweisung über 5 bzw. 25; für Enterprise greift sie nie | `server/lib/vorgaben.mjs:333-335` |
| Wirkgrenze im Plan | `VORGABEN_WIRKUNG_GRENZE.aktive = 50`; Schnitt nach Priorität, dann Kennung | `server/lib/vorgaben.mjs:53`, `server/lib/vorgabenwirkung.mjs:416-417`, `:484-485` |
| Planer (Verteilung, Bericht) | ab Index 50 „nicht_bewertet / zu_viele_vorgaben“; Berichtsschema auf 50 begrenzt | `server/lib/engine/verteilung.mjs:114`, `server/lib/planer-aktion.mjs:301`, `:319` |
| Anzeige Verwaltung | Enterprise: „N aktiv“ ohne Grenze, der Satz „bis zu … möglich“ entfällt; „Wirkt im Plan noch nicht“ nennt nur Regelart und Zeitraum, nie die 50 | `src/ansichten/vorgaben.jsx:186-191`, `:212`, `:230` |
| Preisrechner und Preise | keine Aussage zu Vorgaben | `server/lib/preise.mjs`, `server/lib/leistungen.mjs`, `src/ansichten/mandantenrechner.jsx`, `website/preise.json` |
| Website und Rechtstexte | kein „unbegrenzt“ für Vorgaben; „beliebig viele“ steht nur bei Schichtzyklen (`website/build.py:911`, `:1028`, `:1542`, `:1717`) | `website/build.py`, `rechtliches/` |
| Intern | „Enterprise unbegrenzt“ steht in Kommentar und Planung | `src/stufen.js:49`, `docs/acc45/TARIFZUORDNUNG-VORSCHLAG.md:18`, `:124`, `docs/intelligence/PLAN-WARNEN-VORGABEN-PLANVORSCHLAG.md:514` |

Gepinnt sind folgende Stellen:
- `pruefungen/intelligence-vorgaben.test.js:157-176` pinnt Enterprise ∞, 60 erlaubt und 201 abgewiesen.
- `pruefungen/intelligence-planer-aggregate-muster.test.js:85` pinnt `{aktive: 50, …}` mit dem Kommentar „keine Budgeterhöhung“.
- `pruefungen/intelligence-vorgaben-wirkung.test.js:193` prüft, dass der Rest gemeldet wird.

## 2. Was mit Vorgabe 51 ff. passiert
- **Speichern und Aktivieren:** Beides wird angenommen, bis 200 Vorgaben. Der Testlauf je Anfrage hat einen Aufwandsdeckel von 50 000 Einheiten (`vorgaben.mjs:45`, `:304-306`). Er begrenzt nur, wie viele Vorgaben auf einmal aktiviert werden; schrittweise geht es weiter.
- **Wirkung:** Je Prüfung werden die ersten 50 wirkenden Vorgaben gerechnet. Die übrigen werden **nicht still verworfen und nicht abgewiesen**, sondern bleiben ungeprüft. Sie erzeugen einen Sammelhinweis `vorgabeOffen` („Interne Vorgaben konnten hier nicht vollständig geprüft werden … Grund: mehr als 50 aktive Vorgaben“, `vorgabenwirkung.mjs:689-695`). Ist eine Muss-Vorgabe offen und läuft die Einteilung automatisch, wird daraus eine „Achtung“: Der Assistent teilt nicht automatisch ein. Im Planerbericht steht je Vorgabe „Es gibt mehr aktive Vorgaben, als zugleich bewertet werden“ (`src/lib/planer-oberflaeche.js:248`).
- **Sicht des Kunden:** In Prüfung und Plan sieht er es als Hinweis an der Einteilung, in der **Verwaltung nicht**. Dort steht „55 aktiv“ ohne Warnung. Welche fünf Vorgaben fehlen, ergibt sich nur aus Priorität und Kennung und steht nirgends.

## 3. Einordnung
Die 50 sind ein **technisches Schutzlimit**: Sie halten die Rechenlast und die Berichtsgröße fest und melden die übrigen Vorgaben offen, statt sie still auszulassen. Eine **irreführende Zusage nach außen liegt heute nicht vor**, denn kein Website-, Preis- oder Vertragstext verspricht „unbegrenzt“.

Ein Risiko besteht trotzdem:
- Die Verwaltung suggeriert für Enterprise „keine Grenze“, weil die Zahl fehlt.
- E-21 ist als Tarifmerkmal beschlossen. Sobald es in Angebot, Leistungsbeschreibung oder Vertrieb als „unbegrenzt“ erscheint, entsteht ein Vertragsrisiko: Eine zugesicherte Eigenschaft wäre nicht erfüllt, weil Muss-Vorgaben ab Nr. 51 nicht wirken.
- Für Fachfolgen (ArbZG und Tarif) bleibt der Kunde verantwortlich (`website/build.py:2000`). Der Hinweis „nicht vollständig geprüft“ entlastet, ist aber kein Ersatz für eine klare Grenze.

## 4. Varianten
| | Inhalt | Aufwand | Folgen |
|---|---|---|---|
| (a) ehrlich benennen | E-21 auf „Enterprise: bis 50 wirksam, mehr auf Anfrage“ ändern. Die Verwaltung zeigt „N von 50 wirksam“. Angebot und Leistungsbeschreibung nennen 50. | klein: rund 0,5 Tag, dazu Betreibertext. Codeweg: `VORGABEN_STUFENGRENZE.enterprise = 50` oder nur die Anzeige. | Der Pin `intelligence-vorgaben.test.js:157-176` muss mit Begründung angepasst werden. Bestand über 50 bleibt wie bei Fall 2, also nur Hinweis. |
| (b) Grenze anheben | `aktive` für Enterprise auf 200 setzen, gleich der Speichergrenze. | mittel: rund 2–3 Tage mit Lastmessung | Speicher ist vernachlässigbar: höchstens 200 × rund 3 KB ≈ 0,6 MB je Betrieb. Die Last deckelt schon das Budget von 200 000 Tagesabfragen je Anfrage (`vorgaben.mjs:53`). Mehr Vorgaben verschieben die Grenze also nur zu „Rechenbudget aufgebraucht“ (gleicher Hinweis), es sei denn, das Budget steigt mit. Zu ändern sind außerdem Berichtsschema und Knotenhöchstzahl (`planer-aktion.mjs:301`, `:319`), Verteilungskosten (`verteilung.mjs:74`) und der Pin „keine Budgeterhöhung“. Neue Lastmessung mit dem Planer und 200 Vorgaben × 300 Personen × 62 Tage. |
| (c) sichtbar melden | Die Verwaltung warnt ab 51: „Nur 50 wirken je Prüfung; offen sind: …“, mit Liste nach Priorität. Optional eine Prüfung beim Aktivieren mit Rückfrage. | klein: rund 1 Tag, ohne neue Komponente (Text in vorhandener Karte) | Keine Lastfolge. Bleibt ehrlich, auch wenn „unbegrenzt“ beim Speichern bestehen bleibt. |

**Empfehlung:** (a) und (c) zusammen, jetzt. Die Grenze wird ehrlich genannt, und die Verwaltung zeigt, welche Vorgaben nicht wirken. Variante (b) nur bei konkretem Kundenbedarf und nach eigener Lastmessung. Bis dahin darf „unbegrenzt“ in keinem Angebot und keiner Leistungsbeschreibung erscheinen.

**Betreiberfrage:** Soll E-21 für Enterprise auf „bis 50 wirksame Vorgaben, mehr auf Anfrage“ geändert werden (a + c)? Oder soll Enterprise wirklich unbegrenzt bleiben? Dann wird (b) mit Lastmessung beauftragt, und bis zur Lieferung gilt (c).

## 5. Umsetzung (W192, 05.12.2026)
Betreiberentscheidung 2026-12-05 11:00: Option (a)+(c). Keine Erhöhung auf 200; erst bei tatsächlichem Kundenbedarf und nach belastbarer Lastmessung erneut prüfen.

**Verbindlicher Text** (`VORGABEN_GRENZE_TEXT`, `server/lib/vorgaben.mjs`): „Bis zu 50 gleichzeitig wirksame interne Vorgaben; erweiterter Umfang auf Anfrage.“
Er steht in der Verwaltung (Interne Vorgaben), in E-21 (`docs/intelligence/CENTRIC-INTELLIGENCE.md`) und hier. Website und Rechtstexte nennen keine Vorgabengrenze; dort wurde nichts geändert und nichts ausgeliefert.

| Punkt | Umsetzung |
|---|---|
| Grenze | `VORGABEN_STUFENGRENZE.enterprise = VORGABEN_WIRKUNG_GRENZE.aktive` (50). Die 51. aktive Vorgabe wird abgewiesen („höchstens 50“). Basis 5 und Business 25 unverändert; Wirk- und Lastgrenzen (`aktive: 50`, `aufwand: 200000`) unverändert. |
| Bestand | Gespeicherte Vorgaben werden nicht gelöscht oder deaktiviert. Ein Stand über 50 bleibt speicherbar, solange keine weitere aktive Vorgabe hinzukommt (vorhandene Regel in `vorgabenZusammen`). |
| Liste | `vorgabenUeberGrenze(m)` (`server/lib/vorgabenwirkung.mjs`): dieselbe Auswahl und Reihenfolge wie die Prüfung (wirkend, kein Wunsch, Priorität, dann Kennung); ab Platz 51 „nicht bewertet“. |
| Verwaltung | Text, „N von 50 aktiv“ auch für Enterprise; über 50 eine Warnkarte (`data-befund="vorgaben-ueber-grenze"`) mit der Liste und dem Satz, dass Einteilungen nicht vollständig geprüft sind; mit Muss-Vorgabe darunter zusätzlich „teilt nicht automatisch ein“. |
| Monatskennzahl | Kachel „Prüfung“: über der Grenze nie nur „keine Verstöße“, sondern mit Zusatz „interne Vorgaben nicht vollständig geprüft“ und Ton Warnung. |
| Automatik | Unverändert serverseitig: Eine ungeprüfte Muss-Vorgabe ergibt im Planungsassistenten (`vorgabenAutomatisch`) eine Achtung, also keine automatische Einteilung. Gepinnt mit einem Planerlauf (`pruefungen/w192-vorgabengrenze.test.js`): Muss allein teilt ein, Muss auf Platz 51 setzt nichts. |
| Unter 50 | Reicht das Rechenbudget nicht, bleibt das als Hinweis „nicht vollständig geprüft“ an der Einteilung, als Grund „Rechenbudget der Vorgaben erreicht“ im Assistenten und im Bericht sichtbar (bestehend); die Verwaltung nennt das jetzt ausdrücklich. |

**Angepasster Pin:** `pruefungen/intelligence-vorgaben.test.js` „Stufengrenzen (E-21)“ erwartete Enterprise ∞ und 60 erlaubte aktive Vorgaben. Er prüft jetzt Enterprise 50 (= Wirkgrenze), die Abweisung der 51., das Behalten eines Bestands über 50 und weiter die Speichergrenze 200. Begründung: Betreiberentscheidung F8; die Prüfung wird nicht schwächer, sondern strenger.

### Nachbesserung nach der Freigabe (05.12.2026)
- **Zählung:** In Enterprise zählt die Annahmegrenze dasselbe wie die Wirkgrenze, also gleichzeitig wirksame Vorgaben: aktiv, kein Wunsch, Regelart rechnet im Plan. Gezählt wird im weitesten Modus (Aggregate an, ohne Pause), damit eine Pause die Grenze nicht umgeht. Wünsche und Vorgaben, die nur im Testlauf rechnen, zählen dort nicht. Code: `vorgabeWirksamFuerGrenze`, `vorgabenWirksamAnzahl` (`vorgabenwirkung.mjs`), `VORGABEN_ZAEHLT_WIRKSAM` (`vorgaben.mjs`). Der Schreibweg (`rechte.mjs`) übergibt den Prüfer an `vorgabenZusammen`; ohne Prüfer zählen alle aktiven (fail closed). Die Verwaltung zeigt in Enterprise „N von 50 wirksam“.
- **Basis und Business** zählen unverändert alle aktiven Vorgaben (E-21 „aktive Vorgaben“). Eine Umstellung dort würde die Grenze lockern (Wünsche wären dann unbegrenzt); das bleibt eine Betreiberfrage.
- **Monatskachel „Prüfung“:** `pruefen` bewertet interne Vorgaben nicht. Darum rechnet `vorgabenPruefstandMonat` (`engine/einsatz.mjs`) jede Einteilung des Monats mit einem Vorgaben-Budget (200 000 wie je Anfrage, je Stand zwischengespeichert). Die Kachel warnt, wenn die Bewertung nicht vollständig ist: über der Grenze („N über der Grenze von 50“) oder bei aufgebrauchtem Rechenbudget, auch unter 50.
