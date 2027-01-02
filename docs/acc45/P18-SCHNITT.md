# P18 Planfreigabe (WP-23 Option C): Umsetzungsschnitt

Stand 2026-12-03 (W7). Nur Planung, kein Code gebaut. Grundlage:
- `ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md` (kurz „Vorlage“), Abschnitt ENTSCHIEDEN 2026-11-29 und Abschnitte 1 bis 6
- `BETREIBERAUFGABEN.md` (Entscheidungen ENTWURF-E-3, KENNUNG-E-5, MITTEILUNG-E-2; H-32, H-33)
- `work-packages.json` (WP-23, WP-48, WP-I7, WP-I9) und `RELEASE-UNFERTIG.json`
- der Code auf `acc45/steuerung-archiv` @ `35f776b9`

Schätzungen in Personentagen (PT). Sie sind wie in der Vorlage geschätzt und nicht gemessen.

## 0. Was sich seit der Vorlage geändert hat

| Punkt | Vorlage (29.11.) | Code heute | Folge für den Schnitt |
|---|---|---|---|
| T0 Sichtbarkeitsriegel der Planvorschlag-Übernahme (S7) | offen, „sofort“ | gebaut: `planer-aktion.mjs` weist sichtbare Tage mit `monat-veroeffentlicht` bzw. `plan-sichtbar` ab (Zeilen 233–251) | entfällt als Paket; bleibt Pflicht-Regressionstest |
| PR-B Verbessern (#623) | nicht integriert | integriert (`planer-verbessern-aktion.mjs`, gleiche Sperren und `benutzerkennung-fehlt`) | T5 setzt auf PR-B auf |
| `PLANER_AN`, `PLANER_AGGREGATE_AN` | AUS | `true` seit 2026-11-30 (Testrelease, synthetische Betriebe; `RELEASE-UNFERTIG.json` „planer“) | Der Planer schreibt heute nur in nie veröffentlichte Monate. Erst T5 macht ihn in laufenden Monaten nützlich. Daher T5 früher einplanen als in Vorlage 6.2. |
| ENTWURF-E-3 Horizont und Rückweg | FREIGABE OFFEN | ENTSCHIEDEN (Option A): laufender Monat bis letzter Monat mit Einteilungen, mindestens der ganze Folgemonat; Leitung kann im Trockenlauf erweitern; sichtbare Pläne nie unsichtbar; Rückweg 14 Kalendertage nur ohne neue Veröffentlichung | P18-11 kann mit festen Werten gebaut werden |
| KENNUNG-E-5 | FREIGABE OFFEN | ENTSCHIEDEN: 60 Tage je Betrieb ab Aktivierung; Selbststart ohne personenlosen Planungscode (B3-3) | B-3 ist baubar, Voraussetzung für P18-11 b |
| MITTEILUNG-E-2 Inhalt und Empfänger | Entwurf | ENTSCHIEDEN: nur Betroffene; Tag, Dienst alt/neu, Zeitpunkt, Verweis auf eigenen Plan; keine Gründe, keine Dritten; Push datensparsam. Wiederherstellung: kontrollierter Abgleich, Mitteilungen erst nach Prüfung. Stammdaten nicht pauschal sperren. Sondereinsätze/Ausschreibungen: Vorbereitung an Entwurfstagen ja, verbindlich erst mit Veröffentlichung | P18-5, P18-6, P18-8 folgen dem |
| MITTEILUNG-E-2 Hinweis auf CENTRIC-Mitwirkung | offen | EXTERNE BESTÄTIGUNG OFFEN (8a) | Text in P18-5 vorbereiten, aber nicht ausgeben |
| H-32 (BetrVG, KI-VO, DSFA) und H-33 (produktive Aktivierung) | offen | offen | blockieren nur das Einschalten, nicht den Bau |

Zeilenangaben der Vorlage stimmen nicht mehr überall. Jedes Paket prüft seine Stellen vorher mit
`git grep -n -E "freigaben|planFreigabeAktiv|freigegebeneMonate|istEntwurfstag|planstaende"` neu.

## 1. Regeln für jedes Paket

1. **Dunkel ausliefern.** Code-Konstante `ENTWURFSMODELL_AN = false` (P18-1). Jedes Paket ist mit der Konstante aus
   verhaltensneutral und kann einzeln integriert werden. Mit `false` gilt das heutige Freigabemodell unverändert.
   Kein Paket schaltet die Konstante um; das ist H-33 (Betreiber).
2. **Fail-closed bei Konstante aus.** Neue Felder (`veroeffentlichung`, `entwuerfe`, `entwurfAbweichungen`) werden über
   `PUT /api/bestand` abgewiesen, neue Routen antworten `entwurfsmodell-aus` (409) ohne zu lesen oder zu schreiben.
3. **Test-first.** Jedes Paket nennt seine Pflicht-Mutationen aus Vorlage 5.4. Jede ist einzeln rot, bevor der Code kommt.
4. **Keine neuen Rechte** für Betriebsrat, Schichtverantwortung und Beschäftigte (Vorlage 2.7).
5. **Keine Klarnamen** in Version, Verlauf oder Protokoll; nur Personenkennung, Zahlen, Monat.
6. **Dateibesitz.** `App.jsx`, `navigation.js`, `rahmen.jsx`, `mobil.jsx` gehören W3. P18-10 liefert Komponenten und eine
   Einhängestelle, W3 hängt ein (wie bei der Betriebsrat-Modulsicht).

## 2. Pakete

Reihenfolge ist die Nummer. Pakete mit gleichem Vorgänger können parallel laufen (Abschnitt 3).

### P18-1 Schalter und reiner Kern (T1, Teil 1) — 1–1,5 PT

- **Inhalt:** neue Datei `server/lib/entwurfsmodell.mjs`, nur reine Funktionen, keine Route, keine Ablage:
  - `ENTWURFSMODELL_AN = false`; `entwurfsmodellAktiv(m)` = Konstante UND `einstellungen.entwurfsmodell.aktiv === true`
  - Formprüfung der drei neuen Strukturen (Vorlage 2.2), Grenzen nach Betriebsgröße
  - `aufgeloesterMonat(m, ym)` über `engine/plan.mjs` `personTag`, kanonisch sortiert; `planInhaltHash` (SHA-256)
  - `entwurfUeberlagert(m, ym)` (veröffentlicht ⊕ Überlagerung) und `planDifferenz(vorher, nachher, { nachTag })` im
    Differenzformat (nur Person, Tag, vorher, nachher)
  - Eintrag in `RELEASE-UNFERTIG.json` mit Sollwert `false`
- **Tests:** Schalter über Umgebung, Kopf oder Abfrage nicht umgehbar; Hash gleich bei gleicher Bedeutung und anders bei
  einer Zelle; Differenz ohne Grund und Herkunft; Konstante aus → `entwurfsmodellAktiv` immer falsch.
- **Lieferbar, weil:** niemand ruft die Funktionen auf.

### P18-2 Speicher, Sicht und Abweisung (T1, Teil 2) — 2–3 PT

- **Inhalt:**
  - `entwurfAbweichungen` in `scherben.mjs` `MONATSFELDER`; in `teilweg.mjs` als `NUR_SERVER` führen (Entscheidung T1 der
    Vorlage; Empfehlung: `NUR_SERVER`, weil der Entwurf nur über Serverwege entsteht, P18-7). `gestalt.mjs` nachziehen.
  - `sicht.mjs` Katalog: `entwurfAbweichungen` und `entwuerfe` nie an Beschäftigte und Kunde-ohne-Recht; Schichtverantwortung
    nur eigene Einheit (wie `abweichungen` heute); Betriebsrat voll (Vorlage 2.7). `veroeffentlichung` an alle ohne `von`.
  - `rechte.mjs`: `veroeffentlichung`, `entwuerfe`, `entwurfAbweichungen` über `PUT /api/bestand` immer abweisen (Muster
    `planstaende` nur mit `plan.publish`); Spiegel `freigaben[ym]` im aktivierten Betrieb nur vom Server.
- **Pflicht-Mutationen:** Sicht liefert eine Entwurfszelle an Beschäftigte; Client schreibt `veroeffentlichung` durch.
- **Abstimmen mit:** WP-48 (Teilspeicherung, IN_PROGRESS) wegen `teilweg.mjs`.
- **Lieferbar, weil:** die Felder sind leer und nicht schreibbar.
- **Gebaut (2026-12-03), abweichend vom Plan oben:** Die Felder bleiben reine Serverfelder nach dem Muster
  `planerRueckgaengig`: in keinem Sichtkatalog, also für keine Rolle lesbar und über `PUT /api/bestand` nie schreibbar
  (Leitung und Planung: immer aus dem gespeicherten Stand; übrige Rollen: Absage oder verworfen). Gebaut sind nur
  `MONATSFELDER` (spätes Feld, Abdruck eines Bestands ohne Entwurf unverändert) und `NUR_SERVER` im Teilweg. Die
  gestufte Lesesicht (Betriebsrat ganz, Schichtverantwortung eigene Einheit, Planung/Leitung ganz, Beschäftigte nur
  Version ohne `von`) kommt mit P18-10 a, zusammen mit der dann nötigen Schreibsperre im Vollpfad.
- **Nachtrag (2026-12-03):** Leseteil und Schreibsperre gebaut, abweichend gestuft (Betriebsrat vorerst nicht, Beschäftigte
  ohne Version) — siehe P18-10.

### P18-3 Veröffentlichen, Prüfmodus (T2, Teil 1) — 1–1,5 PT

- **Inhalt:** `POST /api/plan-veroeffentlichen { ym, basisVersion, entwurf }` **ohne** `bestaetigt`: Rechte
  (`plan.publish` und Personenkennung, sonst `benutzerkennung-fehlt`; nie Demo-Fremdraum, Sicherungsschlüssel, Intelligence),
  Basis- und Entwurf-Hash, nur Tage nach heute, Monat nicht abgeschlossen, Befunde über `bestaetigungen.mjs`. Antwort: nur
  Zahlen (Änderungen, Betroffene, Konflikte). Bremse und Spur wie die Planer-Routen.
- **Tests:** 409 `veroeffentlichung-geaendert`, `entwurf-geaendert`, `entwurfsmodell-aus`; keine Person|Tag in der Spur.
- **Lieferbar, weil:** schreibt nichts; mit Konstante aus sofort 409.

### P18-4 Veröffentlichen, Schreiben (T2, Teil 2) — 2–3,5 PT

- **Inhalt:** mit `bestaetigt: true` unter der Raumsperre: Abbild-Blob `veroeffentlicht:<raum>:<mandant>:<ym>:<sha256>` vor
  dem Bestand; dann **ein** `bestandSchreiben` mit erwartetem Stand: Überlagerung nach `abweichungen`, Entwurf leeren,
  Version und Verlauf, `freigaben[ym]` spiegeln (`durch: null`), Protokoll `plan-veroeffentlicht`. Konfliktmodell je Zelle
  (Vorlage 2.5). Wiederholung nach Erfolg → 409 `bereits-veroeffentlicht`.
- **Pflicht-Mutationen:** ohne Basisprüfung; ohne Entwurf-Hash; Abbild eines fremden Mandanten lesbar; zweites Schreiben
  statt eines.
- `von` aus der Sitzung, abgeglichen mit einer vorhandenen Person des Betriebs (Review W6b I-1); `aufgeloesterMonat` nur
  auf dem vollen, frisch gelesenen Stand, nie auf einer Sicht (I-3). Gilt ebenso für P18-7.
- Auflagen aus dem Review von P18-3 (W6b): frische Sitzung (`frisch(s)`) wie Wiederherstellen und Sperre (I-6); unter
  `unterRaumsperre` frisch lesen und Basisversion und Entwurf-Hash vergleichen und setzen (I-6); nur eine aktive Person
  (kein `austritt` vor heute, nicht `anonym`, I-7); Quelltexttest, dass kein Intelligence-Weg die Route aufruft (I-5 —
  `sitzung.intelligence` setzt heute niemand, der Riegel ist nur Vorsorge).
- **Reihenfolge (Koordinatorentscheidung 2026-12-03):** P18-4 wird erst integriert, wenn P18-3b (Löschfrist,
  Selbstauskunft) drin ist, und erst eingeschaltet, wenn P18-6 (Auskunft vollständig, Wiederherstellungsregel) fertig ist.
- **Lieferbar, weil:** ohne P18-7 gibt es keinen Entwurf; mit Konstante aus 409.

### P18-5 Mitteilungen (T4) — 2–3 PT

- **Inhalt:** Empfänger aus der Differenz (nur Tage nach heute); Inhalt nach MITTEILUNG-E-2 (Tag, Dienst alt/neu, Zeitpunkt,
  Verweis auf den eigenen Plan); Kennung `n-pub-` + Hash(Mandant, Monat, Version, Person); Mitteilungen im selben Schreiben
  wie P18-4; Zustellung über `zustellregeln.mjs`. Erste Version an die im Monat Eingeplanten; Migration ohne Mitteilung;
  Entwurfsänderungen nie. Der Satz zur CENTRIC-Mitwirkung liegt als Konstante bereit und wird nicht ausgegeben (8a offen).
- **Pflicht-Mutationen:** Mitteilung an Person ohne eigene Änderung; mit Grund oder fremder Person; zweite Mitteilung bei
  Wiederholung.
- **Abwesenheiten (Review W6b zu P18-4b):** Der veröffentlichte Inhalt trägt bewusst keine Abwesenheiten; er kann also einen
  Dienst an einem Tag zeigen, an dem die Person abwesend ist (die Planrechnung zählt die Einteilung dann nirgends). Die
  Mitteilung an die Person darf keine Dienstpflicht suggerieren (abwesende Tage auslassen oder als wirkungslos kennzeichnen);
  in Mitteilungen an andere erscheinen Abwesenheiten nie.
- **Hängt an:** P18-4.
- **Gebaut (2026-12-03):** `server/lib/plan-mitteilungen.mjs` (rein), angebunden in `plan-veroeffentlichen.mjs`.
  - Empfänger: aktive Personen mit eigener Änderung an einem Tag nach heute im Monat. Text: Tag, Dienst alt → neu (höchstens
    sechs Tage, dann „und n weitere Tage“), Zeitpunkt (Europe/Berlin), Verweis auf den eigenen Plan; kein Grund, keine
    andere Person, die veröffentlichende Person nur in `quelle.von`. Art `planGeaendert`, Ziel `plan`. Mail und Push
    bleiben neutral (`zustellregeln.mjs` liest nur die Art); veröffentlichte Tage sind keine Entwurfstage (Freigabe gespiegelt).
  - Abwesende Tage fehlen; bleibt kein Tag, keine Mitteilung. `verlauf[].empfaenger` ist jetzt die Zahl der Mitteilungen.
  - Kennung `n-pub-` + 24 Hex aus SHA-256(Mandant|Monat|Version|Person); vorhandene Servermitteilungen werden übersprungen,
    eine gleichnamige ohne Serverquelle (vom Client vorab angelegt) ersetzt. `nurVomServer` bleibt unverändert (keine
    Wirkung bei aus).
  - Zustellung: Die Aktion gibt `zustellen` (Kennungen) nur dem Aufrufer; die Route in `daten.mjs` stellt nach dem Schreiben
    aus dem gespeicherten Stand zu (wie beim PUT). Antwort und Spur nur mit der Zahl `mitteilungen`.
  - Erste Version (`planFreigegeben`, ohne Tagesliste, nur Eingeplante). **Korrektur 2026-12-03 (P18-8a):** Der Fall ist
    erreichbar — ein Monat ohne Version und ohne Entwurf wird mit `{ basisVersion: 0, entwurf: null }` veröffentlicht
    (Inhalt = heutige Abweichungen); nur ein Entwurf braucht Basisversion ab 1. Test über die Aktion in P18-5. Die Migration
    (P18-11 b, Version 1 `migration`) bleibt ohne Mitteilung. Damit ist I-11 eine Frage an einen echten Weg.
  - `HINWEIS_MITWIRKUNG` (Wortlaut vorläufig) ist exportiert und wird nicht ausgegeben (8a offen).
  - Wiederherstellung, Prüfmodus und Absagen erzeugen keine Mitteilung.
  - Review W6b zu P18-5, L-2 (umgesetzt): `n-pub-` steht im reservierten Präfix-Muster von `nurVomServer`
    (`mitteilungen.mjs`); eine neue Mitteilung mit dieser Kennung vom Client wird verworfen. Die Ersetzung beim
    Veröffentlichen bleibt als zweite Schicht. Wirkung auch bei aus: Clients legen keine `n-pub-`-Kennung an (kein Treffer in `src/`).
  - **I-10 (Review W6b), entschieden als E-13 (Betreiber 03.12.2026) und umgesetzt:** Die Art `planGeaendert` (dringend, Mail
    und Push) legt verbindlich nur an, wer `darfPlanFreigeben` hat (`planGeaendertVerbindlich` aus `rechte.mjs`, wie
    `planFreigegeben` nach RB-1). Jede andere Rolle behält ihre Mitteilung, sie wird zur nicht dringenden Art
    `planVorlaeufig` (`alsVorlaeufig` in `mitteilungen.mjs`: fester Titel und Text, keine Plandetails). Maßgeblich ist die
    Fassung des Kandidaten; Nachweise `pruefungen/w8-e13-plangeaendert.test.js`, `w8-e13-bestaetigung.test.js`,
    `entwuerfe-p18-e13-sofortweg.test.js`. Die frühere Einzelumsetzung (Titel „Vorläufig: …“, Kennzeichen `vorlaeufig`)
    ist überholt und nicht übernommen.
  - **I-11 (Review W6b, für P18-8; gelöst durch P18-5 b unten):** Der Zweig „erste Version“ vergleicht gegen Version 0; wer im Monat
    nur unveränderte Dienste hat, stünde nicht in der Differenz. Mit der Migration (P18-8) fachlich zu klären, ob und an wen
    eine erste Version mitgeteilt wird (heute: Migration ohne Mitteilung).
  - **P18-5 b (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 §4, löst I-11):** Als erste Veröffentlichung gilt die, vor der der Monat
    noch keine Version der Art `veroeffentlichung` oder `sofortaenderung` hatte. Das gilt auch nach Migration oder
    Wiederherstellung.
    - Sie geht als `planFreigegeben` an alle, die künftig im Monat eingeplant sind; die Differenz wird gegen einen leeren
      Plan gebildet.
    - Ist der Plan gegenüber der migrierten Fassung unverändert, geht keine Mitteilung hinaus.
    - Danach geht `planGeaendert` nur an die Geänderten. Die Kennung je Monat, Version und Person verhindert
      Mehrfachversand.
    - Test `pruefungen/entwuerfe-p18-5b-erste-veroeffentlichung.test.js`.
  - **P18-5 c (§4, Kennzeichnung nur bei tatsächlicher Mitwirkung):**
    - Mitwirkung ist eine mit der Version wirksame Zelle (künftiger Tag) mit Herkunft `centric-vorschlag` oder
      `centric-verbessern`.
    - Der Verlauf der Version trägt `mitwirkung` als Zahl, ohne Namen.
    - Der Hinweis geht nur an Personen mit einer solchen Zelle und nur, wenn `MITWIRKUNG_HINWEIS_AUSGEBEN` an ist. Heute
      ist er aus (8a offen).
    - Vorlage für die Rechtsprüfung: `docs/acc45/P18-KI-KENNZEICHNUNG-RECHTSPRUEFUNG.md`.
    - Test `pruefungen/entwuerfe-p18-5c-mitwirkung.test.js`.
  - Review W6b zu P18-6, I-8 (zur Kenntnis): Nach einer Wiederherstellung passt der gespeicherte `inhalt` eines ganz
    vergangenen Monats nicht mehr zu dessen Inhalt. Kein Vergleich baut darauf: `berechnen` weist vergangene Monate vorher ab.

### P18-6 Sicherung, Wiederherstellung, Export, Auskunft, Aufbewahrung (T6) — 2–3 PT

- **Inhalt:**
  - `sicherungen.mjs`: neue Felder nur mit `plan.publish` aus der Sicherung (Muster RB-1). Eine Wiederherstellung, die
    veröffentlichte künftige Tage ändert, erzeugt die Version `wiederherstellung` **ohne** Mitteilung; Mitteilungen erst nach
    Prüfung durch die Planung (MITTEILUNG-E-2). Rückgängig-Datensätze verfallen.
  - Export: Leitung vollständig.
  - `auskunft.mjs`: eigene Entwurfszellen gekennzeichnet „Entwurf, nicht veröffentlicht“, ohne `von`. **Vorgezogen in
    P18-3b** für die Selbstauskunft. Offen für P18-6: Die Auskunft, die die Leitung über eine andere Person erstellt, baut
    auf der Sicht der Leitung, und dort fehlen die Felder bis P18-10 a; dann dieselbe Ausgabe auch dort.
  - `aufbewahrung.mjs`: `PLAN_FELDER` um `entwurfAbweichungen` (**vorgezogen in P18-3b**, Review W6b I-4); Abbilder und
    Verlauf mit der Frist der Plandaten (bleibt P18-6). **Pflicht vor dem Einschalten** (Koordinator 2026-12-03): Aufbewahrung
    auch für `veroeffentlichung` (Verlauf mit `von`), `entwuerfe` und die Abbild-Blobs `veroeffentlicht:<raum>:…` (seit P18-4;
    die Raumlöschung nimmt sie schon mit).
- Seit P18-2 sind die drei Felder reine Serverfelder (in keinem Sichtkatalog): Eine Wiederherstellung übernimmt sie heute
  **aus dem jetzigen Stand** (Feld außerhalb `VOLL_BETRIEB`), die Marke `einstellungen.entwurfsmodell` ebenso (P18-1b).
  P18-6 braucht eine bewusste Regel, damit die veröffentlichte Version nie zurückläuft (Version nur aufsteigend; eine
  zurückgespielte ältere Plandatenlage wird eine neue Version `wiederherstellung`, Review W6b).
- **Pflicht-Mutation:** Wiederherstellung übernimmt einen Entwurf ohne `plan.publish`; Version läuft zurück.
- **P18-6 b (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 §4, „Wiederherstellung als neue geprüfte Fassung“; Koordinator E-1 und
  Review W10 M-13 zu 7e7821ac):** Nur für Monate im Entwurfsmodell; P2-21 bleibt für das alte Modell unverändert.
  - Geprüft wird einmal: die budgetierte, asynchrone Fachprüfung der Route (`wiederherstellungsPruefung`, P2-21) vor der
    Raumsperre. Unter der Sperre gehen ihre Zahlen bei gleichem Stand als Parameter `befunde` an `betriebWiederherstellen`
    (keine zweite, synchrone Prüfung in `sicherungen.mjs`).
  - `sperrend = 0`: neue Version `wiederherstellung` als gültiger Plan; `befunde: { sperrend, warnend }` im Verlaufseintrag
    (Form in `pruefeEntwurfsmodell`, nur bei `wiederherstellung`).
  - `sperrend > 0`: Der Restore wird nicht abgelehnt (Notweg, keine Daten verloren). Die zurückgespielten künftigen
    Plandaten eines Monats kommen als Entwurf (`entwurfAbweichungen`, Herkunft `wiederherstellung`, Basis = heutiger
    veröffentlichter Wert); der veröffentlichte Plan bleibt der heutige. Ändern Tage bis heute den Inhalt, entsteht dafür
    wie bisher eine Version `wiederherstellung` (mit den Befunden), und der Entwurf baut auf ihr auf.
  - Veröffentlicht wird nur über den normalen Weg. Dort wird gegen den veröffentlichten Plan geprüft; der Verstoß ist neu
    und sperrt, bis er behoben ist.
  - Die Leitung sieht die Befunde und den Hinweis auf die Nacharbeit in der Antwort (`entwurfsmodellPruefung`).
  - Review W10 zu 98160fbe: L-35 auch heute bleibt bei `sperrend > 0` veröffentlicht (gepinnt, keine Entwurfszelle; der Tag
    steht im Hinweis, Änderungen am heutigen Tag über den Sofortweg). L-36 (Entscheidung): zurückgespielte Stammdaten
    bleiben als Notweg zulässig; die Antwort trägt bei Entwurfsmodell-Monaten immer `entwurfsmodellPruefung`
    (`sperrend, warnend, entwurf, heute, sofort, ersetzt, hinweis?`). Sperrende Befunde auf dem veröffentlichten Plan stehen
    mit Person und Tag als „wirkt sofort, bitte über den Sofortweg auflösen“ darin (Orte aus `wiederherstellungsPruefung`,
    `sperrendeOrte`, höchstens 50 — nur in der Antwort, nie im Bericht oder Protokoll). I-r: Hinweis auf über heute hinaus
    wirkende Befunde. Info: eine laufende Vorlage „zur Prüfung“, die die Wiederherstellung ersetzt, nennt der Hinweis.
  - Review W10 zu 1a789452: M-16 ein Monat zählt bis einschließlich seines letzten Tages (heute = Monatsletzter: gepinnt
    bzw. neue Version; vorher entfiel der Monat, der Wert lag live und die Version war veraltet). Tests für Mai, Februar,
    Jahresende. L-38: ohne `sperrendeOrte` bleibt `sofort` leer.
  - Mitteilungen gibt es weiterhin keine. Der Verlauf wird nur angehängt.
  - Test `pruefungen/entwuerfe-p18-6b-wiederherstellung-geprueft.test.js`.
- **Hängt an:** P18-2. Kann parallel zu P18-3 bis P18-5 laufen.
- **Gebaut (2026-12-03, nach P18-4b):**
  - Aufbewahrung: `veroeffentlichung[ym]` und `entwuerfe[ym]` gehen mit der Plandatenfrist, wenn der ganze Monat aus der Frist
    ist (`MONATS_PLAN_FELDER`); unlesbare Schlüssel bleiben. Der Datenschutzlauf räumt die Abbilder nach der Frist ihres
    Betriebs und die Abbilder eines Betriebs, den es im Raum nicht mehr gibt (Vermerk `abbilderFaellig`/`abbilderGeloescht`).
  - Wiederherstellung (`versionNachWiederherstellung`): Version, Entwürfe, Entwurfszellen und für Monate mit Version auch
    `freigaben[ym]` aus dem jetzigen Stand — für jede Rolle, auch mit `plan.publish`. **Abweichung von der Vorlage** (2.2:
    „nur für `plan.publish` aus der Sicherung“), vom Koordinator am 2026-12-03 bestätigt. Begründung: Ein Rückweg setzt
    veröffentlichte Stände nicht blind zurück. Aus der Sicherung liefe sonst die Version zurück (dieselbe Nummer bezeichnete
    zwei Inhalte), und ein alter Entwurf mit veralteter Basis käme zurück.
  - Ändert das Zurückspielen den veröffentlichten Inhalt eines Monats mit künftigen Tagen: neue Version `wiederherstellung` ohne Empfänger (keine Mitteilung), `freigaben[ym]` gespiegelt.
  - Review W10 M-1 (behoben): Mit Datenschutz „an“ setzte die Übernahme aus dem jetzigen Stand die eben nach den Fristen
    geräumten Felder (`veroeffentlichung`, `entwuerfe`, `entwurfAbweichungen`) wieder ein, der Bericht meldete sie als
    gelöscht. `versionNachWiederherstellung` läuft jetzt vor dem Fristenblock (`sicherungen.mjs`).
  - Review W10 L-1 (festgehalten): Eine Version `wiederherstellung` legt kein Abbild an. **Abbilder dürfen lückenhaft
    sein**: sie sind Nachweis, nicht Quelle; maßgeblich bleiben Version und `inhalt` im Betrieb. Heute kennen nur Anlegen
    (`plan-veroeffentlichen.mjs`, auch für den Sofortweg) und Räumen (`datenschutzlauf.mjs`, `raumloeschung.mjs`) den
    Präfix (Prüfung im P18-6-Test). Wer später Abbilder liest (P18-10), muss ein fehlendes Abbild als „nicht vorhanden“
    behandeln.
  - Review W10 I-1 (behoben): Das Räumen der Abbilder im Datenschutzlauf hat einen eigenen Fehlerweg (`vermerk.fehler`,
    Grund `abbilder: …`); die übrigen Schritte des Raums laufen weiter.
  - Gebaut (2026-12-03, dunkel): Export und Auskunft der Leitung.
    - Die Vollausgabe der Leitung trägt `veroeffentlichung`, `entwuerfe` und `entwurfAbweichungen`
      (`sicherungen.mjs EXPORT_ENTWURFSMODELL`); der Sicherungsschlüssel trägt sie nie.
    - Die Auskunft der Leitung über eine andere Person nimmt die Entwurfszellen aus ihrer Lesesicht
      (`auskunft.mjs auskunftQuelleLeitung`, sicht.mjs `entwurfLesesicht`): gekennzeichnet, ohne `von`, nie für die Altrolle „kunde“.
    - Test `pruefungen/entwuerfe-p18-6d-auskunft-export.test.js`.

### P18-7 Entwurfs-Schreibweg am Server (T3, Teil 1) — 1,5–3 PT

- **Inhalt:**
  - Serverweg für Entwurfszellen (Zelle setzen oder verwerfen, mit `basis`), Rechte wie die Planbearbeitung heute
    (`plan.edit.all`; Schichtverantwortung nur eigene Einheit).
  - Im aktivierten Betrieb weist `PUT /api/bestand` direkte Änderungen an `abweichungen` in Monaten mit Version ab,
    außer über den Sofortweg (P18-8).
  - Tageswechsel: Entwurfszellen mit Tag ≤ heute verfallen (Zahl ins Protokoll). Monatsabschluss entfernt Reste.
- **Pflicht-Mutationen:** verfallene Entwurfszelle wird wirksam; direkter Schreibvorgang in einen Monat mit Version geht durch.
- **Hängt an:** P18-2.
- **Gebaut (2026-12-03):** `server/lib/plan-entwurf.mjs`, Route `POST /api/plan-entwurf` und PUT-Sperre in `daten.mjs`
  (beide nur mit `ENTWURFSMODELL_AN === true`).
  - Rumpf `{ ym, basisVersion, entwurf, zellen: [{ person, tag, wert }] }`, höchstens 200 Zellen (seit W10 L-18: 5000); `wert` Dienstart oder
    "-" setzt, `null` verwirft; der veröffentlichte Wert entfernt die Zelle. `basis`, `von`, `herkunft` ("mensch"), `am`
    setzt der Server; ein Client-Feld dafür ist `anfrage-ungueltig`.
  - Auflagen: I-1 `von` = aktive Person der Sitzung im Betrieb (nicht anonymisiert, kein Austritt vor heute); I-3 `basis`
    aus `aufgeloesterMonat` auf dem frisch gelesenen vollen Stand unter der Raumsperre. Erneutes Setzen führt `basis` auf
    den heutigen veröffentlichten Wert nach (bewusste Entscheidung der Person).
  - Nur Monate mit Version (`keine-version`), Basisversion und Entwurf-Hash müssen passen, nur Tage nach heute, nie ein
    abgeschlossener Monat. Jedes Schreiben setzt den Entwurf auf `offen` (ein Prüfvermerk entfällt).
  - Rechte: `plan.edit.all` mit vollem Schreibumfang; Schichtverantwortung (`plan.edit.unit`) nur Personen ihrer Einheit
    am Tag und sich selbst. Nie Demo, Sicherungsschlüssel, Intelligence.
  - Fachprüfung nur als Hinweis: `hinweise { sperrend, warnend }` (Zahlen), nie eine Absage; bei Zeitbudget `null`.
  - Verfall: Zellen mit Tag ≤ heute oder in einem abgeschlossenen Monat entfallen bei jedem Entwurfsschreiben, Hashes der
    betroffenen Monate nachgeführt, leere Monate ohne Entwurf; Zahl in Antwort und Spur. **Abweichung:** kein eigener
    täglicher Lauf und kein Eingriff in den Monatsabschluss-Weg (der segmentweise Abschluss schreibt nur Kern und Monat);
    verfallene Zellen wirken nie (Veröffentlichen übernimmt nur künftige), Reste räumt das nächste Entwurfsschreiben oder
    die Aufbewahrung (P18-3b).
  - PUT-Sperre (`direkteAenderungGesperrt`): im aktivierten Betrieb jede Änderung an `abweichungen` in einem Monat mit
    Version → 409 `entwurf-noetig`, nichts geschrieben; vor der Fachprüfung, auf dem gespeicherten Betrieb. Gilt für alle
    Tage des Monats (auch vergangene) bis P18-8 den Sofortweg bringt — seit 8b nur noch heute und künftige Tage. Andere Serverwege, die `abweichungen` ändern
    (Tausch, Krankmeldung, Planer-Übernahme), sind nicht gesperrt: P18-8. Als Zwischenstand vom Koordinator bestätigt
    (2026-12-03), ebenso der Verfall ohne eigenen Lauf und das Neusetzen mit nachgeführter `basis`.
  - Review W6b L-3 (behoben): Der Löschlauf der Leitung (`loeschweg`) ist von der PUT-Sperre ausgenommen, und
    `direkteAenderungGesperrt` lässt das Löschen einer Abweichung vor dem Stichtag der Plandatenfrist durch (auch über den
    gewöhnlichen PUT); Ändern bleibt gesperrt.
  - Review W10 L-2 (behoben): Die Pauschalausnahme `!loeschweg` ist gestrichen; auch der Löschlauf geht durch die Sperre,
    die das fristgerechte Löschen selbst durchlässt.
  - Review W6b I-12 (erledigt mit Review W13 L-2, siehe unten: Kandidat nur aus den Zellen des Bereichs): Die Hinweiszahlen rechnen über alle künftigen Entwurfszellen des Monats, für eine
    Schichtverantwortung also auch fremde Einheiten (nur Zahlen). Sauberer: Kandidat nur aus den Zellen der Anfrage oder
    dem Bereich — mit P18-10 (Sicht) zu entscheiden.
  - **Harte Einschaltbedingung (Koordinator 2026-12-03):** Vor dem Einschalten muss P18-8 den Sofortweg bringen und klären,
    wie Korrekturen an vergangenen und heutigen Tagen laufen (Ist-Erfassung, nachträgliche Korrektur), und ebenso Tausch,
    Krankmeldung und Planer-Übernahme in Monaten mit Version. Bis dahin sperrt die PUT-Sperre alle Tage des Monats.
  - Tests `pruefungen/entwuerfe-p18-7-entwurf-schreiben.test.js`; Mutationen (beide Pflicht, dazu I-1, I-3, Hinweis statt
    Sperre, Einheitsgrenze, Client-Felder, erwarteter Stand, Tag heute, abgeschlossener Monat) rot.

### P18-8 Sofortänderung (T3, Teil 2) — 1,5–2,5 PT

- **Inhalt:** Ersatz, Tausch und Vergabe (heute Client, `assistenz.js`, `ausschreibung.js`) und Einzeländerung der Planung an
  veröffentlichten künftigen Tagen: direkt wirksam als neue Version `sofortaenderung` mit eigener Mitteilung an die
  betroffene Person (E-2 a). Dafür ein Serverweg, weil die Version nur der Server vergibt.
- Die Krankmeldung (`POST /api/krankmeldung`) legt nur die Abwesenheit an, keine Abweichung. Sie ändert den aufgelösten
  Plan trotzdem (wie Stammdaten, Befund S3). Nach MITTEILUNG-E-2 keine pauschale Sperre; die Prüfansicht zeigt die
  Abweichung zum Abbild als Hinweis (Vorlage 2.5, letzte Zeile). Ausschreibung und Sondereinsätze an Entwurfstagen: nur Vorbereitung; verbindlich erst mit der Veröffentlichung
  (MITTEILUNG-E-2).
- **Pflicht-Mutation:** Sofortänderung ohne neue Version oder ohne Mitteilung.
- **Hängt an:** P18-4, P18-5, P18-7.
- **Schnitt (Koordinator 2026-12-03: einzeln liefern):**
  - **8a Sofortweg am Server** (gebaut, siehe unten).
  - **8b Korrekturen an vergangenen und heutigen Tagen — entschieden (Koordinator 2026-12-03), bestätigter Zwischenstand,
    fachliche Abnahme erst mit H-32/H-33:** Tage VOR heute (Korrekturen, Ist) weiter über den PUT, ohne neue Version und
    ohne Mitteilung. HEUTE und danach: PUT-Sperre. Heute läuft über den Sofortweg mit Mitteilung („sofort wirksam“), weil
    Betroffene eine Änderung am selben Tag erfahren müssen; Abwesenheitsauflage wie gehabt. Krank-Ersatz am selben Tag
    ebenso über den Sofortweg.
  - **Gebaut 8b (2026-12-03):** `direkteAenderungGesperrt` lässt Tage vor heute durch (das deckt auch L-3: Löschlauf und
    fristgerechtes Löschen betreffen nur Vergangenes; die Fristausnahme aus P18-7b ist damit entfallen; der Löschlauf geht
    seit W10 L-2 ohne Pauschalausnahme durch die Sperre). `plan-sofort.mjs` nimmt heute an (gestern: `vergangen`), die Differenz zählt ab heute, die
    Mitteilungen der Sofortänderung schließen heute ein (Veröffentlichen weiter nur Tage nach heute). Tests in P18-7 und
    P18-8a (heute, heute abwesend, Krank-Ersatz am selben Tag); sechs Mutationen rot.
  - **Review W10 M-3, entschieden (Koordinator 2026-12-03), gebaut:** Ein Dienst von gestern, der über Mitternacht noch
    läuft, zählt wie heute: Sofortweg mit Mitteilung, PUT gesperrt, bis er endet. Genaue Dienstzeit (Ende ≤ Beginn = Ende am
    Folgetag, Betriebszone, `entwurfsmodell.mjs laeuftNochVomVortag`), alter oder neuer Wert der Zelle; kein pauschales
    „bis 12 Uhr“. Die PUT-Sperre bekommt den Zeitpunkt der Anfrage (`daten.mjs`); ohne Zeitpunkt rechnet sie mit 12:00 des
    Tages. Der Sofortweg nimmt die laufende Nacht von gestern an, Differenz und Mitteilungen ab diesem Tag. Tests um 00:30
    und 02:30 Berlin und nach Dienstende (`pruefungen/entwuerfe-p18-8b2-nacht-nachtrag.test.js`).
  - **Nachweis „nachtrag“ (Review W10 I-3, Koordinator 2026-12-03), gebaut:** Ändert ein PUT im aktivierten Betrieb Tage vor
    heute in einem Monat mit Version, hängt der Verlauf der Version einen Eintrag `art: "nachtrag"` an — gleiche Version,
    keine Mitteilung, nur Zahl (`geaendert`) und Tage (`tage`), keine Gründe; `inhalt` ist der Plan nach dem Nachtrag.
    Derselbe Betriebstag und dieselbe Person: ein Eintrag (Tage vereinigt, Zahl addiert). Formprüfung: `nachtrag` nur zur
    selben Version, `tage` nur dort, nie Art einer Version. Im PUT nach der offenen Fachprüfung. Zur Kenntnis (W10 I-3): Der
    Plan in einem abgeschlossenen Monat bleibt über den PUT änderbar wie vor P18 (das Ist bleibt eingefroren); der Nachtrag
    macht das sichtbar. Die nächste Sofortversion übernimmt solche Änderungen in ihren Inhalt, ohne sie zu zählen.
  - **Review W10 L-4 (Koordinator 2026-12-03), gebaut:** Die Dienstzeit für die laufende Nacht kommt aus der Version des
    Monats, nicht aus den jetzigen Dienstarten (sonst: erst Dienstart kürzen, dann Zelle ändern). Jede Version
    (`veroeffentlichung`, `sofortaenderung`, `wiederherstellung`) trägt `dienstzeiten` ({ id: { start, ende } }) aus dem
    Stand ihrer Entstehung; fehlen sie (ältere Version, unbekannte Dienstart), gilt fail-closed: jeder Dienst von gestern
    zählt bis 12:00 wie heute. Die Oberfläche kennt die Version nicht (Serverfeld) und rechnet deshalb immer fail-closed
    bis 12:00; der Server entscheidet genau.
  - **Ende „24:00“:** zulässig (Zeiterfassung, `uebernacht`), in `dienstzeiten` angenommen. Ein Dienst bis 24:00 endet um
    Mitternacht und läuft danach nicht mehr — er zählt nach 00:00 nicht wie heute (gemeldet, Koordinator).
  - **Review W10 L-5, gebaut:** Höchstens 100 Einträge `nachtrag` je Monat (`NACHTRAG_HOECHSTENS`); die ältesten fallen
    zuerst weg, Versionseinträge werden nicht verdrängt (`verlaufBegrenzen`, für alle Schreiber des Verlaufs). Test mit
    1000 abwechselnden PUTs.
  - **Zur Kenntnis (W10, Koordinator):** Die Wiederherstellung schreibt für Tage vor heute keinen `nachtrag`; ändert sie den
    veröffentlichten Inhalt, entsteht die eigene Version `wiederherstellung`, die das abdeckt.
  - W10 I-2 (Zeitgrenze um Mitternacht, fail-closed): Die Oberfläche lenkt bei `vergangen` auf den PUT um (P18-9a).
  - **8c Tausch, Krankmeldung, Planer-Übernahme** in Monaten mit Version: Tausch und Vergabe als Sofortänderung über
    8a (Client-Umstellung `assistenz.js`, `ausschreibung.js` mit P18-9); Krankmeldung legt nur die Abwesenheit an (keine
    Abweichung, keine Sperre, Hinweis in der Prüfansicht, Vorlage 2.5); Planer-Übernahme (Intelligence) schreibt in den
    Entwurf (Entscheidung 28.11., P18-12) — bis dahin im aktivierten Betrieb in Monaten mit Version abweisen.
  - **Erste Version:** Migration ohne Mitteilung ist P18-11 b. Die Mitteilung zur ersten Veröffentlichung eines Monats
    (Zweig `erste`) bleibt wie gebaut; I-11 als Option vermerkt, nicht vorweggenommen.
- **Gebaut 8a (2026-12-03):** `server/lib/plan-sofort.mjs`, Route `POST /api/plan-sofort` (nur mit `ENTWURFSMODELL_AN`).
  - Rumpf `{ ym, basisVersion, zellen: [{ person, tag, wert }] (höchstens 31, seit W10 L-18: 1000), bestaetigungen? }`; `wert` Dienstart oder "-"
    setzt die Abweichung, `null` entfernt sie. Nur Tage nach heute, Monat mit Version, nicht abgeschlossen, Basisversion =
    aktuelle Version; ohne Wirkung auf künftige Tage `keine-aenderung`.
  - Rechte wie die Planbearbeitung (Schichtverantwortung nur eigene Einheit am Tag und sich selbst), I-1, I-3.
  - Fachprüfung verbindlich (dieselbe wie Veröffentlichen/PUT): sperrend Absage, warnend nur mit Bestätigung im Rumpf.
  - Ein Schreiben: Abweichungen, Version `sofortaenderung` mit Verlauf (`empfaenger` = Zahl der Mitteilungen),
    `freigaben[ym]` gespiegelt, Mitteilungen `n-pub-` (quelle `sofortaenderung`, Text „sofort wirksam“, abwesende Tage
    ausgelassen). Abbild wie beim Veröffentlichen. Entwürfe unberührt (Konflikt beim Veröffentlichen, 2.5).
  - Zustellung nach dem Schreiben in der Route; Antwort und Spur nur Zahlen.
  - Tests `pruefungen/entwuerfe-p18-8a-sofort.test.js`; Mutationen (Pflicht: ohne neue Version, ohne Mitteilung; dazu Tag
    heute, ohne Fachprüfung, Einheitsgrenze, Freigabe, Art, Abbild, keine-aenderung, Basisversion) rot.
  - Review W10 M-2 (behoben): Die Schichtverantwortung konnte im Sofortweg Bestätigungen außerhalb ihres Bereichs anlegen
    (`fachlich` rief `bestaetigungenZusammen` ohne Bereich). `fachlich` nimmt jetzt `imBereich`; der Sofortweg übergibt für
    die Schichtverantwortung `schichtBereich` (rechte.mjs, dieselbe Regel wie der PUT) an Bestätigungen und Fachprüfung.
    Fremde Einzel- und jede Sammelbestätigung → 422 `bestaetigung-ungueltig`. Veröffentlichen bleibt ohne (nur `plan.publish`).
  - **Entscheidung I-6 (Koordinator 2026-12-03):** Der Sofortweg verlangt eine frische Sitzung wie das Veröffentlichen
    (wirkt sofort, verschickt Mitteilungen): `if (!frisch(s)) return neuAnmelden();` vor Bremse und Aktion.
  - **E-13 im Sofortweg (W22, 2026-12-03):** `sofortKern` nimmt `stufe` aus `rechte.mjs planMitteilungStufe`. Ohne
    Planfreigaberecht (Schichtverantwortung) gehen die `n-pub-`-Mitteilungen als `planVorlaeufig` (alsVorlaeufig, ohne
    Plandetails, nicht dringend) hinaus, und je Mitteilung entsteht im selben Schreiben die Aufgabe `planBestaetigen` für
    Planung und Leitung (`vorlaeufigAufgaben`, Tag = frühester geänderter Tag). Ohne Angabe gilt fail-closed „vorläufig“;
    `einsatz-zusagen.mjs` gibt „verbindlich“ ausdrücklich (die Mitteilung geht nur an die zusagende Person selbst).
    Vorher legte der Sofortweg für die Schichtverantwortung eine dringende `planGeaendert` mit Diensten an.
    Test `pruefungen/entwuerfe-p18-e13-sofortweg.test.js`; vier Mutationen rot.

### P18-9 Client-Schreibwege auf den Entwurf (T3, Teil 3) — 1–2,5 PT

- **Inhalt:** Die Schreiber von `abweichungen` in der Oberfläche richten sich im aktivierten Betrieb nach dem Entwurfsweg
  (P18-7) oder dem Sofortweg (P18-8). Heute: `src/app/aktionen/plan.js`, `planung.js`, `assistenz.js`, `ausschreibung.js`,
  `begleitung.js`, `src/ansichten/einsatzplan.jsx`, `src/lib/planer-oberflaeche.js`, `planer-aktionen.js`. Die Liste zuerst als
  Inventurtest festhalten (neue Schreiber fallen auf). Im nicht aktivierten Betrieb bleibt alles wie heute.
- **Hängt an:** P18-7, P18-8. Größte Aufwandsunsicherheit (Vorlage 6.1).
- **Schnitt (2026-12-03):** 9a Tausch und Vergabe über den Sofortweg (Koordinator), 9b die übrigen Schreiber auf den
  Entwurf (P18-7).
- **Gebaut 9a (2026-12-03):** `src/lib/sofortweg.js`, `speicher.js planSofortSenden`; `tauschZuteilen` (assistenz.js) und
  `vergibSchicht` (ausschreibung.js) gehen über `sofortOderKlassisch`. Ohne `ENTWURFSMODELL_AN` ruft das nur den bisherigen
  Weg, synchron, ohne den Stand zu lesen. Mit Schalter, Marke und Version (gespiegelt in `freigaben[ym].stand`; das
  Serverfeld `veroeffentlichung` sieht die Oberfläche nicht, P18-2) für heute, künftige Tage und gestern (9a-1, unten): POST /api/plan-sofort mit den Zellen und nur den neuen Bestätigungen; danach Stand nachladen (lokal stehen
  die Zellen gespiegelt) und der Rest wie bisher (Status, Änderungsprotokoll, Antwort an die übrigen) — ohne eigene
  `planGeaendert`, die schickt der Server. `keine-version` und `vergangen` (W10 I-2): bisheriger Weg. Absagen mit Text,
  frische Anmeldung (I-6) mit dem Text des Servers, Netzfehler: nachladen und „Ausgang unklar“. Vergabe an eine abwesende
  Person: erst die Abwesenheit aufheben und speichern, dann vergeben (nicht in einem Zug über zwei Wege).
  - Inventurtest der Oberfläche (`abweichungen`, 16 Dateien, mit Zuordnung); Pins in warnen.test.js und review-wp10.test.js
    auf die neue Kopfzeile nachgezogen (Sperrprüfung vor der Bestätigung unverändert).
  - Tests `pruefungen/entwuerfe-p18-9a-sofortweg-client.test.js`; elf Mutationen rot.
  - **Nacharbeit 9a-1 (Koordinator 2026-12-03):** Für gestern versucht die Oberfläche immer zuerst den Sofortweg und lässt
    den Server entscheiden (er kennt die Dienstzeit der Version); bei `vergangen` der PUT. Vorher blieb ein Dienst wie
    20–14 nach 12:00 auf beiden Wegen gesperrt (Client fail-closed bis 12:00, Server: läuft noch). Vorgestern: PUT.
- **Gebaut 9b-1 (2026-12-03, Koordinator: Einsprung über den Sofortweg zuerst):** `setzeEinsprung` (plan.js) geht über
  `sofortOderKlassisch(k, "einsprung", …)`. Im aktivierten Betrieb mit Version: eine Zelle an POST /api/plan-sofort, danach
  Einsprung und Änderungsprotokoll wie bisher, ohne eigene `planGeaendert` (Server, „sofort wirksam“). Der Meldetext nennt den
  Stand vor dem Senden („eingeteilt“/„umgeteilt“). Bereits eingeteilt, unbekannte Person, Sperre im Client, abwesend ohne
  Aufheben, vorgestern: bisheriger Weg mit seinen Texten. Abwesend mit „Abwesenheit aufheben“: siehe L-8. Aufrufer (ersatzliste.jsx, schnellbesetzung.jsx) nutzen das Ergebnis nicht; App.jsx
  braucht keine Änderung. Pins in warnen.test.js und review-wp10.test.js nachgezogen. Acht Mutationen rot.
- **Nacharbeit L-8 (Review W10, Koordinator 2026-12-03):** Mit „Abwesenheit aufheben“ lief Einsprung bzw. Vergabe auf dem
  Sofortweg ins Leere (nur ein Hinweis, kein `antragEntschieden`). Jetzt führt die Aktion beides selbst aus: 1. die
  Abwesenheit für den Tag samt `antragEntschieden` („<Art> am <Tag> aufgehoben“) per PUT aufheben und auf das Speichern
  warten (Muster nachSpeichernNachladen); scheitert das Speichern: Hinweis, nichts gesendet. 2. Sofortweg auf dem neuen Stand
  (kein Sofortweg mehr nötig/möglich: bisheriger Weg). 3. Scheitert er: „Abwesenheit aufgehoben, Einteilung nicht
  gespeichert: <Grund>“. Gilt für einsprungPlan und vergabePlan; acht Mutationen rot.
- **Gebaut 9b-2 (2026-12-03): Planbearbeitung auf den Entwurf.** `setzeAbweichung` und `loescheAbweichung` (plan.js) gehen
  über `src/lib/entwurfsweg.js zelleSetzen`; der bisherige Rumpf bleibt als `klassisch()`. Im aktivierten Betrieb mit
  Version (`freigaben[ym].stand`):
  - Tage nach heute: POST /api/plan-entwurf (`speicher.js planEntwurfSenden`) mit der Entwurfsmarke `entwuerfe[ym].marke`
    (kein Entwurf: `null`). Kein PUT, kein Änderungsprotokoll, keine Mitteilung — wirksam erst mit der Veröffentlichung.
    Danach Stand nachladen; steht lokal etwas aus, nur die neue Marke spiegeln (die Zellen kommen mit dem nächsten Lesen).
    Meldung „Im Entwurf gespeichert …“ mit den Hinweiszahlen der Prüfung.
  - Heute und gestern: der Sofortweg, neue Art `einzel` (sofortweg.js), danach nur das Änderungsprotokoll (die Mitteilung
    schickt der Server); gestern bei `vergangen` der PUT (9a-1). Vorgestern, Monat ohne Version, nicht aktiviert: der PUT.
  - `loescheAbweichung` setzt im Entwurf den Wert der Schichtfolge ohne Abweichung (wie setzeAbweichung rechnet); ist er
    unbekannt (Teilrolle außerhalb des Fensters), der bisherige Weg.
  - Antworten: `keine-version` → PUT; `vergangen` → Sofortweg; `entwurf-geaendert`/`veroeffentlichung-geaendert` →
    nachladen und Hinweis; `einrichtung-fehlt` → Hinweis an den Betreiber; Netzfehler → nachladen, „Ausgang unklar“.
  - Bereich: fremde Einheit → der bisherige Weg mit „Keine Berechtigung“, nichts gesendet; der Server prüft ohnehin.
  - Offen für P18-10 b: Die Planansicht zeigt die Entwurfszellen (`entwurfAbweichungen`) noch nicht an.
  - Dunkel: ohne `ENTWURFSMODELL_AN` ruft `zelleSetzen` den bisherigen Weg synchron, ohne den Stand zu lesen (Test
    p18-9a). Positivlisten nachgezogen (entwurfsmodell-Leser, `einheitDienst(`). Tests
    `pruefungen/entwuerfe-p18-9b2-entwurf-client.test.js` (Schalter per Modul-Attrappe); 15 Mutationen rot.
- **Gebaut 9b-3 (2026-12-03): Mehrfachänderung (`mehrfachDienst`, begleitung.js).** Über `entwurfsweg.js zellenSetzen`; der
  bisherige Rumpf bleibt als `klassisch(nur)` und schreibt nur die übergebenen Zellen. Im aktivierten Betrieb je Monat mit
  Version: Tage nach heute in den Entwurf (Stücke zu höchstens 200 Zellen, die Marke der Antwort geht ins nächste Stück);
  heute und gestern über den Sofortweg (getrennt, Stücke zu höchstens 31, unveränderte Zellen nicht; die Version der Antwort
  geht ins nächste Stück und in den Entwurf des Monats; danach das Änderungsprotokoll, die Mitteilung schickt der Server;
  „vergangen“ für gestern → PUT); alles andere (vorgestern, Monat ohne Version) über den PUT. Scheitert ein Stück, hält der
  Monat an, auch sein Entwurf; am Ende Nachladen (Spiegel: Sofort-Zellen, Marken) und eine Meldung mit den Zahlen („n im
  Entwurf, n sofort wirksam, n direkt geändert“, dazu „n nicht gespeichert: Grund“). Netzfehler: „Ausgang unklar“.
  Warnende Befunde im Sofortweg verlangen eine Bestätigung, die die Mehrfachänderung nicht anbietet: Hinweis, diese Tage
  einzeln zu ändern. Tests `pruefungen/entwuerfe-p18-9b3-mehrfach-client.test.js` und Dunkelfall in p18-9a; 14 Mutationen rot.
- **Gebaut 9b-4 (2026-12-03): Übernahme einer Selbstplanungsrunde (`rundeUebernehmen`, planung.js).** Über
  `entwurfsweg.js rundeUmleiten`. Der bisherige Rumpf speichert die Runde unverändert (Prüfung, Status, nicht Übernommenes
  mit Kennung, aufgehobene Abwesenheiten, Bestätigungen; vorgestern und Monate ohne Version in `abweichungen`, im selben
  PUT). Übernommene Einträge in Monaten mit Version ab gestern schreibt er nicht, sondern merkt sie vor (`umleiten`, je
  Zelle einmal, auch wenn der Zustands-Updater zweimal läuft); sie zählen als übernommen. Nach dem Speichern (Muster L-8)
  gehen sie über `zellenSetzen` (9b-3): künftige Tage in den Entwurf, heute und gestern über den Sofortweg. Scheitert das
  Speichern: Hinweis, nichts gesendet. Die Bestätigungen der Runde gehen mit dem PUT; verlangt der Sofortweg für heute oder
  gestern eine Bestätigung, nennt die Meldung das (diese Tage einzeln ändern). Pins in warnen.test.js und
  review-wp10.test.js auf die neue Kopfzeile nachgezogen (Sperrprüfung unverändert). Tests
  `pruefungen/entwuerfe-p18-9b4-runde-client.test.js` und Dunkelfall in p18-9a; acht Mutationen rot.
- **Nacharbeit Review W10 zu 067d8315, a4f840ae und 969a9a28 (Koordinator 2026-12-03):**
  - **M-9:** „Zurück zur Schichtfolge“ riet einen Wert aus der rohen Folge (Springer, nicht im Schichtdienst und Teilzeit
    bekamen ein ausdrückliches „F“). Jetzt ausdrücklich: Entwurfszelle `{ person, tag, folge: true }` (neuer Marker in
    `plan-entwurf.mjs`; nicht zusammen mit `wert`; der Server speichert `wert: null` mit Basis, ohne veröffentlichte
    Abweichung fällt die Zelle weg), im Sofortweg `wert: null` (nur wenn es eine veröffentlichte Abweichung gibt). Das
    Änderungsprotokoll nennt als neuen Wert `planDienst` (Folge mit Springer, Teilzeit, Schichtdienst).
  - **L-17:** Ein Wert gleich der Folge (dieselbe Regel wie der bisherige Rumpf: plan.js ohne, mehrfachDienst mit
    `imSchichtdienst !== false`) entfernt die Abweichung, statt sie ausdrücklich zu setzen (`FOLGE_MEHRFACH`).
  - **L-18:** Grenzen am Server angehoben, damit ein Monat in einer Anfrage geht: `ZELLEN_JE_ANFRAGE` 5000,
    `SOFORT_ZELLEN_JE_ANFRAGE` 1000 (der Rumpf bleibt unter `RUMPF_MAX`). Client mit denselben Grenzen (Test vergleicht);
    gestern und heute in einem Stück; bei „vergangen“ geht gestern über den PUT und heute noch einmal über den Sofortweg.
    Bleibt ein Monat dennoch halb (Absage nach einem gelungenen Stück, nur bei mehr als 5000 Zellen möglich), sagt die
    Meldung „Achtung: JJJJ-MM nur teilweise gespeichert“.
  - **L-19:** Der PUT der übrigen Zellen läuft erst nach allen POSTs und dem Nachladen (kein Wettlauf im selben Monat);
    Test mit Ereignisfolge.
  - **Info:** Die Hinweiszahlen aller Entwurfsstücke stehen summiert in der Meldung.
  - **M-10:** Nicht Gespeichertes einer Runde (Speichern gescheitert, Absage, Netzfehler) steht mit der neuen Kennung
    `nichtgespeichert` („nicht gespeichert — bitte erneut übernehmen“, `NICHT_UEBERNOMMEN_GRUENDE`) in `nichtUebernommen`;
    `uebernommen`/`verworfen` werden korrigiert und die Runde ist wieder „geschlossen“, damit der Knopf „Übernehmen“
    erscheint. Ein neuer Versuch prüft die Runde neu; bereits Übernommenes ist dabei ohne Wirkung (gleiche Werte).
  - **M-11:** `rundeUmleiten(k, id, …)` stellt aus dem Stand vor dem Updater fest, ob es Kandidaten gibt, und liest die
    vorgemerkten Zellen erst nach dem Speichern (der Updater kann aufgeschoben laufen). Test mit aufgeschobenem `mUpd`.
  - **Info:** Die Meldung der Runde lautet „Runde: n im Entwurf, n sofort wirksam …“.
  - Pins: warnen.test.js, review-wp10.test.js (neue Kopfzeile `rundeUmleiten(k, id, …)`). 23 Mutationen rot.
  - **L-22 (vorbestehend):** Der bisherige `setzeAbweichung` und „wie Folge“ im Entwurfsweg vergleichen mit `planDienst`
    (Springer, nicht im Schichtdienst, Teilzeit), nicht mehr mit der rohen Gruppenfolge — „F“ für einen Springer löschte
    die Abweichung, die Person hatte frei. mehrfachDienst bleibt bei seinem bisherigen Ausdruck (offen: dort dieselbe
    Frage für Springer und Teilzeit). Positivliste `einheitDienst(` (imp6) nachgezogen: plan.js ohne.
  - **L-23:** Die im Warndialog der Runde erteilten Bestätigungen gehen mit dem Sofortweg (je Stück nur für dessen Zellen,
    frisch erzeugt wie sendenFuer; `rundeUmleiten(k, id, klassisch, best)`). Sofortweg und Entwurf halten je für sich an:
    eine Absage des Sofortwegs stoppt die Entwurfszellen des Monats nicht. Sieben Mutationen rot.
- **Nacharbeit L-7 (Review W10, Koordinator 2026-12-03):** Ein Umweg in drei Schritten (Dienstart per PUT kürzen, dann eine
  Sofortänderung, dann ein PUT auf die laufende Nacht) übernahm die gekürzte Dienstzeit in die neue Version, und die
  PUT-Sperre fiel. `dienstzeitenFuerVersion(m, vorVersion)` (entwurfsmodell.mjs) führt beim Anlegen einer Version je Kennung
  die jetzige Dienstart und die Vorversion des Monats zusammen und nimmt die länger laufende Fassung: über Mitternacht
  schlägt gleichtägig (`24:00` gilt als gleichtägig), sonst das spätere Ende; Kennungen nur der Vorversion bleiben,
  Ungültiges nie. Gilt in plan-sofort, plan-veroeffentlichen und versionNachWiederherstellung. Test bildet die drei
  Schritte nach (`entwuerfe-p18-8b2-nacht-nachtrag.test.js`).
- **Nacharbeit L-5 (optional, umgesetzt):** `verlaufBegrenzen` zählt die verdrängten Nachträge in `verdraengt` am ältesten
  verbliebenen Nachtrag (die Zähler der weggefallenen werden mitgenommen). Formprüfung: nur am Nachtrag, ganze Zahl ≥ 1.
  Vierzehn Mutationen (L-7, 9a-1, L-5) rot.

- **Gebaut (2026-12-03): POST /api/einsatz-zusagen (Entscheidung 4), dunkel.** `server/lib/einsatz-zusagen.mjs`, Route in
  `daten.mjs` nur mit `ENTWURFSMODELL_AN === true` (sonst 404 wie ein unbekannter Weg).
  - Rumpf `{ anfrage }` (Kennung). Berechtigung ist das Angebot: eine offene Einsatzanfrage (`typ "einsatz"`, von = bis,
    Dienstart des Betriebs) an genau die aktive Person der Sitzung; kein `plan.edit`. Jede Rolle mit Person; nie
    Sicherungsschlüssel, Demo, Intelligence (vor jedem Lesen). Fremdes, beantwortetes, unbekanntes Angebot und Sitzung ohne
    aktive Person: dieselbe Antwort `angebot-unbekannt` (404), kein Existenzorakel.
  - Am Weg frische Sitzung (wie plan-sofort, wirkt sofort und teilt mit), Bremse „schreiben“, Spur nur Zahlen, Zustellung.
  - Derselbe Kern wie die Sofortänderung (`sofortKern`, `sofortSchreiben` aus plan-sofort.mjs, ausgelagert ohne
    Verhaltensänderung): Raumsperre, voller Stand, neue Version `sofortaenderung`, Verlauf, Spiegel, Mitteilung, Abbild,
    erwarteter Stand. Im selben Schreiben wie bisher beantworteEinsatz: Angebot „genehmigt“, Einspringer-Eintrag, übrige
    offene Angebote der Lücke „abgelehnt“ („anderweitig besetzt“).
  - Nur heute und künftig, Monat mit Version, aktivierter Betrieb, nicht abgeschlossen. Fachprüfung nur über die eigene
    Zelle: sperrend `befund-sperrt`, warnend `bestaetigung-noetig` (Beschäftigte bestätigen nicht; offen für den
    Koordinator, ob die Planung die Bestätigung beim Angebot mitgibt). Hat die Person den Dienst schon: Zusage ohne neue
    Version.
  - Routeninventar, RECHTEMATRIX und INVENTAR macht W8; der Client (beantworteEinsatz für Beschäftigte) folgt.
  - Tests `pruefungen/entwuerfe-p18-11-einsatz-zusagen.test.js` (auch dunkel über den echten Handler); 17 Mutationen rot.
  - **Nacharbeit Review W10 H-3 (High) und L-24 (Koordinator 2026-12-03):** Beschäftigte konnten per PUT selbst eine
    offene Einsatzanfrage an sich anlegen und sie dann zusagen. Jetzt:
    - Anlegen: anfragenZusammen (Beschäftigte) übergeht neue eigene Einsatzanfragen, Typwechsel zu „einsatz“ und jede
      Änderung an einem Angebot still; einheitZusammen weist eine neue Einsatzanfrage ohne plan.edit ab.
    - Herkunftsmarke `angebotVon`/`angebotAm` (server/lib/einsatzangebot.mjs): setzt zusammenfuehren für jede Rolle nach
      dem Zusammenführen — nur für neue (oder im Kern geänderte) Einsatzanfragen einer Sitzung mit plan.edit.all oder
      plan.edit.unit; ein Client-Wert zählt nie, eine gespeicherte Marke bleibt bei gleichem Kern (Art, Person, Tag, Dienst).
    - Endpunkt: nur Angebote mit Marke, sonst `angebot-unbekannt` (404).
    - L-24: Die Lücke muss noch bestehen (`besetzung` des Tages, Dienst unterbesetzt), sonst 409 `luecke-geschlossen`;
      ohne festgelegten Bedarf entscheidet das Angebot. Offene Angebote, deren Zelle sich ändert, verfallen („abgelehnt“,
      Antwort „Plan geändert“) — im PUT, in der Sofortänderung und beim Veröffentlichen.
    - Warnung (Entscheidung): `planung-entscheidet` (409) mit Hinweistext „Die Planung muss entscheiden …“, ohne
      Befunde; die Oberfläche zeigt das als Hinweis, nicht als Fehler (Client folgt).
    - Differenztest antrag-kapern-orakel: Referenzkopie um die bewusste H-3-Regel ergänzt. Offen bei W8:
      routen-inventar (neuer Weg), RECHTEMATRIX-Wortlaut. 15 Mutationen rot.
  - **Entscheidungen des Koordinators (2026-12-03):** Ohne festgelegten Bedarf bleibt die Zusage erlaubt (das markierte
    Angebot ist die Entscheidung der Planung). mehrfachDienst vergleicht ebenfalls mit `planDienst` (bisheriger Rumpf und
    „wie Folge“ im Entwurfsweg; Positivliste `einheitDienst(` ohne begleitung.js und entwurfsweg.js). Bestätigungen einer
    Runde: eine je Befund und Zelle — `umleiten` sagt den Weg („entwurf“/„sofort“), und der Rumpf vermerkt die Bestätigungen
    der Sofortweg-Zellen nicht auch im PUT (Schlüssel Person|Tag|Regel eindeutig, Test p18-9b4).
  - **Oberfläche (dunkel):** `beantworteEinsatz` (plan.js) sagt ein markiertes Angebot im aktivierten Betrieb über
    `entwurfsweg.js einsatzZusagen` → `speicher.js einsatzZusagen` (POST /api/einsatz-zusagen) zu, kein PUT; danach
    nachladen und Meldung. `planung-entscheidet` erscheint als Hinweis mit dem Text des Servers; luecke-geschlossen und
    angebot-unbekannt mit eigenem Text; keine-version → bisheriger Weg; Netzfehler → „Ausgang unklar“. Absage, Angebot
    ohne Marke, nicht aktivierter Betrieb und ohne Schalter: der bisherige Weg, synchron (Test p18-9a). Offen: Die Absage
    einer beschäftigten Person über den PUT bleibt wirkungslos (Status „abgelehnt“ setzen Beschäftigte nicht; seit H-3
    bleibt ein Angebot unverändert) — eine Absage über den Server wäre ein eigener kleiner Weg.
    Tests `pruefungen/entwuerfe-p18-11c-zusage-client.test.js`; zwölf Mutationen rot.
  - **Review W10 Nachträge (ec4e5305):** Low 2 — ein abgelehntes oder verfallenes Angebot, das wieder „offen“ wird, bekommt
    die Marke neu (Person der Sitzung, Zeit). Info 3 — eigene Einsatzanfragen löschen Beschäftigte nicht durch Weglassen im
    PUT. Info 1 — kein Angebot an sich selbst (`angebotVon === personId` gilt nicht; vier Augen). Ablehnen: POST
    /api/einsatz-absagen (`absagenAktion`), Status „abgelehnt“ mit Vermerk für die Planung (`antwort`, `abgesagtAm`), kein
    Plan, kein Orakel, frische Sitzung vor der Bremse.
  - **Review W10 M-12 (Medium, live auf dem bisherigen Weg), Variante (a):** Die Zusage über den PUT war für Beschäftigte
    wirkungslos (Status und Abweichung verworfen, ein verwaister Einspringer-Eintrag blieb), die Oberfläche meldete
    „eingeteilt“. Jetzt:
    - POST /api/einsatz-zusagen und /api/einsatz-absagen sind **ohne Schalter** erreichbar. Dunkel bleibt nur der
      versionsbezogene Teil (neue Version über den Sofortweg: Schalter an, Betrieb aktiviert, Monat mit Version).
    - Sonst `direktZusagen`: dieselben Prüfungen (Angebot mit Marke, nicht an sich selbst, nicht abgeschlossen, nicht
      vergangen, Lücke besteht, Fachprüfung über die eigene Zelle; Warnung → planung-entscheidet), die Zelle direkt in
      `abweichungen`, Angebot „genehmigt“, Einspringer-Eintrag und übrige Angebote der Lücke vom Server, ohne Version.
    - `rechte.mjs ohneEinsatzEinspruenge`: einen neuen eigenen Einspringer-Eintrag zu Tag und Dienst einer eigenen
      Einsatzanfrage übergeht der Server (Test über den Serverbefund des Beschäftigten-PUT in p18-11d).
    - Oberfläche: `beantworteEinsatz` geht immer über `entwurfsweg.js einsatzBeantworten` (Zusage oder Absage), nie über den
      PUT; Erfolg nur bei 200 mit `ok` und `geschrieben`. `angebot-unbekannt` (auch Altangebote ohne Marke): „Bitte die
      Planung um ein neues Angebot“.
    - Tests `entwuerfe-p18-11d-einsatz-live.test.js`, `entwuerfe-p18-11c`; Hinweis an W8: beide Wege sind nicht mehr dunkel.
  - **Review W10 L-25:** Fällt der Sofortweg einer Runde (`vergangen`) auf den PUT zurück, vermerkt dieser die Bestätigungen
    dieser Zellen mit demselben Filter (`rundeUmleiten`, Test p18-9b4).
  - **Entscheidung 1 (Koordinator):** Ohne festgelegten Bedarf bleibt die Zusage erlaubt — das markierte Angebot ist die
    Entscheidung der Planung (`bedarfOffen` sperrt nicht).

### P18-10 Oberfläche (T8) — 4–7 PT, in drei Lieferungen

- **a) Lesen (1–2 PT):** Umschalter „Veröffentlicht vN / Entwurf“ im Monatsplan, Markierung geänderter Zellen. Hängt an P18-2.
- **b) Handeln (2–3 PT):** Differenzliste, Verwerfen, Veröffentlichen-Dialog mit Prüfmodus (P18-3), Konfliktauflösung je
  Zelle. Hängt an P18-4 und P18-7.
