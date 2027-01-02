/* ==========================================================================
   BEREITSCHAFTSDIENST: EINTRAG FÜR EINEN ZEITRAUM (Feld „Bis“ in src/module/bereitschaft-pflege.js)

   Bisher ein Eintrag je Person und Tag: Eine Woche Bereitschaft hieß sieben Mal dieselbe Eingabe. Mit „Bis“ gilt derselbe Dienst für
   jeden Tag; jeder Tag geht einzeln durch die Prüfung des Servers (bereitschaftZusammen, Rechte, Monatsabschluss, Fenster). Neu ist nur
   die Eingabe — kein neues Recht, kein neues Feld. Dazu ein Hinweis (keine Sperre), wenn die Person an einem der Tage abwesend ist.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bereitschaftTage, bereitschaftAbwesendTage, bereitschaftZeitraumEintragen, bereitschaftEintragen, BereitschaftEintragen, BEREITSCHAFT_ZEITRAUM_TAGE }
  from "../src/module/bereitschaft-pflege.js";
import { BEREITSCHAFT_GRENZEN } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { branchenbestand, schreibeAls, schalterAn } from "./hilfen/branchenbetrieb.mjs";

// zeit-ok: der Server prüft Tage gegen die echte Uhr (±2 Jahre); ein Montag in einer Woche liegt immer im Fenster.
const MONTAG = (() => { const d = new Date(Date.now() + 7 * 86400000); d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7)); return d.toISOString().slice(0, 10); })();
const plus = (tag, n) => new Date(new Date(`${tag}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const STUFEN = [{ id: "st1", name: "Stufe A", art: "bereitschaft", faktor: 0.5, quelle: "Tarif X 2026" }];
const F = { person: "a1", stufe: "st1", beginn: "20:00", ende: "06:00", inanspruchnahmen: [] };

describe("Tage von … bis …", () => {
  it("ohne „Bis“ oder mit gleichem Tag: genau dieser Tag", () => {
    expect(bereitschaftTage(MONTAG, "")).toEqual({ tage: [MONTAG] });
    expect(bereitschaftTage(MONTAG, undefined)).toEqual({ tage: [MONTAG] });
    expect(bereitschaftTage(MONTAG, MONTAG)).toEqual({ tage: [MONTAG] });
  });
  it("eine Woche: sieben Tage, einschließlich beider Enden, auch über den Monatswechsel", () => {
    expect(bereitschaftTage(MONTAG, plus(MONTAG, 6)).tage).toEqual([0, 1, 2, 3, 4, 5, 6].map((n) => plus(MONTAG, n)));
    expect(bereitschaftTage("2026-12-29", "2027-01-02").tage).toEqual(["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(bereitschaftTage("2028-02-27", "2028-03-01").tage).toEqual(["2028-02-27", "2028-02-28", "2028-02-29", "2028-03-01"]);
  });
  it("Grenze: genau BEREITSCHAFT_ZEITRAUM_TAGE gehen, ein Tag mehr nicht", () => {
    expect(bereitschaftTage(MONTAG, plus(MONTAG, BEREITSCHAFT_ZEITRAUM_TAGE - 1)).tage).toHaveLength(BEREITSCHAFT_ZEITRAUM_TAGE);
    expect(bereitschaftTage(MONTAG, plus(MONTAG, BEREITSCHAFT_ZEITRAUM_TAGE)).grund).toMatch(/Höchstens 31 Tage/);
    expect(bereitschaftTage(MONTAG, "2099-01-01").grund).toMatch(/Höchstens/);
  });
  it("ungültige Tage und „Bis“ vor dem Tag: Grund, nichts wird gerechnet", () => {
    expect(bereitschaftTage("", MONTAG).grund).toMatch(/Tag ungültig/);
    expect(bereitschaftTage(MONTAG, "2026-02-30").grund).toMatch(/kein gültiger Tag/);
    expect(bereitschaftTage(MONTAG, "morgen").grund).toMatch(/kein gültiger Tag/);
    expect(bereitschaftTage(MONTAG, plus(MONTAG, -1)).grund).toMatch(/liegt vor/);
  });
  it("die Grenze liegt weit unter der Gesamtgrenze des Servers", () => {
    expect(BEREITSCHAFT_ZEITRAUM_TAGE).toBeLessThan(BEREITSCHAFT_GRENZEN.eintraege);
  });
});

describe("Eintrag für einen Zeitraum", () => {
  const m = { bereitschaftStufen: STUFEN, bereitschaft: {}, abwesenheiten: [] };
  it("derselbe Dienst an jedem Tag; die Einträge sind eigene Kopien; ein Tag ohne „Bis“ wie bisher", () => {
    const r = bereitschaftZeitraumEintragen(m, { ...F, inanspruchnahmen: [{ von: "23:00", bis: "23:30" }] }, MONTAG, plus(MONTAG, 2));
    expect(Object.keys(r.bereitschaft)).toEqual([0, 1, 2].map((n) => `a1|${plus(MONTAG, n)}`));
    expect(r).toMatchObject({ tage: [MONTAG, plus(MONTAG, 1), plus(MONTAG, 2)], ersetzt: 0, abwesend: [] });
    const e = r.bereitschaft[`a1|${MONTAG}`];
    expect(e).toEqual({ stufe: "st1", beginn: "20:00", ende: "06:00", inanspruchnahmen: [{ von: "23:00", bis: "23:30" }] });
    expect(r.bereitschaft[`a1|${plus(MONTAG, 1)}`]).toEqual(e);
    expect(r.bereitschaft[`a1|${plus(MONTAG, 1)}`]).not.toBe(e);
    expect(bereitschaftZeitraumEintragen(m, F, MONTAG).bereitschaft).toEqual(bereitschaftEintragen(m, F, MONTAG).bereitschaft);
  });
  it("ersetzt nur Einträge derselben Person an diesen Tagen und zählt sie; andere bleiben unverändert", () => {
    const alt = { stufe: "st1", beginn: "18:00", ende: "07:00" };
    const fremd = { stufe: "st1", beginn: "10:00", ende: "11:00" };
    const vorher = { bereitschaft: { [`a1|${plus(MONTAG, 1)}`]: alt, [`a2|${plus(MONTAG, 1)}`]: fremd, [`a1|${plus(MONTAG, 9)}`]: alt }, bereitschaftStufen: STUFEN };
    const r = bereitschaftZeitraumEintragen(vorher, F, MONTAG, plus(MONTAG, 2));
    expect(r.ersetzt).toBe(1);
    expect(r.bereitschaft[`a1|${plus(MONTAG, 1)}`].beginn).toBe("20:00");
    expect(r.bereitschaft[`a2|${plus(MONTAG, 1)}`]).toBe(fremd);
    expect(r.bereitschaft[`a1|${plus(MONTAG, 9)}`]).toBe(alt);
    expect(vorher.bereitschaft[`a1|${plus(MONTAG, 1)}`]).toBe(alt);   // Eingabe nicht verändert
  });
  it("Fehler der Einzelprüfung gelten für den ganzen Zeitraum: nichts wird geschrieben", () => {
    expect(bereitschaftZeitraumEintragen(m, { ...F, person: "" }, MONTAG, plus(MONTAG, 2)).grund).toMatch(/Person/);
    expect(bereitschaftZeitraumEintragen(m, { ...F, stufe: "x" }, MONTAG, plus(MONTAG, 2)).grund).toMatch(/Stufe unbekannt/);
    expect(bereitschaftZeitraumEintragen(m, { ...F, inanspruchnahmen: [{ von: "10:00", bis: "11:00" }] }, MONTAG, plus(MONTAG, 2)).grund).toMatch(/außerhalb/);
    expect(bereitschaftZeitraumEintragen(m, F, MONTAG, plus(MONTAG, 40)).grund).toMatch(/Höchstens/);
  });
  it("Abwesenheit: nur die betroffenen Tage dieser Person, ohne den Grund; der Eintrag bleibt möglich", () => {
    const mit = { ...m, abwesenheiten: [
      { personId: "a1", art: "krank", von: plus(MONTAG, 1), bis: plus(MONTAG, 2) },
      { personId: "a2", art: "urlaub", von: MONTAG, bis: plus(MONTAG, 6) },
      { personId: "a1", art: "urlaub", von: plus(MONTAG, 20), bis: plus(MONTAG, 21) }] };
    const r = bereitschaftZeitraumEintragen(mit, F, MONTAG, plus(MONTAG, 3));
    expect(r.abwesend).toEqual([plus(MONTAG, 1), plus(MONTAG, 2)]);
    expect(Object.keys(r.bereitschaft)).toHaveLength(4);
    expect(JSON.stringify(r)).not.toMatch(/krank|urlaub/);
    expect(bereitschaftAbwesendTage(mit, "a1", [MONTAG])).toEqual([]);
    expect(bereitschaftAbwesendTage({}, "a1", [MONTAG])).toEqual([]);
    expect(bereitschaftAbwesendTage({ abwesenheiten: [{ personId: "a1", von: 5, bis: null }] }, "a1", [MONTAG])).toEqual([]);   // unlesbare Daten: kein Hinweis, kein Absturz
  });
});

describe("Server: jeder Tag geht einzeln durch die Prüfung", () => {
  const gesamt = (extra = {}) => {
    const g = branchenbestand({ pakete: ["klinik"], branchenmodule: schalterAn("bereitschaftsdienst") });
    Object.assign(g.mandanten[0], { bereitschaftStufen: STUFEN, ...extra });
    return g;
  };
  const eintrag = bereitschaftZeitraumEintragen({ bereitschaftStufen: STUFEN, bereitschaft: {} }, F, MONTAG, plus(MONTAG, 6));
  it("Planung speichert die Woche (7 Einträge); Leitung ebenso; Schichtverantwortung, Beschäftigte und Betriebsrat nicht", () => {
    for (const r of ["PL", "LT"]) {
      const x = schreibeAls(gesamt(), r, (mm) => { mm.bereitschaft = eintrag.bereitschaft; });
      expect(x.verweigert, r).toBeUndefined();
      expect(Object.keys(x.mandanten[0].bereitschaft).sort(), r).toEqual(Object.keys(eintrag.bereitschaft).sort());
    }
    for (const r of ["SV", "MA", "BR"]) {
      const x = schreibeAls(gesamt(), r, (mm) => { mm.bereitschaft = eintrag.bereitschaft; });
      const m = x && !x.verweigert && x.mandanten ? x.mandanten[0] : null;
      expect(!!m && !!m.bereitschaft && Object.keys(m.bereitschaft).length > 0, r).toBe(false);
    }
  });
  it("ein Tag außerhalb des Zwei-Jahres-Fensters macht den ganzen Schritt wirkungslos (kein Teilstand)", () => {
    const zuFern = { ...eintrag.bereitschaft, "a1|2099-01-01": { stufe: "st1", beginn: "20:00", ende: "06:00" } };
    const x = schreibeAls(gesamt(), "PL", (mm) => { mm.bereitschaft = zuFern; });
    expect(x.verweigert).toBeTruthy();
  });
});

describe("Maske", () => {
  const m = { pakete: ["klinik"], einstellungen: { branchenmodule: schalterAn("bereitschaftsdienst") }, bereitschaftStufen: STUFEN,
    personen: [{ id: "a1", vorname: "Ada", nachname: "Muster" }], bereitschaft: {}, abwesenheiten: [] };
  it("Feld „Bis“ mit Beschriftung, die den sichtbaren Text enthält; Knopf unverändert „Bereitschaft eintragen“; ohne Eingabe keine Vorschau", () => {
    const html = renderToStaticMarkup(h(BereitschaftEintragen, { m, datum: MONTAG, schreibe: () => {} }));
    expect(html).toContain("Bis (letzter Tag, leer = nur dieser Tag)");
    expect(html).toContain(`min="${MONTAG}"`);
    expect(html).toContain(">Bereitschaft eintragen<");
    expect(html).not.toContain("Der Dienst gilt für");
  });
  it("ohne Schreibweg weiter nur der Hinweis, kein Feld", () => {
    expect(renderToStaticMarkup(h(BereitschaftEintragen, { m, datum: MONTAG, schreibe: null }))).not.toContain("Bis (");
  });
});
