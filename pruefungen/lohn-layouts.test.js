/* ==========================================================================
   Lohnausgabe: wählbare Dateiformate, Formatprüfung, Vorschau, Fehlerhinweise (src/lib/lohn-layouts.js,
   src/komponenten/lohn-dateiformat.jsx, exportDATEV mit `layout`).

   Geprüft: Das Standardlayout ist byte-gleich zur bisherigen Datei; Windows-1252 (Zeichensatz), Dezimalpunkt, eine Zeile je
   Person; der Dateiname trägt Zeitraum und Layout; die Formatprüfung findet fehlende und doppelte Personalnummern, die
   Sammelnummer 9999 und nicht darstellbare Zeichen; die Aktion gibt Bytes im richtigen Zeichensatz aus, fragt mit den Fehlern
   und verweigert andere Layouts ohne das Recht auf die Abrechnungsdaten. Entgelte werden nirgends berechnet.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const ausgaben = [];
vi.mock("../src/lib/download.js", () => ({ lade: (name, inhalt, typ) => { ausgaben.push({ name, inhalt, typ }); return true; } }));

import { demobestand, datevCSV, lohnausgabeDateiname } from "../src/lib/fachlogik.js";
import { LOHN_LAYOUTS, layoutVon, kodiereWindows1252, lohnLayoutDatei, lohnDateiPruefung, lohnVorschau, fehlerZeilen } from "../src/lib/lohn-layouts.js";
import { LohnDateiformat } from "../src/komponenten/lohn-dateiformat.jsx";
import { aktionenStammdaten } from "../src/app/aktionen/stammdaten.js";
import { readFileSync } from "node:fs";

const YM = "2026-10";   // vergangener, nicht abgeschlossener Monat
const uhr = (tag) => { vi.useFakeTimers({ now: new Date(`${tag}T11:00:00.000Z`), toFake: ["Date"] }); };   // zeit-ok: feste Uhr der Prüfung
afterEach(() => { vi.useRealTimers(); ausgaben.length = 0; });

const NACHT = { id: "NZ", name: "Nacht", kurz: "NZ", start: "22:00", ende: "06:00", pause: 0, farbe: "#2C6B63", faktor: 1 };
/** Ein Betrieb mit einer Person (Nachdienste an `tage`, Übertrag für Mehrarbeit) und frei wählbaren Angaben. */
function betrieb(tage = [2, 3, 4], extra = {}) {
  const m = structuredClone(demobestand().mandanten[0]);
  const p = m.personen.find((x) => x.imSchichtdienst !== false);
  Object.assign(p, { stundenuebertrag: 5000, personalnummer: "4711", eintritt: "2020-01-01", austritt: "", nachname: "Müller", vorname: "Jörg" }, extra);
  m.personen = [p];
  m.dienstarten = [...m.dienstarten, NACHT];
  m.abwesenheiten = []; m.erfassung = {}; m.monatsabschluss = {}; m.abweichungen = {};
  for (let i = 1; i <= 31; i++) m.abweichungen[`${p.id}|${YM}-${String(i).padStart(2, "0")}`] = tage.includes(i) ? NACHT.id : "-";
  return { m, p };
}
const zeilen = (text) => text.replace(/^\uFEFF/, "").split("\r\n");

