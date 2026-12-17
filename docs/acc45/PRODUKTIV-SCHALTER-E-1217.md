# Produktive Schalter: Rest der technisch offenen und der nicht genannten Schalter (Stand 17.12.2026)

Ergänzung zu `PRODUKTIV-SCHALTER-1217.md` und `PRODUKTIV-SCHALTER-LOHN-1217.md`. Grundlage: Aktivierungsfreigabe des Betreibers vom
17.12.2026 für technisch einsatzbereite Produktfunktionen. Sicherheits-, Berechtigungs-, Datenschutz- und Betriebsmechanismen bleiben
unverändert; es wird keine rechtliche Freigabe behauptet. Kein Zugriff auf Produktion oder VPS; Aktivierung geschieht ausschließlich
über die `.env` der Produktion (Container danach neu erzeugen), nicht über Release-Vorlagen (geschützter Pfad `deploy/`).

Geprüft wurde jede Schaltervariable und jede Code-Konstante, die weder in den beiden Schalterberichten noch in
`docs/CENTRIC-STAND.md` (Abschnitt „Schalter live“) steht, dazu die dort als „technisch offen“ geführten Speicher-, Konto- und
Formularschalter. Vergleich: alle `CENTRIC_*`-Namen in `server/`, `server.mjs` und `src/` gegen die drei Dokumente und
`docs/acc45/RELEASE-SCHALTER.json`; alle `export const … = false/null` mit Freigabecharakter in `server/` und `src/`.

## Ergebnis in Kürze

- Codeänderung war nicht nötig und nicht zulässig: Für keine der Funktionen fehlt ein technisches Stück, das sich hier herstellen
  ließe. Was fehlt, ist jeweils eine Messung oder ein Betriebsnachweis auf dem Zielsystem, eine rechtliche Freigabe oder eine
  Betreiberentscheidung.
- Als Umgebungsschalter vorbereitet (ohne sichtbare Nutzerwirkung, rein betrieblich): `CENTRIC_ALARM_ANMELDEBREMSE`.
- Als Umgebungsschalter mit Einschaltfolge vorbereitet, aber nicht zu setzen, bevor die Vorbedingung am Zielsystem belegt ist:
  `CENTRIC_TEILPUT_INKREMENTELL`, `CENTRIC_STEMPEL_SEGMENTWEISE`, `CENTRIC_BESTAND_FENSTER`, `CENTRIC_ABLOESEBUCH`,
  `CENTRIC_MAILBESTAETIGUNG` (`angebot`), `CENTRIC_ERSTLEITUNG_STRENG`.
- Gesperrt (Grund unten): `CENTRIC_BESTAND_STROM`, `CENTRIC_KONTOWIEDERHERSTELLUNG`, `CENTRIC_KONTAKTFORMULAR`,
  `CENTRIC_DATENSCHUTZLAUF=an`, alle Code-Konstanten der Tabelle 3, die Test- und Notfallschalter der Tabelle 4.
- Bereits live und hier nicht erneut zu setzen: `CENTRIC_DEMO`, `CENTRIC_ABSCHLUSS_OHNE_SPERRE` (beide in `CENTRIC-STAND.md`).

## Tabelle 1: Umgebungsschalter

