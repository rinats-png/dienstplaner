# Entscheidungsvorlage: veröffentlichter Dienstplan und Bearbeitungsentwurf trennen

## ENTSCHIEDEN 2026-11-29 (Option C)

Verbindliche Betreiberentscheidungen vom 2026-11-29 (maßgebliche Stelle für alle Verweise aus `KONZEPT-KLEINGRUPPEN.md`,
`KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` und `work-packages.json`). Diese Entscheidungen ändern keinen Code und keinen Status außer
der ausdrücklich genehmigten Wiederöffnung von WP-23. Die Architekturgenehmigung
ist **keine Produktionsfreigabe**.

1. **Option C genehmigt (E-1).** Vollständige Trennung von veröffentlichtem Dienstplan und internem Bearbeitungsentwurf. Der
   zuletzt veröffentlichte Plan bleibt für Beschäftigte sichtbar, während Änderungen vorbereitet werden. Eine neue
   Veröffentlichung erfolgt erst nach Prüfung und atomarer Übernahme.
2. **Migration bestehender Betriebe (E-3 Verfahren, E-4).** Kontrolliert, mandantenweise und nur nach ausdrücklicher
   Bestätigung; kein unbeabsichtigter Verlust der bisherigen Plansichtbarkeit; gilt für Betriebe mit UND ohne aktivierte
   Planfreigabe. Vor jeder produktiven Migration sind Trockenlauf, Wiederherstellung und Rückwärtskompatibilität
   nachzuweisen. Die Zahlenwerte (Horizont der Erstversion, Rückweg-Frist) bleiben **FREIGABE OFFEN**.
3. **Sofortänderungen (E-2).** Menschliche Sofortänderungen bleiben möglich, auch an veröffentlichten Tagen; sie sind als neue
   Veröffentlichungsversion nachvollziehbar, betroffene Beschäftigte werden gezielt benachrichtigt. Keine stillen Änderungen
   veröffentlichter Einteilungen.
4. **Persönliche Benutzerkennung (E-5 Grundsatz).** Schreibende Intelligence-Funktionen erfordern eine eindeutig
   zuordenbare persönliche Benutzerkennung. Die Umstellung gemeinsamer Leitungscodes wird vorbereitet und schrittweise
   durchgeführt; bestehende Funktionen werden nicht unnötig unterbrochen. Die Übergangsfrist (Vorschlag 60 Tage) bleibt
   **FREIGABE OFFEN**.
5. **Datenschutz kleiner Gruppen.** Mindestgröße **fünf Personen** (verbindlich). Zusätzlich sind Differenzbildung,
   wiederholte Abfragen, Filterkombinationen und indirekte Identifizierbarkeit zu berücksichtigen. Personenbezogene
   Auswertungen für Betriebsrat und Schichtverantwortung werden auf der bestehenden Berechtigungsgrundlage geprüft;
   zusätzliche personenbezogene Einsichten werden nicht pauschal freigegeben (Einzelheiten: `KONZEPT-KLEINGRUPPEN.md`).
6. **Leistungsgrenzen.** Lastmessungen mit 80/100/250/500 werden abgeschlossen; erst aus den Messergebnissen werden
   Laufzeit-, Speicher- und Mengengrenzen abgeleitet. Das Überschreiten technischer Grenzen darf weder Serverinstabilität
   noch eine fälschlich positive fachliche Bewertung verursachen. Die Messung liegt als PR #626 vor; die endgültigen
   Grenzwerte bleiben **FREIGABE OFFEN** bis zum Messergebnis.
7. **WP-23 wiedergeöffnet (E-6).** WP-23 wird für das neue Veröffentlichungsmodell wiedergeöffnet; bestehende Pakete (WP-I7 T0, WP-I9 PR-C, WP-48,
   WP-18/WP-44 für B-3) werden bei Umsetzung über `notiz` ergänzt (WP-22/WP-27/WP-I7 für die Konzepte schon geschehen), keine
   Duplikate, keine neuen Pakete.
8. **Sicherheitsprioritäten nach Integration von #623 (Reihenfolge der Bearbeitung).** (1) T0, Sichtbarkeitssperre in
   WP-I7 schließen; (2) Ruhezeit-Prüfung bei fehlender oder ungültiger Einstellung absichern; (3) unterschiedliche
   Berechnungen bei Zeitumstellungen untersuchen und vereinheitlichen; (4) unbelegte Ruhezeitverkürzungen verhindern
   (rechtliche Ausnahmefälle separat modellieren, siehe `KONZEPT-ARBEITSZEIT-AUSNAHMEN.md`); (5) unzulässige
   personenbezogene Betriebsrats-Auswertungen durch Berechtigungsprüfungen absichern. Änderungen mit rechtlichen oder
   erheblichen betrieblichen Auswirkungen benötigen vor der Produktivaktivierung eine gesonderte fachliche Prüfung.
9. **Weiteres.** #623 wird nur nach vollständig grüner CI, gültiger Review-Freigabe und Merge-Status CLEAN integriert. PR-C
   und Release-Kandidat werden parallel vorbereitet. `PLANER_AN` und `PLANER_AGGREGATE_AN` bleiben AUS. Bereits entschiedene
   Punkte werden nicht erneut als offene Betreiberfragen geführt.

Bei Widerspruch zu älteren Empfehlungstexten unten gilt dieser Abschnitt; die Tabelle 0.4 trägt je Zeile den Entscheidungsstand.

**Status: Option C ENTSCHIEDEN am 2026-11-29 (Abschnitt oben); Zahlenwerte und Fristen weiter FREIGABE OFFEN.** Nur Dokumentation und Empfehlung. Kein Code, kein Verhalten geändert. Basis der Belege:
`integration/release-v4` @ `18937995` (enthält #612–#622). Stellen aus WP-I9 PR-B (#623, Branch
`intelligence/wp-i9-verbessern-uebernahme`, **nicht integriert**) sind mit „PR-B“ gekennzeichnet. Beispiele synthetisch
(`p-a1`, `2027-01`).

## 0. Entscheidungsblock

### 0.1 Bereits entschieden (wird hier NICHT erneut gefragt)

Betreiberentscheidungen 2026-11-28 (Nachweis `docs/acc45/WP-I9-nachweis.md` PR-B, Tabelle a–e; `docs/acc45/WP-I7-nachweis.md`):
Rückgängig-Grenzen (Monatsende + 7 Tage, ≤ 10 je Betrieb, einmalig, auf aktuellem Stand neu geprüft, nach Wiederherstellung
verfallen); keine automatische Veröffentlichung und keine automatische Änderung veröffentlichter Einteilungen durch
Intelligence; Änderung nur über einen kontrollierten Entwurfsweg; Entwurfsänderungen ohne Benachrichtigung; bei tatsächlicher
Veröffentlichung nur eigene Änderungen an Betroffene, ohne interne Gründe und ohne Daten anderer; bestätigende Person über
stabile Benutzerkennung, keine unnötigen Klarnamen in technischen Protokollen; Betriebsrat und Schichtverantwortung ohne
neue Rechte.