describe("Layouts", () => {
  it("vier Layouts, Standard zuerst; eine unbekannte Kennung gilt als Standard", () => {
    expect(LOHN_LAYOUTS.map((l) => l.id)).toEqual(["standard", "ansi", "punkt", "breit"]);
    expect(layoutVon("gibtesnicht").id).toBe("standard");
    expect(layoutVon(undefined).id).toBe("standard");
    for (const l of LOHN_LAYOUTS) expect(l.beschreibung.length).toBeGreaterThan(20);
  });

  it("Standard ist byte-gleich zur bisherigen Datei und zum bisherigen Namen", () => {
    uhr("2026-12-20");
    const { m } = betrieb();
    const d = lohnLayoutDatei(m, YM, "standard");
    expect(d.text).toBe(datevCSV(m, YM));
    expect(d.dateiname).toBe(lohnausgabeDateiname(m, YM, "csv"));
    expect(d.bytes).toBeNull();
    expect(d.typ).toBe("text/csv;charset=utf-8");
    expect(d.text.startsWith("\uFEFFPersonalnummer;Nachname;Vorname;Lohnart;Bezeichnung;Stunden;Monat;Jahr")).toBe(true);
    expect(d.zeilen).toBeGreaterThan(0);
  });

  it("Dezimalpunkt: gleiche Zeilen, Punkt statt Komma, nie Tausendertrennzeichen; Name mit Zeitraum und Layout", () => {
    uhr("2026-12-20");
    const { m } = betrieb();
    const d = lohnLayoutDatei(m, YM, "punkt");
    const std = zeilen(datevCSV(m, YM));
    const z = zeilen(d.text);
    expect(z).toHaveLength(std.length);
    expect(z[0]).toBe(std[0]);
    for (const [i, x] of z.slice(1).entries()) {
      const f = x.split(";");
      expect(f[5]).toMatch(/^\d+\.\d\d$/);
      expect(f.slice(0, 5)).toEqual(std[i + 1].split(";").slice(0, 5));
    }
    expect(d.text.startsWith("\uFEFF")).toBe(true);
    expect(d.dateiname).toMatch(/_2026-10.*_dezimalpunkt\.csv$/);
    /* Die 5000 h Übertrag ergeben Mehrarbeit ≥ 1000: Der Standard trägt Tausenderpunkt, das Layout nicht. */
    expect(std.join("\n")).toMatch(/\d\.\d{3},\d\d/);
    expect(z.join("\n")).not.toMatch(/\d\.\d{3},\d\d/);
  });

  it("Eine Zeile je Person: Spalte je Lohnart, Stunden wie im Langformat summiert", () => {
    uhr("2026-12-20");
    const { m } = betrieb();
    const lang = zeilen(lohnLayoutDatei(m, YM, "punkt").text).slice(1).map((x) => x.split(";"));
    const d = lohnLayoutDatei(m, YM, "breit");
    const z = zeilen(d.text);
    const kopf = z[0].split(";");
    expect(kopf.slice(0, 5)).toEqual(["Personalnummer", "Nachname", "Vorname", "Monat", "Jahr"]);
    expect(kopf.at(-1)).toBe("Hinweis");
    expect(z).toHaveLength(2);   // Kopf + eine Person
    const nummern = [...new Set(lang.map((f) => f[3]))].sort((a, b) => a.localeCompare(b, "de", { numeric: true }));
    expect(kopf.slice(5, -1)).toEqual(nummern.map((n) => `Stunden Lohnart ${n}`));
    const person = z[1].split(";");
    expect(person.slice(0, 5)).toEqual(["4711", "Müller", "Jörg", "10", "2026"]);
    for (const f of lang) {
      const spalte = 5 + nummern.indexOf(f[3]);
      expect(person[spalte].replace(",", ".")).toBe(f[5]);
    }
    expect(d.dateiname).toMatch(/_je-person\.csv$/);
  });

  it("Windows-1252: Umlaute und Euro als Einzelbyte, ohne Marke; Unbekanntes wird „?“ und gemeldet", () => {
    const k = kodiereWindows1252("Müller € – Łódź");
    expect([...k.bytes.slice(0, 6)]).toEqual([0x4D, 0xFC, 0x6C, 0x6C, 0x65, 0x72]);
    expect(k.bytes[7]).toBe(0x80);    // €
    expect(k.bytes[9]).toBe(0x96);    // Gedankenstrich
    expect(k.ersetzt).toEqual(["Ł", "ź"]);
    expect(k.text).toBe("Müller € – ?ód?");
    expect(kodiereWindows1252("😀").ersetzt).toEqual(["😀"]);   // ein Zeichen, nicht zwei Ersatzhälften
    expect(kodiereWindows1252("😀").bytes).toHaveLength(1);

    uhr("2026-12-20");
    const { m } = betrieb();
    const d = lohnLayoutDatei(m, YM, "ansi");
    expect(d.bytes).toBeInstanceOf(Uint8Array);
    expect(d.bytes[0]).not.toBe(0xEF);              // keine UTF-8-Marke
    expect(d.typ).toBe("text/csv;charset=windows-1252");
    expect(d.bytes.includes(0xFC)).toBe(true);      // ü
    expect(d.bytes.includes(0xC3)).toBe(false);     // kein UTF-8-Zweibyte-Vorspann
    expect(d.text).toContain("Müller");
    expect(d.dateiname).toMatch(/_ansi\.csv$/);
    expect(d.ersetzt).toEqual([]);
  });

  it("Vorschau: erste Zeilen ohne Marke, Gesamtzahl der Datenzeilen", () => {
    expect(lohnVorschau({ text: "\uFEFFa\r\nb\r\nc\r\nd" }, 2)).toEqual({ zeilen: ["a", "b"], weitere: 2, datenzeilen: 3 });
    expect(lohnVorschau({ text: "kopf" })).toEqual({ zeilen: ["kopf"], weitere: 0, datenzeilen: 0 });
  });
});

