# W71 – Die 13 Funktionen mit „entwickelt: teilweise“

Stand 2026-12-04, Zweig `w71/teilweise` (von `w70/design-abnahme` 18a73041). Quelle: `docs/kennzahlen/funktionen.json`,
Lückenliste `docs/acc45/ABSCHLUSS-ABGLEICH.md` (Codestand c5803e6d), gegen den heutigen Code nachgeprüft.

Aufwand: **S** ≤ ½ Tag, **M** ≤ 2 Tage, **L** mehr. Abhängigkeit: keine / Betreiber / E-8 / Produktion / Mitbestimmung /
Design. **[S]** = Sicherheits- oder Rechtebezug, geht zur Prüfung an Opus. „live“ und „geprüft“ sind nicht angefasst.

Hinweis: „E-8“ steht in den Unterlagen für zwei Dinge — die Betreiber-Wiederherstellung (ENTSCHEIDUNG-BETREIBER-2026-12-03.md:20)
und „Monitoring und externe Alarmierung“ (BEREITSCHAFTSANALYSE-2026-11-12.md:296). B8 meint das zweite.

## Übersicht

| Nr. | Funktion | Was fehlt bis „ja“ | Aufwand | Abhängigkeit | Ergebnis W71 |
|---|---|---|---|---|---|
| W3 | Kontakt, Vorführung/Test anfragen | Code nichts mehr: Pflichtfelder nach §9 (`server/lib/kontakt.mjs:67-68`, Betrieb freiwillig), Websiteformular hinter `CENTRIC_WEBSITE_KONTAKT=server` (`website/build.py:3534-3551`). Offen nur: Rechtsfreigabe Datenschutzhinweis, Postfach, Caddy-Route, Schalter, Website neu bauen. [S] (Datenschutz) | – | Betreiber | **entwickelt → ja** (Beleg: `kontakt-formular.test.js` grün) |
| W4 | Rechtsseiten | Rechtsfreigabe der Texte (WP-36, E-18); kein Code | – | Betreiber | unverändert |
| Z11 | Betreiber-Wiederherstellung | Notfallverfahren im Incident-Runbook (erledigt, §15). Optional: automatische Warnung in `/gesund` bzw. Konsole bei mehr als einem aktiven Betreibercode (heute nur `deploy/betreiber/zugaenge-kontrolle.mjs` und 409 `mehrere-betreiber`), S. Betreiber: Zugangserneuerung E-8 ausführen, live prüfen. [S] | S | E-8 | **entwickelt → ja**: Runbook §15, Warnung bei mehr als einem aktiven Betreibercode in `/lage` und Betreiberkonsole (nicht `/gesund`); Opus-Review offen |
| Z22 | Zweiter Faktor am Konto, neue Wiederherstellungscodes | Oberfläche für Pflichtrollen gebaut (`einladungen.jsx:207`, `konto.jsx:113,201-209`). Fehlt: freiwilliger Faktor für Rollen ohne Pflicht (heute 409 in `server/funktionen/einladung.mjs:177`), vorher Entscheidung Selbsteinrichtung ohne Ersteinrichtungscode. Betreiber: Bereitschaftslauf, Pflichtschalter nach E-8, Konten erst mit Z4. [S] | M | E-8, Design | unverändert |
| P6 | Planwirkung der Schichtmodelle | Seit c5803e6d nichts geschlossen. Fehlt: (1) Freigabe je Betrieb, fail-closed, „01.02.2027 nur Prüfbetrieb A“ [S] M; (2) Vorprüfung je Betrieb M; (3) Nachweis Festschreiben (wer/wann/Grundlage) [S] S; (4) versionierte Fassungen mit `gueltigAb` L; (5) Restore Variante B und Ausnahmeweg Datenrettung [S] M; (6) P2-29 B keine fremden Modellzuordnungen an Teilrollen [S] M (DSB); (7) P2-30 B Lage-Art für Teilrollen S–M; (8) P2-31 B Entwurfstage weglassen [S] S (Vorlage `planOhneEntwurf`, `sicht.mjs:636-657`). Gesamt etwa 8–12 Tage | L | keine (DSB bei 6) | (8), (3), (1), (2) und (7) gebaut (W71, dunkel), dazu Planwirkung im Planer-Faden; (5) gebaut (W78, dunkel, Opus-Review offen); (4) und (6) offen; bleibt teilweise |
| R15 | Intelligence-Steuerung | Pause verlangen gebaut; Mail/Push für `kiPauseVerlangt` gesetzt (`mitteilungen.mjs:60`), nur Bestätigung. Fehlt: BR/PR/MAV unterscheiden (Art der Vertretung je Betrieb, Bezeichnung, Rechtsgrundlage) M–L; Randfall Schalter an ohne gespeicherte Steuerung S. [S] | M–L | Mitbestimmung, Design | unverändert |
| R16 | LLM-Funktionen | Anbieter fehlt | – | Betreiber | unverändert |
| R17 | Hilfe-Assistent „an“ | Anbieter und Freigabe fehlen | – | Betreiber | unverändert |
| S6 | Lohnexport | A-5 überwiegend gebaut und dunkel (Lohnarten-Editor, 1200 wählbar, Zuschlagsbasis, Storno, Folgemonate, zweite Freigabe, Klärung, Lohnunterlagenfrist). Erledigt W71: unbelegte DATEV-Aussage der Lohnausgabe entfernt, „je Betrieb anpassen“ nur mit Editor. Fehlt: Quelle/Gültigkeit und **serverseitiger Änderungsverlauf der Zuschlagsregeln** (`setzeZuschlag`/`loescheZuschlag` laufen über den allgemeinen Schreibweg, `rechte.mjs:895,931`) [S] M | M | keine | **entwickelt → ja**: DATEV-Text; Zuschlagsregeln mit Quelle, gültig ab und Serververlauf (`POST /api/zuschlagsregeln`, dunkel); Opus-Review offen |
| D11 | Mobile | externe Abnahmen (E-2/3/5) | – | Betreiber | unverändert |
| D13 | Rechtliches in der App | Platzhalter, Rechtsfreigabe WP-36 | – | Betreiber | unverändert |
| D15 | WCAG | Betreiberfragen B3–B8, externe Prüfung | – | Betreiber | unverändert |
| B8 | Überwachung mit externem Alarm | Code nichts mehr: Zustandsautomat mit Entprellung und Erinnerung, Webhook nur https ohne Weiterleitung (`server/lib/gesund.mjs:382-401,488`). Offen nur: Alarmdienst und `CENTRIC_ALARM_WEBHOOK`, externer Uptime-Check, Sicherungsstatus-Mount nach E-7, Probealarm. [S] (Betrieb) | – | Betreiber, Produktion | **entwickelt → ja** (Beleg: `gesund.test.js`, `alarm-webhook-w5.test.js` grün) |

