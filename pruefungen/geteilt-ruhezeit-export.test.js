/* ==========================================================================
   Geteilter Dienst: Ruhezeit ab dem Ende des LETZTEN Abschnitts und beide Abschnitte in den Planausgaben (12.12.2026)

   § 5 Abs. 1 ArbZG: Die Ruhezeit beginnt am Ende der täglichen Arbeitszeit (delegierte Entscheidung 12.12.2026).
   Befundliste (engine/befunde.mjs) und Betriebsrats-Auswertung (ruhezeitUnter11) rechneten ab dem Ende des ersten
   Abschnitts. Der Beginn bleibt der erste Abschnitt. Abgeschlossene Monate bleiben, wie sie waren.
   Planausgaben: Dienstplan-CSV, Aushang, Kalenderdatei und Kalender-Abo nennen beide Abschnitte; ohne zweiten
   Abschnitt bleibt jede Ausgabe wie bisher, und die Kennung (UID) des ersten Termins ändert sich nie.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { betriebsratAuswertung } from "../server/lib/br-auswertung.mjs";
import { feedTermine } from "../server/lib/kalenderfeed.mjs";
import { terminFehler } from "../server/funktionen/kalender.mjs";
import { kalenderDatei } from "../src/lib/kalenderdatei.js";
import { aushangHtml } from "../src/lib/aushang.js";
import { demobestand, vollExport, personTag } from "../src/lib/fachlogik.js";

const G = { id: "GZ", name: "Geteilt", kurz: "GT", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "17:00", ende: "22:00" } };
const F = { id: "FZ", name: "Früh", kurz: "FZ", start: "06:00", ende: "12:00", pause: 0 };
const personen = [1, 2, 3, 4, 5, 6].map((i) => ({ id: `p${i}`, vorname: `V${i}`, nachname: `N${i}`, wochenstunden: 40, qualifikationen: [], bereich: "e1" }));

/** Jede Person: am Tag `d1` der Dienst `erst`, am Folgetag `zweit`. */
const betrieb = (erst, zweit, d1 = "2026-12-08", d2 = "2026-12-09", extra = {}) => ({
  personen, einheiten: [{ id: "e1", name: "E1" }], dienstarten: [erst, zweit], abwesenheiten: [], qualifikationen: [], anfragen: [],
  einstellungen: {}, erfassung: {}, abweichungen: Object.fromEntries(personen.flatMap((p) => [[`${p.id}|${d1}`, erst.id], [`${p.id}|${d2}`, zweit.id]])), ...extra,
});
const ruhe = (m, von = "2026-12-08", bis = "2026-12-09") => pruefen(m, von, bis).filter((b) => b.art === "ruhezeit");
const brRuhe = (m) => betriebsratAuswertung(m, "2026-12-12").zeilen.find((z) => z.monat === "2026-12" && z.einheitId === null).ruhezeitUnter11;

describe("Befundliste: Ruhezeit ab Ende des letzten Abschnitts", () => {
  it("22:00 → 06:00 sind 8 h: ein Befund je Person, Schwere wie bisher", () => {
    const b = ruhe(betrieb(G, F));
    expect(b).toHaveLength(6);
    expect(b[0]).toMatchObject({ schwere: "danger", datum: "2026-12-09" });
    expect(b[0].text).toMatch(/^8,0 h zwischen/);
  });
  it("zweiter Abschnitt über Mitternacht (bis 01:00): 5 h", () => {
    const b = ruhe(betrieb({ ...G, zweiterAbschnitt: { start: "20:00", ende: "01:00" } }, F));
    expect(b[0].text).toMatch(/^5,0 h/);
  });
  it("Gegenrichtung: vor einem geteilten Dienst zählt der Beginn des ersten Abschnitts", () => {
    const spaet = { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 0 };
    const b = ruhe(betrieb(spaet, G));
    expect(b).toHaveLength(6);
    expect(b[0].text).toMatch(/^8,0 h/);
  });
  it("ungültiger zweiter Abschnitt zählt nicht; ohne zweiten Abschnitt wie bisher", () => {
    expect(ruhe(betrieb({ ...G, zweiterAbschnitt: { start: "09:00", ende: "22:00" } }, F))).toEqual([]);
    expect(ruhe(betrieb({ ...G, zweiterAbschnitt: null }, F))).toEqual([]);
  });
});