describe("Formatprüfung", () => {
  const codes = (p) => p.befunde.map((b) => b.code);

  it("sauberer Betrieb: keine Befunde", () => {
    uhr("2026-12-20");
    const { m } = betrieb();
    const p = lohnDateiPruefung(m, YM, "punkt");
    expect(p.befunde).toEqual([]);
    expect(p.vorschau.zeilen.length).toBeGreaterThan(1);
  });

  it("ohne Personalnummer: Fehler (die Datei trägt die interne Kennung); gemeinsame Nummer verschiedener Personen: Fehler", () => {
    uhr("2026-12-20");
    const { m } = betrieb([2, 3], { personalnummer: "" });
    const p = lohnDateiPruefung(m, YM, "standard");
    expect(codes(p)).toContain("ohne-personalnummer");
    expect(p.befunde.find((b) => b.code === "ohne-personalnummer").stufe).toBe("fehler");
    expect(p.befunde.find((b) => b.code === "ohne-personalnummer").text).toContain("Müller, Jörg");

    const zwei = betrieb([2, 3]);
    const q = structuredClone(zwei.p);
    q.id = "zweite-person"; q.nachname = "Meier"; q.abweichungen = undefined;
    zwei.m.personen.push(q);
    for (let i = 1; i <= 31; i++) zwei.m.abweichungen[`${q.id}|${YM}-${String(i).padStart(2, "0")}`] = [2, 3].includes(i) ? NACHT.id : "-";
    expect(codes(lohnDateiPruefung(zwei.m, YM, "standard"))).toContain("personalnummer-doppelt");
  });

  it("Personalnummer mit Sonderzeichen: Fehler; mit Buchstaben: Hinweis", () => {
    uhr("2026-12-20");
    expect(lohnDateiPruefung(betrieb([2], { personalnummer: "47;11" }).m, YM, "standard").befunde.find((b) => b.code === "personalnummer-zeichen").stufe).toBe("fehler");
    const h = lohnDateiPruefung(betrieb([2], { personalnummer: "P-4711" }).m, YM, "standard");
    expect(h.befunde.find((b) => b.code === "personalnummer-ziffern").stufe).toBe("hinweis");
    expect(fehlerZeilen(h.befunde)).toEqual([]);   // Hinweise gehören nicht in die Rückfrage
  });

  it("Lohnart ohne Zuordnung (9999): Fehler; nicht numerische Lohnart: Hinweis", () => {
    uhr("2026-12-20");
    const a = betrieb([2, 3]);
    a.m.lohnarten = {};   // keine Zuordnung: Rückfall auf die Sammelnummer
    expect(codes(lohnDateiPruefung(a.m, YM, "standard"))).toContain("lohnart-nicht-zugeordnet");
    const b = betrieb([2, 3]);
    b.m.lohnarten = { nacht: { nr: "N14", text: "Nacht" }, mehrarbeit: { nr: "1200", text: "Mehrarbeit" }, sonntag: { nr: "1410", text: "So" },
      feiertag: { nr: "1420", text: "Fe" }, samstag: { nr: "1430", text: "Sa" }, bereitschaft: { nr: "1500", text: "Be" }, ruf: { nr: "1510", text: "Ru" } };
    expect(codes(lohnDateiPruefung(b.m, YM, "standard"))).toContain("lohnart-ziffern");
  });

  it("Windows-1252 mit nicht darstellbarem Zeichen im Namen: Fehler mit dem Zeichen; im Standardlayout keiner", () => {
    uhr("2026-12-20");
    const { m } = betrieb([2, 3], { nachname: "Błaszczyk" });
    const a = lohnDateiPruefung(m, YM, "ansi");
    const f = a.befunde.find((b) => b.code === "zeichen-ersetzt");
    expect(f.stufe).toBe("fehler");
    expect(f.text).toContain("ł");
    expect(a.datei.text).toContain("B?aszczyk");
    expect(codes(lohnDateiPruefung(m, YM, "standard"))).not.toContain("zeichen-ersetzt");
  });

  it("Tausenderpunkt im Standardlayout: Hinweis, im Layout Dezimalpunkt nicht", () => {
    uhr("2026-12-20");
    const { m } = betrieb();
    expect(codes(lohnDateiPruefung(m, YM, "standard"))).toContain("tausendertrenner");
    expect(codes(lohnDateiPruefung(m, YM, "punkt"))).not.toContain("tausendertrenner");
  });

  it("Monat ohne Zeilen: Hinweis, kein Fehler", () => {
    uhr("2026-12-20");
    const { m } = betrieb([], { stundenuebertrag: 0 });
    const p = lohnDateiPruefung(m, YM, "standard");
    expect(codes(p)).toEqual(["leer"]);
    expect(fehlerZeilen(p.befunde)).toEqual([]);
  });
});

