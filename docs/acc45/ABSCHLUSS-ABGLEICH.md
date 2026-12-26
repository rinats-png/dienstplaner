# Abgleich der Abschlussentscheidung vom 03.12.2026 mit dem Code (Lückenliste)

Grundlage ist `docs/acc45/ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md`, Abschnitte 1 bis 9 (A-1 bis A-9).

**Nachgeführt am 05.12.2026 (W200)** gegen den Code-Stand acc45 `c2f6508e`. Die erste Fassung stammt von W8 und bezog sich auf Stand `c5803e6d` (03.12.2026). Jede Zeile wurde am heutigen Code nachgelesen; Belege stehen als Datei:Zeile. Zeilen, deren Status sich seit dem 03.12. geändert hat, tragen den Zusatz **(neu)**.

**Nachgezogen am 07.12.2026 (DOKU-NACHZUG)** gegen acc45 `e376943c`: nur überholte Zeilen, mit Commit oder Entscheidung als Beleg. Die übrigen Zeilen und die älteren Datei:Zeile-Angaben sind nicht neu geprüft.

Status:
- **umgesetzt**
- **umgesetzt (dunkel)**: gebaut, aber Schalter aus bzw. globaler Notaus
- **teilweise**
- **fehlt**

„Was fehlt“ nennt nur, was zur Entscheidung noch fehlt. „Einschalten“ ist kein Fehlen im Code. Es bleibt eine Betreiberentscheidung bzw. Abnahme.

## Überblick

| Abschnitt | umgesetzt (davon dunkel) | teilweise | fehlt | Wichtigste Lücke | Stand 03.12. (u/t/f) |
|---|---|---|---|---|---|
| A-1 Kontowiederherstellung | 6 (1) | 0 | 0 | Nachweisdokument E7-1; Oberfläche für Benennen, Bestätigen, Widersprechen (E7-W) | 5/1/0 |
| A-2 Wachbuch-Nachträge | 4 | 0 | 0 | – | 2/1/1 |
| A-3 Schichtmodelle (ohne P2-Tabelle) | 13 (7) | 1 | 0 | Datenrettung: Freigabe durch Betreiber statt Leitung (zu bestätigen); Restkanal am Fensterrand (Prüfung durch DSB vor AN) | 4/4/6 |
| A-4 P18 | 3 (1) | 2 | 0 | Mitteilung an Personen nur mit freien Tagen; Freigabe des Mitwirkungshinweises | 2/2/1 |
| A-5 Lohnexport | 12 (8) | 0 | 0 | Alles gebaut. Offen sind nur das Einschalten und die Rechtsprüfung AUFB-LOHN-01 | 1/7/4 |
| A-6 Arbeitnehmervertretungen | 2 | 5 | 0 | Aggregierte Standardsicht in der Oberfläche; Lesesicht der Planungsvorgaben | 1/5/1 |
| A-7 Arbeitszeitrecht | 3 | 6 | 0 | Sperre zur Tarifbindung (R-6); Antworten der Rechtsprüfung; ungeplante lange Einsätze | 2/5/2 |
| A-8 Aufbewahrung | 6 | 9 | 0 | Löschwirkung des Regelregisters; Fristen bestätigen (Übergaben, Lohn) | 4/8/3 |
| A-9 Kontaktformular | 3 | 0 | 0 | – | 2/1/0 |

### Sofort wirksame Widersprüche vom 03.12.: alle erledigt

1. **A-5, Website: erledigt.** Die Aussagen „Lohnprogramm“, „ein Klick zur Lohnbuchhaltung“ und „Schnittstellen“ stehen nicht mehr in der Quelle. Heute steht dort:
   - `website/build.py:1094-1098`: „CSV im DATEV-nahen Format … Den Import in Ihre Lohnsoftware prüfen wir mit dem Pilotbetrieb“;
   - `:1768-1773` (FAQ): „kein amtliches DATEV-Importformat“.

   Die Auslieferung der Website ist Sache des Betreibers.
2. **A-5/A-8, Aufbewahrung: erledigt.** Lohnunterlagen sind eine eigene Klasse und laufen nicht mehr mit der Plandatenfrist ab (`server/lib/aufbewahrung.mjs:46-55`, `:99-135`, `:436-456`).
   - Die Regel `AUFB-LOHN-01` (`:103`) ist `vorlaeufig`. Bis zur Bestätigung liefert `lohnStichtag` den Wert `null` (`:130-135`). Freeze-Schlüssel und Revisionszeilen von Lohnmonaten bleiben also erhalten, gelöscht wird nichts.
   - Exportnachweis und Prüfsummen werden nie gelöscht (`:54-55`).
   - Rest: Die Aufzählung der Regel `plandaten` in `server/lib/loeschregeln.mjs:38` nannte noch „eingefrorenes Ist und Lohnzeilen“. Das ist in W200 berichtigt (siehe A-8).
3. **A-3, Planwirkung: erledigt.** Es gibt eine Erlaubnisliste je Betrieb, `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE` (`server/lib/schalter.mjs:274-308`), fail-closed: Ohne Eintrag wirkt in keinem Betrieb etwas. „01.02.2027 nur Prüfbetrieb A“ ist damit einstellbar.
4. **A-4, P18: erledigt (dunkel).** Die Aktivierung je Betrieb mit strukturiertem Mitbestimmungsnachweis ist gebaut (`server/lib/entwurfsmodell-aktivierung.mjs:1-24`). Der globale Notaus `ENTWURFSMODELL_AN = false` (`server/lib/entwurfsmodell.mjs:29`) bleibt.

Ebenfalls erledigt ist `src/ansichten/lohnausgabe.jsx`. Der Satz „sie lassen sich je Betrieb anpassen“ erscheint nur noch mit dem Lohnarten-Editor (`:114`, `lohnSchalter("lohnartenEditor")`). Die DATEV-Aussage „zwei Formate … Kopfsatz“ ist aus der Oberfläche entfernt (`:111`). Ein entsprechender Code-Kommentar steht noch in `src/lib/fachlogik.js:3591-3592`; er ist nicht sichtbar.

