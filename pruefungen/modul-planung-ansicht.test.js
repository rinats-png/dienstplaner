/* ==========================================================================
   Branchenmodule in „Planen“ (Menüeintrag „modulplan“, src/module/planung-ansicht.js)

   Die Moduloberflächen der Leitung und der Planung lagen nur unten in „Verwaltung“ → „Betrieb“. Der Eintrag in „Planen“ ist neu und
   erscheint nur, wenn im Betrieb ein Modul wirkt. Geprüft an der echten Serversicht (bestandFuerRolle): Erreichbarkeit je Rolle,
   Inhalt der Ansicht (nur wirkende Module, Pflegemasken wie in „Betrieb“) und dass die Ansicht kein Recht erweitert.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { branchenbestand, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";
import { planungsModule } from "../src/module/zugriff.js";
import { ModulPlanung } from "../src/module/planung-ansicht.js";
import { BEREICHE, NAV_KUNDE, ansichtErlaubt } from "../src/app/navigation.js";

/* Fester Werktag, damit die Tagesoberflächen an jedem Datum gleich rechnen. */
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-12-03T11:00:00.000Z"));   // zeit-ok: fester Werktag für die Tagesansicht
const AM = "2026-12-01T08:00:00.000Z";

function gesamt({ module = ["posten", "bereichsplan", "bereitschaftsdienst"] } = {}) {
  const g = branchenbestand({ pakete: ["sicherheit", "pflege", "klinik", "industrie"] });
  const bm = {};
  for (const id of module) bm[id] = { an: true, eingeschaltetAm: AM };
  g.mandanten[0].einstellungen.branchenmodule = bm;
  return g;
}
/** Die Sitzung, wie App.jsx sie aus der Serversicht baut (rolle „kunde“, Rolle des Zugangs in zugangRolle). */
function sitzung(g, r) {
  const m = bestandFuerRolle(g, SITZUNGEN[r]).mandanten[0];
  return { rolle: "kunde", zugangRolle: SITZUNGEN[r].rolle, person: m.personen.find((p) => p.id === SITZUNGEN[r].person), mandant: m };
}
const akt = { setzeFeld: () => {}, setzeEinstellung: () => {}, branchenmoduleSetzen: () => {} };
const markup = (sitz) => renderToStaticMarkup(h(ModulPlanung, { sitz, akt }));

describe("Wer den Eintrag sieht (an der echten Serversicht)", () => {
  it("Leitung und Planung mit wirkenden Modulen: genau diese Module; alle anderen Rollen nichts", () => {
    const g = gesamt();
    for (const r of ["LT", "PL"]) expect(planungsModule(sitzung(g, r)).map((x) => x.id), r).toEqual(["posten", "bereichsplan", "bereitschaftsdienst"]);
    for (const r of ["KD", "SV", "MA", "BR"]) expect(planungsModule(sitzung(g, r)), r).toEqual([]);
    expect(planungsModule({ rolle: "betreiber" })).toEqual([]);
    expect(planungsModule(null)).toEqual([]);
    expect(planungsModule({})).toEqual([]);
  });
  it("Ausgeschaltet, nicht gebucht oder ohne Bestätigung der Mitbestimmung: kein Eintrag", () => {
    expect(planungsModule(sitzung(gesamt({ module: [] }), "LT"))).toEqual([]);
    const g = gesamt();
    g.mandanten[0].einstellungen.branchenmodule.posten.an = false;
    expect(planungsModule(sitzung(g, "PL")).map((x) => x.id)).toEqual(["bereichsplan", "bereitschaftsdienst"]);
    const ohnePaket = gesamt();
    ohnePaket.mandanten[0].pakete = ["industrie"];
    expect(planungsModule(sitzung(ohnePaket, "LT"))).toEqual([]);
    const wachbuch = gesamt({ module: ["posten", "wachbuch"] });   // Wachbuch ohne bestätigte Mitbestimmung wirkt nicht
    expect(planungsModule(sitzung(wachbuch, "LT")).map((x) => x.id)).toEqual(["posten"]);
  });
  it("Navigation: der Eintrag steht in „Planen“, nur mit wirkendem Modul, und ist keine Referenzansicht mehr als die bekannten", () => {
    const planen = BEREICHE.find((b) => b.id === "planung");
    expect(planen.views.find((v) => v[0] === "modulplan")).toEqual(["modulplan", "Branchenmodule", "MODULPLAN"]);
    expect(NAV_KUNDE.filter((v) => v[0] === "modulplan")).toHaveLength(1);
    const g = gesamt();
    for (const r of ["LT", "PL"]) expect(ansichtErlaubt(sitzung(g, r), "MODULPLAN"), r).toBe(true);
    for (const r of ["KD", "SV", "MA", "BR"]) expect(ansichtErlaubt(sitzung(g, r), "MODULPLAN"), r).toBe(false);
    expect(ansichtErlaubt(sitzung(gesamt({ module: [] }), "LT"), "MODULPLAN")).toBe(false);
  });
  it("Für Beschäftigte und Schichtverantwortung bleibt „Heute“ → „Branchenmodule“ getrennt: nie beide Einträge in einer Rolle", () => {
    const g = gesamt({ module: ["bereichsplan", "posten"] });
    for (const r of ["LT", "PL", "SV", "MA", "BR"]) {
      const s = sitzung(g, r);
      expect(ansichtErlaubt(s, "MODULPLAN") && ansichtErlaubt(s, "MODULARBEIT"), r).toBe(false);
    }
  });
});

describe("Inhalt der Ansicht", () => {
  it("zeigt die Oberflächen der wirkenden Module, nicht die Zeilen der übrigen elf", () => {
    const html = markup(sitzung(gesamt(), "PL"));
    expect(html).toContain("Posten je Objekt");
    expect(html).toContain("Bereiche");
    expect(html).toContain("Bereitschaft");
    expect(html).not.toContain("Anlagenbindung");
    expect(html).not.toContain("Kontischichtmodelle");
    expect(html).toContain("Branchenmodule");
  });
  it("Planung schaltet nicht: die Zeile weist auf die Organisationsleitung; die Leitung bekommt den Schalter", () => {
    const g = gesamt();
    expect(markup(sitzung(g, "PL"))).toContain("Organisationsleitung");
    expect(markup(sitzung(g, "LT"))).not.toContain("Ein- und Ausschalten und betriebliche Regelwerte: Organisationsleitung");
  });
  it("ohne wirkendes Modul: Hinweis statt Oberflächen (kein Zugriff durch direkten Aufruf)", () => {
    const html = markup(sitzung(gesamt({ module: [] }), "LT"));
    expect(html).toContain("Kein Branchenmodul wirkt in diesem Betrieb");
    expect(html).not.toContain("Moduloberflächen");
  });
  it("eine Sitzung ohne Planungsrolle bekommt auch bei direktem Aufruf keine Oberfläche", () => {
    for (const r of ["SV", "MA", "BR"]) {
      const html = markup(sitzung(gesamt(), r));
      expect(html, r).toContain("Kein Branchenmodul wirkt in diesem Betrieb");
      expect(html, r).not.toContain("Posten je Objekt");
    }
  });
});
