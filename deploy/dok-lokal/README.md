# Lokale Dokument-Sidecars (`clamav-lokal` & `ocr-lokal`) — `55-F7B` / `58`

Dieses Verzeichnis enthält die produktionsharten, minimalistischen und strikt prozessgetrennten Container-Definitionen für das optionale Compose-Overlay [`../compose.dok-lokal.yml`](../compose.dok-lokal.yml) (Profil `dok-lokal`).

> **WICHTIG — Freigabetore bleiben per Vorgabe geschlossen:**
> Das erweiterte Upload-Tor `ALTPLAN_UPLOAD_AN` (`CENTRIC_ALTPLAN_UPLOAD_AN`) wird seit App `#219` (`4cf31ac11`, [`../../server/lib/betreiber-freigaben.mjs`](../../server/lib/betreiber-freigaben.mjs)) **dynamisch** ausgewertet (Fail-Closed-Default **`false`**, Not-Aus via `CENTRIC_BETREIBER_FREIGABEN_NOTAUS=true` oder Snapshot) und ist strikt getrennt vom lokalen `0-€`-Weg `CENTRIC_ALTPLAN_UPLOAD_LOKAL` (Default ungesetzt/geschlossen). Weder diese Container-Abbilder noch [`../compose.dok-lokal.yml`](../compose.dok-lokal.yml) schalten `CENTRIC_ALTPLAN_UPLOAD_AN`, `CENTRIC_ALTPLAN_UPLOAD_LOKAL` oder `CENTRIC_DOK_DSFA_FREIGABE` frei. Ohne laufende Daemons fällt der Sidecar-Adapter-Hook ([`../../server/lib/intelligence/lokal-dokument/sidecar.mjs`](../../server/lib/intelligence/lokal-dokument/sidecar.mjs)) fail-closed auf `lokal_struktur` (`clamavAktiv: false`) zurück bzw. weist im strengen Modus (`failClosedOhneScanner: true`) jede Freigabe ab. Produktentscheidungen `E-26`: **Variante D** (`E26-A`: direkter Originalupload durch `leitung`/`planer`, keine verpflichtende Vorab-Schwärzung, keine wiederkehrende Bestätigungsmaske, sichtbarer Uploadhinweis gegen Art.-9-/Gesundheits-/Abwesenheitsdaten), **Variante C** (`E26-B`: automatische Verfügbarkeit für berechtigte Betriebe bei erfüllten Voraussetzungen, persistentes Ein-/Ausschalten durch Betriebsleitung, globaler & betriebsbezogener Betreiber-Notschalter), **E26-C** (sofortige Löschung nach Import/Abbruch/Befund, harte **24-Stunden-Obergrenze** für Originaldateien, **7 Tage** nur für inhaltsleere technische Verwerfungsnachweise). Vor jedem produktiven Einsatz mit echten Beschäftigtendaten muss die DSFA ([`../../docs/datenschutz/WP-E26-DSFA-ALTPLAN-LOKAL.md`](../../docs/datenschutz/WP-E26-DSFA-ALTPLAN-LOKAL.md), `WP:E-26`) abgeschlossen und vom Verantwortlichen/Betreiber persönlich unterzeichnet sein.

---

## 1. Architektur- & Lizenz-Isolation (kein GPL-Linking)

| Dienst | Quelle | Lizenz & Kopplung | Laufzeit-Benutzer | Interner Endpunkt (`dok-isoliert`) | Dateisystem & Egress |
|---|---|---|---|---|---|
| `clamav` (`centric-dok-clamav`) | [`clamav-lokal/Dockerfile`](clamav-lokal/Dockerfile) | ClamAV (`GPL-2.0`), reiner TCP-Sidecar (`zINSTREAM` / `zPING`), kein Linking in Node.js | `100:101` (`clamav`) | TCP `clamav:3310` (0 Host-Ports) | `read_only: true`, `/tmp` + `/run/clamav` als `tmpfs` (`noexec,nosuid,nodev`), `/var/lib/clamav:ro`, `CLAMAV_NO_FRESHCLAM=true`, `freshclam` entfernt, **0 Egress** |
| `ocr-lokal` (`centric-dok-ocr-lokal`) | [`ocr-lokal/Dockerfile`](ocr-lokal/Dockerfile), [`ocr-lokal/server.mjs`](ocr-lokal/server.mjs) | Node 22 (`MIT`) ruft Poppler (`GPL-2.0`: `pdfinfo`, `pdftoppm`), Tesseract (`Apache-2.0`, Sprachpaket `deu`) sowie im E-26-Sidecar-Ausbau `libheif-tools` (`heif-convert` für HEIC/HEIF) und `libwebp-tools` (`dwebp` für WebP; TIFF/BMP über Tesseract/Leptonica) strikt per `execFile` (`shell: false`) auf | `1000:1000` (`node`) | HTTP `http://ocr-lokal:8080/ocr` & `GET /health` (0 Host-Ports) | `read_only: true`, `/tmp` als `tmpfs` (`noexec,nosuid,nodev`) mit garantierter `finally`-Löschung, **0 Egress**, **0 Inhalts-/PII-Logs** |

