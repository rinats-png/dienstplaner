/* ==========================================================================
   B-4 Schritt 2 — PLANVORSCHLAG, Oberfläche: Fortschritt, „Berechnung abbrechen“ und Aufräumen
   src/ansichten/planer-vorschlag.jsx (Behälter PlanerVorschlag, Darstellung PlanerVorschlagAnsicht),
   src/lib/planer-oberflaeche.js (planerLaufText).

   Wie intelligence-planer-monatswechsel.test.js: Im Repository gibt es keinen Browser und kein jsdom. Die ECHTE Behälter-Komponente läuft mit einem
   kleinen Ersatz für die Hooks; anders als dort merkt sich der Ersatz die Aufräumfunktionen der Effekte und ruft sie beim Wechsel der
   Abhängigkeiten und beim Verlassen der Ansicht (Unmount) auf. Die Darstellung wird mit renderToStaticMarkup und über den Baum der Elemente
   geprüft. Nur synthetische Daten, kein Netz, keine Uhr.
   1. Während des Erstellens: Statusbereich (role="status") mit dem Text zum Stand (Warteschlange, Phase), Knopf „Berechnung abbrechen“ mit Namen.
   2. Der Knopf ruft planerBerechnungAbbrechen genau einmal auf.
   3. Aufräumen: Monatswechsel und Verlassen der Ansicht während der Berechnung brechen ab; ohne eigene Berechnung (nie gestartet, fertig) nicht.
   4. Nach dem Ende der Berechnung verschwindet der Statusbereich (auch bei Fehler); keine Namen und Kennungen im Text.
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-lauf-ui.test.js
   ========================================================================== */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const RT = vi.hoisted(() => ({ aktiv: false, i: 0, slots: [], wartend: [], dirty: false }));
vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const slot = (neu) => { const i = RT.i++; if (!(i in RT.slots)) RT.slots[i] = neu(); return RT.slots[i]; };
  const gleich = (a, b) => !!a && !!b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
  const useState = (init) => {
    if (!RT.aktiv) return R.useState(init);
    const s = slot(() => ({ w: typeof init === "function" ? init() : init }));
    return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; RT.dirty = true; }];
  };
  const useRef = (init) => (RT.aktiv ? slot(() => ({ current: init })) : R.useRef(init));
  const useMemo = (fn, deps) => {
    if (!RT.aktiv) return R.useMemo(fn, deps);
    const s = slot(() => ({ deps: null, w: undefined }));
    if (!gleich(s.deps, deps)) { s.w = fn(); s.deps = deps; }
    return s.w;
  };
  /* Wie React: ändern sich die Abhängigkeiten, läuft erst die Aufräumfunktion des alten Effekts, dann der neue; Unmount ruft nur die Aufräumfunktionen. */
  const useEffect = (fn, deps) => {
    if (!RT.aktiv) return R.useEffect(fn, deps);
    const s = slot(() => ({ deps: null, aufraeumen: null }));
    if (!gleich(s.deps, deps)) { s.deps = deps; RT.wartend.push(() => { if (typeof s.aufraeumen === "function") s.aufraeumen(); s.aufraeumen = fn() || null; }); }
  };
  return { ...R, useState, useRef, useMemo, useEffect, default: { ...(R.default || R), useState, useRef, useMemo, useEffect } };
});
vi.mock("../src/speicher.js", () => ({ zugangsdaten: () => ({}) }));

import { PlanerVorschlag, PlanerVorschlagAnsicht } from "../src/ansichten/planer-vorschlag.jsx";
import { planerLaufText, PLANER_LAUF_TEXT } from "../src/lib/planer-oberflaeche.js";

const DEZ = "2026-12", JAN = "2027-01";
const st = { am: "2026-11-27T10:00:00.000Z", vonRolle: "leitung" };
const FREI = { betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } };
const m = { id: "m-a", einstellungen: { kiSteuerung: FREI },
  personen: [{ id: "zq-person-7", vorname: "Anna", nachname: "Alt", rolle: "mitarbeiter" }, { id: "zq-person-9", vorname: "Bert", nachname: "Bau", rolle: "mitarbeiter" }],
  dienstarten: [{ id: "zq-dienst-F", name: "Frühdienst" }, { id: "zq-dienst-N", name: "Nachtdienst" }], abweichungen: {} };
