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
import { klaerungZeilen } from "../src/lib/fachlogik.js";
import { lohnSchalterSetzen } from "../src/lib/lohn-schalter.js";
import { lohnSchalterFuer } from "../server/lib/schalter.mjs";

const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const sitz = (rolle, abschnitt) => ({ rolle, person: { id: "p1", rolle },
  mandant: { id: "m1", monatsabschluss: { "2026-10": abschnitt } } });
const akt = { monatKorrektur: async () => ({ ok: true }) };
const OFFEN = { abgeschlossen: true, klaerung: { status: "offen", anlaesse: ["EXPORT_ABWEICHEND"] } };

const LOHN_UMGEBUNG = ["CENTRIC_LOHNARTEN_EDITOR", "CENTRIC_LOHN_MEHRARBEIT_WAHL", "CENTRIC_LOHN_ZUSCHLAGSBASIS", "CENTRIC_LOHN_ZWEITE_FREIGABE",
  "CENTRIC_LOHN_STORNO", "CENTRIC_LOHN_KLAERUNG", "CENTRIC_LOHN_FREIGABE_STANDARD_AB", "CENTRIC_LOHN_FREIGABE_PERSON"];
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
  it("die Leitung bekommt die Anlässe vom Server als Objekte mit Code: Worte statt „[object Object]“ (Befund der Browserprobe)", () => {
    lohnSchalterSetzen({ klaerung: true });
    const anlaesse = [{ code: "ZEILEN_FEHLEN", luecken: 1, kontoFehlt: 0, zuwachsFehlt: 0 }, { code: "EXPORT_ABWEICHEND", status: "abweichend" }];
    const offen = { abgeschlossen: true, klaerung: { status: "offen", anlaesse } };
    const t = text(h(MonatsKlaerung, { sitz: sitz("leitung", offen), ym: "2026-10", akt }));
    expect(t).toContain("offen (Zeilen fehlen, Zeilen weichen vom bestätigten Export ab)");
    expect(t).not.toContain("object Object");
    expect(klaerungAnlassText({ code: "ZEILEN_FEHLEN" })).toBe("Zeilen fehlen");
    expect(klaerungAnlassText({ code: "ANDERER_CODE" })).toBe("ANDERER_CODE");
    const m = { monatsabschluss: { "2026-10": offen } };
    expect(klaerungZeilen(m, "2026-10")).toEqual(["HINWEIS: Klärungsvorgang offen (Zeilen fehlen, Zeilen weichen vom bestätigten Export ab) — keine Werte ergänzt; maßgeblich bleibt der bestätigte Export."]);
    const zu = { monatsabschluss: { "2026-10": { abgeschlossen: true, klaerung: { status: "geschlossen", ergebnis: "geklaert", anlaesse: ["EXPORT_ABWEICHEND"] } } } };
    expect(klaerungZeilen(zu, "2026-10")[0]).toContain("Anlass: Zeilen weichen vom bestätigten Export ab;");
  });
  it("der Server meldet den Merker nur bei genau true und nur Rollen mit Lohnsicht", () => {
    /* Variante C (01.01.2027): vierAugen ist für Leitung/Kunde ohne Umgebungsschalter immer aktiv. */
    expect(lohnSchalterFuer("leitung")).toEqual({ vierAugen: true });
    process.env.CENTRIC_LOHN_KLAERUNG = "TRUE";
    expect(lohnSchalterFuer("leitung")).toEqual({ vierAugen: true });
    process.env.CENTRIC_LOHN_KLAERUNG = "true";
    expect(lohnSchalterFuer("leitung")).toEqual({ klaerung: true, vierAugen: true });
    expect(lohnSchalterFuer("mitarbeiter")).toBeNull();
  });
});
