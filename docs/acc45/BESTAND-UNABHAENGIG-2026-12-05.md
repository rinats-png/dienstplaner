# Bestandsanalyse: was ohne weitere Entscheidung geht (W203 Teil 3, 05.12.2026)

## Grundlagen

**Quellen:**
- `ABSCHLUSS-ABGLEICH.md` (Stand nach W200, W202 und W203);
- `INTERN-BLOCKIERT.md` (W121);
- `docs/kennzahlen/funktionen.json`, Stand 04.12.: 8 intern, 34 in Umsetzung, 24 extern;
- `ENTSCHEIDUNGSLISTE.md` B („weiter offen“);
- gesammelte Fragen in `CENTRIC-STAND.md`.

Gezählt wird je Paket bzw. je Lücke, nicht je Kennzahlzeile.

**Klassen:**
- **(a) vollständig blockiert:** Nichts Sinnvolles ist ohne Entscheidung, Produktion, VPS oder externe Stelle machbar.
- **(b) teilweise unabhängig:** Eine benannte Teilaufgabe geht jetzt. Der Rest hängt an einer Entscheidung oder Abnahme.
- **(c) technisch fertig, nicht freigegeben:** Gebaut und geprüft, dunkel. Es fehlen Einschalten, Image (E-8) oder Live-Abnahme.
- **(d) ohne weitere Entscheidung vollständig umsetzbar:** Die Entscheidung ist schon getroffen, es fehlt nur Arbeit.

**Aufwand:** S = bis ½ Tag, M = ½–2 Tage, L = mehr als 2 Tage. **Nutzen:** h, m oder n.

Die Einordnung ist eine Einschätzung aus den Quellen. Was nicht im Code nachgeprüft wurde, ist mit „(Quelle)“ markiert.
Das E-8-Bündel (Z9, Z11, Alarm-Webhook, Zugangserneuerung) ist nicht Gegenstand von Arbeit, nur von Einordnung.

## (d) Ohne weitere Entscheidung vollständig umsetzbar

| Paket | Grundlage (Entscheidung) | Teilaufgabe | Aufwand | Nutzen |
|---|---|---|---|---|
| A-6 Rollenname in festen Texten (Navigation, Rollenvergabe `main.jsx`, KI-Pause) | A-6 „BR/PR/MAV unterscheiden“; Koordinator 05.12.: keine Textentscheidung nötig | `rollenName(m, "betriebsrat")` statt „Betriebsrat“, Pins per Nachtrag. **Beauftragt (nach Teil 3).** | S–M | m |
| A-8 Raumlöschungen (Art. 17) im Löschbuch | A-8 „Restore macht Löschungen nicht unkontrolliert wieder wirksam“ | Art `raum` in `loeschbuch.mjs`, Prüfung bei der Wiederherstellung | M | h (Datenschutz) |
| A-8 `testanspruch:` nach 12 Monaten minimieren | A-8 „Missbrauchsschutz Testbetriebe minimiert 12 Monate“ | Löschlaufregel für `provisionierung.mjs:383/421`, dunkel wie der übrige Löschlauf | S | m |
| A-8 Laufzeitregister der Regelfreigaben | A-8 „Löschung erst nach Bestätigung“; heute ist der Status eine Code-Konstante | Register (Regel-ID, Status, wer, wann) als Serverfeld; Konstante bleibt Vorgabe | M | m |
| A-5 Übersicht `veralteteFolgemonate` | A-5 „veraltete Folgemonate kennzeichnen“ | eigener Weg in der Oberfläche (heute nur je Monat) | S–M | n |
| P2-34 Folgeauftrag HI-1 (Quelle) | technisch, keine Entscheidung (ENTSCHEIDUNGSLISTE, Kategorie B) | Hinweis in gepinnter Datei, Nachtrag | S | n |

## (b) Teilweise unabhängig umsetzbar

