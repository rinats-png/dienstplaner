# Oberflächenvergleich gegen die Basis vom 2026-09-30 (W159, 2026-12-05)

Auftrag (Koordinator): `npm run pruefung:vergleich` einmal vollständig gegen einen lokalen Entwicklungsserver laufen
lassen, mit synthetischen Daten, auf dem Stand `origin/w158/vergleich-skript`. Die Abweichungen zur Basis sollen je
Ansicht aufgelistet und eingeordnet werden: gewollt (mit WP- oder W-Nummer belegt) oder unerklärt. Die Basis wird
nicht erneuert; der Vorschlag dafür liegt als eigener, nicht gepushter Commit vor. Unerklärtes wird als Befund
gemeldet, nicht behoben.

## Lauf

- Ort: nur lokal. `node server.mjs` auf Port 3571 mit Wegwerfablage (`CENTRIC_DATEN`, `CENTRIC_ZUSTAND` im
  Scratchpad), Vite auf Port 5571. Kein Zugriff auf Staging oder Produktion, alle Schalter aus.
- Daten: synthetisch. Demo-Bestand und Vergleichs-Seed (`pruefungen/testdaten.mjs`) unter fester Uhr
  2026-09-29 09:00 Berlin. Der Server lief mit derselben Uhr (`e2e/uhr-vorlauf.mjs`).
- Ergebnis: 181 Ansichten und Blätter geprüft, **141 mit Unterschieden**, Exit 1. Das ist das erwartete Rot.
  Dauer 365 s.
  - Leitung: 46 Ansichten, 36 Blätter.
  - Betriebsrat: 46 Ansichten, 15 Blätter.
  - Telefon (Beschäftigte): 4 Ansichten, 16 Blätter.
  - Betreiber: 11 Ansichten, 1 Blatt.

### Was am Skript nötig war, damit es überhaupt läuft (Commit „W159: pruefung:vergleich läuft wieder …“)

Der Vergleich selbst ist unverändert. Die Basis ist unverändert. Nur die Vorbereitung musste an den heutigen Server
angepasst werden.

1. **Raum einrichten.** Ein leerer Raum wird nicht mehr vom ersten Kundenclient befüllt (ad04aed2, 2026-10-18).
   Jetzt legt der Betreiber ihn über „Demo-Bestand anlegen“ an. Danach entstehen alle Kundencodes, bevor sich ein
   Kunde anmeldet, denn mit der ersten Kundensitzung sperrt der Kundenraumschutz neue Zugänge.
2. **Leitungscode an eine Person binden.** Ein Leitungscode ohne Person öffnet keinen Zugang mehr (E-D1 / Befund
   F-0, 227f633e). Der Code ist jetzt an die erste Leitung des Beispielbetriebs gebunden (Ines Sommer). Das ist
   dieselbe Person, die die Vorbereitung in den Schichtdienst setzt.
3. **Planwechsel des Seeds.** Der Server sperrt seit WP-11 B2 (23e2bc7f) Änderungen mit neuem Regelbefund. Die
   Planwechsel des Seeds erzeugen einen Ruhezeitbefund (Schäfer, 01.09.). Das Skript meldet die Sperre und speichert
   ohne die Planwechsel; das Planstand-Abbild bleibt.
4. **Paket „pflege“.** Der Server bucht es seit G9 (097f9778, WP-19.0b) ohne Abrechnungsgrund nicht, und zwar ohne
   Fehlermeldung. Das Skript gibt nur einen Hinweis aus; der Vergleich zeigt die Folge („Übergabe“ nicht erreichbar).

Die Anpassungen 2 bis 4 erzeugen selbst Unterschiede. Sie sind in der Tabelle als „enthält Folgen des Laufs“ bzw.
„Lauf (W159)“ markiert:
- „Ines Sommer“ steht jetzt als Verfasserin und Person.
- Der Befund „Ruhezeit unterschritten — Schäfer“ fehlt.
- „Übergabe“ fehlt.

## Einordnung (141 Blöcke)