- **c) Beschäftigte (1–2 PT):** „Stand vom … (Version N)“ in Meine Schichten, Mobil und Offline-Hinweis (`sw.js`). Einhängen
  in `mobil.jsx` durch W3.
- Je Lieferung Browserprobe 1440/390 hell/dunkel mit axe.
- **Stand W23 (2026-12-03):** b) ist eingehängt (17399e55, W3; Rollenprobe im Monatsplan ergänzt). c) gebaut, dunkel:
  `entwurfsansicht.js standHinweis` („Stand vom TT.MM.JJJJ, HH:MM (Version N)“, Berliner Zeit; ohne Schalter, Marke oder
  Version null) in der Freigabe-Pille von Meine Schichten, in der Rubrik von Mein Plan (Telefon) und als Zusatz
  „Veröffentlichter Plan: …“ in der Offlineleiste (App.jsx reicht Betrieb und Monat). Test
  `entwuerfe-p18-10c-beschaeftigte`; ohne Schalter Darstellung gleich. Offen: Browserprobe mit axe nach dem Einschalten.
- **Gebaut: b), noch nicht eingehängt (dunkel):**
  - Bibliothek `src/lib/entwurfsansicht.js`, im Kern rein:
    - `differenzListe`: veröffentlicht → Entwurf, Herkunft, Konflikt wie Konfliktmodell 2.5 des Servers; verfallene
      Zellen werden gezählt.
    - Rümpfe für Verwerfen (eine, mehrere, alle Zellen; `wert: null`) und für die Konfliktlösung je Zelle („meins“ schreibt
      den Entwurfswert neu auf die heutige Basis, `folge` bei Entfernen; „veroeffentlicht“ verwirft).
    - Veröffentlichen in zwei Schritten: zuerst der Prüfmodus, dann mit `bestaetigt`. Bei `bestaetigung-noetig` gehen die
      Bestätigungen (Aktion `veroeffentlichen`) mit dem zweiten Versuch.
    - Aktionen über `kontext` (ref, melde, wer, serverstandNachladen).
  - `src/speicher.js planVeroeffentlichenSenden`.
  - Komponente `src/komponenten/entwurfsansicht.jsx` (`EntwurfAnsicht { sitz, ym, kontext }`): ohne Schalter, Marke oder
    plan.publish rendert sie nichts.
  - Tests `entwuerfe-p18-10b`, `-10b2`.
  - **Einhängen (W3, App.jsx):** im Monatsplan (Ansicht „plan“) unter der Freigabeleiste
    `<EntwurfAnsicht sitz={sitz} ym={ym} kontext={k} />`, mit `k` = `aktKontext` (der Kontext, den `aktionenPlan` bekommt, App.jsx). Die bisherige
    Schaltfläche „Plan freigeben“ ist im aktivierten Betrieb dann durch „Veröffentlichen …“ ersetzt
    (`FreigabeKnopf` ausblenden, wenn `entwurfAktiv(m)`).
  - Browserprobe mit axe nach dem Einhängen.
