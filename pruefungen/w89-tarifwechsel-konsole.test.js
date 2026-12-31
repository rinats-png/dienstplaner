/* ==========================================================================
   W89 (F2, Koordinator nach dem Opus-Review) — Betreiberkonsole: Formular für POST /api/tarifwechsel

   K1  Ohne Schalter (die Betreibersicht trägt kein `tarifVerlauf`): Konsole wie heute — Tarifauswahl, kein Formular.
   K2  Mit Schalter (Sicht trägt `tarifVerlauf`, auch leer): keine Tarifauswahl mehr; „Tarif wechseln“ öffnet ein schlichtes
       Formular aus vorhandenen Bausteinen: Tarif (aktuelle Preisversion, ohne den vereinbarten), Bezug auf die Zustimmung
       (höchstens 120 Zeichen), Wirkung ab (nur Folgemonat bis zwölf Monate danach, Betriebstag Europe/Berlin), frischer Code.
       Ein vorgemerkter Wechsel steht als Hinweis da, ein zweiter ist gesperrt (der Server antwortet sonst 409).
   K3  Aktion: schickt { mandantId, zu, zustimmung, ab, zweifaktor } an /api/tarifwechsel, lädt danach den Serverstand nach.
   K4  Server: mit Schalter trägt die Betreibersicht immer eine Liste (auch leer); mitgeschickt bleibt sie wirkungslos.
   Synthetische Daten. Aufruf: npm run pruefung:g9
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BetreiberMandanten, TarifwechselFormular } from "../src/ansichten/betreibermandanten.jsx";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";
import { demobestand, betreiberSicht } from "../src/lib/fachlogik.js";
import { aktionenBetreiber } from "../src/app/aktionen/betreiber.js";
import { AKTUELLE_PREISVERSION, PREISVERSIONEN } from "../server/lib/preise.mjs";
import * as R from "../server/lib/rechte.mjs";

const SCHALTER = "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG";
const am = (iso) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(iso)); };
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); delete process.env[SCHALTER]; });
const selects = (x) => (x.match(/<select/g) || []).length;
const mitVerlauf = (verlauf) => { const db = demobestand(); db.mandanten = db.mandanten.map((m) => ({ ...m, tarifVerlauf: verlauf })); return db; };
const liste = (db) => renderToStaticMarkup(h(BetreiberMandanten, { db, akt: {}, oeffne: () => {} }));

describe("K1/K2 Konsole", () => {
  it("K1 ohne Verlauf in der Sicht: Tarifauswahl wie heute, kein Formular", () => {
    const db = demobestand();
    const x = liste(db);
    expect(selects(x)).toBe(2 * db.mandanten.length);                 // Status und Tarif je Betrieb
    expect(x).not.toContain("Tarif wechseln");
  });
  it("K2 mit Verlauf (auch leer): keine Tarifauswahl, je Betrieb „Tarif wechseln“ mit dem vereinbarten Tarif", () => {
    const db = mitVerlauf([]);
    const x = liste(db);
    expect(selects(x)).toBe(db.mandanten.length);                     // nur noch der Status
    expect((x.match(/>Tarif wechseln</g) || []).length).toBe(db.mandanten.length);
  });
  it("K2 Formular: Tarife der aktuellen Preisversion ohne den vereinbarten, Zustimmung bis 120, nur Folgemonat bis +12, Codefeld", () => {
    am("2026-12-31T23:30:00Z");                                       // in Berlin schon der 01.01.2027
    const s = { ...betreiberSicht(demobestand(), demobestand().mandanten[0]), tarif: "pro", tarifVerlauf: [] };
    const x = renderToStaticMarkup(h(TarifwechselFormular, { s, akt: {}, offenVorgabe: true }));
    const erwartet = PREISVERSIONEN[AKTUELLE_PREISVERSION].tarife.filter((t) => t.id !== "pro").map((t) => t.id);
    for (const id of erwartet) expect(x).toContain(`value="${id}"`);
    expect(x).not.toContain('value="pro"');
    expect(x).toMatch(/maxLength="120"|maxlength="120"/);
    const monate = [...x.matchAll(/value="(\d{4}-\d{2})"/g)].map((m) => m[1]);
    expect(monate[0]).toBe("2027-02");
    expect(monate).toHaveLength(13);
    expect(monate.at(-1)).toBe("2028-02");
    expect(monate).not.toContain("2027-01");
    expect(x).toMatch(/autocomplete="one-time-code"/i);
  });
  it("K2 vorgemerkter Wechsel: Hinweis mit Monat, kein zweiter Wechsel", () => {
    am("2026-12-10T09:00:00Z");
    const s = { ...betreiberSicht(demobestand(), demobestand().mandanten[0]), tarif: "basis",
      tarifVerlauf: [{ ab: "2027-01", von_tarif: "pro", zu_tarif: "basis", datum: "2026-12-09", von: "Betreiber", zustimmung: "AZ-SYN-89" }] };
    const x = renderToStaticMarkup(h(TarifwechselFormular, { s, akt: {} }));
    expect(x).toContain("ab 2027-01");
    expect(x).toMatch(/<button[^>]*disabled=""[^>]*>Tarif wechseln<\/button>/);
  });
  it("W18-01 BetreiberMandanten & BetreiberDetail: tarif: null/\"\" zeigt Ohne Tarif und 0 € statt Basis (89 €)", () => {
    for (const leer of [null, ""]) {
      const db = demobestand();
      const m = { ...db.mandanten[0], tarif: leer, status: "aktiv", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [], pakete: [], standorte: [{ id: "s1", name: "HQ" }], personen: [] };
      const einzel = { ...db, mandanten: [m], rechnungen: [] };
      const htmlListe = liste(einzel);
      expect(htmlListe, String(leer)).toContain("0\u00a0€");
      expect(htmlListe, String(leer)).toContain("0 von 1 zahlend");
      expect(htmlListe, String(leer)).not.toContain("89,00");
      const htmlDetail = renderToStaticMarkup(h(BetreiberDetail, { db: einzel, akt: {}, mandantId: m.id, zurueck: () => {} }));
      expect(htmlDetail, String(leer)).toContain("Tarif Ohne Tarif");
      expect(htmlDetail, String(leer)).toContain("Grundgebühr Ohne Tarif");
      expect(htmlDetail, String(leer)).toContain("Kein gültiger Tarif hinterlegt");
      expect(htmlDetail, String(leer)).not.toContain("Grundgebühr Basis");
      expect(htmlDetail, String(leer)).not.toContain("89,00");
    }
  });
});

describe("K3 Aktion", () => {
  it("schickt die Angaben an /api/tarifwechsel und lädt den Serverstand nach", async () => {
    const gesendet = [];
    vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
    vi.stubGlobal("fetch", async (url, o) => { gesendet.push([url, JSON.parse(o.body)]);
      return new Response(JSON.stringify({ ok: true, tarif: "basis", ab: "2027-01", tarifVerlauf: [{ ab: "2027-01" }] }), { status: 200 }); });
    const db = { mandanten: [{ id: "m1", name: "Synth", tarif: "pro" }] };
    let nachgeladen = null;
    const meldungen = [];
    const a = aktionenBetreiber({ db, melde: (t) => meldungen.push(t), upd: () => { throw new Error("nicht lokal"); }, bLog: (s) => s,
      serverstandNachladen: async (f) => { nachgeladen = f(db); } });
    const d = await a.tarifWechseln("m1", { zu: "basis", zustimmung: "AZ-SYN-89", ab: "2027-01", zweifaktor: "123456" });
    expect(d.ab).toBe("2027-01");
    expect(gesendet).toEqual([["/api/tarifwechsel", { zu: "basis", zustimmung: "AZ-SYN-89", ab: "2027-01", zweifaktor: "123456", mandantId: "m1" }]]);
    expect(nachgeladen.mandanten[0]).toMatchObject({ tarif: "basis", tarifVerlauf: [{ ab: "2027-01" }] });
    expect(meldungen[0]).toContain("ab 2027-01");
  });
  it("ein Fehler des Servers geht mit Code an das Formular, nichts wird gespiegelt", async () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ fehler: "Unbekannter Tarif.", code: "TARIF_UNBEKANNT" }), { status: 422 }));
    let gespiegelt = false;
    const a = aktionenBetreiber({ db: { mandanten: [] }, melde() {}, upd: () => { gespiegelt = true; }, bLog: (s) => s,
      serverstandNachladen: async () => { gespiegelt = true; } });
    await expect(a.tarifWechseln("m1", { zu: "x", zustimmung: "AZ", ab: "2027-01", zweifaktor: "1" })).rejects.toMatchObject({ status: 422, code: "TARIF_UNBEKANNT" });
    expect(gespiegelt).toBe(false);
  });
});

describe("K4 Server", () => {
  const BT = { rolle: "betreiber", person: null, betrieb: 0 };
  const g = () => ({ version: 9, mandanten: [{ id: "m1", name: "Synth", status: "aktiv", tarif: "pro", einheiten: [], personen: [], dienstarten: [] }] });
  it("mit Schalter: Betreibersicht trägt eine leere Liste; ohne Schalter fehlt sie; Rundweg speichert sie nicht", () => {
    expect(R.bestandFuerRolle(g(), BT).mandanten[0]).not.toHaveProperty("tarifVerlauf");
    process.env[SCHALTER] = "true";
    const s = JSON.parse(JSON.stringify(R.bestandFuerRolle(g(), BT)));
    expect(s.mandanten[0].tarifVerlauf).toEqual([]);
    const z = R.zusammenfuehren(g(), s, BT);
    expect(z.verweigert).toBeUndefined();
    expect(z.mandanten[0]).not.toHaveProperty("tarifVerlauf");
  });
});
