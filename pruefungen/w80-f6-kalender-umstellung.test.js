/* ==========================================================================
   W80 F6 [S] — KALENDER-FEEDS: UMSTELLUNG DER ALTFEEDS
   (Betreiberentscheidung 04.12.2026 15:00, F6: docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md;
    Ist-Stand und Verhalten: docs/acc45/W80-F6-KALENDER-UMSTELLUNG.md)

   Altfeed = Feed-Eintrag ohne Herkunft (vor WP-24). Neufeed = mit Herkunft (Konto oder Zugangscode).
   Dunkel hinter CENTRIC_KALENDER_UMSTELLUNG (genau true). Stichtag je Betrieb in
   CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE (<raum>/<betrieb>=JJJJ-MM-TT), nie vor dem 01.02.2027.

   1. Schalter aus: alles wie bisher (Altfeed liefert, kein Statusweg — 404 wie ein unbekannter Pfad).
   2. Schalter an, vor dem Stichtag: Altfeed liefert; der Statusweg nennt Stichtag und eigene Altlinks (Zahl, nie ein
      Geheimnis), der Leitung zusätzlich die Zahl der Altlinks im eigenen Betrieb — Beschäftigten nicht.
   3. Wechselweg: „neuen Link erzeugen“ — danach gilt sofort nur der neue Link (alter: 404).
   4. Ab dem Stichtag: jeder Altlink des Betriebs 404 (dieselbe Antwort wie ein unbekanntes Geheimnis); Neufeeds und
      Betriebe ohne Stichtag unverändert; nichts gelöscht (keine Rückwirkung, Schalter aus = wie vorher).
   5. Ein Stichtag vor dem 01.02.2027 und ungültige Einträge zählen nicht.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

const WIRT = "127.0.0.1:3000";
const RAUM = "umstellraum";
let wurzel, laden, daten, kalender, kontoSchreiben, ablageSchluessel, B, SCH;
let nr = 0;
const hash = (s) => createHash("sha256").update(String(s)).digest("hex");
const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.80.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* ICS oder Text */ }
  return { status: a.status, text, ...d };
};
const feed = (g) => anfrage(kalender, `/kalender/feed/${g}.ics`, { methode: "GET" });
const status = (t) => anfrage(kalender, "/kalender/umstellung", { methode: "GET", token: t });

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, personen) => ({ id, name: `Betrieb ${id}`, status: "aktiv", einheiten: [{ id: "e1" }], standorte: [],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }], personen, abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [] });

const CODES = {};
async function anmelden(personId) {
  return (await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: CODES[personId] } })).token;
}
async function konto(code, personId, rolle, betriebNr, mandantId) {
  CODES[personId] = code;
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: personId, bestand: RAUM, rolle, person: personId,
    betrieb: betriebNr, mandantId, angelegt: "2026-01-01T00:00:00.000Z" });
}
/** Einen Feed einrichten und ihn zum Altfeed machen (Eintrag ohne Herkunft, wie vor WP-24). */
async function altfeed(personId) {
  const t = await anmelden(personId);
  const e = await anfrage(kalender, "/kalender/einrichten", { token: t, rumpf: {} });
  expect(e.status, e.text).toBe(200);
  const k = `feed:${hash(e.geheim)}`;
  const eintrag = await laden().get(k, { type: "json" });
  expect(eintrag.herkunft).toBeTruthy();
  delete eintrag.herkunft;
  await laden().setJSON(k, eintrag);
  return e.geheim;
}
const env = (o) => { for (const [k, v] of Object.entries(o)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
const AUS = { CENTRIC_KALENDER_UMSTELLUNG: undefined, CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: undefined };

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w80-f6-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  kalender = (await import("../server/funktionen/kalender.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  SCH = await import("../server/lib/schalter.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [
    betrieb("m-a", [person("l1", "leitung"), person("a1"), person("a2"), person("a3"), person("n1"), person("a4"), person("a5")]),
    betrieb("m-b", [person("b1")]),
  ] }, { durch: "Pruefung" });
  await konto("UMST-0001-LEIT", "l1", "leitung", 0, "m-a");
  for (const [i, id] of ["a1", "a2", "a3", "n1", "a4", "a5"].entries()) await konto(`UMST-00${i + 10}-MITA`, id, "mitarbeiter", 0, "m-a");
  await konto("UMST-0009-BBBB", "b1", "mitarbeiter", 1, "m-b");
}, 60000);
afterEach(() => { env(AUS); vi.useRealTimers(); });
afterAll(async () => { env(AUS); await rm(wurzel, { recursive: true, force: true }); });

