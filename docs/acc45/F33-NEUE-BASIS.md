# F33: Neue Vergleichsbasis (W197, 2026-12-05)

Beschluss: `ENTSCHEIDUNG-BETREIBER-2026-12-05-1100.md`, F33, auf Grundlage von F28 (`…-0700.md`). Die neue Basis ist
grundsätzlich freigegeben, wenn diese Voraussetzungen erfüllt sind:
- alle Abweichungen eingeordnet;
- B1 und B2 behoben;
- reproduzierbarer Lauf;
- unabhängige abschließende Prüfung;
- keine weggefallenen Funktionen;
- keine verschlechterte Berechtigungsprüfung.

Die alte Basis bleibt dauerhaft erhalten. Das E-8-Bündel bleibt unberührt.

Dieses Dokument ist der Nachweis für die ersten vier Punkte außer der abschließenden Prüfung. Es ist keine Freigabe.
Vorgeschichte: `VERGLEICH-2026-12-05.md` mit W159/W160 (Einordnung der 137 Blöcke), W180 (die 18 Blöcke) und W182
(Maske, erster reproduzierbarer Lauf).

## Ergebnis in Kürze

- **B1 und B2 sind behoben**, mit Commit und Test belegt (siehe unten).
- **Reproduzierbar:** Zwei Läufe auf 7772dbf2 (mit B3/H1 und B4/„ALLE“) ergeben ein byte-gleiches `stand.json`
  (SHA-256 `74286624…`, Läufe 5 und 6). Die Läufe 1/2 (a5cf5365, `757b5246…`) und 3/4 (0bd4be6b, `fe2d1f12…`) waren
  ebenfalls je byte-gleich.
- **Gegen die alte Basis:** 171 geprüft, 131 mit Unterschieden. Bis Lauf 4 waren es 177/137, dieselben Blöcke wie in
  W160, W180 und W182. Mit B4 entfallen sechs Betriebsratsblätter, die nur die von selbst gestartete Tour waren
  (siehe „Befund B4“). Seit W182 haben sich sonst genau zwei Blöcke geändert, beide bewusst (W189 F31 a, W192 F8).
- **Einordnung:** Alle 131 Blöcke sind eingeordnet.
  - 129 sind bewusst; darunter 31 Blöcke ohne neue Fachaussage (neue oder umbenannte Blattschlüssel, Gruppenzeile,
    Zahlen, Schritt 3). Nur einer davon ist ein reiner Zahlenblock.
  - 1 ist eine Basislücke (Betreiber „Demozugänge“).
  - **1 war ein neuer Befund B3** (`betriebsrat jahr`, unbewusst, siehe unten). W160 hatte ihn als „gewollt“ geführt.
    B3 ist behoben (0bd4be6b, Regel F26); der Block ist jetzt bewusst.
  - **Befund B4** (Tour beim BR-Code ohne Person, unbewusst) und **„ALLE“** (betriebsweite Einräumung) sind behoben
    (7772dbf2), siehe unten.
- **Funktionen:** Keine Funktion ist weggefallen (nach B3). Was fehlt, ist umbenannt, verlegt oder eine beschlossene
  Rechte-Einschränkung.
- **Rechte:** Keine Abweichung gibt einer Rolle mehr Daten. Keine Rolle sieht eine Person, die sie in der alten Basis
  nicht sah. Neue Inhalte sind Aggregate, eigene Daten oder Texte.
- **Dateien:**
  - Neue Basis: `pruefungen/basis/vergleich-2026-12-05.json`, byte-gleich mit dem Stand der Läufe 5 und 6 auf
    7772dbf2. Sie ersetzt vor dem Umschalten die Kandidaten `757b5246…` (enthielt B3) und `fe2d1f12…` (enthielt B4).
  - Alte Basis: `pruefungen/basis/vergleich.json`, unverändert (SHA-256 `f349d4dd…`, vom Test gepinnt).
  - Der Vergleich nutzt weiter die alte Basis.
  - Der Umschalt-Commit liegt getrennt auf `w197/f33-umschalten` (11dba3e1; der Zweig ist auf den neuen Kandidaten
    nachgezogen) und ist nicht integriert.
- **Grenze:** Die Basis erfasst die Rollen Leitung, Betriebsrat (Code ohne Person, ohne Einheit), Mitarbeiter und
  Betreiber. Sie deckt **nicht** ab: Schichtverantwortung, Planung und den Betriebsrat mit Person oder mit eingeräumter
  Einheit bzw. „ALLE“. Diese Fälle prüfen nur die Einzeltests (w171, w186, w197-b3, w197-b4-alle).
- **Vor dem Umschalten offen:**
  - Die unabhängige abschließende Prüfung.
  - Die Freigabe.

## Schritt 1: B1 und B2

| Befund | Was | Behoben durch | Test |
|---|---|---|---|
| B1 | Betriebsrat, Personaleinsatz stumm leer beim Code ohne Person | F26/W171 505a1d88. Der Geltungsbereich (`sichtGeltung`) ist serverseitig. Ohne eindeutige Einheit erscheint der Hinweis „Für Ihren Zugang ist keine Einheit festgelegt …“ statt einer stummen Tabelle; mit personengebundenem Code die eigene Einheit (W171, W176) | `pruefungen/w160-befund-br-personaleinsatz.test.js` (Tests „B1 behoben (W171)“) |
| B2 | Telefon „Mein Plan“ zeigte Entwurfstage als „frei“ | Woche: 65e867f8 (`uebersichten-3.jsx`). Monatsansicht `mobil.jsx` mit Zugänglichkeitsname „noch nicht veröffentlicht“: W162 5b5497b2 und 52732e78, W164 65bde669, W168 ab031dbf | `pruefungen/w160-befund-telefon-entwurf.test.js` |

Beide Testdateien laufen grün (4 von 4). Im Lauf zeigt `betriebsrat einsatz` den F26-Hinweis, und `mitarbeiter plan`
nennt Entwurfstage „noch nicht veröffentlicht“. Der Test `w197-basis-neu` prüft beides in der neuen Basis.

## Schritt 2: Reproduzierbarer Lauf

Befehl, je Lauf in einem leeren Ordner:

    node werkzeug/vergleich-lauf.mjs --ordner=<leerer Ordner>

- Server mit Uhrvorlauf auf die Festzeit 2026-09-29 09:00 (+02:00).
- Wegwerf-Datenordner mit synthetischem Demobestand.
- Ports 3571 und 5571.
- Masken für Raumname, Kontokennung, ISO-Zeitstempel und `<BERECHNET>`.
- Kein Schalter an, kein Zugriff auf Staging oder Produktion.

| Lauf | Commit | Arbeitsbaum | Node | Dauer | SHA-256 von stand.json |
|---|---|---|---|---|---|
| 1 | a5cf5365 (acc45 3a03734a + W196), vor B3/H1 | sauber | v24.23.0 | 361 s | 757b5246d3b40f5572cf69454f02cf1860ac01d5035feb8090b854e825cb813b |
| 2 | a5cf5365, vor B3/H1 | sauber | v24.23.0 | 359 s | 757b5246d3b40f5572cf69454f02cf1860ac01d5035feb8090b854e825cb813b |
| 3 | 0bd4be6b (mit B3/H1) | sauber | v24.23.0 | 356 s | fe2d1f1284e9e134fd24d37effed15e6cd9ac391d7c25bad894c92b77ea0ac34 |
| 4 | 0bd4be6b | sauber | v24.23.0 | 358 s | fe2d1f1284e9e134fd24d37effed15e6cd9ac391d7c25bad894c92b77ea0ac34 |
| 5 | 7772dbf2 (mit B4/„ALLE“) | sauber | v24.23.0 | 327 s | 74286624a02965a2372700eef44755c781e586ee541aeca5d06f44729d8043c4 |
| 6 | 7772dbf2 | sauber | v24.23.0 | 319 s | 74286624a02965a2372700eef44755c781e586ee541aeca5d06f44729d8043c4 |

Lauf 5 und 6 sind die Grundlage der neuen Basis. Gegenüber Lauf 3/4 unterscheiden sie sich nur beim Betriebsrat:
- `einstellungen`: statt des Schalters „Tour beim Anmelden“ und des Satzes „Solange die Tour nicht abgeschlossen ist,
  startet sie beim Öffnen von selbst.“ steht `TOUR_OHNE_PERSON_TEXT` („Dein Zugang ist keiner Person zugeordnet. Die
  Tour startet deshalb nicht von selbst; mit „Starten“ läuft sie jederzeit für diese Sitzung.“) (B4);
