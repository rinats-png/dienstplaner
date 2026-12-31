/* ==========================================================================
   P31-W16-WR4-CLI — Prüfung für werkzeug/betreiber-wr4.mjs (UB-05-BE06)

   Prüft:
   - Hilfe- und Trockenlauf-Modus (`--help`, `--dry-run`) ohne Schreibwirkung
   - Strikte Argumentprüfung (unbekannte/fehlende/doppelte Flags, --code gesperrt)
   - Fail-closed-Wächter (CENTRIC_BETREIBER_WR4_FREIGABE nur "1", CENTRIC_DATEN,
     CENTRIC_PFEFFER, überlappendes CENTRIC_ZUSTAND, Prozesssperre)
   - Vier-Augen-Prinzip (keine Selbstbenennung, Träger != Vertrauensperson,
     keine verbotenen Kanäle wie E-Mail/SMS/Mastercode)
   - Kein Echo von Eingabe-Geheimnissen (Codes, TOTP, Zugänge, Faktoren, Pfeffer)
   - Keine Netzaufrufe im CLI-Quelltext
   - Vollständiger Offline-Durchlauf bis werkzeug/betreiber-2fa-zuruecksetzen.mjs
   ========================================================================== */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

vi.setConfig({ testTimeout: 30_000 });

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WR4_CLI = path.join(WURZEL, "werkzeug", "betreiber-wr4.mjs");
const RESET_CLI = path.join(WURZEL, "werkzeug", "betreiber-2fa-zuruecksetzen.mjs");

const synth = (...teile) => teile.join("-");
const PFEFFER_SYNTH = synth("pfeffer", "w16", "wr4", "cli", "0123456789abcdef");

let datenDir = "";
let zustandDir = "";
let vorherDaten;
let vorherZustand;
let vorherAblage;
let vorherPfeffer;
let vorherWr4;

function basisEnv(extra = {}) {
  return {
    PATH: process.env.PATH,
    NODE_ENV: "test",
    CENTRIC_DATEN: datenDir,
    CENTRIC_ZUSTAND: zustandDir,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: PFEFFER_SYNTH,
    CENTRIC_BETREIBER_WR4_FREIGABE: "1",
    ...extra,
  };
}

function runCli(args, { input = undefined, env = {}, script = WR4_CLI } = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: WURZEL,
    input,
    encoding: "utf8",
    env: basisEnv(env),
  });
}

beforeEach(async () => {
  vorherDaten = process.env.CENTRIC_DATEN;
  vorherZustand = process.env.CENTRIC_ZUSTAND;
  vorherAblage = process.env.CENTRIC_ABLAGE;
  vorherPfeffer = process.env.CENTRIC_PFEFFER;
  vorherWr4 = process.env.CENTRIC_BETREIBER_WR4_FREIGABE;

  datenDir = await mkdtemp("/tmp/centric-wr4-daten-");
  zustandDir = await mkdtemp("/tmp/centric-wr4-zustand-");
  await chmod(datenDir, 0o700);
  await chmod(zustandDir, 0o700);

  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER_SYNTH;
  process.env.CENTRIC_BETREIBER_WR4_FREIGABE = "1";
});