### 0.2 Optionen

| | A: Status quo mit Sperre | B: Sichtschutz „letzte Version bleibt sichtbar“ | C: getrennter Entwurf (Empfehlung) |
|---|---|---|---|
| Kern | Intelligence bleibt für sichtbare Tage gesperrt (`monat-veroeffentlicht`, `plan-sichtbar`, PR-B). Entwurfsweg = Freigabe zurücknehmen, ändern, erneut freigeben | Beim Zurücknehmen sehen Beschäftigte statt „nicht veröffentlicht“ das Abbild der letzten Freigabe (`planstaende`, erweitert um den aufgelösten Plan) | Je Monat ein veröffentlichter Stand (Version) und daneben ein interner Entwurf (Überlagerung). Veröffentlichen ist ein eigener, atomarer Serverweg |
| Wirkung für Beschäftigte | Beim Wiederöffnen verschwinden künftige Tage bis zur erneuten Freigabe (Befund S1) | Sicht bleibt, aber der „Entwurf“ ist der Live-Stand: Was bis Mitternacht nicht veröffentlicht ist, wird mit dem Tageswechsel ohne Veröffentlichung wirksam (heute ist immer „in Kraft“, `planfreigabe.mjs:80`) | Sicht bleibt durchgehend; Entwurfsänderungen werden nie von selbst wirksam |
| Betriebe ohne Planfreigabe | Intelligence dauerhaft gesperrt | unverändert gesperrt | kontrollierte Migration nach Bestätigung (B-2) |
| Intelligence | nur in nie freigegebenen Monaten | in wiedergeöffneten Monaten | schreibt nur in den Entwurf |
| Aufwand (PT) | 0,5–1 (nur Lückenschluss T0) | 5–9 | 25,5–45 (+ B-3: 4–8) |
| Hauptrisiko | Produktnutzen von Verbessern praktisch null in laufenden Monaten; Sichtbarkeitsverlust bleibt | stilles Wirksamwerden unveröffentlichter Änderungen; Sofortänderungen (Krank-Ersatz) während des Wiederöffnens für Beschäftigte unsichtbar | Umfang: viele Schreibwege der Oberfläche; Migration; Mitteilungsversand |

### 0.3 Empfehlung

- **B-1: JA — Option C** (getrennter Entwurf), in Stufen hinter einem Code-Schalter, standardmäßig AUS.
- **B-2: kontrollierte Migration mit Erhalt der Sichtbarkeit** — nur nach ausdrücklicher Bestätigung durch die Leitung,
  mit Trockenlauf und Rückweg; keine automatische Umstellung produktiver Betriebe; wer nie bestätigt, behält das heutige
  Verhalten und die Intelligence-Sperre (`plan-sichtbar`).
- **B-3: ja** — schreibende Intelligence-Wege und das neue Veröffentlichen nur mit persönlicher Benutzerkennung (für
  Intelligence in PR-B schon fail-closed `benutzerkennung-fehlt`); Migration von gemeinsamen Codes zu persönlichen Zugängen
  vorbereiten (Abschnitt 4). Bestehende Lese- und Schreibwege von Zugängen ohne Person bleiben unverändert.
- **Unabhängig von der Wahl:** Lückenschluss T0 (Abschnitt 1.3, Befund S7) vor jeder Freigabe von `PLANER_AN`.

### 0.4 Freigabebedarf und Entscheidungsstand

| Nr. | Entscheidung des Betreibers | Empfehlung | Folge-PRs danach |
|---|---|---|---|
| E-1 (**ENTSCHIEDEN 2026-11-29: C**) | Option A, B oder C | C | T1…T9 nach Abschnitt 6 |
| E-2 (**ENTSCHIEDEN 2026-11-29: (a)**; gezielte Benachrichtigung der Betroffenen entschieden; Texte/Empfänger nach 2.6 als Entwurf, Einzelheiten (5.3, CENTRIC-Mitwirkung in der Mitteilung) FREIGABE OFFEN) | Menschliche Sofortänderungen an veröffentlichten künftigen Tagen (Krank-Ersatz, Tausch, Ausschreibung, Einzeländerung der Planung): (a) weiter direkt, aber als neue Version mit eigener Mitteilung, oder (b) nur über Entwurf + Veröffentlichung | (a) — betrieblich notwendig, ausdrücklicher menschlicher Akt; die Entscheidung vom 28.11. bindet ausdrücklich Intelligence | T3 |
| E-3 (**Verfahren entschieden 2026-11-29; Zahlenwerte FREIGABE OFFEN**) | B-2: Horizont der Erstversion für Betriebe ohne Planfreigabe und Rückweg-Frist | laufender Monat bis einschließlich des letzten Monats mit gespeicherten Einteilungen, mindestens bis Ende des Folgemonats; im Trockenlauf durch die Leitung erweiterbar. Rückweg 14 Tage, nur solange danach nichts veröffentlicht wurde | T7 |
| E-4 (**ENTSCHIEDEN 2026-11-29: je Betrieb nach ausdrücklicher Bestätigung**) | Betriebe MIT Planfreigabe: Umstellung je Betrieb erst nach Aktivierung durch die Leitung (wie B-2) oder datenneutral mit dem Einschalten | ebenfalls je Betrieb nach Aktivierung (gleicher Weg, weniger Sonderfälle) | T7 |
| E-5 (**Grundsatz (persönliche Kennung, schrittweise Umstellung) entschieden 2026-11-29; Selbststart OHNE gemeinsamen Planungscode (B3-3) und Frist FREIGABE OFFEN**) | B-3: Übergangsfrist und Selbststart künftig ohne gemeinsamen Planungscode | Frist 60 Tage ab Aktivierung des Modells im Betrieb; danach nur neue Wege personengebunden, nichts entzogen | B3-1…B3-4 |
| E-6 (**ENTSCHIEDEN 2026-11-29: WP-23 wiedergeöffnet, bestehende Pakete ergänzen**) | Paketzuordnung (Abschnitt 6.3) | WP-23 wiederöffnen für den Kern, WP-I9 für die Anbindung, WP-48 für Speicher, WP-18/WP-44 für B-3 | — |

**Bis zur Umsetzung bleibt unverändert:** `PLANER_AN` AUS; PR-B-Sperren (`monat-veroeffentlicht`, `plan-sichtbar`,
`benutzerkennung-fehlt`); heutige Freigabe (`freigaben[JJJJ-MM]`) und Entwurfsfilter; Zurücknehmen nur über die API durch
die Leitung; keine Migration, kein Schalter, keine neue Mitteilung.