- sechs Blätter mit dem Titel „Geführte Tour“ entfallen: `hilfe›Handbuch …`, `hilfe›Wie melde ich mich krank? …`,
  `pruef›Abwesenheit`, `start›Wunschdienste …`, `suche›Krankmeldung`, `suche›Schichtplanung einrichten`. Das waren keine
  Dialoge, sondern die von selbst gestartete Tour, die der Lauf unter dem Schlüssel des jeweils geklickten Knopfs
  erfasste (B4).

„ALLE“ ändert keinen Block, weil der Lauf den Betriebsrat nur ohne Einheit erfasst (siehe „Grenze“).

Lauf 3 und 4 unterschieden sich von Lauf 1/2 in genau drei Blöcken:
- `betriebsrat jahr`: Hinweis statt stummer Liste (B3);
- die Tagesblätter `lage›Regel prüfen: Sachkunde §34a 29.09.` und `suche›heute` des Betriebsrats:
  „Nur zur Ansicht. Einteilungen ändert die Planung.“ statt des Ziehen-Satzes (H1).

Gegen die alte Basis: Lauf 1–4 177 geprüft, 137 mit Unterschieden; Lauf 5/6 171 geprüft, 131 mit Unterschieden.

Die Eingaben (SHA-256) sind in allen sechs Läufen gleich:

| Datei | SHA-256 |
|---|---|
| pruefungen/basis/vergleich.json | f349d4dd40302ae6df38fb5f3459aa887d4b53c9709d255a5583a74bb72316d8 |
| pruefungen/vergleich.mjs | 93b03af3d335e5c450b994fa372470bd8e2f0da27e720373efe8080b2769bd3e |
| pruefungen/vergleich-quelltext.mjs | 7b840360f3964d82caafdbc478469af3af9b6521a538d441e5da5d1fb37983ad |
| pruefungen/testdaten.mjs | 5afa2e05d69c4fcab1d929ef396f4b7a18a0bba99f666bf813e50deeb49d982d |
| src/app/navigation.js | 496f6cad98073ca9f5ef8e91c6fb796a1b534bb82d810beddac21624ea86e5ce |
| e2e/uhr-vorlauf.mjs | c9da3deb4dce9fabbca02136fb40d7c678d71ca26b42b76ecd0a375c6e095b10 |
| e2e/zeitbasis.mjs | b80c0495e376516a35934d78e81292a8698539789e3649ff04505adc61e67b31 |
| package-lock.json | a467dcaf7ba4c7ff462f34ba48661e796c6cd9c47482e20534359fdc05b0b49a |

Exit 1 in allen Läufen, wie erwartet gegen die alte Basis.

Der Seed nimmt dieselben Planwechsel mit „ersetzt durch den nächsten“ wie in W180 (Ruhezeitsperre, WP-11 B2), also
keine neue Datenabweichung.

**Gegen W182** (`stand.json` 00ab0272…, Commit bbe21379) unterscheiden sich genau zwei Blöcke, beide bewusst:
- `leitung dienste` hat fünf Knöpfe „… archivieren“ und den Text „Archivieren“. Quelle: W189, F31 a, b265748a
  („Dienstarten archivieren und reaktivieren, ohne Schalter, rein additiv“).
- `leitung einstellungen` hat den Satz „Bis zu 50 gleichzeitig wirksame interne Vorgaben; erweiterter Umfang auf
  Anfrage. Auch mit weniger Vorgaben kann eine Prüfung unvollständig bleiben …“. Quelle: W192, F8, a8a24e39 und 865eb497.

Alle übrigen Pakete seit W182 laufen hinter Schaltern, die im Lauf aus sind, oder betreffen keine erfasste Ansicht:
- W186 F32 und W189 F31 b (Plan-Nachtrag, `CENTRIC_PLAN_NACHTRAG`) sind dunkel.
- W196 (Oberfläche des Plan-Nachtrags) ist dunkel.

**Gegenprobe der neuen Basis:** Auf `w197/f33-umschalten` vergleicht
`node pruefungen/vergleich.mjs --vergleiche=<Lauf 6>/stand.json` den Stand mit der neuen Basis. Ergebnis und Zählung
siehe Schritt 5.

## Schritt 3: Einordnung jeder Abweichung

| Einordnung | Blöcke | Grundlage |
|---|---|---|
| bewusst | 78 | Markante Texte gehen auf einen Commit seit der Basis zurück (`git log -S`, Tabelle W160), oder Zugriff bzw. Ansicht ist mit WP/W belegt. Darin `leitung dienste` (W189 F31 a) und `leitung einstellungen` (W192 F8) |
| bewusst (W180) | 18 | Die 18 in W160 „nicht einzeln belegten“ Blöcke, Zeile für Zeile mit `werkzeug/vergleich-bloecke.mjs` gepaart; Wörter ohne Gegenstück auf Commits zurückgeführt (`VERGLEICH-2026-12-05.md`, „Die 18 nicht einzeln belegten Blöcke“). Im W197-Lauf unverändert gegenüber W180/W182 |
| neues Blatt (Text) | 16 | Neuer oder umbenannter Blattschlüssel mit Text, kein reiner Zahlenblock: der Lauf benennt Blätter nach dem geklickten Knopf. Leitung: fünf Dienstarten „… bearbeiten“ (A11y 866eec67), drei „Kompetenz der Art … anlegen“, „Ersten Einsatz anlegen“, „Daten importieren“, „Krank melden“; Betriebsrat: „Krank melden“, Tagesdetail `lage›Regel prüfen …` (mit H1); Mitarbeiter: drei Tagesblätter der Telefonwoche (W8 acfe7e40). Inhalt sind die bekannten Dialoge; keine Person über die Rechte hinaus (Schritt 4b) |
| Blatt weg | 6 | Blattschlüssel der alten Basis ohne Gegenstück: umbenannt oder verlegt (`dienste›Bearbeiten`, zweimal `wuensche›Oktober`, `kopf›Mitteilungen`, altes Telefon-Tagesblatt) bzw. B4 (`einstellungen›Tour beim Anmelden`), Schritt 4a |
| Text | 8 | Wortänderung ohne neue Fachaussage: fünfmal entfällt nur die Gruppenzeile über dem Titel („PERSONAL“, „PLANUNG“, „BETREIBER“), zweimal (`nachweise`) entfällt sie und es kommen Spaltenköpfe hinzu („Nachweis“, „Person“, „Stand“); dazu `betriebsrat suche›heute` (Satz mit „Notizen“ bewusst entfallen, 33e1cc1d; H1) |
| nur Zahlen/Daten | 1 | `betreiber mandanten`: nur Zähler. Folgen bewusster Regeln: JArbSchG d8fcf352, „Warnen statt sperren“ E-19 e913e979, Regelregister 47beb292, Fachprüfungen auf dem Server a77b14b3, Ersatzplanwechsel des Seeds WP-11 B2 23e2bc7f / W160 57d11c92. Kein falscher Rechenweg |
| bewusst (F26) | 1 | `betriebsrat einsatz`: Hinweis statt stummer Tabelle (B1 behoben) |
| bewusst + B2 behoben | 1 | `mitarbeiter plan`: Wochenansicht W8 acfe7e40, Entwurfstage „noch nicht veröffentlicht“ |
| Basislücke | 1 | Betreiber `demos`: Ansicht seit 2026-09-14 (de557a3f, 736e4e42), fehlte in jeder Basisfassung |
| bewusst (B3 behoben) | 1 | `betriebsrat jahr`, siehe unten |

Korrektur (W197, Opus-Delta): Bis Lauf 4 standen hier 37 Blöcke als „Daten/Zahlen“. Das war zu grob. Neu eingeordnet mit
`werkzeug/vergleich-bloecke.mjs` (`zuordnen`): 22 waren neue oder umbenannte Blattschlüssel mit Text, 6 weggefallene
Blattschlüssel, 8 Wortänderungen, 1 reiner Zahlenblock. Sechs der 22 neuen Blätter waren die Tour (B4) und entfallen ab
Lauf 5; es bleiben 31.

