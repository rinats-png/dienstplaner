/* ==========================================================================
   WP-19.7 — Leistung und Gleichheit des Prüfers „zweites Paar fehlt“ (GD-B2, Review-Auflage A3). Nur synthetische Daten.
   1. Der Prüfer (zweitesPaarFehltPruefer) liefert für jeden Eintrag dasselbe wie die Regel des Stempelns (zweitesPaar „start“).
   2. Er bestimmt den Plandienst einmal je Eintrag und liest die Abwesenheiten je Person: offenePunkte über 500 Personen x 30 Tage
      (15000 Stempel, 2000 Abwesenheiten) mit Prüfer liegt nahe an der Zeit ohne Prüfer (Messung vorher 807 ms, nachher ~35 ms);
      die Schranke ist weit (kein flakiger Test) und trennt dennoch die alte Rechnung (> 700 ms) sicher davon.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { offenePunkte } from "../server/lib/monatsabschluss.mjs";
import { zweitesPaarFehltPruefer, zweitesPaar } from "../server/lib/modul-stempelabschnitt.mjs";

function bau(personen, abw, { modul = true, geteilt = true } = {}) {
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const GET = { id: "G", name: "Geteilt", start: "07:00", ende: "11:00", ...(geteilt ? { zweiterAbschnitt: { start: "16:00", ende: "20:00" } } : {}) };
  const NACHT = { id: "N", name: "Nacht geteilt", start: "20:00", ende: "23:00", ...(geteilt ? { zweiterAbschnitt: { start: "01:00", ende: "05:00" } } : {}) };
  const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };
  const ps = Array.from({ length: personen }, (_, i) => ({ id: `p${i}`, vorname: "V", nachname: `N${i}`, rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
    wochenstunden: 40, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }));
  const tage = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
  const abweichungen = {}, einstempeln = {}, erfassung = {};
  const MARKEN = ["START_FEHLT", "START_VERALTET", "KONFLIKT", "DAUER_NULL", "OFFLINE_ERFASST"];
  const art = { vollstaendig: 0, marke: 0, endeDatum: 0, ueberLuecke: 0, nacht: 0 };
  for (const p of ps) for (const d of tage) {
    const r = rnd();
    abweichungen[`${p.id}|${d}`] = r < 0.65 ? "G" : r < 0.8 ? "N" : "F";
    const e = { start: "07:00", ende: "11:00", startAm: `${d}T06:00:00Z`, endeAm: `${d}T10:00:00Z` };
    const v = rnd();
    if (abweichungen[`${p.id}|${d}`] === "N") {                                    // Nachtdienst über Mitternacht, geteilt
      Object.assign(e, { start: "20:00", ende: "23:00" });
      if (v < 0.3) { e.ende = "03:00"; e.endeDatum = `2026-12-${String(1 + Math.floor(rnd() * 20)).padStart(2, "0")}`; art.endeDatum++; }   // Ende am Folgetag
      art.nacht++;
    } else if (v < 0.15) { e.markierungen = [MARKEN[Math.floor(rnd() * MARKEN.length)]]; art.marke++; }
    else if (v < 0.3) { e.ende = "17:00"; art.ueberLuecke++; }                       // ein Paar über die Lücke 11–16 Uhr
    else if (v < 0.33) { e.ende = "02:00"; e.endeDatum = `2026-12-${String(1 + Math.floor(rnd() * 20)).padStart(2, "0")}`; art.endeDatum++; }
    else if (v < 0.4) { e.endeDatum = d; art.endeDatum++; }                          // Kennung des Endetags gesetzt, derselbe Tag (nicht über die Lücke)
    else art.vollstaendig++;
    if (rnd() < 0.15) e.abschnitt2 = { start: "16:00", ende: "20:00" };
    einstempeln[`${p.id}|${d}`] = e;
    erfassung[`${p.id}|${d}`] = { start: e.start, ende: e.ende, bestaetigt: true, grund: "" };
  }
  const abwesenheiten = Array.from({ length: abw }, (_, i) => { const p = Math.floor(rnd() * personen), d = Math.floor(rnd() * 28) + 1;
    return { id: `a${i}`, personId: `p${p}`, von: `2026-11-${String(d).padStart(2, "0")}`, bis: `2026-11-${String(d + 2).padStart(2, "0")}`, art: "urlaub" }; });
  return { id: "m1", name: "B", status: "aktiv", tarif: "pro", branche: "klinik", pakete: ["klinik"],
    einstellungen: { ruhezeit: 11, maxFolge: 6, ...(modul ? { branchenmodule: { geteilterdienst: { an: true } } } : {}) },
    einheiten: [{ id: "e1", name: "S1", versatzTage: 0 }], standorte: [], dienstarten: [GET, FRUEH, NACHT], zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05",
    personen: ps, abweichungen, abwesenheiten, einstempeln, erfassung, qualifikationen: [], kompetenzen: [], betriebsmittel: [], _art: art };
}

describe("GD-B2 Prüfer: Gleichheit mit der Regel des Stempelns", () => {
  it("für jeden Eintrag dasselbe wie zweitesPaar(…, „start“) — mit Abwesenheiten, Abweichungen und vorhandenem zweiten Paar", () => {
    const m = bau(60, 300);
    const f = zweitesPaarFehltPruefer(m);
    let n = 0, ja = 0;
    for (const [k, e] of Object.entries(m.einstempeln)) {
      const [pid, datum] = k.split("|");
      const soll = zweitesPaar(m, m.personen.find((x) => x.id === pid), datum, e, "start") === "start";
      expect(f(k, e), k).toBe(soll);
      n++; if (soll) ja++;
    }
    expect(n).toBe(1800);
    expect(ja, "es gibt Fälle mit und ohne").toBeGreaterThan(300);
    expect(ja).toBeLessThan(n);
    /* jede Ausschlussart kommt vor (sonst fiele ihre Streichung im Prüfer nicht auf) */
    for (const [name, anzahl] of Object.entries(m._art)) expect(anzahl, name).toBeGreaterThan(30);
  });
  it("kein Prüfer ohne wirkendes Modul und ohne geteilte Dienstart (früh abgebrochen)", () => {
    expect(zweitesPaarFehltPruefer(bau(3, 0, { modul: false }))).toBeNull();
    expect(zweitesPaarFehltPruefer(bau(3, 0, { geteilt: false }))).toBeNull();
  });
});

