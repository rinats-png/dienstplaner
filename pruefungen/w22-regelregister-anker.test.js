/* ==========================================================================
   W22-M1: Externer Hash-Anker für regelregister (W210 M1) und vertragsstatus-ablage
   (W215 G4) sowie dunkles Opt-In für `wirksameRegeln()`.
   Rein und synthetisch; feste Stichtage; keine Produktionsdaten oder -pfade.
   ========================================================================== */
// zeit-ok: Stichtage fest übergeben.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile, writeFile, stat, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const HEUTE = "2026-12-06";
const TAG2 = "2026-12-07";
const AB1 = "2027-01-15";
const AB2 = "2027-02-20";
const PFEFFER = "pfeffer-w22-m1-nur-synthetisch-0123456789";
const GRUND1 = "Prüfung der Datenschutzstelle abgeschlossen, Regel bestätigt.";
const GRUND2 = "Erneute Prüfung erfordert vorläufige Rückstufung der Regel.";
const RECHT = { quelle: "Datenschutzstelle des Betreibers", fundstelle: "Prüfvermerk 2026-12 Nr. 9", fassung: "1", geprueftAm: "2026-12-05" };

let RR, RRA, VS, VA, L;
let tempDirs = [];
let altZustand, altDaten, altPfeffer, altAblage;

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
      return { blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

async function neuesVerz(name) {
  const d = await mkdtemp(path.join(tmpdir(), `centric-w22-${name}-`));
  tempDirs.push(d);
  return d;
}

function registerMitZweiFassungen(name = "uebergaben") {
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

beforeAll(async () => {
  RR = await import("../server/lib/regelregister.mjs");
  RRA = await import("../server/lib/regelregister-ablage.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  VA = await import("../server/lib/vertragsstatus-ablage.mjs");
  L = await import("../server/lib/loeschregeln.mjs");
});

beforeEach(() => {
  altZustand = process.env.CENTRIC_ZUSTAND;
  altDaten = process.env.CENTRIC_DATEN;
  altPfeffer = process.env.CENTRIC_PFEFFER;
  altAblage = process.env.CENTRIC_ABLAGE;
  delete process.env.CENTRIC_ZUSTAND;
  delete process.env.CENTRIC_DATEN;
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_ABLAGE = "dateien";
});

afterEach(async () => {
  if (altZustand === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = altZustand;
  if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
  if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
  if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
  for (const d of tempDirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe("W22-M1: Schutzgrenzen unverändert", () => {
  it("LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM und LOESCHUNG_DURCH_VERTRAGSENDE bleiben false", () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(VS.LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
  });
});

describe("W22-M1: Regelregister externer Hash-Anker (W210 M1)", () => {
  it("ohne CENTRIC_ZUSTAND und ohne injizierten Pfad strikt rückwärtskompatibel", async () => {
    const store = speicherAttrappe();
    const { r1 } = registerMitZweiFassungen();
    expect(await RR.registerAnkerPfad()).toBeNull();
    expect(await RR.registerAnkerLesen()).toBeNull();
    expect(await RR.registerAnkerSchreiben(r1)).toBeNull();
    expect(await RR.registerAnkerAbgleichen(r1)).toEqual({ ok: true, verankert: false });
    await RRA.registerSchreiben(store, r1);
    const gelesen = await RRA.registerLesen(store);
    expect(gelesen).toEqual({ ok: true, register: r1, leer: false });
    const mitFlagOhneZustand = await RRA.registerLesen(store, { mitAnker: true });
    expect(mitFlagOhneZustand.ok).toBe(true);
    expect(mitFlagOhneZustand.verankert).toBe(false);
  });

  it("2 Fassungen schreiben, Stand mit 1 Fassung zurückspielen → fail-closed (W210 M1)", async () => {
    const verz = await neuesVerz("rr-rollback");
    const store = speicherAttrappe();
    const { r1, r2 } = registerMitZweiFassungen();

    await RRA.registerSchreiben(store, r1, { zustandVerz: verz, pfeffer: PFEFFER });
    const anker1 = await RR.registerAnkerLesen({ zustandVerz: verz, pfeffer: PFEFFER });
    expect(anker1.anzahl).toBe(1);
    expect(anker1.kopfHash).toBe(r1.historie[0].hash);

    await RRA.registerSchreiben(store, r2, { zustandVerz: verz, pfeffer: PFEFFER });
    const anker2 = await RR.registerAnkerLesen({ zustandVerz: verz, pfeffer: PFEFFER });
    expect(anker2.anzahl).toBe(2);
    expect(anker2.id).toBe(anker1.id);
    expect(anker2.kopfHash).toBe(r2.historie[1].hash);

    // Dateirechte 0600 und keine zurückgebliebene .tmp-Datei
    const dateien = await readdir(verz);
    expect(dateien).toEqual([RR.REGISTER_ANKER_DATEI]);
    if (process.platform !== "win32") {
      const modus = (await stat(path.join(verz, RR.REGISTER_ANKER_DATEI))).mode & 0o777;
      expect(modus).toBe(0o600);
    }

    // Aktueller Stand prüft sauber
    expect((await RRA.registerLesen(store, { zustandVerz: verz, pfeffer: PFEFFER })).ok).toBe(true);

    // Rücksprung simulieren: Stand mit nur 1 Fassung (ohne Rückstufung) in die Ablage zurückspielen
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, r1);
    const pruef = await RRA.registerLesen(store, { zustandVerz: verz, pfeffer: PFEFFER });
    expect(pruef.ok).toBe(false);
    expect(pruef.grund).toMatch(/Kürzung|Rücksprung/);

    // Auch direktes Überschreiben mit dem älteren Stand wird vor dem Schreiben abgewiesen
    await expect(RRA.registerSchreiben(store, r1, { zustandVerz: verz, pfeffer: PFEFFER })).rejects.toThrow(/Kürzung|Rücksprung/);
    // Und das Register in der Ablage wurde durch registerLesen nicht verändert
    expect((await store.get(RRA.REGISTER_SCHLUESSEL)).historie).toHaveLength(1);

    // Komplettes Löschen des Registers bei vorhandenem Anker → fail-closed
    await store.delete(RRA.REGISTER_SCHLUESSEL);
    const fehlt = await RRA.registerLesen(store, { zustandVerz: verz, pfeffer: PFEFFER });
    expect(fehlt.ok).toBe(false);
    expect(fehlt.grund).toMatch(/Register fehlt/);
  });

  it("Hash-Abweichung, fehlender Anker, beschädigter Anker und falscher Pfeffer → fail-closed", async () => {
    const verz = await neuesVerz("rr-tamper");
    const ankerPfad = path.join(verz, "eigener-anker.json");
    const store = speicherAttrappe();
    const { r1 } = registerMitZweiFassungen();

    // Nicht-leeres Register ohne Ankerdatei bei konfiguriertem Pfad → fail-closed
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, r1);
    const ohneAnker = await RRA.registerLesen(store, { ankerPfad, pfeffer: PFEFFER });
    expect(ohneAnker.ok).toBe(false);
    expect(ohneAnker.grund).toMatch(/Anker fehlt/);

    // Anker anlegen
    await RR.registerAnkerSchreiben(r1, { ankerPfad, pfeffer: PFEFFER });
    expect((await RRA.registerLesen(store, { ankerPfad, pfeffer: PFEFFER })).ok).toBe(true);

    // Neu berechnete Hashkette mit anderer Begründung (in sich stimmig, aber weicht vom Anker ab)
    const abweichend = RR.aenderungAnwenden(
      RR.registerLeer(),
      RR.antragPruefen(
        { name: "uebergaben", status: "bestaetigt", monate: null, begruendung: "Komplett andere Begründung für die Regeländerung.", rechtsgrundlage: RECHT, gueltigAb: AB1 },
        { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: HEUTE },
      ).antrag,
      RR.auswirkungsvorschau(
        raeume(),
        RR.antragPruefen(
          { name: "uebergaben", status: "bestaetigt", monate: null, begruendung: "Komplett andere Begründung für die Regeländerung.", rechtsgrundlage: RECHT, gueltigAb: AB1 },
          { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: HEUTE },
        ).antrag,
        { regeln: L.LOESCHREGELN, heute: HEUTE },
      ),
      { regeln: L.LOESCHREGELN, heute: HEUTE, durch: "betreiber-ab12" },
    ).register;
    expect(RR.registerPruefen(abweichend)).toEqual({ ok: true });
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, abweichend);
    const abwRes = await RRA.registerLesen(store, { ankerPfad, pfeffer: PFEFFER });
    expect(abwRes.ok).toBe(false);
    expect(abwRes.grund).toMatch(/Hash-Abweichung/);

    // Falscher Pfeffer → Siegelprüfung schlägt fehl
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, r1);
    const falscherPfeffer = await RRA.registerLesen(store, { ankerPfad, pfeffer: "anderer-pfeffer-000000000000" });
    expect(falscherPfeffer.ok).toBe(false);
    expect(falscherPfeffer.grund).toMatch(/Siegel/);

    // Manipulierte Ankerdatei (inkonsistenter kopfHash / kaputtes JSON)
    const roh = JSON.parse(await readFile(ankerPfad, "utf8"));
    await writeFile(ankerPfad, JSON.stringify({ ...roh, kopfHash: "f".repeat(64) }));
    expect((await RRA.registerLesen(store, { ankerPfad, pfeffer: PFEFFER })).ok).toBe(false);
    await writeFile(ankerPfad, "{kaputt");
    expect((await RRA.registerLesen(store, { ankerPfad, pfeffer: PFEFFER })).ok).toBe(false);
    await expect(RR.registerAnkerSchreiben(r1, { ankerPfad, pfeffer: PFEFFER })).rejects.toThrow();
  });

  it("CENTRIC_ZUSTAND wird genutzt und Überlappung mit CENTRIC_DATEN wird fail-closed abgewiesen", async () => {
    const daten = await neuesVerz("daten");
    const zustand = await neuesVerz("zustand");
    process.env.CENTRIC_DATEN = daten;
    process.env.CENTRIC_ZUSTAND = zustand;
    const { r1 } = registerMitZweiFassungen();
    const store = speicherAttrappe();

    await RRA.registerSchreiben(store, r1, { mitAnker: true });
    expect(await RR.registerAnkerPfad()).toBe(path.join(zustand, RR.REGISTER_ANKER_DATEI));
    const okRes = await RRA.registerLesen(store, { mitAnker: true });
    expect(okRes.ok).toBe(true);
    expect(okRes.verankert).toBe(true);

    // Überlappung CENTRIC_ZUSTAND innerhalb CENTRIC_DATEN → fail-closed
    process.env.CENTRIC_ZUSTAND = path.join(daten, "zustand");
    await expect(RR.registerAnkerPfad()).rejects.toThrow(/liegt in der Ablage/);
    expect((await RRA.registerLesen(store, { mitAnker: true })).ok).toBe(false);
  });

  it("W45: Anker wird erst nach store.setJSON fortgeschrieben; Fehler rollen den Store zurück", async () => {
    const verz = await neuesVerz("rr-order");
    const ankerPfad = path.join(verz, "anker.json");
    const store = speicherAttrappe();
    const { r1, r2 } = registerMitZweiFassungen();

    // 1) store.setJSON scheitert → Anker wird nicht vorab angelegt
    const kaputtStore = {
      get: async (k) => store.get(k),
      setJSON: async () => { throw new Error("Store-Schreibfehler"); },
      delete: async (k) => store.delete(k),
    };
    await expect(RRA.registerSchreiben(kaputtStore, r1, { ankerPfad, pfeffer: PFEFFER })).rejects.toThrow("Store-Schreibfehler");
    expect(await RR.registerAnkerLesen({ ankerPfad, pfeffer: PFEFFER })).toBeNull();

    // 2) Reguläres Erstschreiben
    await RRA.registerSchreiben(store, r1, { ankerPfad, pfeffer: PFEFFER });
    expect((await RRA.registerLesen(store, { ankerPfad, pfeffer: PFEFFER })).ok).toBe(true);

    // 3) Anker-Schreiben scheitert → Store wird auf r1 zurückgesetzt, RegelregisterAnkerFehler wird geworfen
    await expect(RRA.registerSchreiben(store, r2, { ankerPfad: verz, pfeffer: PFEFFER })).rejects.toThrow(RR.RegelregisterAnkerFehler);
    expect((await store.get(RRA.REGISTER_SCHLUESSEL)).historie).toHaveLength(1);
  });
});

describe("W22-M1: wirksameRegeln() dunkles Opt-In (W215 G4)", () => {
  it("Vorgabe false liefert exakt die heutige Tafel — auch bei manipuliertem oder unverankertem Register", () => {
    const { r1 } = registerMitZweiFassungen();
    expect(RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1)).toBe(L.LOESCHREGELN);
    expect(RR.wirksameRegeln(L.LOESCHREGELN, { kaputt: true }, AB1)).toBe(L.LOESCHREGELN);
    expect(L.loeschtRegel(RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1), "uebergaben", AB1)).toBe(false);
  });

  it("Opt-In true: nur gültig verankerte, geprüfte Einträge ab gueltigAb wirken; Rest fail-closed", () => {
    const { r1, r2 } = registerMitZweiFassungen();
    const anker1 = RR.registerAnkerErzeugen(r1, { pfeffer: PFEFFER });
    const anker2 = RR.registerAnkerErzeugen(r2, { alt: anker1, pfeffer: PFEFFER });

    // Leeres Register ohne Anker bleibt die Tafel
    expect(RR.wirksameRegeln(L.LOESCHREGELN, RR.registerLeer(), AB1, { wirksam: true, anker: null, pfeffer: PFEFFER })).toBe(L.LOESCHREGELN);
    // Leeres Register gegen nicht-leeren Anker → Rücksprung erkannt!
    expect(() => RR.wirksameRegeln(L.LOESCHREGELN, RR.registerLeer(), AB1, { wirksam: true, anker: anker1, pfeffer: PFEFFER })).toThrow(/Kürzung|Rücksprung/);
    // Nicht-leeres Register ohne Anker → fail-closed!
    expect(() => RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1, { wirksam: true, anker: null, pfeffer: PFEFFER })).toThrow(/nicht verankert/);
    // Manipuliertes Register trotz Anker → fail-closed!
    const manip = JSON.parse(JSON.stringify(r1));
    manip.regeln.uebergaben.versionen[0].begruendung = "Manipulierter Text nach dem Anker-Schreiben.";
    expect(() => RR.wirksameRegeln(L.LOESCHREGELN, manip, AB1, { wirksam: true, anker: anker1, pfeffer: PFEFFER })).toThrow(/nicht unversehrt/);
    // Zurückgerollter Stand (r1 gegen anker2) → fail-closed!
    expect(() => RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1, { wirksam: true, anker: anker2, pfeffer: PFEFFER })).toThrow(/Kürzung|Rücksprung/);
    // Falscher Pfeffer → fail-closed!
    expect(() => RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1, { wirksam: true, anker: anker1, pfeffer: "falsch" })).toThrow(/Siegel/);

    // Vor gueltigAb: noch nicht wirksam, Tafel unverändert
    const vorher = RR.wirksameRegeln(L.LOESCHREGELN, r1, "2027-01-14", { wirksam: true, anker: anker1, pfeffer: PFEFFER });
    expect(vorher).toBe(L.LOESCHREGELN);

    // Ohne LOESCHWIRKUNG_FREIGEGEBEN wird eine vorläufige Regel nicht löschend hochgestuft (fail-closed)
    const ohneLoesch = RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1, { wirksam: true, anker: anker1, pfeffer: PFEFFER });
    expect(L.loeschtRegel(ohneLoesch, "uebergaben", AB1)).toBe(false);

    // Ab gueltigAb mit gültigem Anker und Löschfreigabe: uebergaben wird wirksam, Originaltafel bleibt unverändert
    const aktiv = RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1, { wirksam: true, loeschwirkung: true, anker: anker1, pfeffer: PFEFFER });
    expect(aktiv).not.toBe(L.LOESCHREGELN);
    expect(Object.isFrozen(aktiv)).toBe(true);
    expect(L.loeschtRegel(aktiv, "uebergaben", AB1)).toBe(true);
    expect(L.loeschtRegel(L.LOESCHREGELN, "uebergaben", AB1)).toBe(false);

    // Version 2 (Rückstufung auf vorlaeufig) ab AB2 → wirkt sicher zurück
    const rueck = RR.wirksameRegeln(L.LOESCHREGELN, r2, AB2, { wirksam: true, anker: anker2, pfeffer: PFEFFER });
    expect(L.loeschtRegel(rueck, "uebergaben", AB2)).toBe(false);

    // Auch einfache Statusregeln (stammdaten mit Regelfrist, gruende Rückstufung)
    const aFrist = RR.antragPruefen(
      { name: "stammdaten", status: "bestaetigt", monate: 120, begruendung: GRUND1, rechtsgrundlage: RECHT, gueltigAb: AB1 },
      { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: HEUTE },
    ).antrag;
    const vFrist = RR.auswirkungsvorschau(raeume(), aFrist, { regeln: L.LOESCHREGELN, heute: HEUTE });
    const regFrist = RR.aenderungAnwenden(RR.registerLeer(), aFrist, vFrist, { regeln: L.LOESCHREGELN, heute: HEUTE, durch: "betreiber-ab12" }).register;
    const ankerFrist = RR.registerAnkerErzeugen(regFrist, { pfeffer: PFEFFER });
    const effFrist = RR.wirksameRegeln(L.LOESCHREGELN, regFrist, AB1, { wirksam: true, anker: ankerFrist, pfeffer: PFEFFER });
    expect(effFrist.stammdaten.regelfristMonate).toBe(120);
    expect(L.loeschtRegel(effFrist, "stammdaten", AB1)).toBe(true);
  });
});

