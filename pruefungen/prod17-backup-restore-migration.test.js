/* ==========================================================================
   PROD-17 — BACKUP / RESTORE, EPOCH, REVOCATION & CROSS-RELEASE MIGRATION REHEARSAL

   End-to-end local rehearsal in disposable temp directories (ZERO prod access):
     1. Multi-tenant synthetic seed:
        - `demo-klinik` via `werkzeug/demo-klinik-seed.mjs`
        - non-demo room (`prod17-klinik-nord`) with 2FA-enabled `leitung`,
          revoked access code (pre- & post-backup), closed month `2026-12`,
          `2027-01` plan, BE-02 price snapshot + contract anchor,
          KI-budget ledger, Art. 17 deletion-control audit/pause, erasure
          markers, nachtlauf state & excluded caches (`centric-ki-lauf`),
          Art. 16 correction, Art. 17 erasure locks (`loeschbuch.mjs`)
     2. Canonical backup via `werkzeug/ablage-sicherung.mjs sichern` +
        `pruefen` + 1-byte tamper-detection negative tests (fail-closed)
     3. Restore via `wiederherstellen --ersetzen --zustand`:
        - 100% file/SHA parity on clean restore
        - key epoch rotated, revoked codes stay revoked across restore,
          Art. 17 erasure locks stay enforced, `demo-klinik --pruefen` ok:true,
          closed `2026-12` snapshot byte-identical, BE-02 / Art. 16 / 2FA intact,
          real `server.mjs` starts healthy and passes read-only & auth checks
     4. `widerrufbuch` / `zustand` preservation & edge cases:
        - `widerrufbuch-pruefen`, `widerrufstand`
        - missing / wrong `CENTRIC_PFEFFER` (fail-closed)
        - interrupted write journal recovery (`.tmp` cleanup, truncated
          `widerrufstand-protokoll.jsonl`, corrupted `.wiederhergestellt.json`)
        - read-only directories (`0o500`) fail-closed
   ========================================================================== */
// zeit-ok: real server process + CLI tools run on wall clock in isolated temp dirs.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIMIT = 180_000;
const PFEFFER = "prod17-rehearsal-pfeffer-nur-zum-pruefen-9a4e7c21";
const PFEFFER_FALSCH = "prod17-falscher-pfeffer-nur-zum-pruefen-1b8f0d33";
const PASSWORT = "prod17-konto-passwort-nur-zum-pruefen-2027";
const RAUM = "prod17-klinik-nord";
const MANDANT = "m-prod17";
const ERASED_RAUM = "prod17-erased-room";
const STICHTAG = "2026-12-25";

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const ip = () => `10.17.${(randomBytes(1)[0] % 200) + 1}.${(randomBytes(1)[0] % 200) + 1}`;

const freierPort = () => new Promise((ok, nein) => {
  const s = createServer();
  s.once("error", nein);
  s.listen(0, "127.0.0.1", () => {
    const { port } = /** @type {any} */ (s.address());
    s.close(() => ok(port));
  });
});

function cli(skriptRel, args, { env = {} } = {}) {
  const r = spawnSync(process.execPath, [path.join(WURZEL, skriptRel), ...args], {
    cwd: WURZEL,
    encoding: "utf8",
    timeout: 60_000,
    env: {
      ...process.env,
      NODE_OPTIONS: "",
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: PFEFFER,
      ...env,
    },
  });
  return {
    code: r.status,
    stdout: r.stdout || "",
    stderr: r.stderr || "",
    aus: `${r.stdout || ""}\n${r.stderr || ""}`,
  };
}

