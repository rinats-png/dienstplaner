# Konzept: Datenschutz kleiner Gruppen in Auswertungen

Stand: 2026-11-28 · Basis: `integration/release-v4` (18937995) · Art: Konzept- und Entscheidungsvorlage, **nur Dokumentation**,
keine Code- oder Verhaltensänderung. Keine Rechtsberatung; rechtliche Fragen sind als offen gekennzeichnet.

---

## 0. ENTSCHEIDUNGSBLOCK — FREIGABE OFFEN

> **Entscheidungsstand 2026-11-29** (Betreiberentscheidung, Wortlaut in `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md`, Abschnitt „ENTSCHIEDEN 2026-11-29“, Nr. 5 und 8): **Mindestgröße k = 5 ist verbindlich entschieden** (beantwortet den Wertteil von E-B1 und Q-1). Differenzbildung, wiederholte Abfragen, Filterkombinationen und indirekte Identifizierbarkeit sind zu berücksichtigen (Berücksichtigungspflicht von E-B3 entschieden; **Maßnahmenauswahl, Budgetgrößen und Protokollfrist bleiben FREIGABE OFFEN**). Personenbezogene Auswertungen für Betriebsrat und Schichtverantwortung werden auf der bestehenden Berechtigungsgrundlage **geprüft**; zusätzliche personenbezogene Einsichten werden nicht pauschal freigegeben (E-B4 bleibt Prüfauftrag, keine Freigabe). Sicherheitspriorität 5: unzulässige personenbezogene BR-Auswertungen durch Berechtigungsprüfungen absichern. E-B2 und E-B5 sowie Q-2 bis Q-4 bleiben **FREIGABE OFFEN**. Dies ist keine Produktionsfreigabe.

**Betreiber-Empfehlung (Ausgangslage):** keine auswertbaren Aggregate unter fünf Personen; zusätzlich indirekte
Identifizierbarkeit durch Filter, Differenzbildung und wiederholte Auswertungen prüfen. *Eine Mindestgruppengröße allein ist
kein vollständiger Anonymitätsnachweis.*

**Befund in einem Satz.** Heute gilt an zwei Stellen eine Mindestgruppe von **3** (`server/lib/br-auswertung.mjs:58`,
`server/lib/sicht.mjs:570`) und an einer dritten ebenfalls 3 (`server/lib/engine/erfuellungsbericht.mjs:69`), jeweils als
eigene Konstante; Komplementärunterdrückung und Einfrieren gibt es nur in der BR-Auswertung, ein Abfragebudget je Rolle nur
als allgemeine Bremse, und eine personenbezogene Verteilungsanzeige ist auch der Rolle Betriebsrat zugänglich.

| Nr. | Empfehlung | Alternativen | Freigabebedarf |
|---|---|---|---|
| E-B1 (**Wert k = 5 entschieden 2026-11-29**; Geltungsbereich/Gate offen) | Eine zentrale Konstante `KLEINGRUPPE_K` (Vorschlag **5**, je Betrieb nur **erhöhbar**) und ein zentrales Aggregat-Gate `kleingruppe()` für **alle** aggregierten Ausgaben an Rollen ohne operative Personensicht (Betriebsrat, Betreiber, KI-Anbieter, Exporte dieser Rollen). | (a) k = 3 beibehalten (Ist-Zustand); (b) k = 5 nur für Ist-Daten, 3 für Plan-Zahlen; (c) k je Betrieb frei wählbar (nicht empfohlen: senkbar). | Betreiber: Wert k, Geltungsbereich; Datenschutz/Rechtsprüfung: Angemessenheit. |
| E-B2 | Abgrenzung **operative Personensicht** (Leitung/Planung, Planer-Ergebnis mit Personenkennungen – erforderlich und unverändert) gegen **aggregierte Auswertung** (Gate verpflichtend). | Gate auch für Leitung/Planung (bricht Planer, Verbessern, Ersatzsuche). | Betreiber: Bestätigung der Abgrenzung. |
| E-B3 (**Berücksichtigungspflicht entschieden 2026-11-29** (Differenzbildung, wiederholte Abfragen, Filterkombinationen, indirekte Identifizierbarkeit); Maßnahmenauswahl, Budgets und Protokollfrist FREIGABE OFFEN) | Gegen Differenzbildung: Komplementärunterdrückung je Ausgabe, eingefrorene Stände abgeschlossener Zeiträume (wie BR-Ist), feste Gruppierungen statt freier Filter, Abfragebudget je Rolle und Zeitraum, datensparsames Abfrageprotokoll. | Nur Mindestgruppe (reicht laut Betreiber nicht). | Betreiber: Budgetgrößen, Protokollfrist. |
| E-B4 (**Prüfauftrag 2026-11-29**, keine pauschale Freigabe) | Verteilungsanzeige (`staff.view`, personenbezogen mit Namen) für den **Betriebsrat** prüfen: entweder ausblenden (wie „Sondereinsätze“ `OHNE_BR:`) oder auf Aggregate mit Gate umstellen. | Unverändert lassen. | Betreiber + Mitbestimmung: welche Sicht der BR braucht. |
| E-B5 | Rundung/Rauschen **nicht** einführen, außer für ausdrücklich statistische Kennzahlen ohne Prüf- oder Nachweiszweck. | Rauschen überall (verfälscht Mitbestimmungs- und Nachweiszahlen). | keiner, sofern E-B5 angenommen. |