describe("Betriebsrats-Auswertung: ruhezeitUnter11", () => {
  it("zählt je Person den Wechsel nach dem zweiten Abschnitt", () => {
    expect(brRuhe(betrieb(G, F))).toBe(6);
    expect(brRuhe(betrieb({ ...G, zweiterAbschnitt: null }, F))).toBe(0);
  });
});

describe("Planausgaben nennen beide Abschnitte", () => {
  const stempel = new Date("2026-12-12T09:00:00.000Z");
  const m = betrieb(G, F);
  const ics = (x) => kalenderDatei({ name: "B", ...x }, personen[0], ["2026-12-08", "2026-12-09"], { stempel });

  it("Kalenderdatei: zweiter Termin mit eigener UID, der erste bleibt", () => {
    const t = ics(m);
    expect(t.match(/UID:[^\r]*/g)).toEqual(["UID:p1-2026-12-08@centric", "UID:p1-2026-12-08-2@centric", "UID:p1-2026-12-09@centric"]);
    expect(t).toContain("DTSTART:20261208T050000Z\r\nDTEND:20261208T090000Z");
    expect(t).toContain("DTSTART:20261208T160000Z\r\nDTEND:20261208T210000Z");
    expect(ics(betrieb({ ...G, zweiterAbschnitt: null }, F)).match(/BEGIN:VEVENT/g)).toHaveLength(2);
  });
  it("Kalender-Abo: zweiter Termin, gültige Form, auch wenn er nach Mitternacht beginnt", () => {
    const feed = (da) => feedTermine(betrieb(da, F), "p1", "2026-12-08", 1);
    const t = feed(G);
    expect(t.map((x) => x.id)).toEqual(["d-p1-2026-12-08", "d-p1-2026-12-08-2", "d-p1-2026-12-09"]);
    expect(t[1]).toMatchObject({ datum: "2026-12-08", von: "17:00", endDatum: "2026-12-08", bisZeit: "22:00" });
    const nacht = feed({ ...G, start: "18:00", ende: "22:00", zweiterAbschnitt: { start: "01:00", ende: "03:00" } })[1];
    expect(nacht).toMatchObject({ datum: "2026-12-09", von: "01:00", endDatum: "2026-12-09", bisZeit: "03:00" });
    for (const x of [...t, nacht]) expect(terminFehler(x)).toBe(null);
    expect(feed({ ...G, zweiterAbschnitt: null }).map((x) => x.id)).toEqual(["d-p1-2026-12-08", "d-p1-2026-12-09"]);
  });
  it("Dienstplan-CSV und Aushang: beide Abschnitte, sonst keine neuen Spalten oder Zusätze", () => {
    const demo = structuredClone(demobestand().mandanten[0]);
    const einheit = demo.einheiten[0];
    const aus = (x) => aushangHtml({ m: x, e: einheit, ym2: "2026-12", einheitId: einheit.id, fg: { stand: "s", zeit: "z" } });
    const spalten = ["personId", "nachname", "vorname", "datum", "dienst", "kurz", "start", "ende", "stunden", "abwesenheit", "quelle"];
    expect(Object.keys(vollExport(demo).dienstplan[0])).toEqual(spalten);
    expect(aus(demo)).not.toContain(" · 17:00–22:00");
    const mit = { ...demo, dienstarten: demo.dienstarten.map((d) => ({ ...d, zweiterAbschnitt: { start: "17:00", ende: "22:00" } })) };
    expect(aus(mit)).toMatch(/\d\d:\d\d–\d\d:\d\d · 17:00–22:00<\/div>/);
    const zeilen = vollExport(mit).dienstplan;
    expect(Object.keys(zeilen[0])).toEqual([...spalten.slice(0, 8), "zweiterStart", "zweiterEnde", ...spalten.slice(8)]);
    expect(zeilen.find((z) => z.start)).toMatchObject({ zweiterStart: "17:00", zweiterEnde: "22:00" });
    expect(personTag(mit, mit.personen[0], "2026-12-08")).toBeTruthy();
  });
});
