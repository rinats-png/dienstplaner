# CENTRIC – Fortschrittsbericht 05.12.2026, 11:00 Uhr (Europe/Berlin)

**Berichtszeitraum:** 05.12., 07:00 bis 10:50.

**Produktion unverändert:** `centric-dp:5a1dca7b`, seit 04.12. 08:23 UTC.
- Es gab keine Produktionsänderung.
- Alle Ergebnisse sind **dunkel**, das heißt die neuen Schalter sind aus, oder liegen nur im Repository.
- Das E-8-Bündel ist eingefroren: Tag `e8-buendel-2026-12-05` = `90c04c40`. Es ist unverändert und wurde nicht vergrößert.

**Geprüfter Stand:** `origin/acc45/steuerung-archiv` = `7e930761`. Der letzte Volllauf auf `f1c2dfd8` ist grün (Abschnitt 6). Danach kamen nur Änderungen am Wiederanlaufstand dazu.

---

## 1. Dringende Meldungen und offene Betreiberhandlungen (Pflichtabschnitt)

| # | Zeitpunkt | Ursache | Auswirkung | Maßnahmen | Status | Nötige Betreiberhandlung |
|---|---|---|---|---|---|---|
| D1 – **E-8** Zugangserneuerung und gebündelte Auslieferung | geplant Montag, 07.12. | Ihre persönliche Mitwirkung (Termius, Smartphone) steht aus. | Folgendes bleibt eingefroren: das Entfernen von `CENTRIC_ADMIN`, das gebündelte Deploy, die Modul- und die Live-Prüfung. | **Neu:** `docs/acc45/E8-SMARTPHONE-ANLEITUNG.md` mit 23 Schritten, nur Ihre Handlungen. Opus hat sie geprüft; die Korrekturen (absolute Pfade, TOTP in einem Block, Modulprüfung überspringen ohne verdeckten Nachweisweg) sind umgesetzt. Die Prüfsummen hat Opus unabhängig nachgerechnet, alle stimmen. Die alten Authenticator-Einträge löschen Sie erst im optionalen Schritt 23, nach meiner Bestätigung. | **offen** | Uhrzeit bestätigen. |
| D3 – API-Schlüssel | **Korrektur zum 07:00-Bericht** | Der Schlüssel ist **hinterlegt**, und zwar am 04.12. um 20:24 MEZ. Der 07:00-Bericht hat D3 fälschlich als offen geführt. | – | Das Kassenbuch zeigt zwei Minimaltests (F11) vom 04.12. um 20:26 MEZ: Sonnet 0,00023 USD und Opus 0,003072 USD, zusammen **0,0033 USD**. Belastet wurde der Workspace des hinterlegten Schlüssels. Welcher Workspace das ist und welches Guthaben er hat, lässt sich lokal nicht prüfen; das zeigt nur die Console. | **erledigt** | Keine. Bei Bedarf in der Console prüfen, welcher Workspace belastet wurde. |
| D6 – Workspace-Ausgabenlimit | seit 04.12. 17:35 | Ob in der Console ein Limit gesetzt ist, lässt sich lokal nicht feststellen. | Ein fehlerhafter Auftrag könnte den Schlüssel nach außen geben (Restrisiko). | Lokale Budgetgrenze von insgesamt 190 USD. Die API ist nicht in Betrieb (Modus `abo`). | **offen** | Für den Workspace ein Limit unter 200 USD setzen oder bestätigen. |
| D7 – Absturz am Telefon im laufenden Stand | 05.12. ca. 04:50 | Die Filter „Nur frei“ und „Wochenende“ in „Mein Plan“ stürzen ab. | Fehlerseite mit „Neu laden“, kein Datenverlust. | Im Repository behoben. Die Behebung ist im E-8-Bündel (§13.8). | im Repo erledigt, live offen | Keine, es kommt mit E-8. |
| D8 – **neu:** Löschlauf mit Ortsangaben live blockiert | festgestellt 05.12. ca. 08:00 (W184) | Ein bestätigter Löschlauf der Leitung scheitert mit 403 `STEMPEL_UNVERAENDERLICH`, sobald Stempel jenseits der Frist Ortsangaben tragen. | Abgelaufene Ortsangaben lassen sich **live heute nicht** über den Löschlauf entfernen. Das ist der bekannte Ausgangspunkt Ihrer Frage F23, kein neuer Fehler. | Der Weg ist gebaut, dunkel hinter `CENTRIC_LOESCHWEG_KONTROLLIERT` (Abschnitt 4.3). Mit dem Schalter gibt es 200, die Ortsfelder sind entfernt, Stempel- und Ist-Zeiten bleiben unverändert. | gebaut, nicht aktiv | Rechtliche Prüfung R-1 bis R-10 veranlassen (`docs/acc45/F23-LOESCHWEG.md`). Erst danach über das Einschalten entscheiden. |

