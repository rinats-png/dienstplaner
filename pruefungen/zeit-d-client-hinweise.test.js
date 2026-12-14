/* ==========================================================================
   WP-ZEIT, ZEIT-D (Rest) — Hinweise des Geräts beim Stempeln und Anzeige der Gründe für die Leitung
   (docs/acc45/ZEIT-BETRIEBSTAG-VERTRAG.md 4.3, 7.2, 7.5, 7.6; Betreiberentscheidung E5)

   Geprüft:
   - Gerät: letzterKontaktAm (Antwortkopf Date) und monotonMs nur, wenn der Server die Prüfung frisch meldet; sonst sind
     Ereignis und Rumpf unverändert (keine zusätzlichen Daten). Nach Quittung oder Absage liegen die Hinweise nicht mehr.
   - Server: GET /api/bestand meldet `zeitPlausibilitaet` nur mit beiden Schaltern; der Rumpf des Geräts ergibt UHRSPRUNG.
   - Oberfläche: Gründe und Abweichung nur mit Meldung des Servers und Recht staff.edit; sonst dieselbe Ausgabe wie ohne.
   zeit-ok: Alle Zeitpunkte sind feste ISO-Literale; die Uhr des Handlers ist mit vi.setSystemTime fest.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as PUF from "../src/stempelpuffer.js";
import * as Z from "../src/lib/zeit-hinweise.js";
import { StempelBefunde } from "../src/ansichten/korrekturen.jsx";
import { StempelPuffer } from "../src/ansichten/stempelpuffer.jsx";
import { plausZeilen, abweichungText, PLAUS_GRUND_TEXT } from "../src/lib/zeit-hinweise.js";
import { PLAUS_GRUENDE, PLAUS_TEXT_LEITUNG } from "../server/lib/zeitplausibilitaet.mjs";

const DATE = "Wed, 04 Nov 2026 04:55:00 GMT";
const KONTAKT = "2026-11-04T04:55:00.000Z";
const antwortMit = (kopf = {}, ok = true) => ({ ok, headers: new Headers({ date: DATE, ...kopf }) });
const speicherAttrappe = (vorab = {}) => {
  const m = new Map(Object.entries(vorab));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k),
    clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
};

afterEach(() => { Z.zeitHinweiseZuruecksetzen(); vi.unstubAllGlobals(); });

describe("Anker und Hinweise (lib/zeit-hinweise.js)", () => {
  it("ohne Meldung des Servers keine Hinweise, auch mit Kontakt", () => {
    Z.kontaktMerken(antwortMit(), 1000);
    expect(Z.kontaktHinweise(5000)).toBeNull();
    expect(Z.zeitPlausibilitaetAbgemeldet()).toBe(false);          // noch keine Meldung
    Z.zeitPlausibilitaetSetzen(undefined);
    expect(Z.kontaktHinweise(5000)).toBeNull();
    expect(Z.zeitPlausibilitaetAbgemeldet()).toBe(true);
  });
  it("Serverzeit aus Date und monotone Dauer; gemerkte und gescheiterte Antworten zählen nicht", () => {
    Z.zeitPlausibilitaetSetzen(true);
    expect(Z.kontaktHinweise(5000)).toBeNull();                    // noch kein Kontakt
    Z.kontaktMerken(antwortMit(), 1000);
    Z.kontaktMerken(antwortMit({ date: "Wed, 04 Nov 2026 01:00:00 GMT", "x-centric-offline": "ja" }), 2000);
    Z.kontaktMerken(antwortMit({ date: "Wed, 04 Nov 2026 01:00:00 GMT" }, false), 2000);
    Z.kontaktMerken({ ok: true, headers: new Headers() }, 2000);
    expect(Z.kontaktHinweise(61000.4)).toEqual({ letzterKontaktAm: KONTAKT, monotonMs: 60000 });
    Z.zeitHinweiseZuruecksetzen();
    Z.zeitPlausibilitaetSetzen(true);
    expect(Z.kontaktHinweise(61000)).toBeNull();                   // nach dem Abmelden kein Anker
  });
});

describe("Stempelpuffer", () => {
  const neu = (kontakt) => PUF.erfassen(PUF.speicherFluechtig(), { art: "start", inhaber: "i", jetzt: new Date("2026-11-04T05:00:00Z"),
    kennung: () => "k1", ...(kontakt ? { kontakt } : {}) });
  it("ohne Kontakt sind Ereignis und Rumpf wie bisher", async () => {
    const ev = await neu(null);
    expect(Object.keys(ev)).not.toContain("letzterKontaktAm");
    expect(Object.keys(ev)).not.toContain("monotonMs");
    expect(Object.keys(PUF.rumpfFuer(ev)).sort()).toEqual(["accuracy", "art", "clientEventId", "datum", "erfasstAm", "gesendetAm", "inhaber", "lat", "lon", "offline"]);
  });
  it("mit Kontakt gehen genau zwei Felder mit; nach ausdrücklicher Abmeldung des Schalters nicht", async () => {
    const ev = await neu({ letzterKontaktAm: KONTAKT, monotonMs: 300000 });
    const ohne = PUF.rumpfFuer(await neu(null), new Date(0));
    expect(PUF.rumpfFuer(ev, new Date(0))).toEqual({ ...ohne, letzterKontaktAm: KONTAKT, monotonMs: 300000 });
    expect(PUF.rumpfFuer(ev, new Date(0), { mitHinweisen: false })).toEqual(ohne);
  });
  it("wartend bleiben die Hinweise; nach Quittung oder Absage liegen sie nicht mehr", async () => {
    for (const [antwort, zustand] of [[{ status: 200, daten: { ok: true } }, "bestaetigt"], [{ status: 422, daten: {} }, "abgelehnt"], [{ status: 0, daten: null }, "wartet"]]) {
      const sp = PUF.speicherFluechtig();
      await PUF.erfassen(sp, { art: "start", inhaber: "i", kontakt: { letzterKontaktAm: KONTAKT, monotonMs: 1 } });
      await PUF.abarbeiten(sp, "i", async () => antwort);
      const [ev] = await sp.alle();
      expect(ev.zustand).toBe(zustand);
      expect("letzterKontaktAm" in ev, zustand).toBe(zustand === "wartet");
      expect("monotonMs" in ev, zustand).toBe(zustand === "wartet");
    }
  });
});

describe("speicher.js: Meldung des Servers bis zum gesendeten Rumpf", () => {
  async function stempeln(meldung, { offline = false } = {}) {
    vi.resetModules();
    const rumpfe = [];
    vi.stubGlobal("sessionStorage", speicherAttrappe({ "centric:token": "t-pruefung" }));
    vi.stubGlobal("localStorage", speicherAttrappe());
    vi.stubGlobal("indexedDB", undefined);
    vi.stubGlobal("fetch", async (url, opt = {}) => {
      if (url === "/api/bestand")
        return new Response(JSON.stringify({ bestand: { mandanten: [] }, etag: "1", rolle: "mitarbeiter", person: "p1", betrieb: 0, name: "P",
          schreiben: "eigenes", inhaber: "inh", ...meldung }), { status: 200, headers: { "content-type": "application/json", date: DATE,
          ...(offline ? { "x-centric-offline": "ja" } : {}) } });
      rumpfe.push(JSON.parse(opt.body));
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const SP = await import("../src/speicher.js");
    await SP.lies();
    await SP.stempelErfassen("2026-11-04", "start", null);
    await SP.stempelSenden({ sofort: true });
    expect(rumpfe).toHaveLength(1);
    return rumpfe[0];
  }
  it("gemeldet: Kontaktzeit des Servers und monotone Dauer, sonst nichts Neues", async () => {
    const r = await stempeln({ zeitPlausibilitaet: true });
    expect(r.letzterKontaktAm).toBe(KONTAKT);
    expect(Number.isInteger(r.monotonMs) && r.monotonMs >= 0 && r.monotonMs < 60000).toBe(true);
    const ohne = await stempeln({});
    expect(Object.keys(r).filter((k) => !(k in ohne)).sort()).toEqual(["letzterKontaktAm", "monotonMs"]);
  });
  it("nicht gemeldet oder nur aus dem Speicher des Dienstarbeiters: keine Hinweise", async () => {
    for (const r of [await stempeln({}), await stempeln({ zeitPlausibilitaet: "true" }), await stempeln({ zeitPlausibilitaet: true }, { offline: true })]) {
      expect(r).not.toHaveProperty("letzterKontaktAm");
      expect(r).not.toHaveProperty("monotonMs");
    }
  });
});

/* ---- Server ---------------------------------------------------------------------------------------------------------- */
const VORHER = { z: process.env.CENTRIC_ZEITMODELL, p: process.env.CENTRIC_ZEIT_PLAUSIBILITAET };
const setzen = (name, wert) => { if (wert === undefined) delete process.env[name]; else process.env[name] = wert; };