async function serverStarten({ daten, zustand, statik, env = {} }) {
  const port = await freierPort();
  const basis = `http://127.0.0.1:${port}`;
  let log = "";
  const p = spawn(process.execPath, ["server.mjs"], {
    cwd: WURZEL,
    env: {
      ...process.env,
      NODE_OPTIONS: "",
      NODE_ENV: "production",
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      PORT: String(port),
      CENTRIC_DATEN: daten,
      CENTRIC_ZUSTAND: zustand,
      CENTRIC_STATIK: statik,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_ADMIN: "prod17-verwalter-nur-zum-pruefen-4d2c",
      CENTRIC_PFEFFER: PFEFFER,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      CENTRIC_AUFRAEUMEN: "aus",
      CENTRIC_UEBERWACHUNG: "aus",
      CENTRIC_ZUSTELL_TAKT: "aus",
      CENTRIC_GESUND_CACHE_MS: "0",
      CENTRIC_LOESCHBUCH: "true",
      CENTRIC_BERICHTIGUNG_NACHTRAG: "true",
      CENTRIC_DEMO: "true",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  p.stdout.on("data", (d) => { log += d; });
  p.stderr.on("data", (d) => { log += d; });
  for (let i = 0; i < 300; i++) {
    if (await fetch(`${basis}/gesund`).then(() => true, () => false)) break;
    if (p.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (p.exitCode !== null) throw new Error(`Server beendet (exit ${p.exitCode}):\n${log}`);
  const stoppen = () => new Promise((ok) => {
    if (p.exitCode !== null) return ok(undefined);
    const not = setTimeout(() => p.kill("SIGKILL"), 5000);
    p.once("exit", () => { clearTimeout(not); ok(undefined); });
    p.kill("SIGTERM");
  });
  return { basis, stoppen, log: () => log };
}

async function shaMapVonManifest(sicherungDir, datenDir) {
  const manifest = JSON.parse(await readFile(path.join(sicherungDir, "MANIFEST.json"), "utf8"));
  const map = new Map();
  for (const d of manifest.dateien) {
    const buf = await readFile(path.join(datenDir, d.pfad));
    map.set(d.pfad, sha256(buf));
  }
  return { manifest, map };
}

describe("PROD-17: Backup/Restore, Epoch, Revocation & Cross-Release Migration Rehearsal", () => {
  let BASIS, DATEN, ZUSTAND, STATIK, SICH;
  let S0_PFAD;
  let M;

  const CODE_VORHER = "PROD17-REVOKED-PRE-9104";
  const CODE_NACHHER = "PROD17-REVOKED-POST-8205";
  const LEITUNG_EMAIL = "leitung-prod17@example.invalid";
  let leitungAccountId;
  let leitungTotpGeheimnis;
  let scherbe202612Pfad;
  let scherbe202612ShaVorher;
  let epocheVorRestore;
  let kiBHash;
  let kiUnrolledEvKey;
  let kiLkVorgangId;
  let kiLkScopeHash;
  let kiLkLogKopfVorher;
  let kiLoeschKey;
  let kiNachtKey;
  let kiNachtEinheit;
  let kiErgKey;
  let kiKtxKey;

  beforeAll(async () => {
    BASIS = await mkdtemp(path.join(tmpdir(), "centric-prod17-"));
    DATEN = path.join(BASIS, "data");
    ZUSTAND = path.join(BASIS, "zustand");
    STATIK = path.join(BASIS, "statik");
    SICH = path.join(BASIS, "sicherungen");
    await Promise.all([
      mkdir(DATEN, { recursive: true, mode: 0o700 }),
      mkdir(ZUSTAND, { recursive: true, mode: 0o700 }),
      mkdir(STATIK, { recursive: true, mode: 0o700 }),
      mkdir(SICH, { recursive: true, mode: 0o700 }),
    ]);
    await writeFile(path.join(STATIK, "index.html"), "<!doctype html><title>prod17</title>");

    process.env.CENTRIC_DATEN = DATEN;
    process.env.CENTRIC_ZUSTAND = ZUSTAND;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = PFEFFER;
    process.env.CENTRIC_LOESCHBUCH = "true";

    M = {
      ablage: await import("../server/lib/ablage.mjs"),
      accounts: await import("../server/lib/accounts.mjs"),
      passwoerter: await import("../server/lib/passwoerter.mjs"),
      bestand: await import("../server/lib/bestand.mjs"),
      konten: await import("../server/lib/konten.mjs"),
      codes: await import("../server/lib/codes.mjs"),
      kontofaktor: await import("../server/lib/kontofaktor.mjs"),
      zweifaktor: await import("../server/lib/zweifaktor.mjs"),
      wb: await import("../server/lib/widerrufbuch.mjs"),
      kb: await import("../server/lib/kontowiderrufbuch.mjs"),
      lb: await import("../server/lib/loeschbuch.mjs"),
      epoche: await import("../server/lib/schluesselepoche.mjs"),
      preise: await import("../server/lib/preise.mjs"),
      vertrag: await import("../server/lib/vertragsstatus.mjs"),
      vertragAblage: await import("../server/lib/vertragsstatus-ablage.mjs"),
      berichtigung: await import("../server/lib/modul-berichtigung.mjs"),
      zaehler: await import("../server/lib/intelligence/gateway/zaehlerspeicher.mjs"),
      kiErgebnis: await import("../server/lib/intelligence/gateway/ergebnis.mjs"),
      kiLk: await import("../server/lib/ki-loeschkontrolle.mjs"),
      leck: await import("../server/lib/intelligence/leckpruefung.mjs"),
      nachtlauf: await import("../server/lib/intelligence/funktionen/batch-nachtlauf.mjs"),
      schreibhalt: await import("../server/lib/schreibhalt.mjs"),
      sicherung: await import("../werkzeug/ablage-sicherung.mjs"),
    };
    M.lb.loeschbuchErfassungSetzen(true);
  }, LIMIT);

  afterAll(async () => {
    if (M?.lb) M.lb.loeschbuchErfassungSetzen(undefined);
    if (BASIS) {
      // Restore permissions in case a read-only test left restricted modes
      for (const p of [DATEN, ZUSTAND, SICH, BASIS]) {
        await chmod(p, 0o700).catch(() => {});
      }
      await rm(BASIS, { recursive: true, force: true });
    }
  });

  it("1. Seeded multi-tenant data (demo-klinik, 2FA leitung, revoked code, 2026-12 closed, 2027-01, BE-02, KI-budget, Art.16, Art.17)", async () => {
    // 1a. Seed demo-klinik via CLI
    const seedRes = cli("werkzeug/demo-klinik-seed.mjs", ["--ablage", DATEN, "--stichtag", STICHTAG, "--json"]);
    expect(seedRes.code, seedRes.aus).toBe(0);
    const seedCheck = cli("werkzeug/demo-klinik-seed.mjs", ["--ablage", DATEN, "--stichtag", STICHTAG, "--pruefen", "--json"]);
    expect(seedCheck.code, seedCheck.aus).toBe(0);
    expect(JSON.parse(seedCheck.stdout).ok).toBe(true);

    const store = M.ablage.getStore({ name: "centric", consistency: "strong" });
    const sitzStore = M.ablage.getStore({ name: "centric-sitzungen", consistency: "strong" });
    const kiStore = M.ablage.getStore({ name: "centric-ki-lauf", consistency: "strong" });

    // Initialize revocation & erasure books and key epoch in ZUSTAND
    await M.wb.widerrufbuchStart(store);
    await M.kb.kontobuchStart(store);
    await M.lb.loeschbuchStart(store);
    await M.epoche.schluesselEpoche({ ablage: sitzStore });
    epocheVorRestore = await M.epoche.epocheDateiLesen(ZUSTAND);
    expect(epocheVorRestore).toBeTruthy();

    // 1b. Non-demo room with closed month 2026-12, 2027-01 plan, BE-02 priceversion, Art.16 correction
    const origWert = "Tour Nord-A";
    const bestandObj = {
      version: 5,
      mandanten: [{
        id: MANDANT,
        name: "Klinik Nord Synthetisch",
        preisversion: M.preise.PREISVERSION_BE02,
        tarif: "enterprise",
        intelligenceTarif: "intelligence_pro",
        einheiten: [{ id: "e-station-1", name: "Station 1" }],
        personen: [
          {
            id: "p-leitung", vorname: "Elena", nachname: "Leitung", rolle: "leitung", status: "aktiv",
            zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-station-1" }], bereich: "ALLE",
            tourenPlan: origWert,
          },
          {
            id: "p-pflege-1", vorname: "Jonas", nachname: "Pflege", rolle: "mitarbeiter", status: "aktiv",
            zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-station-1" }], bereich: "ALLE",
          },
          {
            id: "p-erased-pre", vorname: "Ehemalige Person", nachname: "", rolle: "mitarbeiter",
            status: "anonym", anonym: true,
            zugehoerigkeit: [{ ab: "2026-01-01", bis: "2026-11-30", einheitId: "e-station-1" }],
          },
          {
            id: "p-erased-post", vorname: "Klara", nachname: "Ausgetreten", rolle: "mitarbeiter",
            status: "aktiv",
            zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-station-1" }], bereich: "ALLE",
          },
        ],
        monatsabschluss: {
          "2026-12": {
            abgeschlossen: true,
            am: "2026-12-31T18:00:00Z",
            durch: "p-leitung",
            hash: sha256("prod17-closed-2026-12"),
          },
        },
        modulBerichtigungen: [{
          id: "art16-prod17-01",
          modul: "tourenplan",
          feld: "tourenPlan",
          schluessel: "p-leitung",
          wert: "Tour Nord-B (berichtigt)",
          originalPruef: M.berichtigung.originalPruefwert(origWert),
          grund: "art16",
          aktenzeichen: "AZ-PROD17-ART16",
          am: "2026-12-26",
          von: "p-leitung",
          nachAbschluss: true,
          monat: "2026-12",
        }],
        abweichungen: {
          "p-leitung|2026-12-01": "F",
          "p-pflege-1|2026-12-01": "S",
          "p-leitung|2026-12-15": "F",
          "p-leitung|2027-01-02": "F",
          "p-pflege-1|2027-01-02": "N",
          "p-pflege-1|2027-01-10": "F",
        },
        istEingefroren: {
          "p-leitung|2026-12-01": { dienst: "F", sollMin: 480, istMin: 480 },
          "p-pflege-1|2026-12-01": { dienst: "S", sollMin: 480, istMin: 480 },
        },
      }],
    };
    const bw = await M.bestand.bestandSchreiben(store, RAUM, bestandObj, { durch: "prod17-seed" });
    expect(bw.ok, JSON.stringify(bw)).toBe(true);

    // Record byte-exact SHA-256 of closed 2026-12 shard
    scherbe202612Pfad = path.join(DATEN, "centric", M.ablage.dateiname(`scherbe:${RAUM}:${MANDANT}:2026-12`));
    expect(existsSync(scherbe202612Pfad)).toBe(true);
    scherbe202612ShaVorher = sha256(await readFile(scherbe202612Pfad));

    // 1c. 2FA-enabled leitung account + membership
    const acc = await M.accounts.accountAnlegen(store, { email: LEITUNG_EMAIL });
    expect(acc.ok).toBe(true);
    leitungAccountId = acc.account.id;
    await M.accounts.emailBestaetigen(store, leitungAccountId);
    const pwRes = await M.accounts.passwortSetzen(store, leitungAccountId, await M.passwoerter.passwortAblegen(PASSWORT));
    expect(pwRes.ok).toBe(true);
    const mg = await M.accounts.mitgliedschaftAnlegen(store, {
      accountId: leitungAccountId,
      raum: RAUM,
      betrieb: 0,
      mandantId: MANDANT,
      personId: "p-leitung",
      rolle: "leitung",
    });
    expect(mg.ok).toBe(true);

    const fBeg = await M.kontofaktor.kontoFaktorBeginnen(store, leitungAccountId);
    expect(fBeg.ok).toBe(true);
    leitungTotpGeheimnis = M.zweifaktor.base32Dekodieren(fBeg.geheimnis);
    const totpCode = M.zweifaktor.totp(leitungTotpGeheimnis, Date.now());
    const fBest = await M.kontofaktor.kontoFaktorBestaetigen(store, leitungAccountId, totpCode);
    expect(fBest.ok).toBe(true);
    expect(await M.kontofaktor.kontoFaktorAktiv(store, leitungAccountId)).toBe(true);
    await M.kb.kontoFaktorPflichtVermerken(store, leitungAccountId);

    // 1d. Access codes: one revoked before backup, one active in backup (revoked after backup)
    const schVorher = M.codes.ablageSchluessel(CODE_VORHER);
    const schNachher = M.codes.ablageSchluessel(CODE_NACHHER);
    await M.konten.kontoSchreiben(store, schVorher, {
      bestand: RAUM, mandantId: MANDANT, person: "p-pflege-1", rolle: "mitarbeiter",
      gesperrt: true, gesperrtAm: "2026-12-25T10:00:00Z", gesperrtGrund: "widerrufen-vor-sicherung",
    });
    await M.wb.widerrufen(store, [schVorher], "widerrufen-vor-sicherung");
    await M.konten.kontoSchreiben(store, schNachher, {
      bestand: RAUM, mandantId: MANDANT, person: "p-pflege-1", rolle: "mitarbeiter",
      gesperrt: false,
    });

    // 1e. Backup key (sk:) in centric-sitzungen (will be invalidated by epoch rotation on restore)
    await sitzStore.setJSON("sk:prod17-auto", {
      raum: RAUM, mandantId: MANDANT, erstellt: "2026-12-25T10:00:00Z", gueltigBis: "2027-12-25T10:00:00Z",
    });

    // 1f. BE-02 contract record + external hash anchor in ZUSTAND
    const vNeu = M.vertrag.vertragAnlegen({
      raum: RAUM, mandantId: MANDANT, heute: "2026-12-25", durch: "betreiber:prod17",
      kundenId: "K-PROD17-01", vertragsId: "V-PROD17-BE02",
    });
    expect(vNeu.ok).toBe(true);
    const vAktiv = M.vertrag.statusWechseln(vNeu.vertrag, {
      nach: "aktiv", am: "2026-12-25", heute: "2026-12-25", durch: "betreiber:prod17",
      vertragsbeginn: "2026-12-25", vermerk: "BE-02 Tarifaktivierung 2026-12-24",
    });
    expect(vAktiv.ok).toBe(true);
    await M.vertragAblage.vertragSchreiben(store, vAktiv.vertrag, { mitAnker: true, zustandVerz: ZUSTAND });

    // 1g. centric-ki-lauf: preserved Klasse-B allowlisted prefixes (ki:lk:, ki:zaehler:,
    //     ki:loeschung:, ki:nacht:hb:) AND excluded volatile AI caches (ki:erg:, ki:ktx:, ki:nacht:erg:)
    const zs = M.zaehler.erzeugeZaehlerSpeicher({
      store: kiStore,
      unterSperre: (_r, fn) => fn(),
    });
    kiBHash = sha256(`${RAUM}|0`).slice(0, 16);
    await zs.senke({ t: Date.UTC(2026, 11, 25, 11, 0, 0), b: kiBHash, tag: "2026-12-25", monat: "2026-12", cr: 5, k: 250_000, n: 1 });
    await zs.senke({ t: Date.UTC(2026, 11, 25, 11, 0, 1), b: kiBHash, tag: "2026-12-25", monat: "2026-12", cr: 0, k: -100_000, n: 2 });
    const roll = await zs.zusammenfassen();
    expect(roll.betriebe[kiBHash]).toMatchObject({ crMonat: 5, kMonat: 150_000 });
    // Keep one unrolled ki:zaehler:ev:* event to verify both ev:* and roll survive backup/restore
    await zs.senke({ t: Date.UTC(2026, 11, 25, 12, 0, 0), b: kiBHash, tag: "2026-12-25", monat: "2026-12", cr: 2, k: 50_000, n: 3 });
    const evList = await kiStore.list({ prefix: "ki:zaehler:ev:" });
    expect(evList.blobs.length).toBeGreaterThanOrEqual(1);
    kiUnrolledEvKey = evList.blobs[0].key;

    // Hash-chained Art. 17 deletion-control audit trail + klarnamenPausiert kill-switch (ki:lk:*)
    let lkNow = Date.UTC(2026, 11, 10, 9, 0, 0);
    const lkDienst = M.kiLk.erzeugeKiLoeschkontrolle({
      store: kiStore,
      unterSperre: (_r, fn) => fn(),
      jetzt: () => lkNow,
      hashKette: true,
    });
    kiLkVorgangId = "prod17lk01";
    const vLk = await lkDienst.erfasseUebermittlung({
      id: kiLkVorgangId,
      anbieter: "anbieter-test",
      modell: "modell-v1",
      betriebHash: kiBHash,
      raumRef: "prod17-ref",
      vorgangsRef: "vg-prod17-01",
      enthaeltKlarnamen: true,
      fristTage: 7,
    });
    kiLkScopeHash = vLk.scopeHash;
    lkNow += 8 * M.kiLk.TAG_MS; // Tag 8 -> overdue -> auto-pause klarnamenPausiert: true
    const fristErg = await lkDienst.pruefeFristen({ raumRef: "prod17-ref", betriebHash: kiBHash });
    expect(fristErg.tag7Pausen).toBe(1);
    kiLkLogKopfVorher = await kiStore.get(M.kiLk.LOESCH_LOG_KOPF_SCHLUESSEL, { type: "json" });
    expect(kiLkLogKopfVorher?.hash).toMatch(/^[0-9a-f]{64}$/);
    const sperreVorher = await kiStore.get(`${M.kiLk.LOESCH_PRAEFIX_SPERRE}${kiLkScopeHash}`, { type: "json" });
    expect(sperreVorher?.klarnamenPausiert).toBe(true);

    // Pending Art. 17 erasure marker (ki:loeschung:*)
    kiLoeschKey = await M.kiErgebnis.kiVormerkungSchreiben(kiStore, "prod17-pending-erasure");

    // Batch nachtlauf state (ki:nacht:*)
    kiNachtKey = M.nachtlauf.nachtlaufBetriebKey(RAUM, MANDANT);
    kiNachtEinheit = `n2026-12-25-F4-${kiNachtKey}`;
    const nlSpeicher = M.nachtlauf.erzeugeNachtlaufSpeicher({
      store: kiStore,
      jetzt: () => Date.UTC(2026, 11, 25, 22, 0, 0),
      sperrlisteFuer: () => M.leck.sperrlisteBilden(bestandObj.mandanten[0], { raum: RAUM }),
    });
    await nlSpeicher.hauptbuch.schreiben(kiNachtEinheit, { status: "fertig", versuche: 1 });
    await nlSpeicher.ablage.speichern(kiNachtEinheit, {
      funktion: "F4",
      antwort: { text: "Schichtlage stabil." },
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    // Cached 30/90-day AI outputs/decision contexts (MUST be EXCLUDED from backups!)
    kiErgKey = M.kiErgebnis.ergebnisSchluessel(RAUM, "a".repeat(64));
    kiKtxKey = M.kiErgebnis.kontextSchluessel(RAUM, "ctx-prod17-01");
    await kiStore.setJSON(kiErgKey, { v: 1, art: "erg", raum: RAUM, entwurf: "geloeschte-antwort" });
    await kiStore.setJSON(kiKtxKey, { v: 1, art: "ktx", raum: RAUM, zahlen: [1, 2] });

    // 1h. Art. 17 erasure locks in loeschbuch (person + erased room)
    await M.lb.loeschungenVermerken(store, [
      { art: "person", raum: RAUM, mandantId: MANDANT, personId: "p-erased-pre" },
      { art: "raum", raum: ERASED_RAUM },
    ]);
    const lbVor = await M.lb.loeschbuchLesen(ZUSTAND);
    expect(lbVor.eintraege.length).toBeGreaterThanOrEqual(2);
  }, LIMIT);

  it("2. Canonical backup via sichern + pruefen + 1-byte tamper-detection fails closed", async () => {
    const sRes = cli("werkzeug/ablage-sicherung.mjs", [
      "sichern", "--quelle", DATEN, "--ziel", SICH, "--ruhe", "0",
    ]);
    expect(sRes.code, sRes.aus).toBe(0);
    const eintraege = (await readdir(SICH)).filter((n) => n.startsWith("centric-sicherung-"));
    expect(eintraege).toHaveLength(1);
    S0_PFAD = path.join(SICH, eintraege[0]);

    const manifest = JSON.parse(await readFile(path.join(S0_PFAD, "MANIFEST.json"), "utf8"));
    expect(manifest.summe.dateien).toBeGreaterThan(10);
    // centric-ki-lauf MUST be Klasse B with allowlist ["ki:lk:", "ki:zaehler:", "ki:loeschung:", "ki:nacht:hb:"]
    // and MUST exclude ki:erg:*, ki:ktx:* and ki:nacht:erg:* caches so erased AI outputs cannot resurrect!
    expect(manifest.stores["centric-ki-lauf"].klasse).toBe("B");
    expect(manifest.stores["centric-ki-lauf"].dateien).toBeGreaterThanOrEqual(8);
    expect(manifest.ausgelassen["centric-ki-lauf"]["flüchtig (Präfix nicht gesichert)"]).toBe(3);
    const kiManifestKeys = manifest.dateien
      .filter((d) => d.pfad.startsWith("centric-ki-lauf/"))
      .map((d) => decodeURIComponent(d.pfad.slice("centric-ki-lauf/".length, -5)));
    expect(kiManifestKeys).toContain(`${M.kiLk.LOESCH_PRAEFIX_VORGANG}${kiLkVorgangId}`);
    expect(kiManifestKeys).toContain(`${M.kiLk.LOESCH_PRAEFIX_SPERRE}${kiLkScopeHash}`);
    expect(kiManifestKeys.some((k) => k.startsWith(M.kiLk.LOESCH_PRAEFIX_LOG))).toBe(true);
    expect(kiManifestKeys).toContain(M.kiLk.LOESCH_LOG_KOPF_SCHLUESSEL);
    expect(kiManifestKeys).toContain(kiUnrolledEvKey);
    expect(kiManifestKeys).toContain(M.zaehler.ROLLUP_SCHLUESSEL);
    expect(kiManifestKeys).toContain(kiLoeschKey);
    expect(kiManifestKeys).toContain(`${M.nachtlauf.NACHTLAUF_SPEICHER_PRAEFIX}hb:${kiNachtKey}:${kiNachtEinheit}`);
    expect(kiManifestKeys.some((k) => k.startsWith("ki:erg:"))).toBe(false);
    expect(kiManifestKeys.some((k) => k.startsWith("ki:ktx:"))).toBe(false);
    expect(kiManifestKeys.some((k) => k.startsWith("ki:nacht:erg:"))).toBe(false);
    // Double-check schreibhalt & gehoertInSicherung agree on every prefix
    expect(M.sicherung.gehoertInSicherung(`centric-ki-lauf/${M.ablage.dateiname(kiErgKey)}`)).toBe(false);
    expect(M.sicherung.gehoertInSicherung(`centric-ki-lauf/${M.ablage.dateiname(kiKtxKey)}`)).toBe(false);
    expect(M.sicherung.gehoertInSicherung(`centric-ki-lauf/${M.ablage.dateiname(`${M.nachtlauf.NACHTLAUF_SPEICHER_PRAEFIX}erg:${kiNachtKey}:${kiNachtEinheit}`)}`)).toBe(false);
    expect(M.schreibhalt.wirdGesichert("centric-ki-lauf", kiErgKey)).toBe(false);
    expect(M.schreibhalt.wirdGesichert("centric-ki-lauf", kiKtxKey)).toBe(false);
    expect(M.schreibhalt.wirdGesichert("centric-ki-lauf", `${M.nachtlauf.NACHTLAUF_SPEICHER_PRAEFIX}erg:${kiNachtKey}:${kiNachtEinheit}`)).toBe(false);
    expect(M.schreibhalt.wirdGesichert("centric-ki-lauf", `${M.kiLk.LOESCH_PRAEFIX_SPERRE}${kiLkScopeHash}`)).toBe(true);
    expect(M.schreibhalt.wirdGesichert("centric-ki-lauf", kiUnrolledEvKey)).toBe(true);
    expect(M.schreibhalt.wirdGesichert("centric-ki-lauf", kiLoeschKey)).toBe(true);
    expect(M.schreibhalt.wirdGesichert("centric-ki-lauf", `${M.nachtlauf.NACHTLAUF_SPEICHER_PRAEFIX}hb:${kiNachtKey}:${kiNachtEinheit}`)).toBe(true);

    // Canonical pruefen passes
    const pRes = cli("werkzeug/ablage-sicherung.mjs", ["pruefen", "--sicherung", S0_PFAD]);
    expect(pRes.code, pRes.aus).toBe(0);
    expect(pRes.stdout).toContain("In Ordnung:");

    // Tamper-detection negative test A: 1 flipped byte in backed-up data file
    const tamperDataDir = path.join(BASIS, "tamper-data");
    await cp(S0_PFAD, tamperDataDir, { recursive: true });
    const zielDatei = path.join(tamperDataDir, "daten", "centric", M.ablage.dateiname(`scherbe:${RAUM}:${MANDANT}:2026-12`));
    const origBuf = await readFile(zielDatei);
    const kaputtBuf = Buffer.from(origBuf);
    kaputtBuf[Math.floor(kaputtBuf.length / 2)] ^= 0x01;
    await writeFile(zielDatei, kaputtBuf);

    const pTamperData = cli("werkzeug/ablage-sicherung.mjs", ["pruefen", "--sicherung", tamperDataDir]);
    expect(pTamperData.code).toBe(1);
    expect(pTamperData.aus).toMatch(/Prüfsumme weicht ab|kein gültiger JSON-Umschlag/);

    const rTamperData = cli("werkzeug/ablage-sicherung.mjs", [
      "wiederherstellen", "--sicherung", tamperDataDir, "--ziel", path.join(BASIS, "tamper-ziel"), "--ohne-serverpruefung",
    ]);
    expect(rTamperData.code).not.toBe(0);
    expect(existsSync(path.join(BASIS, "tamper-ziel", "centric"))).toBe(false);

    // Tamper-detection negative test B: 1 flipped byte in MANIFEST.json
    const tamperManifestDir = path.join(BASIS, "tamper-manifest");
    await cp(S0_PFAD, tamperManifestDir, { recursive: true });
    const mPfad = path.join(tamperManifestDir, "MANIFEST.json");
    const mBuf = Buffer.from(await readFile(mPfad));
    mBuf[mBuf.length - 3] ^= 0x01;
    await writeFile(mPfad, mBuf);

    const pTamperManifest = cli("werkzeug/ablage-sicherung.mjs", ["pruefen", "--sicherung", tamperManifestDir]);
    expect(pTamperManifest.code).toBe(1);
    expect(pTamperManifest.aus).toContain("MANIFEST.json stimmt nicht mit MANIFEST.sha256 überein");
  }, LIMIT);

  it("3. Restore via wiederherstellen --ersetzen --zustand: 100% SHA parity, revocations, Art.17 locks, epoch, demo-klinik, 2026-12 byte-identical, live server", async () => {
    // 3a. Clean restore parity check into fresh target (with cloned zustand & data)
    const parityDaten = path.join(BASIS, "parity-data");
    const parityZustand = path.join(BASIS, "parity-zustand");
    await cp(DATEN, parityDaten, { recursive: true });
    await cp(ZUSTAND, parityZustand, { recursive: true });
    const rParity = cli("werkzeug/ablage-sicherung.mjs", [
      "wiederherstellen", "--sicherung", S0_PFAD, "--ziel", parityDaten,
      "--ersetzen", "--zustand", parityZustand, "--ohne-serverpruefung",
    ]);
    expect(rParity.code, rParity.aus).toBe(0);
    const { manifest: mPar, map: shaPar } = await shaMapVonManifest(S0_PFAD, parityDaten);
    let parityMatches = 0;
    for (const d of mPar.dateien) {
      expect(shaPar.get(d.pfad), `SHA mismatch for ${d.pfad}`).toBe(d.sha256);
      parityMatches += 1;
    }
    expect(parityMatches).toBe(mPar.dateien.length);

    // 3b. Post-backup mutations on primary DATEN & ZUSTAND:
    //     - revoke CODE_NACHHER (was active in S0!)
    //     - record Art. 17 erasure of p-erased-post in loeschungen.json (was active in S0!)
    //     - mutate 2027-01 plan in DATEN to prove restore rolls back data
    process.env.CENTRIC_DATEN = DATEN;
    process.env.CENTRIC_ZUSTAND = ZUSTAND;
    const store = M.ablage.getStore({ name: "centric", consistency: "strong" });
    const schNachher = M.codes.ablageSchluessel(CODE_NACHHER);
    await M.konten.kontoSchreiben(store, schNachher, {
      bestand: RAUM, mandantId: MANDANT, person: "p-pflege-1", rolle: "mitarbeiter",
      gesperrt: true, gesperrtAm: "2026-12-26T09:00:00Z", gesperrtGrund: "widerrufen-nach-sicherung",
    });
    await M.wb.widerrufen(store, [schNachher], "widerrufen-nach-sicherung");
    await M.lb.loeschungenVermerken(store, [
      { art: "person", raum: RAUM, mandantId: MANDANT, personId: "p-erased-post" },
    ]);
    await store.setJSON(`scherbe:${RAUM}:${MANDANT}:2027-01`, { mutiert: true });

    // 3c. Restore S0 onto primary DATEN with --ersetzen --zustand
    const rMain = cli("werkzeug/ablage-sicherung.mjs", [
      "wiederherstellen", "--sicherung", S0_PFAD, "--ziel", DATEN,
      "--ersetzen", "--zustand", ZUSTAND, "--ohne-serverpruefung",
    ]);
    expect(rMain.code, rMain.aus).toBe(0);
    expect(rMain.aus).toContain("Schlüsselepoche erneuert");

    // Verify key epoch rotated
    const epocheNachRestore = await M.epoche.epocheDateiLesen(ZUSTAND);
    expect(epocheNachRestore.epoche).not.toBe(epocheVorRestore.epoche);

    // Verify closed 2026-12 snapshot stayed 100% byte-identical
    const scherbe202612ShaNachher = sha256(await readFile(scherbe202612Pfad));
    expect(scherbe202612ShaNachher).toBe(scherbe202612ShaVorher);

    // Verify both pre-backup and post-backup revoked codes STAY revoked
    M.wb.widerrufbuchVergessen();
    M.kb.kontowiderrufbuchVergessen();
    M.lb.loeschbuchVergessen();
    const kVorher = await M.konten.kontoLesenStreng(store, M.codes.ablageSchluessel(CODE_VORHER));
    const kNachher = await M.konten.kontoLesenStreng(store, schNachher);
    expect(kVorher.gesperrt).toBe(true);
    expect(kNachher.gesperrt).toBe(true);

    // Verify Art. 17 erasure locks STAY locked and re-apply to older S0 data on startup
    const lbStart = await M.lb.loeschbuchStart(store);
    expect(lbStart.an).toBe(true);
    expect(lbStart.angewandt).toBeGreaterThanOrEqual(1);
    const freigabeNord = await M.lb.raumFreigabe(store, RAUM);
    expect(freigabeNord.frei).toBe(true);
    const bestandNachher = await M.bestand.bestandLesen(store, RAUM);
    const mandantNachher = bestandNachher.bestand.mandanten[0];
    const erasedPost = mandantNachher.personen.find((p) => p.id === "p-erased-post");
    expect(erasedPost.anonym).toBe(true);
    expect(mandantNachher.monatsabschluss["2026-12"].abgeschlossen).toBe(true);
    expect(mandantNachher.preisversion).toBe(M.preise.PREISVERSION_BE02);
    expect(mandantNachher.modulBerichtigungen).toHaveLength(1);
    expect(mandantNachher.modulBerichtigungen[0]).toMatchObject({
      id: "art16-prod17-01",
      grund: "art16",
      nachAbschluss: true,
      monat: "2026-12",
    });
    expect(mandantNachher.abweichungen["p-leitung|2027-01-02"]).toBe("F");
    expect(mandantNachher.istEingefroren["p-leitung|2026-12-01"]).toMatchObject({ dienst: "F", istMin: 480 });

    // Erased room stays blocked by Art. 17 room lock
    const freigabeErased = await M.lb.raumFreigabe(store, ERASED_RAUM);
    expect(freigabeErased.frei).toBe(false);
    expect(freigabeErased.grund).toBe("raum-geloescht");

    // BE-02 contract + external hash anchor passes verification
    const vGelesen = await M.vertragAblage.vertragLesen(store, RAUM, MANDANT, { mitAnker: true, zustandVerz: ZUSTAND });
    expect(vGelesen.ok).toBe(true);
    expect(vGelesen.verankert).toBe(true);
    expect(vGelesen.vertrag.status).toBe("aktiv");

    // 2FA-enabled leitung remains active
    expect(await M.kontofaktor.kontoFaktorAktiv(store, leitungAccountId)).toBe(true);

    // REV-02 P1: centric-ki-lauf allowlisted records MUST survive restore; ki:erg:/ki:ktx: MUST NOT resurrect!
    const kiStoreRest = M.ablage.getStore({ name: "centric-ki-lauf", consistency: "strong" });
    const lkRestDienst = M.kiLk.erzeugeKiLoeschkontrolle({
      store: kiStoreRest,
      unterSperre: (_r, fn) => fn(),
      jetzt: () => Date.UTC(2026, 11, 26, 12, 0, 0),
      hashKette: true,
    });
    const freigabeLk = await lkRestDienst.pruefeFreigabe({
      raumRef: "prod17-ref",
      betriebHash: kiBHash,
      enthaeltKlarnamen: true,
    });
    expect(freigabeLk.klarnamenPausiert).toBe(true);
    expect(freigabeLk.erlaubt).toBe(false);
    expect(await kiStoreRest.get(M.kiLk.LOESCH_LOG_KOPF_SCHLUESSEL, { type: "json" })).toEqual(kiLkLogKopfVorher);
    const lkLogsRest = await kiStoreRest.list({ prefix: M.kiLk.LOESCH_PRAEFIX_LOG });
    expect(lkLogsRest.blobs.length).toBeGreaterThanOrEqual(2);
    expect(await kiStoreRest.get(`${M.kiLk.LOESCH_PRAEFIX_VORGANG}${kiLkVorgangId}`, { type: "json" })).toBeTruthy();

    expect(await kiStoreRest.get(kiUnrolledEvKey, { type: "json" })).toMatchObject({ cr: 2, k: 50_000 });
    const rollRest = await kiStoreRest.get(M.zaehler.ROLLUP_SCHLUESSEL, { type: "json" });
    expect(rollRest.betriebe[kiBHash]).toMatchObject({ crMonat: 5, kMonat: 150_000 });

    expect(await kiStoreRest.get(kiLoeschKey, { type: "json" })).toMatchObject({ v: 1, raum: "prod17-pending-erasure" });

    const nlRest = M.nachtlauf.erzeugeNachtlaufSpeicher({
      store: kiStoreRest,
      jetzt: () => Date.UTC(2026, 11, 26, 12, 0, 0),
      sperrlisteFuer: () => M.leck.sperrlisteBilden({ id: MANDANT, name: "Klinik Nord Synthetisch", personen: [], einheiten: [] }, { raum: RAUM }),
    });
    expect(await nlRest.hauptbuch.lesen(kiNachtEinheit)).toEqual({ status: "fertig", versuche: 1 });

    // Cached AI outputs/decision contexts MUST be absent after restore (zero resurrection!)
    expect(await kiStoreRest.get(kiErgKey, { type: "json" })).toBeNull();
    expect(await kiStoreRest.get(kiKtxKey, { type: "json" })).toBeNull();
    expect((await kiStoreRest.list({ prefix: "ki:erg:" })).blobs).toHaveLength(0);
    expect((await kiStoreRest.list({ prefix: "ki:ktx:" })).blobs).toHaveLength(0);
    expect((await kiStoreRest.list({ prefix: "ki:nacht:erg:" })).blobs).toHaveLength(0);

    // demo-klinik idempotency --pruefen stays ok:true
    const dkCheck = cli("werkzeug/demo-klinik-seed.mjs", ["--ablage", DATEN, "--stichtag", STICHTAG, "--pruefen", "--json"]);
    expect(dkCheck.code, dkCheck.aus).toBe(0);
    expect(JSON.parse(dkCheck.stdout).ok).toBe(true);

    // 3d. Start real server.mjs on restored DATEN + ZUSTAND and verify health & read-only/auth checks
    const srv = await serverStarten({ daten: DATEN, zustand: ZUSTAND, statik: STATIK });
    try {
      const gesund = await fetch(`${srv.basis}/gesund`);
      expect(gesund.status).toBe(200);
      const gesundBody = await gesund.json();
      expect(["ok", "warnung"]).toContain(gesundBody.status);
      const detail = await (await fetch(`${srv.basis}/gesund?detail=1`)).json();
      expect(detail.pruefungen.loeschbuch.stufe).toBe("ok");

      const demosRes = await fetch(`${srv.basis}/api/demos`);
      expect(demosRes.status).toBe(200);
      const demosBody = await demosRes.json();
      expect(JSON.stringify(demosBody)).toContain("demo-klinik");

      // Both revoked access codes MUST be rejected
      for (const c of [CODE_VORHER, CODE_NACHHER]) {
        const r = await fetch(`${srv.basis}/api/anmelden`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": ip() },
          body: JSON.stringify({ zugangscode: c }),
        });
        expect([401, 403]).toContain(r.status);
      }

      // 2FA-enabled leitung account login without TOTP MUST fail closed with 401 zweifaktor
      const loginRes = await fetch(`${srv.basis}/api/account/anmelden`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "same-origin",
          "x-forwarded-for": ip(),
        },
        body: JSON.stringify({ email: LEITUNG_EMAIL, passwort: PASSWORT }),
      });
      expect(loginRes.status).toBe(401);
      const loginBody = await loginRes.json();
      expect(loginBody.fehler).toBe("zweifaktor");
    } finally {
      await srv.stoppen();
    }
  }, LIMIT);

  it("4. widerrufbuch/zustand preservation & edge cases (missing PFEFFER, journal recovery, read-only dir)", async () => {
    // 4a. widerrufbuch-pruefen & widerrufstand
    const wbPruef = cli("werkzeug/ablage-sicherung.mjs", ["widerrufbuch-pruefen", "--zustand", ZUSTAND]);
    expect(wbPruef.code, wbPruef.aus).toBe(0);
    expect(wbPruef.stdout).toContain("ergebnis=ok");

    const standRes = cli("werkzeug/ablage-sicherung.mjs", ["widerrufstand", "--zustand", ZUSTAND]);
    expect(standRes.code, standRes.aus).toBe(0);
    expect(standRes.stdout).toMatch(/WIDERRUFSTAND marke=[0-9a-f]+ codes=\d+ konten=\d+ loeschungen=\d+/);

    // 4b. Missing and wrong CENTRIC_PFEFFER MUST fail closed
    const zielPfeffer = path.join(BASIS, "pfeffer-ziel");
    const ohnePfeffer = cli("werkzeug/ablage-sicherung.mjs", [
      "wiederherstellen", "--sicherung", S0_PFAD, "--ziel", zielPfeffer, "--ohne-serverpruefung",
    ], { env: { CENTRIC_PFEFFER: "" } });
    expect(ohnePfeffer.code).not.toBe(0);
    expect(ohnePfeffer.aus).toContain("CENTRIC_PFEFFER fehlt oder ist ein anderer");
    expect(existsSync(path.join(zielPfeffer, "centric"))).toBe(false);

    const falschPfeffer = cli("werkzeug/ablage-sicherung.mjs", [
      "wiederherstellen", "--sicherung", S0_PFAD, "--ziel", zielPfeffer, "--ohne-serverpruefung",
    ], { env: { CENTRIC_PFEFFER: PFEFFER_FALSCH } });
    expect(falschPfeffer.code).not.toBe(0);
    expect(existsSync(path.join(zielPfeffer, "centric"))).toBe(false);

    // 4c. Interrupted write journal recovery:
    //     (i) stale foreign .tmp file ignored by sichern & cleaned up by ablage.mjs
    const tmpDaten = path.join(BASIS, "journal-data");
    await cp(DATEN, tmpDaten, { recursive: true });
    const staleTmp = path.join(tmpDaten, "centric", "kern%3Aprod17.json.999999.deadbeef.tmp");
    await writeFile(staleTmp, '{"unfertig":');
    const altZeit = new Date(Date.now() - 120_000);
    await utimes(staleTmp, altZeit, altZeit);

    const sichTmp = path.join(BASIS, "journal-sich");
    const sJournal = cli("werkzeug/ablage-sicherung.mjs", ["sichern", "--quelle", tmpDaten, "--ziel", sichTmp, "--ruhe", "0"]);
    expect(sJournal.code, sJournal.aus).toBe(0);
    expect(sJournal.stdout).toContain("unfertige Zwischendatei (.tmp)");

    // ablage.mjs cleans stale foreign .tmp on directory init (first write in fresh process)
    const cleanupRun = spawnSync(process.execPath, [
      "-e",
      `import { getStore } from "./server/lib/ablage.mjs";
       const st = getStore({ name: "centric", consistency: "strong" });
       await st.setJSON("prod17:journal-probe", { ok: true });`,
    ], {
      cwd: WURZEL,
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "", CENTRIC_DATEN: tmpDaten, CENTRIC_ABLAGE: "dateien" },
    });
    expect(cleanupRun.status, cleanupRun.stderr).toBe(0);
    expect(existsSync(staleTmp)).toBe(false);

    //     (ii) truncated trailing line (no \n) in widerrufstand-protokoll.jsonl
    const protoDir = path.join(BASIS, "proto-zustand");
    await mkdir(protoDir, { recursive: true, mode: 0o700 });
    const protoPfad = path.join(protoDir, M.sicherung.WIDERRUFSTAND_PROTOKOLL);
    await writeFile(protoPfad, '{"abgerissen":true'); // no trailing newline
    await M.sicherung.protokollieren(protoDir, { zeit: "2026-12-26T20:00:00Z", befehl: "probe" });
    const protoZeilen = (await readFile(protoPfad, "utf8")).trimEnd().split("\n");
    expect(protoZeilen).toHaveLength(2);
    expect(JSON.parse(protoZeilen[1])).toEqual({ zeit: "2026-12-26T20:00:00Z", befehl: "probe" });

    //     (iii) corrupted .wiederhergestellt.json fails closed (exit 2)
    const korruptVermerkZiel = path.join(BASIS, "korrupt-vermerk");
    await mkdir(korruptVermerkZiel, { recursive: true, mode: 0o700 });
    await writeFile(path.join(korruptVermerkZiel, M.sicherung.WIEDERHERSTELL_VERMERK), "{kaputt");
    const rKorrupt = cli("werkzeug/ablage-sicherung.mjs", [
      "wiederherstellen", "--sicherung", S0_PFAD, "--ziel", korruptVermerkZiel, "--ersetzen", "--ohne-serverpruefung",
    ]);
    expect(rKorrupt.code).toBe(2);
    expect(rKorrupt.aus).toContain("ist beschädigt");

    // 4d. Read-only directory edge cases (skip only if running as root uid 0)
    if (typeof process.getuid === "function" && process.getuid() !== 0) {
      const roBackupZiel = path.join(BASIS, "ro-sich");
      await mkdir(roBackupZiel, { recursive: true, mode: 0o500 });
      try {
        const roSich = cli("werkzeug/ablage-sicherung.mjs", ["sichern", "--quelle", DATEN, "--ziel", roBackupZiel, "--ruhe", "0"]);
        expect(roSich.code).not.toBe(0);
      } finally {
        await chmod(roBackupZiel, 0o700);
      }

      const roZustand = path.join(BASIS, "ro-zustand");
      const roDaten = path.join(BASIS, "ro-daten");
      await cp(ZUSTAND, roZustand, { recursive: true });
      await cp(DATEN, roDaten, { recursive: true });
      await chmod(roZustand, 0o500);
      try {
        const roRest = cli("werkzeug/ablage-sicherung.mjs", [
          "wiederherstellen", "--sicherung", S0_PFAD, "--ziel", roDaten,
          "--ersetzen", "--zustand", roZustand, "--ohne-serverpruefung",
        ]);
        expect(roRest.code).not.toBe(0);
        expect(roRest.aus).toContain("Nichts wurde angefasst");
      } finally {
        await chmod(roZustand, 0o700);
      }
    }

    // 4e. Missing or empty centric-ki-lauf (and cache-only centric-ki-lauf) succeeds cleanly
    for (const mode of ["missing", "empty", "cache-only"]) {
      const qDir = path.join(BASIS, `ki-${mode}-src`);
      const sDir = path.join(BASIS, `ki-${mode}-sich`);
      const rDir = path.join(BASIS, `ki-${mode}-rest`);
      await mkdir(path.join(qDir, "centric"), { recursive: true, mode: 0o700 });
      await writeFile(
        path.join(qDir, "centric", "probe.json"),
        JSON.stringify({ fassung: 1, etag: '"probe"', typ: "json", metadata: {}, daten: { ok: true } }),
      );
      if (mode === "empty" || mode === "cache-only") {
        await mkdir(path.join(qDir, "centric-ki-lauf"), { recursive: true, mode: 0o700 });
      }
      if (mode === "cache-only") {
        await writeFile(
          path.join(qDir, "centric-ki-lauf", M.ablage.dateiname("ki:erg:raum-x:fp1")),
          JSON.stringify({ fassung: 1, etag: '"e"', typ: "json", metadata: {}, daten: { entwurf: "weg" } }),
        );
      }
      const sr = cli("werkzeug/ablage-sicherung.mjs", ["sichern", "--quelle", qDir, "--ziel", sDir, "--ruhe", "0"]);
      expect(sr.code, `${mode}: ${sr.aus}`).toBe(0);
      const found = (await readdir(sDir)).filter((n) => n.startsWith("centric-sicherung-"));
      expect(found).toHaveLength(1);
      const sp = path.join(sDir, found[0]);
      const m = JSON.parse(await readFile(path.join(sp, "MANIFEST.json"), "utf8"));
      if (mode === "missing") {
        expect(m.stores["centric-ki-lauf"]).toBeUndefined();
      } else {
        expect(m.stores["centric-ki-lauf"]).toEqual({ klasse: "B", dateien: 0, bytes: 0 });
      }
      if (mode === "cache-only") {
        expect(m.ausgelassen["centric-ki-lauf"]["flüchtig (Präfix nicht gesichert)"]).toBe(1);
      }
      const rr = cli("werkzeug/ablage-sicherung.mjs", [
        "wiederherstellen", "--sicherung", sp, "--ziel", rDir, "--ohne-serverpruefung",
      ]);
      expect(rr.code, `${mode} restore: ${rr.aus}`).toBe(0);
    }
  }, LIMIT);
});
