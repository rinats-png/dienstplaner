/* ==========================================================================
   W33-PAKETE-BILLING-UX — Ehrlicher Abrechnungstext, Pilot-Hinweis und
   Paketkündigung direkt in src/ansichten/pakete.jsx (Konsistenz zu
   BetreiberDetail und BetreiberMandanten).
   ========================================================================== */
// zeit-ok: Uhr fest über vi.useFakeTimers() je Monatsprüfung.
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Pakete } from "../src/ansichten/pakete.jsx";
import { AKTUELLE_PREISVERSION, preisversion } from "../server/lib/preise.mjs";
import { paketZustand } from "../server/lib/paketstand.mjs";
import { BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { VERSION } from "../src/migration.js";

const PREIS = (id) => preisversion(AKTUELLE_PREISVERSION).pakete[id];

const mandant = (extra = {}) => ({
  id: "m1",
  name: "W33 Testbetrieb",
  branche: "industrie",
  status: "aktiv",
  seit: "2026-10-01",
  kontakt: "kontakt@example.invalid",
  anschrift: "Testweg 1\n00000 Prüfstadt",
  tarif: "basis",
  preisversion: AKTUELLE_PREISVERSION,
  preisversionZustimmungen: [],
  rabattGrund: 0,
  pakete: [],
  paketZustimmungen: [],
  paketGrundlage: [],
  preisgestaltung: {},
  standorte: [{ id: "s1", name: "Hauptsitz" }],
  einheiten: [{ id: "e1", name: "Bereich 1", standortId: "s1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [],
  zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] },
  anker: "2026-01-05",
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  nachrichten: [],
  bestaetigungen: [],
  protokoll: [],
  ...extra,
});

const dbMit = (m) => ({
  version: VERSION,
  stand: 1,
  betreiber: { ...BETREIBER_LEER, firma: "W33 Betreiber GmbH" },
  tarife: [],
  protokoll: [],
  rechnungen: [],
  mandanten: [m],
});

const zust = (paket, datum = "2026-11-10") => ({
  paket, datum, preis: PREIS(paket), intervall: "monatlich", von: "Leitung Test",
});

afterEach(() => {
  vi.useRealTimers();
});

describe("W33-PAKETE-BILLING-UX: Pakete-Ansicht", () => {
  it("nennt nie „tagesgenau“ und zeigt ehrlichen Monats-/Monatsende-Abrechnungstext", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(mandant()), akt: {} }));
    expect(html).not.toMatch(/tagesgenau/i);
    expect(html).toContain(
      "Zusätzlich zur Grundgebühr und den Zugängen. Neue Paketbuchungen und Herabstufungen werden ab dem Folgemonat monatlich berechnet; autorisierte Tarif-Upgrades wirken sofort (bei Jahresvorauszahlung anteilig taggenau); Kündigungen wirken zum Monatsende. Im Pilotbetrieb und für noch nicht regulär freigegebene Pakete werden keine Gebühren berechnet."
    );
  });

  it("zeigt bei Z5 + Pilot + gebuchtem Paket „Pilot – freigeschaltet, nicht berechnet.“ unter dem Preis", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    expect(paketZustand("industrie")).toBe(5);
    const m = mandant({
      pakete: ["industrie"],
      preisgestaltung: {
        pilot: { seit: "2026-12-01", von: "Betreiber", grund: "Pilotphase" },
      },
    });
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(m), akt: {} }));
    expect(html).toContain("Pilot – freigeschaltet, nicht berechnet.");
    // Ohne Pilot erscheint der Karten-Hinweis nicht (der allgemeine Infotext „Pilotbetrieb“ unten beschreibt ihn in Anführungszeichen).
    const mOhnePilot = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
    });
    const htmlOhne = renderToStaticMarkup(h(Pakete, { db: dbMit(mOhnePilot), akt: {} }));
    expect(htmlOhne).not.toContain("Pilot – freigeschaltet, nicht berechnet.");
  });

  it("zeigt „Zum Monatsende kündigen“ bei gebuchtem Z5-Paket ohne Kündigung (und nicht ohne Buchung)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const mUngebucht = mandant();
    const htmlUngebucht = renderToStaticMarkup(h(Pakete, { db: dbMit(mUngebucht), akt: {} }));
    expect(htmlUngebucht).not.toContain("Zum Monatsende kündigen");

    const mGebucht = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
    });
    const htmlGebucht = renderToStaticMarkup(h(Pakete, { db: dbMit(mGebucht), akt: {} }));
    expect(htmlGebucht).toContain("Zum Monatsende kündigen");
    expect(htmlGebucht).not.toContain("Kündigung zurücknehmen");
  });

  it("zeigt Status und „Kündigung zurücknehmen“ bei vorgemerkter Kündigung (monat < zum)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const m = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: {
        paketKuendigungen: {
          industrie: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-19" },
        },
      },
    });
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(m), akt: {} }));
    expect(html).toContain("gekündigt zum 2027-01 (aktiv bis 2026-12)");
    expect(html).toContain("Kündigung zurücknehmen");
    expect(html).not.toContain("Zum Monatsende kündigen");
  });

  it("blendet „Kündigung zurücknehmen“ aus, wenn die Kündigung bereits wirksam ist (monat >= zum)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-05T10:00:00Z"));
    const m = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: {
        paketKuendigungen: {
          industrie: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-19" },
        },
      },
    });
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(m), akt: {} }));
    expect(html).toContain("gekündigt zum 2027-01 (aktiv bis 2026-12)");
    expect(html).not.toContain("Kündigung zurücknehmen");
    expect(html).not.toContain("Zum Monatsende kündigen");
  });
});
