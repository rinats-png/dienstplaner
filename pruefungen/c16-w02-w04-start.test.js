/* ==========================================================================
   Crystal 1.6 — W-C02 (Tagesübersicht & Informationshierarchie) &
   W-C04 (Vollständige Wochenübersicht ohne stilles .slice(0, 4)).

   Prüft echte Render-Ausgaben und reine Hilfsfunktionen mit synthetischen
   Daten: keine Uhrabhängigkeit, kein Netz, keine abgeschwächten Alt-Tests.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { startStil } from "../src/app/start-stil.js";
import { ResturlaubBand, BestandGroesseHinweis } from "../src/ansichten/resturlaub-hinweise.jsx";

const HEUTE = "2026-11-04";
const S2 = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const akt = new Proxy({}, { get: () => () => {} });

let A, SK;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt(HEUTE, "11:00")));
  A = await import("../src/App.jsx");
  SK = await import("../src/komponenten/startkacheln.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

function sitzFuer(m, rolle = "leitung") {
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
  return {
    rolle: "kunde",
    db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } },
    mandant: ms,
    person: ms.personen.find((p) => p.id === rolle),
  };
}

function betriebMitDiensten(anzahl, { unterbesetztIndizes = [], mitAntrag = false, mitKrankmeldung = false, mitSchutzkonflikt = false } = {}) {
  const m = A.leererMandant("C16-Start", "pflege");
  const e0 = m.einheiten[0];
  const vorlage = m.dienstarten[0];
  const dienstarten = Array.from({ length: anzahl }, (_, i) => ({
    ...vorlage,
    id: `D${i + 1}`,
    kurz: `D${i + 1}`,
    name: `Dienst ${i + 1}`,
    start: "06:00",
    ende: "14:00",
    pause: 30,
    mindest: S2(1),
  }));
  const bedarf = Object.fromEntries(dienstarten.map((da) => [da.id, S2(1)]));
  m.dienstarten = dienstarten;
  m.einheiten = [{ ...e0, name: "Station Nord", bedarf }];
  const eid = m.einheiten[0].id;
  const rollen = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
  const pers = rollen.map((rolle, i) => ({
    ...A.zugangsPerson(rolle, eid, i + 1),
    id: rolle,
    vorname: "Test",
    nachname: rolle,
  }));
  const abw = {};
  const tage = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"];
  dienstarten.forEach((da, i) => {
    const pid = `p${i + 1}`;
    pers.push({ ...A.zugangsPerson("mitarbeiter", eid, 20 + i), id: pid, vorname: "M", nachname: `K${i + 1}`, eintritt: "2020-01-01" });
    for (const d of tage) {
      if (unterbesetztIndizes.includes(i) && d === HEUTE) continue;
      abw[`${pid}|${d}`] = da.id;
    }
  });
  m.personen = pers;
  m.abweichungen = abw;
  m.erfassung = {};
  m.einstempeln = {};
  if (mitAntrag) {
    m.anfragen = [
      { id: "a1", typ: "abwesenheit", art: "urlaub", status: "offen", personId: "mitarbeiter", von: "2026-11-12", bis: "2026-11-13", erstellt: HEUTE },
      { id: "a2", typ: "tausch", status: "offen", personId: "p1", von: "2026-11-14", bis: "2026-11-14", erstellt: HEUTE },
    ];
  }
  if (mitKrankmeldung) {
    m.krankmeldungen = [
      { id: "km1", personId: "mitarbeiter", von: HEUTE, bis: HEUTE, status: "eingegangen", verlauf: [] },
    ];
  }
  if (mitSchutzkonflikt) {
    m.abwesenheiten = [{ id: "ab1", personId: "p1", art: "urlaub", von: HEUTE, bis: HEUTE }];
  }
  return m;
}

describe("W-C02: Tagesübersicht & Informationshierarchie", () => {
  it("hält die verbindliche Reihenfolge ein: Gruß → Leitbar (Bereich + Dienstplan) → Heute im Dienst → Heute zu erledigen → Diese Woche → Hinweise → Schnellwege", () => {
    const m = betriebMitDiensten(3, { unterbesetztIndizes: [0], mitAntrag: true });
    const html = renderToStaticMarkup(h(A.Prioritaeten, { sitz: sitzFuer(m, "leitung"), akt, gehZu: () => {}, oeffneTag: () => {} }));
    const iGruss = html.indexOf('class="st-gruss"');
    const iLeitbar = html.indexOf('class="st-leitbar"');
    const iBereich = html.indexOf('class="st-bereich"');
    const iPlan = html.indexOf('class="st-planlink"');
    const iHeld = html.indexOf('aria-label="Heute im Dienst"');
    const iErledigen = html.indexOf('aria-label="Heute zu erledigen"');
    const iWoche = html.indexOf('aria-label="Diese Woche"');
    const iSchnellwege = html.indexOf('class="c15f-schnellwege-kopf"');

    expect(iGruss).toBeGreaterThan(-1);
    expect(iLeitbar).toBeGreaterThan(iGruss);
    expect(iBereich).toBeGreaterThan(iLeitbar);
    expect(iPlan).toBeGreaterThan(iBereich);
    expect(iHeld).toBeGreaterThan(iPlan);
    expect(iErledigen).toBeGreaterThan(iHeld);
    expect(iWoche).toBeGreaterThan(iErledigen);
    expect(iSchnellwege).toBeGreaterThan(iWoche);
  });

  it("zeigt direktem Dienstplanzugang nur das rollenerlaubte Ziel (fail-closed ohne Einheit)", () => {
    const m = betriebMitDiensten(2);
    expect(SK.startPlanZiel(sitzFuer(m, "leitung"), false)).toMatchObject({ ziel: "plan", label: "Dienstplan öffnen" });
    expect(SK.startPlanZiel(sitzFuer(m, "subplaner"), false)).toMatchObject({ ziel: "einsatz", label: "Personaleinsatz öffnen" });
    const maOhneEinheitRecht = sitzFuer(m, "mitarbeiter");
    maOhneEinheitRecht.mandant.matrix = { ...(maOhneEinheitRecht.mandant.matrix || {}), mitarbeiter: ["plan.view.own", "req.create", "account.view.own"] };
    expect(SK.startPlanZiel(maOhneEinheitRecht, false)).toMatchObject({ ziel: "meine", label: "Meine Schichten" });
    expect(SK.startPlanZiel(sitzFuer(m, "subplaner"), true)).toEqual({ ziel: "meine", label: "Meine Schichten" });
    expect(SK.startPlanZiel(null, false)).toBeNull();
  });

  it("zeigt offene Anträge auch dann sichtbar, wenn 3 dringende Aufgaben „Heute zu erledigen“ füllen", () => {
    const m = betriebMitDiensten(3, { unterbesetztIndizes: [0], mitAntrag: true, mitKrankmeldung: true, mitSchutzkonflikt: true });
    const html = renderToStaticMarkup(h(SK.HeuteErledigen, {
      oben: [
        { id: "schutzkonflikt", zahl: 1, einheit: "Einteilung", titel: "Widersprechen einer Schutz- oder Einsatzregel", text: "K1 · 04.11.", ton: "danger", knopf: "Umplanen", weg: () => {} },
        { id: "luecke", zahl: 1, einheit: "Plätze", titel: "Heute fehlt Besetzung", text: "Dienst 1 0/1", ton: "danger", knopf: "Lücken schließen", weg: () => {} },
        { id: "krankmeldung", zahl: 1, einheit: "Meldung", titel: "Krankmeldung zu bestätigen", text: "Test mitarbeiter", ton: "danger", knopf: "Im Lagebild öffnen", weg: () => {} },
      ],
      antraegeStand: { anzahl: 2, details: "1 Urlaub · 1 Tausch", inOben: false, weg: () => {} },
    }));
    const t = text(html);
    expect(t).toContain("Dienst 1 0/1");
    expect(t).toContain("2 Anträge liegen vor");
    expect(t).toContain("1 Urlaub · 1 Tausch");
    expect(html).toContain('class="st-antraege-zeile"');
  });

  it("hebt fehlende Besetzung heute als nicht allein farbcodierte Pillen mit Zahl und Text hervor", () => {
    const m = betriebMitDiensten(7, { unterbesetztIndizes: [6] });
    const lage = SK.tageslage(m, HEUTE);
    const html = renderToStaticMarkup(h(SK.HeuteImDienst, { sitz: sitzFuer(m, "leitung"), lage, d0: HEUTE, oeffneTag: () => {} }));
    expect(text(html)).toContain("Dienst 7: 1 offen (0/1)");
    expect(text(html)).toContain("+1 weiterer Dienst im Tagesplan");
    expect(html.indexOf("Dienst 7")).toBeLessThan(html.indexOf("Dienst 1"));
  });

  it("bewahrt bei ResturlaubBand und BestandGroesseHinweis Dringlichkeit und Icon (nie nur Farbe)", () => {
    const rb = renderToStaticMarkup(h(ResturlaubBand, { anzahl: 3, onVerschicken: () => {} }));
    expect(rb).toContain('role="status"');
    expect(rb).toContain("3 Hinweise zum Resturlaub fällig.");
    expect(rb).toContain("<svg");
    expect(rb).toContain("Jetzt verschicken");

    const warn = renderToStaticMarkup(h(BestandGroesseHinweis, { groesse: { warnung: true, prozent: 85 } }));
    expect(warn).toContain('role="status"');
    expect(warn).toContain("<svg");

    const krit = renderToStaticMarkup(h(BestandGroesseHinweis, { groesse: { warnung: true, prozent: 100 } }));
    expect(krit).toContain('role="alert"');
    expect(krit).toContain("Speichergrenze erreicht");
  });

  it("reduziert verschachtelte Rahmen bei erhaltener Crystal-Glaskante und nutzt nur erlaubte Tokens/Radien", () => {
    const css = startStil();
    expect(css).toContain(".st-woche{grid-column:span 7;}");
    expect(css).toContain("inset 0 1px 0 var(--c15-licht)");
    expect(css).toContain(".st-leitbar");
    expect(css).toContain(".st-planlink");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });
});

describe("W-C04: Vollständige Wochenübersicht (DieseWoche)", () => {
  it("rendert bis zu 6 Dienstarten vollständig direkt ohne .slice(0, 4) und ohne Aufklappknopf", () => {
    const m = betriebMitDiensten(6);
    const html = renderToStaticMarkup(h(SK.DieseWoche, { sitz: sitzFuer(m, "leitung"), d0: HEUTE, gehZu: () => {}, oeffneTag: () => {} }));
    for (let i = 1; i <= 6; i += 1) {
      expect(html, `Dienst ${i}`).toContain(`Dienst ${i}`);
    }
    expect(html).not.toContain("st-woche-mehr");
    expect(text(html)).toContain("6 Dienstarten");
  });

  it("pinnt unterbesetzte Dienstarten unabhängig von ihrem Index immer sichtbar an und zeigt exakte Anzahl verborgener Dienstarten", () => {
    const m = betriebMitDiensten(9, { unterbesetztIndizes: [7, 8] });
    const s = sitzFuer(m, "leitung");
    const tage = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"];
    const je = tage.map((d) => ({
      ...Object.fromEntries(m.dienstarten.map((da, idx) => [da.id, { da, soll: 1, anzahl: (idx === 7 || idx === 8) && d === HEUTE ? 0 : 1, diff: (idx === 7 || idx === 8) && d === HEUTE ? -1 : 0 }])),
    }));

    const zu = SK.wochenDiensteAufbereiten(m.dienstarten, je, false, 6);
    expect(zu.alle).toHaveLength(9);
    expect(zu.sichtbar).toHaveLength(6);
    expect(zu.versteckt).toBe(3);
    expect(zu.unterbesetztAnzahl).toBe(2);
    expect(zu.sichtbar.slice(0, 2).map((x) => x.da.id)).toEqual(["D8", "D9"]);

    const auf = SK.wochenDiensteAufbereiten(m.dienstarten, je, true, 6);
    expect(auf.sichtbar).toHaveLength(9);
    expect(auf.versteckt).toBe(0);

    const html = renderToStaticMarkup(h(SK.DieseWoche, { sitz: s, d0: HEUTE, gehZu: () => {}, oeffneTag: () => {} }));
    expect(html).toContain("Dienst 8");
    expect(html).toContain("Dienst 9");
    expect(html).toContain("Alle 2 unterbesetzten Dienstarten sind oben sichtbar angepinnt.");
    expect(html).toContain("+3 weitere Dienstarten");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("▲");
    expect(html).toContain("0/1");
    expect(html).toContain("-1");
    expect(html).toContain("1 offen");
    expect(html).toContain("Tag öffnen");
    expect(html.indexOf("Dienst 8")).toBeLessThan(html.indexOf("Dienst 1"));
  });

  it("versteckt auch bei mehr als 6 unterbesetzten Dienstarten keine einzige Lücke", () => {
    const m = betriebMitDiensten(9, { unterbesetztIndizes: [0, 1, 2, 3, 4, 5, 6, 7] });
    const je = [{
      ...Object.fromEntries(m.dienstarten.map((da, idx) => [da.id, { da, soll: 2, anzahl: idx < 8 ? 1 : 2, diff: idx < 8 ? -1 : 0 }])),
    }];
    const res = SK.wochenDiensteAufbereiten(m.dienstarten, je, false, 6);
    expect(res.sichtbar).toHaveLength(8);
    expect(res.versteckt).toBe(1);
    expect(res.sichtbar.every((x) => x.unterbesetzt)).toBe(true);
  });

  it("rendert ohne oeffneTag keine ungültige Navigation, sondern rollenerlaubte Plan-Links", () => {
    const m = betriebMitDiensten(2, { unterbesetztIndizes: [0] });
    const html = renderToStaticMarkup(h(SK.DieseWoche, { sitz: sitzFuer(m, "subplaner"), d0: HEUTE, gehZu: () => {} }));
    expect(html).toContain('aria-label="Personaleinsatz öffnen"');
    expect(html).not.toContain(", Tag öffnen");
  });
});