afterEach(async () => {
  if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = vorherDaten;
  if (vorherZustand === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = vorherZustand;
  if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = vorherAblage;
  if (vorherPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = vorherPfeffer;
  if (vorherWr4 === undefined) delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE; else process.env.CENTRIC_BETREIBER_WR4_FREIGABE = vorherWr4;

  if (datenDir) await rm(datenDir, { recursive: true, force: true });
  if (zustandDir) await rm(zustandDir, { recursive: true, force: true });
});

describe("P31-W16 WR-4 Offline-CLI (werkzeug/betreiber-wr4.mjs)", () => {
  it("bietet --help/-h ohne Geheimnisse und importiert keine Netzmodule", async () => {
    const src = await readFile(WR4_CLI, "utf8");
    const ohneKommentare = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(ohneKommentare).not.toMatch(/node:(http|https|net|tls|dgram)/);
    expect(ohneKommentare).not.toMatch(/\bfetch\s*\(/);
    expect(ohneKommentare).not.toContain("kontowiederherstellung-vertretung");

    for (const flag of [["--help"], ["-h"], ["help"]]) {
      const r = runCli(flag, { env: { CENTRIC_DATEN: "", CENTRIC_PFEFFER: "", CENTRIC_BETREIBER_WR4_FREIGABE: "" } });
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain("vertrauensperson-setzen");
      expect(r.stdout).toContain("vertrauensperson-widerrufen");
      expect(r.stdout).toContain("fall-eroeffnen");
      expect(r.stdout).toContain("fall-freigeben");
      expect(r.stdout).toContain("fall-zurueckziehen");
      expect(r.stdout).toContain("status");
      expect(r.stdout).not.toContain(PFEFFER_SYNTH);
    }
  });

  it("lehnt fehlende, unbekannte, doppelte Optionen sowie --code auf der Befehlszeile fail-closed ab", () => {
    expect(runCli([]).status).toBe(1);
    expect(runCli(["unbekannt"]).status).toBe(1);
    expect(runCli(["status", "--unbekannt"]).status).toBe(1);
    expect(runCli(["status", "extra-arg"]).status).toBe(1);
    expect(runCli(["status", "--fall"]).status).toBe(1);
    expect(runCli(["status", "--fall", "W-BAD"]).status).toBe(1);
    for (const bef of ["vertrauensperson-setzen", "fall-eroeffnen", "fall-freigeben"]) {
      const rJa = runCli([bef, "--ja"]);
      expect(rJa.status, bef).toBe(1);
      expect(rJa.stderr, bef).toContain("Unbekannte Option");
    }

    const codeArg = synth("BETR", "CODE", "ARG", "01");
    const rCode = runCli(["fall-eroeffnen", "--code", codeArg]);
    expect(rCode.status).toBe(1);
    expect(rCode.stderr).toContain("--code");
    expect(rCode.stderr).not.toContain(codeArg);

    const vpZ = synth("vp", "z", "dup");
    const vpF = synth("vp", "f", "dup");
    const rDup = runCli([
      "vertrauensperson-setzen",
      "--person", "vp-dup-1",
      "--person", "vp-dup-2",
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "admin-1",
    ]);
    expect(rDup.status).toBe(1);
    expect(rDup.stderr).toContain("mehrfach");
    expect(rDup.stderr).not.toContain(vpZ);
    expect(rDup.stderr).not.toContain(vpF);
  });

  it("schließt fail-closed bei fehlendem Schalter/Daten/Pfeffer, überlappendem CENTRIC_ZUSTAND und laufender Prozesssperre", async () => {
    const vpZ = synth("vp", "z", "env");
    const vpF = synth("vp", "f", "env");
    const baseArgs = [
      "vertrauensperson-setzen",
      "--person", "vp-env-1",
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "admin-1",
    ];

    for (const bad of ["", "0", "true", "ja", "2"]) {
      const r = runCli(baseArgs, { env: { CENTRIC_BETREIBER_WR4_FREIGABE: bad } });
      expect(r.status, `schalter=${bad}`).toBe(1);
      expect(r.stderr).toContain("CENTRIC_BETREIBER_WR4_FREIGABE");
      expect(r.stderr).not.toContain(vpZ);
      expect(r.stderr).not.toContain(vpF);
    }

    expect(runCli(baseArgs, { env: { CENTRIC_DATEN: "" } }).status).toBe(1);
    expect(runCli(baseArgs, { env: { CENTRIC_PFEFFER: "" } }).status).toBe(1);

    const innen = path.join(datenDir, "zustand-innen");
    const rOverlap = runCli(baseArgs, { env: { CENTRIC_ZUSTAND: innen } });
    expect(rOverlap.status).toBe(1);
    expect(rOverlap.stderr).toContain("CENTRIC_ZUSTAND");
    expect(rOverlap.stderr).not.toContain(datenDir);
    expect(rOverlap.stderr).not.toContain(PFEFFER_SYNTH);

    const sperre = path.join(datenDir, ".prozess");
    await writeFile(sperre, JSON.stringify({ pid: process.pid, start: "x", rechner: "fremder-rechner" }));
    const rLock = runCli(baseArgs);
    await rm(sperre, { force: true });
    expect(rLock.status).toBe(1);
    expect(rLock.stderr).toContain("stoppen");
  });

  it("erzwingt Vier-Augen-Prinzip und lehnt verbotene Kanäle (E-Mail/SMS/Mastercode) ab", () => {
    const vpZ = synth("vp", "z", "va");
    const vpF = synth("vp", "f", "va");

    for (const schlecht of ["email", "mail", "e-mail", "sms", "mastercode", "bypass", "telefon"]) {
      const r = runCli([
        "vertrauensperson-setzen",
        "--person", "vp-bad-chan",
        "--zugang", vpZ,
        "--faktor", vpF,
        "--verfahren", schlecht,
        "--hinterlegt-von", "admin-1",
      ]);
      expect(r.status, schlecht).toBe(1);
      expect(r.stderr).not.toContain(vpZ);
      expect(r.stderr).not.toContain(vpF);
    }

    /* Groß-/Kleinschreibung bei Selbstbenennung */
    const rSelfCase = runCli([
      "vertrauensperson-setzen",
      "--person", "Op-Self",
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "op-self",
    ]);
    expect(rSelfCase.status).toBe(1);
    expect(rSelfCase.stderr).toContain("Vier-Augen");

    /* Selbstbenennung */
    const rSelf = runCli([
      "vertrauensperson-setzen",
      "--person", "op-self",
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "op-self",
    ]);
    expect(rSelf.status).toBe(1);
    expect(rSelf.stderr).toContain("Vier-Augen");

    /* Identische Träger-Person / Zugang / Faktor */
    expect(runCli([
      "vertrauensperson-setzen",
      "--person", "op-1",
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "rueckruf",
      "--hinterlegt-von", "admin-1",
      "--traeger-person", "op-1",
      "--traeger-zugang", synth("op", "z", "diff"),
      "--traeger-faktor", synth("op", "f", "diff"),
    ]).status).toBe(1);

    expect(runCli([
      "vertrauensperson-setzen",
      "--person", "vp-2",
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "rueckruf",
      "--hinterlegt-von", "admin-1",
      "--traeger-person", "op-1",
      "--traeger-zugang", vpZ,
      "--traeger-faktor", synth("op", "f", "diff"),
    ]).status).toBe(1);

    expect(runCli([
      "vertrauensperson-setzen",
      "--person", "vp-3",
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "rueckruf",
      "--hinterlegt-von", "admin-1",
      "--traeger-person", "op-1",
      "--traeger-zugang", synth("op", "z", "diff"),
      "--traeger-faktor", vpF,
    ]).status).toBe(1);

    /* Leeres Register -> fall-eroeffnen fail-closed */
    const rEmpty = runCli([
      "fall-eroeffnen",
      "--traeger-id", "t-empty-1",
      "--traeger-person", "op-empty-1",
      "--traeger-zugang", synth("op", "z", "empty"),
      "--traeger-faktor", synth("op", "f", "empty"),
    ]);
    expect(rEmpty.status).toBe(1);
    expect(rEmpty.stderr).toContain("Vertrauensperson");
  });

  it("warnt außerhalb von --dry-run auf stderr bei geheimen CLI-Flags ohne Werte zu leaken", () => {
    const vpZ = synth("vp", "z", "warn");
    const vpF = synth("vp", "f", "warn");
    const trZ = synth("tr", "z", "warn");
    const trF = synth("tr", "f", "warn");

    const rWarnVp = runCli([
      "vertrauensperson-setzen",
      "--person", "vp-warn-1",
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "admin-warn",
    ]);
    expect(rWarnVp.status, rWarnVp.stderr).toBe(0);
    expect(rWarnVp.stderr).toContain("WARNUNG:");
    expect(rWarnVp.stderr).toContain("--zugang");
    expect(rWarnVp.stderr).toContain("--faktor");
    expect(rWarnVp.stderr).toContain("--stdin");
    expect(rWarnVp.stderr).not.toContain(vpZ);
    expect(rWarnVp.stderr).not.toContain(vpF);

    const rDry = runCli([
      "vertrauensperson-setzen",
      "--dry-run",
      "--person", "vp-warn-2",
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "admin-warn",
    ]);
    expect(rDry.status, rDry.stderr).toBe(0);
    expect(rDry.stderr).toContain("WARNUNG:");
    expect(rDry.stderr).toContain("--zugang");
    expect(rDry.stderr).toContain("--faktor");
    expect(rDry.stderr).not.toContain(vpZ);
    expect(rDry.stderr).not.toContain(vpF);

    const rWarnTr = runCli([
      "fall-eroeffnen",
      "--traeger-id", "t-warn-1",
      "--traeger-person", "op-warn-1",
      "--traeger-zugang", trZ,
      "--traeger-faktor", trF,
    ]);
    expect(rWarnTr.status, rWarnTr.stderr).toBe(0);
    expect(rWarnTr.stderr).toContain("WARNUNG:");
    expect(rWarnTr.stderr).toContain("--traeger-zugang");
    expect(rWarnTr.stderr).toContain("--traeger-faktor");
    expect(rWarnTr.stderr).toContain("--stdin");
    expect(rWarnTr.stderr).not.toContain(trZ);
    expect(rWarnTr.stderr).not.toContain(trF);
  });

  it("arbeitet im --dry-run vollständig schreibfrei ohne Vorgangsbuch oder Einmal-Ausgabe", async () => {
    const vpZ = synth("vp", "z", "dry");
    const vpF = synth("vp", "f", "dry");
    const trZ = synth("tr", "z", "dry");
    const trF = synth("tr", "f", "dry");

    const dryVp = runCli([
      "vertrauensperson-setzen",
      "--dry-run",
      "--person", "vp-dry-1",
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "hardware_token",
      "--hinterlegt-von", "admin-dry",
      "--traeger-person", "op-dry",
      "--traeger-zugang", trZ,
      "--traeger-faktor", trF,
    ]);
    expect(dryVp.status, dryVp.stderr).toBe(0);
    expect(dryVp.stdout).toContain("[DRY-RUN]");
    expect(dryVp.stdout).not.toContain(vpZ);
    expect(dryVp.stdout).not.toContain(vpF);
    expect(dryVp.stdout).not.toContain(trZ);
    expect(dryVp.stdout).not.toContain(trF);
    expect(existsSync(path.join(zustandDir, "betreiber-wiederherstellungen.jsonl"))).toBe(false);

    /* Erst echt anlegen, dann fall-eroeffnen & fall-freigeben als --dry-run testen */
    const setVp = runCli([
      "vertrauensperson-setzen",
      "--person", "vp-dry-1",
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "hardware_token",
      "--hinterlegt-von", "admin-dry",
    ]);
    expect(setVp.status, setVp.stderr).toBe(0);
    const vpId = /VP-ID:\s*(vp-[0-9a-f]{16})/.exec(setVp.stdout)?.[1];
    expect(vpId).toBeTruthy();

    const dryOpen = runCli([
      "fall-eroeffnen",
      "--dry-run",
      "--traeger-id", "t-dry-1",
      "--traeger-person", "op-dry",
      "--traeger-zugang", trZ,
      "--traeger-faktor", trF,
    ]);
    expect(dryOpen.status, dryOpen.stderr).toBe(0);
    expect(dryOpen.stdout).toContain("[DRY-RUN]");
    expect(dryOpen.stdout).not.toContain(trZ);
    expect(dryOpen.stdout).not.toContain(trF);

    const openReal = runCli([
      "fall-eroeffnen",
      "--traeger-id", "t-dry-1",
      "--traeger-person", "op-dry",
      "--traeger-zugang", trZ,
      "--traeger-faktor", trF,
    ]);
    expect(openReal.status, openReal.stderr).toBe(0);
    const fallId = /Fall-ID:\s*(W-[A-Z0-9]+)/.exec(openReal.stdout)?.[1];
    expect(fallId).toBeTruthy();

    const dryRel = runCli([
      "fall-freigeben",
      "--dry-run",
      "--fall", String(fallId),
      "--vp", String(vpId),
      "--zugang", vpZ,
      "--faktor", vpF,
      "--verfahren", "hardware_token",
      "--aktenzeichen", "AZ-DRY-1",
    ]);
    expect(dryRel.status, dryRel.stderr).toBe(0);
    expect(dryRel.stdout).toContain("[DRY-RUN]");
    expect(dryRel.stdout).toContain("kein Einmal-Token");
    expect(dryRel.stdout).not.toContain(vpZ);
    expect(dryRel.stdout).not.toContain(vpF);

    /* Fehlerhaftes Passen der VP-Zugangsdaten wird im --dry-run abgelehnt */
    const dryBad = runCli([
      "fall-freigeben",
      "--dry-run",
      "--fall", String(fallId),
      "--vp", String(vpId),
      "--zugang", synth("vp", "z", "falsch"),
      "--faktor", vpF,
      "--verfahren", "hardware_token",
      "--aktenzeichen", "AZ-DRY-BAD",
    ]);
    expect(dryBad.status).toBe(1);
  });

  it("durchläuft vollständigen Offline-WR4-Lebenszyklus mit stdin-Geheimnissen, zero Echo und 2FA-Reset-Übergabe", async () => {
    const betrCode = synth("W16", "BETR", "CLI", "0001");
    const vpZ = synth("vp", "stdin", "zugang", "1");
    const vpF = synth("vp", "stdin", "faktor", "1");

    /* Synthetischen Betreiber + aktiven 2FA-Faktor direkt im isolierten Testspeicher einrichten */
    const { getStore } = await import("../server/lib/ablage.mjs");
    const C = await import("../server/lib/codes.mjs");
    const K = await import("../server/lib/konten.mjs");
    const Z = await import("../server/lib/betreiber-zweifaktor.mjs");
    const ZF = await import("../server/lib/zweifaktor.mjs");

    await mkdir(datenDir, { recursive: true, mode: 0o700 });
    const store = getStore({ name: "centric", consistency: "strong" });
    const schluessel = C.ablageSchluessel(betrCode);
    await K.kontoSchreiben(store, schluessel, {
      name: "Betreiber W16 CLI",
      bestand: "raum-w16-cli",
      rolle: "betreiber",
      person: null,
      betrieb: 0,
      mandantId: null,
      angelegt: "2026-12-25T10:00:00.000Z",
    });
    const zfId = Z.betreiberZweifaktorId(schluessel);
    const beg = await ZF.zweifaktorBeginnen(store, zfId, "Betreiber W16 CLI");
    const jetztMs = Date.now(); // zeit-ok: einheitlicher Zeitpunkt gegen echte Server-Systemzeit im CLI-Integrationstest (kein 30-s-Randtakt)
    const totpCode = ZF.hotp(ZF.base32Dekodieren(beg.geheimnis), ZF.schrittZu(jetztMs));
    const best = await ZF.zweifaktorBestaetigen(store, zfId, totpCode, jetztMs);
    expect(best.fehler).toBeUndefined();

    /* 1. Vertrauensperson via --stdin setzen (ohne Geheimnisse in argv) */
    const vpRes = runCli([
      "vertrauensperson-setzen",
      "--stdin",
      "--person", "vp-w16-operateur",
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "admin-w16",
    ], { input: `${vpZ}\n${vpF}\n` });
    expect(vpRes.status, vpRes.stderr).toBe(0);
    expect(vpRes.stdout).not.toContain(vpZ);
    expect(vpRes.stdout).not.toContain(vpF);
    expect(vpRes.stdout).not.toContain(PFEFFER_SYNTH);
    const vpId = /VP-ID:\s*(vp-[0-9a-f]{16})/.exec(vpRes.stdout)?.[1];
    expect(vpId).toBeTruthy();

    /* 2. Fall eröffnen mit Betreibercode via stdin */
    const openRes = runCli(["fall-eroeffnen", "--stdin"], { input: `${betrCode}\n` });
    expect(openRes.status, openRes.stderr).toBe(0);
    expect(openRes.stdout).not.toContain(betrCode);
    expect(openRes.stdout).not.toContain(schluessel);
    expect(openRes.stdout).not.toContain(beg.geheimnis);
    expect(openRes.stdout).not.toContain(PFEFFER_SYNTH);
    const fallId = /Fall-ID:\s*(W-[A-Z0-9]+)/.exec(openRes.stdout)?.[1];
    expect(fallId).toBeTruthy();

    /* 3. Status prüfen: offen, keine Klartext-Geheimnisse */
    const stOffen = runCli(["status", "--fall", String(fallId)]);
    expect(stOffen.status, stOffen.stderr).toBe(0);
    expect(stOffen.stdout).toContain("stand=offen");
    expect(stOffen.stdout).not.toContain(betrCode);
    expect(stOffen.stdout).not.toContain(vpZ);
    expect(stOffen.stdout).not.toContain(vpF);

    /* 4. Zweitfreigabe via --stdin erteilen */
    const relRes = runCli([
      "fall-freigeben",
      "--stdin",
      "--fall", String(fallId),
      "--vp", String(vpId),
      "--verfahren", "persoenlich",
      "--aktenzeichen", "AZ-W16-CLI-01",
    ], { input: `${vpZ}\n${vpF}\n` });
    expect(relRes.status, relRes.stderr).toBe(0);
    expect(relRes.stdout).not.toContain(vpZ);
    expect(relRes.stdout).not.toContain(vpF);
    expect(relRes.stdout).not.toContain(betrCode);
    expect(relRes.stdout).not.toContain(PFEFFER_SYNTH);
    const einmalWert = /Einmal-Token[^\n]*:\n {2}([A-Za-z0-9_-]{20,})/.exec(relRes.stdout)?.[1];
    expect(einmalWert).toBeTruthy();

    /* 5. Status freigegeben prüfen (darf Einmal-Wert oder Hash nicht ausgeben) */
    const stFrei = runCli(["status", "--fall", String(fallId)]);
    expect(stFrei.status, stFrei.stderr).toBe(0);
    expect(stFrei.stdout).toContain("stand=freigegeben");
    expect(stFrei.stdout).not.toContain(String(einmalWert));

    /* 6. Übergabe an betreiber-2fa-zuruecksetzen.mjs */
    const resetRes = runCli(
      ["--ja", "--fall", String(fallId)],
      { input: `${betrCode}\n${einmalWert}\n`, script: RESET_CLI },
    );
    expect(resetRes.status, resetRes.stderr).toBe(0);
    expect(resetRes.stdout).toContain(String(fallId));
    expect(resetRes.stdout).not.toContain(betrCode);
    expect(resetRes.stdout).not.toContain(String(einmalWert));

    /* 7. Abschlussstatus und Manipulationsschutz am Vorgangsbuch */
    const stEnde = runCli(["status", "--fall", String(fallId)]);
    expect(stEnde.status, stEnde.stderr).toBe(0);
    expect(stEnde.stdout).toContain("stand=eingeloest");

    const buchPfad = path.join(zustandDir, "betreiber-wiederherstellungen.jsonl");
    const roh = await readFile(buchPfad, "utf8");
    await writeFile(buchPfad, roh.replace("AZ-W16-CLI-01", "AZ-FAKE-MANIP"));
    const stTamper = runCli(["status"]);
    expect(stTamper.status).toBe(1);
    expect(stTamper.stderr).toContain("verändert");
  });

  it("gleicht --dry-run und status gegen das Vorgangsbuch ab, prüft Betreiberkollision ohne --traeger-* und bietet Widerruf/Rückzug offline", async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const C = await import("../server/lib/codes.mjs");
    const K = await import("../server/lib/konten.mjs");
    const Z = await import("../server/lib/betreiber-zweifaktor.mjs");

    await mkdir(datenDir, { recursive: true, mode: 0o700 });
    const store = getStore({ name: "centric", consistency: "strong" });
    const betrCode = synth("W16", "BETR", "KOLL", "0001");
    const schluessel = C.ablageSchluessel(betrCode);
    await K.kontoSchreiben(store, schluessel, {
      name: "Betreiber Kollision",
      bestand: "raum-w16-koll",
      rolle: "betreiber",
      person: "Op-Koll",
      betrieb: 0,
      mandantId: null,
      angelegt: "2026-12-25T10:00:00.000Z",
    });

    /* Kollision mit bestehendem Betreiberkonto auch OHNE --traeger-* Flags (case-insensitive Person, Zugang, Faktor-ID) */
    const rKollPerson = runCli([
      "vertrauensperson-setzen",
      "--dry-run",
      "--stdin",
      "--person", "op-koll",
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "admin-koll",
    ], { input: `${synth("vp", "z", "kp")}\n${synth("vp", "f", "kp")}\n` });
    expect(rKollPerson.status).toBe(1);
    expect(rKollPerson.stderr).toContain("Betreiberkonto");

    const rKollZugang = runCli([
      "vertrauensperson-setzen",
      "--dry-run",
      "--stdin",
      "--person", "vp-koll-anders",
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "admin-koll",
    ], { input: `${betrCode}\n${synth("vp", "f", "kz")}\n` });
    expect(rKollZugang.status).toBe(1);
    expect(rKollZugang.stderr).toContain("Betreiberkonto");

    const rKollFaktor = runCli([
      "vertrauensperson-setzen",
      "--dry-run",
      "--stdin",
      "--person", "vp-koll-anders",
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "admin-koll",
    ], { input: `${synth("vp", "z", "kf")}\n${Z.betreiberZweifaktorId(schluessel)}\n` });
    expect(rKollFaktor.status).toBe(1);
    expect(rKollFaktor.stderr).toContain("Betreiberkonto");

    /* Reguläre VP anlegen + Fall eröffnen */
    const vpZ = synth("vp", "rev", "z");
    const vpF = synth("vp", "rev", "f");
    const setVp = runCli([
      "vertrauensperson-setzen",
      "--stdin",
      "--person", "vp-rev-1",
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "admin-rev",
    ], { input: `${vpZ}\n${vpF}\n` });
    expect(setVp.status, setVp.stderr).toBe(0);
    const vpId = /VP-ID:\s*(vp-[0-9a-f]{16})/.exec(setVp.stdout)?.[1];
    expect(vpId).toBeTruthy();

    const open1 = runCli(["fall-eroeffnen", "--stdin"], { input: `${betrCode}\n` });
    expect(open1.status, open1.stderr).toBe(0);
    const fall1 = /Fall-ID:\s*(W-[A-Z0-9]+)/.exec(open1.stdout)?.[1];
    expect(fall1).toBeTruthy();

    /* fall-zurueckziehen --dry-run + echt (auch bei deaktiviertem WR-4-Schalter!) */
    const dryCancel = runCli([
      "fall-zurueckziehen", "--dry-run", "--fall", String(fall1), "--von", "admin-rev", "--grund", "probe",
    ], { env: { CENTRIC_BETREIBER_WR4_FREIGABE: "" } });
    expect(dryCancel.status, dryCancel.stderr).toBe(0);
    expect(dryCancel.stdout).toContain("[DRY-RUN]");

    const fallSnap = await store.get(`betreiber-wr4:fall:${fall1}`, { type: "json" });
    const cancel = runCli([
      "fall-zurueckziehen", "--fall", String(fall1), "--von", "admin-rev", "--grund", "abgebrochen",
    ], { env: { CENTRIC_BETREIBER_WR4_FREIGABE: "" } });
    expect(cancel.status, cancel.stderr).toBe(0);
    expect(cancel.stdout).toContain("zurückgezogen");

    /* Simulierter Ablage-Rollback für Fall 1 -> status und fall-freigeben --dry-run erkennen Buch-Ende */
    await store.setJSON(`betreiber-wr4:fall:${fall1}`, fallSnap);
    const stNachFallRollback = runCli(["status", "--fall", String(fall1)]);
    expect(stNachFallRollback.status, stNachFallRollback.stderr).toBe(0);
    expect(stNachFallRollback.stdout).toContain("stand=widerrufen");
    expect(stNachFallRollback.stdout).toContain("offen=0");

    const dryFreiNachRollback = runCli([
      "fall-freigeben", "--dry-run", "--stdin",
      "--fall", String(fall1), "--vp", String(vpId), "--verfahren", "persoenlich", "--aktenzeichen", "AZ-RB-1",
    ], { input: `${vpZ}\n${vpF}\n` });
    expect(dryFreiNachRollback.status).toBe(1);
    expect(dryFreiNachRollback.stderr).toContain("bereits freigegeben, verwendet, widerrufen oder ist abgelaufen");

    /* VP-Rollback: Snapshot -> widerrufen (auch bei Schalter AUS!) -> Snapshot zurück -> status & fall-eroeffnen --dry-run blockieren */
    const regSnap = await store.get("betreiber-wr4:register", { type: "json" });
    const dryRev = runCli([
      "vertrauensperson-widerrufen", "--dry-run", "--vp", String(vpId), "--von", "admin-rev", "--grund", "probe",
    ], { env: { CENTRIC_BETREIBER_WR4_FREIGABE: "" } });
    expect(dryRev.status, dryRev.stderr).toBe(0);
    expect(dryRev.stdout).toContain("[DRY-RUN]");

    const rev = runCli([
      "vertrauensperson-widerrufen", "--vp", String(vpId), "--von", "admin-rev", "--grund", "ersetzt",
    ], { env: { CENTRIC_BETREIBER_WR4_FREIGABE: "" } });
    expect(rev.status, rev.stderr).toBe(0);
    expect(rev.stdout).toContain("widerrufen");

    await store.setJSON("betreiber-wr4:register", regSnap);
    const stNachVpRollback = runCli(["status"]);
    expect(stNachVpRollback.status, stNachVpRollback.stderr).toBe(0);
    expect(stNachVpRollback.stdout).toContain("1 gesamt, 0 aktiv");
    expect(stNachVpRollback.stdout).toContain("widerrufen (buch)");

    const dryOpenNachVpRollback = runCli(["fall-eroeffnen", "--dry-run", "--stdin"], { input: `${betrCode}\n` });
    expect(dryOpenNachVpRollback.status).toBe(1);
    expect(dryOpenNachVpRollback.stderr).toContain("Keine aktive Vertrauensperson");
  });

  it("status und --dry-run lesen schluessel-epoche.json in NODE_ENV=production strikt lesend und erzeugen niemals eine Epoche", async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const C = await import("../server/lib/codes.mjs");
    const K = await import("../server/lib/konten.mjs");
    const SE = await import("../server/lib/schluesselepoche.mjs");

    await mkdir(datenDir, { recursive: true, mode: 0o700 });
    const store = getStore({ name: "centric", consistency: "strong" });
    const betrCode = synth("W10", "BETR", "EPRO", "0001");
    const schluessel = C.ablageSchluessel(betrCode);
    await K.kontoSchreiben(store, schluessel, {
      name: "Betreiber Epoche RO",
      bestand: "raum-w10-epro",
      rolle: "betreiber",
      person: "op-epro",
      betrieb: 0,
      mandantId: null,
      angelegt: "2026-12-30T06:00:00.000Z",
    });

    const vpZ = synth("vp", "epro", "z");
    const vpF = synth("vp", "epro", "f");
    const setVp = runCli([
      "vertrauensperson-setzen",
      "--stdin",
      "--person", "vp-epro-1",
      "--verfahren", "persoenlich",
      "--hinterlegt-von", "admin-epro",
    ], { input: `${vpZ}\n${vpF}\n` });
    expect(setVp.status, setVp.stderr).toBe(0);
    const vpId = /VP-ID:\s*(vp-[0-9a-f]{16})/.exec(setVp.stdout)?.[1];
    expect(vpId).toBeTruthy();

    /* Fall unter NODE_ENV=test anlegen -> danach NODE_ENV=production ohne schluessel-epoche.json testen */
    const openRes = runCli(["fall-eroeffnen", "--stdin"], { input: `${betrCode}\n` });
    expect(openRes.status, openRes.stderr).toBe(0);
    const fallId = /Fall-ID:\s*(W-[A-Z0-9]+)/.exec(openRes.stdout)?.[1];
    expect(fallId).toBeTruthy();

    const epochePfad = path.join(zustandDir, SE.EPOCHE_DATEI);
    expect(existsSync(epochePfad)).toBe(false);

    /* A) Fehlende Epoche in production: status darf KEINE Datei erzeugen und wertet fail-closed als abgelaufen */
    const stFehlt = runCli(["status"], { env: { NODE_ENV: "production" } });
    expect(stFehlt.status, stFehlt.stderr).toBe(0);
    expect(existsSync(epochePfad)).toBe(false);
    expect(stFehlt.stdout).toContain("epoche_fehlt");
    expect(stFehlt.stdout).toContain("stand=abgelaufen");
    expect(stFehlt.stdout).toContain("offen=0");

    /* B) --dry-run (fall-eroeffnen & fall-freigeben) in production ohne Epoche: fail-closed ohne Dateianlage */
    const dryOpen = runCli(["fall-eroeffnen", "--dry-run", "--stdin"], {
      input: `${betrCode}\n`,
      env: { NODE_ENV: "production" },
    });
    expect(dryOpen.status).toBe(1);
    expect(dryOpen.stderr).toContain("Schlüsselepoche");
    expect(existsSync(epochePfad)).toBe(false);

    const dryFrei = runCli([
      "fall-freigeben", "--dry-run", "--stdin",
      "--fall", String(fallId), "--vp", String(vpId), "--verfahren", "persoenlich", "--aktenzeichen", "AZ-EPRO-1",
    ], {
      input: `${vpZ}\n${vpF}\n`,
      env: { NODE_ENV: "production" },
    });
    expect(dryFrei.status).toBe(1);
    expect(dryFrei.stderr).toContain("Schlüsselepoche");
    expect(existsSync(epochePfad)).toBe(false);

    /* C) Kaputte Epochendatei in production: status überschreibt nichts und wertet fail-closed als abgelaufen */
    await writeFile(epochePfad, "{kaputt", { mode: 0o600 });
    const stKaputt = runCli(["status"], { env: { NODE_ENV: "production" } });
    expect(stKaputt.status, stKaputt.stderr).toBe(0);
    expect(await readFile(epochePfad, "utf8")).toBe("{kaputt");
    expect(stKaputt.stdout).toContain("epoche_fehlt");
    expect(stKaputt.stdout).toContain("stand=abgelaufen");
    expect(stKaputt.stdout).toContain("offen=0");

    /* D) Gültige passende Epoche in production: gebundener Fall wird lesend als offen erkannt */
    const gueltigeEpoche = "c".repeat(32);
    const epocheInhalt = JSON.stringify({ fassung: 1, epoche: gueltigeEpoche, bindung: "d".repeat(32) });
    await writeFile(epochePfad, epocheInhalt, { mode: 0o600 });
    const fallObj = await store.get(`betreiber-wr4:fall:${fallId}`, { type: "json" });
    await store.setJSON(`betreiber-wr4:fall:${fallId}`, {
      ...fallObj,
      epoche: gueltigeEpoche,
      epocheGebunden: true,
    });
    const stOk = runCli(["status", "--fall", String(fallId)], { env: { NODE_ENV: "production" } });
    expect(stOk.status, stOk.stderr).toBe(0);
    expect(await readFile(epochePfad, "utf8")).toBe(epocheInhalt);
    expect(stOk.stdout).not.toContain("epoche_fehlt");
    expect(stOk.stdout).toContain("stand=offen");
    expect(stOk.stdout).toContain("offen=1");
  });
});
