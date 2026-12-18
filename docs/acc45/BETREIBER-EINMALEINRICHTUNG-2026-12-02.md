# Betreiber-Einmaleinrichtung (Stand 2026-12-02)

Ersetzt die 16 Schritte der `BETREIBER-AKTIONSLISTE.md` für den Weg zum ersten Live-Deployment. Keine Zugangsdaten in dieser Datei.
Alles hier ist Vorschlag, nichts wurde geändert. Quellen: Rulesets und Check-Läufe live gelesen, `deploy.yml`, `staging-gate.yml`,
`BETREIBER-BRANCHSCHUTZ.md`, `RELEASE-PROZESS.md`, `IONOS-BESTANDSPRUEFUNG.md`, `BETRIEB-SICHERUNG.md`.

## 0. Entscheidungen (4 Stück, Empfehlung zuerst)

| Nr | Frage | Empfehlung |
|---|---|---|
| E1 | Welche Identität arbeitet für Claude? | Maschinenkonto `centric-dev-bot` mit feingranularem Token **ohne** Administration (A4). Dann sind Vier-Augen für Kontroll-Pfade echt (Autor ≠ Inhaber) und Claude kann Schutzregeln nicht ändern. |
| E2 | Sicherungsziel ohne neue Kosten? | Erstwechsel: restic-Repository lokal auf dem VPS + vorhandene IONOS Cloud Backup (Acronis) sichert den Ordner (Abschnitt 3). Danach Lenovo per sftp über Tailscale. |
| E3 | Erstwechsel-Ausnahme Widerrufbuch-Probe (RELEASE-PROZESS §8) | Ja, schriftlich: „Ausnahme für `v4-r1` vor T0 wird akzeptiert.“ |
| E4 | Umgebung `produktion`: Pflicht-Prüfer? | Beim ersten Wechsel **an** (ein Tippen auf dem Smartphone). Nach erfolgreichem Wechsel **aus**; Schutz bleibt: nur Branch `main`, Digest-Pflicht, Forced Command, Freigabeliste auf dem VPS. |

## 1. GitHub – Zielbild „Option C“ und die einmaligen Einstellungen

Ist-Stand (live gelesen): Repository öffentlich, Konto vom Typ „User“. Rulesets, Required checks, Code-Owner-Review und Umgebungen sind dort
bereits aktiv → der Plan genügt, es ist keine Planänderung nötig.

| Ruleset | Heute | Problem |
|---|---|---|
| `CENTRIC-main-protection` (28069917) | PR Pflicht, **1 Freigabe**, Code-Owner, letzte Push-Freigabe, Bypass leer | 1 Freigabe + Autor = Inhaber ist unlösbar; **keine** Pflicht-Checks |
| `CENTRIC-main-operator-update` (28417099) | Regel `update` auf `main`, Bypass nur Rolle Administrator im Modus „Pull request“ | Nur Administratoren können `main` bewegen; ein Maschinenkonto kann nie mergen |
| `CENTRIC-integration-protection` (28416842) | PR Pflicht, 0 Freigaben, Code-Owner | **keine** Pflicht-Checks |

Zielbild: PR-Pflicht bleibt; 13 CI-Checks werden technisch Pflicht (nur von GitHub Actions, `integration_id` 15368); gewöhnliche PRs brauchen 0 Freigaben;
PRs auf Kontroll-Pfade (`.github/`, `deploy/`, `Dockerfile`, `werkzeug/release-*`, `pruefungen/release-*`, Release-Dateien, CODEOWNERS) brauchen
weiter die Freigabe des Inhabers (Code-Owner-Review). Force-Push und Löschen bleiben verboten, Bypass-Liste bleibt leer.

**A1. `main` lockern und Checks erzwingen** – https://github.com/rinats-png/dienstplaner/rules/28069917 → *Edit*
- *Require a pull request*: **Required approvals 1 → 0**; **„Require approval of the most recent reviewable push“ aus**.
  Angelassen: *Dismiss stale approvals*, *Require review from Code Owners*, *Require conversation resolution*.
