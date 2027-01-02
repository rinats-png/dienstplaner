/* ==========================================================================
   WB-1 — Oberfläche des Wachbuch-Schreibwegs (src/module/wachbuch-eintrag.js)

   Geprüft (synthetisch):
   - Rollen der Oberfläche = Rollen des Servers (zugriff.js wachbuchEintragenFuer ↔
     WACHBUCH_EINTRAG_ROLLEN), Demo nie.
   - Formular nur mit Recht, Person, Aktion, Einteilung am Tag und Tag heute/gestern.
   - Hinaus gehen nie vonId, erfasst, einheitId.
   - Die Aktion (src/app/aktionen/branchen.js) übernimmt GENAU den gespeicherten Eintrag der
     Antwort; ein späteres Speichern über PUT mit diesem Stand wird nicht abgewiesen (der Fehler
     des bisherigen Wegs, den der Vorgänger beschrieb), ein selbst gebauter Eintrag ohne
     Serverfelder dagegen schon.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const gesendet = [];
vi.mock("../src/speicher.js", () => ({
  wachbuchEintragen: async (angabe) => {
    gesendet.push(angabe);
    return { ok: true, schluessel: `${angabe.id}|${angabe.datum}`,
      eintrag: { ...angabe, vonId: "a1", erfasst: "2026-11-30T10:00:00.000Z" } };
  },
}));

const { WachbuchEintrag, eintragbareObjekte, tagEintragbar, wachbuchAngabe, neueWachbuchKennung, WACHBUCH_FREITEXT_HINWEIS } = await import("../src/module/wachbuch-eintrag.js");
const { wachbuchEintragenFuer, modulKontext } = await import("../src/module/zugriff.js");
const { WACHBUCH_EINTRAG_ROLLEN, WACHBUCH_ID_MUSTER } = await import("../server/lib/modul-wachbuchweg.mjs");
const { wachbuchZusammen } = await import("../server/lib/modul-wachbuch.mjs");
const { aktionenBranchen } = await import("../src/app/aktionen/branchen.js");

const HEUTE = "2026-11-30";
const m = () => ({
  objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "po1" }] }, { id: "o2", name: "Objekt Süd", posten: [{ id: "po2" }] }],
  postenPlan: { [`a1|${HEUTE}`]: "po1", [`l1|${HEUTE}`]: "po2" },
  wachbuch: {},
});
const k = (extra = {}) => ({ m: m(), datum: HEUTE, heute: HEUTE, person: "a1", wachbuchEintragen: true,
  akt: { wachbuchEintragen: async () => ({}) }, ...extra });
const html = (kk) => renderToStaticMarkup(h(WachbuchEintrag, { k: kk }));

describe("Rollen der Oberfläche wie am Server", () => {
  it("wachbuchEintragenFuer = WACHBUCH_EINTRAG_ROLLEN, nie Demo, sonst nein", () => {
    for (const r of ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat", "kunde", "betreiber", "", null, undefined, "gast"])
      expect(wachbuchEintragenFuer(r), String(r)).toBe(WACHBUCH_EINTRAG_ROLLEN.includes(/** @type {any} */ (r)));
    for (const r of WACHBUCH_EINTRAG_ROLLEN) expect(wachbuchEintragenFuer(r, { demo: true }), r).toBe(false);
  });
  it("modulKontext nach Zugangsrolle (App-Form: rolle „kunde“, Zugangsrolle maßgeblich), Demo aus", () => {
    const app = (zugangRolle, demo = false) => ({ rolle: "kunde", zugangRolle, demo, mandant: { personen: [] }, person: { id: "x" } });
    expect(modulKontext({ sitz: app("mitarbeiter") }).wachbuchEintragen).toBe(true);
    expect(modulKontext({ sitz: app("leitung") }).wachbuchEintragen).toBe(true);
    expect(modulKontext({ sitz: app("leitung", true) }).wachbuchEintragen).toBe(false);
    for (const r of ["subplaner", "betriebsrat", "kunde", null]) expect(modulKontext({ sitz: app(r) }).wachbuchEintragen, String(r)).toBe(false);
    expect(modulKontext({}).wachbuchEintragen).toBe(false);
  });
});

