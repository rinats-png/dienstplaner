# RST-5 — Staging-Gate erweitern: Abgleich und verbleibende Lücke (Nachweis)

Stand: 2026-11-25. Prozessstufe L3, SICHERHEIT-QUALITAET. Basis `origin/integration/release-v4` (`a397bb7a`). Nur
synthetische Daten. Keine Änderung an `.github/workflows/*`, kein Gate-Eingriff, `STAGING_GATE_AKTIV` nicht gesetzt,
kein Deployment, kein VPS. Betreiberentscheidung 2026-11-25 (K4 Pfad 0, Staging-Klarstellung): nur temporäre, isolierte
CI-Testumgebung mit synthetischen Daten; Doppelprüfungen mit vorhandener CI nur dokumentiert.

## 1. Abgleich

| Akzeptanz | Bereits belegt durch | Lücke | Ergebnis |
|---|---|---|---|
| Migrationsprobe mit synthetischem 274bfa0-Bestand | GATE-EW3-Patch (S1: Altbestand über die Anwendungsschicht des 274bfa0-Bilds, erster Start des Digest-Bilds, Startprotokoll ohne WARNUNG, Anmeldung aller Codes/Konten); lokal K4-P3 (`werkzeug/synthetischer-altbestand.mjs`) und K4-P4 (`pruefungen/k4-p4-vorwaerts-reparatur.test.js`) | keine | nicht neu gebaut |
| Widerrufbuch-Funktionstest im Gate-Lauf | GATE-EW3: S2/S3 (`widerrufbuch-staging.sh`) und S4–S6 (W1–W11, echtes restic, Digest-Bild); lokal `be1-*`, `be3-widerrufbuch-sicherung` | keine | nicht neu gebaut |
| Bindung an den exakten Digest | GATE-EW3: Bild nur per Digest gezogen, `RepoDigests` und Label `org.opencontainers.image.revision` abgeglichen, B-3 (Schnitt S/Merge M), Nachweis-JSON mit `digest`, `commit`, `laufCommit`, `baum`; `workflow-patch-ew3.test.js` | keine | nicht neu gebaut |
| Rechte-/Mandanten-Proben am Digest | Rechtematrix, Mandanten-Integrität, Leserechte, Mandantentrennung laufen in `pruefung.yml`; Smoke/Geo/Aufräumen und Playwright (axe, 8 Viewports) laufen im Staging-Gate am Digest-Bild | Doppelprüfung mit vorhandener CI | nur dokumentiert (Betreiberweisung), nicht geändert |
| **Betriebskennungen (`m.id` Zeichenkette) am Digest** | `deploy/betriebskennungen-pruefen.mjs` und K4-P3 lokal, jeweils gegen den Quellbaum; im Gate-Lauf **nicht** am Digest-Bild | Gate-Skript rief die Probe nicht auf | **umgesetzt** (Abschnitt 2) |
| Aktivierung `STAGING_GATE_AKTIV` | — | Betreiberhandlung (N-9) | abgegrenzt, nicht gesetzt |
| N-9 Hostverlust | BE-3-Test | keine | belegt |

## 2. Umsetzung (einzige Lücke)

`deploy/sicherung/ci/widerrufbuch-staging.sh` (Aufruf aus dem Workflow ist schon im Patch GATE-EW3 enthalten, daher
**keine Workflow-Änderung und kein neuer Patch-Vorschlag**):

- Neue Funktion `kennungen_pruefen`, aufgerufen nach dem Schreiben des synthetischen 274bfa0-Altbestands und **vor** dem
  ersten Start des Digest-Bilds. Sie kopiert den Bestand in eine Wegwerfkopie und lässt den Code des **Digest-Bilds**
  (`$BILD`, nicht `$ALT_BILD`) `deploy/betriebskennungen-pruefen.mjs` lesend ausführen (`--network none`, `--read-only`,
  `--cap-drop ALL`, Kopie unter `/scratchpad/daten-mig-gate` wegen der Isolationsregel, kein `CENTRIC_BASIS`). Jeder
  Befund bricht das Gate mit `fehl` ab.
- Die Probe ist Teil von S1; es entsteht keine neue Marke, weil der Nachweis (E6) genau S1–S6 verlangt. Die Skripthash
  im Nachweis betrifft nur `widerrufbuch-ende-zu-ende.sh` und bleibt unverändert.

Test: `pruefungen/rst5-staging-probe.test.js` (Verdrahtung, Funktionsprobe auf dem Altbestandsformat des Gates,
Gegenprobe Zahl als Kennung, sieben Mutationen). Rot vor der Änderung: 7 von 10 Tests, grün danach.

## 3. Offene Betreiberpunkte

- Übernahme des GATE-EW3-Patches und Aktivierung (`STAGING_GATE_AKTIV`, N-9) bleiben beim Betreiber; der Docker-Teil
  (S1–S6 inklusive dieser Probe) läuft erst dann erstmals im Runner (WT-1 im TESTPLAN). Lokal ist nur Bash-Syntax und
  die Probe ohne Docker geprüft.