### Befund B3: Jahresansicht des Betriebsrats ohne Personen (unbewusst, behoben)

- **Beobachtung:** Beim Betriebsratscode ohne Person zeigt die Jahresansicht keine Person. Sie zeigt nur die
  Einheitenwahl und „Springerpool“, mit −63/+5 gegenüber der Basis. In der Basis standen dort 16 Personen mit
  „Name öffnen“. Die Leitung sieht weiterhin Personen.
- **Ursache:** Es ist derselbe Mechanismus wie B1.
  - `src/ansichten/jahresansicht.jsx:21` wählt die Anfangseinheit über `sitz.person.bereich`.
  - Beim Code ohne Person ist `sitz.person` die erste aktive Person der Rolle, ohne `bereich` (Positivliste 01734869).
  - Die Einheit ist damit `undefined`, und die Liste ist stumm leer.
  - F26/W171 hat das nur im Personaleinsatz (`einsatzplan.jsx`, `sichtGeltung`) gelöst, nicht in der Jahresansicht.
- **Warum unbewusst:** W160 hat den Block der Designumsetzung 4abbb774 (Säulen) zugeschrieben. Das erklärt die neue
  Darstellung, aber nicht die fehlenden Personen. Kein Commit und keine Entscheidung legt fest, dass die Jahresansicht
  hier leer sein soll.
- **Rechte:** Keine Verschlechterung. Der Block zeigt weniger, nicht mehr. Wählt der Betriebsrat eine Einheit, sieht er
  deren Personen; diese Daten sah er schon in der Basis. Ob der Betriebsrat ohne Person nach F26 dort niemanden sehen
  soll (wie im Personaleinsatz, dann mit Hinweis) oder die gewählte Einheit, ist dieselbe Frage wie bei F26.
- **Behoben (0bd4be6b), Regel F26** (Koordinator: von der F26-Entscheidung gedeckt, keine neue Betreiberentscheidung):
  - Die Jahresansicht nutzt beim Betriebsrat ohne Person allein `sichtGeltung`, wie `einsatzplan.jsx`.
  - Eindeutig eingeräumte Einheit: deren Personen; wählbar ist nur diese Einheit.
  - Nicht eindeutig (auch „ALLE“, wie `brGeltung` in F26): Hinweis `GELTUNG_UNKLAR_JAHR_TEXT` („… deshalb zeigt die
    Jahresansicht niemanden …“, sonst wortgleich mit dem Personaleinsatz) mit `role="status"`.
  - Mit Personenbindung und für die Leitung unverändert. Keine Sichtregel geändert, keine zusätzlichen Daten.
  - Regressionstest wie bei B1: `pruefungen/w197-b3-jahr-geltung.test.js` (test-first, 6 Fälle B3, 2 Fälle H1).
  - Die neue Basis enthält den Hinweis (Test `w197-basis-neu`).

### Befund B4 und „ALLE“ (behoben, 7772dbf2)

- **B4 (unbewusst):** Der Betriebsratscode ohne Person bekam die geführte Tour bei jedem Start von selbst. Grund: Die
  Sitzungsperson ist dort eine Stellvertreterperson ohne eigenen Tourzustand (`sicht.mjs`, `src/lib/tour.js`
  `tourStartet`). Im Lauf erschien die Tour deshalb als sechs „neue Blätter“ (siehe Schritt 2).
  - Behoben: `ohnePersonenbezug(sitz)` (Antwortfeld `sichtGeltung`) in `src/lib/tour.js`. `tourleiste.jsx` zeigt die
    Tour dann nur, wenn sie in der Sitzung ausdrücklich gestartet ist („gesehen“ gilt damit sitzungsbezogen).
  - Einstellungen: Der Schalter „Tour beim Anmelden“ wäre dort wirkungslos. Statt seiner steht ein Erklärsatz,
    „Starten“ bleibt. Mit Person und für alle anderen Rollen ist alles unverändert.
  - Der Pin `tourleiste.jsx` (V4-3b) wird mit dem Nachtrag `pruefungen/w197-nachtrag.mjs` (+2 Zeilen) begründet
    fortgeschrieben.
- **„ALLE“ (F32-Wortlaut, Betreiber):** Der Server lieferte bei „ALLE“ schon ungefiltert, aber `brGeltung` meldete
  `{einheit: null}`. Personaleinsatz und Jahresansicht zeigten deshalb den Hinweis „keine Einheit festgelegt“.
  - Jetzt meldet `brGeltung` `{einheit: "ALLE"}`. Personaleinsatz und Jahresansicht bieten dann alle Einheiten an.
  - „Unklar“ (leer, unbekannt, „alle“, Liste) behält den Hinweis; eine Einheit E bleibt E.
  - Serverdaten und Sichtregeln sind unverändert: Die Antwort bei „ALLE“ gleicht der ohne Einheit bis auf das
    Anzeigefeld, und der F32-Filter greift bei „ALLE“ wie bisher nicht.
- **Tests:** `pruefungen/w197-b4-alle.test.js` (10 Fälle, test-first). Angepasst mit Begründung im Commit:
  - w171: „ALLE“ ist nicht mehr unklar;
  - w186-br-geltung-server: Anzeigefeld;
  - w197-b3: „ALLE“ zeigt alle Einheiten.
- **In der Basis:** `w197-basis-neu` prüft, dass kein BR-Blatt die Tour ist und der Erklärsatz steht. Die Gegenprobe ist,
  dass die Leitung den Schalter behält.

### Tabelle je Rolle und Ansicht/Blatt (131 Blöcke)

Die Zählung „−/+/~“ ist neu aus der Vollausgabe dieses Laufs gebildet: eine Zeile je verschiedenem Eintrag, wie
`vergleich-voll.txt` sie ausgibt. In wenigen Blöcken weicht sie deshalb von der W160-Spalte ab, weil W160 andere
Mehrfacheinträge zusammenfasste. Die Belege stammen aus W160. Für die 18 Blöcke und für die Sonderfälle sind sie durch
W180 bzw. W197 ersetzt. Die sechs Tour-Blätter (B4) stehen ab Lauf 5 nicht mehr in der Tabelle.

