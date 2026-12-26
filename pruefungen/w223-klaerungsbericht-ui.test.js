/* ==========================================================================
   W223 (N-05 a): Abruf des Klärungsberichts in der Lohnausgabe (src/ansichten/lohnausgabe.jsx). Dunkel: ohne Schalter antwortet der
   Server 404, die Oberfläche zeigt nichts. Serverseitig gerendert bzw. mit ersetztem fetch, synthetische Daten. Keine Uhr, kein Netz.
   Den Endpunkt selbst prüft pruefungen/w212-klaerungsbericht-endpunkt.test.js.
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Klaerungsbericht } from "../src/ansichten/lohnausgabe.jsx";
import { klaerungsberichtLesen } from "../src/speicher.js";
import { auswertungAn, auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { klaerungsbericht } from "../server/lib/klaerungsbericht.mjs";

const m = { id: "m1", personen: [{ id: "p1", personalnummer: "4711", vorname: "Vera", nachname: "Geheim" }] };
const zeige = (p) => renderToStaticMarkup(h(Klaerungsbericht, { m, ym: "2026-11", ...p }));
const antwortet = (status, rumpf = {}) => vi.fn(async () => new Response(JSON.stringify(rumpf), { status }));
afterEach(() => { auswertungSchalterSetzen(null); vi.unstubAllGlobals(); });

describe("W223: dunkel", () => {
  it("D1 ohne Serverangabe steht nichts da (auch kein Platzhalter vor ihr)", () => {
    expect(zeige({})).toBe("");
    expect(zeige({ daVorgabe: false })).toBe("");
  });
  it("D2 Angebot über GET /api/bestand (auswertung-schalter) statt HTTP-400-Probe; fail-closed", () => {
    for (const wert of [undefined, null, false, "true", 1]) {
      auswertungSchalterSetzen({ klaerungsbericht: wert });
      expect(auswertungAn("klaerungsbericht"), JSON.stringify(wert)).toBe(false);
      expect(zeige({}), JSON.stringify(wert)).toBe("");
    }
    auswertungSchalterSetzen({ klaerungsbericht: true });
    expect(auswertungAn("klaerungsbericht")).toBe(true);
    expect(zeige({})).toContain("Klärungsbericht November 2026");
    expect(readFileSync(new URL("../src/ansichten/lohnausgabe.jsx", import.meta.url), "utf8")).not.toMatch(/klaerungsberichtDa/);
  });
  it("D3 die Karte steht nur in der Lohnausgabe, ohne eigene Rechteprüfung; die DATEV-Ausgabe kennt sie nicht", () => {
    const q = readFileSync(new URL("../src/ansichten/lohnausgabe.jsx", import.meta.url), "utf8");
    const karte = q.slice(q.indexOf("export function Klaerungsbericht"), q.indexOf("export function Lohnausgabe"));
    expect(karte).not.toMatch(/darf\(|rolle/);
    expect(q.match(/<Klaerungsbericht /g)).toHaveLength(1);
    expect(readFileSync(new URL("../src/lib/fachlogik.js", import.meta.url), "utf8")).not.toMatch(/klaerungsbericht/i);
  });
});

describe("W223: Abruf", () => {
  it("A1 Monat und gezeigter Exportstand gehen mit; Absage kommt mit dem Text des Servers", async () => {
    const f = antwortet(200, { bericht: { hash: "x" } });
    vi.stubGlobal("fetch", f);
    expect(await klaerungsberichtLesen("2026-11", "ab".repeat(16))).toEqual({ hash: "x" });
    await klaerungsberichtLesen("2026-11", null);
    expect(f.mock.calls.map((c) => c[0])).toEqual([`/api/klaerungsbericht?monat=2026-11&abdruck=${"ab".repeat(16)}`, "/api/klaerungsbericht?monat=2026-11"]);
    vi.stubGlobal("fetch", antwortet(409, { fehler: "Der Exportstand des Monats ist ein anderer als angefragt." }));
    await expect(klaerungsberichtLesen("2026-11")).rejects.toThrow("Exportstand");
  });
  it("A2 vor dem Knopfdruck: nur Knopf und Erklärung, kein Fall", () => {
    const x = zeige({ daVorgabe: true });
    expect(x).toContain("Klärungsbericht November 2026");
    expect(x).toMatch(/<button type="button"[^>]*>Bericht abrufen<\/button>/);
    expect(x).not.toContain("<table");
  });
  it("A3 Bericht: Zuordnung zum Exportstand, Fälle mit Personalnummer ohne Namen, Tabelle mit Spaltenköpfen", () => {
    const betrieb = { ...m,
      einstempeln: { "p1|2026-11-03": { antraege: [{ id: "a1", status: "offen", selbstKlaerung: true }] } } };
    const bericht = { ...klaerungsbericht(betrieb, "2026-11", { klaerungsfrist: true }),
      exportBezug: { monat: "2026-11", abgeschlossen: true, exportstand: "exportiert", revision: 2, abdruck: "ab".repeat(16), abdruckStimmt: true, stand: "ereignis-7" },
      faelle: [{ art: "korrektur", tag: "2026-11-03", person: { personalnummer: "4711" }, stand: "offen", frist: { bis: "2026-12", abgelaufen: true } },
        { art: "selbstauskunft", tag: "2026-11-04", person: { personalnummer: null, kennung: "p9" }, stand: "offen", frist: { bis: "2026-12", abgelaufen: false } }],
      summe: { offen: 2, abgelaufen: 1 } };
    const x = zeige({ daVorgabe: true, berichtVorgabe: bericht });
    for (const t of ["2 offene Fälle", "Lohnexport bestätigt", "Revision 2", "Abschlussstand ereignis-7", "ab".repeat(16), bericht.hash, "Korrekturantrag", "03.11.2026",
      "4711", "ohne Nummer (Kennung p9)", "Dezember 2026 · abgelaufen", "Abgerechnet wird der Originalwert", 'scope="col"', "Neu abrufen"]) expect(x, t).toContain(t);
    expect(x).not.toMatch(/Vera|Geheim|Unvollständig/);
    expect(x).toContain('role="status"');
  });
  it("A4 offener Monat ohne Fälle und Fehlermeldung als Alarm", () => {
    const leer = zeige({ daVorgabe: true, berichtVorgabe: klaerungsbericht(m, "2026-11", { klaerungsfrist: true }) });
    expect(leer).toContain("0 offene Fälle");
    expect(leer).toContain("Monat offen, noch kein Exportstand");
    expect(leer).not.toContain("<table");
    expect(zeige({ daVorgabe: true, fehlerVorgabe: "Den Klärungsbericht sieht nur, wer den Lohnexport freigeben darf." }))
      .toMatch(/role="alert"[^>]*>Den Klärungsbericht/);
  });
});
