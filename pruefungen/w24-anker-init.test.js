/* ==========================================================================
   W24-CORE Aufgabe A: Betreiber-CLI werkzeug/anker-initialisieren.mjs
   Erstverankerung für regelregister-anker.json (W210 M1) und
   vertragsstatus-anker.json (W215 G4). Rein synthetisch; feste Stichtage;
   keine Produktionsdaten oder lokalen Pfade.
   ========================================================================== */
// zeit-ok: Stichtage fest übergeben.
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { mkdtemp, rm, readdir, readFile, writeFile, stat, symlink, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(WURZEL, "werkzeug", "anker-initialisieren.mjs");
const HEUTE = "2026-12-06";
const TAG2 = "2026-12-07";
const AB1 = "2027-01-15";
const AB2 = "2027-02-20";
const PFEFFER = "pfeffer-w24-init-nur-synthetisch-0123456789";
const GRUND1 = "Prüfung der Datenschutzstelle abgeschlossen, Regel bestätigt.";
const GRUND2 = "Erneute Prüfung erfordert vorläufige Rückstufung der Regel.";
const RECHT = { quelle: "Datenschutzstelle des Betreibers", fundstelle: "Prüfvermerk 2026-12 Nr. 12", fassung: "1", geprueftAm: "2026-12-05" };

let INIT, RR, RRA, VS, VA, L, ABLAGE;
let tempDirs = [];

const betrieb = () => ({
  id: "b1",
  name: "Haus Erfunden",
  personen: [{ id: "p1", vorname: "Vera", nachname: "Erfunden", austritt: "2020-01-31" }],
  abwesenheiten: [{ id: "a1", personId: "p1", von: "2020-02-01", bis: "2020-02-02", notiz: "erfunden" }],
  uebergaben: [{ id: "u1", datum: "2020-03-01", text: "x" }],
  aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
});
const raeume = () => [{ raum: "r1", mandanten: [betrieb()] }];

function speicherAttrappe() {
  const daten = new Map();
  return {
    daten,
    async get(key) { return daten.has(key) ? structuredClone(daten.get(key)) : null; },
    async setJSON(key, val) { daten.set(key, structuredClone(val)); },
    async delete(key) { daten.delete(key); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) };
    },
  };
}

async function neuesVerz(name) {
  const d = await mkdtemp(path.join(tmpdir(), `centric-w24-${name}-`));
  tempDirs.push(d);
  return d;
}

function registerMitFassungen(name = "uebergaben") {
  const a1 = RR.antragPruefen(
    { name, status: "bestaetigt", monate: null, begruendung: GRUND1, rechtsgrundlage: RECHT, gueltigAb: AB1 },
    { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: HEUTE },
  ).antrag;
  const v1 = RR.auswirkungsvorschau(raeume(), a1, { regeln: L.LOESCHREGELN, heute: HEUTE });
  const r1 = RR.aenderungAnwenden(RR.registerLeer(), a1, v1, { regeln: L.LOESCHREGELN, heute: HEUTE, durch: "betreiber-ab12" }).register;

  const a2 = RR.antragPruefen(
    { name, status: "vorlaeufig", monate: null, begruendung: GRUND2, rechtsgrundlage: null, gueltigAb: AB2 },
    { register: r1, regeln: L.LOESCHREGELN, heute: TAG2 },
  ).antrag;
  const v2 = RR.auswirkungsvorschau(raeume(), a2, { regeln: L.LOESCHREGELN, heute: TAG2 });
  const r2 = RR.aenderungAnwenden(r1, a2, v2, { regeln: L.LOESCHREGELN, heute: TAG2, durch: "betreiber-ab12" }).register;
  return { r1, r2 };
}

function vertraegeBauen() {
  const v1 = VS.vertragAnlegen({ raum: "raum-geheim-alpha", mandantId: "betrieb-geheim-eins", heute: HEUTE, durch: "betreiber-ab12", kaufmaennischeRef: "REF-SECRET-9" }).vertrag;
  const v2 = VS.statusWechseln(v1, { nach: "aktiv", am: TAG2, heute: TAG2, durch: "betreiber-ab12", vertragsbeginn: "2027-01-01", vermerk: "Vertraulicher Vermerk" }).vertrag;
  const w1 = VS.vertragAnlegen({ raum: "raum-geheim-beta", mandantId: "betrieb-geheim-zwei", heute: HEUTE, durch: "betreiber-ab12" }).vertrag;
  return { v1, v2, w1 };
}