## A-1 Kontowiederherstellung (E-7)

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| G-1 3 Eröffnungen je Zugang/Stunde, steigend bis 24 h, auch erfolgreiche, fail-closed | umgesetzt | `server/lib/schutz.mjs:519-524`; `server/lib/kontowiederherstellung-zugang.mjs:277`, `:334` | – |
| G-2 3 je Herkunft/Stunde | umgesetzt | `schutz.mjs:524`; `kontowiederherstellung-zugang.mjs:334`, `:414`, `:471` | Pilot-Anpassung nicht vorbereitet. Gefordert ist sie nur bei nachgewiesenen Fehlsperren. |
| G-3 ohne bestätigten Weg nur persönliche Prüfung oder Rückruf, serverseitig | umgesetzt | `server/lib/kontowiederherstellung.mjs:375-389`, `:460-465` | – |
| E7-1 Restore macht widerrufene Faktoren/Codes nie wieder gültig | umgesetzt (technisch) | `server/lib/kontowiderrufbuch.mjs:1-34`; `server/lib/verlustbuch.mjs:11-18` | Nachweisdokument „6 Schritte auf isolierter Kopie“. Bisher gibt es nur die Betreiberaufgabe (`docs/acc45/BETREIBERAUFGABEN.md:278`). |
| E7-W Verfahren bei nur einer freigabeberechtigten Leitung | **umgesetzt (dunkel) (neu)** | `server/lib/kontowiederherstellung-vertretung.mjs:1-60`: Benennung, verifizierter Rückruf, Gegenzeichnung, 72 h, Widerspruch. `server/funktionen/vertretung.mjs`; Schalter `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG` (`schalter.mjs:487-499`, aus); Liste der Benennungen `POST /api/vertretung/liste` (`197336be`); Zuordnung über Raum und Betriebskennung (W246, `e7f1ea63`) | Oberfläche für Benennen, Bestätigen und Widersprechen (`docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md:134-135`) |
| E7-A Schalter `CENTRIC_KONTOWIEDERHERSTELLUNG` | umgesetzt | `kontowiederherstellung-zugang.mjs:58-66`; `server/funktionen/einrichten.mjs:409` | – |

Hinweis: `server/lib/kontowiederherstellung-zugang.mjs` gilt für `grep` als Binärdatei; dort mit `grep -a` suchen.

## A-2 Wachbuch-Nachträge

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Beschäftigte bis 7 Kalendertage | **umgesetzt (neu)** | `server/lib/modul-wachbuch.mjs:119-130` (`WACHBUCH_NACHTRAG_FRIST_TAGE = 7`, fest, ohne Schalter), `:140-153`; `server/lib/modul-wachbuchweg.mjs:30-33`, `:131` | – (der frühere Schalter `CENTRIC_WACHBUCH_NACHTRAG_ALT` ist entfallen) |
| Ältere Nachträge nur Leitung mit Pflichtbegründung | **umgesetzt (neu)** | `modul-wachbuch.mjs:124-126` (Begründung 20–500 Zeichen, nur `leitung`), `:154-159`; `modul-wachbuchweg.mjs:62`, `:131`, `:136`, `:163` | – |
| Keine Nachträge zu Nachträgen | umgesetzt | `modul-wachbuch.mjs:83` | – |
| Keine Rückdatierung, Ursprung unverändert, Zeit und Autor vom Server | umgesetzt | `modul-wachbuch.mjs:84`, `:146`; `modul-wachbuchweg.mjs:121-123`, `:159` | – |

## A-3 Schichtmodelle und Wirkungsstichtage (präzisiert E-9)

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Stichtag je Betrieb | **umgesetzt (dunkel) (neu)** | `server/lib/schalter.mjs:274-308` (`CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE`, `<raum>/<betrieb>=JJJJ-MM-01`, fail-closed); `server/lib/schichtmodell-sperre.mjs:36-40`, `:83-94`, `:107-130` | – |
| frühestens 01.01.2027 | umgesetzt | `schalter.mjs:257-261`, `:297` | – |
| nur Monatserster eines nicht abgeschlossenen, nicht freigegebenen Monats | umgesetzt | `schalter.mjs:261`, `:297`; `server/lib/fachpruefung.mjs:274-306` | – |
| nichts rückwirkend | umgesetzt | `server/lib/schichtzuordnung.mjs:203-219` | – |
| Vorprüfung je Betrieb | **umgesetzt (neu)** | `schichtmodell-sperre.mjs:42-43`, `:157`, `:202`; `server/funktionen/einrichten.mjs:511-524` (`/einrichten/wirkungsvorpruefung`) | – |
| Stichtag dokumentiert (wer, wann, Grundlage) | **umgesetzt (neu)** | `schichtmodell-sperre.mjs:29-34`, `:54-67` (`schichtmodellWirkungNachweis`), `:130`, `:197`; `einrichten.mjs:507` | – |
| 01.02.2027 nur Prüfbetrieb A | **umgesetzt (dunkel) (neu)** | `schalter.mjs:278-285` (Erlaubnisliste, ohne Eintrag kein Betrieb); `schichtmodell-sperre.mjs:36-40` | Nur der Betreiber-Eintrag für Betrieb A beim Einschalten |
| Versionierte Fassungen mit Gültigkeitsbeginn, Historie bleibt | **umgesetzt (dunkel) (neu)** | Server: `server/lib/schichtmodell-kern.mjs:147-160` (`schichtmodellFassungen`); `schichtzuordnung.mjs:289-320`, `:377-380`; Oberfläche `FassungenPflege` hinter `CENTRIC_SCHICHTMODELL_PFLEGE` (W202, `2b63ebaa`) | – |
| Restore erhält geschützte Zuordnungen | **umgesetzt (dunkel) (neu)** | `schichtzuordnung.mjs:655-700`, `:793`; `server/funktionen/daten.mjs:5535-5558` (409 statt stiller Änderung) | – |
| Außergewöhnliche Datenrettung über dokumentierten Weg | **teilweise (neu)** | `einrichten.mjs:530-555` (`/einrichten/datenrettung`: frischer zweiter Faktor, Grund 20–300 Zeichen, Protokoll); `server/lib/sicherungen.mjs:77-109` (eine Stunde, einmalig); Antrag aus dem Betrieb `daten.mjs:4370-4400` | Freigegeben wird durch Betreiber bzw. Verwalter, nicht durch die Leitung (Wortlaut „Leitung, Grund, Protokoll“). Zu bestätigen. |
| Selbstauskunft mit Zuordnungen und Modelldefinitionen | umgesetzt | `server/lib/auskunft.mjs:143-168`, `:318`; Fassungen der eigenen Modelle `auskunft.mjs:340` (W209, N-10, `bc909cdf`, nur bei Pflege oder Planwirkung) | – |
| Keine Offenlegung unveröffentlichter Entwürfe | **umgesetzt (dunkel) (neu)** | `server/lib/schichtfolge-teilrollen.mjs:61-65`, `:77`, `:89` (`istEntwurfstag`; Commit `3806dac5`) | – |
| Keine Offenlegung fremder Modellzuordnungen | umgesetzt (W201, P2-29 B, nur bei Planwirkung) | `schichtfolge-teilrollen.mjs` `schichtfolgeFuerSicht` (alle Personen der Sicht, kein `null` als Zuordnungsmarke), `aenderungAusserhalbFenster` + `daten.mjs` (403 `AUSSERHALB_SICHTFENSTER`); Test `w201-p2-29-teilrollen` | Restkanal: Regeln über mehrere Tage am Fensterrand rechnen weiter mit dem wahren Plan (Ruhezeit am ersten Fenstertag −60 gegen −61 und am letzten +90 gegen +91, Ausgleichszeiträume über den Rand); vor AN mit dem Datenschutzbeauftragten (offen). Die Schreibsperre außerhalb des Fensters ist bestätigt (N-06, `ENTSCHEIDUNG-BETREIBER-2026-12-06.md`) |
| Unklare Zuordnung → neutraler Klärungsfall | **umgesetzt (dunkel) (neu)** | `server/lib/engine/einsatz.mjs:432-438`; `schichtfolge-teilrollen.mjs:92-94` (Lage-Art `k`/`u`; Commit `c21af0e8`) | – |

