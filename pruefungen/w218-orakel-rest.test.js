/* ==========================================================================
   N14-REST (docs/acc45/N14-ORAKEL.md, Abschnitt 7): 409 nach verlorenem Schreiben, Größengrenzen, abgebrochene
   Schreibvorgänge, weitere Rollen. Ausdrückliche Erwartungen statt Hash-Basis; die Basen aus W216/W218/W228 bleiben
   unberührt. Konflikt und Plattenausfall werden eingeschleust (vi.mock). Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/* konflikt: jeder Schreibversuch meldet „Stand veraltet“. ausfall(schluessel): die Ablage wirft beim Schreiben. */
const stoer = vi.hoisted(() => ({ konflikt: false, versuche: 0, ausfall: null }));
vi.mock("../server/lib/bestand.mjs", async (original) => {
  const o = await original();
  const mit = (f) => (...a) => (stoer.konflikt ? (stoer.versuche += 1, Promise.resolve({ ok: false, grund: "konflikt", streit: null })) : f(...a));
  return { ...o, bestandSchreiben: mit(o.bestandSchreiben), teileSchreiben: mit(o.teileSchreiben) };
});
vi.mock("../server/lib/ablage.mjs", async (original) => {
  const o = await original();
  return { ...o, getStore: (angabe) => {
    const s = o.getStore(angabe);
    const mit = (name) => async (k, ...a) => { if (stoer.ausfall?.(k)) throw new Error("eingeschleuster Plattenausfall"); return s[name](k, ...a); };
    return { ...s, set: mit("set"), setJSON: mit("setJSON"), delete: mit("delete") };
  } };
});

const LIMIT = 120000;
const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
process.env.TZ = "Europe/Berlin";
for (const k of Object.keys(process.env)) if (k.startsWith("CENTRIC_")) delete process.env[k];

let wurzel, zustand, laden, daten, B, S, G, sitzungAnlegen, nr = 0, raumNr = 0;

const person = (id, rolle, extra = {}) => ({ id, vorname: "V", nachname: id.toUpperCase(), rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2020-01-01", personalnummer: `9${id}`, email: "", qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const stempel = (tag, start, ende) => ({ start, startAm: `${tag}T05:00:00.000Z`, ...(ende ? { ende, endeAm: `${tag}T13:00:00.000Z` } : {}) });

function betrieb(id, pre) {
  const abweichungen = {}, einstempeln = {}, erfassung = {};
  const tag = (pid, t) => { abweichungen[`${pre}${pid}|${t}`] = "F"; einstempeln[`${pre}${pid}|${t}`] = stempel(t, "06:00", "14:00");
    erfassung[`${pre}${pid}|${t}`] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" }; };
  /* 2023-03 liegt jenseits der Frist der Plandaten (Löschlauf), die übrigen Monate sind jung. */
  for (const mon of ["2023-03", "2026-09", "2026-10", "2026-11"]) { tag("a1", `${mon}-02`); tag("a2", `${mon}-03`); }
  for (const t of ["2026-10-31", "2026-11-04", "2026-11-05", "2026-11-20", "2026-12-10"]) abweichungen[`${pre}a1|${t}`] = "F";
  abweichungen[`${pre}a2|2026-10-31`] = "N";
  return { id, name: `Haus ${id}`, status: "aktiv", bundesland: "BE", einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }], standorte: [],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [person(`${pre}l1`, "leitung"), person(`${pre}l2`, "leitung"), person(`${pre}p1`, "planer"), person(`${pre}a1`, "mitarbeiter"), person(`${pre}a2`, "mitarbeiter")],
    abweichungen, abwesenheiten: [], erfassung, einstempeln, anfragen: [], nachrichten: [], bestaetigungen: [], protokoll: [], monatsabschluss: {} };
}

/* ----------------------------------------------------------------- Anfragen */
async function ruf(pfad, token, methode = "POST", body, extra = {}) {
  nr += 1;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode,
    headers: { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.214.${Math.floor(nr / 250) % 250}.${nr % 250}`,
      authorization: `Bearer ${token}`, ...(methode === "GET" ? {} : { "content-type": "application/json" }), ...extra },
    ...(methode === "GET" ? {} : { body, duplex: "half" }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, d };
}
const api = (pfad, token, rumpf, methode = "POST") => ruf(pfad, token, methode, methode === "GET" ? undefined : JSON.stringify(rumpf));
const hole = async (token) => { const r = await api("bestand", token, null, "GET"); expect(r.status).toBe(200); return r.d; };

async function platte(raum) {
  const store = laden();
  const aus = { kern: await store.get(S.kernSchluessel(raum), { type: "json" }), journal: await store.get(B.journalSchluessel(raum), { type: "json" }) };
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  for (const k of blobs.map((x) => x.key).sort()) aus[k.slice(`scherbe:${raum}:`.length)] = await store.get(k, { type: "json" });
  return JSON.stringify(aus);
}

async function frisch() {
  vi.setSystemTime(new Date(JETZT));
  const raum = `n14r-${raumNr += 1}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb("m1", ""), betrieb("m2", "b")] }, { durch: "Pruefung" });
  const als = async (person, rolle, extra = {}) => (await sitzungAnlegen({ bestand: raum, name: "V", rolle, person, betrieb: 0, mandantId: "m1",
    einheit: rolle === "mitarbeiter" ? "e1" : null, ...extra }, 24 * 3600 * 1000)).token;
  return { raum, als, LT: await als("l1", "leitung"), MA: await als("a1", "mitarbeiter") };
}
const zelle = (k, alt, neu) => ({ feld: "abweichungen", k, alt, neu });
const teile = (g, extra) => ({ format: 1, epoche: g.teile.epoche, durch: "Pruefung", ...extra });
const stempel1 = () => ({ art: "start", clientEventId: "00000001-0000-4000-8000-000000000001",
  erfasstAm: new Date().toISOString(), gesendetAm: new Date().toISOString(), offline: false });
