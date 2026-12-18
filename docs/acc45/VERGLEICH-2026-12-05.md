# Oberflächenvergleich gegen die Basis vom 2026-09-30 (W159/W160, 2026-12-05)

Auftrag W159 (Koordinator): `npm run pruefung:vergleich` einmal vollständig gegen einen lokalen Entwicklungsserver
laufen lassen, mit synthetischen Daten. Die Abweichungen zur Basis werden je Ansicht aufgelistet und eingeordnet:
gewollt (mit WP- oder W-Nummer belegt) oder unerklärt. Die Basis wird nicht erneuert.

Auftrag W160: die drei unerklärten Abweichungen klären, 10 der 28 „nicht einzeln belegten“ Blöcke Zeile für Zeile
prüfen und den Laufaufbau so ändern, dass er selbst keine Unterschiede erzeugt. Der Basis-Vorschlag aus W159 ist
abgelehnt und bleibt lokal (Zweig `w159/basis-vorschlag`). Dieser Bericht gibt den Stand nach W160 wieder.

## Lauf (W160)

- Ort: nur lokal. `node server.mjs` auf Port 3571 mit Wegwerfablage (`CENTRIC_DATEN`, `CENTRIC_ZUSTAND` im
  Scratchpad), Vite auf Port 5571. Kein Zugriff auf Staging oder Produktion, alle Schalter aus.
- Daten: synthetisch. Demo-Bestand und Vergleichs-Seed (`pruefungen/testdaten.mjs`) unter fester Uhr
  2026-09-29 09:00 Berlin. Der Server lief mit derselben Uhr (`e2e/uhr-vorlauf.mjs`).
- Ergebnis: 177 Ansichten und Blätter geprüft, **137 mit Unterschieden**, Exit 1. Das ist das erwartete Rot, weil die
  Basis nicht erneuert wird. Dauer 358 s. In W159 waren es 181 geprüft und 141 mit Unterschieden.
  - Leitung: 46 Ansichten, 36 Blätter.
  - Betriebsrat: 46 Ansichten, 15 Blätter.
  - Telefon (Beschäftigte): 4 Ansichten, 12 Blätter. In W159 waren es 16. Die vier Oktobertage der Wochenansicht heißen
    jetzt „noch nicht veröffentlicht“ (Befund B2). Das Skript öffnet keine Knöpfe mit „veröffentlich“ (`BLATT_SPERRE`,
    Schutz vor Schreibzugriffen).
  - Betreiber: 11 Ansichten, 1 Blatt.
- Ein Zwischenlauf hatte drei Suchpalettenblätter der Leitung nicht geöffnet. Im Schlusslauf waren alle 36 wieder da;
  das war ein Zeitproblem des Laufs, nicht der Oberfläche.

### Laufaufbau (Commits „W159: pruefung:vergleich läuft wieder …“ und „W160: Laufaufbau …“)

Der Vergleich selbst und die Basis sind unverändert. Nur die Vorbereitung ist an den heutigen Server angepasst:

1. **Raum einrichten.** Ein leerer Raum wird nicht mehr vom ersten Kundenclient befüllt (ad04aed2). Der Betreiber legt
   ihn über „Demo-Bestand anlegen“ an. Alle Kundencodes entstehen vor der ersten Kundensitzung (Kundenraumschutz).
2. **Leitungscode an eine Person gebunden** (E-D1 / F-0, 227f633e): an die erste Leitung, Ines Sommer. Das ist ohne
   Folge für den Vergleich. Ines Sommer war schon in der Basis die Leitung der Sitzung, weil die Oberfläche bei einem
   Code ohne Person die erste Leitung nimmt. Die W159-Annahme, „Ines Sommer“ sei eine Folge des Laufs, war falsch.
3. **Planwechsel des Seeds über den erlaubten Weg (W160).** Seit WP-11 B2 (23e2bc7f) sperrt der Server Änderungen
   mit neuem sperrendem Regelbefund. Die Vorbereitung lässt dieselbe Fachprüfung des Servers vorab laufen
   (`fachpruefungUebermittlung`). Einen gesperrten Wechsel lässt sie stehen, `beispieleSaeen(m, { auslassen })`
   wechselt an seiner Stelle den nächsten Schlüssel. Anzahl und Art bleiben wie in der Basis: 3 geändert,
   2 gestrichen, 2 hinzugefügt. Gesendet wird nur, was angenommen wird. Es gibt also keine abgewiesenen Versuche,
   die beim Betreiber sonst als „mehrfach abgewiesene Herkunft“ auftauchten (Zwischenlauf). Weist der Server dennoch
   ab, bricht die Vorbereitung ab.
   - Der Planwechsel der Basis an Kevin Schäfer (N am 31.08., F am 01.09., Ruhezeit −1,3 h) ist heute nicht mehr
     speicherbar. Der Befund „Ruhezeit unterschritten — Schäfer“ fehlt deshalb zu Recht (WP-11 B2).
   - Die Ersatzwechsel sind selbst eine Folge des Aufbaus. Ursache ist WP-11 B2. Das Auslassen verschiebt beide
     Ausschnitte der sortierten Liste (`testdaten.mjs:100-101`, `belegt.slice(0, 3)` und `slice(3, 5)`). Nachgerechnet
     mit derselben Vorprüfung auf dem Demobestand (Uhr 29.09.2026) gibt es zwei Sperren (Schäfer 01.09. und 03.09.).
     Ausgelassen werden 3 Schlüssel, nämlich Schäfer am 01., 02. und 03.09.
     - Geändert: Stein 01.–03.09. (S→N), statt Schäfer 01.–03.09. (N→F).
     - Gestrichen: Stein 04.09. und Gruber 03.09., statt Schäfer 03.09. und Stein 02.09.
     - Hinzugefügt: wie in der Basis (Frank und Hoffmann am 30.09.).

     Gegenüber der Basis stehen damit 7 Schlüssel anders:
     - Schäfer 01.–03.09. bleiben wie geplant.
     - Stein 02.09. ist N statt gestrichen.
     - Stein 03.09. und 04.09. sowie Gruber 03.09. sind neu.
     - Stein 01.09. ist unverändert.

     Diese Schlüssel erklären die abweichenden Zahlen bei Schäfer, Stein und Gruber, siehe „Durch den Aufbau
     verursacht“.
4. **Paket „pflege“ über den erlaubten Weg (W160).** Das Paket steht in Zustand 3 und ist seit G9 (097f9778,
   WP-19.0b) nur im Pilotbetrieb zubuchbar; ohne Pilot verwirft der Server es stillschweigend. `paketeSaeen(m)` setzt
   als Betreiber Pilot und Paket. Damit ist „Übergabe“ wieder erreichbar. Die Pilottexte in „Pakete“ und in den
   Mandantendetails des Betreibers sind die heutige Darstellung des einzigen zulässigen Zustands. Eine Abrechnungs-
   grundlage nimmt der Server nur für Zustand 5 an (`grundlageErfassen`).
5. **Masken (W160).** Der Raumname (`vergleich-<Zeit>`) und die gekürzten Kontokennungen in „Demozugänge“ ändern sich
   je Lauf. Sie werden wie Zeitstempel maskiert (`<RAUM>`, `Kennung <KENNUNG>`), die Wörter darum bleiben im
   Vergleich. Die Masken stehen in `pruefungen/vergleich-quelltext.mjs` und werden ohne Browser geprüft.

**Durch den Aufbau verursacht (W161 präzisiert, Ursache WP-11 B2).** Kein Block ist allein durch den Aufbau
verschieden. Ein Teil der Unterschiede in 6 Blöcken entsteht aber durch den Aufbau. Grund sind die Ersatzwechsel aus
Punkt 3. Ihre Einordnung bleibt, weil in jedem dieser Blöcke weitere, belegte Unterschiede stehen. Die Blöcke:
- Leitung „belastung“ und Betriebsrat „belastung“ (je 1 Block): Die Zahlen bei Schäfer, Stein und Gruber stammen aus
  den Ersatzwechseln.
- Leitung „pruef“ und Betriebsrat „pruef“ (je 1 Block): Der Ruhezeitbefund an Schäfer fehlt, weil der Wechsel der
  Basis nicht gespeichert werden kann.
- Leitung „abrechnung“ und Leitung „dienste“ (je 1 Block): Die Monatswerte von Schäfer, Stein und Gruber stammen aus den
  Ersatzwechseln.

