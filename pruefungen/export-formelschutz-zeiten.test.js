/* Exporte der Zeitwirtschaft mit Namen und Texten, die mit = + - @ oder Tabulator beginnen: keine Zelle darf von einer Tabellenkalkulation als Formel gelesen werden. */
import { describe, it, expect } from "vitest";
import { zeitnachweisCSV } from "../src/lib/zeitnachweis.js";
import { kontoVerlaufCSV, zeitkontenCSV } from "../src/lib/zeitkonten.js";

const BOESE = ["=1+1", "+49 170", "-2+3", "@SUM(A1)", "\t=cmd"];
const zellen = (t) => t.replace(/^﻿/, "").split("\r\n").flatMap((z) => (z.match(/"(?:[^"]|"")*"|[^;]*/g) || []).filter((x, i, a) => !(x === "" && a[i - 1] === "")));
const gefaehrlich = (z) => { const roh = z.replace(/^"|"$/g, "").replace(/""/g, '"'); return /^[\t\r]/.test(roh) || (/^\s*[=+\-@]/.test(roh) && !/^[-+]?\d+([.,]\d+)?$/.test(roh.trim())); };

describe("Formelschutz in den CSV-Ausgaben der Zeitwirtschaft", () => {
  const p = { nachname: BOESE[0], vorname: BOESE[1], personalnummer: BOESE[3] };
  it("Zeitnachweis", () => {
    const t = zeitnachweisCSV(p, BOESE.map((b) => ({ datum: "2026-11-02", tag: `${b} Mo`, art: "dienst", bezeichnung: b, zeit: "07:00-15:00", pause: 30, dauer: 7.5, zaehlt: 7.5, status: b, hinweis: b })));
    expect(t.startsWith("﻿")).toBe(true);
    expect(zellen(t).filter(gefaehrlich)).toEqual([]);
  });
  it("Verlauf und Übersicht des Stundenkontos", () => {
    const v = kontoVerlaufCSV(p, BOESE.map((b) => ({ ym: "2026-11", soll: 160, ist: 150, veraenderung: -10, konto: -10, hinweis: b })));
    const u = zeitkontenCSV(BOESE.map((b) => ({ nachname: b, vorname: b, personalnummer: b, soll: 160, ist: 150, differenz: -10, konto: -10, status: b, hinweis: b })), "2026-11", 40);
    expect(zellen(v).filter(gefaehrlich)).toEqual([]);
    expect(zellen(u).filter(gefaehrlich)).toEqual([]);
    expect(u).toContain("-10,0");   // echte Zahlen bleiben Zahlen
  });
});
