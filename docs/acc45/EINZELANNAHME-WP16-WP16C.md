# Einzelannahme WP-16 und WP-16c für V4.0 — Entscheidungsvorlage

Stand 2026-11-29, Kopf `f6b12686` (`integration/release-v4`). **Nur Vorlage:** nichts ist eingetragen, kein Paketstatus ist geändert
(beide bleiben REVIEW), kein Merge, kein Deploy. Die Entscheidung trifft der Betreiber.

**Worum es geht.** Das Release-Gate G8 meldet unfertige Pakete mit hoher Priorität (P0/P1) als Blocker. Der Betreiber kann ein solches Paket
einzeln „annehmen“ (mit Begründung in der Freigabedatei). Die Annahme sagt nur: „Ich nehme den Rest-Zustand für V4.0 bewusst in Kauf.“
Sie erklärt das Paket nicht für fertig. Betreiberentscheidung vom 2026-11-29: V4.0 ohne Lohnexport (Datei für die Lohnbuchhaltung) und ohne
Korrekturrevisionen (nachträgliche, gekennzeichnete Korrektur eines schon an die Lohnbuchhaltung gegebenen Monats); beides erst mit V4.1
(`BETREIBERAUFGABEN.md`, Zeile 1 der Entscheidungstabelle: „Keine Einzelannahme WP-16/WP-16c; die kommt getrennt nach Umsetzung und Prüfung“).

## 1. Ergebnis in je einem Satz

- **WP-16 (Pausen, Monatsabschluss, Arbeitszeitkonten, P1):** V4.0 kann Monate abschließen (danach ist die Ist-Zeit gesperrt und eingefroren),
  vor einem Lohnexport wiederöffnen (mit Grund, protokolliert) und das Stundenkonto führen; es kann **keinen** Lohnexport bestätigen.
- **WP-16c (Lohnexport und Korrektur, P0):** In V4.0 ist der gesamte Weg „Lohnexport bestätigen, Korrektur beginnen, zweite Person gibt frei“
  serverseitig und in der Oberfläche **abgeschaltet**; der Code liegt unbenutzt im Programm und wird mit V4.1 aktiviert.

## 2. Was in V4.0 erreichbar ist

Geprüft am Kopf `f6b12686`: `v40-schnitt-lohnexport-aus` 9/9, `wp16c-abschlusspfad` und `monatsabschluss` zusammen 27/27 grün (Lauf 2026-11-29, lokal).

| Funktion | In V4.0 erreichbar? | Schutz | Beleg (Datei: Testname) |
|---|---|---|---|
| Monat abschließen, Ist-Zeit danach gesperrt | ja (Leitung, Planung) | Rollenprüfung; Prüffälle sperren; alle Schreibwege gesperrt | `monatsabschluss.test.js`: „Abschließen: Beschäftigte … 403; Planung 200 …“, „PUT /api/bestand … 403 MONAT_ABGESCHLOSSEN“; `wp16c-abschlusspfad.test.js`: „Abschluss sperrt Ist-Änderungen; der Export kommt aus dem eingefrorenen Stand …“ |
| Wiederöffnen vor einem Lohnexport | ja (nur Leitung, Grund ≥ 10 Zeichen) | Verlauf mit Wann/Wer/Grund | `monatsabschluss.test.js`: „Wiederöffnen durch die Leitung: Grund, Wann, Wer im Verlauf …“ |
| Wiederöffnen eines Monats mit Exportmarke (Altbestand, Wiederherstellung) | nein, 409 `KORREKTUR_ERFORDERLICH` | sperrt weiterhin (fail-closed = im Zweifel zu) | `v40-schnitt-lohnexport-aus.test.js`: „Altbestand mit bestätigter Exportmarke: Wiederöffnen bleibt abgelehnt …“ |
| Lohnexport bestätigen | nein, 409 `LOHNEXPORT_NICHT_FREIGEGEBEN` | feste Konstante `LOHNEXPORT_AN = false` (nicht per Einstellung änderbar), nach Rollenprüfung, vor jedem Lesen/Schreiben | `v40…`: „LOHNEXPORT_AN ist im Code false …“, „frischer Betrieb: Lohnexport und jede Korrekturaktion 409 …, Bestand byte-gleich“ |
| Korrektur beginnen, freigeben, verwerfen | nein, dieselbe 409 | wie oben; Gate G3 prüft den Sollwert `false` | `v40…`: „G3 kennt LOHNEXPORT_AN … mit Sollwert false“; Gegenprobe „Mutation: mit freigegebener Konstante … gehen dieselben Aufrufe durch“ |
| Knopf „Als CSV ausgeben“ (Lohndatei), Lohnexport-/Korrekturflächen | nein, fehlen; alte Bedienwege senden nichts | Oberfläche und Aktionen an die Konstante gebunden | `v40…`: „Lohnausgabe: ‚Als CSV ausgeben‘ fehlt …“, „Aktionen der Oberfläche senden bei AUS nichts …“ |
| Summen je Lohnart, „Blatt zum Gegenlesen“ | ja, nur zur Kontrolle | keine Datei für die Lohnbuchhaltung | `v40…`: dieselbe Lohnausgabe-Prüfung |
| **Zuschlags-CSV** („Abrechnungsdaten“, Knopf Export) | **ja, nicht gesperrt** | keine Sperre durch den V4.0-Schnitt; liest bei abgeschlossenem Monat den eingefrorenen Stand (`wp16-nachweis.md`, M-neu-2: `zuschlagStunden`/`zuschlagWert` aus dem Freeze) | Code: `src/app/aktionen/ausgaben.js` `exportZuschlaege`; **kein Test des Schnitts dafür**; Einordnung `wp16c-nachweis.md`, Abschnitt V4.0-Schnitt („Zuschlags-Export … bleiben“) |
| Arbeitszeitkonto (Lohnart-1200-Frage A-6) | ja | Konto rechnet ohne Lohnartennummer; die Lohnzeile folgt dem Konto, nie umgekehrt | `v40…`: „andere Lohnartennummern (auch Mehrarbeit) ändern Konto offen und abgeschlossen nicht …“ |

