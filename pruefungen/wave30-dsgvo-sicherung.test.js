/* ==========================================================================
   Wave 30 — DSGVO, Sicherung & externer Regelregister-Anker (ID 72, W210 M1)
   Prüft:
   - Unveränderte Schutzkonstanten (LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM,
     ART17_VORZEITIG_FREIGEGEBEN, LOESCHUNG_DURCH_VERTRAGSENDE)
   - werkzeug/regelregister-anker.mjs (Export, Idempotenz, Kettenbildung,
     keyless/keyed Prüfung, Symlink-/Rechte-/Pfadüberlappungs-/Rollback-/Fork-Abwehr,
     keine Klartext-PII/Begründung/Pfeffer/Roh-HMAC-Siegel)
   - deploy/sicherung/regelregister-anker-export.sh (shellcheck -x, Env-Datei 0600,
     sicheres Parsing ohne `source`, restic-Isolierung ohne forget/prune)
   - deploy/sicherung/hilfen/bestaende-zaehlen.mjs (D03-Basis-Smoke & SHA-Check)
   Rein synthetisch; keine Produktionsdaten, kein Netz, keine echten Secrets.
   ========================================================================== */
// zeit-ok: feste Stichtage in synthetischen Hilfsfunktionen.
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmod,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXPORT_SH = path.join(WURZEL, "deploy", "sicherung", "regelregister-anker-export.sh");
const BESTAENDE_MJS = path.join(WURZEL, "deploy", "sicherung", "hilfen", "bestaende-zaehlen.mjs");
const DATENSCHUTZ_JSX = path.join(WURZEL, "src", "ansichten", "datenschutz.jsx");
const HAT_BASH = spawnSync("bash", ["-c", "compgen -e >/dev/null"], { encoding: "utf8" }).status === 0;
const HAT_SHELLCHECK = spawnSync("bash", ["-c", "command -v shellcheck"], { encoding: "utf8" }).status === 0;

const HEUTE = "2026-12-27";
const TAG2 = "2026-12-28";
const AB1 = "2027-02-01";
const AB2 = "2027-03-15";
const PFEFFER = "pfeffer-wave30-nur-synthetisch-0123456789abcdef";
const FALSCH_PFEFFER = "pfeffer-wave30-falsch-0123456789abcdef";
const GEHEIM_TEXT = "Geheime Begruendung nur fuer die interne Ablage.";
const RECHT = {
  quelle: "Interne Pruefunterlage",
  fundstelle: "Vermerk W30 Nr. 1",
  fassung: "1",
  geprueftAm: "2026-12-26",
};

let RR, RRA, VS, L, TOOL;
let tempDirs = [];

const betrieb = () => ({
  id: "b1",
  name: "Haus Synthetisch",
  personen: [{ id: "p1", vorname: "Erika", nachname: "Beispiel", austritt: "2020-01-31" }],
  abwesenheiten: [],
  uebergaben: [{ id: "u1", datum: "2020-03-01", text: "x" }],
  aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
});
const raeume = () => [{ raum: "raum-geheim-name", mandanten: [betrieb()] }];

