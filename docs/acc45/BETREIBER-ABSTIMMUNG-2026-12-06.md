# Betreiber-Abstimmung 06.12.2026 (intern, für den nächsten regulären Bericht)

**Alle Punkte sind inzwischen entschieden:** `ENTSCHEIDUNG-BETREIBER-2026-12-06.md` ist maßgeblich; die Empfehlungen unten sind Vorlage, nicht Beschluss.

Auftrag des Betreibers vom 06.12.: R9-Risiko bewerten, getroffene Entscheidungen mit dem Wiederanlaufstand abgleichen, Lastziele
dokumentieren, offene Entscheidungen mit Optionen, Risiken und Empfehlung bereitstellen. Berichtspause bleibt; dringende
Sicherheitsmeldungen ausgenommen. Nichts in diesem Dokument ändert Produktion, Bündel oder Schalter.

## 1. R9: verbleibendes Risiko bis zur Auslieferung nach E-8

**Korrektur einer früheren Aussage.** Am 05.12. habe ich gemeldet, die beiden Befunde seien „wahrscheinlich auch in Produktion“. Der
Abgleich der Stände zeigt es genauer:

| Stand | Schutz „eigene Zeit“ (Vier-Augen bei Korrektur, Ist-Zeit, Genehmigung) |
|---|---|
| Produktion `5a1dca7b` (04.12. 08:41) | **fehlt ganz.** `SELBSTKORREKTUR` und `selbstErfassungWiderspruchSchritte` gibt es dort nicht (`git grep`). Vier-Augen gibt es nur für Selbstauskunft und Krankmeldung. Das ist der Stand vor F4 (Entscheidung 04.12. 15:00). |
| E-8-Bündel `90c04c40` (05.12.) | **enthält den Schutz mit den zwei Lücken** (HOCH Zweitidentität, MITTEL Weglassen; `lohnfreigabe-vergabe.mjs`, `selbeIdentitaet`, `SELBSTKORREKTUR` vorhanden, `frueherePersonalnummern` fehlt). Bündel unverändert. |
| `acc45` (W204) | Lücken geschlossen, Opus nach drei Runden „ja“. Nicht im Bündel. |

**Bewertung des Risikos bis zum Montag:**
- *Heute (Produktion):* Eine berechtigte Person (Leitung/Planung) kann ihre eigene Ist-Zeit ohne Vier-Augen ändern und eigene Korrekturen
  freigeben. Das ist die Lücke, die F4 schließen sollte, und sie besteht seit jeher; neu ist nur, dass wir sie kennen und beziffern.
  Sie erfordert einen Innentäter mit Schreibrecht. Ein Angriff von außen oder über Mandantengrenzen ist daraus nicht erkennbar
  (Opus-Proben liefen innerhalb eines Raums). Schaden: Integrität von Zeitdaten und damit Lohnvorbereitung im eigenen Betrieb.
- *Nach Auslieferung des eingefrorenen Bündels:* Der Schutz gilt, nur mit den zwei Umgehungen. Sie brauchen zwei Zugänge derselben
  Person (HOCH) bzw. ein Weglassen im Voll-PUT (MITTEL). Das Risiko sinkt gegenüber heute deutlich, bleibt aber nicht null.
- *Nach Lieferung von W204:* nach Opus geschlossen. Restrisiken: Umnummerierungen vor W204 sind nicht erkennbar; eine
  Wiederherstellung übernimmt den Feldstand der Sicherung; Einzelanonymisierung behält die Nummernliste bis zum Löschlauf.

**Vorübergehende Schutzmaßnahmen:** Technisch ist keine Sofortmaßnahme nötig oder zulässig (keine Produktionsänderung; das
Bündel bleibt eingefroren). Organisatorisch genügt: (1) nach den Akten liegen in Produktion nur synthetische Daten und
Prüfbetriebe (`CLAUDE.md` Sicherheit); das bleibt bis zur Auslieferung so, keine echten Zeit- und Lohndaten, keine neuen
Kundenbetriebe mit Lohnvorbereitung; (2) Registrierung bleibt aus (`CENTRIC_PUBLIC_REGISTRATION=false`), damit keine neuen
Konten entstehen. Die Anzahl echter Nutzer ist aus dem Repo nicht ablesbar; wenn es welche gibt, ändert sich die Bewertung
(dann Meldung und Entscheidung N-01).

