# F23 – Kontrollierter Löschweg: Entwurf und rechtliche Prüfvorlage (W179, Stufe 1)

Stand: 05.12.2026. Grundlage ist der Beschluss F23 in `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-05-0700.md`, Zeile 10. Die Ausgangsfrage steht im Morgenbericht `docs/berichte/2026-12-05/0700-MORGENBERICHT.md`, Zeile 214.
Diese Stufe enthält **nur Doku**. Code, Tests, Schalter und Betrieb sind unverändert.

**Unberührt bleiben:**
- `CENTRIC_DATENSCHUTZLAUF` bleibt `vorschau`.
- Das E-8-Bündel (Tag `e8-buendel-2026-12-05`) wird nicht angefasst.
- Alles hier folgt in einer späteren, eigenen Auslieferung.

**Fristen.** Alle Fristen in diesem Papier sind **nicht abschließend rechtlich bestätigt**. Die Zahlen sind Vorgaben oder Einstellungen des Betriebs, keine geprüften Rechtswerte. Die Prüfvorlage in Abschnitt 6 fragt sie ausdrücklich ab.

---

## 0. Kurzfassung

| Punkt | Heute (Ist) | Vorschlag (dunkel, hinter neuem Schalter) |
|---|---|---|
| (a) Ortsangaben | Der Löschlauf der Leitung wird **ganz** abgewiesen, sobald er Ortsangaben an Stempeln entfernen müsste. Der Datenschutzlauf würde sie im Modus `an` entfernen, bricht dabei aber still die Prüfsumme abgeschlossener Monate. | Eigener, serverseitiger Löschschritt nur für die Standortfelder. Zeiten und Kennzeichen bleiben. Prüfvermerk am Stempel und im Monatsverlauf, ohne Werte. |
| (b) Anonymisierung im abgeschlossenen Monat | Wird im Löschlauf der Leitung mit `MONAT_ABGESCHLOSSEN` abgewiesen, und zwar der ganze Lauf. Der Datenschutzlauf würde sie ausführen, aber Abschluss-Prüfsumme und Freigabe passen danach nicht mehr. | Anonymisierung als zulässige, protokollierte Änderung im abgeschlossenen Monat. Ein namensfreier **Ergebnisprüfwert** belegt das unveränderte Abrechnungsergebnis. |
| (c) Teilausführung | Eine einzige gesperrte Stelle sperrt den ganzen Lauf (alles oder nichts). | Sperre je Kategorie: Das Übrige wird gelöscht, das Gesperrte mit Grund und Anzahl gemeldet. |
| (d) Wiederherstellung | Das Löschbuch (S-4, dunkel) spielt Löschläufe nach einem Restore mit `raeumen(m, tag)` nach. Dabei werden aber weder gesperrte Kategorien noch Zurückgehaltenes beachtet. | Die neuen Schritte stehen in der reinen Rechnung und laufen beim Nachspielen identisch. Das Löschbuch merkt sich je Lauf die gesperrten Kategorien, nur als Codes. |

**Neuer Schalter:** `CENTRIC_LOESCHWEG_KONTROLLIERT`.
- Boolesch; gilt nur bei genau `true`.
- Vorgabe aus, Klasse `schalter-aus`.
- Er wird erst in Stufe 2 in `server/lib/schalter.mjs` und `docs/acc45/RELEASE-SCHALTER.json` eingetragen.
- Ist er aus, verhält sich alles bitgleich wie heute.

---

## 1. Ist-Stand (gemeinsame Grundlagen)

| Thema | Fundstelle |
|---|---|
| Vorgabefristen: Plandaten 24, Stammdaten 6 Monate nach Austritt, Gründe 3 Monate | `server/lib/aufbewahrung.mjs:85-89` |
| Harte Untergrenze Plandaten 24 Monate (§ 16 Abs. 2 ArbZG, § 17 Abs. 1 MiLoG, „angelehnt“) | `server/lib/aufbewahrung.mjs:91-97`, `:305-320` |
| Lohnunterlagen ohne Vorgabe, „Rechtsprüfung offen“; bis zur Bestätigung löscht kein Lauf | `server/lib/aufbewahrung.mjs:99-105`, `:128-135` |
| Standortfelder (`STANDORT_FELDER`) und `ohneStandort` | `server/lib/aufbewahrung.mjs:156-171` |
| Stichtag Standort = Frist der Gründe (`gruendeMonate`) | `server/lib/aufbewahrung.mjs:317` |
| Sperre je Kategorie bisher nur für vorläufige Regeln (S-8). `grund` sperrt Standort mit. | `server/lib/aufbewahrung.mjs:466-473` |
| Reine Rechnung `raeumen` (Standort entfernen `:686-688`, anonymisieren `:705-716`) | `server/lib/aufbewahrung.mjs:654` ff. |
| Löschregel AUFB-GRUND-01 (bestätigt), umfasst „Standort-Ergebnisse an Stempeln“ | `server/lib/loeschregeln.mjs:49-50` |
| Stempel ist Beleg; einzige Ausnahme: Standort nach `gruendeMonate`, nur durch den Datenschutzlauf | `server/lib/stempelintegritaet.mjs:3-10` |
| Schreibkette: Ändern oder Weglassen gestempelter Werte → 403 `STEMPEL_UNVERAENDERLICH` | `server/lib/stempelintegritaet.mjs:299-312`; `server/funktionen/daten.mjs:2141-2148` |
| Abschluss: `abdruck` = SHA-256 über **alle** Ist-Felder des Monats (`einstempeln`, `erfassung`, `istEingefroren`) | `server/lib/monatsabschluss.mjs:39-41`, `:229`, `:315-337` |
| Abgeschlossener Monat: jede Abweichung der Ist-Felder → 403 | `server/lib/monatsabschluss.mjs:1429` ff.; `server/funktionen/daten.mjs:2183-2187` |
| Eingefrorenes Ist trägt Personalangaben `nm` (Personalnummer, Name) | `server/lib/isteinfrieren.mjs:485` |
| Lohnexport-Bestätigung bzw. Korrektur verlangen `istAbdruck == abdruck`, sonst 409 `ABDRUCK_ABWEICHEND` | `server/lib/monatsabschluss.mjs:833-836`, `:1138-1140` |
| Löschlauf der Leitung: Vorschau und Ausführung prüfen die Sperren der Kette | `server/lib/loeschlauf.mjs:171`; `server/funktionen/daten.mjs:2064` |
| Sperrprüfung W149/W151: Stempel einzeln, dann `MONAT_ABGESCHLOSSEN` | `server/lib/loeschlauf-sperre.mjs:29-41`, `:63-75`, `:112-117` |
| Datenschutzlauf: Schalter `aus\|vorschau\|an`, Vorgabe `vorschau` | `server/lib/datenschutzlauf.mjs:32-35`; `server/lib/schalter.mjs:37` |
| Datenschutzlauf schreibt **ohne** die PUT-Kette (`raeumen`, dann `bestandSchreiben`) | `server/lib/datenschutzlauf.mjs:205`, `:223`, `:258` |
| Löschbuch (S-4): Kennungen per HMAC, Hashkette, außerhalb der Sicherung; Anwenden nur mit `CENTRIC_LOESCHBUCH=true` | `server/lib/loeschbuch.mjs:1-55`, `:70` |
| Nachspielen nach Restore: `raeumen(m, tag)` ohne `gesperrt` | `server/lib/loeschbuch.mjs:296-300` |

---

## 2. (a) Kontrollierter Löschweg für abgelaufene Ortsangaben

### 2.1 Ist

