# Prüfvorlage: dunkle Schalter nach E-8 (W199)

Stand 05.12.2026, nur Doku. Grundlage: Prioritäten 1 bis 3 der Betreiberentscheidung
[2026-12-05 11:00](ENTSCHEIDUNG-BETREIBER-2026-12-05-1100.md); Punkt 3 sind die fachlichen und rechtlichen
Abnahmeunterlagen. Die Vorlage fasst zusammen, was vor dem Einschalten zu klären ist. Sie verweist auf die Einzeldokumente
und ersetzt sie nicht.

**Was diese Vorlage nicht ist:**
- **Keine Rechtsberatung.** Alle Rechtsfragen sind als Fragen gestellt, nicht beantwortet. Wo das Repo eine Frist oder
  Einordnung nennt, gilt sie als „nicht abschließend rechtlich bestätigt“ (so `F23-LOESCHWEG.md`, Kopf). Die Antworten gibt
  eine fachkundige Stelle (Datenschutz, Arbeitsrecht, Steuer bzw. Lohn) des Betreibers oder des Kundenbetriebs.
- **Keine Freigabe.** Nichts wird eingeschaltet. Jeder Schalter gilt nur bei genau `true`. Er wird in der `.env` gesetzt und
  braucht eine Neuerzeugung des Containers.

**Umfang:**
- Die vier `NACH_E8`-Schalter (`pruefungen/w113-auslieferung.test.js`, Zeile 28: genau diese vier; weitere gibt es nicht):
  - `CENTRIC_LOESCHWEG_KONTROLLIERT` (F23);
  - `CENTRIC_BR_GELTUNG_SERVER` (F32);
  - `CENTRIC_PLAN_NACHTRAG` (F31 b);
  - `CENTRIC_KORREKTUR_KLAERUNGSFRIST` (F12).
- `CENTRIC_STEMPEL_SEGMENTWEISE` (F20): Er ist im E-8-Bündel enthalten, wird aber erst nach E-8 aktiviert.
- F37, ohne Schalter (Varianten A–D).

Antwortform: Rechtsfragen sind mit **R**, fachliche Abnahmefragen mit **A** nummeriert. Jede ist einzeln mit Ja/Nein oder
einer Auswahl zu beantworten.

---

## 1. `CENTRIC_LOESCHWEG_KONTROLLIERT` (F23, W179/W183/W185)

**Was er bewirkt.**
- Der Löschlauf der Leitung arbeitet nicht mehr nach „alles oder nichts“. Er löscht, was fällig ist, und meldet gesperrte
  Bereiche mit Grund und Anzahl.
- Ortsangaben an Stempeln werden nach Fristablauf eigens entfernt. Zeiten und Abrechnungswerte bleiben, und ein
  datensparsamer Prüfvermerk belegt den Vorgang.
- Das Löschbuch merkt sich, was gesperrt war, damit eine spätere Rücksicherung nicht mehr löscht als das Original.

**Rechtsfragen** (Quelle: `F23-LOESCHWEG.md` §6; Fristen: `server/lib/aufbewahrung.mjs:85-105`, `:317`):

