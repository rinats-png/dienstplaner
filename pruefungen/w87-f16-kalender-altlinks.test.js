/* ==========================================================================
   W87 F16 [S] — Gesperrte Kalender-Altlinks 90 Tage nach wirksamer Sperrung bereinigen
   (Betreiberentscheidung 04.12.2026 19:00, F16; Sperre aus W80 F6: CENTRIC_KALENDER_UMSTELLUNG + Stichtag je Betrieb)

   B1  Vor Ablauf der 90 Tage: nichts bereinigt (der gesperrte Altlink bleibt 404, sein Eintrag bleibt).
   B2  Ab Tag 90: der Datenschutzlauf (modus an) entfernt Eintrag, Termine und Personenindex; übrig bleibt nur der
       Sperrnachweis im Widerrufbuch unter CENTRIC_ZUSTAND (Prüfsumme des Tokens + Sperrdatum), kein Token im Klartext.
       Vorschau: nur gezählt.
   B3  Rücksicherung: Ein aus einer Sicherung zurückgekehrter Eintrag wird nicht wieder gültig (404) und gleich wieder
       entfernt — auch mit Schalter aus.
   B4  Neufeeds, Betriebe ohne Stichtag und Schalter aus: unberührt. Regel AUFB-KALENDER-ALTLINK-01 bestätigt.
   Nur synthetische Daten, Wegwerfablage.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

const WIRT = "127.0.0.1:3000";
const RAUM = "altlinkraum";
let wurzel, zustand, laden, daten, kalender, kontoSchreiben, ablageSchluessel, B, D, R, WB;
let nr = 0;
const hash = (s) => createHash("sha256").update(String(s)).digest("hex");
const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.87.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* ICS oder Text */ }
  return { status: a.status, text, ...d };
};
const feed = (g) => anfrage(kalender, `/kalender/feed/${g}.ics`, { methode: "GET" });
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, personen) => ({ id, name: `Betrieb ${id}`, status: "aktiv", einheiten: [{ id: "e1" }], standorte: [],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }], personen, abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [] });
const CODES = {};
async function konto(code, personId, betriebNr, mandantId) {
  CODES[personId] = code;
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: personId, bestand: RAUM, rolle: "mitarbeiter", person: personId,
    betrieb: betriebNr, mandantId, angelegt: "2026-01-01T00:00:00.000Z" });
}
const anmelden = async (id) => (await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: CODES[id] } })).token;
/** Feed einrichten; als Altfeed (ohne Herkunft, wie vor WP-24) oder als Neufeed. */
async function feedAnlegen(personId, { alt = true } = {}) {
  const e = await anfrage(kalender, "/kalender/einrichten", { token: await anmelden(personId), rumpf: {} });
  expect(e.status, e.text).toBe(200);
  const k = `feed:${hash(e.geheim)}`;
  if (alt) { const x = await laden().get(k, { type: "json" }); delete x.herkunft; await laden().setJSON(k, x); }
  return e.geheim;
}
const UMSTELLUNG = { CENTRIC_KALENDER_UMSTELLUNG: "true", CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: `${RAUM}/m-a=2027-02-01` };
const env = (o) => { for (const [k, v] of Object.entries(o)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
const AUS = { CENTRIC_KALENDER_UMSTELLUNG: undefined, CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: undefined };
const am = (iso) => vi.setSystemTime(new Date(iso));
const lauf = (modus = "an") => D.datenschutzLauf(laden(), { jetzt: new Date(), spur: false, modus });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w87-f16-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w87-f16-zustand-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-w87-f16-0123456789" });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  kalender = (await import("../server/funktionen/kalender.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  D = await import("../server/lib/datenschutzlauf.mjs");
  R = await import("../server/lib/loeschregeln.mjs");
  WB = await import("../server/lib/widerrufbuch.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb("m-a", [person("a1"), person("a2"), person("a3")]),
    betrieb("m-b", [person("b1")])] }, { durch: "Pruefung" });
  await konto("ALTL-0001-AAAA", "a1", 0, "m-a");
  await konto("ALTL-0002-AAAA", "a2", 0, "m-a");
  await konto("ALTL-0003-AAAA", "a3", 0, "m-a");
  await konto("ALTL-0004-BBBB", "b1", 1, "m-b");
}, 60000);
afterEach(() => { env(AUS); vi.useRealTimers(); });
afterAll(async () => { env(AUS); await rm(wurzel, { recursive: true, force: true }); await rm(zustand, { recursive: true, force: true }); });

