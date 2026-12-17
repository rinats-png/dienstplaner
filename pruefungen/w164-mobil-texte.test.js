/* ==========================================================================
   W164 (zwei niedrige Opus-Befunde zu W162), Telefon „Mein Plan“ (src/ansichten/mobil.jsx):
   1. Leere Liste, weil im Zeitraum nur Entwurf steht: statt „Keine Dienste in den nächsten sechs Wochen“ der ehrliche
      Text „Plan für diesen Zeitraum noch nicht veröffentlicht“.
   2. Tage außerhalb der Beschäftigung (personTag quelle "extern") hießen in Liste und Monat „frei“. Jetzt heißen sie
      „nicht beschäftigt“ (wie monatsplan-personen.jsx), und bei „Nur frei“ zählen sie nicht als frei.

   Rollenbeleg wie W162: Die Telefonschale sieht jede Sitzung, deren Person „mitarbeiter“ im Schichtdienst ist; geprüft
   in den drei Sichten Beschäftigte, Betriebsrat (Code an Person) und Leitung/Rollenwähler.
   Umschalter über einen Wrapper um React.useState gesetzt, sonst unverändert. Uhr fest 2026-09-29, Demo-Bestand.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";

const anfang = {};
vi.mock("react", async () => {
  const echt = await vi.importActual("react");
  const useState = (x) => echt.useState(typeof x === "string" && x in anfang ? anfang[x] : x);
  return { ...echt, default: { ...echt, useState }, useState };
});
const setze = (ansicht, schnell, monat) => {
  for (const k of Object.keys(anfang)) delete anfang[k];
  anfang.woche = ansicht;
  if (schnell) anfang.alle = schnell;
  if (monat) anfang["2026-09"] = monat;
};

let F, R, MOB, h, render;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-29T07:00:00Z"));
  F = await import("../src/lib/fachlogik.js");
  R = await import("../server/lib/rechte.mjs");
  MOB = await import("../src/ansichten/mobil.jsx");
  h = (await import("react")).createElement;
  render = (await import("react-dom/server")).renderToStaticMarkup;
});
afterAll(() => { vi.useRealTimers(); });
afterEach(() => { for (const k of Object.keys(anfang)) delete anfang[k]; });

/* W168: im Zeitraum dieses Falls ist September freigegeben, ab Oktober Entwurf, also nur teilweise unveröffentlicht. */
const LEER_ENTWURF = "Teile des Zeitraums sind noch nicht veröffentlicht";
const LEER_ALT = "Keine Dienste in den nächsten sechs Wochen";

/** Demo-Bestand; die Person hat 29. und 30.09. Dienst und keine Abwesenheit; optional Austritt. */
function lage({ austritt } = {}) {
  const roh = F.demobestand();
  const m0 = roh.mandanten[0];
  const ma = m0.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv" && p.imSchichtdienst !== false);
  const dienst = m0.dienstarten[0].id;
  for (const d of ["2026-09-29", "2026-09-30"]) m0.abweichungen[`${ma.id}|${d}`] = dienst;
  m0.abwesenheiten = m0.abwesenheiten.filter((a) => a.personId !== ma.id);
  if (austritt) ma.austritt = austritt;
  const sicht = (rolle) => R.bestandFuerAntwort(JSON.parse(JSON.stringify(roh)), { rolle, person: ma.id, betrieb: 0 }).mandanten[0];
  return { ma, ansichten: [["Beschäftigte", sicht("mitarbeiter")], ["Betriebsrat (Code an Person)", sicht("betriebsrat")],
    ["Leitung/Rollenwähler", JSON.parse(JSON.stringify(m0))]] };
}
const zeige = (m, ma) => render(h(MOB.MPlan, { sitz: { rolle: "kunde", mandant: m, person: m.personen.find((p) => p.id === ma.id) },
  akt: new Proxy({}, { get: () => () => {} }), oeffnen() {} }));
/* Seit 17.12.2026 beginnt der Name mit dem sichtbaren Text („1 F · 01.11.: …“, pruefungen/telefon-messung-nachtrag.mjs); der Teil ab dem Datum ist unverändert. */
const monatsLabel = (html, tag) => {
  const t = new RegExp(`aria-label="(?:[^"·]* · )?${tag.slice(8, 10)}\\.${tag.slice(5, 7)}\\.: ([^"]*)"`).exec(html);
  return t && t[1];
};

describe("W164 (1): leere Liste bei nur Entwurf", () => {
  it("Beschäftigte, „Nur frei“, im Zeitraum frei nur Entwurfstage: ehrlicher Text statt „Keine Dienste …“ (W168: teilweise)", () => {
    setze("liste", "frei");
    const { ma, ansichten } = lage();
    const [, m] = ansichten[0];
    const ich = m.personen.find((p) => p.id === ma.id);
    expect(F.personTag(m, ich, "2026-10-01").quelle).toBe("entwurf");
    const html = zeige(m, ma);
    expect(html).toContain(LEER_ENTWURF);
    expect(html).not.toContain(LEER_ALT);
  });
  it("ohne Entwurf im Zeitraum bleibt der bisherige Text (Leitung, „Nur Dienste“ bei Austritt vor heute)", () => {
    setze("liste", "dienst");
    const { ma, ansichten } = lage({ austritt: "2026-09-01" });
    const html = zeige(ansichten[2][1], ma);
    expect(html).toContain(LEER_ALT);
    expect(html).not.toContain(LEER_ENTWURF);
  });
});

describe("W164 (2): Tage außerhalb der Beschäftigung", () => {
  const AUSTRITT = "2026-10-15";
  it("Voraussetzung: nach dem Austritt ist der Tag in allen Sichten quelle extern", () => {
    const { ma, ansichten } = lage({ austritt: AUSTRITT });
    for (const [name, m] of ansichten) {
      expect(F.personTag(m, m.personen.find((p) => p.id === ma.id), "2026-10-20").quelle, name).toBe("extern");
    }
  });
  it("Monat: Tage nach dem Austritt heißen „nicht beschäftigt“, in jeder Sicht", () => {
    setze("monat", null, "2026-10");
    const { ma, ansichten } = lage({ austritt: AUSTRITT });
    for (const [name, m] of ansichten) {
      const html = zeige(m, ma);
      for (const d of ["2026-10-16", "2026-10-20", "2026-10-31"]) expect(monatsLabel(html, d), `${name} ${d}`).toBe("nicht beschäftigt");
    }
  });
  it("„Nur frei“: Tage nach dem Austritt zählen nicht als frei, in jeder Sicht", () => {
    setze("liste", "frei");
    const { ma, ansichten } = lage({ austritt: AUSTRITT });
    for (const [name, m] of ansichten) {
      const html = zeige(m, ma);
      expect(html, name).not.toContain(">Nov</div>");   // Monatskürzel einer Listenkarte (MON.slice(0, 3))
      expect(html, name).not.toContain(">nicht beschäftigt</div>");
    }
  });
  it("„Wochenende“: Tage nach dem Austritt heißen „nicht beschäftigt“, in jeder Sicht", () => {
    setze("liste", "we");
    const { ma, ansichten } = lage({ austritt: AUSTRITT });
    for (const [name, m] of ansichten) {
      const html = zeige(m, ma);
      expect(html, name).toContain(">nicht beschäftigt</div>");
    }
  });
});