const korrektur = { personId: "a1", datum: "2026-11-02", start: "06:00", ende: "15:00", pause: 30, grund: "synthetische Korrektur" };
const antrag = { datum: "2026-11-02", start: "06:00", ende: "15:00", pause: 30, grund: "synthetisch" };
async function vollRumpf(token, aendern = (m) => { m.abweichungen["a1|2026-11-20"] = "N"; }) {
  const g = await hole(token);
  aendern(g.bestand.mandanten[0]);
  return { bestand: g.bestand, etag: g.etag };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-n14r-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-n14r-z-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-n14r-0123456789", CENTRIC_TEILSPEICHERUNG: "true" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  S = await import("../server/lib/scherben.mjs");
  G = (await import("../server/lib/teilweg.mjs")).TEILE_GRENZEN;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, LIMIT);
afterEach(() => { stoer.konflikt = false; stoer.versuche = 0; stoer.ausfall = null; });
afterAll(async () => {
  vi.useRealTimers();
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_TEILSPEICHERUNG"]) delete process.env[k];
  for (const o of [wurzel, zustand]) if (o) await rm(o, { recursive: true, force: true });
});

/* ------------------------------------------------- 409 nach verlorenem Schreiben */
const VERLOREN = {
  "voll-put": async (r) => { const x = await vollRumpf(r.LT); return () => api("bestand", r.LT, x, "PUT"); },
  "teilweg": async (r) => { const g = await hole(r.LT); return () => api("bestand/teile", r.LT, teile(g, { zellen: [zelle("a1|2026-11-20", "F", "N")] })); },
  "stempeln": async (r) => () => api("stempeln", r.MA, stempel1()),
  "stempel-korrektur": async (r) => () => api("stempel-korrektur", r.LT, korrektur),
  "korrektur-antrag": async (r) => () => api("korrektur-antrag", r.MA, antrag),
  "korrektur-entscheiden": async (r) => { const a = await api("korrektur-antrag", r.MA, antrag); expect(a.status).toBe(200);
    return () => api("korrektur-entscheiden", r.LT, { personId: "a1", datum: "2026-11-02", antragId: a.d.antrag.id, entscheidung: "genehmigt" }); },
  "zeit-bestaetigen": async (r) => () => api("zeit-bestaetigen", r.MA, { datum: "2026-11-04" }),
  "monatsabschluss": async (r) => () => api("monatsabschluss", r.LT, { aktion: "abschliessen", monat: "2026-10", trotzOffen: true }),
  /* übrige Serverwege (N14-REST Nachtrag): Selbstauskunft entscheiden, Krankmeldung */
  "selbstauskunft-entscheiden": async (r) => {
    const st = await api("zeit-bestaetigen", r.MA, { datum: "2026-11-04", start: null, ende: null, grund: "" });
    expect(st.status, JSON.stringify(st.d)).toBe(200);
    const bs = await B.bestandLesen(laden(), r.raum), id = bs.bestand.mandanten[0].erfassung["a1|2026-11-04"].selbstauskunft.id;
    return () => api("selbstauskunft-entscheiden", r.LT, { personId: "a1", datum: "2026-11-04", antragId: id, entscheidung: "genehmigt" }); },
  "krankmeldung": async (r) => () => api("krankmeldung", r.MA, { aktion: "melden", von: "2026-11-05", bis: "2026-11-06" }),
};

