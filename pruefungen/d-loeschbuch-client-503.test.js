// zeit-ok: Nur erfundene Testdaten in einer Wegwerfablage; die Uhr dient allein der Sitzungsanlage, die Wartezeit des Clients ist echt (2 s).
/* ==========================================================================
   Löschbuch B5: der Browser-Client wiederholt das Lesen bei der kurzen 503-Antwort `LOESCHBUCH`

   Hat der Server eben erst Löschungen auf einen Raum angewandt (erste Anfrage nach einer Wiederherstellung), antwortet er einmal
   mit 503 `LOESCHBUCH` und Retry-After 2; der zweite Versuch gelingt. Der Client (src/speicher.js, lesenMitWiederholung)
   wiederholt genau diesen Fall begrenzt. Eine Sperre (Retry-After 300) wird NICHT wiederholt: sofort der Fehlerweg mit dem
   Satz des Servers. Die bisherige Wiederholung bei LESEN_BELEGT bleibt unverändert.
   Über den echten Handler mit Wegwerfablage, Loopback, nur erfundene Daten.
   Aufruf: npx vitest run pruefungen/d-loeschbuch-client-503.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000, hookTimeout: 90000 });

const WIRT = "127.0.0.1:3000", RAUM = "d-client-503";
let wurzel, zustand, laden, daten, B, L, TOKEN = "", nr = 0;

const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m-l", name: "m-l", status: "aktiv", tarif: "pro",
  einheiten: [{ id: "e1" }], standorte: [], dienstarten: [{ id: "F", name: "F" }], personen: [person("el", "leitung"), person("em", "mitarbeiter")],
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] }] });
const speicherAttrappe = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null),
  setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const em = async () => (await B.bestandLesenStreng(laden(), RAUM)).bestand.mandanten[0].personen.find((p) => p.id === "em");

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-d-c503-"));
  zustand = `${wurzel}-zustand`;
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-d-client-503-0123456789" });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  L = await import("../server/lib/loeschbuch.mjs");
  L.loeschbuchErfassungSetzen(true);
  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  await B.bestandSchreiben(laden(), RAUM, bestand(), { durch: "Prüfung" });
  TOKEN = (await sitzungAnlegen({ bestand: RAUM, name: "Leitung", rolle: "leitung", sitzung: "el", betrieb: 0, mandantId: "m-l", einheit: null },
    3600 * 1000)).token;
});
afterEach(() => { delete process.env.CENTRIC_LOESCHBUCH; vi.unstubAllGlobals(); });
afterAll(async () => {
  L.loeschbuchErfassungSetzen(undefined);
  L.loeschbuchVergessen();
  for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true });
});

describe("lesenMitWiederholung (rein, ohne Warten)", () => {
  let SP;
  beforeAll(async () => {
    vi.stubGlobal("sessionStorage", speicherAttrappe());
    vi.stubGlobal("localStorage", speicherAttrappe());
    vi.stubGlobal("window", { addEventListener: () => {} });
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {} });
    SP = await import("../src/speicher.js");
  });
  const lauf = async (antworten) => {
    const gewartet = []; let n = 0;
    const r = await SP.lesenMitWiederholung(async () => antworten[Math.min(n++, antworten.length - 1)],
      { warten: async (ms) => { gewartet.push(ms); }, zufall: () => 0 });
    return { r, gewartet, aufrufe: n };
  };
  const lb = (s) => ({ status: 503, daten: { code: "LOESCHBUCH" }, retryAfter: String(s) });

  it("kurze Wartezeit (2 s): wiederholt, der zweite Versuch gilt", async () => {
    const { r, gewartet, aufrufe } = await lauf([lb(2), { status: 200, daten: { ok: 1 } }]);
    expect(r.status).toBe(200);
    expect(gewartet).toEqual([2000]);
    expect(aufrufe).toBe(2);
  });

  it("höchstens zwei Wiederholungen, danach der Fehlerweg mit der letzten Antwort", async () => {
    expect(SP.LOESCHBUCH_WIEDERHOLUNGEN).toBe(2);
    const { r, gewartet, aufrufe } = await lauf([lb(2)]);
    expect(r.status).toBe(503);
    expect(r.daten.code).toBe("LOESCHBUCH");
    expect(gewartet).toEqual([2000, 2000]);
    expect(aufrufe).toBe(3);
  });

  it("Sperre (300 s), fehlende oder unsinnige Wartezeit: keine Wiederholung", async () => {
    for (const ra of ["300", "16", "0", "-1", "", "abc", null, undefined]) {
      const { gewartet, aufrufe } = await lauf([{ status: 503, daten: { code: "LOESCHBUCH" }, retryAfter: ra }]);
      expect({ ra, gewartet, aufrufe }).toEqual({ ra, gewartet: [], aufrufe: 1 });
    }
  });

  it("die Grenze der kurzen Wartezeit gilt einschließlich 15 s, Streuung höchstens 20 %", async () => {
    const { gewartet } = await lauf([lb(15), { status: 200, daten: {} }]);
    expect(gewartet).toEqual([15000]);
    const g = [];
    await SP.lesenMitWiederholung(async () => (g.length ? { status: 200, daten: {} } : lb(2)), { warten: async (ms) => { g.push(ms); }, zufall: () => 1 });
    expect(g).toEqual([2400]);
  });

  it("andere Antworten bleiben unberührt: 200, 401, 503 anderer Art, fehlender Rumpf", async () => {
    for (const a of [{ status: 200, daten: {} }, { status: 401, daten: { fehler: "x" } }, { status: 503, daten: { code: "BESTAND_UNLESBAR" } },
      { status: 503, daten: null }, { status: 503, daten: { code: "LOESCHBUCHX" }, retryAfter: "2" }]) {
      const { gewartet, aufrufe } = await lauf([a]);
      expect({ gewartet, aufrufe }).toEqual({ gewartet: [], aufrufe: 1 });
    }
  });

  it("LESEN_BELEGT wie bisher: dreimal nach Retry-After; die Zähler beider Arten laufen getrennt", async () => {
    const belegt = { status: 503, daten: { code: "LESEN_BELEGT" }, retryAfter: "4" };
    expect((await lauf([belegt])).gewartet).toEqual([4000, 4000, 4000]);
    const gemischt = await lauf([belegt, lb(2), belegt, lb(2), belegt, { status: 200, daten: {} }]);
    expect(gemischt.r.status).toBe(200);
    expect(gemischt.gewartet).toEqual([4000, 2000, 4000, 2000, 4000]);
  });
});

describe("Oberfläche (lies) gegen den echten Handler mit eingeschaltetem Löschbuch", () => {
  async function reiter() {
    vi.resetModules();
    vi.stubGlobal("sessionStorage", (() => { const s = speicherAttrappe(); s.setItem("centric:token", TOKEN); return s; })());
    vi.stubGlobal("localStorage", speicherAttrappe());
    vi.stubGlobal("window", { addEventListener: () => {} });
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {} });
    const aufrufe = [];
    vi.stubGlobal("fetch", async (url, opt = {}) => {
      nr += 1;
      const kopf = { ...(opt.headers || {}), host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.53.${Math.floor(nr / 250) % 250}.${nr % 250}` };
      const a = await daten(new Request(`http://${WIRT}${url}`, { method: opt.method || "GET", headers: kopf, ...(opt.body ? { body: opt.body } : {}) }), {});
      aufrufe.push(a.status);
      return a;
    });
    return { SP: await import("../src/speicher.js"), aufrufe };
  }

  it("erste Anfrage nach der Wiederherstellung: einmal 503 (2 s), der Client wiederholt von selbst und bekommt den bereinigten Stand", async () => {
    expect((await L.loeschungenVermerken(laden(), [{ art: "person", raum: RAUM, mandantId: "m-l", personId: "em" }])).geschrieben).toBe(true);
    await laden().delete(L.LOESCHBUCH_STAND(RAUM));   // älteres Bild: keine Marke, Person noch nicht anonymisiert
    expect((await em()).anonym).not.toBe(true);
    process.env.CENTRIC_LOESCHBUCH = "true";
    const { SP, aufrufe } = await reiter();
    const g = await SP.lies();
    expect(aufrufe).toEqual([503, 200]);
    expect(SP.angemeldet()).toBe(true);
    const p = g.bestand.mandanten[0].personen.find((x) => x.id === "em");
    expect(p.anonym).toBe(true);
    expect(JSON.stringify(g.bestand)).not.toContain("Vem");   // kollision-ok: Vorname der erfundenen Person em ("Vem"), kein Teil anderer Felder
  });

  it("gesperrter Raum (Buch nicht prüfbar, Wartezeit 300 s): genau ein Versuch, Fehlertext des Servers, angemeldet", async () => {
    const datei = path.join(zustand, L.LOESCHBUCH_DATEI);
    const roh = await readFile(datei, "utf8");
    await writeFile(datei, roh.slice(0, roh.length - 20));
    L.loeschbuchVergessen();
    try {
      process.env.CENTRIC_LOESCHBUCH = "true";
      const { SP, aufrufe } = await reiter();
      await expect(SP.lies()).rejects.toThrow(/vorübergehend nicht verfügbar/);
      expect(aufrufe).toEqual([503]);
      expect(SP.angemeldet()).toBe(true);
    } finally { await writeFile(datei, roh); L.loeschbuchVergessen(); }
  });

  it("Schalter aus: keine 503, ein Versuch", async () => {
    const { SP, aufrufe } = await reiter();
    await SP.lies();
    expect(aufrufe).toEqual([200]);
  });
});
