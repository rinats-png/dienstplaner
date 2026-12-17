/* ==========================================================================
   P18-10 c — Beschäftigte: „Stand vom … (Version N)“ (docs/acc45/P18-SCHNITT.md; Vorlage 2.8: Beschäftigte, Mobil,
   PWA/Offline „Anzeige der Version im Offline-Hinweis“). Dunkel hinter ENTWURFSMODELL_AN.

   - Aus (Notaus: der Schalter im Code, seit 17.12.2026 true, hier per vi.doMock auf false): Meine Schichten, Mein Plan (Telefon) und die Offlineleiste rendern genau wie bisher —
     auch im markierten Betrieb mit veröffentlichter Version. Gegenprobe: dieselbe Ausgabe wie ohne Marke und wie die
     Offlineleiste ohne Betrieb.
   - An (nur in diesem Testprozess, vi.doMock) und Marke: der Text steht in der Freigabe-Pille (Meine Schichten), in der
     Rubrik von Mein Plan und im Offline-Hinweis. Ohne veröffentlichte Version des Monats bleibt es beim Bisherigen.
   - Nur Text aus der Sicht (freigaben[ym].stand/zeit, für alle Rollen VOLL); kein neues Feld, kein neues Recht.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const HEUTE = "2026-11-04";
const YM = HEUTE.slice(0, 7);
let F;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lindenhof = () => F.demobestand().mandanten.find((x) => x.id === "m-lindenhof");
const markiert = (m) => ({ ...m, einstellungen: { ...(m.einstellungen || {}), entwurfsmodell: { aktiv: true, am: "2026-10-01T08:00:00Z", von: "x" } } });
const veroeffentlicht = (m, f = { stand: 2, zeit: "2026-11-01T08:00:00.000Z", durch: null }) => ({ ...m, freigaben: { ...(m.freigaben || {}), [YM]: f } });
const ohneFreigabe = (m) => { const fr = { ...(m.freigaben || {}) }; delete fr[YM]; return { ...m, freigaben: fr }; };
const akt = new Proxy({}, { get: () => () => undefined });
const ma = (m) => m.personen.find((p) => p.rolle === "mitarbeiter");
const sitz = (m) => ({ rolle: "kunde", mandant: m, person: ma(m) });

const laden = async () => ({
  L: await import("../src/lib/entwurfsansicht.js"),
  MS: await import("../src/ansichten/meineschichten.jsx"),
  MO: await import("../src/ansichten/mobil.jsx"),
  SL: await import("../src/ansichten/speicherlage.jsx"),
});
/* LinienDiagramm (ui/diagramme.jsx) vergibt je Darstellung eine zufällige Verlaufs-Kennung „ld…“; für den Vergleich gleichgesetzt. */
const ohneZufall = (s) => s.replace(/\bld[a-z0-9]{1,8}\b/g, "ldX");
const zeige = ({ MS, MO, SL }, m) => ({
  meine: ohneZufall(renderToStaticMarkup(h(MS.MeineSchichten, { sitz: sitz(m), akt, ym: YM }))),
  plan: renderToStaticMarkup(h(MO.MPlan, { sitz: sitz(m), akt, oeffnen() {} })),
  offline: renderToStaticMarkup(h(SL.Offlineleiste, { lage: { geholt: null }, m, ym: YM })),
});
const TEXT = "Stand vom 01.11.2026, 09:00 (Version 2)";

describe("P18-10c standHinweis (rein)", () => {
  it("nur mit Schalter, Marke und veröffentlichter Version; Zeit in Berliner Zeit", async () => {
    const { standHinweis } = await import("../src/lib/entwurfsansicht.js");
    const m = veroeffentlicht(markiert(lindenhof()));
    expect(standHinweis(m, YM, true)).toBe(TEXT);
    expect(standHinweis(m, YM, false)).toBeNull();
    expect(standHinweis(m, YM)).toBe(TEXT);                                     // Vorgabe ist die Konstante im Code (seit 17.12.2026 true)
    expect(standHinweis(veroeffentlicht(lindenhof()), YM, true)).toBeNull();    // ohne Marke
    expect(standHinweis(ohneFreigabe(markiert(lindenhof())), YM, true)).toBeNull();
    expect(standHinweis(veroeffentlicht(markiert(lindenhof()), { stand: 0, zeit: "2026-11-01T08:00:00.000Z" }), YM, true)).toBeNull();
    expect(standHinweis(veroeffentlicht(markiert(lindenhof()), { stand: 3 }), YM, true)).toBe("Version 3");
    expect(standHinweis(veroeffentlicht(markiert(lindenhof()), { stand: 3, zeit: "kaputt" }), YM, true)).toBe("Version 3");
    expect(standHinweis(null, YM, true)).toBeNull();
  });
});

describe("P18-10c ohne Schalter (Notaus): Oberfläche unverändert", () => {
  it("markierter Betrieb mit Version rendert wie ohne Marke; bisherige Texte, kein „Stand vom“/„Version“", async () => {
    vi.resetModules();
    vi.doMock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: false }));
    try {
      const M = await laden();
      expect((await import("../server/lib/entwurfsmodell.mjs")).ENTWURFSMODELL_AN).toBe(false);
      const mit = zeige(M, veroeffentlicht(markiert(lindenhof())));
      const ohne = zeige(M, veroeffentlicht(lindenhof()));
      expect(mit).toEqual(ohne);
      expect(mit.meine).toContain(">freigegeben<");
      expect(mit.plan).toContain("Freigegeben · Stand 2");
      for (const t of Object.values(mit)) { expect(t).not.toContain("Stand vom"); expect(t).not.toContain("Version"); }
      /* Offlineleiste: mit Betrieb und Monat genau wie bisher nur mit der Lage. */
      expect(mit.offline).toBe(renderToStaticMarkup(h(M.SL.Offlineleiste, { lage: { geholt: null } })));
    } finally {
      vi.doUnmock("../server/lib/entwurfsmodell.mjs");
      vi.resetModules();
    }
  });
});

describe("P18-10c mit Schalter (nur in diesem Testprozess)", () => {
  it("Meine Schichten, Mein Plan und Offline-Hinweis zeigen „Stand vom … (Version N)“; ohne Version wie bisher", async () => {
    vi.resetModules();
    vi.doMock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));
    try {
      const M = await laden();
      const an = zeige(M, veroeffentlicht(markiert(lindenhof())));
      expect(an.meine).toContain(`>${TEXT}<`);
      expect(an.meine).not.toContain(">freigegeben<");
      expect(an.plan).toContain(TEXT);
      expect(an.plan).not.toContain("Freigegeben · Stand 2");
      expect(an.offline).toContain(`Veröffentlichter Plan: ${TEXT}.`);
      /* Ohne veröffentlichte Version des Monats: bisheriger Text („Entwurf“), kein Hinweis offline. */
      const leer = zeige(M, ohneFreigabe(markiert(lindenhof())));
      expect(leer.meine).toContain(">Entwurf<");
      expect(leer.plan).toContain("Entwurf");
      expect(leer.offline).not.toContain("Veröffentlichter Plan");
      /* Ohne Marke wie bisher, auch mit Schalter. */
      const alt = zeige(M, veroeffentlicht(lindenhof()));
      expect(alt.meine).toContain(">freigegeben<");
      expect(alt.plan).toContain("Freigegeben · Stand 2");
      expect(alt.offline).not.toContain("Veröffentlichter Plan");
    } finally {
      vi.doUnmock("../server/lib/entwurfsmodell.mjs");
      vi.resetModules();
    }
  });
});
