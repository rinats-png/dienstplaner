# WP-48 Differenzierte Konfliktauflösung der Teilspeicherung (Befund B-TW1)

Stand 2026-11-30. Auftrag: Betreiberentscheidung 2026-11-30 19:32 (R2, Datenintegrität). Branch
`acc45/teilkonflikt-differenziert`, Basis `acc45/teilspeicherung-inkrement` (PR #698, Kopf 201df79c, zum Zeitpunkt der Arbeit
nicht gemergt). **Nichts aktiviert:** `CENTRIC_TEILSPEICHERUNG` bleibt AUS (Vorgabe, `.env.example`, `RELEASE-SCHALTER.json`,
regulärer E2E-Testserver). Wirksam wird das hier Beschriebene nur, wenn der Server die Fähigkeit `teile` meldet.

Genehmigte Anforderungen (2026-11-30): personenbezogene **und** feldbezogene Konflikte; automatische Zusammenführung
unabhängiger Änderungen; gezielte Entscheidung nur bei tatsächlich widersprüchlichen Änderungen; persönliche
Anzeigeeinstellungen getrennt von Personalstammdaten; Lösch- und Änderungskonflikte; **kein stilles Überschreiben fremder
Änderungen**; Nebenläufigkeitstests, Mutationsnachweise, Browser-E2E, unabhängiges Review. Berechtigungen und
Datenverlustschutz bleiben verbindlich.

---

## 1 Ist-Analyse

### 1.1 Server (`server/lib/teilweg.mjs`, unverändert durch diese Arbeit)

- Segmente: **Kernfeld** `kern:<feld>` (ganzer Feldwert, ersetzt, Basisversion = sha256-Präfix über das stabile JSON des
  Felds **in der Sicht der Rolle**) und **Monatszelle** (`abweichungen`/`erfassung`, Schlüssel `Person|Datum`,
  Erwartungswert `alt`, compare-and-set).
- `teileAnwenden`: je Kernfeld Konflikt, wenn `basis ≠ version(aktuell)` und `wert ≠ aktuell`; ein Konflikt → 409
  `TEILE_KONFLIKT` für die ganze Anfrage mit `{ konflikt: { kern: [{ feld, aktuell, version }], zellen: [...] } }`.
- Danach `virtuell = Sicht ⊕ Δ` durch die **unveränderte** Schreibkette (Rechte, Rückfüllung verborgener Felder,
  Fachprüfung, ein Journal). Es gibt keinen zweiten Rechtepfad.
- `personen` ist **ein** Kernfeld: die Liste aller Personen des Betriebs in der Sicht der Rolle. Die Sicht der Planung und
  Leitung (`sicht.mjs` `vollPersonSicht`) enthält auch an fremden Personen die persönlichen Anzeigeeinstellungen
  (geprüft in `wp48-konflikt-differenziert.test.js` C; der Kommentar in `e2e/teilweg-echtserver.spec.mjs`, die Planung sehe
  die Dichte anderer nicht, trifft für `vollPersonSicht` nicht zu). Beschäftigte und Schichtverantwortung sehen fremde
  Personen nur gekürzt; die Rückfüllung (`rechte.mjs`) setzt Verborgenes aus dem Gespeicherten zurück.
- Befund am Rand (nicht Teil dieses Auftrags, nicht geändert): `startansicht` und `wenigerBewegung` stehen in
  `EIGENE_PERSON`, aber nicht in `SELBST_FELDER` (`rechte.mjs`) — Beschäftigte können sie lokal umstellen, der Server
  übernimmt sie für diese Rolle nicht.

### 1.2 Oberfläche

- `src/app/teilkonflikt.js` (reine Logik): Basis + Versionen, `deltaBilden` (Kernfeld = ganzer Wert mit Basisversion),
  `antwortVerarbeiten` (409 → `konfliktUebernehmen`: aktueller Wert in die Basis, **eine Frage je Kernfeld**),
  `aufloesen` („fremd“ setzt den ganzen Feldwert, „meins“ lässt den lokalen Stand), `neuAufsetzen` (frisches GET,
  ABA-Schutz für Unklares), `frageText`.
- `src/app/teilweg-steuerung.js`: ein Speichervorgang (`teilSpeichern`, höchstens 3 Runden), `vollVorbereiten`
  (Drei-Wege je Zelle/Kernfeld vor dem Rückfall auf den Voll-PUT), `teilEntscheiden`.
