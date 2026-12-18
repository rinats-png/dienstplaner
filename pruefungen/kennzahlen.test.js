/* W8 (2026-12-03): Kennzahlen für den Zweistundenbericht (werkzeug/kennzahlen.mjs).
   Geprüft: Zählung und Gewichtung an kleinen Listen mit bekanntem Ergebnis, Widersprüche in den Quellen, die echten Quellen
   (docs/kennzahlen/funktionen.json, design.json) und dass der erzeugte Block in docs/CENTRIC-FUNKTIONEN.md aktuell ist.
   Feste Uhr: Die Zeile „erzeugt“ kommt aus der Uhr (prozess-wachen). */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  funktionenAuswerten, designAuswerten, gesamtAuswerten, funktionenPruefen, designPruefen, kennzahlen, berichtText,
  quellenLesen, dokuBlock, dokuEinsetzen, DOKU_DATEI, ANFANG, ENDE, FORMEL, GEWICHTE, BLOCKER_ARTEN,
} from "../werkzeug/kennzahlen.mjs";

const fn = (nr, entwickelt, live, geprueft, blocker = "", rest = {}) => ({ nr, bereich: "B", name: `F ${nr}`, entwickelt, live, geprueft, blocker, ...rest });
const ans = (nr, status, bereich = "Heute") => ({ nr, ansicht: `A ${nr}`, bereich, begruendung: "weil", status });

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-03T08:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });

describe("Gewichtung und Zählung", () => {
  it("Gewichte 40/30/30 und summieren sich zu 1", () => {
    expect(GEWICHTE).toEqual({ entwickelt: 0.4, live: 0.3, geprueft: 0.3 });
    expect(FORMEL).toContain("0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft");
  });

  it("rechnet ja = 1, teilweise = 0,5, nein = 0 je Spalte", () => {
    const f = funktionenAuswerten([
      fn("1", "ja", "ja", "ja"),                       // 1,0
      fn("2", "ja", "teilweise", "nein", "X"),          // 0,4 + 0,15 = 0,55
      fn("3", "teilweise", "nein", "nein", "", { fehler: "kaputt" }), // 0,2
      fn("4", "nein", "nein", "nein", "Y"),             // 0
    ]);
    expect(f.gesamt).toBe(4);
    expect(f.entwickelt).toEqual({ ja: 2, teilweise: 1, nein: 1 });
    expect(f.live).toEqual({ ja: 1, teilweise: 1, nein: 2 });
    expect(f.geprueft).toEqual({ ja: 1, teilweise: 0, nein: 3 });
    expect(f.ungeprueft).toBe(3);
    expect(f.blockiert).toBe(2);
    expect(f.fehlerhaft).toBe(1);
    expect(f.punkte).toBe(1.75);
    expect(f.fortschritt).toBe(43.8);
    expect(f.bereiche.B).toEqual({ gesamt: 4, punkte: 1.75, fortschritt: 43.8 });
  });

  it("Design: „nicht zutreffend“ fällt aus dem Nenner, teilweise zählt halb; ohne Abnahme nur die Umsetzungshälfte", () => {
    const d = designAuswerten([ans("1", "umgesetzt"), ans("2", "teilweise"), ans("3", "offen", "Team"), ans("4", "nicht zutreffend")]);
    expect(d).toMatchObject({ gesamt: 4, zutreffend: 3, punkte: 0.75, fortschritt: 25, umsetzung: 50 });
    expect(d.abnahme).toEqual({ deckungsgleich: 0, "geringe Abweichung": 0, Abweichung: 0, "nicht vergleichbar": 0, "nicht abgenommen": 3 });
    expect(d.status).toEqual({ umgesetzt: 1, teilweise: 1, offen: 1, "nicht zutreffend": 1 });
    expect(d.bereiche.Heute).toEqual({ gesamt: 2, umgesetzt: 1, teilweise: 1, offen: 0 });
  });

  it("Design aus Umsetzung UND Abnahme: Ansicht = 0,5 · Umsetzung + 0,5 · Abnahme", () => {
    const mit = (nr, status, abnahme) => ({ ...ans(nr, status), abnahme, abnahmeBeleg: "W4" });
    const d = designAuswerten([mit("1", "umgesetzt", "deckungsgleich"),        // 0,5 + 0,5   = 1
      mit("2", "umgesetzt", "geringe Abweichung"),                               // 0,5 + 0,375 = 0,875
      mit("3", "umgesetzt", "Abweichung"),                                       // 0,5 + 0,125 = 0,625
      mit("4", "umgesetzt", "nicht vergleichbar"),                               // 0,5
      ans("5", "teilweise")]);                                                    // 0,25
    expect(d.punkte).toBe(3.25);
    expect(d.fortschritt).toBe(65);
    expect(d.umsetzung).toBe(90);
    expect(d.abnahme).toEqual({ deckungsgleich: 1, "geringe Abweichung": 1, Abweichung: 1, "nicht vergleichbar": 1, "nicht abgenommen": 1 });
    expect(FORMEL).toContain("Designansicht = 0,5 · Umsetzung + 0,5 · Abnahme");
    expect(FORMEL).toContain("deckungsgleich = 1, geringe Abweichung = 0,75, Abweichung = 0,25, nicht vergleichbar oder nicht abgenommen = 0");
  });

  it("Gesamt: jede Funktion und jede zutreffende Ansicht eine Einheit", () => {
    const g = gesamtAuswerten({ gesamt: 4, punkte: 1.75 }, { zutreffend: 3, punkte: 1.5 });
    expect(g).toEqual({ einheiten: 7, punkte: 3.25, fortschritt: 46.4 });
  });
});

