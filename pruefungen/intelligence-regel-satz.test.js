/* F16 (Satz → Vorschlag einer Vorgabe) und F17 (Widersprüche zwischen Vorgaben): gerechnet, ohne Netz. Synthetische Daten. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { satzUebersetzen, SATZ_MAX } from "../server/lib/regel-satz.mjs";
import { vorgabenKonflikte } from "../server/lib/vorgaben-konflikte.mjs";
import { pruefeVorgabe } from "../server/lib/vorgaben.mjs";
import { RegelSatz, RegelKonflikte } from "../src/komponenten/vorgaben-hilfen.jsx";

const M = {
  dienstarten: [{ id: "d-f", kurz: "F", name: "Frühdienst" }, { id: "d-s", kurz: "S", name: "Spätdienst" }, { id: "d-n", kurz: "N", name: "Nachtdienst" }],
  qualifikationen: [{ id: "q1", kurz: "PFK", name: "Pflegefachkraft" }],
  personen: [{ id: "p1", vorname: "Mira", nachname: "Testfall" }],
};
const ueber = (satz, m = M) => satzUebersetzen(satz, m, "vg-neu");

describe("F16 Regel-Übersetzer", () => {
  it.each([
    ["Nach Nachtdienst kein Frühdienst.", "musterregel", { art: "verbotenFolge", von: ["N"], dann: ["F"] }],
    ["Höchstens drei Nachtdienste in Folge, danach 2 Tage frei", "musterregel", { art: "hoechstensFolge", klassen: ["N"], max: 3, danachFrei: 2 }],
    ["Montag frei nach Nachtdienst am Wochenende", "musterregel", { art: "montagFrei", klassen: ["N"] }],
    ["Samstag und Sonntag zusammen", "blockregel", { wochentage: [5, 6] }],
    ["Mindestens 2 Personen mit Pflegefachkraft je Dienst", "besetzungsregel", { anforderungen: [{ art: "anzahlMit", merkmal: "q1", min: 2 }] }],
    ["Mindestens 3 Personen je Schicht", "besetzungsregel", { anforderungen: [{ art: "anzahl", min: 3 }] }],
    ["Höchstens 6 Nachtschichten im Monat", "zaehlregel", { ereignis: "N", richtung: "hoechstens", grenze: 6, fenster: { art: "kalendermonat" } }],
    ["Mindestens 8 freie Tage pro Monat", "zaehlregel", { ereignis: "frei", richtung: "mindestens", grenze: 8 }],
    ["Maximal 5 Frühdienste pro Woche", "zaehlregel", { ereignis: "F", fenster: { art: "rollierend", laenge: 7, einheit: "tage" } }],
  ])("%s", (satz, regelart, parameter) => {
    const r = ueber(satz);
    expect(r.status, JSON.stringify(r)).toBe("vorschlag");
    expect(r.vorgabe.regelart).toBe(regelart);
    expect(r.vorgabe.parameter).toMatchObject(parameter);
    expect(r.vorgabe.status).toBe("entwurf");
    expect(pruefeVorgabe(r.vorgabe)).toBeNull();
    expect(r.test.ok, JSON.stringify(r.test)).toBe(true);
  });

  it("Stärke aus der Wortwahl", () => {
    expect(ueber("Höchstens 6 Nachtdienste im Monat").vorgabe.staerke).toBe("muss");
    expect(ueber("Es sollen höchstens 6 Nachtdienste im Monat sein").vorgabe.staerke).toBe("soll");
    expect(ueber("Möglichst höchstens 6 Nachtdienste im Monat").vorgabe.staerke).toBe("wunsch");
  });

  it("Gesundheits- und Personenmerkmale sowie Namen werden abgelehnt, ohne den Begriff zu wiederholen", () => {
    for (const satz of ["Wegen Rückenleiden höchstens 2 Nachtdienste im Monat", "Kranke nach Nachtdienst kein Frühdienst",
      "Schwangere höchstens 1 Nachtdienst im Monat", "Mit Attest kein Nachtdienst", "Mira nach Nachtdienst kein Frühdienst", "Frau Beispiel höchstens 2 Nachtdienste im Monat"]) {
      const r = ueber(satz);
      expect(r.status, satz).toBe("abgelehnt");
      expect(JSON.stringify(r)).not.toMatch(/Rückenleiden|Attest|Mira|Beispiel/);
    }
  });

  it("nie eine halb verstandene Regel: Rest im Satz, unbekannte oder mehrdeutige Dienstart, zu lang → Rückfrage", () => {
    for (const satz of ["", "Nach Nachtdienst kein Frühdienst außer dienstags", "Alle sollen zufrieden sein", "Höchstens 2 Bürodienste im Monat",
      "Mindestens zwei freie Wochenenden im Monat", "Mindestens 2 Personen mit Zauberei je Dienst", "x".repeat(SATZ_MAX + 1)])
      expect(ueber(satz).status, satz).toBe("rueckfrage");
    const zwei = { ...M, dienstarten: [...M.dienstarten, { id: "d-n2", kurz: "N2", name: "Nachtschicht" }] };
    expect(ueber("Höchstens 4 Nächte im Monat", zwei).status).toBe("rueckfrage");
  });
});

const Z = (id, ereignis, richtung, grenze, extra = {}) => ({ id, name: id, status: "aktiv", regelart: "zaehlregel",
  parameter: { ereignis, richtung, grenze, fenster: { art: "kalendermonat" } }, geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" }, ...extra });
const konflikte = (...vorgaben) => vorgabenKonflikte({ ...M, vorgaben });

describe("F17 Widersprüche zwischen Vorgaben", () => {
  it("mindestens gegen höchstens; nachgeben muss die schwächere", () => {
    const [k] = konflikte(Z("a", "N", "mindestens", 8), Z("b", "Nachtdienst", "hoechstens", 4, { staerke: "soll" }));
    expect(k.ids).toEqual(["a", "b"]);
    expect(k.nachgeben).toBe("b");
  });
  it("Grundlage geht vor Stärke, Priorität entscheidet zuletzt, Gleichrang bleibt offen", () => {
    expect(konflikte(Z("a", "N", "mindestens", 8, { grundlage: { art: "tarif" }, staerke: "soll" }), Z("b", "N", "hoechstens", 4))[0].nachgeben).toBe("b");
    expect(konflikte(Z("a", "N", "mindestens", 8, { prioritaet: 5 }), Z("b", "N", "hoechstens", 4))[0].nachgeben).toBe("a");
    expect(konflikte(Z("a", "N", "mindestens", 8), Z("b", "N", "hoechstens", 4))[0].nachgeben).toBeNull();
  });
  it("Folgenregel begrenzt die erreichbare Zahl", () => {
    const folge = { id: "f", name: "f", status: "aktiv", regelart: "musterregel", parameter: { art: "hoechstensFolge", klassen: ["N"], max: 2, danachFrei: 2 },
      geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" } };
    /* 31 Tage, Blöcke zu 2+2: höchstens 16. */
    expect(konflikte(Z("a", "N", "mindestens", 16), folge)).toEqual([]);
    expect(konflikte(Z("a", "N", "mindestens", 17), folge)[0].ids).toEqual(["a", "f"]);
  });
  it("Mindestzahlen zusammen größer als der Monat: kleinste Menge", () => {
    const [k] = konflikte(Z("frei", "frei", "mindestens", 20), Z("n", "N", "mindestens", 12), Z("f", "F", "mindestens", 1));
    expect(k.ids).toEqual(["frei", "n"]);
    expect(konflikte(Z("frei", "frei", "mindestens", 19), Z("n", "N", "mindestens", 12))).toEqual([]);
  });
  it("kein Konflikt ohne gemeinsame Geltung, Zeit oder Aktivität", () => {
    const a = Z("a", "N", "mindestens", 8);
    const b = (extra) => Z("b", "N", "hoechstens", 4, extra);
    expect(konflikte(a, b({ status: "inaktiv" }))).toEqual([]);
    expect(konflikte({ ...a, gueltigBis: "2026-01-31" }, b({ gueltigAb: "2026-02-01" }))).toEqual([]);
    expect(konflikte({ ...a, geltung: { art: "einheit", einheiten: ["e1"] } }, b({ geltung: { art: "einheit", einheiten: ["e2"] } }))).toEqual([]);
    expect(konflikte({ ...a, geltung: { art: "einheit", einheiten: ["e1"] } }, b({ geltung: { art: "gruppe", gruppen: ["q1"] } }))).toEqual([]);
    expect(konflikte({ ...a, geltung: { art: "einheit", einheiten: ["e1"] } }, b())).toHaveLength(1);
  });
});