describe("N14-REST: 409, wenn jedes Schreiben verliert", () => {
  for (const [weg, bauen] of Object.entries(VERLOREN)) {
    it(weg, async () => {
      const r = await frisch(), anfrage = await bauen(r), vorher = await platte(r.raum);
      stoer.konflikt = true;
      const a = await anfrage();
      expect(stoer.versuche, "der Konflikt wurde wirklich eingeschleust").toBeGreaterThan(0);
      expect(a.status, JSON.stringify(a.d).slice(0, 300)).toBe(409);
      if (weg === "stempeln") { expect(a.d.code).toBe("STEMPEL_KONFLIKT"); expect(stoer.versuche).toBe(4); }
      expect(await platte(r.raum)).toBe(vorher);
    }, LIMIT);
  }
  it("Gegenprobe: ohne eingeschleusten Konflikt gehen Selbstauskunft und Krankmeldung durch (200)", async () => {
    for (const weg of ["selbstauskunft-entscheiden", "krankmeldung"]) {
      const r = await frisch(), a = await (await VERLOREN[weg](r))();
      expect(a.status, `${weg}: ${JSON.stringify(a.d).slice(0, 300)}`).toBe(200);
    }
  }, LIMIT);
});

/* --------------------------------------------------------------- Größengrenzen */
describe("N14-REST: Größengrenzen schreiben nichts", () => {
  const MB6 = 6 * 1024 * 1024;
  it("Voll-PUT über 6 MiB: 413, nach Angabe und nach tatsächlicher Länge", async () => {
    const r = await frisch(), vorher = await platte(r.raum);
    expect((await ruf("bestand", r.LT, "PUT", "{}", { "content-length": String(MB6 + 1) })).status).toBe(413);
    expect((await ruf("bestand", r.LT, "PUT", JSON.stringify({ fuell: "x".repeat(MB6) }))).status).toBe(413);
    expect(await platte(r.raum)).toBe(vorher);
  }, LIMIT);
  const TEILE = {
    "Zellenzahl": () => ({ zellen: Array.from({ length: G.zellen + 1 }, (_, i) => zelle(`a1|k${i}`, null, "F")) }),
    "Zellwert": () => ({ zellen: [zelle("a1|2026-11-20", "F", "x".repeat(G.zellwertBytes + 1))] }),
    "Kernfeld": (g) => ({ kern: { einstellungen: { basis: g.teile.versionen["kern:einstellungen"], wert: { x: "x".repeat(G.kernfeldBytes) } } } }),
    "Rumpf": () => ({ zellen: [zelle("a1|2026-11-20", "F", "N")], fuell: "x".repeat(G.rumpfBytes) }),
  };
  for (const [name, extra] of Object.entries(TEILE)) {
    it(`Teilweg ${name}: 413 TEILE_ZU_GROSS`, async () => {
      const r = await frisch(), g = await hole(r.LT), vorher = await platte(r.raum);
      const a = await api("bestand/teile", r.LT, teile(g, extra(g)));
      expect([a.status, a.d.code], JSON.stringify(a.d).slice(0, 300)).toEqual([413, "TEILE_ZU_GROSS"]);
      expect(await platte(r.raum)).toBe(vorher);
    }, LIMIT);
  }
});

