# Konzept: Datenmodell für Arbeitszeit-Ausnahmen (Ruhezeit, Tagesarbeitszeit, Ausgleich)

Stand: 2026-11-28 · Basis: `integration/release-v4` (18937995) · Art: Konzept- und Entscheidungsvorlage, **nur Dokumentation**.
Dieses Dokument ändert keinen Code und keinen bestehenden Schutzmechanismus. Es ist keine Rechtsberatung; alle
Rechtsaussagen sind Ausgangslage des Betreibers oder als **rechtlich offen** gekennzeichnet und vor jeder Umsetzung an
der Primärquelle und durch eine fachkundige Stelle (Betreiber, Fachanwalt) zu prüfen.

---

## 0. ENTSCHEIDUNGSBLOCK — FREIGABE OFFEN

> **Entscheidungsstand 2026-11-29** (Wortlaut in `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md`, Abschnitt „ENTSCHIEDEN 2026-11-29“, Nr. 8): Betreiber-Reihenfolge der Sicherheitsprioritäten: Ruhezeit-Prüfung bei fehlender oder ungültiger Einstellung absichern; unterschiedliche Berechnungen bei Zeitumstellungen untersuchen und vereinheitlichen; unbelegte Ruhezeitverkürzungen verhindern, rechtliche Ausnahmefälle separat modellieren. Änderungen mit rechtlichen oder erheblichen betrieblichen Auswirkungen benötigen vor der Produktivaktivierung eine gesonderte fachliche Prüfung. **E-A1 bis E-A5 (Datenmodell, Migration M1/M2/M3, Übergangsfrist) und R-1 bis R-10 bleiben FREIGABE OFFEN**; die Reihenfolge ist keine Auswahl des Migrationswegs und keine Produktionsfreigabe.

**Befund in einem Satz.** Der Rechenkern kennt keine belegte Ausnahmeregel: Die Zahl `einstellungen.ruhezeit` ist zugleich
„Vorgabe des Betriebs“ und – wenn kleiner als 11 – stillschweigend die neue gesetzliche Untergrenze; bei Einstellung 10
verschwinden alle Befunde für Ruhezeiten von 10 bis unter 11 Stunden in Planprüfung, Serverprüfung, Planer und Stempelprüfung
(nur der Verbessern-Modus rechnet bereits mit 11 h).

**Empfehlung (E-A1 … E-A5).**

| Nr. | Empfehlung | Alternativen | Freigabebedarf |
|---|---|---|---|
| E-A1 | Eigenes Datenobjekt **„Ausnahmeregel“** je Betrieb (Abschnitt 2) mit Rechtsgrundlage, Anwendungsbereich, Zahlenwert, maschinenprüfbaren Voraussetzungen, Ausgleichspflicht, Prüfbeleg, Status und Versionen. Wirkt nur bei Status `aktiv` **und** Prüfstatus `rechtlich_bestaetigt` **und** erfüllten Voraussetzungen. | (a) Einstellung `ruhezeit` beibehalten und nur einen Pflichttext verlangen (kein Nachweis, nicht empfohlen); (b) Ausnahmen als Variante der internen Vorgaben (`vorgaben.mjs`) – Vorgaben können heute nur **strenger** wirken und sperren nie, daher nicht geeignet. | Betreiber: Datenmodell und Rollen (wer beantragt, wer bestätigt). |
| E-A2 | `einstellungen.ruhezeit` bedeutet künftig **nur** die (strengere) Vorgabe des Betriebs (≥ 11 h). Die rechtliche Untergrenze ist immer 11 h, außer eine wirksame Ausnahmeregel setzt für Person, Tag und Anwendungsbereich einen anderen Wert. | (a) Einstellung unter 11 weiter als Untergrenze werten (Ist-Zustand); (b) Einstellung unter 11 technisch verbieten (bricht Bestandsdaten). | Betreiber: fachliche Bedeutung der Einstellung; Rechtsprüfung: keine. |
| E-A3 | **Migration M2** (Abschnitt 3.6): Betriebe mit Einstellung unter 11 bekommen einen Prüfhinweis; Ruhezeiten von dort bis unter 11 h erscheinen als bestätigungspflichtiger Befund „ohne belegte Ausnahme“ (kein Sperren, kein stilles Abschalten) bis zur Überführung in eine geprüfte Ausnahmeregel oder bis zum Ende einer Übergangsfrist; danach gilt 11 h als Rechtsgrenze. | M1 sofort streng (11 h sperrt ab Tag 1); M3 unverändert, nur Hinweis. | Betreiber: Wahl M1/M2/M3, Länge der Übergangsfrist. |
| E-A4 | **Ausgleichsverfolgung** als Liste offener Ausgleiche je Person (Verkürzung → Ausgleichspflicht mit Frist), Plan- und Ist-Sicht getrennt; ein nicht bewertbarer Ausgleich ist nie „erfüllt“. | Nur Zähler je Monat ohne Zuordnung (einfacher, aber nicht nachweisfähig). | Rechtsprüfung: Art und Umfang des Ausgleichs (Abschnitt 5.3, Fragen R-2 bis R-4). |
| E-A5 | Tagesarbeitszeit (über 10 h) und Ausgleichszeitraum § 3 werden **in dasselbe Modell** aufgenommen, die WP-22-Entscheidung „lange Dienste automatisch erlaubt, nur Hinweis“ bleibt bis zu einer neuen Entscheidung **unverändert**. | Tagesgrenze getrennt später behandeln. | Betreiber: ob WP-22 (Nutzerentscheidung 03.11.) neu bewertet wird. |