describe("W22-M1: Vertragsstatus-Ablage externer Hash-Anker (W215 G4)", () => {
  it("2 Übergänge schreiben, Stand mit 1 zurückspielen → fail-closed; keine Klartext-Kennungen im Anker", async () => {
    const verz = await neuesVerz("vt-anker");
    const store = speicherAttrappe();
    const v1 = VS.vertragAnlegen({ raum: "raum-geheim-1", mandantId: "betrieb-geheim-1", heute: HEUTE, durch: "betreiber-ab12" }).vertrag;
    const v2 = VS.statusWechseln(v1, { nach: "aktiv", am: TAG2, heute: TAG2, durch: "betreiber-ab12", vertragsbeginn: "2027-01-01" }).vertrag;
    const vAndere = VS.vertragAnlegen({ raum: "raum-anderer-2", mandantId: "betrieb-2", heute: HEUTE, durch: "betreiber-ab12" }).vertrag;

    await VA.vertragSchreiben(store, v1, { zustandVerz: verz, pfeffer: PFEFFER });
    await Promise.all([
      VA.vertragSchreiben(store, v2, { zustandVerz: verz, pfeffer: PFEFFER }),
      VA.vertragSchreiben(store, vAndere, { zustandVerz: verz, pfeffer: PFEFFER }),
    ]);

    // Kein Klartext von Raum oder Betrieb in der Ankerdatei
    const ankerRoh = await readFile(path.join(verz, VA.VERTRAG_ANKER_DATEI), "utf8");
    expect(ankerRoh).not.toContain("raum-geheim-1");
    expect(ankerRoh).not.toContain("betrieb-geheim-1");
    expect(ankerRoh).not.toContain("raum-anderer-2");

    // Aktueller Stand gültig
    const okLesen = await VA.vertragLesen(store, "raum-geheim-1", "betrieb-geheim-1", { zustandVerz: verz, pfeffer: PFEFFER });
    expect(okLesen.ok).toBe(true);
    expect(okLesen.verankert).toBe(true);
    expect(await VA.vertraegeAuflisten(store, { zustandVerz: verz, pfeffer: PFEFFER })).toEqual({
      vertraege: [
        { raum: "raum-anderer-2", mandantId: "betrieb-2", status: "testbetrieb" },
        { raum: "raum-geheim-1", mandantId: "betrieb-geheim-1", status: "aktiv" },
      ],
      unlesbar: 0,
    });

    // Rücksprung auf 1 Übergang → fail-closed beim Lesen, Schreiben und Auflisten
    await store.setJSON(VA.vertragSchluessel("raum-geheim-1", "betrieb-geheim-1"), v1);
    const rb = await VA.vertragLesen(store, "raum-geheim-1", "betrieb-geheim-1", { zustandVerz: verz, pfeffer: PFEFFER });
    expect(rb.ok).toBe(false);
    expect(rb.grund).toMatch(/Kürzung|Rücksprung/);
    await expect(VA.vertragSchreiben(store, v1, { zustandVerz: verz, pfeffer: PFEFFER })).rejects.toThrow(/Kürzung|Rücksprung/);
    const listeRb = await VA.vertraegeAuflisten(store, { zustandVerz: verz, pfeffer: PFEFFER });
    expect(listeRb.unlesbar).toBe(1);
    expect(listeRb.vertraege).toHaveLength(1);

    // Komplett gelöschter Vertrag bei vorhandenem Anker → fail-closed
    await store.delete(VA.vertragSchluessel("raum-geheim-1", "betrieb-geheim-1"));
    const fehlt = await VA.vertragLesen(store, "raum-geheim-1", "betrieb-geheim-1", { zustandVerz: verz, pfeffer: PFEFFER });
    expect(fehlt.ok).toBe(false);
    expect(fehlt.grund).toMatch(/Vertrag fehlt/);

    // Falscher Pfeffer → fail-closed
    await store.setJSON(VA.vertragSchluessel("raum-geheim-1", "betrieb-geheim-1"), v2);
    const falscherPfeffer = await VA.vertragLesen(store, "raum-geheim-1", "betrieb-geheim-1", { zustandVerz: verz, pfeffer: "falsch" });
    expect(falscherPfeffer.ok).toBe(false);
    expect(falscherPfeffer.grund).toMatch(/Siegel/);

    // Unveränderte Abwärtskompatibilität ohne Anker-Option
    const altLesen = await VA.vertragLesen(store, "raum-geheim-1", "betrieb-geheim-1");
    expect(altLesen).toEqual({ ok: true, vertrag: v2 });

    // Neu berechnete Hashkette (anderer ref) → Hash-Abweichung
    const abw = VS.vertragAnlegen({ raum: "raum-geheim-1", mandantId: "betrieb-geheim-1", heute: HEUTE, durch: "betreiber-ab12", kaufmaennischeRef: "ANDERS" }).vertrag;
    const abw2 = VS.statusWechseln(abw, { nach: "aktiv", am: TAG2, heute: TAG2, durch: "betreiber-ab12", vertragsbeginn: "2027-01-01" }).vertrag;
    expect(VS.vertragPruefen(abw2)).toEqual({ ok: true });
    await store.setJSON(VA.vertragSchluessel("raum-geheim-1", "betrieb-geheim-1"), abw2);
    const abwRes = await VA.vertragLesen(store, "raum-geheim-1", "betrieb-geheim-1", { zustandVerz: verz, pfeffer: PFEFFER });
    expect(abwRes.ok).toBe(false);
    expect(abwRes.grund).toMatch(/Hash-Abweichung/);
  });
});

