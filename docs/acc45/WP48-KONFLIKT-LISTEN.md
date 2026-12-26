# WP-48 E-K1: Weitere Listen der Teilspeicherung einzeln geprüft

Stand: 2026-11-30, Basis `origin/integration/release-v4` 5d2d90e6 (nach PR #700; Stand der Messung, der Zweig ist inzwischen weiter).
Auftrag: Betreiberentscheidung 2026-11-30 (R2, E-K1). Für jede weitere Liste bzw. jedes weitere Kernfeld der Teilspeicherung
wird einzeln geprüft, ob es sich für die Drei-Wege-Zusammenführung eignet. Grundlage ist die Datenstruktur.

**Dies ist nur ein Prüfdokument.** Es wird nichts umgesetzt und nichts aktiviert:
- `MISCHBAR` bleibt `["personen"]` (`src/app/teilkonflikt.js:108`).
- `CENTRIC_TEILSPEICHERUNG` bleibt AUS.
- Server, Protokoll (`format: 1`), Sicht und Rechte bleiben unverändert.

Die Empfehlungen sind Vorschläge und keine Freigaben.

---

## 1 Was geprüft wurde und wie

### 1.1 Herkunft der Kernfelder

Die Kernfelder stammen aus `server/lib/teilweg.mjs:73-75`:

`KERNFELDER = Object.keys(BETRIEB)` ohne `MONATSFELDER` und ohne `NUR_SERVER`.

Ein Lauf auf 5d2d90e6 ergab **72 Kernfelder**:

```
node -e "import('./server/lib/teilweg.mjs').then(t=>console.log(t.KERNFELDER.length))"
```

Zellfelder werden nicht geprüft. `abweichungen` und `erfassung` haben schon heute ein eigenes Zellsegment je „Person|Datum“
mit compare-and-set.

### 1.2 Voraussetzungen der Zusammenführung

Maßstab ist die Funktion `eintraegeMischen` (`src/app/teilkonflikt.js:147` ff.). Sie wurde mit #700 gemergt und ist in
WP48-KONFLIKT-ARCHITEKTUR.md §2–3 beschrieben. Sie setzt voraus:

1. Der Feldwert ist in allen drei Ständen (Basis, meins, fremd) eine **Liste von Objekten** mit einer nicht leeren Kennung
   `id` (Text oder Zahl). Jede Kennung kommt je Liste genau einmal vor. Sonst gilt `unmischbar: "form"`, und das Feld fällt
   sicher auf die Frage je Kernfeld zurück.
2. Gemischt wird je Eintrag und je **oberster Eigenschaft**. Ein verschachtelter Wert (Liste, Objekt) gilt als eine Einheit.
3. Die **eigene Umsortierung** gemeinsamer Einträge führt zu `unmischbar: "reihenfolge"`. Das Ergebnis folgt der Reihenfolge
   des fremden Stands.
4. Löschung gegen Änderung führt zu einer Frage je Eintrag. Legen beide Seiten denselben neuen Eintrag verschieden an, führt
   das ebenfalls zu einer Frage („doppelt angelegt“).

Die Zusammenführung ist also schon heute **sicher gegen Formfehler**: Ein ungeeignetes Feld führt nie zu stillem Verlust. Es
wird aber auch nicht zusammengeführt. Diese Prüfung fragt deshalb, ob die Semantik eines Felds über die bloße Form hinaus
trägt.

### 1.3 Belege

Belegt wurde zweierlei:

- **Form im Demobestand.** Ein Lauf von `demobestand()` (`src/lib/fachlogik.js:448`) über alle 72 Kernfelder ermittelte Typ,
  Kennung, Doppelte und verschachtelte Eigenschaften. Beispiele: `einheiten` hat 16 Einträge, alle mit `id`, keine
  Doppelten. `personen` hat 191 Einträge und verschachtelte Eigenschaften wie `zugehoerigkeit` und `qualNachweise`.
  Viele Modulfelder kommen im Demobestand nicht vor. Für sie gilt allein der Code.
- **Schreibwege im Code**, angegeben mit Datei:Zeile, Stand 5d2d90e6. Die Belege wurden je Feld zusammengetragen und
  stichprobenartig nachgeprüft:
  - `rechte.mjs:250-262` (`eigeneEintraege`)
  - `rechte.mjs:1612-1619` (`krankmeldungen` verworfen)
  - `teilkonflikt.js:147-156`
  - `aktionen/plan.js:151` (Kappung 500)
  - `modul-posten.mjs:575` (zählende Kennung)
  - `src/tarifwerke.js:277` (Kennung nach Position)

### 1.4 Prüfkriterien je Feld

Jedes Feld wurde nach denselben Kriterien geprüft:

- **(K) Kennung je Eintrag:** Gibt es eine? Woher stammt sie?
  - zufällig über `uid`: `src/lib/format.js:18`
  - zählend über `freieId`: Gleichstand bei gleichzeitigem Anlegen möglich
  - nach Position: `x${i+1}`
- **(V) Eigenschaften:** flach oder verschachtelt?
- **(R) Reihenfolge-Semantik:** Ist die Reihenfolge bedeutungslos, oder zählen Position, „neueste vorne“ oder Kappung?
- **(L) Löschsemantik:** hartes Filtern, Statusfeld, nur anhängen oder Löschsperre bei Verweisen.
- **(P) Personenbezug und Sicht:** Spalten `[Beschäftigte, Betriebsrat]` in `server/lib/sicht.mjs` `BETRIEB`. Planung und
  Leitung sehen vollständig. Dazu: Führt der Server für Beschäftigte eigene Einträge selbst zusammen?
- **(Q) Querbezüge:** Verweise anderer Felder auf die Kennungen.

### 1.5 Eignungsstufen

- **ja:** Die Struktur passt, die Semantik ist pro Eintrag und Eigenschaft unabhängig, das Risiko ist gering.
- **mit Vorbehalt:** Die Struktur passt, aber eine benannte Semantik muss vorher geklärt oder getestet werden.
- **nein:** Die Struktur passt nicht oder die Semantik verbietet es. Dann gilt weiter die Frage je Kernfeld. Wo es sinnvoll
  ist, wird ein anderes Verfahren genannt.

---

## 2 Querschnittsbefunde

Diese Befunde gelten für mehrere Felder und bestimmen viele Einzelurteile.

**Q1 Kennungen ohne Zufall.** Bei einigen Feldern vergeben zwei Oberflächen beim gleichzeitigen Anlegen dieselbe Kennung:
- zählend: `objekte` (`o<n>`), deren `posten` (`p<n>`) (`modul-posten.mjs:575-589`) und `einheiten[].bereiche` (`b<n>`,
  `server/lib/modul-bereichsplan.mjs:206`)
- nach Position: `zuschlaege` beim Anwenden eines Tarifwerks (`src/tarifwerke.js:277`); `qualifikationen` und `standorte` beim
  Anlegen des Betriebs (`src/lib/mandant-anlage.js:162,168`)

Die Zusammenführung macht daraus eine Frage „doppelt angelegt“. Es geht also nichts verloren, aber es entstehen
vermeidbare Fragen. Beim Tarifwerk wird die ganze Liste mit neuen Kennungen ersetzt. Dann sind Basis und fremder Stand fast
vollständig verschieden, und die Zusammenführung erzeugt viele Einzelfragen.

**Q2 „Neueste vorne“ und Kappung.** Mehrere Listen fügen neue Einträge vorne ein und kappen die Länge:
- `einspruenge` (500), `ausschreibungen` (500), `selbstplanung` (24), `nachrichten` (400), `notrufe` (200),
  `sondereinsaetze` (300), `aenderungen` (1200 bzw. 800)
- außerdem `aushang`, `unterschreitungen`, `anfragen`, `dienstbuch`, `uebergaben`

Das Kappen sieht für die Zusammenführung wie eine **eigene Löschung** der ältesten Einträge aus. Hat zugleich jemand einen
solchen alten Eintrag geändert, entsteht eine Frage. Häufiger tritt der umgekehrte Fall ein: Die fremde Seite kappt, meine
Seite nicht. Dann gilt der Eintrag als „fremd gelöscht“ und wird entfernt. Das entspricht der Absicht. Wer zusammenführt,
muss die Kappung danach selbst wieder anwenden, sonst wächst die Liste über die Grenze. Das ist heute nicht vorgesehen.

**Q3 Der Server führt schon selbst zusammen.** Für Beschäftigte gilt:
- Sie schreiben nur über `eigenesZusammen` (`rechte.mjs:485-505`).
- Bei `wuensche` und `einspruenge` nimmt der Server fremde Einträge aus dem Gespeicherten und eigene aus der Sendung und
  liefert `[...fremde, ...eigene]` (`eigeneEintraege`, `rechte.mjs:250-262`).
- Bei `anfragen` gilt `anfragenZusammen` nach Kennung (`rechte.mjs:268-317`).
- Bei `ausschreibungen`, `selbstplanung` und `urlaubsrunde` gibt es eigene Zusammenführungen.
- Für die Schichtverantwortung füllen `listeRueckfuellen` und `objektRueckfuellen` auf (`rechte.mjs:805-842`).

Für diese Rollen ist ein Konflikt im Feld deshalb selten echt. Eine zweite Zusammenführung in der Oberfläche brächte wenig.
Sie bräuchte außerdem die Gewissheit, dass beide Verfahren dasselbe Ergebnis liefern. Der Server **sortiert um** (fremde vor
eigene). Die Basis der Oberfläche unterscheidet sich dann in der Reihenfolge vom gespeicherten Stand. Die Regel 3 aus 1.2
greift nur bei *eigener* Umsortierung, schadet hier also nicht. Prüfen müsste man es trotzdem.

**Q4 Felder, die der Server verwirft oder selbst setzt.** Diese Felder stehen in `KERNFELDER`, obwohl eine Sendung
wirkungslos ist:
- `krankmeldungen` wird für jede Rolle verworfen (`rechte.mjs:1612-1619`).
- `lohnarten` gehört zum Betreiberstamm und wird auf den gespeicherten Stand zurückgesetzt (`rechte.mjs:584,854`).

Bei weiteren Feldern stempelt der Server je Eintrag:
- `vorgaben` (`vorgaben.mjs:306-314`)
- `einsatzorte` (`rechte.mjs:1120-1135`)
- `schichtmodelle`
- `wachbuch` (`modul-wachbuch.mjs:118`)

Die Zusammenführung der Oberfläche könnte gestempelte Eigenschaften als „meins“ zurückschicken, und der Server würde sie
abweisen oder überschreiben. Gestempelte Felder sind deshalb höchstens **mit Vorbehalt** geeignet: Die Stempel-Eigenschaften
müssten von der Zusammenführung ausgenommen sein und immer „fremd“ gelten.

**Q5 Querbezüge.** Löschungen in Stammlisten haben Folgen in anderen Feldern:
- `einheiten` → `personen.zugehoerigkeit`, `rotationen`, `belegung`/`therapie`-Schlüssel, `dienstbuch`/`uebergaben`/
  `wachbuch.einheitId`
- `dienstarten` → `abweichungen`, `zyklus.tage`, `schichtmodelle`
- `qualifikationen` → `personen.qualifikationen`, `dienstarten.mindestQual`, `pflegeNiveaus`

Die Zusammenführung arbeitet **je Feld** und sieht diese Bezüge nicht. Beispiel: Ich lösche eine Dienstart, und ein anderer
plant sie zugleich ein. Die Zusammenführung im Feld `dienstarten` übernimmt meine Löschung, die Einteilung steht in einem
anderen Segment. Die Löschsperren der Oberfläche (`plan.js:361-370`) prüfen nur den lokalen Stand. Ob der Server eine solche
Verwaisung abweist, ist **je Feld unterschiedlich**: `schutzdurchsetzung.mjs:484,494` prüft Dienstarten; der Löschschutz für
Einheiten mit Rotationsverweisen kam mit der Betreiberentscheidung vom 2026-11-30 (eigener PR). Für Stammlisten ist das
deshalb die Hauptbedingung (siehe Tabelle).

**Q6 Personenbezug und Datensparsamkeit.** Die Zusammenführung mischt nur, was die Sicht der Rolle zeigt. Sie liefert keine
zusätzlichen Daten aus, denn die 409-Antwort trägt schon heute den aktuellen Feldwert in der Sicht der Rolle.

Bei Feldern, die nur gekürzt ausgeliefert werden (`NUR_EIGENE` oder `R(...)`), sehen Beschäftigte nur ihre eigenen Einträge.
Fremde Einträge fehlen in allen drei Ständen und bleiben deshalb unberührt; der Server füllt sie zurück.

Persönliche Anzeigeeinstellungen gibt es nur an der Person (`PERSOENLICHE_EINSTELLUNGEN`, `teilkonflikt.js:112`). Sie sind
mit #700 schon getrennt behandelt. Unter den weiteren Listen trägt nur `ansichten` (gespeicherte Ansichten je Person,
`NUR_EIGENE`) einen ähnlichen persönlichen Zuschnitt. Dieses Feld wird **nicht** mit Stammdaten vermischt; es ist ein
eigenes Kernfeld.