/* ------------------------------------------------- abgebrochene Schreibvorgänge */
describe("N14-REST: abgebrochene Schreibvorgänge", () => {
  const abgerissen = () => new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"datum":"2026-')); c.error(new Error("Verbindung weg")); } });
  it("abgerissener Rumpf: kein Schreibweg ändert die Platte", async () => {
    const r = await frisch(), vorher = await platte(r.raum), status = {};
    for (const [weg, methode, token] of [["bestand", "PUT", r.LT], ["bestand/teile", "POST", r.LT], ["stempeln", "POST", r.MA],
      ["stempel-korrektur", "POST", r.LT], ["korrektur-antrag", "POST", r.MA], ["korrektur-entscheiden", "POST", r.LT],
      ["zeit-bestaetigen", "POST", r.MA], ["monatsabschluss", "POST", r.LT], ["loeschlauf", "POST", r.LT]]) {
      const a = await ruf(weg, token, methode, abgerissen());
      status[weg] = a.status;
      expect(await platte(r.raum), `${weg} (${a.status})`).toBe(vorher);
    }
    expect(status).toEqual({ "bestand": 400, "bestand/teile": 422, "stempeln": 400, "stempel-korrektur": 400, "korrektur-antrag": 400,
      "korrektur-entscheiden": 400, "zeit-bestaetigen": 422, "monatsabschluss": 400, "loeschlauf": 422 });
  }, LIMIT);

  const zweiMonate = async (r) => { const g = await hole(r.LT);
    return api("bestand/teile", r.LT, teile(g, { zellen: [zelle("a1|2026-11-20", "F", "N"), zelle("a1|2026-12-10", "F", "N")] })); };
  const werte = async (r) => { const a = (await B.bestandLesen(laden(), r.raum)).bestand.mandanten[0].abweichungen;
    return [a["a1|2026-11-20"], a["a1|2026-12-10"]]; };
  const versuchen = async (f) => { try { return (await f()).status; } catch { return 500; } };

  it("Ausfall vor dem Journal: der alte Stand gilt vollständig", async () => {
    const r = await frisch(), vorher = await platte(r.raum);
    stoer.ausfall = (k) => k === B.journalSchluessel(r.raum);
    expect(await versuchen(() => zweiMonate(r))).toBeGreaterThanOrEqual(500);
    stoer.ausfall = null;
    expect(await platte(r.raum)).toBe(vorher);
    expect(await werte(r)).toEqual(["F", "F"]);
  }, LIMIT);

  it("Ausfall zwischen zwei Monaten: Leser sehen den neuen Stand ganz, der nächste Schreiber schließt ab", async () => {
    const r = await frisch();
    stoer.ausfall = (k) => k.startsWith(`scherbe:${r.raum}:`) && k.endsWith("2026-12");
    expect(await versuchen(() => zweiMonate(r))).toBeGreaterThanOrEqual(500);
    stoer.ausfall = null;
    expect(await laden().get(B.journalSchluessel(r.raum), { type: "json" }), "Journal liegt").toBeTruthy();
    expect(await werte(r)).toEqual(["N", "N"]);
    const g = await hole(r.LT);
    expect((await api("bestand/teile", r.LT, teile(g, { zellen: [zelle("a1|2026-11-05", "F", "N")] }))).status).toBe(200);
    expect(await laden().get(B.journalSchluessel(r.raum), { type: "json" })).toBeFalsy();
    expect(await werte(r)).toEqual(["N", "N"]);
  }, LIMIT);
});