const EINTRAEGE = [{ index: 0, personId: "zq-person-7", datum: "2026-12-03", dienstId: "zq-dienst-F", art: "luecke" }];
const sitz = { rolle: "kunde", zugangRolle: "leitung", mandant: m, person: { id: "x1", rolle: "leitung", vorname: "V", nachname: "N" } };
const nachlauf = () => new Promise((r) => setTimeout(r, 0));
const aufschub = () => { let los; const p = new Promise((r) => { los = r; }); return { p, los }; };
const vorschlagAntwort = { ok: true, text: "", status: 201, daten: { ok: true, vorschlag: `pv-${"a".repeat(32)}`, eintraege: EINTRAEGE, offen: 1 } };

/* ---- Baum der Elemente (Muster intelligence-planer-uebernahme-ui.test.js) ---- */
const finde = (n, test, aus = []) => {
  if (!n || typeof n !== "object") return aus;
  if (Array.isArray(n)) { n.forEach((x) => finde(x, test, aus)); return aus; }
  if (n.props) { if (test(n)) aus.push(n); finde(n.props.children, test, aus); }
  return aus;
};
const textVon = (c) => (Array.isArray(c) ? c.map(textVon).join("") : typeof c === "string" || typeof c === "number" ? String(c) : "");
const ABBRECHEN = "Berechnung abbrechen";
const abbrechenKnoepfe = (baum) => finde(baum, (n) => typeof n.props.onClick === "function" && textVon(n.props.children).trim() === ABBRECHEN);
const laufBereiche = (baum) => finde(baum, (n) => n.props["data-testid"] === "planer-vorschlag-lauf");
/** Die Darstellung als Baum (ohne Hooks) und als Markup. */
const baum = (p) => PlanerVorschlagAnsicht(p);
const markup = (p) => renderToStaticMarkup(h(PlanerVorschlagAnsicht, p));

/** Ein Aufbau: Hook-Ersatz mit Aufräumfunktionen, Rendern wie React, Verlassen der Ansicht. */
function aufbau(extra = {}) {
  const akt = { planerVorschlagErzeugen: vi.fn(async () => vorschlagAntwort), planerRueckgaengigListe: vi.fn(async () => ({ ok: true, daten: { eintraege: [] } })),
    planerBerechnungAbbrechen: vi.fn(), ...extra };
  let eigenschaften = { m, ym: DEZ, sitz, akt, startOffen: true, freigegeben: true };
  let eingehaengt = true;
  const rendere = (neu = {}) => {
    eigenschaften = { ...eigenschaften, ...neu };
    let ansicht = null;
    for (let n = 0; n < 12; n++) {
      RT.aktiv = true; RT.i = 0; RT.dirty = false;
      try { ansicht = PlanerVorschlag(eigenschaften).props; } finally { RT.aktiv = false; }
      RT.wartend.splice(0).forEach((f) => f());
      if (!RT.dirty) break;
    }
    return ansicht;
  };
  const sicht = async (neu) => { await nachlauf(); return rendere(neu); };
  /** Verlassen der Ansicht: alle Aufräumfunktionen der Effekte, einmal. */
  const verlassen = () => { if (!eingehaengt) return; eingehaengt = false; RT.slots.forEach((s) => { if (s && typeof s.aufraeumen === "function") { s.aufraeumen(); s.aufraeumen = null; } }); };
  return { akt, rendere, sicht, verlassen };
}
beforeEach(() => { RT.slots = []; RT.wartend = []; RT.i = 0; RT.dirty = false; RT.aktiv = false; });

/** Startet das Erstellen und lässt es offen; `melde(f)` meldet einen Stand des Servers. */
async function offenerLauf(a) {
  const auf = aufschub();
  let melde = null;
  a.akt.planerVorschlagErzeugen.mockImplementation(async (monat, o) => { melde = o.fortschritt; return auf.p; });
  await a.sicht();
  const p = a.rendere();
  const laeuft = p.onErstellen();
  await nachlauf();
  return { auf, laeuft, melde: (f) => { melde(f); return a.rendere(); } };
}

