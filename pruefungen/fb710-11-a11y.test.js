/* ==========================================================================
   Regressionstest FC-P2-FB710-11 (20.12.2026):
   - FB7-10: <nav className="tabbar"> mit eindeutigem aria-label,
     aria-current="page" am aktiven Tab, .nurLeser-Text für den offenen
     Postfach-Zähler und Crystal-Token statt festem #fff (Kontrast >= 7:1 in
     Light, Midnight Amber und beiden Kontrastmodi).
   - FB7-11: <main> (und TabletNavigation-Container) nutzen den lesbaren
     deutschen Ansichtstitel (aktNavLabel) statt der internen View-ID;
     data-ansicht={aktiveView} erhält die Tablet-CSS-Selektoren.
   - Issue #13: Kommentar an BetriebsratAuswertung gleicht k=5 /
     a.mindestgruppe an server/lib/kleingruppe.mjs an.
   - Reversibilität von pruefungen/fb710-11-nachtrag.mjs.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { V4_FARBEN, V4_MODI } from "../src/v4/tokens.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { KLEINGRUPPE_K } from "../server/lib/kleingruppe.mjs";
import { BR_MINDESTGRUPPE } from "../server/lib/br-auswertung.mjs";
import { NAV_BETREIBER, NAV_KUNDE } from "../src/app/navigation.js";
import { ohneFb71011 } from "./fb710-11-nachtrag.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

describe("FB7-10: tabbar Barrierefreiheit & Crystal-Token", () => {
  const app = lies("src/App.jsx");
  const navStart = app.indexOf('<nav className="tabbar"');
  const navEnde = app.indexOf("</nav>", navStart);
  const tabbar = app.slice(navStart, navEnde + "</nav>".length);

  it("trägt ein eigenes deutsches aria-label (keine Kollision mit aside Hauptnavigation)", () => {
    expect(navStart).toBeGreaterThan(-1);
    expect(tabbar).toContain('<nav className="tabbar" aria-label="Schnellnavigation">');
    expect(app).toContain('aria-label="Hauptnavigation"');
  });

  it("setzt aria-current='page' auf den aktiven Tab und .nurLeser-Text auf den offenen Zähler", () => {
    expect(tabbar).toContain('aria-current={aktiveView === id ? "page" : undefined}');
    expect(tabbar).toContain('{ungelesen}<span className="nurLeser"> ungelesen, </span>');
    expect(app).toMatch(/\.nurLeser\{position:absolute;[^}]*clip:rect\(0,0,0,0\)/);
  });

  it("nutzt Crystal-Token statt festem #fff und erfüllt AAA-Kontrast (>= 7:1) in Light, Midnight Amber & Feldmodus", () => {
    expect(tabbar).not.toMatch(/#fff\b|#ffffff\b/i);
    expect(tabbar).toContain('background: C.danger, color: "var(--v4-auf-akzent, var(--c-auf-akzent))"');

    for (const thema of ["hell", "dunkel"]) {
      const f = V4_FARBEN[thema];
      expect(kontrastVon(f.aufAkzent, f.danger), `${thema} normal`).toBeGreaterThanOrEqual(7);
      const fk = { ...f, ...V4_MODI.kontrast.farben[thema] };
      expect(kontrastVon(fk.aufAkzent, fk.danger), `${thema} kontrast`).toBeGreaterThanOrEqual(7);
    }
  });
});

describe("FB7-11: <main>-Landmark mit Klartext-Titel statt interner View-ID", () => {
  const app = lies("src/App.jsx");
  const navComp = lies("src/tablet/TabletNavigation.jsx");
  const tabletCss = lies("src/tablet/tablet-module-betreiber.css");

  it("verwendet aktNavLabel und data-ansicht direkt auf <main> in App.jsx (eigenerHauptbereich)", () => {
    expect(app).toContain('const aktNavLabel = (nav.find(([id]) => id === aktiveView) || [aktiveView, aktiveView])[1];');
    expect(app).not.toContain('aria-label={`Ansicht ${aktiveView}`}');
    expect(app).not.toContain('mainAriaLabel={`Ansicht ${aktiveView}`}');
    expect(app).not.toContain('mainDataAnsicht={aktiveView}');
    expect(app).toContain("eigenerHauptbereich");
    expect(app).toContain('<main className="bereich" id="inhalt" tabIndex={-1}\n          data-ansicht={aktiveView}\n          aria-label={`Ansicht ${aktNavLabel}`}>');
    expect(navComp).toContain("eigenerHauptbereich = false,");
    expect(navComp).toContain("mainDataAnsicht = undefined,");
    expect(navComp).toContain("data-ansicht={mainDataAnsicht}");
    expect(navComp).toContain("aria-label={mainAriaLabel}");
  });

  it("stellt sicher, dass alle Navigationsziele lesbare deutsche Klartexttitel haben", () => {
    const alle = [...NAV_BETREIBER, ...NAV_KUNDE];
    expect(alle.length).toBeGreaterThan(0);
    for (const [id, label] of alle) {
      expect(typeof label, id).toBe("string");
      expect(label.trim().length, id).toBeGreaterThan(0);
    }
    const antraege = NAV_KUNDE.find(([id]) => id === "antraege");
    expect(antraege?.[1]).toBe("Anträge");
  });

  it("hält src/tablet/tablet-module-betreiber.css über data-ansicht vollständig verdrahtet", () => {
    expect(tabletCss).not.toContain('main[aria-label="Ansicht ');
    for (const id of ["mandanten", "rechnungen", "pakete", "tarife", "meine", "abrechnung", "antraege", "boerse"]) {
      expect(tabletCss, id).toContain(`main[data-ansicht="${id}"]`);
    }
  });
});

describe("Issue #13: BetriebsratAuswertung-Kommentar & Reversibilität", () => {
  const app = lies("src/App.jsx");

  it("nennt k=5 / a.mindestgruppe statt des veralteten 'Unter drei Personen'", () => {
    expect(KLEINGRUPPE_K).toBe(5);
    expect(BR_MINDESTGRUPPE).toBe(5);
    expect(app).not.toContain("Unter drei Personen");
    expect(app).toContain("Unter fünf Personen (k=5, bzw. höherem a.mindestgruppe) stehen keine Zahlen.");
    expect(app).toContain("Unter ${a.mindestgruppe} Personen stehen keine Zahlen");
  });

  it("lässt sich über ohneFb71011 exakt einmal reversibel zurückrechnen", () => {
    const zurueck = ohneFb71011("src/App.jsx", app);
    expect(zurueck).toContain("Unter drei Personen stehen keine Zahlen.");
    expect(zurueck).toContain('<nav className="tabbar">');
    expect(zurueck).toContain('<main className="bereich" id="inhalt" tabIndex={-1}\n          aria-label={`Ansicht ${aktiveView}`}>');
    expect(zurueck).toContain('color: istDunkel() ? C.bg : "#fff"');
    expect(() => ohneFb71011("src/App.jsx", zurueck)).toThrow(/nicht genau einmal/);
  });
});