/* -------------------------------------------------------------- weitere Rollen */
describe("N14-REST: weitere Rollen", () => {
  const WEGE = async (r, token) => {
    const x = await vollRumpf(r.LT), g = await hole(r.LT);
    return [["lesen", () => api("bestand", token, null, "GET")], ["voll-put", () => api("bestand", token, x, "PUT")],
      ["teilweg", () => api("bestand/teile", token, teile(g, { zellen: [zelle("a1|2026-11-05", "F", "N")] }))],
      ["stempeln", () => api("stempeln", token, stempel1())], ["stempel-korrektur", () => api("stempel-korrektur", token, korrektur)],
      ["monatsabschluss", () => api("monatsabschluss", token, { aktion: "abschliessen", monat: "2026-10", trotzOffen: true })]];
  };
  /* lesen, voll-put, teilweg, stempeln, stempel-korrektur, monatsabschluss. Kunde schreibt wie die Leitung (rechte.mjs,
     SCHREIBEN_VOLL); stempeln ohne Person ist 400; der Sicherungsschlüssel darf nur GET /api/vollausgabe. */
  const stat = (...w) => Object.fromEntries(["lesen", "voll-put", "teilweg", "stempeln", "stempel-korrektur", "monatsabschluss"].map((k, i) => [k, w[i]]));
  const ERWARTET = { betreiber: stat(200, 403, 403, 400, 403, 403), kunde: stat(200, 200, 200, 400, 403, 403), sicherung: stat(403, 403, 403, 403, 403, 403) };
  const SITZUNG = {
    betreiber: (r) => r.als(null, "betreiber", { zweifaktor: true, mandantId: null }),
    kunde: (r) => r.als(null, "kunde"),
    sicherung: async (r) => { const zugang = `n14r${r.raum}`.replace(/[^a-z0-9]/g, "").padEnd(32, "0");
      await (await import("../server/lib/konten.mjs")).kontoSchreiben(laden(), zugang, { name: "Zugang", bestand: r.raum, rolle: "leitung",
        person: "l1", betrieb: 0, mandantId: "m1", demo: false, gruppe: null, hinweis: null, angelegt: new Date().toISOString() });
      const a = await api("sicherungsschluessel", await r.als("l1", "leitung", { konto: zugang }), {});
      expect(a.status, JSON.stringify(a.d)).toBe(200);
      return a.d.schluessel; },
  };
  it("Sicherungsschlüssel: die Vollausgabe lesen geht und schreibt weder Kern noch Scherben", async () => {
    const r = await frisch(), token = await SITZUNG.sicherung(r), vorher = await platte(r.raum);
    expect((await api("vollausgabe", token, null, "GET")).status).toBe(200);
    expect(await platte(r.raum)).toBe(vorher);
  }, LIMIT);
  for (const [rolle, anlegen] of Object.entries(SITZUNG)) {
    it(rolle, async () => {
      const status = {};
      for (let i = 0; i < 6; i += 1) {
        const r = await frisch(), [weg, anfrage] = (await WEGE(r, await anlegen(r)))[i], vorher = await platte(r.raum);
        const a = await anfrage();
        status[weg] = a.status;
        if (a.status >= 400 || weg === "lesen") expect(await platte(r.raum), `${weg} (${a.status})`).toBe(vorher);
      }
      expect(status).toEqual(ERWARTET[rolle]);
    }, LIMIT);
  }
});

/* Zugangsart „Konto“ (Sitzung mit Kontokennung) als eigener Fall: Leitung und Beschäftigte, je Weg ein frischer Raum. */
describe("N14-REST: Zugangsart Konto", () => {
  const konto = async (r, rolle, person, extra = {}) => {
    const zugang = `n14k${rolle}${r.raum}`.replace(/[^a-z0-9]/g, "").padEnd(32, "0").slice(0, 32);
    await (await import("../server/lib/konten.mjs")).kontoSchreiben(laden(), zugang, { name: "Zugang", bestand: r.raum, rolle, person, betrieb: 0,
      mandantId: "m1", demo: false, gruppe: null, hinweis: null, angelegt: new Date().toISOString() });
    return r.als(person, rolle, { konto: zugang, ...extra });
  };
  const WEGE = ["lesen", "voll-put", "teilweg", "stempeln"];
  const lauf = async (rolle, person, ohneKonto = false) => {
    const status = {};
    for (const weg of WEGE) {
      const r = await frisch(), token = ohneKonto ? await r.als(person, rolle) : await konto(r, rolle, person), vorher = await platte(r.raum);
      const x = await vollRumpf(r.LT), g = await hole(r.LT);
      const a = await { lesen: () => api("bestand", token, null, "GET"), "voll-put": () => api("bestand", token, x, "PUT"),
        teilweg: () => api("bestand/teile", token, teile(g, { zellen: [zelle("a1|2026-11-05", "F", "N")] })),
        stempeln: () => api("stempeln", token, stempel1()) }[weg]();
      status[weg] = a.status;
      if (weg === "lesen" || a.status >= 400) expect(await platte(r.raum), `${weg} (${a.status})`).toBe(vorher);
    }
    return status;
  };
  /* Die Rechte hängen an der Rolle, nicht an der Zugangsart: Konto und Sitzung ohne Konto verhalten sich gleich. */
  it("Konto, Leitung", async () => {
    const s = await lauf("leitung", "l1");
    expect(s).toEqual({ lesen: 200, "voll-put": 200, teilweg: 200, stempeln: 200 });
    expect(await lauf("leitung", "l1", true)).toEqual(s);
  }, LIMIT);
  it("Konto, Beschäftigte", async () => {
    const s = await lauf("mitarbeiter", "a1");
    expect(s).toEqual({ lesen: 200, "voll-put": 403, teilweg: 200, stempeln: 200 });
    expect(await lauf("mitarbeiter", "a1", true)).toEqual(s);
  }, LIMIT);
});