describe("1. Während des Erstellens: Fortschritt und Knopf", () => {
  it("Wartet der Auftrag, zeigt der Statusbereich den Platz in der Warteschlange; Knopf „Berechnung abbrechen“ mit Namen", async () => {
    const a = aufbau();
    const l = await offenerLauf(a);
    const p = l.melde({ zustand: "wartet", position: 2 });
    expect(p.lauf).toBe(`${PLANER_LAUF_TEXT.wartet} (Platz 2)`);
    const b = laufBereiche(baum(p));
    expect(b).toHaveLength(1);
    expect(b[0].props.role).toBe("status");
    expect(textVon(b[0].props.children)).toContain("Wartet auf einen freien Rechenplatz (Platz 2)");
    expect(abbrechenKnoepfe(baum(p))).toHaveLength(1);
    const html = markup(p);
    expect(html).toMatch(/<p role="status" data-testid="planer-vorschlag-lauf">Wartet auf einen freien Rechenplatz \(Platz 2\) <button[^>]*>Berechnung abbrechen<\/button><\/p>/);
    const knopfTag = html.match(/<button[^>]*>Berechnung abbrechen<\/button>/)[0];
    expect(knopfTag).not.toMatch(/aria-label|aria-labelledby/);   // der Name kommt aus dem sichtbaren Text, kein abweichender Name
    expect(knopfTag).not.toContain("disabled");                   // kein Fokusverlust durch einen gesperrten Knopf
    expect(knopfTag).toContain('type="button"');
    l.auf.los(vorschlagAntwort); await l.laeuft;
  });
  it("Läuft der Auftrag, zeigt der Text die Phase; unbekannte Phase und kein Stand: „Berechnung läuft“; nie Personen, Kennungen oder Zeiten", async () => {
    const a = aufbau();
    const l = await offenerLauf(a);
    for (const [f, text] of [[{ zustand: "laeuft", fortschritt: { phase: "bericht", anteil: 0.5 } }, "Erfüllungsbericht wird erstellt"],
      [{ zustand: "laeuft", fortschritt: { phase: "verbessern" } }, "Plan wird begutachtet"],
      [{ zustand: "laeuft", fortschritt: { phase: "gibt-es-nicht" } }, "Berechnung läuft"], [{ zustand: "laeuft" }, "Berechnung läuft"]]) {
      const p = l.melde(f);
      expect(p.lauf).toBe(text);
      expect(p.lauf).toBe(planerLaufText(f));
      expect(textVon(laufBereiche(baum(p))[0].props.children)).toContain(text);
    }
    const html = markup(a.rendere());
    expect(html).not.toMatch(/zq-person|zq-dienst|pv-[0-9a-f]{8}|Anna|Bert|\d\d:\d\d|%/);
    l.auf.los(vorschlagAntwort); await l.laeuft;
  });
  it("Kontrolle: ohne laufende Berechnung gibt es weder Statusbereich noch Knopf", async () => {
    const a = aufbau();
    const p = await a.sicht();
    expect(p.lauf).toBeNull();
    expect(laufBereiche(baum(p))).toHaveLength(0);
    expect(abbrechenKnoepfe(baum(p))).toHaveLength(0);
    expect(markup(p)).not.toContain("planer-vorschlag-lauf");
  });
});

describe("2. Klick auf „Berechnung abbrechen“", () => {
  it("ruft planerBerechnungAbbrechen genau einmal auf (der Knopf der Darstellung ruft den Behälter-Handler)", async () => {
    const a = aufbau();
    const l = await offenerLauf(a);
    const p = l.melde({ zustand: "laeuft", fortschritt: { phase: "gestartet" } });
    expect(a.akt.planerBerechnungAbbrechen).not.toHaveBeenCalled();
    const [knopf] = abbrechenKnoepfe(baum(p));
    expect(knopf.props.onClick).toBe(p.onBerechnungAbbrechen);
    knopf.props.onClick();
    expect(a.akt.planerBerechnungAbbrechen).toHaveBeenCalledTimes(1);
    l.auf.los(vorschlagAntwort); await l.laeuft;
  });
  it("ohne eigene laufende Berechnung tut der Handler nichts", async () => {
    const a = aufbau();
    const p = await a.sicht();
    p.onBerechnungAbbrechen();
    expect(a.akt.planerBerechnungAbbrechen).not.toHaveBeenCalled();
  });
});

