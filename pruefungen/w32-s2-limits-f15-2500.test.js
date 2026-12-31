// zeit-ok: feste Uhr für deterministische Wave-32-S2-Skalierungsprüfung (>= 2.500 MA / 200.000 PT)
/* ==========================================================================
   W32-S2 — Skalierung auf >= 2.500 MA × 62 Tage & 200.000 PT/Zellen

   Prüft:
   1. engine/aenderungen.mjs: AENDERUNGEN_GRENZEN.personen = 3.000 (tage = 62, ereignisse = 5.000),
      planZellen/planAenderungen/zellenGueltig bei 2.500 & 3.000 MA × 62 d, Abwesenheiten ausgeblendet,
      3.001 MA fail-closed.
   2. aenderungsstand.mjs: STAND_ZELLEN_VOLL_MAX = 200.000 (STAND_ZELLEN_MAX = 30.000, eigen = 62,
      STAND_JSON_BYTES_MAX = 512 kB), verlustfreier RLE-Roundtrip <= 512 kB bei 2.500 × 62 = 155.000 Zellen
      (Block-, Wechsel-, >52-Dienste- und UUID-Szenario) sowie 3.000 × 62 = 186.000 Zellen;
      eigen bleibt <= 1 Person / 62 Zellen; Manipulation & > 512 kB fail-closed.
   3. F4 / F11 / F12 (leitstand-hinweise.mjs + leitstand-fakten.mjs):
      LEITSTAND_GRENZE.personenTage = 200.000 (ereignisse = 200 unverändert),
      2.500 MA deterministisch ohne PII, exakte 200.000/200.001-Grenze fail-closed ("aufwand"),
      nichtBewertet ehrlich, leitstandFaktenquelle / leitstandStapel / leitstandMitDispatcher.
   4. F13 (erfuellungsbericht.mjs + planvorschlag-fakten.mjs):
      BERICHT_GRENZE.personenTage = 200.000, 2.500 MA × 31 d (= 77.500 PT) durchgängig,
      Vorgaben je Monat, Variantenvergleich, Kennzahlen, Dispatcher-Brücke (E-17 fail-closed & aktiv), 0 PII.
   5. F15 (faktenpaket.mjs baueF15Kompakt + aenderungsuebersicht.mjs + rechenkern.mjs):
      2.500 MA × 62 d End-to-End mit RLE-Stand, verlustfreies Faktenpaket für alle <= 200 aenderung.art-Fakten
      (420 <= FAKTEN_MAX = 500), 0 unveränderte Personen, Schutz-Entkopplung, Kürzungshinweis ab 201,
      Überlauf > 500 fail-closed (KI_EINGABE).
   6. gateway/limits.mjs: LIMITS_SPEICHER_GRENZEN = { betriebe: 5000, personen: 30000, gleich: 30000 },
      Sicherheitsgrenzen unverändert, 20 Betriebe / 7.390 MA ok, 30.000 eindeutige Personen & Anfragen ok,
      30.001ste fail-closed (zu_viele_personen / zu_viele_anfragen).

   Aufruf: npx vitest run pruefungen/w32-s2-limits-f15-2500.test.js --maxWorkers=2
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { performance } from "node:perf_hooks";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";
import {
  planZellen,
  planAenderungen,
  zellenGueltig,
  AENDERUNGEN_GRENZEN,
  AENDERUNGEN_VERSION,
  AenderungenEingabeFehler,
} from "../server/lib/engine/aenderungen.mjs";
import {
  standSchreiben,
  standLesen,
  standFuerAuskunft,
  standSchluessel,
  STAND_ZELLEN_MAX,
  STAND_ZELLEN_VOLL_MAX,
  STAND_ZELLEN_EIGEN_MAX,
  STAND_JSON_BYTES_MAX,
} from "../server/lib/aenderungsstand.mjs";
import {
  LEITSTAND_GRENZE,
  LEITSTAND_SCHWELLEN,
  wochenbriefing,
  fruehwarnungen,
  abschlussPruefliste,
} from "../server/lib/leitstand-hinweise.mjs";
import {
  leitstandKennzahlenGeprueft,
  leitstandFaktenquelle,
  leitstandStapel,
  leitstandMitDispatcher,
} from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { erfuellungsbericht, BERICHT_GRENZE } from "../server/lib/engine/erfuellungsbericht.mjs";
import {
  planvorschlagVorgabenJeMonat,
  planvorschlagVorgabenUeberMonate,
  planvorschlagVariantenVergleich,
  planvorschlagKennzahlenGeprueft,
  planvorschlagFaktenquelle,
  planvorschlagMitDispatcher,
} from "../server/lib/intelligence/funktionen/planvorschlag-fakten.mjs";
import { aenderungsuebersicht } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { vergleichImLauf } from "../server/lib/intelligence/funktionen/aenderungs-kontext.mjs";
import { faktenpaketBilden, FAKTEN_MAX } from "../server/lib/intelligence/faktenpaket.mjs";
import { faktenquelleErzeugen, rechnen, AENDERUNG_FAKTEN_MAX } from "../server/lib/engine/rechenkern.mjs";
import { pruefeFaktenpaket } from "../server/lib/intelligence/schemas.mjs";
import {
  Limits,
  LIMITS_SPEICHER_GRENZEN,
  EINGABE_GRENZEN,
  FUNKTIONS_TOKEN_LIMITS,
} from "../server/lib/intelligence/gateway/limits.mjs";

vi.setConfig({ testTimeout: 60_000 });

const JETZT = "2026-12-10T10:00:00.000Z";
const HEUTE = "2026-12-10";
const YM = "2026-12";
const ZR62 = { von: "2026-10-01", bis: "2026-12-01" };
const AN = { prozess: () => "an", laufzeit: () => "an" };
const SCHLUESSEL = Uint8Array.from({ length: 32 }, (_, i) => (i * 17 + 42) & 0xff);
const VERSIONEN = { engine: "e1", regelstand: "2026-12", tarifstand: "2026-12" };
const RAUM = "raum-w32-s2";
const SITZUNG_LT = { rolle: "leitung", person: "p0000", bestand: RAUM, betrieb: 0, mandantId: "m-w32" };
const SITZUNG_PL = { rolle: "planer", person: "p0001", bestand: RAUM, betrieb: 0, mandantId: "m-w32" };
const KENN = { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true };
const PII_RE = /pers-geheim-|Vorname\d|Nachname\d|@example\.invalid/;

beforeAll(() => {
  vi.useFakeTimers({ now: new Date(JETZT), toFake: ["Date"] }); // zeit-ok: feste Uhr der Prüfung
});
afterAll(() => {
  vi.useRealTimers();
});

const je = (n) => ({ mo_do: n, fr: n, sa: n, so: n });

function speicher() {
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
}

function makeBetrieb(anzahl, { dienstartenZahl = 3, abweichungen = {}, abwesenheiten = [], mitBedarf = false, idPrefix = "p" } = {}) {
  const dienstarten = dienstartenZahl === 3
    ? [
        { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30, mindest: je(mitBedarf ? 10 : 0), mindestQual: {} },
        { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", pause: 30, mindest: je(mitBedarf ? 5 : 0), mindestQual: {} },
        { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, nacht: true, mindest: je(mitBedarf ? 5 : 0), mindestQual: {} },
      ]
    : Array.from({ length: dienstartenZahl }, (_, i) => ({
        id: `D${i + 1}`,
        kurz: `D${i + 1}`,
        name: `Dienst${i + 1}`,
        start: `${String((6 + (i % 12)) % 24).padStart(2, "0")}:00`,
        ende: `${String((14 + (i % 12)) % 24).padStart(2, "0")}:00`,
        pause: 30,
        mindest: je(0),
        mindestQual: {},
      }));
  const personen = Array.from({ length: anzahl }, (_, i) => ({
    id: `${idPrefix}${String(i).padStart(4, "0")}`,
    personalnummer: String(200000 + i),
    vorname: `Vorname${i}`,
    nachname: `Nachname${i}`,
    email: `ma${i}@example.invalid`,
    rolle: i === 0 ? "leitung" : i === 1 ? "planer" : "mitarbeiter",
    bereich: `e${i % 10}`,
    eintritt: "2020-01-01",
    wochenstunden: 38.5,
    imSchichtdienst: true,
    status: "aktiv",
    qualifikationen: [],
    qualNachweise: [],
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e${i % 10}` }],
  }));
  return {
    id: "m-w32",
    name: "SkalierungsklinikW32",
    bundesland: "NW",
    status: "aktiv",
    planVeroeffentlichtBis: "2027-03-31",
    einheiten: Array.from({ length: 10 }, (_, i) => ({ id: `e${i}`, name: `Station ${i + 1}` })),
    qualifikationen: [{ id: "qx", name: "Pflichtnachweis", gueltigMonate: 12 }],
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 3 },
    dienstarten,
    personen,
    abweichungen,
    abwesenheiten,
    anfragen: [],
    einstempeln: {},
    erfassung: {},
  };
}

function makeStand(anzahlPersonen, zellenFn, { ids = null, diensteExtra = {} } = {}) {
  const personen = ids || Array.from({ length: anzahlPersonen }, (_, i) => `p${String(i).padStart(4, "0")}`);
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
}

function makeLeitstandBetrieb(anzahlMa, tageSpanne = 31, { befuellt = true, bedarfF = 500 } = {}) {
  const m = baueLeerenBetrieb({
    name: "LeitstandW32",
    branche: "pflege",
    email: "leitstand@example.invalid",
    land: "HE",
    raum: RAUM,
  }).mandanten[0];
  m.id = "m-w32";
  m.status = "aktiv";
  m.einheiten = Array.from({ length: 20 }, (_, i) => ({ id: `e${i}`, name: `Bereich ${i + 1}` }));
  m.qualifikationen = [{ id: "qx", name: "Nachweis Pflicht", gueltigMonate: 12 }];
  m.dienstarten = m.dienstarten.map((d) => ({
    ...d,
    mindest: je(d.id === "F" ? bedarfF : d.id === "S" ? 40 : d.id === "N" ? 30 : 0),
    mindestQual: {},
  }));
  const basisPerson = {
    vorname: "Vorname0",
    nachname: "Nachname0",
    email: "ma0@example.invalid",
    eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: "e0", ab: "2020-01-01" }],
    wochenstunden: 38.5,
    status: "aktiv",
    qualifikationen: [],
    qualNachweise: [],
  };
  m.personen = Array.from({ length: anzahlMa }, (_, i) => (
    befuellt
      ? {
          id: `pers-geheim-${i}`,
          vorname: `Vorname${i}`,
          nachname: `Nachname${i}`,
          email: `ma${i}@example.invalid`,
          eintritt: "2020-01-01",
          zugehoerigkeit: [{ einheitId: `e${i % 20}`, ab: "2020-01-01" }],
          wochenstunden: 38.5,
          status: "aktiv",
          qualifikationen: i % 5 === 0 ? ["qx"] : [],
          qualNachweise: i % 5 === 0 ? [{ qualId: "qx", ablauf: addDays(HEUTE, i % Math.max(1, tageSpanne)) }] : [],
        }
      : { ...basisPerson, id: `pers-geheim-${i}` }
  ));
  m.abweichungen = {};
  m.abwesenheiten = [];
  m.anfragen = [];
  m.einstempeln = {};
  m.erfassung = {};
  if (befuellt) {
    const start = "2026-12-01";
    const codes = ["F", "S", "N", "-", "-"];
    for (let i = 0; i < anzahlMa; i++) {
      const pid = `pers-geheim-${i}`;
      for (let t = 0; t < tageSpanne; t++) {
        if (t % 7 === (i % 7)) continue;
        m.abweichungen[`${pid}|${addDays(start, t)}`] = codes[(i + t) % codes.length];
      }
      if (i % 50 === 0) {
        m.anfragen.push({ id: `anf-${i}`, personId: pid, typ: i % 100 === 0 ? "tausch" : "urlaub", status: "offen", von: addDays(start, i % Math.max(1, tageSpanne)) });
      }
      if (i % 40 === 0) {
        m.abweichungen[`${pid}|2026-12-14`] = "N";
        m.abweichungen[`${pid}|2026-12-15`] = "F";
      }
    }
  }
  return m;
}

describe("W32-S2 (1) aenderungen.mjs >= 3.000 MA", () => {
  it("hebt AENDERUNGEN_GRENZEN.personen auf 3.000 an (tage=62, ereignisse=5.000 unverändert)", () => {
    expect(Object.isFrozen(AENDERUNGEN_GRENZEN)).toBe(true);
    expect(AENDERUNGEN_GRENZEN).toEqual({ tage: 62, personen: 3000, ereignisse: 5000 });
  });

  it("rechnet planZellen, zellenGueltig und planAenderungen bei 2.500 & 3.000 MA × 62 d und weist 3.001 MA fail-closed ab", () => {
    const b2500Alt = makeBetrieb(2500, { abweichungen: { "p0001|2026-10-05": "F", "p2499|2026-11-30": "S" } });
    const b2500Neu = makeBetrieb(2500, {
      abweichungen: { "p0001|2026-10-05": "S", "p1250|2026-10-15": "N" },
      abwesenheiten: [{ id: "ab1", personId: "p0002", von: "2026-10-10", bis: "2026-10-14", art: "krank", grund: "Geheim" }],
    });
    const z2500 = planZellen(b2500Alt, { ...ZR62, heute: HEUTE });
    expect(z2500.personen).toHaveLength(2500);
    expect(z2500.personen.length * 62).toBe(155_000);
    expect(zellenGueltig(z2500)).toBe(true);

    const diff2500 = planAenderungen(b2500Alt, b2500Neu, { ...ZR62, heute: HEUTE });
    expect(diff2500.zaehler).toEqual({ neu: 1, geaendert: 1, entfernt: 1 });
    expect(diff2500.gekuerzt).toBe(false);
    expect(JSON.stringify(diff2500).toLowerCase()).not.toMatch(/krank|geheim/);

    const b3000Alt = makeBetrieb(3000);
    const b3000Neu = makeBetrieb(3000, { abweichungen: { "p2999|2026-12-01": "N" } });
    const diff3000 = planAenderungen(b3000Alt, b3000Neu, { ...ZR62, heute: HEUTE });
    expect(diff3000.zaehler).toEqual({ neu: 1, geaendert: 0, entfernt: 0 });
    expect(diff3000.gekuerzt).toBe(false);

    // > 5.000 Ereignisse wird weiter gekappt
    const abw5100 = Object.fromEntries(Array.from({ length: 5100 }, (_, i) => [
      `p${String(i % 2550).padStart(4, "0")}|${addDays(ZR62.von, Math.floor(i / 2550))}`,
      "F",
    ]));
    const diffVoll = planAenderungen(b3000Alt, makeBetrieb(3000, { abweichungen: abw5100 }), { ...ZR62, heute: HEUTE });
    expect(diffVoll.ereignisse).toHaveLength(5000);
    expect(diffVoll.gekuerzt).toBe(true);

    // 3.001 MA fail-closed
    expect(() => planZellen(makeBetrieb(3001), { ...ZR62, heute: HEUTE })).toThrow(AenderungenEingabeFehler);
    expect(zellenGueltig({ ...z2500, personen: Array.from({ length: 3001 }, (_, i) => `p${i}`) })).toBe(false);
  });
});

describe("W32-S2 (2) aenderungsstand.mjs >= 200.000 Zellen & RLE <= 512 kB bei 2.500 × 62", () => {
  const kopf = { raum: RAUM, person: "p0000", betrieb: "m-w32", art: "voll" };

  it("hält Konstanten sauber (voll = 200.000, raw = 30.000, eigen = 62, json = 512 kB)", () => {
    expect(STAND_ZELLEN_MAX).toBe(30_000);
    expect(STAND_ZELLEN_VOLL_MAX).toBe(200_000);
    expect(STAND_ZELLEN_EIGEN_MAX).toBe(62);
    expect(STAND_JSON_BYTES_MAX).toBe(512 * 1024);
  });

  it("rundet 2.500 × 62 = 155.000 Zellen verlustfrei und strikt <= 512 kB (Block, Wechsel, >52 Dienste, UUID-IDs)", async () => {
    const st = speicher();
    const t0 = performance.now();

    // 1. Realistisches Blockmodell (5 Tage Dienst / 2 Tage frei)
    const block = makeStand(2500, (pi, di) => (di % 7 < 5 ? (["F", "S", "N"][(pi + Math.floor(di / 7)) % 3]) : ""));
    expect(await standSchreiben(st, kopf, block, 1_000_000)).toBe(true);
    const blockRoh = st.m.get(standSchluessel(RAUM, "p0000"));
    const blockBytes = Buffer.byteLength(JSON.stringify(blockRoh), "utf8");
    expect(blockRoh.kodierung).toBe("rle-1");
    expect(blockBytes).toBeLessThanOrEqual(STAND_JSON_BYTES_MAX);
    expect((await standLesen(st, kopf, 1_000_000 + 1000)).zellen).toEqual(block);

    // 2. Worst-Case: täglich wechselnde Dienste (keine Nachbarwiederholungen)
    const wechsel = makeStand(2500, (pi, di) => (["F", "S", "N", ""][(pi + di) % 4]));
    expect(await standSchreiben(st, kopf, wechsel, 2_000_000)).toBe(true);
    const wechselRoh = st.m.get(standSchluessel(RAUM, "p0000"));
    const wechselBytes = Buffer.byteLength(JSON.stringify(wechselRoh), "utf8");
    expect(wechselRoh.kodierung).toBe("rle-1");
    expect(wechselBytes).toBeLessThanOrEqual(STAND_JSON_BYTES_MAX);
    expect((await standLesen(st, kopf, 2_000_000 + 1000)).zellen).toEqual(wechsel);

    // 3. > 52 verschiedene Dienstarten (Escape-Kodierung ~idx;) im 5-Tage-Block über 2.500 × 62
    const dienste65 = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`D${i}`, { kurz: `D${i}`, beginn: "06:00", ende: "14:00" }]));
    const multi = makeStand(2500, (pi, di) => (di % 7 < 5 ? `D${(pi + Math.floor(di / 7)) % 65}` : ""), { diensteExtra: dienste65 });
    expect(await standSchreiben(st, kopf, multi, 3_000_000)).toBe(true);
    const multiRoh = st.m.get(standSchluessel(RAUM, "p0000"));
    const multiBytes = Buffer.byteLength(JSON.stringify(multiRoh), "utf8");
    expect(multiBytes).toBeLessThanOrEqual(STAND_JSON_BYTES_MAX);
    expect((await standLesen(st, kopf, 3_000_000 + 1000)).zellen).toEqual(multi);

    // 4. UUID-lange Personenkennungen (36 Zeichen) bei 2.500 × 62
    const uuids = Array.from({ length: 2500 }, (_, i) => `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    const uuidStand = makeStand(2500, (pi, di) => (di % 2 === pi % 2 ? "F" : "S"), { ids: uuids });
    expect(await standSchreiben(st, kopf, uuidStand, 4_000_000)).toBe(true);
    const uuidRoh = st.m.get(standSchluessel(RAUM, "p0000"));
    const uuidBytes = Buffer.byteLength(JSON.stringify(uuidRoh), "utf8");
    expect(uuidBytes).toBeLessThanOrEqual(STAND_JSON_BYTES_MAX);
    expect((await standLesen(st, kopf, 4_000_000 + 1000)).zellen).toEqual(uuidStand);

    // 5. 3.000 × 62 = 186.000 Zellen (<= 200.000)
    const maxStand = makeStand(3000, (pi, di) => (di % 7 < 5 ? ((pi + di) % 2 ? "F" : "S") : ""));
    expect(await standSchreiben(st, kopf, maxStand, 5_000_000)).toBe(true);
    const maxRoh = st.m.get(standSchluessel(RAUM, "p0000"));
    const maxBytes = Buffer.byteLength(JSON.stringify(maxRoh), "utf8");
    expect(maxBytes).toBeLessThanOrEqual(STAND_JSON_BYTES_MAX);
    expect((await standLesen(st, kopf, 5_000_000 + 1000)).zellen).toEqual(maxStand);

    const ms = performance.now() - t0;
    console.log(`W32-S2 RLE-Bytes: block=${blockBytes}, wechsel=${wechselBytes}, dienste65=${multiBytes}, uuid=${uuidBytes}, 3000x62=${maxBytes}, totalMs=${ms.toFixed(1)}`);

    // Auskunft liefert weiter nur Metadaten ohne Zellen
    expect(await standFuerAuskunft(st, RAUM, "p0000", "m-w32", 5_000_000 + 1000)).toMatchObject({ art: "voll" });
  });

  it("wahrt eigen <= 1 Person / 62 Zellen, 512-kB-Deckel und fail-closed bei Manipulation", async () => {
    const st = speicher();
    const eigenKopf = { raum: RAUM, person: "p0001", betrieb: "m-w32", art: "eigen" };
    const eigenOk = makeStand(1, (_pi, di) => (di % 2 === 0 ? "F" : ""), { ids: ["p0001"] });
    expect(await standSchreiben(st, eigenKopf, eigenOk, 1_000_000)).toBe(true);
    expect(st.m.get(standSchluessel(RAUM, "p0001")).kodierung).toBeUndefined();
    const zweiPersonen = makeStand(2, () => "F");
    expect(await standSchreiben(st, eigenKopf, zweiPersonen, 1_000_000)).toBe(false);

    // 3.001 Personen fail-closed vor setJSON
    const zuGross = makeStand(3001, () => "F");
    const callsVor = st.setCalls;
    expect(await standSchreiben(st, kopf, zuGross, 1_000_000)).toBe(false);
    expect(st.setCalls).toBe(callsVor);

    // > 512 kB durch viele lange Dienste und Personen-IDs fail-closed
    const langeIds = Array.from({ length: 2500 }, (_, i) => `person-mit-sehr-langer-kennung-uuid-${String(i).padStart(4, "0")}`);
    const dienste = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [
      `dienst-${String(i).padStart(3, "0")}-lang`,
      { kurz: `D${i}`, beginn: "06:00", ende: "14:00" },
    ]));
    const dIds = Object.keys(dienste);
    const riesig = {
      version: AENDERUNGEN_VERSION,
      von: ZR62.von,
      bis: ZR62.bis,
      personen: langeIds,
      zellen: Object.fromEntries(langeIds.map((pid, pi) => [pid, Array.from({ length: 62 }, (_, di) => dIds[(pi * 31 + di * 7) % dIds.length])])),
      dienste,
    };
    expect(await standSchreiben(st, kopf, riesig, 1_000_000)).toBe(false);
    expect(st.setCalls).toBe(callsVor);

    // Manipulation der Palette / Zeilen / Übergröße > 200.000
    const gueltig = makeStand(600, () => "F");
    expect(await standSchreiben(st, kopf, gueltig, 1_000_000)).toBe(true);
    const roh = st.m.get(standSchluessel(RAUM, "p0000"));
    st.m.set(standSchluessel(RAUM, "p0000"), { ...roh, zellen: { ...roh.zellen, zeilen: { ...roh.zellen.zeilen, p0000: "63A" } } });
    expect(await standLesen(st, kopf, 1_000_000 + 1000)).toBeNull();
  });
});

describe("W32-S2 (3) F4 / F11 / F12 >= 200.000 PT", () => {
  it("setzt LEITSTAND_GRENZE.personenTage = 200.000 bei unverändertem ereignisse = 200", () => {
    expect(Object.isFrozen(LEITSTAND_GRENZE)).toBe(true);
    expect(LEITSTAND_GRENZE).toEqual({ personenTage: 200_000, ereignisse: 200 });
    expect(2500 * 56).toBeLessThanOrEqual(LEITSTAND_GRENZE.personenTage);
    expect(2500 * 62).toBeLessThanOrEqual(STAND_ZELLEN_VOLL_MAX);
  });

  it("rechnet F4, F11, F12 und leitstand-fakten bei 2.500 MA × 31 d (= 77.500 PT) deterministisch und ohne PII", async () => {
    const m = makeLeitstandBetrieb(2500, 31, { bedarfF: 500 });
    const f4 = wochenbriefing(m, HEUTE);
    const f11 = fruehwarnungen(m, HEUTE);
    const f12 = abschlussPruefliste(m, YM);

    for (const [name, res] of [["F4", f4], ["F11", f11], ["F12", f12]]) {
      expect(res.ok, name).toBe(true);
      expect(JSON.stringify(res), `${name} PII`).not.toMatch(PII_RE);
    }
    expect(f11.nichtBewertet).toEqual(["ueberstundengrenze"]);
    expect(f12.nichtBewertet).toEqual(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]);
    expect(f11.ereignisse.some((e) => e.art === "unterdeckung")).toBe(true);
    expect(f11.ereignisse.some((e) => e.art === "ruhezeit")).toBe(true);
    expect(f11.ereignisse.some((e) => e.art === "nachweisablauf")).toBe(true);

    // leitstand-fakten: Kennzahlen, Faktenquelle, Stapel & Dispatcher
    const k11 = leitstandKennzahlenGeprueft("F11", m, HEUTE, YM);
    expect(k11.length).toBeGreaterThan(0);
    expect(leitstandFaktenquelle(HEUTE)({ funktion: "F11", sicht: m, zeitraum: { von: HEUTE, bis: "2026-12-31" } })).toEqual(k11);
    const stapel = leitstandStapel(m, HEUTE, ["F4", "F11", "F12"]);
    expect(stapel.map((x) => x.funktion)).toEqual(["F4", "F11", "F12"]);

    const disp = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => ({
        ok: true,
        modus: "gemini_gateway",
        ergebnis: {
          status: "fertig",
          ergebnis: { text: "Zusammenfassung der offenen Prüfpunkte; Zuschlagszuordnung nicht bewertet." },
          kennzeichnung: KENN,
        },
      })),
    };
    const mitD = await leitstandMitDispatcher({
      dispatcher: disp,
      sitzung: SITZUNG_LT,
      funktion: "F12",
      sicht: m,
      rohMandant: m,
      zeitraum: { von: "2026-12-01", bis: "2026-12-31" },
      heute: HEUTE,
    });
    expect(mitD.ok).toBe(true);
    expect(mitD.zusammenfassung.verfuegbar).toBe(true);
    expect(disp.ausfuehren).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mitD)).not.toMatch(PII_RE);
  });

  it("wahrt exakte 200.000-PT-Grenze (200.001 fail-closed 'aufwand') für F4, F11 und F12", () => {
    const faelle = [
      ["F4", LEITSTAND_SCHWELLEN.briefingTage, (m) => wochenbriefing(m, HEUTE)],
      ["F11", LEITSTAND_SCHWELLEN.unterdeckungTage + 1, (m) => fruehwarnungen(m, HEUTE)],
      ["F12", 31, (m) => abschlussPruefliste(m, YM)],
    ];
    for (const [name, tage, fn] of faelle) {
      const maxOk = Math.floor(LEITSTAND_GRENZE.personenTage / tage);
      const minFail = maxOk + 1;
      expect(fn(makeLeitstandBetrieb(maxOk, 1, { befuellt: false })).ok, `${name} maxOk=${maxOk}`).toBe(true);
      expect(fn(makeLeitstandBetrieb(minFail, 1, { befuellt: false })), `${name} minFail=${minFail}`).toEqual({ ok: false, grund: "aufwand" });
    }
  });
});

describe("W32-S2 (4) F13 Planvorschlag & Varianten bei 2.500 MA × 31 d (= 77.500 PT)", () => {
  it("erfuellungsbericht & planvorschlag-fakten laufen durchgängig ohne PII (E-17 fail-closed und aktiv)", async () => {
    expect(BERICHT_GRENZE.personenTage).toBe(200_000);
    const m = makeBetrieb(2500, { mitBedarf: true });
    const ergebnisLeer = {
      status: "ok",
      ym: YM,
      startwert: 1,
      gesetzt: [],
      offen: Array.from({ length: 31 }, (_, t) => {
        const datum = `${YM}-${String(t + 1).padStart(2, "0")}`;
        return [
          { datum, dienstId: "F", fehlt: 10, qualFehlt: false, quoteFehlt: false, ursache: "keinPersonal" },
          { datum, dienstId: "S", fehlt: 5, qualFehlt: false, quoteFehlt: false, ursache: "keinPersonal" },
          { datum, dienstId: "N", fehlt: 5, qualFehlt: false, quoteFehlt: false, ursache: "keinPersonal" },
        ];
      }).flat(),
      abweichungen: {},
      rang: { gesetz: 0, besetzung: 93, muss: 0, soll: 0, verteilung: null, stabilitaet: 0 },
      verteilung: null,
    };
    const bericht = erfuellungsbericht(m, ergebnisLeer);
    expect(bericht.ok).toBe(true);
    expect(JSON.stringify(bericht)).not.toMatch(PII_RE);

    const vm = planvorschlagVorgabenJeMonat(bericht, { ym: YM });
    expect(vm.verfuegbar).toBe(true);
    const multi = planvorschlagVorgabenUeberMonate([bericht]);
    expect(multi.gesamt.monateVerfuegbar).toBe(1);

    const varVergleich = planvorschlagVariantenVergleich(bericht, [
      { schluessel: "wunschnah", bericht },
      { schluessel: "stabil", bericht },
    ], { ym: YM });
    expect(varVergleich.vergleichbar).toBe(true);
    expect(varVergleich.verfuegbarAnzahl).toBe(3);

    const fakten = planvorschlagKennzahlenGeprueft(bericht, [{ schluessel: "wunschnah", bericht }]);
    expect(Array.isArray(fakten) && fakten.length > 0).toBe(true);
    expect(planvorschlagFaktenquelle(() => ({ bericht }))({ funktion: "F13" }).length).toBeGreaterThan(0);

    // E-17 gesperrt -> 0 Dispatcher-Aufrufe
    const disp = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => ({
        ok: true,
        modus: "gemini_gateway",
        ergebnis: {
          status: "fertig",
          ergebnis: { text: "Entwurf zum Variantenvergleich ohne Bewertung einzelner Personen." },
          kennzeichnung: KENN,
        },
      })),
    };
    const zu = await planvorschlagMitDispatcher({
      sitzung: SITZUNG_LT,
      bericht,
      varianten: [{ schluessel: "wunschnah", bericht }],
      ym: YM,
      freigegeben: true,
      planertextFreigegeben: false,
      rohMandant: m,
      dispatcher: disp,
    });
    expect(zu.e17Gesperrt).toBe(true);
    expect(zu.zusammenfassung).toBeNull();
    expect(disp.ausfuehren).toHaveBeenCalledTimes(0);

    const auf = await planvorschlagMitDispatcher({
      sitzung: SITZUNG_LT,
      bericht,
      varianten: [{ schluessel: "wunschnah", bericht }],
      ym: YM,
      freigegeben: true,
      planertextFreigegeben: true,
      rohMandant: m,
      dispatcher: disp,
    });
    expect(auf.ok).toBe(true);
    expect(auf.e17Gesperrt).toBe(false);
    expect(auf.zusammenfassung.verfuegbar).toBe(true);
    expect(disp.ausfuehren).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(auf)).not.toMatch(PII_RE);
  });
});

describe("W32-S2 (5) F15 baueF15Kompakt() verlustfrei bei 2.500 MA × 62 d", () => {
  it("rundet 2.500 × 62 RLE-Stand -> aenderungsuebersicht -> faktenpaketBilden verlustfrei (420 <= 500)", async () => {
    const abwAlt = {};
    for (let i = 0; i < 2500; i++) {
      abwAlt[`p${String(i).padStart(4, "0")}|2026-10-01`] = `D${(i % 10) + 1}`;
    }
    const bAlt = makeBetrieb(2500, { dienstartenZahl: 60, abweichungen: abwAlt });
    const abwNeu = { ...abwAlt };
    for (let i = 0; i < AENDERUNG_FAKTEN_MAX; i++) {
      abwNeu[`p${String(i).padStart(4, "0")}|2026-10-02`] = `D${(i % 10) + 1}`;
    }
    const bNeu = makeBetrieb(2500, { dienstartenZahl: 60, abweichungen: abwNeu });

    // RLE-Speicher-Roundtrip über 2.500 × 62
    const vorherZellen = planZellen(bAlt, { ...ZR62, heute: HEUTE });
    const st = speicher();
    const kopf = { raum: RAUM, person: "p0001", betrieb: "m-w32", art: "voll" };
    expect(await standSchreiben(st, kopf, vorherZellen, 1_000_000)).toBe(true);
    const geladen = await standLesen(st, kopf, 1_000_000 + 1000);
    expect(Buffer.byteLength(JSON.stringify(st.m.get(standSchluessel(RAUM, "p0001"))), "utf8")).toBeLessThanOrEqual(STAND_JSON_BYTES_MAX);
    expect(geladen.zellen).toEqual(vorherZellen);

    let beobachtetesPaket = null;
    const gateway = {
      ausfuehren: vi.fn(async (sitz, anfr) => {
        const { paket } = await faktenpaketBilden({
          sitzung: sitz,
          ladeBestand: async () => ({ version: 1, mandanten: [bNeu] }),
          funktion: "F15",
          eingabe: anfr.eingabe,
          kontext: "w32-f15-2500x62",
          aliasSchluessel: SCHLUESSEL,
          versionen: VERSIONEN,
          faktenquelle: faktenquelleErzeugen({ heute: HEUTE, vergleich: vergleichImLauf }),
        });
        beobachtetesPaket = paket;
        return {
          status: "fertig",
          kennzeichnung: KENN,
          ergebnis: { text: "Zweihundert Planänderungen im Zeitraum berechnet." },
        };
      }),
    };

    const t0 = performance.now();
    const res = await aenderungsuebersicht({
      sitzung: SITZUNG_PL,
      anfrage: { zeitraum: ZR62 },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 1, mandanten: [bNeu] }),
      ladeStand: async () => geladen,
      gateway,
      schalter: AN,
      funktionenFreigegeben: ["F15"],
    });
    const f15Ms = performance.now() - t0;
    console.log(`W32-S2 F15 2500x62 E2E: ${f15Ms.toFixed(1)} ms, fakten=${beobachtetesPaket?.fakten?.length ?? "null"}`);
    expect(res.status).toBe("ok");
    expect(res.zaehler).toEqual({ neu: AENDERUNG_FAKTEN_MAX, geaendert: 0, entfernt: 0 });
    expect(gateway.ausfuehren).toHaveBeenCalledTimes(1);
    expect(pruefeFaktenpaket(beobachtetesPaket).ok).toBe(true);
    expect(beobachtetesPaket.fakten).toHaveLength(420);
    expect(beobachtetesPaket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(beobachtetesPaket.fakten.filter((f) => f.feld === "aenderung.art")).toHaveLength(AENDERUNG_FAKTEN_MAX);
    expect(beobachtetesPaket.fakten.filter((f) => f.feld === "person.vorhanden")).toHaveLength(AENDERUNG_FAKTEN_MAX);
    expect(beobachtetesPaket.fakten.filter((f) => f.feld === "dienstart.beginn")).toHaveLength(10);
    expect(beobachtetesPaket.fakten.filter((f) => f.feld === "dienstart.ende")).toHaveLength(10);
    expect(JSON.stringify(beobachtetesPaket)).not.toMatch(PII_RE);

    // > 200 Änderungen: aenderungsuebersicht behält alle 250 Ereignisse, Rechenkern kürzt auf 200 mit Hinweis
    const abw250 = { ...abwAlt };
    for (let i = 0; i < 250; i++) abw250[`p${String(i).padStart(4, "0")}|2026-10-03`] = "D1";
    const b250 = makeBetrieb(2500, { dienstartenZahl: 60, abweichungen: abw250 });
    let vergleich250 = null;
    const res250 = await aenderungsuebersicht({
      sitzung: SITZUNG_PL,
      anfrage: { zeitraum: ZR62 },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 1, mandanten: [b250] }),
      ladeStand: async () => geladen,
      gateway: {
        ausfuehren: vi.fn(async () => {
          vergleich250 = vergleichImLauf();
          return { status: "fertig", kennzeichnung: KENN, ergebnis: { text: "Viele Änderungen." } };
        }),
      },
      schalter: AN,
      funktionenFreigegeben: ["F15"],
    });
    expect(res250.ereignisse).toHaveLength(250);
    expect(vergleich250.personen.length).toBeLessThanOrEqual(AENDERUNG_FAKTEN_MAX + 1);
    const rk = rechnen(b250, { zeitraum: ZR62, heute: HEUTE, vergleich: vergleich250 });
    expect(rk.fakten.filter((f) => f.feld === "aenderung.art")).toHaveLength(AENDERUNG_FAKTEN_MAX);
    expect(rk.nichtBerechenbar.some((x) => x.berechnung === "aenderung.art" && /gekürzt/.test(x.grund))).toBe(true);

    // Schutz-Entkopplung & Überlauf > 500 bleiben fail-closed
    const schutz = await faktenpaketBilden({
      sitzung: SITZUNG_PL,
      ladeBestand: async () => ({ version: 1, mandanten: [bNeu] }),
      funktion: "F15",
      eingabe: { zeitraum: ZR62 },
      kontext: "w32-f15-schutz-2500",
      aliasSchluessel: SCHLUESSEL,
      versionen: VERSIONEN,
      modellOrt: "extern",
      faktenquelle: () => [
        { feld: "aenderung.art", person: "p0002", ref: "D1", datum: "2026-10-02", wert: "neu" },
        { feld: "aenderung.art", person: "p0003", ref: "D9", datum: "2026-10-02", wert: "neu", regel: { regelId: "keineNacht", pruefstatus: "geprueft" } },
      ],
    });
    expect(schutz.paket.fakten.filter((f) => f.feld === "aenderung.art")).toHaveLength(1);
    expect(schutz.paket.fakten.filter((f) => f.feld === "person.vorhanden")).toHaveLength(1);
    await expect(faktenpaketBilden({
      sitzung: SITZUNG_PL,
      ladeBestand: async () => ({ version: 1, mandanten: [bNeu] }),
      funktion: "F15",
      eingabe: { zeitraum: ZR62 },
      kontext: "w32-f15-ueberlauf-2500",
      aliasSchluessel: SCHLUESSEL,
      versionen: VERSIONEN,
      faktenquelle: () => Array.from({ length: 251 }, (_, i) => ({
        feld: "aenderung.art", person: `p${String(i).padStart(4, "0")}`, ref: "D1", datum: "2026-10-02", wert: "neu",
      })),
    })).rejects.toMatchObject({ code: "KI_EINGABE" });
  });
});

describe("W32-S2 (6) gateway/limits.mjs: personen = 30.000, gleich = 30.000", () => {
  it("hebt nur personen/gleich auf 30.000 an; betriebe=5.000 & Token-/Sicherheitsgrenzen bleiben strikt", () => {
    expect(Object.isFrozen(LIMITS_SPEICHER_GRENZEN)).toBe(true);
    expect(LIMITS_SPEICHER_GRENZEN).toEqual({ betriebe: 5000, personen: 30_000, gleich: 30_000 });
    expect(EINGABE_GRENZEN).toEqual({ klein: 20_000, mittel: 60_000, gross: 150_000 });
    expect(FUNKTIONS_TOKEN_LIMITS.F15).toEqual({ maxEingabeTokens: 20_000, maxAusgabeTokens: 2_000 });
  });

  it("akzeptiert 30.000 eindeutige Personen & Anfragen über 20 Betriebe und sperrt ab 30.001 fail-closed", () => {
    const t0 = Date.UTC(2027, 0, 15, 10, 0, 0);
    const lim = new Limits({
      jetzt: () => t0,
      tarifFuer: () => "max",
      grenzenFuer: () => ({ credits: 100_000, budgetMikroEuro: 100_000_000 }),
      tageslimitAnteil: 1,
      gesamtTagesCredits: 100_000,
      gesamtHartTagesCredits: 200_000,
      personJeStunde: { planer: 1000 },
      personJeTag: { planer: 1000 },
      parallelJeBetrieb: 100,
    });
    for (let i = 0; i < 30_000; i++) {
      const r = lim.reservieren({
        betrieb: `u${String((i % 20) + 1).padStart(2, "0")}`,
        person: `ma-${i}`,
        rolle: "planer",
        klasse: "B",
        tokens: 200,
        fingerprint: `fp-w32-${i}`,
        credits: 1,
        kostenMaxMikroEuro: 1,
      });
      expect(r.ok).toBe(true);
      if (r.ok) lim.abschliessen(r.beleg, { verbraucht: true, kostenMikroEuro: 1 });
    }
    expect(lim.betrieb.size).toBe(20);
    expect(lim.person.size).toBe(30_000);
    expect(lim.gleich.size).toBe(30_000);

    // 30.001ste eindeutige Person innerhalb des Zeitfensters -> zu_viele_personen
    const uebPerson = lim.reservieren({
      betrieb: "u01", person: "ma-30000", rolle: "planer", klasse: "B",
      tokens: 200, fingerprint: "fp-w32-30000", credits: 1, kostenMaxMikroEuro: 1,
    });
    expect(uebPerson).toEqual({ ok: false, code: "KI_LIMIT", grund: "zu_viele_personen" });

    // Bekannte Person mit 30.001stem eindeutigem Fingerprint -> zu_viele_anfragen
    const uebGleich = lim.reservieren({
      betrieb: "u01", person: "ma-0", rolle: "planer", klasse: "B",
      tokens: 200, fingerprint: "fp-w32-30001", credits: 1, kostenMaxMikroEuro: 1,
    });
    expect(uebGleich).toEqual({ ok: false, code: "KI_LIMIT", grund: "zu_viele_anfragen" });
  });
});