- *Add rule* → **Require status checks to pass** → *Add checks* (Quelle GitHub Actions), diese 13:
  `pruefen-a` `pruefen-b` `pruefen-c` `browser-abnahme` `abhaengigkeiten` `geheimnisse` `interne-pruefung` `muster` `bild-scan`
  `caddy-vorlage` `shellcheck` `compose` `skripte`.
  *Require branches to be up to date*: **aus**. Alle 13 liefen auf Schnitt 429a69a… grün (belegt).
  **Nicht** eintragen: `sicherung` (läuft nur bei bestimmten Pfaden und würde sonst jeden PR blockieren).
- Bypass-Liste leer lassen. *Restrict deletions* und *Block force pushes* bleiben an. Speichern.

**A2. ZURÜCKGEZOGEN (siehe Abschnitt 9): Gate E14 verlangt die `update`-Regel auf `main`; Ruleset 28417099 bleibt bestehen.** Ursprünglicher Text: Operator-Update-Sperre entfernen – https://github.com/rinats-png/dienstplaner/rules/28417099 → *Delete ruleset*.
Ersatz sind PR-Pflicht, Pflicht-Checks und Code-Owner-Review aus A1. Vorher A1 speichern.

**A3. Integration: Checks erzwingen** – https://github.com/rinats-png/dienstplaner/rules/28416842 → *Edit* → *Add rule* → *Require status checks to pass* mit denselben 13 Checks; sonst unverändert.

**A4. Zugang für Claude (E1)**
1. https://github.com/rinats-png/dienstplaner/settings/access → `centric-dev-bot` mit Rolle **Write** (nicht Admin/Maintain).
2. Als `centric-dev-bot` angemeldet: https://github.com/settings/personal-access-tokens/new → *Resource owner* `centric-dev-bot`, *Only select repositories* → `dienstplaner`,
   Ablauf 90 Tage. Rechte: Contents **R/W**, Pull requests **R/W**, Workflows **R/W**, Actions **R/W**, Checks **R**, Commit statuses **R**, Metadata **R**.
   **Administration: keine. Environments/Secrets/Variables: keine.**
3. Token nie im Chat. Ich fordere ihn über das sichere Formular an (`request_credential`); alternativ später lokal auf dem Lenovo per `gh auth login`.

**A5. Einmalig prüfen** – https://github.com/rinats-png/dienstplaner/settings/actions → *Workflow permissions*: **Read repository contents** (Standard nur lesen).

Wirkung / Grenzen (ehrlich):
- Sicherheitskritische Änderungen an Freigabekontrollen, CI-Kriterien, Berechtigungen: Pfade per CODEOWNERS geschützt (Autor ≠ Inhaber, echte zweite Identität);
  Rulesets, Umgebungen, Secrets nur mit Administration, die das Maschinenkonto nicht hat.
- Restrisiko (so schon dokumentiert, BETREIBER-BRANCHSCHUTZ §6a): `package.json`-Testskripte, `server.mjs` und `server/lib/schalter.mjs` sind keine Kontroll-Pfade; ein ausgehöhltes Skript würde nur durch CI-Tests und Review begrenzt.
- „Require extra approval for unattributed changes“ bleibt an (läuft auf der Integration mit 0 Freigaben bereits). Zeigt PR #739 nach A1 weiter „blockiert“,
  meldest du mir den exakten Text; dann ist dies der erste Verdächtige (Autor-E-Mails `rinat.schmidt@yahoo.com` in 38 Commits).
- Kein Schritt gaukelt eine unabhängige Genehmigung vor: eine zweite Claude-Prüfung ersetzt keine GitHub-Freigabe.

