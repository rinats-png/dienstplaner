/* ==========================================================================
   P18 nach Betreiberentscheidung 04.12.2026 Nr. 4 (W48):
   - Selbstauskunft: die eigenen Entwurfsdaten eindeutig als „unveröffentlicht“ gekennzeichnet (je Zelle und im Hinweis);
     fremde Entwürfe nie, keine Angabe `von`.
   - Planmitteilungen ohne eindeutigen Tages- oder Veröffentlichungsbezug werden im Freigabemodell (Entwurfsmodell
     wirksam) nicht an Beschäftigte zugestellt (zustellregeln.mjs betrifftEntwurf). Dunkel hinter ENTWURFSMODELL_AN.
   Rein, synthetisch.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { auskunftBauen, auskunftQuelleLeitung } from "../server/lib/auskunft.mjs";
import { betrifftEntwurf } from "../server/lib/zustellregeln.mjs";
import { EXPORT_ENTWURFSMODELL } from "../server/lib/sicherungen.mjs";
import { ENTWURFSMODELL_AN } from "../server/lib/entwurfsmodell.mjs";

const YM = "2099-05";
const HEUTE = "2099-05-10";
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", eintritt: "2020-01-01" });
const zelle = (wert, basis) => ({ wert, basis, herkunft: "centric-vorschlag", am: "2099-05-01T08:00:00Z", von: "pl1" });
const betrieb = (markiert = true) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }], zyklus: { tage: ["F", "-"] }, anker: "2099-05-01",
  personen: [person("a1"), person("b1"), person("pl1", "planer"), person("l1", "leitung")], abweichungen: {}, abwesenheiten: [],
  einstellungen: markiert ? { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } } : {},
  freigaben: { [YM]: { stand: 1, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
  veroeffentlichung: { [YM]: { version: 2, inhalt: `sha256:${"a".repeat(64)}`, am: "2099-05-01T08:00:00Z", von: "pl1", art: "veroeffentlichung", verlauf: [] } },
  entwuerfe: { [YM]: { status: "offen", basisVersion: 2, entwurf: `sha256:${"b".repeat(64)}`, geaendertAm: "2099-05-01T08:00:00Z", zurPruefung: null } },
  entwurfAbweichungen: { "a1|2099-05-20": zelle("-", "F"), "a1|2099-05-22": zelle(null, "-"), "b1|2099-05-21": zelle("F", "-") } });
const bau = (m, pid, umfang = "selbst") => auskunftBauen(m, m.personen.find((p) => p.id === pid),
  { raum: "r", erstellt: "2099-05-10T10:00:00.000Z", umfang });

describe("Nr. 4: Selbstauskunft kennzeichnet eigene Entwurfsdaten als „unveröffentlicht“", () => {
  it("jede eigene Entwurfszelle trägt status „unveröffentlicht“; der Hinweis nennt es; fremde Zellen und `von` fehlen", () => {
    const a = bau(betrieb(), "a1");
    expect(a.entwurfszellen.map((z) => z.datum)).toEqual(["2099-05-20", "2099-05-22"]);
    for (const z of a.entwurfszellen) {
      expect(z.status).toBe("unveröffentlicht");
      expect(z).not.toHaveProperty("von");
    }
    expect(a.entwurfHinweis).toMatch(/^Unveröffentlicht/);
    expect(JSON.stringify(a)).not.toContain("2099-05-21");      // Entwurf einer anderen Person nicht offengelegt
    expect(JSON.stringify(a.entwurfszellen)).not.toMatch(/\bpl1\b/);
  });

  it("Auskunft der Leitung über die Person: dieselbe Kennzeichnung (Lesesicht der Leitung)", () => {
    const roh = betrieb();
    const sicht = { ...roh };
    for (const f of EXPORT_ENTWURFSMODELL) delete sicht[f];
    const q = auskunftQuelleLeitung(sicht, roh, { rolle: "leitung", person: "l1", mandantId: "m1" }, true);
    const a = auskunftBauen(q, q.personen.find((p) => p.id === "a1"), { raum: "r", erstellt: "2099-05-10T10:00:00.000Z", umfang: "leitung" });
    expect(a.entwurfszellen.length).toBeGreaterThan(0);
    for (const z of a.entwurfszellen) expect(z.status).toBe("unveröffentlicht");
  });

  it("ohne Entwurfszellen: keine Felder (keine Änderung bei aus)", () => {
    const m = { ...betrieb(), entwurfAbweichungen: {} };
    expect("entwurfszellen" in bau(m, "a1")).toBe(false);
    expect("entwurfHinweis" in bau(m, "a1")).toBe(false);
  });
});

describe("Nr. 4: Planmitteilungen ohne Tages- oder Veröffentlichungsbezug im Freigabemodell zurückhalten", () => {
  const m = betrieb();
  const [a1, , pl1, l1] = m.personen;
  const plan = (x = {}) => ({ id: "n1", personId: "a1", art: "planGeaendert", titel: "Dienstplan geändert", text: "…", ...x });

  it("Schalter aus (Parameter false): nichts ändert sich — ohne Tag wird zugestellt; die Vorgabe ist die Konstante (seit 17.12.2026 true)", () => {
    expect(ENTWURFSMODELL_AN).toBe(true);
    expect(betrifftEntwurf(m, plan(), a1, HEUTE, false)).toBe(false);
    expect(betrifftEntwurf(m, plan({ art: "planVorlaeufig" }), a1, HEUTE, false)).toBe(false);
    expect(betrifftEntwurf(m, plan(), a1, HEUTE)).toBe(true);
  });

  it("Entwurfsmodell wirksam: Planmitteilung ohne Tag und ohne Veröffentlichungsbezug an Beschäftigte → zurückgehalten", () => {
    for (const art of ["planGeaendert", "planVorlaeufig", "planBestaetigen", "planFreigegeben"])
      expect(betrifftEntwurf(m, plan({ art }), a1, HEUTE, true), art).toBe(true);
    expect(betrifftEntwurf(m, plan({ art: "aushang", ziel: "plan" }), a1, HEUTE, true)).toBe(true);   // Ziel „Plan“ zählt auch
  });

  it("eindeutiger Veröffentlichungsbezug (veröffentlichte Version des Monats) → zugestellt; erfunden oder unvollständig → zurückgehalten", () => {
    const q = (quelle) => plan({ quelle });
    expect(betrifftEntwurf(m, q({ art: "veroeffentlichung", ym: YM, version: 2, von: "pl1" }), a1, HEUTE, true)).toBe(false);
    expect(betrifftEntwurf(m, q({ art: "sofortaenderung", ym: YM, version: 1, von: "pl1" }), a1, HEUTE, true)).toBe(false);
    expect(betrifftEntwurf(m, q({ art: "veroeffentlichung", ym: YM, version: 3 }), a1, HEUTE, true)).toBe(true);    // nicht veröffentlicht
    expect(betrifftEntwurf(m, q({ art: "veroeffentlichung", ym: "2099-06", version: 1 }), a1, HEUTE, true)).toBe(true);
    expect(betrifftEntwurf(m, q({ art: "veroeffentlichung", ym: YM }), a1, HEUTE, true)).toBe(true);
    expect(betrifftEntwurf(m, q({ art: "veroeffentlichung", ym: YM, version: "2" }), a1, HEUTE, true)).toBe(true);
    expect(betrifftEntwurf(m, q({ art: "einsatzzusage", anfrage: "x" }), a1, HEUTE, true)).toBe(true);
  });

  it("mit Tag gilt die bisherige Entwurfsregel; Planung und Leitung bekommen alles; andere Arten unberührt; unmarkierter Betrieb unberührt", () => {
    expect(betrifftEntwurf(m, plan({ tag: "2099-04-20" }), a1, HEUTE, true)).toBe(false);   // vergangener Tag: kein Entwurfstag
    expect(betrifftEntwurf(m, plan(), pl1, HEUTE, true)).toBe(false);
    expect(betrifftEntwurf(m, plan(), l1, HEUTE, true)).toBe(false);
    expect(betrifftEntwurf(m, plan({ art: "antragEntschieden" }), a1, HEUTE, true)).toBe(false);
    expect(betrifftEntwurf(betrieb(false), plan(), a1, HEUTE, true)).toBe(false);
  });
});
