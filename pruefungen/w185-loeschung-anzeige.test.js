/* ==========================================================================
   W185 (Koordinator, vor einer Aktivierung von F23 (a)): Das Verlaufsereignis `loeschung` (standortloeschung.mjs,
   standortLoeschen) erscheint in der Monatsabschluss-Oberfläche nicht als „abgeschlossen … — grund“, sondern als
   datensparsamer Text „Ortsangaben nach Aufbewahrungsfrist gelöscht (TT.MM.JJJJ)“. Kein Ortswert, kein Freitext des
   Ereignisses, kein Systemname, keine Prüfsumme. Die übrigen Ereignisse unverändert.
   Die Änderung an der gepinnten Datei steht im Nachtrag pruefungen/w185-nachtrag.mjs; die Rückrechnung ergibt die
   Datei vor W185 byte-gleich.
   Nur synthetische Daten; feste Zeitpunkte als Argumente, keine Uhr gelesen.
   ========================================================================== */
// zeit-ok: nur feste Zeitpunkte als Argumente, keine Uhr gelesen
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { readFileSync } from "node:fs";
import { blobKennung, basisAusVerlauf } from "./hilfen/git-blob.mjs";
import { renderToStaticMarkup } from "react-dom/server";
import { abschliessen } from "../server/lib/monatsabschluss.mjs";
import { raeumen } from "../server/lib/standortloeschung.mjs";
import { Monatsabschluss } from "../src/ansichten/monatsabschluss.jsx";
import { W185_DATEI, W185_BASIS, W185_BASIS_BLOB, ohneW185Loeschung } from "./w185-nachtrag.mjs";
import { ohneUngeprueftKennzeichnung } from "./ist-ungeprueft-nachtrag.mjs";   // 14.12.: Kennzeichnung ungeprüfter Ist-Zeiten, zuerst zurückgerechnet
import { ohneW205 } from "./w205-nachtrag.mjs";
import { ohneNutzerablaeufe2 } from "./nutzerablaeufe-2-nachtrag.mjs";   // 17.12.: Verlauf des Monats nennt Ereignis und Person (Kommentar dort), zuerst zurückgerechnet
import { ohneGdB3 } from "./wp19-gdb3-nachtrag.mjs";
import { ohneW15bAusnahmeGrund } from "./w15b-ausnahme-grund-nachtrag.mjs";
import { ohneW8aMonatsabschluss } from "./w8a-monatsabschluss-nachtrag.mjs";
import { ohneW70Nachtrag } from "./w70-nachtrag.mjs";   // W70: Doppel-Submit-Sperre in monatsabschluss.jsx
import { ohneCr425LandscapePolish } from "./cr425-landscape-polish-nachtrag.mjs";   // CR425-LANDSCAPE-POLISH: kein (Revision undefined)
import { ohneLohnVarianteC } from "./lohn-variante-c-nachtrag.mjs";   // Variante C (01.01.2027): Anzeige der festgeschriebenen Regel

const JETZT = new Date("2026-11-05T09:00:00.000Z");
const HEUTE = "2027-02-15";
const ORTWERT = "Probeort-Ost-W185";
const TEXT = "Ortsangaben nach Aufbewahrungsfrist gelöscht (15.02.2027)";
const betrieb = () => ({ id: "m1", personen: [
  { id: "p1", vorname: "Testperson", nachname: "Eins", personalnummer: "4711", rolle: "mitarbeiter" },
  { id: "l3", vorname: "Testperson", nachname: "Leitung", personalnummer: "9999", rolle: "leitung" }],
dienstarten: [], abweichungen: {}, aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
einstempeln: { "p1|2026-10-28": { start: "06:00", startAm: "x", ende: "13:00", endeAm: "y", ortStart: ORTWERT,
  geoStart: { status: "INNERHALB", entfernungM: 43 }, geprueftStart: true } },
erfassung: { "p1|2026-10-28": { start: "06:00", ende: "13:00", bestaetigt: false } } });
const sitz = (m) => ({ rolle: "leitung", mandant: m, person: m.personen.find((p) => p.id === "l3") });
const zeige = (m) => renderToStaticMarkup(h(Monatsabschluss, { sitz: sitz(m), ym: "2026-10", akt: { lohnexportBestaetigen: () => {} } }));