Die Zählung „durch Aufbau 0“ aus W160 war damit zu knapp. Richtig ist: 0 Blöcke allein durch den Aufbau und 6 Blöcke
mit einem Anteil durch den Aufbau. Die übrigen W159-Folgen bleiben, wie sie geklärt wurden:
- „Ines Sommer“ war keine Folge des Aufbaus (Punkt 2).
- „Übergabe“ ist erreichbar und gewollt (Punkt 4).

Belegt durch `pruefungen/w160-vergleich-aufbau.test.js` (6 Tests, mit Mutante „ohne Pilot“).

## Einordnung (137 Blöcke)

| Einordnung | Blöcke | Bedeutung |
|---|---|---|
| gewollt | 79 | Markante Texte gehen auf einen Commit seit der Basis zurück (`git log -S`, Verschiebe-Commits WP-39 nicht als Beleg gezählt), oder Zugriff bzw. Ansicht ist mit WP/W belegt; dazu die 10 Stichproben und die geklärten Befunde |
| Daten/Zahlen | 37 | Nur Zahlen, Daten oder Kürzel verschieden; Folge geänderter Regeln und Rechenwege (z. B. JArbSchG-Prüfung d8fcf352, „Warnen statt sperren“ E-19 e913e979, Regelregister 47beb292, Ersatzplanwechsel WP-11 B2), nicht einzeln belegt |
| nicht einzeln belegt | 18 | Zusammengesetzte Texte (Initialen/Avatare vor Namen, Zeitformate). Die Stichprobe (10 von 28) fand ausschließlich Darstellung, Daten und einen Befund, siehe unten |
| Basislücke | 1 | Betreiber „Demozugänge“, siehe unten |
| Befund B1 (offen) | 1 | Betriebsrat, Personaleinsatz leer |
| gewollt + Befund B2 (behoben) | 1 | Telefon „Mein Plan“, Entwurfstage als „frei“ |
| Lauf | 0 | — |
| unerklärt | 0 | — |

**Gewollt und eindeutig belegt** sind vor allem diese Gruppen:
- **Betriebsrat.** Acht Ansichten sind nicht mehr erreichbar: Übergabe, Belastbarkeit, Dienstbuch, Lenkzeiten,
  Betriebsmittel, Leistungsnachweis, Sondereinsätze, Verteilung (WP-27 914e9f0b, P1 348096c3, `plan.edit.unit`).
  Die Prüfung zeigt ihm nur noch Aggregate (WP-27, Ist-Zeiten E1 07fd6b35).
- **Neue Ansichten:**
  - `brauswertung` (WP-27);
  - `brmodule` (W7 4973f9de);
  - `module` (W3 b1746c92);
  - Betreiber `zweifaktor` (WP-32 dde2b796).
- **Seitenkopf ohne Rubrik.** „PERSONAL“, „PLANUNG“ und „BETREIBER“ fehlen über den Titeln (W3 79c30358).
- **Prüfung:**
  - neue Befunde „JArbSchG (Geburtsdatum)“ (d8fcf352);
  - Sachkunde „warnt“ statt „sperrt“ (E-19 e913e979);
  - Regelkennungen wie AZ-PAUSE-01 (47beb292).
- **Designumsetzung W3/W4/W8/W103/W155–W157 2026-12-03 bis 05.** Dazu gehören Ablauf, Lagebild, Jahresansicht,
  Belastbarkeit, Untergrenzen, Bereitschaft, Notrufe, Nachweise, Übergabe, Handbuch und die Telefonwoche.

## Die drei W159-Befunde (geklärt)

1. **Betriebsrat, Zähler „Prüfung: 654“: gewollt, kein Rückschritt.**
   - Was der Zähler zählt: die kritischen Befunde der nächsten 14 Tage, die die Sitzung sehen darf
     (`App.jsx`, `befundeFuer`). In der Basis waren alle 654 „Ruhepause zu kurz“; die Leitung hatte dieselbe Zahl.
   - Warum sie für den Betriebsrat fehlt: Diese Befunde entstehen aus Ist-Zeiten. Ist-Zeiten bekommt jede Rolle nur
     für die eigene Person, und der Plan wird nie als Ersatz geprüft (ec769737, 2026-10-22; 07fd6b35 E1,
     2026-10-30; `engine/befunde.mjs`: Befund „istdaten“).
   - Nachgemessen auf dem gespeicherten Lauf:
     - Leitung: 622 kritische Befunde, alle `pause`;
     - Betriebsrat: 0 kritische, 153 Befunde insgesamt, darunter der Hinweis „nicht bewertbar“.
   - Wo der Betriebsrat heute eine Prüfungszahl sieht:
     - In der Prüfung: „0 Verstöße · 2 Hinweise“, mit dem Satz „Ist-Arbeitszeit für diese Rolle nicht
       personenbezogen verfügbar“.
     - In der BR-Auswertung (WP-27): Ist-Stunden als Summen je Monat und Gruppe, ab fünf Personen. Eine Zahl der
       Pausenverstöße steht dort nicht.
   - Ob der Betriebsrat Pausenverstöße wenigstens als Summe sehen soll, ist eine fachliche Frage und keine Abweichung.
2. **Telefon, Anliegen „08.10. · Nachtdienst“: gewollt, Darstellung bei Planfreigabe.** Der Oktober ist im
   Beispielbetrieb nicht freigegeben. Entwürfe gehen seit WP-23 (4af22765, 6baeeca5, 2026-11-03) nicht an Beschäftigte.
   In der Sicht der Beschäftigten liefert `personTag` für Ahrens am 08.10. `quelle: "entwurf"` ohne Dienst (geprüft
   auf dem gespeicherten Lauf); die Leitung sieht „N“. Am Plantausch des Seeds liegt es nicht, der betrifft nur den
   September.
3. **Betreiber „Demozugänge“: Basislücke, keine Oberflächenänderung.**
   - Ansicht, Navigationseintrag und Kontenliste gibt es unverändert seit de557a3f und 736e4e42 (2026-09-14).
   - Das Skript der Basis las `NAV_BETREIBER` samt „demos“. Jede Basisfassung (0d0ef202 bis 35b82262) hat trotzdem
     keinen Eintrag, nicht einmal „nicht erreichbar“, den das Skript sonst schreibt.
   - Warum die Ansicht damals fehlte, lässt sich ohne einen Lauf des alten Stands nicht mehr zeigen.
   - Ihr Inhalt war laufabhängig (Raumname, Kontokennungen). Das ist jetzt maskiert.

## Stichprobe: 10 der 28 „nicht einzeln belegten“ Blöcke, Zeile für Zeile

Die 10 Blöcke wurden zufällig gezogen (Saat 160). Jede −/+-Zeile wurde einem Gegenstück zugeordnet: Namen in
Vorname-Nachname-Folge, Initialen, Zahlen getrennt. Was ohne Gegenstück blieb, wurde einzeln gelesen.

| Block | Zeilen | Ergebnis |
|---|---|---|
| betriebsrat aushang | 6 | „aushängen bis“ → „bis“ (W4 85c23284), Rubrik weg (W3 79c30358), Kategorie „Info“; Ines Sommer schon in der Basis |
| betriebsrat belastung | 399 | wie Leitung |
| betriebsrat einsatz | 58 | **Befund B1**: alle 16 Personenzeilen fehlen |
| betriebsrat handbuch | 102 | Kacheln/Liste (W8 acfe7e40), neue Kapitel (IMP-10 d77b48dc u. a.); die Abschnittsliste des offenen Kapitels entfällt in der Kachelansicht |
| leitung belastung | 406 | 191 Zeilenpaare: Name vorn, „Serie n“, Punktwert 0–100 (W4 b5d9afd9); abweichende Zahlen nur bei Schäfer, Stein, Gruber (Ersatzplanwechsel, WP-11 B2) |
| leitung einsatz | 636 | dieselben 16 Personen, 302 Zeilenpaare; Knopfname „Name Funktion · Rolle“ statt „Name öffnen“ (WP-40 P2-11 a98e7d98) |
| leitung offene | 23 | Darstellung W4 85c23284; „25 → 0 kämen infrage“: jede freie Person trägt den Hinweis „Geburtsdatum fehlt“ (JArbSchG d8fcf352), Hinweise zählen seit E-19 nicht als „ohne Hinweis“ (nachgezählt: 27 mit Hinweis, 46 eingeteilt, 13 Ruhezeit) |
| leitung quals | 8 | „Bedarf je Dienst“, „gedeckt“ (W3 30158607) |
| leitung meine›Wunschdienste | 75 | Tag für Tag dieselben Dienste; Tagesnamen „, im Plan …“ (W4 85c23284), Monat blättern (W103 f402c35d) |
| mitarbeiter plan | 86 | Wochenansicht (W8 acfe7e40); **Befund B2**: Oktobertage als „frei“ |

