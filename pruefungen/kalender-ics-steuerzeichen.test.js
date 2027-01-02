/* ==========================================================================
   KALENDER-FEED: Steuerzeichen in Textwerten (RFC 5545, TEXT)

   Namen und Texte gelangen maskiert in den Feed. Zeilenumbrüche werden zu \n, Semikolon, Komma und Rückstrich
   werden maskiert; Steuerzeichen (NUL und übrige C0-Zeichen außer Tabulator, DEL) entfallen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { baueICS } from "../server/funktionen/kalender.mjs";

const STAND = new Date("2026-12-01T10:00:00Z");
const termin = (titel, text = "", ort = "") =>
  ({ titel, text, ort, datum: "2026-12-02", von: "08:00", endDatum: "2026-12-02", bisZeit: "16:00", id: "t1" });
const KEIN_STEUERZEICHEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const inhalt = (ics) => ics.replace(/\r\n/g, "");   // Zeilenenden des Formats entfernen, dann darf nichts Steuerzeichenhaltiges bleiben

describe("baueICS: Steuerzeichen", () => {
  it("NUL und weitere Steuerzeichen im Betriebsnamen entfallen", () => {
    const ics = baueICS("Be\u0000trieb\u0007\u001b\u007f Nord", [], STAND);
    expect(KEIN_STEUERZEICHEN.test(inhalt(ics))).toBe(false);
    expect(ics).toContain("X-WR-CALNAME:Dienstplan Betrieb Nord");
  });

  it("auch in Titel, Text und Ort", () => {
    const ics = baueICS("B", [termin("Fr\u0000ueh", "Te\u0001xt", "Or\u0008t")], STAND);
    expect(KEIN_STEUERZEICHEN.test(inhalt(ics))).toBe(false);
    expect(ics).toMatch(/SUMMARY:Frueh/);
  });

  it("Maskierung bleibt: Umbruch, Semikolon, Komma, Rückstrich; Tabulator bleibt", () => {
    const ics = baueICS("A\r\nB;C,D\\E\tF", [], STAND);
    expect(ics).toContain("X-WR-CALNAME:Dienstplan A\\nB\\;C\\,D\\\\E\tF");
  });

  it("ein eingeschleuster Umbruch mit NUL erzeugt keine neue Zeile", () => {
    const ics = baueICS("Betrieb\u0000\r\nBEGIN:VEVENT\r\nSUMMARY:X", [], STAND);
    expect(ics.split("\r\n").some((z) => z.startsWith("BEGIN:VEVENT"))).toBe(false);
  });
});
