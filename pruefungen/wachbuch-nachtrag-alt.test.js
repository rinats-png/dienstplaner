/* ==========================================================================
   Wachbuch: Nachtrag zu Einträgen älter als gestern (vorbereitet, Schalter AUS bis zur Betreiberbestätigung, 2026-12-03)

   Vorschlag an den Betreiber: 7 Tage. Gebaut konfigurierbar, ausgeliefert dunkel:
     N1  Schalter CENTRIC_WACHBUCH_NACHTRAG_ALT nur bei genau `true`; Tage CENTRIC_WACHBUCH_NACHTRAG_TAGE (2–31), sonst Vorgabe 7.
         Aus: 1 Tag (heute oder gestern) wie bisher.
     N2  Aus (Vorgabe): ein Nachtrag zu einem Eintrag von vor 3 Tagen → 422 WACHBUCH_TAG, nichts geschrieben.
     N3  An: Nachtrag bis N Tage zurück angenommen (gleiche Regeln: Bezug sichtbar, Posten am Tag, Serverfelder);
         ein NEUER Eintrag (ohne Bezug) bleibt auf heute/gestern beschränkt; älter als N Tage → 422; Zukunft → 422.
     N4  Oberfläche: tagModus — "eintrag" (heute/gestern), "nachtrag" (älter, nur mit Freigabe und innerhalb N), sonst null;
         die Freigabe kommt vom Server (GET /api/bestand `wachbuchNachtragTage`, nur bei an).
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";


vi.mock("../server/lib/branchenmodule.mjs", async (original) => {
  const echt = await original();
  return { ...echt, BRANCHENMODULE: Object.freeze(echt.BRANCHENMODULE.map((x) => (x.id === "wachbuch" ? Object.freeze({ ...x, status: "vorlaeufig" }) : x))) };
});

const { wachbuchAnhaengen, WB, WACHBUCH_RUECKTAGE, WACHBUCH_NACHTRAG_TAGE_VORGABE } = await import("../server/lib/modul-wachbuchweg.mjs");
const { wachbuchNachtragRuecktage } = await import("../server/lib/schalter.mjs");
const { BRANCHENMODULE } = await import("../server/lib/branchenmodule.mjs");
const { tagModus, WachbuchEintrag } = await import("../src/module/wachbuch-eintrag.js");
const { modulKontext } = await import("../src/module/zugriff.js");
const { wachbuchNachtragFristSetzen } = await import("../src/lib/wachbuch-nachtrag-frist.js");

const HEUTE = "2026-12-03";
const tag = (n) => new Date(Date.parse(`${HEUTE}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv" });
const MITBEST = { grundlage: "Betriebsvereinbarung 1/2026 (synthetisch)", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "l1" };
const ALT = (n) => ({ id: `wb-alt0000${n}`, datum: tag(n), uhrzeit: "07:00", objektId: "o1", art: "kontrollgang", text: "Rundgang (synthetisch)",
  vonId: "a1", erfasst: `${tag(n)}T07:05:00.000Z` });
const betrieb = () => ({
  id: "m1", name: "Wache Nord", pakete: ["sicherheit"], einheiten: [{ id: "e1", name: "Team 1" }],
  personen: [person("l1", "leitung"), person("a1", "mitarbeiter")],
  objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "po1", name: "Tor" }] }],
  postenPlan: Object.fromEntries([0, 1, 3, 7, 8, 10].map((n) => [`a1|${tag(n)}`, "po1"])),
  wachbuch: Object.fromEntries([3, 7, 8].map((n) => [`${ALT(n).id}|${ALT(n).datum}`, ALT(n)])),
  einstellungen: { branchenmodule: { wachbuch: { an: true, mitbestimmung: { ...MITBEST } } } },
  abweichungen: {}, abwesenheiten: [], anfragen: [], nachrichten: [],
});
const nachtrag = (n, extra = {}) => ({ datum: tag(n), uhrzeit: "09:00", objektId: "o1", art: "kontrollgang", text: "Ergänzung (synthetisch)",
  nachtragZu: ALT(n).id, ...extra });
const AK = { personId: "a1", rolle: "mitarbeiter" };
const O = (extra = {}) => ({ jetzt: `${HEUTE}T10:00:00.000Z`, id: "wb-servererzeugt1", heute: HEUTE, liste: BRANCHENMODULE, ...extra });

describe("Wachbuch-Nachtrag älter als gestern", () => {
  it("N1: Schalter nur bei genau true; Tage 2–31, sonst Vorgabe 7; aus → 1", () => {
    expect(WACHBUCH_RUECKTAGE).toBe(1);
    expect(WACHBUCH_NACHTRAG_TAGE_VORGABE).toBe(7);
    expect(wachbuchNachtragRuecktage({})).toBe(1);
    for (const w of ["1", "TRUE", "ja", "", " true"]) expect(wachbuchNachtragRuecktage({ CENTRIC_WACHBUCH_NACHTRAG_ALT: w }), w).toBe(1);
    expect(wachbuchNachtragRuecktage({ CENTRIC_WACHBUCH_NACHTRAG_ALT: "true" })).toBe(7);
    expect(wachbuchNachtragRuecktage({ CENTRIC_WACHBUCH_NACHTRAG_ALT: "true", CENTRIC_WACHBUCH_NACHTRAG_TAGE: "14" })).toBe(14);
    for (const w of ["0", "1", "32", "abc", "7.5", "-3", ""])
      expect(wachbuchNachtragRuecktage({ CENTRIC_WACHBUCH_NACHTRAG_ALT: "true", CENTRIC_WACHBUCH_NACHTRAG_TAGE: w }), w).toBe(7);
  });

  it("N2: aus (Vorgabe) — Nachtrag zu einem Eintrag von vor 3 Tagen → 422, nichts geschrieben", () => {
    const m = betrieb();
    const vorher = JSON.stringify(m);
    const r = wachbuchAnhaengen(m, AK, nachtrag(3), O());
    expect(r).toMatchObject({ status: 422, code: WB.TAG });
    expect(JSON.stringify(m)).toBe(vorher);
  });

  it("N3: an (7 Tage) — Nachtrag bis 7 Tage angenommen; neuer Eintrag weiter nur heute/gestern; 8 Tage und Zukunft → 422", () => {
    const o = O({ nachtragRuecktage: 7 });
    for (const n of [3, 7]) {
      const r = wachbuchAnhaengen(betrieb(), AK, nachtrag(n), o);
      expect(r.status, `${n}: ${r.grund}`).toBeUndefined();
      expect(r.eintrag).toMatchObject({ datum: tag(n), nachtragZu: ALT(n).id, vonId: "a1", erfasst: `${HEUTE}T10:00:00.000Z` });
    }
    expect(wachbuchAnhaengen(betrieb(), AK, nachtrag(8), o)).toMatchObject({ status: 422, code: WB.TAG });
    const neu = wachbuchAnhaengen(betrieb(), AK, { ...nachtrag(3), nachtragZu: undefined }, o);
    expect(neu).toMatchObject({ status: 422, code: WB.TAG });
    expect(neu.grund).toMatch(/Nachtrag/);
    expect(wachbuchAnhaengen(betrieb(), AK, { ...nachtrag(3), datum: "2026-12-04" }, o)).toMatchObject({ status: 422, code: WB.TAG });
    /* Posten-Bindung gilt weiter: an Tag 10 eingeteilt, aber außerhalb; an Tag 5 nicht eingeteilt. */
    const m = betrieb();
    m.wachbuch[`wb-alt00005|${tag(5)}`] = { ...ALT(5) };
    expect(wachbuchAnhaengen(m, AK, nachtrag(5), o)).toMatchObject({ status: 403, code: WB.POSTEN });
  });

  it("N3: der Handler liest die Rücktage aus dem Schalter; GET meldet sie nur bei an", () => {
    const q = readFileSync("server/funktionen/daten.mjs", "utf8");
    expect(q).toMatch(/nachtragRuecktage: wachbuchNachtragRuecktage\(\)/);
    expect(q).toMatch(/wachbuchNachtragAltAn\(\) \? \{ wachbuchNachtragTage: wachbuchNachtragRuecktage\(\) \} : \{\}/);
  });

  it("N4: Oberfläche — tagModus", () => {
    expect(tagModus(HEUTE, HEUTE, 0)).toBe("eintrag");
    expect(tagModus(tag(1), HEUTE, 0)).toBe("eintrag");
    expect(tagModus(tag(3), HEUTE, 0)).toBe(null);
    expect(tagModus(tag(3), HEUTE, 7)).toBe("nachtrag");
    expect(tagModus(tag(7), HEUTE, 7)).toBe("nachtrag");
    expect(tagModus(tag(8), HEUTE, 7)).toBe(null);
    expect(tagModus("2026-12-04", HEUTE, 7)).toBe(null);
    expect(tagModus("kaputt", HEUTE, 7)).toBe(null);
  });

  it("N5: Maske — an einem älteren Tag nur Nachtrag (Bezug Pflicht, kein „neuer Eintrag“); ohne Freigabe der Hinweis wie bisher", () => {
    const kk = (tage) => ({ m: betrieb(), datum: tag(3), heute: HEUTE, person: "a1", wachbuchEintragen: true, wachbuchZugriff: "eigene",
      akt: { wachbuchEintragen: async () => ({}) }, wachbuchNachtragTage: tage });
    const html = (x) => renderToStaticMarkup(h(WachbuchEintrag, { k: x }));
    expect(html(kk(0))).toContain("Eingetragen wird nur für heute oder gestern.");
    const an = html(kk(7));
    expect(an).toContain("Nachtrag zu einem Eintrag");
    expect(an).not.toMatch(/— neuer Eintrag —/);
    expect(an).toContain(ALT(3).id);
    expect(html({ ...kk(7), datum: tag(8) })).toMatch(/bis 7 Tage zurück/);
    /* modulKontext reicht die Frist nur gültig weiter (2–31), sonst 0. */
    for (const [ein, aus] of [[7, 7], [31, 31], [1, 0], [32, 0], ["7", 0], [undefined, 0]])
      expect(modulKontext({ sitz: null, kontext: { wachbuchNachtragTage: ein } }).wachbuchNachtragTage, String(ein)).toBe(aus);
    /* Ohne Angabe des Aufrufers: der Merker aus der Serverantwort (src/speicher.js lies → wachbuchNachtragFristSetzen). */
    wachbuchNachtragFristSetzen(14);
    expect(modulKontext({ sitz: null }).wachbuchNachtragTage).toBe(14);
    wachbuchNachtragFristSetzen("14");
    expect(modulKontext({ sitz: null }).wachbuchNachtragTage).toBe(0);
    const sp = readFileSync("src/speicher.js", "utf8");
    expect(sp).toMatch(/wachbuchNachtragFristSetzen\(daten\.wachbuchNachtragTage\)/);
  });
});
