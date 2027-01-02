# Pilot-Seeds SD-P und SD-S (WP-PILOT, Teil Seed-Umsetzung)

Stand: 2026-12-12, am 2026-12-15 auf dem Stabilisierungsstand nachgeprüft (Laden beider Sätze mit `--mit-zeiten` in eine leere
Testablage und `npm run pruefung:pilot-seeds` ohne Befund). Nur Testumgebung. Echtdaten erst nach Erfüllung der Stufe 3 im Datenschutzrahmen
(`PILOT-DATENSCHUTZ-RAHMEN.md`), E-19 und E-31. Die Datensätze sind in `PILOT-TESTSZENARIEN.md` (Teil A und B)
definiert; dieses Dokument beschreibt ihre Umsetzung als ladbare Testdaten.

## Was das Werkzeug ist

`werkzeug/pilot-seeds.mjs` erzeugt zwei vollständige Betriebe aus dem echten Leerbetrieb des Produkts
(`server/lib/leerbetrieb.mjs`, also dieselbe Gestalt wie jeder selbst angelegte Betrieb) und schreibt sie mit den
Funktionen des Produkts in zwei fest benannte Räume. Es gibt keine Muster, keine Suche und keine anderen Räume.

| Satz | Raum | Betrieb (Kennung) | Name | Personen (Standard) |
|---|---|---|---|---|
| SD-P Pflege | `pilot-seed-p` | `pilot-seed-p-m` | `SEED-PILOT Einrichtung P (synthetisch)` | 40 |
| SD-S Sicherheitsdienst | `pilot-seed-s` | `pilot-seed-s-m` | `SEED-PILOT Unternehmen S (synthetisch)` | 60 |

Die Erzeugung ist deterministisch (fester Seed, mulberry32, kein `Math.random`, keine Uhr): gleicher `--start`, gleiche
`--groesse`, gleicher Bestand. Der Zeitraum sind 28 Tage ab einem Montag (`--start`; ohne Angabe der Montag der laufenden
Woche nach der Systemuhr, der Standard hängt also vom Tag des Aufrufs ab; für reproduzierbare Testdaten `--start` immer angeben). Tag 1 der Szenarien ist dieser Montag.

## Inhalt SD-P (Pflege)

- Einheiten: Wohnbereiche `WB-A`, `WB-B`, `WB-C` und der Springerpool `SP`.
- Dienstarten (Testparameter): `F` 06:00 bis 14:30 (Pause 30), `S` 13:30 bis 22:00 (Pause 30), `N` 21:30 bis 06:30 (Pause 45), `G`
  geteilt 06:00 bis 10:00 und 16:00 bis 20:00 (ohne Pause, keine Mindestbesetzung).
- Mindestbesetzung (Betrieb gesamt, je Wohnbereich 3/3/1): Mo bis Fr `F` 9, `S` 9, `N` 3; Sa/So `F` 6, `S` 6, `N` 3.
  Fachkraftbedingung: mindestens 3 Pflegefachkräfte in `F` und `S`, 2 in `N`. Quote im Betrieb 50 Prozent (Testwert,
  provisional, keine geltende Quote). Ruhezeit 11 Stunden, höchstens 5 Dienste in Folge, höchstens 3 Nächte in Folge.
- Personen: 24 Kernpersonen `MA-P01` bis `MA-P24` (10 Pflegefachkräfte, 10 Pflegeassistenz davon 3 im Springerpool, 4
  Betreuungskräfte; `MA-P02` und `MA-P06` zusätzlich Praxisanleitung), Springer `MA-P20` bis `MA-P22`; dazu die
  Funktionskonten `LEI-P01` (Leitung), `PLA-P01` (Planung), `BR-P01` (Betriebsrat), `SV-PA/PB/PC`
  (Schichtverantwortung je Wohnbereich, arbeiten im Plan mit) und Auffüllpersonen bis zur gewünschten Größe.
- Unterweisung mit Ablaufdatum: Hygieneunterweisung (12 Monate) mit Ablauf je Person; `MA-P09` ist abgelaufen.
- Plan: 28 Tage, regelkonform erzeugt (Ruhezeit, Folgetage, Wochenmaximum) mit den Ankern der Szenarien:
  Tag 2 `MA-P20` im Spätdienst; Tag 3 `WB-A` Früh `MA-P01`/`MA-P02`/`MA-P03`; Tag 4 `WB-B` Spät nur `MA-P10`/`MA-P11`
  (bewusste Unterbesetzung); `MA-P03` Tag 2 Spät, Tag 3 frei (PS-P-06); `MA-P18` Tag 4 geteilter Dienst `G` (PS-P-10);
  Tag 2 Nacht `MA-P13`/`MA-P14`/`MA-P15`; Tag 5 Früh sechs Personen.