- `src/ansichten/teilkonflikt.jsx`: Fenster „gleichzeitig geändert“, je Frage eine Radiogruppe („Fremdes übernehmen“ /
  „Meins setzen“), kein „alles übernehmen“ (Betreiberentscheidung 2026-11-18, Option A, WP48-TEILSPEICHERUNG.md 6.4).

### 1.3 Befund B-TW1 (WP48-TEILSPEICHERUNG.md 7.12, `e2e/teilweg-echtserver.spec.mjs` Schritt M)

Leitung ändert den Nachnamen von p1, die Planung (alter Stand) nur ihre eigene Dichte. Beide Änderungen betreffen
`kern:personen` → 409 → **eine** Frage „Stammdaten: Personal“. „Meins setzen“ sendet das ganze Personal aus dem lokalen
Stand der Planung — der Nachname der Leitung ist danach überschrieben. Ursache: Die Entscheidungseinheit (Kernfeld) ist
gröber als die Änderungseinheit (Person × Eigenschaft). Dasselbe gilt für „Fremdes übernehmen“ in Gegenrichtung (die
eigene, unabhängige Änderung geht verloren) und für `vollVorbereiten` (eine Frage je Kernfeld).

---

## 2 Zielentwurf

### 2.1 Kernentscheidung: Zusammenführung in der Oberfläche, Server und Protokoll unverändert

Die feinere Konflikteinheit **Eintrag × Eigenschaft** (Person × Feld) entsteht als **deterministische
Drei-Wege-Zusammenführung in der Oberfläche**; der Server bleibt der einzige Schiedsrichter über die Version des
Kernfelds (compare-and-set) und über Rechte.

Ablauf bei 409 für ein zusammenführbares Kernfeld:

1. Der Server liefert (wie heute) `aktuell` und `version` des Felds.
2. Die Oberfläche hat `alt` (ihre Basis vor dem Senden) und `meins` (ihren **jüngsten** lokalen Stand) und rechnet
   `mischen(alt, meins, aktuell)` je Eintrag (Kennung `id`) und je Eigenschaft (Abschnitt 3).
3. Unabhängige Änderungen werden übernommen: lokal steht danach `aktuell` ⊕ eigene Änderungen; Basis = `aktuell`,
   Basisversion = `version` (Wert und Version gehören zusammen, Befund der Modellprüfung Teil 2).
4. Nur echte Widersprüche werden zu Fragen — **je Person und Eigenschaft** bzw. **je Person** bei Löschung gegen Änderung.
5. Ohne Frage geht das zusammengeführte Feld sofort wieder hinaus (neuer Teil-POST mit der neuen Basisversion). Hat
   inzwischen ein Dritter geschrieben, folgt wieder 409 und wieder die Zusammenführung (begrenzte Runden).

Warum nicht auf dem Server (Versionen je Person/Feld, neues Segment `eintrag`)?

| Kriterium | Oberfläche mischt (gewählt) | Server-Segment je Person × Feld |
|---|---|---|
| Rechte | unverändert: Server sieht einen ganzen Feldwert wie heute (`Sicht ⊕ Δ`, Rückfüllung) | neue Patch-Semantik auf verschachtelten Personen, Rückfüllung je Patch neu zu prüfen |
| Seitenkanal | keiner neu: es wird nur gemischt, was die Sicht der Rolle ohnehin zeigt | Versionen je Person müssen über die Sicht gerechnet werden (sonst verrät die Version verborgene Felder) |
| Protokoll/Format | **unverändert** (`format: 1`); alte und neue Oberflächen sprechen dasselbe | neues Format, Gleichlauf alter Oberflächen, Formatwechsel |
| Atomarität | weiter ein Kernfeld je compare-and-set, ein Journal | mehrere Teilsegmente je Feld |
| Prüfaufwand | reine Funktion, modellbasiert prüfbar ohne Netz | Server, Rundweg, Mutanten, Rechtematrix neu |
| Nachteil | 409-Antwort trägt weiter das ganze Feld; eine Runde mehr bei unabhängigen Änderungen | — |

Der Zusatzweg (409 → zweiter POST) kostet nur bei tatsächlicher Gleichzeitigkeit eine Runde. Kein Fremdwert wird je
geschrieben, den der Server nicht gerade als aktuell gemeldet hat; der zweite POST trägt die neue Basisversion und
scheitert, sobald jemand dazwischen schreibt.

