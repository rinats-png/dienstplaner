/* ==========================================================================
   W203 Teil 2: A-6 „Betriebsrat, Personalrat und MAV unterscheiden“ (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md Z. 35).
   Bestand (Prüfung docs/acc45/A6-VERTRETUNG-ABGLEICH.md): Die Art der Vertretung erfasst der Mitbestimmungsnachweis
   (entwurfsmodell-aktivierung.mjs VERTRETUNGEN); die Rolle heißt fest „Betriebsrat“, ein eigener Name je Betrieb
   (m.rollennamen) ist möglich. Lücke: Ohne eigenen Namen folgte die Anzeige der Rolle nicht der erfassten Vertretung.
   Geschlossen: rollenName nimmt dann die Bezeichnung der Vertretung. Kennung, Rechte und Preis bleiben „betriebsrat“.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { rollenName, vertretungsBezeichnung, vertretungText, MATRIX_STD } from "../src/lib/rollen.js";
import { readFileSync } from "node:fs";
import { VERTRETUNGEN } from "../server/lib/entwurfsmodell-aktivierung.mjs";

const mit = (vertretung, extra = {}) => ({ id: "m1", ...extra,
  einstellungen: { mitbestimmungsnachweis: { stand: 1, vertretung, vereinbarungen: [], am: "2026-12-01T08:00:00.000Z", von: "p1" } } });

describe("A-6 Vertretungsart in der Anzeige der Rolle", () => {
  it("V1 Bezeichnung je erfasster Art; ohne Nachweis, „keine“ oder unbekannt: keine", () => {
    expect(VERTRETUNGEN).toEqual(["betriebsrat", "personalrat", "mav", "keine"]);
    expect(vertretungsBezeichnung(mit("betriebsrat"))).toBe("Betriebsrat");
    expect(vertretungsBezeichnung(mit("personalrat"))).toBe("Personalrat");
    expect(vertretungsBezeichnung(mit("mav"))).toBe("Mitarbeitervertretung");
    for (const m of [mit("keine"), mit("xyz"), { id: "m" }, null, { einstellungen: { mitbestimmungsnachweis: "kaputt" } }])
      expect(vertretungsBezeichnung(m), JSON.stringify(m)).toBe(null);
  });
  it("V2 rollenName: eigener Name des Betriebs vor der erfassten Vertretung vor der Vorgabe", () => {
    expect(rollenName(mit("personalrat"), "betriebsrat")).toBe("Personalrat");
    expect(rollenName(mit("mav"), "betriebsrat")).toBe("Mitarbeitervertretung");
    expect(rollenName(mit("keine"), "betriebsrat")).toBe("Betriebsrat");
    expect(rollenName({ id: "m" }, "betriebsrat")).toBe("Betriebsrat");
    expect(rollenName(mit("mav", { rollennamen: { betriebsrat: "MAV Haus Nord" } }), "betriebsrat")).toBe("MAV Haus Nord");
  });
  it("V3 nur die Anzeige: andere Rollen unberührt, Rechte der Rolle unverändert", () => {
    expect(rollenName(mit("personalrat"), "planer")).toBe("Planer");
    expect(MATRIX_STD.betriebsrat).toEqual(["plan.view.own", "plan.view.unit", "plan.view.all", "staff.view", "audit.view", "export.data"]);
  });
});

describe("A-6 Rollenname in festen Texten (Koordinator 05.12.: keine Textentscheidung nötig)", () => {
  it("V4 vertretungText ersetzt nur die Rollenformen; Sätze über alle drei Arten bleiben", () => {
    const T = ["Auswertung (Betriebsrat)", "Pause des Betriebsrats aktiv", "Der Betriebsrat kann pausieren.", "Pausiert der Betriebsrat, bleibt es aus.",
      "Gibt es einen Betriebsrat, Personalrat oder eine Mitarbeitervertretung?"];
    expect(T.map((t) => vertretungText(t, mit("personalrat")))).toEqual(["Auswertung (Personalrat)", "Pause des Personalrats aktiv",
      "Der Personalrat kann pausieren.", "Pausiert der Personalrat, bleibt es aus.", T[4]]);
    expect(T.map((t) => vertretungText(t, mit("mav")))).toEqual(["Auswertung (Mitarbeitervertretung)", "Pause der Mitarbeitervertretung aktiv",
      "Die Mitarbeitervertretung kann pausieren.", "Pausiert die Mitarbeitervertretung, bleibt es aus.", T[4]]);
    expect(T.map((t) => vertretungText(t, mit("keine")))).toEqual(T);
    expect(T.map((t) => vertretungText(t, { id: "m" }))).toEqual(T);
    expect(vertretungText("Pause des Betriebsrats aktiv", mit("mav", { rollennamen: { betriebsrat: "MAV Nord" } })))
      .toBe("Pause der Vertretung „MAV Nord“ aktiv");
  });
  it("V5 eingebunden: Navigation (App.jsx), KI-Grundlagen und KI-Steuerung nutzen vertretungText bzw. rollenName", () => {
    const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
    expect(app).toMatch(/vertretungText\(label, sitz\.mandant\)/);
    const kg = readFileSync(new URL("../src/komponenten/ki-grundlagen.jsx", import.meta.url), "utf8");
    expect(kg).toMatch(/vertretungText\(/);
    const ks = readFileSync(new URL("../src/ansichten/ki-steuerung.jsx", import.meta.url), "utf8");
    expect(ks).toMatch(/vertretungText\(/);
  });
  it("V6 Opus W203: eigene Rollennamen mit $&, $' oder $$ werden wörtlich eingesetzt (Ersetzungsfunktion, kein Ersetzungsmuster)", () => {
    for (const name of ["Rat $& Nord", "Rat $' Süd", "Rat $$ West", "Rat $1 Ost"]) {
      const m = mit("keine", { rollennamen: { betriebsrat: name } });
      expect(vertretungText("Auswertung (Betriebsrat)", m)).toBe(`Auswertung (${name})`);
      expect(vertretungText("Pause des Betriebsrats", m)).toBe(`Pause der Vertretung „${name}“`);
      expect(vertretungText("Der Betriebsrat liest.", m)).toBe(`Die Vertretung „${name}“ liest.`);
    }
  });
  it("V7 Opus W203: das Protokoll der Steuerung bleibt im Wortlaut (keine Umschreibung historischer Einträge)", () => {
    const kg = readFileSync(new URL("../src/komponenten/ki-grundlagen.jsx", import.meta.url), "utf8");
    expect(kg).toContain("{z.protokoll.map((x, i) => <li key={i}>{x.datum}: {x.text} ({x.rolle})</li>)}");
    expect(kg).not.toMatch(/vt\(x\.text\)|vt\(`\(\$\{x\.rolle\}\)`\)/);
  });
});
