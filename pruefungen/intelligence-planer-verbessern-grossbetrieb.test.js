/* ==========================================================================
   „Plan verbessern“ in großen Betrieben: Aufwandsanmeldung, Schutzgrenze und wahre Rückmeldung (nur synthetische Daten).

   G1  Wo die pauschale Anmeldung eine Änderung liefert, bleibt der Lauf, wie er war (Verbrauch und Liste festgehalten).
   G2  Endet sie leer, rechnet der Lauf weiter: keine Lücke in den Übergängen, jede Liste lässt sich am Server nachrechnen.
   G3  Wo die Grenze bleibt: nichts erfunden, offene Konflikte gezählt, sonst `aufwand`.
   G4  Texte: ohne Änderungsliste nie „keine Verbesserung“, wenn nicht alles geprüft wurde (Oberfläche und Gutachten).
   G5  Tauschen/Verschieben nicht (zu Ende) gelaufen: die Konflikte zählen als ungeprüft.
   G6  Angemeldet ist nie weniger als gerechnet.
   G7  Die Schutzgrenze hält: Nachrechnung, Reserve der Schlussprüfung (Aufwand und Planbefunde), Warnung der Rücknahme.

   Aufruf: npx vitest run pruefungen/intelligence-planer-verbessern-grossbetrieb.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

/* Zählt, was die Planprüfung wirklich rechnet (je Stand und Zeitraum einmal, danach Zwischenspeicher), in den Einheiten der Anmeldung. */
const zaehler = vi.hoisted(() => ({ einheiten: 0, gesehen: new WeakMap() }));
vi.mock("../server/lib/engine/befunde.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, pruefen: (m, von, bis) => {
    let s = zaehler.gesehen.get(m);
    if (!s) zaehler.gesehen.set(m, s = new Set());
    if (!s.has(`${von}|${bis}`)) {
      s.add(`${von}|${bis}`);
      zaehler.einheiten += m.personen.length * ((Date.parse(bis) - Date.parse(von)) / 864e5 + 1 + 298);
    }
    return o.pruefen(m, von, bis);
  } };
});

import { planVerbessern, verbesserungNachrechnen, verbessernNeueBefunde } from "../server/lib/engine/planer-verbessern.mjs";
import { planbefundAufwandHoechst } from "../server/lib/engine/einsatz.mjs";
import { verbesserungText } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { verbessernLeerText, VERBESSERN_TEXTE } from "../src/komponenten/planer-verbessern.jsx";