describe("Stichtag je Betrieb: Werteform", () => {
  it("gültig nur <raum>/<betrieb>=JJJJ-MM-TT ab 2026-12-25; Widersprüche und Ungültiges zählen nicht", () => {
    expect(SCH.KALENDER_UMSTELLUNG_FRUEHESTENS).toBe("2026-12-25");
    env({ CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: "raum1/m1=2027-02-01, raum1/m2=2026-12-24 raum1/m3=2027-02-30 raum2/m1=2027-03-15 raum3/m1=2027-04-01 raum3/m1=2027-05-01 kaputt" });
    const l = SCH.kalenderUmstellungBetriebe();
    expect([...l.eintraege.entries()]).toEqual([["raum1/m1", "2027-02-01"], ["raum2/m1", "2027-03-15"]]);
    expect(l.ungueltig).toBe(5);
  });
  it("Vorgabe an (§ 7.4): nur genau „aus“ schaltet ab; Stichtag-Bindung (Untergrenze 2026-12-25, hier 2027-02-01) bleibt streng", () => {
    env({ CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: "raum1/m1=2027-02-01" });
    for (const w of [undefined, "", "1", "TRUE", " true", "ja", "true"]) {
      env({ CENTRIC_KALENDER_UMSTELLUNG: w });
      expect(SCH.kalenderUmstellungStichtag("raum1", "m1"), String(w)).toBe("2027-02-01");
      expect(SCH.kalenderUmstellungStichtag("raum1", "m2"), String(w)).toBeNull();
      expect(SCH.kalenderUmstellungStichtag(undefined, "m1"), String(w)).toBeNull();
    }
    env({ CENTRIC_KALENDER_UMSTELLUNG: "aus" });
    expect(SCH.kalenderUmstellungStichtag("raum1", "m1")).toBeNull();
    expect(SCH.NICHT_BOOLESCHE_SCHALTER.CENTRIC_KALENDER_UMSTELLUNG).toMatch(/Vorgabe an/);
    expect(SCH.NICHT_BOOLESCHE_SCHALTER.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE).toMatch(/JJJJ-MM-TT/);
  });
  it("Nacharbeit (1): Warnungen für /einrichten/umgebung — ungültig, zu früh, widersprüchlich getrennt; sonst keine", async () => {
    env({ CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: "raum1/m1=2027-02-01" });
    expect(SCH.kalenderUmstellungWarnungen()).toEqual([]);
    env({ CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: "raum1/m2=2026-12-24 raum1/m3=2027-02-30 kaputt raum3/m1=2027-04-01 raum3/m1=2027-05-01" });
    const w = SCH.kalenderUmstellungWarnungen().join(" ");
    expect(w).toMatch(/2 Einträge in CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE ungültig/);
    expect(w).toMatch(/1 Eintrag in CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE vor dem 2026-12-25/);
    expect(w).toMatch(/widersprüchlich.*raum3\/m1/);
    const l = SCH.kalenderUmstellungBetriebe();
    expect([l.ungueltig, l.zuFrueh, [...l.widerspruch]]).toEqual([5, 1, ["raum3/m1"]]);
    /* Schalter an ohne gültigen Stichtag: Hinweis, dass Altfeeds weiter liefern */
    env({ CENTRIC_KALENDER_UMSTELLUNG: "true", CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: undefined });
    expect(SCH.kalenderUmstellungWarnungen().join(" ")).toMatch(/kein Betrieb hat einen Stichtag/);
    const { readFile } = await import("node:fs/promises");
    const ein = await readFile(path.resolve(import.meta.dirname, "../server/funktionen/einrichten.mjs"), "utf8");
    expect(ein).toMatch(/warnungen\.push\(\.\.\.kalenderUmstellungWarnungen\(\)\)/);
  });
});

