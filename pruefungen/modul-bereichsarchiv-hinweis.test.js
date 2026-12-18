/* ==========================================================================
   W7-6 (2026-12-03): „bitte archivieren“, obwohl das Archivieren gesperrt ist

   Platz im Änderungsprotokoll der Zuordnungen schafft nur das Archivieren der Leitung
   (Entfernen aus dem Live-Protokoll). Dieses Entfernen ist noch nicht freigegeben
   (ARCHIV_ENTFERNEN_FREIGEGEBEN = false, bereichsplan-archiv.js; Betreiberentscheidung offen).
   Die Hinweise sagten trotzdem „bitte archivieren“ bzw. „Bitte regelmäßig archivieren.“
   Jetzt hängt der Hinweis an der Freigabe: ohne Freigabe nennt er den Betreiber, mit Freigabe
   bleibt der bisherige Text.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BEREICH_LUECKE_ART } from "../server/lib/branchenmodule.mjs";
import { BEREICH_LUECKE_GRENZE } from "../server/lib/modul-bereichsplan.mjs";
import { ARCHIV_ENTFERNEN_FREIGEGEBEN } from "../src/module/bereichsplan-archiv.js";
import { BereichsProtokoll, archivHinweis } from "../src/module/bereichsplan-pflege.js";

const luecke = (i) => ({ art: BEREICH_LUECKE_ART, modul: "bereichsplan", am: `2026-11-2${i % 10}T08:00:00.000Z`, von: "p1", rolle: "planung" });
const m = (n) => ({ einheiten: [{ id: "e1", name: "Nord", bereiche: [] }], personen: [],
  einstellungen: { modulprotokoll: Array.from({ length: n }, (_, i) => luecke(i)) } });

describe("Archivierungshinweis", () => {
  it("Voraussetzung: das Entfernen ist (noch) nicht freigegeben", () => {
    expect(ARCHIV_ENTFERNEN_FREIGEGEBEN).toBe(false);
  });
  it("ohne Freigabe: Betreiber ansprechen; mit Freigabe: archivieren", () => {
    expect(archivHinweis(false)).toMatch(/noch nicht freigegeben/);
    expect(archivHinweis(false)).toMatch(/Betreiber/);
    expect(archivHinweis(true)).toMatch(/archivieren/);
    expect(archivHinweis(true)).not.toMatch(/nicht freigegeben/);
  });
  it("offene Lücke: kein „bitte archivieren“, solange nicht freigegeben", () => {
    const html = renderToStaticMarkup(h(BereichsProtokoll, { m: m(1), einheitId: "e1" }));
    expect(html).toContain("Kontingent erschöpft");
    expect(html).not.toMatch(/bitte archivieren/i);
    expect(html).toContain(archivHinweis(false));
  });
  it("Höchstzahl der Lückenvermerke: kein „Bitte regelmäßig archivieren.“, solange nicht freigegeben", () => {
    const html = renderToStaticMarkup(h(BereichsProtokoll, { m: m(BEREICH_LUECKE_GRENZE), einheitId: "e1" }));
    expect(html).toContain("Höchstzahl der Lückenvermerke erreicht");
    expect(html).not.toMatch(/regelmäßig archivieren/);
  });
});
