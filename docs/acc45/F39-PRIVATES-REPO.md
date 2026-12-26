# F39 – Umstellung auf ein privates Repository (Vorbereitung)

Stand: 05.12.2026 · W195 · Grundlage: Betreiberentscheidung [2026-12-05 11:00](ENTSCHEIDUNG-BETREIBER-2026-12-05-1100.md), F39
samt verbindlicher Fassung.

**Nichts ist umgestellt.** Die Sichtbarkeit bleibt öffentlich, bis der Betreiber gesondert bestätigt. An Rulesets, Secrets,
Deploy-Keys und Actions-Einstellungen wurde nichts geändert. `gh` lief nur lesend. Es gab keinen Zugriff auf den VPS. Das
E-8-Bündel und `E8-SMARTPHONE-ANLEITUNG.md` sind unverändert. Was sie betrifft, steht hier als Entwurf für „nach E-8“.

Sensible Inhalte stehen in diesem Dokument nicht wörtlich. Angegeben sind nur Kategorie, Fundort und Empfehlung.

**Grundsatz:** Eine Privatisierung macht bereits öffentlich kopierten Code nicht rückwirkend vertraulich. Alles, was je in der
Historie stand, gilt als bekannt. Ein Zugangswert, der je dort stand, wird rotiert, nicht nur entfernt.

---

## Ergebnis in Kürze

| # | Thema | Befund | Folge der Umstellung |
|---|---|---|---|
| 1 | Sichtbarkeit | öffentlich, 0 Forks, 0 Stars, 0 Beobachter | — |
| 2 | Öffentliche Zugriffswege | Rohdatei-Abrufe (`raw.githubusercontent.com`, `github.com/…/raw`) und `git fetch` über HTTPS ohne Anmeldung in Inventur, Website-Auslieferung, VPS-Einrichtung, **E-8-Inventur** | brechen; Ersatz in §2 |
| 3 | Code auf den VPS | als Bild aus GHCR per Digest; das GHCR-Paket ist derzeit **öffentlich** (anonymer Abruf: 200) | bleibt unberührt, solange das Paket öffentlich bleibt (eigene Entscheidung) |
| 4 | GitHub Actions | sehr hoher Verbrauch: Stichprobe etwa 250–850 Läufe am Tag, 14–23 abrechenbare Minuten je Lauf | **das Freikontingent privater Repos wäre am ersten Tag erschöpft**; dann laufen die Pflicht-Checks nicht mehr, und Merges blockieren |
| 5 | Rulesets, Umgebung `produktion` | 3 aktive Rulesets mit 13 Pflicht-Checks; Umgebung `produktion` mit Pflicht-Prüfer | **planabhängig:** ohne passenden Plan in privaten Repos nicht durchgesetzt |
| 6 | Maschinenkonten, Schlüssel | kein Deploy-Key; 1 Mitwirkender (Maschinenkonto, Rolle Write, feingranulares Token); Umgebung `produktion`: 2 Secrets, 2 Variablen; 1 Repository-Variable | funktioniert privat weiter |
| 7 | Sonstige öffentliche Abhängigkeiten | keine Pages, keine Releases, keine Badges; 3 Tags | — |
| 8 | Historie | kein Zugangswert gefunden; Hinweise in §8 | keine Rotation nötig; 2 kleine Bereinigungen empfohlen |

**Empfohlene Reihenfolge:** erst E-8 abschließen; dann die Actions-Last senken (§4); dann den Plan klären (§5); dann die
Ersatzwege einführen (§2); erst danach umstellen (§9).

---

## 1. Sichtbarkeit (lesend über `gh`)

- `visibility: PUBLIC`, `isPrivate: false`. Eigentümer ist ein Benutzerkonto, keine Organisation.
- Forks 0, Stars 0, Beobachter 0. Pages aus, Downloads aus, Wiki aus, kein Template, keine Lizenzangabe.
- Zugriffe der letzten 14 Tage (Traffic-API): etwa 45 000 Klone, davon etwa 1 750 eindeutige. Seitenaufrufe: 40, davon 15
  eindeutige. Keine Verweisquellen.
  - Die Klone stammen ganz überwiegend aus Actions-Läufen und Agenten-Worktrees. Fremde Klone lassen sich davon nicht trennen,
    also gilt der Grundsatz oben.
