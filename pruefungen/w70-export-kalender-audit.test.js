/* ==========================================================================
   W70 — EXPORT- & KALENDER-AUDIT

   Prüft gezielt:
   - src/lib/kalenderdatei.js: UID-Bereinigung gegen CRLF-/ICS-Injection,
     RFC-5545-Textmaskierung & 75-Oktett-Folding (UTF-8-sicher)
   - src/lib/lohn-layouts.js: Windows-1252-Kodierung inkl. Sonderzeichen/Ersatz,
     UTF-8-BOM (punkt/breit) & CSV-Formelschutz
   - server/lib/modul-objektbericht.mjs: CSV-Formelschutz & CRLF
   - server/funktionen/daten.mjs & kalender.mjs: bereinigter
     Content-Disposition-Dateiname in /vollausgabe und nosniff am ICS-Feed
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { kalenderDatei, icsText, icsZeile } from "../src/lib/kalenderdatei.js";
import { kodiereWindows1252, lohnLayoutDatei } from "../src/lib/lohn-layouts.js";
import { objektberichtCsv } from "../server/lib/modul-objektbericht.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("W70 Export- & Kalender-Audit", () => {
  it("kalenderdatei.js bereinigt UID gegen CRLF-/ICS-Injection, maskiert TEXT und faltet bei ≤75 Oktetten", () => {
    expect(icsText("A\\B;C,D\r\nE\rF\nG\u0000")).toBe("A\\\\B\\;C\\,D\\nE\\nF\\nG");
    const gefaltet = icsZeile("SUMMARY:" + "ä".repeat(50));
    for (const teil of gefaltet.split("\r\n")) {
      expect(Buffer.byteLength(teil, "utf8")).toBeLessThanOrEqual(75);
    }

    const m = {
      name: "Betrieb; Test\r\nINJECT:1",
      dienstarten: [{ id: "F", name: "Früh;Dienst", start: "06:00", ende: "14:00", pause: 30, ort: "Haus, Nord\r\nX-EVIL:1" }],
      abweichungen: { "p1\r\nEND:VEVENT|2026-12-20": "F" },
      abwesenheiten: [],
      zyklus: { wochen: 1, tage: ["F"] },
      anker: "2026-12-14",
      standorte: [],
    };
    const p = { id: "p1\r\nEND:VEVENT", vorname: "Anna", nachname: "Test", eintritt: "2025-01-01", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }] };
    const ics = kalenderDatei(m, p, ["2026-12-20"], { stempel: new Date("2026-12-20T08:00:00Z") });
    expect(ics).toMatch(/\r\n$/);
    expect(ics).not.toMatch(/\r\nX-EVIL:/);
    expect(ics).not.toMatch(/\r\nINJECT:/);
    expect(ics.split("\r\n").filter((l) => l === "END:VEVENT")).toHaveLength(1);
    expect(ics).toContain("UID:p1__END:VEVENT-2026-12-20@centric");
  });

  it("kodiereWindows1252 & lohnLayoutDatei handhaben CP1252, UTF-8-BOM und CSV-Formelschutz sauber", () => {
    const enc = kodiereWindows1252("€ äöüß 🚀");
    expect(enc.bytes[0]).toBe(0x80);
    expect(enc.ersetzt).toEqual(["🚀"]);
    expect(enc.text).toBe("€ äöüß ?");

    const m = {
      name: "Testbetrieb",
      anker: "2026-12-14",
      zyklus: { wochen: 1, tage: ["F"] },
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      personen: [{
        id: "p1", personalnummer: "001", nachname: "=CMD|' /C calc'!A0", vorname: "+Anna",
        eintritt: "2025-01-01", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      }],
      einheiten: [{ id: "e1", name: "Nord" }],
      abweichungen: {},
      abwesenheiten: [],
      lohnarten: [{ id: "la1", nummer: "100", bezeichnung: "@Zuschlag", quelle: "stunden" }],
      monatsabschluss: {},
    };
    const punkt = lohnLayoutDatei(m, "2026-12", "punkt", { mitPlan: true });
    expect(punkt.text.startsWith("\uFEFF")).toBe(true);
    expect(punkt.text).not.toContain(";=CMD");
    expect(punkt.text).not.toContain(";+Anna");

    const ansi = lohnLayoutDatei(m, "2026-12", "ansi", { mitPlan: true });
    expect(ansi.text.startsWith("\uFEFF")).toBe(false);
    expect(ansi.bytes).toBeInstanceOf(Uint8Array);
  });

  it("objektberichtCsv entschärft Formelpräfixe und nutzt CRLF", () => {
    const csv = objektberichtCsv({
      objekt: "=SUM(A1:A2)",
      von: "2026-12-01",
      bis: "2026-12-01",
      tage: [{
        datum: "2026-12-01",
        zeilen: [{ dienst: "F", name: "+Posten", soll: 1, ist: 1, fehlt: 0, status: "besetzt" }],
      }],
      ereignisse: [{ datum: "2026-12-01", uhrzeit: "08:00", art: "\t@alert" }],
    });
    expect(csv).toContain("Objekt;'=SUM(A1:A2)");
    expect(csv).toContain("'+Posten");
    expect(csv).toContain("'\t@alert");
    expect(csv).toMatch(/\r\n$/);
  });

  it("daten.mjs bereinigt Dateinamen in Content-Disposition (/vollausgabe) und kalender.mjs setzt nosniff am Feed", () => {
    const datenSrc = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(datenSrc).toContain('filename="centric-${String(s.bestand).replace(/[^A-Za-z0-9_-]/g, "_")}-${marke}.json"');
    const kalSrc = readFileSync(path.join(WURZEL, "server/funktionen/kalender.mjs"), "utf8");
    expect(kalSrc).toMatch(/content-type": "text\/calendar; charset=utf-8"[\s\S]{0,200}"x-content-type-options": "nosniff"/);
  });
});