- Abwesenheiten: `MA-P05` Urlaub Tag 3 bis 5, `MA-P08` Wunschfrei Tag 6 (kein Dienst), wenige Ausfälle als Art „sonst",
  eine Schulung. Nie mit Grund, nie mit Gesundheitsbezug.
- Testgruppen für PS-P-11 (ab Größe 37): Einheiten `GR-2` (`MA-P25`/`P26`) und `GR-5` (`MA-P27` bis `P31`), erst nach der
  Planung zugeordnet. Die dritte Kraft in `WB-A` Früh an Tag 3 ist eine Auffüll-Assistenz (ohne sie: `MA-P04`).

## Inhalt SD-S (Sicherheitsdienst)

- Einheiten: Schichtgruppen `SG-1` bis `SG-4`, Reservepool `RES`.
- Dienstarten (alle 12 Stunden, Testparameter): `T` 07:00 bis 19:00, `N` 19:00 bis 07:00, `V` 16:00 bis 02:00, Pause je 45 Minuten.
- Objekte und Posten (Betriebsfeld `objekte`, Einteilung in `postenPlan`): `OBJ-1` Handel (`P1-Eingang`, `P1-Streife`),
  `OBJ-2` Baustelle nachts (`P2-Tor`), `OBJ-3` Veranstaltung (einmalig, Tag 13, sechs Posten `P3-A` bis `P3-F`, `P3-A` mit
  Sachkunde), dazu je nach Größe weitere Testobjekte `OBJ-4` ff. mit je zwei Tag- und zwei Nachtposten (60 Personen:
  fünf weitere Objekte). Verlangte Qualifikation je Posten: Unterrichtung § 34a GewO (Katalog des Produkts).
- § 34a GewO: wie bei jedem neuen Sicherheitsbetrieb wirksam. Die Dienstarten sind als Bewachungsaufgabe eingeordnet,
  alle im Schichtdienst haben den Statusvermerk Zuverlässigkeit (Testwert); `MA-S12` wird an Tag 2 als fehlender
  Nachweis angezeigt (PS-S-02).
- Personen: 16 Kernpersonen `MA-S01` bis `MA-S16` (`MA-S12` ohne Unterrichtung in Einarbeitung, `MA-S07` Erste Hilfe
  abgelaufen, `MA-S14` bis `MA-S16` Reserve), `LEI-S01`, `PLA-S01`, `BR-S01`, `SV-S1/S2` und Auffüllpersonen.
- Plan: 28 Tage mit den Ankern: Tag 2 `MA-S12` auf `P1-Streife`; Tag 3 `MA-S03` auf `P2-Tor` (Nacht) und `MA-S14`
  im Tagdienst davor (Ruhezeitkonflikt als Ersatz); Tag 1 `MA-S02` auf `P2-Tor`; Tag 4 `MA-S09` auf `P2-Tor`; Tag 2
  `SV-S1` auf `P1-Eingang` (PS-S-07).
- PS-S-06: Einsatzort `EO-OBJ-1` (Testort 0/0, Umkreis 200 m) an der Dienstart `T`, Modus Hinweis, Prüfung noch aus.
- PS-S-07/08: Paket Sicherheit und Modul Wachbuch eingeschaltet (Mitbestimmung als Testwert), `OBJ-1` gehört zur Einheit
  `SG-1`, ein Eintrag an Tag 1 mit „Testperson S09" im Freitext.

## Rollen

Je Satz Leitung (`leitung`), Planung (`planer`), Schichtverantwortung (`subplaner`), Mitarbeitende (`mitarbeiter`) und
Betriebsrat (`betriebsrat`). Eine Person mit der Rolle „Kunde" gibt es nicht: `kunde` ist keine Personenrolle des Bestands
(`KUNDENROLLEN` in `server/lib/rechte.mjs`), die Rolle wurde am 2026-11-07 auf Leitung abgelöst. Ein kostenloser
Kundenzugang ist ein Zugangsmerkmal und gehört nicht in den Bestand. Zugänge (Codes) legt das Werkzeug nicht an; der
Betreiber legt sie im Testraum an (Name mit Vorsatz `SEED-PILOT`, damit der Rückbau sie mitnimmt).