- Der Plan des Kontos ist über das vorhandene Token nicht lesbar (fehlende Berechtigung). Prüfpunkt **B-1** in §9.

## 2. Öffentliche Zugriffswege

Gefunden mit `git grep` auf dem Stand des Zweigs, ohne Tests und Berichte. Jeder Weg ruft den Rohinhalt bzw. die Historie
**ohne Anmeldung** ab und bricht mit der Umstellung (404).

| Weg | Wo | Wer, wann | Ersatz |
|---|---|---|---|
| `raw.githubusercontent.com/…/<ref>/deploy/inventur-konsole.sh` mit Prüfsummen-Tor | `INVENTUR-KONSOLE.md` §2 und §7, Kopf von `deploy/inventur-konsole.sh`, **`E8-SMARTPHONE-ANLEITUNG.md` (Inventur 1)**, erzeugt von `werkzeug/inventur-konsole-bauen.mjs` (`RAW`) | Betreiber als root in der IONOS-Remotekonsole; bei E-8 und bei jeder Inventur | E1 oder E2 |
| `github.com/…/raw/<commit>/deploy/inventur-install.sh` mit Prüfsumme | `VPS-ZUGANG-EINRICHTUNG.md` (zweimal), erzeugt von `werkzeug/inventur-install-bauen.mjs` (`REPO_ROH`) | Betreiber, einmalige Einrichtung des Inventurzugangs | E1 |
| `raw.githubusercontent.com/…/deploy/inventur.sh`, `inventur-sammler.sh`, `inventur-lesen.sh` | `VPS-ZUGANG-EINRICHTUNG.md` | Betreiber, Einrichtung bzw. Ersatzweg | E1 |
| `raw.githubusercontent.com/…/website/dist/centric-website-dist.tgz` | `deploy/website/DIST-QUELLE.txt`; Allowlist in `deploy/website/website-konsole.sh`; `deploy/website/dist-bauen.md`; `docs/DEPLOY-HAUPTWEBSITE.md` | Betreiber, Auslieferung der Hauptwebsite | E3 (geht heute schon: lokales Archiv) |
| `git fetch --depth 1 https://github.com/…/dienstplaner.git <KOPF>` | `docs/DEPLOY-HAUPTWEBSITE.md` (Klon der Auslieferungsskripte auf dem VPS) | Betreiber, Auslieferung der Hauptwebsite | E3 |
| `git fetch --depth 1 origin <rev>` **ohne Anmeldedaten** | `werkzeug/synthetischer-altbestand.mjs`, Tests `be1-konto-widerrufbuch`, `be2-a1-zweiter-faktor`, `em6-rollback-codes`, `k4-heuristik-zaehler`; in CI mit `persist-credentials: false` (Job `pruefen-a`) | Actions, bei jedem Lauf | E4 |
| `ghcr.io/rinats-png/dienstplaner@sha256:…` | `deploy/compose.yml`, `deploy.sh`, `freigabe-lib.sh`, Inventur, `BEREITSTELLUNG.md` | VPS bei jeder Auslieferung (`docker pull` per Digest) | unberührt, solange das Paket öffentlich ist (§3) |
| `github.com/restic/restic/releases/…` | Workflows, `BETRIEB-SICHERUNG.md`, Einmaleinrichtung | fremdes öffentliches Projekt | unberührt |
| Links `github.com/rinats-png/dienstplaner/settings/…`, `/rules/…` | Betreiberanleitungen | Betreiber, angemeldet im Browser | unberührt |

Kein Weg steht im `Dockerfile`, in der Website-Quelle (`website/`) oder in Badges.

### Ersatzwege (Entwürfe, nicht angewendet)

- **E1 – Kopie vom eigenen Rechner mit Prüfsummen-Tor (bevorzugt, wenn SSH geht).**
  - Auf dem Laptop im Arbeitsstand des freigegebenen Commits, dann auf dem VPS:

    ```
    git -C ~/dienstplaner checkout --detach <commit>
    scp ~/dienstplaner/deploy/inventur-konsole.sh admin@<vps>:/tmp/ik.sh
    # auf dem VPS:
    sha256sum /tmp/ik.sh | grep -q '^<64 Hex>' && bash /tmp/ik.sh; rm -f /tmp/ik.sh
    ```

  - Dieselbe Prüfsumme wie heute, nur aus einer lokal kopierten Datei. Es entstehen keine neuen Zugangsdaten. Der Ladeweg
    ändert sich, der geprüfte Inhalt nicht.
  - Abweichung von der Inventur-Regel „keine Datei“: Die Datei liegt nur bis zum Ende des Laufs in `/tmp`.