| Paket | Jetzt machbare Teilaufgabe | Was weiter hängt | Aufwand | Nutzen |
|---|---|---|---|---|
| S2/S5 Teilspeicherung, Abschluss segmentweise (Messung WP-48.9) | Lokale HTTP-Matrix 60/150/400 × 12/24/36, `wp48-nachweis.md`, Rauchtest (INTERN-BLOCKIERT Nr. 1) | Staging-Bestätigung (extern) | M (1–1,5 T) | h (2 interne Blocker) |
| S1 Voll-PUT (WP-48-GB) | unabhängiges Review des behobenen Befunds | P2-9, P2-20, P2-32 (Betreiber) | S | m |
| A-6 Standard aggregiert, Mindestgruppe | aggregierte BR-Sicht als Vorgabe dunkel hinter `CENTRIC_BR_GELTUNG_SERVER` bzw. eigenem Schalter (Entscheidung „Standard aggregiert“ liegt vor). **W207: nach Teil 1 gestoppt, siehe Abschnitt „W207 Teilplanung“.** | Einschalten nach E-30 | L | h |
| A-6 Schutz vor kombinierten Rückschlüssen | Differenzschutz über Mehrfachabfragen in `br-auswertung.mjs` (Schwelle aus der Mindestgruppe). **W207: gestoppt, Maßnahmenauswahl offen (E-B3), siehe „W207 Teilplanung“.** | Einschalten mit der aggregierten Sicht | M | m |
| A-6 Protokollierung ohne Ergebniswerte | Protokollzeile für BR-Lesezugriffe (wer, was, wann, ohne Werte), dunkel. **W206: gestoppt, Entscheidung nötig.** Die Betreiberentscheidung F18 schließt die routinemäßige personenbezogene Protokollierung fachlicher BR-Lesezugriffe aus (`docs/acc45/F18-IST-STAND.md`, gepinnt durch `w170-f18-br-lesen.test.js`); eine Zeile mit „wer“ widerspräche ihr, auch dunkel als Vorbereitung. Frage an den Betreiber: F18 ändern (und wer liest), oder Zeile ohne Person (nur Rolle, Betrieb, Weg, Zeit)? | Betreiberfrage: ob und wer liest | S–M | m |
| A-7 Ausgleich je Person, Verstöße melden | Liste offener Ausgleichspflichten je Person, aktive Meldung (heute nur Rechenweg `fachlogik.js:713-733`) | Obergrenze `ausgleichWochen` (R-8), E-A4 | M | h |
| A-7 Tarifbindung (R-6) | Merkmal `tarifbindung` am Betrieb als Datenfeld mit Beleg, ohne Wirkung. **Erledigt (W206 Teil 2):** `einstellungen.tarifbindung`, Prüfung am Schreibweg (422 `TARIFBINDUNG_UNGUELTIG`, nur neu oder geändert), keine Oberfläche, kein Leser | Sperre und Übernahme nach § 7 Abs. 3 (R-6) | S–M | m |
| A-7 lange Einsätze (24 h) | ungeplante lange Einsätze erfassbar machen (`zeiterfassung.mjs:48-50`). **W206: gestoppt, mehr als M und eine Fachfrage.** Beginn = Ende ist an vier Stellen gesperrt: Selbstauskunft (`zeiterfassung.mjs` `selbstauskunftPruefen`, dazu die Sperre „Ende vor Beginn, Plan nicht über Mitternacht“), Korrektur (`stempelintegritaet.mjs` `korrekturAnhaengen`), Antrag (`korrekturworkflow.mjs` `antragStellen`) und dessen Genehmigung, die den Antrag erneut prüft. Ein ausdrückliches Merkmal „24 h“ müsste durch alle vier Wege und den Antragsdatensatz laufen, dazu Oberfläche (gepinnte Dateien) und ein neuer dunkler Schalter. Fachfrage: Braucht eine ungeplante 24-h-Angabe der Person eine Bestätigung der Leitung? | Grundlage für Dienste über 10 h | M | m |
| A-7 JArbSchG § 13 (Befund W203) | Prüfung 12 h Freizeit für Jugendliche als Befund „hinweis“, dunkel | ob hart oder Hinweis (Betreiber, nach fachlicher Prüfung) | S–M | h |
| A-8 Nachweise je Eintragsart | Datenmodell Frist je Eintragsart, Anker „Ende der Nutzung“ (`branchenmodule.mjs:813`). **Erledigt (W206 Teil 5):** `server/lib/eintragsfristen.mjs` (Regel `AUFB-EINTRAGSART-01`, vorläufig), ohne Leser, keine Löschwirkung | Bestätigung der Fristen | M | m |
| A-8 Gesundheitsdaten | Warnung gegen Diagnosebegriffe in `notiz` bei Krankmeldungen | Nachweis der Rechtsgrundlage | S | m |
| A-8 Vertragsende | Status Vertragsende und geplante Löschung als Daten, Lauf dunkel. **W206: gestoppt, Entscheidung nötig.** Es gibt keinen Ort für Vertragsdaten des Kunden: Raum, Konto und Bestand kennen weder Vertrag noch Kündigung, gelöscht wird nur von Hand (`raumloeschung.mjs`, Betreiber). Dafür braucht es einen neuen Ablageort mit Schreibweg des Betreibers (zweiter Faktor) und die Frist (S-9, offen). Ein Modell ohne Datenquelle wäre keine Angabe „als Daten“. Frage an den Betreiber: Wo liegt der Vertragsstatus, und wer pflegt ihn? | Frist | M | m |
| A-1 E7-W Rückruf (W20, nicht integriert) | Review und Integration des gebauten, fail-closed Stands | wer Rückrufwege hinterlegt und bestätigt (Betreiber; kein zweites Betreiberkonto, E-8) | S–M | m |
| P2-38 ZEIT-B Stufe 1 / ZEIT-D (Quelle) | Datenmodell hinter Schalter (E1–E8 entschieden) | BR und Recht vor Produktivsetzung; hohes Risiko | L | m |
| R8 Stempelkorrektur | Statusentscheid und PR-Beleg | Last-500 auf Staging (extern) | S | m |