## Was bewusst nicht enthalten ist

- Außer dem Wachbuch in SD-S schaltet der Seed kein Modul ein (`server/lib/branchenmodule.mjs`); es gibt daher keinen
  Objektbericht-Bestand und keine Bereichs- oder Pflegeniveau-Konfiguration. Objekte und Posten sind Daten ohne
  eingeschaltetes Modul. Das Merkmal „Alleinarbeit" hat im Postenschema kein Feld und steht nur im Postennamen.
- Planfreigabe ist monatsweise (`freigaben[JJJJ-MM]`). Freigegeben werden nur Monate, die ausschließlich Tage der Wochen
  1 und 2 enthalten. Mit `--start 2027-01-18` liegt die Grenze zwischen Woche 2 und 3 (Januar frei, Februar Entwurf);
  bei anderen Starts bleibt der Plan ganz Entwurf.
- Außer dem Testpaket für das Wachbuch keine Pakete, keine Tarif-, Rechnungs- oder Betreiberangaben. Stempel- und
  Ist-Zeiten nur mit `--mit-zeiten` (nächster Abschnitt).

## Stempel, Ist und Korrekturanträge (`--mit-zeiten`, Stand 2026-12-12)

Nur mit `--start`, dessen erste 15 Tage in der Vergangenheit liegen; ohne den Schalter entsteht wie bisher kein Stempel.
Für die Korrekturanträge aus PS-P-08 sollte der Beginn höchstens 62 Tage zurückliegen, für den Monatsabschluss
(PS-P-09, PS-S-10) muss der Monat vorbei sein.

| Satz | Ausgangslage |
|---|---|
| SD-P | `MA-P07` Tag 3 gestempelt ab 06:40 (PS-P-08); in Woche 2 ein Dienst mit 15 min Pause, einer ohne Ausstempeln, zwei offene Korrekturanträge (PS-P-09); Tag 4 Spät dokumentierte Unterdeckung mit Warnbestätigung (PS-P-12) |
| SD-S | `OBJ-1`, Tag 1 bis 15: 30 Postenschichten, 28 mit bestätigtem Ist, je eine ohne Ein- und ohne Ausstempeln (PS-S-09); eine davon mit 15 min Pause, drei Korrekturanträge, einer abgelehnt (PS-S-10) |

## Nichts Echtes

