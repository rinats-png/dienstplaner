// zeit-ok: misst nur die Laufzeit der Analyse (Obergrenze 3 s), kein Kalendertag und keine Tagesgrenze.
/* ==========================================================================
   IMP-7 — Historische Dienstpläne: Analyse wiederkehrender Muster (nur lesend, hinter CENTRIC_IMPORT_PLANMUSTER)

   Teil A (Bibliothek, server/lib/import/planmuster.mjs): Zykluslängen ohne feste Länge, Verschiebung gleicher Muster
   (Rundlauf gegen zyklusIndex aus IMP-6), Abweichungen, Lücken sind nie „frei“, Zukunft/heute wird nicht ausgewertet,
   fehlerhafte Zeilen, Grenzen, keine Personendaten im Ergebnis, Eingaben unverändert.
   Teil B (echter Endpunkt server/funktionen/import.mjs): Schalter aus/an, Analyse und Vorschau mit Zeitraum, Übernahme
   422 NUR_ANALYSE, Bestand byte-gleich, Rollen, Mandantentrennung, Protokoll ohne Personendaten.
   Nur synthetische Daten („Testperson“, example.invalid). Aufruf:
     npx vitest run pruefungen/import-planmuster-imp7.test.js --maxWorkers=2
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mappe } from "./import-parser-hilfen.mjs";
import { planhistorieAnalysieren, planhistorieAusStruktur, musterErkennen, MUSTER_GRENZEN, HINWEIS_PLANMUSTER } from "../server/lib/import/planmuster.mjs";
import { zyklusIndex } from "../server/lib/import/schichtmodelle.mjs";
import { personAbgleichen, analysieren as personenAnalysieren } from "../server/lib/import/personen.mjs";
import { blaetterErkennen } from "../server/lib/import/schichtvorschau.mjs";
import { altplanStrukturAusTabelle, mappingSammlungErstellen, mappingBestaetigen } from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";

const HEUTE = "2026-12-11";
const T0 = Date.UTC(2026, 0, 5);                                   // Montag
const iso = (i) => new Date(T0 + i * 86400000).toISOString().slice(0, 10);
const dienstart = (id, kurz, start, ende) => ({ id, kurz, name: `Dienst ${kurz}`, start, ende, pause: 30 });
const DA = [dienstart("F", "F", "06:00", "14:00"), dienstart("S", "S", "14:00", "22:00"), dienstart("N", "N", "22:00", "06:00")];
const person = (id, pnr) => ({ id, vorname: "Testperson", nachname: `Nr${id}`, personalnummer: pnr, rolle: "mitarbeiter" });
const MANDANT = { dienstarten: DA, personen: [person("p1", "PN-001"), person("p2", "PN-002")] };
const KOPF = ["Personalnummer", "Datum", "Dienst"];

/** Zeilen einer Person: `muster` (Kürzel je Zyklustag) wiederholt ab Tag `ab` für `tage` Tage, Versatz `versatz`. */
const zeilenVon = (pnr, muster, { ab = 0, tage = 56, versatz = 0, ohne = [], ersetze = {} } = {}) => {
  const aus = [];
  for (let i = ab; i < ab + tage; i++) {
    if (ohne.includes(i)) continue;
    aus.push([pnr, iso(i), ersetze[i] ?? muster[(i - ab + versatz) % muster.length]]);
  }
  return aus;
};
const analyse = (zeilen, mehr = {}) => planhistorieAnalysieren({ zeilen: [KOPF, ...zeilen], mandant: MANDANT, heute: HEUTE, ...mehr });
const WOCHE = ["F", "F", "F", "F", "F", "-", "-"];