function cliAusfuehren(args, envExtra = {}) {
  const env = { ...process.env, ...envExtra };
  for (const [k, v] of Object.entries(envExtra)) if (v === undefined) delete env[k];
  try {
    const stdout = execFileSync(process.execPath, [CLI, ...args], { env, encoding: "utf8" });
    return { status: 0, stdout, stderr: "" };
  } catch (e) {
    return { status: e.status ?? 1, stdout: String(e.stdout || ""), stderr: String(e.stderr || "") };
  }
}

beforeAll(async () => {
  INIT = await import("../werkzeug/anker-initialisieren.mjs");
  RR = await import("../server/lib/regelregister.mjs");
  RRA = await import("../server/lib/regelregister-ablage.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  VA = await import("../server/lib/vertragsstatus-ablage.mjs");
  L = await import("../server/lib/loeschregeln.mjs");
  ABLAGE = await import("../server/lib/ablage.mjs");
});

afterEach(async () => {
  for (const d of tempDirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe("W24-CORE A: Konfigurations- und Argumentprüfung (fail-closed)", () => {
  it("Standardmodus ist trocken; --trocken und --schreiben schließen sich aus; unbekannte Option abgelehnt", () => {
    expect(INIT.argumenteParsen([])).toMatchObject({ ok: true, modus: "trocken", json: false });
    expect(INIT.argumenteParsen(["--schreiben", "--json"])).toMatchObject({ ok: true, modus: "schreiben", json: true });
    expect(INIT.argumenteParsen(["--trocken", "--schreiben"]).ok).toBe(false);
    expect(INIT.argumenteParsen(["--unbekannt"]).ok).toBe(false);
    expect(INIT.argumenteParsen(["--daten"]).ok).toBe(false);
  });

  it("fehlendes CENTRIC_PFEFFER, CENTRIC_DATEN oder CENTRIC_ZUSTAND → Exit 2, nichts geschrieben", async () => {
    const daten = await neuesVerz("konfig-daten");
    const zustand = await neuesVerz("konfig-zustand");
    const store = speicherAttrappe();

    const ohnePfeffer = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: zustand, pfeffer: "", schreiben: true });
    expect(ohnePfeffer.ok).toBe(false);
    expect(ohnePfeffer.exitCode).toBe(INIT.AUSGANG.KONFIG_FEHLER);
    expect(await readdir(zustand)).toEqual([]);

    const ohneZustand = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: "  ", pfeffer: PFEFFER, schreiben: true });
    expect(ohneZustand.exitCode).toBe(INIT.AUSGANG.KONFIG_FEHLER);

    const ohneDaten = await INIT.ankerInitialisieren({ store, datenVerz: "", zustandVerz: zustand, pfeffer: PFEFFER, schreiben: true });
    expect(ohneDaten.exitCode).toBe(INIT.AUSGANG.KONFIG_FEHLER);
  });

  it("Überlappung CENTRIC_ZUSTAND / CENTRIC_DATEN (gleich, verschachtelt, Symlink) → Exit 2, fail-closed", async () => {
    const daten = await neuesVerz("ov-daten");
    const aussen = await neuesVerz("ov-aussen");
    const link = path.join(aussen, "link-in-daten");
    await symlink(daten, link);
    const store = speicherAttrappe();

    for (const z of [daten, path.join(daten, "zustand"), path.dirname(daten), link]) {
      const r = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: z, pfeffer: PFEFFER, schreiben: true });
      expect(r.ok).toBe(false);
      expect(r.exitCode).toBe(INIT.AUSGANG.KONFIG_FEHLER);
      expect(r.fehler).toMatch(/überlappt/i);
    }
  });
});