**Empfehlung:** Montag das Bündel unverändert ausliefern (strikt besser als heute) und W204 als eigene, kleine zweite Lieferung
in den Tagen danach (Prüfung auf Datenkopie, Sicherung, Rückweg). Ins Bündel aufnehmen würde es neu einfrieren, F22 verlangt aber
„das Bündel wird nicht vergrößert“.

## 2. Abgleich bereits getroffener Entscheidungen mit dem Wiederanlaufstand

Diese Punkte sind entschieden und werden **nicht** mehr als offen geführt. Stand der Umsetzung in Klammern.

| Kennung | Entscheidung | Umsetzung / was bleibt |
|---|---|---|
| F5 | Option 1: erfolgreiche Einlösung nimmt ihre eigenen Fehlversuchsvermerke zurück, Gesamtgrenze 200/300 s bleibt | gebaut (W190), live nach Auslieferung |
| F8 | (a)+(c), Text „Bis zu 50 gleichzeitig wirksame interne Vorgaben; erweiterter Umfang auf Anfrage.“, keine 200 | gebaut (W192). Nur die Detailfrage N-12 (Mechanismus „auf Anfrage“) ist neu |
| F18 | keine routinemäßige personenbezogene Protokollierung der BR-Lesezugriffe; technische Sicherheitsprotokolle getrennt | `brist` vergröbert (F38, W187). **Die W206-Rückfrage „F18 ändern?“ ist damit beantwortet:** nur ein Zähler ohne Person und ohne Werte wäre mit F18 vereinbar; nichts zu entscheiden |
| F22 / Variante C | 1b und 2b bestätigt, wird umgesetzt; Reihenfolge Prüfnetz → E-8/Bündel → Variante C separat, neuer Schalter aus, Lastabnahme vor Aktivierung | Prüfnetz und Orakel laufen. **Berichtigung:** „Stufe 2“ aus `TEILPUT-STUFE2.md` ist diese Variante C. Die Gestalt der Altmonate (1b) und die Löschfrist (2b) sind entschieden; ich habe sie am 05.12. fälschlich als offen geführt. Beginn erst nach E-8 |
| F26 | B1 beheben: Geltungsbereich eines BR-Zugangs ohne Personenbindung serverseitig aus den eingeräumten Berechtigungen, keine automatische Erweiterung | gebaut (W186, dunkel hinter `CENTRIC_BR_GELTUNG_SERVER`). Einschalten: Teil von N-04 |
| F27 | Archivierung von Dienstarten | in F31 aufgegangen |
| F28 | Basis nicht blind erneuern | F33 entschieden und umgesetzt (W197: neue Basis aktiv, alte erhalten) |
| F31 | (a) Archivierung mit vorhandenen Komponenten; (b) nur über Korrekturweg, Same-PUT-Umgehung schließen | gebaut (W189, W196), (b) dunkel. Nur N-03 (Variante) offen |
| F33–F36, F38 | neue Basis; Eingabewerkzeug; keine IONOS-Konsole; Wiedereinführung sperren; auf den Monat vergröbern | umgesetzt bzw. vorbereitet |
| F39 | privates Repo vorbereiten, Sichtbarkeit nur nach gesonderter Bestätigung | Vorbereitung als Doku fertig; Umstellung nicht ausgeführt |
| F12 / Variante C | Klärungsfrist, kein Selbstgenehmigen, Warnung vor dem ersten Monatsabschluss, Frist am 3. | gebaut (W193, dunkel). Nur die Einzelfragen N-05 offen |
| B-W177-1 | Einteilung jenseits der Plandatenfrist speicherbar | durch F36 geregelt |
| E-Fragen „Repository öffentlich oder privat“ | privat (F39) | Umstellung wartet auf Bestätigung (N-13) |

