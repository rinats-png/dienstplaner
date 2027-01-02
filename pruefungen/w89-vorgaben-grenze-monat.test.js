/* ==========================================================================
   W89 (Opus-Hinweis zu F2) — Die Oberfläche „Interne Vorgaben“ zeigt die Grenze mit dem Tarif des laufenden Monats
   (Tarifverlauf, W85), aus derselben Quelle wie der Server (vorgaben.mjs vorgabenTarifHeute, Betriebstag Europe/Berlin).
   Vorher: m.tarif (der vereinbarte, ggf. erst ab dem Folgemonat wirksame Tarif) — Anzeige und Serverprüfung liefen
   auseinander. Synthetische Daten. Aufruf: npm run pruefung:g9
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { InterneVorgaben } from "../src/ansichten/vorgaben.jsx";
import { vorgabenTarifHeute } from "../server/lib/vorgaben.mjs";

const V = (id) => ({ id, name: `Vorgabe ${id}`, regelart: "grenzregel", parameter: { groesse: "Überstunden", hoechstens: 10 },
  geltung: { art: "betrieb" }, bezug: "monat", staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" }, status: "aktiv" });
const WECHSEL = { ab: "2027-01", von_tarif: "pro", zu_tarif: "basis", datum: "2026-12-10", von: "Betreiber", zustimmung: "AZ-SYN-89",
  preisversion: "2026-12-03", zweiterFaktor: true };
const mandant = (extra = {}) => ({ tarif: "basis", vorgaben: [V("a")], einheiten: [{ id: "e1", name: "Station 1" }], personen: [], ...extra });
const sitz = (m) => ({ rolle: "kunde", person: { id: "x1", rolle: "leitung" }, mandant: m });
const render = (m) => renderToStaticMarkup(h(InterneVorgaben, { sitz: sitz(m), akt: { vorgabeSpeichern() {}, vorgabeStatus() {}, vorgabeLoeschen() {} } }));
const am = (iso) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(iso)); };
afterEach(() => vi.useRealTimers());

describe("W89 Grenze der Vorgaben nach dem Tarif des laufenden Monats", () => {
  it("vor dem Wirkungsbeginn gilt der alte Tarif (pro: 25), ab dem Monat der neue (basis: 5)", () => {
    am("2026-12-10T09:00:00Z");
    expect(render(mandant({ tarifVerlauf: [WECHSEL] }))).toContain("1 von 25 aktiv");
    am("2027-01-02T09:00:00Z");
    expect(render(mandant({ tarifVerlauf: [WECHSEL] }))).toContain("1 von 5 aktiv");
  });
  it("Monatsgrenze nach Berlin: 31.12. 23:30 UTC ist schon der 01.01. (wie der Server)", () => {
    am("2026-12-31T23:30:00Z");
    expect(vorgabenTarifHeute(mandant({ tarifVerlauf: [WECHSEL] }))).toBe("basis");
    expect(render(mandant({ tarifVerlauf: [WECHSEL] }))).toContain("1 von 5 aktiv");
  });
  it("ohne Verlauf wie bisher der vereinbarte Tarif", () => {
    am("2026-12-10T09:00:00Z");
    expect(render(mandant())).toContain("1 von 5 aktiv");
    expect(render(mandant({ tarif: "pro" }))).toContain("1 von 25 aktiv");
  });
  it("eine Quelle: Oberfläche und Server lesen vorgabenTarifHeute, nicht m.tarif", () => {
    const ui = readFileSync(new URL("../src/ansichten/vorgaben.jsx", import.meta.url), "utf8");
    expect(ui).toMatch(/vorgabenGrenze\(vorgabenTarifHeute\(m\)\)/);
    expect(ui).not.toMatch(/vorgabenGrenze\(m\.tarif\)/);
    const server = readFileSync(new URL("../server/lib/rechte.mjs", import.meta.url), "utf8");
    expect(server).toMatch(/tarif: vorgabenTarifHeute\(ort\.betrieb\)/);
  });
});