Hinweis zu „0 kämen infrage“: Im Beispielbetrieb fehlen alle Geburtsdaten. Dann wird niemand „ohne Hinweis“
benachrichtigt, wenn eine Schicht ausgeschrieben ist. Das folgt aus den Regeln (fail-closed). Betriebe ohne
Geburtsdaten sollten es aber wissen.

## Neue Befunde aus der Stichprobe

- **B1 (offen, nicht behoben): Betriebsrat, Personaleinsatz leer.**
  - Ein Betriebsratscode darf ohne Person ausgestellt werden. Die Oberfläche nimmt dann die erste aktive Person der
    Rolle.
  - Der Server kennt sie nicht als „ich“ und liefert sie nur mit den Planfeldern, also ohne `bereich`
    (Positivliste 01734869, 2026-10-18).
  - `einsatzplan.jsx` wählt die Einheit über `sitz.person.bereich` und findet keine. Monatsplan und Personal zeigen
    dieselben Namen weiterhin.
  - Nicht behoben, weil offen ist, was der Betriebsrat im Personaleinsatz sehen soll (eigene Einheit, alle, keine).
    Das ist eine Entscheidung, keine kleine Korrektur.
  - Festgehalten in `pruefungen/w160-befund-br-personaleinsatz.test.js`:
    - Gegenprobe mit personengebundenem Code: grün.
    - Befund als `it.fails`: wird rot, sobald sich das Verhalten ändert.
- **B2 (behoben): Telefon „Mein Plan“, Entwurfstage als „frei“.**
  - WP-23 sagt für Entwurfstage „noch nicht veröffentlicht“ (Meine Schichten, Heute).
  - Die Wochenansicht aus W8 (acfe7e40, `PlanWoche`) zeigte „frei“, auch an Tagen mit Dienst im Entwurf.
  - Fix in `src/komponenten/uebersichten-3.jsx`, derselbe Text wie `meineschichten.jsx`; Rot-Test
    `pruefungen/w160-befund-telefon-entwurf.test.js`.
  - Offen bleibt die Monatsansicht des Telefons (`mobil.jsx`): Ihr Zugänglichkeitsname sagt an Entwurfstagen ebenfalls
    „frei“. `mobil.jsx` ist byte-genau gepinnt (`v4-3b-telefonschale`). Eine Änderung braucht einen begründeten
    Nachtrag und ist hier nicht gemacht.

## Basis

Die Basis vom 2026-09-30 bleibt. Der Vorschlag aus W159 (`w159/basis-vorschlag`, lokal) ist abgelehnt. Wird sie später
erneuert, dann aus einem Lauf mit diesem Aufbau. B1 sollte vorher entschieden sein.

## Tabelle je Rolle und Ansicht/Blatt

Die Spalte „−/+/~“ zählt fehlende, neue und in der Zahl geänderte Einträge (Text, Knöpfe, Felder, Tabellenköpfe). Das
vollständige Protokoll des Laufs ist nicht versioniert. Es lässt sich mit `--vergleiche` aus dem Stand erneut
erzeugen.

