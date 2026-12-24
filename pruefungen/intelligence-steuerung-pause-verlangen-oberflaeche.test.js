/* ==========================================================================
   R15 / A-6 — Oberfläche „Pausierung bei der Leitung verlangen“ (src/ansichten/ki-steuerung.jsx, src/lib/ki-steuerung-aktionen.js)

   - Betriebsrat: Knopf „Pausierung bei der Leitung verlangen“ (ohne offenes Verlangen, ohne laufende Pause), Status als Text.
   - Leitung: sieht das offene Verlangen und entscheidet selbst: „Pausieren“ schickt ihre eigene Pause UND die Entscheidung,
     „Ablehnen“ nur die Entscheidung — jeweils mit der gesehenen Revisionsnummer. Der Server nimmt genau das an (kiSteuerungAnwenden).
   - Planung: liest nur.
   - Die Aktion des Betriebsrats schreibt nur das Verlangen (gesehene nr), sofort.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KiSteuerung, KI_STEUERUNG_TEXTE as T } from "../src/ansichten/ki-steuerung.jsx";
import { kiSteuerungLesen, kiSteuerungAnwenden } from "../server/lib/ki-steuerung.mjs";
import { kiAbsichtAnwenden, kiSteuerungBestaetigt } from "../src/lib/ki-steuerung-aktionen.js";

const BASIS = {
  betrieb: { an: true, am: "2026-12-01T10:00:00.000Z", vonRolle: "leitung" },
  funktionen: { F3: { an: true, am: "2026-12-01T10:01:00.000Z", vonRolle: "leitung" } },
  betriebsratFrage: { antwort: "nein", am: "2026-12-01T09:00:00.000Z", vonRolle: "leitung" },
};
const OFFEN = { status: "offen", nr: 4, am: "2026-12-03T08:00:00.000Z", vonRolle: "betriebsrat" };
const mit = (extra) => ({ kiSteuerung: { ...BASIS, ...extra } });
const sitz = (rolle, einstellungen) => ({ rolle, person: { id: "x", rolle, vorname: "V", nachname: "N" }, mandant: { id: "m1", einstellungen, personen: [] } });
const AKT = { setzeKiSteuerung: () => {}, setzeKiPause: () => {}, verlangeKiPause: () => {} };
const rendere = (rolle, einstellungen) => renderToStaticMarkup(h(KiSteuerung, { sitz: sitz(rolle, einstellungen), akt: AKT, prozess: "an" }));
const knoepfe = (html) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
/** Den Knopf mit diesem Text im Elementbaum finden (ohne DOM). */
const finde = (n, text) => {
  if (!n || typeof n !== "object") return null;
  if (Array.isArray(n)) { for (const k of n) { const r = finde(k, text); if (r) return r; } return null; }
  if (n.props && n.props.children === text && typeof n.props.onClick === "function") return n;
  return n.props ? finde(n.props.children, text) : null;
};
const LEITUNG = { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" };

describe("A-6 Oberfläche: Pausierung bei der Leitung verlangen", () => {
  it("Betriebsrat: Schalter aus (Merkmal false oder fehlt) — nur „verlangen“ und der Satz, dass die Leitung entscheidet; an — beide Knöpfe", () => {
    for (const e of [mit({}), mit({ brPauseWirkt: false }), mit({ brPauseWirkt: "true" })]) {
      const html = rendere("betriebsrat", e);
      expect(knoepfe(html)).toEqual([T.verlangen]);
      expect(html).toContain(T.verlangenNurLeitung);
      expect(html).not.toContain(T.pauseHinweisBetriebsrat);
    }
    const an = rendere("betriebsrat", mit({ brPauseWirkt: true }));
    expect(knoepfe(an)).toEqual([T.pauseSetzen, T.verlangen]);
    expect(an).toContain(T.pauseHinweisBetriebsrat);
    expect(an).not.toContain(T.verlangenNurLeitung);
  });
  it("Betriebsrat ohne Verlangen: Knopf „verlangen“ mit Hinweis, dass nichts sofort pausiert", () => {
    const html = rendere("betriebsrat", mit({}));
    expect(knoepfe(html)).toContain(T.verlangen);
    expect(html).toContain(T.verlangenHinweis);
    const aufrufe = [];
    finde(KiSteuerung({ sitz: sitz("betriebsrat", mit({})), akt: { ...AKT, verlangeKiPause: (nr) => aufrufe.push(nr) }, prozess: "an" }), T.verlangen).props.onClick();
    expect(aufrufe).toEqual([0]);
  });
  it("Betriebsrat mit offenem Verlangen: Status „liegt der Leitung vor“, kein zweiter Knopf; nach Ablehnung wieder verlangbar (gesehene nr)", () => {
    const offen = rendere("betriebsrat", mit({ pauseVerlangen: OFFEN }));
    expect(offen).toContain(T.verlangenOffen);
    expect(knoepfe(offen)).not.toContain(T.verlangen);
    const ab = mit({ pauseVerlangen: { ...OFFEN, status: "abgelehnt", nr: 5, vonRolle: "leitung" } });
    expect(rendere("betriebsrat", ab)).toContain(T.verlangenAbgelehnt);
    const aufrufe = [];
    finde(KiSteuerung({ sitz: sitz("betriebsrat", ab), akt: { ...AKT, verlangeKiPause: (nr) => aufrufe.push(nr) }, prozess: "an" }), T.verlangen).props.onClick();
    expect(aufrufe).toEqual([5]);
  });
  it("Leitung: sieht das offene Verlangen; „Pausieren“ setzt ausdrücklich ihre Pause und entscheidet, der Server nimmt es an", () => {
    const e = mit({ pauseVerlangen: OFFEN });
    const html = rendere("leitung", e);
    expect(html).toContain(T.verlangenLeitung);
    expect(knoepfe(html)).toEqual(expect.arrayContaining([T.verlangenPausieren, T.verlangenAblehnen]));
    const aufrufe = [];
    finde(KiSteuerung({ sitz: sitz("leitung", e), akt: { ...AKT, setzeKiSteuerung: (a) => aufrufe.push(a) }, prozess: "an" }), T.verlangenPausieren).props.onClick();
    expect(aufrufe).toEqual([{ leitungPause: { aktiv: true }, pauseVerlangen: { status: "pausiert", nr: 4 } }]);
    const r = kiSteuerungAnwenden(kiSteuerungLesen(e), aufrufe[0], LEITUNG, "2026-12-03T09:00:00.000Z");
    expect(r.ereignisse.map((x) => x.art)).toEqual(["leitungspause-gesetzt", "pause-verlangen-pausiert"]);
    expect(kiSteuerungBestaetigt(aufrufe[0], kiAbsichtAnwenden(e.kiSteuerung, aufrufe[0]))).toBe(true);
    expect(kiSteuerungBestaetigt(aufrufe[0], e.kiSteuerung)).toBe(false);
  });
  it("Leitung: „Ablehnen“ schickt nur die Entscheidung; ohne offenes Verlangen keine Knöpfe dazu", () => {
    const e = mit({ pauseVerlangen: OFFEN });
    const aufrufe = [];
    finde(KiSteuerung({ sitz: sitz("leitung", e), akt: { ...AKT, setzeKiSteuerung: (a) => aufrufe.push(a) }, prozess: "an" }), T.verlangenAblehnen).props.onClick();
    expect(aufrufe).toEqual([{ pauseVerlangen: { status: "abgelehnt", nr: 4 } }]);
    const r = kiSteuerungAnwenden(kiSteuerungLesen(e), aufrufe[0], LEITUNG, "2026-12-03T09:00:00.000Z");
    expect(r.ereignisse.map((x) => x.art)).toEqual(["pause-verlangen-abgelehnt"]);
    expect(knoepfe(rendere("leitung", mit({})))).not.toContain(T.verlangenPausieren);
  });
  it("Planung: liest den Status, bedient nichts", () => {
    const html = rendere("planer", mit({ pauseVerlangen: OFFEN }));
    expect(html).toContain(T.verlangenOffen);
    expect(knoepfe(html)).toEqual([]);
  });
  it("Aktion des Betriebsrats: schreibt sofort nur das Verlangen mit der gesehenen nr", async () => {
    vi.resetModules();
    const geschrieben = [];
    vi.doMock("../src/speicher.js", () => ({ schreib: (d, o) => { geschrieben.push({ d, o }); }, liesZumVergleich: async () => ({}) }));
    const { kiSteuerungAktionen } = await import("../src/lib/ki-steuerung-aktionen.js");
    const stand = { session: { mandantId: "m1" }, mandanten: [{ id: "m1", einstellungen: { kiSteuerung: { ...BASIS } } }] };
    const a = kiSteuerungAktionen({ melde: () => {}, ref: { current: stand }, upd: () => {} });
    a.verlangeKiPause(2);
    expect(geschrieben).toHaveLength(1);
    expect(geschrieben[0].d.mandanten[0].einstellungen.kiSteuerung.pauseVerlangen).toEqual({ status: "offen", nr: 2 });
    expect(geschrieben[0].o).toMatchObject({ sofort: true });
    vi.doUnmock("../src/speicher.js");
  });
  it("Review High: lehnt der Server ab (403/Konflikt), nimmt die Oberfläche den vorab gezeigten Zustand zurück — kein „liegt vor“", async () => {
    for (const fall of ["onFehler", "onKonflikt"]) {
      for (const vorherPv of [undefined, { status: "abgelehnt", nr: 3, am: "2026-12-02T08:00:00.000Z", vonRolle: "leitung" }]) {
        vi.resetModules();
        vi.doMock("../src/speicher.js", () => ({ schreib: (d, o) => { o[fall](); }, liesZumVergleich: async () => ({}) }));
        const { kiSteuerungAktionen } = await import("../src/lib/ki-steuerung-aktionen.js");
        const ks = { ...BASIS, ...(vorherPv ? { pauseVerlangen: vorherPv } : {}) };
        let d = { session: { mandantId: "m1" }, mandanten: [{ id: "m1", einstellungen: { kiSteuerung: ks } }] };
        const ref = { current: d };
        const a = kiSteuerungAktionen({ melde: () => {}, ref, upd: (fn) => { d = fn(d); ref.current = d; } });
        a.verlangeKiPause(vorherPv ? 3 : 0);
        const pv = d.mandanten[0].einstellungen.kiSteuerung.pauseVerlangen;
        expect(pv, `${fall} ${JSON.stringify(vorherPv)}`).toEqual(vorherPv);
        const html = renderToStaticMarkup(h(KiSteuerung, { sitz: sitz("betriebsrat", d.mandanten[0].einstellungen), akt: AKT, prozess: "an" }));
        expect(html).not.toContain(T.verlangenOffen);
        vi.doUnmock("../src/speicher.js");
      }
    }
  });
});

describe("#716-C4: Die Karte zeigt die Sperre durch das System", () => {
  const sperre = { aktiv: true, nr: 1, am: "2026-12-01T08:00:00.000Z", vonRolle: "system", vonPerson: null };
  const grund = { betriebsratFrage: { antwort: "nein", am: "2026-11-01T08:00:00.000Z" }, betrieb: { an: true, am: "2026-11-01T08:00:00.000Z" } };
  const zeige = (rolle, extra) => rendere(rolle, { kiSteuerung: { ...grund, ...extra } });

  it("aktiv oder unlesbar: „pausiert“ mit Grund, ohne Knopf „Pause aufheben“ (der höbe sie nicht auf)", () => {
    for (const systemSperre of [sperre, "kaputt"]) for (const rolle of ["leitung", "betriebsrat", "planer"]) {
      const html = zeige(rolle, { systemSperre });
      expect(html, rolle).toContain(T.systemSperre);
      expect(html).toContain(T.pauseAktiv);
      expect(html).not.toContain(T.pauseAus);
      expect(html).not.toContain(T.pauseAufheben);
    }
  });
  it("ohne oder mit aufgehobener Sperre: nichts davon; neben einer eigenen Pause bleibt deren Knopf", () => {
    for (const systemSperre of [undefined, { ...sperre, aktiv: false, nr: 2 }]) {
      const html = zeige("leitung", systemSperre ? { systemSperre } : {});
      expect(html).not.toContain(T.systemSperre);
      expect(html).toContain(T.pauseAus);
    }
    const beide = zeige("leitung", { systemSperre: sperre, leitungPause: { aktiv: true, nr: 1, am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung" } });
    expect(beide).toContain(T.systemSperre);
    expect(beide).toContain(T.pauseAufheben);
  });
  it("FB4-13: bei aktiver oder unlesbarer System-Sperre ist der BR-Verlangen-Knopf deaktiviert und geschützt (mit Hinweis)", () => {
    for (const systemSperre of [sperre, "kaputt"]) {
      const e = { kiSteuerung: { ...grund, systemSperre } };
      const html = rendere("betriebsrat", e);
      expect(html).toContain(T.verlangenGesperrtHinweis);
      expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="ki-verlangen-sperre"[^>]*>Pausierung bei der Leitung verlangen<\/button>/);
      const aufrufe = [];
      const knopf = finde(KiSteuerung({ sitz: sitz("betriebsrat", e), akt: { ...AKT, verlangeKiPause: (nr) => aufrufe.push(nr) }, prozess: "an" }), T.verlangen);
      expect(knopf.props.disabled).toBe(true);
      knopf.props.onClick();
      expect(aufrufe).toEqual([]);
    }
    // Ohne aktive System-Sperre (fehlend oder aufgehoben) bleibt der Knopf bedienbar ohne Sperr-Hinweis
    for (const systemSperre of [undefined, { ...sperre, aktiv: false, nr: 2 }]) {
      const e = { kiSteuerung: { ...grund, ...(systemSperre ? { systemSperre } : {}) } };
      const html = rendere("betriebsrat", e);
      expect(html).not.toContain(T.verlangenGesperrtHinweis);
      expect(html).not.toContain('aria-describedby="ki-verlangen-sperre"');
      const aufrufe = [];
      const knopf = finde(KiSteuerung({ sitz: sitz("betriebsrat", e), akt: { ...AKT, verlangeKiPause: (nr) => aufrufe.push(nr) }, prozess: "an" }), T.verlangen);
      expect(knopf.props.disabled).toBe(false);
      knopf.props.onClick();
      expect(aufrufe).toEqual([0]);
    }
  });
  it("FB4-13: bei ganz unlesbarem kiSteuerung-Stand (kiSteuerungUnlesbar) sperrt die Karte das BR-Verlangen ebenfalls ohne Aufheben-Knopf", () => {
    for (const e of [{ kiSteuerung: "kaputt" }, { kiSteuerung: [] }, { kiSteuerung: null }, "kaputt"]) {
      const html = rendere("betriebsrat", e);
      expect(html, JSON.stringify(e)).toContain(T.systemSperre);
      expect(html, JSON.stringify(e)).toContain(T.pauseAktiv);
      expect(html, JSON.stringify(e)).toContain(T.verlangenGesperrtHinweis);
      expect(html, JSON.stringify(e)).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby="ki-verlangen-sperre"[^>]*>Pausierung bei der Leitung verlangen<\/button>/);
      const aufrufe = [];
      const knopf = finde(KiSteuerung({ sitz: sitz("betriebsrat", e), akt: { ...AKT, verlangeKiPause: (nr) => aufrufe.push(nr) }, prozess: "an" }), T.verlangen);
      expect(knopf.props.disabled).toBe(true);
      knopf.props.onClick();
      expect(aufrufe).toEqual([]);
      const leitungHtml = rendere("leitung", e);
      expect(leitungHtml, JSON.stringify(e)).toContain(T.systemSperre);
      expect(leitungHtml, JSON.stringify(e)).not.toContain(T.pauseAufheben);
    }
  });
});
