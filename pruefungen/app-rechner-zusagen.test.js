/* App-Rechner ohne Zusagen (Koordinator 03.12.2026): Website und App widersprechen sich nicht. Vor der Rechtsfreigabe von
   Vertrag und AGB nennt der öffentliche Rechner der App (src/main.jsx, Preise) keine Gratis-Zugänge, keine Kündigungsfrist,
   keine Einrichtungsgebühr, keine Export- und keine Testzeit-Zusage — dieselben Muster wie der Website-Wächter
   (pruefungen/website-quelle.test.js, CP-717-C2). Die Mutationsprobe zeigt, dass jede alte Zusage wieder auffiele. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const MAIN = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const abschnitt = (text) => {
  const a = text.indexOf("function Preise(");
  const b = text.indexOf("function SelbstStarten(");
  return text.slice(a, b);
};
/** Grob sichtbarer Text: JSX-Zeilenumbrüche gefaltet. */
const flach = (t) => t.replace(/\s+/g, " ");

const MUSTER = [
  ["Rückrufzusage", /[Bb]evorzugte[rn]?\s+Rückruf/],
  ["Testzeit", /\d+\s+Tage\s+testen|Testphase\s+läuft\s+\d+\s+Tage/],
  ["Kündigungsfrist", /monatlich\s+kündbar|keine\s+Mindestlaufzeit|ohne\s+Kündigungsfrist/i],
  ["kostenlose Einrichtung", /[Kk]eine\s+Einrichtungsgebühr|Einrichtung[^.]{0,30}kostenlos/],
  ["Datenmitnahme gratis", /ohne\s+Zusatzkosten|in\s+jeder\s+Stufe\s+enthalten|ohne\s+Gebühr/],
  ["Gratis-Zugänge", /unbegrenzt\s+und\s+(?:immer\s+)?kostenfrei|[Ww]er\s+geplant\s+wird,\s+kostet\s+nichts|Betriebsrat\s+(?:kosten|zahlt)\s+nichts|ist\s+kostenfrei/],
  ["Export-Zusage", /[Dd]atenmitnahme\s+jederzeit|[Vv]ollständige[rn]?\s+Export/],
  ["Test gratis", /Kostenlos\s+·/],
];
const zusagen = (text) => MUSTER.filter(([, re]) => re.test(flach(text))).map(([was]) => was);

describe("App-Rechner: keine Zusagen vor der Rechtsfreigabe (CP-717-C2)", () => {
  it("der Abschnitt Preise ist gefunden und enthält keine Zusage", () => {
    const t = abschnitt(MAIN);
    expect(t.length).toBeGreaterThan(1000);
    expect(zusagen(t)).toEqual([]);
    expect(flach(t)).toContain("Vertragsbedingungen nach Vereinbarung");
  });
  it("Testzeitraum in Selbststart und Einstieg: dieselbe Quelle, die der Server durchsetzt — kein zweites Literal", async () => {
    const { TESTTAGE } = await import("../server/lib/testbetrieb.mjs");
    const auf = await import("../server/lib/aufraeumen.mjs");
    const { testbetriebRegeln } = await import("../server/lib/preise.mjs");
    const stufen = await import("../src/stufen.js");
    expect(auf.TESTTAGE).toBe(TESTTAGE);
    expect(testbetriebRegeln().tage).toBe(TESTTAGE);
    expect(stufen.TESTTAGE).toBe(TESTTAGE);
    const prov = readFileSync(new URL("../server/lib/provisionierung.mjs", import.meta.url), "utf8");
    expect(prov).toMatch(/import \{ TESTTAGE \} from "\.\/aufraeumen\.mjs";/);
    expect(prov).toMatch(/laeuftAb = new Date\(start\.getTime\(\) \+ TESTTAGE \* TAG_MS\)/);
    expect(MAIN.split("{TESTTAGE} Tage Testzeitraum").length - 1).toBe(2);
    expect(MAIN).not.toMatch(/\b\d+ Tage Testzeitraum/);
    expect(readFileSync(new URL("../server/lib/aufraeumen.mjs", import.meta.url), "utf8")).not.toMatch(/TESTTAGE\s*=\s*\d/);
  });
  it("Mutationsprobe: jede frühere Zusage fiele auf", () => {
    const alt = ["Wer geplant wird, kostet nichts", "sind unbegrenzt und kostenfrei", "monatlich kündbar", "Keine Einrichtungsgebühr",
      "Datenmitnahme jederzeit", "30 Tage testen", "Der Betriebsrat zahlt nichts", "Kostenlos · Keine Zahlungsdaten", "ohne Gebühr, ohne Kündigungsfrist"];
    for (const z of alt) expect(zusagen(z), z).not.toEqual([]);
  });
});