Fachlich ist der Löschweg vorgesehen: `raeumen` entfernt Standortfelder an Stempeln, deren Tag vor dem Stichtag `standort` liegt (`aufbewahrung.mjs:686-688`). Zeiten und Kennzeichen bleiben dabei (`ohneStandort`, `:166-171`). Zwei Wege führen dahin.

**Löschlauf der Leitung** (`POST /api/loeschlauf` bzw. das Speichern der Oberfläche):
- Der Rumpf läuft durch die Stempelprüfung, die ein fehlendes Originalfeld abweist (`stempelintegritaet.mjs:303-312`).
- Die Sperrprüfung zählt solche Stempel als `nurStandort` (`loeschlauf-sperre.mjs:40`). Die Vorschau meldet: „Nicht ausführbar … es wird nichts gelöscht“ (`:88-98`).
- Ergebnis: **Weder die Ortsangaben noch der übrige fällige Plan werden gelöscht** (F23, Morgenbericht Zeile 214).

**Datenschutzlauf, Modus `an`:**
- Er schreibt direkt (`datenschutzlauf.mjs:223`, `:258`) und würde die Felder entfernen.
- Liegt der Tag in einem **abgeschlossenen Monat**, ändert sich damit `einstempeln` und also `istAbdruck` (`monatsabschluss.mjs:315-337`).
- Ein späterer Lohnexport oder eine Korrektur dieses Monats endet dann mit 409 `ABDRUCK_ABWEICHEND` (`:833-836`, `:1138-1140`).
- Es gibt keinen Vermerk, dass sich der Abdruck berechtigt geändert hat. Das ist eine **unbemerkte Änderung** im Sinne des Beschlusses.
- Heute ist das ohne Wirkung, weil der Schalter auf `vorschau` steht.
- Das ist aus dem Code abgeleitet; in Stufe 2 wird es durch einen Test (T-a4) belegt.

### 2.2 Entwurf

Neuer, **serverseitiger** Schritt `standortLoeschen(m, heute)`, rein und Teil von `raeumen`. Er läuft nur bei `CENTRIC_LOESCHWEG_KONTROLLIERT=true`. Ist der Schalter aus, bleibt alles wie heute.

1. **Umfang.** Nur `STANDORT_FELDER`, oben und in `abschnitt2`, an Stempeln mit Tag vor `stichtage().standort`.
   - Nicht verändert werden: `start`, `ende`, `startAm`, `endeAm`, Kennzeichen, `markierungen`, `korrekturen`, `antraege`, `erfassung`, `istEingefroren` (außer `nm`, siehe (b)) und die Lohnzeilen.
2. **Voraussetzungen.**
   - Regel AUFB-GRUND-01 ist `bestaetigt` (`loeschregeln.mjs:49`).
   - Der Monat trägt keine Aufbewahrungssperre (künftig: Sperrvermerk, siehe Frage R-7).
   - Gültige Fristen; sonst wird der Betrieb übersprungen (fail-closed wie heute).
3. **Prüfvermerk am Stempel.** Neues Serverkennzeichen `standortGeloescht: "JJJJ-MM-TT"` (Tag der Löschung).
   - Es steht in `KENNZEICHEN` und ist damit nur vom Server setzbar (`stempelintegritaet.mjs`, Muster der übrigen Kennzeichen).
   - Kein Wert, keine Entfernung, kein Ort, kein Urteil.
   - Die Stempelprüfung erlaubt fehlende Standortfelder genau dann, wenn dieses Kennzeichen gesetzt ist und der Tag vor dem Standort-Stichtag liegt. Das schließt die heutige 403-Lücke im Löschlauf der Leitung.
4. **Prüfvermerk im abgeschlossenen Monat.** Neues Verlaufsereignis `art: "loeschung"` mit:
   - `{ id, am, wer: "system" | Leitung, regelId: "AUFB-GRUND-01", kategorie: "standort", anzahl, abdruck, ergebnis }`
   - `abdruck` ist die neue Prüfsumme. Der Eintrag `abdruck` des Abschlusses wird auf sie gesetzt.
   - `ergebnis` ist der unveränderte **Ergebnisprüfwert** (siehe 3.2). Er muss vorher und nachher gleich sein, sonst wird nichts geschrieben.
   - So bleibt der Lohnexport bestätigbar, und die Änderung ist sichtbar statt still.
5. **Datensparsamkeit, keine Rekonstruktion.**
   - Weder Vermerk noch Protokoll (`protokoll("loeschlauf", …)`), Spur, Löschbuch oder Verlaufsereignis enthalten Koordinaten, Entfernungen, Ortsnamen, Genauigkeit, Geo-Urteil oder einen Hash davon.
   - Gezählt wird nur die Anzahl je Betrieb und Monat.
   - Der neue `abdruck` ist ein Hash über die *verbleibenden* Daten. Der alte Abdruck im früheren Verlaufsereignis bleibt (siehe Frage R-5).
6. **Nachweis.**
   - Der Vermerk des Laufs nennt je Betrieb „n Standort-Ergebnisse entfernt (AUFB-GRUND-01, Stichtag TT.MM.JJJJ)“.
   - Die Leitung sieht dasselbe in der Löschlauf-Vorschau.

---

## 3. (b) Anonymisierung ausgeschiedener Personen in abgeschlossenen Monaten

### 3.1 Ist

- `raeumen` anonymisiert fällige Personen (`aufbewahrung.mjs:705-706`). Dabei werden auch die Personalangaben `nm` im eingefrorenen Ist ersetzt (`:707-716`).
- `istEingefroren` gehört zu den Ist-Feldern (`monatsabschluss.mjs:229`). Im abgeschlossenen Monat folgt daraus:
  - **Löschlauf der Leitung:** `MONAT_ABGESCHLOSSEN` (`loeschlauf-sperre.mjs:75`) sperrt den ganzen Lauf (`daten.mjs:2183-2187`).
  - **Einzelanonymisierung in der Oberfläche** (`src/app/aktionen/ausgaben.js:93`, `src/ansichten/datenschutz.jsx:133`): Dasselbe Speichern führt in dieselbe Absage.
  - **Datenschutzlauf `an`:** Er würde schreiben. Danach weichen `istAbdruck` und `exportFreigabe.zeilen` ab, weil die Lohnzeilen-Prüfsumme die Namen enthält (`monatsabschluss.mjs:331-345`, `:883`). Das ergibt 409 bei Bestätigung oder Korrektur, wieder ohne Vermerk.
- Abgelegte Revisionen tragen Lohnzeilen mit Personalnummer und Namen. Sie werden nur mit der (noch ungeprüften) Lohnfrist entfernt und von der Anonymisierung **nicht** erfasst (`aufbewahrung.mjs:390-405`). Das ist eine Lücke, die die rechtliche Prüfung entscheiden muss (R-3).

### 3.2 Entwurf

1. **Zulässige Änderung.** Im abgeschlossenen Monat ist genau eine Änderung zulässig: der Ersatz von `nm` (und der Personalstammfelder) einer Person durch die Werte von `anonymisiere`. Voraussetzungen:
   - die Person ist fällig (Austritt + `stammdatenMonate`);
   - keine Aufbewahrungssperre (R-7);
   - der Schalter steht auf `true`.

   `abschlussWiderspruch` lässt diese Änderung zu, wenn der Server sie selbst erzeugt: Datenschutzlauf, `POST /api/loeschlauf` oder ein neuer Einzelweg. **Über das allgemeine Speichern nie.**
2. **Ergebnisprüfwert** `ergebnis`: SHA-256 über die Lohnzeilen **ohne** Namen und Personalnummer.
   - Inhalt je Zeile: Kennung der Person (`personId`, bleibt nach `anonymisiere` erhalten), Lohnart, Stunden, Monat; dazu die Ist-Zeiten je Person und Tag.
   - Er wird vor und nach der Anonymisierung gerechnet und muss **gleich** sein, sonst wird nichts geschrieben (fail-closed). Damit ist das abgerechnete Ergebnis nachvollziehbar unverändert.
