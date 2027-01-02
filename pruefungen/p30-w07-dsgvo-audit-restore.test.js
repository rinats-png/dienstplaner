/* ==========================================================================
   P30-W07 — DSGVO-Vorschau, 30T/60T-Fristen (B-20), Hashketten (73) & Restore-Integrität (84)

   Prüft fail-closed Verhalten und Randfälle (Schaltjahr, Monatsende, ungültige
   Datumszeichenketten gegen NIE-Sperren, Manipulation/Lücken/Reihenfolge/Truncation
   in Audit-Hashketten, Checksum-/Manifest-Korruptionsabwehr ohne Partial-Restore).
   Ausschließlich synthetische Daten in temporären Verzeichnissen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const PFEFFER = ["pfeffer", "p30", "w07", "synthetisch", "0123456789abcdef"].join("-");
const JETZT_ISO = "2026-12-25T12:00:00.000Z";
const JETZT_MS = Date.parse(JETZT_ISO);
const TAG_MS = 86_400_000;
const NULL64 = "0".repeat(64);
const sha = (s) => createHash("sha256").update(s).digest("hex");

let datenVerz, zustandVerz, store;
let AUFBEW, DS, LR, RR, VF, VS, VA, VAN, VAA, LB, PV, SB, SIC, AS, EZ, EINW;
const gespeicherteEnv = {};
const ENV_KEYS = ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_DATENSCHUTZLAUF", "CENTRIC_LOESCHBUCH"];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT_ISO));

  datenVerz = await mkdtemp(path.join(tmpdir(), "centric-p30-w07-d-"));
  zustandVerz = await mkdtemp(path.join(tmpdir(), "centric-p30-w07-z-"));
  process.env.CENTRIC_DATEN = datenVerz;
  process.env.CENTRIC_ZUSTAND = zustandVerz;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });

  AUFBEW = await import("../server/lib/aufbewahrung.mjs");
  DS = await import("../server/lib/datenschutzlauf.mjs");
  LR = await import("../server/lib/loeschregeln.mjs");
  RR = await import("../server/lib/regelregister.mjs");
  VF = await import("../server/lib/vertragsfristen.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  VA = await import("../server/lib/vertragsstatus-ablage.mjs");
  VAN = await import("../server/lib/vertragsannahme.mjs");
  VAA = await import("../server/lib/vertragsannahme-anker.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");
  PV = await import("../server/lib/preisverwaltung.mjs");
  SB = await import("../server/lib/selbstbuchung.mjs");
  SIC = await import("../server/lib/sicherungen.mjs");
  AS = await import("../werkzeug/ablage-sicherung.mjs");
  EZ = await import("../server/funktionen/einrichtungszugriff.mjs");
  EINW = await import("../server/lib/einwilligung.mjs");
});

beforeEach(() => {
  for (const k of ENV_KEYS) gespeicherteEnv[k] = process.env[k];
  process.env.CENTRIC_DATEN = datenVerz;
  process.env.CENTRIC_ZUSTAND = zustandVerz;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_DATENSCHUTZLAUF;
  delete process.env.CENTRIC_LOESCHBUCH;
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (gespeicherteEnv[k] === undefined) delete process.env[k];
    else process.env[k] = gespeicherteEnv[k];
  }
});

afterAll(async () => {
  vi.useRealTimers();
  await rm(datenVerz, { recursive: true, force: true });
  await rm(zustandVerz, { recursive: true, force: true });
});

function manifestNeuSignieren(pfad, manifest) {
  const text = JSON.stringify(manifest, null, 2) + "\n";
  const digest = sha(text);
  return Promise.all([
    writeFile(path.join(pfad, "MANIFEST.json"), text),
    writeFile(path.join(pfad, "MANIFEST.sha256"), `${digest}\n`),
    writeFile(path.join(pfad, "FERTIG"), `FERTIG ${digest}\n`),
  ]);
}

function registerZweiEintraege() {
  const heute = "2026-12-25";
  const recht = { quelle: "Synthetische Pruefung", fundstelle: "Vermerk 07", fassung: "1", geprueftAm: heute };
  const a1 = RR.antragPruefen(
    { name: "uebergaben", status: "bestaetigt", monate: null, begruendung: "Synthetische Begruendung eins fuer Hashkette.", rechtsgrundlage: recht, gueltigAb: "2027-02-01" },
    { register: RR.registerLeer(), regeln: LR.LOESCHREGELN, heute },
  ).antrag;
  const v1 = RR.auswirkungsvorschau([], a1, { regeln: LR.LOESCHREGELN, heute });
  const r1 = RR.aenderungAnwenden(RR.registerLeer(), a1, v1, { regeln: LR.LOESCHREGELN, heute, durch: "betreiber-w07" }).register;

  const a2 = RR.antragPruefen(
    { name: "uebergaben", status: "vorlaeufig", monate: null, begruendung: "Synthetische Begruendung zwei fuer Hashkette.", rechtsgrundlage: null, gueltigAb: "2027-03-01" },
    { register: r1, regeln: LR.LOESCHREGELN, heute },
  ).antrag;
  const v2 = RR.auswirkungsvorschau([], a2, { regeln: LR.LOESCHREGELN, heute });
  const r2 = RR.aenderungAnwenden(r1, a2, v2, { regeln: LR.LOESCHREGELN, heute, durch: "betreiber-w07" }).register;
  return { r1, r2 };
}

function annahmeZweiEintraege() {
  const unterlagen = { fassung: "2026-12", dokumente: [{ id: "agb", sha256: "a".repeat(64) }, { id: "avv", sha256: "b".repeat(64) }] };
  VAN.unterlagenFuerPruefungen(unterlagen);
  try {
    const k1 = VAN.annehmen([], { person: "p-leitung", am: "2026-12-01T10:00:00.000Z", ...unterlagen, vertretungsberechtigt: true });
    expect(k1.ok).toBe(true);
    const v0 = VS.vertragAnlegen({ raum: "r-w07", mandantId: "m-w07", heute: "2026-12-01", durch: "betreiber-w07" }).vertrag;
    const v1 = VS.statusWechseln(v0, { nach: "aktiv", am: "2026-12-02", heute: "2026-12-02", durch: "betreiber-w07", vertragsbeginn: "2026-12-01" }).vertrag;
    const k2 = VAN.kuendigen(k1.kette, { person: "p-leitung", am: "2026-12-10T10:00:00.000Z", heute: "2026-12-10", vertrag: v1, vertretungsberechtigt: true });
    expect(k2.ok).toBe(true);
    return { k1: k1.kette, k2: k2.kette };
  } finally {
    VAN.unterlagenFuerPruefungen(null);
  }
}

describe("P30-W07 — IDs 70/72: Datenschutzlauf, LOESCHWIRKUNG_FREIGEGEBEN & Aufbewahrung", () => {
  it("LOESCHWIRKUNG_FREIGEGEBEN bleibt strikt false; Vorschau & Einrichtungsaufbewahrung löschen nichts", async () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(VS.LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(EINW.FREIGEGEBENER_STAND).toBeNull();
    expect(DS.modusAusUmgebung(undefined)).toBe("vorschau");
    expect(DS.modusAusUmgebung("kaputt")).toBe("vorschau");
    expect(DS.modusAusUmgebung("aus")).toBe("aus");

    const raum = "r-p30-w07-ds";
    await store.setJSON(`kern:${raum}`, {
      version: 9,
      mandanten: [
        {
          id: "m-gueltig",
          personen: [{ id: "p1", vorname: "Alex", nachname: "Synthetisch", austritt: "2020-01-01" }],
          abwesenheiten: [{ id: "a1", personId: "p1", von: "2020-01-01", bis: "2020-01-02", notiz: "alt" }],
          aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
        },
        {
          id: "m-ungueltig",
          personen: [{ id: "p2", vorname: "Bea", nachname: "Synthetisch", austritt: "2020-01-01" }],
          aufbewahrung: { plandatenMonate: 601, stammdatenMonate: 6, gruendeMonate: 3 },
        },
      ],
    });
    await store.setJSON(`feeddaten:${raum}:1`, { alt: true });

    const aus = await DS.datenschutzLauf(store, { jetzt: new Date(JETZT_ISO), modus: "aus", spur: false });
    expect(aus.uebersprungen).toBe(true);

    const vor = await DS.datenschutzLauf(store, { jetzt: new Date(JETZT_ISO), modus: "vorschau", spur: false });
    expect(vor.modus).toBe("vorschau");
    expect(vor.geaendert).toEqual([]);
    expect(vor.faellig.some((x) => x.raum === raum && x.betrieb === "m-gueltig")).toBe(true);
    expect(vor.fehler.some((x) => x.raum === raum && x.betrieb === "m-ungueltig")).toBe(true);
    expect(vor.feeddatenFaellig).toBeGreaterThanOrEqual(1);
    expect(vor.feeddatenGeloescht).toBe(0);
    expect(await store.get(`feeddaten:${raum}:1`, { type: "json" })).toEqual({ alt: true });
    expect((await store.get(`kern:${raum}`, { type: "json" })).mandanten[0].personen[0].anonym).not.toBe(true);

    const idAlt = "ez-abcdef0123456745";
    await store.setJSON(`einrichtungszugriff:${idAlt}`, {
      id: idAlt,
      status: "uebernommen",
      zugriffAktiv: false,
      beendetAm: new Date(JETZT_MS - 45 * TAG_MS).toISOString(),
      personal: [{ vorname: "Synthetisch" }],
    });
    await store.setJSON("einrichtungszugriff:index", [idAlt]);
    const ez = await EZ.einrichtungsAufbewahrungPruefen(store, { ms: JETZT_MS, fristTage: 30 });
    expect(ez).toMatchObject({ modus: "vorschau", loeschwirkungFreigegeben: false, fristTage: 30, geloescht: 0, kandidaten: [idAlt] });
    expect((await store.get(`einrichtungszugriff:${idAlt}`, { type: "json" })).personal).toHaveLength(1);
  });

  it("aufbewahrung & datenschutzLauf: Schaltjahr, Monatsende, PLANDATEN_MINDEST & fail-closed gegen Nicht-Daten / NIE-Bypass", () => {
    expect(AUFBEW.minusMonate("2024-03-31", 1)).toBe("2024-02-29");
    expect(AUFBEW.minusMonate("2025-03-31", 1)).toBe("2025-02-28");
    expect(AUFBEW.minusMonate("2100-03-31", 1)).toBe("2100-02-28");
    expect(AUFBEW.minusMonate("2024-02-29", 12)).toBe("2023-02-28");
    expect(AUFBEW.minusMonate("2024-02-29", 48)).toBe("2020-02-29");
    expect(AUFBEW.minusMonate("2000-02-29", 12)).toBe("1999-02-28");
    expect(() => AUFBEW.minusMonate("2026-08-14", Infinity)).toThrow(RangeError);

    expect(AUFBEW.aufbewahrungFehler({ plandatenMonate: Infinity })).not.toBeNull();
    expect(AUFBEW.aufbewahrungFehler({ plandatenMonate: -1 })).not.toBeNull();
    expect(AUFBEW.aufbewahrungFehler({ plandatenMonate: 1.5 })).not.toBeNull();
    expect(AUFBEW.aufbewahrungFehler({ plandatenMonate: 601 })).not.toBeNull();
    expect(AUFBEW.aufbewahrungFehler({ zuletztGeraeumt: "2025-02-29" })).not.toBeNull();
    expect(AUFBEW.aufbewahrungFehler({ zuletztGeraeumt: "2024-02-29" })).toBeNull();

    // Harte Untergrenze PLANDATEN_MINDEST = 24
    expect(AUFBEW.stichtage({ aufbewahrung: { plandatenMonate: 1 } }, "2026-08-14").plan).toBe("2024-08-14");

    // Ungültige Kalendertage / Leerzeichen dürfen NIE unter NIE = "0000-01-01" fallen oder gelöscht werden
    expect(AUFBEW.tagVon("p1|2024-02-29")).toBe("2024-02-29");
    expect(AUFBEW.tagVon("p1|2025-02-29")).toBeNull();
    expect(AUFBEW.tagVon("p1|2024-02-30")).toBeNull();

    const m = {
      id: "m-rand",
      personen: [
        { id: "p-ws", vorname: "W", nachname: "S", austritt: "   " },
        { id: "p-bad", vorname: "B", nachname: "D", austritt: "2025-02-29" },
        { id: "p-ok", vorname: "O", nachname: "K", austritt: "2024-02-29" },
      ],
      abweichungen: {
        "p-ok|2024-02-29": "F",
        "p-ok|2025-02-29": "F",
        "p-ok|2024-02-30": "F",
      },
      aenderungen: [
        { id: "c-ws", datum: "   " },
        { id: "c-dash", datum: "-unbekannt" },
        { id: "c-bad", datum: "2025-02-29" },
      ],
      abwesenheiten: [
        { id: "ab-ws", bis: "   ", notiz: "behalten" },
        { id: "ab-bad", bis: "2024-02-30", notiz: "behalten" },
      ],
      anfragen: [
        { id: "an-ws", typ: "abwesenheit", bis: "   ", text: "behalten" },
        { id: "an-bad", typ: "abwesenheit", bis: "2025-02-29", text: "behalten" },
      ],
      aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    };

    const vollGesperrt = new Set(["plan", "stamm", "grund", "standort", "planerRueckgaengig"]);
    const vGesperrt = AUFBEW.vorschau(m, "2026-12-25", { gesperrt: vollGesperrt });
    expect(vGesperrt.gesamt).toBe(0);
    expect(vGesperrt.personen).toEqual([]);
    expect(vGesperrt.aenderungen).toBe(0);
    expect(vGesperrt.gruende).toBe(0);

    const vNormal = AUFBEW.vorschau(m, "2026-12-25");
    expect(vNormal.personen.map((p) => p.id)).toEqual(["p-ok"]);
    expect(vNormal.plandaten.abweichungen).toBe(1);
    expect(vNormal.aenderungen).toBe(0);
    expect(vNormal.gruende).toBe(0);

    const { mandant: geraeumt } = AUFBEW.raeumen(m, "2026-12-25");
    expect(geraeumt.aenderungen.map((c) => c.id)).toEqual(["c-ws", "c-dash", "c-bad"]);
    expect(geraeumt.abwesenheiten.every((a) => a.notiz === "behalten")).toBe(true);
    expect(geraeumt.anfragen.every((a) => a.text === "behalten")).toBe(true);
    expect(Object.keys(geraeumt.abweichungen).sort()).toEqual(["p-ok|2024-02-30", "p-ok|2025-02-29"]);

    // sicherungsPlan: ungültige Kalenderdaten (z. B. 2025-02-29) landen in ohneAlter statt durch V8-Rollover gelöscht zu werden
    const sp = DS.sicherungsPlan([
      { key: "sicherung:r1:bad-meta", marke: "2025-02-29-10-00-00-0001", meta: { zeit: "2025-02-29T10:00:00Z", automatisch: "ja", vorlauf: "datenschutzlauf" } },
      { key: "sicherung:r1:bad-marke", marke: "2024-02-30-10-00-00-0002", meta: {} },
      { key: "sicherung:r1:vorlauf-alt", marke: "2026-12-01-10-00-00-0003", meta: { zeit: "2026-12-01T10:00:00Z", automatisch: "ja", durch: SIC.VORLAUF_DURCH, vorlauf: "datenschutzlauf" } },
      { key: "sicherung:r1:vorlauf-grenze", marke: "2026-12-18-12-00-00-0004", meta: { zeit: "2026-12-18T12:00:00Z", automatisch: "ja", durch: SIC.VORLAUF_DURCH, vorlauf: "datenschutzlauf" } },
    ], new Date(JETZT_ISO));
    expect(sp.ohneAlter.sort()).toEqual(["sicherung:r1:bad-marke", "sicherung:r1:bad-meta"]);
    expect(sp.weg).toEqual(["sicherung:r1:vorlauf-alt"]);
  });
});

describe("P30-W07 — B-20: 30T Lese-/Exportzugriff + 60T Löschfrist & Schaltjahr-Randfälle", () => {
  it("exakte Tagesgrenzen 0 / 29 / 30 / 31 / 59 / 60 (Tag 30 einschließlich, BE18/19)", () => {
    const ende = "2026-06-01";
    expect(VF.EXPORT_BIS_TAG).toBe(30);
    expect(VF.vertragsendeFristen(ende, "2026-05-31").lage).toBe("vor_ende");
    expect(VF.vertragsendeFristen(ende, "2026-06-01").lage).toBe("export_vorgesehen");
    expect(VF.vertragsendeFristen(ende, "2026-06-30").lage).toBe("export_vorgesehen"); // Tag 29
    expect(VF.vertragsendeFristen(ende, "2026-07-01").lage).toBe("export_vorgesehen"); // Tag 30 (letzter Exporttag)
    expect(VF.vertragsendeFristen(ende, "2026-07-02").lage).toBe("export_beendet"); // Tag 31
    expect(VF.vertragsendeFristen(ende, "2026-07-30").lage).toBe("export_beendet"); // Tag 59
    expect(VF.vertragsendeFristen(ende, "2026-07-31").lage).toBe("loeschpruefung"); // Tag 60

    const tag55 = VF.vertragsendeFristen(ende, "2026-07-26");
    expect(tag55.tageSeitEnde).toBe(55);
    expect(tag55.termine.filter((t) => t.erreicht).map((t) => t.tag)).toEqual([0, 30]);
    expect(tag55.hinweis).toBe(VF.FRISTEN_HINWEIS);
  });

  it("Schaltjahr, Nicht-Schaltjahr, Jahres- und DST-Übergänge sowie strikte Eingabeprüfung", () => {
    // Schaltjahr 2024: 29.02. + 30T = 30.03., + 60T = 29.04.
    const sj = VF.vertragsendeFristen("2024-02-29", "2024-03-30");
    expect(sj.tageSeitEnde).toBe(30);
    expect(sj.lage).toBe("export_vorgesehen");
    expect(VF.vertragsendeFristen("2024-02-29", "2024-03-31").lage).toBe("export_beendet");
    expect(sj.termine.find((t) => t.tag === 60).datum).toBe("2024-04-29");

    // 31.01. im Schaltjahr vs. Nicht-Schaltjahr
    expect(VF.vertragsendeFristen("2024-01-31", "2024-03-01").tageSeitEnde).toBe(30);
    expect(VF.vertragsendeFristen("2024-01-31", "2024-03-31").tageSeitEnde).toBe(60);
    expect(VF.vertragsendeFristen("2025-01-31", "2025-03-02").tageSeitEnde).toBe(30);
    expect(VF.vertragsendeFristen("2025-01-31", "2025-04-01").tageSeitEnde).toBe(60);

    // Jahreswechsel & DST (März / Oktober)
    expect(VF.vertragsendeFristen("2024-12-15", "2025-01-14").tageSeitEnde).toBe(30);
    expect(VF.vertragsendeFristen("2026-03-20", "2026-04-19").tageSeitEnde).toBe(30);
    expect(VF.vertragsendeFristen("2026-10-15", "2026-11-14").tageSeitEnde).toBe(30);

    // Jahrhundert-Schaltjahre & unzulässige Eingaben
    expect(VF.vertragsendeFristen("2000-02-29", "2000-03-30").tageSeitEnde).toBe(30);
    expect(VF.vertragsendeFristen("2100-02-29", "2100-03-30")).toBeNull();
    expect(VF.vertragsendeFristen("2025-02-29", "2025-03-30")).toBeNull();
    expect(VF.vertragsendeFristen("2024-02-29T00:00:00Z", "2024-03-30")).toBeNull();
    expect(VF.vertragsendeFristen("2024-02-29", " 2024-03-30")).toBeNull();
  });
});

describe("P30-W07 — ID 73: Audit-Hashketten (Manipulation, Lücken, Reihenfolge, Truncation)", () => {
  it("loeschbuch: erkennt Manipulation, Lücke, Reihenfolge, Truncation, falschen Pfeffer & widersprüchliche Vereinigung", () => {
    const b = LB.loeschbuchNeu();
    expect(LB.eintragAnhaengen(b, { art: "person", raum: "r1", mandantId: "m1", personId: "p1" }, "2026-12-01", PFEFFER)).toBe(true);
    expect(LB.eintragAnhaengen(b, { art: "person", raum: "r1", mandantId: "m1", personId: "p2" }, "2026-12-02", PFEFFER)).toBe(true);
    const voll = { ...structuredClone(b), siegel: LB.loeschbuchSiegel(b, PFEFFER) };
    expect(() => LB.loeschbuchPruefen(voll, PFEFFER)).not.toThrow();

    // Manipulation
    const manip = structuredClone(voll);
    manip.eintraege[0].am = "2026-11-30";
    expect(() => LB.loeschbuchPruefen(manip, PFEFFER)).toThrow(LB.LoeschbuchFehler);

    // Lücke in n
    const luecke = structuredClone(voll);
    luecke.eintraege[1].n = 3;
    luecke.siegel = LB.loeschbuchSiegel(luecke, PFEFFER);
    expect(() => LB.loeschbuchPruefen(luecke, PFEFFER)).toThrow(LB.LoeschbuchFehler);

    // Vertauschte Reihenfolge
    const reihenfolge = structuredClone(voll);
    reihenfolge.eintraege = [reihenfolge.eintraege[1], reihenfolge.eintraege[0]];
    reihenfolge.siegel = LB.loeschbuchSiegel(reihenfolge, PFEFFER);
    expect(() => LB.loeschbuchPruefen(reihenfolge, PFEFFER)).toThrow(LB.LoeschbuchFehler);

    // Gebrochenes vor
    const vorBruch = structuredClone(voll);
    vorBruch.eintraege[1].vor = NULL64;
    vorBruch.siegel = LB.loeschbuchSiegel(vorBruch, PFEFFER);
    expect(() => LB.loeschbuchPruefen(vorBruch, PFEFFER)).toThrow(LB.LoeschbuchFehler);

    // Truncation (roh & neu gesiegelt gegen Referenz)
    const gekuerzt = structuredClone(voll);
    gekuerzt.eintraege.pop();
    expect(() => LB.loeschbuchPruefen(gekuerzt, PFEFFER)).toThrow(LB.LoeschbuchFehler);
    gekuerzt.siegel = LB.loeschbuchSiegel(gekuerzt, PFEFFER);
    expect(() => LB.loeschbuchPruefen(gekuerzt, PFEFFER)).not.toThrow();
    expect(LB.loeschbuchFehlend(gekuerzt, voll)).toBe(1);

    // Falscher Pfeffer
    expect(() => LB.loeschbuchPruefen(voll, "falscher-pfeffer")).toThrow(LB.LoeschbuchFehler);

    // Widersprüchliche Vereinigung (Divergenz)
    const fremd = structuredClone(voll);
    fremd.eintraege.pop();
    LB.eintragAnhaengen(fremd, { art: "person", raum: "r1", mandantId: "m1", personId: "p9" }, "2026-12-03", PFEFFER);
    expect(() => LB.loeschbuchVereinen(structuredClone(voll), fremd)).toThrow(LB.LoeschbuchFehler);
  });

  it("regelregister: erkennt Manipulation, Lücke, Reihenfolge, Truncation & Ankerabweichung", () => {
    const { r1, r2 } = registerZweiEintraege();
    expect(RR.registerPruefen(r2)).toEqual({ ok: true });
    const anker2 = RR.registerAnkerErzeugen(r2, { pfeffer: PFEFFER, am: JETZT_ISO });
    expect(RR.registerAnkerPruefen(r2, anker2, { pfeffer: PFEFFER })).toEqual({ ok: true });

    const manip = structuredClone(r2);
    manip.historie[0].begruendung = "Nachtraeglich veraenderte Begruendung fuer Test.";
    expect(RR.registerPruefen(manip).ok).toBe(false);

    const luecke = structuredClone(r2);
    luecke.historie[1].nr = 3;
    expect(RR.registerPruefen(luecke).ok).toBe(false);

    const reihenfolge = structuredClone(r2);
    reihenfolge.historie = [reihenfolge.historie[1], reihenfolge.historie[0]];
    expect(RR.registerPruefen(reihenfolge).ok).toBe(false);

    // Truncation (in sich stimmig r1 gegen anker2)
    expect(RR.registerPruefen(r1)).toEqual({ ok: true });
    expect(RR.registerAnkerPruefen(r1, anker2, { pfeffer: PFEFFER }).ok).toBe(false);
    expect(RR.registerAnkerPruefen(r2, { ...anker2, kopfHash: "e".repeat(64) }, { pfeffer: PFEFFER }).ok).toBe(false);
    expect(RR.registerAnkerPruefen(r2, anker2, { pfeffer: "anderer-test-pfeffer" }).ok).toBe(false);
  });

  it("vertragsstatus & vertragsannahme: erkennen Manipulation, Lücke, Reihenfolge & Truncation", async () => {
    const v0 = VS.vertragAnlegen({ raum: "r-w07", mandantId: "m-w07", heute: "2026-12-01", durch: "betreiber-w07" }).vertrag;
    const v1 = VS.statusWechseln(v0, { nach: "aktiv", am: "2026-12-02", heute: "2026-12-02", durch: "betreiber-w07", vertragsbeginn: "2026-12-01" }).vertrag;
    expect(VS.vertragPruefen(v1)).toEqual({ ok: true });

    const vManip = structuredClone(v1);
    vManip.historie[0].am = "2026-11-30";
    expect(VS.vertragPruefen(vManip).ok).toBe(false);
    const vLuecke = structuredClone(v1);
    vLuecke.historie[1].nr = 3;
    expect(VS.vertragPruefen(vLuecke).ok).toBe(false);
    const vReihe = structuredClone(v1);
    vReihe.historie = [vReihe.historie[1], vReihe.historie[0]];
    expect(VS.vertragPruefen(vReihe).ok).toBe(false);

    // Truncation mit Ankerprüfung
    const vtAnkerPfad = path.join(zustandVerz, "vt-p30-w07-anker.json");
    const vtAnker = await VA.vertragAnkerSchreiben(v1, { ankerPfad: vtAnkerPfad, pfeffer: PFEFFER, am: JETZT_ISO });
    expect(VA.vertragAnkerPruefen(v0, vtAnker, { pfeffer: PFEFFER }).ok).toBe(false);

    // vertragsannahme + Nachweiskette
    const { k1, k2 } = annahmeZweiEintraege();
    expect(VAN.kettePruefen(k2)).toBe(true);
    const kManip = structuredClone(k2);
    kManip[0].person = "andere-person";
    expect(VAN.kettePruefen(kManip)).toBe(false);
    const kLuecke = structuredClone(k2);
    kLuecke[1].nr = 3;
    expect(VAN.kettePruefen(kLuecke)).toBe(false);
    const kReihe = [k2[1], k2[0]];
    expect(VAN.kettePruefen(kReihe)).toBe(false);

    const ankerPfad = path.join(zustandVerz, "va-p30-w07-anker.json");
    const vaAnker = await VAA.annahmeAnkerSchreiben("r-w07", "m-w07", k2, { ankerPfad, pfeffer: PFEFFER, am: JETZT_ISO });
    expect(VAA.annahmeAnkerPruefen("r-w07", "m-w07", k1, vaAnker, { pfeffer: PFEFFER }).ok).toBe(false);
  });

  it("preisverwaltung & selbstbuchung: erkennen Manipulation, nr-Lücke, Reihenfolge & vorher-Bruch", () => {
    const satz1 = { nr: 1, zeit: JETZT_ISO, ereignis: "e1", vorher: NULL64 };
    const h1 = { ...satz1, hash: sha(JSON.stringify(satz1)) };
    const satz2 = { nr: 2, zeit: JETZT_ISO, ereignis: "e2", vorher: h1.hash };
    const h2 = { ...satz2, hash: sha(JSON.stringify(satz2)) };
    expect(PV.preisverwaltungHistoriePruefen([h1, h2])).toEqual({ ok: true, fehlerIndex: null });

    // Regression: selbst neu berechneter Hash + gültiges vorher, aber Lücke in nr -> abgelehnt!
    const satzLuecke = { nr: 3, zeit: JETZT_ISO, ereignis: "e2", vorher: h1.hash };
    const hLuecke = { ...satzLuecke, hash: sha(JSON.stringify(satzLuecke)) };
    expect(PV.preisverwaltungHistoriePruefen([h1, hLuecke])).toEqual({ ok: false, fehlerIndex: 1 });

    // Manipulation, Reihenfolge, vorher-Bruch
    expect(PV.preisverwaltungHistoriePruefen([h1, { ...h2, ereignis: "manipuliert" }]).ok).toBe(false);
    expect(PV.preisverwaltungHistoriePruefen([h2, h1]).ok).toBe(false);
    expect(PV.preisverwaltungHistoriePruefen([h1, { ...h2, vorher: NULL64 }]).ok).toBe(false);

    // selbstbuchung Historie
    const s1 = SB.historieAnhaengen([], { art: "tarif", am: "2026-12-01", person: "p1", zu: "plus", von: "basis" });
    const s2 = SB.historieAnhaengen(s1, { art: "tarif", am: "2026-12-02", person: "p1", zu: "pro", von: "plus" });
    expect(SB.historieGueltig(s2)).toBe(true);
    expect(SB.historieGueltig([s2[0], { ...s2[1], zu: "basis" }])).toBe(false);
    expect(SB.historieGueltig([s2[0], { ...s2[1], nr: 3 }])).toBe(false);
    expect(SB.historieGueltig([s2[1], s2[0]])).toBe(false);
    expect(SB.historieGueltig([s2[0], { ...s2[1], vorher: NULL64 }])).toBe(false);
  });
});

describe("P30-W07 — ID 84: Restore-Integrität (Checksum-/Manifest-Abwehr, kein Partial-Restore)", () => {
  async function testBackup(tmp) {
    const quelle = path.join(tmp, "quelle");
    const sicherungen = path.join(tmp, "sicherungen");
    await mkdir(path.join(quelle, "centric"), { recursive: true });
    await mkdir(path.join(quelle, "centric-sitzungen"), { recursive: true });
    await mkdir(sicherungen, { recursive: true });
    const datei = path.join(quelle, "centric", "kern%3Ar-p30-w07.json");
    await writeFile(datei, JSON.stringify({ fassung: 1, etag: '"w07"', typ: "json", metadata: {}, daten: { version: 9, mandanten: [] } }));
    return AS.sichern({ quelle, ziel: sicherungen, jetzt: new Date(JETZT_ISO) });
  }

  it("erkennt Manifest-Store-Traversal, Duplikate, null-Einträge, fehlende Store-Deklaration & Bitfehler ohne Partial-Restore", async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), "centric-p30-w07-bak-"));
    try {
      const { pfad, manifest } = await testBackup(tmp);
      expect((await AS.pruefen(pfad)).ok).toBe(true);

      const ziel = path.join(tmp, "ziel");
      await mkdir(path.join(ziel, "centric"), { recursive: true });
      await writeFile(path.join(ziel, "centric", "bestehend.json"), '{"bleibt":true}');

      // 1) Store-Traversal selbst mit gültig neu signiertem Manifest -> abgelehnt, Ziel unberührt
      const mTraversal = structuredClone(manifest);
      mTraversal.stores["../escape"] = { klasse: "A", dateien: 0, bytes: 0 };
      await manifestNeuSignieren(pfad, mTraversal);
      expect((await AS.pruefen(pfad)).fehler.join(" ")).toContain("Unzulässiger Store");
      await expect(AS.wiederherstellen({ sicherung: pfad, ziel, ersetzen: true, serverPruefen: false })).rejects.toThrow(/nicht in Ordnung/);
      expect(await readFile(path.join(ziel, "centric", "bestehend.json"), "utf8")).toBe('{"bleibt":true}');
      expect((await readdir(ziel)).filter((n) => n.startsWith("."))).toEqual([]);

      // 2) Doppelter Pfad im Manifest -> abgelehnt
      const mDup = structuredClone(manifest);
      mDup.dateien.push(structuredClone(mDup.dateien[0]));
      mDup.summe = { dateien: 2, bytes: mDup.dateien[0].bytes * 2 };
      await manifestNeuSignieren(pfad, mDup);
      expect((await AS.pruefen(pfad)).fehler.join(" ")).toContain("Doppelter Pfad");

      // 3) null-Eintrag in manifest.dateien -> kein TypeError, sauber abgelehnt
      const mNull = structuredClone(manifest);
      mNull.dateien = [null];
      await manifestNeuSignieren(pfad, mNull);
      expect((await AS.pruefen(pfad)).ok).toBe(false);

      // 4) Datei verweist auf Store, der in manifest.stores fehlt -> abgelehnt
      const mOhneStore = structuredClone(manifest);
      delete mOhneStore.stores.centric;
      await manifestNeuSignieren(pfad, mOhneStore);
      expect((await AS.pruefen(pfad)).fehler.join(" ")).toContain("Store fehlt");

      // Original-Manifest wiederherstellen -> wieder gültig
      await manifestNeuSignieren(pfad, manifest);
      expect((await AS.pruefen(pfad)).ok).toBe(true);

      // 5) Checksum-Korruption (1 Byte gekippt) -> abgelehnt, Ziel unberührt
      const kopie = path.join(pfad, "daten", "centric", "kern%3Ar-p30-w07.json");
      const roh = await readFile(kopie);
      const defekt = Buffer.from(roh);
      defekt[defekt.length - 2] ^= 0xff;
      await writeFile(kopie, defekt);
      await expect(AS.wiederherstellen({ sicherung: pfad, ziel, ersetzen: true, serverPruefen: false })).rejects.toThrow(/nicht in Ordnung/);
      expect(await readFile(path.join(ziel, "centric", "bestehend.json"), "utf8")).toBe('{"bleibt":true}');
      await writeFile(kopie, roh);

      // 6) Falscher Pfeffer -> abgelehnt, Ziel unberührt
      process.env.CENTRIC_PFEFFER = ["anderer", "pfeffer", "0000000000000000"].join("-");
      await expect(AS.wiederherstellen({ sicherung: pfad, ziel, ersetzen: true, serverPruefen: false })).rejects.toThrow(/CENTRIC_PFEFFER/);
      expect(await readFile(path.join(ziel, "centric", "bestehend.json"), "utf8")).toBe('{"bleibt":true}');
      process.env.CENTRIC_PFEFFER = PFEFFER;

      // 7) Reguläre Wiederherstellung mit --ersetzen -> Erfolg, alter Stand beiseitegelegt, keine Rest-Stufe
      const ok = await AS.wiederherstellen({ sicherung: pfad, ziel, ersetzen: true, serverPruefen: false, jetzt: new Date(JETZT_ISO) });
      expect(ok.dateien).toBe(1);
      expect(await readFile(path.join(ok.beiseite, "centric", "bestehend.json"), "utf8")).toBe('{"bleibt":true}');
      expect((await readdir(ziel)).filter((n) => n.startsWith(".wiederherstellung"))).toEqual([]);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