*(Hinweis zu `OCR_ERLAUBTE_MIMES` und neuen Bilddecodern: Der E-26-Sidecar-Ausbau erweitert `OCR_ERLAUBTE_MIMES` auf `application/pdf,image/png,image/jpeg,image/webp,image/tiff,image/bmp,image/heic` (`libheif-tools`/`heif-convert`, `libwebp-tools`/`dwebp`, TIFF/BMP rein lokal ohne Gemini, `0 €`; CSV/XLSX laufen weiter über den separaten deterministischen Tabellenweg). Im Basisstand `a263dcbe8` stehen in `ocr-lokal/Dockerfile` und `compose.dok-lokal.yml` noch `application/pdf,image/png,image/jpeg`; der frische Sidecar-Rebuild inkl. der neuen Decoder ist **`OFFEN (NOT_RUN)`**.)*

Beide Sidecars hängen ausschließlich am internen Docker-Netz `dok-isoliert` (`internal: true`) ohne Internetzugang und veröffentlichen keinen Port auf dem Host.

---

## 2. Reproduzierbarer Offline-Build & Digest-Pinning

[`../compose.dok-lokal.yml`](../compose.dok-lokal.yml) erzwingt `pull_policy: never` sowie verpflichtende SHA-256-Digests über `${CLAMAV_DIGEST:?...}` und `${OCR_LOKAL_DIGEST:?...}`. Tags wie `:latest` werden vom Sicherheitsprüfer [`../../werkzeug/dok-sidecar-pruefung.mjs`](../../werkzeug/dok-sidecar-pruefung.mjs) abgewiesen.

### 2.1 Abbilder auf dem dedizierten Build-Host bauen

Beide `Dockerfile`-Definitionen referenzieren ihr Basisbild bereits per festem `@sha256:<64-Hex-Digest>`. Sind die Basisbilder auf dem Build-Host im lokalen Cache vorhanden, erfolgt der Bau vollständig offline mit `--pull=false`:

```bash
export SOURCE_DATE_EPOCH=1735171200

docker build --no-cache --pull=false \
  -t ghcr.io/rinats-png/clamav-lokal:lokal \
  deploy/dok-lokal/clamav-lokal

docker build --no-cache --pull=false \
  -t ghcr.io/rinats-png/ocr-lokal:lokal \
  deploy/dok-lokal/ocr-lokal
```

*(Beim erstmaligen Ziehen der gepinnten Basisbilder auf einem vernetzten Staging-/CI-Build-Host wird `--pull=false` weggelassen; Docker verifiziert dabei kryptografisch den im `FROM` hinterlegten SHA-256-Digest. Hinweis: Die `apk upgrade`-/`apk add`-Aufrufe in beiden Dockerfiles pinnen derzeit keine APK-Paketversionen; Alpine `3.21` liefert laut `OP15-B6` ClamAV `1.4.2` statt empfohlen `1.4.7` — vor dem nächsten Digest-Rebuild auf dem Build-Host prüfen und ggf. Basisbild/Paketstände aktualisieren und pinnen.)*

> **Rebuild-Pflicht nach `#1038` (`8780b9a88`, `2026-12-30`) und E-26-Decoder-Ausbau:** Ältere Sidecar-Builds vor `#1038` (z. B. Stand `4ffb255a2` vom `27.12.`) enthalten weder `MaxScanTime 25000` / `AlertExceedsMax yes` / `setze_bool()` (`clamav-lokal`) noch `OCR_MAX_RENDER_BYTES=67108864`, `OCR_MAX_SEITE_PX=12000`, `OCR_MAX_PIXEL=64000000` und die Polyglot-/SOF-/200-DPI-Guards (`ocr-lokal`) und dürfen **nicht** mehr gepinnt werden. Für den E-26-Produktivbetrieb ist ein frischer Rebuild inkl. `libheif-tools` (`heif-convert`), `libwebp-tools` (`dwebp`), TIFF-/BMP-Unterstützung und erweiterter `OCR_ERLAUBTE_MIMES` erforderlich (`OFFEN / NOT_RUN`).

### 2.2 Offline-Transfer, `#1038`-Konfig-Prüfung & Registry-Digest ermitteln

**Variante A — Gepinnter Registry-Push (GHCR):**

```bash
CLAMAV_DIGEST="$(docker inspect --format='{{index .RepoDigests 0}}' ghcr.io/rinats-png/clamav-lokal:lokal | cut -d@ -f2)"
OCR_LOKAL_DIGEST="$(docker inspect --format='{{index .RepoDigests 0}}' ghcr.io/rinats-png/ocr-lokal:lokal | cut -d@ -f2)"

# Format- & #1038-Paritaetspruefung vor dem Eintragen in .env (ohne Container-Start):
for d in "$CLAMAV_DIGEST" "$OCR_LOKAL_DIGEST"; do
  printf '%s\n' "$d" | grep -Eq '^sha256:[0-9a-f]{64}$' || { echo "FEHLER: ungueltiger Digest: $d" >&2; exit 1; }
done
clam_env="$(docker image inspect --format '{{json .Config.Env}}' ghcr.io/rinats-png/clamav-lokal:lokal)" \
  || { echo "FEHLER: clamav-lokal Image nicht inspizierbar" >&2; exit 1; }
for kv in 'CLAMD_CONF_MaxScanTime=25000' 'CLAMD_CONF_AlertExceedsMax=yes'; do
  printf '%s\n' "$clam_env" | grep -Fq "\"${kv}\"" \
    || { echo "FEHLER: #1038-ENV fehlt in clamav-lokal: ${kv}" >&2; exit 1; }
done
ocr_env="$(docker image inspect --format '{{json .Config.Env}}' ghcr.io/rinats-png/ocr-lokal:lokal)" \
  || { echo "FEHLER: ocr-lokal Image nicht inspizierbar" >&2; exit 1; }
for kv in 'OCR_MAX_RENDER_BYTES=67108864' 'OCR_MAX_SEITE_PX=12000' 'OCR_MAX_PIXEL=64000000'; do
  printf '%s\n' "$ocr_env" | grep -Fq "\"${kv}\"" \
    || { echo "FEHLER: #1038-ENV fehlt in ocr-lokal: ${kv}" >&2; exit 1; }
done
```

