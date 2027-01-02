/* N14-REST: Verlorene Antwort nach gelungenem Voll-PUT (server/lib/put-vermerk.mjs). Echter Handler, synthetische Daten.
   Der Nachfolger derselben Seite wird angenommen; jeder fremde Schreibvorgang bleibt ein Konflikt. */import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const LIMIT = 120000;
const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
process.env.TZ = "Europe/Berlin";
for (const k of Object.keys(process.env)) if (k.startsWith("CENTRIC_")) delete process.env[k];

let wurzel, zustand, laden, daten, B, sitzungAnlegen, nr = 0, raumNr = 0;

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

async function frisch() {
  vi.setSystemTime(new Date(JETZT));
  const raum = `n14v-${raumNr += 1}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb("m1", ""), betrieb("m2", "b")] }, { durch: "Pruefung" });
  const als = async (person, rolle, extra = {}) => (await sitzungAnlegen({ bestand: raum, name: "V", rolle, person, betrieb: 0, mandantId: "m1",
    einheit: rolle === "mitarbeiter" ? "e1" : null, ...extra }, 24 * 3600 * 1000)).token;
  return { raum, als, LT: await als("l1", "leitung"), MA: await als("a1", "mitarbeiter") };
}
async function vollRumpf(token, aendern = (m) => { m.abweichungen["a1|2026-11-20"] = "N"; }) {
  const g = await hole(token);
  aendern(g.bestand.mandanten[0]);
  return { bestand: g.bestand, etag: g.etag };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-n14v-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-n14v-z-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-n14v-0123456789", CENTRIC_TEILSPEICHERUNG: "true" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, LIMIT);
afterAll(async () => {
  vi.useRealTimers();
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_TEILSPEICHERUNG"]) delete process.env[k];
  for (const o of [wurzel, zustand]) if (o) await rm(o, { recursive: true, force: true });
});

const SEITE = "seiteAAAAAAAAAAAAAAAAAAA", ANDERE = "seiteBBBBBBBBBBBBBBBBBBB";
const put = (token, x, seite, folge) => ruf("bestand", token, "PUT", JSON.stringify(x), seite ? { "x-centric-vorgang": `${seite}.${folge}` } : {});
const gespeichert = async (r) => (await B.bestandLesen(laden(), r.raum)).bestand.mandanten[0];

describe("N14-REST: Antwort verloren", () => {
  const erster = async () => {
    const r = await frisch();
    const x = await vollRumpf(r.LT, (m) => { m.einstellungen.ruhezeit = 12; });
    expect((await put(r.LT, x, SEITE, 1)).status).toBe(200);   // Antwort „verloren“: x behält den alten etag
    return { r, x };
  };
  it("weitere Änderung derselben Seite: gespeichert statt „jemand anderes“, auch mehrfach", async () => {
    const { r, x } = await erster();
    x.bestand.mandanten[0].einstellungen.ruhezeit = 13;
    expect((await put(r.LT, x, SEITE, 2)).status).toBe(200);
    x.bestand.mandanten[0].einstellungen.ruhezeit = 14;
    expect((await put(r.LT, x, SEITE, 3)).status).toBe(200);
    expect((await gespeichert(r)).einstellungen.ruhezeit).toBe(14);
  }, LIMIT);
  it("zurückgenommene Planänderung geht nicht still verloren", async () => {
    const r = await frisch();
    const x = await vollRumpf(r.LT);
    expect((await put(r.LT, x, SEITE, 1)).status).toBe(200);
    x.bestand.mandanten[0].abweichungen["a1|2026-11-20"] = "F";
    expect((await put(r.LT, x, SEITE, 2)).status).toBe(200);
    expect((await gespeichert(r)).abweichungen["a1|2026-11-20"]).toBe("F");
  }, LIMIT);
  for (const [name, seite, folge] of [["ohne Kennung", null, 0], ["andere Seite", ANDERE, 2], ["alte Nummer", SEITE, 1]]) {
    it(`${name}: bleibt 409`, async () => {
      const { r, x } = await erster();
      x.bestand.mandanten[0].einstellungen.ruhezeit = 13;
      expect((await put(r.LT, x, seite, folge)).status).toBe(409);
      expect((await gespeichert(r)).einstellungen.ruhezeit).toBe(12);
    }, LIMIT);
  }
  it("fremde Änderung dazwischen wird nicht verschluckt", async () => {
    const { r, x } = await erster();
    const fremd = await vollRumpf(await r.als("l2", "leitung"), (m) => { m.einstellungen.ruhezeit = 15; });
    expect((await put(await r.als("l2", "leitung"), fremd, ANDERE, 1)).status).toBe(200);
    x.bestand.mandanten[0].einstellungen.ruhezeit = 13;
    expect((await put(r.LT, x, SEITE, 2)).status).toBe(409);
    expect((await gespeichert(r)).einstellungen.ruhezeit).toBe(15);
  }, LIMIT);
  it("andere Person mit derselben Seitenkennung: 409", async () => {
    const { r, x } = await erster();
    x.bestand.mandanten[0].einstellungen.ruhezeit = 13;
    expect((await put(await r.als("l2", "leitung"), x, SEITE, 2)).status).toBe(409);
  }, LIMIT);
  it("anderer Betrieb (Kunde ohne Person) mit derselben Seitenkennung: 409", async () => {
    const r = await frisch();
    const k1 = await r.als(null, "kunde", { betrieb: 0, mandantId: "m1" });
    const k2 = await r.als(null, "kunde", { betrieb: 1, mandantId: "m2" });
    const x = await vollRumpf(k1, (m) => { m.einstellungen.ruhezeit = 12; });
    expect((await put(k1, x, SEITE, 1)).status).toBe(200);
    const x2 = await vollRumpf(k2, (m) => { m.einstellungen.ruhezeit = 13; });
    x2.etag = x.etag;
    expect((await put(k2, x2, SEITE, 2)).status).toBe(409);
  }, LIMIT);
  it("andere Einheit (Schichtverantwortung) mit derselben Seitenkennung: 409", async () => {
    const r = await frisch();
    const voll = await B.bestandLesen(laden(), r.raum);
    const m = voll.bestand.mandanten[0];
    m.einheiten.push({ id: "e2", name: "WB 2", versatzTage: 0 });
    m.personen.push(person("a3", "mitarbeiter", { bereich: "e2", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] }));
    m.abweichungen["a3|2026-11-20"] = "F";
    await B.bestandSchreiben(laden(), r.raum, voll.bestand, { durch: "Pruefung" });
    const sv1 = await r.als("l1", "subplaner", { einheit: "e1" });
    const sv2 = await r.als("l1", "subplaner", { einheit: "e2" });
    const x1 = await vollRumpf(sv1, (b) => { b.abweichungen["a1|2026-11-20"] = "N"; });
    const x2 = await vollRumpf(sv2, (b) => { b.abweichungen["a3|2026-11-20"] = "N"; });
    expect((await put(sv1, x1, SEITE, 1)).status).toBe(200);
    const erg = await put(sv2, x2, SEITE, 2);
    expect([erg.status, erg.d.fehler]).toEqual([409, "konflikt"]);
  }, LIMIT);
});