### 2.2 Welche Kernfelder

`MISCHBAR = ["personen"]` (ausdrückliche Liste). Weitere Listen mit Kennungen (`dienstarten`, `wuensche`, `anfragen`,
`abwesenheiten`, …) bleiben bei der Frage je Kernfeld — **offene Entscheidung E-K1** (Abschnitt 9): Jede Liste hat eigene
Semantik (Reihenfolge, Querbezüge, serverseitige Zusammenführung bei Beschäftigten), die vor der Freigabe einzeln geprüft
werden soll. Die Funktion ist allgemein (beliebige Liste von Objekten mit eindeutiger `id`).

Zusammenführbar ist ein Feld nur, wenn **alle drei Stände** (`alt`, `meins`, `aktuell`) Listen von Objekten mit einer
Kennung (`string`/`number`, nicht leer) sind und jede Kennung je Liste **genau einmal** vorkommt. Sonst: bisherige Frage je
Kernfeld (sicherer Rückfall, kein Verlust).

### 2.3 Persönliche Anzeigeeinstellungen

`PERSOENLICHE_EINSTELLUNGEN = kontrastmodus, feldmodus, thema, dichte, tour, einfuehrung, handbuch, startansicht,
wenigerBewegung` (Teilmenge von `EIGENE_PERSON`/`SELBST_FELDER`; ein Gleichlauftest erzwingt das).

- **Datenmodell unverändert:** Die Einstellungen bleiben Eigenschaften der Person. Eine Auslagerung in ein eigenes
  Kernfeld/eigenen Endpunkt wäre eine Migration aller Bestände, berührt Sicht, Rechte und Rückfüllung und ist für die
  Konfliktfreiheit **nicht nötig**: Die Zusammenführung je Eigenschaft trennt sie bereits vollständig von Stammdaten
  (Dichte der Planung und Nachname einer Person sind verschiedene Einheiten und kollidieren nie).
- **Bedienung getrennt:** Eine echte Kollision einer Anzeigeeinstellung (dieselbe Person ändert sie auf zwei Geräten
  verschieden) heißt „Anzeigeeinstellung von *Name*: Farbstimmung“ mit dem Hinweis „Betrifft nur die Darstellung, keine
  Personaldaten.“; Stammdaten heißen „Stammdaten von *Name*: Nachname“. Sie stehen nie in derselben Frage.
- Auch bei Anzeigeeinstellungen wird **nicht** still entschieden (kein „letzte gewinnt“): Die Anforderung „kein stilles
  Überschreiben“ gilt ohne Ausnahme; der Fall ist selten (zwei eigene Geräte gleichzeitig).

### 2.4 Bedienung (Fortschreibung von Option A, keine Änderung der Entscheidung)

Option A bleibt: Wahl **je Einheit** zwischen „Fremdes übernehmen“ und „Meins setzen“, kein „alles übernehmen“. Neu ist
nur die Einheit: statt „Stammdaten: Personal“ eine Frage je widersprüchlicher Person × Eigenschaft. Unabhängige
Änderungen erzeugen **kein Fenster** mehr. Das Fenster (`teilkonflikt.jsx`) bleibt unverändert; nur `frageText` liefert
die neuen Titel/Werte.

---

## 3 Konfliktmatrix und Zusammenführungsregeln

Bezeichnungen: `a` = Basis (alt), `m` = meins (jüngster lokaler Stand), `f` = fremd (aktuell vom Server); „—“ = Eintrag
fehlt. „gleich“ = stabiles JSON gleich, fehlend ≙ `null` (wie Server und bisherige Logik).

### 3.1 Je Eintrag (Person)

| a | m | f | Ergebnis | Frage? |
|---|---|---|---|---|
| beliebig | X | X (gleich) | X | nein |
| A | A | F | F (nur fremd geändert) | nein |
| A | M | A | M (nur ich geändert) | nein* |
| — | M | — | M (ich angelegt) | nein* |
| — | — | F | F (fremd angelegt) | nein |
| A | — | A | entfernt (ich gelöscht) | nein* |
| A | A | — | entfernt (fremd gelöscht) | nein |
| A | — | — | entfernt (beide gelöscht) | nein |
| A | M | — | vorläufig M | **ja**: „von anderen entfernt, von dir geändert“ (Löschung/Änderung) |
| A | — | F | vorläufig entfernt | **ja**: „von dir entfernt, von anderen geändert“ (Änderung/Löschung) |
| A | M | F (beide geändert) | je Eigenschaft, 3.2 | je Eigenschaft |
| — | M | F (beide angelegt, gleiche Kennung, verschieden) | vorläufig M | **ja**: „doppelt angelegt“ (Anlage/Anlage, je Eintrag) |