describe("P0-Sperren 09/10: Dynamische Auswertung gegen betreiber-freigaben.mjs", () => {
  it("trennt REGELREGISTER_WIRKSAM (10) und LOESCHWIRKUNG_FREIGEGEBEN (09) dynamisch und respektiert Not-Aus", async () => {
    const { demoLoeschungFreigegeben } = await import("../server/lib/demo-registrierung.mjs");
    const keys = [
      "CENTRIC_LOESCHWIRKUNG_FREIGABE",
      "CENTRIC_REGELREGISTER_WIRKSAM",
      "CENTRIC_BETREIBER_FREIGABEN_NOTAUS",
    ];
    const alt = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    for (const k of keys) delete process.env[k];
    try {
      const { r1 } = registerMitZweiFassungen("uebergaben");
      const anker1 = RR.registerAnkerErzeugen(r1, { pfeffer: PFEFFER });
      const aRunter = RR.antragPruefen(
        { name: "gruende", status: "vorlaeufig", monate: null, begruendung: GRUND2, rechtsgrundlage: null, gueltigAb: AB1 },
        { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: HEUTE },
      ).antrag;
      const vRunter = RR.auswirkungsvorschau(raeume(), aRunter, { regeln: L.LOESCHREGELN, heute: HEUTE });
      const regRunter = RR.aenderungAnwenden(RR.registerLeer(), aRunter, vRunter, { regeln: L.LOESCHREGELN, heute: HEUTE, durch: "betreiber-ab12" }).register;
      const ankerRunter = RR.registerAnkerErzeugen(regRunter, { pfeffer: PFEFFER });

      // Default: fail-closed false
      expect(RR.loeschwirkungFreigegeben()).toBe(false);
      expect(RR.regelregisterWirksam()).toBe(false);
      expect(demoLoeschungFreigegeben()).toBe(false);
      expect(RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1, { anker: anker1, pfeffer: PFEFFER })).toBe(L.LOESCHREGELN);

      // Nur REGELREGISTER_WIRKSAM=true: Schutz (Rückstufung) wirkt, löschende Hochstufung bleibt gesperrt
      process.env.CENTRIC_REGELREGISTER_WIRKSAM = "true";
      expect(RR.regelregisterWirksam()).toBe(true);
      expect(RR.loeschwirkungFreigegeben()).toBe(false);
      const ohneLoesch = RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1, { anker: anker1, pfeffer: PFEFFER });
      expect(L.loeschtRegel(ohneLoesch, "uebergaben", AB1)).toBe(false);
      const geschuetzt = RR.wirksameRegeln(L.LOESCHREGELN, regRunter, AB1, { anker: ankerRunter, pfeffer: PFEFFER });
      expect(L.loeschtRegel(geschuetzt, "gruende", AB1)).toBe(false);
      expect(() => RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1, { anker: null, pfeffer: PFEFFER }))
        .toThrow(RR.RegelregisterAnkerFehler);

      // Beide aktiv: Hochstufung auf gefrorener Kopie
      process.env.CENTRIC_LOESCHWIRKUNG_FREIGABE = "true";
      expect(RR.loeschwirkungFreigegeben()).toBe(true);
      expect(demoLoeschungFreigegeben()).toBe(true);
      const mitLoesch = RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1, { anker: anker1, pfeffer: PFEFFER });
      expect(Object.isFrozen(mitLoesch)).toBe(true);
      expect(L.loeschtRegel(mitLoesch, "uebergaben", AB1)).toBe(true);
      expect(L.loeschtRegel(L.LOESCHREGELN, "uebergaben", AB1)).toBe(false);

      // Not-Aus übersteuert sofort beide Tore
      process.env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS = "true";
      expect(RR.loeschwirkungFreigegeben()).toBe(false);
      expect(RR.regelregisterWirksam()).toBe(false);
      expect(demoLoeschungFreigegeben()).toBe(false);
      expect(RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1, { anker: anker1, pfeffer: PFEFFER })).toBe(L.LOESCHREGELN);
      expect(RR.regelregisterFreigabeStatus()).toMatchObject({
        loeschwirkungFreigegeben: false,
        regelregisterWirksam: false,
        notAusLoeschwirkung: true,
        notAusRegelregister: true,
      });
    } finally {
      for (const k of keys) {
        if (alt[k] === undefined) delete process.env[k];
        else process.env[k] = alt[k];
      }
    }
  });
});