---

## 3 Prüfliste je Kernfeld

Abkürzungen: **K** Kennung (Erzeugung), **V** Eigenschaften, **R** Reihenfolge, **L** Löschen, **P** Personenbezug und Sicht
`[Beschäftigte, Betriebsrat]`.

### 3.1 Stammlisten (Sachdaten, Listen mit Kennung)

| Feld | Datenstruktur (K / V / R / L / P) | Eignung | Risiko | Empfehlung |
|---|---|---|---|---|
| `einheiten` | **K** `uid("e")` (`aktionen/betrieb.js:49`).<br>**V** flach; `bereiche[]` verschachtelt, mit zählender Kennung `b<n>`.<br>**R** Index nur beim Anlegen (Name, Versatz, Farbe).<br>**L** hartes Filtern; Oberflächensperre bei Personen (`betrieb.js:52-55`); Server-Löschschutz bei Rotationen (Entscheidung 30.11.).<br>**P** keiner; `[VOLL, VOLL]` | mit Vorbehalt | mittel: Q5, viele Verweise; Bereichsplan pflegt `bereiche` am selben Eintrag; Q1 für `bereiche` | Als zweites Feld nach `personen` sinnvoll, aber erst wenn alle Verweise am Server gegen Löschung geschützt sind (Personen-Zugehörigkeit, Belegung, Bereichsplan). `bereiche` bleibt eine Einheit (ganzer Wert). |
| `dienstarten` | **K** `kurz` oder `uid("d")…slice(-4)` (`plan.js:357`); feste Startkennungen F/S/N.<br>**V** verschachtelt: `mindest`, `mindestQual`, `checkliste[]`, `zweiterAbschnitt`.<br>**R** erste Fundstelle zählt teils (`src/app/aktionen/stammdaten.js:128`, `find`-Suche; Zeile 126 ist `besetzung(...)`).<br>**L** hartes Filtern; Sperre bei Verwendung (`plan.js:361-370`), am Server `schutzdurchsetzung.mjs:484,494`.<br>**P** keiner; `[VOLL, VOLL]` | mit Vorbehalt | mittel: kurze Kennungen (4 Zeichen, aus `kurz`) können kollidieren; Reihenfolge wirkt fachlich; Änderung ersetzt den ganzen Eintrag (`plan.js:360`) | Erst prüfen, ob die Reihenfolge fachlich wirkt (Fundstellen), und Kennungskollision testen. Danach geeignet, weil Verwendungssperre und Serverschutz bestehen. |
| `qualifikationen` | **K** `uid("q")`; beim Anlegen nach Position `q${i+1}` (`src/lib/mandant-anlage.js:162`).<br>**V** flach.<br>**R** Index bestimmt nur die Farbe beim Anlegen.<br>**L** hartes Filtern **mit Kaskade** in `personen.qualifikationen` und `dienstarten.mindestQual` (`betrieb.js:63-65`).<br>**P** keiner; `[VOLL, VOLL]` | mit Vorbehalt | hoch bei Löschung: Die Kaskade ändert drei Kernfelder. Nach einer Zusammenführung nur in `qualifikationen` stünden Verweise auf eine gelöschte Qualifikation in den anderen Feldern (oder umgekehrt). | Nur Änderungen und Anlagen zusammenführen; Löschung ausnehmen (immer Frage je Kernfeld) oder die Kaskade als gemeinsame Einheit behandeln. Vorher Serverprüfung auf verwaiste Verweise. |
| `zuschlaege` | **K** `uid("z")`; **nach Position** `z${i+1}` beim Anwenden eines Tarifwerks, dabei wird die ganze Liste ersetzt (`src/tarifwerke.js:277`).<br>**V** flach. **R** nicht belegt. **L** hartes Filtern.<br>**P** keiner; `[VOLL, VOLL]` | mit Vorbehalt | mittel: Q1; Tarifwerk ersetzt `einstellungen`, `zuschlaege` und `tarifwerk` gemeinsam (`tarifwerke.js:276-282`), eine Zusammenführung nur eines Teils zerreißt das | Das Anwenden eines Tarifwerks als unzerlegbare Änderung behandeln (Frage je Kernfeld). Einzelne Pflege (`assistenz.js:166-167`) wäre geeignet. Erst bei Bedarf. |
| `standorte` | **K** `uid("st")`; beim Anlegen nach Position.<br>**V** flach (Koordinaten).<br>**R** **`standorte[0]` ist der Hauptstandort** (`src/lib/mandant-anlage.js:175,198`).<br>**L** hartes Filtern; Sperre bei Einheitsbezug (`stammdaten.js:82-85`).<br>**P** keiner; gekürzt `[R, R]` (`sicht.mjs:525`) | mit Vorbehalt | mittel: Die Position trägt Bedeutung. Bei fremdem Einfügen vorne wechselt still der Hauptstandort, weil das Ergebnis der fremden Reihenfolge folgt. | Nur wenn der Hauptstandort ausdrücklich gekennzeichnet wird (Datenmodell). Bis dahin nein. |
| `einsatzorte` | **K** `uid("eo")`.<br>**V** flach; **Server stempelt** `ortGeaendertAm/Von` je Eintrag (`rechte.mjs:1120-1135`).<br>**L** hartes Filtern; Sperre bei Verwendung.<br>**P** keiner; `[WEG, WEG]`; Wann/Wer in eigenen Kernfeldern `einsatzorteGeaendertAm/Von` | mit Vorbehalt | mittel: Q4 | Stempel-Eigenschaften immer „fremd“; die Kernfelder `einsatzorteGeaendertAm/Von` nie zusammenführen (sie sind Skalare und gehören dem Server). |
| `kompetenzen` | **K** `uid("kp")`.<br>**V** verschachtelt: `pflichtFuer[]`, `zugedacht[]` (Personenkennungen).<br>**L** hartes Filtern **mit Kaskade** in `personen.kompetenzNachweise` (`branchen.js:117-121`).<br>**P** Personenkennungen in Unterlisten; gekürzt `[R, VOLL]` | mit Vorbehalt | wie `qualifikationen` (Kaskade); `zugedacht` als Ganzes ⇒ zwei Zuweisungen verschiedener Personen zugleich ergeben eine Frage statt Vereinigung | Wie `qualifikationen`. Die Vereinigung von `zugedacht` (Mengen) wäre eine eigene, spätere Regel. |
| `aufgaben` | **K** `uid("af")`.<br>**V** `dienstarten[]` verschachtelt. **R** nicht belegt.<br>**L** hartes Filtern; Speichern ersetzt den ganzen Eintrag (`branchen.js:62`).<br>**P** keiner; `[VOLL, VOLL]` | ja | gering | Geeignet. Der Nutzen ist gering, weil das Feld selten gleichzeitig bearbeitet wird. |
| `betriebsmittel` | **K** `uid("bm")`.<br>**V** flach, mit `personId` (Zuordnung); Anlagen mit `mindestBesetzung` und `laufzeit` verschachtelt.<br>**L** hartes Filtern (Oberfläche); am Server Waisenschutz der Anlagen in offenem PR (M-UI-4, nicht gemergt).<br>**P** Personenbezug über `personId`; gekürzt `[R, WEG]` | mit Vorbehalt | mittel: Q5 (`kompetenzen.betriebsmittelId`) | Erst nach dem Server-Waisenschutz der Anlagen; danach geeignet. |
| `schichtmodelle` | **K** `neueKennung("sm")`.<br>**V** `tage[]`; **Server stempelt** Version und Wann/Wer (`schichtzuordnung.mjs`).<br>**L** Sperre bei Verwendung.<br>**P** gekürzt `[R, WEG]` | mit Vorbehalt | mittel: Q4; Versionsstempel je Modell | Stempel immer „fremd“. Danach geeignet. |
| `vorgaben` | **K** `vg-<rand7>` (`src/ansichten/vorgaben.jsx:38`).<br>**V** verschachtelt: `parameter`, `geltung`, `ausnahmen`; **Server stempelt** `geaendertAm/Von`, `aktiviertAm/Von`, `version` (`vorgaben.mjs:306-314`).<br>**R** Wirkung über `prioritaet`, nicht über die Position.<br>**L** aktiv gewesene Einträge nur deaktivieren (`vorgaben.mjs:320-323`).<br>**P** keiner; `[WEG, R]` | mit Vorbehalt | mittel: Q4; die Server-Version je Eintrag ist selbst ein Konfliktmerkmal | Ein eigener Weg mit Version je Vorgabe (vom Server schon geführt) wäre passender als die Zusammenführung der Oberfläche. Vorerst nein. |
| `bereitschaftStufen`, `funktionsbereiche`, `pflegeNiveaus` | **K** Kennung vorhanden; kein Erzeuger in der Oberfläche auf dieser Basis (Masken in offenen PRs M-UI-4).<br>**V** flach bzw. `qualifikationen[]`.<br>**L** `bereitschaftStufen`: Art und Faktor einer gebundenen Stufe unveränderlich (`modul-bereitschaftsdienst.mjs:236-255`); `funktionsbereiche`: Waisenschutz in offenem PR.<br>**P** keiner; `[WEG, WEG]`; nur Leitung | mit Vorbehalt | gering bis mittel; Module „geplant“ | Erst nach Aktivierung der Module und dem Merge der Masken neu bewerten. Bis dahin nein (kein Bedarf). |
| `objekte` | **K** **zählend** `o<n>`, Posten `p<n>` (`modul-posten.mjs:575-589`).<br>**V** verschachtelt: `posten[]`, `soll`, `qualifikationen`.<br>**L** hartes Filtern; Sperre bei Einteilungen.<br>**P** keiner; gekürzt `[R, WEG]` | nein | hoch: Q1, gleiche Kennung bei gleichzeitigem Anlegen ⇒ regelmäßig „doppelt angelegt“; `posten` als Ganzes ⇒ zwei Postenänderungen am selben Objekt ergeben immer eine Frage | Erst auf zufällige Kennungen umstellen (Datenmodell, Migration nötig). Bis dahin nein. |

