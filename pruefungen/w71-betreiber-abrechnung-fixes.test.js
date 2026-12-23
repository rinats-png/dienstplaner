import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ohneW71Nachtrag } from "./w71-nachtrag.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

const DATEIEN = [
  "src/ansichten/betreibermandanten.jsx",
  "src/ansichten/betreiberrechnungen.jsx",
  "src/ansichten/abrechnungsdaten.jsx",
  "src/ansichten/lohnausgabe.jsx",
  "src/ansichten/mandantenrechner.jsx",
  "src/ansichten/tarifwerk.jsx",
  "src/ansichten/mandantanlegen.jsx",
  "src/ansichten/mandantneuanlegen.jsx",
];

describe("W71: Betreiber- und Abrechnungs-Härtungen", () => {
  it("ohneW71Nachtrag rechnet alle 8 Dateien strikt genau einmal zurück", () => {
    for (const d of DATEIEN) {
      const aktuell = lies(d);
      const zurueck = ohneW71Nachtrag(d, aktuell);
      expect(zurueck, d).not.toBe(aktuell);
      expect(() => ohneW71Nachtrag(d, zurueck), `${d}: zweites Zurückrechnen muss werfen`).toThrow(/nicht genau einmal/);
    }
  });

  it("betreibermandanten.jsx: synchrone useRef-Sperre in TarifwechselFormular.senden", () => {
    const q = lies("src/ansichten/betreibermandanten.jsx");
    expect(q).toContain("const sperreRef = useRef(false);");
    expect(q).toMatch(/const senden = async \(\) => \{\s*if \(sperreRef\.current\) return;\s*sperreRef\.current = true;/);
    expect(q).toMatch(/finally \{ sperreRef\.current = false; setCode\(""\); setLaeuft\(false\); \}/);
  });

  it("betreiberrechnungen.jsx: scope=col, aria-label, 320px-Grid und Number.isFinite-Guards", () => {
    const q = lies("src/ansichten/betreiberrechnungen.jsx");
    expect(q).toContain('<th key={i} scope="col"');
    expect(q).toContain('aria-label="Rechnungsmonat"');
    expect(q).toContain("minmax(min(100%, 230px), 1fr)");
    expect(q).toContain("Number.isFinite(Number(r?.brutto))");
    expect(q).toContain("Number.isFinite(Number(betreiber.steuersatz))");
    expect(q).toContain("Number.isFinite(Number(betreiber.zahlungsziel))");
    expect(q).toContain('akt.setzeBetreiber("steuersatz", v)');
    expect(q).toContain('akt.setzeBetreiber("zahlungsziel", v)');
  });

  it("abrechnungsdaten.jsx: Leer-auf-null, Number.isFinite-Guard und scope=col", () => {
    const q = lies("src/ansichten/abrechnungsdaten.jsx");
    expect(q).toContain('scope="col"');
    expect(q).toContain('if (roh === "") akt.setzeZuschlag(z.id, "prozent", null);');
    expect(q).toContain('else if (Number.isFinite(Number(roh))) akt.setzeZuschlag(z.id, "prozent", Number(roh));');
  });

  it("lohnausgabe.jsx: synchrone useRef-Sperre in Klaerungsbericht.laden und scope=col", () => {
    const q = lies("src/ansichten/lohnausgabe.jsx");
    expect(q).toContain("const sperreRef = useRef(false);");
    expect(q).toMatch(/const laden = async \(\) => \{\s*if \(sperreRef\.current\) return;\s*sperreRef\.current = true;/);
    expect(q).toMatch(/finally \{ sperreRef\.current = false; setLaeuft\(false\); \}/);
    expect(q.match(/scope="col"/g)).toHaveLength(2);
  });

  it("mandantenrechner.jsx: 320px-Grid und Number.isFinite-Guards", () => {
    const q = lies("src/ansichten/mandantenrechner.jsx");
    expect(q).toContain("minmax(min(100%, 250px), 1fr)");
    expect(q).toContain("Number.isFinite(wert)");
    expect(q).toContain("if (Number.isFinite(v)) aendereStandort(i, v);");
  });

  it("tarifwerk.jsx: synchrone Doppel-Submit-Sperre beim Anwenden", () => {
    const q = lies("src/ansichten/tarifwerk.jsx");
    expect(q).toContain("const sperreRef = useRef(false);");
    expect(q).toContain("akt.tarifwerkAnwenden(t.id)");
    expect(q).toMatch(/const anwenden = \(\) => \{\s*if \(sperreRef\.current \|\| !t\) return;\s*sperreRef\.current = true;/);
  });

  it("mandantanlegen.jsx: 320px-Grids in Schritt 1, Number.isFinite und aria-label in Quali-Zeilen", () => {
    const q = lies("src/ansichten/mandantanlegen.jsx");
    expect(q).not.toContain('gridTemplateColumns: "1fr 1fr"');
    expect(q).not.toContain('gridTemplateColumns: "2fr 1fr"');
    expect(q).toContain("minmax(min(100%, 220px), 1fr)");
    expect(q).toContain("minmax(min(100%, 200px), 1fr)");
    expect(q).toContain("Bezeichnung der Qualifikation");
    expect(q).toContain("Kürzel der Qualifikation");
    expect(q).toContain("Gültigkeit der Qualifikation");
    expect(q).toContain("Rechtsgrundlage der Qualifikation");
    expect(q).toContain("Ebene der Qualifikation");
    expect(q).toContain("Bezug der Qualifikation");
    expect(q).toContain("if (Number.isFinite(v)) setz(\"standorte\"");
    expect(q).toContain("if (Number.isFinite(v)) setz(k, v)");
    expect(q).toContain("if (Number.isFinite(v)) setz(\"zuschlaege\"");
    expect(q).toContain("if (Number.isFinite(v)) setz(\"testTage\", v)");
  });

  it("mandantneuanlegen.jsx: synchrone useRef-Sperre in anlegen", () => {
    const q = lies("src/ansichten/mandantneuanlegen.jsx");
    expect(q).toContain("const anlegenRef = useRef(false);");
    expect(q).toMatch(/const anlegen = async \(\) => \{\s*if \(!name\.trim\(\) \|\| laeuft \|\| anlegenRef\.current\) return;\s*anlegenRef\.current = true;/);
    expect(q).toMatch(/finally \{ anlegenRef\.current = false; setLaeuft\(false\); \}/);
  });
});