## 3. Offene Betreiberentscheidungen (neu und Detail, alt getrennt)

Alle Aufwände sind Schätzungen. „Ohne Entscheidung“ nennt die Folge des Ausstehens. Dringlichkeit: **hoch** = vor Montag nötig,
**mittel** = vor dem Einschalten des betroffenen Schalters, **niedrig** = ohne Frist.

### 3.1 Neue Detailfragen zu bereits entschiedenen Grundsätzen

| Kennung | Frage | Optionen | Risiken | Empfehlung (Begründung) | Aufwand | Abhängigkeit | Ohne Entscheidung | Dringlichkeit |
|---|---|---|---|---|---|---|---|---|
| N-01 | R9: W204 (Schließung der zwei Lücken) wann ausliefern? | (a) eigene Lieferung nach E-8; (b) ins Bündel, neu einfrieren; (c) später | (a) Lücken bleiben einige Tage; (b) neues Einfrieren und neue Prüfung am Wochenende; (c) wie (a), länger | **(a)** innerhalb weniger Tage, Prüfung auf Datenkopie, Rückweg. F22: Bündel nicht vergrößern | 0,5 Tag Koordinator | E-8 erledigt | Lücken (nur Innentäter) bleiben | mittel |
| N-02 | Schalter `CENTRIC_STEMPEL_SEGMENTWEISE` (W152 a) in Produktion einschalten? | (a) ja jetzt; (b) erst mit Lastabnahme (Variante C); (c) nie | (a) Schalterwechsel ohne Lastabnahme; (b) Stempel/Abschluss können unter Last 503 melden (Meldung ehrlich, nichts geschrieben); (c) wie (b) dauerhaft | **(b)**: zuerst Lastabnahme (Abschnitt 4), dann gemeinsam entscheiden | 0 Code | E-8, Lastabnahme | 503 bei Abschluss unter Stempellast, nur bei großen Betrieben | niedrig |
| N-03 | F31b Plan-Nachtrag: Variante 2 bestätigen? (offener Monat: Nachtrag mit Pflichtgrund je Zelle, abgeschlossener Monat nur Korrekturrevision) | Variante 2 / anderes Modell | strenger für Planer, mehr Eingaben | **Variante 2 bestätigen**: einzige, die die Zwei-Schritte-Umgehung schließt | 0 (dunkel gebaut) | Schalter `CENTRIC_PLAN_NACHTRAG` aus | Schalter bleibt aus, Umgehung offen | mittel |
| N-04 | F32 BR-Geltung: (a) Namen der Planenden in Freigaben, Unterschreitungen, Aushang; (b) Festlegung der Einheit vorab ohne Schalter; (c) Einschalten | (a) Namen lassen / auf Rolle reduzieren; (b) vorab erlauben (4 Risiken laut Opus) / am Schalter lassen; (c) Zeitpunkt | (a) Datenschutz vs. Nachvollziehbarkeit; (b) Sitzungen enden bei jeder Festlegung, Leitung kann Wert des Verwalters überschreiben | (a) **Rolle statt Name** in der BR-Sicht (Linie F18: Datensparsamkeit); (b) **ja, mit Hinweis „wirkt ab Einschalten“**, damit beim Einschalten keine Einzeldaten verloren gehen; (c) erst nach (a)/(b) | 1–2 Tage | F26, F32 | BR-Codes ohne Einheit liefern beim Einschalten nichts | mittel |
| N-05 | F12: (a) Selbstauskunft als Prüffall (kein Selbstgenehmigen); (b) Ein-Personen-Betrieb: Datenrettung | (a) ja/nein; (b) Datenrettungsauftrag nie für den eigenen Fall (gebaut) / Ausnahme mit externer Person | (b) Ein-Personen-Betrieb kann sich selbst nicht retten, Ausweg über Betreiber | (a) **ja**; (b) **wie gebaut**, Betreiberweg nur als enger Datenrettungsnotweg (so entschieden) | 0 | F12 Schalter | dunkel bleibt dunkel | niedrig |
| N-06 | P2-29 (Teilrollen): Schreibsperre der Schichtverantwortung außerhalb des Sichtfensters bei Planwirkung AN bestätigen; Restkanal am Fensterrand zum DSB | bestätigen / nur Lesesperre | Planen nur im Fenster (−60…+90 Tage); Restkanal verrät höchstens je einen Tag | **bestätigen**, DSB vor Planwirkung AN | 0 | Planwirkung | Planwirkung kann nicht eingeschaltet werden | niedrig |
| N-07 | A-8 Aufbewahrung: (a) Schreibweg zur Regelfreigabe zur Laufzeit mit Betreiber-Zweitfaktor; (b) Frist für Übergaben/Dienstbuch (vorgeschlagen: Plandatenfrist ab Eintragsdatum); (c) Ablageort und Pflege des Vertragsstatus (Vertragsende), Frist S-9; (d) Frist je Eintragsart (`eintragsfristen.mjs`: Zuordnung 24 Monate, Nachweise 24 Monate ab Ende der Nutzung, Vermerke dauerhaft) | (a) Betreiber-Endpunkt mit 2FA / nur per Codeänderung; (b)(d) bestätigen / ändern; (c) Betreiberfeld / Vertragsdaten im Konto | falsche Frist löscht zu früh oder behält zu lang; (a) neuer Schreibweg ist sicherheitsrelevant | (a) **Endpunkt nur mit frischem 2FA und Protokoll** (Opus-Review); (b)(d) **bestätigen** als Vorschlag mit rechtlicher Prüfung; (c) **Betreiberfeld** je Betrieb | 3–4 Tage | rechtliche Prüfung der Fristen | alle Regeln bleiben vorläufig, Löschläufe löschen nichts | mittel |
| N-08 | A-7 Arbeitszeit: (a) § 13 JArbSchG (12 h Freizeit unter 18) hart oder Hinweis, Alter am Tag des ersten oder zweiten Dienstes; (b) Recht `jugendschutz.mehrschichtig`: auch Planung (Stand 03.11.) oder nur Leitung; (c) ungeplante 24-h-Einsätze: Bestätigung durch die Leitung | (a) hart / Hinweis; (b) wie bisher / nur Leitung; (c) mit Bestätigung / ohne | (a) hart blockiert Pläne; (b) Planung kann Schutzregel entschärfen | (a) **Hinweis**, Alter am **ersten** Dienst (vorsichtiger), Rechtsprüfung; (b) **nur Leitung** (Schutzrecht), aber das ist eine Rücknahme deiner Entscheidung vom 03.11.; (c) **ja, Bestätigung durch die Leitung** | 2–3 Tage | rechtliche Prüfung R-1…R-10 (F23) | Schalter `CENTRIC_JARBSCHG13_HINWEIS` bleibt aus; Code prüft 11 h für alle | mittel |
| N-09 | A-6 BR/PR/MAV: (a) „Standard aggregiert“ nur für Auswertungen oder auch Bestand; (b) E-B3 Maßnahmen und Budgets gegen Differenzbildung; (c) BR-Bestätigungszähler zählen live (Differenzlücke); (d) Handbuch- und Tourtexte, Normzitate je Vertretungsart | (a) Auswertungen / Bestand; (b) Budget je Frage, Protokollfrist, Rundung; (d) neutrale Formulierung „Arbeitnehmervertretung“ | (a) Bestand würde bestehende Informationsrechte (F32, § 80 BetrVG) beschneiden | (a) **nur Auswertungen** (keine Beschneidung ohne eigene Rechtsprüfung); (b) **Zähler je Monat einfrieren** (M-Paket), weitere Maßnahmen nach E-B3; (d) neutral formulieren, Zitate je Art mit der Rechtsprüfung | (a) 2–3 Tage, (b) 3–5 Tage | F32, F26 | Differenzlücke bleibt, BR-Sicht bleibt personenbezogen | mittel |
| N-10 | A-3 P2-24: Selbstauskunft soll Fassungen der eigenen Schichtmodelle enthalten (nur `gueltigAb`, `tage`) | ja / nein | Auskunft zeigt sonst bei Planwirkung eine nicht mehr geltende Folge | **ja, vor Planwirkung** | 1 Tag | Planwirkung | falsche Auskunft nach Einschalten | niedrig |
| N-11 | R9-Rest: Einzelanonymisierung über die Oberfläche behält die Liste früherer Personalnummern bis zum Löschlauf | hinnehmen / Server leert sofort | sofortiges Leeren öffnete die `anonym`-Umgehung (Opus) | **hinnehmen**, Löschlauf entfernt sie | 0 | – | – | niedrig |
| N-12 | F8: „erweiterter Umfang auf Anfrage“ hat keinen Mechanismus; Basis und Business zählen alle aktiven Vorgaben | (a) kein Mechanismus bis zur ersten Anfrage; (b) Betreiberwert je Betrieb (z. B. 100) mit 2FA | (b) neue Schreibstelle | **(a)**, solange keine Anfrage vorliegt | 0 bzw. 1–2 Tage | – | nur Text | niedrig |
| N-13 | F39: Sichtbarkeit des Repos, Actions-Last (etwa 3 500–19 000 Minuten/Tag laut Analyse), GHCR-Bild öffentlich | (a) privat lassen und Plan prüfen; (b) öffentlich; (c) GHCR öffentlich getrennt | Minutenverbrauch, Preis; frühere öffentliche Kopien bleiben nicht vertraulich | **(a)**: privat umstellen erst nach Prüfung des GitHub-Plans und der Minuten; GHCR bleibt privat | 0,5 Tag | Betreiber (Konto) | Repo bleibt wie es ist | niedrig |
| N-14 | F33: Die neue Basis deckt Schichtverantwortung, Planung und BR (mit Person bzw. Einheit) nicht ab | Basis später erweitern / Ergänzungsfälle | blinde Flecken des Vergleichsorakels | **Ergänzungsfälle nach E-8**, vor Variante C | 2 Tage | F22 | Orakel für Variante C hat Lücken | mittel |