| P2 | Status | Beleg | Was fehlt |
|---|---|---|---|
| P2-24 (a) Pflege hinter Schalter | umgesetzt | `schalter.mjs:201-213`; `src/lib/schichtmodell-schalter.js` | – |
| P2-24 (b) Versionierung | **umgesetzt, dunkel (W202)** | `schichtmodell-kern.mjs:147-160`; `schichtzuordnung.mjs:289-320`; Oberfläche `src/ansichten/schichtmodelle.jsx` `FassungenPflege` hinter `CENTRIC_SCHICHTMODELL_PFLEGE`; `pruefungen/w202-fassungen-ui.test.js`; Selbstauskunft mit Fassungen (W209, `bc909cdf`) | – |
| P2-25 Selbstauskunft | umgesetzt | `auskunft.mjs:143-168` | – |
| P2-26 Wiederherstellen | **umgesetzt (dunkel) (neu)** | `schichtzuordnung.mjs:655-700`; `daten.mjs:5535-5558`; `einrichten.mjs:530-555` | – |
| P2-27 Stichtag | **umgesetzt, je Betrieb (neu)** | `schalter.mjs:240-308`; `schichtmodell-sperre.mjs:83-130` | – |
| P2-28 Teilzeit/Urlaubskonto | umgesetzt | `fachpruefung.mjs:342-394`; `src/lib/fachlogik.js:1903` | – |
| P2-29 „eigene Zuordnung“ an Teilrollen | umgesetzt (W201, B) | `schichtfolge-teilrollen.mjs`, `daten.mjs`; Test `w201-p2-29-teilrollen` | Restkanal am Fensterrand (oben); DSB vor AN (Schreibsperre bestätigt, N-06) |
| P2-30 Ersatzvorschlag Teilrollen | **umgesetzt (dunkel) (neu)** | `schichtfolge-teilrollen.mjs:92-94`; `einsatz.mjs:432-438` | – |
| P2-31 Entwurfstage | **umgesetzt (dunkel) (neu)** | `schichtfolge-teilrollen.mjs:61-65`, `:89` | – |

P2-29 bis P2-31 wirken nur bei eingeschalteter Planwirkung, müssen aber vor dem Einschalten gebaut sein. Hinweis: `docs/acc45/W71-TEILWEISE.md:20` führt P6 (4) noch als offen; es ist mit W83 (`63904618`) gebaut.

**W201 (05.12.2026):** P2-30 B und P2-31 B waren seit W71 gebaut (Statuszeilen hier nachgezogen). P2-29 B ist jetzt gebaut,
ohne eigenen Schalter, weil alles nur bei `CENTRIC_SCHICHTMODELL_WIRKUNG` (live aus) wirkt. Bei AUS ist für Beschäftigte
nichts anders.
- `schichtfolgeServer` nennt alle Personen der Sicht mit Schichtfolge, an jedem Tag mit ihrem Dienst.
- `null` steht nur noch beim Entwurfstag (Beschäftigte) und beim Tag außerhalb der BR-Geltung, nie als Zuordnungsmarke.
- Außerhalb des Sichtfensters (heute −60 … +90 Tage) weist der Server Änderungen der Schichtverantwortung einheitlich ab
  (403 `AUSSERHALB_SICHTFENSTER`). Das geschieht vor jeder Schutzrechnung und unabhängig von Person und Zuordnung.
- Folge bei AN: Die Schichtverantwortung plant nur noch im Fenster, und Teilrollen sehen außerhalb des Fensters für niemanden
  einen Dienst (ENTSCHEIDUNGSLISTE P2-29, B).