- **E2 – Remotekonsole ohne SSH: Abruf mit Anmeldung, befristet.**
  - Ein feingranulares Token: nur dieses Repository, nur `Contents: read`, Ablauf nach 1 Tag. Abruf über die API, das Token
    kommt nie ins Argument und nie in die Historie:

    ```
    read -rs T; s=$(printf 'header = "Authorization: Bearer %s"\n' "$T" | curl -fsSL -K - -H 'Accept: application/vnd.github.raw' "https://api.github.com/repos/rinats-png/dienstplaner/contents/deploy/inventur-konsole.sh?ref=<ref>"); unset T
    ```

  - Danach das Tor wie bisher (`sha256sum | grep -q … && bash -c "$s"`).
  - Nachteil: ein zusätzliches, kurzlebiges Leserecht. Nur, wenn E1 nicht geht.
- **E3 – Website.** `website-konsole.sh` nimmt schon heute ein lokales Archiv an (`bash website-konsole.sh /root/centric-website-dist.tgz`)
  und prüft es gegen `DIST-SHA256.txt`.
  - Das Archiv kommt per `scp` vom Laptop.
  - Die Skripte kommen als Bündel statt per öffentlichem Klon:
    - auf dem Laptop: `git bundle create centric.bundle <KOPF>`, dann `scp`;
    - auf dem VPS: `git init -q /root/cs && git -C /root/cs fetch /root/centric.bundle <KOPF> && git -C /root/cs checkout --detach FETCH_HEAD`.
  - Danach wie bisher `ERWARTETER_KOPF=<KOPF> bash /root/cs/deploy/website/website-konsole.sh`. Das Pinning auf den Commit
    bleibt.
  - Die Allowlist für `raw.githubusercontent.com` in `website-konsole.sh` und `DIST-QUELLE.txt` wird danach leer bzw. entfernt.
- **E4 – CI-Abruf alter Stände.** In den Jobs, die Altstände brauchen, die Historie beim Checkout mitnehmen. Dann findet
  `cat-file -e` den Commit, und es gibt keinen `git fetch`:

  ```diff
         - uses: actions/checkout@11d5960a… # v4.4.0
           with:
             persist-credentials: false
  +          fetch-depth: 0
  ```

  - Betrifft `pruefen-a`. Die Werkzeuge rufen `git fetch` nur auf, wenn der Commit fehlt.
  - Lokal ändert sich nichts.

**Für „nach E-8“ vorbereitet, nicht angewendet:** In `E8-SMARTPHONE-ANLEITUNG.md` (Inventur 1–3) und `INVENTUR-KONSOLE.md`
§2 bzw. §7 ersetzt E1 (oder E2) den Ladebefehl. Prüfsumme und Blöcke 2 und 3 bleiben, die Zeichenzählung von Block 1 wird neu
berechnet. Dazu kommen die Generatoren `inventur-konsole-bauen.mjs` und `inventur-install-bauen.mjs` (Konstante für den
Ladeweg) und ihre Pins in den Tests. Das Bündel ist eingefroren (Tag `e8-buendel-2026-12-05`). Die Umstellung kommt deshalb
erst nach E-8.

## 3. Wie der Code auf den VPS kommt

- Die **Anwendung** kommt nur als Bild:
  1. `deploy.yml` (manuell) baut, prüft und lädt das Bild mit dem `GITHUB_TOKEN` nach GHCR.
  2. Die Auslieferung geht per SSH mit festem Host-Schlüssel an den erzwungenen Befehl `deploy <digest>`.
  3. `deploy/deploy.sh` holt genau diesen Digest (`docker pull`).
  - Auf dem VPS gibt es keinen Klon und kein `git pull`.