## 1. Ist-Zustand

### 1.1 Datenmodell

- **Freigabe je Monat:** `m.freigaben["JJJJ-MM"] = { stand, zeit, durch }` im Kern. Gesetzt **in der Oberfläche**
  (`src/app/aktionen/plan.js:156–170`: `stand + 1`, `zeit` als Text, `durch` = **Vor- und Nachname**), zusammen mit
  `planstaende[ym] = planAbbild(m, ym)` (nur die `abweichungen` des Monats, `src/lib/fachlogik.js:2853–2857`) und je einer
  Mitteilung `planFreigegeben` an **alle** aktiven Personen. Geschrieben über `PUT /api/bestand`; der Server prüft nur Form und
  Recht (`server/lib/rechte.mjs:1265–1299`, `plan.publish`; Zurücknehmen zusätzlich `org.edit`).
- **Plan selbst:** `abweichungen["Person|JJJJ-MM-TT"]` liegt je Monat in einer Scherbe (`server/lib/scherben.mjs:34`
  `MONATSFELDER`); der angezeigte Dienst wird **abgeleitet** aus Schichtfolge, Einheit, Schichtmodell, Posten und
  Abwesenheit (`server/lib/engine/plan.mjs:58–75` `personTag`). Ein „veröffentlichter Stand“ existiert nicht als Inhalt:
  Nach der Freigabe ist jede weitere Änderung sofort sichtbar.
- **Entwurfslogik an EINER Stelle:** `server/lib/planfreigabe.mjs:54–82` — `freigegebeneMonate`, `planFreigabeAktiv`
  (Pflicht oder ≥ 1 freigegebener Monat), `istEntwurfstag` (nach heute UND Monat nicht freigegeben; ohne aktive Freigabe ist
  nichts Entwurf; ungültiger Tag = Entwurf).
- **Einrasten:** Nimmt die Leitung die letzte Freigabe zurück, setzt der Server `planFreigabePflicht = true`
  (`rechte.mjs:1290–1298`). Die Oberfläche hat keine Rücknahme (`RECHTEMATRIX.md:383–385`).
- **Versionen des Bestands:** Standvermerke halten nur Abdrücke (Hashes) je Scherbe, keine Inhalte
  (`server/lib/bestand.mjs:52–79`); Drei-Wege-Abgleich je Scherbe/Kern (`bestand.mjs:724–760`).

### 1.2 Wo Freigabe, Entwurf und Sicht wirken (Ort → Wirkung)

Erhoben mit `git grep -n -E "freigaben|planFreigabeAktiv|freigegebeneMonate|istEntwurfstag|sichtEntwuerfe|planstaende"`
über `server/` und `src/` (ohne Tests, ohne `src/pruefung.jsx`).

| Ort | Wirkung |
|---|---|
| `server/lib/planfreigabe.mjs:54–82` | einzige Entscheidung Entwurf/sichtbar |
| `server/lib/sicht.mjs:623–629` `planOhneEntwurf`; `:678` Katalog | Beschäftigte bekommen `abweichungen` ohne Entwurfstage; `planstaende`/`freigaben` VOLL für alle; BR VOLL |
| `sicht.mjs:517–520`, `:637–647` | `unterschreitungen`, `postenPlan`/`bereichsPlan`, Objekte ohne Entwurfstage |
| `sicht.mjs:821`, `:862–863` | `entwurfVerbergen` nur Rolle `mitarbeiter`; Antwortmarke `sichtEntwuerfe` (nie gespeichert) |
| `server/lib/engine/plan.mjs:64–65` | Oberfläche zeigt „noch nicht veröffentlicht“ statt Schichtfolge (`src/ansichten/meineschichten.jsx:186`, `src/ansichten/mobil.jsx:161`) |
| `server/lib/kalenderfeed.mjs:54`, `:93–100` | Kalender-Feed: Entwurfstage durch Hinweis ersetzt |
| `server/lib/zustellregeln.mjs:93–108` | Mitteilungen zu Entwurfstagen gehen nicht an Beschäftigte (nur Planung/Leitung/Kunde ausgenommen; strenger als die Sicht, die BR/SV den Entwurf zeigt) |
| `server/lib/mitteilungen.mjs:131` | `planFreigegeben`-Mitteilung nur von Rollen mit `plan.publish` |
| `src/app/aktionen/plan.js:47–68` | Einzeländerung: in freigegebenem Monat sofort sichtbar, Mitteilung `planGeaendert` an die betroffene Person |
| `src/app/aktionen/plan.js:156–170` | Freigeben: Version `stand`, Klarname, Abbild, Mitteilung an alle |
| `src/app/aktionen/assistenz.js:44–70`, `:104–112`; `src/app/aktionen/ausschreibung.js:87` | Tausch, Ersatz, Vergabe ändern Einteilungen direkt, Mitteilung nur bei freigegebenem Monat |
| `server/lib/rechte.mjs:1210–1299` | Form-, Rechte- und Einrastprüfung der Freigaben; `:1226–1232` `planstaende` nur mit `plan.publish` |
| `server/funktionen/daten.mjs:2036`, `:2163` | Betriebsprotokoll „freigabe-zurueckgenommen“, nur die Zahl |
| `server/lib/schichtzuordnung.mjs:195–218` | Schichtmodell-Änderung in freigegebenen Monaten gesperrt (`MONAT_FREIGEGEBEN`) — einzige Stammdaten-Sperre |
| `server/lib/import/schichtvorschau.mjs:220` | Import-Vorschau meldet freigegebene Monate |
| `server/lib/sicherungen.mjs:304–314` | Wiederherstellen: `freigaben`/`planstaende` aus der Sicherung nur mit `plan.publish`; Filter fällt nie still weg. `abweichungen` kommen aus der Sicherung — ohne Mitteilung |
| `server/lib/sicherungen.mjs:427` `exportBetrieb` | Export enthält `freigaben`, `planstaende`, alle `abweichungen` |
| `server/lib/auskunft.mjs:155` | Art.-15-Auskunft: eigene Einteilungen **auch aus Entwurfsmonaten** (bewusst, `RECHTEMATRIX.md:411–413`) |
| `server/lib/aufbewahrung.mjs:115` | Aufbewahrung: `PLAN_FELDER` (Abweichungen, Erfassung, Stempel, eingefrorenes Ist) |
| `server/lib/isteinfrieren.mjs:448–454` | Monatsabschluss friert das Ist mit der Planrechnung auf dem vollen Bestand ein (kein Freigabebezug) |
| `server/lib/engine/planungsreife.mjs:142–143` | Planungsreife zählt freigegebene Monate |
| `server/lib/engine/planer-uebernahme.mjs:290` | Planvorschlag-Übernahme meldet nur `planFreigegeben`, sperrt nicht |
| `server/lib/planer-verbessern-aktion.mjs:86–95` (PR-B) | Verbessern: `plan-sichtbar` / `monat-veroeffentlicht` tagesgenau über `istEntwurfstag` |
| `server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs:187`, `aenderungsuebersicht.mjs:104`, `fragen-an-daten.mjs:221` | Intelligence-Lesefunktionen kennzeichnen bzw. lehnen Entwurfstage ab |
| `src/lib/fachlogik.js:1320–1321`, `:2560`, `:2822–2850` | `istFreigegeben`, Aufgabe „Planfreigabe aktivieren“, Vergleich „seit Freigabe geändert“ |
| `public/sw.js:204–230` | PWA hält die letzte Bestandsantwort je Sitzung; offline mit Kennzeichen `x-centric-offline` |
| `server/lib/leerbetrieb.mjs:141`, `src/lib/mandant-anlage.js:37`, `:189` | neue Betriebe starten mit `planFreigabePflicht: true` |

