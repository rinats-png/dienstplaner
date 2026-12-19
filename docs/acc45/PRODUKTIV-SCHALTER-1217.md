# Produktive Schalter: Prüfung und Entscheidung (Gruppe Planung, Zeit, Auswertung, Betriebsrat, Import, Hilfe)

Stand 17.12.2026. Grundlage: Aktivierungsfreigabe des Betreibers vom 17.12.2026 für technisch einsatzbereite Produktschalter.
Sicherheits-, Berechtigungs-, Datenschutz- und Betriebsmechanismen bleiben unverändert; es wird keine rechtliche Freigabe
behauptet. Geprüft wurden 27 Schalter am Quelltext (Schalterfunktion, Handler, Oberfläche, Rechte) und mit den zugehörigen
Prüfdateien bei gesetztem Schalter (Schalter über die Umgebung gesetzt, keine Codeänderung, keine Abschwächung von Prüfungen).

Alle Schalter gelten nur bei genau `true`; Ausnahme `CENTRIC_HILFE_ASSISTENT` (`aus | suche | an`). Gesetzt werden sie in der
`.env` des Zielsystems; danach ist der Container neu zu erzeugen. Die Release-Vorlagen (`.env.example`, Compose-Vorlagen) bleiben
unverändert; die Klassen in `RELEASE-SCHALTER.json` betreffen nur diese Vorlagen.

## Prüfergebnis in Kürze

- Aktivieren: 17 Schalter, davon 4 laut Bestandsaufnahme vom 14.12.2026 bereits produktiv an
  (`CENTRIC_TEILSPEICHERUNG`, `CENTRIC_ABSCHLUSS_SEGMENTWEISE`, `CENTRIC_IMPORT_AKTIV`, `CENTRIC_SCHICHTMODELL_PFLEGE`). Der
  Live-Stand wurde hier nicht geprüft; sie stehen in der Liste, weil andere Schalter sie voraussetzen.
- Nicht aktivieren: 10 Schalter, jeweils mit belegtem Grund.
- Es waren keine Codeänderungen nötig; Verdrahtung, Oberfläche und Rechte sind bei allen aktivierbaren Schaltern vorhanden.
- Prüfdateien bei gesetztem Schalter: grün, außer den Prüfungen, die ausdrücklich die Vorgabe „Schalter aus“ festschreiben
  (z. B. „ohne Angabe ist der Weg 404“); diese schlagen bei gesetztem Schalter erwartungsgemäß an und sind keine Befunde.

## Tabelle