| Nr. | Frage | Antwortform |
|---|---|---|
| R1.1 | Darf die Frist der Ortsangaben an die der Abwesenheitsgründe gekoppelt bleiben (Vorgabe 3 Monate), oder braucht sie eine eigene Frist bzw. Höchstfrist aus der Zweckbindung (Art. 5 Abs. 1 lit. b, e DSGVO; § 26 BDSG bzw. Nachfolgeregel)? (F23 R-1) | gekoppelt / eigene Frist: … |
| R1.2 | Sind Ortsangaben Teil der Arbeitszeitaufzeichnung (§ 16 Abs. 2 ArbZG, § 17 MiLoG)? Oder sind sie trennbare Zusatzdaten, die vor den Zeiten gelöscht werden dürfen? (R-2) | Teil / trennbar |
| R1.3 | Dürfen ältere Prüfsummen, die über personenbezogene Daten gerechnet wurden, im Verlauf bleiben? (R-5) | ja / ersetzen / entfernen |
| R1.4 | Genügt der Prüfvermerk (Tag, Kategorie, Regel, Anzahl, Prüfwerte) als Löschnachweis nach Art. 5 Abs. 2 DSGVO? (R-9) | ja / nein |
| R1.5 | Wie lange dürfen wirksam gelöschte Daten in Sicherungen bleiben (In-App 90 Tage, restic außer Haus)? Voraussetzung ist, dass eine Rücksicherung sie nicht zurückbringt. Gilt für Stufe 2, `CENTRIC_LOESCHBUCH`. (R-6) | Frist: … |
| R1.6 | Welche Sachverhalte begründen eine Aufbewahrungssperre? Wer setzt sie, wie lange, mit welchem Nachweis? Gilt für Stufe 3. (R-7) | Liste |
| R1.7 | Darf der Betreiber als Auftragsverarbeiter den täglichen Lauf automatisch löschen lassen (`CENTRIC_DATENSCHUTZLAUF=an`)? Genügt die Fristeinstellung des Betriebs als Weisung? (R-10) | ja / nur auf Einzelweisung |
| R1.8 | Welche Frist gilt für Lohnunterlagen (§ 147 AO, § 257 HGB)? Heute ist keine Vorgabe hinterlegt, und kein Lauf löscht sie (`aufbewahrung.mjs:99-105`). Dürfen Namen in exportierten Lohnzeilen vor Fristende anonymisiert werden? Nur für Teil (b), der nicht gebaut ist. (R-3, R-8) | Frist: … / ja / nein |

**Fachliche Abnahme (Kundenbetrieb):**
- A1.1 Sind die eingestellten Fristen (Plandaten 24 Monate, Stammdaten 6 Monate nach Austritt, Gründe und Ortsangaben
  3 Monate) die des Betriebs?
- A1.2 Ist die Meldung gesperrter Bereiche (Grund und Anzahl, ohne Namen) für die Leitung verständlich?
- A1.3 Ist die Anzeige „Ortsangaben nach Aufbewahrungsfrist gelöscht (TT.MM.JJJJ)“ im Monatsverlauf ausreichend?

**Technische Einschaltvoraussetzungen** (F23 §8e, Einschaltreihenfolge):
- Stufe 0: W179, W183 und W185 sind zusammen live, nicht im E-8-Bündel. `CENTRIC_TEILSPEICHERUNG=true` ist gesetzt, und
  R1.1–R1.4 sind beantwortet.
- Stufe 1: dieser Schalter.
- Stufe 2: `CENTRIC_LOESCHBUCH`, erst nach Stufe 1 und R1.5.
- Stufe 3: `CENTRIC_DATENSCHUTZLAUF=an`, nur mit ausdrücklicher Freigabe, R1.6 und R1.7.
- Vor jeder Stufe: Sicherung mit Wiederherstellungsprobe.
- Rückweg: Schalter auf `false` stellt „alles oder nichts“ wieder her; Geschriebenes bleibt gültig. Beim Rückweg auf das
  ältere Bild `5a1dca7b` vorher Stufe 2 aus, sonst 503 (F23 §8e, „ALT-Grenzen“).

**Stand:** Teile (a), (c) und (d) sind gebaut und dunkel; (b) Anonymisierung ist nicht gebaut. Zwei erwartete Fehlschläge
sind offen (F23 §8e):
- Y.3: Ein Löschlauf über das Speichern am selben Tag nach einer Teilausführung bleibt ungebucht.
- (d): Das Nachspielen entfernt eingefrorenes Ist, siehe F37.

**Offene Betreiberentscheidungen:** Freigabe je Stufe. `CENTRIC_DATENSCHUTZLAUF` bleibt bis zur ausdrücklichen Freigabe
`vorschau`. Teil (b) wird nicht begonnen.

---

## 2. `CENTRIC_BR_GELTUNG_SERVER` (F32, W186)

**Was er bewirkt.** Ein Betriebsratszugang ohne Personenbindung bekommt vom Server nur die Personendaten seiner
eingeräumten Einheit, tagesgenau. „ALLE“ bleibt betriebsweit. Ist die Einräumung unklar, gibt es keine Einzelpersonendaten,
nur Aggregate und den Hinweis. Ohne Schalter bekommt ein solcher Zugang wie bisher den ganzen Betrieb; nur die Anzeige ist
begrenzt (F26).

**Rechtsfragen** (Quelle: `F32-BR-GELTUNG.md`, Zeilen 13 und 38):

