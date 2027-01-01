/* Dateiausgaben der Abrechnungsdaten: Zeilen je Person nur für Personen, die auch die Tabelle zeigt (kontoSichtbar). */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
const dateien = [];
const begleit = [];   // Begleitdateien zu ungeprüften Ist-Zeiten (14.12.2026 Nr. 6), getrennt von den drei Ausgaben
vi.mock("../src/lib/download.js", () => ({ lade: (name, inhalt) => { (name.endsWith("_ungeprueft.txt") ? begleit : dateien).push(inhalt); return true; } }));
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { aktionenAusgaben } from "../src/app/aktionen/ausgaben.js";
import { aktionenStammdaten } from "../src/app/aktionen/stammdaten.js";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Lohnausgabe } from "../src/ansichten/lohnausgabe.jsx";
import { betriebMitKonten, kontoSichtbar } from "../src/lib/fachlogik.js";
import { n2 } from "../src/lib/format.js";

let ym;
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
  ym = heuteBerlin().slice(0, 7);
});
afterAll(() => { vi.useRealTimers(); });
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `Name-${id}`, rolle, bereich: einheit,
  status: "aktiv", wochenstunden: 38.5, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  personalnummer: `PN-${id}`, stundenuebertrag: 7, zuschlaege: [], qualifikationen: [], ...extra });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{
  id: "m1", name: "Haus", einheitLabel: "Team", einheiten: [{ id: "e1" }, { id: "e2" }, { id: "pool", pool: true }],
  qualifikationen: [], dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
  zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] }, einstellungen: { bundesland: "NW" },
  zuschlaege: [{ id: "z1", name: "Nacht", art: "nacht", prozent: 25, aktiv: true }],
  personen: [person("s1", "subplaner", "e1"), person("a1", "mitarbeiter", "e1"), person("b1", "mitarbeiter", "e2"),
    person("sp1", "mitarbeiter", "pool", { springer: true }), person("l1", "leitung", "e2")],
  abweichungen: Object.fromEntries(["s1", "a1", "b1", "sp1"].map((p) => [`${p}|${ym}-03`, "N"])),
  erfassung: Object.fromEntries(["a1", "b1", "sp1"].map((p) => [`${p}|${ym}-03`, { start: "21:00", ende: "07:00", bestaetigt: true, grund: `Grund-${p}` }])),
  abwesenheiten: [], anfragen: [], nachrichten: [], einstempeln: {},
}] });

function ausgeben(rolle, id) {
  dateien.length = 0; begleit.length = 0;
  const m = bestandFuerRolle(bestand(), { rolle, person: id, betrieb: 0 }).mandanten[0];
  const sitz = { rolle: "kunde", mandant: m, person: m.personen.find((p) => p.id === id), zugangRolle: rolle };
  const k = { sitz, ref: { current: { mandanten: [m], session: { mandantId: "m1", personId: id } } }, melde: () => {}, setAusgabe: () => {}, ym };
  globalThis.window = { confirm: () => true };
  aktionenAusgaben(k).exportZuschlaege(ym);
  const s = aktionenStammdaten(k);
  s.exportDATEV(ym);
  s.exportLohnBlatt(ym);
  return { m, sitz, dateien: [...dateien], begleit: [...begleit] };
}