- **Gebaut: Leseteil von a), vorgezogen (Koordinator 2026-12-03, Entscheidung 2; Voraussetzung für den Entwurfsweg der
  Oberfläche, I-3):** `sicht.mjs entwurfLesesicht`, nur in der Antwort (`rechte.mjs bestandFuerAntwort`, wie `klaerung`),
  nicht in `bestandFuerRolle` (Auskunft, Import, Faktenpaket). Keine neue GET-Route; die Felder bleiben außerhalb jedes
  Katalogs (P18-2).
  - Planung und Leitung: `entwuerfe` und `entwurfAbweichungen` ganz.
  - Schichtverantwortung: die Zellen von Personen ihres Bereichs am Tag der Zelle (tagesgenau, fail-closed) und je Monat
    nur Status und Basisversion, dazu die Entwurfsmarke (siehe unten) — kein Inhaltshash, kein Zeitpunkt, kein Prüfvermerk.
  - **Entwurfsmarke statt Inhaltshash (Review Koordinator 2026-12-03, „Hash-Leck“):** Mit dem Monatshash ließen sich
    Einzeländerungen in fremden Einheiten offline durchprobieren (die SV kennt den veröffentlichten Stand; rund
    Personen × Tage × Dienstarten Versuche). Jetzt `entwurfsmarke.mjs`: `em1:` + HMAC-SHA256 mit einem aus
    `CENTRIC_PFEFFER` abgeleiteten Schlüssel über Betrieb, Monat, gespeicherten Hash, `geaendertAm` und Basisversion.
    Gleicher Inhalt in anderem Zustand gibt eine andere Marke. Alle drei lesenden Rollen tragen sie je Monat als `marke`.
    POST /api/plan-entwurf verlangt `marke` statt `entwurf` (der Inhaltshash ist kein Anfragefeld mehr, auch nicht
    zusätzlich) und antwortet mit `marke`; der Server vergleicht mit der Marke des gespeicherten Stands (I-3 bleibt) und
    prüft den gespeicherten Hash weiter selbst gegen die Zellen. Ohne Pfeffer (fehlend oder < 16 Zeichen) keine Marke in
    der Sicht und `einrichtung-fehlt` (503) auf dem Weg — fail-closed, nie ein reiner Hash. Das Veröffentlichen (nur
    Planung/Leitung, die den Hash ohnehin sehen) bleibt beim Hash. Tests `entwuerfe-p18-10a` (Offline-Probe über 63
    Kandidaten, gleicher Inhalt/anderer Zustand, falscher/fehlender Pfeffer) und `entwuerfe-p18-7`; 12 Mutationen, alle rot.
  - **Zur Kenntnis (W13):** Die Schichtverantwortung sieht Status, Basisversion und Marke je Monat mit Entwurf — auch für
    Monate, in denen nur fremde Einheiten Entwurfszellen haben. Das ist nötig, weil der Entwurfsweg die Marke des ganzen
    Monats verlangt (I-3); es verrät nur, dass es einen Entwurf gibt.
  - **Review W13, behoben (test-first):** L-1 `entwurfMarke` prüft den Pfeffer vor „kein Entwurf → null“ — ohne Pfeffer
    legt `marke: null` auch keinen ersten Entwurf an (503 `einrichtung-fehlt`). L-2 Die Antwort an die Schichtverantwortung
    zählt `zellen`, `verfallen` und `hinweise` nur in ihrem Bereich (`rechte.mjs schichtBereich`, wie B4 im PUT): Der
    Prüfkandidat enthält nur Bereichszellen und wird mit `imBereich` geprüft (erledigt damit auch W6b I-12). L-3 Im
    Entwurfsweg kommt die Bereichsprüfung (`keine-berechtigung`) vor der Prüfung auf unbekannte, anonymisierte Person,
    fehlenden veröffentlichten Wert und ungültige Dienstart (kein Existenzorakel). Sechs Mutationen rot.
  - Beschäftigte nie; die Altrolle „kunde“ nicht (kein plan.publish); Betreiber und unbekannte Rollen nicht.
  - **Betriebsrat vorerst nicht — OFFEN, „Betriebsratsrechte“:** Die Vorlage (2.7) sah den Entwurf für den Betriebsrat
    ganz vor (Mitbestimmung bei Beginn, Ende und Verteilung der Arbeitszeit vor der Freigabe). Ob und in welchem Umfang
    er den Entwurf vor der Veröffentlichung sieht, ist eine Rechtsfrage (H-32) und bleibt bis zur Entscheidung zu.
  - `veroeffentlichung` bleibt reines Serverfeld; die Version liest die Oberfläche aus `freigaben[ym].stand`.
  - Dunkel: ohne `ENTWURFSMODELL_AN` oder ohne Marke nichts.
  - **Schreibsperre im Vollpfad:** `rechte.mjs entwurfsfelderAusGespeichert` — über PUT /api/bestand kommen die drei
    Serverfelder für jede schreibende Rolle aus dem gespeicherten Stand (Muster `krankmeldungen`); auch die gekürzte Kopie
    aus der Sicht der Schichtverantwortung löscht nichts und führt nicht zur Absage.
  - Tests `pruefungen/entwuerfe-p18-10a-lesesicht.test.js`; elf Mutationen rot.

