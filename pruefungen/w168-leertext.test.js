/* ==========================================================================
   W168 (Opus-Hinweis zu W164, mobil.jsx Leertext der Liste „Mein Plan“): Der Text „Plan für diesen Zeitraum noch nicht
   veröffentlicht“ steht nur, wenn im Zeitraum (sechs Wochen ab heute, ohne Tage außerhalb der Beschäftigung) jeder Tag
   Entwurf ist. Ist nur ein Teil Entwurf: „Teile des Zeitraums sind noch nicht veröffentlicht“. Ohne Entwurf der
   bisherige Text „Keine Dienste in den nächsten sechs Wochen“.
   Rollenbeleg wie W162/W164 (drei Sichten). Umschalter über einen Wrapper um React.useState, Uhr fest 2026-09-29,
   Demo-Bestand.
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

const LEER_ENTWURF = "Plan für diesen Zeitraum noch nicht veröffentlicht";
const LEER_ALT = "Keine Dienste in den nächsten sechs Wochen";

/** Demo-Bestand; die Person hat 29. und 30.09. Dienst und keine Abwesenheit; optional Austritt. */
function lage({ austritt, eintritt, freigaben } = {}) {
  const roh = F.demobestand();
  const m0 = roh.mandanten[0];
  const ma = m0.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv" && p.imSchichtdienst !== false);
  const dienst = m0.dienstarten[0].id;
  for (const d of ["2026-09-29", "2026-09-30"]) m0.abweichungen[`${ma.id}|${d}`] = dienst;
  m0.abwesenheiten = m0.abwesenheiten.filter((a) => a.personId !== ma.id);
  if (austritt) ma.austritt = austritt;
  if (eintritt) ma.eintritt = eintritt;
  if (freigaben) m0.freigaben = Object.fromEntries(freigaben.map((ym) => [ym, m0.freigaben["2026-09"]]));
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

const GANZ = "Plan für diesen Zeitraum noch nicht veröffentlicht";
const TEIL = "Teile des Zeitraums sind noch nicht veröffentlicht";
const OHNE = "Keine Dienste in den nächsten sechs Wochen";
const leertext = (html) => [GANZ, TEIL, OHNE].filter((t) => html.includes(t));

describe("W168: Leertext der Liste nach dem Anteil an Entwurf", () => {
  it("teilweise freigegeben (September frei, ab Oktober Entwurf), „Nur frei“ leer: Teile des Zeitraums", () => {
    setze("liste", "frei");
    const { ma, ansichten } = lage();
    expect(leertext(zeige(ansichten[0][1], ma))).toEqual([TEIL]);
  });
  it("ganz Entwurf (Eintritt morgen, nur August freigegeben), „Nur frei“ leer: der ganze Zeitraum", () => {
    setze("liste", "frei");
    const { ma, ansichten } = lage({ eintritt: "2026-09-30", freigaben: ["2026-08"] });
    const m = ansichten[0][1];
    const ich = m.personen.find((p) => p.id === ma.id);
    expect([F.personTag(m, ich, "2026-09-29").quelle, F.personTag(m, ich, "2026-09-30").quelle]).toEqual(["extern", "entwurf"]);
    expect(leertext(zeige(m, ma))).toEqual([GANZ]);
  });
  it("ohne Entwurf im Zeitraum (alle Tage außerhalb der Beschäftigung): der bisherige Text, in allen Sichten", () => {
    setze("liste", "nacht");
    const { ma, ansichten } = lage({ austritt: "2026-09-28" });
    for (const [name, m] of ansichten) expect(leertext(zeige(m, ma)), name).toEqual([OHNE]);
  });
  it("„Nur Dienste“ bei Beschäftigten mit Entwurf ab Oktober und ohne Dienst im September: Teile des Zeitraums", () => {
    setze("liste", "dienst");
    const { ma, ansichten } = lage();
    const m = ansichten[0][1];
    for (const d of ["2026-09-29", "2026-09-30"]) m.abweichungen[`${ma.id}|${d}`] = "-";   // gestrichen: frei, kein Dienst
    expect(leertext(zeige(m, ma))).toEqual([TEIL]);
  });
});
