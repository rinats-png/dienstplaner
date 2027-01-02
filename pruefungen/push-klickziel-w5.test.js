/* ==========================================================================
   KLICKZIEL DER MITTEILUNG UND LANDEPUNKT NACH DEM IMPORT (W5)

   Befund aus dem Push-Browsernachweis: Der Server schickt `ziel` als
   Stichwort der Ansicht („lage“, „pruef“, „personal“, …; zustellregeln.mjs
   pushZiel), der Dienstarbeiter erwartete einen Pfad — jeder Klick öffnete
   „/“, die Ansicht ging verloren. Und bei offenem Fenster holte er es nur
   nach vorn.

   Jetzt:
   - sw.js macht aus dem Stichwort die Verknüpfungsadresse „/?ansicht=<id>“
     (dieselbe wie die Manifest-Verknüpfungen, WP-37), tag bleibt das
     Stichwort. Bei offenem Fenster bekommt dieses eine Nachricht und wird
     nach vorn geholt; sonst öffnet der Klick die Adresse.
   - Welche Ansicht die Person sehen darf, entscheidet weiter die Oberfläche
     (Navigation samt Rechten, verknuepfungAnwenden) — ein Stichwort vergibt
     kein Recht.
   - Nach einer Import-Übernahme lädt die Seite mit „/?ansicht=personal“
     statt nackt neu: man landet wieder bei „Personal“, nicht auf „Start“.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const lies = (p) => readFileSync(path.join(process.cwd(), p), "utf8");

/** Führt public/sw.js mit Attrappen aus. */
function sw({ fenster = [] } = {}) {
  const handler = {}, gezeigt = [], geoeffnet = [], nachrichten = [], fokus = [];
  const self = { location: { origin: "https://app.example" }, addEventListener: (t, f) => { (handler[t] ||= []).push(f); },
    registration: { showNotification: async (titel, opt) => { gezeigt.push({ titel, opt }); } },
    clients: { matchAll: async () => fenster.map((url, i) => ({ url, postMessage: (d) => nachrichten.push({ i, d }), focus: async () => { fokus.push(i); } })),
      openWindow: async (u) => { geoeffnet.push(u); }, claim: async () => {} },
    skipWaiting: () => {} };
  new Function("self", "caches", "fetch", lies("public/sw.js"))(self, {}, async () => { throw new Error("kein Netz"); });
  const push = async (nutzlast) => { const w = []; handler.push[0]({ data: { json: () => nutzlast }, waitUntil: (p) => w.push(p) }); await Promise.all(w); return gezeigt.at(-1); };
  const klick = async (ziel) => { const w = []; handler.notificationclick[0]({ notification: { close: () => {}, data: { ziel } }, waitUntil: (p) => w.push(p) }); await Promise.all(w); };
  return { push, klick, geoeffnet, nachrichten, fokus };
}