### 1.3 Schwächen (Befunde)

- **S1 Sichtbarkeitsverlust beim Wiederöffnen.** Zurücknehmen macht künftige Tage des Monats für Beschäftigte unsichtbar
  (`istEntwurfstag`, `planfreigabe.mjs:81`); einen Entwurf neben einem sichtbaren Stand gibt es nicht (PR-B-Nachweis,
  „Entwurfsweg“). Wer am Vortag noch seinen Dienst sah, sieht „noch nicht veröffentlicht“.
- **S2 Betriebe ohne Planfreigabe.** `planFreigabeAktiv` falsch ⇒ nichts ist Entwurf ⇒ alle künftigen Tage sichtbar;
  Intelligence ist dort dauerhaft gesperrt (`plan-sichtbar`, PR-B). Übergangsregel `planfreigabe.mjs:16–23`.
- **S3 „Veröffentlicht“ ist kein Stand.** Nach der Freigabe sind Änderungen sofort live (`plan.js:47–68`); `planstaende`
  hält nur die Abweichungen zum Freigabezeitpunkt, nicht den aufgelösten Plan; Stammdatenänderungen (Dienstzeiten, Einheit,
  Zyklus) ändern veröffentlichte Tage ohne Version und Mitteilung (nur Schichtmodelle gesperrt, `schichtzuordnung.mjs:218`).
- **S4 Race zwischen Freigabe und Änderung.** Freigabe ist ein Client-Schreiben in den **Kern**, Einteilungen liegen in der
  **Monatsscherbe**. Ändert eine zweite Person gleichzeitig eine Einteilung des Monats, ist das im Drei-Wege-Abgleich kein
  Streit (`bestand.mjs:752–760`): Freigegeben ist ein Stand, den die freigebende Person nie gesehen hat; das Abbild
  `planstaende` passt nicht zum gespeicherten Plan. Kein Server-Nachprüfen, keine Basisversion.
- **S5 Mitteilung an alle.** Auch die erneute Freigabe („Stand N“) geht an alle aktiven Personen (`plan.js:159–165`) — nicht
  „nur eigene Änderungen“ (Entscheidung 28.11. b).
- **S6 Klarname in der Freigabe.** `freigaben[ym].durch` = Vor- und Nachname (`plan.js:158`, `:167`), sichtbar für alle
  Rollen (`sicht.mjs:678`).
- **S7 Lücke Planvorschlag-Übernahme (WP-I7).** `vorschlagErzeugen`/Übernahme (`server/lib/planer-aktion.mjs:326–338`)
  prüfen Vergangenheit und Abschluss, aber nicht die Sichtbarkeit; der Nachweis nennt den Fall ausdrücklich („die
  Beschäftigten sehen die Änderung ohne Benachrichtigung“, `WP-I7-nachweis.md:1002`). Gemildert nur durch `PLANER_AN` AUS.
  Widerspricht Entscheidung 28.11. b → **T0** (gleicher Riegel wie PR-B).
- **S8 Wiederherstellung** ändert veröffentlichte Tage still (Abweichungen aus der Sicherung, `sicherungen.mjs:193ff`).

## 2. Zielarchitektur (Option C)

### 2.1 Grundsatz: veröffentlichter Stand bleibt die kanonische Quelle

`abweichungen` bleibt **der veröffentlichte (geltende) Stand**. Alle bestehenden Leser — Sicht, Kalender, Stempeln,
„Mein Dienst heute“, Ist/Konto/Zuschläge, Monatsabschluss, Lohnexport, Auskunft — lesen unverändert dieses Feld. Der
Entwurf ist eine **Überlagerung** in einem neuen Feld, das kein bestehender Leser kennt. Damit ist der Rückweg (Schalter
aus) sicher, und das Risiko konzentriert sich auf die neuen Wege.

- **Monat ohne Version** (nie veröffentlicht): wie heute — der ganze Monat ist Entwurf, `abweichungen` ist sein Inhalt,
  Beschäftigte sehen Tage nach heute nicht.
- **Monat mit Version vN:** `abweichungen` = veröffentlicht; `entwurfAbweichungen` = Entwurf; Planungsansichten zeigen
  „Entwurf = veröffentlicht ⊕ Überlagerung“.

### 2.2 Datenstrukturen

**Kern** (am Betrieb, durch die Betriebsgröße begrenzt):

```json
"veroeffentlichung": {
  "2027-01": {
    "version": 3,
    "inhalt": "sha256:…",
    "am": "2027-01-04T09:12:00Z",
    "von": "p-a1",
    "rolle": "planer",
    "art": "veroeffentlichung",
    "basisStand": 1842,
    "verlauf": [
      { "version": 1, "art": "migration", "am": "…", "von": "p-a1", "inhalt": "sha256:…", "geaendert": 0 },
      { "version": 2, "art": "sofortaenderung", "am": "…", "von": "p-b7", "inhalt": "sha256:…", "geaendert": 1 },
      { "version": 3, "art": "veroeffentlichung", "am": "…", "von": "p-a1", "inhalt": "sha256:…", "geaendert": 14, "empfaenger": 9 }
    ]
  }
},
"entwuerfe": {
  "2027-01": { "status": "offen", "basisVersion": 3, "entwurf": "sha256:…", "geaendertAm": "…",
               "zurPruefung": null }
}
```

