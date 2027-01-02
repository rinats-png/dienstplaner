/* ==========================================================================
   BETREIBERKONSOLE: ZUGÄNGE EINES DATENRAUMS (17.12.2026)

   Lücke: GET /api/zugaenge-uebersicht (Betreiber, ohne Codes und Prüfsummen) und POST /api/zugang-sperren (Betreiber, frische
   Anmeldung) hatten nur für den Demoraum eine Oberfläche. Selbststarts und über „Neuer Mandant“ angelegte Betriebe zeigten
   nur die Zahl der Zugänge. Jetzt: Karte „Zugänge anzeigen“ je Datenraum (src/komponenten/raum-zugaenge.jsx) in
   Betreiber → Selbststarts und Betreiber → Mandanten (Betriebe in eigenen Datenräumen).
   Rechte stehen am Server (pruefungen/si-p5-sonden.test.js: Leitung, Planung, Beschäftigte → 403; ohne Sitzung 401;
   pruefungen/betreiber-restkonsole.test.js: Betreiber sieht und sperrt); hier: Darstellung, Datensparsamkeit, Ablauf, Einhängen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { RaumZugaenge, zugangsZeilen, sperrFrage, sperrAblauf } from "../src/komponenten/raum-zugaenge.jsx";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

const ANTWORT = { bestand: "t-abc", zugaenge: [
  { kennung: "0a1b2c3d", rolle: "leitung", betrieb: 0, name: "Erika Beispiel", gesperrt: true, angelegt: "2026-12-01T08:00:00.000Z" },
  { kennung: "1111aaaa", rolle: "planer", betrieb: 0, name: "Max Muster", gesperrt: false, angelegt: "2026-12-02T08:00:00.000Z", laeuftAb: "2027-01-02T08:00:00.000Z" },
  { kennung: "2222bbbb", rolle: "betreiber", betrieb: 0, name: "Betreiber", gesperrt: false, eigen: true } ] };

describe("Zugänge eines Datenraums: Darstellung ohne Namen", () => {
  it("Zeilen tragen weder Name noch Person; gesperrte stehen zuletzt", () => {
    const z = zugangsZeilen(ANTWORT);
    expect(z.map((x) => x.kennung)).toEqual(["1111aaaa", "2222bbbb", "0a1b2c3d"]);
    for (const x of z) expect(Object.keys(x)).not.toContain("name");
    expect(JSON.stringify(z)).not.toMatch(/Erika|Max Muster/);
    expect(z[1].eigen).toBe(true);
  });
  it("fehlende oder falsche Antwort ergibt eine leere Liste", () => {
    expect(zugangsZeilen(null)).toEqual([]);
    expect(zugangsZeilen({})).toEqual([]);
    expect(zugangsZeilen({ zugaenge: "x" })).toEqual([]);
  });
  it("die Rückfrage nennt Rolle, Betrieb und Kennung, keinen Namen", () => {
    const t = sperrFrage({ kennung: "1111aaaa", rolle: "planer", betrieb: 2, name: "Max Muster" });
    expect(t).toContain("Kennung 1111aaaa");
    expect(t).toContain("Betrieb 2");
    expect(t).not.toContain("Max Muster");
  });
  it("Anfangszustand: nur der Knopf „Zugänge anzeigen“, noch kein Abruf", () => {
    const html = renderToStaticMarkup(h(RaumZugaenge, { raum: "t-abc", api: { zugaengeUebersicht() { throw new Error("kein Abruf"); } } }));
    expect(html).toContain("Zugänge anzeigen");
    expect(html).toContain('data-raum-zugaenge="t-abc"');
    expect(html).not.toContain("Kennung");
  });
});

describe("Zugänge eines Datenraums: Sperren", () => {
  it("Rückfrage verneint: nichts wird aufgerufen", async () => {
    const aufrufe = [];
    const r = await sperrAblauf({ zugangSperren: async (a) => { aufrufe.push(a); return { gesperrt: 1 }; } },
      { kennung: "1111aaaa", rolle: "planer", betrieb: 0 }, () => false);
    expect(r).toEqual({ abgebrochen: true });
    expect(aufrufe).toEqual([]);
  });
  it("bestätigt: sperrt genau diese Kennung und nennt die beendeten Sitzungen", async () => {
    const aufrufe = [];
    const r = await sperrAblauf({ zugangSperren: async (a) => { aufrufe.push(a); return { ok: true, gesperrt: 1, sitzungenBeendet: 2 }; } },
      { kennung: "1111aaaa", rolle: "planer", betrieb: 0 }, () => true);
    expect(aufrufe).toEqual([{ kennung: "1111aaaa" }]);
    expect(r.hinweis).toBe("Zugang 1111aaaa (Planer) gesperrt · 2 Sitzungen beendet.");
  });
  it("der Server lehnt ab (zum Beispiel ohne frische Anmeldung): sein Satz steht im Wortlaut da, kein Erfolg", async () => {
    const r = await sperrAblauf({ zugangSperren: async () => { throw new Error("Bitte melde dich neu an (die Anmeldung ist älter als zwanzig Minuten)."); } },
      { kennung: "1111aaaa", rolle: "planer", betrieb: 0 }, () => true);
    expect(r).toEqual({ fehler: "Bitte melde dich neu an (die Anmeldung ist älter als zwanzig Minuten)." });
  });
  it("nichts gesperrt (schon gesperrt): ein Fehlersatz, kein Erfolgssatz", async () => {
    const r = await sperrAblauf({ zugangSperren: async () => ({ ok: true, gesperrt: 0 }) }, { kennung: "1111aaaa", rolle: "planer" }, () => true);
    expect(r.hinweis).toBeUndefined();
    expect(r.fehler).toMatch(/Kein Zugang gesperrt/);
  });
});

describe("Zugänge eines Datenraums: Einhängen und Rechte", () => {
  it("Selbststarts und eigene Datenräume tragen die Karte je Raum", () => {
    expect(lies("src/ansichten/selbststarts.jsx")).toContain("<RaumZugaenge raum={s.raum} />");
    expect(lies("src/ansichten/betreibermandanten.jsx")).toContain("<RaumZugaenge raum={r.raum} />");
  });
  it("beide Ansichten sind Betreiberansichten (NAV_BETREIBER); der Server prüft jeden Abruf als Betreiber", () => {
    const nav = lies("src/app/navigation.js");
    expect(nav).toContain('["mandanten", "Mandanten"]');
    expect(nav).toContain('["selbststarts", "Selbststarts"]');
    const server = lies("server/funktionen/daten.mjs");
    const i = server.indexOf('pfad === "zugaenge-uebersicht"');
    expect(server.slice(i, i + 900)).toContain('sB.rolle !== "betreiber"');
  });
  it("die Antwort des Servers enthält keine Codes und Prüfsummen; die Karte zeigt nur die gekürzte Kennung", () => {
    const konten = lies("server/lib/konten.mjs");
    const i = konten.indexOf("export async function raumUebersicht");
    expect(konten.slice(i, i + 1400)).toContain("kennung: h.slice(-8)");
    expect(lies("src/komponenten/raum-zugaenge.jsx")).not.toMatch(/pruefsumme|\.name\b/);
  });
});
