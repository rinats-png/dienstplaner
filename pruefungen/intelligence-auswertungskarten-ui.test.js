/* ==========================================================================
   Auswertungskarten der Leitung (nur lesend bzw. probeweise): Vorgaben-Probelauf.
   Dunkel: ohne Kennzeichen des Servers (GET /api/bestand) bleibt die Oberfläche unverändert. Rechte liegen bei den Wegen
   (intelligence-vorgaben-probelauf.test.js). Hier: Rendern, Rolle, Kennzeichen, Client. Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { auswertungSchalterSetzen, auswertungAn } from "../src/lib/auswertung-schalter.js";
import { VorgabenProbelauf } from "../src/komponenten/vorgaben-probelauf.jsx";
import { vorgabenProbelauf } from "../src/speicher.js";

const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const sitz = (rolle = "leitung") => ({ person: { id: "l1", rolle }, mandant: { personen: [], vorgaben: [{ id: "vg-1", name: "Ruhiges Wochenende" }] } });
const zeig = (C, props) => renderToStaticMarkup(h(C, props));

afterEach(() => { auswertungSchalterSetzen(null); vi.unstubAllGlobals(); });

describe("Kennzeichen des Servers", () => {
  it("nur genau true schaltet ein; fehlt die Angabe, ist alles aus", () => {
    auswertungSchalterSetzen({ vorgabenProbelauf: "true" });
    expect(auswertungAn("vorgabenProbelauf")).toBe(false);
    auswertungSchalterSetzen({ vorgabenProbelauf: true });
    expect(auswertungAn("vorgabenProbelauf")).toBe(true);
    auswertungSchalterSetzen({});
    expect(auswertungAn("vorgabenProbelauf")).toBe(false);
  });

  it("der Server meldet nur der Leitung und nur mit Schalter; der Client übernimmt die Antwort", () => {
    const server = lies("../server/funktionen/daten.mjs");
    expect(server).toContain('...(s.rolle === "leitung" && s.demo !== true && vorgabenProbelaufAn() ? { vorgabenProbelauf: true } : {}),');
    expect(lies("../src/speicher.js")).toContain("auswertungSchalterSetzen(daten);");
  });
});

describe("Karte Probelauf", () => {
  it("Schalter aus: nichts; an: nur Leitung und nur mit Vorgaben", () => {
    expect(zeig(VorgabenProbelauf, { sitz: sitz() })).toBe("");
    auswertungSchalterSetzen({ vorgabenProbelauf: true });
    expect(zeig(VorgabenProbelauf, { sitz: sitz("planer") })).toBe("");
    expect(zeig(VorgabenProbelauf, { sitz: { ...sitz(), mandant: { vorgaben: [] } } })).toBe("");
    const html = zeig(VorgabenProbelauf, { sitz: sitz() });
    expect(html).toContain("data-vorgaben-probelauf");
    expect(html).toContain("Ruhiges Wochenende");
    expect(html).not.toContain("style=\"margin");
  });

  it("Ergebnis: Zählwerte und Tage, unvollständig wird genannt; ohne Wirkung ein Satz", () => {
    auswertungSchalterSetzen({ vorgabenProbelauf: true });
    const start = { ok: true, vorgabeId: "vg-1", ym: "2026-12", wirktImPlan: true, geprueft: 40, mitBefund: 2, offen: 1, vollstaendig: false, tage: ["2026-12-05"] };
    const html = zeig(VorgabenProbelauf, { sitz: sitz(), start });
    expect(html).toContain("40 Einteilungen geprüft, 2 mit Befund.");
    expect(html).toContain("Nicht vollständig geprüft");
    expect(html).toContain("Betroffene Tage");
    expect(zeig(VorgabenProbelauf, { sitz: sitz(), start: { ...start, wirktImPlan: false } })).toContain("wirkt derzeit nicht im Plan");
  });

  it("Client: POST mit Vorgabe und Monat, Fehlercode wird weitergereicht", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (u, o) => { aufrufe.push([u, o]); return { ok: false, status: 422, json: async () => ({ code: "aufwand", fehler: "aufwand" }) }; });
    await expect(vorgabenProbelauf({ id: "vg-1", ym: "2026-12" })).rejects.toMatchObject({ status: 422, code: "aufwand" });
    expect(aufrufe[0][0]).toBe("/api/vorgaben-probelauf");
    expect(aufrufe[0][1].method).toBe("POST");
    expect(JSON.parse(aufrufe[0][1].body)).toEqual({ id: "vg-1", ym: "2026-12" });
  });
});
