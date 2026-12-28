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

describe("Y-OPS Regressionen (AUDIT-JOBS-ROOMDEL-APP133)", () => {
  it("1. raumLoeschen-Aufrufer verdrahten kiBereinigen (kiRaumBereinigen) und lassen FIX-17 Klasse-B-Whitelist intakt", async () => {
    const { testbetriebeAufraeumen, AUFBEWAHRUNG_TAGE } = await import("../server/lib/aufraeumen.mjs");
    const { zurueckrollen } = await import("../server/lib/provisionierung.mjs");
    const { ergebnisSchluessel, kontextSchluessel, VORMERKUNG_PRAEFIX } = await import("../server/lib/intelligence/gateway/ergebnis.mjs");
    const { STORES } = await import("../werkzeug/ablage-sicherung.mjs");
    const { TEST_PRAEFIX } = { TEST_PRAEFIX: "t-yops-" };

    // FIX-17 whitelist intact (Wave-25X narrowed ki:nacht: -> ki:nacht:hb: so ki:nacht:erg: stays volatile)
    expect(STORES["centric-ki-lauf"]).toEqual({
      klasse: "B",
      nur: ["ki:lk:", "ki:zaehler:", "ki:loeschung:", "ki:nacht:hb:", "ki:kosten:"],
    });

    const { kiRaumBereinigen } = await import("../server/lib/intelligence/gateway/loeschlauf.mjs");
    // All 5 direct entry callers wire kiRaumBereinigen + centric-ki-lauf; server.mjs binds via daten.mjs hook; server/lib/* stays strictly free of intelligence/ imports (Strang-C)
    for (const rel of [
      "server/funktionen/daten.mjs",
      "server/funktionen/starten.mjs",
      "server/funktionen/anmeldung.mjs",
      "werkzeug/staging-aufraeumen.mjs",
      "werkzeug/testbetrieb-anlegen.mjs",
    ]) {
      const quelle = readFileSync(path.join(WURZEL, rel), "utf8");
      expect(quelle, rel).toContain("kiRaumBereinigen");
      expect(quelle, rel).toContain("kiBereinigen");
      expect(quelle, rel).toContain("centric-ki-lauf");
    }
    const serverQuelle = readFileSync(path.join(WURZEL, "server.mjs"), "utf8");
    expect(serverQuelle, "server.mjs").toContain("kiRaumBereinigenHaken");
    expect(serverQuelle, "server.mjs").toContain("kiBereinigen");
    expect(serverQuelle, "server.mjs").not.toMatch(/intelligence\/gateway/);
    for (const rel of ["server/lib/aufraeumen.mjs", "server/lib/provisionierung.mjs"]) {
      const quelle = readFileSync(path.join(WURZEL, rel), "utf8");
      expect(quelle, rel).toContain("kiBereinigen");
      expect(quelle, rel).not.toMatch(/intelligence\//);
    }

    // Runtime: testbetriebeAufraeumen cleans expired room's KI entries & marker via injected kiBereinigen callback, preserves neighbor
    const fp = "a".repeat(64);
    const jetztMs = Date.UTC(2026, 11, 26, 12, 0, 0);
    const abgelaufen = new Date(jetztMs - (AUFBEWAHRUNG_TAGE + 10) * 86_400_000).toISOString();
    const rAlt = `${TEST_PRAEFIX}alt`;
    const rNachbar = `${TEST_PRAEFIX}nachbar`;
    const tmpDaten = await neuesTemp("yops-aufraeumen");
    const prevDaten = process.env.CENTRIC_DATEN;
    const prevAblage = process.env.CENTRIC_ABLAGE;
    const prevLoeschbuch = process.env.CENTRIC_LOESCHBUCH;
    process.env.CENTRIC_DATEN = tmpDaten;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_LOESCHBUCH = "false";
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const sitzungen = getStore({ name: "centric-sitzungen", consistency: "strong" });
      const kiDefault = getStore({ name: "centric-ki-lauf", consistency: "strong" });
      await store.setJSON(`kern:${rAlt}`, {
        version: 9,
        mandanten: [{ id: "m1", status: "test", selbstAngelegt: true, laeuftAb: abgelaufen, personen: [] }],
      });
      await kiDefault.setJSON(ergebnisSchluessel(rAlt, fp), { art: "erg", raum: rAlt });
      await kiDefault.setJSON(kontextSchluessel(rAlt, "ctx-00000001"), { art: "ktx", raum: rAlt });
      await kiDefault.setJSON(ergebnisSchluessel(rNachbar, fp), { art: "erg", raum: rNachbar });

      const auf = await testbetriebeAufraeumen(store, sitzungen, {
        jetzt: jetztMs,
        kiBereinigen: (r) => kiRaumBereinigen(kiDefault, r),
      });
      expect(auf.fehler).toEqual([]);
      expect(auf.geloescht).toContain(rAlt);
      expect(await kiDefault.get(ergebnisSchluessel(rAlt, fp), { type: "json" })).toBeNull();
      expect(await kiDefault.get(kontextSchluessel(rAlt, "ctx-00000001"), { type: "json" })).toBeNull();
      expect(await kiDefault.get(`${VORMERKUNG_PRAEFIX}${encodeURIComponent(rAlt)}`, { type: "json" })).toBeNull();
      expect(await kiDefault.get(ergebnisSchluessel(rNachbar, fp), { type: "json" })).not.toBeNull();

      // Runtime: zurueckrollen cleans target room's KI entries via injected kiBereinigen callback & preserves neighbor
      const kiStore = memStore();
      const rRueck = `${TEST_PRAEFIX}rueck`;
      const store2 = memStore();
      await store2.setJSON(`kern:${rRueck}`, { version: 9, mandanten: [{ id: "m2", personen: [] }] });
      await store2.setJSON("account:acc-1", { id: "acc-1", testbetriebRaum: rRueck });
      await kiStore.setJSON(ergebnisSchluessel(rRueck, fp), { art: "erg", raum: rRueck });
      await kiStore.setJSON(kontextSchluessel(rRueck, "ctx-00000002"), { art: "ktx", raum: rRueck });
      await kiStore.setJSON(ergebnisSchluessel(rNachbar, fp), { art: "erg", raum: rNachbar });
      const resZurueck = await zurueckrollen(store2, memStore(), "acc-1", rRueck, {
        kiBereinigen: (r) => kiRaumBereinigen(kiStore, r),
      });
      expect(resZurueck).toEqual({ ok: true });
      expect(await kiStore.get(ergebnisSchluessel(rRueck, fp), { type: "json" })).toBeNull();
      expect(await kiStore.get(kontextSchluessel(rRueck, "ctx-00000002"), { type: "json" })).toBeNull();
      expect(await kiStore.get(ergebnisSchluessel(rNachbar, fp), { type: "json" })).not.toBeNull();
    } finally {
      if (prevDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = prevDaten;
      if (prevAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = prevAblage;
      if (prevLoeschbuch === undefined) delete process.env.CENTRIC_LOESCHBUCH; else process.env.CENTRIC_LOESCHBUCH = prevLoeschbuch;
    }
  });

  it.skipIf(!LINUX)("2. deploy/sicherung-Skripte entfernen geerbtes RESTIC_REPOSITORY_FILE", async () => {
    for (const rel of [
      "deploy/sicherung/gemeinsam.sh",
      "deploy/sicherung/widerrufbuch-init.sh",
      "deploy/sicherung/widerrufbuch-sicherung.sh",
    ]) {
      expect(readFileSync(path.join(WURZEL, rel), "utf8"), rel).toMatch(/\bunset\b[^\n]*\bRESTIC_REPOSITORY_FILE\b/);
    }

    const h = await neuesTemp("yops-restic-repo-file");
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
    await writeFile(path.join(k, "ablage-pw"), ABLAGE_PW, { mode: 0o600 });
    await writeFile(path.join(k, "wb-pw"), WB_PW, { mode: 0o600 });
    await writeFile(path.join(k, "env"), `RESTIC_REPOSITORY=${path.join(h, "ablage-repo")}\nRESTIC_PASSWORD_FILE=${path.join(k, "ablage-pw")}\n`, { mode: 0o600 });
    const repoFile = path.join(h, "injected-repo-file");
    await writeFile(repoFile, "/evil/inherited/repo\n", { mode: 0o600 });

    const seenEnv = path.join(h, "seen.env");
    await writeFile(path.join(stub, "restic"), `#!/usr/bin/env bash
printf 'RRF=%s\\n' "\${RESTIC_REPOSITORY_FILE-<UNSET>}" >> "$SEEN_ENV"
if [[ "\${1:-}" == version ]]; then echo "restic 0.17.3"; exit 0; fi
if [[ "\${1:-}" == cat ]]; then exit 0; fi
if [[ "\${1:-}" == check ]]; then exit 0; fi
exit 1
`, { mode: 0o755 });
    await writeFile(path.join(stub, "docker"), "#!/usr/bin/env bash\nexit 99\n", { mode: 0o755 });

    // (a) Omitted RESTIC_REPOSITORY in config + inherited RESTIC_REPOSITORY_FILE -> Exit 78
    const konfigOhneRepo = path.join(k, "ohne-repo.env");
    await writeFile(konfigOhneRepo, [
      `CENTRIC_PROD_IMAGE=ghcr.io/beispiel/centric@sha256:${"0".repeat(64)}`,
      `CENTRIC_DATEN_PFAD=${daten}`,
      `CENTRIC_ZUSTAND_PFAD=${zustand}`,
      `CENTRIC_ENV_DATEI=${path.join(h, "dienst.env")}`,
      `RESTIC_PASSWORD_FILE=${path.join(k, "wb-pw")}`,
      `STATUS_VERZEICHNIS=${statusDir}`,
      `RESTIC_BIN=${path.join(stub, "restic")}`,
      `DOCKER_BIN=${path.join(stub, "docker")}`,
      "ALARM_PING_URL=",
      "",
    ].join("\n"), { mode: 0o600 });
    await chmod(konfigOhneRepo, 0o600);
    const rFail = spawnSync("bash", [path.join(WURZEL, "deploy/sicherung/widerrufbuch-init.sh"), konfigOhneRepo], {
      encoding: "utf8",
      timeout: 30_000,
      env: { PATH: `${stub}:${process.env.PATH}`, HOME: h, SEEN_ENV: seenEnv, RESTIC_REPOSITORY_FILE: repoFile },
    });
    expect(rFail.status).toBe(78);
    expect(rFail.stderr).toMatch(/RESTIC_REPOSITORY fehlt/);
    expect(existsSync(seenEnv)).toBe(false);

    // (b) Valid config + inherited RESTIC_REPOSITORY_FILE -> restic sees RESTIC_REPOSITORY_FILE unset
    const konfigOk = path.join(k, "widerrufbuch.env");
    await writeFile(konfigOk, [
      `CENTRIC_PROD_IMAGE=ghcr.io/beispiel/centric@sha256:${"0".repeat(64)}`,
      `CENTRIC_DATEN_PFAD=${daten}`,
      `CENTRIC_ZUSTAND_PFAD=${zustand}`,
      `CENTRIC_ENV_DATEI=${path.join(h, "dienst.env")}`,
      `RESTIC_REPOSITORY=${path.join(h, "wb-repo")}`,
      `RESTIC_PASSWORD_FILE=${path.join(k, "wb-pw")}`,
      `STATUS_VERZEICHNIS=${statusDir}`,
      `RESTIC_BIN=${path.join(stub, "restic")}`,
      `DOCKER_BIN=${path.join(stub, "docker")}`,
      "ALARM_PING_URL=",
      "",
    ].join("\n"), { mode: 0o600 });
    await chmod(konfigOk, 0o600);
    const rInit = spawnSync("bash", [path.join(WURZEL, "deploy/sicherung/widerrufbuch-init.sh"), konfigOk], {
      encoding: "utf8",
      timeout: 30_000,
      env: { PATH: `${stub}:${process.env.PATH}`, HOME: h, SEEN_ENV: seenEnv, RESTIC_REPOSITORY_FILE: repoFile },
    });
    expect(rInit.status, rInit.stderr).toBe(0);
    const zeilen = readFileSync(seenEnv, "utf8").trim().split("\n");
    expect(zeilen.length).toBeGreaterThanOrEqual(2);
    expect(zeilen.every((z) => z === "RRF=<UNSET>")).toBe(true);

    // (c) widerrufbuch-sicherung.sh also sees RESTIC_REPOSITORY_FILE unset when calling restic
    await writeFile(seenEnv, "");
    const rSich = spawnSync("bash", [path.join(WURZEL, "deploy/sicherung/widerrufbuch-sicherung.sh"), konfigOk], {
      encoding: "utf8",
      timeout: 30_000,
      env: { PATH: `${stub}:${process.env.PATH}`, HOME: h, SEEN_ENV: seenEnv, RESTIC_REPOSITORY_FILE: repoFile },
    });
    // Exits 1 later because no Widerrufbuch exists in empty zustand, after restic version/cat ran
    expect(rSich.status).toBe(1);
    const sichZeilen = readFileSync(seenEnv, "utf8").trim().split("\n");
    expect(sichZeilen.length).toBeGreaterThanOrEqual(2);
    expect(sichZeilen.every((z) => z === "RRF=<UNSET>")).toBe(true);
  });

  it("3. ausfallNachfassen-Erschöpfung meldet PII-frei über alarmGeber (dedupliziert, Erinnerung, Entwarnung)", async () => {
    const { ausfallAlarmBeobachter } = await import("../server/lib/gesund.mjs");
    const { ausfallNachfassen, AUSFALL_WARTE_ENDGUELTIG_MAX_VERSUCHE, ketteSchluessel, warteSchluessel } =
      await import("../server/lib/ausfallkette-takt.mjs");
    vi.spyOn(console, "error").mockImplementation(() => {});

    const meldungen = [];
    const senden = vi.fn(async (n) => { meldungen.push(n); });
    const beobachten = ausfallAlarmBeobachter({ senden, wiederholungMs: 60_000 });
    const t0 = Date.parse("2026-12-26T12:00:00Z");

    // Healthy state before any failure: silent
    expect(await beobachten({ bearbeitet: 0, uebersprungen: 0, ausgesetzt: 0 }, t0)).toBeNull();
    expect(senden).not.toHaveBeenCalled();

    // Feed real ausfallNachfassen exhaustion into ausfallAlarmBeobachter (no PII!)
    const store = memStore();
    const raum = "geheimraum-yops";
    const mandant = "mandant-prod28-geheim";
    const kette = "kette-prod28-geheim";
    await store.setJSON(ketteSchluessel(raum, mandant, kette), {
      id: kette, raum, mandantId: mandant, status: "wartet_antwort", version: 1, datum: "2099-01-10", dienstId: "F",
    });
    store.daten.set(`kern:${raum}`, "{kaputt");
    await store.setJSON(warteSchluessel(raum, mandant, kette), {
      raum, mandantId: mandant, ketteId: kette, erwarteteVersion: 1, grund: "frist",
      versuche: AUSFALL_WARTE_ENDGUELTIG_MAX_VERSUCHE - 1,
      faelligAt: new Date(t0 - 1000).toISOString(),
    });
    const erg = await ausfallNachfassen(store, { jetzt: new Date(t0), opt: { an: true } });
    expect(erg.ausgesetzt).toBe(1);

    expect(await beobachten(erg, t0)).toBe("alarm");
    expect(meldungen).toHaveLength(1);
    expect(meldungen[0]).toMatchObject({ dienst: "CENTRIC", art: "alarm", stufe: "warnung", betroffen: ["ausfallkette"] });
    const roh = JSON.stringify(meldungen[0]);
    expect(roh).not.toContain(raum);
    expect(roh).not.toContain(mandant);
    expect(roh).not.toContain(kette);
    expect(roh).not.toContain("kaputt");

    // Deduplicated before wiederholungMs, reminder at +wiederholungMs, recovery on ausgesetzt=0
    expect(await beobachten({ ausgesetzt: 1 }, t0 + 10_000)).toBeNull();
    expect(await beobachten({ ausgesetzt: 1 }, t0 + 60_000)).toBe("erinnerung");
    expect(await beobachten({ ausgesetzt: 0 }, t0 + 70_000)).toBe("entwarnung");
    expect(meldungen[2]).toMatchObject({ art: "entwarnung", stufe: "ok", betroffen: [] });

    // server.mjs wires ausfallAlarmBeobachter to ausfallNachfassen return value guarded by !beendet
    const serverSrc = readFileSync(path.join(WURZEL, "server.mjs"), "utf8");
    expect(serverSrc).toContain("const ausfallAlarm = ausfallAlarmBeobachter();");
    expect(serverSrc).toContain("const ergebnis = await ausfallNachfassen(store,");
    expect(serverSrc).toMatch(/if \(!beendet[\s\S]{0,120}ausfallAlarm\(ergebnis\)/);
  });

  it("4. lage.mjs meldet VAPID nur getrimmt und nur wenn VAPID_PUBLIC UND VAPID_PRIVATE gesetzt sind", async () => {
    const tmp = await neuesTemp("yops-lage-vapid");
    const prev = {
      CENTRIC_DATEN: process.env.CENTRIC_DATEN,
      CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
      CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
      VAPID_PUBLIC: process.env.VAPID_PUBLIC,
      VAPID_PRIVATE: process.env.VAPID_PRIVATE,
    };
    process.env.CENTRIC_DATEN = tmp;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = PFEFFER;
    try {
      const lage = (await import("../server/funktionen/lage.mjs")).default;
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const { token } = await sitzungAnlegen({ bestand: "r-yops-lage", name: "betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null }, 600_000);
      const abrufen = async (pub, priv) => {
        if (pub === undefined) delete process.env.VAPID_PUBLIC; else process.env.VAPID_PUBLIC = pub;
        if (priv === undefined) delete process.env.VAPID_PRIVATE; else process.env.VAPID_PRIVATE = priv;
        const r = await lage(new Request("http://pruef.invalid/lage?tage=1", {
          headers: { host: "pruef.invalid", origin: "http://pruef.invalid", "x-forwarded-for": "10.28.0.1", authorization: `Bearer ${token}` },
        }), {});
        expect(r.status).toBe(200);
        return (await r.json()).meldungen.kanaele.vapid;
      };
      expect(await abrufen(undefined, undefined)).toBeNull();
      expect(await abrufen("pub-only", undefined)).toBeNull();
      expect(await abrufen("pub-only", "   \t ")).toBeNull();
      expect(await abrufen("   \t ", "priv-only")).toBeNull();
      expect(await abrufen("  pub-trim-ok \n", "  priv-trim-ok ")).toBe("pub-trim-ok");
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
  });

  it("5. deploy/compose.yml setzt explizit stop_grace_period: 15s", () => {
    const compose = readFileSync(path.join(WURZEL, "deploy/compose.yml"), "utf8");
    expect(compose).toMatch(/^ {4}stop_grace_period: 15s$/m);
  });
});