**Aufwand (Schätzung, nicht gemessen):** 15–27 Personentage technisch (Abschnitt 6.2), zuzüglich externer Rechtsprüfung
(nicht geschätzt). **SSOT:** Verweis in `WP-22` (Fachprüfungen auf dem Server); Umsetzung **Zuordnung offen** – kein
neues Paket angelegt (Abschnitt 6.3).

**Rechtlich offen (nicht beantwortet, Abschnitt 5.3):** R-1 bis R-10, u. a. Anwendungsbereich von § 5 Abs. 2 ArbZG je
Betriebsart, Art des Ausgleichs, Zulässigkeit und Grenzen tariflicher Abweichungen nach § 7 ArbZG, Übernahme durch nicht
tarifgebundene Arbeitgeber, Wirkung von Inanspruchnahmen aus Rufbereitschaft (§ 5 Abs. 3), Bezugszeitraum § 3
(6 Kalendermonate oder 24 Wochen).

---

## 1. Ist-Analyse (am Code verifiziert, Stand 18937995)

### 1.1 Wo `ruhezeit` gelesen und gesetzt wird

**Gesetzt (Schreibwege):**

| Ort | Wirkung |
|---|---|
| `src/ansichten/regelwerk.jsx:13`, `:59–60` | Feld „Mindestruhezeit zwischen Diensten in Stunden“, `type="number" step="0.5"`, **ohne Untergrenze**; `akt.setzeEinstellung` |
| `src/app/aktionen/betrieb.js:21` | `setzeEinstellung(k, v)` schreibt `einstellungen[k]` ohne Prüfung in den Betrieb (Vollweg) |
| `src/ansichten/mandantanlegen.jsx:28`, `:172` | Anlage eines Betriebs: Vorgabe 11, frei änderbar, ohne Untergrenze |
| `src/lib/mandant-anlage.js:33`, `:186` | `ruhezeit: f.ruhezeit \|\| 11` |
| `server/lib/leerbetrieb.mjs:155`, `src/lib/fachlogik.js:351` | Vorgabe 11 für neue/Demo-Betriebe |
| Server | Nach `git grep` keine Bereichsprüfung von `einstellungen.ruhezeit` im Schreibweg gefunden. `server/lib/schutzdurchsetzung.mjs:569` rechnet bei geänderten Einstellungen nur alle Einteilungen neu – mit dem **neuen** Wert. |

**Gelesen (Prüfwege):**

| Ort | Rechnung | Grenze |
|---|---|---|
| `server/lib/fachpruefung.mjs:45` | `RUHEZEIT_GESETZ = 11` | Konstante |
| `server/lib/fachpruefung.mjs:47–51` | `ruhezeitStufe(ruhe, einstellung)`: unter `min(11, Einstellung)` → „recht“, bis zur Einstellung → „achtung“ | **Einstellung < 11 senkt die Rechtsgrenze** |
| `server/lib/fachpruefung.mjs:516–528` | Einsatzprüfung je Einteilung (± 2 Tage) → Befund `ruhezeitGesetz` / `ruhezeitBetrieb` | über `ruhezeitStufe` |
| `server/lib/bestaetigungen.mjs:60`, `:62` | Katalog: `ruhezeitGesetz` „Ruhezeit unter 11 Stunden“, `§ 5 ArbZG`, sperrt; `ruhezeitBetrieb` Achtung, Bestätigung | Text nennt fest 11 h, auch wenn die Grenze 10 ist |
| `server/lib/schutzdurchsetzung.mjs:91–93` | `SERVER_REGELN` enthält beide Ruhezeitregeln: `ruhezeitGesetz` → 403, `ruhezeitBetrieb` → 409 ohne Bestätigung | über Fachprüfung |
| `server/lib/engine/einsatz.mjs:155` | `hindernisBefunde` übernimmt `ruhezeitGesetz`, `ruhezeitBetrieb`, `tagesgrenze` | über Fachprüfung |
| `server/lib/engine/befunde.mjs:91–106` | Planprüfung `pruefen`: `ruhe < m.einstellungen.ruhezeit` → Befund `ruhezeit`, Schwere `danger` nur unter 8 h (Darstellungsgrenze, keine Rechtsgrenze), sonst `warn`; mit `uhrversatz` (Zeitumstellung) | **Rohwert der Einstellung** |
| `server/lib/engine/planer.mjs:175–213` | `nachpruefen`: jede eigene Einteilung muss ohne Befund ab Achtung einsetzbar sein (`hindernisBefunde`) | über Fachprüfung |
| `server/lib/engine/planer-verbessern.mjs:15–20`, `:161–188` | Prüfstand `ruhezeit = max(11, Einstellung)`; `stufeVon`: Ruhezeit unter 11 → „gesetz“, 11 bis Einstellung → „muss“; `tagesgrenze` → „nichtBewertbar“; `ausgleichszeitraum` immer „nicht bewertet“ (`:44`, `:95`) | **einziger Weg mit fester 11-h-Grenze** |
| `server/lib/engine/ersatzfakten.mjs:89` | Near-Miss-Spielraum gegen `Einstellung \|\| 11` | Einstellung |
| `server/lib/zeitregeln.mjs:115–128` | Prüfung Stempel/Korrektur gegen bestätigte Nachbartage: `noetigRuhe = Einstellung \|\| 11` | Einstellung |
| `server/lib/regelwerk.mjs:247–260` | `ruhezeitStunden` (mit Zeitumstellung), `ruhezeitVerletzt(einst…)` gegen `Einstellung \|\| 11` | Einstellung |
| `src/lib/planhilfen.js:122`, `src/lib/selbstplanung.js:39–45` | Planungshilfe / Selbstplanung im Browser | Einstellung |
| `src/lib/fachlogik.js:855–857` | Schichtfolgen-Analyse (Zyklus) | Einstellung, ohne Zeitumstellung |
| `server/lib/br-auswertung.mjs:168` | BR-Zählwert `ruhezeitUnter11` | **fest 11** |
| `server/lib/modul-kontimodelle.mjs:219` | Hinweis „weniger als elf Stunden“ | **fest 11** |
| `server/lib/branchenkatalog.mjs:106–112` | `GETEILT-RUHE-01` (§ 5 Abs. 1, mindestens 11) – Prüfhinweis: „Abweichungen nach Tarif (§ 7 ArbZG) kennt die Regel nicht“ | fest 11 |
| `server/lib/import/schichtpruefung.mjs:24–26`, `:63` | Import-Schichtmodell: fehlende Grenze → Grundwert 11 h und Hinweis | Einstellung oder 11 |

