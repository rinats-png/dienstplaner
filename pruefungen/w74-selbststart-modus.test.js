/* ==========================================================================
   W74 [S] — Z14/B3-3: Oberfläche des personengebundenen Selbststarts

   Blocker laut docs/kennzahlen/funktionen.json (Z14, intern): „Selbststart-Oberfläche für B3-3 (src/main.jsx zeigt die
   Rollenauswahl weiter, Schalter CENTRIC_SELBSTSTART_PERSONENGEBUNDEN aus)“. Der Server gibt unter dem Schalter nur den
   Leitungscode aus; die Oberfläche bot trotzdem Zusatzrollen an, die still verworfen wurden.

   GET /starten/modus sagt der Oberfläche VOR dem Anlegen, ob nur die Leitung entsteht:
     - Selbststart aus: 403 mit der bekannten Absage, ohne Auskunft über den zweiten Schalter.
     - Selbststart an: 200 { personengebunden } — an nur bei genau `true`; sonst nichts (kein Raum, keine Datei,
       kein Zählerstand der Bremse).
     - Andere Methode als GET auf /starten/modus: 405. GET /starten bleibt 405 (unverändert).
   Die Oberfläche (src/main.jsx, SelbstStarten) blendet die Rollenauswahl aus, sendet dann keine Rollen und zeigt
   nach dem Anlegen den Hinweis des Servers (einladen). Schalter bleiben aus (dunkel).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const P = "CENTRIC_SELBSTSTART_PERSONENGEBUNDEN";
let wurzel, handler;
const alt = {};

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_SELBSTSTART", P]) alt[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w74-modus-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  handler = (await import("../server/funktionen/starten.mjs")).default;
});
afterAll(async () => {
  for (const [k, v] of Object.entries(alt)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await rm(wurzel, { recursive: true, force: true });
});
beforeEach(() => { delete process.env.CENTRIC_SELBSTSTART; delete process.env[P]; });

async function dateien(ordner = wurzel) {
  const aus = [];
  for (const e of await readdir(ordner, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(ordner, e.name);
    if (e.isDirectory()) aus.push(...await dateien(p)); else aus.push(path.relative(wurzel, p));
  }
  return aus.sort();
}
const anfrage = (pfad, methode = "GET") => handler(new Request(`http://127.0.0.1:3000${pfad}`, {
  method: methode, headers: { "x-forwarded-for": "10.74.0.1", ...(methode === "GET" ? {} : { "content-type": "application/json" }) },
  ...(methode === "GET" ? {} : { body: "{}" }) }));

describe("GET /starten/modus", () => {
  it("Selbststart aus: 403 mit der bekannten Absage, ohne Auskunft über den zweiten Schalter", async () => {
    process.env[P] = "true";
    const a = await anfrage("/starten/modus");
    expect(a.status).toBe(403);
    const d = await a.json();
    expect(d).toEqual({ ok: false, fehler: expect.any(String) });
    expect(d.fehler).toBe("Der Selbststart ist derzeit nicht freigeschaltet. Zugang nur mit Zugangscode.");
    expect(d).not.toHaveProperty("personengebunden");
  });

  it("Selbststart an: personengebunden nur bei genau `true`", async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    for (const w of [undefined, "", "1", "TRUE", "ja", " true"]) {
      if (w === undefined) delete process.env[P]; else process.env[P] = w;
      const a = await anfrage("/starten/modus");
      expect(a.status, String(w)).toBe(200);
      expect(await a.json(), String(w)).toEqual({ personengebunden: false, rechtstextStand: "R3-test" });
    }
    process.env[P] = "true";
    const a = await anfrage("/starten/modus");
    expect(a.status).toBe(200);
    expect(a.headers.get("cache-control")).toBe("no-store");
    expect(await a.json()).toEqual({ personengebunden: true, rechtstextStand: "R3-test" });
  });

  it("schreibt nichts: kein Raum, kein Konto, kein Zählerstand der Bremse", async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    process.env[P] = "true";
    const vorher = await dateien();
    for (let i = 0; i < 12; i++) expect((await anfrage("/starten/modus")).status).toBe(200);
    expect(await dateien()).toEqual(vorher);
  });

  it("andere Methoden auf /starten/modus 405; GET /starten bleibt 405, unbekannter Unterweg 404", async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    for (const m of ["POST", "PUT", "DELETE"]) expect((await anfrage("/starten/modus", m)).status, m).toBe(405);
    expect((await anfrage("/starten")).status).toBe(405);
    expect((await anfrage("/starten/modus/x")).status).toBe(404);
  });
});

describe("Oberfläche SelbstStarten (src/main.jsx)", () => {
  let quelle;
  beforeAll(async () => {
    const text = await readFile(new URL("../src/main.jsx", import.meta.url), "utf8");
    const ab = text.indexOf("function SelbstStarten(");
    quelle = text.slice(ab, text.indexOf("\nfunction ", ab + 10));
  });

  it("fragt den Modus vor dem Anlegen ab", () => {
    expect(quelle).toContain('fetch("/starten/modus"');
    expect(quelle).toMatch(/setNurLeitung\(/);
  });
  it("blendet die Rollenauswahl aus und sendet keine Rollen, wenn nur die Leitung entsteht", () => {
    expect(quelle).toMatch(/\{!nurLeitung && \(/);
    expect(quelle).toMatch(/nurLeitung \? \{\} : \{ rollen \}/);
    expect(quelle).toContain("Es entsteht nur der Zugang der Organisationsleitung.");
  });
  it("zeigt nach dem Anlegen den Hinweis des Servers zum Einladen", () => {
    expect(quelle).toMatch(/fertig\.einladen && fertig\.hinweis/);
  });
  it("ohne Antwort des Modus bleibt die bisherige Auswahl (der Server entscheidet ohnehin)", () => {
    expect(quelle).toMatch(/useState\(false\)[^\n]*nurLeitung|nurLeitung, setNurLeitung\] = useState\(false\)/);
  });
});