| Nr. | Frage | Antwortform |
|---|---|---|
| R2.1 | Schränkt die Begrenzung auf die eingeräumte Einheit das Informationsrecht des Betriebsrats nach § 80 Abs. 2 BetrVG ein? Oder ist sie zulässige Datenminimierung (Art. 5 Abs. 1 lit. c DSGVO)? | zulässig / unzulässig / nur mit Zustimmung des Gremiums |
| R2.2 | Ist es zulässig, dass ein Zugang mit unklarer Einräumung keine Einzelpersonendaten bekommt, bis die Einräumung geklärt ist? Die Aggregate bleiben. | ja / nein |
| R2.3 | Ist die tagesgenaue Zuordnung richtig, also Tage einer Person nur, solange sie der Einheit angehörte? Oder braucht der Betriebsrat einer Einheit auch die übrigen Tage ihrer Personen? | tagesgenau / ganze Person |
| R2.4 | Dürfen die Namen der handelnden Planung in Freigaben, Unterschreitungen und Aushang beim Betriebsrat einer Einheit sichtbar bleiben? (F32 Z. 53) | ja / nein |
| R2.5 | Wer räumt die Einheit oder „ALLE“ ein: die Leitung, das Gremium oder beide? Braucht es dafür eine Vereinbarung? | Auswahl |

**Fachliche Abnahme:**
- A2.1 Ist die Einheitenstruktur im Betrieb so gepflegt, dass „Einheit E“ dem Zuständigkeitsbereich des Gremiums entspricht?
- A2.2 Reicht die Aggregatsicht (`/api/br-auswertung`, Bestätigungen mit Kleingruppenschutz) für einen Zugang ohne Einräumung?

**Technische Einschaltvoraussetzungen** (F32 „Einschaltvoraussetzung“; Betreiberfassung F32: „Rechtlich noch ungeklärte
Einschränkungen werden nicht produktiv aktiviert“):
1. Inventur der BR-Codes ohne Person je Betrieb und Einheitsart, nur lesend, nur Anzahlen.
2. Je Code die Einheit, „ALLE“ oder eine Person einräumen. Heute geht das nur über den Verwalter (`/einrichten`, Neuanlage,
   alter Code widerrufen); ein Weg in der Oberfläche fehlt.
3. Schriftliche Betreiberbestätigung, dass alle Gremien informiert sind.

Rückweg: Schalter aus. Gespeichert wird nichts, weil nur die Antwort gefiltert wird.

**Stand:** Gebaut und dunkel; Tests `w186-*`. W197 (in Integration): Bei „ALLE“ zeigen Personaleinsatz und Jahresansicht alle
Einheiten statt des Hinweises. Das ändert nur die Anzeige.

**Offene Betreiberentscheidungen:** Weg für die Leitung, die Einheit selbst zu setzen (bauen oder Verwalterweg behalten);
R2.4; die Bestätigung nach Punkt 3.

---

## 3. `CENTRIC_PLAN_NACHTRAG` (F31 b, W189/W196)

**Was er bewirkt.**
- Vergangene Einteilungen (vor gestern) lassen sich im offenen Monat nur noch mit einem Grund je Zelle ändern. Der alte
  Wert, der neue Wert und der Grund stehen im Nachtragsprotokoll.
- Im abgeschlossenen Monat geht eine Änderung nur über die Korrekturrevision.
- Damit schließt sich die Umgehung, eine vergangene Abweichung erst umzuschreiben und dann die Dienstart zu löschen.

**Rechtsfragen** (Quelle: `F31-DIENSTART-ARCHIV.md` Z. 76, „Offen vor der Aktivierung“):

| Nr. | Frage | Antwortform |
|---|---|---|
| R3.1 | Welche Aufbewahrungsfrist gilt für das Nachtragsprotokoll? Es enthält die Kennung der handelnden Person, alten und neuen Dienst und einen Freitextgrund. Vorschlag im Repo: wie Plandaten bzw. `aenderungen`. | wie Plandaten / eigene Frist: … |
| R3.2 | Ist das Protokoll eine Leistungs- oder Verhaltenskontrolle der handelnden Planung im Sinn von § 87 Abs. 1 Nr. 6 BetrVG (Mitbestimmung)? | ja / nein / klären mit Gremium |
| R3.3 | Wie erscheint ein Eintrag in der Auskunft (Art. 15 DSGVO)? Vorschlag: die betroffene Person vollständig, die handelnde Person nur als Rolle. | Vorschlag ja / anders: … |
| R3.4 | Ist der Freitextgrund (bis 200 Zeichen) datensparsam genug? Oder braucht es eine Auswahlliste, damit keine Gesundheits- oder Verhaltensangaben hineingeraten? | Freitext / Liste / beides |