**Sofortmeldungen:** **keine.**
- Es gab keinen Sicherheitsvorfall und keine Produktionsstörung.
- Drei Opus-Befunde der Stufe HOCH oder MITTEL betrafen nur nicht integrierte Zweige. Sie wurden vor der Integration behoben (Abschnitt 5).
- Eine fehlende Antwort gilt niemals als Zustimmung.

---

## 2. Kennzahlen (`node werkzeug/kennzahlen.mjs`, erzeugt 09:48 UTC)

**Formeln:**
- Funktion = 0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft (ja = 1, teilweise = 0,5, nein = 0).
- Design je Ansicht = 0,5 · Umsetzung + 0,5 · Abnahme.
- Gesamt = (Summe Funktionswerte + Summe Ansichtswerte) / (127 + 47).

| Kennzahl | 07:00 | 11:00 | Rechnung |
|---|---|---|---|
| Gesamt | 84,3 % | **84,3 %** | 146,73 / 174 |
| Funktion | 82,0 % | **82,0 %** | 104,1 / 127 |
| Design | 90,7 % | **90,7 %** | 47/47 umgesetzt; Abnahme: 12 deckungsgleich · 35 geringe Abweichung |

- **entwickelt:** ja 119 · teilweise 8 · nein 0 (unverändert).
- **live:** ja 92 · teilweise 25 · nein 10 (unverändert).
- **live geprüft:** ja 71 · teilweise 15 · nein 41 (unverändert).
- **Blocker nach Art:** extern bzw. Betreiber 24 · entschieden, in Umsetzung 34 · intern 8 (unverändert). Es wurde nichts umklassifiziert, und nichts zählt als erledigt, was nicht live geprüft ist.
- **Warum die Kennzahl nicht steigt:** Die Arbeit dieses Zeitraums ist dunkel und nicht ausgeliefert, nämlich F23, F24, F26 und F27, sowie Vorbereitung (F20, F22, F25, F28, E-8). „entwickelt“ ist ausgeschöpft. Der Rest hängt an live und live geprüft, also an E-8.

---

## 3. Zeit und Leerlauf (07:00–10:50)

- **Aktiv:** 07:00 bis ca. 09:25 durchgehend, mit zwei Workern (W46, W48), dem Koordinator und gezielten Opus-Reviews. Es gab 11 Reviews und 3 Volllaufe zu je ca. 25 Minuten; während der Volllaufe wurde nichts zusammengeführt.
- **Leerlauf:** ca. 09:25 bis 10:48, also **knapp 1,5 Stunden für beide Worker und den Koordinator**.
  - Ursache: Alle beauftragten Pakete waren integriert. Die nächsten Schritte hängen an Ihren Entscheidungen (Abschnitt 9) oder sind nach Beschluss zurückgestellt:
    - F23 (b) Anonymisierung, bis zur rechtlichen Prüfung;
    - die Umsetzung von Variante C, erst nach E-8;
    - die F28-Basis, bis zur Freigabe.
  - Künstliche Beschäftigung habe ich nach Ihrer Vorgabe nicht vergeben.