describe("F16 Bereinigung gesperrter Altlinks", { timeout: 120000 }, () => {
  let alt1, alt2, neu3, fremd;
  it("B1 vor Tag 90: gesperrt (404), aber nichts bereinigt", async () => {
    alt1 = await feedAnlegen("a1");
    alt2 = await feedAnlegen("a2");
    neu3 = await feedAnlegen("a3", { alt: false });
    fremd = await feedAnlegen("b1");
    vi.useFakeTimers({ toFake: ["Date"] });
    env(UMSTELLUNG);
    am("2027-05-01T10:00:00Z");                                          // Stichtag 2027-02-01 + 89 Tage
    expect((await feed(alt1)).status).toBe(404);
    const v = await lauf();
    expect(v.kalenderAltlinksBereinigt).toBe(0);
    expect(await laden().get(`feed:${hash(alt1)}`, { type: "json" })).toBeTruthy();
  });
  it("B2 ab Tag 90: Vorschau zählt nur; Lauf an entfernt Eintrag und Index, Sperrnachweis ohne Token im Zustand", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    env(UMSTELLUNG);
    am("2027-05-02T10:00:00Z");
    const vs = await lauf("vorschau");
    expect(vs.kalenderAltlinksFaellig).toBe(2);
    expect(await laden().get(`feed:${hash(alt1)}`, { type: "json" })).toBeTruthy();
    const v = await lauf("an");
    expect(v.fehler).toEqual([]);
    expect(v.kalenderAltlinksBereinigt).toBe(2);
    for (const g of [alt1, alt2]) expect(await laden().get(`feed:${hash(g)}`, { type: "json" })).toBeNull();
    const idx = (await laden().list({ prefix: `feedperson:${RAUM}:m-a:` })).blobs.map((b) => b.key);
    expect(idx.some((k) => k.endsWith(":a1") || k.endsWith(":a2"))).toBe(false);
    const buch = await readFile(path.join(zustand, WB.BUCH_DATEI), "utf8");
    expect(buch).toContain(hash(alt1));
    expect(buch).toContain("2027-02-01");
    expect(buch).not.toContain(alt1);
    expect(buch).not.toContain(alt2);
    expect(JSON.stringify(JSON.parse(buch).eintraege[`feed:${hash(alt1)}`])).toMatch(/kalender-altlink:2027-02-01/);
  });
  it("B3 Rücksicherung bringt den Eintrag zurück: weiter 404 und gleich wieder entfernt — auch mit Schalter aus", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    am("2027-05-03T10:00:00Z");
    const k = `feed:${hash(alt1)}`;
    await laden().setJSON(k, { bestand: RAUM, mandantId: "m-a", personId: "a1", angelegt: "2026-12-01T00:00:00.000Z" });
    env(AUS);
    expect((await feed(alt1)).status).toBe(404);
    expect(await laden().get(k, { type: "json" })).toBeNull();
  });
  it("B4 Neufeed, Betrieb ohne Stichtag: unberührt und lieferbar; Regel bestätigt", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    env(UMSTELLUNG);
    am("2027-05-04T10:00:00Z");
    expect((await feed(neu3)).status).toBe(200);
    expect((await feed(fremd)).status).toBe(200);
    expect(R.regelStatus(R.LOESCHREGELN.kalenderAltlinks, "2027-05-04")).toBe("bestaetigt");
    expect(R.LOESCHREGELN.kalenderAltlinks.frist).toMatch(/90 Tage/);
  });
});

/* W89 (Opus-Hinweis zu F16): Reihenfolge beim Entfernen — erst Personenindex und Feeddaten, `feed:` zuletzt. Scheitert ein
   Schritt dazwischen, bleibt `feed:` stehen; der nächste Lauf findet den Eintrag über `feed:` wieder und räumt den Rest ab
   (sonst blieben ein verwaister Index oder Termine ohne Eintrag zurück, die kein Lauf mehr findet). */
