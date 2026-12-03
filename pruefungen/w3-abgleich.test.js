/* ==========================================================================
   W3-ABGLEICH NACH DER LOKALEN ABNAHME 00–23 (7babdbeb, Auftrag des Koordinators)

   Je Block die Abweichung gegen die Referenz, die sich ohne neue Funktion schließen lässt. Geprüft wird, was React
   rendert, und die Gestalt nur über Klassen in den Token-Stildateien.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const HEUTE = "2026-11-04";
let F, U2, ABL;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  U2 = await import("../src/komponenten/uebersichten-2.jsx");
  ABL = await import("../src/ansichten/ablauf.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });

describe("05 Meine Schichten: „Zeiten bestätigen“ rechts neben dem Stundenkonto, „Krank melden“ neutral", () => {
  const akt = new Proxy({}, { get: () => () => undefined });
  const html = (m, ich) => renderToStaticMarkup(h(MS.MeineSchichten, { sitz: { rolle: "kunde", mandant: m, person: ich }, akt, ym: HEUTE.slice(0, 7) }));
  let MS;
  beforeAll(async () => { MS = await import("../src/ansichten/meineschichten.jsx"); });
  it("mit offenen Zeiten: Paar aus Stundenkonto und Zeiten bestätigen; ohne: kein Paar", () => {
    const m = lindenhof();
    const mit = m.personen.find((p) => F.offeneErfassung(m, p, "2026-11-03").length > 0);
    expect(mit, "Demo-Person mit offenen Zeiten").toBeTruthy();
    const a = html(m, mit);
    const paar = a.indexOf('class="ms-paar"');
    expect(paar).toBeGreaterThan(0);
    expect(a.indexOf("Mein Stundenkonto")).toBeGreaterThan(paar);
    expect(a.indexOf("Zeiten bestätigen")).toBeGreaterThan(a.indexOf("Mein Stundenkonto"));
    const ohne = m.personen.find((p) => p.imSchichtdienst !== false && F.offeneErfassung(m, p, "2026-11-03").length === 0);
    if (ohne) expect(html(m, ohne)).not.toContain('class="ms-paar"');
    expect(a).toMatch(/class="btn btn-plain m-neutral[^"]*"[^>]*>[\s\S]{0,300}Krank melden/);
    expect(a).not.toMatch(/btn-danger[^"]*"[^>]*>Krank melden/);
    const stil = lies("src/app/start-stil.js");
    expect(stil).toMatch(/\.ms-paar\{display:grid; grid-template-columns:minmax\(0, 1fr\) minmax\(0, 1fr\)/);
    expect(stil).toMatch(/\.ms-paar\{grid-template-columns:minmax\(0, 1fr\);\}/);
  });
});

describe("01 Ablauf: Schrittkacheln einreihig, dunkle Karte darunter", () => {
  it("sechs Schritte in einer Reihe (uv-6), Karte „Jetzt dran“ danach über die volle Breite", () => {
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const stationen = ABL.ABLAUF.map((s, i) => ({ ...s, ok: i < 2, mein: ABL.meineStation(sitz, s) }));
    const html = renderToStaticMarkup(h(U2.AblaufUebersicht, { stationen, m, gehZu() {}, rolleText: (r) => ABL.ROLLE_KURZ[r] }));
    expect(html).toMatch(/^<div class="uv uv-ablauf">/);
    expect(html).toContain('class="uv uv-6 uv-innen"');
    expect(html.indexOf("uv-jetzt")).toBeGreaterThan(html.lastIndexOf("uv-schritt"));
    const stil = lies("src/komponenten/uebersichten-stil.js");
    expect(stil).toMatch(/\.uv-6\{grid-template-columns:repeat\(6, minmax\(0, 1fr\)\);\}/);
    expect(stil).toMatch(/\.uv-6\{grid-template-columns:repeat\(3, minmax\(0, 1fr\)\);\}/);   // schmaler: 3 + 3
    expect(stil).toMatch(/\.uv-6\{grid-template-columns:repeat\(2, minmax\(0, 1fr\)\);\}/);   // Telefon: 2 + 2 + 2
  });
});
