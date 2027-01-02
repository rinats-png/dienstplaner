/* ==========================================================================
   E7W-LISTE (Oberfläche): Karte „Benennungen der Vertretung“ in der Zugangsverwaltung der Leitung (dunkel) mit Benennen,
   Widersprechen und Gegenzeichnen.
   Dunkel: Die Karte erscheint nur, wenn GET /api/zugaenge-gemeinsam `vertretungListe` liefert (Schalter
   CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG samt Verlustweg). Rechte und Zuordnung zum Betrieb liegen beim Server
   (e7w-vertretung-liste.test.js). Hier: Rendern der Stände, Datensparsamkeit, Kennzeichen des Servers, Client. Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ZugangsUebergang, VertretungBenennungen, BENENNUNG_STAND, benennungAktionen } from "../src/ansichten/zugangsuebergang.jsx";
import { vertretungListe, vertretungBenennen, vertretungWidersprechen, vertretungGegenzeichnen } from "../src/speicher.js";
import { readFileSync } from "node:fs";

const sitz = { person: { id: "l1", rolle: "leitung" }, mandant: { personen: [], einheiten: [] } };
const eintrag = (stand, extra = {}) => ({ id: `B-${stand}`, stand, benannt: "2026-12-01T10:00:00.000Z",
  wirksamFruehestens: "2026-12-04T10:00:00.000Z", widersprochen: null, vonMir: false, ...extra });

describe("E7W-LISTE Karte", () => {
  it("zeigt Kennung, Stand, Zeiten und den Hinweis auf eigene Benennungen", () => {
    const html = renderToStaticMarkup(h(VertretungBenennungen, { api: {}, vorgabe: [
      eintrag("wirksam", { vonMir: true }), eintrag("wartet-auf-rueckruf"), eintrag("widersprochen", { widersprochen: "2026-12-02T08:30:00.000Z" })] }));
    expect(html).toContain("data-vertretung-liste");
    expect(html).toContain("3 benannt");
    expect(html).toMatch(/data-benennung="B-wirksam"/);
    expect(html).toContain("(von dir benannt)");
    expect(html).toContain("wartet auf verifizierten Rückruf");
    expect(html).toContain("01.12.2026");
    expect(html).toContain("02.12.2026");
    expect(html).toContain('aria-label="Widersprechen: B-wirksam"');
    expect(html).not.toContain('aria-label="Widersprechen: B-widersprochen"');
    expect(html).toContain("Vertretung benennen");
    expect(html).toContain('aria-label="Kennung des Rückrufwegs"');
    expect(html).not.toMatch(/type="password"|<select|data-vertretung-code/);
  });

  it("jeder Stand des Servers hat einen Text; ein unbekannter wird als Warnung unverändert genannt", () => {
    const quelle = readFileSync(new URL("../server/lib/kontowiederherstellung-vertretung.mjs", import.meta.url), "utf8");
    const stands = [...quelle.slice(quelle.indexOf("async function benennungStand")).split("\n}\n")[0].matchAll(/return "([a-z-]+)"|\? "([a-z-]+)" : "([a-z-]+)"/g)]
      .flatMap((m) => m.slice(1).filter(Boolean));
    expect(new Set(stands).size).toBeGreaterThanOrEqual(7);
    for (const st of new Set(stands)) expect(BENENNUNG_STAND[st], st).toBeTruthy();
    const html = renderToStaticMarkup(h(VertretungBenennungen, { api: {}, vorgabe: [eintrag("neu-unbekannt")] }));
    expect(html).toContain("neu-unbekannt");
  });

  it("leere Liste: ein Satz statt Tabelle; vor dem Laden: Ladehinweis", () => {
    const leer = renderToStaticMarkup(h(VertretungBenennungen, { api: {}, vorgabe: [] }));
    expect(leer).toContain("keine Vertretung benannt");
    expect(leer).not.toContain("<table");
    expect(renderToStaticMarkup(h(VertretungBenennungen, { api: { vertretungListe: () => new Promise(() => {}) } }))).toContain("Wird geladen");
  });

  it("zeigt keine Felder außerhalb der Serverantwort (kein Code, keine Personenkennung)", () => {
    const html = renderToStaticMarkup(h(VertretungBenennungen, { api: {}, vorgabe: [
      { ...eintrag("wirksam"), zugangscode: "GEHEIM-CODE", person: "p-77", rueckrufweg: "R-1" }] }));
    expect(html).not.toMatch(/GEHEIM-CODE|p-77|R-1/);
  });
});

describe("E7-W Aktionen der Karte", () => {
  it("Gegenzeichnen nur bei vermerktem Rückruf und nie für die eigene Benennung; Widersprechen, solange nicht widersprochen", () => {
    expect(benennungAktionen(eintrag("wartet-auf-gegenzeichnung"))).toEqual({ widersprechen: true, gegenzeichnen: true });
    expect(benennungAktionen(eintrag("wartet-auf-gegenzeichnung", { vonMir: true })).gegenzeichnen).toBe(false);
    for (const st of ["wartet-auf-rueckruf", "wartet-auf-frist", "wirksam", "verfallen", "ungueltig"])
      expect(benennungAktionen(eintrag(st)), st).toEqual({ widersprechen: true, gegenzeichnen: false });
    expect(benennungAktionen(eintrag("widersprochen"))).toEqual({ widersprechen: false, gegenzeichnen: false });
    expect(benennungAktionen(eintrag("widersprochen"), "B-widersprochen").widersprechen).toBe(true);
  });

  it("der Client ruft die drei Wege mit genau den erwarteten Angaben auf und reicht Bestätigungsbedarf weiter", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (u, o) => { aufrufe.push([u, o.method, JSON.parse(o.body)]);
      return { ok: false, status: 403, json: async () => ({ fehler: "Bitte bestätigen.", bestaetigung: "zweifaktor" }) }; });
    for (const lauf of [() => vertretungBenennen(), () => vertretungWidersprechen("B-1"), () => vertretungGegenzeichnen("B-2", { zweifaktor: "123456" })])
      await expect(lauf()).rejects.toMatchObject({ status: 403, bestaetigung: "zweifaktor", message: "Bitte bestätigen." });
    vi.unstubAllGlobals();
    expect(aufrufe).toEqual([["/api/vertretung/benennen", "POST", {}], ["/api/vertretung/widersprechen", "POST", { id: "B-1" }],
      ["/api/vertretung/gegenzeichnen", "POST", { id: "B-2", bestaetigung: { zweifaktor: "123456" } }]]);
  });
});

describe("E7W-LISTE Einhängung (dunkel)", () => {
  const rendern = (zusatz) => renderToStaticMarkup(h(ZugangsUebergang, { sitz, api: {}, vorgabe: { ok: true, codes: [], uebergang: null, ...zusatz } }));
  it("ohne Kennzeichen des Servers erscheint nichts; mit Kennzeichen die Karte", () => {
    expect(rendern({})).toBe("");
    expect(rendern({ vertretungListe: false })).toBe("");
    expect(rendern({ vertretungListe: "true" })).toBe("");
    expect(rendern({ vertretungListe: true })).toContain("data-vertretung-liste");
  });
});

describe("E7W-LISTE Client", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it("ruft den lesenden Weg per POST ohne Angaben auf und reicht den Status weiter", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (u, o) => { aufrufe.push([u, o]); return { ok: false, status: 404, json: async () => ({ fehler: "Unbekannter Weg." }) }; });
    await expect(vertretungListe()).rejects.toMatchObject({ status: 404, message: "Unbekannter Weg." });
    expect(aufrufe[0][0]).toBe("/api/vertretung/liste");
    expect(aufrufe[0][1].method).toBe("POST");
    expect(JSON.parse(aufrufe[0][1].body)).toEqual({});
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, json: async () => ({ ok: true, benennungen: [] }) }));
    expect(await vertretungListe()).toEqual({ ok: true, benennungen: [] });
  });
});
