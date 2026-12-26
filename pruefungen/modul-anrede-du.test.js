/* ==========================================================================
   W7 (2026-12-03, offener Punkt 6): Anrede in den Branchenmodulen einheitlich „du“

   Die Modulmasken und der Arbeitsplatz sprechen mit „du“ an (arbeitsplatz.js: „deine Einheit“, „Deine Einträge“).
   Die Meldung nach „Als Schichtfolge übernehmen“ (kontimodelle-uebernehmen.js) und der Hinweis nach dem Anlegen
   einer Maschinenqualifikation (maschinenqual-pflege.js) sagten „Sie“. Geprüft wird der Quelltext aller Dateien
   unter src/module ohne Kommentare: kein „Sie“, „Ihnen“, „Ihr …“ als Anrede.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

const ORDNER = new URL("../src/module/", import.meta.url);
const dateien = readdirSync(ORDNER).filter((f) => /\.(js|jsx)$/.test(f));
/* Block- und Zeilenkommentare entfernen; „//“ nach einem Doppelpunkt (Adressen in Texten) bleibt. */
const ohneKommentare = (q) => q.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const SIE = /\b(Sie|Ihnen|Ihre?[nmrs]?)\b/;

describe("Anrede „du“ in src/module", () => {
  it("es gibt Dateien zu prüfen", () => { expect(dateien.length).toBeGreaterThan(20); });
  it.each(dateien)("%s: keine Sie-Anrede", (f) => {
    const zeilen = ohneKommentare(readFileSync(new URL(f, ORDNER), "utf8")).split("\n").filter((z) => SIE.test(z));
    expect(zeilen).toEqual([]);
  });
  it("die Kontimodell-Meldung nennt den nächsten Schritt in der du-Form", () => {
    const q = readFileSync(new URL("kontimodelle-uebernehmen.js", ORDNER), "utf8");
    expect(q).toMatch(/bis du Personen in „Schichtmodelle“ zuordnest/);
  });
});
