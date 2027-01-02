/* ==========================================================================
   P0-A (H2) — Kundenverständliche Planungsreife-UI & Direktkorrektur

   Prüft Punkt 4 der P0-A-Entscheidung (04:21 CET):
   1. Fehlende/ungültige Pflichtgrenzen (`ruhezeit`, `maxFolge`, `maxNachtFolge`)
      werden ohne erfundene Standardwerte (11/6/4) klar benannt und blockieren „bereit“.
   2. Fehlende Schichtzeiten und Qualifikationen werden aus `planungsreife.mjs`
      samt Feldname, Priorität und direktem Sprungziel („Jetzt festlegen“) gezeigt.
   3. Korrektur-Actions führen über `gehZu` exakt in die richtige Ansicht/Anker-ID
      (inkl. Rechte-Trennung Leitung vs. Planung).
   4. Crystal 1.5 Light & Midnight Amber: 0 harte Farbliterale in allen beteiligten
      UI-/CSS-Dateien, WCAG-2.2-AA-Basis (Text+Symbol, >= 44 px Zielgröße,
      forced-colors / reduced-transparency / contrast) und 320px-Tauglichkeit.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PLANUNGS_FELD_INFO,
  pruefePlanungsKonfig,
  regelFeldBestandHinweis,
  zielFuerReifeLuecke,
  reifePunkteFuerAnzeige,
  reifeUrteilMitKonfig,
  sprungAusfuehren,
} from "../src/lib/planungsreife-konfig.js";
import { Planungsreife, reifeFuerMonat } from "../src/ansichten/planungsreife.jsx";
import { PlanungsreifeKarte, AutoEntwurfBereich, lesePlanerModus } from "../src/ansichten/automatisierung/PlanungsreifeKarte.jsx";
import { AutomatikEinstellungen } from "../src/ansichten/automatisierung/AutomatikEinstellungen.jsx";
import { PlanerSteuerungAnsicht } from "../src/ansichten/planer-steuerung.jsx";
import { Regelwerk, RegelZahlFeld } from "../src/ansichten/regelwerk.jsx";
import { planerZustand } from "../src/lib/planer-oberflaeche.js";

const lies = (pfad) => readFileSync(new URL(`../${pfad}`, import.meta.url), "utf8");

function vollBetrieb(extra = {}) {
  return {
    id: "m1",
    name: "Testbetrieb",
    einheitLabel: "Bereich",
    einheiten: [{ id: "e1", name: "Station 1" }],
    personen: [
      {
        id: "p1",
        vorname: "Anna",
        nachname: "Leitung",
        rolle: "leitung",
        status: "aktiv",
        eintritt: "2024-01-01",
        wochenstunden: 40,
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
        qualifikationen: ["q1"],
      },
      {
        id: "p2",
        vorname: "Ben",
        nachname: "Planer",
        rolle: "planer",
        status: "aktiv",
        eintritt: "2024-01-01",
        wochenstunden: 38.5,
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
        qualifikationen: ["q1"],
      },
    ],
    qualifikationen: [{ id: "q1", name: "Fachkraft" }],
    dienstarten: [{
      id: "F",
      name: "Früh",
      start: "06:00",
      ende: "14:00",
      pause: 30,
      mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
      mindestQual: { q1: 1 },
    }],
    abwesenheiten: [],
    freigaben: {},
    vorgaben: [{ id: "v1", regelart: "blockregel", status: "aktiv", parameter: { wochentage: [5, 6] } }],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
    },
    ...extra,
  };
}

function sitzFuer(m, rolle = "leitung") {
  const person = m.personen.find((p) => p.rolle === rolle) || { id: "x1", vorname: "Test", nachname: "Nutzer", rolle };
  return { rolle: "kunde", zugangRolle: rolle, mandant: m, person, demo: false };
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
});
afterAll(() => { vi.useRealTimers(); });

describe("P0-A H2 — Konfigurationsprüfung ohne erfundene Standardwerte", () => {
  it("meldet alle drei Pflichtgrenzen, wenn einstellungen fehlen oder leer sind", () => {
    const ohne = pruefePlanungsKonfig({ personen: [] });
    expect(ohne.map((x) => x.feld)).toEqual(["ruhezeit", "maxFolge", "maxNachtFolge"]);
    for (const b of ohne) {
      expect(b.prioritaet).toBe("kritisch");
      expect(b.text).toMatch(/kein Standardwert still vorausgesetzt/i);
      expect(b.sprung.view).toBe("betrieb");
      expect(b.sprung.label).toBe("Jetzt festlegen");
    }
    expect(reifeUrteilMitKonfig({ urteil: "bereit", luecken: [] }, {})).toBe("nicht_bereit");
  });

  it("erkennt ungültige Werte für ruhezeit, maxFolge und maxNachtFolge (inkl. 0)", () => {
    const m = vollBetrieb({
      einstellungen: { ruhezeit: 10, maxFolge: 2.5, maxNachtFolge: 0 },
    });
    const befunde = pruefePlanungsKonfig(m);
    expect(befunde.map((x) => [x.feld, x.art])).toEqual([
      ["ruhezeit", "unter_minimum"],
      ["maxFolge", "ungueltig"],
      ["maxNachtFolge", "nicht_bewertbar"],
    ]);
    expect(befunde[0].sprung.anker).toBe("regel-ruhezeit");
    expect(befunde[1].sprung.anker).toBe("regel-maxFolge");
    expect(befunde[2].sprung.anker).toBe("regel-maxNachtFolge");
    expect(befunde[2].text).toContain("Nachtdienste nicht bewerten");
    expect(pruefePlanungsKonfig(vollBetrieb())).toEqual([]);
  });

  it("weist String-Werte wie '11' bei ruhezeit oder '6' bei maxFolge als ungültig ab", () => {
    const befunde = pruefePlanungsKonfig(vollBetrieb({
      einstellungen: { ruhezeit: "11", maxFolge: "6", maxNachtFolge: -1 },
    }));
    expect(befunde).toHaveLength(3);
    expect(befunde.every((b) => b.art === "ungueltig")).toBe(true);
  });

  it("ordnen strukturierte planungsreife-Ziele den echten Ansichts-IDs zu", () => {
    expect(zielFuerReifeLuecke({ ziel: { ansicht: "dienstarten", bereich: "zeiten" } }))
      .toMatchObject({ view: "dienste", feldLabel: "Schichtzeiten (Beginn / Ende)", label: "Jetzt festlegen", recht: "org.edit" });
    expect(zielFuerReifeLuecke({ ziel: { ansicht: "qualifikationen" } }))
      .toMatchObject({ view: "betrieb", anker: "betrieb-qualifikationen", feldLabel: "Qualifikationen", label: "Jetzt festlegen" });
    expect(zielFuerReifeLuecke({ ziel: { ansicht: "personal", bereich: "vertragsstunden" } }))
      .toMatchObject({ view: "personal", feldLabel: "Vertragsstunden", label: "Jetzt festlegen" });
    expect(zielFuerReifeLuecke({ ziel: { ansicht: "schichtsystem" } }))
      .toMatchObject({ view: "folge", feldLabel: "Schichtsystem / Schichtfolge" });
    expect(zielFuerReifeLuecke({ ziel: { ansicht: "vorgaben" } }))
      .toMatchObject({ view: "einstellungen", anker: "einstellungen-vorgaben" });
    expect(zielFuerReifeLuecke({ ziel: { ansicht: "abwesenheiten" } }))
      .toMatchObject({ view: "antraege" });
    expect(zielFuerReifeLuecke({ ziel: { ansicht: "freigabe" } }))
      .toMatchObject({ view: "plan" });
  });

  it("sprungAusfuehren ruft gehZu mit der exakten Zielansicht auf", () => {
    const ziele = [];
    const ok = sprungAusfuehren((v) => ziele.push(v), { view: "betrieb", anker: PLANUNGS_FELD_INFO.maxNachtFolge.anker });
    expect(ok).toBe(true);
    expect(ziele).toEqual(["betrieb"]);
    expect(sprungAusfuehren(null, { view: "betrieb" })).toBe(false);
  });
});

describe("P0-A H2 — Rendering, Fehlermeldungen & Korrektur-Actions", () => {
  it("Planungsreife zeigt fehlende Pflichtregeln, fehlende Schichtzeiten und fehlende Qualifikation mit 'Jetzt festlegen'", () => {
    const m = vollBetrieb({
      einstellungen: {},
      dienstarten: [{ id: "F", name: "Früh", start: "", ende: "", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: { fehlendQ: 1 } }],
    });
    const html = renderToStaticMarkup(h(Planungsreife, {
      m,
      ym: "2027-01",
      heute: "2026-12-20",
      sitz: sitzFuer(m, "leitung"),
      gehZu: () => {},
    }));
    expect(html).toContain("nicht bereit");
    expect(html).toContain("Mindestruhezeit zwischen Diensten in Stunden");
    expect(html).toContain("Höchstzahl Dienste in Folge");
    expect(html).toContain("Höchstzahl Nachtdienste in Folge");
    expect(html).toContain("Schichtzeiten (Beginn / Ende)");
    expect(html).toContain("Qualifikationen");
    expect(html).toContain("Jetzt festlegen: Mindestruhezeit zwischen Diensten in Stunden");
    expect(html).toContain("Jetzt festlegen: Höchstzahl Dienste in Folge");
    expect(html).toContain("Jetzt festlegen: Höchstzahl Nachtdienste in Folge");
    expect(html).toContain("Jetzt festlegen: Schichtzeiten (Beginn / Ende)");
    expect(html).toContain("Jetzt festlegen: Qualifikationen");
    expect(html).not.toMatch(/Standardwert\s+(11|6|4)\b/);
  });

  it("PlanungsreifeKarte zeigt echte lueckenPriorisiert und trennt Rechte (Leitung vs. Planung)", () => {
    const m = vollBetrieb({ einstellungen: { ruhezeit: 11, maxFolge: 6 } });
    m.dienstarten[0].start = "";
    const htmlLeitung = renderToStaticMarkup(h(PlanungsreifeKarte, {
      sitz: sitzFuer(m, "leitung"),
      ym: "2027-01",
      gehZu: () => {},
      nurBeiLuecken: true,
    }));
    expect(htmlLeitung).toContain("Noch nicht bereit");
    expect(htmlLeitung).toContain("Höchstzahl Nachtdienste in Folge");
    expect(htmlLeitung).toContain("Schichtzeiten (Beginn / Ende)");
    expect(htmlLeitung).toContain("Jetzt festlegen");
    expect(htmlLeitung).toContain("Kritisch");

    const htmlPlaner = renderToStaticMarkup(h(PlanungsreifeKarte, {
      sitz: sitzFuer(m, "planer"),
      ym: "2027-01",
      gehZu: () => {},
      nurBeiLuecken: true,
    }));
    expect(htmlPlaner).toContain("Änderung durch die Leitung");
    expect(htmlPlaner).not.toContain("Jetzt festlegen: Höchstzahl Nachtdienste in Folge");
  });

  it("PlanerSteuerungAnsicht und AutomatikEinstellungen zeigen fehlende Konfiguration direkt am Einstieg", () => {
    const m = vollBetrieb({ einstellungen: { ruhezeit: 10, maxFolge: 0, maxNachtFolge: undefined } });
    const reife = reifeFuerMonat(m, "2027-01", "2026-12-20").reife;
    const konfigLuecken = reifePunkteFuerAnzeige(reife, m, { max: 6 }).eintraege;
    const htmlSteuerung = renderToStaticMarkup(h(PlanerSteuerungAnsicht, {
      z: planerZustand(m.einstellungen, { freigegeben: true, reife, monatText: "Januar 2027" }),
      konfigLuecken,
      gehZu: () => {},
      darfRecht: () => true,
    }));
    expect(htmlSteuerung).toContain('data-testid="planer-konfig-luecken"');
    expect(htmlSteuerung).toContain("Jetzt festlegen: Mindestruhezeit zwischen Diensten in Stunden");
    expect(htmlSteuerung).toContain("Jetzt festlegen: Höchstzahl Dienste in Folge");
    expect(htmlSteuerung).toContain("Jetzt festlegen: Höchstzahl Nachtdienste in Folge");

    const htmlAuto = renderToStaticMarkup(h(AutomatikEinstellungen, {
      sitz: sitzFuer(m, "leitung"),
      akt: {},
      gehZu: () => {},
    }));
    expect(htmlAuto).toContain('aria-label="Offene Pflichtangaben für die automatische Planung"');
    expect(htmlAuto).toContain("Jetzt festlegen: Höchstzahl Nachtdienste in Folge");
    expect(htmlAuto).toContain("keine Standardwerte still vorausgesetzt");
  });

  it("Regelwerk besitzt exakte Ziel-Anker und warnt bei fehlendem/ungültigem maxFolge oder maxNachtFolge", () => {
    expect(regelFeldBestandHinweis("maxFolge", undefined)).toMatch(/kein Standardwert still vorausgesetzt/);
    expect(regelFeldBestandHinweis("maxNachtFolge", 0)).toMatch(/nicht bewerten/);
    expect(regelFeldBestandHinweis("maxFolge", 6)).toBeNull();

    const feldHtml = renderToStaticMarkup(h(RegelZahlFeld, {
      k: "maxNachtFolge",
      label: "Höchstzahl Nachtdienste in Folge",
      wert: 0,
      setze: () => {},
    }));
    expect(feldHtml).toContain('id="regel-maxNachtFolge"');
    expect(feldHtml).toContain('role="status"');
    expect(feldHtml).toContain("Mit 0 kann die automatische Planung Nachtdienste nicht bewerten");

    const rwHtml = renderToStaticMarkup(h(Regelwerk, { m: vollBetrieb({ einstellungen: {} }), akt: {} }));
    expect(rwHtml).toContain('id="betrieb-regelwerk"');
    expect(rwHtml).toContain('id="regel-ruhezeit"');
    expect(rwHtml).toContain('id="regel-maxFolge"');
    expect(rwHtml).toContain('id="regel-maxNachtFolge"');
  });
});

describe("P0-A H2 — Verdrahtung, Crystal-1.5-Tokens (0 harte Farbliterale) & WCAG 2.2 AA", () => {
  const DATEIEN = [
    "src/lib/planungsreife-konfig.js",
    "src/crystal15/automatisierung-ui.css",
    "src/ansichten/planungsreife.jsx",
    "src/ansichten/automatisierung/PlanungsreifeKarte.jsx",
    "src/ansichten/automatisierung/AutomatikEinstellungen.jsx",
    "src/ansichten/planer-steuerung.jsx",
    "src/ansichten/regelwerk.jsx",
  ];

  it("0 harte Farbliterale (#hex, rgb, rgba, hsl, hsla) in allen P0A-Reife-UI-Dateien", () => {
    const farbRe = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/;
    for (const pfad of DATEIEN) {
      const quelle = lies(pfad).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(farbRe.test(quelle), `Harte Farbe in ${pfad}`).toBe(false);
    }
  });

  it("CSS nutzt ausschließlich Tokens, >= 44 px Zielgrößen sowie Kontrast-/Forced-Colors-Rückfälle", () => {
    const css = lies("src/crystal15/automatisierung-ui.css");
    expect(css).toContain("var(--v4-danger)");
    expect(css).toContain("var(--v4-danger-light)");
    expect(css).toContain("var(--v4-warn)");
    expect(css).toContain("var(--v4-warn-light)");
    expect(css).toContain("var(--v4-text)");
    expect(css).toContain("var(--v4-dim)");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("forced-colors: active");
    expect(css).toContain("prefers-reduced-transparency: reduce");
    expect(css).toContain("prefers-contrast: more");
  });

  it("alle Einstiegspunkte reichen gehZu und Ziel-Anker sauber durch", () => {
    expect(lies("src/App.jsx")).toContain('id="betrieb-qualifikationen"');
    expect(lies("src/App.jsx")).toMatch(/<Monatsplan[^>]*gehZu=\{setView\}/);
    expect(lies("src/App.jsx")).toMatch(/<Assistent[^>]*gehZu=\{setView\}/);
    expect(lies("src/ansichten/monatsplan.jsx")).toContain('<PlanungsreifeKarte sitz={sitz} ym={ym} gehZu={gehZu} nurBeiLuecken aktuelleAnsicht="plan" />');
    expect(lies("src/ansichten/einstellungen.jsx")).toContain('id="einstellungen-vorgaben"');
    expect(lies("src/ansichten/einstellungen.jsx")).toContain("<PlanerSteuerung sitz={sitz} akt={akt} gehZu={gehZu} />");
    expect(lies("src/ansichten/einstellungen.jsx")).toContain("<AutomatikEinstellungen sitz={sitz} akt={akt} gehZu={gehZu} />");
  });
});

describe("FB1-10 — AutoEntwurfBereich zeigt Status, Zeitraum, Besetzung, Konflikte & zweistufige Übernahme", () => {
  const musterEntwurf = (extra = {}) => ({
    aufgabeId: "auto-0123456789abcdef01234567",
    ym: "2027-02",
    basis: `sha256:${"a".repeat(64)}`,
    entwurfHash: null,
    status: "ok",
    teilplan: false,
    aktuell: true,
    uebernommen: false,
    veroeffentlicht: false,
    erzeugtAm: "2026-12-20T10:00:00.000Z",
    gesetzt: [
      { personId: "p1", datum: "2027-02-01", dienstId: "F", art: "aufbau" },
      { personId: "p2", datum: "2027-02-02", dienstId: "F", art: "aufbau" },
    ],
    tageszuordnungen: [],
    offen: [],
    ursachenUnvollstaendig: 0,
    angeheftet: 1,
    ausgeschlosseneIds: null,
    voraussetzungen: [],
    rang: { gesetz: 0, muss: 0 },
    nichtBewertet: [],
    bericht: { ok: true, zusammenfassung: { stellen: { gesamt: 2, voll: 2, offen: 0, bedarfOffen: 0 } } },
    ...extra,
  });

  it("rendert bereiten Auto-Entwurf mit Besetzungsdaten, Zeitraum, Nicht-veröffentlicht-Status und Prüf-Knopf", () => {
    const m = vollBetrieb();
    const html = renderToStaticMarkup(h(AutoEntwurfBereich, {
      m,
      entwurf: musterEntwurf(),
      entwurfZiel: "entwurf",
      darfUebernehmen: true,
    }));
    expect(html).toContain('data-testid="auto-entwurf-bereich"');
    expect(html).toContain("Auto-Entwurf · 2027-02");
    expect(html).toContain("01.02.2027 – 02.02.2027");
    expect(html).toContain("Entwurf bereit");
    expect(html).toContain("Nicht veröffentlicht");
    expect(html).toContain("Unveröffentlichter Monatsentwurf");
    expect(html).toContain("Anna Leitung");
    expect(html).toContain("Früh");
    expect(html).toContain("2 / 2");
    expect(html).toContain("Auto-Entwurf prüfen");
    expect(html).not.toContain("Übernahme bestätigen");
  });

  it("zeigt Bestätigungsschritt erst nach bestandener Prüfung für exakt dieselbe Revision", () => {
    const m = vollBetrieb();
    const entwurf = musterEntwurf();
    const html = renderToStaticMarkup(h(AutoEntwurfBereich, {
      m,
      entwurf,
      entwurfZiel: "plan",
      darfUebernehmen: true,
      pruefStand: { aufgabeId: entwurf.aufgabeId, basis: entwurf.basis, entwurfHash: null, anzahl: 2, ziel: "plan" },
    }));
    expect(html).toContain("Prüfung bestanden:");
    expect(html).toContain("Es wurde noch nichts geschrieben.");
    expect(html).toContain("Übernahme bestätigen (2)");
    expect(html).toContain("Abbrechen");
  });

  it("rendert Teilplan-, Konflikt- und Veraltet-Hinweise und sperrt Übernahme bei veraltet / übernommen / ohne Recht", () => {
    const m = vollBetrieb();
    const teilplanHtml = renderToStaticMarkup(h(AutoEntwurfBereich, {
      m,
      entwurf: musterEntwurf({
        status: "teilplan",
        teilplan: true,
        ausgeschlosseneIds: { personen: ["p2"] },
        voraussetzungen: [{ punkt: "vertragsstunden", text: "Vertragsstunden fehlen" }],
        offen: [{ datum: "2027-02-03", dienstId: "F", grund: "ruhezeit" }],
        ursachenUnvollstaendig: 1,
        nichtBewertet: ["wunsch"],
      }),
      darfUebernehmen: false,
    }));
    expect(teilplanHtml).toContain("Teilplan bereit");
    expect(teilplanHtml).toContain("1 Person vorerst ausgeklammert");
    expect(teilplanHtml).toContain("Vertragsstunden fehlen");
    expect(teilplanHtml).toContain("1 offene Stelle unbesetzt");
    expect(teilplanHtml).toContain("03.02.2027 Früh (Ruhezeit unterschritten)");
    expect(teilplanHtml).toContain("Ursachenanalyse für 1 Stelle unvollständig");
    expect(teilplanHtml).toContain("wunsch");
    expect(teilplanHtml).not.toContain("Auto-Entwurf prüfen");

    const veraltetHtml = renderToStaticMarkup(h(AutoEntwurfBereich, {
      m,
      entwurf: musterEntwurf({ aktuell: false }),
      darfUebernehmen: true,
    }));
    expect(veraltetHtml).toContain("Veraltet");
    expect(veraltetHtml).toContain("Plan oder Regeln wurden nach der Erstellung geändert");
    expect(veraltetHtml).not.toContain("Auto-Entwurf prüfen");

    const uebernommenHtml = renderToStaticMarkup(h(AutoEntwurfBereich, {
      m,
      entwurf: musterEntwurf({ uebernommen: true, uebernommenAm: "2026-12-20T10:15:00.000Z", uebernommenAnzahl: 2 }),
      darfUebernehmen: true,
      onNeuLaden: () => {},
    }));
    expect(uebernommenHtml).toContain("Übernommen");
    expect(uebernommenHtml).toContain("(2 Einteilungen)");
    expect(uebernommenHtml).toContain("Ansicht neu laden");
    expect(uebernommenHtml).not.toContain("Auto-Entwurf prüfen");
  });
});

describe("FB1-15 — PlanungsreifeKarte liest Modus aus kiSteuerung statt automatisierung.modus (fail-closed)", () => {
  const AM = "2026-12-20T08:00:00.000Z";
  const kiFrei = (extra = {}) => ({
    betrieb: { an: true, am: AM },
    betriebsratFrage: { antwort: "nein", am: AM },
    planerSchalter: { an: true, am: AM },
    ...extra,
  });
  const renderKarte = (einstellungen, rolle = "leitung") => {
    const m = vollBetrieb({ einstellungen });
    return renderToStaticMarkup(h(PlanungsreifeKarte, {
      sitz: sitzFuer(m, rolle),
      ym: "2027-01",
      gehZu: () => {},
    }));
  };

  it("ignoriert totes Feld einstellungen.automatisierung.modus ohne kiSteuerung", () => {
    const html = renderKarte({
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      automatisierung: { modus: "automatisch" },
    });
    expect(html).toContain("Automatische Planung: <b>Deaktiviert</b>");
    expect(html).not.toContain("Auto-Entwurf anstoßen");
  });

  it("zeigt gültigen kiSteuerung-Modus (automatisch / knopfdruck) auch bei widersprechendem automatisierung.modus", () => {
    const autoHtml = renderKarte({
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      automatisierung: { modus: "deaktiviert" },
      kiSteuerung: kiFrei({ planerModus: { modus: "automatisch", am: AM } }),
    });
    expect(autoHtml).toContain("Automatische Planung: <b>Aktiv (Entwurf)</b>");
    expect(autoHtml).toContain("Auto-Entwurf anstoßen");

    const knopfHtml = renderKarte({
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      automatisierung: { modus: "automatisch" },
      kiSteuerung: kiFrei(),
    });
    expect(knopfHtml).toContain("Automatische Planung: <b>Auf Knopfdruck</b>");
    expect(knopfHtml).not.toContain("Auto-Entwurf anstoßen");
  });

  it("fällt bei fehlendem, gesperrtem oder unlesbarem kiSteuerung-Stand fail-closed auf Deaktiviert zurück", () => {
    const faelle = [
      ["kiSteuerung String", "kaputt"],
      ["kiSteuerung null", null],
      ["kiSteuerung Array", []],
      ["Hauptschalter aus", kiFrei({ betrieb: { an: false, am: AM }, planerModus: { modus: "automatisch", am: AM } })],
      ["Pause aktiv", kiFrei({ pause: { aktiv: true, am: AM }, planerModus: { modus: "automatisch", am: AM } })],
      ["Betriebsrat ja ohne Aufhebung", kiFrei({ betriebsratFrage: { antwort: "ja", am: AM }, planerModus: { modus: "automatisch", am: AM } })],
      ["planerModus ohne Zeitstempel", kiFrei({ planerModus: { modus: "automatisch" } })],
      ["planerModus unbekannt", kiFrei({ planerModus: { modus: "ungueltig", am: AM } })],
      ["planerSchalter aus", kiFrei({ planerSchalter: { an: false, am: AM }, planerModus: { modus: "automatisch", am: AM } })],
    ];
    for (const [name, kiSteuerung] of faelle) {
      const html = renderKarte({ ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, kiSteuerung });
      expect(html, name).toContain("Automatische Planung: <b>Deaktiviert</b>");
      expect(html, name).not.toContain("Auto-Entwurf anstoßen");
    }
  });

  it("lesePlanerModus prüft Server-Antwort strikt und schützt vor kaputten/werfenden Einstellungen", () => {
    const aktivM = vollBetrieb({
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        maxNachtFolge: 4,
        automatisierung: { modus: "automatisch" },
        kiSteuerung: kiFrei({ planerModus: { modus: "automatisch", am: AM } }),
      },
    });
    expect(lesePlanerModus({ ok: true, modus: "aus" }, aktivM)).toBe("aus");
    expect(lesePlanerModus({ ok: true, modus: "knopfdruck" }, aktivM)).toBe("knopfdruck");
    expect(lesePlanerModus({ ok: true, modus: "automatisch" }, vollBetrieb())).toBe("automatisch");
    expect(lesePlanerModus({ ok: true }, aktivM)).toBe("aus");
    expect(lesePlanerModus({ ok: true, modus: "kaputt" }, aktivM)).toBe("aus");
    expect(lesePlanerModus(null, { einstellungen: "kaputt" })).toBe("aus");
    expect(lesePlanerModus(null, null)).toBe("aus");
    const werfend = {};
    Object.defineProperty(werfend, "einstellungen", { get() { throw new Error("defekt"); } });
    expect(lesePlanerModus(null, werfend)).toBe("aus");
  });
});