- Das **GHCR-Paket ist öffentlich.** Ein anonymer Abruf der Tag-Liste liefert 200. Der VPS braucht deshalb heute kein
  `docker login`. Die Sichtbarkeit eines Pakets ist von der des Repositorys getrennt und bleibt bei der Umstellung, wie sie ist.
  **Prüfpunkt B-2:** nach der Umstellung erneut anonym prüfen.
- **Folge:** Das öffentliche Bild enthält den Server- und Oberflächencode. Wer den Code vertraulich halten will, muss auch das
  Paket privat stellen. Das ist eine **eigene Entscheidung**, nicht Teil von F39. Dann braucht der VPS bei jedem `docker pull`
  eine Leseberechtigung (`read:packages`), entweder als dauerhaftes Token auf dem VPS oder je Auslieferung befristet über die
  Auslieferung. Das ist eine neue Zugangsart und fällt unter den Schutz der Zugangsdaten (eigene Vorlage).
- **Skripte** (Inventur, Website, Einrichtung) kamen bisher öffentlich (§2), künftig über E1, E2 oder E3.
- Die **Sicherung** (restic, Ziel außer Haus) hängt nicht am Repository.

## 4. GitHub Actions und Kosten

- **Workflows:** `pruefung.yml`, `sicherheit.yml`, `lieferkette.yml` und `betrieb-deploy.yml` laufen bei **jedem Push auf
  jeden Zweig** (`branches: ["**"]`) und bei Pull-Requests. Dazu kommen `betrieb-sicherung.yml` (Pfadfilter),
  `lieferkette.yml` (wöchentlich), `deploy.yml`, `staging-gate.yml` und `lasttest.yml` (manuell), außerdem Dependabot.
  Läufer: `ubuntu-latest` bzw. `ubuntu-24.04`.
- **Messung** (lesend über die API, Stichproben):
  - Läufe pro Tag: 244 bis 848. Am 04.12. waren alle 848 Läufe Pushes auf Arbeitszweige, keiner auf `main` oder die
    Integration und keiner aus einem Pull-Request.
  - Abrechenbare Minuten (Jobdauer je Job aufgerundet), je 50 Läufe: 1 141 Minuten (04.12.) bzw. 701 Minuten (30.11.), also
    etwa 14 bis 23 Minuten je Lauf.
  - Schätzung: etwa 3 500 bis 19 000 Minuten am Tag.
- **Öffentliche Repos:** Standard-Läufer kostenlos. **Private Repos:** ein monatliches Freikontingent je nach Plan (laut
  GitHub-Dokumentation einige tausend Minuten), darüber Abrechnung je Minute oder Stopp bei einem Ausgabenlimit von 0.
  Kontingent und Preis vor der Umstellung im Konto nachsehen (B-1).
  - Ohne Gegenmaßnahme ist das Kontingent am ersten Tag verbraucht.
  - Danach gilt eins von beiden: Es laufen hohe Kosten auf, oder die Läufe stoppen. Dann fehlen die 13 Pflicht-Checks, und
    kein Pull-Request ist mehr mergebar.
- **Gegenmaßnahme (Entwurf A1, nicht angewendet):**
  - Pushes nur noch für `main` und `integration/release-v4`; Arbeitszweige werden über Pull-Requests geprüft. Der Volllauf
    der Arbeitszweige läuft ohnehin lokal (Koordinator).
  - Dazu `concurrency` mit Abbruch überholter Läufe.

  ```diff
   on:
     push:
  -    branches: ["**"]
  +    branches: ["main", "integration/release-v4"]
     pull_request:
  +concurrency:
  +  group: ${{ github.workflow }}-${{ github.ref }}
  +  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
  ```

  - Gilt für `pruefung.yml`, `sicherheit.yml`, `lieferkette.yml` und `betrieb-deploy.yml`. Die Pflicht-Checks hängen an
    Pull-Requests und bleiben damit erhalten.
  - Erwartung: von Hunderten auf einige Dutzend Läufe am Tag. Nach einer Woche neu messen (Skript wie oben), vor der
    Umstellung.
  - Es bleibt eine Kostenentscheidung des Betreibers: ein höheres Kontingent bzw. ein Ausgabenlimit.

## 5. Rulesets, Branch-Schutz, Umgebung