describe("Dienstarbeiter: Stichwort → Verknüpfungsadresse, tag bleibt", () => {
  it("push: data.ziel ist „/?ansicht=<stichwort>“, tag das Stichwort", async () => {
    const s = sw();
    for (const z of ["lage", "pruef", "personal", "notruf", "tausch", "meine"]) {
      const g = await s.push({ titel: "T", text: "X", ziel: z });
      expect(g.opt.tag, z).toBe(z);
      expect(g.opt.data.ziel, z).toBe(`/?ansicht=${z}`);
    }
  });
  it("kein gültiges Stichwort: „/“ und tag „centric“ (fremde Adressen, Großschreibung, Sonderzeichen)", async () => {
    const s = sw();
    for (const z of ["https://evil.example/", "//evil", "LAGE", "lage&x=1", "a".repeat(21), "", null, 7, undefined]) {
      const g = await s.push({ titel: "T", text: "X", ziel: z });
      expect(g.opt.data.ziel, String(z)).toBe("/");
      expect(g.opt.tag, String(z)).toBe("centric");
    }
  });
  it("Klick ohne offenes Fenster öffnet die Adresse; Fremdes bleibt „/“", async () => {
    const s = sw();
    for (const z of ["/?ansicht=lage", "/?ansicht=lage&x=1", "/?ansicht=LAGE", "/?ansicht=", "//?ansicht=lage", "https://evil.example/?ansicht=lage", "lage", "/ok"])
      await s.klick(z);
    expect(s.geoeffnet).toEqual(["/?ansicht=lage", "/", "/", "/", "/", "/", "/", "/ok"]);
  });
  it("Klick mit offenem Fenster: Nachricht an dieses Fenster und nach vorn, kein zweites Fenster", async () => {
    const s = sw({ fenster: ["https://fremd.example/", "https://app.example/"] });
    await s.klick("/?ansicht=pruef");
    expect(s.geoeffnet).toEqual([]);
    expect(s.fokus).toEqual([1]);
    expect(s.nachrichten).toEqual([{ i: 1, d: { art: "verknuepfung-oeffnen", adresse: "/?ansicht=pruef" } }]);
  });
  it("Klick mit offenem Fenster und Ziel „/“: nur nach vorn, keine Nachricht", async () => {
    const s = sw({ fenster: ["https://app.example/plan"] });
    await s.klick(undefined);
    expect(s.fokus).toEqual([0]);
    expect(s.nachrichten).toEqual([]);
  });
});

