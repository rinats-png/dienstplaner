/* Exporte der Zeitwirtschaft und Lohnausgabe mit Namen und Texten, die mit = + - @ oder Tabulator beginnen: keine Zelle darf von einer Tabellenkalkulation als Formel gelesen werden. */
import { describe, it, expect } from "vitest";
import { zeitnachweisCSV } from "../src/lib/zeitnachweis.js";
import { kontoVerlaufCSV, zeitkontenCSV } from "../src/lib/zeitkonten.js";
import { jahresuebersichtCSV } from "../src/lib/jahresuebersicht.js";
import { lohnLayoutDatei } from "../src/lib/lohn-layouts.js";
import { demobestand } from "../src/lib/fachlogik.js";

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
  it("Jahresübersicht Urlaub und Zeitkonto", () => {
    const j = jahresuebersichtCSV(BOESE.map((b) => ({ nachname: b, vorname: b, personalnummer: b, anspruch: 30, genommen: 5, rest: 25,
      soll: 1920, ist: 1910, differenz: -10, konto: -10, status: b, hinweis: `${b}; Text` })), 2026, 40);
    expect(j.startsWith("﻿")).toBe(true);
    expect(zellen(j).filter(gefaehrlich)).toEqual([]);
    expect(j).toContain("-10,0");
  });
  it("Lohnausgabe in allen vier Dateiformaten (standard, ansi, punkt, breit)", () => {
    const m = structuredClone(demobestand().mandanten[0]);
    const x = m.personen.find((q) => q.imSchichtdienst !== false);
    Object.assign(x, { nachname: "=HYPERLINK(\"x\")", vorname: "+49 170", personalnummer: "@PN1", stundenuebertrag: 5000 });
    m.personen = [x];
    m.dienstarten = [...m.dienstarten, { id: "NZ", name: "Nacht", kurz: "NZ", start: "22:00", ende: "06:00", pause: 0, farbe: "#2C6B63", faktor: 1 }];
    m.lohnarten = { ...m.lohnarten, nacht: { nr: "=1400", text: "-2+3; Nacht\t=cmd" } };
    m.abwesenheiten = []; m.erfassung = {}; m.monatsabschluss = {}; m.abweichungen = {};
    for (let i = 1; i <= 31; i++) m.abweichungen[`${x.id}|2026-10-${String(i).padStart(2, "0")}`] = [2, 3, 4].includes(i) ? "NZ" : "-";
    for (const id of ["standard", "ansi", "punkt", "breit"]) {
      const d = lohnLayoutDatei(m, "2026-10", id);
      expect(d.zeilen, id).toBeGreaterThan(0);
      expect(zellen(d.text).filter(gefaehrlich), id).toEqual([]);
      if (id === "ansi") expect(d.bytes && d.bytes[0]).not.toBe(0xEF);
      else expect(d.text.startsWith("﻿"), id).toBe(true);
    }
  });
});