### P18-11 Migration (T7) — 3–5 PT, in drei Lieferungen

- **a) Trockenlauf (1–1,5 PT):** lesend, nur Leitung. Zeigt Monate des Horizonts nach ENTWURF-E-3 (laufender Monat bis letzter
  Monat mit Einteilungen, mindestens ganzer Folgemonat) und was danach unsichtbar würde. Sichtbare Pläne dürfen nicht
  unsichtbar werden: Der Trockenlauf erweitert den Horizont dann selbst oder sperrt die Bestätigung.
- **b) Bestätigung (1,5–2,5 PT):** Leitung mit Person (`org.edit` + `plan.publish`). Betriebe mit Planfreigabe datenneutral
  (Vorlage 3.2), ohne Planfreigabe nach 3.3. Version 1 `migration`, keine Mitteilung, Protokoll `entwurfsmodell-migriert`.
  Setzt voraus: mindestens eine Leitungs- oder Planungsperson mit persönlichem Zugang (B-3).
- **c) Rückweg (0,5–1 PT):** 14 Kalendertage, nur ohne Version > 1 und ohne entgegenstehende Änderungen; eigener Serverweg.
- **Pflicht-Mutationen:** Migration ohne Bestätigung; Rückweg nach Version 2.
- **Stand 2026-12-03 (W33, Zweig `w33/p18-11`):** a) bis c) gebaut, dunkel. `server/lib/entwurfsmodell-migration.mjs`,
  Routen in `daten.mjs` nur mit `ENTWURFSMODELL_AN === true`; Rechtematrix, Routeninventar und Routensonde nachgeführt.
  - a) `POST /api/entwurfsmodell-migration` ohne `bestaetigt`: Trockenlauf, lesend, auch vor der Aktivierung (Sperre
    `nicht-aktiv`). Art 3.2 (`planfreigabe`: die freigegebenen Monate, kein Erweitern) oder 3.3 (`ohne-planfreigabe`);
    je Monat Zahl Personen und Person-Tage mit Dienst, ohne Namen. Horizont 3.3 nach ENTWURF-E-3; `bis` erweitert.
    **Fenster:** Die Schichtfolge ist ohne Ende sichtbar. Geprüft werden 13 Monate ab dem laufenden
    (`ENTWURF_MONATE_HOECHSTENS`). Im Fenster erweitert der Server den Horizont selbst bis zum letzten Monat, in dem heute
    jemand einen Dienst sieht. Eine Einteilung jenseits des Fensters oder ein sichtbarer Dienst im ersten Monat danach
    sperrte bis W33 die Bestätigung (`horizont-grenze`, fail-closed).
    **Nachtrag W50 (Betreiberentscheidung 04.12.2026 Nr. 5):** (a) Jenseits des Fensters jetzt ein Hinweis statt einer
    Sperre: `hinweis: { code: "jenseits-fenster", ab, monate }`. Die Bestätigung muss ihn mit `jenseits` (genau die
    gesehenen Monate) quittieren; fehlt die Quittung, kommt 409 `hinweis-unbestaetigt`, weicht sie ab, kommt
    `trockenlauf-geaendert`. Jenseits des Fensters legt die Migration weder Version noch Freigabe noch Mitteilung an.
    Diese Monate sind danach Entwurf und werden nur über den gewöhnlichen, geprüften Veröffentlichungsweg sichtbar. Vor
    dem laufenden Monat ändert sie nichts. Der Vermerk `migration.jenseits` und der Verlauf halten die Quittung. Andere
    Sperren (`nicht-aktiv`, `schon-migriert`) bleiben.
    (b) „Version > 1“ heißt eine weitere Version nach der Migration, so gebaut. Auch eine spätere Veröffentlichung
    jenseits des Fensters schließt den Rückweg (`rueckweg-zu`).
    (c) Nachweis → Aktivierung → Migration, so gebaut (`nicht-aktiv` ohne A-4).
    Tests: `entwuerfe-p18-11m-migration.test.js`, Block „Nr. 5“. Mutation „Quittung entfernt“: 2 Tests rot.
  - b) Mit `bestaetigt: true` und genau den gesehenen `monate` (sonst `trockenlauf-geaendert`): nur im aktivierten Betrieb
    (A-4), Leitung mit Person und zweitem Faktor (Rechte wie A-4), frische Sitzung. Je Monat `migrationVermerken`, keine
    Mitteilung; 3.3 setzt `planFreigabePflicht`; Vermerk `einstellungen.entwurfsmodell.migration` (Serverfeld wie die
    Aktivierung) mit angelegten Versionen und Freigaben, Pflicht-Vorwert und Versionsstand; Verlaufseintrag `migriert`;
    Protokoll `entwurfsmodell-migriert` (Art, Zahl Monate). B-3: die handelnde Leitung muss eine aktive, nicht
    anonymisierte Person sein; eine Inventur personenloser Zugänge (B3-1) gibt es noch nicht.
  - c) `POST /api/entwurfsmodell-migration-rueckweg { bestaetigt: true }`, eigener Weg, frische Sitzung: 14 Kalendertage;
    `rueckweg-zu` bei jeder Version nach der Migration (Version 2, neue Veröffentlichung, auch in einem neuen Monat);
    `aenderung-entgegen` bei Entwurf auf einer migrierten Version, geänderter Pflicht oder angelegter Freigabe. Entfernt
    genau, was die Migration angelegt hat, Pflicht auf den Vorwert; die Aktivierung bleibt. Im Betrieb mit Planfreigabe
    trägt die migrierte Version den Freigabestand (z. B. 3); „Version > 1“ heißt deshalb hier „eine Version nach der
    migrierten“.
  - Tests `pruefungen/entwuerfe-p18-11m-migration.test.js` (fachlich, an der Aktion) und
    `pruefungen/entwuerfe-p18-11m-migration-handler.test.js` (echter Handler, Konstante per `vi.mock` nur in dieser Datei:
    Leitung, Planung, Schichtverantwortung, Beschäftigte, Betriebsrat, Betreiber, ohne zweiten Faktor, fremder Mandant,
    Frische). Kein Lade-Haken in `e2e/`, keine E2E mit Schalter. Keine Oberfläche: Für Migration und Aktivierung gibt es
    unter `design/` keine Referenz.
  - **Pflicht-Mutationen (nicht committet, zurückgesetzt):** „Migration ohne Bestätigung“ (der Trockenlauf schreibt, sobald
    `monate` mitkommen) macht 1 von 23 Tests rot. „Rückweg nach Version 2“ (Prüfung auf eine Version nach der Migration
    entfernt) machte zuerst nur 2 von 21 Tests rot, einen davon nur über die Freigabeprüfung mit falschem Grund.
  - **Nachgeschärft (Koordinator):** Jede Abweisung prüft jetzt den genauen Code und Status. Danach muss der Raum
    byte-gleich sein; verglichen werden alle Dateien des Raums in der Ablage. Im Handler-Test sind Code und Stand je
    Aufruf geprüft. Zwei neue Fälle, in denen nur die Versionsprüfung sperrt: (1) Monat B (2099-09) wird nach der
    Migration neu veröffentlicht, Monat A bleibt unverändert. Erwartet: genau `rueckweg-zu`, Raum byte-gleich, A nicht
    teilweise zurückgenommen. (2) Betrieb mit Planfreigabe, Version 4 nach der migrierten Version 3: ebenso.
    Erneute Mutation: **4 von 23 rot**. Drei davon sind rot, weil der Rückweg dann tatsächlich durchläuft (200 statt
    `rueckweg-zu`): die beiden neuen Fälle und „neue Veröffentlichung“ unter den entgegenstehenden Änderungen. Der
    Fall „Version 2“ ist rot, weil `aenderung-entgegen` statt `rueckweg-zu` kommt. Die Mutation ist zurückgesetzt.