describe("Oberfläche: Stichwort → Ansicht, mit Navigation und Rechten", () => {
  let A, V;
  const sitz = (rolle, extra = {}) => {
    const m = A.leererMandant("Klickziel", "pflege");
    const p = { ...A.zugangsPerson(rolle, m.einheiten[0].id, 1), id: "p", rolle, ...extra };
    m.personen = [p];
    return { rolle: "kunde", db: {}, mandant: m, person: p, zugangRolle: rolle };
  };
  beforeAll(async () => {
    A = await import("../src/App.jsx");
    V = await import("../src/verknuepfung.js");
  }, 120000);

  it("Stichworte der Mitteilungen werden Ansichten; Kurzformen des Servers (notruf, tausch) auf ihre Ansicht", () => {
    expect(V.verknuepfungsZiel("?ansicht=lage")).toEqual({ art: "ansicht", id: "lage" });
    expect(V.verknuepfungsZiel("?ansicht=pruef")).toEqual({ art: "ansicht", id: "pruef" });
    expect(V.verknuepfungsZiel("?ansicht=personal")).toEqual({ art: "ansicht", id: "personal" });
    expect(V.verknuepfungsZiel("?ansicht=notruf")).toEqual({ art: "ansicht", id: "notrufe" });
    expect(V.verknuepfungsZiel("?ansicht=tausch")).toEqual({ art: "ansicht", id: "boerse" });
    for (const s of ["?ansicht=betreiber", "?ansicht=mandanten", "?ansicht=__proto__", "?ansicht=constructor", "?ansicht=toString", "?ansicht=Lage"])
      expect(V.verknuepfungsZiel(s), s).toBeNull();
  });

  it("je Rolle: nur, was die Navigation der Person zeigt", () => {
    const z = (a) => V.verknuepfungsZiel(`?ansicht=${a}`);
    expect(A.verknuepfungFuer(sitz("leitung"), z("lage"))).toEqual({ art: "ansicht", id: "lage", mobilTab: null });
    expect(A.verknuepfungFuer(sitz("planer"), z("pruef"))).toEqual({ art: "ansicht", id: "pruef", mobilTab: null });
    expect(A.verknuepfungFuer(sitz("leitung"), z("personal"))).toEqual({ art: "ansicht", id: "personal", mobilTab: null });
    /* Betriebsrat: Dienstarten (org.edit) stehen nicht in seiner Navigation */
    expect(A.verknuepfungFuer(sitz("betriebsrat"), z("dienste"))).toBeNull();
    /* Schichtverantwortung: Datenmitnahme (org.edit) nicht */
    expect(A.verknuepfungFuer(sitz("subplaner"), z("mitnahme"))).toBeNull();
  });

  it("Telefon (Beschäftigte im Schichtdienst): Reiter statt Ansicht", () => {
    const z = (a) => V.verknuepfungsZiel(`?ansicht=${a}`);
    expect(A.verknuepfungFuer(sitz("mitarbeiter"), z("meine"))).toEqual({ art: "ansicht", id: "meine", mobilTab: "plan" });
    expect(A.verknuepfungFuer(sitz("mitarbeiter"), z("tausch"))).toEqual({ art: "ansicht", id: "boerse", mobilTab: "anliegen" });
    expect(A.verknuepfungFuer(sitz("mitarbeiter"), z("antraege"))).toEqual({ art: "ansicht", id: "start", mobilTab: "anliegen" });
    /* Personal gibt es für sie nicht — kein Reiter, keine Ansicht */
    expect(A.verknuepfungFuer(sitz("mitarbeiter"), z("personal"))).toBeNull();
  });

  it("Nachricht des Dienstarbeiters bei offenem Fenster: nur die Verknüpfungsadresse, dieselben Rechte", () => {
    expect(V.zielAusNachricht({ art: "verknuepfung-oeffnen", adresse: "/?ansicht=lage" })).toEqual({ art: "ansicht", id: "lage" });
    for (const d of [null, "x", {}, { art: "anders", adresse: "/?ansicht=lage" }, { art: "verknuepfung-oeffnen", adresse: "https://evil/?ansicht=lage" },
      { art: "verknuepfung-oeffnen", adresse: "/?ansicht=lage&x=1" }, { art: "verknuepfung-oeffnen", adresse: "/?ansicht=krank" }])
      expect(V.zielAusNachricht(d), JSON.stringify(d)).toBeNull();
    expect(V.verknuepfungFuerKunde(sitz("leitung"), { art: "ansicht", id: "lage" })).toEqual({ art: "ansicht", id: "lage", mobilTab: null });
    expect(V.verknuepfungFuerKunde(sitz("mitarbeiter"), { art: "ansicht", id: "personal" })).toBeNull();
    expect(V.verknuepfungFuerKunde({ rolle: "betreiber" }, { art: "ansicht", id: "lage" })).toBeNull();
    /* dieselbe Entscheidung wie die Verknüpfung beim Öffnen (mobil.jsx verknuepfungFuer) */
    for (const r of ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"])
      for (const a of ["lage", "pruef", "personal", "meine", "boerse", "notrufe", "antraege"])
        expect(V.verknuepfungFuerKunde(sitz(r), { art: "ansicht", id: a }), `${r}/${a}`).toEqual(A.verknuepfungFuer(sitz(r), { art: "ansicht", id: a }));
  });

  it("die Oberfläche hört auf den Dienstarbeiter (Ansicht) und die Telefonschale auf den Reiter", () => {
    const pw = lies("src/app/persoenliche-wirkung.js");
    expect(pw).toMatch(/serviceWorker/);
    expect(pw).toMatch(/zielAusNachricht\(/);
    expect(pw).toMatch(/verknuepfungFuerKunde\(/);
    expect(lies("src/ansichten/mobil.jsx")).toMatch(/useEffect\(\(\) => reiterHoeren\(setTab\), \[\]\);/);
  });
});

describe("Import: nach der Übernahme wieder bei „Personal“", () => {
  it("beide Dateiwege laden mit der Verknüpfungsadresse von „Personal“ neu", async () => {
    const V = await import("../src/verknuepfung.js");
    expect(V.verknuepfungsAdresse("personal")).toBe("/?ansicht=personal");
    const q = lies("src/ansichten/import.jsx");
    expect(q).not.toMatch(/nachUebernahme=\{\(\) => window\.location\.reload\(\)\}/);
    expect(q.match(/nachUebernahme=\{nachUebernahme\}/g)).toHaveLength(2);
    expect(q).toMatch(/const nachUebernahme = \(\) => window\.location\.assign\(verknuepfungsAdresse\("personal"\)\);/);
  });
});