describe("Handler: Meldung und Rumpf des Geräts", () => {
  let wurzel, daten, sitzungAnlegen, B, laden, nr = 0;
  const anfrage = async (pfad, token, rumpf) => {
    nr += 1;
    const kopf = { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "x-forwarded-for": `10.9.0.${nr % 250}`,
      authorization: `Bearer ${token}`, ...(rumpf ? { "content-type": "application/json" } : {}) };
    const a = await daten(new Request(`http://127.0.0.1:3000${pfad}`, { method: rumpf ? "POST" : "GET", headers: kopf,
      ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) }), {});
    return { status: a.status, ...(await a.json()) };
  };
  const sitzung = async (id, rolle = "mitarbeiter") => (await sitzungAnlegen({ bestand: "r1", name: id, rolle, person: id, betrieb: 0,
    mandantId: "m1", einheit: null }, 24 * 60 * 60 * 1000)).token;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-zeit-d-client-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    B = await import("../server/lib/bestand.mjs");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-04T05:00:00Z"));
    await B.bestandSchreiben(laden(), "r1", { version: 9, mandanten: [{ id: "m1", name: "Haus", bundesland: "BY",
      einheiten: [{ id: "e1", name: "WB" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      personen: ["a1", "l1"].map((id) => ({ id, vorname: "V", nachname: id, rolle: id === "l1" ? "leitung" : "mitarbeiter", bereich: "e1",
        personalnummer: `P-${id}`, eintritt: "2020-01-01", wochenstunden: 20, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] })),
      abweichungen: { "a1|2026-11-04": "F" }, abwesenheiten: [], erfassung: {}, einstempeln: {} }] }, { durch: "Pruefung" });
  });
  afterAll(async () => {
    vi.useRealTimers();
    setzen("CENTRIC_ZEITMODELL", VORHER.z); setzen("CENTRIC_ZEIT_PLAUSIBILITAET", VORHER.p);
    if (wurzel) { await rm(wurzel, { recursive: true, force: true }); await rm(`${wurzel}-zustand`, { recursive: true, force: true }); }
  });

  it("GET /api/bestand meldet die Prüfung nur mit Zeitmodell 2 und CENTRIC_ZEIT_PLAUSIBILITAET", async () => {
    for (const [z, p, soll] of [[undefined, undefined, false], ["2", undefined, false], [undefined, "true", false], ["2", "1", false], ["2", "true", true]]) {
      setzen("CENTRIC_ZEITMODELL", z); setzen("CENTRIC_ZEIT_PLAUSIBILITAET", p);
      for (const [id, rolle] of [["a1", "mitarbeiter"], ["l1", "leitung"]]) {
        const r = await anfrage("/api/bestand", await sitzung(id, rolle));
        expect(r.status).toBe(200);
        expect("zeitPlausibilitaet" in r, `${z}/${p}/${rolle}`).toBe(soll);
      }
    }
  });

  it("der Rumpf des Puffers ergibt UHRSPRUNG im Original; die Hinweise selbst werden nicht gespeichert", async () => {
    setzen("CENTRIC_ZEITMODELL", "2"); setzen("CENTRIC_ZEIT_PLAUSIBILITAET", "true");
    const token = await sitzung("a1");
    const inhaber = (await anfrage("/api/bestand", token)).inhaber;
    const ev = await PUF.erfassen(PUF.speicherFluechtig(), { art: "start", inhaber, jetzt: new Date(),
      kontakt: { letzterKontaktAm: "2026-11-04T04:00:00.000Z", monotonMs: 115 * 60000 } });
    expect((await anfrage("/api/stempeln", token, PUF.rumpfFuer(ev, new Date()))).status).toBe(200);
    const st = (await B.bestandLesen(laden(), "r1")).bestand.mandanten[0].einstempeln["a1|2026-11-04"];
    expect(st.zeitStart.plaus).toEqual({ gruende: ["UHRSPRUNG"], deltaMs: -55 * 60000 });
    expect(JSON.stringify(st)).not.toMatch(/letzterKontaktAm|monotonMs/);
  });
});