describe("W24-CORE A: Trockenlauf, Schreiben, Idempotenz und Schutz vor sensiblen Ausgaben", () => {
  it("Standard trocken schreibt nichts und legt Zielordner nicht an; --schreiben initialisiert idempotent (0600, ohne Klartext)", async () => {
    const daten = await neuesVerz("ok-daten");
    const basis = await neuesVerz("ok-basis");
    const zustand = path.join(basis, "zustand-neu");
    const store = speicherAttrappe();
    const { r1 } = registerMitFassungen();
    const { v2, w1 } = vertraegeBauen();

    await RRA.registerSchreiben(store, r1);
    await VA.vertragSchreiben(store, v2);
    await VA.vertragSchreiben(store, w1);

    // Trockenlauf
    const trocken = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: zustand, pfeffer: PFEFFER });
    expect(trocken.ok).toBe(true);
    expect(trocken.modus).toBe("trocken");
    expect(trocken.regelregister).toMatchObject({ datei: RR.REGISTER_ANKER_DATEI, status: "initialisieren", aktion: "wuerde-schreiben", eintraege: 1 });
    expect(trocken.vertraege).toMatchObject({ datei: VA.VERTRAG_ANKER_DATEI, status: "initialisieren", aktion: "wuerde-schreiben", eintraege: 2 });
    expect(await readdir(basis)).toEqual([]); // kein zustand-neu angelegt

    // Keine sensiblen Werte oder Klartext-IDs in JSON/Text-Zusammenfassung
    const ausgabe = JSON.stringify(trocken) + "\n" + INIT.alsText(trocken);
    for (const verboten of [PFEFFER, GRUND1, "raum-geheim-alpha", "betrieb-geheim-eins", "raum-geheim-beta", "REF-SECRET-9", "Vertraulicher Vermerk"]) {
      expect(ausgabe).not.toContain(verboten);
    }

    // Explizites --schreiben
    const geschrieben = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: zustand, pfeffer: PFEFFER, schreiben: true });
    expect(geschrieben.ok).toBe(true);
    expect(geschrieben.regelregister).toMatchObject({ status: "initialisiert", aktion: "geschrieben", eintraege: 1 });
    expect(geschrieben.vertraege).toMatchObject({ status: "initialisiert", aktion: "geschrieben", eintraege: 2 });

    const dateien = (await readdir(zustand)).sort();
    expect(dateien).toEqual([RR.REGISTER_ANKER_DATEI, VA.VERTRAG_ANKER_DATEI].sort());
    if (process.platform !== "win32") {
      for (const f of dateien) {
        expect((await stat(path.join(zustand, f))).mode & 0o777).toBe(0o600);
      }
    }

    // Kein Klartext in der Vertragsankerdatei
    const vertragAnkerRoh = await readFile(path.join(zustand, VA.VERTRAG_ANKER_DATEI), "utf8");
    expect(vertragAnkerRoh).not.toContain("raum-geheim-alpha");
    expect(vertragAnkerRoh).not.toContain("betrieb-geheim-eins");
    expect(vertragAnkerRoh).not.toContain("raum-geheim-beta");
    expect(vertragAnkerRoh).not.toContain("REF-SECRET-9");

    // Verifikation mit den Produktiv-Lesefunktionen inkl. Anker
    expect((await RRA.registerLesen(store, { zustandVerz: zustand, pfeffer: PFEFFER })).verankert).toBe(true);
    expect((await VA.vertragLesen(store, "raum-geheim-alpha", "betrieb-geheim-eins", { zustandVerz: zustand, pfeffer: PFEFFER })).verankert).toBe(true);
    expect(await VA.vertraegeAuflisten(store, { zustandVerz: zustand, pfeffer: PFEFFER })).toMatchObject({ unlesbar: 0 });

    // Zweiter Lauf (--schreiben) ist strikt idempotent (kein Überschreiben, mtime unverändert)
    const vorRr = await readFile(path.join(zustand, RR.REGISTER_ANKER_DATEI), "utf8");
    const vorVt = await readFile(path.join(zustand, VA.VERTRAG_ANKER_DATEI), "utf8");
    const idemp = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: zustand, pfeffer: PFEFFER, schreiben: true });
    expect(idemp.ok).toBe(true);
    expect(idemp.regelregister).toMatchObject({ status: "synchron", aktion: "keine", eintraege: 1 });
    expect(idemp.vertraege).toMatchObject({ status: "synchron", aktion: "keine", eintraege: 2 });
    expect(await readFile(path.join(zustand, RR.REGISTER_ANKER_DATEI), "utf8")).toBe(vorRr);
    expect(await readFile(path.join(zustand, VA.VERTRAG_ANKER_DATEI), "utf8")).toBe(vorVt);
  });

  it("leere Ablage ohne Anker: Exit 0, nichts angelegt", async () => {
    const daten = await neuesVerz("leer-daten");
    const zustand = await neuesVerz("leer-zustand");
    const store = speicherAttrappe();
    const res = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: zustand, pfeffer: PFEFFER, schreiben: true });
    expect(res.ok).toBe(true);
    expect(res.regelregister).toMatchObject({ status: "leer", aktion: "keine", eintraege: 0 });
    expect(res.vertraege).toMatchObject({ status: "leer", aktion: "keine", eintraege: 0 });
    expect(await readdir(zustand)).toEqual([]);
  });
});

