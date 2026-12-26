/* ==========================================================================
   PROD-28 — Background Jobs (83), Backup/Restic Widerrufbuch (84) & Audit/Spur/30d (73)

   Verifies real regressions and hardening boundaries in isolated temp dirs:
     - ID 83: ausfallNachfassen bounded retry/backoff/exhaustion on persistent errors;
              alarmWebhookUrlPruefen SSRF guard (incl. IPv6 0100::/64);
              webhookSender body cancel & secret-free error logs;
              kanaeleSender honest disabled state & missing-betroffen safety;
              server.mjs SIGTERM job tracking contract.
     - ID 84: centric-ki-lauf backup/restore matching STORES & gehoertInSicherung (Klasse C or B+nur);
              pruefen() rejects 1-byte SHA-256 mismatches & wiederherstellen() rejects forged non-allowed entries;
              gemeinsam.sh rejects inherited RESTIC_PASSWORD_FILE / CRLF identical secrets;
              widerrufbuch-init.sh fails closed without init on locked/wrong-pw/unexpected rc;
              widerrufbuch-sicherung.sh fails closed on missing repo/wrong pw/locked repo
              without leaking password in logs or argv.
     - ID 73: read-only verification of loeschbuch hash-chain / tamper / rollback /
              diverging-chain refusal & 30-day spur/herkunft retention boundaries.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LINUX = process.platform === "linux";
const PFEFFER = "prod28-test-pfeffer-nur-lokal-0123456789abcdef";
const WB_PW = "W28-secret-passwort-nur-pruefung-9876543210-ABCD";
const ABLAGE_PW = "A28-anderes-passwort-nur-pruefung-1234567890-WXYZ";

const sha256 = (b) => createHash("sha256").update(b).digest("hex");

function memStore() {
  const daten = new Map();
  return {
    daten,
    async get(k, opt) {
      if (!daten.has(k)) return null;
      const v = daten.get(k);
      if (opt && opt.type === "json") return JSON.parse(v);
      return v;
    },
    async setJSON(k, v) { daten.set(k, JSON.stringify(v)); },
    async setJSONWennNeu(k, v) {
      if (daten.has(k)) return false;
      daten.set(k, JSON.stringify(v));
      return true;
    },
    async delete(k) { daten.delete(k); },
    async list({ prefix = "" } = {}) {
      const blobs = [...daten.keys()]
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((key) => ({ key }));
      return { blobs };
    },
    async getMetadata(k) { return daten.has(k) ? { etag: "1" } : null; },
  };
}

let tempDirs = [];
async function neuesTemp(praefix) {
  const d = await mkdtemp(path.join(tmpdir(), `centric-${praefix}-`));
  tempDirs.push(d);
  return d;
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const d of tempDirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe("ID 83: Background Jobs & CENTRIC_ALARM_WEBHOOK", () => {
  it("ausfallNachfassen: bounded fast + slow backoff, ausgesetzt alarm/count, and claim ownership guard", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const {
      ausfallNachfassen,
      AUSFALL_WARTE_MAX_VERSUCHE,
      AUSFALL_LANGSAM_BACKOFF_MS,
      AUSFALL_WARTE_ENDGUELTIG_MAX_VERSUCHE,
      AUSFALL_FEHLER_BACKOFF_MS,
      ketteSchluessel,
      warteSchluessel,
      claimSchluessel,
    } = await import("../server/lib/ausfallkette-takt.mjs");

    const store = memStore();
    const raum = "prod28-raum";
    const mandantId = "m1";
    const ketteId = "k1";
    const t0 = Date.parse("2026-12-26T10:00:00Z");

    await store.setJSON(ketteSchluessel(raum, mandantId, ketteId), {
      id: ketteId, raum, mandantId, status: "wartet_antwort", version: 1, datum: "2099-01-10", dienstId: "F",
    });
    // Corrupt room JSON forces bestandLesenStreng() to throw inside ketteWeiterleiten()
    store.daten.set(`kern:${raum}`, "{kaputtes-json");
    await store.setJSON(warteSchluessel(raum, mandantId, ketteId), {
      raum, mandantId, ketteId, erwarteteVersion: 1, grund: "frist", faelligAt: new Date(t0 - 1000).toISOString(),
    });

    // Attempt 1: throws -> own claim released, versuche=1, backed off by AUSFALL_FEHLER_BACKOFF_MS
    const r1 = await ausfallNachfassen(store, { jetzt: new Date(t0), opt: { an: true } });
    expect(r1).toEqual({ bearbeitet: 0, uebersprungen: 1, ausgesetzt: 0 });
    expect(await store.get(claimSchluessel(raum, mandantId, ketteId, 1), { type: "json" })).toBeNull();
    const w1 = await store.get(warteSchluessel(raum, mandantId, ketteId), { type: "json" });
    expect(w1.versuche).toBe(1);
    expect(Date.parse(w1.faelligAt)).toBe(t0 + AUSFALL_FEHLER_BACKOFF_MS);
    expect(w1.ausgesetzt).toBeUndefined();

    // Immediate next tick before backoff expires: skipped (no hot retry loop!)
    const errVorher = errSpy.mock.calls.length;
    const rSofort = await ausfallNachfassen(store, { jetzt: new Date(t0 + 1000), opt: { an: true } });
    expect(rSofort).toEqual({ bearbeitet: 0, uebersprungen: 0, ausgesetzt: 0 });
    expect(errSpy.mock.calls.length).toBe(errVorher);

    // Exhaust fast retries (2..4) and slow retries (5..8 -> 1h/2h/6h/15h) until final suspension at attempt 9
    let jetztMs = Date.parse(w1.faelligAt);
    for (let v = 2; v <= AUSFALL_WARTE_ENDGUELTIG_MAX_VERSUCHE; v++) {
      const r = await ausfallNachfassen(store, { jetzt: new Date(jetztMs), opt: { an: true } });
      const w = await store.get(warteSchluessel(raum, mandantId, ketteId), { type: "json" });
      expect(w.versuche).toBe(v);
      if (v < AUSFALL_WARTE_MAX_VERSUCHE) {
        expect(r.ausgesetzt).toBe(0);
        expect(w.ausgesetzt).toBeUndefined();
        const erwarteterBackoff = Math.min(AUSFALL_FEHLER_BACKOFF_MS * (2 ** (v - 1)), 15 * 60_000);
        expect(Date.parse(w.faelligAt)).toBe(jetztMs + erwarteterBackoff);
        jetztMs = Date.parse(w.faelligAt);
      } else if (v < AUSFALL_WARTE_ENDGUELTIG_MAX_VERSUCHE) {
        expect(r.ausgesetzt).toBe(0);
        expect(w.ausgesetzt).toBeUndefined();
        const erwarteterBackoff = AUSFALL_LANGSAM_BACKOFF_MS[v - AUSFALL_WARTE_MAX_VERSUCHE];
        expect(Date.parse(w.faelligAt)).toBe(jetztMs + erwarteterBackoff);
        jetztMs = Date.parse(w.faelligAt);
      } else {
        expect(r.ausgesetzt).toBe(1);
        expect(w.ausgesetzt).toBe(true);
        expect(w.faelligAt).toBeNull();
      }
    }

    // Even far in the future, exhausted wait record is never retried again, but stays counted as ausgesetzt
    const errEnde = errSpy.mock.calls.length;
    const rSpaeter = await ausfallNachfassen(store, { jetzt: new Date(jetztMs + 24 * 3600_000), opt: { an: true } });
    expect(rSpaeter).toEqual({ bearbeitet: 0, uebersprungen: 0, ausgesetzt: 1 });
    expect(errSpy.mock.calls.length).toBe(errEnde);
    // Logs must emit ALARM with non-PII error code (no raw room key/content)
    const logText = errSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(logText).toContain("ALARM Ausfallkette-Takt:");
    expect(logText).not.toContain(raum);
    expect(logText).not.toContain("kaputtes-json");

    // Claim ownership guard: slow failing worker must NOT delete a newer worker's claim
    const raceStore = memStore();
    const raceRaum = "prod28-race";
    const cKey = claimSchluessel(raceRaum, mandantId, ketteId, 1);
    const fremdClaim = { claimedAt: new Date(t0 + 200_000).toISOString(), token: "newer-worker", grund: "frist" };
    await raceStore.setJSON(ketteSchluessel(raceRaum, mandantId, ketteId), {
      id: ketteId, raum: raceRaum, mandantId, status: "wartet_antwort", version: 1, datum: "2099-01-10", dienstId: "F",
    });
    raceStore.daten.set(`kern:${raceRaum}`, "{kaputtes-json");
    await raceStore.setJSON(warteSchluessel(raceRaum, mandantId, ketteId), {
      raum: raceRaum, mandantId, ketteId, erwarteteVersion: 1, grund: "frist", faelligAt: new Date(t0 - 1000).toISOString(),
    });
    let uebernommen = false;
    raceStore.getWithMetadata = async (k, opt) => {
      if (k === `kern:${raceRaum}` && !uebernommen) {
        uebernommen = true;
        await raceStore.setJSON(cKey, fremdClaim);
      }
      if (!raceStore.daten.has(k)) return null;
      const v = raceStore.daten.get(k);
      return { data: opt && opt.type === "json" ? JSON.parse(v) : v, etag: "1", metadata: {} };
    };
    await ausfallNachfassen(raceStore, { jetzt: new Date(t0), opt: { an: true } });
    expect(uebernommen).toBe(true);
    expect(await raceStore.get(cKey, { type: "json" })).toEqual(fremdClaim);
  });

  it("alarmWebhookUrlPruefen: blocks IPv6 discard-only 0100::/64 and all private/SSRF targets", async () => {
    const { alarmWebhookUrlPruefen } = await import("../server/lib/gesund.mjs");
    expect(alarmWebhookUrlPruefen("https://alarm.example.org/hooks/centric")).toEqual({
      ok: true, url: "https://alarm.example.org/hooks/centric",
    });
    for (const u of [
      "",
      "http://alarm.example.org/hook",
      "https://user:pass@alarm.example.org/hook",
      "https://alarm.example.org/hook?token=secret",
      "https://alarm.example.org/hook#frag",
      "https://localhost/hook",
      "https://127.0.0.1/hook",
      "https://127.1/hook",
      "https://2130706433/hook",
      "https://0x7f.0.0.1/hook",
      "https://0177.0.0.1/hook",
      "https://169.254.169.254/latest/meta-data",
      "https://metadata.google.internal/v1",
      "https://[::1]/hook",
      "https://[::ffff:127.0.0.1]/hook",
      "https://[::ffff:0:127.0.0.1]/hook",
      "https://[0100::1]/hook",
      "https://[64:ff9b::127.0.0.1]/hook",
      "https://[fd00::1]/hook",
      "https://[fe80::1]/hook",
      "https://[ff02::1]/hook",
      "https://0.0.0.0/hook",
    ]) {
      expect(alarmWebhookUrlPruefen(u).ok, u).toBe(false);
    }
  });

  it("webhookSender: cancels response body stream and never leaks secret URL path on errors", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { webhookSender } = await import("../server/lib/gesund.mjs");
    const cancel = vi.fn(async () => {});
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(/** @type {any} */ ({
      ok: true, status: 200, body: { cancel },
    }));
    const url = "https://alarm.example.org/hooks/geheim-pfad-prod28";
    await webhookSender(url)({ dienst: "CENTRIC", art: "alarm", stufe: "warnung", betroffen: ["platz"], zeit: "2026-12-26T10:00:00Z" });
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(fetchSpy.mock.calls[0][1].redirect).toBe("error");
    expect(cancel).toHaveBeenCalledOnce();

    fetchSpy.mockRejectedValueOnce(new TypeError(`fetch failed for ${url}`));
    await webhookSender(url)({ dienst: "CENTRIC", art: "alarm", stufe: "warnung", betroffen: ["platz"], zeit: "2026-12-26T10:00:00Z" });
    const logs = errSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(logs).toContain("TypeError");
    expect(logs).not.toContain("geheim-pfad-prod28");
  });

  it("kanaeleSender: honest disabled state warning and safe handling of missing betroffen", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { kanaeleSender, meldungsText } = await import("../server/lib/alarm-kanaele.mjs");
    const { SCHLUESSEL } = await import("../server/lib/alarm-historie.mjs");

    expect(meldungsText({ art: "alarm", stufe: "warnung", zeit: "2026-12-26T10:00:00Z" }).text).toContain("Betroffen: —");

    // Push device configured, no webhook/mail -> must NOT falsely log "kein Alarmkanal eingerichtet"
    const store = memStore();
    await store.setJSON(SCHLUESSEL, { push: [{ endpoint: "https://push.example.invalid/1" }], mail: "" });
    const push = vi.fn(async () => ({ ok: true }));
    await kanaeleSender({ store, webhook: null, push })({
      dienst: "CENTRIC", art: "alarm", stufe: "warnung", betroffen: ["platz"], zeit: "2026-12-26T10:00:00Z",
    });
    expect(push).toHaveBeenCalledOnce();
    expect(warnSpy).not.toHaveBeenCalled();

    // No webhook, no mail, no push -> honest warning logged
    await store.setJSON(SCHLUESSEL, { push: [], mail: "" });
    await kanaeleSender({ store, webhook: null, push })({
      dienst: "CENTRIC", art: "alarm", stufe: "warnung", zeit: "2026-12-26T10:00:00Z",
    });
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.calls[0][0]).toContain("kein Alarmkanal eingerichtet");
  });

  it("server.mjs tracks in-flight background jobs and awaits them with bounded timeout on SIGTERM", () => {
    const quelle = readFileSync(path.join(WURZEL, "server.mjs"), "utf8");
    expect(quelle).toContain("const laufendeJobs = new Set()");
    expect(quelle).toContain("const jobVerfolgen =");
    expect(quelle).toContain("Promise.allSettled([bindungFertig, hintergrund, jobsFertig])");
    expect(quelle).toContain("Promise.allSettled([...laufendeJobs])");
    expect(quelle).toContain("HINTERGRUND_FRIST_MS");
  });
});