Kommentarlage: `server/lib/regelwerk.mjs:240–245` beschreibt § 5 Abs. 2 und schließt „Der Betrieb hinterlegt den für ihn
geltenden Wert“ – genau diese Annahme ist ohne Nachweis nicht tragfähig. `server/lib/regelwerk.mjs:13–15` sagt dagegen,
Einstellungen dürften nur **strenger** sein. Beide Aussagen widersprechen sich.

### 1.2 Was bei Einstellung `ruhezeit = 10` passiert

| Weg | Ruhe 9,5 h | Ruhe 10,5 h | Bewertung |
|---|---|---|---|
| Planprüfung `pruefen` (`befunde.mjs:103`) | Befund `warn` | **kein Befund** | still abgeschaltet |
| Einsatzprüfung / Server (`fachpruefung.mjs:523`, `schutzdurchsetzung.mjs:92`) | `ruhezeitGesetz`, 403 | **keine Stufe, 200** | still abgeschaltet |
| Planer + `nachpruefen` | nicht eingeteilt | **eingeteilt** | Planer erzeugt 10–11-h-Ruhezeiten |
| Verbessern (`planer-verbessern.mjs:161–188`) | „gesetz“ | „gesetz“ (Prüfstand 11) | richtig, aber abweichend von allen anderen Wegen |
| Ersatz-Near-Miss (`ersatzfakten.mjs:89`) | Spielraum gegen 10 h | direkt einsetzbar | still abgeschaltet |
| Stempel/Korrektur (`zeitregeln.mjs:115`) | Meldung „nötig: 10 h, § 5 ArbZG“ | **keine Meldung** | still abgeschaltet; Text nennt § 5 bei 10 h |
| BR-Auswertung (`br-auswertung.mjs:168`) | gezählt | gezählt | fest 11, widerspricht der Planprüfung |
| Regelwerk-Ansicht (`regelwerk.jsx`) | – | – | zeigt nur „lockerer“ an, kein Prüfhinweis |