describe("W24-CORE A: Kaputte Hashketten und abweichende Anker (fail-closed, kein stilles Überschreiben)", () => {
  it("kaputte Hashkette im Register oder Vertrag → Exit 1, auch der jeweils andere Anker wird NICHT geschrieben", async () => {
    const daten = await neuesVerz("kaputt-daten");
    const zustand = await neuesVerz("kaputt-zustand");
    const store = speicherAttrappe();
    const { r1 } = registerMitFassungen();
    const { v2 } = vertraegeBauen();

    // Register gültig, Vertrag manipuliert
    await RRA.registerSchreiben(store, r1);
    const vertragKaputt = structuredClone(v2);
    vertragKaputt.historie[1].hash = "a".repeat(64);
    await store.setJSON(VA.vertragSchluessel(v2.raum, v2.mandantId), vertragKaputt);

    const resV = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: zustand, pfeffer: PFEFFER, schreiben: true });
    expect(resV.ok).toBe(false);
    expect(resV.exitCode).toBe(INIT.AUSGANG.PRUEF_FEHLER);
    expect(resV.vertraege).toMatchObject({ status: "fehler", beschaedigt: 1 });
    expect(JSON.stringify(resV)).not.toContain("raum-geheim-alpha");
    expect(await readdir(zustand)).toEqual([]); // All-or-nothing: auch regelregister-anker.json nicht angelegt

    // Vertrag gültig, Register manipuliert (direkt in Store zurücksetzen — vertragSchreiben lehnt beschädigten Bestand fail-closed ab)
    await store.setJSON(VA.vertragSchluessel(v2.raum, v2.mandantId), v2);
    const regKaputt = structuredClone(r1);
    regKaputt.historie[0].begruendung = "Manipulierter Text nach Hashbildung im Register.";
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, regKaputt);

    const resR = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: zustand, pfeffer: PFEFFER, schreiben: true });
    expect(resR.ok).toBe(false);
    expect(resR.exitCode).toBe(INIT.AUSGANG.PRUEF_FEHLER);
    expect(resR.regelregister).toMatchObject({ status: "fehler" });
    expect(await readdir(zustand)).toEqual([]);
  });

  it("abweichender bestehender Anker (Rücksprung, unangekündigter Zuwachs, Löschung, falscher Pfeffer) → Exit 3 bzw. 1, unverändert", async () => {
    const daten = await neuesVerz("abw-daten");
    const zustand = await neuesVerz("abw-zustand");
    const store = speicherAttrappe();
    const { r1, r2 } = registerMitFassungen();
    const { v1, v2, w1 } = vertraegeBauen();

    // Anker auf Stand r2 / v2 schreiben
    await RRA.registerSchreiben(store, r2, { zustandVerz: zustand, pfeffer: PFEFFER });
    await VA.vertragSchreiben(store, v2, { zustandVerz: zustand, pfeffer: PFEFFER });
    const rrAnkerVor = await readFile(path.join(zustand, RR.REGISTER_ANKER_DATEI), "utf8");
    const vtAnkerVor = await readFile(path.join(zustand, VA.VERTRAG_ANKER_DATEI), "utf8");

    // Rücksprung in Ablage auf r1 / v1
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, r1);
    await store.setJSON(VA.vertragSchluessel(v1.raum, v1.mandantId), v1);
    const rb = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: zustand, pfeffer: PFEFFER, schreiben: true });
    expect(rb.ok).toBe(false);
    expect(rb.exitCode).toBe(INIT.AUSGANG.ABWEICHUNG);
    expect(rb.regelregister.status).toBe("abweichend");
    expect(rb.vertraege.status).toBe("abweichend");
    expect(await readFile(path.join(zustand, RR.REGISTER_ANKER_DATEI), "utf8")).toBe(rrAnkerVor);
    expect(await readFile(path.join(zustand, VA.VERTRAG_ANKER_DATEI), "utf8")).toBe(vtAnkerVor);

    // Zusätzlicher nicht verankerter Vertrag bei bestehendem Anker → Exit 3
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, r2);
    await store.setJSON(VA.vertragSchluessel(v2.raum, v2.mandantId), v2);
    await store.setJSON(VA.vertragSchluessel(w1.raum, w1.mandantId), w1);
    const plus = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: zustand, pfeffer: PFEFFER, schreiben: true });
    expect(plus.exitCode).toBe(INIT.AUSGANG.ABWEICHUNG);
    expect(plus.vertraege.nurImSpeicher).toBe(1);
    expect(await readFile(path.join(zustand, VA.VERTRAG_ANKER_DATEI), "utf8")).toBe(vtAnkerVor);

    // Falscher Pfeffer → Siegelprüfung schlägt fehl (Exit 1), Anker unverändert
    await store.delete(VA.vertragSchluessel(w1.raum, w1.mandantId));
    const falschPf = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: zustand, pfeffer: "anderer-pfeffer-0000000000", schreiben: true });
    expect(falschPf.exitCode).toBe(INIT.AUSGANG.PRUEF_FEHLER);
    expect(await readFile(path.join(zustand, RR.REGISTER_ANKER_DATEI), "utf8")).toBe(rrAnkerVor);
    expect(await readFile(path.join(zustand, VA.VERTRAG_ANKER_DATEI), "utf8")).toBe(vtAnkerVor);

    // Gelöschtes Register / fehlender Vertrag bei bestehendem Anker → Exit 3
    await store.delete(RRA.REGISTER_SCHLUESSEL);
    await store.delete(VA.vertragSchluessel(v2.raum, v2.mandantId));
    const geloescht = await INIT.ankerInitialisieren({ store, datenVerz: daten, zustandVerz: zustand, pfeffer: PFEFFER, schreiben: true });
    expect(geloescht.exitCode).toBe(INIT.AUSGANG.ABWEICHUNG);
    expect(geloescht.regelregister.status).toBe("abweichend");
    expect(geloescht.vertraege.status).toBe("abweichend");
    expect(await readFile(path.join(zustand, RR.REGISTER_ANKER_DATEI), "utf8")).toBe(rrAnkerVor);
    expect(await readFile(path.join(zustand, VA.VERTRAG_ANKER_DATEI), "utf8")).toBe(vtAnkerVor);
  });
});

