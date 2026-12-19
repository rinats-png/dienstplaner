/* ==========================================================================
   INTELLIGENCE — F8 Schichtmodell-Analyse: Rechnung, Bewertungstext, Zugang, Fakten für die Attrappe

   Drei Ebenen ohne Personen im Ergebnis, Kleingruppen-Schutz, nur Leitung im höchsten Tarif. Fester Tag, keine Uhr.

   Aufruf: npx vitest run pruefungen/intelligence-schichtmodell.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { schichtmodellAnalyse, schichtmodellAnalyseFuer } from "../server/lib/schichtmodell-analyse.mjs";
import { schichtmodellFaktenquelle } from "../server/lib/intelligence/funktionen/schichtmodell-fakten.mjs";
import { funktionEintrag, rolleDarf } from "../server/lib/intelligence/positivliste.mjs";

const HEUTE = "2026-11-16";
const JETZT = new Date("2026-11-16T10:00:00Z");
const da = (id, start, ende, n) => ({ id, kurz: id, name: `Dienst${id}`, start, ende, pause: 30, mindest: { mo_do: n, fr: n, sa: n, so: n } });

function betrieb({ je = 6, folge = ["F", "F", "S", "S", "-", "-", "-"], mindest = 2, extra = {} } = {}) {
  const einheiten = ["e1", "e2", "e3"].map((id, i) => ({ id, name: `Gruppe ${id}`, versatzTage: i * 2 }));
  const personen = einheiten.flatMap((e) => Array.from({ length: je }, (_, i) => ({ id: `${e.id}p${i}`, vorname: `Vorname${i}`,
    nachname: `Nachname${i}`, wochenstunden: 38, rolle: "mitarbeiter", qualifikationen: [],
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e.id }], bereich: e.id })));
  return { id: "m1", name: "Haus Weide", bundesland: "HB", tarif: "enterprise", anker: "2026-01-05", zyklus: { tage: folge }, einheiten, personen,
    qualifikationen: [], dienstarten: [da("F", "06:00", "14:00", mindest), da("S", "14:00", "22:00", mindest), da("N", "22:00", "06:00", 0)],
    abweichungen: {}, abwesenheiten: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, ...extra };
}
const analyse = (o) => schichtmodellAnalyse(betrieb(o), { stichtag: HEUTE });

describe("F8 Rechnung und Bewertungstext", () => {
  it("drei Ebenen mit Zuständen und Kennzahlen, ohne Personen und ohne Wertung", () => {
    const r = analyse();
    expect(r.ok).toBe(true);
    expect(r.zustaende).toContain("regelkonform");
    expect(r.ebenen.legalitaet.ruhezeitVerletzungen).toBe(0);
    expect(r.ebenen.machbarkeit.deckungsgrad).toBeGreaterThan(0);
    expect(r.ebenen.robustheit.unterdecktBei3Ausfaellen).toBeGreaterThanOrEqual(r.ebenen.robustheit.unterdecktBei1Ausfaellen);
    expect(r.bewertung.join(" ")).toMatch(/Legalität: regelkonform.*Machbarkeit: Deckungsgrad.*Robustheit:.*Wechselbelastung:/s);
    expect(JSON.stringify(r)).not.toMatch(/Vorname|Nachname|e1p0|Gruppe e|\bgut\b|schlecht|€/);
  });

  it("Wechsel unter der Ruhezeit, auch über das Zyklusende", () => {
    const r = analyse({ folge: ["F", "-", "-", "S"] });
    expect(r.ebenen.legalitaet.ruhezeitVerletzungen).toBe(1);
    expect(r.zustaende).toEqual(expect.arrayContaining(["Regelbefunde", "hohe Wechselbelastung"]));
    expect(r.bewertung[0]).toContain("1 Wechsel unter der Ruhezeit");
  });

  it("zu wenig Kräfte: rechnerisch unterdeckt; knapp: geringe Reserve", () => {
    expect(analyse({ mindest: 9 }).zustaende).toContain("rechnerisch unterdeckt");
    const knapp = analyse({ je: 5, folge: ["F", "S", "-"], mindest: 5 });
    expect(knapp.ebenen.machbarkeit.unterdeckteDienste).toBe(0);
    expect(knapp.zustaende).toContain("geringe Reserve");
  });

  it("unter der Mindestgruppe keine Zahlen aus dem Personalbestand", () => {
    const r = analyse({ je: 1 });
    expect([r.ebenen.machbarkeit, r.ebenen.robustheit]).toEqual([null, null]);
    expect(r.bewertung.join(" ")).toContain("zu klein");
  });

  it("Qualifikation weniger Personen wird nicht ausgewiesen", () => {
    const m = betrieb();
    m.dienstarten[0].mindestQual = { q1: 1 };
    m.qualifikationen = [{ id: "q1", name: "Fachkraft" }];
    m.personen[0].qualifikationen = ["q1"];
    const b = schichtmodellAnalyse(m, { stichtag: HEUTE }).ebenen.machbarkeit;
    expect([b.qualifikationenNichtAusgewiesen, b.fehlendeQualifikationsSlots]).toEqual([1, 0]);
  });

  it("ohne Folge keine Aussage; die Eingabe bleibt unverändert", () => {
    expect(analyse({ folge: ["-", "-"] })).toEqual({ ok: false, grund: "kein-zyklus" });
    const m = betrieb(), vorher = JSON.stringify(m);
    schichtmodellAnalyse(m, { stichtag: HEUTE });
    expect(JSON.stringify(m)).toBe(vorher);
  });
});

describe("F8 Zugang und Fakten", () => {
  const fuer = (sitzung, m = betrieb()) => schichtmodellAnalyseFuer({ m, sitzung: { mandant: 0, person: "x", ...sitzung }, jetzt: JETZT });

  it("nur Leitung, nie Demo oder Sicherungszugang", () => {
    expect(fuer({ rolle: "leitung" }).ok).toBe(true);
    for (const s of [{ rolle: "planer" }, { rolle: "subplaner" }, { rolle: "betriebsrat" }, { rolle: "mitarbeiter" }, { rolle: "betreiber" },
      { rolle: "leitung", demo: true }, { rolle: "leitung", nurSicherung: true }]) expect(fuer(s)).toEqual({ ok: false, grund: "keine-berechtigung" });
    const f8 = funktionEintrag("F8");
    expect([rolleDarf(f8, "leitung"), rolleDarf(f8, "planer")]).toEqual([true, false]);
  });

  it("nur im höchsten Tarif", () => {
    for (const tarif of ["basis", "pro", undefined]) expect(fuer({ rolle: "leitung" }, betrieb({ extra: { tarif } }))).toEqual({ ok: false, grund: "tarif" });
  });

  it("Faktenquelle: nur Zahlen, keine Person; fremde Funktion und kleiner Tarif leer", () => {
    const quelle = schichtmodellFaktenquelle(() => HEUTE);
    const fakten = quelle({ funktion: "F8", sicht: betrieb() });
    expect(fakten.length).toBeGreaterThan(5);
    for (const f of fakten) expect([f.feld, typeof f.wert]).toEqual(["kennzahl.wert", "number"]);
    expect(JSON.stringify(fakten)).not.toMatch(/Vorname|Nachname|e1p|Haus Weide/);
    expect(quelle({ funktion: "F10", sicht: betrieb() })).toEqual([]);
    expect(quelle({ funktion: "F8", sicht: betrieb({ extra: { tarif: "pro" } }) })).toEqual([]);
  });
});