describe("IMP-7 A: Mustererkennung (Bibliothek)", () => {
  it("Wochenmuster: Länge 7, exakt, keine Abweichung, kleinste Periode", () => {
    const r = analyse(zeilenVon("PN-001", WOCHE));
    expect(r.ok).toBe(true);
    const p = r.ergebnis.personen[0];
    expect(p).toMatchObject({ ergebnis: "muster", laenge: 7, exakt: true, abweichungen: 0, uebereinstimmung: 1, luecken: 0, imBetrieb: true, personId: "p1" });
    expect(r.ergebnis.gruppen[0]).toMatchObject({ laenge: 7, kuerzel: WOCHE, modellFaehig: true, personen: 1, exakt: 1 });
  });

  it("keine feste Zykluslänge: 1, 4, 6, 10, 14 und 84 Tage werden erkannt (85 liegt über dem Ressourcenlimit)", () => {
    const zyklen = {
      1: ["F"], 4: ["F", "S", "N", "-"], 6: ["F", "F", "S", "S", "-", "-"], 10: ["F", "F", "F", "-", "S", "S", "S", "-", "N", "-"],
      14: ["F", "F", "F", "F", "-", "-", "-", "S", "S", "S", "S", "-", "-", "-"],
    };
    for (const [l, m] of Object.entries(zyklen)) {
      const p = analyse(zeilenVon("PN-001", m, { tage: 6 * m.length + 3 })).ergebnis.personen[0];
      expect(p, `Länge ${l}`).toMatchObject({ ergebnis: "muster", laenge: Number(l), exakt: true });
    }
    const lang = [...Array(84)].map((_, i) => (i % 3 === 0 ? "F" : i % 5 === 0 ? "S" : i === 40 ? "N" : "-"));
    expect(analyse(zeilenVon("PN-001", lang, { tage: 2 * 84 + 5 })).ergebnis.personen[0]).toMatchObject({ ergebnis: "muster", laenge: 84, exakt: true });
    const zu = [...Array(85)].map((_, i) => (i % 3 === 0 ? "F" : i === 40 ? "N" : "-"));
    expect(analyse(zeilenVon("PN-001", zu, { tage: 4 * 85 })).ergebnis.personen[0].ergebnis).toBe("kein-muster");
  });

  it("gleiches Muster, gegeneinander verschoben: eine Gruppe; Rundlauf (Beginn + Versatz) ergibt in jedem Fall den Dienst der Datei", () => {
    const zeilen = [...zeilenVon("PN-001", WOCHE), ...zeilenVon("PN-002", WOCHE, { versatz: 3 }), ...zeilenVon("PN-003", WOCHE, { ab: 10, versatz: 6, tage: 40 })];
    const r = analyse(zeilen);
    expect(r.ergebnis.gruppen).toHaveLength(1);
    expect(r.ergebnis.gruppen[0]).toMatchObject({ personen: 3, laenge: 7 });
    const kand = r.ergebnis.gruppen[0].kuerzel;
    const nachDatei = new Map(zeilen.map(([pnr, d, dienst]) => [`${pnr}|${d}`, dienst]));
    const pnrVon = { 1: "PN-001", 2: "PN-002", 3: "PN-003" };
    for (const p of r.ergebnis.personen) {
      expect(p.exakt).toBe(true);
      for (let i = 0; i < 56; i++) {
        const d = iso(i), erwartet = nachDatei.get(`${pnrVon[p.nr]}|${d}`);
        if (erwartet === undefined) continue;
        expect(kand[zyklusIndex(p.laenge, p.beginn, p.versatz, d)], `Person ${p.nr} ${d}`).toBe(erwartet);
      }
    }
  });

  it("unterschiedliche Muster ergeben getrennte Gruppen (Reihenfolge des ersten Auftretens)", () => {
    const r = analyse([...zeilenVon("PN-001", WOCHE), ...zeilenVon("PN-002", ["F", "S", "N", "-"])]);
    expect(r.ergebnis.gruppen.map((g) => g.laenge)).toEqual([7, 4]);
    expect(r.ergebnis.personen.map((p) => p.gruppe)).toEqual([1, 2]);
  });

  it("Abweichungen: ein Ausreißer wird mit Datum genannt, das Muster bleibt Vorschlag mit Übereinstimmung < 1", () => {
    const r = analyse(zeilenVon("PN-001", WOCHE, { tage: 70, ersetze: { 12: "S" } }));
    const p = r.ergebnis.personen[0];
    expect(p).toMatchObject({ ergebnis: "muster", laenge: 7, exakt: false, abweichungen: 1, abweichungstage: [iso(12)] });
    expect(p.uebereinstimmung).toBeGreaterThanOrEqual(0.9);
    expect(r.ergebnis.gruppen[0]).toMatchObject({ exakt: 0, mitAbweichungen: 1 });
  });

  it("Zufallsfolge ohne Wiederkehr: kein Muster; zu kurze Folge: zu wenig Daten (nie ein geratenes Muster)", () => {
    let x = 12345;
    const zufall = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
    const rnd = [...Array(200)].map((_, i) => [("PN-001"), iso(i), zufall() < 0.5 ? "F" : zufall() < 0.5 ? "S" : "-"]);
    expect(analyse(rnd).ergebnis.personen[0].ergebnis).toBe("kein-muster");
    const kurz = analyse([["PN-001", iso(0), "F"]]).ergebnis.personen[0];
    expect(kurz.ergebnis).toBe("zu-wenig-daten");
    expect(kurz).not.toHaveProperty("laenge");
    expect(analyse(zeilenVon("PN-001", WOCHE, { tage: 7 })).ergebnis.personen[0]).toMatchObject({ ergebnis: "kein-muster", geprueftBis: 3 });
  });

  it("fehlende Tage sind unbekannt, nie frei: Lücken werden gezählt; ein Muster ohne die freien Tage ist nur „F“ und trägt die Lücken", () => {
    const nurArbeitstage = zeilenVon("PN-001", WOCHE).filter(([, , d]) => d !== "-");
    const p = analyse(nurArbeitstage).ergebnis.personen[0];
    expect(p.luecken).toBeGreaterThan(10);
    expect(p).toMatchObject({ ergebnis: "muster", laenge: 1 });
    /* Lücken mitten im Wochenmuster ändern das Ergebnis nicht. */
    const mitLuecken = analyse(zeilenVon("PN-001", WOCHE, { ohne: [3, 9, 17, 30] })).ergebnis.personen[0];
    expect(mitLuecken).toMatchObject({ ergebnis: "muster", laenge: 7, exakt: true, luecken: 4 });
  });

  it("leerer Dienst ist eine Lücke (Fehlerzeile), nie „frei“; unbekannte Kürzel nur als ?n, nicht modellfähig; mehrdeutig gezählt", () => {
    const zeilen = zeilenVon("PN-001", WOCHE).map((z, i) => (i === 2 ? [z[0], z[1], ""] : i === 8 ? [z[0], z[1], "XYZ-Geheim"] : z));
    const r = analyse(zeilen);
    expect(r.ergebnis.zaehler).toMatchObject({ fehlerhaft: 1, dienstUnbekannt: 1 });
    expect(JSON.stringify(r.ergebnis)).not.toContain("XYZ-Geheim");
    const alle = analyse(zeilenVon("PN-001", ["F", "XYZ", "-"], { tage: 30 }));
    expect(alle.ergebnis.gruppen[0]).toMatchObject({ modellFaehig: false, kuerzel: ["F", "?1", "-"] });
    const mehr = planhistorieAnalysieren({ zeilen: [KOPF, ["PN-001", iso(0), "A"]], heute: HEUTE,
      mandant: { dienstarten: [dienstart("a1", "A", "06:00", "14:00"), dienstart("a2", "A", "07:00", "15:00")], personen: [] } });
    expect(mehr.ergebnis.zaehler.dienstMehrdeutig).toBe(1);
  });

  it("heute und die Zukunft gehören der Planung: nicht ausgewertet, nur gezählt; Zeitraum wählbar", () => {
    const vor = zeilenVon("PN-001", WOCHE, { tage: 35 });
    const plan = [["PN-001", HEUTE, "F"], ["PN-001", "2027-01-04", "S"], ["PN-001", "2027-01-05", "N"]];
    const r = analyse([...vor, ...plan]);
    expect(r.ergebnis.zaehler).toMatchObject({ zukunft: 3, tageAusgewertet: 35 });
    expect(r.ergebnis.daten.letztes).toBe(iso(34));
    const z = analyse(vor, { von: iso(7), bis: iso(27) });
    expect(z.ergebnis.zaehler).toMatchObject({ ausserhalbZeitraum: 14, tageAusgewertet: 21 });
    expect(z.ergebnis.personen[0]).toMatchObject({ von: iso(7), bis: iso(27), laenge: 7 });
    expect(analyse(vor, { von: "2026-02-30", bis: HEUTE })).toMatchObject({ ok: false, code: "ZEITRAUM_UNGUELTIG" });
    expect(analyse(vor, { von: iso(9), bis: iso(1) })).toMatchObject({ ok: false, code: "ZEITRAUM_UNGUELTIG" });
    expect(analyse(vor, { von: iso(1) })).toMatchObject({ ok: false, code: "ZEITRAUM_UNGUELTIG" });
  });

  it("ungültiges Datum, fehlende Personalnummer, zu lange Zellen: fehlerhaft, nie ersetzt; doppelt gleich: gezählt; widersprüchlich: unbekannt", () => {
    const zeilen = [["PN-001", "31.02.2026", "F"], ["", iso(1), "F"], ["PN-001", iso(2), "F".repeat(21)], ["PN-001", iso(3), "F"], ["PN-001", iso(3), "F"],
      ["PN-001", iso(4), "F"], ["PN-001", iso(4), "S"], ["PN-001", "", "F"]];
    const r = analyse(zeilen);
    expect(r.ergebnis.zaehler).toMatchObject({ zeilen: 8, fehlerhaft: 4, doppelt: 1, widerspruch: 1, tageAusgewertet: 1 });
    expect(r.ergebnis.personen[0].tage).toBe(1);
  });

  it("Personen nur über die Personalnummer im eigenen Betrieb; unbekannte Personen werden ausgewertet, aber gekennzeichnet", () => {
    const r = analyse([...zeilenVon("PN-001", WOCHE), ...zeilenVon("pn-002", WOCHE), ...zeilenVon("PN-999", WOCHE)]);
    expect(r.ergebnis.personen.map((p) => [p.personId, p.imBetrieb])).toEqual([["p1", true], ["p2", true], [null, false]]);
    const doppelt = planhistorieAnalysieren({ zeilen: [KOPF, ...zeilenVon("PN-001", WOCHE)], heute: HEUTE,
      mandant: { dienstarten: DA, personen: [person("a", "PN-001"), person("b", "PN-001")] } });
    expect(doppelt.ergebnis.zaehler.personenMehrdeutig).toBe(1);
    expect(doppelt.ergebnis.personen[0].personId).toBeNull();
  });

  it("Ergebnis ohne Personendaten: weder Namen noch Personalnummern noch Dienstnamen; Eingaben bleiben unverändert", () => {
    const zeilen = [KOPF, ...zeilenVon("PN-001", WOCHE), ...zeilenVon("PN-777", WOCHE)];
    const mandant = JSON.parse(JSON.stringify(MANDANT));
    const vorher = JSON.stringify([zeilen, mandant]);
    const r = planhistorieAnalysieren({ zeilen, mandant, heute: HEUTE });
    const s = JSON.stringify(r);
    for (const g of ["PN-001", "PN-777", "Testperson", "Nr1", "Dienst F"]) expect(s, g).not.toContain(g);
    expect(JSON.stringify([zeilen, mandant])).toBe(vorher);
    expect(HINWEIS_PLANMUSTER).toMatch(/nicht als frei/);
  });

  it("Pflichtspalte fehlt, falsche Zuordnung, zu viele Zeilen", () => {
    expect(planhistorieAnalysieren({ zeilen: [["Personalnummer", "Datum"], ["PN-001", iso(0)]], mandant: MANDANT, heute: HEUTE }))
      .toMatchObject({ ok: true, fehlendePflicht: ["dienst"], ergebnis: null });
    expect(planhistorieAnalysieren({ zeilen: [KOPF], zuordnung: { personalnummer: 9 }, mandant: MANDANT, heute: HEUTE })).toMatchObject({ ok: false, code: "ZUORDNUNG_UNGUELTIG" });
    const viele = [KOPF, ...Array.from({ length: MUSTER_GRENZEN.zeilenMax + 1 }, () => ["PN-001", iso(0), "F"])];
    expect(planhistorieAnalysieren({ zeilen: viele, mandant: MANDANT, heute: HEUTE })).toMatchObject({ ok: false, code: "ZU_VIELE_ZEILEN" });
  });

  it("Spaltenzuordnung von Hand und andere Überschriften (Tag, Schicht)", () => {
    const r = planhistorieAnalysieren({ zeilen: [["Schicht", "Mitarbeiternummer", "Tag"], ...zeilenVon("PN-001", WOCHE).map(([a, b, c]) => [c, a, b])], mandant: MANDANT, heute: HEUTE });
    expect(r.zuordnung).toEqual({ dienst: 0, personalnummer: 1, datum: 2 });
    expect(r.ergebnis.personen[0]).toMatchObject({ ergebnis: "muster", laenge: 7 });
  });

  it("Last: 20.000 Tage einer Person (Länge 84 gesucht) in unter 3 s; 20.000 Personen mit je einer Zeile", () => {
    const m84 = [...Array(84)].map((_, i) => (i % 7 < 5 ? "F" : "-"));
    const t0 = Date.now();
    const groß = analyse(zeilenVon("PN-001", ["F", "S", "N", "-", "-", "F", "F", "-", "S", "S", "-", "N", "N", "-", "-", ...m84.slice(0, 69)], { tage: 20000 }));
    expect(groß.ok).toBe(true);
    expect(Date.now() - t0).toBeLessThan(3000);
    const t1 = Date.now();
    const viele = analyse(Array.from({ length: 20000 }, (_, i) => [`PN-${i}`, iso(i % 50), "F"]));
    expect(viele.ergebnis.personenGesamt).toBe(20000);
    expect(viele.ergebnis.personen).toHaveLength(MUSTER_GRENZEN.personenAnzeige);
    expect(Date.now() - t1).toBeLessThan(3000);
  });

  it("musterErkennen direkt: Tage mit Lücken, Token ohne Beobachtung; kleinste Periode (nie ein Vielfaches)", () => {
    const tage = Int32Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    const werte = Int32Array.from(tage, () => 1);
    expect(musterErkennen(tage, werte, 2)).toMatchObject({ ergebnis: "muster", laenge: 1, exakt: true, muster: [1] });
    const w2 = Int32Array.from(tage, (t) => (t % 2 === 0 ? 0 : 1));
    expect(musterErkennen(tage, w2, 2)).toMatchObject({ laenge: 2, muster: [0, 1] });
    expect(musterErkennen(Int32Array.from([0]), Int32Array.from([0]), 1).ergebnis).toBe("zu-wenig-daten");
  });
});