describe("Quellenprüfung", () => {
  it("meldet unbekannte Stufe, doppelte Nummer, fehlenden Blocker und Widersprüche", () => {
    const fehler = funktionenPruefen([
      fn("1", "ja", "vielleicht", "nein"),
      fn("1", "ja", "ja", "nein"),
      { nr: "2", bereich: "B", name: "x", entwickelt: "ja", live: "ja", geprueft: "nein" },
      fn("3", "ja", "nein", "ja"),
      fn("4", "nein", "ja", "nein"),
    ]).join("\n");
    expect(fehler).toContain("live = \"vielleicht\"");
    expect(fehler).toContain("Nummer doppelt");
    expect(fehler).toContain("Feld blocker fehlt");
    expect(fehler).toContain("live nein, aber geprüft ja");
    expect(fehler).toContain("nicht entwickelt, aber live ja");
  });

  it("meldet unbekannten Designstatus und fehlende Begründung", () => {
    const fehler = designPruefen([{ nr: "1", ansicht: "A", bereich: "Heute", status: "fertig", begruendung: "" }]).join("\n");
    expect(fehler).toContain("status = \"fertig\"");
    expect(fehler).toContain("Feld begruendung fehlt");
    const ab = designPruefen([{ ...ans("1", "umgesetzt"), abnahme: "passt" }, { ...ans("2", "umgesetzt"), abnahme: "Abweichung" }]).join("\n");
    expect(ab).toContain("abnahme = \"passt\"");
    expect(ab).toContain("(2): Abnahme ohne abnahmeBeleg");
  });

  it("fehlerhafte Quellen ergeben keinen Fortschritt, sondern die Fehlerliste", () => {
    const k = kennzahlen({ funktionen: [fn("1", "ja", "ja", "jein")], ansichten: [ans("1", "umgesetzt")], fStand: {}, dStand: {} });
    expect(k.fehler.length).toBe(1);
    expect(berichtText(k)).toMatch(/^Quellen fehlerhaft/);
  });
});

describe("Echte Quellen", () => {
  const q = quellenLesen();

  it("sind fehlerfrei", () => { expect(kennzahlen(q).fehler).toBeUndefined(); });

  it("Design: 47 Referenzansichten (je Thema; 94 PNG hell und dunkel), Nummern 00–46", () => {
    expect(q.ansichten.map((a) => a.nr)).toEqual(Array.from({ length: 47 }, (_, i) => String(i).padStart(2, "0")));
    expect(readFileSync(new URL("../design/referenz/README.md", import.meta.url), "utf8")).toContain("47 Ansichten");
  });

  it("Abnahme W4 für 24–46 eingetragen (00–23 folgen von W3)", () => {
    const nrs = q.ansichten.filter((a) => a.abnahme).map((a) => Number(a.nr));
    for (let n = 24; n <= 46; n++) expect(nrs).toContain(n);
    expect(q.ansichten.find((a) => a.nr === "33").abnahme).toBe("geringe Abweichung"); // Nachabnahme W8 gegen 8057d06d
    expect(q.ansichten.find((a) => a.nr === "26").abnahme).toBe("deckungsgleich");
    // Keine Ansicht trägt mehr „Nachabnahme offen“.
    expect(q.ansichten.filter((a) => /Nachabnahme( W4)? offen/.test(a.abnahmeBeleg || "")).map((a) => a.nr)).toEqual([]);
  });

  it("jede Funktion mit Prüfung „ja“ hat einen Beleg", () => {
    expect(q.funktionen.filter((f) => f.geprueft !== "nein" && !f.beleg).map((f) => f.nr)).toEqual([]);
  });

  it("Bericht nennt Summen, Formel und die Zeit der festen Uhr", () => {
    const t = berichtText(kennzahlen(q));
    expect(t).toContain(`Funktionen: ${q.funktionen.length}`);
    expect(t).toContain("Gesamtfortschritt:");
    expect(t).toContain(FORMEL);
    expect(t).toContain("erzeugt 2026-12-03T08:00:00.000Z");
  });

  it("Block in docs/CENTRIC-FUNKTIONEN.md ist aktuell (node werkzeug/kennzahlen.mjs schreiben)", () => {
    const text = readFileSync(DOKU_DATEI, "utf8");
    expect(text).toContain(ANFANG);
    expect(text).toContain(ENDE);
    expect(dokuEinsetzen(text, dokuBlock(q))).toBe(text);
  });
});