describe("GD-B2 Prüfer: Leistung", () => {
  const med = (fn, n = 3) => { const t = []; for (let i = 0; i < n; i++) { const a = performance.now(); fn(); t.push(performance.now() - a); } return t.sort((x, y) => x - y)[Math.floor(n / 2)]; };
  it("offenePunkte mit Prüfer über 500 Personen x 30 Tage, 2000 Abwesenheiten: weit unter der alten Rechnung, gleiche Zahl wie das Stempeln", () => {
    const m = bau(500, 2000);
    const mit = med(() => offenePunkte(m, "2026-11", { zweitesPaarFehlt: zweitesPaarFehltPruefer(m) }));
    const r = offenePunkte(m, "2026-11", { zweitesPaarFehlt: zweitesPaarFehltPruefer(m) });
    const schonOffen = (e) => (e.markierungen || []).some((x) => ["KONFLIKT", "START_VERALTET", "START_FEHLT"].includes(x));   // zählt auch ohne Prüfer
    const soll = Object.entries(m.einstempeln).filter(([k, e]) => { const [pid, d] = k.split("|"); return schonOffen(e) || zweitesPaar(m, m.personen.find((x) => x.id === pid), d, e, "start") === "start"; }).length;
    expect(r.offeneStempel).toBe(soll);
    expect(mit, `mit Prüfer ${Math.round(mit)} ms`).toBeLessThan(400);
  });
});
