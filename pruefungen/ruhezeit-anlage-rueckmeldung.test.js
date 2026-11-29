/* ==========================================================================
   RUHEZEIT BEI DER BETREIBER-ANLAGE (WP-22, Review zu #635): Rückmeldung VOR dem Anlegen
   Der Server weist einen neuen Betrieb mit Ruhezeit außerhalb 11–24 h ab (422). Damit nie ein abgewiesener Bestand in
   der Speicher-Warteschlange liegt, prüft akt.neuerMandant mit derselben Regel, bevor der Betrieb entsteht.
   A1 ungültig (10, 25, "abc", "", 0, NaN, null) → kein upd, klare Meldung ("Betrieb nicht angelegt", Mindestruhezeit)
   A2 gültig (11, 12,5, 24, Feld fehlt) → Betrieb angelegt, Ruhezeit wie eingegeben (Fehlt → 11)
   A3 jede Anlage-Vorlage (Modelle) liefert 11–24 (Vorgabe der Maske 11)
   Aufruf: npx vitest run pruefungen/ruhezeit-anlage-rueckmeldung.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { aktionenBetreiber } from "../src/app/aktionen/betreiber.js";
import { baueAusAnlage, anlageRuhezeitFehler } from "../src/lib/mandant-anlage.js";
import { MODELLE } from "../src/lib/fachlogik.js";

const maske = (extra = {}) => ({ name: "Testbetrieb", branche: "sicherheit", einheitLabel: "Schichtgruppe", tarif: "pro",
  status: "test", testTage: 90, standorte: [{ name: "Hauptstandort", land: "HE", radius: 200 }], wochenstunden: 40,
  ruhezeit: 11, maxFolge: 6, ausgleichGrenze: 40, modellId: "vier-x-vier-entzerrt", gruppen: 4, dienstarten: [],
  qualifikationen: [], ...extra });
const lauf = (f) => {
  const meldungen = []; let stand = { mandanten: [], log: [] };
  const akt = aktionenBetreiber({ bLog: (s) => s, db: stand, melde: (t) => meldungen.push(t), setAusgabe() {}, setDetail() {},
    upd: (fn) => { stand = fn(stand); }, ym: "2026-11" });
  akt.neuerMandant(f);
  return { stand, meldungen };
};

describe("Anlage: Ruhezeit-Prüfung vor dem Anlegen", () => {
  it.each([10, 25, "abc", "", 0, NaN, null, 10.9, -1])("A1 ungültig %s: kein Betrieb, klare Meldung", (wert) => {
    const { stand, meldungen } = lauf(maske({ ruhezeit: wert }));
    expect(stand.mandanten).toHaveLength(0);
    expect(meldungen).toHaveLength(1);
    expect(meldungen[0]).toMatch(/Betrieb nicht angelegt/);
    expect(meldungen[0]).toMatch(/Mindestruhezeit/);
    expect(meldungen[0]).toMatch(/11/);
  });
  it.each([11, 12.5, 24])("A2 gültig %s: Betrieb angelegt", (wert) => {
    const { stand } = lauf(maske({ ruhezeit: wert }));
    expect(stand.mandanten).toHaveLength(1);
    expect(stand.mandanten[0].einstellungen.ruhezeit).toBe(wert);
  });
  it("A2 Feld fehlt: Vorgabe 11 h", () => {
    const f = maske(); delete f.ruhezeit;
    expect(lauf(f).stand.mandanten[0].einstellungen.ruhezeit).toBe(11);
  });
  it("A3 jedes Schichtmodell der Anlage setzt eine gültige Ruhezeit", () => {
    for (const mo of MODELLE) {
      const m = baueAusAnlage(maske({ modellId: mo.id, ruhezeit: 11 }));
      expect(anlageRuhezeitFehler({ ruhezeit: m.einstellungen.ruhezeit })).toBeNull();
    }
  });
});
