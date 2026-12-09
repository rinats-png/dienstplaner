/* WP-I24: Oberfläche der Änderungsübersicht — Sicht für Beschäftigte, Karte, Einhängepunkt. Darstellend geprüft (kein Browser). */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MeineAenderungen, MEINE_AENDERUNG_TEXTE, Aenderungsuebersicht } from "../src/ansichten/intelligence/Aenderungsuebersicht.jsx";
import { AenderungenKarte } from "../src/ansichten/intelligence/AenderungenKarte.jsx";
import { meineAenderungen, aenderungsstandErzeugen } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { betrieb, bestand, S } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const AN = { prozess: () => "an", laufzeit: () => "an" };
const ZR = { von: "2026-11-01", bis: "2026-11-30" };

describe("MeineAenderungen (Beschäftigte)", () => {
  it("nur für die Rolle mitarbeiter; jede andere Rolle bekommt nichts (kein Platzhalter)", () => {
    const u = { status: "ok", ereignisse: [], zaehler: {} };
    expect(renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: u }))).toContain(MEINE_AENDERUNG_TEXTE.leer);
    for (const rolle of ["leitung", "planer", "subplaner", "betriebsrat", "betreiber", "kunde", "", undefined])
      expect(renderToStaticMarkup(h(MeineAenderungen, { rolle, uebersicht: u })), String(rolle)).toBe("");
    expect(renderToStaticMarkup(h(Aenderungsuebersicht, { rolle: "mitarbeiter", uebersicht: u }))).toBe("");
  });
  it("zeigt Tag und Dienste, nie einen Namen; Fehler, kein Vergleich und Schadtext werden sicher dargestellt", () => {
    const u = { status: "ok", ereignisse: [{ personId: "x", name: "Fremde Person", datum: "2026-11-03", art: "geaendert", von: { id: "F", kurz: "F" }, nach: { id: "S", kurz: "S" }, entwurf: false }] };
    const m = renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: u }));
    expect(m).toContain("03.11.2026");
    expect(m).toContain("geändert");
    expect(m).not.toContain("Fremde Person");
    expect(renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: { status: "kein_vergleich", ereignisse: [] } }))).toContain("Gesehen");
    expect(renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: { fehler: true } }))).toContain(MEINE_AENDERUNG_TEXTE.fehler);
    const x = renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: { status: "ok", ereignisse: [{ datum: "2026-11-03", art: "<b>x</b>", von: { kurz: "<img src=x>" }, nach: null }] } }));
    expect(x).not.toContain("<img");
    expect(x).not.toContain("<b>");
  });
  it("mit der echten Ausgabe des Servers (Beschäftigte a1): kein fremder Name und keine fremde Kennung im Markup", async () => {
    const neu = () => { const b = betrieb(); b.abweichungen = { ...b.abweichungen, "a1|2026-11-03": "S", "a2|2026-11-03": "-" }; return b; };
    const a = { sitzung: S.mitarbeiter, anfrage: { zeitraum: ZR }, heute: "2026-11-02", schalter: AN, funktionenFreigegeben: ["F15"] };
    const stand = await aenderungsstandErzeugen({ ...a, ladeBestand: async () => bestand(betrieb()) });
    const u = await meineAenderungen({ ...a, ladeBestand: async () => bestand(neu()), ladeStand: async () => ({ zellen: stand.zellen }) });
    const m = renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: u }));
    expect(m).toContain("03.11.2026");
    for (const n of ["Weberknecht", "Anna", "Lena", "a2", "a3"]) expect(m, n).not.toContain(n);
  });
});

describe("AenderungenKarte und Einhängepunkt", () => {
  it("vor der Antwort des Servers wird nichts gezeigt (auch kein Platzhalter, kein Wort KI)", () => {
    for (const rolle of ["mitarbeiter", "leitung", "planer", "betriebsrat", "kunde"]) expect(renderToStaticMarkup(h(AenderungenKarte, { rolle, status: () => new Promise(() => {}) }))).toBe("");
  });
  it("in Prioritäten eingehängt, nur mit Person; die Dateien sprechen nicht von KI und rufen den Server nur über speicher.js", () => {
    expect(lies("src/ansichten/prioritaeten.jsx")).toMatch(/\{sitz\.person && <AenderungenKarte rolle=\{sitz\.person\.rolle\} \/>\}/);
    for (const p of ["src/ansichten/intelligence/AenderungenKarte.jsx", "src/ansichten/intelligence/Aenderungsuebersicht.jsx"]) {
      const q = lies(p).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(q, p).not.toMatch(/\bKI\b|Intelligence|console\.|fetch\(|XMLHttpRequest|dangerouslySetInnerHTML/);
    }
    const sp = lies("src/speicher.js");
    for (const f of ["aenderungenStatus", "aenderungenLaden", "aenderungenGesehen"]) expect(sp).toContain(`export async function ${f}`);
    expect(sp).toContain('ruf("planaenderungen/status")');
  });
});