describe("Formular", () => {
  it("nur mit Recht, Person, Aktion — sonst nichts", () => {
    expect(html(k())).toContain('aria-label="Wachbucheintrag"');
    for (const x of [{ wachbuchEintragen: false }, { person: null }, { akt: null }, { akt: {} }]) expect(html(k(x)), JSON.stringify(x)).toBe("");
  });
  it("nur Objekte der eigenen Einteilung am Tag; ohne Einteilung ein Hinweis statt Formular", () => {
    expect(eintragbareObjekte(m(), "a1", HEUTE).map((o) => o.id)).toEqual(["o1"]);
    const t = html(k());
    expect(t).toContain("Objekt Nord");
    expect(t).not.toContain("Objekt Süd");
    expect(html(k({ person: "a9" }))).toContain("auf einem Posten eines Objekts eingeteilt");
    expect(html(k({ person: "a9" }))).not.toContain("<form");
  });
  it("nur heute oder gestern", () => {
    expect(tagEintragbar(HEUTE, HEUTE)).toBe(true);
    expect(tagEintragbar("2026-11-29", HEUTE)).toBe(true);
    expect(tagEintragbar("2026-11-28", HEUTE)).toBe(false);
    expect(tagEintragbar("2026-12-01", HEUTE)).toBe(false);
    /* Älter als gestern: nur Nachtrag (bis 7 Tage, Betreiberentscheidung 2026-12-03 §2); älter als 7 Tage: nur der Hinweis. */
    expect(html(k({ datum: "2026-11-20" }))).toContain("nur für heute oder gestern");
  });
  it("Hinweis zum Freitext und zur Unveränderlichkeit; keine Feldwerte für Verfasser oder Zeit", () => {
    const t = html(k());
    expect(t).toContain(WACHBUCH_FREITEXT_HINWEIS.slice(0, 40));
    expect(t).toContain("lässt sich nicht ändern");
    expect(t).not.toMatch(/vonId|erfasst|einheitId/);
  });
  it("hinaus gehen nur die erlaubten Felder; Kennung in der Form des Servers", () => {
    const a = wachbuchAngabe({ id: "wb-x1y2z3a4", datum: HEUTE, uhrzeit: "08:00", objektId: "o1", art: "hinweis", text: "t",
      ...(/** @type {any} */ ({ vonId: "l1", erfasst: "1999", einheitId: "e1" })) });
    expect(Object.keys(a).sort()).toEqual(["art", "datum", "id", "objektId", "text", "uhrzeit"]);
    for (let i = 0; i < 20; i++) expect(neueWachbuchKennung()).toMatch(WACHBUCH_ID_MUSTER);
  });
});

describe("Aktion: Serverfelder übernehmen statt selbst bauen", () => {
  it("spiegelt genau den Eintrag der Antwort in den Betrieb der Sitzung; ein PUT mit diesem Stand geht durch", async () => {
    let gespiegelt = null;
    const s2 = { session: { mandantId: "m1" }, mandanten: [{ id: "m1", ...m() }, { id: "m2", wachbuch: {} }] };
    const akt = aktionenBranchen({ mUpd: () => {}, sitz: {}, serverstandNachladen: async (f) => { gespiegelt = f(s2); } });
    const angabe = { id: "wb-abc123def", datum: HEUTE, uhrzeit: "08:00", objektId: "o1", art: "hinweis", text: "synthetisch" };
    const erg = await akt.wachbuchEintragen(angabe);
    expect(gesendet.at(-1)).toEqual(angabe);
    expect(gespiegelt.mandanten[0].wachbuch[erg.schluessel]).toEqual(erg.eintrag);
    expect(gespiegelt.mandanten[1]).toEqual(s2.mandanten[1]);
    /* Gespeicherter Stand = Antwort des Servers. Der gespiegelte Client-Stand (JSON-Weg wie beim Senden) gilt als unverändert … */
    const alt = { ...m(), wachbuch: { [erg.schluessel]: erg.eintrag } };
    const neu = JSON.parse(JSON.stringify(gespiegelt.mandanten[0]));
    const ktx = { person: "l1", jetzt: "2026-11-30T11:00:00.000Z", darfEintragen: () => true };
    expect(wachbuchZusammen(alt, neu, ktx).grund).toBeUndefined();
    /* … ein selbst gebauter Eintrag ohne Serverfelder (der frühere Weg) würde das Speichern abweisen. */
    const selbst = { ...neu, wachbuch: { [erg.schluessel]: angabe } };
    expect(wachbuchZusammen(alt, selbst, ktx).grund).toMatch(/nicht geändert oder entfernt/);
  });
});
