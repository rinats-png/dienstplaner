/* ==========================================================================
   W155 Design 24 Nachweise (Koordinator 05.12.2026, Liste W102), Referenz design/referenz/ansichten/hell/24_Nachweise.
   - Die Liste wird zur Tabelle mit den Spalten Person, Nachweis und Stand. Der Filter steht in der Listenkarte.
   - Bausteine: vorhandene `raster raster-stapel` (bis 480 px stapelt jede Zeile, WP-35), Scrollbereich, Avatar,
     Seg, Pill, Btn, Leer.
   - Keine Funktion kommt dazu, keine entfällt. Zeilen, Sortierung, Grenze 60, Texte und Knöpfe bleiben wie vorher; die
     Leiste (Stufe pille) bleibt.
   - Aus der Referenz weggelassen, weil es das in der App nicht gibt (Regel W111):
     - Kopfknopf „Nachweis erfassen“;
     - Filter „alle Nachweisarten“;
     - Suche „Name suchen“;
     - Zähler „Alle · n“;
     - „nichts zu tun“ statt des Knopfs.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const HEUTE = "2026-11-04";
let F;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });
const akt = new Proxy({}, { get: () => () => undefined });
const zeige = async (rolle) => {
  const { Nachweise } = await import("../src/ansichten/nachweise.jsx");
  return renderToStaticMarkup(h(Nachweise, { sitz: sitzVon(lindenhof(), rolle), akt }));
};
const zeilenVon = (html) => (html.match(/<tr class="row">/g) || []).length;

describe("W155 Nachweise als Tabelle", () => {
  it("Tabelle mit Kopf Person, Nachweis, Stand; vorhandene Stapelung bis 480 px; Filter in der Listenkarte", async () => {
    const html = await zeige("leitung");
    expect(html).toMatch(/<table class="raster raster-stapel"/);
    /* Zwischenabnahme C-3: die letzte Spalte (Knöpfe) trägt den nur für Bildschirmleser lesbaren Namen „Aktionen“ statt eines leeren th. */
    const kopf = [...html.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => m[1].replace(/<[^>]*>/g, ""));
    expect(kopf).toEqual(["Person", "Nachweis", "Stand", "Aktionen"]);
    const karte = html.indexOf('class="karte');
    const filter = html.indexOf('role="tablist"');
    expect(karte).toBeGreaterThan(-1);
    expect(filter).toBeGreaterThan(karte);
    expect(filter).toBeLessThan(html.indexOf("<table"));
    for (const l of ["Nachweis", "Stand"]) expect(html, l).toContain(`data-label="${l}"`);
    expect(zeilenVon(html)).toBeGreaterThan(0);
    expect(zeilenVon(html)).toBeLessThanOrEqual(60);
  });

  it("je Zeile die Leiste (Stufe pille), Avatar, Name, Nachweis, Stand und für die Leitung genau ein Knopf", async () => {
    const html = await zeige("leitung");
    const n = zeilenVon(html);
    expect((html.match(/border-radius:var\(--v4-r-pille\)/g) || []).length).toBeGreaterThanOrEqual(n);
    expect((html.match(/class="avatar avatar-sm"/g) || []).length).toBe(n);
    const knoepfe = (html.match(/>(Erneuern|Ansehen|Ändern|Bestätigen)<\/button>/g) || []).length;
    expect(knoepfe).toBe(n);
  });

  it("ohne Recht „staff.edit“ keine Knöpfe, Zeilen bleiben", async () => {
    const html = await zeige("mitarbeiter");
    expect(zeilenVon(html)).toBeGreaterThan(0);
    expect(html).not.toMatch(/>(Erneuern|Ansehen|Ändern|Bestätigen)<\/button>/);
  });

  it("nichts aus der Referenz, das es nicht gibt: kein Erfassen-Knopf, keine Suche, kein Artfilter", async () => {
    const html = await zeige("leitung");
    expect(html).not.toContain("Nachweis erfassen");
    expect(html).not.toContain("Name suchen");
    expect(html).not.toContain("alle Nachweisarten");
    expect(html).not.toContain("nichts zu tun");
    expect(html).not.toMatch(/<input/);
    expect((html.match(/role="tab"/g) || []).length).toBe(4);
  });
});