3. **Prüfvermerk.** Verlaufsereignis `art: "loeschung"`, `kategorie: "anonymisierung"`, `anzahl` (Personen), `abdruck` (neu), `ergebnis`, `regelId: "AUFB-STAMM-01"`.
   - Keine Personenkennung im Klartext, kein Name.
   - Die Zuordnung zur Person steht nur im Löschbuch (HMAC, `loeschbuch.mjs:115-121`).
   - `abdruck` des Abschlusses und `exportFreigabe.zeilen` werden auf die neuen Werte gesetzt. Die alte Bindung bleibt über `ergebnis` prüfbar.
4. **Abgelegte Revisionen:** zwei Varianten, die rechtliche Prüfung wählt (R-3).
   - **B1:** Die Namen in `revisionen[].zeilen` werden mit anonymisiert. `ergebnis` bleibt gleich.
   - **B2:** Die Revisionen bleiben bis zur Lohnfrist unverändert, als Lohnunterlage.
   - Vorschlag: B1, weil der Ergebnisprüfwert die Nachvollziehbarkeit trägt.

---

## 4. (c) Teilausführung

### 4.1 Ist

`loeschlaufSperre` liefert die **erste** Sperre (`loeschlauf-sperre.mjs:112-117`). Die Ausführung wird abgewiesen, und dann wird nichts gelöscht (Vorschau: `loeschlauf.mjs:171`; Ausführung: `daten.mjs:2141-2148`, `:2183-2187`). Kategorien sperrt nur S-8 für vorläufige Regeln, und dort sperrt `grund` die Standortfelder mit (`aufbewahrung.mjs:466-473`).

### 4.2 Entwurf

1. **Kategorien.**
   - Bestehend: `plan`, `stamm`, `grund`.
   - Neu, getrennt: `standort` und `anonymAbgeschlossen` (Anonymisierung in abgeschlossenen Monaten).
   - Optional je Monat: `<kategorie>@JJJJ-MM`.
2. **Ablauf (rein, deterministisch).**
   - `raeumen` mit leerer Sperrmenge rechnen und die Sperrprüfung ausführen.
   - Bei einer Sperre die auslösende Kategorie bestimmen, z. B. Stempel nur Standort → `standort`, `MONAT_ABGESCHLOSSEN` → die Kategorie des abweichenden Feldes. Diese Kategorie kommt in die Sperrmenge, dann wird neu gerechnet.
   - Höchstens so viele Runden, wie es Kategorien gibt. Lässt sich eine Sperre keiner Kategorie zuordnen, wird **nichts** gelöscht (fail-closed wie heute).
3. **Meldung.** Vorschau und Ergebnis tragen `gesperrt: [{ kategorie, grund, anzahl }]`. `grund` ist der Text der Absage, aber ohne Schlüssel `personId|Tag`: nur Anzahl, Monat und Code. Beispiel: „Standort-Ergebnisse an 12 Stempeln (Monat 2026-03, abgeschlossen): Aufbewahrungssperre“.
4. **Bestätigung.** Die Kennung der Vorschau (`vorschauKennung`) schließt die Sperrmenge ein. Ändert sie sich, gibt es 409 `LOESCHLAUF_VORSCHAU_VERALTET` wie heute.
5. **Datenschutzlauf.** Er nutzt dieselbe Sperrmenge. Im Vermerk stehen gesperrte Kategorien unter `zurueckgehalten`, mit Grund und Anzahl.

---

## 5. (d) Schutz vor Wiederherstellung

### 5.1 Ist

- Das Löschbuch hält jede dokumentierte Löschung außerhalb der gesicherten Ablage fest. Das gilt für die Arten `person`, `loeschlauf` und `konto` (`loeschbuch.mjs:30-38`, `:70`).
- Vor der Freigabe eines Raums wird es angewandt (Serverstart, GET, In-App-Wiederherstellung; `:43-55`).
- Eigene Sicherung im stündlichen restic-Repository (`:22-24`). Ein Restore der Ablage setzt es nicht zurück.
- Das gilt nur mit `CENTRIC_LOESCHBUCH=true`, also heute dunkel.

**Befunde für F23:**
1. Das Nachspielen ruft `raeumen(m, tag)` **ohne** Sperrmenge auf (`loeschbuch.mjs:296-300`). Nach einem Restore könnten damit Kategorien gelöscht werden, die der ursprüngliche Lauf gesperrt oder zurückgehalten hatte (S-8, künftig (c)). Das Nachspielen löscht dann **mehr** als das Original. Abgeleitet aus dem Code; Test T-d3 in Stufe 2.
2. Die neuen Prüfvermerke aus (a) und (b) entstehen nur dann identisch, wenn sie Teil der reinen Rechnung sind. Sonst fehlen nach dem Nachspielen Vermerk und neuer `abdruck`, und der Monat stünde wieder auf `ABDRUCK_ABWEICHEND`.

### 5.2 Entwurf

1. Standortlöschung, Anonymisierung im abgeschlossenen Monat und die Prüfvermerke entstehen **in `raeumen`**. Das Nachspielen erzeugt also dieselben Kennzeichen und Ereignisse.
   - `am` ist der Tag des Löschbucheintrags, nicht der Tag des Restores.
   - `id` wird deterministisch aus Tag, Kategorie und Monat gebildet; dadurch ist das Nachspielen idempotent.
2. Der Löschbucheintrag `loeschlauf` bekommt ein Feld `ohne`: eine sortierte Liste der gesperrten Kategorie-Codes, ohne Daten.
   - Es geht in den MAC ein (`eintragKanonisch`, `loeschbuch.mjs:126`), deshalb bekommt das Buch eine neue `fassung`.
   - Alte Einträge ohne `ohne` behandelt das Nachspielen mit den damals gültigen Regeln, also ohne die neuen Kategorien.
   - Das Nachspielen übergibt `ohne` als Sperrmenge an `raeumen` und schließt so Befund 1.
3. In-App-Sicherungen und restic außer Haus bleiben, wie sie sind. Der Schutz greift bei der Raumfreigabe, nicht in der Sicherung.
   - Die Frage, wie lange gelöschte Ortsangaben in Sicherungen noch liegen dürfen (90 Tage In-App, restic nach `docs/BETRIEB-SICHERUNG.md`), geht an die rechtliche Prüfung (R-6).

---

## 6. Fragenliste für die rechtliche Prüfung

Alle Fristen sind **nicht abschließend rechtlich bestätigt**.