- Restkanal: Regeln über mehrere Tage am Fensterrand rechnen weiter mit dem wahren Plan außerhalb des Fensters, weil die
  Schutzregel nicht abgeschwächt wird. Betroffen sind:
  - die Ruhezeit am ersten Fenstertag (heute −60 gegen den Dienst an −61);
  - die Ruhezeit am letzten Fenstertag (+90 gegen +91);
  - Ausgleichszeiträume über Wochen, die über den Fensterrand reichen.
  Die Antwort (200 oder 403 der Schutzregel) verrät dann, ob am Tag außerhalb ein kollidierender Dienst liegt. Das gilt nur
  für Personen und Bereiche, die die Rolle schreiben darf. Vor AN mit dem Datenschutzbeauftragten klären (offen).
- Vermerk: Die Schreibsperre der Schichtverantwortung außerhalb des Fensters bei AN ist eine Folgerung aus B, nicht der Wortlaut von B; der Betreiber hat sie am 06.12.2026 bestätigt (N-06). Der DSB-Punkt vor AN (Restkanal) bleibt offen.

## A-4 P18 Entwurfsmodell und Planfreigabe

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Erste Veröffentlichung benachrichtigt alle Betroffenen | teilweise | `server/lib/plan-mitteilungen.mjs:7-8`, `:85` („erste Version: nur Eingeplante“) | Wer nur freie Tage hat, bekommt nichts. Zu klären, ob „alle Betroffenen“ diese Personen einschließt. |
| Keine Benachrichtigung bei unverändertem Plan, kein Mehrfachversand | umgesetzt | `plan-mitteilungen.mjs:15-16`, `:74`, `:91-92`; `server/lib/plan-veroeffentlichen.mjs:176-180` | – |
| Bereichssicht, nur mit Freigaberecht veröffentlichen | umgesetzt | `plan-veroeffentlichen.mjs:28`, `:73-77`, `:213-217` | – |
| KI-/Algorithmus-Kennzeichnung nur bei Mitwirkung | teilweise (Lücke kleiner) | Vermerk gebaut: `plan-veroeffentlichen.mjs:57`, `:150-153`, `:182`. An den Vermerk gebunden: `plan-mitteilungen.mjs:105-106`. `MITWIRKUNG_HINWEIS_AUSGEBEN = false` (`:26-28`) | Freigabe der Ausgabe nach der Rechtsprüfung (`docs/acc45/P18-KI-KENNZEICHNUNG-RECHTSPRUEFUNG.md`) |
| Aktivierung je Betrieb mit dokumentierter Mitbestimmung (keine bloße Checkbox) | **umgesetzt (dunkel) (neu)** | `server/lib/entwurfsmodell-aktivierung.mjs:1-24`: Vertretungsart BR/PR/MAV/keine, Vereinbarungen mit Datum, Rechtsgrundlage, Verlauf, Rückweg 14 Tage. Außerdem `:131`, `:156-162`; `entwurfsmodell.mjs:71-79`; Wege `daten.mjs:4905`, `:4914` | Globaler Notaus `ENTWURFSMODELL_AN = false` (`entwurfsmodell.mjs:29`) |

## A-5 Lohnexport

Alle `CENTRIC_LOHN_*`-Schalter und `CENTRIC_LOHNARTEN_EDITOR` stehen aus (`server/lib/schalter.mjs:386-454`). „Dunkel“ heißt hier: Es ist gebaut, das Einschalten ist eine Abnahmefrage.

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Lohnarten und Zuschlagsgrundlagen je Betrieb konfigurierbar | **umgesetzt (dunkel) (neu)** | `server/lib/lohnarten.mjs:1-27`, `:47`, `:97`; `POST /api/lohnarten` (`daten.mjs:3644-3659`, 404 ohne Schalter); `src/komponenten/lohnvorbereitung.jsx:23`, `:84`, `:139` | Einschalten (`CENTRIC_LOHNARTEN_EDITOR`, `CENTRIC_LOHN_ZUSCHLAGSBASIS`) |
| Lohnart 1200 als Kontostand oder Monatszuwachs | **umgesetzt (dunkel) (neu)** | `lohnarten.mjs:41`, `:142`; `server/lib/isteinfrieren.mjs:475-484`, `:871-872`, `:908`, `:924` (Wahl eingefroren); `daten.mjs:3849`; `src/lib/fachlogik.js:3540` | Einschalten (`CENTRIC_LOHN_MEHRARBEIT_WAHL`). Ohne Schalter gilt der Kontostand. |
| Zuschläge nach Anwesenheit, Arbeitszeit oder belegter Tarifgrundlage | **umgesetzt (dunkel) (neu)** | `server/lib/zuschlagsbasis.mjs:1-23`, `:30`, `:82`, `:92`, `:124`; `isteinfrieren.mjs:321-346` | Einschalten. Die Pausenlage ist eine Annahme (`PAUSE_ANNAHME`). `ZUSCHLAGSBASIS_HINWEIS` „vorläufig“ (`monatsabschluss.mjs:103`). |
| Quellen, Gültigkeit, Änderungen nachvollziehbar | **umgesetzt (dunkel) (neu)** | `lohnarten.mjs:8-17` (Quelle Pflicht, gültig ab/bis, Verlauf vom Server); `server/lib/zuschlagsregeln.mjs:1-14`, `:67`, `:97` (W71 S6) | Einschalten. Ohne Schalter ändert der allgemeine Schreibweg die Zuschlagsregeln weiter, aber ohne Verlauf. |
| Keine erfundenen DATEV- oder Gesetzesvorgaben | **umgesetzt (neu)** | `src/ansichten/lohnausgabe.jsx:111-114`; `lohnarten.mjs:32`; `server/lib/lohnrechnung.mjs:91` | Rest: Code-Kommentar `src/lib/fachlogik.js:3591-3592`, nicht sichtbar |
| Differenz ±, Storno/Neubuchung, bestätigte Fassung bleibt, Korrekturfassungen | **umgesetzt (dunkel) (neu)** | `monatsabschluss.mjs:207-209`, `:1039-1069`, `:1086-1087`, `:1114-1118` | Einschalten (`CENTRIC_LOHN_STORNO`) bzw. Standard je Betrieb (`CENTRIC_LOHN_FREIGABE_STANDARD_AB`) |
| Veraltete Folgemonate kennzeichnen | **umgesetzt (dunkel) (neu)** | `monatsabschluss.mjs:665-735` (`folgemonateKennzeichnen`, `veralteteFolgemonate`), `:1517-1518`; `src/ansichten/monatsabschluss.jsx:72-73` | Einschalten. Übersicht seit W205 in jedem Monat (`src/komponenten/veraltete-folgemonate.jsx`, `pruefungen/w205-folgemonate-hi1.test.js`). |
| Zweite Freigabe als Standard; Ausnahmeweg für gesetzliche Berichtigung | **umgesetzt (dunkel) (neu)** | `monatsabschluss.mjs:594-621` (Ausnahmeweg nur bei Anlass „gesetzlich“, mit Begründungspflicht), `:802-812`, `:901-921`; `server/lib/lohnfreigabe-person.mjs` | Einschalten (`CENTRIC_LOHN_ZWEITE_FREIGABE`, `CENTRIC_LOHN_AUSNAHME_GESETZLICH`, `CENTRIC_LOHN_FREIGABE_PERSON`) |
| Nicht reproduzierbare Zeilen → dokumentierte Klärung | **umgesetzt (dunkel) (neu)** | `monatsabschluss.mjs:1521-1580` (öffnen, vermerken, schließen; Status, Ergebnis, Verlauf); `daten.mjs:3767` | Einschalten (`CENTRIC_LOHN_KLAERUNG`) |
| Kompatibilität erst nach echtem Import bewerben | **umgesetzt (neu)** | `website/build.py:1094-1098`, `:1768-1773` | – (es bleibt nur „DATEV-nah“; Auslieferung durch den Betreiber) |
| Lohnunterlagen getrennt aufbewahren | **umgesetzt (neu)**, Frist rechtlich offen | `aufbewahrung.mjs:46-55`, `:99-135`, `:390-405`, `:436-456`; Feld der Frist `src/ansichten/datenschutz.jsx:53` | Rechtsprüfung und Bestätigung von `AUFB-LOHN-01`. Bis dahin wird nichts gelöscht. Grenzen: siehe A-8. |
| CENTRIC bleibt Lohnvorbereitung | **umgesetzt (neu)** | `lohnausgabe.jsx:19-22`; `build.py:1094`, `:1769` | – |