describe("ID 84: Backup/Restore, centric-ki-lauf & Widerrufbuch Restic Scripts", () => {
  let prevPfeffer;
  beforeEach(() => { prevPfeffer = process.env.CENTRIC_PFEFFER; process.env.CENTRIC_PFEFFER = PFEFFER; });
  afterEach(() => {
    if (prevPfeffer === undefined) delete process.env.CENTRIC_PFEFFER;
    else process.env.CENTRIC_PFEFFER = prevPfeffer;
  });

  it("centric-ki-lauf: empty, non-empty and corrupt non-matching .json skipped per STORES; pruefen() rejects SHA-256 mismatch & wiederherstellen() rejects forged entries", async () => {
    const { sichern, pruefen, wiederherstellen, STORES, gehoertInSicherung } = await import("../werkzeug/ablage-sicherung.mjs");
    const kiRegel = STORES["centric-ki-lauf"];
    const erwarteterGrund = kiRegel.klasse === "C" ? "flüchtig (Klasse C)" : "flüchtig (Präfix nicht gesichert)";
    expect(gehoertInSicherung("centric-ki-lauf/evil.json")).toBe(false);
    expect(STORES["centric-takt"].klasse).toBe("C");
    expect(gehoertInSicherung("centric-takt/evil.json")).toBe(false);

    const basis = await neuesTemp("prod28-ki-backup");
    const quelle = path.join(basis, "data");
    const ziel = path.join(basis, "backups");
    const restore = path.join(basis, "restore");
    await mkdir(path.join(quelle, "centric"), { recursive: true });
    await mkdir(path.join(quelle, "centric-ki-lauf"), { recursive: true });

    const validEnvelope = JSON.stringify({ fassung: 1, etag: '"1"', typ: "json", metadata: {}, daten: { ok: true } });
    await writeFile(path.join(quelle, "centric", "ok.json"), validEnvelope);

    // 1. Empty centric-ki-lauf
    const sEmpty = await sichern({ quelle, ziel, jetzt: new Date("2026-12-26T10:00:00Z") });
    expect(sEmpty.manifest.stores["centric-ki-lauf"]).toEqual({ klasse: kiRegel.klasse, dateien: 0, bytes: 0 });
    expect((await pruefen(sEmpty.pfad)).ok).toBe(true);

    // 2. Non-empty + corrupt non-matching .json inside centric-ki-lauf
    await writeFile(path.join(quelle, "centric-ki-lauf", "run1.json"), validEnvelope);
    await writeFile(path.join(quelle, "centric-ki-lauf", "corrupt.json"), "{not-valid-json");
    const sCorrupt = await sichern({ quelle, ziel, jetzt: new Date("2026-12-26T10:01:00Z") });
    expect(sCorrupt.manifest.stores["centric-ki-lauf"]).toEqual({ klasse: kiRegel.klasse, dateien: 0, bytes: 0 });
    expect(sCorrupt.manifest.ausgelassen["centric-ki-lauf"][erwarteterGrund]).toBe(2);
    expect((await pruefen(sCorrupt.pfad)).ok).toBe(true);
    await wiederherstellen({ sicherung: sCorrupt.pfad, ziel: restore, serverPruefen: false });
    expect(existsSync(path.join(restore, "centric", "ok.json"))).toBe(true);
    expect(existsSync(path.join(restore, "centric-ki-lauf", "corrupt.json"))).toBe(false);

    // 3. 1-byte SHA-256 mismatch in daten/centric/ok.json -> pruefen() fails closed
    const tampered = path.join(basis, "tampered");
    await mkdir(path.join(tampered, "daten", "centric"), { recursive: true });
    await writeFile(path.join(tampered, "MANIFEST.json"), await readFile(path.join(sEmpty.pfad, "MANIFEST.json")));
    await writeFile(path.join(tampered, "MANIFEST.sha256"), await readFile(path.join(sEmpty.pfad, "MANIFEST.sha256")));
    await writeFile(path.join(tampered, "FERTIG"), await readFile(path.join(sEmpty.pfad, "FERTIG")));
    await mkdir(path.join(tampered, "daten", "centric-ki-lauf"), { recursive: true });
    await writeFile(
      path.join(tampered, "daten", "centric", "ok.json"),
      validEnvelope.replace("true", "TRUE"),
    );
    const prTampered = await pruefen(tampered);
    expect(prTampered.ok).toBe(false);
    expect(prTampered.fehler.join(" ")).toMatch(/Prüfsumme|Größe/);

    // 4. Forged manifest containing disallowed centric-ki-lauf entry with recomputed hashes -> wiederherstellen() fails closed
    //    (pruefen() validates formal integrity; wiederherstellen() enforces gehoertInSicherung() per repository contract)
    const forged = path.join(basis, "forged");
    await mkdir(path.join(forged, "daten", "centric-ki-lauf"), { recursive: true });
    const evilBytes = Buffer.from(validEnvelope);
    await writeFile(path.join(forged, "daten", "centric-ki-lauf", "evil.json"), evilBytes);
    const forgedManifest = JSON.stringify({
      format: 1,
      werkzeug: "ablage-sicherung",
      erstellt: "2026-12-26T10:02:00.000Z",
      pfefferPruefwert: null,
      stores: { "centric-ki-lauf": { klasse: kiRegel.klasse, dateien: 1, bytes: evilBytes.length } },
      ausgelassen: {},
      konsistenz: "ruhezeit",
      summe: { dateien: 1, bytes: evilBytes.length },
      dateien: [{ pfad: "centric-ki-lauf/evil.json", bytes: evilBytes.length, sha256: sha256(evilBytes) }],
    }, null, 2) + "\n";
    await writeFile(path.join(forged, "MANIFEST.json"), forgedManifest);
    await writeFile(path.join(forged, "MANIFEST.sha256"), `${sha256(forgedManifest)}\n`);
    await writeFile(path.join(forged, "FERTIG"), `FERTIG ${sha256(forgedManifest)}\n`);
    expect((await pruefen(forged)).ok).toBe(true);
    const restoreForged = path.join(basis, "restore-forged");
    await expect(wiederherstellen({ sicherung: forged, ziel: restoreForged, serverPruefen: false }))
      .rejects.toThrow(/nie gesichert werden/);
    expect(existsSync(path.join(restoreForged, "centric-ki-lauf", "evil.json"))).toBe(false);
  });

  async function setupResticEnv({ wbPw = WB_PW, ablagePw = ABLAGE_PW, includePwFileInKonfig = true, resticStub }) {
    const h = await neuesTemp("prod28-wb");
    const k = path.join(h, ".config", "centric-sicherung");
    const stub = path.join(h, "stub");
    const daten = path.join(h, "daten");
    const zustand = path.join(h, "zustand");
    const statusDir = path.join(h, "sicherung");
    await mkdir(k, { recursive: true, mode: 0o700 });
    await mkdir(stub, { recursive: true });
    await mkdir(daten, { recursive: true });
    await mkdir(zustand, { recursive: true });
    await mkdir(statusDir, { recursive: true });
    await writeFile(path.join(h, "dienst.env"), `CENTRIC_PFEFFER=${PFEFFER}\n`, { mode: 0o600 });
    await writeFile(path.join(k, "ablage-pw"), ablagePw, { mode: 0o600 });
    await writeFile(path.join(k, "env"), [
      `RESTIC_REPOSITORY=${path.join(h, "ablage-repo")}`,
      `RESTIC_PASSWORD_FILE=${path.join(k, "ablage-pw")}`,
      "",
    ].join("\n"), { mode: 0o600 });
    await writeFile(path.join(k, "wb-pw"), wbPw, { mode: 0o600 });
    const konfig = path.join(k, "widerrufbuch.env");
    const zeilen = [
      `CENTRIC_PROD_IMAGE=ghcr.io/beispiel/centric@sha256:${"0".repeat(64)}`,
      `CENTRIC_DATEN_PFAD=${daten}`,
      `CENTRIC_ZUSTAND_PFAD=${zustand}`,
      `CENTRIC_ENV_DATEI=${path.join(h, "dienst.env")}`,
      `RESTIC_REPOSITORY=${path.join(h, "wb-repo")}`,
      ...(includePwFileInKonfig ? [`RESTIC_PASSWORD_FILE=${path.join(k, "wb-pw")}`] : []),
      `STATUS_VERZEICHNIS=${statusDir}`,
      `RESTIC_BIN=${path.join(stub, "restic")}`,
      `DOCKER_BIN=${path.join(stub, "docker")}`,
      "ALARM_PING_URL=",
      "",
    ];
    await writeFile(konfig, zeilen.join("\n"), { mode: 0o600 });
    await chmod(konfig, 0o600);
    await writeFile(path.join(stub, "restic"), resticStub, { mode: 0o755 });
    await writeFile(path.join(stub, "docker"), "#!/usr/bin/env bash\necho docker-stub >&2\nexit 99\n", { mode: 0o755 });
    const log = path.join(h, "restic.log");
    return { h, k, konfig, stub, log, statusDir, daten, zustand };
  }

  it.skipIf(!LINUX)("gemeinsam.sh: ignores inherited RESTIC_PASSWORD_FILE and catches CRLF-equal secret files", async () => {
    // 1. Omitted RESTIC_PASSWORD_FILE in config with inherited env var -> exit 78 (fail-closed)
    const a = await setupResticEnv({
      includePwFileInKonfig: false,
      resticStub: "#!/usr/bin/env bash\necho restic-called >> \"$ATTRAPPE_LOG\"\nexit 0\n",
    });
    const r1 = spawnSync("bash", [path.join(WURZEL, "deploy/sicherung/widerrufbuch-init.sh"), a.konfig], {
      encoding: "utf8",
      timeout: 30_000,
      env: {
        PATH: `${a.stub}:${process.env.PATH}`,
        HOME: a.h,
        ATTRAPPE_LOG: a.log,
        RESTIC_PASSWORD_FILE: path.join(a.k, "wb-pw"),
      },
    });
    expect(r1.status).toBe(78);
    expect(r1.stderr).toMatch(/RESTIC_PASSWORD_FILE fehlt/);
    expect(existsSync(a.log)).toBe(false);

    // 2. Identical secret differing only by CRLF vs LF -> exit 78 (no secret leaked)
    const b = await setupResticEnv({
      wbPw: `${ABLAGE_PW}\r\n`,
      ablagePw: `${ABLAGE_PW}\n`,
      resticStub: "#!/usr/bin/env bash\necho restic-called >> \"$ATTRAPPE_LOG\"\nexit 0\n",
    });
    const r2 = spawnSync("bash", [path.join(WURZEL, "deploy/sicherung/widerrufbuch-init.sh"), b.konfig], {
      encoding: "utf8",
      timeout: 30_000,
      env: { PATH: `${b.stub}:${process.env.PATH}`, HOME: b.h, ATTRAPPE_LOG: b.log },
    });
    expect(r2.status).toBe(78);
    expect(r2.stderr).toMatch(/gleicht dem der Sicherung der Ablage/);
    expect(r2.stdout + r2.stderr).not.toContain(ABLAGE_PW);
    expect(existsSync(b.log)).toBe(false);
  });

  it.skipIf(!LINUX)("widerrufbuch-init.sh: fails closed WITHOUT calling init on locked repo (11), wrong pw (12), or error (1)", async () => {
    for (const [rc, muster] of [
      [11, /gesperrt/],
      [12, /NIE neu anlegen/],
      [1, /restic cat config gescheitert/],
    ]) {
      const a = await setupResticEnv({
        resticStub: `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$ATTRAPPE_LOG"
if [[ "\${1:-}" == version ]]; then echo "restic 0.17.3"; exit 0; fi
if [[ "\${1:-}" == cat ]]; then echo "simulated error ${rc}" >&2; exit ${rc}; fi
if [[ "\${1:-}" == init ]]; then echo "UNEXPECTED INIT" >&2; exit 99; fi
exit 1
`,
      });
      const r = spawnSync("bash", [path.join(WURZEL, "deploy/sicherung/widerrufbuch-init.sh"), a.konfig], {
        encoding: "utf8",
        timeout: 30_000,
        env: { PATH: `${a.stub}:${process.env.PATH}`, HOME: a.h, ATTRAPPE_LOG: a.log },
      });
      const aus = `${r.stdout}${r.stderr}`;
      expect(r.status, `rc=${rc}\n${aus}`).toBe(4);
      expect(aus, `rc=${rc}`).toMatch(muster);
      expect(aus).not.toContain(WB_PW);
      const calls = readFileSync(a.log, "utf8");
      expect(calls).not.toContain("init");
      expect(calls).not.toContain(WB_PW);
    }
  });

  it.skipIf(!LINUX)("widerrufbuch-sicherung.sh: fails closed (exit 4) on missing repo, wrong pw, locked repo without leaking password", async () => {
    for (const rc of [10, 11, 12]) {
      const a = await setupResticEnv({
        resticStub: `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$ATTRAPPE_LOG"
if [[ "\${1:-}" == version ]]; then echo "restic 0.17.3"; exit 0; fi
echo "restic-fail-${rc}" >&2
exit ${rc}
`,
      });
      const r = spawnSync("bash", [path.join(WURZEL, "deploy/sicherung/widerrufbuch-sicherung.sh"), a.konfig], {
        encoding: "utf8",
        timeout: 30_000,
        env: { PATH: `${a.stub}:${process.env.PATH}`, HOME: a.h, ATTRAPPE_LOG: a.log },
      });
      const aus = `${r.stdout}${r.stderr}`;
      expect(r.status, `rc=${rc}\n${aus}`).toBe(4);
      expect(aus).not.toContain(WB_PW);
      expect(aus).not.toContain(ABLAGE_PW);
      const calls = readFileSync(a.log, "utf8");
      expect(calls).not.toContain(WB_PW);
      expect(calls).not.toContain("--password");
    }
  });
});

