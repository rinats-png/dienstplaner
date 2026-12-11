# Release-Prozess (REL-1, Stand 2026-11-30)

Diese Richtlinie legt fest, wie ein Stand von `integration/release-v4` in die Produktion kommt. Sie wiederholt
vorhandene Dokumente nicht, sie verweist darauf. Lückenanalyse: [RELEASE-LUECKENANALYSE-2026-11-20.md](RELEASE-LUECKENANALYSE-2026-11-20.md).

Zielablauf (Betreiberauftrag 2026-11-20): Entwicklung → Review → vollständige CI → Integration → Release-Prüfung →
Deployment → Live-Abnahme.

Diese Richtlinie genehmigt kein Deployment. Sie ändert keinen Workflow.

**Berichtigung 2026-11-27 (RST-1, nur Text, keine Gate-Regel geändert).** Berichtigt sind: (1) §2 „Es gibt keinen Teil-Release“ und die
Kadenz „höchstens ein Release je Woche (Vorschlag)“, jetzt die vom Betreiber am 2026-11-24 beauftragte Kadenz, mit getrennten Altersbegriffen
(Kandidat, Bildabfrage, Nachweise) und Wechselregel; (2) §3 Rolle Claude: „Kandidat nach `main`“ ohne Merge-Freigabe (der Rest der Zeile war schon durch #529 berichtigt: der Betreiber löst
den Bildbau aus); (3) §4: der seit #598 notwendige Migrationsnachweis am Digest; (4) neuer §9: die tägliche Release-Manager-Routine als
Beschreibung. Das Titeldatum ist auf 2026-11-27 aktualisiert (der Struktur-Test bindet nur noch das Datumsformat); die ältere Fassung stammt vom 2026-11-20, der Stand einzelner Abschnitte steht jeweils im Text.

**Ergänzung 2026-11-29 (Testrelease, nur Text, keine Gate-Regel geändert).** Neuer §11 und eine Zeile der Kadenz-Tabelle in §2 für den
synthetischen Live-Testbetrieb (Betreiberentscheidung 2026-11-29); Titeldatum 2026-11-29.

**Ergänzung 2026-11-30 (Release Manager, Modell B; nur Text, keine Gate-Regel geändert).** Ziel-Zustand ab R2 in §3 und §7 beschrieben;
er ist **noch nicht wirksam**, die heute gültigen Regeln in §3 und §7 bleiben unverändert stehen. Anhang A verweist auf den
vorbereiteten Workflow-Patch [`workflow-patches/rel-2/`](workflow-patches/rel-2/README.md). Titeldatum 2026-11-30.

## 1. Begriffe

| Begriff | Bedeutung |
|---|---|
| Release-Paket | Menge der PRs zwischen dem vorigen Release (Zeile `aktiv` in `deploy/FREIGEGEBENE-IMAGES.md`) und dem Kandidaten |
| Kandidat | ein Commit auf `main`, mit genau einem Bild in GHCR (Digest) |
| Release-ID | kurzer Name, z. B. `v4-r1`; Muster `[a-z0-9][a-z0-9._-]{2,63}` |
| Freigabedatei | `docs/acc45/releases/<id>.freigabe.json`, vom Betreiber commitet (Abschnitt 5) |
| Gate | eine maschinelle Prüfung von `werkzeug/release-pruefung.mjs` (G1 bis G10) |
| S (Schnitt-Commit) | Kopf von `release/rc-<id>`, einmal gepusht, danach unveränderlich; dort läuft die PR-CI. In der Freigabedatei `schnittCommit` (GATE-EW1) |
| M (Release-Commit) | Merge-Commit des Release-PR auf `main` mit den Eltern (alter `main`-Kopf, S) und Baum(M) = Baum(S). M ist der **Kandidat**: Bild, Label, Listenzeile, `kandidatCommit`, `--kandidat` |
| T0 | erster tatsächlicher Start eines Containers aus dem V4-Bild auf dem Produktionsbestand (Startzeile im `betrieb-protokoll.log`, UTC) |

## 2. Gruppierung: was in ein Release-Paket darf

Ein PR kommt nur in ein Paket, wenn alle Punkte gelten:

1. Er ist in `integration/release-v4` gemergt, mit dokumentiertem unabhängigem Review (G2).
2. Er bringt **keine** Datenmigration mit, **oder** die Migration hat eine Betreiberfreigabe (G5).
3. Er schaltet **keinen** neuen Schalter ein. Neue Funktionen kommen mit Schalter `AUS` (G3). Unfertige Funktionen
   stehen in [RELEASE-UNFERTIG.json](RELEASE-UNFERTIG.json).
4. Sein SSOT-Paket ist nicht P0/P1 im Status REVIEW, BLOCKED, IN_PROGRESS oder READY (G8), oder der Betreiber
   akzeptiert das ausdrücklich in der Freigabedatei.
5. Alle Gates sind grün auf genau dem Kopf-SHA des Kandidaten.

Passt ein PR nicht, bleibt der ganze Kandidat NO-GO. Dann gilt: PR zurücknehmen (Revert-PR) **oder** auf das nächste
Paket warten.

**Teil-Umfang (berichtigt 2026-11-27).** Vorher stand hier „Es gibt keinen Teil-Release“. Das war zu pauschal und widersprach dem
Betreiberauftrag vom 2026-11-24 (Teil-Umfang durch Schalter, wo fachlich und technisch geeignet). Es gilt:

- Der Schnitt S ist unveränderlich (§1); einzelne Commits aus einem Kandidaten **wegzulassen** gibt es nicht (Baum(M) = Baum(S)).
- Teil-Umfang entsteht über Nr. 3 (neue Funktion mit Schalter `AUS`, Standard bei unfertigem Umfang) und die einzeln begründeten Annahmen
  nach Nr. 4. Ein Schalter ersetzt nie Sicherheit, Berechtigung oder Migration: Startschreibvorgänge W-1 bis W-9 laufen unabhängig von
  Schaltern (G5).
- Ein Release **ohne** V4-Migration (Korrektur auf dem produktiven Bild `274bfa0`) ist im heutigen Prozess nicht möglich: `deploy.yml`
  liefert nur von `main` (`deploy.yml:203`), G10 verlangt den Kandidaten als Vorfahr von `main`-HEAD, und jeder Release außer `v4-r1`
  ist in G6 NO-GO, solange `v4-r1.freigabe.json` nicht in HEAD liegt (§8). Eine Hotfix-Regel gibt es nicht; sie wäre eine
  Betreiberentscheidung mit eigener Gate-Konfiguration und ist hier **nicht** beschlossen.

**Kadenz (berichtigt 2026-11-27; Betreiberauftrag „Paralleler Entwicklungs- und Release-Betrieb“, 2026-11-24).** Vorher stand hier als
Vorschlag „höchstens ein Release je Woche“; das widersprach der beauftragten Spanne. Zielkadenz (Takt der Prüfung, keine Pflicht zum Release):

| Stufe | Kadenz | Bedingung |
|---|---|---|
| Integration | fortlaufend | nach Review und voller CI, wie bisher |
| Staging | alle 12 bis 24 h | nur bei freigabefähigen Änderungen seit dem letzten Staging-Stand. **Heute nicht wirksam:** das Runner-Staging (`staging-gate.yml`) ist ausgeschaltet, solange der Betreiber `STAGING_GATE_AKTIV` nicht setzt (§7); bis dahin gibt es keinen Staging-Takt |
| Produktion | 3 bis 7 Tage | nur wenn G1 bis G10 auf dem Kandidaten GO sind. Mindestabstand 72 h zwischen zwei Releases bleibt (Beobachtungsphase Phase 6, 24 h, und eine Sicherungsrunde) |
| Sicherheitskorrektur | beschleunigt | darf den Abstand unterschreiten; die Gates gelten trotzdem alle |
| Testrelease (synthetischer Live-Testbetrieb, §11) | gebündelt, nach Bedarf | alle Gates G1 bis G10 GO wie bei Produktion; der 72-h-Abstand gilt hier nicht (Betreiberentscheidung 2026-11-29), auch nicht für die Fehlerkorrekturen dazu; die Fristen aus Gates und Runbook bleiben (§11) |

Keine künstlichen Releases ohne Mehrwert: Sind seit dem Stand `aktiv` keine freigabefähigen Änderungen hinzugekommen, entfällt der Schnitt.
Die Website ist ein eigenes Release-Produkt mit eigenem Zyklus (Betreiber 2026-11-24, Option A); diese Richtlinie regelt nur die App.

**Alter von Kandidat und Nachweisen; Wechselregel (neu 2026-11-27; Betreiberentscheidung 2026-11-27, Prozessregel).** Vier Altersbegriffe sind
getrennt zu halten:

| Was | Frist | Quelle |
|---|---|---|
| Release-Kandidat (unveränderlicher Schnitt S, Bild, Digest) | **keine automatische Frist.** Ein Kandidat verfällt nicht nach sieben Tagen | Betreiberentscheidung 2026-11-27 |
| Bildabfrage (`--bild-info`, §4) | höchstens 7 Tage | `bildInfoMaxTage: 7` in `werkzeug/release-pruefung.mjs` (G4) |
| Staging-Nachweis (E6, §8) | höchstens 7 Tage | `stagingMaxTage: 7` in `werkzeug/release-pruefung.mjs` |
| weitere zeitgebundene Sicherheits- und Freigabenachweise | je Nachweis die Frist im Werkzeug (Sicherung höchstens 26 h, Restore-Probe und Widerrufbuch-Probe höchstens 35 Tage, G6) | `sicherung` in `werkzeug/release-pruefung.mjs` |

- **Abgelaufene Nachweise werden erneuert**, der Kandidat bleibt dabei unverändert. Ein unverändertes, weiterhin geeignetes Bild darf mit
  aktualisierten Nachweisen erneut bewertet werden (Phase 0 bis 2b, §4).
- **Ein neuer Kandidat ist nur bei konkreten Gründen nötig:** fachlich (freigabefähige Änderungen im Delta, die ausgeliefert werden sollen),
  technisch (Änderung an Produkt, Bild oder Sicherheitsteilen; roter Lauf auf S, dessen Ursache nur eine Codeänderung behebt, §6 G1),
  sicherheitsrelevant (Befund im Kandidaten) oder betrieblich (Basis oder Vorgabe des Betreibers hat sich geändert). Alter allein ist kein Grund.
