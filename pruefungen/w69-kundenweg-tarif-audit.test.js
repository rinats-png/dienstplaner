/* W69-KUNDENWEG-TARIF-AUDIT: Verifiziert Tarif-/Z5-/Preisversions-Konsistenz und behobene UI-/A11y-/Doppel-Submit-Lücken. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { BetreiberTarife } from "../src/ansichten/betreiber-tarife.jsx";
import { Mandantenrechner } from "../src/ansichten/mandantenrechner.jsx";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";
import { Pakete } from "../src/ansichten/pakete.jsx";
import { paketZustand } from "../server/lib/paketstand.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_1219 } from "../server/lib/preise.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { VERSION } from "../src/migration.js";

const WURZEL = resolve(import.meta.dirname, "..");

const mandantBasis = (extra = {}) => ({
  id: "m1",
  name: "Audit Betrieb GmbH",
  branche: "sicherheit",
  status: "aktiv",
  seit: "2026-01-01",
  kontakt: "kontakt@example.invalid",
  anschrift: "Musterstraße 1\n12345 Teststadt",
  tarif: "enterprise",
  preisversion: AKTUELLE_PREISVERSION,
  preisversionZustimmungen: [],
  rabattGrund: 0,
  pakete: [],
  paketZustimmungen: [],
  paketGrundlage: [],
  preisgestaltung: {},
  standorte: [{ id: "s1", name: "Standort A" }],
  einheiten: [{ id: "e1", name: "Einheit 1", standortId: "s1", versatzTage: 0 }],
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

const dbMit = (mandanten, rechnungen = []) => ({
  version: VERSION,
  stand: 1,
  betreiber: { ...BETREIBER_LEER, firma: "Audit Betreiber GmbH" },
  tarife: [],
  protokoll: [],
  rechnungen,
  mandanten,
});

describe("W69-KUNDENWEG-TARIF-AUDIT", () => {
  it("alle 4 Branchenpakete sind auf Zustand 5 (buchbar)", () => {
    for (const id of ["sicherheit", "pflege", "klinik", "industrie"]) {
      expect(paketZustand(id), id).toBe(5);
    }
  });

  it("BetreiberTarife zeigt aktive Preisversion 2026-12-21 mit Bestandsschutz historischer Versionen", () => {
    const html = renderToStaticMarkup(h(BetreiberTarife, { db: dbMit([]) }));
    expect(html).toContain(`Preisversion ${AKTUELLE_PREISVERSION}`);
    expect(html).toContain("Historische Preisversionen (Bestandsschutz)");
    expect(html).toContain("89,00");
    expect(html).toContain("249,00");
    expect(html).toContain("599,00");
    expect(html).toContain("999,00");
    expect(html).toContain("1.299,00");
    expect(html).toContain("2 Branchenpakete nach Wahl inklusive");
    expect(html).toContain("3 Branchenpakete nach Wahl inklusive");
    expect(html).not.toContain("TODO_BETREIBERAUFTRAG_2026_12_19");
  });

  it("Mandantenrechner hat aria-live, aktuelle Preisversion und keinen veralteten Quelltext-Verweis", () => {
    const html = renderToStaticMarkup(h(Mandantenrechner, { db: dbMit([]) }));
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(`Preisversion ${AKTUELLE_PREISVERSION}`);
    expect(html).toContain(PREISVERSION_1219);
    expect(html).not.toContain("src/standorte.js");
    const quelle = readFileSync(join(WURZEL, "src/ansichten/mandantenrechner.jsx"), "utf8");
    expect(quelle).toContain("Number.isFinite(wert)");
    expect(quelle).toContain('role="status"');
  });

  it("BetreiberDetail zeigt bei >= 2 Rechnungen nur ein Umsatzdiagramm (kein Duplikat)", () => {
    const m = mandantBasis();
    const rechnungen = [
      { nummer: "R-2026-01", mandantId: "m1", monat: "2026-10", zeitraum: "10/2026", personen: 1, brutto: 355.81 },
      { nummer: "R-2026-02", mandantId: "m1", monat: "2026-11", zeitraum: "11/2026", personen: 1, brutto: 355.81 },
    ];
    const html = renderToStaticMarkup(h(BetreiberDetail, {
      db: dbMit([m], rechnungen), akt: {}, mandantId: "m1", zurueck: () => {}, ym: "2026-12",
    }));
    expect(html).toContain("Umsatzverlauf");
    expect(html).not.toContain("Umsatzentwicklung");
  });

  it("Pakete zeigt einen klaren Leerzustand ohne Mandanten", () => {
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit([]), akt: {} }));
    expect(html).toContain("Kein Betrieb ausgewählt.");
  });

  it("Kundenweg-Freigabesperren bleiben ehrlich geschlossen und VerifizierenSeite schützt gegen Doppel-Submit", () => {
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    const kontoQuelle = readFileSync(join(WURZEL, "src/konto.jsx"), "utf8");
    expect(kontoQuelle).toMatch(/const bestaetigen = async \(\) => \{\s*if \(laeuft\) return;/);
  });
});
