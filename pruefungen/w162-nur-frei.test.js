/* ==========================================================================
   W162: Telefon „Mein Plan“, Liste mit Schnellfilter „Nur frei“ (und „Wochenende“). Ein Tag ohne Dienst und ohne
   Abwesenheit brachte die Ansicht zum Absturz: mobil.jsx las abwArt(t.abwesenheit.art) und t.abwesenheit.bis ohne
   Abwesenheit (seit 2131442d, auch in ALT 5a1dca7b).

   Wer die Liste sieht: die Telefonschale zeigt App.jsx jeder Sitzung, deren Person die Rolle „mitarbeiter“ im
   Schichtdienst hat (nurMitarbeiter). Die Daten dahinter hängen am Zugang:
   - Beschäftigte (Server-Sicht mitarbeiter): unfreigegebene Tage ohne Dienst, quelle "entwurf" (WP-23).
   - Betriebsrat mit personengebundenem Code (Server-Sicht betriebsrat): Plan wie gespeichert.
   - Leitung bzw. Altrolle „kunde“ über den Rollenwähler: voller Bestand.
   Entwurfstage gelten bei „Nur frei“ nicht als frei (wie W161 „noch nicht veröffentlicht“), außer mit Abwesenheit:
   die bleibt mit ihrem Label in der Liste wie vor W162 (Opus-Befund).

   Die Liste liegt hinter Umschaltern (useState "woche", "alle"). Ohne DOM werden die Anfangswerte hier über einen
   Wrapper um React.useState gesetzt; sonst unverändert. Uhr fest 2026-09-29, synthetische Daten (Demo-Bestand).
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

const anfang = { woche: "liste", alle: "frei" };
vi.mock("react", async () => {
  const echt = await vi.importActual("react");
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
afterAll(() => { vi.useRealTimers(); anfang.alle = "frei"; });

const FREITAG = "2026-09-30";   // freigegebener Monat; hier ohne Dienst und ohne Abwesenheit gemacht
function lage() {
  const roh = F.demobestand();
  const m0 = roh.mandanten[0];
  const ma = m0.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv" && p.imSchichtdienst !== false);
  m0.abweichungen[`${ma.id}|${FREITAG}`] = "-";
  const sicht = (rolle) => R.bestandFuerAntwort(JSON.parse(JSON.stringify(roh)), { rolle, person: ma.id, betrieb: 0 }).mandanten[0];
  return { m0, ma, ansichten: [["Beschäftigte", sicht("mitarbeiter")], ["Betriebsrat (Code an Person)", sicht("betriebsrat")],
    ["Leitung/Rollenwähler", JSON.parse(JSON.stringify(m0))]] };
}
const zeige = (m, ma) => {
  const ich = m.personen.find((p) => p.id === ma.id);
  return render(h(MOB.MPlan, { sitz: { rolle: "kunde", mandant: m, person: ich }, akt: new Proxy({}, { get: () => () => {} }), oeffnen() {} }));
};
const tagIn = (html, d) => html.includes(`>${Number(d.slice(8))}</div><div`) ;

describe("W162: „Nur frei“ am Telefon", () => {
  it("Voraussetzung: der Tag hat in allen Sichten weder Dienst noch Abwesenheit", () => {
    const { ma, ansichten } = lage();
    for (const [name, m] of ansichten) {
      const t = F.personTag(m, m.personen.find((p) => p.id === ma.id), FREITAG);
      expect([t.dienstId, t.abwesenheit || null], name).toEqual([null, null]);
    }
  });
  it("jede Sicht zeigt die Liste ohne Absturz, der freie Tag steht als „frei“ darin", () => {
    const { ma, ansichten } = lage();
    for (const [name, m] of ansichten) {
      let html;
      expect(() => { html = zeige(m, ma); }, name).not.toThrow();
      expect(html, name).toContain(">frei</div>");
      expect(tagIn(html, FREITAG), name).toBe(true);
    }
  });
  it("Entwurfstage (Oktober, nicht freigegeben) gelten für Beschäftigte nicht als frei", () => {
    const { ma, ansichten } = lage();
    const [, m] = ansichten[0];
    const ich = m.personen.find((p) => p.id === ma.id);
    expect(F.personTag(m, ich, "2026-10-01").quelle).toBe("entwurf");
    const html = zeige(m, ma);
    expect(html).not.toContain(">Okt</div>");   // Monatskürzel einer Listenkarte (MON.slice(0, 3))
    expect(html).toContain(">Sep</div>");
    expect(html).not.toContain("noch nicht veröffentlicht");
  });
  it("Opus-Befund zu W162: ein Entwurfstag mit Urlaub erscheint bei „Nur frei“ mit dem Urlaubs-Label (wie vor W162)", () => {
    const roh = F.demobestand();
    const m0 = roh.mandanten[0];
    const ma = m0.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv" && p.imSchichtdienst !== false);
    m0.abwesenheiten = m0.abwesenheiten.filter((a) => a.personId !== ma.id);
    m0.abwesenheiten.push({ id: "w162-urlaub", personId: ma.id, art: "urlaub", von: "2026-10-12", bis: "2026-10-14", notiz: "" });
    const m = R.bestandFuerAntwort(roh, { rolle: "mitarbeiter", person: ma.id, betrieb: 0 }).mandanten[0];
    const ich = m.personen.find((p) => p.id === ma.id);
    const t = F.personTag(m, ich, "2026-10-13");
    expect([t.quelle, t.dienstId, t.abwesenheit && t.abwesenheit.art]).toEqual(["entwurf", null, "urlaub"]);
    const html = zeige(m, ma);
    const urlaub = F.abwArt("urlaub").label;
    expect(html).toContain(`>${urlaub}</div>`);
    expect(html).toContain(">Okt</div>");
    /* Entwurfstage ohne Abwesenheit bleiben draußen. */
    expect(html).not.toContain("noch nicht veröffentlicht");
  });
  it("„Wochenende“ mit freien Tagen stürzt ebenfalls nicht ab; Entwurfstage heißen dort „noch nicht veröffentlicht“", () => {
    anfang.alle = "we";
    try {
      const { ma, ansichten } = lage();
      for (const [name, m] of ansichten) {
        let html;
        expect(() => { html = zeige(m, ma); }, name).not.toThrow();
        /* Beschäftigte: alle Wochenendtage im Zeitraum liegen im Oktober/November, also Entwurf. */
        expect(html, name).toContain(name === "Beschäftigte" ? ">noch nicht veröffentlicht</div>" : ">frei</div>");
      }
    } finally { anfang.alle = "frei"; }
  });
});