- **Aktiv:**
  - `CENTRIC-main-protection` (Standardzweig): Löschen und Force-Push verboten, PR-Pflicht, 13 Pflicht-Checks.
  - `CENTRIC-integration-protection` (`integration/release-v4`): dieselben Regeln und Checks.
  - `CENTRIC-main-operator-update`: Update-Regel auf `main`, Ausnahme für eine Repository-Rolle.
  - Klassischer Branch-Schutz: keiner (404).
- **Planabhängigkeit** (laut GitHub-Dokumentation; vor der Umstellung im Konto prüfen):
  - Rulesets und Branch-Schutz gelten mit GitHub Free nur in **öffentlichen** Repositories. In privaten braucht es Pro (oder
    Team bzw. Enterprise).
  - Mit Free bleiben die Rulesets nach der Umstellung stehen, werden aber **nicht durchgesetzt**. PR-Pflicht,
    Force-Push-Verbot und die Pflicht-Checks fielen dann still weg.
- **Umgebung `produktion`:** Zweigregel und **Pflicht-Prüfer**. Umgebungen und vor allem Pflicht-Prüfer sind in privaten
  Repos stärker planabhängig als Rulesets. Fällt der Pflicht-Prüfer weg, liefe `deploy.yml` (ausliefern) **ohne Freigabe**.
  **Prüfpunkt B-3** vor der Umstellung; ohne passenden Plan nicht umstellen.
- **Secret Scanning und Push-Schutz** sind auf GitHub aus. Privat wären sie kostenpflichtig. Die eigene Schranke
  `geheimnisse` (`werkzeug/sicherheit/geheimnisse.mjs`, Pflicht-Check) bleibt wirksam.

## 6. Maschinenkonten, Schlüssel, Berechtigungen (nur Existenz und Art)

| Art | Befund | privat |
|---|---|---|
| Mitwirkende | Eigentümer (Admin) und ein Maschinenkonto (Rolle Write, feingranulares Token nur für dieses Repository, Einmaleinrichtung A4) | unverändert |
| Deploy-Keys | keine | — |
| Repository-Secrets | keine | — |
| Repository-Variablen | 1 (Schalter für das Staging-Gate) | unverändert |
| Umgebung `produktion` | 2 Secrets (SSH-Schlüssel und Host-Schlüssel für die Auslieferung), 2 Variablen (Ziel und Benutzer) | Secrets bleiben; Umgebung planabhängig (§5) |
| Webhooks, Apps | keine Webhooks; installierte Apps über dieses Token nicht lesbar | — |
| Actions-Rechte | alle Actions erlaubt; Standard-Token nur lesen; Actions darf keine PRs freigeben | unverändert |
| `GITHUB_TOKEN` für GHCR | Push in `deploy.yml`, Login in `staging-gate.yml` (stdin) | unverändert |
| Agenten-Zugriff (lokal) | `gh` mit dem Konto des Eigentümers | unverändert, solange angemeldet |

## 7. Doku- und Downloadlinks, sonstige öffentliche Abhängigkeiten

- Keine GitHub Pages, keine Releases, keine Badges, keine Lizenzdatei. 3 Tags (unter anderem das E-8-Bündel).
- Die Links in Betreiberanleitungen zu Einstellungen, Rulesets und Umgebung funktionieren privat weiter (angemeldet).
- `website/` verweist nicht auf das Repository. Die Website liegt auf dem eigenen VPS (Caddy).
- Externe Downloads aus fremden öffentlichen Projekten (restic-Releases, npm, Docker-Basis per Digest) bleiben unberührt.
- `actions/checkout` und weitere Actions sind per Commit gepinnt und öffentlich. Unberührt.

## 8. Historie

Geprüft wurden alle 5 346 lokal erreichbaren Commits (`git log --all -p -U0`, nur hinzugefügte Zeilen, ohne
`package-lock.json` und Binärdateien). Dazu die 7 Pull-Request-Köpfe, die an keinem Zweig mehr hängen: 8 Commits, über
`refs/pull/*/head` geholt, ohne neue Refs. Außerdem Dateinamen (`.env`, Schlüssel- und Zertifikatsdateien, Dumps, Archive)
und Commit-Metadaten.

