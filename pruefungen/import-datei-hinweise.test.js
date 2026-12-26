/* P-1 und E-4 (docs/acc45/IMPORT-RESTLISTE-2026-12.md): Hinweise des Parsers zur Datei im Schritt „Prüfen“.

   - Die Oberfläche zeigt feste Sätze je Code (src/lib/import-ablauf.js `dateiHinweiseText`), nie den Text des Servers:
     kein Dateiname, keine Endung, kein Blattname, kein Zellinhalt.
   - ENDUNG_ABWEICHEND nennt am Server nur noch das erkannte Format (parser-kern.mjs), keinen Teil des Namens.
   - Ohne Hinweise erscheint keine Liste. Bereinigungs-Hinweise (leere Zeilen/Spalten/Blätter) und unbekannte Codes werden nicht gezeigt.
   Keine Uhr, kein Netz (Attrappe der Schnittstelle). */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImportDateiAnsicht } from "../src/ansichten/import-datei.jsx";
import { erzeugeAblauf, dateiHinweiseText } from "../src/lib/import-ablauf.js";
import { erzeugeAttrappe } from "./hilfen/import-schnittstelle-attrappe.mjs";
import { parseDatei } from "../server/lib/import/parser.mjs";

const NAME = "Mueller-Joerg";                 // steht für einen Personennamen im Dateinamen
const ALT_ENDUNG = { code: "ENDUNG_ABWEICHEND", nachricht: `Die Dateiendung „.${NAME.toLowerCase()}“ passt nicht zum Inhalt; die Datei wurde als CSV gelesen.` };
const ZEICHEN = { code: "ZEICHENSATZ_ERSATZ", nachricht: "Die Datei ist nicht UTF-8-kodiert; sie wurde als Windows-1252 gelesen." };
const LEERE = { code: "LEERE_ZEILEN_ENTFERNT", nachricht: "Blatt „Geheimblatt“: 2 leere Zeile(n) entfernt.", blatt: "Geheimblatt", anzahl: 2 };

async function pruefansicht(hinweise, format = "csv", dateiname = `${NAME}.csv`) {
  const s = erzeugeAttrappe();
  const upload = s.upload;
  s.upload = async (d, art) => { const r = await upload(d, art); return { ...r, daten: { ...r.daten, format, hinweise } }; };
  const a = erzeugeAblauf(s);
  await a.hochladen({ name: dateiname });
  const z = a.zustand();
  expect(z.schritt).toBe("pruefen");
  return renderToStaticMarkup(h(ImportDateiAnsicht, { z, a, onClose() {} }));
}

describe("P-1 dateiHinweiseText: feste Sätze, kein Text des Servers", () => {
  it("bekannte Codes ergeben je einen festen Satz in der Reihenfolge des Servers", () => {
    const t = dateiHinweiseText([ZEICHEN, { code: "DATUMSSYSTEM_1904", nachricht: "x" }, { code: "MAKROS_VERWORFEN" },
      { code: "EXTERNE_VERWEISE_IGNORIERT" }, { code: "EINGEBETTETE_OBJEKTE_IGNORIERT" }, { code: "AUSGEBLENDETES_BLATT", blatt: "Geheimblatt" }], "xlsx");
    expect(t).toHaveLength(6);
    expect(t[0]).toMatch(/^Die Datei ist nicht als UTF-8 gespeichert und wurde als Windows-1252 gelesen\. Bitte Umlaute/);
    expect(t[1]).toMatch(/Datumssystem 1904/);
    expect(t[2]).toMatch(/Makros/);
    expect(t.join(" ")).not.toContain("Geheimblatt");
  });
  it("ENDUNG_ABWEICHEND: nur das erkannte Format, nie der Text des Servers (E-4)", () => {
    expect(dateiHinweiseText([ALT_ENDUNG], "csv")).toEqual(["Die Dateiendung passt nicht zum Inhalt; die Datei wurde nach ihrem Inhalt gelesen (als CSV)."]);
    expect(dateiHinweiseText([ALT_ENDUNG], "xlsx")[0]).toMatch(/\(als XLSX\)\.$/);
    /* unbekanntes Format: kein Wert aus der Antwort im Satz */
    expect(dateiHinweiseText([ALT_ENDUNG], "<b>x</b>")).toEqual(["Die Dateiendung passt nicht zum Inhalt; die Datei wurde nach ihrem Inhalt gelesen."]);
    expect(dateiHinweiseText([ALT_ENDUNG], "csv").join(" ").toLowerCase()).not.toContain("mueller");
  });
  it("Bereinigung, unbekannte Codes, doppelte Codes, kaputte Einträge: nicht gezeigt bzw. einmal", () => {
    expect(dateiHinweiseText([LEERE, { code: "LEERE_SPALTEN_ENTFERNT" }, { code: "LEERES_BLATT" }, { code: "NEU_UNBEKANNT", nachricht: NAME }], "csv")).toEqual([]);
    expect(dateiHinweiseText([{ code: "AUSGEBLENDETES_BLATT", blatt: "A" }, { code: "AUSGEBLENDETES_BLATT", blatt: "B" }], "xlsx")).toHaveLength(1);
    expect(dateiHinweiseText([null, "ZEICHENSATZ_ERSATZ", 7, { code: "__proto__" }, { code: "toString" }], "csv")).toEqual([]);
    expect(dateiHinweiseText(undefined, "csv")).toEqual([]);
    expect(dateiHinweiseText({ code: "ZEICHENSATZ_ERSATZ" }, "csv")).toEqual([]);
  });
});