## 3. Verbleibendes Risiko und Einordnung

| # | Risiko (ehrlich) | Einordnung |
|---|---|---|
| R-a | **Altbestand mit Exportmarke oder laufender Korrektur:** Ein Betrieb, der früher einen Lohnexport bestätigt oder eine Korrektur begonnen hat, lässt sich weder wiederöffnen noch eine laufende Korrektur freigeben/verwerfen (`wp16c-nachweis.md`, „Vor dem Produktions-Release (C1)“; Test „… laufende Korrektur weder freigeben noch verwerfen“). Ob es solche Betriebe gibt, ist nicht festgestellt; ein Werkzeug für den Erkennungslauf habe ich im Repository nicht gefunden. | **Vor Release erledigen** (Erkennungslauf auf einer Sicherungskopie; bei Treffer entscheidet der Betreiber) |
| R-b | **Zuschlags-CSV bleibt** und trägt Personalnummer und Zuschlagswerte; die Oberfläche nennt sie „Export für die Lohnstelle“. Sie ist keine Lohnexport-Bestätigung, könnte aber als Abrechnungsgrundlage benutzt werden, obwohl die Zuschlagsbasis (R-e) ungeklärt ist. | **Vor Release entscheiden:** kurzer Warnhinweis „Auswertung, keine Abrechnungsgrundlage“ (kleine Codeänderung, nicht Teil dieser Vorlage) **oder bewusst akzeptieren** |
| R-c | **Altabschlüsse Schema 1 und 2** (ältere Speicherform): ausdrücklich als „nicht reproduzierbar“ gekennzeichnet, Lohnexport erst nach erneutem Abschließen möglich (`wp16-nachweis.md`, Abschnitt M-1 fail-closed); Korrekturbeginn 409 `KORREKTUR_BASIS_FEHLT` (`WP-16c-MESSUNG.md`, Abschnitt 3). In V4.0 ohne Lohnexport ohne Folge für Zahlungen. | **Akzeptieren**; echte Prüfung des Prod-Bestands: Betreiber/G5 |
| R-d | **Große Betriebe:** Voll-Speichern über 6 MB wird abgewiesen (413, bei 400 Personen × 12 Monate); Änderung nur über den noch nicht aktivierten Teilweg (WP-48) (`WP-16c-MESSUNG.md`, Nachtrag). Betrifft das Speichern von Plan/Ist, nicht den Lohnexport. | Bekannter WP-48-Blocker, getrennt führen; **nicht** Teil dieser Annahme |
| R-e | **Zuschlagsbasis (Frage 10):** Samstagszuschlag wird auf die Anwesenheit (8 h) statt Arbeitszeit nach Pause (7,5 h) gerechnet; das ist der Ist-Stand, keine Festlegung (`wp16c-fragen.md`, Frage 10). Wirkt in V4.0 nur auf Zuschlagsanzeige und Zuschlags-CSV (R-b). | **V4.1** (Lohnbüro-Frage); in V4.0 über R-b abmildern |
| R-f | **Zeitumstellung:** `wp16c-nachweis.md` belegt Herbst- und Frühjahrsnacht nur für die Stempelkorrektur (Ausnahme der Leitung mit Pflichtgrund). Nächste Umstellung im Frühjahr 2027. Zeitumstellung im Konto/Zuschlag eines Monatsabschlusses habe ich nicht geprüft; #645 nennt „Zeitumstellung in Sperre, Ersatzsuche, Tagesgrenze“ (Commit 736c2d7c, nur Betreff gelesen). | **Akzeptieren mit Beobachtung** (V4.0), Prüfung vor März 2027 / V4.1 |
| R-g | **Kleingruppenschutz k = 5** (Auswertungen mit weniger als fünf Personen werden verborgen): kann Auswertungen kleiner Betriebe leer lassen (Commit 348096c3, nur Betreff gelesen). Einfluss auf Monatsabschluss/Konto nicht geprüft. | **Akzeptieren**, Hinweis im Pilotbetrieb |
| R-h | **Nicht fachlich freigegeben:** E-29 (externe Prüfung Lohn-/Korrekturregeln) und Lohnart 1200 (A-6) offen; Review von WP-16 nur „teilweise“, Delta-Review nicht mehr als laufend belegt (`work-packages.json`, WP-16 `stufen.reviewt`). Gilt für den abgeschalteten Teil. | **V4.1** |