### 3.2 Weiter offen aus früheren Entscheidungen

| Kennung | Frage | Optionen | Risiken | Empfehlung | Aufwand | Abhängigkeit | Ohne Entscheidung | Dringlichkeit |
|---|---|---|---|---|---|---|---|---|
| E-8 | Uhrzeit und Durchführung am Montag (F30 über Termius, Zeit folgt) | Zeitpunkt nennen | Ablauf mit Smartphone-Anleitung vorbereitet, Bündel unverändert | **Zeit bis Sonntagabend nennen**; Anleitung Teil 5 (F34) nach E-8 nachziehen | 1–2 Std. Betreiber | – | keine Zugangserneuerung, Deployment wartet | **hoch** |
| F37 | Varianten A–D zum Nachspielen eingefrorener Ist-Zeit (rechtliche Prüfung) | A–D laut `F37-EINGEFRORENES-IST-NACHSPIELEN.md` | rechtlich offen | keine eigenmächtige Wahl; Rechtsprüfung zuerst, danach **die konservativste tragfähige Variante** | 0 | Rechtsprüfung | Konzept und Tests bleiben liegen | niedrig |
| F23 | rechtliche Prüfung R-1 bis R-10 (Arbeitszeitfälle) | Prüfung beauftragen | `it.todo` im Test bleibt offen | **Beauftragen**, die 11 offenen Fälle sind als Prüffälle vorbereitet (`A7-R-FAELLE.md`) | extern | – | Rechtsfragen bleiben offen | mittel |
| P2-38 | WP-ZEIT: ZEIT-B Stufe 1 (Datenmodell Zeitmodell 2 hinter Schalter, hohes Risiko für `istAbdruck` und `stempelintegritaet`) und ZEIT-D (Plausibilität und Infotexte, § 87 BetrVG) | (a) jetzt bauen; (b) nach E-8 und Variante C; (c) zurückstellen bis ein Kunde Zeitmodell 2 braucht | berührt genau die Module, die heute für R9 gehärtet wurden; ZEIT-D braucht Betriebsrat und Recht vor Produktivsetzung | **(c)**: technisch entschieden (E1–E8), aber L-Paket mit Integritätsrisiko; nicht vor Variante C und Lastabnahme, nur bei konkretem Kundenbedarf; ZEIT-D erst nach Mitbestimmungsklärung | 8–12 Tage | Variante C, BR/Recht | nichts; Produkt bleibt wie es ist | niedrig |
| WP-48.9 | Staging für die externe Lastabnahme (Abschnitt 4) | VPS-Kopie / eigene Staging-Instanz / Abnahme erst bei Kundenbedarf | Messung auf dem Laptop ersetzt keine VPS-Werte | **Abnahme auf einer Datenkopie am VPS vor Variante C** (kein neuer Dienst) | 1 Tag + Betreiber | E-8, Variante C | S2/S5 bleiben „lokal erfüllt“ | niedrig |