| Nr. | Frage |
|---|---|
| R-1 | Ist die Frist für Ortsangaben an Stempeln richtig an die Frist der Abwesenheitsgründe gekoppelt (Vorgabe 3 Monate, `aufbewahrung.mjs:317`), oder braucht sie eine eigene Frist? Gibt es eine Höchstfrist aus Zweckbindung (Art. 5 Abs. 1 lit. b, e DSGVO; § 26 BDSG bzw. Nachfolgeregelung)? |
| R-2 | Sind Ortsangaben am Stempel Teil der Arbeitszeitaufzeichnung (§ 16 Abs. 2 ArbZG, § 17 MiLoG), oder trennbare Zusatzdaten, die vor den Zeiten gelöscht werden dürfen? |
| R-3 | Dürfen Namen in bereits exportierten Lohnzeilen (abgelegte Revisionen) anonymisiert werden (Variante B1), oder sind sie bis zum Ende der Lohnfrist unverändert aufzubewahren (B2; § 147 AO, § 257 HGB, Lohnunterlagen)? Welche Lohnfrist gilt (heute ohne Vorgabe, `aufbewahrung.mjs:99-105`)? |
| R-4 | Genügt der namensfreie Ergebnisprüfwert (Kennung, Lohnart, Stunden, Monat, Ist-Zeiten) als Nachweis, dass das abgerechnete Ergebnis unverändert ist? |
| R-5 | Dürfen ältere Prüfsummen (`abdruck` in früheren Verlaufsereignissen), die über personenbezogene Daten gerechnet wurden, bestehen bleiben, oder sind sie ebenfalls zu entfernen bzw. zu ersetzen? |
| R-6 | Wie lange dürfen bereits wirksam gelöschte Daten in Sicherungen weiterbestehen (In-App 90 Tage, restic außer Haus), wenn ein Restore sie technisch nicht zurückbringt? |
| R-7 | Welche Sachverhalte begründen eine Aufbewahrungssperre (laufende Prüfung, Rechtsstreit, Behördenanfrage)? Wer setzt sie, mit welcher Höchstdauer und welchem Nachweis? |
| R-8 | Ist die Stammdatenfrist „6 Monate nach Austritt“ (Vorgabe, `aufbewahrung.mjs:87`) haltbar, gerade für abgeschlossene, exportierte Monate? |
| R-9 | Reicht der datensparsame Prüfvermerk (Tag, Kategorie, Regel, Anzahl, Prüfwerte) als Nachweis der Löschung nach Art. 5 Abs. 2 DSGVO, ohne Bezug zur einzelnen Person außer der HMAC-Kennung im Löschbuch? |
| R-10 | Darf der Betreiber (Auftragsverarbeiter) den Löschlauf automatisch ausführen (`CENTRIC_DATENSCHUTZLAUF=an`), oder nur auf Weisung des Betriebs? Wenn auf Weisung: Genügt die Fristeinstellung des Betriebs als Weisung? |

---

## 7. Aufwand (Stufe 2, test-first, dunkel)

| Paket | Inhalt | Aufwand |
|---|---|---|
| S0 | Schalter `CENTRIC_LOESCHWEG_KONTROLLIERT` (`schalter.mjs`, `RELEASE-SCHALTER.json`, Betriebshandbuch); Test, dass aus = heute (Differenzial gegen `raeumen`) | 0,5 T |
| A | Standortschritt in `raeumen`, Kennzeichen `standortGeloescht`, Ausnahme in der Stempelprüfung, Verlaufsereignis und neuer `abdruck` | 1,5 T |
| B | Anonymisierung im abgeschlossenen Monat, Ergebnisprüfwert, Ausnahme in `abschlussWiderspruch` nur für serverseitige Wege; Revisionen nach Entscheid R-3 | 2 T |
| C | Kategorien `standort` und `anonymAbgeschlossen`, iterative Sperre, Meldung, Vorschau-Kennung | 1,5 T |
| D | Löschbuch: Feld `ohne`, neue `fassung`, Nachspielen mit Sperrmenge, Altfassung lesbar | 1,5 T |
| Doku | `SICHERHEIT.md`, `docs/legal/`, Betriebshandbuch, Nachtrag in diesem Papier | 0,5 T |
| **Summe** | | **etwa 7,5 Personentage** |

Nicht enthalten: Oberfläche (nur die vorhandene Vorschau zeigt die Meldung, keine neuen Komponenten) und Umstellung von `CENTRIC_DATENSCHUTZLAUF`, die eine eigene ausdrückliche Freigabe braucht.

---

## 8. Testplan (Stufe 2)

Rahmen:
- feste Uhr (`vi.useFakeTimers` und `setSystemTime`);
- nur synthetische Daten;
- `--maxWorkers=2`;
- neue Dateien in `pruefung:querschnitt` eintragen;
- vor der Meldung `prozess-wachen` laufen lassen;
- keine Kurzliterale ≤3 Zeichen ausschließen.

Die Tests mit dem Kennzeichen „rot heute“ werden zuerst geschrieben und schlagen vor der Umsetzung fehl.

| Test | Erwartung |
|---|---|
| T-0 | Schalter aus: `raeumen`, Löschlauf und Datenschutzlauf-Vorschau bitgleich zu heute (Differenzial über eine Bestandsmatrix) |
| T-a1 | Stempel mit Standort vor dem Stichtag: Standortfelder weg, alle übrigen Felder gleich (tief verglichen), Kennzeichen gesetzt |
| T-a2 | Stempel nach dem Stichtag oder mit gesperrter Regel: unverändert |
| T-a3 | `POST /api/loeschlauf` mit fälligen Standorten: 200, Standort entfernt, kein 403 (rot heute) |
| T-a4 | Abgeschlossener Monat: nach dem Lauf `istAbdruck == abdruck`; Lohnexport bestätigbar (rot heute: 409 `ABDRUCK_ABWEICHEND`) |
| T-a5 | Kein Ortswert (Koordinate, Entfernung, Ortstext, Urteil) in Vermerk, Protokoll, Spur, Löschbuch, Verlaufsereignis; Suche über alle geschriebenen Dateien ergibt 0 Treffer |
| T-a6 | Über das allgemeine Speichern lassen sich Standortfelder weiter nicht löschen und das Kennzeichen nicht setzen (403) |
| T-b1 | Ausgeschiedene Person im abgeschlossenen, exportierten Monat: anonymisiert, `ergebnis` vorher = nachher, Verlaufsereignis vorhanden (rot heute: `MONAT_ABGESCHLOSSEN`) |
| T-b2 | Manipulierter Fall: Ein Stundenwert ändert sich mit → nichts geschrieben (fail-closed) |
| T-b3 | Einzelanonymisierung über PUT im abgeschlossenen Monat bleibt 403; nur der serverseitige Weg ist zulässig |
| T-b4 | Kein Name und keine Personalnummer im Vermerk oder Verlaufsereignis |
| T-c1 | Gesperrte Kategorie `standort` (Aufbewahrungssperre): Plan- und Stammdaten werden trotzdem gelöscht, Meldung mit Grund und Anzahl (rot heute: nichts gelöscht) |
| T-c2 | Nicht zuordenbare Sperre: nichts gelöscht (wie heute) |
| T-c3 | Die Vorschau-Kennung ändert sich mit der Sperrmenge; eine veraltete Bestätigung → 409 |
| T-d1 | Löschung, dann älteres Abbild zurückspielen, Raum freigeben: Standort weg, Person anonym, Vermerk und `abdruck` identisch zum Original |
| T-d2 | Nachspielen zweimal: idempotent (gleicher Bestand, gleiche Verlaufs-`id`) |
| T-d3 | Ursprünglicher Lauf mit gesperrter Kategorie, dann Restore: Das Nachspielen löscht diese Kategorie **nicht** (rot heute, Befund 5.1/1) |
| T-d4 | Löschbuch alter Fassung bleibt lesbar und prüfbar; Siegel und Kette sind intakt |

---

## 8a. Nachtrag Stufe 2, Schritt A (Befunde, test-first)

