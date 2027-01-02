/* ==========================================================================
   UNGEPRÜFTE IST-ZEITEN: KENNZEICHNUNG IN ZEITKONTO UND LOHNEXPORT (Betreiberentscheidung 14.12.2026, Nr. 6)

   Eine gültige Ist-Zeit ohne Prüfung durch eine Person („automatisch übernommen“ oder ohne Prüfangabe) zählt wie
   bisher, ist aber dort, wo Konto und Lohnexport entstehen, als ungeprüft benannt. Nur Kennzeichnung: keine Stunde,
   keine Lohnzeile, keine Spalte, keine Prüfsumme und kein Eintrag ändert sich.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import { abschliessen, istAbdruck } from "../server/lib/monatsabschluss.mjs";
import { AUTOMATISCH_TEXT, OHNE_ANGABE_TEXT } from "../server/lib/pruefstand.mjs";
import { betriebErzeugen } from "../werkzeug/wp16-messung.mjs";

const OKT = "2026-10", NOV = "2026-11";
const HEUTE = "2026-11-19";
const WER = { personId: "p1", name: "L", rolle: "leitung" };
let FL, Monatsabschluss, Abrechnungsdaten, MeineSchichten, Personalakte, aktionenPlan, aktionenStammdaten, aktionenAusgaben;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T09:00:00Z`));
  FL = await import("../src/lib/fachlogik.js");
  ({ Monatsabschluss } = await import("../src/ansichten/monatsabschluss.jsx"));
  ({ Abrechnungsdaten } = await import("../src/ansichten/abrechnungsdaten.jsx"));
  ({ MeineSchichten } = await import("../src/ansichten/meineschichten.jsx"));
  ({ Personalakte } = await import("../src/ansichten/personalakte.jsx"));
  ({ aktionenPlan } = await import("../src/app/aktionen/plan.js"));
  ({ aktionenStammdaten } = await import("../src/app/aktionen/stammdaten.js"));
  ({ aktionenAusgaben } = await import("../src/app/aktionen/ausgaben.js"));
}, 120000);
afterAll(() => { vi.useRealTimers(); delete globalThis.window; });

const ZEIT = { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true, grund: "" };
const AUTO = { ...ZEIT, pruefstand: "automatisch" };
const PERSON = { ...ZEIT, pruefstand: "person" };
/** Der neue Hinweis (bestehende Texte nennen „nicht geprüft“ auch ohne Zahl). */
const HINWEIS = /Ist-Zeit(en)? im \S+ \d{4} (ist|sind) nicht geprüft/;

/** Messbetrieb (3 Personen) und die geplanten Diensttage von p2 im Monat. */
function grund(ym = OKT) {
  const m = { qualifikationen: [], ...betriebErzeugen(3, [OKT, NOV]) };
  const fr = istEinfrieren(m, ym);
  const tage = Object.keys(fr).filter((k) => k.startsWith("p2|") && fr[k].d !== undefined).map((k) => k.split("|")[1])
    .filter((d) => d.startsWith(ym)).sort();
  return { m, tage };
}
const mitErfassung = (m, eintraege) => ({ ...m, erfassung: Object.fromEntries(eintraege.map(([d, e]) => [`p2|${d}`, e])) });
/** Ein Betrieb mit einer automatisch übernommenen, einer ohne Angabe und einer geprüften Zeit. */
function gemischt(ym = OKT) {
  const { m, tage } = grund(ym);
  return { m: mitErfassung(m, [[tage[0], AUTO], [tage[1], ZEIT], [tage[2], PERSON]]), tage };
}
const zu = (m) => { const r = abschliessen(m, { monat: OKT, trotzPrueffaellen: true }, WER, new Date(`${HEUTE}T09:00:00Z`), "ma-okt", HEUTE);
  if ("status" in r) throw new Error(r.grund); return r.mandant; };
const sitz = (m, id = "p1", rolle = "leitung") => ({ rolle: "kunde", zugangRolle: rolle, mandant: m,
  person: { ...m.personen.find((p) => p.id === id), rolle, bereich: "ALLE" } });