| Einordnung | Blöcke | Bedeutung |
|---|---|---|
| gewollt | 68 | Markante neue oder fehlende Texte gehen auf einen Commit seit der Basis zurück (`git log -S`, Verschiebe-Commits WP-39 nicht als Beleg gezählt), oder Zugriff bzw. Ansicht ist mit WP/W belegt |
| Daten/Zahlen | 41 | Nur Zahlen, Daten oder Kürzel verschieden; Folge geänderter Regeln und Rechenwege (z. B. JArbSchG-Prüfung d8fcf352, „Warnen statt sperren“ E-19 e913e979, Regelregister 47beb292), nicht einzeln belegt |
| nicht einzeln belegt | 28 | Zusammengesetzte Texte (Initialen/Avatare vor Namen, Zeitformate), deren Bausteine sich geändert haben. Stichproben passen zur V4-/Designumsetzung, ein Commit je Zeile ist nicht nachgewiesen |
| Lauf (W159) | 1 | Übergabe (Leitung), siehe oben |
| unerklärt | 3 | Befunde unten |

**Gewollt und eindeutig belegt** sind vor allem diese Gruppen:
- **Betriebsrat.** Acht Ansichten sind nicht mehr erreichbar: Übergabe, Belastbarkeit, Dienstbuch, Lenkzeiten,
  Betriebsmittel, Leistungsnachweis, Sondereinsätze, Verteilung (WP-27 914e9f0b, P1 348096c3, `plan.edit.unit`).
  Die Prüfung zeigt ihm nur noch Aggregate (−1290 Zeilen, WP-27).
- **Neue Ansichten:**
  - `brauswertung` (WP-27);
  - `brmodule` (W7 4973f9de);
  - `module` (W3 b1746c92);
  - Betreiber `zweifaktor` (WP-32 dde2b796).
- **Seitenkopf ohne Rubrik.** „PERSONAL“, „PLANUNG“ und „BETREIBER“ fehlen über den Titeln (W3 79c30358,
  2026-12-03).
- **Prüfung:**
  - 82 neue Befunde „JArbSchG (Geburtsdatum)“ (d8fcf352);
  - Sachkunde „warnt“ statt „sperrt“ (E-19 e913e979);
  - Regelkennungen wie AZ-PAUSE-01 (47beb292);
  - Gesamtzahl 1410 → 1493.
- **Designumsetzung W4/W155–W157 2026-12-03 bis 05.** Dazu gehören Ablauf, Lagebild, Jahresansicht, Belastbarkeit,
  Untergrenzen, Bereitschaft, Notrufe (Notiz in derselben Zeile) und Nachweise (Tabelle).

## Befunde (unerklärt, nicht behoben)

1. **Betriebsrat, Zähler in der Navigation.** Der Zähler „Prüfung: 654“ fehlt. Ich habe keinen Commit gefunden, der
   den Zähler für den Betriebsrat abschaltet. Naheliegend ist WP-27 (nur Aggregate), nachgewiesen ist es nicht.
2. **Telefon, Anliegen.** Die Tauschanfrage vom 08.10. zeigt nur noch „08.10.“; in der Basis stand
   „08.10. · Nachtdienst“. Die Anfrage vom 30.09. zeigt ihren Dienst weiterhin. Ungeklärt ist, ob sich die Daten
   (Oktoberplan) oder die Darstellung geändert haben.
3. **Betreiber, „Demozugänge“.** Die Ansicht ist neu erfasst, ihr Navigationseintrag besteht aber seit de557a3f
   (2026-09-14), also schon vor der Basis. Warum sie in der Basis fehlt, ist nicht belegt.

Dazu kommen die 28 „nicht einzeln belegten“ Blöcke. Ich halte sie für Darstellung (Avatare, Zusammensetzung), habe
das aber nur in Stichproben geprüft, nicht Zeile für Zeile.

## Vorschlag Basis (nicht gepusht)

Die erneuerte Basis liegt lokal im Zweig `w159/basis-vorschlag`, als ein Commit auf diesem Bericht. Erzeugt ist sie
aus genau dem hier verglichenen Stand (`--basis --vergleiche=<stand.json>`), ohne zweiten Browserlauf. Sie enthält die
Folgen des Laufs (Leitung personengebunden, ohne Planwechsel, ohne Übergabe). Wer die Basis übernimmt, übernimmt diese
Vorbereitung als neuen Normalzustand. Die Entscheidung liegt beim Koordinator.