- **Panne, ohne Folgen:** Ich habe einen Volllauf gestartet, bevor ein Konflikt in `package.json` aufgelöst war. Ich habe ihn nach Sekunden beendet und neu gestartet. Nichts wurde gepusht.

---

## 4. Abgeschlossene Aufträge (07:00–10:50)

**Gesamt:** 63 Commits ohne Merges, Aufträge W171 bis W185. Alle sind integriert und gepusht, getrennt vom E-8-Bündel.

### 4.1 Umsetzung Ihrer Entscheidungen F20–F29

| Nr. | Stand |
|---|---|
| F20 | Im Ablaufblatt steht §14 „Schalteraktivierung nach E-8“, getrennt vom Deploy. Die Prüfliste P1–P6 ist vollständig lokal belegt, jeweils mit eingeschaltetem Schalter: gleichzeitige Stempel, gleichzeitige Abschlüsse, keine doppelten oder verlorenen Ereignisse, Abbruchintegrität, Wiederholbarkeit, Rückweg. Live nur im synthetischen Prüfbetrieb, nach E-8. |
| F21 | keine Änderung, der Schalter bleibt aus. |
| F22 | **Prüfnetz und Vergleichsorakel fertig** (W177): 55 Tests, 9 als „todo“ für die spätere Umsetzung. Der heutige Vollweg ist die Referenz, über 6 Änderungsarten und 5 Rollen. Rechte-, Mandanten-, Integritäts- und Arbeitsschutzprüfungen sind als „immer blockierend“ gepinnt. 1b: Altfehler blockieren schon heute nicht. 2b: Grenzmonate sind abgedeckt. Die Umsetzung folgt nach E-8. |
| F23 | Vorbereitet und dunkel gebaut, hinter `CENTRIC_LOESCHWEG_KONTROLLIERT`, Vorgabe aus: (c) Teilausführung, (d) Wiederherstellungsschutz, (a) Löschweg für Ortsangaben, dazu die Anzeige des Ereignisses. Die rechtliche Prüfvorlage mit R-1 bis R-10 und die Einschaltreihenfolge stehen in `F23-LOESCHWEG.md` §8e. **(b) Anonymisierung nicht begonnen**, sie wartet auf R-3 und R-5. `CENTRIC_DATENSCHUTZLAUF` bleibt `vorschau`. |
| F24 | gebaut: Warnungen nach Prüfung, Stufe und Ursache. Eine neue Ursache meldet sofort, dieselbe nur als 6-h-Erinnerung. Das öffentliche `/gesund` ist unverändert. |
| F25 | Plan `docs/acc45/F25-LASTABNAHME.md` (L1–L6, Schwellen, Wegwerf-VM, Abnahmekriterien). Dazu Lastwerkzeuge mit harter Sperre gegen die Produktion; die Sperre hat Opus zweimal geprüft. Keine Last gegen Produktion oder Kunden. |
| F26 | **B1 behoben:** Den Geltungsbereich bestimmt der Server aus der eingeräumten Einheit. Ist sie nicht eindeutig, erscheint ein Hinweis. Der frühere erwartete Fehlschlag ist jetzt ein regulärer Test. |
| F27 | Der Server lehnt das Löschen ab (403 `DIENSTART_VERWENDET` mit Bezügen), auch bei Bezügen nur in vergangenen Abweichungen. **Eine Archivierung oder Deaktivierung gibt es nicht**, daher Frage F31. |
| F28 | **Vorarbeit fertig, Basis nicht erneuert.** Von den 18 Blöcken ist keiner eine Regression; alle sind bewusste Änderungen mit Commit. Der Vergleich ist reproduzierbar, zwei Läufe ergeben byte-gleiche Ergebnisse, ein Zeitstempel ist maskiert. Mit F26 weicht nur `betriebsrat einsatz` ab, das ist gewollt. Die Unterlage steht in `VERGLEICH-2026-12-05.md` „F28-Vorarbeit“, Ihre Freigabe ist F33. |
| F29 | Die Statuszeile ist projektlokal eingetragen, liefert aber **noch keine Messwerte** (Abschnitt 7). |
| F12 | Konzept `docs/acc45/KONZEPT-F12-AUSNAHMEWEG.md` (Abschnitt 9). |
| F18 | Ist-Prüfung `docs/acc45/F18-IST-STAND.md`: **kein Verstoß**, nichts zu beheben. Ein Hinweis bleibt, Frage F38. |

