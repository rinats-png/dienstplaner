/* ==========================================================================
   P15 (IDs 83, 84) — Backup-/Ops-Bereitschaft, Statusprojektion & P02-Abgleich

   Prüft:
     1. deploy/compose.yml + deploy/haertung-soll.json + deploy/haertung-pruefen.py:
        - exakt 2 Bind-Mounts (data, zustand), kein 3. Mount
        - CENTRIC_SICHERUNG_STATUS bleibt bis zur ersten Projektion auskommentiert
          und verweist auf /zustand/sicherung-status/letzte-erfolgreiche.json
        - Healthcheck prüft http://127.0.0.1:3000/gesund
        - Härtungsprüfung besteht ohne und mit aktivem CENTRIC_SICHERUNG_STATUS=/zustand/...
        - Doku/Env-Vorlagen (.env.example, env.beispiel, BETRIEB-UEBERWACHUNG.md,
          BETRIEBSHANDBUCH.md, D23-BE05-WARTUNGSPLAN-RUNBOOK.md) stimmen überein
     2. P02-Env-Abgleich (CENTRIC_AUSFALLKETTE_AN):
        - Default false (fail-closed)
        - .env.example, RELEASE-SCHALTER.json und BETRIEBSHANDBUCH.md sind konsistent
          (kein falsches Gruppieren von AUSFALLKETTE_AN bei den Rechts-/Kommerzsperren)
     3. server/lib/gesund.mjs — Statusdatei fehlend / defekt / ohne Zeit / veraltet / gültig:
        - Kein Absturz und kein 503/unhealthy bei noch nicht erzeugter Projektionsdatei
        - HTTP 200 {"status":"warnung"} bei fehlender/defekter/veralteter Statusdatei
        - HTTP 200 {"status":"ok"} bei frischer, per sicherung-status-projektion.mjs
          erzeugter Projektionsdatei
     4. deploy/sicherung/*.sh — Syntax (`bash -n`), Sicherheitsinvarianten & Regressionen:
        - bash -n auf allen Skripten in deploy/sicherung/
        - set -Eeuo pipefail, umask 077, kein `source` fremder Env-Dateien, kein RESTIC_PASSWORD=
        - sicherung-ausser-haus.sh weist Überlappung von CENTRIC_ZUSTAND_PFAD und
          CENTRIC_DATEN_PFAD auch im Repo-Checkout-Pfad fail-soft ab (Exit 0)
        - widerrufbuch-sicherung.sh erhält frühere letzte_erfolgreiche in
          widerrufbuch-status.json, wenn status_veroeffentlichen scheitert
        - widerrufbuch-probe.sh weist mehrdeutiges --alt-Präfix fail-closed ab
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ausfallketteMasterAn } from "../server/lib/ausfallkette.mjs";
import {
  CONTAINER_STATUS_PFAD,
  schreibeSicherungStatusProjektion,
} from "../werkzeug/sicherung-status-projektion.mjs";
import { stubsAnlegen } from "./hilfen/sicherung-stubs.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPLOY = path.join(WURZEL, "deploy");
const SICH = path.join(DEPLOY, "sicherung");
const HAERTUNG_PRUEFER = path.join(DEPLOY, "haertung-pruefen.py");
const HAERTUNG_SOLL = path.join(DEPLOY, "haertung-soll.json");
const HAT_FLOCK = spawnSync("bash", ["-c", "command -v flock"], { encoding: "utf8" }).status === 0;
const HAT_PYTHON3 = spawnSync("bash", ["-c", "command -v python3"], { encoding: "utf8" }).status === 0;
const BILD = `sha256:${"c".repeat(64)}`;
const SNAP_ALT = "a".repeat(64);
const SNAP_NEU_1 = "deadbeef" + "1".repeat(56);
const SNAP_NEU_2 = "deadbeef" + "2".repeat(56);

const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

describe("P15 (ID 83/84): Compose-, Härtungs- und Doku-Invarianten", () => {
  it("hält deploy/compose.yml mit genau zwei Bind-Mounts und auskommentiertem Projektionspfad sauber", () => {
    const compose = lies("deploy/compose.yml");
    const soll = JSON.parse(lies("deploy/haertung-soll.json"));

    expect(soll.mounts).toEqual([
      { quelle: "data", ziel: "/data", schreibbar: true },
      { quelle: "zustand", ziel: "/zustand", schreibbar: true },
    ]);
    expect(soll.umgebung).toContain("CENTRIC_SICHERUNG_STATUS");
    expect(compose).toContain(`# CENTRIC_SICHERUNG_STATUS: ${CONTAINER_STATUS_PFAD}`);
    expect(compose).not.toMatch(/^\s*CENTRIC_SICHERUNG_STATUS:/m);
    expect(compose).not.toContain("/sicherung-status:/sicherung-status");
    expect(compose).toContain("http://127.0.0.1:3000/gesund");

    const volBlock = compose.split(/^ {4}volumes:\n/m)[1].split(/^\n/m)[0];
    const aktiveMounts = volBlock
      .split("\n")
      .map((z) => z.replace(/#.*$/, "").trim())
      .filter(Boolean);
    expect(aktiveMounts).toEqual(["- ./data:/data", "- ./zustand:/zustand"]);
  });

  it.skipIf(!HAT_PYTHON3)("besteht deploy/haertung-pruefen.py ohne und mit CENTRIC_SICHERUNG_STATUS=/zustand/...", () => {
    const verz = "/opt/apps/centric-dienstplanung";
    for (const extraEnv of [{}, { CENTRIC_SICHERUNG_STATUS: CONTAINER_STATUS_PFAD }]) {
      const config = {
        services: {
          "centric-dp-web": {
            user: "1000:1000",
            read_only: true,
            tmpfs: ["/tmp"],
            cap_drop: ["ALL"],
            security_opt: ["no-new-privileges:true"],
            environment: {
              NODE_ENV: "production",
              PORT: "3000",
              CENTRIC_DATEN: "/data",
              CENTRIC_ABLAGE: "dateien",
              CENTRIC_ZUSTAND: "/zustand",
              ...extraEnv,
            },
            volumes: [
              { type: "bind", source: `${verz}/data`, target: "/data" },
              { type: "bind", source: `${verz}/zustand`, target: "/zustand" },
            ],
          },
        },
      };
      const r = spawnSync(
        "python3",
        ["-I", HAERTUNG_PRUEFER, "config", "--soll", HAERTUNG_SOLL, "--verz", verz, "--dienst", "centric-dp-web"],
        { input: JSON.stringify(config), encoding: "utf8" },
      );
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(r.stdout + r.stderr).toContain("HAERTUNG OK");
    }
  });

  it("gleicht .env.example, env.beispiel und Betriebsdokus auf den Projektionspfad ab", () => {
    const envEx = lies(".env.example");
    expect(envEx).toContain(`# CENTRIC_SICHERUNG_STATUS=${CONTAINER_STATUS_PFAD}`);
    expect(envEx).not.toContain("CENTRIC_SICHERUNG_STATUS=/sicherung-status/letzte-erfolgreiche.json");

    const sichEnv = lies("deploy/sicherung/env.beispiel");
    expect(sichEnv).toContain("# CENTRIC_ZUSTAND_PFAD=");
    expect(sichEnv).toContain("letzte-erfolgreiche.json");

    const ueberwachung = lies("docs/BETRIEB-UEBERWACHUNG.md");
    expect(ueberwachung).toContain(CONTAINER_STATUS_PFAD);
    expect(ueberwachung).toContain("sicherung-status-projektion.mjs");
    expect(ueberwachung).not.toContain("und den Mount `:ro`");

    const handbuch = lies("docs/BETRIEBSHANDBUCH.md");
    expect(handbuch).toContain(CONTAINER_STATUS_PFAD);
    expect(handbuch).not.toContain("(mit dem Mount in `deploy/compose.yml`)");

    const runbook = lies("docs/betrieb/D23-BE05-WARTUNGSPLAN-RUNBOOK.md");
    expect(runbook).toContain("./zustand/sicherung-status/letzte-erfolgreiche.json");
    expect(runbook).toContain("CENTRIC_ZUSTAND_PFAD");
  });

  it("gleicht P02 (CENTRIC_AUSFALLKETTE_AN) konsistent über Code, .env.example, RELEASE-SCHALTER und Handbuch ab", () => {
    expect(ausfallketteMasterAn({})).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "false", AUSFALLKETTE_AN: "true" })).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "true" })).toBe(true);

    const envEx = lies(".env.example");
    expect(envEx).toContain("# CENTRIC_AUSFALLKETTE_AN=false");

    const rel = JSON.parse(lies("docs/acc45/RELEASE-SCHALTER.json"));
    expect(rel.variablen.CENTRIC_AUSFALLKETTE_AN?.klasse).toBe("schalter-aus");
    expect(rel.produktionsStandHinweis).not.toContain("AUSFALLKETTE_AN=false");
    expect(rel.produktionsStandHinweis).toContain("CENTRIC_AUSFALLKETTE_AN");
    expect(rel.produktionsStandHinweis).toContain("freigabeRef");
    expect(rel.produktionsStandHinweis).toContain("E-Mail- und Push-Test");

    const handbuch = lies("docs/BETRIEBSHANDBUCH.md");
    expect(handbuch).toContain("CENTRIC_AUSFALLKETTE_AN=false");
    expect(handbuch).not.toContain("CENTRIC_AUSFALLKETTE_AN=true");
    expect(handbuch).toContain("freigabeRef");
  });
});

describe("P15 (ID 83): server/lib/gesund.mjs Umgang mit fehlender/kaputter/veralteter/gültiger Statusdatei", () => {
  let basis;
  let G;
  let vorherDaten;
  let vorherZustand;
  let vorherStatus;
  let vorherPlatzMb;
  let vorherAufraeumen;

  beforeAll(async () => {
    vorherDaten = process.env.CENTRIC_DATEN;
    vorherZustand = process.env.CENTRIC_ZUSTAND;
    vorherStatus = process.env.CENTRIC_SICHERUNG_STATUS;
    vorherPlatzMb = process.env.CENTRIC_GESUND_PLATZ_KRITISCH_MB;
    vorherAufraeumen = process.env.CENTRIC_AUFRAEUMEN;

    basis = mkdtempSync(path.join(tmpdir(), "centric-p15-gesund-"));
    const datenDir = path.join(basis, "data");
    const zustandDir = path.join(basis, "zustand");
    mkdirSync(datenDir, { mode: 0o700 });
    mkdirSync(zustandDir, { mode: 0o700 });
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ZUSTAND = zustandDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_GESUND_PLATZ_KRITISCH_MB = "0";
    process.env.CENTRIC_AUFRAEUMEN = "aus";
    G = await import("../server/lib/gesund.mjs");
  });

  afterEach(() => {
    vi.useRealTimers();
    delete process.env.CENTRIC_SICHERUNG_STATUS;
    G.zustandVergessen();
  });

  afterAll(() => {
    if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN;
    else process.env.CENTRIC_DATEN = vorherDaten;
    if (vorherZustand === undefined) delete process.env.CENTRIC_ZUSTAND;
    else process.env.CENTRIC_ZUSTAND = vorherZustand;
    if (vorherStatus === undefined) delete process.env.CENTRIC_SICHERUNG_STATUS;
    else process.env.CENTRIC_SICHERUNG_STATUS = vorherStatus;
    if (vorherPlatzMb === undefined) delete process.env.CENTRIC_GESUND_PLATZ_KRITISCH_MB;
    else process.env.CENTRIC_GESUND_PLATZ_KRITISCH_MB = vorherPlatzMb;
    if (vorherAufraeumen === undefined) delete process.env.CENTRIC_AUFRAEUMEN;
    else process.env.CENTRIC_AUFRAEUMEN = vorherAufraeumen;
    rmSync(basis, { recursive: true, force: true });
  });

  it("meldet ohne CENTRIC_SICHERUNG_STATUS ok und HTTP 200", async () => {
    const erg = await G.zustand({ frisch: true });
    expect(erg.pruefungen.sicherung).toEqual({
      stufe: "ok",
      text: "nicht eingerichtet (CENTRIC_SICHERUNG_STATUS)",
    });
    expect(G.oeffentlich(erg)).toEqual({ status: 200, inhalt: { status: "ok" } });
  });

  it("bleibt bei noch nicht erzeugter Statusdatei crashfrei und HTTP 200 (warnung, nicht 503)", async () => {
    process.env.CENTRIC_SICHERUNG_STATUS = path.join(basis, "zustand", "sicherung-status", "letzte-erfolgreiche.json");
    const erg = await G.zustand({ frisch: true });
    expect(erg.pruefungen.sicherung).toEqual({ stufe: "warnung", text: "Statusdatei nicht lesbar" });
    expect(G.oeffentlich(erg)).toEqual({ status: 200, inhalt: { status: "warnung" } });
  });

  it("behandelt kaputtes JSON und fehlende zeit als warnung mit HTTP 200", async () => {
    const datei = path.join(basis, "defekt.json");
    process.env.CENTRIC_SICHERUNG_STATUS = datei;

    writeFileSync(datei, "{kein json", { mode: 0o600 });
    let erg = await G.zustand({ frisch: true });
    expect(erg.pruefungen.sicherung).toEqual({ stufe: "warnung", text: "Statusdatei nicht lesbar" });
    expect(G.oeffentlich(erg)).toEqual({ status: 200, inhalt: { status: "warnung" } });

    writeFileSync(datei, JSON.stringify({ ok: true, dateien: 4 }), { mode: 0o600 });
    erg = await G.zustand({ frisch: true });
    expect(erg.pruefungen.sicherung).toEqual({ stufe: "warnung", text: "Statusdatei ohne Zeit" });
    expect(G.oeffentlich(erg)).toEqual({ status: 200, inhalt: { status: "warnung" } });
  });

  it("meldet bei per Projektion erzeugter Statusdatei frisch ok und veraltet warnung (beides HTTP 200)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const zustandDir = path.join(basis, "zustand-proj");
    mkdirSync(zustandDir, { mode: 0o700 });
    const { zielPfad } = await schreibeSicherungStatusProjektion({
      zustandDir,
      status: { zeit: "2026-12-27T02:30:00Z", dateien: 120, bytes: 4096, snapshot_id: SNAP_ALT },
    });
    process.env.CENTRIC_SICHERUNG_STATUS = zielPfad;

    vi.setSystemTime(new Date("2026-12-27T04:30:00Z"));
    let erg = await G.zustand({ frisch: true });
    expect(erg.pruefungen.sicherung).toEqual({ stufe: "ok", alterStunden: 2 });
    expect(G.oeffentlich(erg)).toEqual({ status: 200, inhalt: { status: "ok" } });

    vi.setSystemTime(new Date("2026-12-28T08:30:00Z"));
    erg = await G.zustand({ frisch: true });
    expect(erg.pruefungen.sicherung).toEqual({ stufe: "warnung", alterStunden: 30 });
    expect(G.oeffentlich(erg)).toEqual({ status: 200, inhalt: { status: "warnung" } });
  });
});

describe("P15 (ID 84): Backup-/Widerrufbuch-Skripte Syntax, Sicherheit & Regressionen", () => {
  const hauptSkripte = [
    "sicherung-ausser-haus.sh",
    "wiederherstellung-probe.sh",
    "widerrufbuch-sicherung.sh",
    "widerrufbuch-probe.sh",
    "widerrufbuch-init.sh",
    "geheimnis-anlegen.sh",
    "kopien-verschluesseln.sh",
    "regelregister-anker-export.sh",
    "restic-loeschvorschau.sh",
    "rueckweg-loeschvorschau.sh",
  ];

  it("besteht bash -n für alle Skripte in deploy/sicherung/ inkl. gemeinsam.sh", () => {
    for (const name of [...hauptSkripte, "gemeinsam.sh"]) {
      const r = spawnSync("bash", ["-n", path.join(SICH, name)], { encoding: "utf8" });
      expect(r.status, `${name}: ${r.stderr}`).toBe(0);
    }
  });

  it("erfüllt zentrale Sicherheitsinvarianten in Skripten und gemeinsam.sh", () => {
    for (const name of hauptSkripte) {
      const text = readFileSync(path.join(SICH, name), "utf8");
      expect(text, name).toMatch(/^set -Eeuo pipefail$/m);
      expect(text, name).toMatch(/^umask 077$/m);
      expect(text, name).not.toMatch(/^\s*(?:source|\.)\s+"\$KONFIG"/m);
      expect(text, name).not.toMatch(/^\s*export\s+RESTIC_PASSWORD=/m);
    }

    const gemeinsam = readFileSync(path.join(SICH, "gemeinsam.sh"), "utf8");
    expect(gemeinsam).toContain("sicherung-ausser-haus.sh (Statusprojektion)");
    expect(gemeinsam).not.toContain("liest nur widerrufbuch-sicherung.sh");

    const wbSich = readFileSync(path.join(SICH, "widerrufbuch-sicherung.sh"), "utf8");
    expect(wbSich).toContain('ziel_datei="$STATUS_DATEI.kandidat"');
    expect(wbSich).toContain('mv -f -- "$ziel_datei" "$STATUS_DATEI"');

    const wbProbe = readFileSync(path.join(SICH, "widerrufbuch-probe.sh"), "utf8");
    expect(wbProbe).toContain('ziel_datei="$STATUS_DATEI.kandidat"');
    expect(wbProbe).toContain("ALT_TREFFER -eq 1");
  });

  it.skipIf(!HAT_FLOCK)("sicherung-ausser-haus.sh weist Überlappung von CENTRIC_ZUSTAND_PFAD und CENTRIC_DATEN_PFAD im Repo-Checkout fail-soft ab", () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "centric-p15-sich-"));
    try {
      const stub = path.join(tmp, "stub");
      const status = path.join(tmp, "status");
      const lokal = path.join(status, "lokal");
      const daten = path.join(tmp, "daten");
      const zustandInDaten = path.join(daten, "zustand-innen");
      mkdirSync(path.join(daten, "centric"), { recursive: true });
      mkdirSync(zustandInDaten, { mode: 0o700 });
      stubsAnlegen(stub);
      writeFileSync(path.join(tmp, "prod.env"), `${["CENTRIC", "PFEFFER"].join("_")}=p15-test-pfeffer\n`, { mode: 0o600 });
      writeFileSync(path.join(tmp, "pw"), "p15-test-passwort\n", { mode: 0o600 });

      const konfig = path.join(tmp, "konfig.env");
      writeFileSync(
        konfig,
        [
          `CENTRIC_PROD_IMAGE=${BILD}`,
          `CENTRIC_DATEN_PFAD=${daten}`,
          `CENTRIC_ZUSTAND_PFAD=${zustandInDaten}`,
          `CENTRIC_ENV_DATEI=${path.join(tmp, "prod.env")}`,
          `RESTIC_REPOSITORY=${path.join(tmp, "repo")}`,
          `RESTIC_PASSWORD_FILE=${path.join(tmp, "pw")}`,
          `RESTIC_BIN=${path.join(stub, "restic")}`,
          `DOCKER_BIN=${path.join(stub, "docker")}`,
          `STATUS_VERZEICHNIS=${status}`,
          `LOKAL_ZIEL=${lokal}`,
          "LOKAL_BEHALTEN=2",
          "",
        ].join("\n"),
        { mode: 0o600 },
      );

      const r = spawnSync("bash", [path.join(SICH, "sicherung-ausser-haus.sh"), konfig], {
        encoding: "utf8",
        env: { ...process.env, STUB: stub },
      });
      const aus = `${r.stdout}${r.stderr}`;
      expect(r.status, aus).toBe(0);
      expect(aus).toContain("Zustands- und Datenpfad überlappen");
      expect(existsSync(path.join(zustandInDaten, "sicherung-status", "letzte-erfolgreiche.json"))).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it.skipIf(!HAT_FLOCK)("widerrufbuch-sicherung.sh erhält frühere letzte_erfolgreiche bei fehlgeschlagener Veröffentlichung", () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "centric-p15-wb-"));
    try {
      const stub = path.join(tmp, "stub");
      const status = path.join(tmp, "status");
      const daten = path.join(tmp, "daten");
      const zustand = path.join(tmp, "zustand");
      const repo = path.join(tmp, "repo-wb");
      mkdirSync(stub, { recursive: true });
      mkdirSync(status, { recursive: true, mode: 0o700 });
      mkdirSync(daten, { recursive: true, mode: 0o700 });
      mkdirSync(zustand, { recursive: true, mode: 0o700 });
      writeFileSync(path.join(zustand, "zugang-widerrufe.json"), '{"eintraege":[]}\n', { mode: 0o600 });
      writeFileSync(path.join(tmp, "prod.env"), `${["CENTRIC", "PFEFFER"].join("_")}=p15-wb-pfeffer\n`, { mode: 0o600 });
      writeFileSync(path.join(tmp, "pw-wb"), "p15-wb-passwort-" + "x".repeat(24) + "\n", { mode: 0o600 });
      writeFileSync(path.join(tmp, "pw-ablage"), "p15-ablage-passwort-" + "y".repeat(24) + "\n", { mode: 0o600 });
      writeFileSync(
        path.join(tmp, "env"),
        [
          `RESTIC_REPOSITORY=${path.join(tmp, "repo-ablage")}`,
          `RESTIC_PASSWORD_FILE=${path.join(tmp, "pw-ablage")}`,
          "",
        ].join("\n"),
        { mode: 0o600 },
      );

      const frueher = "2026-12-26T12:17:00Z";
      writeFileSync(
        path.join(status, "widerrufbuch-status.json"),
        JSON.stringify({ art: "widerrufbuch", ergebnis: "ok", zeit: frueher, letzte_erfolgreiche: frueher, snapshots: 1 }),
        { mode: 0o600 },
      );

      const dockerStub = path.join(stub, "docker");
      writeFileSync(
        dockerStub,
        `#!/usr/bin/env bash
set -euo pipefail
if [[ "$*" == *"sicherungsstatus-veroeffentlichen"* ]]; then
  echo "stub: veroeffentlichen fehlgeschlagen" >&2
  exit 1
fi
if [[ "$*" == *"widerrufbuch-pruefen"* ]]; then
  echo "WIDERRUFBUCH-PRUEFUNG codes=0 konten=0 fehlend=0"
  exit 0
fi
exit 0
`,
        { mode: 0o755 },
      );
      chmodSync(dockerStub, 0o755);

      const resticStub = path.join(stub, "restic");
      writeFileSync(
        resticStub,
        `#!/usr/bin/env bash
set -euo pipefail
case "\${1:-}" in
  version) echo "restic 0.17.3 compiled with go1.22 on linux/amd64" ;;
  cat|check|forget) exit 0 ;;
  snapshots)
    echo '[{"id":"${SNAP_ALT}","short_id":"aaaaaaaa","time":"2026-12-26T12:17:00Z","tags":["widerrufbuch"]}]'
    ;;
  restore)
    DEST=""
    PREV=""
    for a in "$@"; do
      if [[ "$PREV" == "--target" ]]; then DEST="$a"; fi
      PREV="$a"
    done
    mkdir -p "$DEST/stufe"
    printf '{"eintraege":[]}\\n' >"$DEST/stufe/zugang-widerrufe.json"
    ;;
  backup)
    echo '{"message_type":"summary","data_added":10,"snapshot_id":"${SNAP_NEU_1}"}'
    ;;
  *) exit 0 ;;
esac
`,
        { mode: 0o755 },
      );
      chmodSync(resticStub, 0o755);

      const konfig = path.join(tmp, "widerrufbuch.env");
      writeFileSync(
        konfig,
        [
          `CENTRIC_PROD_IMAGE=${BILD}`,
          `CENTRIC_DATEN_PFAD=${daten}`,
          `CENTRIC_ZUSTAND_PFAD=${zustand}`,
          `CENTRIC_ENV_DATEI=${path.join(tmp, "prod.env")}`,
          `RESTIC_REPOSITORY=${repo}`,
          `RESTIC_PASSWORD_FILE=${path.join(tmp, "pw-wb")}`,
          `RESTIC_BIN=${resticStub}`,
          `DOCKER_BIN=${dockerStub}`,
          `STATUS_VERZEICHNIS=${status}`,
          "",
        ].join("\n"),
        { mode: 0o600 },
      );

      const r = spawnSync("bash", [path.join(SICH, "widerrufbuch-sicherung.sh"), konfig], {
        encoding: "utf8",
        env: process.env,
      });
      const aus = `${r.stdout}${r.stderr}`;
      expect(r.status, aus).not.toBe(0);
      expect(existsSync(path.join(status, "widerrufbuch-status.json.kandidat"))).toBe(false);
      const nachher = JSON.parse(readFileSync(path.join(status, "widerrufbuch-status.json"), "utf8"));
      expect(nachher.ergebnis).toBe("fehler");
      expect(nachher.schritt).toBe("veroeffentlichen");
      expect(nachher.letzte_erfolgreiche).toBe(frueher);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it.skipIf(!HAT_FLOCK || !HAT_PYTHON3)("widerrufbuch-probe.sh weist mehrdeutiges --alt-Präfix fail-closed ab", () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "centric-p15-wbp-"));
    try {
      const stub = path.join(tmp, "stub");
      const status = path.join(tmp, "status");
      const daten = path.join(tmp, "daten");
      const zustand = path.join(tmp, "zustand");
      mkdirSync(stub, { recursive: true });
      mkdirSync(status, { recursive: true, mode: 0o700 });
      mkdirSync(daten, { recursive: true, mode: 0o700 });
      mkdirSync(zustand, { recursive: true, mode: 0o700 });
      writeFileSync(path.join(tmp, "prod.env"), `${["CENTRIC", "PFEFFER"].join("_")}=p15-wbp-pfeffer\n`, { mode: 0o600 });
      writeFileSync(path.join(tmp, "pw-wb"), "p15-wb-passwort-" + "x".repeat(24) + "\n", { mode: 0o600 });
      writeFileSync(path.join(tmp, "pw-ablage"), "p15-ablage-passwort-" + "y".repeat(24) + "\n", { mode: 0o600 });
      writeFileSync(
        path.join(tmp, "env"),
        [
          `RESTIC_REPOSITORY=${path.join(tmp, "repo-ablage")}`,
          `RESTIC_PASSWORD_FILE=${path.join(tmp, "pw-ablage")}`,
          "",
        ].join("\n"),
        { mode: 0o600 },
      );

      const dockerStub = path.join(stub, "docker");
      writeFileSync(dockerStub, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
      chmodSync(dockerStub, 0o755);

      const resticStub = path.join(stub, "restic");
      writeFileSync(
        resticStub,
        `#!/usr/bin/env bash
set -euo pipefail
case "\${1:-}" in
  version) echo "restic 0.17.3 compiled with go1.22 on linux/amd64" ;;
  check) exit 0 ;;
  snapshots)
    echo '[{"id":"${SNAP_NEU_1}","time":"2026-12-26T10:00:00Z"},{"id":"${SNAP_NEU_2}","time":"2026-12-27T10:00:00Z"}]'
    ;;
  *) exit 1 ;;
esac
`,
        { mode: 0o755 },
      );
      chmodSync(resticStub, 0o755);

      const konfig = path.join(tmp, "widerrufbuch.env");
      writeFileSync(
        konfig,
        [
          `CENTRIC_PROD_IMAGE=${BILD}`,
          `CENTRIC_DATEN_PFAD=${daten}`,
          `CENTRIC_ZUSTAND_PFAD=${zustand}`,
          `CENTRIC_ENV_DATEI=${path.join(tmp, "prod.env")}`,
          `RESTIC_REPOSITORY=${path.join(tmp, "repo-wb")}`,
          `RESTIC_PASSWORD_FILE=${path.join(tmp, "pw-wb")}`,
          `RESTIC_BIN=${resticStub}`,
          `DOCKER_BIN=${dockerStub}`,
          `STATUS_VERZEICHNIS=${status}`,
          "",
        ].join("\n"),
        { mode: 0o600 },
      );

      const r = spawnSync("bash", [path.join(SICH, "widerrufbuch-probe.sh"), "--alt", "deadbeef", konfig], {
        encoding: "utf8",
        env: process.env,
      });
      const aus = `${r.stdout}${r.stderr}`;
      expect(r.status, aus).toBe(1);
      expect(aus).toContain("nicht eindeutig (2 Treffer");
      expect(existsSync(path.join(status, "widerrufbuch-probe-status.json.kandidat"))).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
