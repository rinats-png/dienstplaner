/* ==========================================================================
   W205 Punkt 3:
   (a) A-5 „veraltete Folgemonate kennzeichnen“: Bisher sah die Leitung „Kontostand veraltet“ nur im jeweiligen Monat.
       Jetzt steht in jedem Monat eine Übersicht ALLER gekennzeichneten Folgemonate (server/lib/monatsabschluss.mjs
       veralteteFolgemonate, vom Server gesetzt). Eigene Komponente, kein neuer Inline-Stil in der gepinnten Datei.
   (b) P2-34 HI-1 (Review #491): doppelter React-Key in src/module/pflegequal.jsx (ein Niveau mit beiden Hinweisarten).
   Beide gepinnten Dateien ändern sich nur über den Nachtrag pruefungen/w205-nachtrag.mjs (Rückrechnung byte-gleich).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { readFileSync } from "node:fs";
import { blobKennung, basisAusVerlauf } from "./hilfen/git-blob.mjs";
import { renderToStaticMarkup } from "react-dom/server";
import { VeralteteFolgemonate } from "../src/komponenten/veraltete-folgemonate.jsx";
import { W205_BASIS, W205_BASIS_BLOBS, W205_DATEIEN, ohneW205 } from "./w205-nachtrag.mjs";
import { ohneUngeprueftKennzeichnung } from "./ist-ungeprueft-nachtrag.mjs";   // 14.12.: Kennzeichnung ungeprüfter Ist-Zeiten, zuerst zurückgerechnet
import { ohneNutzerablaeufe2 } from "./nutzerablaeufe-2-nachtrag.mjs";   // 17.12.: Verlauf des Monats nennt Ereignis und Person (Kommentar dort), zuerst zurückgerechnet
import { ohneGdB3 } from "./wp19-gdb3-nachtrag.mjs";   // WP-19.7 GD-B3: nach W205 geändert, zuerst zurückgerechnet
import { ohneW15bAusnahmeGrund } from "./w15b-ausnahme-grund-nachtrag.mjs";
import { ohneW8aMonatsabschluss } from "./w8a-monatsabschluss-nachtrag.mjs";
import { ohneW70Nachtrag } from "./w70-nachtrag.mjs";   // W70: Doppel-Submit-Sperre in monatsabschluss.jsx
import { ohneCr425LandscapePolish } from "./cr425-landscape-polish-nachtrag.mjs";   // CR425-LANDSCAPE-POLISH: kein (Revision undefined)
import { ohneLohnVarianteC } from "./lohn-variante-c-nachtrag.mjs";   // Variante C (01.01.2027): Anzeige der festgeschriebenen Regel

const mit = (ma) => ({ id: "m1", monatsabschluss: ma });

describe("W205 (a) Übersicht veralteter Folgemonate", () => {
  it("F1 alle gekennzeichneten Monate aufsteigend, mit dem korrigierten Monat; ohne Kennzeichnung nichts", () => {
    const m = mit({
      "2026-11": { abgeschlossen: true, kontoVeraltet: [{ durch: "2026-09", revision: 2 }] },
      "2026-10": { abgeschlossen: true, kontoVeraltet: [{ durch: "2026-09", revision: 2 }] },
      "2026-12": { abgeschlossen: true },
    });
    const x = renderToStaticMarkup(h(VeralteteFolgemonate, { m }));
    expect(x).toContain('data-vermerk="veraltete-folgemonate"');
    expect(x.indexOf("Oktober 2026")).toBeGreaterThan(-1);
    expect(x.indexOf("Oktober 2026")).toBeLessThan(x.indexOf("November 2026"));
    expect(x).toContain("September 2026");
    expect(x).not.toContain("Dezember 2026");
    expect(renderToStaticMarkup(h(VeralteteFolgemonate, { m: mit({ "2026-12": { abgeschlossen: true } }) }))).toBe("");
    expect(renderToStaticMarkup(h(VeralteteFolgemonate, { m: {} }))).toBe("");
  });
  it("F2 eingebunden in der Monatsansicht; Datei hat keinen neuen Inline-Stil", () => {
    const q = readFileSync(new URL("../src/ansichten/monatsabschluss.jsx", import.meta.url), "utf8");
    expect(q.split("<VeralteteFolgemonate m={m} />").length).toBe(2);
    const k = readFileSync(new URL("../src/komponenten/veraltete-folgemonate.jsx", import.meta.url), "utf8");
    expect(k).not.toMatch(/style=\{\{/);
  });
});

describe("W205 (b) HI-1: eindeutige Keys der Hinweise", () => {
  it("H1 pflegequal.jsx: Key aus Niveau und Art", () => {
    const q = readFileSync(new URL("../src/module/pflegequal.jsx", import.meta.url), "utf8");
    expect(q).toContain('key={`${x.niveau}-${x.art || "fehl"}`}');
  });
});

describe("W205 Nachtrag: Rückrechnung ergibt die Basis byte-gleich", () => {
  it("N1 je Datei", () => {
    for (const d of W205_DATEIEN) {
      const jetzt = readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
      const rueck = ohneW205(d, ohneGdB3(d, ohneUngeprueftKennzeichnung(d, ohneNutzerablaeufe2(d, ohneW15bAusnahmeGrund(d, ohneW8aMonatsabschluss(d, ohneW70Nachtrag(d, ohneCr425LandscapePolish(d, ohneLohnVarianteC(d, jetzt)))))))));
      expect(blobKennung(rueck), d).toBe(W205_BASIS_BLOBS[d]);                 // byte-gleich, ohne Verlauf prüfbar
      const basis = basisAusVerlauf(W205_BASIS, d);                              // mit Verlauf zusätzlich: Pin = Basis
      if (basis !== null) { expect(blobKennung(basis), d).toBe(W205_BASIS_BLOBS[d]); expect(rueck, d).toBe(basis); }
    }
    expect(Object.keys(W205_BASIS_BLOBS).sort()).toEqual([...W205_DATEIEN].sort());
    expect(ohneW205("src/anders.jsx", "x")).toBe("x");
  });
});