### 4.2 Wiederanlauf bei Kontingenterschöpfung (Ihr Auftrag von heute Vormittag)

Eingerichtet ohne neue Werkzeuge:
- `docs/CENTRIC-STAND.md` hat den Abschnitt „Wiederanlaufstand“. Er wird bei jeder Integration und jedem Bericht gepflegt.
- `CLAUDE.md` hat den Abschnitt „Kontingenterschöpfung und Wiederanlauf“ mit dem Startsignal **„CENTRIC WAKE UP“** in 10 Schritten. Er funktioniert auch aus einer neuen Sitzung.
- Die Worker pushen nach jedem Teilschritt; Unfertiges geht als WIP-Commit auf den eigenen Zweig.
- Die lokale Erinnerung ohne Sitzung ist geprüft, aber **nicht eingerichtet**, siehe F40.

### 4.3 Sicherheit und Datenschutz
- **Anleitung für Montag:** Sie hat das vollständige Review durchlaufen (siehe D1).
- **Löschbuch (T-d3):** Nach einer Rücksicherung spielte es Läufe ohne Sperrmenge nach. **Live, in ALT und auf dem E-8-Rückweg nicht wirksam**, weil `CENTRIC_LOESCHBUCH` aus ist. Mit Schalter ist es in (d) behoben.
- **Datenschutzlauf auf `an` (T-a4):** Er würde still die Prüfsumme abgeschlossener Monate brechen. Das ist latent, weil der Lauf auf `vorschau` steht. Ein Wächtertest pinnt die Vorgabe.

---

## 5. Opus-Reviews (07:00–10:50)

| Gegenstand | Ergebnis | Befunde und Behandlung |
|---|---|---|
| W171 F26 | ja | zwei kleine Testlücken, per Nachtrag geschlossen (W176); Hinweis zum Ist-Stand, siehe F32 |
| W173 F27 / W174 F24 | ja / ja | Hinweis, siehe F31 |
| W175 Anleitung E-8 | ja nach Korrektur | 3× MITTEL (relativer Pfad, TOTP über 4 Blöcke, Nachweisweg der Modulprüfung), korrigiert in W178 |
| W179 F23 (c)+(d) | ja nach Korrektur | MITTEL: ein Client konnte `ohne` einschleusen, behoben |
| W179 Delta X | **nein** | MITTEL: doppelte Buchung beim Nachspielen (Regression aus X), behoben in Y |
| W179 Delta Y | ja | – |
| W182 Lastwerkzeug | ja nach Korrektur | **HOCH:** DNS-Rebinding und Proxy; 2× MITTEL: Loopback, Selbstbestätigung. Alles behoben |
| W182 Delta | ja | niedrige Reste, behoben in W184 |
| W183 F23 (a) | ja | – |
| W183 Umzug und W185 | ja | – |

Bei sicherheitskritischen Änderungen wurde kein Review ausgelassen. Mehrere Prüfungen eines Zweigs liefen im selben Opus-Agenten weiter, damit der Kontext erhalten blieb.

---

## 6. Testzahlen (bestanden · fehlgeschlagen · übersprungen)