| Schalter | Entscheidung | Wirkung (Menüpfad, Rolle) | Grund und Einschaltfolge |
|---|---|---|---|
| `CENTRIC_ALARM_ANMELDEBREMSE` | vorbereitet: setzen | keine Nutzerwirkung. `/gesund` prüft zusätzlich „anmeldebremse“ und meldet dem Betreiberalarm eine Warnung, wenn in den letzten 15 Minuten eine Anmeldung oder Einlösung an der Gesamtgrenze abgewiesen wurde; Betreiber | rein beobachtend, nie „kritisch“, ändert keine Bremsgrenze und sperrt nichts; Schaltertests in `abn-a2-s2-sicherheit` stubben beide Zustände. Die öffentliche Antwort von `/gesund` zeigt während einer Abweisung `warnung`. Zeile `CENTRIC_ALARM_ANMELDEBREMSE=true` in die `.env`, Container neu erzeugen; Rückweg Zeile entfernen. Der Alarm kommt nur an, wenn der Alarmweg (`docs/BETRIEB-ALARMIERUNG.md`) auf dem Server läuft |
| `CENTRIC_TEILPUT_INKREMENTELL` | einschaltbar (Betreiberanordnung 17.12.2026, Einschaltfolge unten) | Speichern der Leitung/Planung von Zellen liest und schreibt nur die Monate der Auswahl; Kernänderungen (z. B. Anträge) nehmen weiter den bisherigen Weg; Altfehler früherer Monate sperren nicht mehr, der tägliche Lauf meldet sie der Leitung (App-Hinweis) | Schalter, Teilweg und Rückweg sind gebaut und geprüft (`varc*`, `w177`); das Datenformat bleibt, ältere Bilder (`f8adcaca`, `658fb808`) lesen und beschreiben den Stand, auch mit dem Hinweis des täglichen Laufs (`w177`, Rückweg auf ältere Bilder). Die Schutzwirkung ändert sich bewusst (Sperre bei Altfehlern wird Hinweis, Entscheidung 1b). Einschaltfolge: (1) `CENTRIC_TEILSPEICHERUNG=true` besteht; (2) Sicherung; (3) Zeile `CENTRIC_TEILPUT_INKREMENTELL=true`, Container neu erzeugen; (4) Kontrolle: Speichern einer Planänderung, Protokollzeile „Hinweislauf Altfehler: … Räume geprüft“ rund eine Minute nach dem Start, `/gesund` ohne neue Warnung. Rückweg: Zeile entfernen, Container neu erzeugen; keine Datenrückführung |
| `CENTRIC_STEMPEL_SEGMENTWEISE` | einschaltbar (Betreiberanordnung 17.12.2026, Einschaltfolge unten) | Stempeln liest nur Kern und Monatsscherben des Stempelfensters; keine sichtbare Änderung für Beschäftigte | Prüfdateien `w136`, `w138`, `w142`, `w172` grün, Ergebnis gleich dem vollen Weg; Rückweg auf ältere Bilder in `w177` (Stempel segmentweise, Bilder `f8adcaca` und `658fb808`). Einschaltfolge: Sicherung; Zeile `CENTRIC_STEMPEL_SEGMENTWEISE=true`, Container neu erzeugen; Kontrolle: Stempeln mit zwei Konten, danach Monatsansicht, `/gesund` ohne neue Warnung. Rückweg: Zeile entfernen, Container neu erzeugen; keine Datenrückführung |
| `CENTRIC_BESTAND_FENSTER` | nicht setzen | Oberfläche lädt den Bestand in Fenstern (Vormonat bis zwei Monate voraus, Rest nachgeladen) | Technisch sicher und rückwegfähig (nur Lesepfad, kein Schreibformat; `wp48-8-*`, `w177`), aber ohne Nutzen: Der Server liest je Abruf weiter den ganzen Bestand, die Oberfläche braucht für ihre Rechnungen die vollständige Sicht und ruft deshalb zwei bis drei Mal statt einmal ab; jeder Abruf zählt in die Lesebremsen. Gemessen ist die Ladezeit höher und die Lesebremse greift früher; ein Gewinn tritt erst ein, wenn der Server selbst nur Segmente liest und die Oberfläche auf Teilsichten rechnet (nicht gebaut). Rückweg falls gesetzt: Zeile entfernen, Container neu erzeugen; Clients fallen beim nächsten Laden selbst auf den vollen Abruf zurück |
| `CENTRIC_BESTAND_STROM` | gesperrt | – | Mit gesetztem Schalter geht die Antwort großer Betriebe am Antwortpuffer vorbei (Budget, Grenzen je Konto und Raum, 503 bei Belegung); sieben Prüfungen in `p0-last-stempeln` schlagen an. Das ist eine Umgehung einer Schutzwirkung und kein Produktschalter; kein Nutzen für kleine Betriebe |
| `CENTRIC_ABLOESEBUCH` | vorbereitet, nicht setzen | keine sichtbare Änderung; die Rücksprungprüfung der Bücher wird wirksam | Mit `true` ist das Konto-Widerrufbuch ein einzelner Ausfallpunkt für jede Anmeldung mit zweitem Faktor (503, wenn nicht prüfbar). Das Sicherungsskript liegt im Repository (`deploy/sicherung/widerrufbuch-sicherung.sh`); ob es auf dem Server stündlich läuft und `/gesund` „widerrufbuchsicherung“ ok meldet, ist von hier nicht prüfbar. Folge (`BETRIEBSHANDBUCH.md` 5.2): (1) `/gesund` zeigt `widerrufbuchsicherung` ok und `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS` ist gesetzt; (2) `NODE_ENV=production`; (3) `CENTRIC_ABLOESEBUCH=true`, Container neu erzeugen; (4) Anmeldung mit zweitem Faktor für Leitung und Betreiber prüfen. Rückweg: Zeile entfernen |
| `CENTRIC_KONTOWIEDERHERSTELLUNG` (Wert `1`), `…_VERTRETUNG` | gesperrt | – | Verlangt `CENTRIC_ABLOESEBUCH=true` und die Betreiberentscheidung I.6 (Zweitfreigabe `betreiber-2fa-zuruecksetzen`, WR-4/WR-5), unabhängige Reviews, Mailzustelltests und das Verfahren für Betriebe mit einer Leitung. Ohne Ablösebuch bleibt der Verlustweg bewusst geschlossen (fail-closed) |
| `CENTRIC_MAILBESTAETIGUNG` | vorbereitet (`angebot`), nicht setzen | Registrierung: Bestätigung der Mailadresse | Die Registrierung ist über `FREIGEGEBENER_STAND = null` geschlossen; ohne sie keine Wirkung. Voraussetzung nach Betreiberbeschluss: Testzustellung an eine eigene Adresse und SPF, DKIM, DMARC der Absenderdomain bestätigt. Folge: Betreiber bestätigt beides; `CENTRIC_PFEFFER` gesetzt; `CENTRIC_MAILBESTAETIGUNG=angebot`; `pflicht` erst nach gemessener Bestätigungsquote |
| `CENTRIC_KONTAKTFORMULAR` | gesperrt | – | Die Datenschutzerklärung zum Formular ist nicht rechtlich freigegeben (`docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md`); `CENTRIC_KONTAKT_POSTFACH` ist nicht gesetzt (sonst 503); die Website nutzt `mailto`. Ein Datenschutztext ist kein Produktschalter |
| `CENTRIC_DATENSCHUTZLAUF` | `vorschau` bleibt, `an` gesperrt | – | `an` löscht nach Fristen; Fristen und Betreiberentscheidung (W-8) offen. `vorschau` rechnet und berichtet bereits |
| `CENTRIC_ERSTLEITUNG_STRENG` | vorbereitet, nicht setzen | keine neue Funktion; Leitungscodes ohne Person werden auch in Bestandsbetrieben mit 403 abgewiesen | Sicherheitshärtung, kein Produktschalter. Neue Betriebe sind bereits ab Anlage streng. Ein vorzeitiges `true` sperrt Leitungen von Bestandsbetrieben ohne personengebundenen Code sofort aus (Sitzungen enden). Folge (`ABNAHME-V4-A3-BESTAND-GARANTIE.md` Abschnitt 6 und 7): (1) Erkennung auf einer Kopie des Bestands (`deploy/rollenlose-zugaenge-lesen.mjs`, `werkzeug/erkennung-pause-altbestand.mjs`); (2) für betroffene Betriebe personengebundene Codes ausstellen; (3) erst danach `true`. Die Bestandsanalyse am Live-Bestand ist von hier nicht möglich |