function speicherAttrappe() {
  const map = new Map();
  return {
    map,
    async get(key) { return map.has(key) ? structuredClone(map.get(key)) : null; },
    async setJSON(key, val) { map.set(key, structuredClone(val)); },
    async delete(key) { map.delete(key); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

async function tempVerz(name) {
  const d = await mkdtemp(path.join(tmpdir(), `centric-w30-${name}-`));
  tempDirs.push(d);
  return d;
}

function registerMitVersionen() {
  const a1 = RR.antragPruefen(
    { name: "uebergaben", status: "bestaetigt", monate: null, begruendung: GEHEIM_TEXT, rechtsgrundlage: RECHT, gueltigAb: AB1 },
    { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: HEUTE },
  ).antrag;
  const v1 = RR.auswirkungsvorschau(raeume(), a1, { regeln: L.LOESCHREGELN, heute: HEUTE });
  const r1 = RR.aenderungAnwenden(RR.registerLeer(), a1, v1, { regeln: L.LOESCHREGELN, heute: HEUTE, durch: "betreiber-w30" }).register;

  const a2 = RR.antragPruefen(
    { name: "uebergaben", status: "vorlaeufig", monate: null, begruendung: "Zweite Fassung mit geaendertem Pruefvermerk.", rechtsgrundlage: null, gueltigAb: AB2 },
    { register: r1, regeln: L.LOESCHREGELN, heute: TAG2 },
  ).antrag;
  const v2 = RR.auswirkungsvorschau(raeume(), a2, { regeln: L.LOESCHREGELN, heute: TAG2 });
  const r2 = RR.aenderungAnwenden(r1, a2, v2, { regeln: L.LOESCHREGELN, heute: TAG2, durch: "betreiber-w30" }).register;
  return { r1, r2 };
}

beforeAll(async () => {
  RR = await import("../server/lib/regelregister.mjs");
  RRA = await import("../server/lib/regelregister-ablage.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  L = await import("../server/lib/loeschregeln.mjs");
  TOOL = await import("../werkzeug/regelregister-anker.mjs");
});

afterEach(async () => {
  for (const d of tempDirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe("Wave 30: Schutzkonstanten unverändert", () => {
  it("hält alle produktiven Lösch-/Wirkungsschalter strikt geschlossen", async () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(VS.LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    const dsSrc = await readFile(DATENSCHUTZ_JSX, "utf8");
    expect(dsSrc).toContain("export const ART17_VORZEITIG_FREIGEGEBEN = false;");
  });
});

describe("Wave 30: werkzeug/regelregister-anker.mjs (ID 72, W210 M1)", () => {
  it("behandelt fehlenden Anker fail-closed (ohne --erlaube-leer bzw. mit befülltem Register)", async () => {
    const zustand = await tempVerz("z-leer");
    const ziel = await tempVerz("ziel-leer");
    const leerStore = speicherAttrappe();

    const ohneOpt = await TOOL.ankerTipExportieren({ zustandVerz: zustand, zielVerz: ziel, pfeffer: PFEFFER });
    expect(ohneOpt.ok).toBe(false);
    expect(ohneOpt.exitCode).toBe(TOOL.AUSGANG.PRUEF_FEHLER);

    const erlaubt = await TOOL.ankerTipExportieren({ zustandVerz: zustand, zielVerz: ziel, pfeffer: PFEFFER, erlaubeLeer: true });
    expect(erlaubt).toMatchObject({ ok: true, exitCode: 0, status: "kein-anker", geschrieben: false });

    const mitLeerStore = await TOOL.ankerTipExportieren({ zustandVerz: zustand, zielVerz: ziel, store: leerStore, pfeffer: PFEFFER });
    expect(mitLeerStore).toMatchObject({ ok: true, exitCode: 0, status: "kein-anker", geschrieben: false });

    const { r1 } = registerMitVersionen();
    const unverankertStore = speicherAttrappe();
    await RRA.registerSchreiben(unverankertStore, r1);
    const abw = await TOOL.ankerTipExportieren({ zustandVerz: zustand, zielVerz: ziel, store: unverankertStore, pfeffer: PFEFFER });
    expect(abw.ok).toBe(false);
    expect(abw.exitCode).toBe(TOOL.AUSGANG.ABWEICHUNG);
    expect(abw.status).toBe("anker-fehlt");
  });

  it("exportiert idempotent, geheimnis-/PII-frei, verkettet Folgefassungen und prüft keyed + keyless", async () => {
    const zustand = await tempVerz("z-ok");
    const ziel = await tempVerz("ziel-ok");
    const store = speicherAttrappe();
    const { r1, r2 } = registerMitVersionen();

    await RRA.registerSchreiben(store, r1, { zustandVerz: zustand, pfeffer: PFEFFER, am: "2026-12-27T06:00:00Z" });
    const anker1 = await RR.registerAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER });

    const exp1 = await TOOL.ankerTipExportieren({
      zustandVerz: zustand,
      zielVerz: ziel,
      store,
      pfeffer: PFEFFER,
      am: "2026-12-27T06:05:00Z",
    });
    expect(exp1).toMatchObject({ ok: true, exitCode: 0, status: "exportiert", geschrieben: true, anzahl: 1, nr: 1, registerPruefung: "geprueft" });

    const tipRoh = await readFile(path.join(ziel, TOOL.TIP_DATEI), "utf8");
    const verlaufRoh = await readFile(path.join(ziel, TOOL.VERLAUF_DATEI), "utf8");
    for (const tabutext of [GEHEIM_TEXT, PFEFFER, anker1.siegel, "raum-geheim-name", "Erika", "Beispiel"]) {
      expect(tipRoh).not.toContain(tabutext);
      expect(verlaufRoh).not.toContain(tabutext);
    }

    const idem = await TOOL.ankerTipExportieren({
      zustandVerz: zustand,
      zielVerz: ziel,
      store,
      pfeffer: PFEFFER,
      am: "2026-12-27T06:06:00Z",
    });
    expect(idem).toMatchObject({ ok: true, exitCode: 0, status: "bereits-aktuell", geschrieben: false, anzahl: 1, nr: 1 });
    const zeilenNachIdem = (await readFile(path.join(ziel, TOOL.VERLAUF_DATEI), "utf8")).trim().split("\n");
    expect(zeilenNachIdem).toHaveLength(1);

    await RRA.registerSchreiben(store, r2, { zustandVerz: zustand, pfeffer: PFEFFER, am: "2026-12-28T06:00:00Z" });
    const voraus = await TOOL.ankerTipPruefen({ zielVerz: ziel, zustandVerz: zustand, store, pfeffer: PFEFFER });
    expect(voraus).toMatchObject({ ok: true, exitCode: 0, status: "ok-voraus", signaturGeprueft: true, registerPruefung: "geprueft", anzahl: 1, ankerAnzahl: 2 });

    const exp2 = await TOOL.ankerTipExportieren({
      zustandVerz: zustand,
      zielVerz: ziel,
      store,
      pfeffer: PFEFFER,
      am: "2026-12-28T06:05:00Z",
    });
    expect(exp2).toMatchObject({ ok: true, exitCode: 0, status: "exportiert", geschrieben: true, anzahl: 2, nr: 2 });

    const keyless = await TOOL.ankerTipPruefen({ zielVerz: ziel, ohneSchluessel: true });
    expect(keyless).toMatchObject({ ok: true, exitCode: 0, status: "nur-kette", signaturGeprueft: false, eintraege: 2, anzahl: 2 });

    const keyed = await TOOL.ankerTipPruefen({ zielVerz: ziel, zustandVerz: zustand, store, pfeffer: PFEFFER });
    expect(keyed).toMatchObject({ ok: true, exitCode: 0, status: "ok", signaturGeprueft: true, registerPruefung: "geprueft", eintraege: 2, anzahl: 2 });

    const verlaufZeilen = (await readFile(path.join(ziel, TOOL.VERLAUF_DATEI), "utf8")).trim().split("\n").map((z) => JSON.parse(z));
    expect(verlaufZeilen[0].vorherTipHash).toBe(TOOL.NULL_HASH);
    expect(verlaufZeilen[1].vorherTipHash).toBe(verlaufZeilen[0].tipHash);
  });

  it("erkennt Rücksprung, Fork, Anker-ID-Wechsel, Manipulation, falschen Pfeffer, lockere Rechte & Symlinks", async () => {
    const zustand = await tempVerz("z-angriff");
    const zustandErsatz = await tempVerz("z-ersatz");
    const zustandFork = await tempVerz("z-fork");
    const ziel = await tempVerz("ziel-angriff");
    const store = speicherAttrappe();
    const { r1, r2 } = registerMitVersionen();

    await RRA.registerSchreiben(store, r2, { zustandVerz: zustand, pfeffer: PFEFFER, am: "2026-12-28T06:00:00Z" });
    const exp = await TOOL.ankerTipExportieren({ zustandVerz: zustand, zielVerz: ziel, pfeffer: PFEFFER, am: "2026-12-28T06:05:00Z" });
    expect(exp.ok).toBe(true);

    // Falscher Pfeffer
    const falsch = await TOOL.ankerTipPruefen({ zielVerz: ziel, zustandVerz: zustand, pfeffer: FALSCH_PFEFFER });
    expect(falsch.ok).toBe(false);
    expect(falsch.exitCode).toBe(TOOL.AUSGANG.PRUEF_FEHLER);

    // Rücksprung (Anker auf Länge 1 zurückgerollt)
    await RR.registerAnkerSchreiben(r1, { zustandVerz: zustandErsatz, pfeffer: PFEFFER, am: "2026-12-27T06:00:00Z" });
    const ersatzId = await TOOL.ankerTipExportieren({ zustandVerz: zustandErsatz, zielVerz: ziel, pfeffer: PFEFFER });
    expect(ersatzId.exitCode).toBe(TOOL.AUSGANG.ABWEICHUNG);

    // Gleiche ankerId, aber auf Länge 1 gekürzt -> Rücksprung
    const vollAnker = await RR.registerAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER });
    const kurzBasis = {
      fassung: vollAnker.fassung,
      id: vollAnker.id,
      ids: vollAnker.ids,
      anzahl: 1,
      kopfHash: vollAnker.hashes[0],
      hashes: [vollAnker.hashes[0]],
      aktualisiert: "2026-12-28T06:00:00Z",
      siegel: "",
    };
    const kurzAnker = { ...kurzBasis, siegel: RR.registerAnkerSiegel(kurzBasis, PFEFFER) };
    await writeFile(path.join(zustandFork, RR.REGISTER_ANKER_DATEI), JSON.stringify(kurzAnker), { mode: 0o600 });
    const ruecksprung = await TOOL.ankerTipPruefen({ zielVerz: ziel, zustandVerz: zustandFork, pfeffer: PFEFFER });
    expect(ruecksprung.exitCode).toBe(TOOL.AUSGANG.ABWEICHUNG);

    // Gleiche ankerId, gleiche Länge 2, aber geänderter Hash -> Fork
    const forkHashes = [vollAnker.hashes[0], "f".repeat(64)];
    const forkBasis = {
      fassung: vollAnker.fassung,
      id: vollAnker.id,
      ids: vollAnker.ids,
      anzahl: 2,
      kopfHash: forkHashes[1],
      hashes: forkHashes,
      aktualisiert: "2026-12-28T06:00:00Z",
      siegel: "",
    };
    const forkAnker = { ...forkBasis, siegel: RR.registerAnkerSiegel(forkBasis, PFEFFER) };
    await writeFile(path.join(zustandFork, RR.REGISTER_ANKER_DATEI), JSON.stringify(forkAnker), { mode: 0o600 });
    const fork = await TOOL.ankerTipExportieren({ zustandVerz: zustandFork, zielVerz: ziel, pfeffer: PFEFFER });
    expect(fork.exitCode).toBe(TOOL.AUSGANG.ABWEICHUNG);

    // Lockere Dateirechte (0644) auf Anker
    const ankerPfad = path.join(zustand, RR.REGISTER_ANKER_DATEI);
    await chmod(ankerPfad, 0o644);
    const zuLocker = await TOOL.ankerTipPruefen({ zielVerz: ziel, zustandVerz: zustand, pfeffer: PFEFFER });
    expect(zuLocker.exitCode).toBe(TOOL.AUSGANG.PRUEF_FEHLER);
    await chmod(ankerPfad, 0o600);

    // Symlink als Ankerdatei
    const zustandSym = await tempVerz("z-sym");
    await symlink(ankerPfad, path.join(zustandSym, RR.REGISTER_ANKER_DATEI));
    const symErg = await TOOL.ankerTipPruefen({ zielVerz: ziel, zustandVerz: zustandSym, pfeffer: PFEFFER });
    expect(symErg.exitCode).toBe(TOOL.AUSGANG.PRUEF_FEHLER);

    // Manipulierte Tip-Datei vs. unveränderter Verlauf
    const tipPfad = path.join(ziel, TOOL.TIP_DATEI);
    const tipObj = JSON.parse(await readFile(tipPfad, "utf8"));
    tipObj.anzahl = 99;
    await writeFile(tipPfad, JSON.stringify(tipObj), { mode: 0o600 });
    const tipKaputt = await TOOL.ankerTipPruefen({ zielVerz: ziel, ohneSchluessel: true });
    expect(tipKaputt.exitCode).toBe(TOOL.AUSGANG.PRUEF_FEHLER);
  });

  it("verweigert überlappende Pfade und Pfadtraversale mit Exit 2", async () => {
    const basis = await tempVerz("pfad");
    const innen = path.join(basis, "unter");
    await mkdir(innen, { recursive: true });
    const ueberlapp = await TOOL.ankerTipExportieren({ zustandVerz: basis, zielVerz: innen, pfeffer: PFEFFER });
    expect(ueberlapp.exitCode).toBe(TOOL.AUSGANG.KONFIG_FEHLER);
    const datenUeberlapp = await TOOL.ankerTipExportieren({
      zustandVerz: await tempVerz("z2"),
      datenVerz: basis,
      zielVerz: innen,
      pfeffer: PFEFFER,
    });
    expect(datenUeberlapp.exitCode).toBe(TOOL.AUSGANG.KONFIG_FEHLER);
    const trav = await TOOL.ankerTipPruefen({ zielVerz: `${basis}/../egal`, ohneSchluessel: true });
    expect(trav.exitCode).toBe(TOOL.AUSGANG.KONFIG_FEHLER);
    expect(await readdir(innen)).toEqual([]);
  });

  it("weist exportieren mit --erlaube-leer oder leerem Register ab, sobald bereits ein Verlauf existiert", async () => {
    const zustandVoll = await tempVerz("z-voll-hist");
    const zustandLeer = await tempVerz("z-leer-hist");
    const ziel = await tempVerz("ziel-hist");
    const leerStore = speicherAttrappe();
    const { r1 } = registerMitVersionen();

    await RR.registerAnkerSchreiben(r1, { zustandVerz: zustandVoll, pfeffer: PFEFFER, am: "2026-12-27T06:00:00Z" });
    const exp = await TOOL.ankerTipExportieren({ zustandVerz: zustandVoll, zielVerz: ziel, pfeffer: PFEFFER, am: "2026-12-27T06:05:00Z" });
    expect(exp.ok).toBe(true);

    const standardOhneAnker = await TOOL.ankerTipExportieren({
      zustandVerz: zustandLeer,
      zielVerz: ziel,
      pfeffer: PFEFFER,
    });
    expect(standardOhneAnker).toMatchObject({ ok: false, exitCode: TOOL.AUSGANG.ABWEICHUNG, status: "anker-fehlt" });

    const mitErlaubeLeer = await TOOL.ankerTipExportieren({
      zustandVerz: zustandLeer,
      zielVerz: ziel,
      pfeffer: PFEFFER,
      erlaubeLeer: true,
    });
    expect(mitErlaubeLeer).toMatchObject({ ok: false, exitCode: TOOL.AUSGANG.ABWEICHUNG, status: "anker-fehlt" });

    const mitLeerStore = await TOOL.ankerTipExportieren({
      zustandVerz: zustandLeer,
      zielVerz: ziel,
      store: leerStore,
      pfeffer: PFEFFER,
    });
    expect(mitLeerStore).toMatchObject({ ok: false, exitCode: TOOL.AUSGANG.ABWEICHUNG, status: "anker-fehlt" });
  });

  it("erkennt wurzelHash-Drift im Verlauf sowie historische Präfix-Abweichungen gegenüber älteren Verlaufseinträgen", async () => {
    const kanonisch = (x) => {
      if (x === undefined) return "null";
      if (x === null || typeof x !== "object") return JSON.stringify(x);
      if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
      return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
    };
    const sha256 = (x) => createHash("sha256").update(typeof x === "string" ? x : kanonisch(x)).digest("hex");
    const mitTipHash = (basis) => ({ ...basis, tipHash: sha256(basis) });

    // Fall A: wurzelHash-Drift zwischen Eintrag 1 (anzahl 1) und Eintrag 2 (anzahl 2)
    const zielDrift = await tempVerz("ziel-wurzel-drift");
    const h0 = "1".repeat(64);
    const h1 = "2".repeat(64);
    const hFremd = "9".repeat(64);
    const e1Drift = mitTipHash({
      nr: 1,
      format: TOOL.TIP_FORMAT,
      typ: TOOL.TIP_TYP,
      erstelltAm: "2026-12-27T06:00:00Z",
      ankerId: "a".repeat(32),
      anzahl: 1,
      kopfHash: h0,
      wurzelHash: h0,
      kettenPruefsumme: sha256([h0]),
      ankerSiegelSha256: "b".repeat(64),
      ankerAktualisiert: "2026-12-27T06:00:00Z",
      registerPruefung: "nicht-angegeben",
      vorherTipHash: TOOL.NULL_HASH,
    });
    const e2Drift = mitTipHash({
      nr: 2,
      format: TOOL.TIP_FORMAT,
      typ: TOOL.TIP_TYP,
      erstelltAm: "2026-12-28T06:00:00Z",
      ankerId: "a".repeat(32),
      anzahl: 2,
      kopfHash: h1,
      wurzelHash: hFremd,
      kettenPruefsumme: sha256([hFremd, h1]),
      ankerSiegelSha256: "c".repeat(64),
      ankerAktualisiert: "2026-12-28T06:00:00Z",
      registerPruefung: "nicht-angegeben",
      vorherTipHash: e1Drift.tipHash,
    });
    await writeFile(path.join(zielDrift, TOOL.VERLAUF_DATEI), `${JSON.stringify(e1Drift)}\n${JSON.stringify(e2Drift)}\n`, { mode: 0o600 });
    await writeFile(path.join(zielDrift, TOOL.TIP_DATEI), `${JSON.stringify(e2Drift, null, 2)}\n`, { mode: 0o600 });

    const driftVerlauf = await TOOL.verlaufLesenUndPruefen(zielDrift);
    expect(driftVerlauf.ok).toBe(false);
    const driftPruef = await TOOL.ankerTipPruefen({ zielVerz: zielDrift, ohneSchluessel: true });
    expect(driftPruef.exitCode).toBe(TOOL.AUSGANG.PRUEF_FEHLER);

    // Fall B: Eintrag 2 (letzter) passt zum Anker, aber Eintrag 1 weicht im Präfix ab
    const zustandHist = await tempVerz("z-hist-fork");
    const zielHist = await tempVerz("ziel-hist-fork");
    const { r2 } = registerMitVersionen();
    await RR.registerAnkerSchreiben(r2, { zustandVerz: zustandHist, pfeffer: PFEFFER, am: "2026-12-28T06:00:00Z" });
    const voll = await RR.registerAnkerLesen({ zustandVerz: zustandHist, pfeffer: PFEFFER });
    const dritterHash = "3".repeat(64);
    const anker3Basis = {
      fassung: voll.fassung,
      id: voll.id,
      ids: voll.ids,
      anzahl: 3,
      kopfHash: dritterHash,
      hashes: [voll.hashes[0], "d".repeat(64), dritterHash],
      aktualisiert: "2026-12-29T06:00:00Z",
      siegel: "",
    };
    const anker3 = { ...anker3Basis, siegel: RR.registerAnkerSiegel(anker3Basis, PFEFFER) };
    await writeFile(path.join(zustandHist, RR.REGISTER_ANKER_DATEI), JSON.stringify(anker3), { mode: 0o600 });

    const e1Alt = mitTipHash({
      nr: 1,
      format: TOOL.TIP_FORMAT,
      typ: TOOL.TIP_TYP,
      erstelltAm: "2026-12-27T06:00:00Z",
      ankerId: anker3.id,
      anzahl: 2,
      kopfHash: voll.hashes[1],
      wurzelHash: anker3.hashes[0],
      kettenPruefsumme: sha256([anker3.hashes[0], voll.hashes[1]]),
      ankerSiegelSha256: sha256(voll.siegel),
      ankerAktualisiert: voll.aktualisiert,
      registerPruefung: "nicht-angegeben",
      vorherTipHash: TOOL.NULL_HASH,
    });
    const e2Neu = mitTipHash({
      nr: 2,
      format: TOOL.TIP_FORMAT,
      typ: TOOL.TIP_TYP,
      erstelltAm: "2026-12-29T06:00:00Z",
      ankerId: anker3.id,
      anzahl: 3,
      kopfHash: anker3.kopfHash,
      wurzelHash: anker3.hashes[0],
      kettenPruefsumme: sha256(anker3.hashes),
      ankerSiegelSha256: sha256(anker3.siegel),
      ankerAktualisiert: anker3.aktualisiert,
      registerPruefung: "nicht-angegeben",
      vorherTipHash: e1Alt.tipHash,
    });
    await writeFile(path.join(zielHist, TOOL.VERLAUF_DATEI), `${JSON.stringify(e1Alt)}\n${JSON.stringify(e2Neu)}\n`, { mode: 0o600 });
    await writeFile(path.join(zielHist, TOOL.TIP_DATEI), `${JSON.stringify(e2Neu, null, 2)}\n`, { mode: 0o600 });

    const histPruef = await TOOL.ankerTipPruefen({ zielVerz: zielHist, zustandVerz: zustandHist, pfeffer: PFEFFER });
    expect(histPruef.exitCode).toBe(TOOL.AUSGANG.ABWEICHUNG);
    const histExp = await TOOL.ankerTipExportieren({ zielVerz: zielHist, zustandVerz: zustandHist, pfeffer: PFEFFER });
    expect(histExp.exitCode).toBe(TOOL.AUSGANG.ABWEICHUNG);
  });

  it("lehnt pruefen mit --daten oder store ohne --zustand mit Exit 2 ab", async () => {
    const zustand = await tempVerz("z-ohne-z");
    const ziel = await tempVerz("ziel-ohne-z");
    const daten = await tempVerz("daten-ohne-z");
    const { r1 } = registerMitVersionen();
    await RR.registerAnkerSchreiben(r1, { zustandVerz: zustand, pfeffer: PFEFFER, am: "2026-12-27T06:00:00Z" });
    expect((await TOOL.ankerTipExportieren({ zustandVerz: zustand, zielVerz: ziel, pfeffer: PFEFFER })).ok).toBe(true);

    const mitDaten = await TOOL.ankerTipPruefen({ zielVerz: ziel, datenVerz: daten });
    expect(mitDaten).toMatchObject({ ok: false, exitCode: TOOL.AUSGANG.KONFIG_FEHLER, status: "konfig-fehler" });

    const mitStore = await TOOL.ankerTipPruefen({ zielVerz: ziel, store: speicherAttrappe() });
    expect(mitStore).toMatchObject({ ok: false, exitCode: TOOL.AUSGANG.KONFIG_FEHLER, status: "konfig-fehler" });
  });
});

describe("Wave 30: deploy/sicherung/regelregister-anker-export.sh", () => {
  it.skipIf(!HAT_SHELLCHECK)("besteht shellcheck -x fehler- und warnungsfrei", () => {
    const r = spawnSync("shellcheck", ["-x", EXPORT_SH], { encoding: "utf8" });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  });

  it.skipIf(!HAT_BASH)("exportiert via Modus-600-Env-Datei, ruft optional restic nur für backup (nie forget/prune) und verwirft geerbte Secrets", async () => {
    const zustand = await tempVerz("sh-z");
    const ziel = await tempVerz("sh-ziel");
    const cfg = await tempVerz("sh-cfg");
    const { r1 } = registerMitVersionen();
    const sonderPfeffer = "pw-wave30-$(touch-nicht)-0123456789";

    await RR.registerAnkerSchreiben(r1, { zustandVerz: zustand, pfeffer: sonderPfeffer, am: "2026-12-27T06:00:00Z" });
    const envDatei = path.join(cfg, "app.env");
    await writeFile(envDatei, `CENTRIC_PFEFFER='${sonderPfeffer}'\n`, { mode: 0o600 });

    const resticLog = path.join(cfg, "restic-args.log");
    const resticStub = path.join(cfg, "restic-stub.sh");
    await writeFile(
      resticStub,
      `#!/usr/bin/env bash\nprintf 'ARGS:%s\\nAWS:%s\\nPW:%s\\nPFEFFER:%s\\n' "$*" "\${AWS_SECRET_ACCESS_KEY:-leer}" "\${RESTIC_PASSWORD:-leer}" "\${CENTRIC_PFEFFER:-leer}" >> ${JSON.stringify(resticLog)}\necho '{"message_type":"summary"}'\n`,
      { mode: 0o700 },
    );
    const pwDatei = path.join(cfg, "restic-pw");
    await writeFile(pwDatei, "nur-test-pw-wave30\n", { mode: 0o600 });
    const resticKonfig = path.join(cfg, "wb.env");
    await writeFile(
      resticKonfig,
      `RESTIC_REPOSITORY=${path.join(cfg, "repo")}\nRESTIC_PASSWORD_FILE=${pwDatei}\nRESTIC_BIN=${resticStub}\nRESTIC_HOST=centric-test\nCENTRIC_IGNORE=1\n`,
      { mode: 0o600 },
    );

    const kAws = ["AWS", "SECRET", "ACCESS", "KEY"].join("_");
    const kRpw = ["RESTIC", "PASSWORD"].join("_");
    const r = spawnSync(
      "bash",
      [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", ziel, "--env-datei", envDatei, "--restic-konfig", resticKonfig, "--json"],
      {
        encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: cfg, [kAws]: "geerbt-darf-weg", [kRpw]: "geerbt-pw-weg" },
      },
    );
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    expect(JSON.parse(r.stdout.trim())).toMatchObject({ ok: true, status: "exportiert", anzahl: 1 });

    const stubLog = await readFile(resticLog, "utf8");
    const zielReal = await realpath(ziel);
    expect(stubLog).toContain(`backup --json --host centric-test --tag regelregister-anker --retry-lock 5m -- ${zielReal}`);
    expect(stubLog).not.toContain("forget");
    expect(stubLog).not.toContain("prune");
    expect(stubLog).toContain("AWS:leer");
    expect(stubLog).toContain("PW:leer");
    expect(stubLog).toContain("PFEFFER:leer");

    const pruef = spawnSync("bash", [EXPORT_SH, "pruefen", "--ziel", ziel, "--ohne-schluessel", "--json"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: cfg },
    });
    expect(pruef.status, `${pruef.stdout}${pruef.stderr}`).toBe(0);
    expect(JSON.parse(pruef.stdout.trim())).toMatchObject({ ok: true, status: "nur-kette", signaturGeprueft: false });

    // Unsichere Env-Dateirechte (0644) ablehnen
    await chmod(envDatei, 0o644);
    const unsicher = spawnSync("bash", [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", ziel, "--env-datei", envDatei], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: cfg },
    });
    expect(unsicher.status).toBe(2);

    // RESTIC_PASSWORD direkt in restic-Konfiguration ablehnen
    await chmod(envDatei, 0o600);
    const badCfg = path.join(cfg, "bad.env");
    await writeFile(badCfg, `${kRpw}=verboten\n`, { mode: 0o600 });
    const bad = spawnSync("bash", [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", ziel, "--env-datei", envDatei, "--restic-konfig", badCfg], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: cfg },
    });
    expect(bad.status).toBe(2);
  });

  it.skipIf(!HAT_BASH)("weist Symlink---ziel, Symlink-.export.lock, Pfadtraversale, leeres --ziel und exportieren --ohne-schluessel mit Exit 2 ab", async () => {
    const zustand = await tempVerz("sh-sec-z");
    const basis = await tempVerz("sh-sec-basis");
    const echtesZiel = path.join(basis, "echt");
    await mkdir(echtesZiel, { recursive: true, mode: 0o700 });
    const zielSym = path.join(basis, "ziel-sym");
    await symlink(echtesZiel, zielSym);

    const symZiel = spawnSync("bash", [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", zielSym, "--erlaube-leer"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: PFEFFER },
    });
    expect(symZiel.status).toBe(2);

    const symZielSlash = spawnSync("bash", [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", `${zielSym}/`, "--erlaube-leer"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: PFEFFER },
    });
    expect(symZielSlash.status).toBe(2);
    expect(await readdir(echtesZiel)).toEqual([]);

    const lockZiel = path.join(basis, "lock-opfer");
    await writeFile(lockZiel, "unveraendert", { mode: 0o600 });
    await symlink(lockZiel, path.join(echtesZiel, ".export.lock"));
    const symLock = spawnSync("bash", [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", echtesZiel, "--erlaube-leer"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: PFEFFER },
    });
    expect(symLock.status).toBe(2);
    expect(await readFile(lockZiel, "utf8")).toBe("unveraendert");

    for (const schlecht of ["", `${basis}/../egal`, `${basis}/%2E%2e/egal`]) {
      const rBad = spawnSync("bash", [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", schlecht, "--erlaube-leer"], {
        encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: PFEFFER },
      });
      expect(rBad.status, `Erwartet Exit 2 fuer --ziel=${schlecht}`).toBe(2);
    }

    const ohneSchl = spawnSync("bash", [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", path.join(basis, "neu"), "--ohne-schluessel"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: PFEFFER },
    });
    expect(ohneSchl.status).toBe(2);

    const stubBin = path.join(basis, "stub-bin");
    const chmodMarker = path.join(basis, "chmod-aufgerufen");
    await mkdir(stubBin, { recursive: true, mode: 0o700 });
    await writeFile(
      path.join(stubBin, "chmod"),
      `#!/usr/bin/env bash\ntouch ${JSON.stringify(chmodMarker)}\nexit 99\n`,
      { mode: 0o700 },
    );
    const zielOk = path.join(basis, "ziel-ok");
    for (const [label, extraArgs] of [
      ["--ziel /", ["--zustand", zustand, "--ziel", "/"]],
      ["--zustand /", ["--zustand", "/", "--ziel", zielOk]],
      ["--daten /", ["--zustand", zustand, "--ziel", zielOk, "--daten", "/"]],
    ]) {
      const rRoot = spawnSync("bash", [EXPORT_SH, "exportieren", ...extraArgs, "--erlaube-leer"], {
        encoding: "utf8",
        env: { PATH: `${stubBin}:${process.env.PATH}`, HOME: basis, CENTRIC_PFEFFER: PFEFFER },
      });
      expect(rRoot.status, `Erwartet Exit 2 fuer ${label}: ${rRoot.stderr}`).toBe(2);
      expect(rRoot.stderr, `Fehlermeldung fuer ${label}`).toContain("darf nicht / sein");
    }
    expect(await readdir(basis)).not.toContain("chmod-aufgerufen");
    expect(await readdir(basis)).not.toContain("ziel-ok");
  });
});

describe("Wave 30: bestaende-zaehlen.mjs Drift-Prüfung (D03)", () => {
  it("liefert D03-SHA-256 (ungleich VPS-Stand W40) und meldet sauberen Leerbestand mit leerem Probe-Zustand", async () => {
    const roh = await readFile(BESTAENDE_MJS);
    const sha = createHash("sha256").update(roh).digest("hex");
    expect(sha).not.toBe("a9182413d8e9eb370fb9acc99b83ae8d94b03a578232b75b441706ca8209840b");
    expect(sha).toBe("0040276712b8a1c01440d14055bdf0cbd2c7205eee9b5c7cfbf72dacec45f5c9");

    const daten = await tempVerz("bz-daten");
    const zustand = await tempVerz("bz-zustand");
    const kopieVerz = await tempVerz("bz-kopie");
    await mkdir(path.join(daten, "centric"), { recursive: true });
    const kopie = path.join(kopieVerz, "bestaende-zaehlen.mjs");
    await writeFile(
      kopie,
      roh.toString("utf8").replaceAll('"/app/server/lib/', `"${path.join(WURZEL, "server", "lib")}/`),
    );
    const r = spawnSync(process.execPath, [kopie], {
      env: {
        PATH: process.env.PATH,
        HOME: kopieVerz,
        CENTRIC_DATEN: daten,
        CENTRIC_ZUSTAND: zustand,
        CENTRIC_ABLAGE: "dateien",
        CENTRIC_PFEFFER: PFEFFER,
      },
      encoding: "utf8",
      timeout: 30000,
    });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    const json = JSON.parse(r.stdout.trim().split("\n").pop() || "{}");
    expect(json).toMatchObject({ bestaende: 0, lesbar: 0, fehler: 0, mandanten: 0, konten: 0, zugaenge: 0, vertraege: 0, vertragsstatusAnker: "nicht-vorhanden" });
  });
});