**Fachliche Abnahme:**
- A3.1 Ist „vergangen = vor gestern“ für Nachtdienste und Sofortweg richtig gewählt?
- A3.2 Ist die Pflicht eines Grundes je Zelle im Alltag tragbar, etwa bei Stapeländerungen über viele Tage?
- A3.3 Ist der Verweis auf die Korrekturrevision im abgeschlossenen Monat verständlich?

**Technische Einschaltvoraussetzungen:**
- Vor dem Einschalten nachzuziehen (F31 Z. 76), bis dahin entsteht das Feld nicht:
  - `planNachtraege` in Löschlauf und Aufbewahrung (`aufbewahrung.mjs`);
  - `planNachtraege` in der Auskunft (`auskunft.mjs`);
  - `planNachtraege` in der Personenlöschung bzw. den F23-Kategorien (`raumloeschung.mjs`).
- Geprüft am 05.12.2026: In keiner der drei Dateien kommt `planNachtraege` vor.
- Rückweg: Schalter aus, Speichern wie vorher. Das Protokoll bleibt als Serverfeld erhalten und ist nur bei Schalter an
  lesbar.

**Stand:** Server und Oberfläche gebaut und dunkel (Tests `w189-plan-nachtrag`, `w196-plan-nachtrag-oberflaeche`). Die drei
Datenschutzwege fehlen.

**Offene Betreiberentscheidungen:** Bestätigung der gewählten Umsetzung, also Variante 2: Grund je Zelle, abgeschlossene
Monate nur über die Korrekturrevision. Laut der verbindlichen Fassung zu F31 wird sie im ersten Bericht nach der Pause
vorgelegt.

---

## 4. `CENTRIC_KORREKTUR_KLAERUNGSFRIST` (F12 Variante C, W193)

**Was er bewirkt.**
- Ein Korrekturantrag in eigener Sache, über den niemand anderes entscheiden kann, bleibt offen. Es gilt der Originalwert.
- Spätestens mit dem dritten Monatsabschluss endet der gewöhnliche Weg. Danach geht nur noch eine nachträgliche Klärung mit
  Begründung, durch eine andere berechtigte Person.
- Nichts wird durch Zeitablauf genehmigt. Monatsabschluss und Lohnfreigabe weisen vorher deutlich auf offene Fälle hin.
- Der Betreiber hat nur noch einen Notweg zur Datenrettung, der nichts genehmigt.

**Rechtsfragen** (Quelle: `F12-KLAERUNGSFRIST.md` Z. 12 und „Offene Punkte“; `KONZEPT-F12-AUSNAHMEWEG.md` Z. 101):

| Nr. | Frage | Antwortform |
|---|---|---|
| R4.1 | Genügt ein offener Antrag mit geltendem Originalwert der Aufzeichnungspflicht nach § 16 Abs. 2 ArbZG, wenn der Originalwert strittig ist? | ja / nein |
| R4.2 | Ist die Frist „dritter Monatsabschluss ab Antragsmonat“ mit dem Berichtigungsrecht nach Art. 16 DSGVO vereinbar, solange danach der nachträgliche Klärungsweg bleibt? | ja / nein / andere Frist |
| R4.3 | Darf der Lohnexport den Originalwert abrechnen, solange ein Antrag offen ist? Reicht die Kennzeichnung in Antwort und Bestätigungsdialog statt in der Exportdatei? | ja / nein / Kennzeichnung in der Datei nötig |
| R4.4 | Sind § 87 Abs. 1 Nr. 2 und Nr. 6 BetrVG (Arbeitszeit, technische Einrichtung) berührt? Braucht die Klärungsfrist eine Betriebsvereinbarung? | ja / nein |
| R4.5 | Darf der Betreiber (Auftragsverarbeiter) über den Notweg überhaupt einen Datenrettungsvermerk an einem Arbeitszeitfall setzen? Der Vermerk genehmigt nichts. | ja / nur mit Auftrag des Betriebs / nein |

