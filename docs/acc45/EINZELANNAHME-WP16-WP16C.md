# Einzelannahme WP-16 und WP-16c für V4.0 — Entscheidungsvorlage

> **Durch Aktivierung überholt: neu zu bewerten (2026-11-29, Betreiberanweisung abends).** Lohnexport und Korrekturrevisionen sind
> aktiviert (`LOHNEXPORT_AN = true`); die Annahmen unten (V4.0 ohne Lohnexport, 409-Sperre, ausgeblendete Oberfläche) gelten nicht mehr.
> WP-16 und WP-16c bleiben REVIEW. Offen und neu zu bewerten: die Zuschlagsbasis (Frage WP16C-Q10, extern; in der Lohnausgabe als
> vorläufig gekennzeichnet) sowie, ob die Vorlage für eine Einzelannahme überhaupt noch gebraucht wird. Stand der Aufhebung:
> `wp16c-nachweis.md`, Abschnitt „V4.0-Schnitt … aufgehoben“. Das Dokument bleibt als Begründungsspur erhalten.

Stand 2026-11-29, Kopf `f6b12686` (`integration/release-v4`). **Nur Vorlage:** nichts ist eingetragen, kein Paketstatus geändert
(beide bleiben REVIEW), kein Merge, kein Deploy. Die Entscheidung trifft der Betreiber.

**Kleines Glossar**
- **Gate G3 / G8:** automatische Prüfschritte vor dem Release. G3 prüft, dass nicht freigegebene Funktionen im Code ausgeschaltet sind (Sollwert = der erwartete Schalterstand, hier „aus“). G8 meldet unfertige Pakete mit hoher Priorität (P0/P1) als Blocker.
- **Einzelannahme:** Der Betreiber nimmt ein solches Paket mit schriftlicher Begründung bewusst in Kauf; es gilt dadurch nicht als fertig.
- **Konstante:** fester Wert im Programmcode, nicht über Einstellungen änderbar. **fail-closed:** im Zweifel gesperrt.
- **Exportmarke:** Vermerk im Monat, dass die Lohndatei schon bestätigt wurde. **Eingefroren (Freeze):** Beim Abschluss wird das Ist der Beschäftigten als unveränderlicher Stand festgehalten.
- **Erkennungslauf:** Suche in einer Kopie der Betriebsdaten, ob ein Betrieb eine Exportmarke oder eine laufende Korrektur hat.
- **Schema 1/2:** ältere Speicherform abgeschlossener Monate. **Teilweg (WP-48):** neuer, noch nicht eingeschalteter Weg, nur Änderungen statt des ganzen Datenbestands zu speichern.
- **409 / 413:** Fehlermeldungen des Servers: „jetzt nicht erlaubt“ bzw. „Datenmenge zu groß“.

**Hintergrund.** Betreiberentscheidung 2026-11-29: V4.0 ohne Lohnexport (Datei für die Lohnbuchhaltung) und ohne Korrekturrevisionen (nachträgliche Korrektur eines schon exportierten Monats); beides mit V4.1. Dazu: „Keine Einzelannahme WP-16/WP-16c; die kommt getrennt nach
Umsetzung und Prüfung“ (`BETREIBERAUFGABEN.md`, Entscheidung 1). Diese Vorlage ist diese Prüfung.

## 1. Ergebnis in je einem Satz

- **WP-16 (Pausen, Monatsabschluss, Arbeitszeitkonten, P1):** V4.0 kann Monate abschließen (danach ist die Ist-Zeit gesperrt) und vor einem Lohnexport wiederöffnen; es kann **keinen** Lohnexport bestätigen.
- **WP-16c (Lohnexport und Korrektur, P0):** Der ganze Weg „Lohnexport bestätigen, Korrektur beginnen, zweite Person gibt frei“ ist in V4.0 serverseitig und in der Oberfläche **abgeschaltet**; der Code liegt unbenutzt im Programm.

## 2. Was in V4.0 erreichbar ist

HISTORISCHE Spur, bis 2026-11-29: Lauf mit `v40-schnitt-lohnexport-aus.test.js` (aufgehoben) 9/9, `wp16c-abschlusspfad` + `monatsabschluss` 27/27 grün. Die Tabelle unten beschreibt den aufgehobenen V4.0-Schnitt. Seit der Aktivierung belegt `v40-lohnexport-verfuegbar.test.js` das Gegenteil (Lohnexport und Korrekturweg für die Leitung erreichbar). Testnamen: Anhang.