describe("Ablauf am Feed", () => {
  const G = {};
  beforeAll(async () => {
    G.a1 = await altfeed("a1");
    G.a2 = await altfeed("a2");
    G.a3 = await altfeed("a3");
    G.b1 = await altfeed("b1");
    const t = await anmelden("n1");
    G.n1 = (await anfrage(kalender, "/kalender/einrichten", { token: t, rumpf: {} })).geheim;
  }, 60000);

  it("1. Schalter explizit aus: Altfeeds liefern wie bisher, kein Statusweg (404 wie ein unbekannter Pfad)", async () => {
    env({ CENTRIC_KALENDER_UMSTELLUNG: "aus", CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: `${RAUM}/m-a=2027-02-01` });
    for (const k of ["a1", "b1", "n1"]) expect((await feed(G[k])).status, k).toBe(200);
    const s = await status(await anmelden("a1"));
    const unbekannt = await anfrage(kalender, "/kalender/gibtsnicht", { methode: "GET", token: await anmelden("a1") });
    expect([s.status, s.fehler]).toEqual([unbekannt.status, unbekannt.fehler]);
    /* auch ab dem Stichtag ändert sich bei explizitem aus nichts */
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-02T10:00:00Z") });
    expect((await feed(G.a1)).status).toBe(200);
  });
  it("1b. Vorgabe an ohne Stichtagsliste: Statusweg aktiv (stichtag null, fruehestens 2026-12-25), Altfeeds liefern weiter", async () => {
    env(AUS);
    for (const k of ["a1", "b1", "n1"]) expect((await feed(G[k])).status, k).toBe(200);
    const s = await status(await anmelden("a1"));
    expect(s.status, s.text).toBe(200);
    expect(s).toMatchObject({ stichtag: null, fruehestens: "2026-12-25", eigeneAltLinks: 1, neuerLink: false, gesperrt: false });
  });

  it("2. Schalter an, vor dem Stichtag: Altfeed liefert; Status mit Stichtag und Zahlen, ohne Geheimnis", async () => {
    env({ CENTRIC_KALENDER_UMSTELLUNG: "true", CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: `${RAUM}/m-a=2027-02-01` });
    expect((await feed(G.a1)).status).toBe(200);
    const s = await status(await anmelden("a1"));
    expect(s.status, s.text).toBe(200);
    expect(s).toMatchObject({ stichtag: "2027-02-01", fruehestens: "2026-12-25", eigeneAltLinks: 1, neuerLink: false, gesperrt: false });
    expect(s).not.toHaveProperty("betriebAltLinks");
    for (const g of Object.values(G)) { expect(s.text).not.toContain(g); expect(s.text).not.toContain(hash(g)); }
    const l = await status(await anmelden("l1"));
    expect(l.status).toBe(200);
    expect(l.betriebAltLinks).toBe(3);                        // a1, a2, a3 — nicht n1 (neu), nicht b1 (anderer Betrieb)
    expect(l.eigeneAltLinks).toBe(0);
    const n = await status(await anmelden("n1"));
    expect([n.eigeneAltLinks, n.neuerLink]).toEqual([0, true]);
    const b = await status(await anmelden("b1"));
    expect([b.stichtag, b.eigeneAltLinks]).toEqual([null, 1]);
  });

  it("3. Wechselweg: neuen Link erzeugen — der alte gilt sofort nicht mehr, der neue schon", async () => {
    env({ CENTRIC_KALENDER_UMSTELLUNG: "true", CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: `${RAUM}/m-a=2027-02-01` });
    const t = await anmelden("a2");
    const e = await anfrage(kalender, "/kalender/einrichten", { token: t, rumpf: {} });
    expect(e.status).toBe(200);
    expect((await feed(G.a2)).status).toBe(404);
    expect((await feed(e.geheim)).status).toBe(200);
    expect((await laden().get(`feed:${hash(e.geheim)}`, { type: "json" })).herkunft).toBeTruthy();
    const s = await status(t);
    expect([s.eigeneAltLinks, s.neuerLink]).toEqual([0, true]);
    G.a2neu = e.geheim;
  });

  it("4. ab dem Stichtag: Altlinks des Betriebs 404 wie unbekannt; Neufeeds und andere Betriebe unverändert; nichts gelöscht", async () => {
    env({ CENTRIC_KALENDER_UMSTELLUNG: "true", CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: `${RAUM}/m-a=2027-02-01` });
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-01T08:00:00Z") });
    const unbekannt = await feed("x".repeat(32));
    for (const k of ["a1", "a3"]) {
      const f = await feed(G[k]);
      expect([f.status, f.text], k).toEqual([unbekannt.status, unbekannt.text]);
      expect(await laden().get(`feed:${hash(G[k])}`, { type: "json" }), `${k} bleibt gespeichert`).toBeTruthy();
    }
    for (const k of ["n1", "a2neu", "b1"]) expect((await feed(G[k])).status, k).toBe(200);
    const s = await status(await anmelden("a1"));
    expect([s.gesperrt, s.eigeneAltLinks]).toEqual([true, 1]);
    /* Schalter explizit aus: wie vorher (keine Rückwirkung, nichts verloren) */
    env({ CENTRIC_KALENDER_UMSTELLUNG: "aus", CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: undefined });
    expect((await feed(G.a1)).status).toBe(200);
  });

  it("5. Stichtag vor dem 25.12.2026 oder ungültig: zählt nicht, Altfeed liefert", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-01T08:00:00Z") });
    for (const w of [`${RAUM}/m-a=2026-12-24`, `${RAUM}/m-a=2027-02-30`, `${RAUM}/m-a=01.02.2027`, `m-a=2027-02-01`]) {
      env({ CENTRIC_KALENDER_UMSTELLUNG: "true", CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: w });
      expect((await feed(G.a1)).status, w).toBe(200);
    }
  });
});