## Tabelle 2: Zusätzliche Schalter ohne Aktivierungsbedarf

| Schalter | Befund |
|---|---|
| `CENTRIC_DEMO`, `CENTRIC_ABSCHLUSS_OHNE_SPERRE` | laut `CENTRIC-STAND.md` bereits live; nichts zu tun |
| `CENTRIC_ZUGANG_ZWEITE_LEITUNG`, `CENTRIC_AUFRAEUMEN`, `CENTRIC_UEBERWACHUNG`, `CENTRIC_ZUSTELL_TAKT` | Vorgabe ist `an`; nur `aus` schaltet ab (Wartung). Keine Zeile nötig |
| `CENTRIC_ZWEIFAKTOR_PFLICHT`, `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT`, `CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT` | Sicherheitsmechanismen; bleiben unverändert (Betriebs- und Sicherheitsbeschluss, kein Produktschalter) |

## Tabelle 3: Code-Konstanten, die aus bleiben

Keine ist über die Umgebung schaltbar; jede Aktivierung wäre eine Codeänderung. Alle bleiben aus; Grund jeweils im Quelltext und in den genannten Unterlagen belegt.

| Konstante (Datei) | Grund |
|---|---|
| `FREIGEGEBENER_STAND = null` (`server/lib/einwilligung.mjs`), `FREIGEGEBENE_UNTERLAGEN = null` (`vertragsannahme.mjs`) | rechtliche Freigabe der AGB, Datenschutzerklärung und Vertragsunterlagen; Rechtsmechanismus, wird nicht vorgetäuscht |
| `SELBSTBUCHUNG_FREIGEGEBEN` (`selbstbuchung.mjs`), `SELBSTSTART_BUCHT_PAKET` (`paketstand.mjs`) | Buchungen sind gesperrt; Selbststart bucht nie still zu (Betreiberentscheidung G9) |
| `LOESCHWIRKUNG_FREIGEGEBEN` (`regelregister.mjs`), `LOESCHUNG_DURCH_VERTRAGSENDE` (`vertragsstatus.mjs`), `ARCHIV_ENTFERNEN_FREIGEGEBEN` (`branchenmodule.mjs`) | Löschweg: rechtliche Prüfung (F23, R1.5, E7c, 7d) und Betreiberentscheidung offen; für Regelregister und Vertragsende zusätzlich die harte Bedingung der Hashkettenverankerung (Review W210 M1) nicht erfüllt |
| `CENTRIC_LOESCHBUCH` (Umgebungsschalter, kein Löschweg) | Berichtigung 17.12.2026 (Phase E): Die Bedingung W210 M1 betrifft das Regelregister und die Vertragsdatensätze, nicht das Löschbuch; dieses ist außerhalb der Ablage verankert (`LOESCHBUCH-AKTIVIERUNG-1217.md` Abschnitt 5.1). Offen bleiben Auslieferung des Stands mit der Prüfung `loeschbuch`, Prüfung der echten Ablage und die Betreiberentscheidung zu R1.5, E7c und 7d (Abschnitt 5.5 dort) |
| `PLANHISTORIE_FREIGEGEBEN` (`planhistorie.mjs`) | Ablage historischer Pläne mit Personenbezug; Aufbewahrungsfrist (24 Monate) nur vorläufig, Freigabe der Aufbewahrung offen (IMP-7, Entscheidung 13.12.2026, 1B); Löschbuch-Art `planhistorie` ist gebaut und wirkt erst mit `CENTRIC_LOESCHBUCH=true` nach einer Wiederherstellung (vor dem Speichern empfohlen). Offen: Rechtsgrundlage, Frist und Auskunftsweg nach `IMP-7-PLANHISTORIE.md` §3 Punkt 3, danach Codeänderung und Auslieferung (kein Umgebungsschalter); Voraussetzung `CENTRIC_IMPORT_AKTIV` und `CENTRIC_IMPORT_PLANMUSTER` |
| `VERFALL_FESTSTELLUNG_AN` (`urlaubskonto.mjs`) | Festgestellter Urlaubsverfall mit Rechtsfolge für Beschäftigte; Betreiberauftrag 13.12.2026: bis zur gesonderten Freigabe aus |
| `VORGABEN_BETRIEBSRAT_LESEN` (`vorgaben.mjs`), `BR_ENTWURF_VERBERGEN` (`planfreigabe.mjs`) | Betriebsratsrechte und Mitbestimmung (§ 87 BetrVG, H-32); rechtliche Rückmeldung steht aus. Beide ändern Rechte der Vertretung |
| `MITWIRKUNG_HINWEIS_AUSGEBEN` (`plan-mitteilungen.mjs`) | Wortlaut der Kennzeichnung (KI-VO, Mitbestimmung) ist Gegenstand der offenen Rechtsfragen 1 bis 5 in `P18-KI-KENNZEICHNUNG-RECHTSPRUEFUNG.md`; die Mitwirkungszahl wird im Verlauf bereits festgehalten |
| `GENEHMIGT_DURCH_ZEITABLAUF` (`klaerungsbericht.mjs`) | hängt an `CENTRIC_KORREKTUR_KLAERUNGSFRIST` (gesperrt, N-05 b, R4.1 bis R4.5) |
| `GOVERNANCE_AN`, `NACHRICHTENWERKSTATT_AN`, `GUTACHTEN_AN` | vom Auftrag als nicht zu aktivieren benannt (Governance-Blatt, F5, F18) |
| `RECHENPOOL_FREIGABE = "vorläufig, FREIGABE OFFEN"` (`planer-rechenpool.mjs`) | Kennzeichen, kein Schalter; die Grenzwerte des Planer-Rechenpools gelten bis zur Messung auf der Zielhardware als vorläufig |