| Schalter | Entscheidung | Wirkung für Nutzer (Menüpfad, Rolle) | Grund |
|---|---|---|---|
| `CENTRIC_PLAN_NACHTRAG` | aktivieren | Planen > Monatsplan: Änderungen an Einteilungen vor gestern verlangen im Dialog „Plan-Nachtrag“ einen Grund je Zelle; in abgeschlossenen Monaten nur über die Korrekturrevision. Leitung, Planung | Betreiberentscheidung N-03 (Variante 2) umgesetzt; Server und Oberfläche gebaut; Datenschutzwege (Aufbewahrung, Auskunft, Personenlöschung) seit W198 vorhanden; Prüfdateien w189, w196, w198 grün |
| `CENTRIC_BESTAND_FENSTER` | nicht | – | Der Server liest weiter den ganzen Bestand; die Oberfläche würde je Ansicht mehrere Abrufe stellen, die alle in die Lesebremse zählen. Für die heutigen Betriebsgrößen kein Nutzen, aber mehr Last; Messung und Umbau laut Handbuch noch offen |
| `CENTRIC_BESTAND_STROM` | nicht | – | Mit gesetztem Schalter geht die Antwort großer Betriebe am Antwortpuffer vorbei (Budget, Grenzen je Konto und Raum, 503 bei Belegung): sieben Prüfungen in `p0-last-stempeln` schlagen an. Der Puffer ersetzt den Strom für große Betriebe; für kleine bringt der Strom keinen Nutzen. Kein Schalterwert, der Schutzwirkung umgeht |
| `CENTRIC_IMPORT_AKTIV` | aktivieren (bereits an) | Team > Personal > „Personal importieren“ (Datei, Schichtzyklus); Leitung, Planung | Wege und Oberfläche vollständig; Importprüfungen grün; Voraussetzung für `CENTRIC_IMPORT_PLANMUSTER` |
| `CENTRIC_IMPORT_PLANMUSTER` | aktivieren | Team > Personal > „Personal importieren“: zusätzliche Art „Historischer Dienstplan“ (nur Analyse wiederkehrender Muster, nichts wird gespeichert); Leitung, Planung | rein lesend, Übernahme antwortet 422; Prüfdateien grün; setzt `CENTRIC_IMPORT_AKTIV` voraus (mitgenommen). Die getrennte Ablage historischer Pläne bleibt über ihre Code-Konstante aus |
| `CENTRIC_ALTPLAN_VORSCHAU` | aktivieren | Heute > Lagebild: Karte „Altplan prüfen“ (Tabelle einfügen, Vorschau von Zuordnung, Unterschieden und Konflikten, nichts wird übernommen); Leitung | nur Leitung, nur lesend, Text bleibt im Arbeitsspeicher; Notschalter der Intelligence-Funktionen wirkt; Prüfdateien grün |
| `CENTRIC_SCHICHTMODELL_PFLEGE` | aktivieren (bereits an) | Planen > Schichtfolge: Abschnitt „Schichtmodelle je Person“; Leitung, Planung | Anzeige der Pflege; Schreibweg und Rechte unabhängig vom Schalter; ohne den Schalter lässt sich eine verwendete Dienstart nicht löschen |
| `CENTRIC_SCHICHTMODELL_WIRKUNG` | nicht | – | Wirkt nur mit Stichtag (`CENTRIC_SCHICHTMODELL_WIRKUNG_AB`, frühestens 2027-01-01) und Betriebsliste (`CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE`): das sind Datenentscheidungen je Betrieb. Dazu offene fachliche Entscheidungen (P2-24 b, P2-29 bis P2-31). Laut Bestandsaufnahme ausdrücklich aus |
| `CENTRIC_VORGABEN_PROBELAUF` | aktivieren | Verwaltung > Einstellungen > Interne Vorgaben: Probelauf einer Vorgabe für einen Monat (Zählwerte und Tage, keine Personen); Leitung | nur lesend, nur Leitung, Oberfläche eingehängt; Prüfdateien grün |
| `CENTRIC_BERICHT_WUNSCH` | aktivieren | Planen > Monatsplan > Planvorschlag: Erfüllungsbericht zeigt zusätzlich Wunschtage, Tausche und Vorgaben ohne Wirkung (Zählwerte, Mindestgruppe); Leitung, Planung | kein neuer Weg, kein neues Recht, Mindestgruppe bleibt; Prüfdatei grün |
| `CENTRIC_LEITSTAND_HINWEISE` | aktivieren | Heute > Lagebild: Karte „Hinweise auf Abruf“ (Frühwarnungen, Abschluss-Prüfliste, Wochenbriefing ohne KI); Leitung, Planung (Wochenbriefing nur Leitung) | nur lesend, auf Anforderung, ohne externen Dienst; Oberfläche eingehängt; Prüfdateien grün |
| `CENTRIC_EINSATZ_AUSWERTUNG` | nicht | – | Öffnet auch das Schreiben von Nachweisen verlängerter Einsätze mit neuem personenbezogenem Arbeitszeitfeld. Voraussetzungen laut `N08C-LANGE-EINSAETZE.md`: Beteiligung der Vertretung, Betriebs- oder Dienstvereinbarung, Rechtsprüfung, Aufbewahrungsfrist; Zulässigkeit der Selbstbestätigung offen. Das ist keine technische Frage |
| `CENTRIC_KLAERUNGSBERICHT` | nicht | – | Antwortet ohne `CENTRIC_KORREKTUR_KLAERUNGSFRIST` mit 409 `KLAERUNGSFRIST_AUS`; Voraussetzung bleibt aus (siehe dort) |
| `CENTRIC_REGELREGISTER_SCHREIBEN` | aktivieren | Betreiberkonsole > Selbststarts: Karte Aufbewahrungsregister (Ansicht, Auswirkungsvorschau, Änderung mit frischem zweitem Faktor); Betreiber | Register wirkt nicht auf Löschlauf oder Zurückspielen (Konstante für Löschwirkung bleibt aus); Betreiber mit zweitem Faktor; Prüfdateien grün |
| `CENTRIC_VERTRAGSDATEN` | aktivieren | Betreiberkonsole > Selbststarts: Karte Vertragsdaten je Kundenbetrieb (Anlegen, Statusübergang mit Vermerk, Laufzeit- und Terminanzeige); Betreiber | Betreiberablage, nicht im Betriebsbestand; zweiter Faktor und frischer Code je Schreibvorgang; Vertragsende löst keine Löschung aus. Unterlagen- und Buchungswege bleiben über ihre Code-Konstanten aus; Prüfdateien grün |
| `CENTRIC_JARBSCHG13_HINWEIS` | aktivieren | Planen > Monatsplan und Prüfung > Prüfung: Hinweis „weniger als 12 Stunden Freizeit“ für jugendliche Personen (Stufe Hinweis, Gruppe Schutzvorschriften); Leitung, Planung | nur Hinweis, keine Sperre (Betreiberentscheidung N-08 a: zunächst deutlicher Hinweis); vom Server in der Bestandsantwort gemeldet; Prüfdatei w205 grün. Die endgültige rechtliche Einordnung steht aus und wird nicht behauptet |
| `CENTRIC_KORREKTUR_KLAERUNGSFRIST` | nicht | – | Ändert den Ablauf von Korrekturanträgen und Monatsabschluss (Frist, 409 nach Ablauf). Betreiberentscheidung N-05 b verlangt vorher die fachliche und rechtliche Prüfung (Ein-Personen-Betrieb); Rechtsfragen R4.1 bis R4.5 der Prüfvorlage sind offen |
| `CENTRIC_BR_GELTUNG_SERVER` | nicht | – | Schränkt die Daten für Zugänge der Vertretung ohne Person ein. Betreiberentscheidung N-04 c verlangt vorher Inventur der Zugänge, Einräumung je Zugang, Beteiligung der Vertretung und gesonderte Bestätigung; ohne diese Dateneinräumung würden Zugänge Einzeldaten verlieren |
| `CENTRIC_VERTRETUNG_AGGREGIERT` | aktivieren | keine sichtbare Änderung; die Bestandsantwort des Zugangs der Vertretung trägt das Kennzeichen `sichtStandard` (Vorbereitung der aggregierten Standardsicht) | ändert keine Rechte und keine Daten, nichts wird gespeichert; Prüfdatei w211 grün |
| `CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG` | aktivieren | Team > Personal: Die Leitung (persönlich) sieht die Inventur der Zugänge der Vertretung ohne Person und legt deren Zuständigkeit vorab fest | ändert keine wirksamen Rechte und öffnet die Begrenzung nicht; ist der vorgesehene Schritt vor `CENTRIC_BR_GELTUNG_SERVER`; Oberfläche eingehängt; Prüfdateien grün (die Prüfung „Vorher/Nachher“ der Inventur setzt `CENTRIC_BR_GELTUNG_SERVER` aus voraus) |
| `CENTRIC_VERTRETUNG_ART` | aktivieren | Verwaltung > Betrieb: Karte „Art der Vertretung“ (Betriebsrat, Personalrat, Mitarbeitervertretung); Texte der Anwendung folgen der Art; Leitung | nur Anzeige: Kennung, Rechte und Preis bleiben; ohne Festlegung neutrale Bezeichnung; Texte mit Normzitat laufen bewusst nicht über die Art (Prüfwächter); Prüfdateien w214 grün |
| `CENTRIC_HILFE_ASSISTENT` | aktivieren mit `suche` | Heute > Hilfe: Fragefeld mit Treffern aus den festen Hilfetexten; alle Rollen | `suche` arbeitet lokal ohne Modell und ohne externen Anbieter; die Frage wird nicht gespeichert oder protokolliert. `an` hätte ohne eingehängten Antwortdienst keine zusätzliche Wirkung und wird nicht gesetzt |
| `CENTRIC_LOESCHWEG_KONTROLLIERT` | nicht | – | Rechtlich gesperrt: Löschung je Kategorie und Ortsangaben. Die externe rechtliche Prüfung (F23, R-1 bis R-10) und die Wahl der Variante bei F37 stehen aus; zwei erwartete Fehlschläge sind offen; zudem ändern sich bestehende Löschlauf-Prüfungen (wp48-loeschlauf) erwartungsgemäß |
| `CENTRIC_TEILSPEICHERUNG` | aktivieren (bereits an) | Speichern je Segment mit Konfliktdialog; Löschlauf der Leitung unter Verwaltung > Datenschutz; alle schreibenden Rollen | laut Bestandsaufnahme produktiv an; Prüfdateien der Gruppe wp48 grün; Voraussetzung für die folgenden Schalter |
| `CENTRIC_TEILPUT_INKREMENTELL` | nicht | – | Einschaltbedingung der Planung (Variante C, Schritt C7: unabhängige Prüfung, Volllauf, Datenverträglichkeit hin und zurück gegen die laufenden Bilder, Lastabnahme am Zielsystem) ist nicht erfüllt; die Zielwerte des Plans sind nicht für alle Betriebsgrößen nachgewiesen. Das Verfahren lässt Altfehler früherer Monate beim Speichern nicht mehr sperren (nur Hinweis an die Leitung); das ist eine Änderung einer Schutzwirkung. Prüfdateien (varc) sind grün, der Schalter ist bereit für eine Freigabe nach Lastabnahme |
| `CENTRIC_ABSCHLUSS_SEGMENTWEISE` | aktivieren (bereits an) | keine sichtbare Änderung; Monatsabschluss, Wiederöffnen und Lohnexport lesen und schreiben nur die betroffenen Segmente (Leitung) | Ergebnis auf der Platte gleich dem vollen Weg (Prüfdatei wp48-7); laut Bestandsaufnahme produktiv an; Prüfdateien grün |
| `CENTRIC_STEMPEL_SEGMENTWEISE` | nicht | – | Betreiberentscheidung vom 16.12.2026 (Ziffer 18.2) und N-02: bleibt aus, bis die Messung auf dem Zielsystem vorliegt. Die Prüfdateien (w136, w138, w142, w172) sind grün; die Messung kann in dieser Umgebung nicht erbracht werden |