**T-d3 (`pruefungen/w179-loeschbuch-sperrmenge.test.js`): bestätigt, kein Fix.**
- Ein Datenschutzlauf mit Sperrmenge (S-8, heute `planerRueckgaengig` vorläufig) hält den Datensatz zurück. Das Nachspielen nach einem Restore löscht ihn trotzdem (`it.fails`).
- Der Löschlauf der Leitung rechnet ohne Sperrmenge und wird genau wiedergegeben (grüne Kontrolle).
- **Wirkung live, in ALT `5a1dca7b` und auf dem Rückweg (§13.3): keine.**
  - Das Nachspielen läuft nur mit `CENTRIC_LOESCHBUCH=true` (`loeschbuch.mjs:552`, `:583`, `:621`; `daten.mjs:1776`). Live ist das aus, und §13.3 setzt „Schalter wie live“ voraus.
  - Ein Datenschutzlauf mit Sperrmenge schreibt nur im Modus `an`; live steht `vorschau`, also gibt es keinen Eintrag.
  - ALT und das E-8-Bündel haben denselben Code (`raeumen(m, tag)` in Zeile 299).
- **Warum kein Fix jetzt:** Der Eintrag weiß nicht, ob ein Lauf der Leitung (ohne Sperrmenge) oder ein Datenschutzlauf (mit) ihn schrieb.
  - Pauschal mit `gesperrteArten` nachzuspielen, brächte nach einem Restore Daten zurück, die die Leitung gelöscht hat.
  - Die eindeutige Lösung ist das Feld `ohne` im Eintrag (5.2 Nr. 2). Das bedeutet eine neue Buchfassung und ist Teil von (d).
- **Bedingung:** `CENTRIC_LOESCHBUCH` erst nach (d) einschalten, solange `CENTRIC_DATENSCHUTZLAUF=an` möglich ist.

**T-a4 (`pruefungen/w179-abdruck-datenschutzlauf.test.js`): bestätigt, nur Wächter.**
- `raeumen` entfernt Standort-Ergebnisse in einem abgeschlossenen Monat; danach weicht `istAbdruck` vom Abdruck des Abschlusses ab (`it.fails`).
- Ein grüner Wächter pinnt die Vorgabe `vorschau`. Es gibt keinen Umbau.

## 8b. Nachtrag Stufe 2, Teil (c) Teilausführung (dunkel)

Teil (c) ist umgesetzt, aber nur für `POST /api/loeschlauf`, und zwar mit `CENTRIC_LOESCHWEG_KONTROLLIERT=true` (und, wie bisher, `CENTRIC_TEILSPEICHERUNG=true`).

**Kern.** `loeschlauf-sperre.mjs` → `loeschlaufTeilplan`, `abschlussKategorie`.
- **Zuordenbar sind nur zwei Kategorien:**
  - `standort`: Stempel, an denen sich ausschließlich Standortfelder ändern;
  - `stamm`: im abgeschlossenen Monat ändert sich nur `nm` des eingefrorenen Ist.
- **Ablauf:** Die gesperrte Kategorie kommt in die Sperrmenge von `raeumen`, dann wird neu gerechnet.
- **Alles andere ist nicht zuordenbar:** Dann gilt die bisherige Absage, und es wird nichts gelöscht.
- **Neu in `aufbewahrung.mjs`:** Die Sperrmenge kennt `standort` allein. Bisher ging das nur zusammen mit `grund`.

**Vorschau und Ausführung** (`loeschlauf.mjs`, `daten.mjs`):
- Die Antworten tragen `gesperrt: [{ kategorie, code, anzahl, monate, grund }]`; die Warnung beginnt mit „Teilweise ausführbar.“ Ohne Schlüssel „Person|Tag“, ohne Werte.
- Die Kennung schließt die Sperrmenge ein. Ohne Sperre bleibt sie bitgleich zu bisher.
- Die Bestätigung bekommt dieselbe Kette wie die Vorschau, aber nur mit Schalter.

**Ohne Schalter** bleibt alles wie W149/W151: nicht ausführbar, 403, nichts gelöscht.

**Nicht umgesetzt:**
- Das Speichern der Oberfläche (`PUT /api/bestand`) bleibt alles oder nichts.
- Der Datenschutzlauf bekommt keine Teilausführung; er schreibt ohne die Kette.

**Test:** `pruefungen/w179-teilausfuehrung.test.js`, 12 Fälle. Auf dem Stand vor (c) schlagen 7 davon fehl, die 5 Fälle „wie bisher“ sind grün.

**Wichtig vor einer Aktivierung.** Ein teilweise ausgeführter Lauf wird heute im Löschbuch nur mit seinem Tag vermerkt. Das Nachspielen nach einem Restore (mit `CENTRIC_LOESCHBUCH=true`) würde die zurückgehaltene Kategorie löschen. Das ist Befund T-d3; Teil (d) schließt ihn.
- Deshalb `CENTRIC_LOESCHWEG_KONTROLLIERT` nicht ohne (d) einschalten.

## 8c. Nachtrag Stufe 2, Teil (d) Wiederherstellungsschutz (dunkel)

**Umgesetzt** (Abschnitt 5.2 Nr. 2):
- **Vermerk am Betrieb:** `raeumen` bekommt die Option `sperrVermerk`. Damit steht die Sperrmenge als Codes in `aufbewahrung.zuletztGesperrt`; der nächste Lauf ohne Sperre trägt sie nicht weiter.
  - Gesetzt wird sie von der Teilausführung (c) und vom Datenschutzlauf (S-8-Sperre), beim Datenschutzlauf nur mit `CENTRIC_LOESCHWEG_KONTROLLIERT=true`. Ins Löschbuch gelangt sie nur mit diesem Schalter und nur von diesen Serverwegen. Mitgeschickte Werte verwirft der Server (Korrektur X).
- **Löschbuch:** Der Eintrag `loeschlauf` übernimmt die Sperrmenge als Feld `ohne`. Das sind nur Codes aus `OHNE_CODES` (= `SPERR_CODES`), sortiert und eindeutig; das Feld steht im MAC.
- **Altbestand:** Ein Eintrag ohne `ohne` ist bitgleich wie bisher (gleicher Kanon, gleicher MAC). Die `fassung` bleibt.
- **Nachspielen** nach einem Restore rechnet mit `ohne` als Sperrmenge. Ohne `ohne` gilt das bisherige Verhalten.
- `ohneWirkung` zählt den Vermerk nicht als Löschung.

**Test:** `pruefungen/w179-loeschbuch-ohne.test.js`. Auf dem Stand vor (d) schlagen 6 von 7 Fällen fehl. Abgedeckt sind:
- die Bausteine;
- das Nachspielen gleich dem Original für den Datenschutzlauf mit S-8 (das schließt T-d3 mit Schalter);
- die Teilausführung über HTTP;
- „ohne Schalter bitgleich“;
- der Datenschutzlauf im Modus `an` nur auf einer Wegwerfablage.

T-d3 in `w179-loeschbuch-sperrmenge.test.js` bleibt rot. Das ist richtig so: Ohne Schalter wird keine Sperrmenge vermerkt.

**Rückweg-Hinweis.** ALT `5a1dca7b` kennt `ohne` nicht.
- Ein Buch, das einen Eintrag mit `ohne` trägt, prüft dort nicht (anderer MAC). Mit `CENTRIC_LOESCHBUCH=true` antwortet ALT dann fail-closed mit 503.
- Solche Einträge entstehen nur mit `CENTRIC_LOESCHWEG_KONTROLLIERT=true` und nur auf den Serverwegen. In der ersten Fassung von (d) galt das nicht: Ein Client konnte `ohne` einschleusen. Korrigiert mit Korrektur X, siehe unten.
- Deshalb nach dessen Aktivierung nur zurück auf einen Stand, der `ohne` kennt, oder mit der Ausnahme des Betreibers (`werkzeug/loeschbuch-ausnahme.mjs`).