## 4. Weitere Hinweise

- **Betreiberhandlungen vor Montag:** E-8-Zeit nennen (siehe oben). Keine weitere Handlung nötig.
- **Dringende Meldungen** werden sofort gesendet, auch in der Berichtspause.

## 5. Betreiberantwort vom 06.12. (verbindlich, nach dem Abgleich)

- **E-8 am Montag wie vorgesehen**, Uhrzeit folgt gesondert. Bündel unverändert.
- **W204 als separate, vollständig geprüfte Sicherheitslieferung möglichst unmittelbar nach erfolgreichem E-8-Deployment und dessen Abnahme** (damit ist N-01 entschieden: Option a, zeitlich eng).
- **Annahme „nur synthetische Daten in Produktion“ gilt nicht als bestätigter Nachweis.** Sie bleibt Aktenstand (`CLAUDE.md`). Gibt es Hinweise auf echte Nutzer oder eine höhere Gefährdung, wird sofort gemeldet (auch in der Berichtspause). Der Abschnitt 1 ist entsprechend zu lesen: Die Bewertung „niedrig“ beruht auf dieser unbestätigten Annahme.
- **F18 bleibt unverändert.** Auch aggregierte technische Zähler dürfen keine mittelbare Rekonstruktion personenbezogener Leseaktivitäten
  ermöglichen. Der in Abschnitt 2 genannte „Zähler ohne Person und ohne Werte“ ist deshalb **nicht** als freigegeben zu verstehen;
  jeder Zähler braucht vorher eine Prüfung auf Rückschluss (Granularität, Zeitauflösung, Kleingruppen). Bis dahin wird keiner gebaut.
- **Die 19 offenen Entscheidungen** (14 neue Detailfragen und 5 ältere Punkte) bearbeitet der Betreiber anhand dieses Dokuments.
- **Keine weiteren Entwicklungsaufträge.** Kontrollierte Pause beider Worker bis zur nächsten Anweisung bzw. E-8. API-Guthaben unangetastet.
  Berichtspause unverändert.

### Vorbereitung W204-Lieferung (nur Planung, nichts ausgeführt)
1. Nach E-8: Abnahme des Bündels abwarten (Betreiber).
2. W204-Stand `acc45` (Volllauf grün, Opus „ja“) als eigener Commit/Bild; Sicherung vor und nach; Probestart auf Datenkopie; Rückweg auf das dann laufende Bündel-Bild (Digest, nicht lokale Image-ID); `zustand/` nicht zurückspielen.
3. Neue Schalter bleiben aus; Bündel-Inhalt wird nicht angefasst.
4. Datenmigration: `frueherePersonalnummern` entsteht beim ersten Speichern; frühere Umnummerierungen sind nicht erkennbar (Restrisiko, dokumentiert in `W67-INTERNE-BLOCKER.md`).