## A-6 Arbeitnehmervertretungen

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Leserechte bleiben | umgesetzt | `server/lib/rechte.mjs:85`; `src/lib/rollen.js:105`; `RECHTEMATRIX.md` | – |
| Standard aggregiert; Mindestgruppe 5, technisch, je Betrieb erhöhbar | teilweise (Eingabefeld W200) | `server/lib/kleingruppe.mjs:15`, `:25`, Schreibprüfung W75, `kleingruppeEingabe` (W200); Feld `MindestgruppeFeld` im Regelwerk (`src/ansichten/regelwerk.jsx`); Antwortkennzeichen `sichtStandard` hinter `CENTRIC_VERTRETUNG_AGGREGIERT` (aus; W211, N-09 a, `743ad793`) | Die Oberfläche wertet das Kennzeichen noch nicht aus. Operative Einzelinformationen bleiben nach den eingeräumten Rechten, ohne pauschale Aggregation (N-09 a). |
| Schutz vor kombinierten Rückschlüssen | teilweise | `server/lib/br-auswertung.mjs`; Bestätigungszähler erst für abschließende Monate, Komplementärunterdrückung (`sicht.mjs`, W211, `47b08a2b`); Prüfung `docs/acc45/N09-RUECKSCHLUSS.md` | Restrisiko Altbestand ohne `zeit` (`N09-RUECKSCHLUSS.md`). Ein Abfragebudget ist nach N-09 b nicht vorgesehen. |
| Datensparsame Lesesicht der Planungsvorgaben | teilweise | `server/lib/vorgaben.mjs:77` (`VORGABEN_BETRIEBSRAT_LESEN = false`), `:240` | Freischalten |
| Protokollierung ohne Ergebniswerte | teilweise | `daten.mjs:2554` (nur Schreiben der KI-Steuerung) | N-09 c: keine personenbezogenen fachlichen Leseprotokolle. Die Auslegung des BR-Leseprotokolls steht im Paket `A-AUSLEGUNG` weiter auf BLOCKED. |
| `CENTRIC_KI_BR_PAUSE` aus; Weg „Pausierung bei der Leitung verlangen“ | umgesetzt | `schalter.mjs:57-63`; `server/lib/ki-steuerung.mjs:39`, `:66-67` | Mail/Push an die Leitung |
| BR, Personalrat und MAV unterscheiden | **teilweise (W203: Rollenname folgt der Vertretung)** | `server/lib/entwurfsmodell-aktivierung.mjs:36` (`VERTRETUNGEN`); `src/lib/rollen.js` `rollenName`/`vertretungsBezeichnung` (W203); Abgleich `docs/acc45/A6-VERTRETUNG-ABGLEICH.md`; Karte „Art der Vertretung“ hinter `CENTRIC_VERTRETUNG_ART` (aus; W214, `aee96cd9`) | Feste Texte „Betriebsrat“ in gepinnten Dateien, Handbuch/Tour (Textentscheidung), Normzitate je Art (externe Prüfung, N-09 d) |

## A-7 Arbeitszeitrecht