describe("Dateiausgaben im Sichtumfang der Tabelle", () => {
  it("Server: Personen außerhalb des Bereichs ohne Konto, Personalnummer und Erfassung", () => {
    const { m } = ausgeben("subplaner", "s1");
    for (const id of ["b1", "sp1", "l1"]) {
      const p = m.personen.find((x) => x.id === id);
      for (const f of ["personalnummer", "stundenuebertrag", "zuschlaege"]) expect(p).not.toHaveProperty(f);
    }
    expect(Object.keys(m.erfassung)).toEqual([`a1|${ym}-03`]);
  });

  it("Schichtverantwortung: nur eigene Person und eigener Bereich", () => {
    const { dateien: d, begleit: b } = ausgeben("subplaner", "s1");
    expect(d).toHaveLength(3);
    expect(b).toHaveLength(2);
    for (const inhalt of b) for (const fremd of ["Name-b1", "Name-sp1", "Name-l1", "Weitere"]) expect(inhalt).not.toContain(fremd);
    for (const inhalt of d.slice(0, 2)) {
      expect(inhalt).toContain("Name-a1");
      for (const fremd of ["Name-b1", "Name-sp1", "Name-l1"]) expect(inhalt).not.toContain(fremd);
    }
  });

  it("Reiter Lohnausgabe und Blatt: Summen wie die CSV-Datei", () => {
    for (const [rolle, id, personen] of [["subplaner", "s1", ["a1", "s1"]], ["leitung", "l1", ["a1", "b1", "sp1", "s1"]]]) {
      const { m, sitz, dateien: [, csv, blatt] } = ausgeben(rolle, id);
      const zeilen = csv.split("\r\n").slice(1).map((z) => z.split(";"));
      const summe = zeilen.reduce((a, z) => a + Number(z[5].replace(",", ".")), 0);
      const anzahl = new Set(zeilen.map((z) => z[0])).size;
      expect(anzahl).toBeGreaterThan(0);
      expect(blatt).toContain(`${zeilen.length} Lohnartensätze für ${anzahl} Personen.`);
      expect(blatt).toContain(n2(summe));
      const html = renderToStaticMarkup(createElement(Lohnausgabe, { sitz, ym, akt: {} }));
      expect(html).toContain(n2(summe));
      const fremde = m.personen.filter((p) => !personen.includes(p.id));
      for (const p of fremde) for (const text of [html, blatt]) expect(text).not.toContain(p.nachname);
      const ohne = { ...m, personen: m.personen.map((p) => ({ ...p, personalnummer: "" })) };
      const namen = renderToStaticMarkup(createElement(Lohnausgabe, { sitz: { ...sitz, mandant: ohne }, ym, akt: {} }));
      for (const p of m.personen) {
        if (kontoSichtbar(sitz, p)) expect(namen).toContain(p.nachname);
        else expect(namen).not.toContain(p.nachname);
      }
    }
  });

  it("Abgeschlossener Monat: Ist-Einträge und Freeze nur der sichtbaren Personen", () => {
    const sitz = { rolle: "kunde", zugangRolle: "subplaner", person: { id: "s1", rolle: "subplaner" }, mandant: {} };
    const maps = { "a1|2026-01": {}, "b1|2026-01": {}, "*|2026-01": {} };
    const m = { personen: [{ id: "a1" }, { id: "b1", sichtbereich: "fremd" }], erfassung: maps, einstempeln: maps, istEingefroren: maps };
    sitz.mandant = m;
    const mk = betriebMitKonten(sitz, m);
    for (const feld of ["erfassung", "einstempeln", "istEingefroren"]) expect(Object.keys(mk[feld]).sort()).not.toContain("b1|2026-01");
    expect(Object.keys(mk.istEingefroren)).toContain("*|2026-01");
  });

  /* K3 (Review K3-30): Kommt die Erfassung fremder Personen überhaupt im Browser an? Nein — der Server schneidet sie schon in der Sicht
     (sicht.mjs: schichtErfassung, einstempeln NUR_EIGENE, istEingefroren je Person und Tag). Die Rückfrage im Browser ist die zweite
     Schicht; der Test fährt den echten Sichtweg (bestandFuerRolle) und prüft beides. */
  it("Serverweg: Erfassung und Stempel fremder Personen kommen nicht an; die Rückfrage nennt sie auch nicht", () => {
    const b = bestand();
    const mm = b.mandanten[0];
    const PAUSE = { start: "22:00", ende: "06:00", pause: 480, bestaetigt: true };
    mm.erfassung = { ...mm.erfassung, [`b1|${ym}-03`]: PAUSE, [`sp1|${ym}-03`]: PAUSE, [`a1|${ym}-04`]: PAUSE };
    mm.abweichungen = { ...mm.abweichungen, [`b1|${ym}-04`]: "N", [`a1|${ym}-04`]: "N" };
    mm.einstempeln = { [`b1|${ym}-05`]: { start: "22:00" } };
    const m = bestandFuerRolle(b, { rolle: "subplaner", person: "s1", betrieb: 0 }).mandanten[0];
    for (const feld of ["erfassung", "einstempeln"]) for (const k of Object.keys(m[feld] || {})) expect(k.split("|")[0]).not.toMatch(/^(b1|sp1|l1)$/);
    const fragen = [];
    const sitz = { rolle: "kunde", mandant: m, person: m.personen.find((p) => p.id === "s1"), zugangRolle: "subplaner" };
    const k = { sitz, ref: { current: { mandanten: [m], session: { mandantId: "m1", personId: "s1" } } }, melde: () => {}, setAusgabe: () => {}, ym };
    globalThis.window = { confirm: (t) => { fragen.push(String(t)); return true; } };
    aktionenAusgaben(k).exportZuschlaege(ym);
    aktionenStammdaten(k).exportDATEV(ym);
    const text = fragen.join("\n");
    expect(text).not.toContain(`${ym}-03`);   // Tage der fremden Personen
    expect(text).not.toContain(`${ym}-05`);
    expect(text).toContain(`${ym}-04`);       // der sichtbaren Person a1: bleibt
  });

  /* Auflage A1 des Reviews: Der Freeze (istEingefroren) fremder Personen erreicht den Browser der Schichtverantwortung nicht — Tageseinträge
     und Monatseinträge je Person; das Verzeichnis des Betriebs und die eigenen und Bereichseinträge bleiben. Mutation: SCHICHT.istEingefroren
     auf VOLL macht diesen Test rot. */
  it("Serverweg: Freeze (istEingefroren) fremder Personen kommt nicht an, der eigene und der des Bereichs bleiben", () => {
    const b = bestand();
    const mm = b.mandanten[0];
    const tag = () => ({ d: "N", u: "e1" });
    const monat = (pn) => ({ s: 100, z: [0, 0, 0, 0], i: 1, nm: [pn, "Name", "V"], k: 1 });
    mm.istEingefroren = {};
    for (const p of ["s1", "a1", "b1", "sp1", "l1"]) {
      mm.istEingefroren[`${p}|${ym}-03`] = tag();
      mm.istEingefroren[`${p}|${ym}`] = monat(`PN-${p}`);
    }
    const m = bestandFuerRolle(b, { rolle: "subplaner", person: "s1", betrieb: 0 }).mandanten[0];
    const keys = Object.keys(m.istEingefroren || {});
    for (const k of keys) expect(k.split("|")[0], k).not.toMatch(/^(b1|sp1|l1)$/);
    expect(JSON.stringify(m.istEingefroren || {})).not.toMatch(/PN-(b1|sp1|l1)/);
    // Gegenprobe: eigene und Bereichseinträge sind da, sonst wäre der Test leer
    expect(keys).toContain(`s1|${ym}-03`);
    expect(keys).toContain(`a1|${ym}-03`);
  });

  it("Leitung: unverändert alle", () => {
    const { dateien: d } = ausgeben("leitung", "l1");
    for (const inhalt of d.slice(0, 2)) for (const n of ["Name-a1", "Name-b1", "Name-sp1"]) expect(inhalt).toContain(n);
  });
});