`*` = im **vorsichtigen** Modus (3.4) eine Frage, wenn `m ≠ f`.

### 3.2 Je Eigenschaft eines Eintrags (beide Seiten haben ihn geändert)

| a | m | f | Ergebnis | Frage? |
|---|---|---|---|---|
| beliebig | X | X | X | nein |
| A | A | F | F | nein |
| A | M | A | M | nein* |
| A | M | F (verschieden) | vorläufig M | **ja** je Person × Eigenschaft |

Verschachtelte Werte einer Eigenschaft (`zugehoerigkeit`, `verfuegbarkeit`, `qualifikationen`, …) sind **eine** Einheit
(ganzer Wert), wie Kernfelder heute — kein tieferer Patch (Alternative d aus dem Entwurf: fehleranfällig).

### 3.3 Reihenfolge der Liste

Ergebnis in der Reihenfolge von `f`; Einträge nur aus `m` (eigene Anlage, oder eigene behaltene nach fremder Löschung)
direkt hinter ihrem nächsten Vorgänger aus `m`, sonst vorne. Hat **ich** die Reihenfolge gemeinsamer Einträge geändert
(Folge der gemeinsamen Kennungen in `m` ≠ in `a`), ist das nicht als Einzeländerung darstellbar → **nicht
zusammenführbar** → bisherige Frage je Kernfeld (explizit, kein Verlust). Die Oberfläche sortiert das Personal heute nur in
der Anzeige; das Kernfeld wird nicht umsortiert.

### 3.4 Vorsichtiger Modus (ABA-Schutz, Auflage aus 7.2/7.6)

War die eigene Sendung des Felds **unklar** (Netz weg nach dem Senden, `unklar` enthält `k:<feld>`) oder ist zu einem
Eintrag noch eine **Frage offen**, ist bei den betroffenen Einheiten weder „nur ich“ noch „nur fremd geändert“ sicher:
- `f = a`, `m ≠ a`: meine Sendung kam womöglich an, und jemand hat sie zurückgenommen (ABA);
- `m = a`, `f ≠ a` (unabhängiges Review, HOCH-1): `f` ist womöglich **meine** unklar gesendete Änderung, die ich lokal
  zurückgenommen habe (Rückgängig, Löschen und wiederherstellen, Anlegen und wieder entfernen).

Für eine vorsichtige Einheit gilt deshalb: `m ≠ f` ⇒ **immer Frage**. Vorsichtig sind bei unklarer Sendung genau die
Einheiten, die der unklar gesendete Feldwert gegenüber `a` änderte (`{ gesendet }` aus dem Delta der Sendung); ist er nicht
verfügbar, alle Einheiten des Felds. Bei offener Frage genau die betroffenen Einträge/Eigenschaften. Unberührte Einheiten
werden weiter frei zusammengeführt.

Ebenfalls aus dem Review: Haben **beide** Seiten einen Eintrag mit derselben neuen Kennung angelegt (`a` fehlt) und
unterscheiden sie sich, ist das eine Frage je Eintrag („doppelt angelegt“), keine Verschmelzung je Eigenschaft.

### 3.5 Mehrfachänderungen

Jede widersprüchliche Person × Eigenschaft ist eine eigene Frage (Kennung `e:<feld>:<id>:<eigenschaft>`, bei
Löschung/Änderung `e:<feld>:<id>:*`); alle übrigen Änderungen beider Seiten bleiben. Zellen- und Kernfeldfragen anderer
Felder bestehen unverändert daneben. Ändert die Person nach dem Öffnen des Fensters weiter, gilt „Fremdes übernehmen“ nur
für die gefragte Eigenschaft, alle anderen bleiben (Anwendung als gezielter Eingriff in den jüngsten lokalen Stand).

---

## 4 Datenmodell- und Zustandsänderungen (nur Oberfläche)