- **Review W10 I-m, Baustein gebaut:** `entwurfsmodell.mjs migrationVermerken(m, ym, { am, von, rolle })` ist der
  Baustein für b).
  - Hat der Monat schon eine Veröffentlichung, bleibt sie unverändert. Sonst entsteht Version 1 `migration` mit
    Verlauf, und die Freigabe wird gespiegelt.
  - Eine Migration kann damit keinen Verlauf erzeugen, der nur aus `migration` besteht. Sonst gälte die nächste
    Veröffentlichung wieder als „erste“ (P18-5 b).
  - Test in `entwuerfe-p18-5c`: Migration über einen veröffentlichten Monat, danach Veröffentlichen; benachrichtigt
    wird nur, wer geändert ist.
- **A-4, gebaut (dunkel):** Aktivierung je Betrieb, `server/lib/entwurfsmodell-aktivierung.mjs`. ENTWURFSMODELL_AN
  bleibt der globale Notaus.
  - `POST /api/mitbestimmungsnachweis` nimmt einen strukturierten Datensatz an:
    - Vertretung (BR, PR, MAV oder keine) und Vereinbarungen (Art, Bezeichnung, Datum, Gegenstand, Fundstelle);
      ohne Vertretung eine Begründung.
    - Den Hinweis, dass der Nachweis keine Rechtsgrundlage ersetzt.
    - Der Verlauf hält je Stand nur einen Hash der Vereinbarungen und wird nie gekürzt.
  - `POST /api/entwurfsmodell-aktivierung` verlangt einen Nachweis im gesehenen Stand und eine dokumentierte
    Rechtsgrundlage; diese steht in jedem Eintrag `aktiviert`. Der Rückweg ist 14 Tage offen und nur ohne Version > 1;
    er hängt im Verlauf nur an.
  - Nur die Leitung mit `zweifaktor: true` und frischer Sitzung.
  - Beide Felder sind Serverfelder (PUT und Sicherung).
  - Test `pruefungen/entwuerfe-p18-14-aktivierung.test.js`.

