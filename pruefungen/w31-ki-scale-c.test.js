/* ==========================================================================
   W31-03 — KI Scaling Welle C: 54-F15 + 55-F7A → 2.000 MA

   Prüft:
   - 54-F15: AENDERUNGEN_GRENZEN.personen = 2000 (tage = 62, ereignisse = 5000 unverändert),
     aenderungsstand.mjs RLE-Kompression + 512 kB JSON-Deckel + Rückwärtskompatibilität +
     art="eigen" <= 1 Person / 62 Zellen + Fail-Closed bei Manipulation/Überlauf,
     Gemini-Fakten/Vergleichsstand nur geänderte Personen (<= AENDERUNG_FAKTEN_MAX <= FAKTEN_MAX = 500).
   - 55-F7A: ALTPLAN_GRENZEN.personen = 2000 (gesamtZeilen = 20_000 unverändert),
     Schritt 4 nur auf betroffenen Personen + Zeitfenstern (inkl. Qualifikation/Aufgabe/Folge/Posten),
     klare Bereichs-Meldung bei > 20.000 Einträgen, paketBytes = 32_768 unverändert.
   - Harte Nicht-Änderungs-Garantien: EINGABE_GRENZEN, FAKTEN_MAX = 500.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  planZellen,
  planAenderungen,
  zellenGueltig,
  AENDERUNGEN_GRENZEN,
  AENDERUNGEN_VERSION,
} from "../server/lib/engine/aenderungen.mjs";
import {
  standSchreiben,
  standLesen,
  standFuerAuskunft,
  standSchluessel,
  STAND_ZELLEN_MAX,
  STAND_ZELLEN_VOLL_MAX,
  STAND_JSON_BYTES_MAX,
} from "../server/lib/aenderungsstand.mjs";
import { aenderungsuebersicht } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { vergleichImLauf } from "../server/lib/intelligence/funktionen/aenderungs-kontext.mjs";
import { rechnen, AENDERUNG_FAKTEN_MAX } from "../server/lib/engine/rechenkern.mjs";
import { FAKTEN_MAX } from "../server/lib/intelligence/faktenpaket.mjs";
import { EINGABE_GRENZEN } from "../server/lib/intelligence/gateway/limits.mjs";
import { altplanVorschau, ALTPLAN_GRENZEN } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { F7A_MASKIERUNG_GRENZEN, f7aPaketPruefen } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { bestand, S } from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const ZR62 = { von: "2026-10-01", bis: "2026-12-01" };

const speicher = () => {
  const m = new Map();
  let setCalls = 0;
  return {
    m,
    get setCalls() { return setCalls; },
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { setCalls += 1; m.set(k, structuredClone(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  };
};

const makePerson = (i, extra = {}) => ({
  id: `p${String(i).padStart(4, "0")}`,
  personalnummer: String(100000 + i),
  vorname: `V${i}`,
  nachname: `N${i}`,
  rolle: i === 0 ? "leitung" : "mitarbeiter",
  bereich: "e1",
  wochenstunden: 38,
  imSchichtdienst: false,
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const makeGrossbetrieb = (n, extra = {}) => ({
  id: "m1",
  name: "Grossklinik",
  bundesland: "HB",
  einheiten: [{ id: "e1", name: "Station 1" }],
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 3 },
  qualifikationen: [{ id: "pfk", name: "Pflegefachkraft" }],
  dienstarten: [
    { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  ],
  personen: Array.from({ length: n }, (_, i) => makePerson(i)),
  abweichungen: {},
  abwesenheiten: [],
  ...extra,
});

const makeStand = (anzahlPersonen, zellenFn, diensteExtra = {}) => {
  const personen = Array.from({ length: anzahlPersonen }, (_, i) => `p${String(i).padStart(4, "0")}`);
  const zellen = Object.fromEntries(personen.map((id, pi) => [id, Array.from({ length: 62 }, (_, di) => zellenFn(pi, di))]));
  return {
    version: AENDERUNGEN_VERSION,
    von: ZR62.von,
    bis: ZR62.bis,
    personen,
    zellen,
    dienste: {
      F: { kurz: "F", beginn: "06:00", ende: "14:00" },
      S: { kurz: "S", beginn: "14:00", ende: "22:00" },
      N: { kurz: "N", beginn: "22:00", ende: "06:00" },
      ...diensteExtra,
    },
  };
};

describe("Harte Nicht-Änderungs-Garantien", () => {
  it("EINGABE_GRENZEN, FAKTEN_MAX, ereignisse, tage und paketBytes bleiben unverändert", () => {
    expect(EINGABE_GRENZEN).toEqual({ klein: 20000, mittel: 60000, gross: 150000 });
    expect(FAKTEN_MAX).toBe(500);
    expect(AENDERUNGEN_GRENZEN).toEqual({ tage: 62, personen: 3000, ereignisse: 5000 });
    expect(ALTPLAN_GRENZEN).toMatchObject({ zeilen: 1500, chunkZeilen: 1500, gesamtZeilen: 20_000, evalFensterTage: 31, personen: 2000, tage: 93 });
    expect(F7A_MASKIERUNG_GRENZEN.paketBytes).toBe(32_768);
  });
});

describe("54-F15 Skalierung auf 2.000 MA", () => {
  const kopf = { raum: "r-gross", person: "p0000", betrieb: "m1", art: "voll" };

  it("planZellen und planAenderungen arbeiten für 1.200 und 2.000 MA; 3.001 MA wird fail-closed abgewiesen", () => {
    const b1200 = makeGrossbetrieb(1200, { abweichungen: { "p0001|2026-11-05": "F" } });
    const z1200 = planZellen(b1200, { ...ZR62, heute: HEUTE });
    expect(z1200.personen).toHaveLength(1200);
    expect(zellenGueltig(z1200)).toBe(true);

    const b2000 = makeGrossbetrieb(2000, { abweichungen: { "p0001|2026-11-05": "F" } });
    const b2000Neu = makeGrossbetrieb(2000, { abweichungen: { "p0001|2026-11-05": "S", "p1999|2026-11-06": "F" } });
    const diff = planAenderungen(b2000, b2000Neu, { ...ZR62, heute: HEUTE });
    expect(diff.zaehler).toEqual({ neu: 1, geaendert: 1, entfernt: 0 });
    expect(diff.gekuerzt).toBe(false);

    const b3001 = makeGrossbetrieb(AENDERUNGEN_GRENZEN.personen + 1);
    expect(() => planZellen(b3001, { ...ZR62, heute: HEUTE })).toThrow();
    const z3001 = { ...z1200, personen: Array.from({ length: AENDERUNGEN_GRENZEN.personen + 1 }, (_, i) => `p${i}`) };
    expect(zellenGueltig(z3001)).toBe(false);
  });

  it("aenderungsstand: 2.000 MA × 62 d (124.000 Zellen) wird kompakt (RLE, <= 512 kB) gespeichert und verlustfrei gelesen", async () => {
    expect(STAND_ZELLEN_MAX).toBe(30_000);
    expect(STAND_ZELLEN_VOLL_MAX).toBe(200_000);
    expect(STAND_JSON_BYTES_MAX).toBe(512 * 1024);

    const st = speicher();
    const blockStand = makeStand(2000, (pi, di) => ((di % 7 < 5) ? ((pi % 2) ? "F" : "S") : ""));
    expect(await standSchreiben(st, kopf, blockStand, 1_000_000)).toBe(true);
    const gespeichert = st.m.get(standSchluessel("r-gross", "p0000"));
    expect(gespeichert.kodierung).toBe("rle-1");
    expect(Buffer.byteLength(JSON.stringify(gespeichert), "utf8")).toBeLessThanOrEqual(STAND_JSON_BYTES_MAX);
    expect(Buffer.byteLength(JSON.stringify(gespeichert), "utf8")).toBeLessThan(200_000);
    const gelesen = await standLesen(st, kopf, 1_000_000 + 1000);
    expect(gelesen.zellen).toEqual(blockStand);

    // Worst-Case: täglich wechselnde Dienste über alle 2.000 MA × 62 Tage
    const wechselStand = makeStand(2000, (pi, di) => ((pi + di) % 2 === 0 ? "F" : "S"));
    expect(await standSchreiben(st, kopf, wechselStand, 2_000_000)).toBe(true);
    const rohWechsel = st.m.get(standSchluessel("r-gross", "p0000"));
    expect(Buffer.byteLength(JSON.stringify(rohWechsel), "utf8")).toBeLessThanOrEqual(STAND_JSON_BYTES_MAX);
    expect((await standLesen(st, kopf, 2_000_000 + 1000)).zellen).toEqual(wechselStand);

    // Auskunft Art. 15 liest Metadaten ohne Zellen
    expect(await standFuerAuskunft(st, "r-gross", "p0000", "m1", 2_000_000 + 1000)).toMatchObject({ art: "voll" });
  });

  it("aenderungsstand: > 52 verschiedene Dienstarten (Escape-Kodierung) funktionieren verlustfrei", async () => {
    const st = speicher();
    const diensteExtra = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`D${i}`, { kurz: `D${i}`, beginn: "06:00", ende: "14:00" }]));
    const stand65 = makeStand(600, (_pi, di) => `D${di % 65}`, diensteExtra);
    expect(await standSchreiben(st, kopf, stand65, 1_000_000)).toBe(true);
    const gelesen = await standLesen(st, kopf, 1_000_000 + 1000);
    expect(gelesen.zellen).toEqual(stand65);
  });

  it("aenderungsstand: hartes 512-kB-Limit lehnt zu große Stände vor setJSON ab", async () => {
    const st = speicher();
    // 2.000 Personen mit langen IDs + 300 langen verschiedenen Dienstart-Kennungen sprengen 512 kB
    const langeIds = Array.from({ length: 2000 }, (_, i) => `person-mit-sehr-langer-kennung-uuid-${String(i).padStart(4, "0")}`);
    const dienste = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [
      `dienst-${String(i).padStart(3, "0")}-lang`,
      { kurz: `D${i}`, beginn: "06:00", ende: "14:00" },
    ]));
    const ids = Object.keys(dienste);
    const riesig = {
      version: AENDERUNGEN_VERSION,
      von: ZR62.von,
      bis: ZR62.bis,
      personen: langeIds,
      zellen: Object.fromEntries(langeIds.map((pid, pi) => [pid, Array.from({ length: 62 }, (_, di) => ids[(pi * 31 + di * 7) % ids.length])])),
      dienste,
    };
    expect(await standSchreiben(st, kopf, riesig, 1_000_000)).toBe(false);
    expect(st.setCalls).toBe(0);
  });

  it("aenderungsstand: Rückwärtskompatibilität für Alt-Einträge ohne kodierung; art='eigen' bleibt <= 1 Person / 62 Zellen; Manipulation fail-closed", async () => {
    const st = speicher();
    const key = standSchluessel("r-gross", "p0000");
    const altZellen = makeStand(10, (_pi, di) => (di % 2 === 0 ? "F" : ""));
    st.m.set(key, {
      v: 1,
      raum: "r-gross",
      person: "p0000",
      betrieb: "m1",
      art: "voll",
      am: new Date(1_000_000).toISOString(),
      zellen: altZellen,
    });
    expect((await standLesen(st, kopf, 1_000_000 + 1000)).zellen).toEqual(altZellen);

    // art === "eigen" lehnt > 1 Person und rle-1 strikt ab
    const eigenKopf = { raum: "r-gross", person: "p0001", betrieb: "m1", art: "eigen" };
    const eigenOk = { ...altZellen, personen: ["p0001"], zellen: { p0001: altZellen.zellen.p0001 } };
    expect(await standSchreiben(st, eigenKopf, eigenOk, 1_000_000)).toBe(true);
    const eigenKey = standSchluessel("r-gross", "p0001");
    expect(st.m.get(eigenKey).kodierung).toBeUndefined();
    expect(await standSchreiben(st, eigenKopf, altZellen, 1_000_000)).toBe(false);
    const rleStand = makeStand(600, () => "F");
    expect(await standSchreiben(st, kopf, rleStand, 1_000_000)).toBe(true);
    const rleDoc = st.m.get(key);
    st.m.set(eigenKey, { ...rleDoc, person: "p0001", art: "eigen" });
    expect(await standLesen(st, eigenKopf, 1_000_000 + 1000)).toBeNull();

    // manipulierte RLE-Einträge -> null
    for (const kaputt of [
      { ...rleDoc, kodierung: "rle-99" },
      { ...rleDoc, zellen: { ...rleDoc.zellen, palette: ["F", 123] } },
      { ...rleDoc, zellen: { ...rleDoc.zellen, zeilen: { ...rleDoc.zellen.zeilen, p0000: "999A" } } },
      { ...rleDoc, zellen: { ...rleDoc.zellen, zeilen: { ...rleDoc.zellen.zeilen, p0000: "62Z" } } },
      { ...rleDoc, zellen: { ...rleDoc.zellen, zeilen: { ...rleDoc.zellen.zeilen, p0000: "61A" } } },
      { ...rleDoc, zellen: { ...rleDoc.zellen, zeilen: { ...rleDoc.zellen.zeilen, p0000: "62!" } } },
      { ...rleDoc, zellen: { ...rleDoc.zellen, personen: ["p0000"] } },
      { ...rleDoc, raum: "fremd" },
      { ...rleDoc, betrieb: "m2" },
    ]) {
      st.m.set(key, kaputt);
      expect(await standLesen(st, kopf, 1_000_000 + 1000)).toBeNull();
    }
  });

  it("F15 Gemini-Kontext: sendet bei 2.000 MA nur geänderte Personen und höchstens AENDERUNG_FAKTEN_MAX (<= FAKTEN_MAX = 500) Fakten", async () => {
    const bAlt = makeGrossbetrieb(2000);
    const bNeu = makeGrossbetrieb(2000, {
      abweichungen: {
        "p0001|2026-11-03": "F",
        "p0002|2026-11-04": "S",
        "p0003|2026-11-05": "F",
      },
    });
    const vorher = planZellen(bAlt, { von: "2026-11-01", bis: "2026-11-30", heute: HEUTE });
    let gesehenVergleich = null;
    const gateway = {
      ausfuehren: vi.fn(async () => {
        gesehenVergleich = vergleichImLauf();
        return {
          status: "fertig",
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          ergebnis: { text: "Drei Änderungen im Zeitraum." },
        };
      }),
    };
    const r = await aenderungsuebersicht({
      sitzung: { ...S.leitung, person: "p0000" },
      anfrage: { zeitraum: { von: "2026-11-01", bis: "2026-11-30" } },
      heute: HEUTE,
      ladeBestand: async () => bestand(bNeu),
      ladeStand: async () => ({ zellen: vorher, am: "2026-11-01T00:00:00.000Z" }),
      gateway,
      schalter: AN,
      funktionenFreigegeben: ["F15"],
    });
    expect(r.status).toBe("ok");
    expect(r.zaehler).toEqual({ neu: 3, geaendert: 0, entfernt: 0 });
    expect(gateway.ausfuehren).toHaveBeenCalledTimes(1);
    expect(zellenGueltig(gesehenVergleich)).toBe(true);
    expect(gesehenVergleich.personen).toEqual(["p0001", "p0002", "p0003"]);

    // Auch bei 1.000 geänderten Personen bleiben vergleichKurz & aenderung.art hart gedeckelt
    const abw1000 = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`p${String(i).padStart(4, "0")}|2026-11-03`, "F"]));
    const bNeu1000 = makeGrossbetrieb(2000, { abweichungen: abw1000 });
    let vergleich1000 = null;
    const gw1000 = {
      ausfuehren: vi.fn(async () => {
        vergleich1000 = vergleichImLauf();
        return {
          status: "fertig",
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          ergebnis: { text: "Viele Änderungen im Zeitraum." },
        };
      }),
    };
    const r1000 = await aenderungsuebersicht({
      sitzung: { ...S.leitung, person: "p0000" },
      anfrage: { zeitraum: { von: "2026-11-01", bis: "2026-11-30" } },
      heute: HEUTE,
      ladeBestand: async () => bestand(bNeu1000),
      ladeStand: async () => ({ zellen: vorher, am: "2026-11-01T00:00:00.000Z" }),
      gateway: gw1000,
      schalter: AN,
      funktionenFreigegeben: ["F15"],
    });
    expect(r1000.ereignisse).toHaveLength(1000);
    expect(vergleich1000.personen.length).toBeLessThanOrEqual(AENDERUNG_FAKTEN_MAX + 1);
    const rk = rechnen(bNeu1000, { zeitraum: { von: "2026-11-01", bis: "2026-11-30" }, heute: HEUTE, vergleich: vergleich1000 });
    const aendFakten = rk.fakten.filter((f) => f.feld === "aenderung.art");
    expect(aendFakten.length).toBe(AENDERUNG_FAKTEN_MAX);
    expect(aendFakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(rk.nichtBerechenbar.some((x) => x.berechnung === "aenderung.art" && /gekürzt/.test(x.grund))).toBe(true);
  });
});

describe("55-F7A Skalierung auf 2.000 MA & Schritt-4-Filterung", () => {
  it("verarbeitet 1.200 und 2.000 MA und weist 2.001 MA fail-closed mit KI_EINGABE ab", async () => {
    const b1200 = makeGrossbetrieb(1200);
    const r1200 = await altplanVorschau({
      sitzung: { ...S.leitung, person: "p0000" },
      anfrage: { zeilen: [{ personalnummer: "100001", datum: "2026-11-04", kuerzel: "F" }] },
      heute: HEUTE,
      ladeBestand: async () => bestand(b1200),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
    });
    expect(r1200.zahlen.zugeordnet).toBe(1);

    // 2.000 MA: bestehender Ruhezeitfehler bei p0500 wird ignoriert; neuer bei p0001 wird exakt erkannt
    const b2000 = makeGrossbetrieb(2000, {
      abweichungen: {
        "p0500|2026-11-04": "S",
        "p0500|2026-11-05": "F",
      },
    });
    const t0 = performance.now();
    const r2000 = await altplanVorschau({
      sitzung: { ...S.leitung, person: "p0000" },
      anfrage: {
        zeilen: [
          { personalnummer: "100001", datum: "2026-11-04", kuerzel: "S" },
          { personalnummer: "100001", datum: "2026-11-05", kuerzel: "F" },
        ],
      },
      heute: HEUTE,
      ladeBestand: async () => bestand(b2000),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
    });
    const dauerMs = performance.now() - t0;
    expect(r2000.konflikte).toEqual([{ art: "ruhezeit", datum: "2026-11-05", personId: "p0001", ref: "p0001", schwere: "danger" }]);
    expect(dauerMs).toBeLessThan(2000);

    // 0 effektive Änderungen bei 2.000 MA
    const rGleich = await altplanVorschau({
      sitzung: { ...S.leitung, person: "p0000" },
      anfrage: { zeilen: [{ personalnummer: "100500", datum: "2026-11-04", kuerzel: "S" }] },
      heute: HEUTE,
      ladeBestand: async () => bestand(b2000),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
    });
    expect(rGleich.unterschied.summe.gleich).toBe(1);
    expect(rGleich.konflikte).toEqual([]);
    expect(rGleich.konflikteStatus).toBe("ok");

    // 2.001 MA fail-closed
    await expect(altplanVorschau({
      sitzung: { ...S.leitung, person: "p0000" },
      anfrage: { zeilen: [{ personalnummer: "100001", datum: "2026-11-04", kuerzel: "F" }] },
      heute: HEUTE,
      ladeBestand: async () => bestand(makeGrossbetrieb(2001)),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
    })).rejects.toMatchObject({ code: "KI_EINGABE" });
  });

  it("erkennt Qualifikations-, Aufgaben-, Folge- und Posten-Konflikte bei 2.000 MA exakt trotz Filterung", async () => {
    const b = makeGrossbetrieb(2000, {
      dienstarten: [
        { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: { pfk: 1 } },
        { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      ],
      aufgaben: [{ id: "auf1", name: "Planung", dienstarten: ["F"], qualifikationId: "pfk" }],
      abweichungen: { "p0002|2026-11-04": "F" },
    });
    b.personen[2] = makePerson(2, { qualifikationen: ["pfk"] });
    const rQual = await altplanVorschau({
      sitzung: { ...S.leitung, person: "p0000" },
      anfrage: { zeilen: [{ personalnummer: "100002", datum: "2026-11-04", kuerzel: "S" }] },
      heute: HEUTE,
      ladeBestand: async () => bestand(b),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
    });
    expect(rQual.konflikte.map((k) => [k.art, k.datum, k.ref])).toEqual([
      ["aufgabe", "2026-11-04", "F|auf1"],
      ["qualifikation", "2026-11-04", "F|pfk"],
    ]);

    // Folgegrenze über Monatswechsel
    const zeilenFolge = Array.from({ length: 7 }, (_, i) => ({
      personalnummer: "100003",
      datum: `2026-11-${String(26 + i).padStart(2, "0")}`,
      kuerzel: "F",
    })).map((z, i) => (i >= 5 ? { ...z, datum: `2026-12-0${i - 4}` } : z));
    const rFolge = await altplanVorschau({
      sitzung: { ...S.leitung, person: "p0000" },
      anfrage: { zeilen: zeilenFolge },
      heute: HEUTE,
      ladeBestand: async () => bestand(makeGrossbetrieb(2000)),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
    });
    expect(rFolge.konflikte).toEqual(expect.arrayContaining([
      expect.objectContaining({ art: "folge", personId: "p0003", datum: "2026-12-02" }),
    ]));

    // Posten-Rückfallweg
    const bPosten = makeGrossbetrieb(20, {
      dienstarten: [
        { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, posten: true, quelle: "F" },
      ],
    });
    const rPosten = await altplanVorschau({
      sitzung: { ...S.leitung, person: "p0000" },
      anfrage: {
        zeilen: [
          { personalnummer: "100001", datum: "2026-11-04", kuerzel: "S" },
          { personalnummer: "100001", datum: "2026-11-05", kuerzel: "F" },
        ],
      },
      heute: HEUTE,
      ladeBestand: async () => bestand(bPosten),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
    });
    expect(rPosten.konflikteStatus).toBe("ok");
  });

  it("> 20.000 Einträge liefert klare Bereichs-Meldung (Kern) und paketBytes = 32_768 bleibt unverändert", async () => {
    const zeilen = Array.from({ length: ALTPLAN_GRENZEN.gesamtZeilen + 1 }, () => ({
      personalnummer: "100001",
      datum: "2026-11-04",
      kuerzel: "F",
    }));
    await expect(altplanVorschau({
      sitzung: { ...S.leitung, person: "p0000" },
      anfrage: { zeilen },
      heute: HEUTE,
      ladeBestand: async () => bestand(makeGrossbetrieb(5)),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
    })).rejects.toMatchObject({
      code: "KI_EINGABE",
      message: expect.stringContaining("Bei > 20.000 Einträgen je Bereich/Abteilung importieren"),
    });

    const zuGrossPaket = JSON.stringify({
      schemaVersion: "1",
      funktion: "F7A",
      aufbau: "liste",
      spalten: Array.from({ length: 10 }, (_, i) => ({ index: i, ueberschrift: `Spalte ${i + 1}`, art: "platzhalter", personenSpalte: false, proben: [] })),
      pad: "x".repeat(F7A_MASKIERUNG_GRENZEN.paketBytes),
    });
    expect(f7aPaketPruefen(zuGrossPaket)).toBe(false);
  });
});

describe("55-F7A HTTP-Meldung bei > 20.000 Einträgen", () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, laden, daten, modul, B, kontoSchreiben, ablageSchluessel, token;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w31-f7a-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    modul = await import("../server/funktionen/altplan.mjs");
    B = await import("../server/lib/bestand.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    const b = makeGrossbetrieb(5);
    await B.bestandSchreiben(laden(), "w31-f7a", { version: 9, mandanten: [b] }, { durch: "Pruefung" });
    await kontoSchreiben(laden(), ablageSchluessel("W31F-LLLL-0001"), {
      name: "leitung p0000", bestand: "w31-f7a", rolle: "leitung", person: "p0000", betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z",
    });
    const login = await daten(new Request(`http://${WIRT}/api/anmelden`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": "10.31.0.1" },
      body: JSON.stringify({ zugangscode: "W31F-LLLL-0001" }),
    }), {});
    token = (await login.json()).token;
  }, 60_000);

  afterAll(async () => {
    delete process.env.CENTRIC_ALTPLAN_VORSCHAU;
    await rm(wurzel, { recursive: true, force: true });
  });

  it("liefert HTTP 400 mit Hinweis auf bereichsweisen Import bei > 20.000 Diensten", async () => {
    const tabelle = [
      ["Personalnummer", "Datum", "Dienst"],
      ...Array.from({ length: ALTPLAN_GRENZEN.gesamtZeilen + 1 }, () => ["100001", "04.11.2026", "F"]),
    ];
    const res = await modul.default(new Request(`http://${WIRT}/api/altplan-vorschau`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": "10.31.0.2" },
      body: JSON.stringify({ tabelle }),
    }), {});
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.text).toContain("Bei > 20.000 Einträgen je Bereich/Abteilung importieren");
  });
});