Danach (ich): PR #739 auf „Ready for review“, Merge mit Kopf-Pin `--match-head-commit 429a69a140c176147940f85934a90ccdda5836a2`.
Auf `main` existiert noch keine CODEOWNERS-Datei, daher wird beim ersten Release-PR keine Code-Owner-Review erzwungen (Entscheidung 2026-11-30, Weg C).
Der Schnitt enthält noch `.claude/commands/design-aufspielen.md` und das alte `CLAUDE.md`; die Bereinigung (#740) liegt auf der Integration und folgt per Kleinst-PR direkt danach.

## 2. Release-Kandidat

v4-r1f bleibt: `main` (37121797…) ist Vorfahr von S; 40/40 Check-Läufe grün; die 2 Commits, die die Integration seither mehr hat (#740), ändern nur
`CLAUDE.md`, `design/README.md` und archivierte Prozessdateien, nichts am Image. **Kein neuer Schnitt.**

## 3. Sicherung und Wiederherstellung ohne Zusatzvertrag

Befund (aus `IONOS-BESTANDSPRUEFUNG.md`, Stand 2026-11-29): IONOS Cloud Backup (Acronis, Starter 100, 7 €/Monat) ist **bereits eingerichtet** (22.11.); Object Storage ist abgewählt.
Cloud Backup bietet kein sftp/S3-Ziel für restic; ein VPS-Snapshot hält nur 1 Stück 3 Tage. Die Skripte akzeptieren jedes restic-Ziel (`RESTIC_REPOSITORY`).
G6 liest nach meiner Lektüre die Statusdateien (`letzte-erfolgreiche.json` mit `snapshot_id`, `probe-status.json`), nicht den Speicherort.

| Option | Zusatzkosten | Bewertung |
|---|---|---|
| O3 restic lokal auf dem VPS, Ordner wird von der vorhandenen Acronis-Sicherung mitgenommen | 0 € | schwächer als Object Lock (gleiches Konto, Angreifer auf dem VPS erreicht das Repo); aber echte Kopie außerhalb des VPS und sofort machbar. **Empfehlung für den Erstwechsel.** |
| sftp auf den Lenovo über Tailscale | 0 € | gute Trennung; Lenovo muss ≤ 26 h erreichbar sein (G6). Sobald Lenovo und Tailscale stehen. |
| IONOS Object Storage, Bucket mit Object Lock | 0,007 €/GB/30 Tage (Quelle IONOS-Bestandsprüfung, von dir zu bestätigen); bei 10 GB ≈ 0,07 €/Monat | stärkste Lösung (Unveränderlichkeit). Nur mit Vertrag; aktuell nicht freigegeben. Datenmenge mit `du -sh data` prüfen. |

## 4. Staging-Gate: was ist wirklich nötig

| Teil | Einstufung |
|---|---|
| E6/E7: Migrationsprobe W-1…W-9 und Widerrufbuch-Test S1–S6 am **exakten Digest** auf einem Wegwerf-Runner (`staging-gate.yml`, synthetische Daten, nichts Dauerhaftes) | **Unverzichtbar und billig.** Nur Variable `STAGING_GATE_AKTIV=true` und ein Lauf. Das ist die erlaubte isolierte Migrationsprüfung. |
| Dauerhafte Staging-VM (O2), Staging-Kadenz 12–24 h | historisch, entfällt |
| Probe K0–K11 auf einer Kopie (F-4/F-5) | wahrscheinlich ersetzt durch E6/E7; ob `release-pruefung.mjs` sie erzwingt, belegt erst der Gate-Lauf – melde ich dann |

Variable setzen: https://github.com/rinats-png/dienstplaner/settings/variables/actions → *New repository variable* `STAGING_GATE_AKTIV` = `true`.

## 5. Die 16 Schritte neu geordnet

| Alt | Klasse | Neu |
|---|---|---|
| 1 Umgebung `produktion` | unverzichtbar, nur Betreiber | B1 unten |
| 2 VPS Ist-Stand | unverzichtbar, nur Betreiber | Block R |
| 3 `.env`, `zustand/` | unverzichtbar | Block K |
| 4 Forced-Command-Schlüssel, Secrets | unverzichtbar, einmalig | Block Z |
| 5 Staging-Variable | unverzichtbar | Abschnitt 4 |
| 6 Sicherung, Restore-Probe | unverzichtbar (Datenerhalt) | Abschnitt 3 + Block S |
| 7 Autor-Problem | historisch/ersetzt | A1–A4 |
| 8 Merge Kandidat | automatisch (ich) | nach A1 |
| 9 Bild bauen, Digest, Trivy | automatisch (ich) per `deploy.yml`, sobald Actions-Zugriff geht; sonst ein Tippen „Run workflow“ | – |
| 10 Listen-PR, 12 Freigabedatei-PR | Vier-Augen bleiben beim ersten Wechsel (Kontroll-Pfade), von `centric-dev-bot`, ein Tippen Freigabe | später automatisieren (Vorschlag unten) |
| 11 Staging-Nachweis | automatisch (ich), Runner | – |
| 13 Betriebsdateien auf den VPS | unverzichtbar, Prüfsummen aus zweitem Kanal | Block D (nach Listen-PR) |
| 14 Endprüfung | automatisch (ich) | – |
| 15 Auslieferung | automatisch (ich) nach Tippen in `produktion` (E4) | – |
| 16 Smoke/Abnahme | automatisch (ich) | – |

Vorschlag für später (nach dem ersten erfolgreichen Wechsel, eigener Owner-PR, nicht jetzt): VPS-Freigabeliste aus `main` mit Digest-/Provenienzprüfung synchronisieren
und G2/G3/G8/G9-Annahmen als Sammelbelege statt Einzelquittungen führen. Damit entfallen Block D und die Listen-/Freigabe-PR-Freigaben pro Release.

## 6. VPS-Befehle (Termius, Benutzer `admin`, Verzeichnis `/opt/apps/centric-dienstplanung`)

Regel: Blöcke R und S-Prüfung ändern nichts. K und Z ändern reversibel (Kopie vorher). P ist Produktion und läuft nur über den Workflow.

### R – lesend (ändert nichts), Ausgabe ohne Werte an mich
```bash
cd /opt/apps/centric-dienstplanung && ls -la
docker compose ps
docker inspect --format '{{.Name}} {{.Image}}' $(docker compose ps -q)
grep -oE '^[A-Za-z_][A-Za-z0-9_]*=' .env | tr -d '=' | sort
grep -E '^IMAGE_(DIGEST|TAG)=' .env | sed 's/=.*/=<gesetzt>/'
stat -c '%n %U:%G %u:%g %a' zustand data 2>&1
df -h . | tail -1; du -sh data 2>/dev/null
tail -5 FREIGEGEBENE-IMAGES.md
ssh-keygen -lf ~/.ssh/authorized_keys
systemctl list-units --type=service | grep -iE 'acronis|cyber|mms'
crontab -l 2>/dev/null | grep -iE 'sicherung|backup|git'
```

### K – reversibel
```bash
cd /opt/apps/centric-dienstplanung
cp -p .env .env.vor-$(date -u +%Y%m%dT%H%M%SZ)
# Im Editor ergänzen: CENTRIC_VERTRAUTE_PROXYS=<feste Adresse von Caddy> (docs/CADDY-UND-XFF.md §7)
# CENTRIC_DATENSCHUTZLAUF bewusst setzen (nicht „an“ ohne Entscheidung)
install -d -m 700 -o 1000 -g 1000 zustand      # nur falls fehlt
```

### S – Sicherung lokal (Option O3), dann prüfen
```bash
mkdir -p -m 700 ~/centric-sicherung ~/sicherung ~/sicherung-repo-ablage ~/.config/centric-sicherung ~/.local/bin
# restic gepinnt, Prüfsumme (BETRIEB-SICHERUNG 2.2)
cd /tmp && curl -fsSLO https://github.com/restic/restic/releases/download/v0.18.1/restic_0.18.1_linux_amd64.bz2
echo "680838f19d67151adba227e1570cdd8af12c19cf1735783ed1ba928bc41f363d  restic_0.18.1_linux_amd64.bz2" | sha256sum -c -
bunzip2 -c restic_0.18.1_linux_amd64.bz2 > ~/.local/bin/restic && chmod 755 ~/.local/bin/restic && ~/.local/bin/restic version
# Passwort erzeugen, NICHT anzeigen; Kopie in den Passwortmanager (cat nur im Termius-Fenster, nie weitergeben)
umask 077; head -c 32 /dev/urandom | base64 > ~/.config/centric-sicherung/restic-passwort
```
Danach Skripte und `env` nach `BETRIEB-SICHERUNG.md` §2.1 und §2.4–2.9 (Skripte aus einem geprüften Commit, `RESTIC_REPOSITORY=/home/admin/sicherung-repo-ablage`,
`RESTIC_PASSWORD_FILE` wie in `deploy/sicherung/env.beispiel`), dann:
```bash
~/centric-sicherung/sicherung-ausser-haus.sh && cat ~/sicherung/status.json
~/centric-sicherung/wiederherstellung-probe.sh && cat ~/sicherung/probe-status.json
```
Acronis: in der IONOS-Backup-Konsole den Ordner `~/sicherung-repo-ablage` in den Sicherungsplan aufnehmen (Verschlüsselung an, Rechenzentrum Europa, Aufbewahrung 7–14 Tage).

### Z – dauerhafter Deploy-Zugang (einmalig, Forced Command)
```bash
umask 077; mkdir -p ~/dk && cd ~/dk
ssh-keygen -t ed25519 -N '' -C deploy@github-actions -f deploy_ed25519
cp -p ~/.ssh/authorized_keys ~/.ssh/authorized_keys.vor-$(date -u +%Y%m%dT%H%M%SZ)
printf 'command="/opt/apps/centric-dienstplanung/deploy.sh --ssh",restrict %s\n' "$(cat deploy_ed25519.pub)" >> ~/.ssh/authorized_keys
ssh-keygen -lf ~/.ssh/authorized_keys          # alte Zeilen unverändert, eine neue
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub   # Host-Fingerabdruck notieren
ssh-keyscan -t ed25519 <DEPLOY_HOST>           # Zeile = Secret DEPLOY_KNOWN_HOSTS; Fingerabdruck muss gleich sein
cat deploy_ed25519                             # privater Schlüssel: kopieren, in GitHub einfügen (siehe B1)
```
Nach dem Eintragen in GitHub: `shred -u ~/dk/deploy_ed25519 && rm -rf ~/dk`. Rückweg: neue Zeile aus `authorized_keys` löschen (Kopie `.vor-…` daneben).

### D – Betriebsdateien (erst nach Listen-PR, Prüfsummen von mir aus zweitem Kanal)
Befehle exakt wie `BETREIBER-ANLEITUNG-ERSTRELEASE.md` §12.1 (Download aus festem Commit, `sha256sum` abgleichen, Kopie `.vor-<Zeit>`), dann `./deploy.sh <digest> --trocken`.

### P – Produktion
Nur über Actions → „Auslieferung“ (Digest Pflicht, Forced Command). Rückweg R0: `./abschalten.sh`; bei Fehler im Workflow `bei_fehler=r0` (Standard).

## B1. GitHub-Umgebung `produktion`
https://github.com/rinats-png/dienstplaner/settings/environments → *New environment* `produktion`:
*Required reviewers*: du (E4); *Allow administrators to bypass*: **aus**; *Deployment branches*: Selected → `main`.
*Environment variables*: `DEPLOY_HOST`, `DEPLOY_USER`. *Environment secrets*: `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`. Nie auf Repository-Ebene.
Alten Schreib-Deploy-Key prüfen und löschen/ersetzen: https://github.com/rinats-png/dienstplaner/settings/keys (Vorgehen `BETREIBER-ANLEITUNG-ERSTRELEASE.md` §5.1).

## 7. Reihenfolge für dich (Smartphone)
1. A1 (+A3) speichern → ich mergen #739 und starte Bild/Digest/Scan/Staging-Lauf.
2. B1, Block R (Ausgabe an mich), Block K, Block Z, Block S.
3. A4 (Konto + Token), A2 (nach A4).
4. Freigabe-Tippen für Listen-/Freigabedatei-PR (von `centric-dev-bot`) und in `produktion` für den Deploy-Lauf.

## 8. Abgleich mit der VPS-Bestandsaufnahme (2026-12-02, vom Betreiber gemeldet)

Vorhanden und damit **keine** offene Aufgabe mehr: Produktion auf 274bfa0 (healthy), Caddy healthy, `IMAGE_DIGEST` und `CENTRIC_VERTRAUTE_PROXYS` in `.env`,
`zustand/` und `data/` (700, uid 1000), `deploy.sh`/`digest-pruefen.sh`/`abschalten.sh`/`ruecksprung.sh`, restic, `~/centric-sicherung`, `~/sicherung`
(Änderung um 02:30 = passt zum täglichen Cron-Lauf), 219 GiB frei, 6,3 GiB RAM verfügbar. Entfällt damit: Block K (außer Wert-Kontrolle), restic-Installation aus Block S.

Offene Abweichungen (nur diese Prüfungen, alle lesend):
1. Sicherung: `cat ~/sicherung/status.json ~/sicherung/letzte-erfolgreiche.json ~/sicherung/probe-status.json` und
   `grep -E '^RESTIC_REPOSITORY=' ~/.config/centric-sicherung/*.env | sed -E 's#(://)[^/@]*@#\1***@#'` (nur Zielart/Host, keine Schlüssel) – zeigt Ziel, Alter ≤ 26 h, Restore-Probe ≤ 35 Tage.
2. `centric-staging-web` (Compose aus `deploy/staging-o2`) läuft bereits auf diesem VPS: `docker inspect centric-staging-web --format '{{.Config.Image}} {{range .Mounts}}{{.Source}} {{end}}'` –
   es darf **nicht** `/opt/apps/centric-dienstplanung/data` oder `zustand` einhängen. Als Voraussetzung des Live-Deployments ist es nicht nötig; Migrationsnachweis bleibt der Runner-Lauf.
3. `authorized_keys`: gibt es schon eine Zeile mit `deploy.sh --ssh`? (`grep -c 'deploy.sh --ssh' ~/.ssh/authorized_keys`) – dann Block Z überspringen und nur Secrets prüfen.
4. GitHub: Umgebung `produktion` und ihre Variablen/Secrets existieren? Von hier nicht lesbar (Proxy).

Stand GitHub (live gelesen): Rulesets noch unverändert (A1–A3 offen); `centric-dev-bot` hat bereits Schreibrecht (A4 Schritt 1 erledigt, es bleibt der Token).

## 9. Korrekturen nach Gate-Lektüre und Sicherungsbefund (2026-12-02)

**9.1 A2 ist zurückgezogen.** `vierAugenGruende` in `werkzeug/release-pruefung.mjs` (E14) verlangt ausdrücklich: `main` mit `update`-Regel und Code-Owner-Review
(auch `integration/release-v4`), CODEOWNERS allein beim Inhaber, und für den PR der Freigabedatei sowie die PRs der Pakete GATE-EW1/EW2 ein `APPROVED` des
Inhabers ≠ Autor auf dem letzten Kopf. Ruleset 28417099 bleibt also. Folge: auf `main` mergt nur ein Administrator im Modus „Pull request“ (dein Konto bzw. mein Token
als `rinats-png`), nicht das Maschinenkonto. Das trifft nur Release-Merges nach `main`; die laufende Entwicklung geht auf `integration/release-v4`
(keine `update`-Regel), dort kann `centric-dev-bot` nach grünen Pflicht-Checks selbst mergen. A1 und A3 bleiben unverändert gültig (E14 prüft nur Code-Owner-Review und `update`).
Zu klären im Gate-Lauf: Zählen die PRs von GATE-EW1/EW2 (laut SSOT `pr`) schon als freigegeben? Falls nicht, braucht jeder genau ein Tippen von dir.

**9.2 Sicherung/Restore: nichts einzurichten.** Gemeldet: restic 0.18.1, Skripte, Cron 02:30 UTC täglich und monatlich am 3. 04:15 UTC, letzte Sicherung 02.12. 02:30:02 ok (200 Dateien),
Restore-Probe 22.11. 10:33:39 ok, Daten 3,1 MB, lokal 22 MB, `g6-acronis-probe.json` vorhanden. Block S entfällt vollständig.
G6 (`g6Sicherung`) verlangt: Sicherung mit `snapshot_id`, `dateien > 0`, Alter ≤ 26 h; Restore-Probe mit `art: "wiederherstellungsprobe"`, `ergebnis: "ok"`, `abweichend: 0`,
`fehlend: 0`, Alter ≤ 35 Tage. Der Speicherort wird nicht geprüft. Die Monatsprobe am 3.12. 04:15 erneuert den Probe-Nachweis automatisch.
Noch offen ist nur die Verifikation des externen Ziels (Betreiber, lesend), und dass die beiden Statusdateien **kurz vor der Endprüfung** als Nachweise ins Repository kommen
(`docs/acc45/releases/v4-r1/nachweise/`, Pfad = Owner-Pfad, PR vom Maschinenkonto, ein Tippen Freigabe). Wegen der 26-h-Grenze lege ich den Termin so, dass die Endprüfung
innerhalb von 26 h nach dem 02:30-Lauf liegt. Die Dateien enthalten nur Zähler und IDs; zum Ablegen brauche ich ihren Inhalt:
`cat ~/sicherung/letzte-erfolgreiche.json ~/sicherung/probe-status.json` (bitte einfügen).

**9.3 Widerrufbuch-Ausnahme (geprüft: `RELEASE-PROZESS` §8, Runbook E1–E15, `g6Sicherung`).** Die fehlende `widerrufbuch-probe-status.json` ist **gewollt**: E10 verlangt, dass sie zusammen mit
der Ausnahme nicht existiert. Die Ausnahme gilt nur für `v4-r1`, nur vor dem ersten V4-Start (T0) und nur bis 2026-12-31 23:59:59 UTC; Sicherung und Restore-Probe bleiben Pflicht (E11).
Voraussetzungen, die erfüllbar sind: Basis `274bfa0…` (E2), Freigabeliste M `aktiv`/274bfa0 `vorherig` (E4), Staging-Nachweis S1–S6 am Digest ≤ 7 Tage (E6/E7, Runner-Gate),
M hat zwei Eltern, zweiter Elter S, Baum(M) = Baum(S) (E13), keine Platzhalter (E12), Quittung im festen Wortlaut (E8).
Pflichten **nach** T0 (Frist verbraucht die Ausnahme beim ersten V4-Start):
1. `t0.json` sofort nach dem Start (Formular Runbook 5.1) → Nachhol-PR, **Merge ≤ T0 + 12 h**; vor jeder weiteren Endprüfung muss er gemergt sein.
2. Widerrufbuch-Probe binnen 24 h nach T0, Nachweis im Repository binnen 48 h.
3. Widerrufbuch-Sicherung (`widerrufbuch-sicherung.sh`) braucht ein **eigenes** restic-Repository (nicht das der Ablage; das Skript bricht sonst ab). Das ist Konfiguration des vorhandenen Skripts
   (`widerrufbuch.env`, zweites Verzeichnis oder Ziel) und die Cron-Zeilen 17 \* \* \* \* und 45 4 5 \* \*; kein neues System, keine Kosten. Ziel nach deiner Verifikation (siehe 3-Optionen-Tabelle).
Ein Abbruch vor dem Start verbraucht die Ausnahme nicht (A-VOR); ein unklarer Startzustand ist NO-GO.

**9.4 Kritischer Deployment-Pfad (neu, nur noch tatsächlich offen):**
| # | Was | Wer | Stand |
|---|---|---|---|
| 1 | A1 + A3 (Ruleset-Einstellungen) | Betreiber | offen |
| 2 | Umgebung `produktion` inkl. Variablen/Secrets prüfen bzw. anlegen; Forced-Command-Zeile prüfen | Betreiber | Existenz ungeklärt |
| 3 | `STAGING_GATE_AKTIV=true` | Betreiber | offen |
| 4 | Externes Sicherungsziel lesend benennen (Zielart/Host) | Betreiber | in Prüfung |
| 5 | Token `centric-dev-bot` (A4), Entscheidungen E1/E3/E4 | Betreiber | offen |
| 6 | #739 ready, Merge mit Kopf-Pin | Claude | nach 1 |
| 7 | Bild bauen (`deploy.yml`), Digest, Trivy am Digest | Claude (sonst ein Tippen „Run workflow“) | nach 6 |
| 8 | Staging-Gate am Digest | Claude/Betreiber | nach 7 und 3 |
| 9 | Release-Unterlagen-PR(s): Liste, Freigabedatei, Nachweise (Bot-PR, Freigabe Inhaber; ggf. zu einem PR gebündelt, Gate-Lauf klärt) | Claude + 1 Tippen | nach 8 |
| 10 | Betriebsdateien auf den VPS (Block D, Prüfsummen zweiter Kanal) | Betreiber | nach 9 |
| 11 | Endprüfung Exit 0 (≤ 26 h nach dem Sicherungslauf) | Claude | nach 10 |
| 12 | Trockenlauf, dann Auslieferung, Freigabe in `produktion` (E4) | Claude + 1 Tippen | nach 11 |
| 13 | `t0.json`, Smoke, Live-Abnahme, Nachholpflichten 9.3 | Claude/Betreiber | nach 12 |
Entfallen gegenüber den 16 Schritten: Sicherungs-Einrichtung, restic, Sicherungsskripte, Cron, Block K, K0–K11-Probe auf Kopie (sofern das Gate sie nicht verlangt), Staging-VM, Autor-Workaround.

## 10. Bewertung restic lokal + Acronis (2026-12-02)

Gemeldet: Sicherung 02.12. 02:30:02 ok (200 Dateien, snapshot_id), Restore-Probe 22.11. ok (0 abweichend, 0 fehlend), Skript-Integrität 7/7, Acronis-Probe 22.11. 12:12:49 ok,
restic ohne identifiziertes externes Netzziel.
- **G6 (formal): erfüllt** (Felder und Fristen), Speicherort wird nicht geprüft.
- **Datenerhalt (sachlich): für den Erstwechsel tragfähig, wenn drei Dinge bestätigt sind:** (1) Der Acronis-Plan umfasst den ganzen Server (oder mindestens `data/`, `zustand/`, `.env`, restic-Repository, restic-Passwortdatei)
  und der **letzte Lauf** ist erfolgreich und jünger als 24–48 h; (2) Verschlüsselung an, Europa, Aufbewahrung 7–14 Tage (IONOS-BESTANDSPRUEFUNG §6.2); (3) restic-Passwort und `.env` (Pfeffer) liegen zusätzlich im Passwortmanager.
- **Bekannte Schwäche (dokumentiert, akzeptiert für den Erstwechsel):** keine Unveränderlichkeit (kein Object Lock), gleicher Anbieter und Konto; ein Image-Restore rollt `zustand/` zurück (§6.3) →
  nach jedem Image-Restore Anwendung gestoppt lassen und `data/` aus restic zurückholen. Spätere Stärkung ohne Vertrag: restic zusätzlich per sftp auf den Lenovo.
- **Vor der Auslieferung:** frische Sicherung von Hand (`~/centric-sicherung/sicherung-ausser-haus.sh`); `deploy.sh` sichert zusätzlich selbst vor dem Wechsel.

## 11. Aktuelle Aktionsliste (2026-12-02, nach Bestandsaufnahme; ersetzt 9.4)

Erledigt/belegt, keine Aufgabe mehr: Produktion 274bfa0 healthy; `.env`, `zustand/`, `data/`; Skripte (7/7 Prüfsummen); restic + Cron; Sicherung 02.12. ok; Restore-Probe 22.11. ok;
Acronis-Probe 22.11. 12:12:49 ok (192 gleich, 0 abweichend/fehlend/überzählig, healthy); `centric-staging-web` isoliert (`/opt/apps/centric-staging/data`, kein Produktionsmount);
Forced-Command-Zeile `deploy.sh --ssh` existiert genau einmal; `centric-dev-bot` hat Schreibrecht. Kein neuer Schlüssel nötig (Block Z entfällt).

Belegt von hier: die Rulesets sind noch unverändert; `deploy.yml` auf `main` enthält den Job `vps` (Umgebung `produktion`, nur `main`); der Job lief nie (alle Läufe `vps: skipped`).
Ob Umgebung und Secrets existieren, ist über den Proxy nicht lesbar. Prüfweg ohne Schlüsselneuerstellung und ohne Änderung: **Trockenlauf** (Abschnitt unten).

| # | Blocker | Wer | Aktion |
|---|---|---|---|
| 1 | GitHub-Freigabeblockade | Betreiber | A1 (Ruleset 28069917) + A3 (28416842): Freigaben 0, 13 Pflicht-Checks; 28417099 bleibt |
| 2 | Umgebung `produktion` | Betreiber | prüfen/anlegen: Required reviewers du, Admin-Bypass aus, Branch `main`; Variablen `DEPLOY_HOST`, `DEPLOY_USER`; Secrets `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` (nur anlegen, was fehlt) |
| 3 | Zugang verifizieren | Betreiber/Claude | Actions → Auslieferung → Run workflow, Branch `main`: bauen=aus, ausliefern=an, digest=<aktiver Digest aus der VPS-Liste, `tail FREIGEGEBENE-IMAGES.md`>, trocken=an, bei_fehler=r0. Erwartet: Plan, nichts geändert. Fehlertext nennt fehlende Variable/Secret |
| 4 | `STAGING_GATE_AKTIV=true` | Betreiber | Repository-Variable |
| 5 | Token `centric-dev-bot` + E1/E3/E4 | Betreiber | A4 Schritt 2 |
| 6 | Acronis: aktueller Lauf | Betreiber | Konsole: Plan umfasst Server/Repo/data/zustand/.env, letzter Lauf erfolgreich und jünger als 48 h |
| 7 | Nachweise | Betreiber | Inhalt von `letzte-erfolgreiche.json` und `probe-status.json` kurz vor der Endprüfung |
Danach Claude: #739 ready + Merge (Kopf-Pin), Bild bauen, Digest, Scan, Staging-Gate, Release-Unterlagen-PR, Endprüfung, Auslieferung, `t0.json`, Smoke.