- **Versionsschlüssel:** `JJJJ-MM@vN` plus `inhalt` = SHA-256 über den **aufgelösten** Monatsplan (je Person und Tag
  Dienstkennung bzw. frei; kanonisch sortiert). `art` ∈ `migration`, `veroeffentlichung`, `sofortaenderung`,
  `wiederherstellung`. `von` = Personenkennung (nie Name; S6 entfällt im neuen Modell). Verlauf ohne Person|Tag.
- **Kompatibilität:** `freigaben[ym]` wird bei jeder Version mitgeführt (`{ stand: version, zeit, durch: null }`), damit
  `planFreigabeAktiv`/`istEntwurfstag` und alle alten Leser unverändert wirken.

**Monatsscherbe** (neues Monatsfeld, Schlüssel `Person|JJJJ-MM-TT` wie `abweichungen`, `scherben.mjs:34`):

```json
"entwurfAbweichungen": {
  "p-a1|2027-01-12": { "wert": "S", "basis": "F", "herkunft": "mensch", "am": "…", "von": "p-a1" },
  "p-c3|2027-01-12": { "wert": null, "basis": "-", "herkunft": "centric-verbessern", "am": "…", "von": "p-a1" }
}
```

`wert`: Dienst, `"-"` (frei) oder `null` (Abweichung entfernen, Schichtfolge greift); `basis`: veröffentlichter Wert beim
Anlegen (für den Drei-Wege-Abgleich). Liegt in der Scherbe → Teilspeicherung, Abgleich je Monat, Sicherung und Aufbewahrung
greifen ohne neuen Mechanismus; `teilweg.mjs` muss das Feld als Zellfeld oder `NUR_SERVER` führen (Entscheidung in T1).

**Unveränderliches Abbild je Version** (eigener Blob, inhaltsadressiert, mandantengebunden):
`veroeffentlicht:<raum>:<mandantId>:<JJJJ-MM>:<sha256>` mit dem aufgelösten Monatsplan. Wird **vor** dem Bestandsschreiben
geschrieben (idempotent; ein verwaister Blob ist harmlos), der Kern referenziert ihn erst danach. Nie zwischen Mandanten
geteilt. Größe: 100 Personen × 31 Tage ≈ 3 100 Einträge ≈ 110 KB je Vollabbild; ab v2 genügt die Differenz.

**Differenzformat** (intern, Grundlage für Mitteilung und Prüfansicht):
`[{ "person": "p-a1", "tag": "2027-01-12", "vorher": "F", "nachher": "S" }]` — nur Person, Tag, Dienst; keine Gründe,
keine Herkunft, keine Bewertung.

**Sicherung/Wiederherstellung:** Überlagerung und Versionen gehören zum Betrieb und sind in der Sicherung. Beim
Zurückspielen: `entwurfAbweichungen`, `entwuerfe` und `veroeffentlichung` nur für `plan.publish` aus der Sicherung (Muster
RB-1, `sicherungen.mjs:304–310`); jede Wiederherstellung, die veröffentlichte künftige Tage ändert, erzeugt eine Version
`art: "wiederherstellung"` (behebt S8 in der Nachvollziehbarkeit). Rückgängig-Datensätze verfallen weiter (PR-B).
**Export:** Leitung vollständig (wie heute). **Auskunft:** eigene veröffentlichte Einteilungen wie heute; eigene
Entwurfszellen gekennzeichnet „Entwurf, nicht veröffentlicht“ (folgt der bestehenden bewussten Entscheidung
`RECHTEMATRIX.md:411–413`), ohne `von` (wie PR-B `uebernommenVon`). **Datenschutzlauf/Aufbewahrung:** `PLAN_FELDER`
(`aufbewahrung.mjs:115`) um `entwurfAbweichungen` erweitern; Abbilder und Verlauf folgen der Frist der Plandaten; verfallene
Entwurfszellen werden beim Tageswechsel bzw. Monatsabschluss entfernt.

### 2.3 Zustandsautomat je Monat

```
            (Migration / erste Veröffentlichung)
KEIN_STAND ──────────────────────────────────► VEROEFFENTLICHT vN
   ▲  (Rückweg Migration, Frist)                │  ▲        │
   └────────────────────────────────────────────┘  │        │ Zelle im Entwurf geändert
                                                    │        ▼
                    Sofortänderung (E-2a) → vN+1    │   ENTWURF_OFFEN (Basis vN)
                                                    │        │  ▲ Änderung setzt zurück
                     Verwerfen ─────────────────────┤        ▼  │
                                                    │   ZUR_PRUEFUNG (Entwurf-Hash eingefroren)
                     Veröffentlichen (atomar) ──────┘        │
                     → vN+1, Entwurf leer                    │
```

- Tageswechsel: Entwurfszellen mit Tag ≤ heute **verfallen** (werden nie wirksam, Zahl ins Protokoll, Zelle entfernt).
- Monatsabschluss: verfallene Reste werden entfernt; abgeschlossene Monate haben keinen Entwurf.
- „Zur Prüfung“ ist optional (Vier-Augen-Ablauf nicht vorgeschrieben); die Veröffentlichung prüft ohnehin den Entwurf-Hash.

### 2.4 Veröffentlichen (Serverweg)

`POST /api/plan-veroeffentlichen { ym, basisVersion, entwurf, bestaetigt }` — ohne `bestaetigt: true` nur Prüfung und
Differenz (Zahlen). Mit Bestätigung, unter der Raumsperre auf frisch gelesenem Stand:

1. Rechte: `plan.publish` UND Personenkennung der Sitzung (sonst `benutzerkennung-fehlt`); nie Demo-Fremdraum, nie
   Sicherungsschlüssel, nie Intelligence.
2. `basisVersion` = aktuelle Version, sonst 409 `veroeffentlichung-geaendert` (behebt S4); `entwurf` = aktueller
   Entwurf-Hash, sonst 409 `entwurf-geaendert`.
3. Nur Tage nach heute; Monat nicht abgeschlossen.
4. Befunde (Schutz-/Einsatzregeln) über den bestehenden „trotzdem“-Weg (`server/lib/bestaetigungen.mjs`), keine neue
   Prüflogik.
5. Abbild-Blob schreiben, dann **ein** `bestandSchreiben` mit erwartetem Stand (Journal, `bestand.mjs:245–260`, `journalPruefen` `:292`):
   Überlagerung in `abweichungen` übernehmen, Entwurf leeren, Version + Verlauf, `freigaben[ym]` spiegeln, Mitteilungen
   (2.6), Protokoll `plan-veroeffentlicht` (Monat, Version, Zahl Änderungen, Zahl Empfänger, Kennung, Rolle; nie Person|Tag).
6. Wiederholte Anfrage mit derselben Basis nach Erfolg: 409 `bereits-veroeffentlicht` mit der neuen Version (idempotent).

