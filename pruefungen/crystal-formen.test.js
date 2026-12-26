/* ==========================================================================
   CRYSTAL 1.5 — Charakteristische Formen & Startseiten-Hierarchie (V3 § 5/6)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import {
  CrystalKarte, CrystalStufenKarte, CrystalAussparung, CrystalEinlass,
  CrystalPfeil, CrystalKonturReflex, CrystalHinweisKompakt,
  stufenPfad, stufenLichtX, aussparungPfad, syncSquircleFallback, RIM_SKALIERUNG,
} from "../src/crystal15/CrystalFormen.jsx";
import { naechsteUebergabe, HeuteErledigen } from "../src/komponenten/startkacheln.jsx";
import { ResturlaubBand, BestandGroesseHinweis } from "../src/ansichten/resturlaub-hinweise.jsx";
import { Offlineleiste } from "../src/ansichten/speicherlage.jsx";
import { einrichtungsstand } from "../src/lib/fachlogik.js";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

describe("crystal-formen.css: reine Struktur, Barrierefreiheit, Druck", () => {
  const css = lies("src/crystal15/crystal-formen.css").replace(/\/\*[\s\S]*?\*\//g, " ");
  it("enthält keine Farbliterale, keine eigene Schrift und keine Netzadressen", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|color-mix\(/);
    expect(css.replace(/font-family:\s*inherit/g, "")).not.toMatch(/font-family/);
    expect(css).not.toMatch(/https?:\/\/|@import/);
  });
  it("alle Rückfälle für Barrierefreiheit, Druck, Bewegung und Touch vorhanden", () => {
    expect(css).toContain(".feldmodus");
    expect(css).toContain("prefers-reduced-transparency: reduce");
    expect(css).toContain("prefers-contrast: more");
    expect(css).toContain("forced-colors: active");
    expect(css).toContain("@media print");
    expect(css).toContain("@supports not ((backdrop-filter: blur(1px))");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("pointer: coarse");
  });
});

describe("CrystalFormen.jsx: Bausteine, Pfade, SSR-Sicherheit", () => {
  it("stufenPfad, stufenLichtX, RIM_SKALIERUNG und aussparungPfad entsprechen der Original-Geometrie", () => {
    expect(RIM_SKALIERUNG).toBe(1.11);
    expect(stufenPfad(600, 300, 180, 420, 64)).toMatch(/^M36\.0 0 H250\.0 C.+350\.0 64\.0/);
    expect(stufenLichtX(180, 420)).toBeCloseTo(300 - 50 * 0.52, 4);
    expect(stufenPfad(0, 0, 10, 20, 30)).toBe("");
    expect(aussparungPfad(400, 280, 140, 32)).toMatch(/^M[\d.]+ 0 H[\d.]+ .+a[\d.]+ [\d.]+ 0 0 0 0 [\d.]+.+ Z$/);
    expect(aussparungPfad(0, 0, 100)).toBe("");
    expect(() => syncSquircleFallback()()).not.toThrow();
  });

  it("alle Komponenten rendern barrierefrei und ohne Farbliterale im Markup", () => {
    const html = [
      renderToStaticMarkup(h(CrystalKarte, { asymmetrisch: true, "aria-label": "Test" }, "Inhalt")),
      renderToStaticMarkup(h(CrystalStufenKarte, { oben: [h("span", { key: "a" }, "Links"), h("span", { key: "b" }, "Rechts")] }, "Körper")),
      renderToStaticMarkup(h(CrystalAussparung, { aktiv: true }, h("button", { type: "button", "data-c15f-zeile": "" }, "Zeile"))),
      renderToStaticMarkup(h(CrystalEinlass, { als: "button" }, "Aktion")),
      renderToStaticMarkup(h(CrystalPfeil, { variante: "akzent", "aria-label": "Öffnen" })),
      renderToStaticMarkup(h(CrystalKonturReflex, { pfad: "M0 0 H10", breite: 10, hoehe: 10, lichtX: 5, flare: true })),
      renderToStaticMarkup(h(CrystalHinweisKompakt, { titel: "Hinweis", aktion: h("button", { type: "button" }, "OK") }, "Details-Text")),
    ].join("\n");
    expect(html).toContain("c15f-karte c15f-asym");
    expect(html).toContain("c15f-stufe");
    expect(html).toContain("c15f-aussparung");
    expect(html).toContain("c15f-einlass");
    expect(html).toContain("c15f-pfeil--akzent");
    expect(html).toContain("c15f-stufen-kante");
    expect(html).toContain("c15f-stufen-flare");
    expect(html).toContain('data-c15f-rim-skala="1.11"');
    expect(html).toContain("<details");
    expect(html).toContain("<summary>Details</summary>");
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });
});

describe("Startseiten-Hierarchie & reale Übergabe", () => {
  it("prioritaeten.jsx zeigt StartBento vor StartAktionen", () => {
    const q = lies("src/ansichten/prioritaeten.jsx");
    expect(q.indexOf("<StartBento")).toBeGreaterThan(-1);
    expect(q.indexOf("<StartAktionen")).toBeGreaterThan(-1);
    expect(q.indexOf("<StartBento")).toBeLessThan(q.indexOf("<StartAktionen"));
  });

  it("naechsteUebergabe liest nur echte Schicht-Endzeiten (kein erfundener Wert)", () => {
    expect(naechsteUebergabe([])).toBeNull();
    expect(naechsteUebergabe([{ da: { name: "Ohne Zeit" } }])).toBeNull();
    expect(naechsteUebergabe([{ da: { ende: "14:00" } }, { da: { ende: "22:00" } }])).toMatch(/^\d{2}:\d{2}$/);
  });

  it("ResturlaubBand ist platzsparend aufklappbar, Inhalt & Aktion bleiben erhalten", () => {
    const html = renderToStaticMarkup(h(ResturlaubBand, { anzahl: 2, onVerschicken: () => {} }));
    expect(html).toContain("2 Hinweise zum Resturlaub fällig.");
    expect(html).toContain("Jetzt verschicken");
    expect(html).toContain("<details");
    expect(html).toContain("CENTRIC lässt keinen Urlaub automatisch verfallen.");
  });

  it("HeuteErledigen nutzt CrystalAussparung mit kreisförmigem Pfeilzeiger und data-c15f-zeile", () => {
    const html = renderToStaticMarkup(h(HeuteErledigen, {
      oben: [{ id: "luecke", zahl: 2, einheit: "Plätze", titel: "Heute fehlt Besetzung", ton: "danger", knopf: "Lücken schließen", weg: () => {} }],
    }));
    expect(html).toContain("c15f-aussparung");
    expect(html).toContain("c15f-pfeil--akzent");
    expect(html).toContain('data-c15f-zeile=""');
    expect(html).toContain("Heute fehlt Besetzung");
  });

  it("Lagebild, Offene Schichten und Dienstbuch nutzen charakteristische Crystal-Formklassen ohne Farbliterale", () => {
    const lage = lies("src/ansichten/lagebild.jsx");
    const offene = lies("src/ansichten/offeneschichten.jsx");
    const prio = lies("src/ansichten/prioritaeten.jsx");
    expect(lage).toContain("c15f-karte c15f-asym");
    expect(lage).toContain("c15f-achtung-zeile");
    expect(offene).toContain("c15f-karte c15f-asym");
    expect(offene).toContain("c15f-luecke-zeile");
    expect(prio).toContain("<CrystalKarte als=\"div\" asymmetrisch className=\"c15f-dienstbuch\">");
    for (const [name, q] of [["lagebild", lage], ["offeneschichten", offene], ["prioritaeten", prio]]) {
      const ohne = q.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, "");
      expect(ohne, name).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    }
  });
});

describe("V3 § 6 — Alle 9 Pflichtzustände der Desktop-Startseite", () => {
  const HEUTE = "2026-11-04";
  const S2 = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
  const akt = new Proxy({}, { get: () => () => {} });
  let A;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(berlinZeitpunkt(HEUTE, "11:00")));
    A = await import("../src/App.jsx");
  }, 120000);
  afterAll(() => { vi.useRealTimers(); });

  const sitzVon = (m, rolle = "leitung") => {
    const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
    if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
    const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
    return {
      rolle: "kunde",
      db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } },
      mandant: ms,
      person: ms.personen.find((p) => p.id === rolle),
    };
  };

  const grundBetrieb = ({ soll = 1, besetzt = 1, mitEinrichtung = false } = {}) => {
    const m = A.leererMandant("R2-Zustaende", "pflege");
    const e0 = m.einheiten[0];
    const DA = m.dienstarten[0].id;
    m.einheiten = [{ ...e0, name: "WB Eins", bedarf: soll > 0 ? { [DA]: S2(soll) } : {} }];
    const e = m.einheiten[0].id;
    const pers = [
      { ...A.zugangsPerson("leitung", e, 1), id: "leitung", vorname: "Lena", nachname: "Leitung" },
    ];
    for (let i = 0; i < Math.max(besetzt, 1); i++) {
      pers.push({ ...A.zugangsPerson("mitarbeiter", e, i + 2), id: `m${i + 1}`, vorname: "M", nachname: `${i + 1}` });
    }
    m.personen = pers;
    m.abweichungen = {};
    for (let i = 0; i < besetzt; i++) m.abweichungen[`m${i + 1}|${HEUTE}`] = DA;
    if (!mitEinrichtung) {
      m.einrichtungAbgeschlossen = true;
      m.freigaben = { [HEUTE.slice(0, 7)]: { stand: 1 } };
      m.einstellungen = { ...(m.einstellungen || {}), betriebsregelnGeprueft: true };
    }
    return { m, e, DA };
  };

  const renderStart = (m, rolle = "leitung") =>
    renderToStaticMarkup(h(A.Prioritaeten, { sitz: sitzVon(m, rolle), akt, gehZu: () => {}, oeffneTag: () => {} }));

  it("1. Normalbetrieb: Bento vor Schnellwegen, reale Kernkennzahlen", () => {
    const { m } = grundBetrieb({ soll: 1, besetzt: 1 });
    const html = renderStart(m);
    expect(html.indexOf('aria-label="Heute im Dienst"')).toBeGreaterThan(-1);
    expect(html.indexOf('aria-label="Heute zu erledigen"')).toBeGreaterThan(-1);
    expect(html.indexOf('class="st-bento')).toBeLessThan(html.indexOf('class="c15f-schnellwege-kopf"'));
  });

  it("2. Offlinebetrieb: Offlineleiste sofort ohne Klick sichtbar (kein details)", () => {
    const { m } = grundBetrieb();
    const html = renderToStaticMarkup(h(Offlineleiste, { lage: { geholt: new Date(berlinZeitpunkt(HEUTE, "10:50")).toISOString() }, m, ym: HEUTE.slice(0, 7) }));
    expect(html).toContain('role="status"');
    expect(html).toContain("Keine Verbindung");
    expect(html).not.toContain("<details");
  });

  it("3. Leerer Betrieb: kein 0/0, kein Meter, ruhiger c15f-einlass-Leerzustand", () => {
    const m = A.leererMandant("Leer", "pflege");
    m.einheiten = [{ ...m.einheiten[0], bedarf: {} }];
    m.dienstarten = m.dienstarten.map((d) => ({ ...d, mindest: S2(0) }));
    m.personen = [{ ...A.zugangsPerson("leitung", m.einheiten[0].id, 1), id: "leitung", vorname: "Neu", nachname: "Betrieb" }];
    const html = renderStart(m);
    expect(html).not.toContain('role="meter"');
    expect(html).not.toMatch(/\b0\/0\b/);
    expect(html).toContain("Heute ist kein Bedarf festgelegt.");
  });

  it("4. Vollständig eingerichteter Betrieb: Erfüllt, alle Dienste besetzt", () => {
    const m = A.leererMandant("Voll", "pflege");
    const e0 = m.einheiten[0];
    const bedarf = Object.fromEntries(m.dienstarten.map((da) => [da.id, S2(1)]));
    m.einheiten = [{ ...e0, name: "WB Eins", bedarf }];
    m.dienstarten = m.dienstarten.map((d) => ({ ...d, mindest: S2(1) }));
    const e = m.einheiten[0].id;
    m.personen = [
      { ...A.zugangsPerson("leitung", e, 1), id: "leitung", vorname: "Lena", nachname: "Leitung" },
      ...m.dienstarten.map((da, i) => ({ ...A.zugangsPerson("mitarbeiter", e, i + 2), id: `v${i}`, vorname: "V", nachname: `${i}` })),
    ];
    m.abweichungen = Object.fromEntries(m.dienstarten.map((da, i) => [`v${i}|${HEUTE}`, da.id]));
    m.freigaben = { [HEUTE.slice(0, 7)]: { stand: 1 } };
    const html = renderStart(m);
    expect(html).toContain('data-ton="ok"');
    expect(html).toContain("Erfüllt");
    expect(html).toContain("Alle Dienste sind besetzt.");
  });

  it("5. Offene Anträge: erscheint in Heute zu erledigen mit CrystalAussparung", () => {
    const { m } = grundBetrieb({ soll: 1, besetzt: 1 });
    m.anfragen = [{ id: "a1", typ: "abwesenheit", art: "urlaub", status: "offen", personId: "m1", von: "2026-11-10", bis: "2026-11-11", erstellt: HEUTE }];
    const html = renderStart(m);
    expect(html).toContain("c15f-aussparung");
    expect(html).toContain("Warten auf Entscheidung");
    expect(html).toContain("Anträge ansehen");
  });

  it("6. Kritische Unterbesetzung: Unterbesetzt, danger, Lücken schließen sofort sichtbar", () => {
    const { m } = grundBetrieb({ soll: 3, besetzt: 1 });
    const html = renderStart(m);
    expect(html).toContain('data-ton="danger"');
    expect(html).toContain("Unterbesetzt");
    expect(html).toContain("Heute fehlt Besetzung");
    expect(html).toContain("Lücken schließen");
  });

  it("7. Mehrere gleichzeitige Hinweise: Top-3 priorisiert, Resturlaub kompakt, Speicher/Offline sofort sichtbar", () => {
    const { m } = grundBetrieb({ soll: 3, besetzt: 1, mitEinrichtung: true });
    m.krankmeldungen = [{ id: "km1", personId: "m1", von: HEUTE, bis: HEUTE, status: "eingegangen", verlauf: [] }];
    m.anfragen = [{ id: "a1", typ: "abwesenheit", art: "urlaub", status: "offen", personId: "m2", von: "2026-11-10", bis: "2026-11-11", erstellt: HEUTE }];
    const startHtml = renderStart(m);
    const erledigen = startHtml.split('aria-label="Heute zu erledigen"')[1].split("</section>")[0];
    expect((erledigen.match(/data-c15f-zeile=""/g) || []).length).toBeLessThanOrEqual(3);
    expect(erledigen).toContain("Heute fehlt Besetzung");
    expect(erledigen).toContain("Krankmeldung zu bestätigen");

    const ru = renderToStaticMarkup(h(ResturlaubBand, { anzahl: 2, onVerschicken: () => {} }));
    expect(ru).toContain("<details");
    const speicher = renderToStaticMarkup(h(BestandGroesseHinweis, { groesse: { warnung: true, prozent: 92 } }));
    expect(speicher).toContain('role="status"');
    expect(speicher).toContain("Speichergrenze");
    expect(speicher).not.toContain("<details");
  });

  it("8. Laufende Einführung: Einrichtungskarte mit c15f-karte c15f-asym sichtbar", () => {
    const { m } = grundBetrieb({ soll: 1, besetzt: 1, mitEinrichtung: true });
    const html = renderStart(m);
    expect(html).toContain("Einrichtung");
    expect(html).toContain("c15f-karte c15f-asym");
    expect(html).toContain("Diese Schritte fehlen noch für den vollständigen Betrieb.");
  });

  it("9. Abgeschlossene Einführung: keine unnötige Einrichtungskarte mehr", () => {
    const { m, e } = grundBetrieb({ soll: 1, besetzt: 1, mitEinrichtung: false });
    m.qualifikationen = m.qualifikationen?.length ? m.qualifikationen : [{ id: "q-fk", kurz: "FK", name: "Fachkraft" }];
    m.personen = [
      ...m.personen,
      { ...A.zugangsPerson("planer", e, 99), id: "planer-1", vorname: "Petra", nachname: "Planung", qualifikationen: [m.qualifikationen[0].id] },
      { ...A.zugangsPerson("mitarbeiter", e, 100), id: "ma-2", vorname: "Max", nachname: "Muster", qualifikationen: [m.qualifikationen[0].id] },
    ];
    m.dienstarten = m.dienstarten.map((d, i) => (i === 0 ? { ...d, mindest: S2(1) } : d));
    m.einstellungen = { ...(m.einstellungen || {}), kontobeginn: "2026-01-01", betriebsregelnGeprueft: true };
    expect(einrichtungsstand(m).fertig, "Einrichtungsstand muss vollständig abgeschlossen sein").toBe(true);
    const html = renderStart(m);
    expect(html).not.toContain("Diese Schritte fehlen noch für den vollständigen Betrieb.");
    expect(html).not.toContain("c15f-karte c15f-asym");
  });
});