describe("W24-CORE A: CLI-End-to-End mit Dateispeicher (CENTRIC_DATEN / CENTRIC_ZUSTAND)", () => {
  it("CLI liefert sauberes JSON auf stdout (ohne ablage.mjs-Logzeile), trocken → schreiben → idempotent → Überlappung", async () => {
    const daten = await neuesVerz("cli-daten");
    const zustand = await neuesVerz("cli-zustand");
    await mkdir(path.join(daten, "centric"), { recursive: true });

    const altDaten = process.env.CENTRIC_DATEN;
    process.env.CENTRIC_DATEN = daten;
    try {
      const store = ABLAGE.getStore({ name: "centric", consistency: "strong" });
      const { r1 } = registerMitFassungen();
      const { v2 } = vertraegeBauen();
      await RRA.registerSchreiben(store, r1);
      await VA.vertragSchreiben(store, v2);
    } finally {
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
    }

    const baseEnv = { CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_PFEFFER: PFEFFER };

    // Trockenlauf (Standard) mit --json
    const rTrocken = cliAusfuehren(["--json"], baseEnv);
    expect(rTrocken.status).toBe(0);
    const jTrocken = JSON.parse(rTrocken.stdout);
    expect(jTrocken).toMatchObject({ ok: true, modus: "trocken" });
    expect(await readdir(zustand)).toEqual([]);

    // Schreiben
    const rWrite = cliAusfuehren(["--schreiben", "--json"], baseEnv);
    expect(rWrite.status).toBe(0);
    expect(JSON.parse(rWrite.stdout)).toMatchObject({ ok: true, modus: "schreiben" });
    expect((await readdir(zustand)).sort()).toEqual([RR.REGISTER_ANKER_DATEI, VA.VERTRAG_ANKER_DATEI].sort());

    // Idempotent
    const rIdemp = cliAusfuehren(["--schreiben", "--json"], baseEnv);
    expect(rIdemp.status).toBe(0);
    const jIdemp = JSON.parse(rIdemp.stdout);
    expect(jIdemp.regelregister.status).toBe("synchron");
    expect(jIdemp.vertraege.status).toBe("synchron");

    // Fehlendes CENTRIC_PFEFFER → Exit 2
    const rOhnePf = cliAusfuehren(["--json"], { ...baseEnv, CENTRIC_PFEFFER: undefined });
    expect(rOhnePf.status).toBe(2);

    // Überlappung → Exit 2
    const rOverlap = cliAusfuehren(["--schreiben", "--json"], { ...baseEnv, CENTRIC_ZUSTAND: path.join(daten, "unter") });
    expect(rOverlap.status).toBe(2);
    expect(rOverlap.stdout).not.toContain(PFEFFER);
    expect(rOverlap.stdout).not.toContain("raum-geheim-alpha");

    // Korruptes JSON-Ankerfile → Exit 1
    await writeFile(path.join(zustand, RR.REGISTER_ANKER_DATEI), "{kaputt");
    const rKaputt = cliAusfuehren(["--schreiben", "--json"], baseEnv);
    expect(rKaputt.status).toBe(1);
    expect(await readFile(path.join(zustand, RR.REGISTER_ANKER_DATEI), "utf8")).toBe("{kaputt");
  });
});