/* Koordinator 03.12.2026: „blockiert“ getrennt nach Art (blockerArt), ohne Einfluss auf den Fortschritt. */
describe("Blocker nach Art", () => {
  const mit = (nr, blocker, blockerArt) => fn(nr, "ja", "ja", "nein", blocker, blockerArt === undefined ? {} : { blockerArt });
  it("zählt getrennt; die Summe bleibt „blockiert“", () => {
    const f = funktionenAuswerten([mit("1", "Betreiber offen", "extern"), mit("2", "entschieden E-6 (Betreiber 03.12.2026): x", "umsetzung"),
      mit("3", "WP-15 REVIEW", "intern"), mit("4", "entschieden E-7 (Betreiber 03.12.2026): y", "umsetzung"), mit("5", "")]);
    expect(f.blockiert).toBe(4);
    expect(f.blockiertNachArt).toEqual({ extern: 1, umsetzung: 2, intern: 1 });
    expect(Object.keys(BLOCKER_ARTEN)).toEqual(["extern", "umsetzung", "intern"]);
  });
  it("Prüfung: Art Pflicht bei Blocker, keine Art ohne Blocker, „umsetzung“ genau bei „entschieden E-n“, „P-n“ oder „A-n“", () => {
    const fehler = funktionenPruefen([mit("1", "X"), mit("2", "X", "irgendwas"), mit("3", "", "extern"),
      mit("4", "entschieden E-6: x", "extern"), mit("5", "WP-15 REVIEW", "umsetzung"), mit("6", "entschieden E-6: x", "umsetzung"),
      /* Preisentscheidung des Betreibers (P-1 bis P-7, 03.12.2026) zählt wie E-n (Koordinator 03.12.) */
      mit("7", "entschieden P-1…P-7 (Betreiber 03.12.2026): x", "umsetzung"), mit("8", "entschieden P-2: x", "extern"),
      mit("9", "entschieden I-2: x", "umsetzung"),
      /* Abschlussentscheidung des Betreibers (Abschnitte A-1 bis A-9, 03.12.2026) zählt wie E-n (Koordinator 03.12.) */
      mit("10", "entschieden A-5 (Betreiber 03.12.2026): x", "umsetzung"), mit("11", "entschieden A-6: x", "intern")]).join("\n");
    expect(fehler).toContain("(1): blockerArt = undefined");
    expect(fehler).toContain("(2): blockerArt = \"irgendwas\"");
    expect(fehler).toContain("(3): blockerArt ohne Blocker");
    expect(fehler).toContain("(4): blockerArt umsetzung genau dann");
    expect(fehler).toContain("(5): blockerArt umsetzung genau dann");
    /* Jeder Fehler beginnt mit `funktionen[i] (nr): ` — „(n):“ trifft jeden Fehler der Zeile n, sonst nichts. */
    expect(fehler).not.toContain("(6):");
    expect(fehler).not.toContain("(7):");
    expect(fehler).toContain("(8): blockerArt umsetzung genau dann");
    expect(fehler).toContain("(9): blockerArt umsetzung genau dann");
    expect(fehler).not.toContain("(10)");
    expect(fehler).toContain("(11): blockerArt umsetzung genau dann");
  });
  it("ohne Formeländerung: der Fortschritt ist mit und ohne blockerArt gleich", () => {
    const q = quellenLesen();
    const ohne = q.funktionen.map((f) => { const r = { ...f }; delete r.blockerArt; return r; });
    expect(funktionenAuswerten(ohne).fortschritt).toBe(funktionenAuswerten(q.funktionen).fortschritt);
    expect(funktionenAuswerten(ohne).punkte).toBe(funktionenAuswerten(q.funktionen).punkte);
  });
  /* Koordinator 03.12. 16:45: W2 (Preise, P-1…P-7) ist umgesetzt und live geprüft (Release 20261203T152814…); offen ist nur die
     externe Rechtsfreigabe der Vertrags-/AGB-Texte → W2 zählt jetzt als „extern“, daher 34 statt 35. */
  it("echte Quellen: die 34 Blocker mit Betreiberentscheidung vom 03.12.2026 (30 E-n, Z10/R15/S6/S7 mit A-n) stehen als „entschieden, in Umsetzung“; Bericht und Doku nennen die Aufteilung", () => {
    const q = quellenLesen();
    const f = funktionenAuswerten(q.funktionen);
    expect(f.blockiertNachArt.umsetzung).toBe(34);
    expect(f.blockiertNachArt.extern + f.blockiertNachArt.umsetzung + f.blockiertNachArt.intern).toBe(f.blockiert);
    expect(berichtText(kennzahlen(q))).toMatch(/blockiert nach Art: extern bzw\. Betreiber offen \d+ · entschieden, in Umsetzung 34 · interne Arbeit oder Prüfung offen \d+/);
    expect(dokuBlock(q)).toContain("entschieden, in Umsetzung 34");
  });
});