Namen „Testperson/Testkonto" mit Kennung (`P01`), Personalnummern `SEED-…`, Adressen `…@example.invalid`, einheitliches
fiktives Geburtsdatum, keine Telefon-, Bank-, Notfallkontakt- oder Adressfelder, keine Gesundheitsangaben (kein Grund,
keine Notiz, keine Art „krank"). Jeder Seed-Betrieb trägt `seedMarke` (Satz, Version, `synthetisch: true`). Die Prüfung
`pruefungen/pilot-seeds.test.js` enthält Muster- und Wortlisten dafür.

## Laden in Staging

1. Server stoppen (die Ablage gehört immer nur einem Prozess), Sicherung des Datenordners ist nicht nötig, weil nur die
   beiden Seed-Räume berührt werden.
2. Einmalig die Markendatei im Datenordner der **Testumgebung** anlegen: `.centric-test-umgebung` (Inhalt: leer oder die erlaubten Hostnamen der Testumgebung, einer je Zeile, `#` für Kommentar).
   Der Betreiber legt sie bewusst an; in der Produktion gibt es sie nicht und darf sie nie geben. Stehen Hostnamen darin, ist
   nur ein dort genannter `CENTRIC_BASIS`-Host erlaubt (harte Allowlist).
3. `CENTRIC_BASIS` auf den Host der Testumgebung setzen. Ist die Markendatei ohne Hostnamen, muss das erste Label des Hosts
   genau `staging`, `stage`, `test`, `qa` oder `dev` sein (oder auf `-staging` usw. enden), oder der Host ist `localhost`,
   `127.0.0.1`, `*.invalid`.
4. Aufruf:

```
CENTRIC_DATEN=/pfad/zur/test-ablage CENTRIC_BASIS=https://staging.example.org \
  node werkzeug/pilot-seeds.mjs --satz beide --start 2027-01-18 --ja
```

Weitere Schalter: `--mit-zeiten` (siehe oben), `--satz SD-P|SD-S|beide`, `--groesse N` (nur mit einem Satz; mindestens Kernpersonen plus 6), `--trocken`
(Schutz und Erzeugung ohne Schreiben), `--entfernen`. Ein erneutes Laden ersetzt nur gekennzeichnete Seed-Räume.
Ausgang: 0 ok, 1 Fehler, 2 Aufruf, 3 Schutz hat abgelehnt (nichts geschrieben).

## Schutz

Alle Bedingungen gelten gleichzeitig, sonst Exit 3 ohne Schreibzugriff:

- Kein Pfadteil des Datenpfads (eingegeben und aufgelöst per `realpath`, also auch Verknüpfungen, 8.3-Namen, UNC) enthält als
  Teilzeichenfolge `prod`, `prd`, `live`, `kunde` oder `customer` (ohne Rücksicht auf Groß-/Kleinschreibung; `centric-prod` wird abgelehnt).
- Im Datenordner liegt `.centric-test-umgebung`.
- `CENTRIC_UMGEBUNG` ist ungesetzt oder genau `staging`, `test`, `ci` oder `lokal` (Allowlist; alles andere, auch `produktiv` oder
  `production-eu`, lehnt ab).
- `CENTRIC_BASIS` ist gesetzt, nie der Produktionshost (`centric-dienstplanung.de` und Unterdomänen, auch nicht über die
  Markendatei) und als Testhost erkannt (siehe oben). Ohne Angabe gilt der Standardhost des Produkts und das Werkzeug lehnt ab.
- Die Ablage des Prozesses ist derselbe Ordner wie der geprüfte (`CENTRIC_DATEN`).
- Existiert einer der beiden Räume, muss er genau einen Betrieb enthalten, der `istSeedBetrieb` erfüllt (Kennung, Name mit
  `SEED-PILOT`, Kontakt `@example.invalid` und die vom Werkzeug geschriebene `seedMarke` mit `synthetisch: true`, Namensraum
  und Satz).
- Für beide Räume, auch wenn der Raum fehlt: Auf den Raum darf keine Mitgliedschaft verweisen (`raummitglied:<raum>:*`,
  `mitglied:*:<raum>`); jede vorhandene stoppt den Lauf, es wird nie eine Mitgliedschaft gelöscht. Zugänge (Konten), die auf den
  Raum zeigen, müssen alle mit `SEED-PILOT` beginnen; ein fremdes Konto stoppt den Lauf. Zugänge mit diesem Namen, die auf einen
  fehlenden Raum zeigen (Reste), werden vor dem Laden mit dem Raum-Löschvorgang entfernt, damit sie nicht zu Zugängen auf den
  neuen Seed werden.
- Nur die Prüfphase ist alles-oder-nichts: Besteht ein Raum sie nicht, wird in keinem Satz etwas geschrieben oder gelöscht.
  Die Schreibphase läuft Raum für Raum und ist nicht atomar; bricht sie ab, kann ein Raum schon geschrieben sein. Dann
  `--entfernen` und erneut laden.
- Das Werkzeug legt keine Räume mit anderen Namen an und löscht keine.

## Rückbau

`node werkzeug/pilot-seeds.mjs --entfernen --ja` (gleiche Umgebung wie beim Laden) löscht mit der Löschfunktion des
Produkts (`server/lib/raumloeschung.mjs`) genau `pilot-seed-p` und `pilot-seed-s` samt Zugängen, Feeds und Sitzungen dieser
Räume. Alle anderen Räume bleiben unberührt (in der Prüfung bitgleich nachgewiesen). Die Markendatei danach nach Bedarf entfernen.

## Prüfung

`npm run pruefung:pilot-seeds` (`pruefungen/pilot-seeds.test.js`): Determinismus, Umfang und Anker, Gestalt gegen die echten
Prüfer und den echten Handler (Lesen je Rolle, unveränderter Schreibweg der Leitung), Nichts-Echtes-Muster, Schutz des Laders
(Produktionsziele, Fremdraum, fremde Zugänge, Entfernen), Mutationen (Schutz entfernt, Prüfung rot), Rechenkern über den Seeds.