### P18-12 Intelligence-Anbindung (T5, mit WP-I9 PR-C) — 2–4 PT, außerhalb des WP-23-Budgets

- **Inhalt:** Übernahme und Verbessern schreiben in Monaten mit Version in `entwurfAbweichungen`; Rückgängig-Ziel
  `entwurf`/`bestand`; Basis-Fingerprint um `entwuerfe[ym].entwurf`; `monat-veroeffentlicht` bleibt für jeden Versuch, den
  veröffentlichten Stand zu schreiben.
- **Pflicht-Mutationen:** Intelligence schreibt `abweichungen` in einem Monat mit Version; Rückgängig greift nach Veröffentlichung.
- **Review W10 I-o:** Die Herkunft (`centric-vorschlag`, `centric-verbessern`) setzt der Server, nie der Client. Der
  Entwurfsweg (`POST /api/plan-entwurf`) setzt heute immer `mensch`; P18-12 braucht dafür einen eigenen Serverweg (Übernahme
  oder Verbessern schreibt die Zellen selbst). Ein vom Client mitgeschicktes Herkunftsfeld bleibt wirkungslos (PUT:
  Review W10 L-32; derselbe Wert erneut lässt die Herkunft stehen: L-31).
- **Hängt an:** P18-7. Wegen `PLANER_AN = true` direkt nach P18-7 einplanen, nicht erst nach P18-10.
- **Gebaut (2026-12-03, dunkel):** `server/lib/planer-entwurfsziel.mjs`, eingebunden in `planer-aktion.mjs` und
  `planer-verbessern-aktion.mjs`.
  - Im aktivierten Betrieb (Konstante und Marke) und im Monat mit Version gilt: Vorschlag und Verbessern rechnen auf
    „veröffentlicht ⊕ Entwurf“; der Monat gilt dabei für den Planer als nicht freigegeben. Die Übernahme schreibt nur
    Entwurfszellen und nie `abweichungen`. Änderungseinträge entfallen; Modulprotokoll und Rückgängig-Datensatz bleiben.
  - `basis` ist der veröffentlichte, aufgelöste Wert; die Herkunft setzt der Server (`centric-vorschlag` bzw.
    `centric-verbessern`); `von` ist die aktive Person der Sitzung, `am` die Serveruhr. Ein Herkunftsfeld im Rumpf ergibt 400.
    Nur Tage nach heute. Der Kopf `entwuerfe[ym]` wird nachgeführt (Status `offen`).
  - Bindung an den Entwurf: Vorschlag und Liste halten den Entwurf-Hash. Hat er sich geändert, gilt
    `seit-vorschlag-geaendert` bzw. `veraltet`. **Abweichung:** nicht in `vorschlagBasis` selbst, denn die
    Faden-Projektion (feste Feldliste) kennt `entwuerfe` nicht und der Basisvergleich des Auftrags schlüge fehl.
  - Rückgängig-Datensatz mit `ziel: "entwurf"`, `version` und den Vorzellen (`entwurfVorher`); die Rücknahme stellt eine
    frühere Zelle (etwa `mensch`) unverändert her. Nach einer Veröffentlichung (andere Version), oder bei einem Datensatz
    ohne Ziel im Monat mit Version: `monat-veroeffentlicht` (Hinweis `entwurfsweg`), auch in der Verbessern-Rückliste.
  - Ohne Schalter oder Marke gilt der bisherige Weg samt Sichtbarkeitssperre. KI-Kennzeichnung weiter aus.
  - Test `pruefungen/entwuerfe-p18-12-ki-herkunft.test.js` (Pflicht-Mutationen rot).