| Funktion | In V4.0 erreichbar? | Schutz | Beleg |
|---|---|---|---|
| Monat abschließen | ja (Leitung, Planung, Altrolle „Kundenrolle“/Probierraum) | Ist-Zeit danach auf allen Schreibwegen gesperrt | A1 |
| Wiederöffnen vor Lohnexport | ja (Leitung, Kundenrolle; Grund ≥ 10 Zeichen) | Verlauf mit Wann/Wer/Grund | A2 |
| Wiederöffnen bei Exportmarke (Altbestand, Wiederherstellung) | nein, 409 | fail-closed | A3 |
| Lohnexport bestätigen; Korrektur beginnen/freigeben/verwerfen | nein, 409 `LOHNEXPORT_NICHT_FREIGEGEBEN` | Konstante `LOHNEXPORT_AN = false`, nach Rollenprüfung, vor jedem Zugriff auf den Bestand; G3 prüft den Sollwert | A4, A5 |
| Knopf „Als CSV ausgeben“, Lohnexport-/Korrekturflächen | nein; alte Bedienwege senden nichts | an dieselbe Konstante gebunden | A6 |
| Summen je Lohnart, „Blatt zum Gegenlesen“ | ja, nur zur Kontrolle | keine Datei für die Lohnbuchhaltung | A6 |
| **Zuschlags-CSV** (Abrechnungsdaten, „Export“) | **ja, nicht gesperrt** | keine; liest bei abgeschlossenem Monat den eingefrorenen Stand (`wp16-nachweis.md`, M-neu-2) | **kein Test des Schnitts** (`src/app/aktionen/ausgaben.js` `exportZuschlaege`) |
| Arbeitszeitkonto | ja | Lohnartnummern (A-6, Lohnart 1200) ändern das Konto nicht | A7 |

## 3. Verbleibendes Risiko und Einordnung

| # | Risiko | Einordnung |
|---|---|---|
| R-a | **Altbestand mit Exportmarke oder laufender Korrektur:** solcher Monat lässt sich weder wiederöffnen noch ist eine laufende Korrektur freigebbar/verwerfbar (`wp16c-nachweis.md`, „Vor dem Produktions-Release (C1)“; A3). Ob es solche Betriebe gibt, ist nicht festgestellt; ein Werkzeug für den Erkennungslauf fand ich im Repository nicht. | **Vor Release erledigen**; bei Treffer entscheidet der Betreiber |
| R-b | **Zuschlags-CSV bleibt** (mit Personalnummer; Meldung „Export für die Lohnstelle“). Sie könnte als Abrechnungsgrundlage dienen, obwohl R-e ungeklärt ist. | **Vor Release entscheiden:** Warnhinweis „Auswertung, keine Abrechnungsgrundlage“ (kleine Codeänderung, nicht Teil dieser Vorlage) oder bewusst akzeptieren |
| R-c | **Altabschlüsse Schema 1/2:** als „nicht reproduzierbar“ gekennzeichnet; Lohnexport erst nach erneutem Abschließen möglich (`wp16-nachweis.md`, M-1); Korrekturbeginn 409 `KORREKTUR_BASIS_FEHLT` (`WP-16c-MESSUNG.md`, Abschnitt 3). Ohne Lohnexport kein Zahlungsrisiko. | **Akzeptieren**; Prüfung des echten Bestands: G5 |
| R-d | **Große Betriebe:** Voll-Speichern über rund 6 MB wird abgewiesen (413; 400 Personen × 12 Monate) — Änderungen dann nur über den Teilweg (`WP-16c-MESSUNG.md`, Nachtrag). Betrifft Plan/Ist, nicht den Lohnexport. | Bekannter WP-48-Blocker, **nicht** Teil dieser Annahme |
| R-e | **Zuschlagsbasis (WP-16c-Frage 10):** Samstagszuschlag auf Anwesenheit (8 h) statt Arbeitszeit nach Pause (7,5 h); Ist-Stand, keine Festlegung (`wp16c-fragen.md`). Wirkt in V4.0 nur auf Zuschlagsanzeige und Zuschlags-CSV. | **V4.1** (Lohnbüro) |
| R-f | **Zeitumstellung:** belegt nur für die Stempelkorrektur (`wp16c-nachweis.md`, Nachtrag Opus-Review). Konto/Zuschläge im Abschluss ungeprüft; #645 nennt „Zeitumstellung in Sperre, Ersatzsuche, Tagesgrenze“ (Commit 736c2d7c, nur Betreff gelesen). Nächste Umstellung März 2027. | **Akzeptieren mit Beobachtung** |
| R-g | **Kleingruppenschutz k = 5** (kleine Gruppen werden in Auswertungen verborgen; Commit 348096c3, nur Betreff gelesen): Einfluss auf Abschluss/Konto ungeprüft. | **Akzeptieren**, Hinweis im Pilot |
| R-h | **Nicht fachlich freigegeben:** E-29 (externe Prüfung), Lohnart 1200 (A-6) offen; WP-16-Review nur „teilweise“ (`work-packages.json`). Betrifft den abgeschalteten Teil. | **V4.1** |