Muster: private Schlüssel, Tokens bekannter Anbieter (GitHub, Cloud, Chat, KI-Anbieter), TOTP-URIs und Base32-Geheimnisse,
Zuweisungen an Passwort-, Token-, Pfeffer- oder Verwaltervariablen, Zugangscodes in CENTRIC-Form, IBAN, Telefonnummern,
E-Mail-Adressen außerhalb reservierter Domains, öffentliche IPv4-Adressen. Werkzeug: Bordmittel (`git`, Python-Standardbibliothek).
Treffer wurden nur als Fundort erfasst.

| Kategorie | Fundort (Datei · Commit) | Einordnung | Empfehlung |
|---|---|---|---|
| Private Schlüssel (Kopfzeile) | 2 Testdateien (`inventur-install.test.js` · b8e67edd, `intelligence-leck.test.js` · 9c3a0919) | nur die Kopfzeile als Prüfmuster für Filter, kein Schlüssel | unkritisch |
| Cloud-Zugangsschlüssel | `s6-betreiberblatt.test.js` · 2e57165a | erfundener Wert im Dokumentationsformat, Prüfmuster | unkritisch |
| TOTP-Geheimnisse und -URIs | 6 Testdateien (z. B. `zweifaktor.test.js` · dde2b796) | synthetische Prüfgeheimnisse | unkritisch |
| Zuweisungen an Geheimnisvariablen | 46 Dateien, davon 17 außerhalb der Tests (Werkzeuge, Beispiel-`.env`, Vorlagen, Design-Referenzen) | durchweg Prüfwerte, Zufallswerte zur Laufzeit, Dateipfade, Konstantennamen oder Platzhalter; kein Produktionswert | unkritisch |
| Zugangscodes in CENTRIC-Form | 78 Dateien, fast nur Tests; dazu 2 Design-Referenzen (f9910223, 7224b93e) | synthetisch bzw. Attrappen | unkritisch |
| Zugangsdaten-Dateien (`.env`, Schlüssel, Dumps) | keine (nur `.env.example`) | — | — |
| Öffentliche IPv4 und interner Hostname des Produktions-VPS | `docs/CENTRIC-AUFTRAG.md` · 3085d901 (noch im Stand); `docs/PRODUCTION-DEPLOY-REPORT.md` · c4443d6b; Hostname zusätzlich in `deploy/inventur-install.sh`, `docs/acc45/INVENTUR-KONSOLE.md`, `docs/UEBERGABE-STAND-2026-12-03.md` | Die Adresse ist über das DNS der Domain ohnehin öffentlich. Hostname, SSH-Alias und Benutzername erleichtern nur die Aufklärung. | unkritisch, keine Rotation. **Entfernen** aus den aktuellen Dokumenten empfohlen (Platzhalter `<vps>`), nach E-8 |
| E-Mail-Adressen in Commit-Metadaten | Autor- und Committer-Adressen bei zwei privaten Anbietern (rund 5 100 Commits) | personenbezogen, seit jeher öffentlich | unkritisch für die Vertraulichkeit (die Historie umzuschreiben wäre unverhältnismäßig). Künftig die noreply-Adresse von GitHub verwenden |
| E-Mail-Adressen in Demodaten | `src/App.jsx` · 2131442d, 89d4528f; `docs/acc45/IMP-1-NACHWEIS.md` · ae6fb925 | erfundene Demobetriebe, teils mit echt existierenden Domains | **entfernen bzw. ersetzen** durch reservierte Domains (`example.org`, `.invalid`) bei Gelegenheit |
| E-Mail in Code | `server/lib/provisionierung.mjs` · ea3c52e7 | Beispiel für eine Normalisierungsregel | unkritisch |
| Telefonnummer | `website/build.py` · ce33f941 | Impressumsangabe, gesetzlich öffentlich | unkritisch |
| IBAN | `src/lib/fachlogik.js` · 8c93457e u. a. | Platzhalter aus Nullen | unkritisch |
| Eingecheckte Worktree-Verweise | `.claude/worktrees/…` · 41f1e39f | Gitlinks auf lokale Agenten-Worktrees, ohne Inhalt | unkritisch |

**Ergebnis:** In der Historie steht kein Zugangswert der Produktion, kein Schlüssel, kein Token und kein echtes TOTP-Geheimnis.
Eine Rotation ist nicht nötig. Die Prüfung ist musterbasiert. Echte Namen in Freitext erkennt sie nicht sicher. Eine
Stichprobe der Demodaten zeigte erfundene Personen.