const akt = new Proxy({}, { get: () => () => {} });
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("Zählung: was gilt als ungeprüft", () => {
  it("automatisch und ohne Angabe ja; geprüft, korrigiert, freigegebene Selbstauskunft, nicht gültig nein", () => {
    const { m, tage } = grund();
    const x = mitErfassung(m, [[tage[0], AUTO], [tage[1], ZEIT], [tage[2], PERSON], [tage[3], { ...ZEIT, korrigiert: true }],
      [tage[4], { ...ZEIT, selbstauskunft: { status: "genehmigt" } }], [tage[5], { ...AUTO, bestaetigt: false }]]);
    const r = FL.ungepruefteIstZeiten(x, OKT);
    expect(r).toMatchObject({ anzahl: 2, automatisch: 1, ohneAngabe: 1,
      faelle: [{ personId: "p2", datum: tage[0], automatisch: true }, { personId: "p2", datum: tage[1], automatisch: false }] });
    expect(r.text).toContain("2 Ist-Zeiten im Oktober 2026 sind nicht geprüft");
    expect(r.text).toContain(`1 ${AUTOMATISCH_TEXT}`);
    expect(r.text).toContain(`1 ${OHNE_ANGABE_TEXT}`);
    expect(FL.ungepruefteIstZeiten(x, OKT, "p1")).toBeNull();
    expect(FL.ungepruefteIstZeiten(x, OKT, "p2").anzahl).toBe(2);
    expect(FL.ungepruefteIstZeiten(x, "2026-09")).toBeNull();
    expect(FL.ungepruefteIstZeiten(mitErfassung(m, [[tage[0], PERSON]]), OKT)).toBeNull();
  });
  it("zählt nur, was in Konto und Lohn eingeht: ein Tag mit Abwesenheit nicht", () => {
    const { m, tage } = grund();
    const x = { ...mitErfassung(m, [[tage[0], AUTO]]),
      abwesenheiten: [...(m.abwesenheiten || []), { id: "ab1", personId: "p2", art: "krank", von: tage[0], bis: tage[0] }] };
    expect(FL.ungepruefteIstZeiten(x, OKT)).toBeNull();
  });
  it("abgeschlossener Monat bleibt gekennzeichnet", () => {
    const { m } = gemischt();
    expect(FL.ungepruefteIstZeiten(zu(m), OKT)).toMatchObject({ anzahl: 2 });
  });
  it("Vormonate des Kontoverlaufs werden je Monat genannt, nie der Monat selbst", () => {
    const { m } = gemischt();
    expect(FL.ungepruefteVormonate(m, NOV, "p2")).toEqual([{ ym: OKT, anzahl: 2, monat: "Oktober 2026" }]);
    expect(FL.ungepruefteVormonate(m, OKT, "p2")).toEqual([]);
    expect(FL.ungepruefteVormonate(m, NOV, "p1")).toEqual([]);
  });
});

describe("Nur Kennzeichnung: Rechnung und Dateiformate bleiben", () => {
  it.each([["offen", (m) => m], ["abgeschlossen", zu]])("%s: Stunden, Konto, Lohnzeilen, CSV, Prüfsumme und Eingaben unverändert", (_n, wie) => {
    const m = wie(gemischt().m);
    const p = m.personen.find((q) => q.id === "p2");
    const bild = () => JSON.stringify([FL.istStunden(m, p, OKT), FL.stundenkonto(m, p, OKT), FL.zuschlagWert(m, p, OKT),
      FL.datevSaetze(m, OKT), FL.datevCSV(m, OKT), istAbdruck(m, OKT), FL.lohnexportStand(m, OKT)]);
    const vorher = bild(), kopie = JSON.stringify(m);
    FL.ungepruefteIstZeiten(m, OKT); FL.ungepruefteVormonate(m, NOV, "p2"); FL.lohnausgabeText(m, OKT);
    expect(bild()).toBe(vorher);
    expect(JSON.stringify(m)).toBe(kopie);                               // nichts wird bestätigt
    const csv = FL.datevCSV(m, OKT);
    expect(csv.split("\r\n")[0]).toBe("﻿Personalnummer;Nachname;Vorname;Lohnart;Bezeichnung;Stunden;Monat;Jahr");
    expect(csv).not.toContain("geprüft");
  });
  it("geprüft oder ungeprüft: dieselbe Lohndatei und dieselbe Lohndatei-Prüfsumme", () => {
    const { m, tage } = grund();
    const auto = mitErfassung(m, [[tage[0], AUTO]]), person = mitErfassung(m, [[tage[0], PERSON]]);
    expect(FL.datevCSV(auto, OKT)).toBe(FL.datevCSV(person, OKT));
  });
});

