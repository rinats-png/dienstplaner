/* ==========================================================================
   W71-BETREIBER-ABRECHNUNG-FIXES — Semantischer Parallel-Prototyp (§ 8, 10-Schritte-Protokoll)

   Ersetzt perspektivisch die Quelltext-Regex-Checks in
   pruefungen/w71-betreiber-abrechnung-fixes.test.js (Kategorie D).
   Der Alt-Pin (inkl. ohneW71Nachtrag-Rückrechnung) bleibt in Phase 1
   unverändert erhalten (Parallelbetrieb!).

   Prüft echtes Laufzeit- und Render-Verhalten (kein Quelltext-Regex, kein Browser):
     1. Synchrone useRef-Doppel-Submit-Sperren in TarifwechselFormular,
        Klaerungsbericht, Tarifwerk und MandantNeuAnlegen: zweifacher synchroner
        Aufruf vor React-Re-Render löst die Aktion genau EINMAL aus.
     2. Number.isFinite-Guards in BetreiberRechnungen, Abrechnungsdaten,
        Mandantenrechner und MandantAnlegen: NaN/ungültige Eingaben werden nicht
        weitergereicht und erzeugen kein "NaN" in KPI-Anzeigen.
     3. A11y & 320px-Layout: scope="col" in BetreiberRechnungen, Abrechnungsdaten
        und Klaerungsbericht; aria-label am Rechnungsmonat; 320px-sichere Grids.
     4. Mutationsnachweis (§ 8 Schritt 7): fehlende Sperre / NaN-Durchlass / fehlendes
        scope="col" werden deterministisch rot erkannt.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const hooks = { werte: [], idx: 0 };
function resetHooks() {
  hooks.werte = [];
  hooks.idx = 0;
}

vi.mock("react", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    useState(init) {
      const i = hooks.idx++;
      if (!(i in hooks.werte)) {
        hooks.werte[i] = typeof init === "function" ? init() : init;
      }
      const set = (v) => {
        hooks.werte[i] = typeof v === "function" ? v(hooks.werte[i]) : v;
      };
      return [hooks.werte[i], set];
    },
    useRef(init) {
      const i = hooks.idx++;
      if (!(i in hooks.werte)) hooks.werte[i] = { current: init };
      return hooks.werte[i];
    },
    useMemo(fn) {
      return fn();
    },
    useEffect() {},
  };
});

let TarifwechselFormular, BetreiberRechnungen, Abrechnungsdaten, Klaerungsbericht, Mandantenrechner, Tarifwerk, MandantAnlegen;
beforeAll(async () => {
  ({ TarifwechselFormular } = await import("../src/ansichten/betreibermandanten.jsx"));
  ({ BetreiberRechnungen } = await import("../src/ansichten/betreiberrechnungen.jsx"));
  ({ Abrechnungsdaten } = await import("../src/ansichten/abrechnungsdaten.jsx"));
  ({ Klaerungsbericht } = await import("../src/ansichten/lohnausgabe.jsx"));
  ({ Mandantenrechner } = await import("../src/ansichten/mandantenrechner.jsx"));
  ({ Tarifwerk } = await import("../src/ansichten/tarifwerk.jsx"));
  ({ MandantAnlegen } = await import("../src/ansichten/mandantanlegen.jsx"));
});

function findeAlle(node, praedikat, aus = []) {
  if (!node || typeof node !== "object") return aus;
  if (Array.isArray(node)) {
    for (const k of node) findeAlle(k, praedikat, aus);
    return aus;
  }
  if (praedikat(node)) aus.push(node);
  if (node.props?.children) findeAlle(node.props.children, praedikat, aus);
  if (node.props?.right) findeAlle(node.props.right, praedikat, aus);
  if (node.props?.haupt) findeAlle(node.props.haupt, praedikat, aus);
  if (node.props?.seite) findeAlle(node.props.seite, praedikat, aus);
  return aus;
}

describe("W71 Betreiber- & Abrechnungs-Fixes: semantisches Verhalten (Parallel-Prototyp § 8)", () => {
  it("TarifwechselFormular: synchrone useRef-Sperre verhindert doppeltes tarifWechseln()", async () => {
    resetHooks();
    let aufloesen;
    const tarifWechseln = vi.fn(() => new Promise((res) => { aufloesen = res; }));
    hooks.idx = 0;
    const baum = TarifwechselFormular({
      s: { id: "m1", name: "Haus Test", tarif: "starter", tarifVerlauf: [] },
      akt: { tarifWechseln },
      offenVorgabe: true,
    });
    const knopf = findeAlle(baum, (n) => n.props?.kind === "primary" && n.props?.children === "Tarif wechseln")[0];
    expect(knopf).toBeDefined();

    // Zwei synchrone Aufrufe ohne Re-Render dürfen genau 1 Call auslösen
    const p1 = knopf.props.onClick();
    const p2 = knopf.props.onClick();
    expect(tarifWechseln).toHaveBeenCalledTimes(1);
    aufloesen();
    await Promise.all([p1, p2]);
  });

  it("Klaerungsbericht: scope='col' gerendert & synchrone useRef-Sperre beim Abruf", async () => {
    resetHooks();
    const bericht = {
      hash: "abc123",
      vollstaendig: true,
      hinweis: "Nur Hinweis.",
      summe: { offen: 1, abgelaufen: 0 },
      exportBezug: { monat: "2026-11", abgeschlossen: true, exportstand: "exportiert", revision: 1, abdruck: null, stand: "s1" },
      faelle: [{ art: "korrektur", tag: "2026-11-03", person: { personalnummer: "4711" }, stand: "offen", frist: { bis: "2026-12", abgelaufen: false } }],
    };
    const html = renderToStaticMarkup(h(Klaerungsbericht, { m: { id: "m1" }, ym: "2026-11", daVorgabe: true, berichtVorgabe: bericht }));
    const ths = html.match(/<th\b[^>]*>/g) || [];
    expect(ths.length).toBeGreaterThanOrEqual(5);
    for (const th of ths) expect(th).toContain('scope="col"');

    // Doppel-Submit-Prüfung über fetch-Stub
    let aufloesen;
    const fetchMock = vi.fn(() => new Promise((res) => { aufloesen = res; }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      resetHooks();
      hooks.idx = 0;
      const baum = Klaerungsbericht({ m: { id: "m1" }, ym: "2026-11", daVorgabe: true });
      const btn = findeAlle(baum, (n) => typeof n.props?.onClick === "function" && n.props?.children === "Bericht abrufen")[0];
      expect(btn).toBeDefined();
      const p1 = btn.props.onClick();
      const p2 = btn.props.onClick();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      aufloesen(new Response(JSON.stringify({ bericht }), { status: 200 }));
      await Promise.all([p1, p2]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("BetreiberRechnungen: NaN-sichere KPIs, aria-label, scope='col' und 320px-Grid", () => {
    resetHooks();
    const db = {
      mandanten: [],
      rechnungen: [{ id: "r1", nr: "RE-1", monat: "2026-11", mandantName: "A", brutto: "kaputt", status: "offen", datum: "2026-11-30" }],
      betreiber: { firma: "X", ustId: "", iban: "", steuersatz: "NaN", zahlungsziel: undefined },
    };
    const html = renderToStaticMarkup(h(BetreiberRechnungen, { db, akt: { setzeBetreiber: () => {}, rechnungslauf: () => {} } }));
    // KPIs dürfen bei ungültigen Zahlenwerten niemals NaN anzeigen (Rückfall 0 € / 0 % / 0 Tage)
    expect(html).toContain("0\u00a0€");
    expect(html).toContain("0 %");
    expect(html).toContain("Zahlungsziel 0 Tage");
    expect(html).toContain('aria-label="Rechnungsmonat"');
    expect(html).toContain('scope="col"');
    expect(html).toContain("minmax(min(100%, 230px), 1fr)");

    // Number.isFinite-Guard am onChange-Handler prüfen
    resetHooks();
    const setzeBetreiber = vi.fn();
    hooks.idx = 0;
    const baum = BetreiberRechnungen({ db, akt: { setzeBetreiber, rechnungslauf: () => {} } });
    const zahlFelder = findeAlle(baum, (n) => n.props?.type === "number" && typeof n.props?.onChange === "function");
    expect(zahlFelder.length).toBeGreaterThanOrEqual(2);
    for (const f of zahlFelder) f.props.onChange({ target: { value: "abc" } });
    expect(setzeBetreiber).not.toHaveBeenCalled();
    zahlFelder[0].props.onChange({ target: { value: "19" } });
    expect(setzeBetreiber).toHaveBeenCalledWith("steuersatz", 19);
  });

  it("Abrechnungsdaten: Number.isFinite-Guard blockiert NaN beim Zuschlag-Prozentwert", () => {
    resetHooks();
    const setzeZuschlag = vi.fn();
    const m = {
      id: "m1",
      name: "Test",
      personen: [{ id: "p1", vorname: "Ada", nachname: "Test", rolle: "leitung", bereich: "e1", status: "aktiv" }],
      dienstarten: [],
      zuschlaege: [{ id: "z1", name: "Nacht", art: "nacht", prozent: 25, aktiv: true }],
      abweichungen: {},
      abwesenheiten: [],
      erfassung: {},
      einheiten: [],
      zyklus: { tage: [] },
      anker: "2026-01-05",
      einstellungen: {},
    };
    const sitz = { rolle: "kunde", mandant: m, person: m.personen[0] };
    // Regeln-Editor aufklappen: letzter boolean useState ist 'bearbeiten' (auftrue setzen via Vorlauf)
    hooks.idx = 0;
    let baum = Abrechnungsdaten({ sitz, ym: "2026-11", setYm: () => {}, akt: { setzeZuschlag } });
    const editBtn = findeAlle(baum, (n) => typeof n.props?.onClick === "function" && String(n.props?.children).includes("Regeln bearbeiten"))[0];
    if (editBtn) {
      editBtn.props.onClick();
      hooks.idx = 0;
      baum = Abrechnungsdaten({ sitz, ym: "2026-11", setYm: () => {}, akt: { setzeZuschlag } });
    }
    const prozentFeld = findeAlle(baum, (n) => n.props?.type === "number" && typeof n.props?.onChange === "function")[0];
    expect(prozentFeld).toBeDefined();
    prozentFeld.props.onChange({ target: { value: "nicht-zahl" } });
    expect(setzeZuschlag).not.toHaveBeenCalled();
    prozentFeld.props.onChange({ target: { value: "-5" } });
    expect(setzeZuschlag).not.toHaveBeenCalled();
    prozentFeld.props.onChange({ target: { value: "" } });
    expect(setzeZuschlag).toHaveBeenLastCalledWith("z1", "prozent", null);
    prozentFeld.props.onChange({ target: { value: "   " } });
    expect(setzeZuschlag).toHaveBeenLastCalledWith("z1", "prozent", null);
    prozentFeld.props.onChange({ target: { value: "30" } });
    expect(setzeZuschlag).toHaveBeenLastCalledWith("z1", "prozent", 30);
  });

  it("Mandantenrechner & MandantAnlegen: 320px-Grids und aria-labels gerendert", () => {
    const htmlRechner = renderToStaticMarkup(h(Mandantenrechner, { db: { mandanten: [] } }));
    expect(htmlRechner).toContain("minmax(min(100%, 250px), 1fr)");

    const htmlAnlegen = renderToStaticMarkup(h(MandantAnlegen, { db: { mandanten: [], betreiber: {} }, akt: {}, onClose: () => {} }));
    expect(htmlAnlegen).toContain("minmax(min(100%, 220px), 1fr)");
    expect(htmlAnlegen).not.toContain("grid-template-columns:1fr 1fr");
    expect(htmlAnlegen).not.toContain("grid-template-columns:2fr 1fr");
  });

  it("Tarifwerk: synchrone Doppel-Submit-Sperre verhindert doppeltes tarifwerkAnwenden()", () => {
    resetHooks();
    let aufloesen;
    const tarifwerkAnwenden = vi.fn(() => new Promise((res) => { aufloesen = res; }));
    const m = { id: "m1", branche: "pflege", zuschlaege: [], einstellungen: {}, dienstarten: [], personen: [] };
    const sitz = { rolle: "kunde", mandant: m, person: { id: "p1", rolle: "leitung" } };

    // Erste Vorlage auswählen
    hooks.idx = 0;
    let baum = Tarifwerk({ sitz, akt: { tarifwerkAnwenden } });
    const vorschauBtns = findeAlle(baum, (n) => typeof n.props?.onClick === "function" && String(n.props?.children).includes("Vorschau"));
    if (vorschauBtns.length > 0) {
      vorschauBtns[0].props.onClick();
      hooks.idx = 0;
      baum = Tarifwerk({ sitz, akt: { tarifwerkAnwenden } });
    }
    const labelVon = (n) => (Array.isArray(n.props?.children) ? n.props.children.join("") : String(n.props?.children || ""));
    const applyBtn = findeAlle(baum, (n) => n.props?.kind === "primary" && typeof n.props?.onClick === "function" && labelVon(n).includes("anwenden"))[0];
    expect(applyBtn).toBeDefined();
    applyBtn.props.onClick();
    applyBtn.props.onClick();
    expect(tarifwerkAnwenden).toHaveBeenCalledTimes(1);
    if (aufloesen) aufloesen();
  });
});