## Tabelle je Rolle und Ansicht/Blatt

Spalte „−/+/~“: fehlende, neue und in der Zahl geänderte Einträge (Text, Knöpfe, Felder, Tabellenköpfe). Das
vollständige Protokoll des Laufs ist nicht versioniert. Es lässt sich mit `--vergleiche` aus dem Stand erneut
erzeugen.

| Rolle | Art | Ansicht/Blatt | −/+/~ | Einordnung | Beleg |
|---|---|---|---|---|---|
| leitung | Ansicht | ablauf | −10 / +10 / ~0 | gewollt | 4abbb774 2026-12-03 Designumsetzung 01 Ablauf, 06 Lagebild, 10 Jahresansicht (Säulen), 40  |
| leitung | Ansicht | abrechnung | −41 / +27 / ~7 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): September 2026 · Was die Lohnstelle braucht — und  / Zuschlagswert in Stunden · 86 Personen |
| leitung | Ansicht | antraege | −8 / +11 / ~2 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): MA Ahrens, Mehmet Schichtgruppe 1 Tausch · 08.10.  / MA Ahrens, Mehmet Schichtgruppe 1 Schulung · 11.10 |
| leitung | Ansicht | aushang | −4 / +9 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Aushang „Neuer Ablauf bei der Schlüsselübergabe“ a / Ines Sommer · 10.9.2026, 09:00:00 · bis 20.09.2026 · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| leitung | Ansicht | belastbarkeit | −19 / +27 / ~23 | gewollt | db8f8616 2026-12-03 Designumsetzung 29 Prüfung, 30 Untergrenzen, 11 Bereitschaft, 12 Selbs; eaacd442 2026-12-03 Abnahme: 33 Krankheitswelle dunkel und Reserveband, 30/31 nach Verglei |
| leitung | Ansicht | belastung | −197 / +208 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): DD Dominik Dietrich 17 Dienste · 41 % nachts · Ser / HH Hakan Hoffmann 17 Dienste · 35 % nachts · Serie · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| leitung | Ansicht | bereitschaft | −22 / +61 / ~1 | gewollt | db8f8616 2026-12-03 Designumsetzung 29 Prüfung, 30 Untergrenzen, 11 Bereitschaft, 12 Selbs |
| leitung | Ansicht | betrieb | −5 / +143 / ~11 | gewollt | 400ef1da 2026-11-03 Oberfläche: Review-Auflagen A2, A4, L1, L6 und Schalter „Stempeln ohne; 8821c9d1 2026-11-02 Nachprüfung WP-11: § 14 Abs. 2 JArbSchG (ab 16 bis 23 Uhr), verwendete; 37acc8f0 2026-10-30 feat: Geo V1 — Standortprüfung beim Stempeln mit Schalter, Genauigkeit |
| leitung | Ansicht | boerse | −7 / +10 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): eingestellt 28.9.2026, 09:15:00 / eingestellt 28.9.2026, 09:15:00 · 2 Meldungen |
| leitung | Ansicht | brauswertung | −0 / +1 / ~0 | gewollt | neue Ansicht WP-27 914e9f0b |
| leitung | Ansicht | brmodule | −0 / +1 / ~0 | gewollt | neue Ansicht W7 4973f9de |
| leitung | Ansicht | buch | −4 / +13 / ~2 | gewollt | 074cb32a 2026-12-04 W105: 19 einzeiliger Untertitel und Kartenhöhe, axe-Befunde in 19 und  · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| leitung | Ansicht | datenschutz | −14 / +28 / ~0 | gewollt | 18a73041 2026-12-04 W70 Designabnahme 41 Datenschutz und 42 Rechtliches: Abweichung -> ger; 49fb8776 2026-12-03 W9-Lohn 1: Lohnunterlagen als eigene Aufbewahrungsklasse, fail-safe bi |
| leitung | Ansicht | dienste | −3 / +23 / ~2 | gewollt | 4a208ab4 2026-12-03 E-15 Schritt 4: Bereichsumschalter auf der Startseite, Kacheln je Einh; 1049a914 2026-12-03 Kopfknopf als dunkle Pille, Verwaltung 36/38/41/42 nach Referenz (W4) |
| leitung | Ansicht | einarbeitung | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Ansicht | einsatz | −318 / +318 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): PF · Baumann, Mehmet am 28.09.: Objektwache Tag / PF · Baumann, Nadine am 25.09.: Objektwache Tag · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| leitung | Ansicht | einstellungen | −4 / +156 / ~0 | gewollt | f38ce415 2026-11-10 WP-I4: Interne Vorgaben - Verwaltung (Block K); fafb0bdb 2026-12-01 KI-Steuerung: Bedienweg fuer die Voraussetzungen des Planers in den Ei; 616fe28d 2026-11-04 V4 Phase 2: Palette der Anwendung aus den Tokens, Themenwahl in App un |
| leitung | Ansicht | folge | −4 / +7 / ~0 | gewollt | 8800968d 2026-11-09 WP-I2: Live-Prüfung im Schichtfolge-Editor; 3d5435f8 2026-12-03 Abgleich Block 3: 14 Schichtfolge, 03 Hilfe, 06 Lagebild; 02 und 08 bl |
| leitung | Ansicht | handbuch | −55 / +45 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): 10 Minuten 11. Import von Personal- und Schichtdat / 20 bis 60 Minuten 3. Schritt 2 — Personal anlegen  |
| leitung | Ansicht | hilfe | −8 / +21 / ~0 | gewollt | acfe7e40 2026-12-03 Designumsetzung 02 Handbuch, 03 Hilfe, 07 Zeitachse (Woche waagerecht) |
| leitung | Ansicht | jahr | −63 / +88 / ~0 | gewollt | 4abbb774 2026-12-03 Designumsetzung 01 Ablauf, 06 Lagebild, 10 Jahresansicht (Säulen), 40  · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| leitung | Ansicht | kompetenzen | −3 / +10 / ~0 | gewollt | d25f35da 2026-12-03 Team, Tausch, Belastung: Kartenaufbau nach Referenz 18, 22, 25, 27, 28 |
| leitung | Ansicht | lage | −38 / +48 / ~1 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): PF Objektwache Tag 06:00–16:00 vollständig 4/4 bes / N Nachtdienst 21:30–07:15 vollständig 16/6 besetzt |
| leitung | Ansicht | lenkzeiten | −2 / +22 / ~0 | gewollt | eaacd442 2026-12-03 Abnahme: 33 Krankheitswelle dunkel und Reserveband, 30/31 nach Verglei |
| leitung | Ansicht | mitnahme | −14 / +16 / ~1 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Wenn du dein Passwort änderst oder die Sicherheit  / Der Dienstplan: Ausgeschrieben Tag für Tag. In CEN |
| leitung | Ansicht | mittel | −4 / +11 / ~0 | gewollt | d25f35da 2026-12-03 Team, Tausch, Belastung: Kartenaufbau nach Referenz 18, 22, 25, 27, 28 |
| leitung | Ansicht | module | −0 / +1 / ~0 | gewollt | neue Ansicht W3 b1746c92 |
| leitung | Ansicht | nachweis | −3 / +6 / ~0 | gewollt | b5d9afd9 2026-12-03 Designabnahme 24–46 (lokal, Live-Codestand e10d5804): Verteilung, Bela |
| leitung | Ansicht | nachweise | −1 / +50 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Ansicht | notrufe | −7 / +3 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Lars Yildiz · Nachtdienst · Leitstelle · „Person i / Mehmet Baumann · Nachtdienst · Leitstelle · „Sturz |
| leitung | Ansicht | offene | −12 / +10 / ~2 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Frühdienst · Fr, 2. Oktober 2026 / AUSGESCHRIEBEN · 2 |
| leitung | Ansicht | personal | −87 / +282 / ~6 | gewollt | be8aeda4 2026-11-09 WP-18: Einladungen — Leitung lädt Person ein, persönlicher Zugangscode; dbc39e5a 2026-12-03 E-16 Oberfläche: Faktorcode in der Einladungsmaske, Gerätewechsel am K · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| leitung | Ansicht | plan | −8 / +337 / ~4 | gewollt | d788ad76 2026-11-28 WP-I7 Stufe 3: Planvorschlag übernehmen und zurücknehmen in der Oberfl; d7f5d2d7 2026-11-30 Verbessern: Oberflaeche (Aktionen, Liste der Ruecknahmen, Komponente),; af1ed4e2 2026-11-28 WP-I7 Teil 6, Planer-Oberfläche Stufe 1: Planer-Schalter, Betriebsmodu · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| leitung | Ansicht | planstand | −22 / +15 / ~4 | gewollt | 1e7c6381 2026-12-03 Betrieb nach Referenz 37, Planstand-Titel mit Monatsknopf nach Referen |
| leitung | Ansicht | pruef | −1181 / +1399 / ~5 | gewollt | d8fcf352 2026-10-22 Fehlendes Geburtsdatum in der Jugendschutzprüfung ist nicht bewertbar,; 47beb292 2026-10-22 Regelregister, Regelbaukasten, Beschäftigungsmodelle, weitere Abwesenh · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| leitung | Ansicht | quals | −5 / +3 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): 82 Personen · Bedarf je Dienst 5 / 28 Personen · Bedarf je Dienst 1 |
| leitung | Ansicht | rechtliches | −33 / +40 / ~0 | gewollt | 8a4686b7 2026-11-07 Rechtstexte: Entwurfshinweis auch bei [ZU_KLAEREN] und Status ENTWURF  |
| leitung | Ansicht | selbstplan | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Ansicht | sonder | −4 / +23 / ~1 | gewollt | 2b877b98 2026-12-03 Funktionen ohne Schalter: D15 Befund 2 (Korrekturformular), D14 Ansich; 408e5ce9 2026-12-03 W2: Folgepunkte zu 3/4 (Team-Auslastung, Ausgleichszeitraum, setzeEint |
| leitung | Ansicht | start | −38 / +108 / ~10 | gewollt | 79c30358 2026-12-03 Rahmen nach Referenz: Seitenkopf ohne Rubrik, Rückgängig/Ansicht im Ko |
| leitung | Ansicht | uebergabe | −1 / +0 / ~0 | Lauf (W159) | Paket „pflege“ bucht der Server ohne Abrechnungsgrund nicht (G9, 097f9778, WP-19.0b) — Übergabe nicht erreichbar |
| leitung | Ansicht | untergrenzen | −5 / +4 / ~0 | gewollt | eaacd442 2026-12-03 Abnahme: 33 Krankheitswelle dunkel und Reserveband, 30/31 nach Verglei |
| leitung | Ansicht | verteilung | −177 / +41 / ~0 | gewollt | d25f35da 2026-12-03 Team, Tausch, Belastung: Kartenaufbau nach Referenz 18, 22, 25, 27, 28; 5f9cfb70 2026-11-29 Zeitumstellung im Messfixture, feste Uhr Z1–Z4, SV-Verteilung ohne Wer; 7babdbeb 2026-12-03 Lokale Designabnahme 00–23, Intelligence nur eigene Einheit, Telefon 4 · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| leitung | Ansicht | wuensche | −38 / +46 / ~0 | gewollt | 074cb32a 2026-12-04 W105: 19 einzeiliger Untertitel und Kartenhöhe, axe-Befunde in 19 und ; f402c35d 2026-12-04 W103: Datum und Monat als Pille im Seitenkopf (Referenzen 04, 19, 21) · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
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
| leitung | Blatt | meine›Wunschdienste | −35 / +40 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): 29 . September PF , im Plan Objektwache Tag , möch / 30 . September PF , im Plan Objektwache Tag , lieb |
| leitung | Blatt | personal›Importieren | −0 / +4 / ~0 | gewollt | e0ffa6fa 2026-11-30 A2 Import-Schichtzyklus: Prüfung mit Zeitraum im Faden, Plan und Übern; 5d020d7e 2026-11-09 IMP-4: Personalimport Vorschau und Dublettenwahl (Oberflaeche gegen IM |
| leitung | Blatt | personal›Person hinzufügen | −0 / +4 / ~0 | gewollt | 8a4db410 2026-11-09 IMP-1: Auflagen aus dem Datenreview PR #130 |
| leitung | Blatt | sonder›Ersten Einsatz anlegen | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | start›Daten importieren Personal aus einer Datei | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | start›Krank melden Krankmeldung erfassen | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| leitung | Blatt | suche›Person | −0 / +32 / ~0 | gewollt | 47beb292 2026-10-22 Regelregister, Regelbaukasten, Beschäftigungsmodelle, weitere Abwesenh |
| leitung | Blatt | suche›Planungsassistent | −0 / +3 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Für 1 Monat des Zeitraums liegt schon ein freigege / Es sind keine internen Vorgaben hinterlegt. |
| leitung | Blatt | wuensche›Oktober | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Ansicht | ablauf | −14 / +19 / ~4 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Beschäftigte stempeln ein, bestätigen Zeiten, stel / Dienst tun, Zeiten bestätigen, Lücken schließen |
| betriebsrat | Ansicht | aushang | −3 / +3 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Ines Sommer · 28.9.2026, 08:00:00 · bis 07.10.2026 / Ines Sommer · 10.9.2026, 09:00:00 · bis 20.09.2026 · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| betriebsrat | Ansicht | belastbarkeit | −1 / +0 / ~0 | gewollt | plan.edit.unit, Betriebsrat ohne vollständigen Betrieb (navigation.js); WP-27 914e9f0b |
| betriebsrat | Ansicht | belastung | −197 / +201 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): DD Dominik Dietrich 17 Dienste · 41 % nachts · Ser / MH Mehmet Hoffmann 17 Dienste · 41 % nachts · Seri · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| betriebsrat | Ansicht | bereitschaft | −22 / +54 / ~1 | gewollt | db8f8616 2026-12-03 Designumsetzung 29 Prüfung, 30 Untergrenzen, 11 Bereitschaft, 12 Selbs |
| betriebsrat | Ansicht | brauswertung | −0 / +1 / ~0 | gewollt | neue Ansicht WP-27 914e9f0b |
| betriebsrat | Ansicht | brmodule | −0 / +1 / ~0 | gewollt | neue Ansicht W7 4973f9de |
| betriebsrat | Ansicht | buch | −1 / +0 / ~0 | gewollt | plan.edit.unit (33e1cc1d, 2026-10-18); Betriebsrat ohne vollständigen Betrieb |
| betriebsrat | Ansicht | einarbeitung | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Ansicht | einsatz | −58 / +0 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Personaldisposition · OL / Baumann, Mehmet öffnen · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| betriebsrat | Ansicht | einstellungen | −4 / +78 / ~0 | gewollt | 5bc35063 2026-12-03 R15/A-6: Pausierung der Intelligence bei der Leitung verlangen (WP-I16; 616fe28d 2026-11-04 V4 Phase 2: Palette der Anwendung aus den Tokens, Themenwahl in App un; 2b877b98 2026-12-03 Funktionen ohne Schalter: D15 Befund 2 (Korrekturformular), D14 Ansich |
| betriebsrat | Ansicht | handbuch | −55 / +45 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): 10 Minuten 11. Import von Personal- und Schichtdat / 20 bis 60 Minuten 3. Schritt 2 — Personal anlegen  |
| betriebsrat | Ansicht | hilfe | −8 / +21 / ~0 | gewollt | acfe7e40 2026-12-03 Designumsetzung 02 Handbuch, 03 Hilfe, 07 Zeitachse (Woche waagerecht) |
| betriebsrat | Ansicht | jahr | −63 / +5 / ~0 | gewollt | 4abbb774 2026-12-03 Designumsetzung 01 Ablauf, 06 Lagebild, 10 Jahresansicht (Säulen), 40  · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| betriebsrat | Ansicht | kompetenzen | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Ansicht | lage | −68 / +28 / ~1 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): PF Objektwache Tag 06:00–16:00 vollständig 4/4 bes / N Nachtdienst 21:30–07:15 vollständig 16/6 besetzt |
| betriebsrat | Ansicht | lenkzeiten | −1 / +0 / ~0 | gewollt | OHNE_BR — WP-27 914e9f0b |
| betriebsrat | Ansicht | meine | −20 / +4 / ~0 | gewollt | 07fd6b35 2026-10-30 security: Stempel und Ist-Zeiten nur für die eigene Person, keine Plan |
| betriebsrat | Ansicht | mittel | −1 / +0 / ~0 | gewollt | OHNE_BR — WP-27 914e9f0b |
| betriebsrat | Ansicht | module | −0 / +1 / ~0 | gewollt | neue Ansicht W3 b1746c92 |
| betriebsrat | Ansicht | nachweis | −1 / +0 / ~0 | gewollt | OHNE_BR — WP-27 914e9f0b (ohne Übergaben wäre der Nachweis falsch) |
| betriebsrat | Ansicht | nachweise | −1 / +50 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Ansicht | notrufe | −30 / +2 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Beschäftigte im Alleindienst können über die Telef / Person im Haus ohne Berechtigung, bitte Verstärkun · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| betriebsrat | Ansicht | offene | −22 / +7 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Frühdienst · Fr, 2. Oktober 2026 / AUSGESCHRIEBEN · 2 |
| betriebsrat | Ansicht | personal | −87 / +181 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): IS Sommer, Ines Personaldisposition / HH Hoffmann, Hakan Auszubildende · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| betriebsrat | Ansicht | plan | −8 / +284 / ~4 | gewollt | ae50ba5a 2026-12-03 Monatsplan nach Referenz 08: Kennzahlen über dem Plan, Aktionsleiste m · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
| betriebsrat | Ansicht | planstand | −22 / +15 / ~4 | gewollt | 1e7c6381 2026-12-03 Betrieb nach Referenz 37, Planstand-Titel mit Monatsknopf nach Referen |
| betriebsrat | Ansicht | pruef | −1290 / +82 / ~6 | gewollt | 07fd6b35 2026-10-30 security: Stempel und Ist-Zeiten nur für die eigene Person, keine Plan; a77b14b3 2026-11-02 WP-22: Fachprüfungen auf dem Server (Qualifikation, Ruhezeit, Tagesgre; 47beb292 2026-10-22 Regelregister, Regelbaukasten, Beschäftigungsmodelle, weitere Abwesenh · enthält Folgen des Laufs (Leitung personengebunden bzw. Planwechsel ausgelassen) |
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
| betriebsrat | Blatt | meine›Wunschdienste | −33 / +37 / ~0 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): 25 . September PF , im Plan Objektwache Tag / 28 . September PF , im Plan Objektwache Tag |
| betriebsrat | Blatt | pruef›Abwesenheit | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | start›Krank melden Krankmeldung erfassen | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | start›Wunschdienste Gern oder lieber nicht | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | suche›Krankmeldung | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | suche›Schichtplanung einrichten | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | suche›heute | −2 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Blatt | wuensche›Oktober | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betriebsrat | Zähler | Zähler in der Navigation | −1 / +0 / ~0 | unerklärt | Zähler „Prüfung: 654“ fehlt für den Betriebsrat — kein Beleg gefunden (vermutlich WP-27, nicht nachgewiesen) |
| mitarbeiter | Ansicht | anliegen | −2 / +2 / ~0 | unerklärt | Tauschanfrage 08.10. zeigt nur das Datum, nicht mehr „· Nachtdienst“ (30.09. unverändert mit Dienst) — Daten oder Darstellung, nicht geklärt |
| mitarbeiter | Ansicht | heute | −9 / +35 / ~0 | gewollt | 37acc8f0 2026-10-30 feat: Geo V1 — Standortprüfung beim Stempeln mit Schalter, Genauigkeit |
| mitarbeiter | Ansicht | mehr | −2 / +11 / ~0 | gewollt | 458e4291 2026-11-05 V4: Erscheinungsbild einheitlich wählbar (Betreiber, Beschäftigte), ke; bb0b41ab 2026-12-03 W9-B2: „Kalender abonnieren“ am Telefon führt zum echten Abo-Feed |
| mitarbeiter | Ansicht | plan | −62 / +22 / ~2 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Di 29 Objektwache Tag 06:00–16:00 / Mi 30 Objektwache Tag 06:00–16:00 |
| mitarbeiter | Blatt | anliegen›Krank melden | −1 / +1 / ~0 | gewollt | 33abc8f3 2026-11-11 RB-2: Krankmeldung in zwei Stufen (vorläufig Schichtverantwortung, end |
| mitarbeiter | Blatt | kopf›Mitteilungen | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | mehr›Benachrichtigungen E-Mail und Gerät einstellen | −1 / +15 / ~0 | gewollt | 5bc35063 2026-12-03 R15/A-6: Pausierung der Intelligence bei der Leitung verlangen (WP-I16; 85c617cc 2026-12-03 E-13: Review W10 M-4 und Bestätigungsaufgabe für vorläufige Planänderu; 4bf2ea1b 2026-11-11 RB-4: Benachrichtigung bei Eingang einer Krankmeldung (Planung, Leitun |
| mitarbeiter | Blatt | mehr›Hilfe anfordern Notruf an die Schichtverantwortung | −1 / +1 / ~0 | gewollt | 33e1cc1d 2026-10-18 fix: Mitarbeiter-Self-Service im Frontend korrekt anbinden |
| mitarbeiter | Blatt | plan›DI 29 Sep Objektwache Tag 06:00 – 16:00 · 10,0 h Objekt Nord | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | plan›Di 29 Objektwache Tag 06:00–16:00 | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | plan›Do 1 frei | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | plan›Fr 2 frei | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | plan›Mi 30 Objektwache Tag 06:00–16:00 | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | plan›Mo 28 Objektwache Tag 06:00–16:00 | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | plan›Sa 3 frei | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| mitarbeiter | Blatt | plan›So 4 frei | −0 / +1 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betreiber | Ansicht | adressen | −1 / +0 / ~0 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betreiber | Ansicht | demos | −0 / +1 / ~0 | unerklärt | Navigationseintrag seit de557a3f (2026-09-14), also vor der Basis — warum er in der Basis fehlt, ist nicht belegt |
| betreiber | Ansicht | mandanten | −0 / +0 / ~6 | Daten/Zahlen | nur Zahlen, Daten oder Kürzel; Folge geänderter Regeln/Rechenwege, nicht einzeln belegt |
| betreiber | Ansicht | mandanten›Details | −7 / +4 / ~2 | nicht einzeln belegt | zusammengesetzte Texte (Initialen/Avatare, Namen, Zeitangaben): Paket Sicherheitsdienst · Zustand 3: technisch fer / 4 Schichtgruppen · 52 Personen |
| betreiber | Ansicht | neu | −1 / +3 / ~0 | gewollt | ce687f1e 2026-11-07 SI-P6: Betreiber-Leitungscodes nur mit frischer Anmeldung und frischem |
| betreiber | Ansicht | pakete | −35 / +33 / ~1 | gewollt | 8d4e5565 2026-11-03 WP-19.0b Nachtrag Review: Pilot-Zubuchen, Abrechnungsgrund, Paketlogik; 9eb81cd7 2026-11-03 WP-19.0: gemeinsamer Kern der zwölf Branchenmodule; 4f229691 2026-11-09 WP-I12b: Paketliste und Merkmalpruefung serverseitig (Frage 1) |
| betreiber | Ansicht | rechner | −4 / +3 / ~4 | gewollt | 47af5619 2026-12-03 Leistungszeilen nur belegt bewerben, zentraler Freigabestand, Vertrags |
| betreiber | Ansicht | selbststarts | −2 / +20 / ~0 | gewollt | 13a20b6a 2026-12-04 W55 Verwalterschlüssel 90 Tage (Betreiberentscheidung 04.12. Nr. 5): n |
| betreiber | Ansicht | tarife | −16 / +19 / ~0 | gewollt | eb950872 2026-12-03 Preisquelle Schritt 2: Verdrahtung, W14 L-4, Intelligence-Stufe, Websi |
| betreiber | Ansicht | zweifaktor | −0 / +1 / ~0 | gewollt | neue Ansicht WP-32 dde2b796 |
