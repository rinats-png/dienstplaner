/* ==========================================================================
   W9-Lohn 8: Oberfläche des Klärungsvorgangs (src/ansichten/monatsklaerung.jsx)

   Gerendert wird die echte Komponente. Sie erscheint nur für die Leitung (org.edit), nur im abgeschlossenen Monat und nur
   mit dem Merker `klaerung` des Servers (GET /api/bestand → lohn.klaerung, nur bei CENTRIC_LOHN_KLAERUNG=true). Der Server
   entscheidet alles andere (pruefungen/lohnvorbereitung-http-w9.test.js).
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MonatsKlaerung, klaerungAnlassText } from "../src/ansichten/monatsklaerung.jsx";
import { lohnSchalterSetzen } from "../src/lib/lohn-schalter.js";
import { lohnSchalterFuer } from "../server/lib/schalter.mjs";

const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const sitz = (rolle, abschnitt) => ({ rolle, person: { id: "p1", rolle },
  mandant: { id: "m1", monatsabschluss: { "2026-10": abschnitt } } });
const akt = { monatKorrektur: async () => ({ ok: true }) };
const OFFEN = { abgeschlossen: true, klaerung: { status: "offen", anlaesse: ["EXPORT_ABWEICHEND"] } };

const LOHN_UMGEBUNG = ["CENTRIC_LOHNARTEN_EDITOR", "CENTRIC_LOHN_MEHRARBEIT_WAHL", "CENTRIC_LOHN_ZUSCHLAGSBASIS", "CENTRIC_LOHN_ZWEITE_FREIGABE",
  "CENTRIC_LOHN_STORNO", "CENTRIC_LOHN_KLAERUNG", "CENTRIC_LOHN_FREIGABE_STANDARD_AB"];
/* Unabhängig von der Umgebung des Laufs: jeder Test beginnt ohne Lohnschalter. */
beforeEach(() => { for (const k of LOHN_UMGEBUNG) delete process.env[k]; });
afterEach(() => { lohnSchalterSetzen(undefined); delete process.env.CENTRIC_LOHN_KLAERUNG; });

describe("W9-Lohn 8: Klärungsvorgang, Oberfläche", () => {
  it("ohne Merker des Servers zeichnet sie nichts", () => {
    lohnSchalterSetzen(undefined);
    expect(renderToStaticMarkup(h(MonatsKlaerung, { sitz: sitz("leitung", OFFEN), ym: "2026-10", akt }))).toBe("");
  });
  it("mit Merker: nur Leitung, nur im abgeschlossenen Monat", () => {
    lohnSchalterSetzen({ klaerung: true });
    expect(renderToStaticMarkup(h(MonatsKlaerung, { sitz: sitz("mitarbeiter", OFFEN), ym: "2026-10", akt }))).toBe("");
    expect(renderToStaticMarkup(h(MonatsKlaerung, { sitz: sitz("leitung", { abgeschlossen: false }), ym: "2026-10", akt }))).toBe("");
    expect(renderToStaticMarkup(h(MonatsKlaerung, { sitz: sitz("leitung", OFFEN), ym: "2026-10", akt: null }))).toBe("");
  });
  it("zeigt Status und Anlass in Worten, keine Werte ergänzt", () => {
    lohnSchalterSetzen({ klaerung: true });
    const t = text(h(MonatsKlaerung, { sitz: sitz("leitung", OFFEN), ym: "2026-10", akt }));
    expect(t).toContain("Klärung der Lohnzeilen");
    expect(t).toContain("offen (Zeilen weichen vom bestätigten Export ab)");
    expect(t).toContain("maßgeblich bleibt der bestätigte Export");
    const zu = text(h(MonatsKlaerung, { sitz: sitz("leitung", { abgeschlossen: true,
      klaerung: { status: "geschlossen", ergebnis: "nicht-klaerbar", anlaesse: ["ZEILEN_FEHLEN"] } }), ym: "2026-10", akt }));
    expect(zu).toContain("geschlossen: nicht klärbar (Zeilen fehlen)");
    expect(zu).toContain("Klärungsvorgang eröffnen");
  });
  it("klaerungAnlassText: bekannte Codes in Worten, unbekannte unverändert", () => {
    expect(klaerungAnlassText("FREEZE_NICHT_REPRODUZIERBAR")).toBe("eingefrorenes Ist nicht reproduzierbar");
    expect(klaerungAnlassText("ANDERER_CODE")).toBe("ANDERER_CODE");
  });
  it("der Server meldet den Merker nur bei genau true und nur Rollen mit Lohnsicht", () => {
    expect(lohnSchalterFuer("leitung")).toBeNull();
    process.env.CENTRIC_LOHN_KLAERUNG = "TRUE";
    expect(lohnSchalterFuer("leitung")).toBeNull();
    process.env.CENTRIC_LOHN_KLAERUNG = "true";
    expect(lohnSchalterFuer("leitung")).toEqual({ klaerung: true });
    expect(lohnSchalterFuer("mitarbeiter")).toBeNull();
  });
});