### P18-13 E2E isoliert und Mutationslauf (T9) — 2–4 PT, außerhalb des WP-23-Budgets

- Isoliert wie #622: zwei synthetische Betriebe, Rollen Leitung/Planung/SV/BR/Beschäftigte. Abläufe: Wiederöffnen ohne
  Sichtverlust, Konflikt mit Sofortänderung, Offline-Anzeige, axe. Die Konstante wird nur im Testprozess umgestellt, nie in `e2e/` des Bildes.
- Gesamter Mutationslauf aus Vorlage 5.4.
- **Stand W24 (2026-12-03): E2E gebaut, grün 6/6.**
  - Testumgebung (fünfter Testserver aus `e2e/global-setup.mjs`, Muster der Modul-Testumgebung):
    `e2e/entwurf-testumgebung.mjs`, `entwurf-freigabe.mjs`, `entwurf-testfreigabe(-haken).mjs`, `entwurf-vite.config.mjs`, `entwurf-seed.mjs`.
    `ENTWURFSMODELL_AN` wird nur im Testprozess beim Laden auf `true` gesetzt: Lade-Haken am Server, Vite-Plugin im Testbau,
    jeweils genau eine Zeile, fail-closed (Marker, Wegwerfordner, nicht production). Die Quelle bleibt `false` (G3).
    Prüfung ohne Browser: `pruefungen/e2e-entwurf-testumgebung.test.js` (u. a. kein Produktionsweg nennt die Umgebung),
    verdrahtet in `pruefung:e2e-flaechen` (CI-Schritt besteht schon, kein neues `pruefung:*`-Skript).
  - Seed: ein markierter Betrieb mit veröffentlichter Version 1 (2026-11), Zugänge Leitung, Planung, Schichtverantwortung und
    Beschäftigte. Nur erfundene Daten.
  - `e2e/entwurfsmodell-ablauf.spec.mjs` (Projekt 1024x768, seriell):
    1. Planung „Raus“ am 20.11. → Entwurf.
    2. Beschäftigte: Mein Plan (zwei Frühdienste, Version 1), eigene API-Sicht ohne Entwurfsfelder, ICS-Termin bleibt, keine
       Mitteilung. Rechteprobe: Beschäftigte und Schichtverantwortung veröffentlichen mit gültigem Rumpf → 403.
    3. Leitung: Prüfung, „Jetzt veröffentlichen“ → Version 2.
    4. Beschäftigte: „Stand vom … (Version 2)“ bei 1024 und 390 px, ICS ohne Termin, genau eine Mitteilung „Dienstplan geändert“.
    5. Planung ändert den 21.11. nach der Freigabe.
    6. Beschäftigte sehen davon nichts (Oberfläche, API, ICS, keine neue Mitteilung).
    axe (WCAG 2.2 A/AA, serious/critical) auf fünf Flächen `entwurf-*`: 0 Verstöße.
  - **Mutationsprobe** (je Mutation einzeln, danach zurückgesetzt, nichts committet):

    | Mutation | E2E | Einzeltests |
    |---|---|---|
    | M1 `zustellregeln.mjs betrifftEntwurf` → immer false | grün (im Entwurfsmodell entstehen keine Entwurfsmitteilungen) | rot: `mail-push-produktion` (2) |
    | M2a `kalenderfeed.mjs entwurfVerbergen` → false | grün (der Monat hat eine Version, kein Entwurfstag im alten Sinn) | rot: `kalender-feed-live` (10) |
    | M2b Feed liest `entwurfAbweichungen` | **rot** (Test 2: „ICS: Termin am Entwurfstag bleibt“) | alle grün, nur die E2E fängt das |
    | M3 `plan-veroeffentlichen.mjs sitzungDarf` ohne `darfPlanFreigeben` | **rot** (Test 2: Veröffentlichen als Beschäftigte) | rot: `p18-3`, `p18-4`, `p18-routen-sonde` (6) |
    | M4 `sicht.mjs entwurfLesesicht` auch für Beschäftigte | grün: `rechte.mjs bestandFuerAntwort` ruft die Lesesicht nur für die Klärungsrollen auf (zweite Sperre) | rot: `p18-10a-lesesicht`, `p18-6d` (2) |

    Jede Kernprüfung wird von mindestens einem Test erkannt.
  - **Befund F-1 (offen, W3/P18-9):** Liegt beim Entwurfsweg noch ein ungespeicherter lokaler Stand vor, zum Beispiel das
    Schließen der Tour, dann spiegelt `serverstandNachladen` nur lokal (`App.jsx`). Der verzögerte PUT läuft dann mit dem alten
    Stand und erhält 409 `kernBetroffen`; es erscheint „Gleichzeitig bearbeitet“. Im ersten Lauf gemessen; der Seed setzt deshalb
    `tour: { fertig: true }`.
  - **F-1 behoben (W25, 2026-12-03).** Ursache: Der POST des Entwurfswegs schreibt den Kern (`entwuerfe`,
    `entwurfAbweichungen`) und hebt den Stand an. Ein danach gesendeter eigener PUT (ETag von vorher, Kern ebenfalls geändert,
    z. B. `personen[].tour`) trifft im Drei-Wege-Abgleich (`server/lib/bestand.mjs`) auf Kern gegen Kern. Die Entwurfsmarke ist
    nicht beteiligt. Behebung im Client: `src/lib/entwurfsweg.js eigenesSpeichernAbschliessen` (SP.schreibenAbschliessen) vor
    jedem POST in `entwurfSenden`, `zellenSenden` und `entwurfsansicht.js rufen` (Entwurf, Verwerfen, Konflikt lösen, Prüfen,
    Veröffentlichen). Steht danach noch etwas aus (Konflikt mit einer anderen Person, Netz), geht nichts in den Entwurf
    (Meldung). Der Server ist unverändert; echte gleichzeitige Bearbeitung ergibt weiter 409.
    Test: `pruefungen/entwuerfe-p18-13-f1-speicherwarteschlange.test.js` (echter Client gegen echten Handler; vorher 3 von 4 rot).
    Der Seed setzt keine erledigte Tour mehr; die E2E ist ohne den Umweg grün (ohne Behebung rot mit „Gleichzeitig bearbeitet“).
    Sofortweg (Entscheidung Koordinator): `sofortweg.js senden` hat dieselbe Vorstufe (`eigenesSpeichernAbschliessen` steht
    jetzt dort, `entwurfsweg.js` reicht sie weiter); nach „Abwesenheit aufheben“ nur einmal. Test im selben F-1-Testfile
    (`/api/plan-sofort`, vorher 2 von 2 rot; zwei Personen weiter 409 `kernBetroffen`).
    **Bekanntes Restrisiko (nicht behoben, Entscheidung Koordinator):** Entsteht WÄHREND des POST (Entwurf oder Sofortweg) eine
    neue eigene Eingabe, wird die Antwort nur lokal gespiegelt; deren PUT geht mit dem ETag von vor dem POST hinaus und kann
    weiter mit 409 enden.
  - **E2E ergänzt (W25), grün 9/9:** 2b Betriebsrat (Zugang `br1`): API ohne Entwurfsfelder, Entwurf schreiben und Veröffentlichen
    403, Monatsplan ohne Entwurfsleiste, axe `entwurf-betriebsrat`. 4b Offline-Anzeige der Beschäftigten („Keine Verbindung“ mit
    „Veröffentlichter Plan: Stand vom … (Version 2)“), axe `entwurf-offline`. 7 zweiter Betrieb `m-entwurf-2` im selben Raum
    (Planung `pl2`): nur eigene Sicht, eigene Version 1 nach der Freigabe des ersten, Schreibprobe auf Personen des ersten ≠ 200.
    „Konflikt mit einer Sofortänderung“ nur in Einzeltests (Entscheidung Koordinator, keine verstellte Serveruhr in der E2E):
    `entwuerfe-p18-8a-sofort.test.js` „Entwürfe bleiben; dieselbe Zelle im Entwurf wird beim Veröffentlichen zum Konflikt
    (2.5)“ (derselbe Tag) und, neu (W25), „Sofortänderung am Vortag einer Entwurfszelle: kein Konflikt, Veröffentlichen auf der
    neuen Version“ (Folgetag).
  - Der Dateikopf von `src/komponenten/entwurfsansicht.jsx` ist korrigiert („eingehängt“, Zeilenzahl gleich). Kein
    `v4-3b`-Pin erfasst die Datei; alle `v4-3b`-Tests sind grün.
  - **Stand W28 (2026-12-03 spät): E2E abgeschaltet bis zur Betreiberentscheidung.** Die Testumgebung legte in `e2e/` einen
    zweiten Lade-Haken an (`entwurf-testfreigabe.mjs` → `./entwurf-testfreigabe-haken.mjs`). Wächter W-1
    (`pruefungen/intelligence-planer-testumgebung.test.js`, `docs/acc45/wp19-modul-aktivierung.md`) erlaubt genau einen, den der
    Branchenmodule; der Wächter war damit rot. Zurückgenommen: `e2e/entwurf-testfreigabe(-haken).mjs`, `entwurf-vite.config.mjs`,
    `entwurf-testumgebung.mjs`, `entwurf-freigabe.mjs`, der fünfte Testserver in `e2e/global-setup.mjs`, der Kindprozess-Teil von
    `e2e/entwurf-seed.mjs` und `pruefungen/e2e-entwurf-testumgebung.test.js` samt Eintrag in `pruefung:e2e-flaechen`. Die Prüfungen
    ohne Haken (Schalter im Code aus, Seed, axe-Flächen) stehen jetzt in `pruefungen/entwuerfe-p18-13-seed.test.js`.
    `e2e/entwurfsmodell-ablauf.spec.mjs` bleibt im Repository und ist ganz mit `test.skip` übersprungen („wartet auf
    Betreiberentscheidung zur Erweiterung von W-1 (zweiter Lade-Haken für ENTWURFSMODELL_AN); Ergebnis vom 03.12. abends: 9/9 grün,
    axe 0“). Zum Wiedereinschalten: Betreiberentscheidung zu W-1, dann die Testumgebung aus 21359020 zurückholen.
    Unverändert bleiben die F-1-Behebung (`entwurfsweg.js`, `entwurfsansicht.js`, `sofortweg.js`) mit ihren Tests und der
    deterministische Passwort-Test.
  - **Mutationsbefunde ohne E2E:** M1–M4 bleiben wie in der Tabelle oben dokumentiert. M1, M2a, M3 und M4 fangen Einzeltests.
    M2b fing nur die E2E und wäre ohne sie ungedeckt. Neu deshalb `pruefungen/entwuerfe-p18-13-m2b-kalenderfeed.test.js`:
    `feedTermine` auf dem Seed mit Entwurfszellen (je Rolle Beschäftigte, Planung, Leitung, Betriebsrat) und der echte Handler
    `GET /kalender/feed/<geheim>.ics` mit `entwurfAbweichungen` im Bestand liefern den veröffentlichten Stand: Der Dienst am
    Entwurfstag bleibt, die Dienstart des Entwurfs erscheint nicht, und an einem veröffentlicht freien Tag kommt kein Dienst hinzu.
    Mutationsprobe (nicht committet): Liest `kalenderfeed.mjs` die Entwurfszelle vor `dienstAm`, sind 5 von 5 Tests rot. Überlagert
    `funktionen/kalender.mjs` die Entwurfszellen vor `feedTermine`, ist der Handler-Test rot (1 von 5). Zurückgesetzt sind alle grün.
  - **Stand W49 (2026-12-04): E2E wieder aufgenommen nach Betreiberentscheidung 04.12.2026 Nr. 3.**
    - Kein Weg ohne Haken: `ENTWURFSMODELL_AN` ist eine Konstante im Code (Gate G3) und keine Umgebungsvariable. Über die
      Server-Umgebung des Testservers lässt sie sich deshalb nicht setzen. Eine Umgebungsvariable einzuführen hieße, einen
      Einschaltweg im Produktionscode zu schaffen. Das wäre gegen H-33 und Nr. 3.
    - Zurückgeholt ist die Testumgebung aus 21359020/c22ef58c unverändert: Haken, Einstieg, Vite-Testbau, fünfter Testserver,
      Seed-Kindprozess, `pruefungen/e2e-entwurf-testumgebung.test.js` und `pruefung:e2e-flaechen`.
    - W-1: `ERLAUBTE_HAKEN` hat genau diesen einen weiteren Eintrag, mit denselben Text- und Mutationsprüfungen wie der Modul-Haken.
    - Neu G in `e2e-entwurf-testumgebung.test.js`:
      - Bild, `.dockerignore`, `vite.config.js`, Skripte, Workflows und Deploy mit Negativ- und Mutationsnachweis.
      - Keine Aktivierung durch Anfragen: Der Schalter liest keine Umgebung, kein Produktionscode lädt `e2e/`, der Einstieg
        exportiert nichts, der Haken bietet nur `load`.
    - Dockerfile und `.dockerignore` sind unverändert.
    - Lauf: `npx playwright test e2e/entwurfsmodell-ablauf.spec.mjs --trace off` → 9/9 grün (1024x768), die übrigen 63 Projektläufe
      wie vorgesehen übersprungen. Ohne Testumgebung (fremder Container) bleibt die Spec übersprungen (`test.skip(!U, …)`).
    - Warum keine Wegwerfkopie von `server/` mit geänderter Zeile: Sie käme im Server ohne Lade-Haken aus. Sie brächte aber eigene
      Risiken mit:
      - Geänderter Servercode läge als Datei auf der Platte.
      - Die Kopie bräuchte eine Verknüpfung auf `node_modules`.
      - Geprüft würde nicht mehr die Datei aus dem Repository an ihrem Ort.
      - Für den Testbau der Oberfläche bliebe ohnehin ein eigener Austausch nötig, das Vite-Plugin.

      Nr. 3 erlaubt ausdrücklich den eng begrenzten Haken mit Wächtern. Die Kopie wäre daher nicht klar besser, wir haben sie nicht
      gewählt.
    - Review W49:
      - W-1 ist jetzt EINE Regel (`ladewegeFunde`) über alle Ladewege in `e2e/` und `playwright.config.mjs`. Dazu gehören `register(`,
        `module.register`, `registerHooks`, `--loader`, `--experimental-loader`, `--import`, `NODE_OPTIONS`, `execArgv` und
        `register` aus `node:module`. Geprüft wird gegen die Positivlisten `ERLAUBTE_HAKEN` und `ERLAUBTE_VORLAEUFE`.
      - Der Entwurfs-Haken hat ebenfalls eine Regel (`entwurfHakenFunde`) mit exaktem Zielvergleich in `istSchalterModul`.
      - Echte Prüfung und Mutationsproben benutzen dieselbe Funktion. Echte Mutationen vor der Korrektur: Eine Datei in `e2e/`
        mit `registerHooks` (M3) oder mit `--loader` (M4) sowie `endsWith` in `istSchalterModul` waren im alten Wächter grün und
        sind im neuen rot.