| Rolle | Art | Ansicht/Blatt | −/+/~ | Einordnung | Beleg |
|---|---|---|---|---|---|
| leitung | Ansicht | ablauf | −10 / +10 / ~0 | bewusst | 4abbb774 2026-12-03 Designumsetzung 01 Ablauf, 06 Lagebild, 10 Jahresansicht (Säulen), 40 |
| leitung | Ansicht | abrechnung | −41 / +27 / ~11 | bewusst (W180) | W4 1049a914 (Verwaltung nach Referenz) |
| leitung | Ansicht | antraege | −8 / +11 / ~2 | bewusst (W180) | A11y 866eec67, Seitenkopf W3 79c30358 |
| leitung | Ansicht | aushang | −4 / +9 / ~0 | bewusst (W180) | W4 85c23284, W3 79c30358 |
| leitung | Ansicht | belastbarkeit | −19 / +27 / ~23 | bewusst | db8f8616 2026-12-03 Designumsetzung 29 Prüfung, 30 Untergrenzen, 11 Bereitschaft, 12 Selbs; eaacd442 2026-12-03 Abnahme: 33 Krankheitswelle dunkel und |
| leitung | Ansicht | belastung | −197 / +209 / ~0 | bewusst | Namen „Vorname Nachname“, „Serie n“, Punktwert 0–100 W4 b5d9afd9; Zahlen von Schäfer, Stein, Gruber: Planwechsel ersetzt (WP-11 B2) |
| leitung | Ansicht | bereitschaft | −22 / +61 / ~1 | bewusst | db8f8616 2026-12-03 Designumsetzung 29 Prüfung, 30 Untergrenzen, 11 Bereitschaft, 12 Selbs |
| leitung | Ansicht | betrieb | −5 / +144 / ~11 | bewusst | 400ef1da 2026-11-03 Oberfläche: Review-Auflagen A2, A4, L1, L6 und Schalter „Stempeln ohne; 8821c9d1 2026-11-02 Nachprüfung WP-11: § 14 Abs. 2 JArbSch |
| leitung | Ansicht | boerse | −7 / +10 / ~0 | bewusst (W180) | W3/W4 d25f35da (Kartenaufbau) |
| leitung | Ansicht | brauswertung | −0 / +1 / ~0 | bewusst | neue Ansicht WP-27 914e9f0b |
| leitung | Ansicht | brmodule | −0 / +1 / ~0 | bewusst | neue Ansicht W7 4973f9de |
| leitung | Ansicht | buch | −4 / +13 / ~2 | bewusst | 074cb32a 2026-12-04 W105: 19 einzeiliger Untertitel und Kartenhöhe, axe-Befunde in 19 und |
| leitung | Ansicht | datenschutz | −14 / +28 / ~0 | bewusst | 18a73041 2026-12-04 W70 Designabnahme 41 Datenschutz und 42 Rechtliches: Abweichung -> ger; 49fb8776 2026-12-03 W9-Lohn 1: Lohnunterlagen als eigene A |
| leitung | Ansicht | dienste | −3 / +29 / ~3 | bewusst | seit W182 neu: Knöpfe „… archivieren“ (W189 F31 a b265748a); 4a208ab4 2026-12-03 E-15 Schritt 4: Bereichsumschalter auf der Startseite, Kacheln je Einh; 1049a914 2026-12-03 Kopfknopf als dunkle Pille, Verwaltung |
| leitung | Ansicht | einarbeitung | −1 / +0 / ~0 | Text | nur die Gruppenzeile („PERSONAL“) über dem Titel entfällt; Inhalt sonst Zahlen/Daten |
| leitung | Ansicht | einsatz | −318 / +318 / ~0 | bewusst | dieselben 16 Personen; Knopfnamen „Name Funktion · Rolle“ statt „Name öffnen“ WP-40 P2-11 a98e7d98 |
| leitung | Ansicht | einstellungen | −5 / +158 / ~0 | bewusst | seit W182 neu: Satz zur Vorgabengrenze (W192 F8 a8a24e39, 865eb497); f38ce415 2026-11-10 WP-I4: Interne Vorgaben - Verwaltung (Block K); fafb0bdb 2026-12-01 KI-Steuerung: Bedienweg fuer die Voraussetzungen des Planers i |
| leitung | Ansicht | folge | −4 / +7 / ~0 | bewusst | 8800968d 2026-11-09 WP-I2: Live-Prüfung im Schichtfolge-Editor; 3d5435f8 2026-12-03 Abgleich Block 3: 14 Schichtfolge, 03 Hilfe, 06 Lagebild; 02 und 0 |
| leitung | Ansicht | handbuch | −55 / +47 / ~0 | bewusst (W180) | W8 acfe7e40, W3 547c30a0 |
| leitung | Ansicht | hilfe | −8 / +21 / ~0 | bewusst | acfe7e40 2026-12-03 Designumsetzung 02 Handbuch, 03 Hilfe, 07 Zeitachse (Woche waagerecht) |
| leitung | Ansicht | jahr | −63 / +88 / ~0 | bewusst | 4abbb774 2026-12-03 Designumsetzung 01 Ablauf, 06 Lagebild, 10 Jahresansicht (Säulen), 40 |
| leitung | Ansicht | kompetenzen | −3 / +10 / ~0 | bewusst | d25f35da 2026-12-03 Team, Tausch, Belastung: Kartenaufbau nach Referenz 18, 22, 25, 27, 28 |
| leitung | Ansicht | lage | −38 / +48 / ~1 | bewusst (W180) | W8 4abbb774 (Lagebild); Zahlen aus Demobestand |
| leitung | Ansicht | lenkzeiten | −2 / +22 / ~0 | bewusst | eaacd442 2026-12-03 Abnahme: 33 Krankheitswelle dunkel und Reserveband, 30/31 nach Verglei |
| leitung | Ansicht | mitnahme | −14 / +16 / ~0 | bewusst (W180) | W8 4abbb774, W4 fd6682fb |
| leitung | Ansicht | mittel | −4 / +11 / ~0 | bewusst | d25f35da 2026-12-03 Team, Tausch, Belastung: Kartenaufbau nach Referenz 18, 22, 25, 27, 28 |
| leitung | Ansicht | module | −0 / +1 / ~0 | bewusst | neue Ansicht W3 b1746c92 |
| leitung | Ansicht | nachweis | −3 / +6 / ~0 | bewusst | b5d9afd9 2026-12-03 Designabnahme 24–46 (lokal, Live-Codestand e10d5804): Verteilung, Bela |
| leitung | Ansicht | nachweise | −1 / +50 / ~0 | Text | Gruppenzeile („PERSONAL“) entfällt; neu die Wörter „nachweis person stand“ (Spaltenköpfe) |
| leitung | Ansicht | notrufe | −7 / +3 / ~0 | bewusst (W180) | W4 85c23284 |
| leitung | Ansicht | offene | −12 / +10 / ~1 | bewusst | Darstellung W4 85c23284; „0 kämen infrage“: jede freie Person trägt den Hinweis „Geburtsdatum fehlt“ (JArbSchG d8fcf352), Hinweise zählen seit E-19 e9 |
| leitung | Ansicht | personal | −87 / +282 / ~8 | bewusst | be8aeda4 2026-11-09 WP-18: Einladungen — Leitung lädt Person ein, persönlicher Zugangscode; dbc39e5a 2026-12-03 E-16 Oberfläche: Faktorcode in der Ein |
| leitung | Ansicht | plan | −8 / +338 / ~8 | bewusst | d788ad76 2026-11-28 WP-I7 Stufe 3: Planvorschlag übernehmen und zurücknehmen in der Oberfl; d7f5d2d7 2026-11-30 Verbessern: Oberflaeche (Aktionen, Lis |
| leitung | Ansicht | planstand | −21 / +24 / ~0 | bewusst | 1e7c6381 2026-12-03 Betrieb nach Referenz 37, Planstand-Titel mit Monatsknopf nach Referen |
| leitung | Ansicht | pruef | −1183 / +1393 / ~7 | bewusst | d8fcf352 2026-10-22 Fehlendes Geburtsdatum in der Jugendschutzprüfung ist nicht bewertbar,; 47beb292 2026-10-22 Regelregister, Regelbaukasten, Beschäf |
| leitung | Ansicht | quals | −5 / +3 / ~0 | bewusst | „Bedarf je Dienst“, „gedeckt“ W3 30158607; Rubrik weg W3 79c30358 |
| leitung | Ansicht | rechtliches | −33 / +40 / ~0 | bewusst | 8a4686b7 2026-11-07 Rechtstexte: Entwurfshinweis auch bei [ZU_KLAEREN] und Status ENTWURF |
| leitung | Ansicht | selbstplan | −1 / +0 / ~0 | Text | nur die Gruppenzeile („PLANUNG“) über dem Titel entfällt; Inhalt sonst Zahlen/Daten |
| leitung | Ansicht | sonder | −4 / +23 / ~1 | bewusst | 2b877b98 2026-12-03 Funktionen ohne Schalter: D15 Befund 2 (Korrekturformular), D14 Ansich; 408e5ce9 2026-12-03 W2: Folgepunkte zu 3/4 (Team-Auslastun |
| leitung | Ansicht | start | −38 / +108 / ~10 | bewusst | 79c30358 2026-12-03 Rahmen nach Referenz: Seitenkopf ohne Rubrik, Rückgängig/Ansicht im Ko |
| leitung | Ansicht | uebergabe | −16 / +42 / ~17 | bewusst | jetzt erreichbar (Paket „pflege“ im Pilot, W160); Rückblick 7 statt 3 Tage W3 30158607; Einheit und Beschriftung D14 35f776b9 (W8) |
| leitung | Ansicht | untergrenzen | −5 / +4 / ~0 | bewusst | eaacd442 2026-12-03 Abnahme: 33 Krankheitswelle dunkel und Reserveband, 30/31 nach Verglei |
| leitung | Ansicht | verteilung | −177 / +41 / ~0 | bewusst | d25f35da 2026-12-03 Team, Tausch, Belastung: Kartenaufbau nach Referenz 18, 22, 25, 27, 28; 5f9cfb70 2026-11-29 Zeitumstellung im Messfixture, feste U |
| leitung | Ansicht | wuensche | −38 / +46 / ~0 | bewusst | 074cb32a 2026-12-04 W105: 19 einzeiliger Untertitel und Kartenhöhe, axe-Befunde in 19 und ; f402c35d 2026-12-04 W103: Datum und Monat als Pille im Sei |
| leitung | Ansicht | zeitachse | −94 / +71 / ~0 | bewusst | acfe7e40 2026-12-03 Designumsetzung 02 Handbuch, 03 Hilfe, 07 Zeitachse (Woche waagerecht) |
| leitung | Blatt | dienste›Bearbeiten | −1 / +0 / ~0 | Blatt weg (umbenannt) | siehe Schritt 4a |
| leitung | Blatt | dienste›Dienstart anlegen | −1 / +7 / ~0 | bewusst | 4fde0f35 2026-11-13 Abnahme V4 A-4: fehlende Mindestbesetzung ist bei neuen Dienstarten 42; eb8ff323 2026-11-03 WP-20: Einsatzorte je Dienst, Geo-Modi |
| leitung | Blatt | dienste›Frühdienst bearbeiten | −0 / +1 / ~0 | neues Blatt (Text) | Je Dienstart ein eigener Bearbeiten-Dialog, Schlüssel aus dem Knopfnamen (A11y 866eec67); Inhalt Text des Dialogs |
| leitung | Blatt | dienste›Nachtdienst bearbeiten | −0 / +1 / ~0 | neues Blatt (Text) | Je Dienstart ein eigener Bearbeiten-Dialog, Schlüssel aus dem Knopfnamen (A11y 866eec67); Inhalt Text des Dialogs |
| leitung | Blatt | dienste›Objektwache Tag bearbeiten | −0 / +1 / ~0 | neues Blatt (Text) | Je Dienstart ein eigener Bearbeiten-Dialog, Schlüssel aus dem Knopfnamen (A11y 866eec67); Inhalt Text des Dialogs |
| leitung | Blatt | dienste›Rufbereitschaft bearbeiten | −0 / +1 / ~0 | neues Blatt (Text) | Je Dienstart ein eigener Bearbeiten-Dialog, Schlüssel aus dem Knopfnamen (A11y 866eec67); Inhalt Text des Dialogs |
| leitung | Blatt | dienste›Spätdienst bearbeiten | −0 / +1 / ~0 | neues Blatt (Text) | Je Dienstart ein eigener Bearbeiten-Dialog, Schlüssel aus dem Knopfnamen (A11y 866eec67); Inhalt Text des Dialogs |
| leitung | Blatt | kompetenzen›Kompetenz der Art Anlage anlegen | −0 / +1 / ~0 | neues Blatt (Text) | Dialog, Schlüssel aus dem heutigen Knopfnamen (umbenannt bzw. neu erreichbar); Inhalt Text des Dialogs, keine Personendaten über die Rechte hinaus (Schritt 4b) |
| leitung | Blatt | kompetenzen›Kompetenz der Art Gerät anlegen | −0 / +1 / ~0 | neues Blatt (Text) | Dialog, Schlüssel aus dem heutigen Knopfnamen (umbenannt bzw. neu erreichbar); Inhalt Text des Dialogs, keine Personendaten über die Rechte hinaus (Schritt 4b) |
| leitung | Blatt | kompetenzen›Kompetenz der Art Tätigkeit anlegen | −0 / +1 / ~0 | neues Blatt (Text) | Dialog, Schlüssel aus dem heutigen Knopfnamen (umbenannt bzw. neu erreichbar); Inhalt Text des Dialogs, keine Personendaten über die Rechte hinaus (Schritt 4b) |
| leitung | Blatt | meine›Wunschdienste | −35 / +40 / ~0 | bewusst | Tag für Tag dieselben Dienste; Namen der Tage „, im Plan …“ W4 85c23284; Monat blättern W103 f402c35d |
| leitung | Blatt | personal›Importieren | −0 / +4 / ~0 | bewusst | e0ffa6fa 2026-11-30 A2 Import-Schichtzyklus: Prüfung mit Zeitraum im Faden, Plan und Übern; 5d020d7e 2026-11-09 IMP-4: Personalimport Vorschau und Dub |
| leitung | Blatt | personal›Person hinzufügen | −0 / +4 / ~0 | bewusst | 8a4db410 2026-11-09 IMP-1: Auflagen aus dem Datenreview PR #130 |
| leitung | Blatt | sonder›Ersten Einsatz anlegen | −0 / +1 / ~0 | neues Blatt (Text) | Dialog, Schlüssel aus dem heutigen Knopfnamen (umbenannt bzw. neu erreichbar); Inhalt Text des Dialogs, keine Personendaten über die Rechte hinaus (Schritt 4b) |
| leitung | Blatt | start›Daten importieren Personal aus einer Datei | −0 / +1 / ~0 | neues Blatt (Text) | Dialog, Schlüssel aus dem heutigen Knopfnamen (umbenannt bzw. neu erreichbar); Inhalt Text des Dialogs, keine Personendaten über die Rechte hinaus (Schritt 4b) |
| leitung | Blatt | start›Krank melden Krankmeldung erfassen | −0 / +1 / ~0 | neues Blatt (Text) | Dialog, Schlüssel aus dem heutigen Knopfnamen (umbenannt bzw. neu erreichbar); Inhalt Text des Dialogs, keine Personendaten über die Rechte hinaus (Schritt 4b) |
| leitung | Blatt | suche›Person | −0 / +32 / ~0 | bewusst | 47beb292 2026-10-22 Regelregister, Regelbaukasten, Beschäftigungsmodelle, weitere Abwesenh |
| leitung | Blatt | suche›Planungsassistent | −0 / +3 / ~0 | bewusst (W180) | WP-I6 a2ee6377, 1180a854 |
| leitung | Blatt | wuensche›Oktober | −1 / +0 / ~0 | Blatt weg (umbenannt) | siehe Schritt 4a |
| betriebsrat | Ansicht | ablauf | −14 / +19 / ~4 | bewusst (W180) | W8 4abbb774 |
| betriebsrat | Ansicht | aushang | −3 / +3 / ~0 | bewusst | „aushängen bis“ → „bis“ W4 85c23284; Rubrik weg W3 79c30358; Ines Sommer stand schon in der Basis |
| betriebsrat | Ansicht | belastbarkeit | −1 / +0 / ~0 | bewusst | plan.edit.unit, Betriebsrat ohne vollständigen Betrieb (navigation.js); WP-27 914e9f0b |
| betriebsrat | Ansicht | belastung | −197 / +202 / ~0 | bewusst | wie Leitung: W4 b5d9afd9; Zahlen der ersetzten Planwechsel (WP-11 B2) |
| betriebsrat | Ansicht | bereitschaft | −22 / +54 / ~1 | bewusst | db8f8616 2026-12-03 Designumsetzung 29 Prüfung, 30 Untergrenzen, 11 Bereitschaft, 12 Selbs |
| betriebsrat | Ansicht | brauswertung | −0 / +1 / ~0 | bewusst | neue Ansicht WP-27 914e9f0b |
| betriebsrat | Ansicht | brmodule | −0 / +1 / ~0 | bewusst | neue Ansicht W7 4973f9de |
| betriebsrat | Ansicht | buch | −1 / +0 / ~0 | bewusst | plan.edit.unit (33e1cc1d, 2026-10-18); Betriebsrat ohne vollständigen Betrieb |
| betriebsrat | Ansicht | einarbeitung | −1 / +0 / ~0 | Text | nur die Gruppenzeile („PERSONAL“) über dem Titel entfällt; Inhalt sonst Zahlen/Daten |
| betriebsrat | Ansicht | einsatz | −141 / +1 / ~0 | bewusst (F26) | B1 behoben: F26/W171 505a1d88, Hinweis statt stummer Tabelle |
| betriebsrat | Ansicht | einstellungen | −4 / +78 / ~0 | bewusst (+ B4) | B4 W197 7772dbf2: Erklärsatz statt Schalter „Tour beim Anmelden“ beim Code ohne Person; 5bc35063 2026-12-03 R15/A-6: Pausierung der Intelligence bei der Leitung verlangen (WP-I16; 616fe28d 2026-11-04 V4 Phase 2: Palette der Anwendung aus  |
| betriebsrat | Ansicht | handbuch | −55 / +47 / ~0 | bewusst | Kacheln/Liste W8 acfe7e40; Kapitel Import IMP-10 d77b48dc, Branchenmodule; Abschnittsliste des offenen Kapitels entfällt in der Kachelansicht |
| betriebsrat | Ansicht | hilfe | −8 / +21 / ~0 | bewusst | acfe7e40 2026-12-03 Designumsetzung 02 Handbuch, 03 Hilfe, 07 Zeitachse (Woche waagerecht) |
| betriebsrat | Ansicht | jahr | −75 / +5 / ~0 | bewusst (B3 behoben) | BR-Code ohne Einheit: Hinweis statt stummer Liste (W197 0bd4be6b, Regel F26); Säulen W8 4abbb774; zuvor Befund B3 |
| betriebsrat | Ansicht | kompetenzen | −1 / +0 / ~0 | Text | nur die Gruppenzeile („PERSONAL“) über dem Titel entfällt; Inhalt sonst Zahlen/Daten |
| betriebsrat | Ansicht | lage | −68 / +28 / ~1 | bewusst (W180) | Sicht: ec769737, E1 07fd6b35, Positivliste 01734869 |
| betriebsrat | Ansicht | lenkzeiten | −1 / +0 / ~0 | bewusst | OHNE_BR — WP-27 914e9f0b |
| betriebsrat | Ansicht | meine | −20 / +4 / ~0 | bewusst | 07fd6b35 2026-10-30 security: Stempel und Ist-Zeiten nur für die eigene Person, keine Plan |
| betriebsrat | Ansicht | mittel | −1 / +0 / ~0 | bewusst | OHNE_BR — WP-27 914e9f0b |
| betriebsrat | Ansicht | module | −0 / +1 / ~0 | bewusst | neue Ansicht W3 b1746c92 |
| betriebsrat | Ansicht | nachweis | −1 / +0 / ~0 | bewusst | OHNE_BR — WP-27 914e9f0b (ohne Übergaben wäre der Nachweis falsch) |
| betriebsrat | Ansicht | nachweise | −1 / +50 / ~0 | Text | Gruppenzeile („PERSONAL“) entfällt; neu die Wörter „nachweis person stand“ (Spaltenköpfe) |
| betriebsrat | Ansicht | notrufe | −30 / +2 / ~0 | bewusst (W180) | Sicht: notrufe NUR_EIGENE (01734869) |
| betriebsrat | Ansicht | offene | −22 / +7 / ~0 | bewusst (W180) | Sicht: 01734869, E1 07fd6b35; W4 85c23284 |
| betriebsrat | Ansicht | personal | −87 / +181 / ~0 | bewusst (W180) | W3/W4 d25f35da |
| betriebsrat | Ansicht | plan | −8 / +284 / ~8 | bewusst | ae50ba5a 2026-12-03 Monatsplan nach Referenz 08: Kennzahlen über dem Plan, Aktionsleiste m; db8f8616 2026-12-03 Designumsetzung 29 Prüfung, 30 Untergr |
| betriebsrat | Ansicht | planstand | −21 / +24 / ~0 | bewusst | 1e7c6381 2026-12-03 Betrieb nach Referenz 37, Planstand-Titel mit Monatsknopf nach Referen |
| betriebsrat | Ansicht | pruef | −1290 / +82 / ~6 | bewusst | 07fd6b35 2026-10-30 security: Stempel und Ist-Zeiten nur für die eigene Person, keine Plan; a77b14b3 2026-11-02 WP-22: Fachprüfungen auf dem Server (Q |
| betriebsrat | Ansicht | quals | −5 / +3 / ~0 | bewusst (W180) | W3 30158607 |
| betriebsrat | Ansicht | rechtliches | −33 / +40 / ~0 | bewusst | 8a4686b7 2026-11-07 Rechtstexte: Entwurfshinweis auch bei [ZU_KLAEREN] und Status ENTWURF |
| betriebsrat | Ansicht | sonder | −1 / +0 / ~0 | bewusst | OHNE_BR — WP-27 914e9f0b |
| betriebsrat | Ansicht | start | −45 / +100 / ~11 | bewusst (W180) | W3 4af3b191; Sicht 01734869 |
| betriebsrat | Ansicht | uebergabe | −1 / +0 / ~0 | bewusst | Übergabe nur mit plan.edit.unit; Betriebsrat ohne vollständigen Betrieb (sicht.mjs, navigation.js); WP-27 914e9f0b |
| betriebsrat | Ansicht | untergrenzen | −5 / +4 / ~0 | bewusst | eaacd442 2026-12-03 Abnahme: 33 Krankheitswelle dunkel und Reserveband, 30/31 nach Verglei |
| betriebsrat | Ansicht | verteilung | −1 / +0 / ~0 | bewusst | OHNE_BR_KUNDE — P1 Kleingruppenschutz 348096c3 |
| betriebsrat | Ansicht | wuensche | −36 / +45 / ~0 | bewusst | 074cb32a 2026-12-04 W105: 19 einzeiliger Untertitel und Kartenhöhe, axe-Befunde in 19 und ; f402c35d 2026-12-04 W103: Datum und Monat als Pille im Sei |
| betriebsrat | Ansicht | zeitachse | −94 / +71 / ~0 | bewusst | acfe7e40 2026-12-03 Designumsetzung 02 Handbuch, 03 Hilfe, 07 Zeitachse (Woche waagerecht) |
| betriebsrat | Blatt | einstellungen›Tour beim Anmelden | −1 / +0 / ~0 | Blatt weg (bewusst, B4) | BR-Code ohne Person: statt des wirkungslosen Schalters ein Erklärsatz, „Starten“ bleibt (W197 7772dbf2) |
| betriebsrat | Blatt | lage›Regel prüfen: Sachkunde §34a 29.09. | −0 / +1 / ~0 | neues Blatt (Text) | Tagesdetail aus der Lage, Schlüssel aus dem Knopfnamen; Text mit H1 (W197 0bd4be6b) |
| betriebsrat | Blatt | meine›Krank melden | −1 / +1 / ~0 | bewusst | 33abc8f3 2026-11-11 RB-2: Krankmeldung in zwei Stufen (vorläufig Schichtverantwortung, end |
| betriebsrat | Blatt | meine›Wunschdienste | −33 / +37 / ~0 | bewusst (W180) | W103 f402c35d, W4 85c23284 |
| betriebsrat | Blatt | start›Krank melden Krankmeldung erfassen | −0 / +1 / ~0 | neues Blatt (Text) | Dialog, Schlüssel aus dem heutigen Knopfnamen (umbenannt bzw. neu erreichbar); Inhalt Text des Dialogs, keine Personendaten über die Rechte hinaus (Schritt 4b) |
| betriebsrat | Blatt | suche›heute | −3 / +1 / ~0 | Text (bewusst) + H1 | Satz mit „Notizen“ entfällt bewusst (Knopf an `plan.edit.unit` gebunden, 33e1cc1d); „Nur zur Ansicht. Einteilungen ändert die Planung.“ statt des Ziehen-Satzes (H1, W197 0bd4be6b) |
| betriebsrat | Blatt | wuensche›Oktober | −1 / +0 / ~0 | Blatt weg (umbenannt) | siehe Schritt 4a |
| betriebsrat | Navigation | — | −1 / +0 / ~0 | bewusst | Zähler zählt kritische Befunde; alle 654 waren „Ruhepause zu kurz“ aus Ist-Zeiten. Ist-Zeiten nur für die eigene Person, nie Plan als Ersatz: ec769737 |
| mitarbeiter | Ansicht | anliegen | −2 / +2 / ~0 | bewusst | Oktober nicht freigegeben: Entwürfe gehen nicht an Beschäftigte (WP-23 4af22765, 6baeeca5); personTag meldet quelle „entwurf“ ohne Dienst |
| mitarbeiter | Ansicht | heute | −9 / +35 / ~0 | bewusst | 37acc8f0 2026-10-30 feat: Geo V1 — Standortprüfung beim Stempeln mit Schalter, Genauigkeit |
| mitarbeiter | Ansicht | mehr | −2 / +11 / ~0 | bewusst | 458e4291 2026-11-05 V4: Erscheinungsbild einheitlich wählbar (Betreiber, Beschäftigte), ke; bb0b41ab 2026-12-03 W9-B2: „Kalender abonnieren“ am Telefo |
| mitarbeiter | Ansicht | plan | −62 / +22 / ~2 | bewusst + B2 behoben | W8 acfe7e40; B2 65e867f8 (Woche), 5b5497b2/52732e78/65bde669/ab031dbf (Monat) |
| mitarbeiter | Blatt | anliegen›Krank melden | −1 / +1 / ~0 | bewusst | 33abc8f3 2026-11-11 RB-2: Krankmeldung in zwei Stufen (vorläufig Schichtverantwortung, end |
| mitarbeiter | Blatt | kopf›Mitteilungen | −1 / +0 / ~0 | Blatt weg (umbenannt) | siehe Schritt 4a |
| mitarbeiter | Blatt | mehr›Benachrichtigungen E-Mail und Gerät einstellen | −1 / +15 / ~0 | bewusst | 5bc35063 2026-12-03 R15/A-6: Pausierung der Intelligence bei der Leitung verlangen (WP-I16; 85c617cc 2026-12-03 E-13: Review W10 M-4 und Bestätigungsa |
| mitarbeiter | Blatt | mehr›Hilfe anfordern Notruf an die Schichtverantwortung | −1 / +1 / ~0 | bewusst | 33e1cc1d 2026-10-18 fix: Mitarbeiter-Self-Service im Frontend korrekt anbinden |
| mitarbeiter | Blatt | plan›DI 29 Sep Objektwache Tag 06:00 – 16:00 · 10,0 h Objekt Nord | −1 / +0 / ~0 | Blatt weg (umbenannt) | siehe Schritt 4a |
| mitarbeiter | Blatt | plan›Di 29 Objektwache Tag 06:00–16:00 | −0 / +1 / ~0 | neues Blatt (Text) | Tagesblatt der Telefonwoche (W8 acfe7e40), Schlüssel aus Tag und Dienst; Inhalt Text |
| mitarbeiter | Blatt | plan›Mi 30 Objektwache Tag 06:00–16:00 | −0 / +1 / ~0 | neues Blatt (Text) | Tagesblatt der Telefonwoche (W8 acfe7e40), Schlüssel aus Tag und Dienst; Inhalt Text |
| mitarbeiter | Blatt | plan›Mo 28 Objektwache Tag 06:00–16:00 | −0 / +1 / ~0 | neues Blatt (Text) | Tagesblatt der Telefonwoche (W8 acfe7e40), Schlüssel aus Tag und Dienst; Inhalt Text |
| betreiber | Ansicht | adressen | −1 / +0 / ~0 | Text | nur die Gruppenzeile („BETREIBER“) über dem Titel entfällt; Inhalt sonst Zahlen/Daten |
| betreiber | Ansicht | demos | −0 / +1 / ~0 | Basislücke | Ansicht seit de557a3f/736e4e42 (2026-09-14), fehlte in jeder Basisfassung |
| betreiber | Ansicht | mandanten | −0 / +0 / ~6 | nur Zahlen/Daten | nur Zahlen, Daten oder Kürzel (Zähler der Mandantenliste); Folge geänderter Regeln/Rechenwege |
| betreiber | Ansicht | mandanten›Details | −5 / +5 / ~3 | bewusst (W180) | Sicht D1 2c5ed240; 8d4e5565, 0e5aa0bf, 47af5619 |
| betreiber | Ansicht | neu | −1 / +3 / ~0 | bewusst | ce687f1e 2026-11-07 SI-P6: Betreiber-Leitungscodes nur mit frischer Anmeldung und frischem |
| betreiber | Ansicht | pakete | −34 / +38 / ~1 | bewusst | Paketzustände und Pilot G9 097f9778 (WP-19.0b); „Pilot – freigeschaltet, nicht berechnet“, weil „pflege“ (Zustand 3) nur im Pilot zubuchbar ist (W160) |
| betreiber | Ansicht | rechner | −4 / +3 / ~4 | bewusst | 47af5619 2026-12-03 Leistungszeilen nur belegt bewerben, zentraler Freigabestand, Vertrags |
| betreiber | Ansicht | selbststarts | −2 / +19 / ~0 | bewusst | 13a20b6a 2026-12-04 W55 Verwalterschlüssel 90 Tage (Betreiberentscheidung 04.12. Nr. 5): n |
| betreiber | Ansicht | tarife | −16 / +19 / ~0 | bewusst | eb950872 2026-12-03 Preisquelle Schritt 2: Verdrahtung, W14 L-4, Intelligence-Stufe, Websi |
| betreiber | Ansicht | zweifaktor | −0 / +1 / ~0 | bewusst | neue Ansicht WP-32 dde2b796 |

## Schritt 4a: Keine weggefallenen Funktionen

Geprüft wurden drei Dinge:
1. Jeder Knopf der alten Basis, ob seine Wörter in derselben Ansicht noch als Knopf oder Text stehen (Normalisierung von
   Zahlen, Glyphen und „öffnen“).
2. Jede Ansicht und jedes Blatt, ob sie noch erreichbar sind.
3. Die Navigation.

Was übrig blieb, wurde einzeln gelesen.

| Was fehlt | Rolle | Wo es jetzt ist bzw. warum | Beleg |
|---|---|---|---|
| Acht Ansichten nicht erreichbar: Übergabe, Belastbarkeit, Dienstbuch, Lenkzeiten, Betriebsmittel, Leistungsnachweis, Sondereinsätze, Verteilung | Betriebsrat | Beschlossene Rechte-Einschränkung, keine verlorene Funktion | WP-27 914e9f0b, P1 348096c3 (`plan.edit.unit`) |
| „Dienstbuch öffnen“ (Start), „Übernehme ich“ (Notrufe), Einsprung-Meldungen (Offene), Pausenbefunde (Lage, Prüfung), Zähler „Prüfung: 654“ | Betriebsrat | Positivliste und Ist-Zeiten nur eigene, Rechte-Einschränkung | 01734869, ec769737, E1 07fd6b35 |
| „607 kritische Befunde … Ruhepause zu kurz — Sommer“ auf „Heute“ | Mitarbeiter | Befunde anderer Personen; heute nicht mehr sichtbar, Rechte-Einschränkung | ec769737, E1 07fd6b35 |
| Blatt `dienste›Bearbeiten` | Leitung | Je Dienstart ein eigenes Blatt „… bearbeiten“ (Knopfnamen) | A11y 866eec67, Daten/Zahlen in W160 |
| „Weiter/Zurück“ und Blatt `wuensche›Oktober` | Leitung, Betriebsrat | „Nächster/vorheriger Monat“ als Pille | W103 f402c35d |
| „Regel hinzufügen“, „Entfernen“ (Abrechnung) | Leitung | Hinter „Regeln bearbeiten“ | W4 1049a914 (W180) |
| „PPP-RL Psychiatrie“, „Pflegepersonaluntergrenzen“ | Leitung | Reiter heißen „PPP-RL“ und „PpUGV“ | W8 4abbb774 |
| Handbuch-Knöpfe „n Abschnitte“, „… offen“ | alle | Kacheln und Liste | W8 acfe7e40, W3 547c30a0 |
| Zeitachse „X von Y besetzt · Namen“ | Leitung, Betriebsrat | Zeilen je Person statt Sammelknopf | Designumsetzung acfe7e40 |
| Telefon: Tagesknöpfe Oktober/November | Mitarbeiter | Wochenansicht mit „nächste/vorige Woche“ | W8 acfe7e40 |
| Blatt `kopf›Mitteilungen` | Mitarbeiter | Unter „Mehr“: „Mitteilungen keine neuen“ | W8 4abbb774 (46 Telefon Mehr) |
| Blatt `einstellungen›Tour beim Anmelden` | Betriebsrat (Code ohne Person) | Bewusst (B4): Ohne Personenbezug startet die Tour nicht von selbst; statt des wirkungslosen Schalters steht ein Erklärsatz, „Starten“ bleibt. Mit Person ist der Schalter unverändert da | W197 7772dbf2 |
| Satz mit „Notizen“ im Tagesblatt `suche›heute` | Betriebsrat | Bewusst entfallen: Der Notizen-Knopf ist an `plan.edit.unit` gebunden („Tagesnotizen sind Planungswissen“, `src/ansichten/tagesdetail.jsx:75-76`); der rein lesende BR-Code hat dieses Recht nicht | 33e1cc1d 2026-10-18 „Mitarbeiter-Self-Service im Frontend korrekt anbinden“ |
| Personen in der Jahresansicht | Betriebsrat (Code ohne Person) | Regel F26: eingeräumte Einheit oder Hinweis (B3 behoben) | 0bd4be6b |

Ergebnis: Keine Funktion fehlt. Alles andere ist umbenannt, verlegt oder eine beschlossene
Rechte-Einschränkung.

## Schritt 4b: Keine verschlechterte Berechtigungsprüfung

Frage: Gibt eine Abweichung einer Rolle **mehr** Daten als in der alten Basis? Geprüft für Betriebsrat, Mitarbeiter
und Betreiber. Die Leitung hat Vollzugriff auf ihren Betrieb.

1. **Personen.** Als Personenliste dienen die 86 Personen aus dem Leitungsmonatsplan. Für jede Rolle wurde verglichen,
   welche davon irgendwo (Text, Knopf, Kopf, Feld) vorkommen, in der alten Basis und im neuen Stand.

   | Rolle | Basis | neu | nur neu |
   |---|---|---|---|
   | Betriebsrat | 86 | 86 | 0 |
   | Mitarbeiter | 5 | 5 | 0 |
   | Betreiber | 0 | 0 | 0 |

   Keine Rolle sieht eine Person, die sie vorher nicht sah.
2. **Neue Wörter je Rolle.** Gelesen wurden alle Wörter, die die Rolle nur im neuen Stand sieht (Betriebsrat 352,
   Mitarbeiter 52, Betreiber 163), mit der Ansicht, in der sie stehen. Datenkategorien darunter:
   - **Betriebsrat:**
     - Ist-Stunden, Sonntagsdienste und Summen in `brauswertung`: Aggregate je Monat und Gruppe, erst ab fünf Personen
       (WP-27, beschlossen).
     - Modulübersicht `brmodule` (W7 4973f9de): Beschreibungen, keine Personendaten.
     - Im Monatsplan „161 Hinweise“, „keine Verstöße“, „Ist-Daten für diese Rolle nicht verfügbar“: eine Zahl statt der
       früheren Einzelbefunde (−1290 in `pruef`).
     - Eigener Dienst auf der Startseite.
     - Rechtstexte und Einstellungserklärungen.
   - **Mitarbeiter:** „Stunden im Monat“ (eigenes Konto), Benachrichtigungs- und Darstellungseinstellungen, eigener
     Hilferuf.
   - **Betreiber:**
     - Zweiter Faktor (`zweifaktor`, WP-32 dde2b796).
     - Demozugänge (Basislücke, laufabhängige Kennungen maskiert).
     - Tarif-, Paket- und Pilottexte (8d4e5565, 0e5aa0bf, 47af5619).
     - Keine Personendaten eines Betriebs; der Standort steht ohne Bundesland (D1 2c5ed240).
3. **Einzeln geprüft:**
   - **Betriebsrat, Monatsplan** (−8/+284 verschiedene Einträge). Die Basis zeigte Schichtgruppen, heute stehen Zeilen
     je Person (Name, Funktion, Dienste je Tag, ae50ba5a). Das sind keine neuen Daten:
     - Der Betriebsrat sah dieselben Personen mit ihren Diensten schon in der alten Basis, in `zeitachse` („Frühdienst …
       besetzt · Sommer, Ahrens, Yildiz“), `belastung` (Dienste je Person), `personal` und `einsatz`.
     - Gegenüber der Leitung fehlen ihm Stunden, Verstöße und alle Planungsknöpfe.
     - Der Server liefert ihm seit 01734869 weniger Felder als zur Zeit der Basis.
   - **Betriebsrat, neues Blatt `lage›Regel prüfen: Sachkunde §34a`:** Tagesbesetzung mit Namen und Abwesenden eines
     Tages. Beides sah er schon in der Basis (Monatsplan und Zeitachse, Abwesenheitskacheln auf der Startseite).
   - **Hinweis H1, kein Rechtebefund, behoben (0bd4be6b):** Das Tagesblatt nannte auch dem rein lesenden Betriebsrat
     den Satz „Personen lassen sich zwischen den Spalten … ziehen“. Schreiben verhindert der Server. Jetzt steht der
     Satz nur mit `plan.edit.unit`; ohne steht „Nur zur Ansicht. Einteilungen ändert die Planung.“
4. **Serverseitige Sicht seit der Basis:** Die in `VERGLEICH-2026-12-05.md` belegten Änderungen an
   `server/lib/sicht.mjs` und `rechte.mjs` seit 2026-09-30 **verengen** die Sicht. Die Oberflächenprüfung in den
   Punkten 1 bis 3 zeigt keine Erweiterung. Die Änderungen:
   - Positivliste 01734869;
   - Ist-Zeiten nur eigene, E1 07fd6b35;
   - Betreiber-Positivkatalog D1 2c5ed240;
   - F26 505a1d88;
   - F32 0e2116b5 (hinter Schalter, aus).

   Im Lauf ist kein Schalter an.

Ergebnis: Keine Abweichung gibt einer Rolle mehr Daten. Kein Rechtebefund. Der Texthinweis H1 ist behoben. B3 zeigt
dem Betriebsrat ohne Einheit weniger als vorher (keine Einheitenwahl), nie mehr.

## Schritt 5: Dateien und Umschalten

- **Neue Basis:** `pruefungen/basis/vergleich-2026-12-05.json`, byte-gleich mit `stand.json` beider Läufe (SHA-256
  `74286624…`, Läufe 5 und 6). Die Kandidaten `757b5246…` (B3) und `fe2d1f12…` (B4) sind vor dem Umschalten ersetzt.
- **Alte Basis:** `pruefungen/basis/vergleich.json` (SHA-256 `f349d4dd…`) bleibt unverändert und dauerhaft erhalten.
- **Test:** `pruefungen/w197-basis-neu.test.js` (in `pruefung:querschnitt`) pinnt:
  - beide Prüfsummen;
  - das Format;
  - dass Vergleich und Laufwerkzeug noch die alte Basis lesen;
  - dass die neue Basis die beschlossenen Änderungen enthält (F26-Hinweis, B2, F31 a, F8, B3, H1, B4);
  - die Rechte-Einschränkungen (acht BR-Ansichten nicht erreichbar, keine fremden Notrufe).
- **Umschalt-Commit:** getrennt auf `w197/f33-umschalten` (11dba3e1, nachgezogen auf den Kandidaten `74286624…`),
  **nicht integrieren vor Freigabe**. Er stellt um:
  - `BASISDATEI` in `pruefungen/vergleich.mjs`;
  - `EINGABEN` in `werkzeug/vergleich-lauf.mjs`;
  - den Basispfad in `werkzeug/vergleich-bloecke.mjs`;
  - die Tests w158 (aktive Basis gegen den Quelltext), w180 (Eingabenliste) und w197 (Erwartung umgekehrt). Keine
    Assertion entfällt.

  Gegenprobe dort (Lauf 6): 165 geprüft, 0 mit Unterschieden, Exit 0. Die Gegenprobe läuft mit `--vergleiche` aus dem gespeicherten Stand, ohne
  Browser. Gezählt wird die Vereinigung beider Seiten: alte Basis 147 Einträge, neue 165, zusammen 171. Gegen die neue
  Basis sind es 165, weil die sechs Blätter wegfallen, die nur die alte Basis hatte:
  - `dienste›Bearbeiten`;
  - zweimal `wuensche›Oktober`;
  - `einstellungen›Tour beim Anmelden`;
  - `kopf›Mitteilungen`;
  - ein altes Telefon-Tagesblatt.
- **E-8-Bündel:** nicht berührt.

## Offen vor dem Umschalten

B3 und H1 sind behoben (0bd4be6b), B4 und „ALLE“ ebenfalls (7772dbf2). Der Kandidat ist ersetzt (7ab55a58).
Die Grenze der Basis (Schichtverantwortung, Planung, BR mit Person bzw. Einheit nicht erfasst) bleibt bestehen.

1. **Unabhängige abschließende Prüfung (Opus).**
2. **Freigabe**, dann `w197/f33-umschalten` integrieren.