Die heutige Client-Freigabe (`plan.js:156–170`) bleibt für Betriebe ohne aktiviertes Modell; im aktivierten Betrieb weist
der Server Änderungen an `freigaben`/`veroeffentlichung` über `PUT /api/bestand` ab (Muster `rechte.mjs:1226–1232`).

### 2.5 Konfliktmodell (Drei-Wege je Zelle)

Basis = `basis` der Entwurfszelle, mein = `wert`, fremd = aktueller veröffentlichter Wert.

| Fall | Ergebnis |
|---|---|
| fremd = basis | Entwurfswert wird übernommen |
| fremd ≠ basis, mein = fremd | kein Streit, Zelle entfällt |
| fremd ≠ basis, mein ≠ fremd (z. B. Sofortänderung nach Krankmeldung) | **Konflikt**: Veröffentlichung abgelehnt (`entwurf-konflikt`, nur Zahl und Tage für Planung/Leitung); Planung entscheidet je Zelle (behalten / verwerfen) |
| Stammdaten seit Basis geändert (Inhalt-Hash der Basis ≠ aufgelöster heutiger Stand ohne Überlagerung) | Hinweis in der Prüfung, Differenz wird auf dem heutigen Stand neu gerechnet |

### 2.6 Mitteilungsmodell

- **Empfänger** = Personen mit mindestens einer Zeile in der Differenz (aufgelöster Plan vN → vN+1, nur Tage nach heute).
  Erste Version (v1, keine Migration): wie heute eine Mitteilung „Plan veröffentlicht“ an die im Monat eingeplanten Personen.
  Migration (art `migration`): **keine** Mitteilung (für Beschäftigte ändert sich nichts).
- **Inhalt** je Person: Monat, Zahl und Liste der **eigenen** Änderungen (Tag, vorher → nachher, Dienstzeiten). Keine Gründe,
  keine Bewertungen, keine anderen Personen, keine internen Kennungen. Ob ein Hinweis auf eine Mitwirkung von CENTRIC
  aufgenommen wird, ist offen (5.3).
- **Idempotenz:** Mitteilungskennung = `n-pub-` + Hash(Mandant, Monat, Version, Person); doppelte Kennung wird nicht erneut
  angelegt. Mitteilungen entstehen im selben Schreiben wie die Version (atomar); Push/Mail danach über die bestehende
  Zustellung mit Wiederholung (`zustellregeln.mjs`, Backoff). Scheitert die Zustellung, bleibt die Veröffentlichung gültig
  (Zustellprotokoll); scheitert die Veröffentlichung, entsteht keine Mitteilung.
- **Entwurfsänderungen:** nie eine Mitteilung (entschieden). Sofortänderung (E-2a): eigene Mitteilung wie heute
  (`plan.js:63–66`).

### 2.7 Rechtematrix (keine neuen Rechte für BR, SV, Beschäftigte)

| Rolle | Veröffentlichter Stand | Entwurf lesen | Entwurf schreiben | Veröffentlichen / Verwerfen | Migration bestätigen |
|---|---|---|---|---|---|
| Leitung | ✓ | ✓ | ✓ | ✓ (`plan.publish`, mit Person) | ✓ (`org.edit` + `plan.publish`, mit Person) |
| Planung | ✓ | ✓ | ✓ | ✓ (mit Person) | – |
| Schichtverantwortung (`subplaner`) | ✓ | eigene Einheit (wie heute) | eigene Einheit, wie heute `plan.edit.unit` | – | – |
| Betriebsrat | ✓ | ✓ (wie heute ganzer Plan, Mitbestimmung) | – | – | – |
| Beschäftigte | eigener und Teamplan wie heute, nur veröffentlicht + bis heute | – | – | – | – |
| Kunde (Altrolle) | ✓ | ✓ | ✓ | – (kein `plan.publish`, RB-3) | – |
| Demo | im Demoraum wie Rolle, keine Intelligence-Schreibwege (wie heute) | ✓ | ✓ | nur Demoraum | – |
| Intelligence | – | liest | **nur Entwurf**, mit Personenkennung der bestätigenden Person | **nie** | – |

### 2.8 Intelligence-Anbindung

- Übernahme (Planvorschlag WP-I7, Verbessern WP-I9 PR-B) schreibt in Monaten mit Version **in `entwurfAbweichungen`**,
  nie in `abweichungen`; in Monaten ohne Version wie heute. `monat-veroeffentlicht` entfällt dann für den Entwurf, bleibt
  aber für jeden Versuch, den veröffentlichten Stand zu schreiben.
- Rückgängig-Datensätze (`planerRueckgaengig`) bekommen das Ziel `entwurf` bzw. `bestand`; Rücknahme prüft gegen dasselbe
  Ziel; nach einer Veröffentlichung ist ein Entwurfs-Datensatz erledigt (verfällt), weil der Entwurf leer ist. Grenzen
  unverändert (entschieden).
- Basis-Fingerprint der Vorschläge um `entwuerfe[ym].entwurf` erweitern (heute ohne `freigaben`, PR-B Nachweis).
- Veröffentlichung bleibt ein menschlicher Schritt (2.4); keine Kette Vorschlag → Veröffentlichung.

### 2.9 Auswirkungen auf bestehende Funktionen

| Funktion | Auswirkung |
|---|---|
| Dienstplan-Ansichten Planung | Umschalter „Veröffentlicht vN / Entwurf“, Markierung geänderter Zellen, Differenzliste, Verwerfen, Veröffentlichen-Dialog |
| Beschäftigte, Mobil, Kalender-Feed | unverändert (lesen `abweichungen`); zusätzlich Versionskennung und „Stand vom“ |
| Tauschbörse, Ausschreibung, Krank-Ersatz | Sofortänderung nach E-2 (a: direkt + Version + eigene Mitteilung; b: in den Entwurf — dann Tausch erst mit Veröffentlichung wirksam) |
| Zeiterfassung, Plan-Ist, Konto | Soll nur aus dem veröffentlichten Stand; Entwurf nie Grundlage |
| Monatsabschluss, Lohnexport, WP-16c | unverändert; Abschluss entfernt Entwurfsreste |
| PWA/Offline (`sw.js:204–230`) | Beschäftigten-Cache enthält nie Entwurf (Sicht); Anzeige der Version im Offline-Hinweis |
| Benachrichtigungen | 2.6; `zustellregeln` Entwurfsregel bleibt |
| Audit | Verlauf je Monat, Protokoll `plan-veroeffentlicht`, `entwurf-verworfen`, `entwurf-verfallen`, `entwurfsmodell-migriert`; nur Kennungen und Zahlen |
| Import, Schichtmodell | `historischeSperre` greift weiter für Monate mit Version |

## 3. Migration und Rückwärtskompatibilität

### 3.1 Schalter