## Ohne Abhängigkeit, nach Nutzen

1. **P6 (8) P2-31 B** Entwurfstage für Teilrollen weglassen — S, [S]: unveröffentlichte Pläne werden sichtbar.
2. **P6 (1) Freigabe je Betrieb** fail-closed — M, [S]: Voraussetzung jedes Einschaltens.
3. **S6 Zuschlagsregeln** Quelle/Gültigkeit und Serververlauf — M, [S]: Schreibweg der Rechte.
4. **P6 (3) Nachweis Festschreiben** — S, [S].
5. **P6 (6), (5), (7), (2), (4)** — zusammen etwa 6–9 Tage.
6. **Z11 Warnung bei mehr als einem Betreibercode** — S, [S].

Alle verbleibenden Code-Punkte ohne Abhängigkeit tragen [S]. Klarstellung des Koordinators (04.12.): [S] heißt „bauen, danach prüft Opus“. Reihenfolge W71: S6-Verlauf, Z11-Warnung, P6 (8), P6 (3); danach P6 (1), (2), (4), (5), (7) nach Zeit, (6) nur als Plan nach DSB-Bezug.

## Umgesetzt in W71

- **S6:** `src/ansichten/lohnausgabe.jsx` ohne eigene DATEV-Formataussage („zwei Formate … Kopfsatz“); „lassen sich je
  Betrieb anpassen“ nur mit eingeschaltetem `CENTRIC_LOHNARTEN_EDITOR`. Test `pruefungen/w71-s6-lohn.test.js`.