Auf dem Zielhost werden die Abbilder vorab exakt per Digest gezogen (`docker pull ghcr.io/rinats-png/clamav-lokal@${CLAMAV_DIGEST}`), sodass der spätere Betrieb mit `pull_policy: never` keinerlei Registry-Kontakt benötigt.

**Variante B — Air-Gapped-Archivtransport (`docker save` / `docker load`):**

```bash
docker save ghcr.io/rinats-png/clamav-lokal:lokal -o clamav-lokal.tar
docker save ghcr.io/rinats-png/ocr-lokal:lokal -o ocr-lokal.tar
sha256sum clamav-lokal.tar ocr-lokal.tar > dok-lokal-artefakte.sha256

# Auf dem Zielsystem nach Prüfsummenkontrolle:
sha256sum -c dok-lokal-artefakte.sha256
docker load -i clamav-lokal.tar
docker load -i ocr-lokal.tar
```

In der `.env` auf dem Zielsystem werden ausschließlich geprüfte `sha256:<64-Hex-Zeichen>`-Werte hinterlegt (`CLAMAV_DIGEST` und `OCR_LOKAL_DIGEST`).

---

## 3. Offline-Bereitstellung der ClamAV-Signaturdatenbank (`clamav-db`)

Da `centric-dok-clamav` kein Netz nach außen besitzt (`dok-isoliert` mit `internal: true`), `CLAMAV_NO_FRESHCLAM=true` erzwingt und `/usr/bin/freshclam` im Abbild entfernt ist, werden Virensignaturen **niemals** aus dem Sidecar heraus geladen:

1. **Separater Signatur-Abruf außerhalb des Sidecars:** Auf einem getrennten Update-Host oder in einem dedizierten, zeitlich begrenzten Host-Wartungsjob ohne Zugriff auf Mandantendaten werden die offiziellen Datenbankdateien (`main.cvd` bzw. `main.cld`, `daily.cvd` bzw. `daily.cld`, `bytecode.cvd` bzw. `bytecode.cld`) bezogen und vollständig **Zero-`sigtool`** (ohne Host-`sigtool`, ohne `sudo`) mittels [`../../werkzeug/clamav-db-pruefen.mjs`](../../werkzeug/clamav-db-pruefen.mjs) (optional ergänzend per luftisoliertem Container-`clamscan --version -d <staging-verzeichnis>`) fail-closed auf Integrität und Frische geprüft.
2. **Atomare Bereitstellung mit Leserechten für `100:101`:**
   ```bash
   node werkzeug/clamav-db-pruefen.mjs --verzeichnis /pfad/zu/geprueften-signaturen --max-alter-tage 7 --json
   install -d -m 0755 deploy/clamav-db.neu
   install -m 0644 /pfad/zu/geprueften-signaturen/*.c[vl]d deploy/clamav-db.neu/
   # mv -T auf ein vorhandenes, nicht leeres Verzeichnis scheitert (ENOTEMPTY): altes zuerst mit Zeitstempel wegrotieren
   [ -d deploy/clamav-db ] && mv deploy/clamav-db "deploy/clamav-db.alt-$(date -u +%Y%m%dT%H%M%SZ)"
   mv deploy/clamav-db.neu deploy/clamav-db
   # Der Bind-Mount hält das alte Verzeichnis: Sidecar neu starten
   docker restart centric-dok-clamav
   ```
3. **Schreibgeschützte Einbindung (`:ro`):** [`../compose.dok-lokal.yml`](../compose.dok-lokal.yml) bindet `./clamav-db:/var/lib/clamav:ro` nur lesend ein. Fehlt beim Containerstart eine der 3 Pflichtfamilien (`main`, `daily`, `bytecode`), liegt eine Familie doppelt (`.cvd` + `.cld`) oder ohne gültigen `ClamAV-VDB:`-Kopf (`> 512` Bytes, kein Symlink) unter `/var/lib/clamav` vor, bricht `clamd-start.sh` sofort fail-closed mit Exit-Code `1` ab.

### 3.1 Offizieller Offline-CVD-Spiegel- & Versorgungsplan (`O-3`)