- **Kein** Bestandsfeld, keine Migration, kein neues Serverfeld.
- Zustand des Teilwegs (`teilkonflikt.js`): neues, vorübergehendes Feld `mischen: [{ feld, alt, fremd, vorsichtig }]`
  zwischen der 409-Antwort und der Anwendung auf den jüngsten lokalen Stand; neue Frageart
  `{ id, art: "eintrag", feld, eintrag, prop|null, meins, fremd, meinsDa, fremdDa }`.
- Neue reine Funktionen: `eintraegeMischen(alt, meins, fremd, vorsichtig)`, `mischungAnwenden(zustand, lokal)`;
  `aufloesen` wendet „fremd“ je Eintrag/Eigenschaft als gezielten Eingriff an; `neuAufsetzen` und `vollVorbereiten`
  mischen `personen` ebenso (gleiche Regel auf allen drei Wegen).
- `teilweg-steuerung.js` `teilSpeichern`: neues Zwischenergebnis `mischen` → zusammenführen, lokalen Stand übernehmen
  (`uebernehmen` ohne ETag), ohne Frage weitersenden; Rundenzahl 3 → 5.
- `speicher.js`: `uebernehmen(b, e)` hebt die Voll-PUT-Sperre nur noch mit einem ETag auf (eine Zusammenführung nach 409 ist
  kein frisch gelesener Stand).
- `feldbezeichnungen.js`: `bezeichneEigenschaft(feld, prop)` (Nachname, Farbstimmung, …).

## 5 Wire- und Versionskompatibilität

- `format: 1`, Rumpf, Antworten, Versionen, Grenzen: **unverändert**. Kein Serverquelltext geändert.
- Schalter AUS ⇒ `teilwegStart` = null ⇒ keiner der geänderten Wege läuft; der Voll-PUT trägt bitgleich den heutigen
  Rumpf (bestehende Prüfung `wp48-5-oberflaeche` „Schalter aus“).
- Alte Oberfläche + neuer Server und umgekehrt: identisches Protokoll; eine alte Oberfläche zeigt weiter die Frage je
  Kernfeld (bekanntes Verhalten B-TW1), sie kann nichts überschreiben, was die neue nicht auch könnte.

## 6 Berechtigungen und Datenschutz

- Gemischt wird ausschließlich, was die Sicht der Rolle zeigt (`alt`, `meins`, `aktuell` stammen alle aus ihr). Was die Sicht
  verbirgt (bei Beschäftigten/Schichtverantwortung z. B. Geburtstag oder Telefon fremder Personen), kommt weder in Fragen
  noch in Texte; die Rückfüllung des Servers bleibt unverändert zuständig (geprüft: D7).
- Der zweite POST ist ein gewöhnlicher Teil-POST: dieselben Rechte (403), Fachprüfungen (409), Mandantentrennung
  (Betrieb aus der Sitzung). Beschäftigte, die fremde Personen „mitsenden“, ändern nichts (Server nimmt nur
  `SELBST_FELDER` der eigenen Person) — wie heute.

## 7 Rückweg

Ein Revert des Branches stellt das bisherige Verhalten her (Frage je Kernfeld). Kein Datenformat, kein Bestand, kein
Server betroffen; der Schalter bleibt AUS. Feinsteuerung ohne Revert: `MISCHBAR = []` schaltet die Zusammenführung ab.

## 8 Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Falsche Zusammenführung überschreibt still | Invariante I1 der Modellprüfung (jede vom Client geschriebene Person × Eigenschaft muss eine eigene Absicht oder ein „meins“ sein); Mutanten |
| ABA nach unklarer Sendung | vorsichtiger Modus (3.4), Prüfung mit verlorenem 200 |
| Endlosschleife bei Dauerwettlauf | höchstens 5 Runden je Speichervorgang, danach „nicht gespeichert, Änderungen bleiben“ |
| Reihenfolge ungewollt geändert | Reihenfolgeänderung der eigenen Seite → Rückfall auf Frage je Kernfeld |
| Doppelte/fehlende Kennungen | nicht zusammenführbar → Frage je Kernfeld |
| Sehr viele Fragen | je Widerspruch eine Gruppe; selten, weil nur echte Widersprüche fragen |
| Planung schreibt veraltete verborgene Felder | nicht möglich: verborgen ist nicht in der Sicht, Rückfüllung aus dem Gespeicherten |

## 9 Offene Entscheidungen