describe("Lohnexport: ungeprüfte Zeiten gehen nicht unbemerkt hinaus", () => {
  it("Blatt zum Gegenlesen nennt Anzahl, Person und Tage mit ihrem Stand", () => {
    const { m, tage } = gemischt();
    for (const y of [m, zu(m)]) {
      const blatt = FL.lohnausgabeText(y, OKT);
      expect(blatt).toContain("2 Ist-Zeiten im Oktober 2026 sind nicht geprüft");
      const p = y.personen.find((q) => q.id === "p2");
      const zeile = blatt.split("\n").find((z) => z.startsWith(`  ${p.nachname}, ${p.vorname}`));
      expect(zeile).toContain(`${AUTOMATISCH_TEXT}: ${tage[0]}`);
      expect(zeile).toContain(`${OHNE_ANGABE_TEXT}: ${tage[1]}`);
      expect(zeile).not.toContain(tage[2]);
    }
    const { m: n, tage: t } = grund();
    expect(FL.lohnausgabeText(mitErfassung(n, [[t[0], PERSON]]), OKT)).not.toMatch(HINWEIS);
  });

  const kontext = (m, meldungen = []) => ({ sitz: sitz(m), ym: OKT, melde: (x) => meldungen.push(x), setAusgabe: () => {}, mUpd: () => {},
    ref: { current: { mandanten: [m], session: { mandantId: m.id, personId: "p1" } } }, serverstandNachladen: async () => {} });
  /** Ruft die Aktion auf, lehnt jede Rückfrage ab und gibt ihre Texte zurück. */
  const fragen = async (lauf) => {
    const texte = [];
    globalThis.window = { confirm: (x) => { texte.push(x); return false; } };
    try { await lauf(); } finally { delete globalThis.window; }
    return texte;
  };

  it.each([["DATEV-CSV", (k) => aktionenStammdaten(k).exportDATEV(OKT)], ["Zuschläge-CSV", (k) => aktionenAusgaben(k).exportZuschlaege(OKT)]])(
    "%s: Rückfrage vor der Datei; abgelehnt entsteht keine", async (_n, lauf) => {
      const { m } = gemischt();
      const meldungen = [];
      const texte = await fragen(() => lauf(kontext(m, meldungen)));
      expect(texte).toHaveLength(1);
      expect(texte[0]).toContain("2 Ist-Zeiten im Oktober 2026 sind nicht geprüft");
      expect(texte[0]).toContain("Die CSV-Datei enthält dazu keine Kennzeichnung.");
      expect(meldungen).toEqual([]);
    });
  it.each(["lohnexportBestaetigen", "lohnexportFreigeben"])("%s: die Rückfrage nennt die ungeprüften Zeiten", async (name) => {
    const m = zu(gemischt().m);
    FL.EXPORT_STAND.set(`${m.id}|${OKT}`, FL.lohnexportStand(m, OKT));
    /* Mit Überstimmung offener Vormonate, sonst endet das Bestätigen vor der Rückfrage. */
    const texte = await fragen(() => aktionenPlan(kontext(m))[name](OKT, { kategorie: "sonstiges", grund: "Test" }));
    FL.EXPORT_STAND.clear();
    expect(texte).toHaveLength(1);
    expect(texte[0]).toContain("2 Ist-Zeiten im Oktober 2026 sind nicht geprüft");
  });
});

describe("Oberfläche: Monatsabschluss, Abrechnungsdaten und Zeitkonto", () => {
  it("Monatsabschluss (offen und abgeschlossen) und Abrechnungsdaten nennen Anzahl und Stand", () => {
    const { m } = gemischt();
    for (const y of [m, zu(m)]) {
      expect(text(h(Monatsabschluss, { sitz: sitz(y), ym: OKT, akt }))).toContain("2 Ist-Zeiten im Oktober 2026 sind nicht geprüft");
      expect(text(h(Abrechnungsdaten, { sitz: sitz(y), ym: OKT, akt }))).toContain("2 Ist-Zeiten im Oktober 2026 sind nicht geprüft");
    }
    const { m: n, tage } = grund();
    const ohne = mitErfassung(n, [[tage[0], PERSON]]);
    expect(text(h(Monatsabschluss, { sitz: sitz(ohne), ym: OKT, akt }))).not.toMatch(HINWEIS);
    expect(text(h(Abrechnungsdaten, { sitz: sitz(ohne), ym: OKT, akt }))).not.toMatch(HINWEIS);
  });
  it.each([
    ["Meine Schichten", (m, ym) => h(MeineSchichten, { sitz: sitz(m, "p2", "mitarbeiter"), akt, ym })],
    ["Personalakte", (m, ym) => h(Personalakte, { sitz: sitz(m), personId: "p2", ym, onClose: () => {}, akt })],
  ])("%s: Tage des Monats mit Stand, Vormonate mit Anzahl", (_n, bild) => {
    const { m, tage } = gemischt();
    const jetzt = text(bild(m, OKT));
    expect(jetzt).toContain("2 Ist-Zeiten im Oktober 2026 sind nicht geprüft");
    expect(jetzt).toContain(`(${AUTOMATISCH_TEXT})`);
    expect(jetzt).toContain(`(${OHNE_ANGABE_TEXT})`);
    expect(text(bild(m, NOV))).toContain("Ungeprüfte Ist-Zeiten in früheren Monaten: Oktober 2026 (2)");
    const { m: n, tage: t } = grund();
    expect(text(bild(mitErfassung(n, [[t[0], PERSON]]), OKT))).not.toMatch(HINWEIS);
  });
});
