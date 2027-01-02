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
wenigerBewegung` (Teilmenge von `EIGENE_PERSON`, Gleichlauftest C in `pruefungen/wp48-konflikt-differenziert.test.js`).
**Berichtigung (Review C):** Bis 2026-11-30 war das für `SELBST_FELDER` **nicht** ganz zutreffend — `startansicht` und
`wenigerBewegung` fehlten dort; Test C hielt die Ausnahme fest. Seit der Behebung (Abschnitt 12.1) gilt die Teilmenge
auch für `SELBST_FELDER`, und Test C verlangt sie ohne Ausnahme.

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
3. **Echter Client gegen echten Handler** (umgesetzt in der eigenen Datei
   `pruefungen/wp48-konflikt-differenziert-echt.test.js`, Fälle D1–D8; nicht, wie zunächst geplant, als Block D in
   `pruefungen/wp48-5-oberflaeche.test.js`, die unverändert blieb): zwei bzw. drei Oberflächen (`src/speicher.js`)
   gleichzeitig (Teil-POSTs am Tor zurückgehalten und gleichzeitig freigegeben, beide Reihenfolgen), unabhängige
   Änderungen ohne Frage, echter Widerspruch je Person × Eigenschaft, Löschung gegen Änderung (beide Wahlen), Rechte
   (Beschäftigte fremde Zelle 403), Mandantentrennung. Folgearbeit (Abschnitt 12): N6 (eigene Darstellung von
   Beschäftigten/Schichtverantwortung, Schalter AN und AUS), N7 (Sperre des Voll-PUT nach Zusammenführung).
4. **Server** (umgesetzt als Fall S in `pruefungen/wp48-konflikt-differenziert-echt.test.js`;
   `pruefungen/wp48-teilweg.test.js` ist **unverändert**): sechs gleichzeitige Teil-POSTs auf `kern:personen` mit derselben
   Basis — genau einer 200, fünf 409 `TEILE_KONFLIKT` mit dem Stand des Siegers, keiner verliert still.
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

**Nachtrag 2026-11-30 (Folgearbeit, Abschnitt 12):** NIEDRIG-7 hat jetzt eine eigene Prüfung (N7, Mutante KD18), NIEDRIG-8
eine Vorab-Erklärung im Hinweis der Frage; die Abschnitte 2.3 und 10 (Punkte 3 und 4) sind berichtigt.

## 12 Folgearbeit nach PR #700 und Nebenbefunde (Stand 2026-11-30)

Branch `acc45/teilkonflikt-folgepunkte` auf `integration/release-v4` (5d2d90e6, PR #700 gemergt). Der Schalter
`CENTRIC_TEILSPEICHERUNG` bleibt AUS; kein Wächter gelockert, keine gepinnte Datei geändert (`src/ansichten/teilkonflikt.jsx`,
`src/ansichten/einstellungen.jsx` unverändert).

**Review-C-Punkte:**

- **Zeitgrenzen im Echt-Test** (`pruefungen/wp48-konflikt-differenziert-echt.test.js`): `fertig()` und das Tor warteten
  höchstens 600 × 5 ms bzw. 400 × 5 ms. Jetzt wird auf die Bedingung gewartet, Obergrenze 30 s Gesamtzeit (`WARTEN_MS`);
  die Prüfungen danach sind unverändert (`teilTor.erreicht` muss genau der Zahl der Oberflächen entsprechen).
- **Browser-Spec** (`e2e/teilweg-echtserver.spec.mjs`, `zusammengefuehrt`): statt exakt `"409,200"` gilt der Anfang der Folge
  (`409,200` oder `409,200,…`). Ein späterer Schreibvorgang der Seite mit demselben eigenen Wert macht die Prüfung nicht
  mehr rot; die ersten beiden Antworten bleiben genau 409 (`TEILE_KONFLIKT`) und 200.
- **NIEDRIG-7** (Sperre des Voll-PUT hängt am fehlenden ETag in `uebernehmen`, `src/speicher.js`): Verhalten unverändert,
  neue gezielte Prüfung N7 (Voll-PUT 409 → Sperre; Teil-POST 409 → Zusammenführung ohne ETag → 200; danach Ausgang einer
  Sendung unklar und Server ohne Teilweg → der Voll-PUT bleibt gesperrt, kein PUT, nichts geschrieben). Mutante KD18
  („Sperre immer aufheben“) macht N7 rot. Der Gegenfall „frisches GET hebt die Sperre auf“ ist durch die bestehenden Fälle
  „Rennen …“ und „Sperre nach 409 endet …“ in `pruefungen/wp48-5-oberflaeche.test.js` belegt.
- **NIEDRIG-8** (Rolle ohne Anlegerecht wählt bei fremd entfernter Person „Meins setzen“ → 403, kein Datenverlust):
  Ausblenden der Wahl ginge nur im gepinnten Fenster (`teilkonflikt.jsx`), und die Logikschicht kennt die Rolle nicht.
  Umgesetzt ist die Vorab-Erklärung im Hinweis der Frage (`src/app/teilkonflikt.js`, nur für Personal): „„Meins setzen“
  legt die Person (wieder) an. Das geht nur mit dem Recht, Personal anzulegen — sonst wird das Speichern abgelehnt; dann
  „Fremdes übernehmen“ wählen.“ Keine neuen Rechte. **Pin-Antrag (optional):** `src/ansichten/teilkonflikt.jsx` — bei
  Eintragsfragen „Meins setzen“ für Rollen ohne Anlegerecht deaktivieren (Rolle aus der Sitzung, nicht aus dem Bestand).

### 12.1 Nebenbefund `startansicht`/`wenigerBewegung` fehlten in `SELBST_FELDER` — behoben

**Beleg (Code):** `src/ansichten/einstellungen.jsx` (Darstellung) bietet jeder Rolle „Bewegung reduzieren“ und
„Startansicht“ an (`setzeMeineEinstellung`, nur die eigene Person). `server/lib/sicht.mjs` `EIGENE_PERSON` liefert beide
Felder aus, `server/lib/rechte.mjs` `SELBST_FELDER` enthielt sie nicht. Folgen je Schreibweg:
- Beschäftigte (`zusammenfuehren`, nur `SELBST_FELDER` der eigenen Person): still verworfen — die Oberfläche
  meldet „Übernommen.“, gespeichert wird nichts. Der Betriebsrat schreibt nicht über `zusammenfuehren`
  (`SCHREIBEN_NEIN`, nur die enge Ausnahme `betriebsratPause` in `rechte.mjs`) und kann diese Einstellungen deshalb auch
  nach der Behebung nicht speichern; für ihn ändert 12.1 nichts.
- Schichtverantwortung (`einheitZusammen`, jedes andere Feld der eigenen Person ist der Leitung vorbehalten): 403 — das
  ganze Speichern scheitert. Der Grund im Server lautet „An der eigenen Person ist <Feld> der Leitung vorbehalten.“
  (`rechte.mjs:2724`); „Keine Schreibberechtigung.“ ist der allgemeine Text der Oberfläche (Lage `keinRecht`) bzw. anderer
  Schreibwege (`daten.mjs`).

**Beleg (Lauf, vor der Behebung):** N6 auf dem unveränderten `rechte.mjs`: Schalter AN und AUS rot; Schichtverantwortung
`keinRecht` (Oberflächentext „Keine Schreibberechtigung.“, Servergrund siehe oben), Beschäftigte ohne Fehler, gespeicherte Person ohne `startansicht`/`wenigerBewegung`.

**Schweregrad:** niedrig bis mittel — kein Verlust fremder Daten, keine Rechteausweitung; für die Schichtverantwortung
eine Absage des ganzen Speichervorgangs nach einer reinen Darstellungsänderung, für Beschäftigte eine falsche
Erfolgsmeldung.

**Behebung (umgesetzt, eindeutig):** beide Felder in `SELBST_FELDER` (Gruppe „Wie die Anwendung für sie aussieht“). Sie
gehören der Person selbst (reine Darstellung, gleiche Klasse wie `dichte`/`thema`, RECHTEMATRIX-Zeile „Einstellungen der
Anwendung“). Fremde Personen bleiben unberührt: Beschäftigte ändern weiter nur die eigene Person (N6 prüft, dass dieselben
Felder an einer fremden Person wirkungslos bleiben); die Schichtverantwortung bekommt an fremden Personen weiter 403.
Nachweis: N6 (Schalter AN und AUS) grün, Test C verlangt die Teilmenge ohne Ausnahme, Mutante KD19 (Felder entfernt) rot.
Die Oberfläche bleibt unverändert (die Einstellung war richtig, der Server falsch).

**Weiterer Befund derselben Klasse (nur Vorschlag, nicht geändert):** `weckzeit` („Weckruf zur Schicht“,
`akt.setzeWeckzeit`, gelesen von `src/lib/verfuegbarkeit.js`) und `benachrichtigung` stehen ebenfalls in `EIGENE_PERSON`,
aber nicht in `SELBST_FELDER` — der Weckruf von Beschäftigten geht beim Speichern still verloren, die
Schichtverantwortung bekäme 403. Vorschlag: gleiche Behebung nach kurzer fachlicher Bestätigung (gehören sie nur der
Person, oder legt der Betrieb sie fest?). **Entschieden 2026-12-01, umgesetzt: 12.4.**

**Weiterer Befund (nur Vorschlag):** `startansicht` und `wenigerBewegung` werden nirgends gelesen (`git grep` über `src/`:
nur `einstellungen.jsx`); die Anwendung öffnet nicht mit der gewählten Startansicht und folgt bei Bewegung nur
`prefers-reduced-motion`. Behebung braucht Änderungen außerhalb dieser Arbeit (u. a. `App.jsx`); `einstellungen.jsx` ist
gepinnt. **Stand 2026-12-01: begründet offen, 12.4.**

### 12.2 Nebenbefund `vollPersonSicht`: Anzeigeeinstellungen fremder Personen bei Planung und Leitung — nur Analyse

**Beleg (Code):** `server/lib/sicht.mjs` `vollPersonSicht(p, ich)` gibt für fremde Personen `VOLL_PERSON` aus
(= `PERSONENFELDER` ohne `VOLL_PERSON_WEG`); `VOLL_PERSON_WEG` enthält Kalender, Push, Zustellung, Bank/Steuer/Lohn, frühere
Anmeldeadresse und Notfallangaben, aber keine Anzeigeeinstellung. Planung, Leitung und Kundenrolle bekommen daher an jeder
fremden Person `thema`, `dichte`, `kontrastmodus`, `feldmodus`, `tour`, `einfuehrung`, `handbuch`, `startansicht`,
`wenigerBewegung`, `weckzeit`, `benachrichtigung` (Test C hält das fest; RECHTEMATRIX-Zeile „Einstellungen der Anwendung“:
PL/LT/VA-LT ✓, Einordnung A).

**Fachlicher Bedarf:** keiner gefunden. Jede Leseschicht der Oberfläche liest diese Felder nur an der eigenen Person
(`sitz.person.*` in `App.jsx`, `einstellungen.jsx`, `mobil.jsx`, `handbuch.jsx`, `kommandoleiste.jsx`, `aktionen/begleitung.js`);
der Server liest sie für keine Regel, Planung, Prüfung oder Besetzung (`server/lib/engine/planer-uebernahme.mjs`
`BASIS_OHNE_PERSONENFELDER`, Nachweis WP-I7 T0).

**Überschreiben:** möglich. `server/lib/rechte.mjs` `vollRueckfuellen` übernimmt für fremde Personen jedes Feld aus
`VOLL_PERSON` so, wie es geschickt wird (fehlt es, gilt es als entfernt); ebenso die Wiederherstellung durch die Leitung
(`server/lib/sicherungen.mjs`). Eine Oberfläche dafür gibt es nicht; über die Schnittstelle können Planung und Leitung die
Darstellung fremder Personen aber setzen oder entfernen.

**Bewertung:** Datenminimierung nicht eingehalten (ausgeliefert ohne Bedarf), Schweregrad niedrig — mit einer
Besonderheit: „Erhöhter Kontrast“ (Text: „hilft bei … schwacher Sicht“) und „Bewegung reduzieren“ können Rückschlüsse auf
Bedürfnisse der Barrierefreiheit zulassen. Einordnung im Sinne der RECHTEMATRIX: eher **S** (dokumentierte Schuld) als
**A**. Optionen:

| Option | Inhalt | Folgen | Aufwand |
|---|---|---|---|
| **A** | beibehalten, nur dokumentieren | nichts zu ändern; Datenminimierung bleibt offen | S |
| **B** (Empfehlung) | Anzeigeeinstellungen (dazu `weckzeit`, `benachrichtigung`) in `VOLL_PERSON_WEG` aufnehmen — wie `pushSchluessel`/`zustellung` seit Commit 4 | GET liefert sie Planung/Leitung nur noch an der eigenen Person; `vollRueckfuellen` füllt sie für fremde Personen aus dem Gespeicherten (Überschreiben/Entfernen nicht mehr möglich); Datenexport der Leitung (VA-LT, `EXPORT_PERSON.leitung`, für alle Personen gleich) ohne diese Felder, bei der Wiederherstellung durch die Leitung bleiben sie wie heute gespeichert (kein Zurückdrehen); Vollausgabe mit Sicherungsschlüssel unverändert; RECHTEMATRIX-Zeile (PL/LT/VA-LT → –), `pruefungen/rechtematrix-zeilen.test.js` und Test C mit ändern. Zusammenführung der Teilspeicherung unberührt (sie arbeitet auf der Sicht der Rolle) | S–M |
| **C** | nur die Lesesicht kürzen, Schreibweg und Vollausgabe unverändert | **nicht empfohlen**: `vollRueckfuellen` hielte fehlende sichtbare Felder für entfernt — jedes Speichern von Planung/Leitung entfernte die Einstellungen aller fremden Personen | — |

**Nicht geändert (Stand 2026-11-30):** Sichtbarkeit und Rechte bleiben wie sie sind (Rollenmodell-/Datenschutzentscheidung des Betreibers). **Betreiberentscheidung 2026-12-01: Option B — umgesetzt, 12.4.**

### 12.3 Läufe (2026-11-30, `TZ=UTC`, `--maxWorkers=1`, ein Lauf nach dem anderen)

| Lauf | Ergebnis |
|---|---|
| `pruefungen/wp48-konflikt-differenziert.test.js` | 33/33 |
| `pruefungen/wp48-konflikt-differenziert-echt.test.js` (S, D1–D8, N6 × 2, N7) | 18/18 |
| N6 auf dem unveränderten `rechte.mjs` (Beleg vorher) | 2/2 rot (Schichtverantwortung 403, Beschäftigte still verworfen) |
| `wp48-teilweg-testumgebung`, `doku`, `verdrahtung`, `prozess-wachen` | 12/12, 7/7, 8/8, 15/15 |
| Regression `sicht`, `sicht-schichtverantwortung`, `beschaeftigung`, `rechtematrix`, `rechtematrix-zeilen`, `wp48-rundweg`, `wp48-5-oberflaeche` | 30, 63, 27, 64, 756, 31, 44 — alle grün |
| Mutanten `werkzeug/wp48-mutanten.mjs --nur KD18,KD19` | 2/2 getötet |
| `eslint` (geänderte Dateien), `tsc -p jsconfig.json` | ohne Befund |
| Browser `e2e/teilkonflikt.spec.mjs`, Projekt 1024x768 | grün |
| Browser `e2e/teilweg-echtserver.spec.mjs`, Projekt 1024x768 | Prüfablauf durchlaufen, danach rot im Abschluss der Testhilfe (`e2e/hilfen.mjs`, axe auf Meldungsstreifen): Kontrast des Streifens „Entschieden — wird gespeichert. Rückgängig“ (`.toast`, serious color-contrast). **Vorbestehend:** auf der unveränderten Basis 5d2d90e6 identisch rot; nicht durch diese Arbeit verursacht, nicht gelockert |


### 12.4 Umsetzung der Betreiberentscheidung 2026-12-01 (Branch `acc45/anzeige-einstellungen-sicht`)

**Entscheidung:** (1) Option B aus 12.2; (2) `weckzeit` und `benachrichtigung` in `SELBST_FELDER`, ohne den Versand zu
aktivieren; Wirkung von `startansicht`/`wenigerBewegung` nur ohne gepinnte Datei oder mit begrenztem Pin.

**Ein Katalog:** `server/lib/sicht.mjs` `EIGENE_EINSTELLUNGEN` = `kontrastmodus`, `feldmodus`, `thema`, `dichte`, `tour`,
`einfuehrung`, `handbuch`, `startansicht`, `wenigerBewegung`, `weckzeit`, `benachrichtigung`. Er steht vollständig in
`VOLL_PERSON_WEG`. Damit gilt an **fremden** Personen für Planung, Leitung und Kundenrolle (auch als Demo, gleiche Sicht):
- **Lesen** (`vollPersonSicht`/`betriebSichtVoll`): nicht mehr ausgeliefert. Die eigene Person bekommt sie weiter vollständig
  (`PERSONENFELDER`).
- **Schreiben** (`vollRueckfuellen`): aus dem gespeicherten Stand; Setzen, Leeren und Weglassen bleiben wirkungslos.
- **Neue Person** über Planung/Leitung: die Einstellungen werden nicht übernommen (wie `pushSchluessel`); die Person
  setzt sie selbst. Kein Leser ist betroffen (der Server liest sie nicht, die Oberfläche nur an `sitz.person`).
- **Datenexport der Leitung** (`EXPORT_PERSON.leitung`, für alle Personen gleich, auch die eigene): ohne sie.
  **Vollausgabe mit Sicherungsschlüssel:** mit ihnen (unverändert).
- **Wiederherstellung durch die Leitung** (`betriebWiederherstellen`): an fremden Personen bleiben sie wie heute (kein
  Zurückdrehen), an der eigenen kommen sie aus der Sicherung.
- **Teilspeicherung/Konfliktauflösung (#700):** arbeitet auf der Sicht der Rolle — eine Frage zu fremden persönlichen
  Einstellungen kann nicht mehr entstehen. In der Oberfläche getrennt benannt: `PERSOENLICHE_EINSTELLUNGEN` („Anzeigeeinstellung
  von …“) und neu `PERSOENLICHE_BENACHRICHTIGUNG` („Benachrichtigungseinstellung von …: Weckruf zur Schicht“, Hinweis
  „Betrifft nur Erinnerungen an diese Person, keine Personaldaten.“); beide zusammen = `EIGENE_EINSTELLUNGEN` (Test C).
- **Planer-Projektion:** unverändert und konsistent — alle Felder in `BASIS_OHNE_PERSONENFELDER`, keines in
  `PLANER_PERSONENFELDER`. `PLANER_NIE_PERSONENFELDER` (Betreiberliste vom 29.11., exakt geprüft) bleibt unverändert; die
  Felder gehen schon über die Positivliste nie an den Planer (geprüft in `pruefungen/anzeige-einstellungen-sicht.test.js`).

**Schreibrecht der eigenen Person:** `weckzeit` und `benachrichtigung` in `server/lib/rechte.mjs` `SELBST_FELDER`. Vorher
gingen sie für Beschäftigte still verloren, die Schichtverantwortung bekam 403. **Kein Versand:** der Server liest beide
Felder nirgends (nur Sicht, Recht und Ersteinrichtung `provisionierung.mjs`); Mail/Push-Schalter unverändert aus, kein neuer
Sender oder Zustellweg. Der Betriebsrat schreibt weiter nirgends (unverändert), der Betreiber sieht Personen nur als
Abrechnungsgerüst — keine Rechteausweitung.

**Rollenmatrix (geprüft in `pruefungen/anzeige-einstellungen-sicht.test.js`):**

| Rolle | eigene lesen | eigene setzen | fremde lesen | fremde setzen/leeren |
|---|---|---|---|---|
| Leitung, Planung, Kundenrolle, Demo (Leitung mit `demo`) | ✓ | ✓ | – | wirkungslos |
| Schichtverantwortung | ✓ | ✓ | – | abgewiesen (403) |
| Beschäftigte | ✓ | ✓ | – | wirkungslos |
| Betriebsrat | ✓ | – (schreibt nirgends, unverändert) | – | – |
| Betreiber | – (keine Person) | – | – | – |

Mandantentrennung: keine Sicht aus Betrieb A nennt Betrieb B; Schreiben in A lässt B bytegleich.
RECHTEMATRIX.md: Zeile „Einstellungen der Anwendung an der Person“ PL/LT/VA-LT auf –, Fußnote ³³;
`pruefungen/rechtematrix-zeilen.test.js`: Zellen, Fußnote ³³, verborgene Werte `thema`/`wenigerBewegung`/`weckzeit` in der
Rundreise aller schreibenden Rollen. Mutanten KD20 (`weckzeit`/`benachrichtigung` aus `SELBST_FELDER`), KD21/KD22 (Option B
zurückgenommen) in `werkzeug/wp48-mutanten.mjs`.

**Wirkung von `startansicht`/`wenigerBewegung` — begründet offen.** Gelesen werden müssten sie in `src/App.jsx`
(Anfangsansicht `useState("start")`, Klasse an der Wurzel für reduzierte Bewegung neben `@media (prefers-reduced-motion)`).
`src/App.jsx` ist über die V4-3b-Basis (`pruefungen/fixtures/v4-radiusstufen-basis.json`, Schnitte „Querschnitt/Bausteine“
Teil 1 und 2, Rückrechnung auf den Basis-Quelltext per SHA-256) byte-gepinnt; jede Änderung verlangt eine neue
Basis-Festlegung für die ganze Querschnittsdatei (Erzeuger `werkzeug/v4-radiusstufen-basis.mjs`, „nicht von Hand ändern“).
Das ist kein begrenzter Pin. `src/ansichten/einstellungen.jsx` ist ebenfalls gepinnt; nicht gepinnte Module (z. B.
`src/app/aktionen/einstellungen.js`) wirken nur beim Umschalten, nicht beim Laden. **Pin-Antrag:** `src/App.jsx` — zwei
kleine Leser (Anfangsansicht aus `sitz.person.startansicht`, sofern `ansichtErlaubt`; Klasse `weniger-bewegung` mit denselben
Regeln wie der `prefers-reduced-motion`-Block) samt neuer Basis-Festlegung der beiden Querschnitt-Schnitte und unabhängiger
Prüfung. Bis dahin verspricht die Einstellungsseite eine Wirkung, die nicht eintritt (unverändert seit vor #703).

**Bewusst umgestellte Erwartung (Folge von Option B):** `pruefungen/wp48-konflikt-differenziert-echt.test.js` D1. Die Leitung
sieht die Dichte der Planung nicht mehr; ihre Sicht auf das Personal ändert sich dadurch nicht, ihr Teil-POST geht ohne 409
durch (vorher bei „PL zuerst“ 409 → zusammengeführt → 200). Die Dichte bleibt trotzdem erhalten (Rückfüllung), und die
Planung bekommt weiterhin 409 → 200, wenn die Leitung zuerst speichert. Weniger Konflikte, kein stilles Überschreiben.
`e2e/teilweg-echtserver.spec.mjs` (Schritt K: die Planung sieht die Änderung der Leitung) ist davon nicht betroffen.

**Läufe 2026-12-01** (`TZ=UTC`, `--maxWorkers=1`, einzeln): `anzeige-einstellungen-sicht` 34/34, `sicht` 30, `sicht-schichtverantwortung`
63, `sicht-planung-leitung` 43, `rechtematrix` 64, `rechtematrix-zeilen` 775, `wp48-konflikt-differenziert` 34,
`wp48-konflikt-differenziert-echt` 18, `wp48-5-oberflaeche` 44, `wp48-rundweg` 31, `wp48-teilweg-testumgebung` 12,
`intelligence-planer-projektion` 24, `intelligence-planer-auftrag` 23, `intelligence-planer-uebernahme` 33, `sicherungen` 33,
`vollausgabe` 22, `wiederherstellung-schutz` 9, `kette-a-rundreise` 36, `doku` 7, `verdrahtung` 8, `ci-abdeckung` 9,
`prozess-wachen` 15 — alle grün. Mutanten KD19–KD22 4/4 getötet. eslint/tsc ohne Befund. Browser 1024x768:
`e2e/teilkonflikt.spec.mjs` und `e2e/teilweg-echtserver.spec.mjs` grün (der Kontrastbefund aus 12.3 trat auf dieser Basis
nicht mehr auf).


### 12.5 Wirkung von „Startansicht“ und „Bewegung reduzieren“ (Pin `src/App.jsx`, genehmigt 2026-12-01)

Genehmigt als begrenzter, nicht sicherheitsrelevanter Pin (Betreiber 01.12., Entscheidung des Koordinators im Review #724).
Branch `acc45/app-pin-startansicht-bewegung`.

- **`src/App.jsx`: genau zwei neue Zeilen** — der Import von `usePersoenlicheWirkung` und dessen Aufruf
  `usePersoenlicheWirkung(sitz, setView);` unmittelbar vor dem Effekt der Manifest-Verknüpfungen (eine Verknüpfung
  `/?ansicht=…` behält Vorrang, weil ihr Effekt danach läuft). Keine Form-, Farb- oder Inline-Stil-Änderung.
- **`src/app/persoenliche-wirkung.js` (neu):** Startansicht einmal je Anmeldung (je Person) und nur, wenn die Ansicht in der
  Navigation steht und `ansichtErlaubt` sie der Sitzung erlaubt — ein veralteter, gesperrter, unbekannter oder leerer Wert
  öffnet nie etwas (bleibt „start“); ohne Betrieb (Betreiber) nichts. „Bewegung reduzieren“ (`=== true`) setzt die
  Wurzelklasse `weniger-bewegung` an `<html>`, Leeren und Abmelden entfernen sie.
- **`src/v4/app-stil.js`:** Regeln unter `html.weniger-bewegung`, dieselben wie die beiden `prefers-reduced-motion`-Blöcke
  (App.jsx und V4-Schicht); die Systemeinstellung wirkt unverändert weiter.
- **Pin-Nachführung (wie #693/#705):** `pruefungen/v4-3b-querschnitt-1.test.js` und `-2.test.js` entfernen die zwei Zeilen
  vor der Rückrechnung ausdrücklich (jede genau einmal, sonst Fehler) und prüfen danach weiter per SHA-256 byte-gleich zur
  Basis; Zeilenzahl der Zeile 7430 → 7432. Die Basis-Fixture bleibt unverändert (`werkzeug/v4-radiusstufen-basis.mjs`
  erzeugt sie aus den Basis-Commits; sie ändert sich durch neue Zeilen nicht).
- **`src/ansichten/einstellungen.jsx` unverändert:** Die Texte („Womit die Anwendung nach dem Anmelden öffnet“, „Schaltet
  Übergänge und Animationen ab“) stimmen jetzt.
- **Auskunft (C1):** `server/lib/auskunft.mjs` nennt in der Auskunft durch die Leitung „persönliche Anzeige- und
  Benachrichtigungseinstellungen“ unter dem, was nur die Person selbst erhält (`pruefungen/dsgvo-server.test.js` M1).

Prüfungen: `pruefungen/persoenliche-wirkung.test.js` (Rollen Leitung, Planung, Kundenrolle, Demo, Schichtverantwortung,
Betriebsrat, Beschäftigte, Betreiber; gesperrte und veraltete Werte; einmal je Anmeldung; Klasse an/aus; CSS-Gleichlauf;
genau zwei App.jsx-Zeilen), `e2e/persoenliche-wirkung.spec.mjs` (1024x768, eine Anmeldung, danach nur Neuladen, keine
weiteren Aufrufe von `/api/zugaenge` oder `/api/anmelden`). Mutanten KD23/KD24 in `werkzeug/wp48-mutanten.mjs`.