## (c) Technisch fertig, nicht freigegeben

| Paket | Wartet auf |
|---|---|
| E-6 Branchenmodule und Pakete (M1, M3–M12, K1–K4, D3, Z17; 17 Punkte) | Image und Freischalten im Pilot (E-8) |
| E-16 Konten, Registrierung, 2FA (Z3, Z4, Z8, Z19–Z22) | 2FA-Pflicht und Zugangserneuerung (E-8) |
| A-1 Kontowiederherstellung (Z10) | Schalter `CENTRIC_KONTOWIEDERHERSTELLUNG` bleibt aus; Betreiber mit 2FA |
| E-9 Schichtmodelle (P6, T11), A-3 Fassungen-Oberfläche (W202), P2-29 B (W201) | Image; Stichtag je Betrieb (Erlaubnisliste) |
| A-5 Lohn (S6, S7) | Einschalten der `CENTRIC_LOHN_*`; Rechtsprüfung AUFB-LOHN-01 |
| A-6 Intelligence-Steuerung (R15), BR-Lesesicht der Vorgaben (`VORGABEN_BETRIEBSRAT_LESEN`) | Image bzw. rechtliche Rückmeldung (E-30) |
| A-4 Entwurfsmodell, Mitwirkungshinweis | `ENTWURFSMODELL_AN` nach H-32; Ausgabe nach Rechtsprüfung P18 |
| S4 Monatsabschluss (WP-16) | Statusentscheid Koordinator „abnahmefähig mit WP-16c“ |
| R9 Selbstauskunft | Opus-Delta-Prüfung W204; danach F12 (Betreiber) |
| E-10 Kontaktformular (W3) | Postfach und Schalter (Betreiber) |
| E-5 Design (D14, W108–W112) | nächstes Image |
| W200 Löschregeln, Übergaben, Mindestgruppe-Feld | Image; Regeln vorläufig, löschen nichts |
| F6 ICS-Altfeeds, F9 Art. 16 bei ausgeschaltetem Modul | Image |

## (a) Vollständig blockiert

| Paket | Blocker |
|---|---|
| A-7 R-1 bis R-10 (Antworten) | Rechtsprüfung E-30 / E-A1–E-A5; Fälle vorbereitet (W203) |
| Rechtsseiten, Preise öffentlich, Rechtliches in der App | Rechtsfreigabe WP-36/E-18 |
| Intelligence mit Sprachmodell, Hilfe-Assistent | kein Anbieter/Gateway (E-25–E-28) |
| R12 Planer-Freigabe (Rechenpool) | Messung produktionsnah |
| P15 Krankmeldung: Mail live | Produktion bzw. Prüfpostfach |
| Externe Abnahmen (Mobil, PWA, Offline, Geo, WCAG-Zoom) | Geräte und Prüfer (E-2–E-6, WP-40 B3–B8) |
| Löschen „an“ (A-8) | Bestätigung der Fristen (FN-32, AUFB-LOHN-01) |
| Sicherungen Nachlauf S2/S5, Host-Sicherung live | Betreiber (E-20), VPS |
| A-4 Mitteilung bei nur freien Tagen | Auslegung „alle Betroffenen“ (Betreiber) |
| A-7 `jugendschutz.mehrschichtig` nur durch die Leitung | **Korrektur nach Quellenprüfung (W203):** Die Betreiberentscheidung vom 03.11.2026 lautet ausdrücklich „Jugendschutz-Schalter ‚mehrschichtig‘ auch für die Planung“ (`STATUS.md:483`; `rechte.mjs:1426-1433` „Nutzerentscheidung“; Pin `abnahme-a-b.test.js:292`). A-7 vom 03.12. („nicht per Einstellung umgehbar“) hebt sie nicht ausdrücklich auf. Der Schalter ist eine gesetzliche Option (§ 14 Abs. 2 Nr. 2 JArbSchG), keine Umgehung. Ob nur die Leitung ihn setzen darf, entscheidet der Betreiber. Nicht gebaut. |
| E-8-Bündel | E-8 (nicht anfassen) |
| Handbuch, Tour und Normzitate je Vertretungsart | gesammelte Textentscheidung |