### 3.2 Personenbezogene Vorgänge (Listen mit Kennung und `personId`)

| Feld | Datenstruktur (K / V / R / L / P) | Eignung | Risiko | Empfehlung |
|---|---|---|---|---|
| `abwesenheiten` | **K** `uid("a")` (`plan.js:111,415`).<br>**V** flach. **R** angehängt, ohne Bedeutung.<br>**L** hartes Filtern; Krank-Einträge ändert nur, wer endgültig bestätigen darf (`rechte.mjs:1237-1260`).<br>**P** ja; gekürzt `[R, R]` (fremde gekürzt, `sicht.mjs:409`); Beschäftigte legen nur Krankmeldungen als Fall an, Abwesenheiten bleiben wie gespeichert (`rechte.mjs:382-406`) | ja (für Planung und Leitung) | gering bis mittel: Gekürzte Sicht anderer Rollen bleibt durch Rückfüllung geschützt. Eine Zusammenführung je Eigenschaft kann eine fachlich unstimmige Kombination ergeben (von aus A, bis aus B), die keiner so wollte. | Geeignet für Planung und Leitung, wenn `von`/`bis` als **eine** Einheit gelten (Zeitraum). Das braucht eine kleine Regel „gekoppelte Eigenschaften“, die es heute nicht gibt. Bis dahin mit Vorbehalt. |
| `anfragen` | **K** `uid("r")`.<br>**V** verschachtelt: `interessenten[]`, `freigaben[]` (Genehmigungsstufen).<br>**R** neueste vorne.<br>**L** Status (offen/genehmigt/abgelehnt/zurückgezogen) und Filtern beim Zurückziehen (`plan.js:436`).<br>**P** ja; `[R, WEG]`; Server-Zusammenführung `anfragenZusammen` nach Kennung (`rechte.mjs:268-317`) | mit Vorbehalt | mittel: Statusübergänge sind keine unabhängigen Eigenschaften (Genehmigung und Zurückziehen zugleich: `status` widerspricht ⇒ Frage; korrekt); `freigaben[]` als Ganzes; Q3 | Für Planung und Leitung möglich, wenn `status` und `freigaben` als gekoppelte Einheit gelten. Für Beschäftigte unnötig (Q3). |
| `wuensche` | **K** `uid("w")`.<br>**V** flach. **R** angehängt; der Server liefert `[...fremde, ...eigene]`.<br>**L** hartes Filtern.<br>**P** ja; `[NUR_EIGENE, WEG]`; Beschäftigte über `eigeneEintraege` (`rechte.mjs:491`) | ja | gering: Der Server ordnet um, aber das betrifft nur die fremde Reihenfolge (1.2, Regel 3). | Geeignet. Für Beschäftigte entstehen Konflikte nur zwischen eigenen Geräten. Den Rundweg mit der Umsortierung durch den Server vor der Freigabe testen (Q3). |
| `einspruenge` | **K** `uid("s")`.<br>**V** flach. **R** neueste vorne, **gekappt auf 500** (`plan.js:151`).<br>**L** kein Löschweg belegt.<br>**P** ja; `[NUR_EIGENE, WEG]`; `eigeneEintraege` | mit Vorbehalt | mittel: Q2 (Kappung) | Nach der Zusammenführung die Kappung erneut anwenden; sonst geeignet. |
| `ausschreibungen` | **K** `uid("as")`.<br>**V** `bewerbungen[]` **ohne Kennung** (Schlüssel `personId`).<br>**R** neueste vorne, gekappt 500.<br>**L** Status.<br>**P** in den Bewerbungen; `[R (eigene Bewerbungen), R (ohne Bewerbungen)]`; `ausschreibungenZusammen` (`rechte.mjs:333-345`) | nein | hoch: Bewerbungen verschiedener Personen auf dieselbe Ausschreibung sind *die* typische Gleichzeitigkeit, und `bewerbungen` als Ganzes ⇒ Frage, in der der fremde Wert Bewerbungen Dritter enthielte (in der Planer-Sicht vorhanden, für Beschäftigte gekürzt) | Nein. Bewerbungen brauchen einen eigenen Anhänge-Endpunkt oder die bestehende Server-Zusammenführung. |
| `selbstplanung` | **K** `uid("sp")` je Runde.<br>**V** `eintraege[]` **ohne Kennung** (Person+Datum), `nichtUebernommen[]`.<br>**R** neueste vorne, gekappt 24.<br>**L** Status.<br>**P** `[R, WEG]`; `selbstplanungZusammen` (`rechte.mjs:413-447`) | nein | hoch: Alle Teilnehmenden schreiben in `eintraege` derselben Runde ⇒ ständige Fragen je Runde | Nein; die Server-Zusammenführung bleibt maßgeblich. |
| `urlaubsrunde` | **Objekt oder null** (`{jahr, phase, frist, kontingent, wuensche[], …}`, `assistenz.js:170-171`) | nein (Form) | — | Nein. Die Unterliste `wuensche` (mit `uid("w")`) hat eine eigene Server-Zusammenführung (`rechte.mjs:347-351`). |
| `krankmeldungen` | **K** vom Server `km-…` (`krankmeldung.mjs:303`).<br>**V** `verlauf[]`.<br>**L** Status.<br>**P** ja; `[R (eigene), WEG]` | nein | — (Q4: die Sendung ist für jede Rolle wirkungslos, `rechte.mjs:1612-1619`) | Nein. Befund am Rand: Das Feld steht in `KERNFELDER`, obwohl der Server es immer verwirft. Ein Eintrag in `NUR_SERVER` wäre folgerichtig (Vorschlag, nicht umgesetzt). |
| `einarbeitung` | **Liste ohne Kennung** (Schlüssel Person+von, `begleitung.js:72-75`) | nein (Form) | — | Nein, solange es keine Kennung gibt. |
| `nachrichten` | **K** `uid("n")`.<br>**V** flach.<br>**R** neueste vorne, gekappt 400.<br>**L** Filtern bei Anonymisierung (`ausgaben.js:87`).<br>**P** ja; `[NUR_EIGENE, NUR_EIGENE]`; Beschäftigte ändern nur `gelesen` (`rechte.mjs:323-328`) | mit Vorbehalt | mittel: Q2; Anonymisierung muss als Löschung immer gewinnen (heute: Löschung gegen Änderung ⇒ Frage, „meins“ könnte eine anonymisierte Nachricht zurückschreiben) | Nur wenn Löschungen durch Anonymisierung nicht zur Wahl stehen. Bis dahin nein. |
| `notrufe` | **K** `uid("nr")`.<br>**V** `empfaenger[]`.<br>**R** neueste vorne, gekappt 200.<br>**L** `bestaetigt` statt Löschen.<br>**P** `[NUR_EIGENE, NUR_EIGENE]`; Beschäftigte legen nur an (`rechte.mjs:454-482`) | mit Vorbehalt | mittel: Q2; sicherheitsrelevant (Notruf darf nie als Frage hängen bleiben) | Nein, bis eine Regel „Anlage gewinnt immer“ für Notrufe besteht; heute ohnehin selten gleichzeitig. |
| `sondereinsaetze` | **K** `uid("se")`.<br>**V** `zugeteilt[]` (Personenkennungen).<br>**R** neueste vorne, gekappt 300.<br>**L** kein Löschweg belegt.<br>**P** `[R (nur zugeteilte), WEG]` | mit Vorbehalt | mittel: Q2; `zugeteilt` als Ganzes ⇒ zwei Zuteilungen zugleich = Frage | Wie `einspruenge`; die Vereinigung von `zugeteilt` erst bei Bedarf. |
| `unterschreitungen` | **K** `uid("u")`.<br>**V** flach; Freitext `grund` kann Namen enthalten.<br>**R** neueste vorne.<br>**L** kein Löschweg belegt.<br>**P** kein `personId`; `[R (ohne Entwurfstage), VOLL]` | ja | gering | Geeignet (nur anhängen). Geringer Nutzen. |
| `ansichten` | **K** `uid("v")`.<br>**V** `zustand` verschachtelt.<br>**L** hartes Filtern.<br>**P** **persönlicher Zuschnitt** je Person; `[NUR_EIGENE, NUR_EIGENE]`; nicht in `eigenesZusammen` | ja (eigene Einheit) | gering; persönliche Einstellungen, nicht Stammdaten | Geeignet und **getrennt** von Stammdaten (eigenes Kernfeld). Fragen dazu wie bei den Anzeigeeinstellungen als „betrifft nur die Darstellung“ kennzeichnen. Personen anderer Rollen sehen fremde Ansichten nicht (Sicht). |