/* ---- Oberfläche -------------------------------------------------------------------------------------------------------- */
describe("Anzeige für die Leitung", () => {
  const stempel = (mit) => ({ start: "06:00", startAm: "2026-11-04T05:00:00.000Z", markierungen: ["GERAETEZEIT_PRUEFEN"],
    zeitStart: { quelle: "geraet", ...(mit ? { plaus: { gruende: ["VOR_KONTAKT", "REIHENFOLGE"], deltaMs: -300000 } } : {}) } });
  const markup = (rolle, mit) => {
    const personen = [{ id: "a1", vorname: "A", nachname: "Eins", rolle: "mitarbeiter", bereich: "e1" }, { id: "l1", vorname: "L", nachname: "Eins", rolle, bereich: "e1" }];
    const mandant = { id: "m1", personen, einheiten: [{ id: "e1", name: "WB" }], dienstarten: [], abweichungen: {}, abwesenheiten: [], erfassung: {},
      einstempeln: { "a1|2026-11-04": stempel(mit) } };
    return renderToStaticMarkup(h(StempelBefunde, { sitz: { mandant, person: personen[1], rolle }, ym: "2026-11", akt: {} }));
  };

  it("Leitung mit Meldung sieht Grund, Abweichung und den neutralen Satz", () => {
    Z.zeitPlausibilitaetSetzen(true);
    const t = markup("leitung", true);
    expect(t).toContain(`${PLAUS_GRUND_TEXT.VOR_KONTAKT} (VOR_KONTAKT, Abweichung 5 min)`);
    expect(t).toContain("(REIHENFOLGE)");
    expect(t).toContain(PLAUS_TEXT_LEITUNG);
  });
  it("ohne Meldung oder ohne staff.edit: Ausgabe wie ohne plaus", () => {
    expect(markup("leitung", true)).toBe(markup("leitung", false));
    Z.zeitPlausibilitaetSetzen(false);
    expect(markup("leitung", true)).toBe(markup("leitung", false));
    Z.zeitPlausibilitaetSetzen(true);
    for (const rolle of ["mitarbeiter", "betriebsrat", "schichtverantwortung"]) expect(markup(rolle, true), rolle).toBe(markup(rolle, false));
  });
  it("zweites Paar eines geteilten Dienstes: eigene Zeilen", () => {
    expect(plausZeilen({ abschnitt2: { zeitStart: { plaus: { gruende: ["VOR_KONTAKT"], deltaMs: -300000 } }, zeitEnde: { plaus: { gruende: ["SPAET"], deltaMs: null } } } })).toEqual([
      { phase: "Beginn (2. Abschnitt)", text: `${PLAUS_GRUND_TEXT.VOR_KONTAKT} (VOR_KONTAKT, Abweichung 5 min)` },
      { phase: "Ende (2. Abschnitt)", text: `${PLAUS_GRUND_TEXT.SPAET} (SPAET)` }]);
  });
  it("jeder Grund des Servers hat einen Text; Unbekanntes wird nicht gezeigt; keine Wertungswörter", () => {
    expect(Object.keys(PLAUS_GRUND_TEXT)).toEqual([...PLAUS_GRUENDE]);
    expect(plausZeilen({ zeitEnde: { plaus: { gruende: ["<x>", "constructor"], deltaMs: 1 } } })).toEqual([]);
    expect(plausZeilen(undefined)).toEqual([]);
    expect(plausZeilen({ zeitEnde: { plaus: { gruende: ["SPAET"], deltaMs: null } } })).toEqual([{ phase: "Ende", text: `${PLAUS_GRUND_TEXT.SPAET} (SPAET)` }]);
    expect([abweichungText(null), abweichungText(-29000), abweichungText(29 * 60000), abweichungText(-3900000)]).toEqual(["", "29 s", "29 min", "1:05 h"]);
    expect(Object.values(PLAUS_GRUND_TEXT).join(" ")).not.toMatch(/Manipulation|Verdacht|Verstoß/i);
  });
});

describe("ZEIT-D, E5: Informationstext beim Stempeln", () => {
  const markup = () => renderToStaticMarkup(h(StempelPuffer, { akt: {} }));
  it("nur mit Meldung des Servers; sonst bleibt die Ausgabe leer", () => {
    expect(markup()).toBe("");
    Z.zeitPlausibilitaetSetzen(false);
    expect(markup()).toBe("");
    Z.zeitPlausibilitaetSetzen(true);
    const t = markup();
    expect(t).toContain(Z.PLAUS_INFO_TITEL);
    for (const satz of Z.PLAUS_INFO_TEXT) expect(t).toContain(satz);
    expect(Z.PLAUS_INFO_TEXT.join(" ")).not.toMatch(/Manipulation|Verdacht|Verstoß/i);
  });
});