**Korrektur X (Opus zu (c) und (d)).**
1. **Einschleusung (MITTEL).** In der ersten Fassung übernahm `loeschungenAusSchreiben` den Vermerk `aufbewahrung.zuletztGesperrt` aus jedem Schreibweg, auch ohne Schalter. Ein voller PUT oder ein Teilweg mit allen Codes und neuem `zuletztGeraeumt` erzeugte damit ein server-signiertes `ohne`; nach einem Restore wäre Gelöschtes zurückgekommen. Jetzt gilt:
   - `rechte.mjs` (`abgeleiteteEntfernen`) verwirft den Vermerk auf beiden Seiten des Zusammenführens, also für PUT, Teilweg und Löschlauf.
   - Die Teilausführung setzt ihn nach dem Zusammenführen aus ihrer eigenen Rechnung wieder (`daten.mjs`).
   - `loeschungenAusSchreiben` übernimmt `ohne` nur mit `{ ohne: true }`. Das setzt `bestand.mjs` nur, wenn der Schreibvorgang `sperrVermerk` trägt (Löschlauf der Leitung, Datenschutzlauf) und `CENTRIC_LOESCHWEG_KONTROLLIERT=true` ist.
   - Ohne Schalter hat jeder Eintrag die bisherige Form, also bytegleich.
   - Folge auch ohne Schalter: Ein mitgeschicktes `zuletztGesperrt` wird nicht mehr gespeichert. Vorher wirkte es nicht, wurde aber abgelegt.
2. **Zweiter Lauf am selben Tag (NIEDRIG).** Ein Serverlauf am selben Tag mit geänderter Sperrmenge wird jetzt gebucht. Das Ziel trägt dafür die Sperrmenge mit; Einträge ohne `ohne` haben das bisherige Ziel. Das Nachspielen rechnet je Tag mit der Schnittmenge der Sperrmengen, also mit dem, was am Ende des Tages gelöscht war. Dieselbe Sperrmenge erzeugt keinen zweiten Eintrag.
3. **Test:** `pruefungen/w179-ohne-einschleusung.test.js` mit 8 Fällen: PUT und Teilweg, jeweils mit und ohne Schalter, mit echtem Löschbuch in einem Wegwerf-Zustand; dazu der Serverweg und der zweite Lauf. Vor der Korrektur schlugen 6 davon fehl.
   - Der Helfer `nachspielen` in `w179-loeschbuch-ohne.test.js` bucht jetzt wie der Serverweg (`{ ohne: true }`). Das ist eine API-Änderung, keine abgeschwächte Erwartung.

**Neuer Befund aus (d), rot** (`it.fails` in `w179-loeschbuch-ohne.test.js`):
- Der Löschlauf der Leitung läuft durch die Schreibkette, und die löscht eingefrorenes Ist jenseits der Frist nie (`daten.mjs`, „entfernt nur der tägliche Datenschutzlauf“). Das Nachspielen rechnet `raeumen` direkt und entfernt es.
- Nach einem Restore ist damit mehr gelöscht als im Original. Die Daten sind allerdings nach Frist fällig.
- Wirkung nur mit `CENTRIC_LOESCHBUCH=true`, also live keine.
- Mögliche Lösung: einen Code `istEingefroren` in `ohne` für Läufe über die Kette. Das ist offen, Entscheidung beim Koordinator.

**Korrektur Y (Opus zum Delta X).**
1. **Restore zweimal (MITTEL, Regression aus X).** Das Ziel trägt seit X die Sperrmenge. Das Nachspielen schreibt den Bestand ohne `sperrVermerk`, und dabei wurde derselbe Lauf ein zweites Mal gebucht, ohne `ohne` und mit anderem Ziel. Beim nächsten Restore war die Schnittmenge des Tages leer, und das Zurückgehaltene wurde gelöscht (aus `ohne=["standort"]` wurde `raeumen` ohne Sperre).
2. **Behebung:**
   - `loeschungenAusSchreiben` markiert Buchungen vom Serverweg (`serverweg: true`, wird nicht gespeichert).
   - `eintragAnhaengen` bucht einen Löschlauf ohne diese Marke nicht, wenn der Betrieb für denselben Tag schon einen Lauf im Buch hat. Eine Buchung ohne Serverweg an einem schon gebuchten Tag ändert die Sperrmenge also nicht.
   - Ohne Schalter trägt kein Eintrag `ohne`. Dann haben alle Läufe eines Tages dasselbe Ziel, und die bisherige Zielgleichheit greift schon: bytegleich.
3. **Test:** `pruefungen/w179-restore-zweimal.test.js`.
   - Server-Restore zweimal hintereinander (ältere Ablage, `loeschbuchStart`), mit Schalter (Teilausführung, `ohne=["standort"]`) und ohne Schalter (Buch bytegleich, ein Eintrag in alter Form).
   - Dazu ein reiner Fall zu `eintragAnhaengen`.
   - Vor der Behebung schlugen der Fall mit Schalter und der reine Fall fehl.
   - In `w179-ohne-einschleusung.test.js` ist die erwartete Ausgabe des Serverwegs um `serverweg: true` erweitert. Das ist eine API-Erweiterung, keine abgeschwächte Erwartung.
4. **Offen (NIEDRIG, `it.fails`):** Ein Löschlauf über das Speichern (PUT) am selben Tag nach einer Teilausführung bleibt ungebucht. `loeschungenAusSchreiben` schlägt für den Clientweg nur einen späteren Tag vor. Das folgt nicht aus Y.
   - Über die Kette kann ein solcher Lauf die zurückgehaltenen Kategorien nicht löschen, wohl aber, was die Kette sonst löscht. Das fehlt nach einem Restore.
   - Mögliche Lösung: das Speichern bucht einen solchen Lauf als Serverweg mit der Sperrmenge des gebuchten Laufs. Entscheidung beim Koordinator.

## 8d. Nachtrag Stufe 2, Teil (a) Ortsangaben (W183, dunkel)

Umgesetzt hinter `CENTRIC_LOESCHWEG_KONTROLLIERT=true`. (b) ist nicht begonnen; sie hängt an R-3 und R-5.

**Kern** (`standortloeschung.mjs`; nach dem Importzyklus-Befund des Volllaufs aus `aufbewahrung.mjs` herausgelöst, damit `aufbewahrung.mjs` nicht von `monatsabschluss.mjs` abhängt. `aufbewahrung.raeumen` ist der bisherige Lauf und lehnt `standortKontrolliert` mit einem Fehler ab):
- `raeumen(m, heute, { standortKontrolliert: true })` rechnet erst den bisherigen Lauf mit zurückgehaltenem Standort und dann `standortLoeschen`. Dieselbe Rechnung läuft auf allen drei Wegen.
- `standortLoeschen` entfernt nur `STANDORT_FELDER`, oben und in `abschnitt2`, an Stempeln vor dem Standort-Stichtag.
  - Zeiten, `markierungen`, Korrekturen, Anträge, `erfassung` und `istEingefroren` bleiben. Der Test vergleicht tief.
  - Gesperrte Kategorien `grund` oder `standort` (S-8, `ohne`) halten weiter zurück.