/* ------------------------------ Teil B: Endpunkt ------------------------------ */
const WIRT = "127.0.0.1:3000";
let wurzel, laden, imp, B, V, sitzungAnlegen, raumNr = 0, nr = 0;
const kopf = (token, extra = {}) => {
  nr += 1;
  return { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.63.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra };
};
async function hochladen(token, datei, art = "planhistorie") {
  const a = await imp(new Request(`http://${WIRT}/api/import/upload?art=${art}`, { method: "POST",
    headers: kopf(token, { "content-type": "application/octet-stream", "x-dateiname": encodeURIComponent("historie.xlsx") }), body: datei }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
async function schritt(token, weg, rumpf) {
  const a = await imp(new Request(`http://${WIRT}/api/import/${weg}`, { method: "POST",
    headers: kopf(token, { "content-type": "application/json" }), body: JSON.stringify(rumpf) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const bPerson = (id, rolle, einheit, mehr = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  email: "", funktion: "Fachkraft", eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...mehr });
const bBetrieb = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv",
  einheiten: [{ id: `${id}-e1`, name: "Wohnbereich 1", versatz: 0 }], standorte: [], zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  dienstarten: DA.map((d) => ({ ...d })), qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] });
async function neuerRaum() {
  const raum = `imp7-${++raumNr}`;
  const m1 = bBetrieb("m1", [bPerson("l1", "leitung", "ALLE"), bPerson("p1", "planer", "ALLE"), bPerson("s1", "subplaner", "m1-e1"),
    bPerson("a1", "mitarbeiter", "m1-e1"), bPerson("br1", "betriebsrat", "ALLE"),
    bPerson("x1", "mitarbeiter", "m1-e1", { vorname: "Testperson", nachname: "Eins", personalnummer: "PN-1001-Q", email: "eins@example.invalid" })]);
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m1] }, { durch: "Prüfung" });
  const t = {};
  const anlegen = async (k, rolle, p, einheit = null) => {
    t[k] = (await sitzungAnlegen({ bestand: raum, name: `Test ${k}`, rolle, person: p, betrieb: 0, mandantId: "m1", einheit }, 2 * 3600 * 1000)).token;
  };
  await anlegen("LT", "leitung", "l1"); await anlegen("PL", "planer", "p1"); await anlegen("SV", "subplaner", "s1", "m1-e1");
  await anlegen("MA", "mitarbeiter", "a1"); await anlegen("BR", "betriebsrat", "br1");
  return { raum, t };
}
const roh = async (raum) => { const r = await B.bestandLesen(laden(), raum); return { stand: r.stand, json: JSON.stringify(r.bestand) }; };
/* Der Server rechnet mit dem echten Berliner Tag (heuteBerlin); die Zeile „heute“ der Endpunkt-Probe muss ihn treffen. */
const HEUTE_ECHT = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
const DATEI = () => mappe({ Historie: [KOPF, ...zeilenVon("PN-1001-Q", WOCHE, { tage: 70 }), ...zeilenVon("PN-FREMD", ["F", "S", "N", "-"], { tage: 40 }),
  ["PN-1001-Q", HEUTE_ECHT(), "F"], ["PN-1001-Q", "2027-02-01", "S"]] });
