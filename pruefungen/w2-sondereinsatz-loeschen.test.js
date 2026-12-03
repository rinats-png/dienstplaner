/* ==========================================================================
   Sondereinsatz löschen (W1-Livelauf, Befund 7, 2026-12-03)

   Sondereinsätze ließen sich anlegen, aber nicht löschen — ein versehentlich angelegter Einsatz blieb stehen.
   Fachlich: Der Sondereinsatz ist ein eigener Eintrag der Planung (src/lib/belastung.js). Seine Stunden gehen in keine
   Monatsabrechnung, keinen Monatsabschluss und keinen Nachweis des Servers ein. Sie gehören zur gesonderten Berechnung
   an den Auftraggeber.
   Regel (Empfehlung W2, dem Koordinator zur Bestätigung gemeldet):
     - Löschen darf, wer anlegen darf (plan.edit.unit / plan.edit.all; Rechte unverändert, der Server prüft wie bisher
       den ganzen Schreibweg).
     - Nur nach Bestätigung; die Bestätigung nennt Bezeichnung, Tag und wie viele Zuteilungen entfallen.
     - Ein vergangener Einsatz mit zugeteilten Personen bleibt stehen: Er belegt geleistete Stunden für die gesonderte
       Berechnung. Ein zukünftiger oder ein Einsatz ohne Zuteilung ist löschbar.
     - Protokolliert wie jede Planänderung („Sondereinsatz gelöscht“).

   Nur synthetische Daten. Aufruf: npx vitest run pruefungen/w2-sondereinsatz-loeschen.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const HEUTE = "2026-11-04";
let F, SE, B, A;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));   // zeit-ok: feste Uhr der Prüfung
  F = await import("../src/lib/fachlogik.js");
  B = await import("../src/lib/belastung.js");
  SE = await import("../src/ansichten/sondereinsaetze.jsx");
  A = await import("../src/app/aktionen/planung.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const sitzVon = (m, rolle) => ({ rolle, mandant: m,
  person: { ...(m.personen.find((p) => p.rolle === rolle) || m.personen[0]), rolle, bereich: "ALLE" } });
const akt = new Proxy({}, { get: () => () => undefined });
const SE1 = (x) => ({ id: "se1", bezeichnung: "Stadtfest Süd", datum: "2026-11-10", start: "18:00", ende: "23:00", zugeteilt: [], ...x });

describe("Regel: was löschbar ist", () => {
  it("zukünftig oder ohne Zuteilung: ja; vergangen mit Zuteilung: nein, mit Grund", () => {
    expect(B.sondereinsatzLoeschbar(SE1({}), HEUTE)).toEqual({ ok: true });
    expect(B.sondereinsatzLoeschbar(SE1({ zugeteilt: ["p1"] }), HEUTE)).toEqual({ ok: true });
    expect(B.sondereinsatzLoeschbar(SE1({ datum: HEUTE, zugeteilt: ["p1"] }), HEUTE), "heute zählt noch nicht als vergangen").toEqual({ ok: true });
    expect(B.sondereinsatzLoeschbar(SE1({ datum: "2026-10-01" }), HEUTE)).toEqual({ ok: true });
    const r = B.sondereinsatzLoeschbar(SE1({ datum: "2026-10-01", zugeteilt: ["p1"] }), HEUTE);
    expect(r.ok).toBe(false);
    expect(r.grund).toMatch(/geleistete Stunden/);
  });
});

describe("Aktion sondereinsatzLoeschen", () => {
  const mit = (m) => {
    const st = { m, label: null, meldungen: [] };
    const k = { mUpd: (fn, label) => { st.m = fn(st.m); st.label = label; }, melde: (t) => st.meldungen.push(t),
      ref: { current: {} }, sitz: {}, upd: () => {}, wer: () => "Test" };
    return { a: A.aktionenPlanung(k), st };
  };
  it("entfernt genau diesen Einsatz und protokolliert „Sondereinsatz gelöscht“", () => {
    const { a, st } = mit({ sondereinsaetze: [SE1({}), SE1({ id: "se2", bezeichnung: "Sitzwache" })] });
    a.sondereinsatzLoeschen("se1");
    expect(st.m.sondereinsaetze.map((s) => s.id)).toEqual(["se2"]);
    expect(st.label).toBe("Sondereinsatz gelöscht");
  });
  it("ein vergangener Einsatz mit Zuteilung bleibt stehen (auch wenn die Oberfläche umgangen wird), mit Meldung", () => {
    const alt = SE1({ datum: "2026-10-01", zugeteilt: ["p1"] });
    const { a, st } = mit({ sondereinsaetze: [alt] });
    a.sondereinsatzLoeschen("se1");
    expect(st.m.sondereinsaetze).toEqual([alt]);
    expect(st.meldungen.join(" ")).toMatch(/geleistete Stunden/);
  });
});

describe("Ansicht", () => {
  const m0 = () => F.demobestand().mandanten[0];
  it("Leitung: je Einsatz ein Knopf „Löschen“ mit eigenem Namen; vergangen mit Zuteilung: Hinweis statt Knopf", () => {
    const m = m0();
    const p = m.personen[0];
    const html = renderToStaticMarkup(h(SE.Sondereinsaetze, { sitz: sitzVon({ ...m, sondereinsaetze: [
      SE1({}), SE1({ id: "se2", bezeichnung: "Sitzwache Alt", datum: "2026-10-20", zugeteilt: [p.id] })] }, "leitung"), akt }));
    expect(html).toContain('aria-label="Sondereinsatz „Stadtfest Süd“ am 10.11.2026 löschen"');
    expect(html).not.toMatch(/aria-label="Sondereinsatz „Sitzwache Alt“[^"]*löschen"/);
    expect(html.replace(/<[^>]+>/g, " ")).toMatch(/Nicht löschbar: belegt geleistete Stunden/);
  });
  it("ohne Recht zum Ändern (Beschäftigte): kein Knopf „Löschen“", () => {
    const m = m0();
    const t = renderToStaticMarkup(h(SE.Sondereinsaetze, { sitz: sitzVon({ ...m, sondereinsaetze: [SE1({})] }, "mitarbeiter"), akt }));
    expect(t).not.toMatch(/löschen"/);
  });
  /* Koordinator 2026-12-03 (freigegeben): Anlegen und Löschen wie Server und RECHTEMATRIX — die Schichtverantwortung
     (plan.edit.unit) hat kein Schreibrecht an sondereinsaetze (einheitZusammen: „der Leitung vorbehalten“); Planung und
     Leitung (plan.edit.all) schon. */
  it("Schichtverantwortung: weder „Anlegen“ noch „Löschen“; Planung: beides", () => {
    const m = m0();
    const roh = (rolle) => renderToStaticMarkup(h(SE.Sondereinsaetze, { sitz: sitzVon({ ...m, sondereinsaetze: [SE1({})] }, rolle), akt }));
    const sv = roh("subplaner"), pl = roh("planer");
    expect(sv).not.toMatch(/löschen"/);
    expect(sv).not.toMatch(/Einsatz anlegen|Ersten Einsatz anlegen|Neuer Einsatz/);
    expect(pl).toContain('aria-label="Sondereinsatz „Stadtfest Süd“ am 10.11.2026 löschen"');
  });
  it("Bestätigung: nennt Einsatz, Tag und entfallende Zuteilungen; „Löschen“ ruft die Aktion, „Abbrechen“ nicht", () => {
    const aufrufe = [];
    const el = h(SE.SonderLoeschenFrage, { s: SE1({ zugeteilt: ["a", "b"] }),
      onLoeschen: (id) => aufrufe.push(id), onAbbrechen: () => aufrufe.push("abbrechen") });
    const t = text(el);
    expect(t).toContain("„Stadtfest Süd“ am 10.11.2026 löschen?");
    expect(t).toContain("Die Zuteilung von 2 Personen entfällt.");
    expect(t).toMatch(/Abbrechen .*Löschen/);
    expect(text(h(SE.SonderLoeschenFrage, { s: SE1({}), onLoeschen() {}, onAbbrechen() {} }))).not.toContain("Zuteilung");
    const q = readFileSync(new URL("../src/ansichten/sondereinsaetze.jsx", import.meta.url), "utf8");
    expect(q).toMatch(/onLoeschen=\{\(id\) => \{ akt\.sondereinsatzLoeschen\(id\); setLoeschen\(null\); \}\}/);
  });
});
