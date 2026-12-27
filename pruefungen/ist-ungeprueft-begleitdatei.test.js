/* ==========================================================================
   BEGLEITDATEI ZUM LOHN- UND ZUSCHLAGSEXPORT (Betreiberentscheidung 14.12.2026, Nr. 6, Variante V1)

   Gehen ungeprüfte Ist-Zeiten in eine Ausgabe ein, entsteht neben der CSV eine Textdatei, die sie auflistet. Die
   CSV, ihr Name und ihre Prüfsummen bleiben unverändert; in der Begleitdatei steht niemand, der nicht in der CSV steht.
   ========================================================================== */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import { abschliessen } from "../server/lib/monatsabschluss.mjs";
import { AUTOMATISCH_TEXT, OHNE_ANGABE_TEXT } from "../server/lib/pruefstand.mjs";
import { betriebErzeugen } from "../werkzeug/wp16-messung.mjs";

const DATEIEN = [];
const sperre = { name: null };   // Dateien, deren Name hierauf passt, lassen sich nicht speichern
vi.mock("../src/lib/download.js", () => ({ lade: (name, inhalt, typ) => {
  if (sperre.name && sperre.name.test(name)) return false;
  DATEIEN.push({ name, inhalt, typ }); return true;
} }));

const OKT = "2026-10", NOV = "2026-11";
const HEUTE = "2026-11-19";
const WER = { personId: "p1", name: "L", rolle: "leitung" };
let FL, aktionenStammdaten, aktionenAusgaben;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T09:00:00Z`));
  FL = await import("../src/lib/fachlogik.js");
  ({ aktionenStammdaten } = await import("../src/app/aktionen/stammdaten.js"));
  ({ aktionenAusgaben } = await import("../src/app/aktionen/ausgaben.js"));
}, 120000);
beforeEach(() => { DATEIEN.length = 0; sperre.name = null; });
afterAll(() => { vi.useRealTimers(); delete globalThis.window; });

const ZEIT = { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true, grund: "Geheimgrund" };
const AUTO = { ...ZEIT, pruefstand: "automatisch" };
const PERSON = { ...ZEIT, pruefstand: "person" };

/** Messbetrieb (3 Personen) und die geplanten Diensttage je Person im Oktober. */
function grund() {
  const m = { qualifikationen: [], ...betriebErzeugen(3, [OKT, NOV]) };
  const fr = istEinfrieren(m, OKT);
  const tage = (pid) => Object.keys(fr).filter((k) => k.startsWith(`${pid}|`) && fr[k].d !== undefined).map((k) => k.split("|")[1])
    .filter((d) => d.startsWith(OKT)).sort();
  return { m, tage };
}
const mitErfassung = (m, eintraege) => ({ ...m, erfassung: Object.fromEntries(eintraege) });
/** p2: automatisch, ohne Angabe, geprüft. */
function gemischt() {
  const { m, tage } = grund();
  const t = tage("p2");
  return { m: mitErfassung(m, [[`p2|${t[0]}`, AUTO], [`p2|${t[1]}`, ZEIT], [`p2|${t[2]}`, PERSON]]), t, tage };
}
const zu = (m) => { const r = abschliessen(m, { monat: OKT, trotzPrueffaellen: true }, WER, new Date(`${HEUTE}T09:00:00Z`), "ma-okt", HEUTE);
  if ("status" in r) throw new Error(r.grund); return r.mandant; };
const person = (m, id) => m.personen.find((p) => p.id === id);
const kontext = (m, { meldungen = [], ausgaben = [], id = "p1", rolle = "leitung", bereich = "ALLE" } = {}) => ({
  sitz: { rolle: "kunde", zugangRolle: rolle, mandant: m, person: { ...person(m, id), rolle, bereich } },
  ym: OKT, melde: (x) => meldungen.push(x), setAusgabe: (x) => ausgaben.push(x),
  ref: { current: { mandanten: [m], session: { mandantId: m.id, personId: id } } } });
const lauf = (f) => { globalThis.window = { confirm: () => true }; try { f(); } finally { delete globalThis.window; } };

const WEGE = [
  ["Lohnausgabe-CSV", (k, ym = OKT) => aktionenStammdaten(k).exportDATEV(ym), (m) => FL.datevCSV(m, OKT), (m) => FL.lohnausgabeDateiname(m, OKT, "csv")],
  ["Zuschläge-CSV", (k, ym = OKT) => aktionenAusgaben(k).exportZuschlaege(ym), null, () => `zuschlaege_${OKT}.csv`],
];
/** Datenzeilen der Begleitdatei (nach der Spaltenzeile bis zur Leerzeile). */
const zeilen = (d) => { const l = d.inhalt.split("\r\n"); const i = l.indexOf("Personalnummer;Nachname;Vorname;Datum;Prüfstand");
  expect(i).toBeGreaterThan(-1); const r = l.slice(i + 1); const e = r.indexOf(""); return e < 0 ? r : r.slice(0, e); };
/** Namen und Personalnummern der CSV (beide Formate). */
const csvKennungen = (csv) => csv.replace(/^﻿/, "").split(/\r?\n/).slice(1).map((z) => z.split(";"));

describe.each(WEGE)("%s", (name, aus, csvSoll, nameSoll) => {
  const zuschlag = name.startsWith("Zuschläge");
  it.each([["offen", (m) => m], ["abgeschlossen", zu]])("%s: Begleitdatei vor der CSV, mit allen ungeprüften Tagen; CSV und Name unverändert", (_n, wie) => {
    const { m: offen, t } = gemischt();
    const m = wie(offen), vorher = JSON.stringify(m);
    const meldungen = [];
    lauf(() => aus(kontext(m, { meldungen })));
    expect(DATEIEN).toHaveLength(2);
    const [begleit, csv] = DATEIEN;
    expect(csv.name).toBe(nameSoll(m));
    if (csvSoll) expect(csv.inhalt).toBe(csvSoll(m));
    expect(csv.inhalt).not.toContain("geprüft;");
    expect(begleit.name).toBe(csv.name.replace(/\.csv$/, "_ungeprueft.txt"));
    expect(begleit.typ).toBe("text/plain;charset=utf-8");
    expect(begleit.inhalt.startsWith("﻿")).toBe(true);
    expect(begleit.inhalt).toContain(`Begleitdatei zu ${csv.name}`);
    expect(begleit.inhalt).toContain("Nicht geprüfte Ist-Zeiten im Oktober 2026: 2");
    const p = person(m, "p2");
    const vorn = zuschlag ? p.personalnummer || "" : p.personalnummer || p.id;
    expect(zeilen(begleit)).toEqual([`${vorn};${p.nachname};${p.vorname};${t[0]};"${AUTOMATISCH_TEXT}"`,
      `${vorn};${p.nachname};${p.vorname};${t[1]};${OHNE_ANGABE_TEXT}`]);
    /* Nichts über die Liste hinaus: keine Zeiten, Pausen, Gründe. */
    expect(begleit.inhalt).not.toMatch(/06:00|14:00|Geheimgrund|nicht namentlich/);
    expect(meldungen.join(" ")).toContain(begleit.name);
    expect(JSON.stringify(m)).toBe(vorher);
  });

  it("nur geprüfte Zeiten: allein die CSV, keine Erwähnung", () => {
    const { m, tage } = grund();
    const meldungen = [];
    lauf(() => aus(kontext(mitErfassung(m, [[`p2|${tage("p2")[0]}`, PERSON]]), { meldungen })));
    expect(DATEIEN.map((d) => d.name)).toHaveLength(1);
    expect(meldungen.join(" ")).not.toContain("Begleitdatei");
  });

  it("abgelehnte Rückfrage: keine Datei", () => {
    globalThis.window = { confirm: () => false };
    try { aus(kontext(gemischt().m)); } finally { delete globalThis.window; }
    expect(DATEIEN).toEqual([]);
  });

  it("Datei lässt sich nicht speichern: Inhalt steht getrennt in der Ersatzanzeige, die CSV bleibt rein", () => {
    const { m } = gemischt();
    lauf(() => aus(kontext(m)));
    const [begleit, csv] = DATEIEN.splice(0);
    sperre.name = /./;
    const ausgaben = [];
    lauf(() => aus(kontext(m, { ausgaben })));
    expect(ausgaben).toHaveLength(1);
    expect(ausgaben[0].inhalt).toBe(csv.inhalt);
    expect(ausgaben[0].begleit).toBe(begleit.inhalt);
    sperre.name = /_ungeprueft\.txt$/;                  // nur die Begleitdatei scheitert
    const nur = [];
    lauf(() => aus(kontext(m, { ausgaben: nur })));
    expect(DATEIEN.map((d) => d.name)).toEqual([csv.name]);
    expect(nur).toHaveLength(1);
    expect(nur[0].inhalt).toBe(begleit.inhalt);
  });

  it("jede genannte Person steht in der CSV, übrige werden nur gezählt", () => {
    const { m, tage } = grund();
    /* Historischer Alt-Freeze (vor P05/A-5, i=0) für p3 (Austritt 20.10.): eingefrorener Tag zählt ungeprüft, CSV enthält p3 nicht. */
    const offen = { ...mitErfassung(m, [[`p2|${tage("p2")[0]}`, AUTO], [`p3|${tage("p3")[0]}`, AUTO]]),
      personen: m.personen.map((p) => (p.id === "p3" ? { ...p, austritt: "2026-10-20" } : p)) };
    const x = zu(offen);
    x.istEingefroren = { ...x.istEingefroren, [`p3|${OKT}`]: { ...x.istEingefroren[`p3|${OKT}`], i: 0 } };
    lauf(() => aus(kontext(x)));
    const [begleit, csv] = DATEIEN;
    const p3 = person(x, "p3");
    expect(csvKennungen(csv.inhalt).flat()).not.toContain(p3.nachname);
    expect(zeilen(begleit)).toHaveLength(1);
    expect(begleit.inhalt).not.toContain(p3.nachname);
    expect(begleit.inhalt).toContain("Nicht geprüfte Ist-Zeiten im Oktober 2026: 2");
    expect(begleit.inhalt).toContain(`Weitere 1 nicht geprüfte Ist-Zeit gehört zu Personen ohne Zeile in ${csv.name}`);
  });
});

describe.each(WEGE)("%s: Namen in der Begleitdatei", (_name, aus) => {
  const mitNamen = (nachname, vorname) => {
    const { m } = gemischt();
    return { ...m, personen: m.personen.map((p) => (p.id === "p2" ? { ...p, nachname, vorname } : p)) };
  };
  it("eine Formel im Namen wird entschärft", () => {
    lauf(() => aus(kontext(mitNamen("=SUMME(A1)", "@x"))));
    const z = zeilen(DATEIEN[0]);
    expect(z).toHaveLength(2);
    for (const l of z) expect(l.split(";").slice(1, 3)).toEqual(["'=SUMME(A1)", "'@x"]);
  });
  it("ein Zeilenumbruch im Namen täuscht keine zusätzliche Zeile vor", () => {
    lauf(() => aus(kontext(mitNamen("Muster\r\n999;Frei\nErfunden", "V\u2028W\rX"))));
    const [begleit] = DATEIEN;
    const z = zeilen(begleit);
    expect(z).toHaveLength(2);
    expect(begleit.inhalt.split(/\r\n|\r|\n|\u2028|\u2029/).filter((l) => /^"?999|^Erfunden|^W|^X/.test(l))).toEqual([]);
    for (const l of z) expect(l).toContain("Muster 999");
  });
});

describe("Kennungen wie in der CSV", () => {
  it("Lohnausgabe: nach dem Abschluss umbenannt – die Begleitdatei nennt die Person wie die CSV", () => {
    const zuM = zu(gemischt().m);
    const x = { ...zuM, personen: zuM.personen.map((p) => (p.id === "p2" ? { ...p, nachname: "Neuname" } : p)) };
    lauf(() => aktionenStammdaten(kontext(x)).exportDATEV(OKT));
    const [begleit, csv] = DATEIEN;
    expect(csv.inhalt).not.toContain("Neuname");
    expect(begleit.inhalt).not.toContain("Neuname");
    expect(zeilen(begleit)).toHaveLength(2);
  });
  it("Lohnausgabe mit Kontostand als Mehrarbeit: Hinweis, dass frühere Monate nicht aufgeführt sind", () => {
    const { m } = gemischt();
    const x = { ...m, personen: m.personen.map((p) => (p.id === "p2" ? { ...p, stundenuebertrag: 500 } : p)) };
    lauf(() => aktionenStammdaten(kontext(x)).exportDATEV(OKT));
    const [begleit, csv] = DATEIEN;
    const nr = FL.mehrarbeitNr(x, OKT);
    expect(csvKennungen(csv.inhalt).some((z) => z[3] === nr)).toBe(true);
    expect(begleit.inhalt).toContain(`In die Lohnart ${nr} (Kontostand) gehen auch Zeiten früherer Monate ein`);
    DATEIEN.length = 0;
    lauf(() => aktionenAusgaben(kontext(x)).exportZuschlaege(OKT));
    expect(DATEIEN[0].inhalt).not.toContain("früherer Monate");
  });
});

/* K3-30 (Nachtrag 15.12.2026 07:00 Nr. 7): Sichtumfang. Wer Personen nicht sehen darf (fremder Bereich), liest weder in der
   Rückfrage noch in der Begleitdatei etwas über deren ungeprüfte Zeiten: nicht ihre Namen und nicht ihre Zahl. */
describe.each(WEGE)("%s: Personen außerhalb der Sicht", (_name, aus) => {
  const mitFremder = () => {
    const { m, tage } = grund();
    const x = { ...mitErfassung(m, [[`p2|${tage("p2")[0]}`, AUTO], [`p2|${tage("p2")[1]}`, ZEIT],
      [`p3|${tage("p3")[0]}`, AUTO], [`p3|${tage("p3")[1]}`, AUTO], [`p3|${tage("p3")[2]}`, ZEIT]]),
      personen: m.personen.map((p) => (p.id === "p3" ? { ...p, sichtbereich: "fremd", nachname: "Fremdname", vorname: "Fremdvorname" } : p)) };
    return x;
  };
  const mitFrage = (m) => {
    const fragen = [];
    globalThis.window = { confirm: (t) => { fragen.push(String(t)); return true; } };
    try { aus(kontext(m)); } finally { delete globalThis.window; }
    return fragen;
  };
  it("Begleitdatei und CSV nennen die fremde Person nicht, die Zahl zählt nur die sichtbaren Zeiten", () => {
    const fragen = mitFrage(mitFremder());
    const [begleit, csv] = DATEIEN;
    expect(csv.inhalt).not.toContain("Fremdname");
    expect(begleit.inhalt).not.toMatch(/Fremdname|Fremdvorname/);
    expect(begleit.inhalt).toContain("Nicht geprüfte Ist-Zeiten im Oktober 2026: 2");
    expect(begleit.inhalt).not.toContain("nicht namentlich");
    expect(fragen).toHaveLength(1);
  });
  it("die Rückfrage vor dem Export nennt nur die Zahl der sichtbaren ungeprüften Zeiten", () => {
    const fragen = mitFrage(mitFremder());
    expect(fragen[0]).toMatch(/\b2 Ist-Zeiten im Oktober 2026 sind nicht geprüft/);
    expect(fragen[0]).not.toMatch(/\b5 Ist-Zeiten/);
    expect(fragen[0]).not.toContain("Fremdname");
  });
});

/* K3-30, Nachbesserung nach dem unabhängigen Review (K1): Die Rückfrage vor dem Export bildet ALLE ihre Teile über den Sichtumfang
   der Ausgabe, nicht nur die Zahl der ungeprüften Zeiten. Prüffälle fremder Personen (Pause = Anwesenheit, Konto fehlt,
   Eintrittsdatum fehlt) erscheinen weder mit Namen oder Personalnummer noch mit Zahl oder Datum. Die Prüffälle der sichtbaren
   Personen bleiben unverändert. */
describe.each(WEGE)("%s: Prüffälle fremder Personen in der Rückfrage", (_name, aus) => {
  const FREMD = { nachname: "Fremdname", vorname: "Fremdvorname", personalnummer: "PN-FREMD-77" };
  const alsFremd = (m, sicht = "fremd") => ({ ...m, personen: m.personen.map((p) => (p.id === "p3" ? { ...p, ...FREMD, sichtbereich: sicht } : p)) });
  const frage = (m, rolle = "leitung") => {
    const fragen = [];
    globalThis.window = { confirm: (t) => { fragen.push(String(t)); return true; } };
    try { aus(kontext(m, { rolle })); } finally { delete globalThis.window; }
    return fragen;
  };
  const PAUSE = { start: "06:00", ende: "14:00", pause: 480, bestaetigt: true };   // Pause = Anwesenheit
  const keinFremdes = (t) => { expect(t).not.toMatch(/Fremdname|Fremdvorname|PN-FREMD-77/); };

  it("Pause = Anwesenheit einer fremden Person: weder Zahl noch Datum in der Rückfrage", () => {
    const { m, tage } = grund();
    const d = tage("p3")[0];
    const f = frage(alsFremd(mitErfassung(m, [[`p3|${d}`, PAUSE]])));
    expect(f.join("\n")).not.toContain(d);   // beim Zuschläge-Weg entfällt die Rückfrage ganz, wenn nichts Sichtbares offen ist
    expect(f.join("\n")).not.toMatch(/Pause so lang|so lang wie die Anwesenheit/);
  });
  it("Pause = Anwesenheit der SICHTBAREN Person bleibt in der Rückfrage (Gegenprobe)", () => {
    const { m, tage } = grund();
    const d = tage("p2")[0];
    const f = frage(alsFremd(mitErfassung(m, [[`p2|${d}`, PAUSE]])));
    expect(f[0]).toContain(d);
  });
  it("abgeschlossener Monat, Konto fehlt im Freeze einer fremden Person: keine Meldung über Konto und Zahl der Person", () => {
    const { m: roh } = grund();
    const m1 = zu(alsFremd(roh, null));
    const w = { ...m1.istEingefroren };
    for (const k of Object.keys(w)) if (k.startsWith("p3|") && k.endsWith(OKT)) { const { k: _k, ...rest } = w[k]; w[k] = rest; }
    // Gegenprobe: ohne Sichtgrenze nennt die Rückfrage die Person (sonst wäre der Test leer)
    const offen = frage({ ...m1, istEingefroren: w, personen: m1.personen.map((p) => (p.id === "p3" ? { ...p, sichtbereich: undefined } : p)) });
    expect(offen.join("\n")).toMatch(/Konto zum Abschluss nicht rechenbar/);   // ohne Sichtgrenze meldet die Rückfrage den Fall (Zahl)
    const f = frage({ ...m1, istEingefroren: w, personen: m1.personen.map((p) => (p.id === "p3" ? { ...p, sichtbereich: "fremd" } : p)) });
    f.forEach(keinFremdes);
    expect(f.join("\n")).not.toMatch(/Konto zum Abschluss nicht rechenbar/);
  });
  it("Eintrittsdatum fehlt bei einer fremden Person mit Stempel: nicht in der Rückfrage", () => {
    const { m, tage } = grund();
    const d = tage("p3")[0];
    const x = alsFremd({ ...m, einstempeln: { [`p3|${d}`]: { start: "06:00" } },
      personen: m.personen.map((p) => (p.id === "p3" ? { ...p, eintritt: null } : p)) });
    const f = frage({ ...x, personen: x.personen.map((p) => (p.id === "p3" ? { ...p, ...FREMD, sichtbereich: "fremd" } : p)) });
    f.forEach(keinFremdes);
    expect(f.join("\n")).not.toMatch(/Eintrittsdatum fehlt/);   // die Kopfzeile nennt sonst die Zahl der fremden Personen
  });
  it("Springer-Pool wie fremd: Prüffälle des Pools stehen nicht in der Rückfrage", () => {
    const { m, tage } = grund();
    const d = tage("p3")[0];
    const f = frage(alsFremd(mitErfassung(m, [[`p3|${d}`, PAUSE]]), "pool"));
    expect(f.join("\n")).not.toContain(d);
  });
});