describe("P-1 Schritt „Prüfen“ zeigt die Hinweisliste", () => {
  it("Zeichensatz-Ersatz und abweichende Endung sichtbar, ohne Dateinamen, ohne Blattnamen", async () => {
    const x = await pruefansicht([ALT_ENDUNG, ZEICHEN, LEERE]);
    expect(x).toContain('<ul aria-label="Hinweise zur Datei"');
    expect(x).toContain("<li>Die Datei ist nicht als UTF-8 gespeichert und wurde als Windows-1252 gelesen. Bitte Umlaute und Sonderzeichen in der Liste prüfen.</li>");
    expect(x).toContain("<li>Die Dateiendung passt nicht zum Inhalt; die Datei wurde nach ihrem Inhalt gelesen (als CSV).</li>");
    expect(x.toLowerCase()).not.toContain("mueller");
    expect(x).not.toContain("Geheimblatt");
    expect(x.match(/<li>/g)).toHaveLength(2);
    /* über den erkannten Spalten */
    expect(x.indexOf("Hinweise zur Datei")).toBeLessThan(x.indexOf("Erkannte Spalten"));
  });
  it("Datumssystem 1904 sichtbar", async () => {
    const x = await pruefansicht([{ code: "DATUMSSYSTEM_1904", nachricht: "…" }], "xlsx");
    expect(x).toMatch(/<li>Die Datei verwendet das Datumssystem 1904/);
  });
  it("ohne Hinweise (oder nur Bereinigung) keine Liste", async () => {
    expect(await pruefansicht([])).not.toContain("Hinweise zur Datei");
    expect(await pruefansicht([LEERE])).not.toContain("Hinweise zur Datei");
  });
  it("Hinweise gehören zur Datei: eine neue Datei ohne Hinweise räumt die Liste ab", async () => {
    const s = erzeugeAttrappe();
    const upload = s.upload;
    let hinweise = [ZEICHEN];
    s.upload = async (d, art) => { const r = await upload(d, art); return { ...r, daten: { ...r.daten, hinweise } }; };
    const a = erzeugeAblauf(s);
    await a.hochladen({ name: "a.csv" });
    expect(renderToStaticMarkup(h(ImportDateiAnsicht, { z: a.zustand(), a, onClose() {} }))).toContain("Hinweise zur Datei");
    hinweise = [];
    await a.hochladen({ name: "b.csv" });
    expect(renderToStaticMarkup(h(ImportDateiAnsicht, { z: a.zustand(), a, onClose() {} }))).not.toContain("Hinweise zur Datei");
  });
});

describe("E-4 Server: ENDUNG_ABWEICHEND ohne Namensteil", () => {
  it("Endung, die ein Name sein kann („Liste.Mueller-Joerg“): Hinweis nennt nur das Format", async () => {
    for (const name of [`Liste.${NAME}`, `personal.csv;rm -rf`, `${NAME}.xlsx`, `x.${"n".repeat(40)}`]) {
      const r = await parseDatei({ buffer: Buffer.from("Nachname;Vorname\nA;B\n"), name });
      expect(r.ok, name).toBe(true);
      const e = r.hinweise.filter((x) => x.code === "ENDUNG_ABWEICHEND");
      expect(e.map((x) => x.nachricht), name).toEqual(["Die Dateiendung passt nicht zum Inhalt; die Datei wurde als CSV gelesen."]);
      expect(JSON.stringify(r.hinweise).toLowerCase(), name).not.toMatch(/mueller|rm -rf|nnnn/);
    }
  });
  it("passende Endung: kein Hinweis (Gegenprobe)", async () => {
    const r = await parseDatei({ buffer: Buffer.from("Nachname;Vorname\nA;B\n"), name: `${NAME}.csv` });
    expect(r.hinweise.filter((x) => x.code === "ENDUNG_ABWEICHEND")).toEqual([]);
  });
});