**Fachliche Abnahme:**
- A4.1 Sind drei Monatsabschlüsse für den Betrieb die richtige Frist?
- A4.2 Ist der Hinweis „Originalwert gilt, beantragter Wert nicht bestätigt“ vor Abschluss und Lohnfreigabe verständlich?
- A4.3 Bestätigt der Betrieb die Notweg-Kriterien (Integritätsbefunde; Auftrag der Leitung, nie für den eigenen Fall)?

**Technische Einschaltvoraussetzungen:**
- Volllauf mit `w193-*` grün.
- Bestehende offene Klärungen ohne `klaerungBis` bekommen die Frist abgeleitet. Der Dialog der Oberfläche zählt nur Fälle
  mit `klaerungBis`, der Server alle (F12, offener Punkt 3).
- Rückweg: Schalter aus, dann gilt W78 F4. Selbstauskünfte mit `selbstKlaerung` bleiben Prüffälle.

**Stand:** Gebaut und dunkel; Opus-Nacharbeit (Notweg genehmigt nicht) erledigt.

**Offene Betreiberentscheidungen:**
- **Selbstauskunft in eigener Sache** wie Variante C behandeln (Prüffall, Frist, späterer Klärungsweg)? Laut F12 Punkt 2
  steht die Bestätigung aus.
- **Ein-Personen-Betrieb:** Dort gibt es keine andere Leitung für den Datenrettungsauftrag; der Notweg bleibt nur bei
  einem Integritätsbefund. Braucht es einen weiteren dokumentierten Weg? (F12 Punkt 5)
- Variante A nur bei konkretem Bedarf mit Nachweis unabhängiger Identitäten; Variante B nicht.

---

## 5. `CENTRIC_STEMPEL_SEGMENTWEISE` (F20, W136–W172)

**Was er bewirkt.** Ein Stempel liest und schreibt nur noch den betroffenen Monatsteil statt des ganzen Betriebsbestands.
In der Messung waren damit 100 % der Stempel erfolgreich statt 6–18 % unter Last, bei etwa 0,1 s Haltezeit. Fachlich ändert
sich nichts: Es entstehen dieselben Daten wie auf dem vollen Weg.

**Rechtsfragen:** keine neuen. Es werden keine anderen Daten erhoben, keine Fristen geändert und keine Rechte verschoben.
Offen bleibt nur eine Betriebsfrage: Eine beschädigte fremde Monatsdatei wird später bemerkt, nämlich über den Zähler
`unlesbar` statt über ein 503. Siehe `STEMPEL-SCHALTER-VORLAGE.md` (b).

**Fachliche Abnahme:**
- A5.1 Live-Probe im synthetischen Prüfbetrieb W113: ein- und ausstempeln, der Stempel erscheint im Plan.
- A5.2 Keine Last gegen Kundenbetriebe (F20).

**Technische Einschaltvoraussetzungen** (`ABLAUF-E8-DEPLOY.md` §14; Vorlage „Voraussetzungen“ 1–6):
- Erst E-8, dann ein erfolgreiches Deployment. Die Aktivierung ist ein eigener Schritt an einem eigenen Termin.
- Volllauf mit `w136-*`, `w138-*`, `w142-*` und `w172-*` grün.
- Frische Sicherung.
- 24 h Beobachtung von `/gesund`, `/lage` und `429-last`.
- Prüfliste P1–P6 mit lokalen Belegen.
- Rückweg: Schalter aus, ohne Rückspielen (P6).

**Stand:** Gebaut und im E-8-Bündel enthalten, aber aus. (a) und (b) der Vorlage sind umgesetzt (W142).

**Offene Betreiberentscheidungen:** Termin der Aktivierung nach E-8. Grundsätzlich bestätigt ist sie (F20).

---

## 6. F37: eingefrorenes Ist beim Nachspielen (ohne Schalter, W194)

**Worum es geht.** Der Löschlauf der Leitung lässt eingefrorenes Ist abgeschlossener Monate stehen. Spielt der Server nach
einer Rücksicherung die Löschläufe nach, entfernt er es dagegen. Danach fehlt also mehr als im Original. Der Betreiber führt
das als offenen Integritäts- und Datenschutzbefund. Es gibt vier vorbereitete Varianten; keine ist gewählt.