Grundlage sind die offiziellen ClamAV-Dokumentationen ([Private Mirror Setup](https://docs.clamav.net/appendix/CvdPrivateMirror.html), [Signature Database Updates](https://docs.clamav.net/manual/Usage/SignatureManagement.html)). Der Produktiv-Sidecar selbst führt **nie** `freshclam` aus und besitzt keinen Internetzugang (`dok-isoliert` mit `internal: true`).

| Strategie | Werkzeug auf dem Update-Host | Dateitypen | Bandbreite & Eignung |
|---|---|---|---|
| **Variante A (empfohlen bei mehreren Hosts/VPS)** | `cvdupdate` (Python >= 3.6, offizielles ClamAV-Paket) | `.cvd` + inkrementelle `.cdiff`-Patches | Reproduziert die offizielle CDN-Struktur lokal hinter einem internen HTTP-Server; schützt vor `database.clamav.net`-Rate-Limits |
| **Variante B (einfacher Einzel-Host-Spiegel)** | `freshclam` auf separatem Update-Host (`CompressLocalDatabase yes`) | Vollständige `.cvd`/`.cld`-Dateien (`main`, `daily`, `bytecode`) | Kein Patch-Mirror nötig; Clients prüfen per HTTP-Range-Request |
| **Variante C (vollständig air-gapped)** | Manueller Transfer von einem geprüften Online-Host auf Staging-Verzeichnis | `main.cvd`, `daily.cvd`, `bytecode.cvd` | Höchste Netztrennung; erfordert manuellen/geplanten Prüf- und Rotationsprozess |

**Konfigurations- und Rate-Limit-Vorgaben (offizielle ClamAV-Regeln):**

- **Interne Clients mit `freshclam`** (nur falls künftig ein Update-Host nachgelagert wird, **niemals** im `clamav-lokal`-Sidecar): `PrivateMirror http://<interner-spiegel>` statt `DatabaseMirror`; in vollständig abgeschotteten Netzen zusätzlich `DNSDatabaseInfo no` (schaltet DNS-TXT-Abfragen ab und nutzt HTTP-Range-Requests) sowie bei Voll-DB-Spiegeln ohne `.cdiff` `ScriptedUpdates no`.
- **CDN-Richtlinien (`database.clamav.net`):** HTTP `429 Too Many Requests` / `403 Forbidden` greifen bei zu häufigem Abruf (> 1×/Stunde), unkoordinierten Cloud-IPs oder End-of-Life-(EOL-)Versionen von ClamAV/`freshclam`. Ausnahmen auf dem öffentlichen CDN werden nicht gewährt; DNS-Prüfungen erfolgen über `current.cvd.clamav.net`.
- **Kryptografische Integritätsprüfung & Frische ohne Host-`sigtool` / ohne `sudo` (`O-3` / `L-06`):** Das Zero-Dependency-Werkzeug [`../../werkzeug/clamav-db-pruefen.mjs`](../../werkzeug/clamav-db-pruefen.mjs) ersetzt bzw. ergänzt `sigtool --info` auf Hosts ohne installiertes `clamav`-Hostpaket: Es prüft für alle 3 Pflichtdatenbanken (`main`, `daily`, `bytecode`) deterministisch den 512-Byte-`ClamAV-VDB:`-Header (9 Felder inkl. Version, Signaturen, F-Level, MD5, `<dsig>`, Builder, Konsistenz `<build_time>` ↔ `<stime>` mit `|Δ| <= 60 s`), die Zukunftssperre und `daily`-Frische (`> 4` Tage Warnung, `> 7` Tage Fail-Closed-Abbruch Exit `1` — unabhängig von manipulierbarer Datei-`mtime`) sowie bei `.cvd` `gzip`-Magic an Offset `512`, exakten MD5-Hash über `bytes[512..EOF]` und Streaming-Entpackbarkeit des TAR-Archivs im Speicher. Optional startet `--container-image` zusätzlich die native Ladeprobe luftisoliert im gepinnten Sidecar-Abbild. Vor jeder Rotation im Staging-Verzeichnis:
  ```bash
  STAGING="/pfad/staging"
  # 1. Zero-Dependency-Prüfung (512-Byte-VDB-Header, <stime>-Frische <= 7d, Gzip+MD5+TAR-Stream)
  node werkzeug/clamav-db-pruefen.mjs --verzeichnis "$STAGING" --max-alter-tage 7 --json

  # 2. Optionale luftisolierte native Ladeprobe im gepinnten Sidecar-Abbild (ohne Host-sigtool, ohne sudo, --network=none)
  node werkzeug/clamav-db-pruefen.mjs \
    --verzeichnis "$STAGING" \
    --max-alter-tage 7 \
    --container-image "ghcr.io/rinats-png/clamav-lokal@${CLAMAV_DIGEST}" \
    --json

  # 3. Sicherstellen, dass auf dem Zielhost kein Freshclam-/Daemon-Dienst laeuft (0 Egress)
  systemctl is-enabled clamav-freshclam.service clamav-daemon.service 2>&1 || true
  ```
  *(Maßgeblich für das tatsächliche Signaturalter ist ausschließlich `<stime>` / `<build_time>` aus dem 512-Byte-`ClamAV-VDB:`-Header — wie auch bei `sigtool --info` — und niemals die beim Kopieren veränderbare Datei-`mtime`.)*
- **Atomare Rotation & Laufzeit-Frischeüberwachung (`> 4 d` Warnung, `> 7 d` Sperre):** Nach erfolgreicher Zero-`sigtool`-Prüfung erfolgt der Wechsel atomar (wie oben via `clamav-db.neu` → `mv` → `docker restart centric-dok-clamav`, weil Bind-Mounts sonst auf das alte Inode zeigen). Nur die letzten 2 `clamav-db.alt-*`-Stände aufbewahren. Ein täglicher Host-Check überwacht das `<stime>`-Alter von `daily.c[vl]d` (Warnung ab `> 4 Tage`, harte Sperre / Alarm ab `> 7 Tage`, übereinstimmend mit `CLAMAV_DB_MAX_ALTER_TAGE=7` in `RUN-DOK-LOKAL-DEPLOY-W113-2026-12-26.sh`). Optional kann dem App-Container das Signaturverzeichnis schreibgeschützt (`:ro`) über `CENTRIC_CLAMAV_DB_DIR` (Default leer) für die Laufzeit-Frischeprüfung (`> 4 d` Warnung, `> 7 d` Sperre) bekannt gemacht werden.

---

## 4. Verifikationsschritte

### 4.1 Statische & vertragliche Prüfung (ohne Docker-Daemon, ohne Netz)

```bash
# 1. Compose-Isolationsinvarianten, dynamische EICAR-Ablehnung & Offline-CVD/CLD-Prüfer
node werkzeug/dok-sidecar-pruefung.mjs --compose deploy/compose.dok-lokal.yml --overlay
node werkzeug/clamav-db-pruefen.mjs --verzeichnis deploy/clamav-db --max-alter-tage 7 --json

# 2. Dockerfile-, OCR-Server-, P1-Schalter- & DSFA-Vertragstests ausführen
npx vitest run --maxWorkers=1 \
  pruefungen/surge-w39-dok-sidecar-docker.test.js \
  pruefungen/prod37-dok-lokal-p1.test.js \
  pruefungen/wave27-ops-dok-fixes.test.js \
  pruefungen/wave28-altplan-ocr.test.js \
  pruefungen/wave30-dok-ocr.test.js
```

> **Overlay-Hinweis (`centric-dp-web` ohne `profiles:`):** In [`../compose.dok-lokal.yml`](../compose.dok-lokal.yml) besitzt `services.centric-dp-web` bewusst kein `profiles:`. Wird `-f deploy/compose.dok-lokal.yml` **ohne** `--profile dok-lokal` übergeben, bindet Docker Compose dennoch `dok-isoliert` ein und injiziert `CENTRIC_ALTPLAN_CLAMAV_HOST`, `CENTRIC_ALTPLAN_CLAMAV_PORT` und `CENTRIC_ALTPLAN_OCR_URL` in `centric-dp-web`, ohne `clamav` oder `ocr-lokal` zu starten. Bei aktivem `CENTRIC_DOK_FAIL_CLOSED_SCANNER=true` schlagen Uploads dann fail-closed mit HTTP `503` fehl (statt auf `lokal_struktur` zurückzufallen). Deshalb `-f deploy/compose.dok-lokal.yml` stets **nur zusammen** mit `--profile dok-lokal` verwenden und beim Rückbau vollständig weglassen.

### 4.2 Laufzeitprüfung auf einem freigegebenen Staging-/Zielhost mit Docker

```bash
# 1. Effektive Compose-Konfiguration rendern
docker compose -f deploy/compose.yml -f deploy/compose.dok-lokal.yml --profile dok-lokal config

# 2. Sidecars ohne Netzwerk-Pull starten
docker compose -f deploy/compose.yml -f deploy/compose.dok-lokal.yml --profile dok-lokal up -d --pull never

# 3. Härtung & Healthchecks verifizieren
docker inspect --format '{{.Name}} ro={{.HostConfig.ReadonlyRootfs}} caps={{.HostConfig.CapDrop}} ports={{.NetworkSettings.Ports}} health={{.State.Health.Status}}' \
  centric-dok-clamav centric-dok-ocr-lokal
```

Erwartetes Ergebnis:
- `ro=true`, `caps=[ALL]`, `ports=map[]`, `health=healthy` für beide Container (`clamdscan --ping 1:1` bzw. `pdfinfo`, `pdftoppm`, `tesseract --list-langs` mit `deu` und `http://127.0.0.1:8080/health`).
- `CENTRIC_ALTPLAN_UPLOAD_AN` (dynamisches `ALTPLAN_UPLOAD_AN`) bleibt per Default `false`, `CENTRIC_ALTPLAN_UPLOAD_LOKAL` bleibt ungesetzt; ohne explizite Freigabe liefert `POST /api/altplan-upload` weiterhin `404 UPLOAD_AUS`.

---

## 5. Host-Härtung & Read-Only-Container-Checkliste (`O-2`)

> `memswap_limit == mem_limit` sperrt containerseitig zusätzlichen Swap, verhindert auf einem Linux-Host mit aktivem unverschlüsseltem Swap jedoch nicht, dass der Kernel flüchtige Seiten (`tmpfs`/Prozessspeicher) auslagert. Die folgenden Punkte sind **vor** jedem Echtdatenbetrieb auf dem Ziel-VPS zu prüfen und in der DSFA (`O-2`) zu dokumentieren (für die persönliche Root-Sitzung steht außerhalb des öffentlichen Repositories das Skript `centric-o2-o3-host-hardening.sh` mit Standardmodus `--trocken`, Backup und `--rollback` bereit):

- [ ] **Swap deaktivieren oder verschlüsseln:** Status prüfen (`swapon --show`, `free -m`). Laut Host-Aufnahme (`W136`) war unverschlüsselter Swap vorbelastet (`385 MiB / 2047 MiB`). Entweder dauerhaft abschalten (`sudo swapoff -a` und Swap-Eintrag in `/etc/fstab` auskommentieren, sofern RAM-Puffer ausreicht) oder auf LUKS/`dm-crypt` mit ephemerem Zufallsschlüssel (`/dev/urandom`) umstellen.
- [ ] **Core-Dumps systemweit und in Docker sperren:**
  - Kernel (`sysctl`): `fs.suid_dumpable = 0` und `kernel.core_pattern = |/bin/false` persistent unter `/etc/sysctl.d/99-centric-coredump.conf` setzen (`sysctl --system`).
  - PAM/Shell-Limits: `* hard core 0` und `* soft core 0` in `/etc/security/limits.d/99-centric-core.conf` (`ulimit -c 0`; Session-Prüfung: `ulimit -c` liefert `0`).
  - Docker-Daemon (`/etc/docker/daemon.json`): `"default-ulimits": { "core": { "Name": "core", "Hard": 0, "Soft": 0 } }` sowie im systemd-Drop-in `LimitCORE=0`.
  - Laufzeitprüfung: `docker exec centric-dok-ocr-lokal sh -c 'ulimit -c'` liefert `0`.
- [ ] **Read-Only-Container & Isolation prüfen:**
  - `ReadonlyRootfs == true`, `CapDrop == [ALL]`, `SecurityOpt` enthält `no-new-privileges:true`, `Ports == map[]` (0 Host-Ports), `User == 100:101` (`clamav`) bzw. `1000:1000` (`ocr-lokal`).
  - Alle `tmpfs`-Mounts (`/tmp`, `/run/clamav`) tragen `noexec,nosuid,nodev`; `/var/lib/clamav` ist `:ro` eingebunden.
  - `pids_limit: 64`, `mem_limit == memswap_limit` (`1536m` für `clamav`, `768m` für `ocr-lokal`), `OCR_MAX_GLEICHZEITIG=1`, `PDF_SEITEN_MAX=20`.
  - Docker-Netz `dok-isoliert` hat `Internal == true`; Egress-Negativtest aus `centric-dok-ocr-lokal` (`wget -T 4 -qO- http://<externes-ziel>/` → Fehlschlag, automatisiert in `RUN-DOK-LOKAL-DEPLOY-W113-2026-12-26.sh`) ist `PASS`.
  - `deploy/haertung-pruefen.py` gegen `centric-dp-web` und [`../haertung-soll.json`](../haertung-soll.json) nach Umschaltung `PASS`.
- [ ] **`WP-48.9`-Ausschlussregel einhalten (OOM-Schutz):** `centric-dp-web` (`2048m`) + `clamav` (`1536m`) + `ocr-lokal` (`768m`) + `WP-48.9` (`3072m`) = `7424 MiB` Cgroup-Limits gegenüber ~`6188 MiB` verfügbarem VPS-RAM. `dok-lokal` darf **niemals** parallel zu `WP-48.9` laufen (`wp48_ausschluss_pruefen()` in `RUN-DOK-LOKAL-DEPLOY-W113-2026-12-26.sh` erzwingt Abbruch).
- [ ] **RSS-Nachkontrolle beim Erststart:** `docker stats --no-stream centric-dok-clamav centric-dok-ocr-lokal`; bei `centric-dok-clamav` > `1305 MiB` (> 85 % von `1536m`) Speicherlimit vor Produktivnahme neu dimensionieren.

---

## 6. `RUN-DOK-LOKAL-DEPLOY-W113` & Umgebungsvariablen-Leitfaden (`PROD-37`)

Das Rollout-Skript `RUN-DOK-LOKAL-DEPLOY-W113-2026-12-26.sh` (abgelegt außerhalb des öffentlichen Repositories im vertraulichen Betreiber-Protokollverzeichnis `PROTOKOLLE/`) läuft standardmäßig im **Trockenlauf** (keine Mutation, kein Docker, kein Netz) und erst mit `--ausfuehren` in den Phasen `pruefen` → `build` → `db` → `rollout` → `smoke` (`DSFA_E26_FREIGABE=ja` Pflicht für `rollout`).

### 6.1 Umgebungsvariablen & Produktivempfehlung

| Variable | Standard im Quellcode | Empfehlung gehärteter Betrieb | Wirkung & Hinweis |
|---|---|---|---|
| `ALTPLAN_UPLOAD_AN` (`CENTRIC_ALTPLAN_UPLOAD_AN`) | `false` *(dynamisch, App `#219`)* | `false` *(strikte Trennung vom lokalen Weg)* | Dynamisch über [`../../server/lib/betreiber-freigaben.mjs`](../../server/lib/betreiber-freigaben.mjs) (`Not-Aus` via `CENTRIC_BETREIBER_FREIGABEN_NOTAUS=true` oder Snapshot). Strikt getrennt vom lokalen `0-€`-Weg `CENTRIC_ALTPLAN_UPLOAD_LOKAL`; ohne beide Freigaben liefert jeder Endpunkt außer `/status` HTTP `404 UPLOAD_AUS`. |
| `CENTRIC_ALTPLAN_UPLOAD_LOKAL` | nicht gesetzt (`false`) | Erst nach unterzeichneter `D-E26` auf `true` | Öffnet ausschließlich den lokalen `0-€`-Verarbeitungsweg ohne externe Anbieter (Variante C: automatische Verfügbarkeit für berechtigte Betriebe, persistentes Ein-/Ausschalten durch Betriebsleitung, globaler & betriebsbezogener Betreiber-Notschalter; Variante D: direkter Originalupload mit sichtbarem Uploadhinweis). |
| `CENTRIC_CLAMAV_DB_DIR` | leer *(optional)* | Optional `:ro`-Pfad zur `clamav-db` | Optionaler schreibgeschützter Pfad (`:ro`) für die Laufzeit-VDB-Frischeprüfung (`> 4 d` Warnung, `> 7 d` Sperre; Default leer, kein Schreibzugriff). |
| `CENTRIC_DOK_FAIL_CLOSED_SCANNER` | **`false`** *(in Tests gepinnt)* | **`true`** | Erzwingt bei nicht erreichbarem/gestörtem ClamAV-Sidecar HTTP `503` (inkl. sofortiger Quarantäne-Löschung `bytes: null`) statt Rückfall auf `lokal_struktur`. **Standard bleibt `false`** (gepinnt durch `prod37-dok-lokal-p1.test.js` und [`../../docs/acc45/RELEASE-SCHALTER.json`](../../docs/acc45/RELEASE-SCHALTER.json)). |
| `CENTRIC_DOK_ERZWINGE_DSFA` | **`false`** *(in Tests gepinnt)* | **`true`** | Sperrt auch den lokalen Modus fail-closed mit HTTP `503 UPLOAD_DSFA_AUSSTEHEND` (vor Rumpflesung/Quarantäne sowie auf `POST /:id/freigeben`), solange `CENTRIC_DOK_DSFA_FREIGABE` nicht exakt `"true"` ist. **Standard bleibt `false`** (gepinnt durch `prod37-dok-lokal-p1.test.js` und [`../../docs/acc45/RELEASE-SCHALTER.json`](../../docs/acc45/RELEASE-SCHALTER.json)). |
| `CENTRIC_DOK_DSFA_FREIGABE` | **`false`** *(in Tests gepinnt)* | Erst nach `O-1..O-6`, unterzeichneter `WP-E26`-DSFA und Gate-`G3`-Eintrag auf `"true"` | `O-5 Option B`: `klasse: "freigabepflichtig"` in [`../../docs/acc45/RELEASE-SCHALTER.json`](../../docs/acc45/RELEASE-SCHALTER.json) (Gate `G3` in `werkzeug/release-pruefung.mjs`, nur exakt `"true"`). Öffnet **weder** `ALTPLAN_UPLOAD_AN` (`CENTRIC_ALTPLAN_UPLOAD_AN`) **noch** `CENTRIC_ALTPLAN_UPLOAD_LOKAL` noch externe KI-/Google-Wege (`ocrAdapter`/`lokalAdapter` bleiben fest `dsfaFreigabe: false`). |
| `CENTRIC_DOK_SCANNER_TIMEOUT_MS` | `30000` (ms) | `30000` (ms) | Wanduhr-Frist für TCP-`zINSTREAM` (gültig `100..60000` ms), abgestimmt auf `CLAMD_CONF_ReadTimeout=30`. |
| `CENTRIC_DOK_OCR_TIMEOUT_MS` | `30000` (ms) | `30000` (ms) | Wanduhr-Frist für `POST /ocr` (gültig `100..60000` ms), abgestimmt auf `OCR_TIMEOUT_MS=30000`. |
| `CENTRIC_ALTPLAN_CLAMAV_HOST` / `_PORT` | nicht gesetzt / `3310` | `clamav` / `3310` *(durch Overlay)* | Strikte Hostname-Allowlist (`clamav`, `centric-dok-clamav`, `127.0.0.1`, `localhost`). |
| `CENTRIC_ALTPLAN_OCR_URL` | nicht gesetzt | `http://ocr-lokal:8080/ocr` *(durch Overlay)* | Strikte URL-Allowlist ohne Credentials, Query, Hash, `%`-Encoding oder Redirects. |
| `CLAMAV_DIGEST` / `OCR_LOKAL_DIGEST` | Pflicht im Overlay | Gepinnte `sha256:...`-Digests | Kein Tag, kein `:latest`, `pull_policy: never`. |

Alle oben genannten Runtime-Variablen sind in [`../haertung-soll.json`](../haertung-soll.json) freigegeben. Bei einem Rollback über `rueckbau()` wird `CENTRIC_ALTPLAN_UPLOAD_LOKAL=false` gesetzt, `CENTRIC_ALTPLAN_CLAMAV_*` sowie `CENTRIC_ALTPLAN_OCR_URL` werden aus `.env` entfernt und `centric-dp-web` ohne Overlay und ohne `dok-isoliert` neu erzeugt.

---

## 7. Quarantäne, PDF-Aktivinhalt-Sperre, EXIF-Bereinigung & Schwärzung

| Schutzebene | Modul / Datei | Garantierter Vertrag |
|---|---|---|
| **Mandantenisolierte Quarantäne & Zustandsautomat** | [`../../server/funktionen/altplan-upload.mjs`](../../server/funktionen/altplan-upload.mjs), [`../../server/lib/intelligence/quarantaene/speicher.mjs`](../../server/lib/intelligence/quarantaene/speicher.mjs), [`../../server/lib/intelligence/upload/dienst.mjs`](../../server/lib/intelligence/upload/dienst.mjs) | Produktiv im HTTP-Handler persistiert über `erzeugeAblageQuarantaeneSpeicher` / `ablage.mjs` (`CENTRIC_DATEN`, `f7b:<mandantHash24>:<objektId>`, fail-closed ohne RAM-Rückfall; über `STORES.centric.ohne` `["f7b:"]` in [`../../werkzeug/ablage-sicherung.mjs`](../../werkzeug/ablage-sicherung.mjs) strikt von Restic-Sicherungen und Wiederherstellungen ausgeschlossen, Regel `U7`). Ausschluss aus Logs, Telemetrie, SW-Caches und Warteschlangen. Zustände `neu → geprueft → freigegeben → verworfen`, SHA-256-Inhaltsbindung (`U6`). Sofortiges Nullen (`bytes: null`) bei `scan_befall`, `scan_unmoeglich` (ab `3` Fehlversuchen), `inhalt_veraendert`, `abbruch`, `uebernommen`; **E-26-C-Ziel:** harte **24-Stunden-Obergrenze** für Originaldateien (**7 Tage** ausschließlich für inhaltsleere technische Verwerfungsnachweise ohne Dateibytes; Basisstand `a263dcbe8` deckelt `fristMaxMs` technisch allgemein auf `7 Tage` bei `24 h` Vorgabe). |
| **PDF-Aktivinhalt-Sperre (Parität App ↔ OCR)** | [`../../server/lib/intelligence/upload/grenzen.mjs`](../../server/lib/intelligence/upload/grenzen.mjs), [`../../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs`](../../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs), [`ocr-lokal/server.mjs`](ocr-lokal/server.mjs) | Alle drei Prüfschichten blockieren exakt dieselben **19 aktiven PDF-Schlüsselwörter** inkl. `#xx`-Hex-Maskierung (`/JavaScript`, `/JS`, `/Launch`, `/EmbeddedFile`, `/EmbeddedFiles`, `/OpenAction`, `/AA`, `/RichMedia`, `/XFA`, `/SubmitForm`, `/ImportData`, `/GoToR`, `/GoToE`, `/ResetForm`, `/Rendition`, `/Sound`, `/Movie`, `/Filespec`, `/GoTo3DView`) sowie Script-/HTML-Polyglots und überhöhte Seitenzahlen (`50` im Parser, `20` in `ocr-lokal`). |
| **XLSX-/CSV-Sicherheitsgrenzen** | [`../../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs`](../../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs) | Begrenzter ZIP-Leser (kein ZIP64, keine Verschlüsselung, max. `512` Einträge, `20 MiB` entpackt, Faktor `100:1`), Sperre gegen Makros (`vbaProject.bin`, `activeX`, `oleObject`, `externalLinks`) und XXE (`<!DOCTYPE`, `<!ENTITY`); CSV-Sperre gegen Binär-/HTML-/Script-/DDE-Ausdrücke. |
| **EXIF-/Metadaten-Bereinigung (JPEG/PNG)** | [`../../server/lib/intelligence/upload/metadaten.mjs`](../../server/lib/intelligence/upload/metadaten.mjs), [`../../server/lib/intelligence/lokal-dokument/tabellen.mjs`](../../server/lib/intelligence/lokal-dokument/tabellen.mjs), [`../../server/lib/intelligence/lokal-dokument/sidecar.mjs`](../../server/lib/intelligence/lokal-dokument/sidecar.mjs) | Entfernt binär auf privatem Puffer-Schnappschuss JPEG `APP0`(Zusatz/Thumbnail)/`APP1..APP15`/`COM` und PNG-Hilfschunks außerhalb der Allowlist (`tEXt`, `zTXt`, `iTXt`, `eXIf`, `tIME`, `iCCP`, `caBX`, `sPLT`), fail-closed bei nicht normalisierter EXIF-Orientation (`!== 1`) oder CMYK/YCCK. *Hinweis:* Vor dem optionalen `ocr-lokal`-Aufruf (`extrahiereDokument`) werden Metadaten gültiger PNG-/JPEG-Dateien fail-closed bereinigt (`bildMetadatenBereinigen`; schlägt dies fehl, bricht `extrahiereDokument` mit `UPLOAD_METADATEN` ab, ohne unbereinigte Bytes an den Sidecar zu senden). Die bereinigten Daten erreichen den isolierten Sidecar über `dok-isoliert` (`internal: true`) nur im flüchtigen `/tmp`-`tmpfs`-Ordner (sofortige `finally`-Löschung, 0 Speicherung/Logging). |
| **Deterministische PII- & Box-Schwärzung** | [`../../server/lib/intelligence/upload/schwaerzung.mjs`](../../server/lib/intelligence/upload/schwaerzung.mjs), [`../../server/lib/intelligence/lokal-dokument/pipeline.mjs`](../../server/lib/intelligence/lokal-dokument/pipeline.mjs) | Lineare, backtracking-freie Schwärzung nach NFKC-Normalisierung und `\p{Cf}`-Entfernung: Klarnamen (`[PERSON-n]`), Personalnummer (`[PNR-n]` / `[PERSONALNUMMER_ENTFERNT]`), E-Mail (inkl. `[at]`/`dot`), IBAN, SVNR, Steuer-ID, Geburtsdatum (`dobMaxJahr: 2012` ohne Etikett, alle Jahre mit Etikett) und Telefon (ohne Schichtzeiten wie `0600-1400` falsch zu treffen); fail-closed bei NUL-Bytes, unpaarigen Surrogaten oder Längenüberschreitung. Geometrischer Box-Validator (`schwaerzungsBoxenPruefen`) sperrt nicht-leere Boxen ohne konfigurierten `schwaerzer` (`503 SCHWAERZUNG_NICHT_KONFIGURIERT`). |

Relevante Nachweistests: `pruefungen/prod04-f7b-58-hardening.test.js`, `pruefungen/prod26-malware-scanner-contract.test.js`, `pruefungen/prod37-dok-lokal-p1.test.js`, `pruefungen/p27-w06-f7b-eicar-isolation.test.js`, `pruefungen/p27-w07-58-schwaerzung.test.js`, `pruefungen/b10-f7b-metadaten-schwaerzung.test.js`, `pruefungen/p36-w02-altplan-upload-hygiene.test.js`, `pruefungen/wave27-ops-dok-fixes.test.js`, `pruefungen/wave28-altplan-ocr.test.js`, `pruefungen/wave30-dok-ocr.test.js`.