| Rolle | Art | Ansicht/Blatt | −/+/~ | Einordnung | Beleg |
|---|---|---|---|---|---|
| leitung | Ansicht | ablauf | −10 / +10 / ~0 | gewollt | 4abbb774 2026-12-03 Designumsetzung 01 Ablauf, 06 Lagebild, 10 Jahresansicht (Säulen), 40  |
| leitung | Ansicht | abrechnung | −41 / +27 / ~11 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): September 2026 · Was die Lohnstelle braucht — und  / Zuschlagswert in Stunden · 86 Personen |
| leitung | Ansicht | antraege | −8 / +11 / ~2 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): MA Ahrens, Mehmet Schichtgruppe 1 Tausch · 08.10.  / NS Stein, Nils Springerpool Tausch · 30.09. „Arztt |
| leitung | Ansicht | aushang | −4 / +9 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Aushang „Neuer Ablauf bei der Schlüsselübergabe“ a / Ines Sommer · 10.9.2026, 09:00:00 · bis 20.09.2026 |
| leitung | Ansicht | belastbarkeit | −19 / +27 / ~23 | gewollt | db8f8616 2026-12-03 Designumsetzung 29 Prüfung, 30 Untergrenzen, 11 Bereitschaft, 12 Selbs; eaacd442 2026-12-03 Abnahme: 33 Krankheitswelle dunkel und Reserveband, 30/31 nach Verglei |
| leitung | Ansicht | belastung | −197 / +209 / ~0 | gewollt | Namen „Vorname Nachname“, „Serie n“, Punktwert 0–100 W4 b5d9afd9; Zahlen von Schäfer, Stein, Gruber: Planwechsel ersetzt (WP-11 B2) |
| leitung | Ansicht | bereitschaft | −22 / +61 / ~1 | gewollt | db8f8616 2026-12-03 Designumsetzung 29 Prüfung, 30 Untergrenzen, 11 Bereitschaft, 12 Selbs |
| leitung | Ansicht | betrieb | −5 / +144 / ~11 | gewollt | 400ef1da 2026-11-03 Oberfläche: Review-Auflagen A2, A4, L1, L6 und Schalter „Stempeln ohne; 8821c9d1 2026-11-02 Nachprüfung WP-11: § 14 Abs. 2 JArbSchG (ab 16 bis 23 Uhr), verwendete; 37acc8f0 2026-10-30 feat: Geo V1 — Standortprüfung beim Stempeln mit Schalter, Genauigkeit |
| leitung | Ansicht | boerse | −7 / +10 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): eingestellt 28.9.2026, 09:15:00 / eingestellt 28.9.2026, 09:15:00 · 2 Meldungen |
| leitung | Ansicht | brauswertung | −0 / +1 / ~0 | gewollt | neue Ansicht WP-27 914e9f0b |
| leitung | Ansicht | brmodule | −0 / +1 / ~0 | gewollt | neue Ansicht W7 4973f9de |
| leitung | Ansicht | buch | −4 / +13 / ~2 | gewollt | 074cb32a 2026-12-04 W105: 19 einzeiliger Untertitel und Kartenhöhe, axe-Befunde in 19 und  |
| leitung | Ansicht | datenschutz | −14 / +28 / ~0 | gewollt | 18a73041 2026-12-04 W70 Designabnahme 41 Datenschutz und 42 Rechtliches: Abweichung -> ger; 49fb8776 2026-12-03 W9-Lohn 1: Lohnunterlagen als eigene Aufbewahrungsklasse, fail-safe bi |
| leitung | Ansicht | dienste | −3 / +23 / ~3 | gewollt | 4a208ab4 2026-12-03 E-15 Schritt 4: Bereichsumschalter auf der Startseite, Kacheln je Einh; 1049a914 2026-12-03 Kopfknopf als dunkle Pille, Verwaltung 36/38/41/42 nach Referenz (W4) |
| leitung | Ansicht | einarbeitung | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Ansicht | einsatz | −318 / +318 / ~0 | gewollt | dieselben 16 Personen; Knopfnamen „Name Funktion · Rolle“ statt „Name öffnen“ WP-40 P2-11 a98e7d98 |
| leitung | Ansicht | einstellungen | −5 / +157 / ~0 | gewollt | f38ce415 2026-11-10 WP-I4: Interne Vorgaben - Verwaltung (Block K); fafb0bdb 2026-12-01 KI-Steuerung: Bedienweg fuer die Voraussetzungen des Planers in den Ei; 616fe28d 2026-11-04 V4 Phase 2: Palette der Anwendung aus den Tokens, Themenwahl in App un |
| leitung | Ansicht | folge | −4 / +7 / ~0 | gewollt | 8800968d 2026-11-09 WP-I2: Live-Prüfung im Schichtfolge-Editor; 3d5435f8 2026-12-03 Abgleich Block 3: 14 Schichtfolge, 03 Hilfe, 06 Lagebild; 02 und 08 bl |
| leitung | Ansicht | handbuch | −55 / +47 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): 10 Minuten 12. Import von Personal- und Schichtdat / 20 bis 60 Minuten 3. Schritt 2 — Personal anlegen  |
| leitung | Ansicht | hilfe | −8 / +21 / ~0 | gewollt | acfe7e40 2026-12-03 Designumsetzung 02 Handbuch, 03 Hilfe, 07 Zeitachse (Woche waagerecht) |
| leitung | Ansicht | jahr | −63 / +88 / ~0 | gewollt | 4abbb774 2026-12-03 Designumsetzung 01 Ablauf, 06 Lagebild, 10 Jahresansicht (Säulen), 40  |
| leitung | Ansicht | kompetenzen | −3 / +10 / ~0 | gewollt | d25f35da 2026-12-03 Team, Tausch, Belastung: Kartenaufbau nach Referenz 18, 22, 25, 27, 28 |
| leitung | Ansicht | lage | −38 / +48 / ~1 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): PF Objektwache Tag 06:00–16:00 vollständig 4/4 bes / N Nachtdienst 21:30–07:15 vollständig 16/6 besetzt |
| leitung | Ansicht | lenkzeiten | −2 / +22 / ~0 | gewollt | eaacd442 2026-12-03 Abnahme: 33 Krankheitswelle dunkel und Reserveband, 30/31 nach Verglei |
| leitung | Ansicht | mitnahme | −14 / +16 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Wenn du dein Passwort änderst oder die Sicherheit  / Der Dienstplan: Ausgeschrieben Tag für Tag. In CEN |
| leitung | Ansicht | mittel | −4 / +11 / ~0 | gewollt | d25f35da 2026-12-03 Team, Tausch, Belastung: Kartenaufbau nach Referenz 18, 22, 25, 27, 28 |
| leitung | Ansicht | module | −0 / +1 / ~0 | gewollt | neue Ansicht W3 b1746c92 |
| leitung | Ansicht | nachweis | −3 / +6 / ~0 | gewollt | b5d9afd9 2026-12-03 Designabnahme 24–46 (lokal, Live-Codestand e10d5804): Verteilung, Bela |
| leitung | Ansicht | nachweise | −1 / +50 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Ansicht | notrufe | −7 / +3 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Lars Yildiz · Nachtdienst · Leitstelle · „Person i / Mehmet Baumann · Nachtdienst · Leitstelle · „Sturz |
| leitung | Ansicht | offene | −12 / +10 / ~1 | gewollt | Darstellung W4 85c23284; „0 kämen infrage“: jede freie Person trägt den Hinweis „Geburtsdatum fehlt“ (JArbSchG d8fcf352), Hinweise zählen seit E-19 e913e979 nicht als „ohne Hinweis“ |
| leitung | Ansicht | personal | −87 / +282 / ~8 | gewollt | be8aeda4 2026-11-09 WP-18: Einladungen — Leitung lädt Person ein, persönlicher Zugangscode; dbc39e5a 2026-12-03 E-16 Oberfläche: Faktorcode in der Einladungsmaske, Gerätewechsel am K |
| leitung | Ansicht | plan | −8 / +338 / ~8 | gewollt | d788ad76 2026-11-28 WP-I7 Stufe 3: Planvorschlag übernehmen und zurücknehmen in der Oberfl; d7f5d2d7 2026-11-30 Verbessern: Oberflaeche (Aktionen, Liste der Ruecknahmen, Komponente),; af1ed4e2 2026-11-28 WP-I7 Teil 6, Planer-Oberfläche Stufe 1: Planer-Schalter, Betriebsmodu |
| leitung | Ansicht | planstand | −21 / +24 / ~0 | gewollt | 1e7c6381 2026-12-03 Betrieb nach Referenz 37, Planstand-Titel mit Monatsknopf nach Referen |
| leitung | Ansicht | pruef | −1183 / +1393 / ~7 | gewollt | d8fcf352 2026-10-22 Fehlendes Geburtsdatum in der Jugendschutzprüfung ist nicht bewertbar,; 47beb292 2026-10-22 Regelregister, Regelbaukasten, Beschäftigungsmodelle, weitere Abwesenh · Ruhezeitbefund Schäfer: der Planwechsel der Basis ist seit WP-11 B2 (23e2bc7f) gesperrt und ersetzt |
| leitung | Ansicht | quals | −5 / +3 / ~0 | gewollt | „Bedarf je Dienst“, „gedeckt“ W3 30158607; Rubrik weg W3 79c30358 |
| leitung | Ansicht | rechtliches | −33 / +40 / ~0 | gewollt | 8a4686b7 2026-11-07 Rechtstexte: Entwurfshinweis auch bei [ZU_KLAEREN] und Status ENTWURF  |
| leitung | Ansicht | selbstplan | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Ansicht | sonder | −4 / +23 / ~1 | gewollt | 2b877b98 2026-12-03 Funktionen ohne Schalter: D15 Befund 2 (Korrekturformular), D14 Ansich; 408e5ce9 2026-12-03 W2: Folgepunkte zu 3/4 (Team-Auslastung, Ausgleichszeitraum, setzeEint |
| leitung | Ansicht | start | −38 / +108 / ~10 | gewollt | 79c30358 2026-12-03 Rahmen nach Referenz: Seitenkopf ohne Rubrik, Rückgängig/Ansicht im Ko |
| leitung | Ansicht | uebergabe | −16 / +42 / ~17 | gewollt | jetzt erreichbar (Paket „pflege“ im Pilot, W160); Rückblick 7 statt 3 Tage W3 30158607; Einheit und Beschriftung D14 35f776b9 (W8) |
| leitung | Ansicht | untergrenzen | −5 / +4 / ~0 | gewollt | eaacd442 2026-12-03 Abnahme: 33 Krankheitswelle dunkel und Reserveband, 30/31 nach Verglei |
| leitung | Ansicht | verteilung | −177 / +41 / ~0 | gewollt | d25f35da 2026-12-03 Team, Tausch, Belastung: Kartenaufbau nach Referenz 18, 22, 25, 27, 28; 5f9cfb70 2026-11-29 Zeitumstellung im Messfixture, feste Uhr Z1–Z4, SV-Verteilung ohne Wer; 7babdbeb 2026-12-03 Lokale Designabnahme 00–23, Intelligence nur eigene Einheit, Telefon 4 |
| leitung | Ansicht | wuensche | −38 / +46 / ~0 | gewollt | 074cb32a 2026-12-04 W105: 19 einzeiliger Untertitel und Kartenhöhe, axe-Befunde in 19 und ; f402c35d 2026-12-04 W103: Datum und Monat als Pille im Seitenkopf (Referenzen 04, 19, 21) |
| leitung | Ansicht | zeitachse | −94 / +71 / ~0 | gewollt | acfe7e40 2026-12-03 Designumsetzung 02 Handbuch, 03 Hilfe, 07 Zeitachse (Woche waagerecht) |
| leitung | Blatt | dienste›Bearbeiten | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | dienste›Dienstart anlegen | −1 / +7 / ~0 | gewollt | 4fde0f35 2026-11-13 Abnahme V4 A-4: fehlende Mindestbesetzung ist bei neuen Dienstarten 42; eb8ff323 2026-11-03 WP-20: Einsatzorte je Dienst, Geo-Modi, Aussendienst — Server, Oberfla |
| leitung | Blatt | dienste›Frühdienst bearbeiten | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | dienste›Nachtdienst bearbeiten | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | dienste›Objektwache Tag bearbeiten | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | dienste›Rufbereitschaft bearbeiten | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | dienste›Spätdienst bearbeiten | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | kompetenzen›Kompetenz der Art Anlage anlegen | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | kompetenzen›Kompetenz der Art Gerät anlegen | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | kompetenzen›Kompetenz der Art Tätigkeit anlegen | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | meine›Wunschdienste | −35 / +40 / ~0 | gewollt | Tag für Tag dieselben Dienste; Namen der Tage „, im Plan …“ W4 85c23284; Monat blättern W103 f402c35d |
| leitung | Blatt | personal›Importieren | −0 / +4 / ~0 | gewollt | e0ffa6fa 2026-11-30 A2 Import-Schichtzyklus: Prüfung mit Zeitraum im Faden, Plan und Übern; 5d020d7e 2026-11-09 IMP-4: Personalimport Vorschau und Dublettenwahl (Oberflaeche gegen IM |
| leitung | Blatt | personal›Person hinzufügen | −0 / +4 / ~0 | gewollt | 8a4db410 2026-11-09 IMP-1: Auflagen aus dem Datenreview PR #130 |
| leitung | Blatt | sonder›Ersten Einsatz anlegen | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | start›Daten importieren Personal aus einer Datei | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | start›Krank melden Krankmeldung erfassen | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | suche›Person | −0 / +32 / ~0 | gewollt | 47beb292 2026-10-22 Regelregister, Regelbaukasten, Beschäftigungsmodelle, weitere Abwesenh |
| leitung | Blatt | suche›Planungsassistent | −0 / +3 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Für 1 Monat des Zeitraums liegt schon ein freigege / Es sind keine internen Vorgaben hinterlegt. |
| leitung | Blatt | wuensche›Oktober | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Ansicht | ablauf | −14 / +19 / ~4 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Beschäftigte stempeln ein, bestätigen Zeiten, stel / Dienst tun, Zeiten bestätigen, Lücken schließen |
| betriebsrat | Ansicht | aushang | −3 / +3 / ~0 | gewollt | „aushängen bis“ → „bis“ W4 85c23284; Rubrik weg W3 79c30358; Ines Sommer stand schon in der Basis |
| betriebsrat | Ansicht | belastbarkeit | −1 / +0 / ~0 | gewollt | plan.edit.unit, Betriebsrat ohne vollständigen Betrieb (navigation.js); WP-27 914e9f0b |
| betriebsrat | Ansicht | belastung | −197 / +202 / ~0 | gewollt | wie Leitung: W4 b5d9afd9; Zahlen der ersetzten Planwechsel (WP-11 B2) |
| betriebsrat | Ansicht | bereitschaft | −22 / +54 / ~1 | gewollt | db8f8616 2026-12-03 Designumsetzung 29 Prüfung, 30 Untergrenzen, 11 Bereitschaft, 12 Selbs |
| betriebsrat | Ansicht | brauswertung | −0 / +1 / ~0 | gewollt | neue Ansicht WP-27 914e9f0b |
| betriebsrat | Ansicht | brmodule | −0 / +1 / ~0 | gewollt | neue Ansicht W7 4973f9de |
| betriebsrat | Ansicht | buch | −1 / +0 / ~0 | gewollt | plan.edit.unit (33e1cc1d, 2026-10-18); Betriebsrat ohne vollständigen Betrieb |
| betriebsrat | Ansicht | einarbeitung | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Ansicht | einsatz | −58 / +0 / ~0 | Befund B1 (offen) | Tabelle leer: BR-Code ohne Person, Server liefert die Sitzungsperson ohne `bereich` (01734869); Gegenprobe personengebunden zeigt die Einheit. pruefungen/w160-befund-br-personaleinsatz.test.js (it.fails) |
| betriebsrat | Ansicht | einstellungen | −4 / +78 / ~0 | gewollt | 5bc35063 2026-12-03 R15/A-6: Pausierung der Intelligence bei der Leitung verlangen (WP-I16; 616fe28d 2026-11-04 V4 Phase 2: Palette der Anwendung aus den Tokens, Themenwahl in App un; 2b877b98 2026-12-03 Funktionen ohne Schalter: D15 Befund 2 (Korrekturformular), D14 Ansich |
| betriebsrat | Ansicht | handbuch | −55 / +47 / ~0 | gewollt | Kacheln/Liste W8 acfe7e40; Kapitel Import IMP-10 d77b48dc, Branchenmodule; Abschnittsliste des offenen Kapitels entfällt in der Kachelansicht |
| betriebsrat | Ansicht | hilfe | −8 / +21 / ~0 | gewollt | acfe7e40 2026-12-03 Designumsetzung 02 Handbuch, 03 Hilfe, 07 Zeitachse (Woche waagerecht) |
| betriebsrat | Ansicht | jahr | −63 / +5 / ~0 | gewollt | 4abbb774 2026-12-03 Designumsetzung 01 Ablauf, 06 Lagebild, 10 Jahresansicht (Säulen), 40  |
| betriebsrat | Ansicht | kompetenzen | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Ansicht | lage | −68 / +28 / ~1 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): PF Objektwache Tag 06:00–16:00 vollständig 4/4 bes / N Nachtdienst 21:30–07:15 vollständig 16/6 besetzt |
| betriebsrat | Ansicht | lenkzeiten | −1 / +0 / ~0 | gewollt | OHNE_BR — WP-27 914e9f0b |
| betriebsrat | Ansicht | meine | −20 / +4 / ~0 | gewollt | 07fd6b35 2026-10-30 security: Stempel und Ist-Zeiten nur für die eigene Person, keine Plan |
| betriebsrat | Ansicht | mittel | −1 / +0 / ~0 | gewollt | OHNE_BR — WP-27 914e9f0b |
| betriebsrat | Ansicht | module | −0 / +1 / ~0 | gewollt | neue Ansicht W3 b1746c92 |
| betriebsrat | Ansicht | nachweis | −1 / +0 / ~0 | gewollt | OHNE_BR — WP-27 914e9f0b (ohne Übergaben wäre der Nachweis falsch) |
| betriebsrat | Ansicht | nachweise | −1 / +50 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Ansicht | notrufe | −30 / +2 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Beschäftigte im Alleindienst können über die Telef / Person im Haus ohne Berechtigung, bitte Verstärkun |
| betriebsrat | Ansicht | offene | −22 / +7 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Frühdienst · Fr, 2. Oktober 2026 / AUSGESCHRIEBEN · 2 |
| betriebsrat | Ansicht | personal | −87 / +181 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): IS Sommer, Ines Personaldisposition / HH Hoffmann, Hakan Auszubildende |
| betriebsrat | Ansicht | plan | −8 / +284 / ~8 | gewollt | ae50ba5a 2026-12-03 Monatsplan nach Referenz 08: Kennzahlen über dem Plan, Aktionsleiste m; db8f8616 2026-12-03 Designumsetzung 29 Prüfung, 30 Untergrenzen, 11 Bereitschaft, 12 Selbs |
| betriebsrat | Ansicht | planstand | −21 / +24 / ~0 | gewollt | 1e7c6381 2026-12-03 Betrieb nach Referenz 37, Planstand-Titel mit Monatsknopf nach Referen |
| betriebsrat | Ansicht | pruef | −1290 / +82 / ~6 | gewollt | 07fd6b35 2026-10-30 security: Stempel und Ist-Zeiten nur für die eigene Person, keine Plan; a77b14b3 2026-11-02 WP-22: Fachprüfungen auf dem Server (Qualifikation, Ruhezeit, Tagesgre; 47beb292 2026-10-22 Regelregister, Regelbaukasten, Beschäftigungsmodelle, weitere Abwesenh · Ruhezeitbefund Schäfer: der Planwechsel der Basis ist seit WP-11 B2 (23e2bc7f) gesperrt und ersetzt |
| betriebsrat | Ansicht | quals | −5 / +3 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): 82 Personen · Bedarf je Dienst 5 / 28 Personen · Bedarf je Dienst 1 |
| betriebsrat | Ansicht | rechtliches | −33 / +40 / ~0 | gewollt | 8a4686b7 2026-11-07 Rechtstexte: Entwurfshinweis auch bei [ZU_KLAEREN] und Status ENTWURF  |
| betriebsrat | Ansicht | sonder | −1 / +0 / ~0 | gewollt | OHNE_BR — WP-27 914e9f0b |
| betriebsrat | Ansicht | start | −45 / +100 / ~11 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Di, 29. September 2026 · 2 Dinge stehen heute an — / Di, 29. September 2026 · Nordwacht Sicherheitsdien |
| betriebsrat | Ansicht | uebergabe | −1 / +0 / ~0 | gewollt | Übergabe nur mit plan.edit.unit; Betriebsrat ohne vollständigen Betrieb (sicht.mjs, navigation.js); WP-27 914e9f0b |
| betriebsrat | Ansicht | untergrenzen | −5 / +4 / ~0 | gewollt | eaacd442 2026-12-03 Abnahme: 33 Krankheitswelle dunkel und Reserveband, 30/31 nach Verglei |
| betriebsrat | Ansicht | verteilung | −1 / +0 / ~0 | gewollt | OHNE_BR_KUNDE — P1 Kleingruppenschutz 348096c3 |
| betriebsrat | Ansicht | wuensche | −36 / +45 / ~0 | gewollt | 074cb32a 2026-12-04 W105: 19 einzeiliger Untertitel und Kartenhöhe, axe-Befunde in 19 und ; f402c35d 2026-12-04 W103: Datum und Monat als Pille im Seitenkopf (Referenzen 04, 19, 21) |
| betriebsrat | Ansicht | zeitachse | −94 / +71 / ~0 | gewollt | acfe7e40 2026-12-03 Designumsetzung 02 Handbuch, 03 Hilfe, 07 Zeitachse (Woche waagerecht) |
| betriebsrat | Blatt | einstellungen›Tour beim Anmelden | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | hilfe›Handbuch Jede Ansicht, jeder Begriff, jede Regel | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | hilfe›Wie melde ich mich krank? Meine Schichten → Krank melden | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | lage›Regel prüfen: Sachkunde §34a 29.09. | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | meine›Krank melden | −1 / +1 / ~0 | gewollt | 33abc8f3 2026-11-11 RB-2: Krankmeldung in zwei Stufen (vorläufig Schichtverantwortung, end |
| betriebsrat | Blatt | meine›Wunschdienste | −33 / +37 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): 29 . September PF , im Plan Objektwache Tag / 25 . September PF , im Plan Objektwache Tag |
| betriebsrat | Blatt | pruef›Abwesenheit | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | start›Krank melden Krankmeldung erfassen | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | start›Wunschdienste Gern oder lieber nicht | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | suche›Krankmeldung | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | suche›Schichtplanung einrichten | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | suche›heute | −2 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | wuensche›Oktober | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Zähler | Zähler in der Navigation | −1 / +0 / ~0 | gewollt | Zähler zählt kritische Befunde; alle 654 waren „Ruhepause zu kurz“ aus Ist-Zeiten. Ist-Zeiten nur für die eigene Person, nie Plan als Ersatz: ec769737, 07fd6b35 (E1). Der Betriebsrat sieht in der Prüfung „0 Verstöße · 2 Hinweise“ mit Hinweis „nicht personenbezogen verfügbar“ |
| mitarbeiter | Ansicht | anliegen | −2 / +2 / ~0 | gewollt | Oktober nicht freigegeben: Entwürfe gehen nicht an Beschäftigte (WP-23 4af22765, 6baeeca5); personTag meldet quelle „entwurf“ ohne Dienst |
| mitarbeiter | Ansicht | heute | −9 / +35 / ~0 | gewollt | 37acc8f0 2026-10-30 feat: Geo V1 — Standortprüfung beim Stempeln mit Schalter, Genauigkeit |
| mitarbeiter | Ansicht | mehr | −2 / +11 / ~0 | gewollt | 458e4291 2026-11-05 V4: Erscheinungsbild einheitlich wählbar (Betreiber, Beschäftigte), ke; bb0b41ab 2026-12-03 W9-B2: „Kalender abonnieren“ am Telefon führt zum echten Abo-Feed |
| mitarbeiter | Ansicht | plan | −62 / +22 / ~2 | gewollt + Befund B2 (behoben) | Wochenansicht W8 acfe7e40; Entwurfstage standen als „frei“, jetzt „noch nicht veröffentlicht“ wie Meine Schichten (6baeeca5). pruefungen/w160-befund-telefon-entwurf.test.js |
| mitarbeiter | Blatt | anliegen›Krank melden | −1 / +1 / ~0 | gewollt | 33abc8f3 2026-11-11 RB-2: Krankmeldung in zwei Stufen (vorläufig Schichtverantwortung, end |
| mitarbeiter | Blatt | kopf›Mitteilungen | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | mehr›Benachrichtigungen E-Mail und Gerät einstellen | −1 / +15 / ~0 | gewollt | 5bc35063 2026-12-03 R15/A-6: Pausierung der Intelligence bei der Leitung verlangen (WP-I16; 85c617cc 2026-12-03 E-13: Review W10 M-4 und Bestätigungsaufgabe für vorläufige Planänderu; 4bf2ea1b 2026-11-11 RB-4: Benachrichtigung bei Eingang einer Krankmeldung (Planung, Leitun |
| mitarbeiter | Blatt | mehr›Hilfe anfordern Notruf an die Schichtverantwortung | −1 / +1 / ~0 | gewollt | 33e1cc1d 2026-10-18 fix: Mitarbeiter-Self-Service im Frontend korrekt anbinden |
| mitarbeiter | Blatt | plan›DI 29 Sep Objektwache Tag 06:00 – 16:00 · 10,0 h Objekt Nord | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | plan›Di 29 Objektwache Tag 06:00–16:00 | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | plan›Mi 30 Objektwache Tag 06:00–16:00 | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | plan›Mo 28 Objektwache Tag 06:00–16:00 | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betreiber | Ansicht | adressen | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betreiber | Ansicht | demos | −0 / +1 / ~0 | Basislücke | Ansicht und Navigationseintrag unverändert seit de557a3f/736e4e42 (2026-09-14); die Basis hat keinen Eintrag, auch nicht „nicht erreichbar“ — Erfassungslücke der Basis, keine Oberflächenänderung. Raumname und Kontokennungen jetzt maskiert (W160) |
| betreiber | Ansicht | mandanten | −0 / +0 / ~6 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betreiber | Ansicht | mandanten›Details | −5 / +5 / ~3 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Paket Pflege und Rettungsdienst · Pilot – freigesc / Paket Sicherheitsdienst · Pilot – freigeschaltet,  |
| betreiber | Ansicht | neu | −1 / +3 / ~0 | gewollt | ce687f1e 2026-11-07 SI-P6: Betreiber-Leitungscodes nur mit frischer Anmeldung und frischem |
| betreiber | Ansicht | pakete | −34 / +38 / ~1 | gewollt | Paketzustände und Pilot G9 097f9778 (WP-19.0b); „Pilot – freigeschaltet, nicht berechnet“, weil „pflege“ (Zustand 3) nur im Pilot zubuchbar ist (W160) |
| betreiber | Ansicht | rechner | −4 / +3 / ~4 | gewollt | 47af5619 2026-12-03 Leistungszeilen nur belegt bewerben, zentraler Freigabestand, Vertrags |
| betreiber | Ansicht | selbststarts | −2 / +19 / ~0 | gewollt | 13a20b6a 2026-12-04 W55 Verwalterschlüssel 90 Tage (Betreiberentscheidung 04.12. Nr. 5): n |
| betreiber | Ansicht | tarife | −16 / +19 / ~0 | gewollt | eb950872 2026-12-03 Preisquelle Schritt 2: Verdrahtung, W14 L-4, Intelligence-Stufe, Websi |
| betreiber | Ansicht | zweifaktor | −0 / +1 / ~0 | gewollt | neue Ansicht WP-32 dde2b796 |

## F28-Vorarbeit (W180, 2026-12-05)

Beschluss: `ENTSCHEIDUNG-BETREIBER-2026-12-05-0700.md`, F28. Die Basis vom 2026-09-30 bleibt. Eine neue Basis kommt
erst nach Nachweis und gesonderter Freigabe. Dieser Abschnitt ist der Nachweis. Er ist keine Freigabe.

### Reproduzierbarer Lauf

Befehl (Zweig `w180/f28-vorarbeit`, enthält F26/W171 und W176):

    node werkzeug/vergleich-lauf.mjs --ordner=<leerer Ordner>

Der Lauf startet den Server mit Uhrvorlauf auf die Festzeit 2026-09-29 09:00 (+02:00) und einem Wegwerf-Datenordner
mit synthetischem Demobestand. Danach startet er Vite und führt `node pruefungen/vergleich.mjs --ergebnis=<ordner>/stand.json`
aus. Im Ordner landen `lauf.json` (Befehl, Commit, sauberer Arbeitsbaum, Node, Dauer, SHA-256 der Eingaben und des
Ergebnisses), `stand.json`, die Logs und `vergleich-voll.txt` (vollständige Ausgabe aus dem Stand). Die
Paarung der Blöcke kommt aus `werkzeug/vergleich-bloecke.mjs`.

Eingaben (SHA-256), in beiden Läufen gleich:

| Datei | SHA-256 |
|---|---|
| pruefungen/basis/vergleich.json | f349d4dd40302ae6df38fb5f3459aa887d4b53c9709d255a5583a74bb72316d8 |
| pruefungen/vergleich.mjs | 93b03af3d335e5c450b994fa372470bd8e2f0da27e720373efe8080b2769bd3e |
| pruefungen/vergleich-quelltext.mjs | d5e7098e04d783d52f45d112d7dcb359a1fece719137212d2a5fbb587dabb852 |
| pruefungen/testdaten.mjs | 5afa2e05d69c4fcab1d929ef396f4b7a18a0bba99f666bf813e50deeb49d982d |
| src/app/navigation.js | 496f6cad98073ca9f5ef8e91c6fb796a1b534bb82d810beddac21624ea86e5ce |
| e2e/uhr-vorlauf.mjs | c9da3deb4dce9fabbca02136fb40d7c678d71ca26b42b76ecd0a375c6e095b10 |
| e2e/zeitbasis.mjs | b80c0495e376516a35934d78e81292a8698539789e3649ff04505adc61e67b31 |
| package-lock.json | a467dcaf7ba4c7ff462f34ba48661e796c6cd9c47482e20534359fdc05b0b49a |

Es gab zwei Läufe, beide mit Node v24.23.0:

| Lauf | Stand | Dauer | Ergebnis (SHA-256 von stand.json) |
|---|---|---|---|
| 1 | 8f1e14e3, ohne F26, Arbeitsbaum nicht sauber (nur Werkzeug) | 371 s | 8be48dc16e978e2f5299d2554b6845b560548c592fbbca4687c79e6ea2eb5baf |
| 2 | bcfad831, mit F26 (Merge von acc45/steuerung-archiv) | 356 s | 273ef08e8f121bfdba4737c4c68b8e3732af9be35f95ca9cf53148523db173d9 |

Lauf 2 hat in `lauf.json` den Commit 9e45cb80 eingetragen, weil das Werkzeug den Kopf damals erst am Ende las. 9e45cb80
ist ein Merge während des Laufs und ändert gegenüber bcfad831 nur Doku, Tests und Werkzeug, keinen Produktcode und
keine Eingabe. Das Werkzeug hält Commit, Sauberkeit und Prüfsummen jetzt vor dem Start fest.

Ergebnis beider Läufe: 177 Ansichten und Blätter geprüft, 137 mit Unterschieden, wie W160.
- **Reproduzierbarkeit:** Lauf 1 und Lauf 2 sind bis auf zwei Blöcke gleich:
  - `betriebsrat einsatz` ist die Wirkung von F26, siehe unten.
  - `betriebsrat brauswertung` unterscheidet sich nur im Zeitstempel „Berechnet am 29.9.2026, 09:03:18“ gegenüber
    „09:03:27“. Das ist eine Maskenlücke im Vergleich, keine Abweichung. `<ZEITSTEMPEL>` erfasst nur ISO-Zeitstempel,
    nicht die deutsche Schreibweise. Der Block ist neu und zählt deshalb ohnehin nicht gegen die Basis.
- **Gegen die W160-Tabelle:** In Lauf 2 sind 136 von 137 Blöcken in der Zahl ihrer −/+/~-Einträge gleich. Gezählt ist,
  wie in der Tabelle, jeder verschiedene Eintrag einmal. Der einzige andere Block ist `betriebsrat einsatz`.
- **Planwechsel des Seeds:** Das Log nennt sechs gesperrte Versuche (Ruhezeit unter 11 Stunden) mit „ersetzt“. Das ist
  die Suche nach einem speicherbaren Ersatz, wie sie W160 beschreibt. Das Ergebnis ist dasselbe: Es werden dieselben
  3 Schlüssel ausgelassen, und alle Blöcke mit den Zahlen von Schäfer, Stein und Gruber stimmen mit W160 überein. Keine
  neue Datenabweichung.

**B1 nach F26.** Im Block `betriebsrat einsatz` fehlten in W160 die Personenzeilen (−58). Lauf 2 zeigt beim
Betriebsratscode ohne Person und ohne Einheit −141/+1. Die Tabelle ist leer, und der neue Eintrag ist der Hinweis
„Für Ihren Zugang ist keine Einheit festgelegt, deshalb zeigt der Personaleinsatz niemanden. …“. Das ist der
beschlossene unklare Fall aus F26 (`sichtGeltung`): Wem keine Einheit zugeordnet ist, der sieht niemanden. Vorher war
die Tabelle stumm leer. Der Unterschied zur Basis bleibt bewusst bestehen. Die Basis zeigte hier 16 Personen, weil der
Betriebsrat damals alle sah (vor der Positivliste 01734869). Eine neue Basis würde den Hinweis übernehmen, nicht die
16 Personen. Mit einem personengebundenen Code zeigt der Personaleinsatz die eigene Einheit (W171, W176).

### Die 18 nicht einzeln belegten Blöcke

Verfahren: `node werkzeug/vergleich-bloecke.mjs --stand=<ordner>/stand.json --bloecke=<rolle:id,…>`. Das Werkzeug paart
fehlende und neue Einträge über Leerraum, Initialen, Namensfolge und Zahlen. Für die Zeilen ohne Gegenstück zieht es eine
Wortbilanz: Wörter, die nur auf der alten oder nur auf der neuen Seite stehen. Jedes Wort, das nur auf der alten Seite
steht, wurde auf den Stand zurückgeführt (Quelltext, `git log -S`, Sichtregel in `server/lib/sicht.mjs`). Die Spalte „−/+“
zählt die Zeilen ohne Gegenstück.

| Block | −/+ ohne Gegenstück | Was fehlt, was neu ist | Einordnung |
|---|---|---|---|
| leitung abrechnung | 52 / 27 | Die Zuschlagsregeln (Felder Bezeichnung, Anlass, Prozent, Kästchen; „Entfernen“, „Regel hinzufügen“) stehen hinter „Regeln bearbeiten“. Spaltenköpfe sind nicht mehr in Großbuchstaben; „3 von 4 berücksichtigt“ ist neu | bewusst: W4 1049a914 (Verwaltung 36/38/41/42 nach Referenz) |
| leitung antraege | 13 / 12 | „Genehmigen“, „Ablehnen“, „Mitzeichnen“ und „Stufe 1 von 2“ sind eigene Knöpfe statt Teil des Zeilenknopfs. Sie sind im Stand vorhanden. Die Kästchen haben jetzt einen Namen („Antrag von … für Sammelentscheidung auswählen“), die Rubrik „ANLIEGEN“ fehlt | bewusst: A11y 866eec67, Seitenkopf W3 79c30358 |
| leitung aushang | 6 / 9 | Aus „aushängen bis“ wird „bis“, „Abnehmen“ heißt jetzt „Aushang „…“ abnehmen“, „Neuer Aushang“ und „Erscheint bei allen im Betrieb.“ sind neu, die Rubrik fehlt | bewusst: W4 85c23284 (Schwarzes Brett), W3 79c30358 |
| leitung boerse | 7 / 12 | Die Namen stehen als eigene Zeile statt in „30.09. · offenes Gesuch · Name“. „Offene Gesuche/3 offen“ ist ersetzt durch „neu“ und „eingestellt …“ | bewusst: W3/W4 Kartenaufbau d25f35da (Tausch, Referenz 22) |
| leitung handbuch | 58 / 62 | Kacheln und Liste statt Abschnittsliste, neue Kapitel (Branchenmodule, Import der Schichtdaten) | bewusst: W8 acfe7e40, W3 547c30a0; wie die BR-Stichprobe W160 |
| leitung lage | 55 / 67 | Nur Zahlen und Tagesangaben; neu „Alle Bereiche“ und „Kein Bedarf“. Kein Wort fehlt | bewusst: W8 4abbb774 (06 Lagebild); Zahlen laufabhängig, siehe Datenabweichung unten |
| leitung mitnahme | 26 / 22 | Die Spaltenlisten je Ausgabe (`personId · nachname · …`) und „Einzeln“ sind ersetzt durch Erklärsätze, „Alles auf einmal“ und „CSV mit Semikolon“; „0 gültig“ wird „0 von 5 aktiv“ | bewusst: W8 4abbb774, W4 fd6682fb (40 Datenmitnahme) |
| leitung notrufe | 7 / 3 | Name, Dienst, Ort und Meldungstext stehen in einer Zeile („… · „Funkgerät fällt aus.““) statt in zwei; die Marke „HEUTE“ fehlt | bewusst: W4 85c23284 (Notrufe, Referenz 15) |
| leitung suche›Planungsassistent | 0 / 3 | Neu „Planungsreife: nicht bereit“ und zwei Gründe. In der Basis war das Blatt leer | bewusst: WP-I6 a2ee6377, 1180a854 |
| betriebsrat ablauf | 21 / 28 | Der Betriebsrat sieht den Ablauf jetzt aus Sicht der Beschäftigten („Jetzt dran: Laufender Betrieb“, „Dienst tun, Zeiten bestätigen …“) statt der Planerschritte mit „nicht dein Bereich“ | bewusst: W8 4abbb774 (01 Ablauf) |
| betriebsrat lage | 138 / 31 | Es fehlen 40 Befunde „Ruhepause zu kurz — Name“ (Text und Knopf), „Offene Anträge“ und „Konten über Grenze“. Neu ist „Pausen, Tageshöchstarbeitszeit und Ausgleichszeitraum nicht bewertbar“. Die Leitung sieht alle 40 weiterhin | bewusst: Ist-Zeiten nur für die eigene Person, ec769737 und E1 07fd6b35; Anträge für den BR `WEG` (Positivliste 01734869); wie W159-Befund 1 |
| betriebsrat notrufe | 40 / 2 | Der Verlauf der Notrufe anderer Personen fehlt, der BR sieht „Keine Notrufe“ und den Erklärsatz | bewusst: `notrufe: NUR_EIGENE` (Positivliste 01734869) |
| betriebsrat offene | 29 / 7 | Vorschläge mit Eignung, Stundenkonto und Einsprung-Meldungen fehlen; die Schichten selbst stehen da („02.10. · Frühdienst offen“) | bewusst: `einspruenge: WEG`, `ausschreibungenOhneMeldungen`, Ist-Zeiten E1 (01734869, 07fd6b35); Darstellung W4 85c23284 |
| betriebsrat personal | 171 / 181 | Nur „öffnen“ fehlt als Wort: Knöpfe „Name öffnen“ sind Karten mit Status und Rolle; alle Namen sind da | bewusst: W3/W4 d25f35da (Team nach Referenz 18) |
| betriebsrat quals | 5 / 4 | „Bedarf 5 je Dienst“ wird „Bedarf je Dienst 5“, „gedeckt“, Rubrik fehlt | bewusst: W3 30158607; wie die Leitung in W160 |
| betriebsrat start | 50 / 105 | Dienstbuch, Übergabe, „Guten Morgen“, Besetzungs- und Abwesenheitskacheln fehlen; neu sind „Dein Dienst heute“, Aushänge, Wochenkacheln | bewusst: Startseite W3 4af3b191 (Referenz 00/43); Dienstbuch und Übergaben für den BR `WEG` (01734869) |
| betriebsrat meine›Wunschdienste | 73 / 81 | „weiter/zurück“ wird „nächster/vorheriger Monat“, Tagesnamen mit Dienst | bewusst: W103 f402c35d, W4 85c23284; wie die Leitung in W160 |
| betreiber mandanten›Details | 5 / 5 | Das Bundesland an der Standortzeile („· NI“) fehlt, weil die Betreibersicht den Standort nur mit `id` und `name` liefert. Die Leistungszeile „Arbeitszeitprüfung“ fehlt, die Paketzeilen nennen den Pilotstatus, die Preisversion ist neu | bewusst: Betreibersicht als Positivkatalog D1 2c5ed240; Leistungsanzeige 8d4e5565; Pilot 0e5aa0bf; Preisversion 47af5619 |

Ergebnis: Alle 18 sind bewusste Änderungen; die Einordnung „nicht einzeln belegt“ der Tabelle oben ist damit ersetzt. Davon gehen fünf auf Sichtregeln zurück: BR lage, notrufe, offene und start
sowie Betreiber Details, mit den Commits 01734869, E1 07fd6b35 und D1 2c5ed240. Die übrigen 13 gehen auf die
Designumsetzung und auf A11y zurück. Keine Folge von B1/F26: B1 betraf nur den Block `betriebsrat einsatz`. Keine
Regression. Datenabweichungen gibt es nur bei Zahlen (siehe unten).

### Datenabweichungen

Die 37 Blöcke „Daten/Zahlen“ aus W160 sind in Lauf 2 unverändert. Sie gehen auf geänderte Regeln und Rechenwege zurück
(JArbSchG d8fcf352, E-19 e913e979, Regelregister 47beb292) und auf den Ersatzplanwechsel des Seeds (WP-11 B2,
23e2bc7f). Unter den 18 Blöcken ist nur `leitung lage` eine reine Zahlenabweichung, ohne fehlendes Wort. Fachlich ist
jede Zahl die Folge einer dieser Ursachen oder des Demobestands zur Festzeit. Keine Zahl zeigt einen falschen Rechenweg.

### Bewusste Änderungen, die eine neue Basis legitimieren würden

Alle Änderungen zur Basis sind belegt, und keine ist eine Regression. Eine neue Basis aus Lauf 2 würde diese
Änderungen festschreiben:

1. **Sichtregeln:**
   - Positivliste für Beschäftigte und Betriebsrat (01734869, 2026-10-18). Für den Betriebsrat fallen damit fremde
     Notrufe, Anträge, Einsprünge, Dienstbuch, Übergaben und Aushänge weg.
   - Ist-Zeiten nur für die eigene Person (ec769737, E1 07fd6b35). Für den Betriebsrat bleiben deshalb keine
     Pausenbefunde, nur „nicht bewertbar“.
   - Betreibersicht als Positivkatalog (D1 2c5ed240): Der Standort steht ohne Bundesland.
   - WP-27 (914e9f0b) und P1 (348096c3): Acht BR-Ansichten sind nicht mehr erreichbar.
2. **F26/W171, `sichtGeltung`:** Betriebsrat ohne Einheit sieht im Personaleinsatz den Hinweis statt einer stummen
   leeren Tabelle (B1 behoben).
3. **Prüfregeln:**
   - JArbSchG nicht bewertbar ohne Geburtsdatum (d8fcf352);
   - „Warnen statt sperren“ (E-19 e913e979);
   - Regelregister und Regelkennungen (47beb292);
   - Fachprüfungen auf dem Server (a77b14b3);
   - Planungsreife im Planungsassistenten (WP-I6 a2ee6377, 1180a854).
4. **Seed über den erlaubten Weg (W160, 57d11c92):** Ersatzplanwechsel statt des gesperrten Wechsels an Schäfer
   (WP-11 B2, 23e2bc7f). Der Ruhezeitbefund an Schäfer fehlt deshalb zu Recht.
5. **Designumsetzung W3/W4/W8/W103/W155–W157 (2026-12-03 bis 05):**
   - Seitenkopf ohne Rubrik (79c30358);
   - Startseiten (4af3b191);
   - Ablauf, Lagebild, Datenmitnahme (4abbb774, fd6682fb);
   - Notrufe, Offene Schichten, Wunschdienste, Schwarzes Brett (85c23284);
   - Team und Tausch als Karten (d25f35da);
   - Verwaltung und Abrechnungsdaten (1049a914);
   - Handbuch (acfe7e40, 547c30a0);
   - Qualifikationen (30158607);
   - Monat als Pille (f402c35d);
   - Belastung (b5d9afd9);
   - Wochenansicht Telefon (acfe7e40) mit B2-Fix.
6. **A11y:** Namen für Sammelauswahl und Eingabefelder (866eec67). Knöpfe stehen getrennt statt im Zeilenknopf.
7. **Betreiberkonsole:**
   - Leistungsanzeige (8d4e5565);
   - Pilotstatus der Pakete (0e5aa0bf);
   - Preisversion (47af5619).
8. **Neue Ansichten:** `brauswertung`, `brmodule`, `module`, Betreiber `zweifaktor` (siehe „Einordnung“).

Vor einer neuen Basis offen:
- **Maskenlücke:** Die Maske für den deutschen Zeitstempel in `brauswertung` fehlt. Ohne sie ist die neue Basis nicht
  laufstabil. Das ist eine Änderung an `vergleich-quelltext.mjs` mit eigenem Test.
- **Freigabe:** Die gesonderte Freigabe nach F28 steht aus.

Die alte Basis ist unverändert.

### Nachtrag W182: Maske `<BERECHNET>`, zwei Läufe gleich

- **Maske:** `<BERECHNET>` (in `pruefungen/vergleich-quelltext.mjs`) ersetzt in „Berechnet am T.M.JJJJ, hh:mm:ss“
  der BR-Auswertung den Zeitpunkt. Sie greift nur hinter „Berechnet am“; andere Datums- und Zeitangaben bleiben.
  Test: `pruefungen/w182-vergleich-maske.test.js`. Die Zahl der Masken in `w160-vergleich-aufbau.test.js` steigt
  dadurch von 3 auf 4.
- **Zwei Läufe** mit `node werkzeug/vergleich-lauf.mjs --ordner=<leer>`, auf 2607021a bzw. bbe21379. Beide hatten
  einen sauberen Arbeitsbaum; zwischen den Commits liegen nur Werkzeuge und Tests, kein Produktcode. Node v24.23.0,
  je 354 s.
  - Die Eingaben sind gleich bis auf `vergleich-quelltext.mjs`, jetzt
    7b840360f3964d82caafdbc478469af3af9b6521a538d441e5da5d1fb37983ad.
  - `stand.json` ist in beiden Läufen **byte-gleich**, SHA-256
    00ab0272dcd4ef82d8ddf43aa93dc452b979d1aafed66c98e1f698bf25a4ed9d. Damit ist der Lauf reproduzierbar.
- **Gegen die Basis:** 177 geprüft, 137 mit Unterschieden. 136 Blöcke sind wie in W160; der einzige andere ist
  `betriebsrat einsatz` (F26-Hinweis, siehe oben).
- **Basis:** Sie ist **nicht** erneuert.
- **Werkzeug:** `vergleich-lauf.mjs` schreibt die vollständige Ausgabe jetzt in eine Datei statt in eine Pipe. Vorher
  schnitt `process.exit` des Vergleichsskripts sie nach etwa 146 KB ab.