- **Z11 [S]:** `docs/INCIDENT-RUNBOOK.md` §15 „Betreiberzugang: zweiter Faktor verloren“. Test `pruefungen/w71-z11-notfall.test.js`.
- **W3, B8:** `entwickelt` → ja mit Beleg. „live“ und „geprüft“ unverändert.
- **S6 [S] Zuschlagsregeln:** `server/lib/zuschlagsregeln.mjs`, `POST /api/zuschlagsregeln` hinter dem vorhandenen Schalter
  `CENTRIC_LOHNARTEN_EDITOR` (aus: 404). Nur `org.edit` (Leitung, Kundenrolle); Planung und Beschäftigte 403. Neue und geänderte
  Regeln mit Quelle, `gueltigAb` als Angabe. Verlauf `zuschlaegeVerlauf` je Änderung `{ am, von, id, alt, neu }`, nur vom Server.
  Allgemeiner Schreibweg: Verlauf immer aus dem gespeicherten Stand; mit Schalter auch die Regeln (kein Umweg); ohne Schalter wie
  bisher. Neuer Betrieb und Import ohne Verlauf; Wiederherstellung behält den heutigen Verlauf (mit Schalter auch die Regeln).
  Sicht: Leitung und Planung mit Verlauf, Beschäftigte, Betriebsrat und Schichtverantwortung leer. Oberfläche: Editor in den
  Abrechnungsdaten (vorhandene Bausteine), Tarifwerk übernimmt die Regeln dann über den Serverweg mit der Quelle des Tarifwerks.
  RECHTEMATRIX-Zeile, Routeninventar. Test `pruefungen/w71-zuschlagsregeln.test.js`.
- **Z11 [S] Betreibercodes:** `server/lib/betreibercodes-lage.mjs`; `/lage` (nur Betreiber) meldet `betreibercodes`
  `{ aktiv, stufe, hinweis }` (nur die Zahl). Karte in „Selbststarts“ nur bei Warnung (Pin-Nachtrag `NACHTRAG_W71` in
  `v4-3b-betreiber.test.js`). Nicht in `/gesund`. Test `pruefungen/w71-z11-betreibercodes.test.js` (positiv und negativ).
- **P6 (8) P2-31 B [S]:** `schichtfolgeFuerSicht` bekommt die Rolle der Sitzung (`daten.mjs`); für `mitarbeiter` mit aktiver
  Planfreigabe gehen Tage nach heute in nicht freigegebenen Monaten als `null` hinaus (`istEntwurfstag`, Vorlage `planOhneEntwurf`).
  Echtes Leck im Test: Die Planung stellt a1 ab dem Folgemonat auf ein Nachtmodell um (nicht freigegeben); vorher las m0 die
  künftigen Nachtdienste in der Antwort. Gegenprobe: freigegebener Monat bzw. ohne Freigabepflicht unverändert; SV/BR sehen
  Entwürfe weiter. Test `pruefungen/imp6-teilrollen.test.js` Abschnitt E.
- **P6 (3) [S] Nachweis:** `schichtmodell-sperre.mjs` legt beim neuen Festschreiben `schichtmodellWirkungNachweis`
  `{ am, durch, grundlage: { stichtag, beobachtungstag, letzterGeschuetzterMonat, wirkungsbeginn } }` ab; unveränderlich wie
  der Wert (alter Wert ohne Nachweis bekommt keinen erfundenen), NUR_SERVER im Teilweg, Raum/Betrieb anlegen verwerfen ihn,
  nicht im Sichtkatalog. `/einrichten/wirkungsbeginn` zeigt ihn (`nachweis`). Zwei Erwartungen in
  `e9-schichtmodell-wirkungsbeginn.test.js` um den Nachweis ergänzt (Begründung im Commit). Test `pruefungen/w71-p6-nachweis.test.js`.

## Opus-Review W71 (0649bbd1..3806dac5)

S6, Z11 und P6 (8) ja; P6 (3) ja nach Korrektur. Umgesetzt:
- **MITTEL, P6 (3):** Der Nachweis nannte bei PUT `durch` aus dem Rumpf. Jetzt gibt der Schreibweg `nachweisDurch` aus der
  Sitzung mit („Name (Rolle)“); `durch` aus der Anfrage erreicht den Nachweis nicht. Test in `w71-zuschlagsregeln.test.js`.
- **NIEDRIG, S6:** `zuschlaegeVerlauf` in `NUR_SERVER` des Teilwegs.
- **NIEDRIG, S6:** Mit Schalter stellte der allgemeine Schreibweg die Regeln auch für Rollen ohne `org.edit` vorab zurück
  (200 ohne Wirkung). Jetzt nur für `org.edit`; eine Planung mit geänderten Regeln bekommt 403 (wie W14 L-3).