**Nicht geprüft:** Inhalte, die nur in GitHub-Objekten außerhalb des Repositorys liegen (PR-Kommentare, Issues,
Actions-Protokolle und -Artefakte). Actions-Protokolle sind bei öffentlichen Repos öffentlich. Ihre Aufbewahrung lässt sich
nach der Umstellung verkürzen. Ein eigener Prüfpunkt B-4 bleibt optional.

## 9. Umstellungsplan

**Voraussetzungen (alle erfüllt, sonst nicht umstellen):**

1. E-8 ist abgeschlossen. Das Bündel nutzt einen öffentlichen Rohabruf (Inventur).
2. **B-1, Plan:** Rulesets und Umgebung mit Pflicht-Prüfer werden in privaten Repos durchgesetzt; das Actions-Kontingent ist
   bekannt; ein Ausgabenlimit ist gesetzt.
3. A1 (Push-Trigger, §4) ist gemergt, und eine Woche Messung zeigt einen Verbrauch innerhalb des Kontingents.
4. E4 (`fetch-depth: 0` in `pruefen-a`) ist gemergt. E1 bzw. E3 sind in die Anleitungen übernommen. Die Generatoren und Pins
   sind nachgezogen.
5. Die Sichtbarkeit des GHCR-Pakets ist bewusst entschieden (§3). Empfehlung für den ersten Schritt: öffentlich lassen, damit
   die Auslieferung unverändert bleibt.

**Reihenfolge am Tag der Umstellung:**

| Schritt | Wer | Prüfpunkt |
|---|---|---|
| 1. Kein Lauf von Auslieferung, Staging-Gate oder Website offen | Koordinator | `gh run list --status in_progress` leer |
| 2. Sichtbarkeit privat | **Betreiber** (Bestätigung und Klick bzw. Befehl) | `gh repo view --json visibility` → `PRIVATE` |
| 3. Rulesets durchgesetzt | Koordinator (lesend) | Testzweig: Force-Push auf `main` abgelehnt; `gh api …/rulesets` unverändert aktiv |
| 4. Umgebung `produktion` | Koordinator (lesend) | `gh api …/environments/produktion` zeigt `required_reviewers` |
| 5. Pflicht-Checks laufen | Koordinator | ein PR mit allen 13 Checks grün |
| 6. GHCR | Koordinator | anonymer Abruf wie vorher (200, wenn öffentlich gelassen); `deploy.yml` im Trockenlauf (`--trocken`) |
| 7. Rohabruf gesperrt | Koordinator | anonymer Abruf einer Rohdatei → 404, also erwartet; die Ersatzwege E1 und E3 einmal trocken |
| 8. Verbrauch | Koordinator | nach 24 h und nach 7 Tagen: Minuten innerhalb des Kontingents |

**Betreiberhandlung (nur diese):** die gesonderte Bestätigung, dann entweder

- im Browser: *Settings → General → Danger Zone → Change repository visibility → Make private*, oder
- `gh repo edit rinats-png/dienstplaner --visibility private --accept-visibility-change-consequences`.

Dazu vorher B-1: Plan und Ausgabenlimit im Konto nachsehen bzw. setzen.

**Rückweg** (zurück auf öffentlich): `gh repo edit rinats-png/dienstplaner --visibility public --accept-visibility-change-consequences`
bzw. derselbe Klick.

- Danach gehen wieder: Rohabrufe ohne Anmeldung (Inventur, Website, E-8-Wortlaut), Rulesets und Umgebung unabhängig vom Plan,
  Actions-Minuten kostenlos.
- Es geht nichts verloren, was heute besteht: Stars und Beobachter (beide 0), Forks (0).
- Die Ersatzwege E1, E3 und E4 bleiben gültig und schaden öffentlich nicht.
- Was einmal privat war, wird mit der Rückkehr wieder öffentlich, auch alles seitdem Hinzugekommene. Vor dem Rückweg also die
  Historie seit der Umstellung nach §8 prüfen.

**Abbruchgründe nach der Umstellung (dann sofort Rückweg):**

- Rulesets oder Pflicht-Prüfer werden nicht durchgesetzt.
- Pflicht-Checks starten nicht (Kontingent).
- Die Auslieferung kommt nicht an das Bild.
