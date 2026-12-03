# Rechtematrix — Lesesicht und Verwaltungswege

Stand: Abschluss des Blocks 1e (Commits 1e.1, 1e.2, 1e.2a, 1e.3, 1e.4a, 1e.4b, 1e.4), Commit 3 (Kalender) und
Commit 4 (Versand und Zustellung auf dem Server) und C-Block C1–C3 (Bereichsbezug: Ausschreibungen,
Dienstbuch, Übergaben, Tagesnotizen).
Regressionstest: `pruefungen/rechtematrix.test.js` — jede Zeile der Tabelle unten ist dort ein Marker
mit Erwartung je Rolle und Lesepfad. Dazu liest `pruefungen/rechtematrix-zeilen.test.js` (WP-43) die Tabelle
in Abschnitt 1 aus dieser Datei und prüft jede Zelle gegen die Antwort des Servers — eine Zeile oder ein
Zellenwortlaut ohne Prüfung macht ihn rot. **Matrix und Test werden zusammen geändert.**

Einordnung je Zeile:

- **A** sauber
- **B** bewusst offen bis zu einem eigenen Schritt (siehe Fußnote; die Punkte „bis Commit 4" sind erledigt)
- **C** bewusst offen, bis die Sammlung einen Bereichsbezug (`einheitId`/`bereichId`) hat — seit Commit C3 keine mehr
- **S** dokumentierte technische/datenschutzrechtliche Schuld
- **D** neuer Befund — derzeit keiner (`session` oben: D1a/D1b; `session` am Betrieb: D1c)

## 1. Was über `GET /api/bestand` (und die 409-Antwort von `PUT`) hinausgeht

Beide Antworten laufen über `bestandFuerRolle` (`server/lib/rechte.mjs`). Kataloge in
`server/lib/sicht.mjs`, alle als Positivliste: Beschäftigte und Betriebsrat (`BETRIEB`, `EIGENE_PERSON`,
`FREMD_MITARBEITER`), Schichtverantwortung (`SCHICHT`, gestuft nach eigen / Bereich / Springer-Pool /
fremd), Planung und Leitung samt Kundenrolle (`VOLL_BETRIEB`, `VOLL_PERSON`). Der Betreiber bekommt seit
Commit D1 ebenfalls eine Positivliste (`BETREIBER_*`, Fußnote ¹¹).

Die Spalten beziehen sich auf eine **fremde Person aus einem anderen Bereich** (für die
Schichtverantwortung also außerhalb ihres Bereichs). Die eigene Person bekommen Planung, Leitung und
Kundenrolle vollständig; Beschäftigte, Betriebsrat und Schichtverantwortung den Katalog `EIGENE_PERSON`
(Plan, Konten, Nachweise, Kontakt- und Notfallangaben, Einstellungen — ohne die Notiz der Leitung, die
frühere Anmeldeadresse, Rohfelder der Schutzmerkmale und Bank-, Steuer- und Lohnangaben).

Spalten: **MA** Beschäftigte · **BR** Betriebsrat · **SV** Schichtverantwortung · **PL** Planung ·
**LT** Leitung (ebenso Kundenrolle; ihre Schreibrechte ohne `plan.publish` und endgültige Krankmeldung, RB-3) · **BT** Betreiber · **VA-LT** Vollausgabe der Leitung ·
**VA-SK** Vollausgabe mit Sicherungsschlüssel. ✓ = wird ausgeliefert, – = nicht.

| Datenklasse | MA | BR | SV | PL | LT | BT | VA-LT | VA-SK | |
|---|---|---|---|---|---|---|---|---|---|
| Personendaten für den Plan (Name, Zugehörigkeit, Rolle, Qualifikationen …) | ✓ | ✓ | ✓ | ✓ | ✓ | – ¹¹ | ✓ | ✓ | A |
| Personengerüst für die Betreiberabrechnung (Rolle auch im Verlauf, Status, Ein-/Austritt, Zugehörigkeit) | ohne Rollenverlauf ¹⁶ | ohne Rollenverlauf ¹⁶ | ohne Rollenverlauf ¹⁶ | ✓ | ✓ | ✓ ¹¹ | ✓ | ✓ | A |
| Kontakt: Telefon, Anschrift | – | – | – ¹ | ✓ | ✓ | – | ✓ | ✓ | A |
| Kontakt: E-Mail (Kontaktangabe für Planung und Leitung) | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Notfallkontakt | – | – | – | – | – | – | – | ✓ | A |
| Bank, Steuer, Sozialversicherung, Lohn/Gehalt | – | – | – | – | – | – | – | ✓ | A |
| frühere Anmeldeadresse | – | – | – | – | – | – | – | ✓ | A |
| Gesundheits-/Schutzmerkmale (fremder Bereich) | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Gesundheits-/Schutzmerkmale (eigener Bereich der SV) | – | – | nur abgeleitete Einsatzregeln ¹⁰ | ✓ | ✓ | – | ✓ | ✓ | A |
| Qualifikationen | ✓ ² | ✓ ² | ✓ ² | ✓ | ✓ | – | ✓ | ✓ | A |
| Qualifikationsnachweise (`qualNachweise`: Datei, Status-Nachweise) | nur Qualifikation und Ablauf | nur Qualifikation und Ablauf | nur Qualifikation und Ablauf ²⁰ | ✓ | ✓ | – | ✓ | ✓ | A |
| Kompetenznachweise (`kompetenzNachweise`) | – | ✓ | – ¹⁸ | ✓ | ✓ | – | ✓ | ✓ | A |
| Zuständigkeitsbereich, Verfügbarkeit, operative Einschränkungen (`bereich`, `verfuegbarkeit`, `einschraenkungen` ohne Wiedereingliederung) | – | – | – ¹⁸ | ✓ | ✓ | – | ✓ | ✓ | A |
| Konten, Wünsche, Einarbeitung (`stundenuebertrag`, `urlaubsanspruch`, `urlaubsuebertrag`, `wunschfrei`, `einarbeitung`) | – | – | – ¹⁹ | ✓ | ✓ | – | ✓ | ✓ | A |
| Beschäftigungsmodell und Monatsstundengrenze (`beschaeftigungsmodell`, `stundenGrenzeMonat`) | – | – | – ²³ | ✓ | ✓ | – | ✓ | ✓ | A |
| Personalnummer (`personalnummer`, Lohnexport) | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Zuschläge an der Person (`zuschlaege`) — fachliche Entscheidung offen (Lohnbestandteil?) | – | – | – | ✓ | ✓ | – | ✓ | ✓ | B |
| Verwaltungsangaben zur Person (`nachweise`, `urlaubshinweis`, `neuerZugang`, `anonymSeit`) | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Einstellungen der Anwendung an der Person (`weckzeit`, `benachrichtigung`, `thema`, `dichte`, `kontrastmodus`, `feldmodus`, `tour`, `einfuehrung`, `handbuch`, `startansicht`, `wenigerBewegung`) ³³ | – | – | – | – | – | – | – | ✓ | A |
| Zeiterfassung (fremd; Grund) | – | – ¹⁴ | – ³ ¹⁵ | ✓ | ✓ | – | ✓ | ✓ | A |
| Stempeldaten, Ortsurteil (seit Geo V1 `geoStart`/`geoEnde`: Status, gerundete Entfernung, Genauigkeit, Referenzstandort; nie Koordinaten) ²⁸ | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Einsatzorte (`einsatzorte`: Name, Koordinate, Umkreis; WP-20) ²⁸ | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Stempeldaten der eigenen Person (für die eigene Zeiterfassung) | ✓ | ✓ ¹⁴ | ✓ | ✓ | ✓ | – | ✓ | ✓ | A |
| Monatsabschluss: Status je Monat (`monatsabschluss`, nur „abgeschlossen“) ²⁹ | ✓ | ✓ | ✓ | ✓ | ✓ | – | ✓ | ✓ | A |
| Monatsabschluss: Wer, Wann, Grund, Verlauf, Prüfsumme, abgewiesene Stempel ²⁹ | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Monatsabschluss: eingefrorenes Ist fremder Personen (`istEingefroren`, je Tag Dienst, Dauer, Abwesenheitsart) ²⁹ | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Abwesenheiten mit Anmerkung | „abwesend" (Urlaub/frei offen) | „abwesend" (Urlaub/frei offen) | „abwesend" (Urlaub/frei offen) ⁴ ¹⁵ | ✓ | ✓ | – | ✓ | ✓ | A |
| Krankmeldungen in Bearbeitung (`krankmeldungen`: Zeitraum, Anmerkung, Status, Verlauf; RB-2) ³⁰ | nur eigene, ohne Verlauf | – | nur eigener Bereich, ohne Anmerkung und Verlauf | ✓ | ✓ | – | ✓ | ✓ | A |
| Anträge (fremd) | nur offene Tauschgesuche | – | nur offene Tauschgesuche ⁵ ¹⁵ | ✓ | ✓ | – | ✓ | ✓ | A |
| Nachrichten anderer | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Notrufe anderer | – | – | nur Bereich und an sie ¹⁵ | ✓ | ✓ | – | ✓ | ✓ | A |
| Dienstbuch | – | – | nur eigene Einheit ⁸ | ✓ | ✓ | – | ✓ | ✓ | A |
| Übergaben | – | – | nur eigene Einheit ⁸ | ✓ | ✓ | – | ✓ | ✓ | A |
| Tagesnotizen (`notizen` „tag\|…") | – | – | nur eigene Einheit ⁹ | ✓ | ✓ | – | ✓ | ✓ | A |
| `tagesnotizen` (totes Feld, keine Ansicht) | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Personennotizen (`notizen` „person\|…"; Notiz der Leitung `notiz` an der Person) | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Ausschreibungen: Kopf (Tag, Dienst, Status, verantwortende Einheit) | ✓ | ✓ | ✓ | ✓ | ✓ | – | ✓ | ✓ | A |
| Ausschreibungen: Bewerbungen anderer | nur eigene | – | nur bei Ausschreibung der eigenen Einheit ⁷ | ✓ | ✓ | – | ✓ | ✓ | A |
| Selbstplanung: Einträge anderer samt `hinweise` | nur Tag und Dienst ²² | – | nur eigener Bereich am Tag ¹⁵ ²² | ✓ | ✓ | – | ✓ | ✓ | A |
| Selbstplanung: nicht übernommene Einträge (`nichtUebernommen`) und unbekannte Felder am Rundenkopf | nur eigene ²⁵ | – | nur eigener Bereich am Tag ²⁵ | ✓ | ✓ | – | ✓ | ✓ | A |
| Bestätigungsprotokoll (`bestaetigungen`: bewusst bestätigte Abweichungen) | – | nur Zählwerte je Monat, Regel und Stufe ²¹ | nur eigener Bereich am Tag ²¹ | ✓ | ✓ | – | ✓ | ✓ | A |
| Bereiche an der Einheit (`einheiten[].bereiche`: Name, Soll je Dienstart; Branchenmodul Bereichsplan) | ✓ | ✓ | ✓ | ✓ | ✓ | – | ✓ | ✓ | A |
| Objekte und Posten (`objekte`: Name, Sollbesetzung, verlangte Qualifikationen; Branchenmodul Posten) — Sicht der Beschäftigten fachlich offen | nur eingeteilte Objekte | – | nur Objekte mit Einteilung im eigenen Bereich | ✓ | ✓ | – | ✓ | ✓ | B |
| Einteilung auf Posten (`postenPlan`; Branchenmodul Posten) | nur eigene ²⁷ | – | nur eigener Bereich am Tag | ✓ | ✓ | – | ✓ | ✓ | A |
| Zuordnung zu Bereichen (`bereichsPlan`; Branchenmodul Bereichsplan) | nur eigene ²⁷ | – | nur eigener Bereich am Tag | ✓ | ✓ | – | ✓ | ✓ | A |
| Wachbuch (`wachbuch`: Einträge mit Objekt, Uhrzeit, Art, Text; Branchenmodul Wachbuch) — Sicht fachlich offen (WB-2) | nur eigene Einträge | – | nur eigene Einheit | ✓ | ✓ | – | ✓ | ✓ | B |
| Bereitschaftsdienste (`bereitschaft`: Dienst je Person und Tag; Branchenmodul Bereitschaftsdienst) — vorläufig | nur eigene | – | nur die eigene Person | ✓ | ✓ | – | ✓ | ✓ | B |
| Bereitschaftsstufen (`bereitschaftStufen`: Anrechnungsfaktoren; Branchenmodul Bereitschaftsdienst) — vorläufig | – | – | – | ✓ | ✓ | – | ✓ | ✓ | B |
| Einteilung auf Funktionsbereiche (`funktionsPlan`; Branchenmodul Funktionsdienst) | nur eigene | – | nur eigener Bereich am Tag | ✓ | ✓ | – | ✓ | ✓ | B |
| Funktionsbereiche (`funktionsbereiche`: Name, Soll, Qualifikationen; Branchenmodul Funktionsdienst) — vorläufig | – | – | – | ✓ | ✓ | – | ✓ | ✓ | B |
| Rotationen (`rotationen`: Einsatz, Zugehörigkeitswechsel, Ziel; Branchenmodul Rotation) — tagesgenaue Sicht offen (RO-3) | nur eigene Einträge | – | nur die eigene Person | ✓ | ✓ | – | ✓ | ✓ | B |
| Pflegeniveaus (`pflegeNiveaus`: Niveaus je Betrieb; Branchenmodul Pflegequalifikation) — vorläufig | – | – | – | ✓ | ✓ | – | ✓ | ✓ | B |
| Branchenmodule: Schalter, Parameter, Zeitpunkte (`einstellungen.branchenmodule`: `an`, `parameter`, `geaendertAm`, `mitbestimmung.bestaetigtAm`) ²⁹ | ✓ | ✓ | ✓ | ✓ | ✓ | – | ✓ | ✓ | A |
| Branchenmodule: wer geschaltet, bestätigt oder geprüft hat, Grundlage der Mitbestimmung, Modulprotokoll (`geaendertVon`, `mitbestimmung.grundlage`/`bestaetigtVon`, `regelwerte[].geprueftVon`/`geaendertVon`, `einstellungen.modulprotokoll`) ²⁹ | – | ✓ | – | ✓ | ✓ | – | ✓ | ✓ | B |
| Betriebliche Regelwerte (`einstellungen.regelwerte`: Wert, Quelle, Fundstelle, Fassung, Gültigkeit, Prüfstatus, Stufe, Prüf- und Änderungszeitpunkt) ²⁹ | ✓ | ✓ | ✓ | ✓ | ✓ | – | ✓ | ✓ | A |
| Interne Vorgaben (`vorgaben`: Name, Beschreibung, Regelart und Parameter, Geltung, Zeitraum, Stärke, Priorität, Grundlage, Ausnahmen, Status, Wann/Wer/Version; WP-I4) ³⁰ | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Anheftungen (`angeheftet`: Einteilung je Person und Tag, Wann, Rolle, Aufhebe-Vermerk; WP-I7) ³² | nur Hinweis „Fest eingeplant“ an eigenen Einteilungen | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Schichtmodelle und Zuordnungen je Person (`schichtmodelle`: Name, Zyklustage, Wann/Wer/Version; `schichtmodellZuordnungen` an der Person: Modell, Gültigkeit, Versatz, Wann/Wer/Version; IMP-6 Teil 2) ³¹ | nur eigene, ohne Stempel | – | nur die eigene Person, ohne Stempel | ✓ | ✓ | – | ✓ | ✓ | A |
| Kalendergeheimnis, -verweis, -stand | – | – | – | – | – | – | – | – | A |
| Push-Schlüssel, Zustelleinstellungen | – | – | – | – | – | – | – | – | A |
| Adressänderungen im Betrieb | – | – | – | ✓ | ✓ | ✓ ¹¹ | ✓ | ✓ | B ⁶ |
| Lohnarten | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Betriebsprotokoll | – | – | – | ✓ | ✓ | – | ✓ | ✓ | A |
| Billing: Preisgrundlage des eigenen Betriebs (`tarif`, `preisgestaltung`, `rabattGrund`; oben nur der eigene Tarifeintrag) — nur lesend, für die Kostenanzeige (B2) | – | – | – | – | ✓ | ✓ | – | – | A |
| Billing: übriger Vertrag, Rechnungsangaben, USt-ID | – | – | – | – | – | ✓ | – | – | A |
| Billing: Zustimmungen und Grundlagen zu Paketen (`paketZustimmungen`, `paketGrundlage`) — nur Betreiber; Leitung und Kundenrolle bekommen vom Pilot nur `seit`/`bis` | – | – | – | – | – | ✓ | – | – | A |
| Betreiberfelder: Raumkennung, Firmenstamm, Preisliste, Selbststarts | – | – | – | – | – | ✓ | – | – | A |
| Betriebsnotiz `notiz` (keine Oberfläche liest sie) | – | – | – | – | – | – ¹¹ | – | – | A |
| `session` ganz oben im Bestand — Legacy-Feld, kein Bestandsfeld mehr ¹² | – | – | – | – | – | – | – | – | A |
| `session` am Betrieb (`mandanten[].session`) — Legacy-Feld, kein Bestandsfeld mehr ¹³ | – | – | – | – | – | – | – | – | A |
| Rechnungen (eigener und anderer Betriebe) | – | – | – | – | – | ✓ | – | – | A |
| Betreiberprotokoll | – | – | – | – | – | ✓ | – | – | A |
| andere Betriebe des Raums | – | – | – | – | – | ✓ (gekürzt ¹¹) | – | – | A |
| unbekannte neue Felder (Person, Betrieb, oben) | – | – | – | – | – | – | – | – | A |

¹ im eigenen Bereich und Springer-Pool ✓ (Telefon, Mobil). ² ohne Status-Qualifikationen (für die Schichtverantwortung
bei fremden Personen; im eigenen Bereich und Pool vollständig).
³ im eigenen Bereich Zeiten ohne Grund. ⁴ im eigenen Bereich Kategorie ohne Anmerkung — und nur die Kategorien von vor
Kette A (Urlaub, Krank, Schulung, Freistellung, Sonstiges, Freizeitausgleich; `ABWESENHEITSARTEN_SV`). Die neuen Arten
(Mutterschutz/Beschäftigungsverbot, Eltern-, Pflege-, Familienpflegezeit, Arbeitsverhinderung, Berufsschule u. a.)
sieht sie nur als „abwesend", auch in Hinweisen der Selbstplanung (Review WP-11, F1).
⁵ im eigenen Bereich vollständig (zum Entscheiden). ⁶ Die Oberfläche schreibt sie beim Ändern der eigenen
Anmeldeadresse fort; ein Umbau dieses Schreibwegs steht aus. ⁷ Commit C1: `einheitId` ist die verantwortende
Einheit (legt die Schichtverantwortung an, setzt der Server ihre eigene; Planung/Leitung auch `null` = betriebsweit).
Bei fremder Einheit, `null` oder Altbestand ohne `einheitId` sieht die Schichtverantwortung nur die eigene Bewerbung —
nicht die von Personen ihres Bereichs; der Springer-Pool zählt nicht als eigener Bereich. Schreiben: anlegen, vergeben
(nur an Personen des eigenen Bereichs) und zurückziehen nur bei der eigenen Einheit; sonst nur die eigene Bewerbung.
⁸ Commit C2: Einträge tragen `einheitId` (bekannte Einheit oder `null` = betriebsweit). Die Schichtverantwortung sieht
nur ihre eigene Einheit — nicht fremde, Pool, `null` oder Altbestand ohne `einheitId` (keine Ableitung). Sie hängt neue
Dienstbucheinträge und Übergaben der eigenen Einheit an (Einheit, Autor, Zeit setzt der Server) und ergänzt nur Übergaben
der eigenen Einheit. Eine Übergabe ist eindeutig je Tag, Dienstart und Einheit.
⁹ Commit C3: Jeder Eintrag in `notizen["tag|…"]` trägt `einheitId` (bekannte Einheit oder `null` = betriebsweit) und
`vonId`. Die Schichtverantwortung sieht nur Einträge ihrer eigenen Einheit — nicht fremde, Pool, `null` oder Altbestand
ohne `einheitId`; ohne gültigen eigenen Bereich keine. Sie hängt neue an (Einheit, Autor, Zeit setzt der Server) und
löscht nur selbst verfasste ihrer Einheit; Bestehendes ist unveränderlich. Die Rückfüllung führt Listen je Schlüssel
über die Kennung zusammen (verborgene Notizen desselben Tages bleiben).
¹⁰ Commit S1: Mutterschutz, Schwerbehinderung, Geburtsdatum, Vorsorgedatum und die Wiedereingliederung gehen an die
Schichtverantwortung (Bereich und Pool) nicht mehr hinaus. Stattdessen trägt die Person `planungsregeln` — Einsatzregeln
ohne Grund (Nacht, Tagesdauer, Wochenende, Sonntag, über 8 h, Wochenstundengrenze), mit Zeitraum, bei jedem Lesen aus dem
gespeicherten Datensatz abgeleitet und nie gespeichert. Befunde dazu sind neutral, ohne Diagnose und ohne Gesetz; fehlen
die Regeln, sperrt die Prüfung („Schutzprüfung nicht möglich"). Vorsorgehinweise sieht die Schichtverantwortung nicht.
Seit Commit S2 gilt dieselbe Schutzprüfung auch bei der Einteilung (Ersatzsuche, Vergabe, Vorschläge, Selbstplanung:
`hindernisse`): harte Regeln sperren, weiche sind Hinweise, ohne Einsatzregeln sperrt sie.

¹¹ Commit D1: Der Betreiber bekommt eine eigene Positivliste (`bestandSichtBetreiber` in `server/lib/sicht.mjs`) statt
des ganzen Raums: oben seine Felder (Firmenstamm, Preisliste, Rechnungen, Betreiberprotokoll, Pakete, Adressänderungen,
Selbststarts), je Betrieb das Kaufmännische, Einheiten `{id, name, standortId, pool}`, Standorte `{id, name}`,
Dienstarten `{id}`, den Zeitpunkt der letzten Änderung und je Person nur das Gerüst `{id, rolle, rolleSeit, rolleVerlauf,
status, eintritt, austritt, zugehoerigkeit}` — ohne Namen, Kontakt-, Gesundheits-, Lohn- oder Bankdaten, ohne Pläne, Zeiten,
Abwesenheiten, Anträge, Nachrichten, Notrufe, Dienstbuch, Übergaben, Notizen und ohne unbekannte Felder. Die Adressänderungen
des Betriebs bleiben als funktionale Ausnahme (die Konsole erkennt daran Kontoübernahmen), keine allgemeine
Personalberechtigung. Schreiben nimmt der Server vom Betreiber nur das Kaufmännische an.
Commit D1a: `session` immer `null`; die Betriebsnotiz `notiz` geht nicht hinaus; Adressänderungen nur als
`{personId, zeit, von, nach}`.
¹² Commit D1b: `session` ganz oben ist ein Legacy-Feld. Die Sitzung lebt im Browser und auf dem Server getrennt vom
Bestand. Lesen: `bestandFuerRolle` liefert jeder Rolle `session: null` (GET und 409-Antwort). Schreiben:
`zusammenfuehren` und — für jeden Schreibweg — `bestandSchreiben` setzen `session: null`; ein mitgeschickter Inhalt
wird verworfen, ein gespeicherter Altinhalt beim nächsten Schreiben bereinigt. Vorher konnte eine Rolle in Betrieb A
dort Daten ablegen, die Rollen in Betrieb B desselben Raums zurückbekamen.
¹⁴ Commit E1: Der Betriebsrat bekommt keine personenbezogenen Ist-Zeiten und Stempelereignisse mehr, Beschäftigte nur die
eigenen. Die Antwort trägt für beide `sichtIstDaten` (`{umfang: "eigene", person}` bzw. `{umfang: "keine"}`); die Oberfläche
zeigt dann „nicht verfügbar" statt die Planzeit als Ist-Zeit (`src/istdaten.js`). Eine aggregierte Auswertung für den
Betriebsrat ist ein eigenes Thema.
**Ausnahme (Commit 6bd706b, fachlich bestätigt am 2026-11-02):** Ein Betriebsratsmitglied im Schichtdienst stempelt die
eigene Arbeitszeit (`/api/stempeln` nimmt nur die eigene Person der Sitzung an) und bekommt dafür die **eigenen**
Stempelereignisse (`sicht.mjs`: `einstempeln` `NUR_EIGENE`, wie Beschäftigte) — sonst sähe es den eigenen offenen
Beginn nicht und bekäme erneut „Einstempeln" angeboten. Ausdrücklich **nicht** dazu gehören: fremde Stempelvorgänge,
personenbezogene Ist-Zeiten anderer, personenbezogene Ist-Auswertungen (auch die eigene Erfassung bleibt weg,
`sichtIstDaten` bleibt `{umfang: "keine"}`) und zusätzliche Verwaltungsrechte (Schreibumfang weiter „nein"; gestempelt
wird nur über `/api/stempeln`). Geprüft in `pruefungen/rechtematrix.test.js` (Zeilen „Stempel: eigener (Betriebsrat)",
„Zeiterfassung: eigene (Betriebsrat)"), `stempel-datenschutz.test.js`, `geo.test.js` und `oberflaeche-render.test.js`.
**Klarstellung WP-14b (N4):** Am eigenen Stempel hängen seit WP-06/WP-14 die Korrekturereignisse (`korrekturen[].vorher/
nachher`) und Korrekturanträge (`antraege[].ist`, `vorschlag`) — sie nennen Zeiten der **eigenen** Person. Der Betriebsrat
sieht sie für den eigenen Stempel wie Beschäftigte (er stellt und verfolgt seinen eigenen Antrag). Das ist keine Ist-Sicht
auf andere und keine Auswertung: `erfassung` bleibt weg, `sichtIstDaten` bleibt `{umfang: "keine"}`. Bewusst so belassen
(nur eigene Daten); Entfernen würde den eigenen Korrekturantrag für den Betriebsrat unbenutzbar machen.
¹³ Commit D1c: `mandanten[].session` hatte keinen Schreiber; die Oberfläche las daraus nur irrtümlich die eigene
Person (`bewirbDich`, `ziehBewerbungZurueck`, jetzt nur `sitz.person.id`). Planung und Leitung konnten dort
beliebige Daten ablegen, die alle Rollen des Betriebs — Beschäftigte und Betriebsrat eingeschlossen — und die
Vollausgabe zurückgaben. Jetzt: nie ausgeliefert (jede Rolle, Vollausgabe, 409, neue Sicherung), beim Schreiben
verworfen ohne Ablehnung der übrigen Änderung, Altinhalt beim nächsten Schreiben entfernt (auch im Drei-Wege-Abgleich
und bei der Wiederherstellung).
¹⁵ WP-43, tagesgenau: Zum eigenen Bereich (und Pool) der Schichtverantwortung gehört eine Person im Sichtfenster
(`SICHTFENSTER`, 60 Tage zurück, 90 voraus) — das gilt für die Person selbst (Personenliste, Telefon, Konten,
Einsatzregeln). Für Einträge, die an einem Tag hängen — Zeiterfassung, Fahrzeiten, Wünsche, Einsprünge, Notrufe,
Planänderungen (`aenderungen`), Selbstplanung, Sondereinsätze (ohne Tag nur die eigenen) —, zählt zusätzlich die Zugehörigkeit an genau diesem Tag
(`zugehoerigkeit[{einheitId, ab}]`); bei Zeiträumen (Abwesenheiten, Wünsche der Urlaubsrunde) an mindestens einem
Tag darin, bei Anträgen am ersten Tag (wie beim Entscheiden). Nach einer Versetzung sieht die Schichtverantwortung
des alten Bereichs die Tage im neuen Bereich also wie bei einer fremden Person. Tagesgenau schränkt nur ein: Was
das Sichtfenster verschließt, bleibt zu; ohne gültigen Tag gilt ein Eintrag als fremd. Ein Bereich „ALLE" ist kein
Bereich. Für versetzte Personen nennt die Antwort in `sichtIstDaten.zeitraeume` die Tage mit zugänglicher
Erfassung; an allen anderen Tagen und in Auswertungen, deren Zeitraum (Monat, Kontojahr, Jahr, Ausgleichszeitraum)
nicht ganz darin liegt, zeigt die Oberfläche „nicht verfügbar", nie die Planzeit (`src/istdaten.js`). Der Schreibweg der SV prüft dieselbe Zugehörigkeit am Tag und lehnt ohne gültigen
Tag ab (`einheitZusammen`). Geprüft in `pruefungen/sicht-tagesgenau.test.js` und `pruefungen/istdaten.test.js`.
¹⁸ WP-43: im eigenen Bereich und im Springer-Pool ✓ (`einschraenkungen` nur `keinAlleindienst`,
`maxDiensteWoche`; „keine Nacht“ seit der Nachprüfung 9717ddf nur als Einsatzregel `keinNachtdienst` mit Nachtfenster und Schwelle des Betriebs (948a4ba, A1 — dieselbe Bewertung wie Planung und Server), die Wiedereingliederung nur als Einsatzregel, ¹⁰).
¹⁹ WP-43: im eigenen Bereich ✓, im Springer-Pool nicht.
²⁰ WP-43: fremde Personen ohne Datei und ohne Status-Nachweise (²); im eigenen Bereich und Pool Qualifikation, Ablauf
und `vorhanden` (auch für Status-Nachweise, am Einsatz-Gate), nie die Datei.
²¹ WP-10 (Kette A, Warnen statt sperren): Wer eine Einteilung trotz Befund der Stufe „Achtung" oder „Rechtsverstoß"
vornimmt, hinterlässt einen Eintrag im Bestätigungsprotokoll (Person, Tag, Dienst, Stufe, Befunde, freiwilliger Grund,
wer bestätigt hat, Regelstand). **Lesen:** Beschäftigte nicht (es nennt fremde Personen und Gründe). Der Betriebsrat je
Regel und Tag ohne Namen (Muster-BV, Anlage 5): `personId` und `durchId` leer, statt des Namens nur die Rolle, kein
Freitext zum Grund (nur die Grundart — ein Freitext kann Namen tragen); Befunde aus individuellen Schutz- oder
Einsatzregeln nur als „individuelle Schutz- oder Einsatzregel betroffen", Befunde zu einer aufgehobenen Abwesenheit
nur als „abwesend" (wie Abwesenheiten anderer, ²⁴). Die Schichtverantwortung sieht Einträge zu
sich und zu Personen, die am Tag des Eintrags zu ihrem Bereich gehören (tagesgenau wie ¹⁵; Pool und fremd nicht).
**Schreiben:** nur anhängen, für jede schreibende Rolle gleich (`bestaetigungenZusammen` in `server/lib/rechte.mjs`):
Person des Betriebs, gültiger Tag, bekannte Dienstart, Stufe „achtung" oder „recht" (bei „recht" ausdrücklich gelesen),
bekannte Grundart oder keine. Wer (Name, Kennung, Rolle) und Zeit setzt der Server. Bestehende Einträge sind
unveränderlich; geändert oder weggelassen mitgeschickt bleibt der gespeicherte. Die Schichtverantwortung bestätigt nur
für sich und Personen ihres Bereichs am Tag; Beschäftigte und Betriebsrat schreiben das Protokoll nicht. Bei einem
bestätigten Rechtsverstoß erzeugt der Server die Mitteilung an die Leitung (`server/lib/bestaetigungen.mjs`, Kennung
`n-bestaetigung-…`, Zustellung nach dem Speichern) — nicht die Oberfläche. Geprüft in
`pruefungen/rechtematrix-zeilen.test.js`, `pruefungen/kette-a-rundreise.test.js` und `pruefungen/warnen.test.js`.
**Nach dem Review (M1, N1, H1) gilt abweichend davon:** Befunde werden nur als Kennung aus dem Befundkatalog
(`BEFUND_KATALOG`, `server/lib/bestaetigungen.mjs`) mit Stufe angenommen und gespeichert — kein Text, keine
Fundstelle vom Client; angezeigt wird der Text des Katalogs. Die **Stufe** bestimmt der Katalog, nicht der Client
(Nachprüfung N3). Ein sperrender Befund (Katalogspalte `sperrt`, dieselbe Tabelle wie `SPERR_REGELN` der Oberfläche)
lässt sich nicht bestätigen; der Server weist ab. In der strengen Variante sperrt jeder Befund der Stufe
„Rechtsverstoß" — ein bestätigter Rechtsverstoß entsteht derzeit nicht. Höchstens 50 neue Einträge je Speichern,
höchstens 200 je bestätigender Person und Tag, höchstens 5000 insgesamt — an der Gesamtgrenze werden **neue Einträge
abgewiesen, alte nie verdrängt** (Nachprüfung B1). Auslagern in ein Monatsarchiv und Löschen nach Frist (§ 16 Abs. 2
ArbZG: zwei Jahre) sind ein eigener, protokollierter Aufbewahrungslauf — offen. Die Mitteilung an die Leitung nimmt
den Text aus dem Katalog. Der **Betriebsrat** bekommt, weil ihm der Plan (`abweichungen`) vollständig vorliegt und
schon Tag, Dienst, Aktion, Rolle oder die Reihenfolge einzelner Einträge die Person wiederfinden ließen, **nur
Zählwerte** je Monat, Regel und Stufe (`{monat, regel, stufe, anzahl}`, Nachprüfung M1-Rest); unter der
Mindestgruppe k steht „<k" (k = 5, zentrale Konstante `KLEINGRUPPE_K` in `server/lib/kleingruppe.mjs`, je Betrieb über `einstellungen.kleingruppeK` nur erhöhbar; Betreiberentscheidung 2026-11-29, vorher 3). Keine Einträge, keine Kennungen, kein Name, kein Freitext; Schutz- und
Einschränkungsbefunde nur als `schutz`, Altbestand mit Text nie im Wortlaut (`sonstiges`). Fachlich offen: Reicht das
der Mitbestimmung, und welche Mindestgröße? Geprüft zusätzlich in `pruefungen/review-wp10.test.js`.
**Server-Durchsetzung (WP-11):** Der Server prüft jede neue oder geänderte Einteilung in `abweichungen` mit derselben
Schutzprüfung wie die Oberfläche (`schutzEinsatz`, `server/lib/schutzpruefung.mjs`, auf den gespeicherten Rohdaten —
für die Schichtverantwortung gleichwertig zu ihren Einsatzregeln) und weist ab, was hart sperrt, ebenso „nicht im
Bestand" (`server/lib/schutzdurchsetzung.mjs`); bestehende Einteilungen bleiben unberührt. Geändert ist auch eine
Einteilung, deren Abweichung **gelöscht** wird (B-H5, „zurück zur Schichtfolge“): Ab heute prüft der Server dann den
Dienst aus der Schichtfolge wie einen gesetzten (dieselben Antworten 403/409, Bestätigung zu Person und Tag ohne
Abweichung möglich); ebenso Tage ab heute (120 Tage), die eine gelöschte, verkürzte oder für einen Tag aufgehobene
Abwesenheit wieder dienstpflichtig macht (höchstens 2 000 Tage je Übermittlung, sonst Absage „in kleineren
Schritten“, bewusste Mengensperre auch ohne Befund). Vergangene Tage nicht (Löschlauf, Aufbewahrung). Verletzt schon
der Dienst aus der Schichtfolge eine Regel, geht „zurück zur Schichtfolge“ nicht (403); Ausweg: den Tag ausdrücklich
auf „-“ oder einen anderen Dienst setzen. Die Dienstart kommt aus
dem neuen Stand; eine unbekannte sperrt (fail-closed). Ändert eine Übermittlung Dienstzeiten, Schichtfolge (`zyklus`,
`anker`), Einheiten (Versatz) oder Zugehörigkeit, Springer oder Schichtdienst einer Person, rechnet der Server für
jede geschützte Person die nächsten 120 Tage vorher und nachher nach (Abweichung, sonst Schichtfolge) und weist ab,
wenn dadurch ein sperrender Befund **neu** entsteht (Review F2); ein schon bestehender blockiert nicht. Grenzen dieser
Nachrechnung: Teilzeit und Posten bleiben außer Acht (im Zweifel streng), Abwesenheiten zählen nicht als frei, Tage
jenseits von 120 prüft nur die Planprüfung der Oberfläche. Eine Bestätigung zu einer
solchen Einteilung weist er ab, auch wenn der Client nur warnende Befunde nennt. **Seit WP-22 überholt (Abschnitt 2):** Bis dahin nur in der Oberfläche
durchgesetzt waren: Ruhezeit unter 11 Stunden, keine Nacht / kein Alleindienst / Höchstzahl Dienste aus
`einschraenkungen`, gesetzliche Qualifikationen und Einweisungen je Gerät — sie brauchen die Planlogik (Rotation,
Besetzung, Nachtfenster des Betriebs) auf dem Server — jetzt `server/lib/fachpruefung.mjs`. Geprüft in `pruefungen/schutzpruefung-eine.test.js`.
**Nachprüfung WP-11:** Jugendliche ab 16 Jahren sperrt die Prüfung nur noch für 23–6 Uhr (auch Beginn vor 6 Uhr);
20–23 Uhr ist „Achtung" (bestätigungspflichtig) oder — mit der Betriebseinstellung `einstellungen.jugendschutz`
`{ mehrschichtig: true }` (§ 14 Abs. 2 Nr. 2 JArbSchG) — ein Hinweis. Die Einstellung schreiben Rollen mit
`org.edit` oder `pattern.edit` (Leitung, Kundenrolle, Planung — Nutzerentscheidung); für alle anderen bleibt der gespeicherte Wert, eine andere Form als
`{ mehrschichtig: boolean }` weist der Server ab, Zeitpunkt und Person (`geaendertAm`, `geaendertVon`) setzt er selbst
(`jugendschutzZusammen`, `server/lib/rechte.mjs`). Die Schichtverantwortung bekommt dafür die neutrale Einsatzregel
`nachtAb23NichtZulaessig` (vor dem 16. Geburtstag `nachtNichtZulaessig`). Eine Dienstart, die in der Schichtfolge
oder in einer Einteilung ab heute noch verwendet wird, lässt sich nicht löschen — für alle Personen gleich, die
Meldung nennt Person und Tag, kein Merkmal (N1). Eine neu angelegte Person, ein Ein- oder Austritt und ein Statuswechsel gelten als Strukturänderung: Der Server rechnet ihre Dienste aus der Schichtfolge nach (Review U1). Einwilligungen nach dem Mutterschutzgesetz an der Person (`mutterschutzEinwilligungen`, Nutzerentscheidung) lesen und schreiben wie die Schutzmerkmale nur Planung, Leitung und Kundenrolle, die eigene Person liest ihre eigenen; Form, `geaendertAm` und `geaendertVon` prüft bzw. setzt der Server (`einwilligungenZusammen`). Das Ende ist Pflicht; dass sich Einwilligungen geändert haben, steht ohne Inhalt im Betriebsprotokoll. Die Schichtverantwortung bekommt daraus nur Abschnitte ab heute, ohne vergangene Grenzen und unter Namen, die kein Merkmal nennen (`einsatzfensterBis22`, `sonntagFreigegeben`; Review M1). **Restrisiko (ehrlich):** Die Namen sind faktisch merkmalsspezifisch — nur der Mutterschutz erzeugt heute `einsatzfensterBis22` und `sonntagNurMitFreigabe`/`sonntagFreigegeben`; bei einer erwachsenen Person kann die Schichtverantwortung aus der Sonntagsregel oder dem Muster der Regeln auf einen Mutterschutz schließen. Das ist ein Punkt für die DSFA und die Betriebsvereinbarung (offen). Eine Änderung an Mutterschutz, Einwilligung oder Geburtsdatum wird **immer gespeichert** — die Erfassung des Schutzes blockiert nichts (Nachprüfung 9717ddf, M2). Der Server rechnet bestehende Einteilungen im Horizont nach (auch aus der Schichtfolge); widersprechen welche, bekommen Planung und Leitung eine dringende Mitteilung (Person, Tag, „Einteilung widerspricht Schutz- oder Einsatzregel der Person“), und die Planprüfung zeigt den sperrenden Befund, bis umgeplant ist. Neue widersprechende Einteilungen bleiben gesperrt (403). Offene Konflikte bleiben sichtbar, bis umgeplant ist: Pflichtaufgabe auf der Startseite von Planung und Leitung, Markierung der Zelle im Monatsplan; gerechnet wird die Schichtfolge ein Jahr voraus und jede künftige ausdrückliche Einteilung (948a4ba, A2). Werden Schutzangaben entfernt, steht das ohne Inhalt im Betriebsprotokoll und die Leitung bekommt eine Mitteilung ohne Person. Eine neue Einwilligung beginnt frühestens heute; bestehende Einteilungen vor ihrem Beginn werden nicht nachträglich zulässig. Geprüft in `pruefungen/nachpruefung-wp11.test.js`.
²² WP-10 d.3 (Kette A): Ein Eintrag in der Selbstplanung trägt seit „Warnen statt sperren" die Hinweise, die bei der
Eintragung gegen den Dienst sprachen (`hinweise`, z. B. „dieser Dienst ist bereits gedeckt") — die Person darf sich
trotzdem eintragen, die Planung entscheidet bei der Übernahme mit dem Warndialog und prüft dort neu. Beschäftigte sehen
von anderen nur Tag und Dienst, die Schichtverantwortung Einträge aus ihrem Bereich am Tag vollständig. Schreiben:
Beschäftigte und Schichtverantwortung nur die eigenen Einträge einer offenen Runde (`selbstplanungZusammen`); `hinweise`
nur als Liste von höchstens 12 Texten mit je höchstens 300 Zeichen, sonst fällt das Feld weg (die Eintragung bleibt).
²³ WP-10 d.2 (Kette A, Beschäftigungsmodelle): `beschaeftigungsmodell` (Minijob, Midijob, Werkstudent, kurzfristig …)
und `stundenGrenzeMonat` sind Vertragsangaben mit Lohnbezug (Entgeltgrenze). Die eigene Person sieht sie
(`EIGENE_PERSON`), ändern kann sie sie nicht (nicht in `SELBST_FELDER`); Planung, Leitung und Kundenrolle lesen und
schreiben sie (`VOLL_PERSON`), beide Vollausgaben enthalten sie. Die Schichtverantwortung bekommt sie — im Zweifel
restriktiv — auch im eigenen Bereich nicht; ob sie für die Einteilung eine neutrale Monatsgrenze braucht (wie die
Wochenstundengrenze in `planungsregeln`, ¹⁰), ist eine offene fachliche Frage. Beschäftigte und Betriebsrat sehen sie
bei fremden Personen nicht. Seit WP-11 pflegt die Oberfläche die Felder (Personalakte, nur mit `staff.edit`);
die Kataloge (WP-10 d.2) nehmen sie auf, Rundreisen in `pruefungen/kette-a-rundreise.test.js`.
²⁴ WP-10 d.5 (Kette A): **Abwesenheit für einen Tag aufheben.** Teilt der Warndialog eine Abwesenheit, um eine
Person an einem Tag einzuteilen (`abwesenheitTagAufheben`, `src/warnstufen.js`), ändert das einen bestehenden
Eintrag in `abwesenheiten` und legt für den Rest einen neuen an. Schreibumfang: Planung, Leitung und Kundenrolle
(wie jede Pflege von Abwesenheiten). Die Schichtverantwortung nicht — der Server lehnt Änderungen bestehender
Abwesenheiten über ihren Zugang ab (`einheitZusammen`, Fall `abwesenheiten`), der Warndialog bietet es ihr nicht
an. Beschäftigte nicht (nur neue eigene Krankmeldungen). Protokoll: der Eintrag im Bestätigungsprotokoll (Befund
„abwesend", Stufe Achtung, ²¹), die Planänderung (`aenderungen`) und die Mitteilung an die Person. Der Server
erzwingt den Protokolleintrag zu einer geteilten Abwesenheit bisher nicht (offen, WP-11). Seit B-H5 prüft er aber die
Tage, die das Aufheben wieder dienstpflichtig macht, wie neue Einteilungen (Ruhezeit, Schutz, Qualifikation; ²¹).
²⁵ Review WP-10, K1 (Art. 9 DSGVO): Beim Übernehmen einer Runde hielt die Oberfläche bis dahin „nicht übernommen"
samt Wortlaut des Befunds fest („MuSchG § 5 …", „abwesend (Krank)"), und der Rundenkopf ging per `{...r}` an
Beschäftigte und Schichtverantwortung — auch aus fremden Bereichen. Jetzt: Der Grund ist eine Kennung
(`fehlt`, `schutz`, `abwesend`, `befund`, `auswahl`; `server/lib/selbstplanung.mjs`) — Schutz- und Einsatzregeln
heißen alle „Schutz- oder Einsatzregel", eine Abwesenheit nur „abwesend". Der Server nimmt `nichtUebernommen` nur als
`{personId, datum, dienstId, grund}` mit bekannter Kennung an (sonst `befund`). Gelesen wird der Rundenkopf für
Beschäftigte und Schichtverantwortung per Positivliste (`RUNDENKOPF`); `nichtUebernommen` Beschäftigte nur die eigenen,
die Schichtverantwortung nur eigene und Bereich am Tag (tagesgenau, ¹⁵), jeweils nur als Kennung — auch ältere,
noch als Text gespeicherte Gründe gehen nur als „befund" hinaus. Der Betriebsrat bekommt die Selbstplanung nicht.
²⁶ WP-26, Präzisierung, keine neue Leserecht-Spalte: **Auskunft nach Art. 15 DSGVO** (`GET /api/auskunft`,
`server/lib/auskunft.mjs`, eigene Bremse). Eine Person mit Personenbezug in der Sitzung bekommt *über sich selbst*
ihre gespeicherten Daten, auch Felder, die sie in `GET /api/bestand` nicht sieht (z. B. Notfallkontakt, Bank,
Steuer). Dazu kommen:
- eigene Stempel mit Ortsbefund, Ist-Zeiten, Plan, Abwesenheiten mit Anmerkung, eigene Anträge ganz;
- fremde Anträge, an denen sie als Tauschpartner beteiligt ist, nur im Gerüst (`id`, `typ`, `von`, `bis`, `status`,
  `personId`, `partnerId`; wie `sicht.mjs`);
- Planänderungen, Mitteilungen, die eigenen Einträge der Sammlungen, die `/api/bestand` ihr allein zeigt, Einträge im
  Betriebsprotokoll mit ihrer Kennung, das eigene Konto ohne Geheimnisse;
- ihre Protokollzeilen (nur desselben Betriebs: `mandantId`; ältere Zeilen ohne Betrieb nur in Räumen mit einem
  Betrieb) samt der Auskünfte, die die Leitung über sie erteilt hat;
- ob Push-Anmeldung und Kalenderverweis bestehen.

Zwei Einschränkungen der Selbstauskunft (WP-26): Zeilen „Auskunft durch die Leitung über mich“ gehen nur als
`{ zeit, art, rolle }` hinaus — ohne Herkunft und ohne Person der Leitung (N-2). Bestätigungen aus dem
Bestätigungsprotokoll (`bestaetigungen`, WP-10) **über** die Person kommen mit den Feldern des Eintrags, aber ohne die
bestätigende Person (`durch`, `durchId`) — nur deren Rolle (N-4). Bestätigungen, die die Person selbst für andere
abgab, und die Zählwerte des Betriebsrats sind nicht Teil der Auskunft.

Leitung und `kunde` bekommen *für eine Person des eigenen Betriebs* (`?person=`) genau ihre eigene Sicht
(`bestandFuerRolle`): **kein** Protokoll (das sieht sonst nur der Betreiber), **kein** Push-, Kalender- oder
Kontostatus. Andere Rollen bekommen eine Auskunft nur über die eigene Person, der Betreiber keine. Jede Auskunft steht
im Protokoll. Die Oberfläche (Datenschutz → „Auskunft erzeugen“ für die Leitung, Einstellungen → „Deine Daten“ für jede
Person) holt die Auskunft seit 2026-12-03 über genau diesen Weg (`src/lib/auskunft-ausgabe.js`, W5); sie baut angemeldet
keine eigene mehr aus dem Bestand im Browser. Lehnt der Server ab, entsteht keine Datei.
²⁸ WP-20, Präzisierung der Zeilen „Stempeldaten, Ortsurteil“ und „Einsatzorte“, keine neue Spalte: **Einsatzorte und Prüfmodus.** Eine Dienstart
kann einen eigenen Referenzort haben (`ortModus`: `standort` = Standort der Einheit, `einsatzort`, `aussendienst`). Der
Server entscheidet; die Koordinate des Geräts ist nur Eingabe und wird weder gespeichert noch zurückgegeben. Gespeichert
werden Status, Grund, Genauigkeit, Referenz (Art, Kennung, Name) und die **Abstandsklasse** (innerhalb, bis 1 km, bis 5 km,
darüber); die auf 50/100 m gerundete Entfernung nur am Standort der Einheit, bei Einsatzorten nie. **Einsatzorte** liegen in
`m.einsatzorte` (getrennt von Standorten, die Preis und Feiertage bestimmen); Koordinaten und Umkreis sehen nur Planung und
Leitung (`sicht.mjs`: für Beschäftigte, Betriebsrat und Schichtverantwortung `WEG`). Der **Prüfmodus**
(`einstellungen.geoModus`: `hinweis` = Vorgabe, `pflicht`) wirkt nur bei eingeschalteter Standortprüfung; schalten darf nur
`org.edit`, „pflicht“ nur mit der Bestätigung zu Datenschutz und **Mitbestimmung** (technischer Nachweis, keine
Einwilligung; Wann/Wer setzt der Server). „pflicht“ lehnt nie ab (E3): Ein Stempel mit nicht bestätigtem Ort bekommt die
Markierung `ORT_PRUEFEN` für die Klärung durch die Leitung; beim Außendienst gibt es keinen Ort, also keine Markierung.
Stempelergebnisse fremder Personen sehen weiter nur Leitung und Planung (`einstempeln` `NUR_EIGENE`, Schichtverantwortung
und Betriebsrat ohne Zugriff). **Aufbewahrung:** Standort-Ergebnisse (`geoStart/-Ende`, `ortStart/-Ende`, `innerhalb…`,
`geprueft…`) gehen mit der Frist der Gründe (`gruendeMonate`, Vorgabe 3 Monate) aus den Stempeln; Zeiten und Kennzeichen
bleiben bis zur Plandatenfrist (`aufbewahrung.mjs`). Geprüft in `pruefungen/geo-einsatzorte*.test.js`.
**Offenes Risiko (Review M1): Planung kann bestätigten Pflichtmodus über Dienstart-Zuordnung/Koordinaten aushebeln.** Dienstarten
und Einsatzorte pflegen Planung und Leitung (`pattern.edit`/`org.edit`); die Planung kann dadurch den Referenzort einer
Dienstart (`ortModus`, `einsatzortId`) oder Koordinate und Umkreis eines Einsatzorts ändern und so die Prüfung des
Pflichtmodus umgehen. Das Recht bleibt unverändert (Entscheidung der Leitung offen); die Änderung trägt Wann/Wer vom Server
(`ortGeaendertAm/-Von` an der Dienstart, `einsatzorteGeaendertAm/-Von` am Betrieb). Details: `docs/acc45/wp20-nachweis.md`.

³⁰ RB-2 (Betreiberentscheidung 2026-11-11), neue Zeile „Krankmeldungen in Bearbeitung“: **zweistufige Krankmeldung.** Eine
eingehende Krankmeldung ist ein Fall in `krankmeldungen` (`server/lib/krankmeldung.mjs`) mit Status eingegangen →
vorläufig bestätigt → endgültig bestätigt und einem Verlauf (Schritt, Person, Rolle/Funktion, Zeit). Wirksam (Plan, Ist,
Konto, Lohn, Ersatzsuche, Auswertungen, Kalender) ist nur die Abwesenheit, die die endgültige Bestätigung anlegt — der
Fall selbst zählt nirgends. Sicht (`sicht.mjs`, Positivliste): Beschäftigte die eigenen Fälle (Zeitraum, Anmerkung,
Status, ohne Verlauf); Schichtverantwortung die eigenen und die von Personen ihres Bereichs (an einem Tag des
Zeitraums) nur mit Zeitraum und Status — keine Anmerkung, kein Verlauf; Betriebsrat und Betreiber nichts; Planung,
Leitung, Kundenrolle und Vollausgabe alles. Das Feld kommt beim Speichern für jede Rolle aus dem gespeicherten Stand;
geändert wird es nur über `POST /api/krankmeldung` (Abschnitt 2). Auskunft nach Art. 15: eigene Fälle mit Verlauf;
Löschlauf (Vorschau und Lauf): mit der Frist der Gründe nicht wirksame Fälle (offen, abgelehnt, zurückgezogen) ganz entfernen, wirksamen die Anmerkung nehmen. Geprüft in `pruefungen/rechtematrix-zeilen.test.js` und
`pruefungen/rb2-krankmeldung.test.js`. RB-4: Zu jedem neuen Fall bekommen Planung, Leitung und — nur bei Dienst der
gemeldeten Person im Bereich ab heute — die zuständige Schichtverantwortung eine neutrale Mitteilung (ohne Name, Tag,
Anmerkung; Abschnitt 2, `POST /api/krankmeldung`); `pruefungen/rb4-krankmeldung-benachrichtigung.test.js`.

²⁹ WP-16, neue Zeilen „Monatsabschluss“: **Status und Details.** Beschäftigte, Betriebsrat und Schichtverantwortung bekommen je
abgeschlossenem Monat nur `{abgeschlossen: true}` (`sicht.mjs`, `abschlussStatus`) — damit die Oberfläche Korrektur und
Antrag dort nicht anbietet. Wer, Wann, Grund, Verlauf, Prüfsumme der Ist-Daten und die nach dem Abschluss abgewiesenen
Stempel (mit Person und Tag) sehen nur Planung und Leitung (samt Kundenrolle und Vollausgabe); der Betreiber nichts. Der
Abschluss kommt beim Speichern immer aus dem gespeicherten Stand (`abschlussAusGespeichert`), für jede Rolle; geändert wird
er nur über `POST /api/monatsabschluss` (Abschnitt 2). Geprüft in `pruefungen/rechtematrix-zeilen.test.js` und
`pruefungen/monatsabschluss.test.js`. **Eingefrorenes Ist** (Review H1, `istEingefroren`, `server/lib/isteinfrieren.mjs`):
Der Abschluss friert das Ist je Person und Tag ein (Dienst samt Zeiten und Pause, Dauer, Abwesenheitsart); Konto, Lohn und
Auswertungen rechnen im abgeschlossenen Monat nur damit. Sichtbar wie die Zeiterfassung: Beschäftigte nur die eigenen Tage,
Betriebsrat nichts, Schichtverantwortung eigene und Bereich am Tag (Abwesenheitsart wie bei den Abwesenheiten), Planung
und Leitung alles; über das Speichern nicht änderbar. Seit dem WP-16-Nachtrag (Schema 2) dazu je Person und Monat Soll,
Zuschläge und Zugehörigkeit (Sicht wie die Tage; Schichtverantwortung nur, wenn die Person den ganzen Monat im Bereich war)
und je Betrieb und Monat das Verzeichnis der Dienstarten, Lohnarten und Zuschlagsregeln (`*|JJJJ-MM`, ohne Personenbezug;
für alle, die eingefrorene Tage bekommen). Seit dem dritten Nachtrag (Schema 3) je Person und Monat außerdem Ist-Summe,
Konto zum Monatsende, Übertrag, Bereitschaft/Ruf und Personalangaben für die Lohnausgabe — Beschäftigte nur im eigenen
Eintrag; die Schichtverantwortung bekommt Monatseinträge anderer nur im Positivkatalog Soll, Zuschläge, Nachtdienste,
Zugehörigkeit, Einheit. Das Verzeichnis bekommen Beschäftigte und Schichtverantwortung nur mit Schema, Dienstarten,
Zuschlagsregeln und Rechenstand — ohne Lohnarten (`lohnarten` ist für sie WEG). Abgewiesene Stempel: Frist der Gründe, in der Auskunft, bei
Anonymisierung der Person entfernt (Review M2).
²⁷ WP-23, Präzisierung der Zeile „Plan“ (Einteilungen, `abweichungen`), keine neue Spalte: **Entwürfe.** Ein Monatsplan
ist ein Entwurf, bis die Planung ihn freigibt (`freigaben[JJJJ-MM]`). **Beschäftigte** bekommen die Einteilungen
eines nicht freigegebenen Monats nach heute nicht (`planOhneEntwurf`, `server/lib/sicht.mjs`) — weder die eigenen noch die
anderer. Sichtbar sind die Einteilungen freigegebener Monate und jeder Tag bis einschließlich heute (Berliner Zeit):
Was heute oder früher liegt, ist in Kraft und kein Entwurf; „Mein Dienst heute“, das Einstempeln und die Ist-Ansichten
brauchen es. Ein Eintrag ohne gültigen Tag im Schlüssel geht nicht hinaus. Der **Betriebsrat** behält
den ganzen Plan: Die Mitbestimmung bei Beginn, Ende und Verteilung der Arbeitszeit setzt voraus, dass er den Entwurf
vor der Freigabe prüfen kann. Schichtverantwortung, Planung, Leitung und Kundenrolle planen selbst und sehen ihn.
Dasselbe gilt für `postenPlan` und `bereichsPlan` (Einteilungen „Person|Tag“) und die daraus abgeleiteten `objekte`: Für
Beschäftigte gehen nur die eigenen Einteilungen freigegebener Monate und vergangener Tage hinaus (`eigenOhneEntwurf`,
`objekteEigene` in `sicht.mjs`); sonst verriete ein Objekt oder ein Bereich die Entwurfsplanung. Die Zeile „Plan“
(`abweichungen`) ist für Beschäftigte VOLL und wird nur über diese Fußnote gefiltert; ihre Zellen in den Zeilen Posten und
Bereiche tragen deshalb den Verweis ²⁷.
**Übergangsregel und ihre Kehrseite:** Der Filter wirkt nur, solange der Betrieb die Pflicht eingeschaltet hat oder mindestens
einen Monat freigegeben hat. Deshalb bekommen neue Betriebe die Pflicht von Anfang an, und die Leitung
bekommt die Aufgabe „Planfreigabe aktivieren“, solange sie fehlt. **Freigaben zurücknehmen (WP-23b, M2):** Die Oberfläche
hat keine Rücknahme, die API erlaubte sie aber bisher: Wer `freigaben` leer, als Liste oder gar nicht schickte, nahm einem
Betrieb ohne Pflicht den Filter. Jetzt prüft der Server die Form (Objekt, neue Schlüssel `JJJJ-MM`, sonst abgewiesen),
erhält entfernte Freigaben für alle ohne `org.edit` stillschweigend (Planung, Beschäftigte, Schichtverantwortung) und
lässt den Filter einrasten: Nimmt die Leitung (`org.edit`) die letzte Freigabe zurück, setzt der Server
`planFreigabePflicht` auf true, Wann/Wer vom Server; die Rücknahme steht im Betriebsprotokoll („freigabe-zurueckgenommen“,
nur die Zahl). Ob ein Monat nach der Rücknahme für Beschäftigte, die ihn schon sahen, wieder Entwurf wird, ist fachlich
offen (siehe Nachweis). **Einstellungen weglassen (Delta-Review):** Fehlt `einstellungen` in der Übermittlung oder ist es kein
Objekt (null, Text, Zahl), gilt der gespeicherte Stand der Einstellungen (Pflicht samt Wann/Wer und alles Übrige); auch hier
schaltet die Planung den Schutz nicht ab, und bei der Leitung entfällt die Pflicht nicht ohne Wann/Wer.
**Bewusste Ausnahme (N1, offene Entscheidung):** Die eigene Vergabe einer Ausschreibung (`vergebenAn`/`vergebenZeit`) bleibt
für die betroffene Person auch an Entwurfstagen sichtbar (Sonde MK-VERGEBEN-EIGEN, `rechtematrix.test.js`). Das passt nicht
zum Wortlaut „weder eigenen noch fremden Entwurf“ oben; es ist nicht geändert, sondern wird fachlich entschieden.
**Weitere Sammlungen mit Datum (WP-23b):** `ausschreibungen` — „vergeben an/Zeit“ nur, wenn es die eigene Person war
(sonst null); `sondereinsaetze` — unter `zugeteilt` nur die eigene Person (ob Sondereinsätze der Planfreigabe unterliegen,
ist fachlich offen und nicht entschieden); `unterschreitungen` — Einträge der Entwurfstage fehlen für Beschäftigte
(freier Grund, kann Namen tragen); `einspruenge` und `selbstplanung` — nur die eigenen, bewusst auch an Entwurfstagen
(keine Planung, sondern Äußerung der Person); der Betriebsrat sieht `unterschreitungen` unverändert (Entscheidung zu
Betriebsrat/Schichtverantwortung offen).
Gespeichert wird nichts anders: Beschäftigte schreiben `abweichungen` nicht (`eigenesZusammen`).
**Wann der Filter wirkt (Übergang):** nur wenn der Betrieb die Freigabe benutzt (mindestens ein freigegebener Monat)
oder `einstellungen.planFreigabePflicht === true` (`server/lib/planfreigabe.mjs`, `planFreigabeAktiv`). Sonst sähen
Beschäftigte eines bestehenden Betriebs ohne Freigaben nach dem Ausrollen keinen Einsatz mehr. Den Schalter setzt nur
`org.edit` zusammen mit `plan.publish` (Leitung; nicht die Kundenrolle — RB-3, Review PR #206: umlegen in beide Richtungen ergibt 403 mit Grund, die Oberfläche zeigt ihr keine Schaltfläche und keine Aufgabe); Form und Wann/Wer prüft und setzt der Server (`planFreigabeZusammen`,
`planFreigabePflichtGeaendertAm/Von`). Neue Betriebe (Selbststart, Erstbefüllung, Provisionierung, Testräume) starten
mit `true`. Solange der Filter bei einem bestehenden Betrieb aus ist, bekommt die Leitung die dringende Aufgabe
„Planfreigabe aktivieren“. Die abgeleitete Antwortmarke `sichtEntwuerfe` (nie gespeichert) sagt der Oberfläche, dass
der Filter wirkt; sie zeigt dann „noch nicht veröffentlicht“ statt eines aus der Schichtfolge gerechneten Dienstes.
**Bewusst nicht gefiltert — Selbstauskunft (Art. 15):** `auskunft.mjs` liefert die eigenen Abweichungen und den Plan der
nächsten 62 Tage auch aus Entwurfsmonaten. Es sind die eigenen Daten der Person, der Auskunftsanspruch ist nicht
auf freigegebene Stände beschränkt (Alternative im Nachweis `docs/acc45/wp23-nachweis.md`). **Offen:** Der
Kalender-Feed (`kalender.mjs`) hat keine Serversperre — der Client rechnet die Termine —, das ist ein Folgepunkt von
WP-24. Der Betriebsrat behält den ganzen Plan (fachlich offen, siehe Nachweis). Geprüft in
`pruefungen/entwuerfe.test.js` und `pruefungen/entwuerfe-oberflaeche.test.js`.
Jedes Feld aus `PERSONENFELDER` (`server/lib/sicht.mjs`) ist in `pruefungen/rechtematrix-zeilen.test.js` genau einer
Zeile zugeordnet; ein neues Feld ohne Zuordnung macht den Test rot. Ausgenommen sind nur die abgeleiteten Felder
`sichtbereich` und `planungsregeln` — sie entstehen in der Antwort und werden nie gespeichert.
¹⁶ WP-43, Präzisierung (vorher stand hier ✓, geprüft war schon immer –): Beschäftigte, Betriebsrat und
Schichtverantwortung bekommen von fremden Personen Rolle, Status, Ein-/Austritt und Zugehörigkeit (Katalog `PLAN`),
nicht aber `rolleSeit` und `rolleVerlauf`. Ob sie den Verlauf brauchen, ist offen; geöffnet wird er nicht ohne Entscheidung.

Ganz oben im Bestand bekommen alle Rollen außer dem Betreiber nur `version`, `stand`, `session` und
genau den eigenen Betrieb (A).

**Unbekannte Rolle (Commit D1d, A):** Die Spalten oben sind abschließend — `betreiber`, `leitung`, `planer`,
`subplaner`, `mitarbeiter`, `betriebsrat` und `kunde` (ältere Codes; ohne Rollenangabe gilt `kunde`).
Eine Sitzung mit einer anderen Rolle bekommt keinen Bestand: `bestandFuerRolle` und `zusammenfuehren` geben
`null`, jeder Endpunkt von `/api` außer `abmelden` antwortet 403. Bis dahin fiel sie auf den eigenen Betrieb im
Rohzustand durch. `/einrichten` nimmt nur diese Rollen an (sonst 400).
Commit D1e: Eine solche Sitzung entsteht nicht mehr — Anmeldung mit Code, Demozugang und Kontoanmeldung
(Mitgliedschaft) antworten 403 ohne Sitzung und ohne die Rolle zu nennen. Eine bestehende bekommt auch auf
`/kalender/*` und `/zustellung/*` 403 (ausgenommen das Abmelden des eigenen Geräts). Geprüft wird die
gespeicherte Rolle der Sitzung: Eine unbekannte Kontorolle wird nicht dadurch gültig, dass die gebundene Person
im Betrieb eine bekannte Rolle hat.

**Schreibweg dazu (A):** Was eine Rolle nicht sieht, kommt beim Speichern aus dem gespeicherten Stand
(Rückfüllung: `schichtRueckfuellen`, `vollRueckfuellen`); mitgeschickte verborgene Werte sind wirkungslos
oder werden abgewiesen. Betreiberfelder oben und im Betrieb schreibt nur der Betreiber (1e.2a).

**Branchenmodule (WP-19, A):** Welche Pakete gebucht sind (`pakete`), bleibt Vertragsfeld des Betreibers.
Innerhalb gebuchter Pakete schaltet der Betrieb die Module in `einstellungen.branchenmodule` — schreiben
dürfen nur Rollen mit `org.edit` (Leitung, Kundenrolle); für alle anderen bleibt der gespeicherte Stand.
Form `{ an: boolean, parameter?: {…} }` je bekanntem Modul, Parameter nach Typ und Grenzen der Registry;
Einschalten nur, wenn das Paket gebucht und das Modul nicht mehr „geplant" ist, Ausschalten immer; Wann und
Wer setzt der Server (`branchenmoduleZusammen`, `server/lib/branchenmodule.mjs`). Lesen wie die übrigen
Einstellungen. Daten, die ein Modul später anlegt, bekommen vorher je eine eigene Zeile in dieser Matrix.
Geprüft in `pruefungen/branchenmodule.test.js`.
- *Kontimodelle* (`server/lib/modul-kontimodelle.mjs`): keine neuen Daten. Der Assistent rechnet nur; was er
  übernimmt, schreibt die Oberfläche in die bestehenden Felder `zyklus`, `anker`, `einheiten` (wie bisher
  `pattern.edit`). Parameter `sollWochenstunden`, `stundenJeFreischicht` in `einstellungen.branchenmodule`.
  Geprüft in `pruefungen/modul-kontimodelle.test.js`.
- *Anlagen* (`server/lib/modul-anlagen.mjs`): keine neuen Betriebsfelder. Eine Anlage ist ein Eintrag in
  `betriebsmittel` mit `art: "anlage"` und den Feldern `mindestBesetzung`, `laufzeit`; Lesen und Schreiben wie
  Betriebsmittel (Positivkatalog `betriebsmittel` in `server/lib/sicht.mjs`: Beschäftigte und
  Schichtverantwortung sehen nicht ausgegebene Betriebsmittel, also auch Anlagen; Betriebsrat nicht). Der Server
  weist eine falsche Form ab (`anlagenZusammen`). Befunde nur als Hinweis und nur bei aktivem Modul.
  Geprüft in `pruefungen/modul-anlagen.test.js`.
- *Maschinenqualifikationen* (`server/lib/modul-maschinenqual.mjs`): keine neuen Betriebsfelder. Liest
  `kompetenzen` und `kompetenzNachweise` wie bisher (Positivkatalog unverändert: Beschäftigte nur eigene
  Zuweisung, Schichtverantwortung ohne fremde Kompetenznachweise ¹⁸); neues Feld `befaehigtePerson` (Ja/Nein) an
  der Kompetenz, Form vom Server geprüft (`maschinenqualZusammen`). Die Matrix Person × Anlage wird in der Oberfläche
  nur aus dem gerechnet, was die Rolle ohnehin ausgeliefert bekommt (vorgesehen für Planung und Leitung). Befunde nur als Hinweis und nur bei aktivem Modul
  (setzt aktives Modul „anlagen" voraus). Geprüft in `pruefungen/modul-maschinenqual.test.js`.
- *Geteilte Dienste* (`server/lib/modul-geteilterdienst.mjs`): keine neuen Betriebsfelder. Das Feld `zweiterAbschnitt` einer
  Dienstart gibt es im Bestand; Dienstarten ändern nur Rollen mit `org.edit` oder `pattern.edit` (WP-22). Der Server
  weist eine falsche Form des zweiten Abschnitts ab (`geteilterdienstZusammen`: Uhrzeiten, Lücke, höchstens 24 Stunden
  Spanne). Parameter `hoechstSpanneStunden` in `einstellungen.branchenmodule` (nur `org.edit`). Befunde nur als
  Hinweis, nur bei aktivem Modul; die Rechnung braucht nur die Dienstart und die Dienste der Nachbartage. Das Stempeln je Abschnitt ist
  rechnerisch vorbereitet (`istJeAbschnitt`), die Ablage zweier Stempelpaare je Tag noch nicht angebunden.
  Geprüft in `pruefungen/modul-geteilterdienst.test.js`.
- *Posten* (`server/lib/modul-posten.mjs`): zwei neue Betriebsfelder. `objekte` (Objekte mit Posten, Sollbesetzung
  und verlangten Qualifikationen; keine Personendaten) liefert der Server Planung und Leitung voll, Beschäftigten und der
  Schichtverantwortung nur mit Einteilung (eigene Einteilung bzw. Einteilung im eigenen Bereich am Tag), dem Betriebsrat
  nicht — **Nutzerentscheidung W3 offen**, bis dahin konservativ. `postenPlan`
  (Einteilung auf Posten, Schlüssel „Person|Tag“) sehen Beschäftigte nur für sich selbst, die Schichtverantwortung
  im eigenen Bereich am Tag (`schichtSchluessel`, tagesgenau), Betriebsrat und Betreiber nicht; Planung und
  Leitung voll. Beide schreiben nur Planung und Leitung (Voll-Schreibweg); der Server prüft die Form
  (`postenZusammen`: Kennungen, Soll 0 bis 99, Schlüssel mit echtem Tag, nur Neues oder Geändertes streng). Die
  Selbstauskunft nach Art. 15 DSGVO nennt die eigenen Einteilungen auf Posten (`postenzuordnungen`). Befunde nur
  als Hinweis und nur bei aktivem Modul. Die Posten-Dienstarten des Bestands (`posten: true`) bleiben unverändert.
  Postenwechsel innerhalb eines Dienstes (WP-19.1, Wert als Liste zeitlich abgegrenzter Abschnitte): anlegen und ändern
  nur Leitung und Planung (`postenWechselZusammen`; nicht Kundenrolle, nicht Demo), Schreibweg der Schichtverantwortung
  bleibt geschlossen; Sicht wie `postenPlan`. Geprüft in `pruefungen/modul-posten.test.js` und `modul-posten-wechsel.test.js`.
- *Bereichsplan* (`server/lib/modul-bereichsplan.mjs`): ein neues Betriebsfeld und ein Feld an der Einheit. Die Bereiche
  (`einheiten[].bereiche`: Kennung, Name, Soll je Dienstart; keine Personendaten) liefert der Server mit den Einheiten
  an alle Rollen. `bereichsPlan` (Zuordnung, Schlüssel „Person|Tag“ → Bereich) sehen Beschäftigte nur für sich selbst,
  die Schichtverantwortung im eigenen Bereich am Tag (`schichtSchluessel`), Betriebsrat und Betreiber nicht; Planung und
  Leitung voll. Schreiben: Planung und Leitung über den Voll-Schreibweg (`bereichsplanZusammen`, nur Neues oder
  Geändertes streng, Tage höchstens zwei Jahre von heute entfernt); die Schichtverantwortung ordnet Personen ihres Bereichs am Tag Bereichen der eigenen Einheit zu
  oder hebt die Zuordnung auf (`einheitZusammen`, Fall `bereichsPlan`; höchstens 500 Änderungen je Speichern, Tage wie oben; Unsichtbares fremder Bereiche bleibt durch die
  Rückfüllung erhalten, Fremdes wird abgewiesen — Nutzerentscheidung B2 b, vorläufig). Beschäftigte schreiben nicht.
  Die Selbstauskunft nach Art. 15 DSGVO nennt die eigenen Zuordnungen (`bereichszuordnungen`). Befunde nur als Hinweis
  und nur bei aktivem Modul. Geprüft in `pruefungen/modul-bereichsplan.test.js`.
- *Wachbuch, Bereitschaftsdienst, Funktionsdienst, Rotation, Pflegequalifikation, Objektbericht* (WP-19, Rechte, **alle vorläufig,
  Betreiberentscheidung nötig**; `server/lib/modul-wege.mjs`, Sicht in `sicht.mjs`, Auskunft in `auskunft.mjs`, geprüft in
  `pruefungen/modul-rechte-wp19.test.js`). *Lesen:* Planung, Leitung und Kundenrolle alles; Betriebsrat und Betreiber nichts.
  Beschäftigte: Wachbuch nur selbst verfasste Einträge (Entscheidung W4 b: keine Namen Dritter), Bereitschaft, Funktionsplan und
  Rotation nur die eigenen Einträge (Funktionsplan wie `bereichsPlan`). Schichtverantwortung: Wachbuch nur Einträge der eigenen
  Einheit (W4 a), Funktionsplan im eigenen Bereich am Tag, Bereitschaft und Rotation nur die eigene Person (restriktiv, bis
  entschieden). Die Sachfelder `bereitschaftStufen`, `funktionsbereiche`, `pflegeNiveaus` gehen nur an Planung und Leitung.
  *Schreiben:* Beschäftigte, Schichtverantwortung und Betriebsrat schreiben diese Module nie (die Schichtverantwortung wird in
  `einheitZusammen` abgewiesen). Planung und Leitung (Voll-Schreibweg) schreiben `bereitschaft` und `funktionsPlan`; nur die
  Organisationsleitung (`org.edit`: Leitung, Kundenrolle) `bereitschaftStufen`, `funktionsbereiche`, `pflegeNiveaus` und
  `rotationen` (Versetzung ist mitbestimmungsrelevant, X2). Das Wachbuch kennt nur Anhängen (W2 a); eintragen darf, wer am Tag auf
  einem Posten des Objekts im Postenplan eingeteilt ist. Beschäftigte tragen seit WB-1 über den eigenen Weg `POST /api/wachbuch`
  ein (Abschnitt 2; ebenfalls nur mit Einteilung und nur bei wirkendem Modul, also heute noch geschlossen). Der Objektbericht hat kein Betriebsfeld (berechnet, nur Planung und Leitung, Zugriff `voll`).
  Die Selbstauskunft nach Art. 15 DSGVO nennt die eigenen Einträge (`wachbucheintraege` ohne Text wegen Rechten Dritter,
  `bereitschaftsdienste`, `funktionszuordnungen`, `rotationen`). Die Rolle „Kundenrolle“ gilt serverseitig wie die Leitung (Demo-Datenraum) — ausgenommen `plan.publish` und die endgültige Krankmeldungsbestätigung (RB-3, Abschnitt 2).

²⁹ WP-19.0 (gemeinsamer Kern der Branchenmodule), drei neue Zeilen, keine neue Spalte. **Aktivierung, Mitbestimmung,
Regelwerte.** Die Moduleinstellungen stehen in `einstellungen` (Zeile bisher ohne eigene Matrixzeile, für alle Rollen voll).
Seit WP-19.0 kürzt `moduleinstellungenSicht` (`server/lib/branchenmodule.mjs`, eingebunden in `sicht.mjs`, Zeile
`einstellungen`) für **Beschäftigte und Schichtverantwortung**: Schalter, Parameter, Zeitpunkte und Regelwerte gehen hinaus
(die Oberfläche braucht sie, um Module anzuzeigen und Befunde zu rechnen); wer geschaltet, bestätigt oder geprüft hat, die
Grundlage der Mitbestimmung und das Modulprotokoll nicht. Der **Betriebsrat** bekommt alles davon: Er prüft Einführung und
Anwendung technischer Einrichtungen (§ 87 Abs. 1 Nr. 6 BetrVG) und muss sehen, welches Modul wann mit welcher Grundlage
eingeschaltet wurde (Entscheidung G6/G7). Die Daten der Module selbst (`objekte`, `postenPlan` …) haben eigene Zeilen;
für weitere Module folgt die Sicht des Betriebsrats je Modul (G7, FN-33). Einordnung **B** für die Zeile „wer …“: Ob der
Betriebsrat auch die Personenkennung der handelnden Leitung braucht, ist fachlich offen (FN-33). **Schreiben:** nur mit
`org.edit` (Leitung, Kundenrolle) über `branchenmoduleZusammen`; Planung, Beschäftigte, Betriebsrat: gespeicherter Stand
bleibt, Schichtverantwortung: abgewiesen (`einheitZusammen`). Wann/Wer, Prüfvermerk und Modulprotokoll setzt nur der Server;
fehlende Felder lassen den gespeicherten Stand stehen. Einschalten eines mitbestimmungsrelevanten Moduls (Wachbuch,
Objektbericht) nur mit Bestätigung und Grundlage; ein Regelwert hebt eine Branchenregel höchstens auf „Achtung“, nur
geprüft mit Quelle, Fundstelle, Fassung und Gültigkeit, nie auf „recht“ und nie zur Sperre. **Nach dem Abschalten** sind die
Datenfelder des Moduls nur lesbar (`modulschreibwege.mjs`, `moduldatenZusammen`) — erst nach echtem Einschalten (`eingeschaltetAm`, ein Zeitpunkt ohne Person, für alle Rollen wie `geaendertAm`). Gelöscht wird über den Löschlauf (`aufbewahrung.mjs`: Einträge hinter der Plandatenfrist und Modulprotokoll nach Frist — beides nur nach **geprüfter** Aufbewahrungsregel, heute vorläufig, also zurückgehalten mit Hinweis; keine Löschung wegen Anonymisierung; zustandsbegründende Protokolleinträge bleiben) und über den Ausnahmeweg Art. 16/17 DSGVO der Leitung (`moduldatenAusnahme`, nur genau benannte Einträge, Grund als Kategorie Art. 16/17/18 und optionales Aktenzeichen, protokolliert ohne Personenbezug, gehashter Löschvermerk `einstellungen.moduldatenLoeschvermerke`). Neu angelegte Betriebe (Betreiber, `/api/bestand-anlegen`) bringen keine Moduleinstellungen und keine Ausnahmeangabe mit (Nachträge Opus-Review). Der **Betriebsrat** bekommt das Modulprotokoll nach Positivkatalog (ohne Grund und Aktenzeichen des Ausnahmewegs, zweiter Opus-Review M4); die Löschvermerke bekommt keine eingeschränkte Rolle.
**Wiederherstellen** lässt Schalter, Bestätigungen, Regelwerte, Modulprotokoll und Löschvermerke, wie sie heute sind; Daten heute nur lesbarer Module kommen aus dem jetzigen Stand, per Ausnahmeweg Gelöschtes oder Berichtigtes nicht zurück. Die Selbstauskunft nach
Art. 15 DSGVO nennt die eigenen Einträge im Modulprotokoll (`modulhandlungen`); das Betriebsprotokoll des Servers nur Modul
und Art (WP-14b, M1). Geprüft in `pruefungen/modul-kern.test.js`, `pruefungen/rechtematrix-zeilen.test.js`.

**Fremde Kennung mit eigener Person (Prüfung zu Review #356, B1–B3, A):** Wem ein Eintrag gehört, steht im
gespeicherten Stand, nicht in der Übermittlung. **B1:** Beschäftigte, die einen Antrag mit der Kennung eines FREMDEN
Antrags und der eigenen `personId` schicken, ersetzten bisher den fremden Antrag (z. B. einen genehmigten Urlaub) und
übernahmen dessen Antwort der Leitung (Datenverlust und Inhaltsleck). Jetzt bleibt der fremde Antrag unverändert; der
Vorgang wird still übergangen (200), wie andere unzulässige Änderungen. Bewusst KEIN neuer eigener Antrag unter anderer
Kennung (ein nicht bestellter zweiter Vorgang); so halten es Krankmeldung und Notruf bei bekannter Kennung schon.
**B2:** Die Schichtverantwortung bekommt für einen fremden Antrag außerhalb ihres Bereichs (Regel im Schreibweg: nicht
eigen, Person am ersten Tag des Antrags nicht im eigenen Bereich, kein offenes Tauschgesuch ohne Partner — eine
Bereichs- und Statusregel OHNE das Sichtfenster der Lesesicht, also nicht dieselbe Regel wie `sicht.mjs`
`schichtAnfragen`) dieselbe Antwort wie für eine Kennung, die es nicht gibt: geprüft wie ein neuer Antrag (fremde Person → 403 „… gehört nicht zu deinem Bereich.", nicht offen → 403 „Ein
neuer Antrag ist offen …"), sonst 200 — und der gespeicherte Antrag bleibt unverändert (auch keine Interessenmeldung
an einem verborgenen Antrag). **B3:** Ein eigener Wunsch, Einsprung oder Urlaubsrundenwunsch unter der Kennung eines
fremden entsteht nicht mehr als zweiter Eintrag mit derselben Kennung (ein schon gespeicherter eigener bleibt
änderbar). **Restrisiko (bewusst):** Die Antwort ist gleich, der nächste Abruf aber nicht — bei einer nicht vorhandenen
Kennung erscheint der eigene neue Eintrag, bei einer fremden nicht. Das verlangt eine erratene Kennung (uid, 7 Zeichen
Basis 36) und gilt ebenso für Krankmeldung und Notruf. Geprüft in
`pruefungen/antrag-kapern-orakel.test.js` (echter Handler, Zustände byte-gleich, Differenztest alt/neu).

**Sichtregel im Schreibweg der Schichtverantwortung (Folgepaket zu #361: N1 und Existenzorakel, A):** Bis hierher
galt ein mitgeschickter Eintrag mit der Kennung eines gespeicherten als „bestehend", auch wenn die Lesesicht ihn der
Schichtverantwortung nicht zeigt. `einspruenge`, `nachrichten`, `notrufe`, `dienstbuch`, `uebergaben`, `aenderungen`,
`protokoll` und Tagesnotizen antworteten dann mit 403 „Bestehende Einträge sind nicht änderbar", `anfragen` mit
„… umschreiben", bei einer unbekannten Kennung aber mit 200 oder einem anderen Text; `bestaetigungen` umgekehrt (verborgen
still 200, unbekannt geprüft) — Existenzorakel. Und weil die Bereichsregel im Schreibweg (`imBereich` am Tag) das
Sichtfenster (`umfangImZeitraum`, −60/+90 Tage) nicht kennt, ließ sich ein verborgener Antrag einer seit über 60 Tagen
versetzten Person mit erratenem Kern **entscheiden** und ein verborgener Notruf dieser Person **quittieren**
(Review #361 N1). **Jetzt** eine Regel aus derselben Quelle wie die Lesesicht (`rechte.mjs`
`schichtVerborgenAlsUnbekannt`, abgeleitet aus `betriebSichtSchicht`): Was die Sicht nicht ausliefert, ist im
Schreibweg unbekannt. Ein mitgeschickter Eintrag mit der Kennung eines verborgenen Eintrags und anderem Inhalt bekommt
vor jedem kennungsabhängigen Schritt eine neue, unbekannte Kennung (Anfang der alten bleibt, z. B. `n-notruf-…`), wird
genau wie ein neuer Eintrag beurteilt (dieselbe Antwort, derselbe Text) und, wenn er besteht, still übergangen; der
verborgene Eintrag bleibt byte-gleich, angelegt wird nichts. Gilt für `anfragen`, `einspruenge`, `wuensche`,
`nachrichten`, `notrufe`, `dienstbuch`, `uebergaben`, `aenderungen`, `protokoll`, `bestaetigungen` und Tagesnotizen,
über PUT `/api/bestand` und POST `/api/bestand/teile` (beide laufen durch `zusammenfuehren`). Sichtbare Einträge,
neue Einträge und alle Wege von Planung, Leitung und Kundenrolle bleiben unverändert; ein Antrag einer eben versetzten
Person, deren Tag im Fenster liegt, bleibt entscheidbar. Ein unverändert mitgeschickter verborgener Eintrag bleibt, wie
er ist (eine ältere Kopie blockiert nicht). **Stempel und Ist-Zeiten:** Die Stempel-Integrität (`stempelWiderspruch`,
vor der Rechteprüfung) unterschied für jede Rolle ohne vollen Umfang am Text (oder 403 gegen 200 mit `{}`), ob eine
andere Person an einem Tag gestempelt hatte. Jetzt prüft sie für diese Rollen gegen den Stand ihrer Sicht (wie GET):
ein unsichtbarer Stempel antwortet wie ein nicht vorhandener; gespeichert wird weiter der gespeicherte Stand.
**Ausschreibungen:** Auf eine nicht mehr offene Ausschreibung (vergeben, zurückgezogen) kommt keine Bewerbung hinzu
und keine eigene ändert sich (still mit 200 übergangen, Beschäftigte und Schichtverantwortung — kein Fehlerhinweis,
auch nicht im Wettlauf kurz vor der Vergabe; akzeptiert); zurückziehen bleibt wie in der Oberfläche, eine
Altbewerbung lässt sich also nur noch löschen. **Server-Mitteilungen mit vorhersagbarer Kennung:** Neue Mitteilungen
mit `n-protokoll80-…`, `n-schutzentfernt-…`, `n-schutzkonflikt-…` oder `n-bestaetigung-…` verwirft der Server wie
`n-notruf-…` (`nurVomServer`); vorher konnte ein Client sie vorab anlegen und so die Mitteilung an die Leitung
unterdrücken (etwa zu einem bewusst bestätigten Rechtsverstoß oder zum 80-%-Füllstand) und am nächsten Abruf ablesen,
ob es sie gab. **Laufzeit:** Für Rollen ohne vollen Umfang berechnet jedes PUT einmal die eigene Sicht für die
Stempelprüfung (gemessen etwa +0,8 s bei 400 Personen, linear, unter der Raumsperre); die Sicht der
Schichtverantwortung wird je Speichern einmal berechnet und an die Rückfüllung weitergegeben.
**Restrisiko (bewusst, wie B1–B3):** Die Antwort ist gleich (Status, Text, Schlüssel, neuer etag in beiden
Fällen), der nächste Abruf aber nicht — bei einer unbekannten Kennung erscheint der neue Eintrag, bei einer verborgenen
nicht; im Teilweg zeigen das schon die `versionen` der Antwort (sie beschreiben die eigene Sicht danach). Das setzt
eine erratene Kennung voraus — außer bei Kennungen, die der Server vorhersagbar bildet; deren bekannte Muster
(Mitteilungen oben) sind für Clients gesperrt, für weitere deterministische Kennungen gilt die Einschränkung nicht. Beschäftigte:
ein mitgeschickter verborgener fremder Antrag bleibt inhaltlich gleich, rückt aber an die übermittelte Stelle der Liste
(Altverhalten, für sie unsichtbar). **Offen (Produktfrage):** Neue Einträge prüft der Schreibweg weiter mit der
Bereichsregel am Tag ohne Sichtfenster (`imBereich`) — die Schichtverantwortung kann also einen neuen Antrag, Einsprung
oder eine Planänderung für eine Person anlegen, die am Tag in ihrem Bereich war, die sie aber nicht (mehr) im Fenster
sieht; die Antwort verrät dabei die frühere Zugehörigkeit. Ob das Sichtfenster auch für neue Einträge und den Plan
gelten soll (Nachpflege alter Monate), ist eine Entscheidung (`docs/acc45/ENTSCHEIDUNGSLISTE.md` P2-15, Voreinstellung A).
Umgestellte Prüfungen (vorher 403 bzw. still 200 für die verborgene Kennung erwartet, jetzt „Antwort wie unbekannte
Kennung + Zustand byte-gleich"): `schichtverantwortung`, `bereich-dienstbuch-uebergaben`, `bereich-tagesnotizen`,
`sicht-schichtverantwortung` (je Unit und HTTP), `stempel-integritaet` (Betreiber), `kette-a-rundreise`
(Bestätigungen). Geprüft in `pruefungen/sv-orakel-schreibweg.test.js`
(echter Handler, Rollenmatrix, Zustände byte-gleich, Differenztest alt/neu mit Zufallsbeständen).

**Mitteilungen (Commit 4, A):** Zustellwege (`wege`) und Zustellstatus (`zugestellt`) schreibt kein Client.
Notruf- und Tauschmitteilungen erzeugt nur der Server aus dem fachlichen Vorgang (neuer eigener Notruf; neue
eigene Meldung auf ein offenes Tauschgesuch), mitgeschickte werden verworfen (`server/lib/mitteilungen.mjs`).
Andere Mitteilungen legen Planung, Leitung und die Schichtverantwortung (eigener Bereich) an — Titel ≤ 120,
Text ≤ 500 Zeichen. Beschäftigte und die Schichtverantwortung als Empfänger ändern an eigenen Mitteilungen nur
`gelesen`. An der Person wird höchstens der Merker `pushSchluessel: true` geschrieben.

**Interessenmeldung nur an sichtbaren Tauschgesuchen (Review #356 M1, A):** Beschäftigte hängen die eigene
Interessenmeldung nur an einen fremden Antrag, den ihre Sicht zeigt — ein offenes Tauschgesuch ohne festen Partner
(`tauschgesuchSichtbar` in `rechte.mjs`, dieselbe Regel wie `sicht.mjs` `anfragen`). An jedem anderen fremden Antrag
(Urlaub, entschiedenes Gesuch, Gesuch mit Partner) bleibt der gespeicherte Stand; die Meldung wird still übergangen,
dieselbe Antwort wie für eine Kennung, die es nicht gibt. **Geschlossene Altlücke:** Bis dahin wurde die Meldung an
JEDEN fremden Antrag gehängt, auch an einen verborgenen Urlaubsantrag (mit erratener Kennung), und gespeichert; mit der
Kalendertagsprüfung (P2-12) hätte ein 422 Existenz und Tag eines verborgenen Antrags verraten. Geprüft in
`pruefungen/p212-kalendertag.test.js` (Zustand und gleiche Antwort wie bei unbekannter Kennung; verborgen: Urlaub,
Tauschgesuch mit festem Partner, entschiedenes Tauschgesuch). **Zustandswechsel (bewusst):** Hängt die eigene Meldung
schon an einem Gesuch, das danach einen Partner bekommt oder entschieden wird, ist es nicht mehr sichtbar — ein
Zurückziehen der Meldung wird dann ebenfalls still übergangen; die Meldung bleibt gespeichert, bis Planung oder Leitung
das Gesuch ändern.

**Betreiberhinweis P2-12 (Kalendertage, die es nicht gibt):** Ein gespeicherter Alteintrag mit einem Tag wie
„2026-02-30" in `anfragen`, `ausschreibungen`, Krankmeldungsfällen, `abwesenheiten`, `erfassung` oder `abweichungen`
bleibt unverändert speicherbar und blockiert unabhängige Vorgänge nicht. Jeder Vorgang, der GENAU diesen Eintrag ändert,
wird mit 422 `UNGUELTIGER_KALENDERTAG` abgewiesen — etwa Interesse/Bewerbung/Zurückziehen durch Beschäftigte, das
Zurückziehen einer Alt-Ausschreibung durch die Kundenrolle, eine geänderte Antwort der Leitung. Bereinigen: Die Leitung
löscht den Eintrag oder korrigiert den Tag (200); Beschäftigte löschen den eigenen Antrag. Der Index im `feld` der
Absage (`mandanten[0].anfragen[3].von`) zählt in der Liste NACH der Rechtezusammenführung des Servers, nicht in der
gesendeten.

³⁰ WP-I4 Teil 1 (Intelligence-Plan, Block K), neue Zeile "Interne Vorgaben", keine neue Spalte: **interne Vorgaben** (betriebliche Regeln des Regelbaukastens, `vorgaben`, Verwaltung in `server/lib/vorgaben.mjs`).
**Lesen (Betreiberentscheidung 2026-11-25, 1.1 Variante B):** die Planung und wer `org.edit` hat (Leitung, Kundenrolle) lesen die Vorgaben **des eigenen Betriebs** (Vollausgabe und Sicherung der Leitung enthalten das Feld wie jedes Betriebsfeld der Leitungssicht; die Planung hat keine Einheitsbeschränkung in der Vollsicht, ihre Zuständigkeit ist der Betrieb). Schichtverantwortung, Beschäftigte und Betriebsrat bekommen es nicht (Regel `weg` in `sicht.mjs`, leere Liste). **Betriebsrat (1.2, vorläufig Variante A):** keine Sicht. Die Lesesicht ohne Personenbezug (Zahl und Text, keine Personenkennungen, Protokoll ohne Person) ist gebaut und getestet, steht aber hinter `VORGABEN_BETRIEBSRAT_LESEN` und ist **AUS**; sie ist nicht rechtlich freigegeben und wird erst nach der rechtlichen Rückmeldung (§ 87 BetrVG) eingeschaltet.
**Schreiben:** nur mit `org.edit` — anlegen, ändern, aktivieren, deaktivieren; **löschen nur ein Entwurf, der nie aktiv war** (aktive und früher aktive Vorgaben werden deaktiviert, nie gelöscht, 1.3). Jede Änderung steht im Änderungsprotokoll (`einstellungen.modulprotokoll`, `modul: "vorgaben"`: Art, Kennung, Zeit, Person, Version, Namen der geänderten Felder, keine Werte; Obergrenze und Aufbewahrung wie das Modulprotokoll, Löschfrist vorläufig ungeprüft FN-32; Betriebsrat und Beschäftigte sehen die Einträge nicht). **Aktivieren (1.5):** der Server führt den Testlauf mit den Beispielfällen selbst aus; wer nicht besteht (auch: keine Beispielfälle), wird nicht aktiv. Für jede andere Rolle ist das Feld **wirkungslos**: Was eine veraltete oder gefälschte Kopie mitschickt, wird übergangen (der gespeicherte Stand gilt, kein 403, damit eine Kopie, die sonst Erlaubtes ändert, nicht daran scheitert; Schichtverantwortung, Beschäftigte und Betriebsrat prüft ihr eigener Katalog). Der Server prüft die Form (geschlossenes Schema, Obergrenzen, der Regelbaukasten rechnet die Parameter probeweise), begrenzt die **aktiven** Vorgaben je Preisstufe (Basis 5, Business 25, Enterprise unbegrenzt, E-21; unbekannte Stufe wie Basis; nach einem Stufenwechsel nach unten bleibt der Bestand, aber keine weitere wird aktiv) und setzt Wann/Wer/Version (`geaendertAm/-Von`, `aktiviertAm/-Von`, `version`) selbst; mitgeschickte Werte dafür zählen nie. Eine neue Berechtigung gibt es nicht; `org.edit` ist bewusst die engste vorhandene Wahl für das Ändern (die Planung liest nur, 1.1).
**Wirkung:** noch keine — eine aktive Vorgabe ist gespeichert und rechenbar, wirkt aber erst mit WP-I5 in Planungsassistent, Ersatzsuche und Selbstplanung. Geprüft in `pruefungen/intelligence-vorgaben.test.js` und `pruefungen/intelligence-vorgaben-wege.test.js` (echter Handler, auch der Teilweg).

³¹ IMP-6 Teil 2 (Betreiberentscheidung 2026-11-13: mehrere Schichtmodelle je Person), neue Zeile, keine neue Spalte, kein neues Recht: **Schichtmodelle** des Betriebs (`schichtmodelle`) und **Zuordnungen je Person** (`schichtmodellZuordnungen`: Modell, „Gültig ab“/„Gültig bis“, Versatz), Verwaltung in `server/lib/schichtzuordnung.mjs`.
**Lesen:** vollständig Planung, Leitung und Kundenrolle (wer heute die Schichtfolge `zyklus` pflegt). **Eigenes Schichtmodell (IMP-6 Q4, Betreiberentscheidung 2026-11-14 „Beschäftigte sehen ihr eigenes Modell“):** Beschäftigte und die Schichtverantwortung sehen an der **eigenen Person** ihre Zuordnungen (Kennung, Modell, „Gültig ab“/„Gültig bis“, Versatz) und im Betrieb **nur die Modelle, die eine eigene Zuordnung nennt** (Kennung, Name, Zyklustage) — jeweils **ohne Wann/Wer/Version** (`eigeneZuordnungen`, `schichtmodelleEigene` in `sicht.mjs`). Ohne eigene Zuordnung bleibt die Modellliste leer. Kein Zeitfenster: vergangene, laufende und künftige eigene Zuordnungen (eine gefilterte Liste änderte die Bedeutung; Rückfrage P2-19). Zuordnungen fremder Personen (auch im eigenen Bereich, im Pool, nach einer Versetzung) sieht keine dieser Rollen. Der **Betriebsrat** sieht nichts davon, **auch nicht an der eigenen Person** (Q4: keine neuen Leserechte; Rückfrage P2-19); der Betreiber nichts. Die Selbstauskunft (Art. 15) ist unverändert und getrennt zu prüfen (P2-4 Punkt 7). Modellnamen sind Freitext der Planung (betriebliche Bezeichnung, keine Personendaten); der Name eines Modells, das auch andere nutzen, geht mit hinaus (P2-19 (f)). Schreibregeln (Inhalt, Rechte) unverändert; **Ausnahme im Verhalten:** Eine ältere Client-Kopie der Schichtverantwortung ohne die neuen Felder (eigene Zuordnung fehlt oder `[]`, `schichtmodelle: []`) wird seit der Sichtbarkeit als Löschung gewertet — 403 statt 200, fail-closed, Bestand unverändert, Neuladen löst es (P2-19 (e)).
**Schreiben:** nur mit Vollschreibrecht, (`org.edit` oder `pattern.edit`) und `staff.edit` — Planung, Leitung, Kundenrolle. Für jede andere Rolle ist das Feld wirkungslos (Rückfüllung); die Schichtverantwortung wird wie bei jedem Leitungsfeld abgewiesen. Der Server prüft Form (geschlossenes Schema, Obergrenzen), eindeutige Kennungen, bekannte Modelle, gültige Daten, Versatz, **Überschneidungen** (abgewiesen, nie still aufgelöst; Lücken und ein befristetes Ende sind zulässig — „kein Schichtmodell“, Betreiberentscheidung 2026-11-14 Frage 5) und den **historischen Schutz**: Eine Änderung, die das anzuwendende Modell an einem Tag bis einschließlich heute, in einem abgeschlossenen oder in einem freigegebenen Monat ändert, wird abgewiesen — auch mittelbar über geänderte Zyklustage eines Modells. Wann/Wer/Version setzt der Server. Je Änderung eine Zeile im Betriebsprotokoll, nur mit Kennungen (Modell, Person, Zuordnung).
**Wirkung:** noch keine auf die Planrechnung. Fehlt das Feld (oder ist die Liste leer), gilt die bisherige Schichtfolge des Betriebs als implizite, unbefristete Zuordnung (Altbestand unverändert). Geprüft in `pruefungen/imp6-mehrfachmodelle.test.js` (echter Handler, auch der Teilweg).

³² WP-I7 Teil 6/7 (Betreiberentscheidungen 2026-11-26/27), neue Zeile, keine neue Spalte, kein neues Recht: **Anheftungen** (`angeheftet`, Karte „Person|Tag“ → Wann, Rolle; aufgehoben zusätzlich Wann/Rolle des Aufhebens; Lesen `server/lib/engine/anheften.mjs`, Schreibweg `server/lib/anheften.mjs`).

³³ Betreiberentscheidung 2026-12-01 (docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 12.2, Option B), keine neue Zeile, keine neue Spalte, kein neues Recht: Die **persönlichen Anzeige- und Benachrichtigungseinstellungen** (`server/lib/sicht.mjs` `EIGENE_EINSTELLUNGEN`) gehören nur der Person selbst. Planung, Leitung und Kundenrolle bekommen sie an fremden Personen nicht mehr (vorher ✓ ohne fachlichen Bedarf; Kontrast und „Bewegung reduzieren“ können Rückschlüsse auf Bedürfnisse der Barrierefreiheit zulassen) und können sie dort nicht mehr setzen oder entfernen (`vollRueckfuellen`: aus dem gespeicherten Stand, wie `pushSchluessel`); der Datenexport der Leitung (VA-LT) enthält sie nicht, die Wiederherstellung durch die Leitung dreht sie nicht zurück. Nur die Vollausgabe mit Sicherungsschlüssel enthält sie. Die eigene Person sieht und setzt sie in jeder Rolle selbst (`rechte.mjs` `SELBST_FELDER`, seit 2026-12-01 auch `weckzeit` und `benachrichtigung`).
**Lesen:** die Karte vollständig Planung, Leitung und Kundenrolle (Vollsicht, Vollausgabe, Sicherung). Schichtverantwortung, Betriebsrat und Betreiber nichts. **Beschäftigte (Teil 7):** nie die Karte, nur das abgeleitete Kennzeichen `festEingeplant` = `{ "<eigene Person>|<Tag>": true }` für jede aktive Anheftung einer **eigenen** Einteilung, die in ihrer Sicht steht (eine verborgene Entwurfseinteilung verrät es nicht) — ohne Wann, ohne Rolle oder Person des Anheftenden, ohne Protokoll, ohne Anheftungen anderer; unlesbare Karte: kein Kennzeichen. Angezeigt in „Meine Schichten“ als „Fest eingeplant (Änderung nur durch Leitung/Planung)“ — keine Dienstzusage. Das Kennzeichen entsteht nur in der Antwort (`sicht.mjs` `festEingeplantEigene`) und wird nie gespeichert (Voll-PUT: `abgeleiteteEntfernen`; Teilweg: `NUR_SERVER`).
**Schreiben:** anheften und lösen nur Leitung und Planung (nicht Demo); für jede andere Rolle wirkungslos; Schichtverantwortung ändert eine angeheftete Einteilung nicht. Aus dem Kennzeichen entstehen keine Rechte. Geprüft in `pruefungen/intelligence-anheften.test.js` und `pruefungen/rechtematrix-zeilen.test.js`.

## 2. Weitere Wege

| Weg | Wer | Was | |
|---|---|---|---|
| `GET /api/br-auswertung` (abgeleitet, nicht im Bestand; dauerhaft gespeichert nur das eingefrorene Ist je Monat) | Nur Betriebsrat mit `audit.view` (serverseitig; alle anderen Rollen 403) | WP-27: Summen je Monat und Einheit aus dem vollständigen Bestand (Dienste, Nacht-, Sonntagsdienste, Dienste über 10 h, Ruhezeit unter 11 h nach Plan), sechs Monate zurück, zwei voraus. Unter k Personen keine Zahlen („<k“; k = 5, je Betrieb nur erhöhbar, `kleingruppeK`; bis 2026-11-29 k = 3); ist eine Einheit gesperrt, fehlt auch die Gesamtzeile des Monats (Zweitsperre). **Ist-Zeiten** (bestätigte Stunden und ihre Zahl) nur, wenn der Monat abgeschlossen und die Frist zum nachträglichen Bestätigen (14 Tage) vorbei ist **und** mindestens k Personen bestätigt haben; trägt in einem Monat eine Einheit mit 1 bis k−1 Personen bei, fehlt das Ist auch in der Gesamtzeile (Review F1). Keine Person, kein Name, keine Kennung (`server/lib/br-auswertung.mjs`). Gerechnet wird im Hintergrund in Häppchen, im Prozessspeicher je Raum, Betrieb und Tag gemerkt und höchstens alle 5 Minuten neu; das letzte Ergebnis wird mit Zeitstempel ausgeliefert, bis zum ersten „wird berechnet“ (202) (F2, F3, N1). Das Ist eines Monats wird beim ersten Ausgeben als Ganzes eingefroren — ein Schlüssel je Raum, Betrieb und Monat (`brist:<raum>:<betrieb>:<monat>`), atomar angelegt, danach nur der gespeicherte Rahmen ausgegeben; Zeilen, die dabei fehlten, bleiben dauerhaft ohne Ist (`istNichtVerfuegbar`, ‡), spätere Korrekturen der Planung stehen nur als Hinweis (`istKorrigiert`, †) an der Zeile (WP-27b, B1). Geschrieben wird nur unter der Raumsperre und solange der Raum besteht; aufgeräumt gezielt beim Monatswechsel und mit der Raumlöschung. Ist-Stunden rechnen wie das Stundenkonto (`istZeitFuer`: korrigierte Pause, bestätigte ungeplante Dienste); Rufbereitschaft (nur `form: ruf`; ein Merker `rufbereitschaft`/`ruhezeitNeutral` allein seit 2026-11-29 nicht, P5) zählt weder als langer Dienst noch bei der Ruhezeit (B5); die Ruhezeit rechnet mit der Zeitumstellung wie die Planprüfung. Eingefrorenes Ist einer Zeile, deren Ist die Rechnung heute zurückhält (unter k Beitragende, Zweitsperre), wird nicht ausgegeben. Ein Betrieb ohne Kennung: 409 statt endlos 202 (B6). `export.data` schaltet nur die Schaltfläche für den CSV-Export frei; der Export enthält genau diese Zahlen, nichts darüber hinaus (F4, dokumentiert). Die Oberfläche sperrt für den Betriebsrat Ansichten, die ohne seine Daten falsch oder leer wären (Leistungsnachweis, Sondereinsätze, Betriebsmittel, Lenkzeiten) und die Belastungsverteilung je Person (`verteilung`, `OHNE_BR_KUNDE:staff.view`, P1 2026-11-29; auch nicht für einen Zugang der Altrolle „kunde“; Schichtverantwortung nach P1-A, entschieden 2026-11-29: nur Personen des eigenen Bereichs, nach Namen sortiert, ohne Rangfolge, Abweichung vom Mittel, Ausreißer und Warnfarbe — `verteilung.jsx`) und zeigt den Ausgleichszeitraum ohne Ist-Daten als „nicht bewertbar“ | A |
| `PUT /api/bestand`: Dienstarten (`dienstarten`) anlegen, ändern, löschen | Leitung, Kundenrolle, Planung (`org.edit` oder `pattern.edit`) | WP-22 (Nutzerentscheidung, keine Funktionskürzung): Die Planung behält die Einrichtung — Dienstarten, Zeiten, Mindestbesetzung, Vorlagenzeiten, Checkliste. Alle anderen Rollen weist der Server ab (403), eine unveränderte Kopie stört nicht. Eine noch verwendete Dienstart (Schichtfolge, Einteilung ab heute) lässt sich nicht löschen | A |
| `PUT /api/bestand`: Planfreigabe (`freigaben`, `planstaende`) — freigeben, erneut freigeben, zurücknehmen | Freigeben und erneut freigeben: nur Leitung und Planung (`plan.publish`, RB-1, Betreiberentscheidung 2026-11-11). Zurücknehmen: zusätzlich `org.edit` (nur Leitung, WP-23b). Nicht Schichtverantwortung (auch nicht als Funktion am Tag), Beschäftigte, Betriebsrat, Betreiber — und **nicht die Altrolle Kundenrolle**, auch nicht im Probierraum (RB-3, Ergänzung vom 2026-11-11: `MATRIX.kunde` = Leitung ohne `plan.publish`; Demo-Funktionen über ausdrücklich zugewiesene Rollen `leitung`/`planer` mit `demo: true`) | Das Recht steht im Server-Katalog (`server/lib/rechte.mjs`, `darfPlanFreigeben`: `plan.publish` und Vollschreibrecht) und in `MATRIX_STD` (`src/lib/rollen.js`) als **festes Recht**: Die betriebseigene Tabelle (`m.matrix`) kann es weder geben noch nehmen; die Oberfläche zeigt „Plan freigeben“ genau mit dem Recht — für einen Zugang der Kundenrolle nie, auch wenn im Rollenwähler eine Leitungsperson gewählt ist (`zugangRolle`, `src/lib/berechtigung.js`). Ohne das Recht: neue oder geänderte Freigabe, geänderter Planstand → 403 mit Grund; die Schichtverantwortung bekommt dieselbe ausdrückliche Absage; bei Beschäftigten und Betreiber fällt das Feld weg, der Betriebsrat schreibt gar nicht; eine Rücknahme ohne `org.edit` kommt aus dem gespeicherten Stand zurück. `/api/wiederherstellen` übernimmt Freigaben und Planstände der Sicherung nur mit `plan.publish` (Leitung). Nachweis: `pruefungen/rb1-plan-publish.test.js`, `pruefungen/rb3-kunde-ohne-publish.test.js` | A |
| `PUT /api/bestand`: Intelligence-Steuerung (`einstellungen.kiSteuerung`: Hauptschalter, Schalter je Funktion, Frage nach Betriebsrat/Personalrat/MAV, Pause, Protokoll) | Hauptschalter, Funktionen, Frage: nur die Leitung (Rolle `leitung`, nicht Demo; nicht Planung, Kundenrolle, Schichtverantwortung, Beschäftigte, Betreiber). Pause **aufheben**: nur die Leitung, mit dem Stempel der gesehenen Pause (Compare-and-set; eine veraltete Kopie hebt nichts auf). Pause **setzen**: der Betriebsrat nur mit dem Betreiberschalter `CENTRIC_KI_BR_PAUSE=true` (Vorgabe AUS, rechtlich nicht freigegeben) — seine einzige Schreibmöglichkeit (`betriebsratPause` in `server/lib/rechte.mjs`, kein Teilweg, kein Löschlauf); aus: 403 wie bisher; die Leitung setzt `pause` nie (auch nicht mittelbar: die Antwort „ja“ auf die Frage setzt seit der Betreiberentscheidung 2026-11-26 die `leitungPause`; ein Altbestand mit „ja“-Pause in `pause` bleibt Betriebsrat-Pause), aber ihre EIGENE Pause `leitungPause` — ausdrücklich, unabhängig vom Schalter, eigener Stempel (`am`/`nr`/`vonRolle` `leitung`), Aufheben nur mit gesehenem `am`+`nr` (Betreiberentscheidung 2026-11-26). Zwei getrennte Pausen: keine überschreibt oder hebt die andere auf; Intelligence ist pausiert, solange eine aktiv ist. Der Betriebsrat hebt nie auf; die Konten-Sperre gilt NUR bei aktiver Betriebsrat-Pause (`pause`), nicht bei einer reinen Leitungspause | WP-I16 (`server/lib/ki-steuerung.mjs`, kein neuer Weg; Betreiberentscheidung P2-8 Variante A, 2026-11-25): Vorgabe alles aus; fail closed (fehlt oder ungültig = aus; ungültiger Pausenstand = pausiert, die Leitung kann ihn aufheben). Wann/Wer/Rolle und Protokoll setzt der Server, mitgeschickte Werte zählen nie; jede Änderung im Betriebsprotokoll ohne Person und Inhalt (`ki-steuerung`). Die Pause sperrt nur Intelligence, nie die Dienstplanung. **Rollenvergabe (`roles.assign`) hebelt sie nicht aus:** Bei aktiver Pause lassen sich Betriebsrat-Zugänge (anlegen, Rolle ändern, entfernen, deaktivieren, Austritt) weder über `PUT /api/bestand` noch über Wiederherstellen ändern (`betriebsratKontenSperre` in `rollenwechselErlaubt`; gilt auch für den Betreiber). Ebenso bei aktiver Betriebsrat-Pause: `POST /api/zugang-sperren` zieht keinen Betriebsrat-Zugang zurück (einzeln oder „alle des Betriebs“: 403, nichts wird gesperrt; für die Leitung). **Ausnahme Betreiber (Sicherheitssperre, Entscheidung 2026-11-26):** Der Betreiber darf kompromittierte Betriebsrat-Zugänge auch bei aktiver oder unlesbarer Pause sperren (nur Sperren, die Pause bleibt; Protokollzeile „Sicherheitssperre durch Betreiber“ nur mit Art und Zahl); Anlegen und Umstellen bleiben gesperrt, auch `POST /api/zugaenge` (403 für neue Betriebsrat-Codes bei aktiver Pause), und `einladungAusstellen`/`einladungEinloesen` legen für eine Betriebsrat-Person keinen neuen Zugang an (403); alles unabhängig vom Schalter, ein unlesbarer Pausenstand zählt als pausiert, im Protokoll nur eine Zahl. Jede Änderung an Betriebsrat-Zugängen steht (nur als Zahl) im Betriebsprotokoll. Sicht: Leitung, Planung, Kundenrolle ganz; Betriebsrat ohne Personenkennung; Schichtverantwortung und Beschäftigte nichts; Sicherung, Wiederherstellen und neu angelegte Betriebe tragen den Stand nie zurück oder mit. Der Prozessschalter `CENTRIC_KI_MODUS` bleibt aus und nicht verdrahtet; `intelligenceErlaubt` verbindet ihn mit Hauptschalter, Funktion, Frage und Pause (noch von keiner Funktion gerufen). Prüfung: `pruefungen/intelligence-steuerung*.test.js` | A |
| `PUT /api/bestand`: Einteilungen (`abweichungen`, mittelbar über Dienstzeiten, Schichtfolge, Einheiten, Personen) | jede schreibende Rolle im eigenen Umfang | WP-22: Der Server prüft neue Befunde mit derselben Fachprüfung wie die Oberfläche (`einteilungsBefunde`, `server/lib/fachpruefung.mjs`) — auch für gelöschte Abweichungen und aufgehobene Abwesenheiten ab heute (B-H5: der Dienst aus der Schichtfolge gilt dann wieder und wird geprüft wie ein gesetzter; vergangene Tage nicht): sperrende (Katalogspalte `sperrt`) weist er ab (403); warnende nur mit einem neuen Eintrag im Bestätigungsprotokoll zu Person, Tag und Regel — oder, für Planung, Leitung und Kundenrolle, einer Sammelbestätigung je Regel, Einheit (Pflicht) und Zeitraum — nicht für Schutzregeln, die nur einzeln —, deren gedeckte Anzahl und tatsächlich betroffene Tage der Server einträgt; eine, die nichts deckt, wird nicht gespeichert (Review B1, S1) — im selben Speichervorgang, sonst 409 mit `fachbefunde` und `sammelVorschlag` (neutrale Texte aus dem Katalog, für Schutzbefunde immer „Schutz- oder Einsatzregel der Person“). Ein Dienst über zehn Stunden ist nur ein Hinweis (Nutzerentscheidung). Die Schichtverantwortung bekommt nie Befunde aus fremden Bereichen: Wirkt ihre Änderung dorthin, sperrt sie ohne Kennung (Review B4). Die Nachrechnung läuft in Häppchen (503 nach Zeitbudget, 429 bei mehr als 10 Strukturänderungen je Raum und Minute; Review B2). Schutzangaben einer Person werden immer gespeichert; widersprechende bestehende Einteilungen meldet der Server (Nachprüfung 9717ddf). Siehe ²¹ | A |
| `POST /api/bestand/teile` (Teilspeicherung je Segment, WP-48.3; nur mit Schalter `CENTRIC_TEILSPEICHERUNG=true`, sonst 404; `GET /api/bestand` trägt dann `teile: { format, epoche, versionen }`) | Leitung, Planung, Kundenrolle, Schichtverantwortung, Beschäftigte — jeweils **genau im Umfang von `PUT /api/bestand`**. Nicht Betriebsrat (403, schreibt nicht), nicht Betreiber und nicht Sicherungsschlüssel (403 `TEILWEG_ROLLE` bzw. Positivliste; sie bleiben beim Voll-PUT) | Definition: Voll-PUT von Sicht(gespeichert) ⊕ Δ (`docs/acc45/WP48-TEILSPEICHERUNG.md` 2.1). Der Server baut unter der Raumsperre aus der **Sicht der Rolle** (wie `GET`) und dem Delta einen virtuellen Rumpf und schickt ihn durch **dieselbe** Schreibkette wie `PUT /api/bestand` (ein Block in `daten.mjs`): Rechte je Rolle (`zusammenfuehren`), Stempel-Integrität, Monatsabschluss, Fachprüfung/Bestätigungen, Freigaben (`plan.publish`, RB-1/RB-3), Krankmeldungen (RB-2/RB-3/RB-4), `klaerung` (RB-5) wirkungslos, Standorte, Personalnummer, Gestalt, Schrumpfungssicherung — alle Absagen gleich. Zusätzlich, nur strenger: Zellen nur `abweichungen`/`erfassung` mit Schlüssel `Person|JJJJ-MM-TT` und Erwartungswert `alt` (compare-and-set, `neu: null` löscht); Kernfelder nur aus dem Positivkatalog (`sicht.mjs` `BETRIEB`) ohne Monatsfelder und ohne Serverfelder (Stempel, eingefrorenes Ist, Monatsabschluss, Protokoll, `klaerung`, Vertragsfelder, Kennung/Stand) → 422; Kernfeld `wert: null` → 422 (keine implizite Löschung); Beschäftigte nur Zellen der eigenen Person (403 `TEILE_FREMD`); Betrieb nur aus der Sitzung. Versionen (sha256-Präfix) nur über die Sicht der Rolle (kein Seitenkanal). Konflikt eines Teils → 409 `TEILE_KONFLIKT` für die ganze Anfrage, nur mit den aktuellen Werten der streitigen Teile, nie dem ganzen Bestand; andere Epoche → 409 `NEU_LADEN`; Grenzen 2 MB / 5 000 Zellen / 25 Kernfelder / 1 MB je Kernfeld / 4 KB je Zelle → 413. Eigene Bremse `teile` (zusätzlich zu `schreiben`, verdoppelt das Schreibbudget je Raum); Wiederholschutz über `anfrage` je Sitzung und Rumpf (Vermerk in der Ablage, 24 h; gleiche Kennung mit anderem Rumpf → 422 `ANFRAGE_WIEDERVERWENDET`); Tiefe > 64 → 422. Nachweis: `pruefungen/wp48-teilweg.test.js` (Gleichwertigkeit je Rolle gegen den Voll-PUT) | A |
| `POST /api/loeschlauf` (Löschlauf der Leitung nach den Aufbewahrungsfristen als eigener Weg, WP-48.4; nur mit Schalter `CENTRIC_TEILSPEICHERUNG=true`, sonst 404) | Nur Leitung (`org.edit`, Vollschreibrecht; auch Demozugang mit Rolle Leitung). Nicht die Altrolle Kundenrolle (Review PR #346, M2: unumkehrbar, Altrolle wird abgelöst — ihr bleibt der unveränderte Weg über `PUT /api/bestand`), nicht Planung, Schichtverantwortung, Beschäftigte (403 `LOESCHLAUF_ROLLE`), nicht Betriebsrat (403, schreibt nicht), nicht Betreiber, nicht Sicherungsschlüssel | Keine neue Regel: Der Server baut unter der Raumsperre aus der **Sicht der Rolle** (wie `GET`) genau den Rumpf, den die Oberfläche heute für den Löschlauf per Speichern schickt (`raeumen` aus `server/lib/aufbewahrung.mjs` auf den eigenen Betrieb, Eintrag „Löschlauf: …“ im Betriebsprotokoll), und schickt ihn durch **dieselbe** Schreibkette wie `PUT /api/bestand` (Stempel-Integrität mit `loeschStichtag`, Monatsabschluss, Rechte, Gestalt, Schrumpfungssicherung, Journal) — gleicher Löschumfang, gleicher Endstand, gleiche Protokollzeilen wie der heutige Weg, nur der eigene Betrieb (`server/lib/loeschlauf.mjs`). Zwei Schritte: `{ vorschau: true }` schreibt nichts und liefert Bericht, Zahlen (ohne Personenangaben) und eine Kennung; `{ bestaetigt: <Kennung> }` führt aus — hat sich das Fällige seitdem geändert, 409 `LOESCHLAUF_VORSCHAU_VERALTET` ohne Löschung. Nichts fällig → 200 `ausgefuehrt: false` ohne Schreiben (idempotent); ändert die Kette nichts außer dem Protokolleintrag (etwa nur eingefrorenes Ist jenseits der Frist, das das Speichern nie löscht) → 200 `ausgefuehrt: false`, `ohneWirkung: true`, nichts geschrieben, kein Eintrag im Betriebsprotokoll (im Serverprotokoll eine Zeile `ohne-wirkung`); `aufbewahrung.zuletztGeraeumt` zählt dabei nicht als Wirkung. Eingefrorenes Ist jenseits der Frist entfernt nur der tägliche Datenschutzlauf im Modus „an“ (Vorgabe „vorschau“). Sicherungsschlüssel-Abgleich nur nach einer Ausführung. Ungültige Fristen → 422 `LOESCHLAUF_FRISTEN` (fail-closed). Andere Angaben → 422. Serverprotokoll `loeschlauf` (abgewiesen, vorschau, nichts-faellig, konflikt, ohne-wirkung, erfolg; nur Zahlen, kein Freitext des Absenders); ins Betriebsprotokoll kommt nur bei einer Ausführung der Eintrag „Löschlauf: …“. Eigene Bremse `loeschlauf` (10/min). Der tägliche Datenschutzlauf (`server/lib/datenschutzlauf.mjs`) bleibt ein eigener Weg; der Löschlauf über `PUT /api/bestand` bleibt unverändert. Nachweis: `pruefungen/wp48-loeschlauf.test.js` (Differenzialprüfung gegen den heutigen Weg) | A |
| `POST /api/plan-entwurf` (Entwurfszellen schreiben, WP-23 Option C, P18-7; **dunkel**: nur mit der Code-Konstante `ENTWURFSMODELL_AN === true` in `server/lib/entwurfsmodell.mjs`, ausgeliefert `false` — dann antwortet der Weg für jede Rolle und Methode genau wie ein unbekannter Weg, 404) | Bei eingeschaltetem Modell: Leitung, Planung und Altrolle Kundenrolle (`plan.edit.all`, voller Schreibumfang), Schichtverantwortung (`plan.edit.unit`, nur Personen der eigenen Einheit). Nicht Beschäftigte, Betriebsrat, Betreiber, Demo, Sicherungsschlüssel, Intelligence-Sitzungen (403 `keine-berechtigung`, vor jedem Lesen) | Eigene Server-Aktion (`server/lib/plan-entwurf.mjs`), nicht über `PUT /api/bestand`. Betrieb muss das Entwurfsmodell aktiviert haben (sonst `entwurfsmodell-aus`); stabile Benutzerkennung (aktive Person der Sitzung, sonst `benutzerkennung-fehlt`); `basis`, `von`, `herkunft` setzt nur der Server; Fachprüfung nur als Hinweis; Raumsperre mit erwartetem Stand; verfallene Zellen werden geräumt. Reihenfolge: Sitzung 401, Bremse „schreiben“, Rolle, Spur ohne Person, Tag oder Dienst. Nachweis: `pruefungen/entwuerfe-p18-routen-sonde.test.js` (aus: wie unbekannter Weg; an: Rechte), fachlich `pruefungen/entwuerfe-p18-7-entwurf-schreiben.test.js` | A |
| `POST /api/plan-sofort` (Sofortänderung an veröffentlichten Tagen ab heute als neue Version `sofortaenderung` mit Mitteilung an die Betroffenen, WP-23 Option C, P18-8a/8b, E-2 a; **dunkel** wie `POST /api/plan-entwurf`: bei `ENTWURFSMODELL_AN` false wie ein unbekannter Weg, 404) | Bei eingeschaltetem Modell: dieselben Rollen wie `POST /api/plan-entwurf` (`umfangDer`): Leitung, Planung und Altrolle Kundenrolle (`plan.edit.all`, voller Schreibumfang), Schichtverantwortung (`plan.edit.unit`) nur für Personen ihrer Einheit am jeweiligen Tag und sich selbst (sonst 403 `keine-berechtigung`, Bestätigungen und Fachprüfung im Bereich wie beim PUT, Review W10 M-2). Nicht Beschäftigte, Betriebsrat, Betreiber, Demo, Sicherungsschlüssel, Intelligence-Sitzungen (403 `keine-berechtigung`, vor jedem Lesen). **Immer frische Sitzung** (sonst neu anmelden, I-6: wirkt sofort und verschickt Mitteilungen) | Eigene Server-Aktion (`server/lib/plan-sofort.mjs`): nur heute und künftige Tage eines Monats mit Version, nie abgeschlossen; Basisversion = aktuelle Version; `von` = aktive Person der Sitzung (I-1); Auflösung nur auf dem frisch gelesenen vollen Stand unter der Raumsperre (I-3); Fachprüfung verbindlich (sperrend 409 `befund-sperrt`, warnend nur mit Bestätigungen, sonst 409 `bestaetigung-noetig`); ein Schreiben mit Version, Verlauf, gespiegelter Freigabe und Mitteilungen; Entwürfe bleiben unberührt. Zustellung danach aus dem gespeicherten Stand. Reihenfolge: Sitzung 401, Frische, Bremse „schreiben“, Rolle, Spur nur Zahlen. Nachweis: `pruefungen/entwuerfe-p18-routen-sonde.test.js` (aus: wie unbekannter Weg; an: Rechte gleich plan-entwurf, Bindung im Quelltext), fachlich und Bereichsregel/Frische `pruefungen/entwuerfe-p18-8a-sofort.test.js` | A |
| `POST /api/plan-veroeffentlichen` (Plan veröffentlichen: Prüfmodus ohne `bestaetigt`, Schreiben mit `bestaetigt: true`; WP-23 Option C, P18-3/P18-4/P18-5; **dunkel** wie `POST /api/plan-entwurf`: bei `ENTWURFSMODELL_AN` false wie ein unbekannter Weg, 404) | Bei eingeschaltetem Modell: nur `darfPlanFreigeben` (`plan.publish` mit vollem Schreibumfang): Leitung, Planung. Nie die Altrolle Kundenrolle (RB-3), nicht Schichtverantwortung, Beschäftigte, Betriebsrat, Betreiber, Demo, Sicherungsschlüssel, Intelligence-Sitzungen (403 `keine-berechtigung`, vor jedem Lesen). Schreiben nur mit frischer Sitzung (sonst neu anmelden, Review W6b I-6) | Eigene Server-Aktion (`server/lib/plan-veroeffentlichen.mjs`): Basisversion und Entwurf-Hash als Erwartungswerte, Fachprüfung wie beim Speichern (Abbild erst nach allen Prüfungen, Review W6b H-1), Raumsperre, ein Schreiben; Mitteilungen der Veröffentlichung erst nach dem Schreiben aus dem gespeicherten Stand (MITTEILUNG-E-2, nur Betroffene). Reihenfolge: Sitzung 401, Frische (nur Schreiben), Bremse „schreiben“, Rolle, Spur ohne Person, Tag oder Dienst. Nachweis: `pruefungen/entwuerfe-p18-routen-sonde.test.js` (aus: wie unbekannter Weg; an: Rechte), fachlich `pruefungen/entwuerfe-p18-4-schreiben.test.js` | A |
| `/api/vollausgabe` | Leitung; Sicherungsschlüssel | eigener Betrieb nach Exportkatalog (`server/lib/sicherungen.mjs`), Spalten VA-LT/VA-SK oben; kein Wiederherstellungsformat | A |
| `/api/sicherungsschluessel` (GET/POST/DELETE) | Leitung | nur Schlüssel des eigenen Betriebs; Widerruf nur über die vollständige Kennung; fremd wie unbekannt | A |
| `/api/sicherung`, `/api/sicherungen`, `/api/wiederherstellen` | Leitung | Sicherungen und Wiederherstellen je Betrieb, Kontingente je Betrieb, Geheimnisse und Vertrag aus dem heutigen Stand; ebenso Betreiberstamm und alles außerhalb der Sicht der Leitung (an bestehenden Personen etwa Bank-, Steuer- und Lohnangaben) — dieselbe Grenze wie beim Speichern | A |
| `/api/zugang-sperren` | Leitung (eigener Betrieb), Betreiber (raumweit) | ohne Existenz-Orakel | A |
| `POST /api/einladung` | Leitung (`roles.assign`, nicht Demo, Sitzung an eindeutigen Betrieb gebunden) | WP-18: Einladung für eine aktive Person des eigenen Betriebs; Rolle aus der Personalliste, nur unterhalb der eigenen (`darfVergeben`); fremder Betrieb wie unbekannt (404); Person mit aktivem Code: 409. Kein Zugangscode in der Antwort. Neue Einladung widerruft die ältere (`server/lib/einladungen.mjs`). Frische Bestätigung (höchstens 5 min): unter `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT` Code aus der App oder Anmeldung mit Faktor; sonst eigener Zugangscode, Passwort (Kontositzung) oder Anmeldung mit Code; fehlt sie: 403. Unter Pflicht prüft der Endpunkt den Faktor gegen die wirksame Rolle (Hochstufung: 401, Sitzung endet). Konten nicht lesbar: 503, nichts angelegt | A |
| `POST /api/einladung/liste` | Leitung (wie oben) | WP-18 (B2): Einladungen des eigenen Betriebs — Person, Rolle, Ausstellung, Ablauf, Status (offen/eingelöst/widerrufen/abgelaufen/verbraucht), `neuEingeloest` seit dem letzten Blick; nie das Token | A |
| `POST /api/einladung/widerrufen` | Leitung (wie oben) | WP-18 (B2): nur Einladungen des eigenen Betriebs (fremd wie unbekannt: 404); sperrt dauerhaft (Zustandsvermerk, exklusiv angelegt), Einlösen danach 410; eingelöste: 409 (Zugang sperren) | A |
| `POST /api/einladung/annehmen` | wer die Einladung hat (ohne Sitzung, eigene Bremse `einladung-annehmen`: je Herkunft wie Anmeldung, Gesamt 200/300 s; ABN-S2-b) | WP-18: genau einmal, 7 Tage, auch über Prozesse auf derselben Ablage (exklusiver Zustandsvermerk); erzeugt den persönlichen Zugangscode (an Person, Betrieb und `mandantId` gebunden), zeigt ihn einmal. Betrieb verschoben, Person nicht aktiv, Rolle geändert, schon ein Code: 409; Fehler nach dem Verbrauch: 503 „neu einladen lassen“; sonst ungültig/abgelaufen/benutzt/widerrufen einheitlich 410. Inhaberschlüssel: jede Einlösung erscheint in der Liste der Leitung; Protokoll ohne Personenangaben | A |
| `/einladung` (Seite) | jeder | WP-18 (B4): Einlöseseite für den Einladungslink (Token nur im Fragment, nach dem Lesen per `history.replaceState` entfernt); `Referrer-Policy: no-referrer`, CSP nur eigene Ressourcen; ersetzt keine Prüfung | – |
| `/api/stempeln`, `/api/zeit-bestaetigen` | Person mit Zugang | nur die eigene Person, Antwort nur der eigene Eintrag. Geo V1: Urteil nur bei eingeschaltetem Betriebsschalter `einstellungen.geoPruefung` (Vorgabe aus; schalten nur Rollen mit `org.edit`, Zeitpunkt und Person setzt der Server); Rohkoordinate und exakte Entfernung werden nicht gespeichert. Offline (WP-07): `clientEventId` je Person idempotent (Kennung am Stempel, unter der Raumsperre), Ereignis mit fremdem `inhaber` → 409 `STEMPEL_FREMDE_SITZUNG`, Erfassungszeit plausibilisiert (`GERAETEZEIT_ABWEICHEND`, `OFFLINE_ALT`, und — ohne Betriebsschalter `einstellungen.offlineStempelVertrauen` (nur `org.edit`, Wann/Wer vom Server, Vorgabe aus) — jede offline erfasste Zeit, die 15 min oder später eingeht → Ist-Zeit zur Prüfung `OFFLINE_PRUEFEN`); gleiche Kennung mit anderer Art → 422 `STEMPEL_EREIGNIS_WIDERSPRUCH`, `offlineStart`/`offlineEnde` Teil des unveränderlichen Originals. Pause (WP-16): beim Ausstempeln optional `pause` (ganze Minuten 0–180, kürzer als die Anwesenheit; sonst gespeichert ohne Pause mit `PAUSE_UNGUELTIG`), Teil des Originals und der Ist-Zeit; Selbstauskunft ebenso. Mindestpause § 4 ArbZG, für Jugendliche § 11 JArbSchG: Hinweis in der Antwort (`hinweise`), eine angegebene zu kurze Pause trägt `PAUSE_ZU_KURZ` — keine Absage | A |
| `/api/stempel-korrektur` | Leitung, Planung, Probierraum (`staff.edit`) | Ist-Zeit eines gestempelten Tages korrigieren — nur als Ereignis `{vorher, nachher, wer, wann, grund}` am Stempel (`server/lib/stempelintegritaet.mjs`, WP-06); das Original bleibt. Ein Originalstempel ist über `PUT /api/bestand` für **jede** Rolle unveränderlich (ändern, löschen, erfinden, Korrektur am Ereignisweg vorbei, Ist-Zeit eines gestempelten Tages ändern: 403 `STEMPEL_UNVERAENDERLICH`). Ausnahmen: Löschlauf der Leitung nach Ablauf der Aufbewahrungsfrist (mind. 24 Monate); Wiederherstellen behält alle heutigen Stempel samt Korrekturen. Die Ereignisse sieht nur, wer den Stempel sieht (`einstempeln` `NUR_EIGENE` für Beschäftigte, Schichtverantwortung, Betriebsrat) | A |
| `/api/korrektur-antrag` | Person mit Zugang (auch Schichtverantwortung, Betriebsrat) | Antrag auf Korrektur der Ist-Zeit am **eigenen** Stempel der letzten 62 Tage (Beginn, Ende, Pause, Grund ≥ 10 Zeichen); ein offener Antrag je Stempel; liegt am Stempel (`einstempeln[k].antraege`) und folgt dessen Sicht — die Schichtverantwortung sieht fremde nicht (H8+). Der Stempel bleibt unverändert (`server/lib/korrekturworkflow.mjs`, WP-14) | A |
| `/api/korrektur-entscheiden` | Leitung, Planung, Probierraum (`staff.edit`); Zurückziehen nur die antragstellende Person | genehmigen (→ Korrekturereignis am Stempel mit Antrags-Kennung und Regelhinweisen, Ist ändert sich), ablehnen (Begründung ≥ 10 Zeichen) oder zurückziehen; nicht Schichtverantwortung, Beschäftigte, Betriebsrat, Betreiber (403) | A |
| `/api/selbstauskunft-entscheiden` | Leitung, Planung, Probierraum (`staff.edit`); Zurückziehen nur die antragstellende Person | WP-15 (`server/lib/selbstauskunft.mjs`): freigeben (→ Ist, mit Regelhinweisen; erneuter Stempelabgleich und Plancheck, nie die eigene Selbstauskunft: 403 `VIER_AUGEN`), ablehnen (Begründung ≥ 10 Zeichen) oder zurückziehen; nicht Schichtverantwortung, Beschäftigte, Betriebsrat, Betreiber (403). Der Antrag (`POST /api/zeit-bestaetigen`) liegt in `erfassung[Person|Tag].selbstauskunft` und folgt der Sicht der Ist-Zeiten (Beschäftigte eigene, Betriebsrat keine, Schichtverantwortung für andere nie Grund/Entscheidung) | A |
| `POST /api/bereichsprotokoll-archivieren` | nur Leitung (frisch angemeldet, eigener Betrieb, Modul Bereichsplan wirkt); nicht Planung, Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle, Betreiber (403) | WP-19.4 E7 b (Betreiberentscheidung 2026-11-26, `docs/acc45/WP19-MODULPLAN.md` 17.1 A1–A12, `server/lib/modul-bereichsplan.mjs`): entfernt die ältesten Einträge der Art `bereich-zuordnung` aus dem Modulprotokoll nur nach dem Export der Leitung — Anzahl, Bytes und SHA-256-Prüfsumme müssen zum frisch gelesenen Stand passen (sonst 409, ohne Exportbestätigung 400, nichts entfernt) — und hängt im selben Schreiben den Vermerk `bereich-zuordnung-archiviert` an (wer, wann, Anzahl, Bytes, Prüfsumme, Zeitraum; keine Namen, kein Freitext). Grenzen unverändert; Voll-PUT leert das Protokoll weiterhin nicht; Betriebsrat sieht Einträge und Vermerk nicht; Betriebsprotokoll nur mit der Zahl. Nachweis: `pruefungen/modul-bereichsplan-archiv.test.js` | A |
| `POST /api/planer-vorschlag`, `POST /api/planer-uebernahme`, `POST /api/planer-rueckgaengig` | nur Leitung und Planung (`plan.edit.all`, nicht Demo, nicht Sicherungsschlüssel); nicht Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle, Betreiber (403) | WP-I7 Stufe 2 (`server/lib/planer-aktion.mjs`, Kern `server/lib/engine/planer-uebernahme.mjs`): eigene Server-Aktion, nicht über `PUT /api/bestand`/`zusammenfuehren`/Anheften. Vorschlag nur am Server (Knopfdruck, gehalten im Arbeitsspeicher bis 24 h, gebunden an Raum, Betrieb, Person und Monat); der Rumpf trägt nur Monat, Kennung, Indizes der Auswahl und die ausdrückliche Bestätigung (unbekannte Felder 400). `PLANER_AN` ist seit 2026-11-30 an (Betreiberauftrag Testrelease); als Notschalter (aus) gilt: Vorschlag und Übernahme `planer-nicht-freigegeben` ohne zu rechnen oder zu schreiben; Rückgängig braucht nur die Rechte. Je Betrieb sperren weiter Pause (`planer-pausiert`), Hauptschalter, Frage nach der Mitbestimmungsvertretung und Planerschalter (`planer-im-betrieb-aus`), Planungsreife (`nicht-planungsreif`) und die Sichtbarkeitssperre (`monat-veroeffentlicht`, `plan-sichtbar`): die Übernahme schreibt nur in nicht veröffentlichte Entwurfsmonate. Übernahme ohne Bestätigung nur Prüfung; mit: nur die gewählten Schlüssel von `abweichungen`, Anheftungen unverändert, Änderungseinträge, Modulprotokoll (`planer-uebernommen`/`planer-rueckgaengig`: Art, Anzahl, Zeitraum, Rolle, Zeit — ohne Person|Tag; nicht für Betriebsrat, Beschäftigte, Schichtverantwortung) und der Rückgängig-Datensatz (`planerRueckgaengig` am Betrieb, in keiner Sicht, keinem Export, mitgeschickt wirkungslos; einmalig, bis Monatsende + 7 Tage, vorläufig) in EINEM Schreiben mit erwartetem Stand (409 bei Konflikt). Keine Mitteilungen an Beschäftigte (`versandt: false`, Betreiberentscheidung offen). Nachweis: `pruefungen/intelligence-planer-uebernahme-aktion.test.js` | A |
| `POST /api/planer-rueckgaengig-liste` | nur Leitung und Planung (`plan.edit.all`, nicht Demo, nicht Sicherungsschlüssel); nicht Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle, Betreiber (403) | WP-I7 Stufe 3, nur lesen (`server/lib/planer-aktion.mjs`): die offenen Rückgängig-Datensätze (`planerRueckgaengig`) des eigenen Betriebs für einen Monat, damit die Oberfläche nach dem Neuladen noch zurücknehmen kann. Rumpf nur `{ ym }` (unbekannte Felder 400). Je Eintrag nur Kennung der Übernahme, Monat, Zahl, Zeitraum (von/bis, Tage ohne Personen) und letzter Tag der Rücknahme — nie Person|Tag, Namen, Vorwerte oder Zeitpunkt. Abgelaufene und abgeschlossene Datensätze erscheinen nicht. Unabhängig von der Planer-Freigabe (Rücknahme geht bei ausgeschaltetem Planer, C-4). Reihenfolge: Sitzung 401, Rolle 403, Bremse „lesen“, Spur ohne Person. Nachweis: `pruefungen/intelligence-planer-rueckgaengig-liste.test.js` | A |
| `POST /api/planer-verbessern`, `POST /api/planer-verbessern-uebernahme`, `POST /api/planer-verbessern-rueckgaengig`, `POST /api/planer-verbessern-ablehnen` | nur Leitung und Planung (`plan.edit.all`, nicht Demo, nicht Sicherungsschlüssel) mit stabiler Benutzerkennung (Personenkennung der Sitzung im Betrieb; ohne: 409 `benutzerkennung-fehlt` — betrifft Zugänge ohne Person wie Altcodes und Selbststart-Codes, die vor dem 2026-12-03 ausgestellt wurden — seitdem trägt jeder Selbststart-Code eine Person; Kontositzungen tragen immer eine Person); nicht Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle, Betreiber (403) | WP-I9 PR-B (`server/lib/planer-verbessern-aktion.mjs`, Kern `server/lib/engine/planer-verbessern.mjs`, `server/lib/engine/planer-uebernahme.mjs` Ersetzen): eigene Server-Aktion, nicht über `PUT /api/bestand`/`zusammenfuehren`/Anheften. Die Änderungsliste (Ersetzen) rechnet nur der Server auf dem Rohstand mit der Serveruhr und hält sie im Arbeitsspeicher (bis 24 h, gebunden an Raum, Betrieb, Person, Monat); der Rumpf trägt nur Monat, Kennung, Indizes und die Bestätigung — nie Änderungen, Wirkung, Basis (unbekannte Felder 400). `PLANER_AN` ist seit 2026-11-30 an; als Notschalter (aus): Liste und Übernahme `planer-nicht-freigegeben` ohne zu rechnen oder zu schreiben; Pause/Hauptschalter/Frage/Planerschalter/Modus fail closed (`planer-pausiert`, `planer-im-betrieb-aus`). **Für Beschäftigte sichtbare Tage** (tagesgenau wie `istEntwurfstag`, `planfreigabe.mjs`): Liste, Übernahme und Rücknahme 409 `monat-veroeffentlicht` (Monat freigegeben, Hinweis `entwurfsweg`) bzw. `plan-sichtbar` (Betrieb nutzt die Planfreigabe nicht — dann ist nichts Entwurf und Verbessern praktisch gesperrt, Hinweis `planfreigabe`) — geprüft bei Übernahme und Rücknahme unter der Sperre auf dem frisch gelesenen Stand; nichts geschrieben, keine Benachrichtigung, kein automatisches Wiederöffnen. Übernahme: gewählte Teilmenge unter der Raumsperre auf dem frisch gelesenen Stand gemeinsam neu geprüft (Rang am Server, nie die behauptete Wirkung), Basis-Fingerprint (sonst `seit-vorschlag-geaendert`); Schreiben nur mit `bestaetigt: true` UND `nichtBewertetBestaetigt: true` (das nicht Bewertete ausdrücklich bestätigt, sonst 409 `bestaetigung-fehlt`); dann EIN Schreiben mit erwartetem Stand: nur die Schlüsselpaare `von|Tag` (Dienst → „-“) und `nach|Tag` (fehlt/„-“ → Dienst) von `abweichungen`, Änderungseinträge mit Herkunft (`herkunft: centric-verbessern`, `variante`, `uebernommenVon` = Kennung; für Betriebsrat und Schichtverantwortung nur die Standardfelder, Beschäftigte keine Änderungseinträge, Auskunft ohne `uebernommenVon`), Modulprotokoll (`verbessern-uebernommen`/`verbessern-abgelehnt` für nicht Gewähltes/`verbessern-rueckgaengig`: Anzahl, Zeitraum, Rolle, Zeit, Kennung, Variante — ohne Person|Tag, Namen, Gründe; nicht für den Betriebsrat) und Rückgängig-Datensatz (`planerRueckgaengig`, exakte Vorwerte „fehlte“ ≠ „-“, Zustandsnachweis; in keiner Sicht, keinem Export; einmalig, bis Monatsende + 7 Tage, höchstens 10 je Betrieb; Rücknahme nur, wenn BEIDE Schlüssel unverändert sind; beim Wiederherstellen aus einer Sicherung verworfen). Rücknahme warnt mit Zahlen (Befunde je Stufe an den betroffenen Tagen, Unterbesetzung; `null` = nicht bewertbar), sperrt aber nicht. Ablehnen: `verbessern-abgelehnt` ins Protokoll (an der Protokollgrenze 409 `protokoll-voll`), Liste entwertet. Rücknahme und Ablehnung brauchen nur die Rechte. Keine Mitteilungen (`versandt: false`). Reihenfolge: Sitzung 401, Rolle 403, Bremse „schreiben“, Spur ohne Person. Nachweis: `pruefungen/intelligence-planer-verbessern-aktion.test.js` | A |
| `POST /api/planer-verbessern-rueckgaengig-liste` | nur Leitung und Planung (`plan.edit.all`, nicht Demo, nicht Sicherungsschlüssel); nicht Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle, Betreiber (403) | WP-I9 PR-C, nur lesen (`server/lib/planer-verbessern-aktion.mjs`): die offenen Rückgängig-Datensätze der VERBESSERN-Übernahmen (`art: verbessern-uebernahme`; die der Planvorschlag-Übernahme stehen in `planer-rueckgaengig-liste`) des eigenen Betriebs für einen Monat, damit die Oberfläche nach dem Neuladen noch zurücknehmen kann. Rumpf nur `{ ym }` (unbekannte Felder 400). Je Eintrag nur Kennung der Übernahme, Monat, Zahl der Änderungen, Zeitraum (von/bis, Tage ohne Personen), letzter Tag der Rücknahme und `gesperrt` (null oder die feste Kennung der Sichtbarkeitssperre T0: `monat-veroeffentlicht`/`plan-sichtbar`, dieselbe Prüfung wie die Rücknahme selbst) — nie Person|Tag, Namen, Vorwerte oder Zeitpunkt. Abgelaufene, abgeschlossene und unbrauchbare Datensätze erscheinen nicht. Unabhängig von der Planer-Freigabe. Reihenfolge: Sitzung 401, Rolle 403, Bremse „lesen“, Spur ohne Person. Nachweis: `pruefungen/intelligence-planer-verbessern-rueckliste.test.js` | A |
| `GET /api/planer-auftrag/<id>`, `POST /api/planer-auftrag/<id>/abbrechen` | nur Leitung und Planung (`plan.edit.all`, nicht Demo, nicht Sicherungsschlüssel); nicht Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle, Betreiber (403) | B-4 Schritt 2 (`server/lib/planer-auftrag.mjs`): `POST /api/planer-vorschlag` und `POST /api/planer-verbessern` antworten nach allen bisherigen Prüfungen (Rolle, Bremse, Freigabe, Rumpf, Betrieb, Abschluss, Sichtbarkeitssperre, Grenzen) mit 202 `{ auftragId }`; gerechnet wird in einem eigenen Faden (`worker_threads`, Rechenpool mit Warteschlange je Raum/Betrieb/Person, Laufzeit- und Heap-Grenze). Abruf und Abbruch NUR für den eigenen Auftrag (Raum, Betrieb, Person der Sitzung; ohne Person die Rolle); fremd oder unbekannt 404 `auftrag-unbekannt` (kein Existenzorakel). Zustände `wartet`/`laeuft`/`fertig`/`abgebrochen`/`fehlgeschlagen`/`veraltet`; bei `fertig` der bisherige Datensatz (Vorschlag bzw. Änderungsliste), gebaut im Hauptfaden auf frisch gelesenem Stand — weicht die Planungsgrundlage (`vorschlagBasis`) vom Stand beim Start ab, `veraltet` und nichts gehalten. Übernahme, Rücknahme und Liste unverändert synchron mit eigener Prüfung. Der Faden erhält nur eine Projektion des eigenen Betriebs (keine anderen Betriebe, keine Kontakt-, Nachrichten-, Protokoll- oder Erreichbarkeitsdaten). Zustand des Pools (alle Betriebe) geht an niemanden. Nur Arbeitsspeicher: Neustart ⇒ `auftrag-unbekannt`. Reihenfolge: Sitzung 401, Rolle 403, Bremse (Abruf „lesen“, Abbruch „schreiben“), Spur ohne Kennung/Person. Nachweis: `pruefungen/intelligence-planer-auftrag.test.js` | A |
| `POST /api/krankmeldung` (`aktion`: `melden`, `vorlaeufig`, `endgueltig`, `ablehnen`, `zurueckziehen`) | Melden: Beschäftigte (nur sich), Schichtverantwortung (sich und Personen ihres Bereichs), Planung, Leitung, Kundenrolle. **Vorläufig bestätigen: nur Schichtverantwortung** — für Personen, die am ersten und letzten Tag der Meldung zu ihrer Einheit gehören, zu der sie an diesen Tagen selbst gehört (kein Pool). **Endgültig bestätigen: nur Planung und Leitung** — nicht die Kundenrolle, auch nicht im Probierraum (RB-3). **Ablehnen: nur Planung und Leitung**, nicht die Schichtverantwortung, nicht die Kundenrolle (RB-3); ohne Freitext, höchstens ein Kennzeichen (`doppelt`, `irrtum`, `ueberholt`, `sonstiges`). **Zurückziehen: nur die meldende Person selbst.** Beides nur aus einem offenen Fall. Nie die eigene Meldung bestätigen oder ablehnen (403 `VIER_AUGEN`). Betriebsrat, Betreiber, unbekannte Rolle: 403; ohne Person 400. Ohne Zugang zum Fall (fremder Bereich, nicht selbst gemeldet) dieselbe Antwort wie für einen unbekannten Fall (404) | RB-2 (Betreiberentscheidung 2026-11-11, `server/lib/krankmeldung.mjs`): Fall `krankmeldungen[]` mit Status `eingegangen` → `vorlaeufig_bestaetigt` → `endgueltig_bestaetigt`; erst die endgültige Bestätigung legt die wirksame Abwesenheit (`a-<Fall>`, Art „krank“) an — vorläufig löst nichts aus (Plan, Ist, Konto, Lohn, Ersatzsuche, Auswertungen, Kalender lesen nur `abwesenheiten`). `abgelehnt` und `zurueckgezogen` sind Endzustände ohne Abwesenheit und ohne Folgewirkung; aus keinem Endzustand gibt es einen weiteren Schritt (409). Unter der Raumsperre mit erwartetem Stand: doppelter oder gleichzeitiger Schritt 409 `SCHRITT_BEREITS` bzw. Konflikt. Wiederholte Meldung (gleiche `clientEventId` oder offener Fall derselben meldenden Person mit gleichem Zeitraum): derselbe Fall, `wiederholt: true`, nichts geschrieben. Endgültig bei bestehender Abwesenheit im Zeitraum: genau dieselbe Krankheit wird zusammengeführt, jede andere Überschneidung 409 `UEBERSCHNEIDUNG` (Fall bleibt offen). Bremse vor jedem Protokolleintrag. **Bekannte Eigenschaften (Betreiberfrage):** (1) entschieden (RB-3, 2026-11-11): die Kundenrolle (Altrolle, Probierraum) bestätigt weder endgültig noch lehnt sie ab, und über `PUT /api/bestand` weist der Server ihr ab (403): eine Krank-Abwesenheit neu anlegen, eine andere Abwesenheit zu „krank“ machen und eine gespeicherte (wirksame) Krank-Abwesenheit ändern (Art, Person, Zeitraum, halber Tag, Stunden, jedes Feld außer der Anmerkung) oder entfernen — das hebt eine endgültige Bestätigung mittelbar auf (Review PR #206); die Anmerkung und Abwesenheiten anderer Art bleiben ihr; melden und die eigene Meldung zurückziehen bleiben; (2) Planung und Leitung können die **eigene** Krankheit unmittelbar als Abwesenheit eintragen — das gilt nach der Betreiberentscheidung als endgültige Bestätigung, widerspricht aber der Regel „niemand bestätigt die eigene Meldung“ (vier Augen nur am Endpunkt). Ein unbestätigter Fall löst keine Lücke und keine Ersatzsuche aus. **Benachrichtigung bei Eingang (RB-4, Betreiberentscheidung 2026-11-11):** zu jedem neuen Fall (`melden` und ältere Oberflächen über `PUT /api/bestand`) erzeugt der Server je Empfänger genau eine Mitteilung der Art `krankmeldungEingegangen` (Kennung `n-krank-<Fall>-<Empfänger>`, `quelle` nur vom Server) — an alle Personen mit Rolle Planung oder Leitung des Betriebs, die heute gelten (`aktivePerson`, eingetreten; die Planung hat im Datenmodell keinen Bereichsumfang) und an die Schichtverantwortung nur, wenn die gemeldete Person ab heute im Zeitraum an einem Tag Dienst hat und die Schichtverantwortung an diesem Tag für ihre Einheit zuständig ist (Bereichsregel wie beim vorläufigen Bestätigen). Nie an die gemeldete oder die meldende Person, Beschäftigte, Betriebsrat, Betreiber, Kundenrolle, andere Betriebe. Inhalt neutral: Titel „Neue Meldung zur Abwesenheit“, Text „Bitte in CENTRIC prüfen.“ — kein Name, kein Tag, keine Anmerkung, kein Grund; E-Mail und Push tragen nur den neutralen Hinweis der Art. Zustellung nach dem Speichern über die bestehende Zustellung (Wünsche je Person und Art, Sammelschalter, Kontingente, nicht dringend; ohne Anbieter nur Trockenlauf). Einen Client, der eine solche Mitteilung anlegt, überstimmt der Server (verworfen). Wiederholung und Gleichzeitigkeit erzeugen keine zweite Mitteilung. Eine neue Meldung mit anderem Zeitraum ist ein neuer Fall und benachrichtigt erneut (begrenzt durch Schreibbremse und Kontingente). Betriebsprotokoll: „Krankmeldung <Fall>: Benachrichtigung an N Empfänger“ — ohne Person, Tag, Anmerkung. Nachweis: `pruefungen/rb4-krankmeldung-benachrichtigung.test.js`. Betriebsprotokoll je Schritt: Kennung des Falls, Status, Rolle (bei der Schichtverantwortung mit Funktion), Person der Sitzung — keine Anmerkung, kein Tag; der Verlauf am Fall hält Schritt, Person, Rolle/Funktion und Zeit. Ältere Oberflächen: eine Krank-Abwesenheit von Beschäftigten oder Schichtverantwortung über `PUT /api/bestand` wird ein eingegangener Fall (`km-<Eintrag>`), nie eine wirksame Abwesenheit; Planung und Leitung tragen wie bisher unmittelbar ein (das ist die endgültige Bestätigung, protokolliert). Sicht siehe ³⁰. Nachweis: `pruefungen/rb2-krankmeldung.test.js`, `pruefungen/rb3-kunde-ohne-publish.test.js` | A |
| `POST /api/wachbuch` (genau ein Eintrag: `datum`, `uhrzeit`, `objektId`, `art`, `text`, optional `nachtragZu`, optional `id` der Form `wb-…`) | Leitung, Planung, Beschäftigte — **jeweils nur, wer an dem Tag im gespeicherten Postenplan auf einem Posten des Objekts eingeteilt ist** (R-2, R-10) und als aktive Person des Betriebs gilt. Nicht: Schichtverantwortung, Betriebsrat, Kundenrolle, Betreiber, Demo-Sitzungen (403); ohne Person 400. Nur bei wirkendem Modul Wachbuch (gebucht, eingeschaltet, nicht „geplant“, Mitbestimmung bestätigt; sonst 403 `WACHBUCH_MODUL_WIRKT_NICHT`) — solange die Registry das Modul „geplant“ führt, ist der Weg für jede Rolle geschlossen | WB-1 (Betreiberentscheidung 2026-11-30, `server/lib/modul-wachbuchweg.mjs`, Belege `docs/acc45/WB1-WACHBUCH-ENDPUNKT.md`): nur anhängen (W2 a); ein gespeicherter Eintrag bleibt byte-gleich, Löschung nur über den Ausnahmeweg Art. 17. **Verfasser (`vonId`) und Erfassungszeit (`erfasst`) setzt der Server**; stehen sie oder `einheitId` im Rumpf: 400 `WACHBUCH_SERVERFELD`, unbekannte Felder 400. Ohne Einheit (Befund M-WB1, R-10 offen): die Schichtverantwortung sieht diese Einträge nicht. Nur für heute oder gestern (Europe/Berlin; vorläufig). Nachtrag nur zu einem Eintrag, den die Rolle sieht (Beschäftigte: eigene; sonst wie unbekannt, 422). Dieselbe Kennung erneut: gleicher Inhalt derselben Person → `wiederholt: true`, nichts geschrieben; sonst 409. Rumpf höchstens 8 KB (413), Text höchstens 1000 Zeichen. Unter der Raumsperre mit erwartetem Stand; gleichzeitige Anhänge gehen beide durch. Bremse vor jedem Protokolleintrag. Antwort: der gespeicherte Eintrag (mit Serverfeldern) und sein Schlüssel. Betriebsprotokoll: Kennung des Eintrags, Rolle, Person der Sitzung bzw. Absagecode — kein Text, kein Objekt, kein Tag. Der bisherige Weg über `PUT /api/bestand` (Planung, Leitung, Kundenrolle mit Einteilung) bleibt unverändert. Nachweis: `pruefungen/wachbuch-endpunkt.test.js`, `pruefungen/wachbuch-endpunkt-registry.test.js` | B |
| `POST /api/monatsabschluss` (`aktion`: `abschliessen`, `wiederoeffnen`, `lohnexport`, `korrektur-beginnen`, `korrektur-freigeben`, `korrektur-verwerfen`) | Abschließen: Leitung, Planung, Probierraum (`staff.edit`, Vollschreibrecht). Wiederöffnen: nur Leitung und Probierraum (`org.edit`). Lohnexport bestätigen: nur Leitung und Probierraum (`org.edit`). **Korrektur beginnen**, **Korrektur freigeben** und **Korrektur verwerfen** (WP-16c): nur Leitung und Probierraum (`org.edit`); die Freigabe gibt eine **zweite Person** (nicht die, die begonnen hat). Alle anderen 403 | WP-16 (`server/lib/monatsabschluss.mjs`): nur ein vergangener Monat; offene Korrekturanträge sperren den Abschluss, unvollständige Stempel und Ist-Zeiten zur Prüfung nur mit ausdrücklichem „trotzdem“; Verlauf mit Wann, Wer, Grund (Wiederöffnen: Grund ≥ 10 Zeichen), Prüfsumme der Ist-Daten; Betriebsprotokoll. Ein **abgeschlossener Monat sperrt Ist** für jede Rolle und jeden Schreibweg: `/api/stempeln` (auch offline aus dem Puffer; der abgewiesene Stempel steht für die Leitung am Abschluss), `/api/zeit-bestaetigen`, `/api/stempel-korrektur`, `/api/korrektur-antrag`, `/api/korrektur-entscheiden` → 409 `MONAT_ABGESCHLOSSEN`; `PUT /api/bestand` (Ist-Zeit oder Stempel des Monats ändern, anlegen, löschen) → 403 `MONAT_ABGESCHLOSSEN` (Ausnahme: Löschlauf nach Fristablauf); `/api/wiederherstellen` behält Abschluss und Ist-Daten abgeschlossener Monate. Der Abschluss **friert das Ist ein** (je Person und Tag, `istEingefroren`): spätere Änderungen an Plan, Dienstarten oder Abwesenheiten (weiter erlaubt) wirken nicht auf Konto, Lohn und Auswertungen des Monats; Wiederöffnen verwirft den Freeze (Review H1). Korrekturen nach dem Wiederöffnen sind Ereignisse am Stempel mit `nachWiederoeffnung`. **Lohnexport bestätigen** (Betreiberentscheidung 2026-11-03): nur ein abgeschlossener Monat mit unveränderter Prüfsumme; Wann, Wer, Prüfsumme und Revision im Verlauf; danach ist Wiederöffnen gesperrt (409 `KORREKTUR_ERFORDERLICH`, „Korrekturprozess erforderlich“). **Korrekturrevision (WP-16c):** `korrektur-beginnen` (Anlass, Grund ≥ 10 Zeichen) legt die exportierte Revision unverändert ab und öffnet den Monat; der Abschluss rechnet die Differenz der Lohnzeilen und braucht bei lohnrelevanter Differenz die Freigabe der zweiten Person für genau diese Differenz und diesen Ist-Stand (sonst 409 `KORREKTUR_FREIGABE_ERFORDERLICH`); der Korrekturexport enthält nur die Differenz, gekennzeichnet. Keine Wiederöffnungsfrist. **Lohnexport aktiv (Betreiberanweisung 2026-11-29 abends, hebt den V4.0-Schnitt auf):** `lohnexport`, `korrektur-beginnen`, `korrektur-freigeben`, `korrektur-verwerfen` laufen für die Leitung und den Probierraum (`org.edit`, wie in den Spalten davor); alle anderen Rollen bekommen 403 vor jeder weiteren Prüfung. Die harte Konstante `LOHNEXPORT_AN = true` ist zugleich Notschalter: bei `false` wiese der Server die vier Aktionen nach Rolle und Bremse mit 409 `LOHNEXPORT_NICHT_FREIGEGEBEN` ab (Bestand unverändert, Spur „nicht freigegeben“). Wiederöffnen nach einem schon bestätigten Export (Altbestand, Wiederherstellung) bleibt 409 `KORREKTUR_ERFORDERLICH` und verweist auf `korrektur-beginnen`. Die Zuschlagsbasis (Anwesenheit statt Arbeitszeit nach Pause) ist vorläufig gekennzeichnet (extern offen, WP16C-Q10). Beschäftigte, Betriebsrat, Schichtverantwortung sehen nur `lohnexportiert: true`. Sicht siehe ²⁹ | A |
| `/api/anmelden`, `/api/demo`, `/api/demos` | öffentlich | Sitzung bzw. Name/Kennung der Demozugänge, keine Codes | A |
| `POST /api/registrierung`, `POST /api/registrierung/verifizieren`, `POST /api/registrierung/passwort` | öffentlich (Selbstregistrierung), ohne Sitzung | SI-P5: Vorgabe **aus** (`CENTRIC_PUBLIC_REGISTRATION=true` schaltet an, alles andere bleibt aus). Aus: alle drei Wege antworten bei jeder Methode gleich mit 404 `nicht-verfuegbar`, vor Herkunftsprüfung, Rumpf, Bremse und Protokoll — nichts wird gelesen oder geschrieben. An: nur POST (sonst 405), Herkunftsprüfung, eigene Bremsen je Herkunft und Adresse, Einmal-Token für Bestätigung und erstes Passwort. Negativ-Sonde: `pruefungen/si-p5-sonden.test.js` | A |
| `POST /api/import/upload`, `POST /api/import/analyse`, `POST /api/import/vorschau`, `POST /api/import/uebernahme`, `POST /api/import/verwerfen` (nur mit Schalter `CENTRIC_IMPORT_AKTIV=true`, Vorgabe aus: sonst 404 für jede Rolle und ohne Sitzung, vor dem Einlesen des Rumpfs; `pruefungen/import-schalter.test.js`) | Leitung und Planung (`staff.edit`, Vollschreibrecht); neue Einheiten, Standorte und Qualifikationen zusätzlich nur mit `org.edit` (Leitung; IMP-5, `server/lib/import/org.mjs`; kein neues Recht). Betreiber, Kundenrolle (alte Rückfallrolle ohne Person), Schichtverantwortung, Beschäftigte, Betriebsrat: 403 `KEINE_BERECHTIGUNG`; ohne Sitzung 401 | IMP-3 (`server/funktionen/import.mjs`): Betrieb nur aus der Sitzung; ein Vorgang eines anderen Betriebs, Raums oder einer anderen Person → 404 ohne Auskunft; fremde Herkunft 403; Übernahme nur mit dem Bestätigungscode der letzten Vorschau; Wiederholschutz je Datei. Rumpfgrenze je Weg (vor der Anmeldeprüfung gelesen): `upload` 10 MB, die vier JSON-Wege 2 MB (413 aus `server.mjs`). Sonden: `pruefungen/import-sonden.test.js`, `pruefungen/import-rumpfgrenze.test.js`; Nachweis `docs/acc45/IMP-3-NACHWEIS.md` | A |
| `POST /starten`, `POST /starten/neu` | öffentlich (Selbststart), ohne Sitzung | SI-P5: Vorgabe **aus** (`CENTRIC_SELBSTSTART=true` schaltet an, unabhängig vom Schalter der Registrierung). Fremde Herkunft 403, unbekannter Unterweg 404, andere Methode als POST 405 (alle noch vor dem Schalter). Aus: POST antwortet 403 vor Bremse, Rumpf und Anlage. An: eigene Bremse je Herkunft (`starten`), Betrieb befristet (30 Tage) und als Selbstanlage gekennzeichnet. Negativ-Sonde: `pruefungen/si-p5-sonden.test.js` | A |
| `/api/account/*` | eigenes Konto | Mitgliedschaften des eigenen Kontos | A |
| `POST /api/account/passwort-vergessen`, `POST /api/account/passwort-zuruecksetzen` | öffentlich, ohne Sitzung | Passwort zurücksetzen (`lib/passwortzuruecksetzen.mjs`). Anfrage: immer dieselbe Antwort (keine Kontoauskunft), Mail nur an ein aktives, nicht gesperrtes Konto, Arbeit nach der Antwort; Bremse je Herkunft, je Adresse und gesamt, fail-closed. Einlösen: Einmal-Token (30 min, nur als Hash, Laufnummer, Kontoepoche, Schlüsselepoche), Regel wie erstes Passwort, danach alle Sitzungen beendet; zweiter Faktor am Konto bleibt Pflicht; keine Sitzung aus dem Link. Sonde: `pruefungen/passwort-zuruecksetzen.test.js` | A |
| `/api/zugaenge`, `/api/zugaenge-uebersicht`, `/api/raum-loeschen`, `/api/bestand-anlegen`, `/lage` | Betreiber | raumweit, ohne Codes und Prüfsummen. `/api/zugaenge` und `/api/bestand-anlegen` nur mit frischer Anmeldung (< 20 min), `/api/zugaenge` zusätzlich mit frischem zweiten Faktor. **Kundenraumschutz (SI-P6):** In bestehenden Kundenräumen legt der Betreiber ohne nachweisbare Kundenzustimmung keine neuen Zugänge an — jede Rolle, auch über `/einrichten`; erlaubt nur beim erstmaligen Einrichten eines neuen Betriebs (Fenster 15 min). Kundenzustimmung und Notfallweg: SI-P6b (offen), bis dahin fail-closed (409 `kundenraum_gesperrt`) | A |
| `/einrichten/*` | Verwalterschlüssel | Codes anlegen, Übersicht und Bindung ohne Codes | A |
| `/kalender/einrichten`, `/kalender/daten`, `/kalender/loeschen` | jede bekannte Rolle mit eigener Person (Betreiber nicht; unbekannte Rolle 403, D1e) | nur die eigene Person aus der Sitzung (Raum, Betrieb, Person); `personId` im Rumpf zählt nicht; ein aktiver Feed je Person (Index nur als Hash); fremde und unbekannte Geheimnisse ohne Wirkung und mit gleicher Antwort (Commit 3) | A |
| `/kalender/feed/<geheim>.ics` | wer das Geheimnis hat | liest den Feed (Bearer); ungültig nach erneutem Einrichten oder Löschen. Bei jedem Abruf zusätzlich: Raum, Betrieb (`mandantId`), Person in genau diesem Betrieb, nicht anonymisiert, nicht gesperrt, nicht ausgetreten, bekannte Rolle — sonst 404 wie unbekannt; Altfeed ohne `mandantId`: 404 und widerrufen (Commit D1f). Fehlt die Berechtigung, wird der Feed endgültig widerrufen (`feed:`, `feeddaten:`, genau zugehöriger `feedperson:`-Index) — kehrt die Person zurück, gilt der alte Verweis nicht wieder; ein Lesefehler der Ablage widerruft nicht (500) (Commit D1g). **WP-24:** Der Feed ist live — die Termine rechnet der Server bei jedem Abruf aus dem aktuellen Bestand (`server/lib/kalenderfeed.mjs`), nicht das Gerät; nur die eigenen Dienste der Person; Abwesenheit nur als ganztägiger Termin, die Art nur bei Urlaub, Schulung, Freizeitausgleich, Freistellung (alles andere, auch Krankheit und Mutterschutz, heißt „abwesend“); keine Schutzmerkmale, keine Kollegen; `DTSTAMP` ist der Stand des Bestands. Der Feed trägt seine Herkunft (Konto + Mitgliedschaft + Generation, oder Zugangscode): Sperre des Kontos, Entzug der Mitgliedschaft, gesperrter Zugangscode widerrufen ihn beim nächsten Abruf (`server/lib/feedherkunft.mjs`); Feeds aus der Zeit davor werden über die Person geprüft und von der Sperre des Kontos (`accountSperren`) oder Zugangscodes (`/api/zugang-sperren`) über den `feedperson:`-Index der gebundenen Person widerrufen (`server/lib/feedwiderruf.mjs`). Ein neuer Feed ohne ableitbare Herkunft wird nicht eingerichtet (403); ein abgelaufener Testraum-Code (`laeuftAb`) und ein ersetzter Code-Eintrag (`ersetztDurch` nach der Umschlüsselung, die ganze Kette) gelten nicht. Entwürfe (WP-23): dieselbe Regel wie die Sicht (`planfreigabe.mjs`: `planFreigabeAktiv`, `istEntwurfstag`; Rolle der Person im Bestand, ohne Angabe `mitarbeiter`) — Beschäftigte sehen keine Einteilung eines nicht freigegebenen künftigen Monats, stattdessen den Hinweis „Plan noch nicht veröffentlicht“; Betriebsrat, Schichtverantwortung, Planung und Leitung sehen den Entwurf. **Rollen-Sonde:** `pruefungen/kalender-feed-live.test.js`, „Rollen-Sonde Kalender-Feed (MA, BR, SV, PL, LT)“ (nur eigene Dienste, keine fremden Marker, Entwürfe je Rolle wie `bestandFuerRolle`) und „Entwurfsregel des Feeds = Sicht“ (11 Betriebsformen × 6 Rollenangaben × 205 Tage). `cache-control: private`. `raumLoeschen` räumt auch die `feedperson:`-Indizes; alte Geräte-Termine `feeddaten:*` räumt der Datenschutzlauf (Vorschau zählt, `an` löscht) | A |
| `/zustellung/senden` | Planung, Leitung (Betrieb); Schichtverantwortung (Bereich, eigene Vorgänge); Beschäftigte (nur eigene Vorgänge); nicht Betriebsrat, Betreiber | nimmt nur `{nachrichten:[id,…]}`; Empfänger, Adresse, Push-Anmeldung, Titel und Text aus dem gespeicherten Betrieb der Sitzung; Antwort je Kennung nur „erledigt"/„offen" — unbekannt, fremd, ohne Weg sehen gleich aus; atomarer Claim je Mitteilung, Kanal und Versuch verhindert parallelen Mehrfachversand, gesendet/übersprungen endgültig, Wiederholung bis 3 Versuche; Restschuld: nach einem Prozessabbruch zwischen Versand und Statusabschluss ist nach 15 Minuten ein erneuter Versand möglich (Commit 4) ; WP-30: Fehlschläge setzen eine Wartezeit (Backoff) und stehen in der Warteschlange `zustellwarte:…`, die der Server selbst abholt (`nachfassen`); dauerhafte Anbieterfehler (400/422) werden nie wiederholt, Versuche sind begrenzt; Inhalt ist ein neutraler Hinweis je Art mit Verweis in die Anwendung, nie Titel oder Text; Entwurfsregel (Mitteilung zu einem nicht freigegebenen Planmonat nicht an Beschäftigte) — greift nur für Mitteilungen mit Tag: Tauschmeldungen (Server), Dienständerung und Ersatzeinteilung (Oberfläche); Selbstplanungsrunden, Krankmeldungen an die Planung und Notrufe tragen bewusst keinen Tag; Kontingente je Person/Betrieb/Tag (Berliner Zeit; dringende Arten von der Personengrenze ausgenommen, aber je Empfänger und Quelle und je Quelle begrenzt, mit eigener Reserve der Betriebsgrenze; Betriebsgrenze erreicht → zurückgestellt bis zum nächsten Tag, nicht verworfen; ein Platz je Mitteilung und Kanal, nicht je Versuch), Ausfall der Ablage stellt zurück (fail-closed); Nachtrag Opus-Review: Mail 422 sperrt die Adresse nur bei ausdrücklich ungültigem Empfänger, Absender-/Konfigurationsfehler sperren niemanden; Notrufmitteilungen je Person höchstens `CENTRIC_NOTRUF_JE_STUNDE` (Vorgabe 3) je Stunde | A |
| `/zustellung/anmelden`, `/zustellung/abmelden` | eigene Person | Push-Register `push:<raum>:<mandantId>:<person>`; alter Schlüssel ohne Betrieb nur bei eindeutiger Zuordnung im Raum übernommen (Commit 4) ; WP-30: nur https-Adressen der Push-Dienste (kein beliebiges Ziel für den Server), Schlüssel in Form und Größe begrenzt, je Betrieb höchstens `CENTRIC_PUSH_JE_BETRIEB_MAX`; der Rumpf bestimmt weder Person noch Betrieb; Abmelden der Sitzung (`/api/abmelden`) und Entfernen der Person aus dem Betrieb räumen die Anmeldung; E-9: Abmelden (Sitzung und `/zustellung/abmelden`) entfernt nur die Anmeldung des abmeldenden Geräts (Rumpf `{geraet: {endpoint}}`, `{geraet: null}` = Gerät ohne Anmeldung), ohne Angabe wie bisher | A |
| `/zustellung/status` (GET) | jede bekannte Rolle mit eigener Person (ohne Person 400, ohne Sitzung 401) | nur der Zustellstatus der eigenen Mitteilungen: Kennung, Kanal, Stand (zugestellt / zurückgestellt / fehlgeschlagen / übersprungen / läuft), Versuche, Zeit — ohne Inhalt, Adresse, Anbietertext; dieselben Angaben in der Auskunft nach Art. 15 (`zustellprotokoll`, nur Selbstauskunft) (WP-30); Rollen-Sonde Beschäftigte/Betriebsrat/Schichtverantwortung/Planung/Leitung in `mail-push-handler.test.js` und HTTP in `pruefungen/zustellung-rechte.mjs` (Nachtrag Opus-Review) | A |
| `/zustellung/mailbestaetigung` (GET), `/zustellung/mailbestaetigung/anfordern`, `/zustellung/mailbestaetigung/bestaetigen` (POST) | jede bekannte Rolle mit eigener Person (ohne Person 400, ohne Sitzung 401, unbekannte Rolle 403); Schalter `CENTRIC_MAILBESTAETIGUNG` aus → 404 | E-9: nur die eigene, gespeicherte Personenadresse (`person.email`, nicht die Konto-Adresse); der Rumpf trägt weder Adresse noch Text, Anfordern hat keinen Rumpf, Einlösen nur `{code}`; Stand nur ja/nein (Adresse vorhanden, bestätigt, Code offen), nie die Adresse oder der Code; Code einmalig, 30 min, an Person und Adresse gebunden, nur als Hash gespeichert, Vergleich in gleicher Zeit, 5 Fehlversuche; Kontingente je Person/Adresse/Betrieb und Tag, frühestens nach 60 s ein neuer Code, Bremsen `mailbestaetigung`/`mailbestaetigen`; Test-/Demoräume nur mit Freigabe; Bestätigung außerhalb des Bestands (`mailbest:…`, kein Schreibweg des Bestands setzt sie), eine geänderte Adresse ist unbestätigt; Entfernen oder Anonymisieren der Person räumt sie (Art. 17); Leitung und Planung (auch `kunde`) **mit eigener Person** bekommen im Stand zusätzlich die Quote des Betriebs `{mitAdresse, unbestaetigt}` (nur Zähler, bis 60 s gemerkt); Zugänge dieser Rollen ohne Personenzuordnung bekommen wie alle 400 und sehen die Quote nicht; die Selbstauskunft nennt `emailBestaetigtAm`; Sonden `mailbestaetigung.test.js` | A |
| `/zustellung/schluessel` (GET) | jede bekannte Rolle mit Sitzung (ohne Sitzung 401, unbekannte Rolle 403) | nur der öffentliche VAPID-Schlüssel und ob Mail eingerichtet ist (ja/nein), nie ein Wert; bis zum Nachtrag Opus-Review WP-30 auch ohne Sitzung — die Oberfläche fragt ihn nur angemeldet ab (`src/speicher.js`, Einschalten der Gerätemitteilungen) | A |
| `/api/hilfe/status` (GET) | jede bekannte Rolle mit Sitzung außer Betreiber (ohne Sitzung 401, Betreiber und unbekannte Rolle 403) | nur der Modus des Schalters `CENTRIC_HILFE_ASSISTENT` (aus, suche, an) und ob ein Gateway eingehängt ist (ja/nein); Vorgabe aus (WP-I23) | A |
| `/api/hilfe/frage` (POST) | wie `/api/hilfe/status`; bei Schalter aus 404; nach der Rolle der Person im Betrieb (`wirksameRolle`, nicht der Zugangscode) | Hilfe-Assistent F9. Der Rumpf trägt nur `{frage}` (höchstens 300 Zeichen, Rumpf höchstens 4 KB, fremde Felder 400); je Person 20 Fragen je Minute (`GRENZEN.hilfe`, sonst 429). Geantwortet wird aus einem geschlossenen Korpus im Repository (`server/lib/intelligence/hilfe/korpus.mjs`); jeder Text nennt ein Recht der Tabelle in §1 (`darf()`, kein neues Recht), gefiltert wird VOR dem Suchen — Beschäftigte erhalten keine Planung-Texte, Betriebsrat nur Plan lesen und Protokoll. Die Suche ist deterministisch (BM25, kein Netz). Eine vom Gateway formulierte Antwort gibt es nur bei Schalter `an`, Rolle mit F9 (Leitung, Planung, Beschäftigte), eingehängtem Gateway (heute keines) und ohne Gesundheitstext; zum Gateway gehen ausschließlich die von E-Mail, Telefon und IBAN bereinigte Frage und die gefundenen Hilfetexte. Die Frage wird nicht gespeichert und nicht protokolliert (Prüfung: `pruefungen/hilfe-assistent-i23.test.js`, S5), auch Fehlertexte wiederholen sie nicht | A |
| Zustell-Konfiguration (Mail-Schlüssel, Absender, VAPID-Paar, Kontingente, Wiederholung, Aufbewahrung, Push-Hosts) | nur der Betreiber der Installation, über die Server-Umgebung (`.env`); es gibt keinen Schreibweg in der Anwendung und keine Rolle im Betrieb, die sie ändern kann. Einsicht: nur „konfiguriert ja/nein“ (Verwalterkonsole `/einrichten`, `/gesund`-Detail im Betreiber-Netz), nie ein Wert (WP-30) | – | A |
| `PUT /api/bestand` (Notruf, Tauschmeldung) | wer den Vorgang auslöst | der Server erzeugt die Mitteilungen und stellt sie nach dem Speichern selbst zu; Notruf nur an die gültigen, geprüften Empfänger des Notrufs, ohne Ersatzempfänger (Commit 4a); ein Versandfehler ändert den Vorgang nicht (Commit 4) | A |

## 3. Bewusst offen

| Punkt | bis |
|---|---|
| Trockenlauf für den Verwalter: Kalenderfeeds je Raum und Person (ohne Geheimnisse), mehrdeutige Altfeeds | eigener Schritt |
| Kalender-Feeds ohne Herkunft (vor WP-24): außer bei einer Sperre (Konto, Code) nur über die Person geprüft. Vorschlag (b): Stichtag — 60 Tage nach dem Ausrollen von WP-24 gilt ein Feed ohne Herkunft nicht mehr (404, Hinweis zum Neu-Einrichten in den Versionshinweisen); (c): bis dahin zählt der Trockenlauf (Datenschutzlauf, Vorschau) die Feeds ohne Herkunft je Raum, damit die Leitung weiß, wen sie ansprechen muss | Entscheidung bis 2026-12-01, Stichtag frühestens 60 Tage nach Produktions-Rollout WP-24 |
| Kalender-Feed: Passwortwechsel und Abmelden widerrufen den Feed nicht (ein Kalender meldet sich nicht neu an; Rückzug einzeln über `/kalender/loeschen`) | Produktentscheidung (offen) |
| Kalender-Feed: Posten (Dienste aus Gruppendiensten) stehen nicht im Feed (rechnet nur die Oberfläche) | Grenze, eigener Schritt |
| Kalender-Feed: jeder gültige Abruf liest den vollen Bestand (Bremse „lesen“ 300/min je Geheimnis) — eigene Art „feed“ (12–30/min) und Ergebnis-Zwischenspeicher je Raum/Stand | WP-47b |
| Ältere vollständige Push-Anmeldungen an Personen im Bestand (vor Commit 4 geschrieben): werden nicht mehr gelesen noch fremd ausgeliefert, bleiben aber bis zur nächsten Änderung der Person gespeichert | eigener Bereinigungsschritt |
| Alte Push-Schlüssel `push:<raum>:<person>` bei mehrdeutiger Kennung im Raum: nie benutzt, nicht gelöscht | Trockenlauf/Bereinigung für den Verwalter |
| Versandwarteschlange und mehrere Geräte je Person | bei Bedarf |
| Crash-Fenster beim Versand: Abbruch nach externem Versand und vor Statusabschluss — nach 15 Minuten erneuter Versand möglich | Restschuld, ohne Queue/Transaktion |
| Rückfall-Alarmierung, wenn ein Notruf keinen gültigen Empfänger hat (heute: keine Mitteilung) | Produktentscheidung |
| Altbestand von Dienstbuch, Übergaben und Tagesnotizen ohne `einheitId` einer Einheit zuordnen (heute nur für Planung/Leitung sichtbar) | eigener Schritt |
| Restrückschluss aus einzelnen Einsatzregeln (Sonntag nur mit Freigabe; über 8 h nur nach Absprache) auf das Merkmal (Commit S1, bewusst) | Schuld S |
| `/api/zugaenge-uebersicht` liefert den Zugangsnamen (meist der Personenname) — neutraler Anzeigename prüfen | Minimierung, bei Bedarf |
| Toter Code `zugangsUebersicht()` in der Oberfläche (liest Namen und E-Mail, ohne Aufrufer) | Aufräumen |
| Adressänderungen: der Betreiber sieht alte und neue Anmeldeadresse im Klartext (die Konsole zeigt sie) — Maskierung prüfen | Minimierung, bei Bedarf |
| `adressaenderungen` ganz oben: weder gelesen noch geschrieben von einer Oberfläche (Altfeld) | Aufräumen |
| Adressänderungen im Betrieb (Schreibweg der eigenen Anmeldeadresse) | eigener Schritt |
| Wortlaut „Alle Daten dieses Betriebs, jederzeit vollständig" in der Ansicht Datenmitnahme | UX-Text |
| Ein eigener HR-/DSGVO-Export für eine berechtigte Leitung, Trennung `/api/datenexport` / `/api/externes-backup` | eigener Schritt |
| Weg des Betreibers zu Sicherungsschlüsseln | bei Bedarf |
| Änderungsprotokoll `aenderungen` für den Betriebsrat (Legal-Revision 2026-11-07): nur noch die Standardfelder, die jeder Schreibweg setzt (Person, Tag, von/nach, Zeit, Vorlauf, Regelstand); frühere VOLL-Ausgabe mit beliebigen Zusatzfeldern entfällt. Test: `pruefungen/art9-katalog.test.js` | erledigt, hier dokumentiert |
| P2-12 Folgearbeit (Review #356 N2): Eine Krankmeldung per Speichern mit Tag ohne führende Nullen („2026-2-3") verwirft `krankAlsFaelle` (Form JJJJ-MM-TT) wie schon vorher still — 200, kein Fall. Das widerspricht dem Ziel „nie unbemerkt"; nicht geändert (Krankmeldungsweg RB-2/RB-3) | Folgearbeit |
| Schichtverantwortung sieht im eigenen Bereich über `planungsregeln` bei Mutterschutz die Kombination (keine Nacht, Sonntag nur mit Freigabe, über 8 h nur nach Absprache) und bei Wiedereingliederung von/bis der Stundengrenze; Planungs-Freitext `ausschreibungen[].hinweis` geht an alle Rollen; Art.-17-Löschung und Raum-/Mandantenlöschung prüfen keinen BewachV-Fristtyp (`docs/legal/TECHNISCHE-FOLGEAUFGABEN.md` T-18 bis T-20) | Betreiberentscheidung |