const ki = (...funktionen) => ({ kiSteuerung: { betrieb: { an: true, am: "2026-12-01" }, betriebsratFrage: { antwort: "nein", am: "2026-12-01" },
  funktionen: Object.fromEntries(funktionen.map((f) => [f, { an: true, am: "2026-12-01" }])) } });
const sitz = (rolle, einstellungen) => ({ rolle: "kunde", person: { id: "x", rolle },
  mandant: { ...M, einstellungen, vorgaben: [Z("a", "N", "mindestens", 8), Z("b", "N", "hoechstens", 4)] } });
const satzAnsicht = (s, start) => renderToStaticMarkup(h(RegelSatz, { sitz: s, neueId: () => "vg-neu", onUebernehmen() {}, start }));
const konflikteAnsicht = (s) => renderToStaticMarkup(h(RegelKonflikte, { sitz: s }));

describe("Ansicht", () => {
  it("Vorgabe AUS: nichts", () => {
    expect(satzAnsicht(sitz("leitung", {}))).toBe("");
    expect(konflikteAnsicht(sitz("leitung", {}))).toBe("");
    expect(konflikteAnsicht(sitz("leitung", ki("F16")))).toBe("");
  });
  it("F16 nur für die Leitung, F17 für Leitung und Planung", () => {
    const e = ki("F16", "F17");
    expect(satzAnsicht(sitz("leitung", e), "nach Nachtdienst kein Frühdienst")).toContain("noch nichts gespeichert");
    expect(konflikteAnsicht(sitz("planer", e))).toContain("nicht zugleich erfüllbar");
    expect(satzAnsicht(sitz("planer", e))).toBe("");
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat"]) expect(satzAnsicht(sitz(rolle, e)) + konflikteAnsicht(sitz(rolle, e)), rolle).toBe("");
  });
});