const GEHEIM = ["PN-1001-Q", "PN-FREMD", "Testperson", "example.invalid", "historie.xlsx"];
const ohneGeheimes = (x, wo) => { const s = JSON.stringify(x); for (const g of GEHEIM) expect(s, `${wo}: ${g}`).not.toContain(g); };

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-imp7-"));
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  process.env.CENTRIC_IMPORT_PLANMUSTER = "true";
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  imp = (await import("../server/funktionen/import.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/import/vorgaenge.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => { delete process.env.CENTRIC_IMPORT_AKTIV; delete process.env.CENTRIC_IMPORT_PLANMUSTER; if (wurzel) await rm(wurzel, { recursive: true, force: true }); });
afterEach(() => { process.env.CENTRIC_IMPORT_AKTIV = "true"; process.env.CENTRIC_IMPORT_PLANMUSTER = "true"; V._zuruecksetzen(); });

describe("IMP-7 B: Endpunkt (Schalter, Analyse, Vorschau mit Zeitraum, keine Übernahme)", () => {
  it("GET /api/bestand bietet die Auswertung nur Leitung und Planung und nur bei beiden Schaltern an", async () => {
    const { t } = await neuerRaum();
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const angebot = async (token) => {
      const a = await daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(token) }), {});
      expect(a.status).toBe(200);
      return (await a.json()).planmusterImport === true;
    };
    for (const [rolle, soll] of [["LT", true], ["PL", true], ["SV", false], ["MA", false], ["BR", false]]) expect(await angebot(t[rolle]), rolle).toBe(soll);
    delete process.env.CENTRIC_IMPORT_PLANMUSTER;
    expect(await angebot(t.LT)).toBe(false);
    process.env.CENTRIC_IMPORT_PLANMUSTER = "true"; delete process.env.CENTRIC_IMPORT_AKTIV;
    expect(await angebot(t.LT)).toBe(false);
  });

  it("Schalter aus (Vorgabe): die Art gibt es nicht (400), auch bei eingeschaltetem Import; nur genau „true“ schaltet ein", async () => {
    const { raum, t } = await neuerRaum();
    const vorher = await roh(raum);
    for (const wert of [undefined, "", "TRUE", "1", "yes", "true "]) {
      if (wert === undefined) delete process.env.CENTRIC_IMPORT_PLANMUSTER; else process.env.CENTRIC_IMPORT_PLANMUSTER = wert;
      const up = await hochladen(t.LT, DATEI());
      expect(up, String(wert)).toMatchObject({ status: 400, code: "ART_UNBEKANNT" });
    }
    /* Die übrigen Arten laufen unverändert. */
    delete process.env.CENTRIC_IMPORT_PLANMUSTER;
    expect((await hochladen(t.LT, mappe({ B1: [["Nachname", "Einheit"], ["Nr", "Wohnbereich 1"]] }), "personal")).status).toBe(201);
    expect(await roh(raum)).toEqual(vorher);
  });

  it("Upload → Analyse → Vorschau (mit und ohne Zeitraum): nur Analyse, keine Daten im Echo, Zukunft nicht ausgewertet, Bestand byte-gleich", async () => {
    const { raum, t } = await neuerRaum();
    const vorher = await roh(raum);
    const up = await hochladen(t.LT, DATEI());
    expect(up.status).toBe(201);
    expect(up.art).toBe("planhistorie");
    const an = await schritt(t.LT, "analyse", { vorgang: up.vorgang });
    expect(an).toMatchObject({ status: 200, art: "planhistorie", unterstuetzt: true, nurAnalyse: true });
    expect(an.hinweis).toBe(HINWEIS_PLANMUSTER);
    expect(an.zaehler).toMatchObject({ personen: 2, mitMuster: 2, gruppen: 2, zukunft: 2 });
    const eigene = an.personen.find((p) => p.personId === null);      // PN-FREMD ist im Betrieb nicht vorhanden
    expect(eigene).toMatchObject({ imBetrieb: false, laenge: 4, exakt: true });
    expect(an.personen.find((p) => p.personId === "x1")).toMatchObject({ imBetrieb: true, laenge: 7, exakt: true });
    ohneGeheimes(an, "Analyse");
    const vs = await schritt(t.LT, "vorschau", { vorgang: up.vorgang });
    expect(vs).toMatchObject({ status: 200, nurAnalyse: true, bereit: false, zeitraum: null });
    expect(vs).not.toHaveProperty("bestaetigung");
    const vz = await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: iso(7), bis: iso(27) });
    expect(vz).toMatchObject({ status: 200, bereit: false, zeitraum: { von: iso(7), bis: iso(27) } });
    expect(vz.zaehler.ausserhalbZeitraum).toBeGreaterThan(0);
    ohneGeheimes(vz, "Vorschau");
    expect((await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: "2026-13-01", bis: "2026-12-01" })).code).toBe("ZEITRAUM_UNGUELTIG");
    expect((await schritt(t.LT, "vorschau", { vorgang: up.vorgang, von: iso(7) })).code).toBe("ZEITRAUM_UNGUELTIG");
    /* Übernahme gibt es nicht, auch nicht mit einer erfundenen Bestätigung. */
    for (const rumpf of [{ vorgang: up.vorgang }, { vorgang: up.vorgang, bestaetigung: "x".repeat(64) }])
      expect(await schritt(t.LT, "uebernahme", rumpf)).toMatchObject({ status: 422, code: "NUR_ANALYSE" });
    expect(await roh(raum)).toEqual(vorher);
    expect((await schritt(t.LT, "verwerfen", { vorgang: up.vorgang })).status).toBe(200);
  });

  it("Planung darf, Subplaner, Beschäftigte und Betriebsrat nicht (403); fremder Raum und andere Person: 404", async () => {
    const a = await neuerRaum(), b = await neuerRaum();
    const up = await hochladen(a.t.LT, DATEI());
    await schritt(a.t.LT, "analyse", { vorgang: up.vorgang });
    expect((await hochladen(a.t.PL, DATEI())).status).toBe(201);
    for (const k of ["SV", "MA", "BR"]) expect((await hochladen(a.t[k], DATEI())).status, k).toBe(403);
    for (const [token, wo] of [[a.t.PL, "andere Person"], [b.t.LT, "anderer Raum"]])
      for (const weg of ["analyse", "vorschau", "uebernahme"]) expect((await schritt(token, weg, { vorgang: up.vorgang })).status, `${wo} ${weg}`).toBe(404);
  });

  it("Mandantentrennung: Personen eines anderen Betriebs werden nie zugeordnet (personId nur aus dem eigenen Betrieb)", async () => {
    const a = await neuerRaum(), b = await neuerRaum();
    const datei = mappe({ H: [KOPF, ...zeilenVon("PN-1001-Q", WOCHE)] });
    const upA = await hochladen(a.t.LT, datei), upB = await hochladen(b.t.LT, datei);
    const anA = await schritt(a.t.LT, "analyse", { vorgang: upA.vorgang }), anB = await schritt(b.t.LT, "analyse", { vorgang: upB.vorgang });
    expect(anA.personen[0].personId).toBe("x1");
    expect(anB.personen[0].personId).toBe("x1");        // gleiche Kennung, aber je im eigenen Betrieb gelesen
    const fremd = mappe({ H: [KOPF, ...zeilenVon("PN-9999-X", WOCHE)] });
    const upC = await hochladen(a.t.LT, fremd);
    expect((await schritt(a.t.LT, "analyse", { vorgang: upC.vorgang })).personen[0]).toMatchObject({ personId: null, imBetrieb: false });
  });

  it("Pflichtspalte fehlt: Analyse nennt sie (200), Vorschau 422; falsche Spaltenzuordnung 422; offene Vorgänge sterben mit dem Schalter (404)", async () => {
    const { t } = await neuerRaum();
    const up = await hochladen(t.LT, mappe({ H: [["Personalnummer", "Datum"], ["PN-1001-Q", iso(0)]] }));
    const an = await schritt(t.LT, "analyse", { vorgang: up.vorgang });
    expect(an).toMatchObject({ status: 200, fehlendePflicht: ["dienst"] });
    expect((await schritt(t.LT, "vorschau", { vorgang: up.vorgang })).code).toBe("PFLICHTSPALTE_FEHLT");
    expect((await schritt(t.LT, "analyse", { vorgang: up.vorgang, zuordnung: { dienst: 99 } })).code).toBe("ZUORDNUNG_UNGUELTIG");
    const gut = await hochladen(t.LT, DATEI());
    await schritt(t.LT, "analyse", { vorgang: gut.vorgang });
    delete process.env.CENTRIC_IMPORT_PLANMUSTER;
    for (const weg of ["analyse", "vorschau", "uebernahme"]) expect((await schritt(t.LT, weg, { vorgang: gut.vorgang })).status, weg).toBe(404);
    process.env.CENTRIC_IMPORT_AKTIV = "x";
    expect((await schritt(t.LT, "analyse", { vorgang: gut.vorgang })).status).toBe(404);
  });

  it("Protokoll ohne Personendaten: nur Zahlen und Codes", async () => {
    const { t } = await neuerRaum();
    const up = await hochladen(t.LT, DATEI());
    await schritt(t.LT, "analyse", { vorgang: up.vorgang });
    const { getStore } = await import("../server/lib/ablage.mjs");
    const spur = getStore({ name: "centric-spur" });
    const { blobs } = await spur.list();
    const zeilen = [];
    for (const k of blobs) { const j = await spur.get(k.key, { type: "json" }).catch(() => null); if (j && j.art) zeilen.push(j); }
    const eigene = zeilen.filter((z) => JSON.stringify(z).includes("Planhistorie"));
    expect(eigene.length).toBeGreaterThan(0);
    ohneGeheimes(zeilen, "Protokoll");
    expect(JSON.stringify(eigene)).toMatch(/2 Personen/);
  });
});