- **Prüfvermerk am Stempel:** `standortGeloescht: "JJJJ-MM-TT"`, nur der Tag. Er ist Server-Kennzeichen in `stempelintegritaet.mjs`; über das Speichern lässt er sich weder setzen noch ändern (403).
- **Abgeschlossener Monat:** Die Prüfsumme bleibt über alle Ist-Felder gerechnet. Den Ausschluss der Ortsfelder aus dem Abdruck haben wir verworfen: Er hätte jeden bestehenden Abdruck verändert, und alle abgeschlossenen Monate stünden auf `ABDRUCK_ABWEICHEND`, oder es hätte eine neue Abdruckfassung gebraucht. Stattdessen gilt ein Prüfvermerk:
  - Der Eintrag `abdruck` wird auf die neue Prüfsumme gesetzt, ebenso `exportFreigabe.abdruck`, wenn sie zur alten passte.
  - Dazu kommt das Verlaufsereignis `{ id, art: "loeschung", am, wer: System, regelId: "AUFB-GRUND-01", kategorie: "standort", anzahl, abdruck, ergebnis, grund }`.
  - `ergebnis` ist ein Hash über die Ist-Daten des Monats ohne Standortfelder und ohne Prüfvermerk. Er muss vorher und nachher gleich sein, sonst wird in diesem Monat nichts gelöscht.
  - Das Ereignis enthält keinen Ort, keine Entfernung, kein Urteil und keinen Hash davon. Der alte Abdruck bleibt im früheren Abschlussereignis (R-5 offen).
  - Ein bestätigter Lohnexport (`lohnexport`) bleibt unverändert als Nachweis dessen, was ausgegeben wurde.
- **Fail-closed je Monat:** In diesen Fällen bleibt der Standort und wird als `standortZurueckgehalten` gezählt:
  - laufende Korrektur (die Korrekturfreigabe ist an den Fingerabdruck gebunden);
  - Prüfsumme schon vorher abweichend (eine frühere Abweichung wird nicht überdeckt);
  - Verlauf voll;
  - Ergebnisprüfwert verschieden.
- **Deterministisch:** `am` ist der Lauftag und `id` ergibt sich aus Tag und Verlaufslänge. Das Nachspielen erzeugt deshalb dasselbe Ereignis, und ein zweiter Lauf am selben Tag ändert nichts.

**Wege:**
- **Löschlauf der Leitung:**
  - Die Kette hält Standort weiter zurück; der Stempel ist für sie ein Beleg.
  - Danach führt `daten.mjs` den Schritt `standortLoeschen` am eigenen Betrieb aus, vor der Prüfung „ohne Wirkung“.
  - Standort erscheint nicht mehr unter `gesperrt` und nicht in der Sperrmenge. Das Löschbuch bucht den Lauf also ohne `standort` in `ohne`, und das Nachspielen löscht ebenso.
  - Die Vorschau-Kennung rechnet mit der Sperrmenge ohne Standort.
  - Bleibt ein Monat fail-closed, nennen Antwort und Protokoll die Zahl.
- **Datenschutzlauf** (Modus `an`, live `vorschau`): `raeumen` mit `standortKontrolliert`. Das schließt T-a4, aber nur mit Schalter. Ohne Schalter bleibt der Wächter `it.fails`.
- **Nachspielen** (`loeschbuch.mjs`): Mit Schalter dieselbe Rechnung mit dem Tag des Eintrags. Ohne Schalter bytegleich wie bisher.

**Ohne Schalter:** `raeumen` ohne Option ist bytegleich, ebenso Löschlauf (W149/W151: nicht ausführbar), Datenschutzlauf und Nachspielen. Das Kennzeichen kommt nicht vor. Einzige Folge ohne Schalter: der Text der Absage, falls ein Client das Feld erfindet („Kennzeichen eines Stempels setzt nur der Server“ statt „gestempelter Wert“). Beides ist 403.

**Test:** `pruefungen/w183-standort-loeschweg.test.js`, 15 Fälle.
- W184 (Hinweis des Koordinators): Ohne Schalter scheitert die bestätigte Ausführung an 403 `STEMPEL_UNVERAENDERLICH`, wie die Vorschau ankündigt, und es wird nichts geändert. Mit Schalter gelingt dieselbe Bestätigung (200): Die Standortfelder sind weg, oben und in `abschnitt2`. `start`, `startAm`, `ende`, `endeAm`, `markierungen`, `erfassung` und `istEingefroren` sind unverändert.
- Abgedeckt sind T-a1, T-a2, T-a4 und T-a5 (Ereignis und Bericht ohne Ortswert) sowie T-a6 (403).
- Lohnexport: Freigabe vor der Löschung, Bestätigung durch die zweite Person danach; Korrektur beginnbar, auch nach bestätigtem Export.
- Fail-closed rein und über HTTP; deterministisch und idempotent.
- HTTP mit und ohne Schalter; danach unverändert speicherbar (Stempelprüfung, `abschlussWiderspruch`).
- Datenschutzlauf `an` auf einer Wegwerfablage; Nachspielen identisch zum Lauf, mit `ohne=["standort"]` unverändert, ohne Schalter bytegleich.
- Vor der Umsetzung schlugen 6 von 11 fehl. Die zwei Fälle zu Datenschutzlauf und Nachspielen schlugen ohne ihre Verdrahtung fehl, der Fall „Prüfsumme schon abweichend“ über HTTP ohne die Zahl in der Antwort.

**Angepasste W179-Tests** (Begründung im Commit; keine Assertion abgeschwächt): Mit (a) ist Standort keine zurückgehaltene Kategorie des Löschlaufs mehr.
- `w179-teilausfuehrung`: Fälle `standort` und `beide` erwarten jetzt die Löschung mit Prüfvermerk. Die veraltete Kennung prüft der Fall `stamm`.
- `w179-loeschbuch-ohne`, `w179-ohne-einschleusung` und `w179-restore-zweimal` prüfen `ohne`, Nachspielen und „Restore zweimal“ mit der zurückgehaltenen Kategorie `stamm` (ausgeschiedene Person im abgeschlossenen Monat).
- Der Helfer `nachspielen` übergibt `standortKontrolliert` wie `loeschbuch.mjs`.

**ALT-Verträglichkeit (Rückweg auf `5a1dca7b`):** Abgeleitet aus dem Code von ALT. Relevant ist das nur, wenn der Schalter vor dem Rückweg je an war und Daten geschrieben hat; live ist er aus, §13.3 setzt „Schalter wie live“ voraus.
1. **Stempel mit `standortGeloescht`:** ALT kennt das Feld nicht als Kennzeichen (`KENNZEICHEN` = `markierungen`, `konfliktGrund`) und behandelt es wie ein Originalfeld.
   - Eine Kopie mit unverändertem Wert wird gespeichert.
   - Ändern, Erfinden oder Weglassen im unveränderten Monat ergibt 403, wie bei jedem Originalfeld.
   - Die Standortfelder kommen nicht zurück.
   - Erwartet: nichts Neues; der Stempel bleibt ein gültiger Beleg.
2. **Abgeschlossene Monate:** ALT rechnet `istAbdruck` gleich (gleiche `IST_FELDER`, gleiche Serialisierung). Die neu gebundene Prüfsumme passt also auch in ALT.
   - Lohnexport-Freigabe, Bestätigung und Korrektur gehen in ALT ohne `ABDRUCK_ABWEICHEND`.
   - ALT erwartet nur `abdruck == istAbdruck`, und das ist erfüllt.
3. **Verlaufsereignis `loeschung`:** Keine Logik in ALT wertet es aus; ausgewertet werden nur `abschluss`, `wiederoeffnung` und `korrektur-beginn`.
   - **Anzeige:** Die Oberfläche zeigt unbekannte Ereignisse als „abgeschlossen <Zeit> — <grund>“, in ALT und in NEU (`src/ansichten/monatsabschluss.jsx:141`). Der `grund` nennt die Löschung.
   - Das ist eine Anzeigelücke und offen. Die Datei ist durch `v4-3b-zeit` gepinnt und wurde nicht geändert.
4. **Löschbuch:** Das Format der Einträge ist unverändert, es gibt kein neues Feld.
   - Mit `CENTRIC_LOESCHBUCH=true` (live aus) würde ALT nach einem Restore mit `raeumen(m, tag)` nachspielen: Standort weg, aber ohne Prüfvermerk und ohne neue Prüfsumme.
   - Folge: In abgeschlossenen Monaten stünde dann `ABDRUCK_ABWEICHEND`, wie heute (Befund T-a4).
