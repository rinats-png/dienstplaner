/* ==========================================================================
   W161 (zu W160 B2): Telefon „Mein Plan“, Monatsansicht. Tage eines nicht freigegebenen Monats trugen im Namen der
   Kachel „frei“ (mobil.jsx, klickbar-Label), auch an Tagen mit Dienst im Entwurf. WP-23 (4af22765, 6baeeca5) sagt
   dafür „noch nicht veröffentlicht“ wie Meine Schichten und die Wochenansicht (W160 B2).

   Dazu der Beleg, wer Entwürfe sieht (planfreigabe.mjs, sicht.mjs): Beschäftigte bekommen unfreigegebene Tage ohne
   Dienst (quelle "entwurf"), Leitung und Betriebsrat den Plan. Freigegebene Tage sehen alle gleich.

   Die Monatsansicht liegt hinter einem Umschalter (useState "woche"). Ohne DOM wird der Anfangswert hier über
   einen Wrapper um React.useState auf „monat“ und den Oktober gesetzt; sonst unverändert.
   Uhr fest 2026-09-29, synthetische Daten (Demo-Bestand).
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

vi.mock("react", async () => {
  const echt = await vi.importActual("react");
  const anfang = { woche: "monat", "2026-09": "2026-10" };
  const useState = (x) => echt.useState(typeof x === "string" && x in anfang ? anfang[x] : x);
  return { ...echt, default: { ...echt, useState }, useState };
});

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

const OKTOBER = ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05"];
function lage() {
  const roh = F.demobestand();
  const m0 = roh.mandanten[0];
  const ma = m0.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv" && p.imSchichtdienst !== false);
  /* W186 (F32): Betriebsrat ohne Person mit ausdrücklich betriebsweiter Einräumung („ALLE“) — wie bisher der ganze Betrieb. */
  const sicht = (rolle, person) => R.bestandFuerAntwort(JSON.parse(JSON.stringify(roh)), { rolle, person, betrieb: 0,
    ...(rolle === "betriebsrat" && person === null ? { einheit: "ALLE" } : {}) }).mandanten[0];
  return { m0, ma, sicht };
}
/* Seit 17.12.2026 beginnt der Name mit dem sichtbaren Text („1 F · 01.11.: …“, pruefungen/telefon-messung-nachtrag.mjs); der Teil ab dem Datum ist unverändert. */
const label = (html, tag) => {
  const re = new RegExp(`aria-label="(?:[^"·]* · )?${tag.slice(8, 10)}\\.${tag.slice(5, 7)}\\.: ([^"]*)"`);
  const t = re.exec(html);
  return t && t[1];
};

describe("W161: Entwürfe nur für Rollen, die sie sehen dürfen", () => {
  it("Beschäftigte: Oktober (nicht freigegeben) ohne Dienst, quelle entwurf; September wie im Plan", () => {
    const { m0, ma, sicht } = lage();
    expect(Object.keys(m0.freigaben || {})).toEqual(["2026-09"]);
    expect(OKTOBER.some((d) => F.personTag(m0, ma, d).dienstId)).toBe(true);
    const m = sicht("mitarbeiter", ma.id);
    const ich = m.personen.find((p) => p.id === ma.id);
    for (const d of OKTOBER) expect(F.personTag(m, ich, d), d).toMatchObject({ dienstId: null, quelle: "entwurf" });
    for (const d of ["2026-09-29", "2026-09-30"]) expect(F.personTag(m, ich, d).dienstId, d).toBe(F.personTag(m0, ma, d).dienstId);
  });
  it("Leitung und Betriebsrat: der Oktober mit Diensten wie im gespeicherten Plan", () => {
    const { m0, ma, sicht } = lage();
    const l = m0.personen.find((p) => p.rolle === "leitung");
    for (const [rolle, person] of [["leitung", l.id], ["betriebsrat", null]]) {
      const m = sicht(rolle, person);
      const p = m.personen.find((x) => x.id === ma.id);
      for (const d of OKTOBER) {
        expect(F.personTag(m, p, d).quelle, `${rolle} ${d}`).not.toBe("entwurf");
        expect(F.personTag(m, p, d).dienstId, `${rolle} ${d}`).toBe(F.personTag(m0, ma, d).dienstId);
      }
    }
  });
});

describe("W161: Monatsansicht am Telefon", () => {
  it("Entwurfstage heißen „noch nicht veröffentlicht“, nicht „frei“", () => {
    const { ma, sicht } = lage();
    const m = sicht("mitarbeiter", ma.id);
    const ich = m.personen.find((p) => p.id === ma.id);
    const html = render(h(MOB.MPlan, { sitz: { rolle: "mitarbeiter", mandant: m, person: ich }, akt: new Proxy({}, { get: () => () => {} }), oeffnen() {} }));
    expect(html).toContain("Oktober 2026");
    for (const d of OKTOBER) {
      expect(label(html, d), d).toBe("noch nicht veröffentlicht");
    }
  });
});