describe("ALT-04: Personenabgleich (OCR/Konflikt/Doppelname), Zellzustände & Scoped Mappings", () => {
  it("personAbgleichen & personenAnalysieren: Personalnummer zuerst, OCR O/0 & I/1, Nummernkonflikt, Doppelname (nie automatisch angelegt/zugeordnet)", () => {
    const bestandP = [
      { id: "p1", vorname: "Anna", nachname: "Alt", personalnummer: "PN-001" },
      { id: "p2", vorname: "Anna", nachname: "Alt", personalnummer: "PN-102" },
      { id: "p3", vorname: "Bernd", nachname: "Blau", personalnummer: "PN-100" },
    ];
    expect(personAbgleichen({ personalnummer: "PN-001", nachname: "Falsch", vorname: "Name" }, bestandP)).toEqual({ art: "personalnummer", personId: "p1", sicher: true });
    expect(personAbgleichen({ personalnummer: "PN-O01", nachname: "Anna", vorname: "Alt" }, bestandP)).toMatchObject({ art: "personalnummer-ocr", sicher: false, personIds: ["p1"] });
    expect(personAbgleichen({ personalnummer: "PN-I00" }, bestandP)).toMatchObject({ art: "personalnummer-ocr", sicher: false, personIds: ["p3"] });
    expect(personAbgleichen({ personalnummer: "PN-999", vorname: "Bernd", nachname: "Blau" }, bestandP)).toMatchObject({ art: "personalnummer-konflikt", sicher: false, personIds: ["p3"] });
    expect(personAbgleichen({ vorname: "Anna", nachname: "Alt" }, bestandP)).toMatchObject({ art: "name-mehrdeutig", sicher: false, personIds: ["p1", "p2"] });

    const ana = personenAnalysieren({
      mandant: { einheiten: [{ id: "e1", name: "Station" }], personen: bestandP },
      heute: HEUTE,
      zeilen: [
        ["Nachname", "Vorname", "Personalnummer", "Einheit"],
        ["Neu", "Nina", "PN-O01", "Station"],
        ["Blau", "Bernd", "PN-999", "Station"],
        ["Alt", "Anna", "", "Station"],
      ],
    });
    expect(ana.datensaetze[0]).toMatchObject({ dublette: { art: "personalnummer-ocr", personIds: ["p1"] }, erlaubt: ["ueberspringen", "klaeren"], vorgabe: "klaeren" });
    expect(ana.datensaetze[1]).toMatchObject({ dublette: { art: "name", personId: "p3" }, nummerKonflikt: true, vorgabe: "klaeren" });
    expect(ana.datensaetze[2]).toMatchObject({ dublette: { art: "name-mehrdeutig", personIds: ["p1", "p2"] }, erlaubt: ["ueberspringen", "klaeren"], vorgabe: "klaeren" });
  });

  it("planhistorieAnalysieren trennt leer / nicht_sichtbar / nicht_lesbar / abwesenheit, markiert OCR-Verdacht und nutzt nur Scoped Mappings", () => {
    const mapRes = mappingBestaetigen(mappingSammlungErstellen(), {
      mandantId: "m1", standortId: "s1", vorlageId: "v1",
      typ: "kuerzel", rohCode: "XF", ziel: { rolle: "dienstfrei" },
      legendeHash: "c".repeat(64), bestaetigtVon: "l1", zeitpunkt: "2026-11-01T08:00:00Z",
    });
    const mandant = { id: "m1", dienstarten: DA, personen: [person("p1", "PN-001")] };
    const zeilen = [
      KOPF,
      ["PN-O01", iso(0), "F"],
      ["PN-001", iso(1), ""],
      ["PN-001", iso(2), "###"],
      ["PN-001", iso(3), "#REF!"],
      ["PN-001", iso(4), "krank (DiagnoseX)"],
      ["PN-001", iso(5), "XF"],
      ["PN-001", iso(6), "XF"],
    ];
    const r = planhistorieAnalysieren({ zeilen, mandant, heute: HEUTE, mappings: mapRes.sammlung, standortId: "s1", vorlageId: "v1", legendeHash: "c".repeat(64) });
    expect(r.ok).toBe(true);
    expect(r.ergebnis.zaehler).toMatchObject({ leer: 1, nichtSichtbar: 1, nichtLesbar: 1, abwesenheit: 1, personenOcrVerdacht: 1, tageAusgewertet: 3 });
    expect(r.ergebnis.abwesenheitHinweis).toBe("Abwesenheit (Art nicht übernommen)");
    expect(JSON.stringify(r.ergebnis)).not.toContain("DiagnoseX");
    expect(r.ergebnis.personen.find((p) => p.personId === null)).toMatchObject({ imBetrieb: false, ocrVerdacht: true });
    /* Anderer Standort nutzt das Mapping NICHT. */
    const rFremd = planhistorieAnalysieren({ zeilen: [KOPF, ["PN-001", iso(5), "XF"]], mandant, heute: HEUTE, mappings: mapRes.sammlung, standortId: "s2", vorlageId: "v1", legendeHash: "c".repeat(64) });
    expect(rFremd.ergebnis.zaehler.dienstUnbekannt).toBe(1);
  });

  it("planhistorieAusStruktur bewahrt Mehrfachschichten & Zellzustände; blaetterErkennen findet versetzte Kopfzeilen", () => {
    const struktur = altplanStrukturAusTabelle(
      [["Personalnummer", "04.11.2026", "05.11.2026"], ["PN-001", "F+S", "krank (Testgrund)"]],
      { dienstarten: DA, personen: MANDANT.personen },
    );
    const aus = planhistorieAusStruktur({ struktur, heute: HEUTE });
    expect(aus).toMatchObject({ ok: true, mehrfachSchichten: 1, tageMitDienst: 1, abwesenheitHinweis: "Abwesenheit (Art nicht übernommen)" });
    expect(aus.zustaende).toMatchObject({ dienst: 2, abwesenheit: 1 });
    expect(JSON.stringify(aus)).not.toContain("Testgrund");

    expect(blaetterErkennen([
      { zeilen: [["Titelzeile"], [""], ["Modell", "Tag", "Dienst"], ["M1", 1, "F"]] },
      { zeilen: [["Hinweis"], ["Personalnummer", "Modell", "Beginn", "Versatz"], ["PN-001", "M1", "2026-11-01", 0]] },
    ])).toEqual({ modell: 0, zuordnung: 1 });
  });
});