describe("Oberfläche: Hinweis und Wechselweg", () => {
  it("ohne Stand vom Server (Schalter aus, Fehler) oder ohne Altlink: nichts", async () => {
    const { createElement: h } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { KalenderUmstellungHinweis } = await import("../src/komponenten/kalender-umstellung.jsx");
    expect(renderToStaticMarkup(h(KalenderUmstellungHinweis, { stand: null }))).toBe("");
    expect(renderToStaticMarkup(h(KalenderUmstellungHinweis, { stand: { fruehestens: "2027-02-01", stichtag: "2027-02-01",
      eigeneAltLinks: 0, neuerLink: true } }))).toBe("");
  });
  it("eigener Altlink: Datum, drei Schritte, Knopf „Neuen Link erzeugen“; Leitung: nur die Zahl, keine Namen", async () => {
    const { createElement: h } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const U = await import("../src/komponenten/kalender-umstellung.jsx");
    const { fLang } = await import("../src/lib/datum.js");
    const html = renderToStaticMarkup(h(U.KalenderUmstellungHinweis, { stand: { fruehestens: "2027-02-01", stichtag: "2027-03-01",
      gesperrt: false, eigeneAltLinks: 1, neuerLink: false }, onNeu: () => {} }));
    expect(html).toContain(`Ab ${fLang("2027-03-01")} funktioniert dein bisheriger Kalender-Link nicht mehr.`);
    for (const s of U.UMSTELLUNG_SCHRITTE) expect(html).toContain(s);
    expect(html).toContain("Neuen Link erzeugen");
    expect(U.umstellungDatumText({ fruehestens: "2027-02-01", stichtag: null })).toContain(`frühestens ${fLang("2027-02-01")}`);
    expect(U.umstellungDatumText({ fruehestens: "2027-02-01", stichtag: "2027-02-01", gesperrt: true })).toContain("seit");
    const l = renderToStaticMarkup(h(U.KalenderUmstellungHinweis, { stand: { fruehestens: "2027-02-01", stichtag: "2027-02-01",
      gesperrt: false, eigeneAltLinks: 0, neuerLink: true, betriebAltLinks: 3 } }));
    expect(l).toContain("3 Personen nutzen noch einen alten Kalender-Link.");
    expect(l).toContain(`Ab ${fLang("2027-02-01")} funktionieren diese Links nicht mehr.`);
    expect(l).not.toMatch(/<button/);                         // die Leitung bekommt nur die Zahl, keinen fremden Wechselweg
    expect(html).toMatch(/<button[^>]*>Neuen Link erzeugen<\/button>/);
  });
});

describe("Nacharbeit (2): Statusweg mit Bremse, ohne Vollabfrage, unlesbare Einträge übersprungen", () => {
  it("ein unlesbarer Feed-Eintrag: kein 500, übersprungen und gezählt", async () => {
    env({ CENTRIC_KALENDER_UMSTELLUNG: "true", CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: `${RAUM}/m-a=2027-02-01` });
    const vorher = (await status(await anmelden("l1"))).betriebAltLinks;
    const g = await altfeed("a4");
    await laden().set(`feed:${hash(g)}`, "{kaputt");
    const l = await status(await anmelden("l1"));
    expect(l.status, l.text).toBe(200);
    expect([l.betriebAltLinks, l.unlesbar]).toEqual([vorher, 1]);
    const a = await status(await anmelden("a4"));
    expect(a.status, a.text).toBe(200);
    expect([a.eigeneAltLinks, a.unlesbar]).toEqual([0, 1]);
  });
  it("Bremse: zu viele Abrufe derselben Person → 429", async () => {
    env({ CENTRIC_KALENDER_UMSTELLUNG: "true" });
    const schutz = await import("../server/lib/schutz.mjs");
    const alt = schutz.GRENZEN.lesen;
    const t = await anmelden("a5");
    schutz.GRENZEN.lesen = { ...alt, versuche: 2 };
    try {
      const st = [];
      for (let i = 0; i < 4; i++) st.push((await status(t)).status);
      expect(st.slice(0, 2)).toEqual([200, 200]);
      expect(st.slice(2)).toContain(429);
    } finally { schutz.GRENZEN.lesen = alt; }
  });
  it("keine Vollabfrage: der Statusweg liest nur den Index des eigenen Raums und Betriebs, nicht alle Feeds", async () => {
    const { readFile } = await import("node:fs/promises");
    const q = await readFile(path.resolve(import.meta.dirname, "../server/funktionen/kalender.mjs"), "utf8");
    const f = q.slice(q.indexOf("async function umstellungsStand"), q.indexOf("\n}\n", q.indexOf("async function umstellungsStand")));
    expect(f).not.toMatch(/prefix: "feed:"/);
    expect(f).toMatch(/feedperson:\$\{b\.raum\}:\$\{b\.mandantId\}:/);
  });
});
