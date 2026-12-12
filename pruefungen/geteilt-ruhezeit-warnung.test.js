/* ==========================================================================
   Geteilter Dienst: Beim Einteilen sieht die Leitung die unterschrittene Ruhezeit (ab dem zweiten Abschnitt) als reine
   WARNUNG — auf den Wegen ohne Warndialog (Tagesfenster, Personaleinsatz, Mehrfachauswahl, Tausch, Vergabe …). Die
   Einteilungsprüfung selbst meldet hier nichts (sie rechnet ab dem ersten Abschnitt) und bleibt unverändert: nichts
   sperrt, nichts verlangt eine Bestätigung (12.12.2026).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ruheWarnungen, mitRuheWarnung } from "../src/lib/ruhewarnung.js";
import { befundeFuerEinteilung } from "../src/lib/fachlogik.js";
import { RuheWarnung } from "../src/app/ruhewarnung.jsx";

const G = { id: "GZ", name: "Geteilt", kurz: "GT", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "17:00", ende: "22:00" } };
const F = { id: "FZ", name: "Früh", kurz: "FZ", start: "06:00", ende: "12:00", pause: 0 };
const S = { id: "SP", name: "Spät", kurz: "SP", start: "14:00", ende: "22:00", pause: 0 };
const VOR = "2026-12-08", TAG = "2026-12-09";
const p = { id: "p1", vorname: "V", nachname: "N", wochenstunden: 40, qualifikationen: [], bereich: "e1" };
const q = { ...p, id: "p2", vorname: "W" };
const betrieb = (abweichungen = { [`p1|${VOR}`]: "GZ" }, extra = {}) => ({
  personen: [p, q], einheiten: [{ id: "e1", name: "E1" }], dienstarten: [G, F, S], abwesenheiten: [], qualifikationen: [], anfragen: [],
  einstellungen: { maxFolge: 6, ruhezeit: 11 }, erfassung: {}, zuschlaege: [], abweichungen, ...extra,
});
const zelle = (d, wert, pid = "p1") => ({ pid, d, wert });

describe("Ruhezeit-Warnung beim geteilten Dienst", () => {
  it("Einteilungsprüfung (12.12.2026, Abschnitt 3): deutliche Warnung der Stufe recht im Warndialog, keine Sperre", () => {
    const r = befundeFuerEinteilung(betrieb(), "p1", TAG, "FZ").befunde.filter((b) => b.art === "ruhezeit");
    expect(r.map((b) => [b.regel, b.stufe, b.sperrt])).toEqual([["ruhezeitGeteilt", "recht", false]]);
  });

  it("warnt in beide Richtungen; 8 h ab dem zweiten Abschnitt", () => {
    const w = ruheWarnungen(betrieb(), [zelle(TAG, "FZ")]);
    expect(w).toHaveLength(1);
    expect(w[0].text).toMatch(/V N: nur 8,0 h Ruhezeit/);
    /* Der geteilte Dienst wird nachträglich vor einen Frühdienst gesetzt. */
    expect(ruheWarnungen(betrieb({ [`p1|${TAG}`]: "FZ" }), [zelle(VOR, "GZ")])).toHaveLength(1);
  });

  it("keine Warnung: genügend Ruhe, ohne zweiten Abschnitt, frei, abwesend", () => {
    expect(ruheWarnungen(betrieb(), [zelle(TAG, "SP")])).toEqual([]);                        // 16 h
    expect(ruheWarnungen(betrieb({ [`p1|${VOR}`]: "SP" }), [zelle(TAG, "FZ")])).toEqual([]); // 8 h: meldet die Prüfung selbst
    expect(ruheWarnungen(betrieb(), [zelle(TAG, "-")])).toEqual([]);
    const krank = betrieb(undefined, { abwesenheiten: [{ id: "a", personId: "p1", art: "krank", von: TAG, bis: TAG }] });
    expect(ruheWarnungen(krank, [zelle(TAG, "FZ")])).toEqual([]);
    expect(ruheWarnungen(krank, [zelle(TAG, "FZ")], { abwesenheitAufheben: true })).toHaveLength(1);
  });

  it("keine Doppelmeldung: was der Warndialog als Ruhezeit derselben Stufe zeigt, entfällt", () => {
    const best = (art, stufe) => ({ eintraege: [{ personId: "p1", datum: TAG, befunde: [{ art, stufe }] }] });
    expect(ruheWarnungen(betrieb(), [zelle(TAG, "FZ")], best("ruhezeit", "recht"))).toEqual([]);
    expect(ruheWarnungen(betrieb(), [zelle(TAG, "FZ")], best("abwesend", "recht"))).toHaveLength(1);
  });

  it("die Aktion läuft unverändert — gleiche Angaben, gleiche Antwort, auch wenn die Warnung scheitert", () => {
    const rufe = [];
    let stand = betrieb(), gezeigt = [];
    const akt = mitRuheWarnung({ setzeAbweichung: (...a) => { rufe.push(a); return "ok"; } }, () => stand, (f) => { gezeigt = f(gezeigt); });
    expect(akt.setzeAbweichung("p1", TAG, "FZ")).toBe("ok");
    expect(rufe).toEqual([["p1", TAG, "FZ"]]);
    expect(gezeigt).toHaveLength(1);
    akt.setzeAbweichung("p1", TAG, "-");                  // Zelle geändert: die alte Warnung verschwindet
    expect(gezeigt).toEqual([]);
    stand = null;
    expect(akt.setzeAbweichung("p1", TAG, "FZ")).toBe("ok");
    expect(rufe).toHaveLength(3);
  });

  it("„Rückgängig“ räumt die Warnung weg; die Aktion läuft weiter", () => {
    let gezeigt = [], zurueckgenommen = 0;
    const akt = mitRuheWarnung({ setzeAbweichung: () => {}, zurueck: () => { zurueckgenommen += 1; return "zurück"; } }, () => betrieb(),
      (f) => { gezeigt = f(gezeigt); });
    akt.setzeAbweichung("p1", TAG, "FZ");
    expect(gezeigt).toHaveLength(1);
    expect(akt.zurueck()).toBe("zurück");
    expect([gezeigt, zurueckgenommen]).toEqual([[], 1]);
  });

  it("jeder Einteilungsweg: Einspringen, Vergabe, Mehrfach, Tausch, Selbstplanung", () => {
    const tauschAntrag = { id: "t", typ: "tausch", status: "offen", personId: "p2", partnerId: "p1", von: TAG };
    const m = betrieb({ [`p1|${VOR}`]: "GZ", [`p2|${TAG}`]: "FZ" }, {
      anfragen: [tauschAntrag], ausschreibungen: [{ id: "as", datum: TAG, dienstId: "FZ" }],
      selbstplanung: [{ id: "r", eintraege: [{ personId: "p1", datum: TAG, dienstId: "FZ" }] }],
    });
    const wege = [["setzeEinsprung", "p1", TAG, "FZ"], ["vergibSchicht", "as", "p1"], ["mehrfachDienst", ["p1"], TAG, TAG, "FZ"],
      ["tauschZuteilen", "t", "p1"], ["entscheideAntrag", "t", true], ["rundeUebernehmen", "r"]];
    for (const [name, ...args] of wege) {
      let gezeigt = [];
      mitRuheWarnung({ [name]: () => {} }, () => m, (f) => { gezeigt = f(gezeigt); })[name](...args);
      expect(gezeigt, name).toHaveLength(1);
    }
    /* Die Schnellbesetzung zeigt die Ruhezeit selbst (Folgen) und gibt das als 5. Angabe mit. */
    let gezeigt = [];
    mitRuheWarnung({ setzeEinsprung: () => {} }, () => m, (f) => { gezeigt = f(gezeigt); }).setzeEinsprung("p1", TAG, "FZ", undefined, true);
    expect(gezeigt).toEqual([]);
  });

  it("die Anzeige ist reiner Hinweis mit freiwilligem Ausblenden", () => {
    const html = renderToStaticMarkup(h(RuheWarnung, { warnungen: ruheWarnungen(betrieb(), [zelle(TAG, "FZ")]), onClose: () => {} }));
    expect(html).toContain("nur ein Hinweis, nichts ist gesperrt");
    expect(html).toContain("Ausblenden");
    expect(html).not.toMatch(/checkbox|disabled/);
    expect(renderToStaticMarkup(h(RuheWarnung, { warnungen: [] }))).toBe('<div role="status" aria-live="polite"></div>');
  });
});
