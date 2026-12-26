/* W71 Z11 [S] (Betreiberentscheidung 03.12. E-8: ein personengebundener Betreiberzugang): Warnung, wenn mehr als ein
   Betreibercode aktiv ist — in der Betriebslage (/lage, nur Betreiber) und in der Betreiberkonsole, NICHT in /gesund
   (das wäre Preisgabe an jeden, der /gesund erreicht). Nur eine Zahl: keine Codes, Prüfsummen, Räume oder Namen.
   Wegwerfablage, alle Codes synthetisch. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { betreibercodesLage } from "../server/lib/betreibercodes-lage.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = Date.parse("2026-12-04T10:00:00Z");
const B = (felder = {}) => ({ rolle: "betreiber", bestand: "raum-b", mandantId: null, demo: false, ...felder });

describe("betreibercodesLage (rein)", () => {
  it("genau einer aktiv: ok, kein Hinweis", () => {
    expect(betreibercodesLage({ a: B(), x: { rolle: "leitung" } }, JETZT)).toEqual({ aktiv: 1, stufe: "ok", hinweis: null });
  });
  it("zwei aktiv: Warnung mit Zahl und Weg, ohne Kennung", () => {
    const l = betreibercodesLage({ a: B(), b: B({ bestand: "raum-c" }) }, JETZT);
    expect(l).toMatchObject({ aktiv: 2, stufe: "warnung" });
    expect(l.hinweis).toMatch(/2 Betreibercodes aktiv/);
    expect(l.hinweis).toMatch(/E-8/);
    expect(JSON.stringify(l)).not.toMatch(/raum-|"a"|"b"/);
  });
  it("gesperrt, Demo und abgelaufen zählen nicht; keiner aktiv ist eine eigene Stufe", () => {
    const k = { a: B(), g: B({ gesperrt: true }), d: B({ demo: true }), l: B({ laeuftAb: new Date(JETZT - 1000).toISOString() }) };
    expect(betreibercodesLage(k, JETZT).stufe).toBe("ok");
    expect(betreibercodesLage({ g: B({ gesperrt: true }) }, JETZT)).toMatchObject({ aktiv: 0, stufe: "keiner" });
    expect(betreibercodesLage({ a: B(), z: B({ laeuftAb: new Date(JETZT + 86400000).toISOString() }) }, JETZT).stufe).toBe("warnung");
  });
});

let wurzel, laden, lage, sitzungAnlegen, kontoSchreiben, ablageSchluessel, G;
const tokens = {};
let nr = 0;
const anfrage = async (token) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.72.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await lage(new Request(`http://${WIRT}/lage?tage=1`, { headers: kopf }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};
const konto = (code, felder) => kontoSchreiben(laden(), ablageSchluessel(code), { name: `Name ${code}`, bestand: "raum-w71",
  rolle: "betreiber", person: null, betrieb: 0, mandantId: null, demo: false, gruppe: null, hinweis: null,
  angelegt: "2026-11-01T00:00:00.000Z", ...felder });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w71-z11-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  lage = (await import("../server/funktionen/lage.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  G = await import("../server/lib/gesund.mjs");
  await konto("PRUEF-BETR-W7101", {});
  const sitz = (rolle, extra = {}) => sitzungAnlegen({ bestand: "raum-w71", name: rolle, rolle, person: `p_${rolle}`,
    betrieb: 0, mandantId: "m-a", ...extra }, 600000).then((x) => x.token);
  tokens.betreiber = await sitz("betreiber", { person: null, mandantId: null });
  tokens.leitung = await sitz("leitung");
}, 120000);
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("über den echten Handler /lage", { timeout: 120000 }, () => {
  it("negativ: ein Betreibercode — Stufe ok, kein Hinweis", async () => {
    const r = await anfrage(tokens.betreiber);
    expect(r.status).toBe(200);
    expect(r.betreibercodes).toEqual({ aktiv: 1, stufe: "ok", hinweis: null });
  });
  it("positiv: zweiter aktiver Betreibercode — Warnung; ohne Code oder Prüfsumme in der Antwort", async () => {
    await konto("PRUEF-BETR-W7102", { bestand: "raum-w71b" });
    const r = await anfrage(tokens.betreiber);
    expect(r.betreibercodes).toMatchObject({ aktiv: 2, stufe: "warnung" });
    for (const c of ["PRUEF-BETR-W7101", "PRUEF-BETR-W7102"]) {
      expect(r.roh).not.toContain(c);
      expect(r.roh).not.toContain(ablageSchluessel(c).slice(-8));
    }
  });
  it("andere Rollen 403 ohne Angabe", async () => {
    const r = await anfrage(tokens.leitung);
    expect(r.status).toBe(403);
    expect(r.betreibercodes).toBeUndefined();
  });
  it("/gesund kennt die Zahl nicht — weder Detail noch öffentliche Antwort", async () => {
    const z = await G.zustand({ frisch: true });
    expect(JSON.stringify(z)).not.toMatch(/betreibercode/i);
    expect(JSON.stringify(G.oeffentlich(z))).not.toMatch(/betreibercode/i);
    expect(readFileSync(new URL("../server/lib/gesund.mjs", import.meta.url), "utf8")).not.toMatch(/betreibercodes/);
  });
});

describe("Betreiberkonsole", () => {
  it("Karte nur bei Warnung, mit Hinweis; sonst nichts", async () => {
    const { BetreibercodesHinweis } = await import("../src/ansichten/selbststarts.jsx");
    const text = (lage) => renderToStaticMarkup(h(BetreibercodesHinweis, { lage })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    expect(text({ aktiv: 1, stufe: "ok", hinweis: null })).toBe("");
    expect(text({ fehler: "nicht lesbar" })).toBe("");
    expect(text(undefined)).toBe("");
    const t = text(betreibercodesLage({ a: B(), b: B() }, JETZT));
    expect(t).toContain("2 Betreibercodes aktiv");
    expect(t).toContain("Mehr als ein Betreibercode");
  });
});
