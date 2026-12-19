/* D-01 Vorschlag A: Die Anwendung zeigt nur die in src/rechtstexte-anzeige.js freigegebenen Rechtstexte.
   Die Prüfung ist unabhängig von der gewählten Liste: Wird ein Text wieder freigegeben, bleibt sie grün. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RECHTSTEXTE_ANGEZEIGT } from "../src/rechtstexte-anzeige.js";
import { ALLE_RECHTSTEXTE, RECHTSTEXTE, RECHTSTEXTE_ZURUECKGEHALTEN, Rechtliches, RechtLeiste, RechtFenster, Rechtstext }
  from "../src/rechtstexte.jsx";

/* Eine Zeile, die nur im jeweiligen Text vorkommt: die erste Abschnittsüberschrift (## …). */
const ueberschrift = (t) => /^##\s+(.+)$/m.exec(t.text)[1];

describe("Rechtstexte: Anzeigeliste", () => {
  it("die Liste nennt nur bekannte Kennungen, jede höchstens einmal; Impressum bleibt angezeigt (§ 5 DDG)", () => {
    const ids = ALLE_RECHTSTEXTE.map((t) => t.id);
    for (const id of RECHTSTEXTE_ANGEZEIGT) expect(ids, id).toContain(id);
    expect(new Set(RECHTSTEXTE_ANGEZEIGT).size).toBe(RECHTSTEXTE_ANGEZEIGT.length);
    expect(RECHTSTEXTE_ANGEZEIGT).toContain("impressum");
  });

  it("angezeigt und zurückgehalten ergeben zusammen alle Texte, in der ursprünglichen Reihenfolge", () => {
    expect(RECHTSTEXTE.map((t) => t.id)).toEqual(ALLE_RECHTSTEXTE.map((t) => t.id).filter((id) => RECHTSTEXTE_ANGEZEIGT.includes(id)));
    expect([...RECHTSTEXTE, ...RECHTSTEXTE_ZURUECKGEHALTEN].length).toBe(ALLE_RECHTSTEXTE.length);
  });

  it("kein zurückgehaltener Text erscheint in Leiste, Fenster, Anwendungsansicht oder per Kennung", () => {
    const flaechen = [
      renderToStaticMarkup(h(RechtLeiste, { onOeffnen() {} })),
      renderToStaticMarkup(h(Rechtliches, { flaeche: true })),
      renderToStaticMarkup(h(Rechtliches, {})),
      ...ALLE_RECHTSTEXTE.map((t) => renderToStaticMarkup(h(RechtFenster, { start: t.id, onClose() {} }))),
      ...ALLE_RECHTSTEXTE.map((t) => renderToStaticMarkup(h(Rechtstext, { id: t.id }))),
    ].join("\n");
    for (const t of RECHTSTEXTE_ZURUECKGEHALTEN) {
      expect(flaechen, t.id).not.toContain(ueberschrift(t));
      expect(flaechen, t.id).not.toContain(t.kurz);
    }
    for (const t of RECHTSTEXTE) expect(flaechen, t.id).toContain(t.titel);
  });

  it("die Anwendung sagt, welche Texte zurückgehalten sind (nicht stillschweigend weggelassen)", () => {
    const app = renderToStaticMarkup(h(Rechtliches, { flaeche: true }));
    const fenster = renderToStaticMarkup(h(Rechtliches, {}));
    for (const t of RECHTSTEXTE_ZURUECKGEHALTEN) {
      expect(app, t.id).toContain(t.titel);
      expect(fenster, t.id).toContain(t.titel);
    }
    if (RECHTSTEXTE_ZURUECKGEHALTEN.length) expect(app).toContain("bis zur rechtlichen Prüfung hier nicht angezeigt");
    else expect(app).not.toContain("bis zur rechtlichen Prüfung hier nicht angezeigt");
  });

  it('bei zurückgehaltener oder unbekannter start-Kennung trägt der Rückfalltext aria-current="page"', () => {
    const startId = RECHTSTEXTE_ZURUECKGEHALTEN.length ? RECHTSTEXTE_ZURUECKGEHALTEN[0].id : "unbekannt";
    for (const props of [{ start: startId }, { start: startId, flaeche: true }]) {
      const html = renderToStaticMarkup(h(Rechtliches, props));
      const aktuell = [...html.matchAll(/<button[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/button>/g)];
      expect(aktuell, JSON.stringify(props)).toHaveLength(1);
      expect(aktuell[0][1], JSON.stringify(props)).toContain(RECHTSTEXTE[0].titel);
      expect(html, JSON.stringify(props)).toContain(ueberschrift(RECHTSTEXTE[0]));
    }
    const fenster = renderToStaticMarkup(h(RechtFenster, { start: startId, onClose() {} }));
    expect([...fenster.matchAll(/aria-current="page"/g)]).toHaveLength(1);
  });
});