describe("ID 73: Audit/Spur/30d (Read-only hash-chain & retention boundary checks)", () => {
  it("loeschbuch hash-chain: detects entry tamper, broken vor-link, rollback, and rejects diverging merge", async () => {
    const {
      loeschbuchNeu,
      eintragAnhaengen,
      loeschbuchSiegel,
      loeschbuchPruefen,
      loeschbuchFehlend,
      loeschbuchVereinen,
    } = await import("../server/lib/loeschbuch.mjs");

    const b = loeschbuchNeu();
    expect(eintragAnhaengen(b, { art: "person", raum: "r1", mandantId: "m1", personId: "p1" }, "2026-12-01", PFEFFER)).toBe(true);
    expect(eintragAnhaengen(b, { art: "person", raum: "r1", mandantId: "m1", personId: "p2" }, "2026-12-02", PFEFFER)).toBe(true);
    b.siegel = loeschbuchSiegel(b, PFEFFER);
    expect(() => loeschbuchPruefen(structuredClone(b), PFEFFER)).not.toThrow();

    // Tampered entry field rejected
    const tampered = structuredClone(b);
    tampered.eintraege[0].am = "2026-11-30";
    expect(() => loeschbuchPruefen(tampered, PFEFFER)).toThrow(/Kette|Siegel/);

    // Broken vor-link rejected even with recomputed file seal
    const brokenChain = structuredClone(b);
    brokenChain.eintraege[1].vor = "a".repeat(64);
    brokenChain.siegel = loeschbuchSiegel(brokenChain, PFEFFER);
    expect(() => loeschbuchPruefen(brokenChain, PFEFFER)).toThrow(/Kette/);

    // Rollback (truncated chain) detected by loeschbuchFehlend
    const older = structuredClone(b);
    older.eintraege.pop();
    older.siegel = loeschbuchSiegel(older, PFEFFER);
    expect(loeschbuchFehlend(older, b)).toBe(1);
    expect(loeschbuchFehlend(b, older)).toBe(0);

    // Diverging chain merge refused
    const fork = structuredClone(older);
    eintragAnhaengen(fork, { art: "person", raum: "r1", mandantId: "m1", personId: "p-other" }, "2026-12-03", PFEFFER);
    expect(() => loeschbuchVereinen(structuredClone(b), fork)).toThrow(/widersprechen/);
  });

  it("spurfrist & spurAufraeumen: exact 30-day boundary, vorlaeufig dry-run, fail-closed on invalid date", async () => {
    const tmp = await neuesTemp("prod28-spur");
    const prevDaten = process.env.CENTRIC_DATEN;
    const prevAblage = process.env.CENTRIC_ABLAGE;
    process.env.CENTRIC_DATEN = tmp;
    process.env.CENTRIC_ABLAGE = "dateien";
    try {
      const { spurFristLauf, herkunftKuerzen } = await import("../server/lib/spurfrist.mjs");
      const { alleBestaetigt } = await import("../server/lib/loeschregeln.mjs");
      const { getStore } = await import("../server/lib/ablage.mjs");
      const spurStore = getStore({ name: "centric-spur", consistency: "strong" });
      const store = memStore();
      const jetzt = new Date("2026-12-26T12:00:00Z"); // 30 days ago = 2026-11-26

      await spurStore.setJSON("2026-11-25/fehler/alt", { zeit: "2026-11-25T12:00:00Z", art: "fehler" });
      await spurStore.setJSON("2026-11-26/fehler/grenze", { zeit: "2026-11-26T12:00:00Z", art: "fehler" });
      await spurStore.setJSON("2026-12-26/fehler/heute", { zeit: "2026-12-26T12:00:00Z", art: "fehler" });

      await store.setJSON("selbststarts", [
        { raum: "t-alt", angelegt: "2026-11-26T11:59:59.999Z", herkunft: "h-alt" },
        { raum: "t-grenze", angelegt: "2026-11-26T12:00:00.000Z", herkunft: "h-grenze" },
        { raum: "t-kaputt", angelegt: "kein-datum", herkunft: "h-kaputt" },
      ]);

      // Default LOESCHREGELN (AUFB-SPUR-01 & AUFB-SELBSTSTART-HERKUNFT-01 vorlaeufig): counts only, deletes nothing
      const trocken = await spurFristLauf(store, { jetzt });
      expect(trocken.spur).toMatchObject({ faellig: 1, geloescht: 0, loescht: false });
      expect(trocken.herkunft).toMatchObject({ faellig: 1, entfernt: 0, ohneDatum: 1, loescht: false });
      expect(await spurStore.get("2026-11-25/fehler/alt", { type: "json" })).not.toBeNull();

      // Confirmed rules: removes ONLY >30d entries; keeps exact 30d boundary and invalid date fail-closed
      const scharf = await spurFristLauf(store, { jetzt, regeln: alleBestaetigt() });
      expect(scharf.spur).toMatchObject({ faellig: 1, geloescht: 1, loescht: true });
      expect(scharf.herkunft).toMatchObject({ faellig: 1, entfernt: 1, ohneDatum: 1, loescht: true });
      expect(await spurStore.get("2026-11-25/fehler/alt", { type: "json" })).toBeNull();
      expect(await spurStore.get("2026-11-26/fehler/grenze", { type: "json" })).not.toBeNull();
      expect(await spurStore.get("2026-12-26/fehler/heute", { type: "json" })).not.toBeNull();
      const nach = await store.get("selbststarts", { type: "json" });
      expect(nach.find((e) => e.raum === "t-alt").herkunft).toBeUndefined();
      expect(nach.find((e) => e.raum === "t-grenze").herkunft).toBe("h-grenze");
      expect(nach.find((e) => e.raum === "t-kaputt").herkunft).toBe("h-kaputt");

      // Direct unit check on herkunftKuerzen
      expect((await herkunftKuerzen(store, { jetzt, trocken: false })).faellig).toBe(0);
    } finally {
      if (prevDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = prevDaten;
      if (prevAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = prevAblage;
    }
  });
});