- **E-K1** Zusammenführung auf weitere Kernfelder mit Kennungen ausdehnen (`dienstarten`, `wuensche`, `anfragen`,
  `abwesenheiten`, …)? Empfehlung: einzeln, nach Prüfung der jeweiligen Semantik; bis dahin Frage je Kernfeld.
- **E-K2** Reihenfolgeänderung des Personals (falls eine Oberfläche das künftig erlaubt) als eigene Einheit?
  Empfehlung: erst bei Bedarf.

## 10 Teststrategie

1. **Einheit** (`pruefungen/wp48-konflikt-differenziert.test.js`): Konfliktmatrix 3.1–3.5 Zeile für Zeile,
   Reihenfolge, Unzusammenführbarkeit, vorsichtiger Modus, `aufloesen` je Wahl, Texte, Gleichlauf
   `PERSOENLICHE_EINSTELLUNGEN` ⊆ `EIGENE_PERSON`/`SELBST_FELDER`.
2. **Modellprüfung** (gleiche Datei): mehrere Oberflächen + Fremdschreiber gegen einen simulierten Teilweg-Server
   (Version je Kernfeld, verlorene Antworten, Wettläufe innerhalb eines Speichervorgangs), feste Startwerte,
   Invarianten I1 (kein Schreiben ohne eigene Absicht je Person × Eigenschaft), I2 (gespeicherte Absicht steht nach
   „gespeichert“ auf dem Server), I3 (Terminierung).
3. **Echter Client gegen echten Handler** (`pruefungen/wp48-5-oberflaeche.test.js`, neuer Block D): zwei bzw. drei
   Oberflächen (`src/speicher.js`) gleichzeitig (Teil-POSTs am Tor zurückgehalten und gleichzeitig freigegeben, beide
   Reihenfolgen), unabhängige Änderungen ohne Frage, echter Widerspruch je Person × Eigenschaft, Löschung gegen Änderung
   (beide Wahlen), Rechte (Beschäftigte fremde Zelle 403), Mandantentrennung.
4. **Server** (`pruefungen/wp48-teilweg.test.js` bleibt): mehrere gleichzeitige Teil-POSTs auf `kern:personen` — genau einer
   gewinnt je Version, keiner verliert still (neuer Fall).
5. **Mutanten** (`werkzeug/wp48-mutanten.mjs`, Kennungen KD1…): je eingebaute Schwäche muss eine Prüfung rot werden.
6. **Browser-E2E** (`e2e/teilweg-echtserver.spec.mjs`, echter Server mit Schalter AN): Schritt K wird „unabhängige
   Änderungen ohne Fenster“ (409 → automatisch 200, beide erhalten), Schritt M wird „echter Widerspruch der eigenen
   Farbstimmung“ (zweite Sitzung derselben Person), Frage „Anzeigeeinstellung von …“, „Meins setzen“ → eigener Wert, die
   gleichzeitige Stammdatenänderung der Leitung bleibt erhalten (**umgekehrte Erwartung** gegenüber 7.12 — beabsichtigt,
   B-TW1 behoben); neuer Schritt L: fremde Löschung/Anlage einer Person während eigener Änderung bleibt erhalten.

## 11 Umsetzung und Nachweise (Stand 2026-11-30)