describe("3. Aufräumen: Monatswechsel und Verlassen der Ansicht", () => {
  it("Monatswechsel während der Berechnung bricht ab (einmal); der Statusbereich ist danach weg", async () => {
    const a = aufbau();
    const l = await offenerLauf(a);
    l.melde({ zustand: "laeuft", fortschritt: { phase: "gestartet" } });
    expect(a.akt.planerBerechnungAbbrechen).not.toHaveBeenCalled();
    a.rendere({ ym: JAN });
    expect(a.akt.planerBerechnungAbbrechen).toHaveBeenCalledTimes(1);
    l.auf.los(vorschlagAntwort); await l.laeuft;
    const p = await a.sicht();
    expect(p.lauf).toBeNull();
    expect(p.vorschlag).toBeNull();   // der Vorschlag des alten Monats steht nie im neuen
    expect(a.akt.planerBerechnungAbbrechen).toHaveBeenCalledTimes(1);
  });
  it("Verlassen der Ansicht (Unmount) während der Berechnung bricht ab (einmal)", async () => {
    const a = aufbau();
    const l = await offenerLauf(a);
    l.melde({ zustand: "wartet", position: 3 });
    a.verlassen();
    expect(a.akt.planerBerechnungAbbrechen).toHaveBeenCalledTimes(1);
    l.auf.los(vorschlagAntwort); await l.laeuft;
  });
  it("Unmount ohne Berechnung (nie gestartet) bricht nichts ab; Monatswechsel ohne Berechnung ebenso", async () => {
    const a = aufbau();
    await a.sicht();
    a.rendere({ ym: JAN });
    a.verlassen();
    expect(a.akt.planerBerechnungAbbrechen).not.toHaveBeenCalled();
  });
  it("Unmount nach fertigem Ergebnis (Vorschlag da) bricht nichts ab", async () => {
    const a = aufbau();
    await a.sicht();
    const p = a.rendere();
    await p.onErstellen();
    const fertig = await a.sicht();
    expect(fertig.vorschlag).not.toBeNull();
    a.verlassen();
    expect(a.akt.planerBerechnungAbbrechen).not.toHaveBeenCalled();
  });
  it("Unmount nach einer fehlgeschlagenen Berechnung bricht nichts ab", async () => {
    const a = aufbau({ planerVorschlagErzeugen: vi.fn(async () => ({ ok: false, text: "x", status: 503, daten: null })) });
    await a.sicht();
    await a.rendere().onErstellen();
    await a.sicht();
    a.verlassen();
    expect(a.akt.planerBerechnungAbbrechen).not.toHaveBeenCalled();
  });
  it("eine Aktion ohne planerBerechnungAbbrechen (älterer Stand) lässt Monatswechsel und Verlassen ohne Fehler zu", async () => {
    const a = aufbau({ planerBerechnungAbbrechen: undefined });
    const l = await offenerLauf(a);
    expect(() => { a.rendere({ ym: JAN }); a.verlassen(); }).not.toThrow();
    l.auf.los(vorschlagAntwort); await l.laeuft;
  });
});

describe("4. Nach dem Ende der Berechnung", () => {
  it("Ergebnis da: Statusbereich und Knopf verschwinden; der Vorschlag steht", async () => {
    const a = aufbau();
    const l = await offenerLauf(a);
    expect(l.melde({ zustand: "laeuft", fortschritt: { phase: "pruefen" } }).lauf).toBe("Ergebnis wird geprüft");
    l.auf.los(vorschlagAntwort); await l.laeuft;
    const p = await a.sicht();
    expect(p.lauf).toBeNull();
    expect(laufBereiche(baum(p))).toHaveLength(0);
    expect(abbrechenKnoepfe(baum(p))).toHaveLength(0);
    expect(p.vorschlag.zeilen).toHaveLength(1);
  });
  it("Fehler der Berechnung: Statusbereich weg, ehrlicher Text, kein hängender Knopf", async () => {
    const a = aufbau();
    const l = await offenerLauf(a);
    l.melde({ zustand: "laeuft" });
    l.auf.los({ ok: false, text: "x", status: 500, daten: null }); await l.laeuft;
    const p = await a.sicht();
    expect(p.lauf).toBeNull();
    expect(abbrechenKnoepfe(baum(p))).toHaveLength(0);
    expect(p.status).not.toBeNull();
  });
  it("Auch eine Ausnahme der Aktion beendet den Lauf (finally): kein Statusbereich bleibt stehen", async () => {
    const a = aufbau();
    const auf = aufschub();
    let melde = null;
    a.akt.planerVorschlagErzeugen.mockImplementation(async (monat, o) => { melde = o.fortschritt; return auf.p; });
    await a.sicht();
    const laeuft = a.rendere().onErstellen();
    await nachlauf();
    melde({ zustand: "laeuft" });
    expect(a.rendere().lauf).toBe("Berechnung läuft");
    auf.p.catch(() => {});
    auf.los(Promise.reject(new Error("Netz weg")));
    await laeuft;
    const p = await a.sicht();
    expect(p.lauf).toBeNull();
    a.verlassen();
    expect(a.akt.planerBerechnungAbbrechen).not.toHaveBeenCalled();
  });
  it("Meldung eines Standes nach dem Monatswechsel verändert die neue Fläche nicht", async () => {
    const a = aufbau();
    const l = await offenerLauf(a);
    a.rendere({ ym: JAN });
    const p = l.melde({ zustand: "wartet", position: 4 });
    expect(p.lauf).toBeNull();
    l.auf.los(vorschlagAntwort); await l.laeuft;
  });
});