Nachgezogen am 07.12.2026 für die Zeilen mit W205, W206 und W209.

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Konfigurierbare Regelarchitektur | teilweise | `server/lib/vorgaben.mjs`; `src/tarifwerke.js`; `server/lib/regelwerk.mjs:283` („noch kein Datenmodell“) | Datenmodell für gesetzliche Ausnahmen |
| 11 h Standard; Ausnahmen nur mit prüfbarer Grundlage | teilweise | `server/lib/bestaetigungen.mjs:72` (über 10 h nur Hinweis); `rechte.mjs:1426-1434` | Grundlage für Dienste über 10 h; Nachweis für `jugendschutz.mehrschichtig` |
| Ausgleich je Person nachvollziehen, Verstöße melden | teilweise | `src/lib/fachlogik.js:713`, `:719`, `:733` | W203: `ausgleichListe` zeigt je Person „überschritten“, „nicht bewertbar“ (mit Grund, nie „eingehalten“) und „eingehalten“. Die Prüfung zeigt alle Überschreitungen statt der ersten zwölf (`pruefungen/w203-ausgleich-liste.test.js`). Offen bleiben: der Ausgleich verkürzter Ruhezeiten mit Frist (R-2 bis R-4, Rechtsfrage), eine Obergrenze für `ausgleichWochen` und eine aktive Meldung. |
| Bereitschaft, Rufbereitschaft, Inanspruchnahme getrennt | umgesetzt | `server/lib/modul-bereitschaftsdienst.mjs` | Wirkung der Rufbereitschaft auf die Ruhezeit offen (R-7) |
| Arbeitszeitbewertung und Vergütung getrennt | umgesetzt (Modul) | `modul-bereitschaftsdienst.mjs` | Allgemeine Trennung in `lohnrechnung.mjs` nicht eigens geprüft |
| Keine Übertragung auf Nicht-Tarifgebundene | teilweise (Datenfeld, W206) | `server/lib/tarifbindung.mjs` (keine Prüfung liest das Feld). `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG` betrifft den Preistarif, nicht die Tarifbindung. | Sperre bzw. Übernahme (R-6). Das Merkmal `einstellungen.tarifbindung` mit Beleg ist gebaut, ohne Wirkung und ohne Oberfläche (`server/lib/tarifbindung.mjs`, `defba733`). |
| Jugend- und Mutterschutz nicht per Einstellung umgehbar | teilweise | `rechte.mjs` `jugendschutzZusammen` (nur `org.edit`) | Nachweis. Das Recht liegt seit W209 nur bei der Leitung, mit Protokoll (N-08 b, `ee1eb30a`). |
| Lange Einsätze (24 h) dokumentierbar | teilweise | `server/lib/zeiterfassung.mjs:48-50` | Ungeplante lange Einsätze erfassen (N-08 c; Paket `N08C-EINSAETZE` BLOCKED) |
| R-1 bis R-10 an Fällen vorbereiten | **umgesetzt (W203)** | `pruefungen/w203-arbeitszeit-r-faelle.test.js`; `docs/acc45/A7-R-FAELLE.md` | Antworten der Rechtsprüfung (je Frage `it.todo`). JArbSchG § 13 ist als Hinweis gebaut, dunkel (`CENTRIC_JARBSCHG13_HINWEIS`, W205, `fe08ae13`). |

## A-8 Aufbewahrung und Datenschutz (FN-32)

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| FN-32 Modulprotokolle 24 Monate ab Erfassung | teilweise | `server/lib/branchenmodule.mjs:792` („vorlaeufig“), `:808`, `:815` (`BEWACHV_FRISTTYPEN_BERECHENBAR = []`) | Regel bestätigen; Wachbuch/BewachV |
| Nicht personenbezogene Nachweise: Nutzungsdauer + 24 Monate, je Eintragsart | teilweise (nur Modell, W206) | `branchenmodule.mjs:813`; `server/lib/eintragsfristen.mjs` (AUFB-EINTRAGSART-01, vorläufig; `f1a4de93`) | Bestätigung der Regel und Anbindung an einen Löschlauf; kein Lauf liest das Modell |
| Gesetzliche Pflichten geschützt | **teilweise (weitgehend) (neu)** | `aufbewahrung.mjs:97` (Untergrenze 24 Monate), `:99-135` (Lohnunterlagen zurückgehalten) | Bestätigte Lohnfrist; steuerrelevante Unterlagen außer Lohn liegen beim Betreiber (Rechnungen) |
| Automatische endgültige Löschung erst nach Bestätigung | **teilweise (besser) (neu)** | `server/lib/loeschregeln.mjs:1-22` (S-8: Was vorläufig ist, löscht nichts, auch im Modus „an“), `:51-90`; `server/lib/datenschutzlauf.mjs:159-183`; `CENTRIC_LOESCHWEG_KONTROLLIERT` | W205: Lesemodell `regelRegister` (Regel-ID, Status, wer, wann) als Feld `regelRegister` im Vermerk des Datenschutzlaufs. Der Status bleibt die Code-Konstante. (`pruefungen/w205-regelregister.test.js`). W210/W215: geschützter Schreibweg und Betreiberkarte, dunkel und ohne Löschwirkung; vor einer Wirkung fehlt der Anker außerhalb der Ablage (Abschnitte „N-07“ unten). |
| Jeder Löschlauf mit Nachweis ohne Personendaten | teilweise (besser, W200) | `datenschutzlauf.mjs` Vermerk `regelnStand` (je Regel Name, Regel-ID, Status am Lauftag), `regelnVorlaeufig`, `zurueckgehalten` (auch Übergaben); Protokollzeile in `server.mjs` nennt die vorläufigen Regeln; `server/lib/loeschbuch.mjs:31-34`; `server/lib/loeschlauf.mjs:193` (Betriebsprotokoll auf 200 gekappt) | Fristwerte je gelöschter Art im Nachweis |
| Manuelle Archiventfernung gesperrt (E-2) | umgesetzt | `branchenmodule.mjs`; `server/lib/modul-bereichsplan.mjs` | – |
| Übergaben eigene Aufbewahrungsregel | **umgesetzt, vorläufig (W200)** | `aufbewahrung.mjs` `UEBERGABEN_AUFBEWAHRUNG` (AUFB-UEBERGABE-01), `uebergabenFaellig`, Vorschau `uebergabenZurueckgehalten`; `loeschregeln.mjs` Regel `uebergaben`; `pruefungen/w200-abschluss-luecken.test.js` | N-07 b hat die Plandatenfrist ab Eintragsdatum als vorläufige Grundlage bestätigt (`ENTSCHEIDUNG-BETREIBER-2026-12-06.md`). Keine Löschwirkung vor fachlicher und rechtlicher Prüfung; bis dahin wird gezählt und berichtet. |
| Lohnunterlagen getrennt | **umgesetzt (neu)**, Frist offen | siehe A-5. W200: Die Aufzählung `plandaten` in `loeschregeln.mjs` nennt keine Lohnzeilen mehr. | Rechtsprüfung `AUFB-LOHN-01`. Grenzen: Der Freeze abgeschlossener Monate **ohne** Export geht mit der Plandatenfrist. Der Name (`nm`) im Freeze wird auch in Lohnmonaten anonymisiert (`aufbewahrung.mjs:733-743`). |
| Gesundheitsdaten nur mit Grundlage | teilweise | `server/lib/krankmeldung.mjs` | Nachweis der Rechtsgrundlage (offen). Seit W205 erscheint bei Diagnosebegriffen oder ICD-Codes in `notiz` ein Hinweis, keine Sperre (`krankmeldung.mjs` `diagnoseHinweis`, `pruefungen/w205-diagnosehinweis.test.js`). |
| GPS aus, keine Dauerortung, nur Prüfergebnis | umgesetzt | `aufbewahrung.mjs:160-166` | Rest: gerundete Entfernung (nach 3 Monaten gelöscht) |
| Unbestätigte Registrierungen 7 Tage | umgesetzt | `server/lib/accounts.mjs`; `loeschbuch.mjs:35` | – |
| Missbrauchsschutz Testbetriebe minimiert 12 Monate | teilweise | `server/lib/provisionierung.mjs:383`, `:421` | W205: Regel AUFB-TESTANSPRUCH-01 im Datenschutzlauf (`provisionierung.mjs` `testansprueche`), vorläufig: Die Vermerke werden gezählt und zurückgehalten, gelöscht wird erst nach Bestätigung durch den Betreiber (`pruefungen/w205-testanspruch.test.js`). |
| Export und Löschung nach Vertragsende | teilweise | `server/lib/raumloeschung.mjs`; `server/lib/sicherungen.mjs`; Vertragsdatenmodell `server/lib/vertragsstatus.mjs` mit Betreiberwegen, dunkel (`CENTRIC_VERTRAGSDATEN`; W210/W215) | Geplante Löschung: Das Vertragsende löst nichts aus; die Frist S-9 braucht die rechtliche Prüfung. |
| Sicherungen mit nachvollziehbaren Zyklen | umgesetzt | `deploy/sicherung/` | – |
| Restore macht Löschungen und Widerrufe nicht unkontrolliert wieder wirksam | **teilweise (deutlich besser) (neu)** | `loeschbuch.mjs:1-45`, `:71` (Arten person/loeschlauf/konto, außerhalb der Ablage, Hashkette); `server/lib/widerrufbuch.mjs` | Raumlöschungen (Art. 17) stehen seit W203 im Löschbuch (Art `raum`, nur HMAC). Ein zurückgespielter gelöschter Raum wird nicht freigegeben (`raum-geloescht`, dunkel mit `CENTRIC_LOESCHBUCH`); `pruefungen/w203-loeschbuch-raum.test.js`. Im Modus „vorschau“ kommen fristabgelaufene Daten zurück. |