5. **Löschlauf und Datenschutzlauf in ALT:** Unverändert. An gelöschten Stempeln gibt es nichts mehr zu entfernen, also auch keine Sperre dafür.

**Offen:**
- ~~Die Anzeige des Ereignisses (siehe 3).~~ Behoben in W185 (§8e). In ALT bleibt die alte Anzeige.
- Der Bericht der Vorschau zählt fail-closed gehaltene Standorte mit. Antwort und Protokoll nennen die Zahl gesondert.
- R-1, R-2, R-5 und R-9 bleiben bei der rechtlichen Prüfung.

## 8e. Anzeige und Einschaltreihenfolge (W185, nur Vorbereitung)

**Anzeige** (`src/ansichten/monatsabschluss.jsx`): Das Ereignis `loeschung` erscheint als „Ortsangaben nach Aufbewahrungsfrist gelöscht (TT.MM.JJJJ)“.
- Nur der Tag aus `am`. Kein Freitext, kein Name, keine Prüfsumme, kein Ortswert, auch wenn das Ereignis fremden Text trüge.
- Die übrigen Ereignisse sind unverändert.
- Die Datei ist gepinnt; die Abweichung steht im Nachtrag `pruefungen/w185-nachtrag.mjs` (eine Stelle, die Rückrechnung ergibt die Basis `d724ee05` byte-gleich).
- Test: `pruefungen/w185-loeschung-anzeige.test.js`.

**Einschaltreihenfolge.** Es wird nichts eingeschaltet; das ist die Vorlage für eine Betreiberentscheidung. Jede Stufe erst nach Sicherung mit Wiederherstellungsprobe (`docs/BETRIEB-SICHERUNG.md`). Die Schalter gelten nur bei genau `true` bzw. `an` und brauchen eine Neuerzeugung des Containers.

| Stufe | Schalter | Voraussetzungen | Wirkung | Rückweg |
|---|---|---|---|---|
| 0 | keiner | W179, W183 und W185 sind zusammen live, nicht Teile davon, nicht im E-8-Bündel. `CENTRIC_TEILSPEICHERUNG=true` (der Weg `POST /api/loeschlauf` braucht ihn). Rechtliche Antworten zu R-1, R-2, R-5 und R-9. | keine | – |
| 1 | `CENTRIC_LOESCHWEG_KONTROLLIERT=true` | Stufe 0 | Teilausführung (c); Ortsangaben über den Löschweg (a) mit Prüfvermerk und neu gebundener Prüfsumme; Sperrmenge am Betrieb und als `ohne` im Löschbuch (d), das immer bucht. Der Datenschutzlauf bleibt `vorschau`. | Schalter auf `false`: wieder alles oder nichts (W149/W151). Geschriebenes bleibt gültig (Kennzeichen, Prüfsumme, Ereignis). Zum Rückweg auf ALT siehe unten. |
| 2 | `CENTRIC_LOESCHBUCH=true` | Stufe 1 aktiv. Ohne sie spielt das Nachspielen gesperrte Kategorien mit nach (T-d3) und entfernt Ortsangaben ohne Prüfvermerk (T-a4). Das Buch ist prüfbar; Ausnahmeweg und Betreibercode sind bereit. R-6. | Nach einem Restore werden Löschungen vor der Freigabe des Raums angewandt; ein nicht prüfbares Buch ergibt 503 bis zur Klärung. | Schalter auf `false`: Räume werden ohne Nachspielen freigegeben; schon Angewandtes bleibt. Nie mit diesem Schalter auf ALT zurück (siehe unten). |
| 3 | `CENTRIC_DATENSCHUTZLAUF=an` | Ausdrückliche Freigabe (Vorgabe `vorschau`). Stufe 1 aktiv; sonst bricht der Lauf still die Prüfsumme abgeschlossener Monate (T-a4). Stufe 2 empfohlen. R-10, R-7. | Täglicher Lauf löscht selbst; S-8-Sperren stehen im Vermerk und in `ohne`. | Schalter auf `vorschau`. |

**ALT-Grenzen beim Rückweg auf `5a1dca7b`** (§8c, §8d), nur wenn Stufe 1 je aktiv war:
- **Löschbuch:** ALT rechnet den MAC ohne `ohne` (`eintragKanonisch`). Ein Buch mit `ohne`-Einträgen ist für ALT nicht prüfbar.
  - Mit `CENTRIC_LOESCHBUCH=true` ergibt das 503 für alle Räume. Deshalb vor einem Rückweg Stufe 2 aus.
  - Auch mit `false` kann ALT keine neuen Löschungen ins Buch schreiben. Sie bleiben im Nachtrag der Ablage und gehen erst nach der Rückkehr auf NEU ins Buch.
- **Stempel:** ALT behandelt `standortGeloescht` wie ein Originalfeld (speicherbar, nicht änderbar). Die Ortsangaben kommen nicht zurück.
- **Abgeschlossene Monate:** ALT rechnet `istAbdruck` gleich; die neu gebundene Prüfsumme passt. Lohnexport und Korrektur gehen weiter.
- **Anzeige:** ALT zeigt `loeschung` als „abgeschlossen <Zeit> — <grund>“ (Text ohne Ortswerte).
- **Nachspielen in ALT** (nur mit `CENTRIC_LOESCHBUCH=true`, siehe oben): ohne Sperrmenge und ohne Prüfvermerk.

**Vor einer Aktivierung offen:**
- Rechtliche Prüfung: R-1, R-2, R-5, R-9 für (a); R-6 für Stufe 2; R-7 und R-10 für Stufe 3; R-3 und R-5 für (b).
- (b) ist nicht gebaut. Im abgeschlossenen Monat hält die Teilausführung `stamm` zurück.
- `it.fails` Y.3: Ein Löschlauf über das Speichern am selben Tag nach einer Teilausführung bleibt ungebucht.
- `it.fails` (d): Das Nachspielen entfernt eingefrorenes Ist, das die Kette behielt.
- Der Bericht der Vorschau zählt fail-closed gehaltene Ortsangaben mit.

## 8f. Nachtrag 18.12.2026: Löschlauf je Kategorie, Freischaltung für die Demobetriebe

Auf Betreiberauftrag (Produktion nur Demobetriebe, vorläufige einstellbare Fristen) ist der Löschweg bedienbar gemacht: `POST /api/loeschlauf` nimmt `kategorien` (`plan`, `stamm`, `grund`), nur mit `CENTRIC_LOESCHWEG_KONTROLLIERT=true`; nicht gewählte Kategorien sind gesperrt und gehen als `ohne` ins Löschbuch. Die Einschaltreihenfolge aus §8e bleibt (Stufe 0, dann Löschweg, dann Löschbuch, dann Datenschutzlauf `an` nur auf Anweisung); der Datenschutzlauf bleibt `vorschau`. Schritte, Vorprüfungen, Rückweg, betroffene Räume und die Probe mit Wegwerfserver: `LOESCHWEG-FREISCHALTUNG-1218.md`.

## 9. Abgrenzung

- `CENTRIC_DATENSCHUTZLAUF` bleibt `vorschau`. Eine Umstellung auf `an` braucht eine eigene ausdrückliche Freigabe (Beschluss F23).
- Live-Schalter, Produktion, E-8-Bündel und Rulesets bleiben unberührt. Neue Arbeit geht auf `acc45/steuerung-archiv` und gehört nicht zu E-8.
- Die Fristwerte werden nicht geändert. Bis zur rechtlichen Prüfung gelten sie als „nicht abschließend rechtlich bestätigt“.