describe("W89 F16 Reihenfolge beim Entfernen", () => {
  const H = "a".repeat(64);
  const lager = (fehlerBei) => {
    const m = new Map([[`feed:${H}`, { bestand: "r1" }], [`feeddaten:${H}`, { t: 1 }],
      ["feedperson:r1:p1", { hash: H }], ["feedperson:r1:p2", { hash: "b".repeat(64) }]]);
    const reihe = [];
    return { m, reihe, store: {
      async delete(k) { reihe.push(k); if (fehlerBei && k.startsWith(fehlerBei)) throw new Error(`Ablage: ${k}`); m.delete(k); },
      async get(k) { return m.has(k) ? m.get(k) : null; },
      async list({ prefix }) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
    } };
  };
  it("Erfolg: feedperson: und feeddaten: vor feed:, fremder Index bleibt", async () => {
    const { altlinkEntfernen } = await import("../server/lib/kalender-altlinks.mjs");
    const l = lager(null);
    await altlinkEntfernen(l.store, H, { bestand: "r1" });
    expect(l.reihe.at(-1)).toBe(`feed:${H}`);
    expect(l.reihe.indexOf("feedperson:r1:p1")).toBeLessThan(l.reihe.indexOf(`feed:${H}`));
    expect(l.reihe.indexOf(`feeddaten:${H}`)).toBeLessThan(l.reihe.indexOf(`feed:${H}`));
    expect([...l.m.keys()]).toEqual(["feedperson:r1:p2"]);
  });
  it.each(["feedperson:", "feeddaten:"])("Scheitern beim Löschen von %s: Fehler nach außen, feed: bleibt für den nächsten Lauf", async (bei) => {
    const { altlinkEntfernen } = await import("../server/lib/kalender-altlinks.mjs");
    const l = lager(bei);
    await expect(altlinkEntfernen(l.store, H, { bestand: "r1" })).rejects.toThrow(/Ablage/);
    expect(l.m.has(`feed:${H}`)).toBe(true);
    expect(l.reihe).not.toContain(`feed:${H}`);
  });
  /* W104 (Opus, niedrig): Ein unlesbarer feedperson:-Index (store.get wirft) blockierte die Bereinigung dauerhaft — jeder Lauf
     scheiterte am selben Index, feed: blieb stehen. Jetzt: als defekt gezählt (nicht gelöscht: sein Ziel ist nicht prüfbar),
     Feeddaten und feed: trotzdem bereinigt, feed: zuletzt; der Link bleibt gesperrt (Sperrbuch). */
  it("W104 defekter feedperson:-Index: gezählt, nicht gelöscht; feeddaten: und zuletzt feed: trotzdem entfernt", async () => {
    const { altlinkEntfernen } = await import("../server/lib/kalender-altlinks.mjs");
    const l = lager(null);
    l.m.set("feedperson:r1:p3", { kaputt: true });
    const get = l.store.get;
    l.store.get = async (k) => { if (k === "feedperson:r1:p3") throw new SyntaxError("Unexpected token in JSON"); return get(k); };
    const r = await altlinkEntfernen(l.store, H, { bestand: "r1" });
    expect(r).toEqual({ indexDefekt: 1 });
    expect(l.reihe.at(-1)).toBe(`feed:${H}`);
    expect([...l.m.keys()].sort()).toEqual(["feedperson:r1:p2", "feedperson:r1:p3"]);
  });
  it("W104 Datenschutzlauf: defekter Index vermerkt (ohne Schlüssel), bereinigt, Sperrnachweis steht", async () => {
    const { altlinksBereinigen } = await import("../server/lib/kalender-altlinks.mjs");
    const WB = await import("../server/lib/widerrufbuch.mjs");
    const H = "c".repeat(64);
    const echt = laden();
    await echt.setJSON(`feeddaten:${H}`, { t: 1 });
    await echt.setJSON("feedperson:raum1:p1", { hash: H });
    await echt.setJSON("feedperson:raum1:person-defekt-w104", { kaputt: true });
    /* Die echte Ablage; nur das Lesen des einen Index scheitert (wie kaputtes JSON). */
    const store = new Proxy(echt, { get: (z, k) => (k === "get"
      ? async (key, o) => { if (key === "feedperson:raum1:person-defekt-w104") throw new SyntaxError("Unexpected token in JSON"); return z.get(key, o); }
      : typeof z[k] === "function" ? z[k].bind(z) : z[k]) });
    const l = { m: { has: async (k) => (await echt.get(k, { type: "json" })) !== null } };
    const vermerk = { fehler: [], kalenderAltlinksBereinigt: 0, kalenderAltlinksFaellig: 0, kalenderAltlinksZurueckgehalten: 0 };
    process.env.CENTRIC_KALENDER_UMSTELLUNG = "true";
    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = "raum1/m1=2027-02-01";
    await echt.setJSON(`feed:${H}`, { bestand: "raum1", mandantId: "m1" });
    try {
      await altlinksBereinigen(store, { heute: "2027-06-01", loeschen: true, vermerk });
    } finally {
      delete process.env.CENTRIC_KALENDER_UMSTELLUNG;
      delete process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE;
    }
    expect(vermerk.kalenderAltlinksBereinigt, JSON.stringify(vermerk)).toBe(1);
    expect(await l.m.has(`feed:${H}`)).toBe(false);
    expect(await l.m.has(`feeddaten:${H}`)).toBe(false);
    expect(await l.m.has("feedperson:raum1:p1")).toBe(false);
    expect(await l.m.has("feedperson:raum1:person-defekt-w104")).toBe(true);
    expect(vermerk.fehler).toEqual([{ raum: "raum1", grund: "kalender-altlinks: 1 feedperson-Index defekt (nicht gelesen, nicht gelöscht)" }]);
    expect(JSON.stringify(vermerk)).not.toContain("person-defekt-w104");
    expect(await WB.istWiderrufen(echt, [`feed:${H}`])).toBe(true);
  });
});
