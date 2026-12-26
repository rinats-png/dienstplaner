# Lokale Dokument-Sidecars (`clamav-lokal` & `ocr-lokal`) — `55-F7B` / `58`

Dieses Verzeichnis enthält die produktionsharten, minimalistischen und strikt prozessgetrennten Container-Definitionen für das optionale Compose-Overlay [`../compose.dok-lokal.yml`](../compose.dok-lokal.yml) (Profil `dok-lokal`).

> **WICHTIG — Freigabetore bleiben geschlossen (`ALTPLAN_UPLOAD_AN = false`):**
> Das produktive externe Upload-Tor in [`../../server/funktionen/altplan-upload.mjs`](../../server/funktionen/altplan-upload.mjs) (`ALTPLAN_UPLOAD_AN = false`) bleibt **zwingend geschlossen**. Weder diese Container-Abbilder noch [`../compose.dok-lokal.yml`](../compose.dok-lokal.yml) schalten `ALTPLAN_UPLOAD_AN` oder `CENTRIC_ALTPLAN_UPLOAD_LOKAL` frei. Ohne laufende Daemons fällt der Sidecar-Adapter-Hook ([`../../server/lib/intelligence/lokal-dokument/sidecar.mjs`](../../server/lib/intelligence/lokal-dokument/sidecar.mjs)) fail-closed auf `lokal_struktur` (`clamavAktiv: false`) zurück bzw. weist im strengen Modus (`failClosedOhneScanner: true`) jede Freigabe ab. Vor jedem produktiven Einsatz mit echten Beschäftigtendaten muss die DSFA ([`../../docs/datenschutz/WP-E26-DSFA-ALTPLAN-LOKAL.md`](../../docs/datenschutz/WP-E26-DSFA-ALTPLAN-LOKAL.md), `WP:E-26`) rechtlich geprüft und vom Verantwortlichen/Betreiber unterzeichnet sein.

---

## 1. Architektur- & Lizenz-Isolation (kein GPL-Linking)

| Dienst | Quelle | Lizenz & Kopplung | Laufzeit-Benutzer | Interner Endpunkt (`dok-isoliert`) | Dateisystem & Egress |
|---|---|---|---|---|---|
| `clamav` (`centric-dok-clamav`) | [`clamav-lokal/Dockerfile`](clamav-lokal/Dockerfile) | ClamAV (`GPL-2.0`), reiner TCP-Sidecar (`zINSTREAM` / `zPING`), kein Linking in Node.js | `100:101` (`clamav`) | TCP `clamav:3310` (0 Host-Ports) | `read_only: true`, `/tmp` + `/run/clamav` als `tmpfs` (`noexec,nosuid,nodev`), `/var/lib/clamav:ro`, `CLAMAV_NO_FRESHCLAM=true`, `freshclam` entfernt, **0 Egress** |
| `ocr-lokal` (`centric-dok-ocr-lokal`) | [`ocr-lokal/Dockerfile`](ocr-lokal/Dockerfile), [`ocr-lokal/server.mjs`](ocr-lokal/server.mjs) | Node 22 (`MIT`) ruft Poppler (`GPL-2.0`: `pdfinfo`, `pdftoppm`, `pdftotext`) und Tesseract (`Apache-2.0`, Sprachpaket `deu`) strikt per `execFile` (`shell: false`) auf | `1000:1000` (`node`) | HTTP `http://ocr-lokal:8080/ocr` & `GET /health` (0 Host-Ports) | `read_only: true`, `/tmp` als `tmpfs` (`noexec,nosuid,nodev`) mit garantierter `finally`-Löschung, **0 Egress**, **0 Inhalts-/PII-Logs** |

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

*(Beim erstmaligen Ziehen der gepinnten Basisbilder auf einem vernetzten Staging-/CI-Build-Host wird `--pull=false` weggelassen; Docker verifiziert dabei kryptografisch den im `FROM` hinterlegten SHA-256-Digest.)*

### 2.2 Offline-Transfer oder Registry-Digest ermitteln

**Variante A — Gepinnter Registry-Push (GHCR):**

```bash
CLAMAV_DIGEST="$(docker inspect --format='{{index .RepoDigests 0}}' ghcr.io/rinats-png/clamav-lokal:lokal | cut -d@ -f2)"
OCR_LOKAL_DIGEST="$(docker inspect --format='{{index .RepoDigests 0}}' ghcr.io/rinats-png/ocr-lokal:lokal | cut -d@ -f2)"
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

1. **Separater Signatur-Abruf außerhalb des Sidecars:** Auf einem getrennten Update-Host oder in einem dedizierten, zeitlich begrenzten Host-Wartungsjob ohne Zugriff auf Mandantendaten werden die offiziellen Datenbankdateien (`main.cvd` bzw. `main.cld`, `daily.cvd` bzw. `daily.cld`, `bytecode.cvd` bzw. `bytecode.cld`) bezogen und mittels `sigtool --info` bzw. `clamscan --version -d <staging-verzeichnis>` auf Integrität geprüft.
2. **Atomare Bereitstellung mit Leserechten für `100:101`:**
   ```bash
   install -d -m 0755 deploy/clamav-db.neu
   install -m 0644 /pfad/zu/geprueften-signaturen/*.c[vl]d deploy/clamav-db.neu/
   # mv -T auf ein vorhandenes, nicht leeres Verzeichnis scheitert (ENOTEMPTY): altes zuerst wegrotieren
   [ -d deploy/clamav-db ] && mv deploy/clamav-db deploy/clamav-db.alt
   mv deploy/clamav-db.neu deploy/clamav-db
   # Der Bind-Mount hält das alte Verzeichnis: Sidecar neu starten
   docker restart centric-dok-clamav
   ```
3. **Schreibgeschützte Einbindung (`:ro`):** [`../compose.dok-lokal.yml`](../compose.dok-lokal.yml) bindet `./clamav-db:/var/lib/clamav:ro` nur lesend ein. Fehlt beim Containerstart eine `.cvd`-/`cld`-Datei unter `/var/lib/clamav`, bricht `clamd-start.sh` sofort fail-closed mit Exit-Code `1` ab.

---

## 4. Verifikationsschritte

### 4.1 Statische & vertragliche Prüfung (ohne Docker-Daemon, ohne Netz)

```bash
# 1. Compose-Isolationsinvarianten & dynamische EICAR-Ablehnung prüfen
node werkzeug/dok-sidecar-pruefung.mjs --compose deploy/compose.dok-lokal.yml --overlay

# 2. Dockerfile-, OCR-Server- & DSFA-Vertragstests ausführen
npx vitest run --maxWorkers=1 pruefungen/surge-w39-dok-sidecar-docker.test.js
```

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
- `ro=true`, `caps=[ALL]`, `ports=map[]`, `health=healthy` für beide Container (`clamdscan --ping 1:1` bzw. `tesseract --list-langs` mit `deu`, `pdftotext` und `http://127.0.0.1:8080/health`).
- `ALTPLAN_UPLOAD_AN` bleibt `false`; ohne explizite Freigabe liefert `POST /api/altplan-upload` weiterhin `404 UPLOAD_AUS`.