## W207 Teilplanung: aggregierte BR-Sicht und Differenzschutz (A-6)

**Ergebnis von Teil 1:** Gestoppt. Zwei Entscheidungen fehlen, und der Umfang geht deutlich über L.

**Quellen, wörtlich:**
- `ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md` §6: „Leserechte bleiben. Standard aggregiert; Mindestgruppe 5 als technischer Schutzwert (nicht als gesetzliche Grenze bezeichnen), je Betrieb erhöhbar; Schutz vor kombinierten Rückschlüssen; datensparsame Lesesicht der Planungsvorgaben; verhältnismäßige Protokollierung ohne Ergebniswerte.“
- `KONZEPT-KLEINGRUPPEN.md` (Entscheidungsstand 2026-11-29):
  - k = 5 ist verbindlich.
  - Die Berücksichtigungspflicht von E-B3 ist entschieden: Differenzbildung, wiederholte Abfragen, Filterkombinationen, indirekte Identifizierbarkeit. Die **Maßnahmenauswahl, Budgetgrößen und Protokollfrist bleiben FREIGABE OFFEN**.
  - E-B2 (Abgrenzung operativ/aggregiert) ist offen.
  - E-B4 (Verteilungsanzeige für den BR) ist ein Prüfauftrag.
- `F32-BR-GELTUNG.md`: Eine sofortige Einschränkung von Einzelpersonendaten bestehender BR-Zugänge ist „eine eigenmächtige Einschränkung gesetzlicher Informationsrechte (§ 80 BetrVG), die der Betreiber ausschließt“.

**Ist-Stand:**
- **`br-auswertung.mjs`** (eigener Weg `/api/br-auswertung`, nur BR mit `audit.view`) liefert nur Aggregate je Monat × Einheit plus Gesamtzeile. Die Mindestgruppe kommt aus `kleingruppeK`; unter k steht „<k“. Gegen Differenzbildung ist schon gebaut:
  - Komplementsperre: Die Gesamtzeile entfällt bei einer kleinen Einheit.
  - Das Ist gibt es erst nach Monatsabschluss und Nachbestätigungsfrist.
  - Das Ist wird je Monat atomar eingefroren (`brist:`); eine Zeile, die damals fehlte, bekommt nie mehr ein Ist.
  - Bei Unlesbarkeit ist der ganze Monat fail-closed.
- **`kleingruppe.mjs`:**
  - `KLEINGRUPPE_K = 5` mit `kleingruppeK(m)`, je Betrieb nur erhöhbar.
  - Schreibprüfung (W75) und Eingabefeld (W200).
  - Leser sind `sicht.mjs` (Bestätigungszähler), `br-auswertung.mjs` und `engine/erfuellungsbericht.mjs`.
- **`CENTRIC_BR_GELTUNG_SERVER` (F32, aus):** Begrenzt den BR ohne Person auf seine Einheit, mit tagesgenauem Filter (`sicht.mjs` `brGeltungFiltern`). Er **aggregiert nicht**: Im Geltungsbereich bekommt der BR weiter Einzelpersonen.
- **`GET /api/bestand` für den BR:** Er bekommt heute den Plan mit Personenbezug (`sicht.mjs`, Katalog `BETRIEB`, Spalte BR, z. B. `abweichungen`, `abwesenheiten`, `personen`). Alle BR-Ansichten der Oberfläche rechnen daraus.
- **Offene Differenzlücke (E-B3 Hinweis):** Die Bestätigungszähler (`bestaetigungenBetriebsrat`) zählen live. Zwei Abrufe vor und nach einer Bestätigung ergeben deren Differenz.

