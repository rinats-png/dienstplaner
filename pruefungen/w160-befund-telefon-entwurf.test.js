/* ==========================================================================
   W160 Befund B2 (Oberflächenvergleich, Stichprobe „Mein Plan“ am Telefon): Tage eines noch nicht freigegebenen
   Monats standen in der Wochenansicht als „frei“.

   WP-23 (4af22765, 6baeeca5) liefert Beschäftigten keinen Entwurf aus. personTag meldet solche Tage mit
   quelle "entwurf" und ohne Dienst, und die Oberfläche sagt „noch nicht veröffentlicht“ statt eines vermeintlichen
   Regeldienstes (Meine Schichten: meineschichten.jsx; Heute: mobil.jsx). Die Wochenansicht „Mein Plan“ am Telefon (W8
   acfe7e40, 2026-12-03, PlanWoche) kannte das nicht und zeigte „frei“ — auch an Tagen, an denen die Person im Entwurf
   Dienst hat. Fix: derselbe Text wie in Meine Schichten.
   Uhr fest (2026-09-29), synthetische Daten (Demo-Bestand).
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

let F, D, U3, R;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-29T07:00:00Z"));
  F = await import("../src/lib/fachlogik.js");
  D = await import("../src/komponenten/uebersichten-daten.js");
  U3 = await import("../src/komponenten/uebersichten-3.jsx");
  R = await import("../server/lib/rechte.mjs");
});
afterAll(() => { vi.useRealTimers(); });

const tagHtml = (html, tag) => {
  const i = html.indexOf(`<b>${tag}</b>`);
  return html.slice(i, html.indexOf("</button>", i));
};

describe("W160 B2: Telefon „Mein Plan“, Woche über die Freigabegrenze", () => {
  it("Entwurfstage heißen „noch nicht veröffentlicht“, nicht „frei“; freigegebene Tage bleiben", () => {
    const roh = F.demobestand();
    const m0 = roh.mandanten[0];
    expect(Object.keys(m0.freigaben || {})).toEqual(["2026-09"]);
    const ma = m0.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv" && p.imSchichtdienst !== false);
    /* Im vollständigen Plan hat die Person an mindestens einem der Oktobertage Dienst. */
    const oktober = ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"];
    expect(oktober.some((d) => F.personTag(m0, ma, d).dienstId)).toBe(true);

    const sicht = R.bestandFuerAntwort(JSON.parse(JSON.stringify(roh)), { rolle: "mitarbeiter", person: ma.id, betrieb: 0 });
    const m = sicht.mandanten[0];
    const ich = m.personen.find((p) => p.id === ma.id);
    const woche = D.planWoche(m, ich, "2026-09-28");
    expect(woche.tage.filter((x) => x.t.quelle === "entwurf").map((x) => x.datum)).toEqual(oktober);

    const html = renderToStaticMarkup(h(U3.PlanWoche, { m, woche, heuteD: "2026-09-29", blaettern() {}, waehle() {}, fest: () => false }));
    for (const d of oktober) {
      const z = tagHtml(html, Number(d.slice(8)));
      expect(z, d).toContain("noch nicht veröffentlicht");
      expect(z, d).not.toContain(">frei<");
    }
    /* September ist freigegeben: Dienst oder frei wie bisher, kein Entwurfstext. */
    for (const x of woche.tage.filter((t) => t.datum < "2026-10-01"))
      expect(tagHtml(html, Number(x.datum.slice(8))), x.datum).not.toContain("noch nicht veröffentlicht");
  });
});
