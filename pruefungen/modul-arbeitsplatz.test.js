/* ==========================================================================
   W3 (2026-12-03, offener Punkt 1): Branchenmodule für Beschäftigte und Schichtverantwortung erreichbar

   Bisher hingen die Moduloberflächen nur in „Betrieb“ (Leitung, Planung). zugriff.js und der Server erlauben aber
     - das Wachbuch den Beschäftigten (nur selbst Verfasstes, Eintragen bei Posteneinteilung, WB-1) und der
       Schichtverantwortung (nur die eigene Einheit, nur lesen),
     - die Bereichszuordnung der Schichtverantwortung (nur eigene Einheit, bereichsPlanSchicht).
   Die neue Ansicht „module“ (src/module/arbeitsplatz.js) zeigt genau diesen Umfang. Geprüft wird an der echten
   Serversicht (bestandFuerRolle): Erreichbarkeit je Rolle, Inhalt der Ansicht, und dass fremde Einheiten, fremde
   Einträge und fremde Bereiche am Server verweigert bleiben.

   W129: Feste Uhr. Der Zyklus der Vorlage (branchenbestand) ist Mo–Fr „F“, Sa/So frei; an einem Wochenende ist niemand im
   Dienst und die Zuordnungsliste der Schichtverantwortung zu Recht leer. Mit der echten Uhr war die Prüfung deshalb an
   Samstagen und Sonntagen rot. Jetzt läuft sie an jedem Datum gleich, an einem festen Werktag.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";
import { modulAktiv } from "../server/lib/branchenmodule.mjs";
import { branchenbestand, schreibeAls, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";
import { arbeitsplatzModule, modulWirktLautSicht } from "../src/module/zugriff.js";
import { ModulArbeitsplatz, personenDerEinheit } from "../src/module/arbeitsplatz.js";
import { BEREICHE, NAV_KUNDE, ansichtErlaubt } from "../src/app/navigation.js";

/* Vor HEUTE und für alle Darstellungen (ModulArbeitsplatz ruft betriebstag() selbst): Donnerstag, 03.12.2026, Mittag. */
const FESTER_TAG = process.env.W129_FESTER_TAG || "2026-12-03";
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date(`${FESTER_TAG}T11:00:00.000Z`));
const HEUTE = betriebstag();
const AM = "2026-12-01T08:00:00.000Z";

function gesamt({ module = ["posten", "wachbuch", "bereichsplan"] } = {}) {
  const g = branchenbestand({ pakete: ["sicherheit", "pflege"] });
  const m = g.mandanten[0];
  const bm = {};
  for (const id of module) bm[id] = { an: true, eingeschaltetAm: AM };
  if (bm.wachbuch) bm.wachbuch.mitbestimmung = { grundlage: "BV Wachbuch 2026", bestaetigtAm: AM, bestaetigtVon: "l1" };
  m.einstellungen.branchenmodule = bm;
  m.einheiten = [
    { id: "e1", name: "Wache Nord", versatzTage: 0, bereiche: [{ id: "b-nord", name: "Nordtor" }] },
    { id: "e2", name: "Wache Süd", versatzTage: 0, bereiche: [{ id: "b-sued", name: "Südtor" }] },
  ];
  m.personen.push({ id: "x2", vorname: "Fremd", nachname: "Süd", rolle: "mitarbeiter", bereich: "e2", status: "aktiv",
    geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] });
  m.objekte = [{ id: "o1", name: "Werk Nord", standortId: null, posten: [{ id: "po1", name: "Pforte", soll: { F: 1 }, qualifikationen: [] }] }];
  m.postenPlan = { [`a1|${HEUTE}`]: "po1" };
  const e = (id, vonId, einheitId, text) => ({ id, datum: HEUTE, uhrzeit: "07:15", objektId: "o1", art: "hinweis", text, einheitId, vonId, erfasst: AM });
  m.wachbuch = {
    [`w-a1|${HEUTE}`]: e("w-a1", "a1", "e1", "MA-EIGEN"),
    [`w-s1|${HEUTE}`]: e("w-s1", "s1", "e1", "SV-EIGEN"),
    [`w-x2|${HEUTE}`]: e("w-x2", "x2", "e2", "FREMDE-EINHEIT"),
  };
  m.bereichsPlan = { [`x2|${HEUTE}`]: "b-sued" };
  return g;
}

/** Die Sitzung, wie App.jsx sie aus der Serversicht baut: rolle „kunde“, Rolle des Zugangs in zugangRolle (M-UI-2). */
function sitzung(g, r) {
  const m = bestandFuerRolle(g, SITZUNGEN[r]).mandanten[0];
  const person = m.personen.find((p) => p.id === SITZUNGEN[r].person);
  return { rolle: "kunde", zugangRolle: SITZUNGEN[r].rolle, person, mandant: m };
}
const akt = { setzeFeld: () => {}, wachbuchEintragen: async () => ({}) };
const markup = (sitz) => renderToStaticMarkup(h(ModulArbeitsplatz, { sitz, akt }));