**Fehlende Entscheidungen:**
1. **Was heißt „Standard aggregiert“ neben „Leserechte bleiben“?**
   - (a) Nur Auswertungen sind standardmäßig aggregiert (wie heute `/api/br-auswertung`). Der Plan mit Personenbezug bleibt lesbar; dann ist A-6 weitgehend erfüllt und es bleibt nur der Differenzschutz.
   - (b) Auch `GET /api/bestand` liefert dem BR standardmäßig nur Aggregate. Einzelpersonen gibt es nur auf ausdrückliche Einräumung (Rechtsgrundlage, Freigabevermerk; WP19 O1 a). Das schränkt bestehende Informationsrechte ein; nach F32 braucht das Inventur, Einräumung und Information des BR. Zu klären ist auch, wer die Einräumung setzt.
2. **Maßnahmen gegen Differenzbildung (E-B3)** für die noch offenen Ausgaben, vor allem die Bestätigungszähler:
   - Einfrieren abgeschlossener Monate wie das BR-Ist;
   - Komplementärunterdrückung;
   - Abfragebudget je Rolle und Zeitraum (Budgetgröße);
   - Abfrageprotokoll (Frist, und F18 beachten).

**Teilplanung nach Entscheidung:**
- **Bei 1 (a):** Differenzschutz der Bestätigungszähler, Umfang M. Vergangene, abgeschlossene Monate werden je Monat eingefroren wie `brist:`, der laufende Monat nur als „<k“ oder gar nicht. Dazu Sonden wie P1/P2 und Tests je Rolle (BR mit/ohne Person, Leitung, Mitarbeiter).
- **Bei 1 (b):** Umfang deutlich über L. Nötig sind:
  - Server: neue BR-Sicht „aggregiert“ in `sicht.mjs`. Eine Positivliste wie `BR_GELTUNG_REGELN` setzt Personen und Personenschlüssel auf leer und rechnet Aggregate über die Mindestgruppe. Sie steht hinter einem **eigenen** Schalter, weil F32 den Geltungsbereich begrenzt, nicht aggregiert. Ein gemeinsamer Schalter schaltete beides zugleich ein, eine Vermischung zweier Entscheidungen.
  - Einräumungsweg für Einzelpersonen.
  - Eigene BR-Ansichten der Oberfläche (Plan, Personaleinsatz, Abwesenheiten als Zählwerte), betrifft gepinnte Dateien.
  - Inventur, Information des BR, Einschalten nach E-30.
- **In beiden Fällen:** zuerst die Entscheidung zu E-B3 (Maßnahmen und Budgets). Ohne sie wäre ein Differenzschutz eine eigenmächtige Maßnahmenwahl.

## Empfehlung für die Reihenfolge

Nur (d) und (b), Nutzen vor Aufwand:

1. A-6 Rollenname in festen Texten (erledigt, W203).
2. ~~A-7 `mehrschichtig` nur Leitung~~: nach Quellenprüfung keine (d), sondern eine Betreiberfrage (siehe (a)).
3. S2/S5 Messung WP-48.9.
4. A-8 Raumlöschungen im Löschbuch (erledigt, W203). **Rückweg-Vermerk:** Nach der ersten Raumlöschung mit einem Stand ab W203 (Löschbuch-Art `raum`) liest der Rückweg-Stand `5a1dca7b` das Löschbuch (`CENTRIC_ZUSTAND/loeschungen.json`) als beschädigt, weil er die Art `raum` nicht kennt. Ohne Schalter `CENTRIC_LOESCHBUCH` sperrt er dadurch keinen Raum. Alle weiteren Löscheinträge (Personen, Löschläufe, Konten) laufen dann aber nur als Nachtrag (`/gesund`: „Nachtrag offen“), bis wieder vorwärts ausgeliefert wird. **Empfehlung:** keine Raumlöschung, solange kein sicherer Vorwärtsstand feststeht. Steht auch im Betriebshandbuch, Abschnitt 4.
5. A-7 Ausgleichsliste je Person (erledigt, W203; aktive Meldung offen).
6. A-8 `testanspruch` nach 12 Monaten.

Danach die übrigen (b), jeweils nur die benannte Teilaufgabe und dunkel.
