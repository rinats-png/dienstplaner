/* ==========================================================================
   E-14 RESTURLAUB-HINWEISE (Betreiberentscheidung 03.12.2026, W8)

   Drei Betriebsmodi in einstellungen.resturlaubHinweise:
   - "bestaetigung" (Vorgabe, auch ohne Angabe): kein stiller Versand beim Öffnen;
     ein Band „N Hinweise fällig – Jetzt verschicken“ für Berechtigte;
   - "automatisch": wie bisher beim Öffnen, mit Schutz vor Mehrfachversand;
   - "aus": nichts wird verschickt, deutlicher Hinweis auf die eigene Pflicht.
   Schalten nur mit org.edit (Wann/Wer vom Server). Der Server verwirft neue
   urlaubVerfaellt-Mitteilungen bei „aus“ und doppelte im selben Jahr; aus Demo-
   und Prüfbetrieben gehen sie nie hinaus (weder Mail noch Push).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { RESTURLAUB_MODI, resturlaubModus as modusServer, resturlaubHinweisNieHinaus } from "../server/lib/resturlaub-hinweise.mjs";
import { resturlaubModus, urlaubshinweisAblauf, RESTURLAUB_AUS_HINWEIS } from "../src/lib/zustellung.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const HEUTE = "2026-12-03";
const person = (id, rolle, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (einstellungen = {}, personen = null) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }],
  dienstarten: [{ id: "F", name: "Früh" }], einstellungen,
  personen: personen || [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter")],
  abweichungen: {}, nachrichten: [] });
const bestand = (m) => ({ version: 9, stand: 1, session: null, mandanten: [m] });
const LT = { rolle: "leitung", person: "l1", betrieb: 0 };
const PL = { rolle: "planer", person: "p1", betrieb: 0 };

function schreibe(g, sitz, aendern) {
  const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, sitz)));
  aendern(gelesen.mandanten[0]);
  const e = zusammenfuehren(g, gelesen, sitz);
  expect(e && !e.verweigert, e && e.verweigert).toBe(true);
  return e.mandanten[0];
}
const hinweis = (pid, id = `n-u-${pid}`) => ({ id, personId: pid, art: "urlaubVerfaellt", titel: "3 Urlaubstage verfallen zum Jahresende",
  text: "Bitte plane deinen Urlaub rechtzeitig ein.", ziel: "meine" });

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`)); });
afterAll(() => { vi.useRealTimers(); });

describe("Modus", () => {
  it("drei Modi, Vorgabe „nach Bestätigung“ (auch bei fehlender oder ungültiger Angabe); Server und Oberfläche gleich", () => {
    expect(RESTURLAUB_MODI).toEqual(["bestaetigung", "automatisch", "aus"]);
    for (const [e, w] of [[{}, "bestaetigung"], [{ resturlaubHinweise: "automatisch" }, "automatisch"],
      [{ resturlaubHinweise: "aus" }, "aus"], [{ resturlaubHinweise: "quatsch" }, "bestaetigung"]]) {
      expect(modusServer(betrieb(e))).toBe(w);
      expect(resturlaubModus(betrieb(e))).toBe(w);
    }
  });
  it("schalten nur mit org.edit (Leitung); Wann und Wer setzt der Server; Ungültiges bleibt beim alten Wert", () => {
    const g = bestand(betrieb());
    const lt = schreibe(g, LT, (m) => { m.einstellungen = { ...m.einstellungen, resturlaubHinweise: "aus", resturlaubHinweiseVon: "x" }; });
    expect(lt.einstellungen).toMatchObject({ resturlaubHinweise: "aus", resturlaubHinweiseVon: "l1" });
    expect(typeof lt.einstellungen.resturlaubHinweiseAm).toBe("string");
    const pl = schreibe(g, PL, (m) => { m.einstellungen = { ...m.einstellungen, resturlaubHinweise: "automatisch" }; });
    expect(modusServer(pl)).toBe("bestaetigung");
    const ungueltig = schreibe(g, LT, (m) => { m.einstellungen = { ...m.einstellungen, resturlaubHinweise: "immer" }; });
    expect(ungueltig.einstellungen.resturlaubHinweise).toBeUndefined();
  });
});

describe("Server: Versandschutz", () => {
  it("„aus“: neue urlaubVerfaellt werden verworfen, die Personenmarke bleibt beim gespeicherten Stand", () => {
    const m = schreibe(bestand(betrieb({ resturlaubHinweise: "aus" })), PL, (mm) => {
      mm.nachrichten.unshift(hinweis("a1"));
      mm.personen = mm.personen.map((p) => (p.id === "a1" ? { ...p, urlaubshinweis: HEUTE } : p));
    });
    expect(m.nachrichten.filter((n) => n.art === "urlaubVerfaellt")).toEqual([]);
    expect(m.personen.find((p) => p.id === "a1").urlaubshinweis).toBeUndefined();
  });
  it("Mehrfachversand: schon in diesem Jahr hingewiesen → die neue Mitteilung wird verworfen; je Person höchstens eine je Speichern", () => {
    const schon = betrieb({ resturlaubHinweise: "automatisch" },
      [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter", { urlaubshinweis: "2026-10-01" }), person("a2", "mitarbeiter")]);
    const m = schreibe(bestand(schon), PL, (mm) => {
      mm.nachrichten.unshift(hinweis("a1"), hinweis("a2", "n-u-a2-1"), hinweis("a2", "n-u-a2-2"));
    });
    const u = m.nachrichten.filter((n) => n.art === "urlaubVerfaellt");
    expect(u.map((n) => n.id)).toEqual(["n-u-a2-1"]);
  });
  it("im Vorjahr hingewiesen: der neue Hinweis bleibt", () => {
    const vorjahr = betrieb({}, [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter", { urlaubshinweis: "2025-10-01" })]);
    const m = schreibe(bestand(vorjahr), PL, (mm) => { mm.nachrichten.unshift(hinweis("a1")); });
    expect(m.nachrichten.filter((n) => n.art === "urlaubVerfaellt")).toHaveLength(1);
  });
  it("Demo- und Prüfbetriebe: Resturlaub-Hinweise gehen nie hinaus, auch nicht mit Testraum-Mailfreigabe", () => {
    expect(resturlaubHinweisNieHinaus("t-abc", betrieb(), { art: "urlaubVerfaellt" })).toBe(true);
    expect(resturlaubHinweisNieHinaus("demo-x", betrieb(), { art: "urlaubVerfaellt" })).toBe(true);
    expect(resturlaubHinweisNieHinaus("r-echt", { ...betrieb(), selbstAngelegt: true }, { art: "urlaubVerfaellt" })).toBe(true);
    expect(resturlaubHinweisNieHinaus("r-echt", betrieb(), { art: "urlaubVerfaellt" })).toBe(false);
    expect(resturlaubHinweisNieHinaus("t-abc", betrieb(), { art: "planGeaendert" })).toBe(false);
    const v = readFileSync(path.join(WURZEL, "server/lib/versand.mjs"), "utf8");
    const i = v.indexOf("resturlaubHinweisNieHinaus(raum, m, n)");
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(v.indexOf('if (kanal === "mail") {', v.indexOf("betrifftEntwurf(m, n, p)")));
  });
});

describe("Oberfläche: Ablauf je Modus", () => {
  const faelligBetrieb = (e) => betrieb(e);
  const ablauf = (e, o = {}) => urlaubshinweisAblauf({ darfAnlegen: true, demo: false, faellig: 3, m: faelligBetrieb(e), ...o });
  it("nach Bestätigung (Vorgabe): Band, kein stiller Lauf", () => {
    expect(ablauf({})).toEqual({ modus: "bestaetigung", automatisch: false, band: true, ausHinweis: false });
  });
  it("automatisch: Lauf beim Öffnen, kein Band", () => {
    expect(ablauf({ resturlaubHinweise: "automatisch" })).toEqual({ modus: "automatisch", automatisch: true, band: false, ausHinweis: false });
  });
  it("aus: nichts verschicken, Hinweis auf die eigene Pflicht", () => {
    expect(ablauf({ resturlaubHinweise: "aus" })).toEqual({ modus: "aus", automatisch: false, band: false, ausHinweis: true });
    expect(RESTURLAUB_AUS_HINWEIS).toMatch(/selbst/);
    expect(RESTURLAUB_AUS_HINWEIS).toMatch(/EuGH C-684\/16/);
  });
  it("Demozugang oder ohne Recht: weder Lauf noch Band; nichts fällig: kein Band", () => {
    expect(ablauf({ resturlaubHinweise: "automatisch" }, { demo: true })).toMatchObject({ automatisch: false, band: false });
    expect(ablauf({}, { darfAnlegen: false })).toMatchObject({ automatisch: false, band: false });
    expect(ablauf({}, { faellig: 0 })).toMatchObject({ band: false });
  });
  it("App.jsx: der stille Lauf hängt am Ablauf, das Band verschickt erst auf Klick", () => {
    const app = readFileSync(path.join(WURZEL, "src/App.jsx"), "utf8");
    expect(app).toMatch(/urlaubshinweisAblauf\(\{[^}]*\}\)\.automatisch\) return;/);
    expect(app).toContain("<ResturlaubBand");
  });
});