| Lauf | Ergebnis | Einordnung |
|---|---|---|
| Volllauf nach W171–W176 (`aaddbeb5`) | 21 042 · 0 · 19 | grün |
| Volllauf nach W179 | 21 140 · **1** · 19 (+4 erwartet fehlgeschlagen) | **rot, geklärt:** Der `w175`-Test verglich die Prüfsumme der Inventur-Konsole mit dem Arbeitsstand statt mit dem E-8-Bündel. Die Anleitung lädt aber aus dem Bündel, dort stimmt `35537e94…`. Ich habe den Test so berichtigt, dass er gegen das Bündel prüft. Die Assertion ist nicht abgeschwächt. Danach 17 · 0 · 0. |
| Volllauf nach W183 | 21 206 · **1** · 19 | **rot, geklärt:** Ein neuer Importzyklus (`aufbewahrung` → `monatsabschluss` → `stempelintegritaet`) wurde nicht gepusht. Er ist strukturell behoben, ohne den Test zu ändern. |
| **Volllauf nach W183-Fix und W185 (`f1c2dfd8`)** | **21 211 · 0 · 19** (+4 erwartet fehlgeschlagen, 9 todo) | **grün**. Die 4 erwarteten Fehlschläge sind offene Befunde (`it.fails`: T-d3 ohne Schalter, T-a4, Y.3, `istEingefroren`) und nicht grün gefärbt. |

Typen 0 Fehler, eslint ohne Fehler, `v4-inventar --streng`, Inventur-Konsole und Kennzahlenquellen in Ordnung.

---

## 7. Token seit 05.12. 06:00 UTC (`scratchpad/tokens.py`, Stand 09:48 UTC)

| Modell | Anfragen | Output | Cache-Lesen | Cache-Schreiben |
|---|---|---|---|---|
| Sonnet 5.5 | 1 003 | 0,89 M | 238,2 M | 4,64 M |
| Opus 5.5 | 128 | 0,08 M | 15,1 M | 1,37 M |
| Summe | 1 131 | 0,97 M | 253,3 M | 6,01 M |

**Vorgabe „ca. 10 % weniger Verbrauch“**, je Stunde gegenüber der Nacht (11,8 h):

| Größe | Nacht | 06:00–09:48 UTC (3,8 h) | Änderung |
|---|---|---|---|
| Output je Stunde | 0,29 M | 0,26 M | **−12 %** |
| Cache-Lesen je Stunde | 98 M | 67 M | **−32 %** |

Einschränkung: Der Wert ist durch den Leerlauf ab ca. 08:25 UTC gedrückt. Für die aktive Zeit allein (06–08 UTC) liegt Output je Stunde bei etwa 0,48 M. Das ist **höher** als in der Nacht, weil viele Reviews und Volllaufe dicht aufeinander folgten. Die 10-%-Vorgabe gilt im Mittel als eingehalten, aber nicht in jeder aktiven Stunde. Der Opus-Anteil an der Ausgabe liegt bei 8 %.

**Verhältnis zu den Ergebnissen:**
- 63 Commits, 15 Aufträge.
- 8 Ihrer Entscheidungen umgesetzt oder vorbereitet.
- 1 HOCH- und 6 MITTEL-Befunde vor der Integration behoben.
- Die Anleitung für Montag ist von 44 auf 23 Schritte verdichtet.

**Wochenkontingent, getrennt ausgewiesen:** **keine Messwerte.**
- Die Statuszeile ist projektlokal eingetragen, `centric-kontingent status` meldet aber „Statuszeile nicht aktiv“. Vermutlich greift der Eintrag erst in einer neuen Sitzung.
- Bis dahin gibt es keine belastbare Wochensteuerung. Ein Kontingentende würde ohne Vorwarnung kommen; dafür ist der Wiederanlauf eingerichtet (4.2).
- **API:** Modus `abo`, 0,0033 USD verbraucht. Die Grenze von 190 USD und die Reserve von 10 USD sind unberührt.