## 4. Akzeptanzkriterien (`work-packages.json`)

- **WP-16:** „Pausenerfassung, ArbZG-Mindestpause-Warnung; Abschluss sperrt Ist; Wiederöffnen protokolliert“ — alle drei belegt (`wp16-nachweis.md`; A1, A2). Offen laut `notiz`: Betreibervorgabe „abnahmefähig erst mit WP-16c“, A-6, Review „teilweise“; Stufen integriert, Staging, fachlich freigegeben, produktiv = false.
- **WP-16c** (acht Kriterien: Revision 1 historisch, neue Revision mit Zeitpunkt/Berechtigten/Grund, Differenz, gekennzeichneter Korrekturexport, Rechte/Audit, zweite Freigabe, keine starre Frist, gesetzliche Berichtigungen): Nr. 1–7 im Code und lokal getestet (`wp16c-nachweis.md`, „Abdeckung der Akzeptanz/Prüfpunkte“; 35 Tests laut Nachweis), **in V4.0 stillgelegt**. Nr. 8 nur teilweise: Anlass „gesetzlich“ kennzeichnet; Ausnahme von der zweiten Freigabe offen. Einzelinhaber-Betriebe können nicht abschließen (Entscheidung 2b).

## 5. Offene Fachfragen (Texte nicht wiederholt)

