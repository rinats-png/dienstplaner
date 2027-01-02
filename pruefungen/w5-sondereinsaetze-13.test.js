/* ==========================================================================
   13 SONDEREINSÄTZE NACH DER DESIGNREFERENZ (W5, D14, 2026-12-03)

   Referenz: design/referenz/ansichten/hell/13_Sondereinsätze_1440x1024.png. Laut docs/kennzahlen/design.json fehlten
   die Kennzahlreihe (Zeitraum, Sondereinsätze im Zeitraum, Stunden gesondert im Nachweis) und die Vorlagen
   „Typische Sondereinsätze — zum Übernehmen“. Hier:
     - Kennzahlen aus der bestehenden Fachlogik (sondereinsaetze → Anzahl, Summe der Stunden), Zeitraum als „T.M.–T.M.“;
     - Vorlagen füllen nur das bestehende Formular vor (Bezeichnung, Datum, Zeiten) — nichts wird ohne „Anlegen“
       gespeichert, und nur wer Sondereinsätze anlegen darf, sieht sie;
     - Leerzustand mit Knopf „Ersten Einsatz anlegen“ (nur mit Recht).
   Uhr fest auf 2026-11-04 (Mittwoch).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const HEUTE = "2026-11-04";
let SK, SE, F;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  SK = await import("../src/komponenten/sondereinsaetze-uebersicht.jsx");
  SE = await import("../src/ansichten/sondereinsaetze.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const betrieb = () => F.demobestand().mandanten[0];
const sitzVon = (m, rolle) => ({ rolle, mandant: m,
  person: { ...(m.personen.find((p) => p.rolle === rolle) || m.personen[0]), rolle, bereich: "ALLE" } });
const akt = new Proxy({}, { get: () => () => undefined });

describe("Kennzahlen", () => {
  it("Zeitraum als T.M.–T.M., Anzahl und Stundensumme aus der Liste", () => {
    const k = SK.sonderKennzahlen([{ stunden: { gesamt: 6 } }, { stunden: { gesamt: 2.5 } }, { stunden: null }],
      "2026-09-30", "2026-11-28");
    expect(k).toEqual({ zeitraum: "30.9.–28.11.", anzahl: 3, stunden: 8.5 });
    expect(SK.sonderKennzahlen([], "2026-12-30", "2027-01-05").zeitraum).toBe("30.12.–5.1.");
  });

  it("drei Kacheln wie in der Referenz", () => {
    const t = text(h(SK.SonderKennzahlen, { k: { zeitraum: "30.9.–28.11.", anzahl: 0, stunden: 0 } }));
    expect(t).toContain("Zeitraum 30.9.–28.11.");
    expect(t).toMatch(/Sondereinsätze 0 im Zeitraum/);
    expect(t).toMatch(/Stunden 0,0 h gesondert im Nachweis/);
  });
});

describe("Vorlagen", () => {
  it("drei typische Einsätze, je ein Knopf „Übernehmen“ mit eigenem Namen", () => {
    const html = renderToStaticMarkup(h(SK.SonderVorlagen, { onUebernehmen() {} }));
    const t = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(t).toContain("Typische Sondereinsätze");
    expect(t).toContain("zum Übernehmen");
    for (const v of SK.SONDER_VORLAGEN) {
      expect(t).toContain(v.titel);
      expect(t).toContain(v.unten);
      expect(html).toContain(`aria-label="${v.titel} übernehmen"`);
    }
    expect(SK.SONDER_VORLAGEN.map((v) => v.titel)).toEqual(["Sommerfest", "Begleitung Facharzt", "Sitzwache"]);
  });

  it("Übernehmen füllt nur das Formular vor: Bezeichnung, Datum ab heute, Zeiten", () => {
    const [fest, arzt, wache] = SK.SONDER_VORLAGEN;
    expect(SK.vorlageFormular(fest, HEUTE)).toEqual({ bezeichnung: "Sommerfest", datum: "2026-11-07", start: "14:00", ende: "20:00" });
    expect(SK.vorlageFormular(fest, "2026-11-07").datum).toBe("2026-11-07");
    expect(SK.vorlageFormular(arzt, HEUTE)).toEqual({ bezeichnung: "Begleitung Facharzt", datum: HEUTE, start: "09:00", ende: "12:00" });
    expect(SK.vorlageFormular(wache, HEUTE)).toEqual({ bezeichnung: "Sitzwache", datum: HEUTE, start: "22:00", ende: "06:00" });
    expect(SK.vorlageFormular(null, HEUTE)).toEqual({ bezeichnung: "", datum: HEUTE, start: "18:00", ende: "23:00" });
  });
});

describe("Ansicht", () => {
  it("Leitung: Kennzahlen, Leerzustand mit „Ersten Einsatz anlegen“ und Vorlagen", () => {
    const m = { ...betrieb(), sondereinsaetze: [] };
    const t = text(h(SE.Sondereinsaetze, { sitz: sitzVon(m, "leitung"), akt }));
    expect(t).toContain("Zeitraum");
    expect(t).toContain("Noch keine Sondereinsätze");
    expect(t).toContain("Ersten Einsatz anlegen");
    expect(t).toContain("Typische Sondereinsätze");
    expect(t).toContain("Von");
  });

  it("ohne Recht zum Anlegen: keine Vorlagen, kein Anlegen-Knopf", () => {
    const m = { ...betrieb(), sondereinsaetze: [] };
    const t = text(h(SE.Sondereinsaetze, { sitz: sitzVon(m, "mitarbeiter"), akt }));
    expect(t).toContain("Noch keine Sondereinsätze");
    expect(t).not.toContain("Typische Sondereinsätze");
    expect(t).not.toContain("Ersten Einsatz anlegen");
    expect(t).not.toContain("Einsatz anlegen");
  });

  it("mit Einsätzen: Anzahl und Stunden in den Kacheln, Liste wie bisher", () => {
    const m0 = betrieb();
    const p = m0.personen[0];
    const m = { ...m0, sondereinsaetze: [{ id: "se1", bezeichnung: "Stadtfest Süd", datum: "2026-11-10", start: "18:00",
      ende: "23:00", zugeteilt: [p.id] }] };
    const t = text(h(SE.Sondereinsaetze, { sitz: sitzVon(m, "leitung"), akt }));
    expect(t).toMatch(/Sondereinsätze 1 im Zeitraum/);
    expect(t).toContain("Stadtfest Süd");
    expect(t).toMatch(/Stunden 5,0 h gesondert im Nachweis/);
  });
});
