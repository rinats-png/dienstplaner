import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlanWoche } from "../src/komponenten/uebersichten-3.jsx";
import { uebersichtStil } from "../src/komponenten/uebersichten-stil.js";
import { FEST_EINGEPLANT_TEXT } from "../src/ansichten/anheftungen.jsx";
import { urlaubAntragFehler } from "../src/lib/antragpruefung.js";
import { betriebSicht, betriebSichtSchicht } from "../server/lib/sicht.mjs";

describe("W13B MA-Fixes", () => {
  it("P1: PlanWoche nutzt hell-/dunkel-sichere Fest-eingeplant-Markierung mit data-fest-eingeplant statt .uv-pill.still", () => {
    const tag = "2026-12-30";
    const m = {
      dienstarten: [{ id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:30", pause: 30, farbe: "#0F62FE", ort: "Haus Nord" }],
      abwesenheiten: [],
    };
    const woche = {
      kw: 53,
      ab: "2026-12-28",
      tage: [{ datum: tag, dienstId: "F", abwesenheit: null, t: { quelle: "freigegeben" } }],
    };
    const html = renderToStaticMarkup(h(PlanWoche, {
      m, woche, heuteD: tag, blaettern: () => {}, waehle: () => {}, fest: (d) => d === tag,
    }));
    expect(html).toContain('class="uv-pill fest"');
    expect(html).toContain("data-fest-eingeplant=");
    expect(html).not.toContain('class="uv-pill still"');
    expect(html).toContain(FEST_EINGEPLANT_TEXT);

    const css = uebersichtStil();
    expect(css).toContain(".uv-pw-tag .uv-pill.fest{background:var(--st-still); color:var(--st-text); white-space:normal; max-width:100%; width:auto; line-height:1.35;}");
    expect(css).toContain(".uv-pill.still{background:var(--st-hero-fl); color:var(--st-hero-ink);}");
  });

  it("P1: betriebSicht / betriebSichtSchicht nutzen Positivliste für m.einstellungen (fail-closed)", () => {
    const m = {
      id: "m1",
      name: "Testbetrieb",
      personen: [{ id: "p1", vorname: "Mia", nachname: "M", rolle: "mitarbeiter", status: "aktiv", bereich: "e1", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] }],
      einstellungen: {
        ruhezeit: 11,
        sollWochenstunden: 38.5,
        wochenstunden: 38.5,
        planFreigabePflicht: true,
        geoPruefung: false,
        pausen: { ab6h: 30, ab9h: 45 },
        urlaubsanspruch: 30,
        urlaubsfristen: { ab: 2026 },
        kontobeginn: "2026-01-01",
        kontobeginnGeaendertVon: "p-leit",
        kontobeginnGeaendertAm: "2026-01-02T00:00:00.000Z",
        resturlaubHinweise: "aus",
        resturlaubHinweiseVon: "p-leit",
        resturlaubHinweiseAm: "2026-01-02T00:00:00.000Z",
        offlineStempelVertrauen: true,
        offlineStempelVertrauenVon: "p-leit",
        lohnFreigabeStandard: { ab: "2027-02", note: "CANARY_LOHN_STD" },
        aufbewahrungMonate: 120,
        stundenlohn: 24.5,
        nachtzuschlagPct: 25,
        sonntagszuschlagPct: 50,
        lohnbuchhaltungEmail: "CANARY_PAYROLL@example.invalid",
        canarySetting: "CANARY_SECRET_991",
        mitbestimmungsnachweis: { vertretung: "mav", von: "p-leit", notiz: "CANARY_MN" },
        ausfallkette: { an: true, notfallParallel: false, freigabeRef: "CANARY_AK" },
        moduldatenLoeschvermerke: [{ h: "CANARY_LV" }],
      },
    };
    const ma = betriebSicht(m, { rolle: "mitarbeiter", ich: "p1" });
    expect(ma.einstellungen.ruhezeit).toBe(11);
    expect(ma.einstellungen.sollWochenstunden).toBe(38.5);
    expect(ma.einstellungen.planFreigabePflicht).toBe(true);
    expect(ma.einstellungen.pausen).toEqual({ ab6h: 30, ab9h: 45 });
    expect(ma.einstellungen.urlaubsfristen).toEqual({ ab: 2026 });
    expect(ma.einstellungen.kontobeginn).toBe("2026-01-01");
    expect(ma.einstellungen.resturlaubHinweise).toBe("aus");
    expect(ma.einstellungen.mitbestimmungsnachweis).toEqual({ vertretung: "mav" });
    for (const verboten of [
      "lohnFreigabeStandard", "aufbewahrungMonate", "stundenlohn", "nachtzuschlagPct",
      "sonntagszuschlagPct", "lohnbuchhaltungEmail", "canarySetting",
      "kontobeginnGeaendertVon", "kontobeginnGeaendertAm",
      "resturlaubHinweiseVon", "resturlaubHinweiseAm",
      "offlineStempelVertrauen", "offlineStempelVertrauenVon",
      "ausfallkette", "moduldatenLoeschvermerke",
    ]) {
      expect(Object.prototype.hasOwnProperty.call(ma.einstellungen, verboten), verboten).toBe(false);
    }
    const maText = JSON.stringify(ma.einstellungen);
    expect(maText).not.toMatch(/CANARY_/);

    const br = betriebSicht(m, { rolle: "betriebsrat", ich: "p1" });
    expect(br.einstellungen.mitbestimmungsnachweis).toEqual({ vertretung: "mav", von: "p-leit", notiz: "CANARY_MN" });
    expect(br.einstellungen.stundenlohn).toBeUndefined();
    expect(br.einstellungen.lohnFreigabeStandard).toBeUndefined();
    expect(br.einstellungen.canarySetting).toBeUndefined();
    expect(br.einstellungen.ausfallkette).toBeUndefined();

    const sv = betriebSichtSchicht(m, { rolle: "subplaner", ich: "p1", eigene: new Set(["e1"]), pool: new Set(), heute: "2026-12-30" });
    expect(sv.einstellungen.mitbestimmungsnachweis).toEqual({ vertretung: "mav" });
    expect(sv.einstellungen.ausfallkette).toEqual({ an: true, notfallParallel: false });
    expect(sv.einstellungen.stundenlohn).toBeUndefined();
    expect(sv.einstellungen.lohnFreigabeStandard).toBeUndefined();
    expect(sv.einstellungen.canarySetting).toBeUndefined();
  });

  it("P2: urlaubAntragFehler beendet Überschneidungshinweise mit genau einem Punkt", () => {
    const m = {
      abwesenheiten: [{ personId: "p1", art: "urlaub", von: "2027-01-19", bis: "2027-01-20" }],
      anfragen: [{ personId: "p1", typ: "abwesenheit", art: "urlaub", status: "offen", von: "2027-01-13", bis: "2027-01-14" }],
    };
    const e1 = urlaubAntragFehler(m, "p1", { von: "2027-01-19", bis: "2027-01-20" });
    const e2 = urlaubAntragFehler(m, "p1", { von: "2027-01-13", bis: "2027-01-14" });
    expect(e1).toBe("Überschneidet sich mit Urlaub vom 19.01. bis 20.01.");
    expect(e2).toBe("Überschneidet sich mit deinem offenen Antrag (Urlaub) vom 13.01. bis 14.01.");
    expect(e1.endsWith("..")).toBe(false);
    expect(e2.endsWith("..")).toBe(false);
  });
});