describe("Oberfläche", () => {
  it("zeigt Layoutwahl, Dateiname, Prüfergebnis und Vorschau; Fehler als Warnung mit Rolle alert", () => {
    uhr("2026-12-20");
    const { m } = betrieb([2, 3], { nachname: "Błaszczyk" });
    const html = renderToStaticMarkup(createElement(LohnDateiformat, { mk: m, ym: YM, layout: "ansi", setLayout: () => {} }));
    expect(html).toContain("Dateiformat und Vorschau");
    expect(html).toContain("Windows-1252 (ANSI)");
    for (const l of LOHN_LAYOUTS) expect(html).toContain(`value="${l.id}"`);
    expect(html).toContain("Dateiformat der Lohnausgabe");
    expect(html).toContain("_ansi.csv");
    expect(html).toContain("data-lohn-vorschau");
    expect(html).toContain("Personalnummer;Nachname;Vorname;Lohnart");
    expect(html).toContain("Formatprüfung: 1 Fehler");
    expect(html).toContain('role="alert"');
    expect(html).toContain("B?aszczyk");
    const sauber = renderToStaticMarkup(createElement(LohnDateiformat, { mk: betrieb().m, ym: YM, layout: "punkt", setLayout: () => {} }));
    expect(sauber).toContain("keine Auffälligkeiten");
    expect(sauber).not.toContain('role="alert"');
  });

  it("die Lohnausgabe hängt die Karte ein und reicht die Wahl an exportDATEV weiter", () => {
    const q = readFileSync(new URL("../src/ansichten/lohnausgabe.jsx", import.meta.url), "utf8");
    expect(q).toMatch(/<LohnDateiformat mk=\{mk\} ym=\{ym\} layout=\{layout\} setLayout=\{setLayout\} \/>/);
    expect(q).toMatch(/akt\.exportDATEV\(ym, \{ layout \}\)/);
    expect(q).toMatch(/akt\.exportDATEV\(ym, \{ mitPlan: true, layout \}\)/);
  });
});