---

## 8. Prognosen

- **Kennzahl:** Ohne E-8 bleibt sie bei 84–85 %. Nach E-8 und dem gebündelten Deploy rechne ich mit +8–12 Prozentpunkten aus der Live-Prüfliste und der Modulprüfung, die Modulprüfung nur mit verdecktem Nachweisweg (F34).
- **Große Betriebe:** Der lokale Trockenlauf mit 150 × 36 (nicht produktionsnah) ergab nur **18 % erfolgreiche Stempel**, dazu Teil-PUT p95 2,7 s und RSS 1,4 GB. Das deckt sich mit früheren Messungen. Eine Freigabe ist erst nach F20, Variante C und der produktionsnahen Abnahme möglich. Die Abnahme braucht eine Wegwerf-VM mit den Grenzen der Produktion (`staging-o2` hat nur 512m statt 2048m).
- **Bis 15:00:** ohne Ihre Antworten nur Kleinarbeit. Mit Antworten:
  - F12-C: ca. 1,5 PT;
  - F8 (a+c): ca. 1,5 Tage;
  - F5 Punkt 1: klein;
  - F31: klein bis mittel.

---

## 9. Betreiberfragen (gebündelt)

**Neu:**

| # | Frage | Hintergrund | Vorschlag |
|---|---|---|---|
| F30 | E-8 Montag: Uhrzeit? | Die Anleitung liegt bereit. | – |
| F31 | Dienstarten: (a) Archivieren bzw. Deaktivieren bauen? (b) Sollen vergangene Abweichungen überhaupt löschbar sein? | Eine einmal verwendete Dienstart ist heute **nie** mehr löschbar und bleibt auswählbar. Werden die vergangene Abweichung und die Dienstart im selben PUT gelöscht, ist der historische Dienst weg (Bestandsverhalten). | (a) ja, klein: „archiviert“, nicht mehr auswählbar, historische Bezüge bleiben. (b) Vergangene Abweichungen nur im Korrekturweg ändern. |
| F32 | Betriebsrat ohne Personenbindung: Soll der Server nur die Daten seines Geltungsbereichs liefern? | Heute filtert nur die Anzeige; der Server liefert alle Personen des Betriebs, wie vor F26. Das ist mit dem üblichen Einsichtsrecht des Betriebsrats vereinbar, aber nicht datensparsam. | ja, serverseitig filtern, wenn eine Einheit eindeutig ist |
| F33 | F28: neue Vergleichsbasis freigeben? | Vorarbeit fertig: 0 Regressionen, reproduzierbar, Unterlage in `VERGLEICH-2026-12-05.md`. | nach Ihrer Durchsicht: ja |
| F34 | W-5: verdeckter Nachweisweg für den zweiten Faktor bei der Modulprüfung | Ohne ihn wird die Modulprüfung bei E-8 übersprungen. Sonst droht der Verwalterschlüssel in einem `curl`-Argument. | ein kleines Werkzeug mit verdeckter Eingabe nach E-8 bauen; Modulprüfung danach |
| F35 | Inventur über die IONOS-Remotekonsole als root am Smartphone zumutbar? | Für E-8 nicht nötig, nur auf meine Bitte. | bei E-8 auslassen |
| F36 | B-W177-1: Nach dem Löschlauf lässt sich eine Einteilung jenseits der Plandatenfrist wieder speichern, auch aus einer alten Kopie. | Ist-Zeiten und Stempel kommen nicht zurück. | Server lehnt Einteilungen jenseits der Frist ab (klein) |
| F37 | F23: Eingefrorenes Ist jenseits der Frist bleibt beim Löschlauf der Leitung, nach einem Restore entfernt das Nachspielen es. | Nur mit `CENTRIC_LOESCHBUCH`; die Daten sind fällig. | nach rechtlicher Prüfung entscheiden |
| F38 | F18: `brist:`-Zeitstempel auf den Monat vergröbern? | Bei einem einköpfigen Betriebsrat ist er mittelbar einer Person zuzuordnen. Ohne Funktionsverlust möglich. | ja, klein |
| F39 | GitHub-Repository öffentlich oder privat? | Das Repo ist **öffentlich**. Geheimnisse liegen nicht darin, dafür sorgt die Geheimnis-Prüfung. Die Frage steht in der Roadmap offen. | privat, sobald nichts mehr davon abhängt (z. B. Rohdatei-Download für die Inventur) |
| F40 | Lokale Wiederanlauf-Erinnerung per Benutzer-crontab auf dem Lenovo einrichten? | Ohne Modellaufruf, nur eine Windows-Meldung. Erreicht Sie nicht auf dem Smartphone. | optional; geringer Nutzen |

