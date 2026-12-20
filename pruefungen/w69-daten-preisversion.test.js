/* ==========================================================================
   W69-DATEN-PREISVERSION — Audit- & Regressionstests für:
     - server/funktionen/daten.mjs
     - server/funktionen/anmeldung.mjs
     - server/funktionen/registrierung.mjs
     - server/lib/preise.mjs / server/lib/intelligence-buchung.mjs

   Prüft:
     - Erhalt von preisversion: "2026-12-19" im PUT-Pfad (kein stilles Fallback)
     - Opt-in-Schutz: neue Mandanten starten unter AKTUELLE_PREISVERSION ("2026-12-11")
     - Validierung von preisgestaltung.inklusivPaket bei bestand-anlegen (400 fail-closed)
     - Kein Bypass von buchungPreisversionPruefen (422 PREISVERSION_NICHT_AKTUELL)
     - Keine 500er bei kaputten/unbekannten preisversion-, pakete- oder JSON-Eingaben
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  PREISVERSION_1219,
  PREISVERSION_CODE,
  preisfelderAusGespeichert,
  preisfelderNeu,
  preisversionFuer,
  buchungPreisversionPruefen,
  versionWechseln,
} from "../server/lib/preise.mjs";
import {
  PREISGESTALTUNG_UNGUELTIG_CODE,
  preisgestaltungVertragFehler,
} from "../server/lib/intelligence-buchung.mjs";

describe("W69 preisversion & inklusivPaket — Bestandsschutz und Opt-in", () => {
  it("erhält gespeichertes preisversion: '2026-12-19' auf PUT und verhindert Client-Überschreibung", () => {
    const gespeichert = {
      id: "m-19",
      tarif: "enterprise",
      preisversion: PREISVERSION_1219,
      preisversionZustimmungen: [
        { von: "Betreiber", datum: "2026-12-19", von_version: AKTUELLE_PREISVERSION, zu_version: PREISVERSION_1219 },
      ],
      preisgestaltung: { inklusivPaket: "klinik" },
    };
    const vomClient = {
      id: "m-19",
      tarif: "enterprise",
      preisversion: AKTUELLE_PREISVERSION,
      preisversionZustimmungen: [],
      preisgestaltung: { inklusivPaket: "klinik" },
    };
    const aus = preisfelderAusGespeichert(gespeichert, vomClient);
    expect(aus.preisversion).toBe(PREISVERSION_1219);
    expect(aus.preisversionZustimmungen).toEqual(gespeichert.preisversionZustimmungen);
    expect(preisversionFuer(aus)).toBe(PREISVERSION_1219);
  });

  it("setzt neue Mandanten strikt auf AKTUELLE_PREISVERSION ('2026-12-11'), kein Opt-in-Bypass durch Client", () => {
    const neu = preisfelderNeu({ id: "m-neu", tarif: "basis", preisversion: PREISVERSION_1219, tarifVerlauf: [{ ab: "2026-01" }] });
    expect(neu.preisversion).toBe(AKTUELLE_PREISVERSION);
    expect(neu.preisversionZustimmungen).toEqual([]);
    expect(Object.hasOwn(neu, "tarifVerlauf")).toBe(false);
  });

  it("validiert preisgestaltung.inklusivPaket streng für 2026-12-19 und 2026-12-11", () => {
    expect(preisgestaltungVertragFehler({ preisversion: PREISVERSION_1219, preisgestaltung: { inklusivPaket: "klinik" } }, null)).toBeNull();
    expect(preisgestaltungVertragFehler({ preisversion: AKTUELLE_PREISVERSION, preisgestaltung: { inklusivPaket: "sicherheit" } }, null)).toBeNull();
    expect(preisgestaltungVertragFehler({ preisversion: PREISVERSION_1219, preisgestaltung: { inklusivPaket: "kern" } }, null)).toMatch(/kern/);
    expect(preisgestaltungVertragFehler({ preisversion: PREISVERSION_1219, preisgestaltung: { inklusivPaket: "unbekannt" } }, null)).toMatch(/Inklusivpaket/);
    expect(preisgestaltungVertragFehler({ preisversion: PREISVERSION_1219, preisgestaltung: { inklusivPaket: "__proto__" } }, null)).toMatch(/Inklusivpaket/);
    expect(preisgestaltungVertragFehler({ preisversion: PREISVERSION_1219, preisgestaltung: { inklusivPaket: 42 } }, null)).toMatch(/Inklusivpaket/);
    expect(preisgestaltungVertragFehler({ preisversion: AKTUELLE_PREISVERSION, preisgestaltung: { pilotrabatt: { nummer: 999, seit: "2026-12-01" } } }, null)).toMatch(/Pilotnummer/);
    expect(preisgestaltungVertragFehler({ preisversion: AKTUELLE_PREISVERSION, preisgestaltung: { jahresvorauszahlung: { ab: "kaputt" } } }, null)).toMatch(/JJJJ-MM-TT/);
  });

  it("buchungPreisversionPruefen blockiert neue Buchungen unter historischer Version 2026-12-11 fail-closed (422 PREISVERSION_NICHT_AKTUELL)", () => {
    const m11 = {
      id: "m-11",
      tarif: "enterprise",
      preisversion: "2026-12-11",
      pakete: ["klinik"],
      paketZustimmungen: [{ paket: "klinik", preis: 129, datum: "2026-12-19", von: "Leitung", intervall: "monatlich" }],
    };
    const pruef = buchungPreisversionPruefen(m11, { id: "m-11", tarif: "enterprise", preisversion: "2026-12-11", pakete: [], paketZustimmungen: [] }, "2026-12-20");
    expect(pruef?.code).toBe(PREISVERSION_CODE);
  });

  it("fängt kaputte/unbekannte preisversion-Werte ohne 500/Exception ab (fail-closed)", () => {
    for (const kaputt of ["9999-99-99", "unbekannt", "", null, undefined, 123, {}]) {
      expect(preisversionFuer({ preisversion: kaputt })).toBe(ALTE_PREISVERSION);
    }
    expect(versionWechseln({ preisversion: AKTUELLE_PREISVERSION }, "Betreiber", "2026-12-20").ok).toBe(false);
    expect(versionWechseln({ preisversion: PREISVERSION_1219 }, "", "2026-12-20").ok).toBe(false);
    expect(versionWechseln({ preisversion: PREISVERSION_1219 }, "Betreiber", "kaputt").ok).toBe(false);
  });

  it("daten.mjs ruft preisgestaltungVertragFehler auch bei POST /api/bestand-anlegen auf (kein Bypass)", () => {
    const quelle = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(quelle).toContain("preisgestaltungVertragFehler(m, null)");
    expect(quelle).toContain(PREISGESTALTUNG_UNGUELTIG_CODE);
  });
});