describe("Welche Module die Ansicht je Rolle zeigt (an der echten Serversicht)", () => {
  it("Die gekürzte Sicht (ohne Mitbestimmungsgrundlage) verbirgt das Wachbuch nicht mehr: modulWirktLautSicht", () => {
    const m = sitzung(gesamt(), "MA").mandant;
    expect(m.einstellungen.branchenmodule.wachbuch.mitbestimmung).toEqual({ bestaetigtAm: AM });   // Server: ohne Grundlage
    expect(modulAktiv(m, "wachbuch")).toBe(false);                    // daran scheiterte die reine Registry-Prüfung
    expect(modulWirktLautSicht(m, "wachbuch")).toBe(true);
    /* ohne Bestätigungszeitpunkt bleibt es aus (fail-closed) */
    const ohne = JSON.parse(JSON.stringify(m));
    ohne.einstellungen.branchenmodule.wachbuch.mitbestimmung = {};
    expect(modulWirktLautSicht(ohne, "wachbuch")).toBe(false);
    ohne.einstellungen.branchenmodule.wachbuch = { an: false, mitbestimmung: { bestaetigtAm: AM } };
    expect(modulWirktLautSicht(ohne, "wachbuch")).toBe(false);
  });
  it("Beschäftigte: nur das Wachbuch; Schichtverantwortung: Wachbuch und Bereiche; alle anderen: nichts", () => {
    const g = gesamt();
    expect(arbeitsplatzModule(sitzung(g, "MA"))).toEqual(["wachbuch"]);
    expect(arbeitsplatzModule(sitzung(g, "SV"))).toEqual(["wachbuch", "bereichsplan"]);
    for (const r of ["LT", "PL", "KD", "BR"]) expect(arbeitsplatzModule(sitzung(g, r)), r).toEqual([]);
    expect(arbeitsplatzModule({ rolle: "betreiber" })).toEqual([]);
    expect(arbeitsplatzModule(null)).toEqual([]);
  });
  it("Nur wirkende Module: ausgeschaltet oder nicht gebucht → nicht in der Ansicht", () => {
    expect(arbeitsplatzModule(sitzung(gesamt({ module: ["posten", "bereichsplan"] }), "SV"))).toEqual(["bereichsplan"]);
    expect(arbeitsplatzModule(sitzung(gesamt({ module: ["posten"] }), "MA"))).toEqual([]);
    const ohnePaket = gesamt();
    ohnePaket.mandanten[0].pakete = ["pflege"];
    expect(arbeitsplatzModule(sitzung(ohnePaket, "MA"))).toEqual([]);
    expect(arbeitsplatzModule(sitzung(ohnePaket, "SV"))).toEqual(["bereichsplan"]);
  });
  it("Demo-Sitzung der Beschäftigten: Wachbuch lesen ja, Eintragen nein (wie der Server)", () => {
    const sitz = { ...sitzung(gesamt(), "MA"), demo: true };
    expect(arbeitsplatzModule(sitz)).toEqual(["wachbuch"]);
    expect(markup(sitz)).not.toMatch(/Neuer Eintrag/);
  });
});

describe("Navigation: Ansicht „module“", () => {
  it("steht genau einmal in der Navigation, mit dem Recht MODULARBEIT", () => {
    const e = NAV_KUNDE.filter(([id]) => id === "module");
    expect(e).toHaveLength(1);
    expect(e[0][2]).toBe("MODULARBEIT");
    expect(BEREICHE.find((b) => b.views.some(([id]) => id === "module")).id).toBe("heute");
  });
  it("erlaubt für Beschäftigte und Schichtverantwortung mit wirkendem Modul, sonst nicht", () => {
    const g = gesamt();
    expect(ansichtErlaubt(sitzung(g, "MA"), "MODULARBEIT")).toBe(true);
    expect(ansichtErlaubt(sitzung(g, "SV"), "MODULARBEIT")).toBe(true);
    for (const r of ["LT", "PL", "KD", "BR"]) expect(ansichtErlaubt(sitzung(g, r), "MODULARBEIT"), r).toBe(false);
    expect(ansichtErlaubt(sitzung(gesamt({ module: [] }), "MA"), "MODULARBEIT")).toBe(false);
  });
});