## 4. Akzeptanzkriterien laut `work-packages.json` (wörtlich) und Stand

**WP-16:** „Pausenerfassung, ArbZG-Mindestpause-Warnung; Abschluss sperrt Ist; Wiederöffnen protokolliert“ — alle drei im Code und in den
Prüfungen belegt (`wp16-nachweis.md`, Abschnitte „Pausenerfassung“, „Monatsabschluss“; Tabelle oben). Offen laut `notiz`: Betreibervorgabe
„abnahmefähig erst mit WP-16c“, A-6, Review „teilweise“; Stufen `integriert`, `stagingGeprueft`, `fachlichFreigegeben`, `produktiv` = false.

**WP-16c** (acht Kriterien, Nachweis `wp16c-nachweis.md`, „Abdeckung der Akzeptanz/Prüfpunkte“; 35 Tests `wp16c-korrekturrevision`): (1) Originalabschluss als Revision 1,
(2) neue Revision mit Zeitpunkt/Berechtigten/Grund, (3) Differenz, (4) gekennzeichneter Korrekturexport, (5) Rechte und Audit, (6) zweite Freigabe, (7) keine starre Frist
— im Code umgesetzt und lokal getestet, **in V4.0 stillgelegt**. (8) „gesetzlich erforderliche Berichtigungen bleiben möglich“ — nur teilweise: Anlass „gesetzlich“
kennzeichnet, ob eine Ausnahme von der zweiten Freigabe gelten soll, ist offen (Frage 3). Kriterium (6) lässt Einzelinhaber-Betriebe nicht abschließen (Frage 1, Entscheidung 2b: bleibt gesperrt). Offen laut `notiz`: E-29, A-6, Fachfragen, VPS-Messung, Prod-Altbestand.

## 5. Offene Fachfragen (Texte nicht wiederholt)

- **WP-16c:** 9 offen laut `work-packages.json` (`notiz`) und `wp16c-fragen.md`: Fragen 1, 3, 5, 6, 7, R2, R7, L5 und neu Frage 10 (Zuschlagsbasis). Die übrigen Zeilen der Datei (2, 4, 8, 9, R1, R3–R5, RR, L1–L4, L6, L7) sind restriktiv festgelegt und getestet. Die Entscheidungen vom 2026-11-29 (2a–2j) haben die Produktseite entschieden, die externe Bestätigung steht aus.
- **Externe Anfragepakete** (`BETREIBERAUFGABEN.md`): Paket 1 „Lohnbüro“ (4 Fragen: Lohnart 1200, Korrekturformat, Folgemonate, Zuschlagsbasis) und Paket 2 (4 Fragen, E-29 Gesamtprüfung, gesetzliche Berichtigung, abweichende Lohnzeilen, Aufbewahrung); Paket 3 (20 Fragen) betrifft andere Themen.
- **WP-16:** 1 externe Frage (A-6, Lohnart 1200, Paket 1 Frage 1); sonst nur Betreiberwahl „Wer darf abschließen?“, „Prüffälle ganz sperren?“ (`wp16-nachweis.md`, „Offene Entscheidungen“).
- Gesamt in den Anfragepaketen: 28 Fragen (Paket 1: 4, Paket 2: 4, Paket 3: 20, ebd.). **Keine davon ist für V4.0 erreichbar**, solange Lohnexport aus ist; Frage 4/Frage 10 wirkt aber auf die Zuschlags-CSV (R-b).