- Code-Konstante `ENTWURFSMODELL_AN = false` (Muster `PLANER_AN`: „ausschließlich der Schalter im Code“, PR-B
  `planer-verbessern-aktion.mjs:64`). Keine Umgebungsvariable, keine Betriebseinstellung, kein Kopf, kein Abfrageparameter,
  der ihn umgeht.
- Je Betrieb zusätzlich `einstellungen.entwurfsmodell = { aktiv, am, von }`, gesetzt **nur** über den Migrationsweg (3.3),
  wirksam nur bei Konstante an.
- E2E: Aktivierung nur im Testprozess der isolierten Testumgebung wie #622 (Lade-Haken ersetzt die Zeile, Schutz gegen
  `NODE_ENV=production`, Markerdatei, synthetischer Seed, `e2e/` nicht im Bau-Kontext).

### 3.2 Betriebe mit aktiver Planfreigabe

Datenneutral: je freigegebenem Monat `freigaben[ym].stand` → `veroeffentlichung[ym].version` (Mindestwert 1), `von: null`
(`altbestand`; der gespeicherte Name wird nicht übernommen), Abbild = **heute sichtbarer aufgelöster Stand** (der Inhalt
zum ursprünglichen Freigabezeitpunkt ist nicht rekonstruierbar, `planstaende` hält nur Abweichungen — ehrlich als
`art: "migration"`). Nicht freigegebene Monate bleiben „ohne Version“ = Entwurf. Für Beschäftigte ändert sich nichts.
Aktivierung je Betrieb nach E-4.

### 3.3 Betriebe ohne Planfreigabe (B-2)

1. **Trockenlauf** (Leitung, lesend): zeigt Monate des Horizonts (E-3), Zahl Personen und Tage je Monat, und was danach für
   Beschäftigte **unsichtbar** würde (Monate jenseits des Horizonts, in denen heute die Schichtfolge sichtbar ist). Keine
   Namen im Protokoll.
2. **Bestätigung** (Leitung mit Person, `org.edit` + `plan.publish`, ausdrücklicher Text): je Monat des Horizonts Version 1
   `art: "migration"` = heute sichtbarer Stand; `planFreigabePflicht = true`; Protokoll `entwurfsmodell-migriert` (Zahl
   Monate, Kennung). Keine Mitteilung.
3. **Rückweg** innerhalb der Frist (E-3), nur solange keine Version > 1 entstand: Versionen entfernen, Pflicht auf den
   gespeicherten Vorwert (eigener Serverweg, nicht über das Einrasten `rechte.mjs:1290`).
4. **Nie bestätigt:** nichts ändert sich; Intelligence-Schreibwege bleiben `plan-sichtbar` gesperrt; die Aufgabe „Planfreigabe
   aktivieren“ bleibt.
5. Keine automatische Umstellung produktiver Betriebe, kein Betreiber-Sammellauf.

### 3.4 Rollback

Konstante aus ⇒ Lesepfad ignoriert `entwurfAbweichungen`, `entwuerfe`, `veroeffentlichung`; `abweichungen` und das
gespiegelte `freigaben` wirken wie heute. Entwürfe ruhen (nicht verloren), Intelligence fällt auf die PR-B-Sperren zurück.
Kein Datenrückbau nötig.

## 4. B-3: von gemeinsamen Codes zu personengebundenen Berechtigungen

**Ist:** Selbststart erzeugt einen Leitungs-Erstanmeldecode (bindet bei der Erstanmeldung eine Person,
`server/lib/erstleitung.mjs:13–33`) und einen **Planungscode ohne Person**, optional Codes für Schichtverantwortung,
Beschäftigte, Betriebsrat ohne Person (`server/funktionen/starten.mjs:106–145`, `person: null`). Ein gewöhnlicher
Leitungscode ohne Person ist seit F-0 gesperrt (`erstleitung.mjs:158–162`); andere Rollen ohne Person sind weiter nutzbar
(`sitzung.person` leer ⇒ PR-B `benutzerkennung-fehlt`). Kontozugänge tragen immer eine Person
(`server/funktionen/anmeldung.mjs`, Kopf). Persönliche Codes und Einladungen: WP-18 (INTEGRATED).

| Schritt | Inhalt | Aufwand (PT) |
|---|---|---|
| B3-1 Inventur | lesend: Zahl der Zugänge ohne Person je Betrieb und Rolle (ohne Codes, ohne Namen) | 0,5–1 |
| B3-2 Hinweis und Assistent | Leitung sieht „Planungszugang ohne Person“; Person wählen/anlegen → Einladung (WP-18-Weg) → nach erster persönlicher Anmeldung Angebot, den gemeinsamen Code zu sperren | 2–4 |
| B3-3 Selbststart | Planungscode künftig nicht ohne Person; Leitung lädt nach der Erstanmeldung ein (E-5) | 1–2 |
| B3-4 Übergang | Frist (E-5); danach gelten personengebunden nur die NEUEN Wege (Intelligence-Schreiben, Veröffentlichen im neuen Modell, Migration bestätigen) | 0,5–1 |

**Unverändert müssen bleiben:** Lesen; bestehende Schreibwege der Zugänge ohne Person (Planbearbeitung über
`PUT /api/bestand`, Anträge, Freigabe im Altmodell); Demozugänge; Betreiber; Sicherungsschlüssel. Ein Entzug bestehender
Wege ist nicht Teil dieser Vorlage. Abhängigkeit: Option C-Aktivierung je Betrieb (3.2/3.3) setzt mindestens eine Leitungs-
oder Planungsperson mit persönlichem Zugang voraus.

## 5. Risiken, Mitbestimmung, Tests

### 5.1 Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Datenintegrität: Überlagerung und veröffentlichter Stand laufen auseinander | ein Schreiben, Basis- und Entwurf-Hash, Zell-Basis, Abbild-Hash |
| Mandantentrennung bei Abbild-Blobs | Schlüssel mit Raum und Mandant, keine mandantenübergreifende Inhaltsadressierung, Test |
| Race Freigabe/Änderung (S4) | Serverweg unter Raumsperre, `basisVersion`, `entwurf`-Hash |
| Mitteilungsdoppelversand | feste Kennung je Version und Person, Mitteilung im selben Schreiben |
| Sichtbarkeitsverlust | Option C beseitigt S1; Migration zeigt Unsichtbares vorher (3.3) |
| Speicherwachstum | Abbild nur bei Version, Differenz ab v2, Aufbewahrungsfrist; Größe ≈ 110 KB je Vollabbild bei 100 Personen |
| Sicherung/Wiederherstellung | Felder nach RB-1-Muster, Version `wiederherstellung`, Rückgängig verfällt |
| Viele Client-Schreibwege (`plan.js`, `assistenz.js`, `ausschreibung.js`) schreiben `abweichungen` direkt | Server weist im aktivierten Betrieb direkte Schreibvorgänge in Monaten mit Version ab, außer als Sofortänderung (E-2); größte Aufwandsunsicherheit (T3) |
| Stammdatenänderung ändert veröffentlichte Tage (S3) | Hinweis in der Prüfung (2.5); weitergehende Sperre: Folgeentscheidung |