describe("Inhalt der Ansicht", () => {
  it("Beschäftigte: eigene Einträge, Eintragen am eigenen Posten; keine fremden Einträge, keine Bereiche, kein Schalter", () => {
    const html = markup(sitzung(gesamt(), "MA"));
    expect(html).toMatch(/Wachbuch/);
    expect(html).toMatch(/MA-EIGEN/);
    expect(html).not.toMatch(/SV-EIGEN|FREMDE-EINHEIT/);
    expect(html).toMatch(/Neuer Eintrag/);
    expect(html).toMatch(/Werk Nord/);
    expect(html).not.toMatch(/Nordtor|Südtor|Bereiche/);
    expect(html).not.toMatch(/Einschalten|Ausschalten/);
  });
  it("Schichtverantwortung: Wachbuch der eigenen Einheit nur lesen; Bereiche nur der eigenen Einheit; nie die fremde", () => {
    const html = markup(sitzung(gesamt(), "SV"));
    expect(html).toMatch(/MA-EIGEN/);
    expect(html).toMatch(/SV-EIGEN/);
    expect(html).not.toMatch(/FREMDE-EINHEIT/);
    expect(html).not.toMatch(/Neuer Eintrag/);                  // Eintragen: Leitung, Planung, Beschäftigte (WB-1)
    expect(html).toMatch(/Bereiche/);
    expect(html).toMatch(/Wache Nord/);
    expect(html).not.toMatch(/Südtor|Wache Süd/);
    expect(html).toMatch(/Bereich für V Na1 am/);                 // eigene Leute zur Zuordnung …
    expect(html).not.toMatch(/Bereich für Fremd Süd/);           // … nie eine Person der fremden Einheit (Browserbefund)
    expect(html).not.toMatch(/Bereich hinzufügen|Änderungen übernehmen/);   // Pflege der Bereiche: nur Leitung und Planung
    expect(html).not.toMatch(/Einschalten|Ausschalten/);
  });
  it("ohne wirkendes Modul: ein ehrlicher Hinweis statt leerer Fläche", () => {
    expect(markup(sitzung(gesamt({ module: [] }), "MA"))).toMatch(/Kein Branchenmodul/);
  });
});

describe("Zuordnung nur für Personen der eigenen Einheit", () => {
  it("personenDerEinheit: Einheit am Tag aus der Zugehörigkeit; ohne eigene Einheit niemand", () => {
    const p = (id, e) => ({ id, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e }] });
    expect(personenDerEinheit([p("a", "e1"), p("b", "e2")], "e1", HEUTE).map((x) => x.id)).toEqual(["a"]);
    expect(personenDerEinheit([p("a", "e1")], null, HEUTE)).toEqual([]);
    expect(personenDerEinheit(null, "e1", HEUTE)).toEqual([]);
  });
});

describe("Grenzen am Server (unverändert maßgeblich)", () => {
  it("Schichtverantwortung: Zuordnung der eigenen Person in der eigenen Einheit geht", () => {
    const r = schreibeAls(gesamt(), "SV", (m) => { m.bereichsPlan = { ...(m.bereichsPlan || {}), [`a1|${HEUTE}`]: "b-nord" }; });
    expect(r && r.verweigert, r && r.verweigert).toBeFalsy();
    expect(r.mandanten[0].bereichsPlan[`a1|${HEUTE}`]).toBe("b-nord");
    expect(r.mandanten[0].bereichsPlan[`x2|${HEUTE}`]).toBe("b-sued");          // Unsichtbares bleibt
  });
  it("Schichtverantwortung: fremde Einheit (Person) und fremder Bereich → verweigert", () => {
    const fremdePerson = schreibeAls(gesamt(), "SV", (m) => { m.bereichsPlan = { ...(m.bereichsPlan || {}), [`x2|${HEUTE}`]: "b-nord" }; });
    expect(fremdePerson && fremdePerson.verweigert).toBeTruthy();
    const fremderBereich = schreibeAls(gesamt(), "SV", (m) => { m.bereichsPlan = { ...(m.bereichsPlan || {}), [`a1|${HEUTE}`]: "b-sued" }; });
    expect(fremderBereich && fremderBereich.verweigert).toBeTruthy();
  });
  it("Beschäftigte: Bereichsplan schreiben wirkt nicht (verweigert oder übergangen); fremde Wachbucheinträge kommen nie an", () => {
    const r = schreibeAls(gesamt(), "MA", (m) => { m.bereichsPlan = { [`a1|${HEUTE}`]: "b-nord" }; });
    const gewirkt = !!r && !r.verweigert && (r.mandanten[0].bereichsPlan || {})[`a1|${HEUTE}`] === "b-nord";
    expect(gewirkt).toBe(false);
    if (r && !r.verweigert) expect(r.mandanten[0].bereichsPlan).toEqual({ [`x2|${HEUTE}`]: "b-sued" });
    expect(Object.keys(sitzung(gesamt(), "MA").mandant.wachbuch)).toEqual([`w-a1|${HEUTE}`]);
    expect(Object.keys(sitzung(gesamt(), "SV").mandant.wachbuch).sort()).toEqual([`w-a1|${HEUTE}`, `w-s1|${HEUTE}`]);
  });
  it("Wachbuch über den Bestand: weder Beschäftigte noch Schichtverantwortung können Einträge ändern", () => {
    for (const r of ["MA", "SV"]) {
      const res = schreibeAls(gesamt(), r, (m) => { m.wachbuch[`w-a1|${HEUTE}`] = { ...m.wachbuch[`w-a1|${HEUTE}`], text: "GEÄNDERT" }; });
      const ok = res && !res.verweigert && res.mandanten[0].wachbuch[`w-a1|${HEUTE}`].text === "GEÄNDERT";
      expect(ok, r).toBe(false);
    }
  });
});