## Hinweise zur Aktivierung

- Reihenfolge: `CENTRIC_IMPORT_AKTIV` vor `CENTRIC_IMPORT_PLANMUSTER`; `CENTRIC_TEILSPEICHERUNG` ist gesetzt; `CENTRIC_BR_GELTUNG_SERVER` bleibt aus.
- Vorher Sicherung mit Wiederherstellungsprobe, wie im Betriebshandbuch. Rückweg je Schalter: Wert entfernen oder auf
  etwas anderes als `true` stellen und den Container neu erzeugen; gespeicherte Daten bleiben gültig.
- `CENTRIC_PLAN_NACHTRAG`: Leitungen sollten vorab informiert werden, dass Änderungen an vergangenen Tagen eine Begründung brauchen.
  Offene Rechtsfragen R3.1 bis R3.4 der Prüfvorlage (Aufbewahrung des Nachtragsprotokolls, Mitbestimmung) sind Sache des Kundenbetriebs.
- `CENTRIC_JARBSCHG13_HINWEIS`: Der Hinweis ist eine Planungshilfe und keine rechtliche Bewertung.
- Vorlagen der Auslieferung: Die Freigabe der Schalter erfolgt über die `.env` des Zielsystems; die Freigabeprüfung der
  Release-Vorlagen (Gate G3) bleibt für die Vorlagen unverändert.

## Zu aktivierende Schalter

```
CENTRIC_PLAN_NACHTRAG=true
CENTRIC_IMPORT_AKTIV=true
CENTRIC_IMPORT_PLANMUSTER=true
CENTRIC_ALTPLAN_VORSCHAU=true
CENTRIC_SCHICHTMODELL_PFLEGE=true
CENTRIC_VORGABEN_PROBELAUF=true
CENTRIC_BERICHT_WUNSCH=true
CENTRIC_LEITSTAND_HINWEISE=true
CENTRIC_REGELREGISTER_SCHREIBEN=true
CENTRIC_VERTRAGSDATEN=true
CENTRIC_JARBSCHG13_HINWEIS=true
CENTRIC_VERTRETUNG_AGGREGIERT=true
CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG=true
CENTRIC_VERTRETUNG_ART=true
CENTRIC_HILFE_ASSISTENT=suche
CENTRIC_TEILSPEICHERUNG=true
CENTRIC_ABSCHLUSS_SEGMENTWEISE=true
```
