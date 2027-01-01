/* ==========================================================================
   Importzyklen-Wächter (werkzeug/importzyklen.mjs, Doku docs/acc45/IMPORTZYKLEN.md)

   Statische ES-Importzyklen unter src/ und server/ (Tarjan über die relativen Importe). Vier Altzyklen sind bewertet
   (2026-12-03, W5): Alle Bindungen werden nur in Funktionen benutzt, nie beim Laden des Moduls. Jede Datei lädt von jedem
   Einstiegspunkt aus, kein Risiko. Sie stehen hier als Ausnahmeliste. Ein NEUER Zyklus oder eine Veränderung eines Altzyklus
   (eine Datei kommt hinzu oder fällt weg) lässt den Wächter rot werden: entweder auflösen oder nach Prüfung
   (Bindung nur in Funktionen?) hier und in der Doku eintragen.
     Z1  Werkzeug: erkennt statische Importe, übergeht dynamische import() und Kommentare; Tarjan findet Zyklen und Selbstkanten.
     Z2  Der Bestand hat genau die bewerteten Altzyklen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { statischeImporte, importgraph, zyklen } from "../werkzeug/importzyklen.mjs";

/** Bewertete Altzyklen (je Zyklus die Dateien, sortiert). */
const ALTZYKLEN = [
  ["server/lib/accountanmeldung.mjs", "server/lib/arbeitssitzung.mjs", "server/lib/betreiber-zweifaktor.mjs",
    "server/lib/kontofaktor-benachrichtigung.mjs", "server/lib/kontowiederherstellung-zugang.mjs", "server/lib/passwortzuruecksetzen.mjs",
    "server/lib/verlustbenachrichtigung.mjs"],
  ["server/lib/aufraeumen.mjs", "server/lib/provisionierung.mjs", "server/lib/registrierung-lage.mjs"],
  ["server/lib/branchenkatalog.mjs", "server/lib/branchenmodule.mjs", "server/lib/modul-altwege.mjs", "server/lib/modul-posten.mjs", "server/lib/paketstand-basis.mjs"],
  ["src/ansichten/korrekturen.jsx", "src/ansichten/korrekturoffene.jsx"],
];

describe("Importzyklen", () => {
  it("Z1: Werkzeug — statische Importe, keine dynamischen, keine Kommentare; Zyklen und Selbstkanten", () => {
    const t = `import a from "./a.js";\nimport "./b.mjs";\nexport { x } from "../c.js";\nimport * as d from "./d.js";\n`
      + `const e = await import("./e.js");\n// import f from "./f.js";\n/* import g from "./g.js"; */\nimport h from "react";`;
    expect(statischeImporte(t)).toEqual(["./a.js", "./b.mjs", "./d.js", "../c.js"]);
    const g = new Map([["a", new Set(["b"])], ["b", new Set(["a", "c"])], ["c", new Set()], ["d", new Set(["d"])]]);
    expect(zyklen(g)).toEqual([["a", "b"], ["d"]]);
  });

  it("Z2: genau die bewerteten Altzyklen — ein neuer oder veränderter Zyklus ist rot", () => {
    const ist = zyklen(importgraph());
    const schluessel = (k) => k.join(" | ");
    const bekannt = new Set(ALTZYKLEN.map(schluessel));
    const neu = ist.filter((k) => !bekannt.has(schluessel(k)));
    expect(neu, `neue oder veränderte Zyklen: ${JSON.stringify(neu)}`).toEqual([]);
    expect(ist.map(schluessel).sort()).toEqual([...bekannt].sort());
  });
});