- Bildbau, Digest und VPS: nicht Gegenstand.

## Nachtrag (Review #565)
- Die Datenkopie ist mit `:ro` eingehängt (nur lesend); Test `M-RO`.
- Herkunft des Codes: Das Prüfskript und `migrationsprobe-regeln.mjs` kommen aus dem Checkout (eingehängt, `:ro`); nur die Ablage- und Bestandsschicht (`server/lib/ablage.mjs`, `bestand.mjs`) und node stammen aus dem Digest-Bild (`/app`). "Code des Digest-Bilds" gilt nur dafür.
- Der neue Test ist über das bestehende Skript `pruefung:staging-o2` in der CI verdrahtet.

## Teil 2 (2026-11-27): Migrationsprobe W-1…W-9 am exakten Digest

Basis `origin/integration/release-v4` (`e6064845`, inkl. #592). Nur synthetische Daten; keine Änderung an
`.github/workflows/*`, an `werkzeug/release-pruefung.mjs` oder an `STAGING_GATE_AKTIV`; kein Bild, kein Deployment, kein VPS.

### 2.1 Abgleich neu bewertet (Zeile „Migrationsprobe“ aus Abschnitt 1 war zu weit)

| Akzeptanz | vorhanden | Lücke |
|---|---|---|
| Migrationsprobe W-1…W-9 mit synthetischem 274bfa0-Bestand am Digest | GATE-EW3 S1: Mini-Bestand (1 Betrieb, 2 Konten, 3 Codes) vom 274bfa0-Bild, Start des Digest-Bilds, Bücher, kein `WARNUNG`, Anmeldungen. K4-P4: K4-P3-Bestand mit **Quellstand** (kein Digest), Migrationsprobe Exit 0 | Am Digest liefen **weder** die Migrationsprobe (Lese-/Schreibzyklus je Raum und Betrieb, W-9) **noch** der Abgleich gegen S0, **noch** eine Bewertung je W-1…W-9 (W-1/W-2/W-3/W-6/W-7/W-8 ungeprüft), **noch** der K4-P3-Bestand mit Grenzfällen (Altform `bestand:`, zwei Betriebe, Rechnungen, Altrolle) |
| lokaler Skriptlauf, dieselbe Fixture | K4-P3 erzeugt bestimmt; K4-P4 nutzt eigene Saat | kein Skript „alten Stand erzeugen, Kandidat starten, Regeln prüfen“ mit derselben Fixture wie das Gate |
| Nachweis-JSON mit exaktem Digest | EW3-Nachweis (Digest, Commit, Baum, S1–S6) | kein Feld für die Migrationsprobe |
| Gate grün auf Fixture-Digest im Test | EW3-Test (Nachweisschritt mit Fixture-Digest) | für die Migrationsprobe fehlte er |
| Rechte-/Mandanten-Proben | wie Abschnitt 1 (vorhandene CI; Mandantentrennung zusätzlich je Betrieb in der Migrationsprobe) | keine |

### 2.2 Umsetzung

| Datei | Zweck |
|---|---|
| `deploy/sicherung/ci/migrationsprobe-staging.mjs` | gemeinsamer Kern: `FIXTURE` + `FIXTURE_BAUM`, Regeln W-1…W-9 + Zusatzproben (fixture, start, kennungen, gegenprobe, abgleich), `nachweisBauen` (Gate nur mit `sha256:<64 hex>` ≠ Altbild), Kommandozeile `plan`/`ablage`/`bewerten` |
| `deploy/sicherung/ci/migrationsprobe-staging.sh` | Gate-Lauf (nur Runner): Fixture vom 274bfa0-Bild, Kennungen/S0/Start/Abgleich/Probe mit dem Digest-Bild, Nachweis `migrationsprobe.json` |
| `werkzeug/migrationsprobe-synthetisch.mjs` | derselbe Ablauf lokal ohne Docker (Fixture per `git archive`, Kandidat = Quellstand), Nachweis `art: migrationsprobe-lokal`, `digest: null` |
| `docs/acc45/workflow-patches/rst-5/` | Patch-Vorschlag auf die GATE-EW3-Vollfassung (Schritt + Nachweisfeld) und README |
| `pruefungen/rst5-migrationsprobe.test.js` | Regeln, Nachweis/Digest-Bindung, Gate grün auf Fixture-Digest, Skriptstruktur, Patch (in `pruefung:staging-o2`, läuft in der CI) |
| `pruefungen/rst5-migrationsprobe-lauf.test.js` | lokaler Skriptlauf mit echtem Server (`pruefung:rst5-migrationsprobe`; CI-Schritt als Patch-Vorschlag, bis dahin `vorlaeufig` in `ci-abdeckung-ausnahmen.json`) |

Bewertung je Regel (fail-closed; „nicht bewertbar“ ist nie „bestanden“, Gesamt „bestanden“ nur bei allem bestanden):

| Regel | bestanden, wenn |
|---|---|
| W-1 | `<daten>/.prozess` während des Laufs vorhanden, Start in Ordnung |
| W-2 | `Schreibhalt: Kanal bereit` und `<zustand>/schreibhalt/` vorhanden |
| W-3 | kein Fehler/„nicht prüfen“ und der Startblock lief bis zum Widerrufbuch |
| W-4 / W-5 | Zeile des Buchs im Protokoll, Buchdatei nicht leer, kein `WARNUNG Konto-Widerrufbuch` |
| W-6 | Zustandsverzeichnis nutzbar; **keine** der Serverzeilen `Sicherungsschlüssel: neue Epoche (…)`, `… Ablage passt nicht zur Schlüsselepoche …`, `… frühere Schlüssel widerrufen`, `… Aufräumen nach neuer Epoche misslungen`, `… Schlüsselepoche nicht prüfbar` (Altbestand kennt keine Epoche) |
| W-7 | Löschlauf lief (Vorgabe an) mit `0 Testräume geprüft, 0 gelöscht, 0 Fehler` — die Fixture hat keine Testräume, jede Zahl > 0 ist ein Befund; abgeschaltet ⇒ nicht bewertbar |
| W-8 | Datenschutzlauf im Modus `vorschau` mit 0 Fehlern; `an` ⇒ fehlgeschlagen (V-6) |
| W-9 | Migrationsprobe Exit 0, alle Zyklen gleich, Altform-Raum und zweiter Betrieb geprüft |
| Zusatz | Fixture-Baum = `FIXTURE_BAUM`; Startprotokoll ohne `WARNUNG`; Kennungen 0, Gegenprobe 1; Abgleich gegen S0 Exit 0 ohne abweichend/fehlend |

### 2.3 Belege (lokal, Windows, TZ=UTC, `--maxWorkers=1`)

- Fixture zweimal erzeugt: gleicher Baum `876c77d9…3d1b` (45 Dateien, 160160 Bytes) ⇒ `FIXTURE_BAUM`.
- Lokaler Skriptlauf `node werkzeug/migrationsprobe-synthetisch.mjs`: Exit 0, 14/14 bestanden (W-9: 14/14 Zyklen,
  Abgleich 45 gleich, Löschlauf und Datenschutzlauf `vorschau` je 0 Fehler).
- Tests und Mutationen: siehe PR-Beschreibung (Zahlen dort, nicht doppelt gepflegt).
- Nicht ausgeführt: der Docker-Teil (kein Docker auf diesem Rechner, kein Bild gezogen). Er läuft erstmals im Runner
  nach Übernahme von GATE-EW3 **und** des RST-5-Patches (WT-1).

### 2.4 Offen (Betreiber)

1. GATE-EW3-Patch übernehmen, dann RST-5-Patch (`docs/acc45/workflow-patches/rst-5/README.md`).
2. CI-Schritt `npm run pruefung:rst5-migrationsprobe` in `pruefung.yml` (Patch-Vorschlag im README).
3. Aktivierung `STAGING_GATE_AKTIV` und Lauf am Kandidaten-Digest (N-9); erst damit ist die Migrationsprobe am
   exakten Digest belegt (N-2). Ob E6 in `release-pruefung.mjs` das Feld `migrationsprobe` zusätzlich verlangen soll,
   ist eine eigene SSOT-Entscheidung; bis dahin bindet der Jobstatus (`ergebnis: success` nur mit bestandener Probe).
   **Entschieden 2026-11-27: ja, umgesetzt in Teil 3.**
4. Grenze W-7: Im lokalen Lauf meldet der Löschlauf `0 Testräume geprüft` — die Fixture enthält keine Testräume, W-7
   belegt also „läuft ohne Fehler, hält nichts aus dem Altbestand für einen Testraum und löscht nichts“ (die Regel
   verlangt 0 geprüft und 0 gelöscht, Review #594 B-2), nicht das Löschen selbst (das prüft `pruefung:aufraeumen`).
   Migrationsprobe und Abgleich laufen vor dem Löschlauf (60 s nach dem Start); ein zweiter Abgleich danach würde
   Löschungen nur als `nachStart` zeigen und ist deshalb nicht der Beleg.

### Nachtrag (Review #594)

- B-1: W-6 erkannte nur einen Text, den der Server nie ausgibt (`Schlüsselepoche erneuert` stammt aus
  `werkzeug/ablage-sicherung.mjs`). Jetzt prüft W-6 die echten Zeilen aus `server/lib/schluesselepoche.mjs` und
  `server.mjs`. Alle Erkennungstexte aller Regeln stehen in `SERVERTEXTE` und werden im Test wörtlich gegen ihre
  Quelldatei geprüft (ändert der Server einen Text, wird der Test rot statt die Regel stumm).
- B-2: W-7 verlangt für diese Fixture 0 geprüft und 0 gelöscht.
- B-3: `mkdir -m 700 -p` (shellcheck SC2174) ersetzt durch `mkdir -p` + `chmod 700`. Lokal kein shellcheck verfügbar;
  der Test verbietet das Muster, die CI (`betrieb-sicherung.yml`) prüft mit shellcheck.
- C-1: jeder Docker-Aufruf mit `timeout`, jedes `curl` mit `--max-time` (per Test erzwungen).
- C-2: der Nachweisschritt übernimmt `migrationsprobe` nur, wenn `digest = DIGEST`, `altDigest = ALT_DIGEST` und
  `ergebnis` ein bekannter Wert ist.
- C-3: `CENTRIC_UEBERWACHUNG` steht im Gate und jetzt auch im lokalen Lauf auf Vorgabe (an, ohne Alarmkanal, nur Log),
  wie in Produktion; vorher setzte der lokale Lauf sie auf `aus` (Muster aus K4-P4).

## Teil 3 (2026-11-27): Migrationsnachweis als notwendiger Nachweis im Release-Gate

Auftrag: Betreiberentscheidung 2026-11-27 (SSOT-Auftrag zu 2.4 Punkt 3): „Der Migrationsnachweis muss vor der endgültigen
V4-Freigabe verbindlich an den exakten Kandidaten-Digest gebunden und als notwendiger Nachweis geprüft werden. […] Ein
lokaler oder statischer Docker-Nachweis ersetzt nicht den tatsächlichen erfolgreichen Runner-Lauf.“ Kein neues Paket
(RST-5, Gate-Umfeld REL-1/GATE-EW1). Basis `origin/integration/release-v4` (`2b9ec544`, inkl. #594). Keine Änderung an
`.github/workflows/*`, kein Deployment, kein VPS, keine Freigabe- oder Statusdatei angelegt.

### 3.1 Wo geprüft wird

| Stelle | Regel |
|---|---|
| `werkzeug/release-pruefung.mjs` `migrationsnachweisPruefen` | gültig nur: `art` = `migrationsprobe-staging`; `digest` exakt `sha256:<64 hex>` und = Kandidaten-Digest; `altDigest` exakt `sha256:<64 hex>`, = Bild der Basis 274bfa0 und ≠ `digest`; `bindung` = `digest`; `ergebnis` = `bestanden`; `w` genau W-1…W-9 in Reihenfolge, je bestanden; `zusatz` genau fixture/start/kennungen/gegenprobe/abgleich, je bestanden; `fixture.baum` = `FIXTURE_BAUM`. `art` `migrationsprobe-lokal` ⇒ eigener Grund „ersetzt den Runner-Lauf nie“. Fehlend, kein Objekt, nicht bewertbar ⇒ Grund (fail-closed) |
| G6 E6 (Erstwechsel-Ausnahme) | Pflichtfeld `migrationsprobe` des Staging-Nachweises. Der Nachweis ist per SHA-256 an die Freigabedatei und per E7 an das Artefakt eines erfolgreichen `workflow_dispatch`-Laufs von `staging-gate.yml` gebunden ⇒ nur ein Runner-Lauf kann ihn liefern |
| G5 (Datenmigration) | Basis aus `ohneRevisionslabel` (Erstwechsel von 274bfa0): ohne Staging-Weg der Freigabedatei (`erstwechselAusnahme`) NO-GO „Migrationsnachweis (RST-5) … fehlt“ — auch wenn keine Startschreib-Quelle geändert ist. Mit Ausnahmefeld: Belegzeile, Prüfung in E6. Andere Basis: unverändert |
| `KONFIG_STANDARD.migrationsnachweis` | Spiegel von `deploy/sicherung/ci/migrationsprobe-staging.mjs` (Art, Regeln, Zusatzproben, Fixture-Baum) und `ALT_DIGEST` der Workflow-Vollfassung; tief eingefroren, per Test gebunden |

Wirkung heute: Die GATE-EW3-Fassung allein liefert kein `migrationsprobe` ⇒ E6 NO-GO; erst GATE-EW3 **und** der RST-5-Patch
mit einem erfolgreichen Lauf am Kandidaten-Digest erfüllen E6. Die übrigen Gate-Regeln sind unverändert; bekannte
NO-GO-Ergebnisse (G1–G10) bleiben, G5 trägt bei Basis 274bfa0 ohne Freigabedatei einen Grund mehr.

### 3.2 Tests

- `pruefungen/release-pruefung.test.js`, Block „RST-5 (Betreiberentscheidung 2026-11-27)“: Konfiguration; positiv (G5/G6
  GO, Belegzeile); fehlend/null/kein Objekt/Platzhalter des Workflows; lokal (auch mit eingetragenem Digest); falscher
  Digest, Replay eines älteren Kandidaten, Altbild-Digest, `altDigest` fehlend/fremd/= `digest`; `ergebnis` ≠ bestanden,
  einzelne Regel rot bei Gesamt „bestanden“, Regeln unvollständig/umsortiert/fremd, Zusatzprobe fehlt/rot, Fixture-Baum;
  Digest-Formate (kurz, Großbuchstaben, Zeilenumbruch, Leerzeichen, sha512, Tag, Referenz, 65 Hex, Zahl); G5 mit und
  ohne Ausnahmefeld, andere Basis unverändert. Der gültige Staging-Nachweis der bestehenden GATE-EW1-Tests trägt jetzt
  `migrationsprobe`.
- `pruefungen/rst5-migrationsprobe.test.js` (E): Spiegel der Konstanten; `nachweisBauen` (gate) besteht, lokal/anderer
  Digest/rot/nicht bewertbar nicht; Nachweisschritt der RST-5-Vollfassung wie im Runner erzeugt einen Nachweis, der E6 und
  E7 besteht; ohne Probe-Datei, lokal, Replay oder rot genau ein E6-Grund.
- `pruefungen/workflow-patch-ew3.test.js`: EW3-Fassung allein ⇒ genau der E6-Grund „migrationsprobe fehlt“.
- Zahlen und Mutationen: PR-Beschreibung.

### 3.3 Offen

1. Betreiber: GATE-EW3- und RST-5-Patch übernehmen, `STAGING_GATE_AKTIV`, Lauf am Kandidaten-Digest (unverändert 2.4).
2. Ein regulärer Weg ohne Erstwechsel-Ausnahme (Basis 274bfa0, z. B. nach einem Abbruch A-VOR ohne neue Ausnahme) hat
   heute keinen an einen Runner-Lauf gebundenen Staging-Verweis in der Freigabedatei ⇒ G5 bleibt dort NO-GO (fail-closed).
   Soll dieser Weg möglich werden, braucht es ein Feld mit Lauf/Nachweis/SHA-256 wie `staging` und E7-Prüfung (eigene
   Entscheidung). Gleiches gilt nach einem **Abbruch nach T0 mit Rücksprung auf 274bfa0**: Die Ausnahme ist dann nach
   E15/F10 verbraucht, und der reguläre Weg bleibt durch G5 dauerhaft NO-GO, bis das Werkzeug geändert ist. **Als
   ausdrückliche Betreiberentscheidung vorgemerkt** (Review #598 C-2).
   **Entschieden 2026-11-27 (Betreiber):** ein erneuter kontrollierter Wechsel bleibt grundsätzlich möglich, aber nur
   über den neuen Pfad `wiederholung` (Abschnitt 3.4); die verbrauchte Ausnahme wird nie wiederverwendet; bis dahin NO-GO.
   Präzisiert am selben Tag: neuer Auslieferungsversuch ≠ neue Softwareversion — derselbe Kandidat und Digest sind
   zulässig, wenn die Ursache ohne Änderung behoben ist; neue einmalige Versuchskennung und neue Freigabe sind Pflicht.
3. Kopplung (Review #598 C-1): G5 nimmt den Ausnahmeweg nur an, solange `sicherung.widerrufbuchProbePflicht` true ist
   (nur dann prüft G6 die Ausnahme und damit E6); sonst G5 NO-GO. Per Test abgesichert.

### 3.4 Wiederholung eines abgebrochenen Erstwechsels (Betreiberentscheidung 2026-11-27)

Wortlaut: „Nach einem abgebrochenen Erstwechsel mit Rückkehr auf 274bfa0 muss ein erneuter kontrollierter Wechsel
grundsätzlich möglich bleiben. Keine automatische Wiederverwendung der verbrauchten Erstwechsel-Ausnahme. Ein neuer
Versuch benötigt eine ausdrückliche Betreiberfreigabe und vollständige, aktuelle, an den exakten Kandidaten-Digest
gebundene Nachweise. Bis dahin bleibt NO-GO verbindlich.“

Präzisierung (Betreiber, 2026-11-27): „Unterscheide verbindlich zwischen einem neuen Auslieferungsversuch und einer neuen
Softwareversion. Ein endgültig abgebrochener Auslieferungsversuch darf grundsätzlich mit demselben unveränderlichen
Kandidaten und Image-Digest wiederholt werden, sofern: die Abbruchursache nachweislich behoben wurde; keine Änderung am
Softwarestand erforderlich ist; keine entgegenstehenden Sicherheitsbefunde vorliegen; eine neue, eindeutige
Versuchskennung verwendet wird; eine neue ausdrückliche Betreiberfreigabe vorliegt; sämtliche Nachweise aktuell und an
den exakten Digest gebunden sind; der vorherige Versuch nachvollziehbar abgeschlossen bzw. abgebrochen wurde; keine
verbrauchte Ausnahme oder Freigabe wiederverwendet wird; sämtliche übrigen Gates erfüllt sind. Ein anderer Commit oder
Digest ist zwingend erforderlich, wenn die Abbruchursache eine Änderung am Produkt, am Image oder an
sicherheitsrelevanten Bestandteilen des Kandidaten erfordert. Erzeuge keine künstlichen Commits oder Images
ausschließlich zur Erfüllung einer formalen Unterschiedsanforderung.“

**Release-ID, Versuchskennung und Softwarestand (Zusammenspiel):** Die Release-ID des Erstwechsels bleibt laut Runbook
`v4-r1`; nur sie trägt die einmalige Erstwechsel-Ausnahme (E1), die nach einem Start bzw. Abbruch verbraucht ist
(E15/F10). Freigabedatei, Nachweis-Ablage und Abbruch-/Nachhol-Spuren sind im Werkzeug je Release-ID abgelegt; deshalb
bekommt jeder weitere Auslieferungsversuch eine **eigene Release-ID** für seine Freigabedatei (z. B. `v4-r1w2`) — das ist
eine Ablage-Kennung, keine neue Softwareversion. Die **Versuchskennung** (`versuch`) vergibt der Betreiber eigens; sie
ist nicht aus Release-ID, Commit oder Digest abgeleitet und in allen Freigabedateien (HEAD und Geschichte) einmalig.
Der **Softwarestand** ist allein durch Kandidat und Digest bestimmt: Er darf gleich bleiben, wenn die Ursache ohne
Änderung behoben ist (`ursache.aenderung` „keine“), und muss sich ändern, wenn die Ursache eine Änderung an Produkt,
Image oder Sicherheitsteilen verlangt („produkt“, „image“, „sicherheit“).

Umsetzung (`werkzeug/release-pruefung.mjs`, kleinste fail-closed Variante): neues optionales Feld der Freigabedatei
`docs/acc45/releases/<neue-id>.freigabe.json`. Nur das Format ist festgelegt; es wird nichts vorausgefüllt und nichts
aus anderen Angaben abgeleitet:

```json
"wiederholung": {
  "versuch":    "<eigens vergebene Versuchskennung, einmalig, nicht aus Release-ID/Commit/Digest abgeleitet>",
  "ursache":    { "aenderung": "keine|produkt|image|sicherheit", "behebung": "docs/<…>.md (Beleg der Ursachenbehebung in HEAD)" },
  "vorversuch": { "releaseId": "<id des Vorversuchs>", "kandidatCommit": "<40 Hex>", "digest": "sha256:<64 hex>",
                  "abbruchNachweis": "docs/acc45/releases/<id des Vorversuchs>/abbruch-<…>.json" },
  "freigabe":   { "freigegebenDurch": "<Betreiber>", "datum": "JJJJ-MM-TT", "quittung": "<fester Wortlaut, KONFIG wiederholung.quittungVorlage>" },
  "staging":    { "lauf": "<run_id>-<run_attempt>", "nachweis": "docs/acc45/releases/<neue-id>/nachweise/<datei>.json", "sha256": "<64 hex>" }
}
```

Das Schema ist streng (genau diese Schlüssel, Typen, Formate); ein Fehler macht die Freigabedatei ungültig (G10 NO-GO, G5
NO-GO). G5 prüft dann WH0–WH8 (jede Verletzung ein Grund „Wiederholung (RST-5): WH<n>: …“):

| Regel | verlangt |
|---|---|
| WH0 | Feld gültig (auch beim direkten Aufruf; ein ungültiges Feld wirft nie, sondern ergibt einen Grund) |
| WH1 | Basis aus `ohneRevisionslabel` (274bfa0); **keine** `erstwechselAusnahme` zugleich — die verbrauchte Ausnahme wird nie wiederverwendet, ihr Verbrauch (E15/F10) bleibt bestehen |
| WH2 | eigene Release-ID (Ablage) ≠ Vorversuch; Versuchskennung ≠ Release-IDs und ohne Commit-/Digest-Präfix; Beleg der Ursachenbehebung in HEAD; bei `aenderung` „keine“ sind gleicher Kandidat **und** gleicher Digest zulässig (kein künstlicher Unterschied verlangt; nur Commit oder nur Digest verschieden ist widersprüchlich); bei „produkt“/„image“/„sicherheit“ sind anderer Commit **und** anderer Digest zwingend; Vorversuch-Digest ≠ Basisbild |
| WH3 | Abbruchbeleg des Vorversuchs in HEAD unter `docs/acc45/releases/<id>/abbruch-*.json`; JSON mit `id` aus der Abbruchtabelle A.8, `releaseId`/`kandidat`/`digest` = Vorversuch, `zeit` nicht in der Zukunft (Format wie `abbruch-A-VOR.json`) |
| WH4 | ausdrückliche Betreiberfreigabe: `quittung` im festen Wortlaut (bindet Versuchskennung, Release-ID, Kandidat, Digest, Basis, Vorversuch, Abbruchbeleg, Ursachenbeleg und Art der Änderung und bestätigt „keine entgegenstehenden Sicherheitsbefunde“), `datum` nicht vor dem Abbruch und nicht in der Zukunft, keine Platzhalter |
| WH5 | Staging-Nachweis am exakten Digest dieses Versuchs wie E6 (Bytes per SHA-256, `ergebnis` success, `commit`/`baum`/`lauf`/`laufCommit`, S1–S6, Skript-SHA-256, ≤ 7 Tage) **und** nach dem Abbruch erstellt; Migrationsnachweis (`migrationsprobe`) Pflicht wie in 3.1 |
| WH6 | Lauf-API und Artefakt-Bytes wie E7 (`staging-gate.yml`, `workflow_dispatch`, `completed/success`, `head_sha` = Kandidat oder Schnitt); Lauf **nach dem Abbruch gestartet** (`run_started_at`) — auch bei gleichem Digest kein Replay des Vorversuch-Laufs |
| WH7 | dieser Versuch ist noch nicht genutzt (Gegenstück zu E15): keine Datei unter `<neue-id>/nachhol/` oder `<neue-id>/abbruch-*.json` in HEAD oder seiner Geschichte und keine frühere Fassung der Freigabedatei mit Ausnahme. Spuren des **Vorversuchs** sind erwartet (in dessen Ablage), der **aktuelle** Versuch darf keine eigenen haben. Die Versuchskennung steht in keiner anderen Freigabedatei (HEAD oder Geschichte). Ein weiterer Versuch braucht eine eigene Release-ID, eine neue Versuchskennung und eine neue Freigabe (Review #600 B-2) |
| WH8 | Vier-Augen wie E14: Rulesets mit Code-Owner-Review, CODEOWNERS allein beim Inhaber, PR der Freigabedatei nach `main` mit Code-Owner-Freigabe des Inhabers (≠ Autor, auf dem letzten Kopf); eine Quittung des Maschinenkontos genügt nicht (Review #600 C-1) |

**Wirkung auf andere Gates (präzise):** G6 verlangt auf diesem Weg die reguläre, aktuelle Widerrufbuch-Probe (keine
Ausnahme). Der **Folge-Release-Rückhalt** (GATE-EW2, G6) für den Release mit Erstwechsel-Ausnahme (`v4-r1`) gilt nur dann
als erledigt, wenn die aktuelle Freigabe eine in G5 vollständig gültige Wiederholung (WH0–WH8) trägt **und** entweder
`vorversuch.releaseId` = dieser Release ist oder dieser Release einen gültigen Abbruchbeleg in HEAD hat (Kette, z. B.
v4-r1 → v4-r2 → v4-r3). Eine fehlende oder unlesbare Freigabedatei des Vorversuchs und „Spuren nicht prüfbar“ bleiben
NO-GO. Ohne gültiges Feld bleibt der Rückhalt wie bisher (NACHHOL-GO verlangt; nach einem Abbruch NO-GO). Alle übrigen
Gates (G1–G4, G7–G10) sind unverändert. Ohne vollständiges Feld bleibt G5 NO-GO. Es gibt keinen CLI-Schalter, keine
Konfigurationsoption und keine Statusdatei für diesen Weg; Workflow unverändert (der Lauf ist derselbe Staging-Gate-Lauf
wie in 3.1, am Digest dieses Versuchs). Vier-Augen (WH8) und die reguläre Widerrufbuch-Probe (G6) gelten unverändert.

Tests: `pruefungen/release-pruefung.test.js`, Block „RST-5 Wiederholung“ (positiv Ende zu Ende: alle Gates GO inkl. G6 mit
regulärer Probe und ersetztem Rückhalt, Schnitt-Lauf; G1–G4/G7–G10 gleich zu „ohne Feld“; Rückhalt-Negativfälle; WH7 Kopf/
Geschichte/beides/frühere Ausnahme; WH8 wie E14; WH0; kein/leeres/falsches Feld, automatische Ableitung, Freigabe fehlt/leer/anderer Wortlaut/vor
dem Abbruch/Zukunft/Platzhalter, gleicher Digest/Kandidat/Release-ID, Abbruchbeleg in allen Fehlformen, Replay des
Vorversuchs (Digest, Migrationsnachweis, Erstellzeit, Lauf, Bytes), Frist abgelaufen, Ausnahme und Wiederholung zugleich,
andere Basis, G6 regulär; Versuchsmodell: gleicher Kandidat/Digest mit „keine“ + neue Kennung + frische Nachweise ⇒ GO,
alte Nachweise/alter Lauf bei gleichem Digest, „produkt“/„image“/„sicherheit“ mit gleichem Digest, Kennung doppelt
(HEAD/Geschichte), abgeleitet, ungültig ⇒ NO-GO). Zahlen und Mutationen: PR-Beschreibung.

**Offene Grenzen und Betreiberhinweise (Delta-Review #600):**

- C-a (Betreiberhinweis, nicht gebaut): WH8 verlangt die Vier-Augen-Freigabe nur für den PR der Freigabedatei, nicht für
  die PRs, die die Gate-Logik selbst einführen (#598, #600). Diese PRs sollen per Code-Owner-Review des Betreibers
  gemergt werden (Gate-Logik-PRs nie ohne Vier-Augen).
- C-b (offene Grenze): WH3 bindet den Abbruchbeleg an Vorversuch, Abbruchtabelle und Zeit, aber nicht an die
  Freigabeliste. Eine Pflicht „Vorversuch-Kandidat als `gesperrt` mit A-Grund“ widerspräche dem Versuchsmodell: Bei
  gleichem Kandidaten und Digest muss dieselbe Zeile für den neuen Versuch wieder `aktiv` sein (G4). Den tatsächlichen
  Rücksprung belegt der Abbruchbeleg selbst (Runbook); eine Bindung an die Geschichte der Freigabeliste wäre eine eigene
  Entscheidung.
- C-c (umgesetzt): Der Abbruchbeleg für die Rückhalt-Kette (`abbruchBelegt`) muss neben `id` und `releaseId` auch
  `kandidat` und `digest` der Freigabedatei dieses Release und eine lesbare `zeit`, die nicht in der Zukunft liegt, tragen;
  das Dateimuster ist verankert (`abbruch-*.json`).
- C-1 (umgesetzt, Delta-Review #600): Versuchskennungen nur in Kleinschreibung (Schema); Eindeutigkeits-, Ableitungs- und
  Release-ID-Vergleiche zusätzlich kleingeschrieben — eine nur in der Schreibweise verschiedene Kennung ist keine neue.
- C-2 (offene Grenze): `ursache.behebung` wird nur auf Existenz in HEAD geprüft (Pfad unter `docs/`), nicht inhaltlich;
  die inhaltliche Bewertung der Ursachenbehebung trägt der Betreiber mit seiner Quittung (WH4) und dem Vier-Augen-Review (WH8).
- C-3 (umgesetzt): `ursache.aenderung` „keine“ trotz anderem Commit **und** anderem Digest ist kein NO-GO (keine
  künstliche Pflicht), erscheint aber als Hinweis in `manuelleBestaetigungen` und in der Belegzeile von G5
  („Deklaration … — Betreiber prüft“). Nur Commit oder nur Digest verschieden bleibt NO-GO (WH2).

## Unabhängige Paketprüfung 2026-11-29 (Ergebnis: Status bleibt REVIEW)

Prüfer: Sonnet, nicht Autor, auf `integration/release-v4` `f6b12686`. Läufe einzeln (TZ=UTC, `--maxWorkers=1`):
`rst5-staging-probe` 11/11, `rst5-migrationsprobe` 82/82, `rst5-migrationsprobe-lauf` 1/1, `workflow-patch-ew3` 36/36.

| Kriterium | Ergebnis | Beleg |
|---|---|---|
| Migrationsprobe W-1…W-9, Fixture, Nachweis mit exaktem Digest, Gate grün auf Fixture-Digest im Test, lokaler Skriptlauf mit derselben Fixture | als Code und Test erfüllt | `deploy/sicherung/ci/migrationsprobe-staging.mjs/.sh`, `werkzeug/migrationsprobe-synthetisch.mjs`, `rst5-migrationsprobe`, `rst5-migrationsprobe-lauf` |
| Betriebskennungen am Digest | als Code und Test erfüllt | `widerrufbuch-staging.sh` (`kennungen_pruefen`), `rst5-staging-probe` |
| Release-Gate verlangt Migrationsnachweis am Kandidaten-Digest, fail-closed; Wiederholung WH0–WH8 | erfüllt | `werkzeug/release-pruefung.mjs` (`migrationsnachweisPruefen`), Block „RST-5“ in `release-pruefung.test.js` |
| Gate nur im Runner, keine Rechte außer contents/packages: read, `STAGING_GATE_AKTIV` nicht gesetzt | **offen** | `.github/workflows/staging-gate.yml` auf `f6b12686` enthält weder den GATE-EW3-Patch noch den RST-5-Schritt (kein Treffer für „migrationsprobe“); der Patch liegt nur als Vorschlag in `docs/acc45/workflow-patches/rst-5/` |
| Rechte-/Mandanten-Proben, Widerrufbuch-Funktionstest im Gate-Lauf | offen (Docker-Teil nie im Runner gelaufen) | Abschnitt 2.3: „Nicht ausgeführt: der Docker-Teil“; WT-1 im TESTPLAN |
| Review | offen | `reviewt` ist `false`; Reviews zu #565/#594/#598/#600 sind in den Nachträgen genannt, aber in keinem `REVIEW-NACHWEIS-*.md` eingetragen |

Ergebnis: Code und Gate-Logik erfüllt, die Gate-Verdrahtung nicht. Der Status wird **nicht** angehoben. Rest: (1) Betreiber: Workflow-Patch
GATE-EW3 und RST-5 als eigener PR mit Sicherheitsreview übernehmen (Betreiberhandlung, etwa 1 h plus Review); (2) Lauf von `staging-gate.yml`
am Kandidaten-Digest nach `STAGING_GATE_AKTIV` (Betreiberhandlung, abhängig vom Runner); (3) Review-Nachweis für #565/#594/#598/#600 in
`REVIEW-NACHWEIS-*.md` nachtragen (Doku, unter 1 h, nur mit den Rohberichten des Koordinators).
