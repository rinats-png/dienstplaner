/* ==========================================================================
   E-6 E6-6 (docs/acc45/E6-MODULSTAND.md, Modul anlagen): zwei sachliche Korrekturen an gepinnten Dateien.
   1. Der leere Zustand der Anlagen-Übersicht (src/module/anlagen.jsx) verwies auf „Betriebsmittel der Art Anlage anlegen“ — die
      Betriebsmittelansicht bietet die Art nicht an (MITTEL_ARTEN). Angelegt werden Anlagen in der Maske „Anlagen pflegen“
      (anlagen-pflege.js, Leitung und Planung).
   2. In der Betriebsmittelansicht (src/ansichten/betriebsmittel.jsx) hatte eine Anlage kein Artenschild (leere Pille). Sie heißt
      jetzt „Anlage“; anlegen lässt sich die Art dort weiter nicht (nur über das Modul).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AnlagenUebersicht } from "../src/module/anlagen.jsx";
import { Betriebsmittel, MITTEL_ARTEN } from "../src/ansichten/betriebsmittel.jsx";
import { ROLLEN, betriebMitDaten, sitzungFuerOberflaeche } from "./hilfen/modulabnahme.mjs";

const klar = (s) => s.replace(/<[^>]+>/g, " ").replace(/&#x27;|&quot;/g, "\"").replace(/\s+/g, " ").trim();

describe("E6-6 Anlagen: Übersichtstext und Artenschild", () => {
  it("leere Übersicht verweist auf „Anlagen pflegen“, nicht auf die Betriebsmittelansicht", () => {
    const t = klar(renderToStaticMarkup(h(AnlagenUebersicht, { m: { betriebsmittel: [], dienstarten: [] }, datum: "2026-12-03" })));
    expect(t).toContain("Noch keine Anlagen erfasst.");
    expect(t).not.toMatch(/Betriebsmittel der Art/);
    expect(t).toContain("Anlagen pflegen");
  });

  it("Betriebsmittelansicht: eine Anlage trägt das Artenschild „Anlage“; anlegen lässt sich die Art dort nicht", () => {
    const r = ROLLEN.find((x) => x.rolle === "leitung" && x.betrieb === 0);
    const sitz = sitzungFuerOberflaeche(betriebMitDaten(), r);
    const anlagen = (sitz.mandant.betriebsmittel || []).filter((x) => x.art === "anlage");
    expect(anlagen.length).toBeGreaterThan(0);
    const html = renderToStaticMarkup(h(Betriebsmittel, { sitz, akt: new Proxy({}, { get: () => () => {} }) }));
    expect(html).not.toMatch(/<span[^>]*class="[^"]*pill[^"]*"[^>]*><\/span>/i);
    for (const a of anlagen) {
      const i = html.indexOf(a.name);
      expect(i, a.name).toBeGreaterThan(0);
      expect(klar(html.slice(Math.max(0, i - 400), i)), a.name).toMatch(/Anlage\s*$/);
    }
    expect(MITTEL_ARTEN.map(([id]) => id)).not.toContain("anlage");
  });
});