**Aufwand (Schätzung, nicht gemessen):** 7,5–13,5 Personentage. **SSOT:** Verweis in `WP-27` (Betriebsrat-Auswertung,
Akzeptanz „Aggregation ohne Personenbezug unter Mindestgruppe“); Umsetzung **Zuordnung offen**, kein neues Paket.

**Rechtlich offen:** Q-1 (Wert k = 5 entschieden 2026-11-29) Reicht k = 5 für Betriebsrat und Exporte? Q-2 Darf der BR personenbezogene
Verteilungen sehen (Aufgaben nach BetrVG vs. Datenminimierung)? Q-3 Mitbestimmung bei Einführung der Auswertungen
(§ 87 Abs. 1 Nr. 6 BetrVG – nur benannt). Q-4 Aufbewahrung des Abfrageprotokolls.

---

## 1. Inventar der Aggregat- und Auswertungsausgaben

Systematisch per `git grep` (Mindestgruppe, Aggregat, Kennzahl, Verteilung, `kennzahl.wert`, Rollen-Positivliste).
„Operativ“ = Personenbezug ist Zweck der Ausgabe; das Gate gilt dort nicht (E-B2).

| # | Ausgabe | Ort | Rollen | Gruppierung | Mindestgröße heute | Rückschlussrisiko |
|---|---|---|---|---|---|---|
| 1 | BR-Auswertung (Dienste, Nacht, Sonntag, lange Dienste, `ruhezeitUnter11`, Ist-Stunden/-Erfassungen), CSV gleich | `br-auswertung.mjs:1–56`, `:176–196`; Route `server/funktionen/daten.mjs:1561–1574` | nur Betriebsrat (`audit.view`) | Monat × Einheit + Gesamt | **3**; Gesamtzeile fällt bei einer kleinen Einheit weg (Komplement); Ist erst nach Frist, eingefroren je Monat | mittel: k = 3; Plan-Zahlen sind ohnehin aus dem vollständigen Plan ableitbar (BR sieht `abweichungen`, `sicht.mjs:542`); Differenz über Monate mit Personalwechsel ungeprüft |
| 2 | Bestätigungsprotokoll an BR | `sicht.mjs:528–580` (`bestaetigungenBetriebsrat`) | Betriebsrat | Monat × Regel × Stufe | **3** („<3“), Schutzbefunde neutral | mittel: live gerechnet, nicht eingefroren – zwei Abrufe ergeben eine neue Bestätigung als Differenz; mit dem Plan kombinierbar |
| 3 | Erfüllungsbericht Planer (`verteilung` Spannweite/Überschreitung, `wege[].personen`, Zählwerte) | `erfuellungsbericht.mjs:69`, `:135–160`, `:300–320`; `luckenursache.mjs:117–141` | Leitung, Planung (`planer-aktion.mjs:27–28`) | Vorgabe, Stelle | Spannweite ab **3** | gering: operative Rolle sieht ohnehin Personen; Gate nicht nötig |
| 4 | Planer-Verteilung (Werte je Person) | `engine/verteilung.mjs:187–208` | Leitung, Planung (im Planer-Ergebnis) | Person | keine | operativ (Personenkennungen erforderlich) |
| 5 | Verteilungsanzeige (Wochenendnächte, Feiertage, Nächte, Wochenenden, kurzfristige Änderungen je Person, Mittel, Abweichung) | `engine/kennzahlen.mjs:17–46`; `src/ansichten/verteilung.jsx`; Navigation `src/app/navigation.js:54` (`staff.view`) | Leitung, Planung, Schichtverantwortung, **Betriebsrat** (`rechte.mjs:72–77`) | Person, Zeitraum frei (30/90/…) | keine | **hoch für BR**: personenbezogen mit Namen; ob „kurzfristige Änderungen“ in der BR-Sicht Daten haben, ist zu prüfen (`sicht.mjs:777`, `:1114`) |
| 6 | `planKennzahlen` (Befunde, Unter-/Überbesetzung, Stunden, `spanne`, Wochenenden) | `engine/kennzahlen.mjs:50–72` | Planung/Leitung; Quelle für `kennzahl.wert` | Zeitraum | keine | gering intern; **mittel**, wenn als `kennzahl.wert` je kleiner Einheit an einen KI-Anbieter geht (#7) |
| 7 | KI-Funktionen „ohne Personen“: F4 Leitungsbriefing, F8, F10, F11, F17, F18 (`kennzahl.wert`, Besetzung, Befundstufe je Einheit) | `intelligence/positivliste.mjs:64–106`; `felder.mjs:74` | Leitung/Planung; Ziel: externer Anbieter (Schalter AUS, `WP-I18` offen) | Einheit, Tag | keine | mittel: kleine Einheit + Tag + Befundstufe deutet auf Einzelne; Anbieter ist Dritter |
| 8 | KI F6 „Fragen an Daten“ (Besetzung je Tag, frei am Tag, Stundenkonto, Urlaub) | `intelligence/funktionen/fragen-an-daten.mjs:1–30` | Leitung, Planung (Positivliste); Rollensicht | Tag, Einheit, Person | keine | operativ; wiederholte Abfragen innerhalb der Rollensicht ohne neues Wissen |
| 9 | KI F15 Änderungsübersicht, F7A Altplan, F5 Werkstatt | `aenderungsuebersicht.mjs`, `altplan.mjs`, `nachrichten-werkstatt.mjs` | Leitung, Planung | Person, Zeile | – | operativ |
| 10 | Transparenzansicht KI (wer hat wann geschaltet: nur Rolle und Zeit) | `intelligence/transparenz.mjs:1–25` | Leitung, Planung, Betriebsrat | Funktion | – | gering: bei einer einzigen Leitung ist „Rolle“ = Person |
| 11 | BR-Lesesicht interner Vorgaben | `vorgaben.mjs:58–62` (`VORGABEN_BETRIEBSRAT_LESEN = false`) | Betriebsrat (AUS) | Vorgabe | – | aus; vor dem Einschalten Gate prüfen |
| 12 | Planer-Aggregate (Monatsblöcke je Person) | `engine/planeraggregate.mjs:1–40` | keine Ausgabe (interne Rechenstruktur) | Person × Monat | – | keines (nicht ausgegeben; WeakMap je Betriebsstand, Mandantengrenze) |
| 13 | Lohnausgabe/DATEV, Datenauskunft Art. 15 | `server/lib/monatsabschluss.mjs`, `server/lib/auskunft.mjs` | Leitung/Lohn; betroffene Person | Person | – | operativ bzw. eigene Daten; kein Aggregat |

Nicht gefunden: eine allgemeine Statistik- oder Berichtsfunktion mit frei wählbaren Filtern. Das senkt das Filterrisiko,
schließt es für künftige Auswertungen (F11, F12, WP-I-Pakete) aber nicht aus.

---

## 2. Anforderungen

| Kennung | Anforderung |
|---|---|
| K-1 | **Harte Mindestgröße k** (Vorschlag 5) für jede Zelle eines Aggregats an nicht-operative Empfänger; je Betrieb nur erhöhbar; gezählt werden **verschiedene Personen**, die zum Wert beitragen (wie `istSet`), nicht Datensätze. |
| K-2 | **Unterdrückung oder Zusammenfassung**: Zelle unter k → „<k“ ohne Zahl; wo fachlich sinnvoll Zusammenfassen zur nächsthöheren Ebene (Einheit → Bereich → Betrieb), nie Ausweis der Restgruppe. |
| K-3 | **Komplementärunterdrückung**: Lässt sich eine unterdrückte Zelle aus Summe minus übrige Zellen derselben Ausgabe berechnen, wird mindestens eine weitere Zelle unterdrückt (heute nur BR-Auswertung, Gesamtzeile). Gilt auch zwischen **gleichzeitig ausgegebenen** Ansichten (Tabelle + CSV + Grafik = eine Ausgabe). |
| K-4 | **Kumulativ über Zeit**: Werte abgeschlossener Zeiträume werden eingefroren (wie `brist:`); offene Zeiträume nur, wenn sie sich bis zum Abschluss nicht für Einzelne zurückrechnen lassen, sonst „noch nicht verfügbar“. Rollierende Fenster nur mit festen Stichtagen. |
| K-5 | **Filterkombinationen**: nur feste, vorab geprüfte Gruppierungen; jede Kombination aus Filtern unterliegt K-1 bis K-3 **nach** dem Filtern. |
| K-6 | **Abfragebudget** je Rolle, Betrieb und Zeitraum (z. B. n Auswertungen je Tag); darüber „Grenze erreicht“, keine Teilergebnisse. Vorhandene Bremse `bremse("auswertung", …)` (`daten.mjs:1562`) als Grundlage. |
| K-7 | **Rundung/Rauschen** nur bei rein statistischen Kennzahlen ohne Nachweiszweck (E-B5); nie bei Mitbestimmungs-, Prüf- oder Nachweiszahlen. |
| K-8 | **Abfrageprotokoll** datensparsam: Rolle, Betrieb, Ausgabeart, Zeitraum, Ergebnisstatus (vollständig/teilunterdrückt/abgelehnt) – keine Ergebniswerte, keine Personenkennungen, Löschfrist (Q-4). |
| K-9 | **Mandantentrennung**: Gate, Einfrieren und Budget je Raum **und** Betrieb (wie BR-Cache, Review K1). |
| K-10 | **Neue Ausgaben**: Jede neue aggregierte Ausgabe an nicht-operative Empfänger läuft durch das Gate; ein Test schlägt fehl, wenn eine Ausgabe ohne Gate registriert wird. |

---

## 3. Technisches Konzept

### 3.1 Zentrales Gate

```text
kleingruppe(zellen, { k, komplement: [[summe, teile…]], eingefroren?, rolle, zweck }) →
  { zellen: [{ schluessel, wert | null, unterdrueckt: bool, grund?: "unter_k" | "komplement" | "noch_offen" }],
    k, vollstaendig: bool }
```

- Eingabe je Zelle: Schlüssel (Gruppierung), Wert, **Menge beitragender Personen** (nur intern, nie Ausgabe).
- Reihenfolge: (1) unter k unterdrücken; (2) Komplementärgruppen prüfen, bis keine unterdrückte Zelle mehr berechenbar ist
  (einfache Regel: in jeder Summengruppe mit genau einer unterdrückten Zelle die kleinste weitere Zelle unterdrücken, bei
  Summenzelle diese); (3) offene Zeiträume nach K-4; (4) Ausgabe ohne Personenmengen.
- Rein, deterministisch, eine Konstante `KLEINGRUPPE_K`; die heutigen Konstanten `BR_MINDESTGRUPPE` (2×) und
  `VERTEILUNG_MINDESTGRUPPE` werden darauf zurückgeführt.

### 3.2 Einbindung je Ausgabe

| # (Inventar) | Einbindung |
|---|---|
| 1 BR-Auswertung | Zeilen durch `kleingruppe()`; vorhandene Gesamtzeilen-Sperre und Einfrieren bleiben (gleiches Ergebnis bei k = 3 als Regressionstest), danach k laut Entscheidung |
| 2 Bestätigungen an BR | Gate mit k; Zählwerte abgeschlossener Monate einfrieren (K-4), laufender Monat „noch offen“ |
| 3 Erfüllungsbericht | bleibt operativ; `VERTEILUNG_MINDESTGRUPPE` auf `KLEINGRUPPE_K` zurückführen (Wert laut Entscheidung, auch 3 möglich, da operativ) |
| 5 Verteilungsanzeige | für Rolle Betriebsrat ausblenden oder als Aggregat mit Gate (E-B4); für Leitung/Planung unverändert |
| 6/7 Kennzahlen an KI | Faktenpaket (`faktenpaketBilden`) wendet das Gate auf `kennzahl.wert` je Einheit an, bevor ein Anbieter etwas erhält |
| 10 Transparenz | Rolle statt Person bleibt; Hinweis, dass bei einer einzigen Leitung die Rolle die Person benennt |
| 11 BR-Vorgaben-Sicht | Voraussetzung vor dem Einschalten: Gate |

### 3.3 Tests

- Gate: Zellen k−1/k/k+1; Komplement (eine, zwei unterdrückte Zellen; Summe = Teil); mehrere Ebenen; leere Gruppen.
- **Differenzangriffe** (je als Sonde, wie Sonde P1/P2 der BR-Auswertung): Gesamt − übrige Einheiten; Monat t − Monat t−1
  bei Eintritt/Austritt einer Person; zwei Abrufe vor/nach einer Bestätigung; Filter A − Filter (A ∧ B); CSV gegen
  Bildschirm; Wechsel einer Person zwischen Einheiten im Monat.
- Budget: n-te Abfrage abgelehnt, kein Teilergebnis; Budget je Betrieb getrennt.
- Mandant: gleiche Personenkennung in zwei Betrieben, keine Vermischung.
- Mutationen: `<` → `<=` an k, Komplementregel entfernen, Einfrieren entfernen, Budget entfernen – je ein Test rot.
- Regressionsgleichheit der BR-Auswertung bei k = 3 vor Umstellung.

### 3.4 Migration, Rückwärtskompatibilität

- Ausgaben ändern sich nur für nicht-operative Empfänger; Leitung/Planung behalten Personenkennungen im Planer-Ergebnis,
  in Verbessern, Ersatzsuche und Verteilungsanzeige (erforderlich für die Einsatzplanung).
- k = 5 unterdrückt in kleinen Betrieben mehr Zeilen („<5“ statt „<3“); bereits eingefrorene BR-Monate bleiben eingefroren
  und werden beim Ausliefern zusätzlich durch das Gate geführt (nie mehr freigeben als damals).
- Oberflächen- und CSV-Texte „<3“ werden zu „<k“; Tests, die „<3“ festschreiben, werden angepasst (Code-Änderung, nicht in
  diesem Schritt).

### 3.5 Mitbestimmung

Einführung und Ausgestaltung technischer Einrichtungen, die zur Überwachung von Verhalten oder Leistung geeignet sind,
berühren § 87 Abs. 1 Nr. 6 BetrVG – hier nur benannt; Bewertung offen (Q-3). Betroffen sind vor allem #5 und #7.

---

## 4. Aufwand und Zuordnung

| Teil | min PT | max PT |
|---|---|---|
| Gate `kleingruppe()`, zentrale Konstante | 1 | 1,5 |
| BR-Auswertung und Bestätigungen (Gate, Einfrieren Bestätigungen) | 1,5 | 3 |
| Verteilungsanzeige BR, Erfüllungsbericht, KI-Faktenpaket | 1 | 2 |
| Abfragebudget, Abfrageprotokoll | 1,5 | 3 |
| Tests inkl. Differenzangriffe, Mutationen | 2 | 3 |
| Doku, Abnahme | 0,5 | 1 |
| **Summe** | **7,5** | **13,5** |

**Größte Risiken:** (1) Scheinsicherheit durch k allein, obwohl der BR den vollständigen Plan sieht – Schutzwirkung liegt
vor allem bei Ist- und Bestätigungsdaten; (2) personenbezogene Verteilungsanzeige für den BR; (3) Kennzahlen kleiner
Einheiten an einen externen KI-Anbieter, sobald `WP-I18` freigeschaltet würde; (4) zu hohes k macht die BR-Auswertung in
kleinen Betrieben inhaltsleer (fachliche Abwägung, Q-1).

**SSOT:** Verweis in `docs/acc45/work-packages.json`, Paket **WP-27** (Status unverändert). Umsetzung **Zuordnung offen**;
Berührungspunkte: `WP-27`/`WP-27c` (Folgearbeit), `E-30` (Rechtsprüfung inkl. BR-Auswertung), `WP-I16`/`WP-I18`
(KI-Faktenpaket), `WP-I8` (Erfüllungsbericht). Kein neues Paket angelegt.