describe("Aktion exportDATEV mit Layout", () => {
  const sitzFuer = (m, rolle) => ({ rolle: "kunde", mandant: m, person: { ...m.personen[0], rolle }, zugangRolle: rolle });
  const lauf = (m, rolle, wahl, bestaetigen = () => true) => {
    const fragen = []; const meldungen = [];
    globalThis.window = { confirm: (t) => { fragen.push(String(t)); return bestaetigen(t); } };
    const k = { sitz: sitzFuer(m, rolle), ref: { current: { mandanten: [m], session: { mandantId: m.id, personId: m.personen[0].id } } },
      melde: (t) => meldungen.push(t), setAusgabe: () => {}, ym: YM };
    aktionenStammdaten(k).exportDATEV(YM, wahl);
    return { fragen, meldungen };
  };

  it("Windows-1252: Bytes mit passendem Typ und Dateinamen mit Zeitraum und Layout; ohne Fehler keine Formatprüfung in der Rückfrage", () => {
    uhr("2026-12-20");
    const { m } = betrieb();
    const { fragen, meldungen } = lauf(m, "leitung", { layout: "ansi" });
    const csv = ausgaben.find((a) => a.name.endsWith(".csv"));
    expect(csv.inhalt).toBeInstanceOf(Uint8Array);
    expect(csv.typ).toBe("text/csv;charset=windows-1252");
    expect(csv.name).toMatch(/lohnausgabe_.*_2026-10.*_ansi\.csv$/);
    expect(fragen[0]).not.toContain("Formatprüfung");
    expect(meldungen[0]).toMatch(/Lohnartensätze ausgegeben/);
  });

  it("Dezimalpunkt und je Person: Text mit Marke; Fehler der Formatprüfung stehen in der Rückfrage, Abbruch gibt nichts aus", () => {
    uhr("2026-12-20");
    const { m } = betrieb([2, 3], { nachname: "Błaszczyk" });
    const a = lauf(m, "leitung", { layout: "ansi" }, () => false);
    expect(a.fragen[0]).toContain("Formatprüfung (Windows-1252 (ANSI))");
    expect(a.fragen[0]).toContain("nicht in Windows-1252 darstellbar");
    expect(ausgaben).toHaveLength(0);

    lauf(m, "leitung", { layout: "breit" });
    const breit = ausgaben.find((x) => x.name.endsWith("_je-person.csv"));
    expect(typeof breit.inhalt).toBe("string");
    expect(breit.inhalt.startsWith("\uFEFFPersonalnummer;Nachname;Vorname;Monat;Jahr")).toBe(true);
    expect(breit.typ).toBe("text/csv;charset=utf-8");
  });

  it("Rechtecheck: ohne Recht auf die Abrechnungsdaten kein anderes Layout und keine Datei; der Standard bleibt wie bisher", () => {
    uhr("2026-12-20");
    const { m } = betrieb();
    for (const layout of ["ansi", "punkt", "breit"]) {
      const r = lauf(m, "mitarbeiter", { layout });
      expect(r.meldungen[0]).toMatch(/steht dir nicht zur Verfügung/);
      expect(r.fragen).toHaveLength(0);
    }
    expect(ausgaben).toHaveLength(0);
    lauf(m, "mitarbeiter", { layout: "standard" });
    lauf(m, "mitarbeiter");
    expect(ausgaben.filter((a) => a.name.endsWith(".csv"))).toHaveLength(2);
    for (const a of ausgaben.filter((x) => x.name.endsWith(".csv"))) expect(a.inhalt.startsWith("\uFEFFPersonalnummer;Nachname")).toBe(true);
    ausgaben.length = 0;
    lauf(m, "subplaner", { layout: "punkt" });
    expect(ausgaben.some((a) => a.name.endsWith("_dezimalpunkt.csv"))).toBe(true);
  });
});