### 3.3 Protokolle und Nur-Anhängen-Listen

| Feld | Datenstruktur | Eignung | Risiko | Empfehlung |
|---|---|---|---|---|
| `aenderungen` | **K** `uid("c")`; neueste vorne, gekappt 1200/800; Server ergänzt beim Speichern (`rechte.mjs:1428`); `[WEG, R]` | nein | Q2, Q4: Das Protokoll entsteht serverseitig | Nein. Protokolle gehören nicht in die Zusammenführung der Oberfläche (nur anhängen; ein eigener Anhängeweg wäre richtig). |
| `bestaetigungen` | **K** `uid("bs")`; nur anhängen, bestehende Einträge gelten immer wie gespeichert (`rechte.mjs:2296-2333`); `[WEG, R]` | nein | Der Server nimmt Bestehendes ohnehin nicht an | Nein (kein Nutzen; der Server ist schon maßgeblich). |
| `dienstbuch` | **K** `uid("db")`; neueste vorne; für die Schichtverantwortung unveränderlich (`rechte.mjs:871`); `[WEG, WEG]` | mit Vorbehalt | gering; inhaltlich nur anhängen | Möglich: Fremd angehängte Einträge kommen ohne Frage hinzu (Zeile „fremd angelegt“). Nutzen gering. |
| `uebergaben` | **K** `uid("u")`; `personen[]`, `ergaenzungen[]` ohne Kennung; unveränderlich, nur Ergänzungen (`stammdaten.js:126-141`); `[WEG, WEG]` | nein | `ergaenzungen` als Ganzes ⇒ zwei gleichzeitige Ergänzungen = Frage (eine ginge bei „fremd“ verloren, wenn falsch gewählt) | Nein; Ergänzungen bräuchten einen Anhängeweg. |
| `aushang` | **K** `uid("ah")`; neueste vorne (`branchen.js:146`); hartes Filtern; Name in `von`; `[VOLL, VOLL]` | ja | gering | Geeignet; geringer Nutzen. |
| `wachbuch` | **Objekt** `"Kennung|Tag"`; nur anhängen; Verfasser und Zeit setzt der Server (`modul-wachbuch.mjs:106-118`) | nein (Form) | — | Nein; Frage WB-1 „Dienstbuch erweitern oder eigenes Feld“ (`ENTSCHEIDUNGSLISTE.md`, `wp19-offene-fragen-agent.md`); der Schreibweg ist in `WB1-WACHBUCH-ENDPUNKT.md` beschrieben. |
| `aushaenge`, `checklisten`, `listeneintraege` | Altnamen; nur Startwerte `[]`/`{}` (`src/lib/mandant-anlage.js:68-69`), kein Schreiber; `[WEG, WEG]` | — | — | Keine Prüfung nötig (kein Schreibweg). |