| Variante | Kurz | setzt rechtliche Einordnung voraus |
|---|---|---|
| A | Marke im Löschbuch (Sperrcode), Nachspielen behält | nein |
| B | Leitung löscht selbst mit (Original wird angeglichen) | ja |
| C | eigene Eintragsart für den Datenschutzlauf | nein |
| D | Status quo, als Ausnahme dokumentiert | ja |

**Rechtsfragen** (Quelle: `F37-EINGEFRORENES-IST-NACHSPIELEN.md` §2):

| Nr. | Frage | Antwortform |
|---|---|---|
| R6.1 | Ist eingefrorenes Ist eines abgeschlossenen, nicht exportierten Monats eine Zeitaufzeichnung mit der Plandatenfrist? Oder eine Unterlage mit eigener, längerer Frist (§ 16 Abs. 2 ArbZG, Abrechnungsgrundlage)? | Plandatenfrist / eigene Frist: … |
| R6.2 | Darf ein von der Leitung ausgelöster Lauf solche Unterlagen löschen, oder nur der Lauf des Betreibers? | Leitung / nur Betreiberlauf |
| R6.3 | Ist bei fälligen Daten eine Löschung zulässig oder geboten, die erst beim Nachspielen und damit früher als im Original geschieht? | zulässig / geboten / Original genau treffen |

**Fachliche Abnahme:** A6.1 Kann der Betrieb mit dem Restore-Protokoll leben, das die über das Original hinaus entfernten
Tage nennt? Nur für Variante D.

**Technische Voraussetzungen:** Nach der Entscheidung `it.todo` und `it.fails` umsetzen (`w194-f37-konzept`, fünf erwartete
Fehlschläge; `w179-loeschbuch-ohne`, einer). A und C kommen hinter einen neuen dunklen Schalter. Den Rückweg in F23
ergänzen. `CENTRIC_LOESCHBUCH` und `CENTRIC_DATENSCHUTZLAUF` bleiben bis dahin unverändert.

**Offene Betreiberentscheidungen:** Die Variante, erst nach der rechtlichen Prüfung. Bis dahin gibt es keine produktive
Löschung (F37).

---

## 7. Übersicht

| Schalter | Rechtsprüfung nötig | fachliche Abnahme | technische Reife | blockiert durch |
|---|---|---|---|---|
| `CENTRIC_LOESCHWEG_KONTROLLIERT` (F23) | ja: R1.1–R1.4 für Stufe 1; R1.5–R1.7 für Stufen 2/3; R1.8 nur für (b) | A1.1–A1.3 | (a), (c), (d) gebaut, dunkel; (b) nicht gebaut; 2 erwartete Fehlschläge offen | Rechtsantworten; Live-Stand W179/W183/W185 nach E-8; F37 vor Stufe 2 |
| `CENTRIC_BR_GELTUNG_SERVER` (F32) | ja: R2.1–R2.5 | A2.1–A2.2 | gebaut, dunkel | Inventur der BR-Codes, Einräumung je Code (nur Verwalterweg), Betreiberbestätigung, Rechtsantworten |
| `CENTRIC_PLAN_NACHTRAG` (F31 b) | ja: R3.1–R3.4 | A3.1–A3.3 | Server und Oberfläche gebaut, dunkel; drei Datenschutzwege fehlen | Aufbewahrung, Auskunft, Personenlöschung für `planNachtraege`; Bestätigung Variante 2 |
| `CENTRIC_KORREKTUR_KLAERUNGSFRIST` (F12) | ja: R4.1–R4.5 | A4.1–A4.3 | gebaut, dunkel | Rechtsantworten; Betreiberentscheidungen Selbstauskunft und Ein-Personen-Betrieb |
| `CENTRIC_STEMPEL_SEGMENTWEISE` (F20) | nein (keine neuen Daten oder Rechte) | A5.1–A5.2 | gebaut, im E-8-Bündel, aus; Prüfliste P1–P6 belegt | E-8 und erfolgreiches Deployment; eigener Aktivierungstermin |
| F37 (ohne Schalter, A–D) | ja: R6.1–R6.3 | A6.1 (nur D) | Konzept und Tests; nichts gebaut | Rechtsantworten, dann Variantenwahl |