Es gibt keine Ausgleichsverfolgung, keine Prüfung der Betriebsart, keinen Nachweis und keine Protokollierung, dass eine
Ausnahme vorliegt. **Eine Einstellung unter 11 ist kein Nachweis einer zulässigen Ausnahme** (Betreiberentscheidung zu
Review #621, `planer-verbessern.mjs:15–20`).

### 1.3 Weitere Beobachtungen (nicht geändert; je fachlich zu prüfen)

- **B-1 Zeitumstellung uneinheitlich.** `befunde.mjs:102` und `regelwerk.mjs:254` rechnen den Uhrversatz ein, die
  Einsatzprüfung `fachpruefung.mjs:522` nicht (reine Differenz der Ortszeit-Fenster). In der Nacht der Umstellung im März
  meldet die Planprüfung 10 h Ruhe, die Serverprüfung sieht 11 h und sperrt nicht. `ersatzfakten.mjs:60` rechnet den
  Versatz nur wahlweise ein.
- **B-2 Fehlende Einstellung.** `befunde.mjs:103` vergleicht mit dem Rohwert: fehlt `einstellungen.ruhezeit` oder ist sie
  0, gibt es keinen einzigen Ruhezeitbefund (fail open). Die übrigen Wege fallen auf 11 zurück.
- **B-3 Texte.** `ruhezeitGesetz` heißt „unter 11 Stunden“ (`bestaetigungen.mjs:60`), wird bei Einstellung 10 aber erst
  unter 10 h ausgelöst.

### 1.4 Tarif-, Schichtmodell- und Branchenbausteine

| Baustein | Ort | Bezug zu Ausnahmen |
|---|---|---|
| Interne Vorgaben | `server/lib/vorgaben.mjs:28–35`, `:180–193` | Datenmodell mit `geltung` (betrieb/einheit/gruppe/personen), `gueltigAb/Bis`, `grundlage { art: hausregel \| betriebsvereinbarung \| tarif, fundstelle }`, `status` (entwurf/aktiv/inaktiv), Serverfelder `geaendertAm/Von`, `aktiviertAm/Von`, `version`. Wirken nur **zusätzlich** (Muss = Achtung, sperrt nie). Vorlage für Geltung und Grundlage, nicht für Lockerungen. |
| Regelstatus | `server/lib/regelstatus.mjs:6–36` | Kanonisches Schema `geprueft` (Quelle, Fundstelle, Fassung, gültig ab, Prüfzeitpunkt) / `vorlaeufig` (höchstens Hinweis) / `abgelaufen` / `zurueckgezogen`; unbekannt → `vorlaeufig`. **Wiederverwendbar** für den Prüfstatus. |
| Regelstand | `server/lib/regelwerk.mjs:43–56` | `REGELSTAND.version` steht in jedem Protokolleintrag. Eine Ausnahme muss ihre eigene Version zusätzlich tragen. |
| Tagesgrenze / Ausgleich | `regelwerk.mjs:282–284` (`HOECHST_TAG = 10`, `DURCHSCHNITT_TAG = 8`, `AUSGLEICH_WOCHEN = 24`), `:307` `ausgleichszeitraum`, `:336` `tagesgrenzeVerletzt`; `einstellungen.ausgleichWochen` (`src/ansichten/pruefung.jsx:34`, `src/lib/fachlogik.js:707`) | Der Ausgleichszeitraum ist ebenfalls frei einstellbar; ein Wert über 24 Wochen wäre dieselbe unbelegte Lockerung. Bezug nur „24 Wochen gleitend“, „6 Kalendermonate“ nicht abgebildet. |
| Ersatzruhe | `regelwerk.mjs:613–614` (14 / 56 Tage), `:628` `ersatzruhetage` (gierige Zuordnung nach engster Frist); `befunde.mjs:194–197` `ersatzruheMonatsweise` | Muster für die Zuordnung von Ausgleichen (Abschnitt 3.3). Abweichungen nach § 12 ArbZG kennt der Kern nicht. |
| Branchen | `server/lib/branchen.mjs:120` (pflege), `:141` (klinik), `:169` (sicherheit), `:215` (rettung) | Betriebsart ist als `branche` bekannt – Kandidat für die maschinenprüfbare Voraussetzung „Betriebsart“ (rechtlich offen, R-1). |
| Branchenmodule | `branchenkatalog.mjs:106–117` (geteilter Dienst), `:134–138` (`BEREIT-HOECHST-01`, Grenze trägt der Betrieb), `modul-kontimodelle.mjs:17` (§§ 9–13 „im Einzelfall zu prüfen“) | Fachnachweise offen: `docs/acc45/WP19-OFFENE-FACHNACHWEISE.md` FN-18 (Opt-out § 7), FN-19 (Inanspruchnahme und Ruhezeit, Krankenhaus), FN-20 (geteilte Dienste, tarifliche Abweichungen). |
| Felder `TARIFVERTRAG` / `betriebsvereinbarung` | – | Kein eigenes Feld am Betrieb oder an der Person; nur `grundlage.art` der Vorgaben und Texte in Hinweisen. |

### 1.5 WP-22: Entscheidung zur Tagesgrenze

`docs/acc45/wp22-nachweis.md:5`, `:21`, `:93`: Nutzerentscheidung vom 03.11.2026 – ein Dienst über zehn Stunden ist
„automatisch erlaubt“, nur Hinweis (`tagesgrenze`, `bestaetigungen.mjs:72`, `befunde.mjs:171–179` Schwere `info`); „ob eine
Regelung nach § 7 ArbZG ihn trägt, verantwortet der Betrieb“. Der Durchschnitt nach § 3 wird je Einteilung nicht geprüft.
Ohne Ist-Daten: Befund `istdaten` „Pausen, Tageshöchstarbeitszeit und Ausgleichszeitraum nicht bewertbar“
(`befunde.mjs:150–158`). Der Verbessern-Modus wertet `tagesgrenze` als „nichtBewertbar“ (nie neu erzeugen).
Dieses Konzept **ändert die WP-22-Entscheidung nicht**; es schafft nur den Platz, an dem eine belegte § 7-Regelung künftig
hinterlegt werden kann (E-A5).

---

## 2. Datenmodell „Ausnahmeregel“

Ablage: Liste `ausnahmeregeln` am Betrieb (wie `vorgaben`), geschrieben nur über einen eigenen Serverweg mit
Serverfeldern (nie vom Client übernommen). Unveränderliche Versionen: eine Änderung erzeugt eine neue Version, alte
Versionen bleiben lesbar (Nachweis, welche Fassung an einem Tag galt).

```text
Ausnahmeregel {
  id                  stabile Kennung (Server)
  version             ganze Zahl ab 1 (Server); jede inhaltliche Änderung = neue Version
  titel               kurzer Text, ohne Personenmerkmal
  grenze              "ruhezeit" | "tagesarbeitszeit" | "ausgleichszeitraum" | "ersatzruhe"
  rechtsgrundlage {
    typ               "gesetz" | "tarif" | "betriebsvereinbarung" | "behoerde"      (behoerde: Bewilligung, z. B. § 15 ArbZG – rechtlich offen)
    norm              z. B. "§ 5 Abs. 2 ArbZG", "§ 7 Abs. 1 Nr. 3 ArbZG"               (Ermächtigungsnorm)
    fundstelle        z. B. "TV X § 12 Abs. 3" / "BV Arbeitszeit Nr. 4, Ziff. 2"
    fassung           Fassung/Datum des Dokuments
    gueltigAb, gueltigBis   Geltung des Dokuments (bis: optional)
    tarifbindung      "gebunden" | "uebernommen" | "nicht_anwendbar"              (rechtlich offen, R-6)
  }
  anwendungsbereich {
    betrieb           Kennung (immer der eigene)
    einheiten[]       optional; leer = ganzer Betrieb
    funktionen[]      optional; Qualifikationen/Tätigkeiten aus dem Katalog (keine Freitexte)
    personengruppen[] optional; nur Kennungen aus Katalogen, nie Schutzmerkmale
    personen[]        optional; nur wenn das Dokument Einzelpersonen nennt
    dienstarten[]     optional
    gueltigAb, gueltigBis   Geltung DIESER Regel (innerhalb der Dokumentgeltung)
  }
  abweichung {                                         je nach grenze genau ein Satz Zahlen
    ruhezeitMinStunden          z. B. 10 (statt 11)
    tagesarbeitszeitMaxStunden  z. B. 12 (statt 10)
    ausgleichszeitraum          { art: "wochen" | "kalendermonate", laenge }
    ersatzruheFristTage         { sonntag, feiertag }
  }
  voraussetzungen[] {                                  maschinenprüfbar; unbekannt/nicht prüfbar ⇒ Regel wirkt nicht
    art               "betriebsart" (branche ∈ Liste) | "kontingent" (n Verkürzungen je Person und Zeitraum)
                      | "keinOffenerAusgleichUeberfaellig" | "dienstart" | "nichtFuer" (z. B. Jugendliche – JArbSchG bleibt unberührt)
    parameter         typisiert je art
  }
  ausgleich {                                          Pflicht, wenn das Dokument/Gesetz einen Ausgleich verlangt
    art               "ruhezeitVerlaengerung" | "freizeit" | "durchschnitt"
    mindestStunden    z. B. 12 (Ruhezeit, auf die verlängert wird)          (rechtlich offen, R-2)
    frist             { art: "kalendermonat" | "wochen", laenge }         (rechtlich offen, R-3)
    zuordnung         "frueheste_frist_zuerst"
  }
  pruefbeleg[] {                                       unveränderliche Einträge, nur anhängen
    am                Zeitstempel (Server)
    vonKennung        stabile Benutzerkennung (Konto-ID, kein Name)
    vonRolle          "leitung" | "betreiber" | "rechtspruefung"
    aktion            "beantragt" | "technisch_hinterlegt" | "rechtlich_bestaetigt" | "abgelehnt" | "ausgesetzt" | "zurueckgezogen"
    dokumentRef       Referenz auf die Unterlage (Ablageort außerhalb des Repos), Pflicht ab "technisch_hinterlegt"
    dokumentHash      SHA-256 der geprüften Unterlage
    bestaetigtDurch   Art der prüfenden Stelle ("Betreiber", "Fachanwalt extern", …) — ohne Namen im Datensatz
    vermerk           kurzer Text ohne Personenbezug
  }
  pruefstatus         "technisch_hinterlegt" | "rechtlich_bestaetigt"    (abgeleitet aus pruefbeleg; nie vom Client)
  status              "entwurf" | "beantragt" | "in_pruefung" | "aktiv" | "ausgesetzt" | "abgelaufen" | "zurueckgezogen"
  mitbestimmung {     Dokumentation, keine Rechtsaussage
    erforderlich      "ja" | "nein" | "offen"
    bvKennung         Verweis auf die BV, falls typ = betriebsvereinbarung
    vertretungInformiertAm  Datum
  }
  sichtBeschaeftigte  "titel_und_grundlage" | "keine"       (Vorschlag: Beschäftigte sehen, dass für sie eine Ausnahme gilt, Grundlage und eigene offene Ausgleiche)
  geaendertAm, geaendertVon, aktiviertAm, aktiviertVon     Serverfelder (wie vorgaben.mjs VORGABEN_SERVERFELDER)
}
```

**Abgrenzung technisch / rechtlich.** `technisch_hinterlegt` heißt nur: Felder vollständig, Unterlage referenziert und
gehasht. `rechtlich_bestaetigt` heißt: eine dazu berechtigte Stelle hat die Unterlage und die Abbildung geprüft und dies
mit Kennung und Zeit vermerkt. Nur `rechtlich_bestaetigt` lockert eine Grenze. Die Anwendung bewertet die Unterlage nie
selbst.

### 2.1 Rollen und Rechte (Vorschlag, FREIGABE OFFEN)

| Aktion | Leitung (`org.edit`) | Planung | Betreiber / Rechtsprüfung | Betriebsrat | Beschäftigte |
|---|---|---|---|---|---|
| Entwurf anlegen, ändern, beantragen | ja | nein | ja | nein | nein |
| `technisch_hinterlegt` vermerken | nein | nein | ja | nein | nein |
| `rechtlich_bestaetigt` vermerken | **nein** | nein | ja (nicht dieselbe Kennung wie der Antrag: Vier-Augen) | nein | nein |
| aktivieren | nein (nur beantragen) | nein | ja, nur nach Bestätigung | nein | nein |
| aussetzen | ja (wirkt sofort, strenger) | nein | ja | Vorschlag: Hinweis an Leitung (rechtlich offen, R-9) | nein |
| lesen | ja | ja (ohne Prüfbeleg-Unterlage) | ja | ja (Regel, Grundlage, Zählwerte ohne Personen – Mindestgruppe siehe `KONZEPT-KLEINGRUPPEN.md`) | eigene Geltung, eigene offene Ausgleiche |

### 2.2 Zustandsautomat

```text
entwurf ──beantragen(Leitung)──▶ beantragt ──hinterlegen(Betreiber)──▶ in_pruefung
in_pruefung ──bestaetigen(Rechtsprüfung, ≠ Antragsteller)──▶ [pruefstatus = rechtlich_bestaetigt] ──aktivieren──▶ aktiv
in_pruefung ──ablehnen──▶ entwurf
aktiv ──aussetzen(Leitung/Betreiber)──▶ ausgesetzt ──wieder aktivieren(Betreiber)──▶ aktiv
aktiv ──gueltigBis überschritten / Dokument abgelaufen──▶ abgelaufen   (abgeleitet, nie gesetzt; wie regelstatus.mjs)
jeder Zustand ──zurueckziehen(Betreiber)──▶ zurueckgezogen
inhaltliche Änderung an einer aktiven Regel ⇒ neue Version im Zustand entwurf; die alte bleibt aktiv bis zur Ablösung
```

Ungültige oder unlesbare Datensätze gelten als nicht vorhanden (fail closed): es gilt die gesetzliche Grundgrenze.

---

## 3. Prüflogik

### 3.1 Eine Stelle für die Grenze

Neue reine Funktion (Vorschlag) `arbeitszeitGrenzen(m, person, datum, dienstart)` im Fachkern
(`server/lib/fachpruefung.mjs` oder eigenes Modul), die **alle** Wege aus 1.1 nutzen:

```text
→ { ruhezeit: { recht: 11 | Ausnahmewert, ausnahmeId|null, betrieb: max(11, einstellungen.ruhezeit) },
    tagesarbeitszeit: { recht: 10 | Ausnahmewert, ausnahmeId|null },
    ausgleichszeitraum: { art, laenge, ausnahmeId|null },
    ersatzruhe: { sonntag: 14, feiertag: 56 | Ausnahmewerte, ausnahmeId|null },
    nichtBewertbar: [Gründe] }
```

Eine Ausnahme wirkt für (Person, Tag) nur, wenn **alle** gelten: Status `aktiv`; `pruefstatus = rechtlich_bestaetigt`;
Tag in beiden Geltungen; Anwendungsbereich trifft; jede Voraussetzung ist **erfüllt** (nicht prüfbar ⇒ nicht erfüllt);
Kontingent nicht erschöpft; kein überfälliger offener Ausgleich, wenn diese Voraussetzung gesetzt ist. Sonst gilt die
gesetzliche Grundgrenze (11 h, 10 h, 24 Wochen, 14/56 Tage). Mehrere treffende Ausnahmen derselben Grenze: die **strengste**
wirkt (Konflikt als Hinweis an die Leitung).

### 3.2 Stufen

| Ruhe r (Stunden) | Befund | Stufe Fachprüfung | Verbessern `stufeVon` | Server |
|---|---|---|---|---|
| r < Ausnahmewert (ohne Ausnahme: 11) | `ruhezeitGesetz` | recht | gesetz | 403 |
| Ausnahmewert ≤ r < 11 (nur mit wirksamer Ausnahme) | **neu** `ruhezeitAusnahme` (mit `ausnahmeId`) | achtung, Bestätigung; erzeugt offenen Ausgleich | muss (nie Vorteil; Verbessern erzeugt keine neue) | 409 ohne Bestätigung |
| 11 ≤ r < Betriebsvorgabe | `ruhezeitBetrieb` | achtung | muss | 409 ohne Bestätigung |
| Ausgleich überfällig | **neu** `ausgleichOffen` | recht | gesetz | sperrt weitere Verkürzungen der Person |
| Ausgleich nicht bewertbar (Ist fehlt) | `ausgleichNichtBewertbar` | hinweis | nichtBewertbar | – |

`befunde.mjs` behält `danger` unter 8 h als **Darstellung**; die Rechtsstufe kommt künftig aus `arbeitszeitGrenzen`, nicht
aus der Schwere. Texte nennen die tatsächliche Grenze und die Fundstelle der Ausnahme („10 h nach Ausnahme #id, TV …“).

### 3.3 Ausgleichsverfolgung

- Jede Ruhezeit im Bereich [Ausnahmewert, 11) erzeugt einen **offenen Ausgleich** `{ personId, datum, verkuerzungMin,
  ausnahmeId, ausnahmeVersion, faelligBis }`; `faelligBis` aus `ausgleich.frist`.
- Zuordnung wie `ersatzruhetage` (`regelwerk.mjs:628`): früheste Frist zuerst; eine ausgleichende Ruhezeit deckt genau eine
  Verkürzung (rechtlich offen, R-4).
- Zwei Sichten: **geplant** (aus dem Plan) und **erfüllt** (aus bestätigten Ist-Zeiten). Fehlen Ist-Daten, ist der
  Ausgleich „nicht bewertbar“ – **nie** „erfüllt“.
- Kontingent: Zähler je Person und Zeitraum aus denselben Einträgen (keine zweite Rechnung).
- Liste „Offene Ausgleiche“ für Leitung/Planung; Beschäftigte sehen nur die eigenen; BR nur Zählwerte.

### 3.4 Einbindung je Weg

| Weg | Änderung (künftig, nicht jetzt) |
|---|---|
| `fachpruefung.mjs` Einsatzprüfung | `ruhezeitStufe` liest Grenzen aus `arbeitszeitGrenzen`; Uhrversatz einheitlich (B-1, gesondert zu entscheiden) |
| `befunde.mjs` `pruefen` | Grenze nicht mehr aus dem Rohwert (B-2); neue Befunde `ruhezeitAusnahme`, `ausgleichOffen` |
| `planer.mjs` / `nachpruefen` | unverändert über `hindernisBefunde`; Planer setzt **keine** verkürzte Ruhezeit selbst (Vorschlag: Automatik nutzt Ausnahmen nie, nur der Mensch mit Bestätigung) |
| `planer-verbessern.mjs` | Prüfstand bleibt 11 h; eine Ausnahme senkt ihn nie; `stufeVon` kennt `ruhezeitAusnahme` als „muss“ |
| `ersatzfakten.mjs`, `zeitregeln.mjs`, `planhilfen.js`, `selbstplanung.js` | gleiche Grenzfunktion |
| `br-auswertung.mjs`, `modul-kontimodelle.mjs` | bleiben bei fest 11 (Zählwert „unter 11“); zusätzlich optional „davon mit wirksamer Ausnahme“ |
| Tagesgrenze | WP-22 bleibt (Hinweis). Mit wirksamer Ausnahme `tagesarbeitszeit` nennt der Hinweis die Grundlage; ohne bleibt der Text „verantwortet der Betrieb“ |
| Ausgleichszeitraum § 3 | `ausgleichszeitraum` nimmt Art/Länge aus `arbeitszeitGrenzen`; `einstellungen.ausgleichWochen` > 24 wird wie `ruhezeit` < 11 behandelt (Migration) |

**Nie zulässig durch „nicht bewertbar“:** Wo Daten fehlen (Ist, Voraussetzung, Kontingent), ist das Ergebnis
„nicht bewertbar“ und die Ausnahme wirkt nicht.

### 3.5 Protokoll

Jede Bestätigung eines Befunds `ruhezeitAusnahme` trägt `ausnahmeId` und `ausnahmeVersion` zusätzlich zum `REGELSTAND`
(Bestätigungsprotokoll WP-10). Damit bleibt nachvollziehbar, nach welcher Fassung eine Verkürzung zugelassen wurde.

### 3.6 Migration der Einstellung `ruhezeit` < 11 (und `ausgleichWochen` > 24)

1. **Erkennen.** Beim Laden: Betriebe mit `ruhezeit < 11` (oder `ausgleichWochen > 24`) bekommen den Befund
   `einstellungUnbelegt` (Prüfhinweis an Leitung und Betreiber), sichtbar in Regelwerk-Ansicht und Prüfung.
2. **Kein stilles Abschalten.** Ab Umsetzung zeigt jede Ruhezeit in [Einstellung, 11) den Befund „Ruhezeit unter 11 h –
   keine belegte Ausnahme hinterlegt“.
3. **Übergang (M2, empfohlen).** Bis zur Überführung, höchstens bis zum Ende einer vom Betreiber festgelegten Frist: Stufe
   `achtung` mit Bestätigung (nicht 403), protokolliert; danach `recht` (403) wie ohne Einstellung.
4. **Überführung.** Leitung beantragt eine Ausnahmeregel mit Unterlage; nach Bestätigung und Aktivierung wirkt sie;
   `einstellungen.ruhezeit` wird auf max(11, Wert) gesetzt – mit Protokolleintrag, nie automatisch ohne Hinweis.
5. **Rückwärtskompatibilität.** Bestandsdaten bleiben lesbar; alte Protokolleinträge behalten ihren `REGELSTAND`. Einstellung
   ≥ 11 wirkt wie heute. Ein Betrieb ohne Einstellung bekommt 11 (behebt B-2).

Alternativen: **M1** sofort `recht` ab 11 h (strengste, kann laufende Pläne sperren); **M3** nur Hinweis, Rechtsgrenze
bleibt die Einstellung (kein Schutzgewinn, nicht empfohlen).

---

## 4. Testkonzept und Abnahme

### 4.1 Fälle

| Gruppe | Fälle |
|---|---|
| Positiv | aktive, bestätigte Ausnahme 10 h, Betriebsart passt, Kontingent frei: 10,5 h → `ruhezeitAusnahme`, offener Ausgleich entsteht; Ausgleich durch spätere Ruhe ≥ Mindestwert in Frist → geschlossen |
| Negativ | Status `entwurf`/`beantragt`/`ausgesetzt`/`abgelaufen`; nur `technisch_hinterlegt`; Betriebsart fehlt oder passt nicht; Voraussetzung unbekannt; Kontingent erschöpft; überfälliger Ausgleich; falsche Einheit/Person/Dienstart; Antragsteller = Bestätiger → jeweils 11 h gilt |
| Grenzwerte | genau 11,0 h; genau Ausnahmewert; eine Minute darunter; Rundung (`n1`) |
| Kalender | Zeitumstellung März/Oktober (Uhr 11 h, real 10 h / 12 h) in allen Wegen gleich (B-1); Dienst über Mitternacht; Monatswechsel, Jahreswechsel; Frist „Kalendermonat“ vs. „4 Wochen“ über Monatsgrenze; Schaltjahr; Ausgleichszeitraum 24 Wochen vs. 6 Kalendermonate |
| Geltungswechsel | Tarifwechsel unterjährig (Version 1 bis 30.06., Version 2 ab 01.07.): Verkürzung am 30.06. nach V1, Ausgleich im Juli nach V1-Frist; Ausnahme endet mit offenem Ausgleich |
| Migration | Einstellung 10 → Befund `einstellungUnbelegt` + Übergangsstufe; nach Frist 403; Einstellung fehlt → 11; Einstellung 12 unverändert |
| Ist vs. Plan | geplanter Ausgleich ohne Ist → „nicht bewertbar“, nie „erfüllt“ |
| Rollen | Leitung kann nicht bestätigen/aktivieren; Planung nicht schreiben; Beschäftigte sehen nur eigene Ausgleiche; BR nur Zählwerte |
| Mutationen | Bedingungen einzeln umkehren (`&&` → `\|\|`, `<` → `<=`, Status-Prüfung entfernen, Hash-Prüfung entfernen, Vier-Augen entfernen) – je ein Test muss rot werden |
| Gleichlauf | dieselbe Fallmatrix gegen `pruefen`, Einsatzprüfung, Server-PUT, `nachpruefen`, Verbessern, Stempelprüfung: dieselbe Stufe |

### 4.2 Abnahme

- Technisch: Fallmatrix grün, Mutationen rot, Gleichlauf aller Wege, keine Änderung an Betrieben mit Einstellung ≥ 11 ohne
  Ausnahme (Regressionsvergleich der Befunde).
- Fachlich/rechtlich: Prüfung der Abbildung (Abschnitt 2/3) und der offenen Fragen (5.3) durch Betreiber und Fachanwalt;
  je Ausnahme im Betrieb Prüfung der konkreten Unterlage. Das System gibt keine Rechtsauskunft; Texte sagen „nach
  hinterlegter Ausnahme“, nie „zulässig“.

---

## 5. Risiken, offene Punkte

### 5.1 Risiken

| Risiko | Wirkung | Gegenmaßnahme |
|---|---|---|
| Strengere Grenze sperrt laufende Pläne (Betriebe mit 10 h) | Betriebsstörung | Migration M2 mit Frist, Vorab-Bericht „betroffene Einteilungen“ |
| Ausnahmen werden „auf Vorrat“ bestätigt | Scheinsicherheit | Vier-Augen, Unterlage mit Hash, Pflicht `gueltigBis`, Wiedervorlage |
| Uneinheitliche Wege (heute schon: Verbessern 11, Rest Einstellung; B-1) | widersprüchliche Aussagen | eine Grenzfunktion, Gleichlauf-Tests |
| Ausgleich ohne Ist-Daten nicht nachweisbar | falsches „erfüllt“ | „nicht bewertbar“ nie als erfüllt |
| Rechtliche Abbildung falsch | Haftung | keine Freischaltung vor externer Prüfung; Status `vorlaeufig`-Logik |
| Datenschutz der Ausgleichsliste (Belastung je Person) | Leistungs-/Verhaltenskontrolle | Sicht nach Rollen, BR nur Zählwerte mit Mindestgruppe |

### 5.2 Abhängigkeiten

- Pflege-/Klinikbetriebe (Pilot A, `WP-PILOT`) sind die wahrscheinlichsten Nutzer von § 5 Abs. 2; die Abnahme der
  Branchenmodule (`WP-19.13`) und die Fachnachweise FN-18 bis FN-20 (`E-22`) berühren dieselben Fragen.
- Arbeits- und datenschutzrechtliche Gesamtprüfung `E-30` als Ort der externen Rechtsprüfung.
- Verbessern-Modus `WP-I9` (Prüfstand 11 h) bleibt unabhängig gültig.

### 5.3 Rechtlich offen (nicht beantwortet)

- **R-1** Welche Betriebsarten fallen unter § 5 Abs. 2 ArbZG (Krankenhaus, stationäre/ambulante Pflege, Betreuung,
  Rettungsdienst?), und wie wird das belegt?
- **R-2** Wie wird eine Verkürzung ausgeglichen (Verlängerung einer anderen Ruhezeit, auf welchen Mindestwert)?
- **R-3** Frist: Kalendermonat oder vier Wochen – Wahlrecht, Festlegung je Betrieb?
- **R-4** Deckt eine verlängerte Ruhezeit genau eine Verkürzung, unabhängig von deren Umfang?
- **R-5** § 7 Abs. 1 Nr. 3 ArbZG: Untergrenze, Voraussetzungen und Ausgleichszeitraum einer tariflichen Abweichung.
- **R-6** Übernahme tariflicher Regelungen durch nicht tarifgebundene Arbeitgeber (§ 7 Abs. 3 ArbZG?) und ihr Nachweis.
- **R-7** Wirkung von Inanspruchnahmen aus Rufbereitschaft auf die Ruhezeit in Krankenhäusern (§ 5 Abs. 3 ArbZG; FN-19).
- **R-8** § 3 ArbZG: Bezugszeitraum sechs Kalendermonate oder 24 Wochen; tarifliche Verlängerung (§ 7 Abs. 1 Nr. 1 ArbZG?).
- **R-9** Beteiligung der Mitbestimmungsvertretung bei Einführung und Anwendung (§ 87 Abs. 1 Nr. 2 BetrVG – nur benannt).
- **R-10** Verhältnis zu Schutzgesetzen (JArbSchG, MuSchG): Ausnahmen nach ArbZG dürfen diese nie lockern – Bestätigung,
  dass `nichtFuer`-Voraussetzungen genügen.

Fassungen und Fundstellen aller genannten Normen sind an der Primärquelle zu prüfen.

---

## 6. Aufwand und Zuordnung

### 6.1 Reihenfolge (Vorschlag)

1. Entscheidung E-A1 bis E-A5 und Migrationsvariante. 2. Externe Prüfung R-1 bis R-10 (parallel möglich).
3. Datenmodell, Serverweg, Rechte, Zustandsautomat. 4. Grenzfunktion und Einbindung je Weg mit Gleichlauf-Tests.
5. Ausgleichsverfolgung. 6. Oberfläche. 7. Migration mit Vorab-Bericht. 8. Abnahme.

### 6.2 Aufwand (Personentage, Schätzung, nicht gemessen)

| Teil | min | max |
|---|---|---|
| Datenmodell, Formprüfung, Serverweg, Versionen, Prüfbeleg | 2 | 3 |
| Rollen, Vier-Augen, Zustandsautomat, Protokoll | 1,5 | 3 |
| Grenzfunktion, Einbindung in sieben Prüfwege, Texte | 3 | 5 |
| Ausgleichsverfolgung (Plan/Ist, Kontingent, Zuordnung) | 3 | 5 |
| Migration, Vorab-Bericht, Rückwärtskompatibilität | 1 | 2 |
| Oberfläche (Leitung, Betreiber, Beschäftigte, BR) | 2 | 4 |
| Tests (Fallmatrix, Kalender, Mutationen, Gleichlauf) | 2,5 | 5 |
| **Summe technisch** | **15** | **27** |
| Externe Rechtsprüfung | nicht geschätzt | |

### 6.3 SSOT-Zuordnung

- Verweis eingetragen in `docs/acc45/work-packages.json`, Paket **WP-22** (Fachprüfungen auf dem Server; Akzeptanz nennt
  Ruhezeit und Höchstarbeitszeit), Status unverändert.
- Umsetzung: **Zuordnung offen.** Kein bestehendes Paket deckt das Datenmodell ab; Berührungspunkte: `WP-22` (Folgepaket),
  `E-30` (Rechtsprüfung), `E-22` (FN-18 bis FN-20), `WP-19.6`/`WP-19.7` (Bereitschaftsdienst, geteilter Dienst),
  `WP-19.13` (Modulabnahme), `WP-PILOT`, `WP-I9` (Prüfstand). Ein neues Paket wird hier nicht angelegt.