### 3.4 Schlüssel-Wert-Sammlungen (Objekt mit zusammengesetzten Schlüsseln)

Diese Felder sind **keine Listen**. `eintraegeMischen` lehnt sie mit `unmischbar: "form"` ab. Sie hätten aber eine
natürliche feine Einheit, den Schlüssel, so wie die Zellfelder.

| Feld | Schlüssel → Wert | P | Eignung (Drei-Wege-Liste) | Empfehlung |
|---|---|---|---|---|
| `postenPlan`, `bereichsPlan`, `funktionsPlan` | `"Person|Tag"` → Kennung bzw. Abschnitte | ja; `[R, WEG]` | nein (Form) | Kandidaten für ein **Zellsegment** wie `abweichungen` (Server, compare-and-set je Schlüssel). Das wäre eine Serveränderung und ist nicht Teil von E-K1. |
| `bereitschaft` | `"Person|Tag"` → `{stufe, beginn, ende, inanspruchnahmen[]}`; abgeschlossene Monate unveränderlich | ja | nein (Form) | wie oben |
| `angeheftet` | `"Person|Tag"` → Stempel vom Server; Aufheben als Vermerk (`anheften.mjs`) | ja; `[WEG, WEG]` | nein | Nein (Server setzt die Stempel). |
| `rotationen` | `"Kennung|von"` → Eintrag mit `personId`, `einheitId` | ja; `[R, WEG]` | nein (Form) | Eine Zusammenführung je Schlüssel wäre möglich (der Schlüssel enthält die Kennung). Das Modul ist „geplant“, deshalb kein Bedarf. |
| `fahrzeiten` | `"Person|Datum"` → `{lenkzeit, unterbrechungen[] (Reihenfolge zählt), …}` | ja; `[NUR_EIGENE, WEG]`; nicht in `eigenesZusammen` | nein | Zellsegment-Kandidat. Hinweis: Das Feld steht nicht in `eigenesZusammen`. Ob Beschäftigte es über einen anderen Weg schreiben, ist nicht geprüft. Erst klären, wer schreibt. |
| `checks` | `"Person|Datum|Dienst"` → `{punktId: …}`; unveränderlich | ja; `[NUR_EIGENE, WEG]` | nein | wie `fahrzeiten` |
| `belegung`, `therapie` | `"Einheit|Datum|Schicht"` bzw. `"Einheit|Woche"` → Zahlen | keiner; `[VOLL, VOLL]` | nein (Form) | Zellsegment-Kandidat mit geringem Risiko (Sachdaten). |
| `planstaende` | `"JJJJ-MM"` → Abbild des Plans; nur mit plan.publish | `[VOLL, VOLL]` | nein | Nein. Ein Planstand ist ein unteilbares Abbild. |
| `freigaben` | `"JJJJ-MM"` → `{stand, zeit, durch}`; Entfernen nur org.edit, Server setzt sonst wieder ein (`rechte.mjs:1268-1300`) | `[VOLL, VOLL]` | nein | Nein (Server ist maßgeblich). |
| `notizen`, `tagesnotizen` | `"Tag|…"` → Liste mit `uid("nz")` bzw. nur Startwert | `[WEG, WEG]` | nein (Form) | Nein; bei Bedarf Zellsegment. |

