/* ==========================================================================
   DSGVO / Aufbewahrung / Hashketten-Absicherung (Regressionsprüfungen)
   1. widerrufbuchsicherung.mjs: beschädigtes Live-Buch wird in
      `zustandRuecksprungPruefen()` nicht mehr still als `null` verschluckt.
   2. regelregister-ablage.mjs: `registerSchreiben()` schützt auch ohne
      `mitAnker` vor Überschreiben beschädigter, unlesbarer, längerer oder
      hash-abweichender Stände in der Ablage.
   3. loeschbuch.mjs: `anwendungsVorschau()` zählt unlesbare `account:`-Einträge
      in `nichtLesbar` (statt stilles `.catch(() => null)`).
   4. aufbewahrung.mjs: exakte Jahreswechsel-Grenzen `2026-12-31 → 2027-01-01`
      (24 / 96 / 120 Monate + Schaltjahr), kein Art.-9-Leck in `berichtstext`,
      alle Sperrkonstanten fest geschlossen.
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PFEFFER = ["pfeffer", "dsgvo", "kette", "nur", "synthetisch", "0123456789abcdef"].join("-");
const GRUND1 = "Datenschutzprüfung abgeschlossen, Regel vorerst bestätigt.";
const GRUND2 = "Erneute Prüfung erfordert vorläufige Rückstufung der Regel.";
const RECHT = {
  quelle: "Datenschutzstelle des Betreibers",
  fundstelle: "Prüfvermerk DSGVO-Kette Nr. 1",
  fassung: "1",
  geprueftAm: "2026-12-05",
};

const tempDirs = [];
let altEnv;

function speicherAttrappe(opts = {}) {
  const daten = new Map();
  return {
    daten,
    async get(key) {
      if (opts.throwOnKey && opts.throwOnKey(key)) throw new Error("Lesefehler");
      return daten.has(key) ? structuredClone(daten.get(key)) : null;
    },
    async setJSON(key, val) {
      daten.set(key, structuredClone(val));
    },
    async delete(key) {
      daten.delete(key);
    },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...daten.keys()]
          .filter((k) => k.startsWith(prefix))
          .sort()
          .map((key) => ({ key })),
      };
    },
  };
}

async function neuesTemp(praefix) {
  const dir = await mkdtemp(path.join(tmpdir(), `centric-dsgvo-kette-${praefix}-`));
  tempDirs.push(dir);
  return dir;
}

beforeEach(() => {
  altEnv = {
    CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
    CENTRIC_DATEN: process.env.CENTRIC_DATEN,
    CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS,
  };
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
});

afterEach(async () => {
  for (const [k, v] of Object.entries(altEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  while (tempDirs.length) {
    await rm(tempDirs.pop(), { recursive: true, force: true });
  }
  vi.resetModules();
});

describe("DSGVO-Kette — Fail-Closed-Korrekturen", () => {
  it("zustandRuecksprungPruefen meldet beschädigtes Live-Buch als Fehler statt leerem OK", async () => {
    const wurzel = await neuesTemp("ws");
    const daten = path.join(wurzel, "daten");
    const zustand = path.join(wurzel, "zustand");
    const status = path.join(wurzel, "status");
    const kopie = path.join(status, "letzte-kopie");
    await mkdir(daten, { recursive: true });
    await mkdir(zustand, { recursive: true });
    await mkdir(kopie, { recursive: true });
    process.env.CENTRIC_DATEN = daten;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = path.join(status, "widerrufbuch-status.json");

    // Leere gültige Kopie fehlt nicht, Live-Buch ist aber beschädigt → darf NICHT ok zurückgeben.
    const KB = await import("../server/lib/kontowiderrufbuch.mjs");
    const WS = await import("../server/lib/widerrufbuchsicherung.mjs");
    await writeFile(path.join(zustand, KB.KONTOBUCH_DATEI), "{kaputtes-json", "utf8");

    const rs = await WS.zustandRuecksprungPruefen();
    expect(rs.fehler).toBe(`Buch ${KB.KONTOBUCH_DATEI} nicht prüfbar`);
    expect(rs.fehlend).toBe(0);
    expect(rs.buecher).toEqual([]);
  });

  it("registerSchreiben weist auch ohne mitAnker beschädigte, unlesbare, kürzere und abweichende Stände ab", async () => {
    const RR = await import("../server/lib/regelregister.mjs");
    const RRA = await import("../server/lib/regelregister-ablage.mjs");
    const L = await import("../server/lib/loeschregeln.mjs");
    const raeume = [{
      raum: "r-dsgvo-kette",
      mandanten: [{
        id: "m1",
        personen: [],
        uebergaben: [{ id: "u1", datum: "2020-03-01", text: "x" }],
        aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
      }],
    }];

    const a1 = RR.antragPruefen(
      { name: "uebergaben", status: "bestaetigt", monate: null, begruendung: GRUND1, rechtsgrundlage: RECHT, gueltigAb: "2027-01-15" },
      { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: "2026-12-06" },
    ).antrag;
    const v1 = RR.auswirkungsvorschau(raeume, a1, { regeln: L.LOESCHREGELN, heute: "2026-12-06" });
    const r1 = RR.aenderungAnwenden(RR.registerLeer(), a1, v1, { regeln: L.LOESCHREGELN, heute: "2026-12-06", durch: "betreiber-dsgvo-kette" }).register;

    const a2 = RR.antragPruefen(
      { name: "uebergaben", status: "vorlaeufig", monate: null, begruendung: GRUND2, rechtsgrundlage: null, gueltigAb: "2027-02-20" },
      { register: r1, regeln: L.LOESCHREGELN, heute: "2026-12-07" },
    ).antrag;
    const v2 = RR.auswirkungsvorschau(raeume, a2, { regeln: L.LOESCHREGELN, heute: "2026-12-07" });
    const r2 = RR.aenderungAnwenden(r1, a2, v2, { regeln: L.LOESCHREGELN, heute: "2026-12-07", durch: "betreiber-dsgvo-kette" }).register;

    const aAlt = RR.antragPruefen(
      { name: "uebergaben", status: "bestaetigt", monate: null, begruendung: "Abweichende andere Begründung zur Hashprüfung.", rechtsgrundlage: RECHT, gueltigAb: "2027-02-21" },
      { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: "2026-12-06" },
    ).antrag;
    const vAlt = RR.auswirkungsvorschau(raeume, aAlt, { regeln: L.LOESCHREGELN, heute: "2026-12-06" });
    const rAlt = RR.aenderungAnwenden(RR.registerLeer(), aAlt, vAlt, { regeln: L.LOESCHREGELN, heute: "2026-12-06", durch: "betreiber-dsgvo-kette" }).register;

    // 1. Rücksprung / Kürzung
    const s1 = speicherAttrappe();
    await RRA.registerSchreiben(s1, r2);
    await expect(RRA.registerSchreiben(s1, r1)).rejects.toThrow(/Kürzung|Rücksprung/);
    expect((await s1.get(RRA.REGISTER_SCHLUESSEL)).historie).toHaveLength(2);

    // 2. Hash-Abweichung (gleiche Länge = 1)
    const sAlt = speicherAttrappe();
    await RRA.registerSchreiben(sAlt, r1);
    await expect(RRA.registerSchreiben(sAlt, rAlt)).rejects.toThrow(/Hash-Abweichung/);

    // 3. Beschädigter gespeicherter Stand
    const sKorrupt = speicherAttrappe();
    await sKorrupt.setJSON(RRA.REGISTER_SCHLUESSEL, { format: 1, regeln: {}, historie: [{ hash: "kaputt" }] });
    await expect(RRA.registerSchreiben(sKorrupt, r1)).rejects.toThrow(/nicht unversehrt/);

    // 4. Unlesbarer gespeicherter Stand
    const sLesefehler = speicherAttrappe({ throwOnKey: (k) => k === RRA.REGISTER_SCHLUESSEL });
    await expect(RRA.registerSchreiben(sLesefehler, r1)).rejects.toThrow(/nicht lesbar/);
  });

  it("anwendungsVorschau zählt unlesbare account:-Einträge in nichtLesbar", async () => {
    const zustand = await neuesTemp("lb");
    const daten = await neuesTemp("lb-daten");
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_DATEN = daten;
    const LB = await import("../server/lib/loeschbuch.mjs");

    const buch = LB.loeschbuchNeu();
    LB.eintragAnhaengen(buch, { art: "konto", accountId: "acc-dsgvo-kette-1" }, "2026-12-29", PFEFFER);
    await LB.loeschbuchSchreiben(zustand, buch, { pfeffer: PFEFFER });

    const store = speicherAttrappe({ throwOnKey: (k) => k === "account:kaputt" });
    store.daten.set("account:kaputt", { id: "acc-kaputt" });

    const res = await LB.anwendungsVorschau(store, { pfeffer: PFEFFER });
    expect(res.buch).toBe(true);
    expect(res.nichtLesbar).toBe(1);
    expect(res.konten).toBe(0);
  });

  it("hält Jahreswechsel-Grenzen 2026-12-31 → 2027-01-01, Schaltjahre, Art.-9-Freiheit und harte Locks", async () => {
    const A = await import("../server/lib/aufbewahrung.mjs");
    const RR = await import("../server/lib/regelregister.mjs");
    const VA = await import("../server/lib/vertragsannahme.mjs");

    expect(A.minusMonate("2026-12-31", 24)).toBe("2024-12-31");
    expect(A.minusMonate("2027-01-01", 24)).toBe("2025-01-01");
    expect(A.minusMonate("2026-12-31", 96)).toBe("2018-12-31");
    expect(A.minusMonate("2027-01-01", 120)).toBe("2017-01-01");
    expect(A.minusMonate("2024-02-29", 12)).toBe("2023-02-28");

    const m = {
      id: "m-art9",
      personen: [{ id: "p1", vorname: "Erika", nachname: "Mustermann", austritt: "2020-01-15" }],
      abwesenheiten: [{ id: "ab1", personId: "p1", art: "krank", von: "2020-01-10", bis: "2020-01-12", notiz: "Diagnose-Geheim-J11" }],
      aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    };
    const text = A.berichtstext(A.vorschau(m, "2026-12-31"));
    expect(text).not.toContain("Mustermann");
    expect(text).not.toContain("Diagnose-Geheim-J11");
    expect(text.toLowerCase()).not.toContain("krank");

    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(VA.FREIGEGEBENE_UNTERLAGEN).toBeNull();
  });
});