- Ein Kandidat wird **nie still geändert** (kein Nachbessern am bestehenden Schnitt, kein Austausch des Bilds unter derselben Listenzeile). Ein
  Wechsel ist nur mit **neuem Schnitt S, neuem Digest, neuer Listenzeile, neuer Freigabedatei** und einer ausdrücklichen Mitteilung an den Betreiber
  zulässig. Welche **Release-ID** dabei gilt, steht nicht hier, sondern in den Regeln zum Erstwechsel:
  - **Erstwechsel vor T0:** Die Release-ID bleibt `v4-r1` (Betreiberentscheidung F3; Konfiguration `releaseIds: ["v4-r1"]` in
    `werkzeug/release-pruefung.mjs`; [RUNBOOK-ERSTWECHSEL-V4R1.md](RUNBOOK-ERSTWECHSEL-V4R1.md) Abschnitt „Abbruch vor dem Start aus Codeursache“:
    der alte Kandidat wird in der Freigabeliste `gesperrt`, die Ausnahme ist nicht verbraucht). Eine andere ID hätte keine Ausnahme der
    Widerrufbuch-Probe (G6, §8) und wäre dauerhaft NO-GO, solange `v4-r1.freigabe.json` nicht in HEAD liegt.
  - **Nach verbrauchter Ausnahme** (erster tatsächlicher V4-Start, F10): ein weiterer Versuch gilt nur über den Wiederholungspfad
    (Freigabedatei-Feld `wiederholung`, G5 WH0 bis WH8, G6-Rückhalt; eingeführt mit PR #600, Merge-Stand: siehe Git-Historie). Ohne diesen Pfad
    im Werkzeug bleibt der Fall NO-GO. Die verbrauchte Ausnahme wird nie wiederverwendet.
  - **Abgebrochener Auslieferungsversuch (Versuchsmodell, Betreiberentscheidung 2026-11-27):** Ein neuer Auslieferungsversuch ist keine neue
    Softwareversion. Der Versuch darf mit **demselben Kandidaten und Digest** wiederholt werden: neue Versuchskennung, neue ausdrückliche
    Betreiberfreigabe, Beleg der Ursachenbehebung und aktuelle, an den Digest gebundene Nachweise aus einem neuen Lauf. Ein anderer Commit oder
    Digest ist nur bei einer Änderung an Produkt, Bild oder Sicherheitsteilen nötig; keine künstlichen Commits oder Bilder. Freigabedatei und
    Ablage des Versuchs haben eine eigene Ablage-Kennung (z. B. `v4-r1w2`); der Erstwechsel selbst bleibt `v4-r1`. Im Gate eingeführt mit
    PR #600 (Merge-Stand: siehe Git-Historie); Einzelheiten [RST-5-nachweis.md](RST-5-nachweis.md) 3.4.
  - **Folge-Releases** nach einem abgeschlossenen `v4-r1`: neue Release-ID wie in §1 und §8.
  - Neustart mit **demselben Digest** nach A-START/A-ABN (Umgebungsursache) ist kein Kandidatenwechsel (§8).
  `werkzeug/release-kandidat.mjs` bricht bei einem vorhandenen Zweig auf anderem Commit oder einer vergebenen Release-ID ab
  ([RST-2-nachweis.md](RST-2-nachweis.md) §1); das ist eine Werkzeug-Grenze, keine Aussage über die Wahl der ID. Das passt zu G1 bei rotem Lauf (§6):
  neue SHA, kein Neustart.

## 3. Rollen

| Rolle | Aufgabe |
|---|---|
| Claude (Entwicklung, Integration) | PRs, Reviews, Integration, Kandidat nach `main` (B-9, **nur nach ausdrücklicher Merge-Freigabe des Betreibers**, §7), Kandidaten-Unterlagen (RST-2, Ausführungsmodus mit PR #601 gemergt, c9a1f8d1: Trockenlauf Standard, nur lesend; `--anlegen` nur lokaler Zweig; `--ausfuehren` mit Push und Entwurfs-PR nur auf ausdrücklichen Auftrag des Betreibers; Push und PR können reguläre CI-Workflows auslösen; kein Veröffentlichen eines Bilds), Bildbau **vorbereiten** (Befehl und Unterlagen liefern, nicht auslösen), Release-Prüfung, Listen-PR, Berichte |
| Unabhängiger Prüfer (Agent F oder zweites Modell) | Review je PR, Beleg in `REVIEW-NACHWEIS*.md` oder PR-Text |
| Betreiber | Freigabedatei commiten; Migration freigeben; Sicherung und Restore-Probe; **löst aus**: `workflow_dispatch` von „Auslieferung“ mit Umgebung `produktion` (ab dem zweiten Wechsel) oder `deploy.sh` von Hand (erster Wechsel, O-2 a); Live-Abnahme; Entscheidung bei Rückweg |

Nur der Betreiber löst ein Deployment aus. Claude startet nie einen Deploy-Workflow.

Bildbau und Auslieferung liegen im selben Workflow „Auslieferung“ (`deploy.yml`). Deshalb löst auch den Bildbau nur der Betreiber aus. Claude bereitet vor (Kandidat, Prüfungen, fertige Befehlszeile, Unterlagen) und prüft nach dem Lauf Digest, Commit, Label und Provenienz. Quelle: [BETREIBER-ANLEITUNG-ERSTRELEASE.md](BETREIBER-ANLEITUNG-ERSTRELEASE.md) (Zeilen „Nur Betreiber“ und Schritt 8), [STAGING-PLAN-V4.md](STAGING-PLAN-V4.md) (V-2) und die Betreiberanweisung „Bildbau/Deploy startet nie Claude“. Das gilt **heute**. Der Betreiber hat am 2026-11-24 (P2-47, Antwort B) einen Ziel-Zustand genehmigt, in dem das Maschinenkonto den Bildbau in geschützten Workflows selbst auslöst; er ist **noch nicht wirksam** und gilt erst nach technischer Einrichtung und Prüfung (§7). Produktionsdeployments bleiben unter Betreiberkontrolle. Diese Zeile gleicht nur einen Widerspruch in der Rollentabelle an die strengere, gültige Regel an; sie ändert keine Regel.

**Ziel-Zustand Release Manager (Modell B, Grundsatzentscheidung des Betreibers 2026-11-30; noch nicht wirksam).** Ab R2, nicht für
`v4-r1`. Bis alle Bedingungen unten belegt sind, gilt die Tabelle oben unverändert. Die Einzelfragen der Entscheidungsvorlage
(E-1 bis E-10 des Release-Manager-Plans vom 2026-11-30) sind hier nicht als entschieden dargestellt; die Verschärfung von G10 (E-8)
ist ausdrücklich offen.

| Rolle (Modell B) | Aufgabe |
|---|---|
| Release Manager (Claude als `centric-dev-bot`, Skill `.claude/skills/centric-release-manager/SKILL.md`) | Schnitt, Vorprüfung, Bericht; Merge des rc-PR **nach** dem Approve des Betreibers am exakten Kopf (Kopf-Pin); Bildbau aus `main`; Staging-Gate am Digest; ein Freigabe-PR (Liste, Freigabedatei-Entwurf, Nachweis-Platzhalter) und dessen Merge **nach** dem Approve des Betreibers; Auslieferungs**antrag** (`deploy.yml`, erst trocken); Außen-Smoke und Live-QA. Nie: eigene Freigabe, Admin-Override, Änderung an Rulesets, Secrets, Umgebungen, Berechtigungen oder Workflows, Datenoperationen außerhalb von `deploy.sh` |
| Betreiber | Sitzung A: Approve des rc-PR (Inhalt). Sitzung B: Statusdateien von Server/Sicherung, Annahme-Gründe G8/G9, Approve des Freigabe-PR (Digest, Annahmen, Rückweg), Server-Freigabeliste ersetzen, Freigabe der Umgebung `produktion` (Zeitpunkt). Dazu: Migrationsfreigabe (G5), jede Datenoperation, Rückweg-Entscheidung, Workflow-Patches, Rulesets, Secrets, Kosten |

Wirksam erst, wenn belegt: (a) Workflow-Patch REL-2 auf `main` (Job `bild` nur aus `main`, Job `release-gate` mit Endprüfung im
Runner und Digest-Abgleich mit der Freigabedatei; [`workflow-patches/rel-2/`](workflow-patches/rel-2/README.md)); (b) Repository-Variable
`STAGING_GATE_AKTIV` dauerhaft `true`; (c) die Einzelentscheidungen zu Modell B; (d) Wirkungstests T-1 bis T-6 des Plans protokolliert;
(e) `node werkzeug/branchschutz-pruefen.mjs --soll` mit Exit 0. Der Skill ist **keine Sicherung**: Die Bindung von Freigabe an Kandidat,
Inhalt und Digest setzen Ruleset, `CODEOWNERS`, Umgebung `produktion`, `release-gate` und Forced Command durch, nicht die
Agentenanweisungen.

## 4. Ablauf

Die Release-Prüfung läuft **zweimal**: als Vorprüfung vor Phase 1 (G4, G6, G7, G10 sind dann noch offen, Feld
`vorpruefungOk`) und als Endprüfung nach Phase 2 (alle Gates, Exit 0). `--basis` ist Pflicht: der Commit des
vorigen Releases. Online prüft das Werkzeug vor jedem Netzaufruf: Basis ist echter Vorfahr des Kandidaten, nicht gleich, Bereich nicht leer, Commit einer Zeile `aktiv` oder `vorherig` der Freigabeliste (eine Zeile `gesperrt` ist nie Basis); sonst Exit 2. Gemeint ist die Zeile `aktiv` vor dem Listen-PR; nach dem Listen-PR steht sie als `vorherig`. Folge für Option b (Produktionsweg §3.3a, altes Bild sofort `gesperrt`): Die Endprüfung muss laufen, solange die alte Zeile noch `vorherig` ist; die Sperre folgt in einem eigenen Listen-PR nach dem Wechsel. Zusätzlich bindet der Betreiber die Basis in der Freigabedatei (`basisCommit`); ohne diese Bindung ist G10 NO-GO. Das Werkzeug leitet die Basis bewusst nicht aus der Liste ab,
weil die Zeile des Kandidaten sie nach dem Listen-PR überdeckt und ein gesperrtes Altbild keine Basis sein darf.

**Unterlagen vorbereiten (RST-2, optional, nur lesend):** `node werkzeug/release-kandidat.mjs --kandidat <schnitt-commit> --basis <voriger-release-commit> --release-id <id> [--ausgabe <verz außerhalb des Repos>]` erzeugt Vorlage der Freigabedatei (mit `vorlagenHashes`), G2-Kandidatenliste, G8/G9-Vorschau, Pfadklassen und Übergabe; es erklärt nie „bereit“ (`freigabeBereit` ist immer `false`) und ersetzt keine Prüfung. `--anlegen` legt nur einen lokalen Zweig `release/rc-<id>` an; Push und Entwurfs-PR führt nur der ausdrücklich aktivierte Zusatz `--ausfuehren` aus (feste Allowlist, nur dieser Zweig, nur Entwurf mit Basis `main`, nie Merge, kein ausdrücklicher Workflow-Start; Push und PR können reguläre CI-Workflows auslösen, ein Release-Image veröffentlicht nur der Betreiber-Workflow `deploy.yml` per `workflow_dispatch`; nur auf ausdrücklichen Betreiberauftrag einsetzen). Nachweis: [RST-2-nachweis.md](RST-2-nachweis.md).

**Trockenlauf-Stand 2026-11-29 (nur Zahlen; Schnitt `e01629d6`, Basis `274bfa0b`, Release-ID `v4-r1`, Ausgabe außerhalb des Repos, nichts im Repository geändert):** Exit 0, Status `unterlagen-erzeugt`, `freigabeBereit` false, keine nicht bewertbaren Gründe, keine Warnungen. 2801 Commits seit der Basis, 1892 geänderte Dateien (server 217, app 295, deploy-Vorlagen 69, Paketkette 2, Workflows 11, Prüfungen 685, Werkzeug 66, Docs 323, Website 17, Sonstiges 207). G2-Kandidatenliste: 562 PRs, 101 Commits ohne PR-Betreff (Belege prüft online nur `release-pruefung`). G8-Vorschau: 16 Blocker (ohne Betreiber-Annahmen); G9-Vorschau: 11 Blocker. G5: zehn betroffene Startschreibvorgänge (STARTBLOCK, W-1 bis W-9). Vorlagen gegenüber der Basis: 3 geändert (`.env.example`, `deploy/compose.yml`, `Dockerfile`), 6 neu (Sicherung und `deploy/staging-o2/`), je mit SHA-256 in der Vorlage der Freigabedatei. `statuswechsel`: nicht bewertbar („SSOT der Basis fehlt oder ist unlesbar“, in der Basis `274bfa0b` ist die SSOT-Datei nicht vorhanden; erwartete Grenze bei einer Basis vor der Paketverwaltung). G1, G3, G4, G6, G7, G10 sind im Trockenlauf prinzipiell „nicht bewertet“ (online bzw. Betreibernachweise). Der Lauf ersetzt keine Gate-Prüfung; der Stand ist nur ein Zahlenbild und veraltet mit jedem Merge in `integration/release-v4`.

**Vorprüfung: Werkzeug aus dem Kandidaten-Commit starten**, z. B. `git worktree add <Pfad> <kandidat>` und dort
`node werkzeug/release-pruefung.mjs …`. Dann passen die Pflicht-Checks in G1 zum Workflow des Kandidaten. Für
Kandidaten vor #514 (Job `pruefen`, z. B. 517993ca) gilt zusätzlich die Übergangsregel in G1 (Abschnitt 6).

**Endprüfung: nicht im Kandidaten-Worktree, sondern auf `main`-HEAD.** Das Werkzeug liest Freigabeliste
(`deploy/FREIGEGEBENE-IMAGES.md`), Abnahmebericht und Freigabedatei aus HEAD (`werkzeug/release-pruefung.mjs`, Kopfkommentar
Z. 20 bis 23); G10 verlangt Stand HEAD = Kandidat plus nur Listen- und Freigabepfade (Z. 54 bis 55, Z. 184 `erlaubtNachKandidat`,
Z. 1200 bis 1206). In einem Worktree auf dem Kandidaten fehlen Liste und Freigabedatei: G4 und G10 wären NO-GO. Weil G10
nach dem Kandidaten nur `docs/acc45/releases/` und `deploy/FREIGEGEBENE-IMAGES.md` zulässt, entspricht das Werkzeug auf
`main`-HEAD dem Werkzeug des Kandidaten: G10 erzwingt es.

| Phase | Was | Wer | Beleg | Verweis |
|---|---|---|---|---|
| 0 Vorprüfung | `node werkzeug/release-pruefung.mjs --kandidat <bild-commit> --basis <voriger-release-commit> --digest <sha256:…> --release-id <id> --bild-info <datei>`; erwartet: `vorpruefungOk: true` (G1, G2, G3, G5, G8, G9 GO) | Claude, Betreiber liest | JSON im Release-PR | Abschnitt 6 |
| 1 Sicherung und Restore-Probe | Sicherung außer Haus jünger als 26 h; Restore-Probe und Widerrufbuch-Probe jünger als 35 Tage; vor dem ersten Wechsel zusätzlich Probe K0–K11; die drei Statusdateien unter `docs/acc45/releases/<id>/nachweise/` ablegen (ohne Personendaten) | Betreiber | `letzte-erfolgreiche.json`, `probe-status.json`, `widerrufbuch-probe-status.json` (G6) | [BETRIEB-SICHERUNG.md](../BETRIEB-SICHERUNG.md), [PRODUKTIONSWEG](PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md) §4 |
| 2 Bild-Digest, Liste, Freigabe | Bild aus `main` (schon vor Phase 0 gebaut); Listen-PR (Kandidat `aktiv`, voriges Bild `vorherig` oder `gesperrt`); Freigabedatei. Danach ändert HEAD seit dem Kandidaten nur diese Pfade | Claude: Listen-PR; Betreiber: Merge und Freigabedatei | G4, G7, G10 | [FREIGEGEBENE-IMAGES.md](../../deploy/FREIGEGEBENE-IMAGES.md), Produktionsweg §3.3a, §3.7 |
| 2b Endprüfung | derselbe Aufruf mit `--nachweise docs/acc45/releases/<id>/nachweise`; **Exit 0** Pflicht (online, echte Uhr) | Claude, Betreiber | JSON im Release-PR | Abschnitt 6 |
| 3 Deploy-Skript | erst `--trocken`, dann echt; Fehlerstrategie aus der Freigabedatei (`r0` oder `ruecksprung`; erste Auslieferung von `274bfa0`: nur `r0`, G7) | Betreiber | `betrieb-protokoll.log` | [BEREITSTELLUNG.md](../../BEREITSTELLUNG.md) Schritt 3, `deploy/deploy.sh` |
| 4 Smoke | automatisch in `deploy.sh` (healthy, `deploy-smoke.mjs`, Log, Manifestabgleich); danach derselbe Smoke von außen über die Domain (`CENTRIC_SMOKE_BASIS=https://<domain> node deploy/deploy-smoke.mjs`, RST-7) | `deploy.sh`, Betreiber | Ausgabe `SMOKE OK` (außen mit Stufe von `/gesund`) | `deploy/deploy-smoke.mjs` |
| 5 Live-Abnahme | Go-Kriterien G-a bis G-f innerhalb 60 min | Betreiber | Vermerk mit Uhrzeit | Produktionsweg §3.6 Phase 2 |
| 6 Beobachtung und Rückweg | 24 h Beobachtung (`/gesund`, Alarm; Außenabruf wiederholt mit `CENTRIC_SMOKE_PROTOKOLL=<datei>`, eine JSON-Zeile je Lauf, [RST-7-nachweis](RST-7-nachweis.md)); Rückweg nach Entscheidungsbaum: R0, Vorwärts-Reparatur, Datenrücksprung nur bei Datenschaden | Betreiber | Protokoll, ggf. Listenzeile `gesperrt` | Produktionsweg §3.4–3.6 |

Bricht eine Phase ab, beginnt der Ablauf wieder bei Phase 0; abgelaufene Nachweise und Bildangaben werden erneuert. Ein neuer Kandidat ist nur bei den konkreten Gründen aus §2 nötig (neuer Schnitt und Digest; die Release-ID richtet sich nach §2 Wechselregel, für den Erstwechsel bleibt sie `v4-r1`); ein unverändertes, weiterhin geeignetes Bild wird mit aktualisierten Nachweisen erneut bewertet.

**Pflichtnachweis Migration (ergänzt 2026-11-27, seit #598; Betreiberentscheidung 2026-11-27).** Beim Erstwechsel von `274bfa0` ist der
Migrationsnachweis am **exakten Kandidaten-Digest** notwendig: das Feld `migrationsprobe` im Staging-Nachweis eines **erfolgreichen
Runner-Laufs** von `staging-gate.yml` (E6, über E7 an den Lauf gebunden). Fehlt er, ist G5 NO-GO und E6 in G6 nicht erfüllt. Ein lokaler oder
statischer Nachweis ersetzt den Runner-Lauf nicht. Das Gate ist schon so umgesetzt; hier steht nur, was die Phasen 1 bis 2b dafür vorlegen
müssen. Einzelheiten: [RST-5-nachweis.md](RST-5-nachweis.md) Teil 3 und Freigabe-Checkliste F-4a im [Produktionsweg](PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md).

**Bildangaben (`--bild-info`):** eine JSON-Datei `{ "abgefragtAm": "<ISO-Zeit>", "quelle": "docker buildx imagetools inspect …", "roh": <Ausgabe von --format '{{json .}}'> }`.
Die Abfrage darf höchstens 7 Tage alt sein; Digest, Label und Provenienz darin müssen zum Kandidaten passen.

## 5. Freigabedatei

Pfad: `docs/acc45/releases/<id>.freigabe.json`. Der Betreiber commitet sie selbst. Das Werkzeug prüft Struktur,
Vorhandensein, unveränderten Commit-Stand und Übereinstimmung; es prüft **nicht**, wer sie commitet hat. Diese Lücke
schließt nur der Branch-Schutz: `docs/acc45/releases/` und `deploy/FREIGEGEBENE-IMAGES.md` sollten über
`CODEOWNERS` (Inhaber) und Pflicht-Review auf `main` geschützt sein ([BETREIBER-BRANCHSCHUTZ.md](BETREIBER-BRANCHSCHUTZ.md)).
Eine Datei mit falscher Struktur gilt für alle Gates als nicht vorhanden.

**Ziel nach Einrichtung (F9, Vier-Augen):** Das Maschinenkonto legt den Entwurf der Freigabedatei als PR an; die Freigabe ist das Code-Owner-Review des Betreibers (nicht Autor) auf dem letzten Kopf des PR. Für die Erstwechsel-Ausnahme prüft G6 das maschinell (E14). Felder für den Erstwechsel: `schnittCommit` und `erstwechselAusnahme.widerrufbuchProbe` (streng: keine fehlenden, keine unbekannten Schlüssel); für ein Folge-Release nach verspätetem Nachweis `nachholAbweichung: { releaseId, grund }` (W-REPO).

**Vorlagenbindung (tragende Sperre, G3).** Die ausgelieferten Vorlagen (alle Dateien der Art `Dockerfile*`,
`compose*.yml`/`docker-compose*.yml`, `*.env*`/`.env.example`, `env.*`, `*env*.beispiel` im Wurzelverzeichnis und
unter `deploy/`) stehen als feste Liste im Werkzeug (`gebundeneVorlagen`). Ihr SHA-256 über Mode und rohe Bytes im Kandidaten-Commit
(`sha256("100644\0" + Inhalt)`) steht in `vorlagenHashes` der Freigabedatei. Nur reguläre Dateien 100644/100755 sind
zulässig; jeder Symlink 120000 und jedes Submodul 160000 im Wurzelverzeichnis und unter `deploy/`, auch ein
Verzeichnis-Symlink, ist NO-GO. Ebenso NO-GO ist jeder Pfad dort mit einem Steuer- oder Formatzeichen wie `\n`, `\r`,
`\t`, NUL, C1 (U+0080–U+009F), U+2028/U+2029 oder Richtungsumkehr (Unicode Cc, Cf, Zl, Zp), ob Vorlage oder nicht
(N1, Delta-Check #427, Review #437); je Pfad eine Meldung. Pfade werden mit `ls-tree -z` gelesen. Die gesamte Ausgabe
des Werkzeugs (JSON, Kurzfassung, stderr) trägt solche Zeichen nur als Escape, nie roh. Weicht ein Hash ab, fehlt ein Eintrag, steht ein Eintrag zu viel oder
gibt es eine nicht gelistete Datei dieser Art, ist G3 NO-GO. Die Hashes liefert
`node werkzeug/release-pruefung.mjs --vorlagen-hashes --kandidat <commit> --basis <voriger-release-commit>` — nur so
(online, aus den Git-Objekten) gelten sie; mit `--basis` zeigt die Ausgabe je Vorlage `geändert`/`unverändert`/`neu`,
damit der Betreiber sieht, was er quittiert; eine Vorlage, die nur in der Basis steht, erscheint als `entfernt`. `--offline` liest die Arbeitskopie; unter Windows mit `core.autocrlf`
stehen dort CRLF-Zeilenenden, deren Hashes online nie passen (fail-closed). **Regel:** Eine geänderte Vorlage oder eine
neue Vorlagenform wird durch neue Freigabe der Hashes zugelassen (Betreiber, nach Review des Commits; G2), nicht durch
Erweitern des Scanners. Der Grammatik-Scanner bleibt die zweite Schicht gegen versehentliche Aktivierung. In der
Vorprüfung (Phase 0) zählt die Bindung noch nicht (`vorpruefungOk`), in der Endprüfung schon.

Grenzen, die das Werkzeug nicht schließt (bewusst dokumentiert):

- **Selbstbeleg im Kandidaten:** `REVIEW-NACHWEIS*.md` und die SSOT-Stufe „reviewt“ liest das Werkzeug aus dem
  Kandidaten. Wer den Kandidaten schreibt, kann diese Belege mitschreiben. Sie sind Selbstauskunft der Orchestrierung;
  nur ein GitHub-Review eines anderen Kontos ist ein fremder Beleg. Abhilfe: Branch-Schutz mit Pflicht-Review.
- **`freigegebeneSchalter` bindet nur den Namen**, nicht den Wert: Ein freigegebener Schalter darf in jeder
  Vorlage jeden aktiven Wert haben.
- **Rebase-Merges auf `integration/*`:** `GET commits/{sha}/pulls` nennt für Commits außerhalb des Standardzweigs
  nur offene PRs. Rebase-gemergte Commits auf `integration/*` erscheinen deshalb als „ohne PR“ (fail-closed);
  Merge-Commits und Squash-Commits sind über `pulls/{n}` bestätigt.
- **`akzeptierteCommits`** verlangt den vollen Commit (40 Zeichen); Präfixe gelten nicht.
- **Betreiberentscheidungen zu bekannten Restrisiken** (nicht gebaut, bewusst offen):
  - R2: `RUN`-Anweisungen im Dockerfile sind frei. Was dort zur Bauzeit geschieht, sichern nur das Review (G2) und die
    Hash-Neufreigabe der Vorlagen. Option: G4 liest zusätzlich `config.Env` aus `docker buildx imagetools inspect` und
    prüft die tatsächlich gesetzten Umgebungsvariablen des Bilds gegen dieselben Regeln. Dazu gehört die Klasse der
    Lader-Variablen (`LD_PRELOAD`, `LD_LIBRARY_PATH` u. a.), die wie `NODE_OPTIONS` fremden Code laden können.
  - R3: `deploy/*.sh`, Workflows, `.dockerignore` und `.gitattributes` (kann Zeilenenden und Filter beim Auschecken
    ändern) sind weder gebunden noch gescannt.
  - R4: Die echte `.env` auf dem VPS liegt außerhalb des Repositorys; das Werkzeug sieht sie nicht (Schlüsselnamen
    nach V-6 wären ein möglicher Zusatz).
  - R5: Review-Belege im Kandidaten sind Selbstauskunft; ohne Branch-Schutz und CODEOWNERS kann sie jeder Schreibende
    ändern.
- **`--bild-info` ist eine lokale, unsignierte Datei.** Das Werkzeug prüft Digest, Label, Provenienz und Abfragezeit
  darin, aber nicht, ob die Datei wirklich aus der Registry stammt. Wer sie erzeugt, kann sie fälschen. Abhilfe in
  REL-2: Abfrage im Gate-Job selbst (`docker buildx imagetools inspect`, Anhang A.2), nicht als hochgeladene Datei.

```json
{
  "schema": 1,
  "releaseId": "v4-r1",
  "kandidatCommit": "<40 hex>",
  "digest": "sha256:<64 hex>",
  "umgebung": "produktion",
  "freigegebenDurch": "<Name>",
  "datum": "JJJJ-MM-TT",
  "basisCommit": "<40 hex, Commit des vorigen Releases>",
  "vorlagenHashes": { ".env.example": "<sha256>", "Dockerfile": "<sha256>", "deploy/compose.yml": "<sha256>", "…": "…" },
  "rueckweg": { "strategie": "r0", "entscheidungO1": "a", "entscheidungO2": "a" },
  "migration": { "freigegeben": true, "basisCommit": "<40 hex>", "abgedeckt": ["W-4", "W-5", "STARTBLOCK"], "bericht": "<Pfad zum Probebericht>" },
  "reviewBestaetigt": [412],
  "akzeptiertePakete": [{ "id": "WP-16", "grund": "<Begründung>" }],
  "akzeptierteBefunde": [{ "id": "V4-2b", "grund": "<Begründung>" }],
  "akzeptierteCommits": [{ "sha": "<7–40 hex>", "grund": "<Begründung, z. B. Review in #N>" }],
  "freigegebeneSchalter": [{ "name": "CENTRIC_ERSTLEITUNG_STRENG", "grund": "<Bestandsanalyse, Datum>" }]
}
```

- `rueckweg`: `strategie` ist Pflicht. Ohne zulässige Zeile `vorherig` sind O-1 und O-2 Pflicht (Produktionsweg §6).
  Eine Zeile `vorherig` auf einem Bild ohne Revisionslabel (`274bfa0`) ist kein zulässiges Ziel. Ist die Basis ein
  solches Bild (erste Auslieferung), ist nur `strategie: "r0"` GO (G7, OF-13).
- `migration`: nur nötig, wenn G5 betroffene Startschreibvorgänge meldet. `abgedeckt` nennt alle gemeldeten Einträge.
- `reviewBestaetigt`: PRs, die G2 als „manuelle Bestätigung“ meldet.
- `akzeptiertePakete`, `akzeptierteBefunde`, `akzeptierteCommits`, `freigegebeneSchalter`: nur mit Grund; jeder Eintrag einzeln.

## 6. Gates (Kurzfassung)

Einzelheiten und Konfiguration: Kopf von `werkzeug/release-pruefung.mjs`, Ausgabe `--konfig-zeigen`.

| Gate | GO, wenn |
|---|---|
| G1 | alle Pflicht-Check-Runs auf dem Kandidaten-SHA abgeschlossen und `success`; abgefragt mit `filter=all`, jeder Lauf zählt (ein roter Lauf bleibt rot); Läufe ohne `head_sha` sind NO-GO; eigene Gate-Jobs zählen nicht. **Übergangsregel (#514):** Die Prüfung gilt in GENAU einer von zwei vollständigen Formen: Form NEU `pruefen-a`, `pruefen-b`, `pruefen-c` oder Form ALT `pruefen` (Kandidaten vor #514); die übrigen Pflicht-Checks gelten in beiden Formen. Ist ein Teil der Form NEU vorhanden, muss Form NEU vollständig sein (keine Mischform). Jeder Lauf eines Namens beider Formen muss `success` sein. Fehlt beides, nennt NO-GO beide Formen. Rückbau der Form ALT nach Release v4-r1, sobald kein Kandidat mehr den alten Workflow hat (`uebergangPruefen` in `werkzeug/release-pruefung.mjs`) |
| G2 | jeder PR im Paket hat einen Review-Beleg: GitHub-Review eines anderen Kontos mit Rolle OWNER/MEMBER/COLLABORATOR auf dem aktuellen PR-Kopf, ohne spätere Änderungsforderung; oder in `REVIEW-NACHWEIS*.md` (nur Tabellen mit Kopfzeile `PR … Urteil`, `\|` ist ein Strich im Zelltext) ein Urteil in echter Positivform (`[N Runden] [MIT AUFLAGEN, …] MERGEBAR`, `MIT AUFLAGEN → erledigt` — `erledigt` nur direkt nach einer Auflage, `…; Delta MERGE-OK`; jedes andere Wort = kein Beleg); oder SSOT-Stufe reviewt; oder bestätigt. Jeder Commit gehört zu einem von GitHub bestätigten PR (gemergt, `merge_commit_sha`, Commits des PR; der Betreff allein belegt nichts), sonst `akzeptierteCommits`; leerer Bereich ist nie GO |
| G3 | jeder `CENTRIC_`-Name im Server-Code des Kandidaten und in den Vorlagen ist in [RELEASE-SCHALTER.json](RELEASE-SCHALTER.json) klassifiziert. Die Vorlagen (`.env.example`, `deploy/compose.yml`, `Dockerfile`, Staging) liest das Werkzeug nach einer festen Allowlist-Grammatik (env: `NAME=wert`; compose: `NAME: skalar`, `- NAME=wert`, einzeilige Flow-Abbildung/-Liste; Dockerfile: `ENV`/`ARG NAME=wert`). Jede Zeile mit einem überwachten Namen (`CENTRIC_*`, `NODE_ENV`, Variablen unfertiger Funktionen), die keiner dieser Formen entspricht, ist NO-GO; ebenso `env_file` außer `.env`, `extends`, `include`. Jeder Fund zählt einzeln (ein späterer Aus-Wert hebt einen aktiven nicht auf). Kommentarzeilen werden vor jedem Verbinden entfernt; Zeilenfortsetzung `\` gibt es nur im Dockerfile. `\` und `$` sind nur in benannten Formen erlaubt (compose: `image: …@${NAME:?…}`, `NAME: ${NAME:?…}`; Dockerfile: `ENV NAME=$NAME` oder `ENV NAME=${NAME}`, jeweils gleicher, nicht überwachter Name; env: keine); jede andere Zeile mit `\` oder `$` ist NO-GO. Dockerfile: nur die Parser-Direktive `# syntax=docker/dockerfile:1` in Zeile 1, Fortsetzung ohne Leerzeichen wie Docker, nur bekannte Anweisungen, `CMD` nur `["node", "server.mjs"]`; compose: kein `!` außerhalb von Anführungszeichen, kein `command`/`entrypoint`; env: kein `COMPOSE_*`. Dazu die Vorlagenbindung per SHA-256 (§5). Jede von Compose geladene Datei (`deploy/**/compose*.yml`, `compose.override.yml` u. a.) muss eine geprüfte Vorlage sein. Kein Schalter und keine unfertige Funktion aktiv (Vergleich trim/klein, `${X:-w}`/`${X:+w}` mit Vorgabewert); freigabepflichtige Schalter nur mit `freigegebeneSchalter`; `NODE_ENV` nur `production`, in `deploy/compose.yml` und `Dockerfile` Pflicht |
| G4 | Digest vollständig; Bildangaben aktuell; Label und Provenienz = Kandidat; Freigabeliste gültig, Zeile `aktiv` mit Kandidaten-Commit |
| G5 | keine Startschreib-Quelle (W-1…W-9, `server.mjs`) geändert oder neu, oder Betreiberfreigabe deckt alle ab |
| G6 | Sicherung (mit `snapshot_id`), Restore-Probe, Widerrufbuch-Probe (mit `art`, `ergebnis: ok`) aktuell. Einzige Ausnahme für die Widerrufbuch-Probe: Erstwechsel `v4-r1` vor T0 mit den Bedingungen E1–E15 (§8, [Runbook](RUNBOOK-ERSTWECHSEL-V4R1.md)); jeder Folge-Release nur nach `NACHHOL-GO` für v4-r1 |
| G7 | Rückweg dokumentiert: `rueckweg.strategie` ist `r0` oder `ruecksprung`. `ruecksprung` nur mit zulässiger Zeile `vorherig` (nicht gesperrt, nicht der Kandidat) und bekannter Basis (`--basis` oder `basisCommit`). `ruecksprung` ist NO-GO, wenn die Basis oder die Zeile `vorherig` ein Bild ohne Revisionslabel ist (Konfiguration `ohneRevisionslabel`, heute `274bfa0`): Der Forced Command lässt `--ohne-label` nicht zu, und das neue Bild schreibt beim ersten Start in `data/` (OF-13, Produktionsweg §3.3). Für die erste Auslieferung von `274bfa0` ist damit nur `r0` GO, und nur mit O-1 und O-2; eine Zeile `vorherig` auf `274bfa0` ersetzt sie nicht |
| G8 | kein unfertiges P0/P1-Paket im Paket (außer akzeptiert; unfertig ist jeder Status außer `DONE`/`INTEGRATED`/`VERIFIED`, auch `CI_FAILED`, unbekannt oder fehlend — dieselbe Liste wie G9; eine `prio` außer genau `P0`–`P3`, auch fehlend, blockiert wie P0/P1; das `pr` eines solchen Pakets muss eine Liste aus `#123` sein, sonst NO-GO; dasselbe Schema erzwingt `node werkzeug/acc45-backlog.mjs pruefen` für alle Pakete, `pr: []` ohne PR); jede Paket-ID in `ssotPakete` von [RELEASE-UNFERTIG.json](RELEASE-UNFERTIG.json) steht in der SSOT (sonst NO-GO); steckt ein solches Paket im Kandidaten, belegt G8 „nur hinter Schalter AUS“ nur für die PRs, die der Eintrag im optionalen Feld `ssotPrs` (nur mit `ssotPakete`; nicht leere Liste genau `#123`, ohne Duplikate, jeder Eintrag im `pr` eines genannten Pakets, sonst NO-GO) als voll gedeckt nennt; alle anderen PRs des Pakets im Kandidaten stehen als „NICHT durch den Schalter gedeckt“ und bleiben Betreiber-Annahme, und ohne `ssotPrs` behauptet G8 keine Deckung (die Sperre prüft G3). Ein P2-Paket wie IMP-6 blockiert G8 nicht; die Planwirkung hält allein G3 zurück |
| G9 | kein offener P0/P1-Befund (außer akzeptiert; unbekannte oder fehlende `prio` blockiert wie bei G8); die bekannten REL-Pakete (`REL_AUSNAHME_IDS` in `werkzeug/release-pruefung.mjs`: genau `REL-0`, `REL-0c`, `REL-1`, `REL-2`, `REL-3`, `REL-4`) sind der Release-Prozess selbst und zählen nicht; jedes andere offene P0/P1-Paket mit dem exakten Präfix `REL-` (z. B. `REL-ABN-1` oder `REL-5`, jeder `strang`) ist NO-GO, auch mit Annahme, bis die Liste per PR mit Review ergänzt ist (Review #486 H-b, erledigt; ein Test bindet die Liste an die REL-Pakete der SSOT). Kleinschreibung wie `rel-1` ist kein REL-Paket. Befund ist ein Paket mit `strang` `folge` oder ID-Präfix `ABN-`/`V4-` (verglichen ohne Beachtung der Groß-/Kleinschreibung; der Code normalisiert zusätzlich per NFKC und Unicode-Bindestrich, das bleibt aber ohne Wirkung, weil `ID_MUSTER` vorher jede ID außerhalb von ASCII ablehnt: solche IDs führen zu NO-GO „ID ungültig“, nicht zu „Befund-Paket erkannt“). Review #486 H-d ist erledigt: ein Test ruft `werkzeug/ssot-belege.mjs --anwenden` als Prozess auf einer Wegwerf-Kopie auf und prüft bei ungültigem PR-Verweis Rückgabe 1 und die SSOT-Datei byte-gleich. Ein offenes P0/P1-Paket (oder mit unbekannter `prio`) mit fehlendem oder unbekanntem `strang` (genau `acc45`, `wp19`, `intelligence`, `folge`, `extern`) oder mit ID außerhalb `^[A-Za-z0-9][A-Za-z0-9._-]*$` ist NO-GO, auch mit Annahme. Schema: `node werkzeug/acc45-backlog.mjs pruefen` erzwingt beides für alle Pakete (kein Standard-`strang` mehr). G8 und G9: ein Eintrag in `pakete`, der kein Objekt ist, ist NO-GO |
| G10 | Freigabedatei gültig, commitet, passend; HEAD ist auf GitHub (`origin` = `rinats-png/dienstplaner`, Zweig `main` zeigt auf HEAD), enthält den Kandidaten und ändert seitdem nur Liste und Freigabedatei (Vergleich ohne Umbenennungserkennung, `--no-renames`) |

**G1 bei rotem Lauf auf dem Kandidaten-SHA (Flake, Neustart).** G1 fragt mit `filter=all` ab und zählt jeden Lauf.
Ein grüner Neustart („Re-run“) hebt den roten Lauf nicht auf. Für G1 gibt es keine Akzeptanz in der Freigabedatei.
Der einzige Weg ist ein neuer Commit: neue SHA ⇒ neues Bild und neuer Digest, neue `bild-info`, neue Listenzeile in
`deploy/FREIGEGEBENE-IMAGES.md`, neue Freigabedatei. Vor dem Neubau die Ursache des roten Laufs analysieren und
beheben; „Flake“ ohne belegte Ursache ist kein Befund (Beispiel: SIGPIPE in der Testhülle, behoben in #472).

Ein NO-GO wird nicht übersteuert. Die Konfiguration steht nur im Werkzeug (`--konfig-zeigen`); es gibt kein
`--konfig`. Offline (Fixture) und `--jetzt` enden nie mit Exit 0, sondern mit Exit 3 (übersteuert).

## 7. Dauerhafte und pro-Release-Freigaben (Übersicht, Stand 2026-11-24)

Nur Übersicht. Sie erteilt keine Freigabe und ändert keine Regel. Der Betreiber hat am 2026-11-24 den Eintrag P2-47 in [ENTSCHEIDUNGSLISTE.md](ENTSCHEIDUNGSLISTE.md) mit „Betreiber: B (B1 bis B4 wie empfohlen)“ entschieden. Diese Entscheidung ist **genehmigt, aber noch nicht wirksam**: Das Maschinenkonto, die geschützten Workflows, die Rulesets und CODEOWNERS existieren noch nicht. Deshalb trennt die Tabelle zwei Spalten:

- **Heute gültig:** Das gilt, bis Stufe 1 technisch eingerichtet und geprüft ist. Bildbau und Auslieferung löst nur der Betreiber aus (§3).
- **Ziel-Zustand nach Einrichtung (genehmigt 2026-11-24):** Das gilt erst, wenn die Einrichtung abgeschlossen und die Wirksamkeit der technischen Grenzen tatsächlich geprüft ist. Stufe 3 (Deploy-Antrag durch Claude, Freigabe im Umgebungsschutz) gilt erst nach dem erfolgreichen ersten V4-Produktionswechsel und braucht eine gesonderte Freigabe. Produktionsdeployments und produktive Migrationen bleiben bis dahin unter unmittelbarer Betreiberkontrolle.

Stand der Analyse 2026-11-24 (nur lesende Abfragen).

| Freigabe | Art | Quelle / Datum | Heute gültig | Ziel-Zustand nach Einrichtung (genehmigt 2026-11-24) |
|---|---|---|---|---|
| Autonomiegrenzen: Freigabe nur für Merge nach `main`, Produktions-Deployment, produktive Migration, Kosten, neue Rechte | dauerhaft | `WIEDERAUFNAHME.md` (Koordinationsregel, Betreiber 2026-11-17); `AGENTS.md` (Masterauftrag 2026-11-22) | unverändert | unverändert; P2-47 ist die einmalige Freigabe „neue Rechte“ für Stufe 1 und 2 |
| Testdaten-Vorgabe: nur Testdaten, gefährliche Tests nie auf Produktion | dauerhaft | Memory 2026-11-06, 2026-11-17; `EINRICHTUNGSKETTE-IONOS.md` §1a | unverändert | unverändert; im öffentlichen CI- und Staging-Kontext nur synthetische Daten; vor Pilot mit Echtdaten neu bewerten |
| Staging: VM bis Phase D zurückgestellt; Runner-Gate vorbereitet | dauerhaft bis Phase D; Gate-Aktivierung einmalig | `ENTSCHEIDUNGSLISTE.md` C1, C2, P3-1 (2026-11-14, 2026-11-17); P2-47 (2026-11-24) | Gate aus (`STAGING_GATE_AKTIV` nicht gesetzt); Betreiber startet es | Variable `STAGING_GATE_AKTIV` wird nach erfolgreicher technischer Vorbereitung gesetzt; danach flüchtiges Staging im Runner je Kandidat |
| Rückweg-Vorgabe `r0` | Feld je Release | G7 (§5, §6); O-1/O-2 in `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` | je Release | unverändert; Claude kann `r0` im Entwurf vorbelegen |
| Umgebung `produktion`, Secrets, Schlüssel (B-3, B-5) | einmalig | `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` (B-3, B-5) | Betreiberhandlung | Betreiberhandlung |
| Schreib-Deploy-Key entfernen oder lesend ersetzen (B-4, O-5) | einmalig, dringend | `PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md` (B-4, O-5) | offen, Betreiberhandlung | Voraussetzung für Stufe 1; Betreiberhandlung |
| Branch-Schutz `main` und `integration/release-v4`, CODEOWNERS | einmalig, dringend | `BETREIBER-BRANCHSCHUTZ.md`; `ENTSCHEIDUNGSLISTE.md` P3-3 | offen, Betreiberhandlung | Voraussetzung für Stufe 1; Betreiberhandlung |
| Kosten (Object Storage, Staging-VM) | einmalig | `ENTSCHEIDUNGSLISTE.md` P3-1, P3-7, P3-8 | Betreiberhandlung | Betreiberhandlung |
| G2 Review-Bestätigungen | pro Release | §6 (G2), §5 (`reviewBestaetigt`) | Einzelquittung durch den Betreiber | unveränderliche Sammelbelegliste mit Hash und tatsächlichen Prüfnachweisen. Sie ersetzt keine fehlenden materiellen Sicherheits- oder Review-Nachweise |
| G3 Vorlagen-Hashes | pro Release | §5, §6 (G3) | Betreiber quittiert alle Vorlagen | unveränderte, bereits gültig freigegebene Vorlagen werden wiederverwendet; nur geänderte, neue, entfernte quittieren |
| G4 Bildbau | pro Release | P3-2; `BETREIBER-ANLEITUNG-ERSTRELEASE.md` Schritt 8 | **Nur der Betreiber löst den Bildbau aus.** Claude bereitet vor | autonome Image-Builds durch das Maschinenkonto in der geschützten Release-Infrastruktur (eigener Bau-Workflow, SBOM, Attestierung, Provenienz, unveränderliche Digests); technische Trennung von Bildbau und Produktionsdeployment |
| G5 Migration | je Änderungstyp | §6 (G5); O-4 | Freigabe durch den Betreiber | Freigabe bleibt beim Betreiber; produktive Migrationen unter unmittelbarer Betreiberkontrolle |
| G6 Sicherungsnachweise vom VPS | pro Release | §4 (Phase 1), §6 (G6) | Betreiberhandlung (Claude hat keinen VPS-Zugang) | Betreiberhandlung |
| G7 Rückweg | pro Release | §5, §6 (G7) | je Release | wie `r0` oben |
| G8, G9 Annahmen offener Pakete und Befunde | pro Release | §5, §6 (G8, G9); `ENTSCHEIDUNGSLISTE.md` Abschnitt E | Betreiber entscheidet | Claude schlägt vor; Entscheidung bleibt beim Betreiber |
| G10 Freigabedatei | pro Release | §5 | Betreiber commitet | Entwurf durch Claude; Betreiber genehmigt und merged |
| Merge Kandidat nach `main` (B-9) | pro Release | `BETREIBER-ANLEITUNG-ERSTRELEASE.md`; `BETREIBER-BRANCHSCHUTZ.md` §5 | Betreiber | Betreiber |
| Produktionsdeployment | pro Release | §3 (Rollen) | **Nur der Betreiber löst aus** | bleibt unter unmittelbarer Betreiberkontrolle. Stufe 3 erst nach dem erfolgreichen ersten V4-Produktionswechsel und nur mit gesonderter Freigabe |
| Live-Abnahme, Beobachtung 24 h, Go/No-Go | pro Release | §4 (Phasen 5, 6) | Betreiber | Betreiber |

**Betreiberhinweise (Review #601, RST-2 Ausführungsmodus):** (1) Mehrere `remote.origin.url` in der Arbeitsumgebung: ein Push ginge an alle;
vor dem Einsatz von `--ausfuehren` genau eine URL einstellen. (2) `gh` löst das Repository aus den Remotes auf (`upstream`, `gh repo set-default`);
vor dem Einsatz prüfen. (3) Der Job `bild` in `deploy.yml` ist technisch nicht auf `main` beschränkt; das gilt nur als organisatorische Regel.
(4) Der Branch-Schutz für `main` ist eine offene Betreiberhandlung (siehe Tabelle).

**Fortschreibung 2026-11-30 (Modell B, Release-Manager-Plan; nur Übersicht, keine Freigabe).** Lesend abgefragt am 2026-11-30 als
`centric-dev-bot` (`node werkzeug/branchschutz-pruefen.mjs --soll`, nur Namen, keine Werte): `main` hat ein Ruleset mit Löschsperre,
Force-Push-Sperre und Pull-Request-Pflicht (1 Freigabe, Code-Owner-Review, Freigabe am letzten Push, veraltete Freigaben verfallen),
**ohne** Pflicht-Checks und **ohne** Regel `update`; `integration/release-v4` hat **keine** Regeln; die Umgebung `produktion` hat einen
Pflicht-Prüfer, Admin-Bypass aus, Deployment nur von `main`, Variablen `DEPLOY_HOST`/`DEPLOY_USER` und Secrets
`DEPLOY_SSH_KEY`/`DEPLOY_KNOWN_HOSTS` sind angelegt. Damit sind die Tabellenzeilen „Umgebung `produktion`, Secrets, Schlüssel“ auf
GitHub-Seite erledigt; der Server-Teil ist davon nicht belegt. Die Zeilen „Branch-Schutz“ und Betreiberhinweis (4) bleiben offen
(`integration/release-v4`; `CODEOWNERS` noch nicht auf `main`). Ziel-Zustand je Freigabe ab R2 unter Modell B (noch nicht wirksam, §3):

| Freigabe | Modell B ab R2 (Ziel) | Durchgesetzt von |
|---|---|---|
| Merge Kandidat nach `main` | Betreiber: Approve am exakten Kopf; Release Manager merged mit Kopf-Pin | `main`-Ruleset (Freigabe am letzten Push, veraltete Freigaben verfallen) |
| G4 Bildbau | Release Manager startet; wirkt nur aus `main` | REL-2 A.4 (`if: github.ref == 'refs/heads/main'`) |
| Staging | Release Manager startet und prüft den Nachweis | `STAGING_GATE_AKTIV` dauerhaft `true` (Betreiberhandlung) |
| G10 Freigabedatei | Release Manager legt den PR an; Betreiber Approve; Release Manager merged | `CODEOWNERS` + Ruleset; Prüfung des Freigebenden im Werkzeug nur als Gate-Änderung (E-8, offen) |
| Produktionsdeployment | Release Manager stellt den Antrag; Betreiber gibt die Umgebung frei | Umgebung `produktion`; REL-2 A.2 `release-gate` (Eingabe-Digest = Freigabedatei, Endprüfung im Runner) |
| G5, G6, G8/G9, Datenoperationen, Rückweg | unverändert Betreiber | Gates fail-closed, Forced Command |

Die Wirksamkeit der technischen Berechtigungsgrenzen wird tatsächlich geprüft, bevor der Inhaber-Token aus der Arbeitsumgebung entfernt wird. Der Inhaber-Token dient nie dazu, die neuen Beschränkungen zu umgehen. Die Umsetzung (Konto, Bau-Workflow, Rulesets) folgt als eigene Pakete; dieser Abschnitt ändert keinen Workflow.

## 8. Erstwechsel v4-r1: Ausnahme der Widerrufbuch-Probe (GATE-EW1, GATE-EW2)

Vor dem ersten V4-Start gibt es keine Widerrufbücher, also keine Widerrufbuch-Probe. Für **genau** den Release `v4-r1`, nur vor T0 und nur bis 2026-12-31 (Ende des Tages UTC) erlaubt G6 eine Ausnahme über die Freigabedatei (`erstwechselAusnahme.widerrufbuchProbe`). Es gibt keinen Schalter und keine Umgebungsvariable; `widerrufbuchProbePflicht` bleibt `true`. Die Ausnahme ersetzt die Probe nicht, sie verschiebt sie: Staging-Funktionstest S1–S6 am Freigabe-Digest vorher, Probe binnen 24 h nach T0 mit lokaler Verifikation, Nachweis im Repository binnen 48 h. Sicherung und Restore-Probe bleiben Pflicht. G6 meldet bei Erfolg eine Belegzeile und die Pflichtauflage `auflagen` (JSON) bzw. die Zeile `AUFLAGE` (Kurzfassung).

- Bedingungen E1–E15, Abbruchtabelle A.8, Formulare: [RUNBOOK-ERSTWECHSEL-V4R1.md](RUNBOOK-ERSTWECHSEL-V4R1.md). Maßgeblich ist das Werkzeug (`--konfig-zeigen`).
- **Verbrauch (F10):** Die Ausnahme ist ab dem ersten tatsächlichen V4-Start verbraucht. Ein nachweislicher Abbruch vor dem Start (`abbruch-A-VOR.json` mit Startzustand „kein Start“) verbraucht sie nicht; ein unklarer Startzustand ist NO-GO. Das Werkzeug wertet dafür HEAD **und** die Geschichte von HEAD aus (Löschen hebt den Verbrauch nicht auf).
- **Nachholprüfung:** `node werkzeug/release-pruefung.mjs --nachhol --release-id v4-r1` (nur lesend, aus HEAD) ⇒ `NACHHOL-GO` oder `NACHHOL-NO-GO` mit Abbruch-ID.
- **Folge-Release:** Für jeden Release ≠ `v4-r1` muss `v4-r1.freigabe.json` in HEAD liegen; trägt sie die Ausnahme, ist G6 NO-GO, bis deren Nachhol-Ablage `NACHHOL-GO` ergibt (einzige Abweichung: nur A-REPO und `nachholAbweichung`). Die Basis spielt keine Rolle. **Folge: Jeder Release ≠ `v4-r1` (auch ein V3-Hotfix vor v4-r1) ist in G6 NO-GO, solange `v4-r1.freigabe.json` nicht in HEAD liegt.** Ohne Ausnahme in der Datei nur, wenn sie nie eingetragen wurde (keine frühere Fassung mit Ausnahme, nie Dateien unter `v4-r1/nachhol/` oder `v4-r1/abbruch-*`, auch nicht `abbruch-A-VOR.json`). Das gilt fail-closed auch nach einem A-VOR-Abbruch ohne V4-Start; einziger Ausweg ist, v4-r1 mit der Ausnahme abzuschließen, oder eine Codeänderung mit Gate-Freigabe. Endprüfung und `--nachhol` brauchen einen vollen Klon (flacher Klon ⇒ NO-GO `FLACHER-KLON`; `info/grafts` oder `refs/replace/*` ⇒ NO-GO `GRAFT-ODER-REPLACE`).
- **Neustart nach A-START/A-ABN (Umgebungsursache):** derselbe Digest ohne neue Endprüfung, kein neues T0, keine Abbruchdatei; `abbruch-<ID>.json` nur bei endgültigem Abbruch (dann verbraucht, W-NACH).
- **Staging auf S (B-3):** Workflow-Änderung als Patch (GATE-EW3, Betreiber übernimmt); ohne B-3 gilt: Staging-Lauf nur, solange `main` = M.

## 9. Tägliche Release-Manager-Routine (Beschreibung, neu 2026-11-27)

Nur Beschreibung. Sie aktiviert nichts, ändert keinen Workflow, genehmigt keinen Schnitt und kein Deployment und legt keine Statusdatei an.
Ob und wann daraus eine geplante Routine wird, entscheidet der Betreiber; bis dahin führt eine laufende Claude-Sitzung sie einmal je Tag
aus. Die Cloud-Routine ist laut [AUTONOMIE-ARCHITEKTUR.md](AUTONOMIE-ARCHITEKTUR.md) (Zeile „Fehlender Wiederanlauf“) nur ein Entwurf und nicht aktiv geändert. Die Routine
liest nur; schreiben darf sie Statusbericht und Vorschlag. Sie löst nie Bildbau oder Deployment aus (§3).

| Schritt | Inhalt | Quelle |
|---|---|---|
| 1 Stand | Kopf `integration/release-v4`; Kandidat (`release/rc-<id>`, Schnitt S, Alter in Tagen, Abstand zu `integration/release-v4`); Zeile `aktiv` der Freigabeliste; Delta seit `aktiv` (Anzahl PRs, Pfadklassen, Schalter, Migrationen) | `git`, `deploy/FREIGEGEBENE-IMAGES.md`, `node werkzeug/release-kandidat.mjs --kandidat <S> --basis <aktiv-Commit> --release-id <id>` (Trockenlauf) |
| 2 Gates und Nachweisalter | Vorprüfung (Phase 0): welche Gates sind NO-GO und warum; **welche Nachweise und Bildangaben abgelaufen sind** (Fristen in §2); welche brauchen einen neuen Commit, welche nur Erneuerung, welche eine Betreiberhandlung | `node werkzeug/release-pruefung.mjs` (§4) |
| 3 Staging | letzter Staging-Nachweis (Digest, Alter, `migrationsprobe`); solange `STAGING_GATE_AKTIV` nicht gesetzt ist: „Staging nicht aktiv“ | §4, §7 |
| 4 Eignung | **Weitere Eignung** des (älteren) Kandidaten prüfen: Abstand zu `integration/release-v4`, bekannte Sicherheitsbefunde, abgelaufene Nachweise, Änderungen an Produkt, Bild oder Sicherheitsteilen; **Neuer Kandidat ja/nein** nur als Vorschlag nach der Tabelle darunter, mit Begründung | §2 |
| 5 Bericht | erweitertes Statusformat des Betreiberauftrags 2026-11-24: Integrations-Commit, Release-Kandidat, Staging-Stand, Produktionsstand, seit dem letzten Release integrierte Änderungen, nächstes freigabefähiges Inkrement, Release-Blockaden, Betreiberhandlungen, Prognose nächster Release, Ergebnis des letzten Deployments; getrennt nach entwickelt, integriert, auf Staging, produktiv, fachlich freigegeben | Statusbericht |

Entscheidung „neuer Kandidat“ (Vorschlag der Routine; der Betreiber entscheidet; **die Routine erzwingt nie einen neuen Schnitt oder Imagebau**; ein neuer Schnitt braucht neuen Digest, neue Listenzeile, neue Freigabedatei und Mitteilung; die Release-ID folgt §2, für den Erstwechsel vor T0 bleibt sie `v4-r1`):

| Lage | Vorschlag |
|---|---|
| Kandidat unverändert geeignet (Gates, Sicherheit, Abstand), auch wenn älter | behalten; abgelaufene Nachweise und Bildangaben erneuern und erneut bewerten |
| Nachweise oder Bildabfrage abgelaufen | nur erneuern (Betreiber- oder Runner-Handlung), kein neuer Kandidat |
| Sicherheitsbefund im Kandidaten bekannt | neuer Schnitt mit der Korrektur, beschleunigt (§2) |
| rotes G1 auf S, Ursache nur durch Codeänderung behebbar | neuer Schnitt (§6, G1 bei rotem Lauf) |
| Änderung an Produkt, Bild oder Sicherheitsteilen nötig, oder großer Abstand zu `integration/release-v4` mit freigabefähigem Delta | neuen Schnitt vorschlagen, mit konkretem Grund; die Entscheidung trifft der Betreiber |
| Delta seit `aktiv` ohne freigabefähige Änderung | kein Schnitt (keine künstlichen Releases) |

Die Routine ändert keine Gate-Regel, keine Freigabeliste und keine Freigabedatei und gibt nichts frei.

## 10. Aktivierungsliste (2026-11-29)

Anlass: Betreiberauftrag 2026-11-29 (abends) „CENTRIC FULL DEPLOYMENT & LIVE QA“: alle vorhandenen Produktfunktionen für berechtigte Rollen verfügbar machen, auf dem bestehenden IONOS-Server ausliefern, danach live prüfen. Das ersetzt den reduzierten V4.0-Schnitt. Berechtigungen, Mandantentrennung, Fachprüfungen und Datenverlustschutz bleiben wirksam; ein Knopf ohne funktionierenden Serverweg zählt nicht als aktiviert. Diese Liste ist eine Arbeitsliste, keine Freigabe: Sie schaltet nichts ein, die Betreiberfreigaben (Fachfragen, Rechtsbewertung, Server-`.env`) bleiben bei den dafür genannten Stellen. Zeilenangaben gelten am Kopf `e01629d6` (Zeilen vor dem Ändern prüfen). Stand-Werte: offen, in Arbeit, fertig; „fertig“ erst mit Nachweis am Kandidaten, nicht mit Merge.

**Wellen.** Welle 1: Import-Basis, Branchenmodule (technisch), Lohnexport/Korrektur (nach den Fachfragen, zunächst vorläufig). Welle 2: B-4 Schritt 2, Verbessern-Oberfläche, Planer, Aggregate. V4-Rest läuft parallel.

### 10.1 Funktionen mit Sperre

| Nr | Funktion | Oberfläche / API | Berechtigte Rollen | Bisherige Sperre / Lücke (Datei:Zeile) | Notwendige Änderung | Test | Stand | Welle |
|---|---|---|---|---|---|---|---|---|
| A1 | Personalimport aus Datei (Art `personal`) | `src/ansichten/import.jsx:31,77` („Datei hochladen“) und `import-datei.jsx`; `POST /api/import/upload`, `analyse`, `vorschau`, `uebernahme`, `verwerfen` (`server/funktionen/import.mjs:109`) | Leitung und Planung (`staff.edit`, Vollschreibrecht); neue Einheiten nur mit `org.edit`; nie Betreiber oder `kunde` (`import.mjs:132`) | Server: `CENTRIC_IMPORT_AKTIV`, Vorgabe aus, nur genau `true` (`server/lib/schalter.mjs:78`; 404 vor dem Rumpf, `import.mjs:107`). Oberfläche: `IMPORT_DATEI_AKTIV` (`src/lib/import-schnittstelle.js:17`) steht seit PR #661 auf `true`; der Server-Schalter bleibt Betreibereinstellung, Standard aus | Konstante `true` (PR #661); Server-Schalter bleibt Env, Betreiber setzt ihn in der Produktions-`.env` (kein Wert im Repo, `.env.example`); verständliche Meldung bei 404 ohne Code | `import-endpunkt`, `import-schalter`, `import-rumpfgrenze`, `import-sonden`, `import-oberflaeche-imp4`, `import-personal-e2e` (Server an), Release-Gate G3 | Oberfläche aktiv (PR #661, gemergt: `IMPORT_DATEI_AKTIV = true`, G3-Sollwert true); Server weiter hinter `CENTRIC_IMPORT_AKTIV` (Betreiber-`.env`). **Defekt behoben (2026-11-30):** Die Oberfläche sendete den Anmeldekopf nicht (Upload im Browser immer 401 `NICHT_ANGEMELDET`; jetzt `importAnfrage` in `src/speicher.js`, Prüfung `import-anmeldekopf`). Browser-E2E des Dateiwegs mit Server-Schalter im Testserver: `e2e/import-datei.spec.mjs` (CSV, XLSX, Dublette, Aktualisieren, neue Einheit, Fehlerfälle, Abbrechen, axe, Mandantentrennung). Prüfung `docs/acc45/IMPORT-VERTRAG.md` §13 am 2026-11-30 durchgeführt (nicht verdrahtet). Offen: Prüfen und Vorschau zeigen Dateihinweise (Zeichensatz, Datumssystem 1904) und `eintrittAnzeige` nicht (gepinnte `import-datei.jsx`, Pin-Vorschlag im PR); der Haken „mit anlegen“ stellt die Wahl der Zeilen nicht um (Entscheidung) | 1 |
| A2 | Import-Art `schichtzyklus` und Schichtprüfung am Endpunkt | Server: `import.mjs` (Vorschau mit `von`/`bis`, Übernahme), `server/lib/import/schichtuebernahme.mjs`, `schichtpruefung-faden.mjs`/`-worker.mjs`; Oberfläche: `src/lib/import-schicht-ablauf.js`, `src/ansichten/import-schicht.jsx`, eingehängt in `src/ansichten/import.jsx` (Knopf „Schichtmodelle aus Datei“ neben „Datei hochladen“; nur mit Schnittstelle und `org.edit` oder `pattern.edit`) | wie A1, zusätzlich `org.edit` oder `pattern.edit` (wie Schichtmodelle über `PUT /api/bestand`) | Prüfung im eigenen Faden (prozessweit 1, 15 s, 128 MB, fail closed); Übernahme über die Stationen von `PUT /api/bestand`; Wirkung auf die Planrechnung bleibt hinter `CENTRIC_SCHICHTMODELL_WIRKUNG` (aus) | Einhängepunkt gebaut und im Browser belegt (Z3a/Z3b); Stand erst nach Merge von #690 und des Einhänge-PR in `integration/release-v4` wirksam | `import-schichtzyklus-uebernahme`, `import-schicht-oberflaeche`, `import-schicht-einhaengen`, `import-schichtmodell-vorschau-imp6` (nachgeführt), `e2e/import-schichtzyklus.spec.mjs` | Server, Oberflächen-Schicht und Einhängepunkt gebaut (Branch `acc45/import-schichtzyklus`, PR #690 offen; Einhängepunkt auf `acc45/import-schicht-einhaengen`, PR folgt nach Merge von #690) | 1 |
| B1 | Planvorschlag, Auswahl prüfen, Übernahme, Rücknahme | `src/ansichten/planer-vorschlag.jsx` im Monatsplan (`monatsplan.jsx:77`); `POST /api/planer-vorschlag` (202 mit `auftragId`, Abruf `GET /api/planer-auftrag/<id>`), `planer-uebernahme`, `planer-rueckgaengig-liste`, `planer-rueckgaengig` (Client `src/lib/planer-aktionen.js:133-139`, Server `server/lib/planer-aktion.mjs`) | Leitung und Planung (`plan.edit.all`); Rollenprüfung geht der Sperre voraus; Betriebsfreigabe und Sichtbarkeitssperre bleiben | bis 2026-11-30 `PLANER_AN = false` (409 `planer-nicht-freigegeben`, Fläche ausgeblendet) | `PLANER_AN = true` (Betreiberauftrag 29./30.11.2026, PR acc45/planer-aktivierung); G3-Sollwert `true` (`RELEASE-UNFERTIG.json`, Eintrag `planer`); die Fläche steht über die vorhandene Bedingung (`monatsplan.jsx:77`) da, keine Oberflächenänderung. Je Betrieb weiter nötig: Hauptschalter, beantwortete Frage nach der Mitbestimmungsvertretung, Planerschalter, keine Pause, Planungsreife; sonst 409 `planer-im-betrieb-aus`/`planer-pausiert`/422 `nicht-planungsreif`. Hauptschalter und Frage hat die Oberfläche noch nicht (F1); Einrichtung des Testbetriebs: `docs/acc45/WP-33-PLAYWRIGHT-AXE.md` Abschn. 7 | `intelligence-planer-*` (Kern, Übernahme, Bericht, Rückgängig, Oberfläche), `intelligence-planer-testumgebung.test.js` (echter `node server.mjs`: Nutzerweg mit Einrichtung über `PUT /api/bestand` und Schutzschichten), `e2e/intelligence-planer.spec.mjs` (ohne Test-Einstieg; nur CI) | aktiv im Code (Nachweis am Kandidaten offen) | 2 |
| B2 | Berechnung im Rechenpool (B-4 Schritt 1 vorhanden, Schritt 2 fehlt) | `server/lib/planer-rechenpool.mjs`, `planer-rechenworker.mjs`; keine Oberfläche, Antwort 202 mit `auftragId` fehlt | wie B1 | Pool ist nirgends eingebunden (nur Tests importieren ihn); `planer-aktion.mjs:411` rechnet synchron im Hauptfaden; Obergrenze 512 MB je Faden (`planer-rechenpool.mjs:75`, `maxOldGenerationSizeMb`), der ganze Container hat ebenfalls 512 MB (`deploy/compose.yml:81`): Faden plus Hauptprozess können das Limit überschreiten (Messung offen) | Schritt 2: Pool in `planer-aktion.mjs` einhängen (202/`auftragId`, Abruf/Warten/Abbrechen, Client-Wartezeit `planer-aktionen.js:17`); Speichergrenze je Faden an Containerlimit anpassen oder Limit begründet erhöhen (Messung); Betreiber-Freigabe der Grenzen (`RECHENPOOL_FREIGABE`, `planer-rechenpool.mjs:62`) | `intelligence-rechenpool*.test.js` (vorhanden); neu: Aktionstest 202, Lastgrenze, Speichermessung im Container | fertig im Code (PR #665, gemergt: Pool eingehängt, 202/`auftragId`, Abruf/Abbrechen, Oberfläche mit Fortschritt); Speichermessung im Container und Betreiberfreigabe der Grenzen offen | 2 |
| B3 | Verbessern (Plan begutachten, Teilmenge übernehmen, rückgängig, ablehnen) | Server fertig: `POST /api/planer-verbessern`, `-uebernahme`, `-rueckgaengig`, `-ablehnen` (`server/lib/planer-verbessern-aktion.mjs`, Einbindung `server/funktionen/daten.mjs:3227`); Client fehlt | Leitung und Planung wie B1 | Client-Aktionen und Fläche vorhanden (`planer-aktionen.js:131-147`, `src/komponenten/planer-verbessern.jsx`), im Monatsplan eingehängt (`monatsplan.jsx`); Server hinter `PLANER_AN` (seit 2026-11-30 `true`; nur bei Notschalter `false`: 409 `planer-nicht-freigegeben`) | Aktionen und Oberfläche (Liste der Verbesserungen, Auswahl, Bestätigung, Rückgängig) nach dem Muster von `planer-vorschlag.jsx`; Schreibweg bleibt serverseitig | `intelligence-planer-verbessern*.test.js` (Server); neu: Oberflächen- und Aktionstest, E2E | Server aktiv mit `PLANER_AN` (Leitung/Planung, 202/`auftragId`; geprüft in `intelligence-planer-verbessern-aktion.test.js` und am echten Server in `intelligence-planer-testumgebung.test.js`); **Oberfläche eingehängt** (Pin `monatsplan.jsx` 225 → 227 vom Betreiber genehmigt 30.11.2026 13:13; `<PlanerVerbessern>` hinter `PLANER_AN` unter dem Planvorschlag; geprüft in `intelligence-planer-verbessern-einbindung.test.js`, `…-ui.test.js`, `…-aktionen.test.js`, Browser/axe `e2e/intelligence-planer-verbessern.spec.mjs`); Übernahme und Rücknahme im Browser gegen den Testserver nicht gedeckt, fachliche Abnahme offen | 2 |
| B4 | Planer-Aggregate | Kern: `server/lib/engine/planeraggregate.mjs`; Wirkung über `server/lib/vorgabenwirkung.mjs:109,118,226` | wie B1 (kein eigener Bedienweg) | bis 2026-11-30 `PLANER_AGGREGATE_AN = false`; jetzt `true` (`planeraggregate.mjs:48`, Betreiberauftrag 29./30.11.2026); G3-Konstante | Konstante `true` und G3-Sollwert sind gesetzt, die fachliche Abnahme ist offen; Aggregate ruhen zusätzlich bei pausierter Intelligence (`vorgabenwirkung.mjs:36`) | `intelligence-planer-aggregate*.test.js` | aktiv im Code (`PLANER_AGGREGATE_AN = true`, Betreiberauftrag 29./30.11.2026; G3-Sollwert `true`); wirkt in allen Vorgabenbudgets (Planer, Ersatz, Tausch, Klärung), ruht bei Pause; fachliche Abnahme offen | 2 |
| C1 | Monatsabschluss: Lohnexport (Datei für die Lohnbuchhaltung) | Aktion `lohnexport` in `POST /api/monatsabschluss` (`server/funktionen/daten.mjs`); Knopf in `src/app/aktionen/stammdaten.js` | Leitung, Planung (Abschlussrecht: `abschlussRecht`, `daten.mjs:2929`) | `LOHNEXPORT_AN = false` (`server/lib/monatsabschluss.mjs:85`); 409 `LOHNEXPORT_NICHT_FREIGEGEBEN` (`daten.mjs:2942-2945`); Oberfläche: Meldung statt Datei (`stammdaten.js:172`), Bedienelemente fehlen (`plan.js:13-15`); Zuschlags-CSV nur als Auswertung mit Hinweis (`ausgaben.js:14-15`); G3 (`RELEASE-UNFERTIG.json`, Eintrag `lohnexport`); offene Fachfragen WP16C-Q10 (Zuschlagsgrundlage) und LOHN-A-6 (Lohnart 1200) in `docs/acc45/BETREIBERAUFGABEN.md:738-740` | Nach Antwort auf die Fachfragen (oder ausdrücklich vorläufig gekennzeichnet): Konstante `true`, Sperren und Hinweistexte in `stammdaten.js`/`plan.js`/`ausgaben.js` zurücknehmen, G3-Eintrag entfernen; bestehende Exportmarken sperren das einfache Wiederöffnen weiter (fail-closed, bleibt) | `v40-schnitt-lohnexport-aus.test.js` (Erwartungen invertieren, nicht löschen), `erkennungslauf-lohnexport.test.js`, WP-16c-Nachweis (`docs/acc45/wp16c-nachweis.md`) | aktiv (PR #666, gemergt: `LOHNEXPORT_AN = true`, G3-Sollwert true); Ausgabe als vorläufig gekennzeichnet, Fachfragen WP16C-Q10/LOHN-A-6 offen | 1 |
| C2 | Korrekturrevisionen nach bestätigtem Lohnexport (WP-16c) | Aktionen `korrektur-beginnen`, `-freigeben`, `-verwerfen` in `POST /api/monatsabschluss` | wie C1 | wie C1 (gleiche Konstante, `LOHNEXPORT_AKTIONEN`, `monatsabschluss.mjs:86`); WP-16c steht auf REVIEW (`work-packages.json`) | zusammen mit C1; Review von WP-16c abschließen | wie C1 | aktiv mit C1 (PR #666); WP-16c-Status unverändert | 1 |
| D1 | Teilspeicherung und Löschlauf-Anbindung | `POST /api/bestand/teile` (Server-Weg, `server/lib/schalter.mjs:10,21`) | alle schreibenden Rollen (Weg schützt den Bestand je Segment) | Env-Schalter `CENTRIC_TEILSPEICHERUNG`, Vorgabe aus (`schalter.mjs:21`); G3-Eintrag `teilspeicherung`: „aus bis Oberfläche WP-48.5 und Betreiberfreigabe“; Messung WP-48.9 steht vor der Aktivierung (`docs/acc45/WP48-TEILSPEICHERUNG.md`) | Messung WP-48.9 durchführen, dann Betreiber setzt den Schalter in der `.env`; Datenverlustschutz (Etag/Konflikt je Segment) bleibt | `abnahme-c-schalter.test.js`, `wp48-5-*.test.js`, `wp48-9-aktiver-weg.test.js` | offen | 1 (nach Messung) |
| D2 | Abschluss segmentweise, ohne Sperre | `POST /api/monatsabschluss` | wie C1 | `CENTRIC_ABSCHLUSS_SEGMENTWEISE` (`schalter.mjs:47`), `CENTRIC_ABSCHLUSS_OHNE_SPERRE` nur zusammen damit (`:63`); G3-Eintrag `abschluss-segmentweise`: aus bis Messung WP-48.9 | wie D1; „ohne Sperre“ nur nach Messung der Parallelität | `abnahme-c-schalter.test.js`, `wp48-7-*.test.js` | offen | 1 (nach Messung) |
| D3 | Offline-Stempeln | `src/ansichten/offline-schalter.jsx:40` (Einstellung `offlineStempelVertrauen` je Betrieb) | Leitung (Einstellung); Stempeln: Beschäftigte | keine Sperre im Code: reine Einstellung je Betrieb, standardmäßig aus; nichts zu verdrahten | keine; Betrieb schaltet selbst | `offline-stempeln.test.js`, `offlinehinweis-telefon.test.js` | fertig (Einstellung je Betrieb) | - |
| E1 | Zwölf Branchenmodule (posten, wachbuch, objektbericht, bereichsplan, pflegequal, bereitschaftsdienst, geteilterdienst, funktionsdienst, rotation, anlagen, maschinenqual, kontimodelle) | Modulansichten `src/module/*.jsx` (Ausnahmeweg `src/module/kern.jsx`, `AusnahmewegKarte`, `ausnahmeweg.js`); Serverweg über `branchenmoduleZusammen` (`server/lib/branchenmodule.mjs:750`) | Leitung (`org.edit`) schaltet; Nutzung je Modul nach Rollenmatrix | Alle zwölf `status: "geplant"` (`branchenmodule.mjs:168`; Kommentar `:171`); Wirkung erst mit `vorlaeufig` oder `freigegeben` (`WIRKSAME_STATUS`, `:66`) und `abnahme { datum, nachweis }` (`pruefeModulStatus`, `:1153-1174`), die nur der Betreiber setzt. Beide technischen Blocker behoben: `bereichsplan` trägt `ausnahmeUi: true` (`:204`, acc45/module-rest); `posten` trägt es seit R2 (`:185`, acc45/posten-berichtigung, Betreiberentscheidung 2026-11-30 Option A): Postenwechsel-Abschnittslisten sind über den Ausnahmeweg berichtigbar (Wertschema `bekannterPostenOderWechsel` `:144`, Textform in `ausnahmeweg.js`, Dienstprüfung PW-4 und Waisenschutz im Schreibweg; `docs/acc45/wp19-modul-rest-nachweis.md` §2a; `pruefungen/modul-posten-berichtigung.test.js`). Im Prüfmodus (Testkopie) meldet `pruefeModulStatus` keinen Blocker mehr; im Register wirkt weiter kein Modul. `objektbericht` hängt von `posten` ab. Abhängigkeiten: `objektbericht` braucht `posten` (`:197`), `maschinenqual` braucht `anlagen` (`:252`). Fachblocker FN-01…FN-05, FN-12…FN-19 (`docs/acc45/BEREITSCHAFTSANALYSE-2026-11-12.md:266-311`) | Technisch erledigt für `bereichsplan` (`ausnahmeUi`, Berichtigungsschema `branchenmodule.mjs:205`) und `posten` (R2, §2a des Nachweises; Grenze: Karte zeigt Kennungen, keine Namen, weil `kern.jsx` gepinnt ist). Offen: Browser-E2E je Modul fehlt (kein Modul wirkt, nichts zu sehen; erst nach Statusvergabe sinnvoll, `e2e/v4-3b-branchenmodule-form.spec.mjs` liest nur die Verwaltungsansicht); Abhängigkeiten in Reihenfolge aktivieren (posten vor objektbericht, anlagen vor maschinenqual). Fachlich/rechtlich: Betreiber trägt Status und `abnahme` ein, je Modul mit Nachweis | `branchenmodule.test.js`, `modul-abnahme*.test.js`, `modul-inert.test.js`, `modul-*` je Modul | offen | 1 (technisch) |
| F1 | KI-Steuerung (Intelligence: Steuerung und Transparenz) | `src/ansichten/ki-steuerung.jsx` | Leitung (Anzeige/Absicht), Transparenz je Rolle (`TRANSPARENZ_ROLLEN`) | Prozessanzeige fest „aus“ (`ki-steuerung.jsx:28`, Standardwert `:71`); Server entscheidet, Prozessschalter nicht verdrahtet | Prozessschalter verdrahten und freigeben (Betreiber, Datenschutz); `CENTRIC_KI_BR_PAUSE` nur mit rechtlicher Freigabe (siehe 10.2) | `intelligence-steuerung-*.test.js` | offen; Befund 2026-11-30: `KI_STEUERUNG_PROZESS = "aus"` ist reine Anzeige (`transparenz.mjs:65`), der Server nimmt die Steuerung der Leitung schon heute an (`kiSteuerungZusammen`, `rechte.mjs:1695`). „an“ würde zusätzlich die Schalter F1–F18 zeigen, für die es keinen Serververbraucher gibt (`intelligenceEntscheidung` wird nur in Prüfungen aufgerufen), und dem Betriebsrat „Pause setzen“ ohne `CENTRIC_KI_BR_PAUSE` (403); daher nicht umgeschaltet. Einrichtung bis dahin: Leitung über `PUT /api/bestand` (`WP-33-PLAYWRIGHT-AXE.md` Abschn. 7) | 2 |
| V1 | V4-Design | Form-Literale der Hauptansichten, Pins `pruefungen/fixtures/v4-radiusstufen-basis.json` | alle | V4-3b IN_PROGRESS (Selbsttest-Schnitt und offene Ausnahmen), V4-3c und V4-3d BLOCKED, V4-1 und V4-4 IN_PROGRESS (`docs/acc45/work-packages.json`, Einträge `V4-3b`, `V4-3c`, `V4-3d`) | V4-3b abschließen (Review Schnitt 14, Ausnahmen), V4-3c Branchenmodule auf Bausteine (nach E1), V4-3d Inline-Layoutstile, V4-4 visuelle QA hell/dunkel | `v4-3b-*.test.js`, `e2e/v4-3b-*.spec.mjs`, `e2e/v4-visuell.spec.mjs` | in Arbeit | parallel |

**Notschalter und Rückweg (Zeilen B1 bis B4, C1/C2).** `PLANER_AN`, `PLANER_AGGREGATE_AN`, `LOHNEXPORT_AN` und `IMPORT_DATEI_AKTIV` sind harte Konstanten im Code; ein Zurückschalten im Notfall ist eine Codeänderung mit eigenem Release. Eine Konstante auf `false` ergibt jetzt G3 NO-GO (Sollwert `true` in `docs/acc45/RELEASE-UNFERTIG.json`, Schutz gegen versehentliches Zurückschalten). Ein Notschalter braucht deshalb in demselben Änderungsstand auch die Anpassung von `docs/acc45/RELEASE-UNFERTIG.json` (`sollWert` und `stand` des Eintrags) und der Quelltext-Konstanten `QT_AUS` in `pruefungen/release-pruefung.test.js`; sonst scheitert das Gate und der Kandidat lässt sich nicht bauen. Die Prüfungen `intelligence-planer-aggregate*.test.js`, `intelligence-vorgaben-wirkung.test.js` und `intelligence-planer-kern.test.js` prüfen den Weg „Aggregate AUS“ weiter über `vi.mock` (Merker `globalThis.__aggregateNotschalter`).

### 10.2 Übrige `CENTRIC_*`-Schalter (Standard aus, `docs/acc45/RELEASE-SCHALTER.json`, Klasse `schalter-aus`)

Maßgeblich ist die Spalte „Nötig für alle Funktionen?“. „Nein“ heißt: gehört zu Betrieb, Test oder Notfall, nicht zu einer Produktfunktion für Betriebe.

| Schalter | Wirkung | Nötig für alle Funktionen? |
|---|---|---|
| `CENTRIC_IMPORT_AKTIV` | Dateiimport `/api/import/*` | ja, Zeile A1 |
| `CENTRIC_TEILSPEICHERUNG` | Teilspeicherung je Segment | ja, nach Messung WP-48.9 (D1) |
| `CENTRIC_ABSCHLUSS_SEGMENTWEISE` | Abschluss je Segment | ja, nach Messung (D2) |
| `CENTRIC_ABSCHLUSS_OHNE_SPERRE` | nur zusammen mit SEGMENTWEISE | nur nach Messung der Parallelität (D2) |
| `CENTRIC_HILFE_ASSISTENT` | `aus` / `suche` / `an` (`schalter.mjs:81-93`); `suche` nutzt nur den festen Hilfekorpus, `an` setzt ein Gateway voraus (heute keines) | `suche` ja (kein Modell); `an` nein, erst mit Gateway und Freigabe |
| `CENTRIC_SCHICHTMODELL_PFLEGE` | Pflege der Schichtmodelle je Person (IMP-6) | ja; Vorbedingungen in `RELEASE-UNFERTIG.json` (Offline-Merker, Teilzeitprofil, Entscheidungen P2-24…P2-31) |
| `CENTRIC_SCHICHTMODELL_WIRKUNG` | Wirkung der Modelle auf den Plan (IMP-6) | ja, nach den Vorbedingungen (wie Pflege); Hinweis „Clients neu laden“ |
| `CENTRIC_DATENSCHUTZLAUF` | `aus` / `vorschau` (Vorgabe) / `an` (löscht) (`server/lib/aufbewahrung.mjs:179`) | `vorschau` bleibt Standard; `an` nur mit Betreiberentscheidung (W-8, Produktionsweg 3.2), weil gelöscht wird |
| `CENTRIC_KI_BR_PAUSE` | Pause der KI für den Betriebsrat (`schalter.mjs:32`) | nein; nur mit rechtlicher Freigabe |
| `CENTRIC_MAILBESTAETIGUNG` | Adressbestätigung per Mail (`angebot`/`pflicht`; braucht Mail-Einrichtung E-9 und `CENTRIC_PFEFFER`) | ja für Mailfunktionen, sobald E-9 eingerichtet ist (Mail/Push sind eigene offene Einrichtung, `RELEASE-UNFERTIG.json`) |
| `CENTRIC_KONTOWIEDERHERSTELLUNG` | Kontowiederherstellung (WR-4…WR-9 offen) | ja, sobald WR-4…WR-9 geschlossen sind |
| `CENTRIC_DEMO` | öffentlicher Demozugang | nein (Marketing/Test) |
| `CENTRIC_SELBSTSTART` | öffentlicher Selbststart `/starten` | nein (Onboarding-Entscheidung des Betreibers) |
| `CENTRIC_PUBLIC_REGISTRATION` | öffentliche Selbstregistrierung | nein (laut Commit `64d08a49` bewusst aus) |
| `CENTRIC_PRUEFLINK` | Prüflink-Ausgabe (`server/lib/post.mjs`) | nein (Prüfzwecke) |
| `CENTRIC_TESTRAUM_MAIL` | Mailversand aus Testräumen (`server/lib/testraum.mjs`) | nein (Test) |
| `CENTRIC_ZUSTELL_SPERREN_AUFHEBEN` | einmaliges Aufheben von Zustellsperren (`server.mjs`) | nein (Betriebsmaßnahme) |
| `CENTRIC_KETTE_AUS` | Notfall-Rückfall der Schreibketten-Abkürzungen (`server/lib/kette.mjs:23`) | nein (Notfallschalter, bleibt aus) |

### 10.3 Echte fehlende Implementierungen (Nutzerwirkung, nächster Schritt)

1. **B-4 Schritt 2 (Planer rechnet im Worker, 202/`auftragId`).** Erledigt mit PR #665 (gemergt). Offen bleibt nur die Speichermessung im Container (`planer-rechenpool.mjs:75` gegen `deploy/compose.yml:81`) und die Betreiberfreigabe der Grenzen.
2. **Verbessern-Oberfläche (B3).** Erledigt im Code (PR acc45/verbessern-einhaengen): Leitung und Planung begutachten einen bestehenden Plan im Monatsplan (Fläche „Plan verbessern“ unter dem Planvorschlag, hinter `PLANER_AN`). Offen: Übernahme/Rücknahme im Browser gegen den Testserver, fachliche Abnahme.
3. **Import-Schichtzyklus (A2).** Stand 2026-11-30 (Branch `acc45/import-schichtzyklus`, PR gegen `integration/release-v4`, nicht gemergt): **Server fertig** — `vorschau` mit `von`/`bis` rechnet die arbeitszeitrechtliche Prüfung (`schichtpruefung.mjs`) in einem eigenen Faden (`schichtpruefung-faden.mjs`: prozessweit höchstens einer, 15 s, 128 MB + 16 MB, Zeitlimit/Speicher/Absturz ohne Teilergebnis, belegt → 503), plant Modelle und Zuordnungen (`schichtuebernahme.mjs`; Befund nur ausdrücklich, Rückwirkung → klären bzw. 422) und liefert eine Bestätigung; `uebernahme` schreibt über die Stationen von `PUT /api/bestand` (Rechte, `schichtzuordnungZusammen`, Fachprüfung, „nur Geplantes“, ein `bestandSchreiben`), mit Wiederholschutz und Protokoll nur mit Kennungen. `ART_NICHT_FREIGEGEBEN` entfällt; ohne Vorschau mit Prüfzeitraum 409 `VORSCHAU_FEHLT`. Die Planwirkung bleibt hinter `CENTRIC_SCHICHTMODELL_WIRKUNG` (aus), `CENTRIC_IMPORT_AKTIV` bleibt Server-Env (Standard aus). **Oberflächen-Schicht fertig, Einhängepunkt gebaut:** `src/lib/import-schnittstelle.js` (`schichtVorschau`), `src/lib/import-schicht-ablauf.js`, `src/ansichten/import-schicht.jsx` (gegen den echten Handler geprüft). **Einhängepunkt (Pin-Erweiterung von `src/ansichten/import.jsx`, 191 → 195 Zeilen, vom Betreiber am 2026-11-30 16:33 ausdrücklich genehmigt):** vier Zeilen (Import, Zustand, Dialog-Rückgabe, Knopf „Schichtmodelle aus Datei“ neben „Datei hochladen“, sichtbar nur mit Schnittstelle und `org.edit` oder `pattern.edit`); `pruefungen/v4-3b-import.test.js` führt sie als dokumentierte Abweichung von der Basis nach, `pruefungen/import-schicht-einhaengen.test.js` prüft die Rollen. Browser: `e2e/import-schichtzyklus.spec.mjs` Z3a (Tastatur, Escape, voller Weg bis Übernahme) und Z3b (axe WCAG 2.2 AA ohne Ausnahmen, Schritte Datei/Zeitraum/Vorschau, hell und dunkel; Projekt 1024x768 lokal grün, andere Viewports nicht gelaufen). Der PR mit dem Einhängepunkt folgt nach dem Merge von #690. Für die Live-QA des Personalimports nicht nötig.
4. **Modul-Rest (E1).** Wirkung: Die zwölf Module bleiben ohne Wirkung. Technisch ist der Ausnahmeweg für alle Module mit Daten vorhanden (`ausnahmeUi` für `bereichsplan` nachgeführt; `posten` mit R2: Abschnittslisten berichtigbar, Option A vom 2026-11-30), `objektbericht` hängt von `posten` ab; fachlich Status und `abnahme` je Modul durch den Betreiber, dazu offene Fachbefunde (u. a. M-PQ1 in WP-19.5). Nächster Schritt: Reihenfolge-Aktivierung durch den Betreiber (posten vor objektbericht, anlagen vor maschinenqual), danach Browser-E2E je Modul.
5. **V4-3c/V4-3d (V1).** Wirkung: Teile der Oberfläche (Branchenmodule, Inline-Layoutstile) sind nicht auf Design-Bausteinen; kein Funktionsverlust, aber V4-Abnahme offen. Nächster Schritt: V4-3b abschließen, dann V4-3c nach E1, V4-3d.
6. **Browser-E2E des Dateiimports (A1).** Erledigt am 2026-11-30: `e2e/import-datei.spec.mjs` läuft gegen den Testserver mit `CENTRIC_IMPORT_AKTIV` (nur dort, `e2e/global-setup.mjs`) und deckte den fehlenden Anmeldekopf der Oberfläche auf (behoben, `import-anmeldekopf`). Offen bleibt nur die Browser-Breite der 20 Fälle der IMP-8-Matrix (Nachtrag in `docs/acc45/IMP-8-TESTMATRIX.md`).
7. **Karte „Intelligence: Steuerung“ (F1).** Wirkung: Hauptschalter und Frage nach der Mitbestimmungsvertretung haben keinen Bedienweg in der Oberfläche; ohne sie bleibt der Planer je Betrieb aus. Die Karte lässt sich nicht einfach auf „an“ stellen, weil sie dann 18 Funktionsschalter (F1–F18, `FUNKTIONEN_IDS`) ohne Implementierung zeigte. Nächster Schritt: Karte so trennen, dass nur Hauptschalter, Frage und Pause erscheinen (Oberflächenänderung, bewusste Abweichung nötig), oder die Funktionsliste bis zur Implementierung als „noch nicht verfügbar“ führen. Bis dahin Einrichtung über `PUT /api/bestand` (WP-33 Abschn. 7).

Nicht in dieser Liste, weil Betreiber- oder Einrichtungsaufgabe: Mail/Push (E-9), Branch-Schutz, Fachfragen (WP16C-Q10, LOHN-A-6) und rechtliche Freigaben; sie stehen in `docs/acc45/BETREIBERAUFGABEN.md` und `RELEASE-UNFERTIG.json`.

## 11. Testrelease (synthetischer Live-Testbetrieb, Betreiberentscheidung 2026-11-29)

Anlass: Betreiberentscheidung 2026-11-29 (abends): kontrollierter Live-Testbetrieb auf dem bestehenden IONOS-Server, nur mit synthetischen
Testbetrieben und Testpersonen. **Kein Marktrelease.** Dieser Abschnitt ändert keine Gate-Regel und kein Werkzeug; er beschreibt, wie der
vorhandene Mechanismus (§5, §6) für diesen Einsatz genutzt wird. Offene Paketstatus, externe Fachfragen und ausstehende Marktfreigaben
verhindern den Testbetrieb nicht pauschal; G8 und G9 sind dafür per Betreiber-Annahme GO; die Befunde bleiben offen. Das ist keine Abnahme des Gesamtprodukts.

| Punkt | Regel |
|---|---|
| Gates | G1 bis G10 gelten unverändert; die Endprüfung mit Exit 0 ist Pflicht (§4 Phase 2b). Es gibt keine Release-Klasse „test“ im Werkzeug und keine Übersteuerung |
| G8, G9 | Offene P0/P1-Pakete und -Befunde im Kandidaten nimmt der Betreiber über die vorhandenen Einträge `akzeptiertePakete` und `akzeptierteBefunde` der Freigabedatei an (§5), je Eintrag einzeln mit `id` und dem Grund „Synthetischer Live-Testbetrieb (Betreiberentscheidung 2026-11-29); Paketstatus <Status> bleibt unverändert; keine Marktfreigabe“. `<Status>` ist der wahre Status aus `docs/acc45/work-packages.json`; der Paketstatus wird dafür nicht geändert. Nicht annehmbar bleibt, was G9 auch mit Annahme sperrt (unbekanntes `REL-`-Paket, ungültige ID oder ungültiger `strang`, §6). Bei den sieben Sicherheits- und Datenbefunden der Tabelle „Einzelannahme“ steht im Entwurf kein vorbefüllter Grund, sondern `grund: null`: das Schema (G10) lehnt die Datei dann ab, bis der Betreiber jeden Eintrag einzeln bewertet und selbst begründet hat |
| Was die Annahme nicht ersetzt | Review (G2), CI (G1), Schalter und Vorlagenbindung (G3), Bild und Freigabeliste (G4), Migration mit Nachweis am Digest (G5), Sicherung, Restore-Probe und die Erstwechsel-Bedingungen E1–E15 (G6), Rückweg (G7), Freigabedatei und Vier-Augen (G10, E14). Berechtigungen, Mandantentrennung und sichere Speicherung bleiben. Ein nachgewiesener Befund mit Gefahr für Daten (auch Datenschutz), Zugänge oder Serverbetrieb blockiert den Kandidaten, außer der Betreiber nimmt ihn einzeln mit Risiko und Gegenmaßnahme an (siehe Tabelle unter diesem Abschnitt); Sicherheitsbefunde stehen in der Freigabedatei und im Bericht ausdrücklich da und werden nicht versteckt |
| Abstand | Der Mindestabstand 72 h aus §2 gilt nicht für gebündelte Testreleases und ihre Fehlerkorrekturen. Er steht nur in dieser Richtlinie, nicht im Werkzeug. Es bleiben die Fristen aus Gates und Runbook: Sicherung höchstens 26 h, Restore-Probe und Widerrufbuch-Probe höchstens 35 Tage (G6), die Fristen nach T0 (Runbook N1 bis N4); die Beobachtung nach §4 Phase 6 beginnt mit jedem Wechsel neu |
| Erstwechsel | Der erste Testrelease ist der Erstwechsel `v4-r1` (Basis `274bfa0`, vor T0, bis 2026-12-31 UTC); für ihn gilt die Ausnahme der Widerrufbuch-Probe (§8) mit allen Bedingungen E1–E15. Fehlerkorrekturen danach sind Folge-Releases (`v4-r2` …) mit eigener Freigabedatei: G6 verlangt dann Sicherung, Restore-Probe und Widerrufbuch-Probe ohne Ausnahme sowie `NACHHOL-GO` für `v4-r1` |
| Entwurf der Freigabedatei | [vorlagen/v4-r1.freigabe.ENTWURF.json](vorlagen/v4-r1.freigabe.ENTWURF.json) (Stand Kopf `cc12237a`, G8 16 und G9 11 Einträge): `null` an allen Stellen, die der Betreiber liefert, auch beim `grund` der sieben Sicherheits- und Datenbefunde (Tabelle „Einzelannahme“). Der Entwurf liegt bewusst nicht unter `docs/acc45/releases/`, weil das Werkzeug dort jede frühere Fassung auswertet (E15, frühere Kandidaten). Der Betreiber rechnet die G8/G9-Liste am endgültigen Schnitt mit `node werkzeug/release-kandidat.mjs` nach, prüft jeden Eintrag, füllt die Felder und bringt die Datei als `docs/acc45/releases/v4-r1.freigabe.json` per PR nach `main` (Code-Owner-Freigabe des Inhabers, E14) |
| Status | Paketstatus, Statusberichte und `freigabeBereit` bleiben wahr. Ein Testrelease ist keine fachliche Abnahme und keine Marktfreigabe; eine Annahme in der Freigabedatei macht kein Paket fertig |

**Einzelannahme der sieben Sicherheits- und Datenbefunde (Entwurf `v4-r1`, Stand Kopf `cc12237a`).** Diese Befunde nimmt der Betreiber nicht durch bloßes
Füllen der `null`-Felder an: Er bewertet jede Zeile einzeln und schreibt Risiko und Gegenmaßnahme in den `grund` seines Eintrags (die Einträge in
`akzeptiertePakete` und `akzeptierteBefunde` zu ABN-A2 und WP-14c tragen denselben `null`-Grund). Die Spalten fassen nur den vorhandenen SSOT-Befund
zusammen (`docs/acc45/work-packages.json`, Feld und Dokument je Zeile genannt); sie sind keine neue Bewertung und keine Betreiberentscheidung.

| ID | Risiko (Kurzfassung aus dem SSOT-Befund) | Gegenmaßnahme (laut SSOT) | Betreiber entscheidet | Fundstelle |
|---|---|---|---|---|
| ABN-S2 | Flut aus ca. 45 Herkünften sperrt Betreiber-Neuanmeldung und Einladungseinlösung, bei ca. 134 Herkünften auch Leitungen mit gültigem Code; vorbestehend, Einstufung Mittel, in Produktion `274bfa0` schwerer | kein Fix vorhanden; Bewertung empfiehlt TEILWEISE: Annahme für Pilot Form I nur mit S2-d und S2-e, S2-b vor Pilot Form II, S2-a als eigenes Paket (Vorschlag, keine Betreiberentscheidung) | Annahme ja/nein, einzeln begründet | `work-packages.json` ABN-S2 (Titel, Notiz); `SICHERHEITSBEWERTUNG-ABN-A2-S2.md` |
| ABN-S2-b | Einlösen (`POST /api/einladung/annehmen`) hat keine eigene Bremsart und füllt `anmelden:gesamt` | eigene Art für das Einlösen (Vorschlag der Bewertung: je Herkunft wie anmelden, Gesamt 200 je 300 s), Grenzwerte erst nach Messung und Betreiberentscheidung; verbindlich vor Pilot Form II und vor kommerziellem Betrieb; nicht umgesetzt | Annahme ja/nein, einzeln begründet | `work-packages.json` ABN-S2-b (Titel, Akzeptanz); `SICHERHEITSBEWERTUNG-ABN-A2-S2.md` Abschnitte 4.5 und 7 |
| ABN-S2-de | Auflagen für Pilot Form I offen: Alarm auf `anmelden gebremst (gesamt)`, Betriebsregel „frische Betreibersitzung vor Eingriffen“, Proxy-Vertrauensliste `CENTRIC_VERTRAUTE_PROXYS` | Betreiberhandlung mit Nachweis: Alarm oder tägliche Auswertung eingerichtet (Lesenachweis), Betriebsregel schriftlich bestätigt, `CENTRIC_VERTRAUTE_PROXYS` in der Betriebsumgebung korrekt gesetzt (nur die feste Adresse des Proxys) | Annahme ja/nein, einzeln begründet | `work-packages.json` ABN-S2-de (Titel, Akzeptanz); `SICHERHEITSBEWERTUNG-ABN-A2-S2.md` Abschnitte 2, 7, 7.1 |
| ABN-A2 | Einladungsbremse: Kernfehler (Leitung konnte sich aussperren) in #534 und #536 behoben und gemergt; Rest R-A2-1R und Punkte aus PR #277 offen; Sicherheitsbewertung vom Betreiber nicht bestätigt | Bestätigung der Bewertung oder Annahme durch den Betreiber (G9 gibt ABN-A2 sonst erst bei INTEGRATED/DONE frei); PR #277 bleibt offen und angehalten | Annahme ja/nein, einzeln begründet | `work-packages.json` ABN-A2 (Notiz); `SICHERHEITSBEWERTUNG-ABN-A2-S2.md` |
| K4-P1 | ohne Schwärzungs-Wrapper `werkzeug/k4-bericht.mjs` darf kein K4-Bericht den lokalen Rechner verlassen (Datenschutz); Wrapper nicht umgesetzt, Paket zurückgestellt | K4 Pfad 0: kontrollierter Neustart mit sauberem Bestand, kein Altbestandsbericht für `v4-r1`; Echtdaten nur in gesondert abgesicherter lokaler Umgebung, nie an KI-Dienste, öffentliche Runner, Cloud-Dienste oder öffentliche Repo-Bereiche | Annahme ja/nein, einzeln begründet | `work-packages.json` K4-P1 (Notiz, Nachtrag 2026-11-25); `ENTSCHEIDUNGSLISTE.md` Nachtrag 2026-11-25 (b) |
| WP-07b | Restpunkt N-07b-1: echter 500 nach dem Schreiben unter Last ist auf Staging/VPS nicht geprüft; sechs Szenarien der Akzeptanz sind einzeln belegt, Status bleibt REVIEW (kein PR-Beleg für den Direkt-Merge) | Last-500-Prüfung auf Staging/VPS (Stufe `stagingGeprueft`, offen); alternativ Annahme in `akzeptierteBefunde` | Annahme ja/nein, einzeln begründet | `work-packages.json` WP-07b (Notiz); `wp07b-nachweis.md` |
| WP-14c | Restrisiken: Alteintrag mit leerer Pause zählt still mit 0; gespeicherte negative Pause zählt als Mehrarbeit; eigene Ansichten ohne Kennzeichnung; der Prüffall sperrt weder Abschluss noch Lohnexport (DATEV-CSV ohne Marke); 24-h-Einsatz (F6/H4) offen | Kennzeichnung „zur Prüfung“ an vier Stellen, ungültige Pausen beim Speichern abgewiesen (422 `PAUSE_UNGUELTIG`) (PR #368); Entscheidungen 2026-11-29: F6a keine Sonderfunktion in V4.0, F6b und F2 Option A; Textvorschlag für die Annahme in `ENTSCHEIDUNGSLISTE.md` Abschnitt E (keine Betreiberentscheidung) | Annahme ja/nein, einzeln begründet | `work-packages.json` WP-14c (Notiz); `wp14c-nachweis.md` |

## Anhang A — Vorschlag Workflow-Härtung (REL-2, nur Text)

**Stand 2026-11-30:** A.1, A.2 (mit Digest-Abgleich gegen die Freigabedatei) und A.4 liegen als Patch und Vollfassung mit
Strukturtest unter [`workflow-patches/rel-2/`](workflow-patches/rel-2/README.md) bereit; der Betreiber übernimmt sie (A.3 nicht enthalten).

Nicht umgesetzt. Umsetzung nur in einem **eigenen PR** mit Sicherheitsreview, weil `.github/workflows/deploy.yml` den
Produktionsweg steuert. Zeilenangaben: `deploy.yml` auf `integration/release-v4` @ `014c86ab`.

**A.1 Parallele Läufe.** Heute hat nur der Job `vps` eine Concurrency-Gruppe (`deploy.yml:209-211`). Vorschlag: eine
Gruppe für den ganzen Workflow, damit auch zwei Bau-Läufe nicht gleichzeitig `latest` schreiben:

```yaml
concurrency:
  group: auslieferung-${{ github.ref }}
  cancel-in-progress: false
```

Der Job `vps` behält `group: produktion`. Auf dem VPS sollten `ruecksprung.sh` und `abschalten.sh` dieselbe Sperre
`.deploy.lock` nehmen wie `deploy.sh` (`deploy.sh:143-151`); heute nehmen sie keine. Ausnahme: der Aufruf aus
`deploy.sh` selbst (Sperre schon gehalten, Kennzeichen über die Umgebung).

**A.2 Gate-Job vor `vps`.** Neuer Job `release-gate` mit `needs: [pruefung, sicherheit]`, `permissions: contents: read,
checks: read, pull-requests: read, packages: read`. Er ruft das Werkzeug auf und bricht bei Exit ≠ 0 ab. `vps`
bekommt `needs: [pruefung, sicherheit, release-gate]`. Neue Eingaben `kandidat` (Bild-Commit), `basis` (voriger
Release-Commit) und `release_id` (Pflicht bei `ausliefern`). Wichtig: `--kandidat` ist der **Bild-Commit**, nicht
`$GITHUB_SHA` (der Lauf startet auf `main` mit Liste und Freigabedatei; G10 prüft, dass dazwischen nur diese Pfade
liegen). Der Job heißt `release-gate`; G1 nimmt ihn aus (`eigeneChecks`). Eingaben gehen über `env:`, nie direkt
als `${{ inputs.* }}` in `run:` (Schutz vor Einschleusung).

```yaml
  release-gate:
    needs: [pruefung, sicherheit]
    if: ${{ inputs.ausliefern }}
    runs-on: ubuntu-latest
    permissions: { contents: read, checks: read, pull-requests: read, packages: read }
    env:
      KANDIDAT: ${{ inputs.kandidat }}
      BASIS: ${{ inputs.basis }}
      DIGEST: ${{ inputs.digest }}
      RELEASE_ID: ${{ inputs.release_id }}
      GH_TOKEN: ${{ github.token }}
    steps:
      - uses: actions/checkout@<gepinnt>
        with: { fetch-depth: 0, persist-credentials: false }
      - uses: actions/setup-node@<gepinnt>
        with: { node-version: "22" }
      - name: Bildangaben (nur lesend)
        run: |
          set -euo pipefail
          [[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
          roh="$(docker buildx imagetools inspect "ghcr.io/${GITHUB_REPOSITORY}@$DIGEST" --format '{{json .}}')"
          jq -n --arg t "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --argjson roh "$roh" \
            '{abgefragtAm: $t, quelle: "docker buildx imagetools inspect", roh: $roh}' > bild-info.json
      - name: Release-Prüfung
        run: |
          node werkzeug/release-pruefung.mjs --kandidat "$KANDIDAT" --basis "$BASIS" --digest "$DIGEST" \
            --release-id "$RELEASE_ID" --bild-info bild-info.json \
            --nachweise "docs/acc45/releases/$RELEASE_ID/nachweise" > release-pruefung.json
      - uses: actions/upload-artifact@<gepinnt>
        if: always()
        with: { name: release-pruefung, path: release-pruefung.json }
```

Offen für REL-2: Format der Eingaben prüfen (`release_id` gegen das Muster, `kandidat`/`basis` als 40 hex), bevor sie
an das Werkzeug gehen; das Werkzeug prüft selbst noch einmal (`rev-parse --verify --end-of-options`).

**A.3 Smoke und Rückweg im Workflow.** `deploy.sh` macht Smoke und R0 schon selbst (`deploy.sh:474-519`, `:288-344`).
Ergänzung im Job `vps` nach dem SSH-Schritt: ein Abruf von außen über die Domain (`curl -sf https://<domain>/gesund`
und Sicherheitsköpfe), Ergebnis in die Job-Zusammenfassung. Schlägt er fehl: **kein** automatischer Rücksprung aus dem
Workflow — nur ein Fehlerstatus und ein Hinweis auf den Entscheidungsbaum (Produktionsweg §3.6). Begründung: Nach dem
ersten Start ist ein Rücksprung wegen W-4/W-5 meist verweigert, und der Forced Command erlaubt nur `deploy`.

**A.4 Bau nur aus `main`.** Job `bild`: `if: inputs.bauen && github.ref == 'refs/heads/main'` für Release-Bilder,
`provenance: mode=max` und `sbom: true` ausdrücklich setzen, Digest in die Job-Zusammenfassung schreiben. Das Tag
`latest` entfällt (Compose liest es nicht mehr, `deploy/compose.yml:27`).

**A.5 Keine Zeitpläne.** Keiner der Vorschläge fügt `schedule` oder `push` zu `deploy.yml` hinzu.