### 3.5 Einstellungsobjekte und Einzelwerte

| Feld(er) | Struktur | Eignung | Empfehlung |
|---|---|---|---|
| `einstellungen` | Objekt, teils verschachtelt; Server stempelt einzelne Schlüssel und prüft sie (`rechte.mjs:1036-1209`); `[R, R]` | nein (Form) | Eine Zusammenführung je Schlüssel des Objekts wäre ein eigenes Verfahren („Objekt-Mischen“). Wegen der Serverstempel und der rechtlich wirksamen Schalter (Jugendschutz, Planfreigabe, Geo) ist das Risiko hoch. Nein. |
| `matrix` | Rolle → Liste von Rechten | nein (Form) | Nein. Rechte sind sicherheitsrelevant; die Frage je Kernfeld bleibt. |
| `zyklus` | `{wochen, tage[] (Index = Zyklustag), vorlage}` | nein | Nein. Die Position in `tage` trägt Bedeutung. |
| `tarifwerk` | Herkunftsangabe, gemeinsam ersetzt mit `einstellungen` und `zuschlaege` | nein | Nein (siehe `zuschlaege`). |
| `rollennamen`, `genehmigungsstufen`, `briefing`, `aufbewahrung` | kleine Objekte bzw. null (`betrieb.js:46,78-84`) | nein (Form) | Nein; seltene Leitungseinstellungen. Die Frage je Kernfeld genügt. |
| `lohnarten` | null oder Zuordnung; Betreiberstamm, immer gespeicherter Stand (`rechte.mjs:584,854`) | — | Befund am Rand wie `krankmeldungen`: in `KERNFELDER`, aber wirkungslos. |
| `name`, `branche`, `bundesland`, `einheitLabel`, `anker`, `zyklusLaenge`, `gruppen`, `versatzTageVon`, `einsatzorteGeaendertAm`, `einsatzorteGeaendertVon` | Einzelwerte (Text oder Zahl) | — | Ein Einzelwert ist schon die kleinste Einheit; die Frage je Kernfeld ist richtig. |

