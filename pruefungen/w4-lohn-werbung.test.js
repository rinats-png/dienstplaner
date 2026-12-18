/* Betreiberentscheidung 03.12. (A-5, Befund W8): Solange kein echter Import in eine Lohnsoftware nachgewiesen ist, wirbt
   weder die Website noch die App mit Kompatibilität. CENTRIC ist Lohnvorbereitung, keine Lohnabrechnung. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const QUELLEN = ["website/build.py", "src/stufen.js", "src/tour-inhalt.js", "src/handbuch-inhalt.js", "src/ansichten/lohnausgabe.jsx"];
const VERBOTEN = [/kompatib/i, /zertifiz/i, /Lohnprogramm/i, /ein Klick zur Lohnbuchhaltung/i, /fertig für die Lohnbuchhaltung/i,
  /Struktur, die .{0,30}erwartet/i, /erledigt die Lohnabrechnung/i];

describe("Lohn: keine beworbene Kompatibilität ohne Importnachweis", () => {
  for (const d of QUELLEN) {
    it(d, () => {
      const q = lies(d);
      for (const r of VERBOTEN) expect(q, `${d}: ${r}`).not.toMatch(r);
    });
  }
  it("Website nennt den Weg: DATEV-nahe CSV, Import wird mit dem Pilotbetrieb geprüft", () => {
    const q = lies("website/build.py");
    expect(q).toContain("CSV im DATEV-nahen Format");
    expect(q).toContain("Lohnsoftware prüfen wir mit dem Pilotbetrieb");
    expect(q).toContain("CENTRIC bereitet die Lohnabrechnung vor, es rechnet sie nicht.");
  });
});