## Tabelle 4: Test-, Notfall- und Einmalschalter (nicht zu aktivieren)

| Schalter | Grund |
|---|---|
| `CENTRIC_PRUEFLINK` | gibt ein Geheimnis in einer Antwort preis, nur für Prüfungen ohne Postfach; dreifach verschlossen, `NODE_ENV=production` schließt es aus |
| `CENTRIC_PROBECONTAINER` | Kennung für Mailproben in Testcontainern, nie in der Produktion |
| `CENTRIC_ZUSTELL_SPERREN_AUFHEBEN` | einmalige Betreiberhandlung nach einer Zustellsperre, kein Dauerzustand |
| `CENTRIC_KETTE_AUS` | Notfall-Rückfall (`1` schaltet die Kette ab); Abschalten ist keine Aktivierung |
| `CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT` | entfernt eine Sicherheitsgrenze (siehe Lohnbericht) |

## Prüfungen

- Ausgewertet wurden Quelltext, Schalterfunktionen (`server/lib/schalter.mjs`), Betriebshandbuch und die Prüfdateien der Schalter. Geprüft
  mit gesetztem Schalter: `abn-a2-s2-sicherheit` (Anmeldebremse). Die Speicher-, Konto- und Löschschalter wurden nicht erneut gemessen; ihre
  Prüfstände stehen in den beiden Berichten vom 17.12.2026.
- Nicht gelaufen: Gesamtlauf, Browserläufe, Messungen auf dem Zielsystem (nicht erreichbar).

## Zeile für die Produktions-`.env`

```
CENTRIC_ALARM_ANMELDEBREMSE=true
```

Alle übrigen Schalter dieses Berichts erst nach der jeweils genannten Vorbedingung.