- **WP-16c:** **9 offen:** 8 in der Notiz geführt (Fragen 1, 3, 5, 6, 7, R2, R7, L5 in `wp16c-fragen.md`) plus **WP-16c-Frage 10** (Zuschlagsbasis, neu aus PR #636). Die Produktseite ist am 2026-11-29 entschieden (2a–2j), die externe Bestätigung steht aus.
- **WP-16:** 1 externe (A-6 = **Paket 1, Frage 1**); sonst Betreiberwahlen „Wer darf abschließen?“, „Prüffälle ganz sperren?“ (`wp16-nachweis.md`, „Offene Entscheidungen“).
- **Anfragepakete** (`BETREIBERAUFGABEN.md`): 28 Fragen — Paket 1 Lohnbüro 4, Paket 2 (E-29, Berichtigung, Lohnzeilen, Aufbewahrung) 4, Paket 3 20 (andere Themen). Keine hat in V4.0 eine eigene Fläche; **Paket 1, Frage 4** (Zuschlagsgrundlage, = WP-16c-Frage 10) wirkt aber auf die Zuschlags-CSV.
- **Aufgelöst (statt Folge-PR):** `BETREIBERAUFGABEN.md` (Zeile ca. 817) führt die Zuschlagsgrundlage jetzt wahrheitsgemäß: Lohnexport und Korrekturen aus, die Zuschlags-CSV als Auswertung erreichbar (R-b), die Zuschlagsbasis (Frage 10) offen.

## 6. Empfehlung

- **WP-16:** Einzelannahme für V4.0 **empfohlen** unter (X) Erkennungslauf R-a erledigt und (Y) Entscheidung zu R-b; formal mit WP-16c verknüpft, da WP-16 laut Betreibervorgabe erst mit WP-16c abnahmefähig ist.
- **WP-16c:** Einzelannahme für V4.0 **empfohlen unter X und Y** und bei G3 = GO (Sollwert `false` im Kandidaten); **noch nicht**, solange der Erkennungslauf fehlt oder die Sperre am Kandidaten nicht bestätigt ist.

**Wortlaut für die Freigabedatei (Vorschlag, NICHT eingetragen; Format laut `RELEASE-PROZESS.md`, jeder Eintrag einzeln mit Grund):**

```json
"akzeptiertePakete": [
  { "id": "WP-16",  "grund": "V4.0 ohne Lohnexport: Monatsabschluss und Arbeitszeitkonten sind enthalten, Lohnexport und Korrekturen sind hart abgeschaltet (LOHNEXPORT_AN = false, Gate G3 GO). Erkennungslauf auf Sicherungskopie am <Datum>: <kein Treffer | Entscheidung zu Treffern>. Zuschlags-CSV: <Hinweis ergänzt | bewusst akzeptiert>. Fachliche Freigabe, A-6 und E-29 bleiben offen." },
  { "id": "WP-16c", "grund": "Korrekturrevision nach Lohnexport ist im Code vorhanden, in V4.0 aber nicht erreichbar (409 LOHNEXPORT_NICHT_FREIGEGEBEN, Oberfläche aus). Aktivierung erst mit V4.1 nach externer fachlicher Prüfung (E-29) und Antworten der Fachpersonen. Erkennungslauf am <Datum>: <Ergebnis>." }
]
```

**Die Annahme bedeutet NICHT:** keine Aktivierung von Lohnexport oder Korrektur; kein Verzicht auf Fertigstellung und fachliche Freigabe in V4.1; keine Statusänderung (REVIEW); keine Annahme von Befunden (`akzeptierteBefunde`, G9) und keine Annahme folgebedingter Pakete (WP-48, WP-14c) — diese bleiben getrennt.

## 7. Was ich NICHT geprüft habe

- Keinen Erkennungslauf, keine echten Betriebsdaten, keine VPS-Messung, keine Browser-/Smartphone-Prüfung. Nur drei Testdateien selbst ausgeführt; `wp16c-korrekturrevision` 35/35 und Mutationen aus den Nachweisen übernommen.
- Nicht verfolgt, ob Altabschlüsse Schema 1/2 Zahlen „live“ neu rechnen; Zeitumstellung und k = 5 im Konto/Abschluss nicht geprüft.
- Keine fachliche, arbeits-, tarif- oder steuerrechtliche Bewertung; G3/G8 nicht am endgültigen Kandidaten geprüft.

## Anhang: Testbelege (Datei: Testname, gekürzt)

A3 bis A7 nennen die bis 2026-11-29 gültige, inzwischen aufgehobene Datei `v40-schnitt-lohnexport-aus.test.js` (die Kurzform `v40…` meint sie) und ihre damaligen Aussagen (Sperre bei `LOHNEXPORT_AN = false`). Diese Aussagen gelten nicht mehr; die Nachfolgerin `v40-lohnexport-verfuegbar.test.js` prüft den aktiven Zustand.

- **A1** `monatsabschluss.test.js`: „Abschließen: Beschäftigte, Schichtverantwortung, Betriebsrat, Betreiber 403; Planung 200 …“, „PUT /api/bestand … Ist-Zeit ändern, anlegen, löschen → 403 MONAT_ABGESCHLOSSEN …“; `wp16c-abschlusspfad.test.js`: „Abschluss sperrt Ist-Änderungen; der Export kommt aus dem eingefrorenen Stand …“.
- **A2** `monatsabschluss.test.js`: „Wiederöffnen durch die Leitung: Grund, Wann, Wer im Verlauf …“, „die Kundenrolle (Probierraum) darf wiederöffnen …“. Berechtigte laut `wp16-nachweis.md`, Abschnitt „Abschließen und Wiederöffnen“.
- **A3** `v40-schnitt-lohnexport-aus.test.js` (bis 2026-11-29, aufgehoben): „Altbestand mit bestätigter Exportmarke: Wiederöffnen bleibt abgelehnt (fail-closed), korrektur-* gesperrt; laufende Korrektur weder freigeben noch verwerfen“.
- **A4** `v40…`: „LOHNEXPORT_AN ist im Code false, eine harte Konstante ohne Umgebungsvariable …“; „frischer Betrieb: Lohnexport und jede Korrekturaktion 409 LOHNEXPORT_NICHT_FREIGEGEBEN, Bestand byte-gleich; Rolle vor Sperre …“.
- **A5** `v40…`: „G3 kennt LOHNEXPORT_AN, PLANER_AN und PLANER_AGGREGATE_AN … mit Sollwert false“; Gegenprobe „Mutation: mit freigegebener Konstante … gehen dieselben Aufrufe durch“.
- **A6** `v40…`: „Lohnausgabe: ‚Als CSV ausgeben‘ fehlt (mit Hinweis), Summen und Blatt zum Gegenlesen bleiben …“; „Aktionen der Oberfläche senden bei AUS nichts …“.
- **A7** `v40…`: „andere Lohnartennummern (auch Mehrarbeit) ändern Konto offen und abgeschlossen nicht; die Lohnzeile folgt dem Konto“.