## 6. Empfehlung

- **WP-16:** Einzelannahme für V4.0 **empfohlen**, unter den Bedingungen (X) Erkennungslauf R-a erledigt und (Y) Entscheidung zu R-b (Hinweis oder bewusstes Akzeptieren); formal verknüpft mit WP-16c, weil WP-16 laut Betreibervorgabe erst mit WP-16c abnahmefähig ist.
- **WP-16c:** Einzelannahme für V4.0 **empfohlen unter denselben Bedingungen X und Y** und mit Gate G3 auf GO (Sollwert `false` im Kandidaten); **noch nicht**, solange der Erkennungslauf nicht gelaufen ist oder die Sperre im Kandidaten-Stand nicht per `werkzeug/release-pruefung.mjs` bestätigt ist.

**Wortlaut für die Freigabedatei (Vorschlag, NICHT eingetragen; Format laut `RELEASE-PROZESS.md`, Feld `akzeptiertePakete`, jeder Eintrag einzeln mit Grund):**

```json
"akzeptiertePakete": [
  { "id": "WP-16",  "grund": "V4.0 ohne Lohnexport: Monatsabschluss und Arbeitszeitkonten sind enthalten, Lohnexport und Korrekturen sind hart abgeschaltet (LOHNEXPORT_AN = false, Gate G3 GO). Erkennungslauf auf Sicherungskopie am <Datum>: <kein Treffer | Entscheidung zu Treffern>. Zuschlags-CSV: <Hinweis ergänzt | bewusst akzeptiert>. Fachliche Freigabe, A-6 und E-29 bleiben offen." },
  { "id": "WP-16c", "grund": "Korrekturrevision nach Lohnexport ist im Code vorhanden, in V4.0 aber nicht erreichbar (409 LOHNEXPORT_NICHT_FREIGEGEBEN, Oberfläche aus). Aktivierung erst mit V4.1 nach externer fachlicher Prüfung (E-29) und Antworten der Fachpersonen. Erkennungslauf am <Datum>: <Ergebnis>." }
]
```

**Was die Annahme NICHT bedeutet:** keine Aktivierung von Lohnexport oder Korrektur; kein Verzicht auf die Fertigstellung und fachliche Freigabe in V4.1; keine Änderung des Paketstatus (REVIEW);
keine Annahme der Befunde (`akzeptierteBefunde`, G9) und keine Annahme folgebedingter Pakete wie WP-48 (R-d) oder WP-14c — diese bleiben getrennt zu entscheiden.

## 7. Was ich NICHT geprüft habe

- Keinen Erkennungslauf und keine echten Betriebsdaten (nur Repository, Testdaten); ob Altbestände mit Exportmarke existieren, ist offen.
- Keine VPS-/Produktionsmessung (Messwerte stammen von einem schwachen Laptop, `WP-16c-MESSUNG.md`); keine Browser-/Smartphone-Prüfung der Oberfläche.
- Nur drei Testdateien selbst ausgeführt (siehe Abschnitt 2); die übrigen genannten Prüfungen (z. B. `wp16c-korrekturrevision` 35/35, Mutationen) nur aus den Nachweisdokumenten übernommen.
- Nicht im Code verfolgt, ob Altabschlüsse Schema 1/2 Zahlen „live“ neu rechnen (nur die Kennzeichnung laut Nachweis); Zeitumstellung und k = 5 im Konto/Abschluss nicht geprüft.
- Keine fachliche, arbeits-, tarif- oder steuerrechtliche Bewertung; keine Prüfung, ob G3/G8 am endgültigen Kandidaten-Stand GO ergeben.