### Daneben: B-3 personengebundene Zugänge (WP-18/WP-44) — 4–8 PT

B3-1 Inventur, B3-2 Hinweis und Assistent, B3-3 Selbststart ohne personenlosen Planungscode (entschieden), B3-4 Übergang
60 Tage je Betrieb (entschieden). Muss vor P18-11 b fertig sein.

**Stand 2026-12-03 (W34, Zweig `w34/b3` auf `acc45/steuerung-archiv`):**

| Schritt | Stand | Beleg |
|---|---|---|
| B3-1 Inventur | gebaut, lesend, ohne Schalter (nur Betreiber). `/lage` trägt `zugangsinventur`: Zugangscodes ohne Person je Raum/Betriebskennung und Rolle, offene Erstanmeldecodes getrennt; Demo, gesperrt, abgelaufen, Betreiber, Sicherung nur als Zahl. Keine Codes, Prüfsummen, Namen, Personenkennungen. Kein neuer Weg. | `server/lib/zugangsinventur.mjs`, `pruefungen/b3-1-zugangsinventur.test.js` (Betreiber 200; Leitung, Planung, Beschäftigte, Betriebsrat, fremde Leitung, Code ohne Person 403; ohne Sitzung 401; Konten unverändert) |
| B3-3 Selbststart | gebaut hinter `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN` (Vorgabe aus, RELEASE-SCHALTER `schalter-aus`). An: nur der Leitungscode, an die Leitungsperson gebunden; keine Planungs- oder Zusatzcodes; Antwort `einladen: true` mit Hinweis. Aus: unverändert. Bestehende Codes bleiben gültig. Oberfläche (`src/main.jsx`) noch nicht angepasst: Rollenauswahl bleibt sichtbar, Hinweis wird nicht gezeigt (keine Designreferenz). | `pruefungen/b3-3-selbststart-personengebunden.test.js` |
| B3-2 Hinweis und Assistent | gebaut (W61, Betreiberentscheidung 04.12.2026 11:00 Nr. 4: nach den Mustern der Betriebslage). Leseansicht `GET /api/zugaenge-gemeinsam` (nur Leitung als Person, eigener Betrieb, nur lesend): gemeinsame Codes mit gekürzter Kennung, Rolle, Art, Tag; Übergangstag und „fällig ab“ (Tag 61, Berliner Kalendertag). Karte „Gemeinsame Zugangscodes“ im Personalbereich (Card, CardHead, Kennzahlen, Pill — keine neuen Bausteine), sichtbar nur mit aktivem Übergang (Entwurfsmodell aktiviert, heute dunkel) und mindestens einem gemeinsamen Code. Schritte über die vorhandenen Wege: Person hinzufügen/öffnen, Einladung (WP-18, Code je Person beim Einlösen), Sperren (`/api/zugang-sperren`, nur nach Rückfrage). Keine automatische Sperrung oder Änderung. | `server/lib/b3-assistent.mjs`, `src/ansichten/zugangsuebergang.jsx`, `pruefungen/w61-b3-2-zugangsuebergang.test.js` |
| B3-4 Übergang 60 Tage | gebaut (W57, Entscheidung 04.12. Nr. 6). (a) Eine Sitzung aus einem Platzhaltercode trägt `platzhalter: true` (Anmeldung mit Code); Veröffentlichen, Sofortweg, Entwurf, Planer-Übernahme, Aktivierung und Migration werten sie wie ohne Person (`lib/platzhalter.mjs`). (b) Ab Tag 61 nach `einstellungen.entwurfsmodell.am`: Mitteilung `zugangUebergang` an jede aktive Leitung (nur App, einmal, Aufräumtakt) und `uebergang { tag, faellig }` je Betrieb in der Inventur (`/lage`); kein Entzug, kein neuer Weg (`lib/b3-uebergang.mjs`). Nachtrag (Opus-Nachprüfung W57): Tag = Kalendertag Europe/Berlin; einmalig über die Marke `entwurfsmodell.uebergangGemeldet { am, fuer }`; `quelle` vom Server. E-13-Bestätigung nur personengebunden (Platzhalter/ohne Person 403, keine Eigenbestätigung, keine Aufgabe an Platzhalterpersonen); Korrektur- und Selbstauskunftsentscheidung aus einer Platzhaltersitzung 403 `platzhalter-zugang`. **Offene Entscheidung:** Monatsabschluss aus einer Platzhaltersitzung bleibt erlaubt (Selbststart-Betriebe schließen mit dem Platzhaltercode der Planung ab; eine Sperre änderte ihr Verhalten) und wird nur im Protokoll vermerkt. | `pruefungen/w57-b3-platzhalter.test.js` |

Hinweis: Auf `acc45/steuerung-archiv` bindet der Selbststart schon seit W1-L1 (`a45a5582`) jeden Code an eine
Platzhalterperson („Planung“, „Beschäftigte“ …); auf `main` entsteht der Planungscode noch mit `person: null`. Ein
Platzhaltercode ist technisch personengebunden, aber gemeinsam nutzbar; B3-1 zählt ihn getrennt unter `mitPlatzhalter`.
Merkmal (am Zugang, nicht am Namen): `selbstAngelegt === true` (nur `POST /starten`), Rolle nicht `leitung`, Person
gesetzt (`platzhalterZugang`, `server/lib/zugangsinventur.mjs`). Die Person selbst trägt kein Platzhaltermerkmal.

Ist-Zustand (`pruefungen/b3-platzhalter-p18-wege-ist.test.js`, nur lesend): Veröffentlichen, Sofortweg, Entwurf und
Planer-Übernahme lassen einen Platzhaltercode als personengebunden durch (die Prüfung fragt nur „aktive Person des
Betriebs“); ein Code ohne Person bekommt `benutzerkennung-fehlt`. Für die Migration-Bestätigung gibt es noch keinen Weg.
Umgesetzt in W57 (B3-4) über ein Merkmal an der Sitzung statt an der Person. Damaliger Vorschlag: `selbststartPersonen` setzt `platzhalter: true` an der Person (gelöscht beim Umbenennen
oder bei einer Einladung), und `aktivePerson`/`entwurfVorbereiten`/`imBetrieb` werten eine solche Person als fehlend.

## 3. Reihenfolge und Parallelität

```
P18-1 → P18-2 ─┬→ P18-3 → P18-4 → P18-5 ─┐
               ├→ P18-6                   ├→ P18-8 → P18-9 → P18-10 b ─┐
               ├→ P18-7 ──────────────────┘                            ├→ P18-11 a/b/c → P18-13
               │         └→ P18-12 (mit WP-I9 PR-C)                    │
               └→ P18-10 a                       P18-10 c ─────────────┘
B-3 (parallel ab sofort) ─────────────────────────────────────────────→ vor P18-11 b
```

Kritischer Pfad: P18-1, P18-2, P18-3, P18-4, P18-5, P18-8, P18-9, P18-10 b, P18-11, P18-13.

## 4. Summe

| Teil der Vorlage | Pakete | PT |
|---|---|---|
| T1 | P18-1, P18-2 | 3–4,5 |
| T2 | P18-3, P18-4 | 3–5 |
| T3 | P18-7, P18-8, P18-9 | 4–8 |
| T4 | P18-5 | 2–3 |
| T6 | P18-6 | 2–3 |
| T7 | P18-11 | 3–5 |
| T8 | P18-10 | 4–7 |
| **WP-23 (restPT)** | | **21–35,5** (Vorlage: 21–36) |
| T5, T9 | P18-12, P18-13 | 4–8 |
| B-3 | WP-18/WP-44 | 4–8 |

## 5. Vor dem Einschalten (nicht Teil des Baus)

- H-32 Rechtsprüfung (BetrVG § 87 Abs. 1 Nr. 2 und 6, KI-VO, DSFA) und 8a (Hinweis auf CENTRIC-Mitwirkung).
- Lastgrenzen aus PR #626 (ENTSCHIEDEN Nr. 6) für Abbildgröße und Differenz.
- H-33: Konstante `ENTWURFSMODELL_AN` umstellen und Migration je Betrieb freigeben, mit Trockenlauf, Wiederherstellung und
  Rückwärtskompatibilität je Migration (ENTSCHIEDEN Nr. 2).