vi.setConfig({ testTimeout: 180000 });
const YM = "2026-12", HEUTE = "2026-12-01";
beforeAll(() => { vi.useFakeTimers({ now: new Date("2026-11-20T10:00:00Z"), toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

/** n Personen, Dienste F/S/N ohne Bedarf; `konflikte` Ruhezeitkonflikte (S am Vortag, F am Tag) an verschiedenen Tagen. */
function betrieb(n, konflikte = 3, ruhezeit = 11) {
  const m = baueLeerenBetrieb({ name: "Testbetrieb Groesse", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.einstellungen.ruhezeit = ruhezeit;
  m.personen = Array.from({ length: n }, (_, i) => ({ id: `tp-${1000 + i}`, vorname: "Test", nachname: `Person${i}`, geburtstag: "1980-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  for (let i = 0; i < konflikte; i++) {
    const d = addDays(`${YM}-07`, i * 7);
    m.abweichungen[`tp-${1000 + i}|${addDays(d, -1)}`] = "S";
    m.abweichungen[`tp-${1000 + i}|${d}`] = "F";
  }
  return m;
}
const lauf = (n, k, r) => { const m = betrieb(n, k, r); return { m, r: planVerbessern(m, YM, { heute: HEUTE }) }; };
const nachrechnen = (m, r) => verbesserungNachrechnen(m, YM, r.aenderungen.map(({ wirkung, ...x }) => x), { heute: HEUTE });
const summe = (r) => r.aenderungen.length + r.ungeprueft + r.unveraendert + r.mitgeloest;
/** Eine Änderung von Hand (für die Grenze der Nachrechnung, ohne Lauf). */
const eine = () => [{ typ: "ersetzen", datum: `${YM}-07`, dienstId: "F", vonPersonId: "tp-1000", nachPersonId: "tp-1005", grund: "ruhezeit" }];

describe("G1: wo die pauschale Anmeldung liefert, bleibt der Lauf wie er war", () => {
  /* Werte mit dem Stand vor der Änderung erzeugt. */
  it.each([
    [100, 871653, 1, 2],
    [150, 917427, 1, 2],
    [160, 978587, 1, 2],
  ])("%i Personen: Verbrauch und Liste unverändert", (n, verbraucht, aenderungen, ungeprueft) => {
    const { r } = lauf(n);
    expect([r.ok, r.aufwand.verbraucht, r.aenderungen.length, r.konflikte, r.ungeprueft]).toEqual([true, verbraucht, aenderungen, 3, ungeprueft]);
    expect(r.aenderungen[0]).toMatchObject({ datum: "2026-12-07", vonPersonId: "tp-1000" });
  });
});

describe("G2: keine Lücke, jede Liste lässt sich übernehmen", () => {
  it.each([161, 163, 164, 165, 166, 170, 173, 174, 175, 176, 180, 250, 300])("%i Personen: mindestens eine Änderung, am Server nachrechenbar", (n) => {
    const { m, r } = lauf(n);
    expect(r.ok).toBe(true);
    expect(r.aenderungen.length).toBeGreaterThan(0);
    expect(r.aufwand.verbraucht).toBeLessThanOrEqual(r.aufwand.grenze);
    expect(summe(r)).toBe(r.konflikte);
    expect(nachrechnen(m, r)).toMatchObject({ ok: true });
  });
});

describe("G3: die verbleibende Grenze", () => {
  it("450 Personen: Konflikte gezählt, keiner geprüft, keine Änderung", () => {
    const { r } = lauf(450);
    expect(r).toMatchObject({ ok: true, aenderungen: [], konflikte: 3, ungeprueft: 3 });
    expect(r.aufwand.ausgeschoepft).toBe(true);
  });
  it("600 Personen: aufwand", () => {
    expect(lauf(600).r).toMatchObject({ ok: false, grund: "aufwand" });
  });
  it("Ruhezeit über 11 h: der eigene Gesetzesstand wird mit angemeldet (200 Personen: nichts geprüft, nichts behauptet)", () => {
    const { r } = lauf(200, 3, 12);
    expect(r).toMatchObject({ ok: true, aenderungen: [], konflikte: 3, ungeprueft: 3 });
  });
});

describe("G4: wahre Rückmeldung ohne Änderungsliste", () => {
  const text = (d) => verbessernLeerText(d);
  it("nichts, ein Teil, Grenze ohne offene Konflikte; Einzahl und Mehrzahl", () => {
    expect(text({ konflikte: 3, ungeprueft: 3 })).toContain("Keiner der 3 gefundenen Konflikte wurde vollständig geprüft");
    expect(text({ konflikte: 1, ungeprueft: 1 })).toContain("Der gefundene Konflikt wurde nicht vollständig geprüft");
    expect(text({ konflikte: 7, ungeprueft: 2, konflikteAbgeschnitten: 1 })).toContain("3 von 7 gefundenen Konflikten wurden nicht vollständig geprüft");
    expect(text({ konflikte: 2, ungeprueft: 1 })).toContain("1 von 2 gefundenen Konflikten wurde nicht vollständig geprüft");
    expect(text({ konflikte: 2, ungeprueft: 0, aufwand: { ausgeschoepft: true } })).toContain("an eine Rechengrenze gestoßen");
    for (const d of [{ konflikte: 3, ungeprueft: 3 }, { konflikte: 2, ungeprueft: 1 }, { konflikte: 2, aufwand: { ausgeschoepft: true } }]) {
      expect(text(d)).not.toContain("keine Verbesserung gefunden");
      expect(text(d)).not.toContain("Bei den übrigen");
    }
  });
  it("ohne Konflikte oder nach vollständiger Prüfung der gewohnte Satz", () => {
    for (const d of [{ konflikte: 0, aufwand: { ausgeschoepft: false } }, { konflikte: 0, aufwand: { ausgeschoepft: true } }, { konflikte: 2, ungeprueft: 0 }, {}])
      expect(text(d)).toBe(VERBESSERN_TEXTE.keiner);
  });
  it("Gutachten: „findet keine Änderung“ nur nach vollständiger Prüfung", () => {
    const m = betrieb(5, 1);
    const satz = (mehr) => mitTagesdatum(HEUTE, () => verbesserungText(m, YM, { aenderungen: [], ungeprueft: 0, konflikteAbgeschnitten: 0, aufwand: { ausgeschoepft: false }, ...mehr })).saetze.join(" ");
    expect(satz({})).toContain("findet keine Änderung");
    expect(satz({ ungeprueft: 1 })).not.toContain("findet keine Änderung");
    expect(satz({ ungeprueft: 1 })).toContain("hat aber nicht alles geprüft");
  });
});

describe("G5: Tauschen/Verschieben nicht zu Ende gelaufen", () => {
  it("nur per Tausch lösbar: reicht die Grenze nicht für den zweiten Durchgang, zählt der Konflikt als ungeprüft", () => {
    /* Alle übrigen haben am Konflikttag einen Dienst: Ersetzen geht nicht. */
    const m = betrieb(6, 1);
    for (let i = 1; i < 6; i++) m.abweichungen[`tp-${1000 + i}|${YM}-07`] = "S";
    const voll = planVerbessern(m, YM, { heute: HEUTE });
    expect(voll.aenderungen.map((a) => a.typ)).toEqual(["tauschen"]);
    let leer = 0;
    for (let aufwand = 0; aufwand <= voll.aufwand.verbraucht; aufwand += 500) {
      const r = planVerbessern(m, YM, { heute: HEUTE, aufwand });
      if (!r.ok || r.aenderungen.length) continue;
      leer++;
      expect([aufwand, r.ungeprueft, r.unveraendert]).toEqual([aufwand, 1, 0]);
    }
    expect(leer).toBeGreaterThan(0);
  });
});

describe("G6: angemeldet ist nie weniger als gerechnet", () => {
  it.each([[100, 11], [165, 11], [250, 11], [300, 11], [100, 12], [150, 12], [200, 12], [450, 11]])("%i Personen, Ruhezeit %i", (n, ruhe) => {
    zaehler.einheiten = 0;
    const { r } = lauf(n, 3, ruhe);
    expect(zaehler.einheiten).toBeGreaterThan(0);
    expect(zaehler.einheiten).toBeLessThanOrEqual(r.aufwand.verbraucht);
  });
  it("Nachrechnung: die Verteilung zählt zur Grenze — passt sie nicht mehr, bleibt sie unbewertet", () => {
    const mit = (n) => {
      const m = betrieb(n, 1);
      const vt = (id, maxAbweichung) => ({ id, name: id, regelart: "verteilungsregel", parameter: { groesse: "nachtdienste", maxAbweichung },
        geltung: { art: "betrieb" }, staerke: "soll", prioritaet: 1, status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat" });
      m.vorgaben = [vt("vt-1", 1), vt("vt-2", 2)];
      return verbesserungNachrechnen(m, YM, eine(), { heute: HEUTE });
    };
    const passt = mit(500), eng = mit(650);
    expect([passt.ok, eng.ok]).toEqual([true, true]);
    expect(passt.nichtBewertet).not.toContain("verteilung");
    expect(eng.nichtBewertet).toContain("verteilung");
  });
});

describe("G7: die Schutzgrenze hält", () => {
  it("Nachrechnung: eine Änderung bis knapp unter die Grenze, darüber aufwand", () => {
    expect(verbesserungNachrechnen(betrieb(690, 1), YM, eine(), { heute: HEUTE })).toMatchObject({ ok: true });
    expect(verbesserungNachrechnen(betrieb(720, 1), YM, eine(), { heute: HEUTE })).toEqual({ ok: false, grund: "aufwand" });
  });
  it("Reserve: an jeder Stelle der Grenze bleibt Platz für die Schlussprüfung der gefundenen Änderung", () => {
    const m = betrieb(250, 1);
    const mitGrenze = (aufwand) => planVerbessern(m, YM, { heute: HEUTE, aufwand });
    /* Kleinste Grenze, bei der die Änderung entsteht (Halbieren); knapp darunter darf nichts scheitern, nur fehlen. */
    let unten = 500000, oben = 1000000;
    expect(mitGrenze(oben).aenderungen).toHaveLength(1);
    while (oben - unten > 1) { const mitte = (oben + unten) >> 1; if (mitGrenze(mitte).aenderungen?.length) oben = mitte; else unten = mitte; }
    for (const aufwand of [oben, oben + 1, oben - 1, oben - 300, oben - 900]) {
      const r = mitGrenze(aufwand);
      expect([aufwand, r.ok, r.grund]).toEqual([aufwand, true, undefined]);
      expect(r.aufwand.verbraucht).toBeLessThanOrEqual(aufwand);
    }
  });
  it("Reserve der Planbefunde: an keiner Grenze wird eine gefundene Liste als unstimmig verworfen", () => {
    const m = betrieb(5, 1);
    const voll = planVerbessern(m, YM, { heute: HEUTE });
    expect(voll.aenderungen).toHaveLength(1);
    const H = planbefundAufwandHoechst(m, 2026);
    let mit = 0;
    for (let planbefundAufwand = 0; planbefundAufwand <= voll.aufwand.planbefund.verbraucht + 2 * H; planbefundAufwand += H / 2) {
      const r = planVerbessern(m, YM, { heute: HEUTE, planbefundAufwand });
      expect([planbefundAufwand / H, r.ok, r.pruefung]).toEqual([planbefundAufwand / H, true, undefined]);
      expect(r.aufwand.planbefund.verbraucht).toBeLessThanOrEqual(planbefundAufwand);
      mit += r.aenderungen.length;
    }
    expect(mit).toBeGreaterThan(0);
  });
  it("Warnung der Rücknahme: über dem Aufwandsbudget nicht bewertbar", () => {
    const paare = [{ datum: `${YM}-07`, dienstId: "F", wiederPersonId: "tp-1000", freiPersonId: "tp-1005" }];
    const warnung = (ruhe) => { const m = betrieb(900, 1, ruhe); return verbessernNeueBefunde(m, structuredClone(m), paare, { heute: HEUTE }); };
    expect(warnung(11)).not.toBeNull();
    expect(warnung(12)).toBeNull();
  });
});