`personen` ist mit #700 umgesetzt und wird hier nicht erneut bewertet.

---

## 4 Ergebnis

Zusammenfassung der 72 Kernfelder ohne `personen`:

| Eignung | Felder |
|---|---|
| **ja** (Struktur und Semantik passen, Risiko gering) | `wuensche`, `aufgaben`, `unterschreitungen`, `aushang`, `ansichten` |
| **mit Vorbehalt** (benannte Bedingung vorher) | `einheiten`, `dienstarten`, `qualifikationen`, `kompetenzen`, `zuschlaege`, `standorte`, `einsatzorte`, `betriebsmittel`, `schichtmodelle`, `vorgaben`, `abwesenheiten`, `anfragen`, `einspruenge`, `nachrichten`, `notrufe`, `sondereinsaetze`, `dienstbuch`, `bereitschaftStufen`, `funktionsbereiche`, `pflegeNiveaus` |
| **nein** (Form, Semantik oder Server maßgeblich) | `objekte`, `ausschreibungen`, `selbstplanung`, `urlaubsrunde`, `krankmeldungen`, `einarbeitung`, `aenderungen`, `bestaetigungen`, `uebergaben`, `wachbuch`, alle Schlüssel-Wert-Sammlungen (3.4), alle Einstellungsobjekte und Einzelwerte (3.5) |
| ohne Schreibweg | `aushaenge`, `checklisten`, `listeneintraege` |