## A-9 Kontaktformular

| Punkt | Status | Beleg | Was fehlt |
|---|---|---|---|
| Pflicht Name, E-Mail, Anliegen | umgesetzt | `server/lib/kontakt.mjs:58-75` | – |
| Weiteres freiwillig | **umgesetzt (neu)** | `kontakt.mjs:67-71` (Betrieb freiwillig, `92b63bf9`), `:96-103` (Nachricht ≥ 10 Zeichen als Beschreibung des Anliegens) | Rest: Die Bestätigung der Datenschutzhinweise ist Pflicht (`:106`). |
| Lokaler Spam- und Missbrauchsschutz | umgesetzt | `server/funktionen/kontakt.mjs:22-29`, `:107` | – |

## Offene Lücken nach Wirkung (W200, Reihenfolge der Bearbeitung)

Nur, was die Entscheidung vom 03.12. ausdrücklich verlangt. A-3 P2-29 ist gebaut (W201).

1. **A-8 Lohnunterlagen, Aufzählung: erledigt (W200).** `loeschregeln.mjs` nannte unter `plandaten` noch „eingefrorenes Ist und Lohnzeilen“. Jetzt gibt es eine eigene Regel `lohnunterlagen`. Wortlaut: „Lohnunterlagen getrennt“.
2. **A-8 Übergaben: erledigt (W200).** Eigene vorläufige Regel AUFB-UEBERGABE-01 für `uebergaben` und `dienstbuch`. Wortlaut: „Übergaben eigene Aufbewahrungsregel“. Sie löscht nichts, bis sie bestätigt ist.
3. **A-6 Mindestgruppe: erledigt (W200).** Eingabefeld für `kleingruppeK` im Regelwerk (nur erhöhbar, gleiche Regel wie die Schreibprüfung). Wortlaut: „Mindestgruppe 5, technisch, je Betrieb erhöhbar“.
4. Weitere (größer bzw. mit Betreiberfrage), Stand 07.12.: Erledigt sind Regel-ID im Nachweis (W200), Raumlöschungen im Löschbuch und R-Fälle (W203), die Liste der Benennungen (E7-W, `197336be`) und der Rollenname je Vertretung (W203/W214, dunkel). Das Laufzeitregister ist gebaut, aber ohne Löschwirkung (W205/W210). Offen: Fristwerte im Nachweis (A-8), Sperre zur Tarifbindung (A-7, R-6), feste Texte BR/PR/MAV (A-6).

## Folgen für funktionen.json

Am 03.12. wurden umgestellt auf `entschieden A-n (Betreiber 03.12.2026)` mit `blockerArt` = `umsetzung` (unverändert gültig):