Bekannt und dokumentiert, nicht geändert:
- Bei ausgeschaltetem `CENTRIC_LOHNARTEN_EDITOR` ändern Leitung und Kundenrolle die Regeln weiter über den allgemeinen
  Schreibweg; der Zuschlagsverlauf ist dann lückenhaft, bis eingeschaltet wird.
- Beschäftigte können aus der eigenen künftigen Modellzuordnung (Selbstauskunft, Q4) ihre eigenen Entwurfstage ausrechnen;
  das ist nach der Betreiberentscheidung zulässig. P2-31 B verbirgt nur den gerechneten Dienst, auch den anderer Personen.

## P6 (1) und (2) [S]

- **(1) Freigabe je Betrieb, fail-closed:** neuer Schalter `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE` (Klasse `schalter-aus`,
  Vorgabe leer = kein Betrieb), Einträge `<raum>/<betrieb>=JJJJ-MM-01`. Festgeschrieben wird nur ein genannter Betrieb (mit
  Raum, `schichtmodell-sperre.mjs`), mit dem späteren Stichtag von `…_AB` und Eintrag; zur Laufzeit wirkt ein Beginn nur,
  solange die Kennung freigegeben ist (Rücknahme sperrt). Leer, ungültig oder widersprüchlich: kein Betrieb. „01.02.2027 nur
  Prüfbetrieb A“ ist damit einstellbar. `/einrichten/umgebung` warnt bei leerer Liste und ungültigen Einträgen; die
  Beobachtung beim GET merkt sich Räume je Liste. Tests `w71-p6-freigabe.test.js` (F1–F5), `w68-auslieferung-schalter.test.js`.
- **(2) Vorprüfung je Betrieb:** `wirkungsVorpruefungBetrieb` (zulässig, frühester Beginn, Konflikte mit Art, betroffene
  Personen als Zahl, `passt`), `GET /einrichten/wirkungsvorpruefung?bestand=&betrieb=[&ab=]` (nur lesend, Verwalterschlüssel,
  zweiter Faktor wie die übrigen Pfade) und in `/einrichten/wirkungsbeginn` für freigegebene, offene Betriebe.
- Bestehende Tests angepasst (Begründung im Commit): `e9-schichtmodell-wirkungsbeginn`, `imp6-mehrfachmodelle` (10),
  `imp6-zyklen-grenzfaelle` (D2, Wächterliste), `w71-p6-nachweis`; Sonden in `zweifaktor.test.js`, Routeninventar.

### Opus-Review zu a96543bc/344c0e20

- **MITTEL, behoben:** Die Laufzeit prüfte nur die Betriebskennung (in irgendeinem Raum). Jetzt Raum **und** Betrieb: Jede
  Anfrage trägt ihren Raum (`server/lib/wirkungsraum.mjs`, AsyncLocalStorage; `server.mjs` legt je Anfrage einen Kontext an,
  `arbeitssitzung.mjs` und `daten.mjs` merken den Raum der Sitzung). Ohne Raum oder mit zwei Räumen in einer Anfrage:
  gesperrt. `schichtmodellWirkungBetriebFreigegeben` (nur Kennung) entfällt. Ein mitgebrachter Beginn ohne Eintrag für
  diesen Raum wird beim Schreiben nicht übernommen und wirkt nicht. Tests F6, F6b (Kopie bzw. Rücksicherung in Raum B und C).
- **NIEDRIG, behoben:** Zur Laufzeit gilt der spätere von festgeschriebenem Beginn und Stichtag des Eintrags (Test F7).
- **Geklärt, nicht geändert:** Untergrenze 2027-01-01 bleibt. Belegt in `ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md:23`
  („frühestens 01.01.2027 … Der 01.02.2027 gilt nur für Prüfbetrieb A, nicht pauschal“) und
  `ENTSCHEIDUNG-BETREIBER-2026-12-03.md:21` (E-9: „Nur zukünftig, frühestens 01.01.2027“); 2027-02-01 steht dort nur als
  Ergebnis der Vorprüfung (`:50`). `BETREIBERAUFGABEN.md` enthält dazu nichts.
- Angepasste Tests (alte Schnittstelle nur nach Kennung): F3, F4, `e9-schichtmodell-wirkungsbeginn` (Server, Server-Quelle
  im Raum `e9-rein`; der Eintrag `x/f` war wegen der Raumregel nie gültig), `w68-auslieferung-schalter` (Raum ausdrücklich).