function geloescht() {
  const ab = abschliessen(betrieb(), { monat: "2026-10", trotzPrueffaellen: true }, { personId: "l3", name: "Leitung", rolle: "leitung" }, JETZT, "ma-1", "2026-11-05");
  if ("status" in ab) throw new Error(ab.grund);
  const m = raeumen(ab.mandant, HEUTE, { standortKontrolliert: true }).mandant;
  expect(m.monatsabschluss["2026-10"].verlauf.map((x) => x.art)).toEqual(["abschluss", "loeschung"]);   // Vorbedingung
  return m;
}

describe("W185: Anzeige des Verlaufsereignisses `loeschung`", () => {
  it("datensparsamer Text mit Datum; nicht als „abgeschlossen“, ohne Freitext, Systemname, Prüfsumme oder Ortswert", () => {
    const m = geloescht();
    const html = zeige(m);
    expect(html.split(TEXT)).toHaveLength(2);
    const ev = m.monatsabschluss["2026-10"].verlauf[1];
    for (const w of [ORTWERT, "entfernungM", "INNERHALB", ev.grund, ev.wer.name, ev.abdruck, ev.ergebnis, "Prüfsumme"])
      expect(html).not.toContain(w);
    /* Das Abschlussereignis bleibt, wie es war: genau eine Zeile „abgeschlossen <Zeitpunkt>“. */
    expect(html.match(/>abgeschlossen \d\d\.\d\d\.\d{4}/g)).toHaveLength(1);
  });

  it("auch ein Ereignis mit fremdem Freitext zeigt nur den festen Text", () => {
    const m = geloescht();
    const e = m.monatsabschluss["2026-10"];
    const fremd = { ...m, monatsabschluss: { "2026-10": { ...e, verlauf: [e.verlauf[0], { ...e.verlauf[1], grund: `Ort ${ORTWERT}`,
      wer: { personId: null, name: ORTWERT, rolle: "system" } }] } } };
    const html = zeige(fremd);
    expect(html).toContain(TEXT);
    expect(html).not.toContain(ORTWERT);
  });

  it("ohne Ereignis `loeschung`: Ausgabe wie vor W185", () => {
    const ab = abschliessen(betrieb(), { monat: "2026-10", trotzPrueffaellen: true }, { personId: "l3", name: "Leitung", rolle: "leitung" }, JETZT, "ma-1", "2026-11-05");
    expect(zeige(ab.mandant)).not.toContain("Ortsangaben");
  });

  it("Nachtrag: die Rückrechnung ergibt die gepinnte Datei vor W185 byte-gleich", () => {
    const jetzt = readFileSync(new URL(`../${W185_DATEI}`, import.meta.url), "utf8");
    const rueck = ohneW185Loeschung(W185_DATEI, ohneW205(W185_DATEI, ohneGdB3(W185_DATEI, ohneUngeprueftKennzeichnung(W185_DATEI, ohneNutzerablaeufe2(W185_DATEI, ohneW15bAusnahmeGrund(W185_DATEI, ohneW8aMonatsabschluss(W185_DATEI, ohneW70Nachtrag(W185_DATEI, ohneCr425LandscapePolish(W185_DATEI, ohneLohnVarianteC(W185_DATEI, jetzt))))))))));   // W15-B, GD-B3, W205 und Variante C davor zurückgerechnet
    expect(blobKennung(rueck)).toBe(W185_BASIS_BLOB);                            // byte-gleich, ohne Verlauf prüfbar
    const basis = basisAusVerlauf(W185_BASIS, W185_DATEI);                        // mit Verlauf zusätzlich: Pin = Basis
    if (basis !== null) { expect(blobKennung(basis)).toBe(W185_BASIS_BLOB); expect(rueck).toBe(basis); }
    expect(ohneW185Loeschung("src/anders.jsx", "x")).toBe("x");
  });
});