### 5.2 Mitbestimmung (nur benannt, nicht vorentschieden)

§ 87 Abs. 1 Nr. 2 BetrVG (Beginn und Ende der täglichen Arbeitszeit, Verteilung auf die Wochentage) betrifft Dienstplan
und dessen Veröffentlichung; ob eine Veröffentlichung einen Mitbestimmungsstatus (z. B. nach Betriebsvereinbarung)
voraussetzt, ist betrieblich/rechtlich zu klären. Der Betriebsrat behält die Sicht auf den Entwurf vor der Veröffentlichung
(wie heute). § 87 Abs. 1 Nr. 6 BetrVG kann für Protokolle mit Benutzerkennung berührt sein. KI-VO: Beschäftigungskontext
(Anhang III Nr. 4) und Betreiberpflichten (Art. 26, u. a. menschliche Aufsicht und Information der Beschäftigtenvertretung)
— Bewertung bleibt bei der Rechtsprüfung (E-18).

### 5.3 Offen (fachlich/rechtlich)

Hinweis auf CENTRIC-Mitwirkung in der Mitteilung an Beschäftigte; Mitteilung bei Wiederherstellung; Sperre für
Stammdatenänderungen in Monaten mit Version; Auskunft der bestätigenden Person über eigene `von`-Einträge (PR-B-Kehrseite);
Sondereinsätze und Ausschreibungs-Vergabe an Entwurfstagen (`RECHTEMATRIX.md:393–398`).

### 5.4 Testkonzept

Unit/HTTP je Teilpaket; Pflicht-Mutationen (jede einzeln rot): Sicht liefert Entwurfszelle an Beschäftigte; Veröffentlichen
ohne Basisprüfung; ohne Entwurf-Hash; Mitteilung an Person ohne eigene Änderung; Mitteilung mit Grund oder fremder Person;
zweite Mitteilung bei Wiederholung; Intelligence schreibt `abweichungen` in Monat mit Version; Rückgängig greift nach
Veröffentlichung; Migration ohne Bestätigung; Rückweg nach Version 2; verfallene Entwurfszelle wird wirksam;
Wiederherstellung übernimmt Entwurf ohne `plan.publish`; Schalter über Umgebung umgehbar; Abbild eines fremden Mandanten
lesbar. Gleichheit Server/Oberfläche/Kalender (wie `pruefungen/kalender-feed-live.test.js`). E2E isoliert wie #622: zwei
synthetische Betriebe, Rollen Leitung/Planung/SV/BR/Beschäftigte, Wiederöffnen ohne Sichtverlust, Konflikt mit
Sofortänderung, Offline-Anzeige, axe.

## 6. Aufwand, Reihenfolge, Zuordnung

### 6.1 Teilpakete (Personentage, Schätzung, nicht belegt)

| Teil | Inhalt | PT min–max |
|---|---|---|
| T0 | Sichtbarkeits-Riegel für die Planvorschlag-Übernahme (S7), gemeinsam mit PR-B | 0,5–1 |
| T1 | Datenmodell, Lesepfad, Sicht-Katalog, Teilweg, Gestalt, Kompatibilitätsspiegel | 3–5 |
| T2 | Serverweg Veröffentlichen (atomar, Hashes, Abbild, Protokoll, „trotzdem“) | 3–5 |
| T3 | Schreibwege in den Entwurf, Sofortänderung (E-2), Serverabweisung direkter Schreibvorgänge | 4–8 |
| T4 | Mitteilungsmodell (Differenz, Empfänger, Idempotenz, Texte) | 2–3 |
| T5 | Intelligence-Anbindung (Entwurfsziel, Rückgängig, Basis) — mit WP-I9 PR-C | 2–4 |
| T6 | Sicherung, Wiederherstellung, Export, Auskunft, Aufbewahrung | 2–3 |
| T7 | Migration (3.2/3.3), Trockenlauf, Rückweg | 3–5 |
| T8 | Oberfläche Planung (Umschalter, Differenz, Dialoge) | 4–7 |
| T9 | E2E isoliert, Mutationsläufe | 2–4 |
| **Summe C** | | **25,5–45** |
| B-3 | B3-1…B3-4 | 4–8 |

Unsicherheit: T3 und T8 (Zahl der Client-Schreibwege, Tausch/Ausschreibung), T7 (Horizont, reale Bestandsformen).

### 6.2 Reihenfolge und Abhängigkeiten

T0 (sofort, unabhängig) → Entscheidung E-1…E-6 → T1 → T2 + T4 → T6 → T3 → T5 (zusammen mit **WP-I9 PR-C**; PR-C kann bis
dahin mit den PR-B-Sperren ohne Entwurf gebaut werden, die Übernahme-Ziele ändern sich erst mit T5) → T8 → T7 → T9.
B3-1/B3-2 parallel ab Entscheidung; B-3 vor T7 abgeschlossen (Aktivierung braucht persönlichen Zugang).

### 6.3 Zuordnung zu bestehenden Paketen (keine neuen Pakete)

| Teil | Kandidat | Bemerkung |
|---|---|---|
| T1–T4, T6–T8 | **WP-23** „Entwürfe nicht an Beschäftigte ausliefern“ (INTEGRATED) | fachlich der Eigentümer; Wiederöffnen/Erweitern = Betreiberentscheidung |
| T1 (Speicherteil) | WP-48 (IN_PROGRESS) | Scherbenfeld, Teilweg, Versionen |
| T0, T5 | WP-I9 (BLOCKED) / WP-I7 | T0 gehört fachlich zu WP-I7; WP-I9-Schätzung 7–12 PT deckt den Kern NICHT |
| B-3 | WP-18 (INTEGRATED), WP-44 (BLOCKED) | Einladungsweg vorhanden; Altcodes/Rotation |
| — | WP-16c | passt nicht (Lohn-Korrekturrevisionen); nur Muster Revision/Differenz übertragbar |

Ergebnis: **entschieden 2026-11-29 (E-6)** — WP-23 ist für den Kern wiedergeöffnet (Status IN_PROGRESS); WP-I7 (T0), WP-I9 (PR-C/T5), WP-48, WP-18/WP-44 werden bei Umsetzung über `notiz` ergänzt (WP-I9 bewusst nicht angefasst), keine neuen Pakete.