### Empfehlung (Vorschlag, keine Freigabe)

1. **Keine pauschale Ausdehnung.** Die „ja“-Felder bringen wenig Nutzen: Sie werden selten gleichzeitig bearbeitet, und für
   Beschäftigte führt der Server schon selbst zusammen. Die Felder mit dem größten Nutzen (`einheiten`, `dienstarten`,
   `abwesenheiten`, `anfragen`) haben alle einen Vorbehalt.
2. **Wenn erweitert wird, dann in dieser Reihenfolge:**
   - (a) `abwesenheiten` mit einer neuen kleinen Regel „gekoppelte Eigenschaften“ (`von`/`bis`, bei `anfragen`
     `status`/`freigaben`). Diese Regel wäre eine Erweiterung von `eintraegeMischen` mit eigenen Tests und Mutanten.
   - (b) `einheiten` und `dienstarten`, sobald der Server alle Verweise gegen Löschung schützt.
   - (c) `wuensche` und `ansichten` mit einem Rundwegtest gegen die Umsortierung durch den Server.
3. **Voraussetzungen, unabhängig von E-K1:**
   - Gestempelte Eigenschaften (Q4) müssen von jeder Zusammenführung ausgenommen sein.
   - Bei Listen mit Kappung (Q2) muss die Kappung nach der Zusammenführung erneut angewendet werden.
   - Zählende Kennungen (Q1, `objekte`) sollten auf Zufallskennungen umgestellt werden, bevor diese Felder in Frage kommen.
4. **Schlüssel-Wert-Sammlungen** (Postenplan, Bereichsplan, Bereitschaft, Belegung …) eignen sich nicht für die
   Zusammenführung von Listen. Sie sind aber Kandidaten für ein **serverseitiges Zellsegment** wie `abweichungen`. Das wäre
   ein eigener, späterer Auftrag (Serveränderung).
5. **Befunde am Rand** (nicht umgesetzt): `krankmeldungen` und `lohnarten` stehen in `KERNFELDER`, obwohl der Server sie
   immer verwirft bzw. zurücksetzt. Ein Eintrag in `NUR_SERVER` würde den Teilweg ehrlicher machen (403 statt wirkungslos).
   `fahrzeiten`, `checks` und `ansichten` stehen für Beschäftigte als `NUR_EIGENE` in der Sicht, haben aber keinen Eintrag
   in `eigenesZusammen`. Ob Beschäftigte sie überhaupt speichern können, ist offen und sollte geprüft werden.

### Offene Entscheidungen (für die Entscheidungsliste)

- **E-K1a** Soll überhaupt weiter ausgedehnt werden (Empfehlung 1), und wenn ja, mit `abwesenheiten` und „gekoppelten
  Eigenschaften“ zuerst?
- **E-K1b** Sollen die Schlüssel-Wert-Sammlungen als Zellsegmente am Server geführt werden (eigener Auftrag)?
- **E-K1c** `krankmeldungen` und `lohnarten` in `NUR_SERVER` aufnehmen (technisch, ohne fachliche Wirkung)?

Bis zu diesen Entscheidungen bleibt alles wie es ist: `MISCHBAR = ["personen"]`, Teilspeicherung AUS.

### Vorläufige technische Entscheidung zu `anfragen` (Betreiberauftrag 18.12.2026, hinter Schalter)

Zu E-K1a hat der Auftrag „vollständige tatsächliche Nutzbarkeit“ eine umkehrbare technische Entscheidung verlangt, die offene Betreiberfrage
hält die Umsetzung nicht auf. Gewählt ist **nicht** die Drei-Wege-Zusammenführung mit gekoppelten Eigenschaften, sondern die einfachere,
sicherere Regel **je Antrag, der Stand des Servers gewinnt**: Hinter `CENTRIC_ANTRAG_SEGMENTWEISE` (Vorgabe aus, nur mit
`CENTRIC_TEILSPEICHERUNG`) prüft der Teil-PUT Änderungen an `anfragen` je Eintrag (`eintraege: { anfragen: [{ id, alt, neu }] }`).
Der Erwartungswert ist der Stand genau dieses Antrags (nicht der ganzen Liste, nicht Eigenschaft für Eigenschaft); Status, Freigaben
und Antwort bleiben dadurch gekoppelt. Weicht er ab, antwortet der Server 409 `TEILE_KONFLIKT` mit `konflikt.eintraege` und schreibt nichts;
die Oberfläche setzt den Antrag lokal auf den Stand des Servers, nennt die Entscheidung in einem Satz und schickt den Rest der Änderung
von selbst. Es gibt keine Frage „meins setzen“: Eine Entscheidung der Planung wird nie überschrieben. Voll-PUT und Teil-PUT liefern
denselben gespeicherten Antragsbestand (`pruefungen/antrag-segmentweise.test.js`). Rückweg: Schalter aus; Anträge gehen dann als ganze
Liste hinaus, und die Zusammenführung bleibt wie in diesem Dokument beschrieben. Die Entscheidung E-K1a selbst bleibt beim Betreiber.