Ein Branch/PR (Server unverändert, daher keine Gliederung in Server-/Client-PR nötig): `acc45/teilkonflikt-differenziert`
auf `acc45/teilspeicherung-inkrement` (PR #698).

**Geändert:** `src/app/teilkonflikt.js` (Zusammenführung, Fragen, Texte, `neuAufsetzen`), `src/app/teilweg-steuerung.js`
(`teilSpeichern` Ergebnis „mischen“, 5 Runden, `vollVorbereiten`, Sicherung), `src/speicher.js` (Sperre des Voll-PUT nur nach
frischem GET aufheben), `src/app/feldbezeichnungen.js` (Eigenschaften der Person). Kein Serverquelltext, kein Schalter, keine
Ansicht (`teilkonflikt.jsx` unverändert).

**Prüfungen (Läufe 2026-11-30, `TZ=UTC`, `--maxWorkers=1`):**

| Lauf | Ergebnis |
|---|---|
| `pruefungen/wp48-konflikt-differenziert.test.js` (Matrix, Verdrahtung, Gleichlauf, Modell 3000 Lagen) | 33/33 |
| `pruefungen/wp48-konflikt-differenziert-echt.test.js` (S, D1×3, D2, D3×2, D4, D5×4, D6, D7, D8) | 15/15, zweimal |
| Regression `wp48-gb-oeffnen`, `wp48-gb-lesen`, `speicher-409-konfliktsperre`, `wp48-5-konflikt`, `wp48-5-konflikt-modell`, `wp48-5-oberflaeche`, `speicher-403-begruendung`, `wp48-5-loeschlauf-knopf`, `wp48-teilweg-testumgebung`, `v4-3b-speicherlage` | 219 Tests grün (Spec-Vertrag angepasst, siehe unten) |
| `tsc -p jsconfig.json` | ohne Befund |
| Mutanten `werkzeug/wp48-mutanten.mjs --nur KD1…KD17` | 17/17 getötet |
| Browser `e2e/teilweg-echtserver.spec.mjs` (echter Server, Schalter AN nur dort), Projekt 1024x768 | grün, zweimal |
| Browser `e2e/teilkonflikt.spec.mjs` (gestellte Antworten, Schalter AUS, axe WCAG 2.2 AA), alle 8 Projekte | 8/8 |

**Bewusst umgestellte Erwartungen (Begründung: Betreiberentscheidung 2026-11-30, B-TW1 behoben):**
- `e2e/teilweg-echtserver.spec.mjs` Schritt K: vorher Fenster „Stammdaten: Personal“, jetzt 409 → von selbst 200, kein Fenster,
  beide Änderungen erhalten. Schritt M: vorher `toBe(lWert1)` (Befund: Änderung der Leitung überschrieben), jetzt
  `toBe(lWert2)` (bleibt erhalten) bei echtem Widerspruch der eigenen Farbstimmung; neu M2 („Fremdes übernehmen“) und L
  (fremde Löschung/Anlage). Seed-Personen ohne `rolle` darf auch die Leitung nicht entfernen (Server-Regel), deshalb legt die
  Leitung in K eine Person mit Rolle an, die sie in L entfernt.
- `e2e/teilkonflikt.spec.mjs`: die gestellte 409-Antwort enthält jetzt einen echten Widerspruch (Dichte, dritter Wert) und eine
  unabhängige Änderung; erwartet werden die Frage „Anzeigeeinstellung von …: Dichte“ und dass die unabhängige Änderung
  mitgeht.
- `pruefungen/wp48-teilweg-testumgebung.test.js` (Vertrag der Spec): statt „Stammdaten: Personal“ verlangt er jetzt
  „409,200“, „Anzeigeeinstellung von“, den Nachweis „überschreibt … NICHT“ und „fremd entfernte Person nicht
  zurückgeschrieben“ und verbietet „Stammdaten: Personal“ (strenger, nicht gelockert).

**Unabhängiges Review (2026-11-30, eigener Agent, nur lesend):** HOCH-1 (Rücknahme nach unklarer Sendung ging still verloren)
behoben (3.4, Mutant KD12); MITTEL-2 (Modell zu schwach): Basiswerte aus WERTE, Rücknahmen, Löschen von Eigenschaften,
„Später entscheiden“, 3000 Lagen; MITTEL-3: Mutanten KD12–KD17 ergänzt; NIEDRIG-4 Texte neutral; NIEDRIG-5 Listen/Objekte
werden ausgeschrieben; NIEDRIG-6 Anlage/Anlage als Frage je Eintrag. Offen gelassen (dokumentiert): NIEDRIG-7 (Sperre des
Voll-PUT über „ETag fehlt“ statt eigenem Kennzeichen; folgenlos, solange GET immer einen ETag liefert), NIEDRIG-8 (Rollen ohne
Anlegerecht können bei fremder Löschung „meins“ wählen → 403 beim Speichern, kein Datenverlust, Sackgasse bis Neuladen),
kein eigener Test für die `speicher.js`-Zeile. Ein zweites Review der Nachbesserung steht aus.

**Grenze der Drei-Wege-Zusammenführung (festgehalten):** Setzt eine Person einen Wert ausdrücklich auf den Basiswert zurück,
während ein anderer ihn geändert hat, ist das von „nicht angefasst“ nicht zu unterscheiden — der fremde Wert gilt (keine eigene
Änderung geht verloren, nur eine Rücknahme wird nicht gesendet). Nach unklarer Sendung wird genau dieser Fall gefragt (3.4).