**F12 – Ausnahmeweg zur 30-Tage-Regel** (`KONZEPT-F12-AUSNAHMEWEG.md`):

| Variante | Kern | Ein-Personen-Betrieb | Aufwand |
|---|---|---|---|
| A | unabhängige zweite berechtigte Person, Nachweis statt Wartezeit | nein | 2,5 PT |
| B | Vier-Augen mit dem Betriebsrat, braucht eine Betriebsvereinbarung | nur mit BR | 4 PT |
| **C** | Klärungsfrist, z. B. 3 Monatsabschlüsse: Der Originalwert gilt, eine andere entscheidende Person entscheidet. Sonst „nicht entschieden“, beide Werte sichtbar, nie Freigabe durch Zeitablauf | ja | **1,5 PT** |

Vorschlag: **C** als Grundweg; A später nur bei Bedarf; B nicht. Zu entscheiden: C ja oder nein mit Frist, und ob der Betreiberweg als Notweg bleibt.

**F5 – Einladungsbremse, kompakt** (`W84-F2-F5-PRUEFUNG.md`):

| Option | Wirkung |
|---|---|
| unverändert | Verteilte Einladungen sind unkritisch, ca. 3 % der Grenze. **Eine Schulung im Firmen-WLAN scheitert nach 8 Einlösungen je Anschluss**, mit Sperren bis 2 h. |
| **1. Erfolgreiche Einlösungen nehmen ihre Vermerke zurück**, wie bei der Anmeldung | Nur Fehlversuche zählen. Der WLAN-Fall ist gelöst, die Ratefläche wird nicht größer. Klein. |
| 3. Nur ein Hinweis im Betriebshandbuch („in Gruppen einlösen“) | kein Code, aber eine Hürde für Kunden |

Vorschlag: **1**, die Gesamtgrenze 200/300 s bleibt.

**F8 – Vorgabengrenze Enterprise, kompakt** (`F8-VORGABENGRENZE.md`): Es sind nur 50 Vorgaben wirksam, die Leistungsbeschreibung sagt „unbegrenzt“.

| Option | Wirkung | Aufwand |
|---|---|---|
| (a) ehrlich benennen | Leistungsbeschreibung „bis 50 wirksam, mehr auf Anfrage“ | ca. 0,5 T plus Ihr Text |
| (b) Grenze auf 200 | braucht eigene Lastmessung; verschiebt die Grenze nur zum Rechenbudget | 2–3 T |
| (c) sichtbar melden | Warnung ab 51 mit Liste der nicht wirksamen Vorgaben | ca. 1 T |

Vorschlag: **(a) + (c)**; (b) nur bei Kundenbedarf. Die Abnahmeunterlage für F8 liegt in `F8-ABNAHME-BUDGETS.md`.

**Weiter offen:**
- D6 Workspace-Limit;
- S4-Status bzw. Umklassifizierung R8/R9/R12/S1;
- Untertitel-Konflikt der Designreferenz;
- F23 rechtliche Prüfung R-1 bis R-10.

---

Nächster Bericht: 15:00 Uhr.