### Opus-Review zur Raumbindung (78521d4b)

- **MITTEL, behoben (Rückschritt aus 78521d4b):** Der Kalender-Feed (`kalender.mjs`, ohne Sitzung) merkte sich keinen Raum;
  bei freigegebener Planwirkung zeigte der .ics-Feed andere Dienste als die Oberfläche. Jetzt `wirkungsRaumMerken(eintrag.bestand)`
  nach allen Feed-Prüfungen. Test über den echten Server (`w71-wirkungsraum-anfrage.test.js`: server.mjs als Kindprozess,
  GET `/api/bestand` und Feed-Abruf; freigegebener Raum Nachtdienst, nicht freigegebener Raum mit gleicher Betriebs-id und
  gespeichertem Wert Frühdienst, jeweils Tag für Tag gleich der Rechnung der Oberfläche).
- **NIEDRIG, behoben:** `wirkungsRaumMerken` ohne Kontext setzt nichts mehr (kein `enterWith`; F9).
- **NIEDRIG, behoben:** zusätzlich zum Quelltexttest F8 der echte Anfrageweg (oben).
- **NIEDRIG, behoben:** Pin `z10-nachweis` prüft auch, dass die Zeile im Block `NICHT_BOOLESCHE_SCHALTER` steht, dass
  `schalter.mjs` kein `process.env[…]` enthält und dass die Liste im Server-Code nur deklariert, nie verwendet wird.
- **Offen zu P6 (nur dokumentiert; behoben, siehe unten):** Der Planer-Worker (`server/lib/planer-rechenworker.mjs`, gestartet von
  `planer-rechenpool.mjs` als eigener Faden mit leerer Umgebung) lädt `schichtmodell-wirkung.mjs` nicht und rechnet immer wie
  AUS. Folge bei freigegebener Planwirkung: Planvorschläge und „Verbessern“ gehen von der Betriebsfolge aus, nicht von den
  Schichtmodellen der freigegebenen Betriebe; Vorschlag und angezeigter Plan können auseinanderlaufen. Vor dem Einschalten
  zu klären (Stichtag je Betrieb an den Faden übergeben, ohne Umgebung).

## Planer-Faden und P6 (7) [S]

- **Planwirkung im Planer-Faden:** Der Hauptprozess ermittelt den wirksamen Zustand je Betrieb unter dem Raum der Anfrage
  (`planer-auftrag.mjs` `planwirkungFuerFaden`: `{ an, raum, betrieb, stichtag }`; Stichtag aus `wirkungsbeginnServer`, also Raum
  **und** Betrieb freigegeben und festgeschrieben; passt der Raum der Anfrage nicht zum Auftrag: gesperrt) und gibt ihn **als
  Daten** mit (`planer-rechenpool.mjs` `planwirkungForm`, Teil des Fingerprints; falsche Form: `planer-auftrag-ungueltig`). Der
  Faden liest keinen Schalter und lädt weder `schalter.mjs` noch `schichtmodell-wirkung.mjs`; er rechnet mit
  `mitPlanwirkung` (`fachpruefung.mjs`): wirksam nur bei `an`, Monatserstem und genau diesem Betrieb, sonst wie AUS; danach
  der vorige Zustand. `UMGEBUNG_ERLAUBT` unverändert. Tests `w71-planer-wirkung.test.js` (P1–P6: Zustand, Rahmen,
  Vorschlag freigegeben/nicht freigegeben gegen den Hauptprozess und `planDienst`, echter Faden, `auftragStarten`).
- **(7) P2-30 Variante B, Lage-Art für Teilrollen:** `schichtfolgeServer` trägt an Tagen ohne Modell `{ l: "k" }`, bei
  Klärung `{ l: "u" }` (nie Modell, Zuordnung oder Grund); die Planrechnung bleibt (kein Dienst an diesen Tagen). Der
  Ersatzvorschlag (`einsatz.mjs`) wertet diese Tage für Teilrollen wie für volle Rollen neutral (gleicher Grund, gleiche
  Punkte); „offen“ (außerhalb des Fensters) ebenso neutral („Schichtmodell an diesem Tag nicht bekannt“) statt „in der
  Dienstphase“ (+8). Falsche Formen verwerfen die ganze Angabe (fail-closed). Tests `w71-p6-lage-teilrollen.test.js` (L1–L4).