| Nr. | bisher | jetzt |
|---|---|---|
| Z10 | extern: Grenzwerte der Kontowiederherstellung offen | A-1: G-1 bis G-3 entschieden; E7-W ist inzwischen gebaut (dunkel), offen bleibt die Aktivierung (E7-A) |
| R15 | extern: `CENTRIC_KI_BR_PAUSE` rechtlich nicht freigegeben | A-6: Schalter bleibt aus; der Weg „Pausierung bei der Leitung verlangen“ ist gebaut |
| S6 | extern: kein amtliches DATEV-Format | A-5: Lohnvorbereitung mit konfigurierbaren Lohnarten, gebaut (dunkel); Kompatibilität wird nicht beworben |
| S7 | extern: E-29 externe Prüfung der Korrekturrevisionen | A-5: Korrekturverfahren gebaut (dunkel) |

Weiter gilt:
- B1 bleibt extern. Automatisch gelöscht wird erst nach fachlicher und rechtlicher Bestätigung (A-8).
- Unverändert extern: R6 (Rechtsprüfung E-30), M2 (Mitbestimmung Wachbuch), D13, D15, R16, R17.
- P6 (`umsetzung`, E-9) verweist auf A-3. P2-29 B ist gebaut (W201). Offen sind die Freigabe des Schalters und die Auslieferung (`docs/kennzahlen/funktionen.json`, P6).

## N-07 Regelregister und Vertragsmodell (W210, 06.12.2026)

Gebaut und dunkel (Schalter `CENTRIC_REGELREGISTER_SCHREIBEN`, aus): geschütztes Regelregister (`server/lib/regelregister.mjs`,
Endpunkte `GET /api/regelregister`, `POST /api/regelregister-aendern`) und Vertragsdatenmodell je Kundenbetrieb
(`server/lib/vertragsstatus.mjs`; Endpunkte seit W215, `server/funktionen/daten.mjs:4565-4587`, siehe „N-07 Oberfläche“). Das Register wirkt **nicht** auf `darf`, den Löschlauf oder das Zurückspielen;
das Vertragsende löst keine Löschung aus; die Frist S-9 bleibt eine rechtliche Prüfung.

**Harte Bedingung vor `LOESCHWIRKUNG_FREIGEGEBEN = true` (Review W210 M1):**
- Die Hashkette des Registers hat keinen Schlüssel und keinen Anker außerhalb der Ablage. Eine zurückgespielte Sicherung bringt
  unbemerkt einen älteren Stand zurück (z. B. ohne eine spätere Rückstufung). Solange das Register nicht wirkt, ist das ohne Folge.
- Vorher nötig: ein Anker außerhalb der Ablage nach dem Muster von `kontowiderrufbuch.mjs` (eigene Datei unter `CENTRIC_ZUSTAND`,
  gesiegelt mit dem Pfeffer, Stand und Kopf-Hash der Kette).
- Vorher nötig, Test: Register mit zwei Fassungen schreiben, den Stand mit einer Fassung zurückspielen; erwartet 503 oder
  „Anker weicht ab“, und keine der beiden Lesarten darf die zurückgenommene Rückstufung verschweigen.
- Außerdem vor der Freigabe: gesonderte Freigabe des Betreibers, Überlagerung der Tafel durch das Register (heute bewusst nicht
  gebaut, `wirksameRegeln` gibt die Tafel zurück), Sperren aus einer echten Quelle (heute nur als Parameter der Vorschau; ohne
  Angabe ist „durch Sperre zurückgehalten“ als nicht erhoben gekennzeichnet).

Vermerke im Vertragsmodell: Das Modell sperrt Adressen (`@`), Steuerzeichen und Überlänge, aber keine Namen, weil sich diese ohne
Fehlalarme nicht erkennen lassen. Es ist Pflicht der Erfassenden, keine Personenangaben einzutragen.

## N-07 Oberfläche (W215, 06.12.2026)

Gebaut und dunkel: Betreiberwege für das Vertragsdatenmodell (`GET /api/vertraege`, `POST /api/vertrag-aendern`, Schalter
`CENTRIC_VERTRAGSDATEN`, aus) und eine Betreiberkarte je für Vertragsdaten und Aufbewahrungsregister (`src/ansichten/lohnfreigabe-freigaben.jsx`,
Betreiber › Selbststarts; ohne den jeweiligen Schalter antwortet der Server 404, dann erscheint die Karte nicht). Schreiben nur mit
Betreiber-Rolle, zweitem Faktor, frischer Sitzung und frischem Code (erst nach den Angaben); Übergang nur mit Pflichtvermerk, Historie als
Hashkette. Das Vertragsende löst keine Löschung aus (Test: Betriebsbestand über die ganze Kette byte-gleich); die Frist S-9 bleibt eine
rechtliche Prüfung. Die Registerkarte legt keine Frist fest (kein Monatsfeld) und wirkt nicht auf den Löschlauf
(`LOESCHWIRKUNG_FREIGEGEBEN` bleibt aus). **Die harte Bedingung M1 (Anker außerhalb der Ablage) bleibt unverändert Voraussetzung vor
jeder Löschwirkung und ist nicht gebaut.**

**Harte Bedingung vor jeder Wirkung eines Vertragsstatus (W215 Review G4, S-9):** Auch die Hashkette der Vertragsdatensätze
(`vertragsstatus.mjs`) hat keinen Schlüssel und keinen Anker außerhalb der Ablage. Eine zurückgespielte Sicherung bringt unbemerkt einen
älteren Stand zurück (etwa ohne eine spätere Kündigung oder ein Vertragsende). Solange das Vertragsende nichts auslöst
(`LOESCHUNG_DURCH_VERTRAGSENDE = false`), ist das ohne Folge. Vor jeder Wirkung eines Status (Löschung, Sperre, Abwicklung) nötig:
ein Anker außerhalb der Ablage nach dem Muster von `kontowiderrufbuch.mjs` samt Test „Datensatz mit zwei Übergängen, Stand mit einem
zurückspielen → 503 oder Anker weicht ab“, und die rechtliche Prüfung der Frist S-9. Nicht gebaut.

Anlegen eines Vertragsdatensatzes (W215 Review G1): Ob Raum und Betrieb bestehen, wird erst nach dem gültigen frischen Code geprüft; ohne
ihn unterscheidet keine Antwort zwischen vorhandenem und fehlendem Betrieb (Test für Leitung, Demo, Sicherungsschlüssel, Betreiber ohne Code).

