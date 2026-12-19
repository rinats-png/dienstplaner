/* ==========================================================================
   AUSFALL-VORSCHLAG — FOLGEPRÜFUNG (Punkt 10 im Kopf von server/lib/intelligence/funktionen/ausfallvorschlag.mjs)

   „Direkt zulässig“ prüfte nur den Ausfalltag. Wer dort einspringt, kann an den Tagen danach eine Regel verletzen, die am Ausfalltag
   noch niemand sieht (Dienste in Folge mit den schon geplanten Diensten, Nachtdienste in Folge, § 11 ArbZG). Geprüft über den echten
   serverseitigen Kern (ausfallVorschlag) mit erfundenen Daten:
   1. Dienste in Folge: wer nach dem Ausfalltag schon sechs Dienste hat (Grenze 6), ist kein direkter Kandidat mehr, sondern steht unter
      „nahe“ mit der Regelkennung, ohne Spielraum in Minuten. Wer nur fünf hat, bleibt direkt.
   2. Nachtdienste in Folge: wer nach dem Ausfalltag schon vier Nächte hat (Grenze 4), ebenso.
   3. Tauschkette: ein Schritt, der an Folgetagen eine Regel verletzte, ergibt keinen Weg.
   4. Die Prüfung ist dieselbe wie im Planer (folgeVorwaerts, planbefundeNeu); nichts wird geschrieben; keine Angaben über Abwesenheit.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { ausfallVorschlag, folgeHinderung } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { ersatzKandidaten } from "../server/lib/engine/ersatzfakten.mjs";
import { folgeVorwaerts } from "../server/lib/engine/einsatz.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";
import { bestand, S } from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
/* Montag: die Folgetage Dienstag bis Samstag berühren keinen Sonntag (die Sonntagsregeln prüft der Planer-Kern an eigener Stelle). */
const TAG = "2026-11-09";
const T = (n) => addDays(TAG, n);
const P = (id, vn, nn, extra = {}) => ({ id, vorname: vn, nachname: nn, rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, imSchichtdienst: true,
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (personen, abweichungen) => ({
  id: "m1", name: "Testheim", einheiten: [{ id: "e1", name: "Station" }], bundesland: "HB",
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, qualifikationen: [],
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
  personen: [P("l1", "Lena", "Brandt", { rolle: "leitung", imSchichtdienst: false }), ...personen],
  abweichungen, abwesenheiten: [], krankmeldungen: [], klaerung: [], notizen: {},
});
const tage = (pid, dienst, von, bis) => Object.fromEntries(Array.from({ length: bis - von + 1 }, (_, i) => [`${pid}|${T(von + i)}`, dienst]));
const ruf = async (b, personId = "x1") => (await ausfallVorschlag({ ausgeschlossenAm: () => [], sitzung: S.leitung, anfrage: { ausfaelle: [{ personId, von: TAG }] }, heute: HEUTE,
  ladeBestand: vi.fn(async () => bestand(b)), schalter: AN, funktionenFreigegeben: ["F3"] })).ergebnisse[0];

describe("1. Dienste in Folge an den Tagen nach dem Ausfall", () => {
  /* x1 fällt am Montag aus (Früh). f6 hat Dienstag bis Sonntag schon sechs Frühdienste, f5 Dienstag bis Samstag fünf, j1 ist frei. */
  const b = () => betrieb([P("x1", "Xaver", "Ausfall"), P("f6", "Frieda", "Sechs"), P("f5", "Fritz", "Fuenf"), P("j1", "Jana", "Frei")],
    { [`x1|${TAG}`]: "F", ...tage("f6", "F", 1, 6), ...tage("f5", "F", 1, 5) });

  it("am Ausfalltag selbst sieht die Einsatzprüfung nichts: alle drei gelten dort als zulässig", () => {
    const m = b();
    const gedacht = { ...m, abwesenheiten: [{ id: "g", personId: "x1", art: "abwesend", von: TAG, bis: TAG }] };
    const k = mitTagesdatum(HEUTE, () => ersatzKandidaten(gedacht, TAG, "F"));
    expect(k.direkt.map((c) => c.personId).sort()).toEqual(["f5", "f6", "j1"]);
  });
  it("sechs Dienste danach: nicht mehr direkt, sondern unter „nahe“ mit der Regel, ohne Spielraum in Minuten; fünf danach bleibt direkt", async () => {
    const r = await ruf(b());
    expect(r.status).toBe("ok");
    expect(r.direkt.map((k) => k.personId).sort()).toEqual(["f5", "j1"]);
    expect(r.nahe).toEqual([{ personId: "f6", name: "Frieda Sechs", punkte: expect.any(Number), hinderung: "folge", spielraumMin: null, ruheIstMin: null }]);
    expect(r.wege).toEqual([]);
    expect(r.abweichung).toBeNull();
  });
  it("dieselbe Prüfung wie der Planer: folgeHinderung meldet genau, was folgeVorwaerts meldet", () => {
    const m = b();
    const gedacht = { ...m, abwesenheiten: [{ id: "g", personId: "x1", art: "abwesend", von: TAG, bis: TAG }] };
    const da = m.dienstarten[0], person = (id) => m.personen.find((p) => p.id === id);
    mitTagesdatum(HEUTE, () => {
      expect(folgeVorwaerts(gedacht, person("f6"), TAG, da, () => true)).not.toBeNull();
      expect(folgeHinderung(gedacht, person("f6"), TAG, da)).toBe("folge");
      expect(folgeVorwaerts(gedacht, person("f5"), TAG, da, () => true)).toBeNull();
      expect(folgeHinderung(gedacht, person("f5"), TAG, da)).toBeNull();
      expect(folgeHinderung(gedacht, person("j1"), TAG, da)).toBeNull();
    });
  });
  it("nicht prüfbar gilt als Hindernis (fail closed)", () => {
    expect(folgeHinderung(null, { id: "j1" }, TAG, { id: "F" })).toBe("nichtPruefbar");
  });
  it("nichts wird geschrieben; die Ausgabe nennt keine Abwesenheit und keinen Grund", async () => {
    const m = b(), vorher = structuredClone(m);
    const r = await ruf(m);
    expect(m).toEqual(vorher);
    expect(JSON.stringify(r).toLowerCase()).not.toMatch(/abwesen|krank|urlaub|grund|notiz/);
  });
});

describe("2. Nachtdienste in Folge an den Tagen nach dem Ausfall", () => {
  it("vier Nächte danach (Grenze 4): kein direkter Kandidat, Regel „nachtfolge“; drei Nächte danach bleibt direkt", async () => {
    const b = betrieb([P("x1", "Xaver", "Ausfall"), P("n4", "Nora", "Vier"), P("n3", "Nils", "Drei")],
      { [`x1|${TAG}`]: "N", ...tage("n4", "N", 1, 4), ...tage("n3", "N", 1, 3) });
    const r = await ruf(b);
    expect(r.dienst.id).toBe("N");
    expect(r.direkt.map((k) => k.personId)).toEqual(["n3"]);
    expect(r.nahe.map((k) => [k.personId, k.hinderung, k.spielraumMin])).toEqual([["n4", "nachtfolge", null]]);
  });
});

describe("3. Tauschkette mit Folgeprüfung", () => {
  /* x1 fällt am Montag aus (Früh). a1 hat dort Spät und kann Früh übernehmen; b1 hatte am Sonntag Spät (Früh wäre Ruhe 8 h) und könnte
     den Spätdienst von a1 übernehmen. */
  const kette = (mehr = {}) => betrieb([P("x1", "Xaver", "Ausfall"), P("a1", "Anna", "Tausch"), P("b1", "Bert", "Spaet")],
    { [`x1|${TAG}`]: "F", [`a1|${TAG}`]: "S", [`b1|${T(-1)}`]: "S", ...mehr });
  it("ohne Folgeverstoß: die Kette steht", async () => {
    const r = await ruf(kette());
    expect(r.direkt).toEqual([]);
    expect(r.wege.map((w) => w.schritte.map((s) => [s.personId, s.uebernimmt.id]))).toEqual([[["a1", "F"], ["b1", "S"]]]);
    expect(r.abweichung).toBeNull();
  });
  it("b1 hat danach schon sechs Dienste: der zweite Schritt verletzte die Folgegrenze — kein Weg, die Aussage „nicht lösbar ohne Regelabweichung“", async () => {
    const r = await ruf(kette(tage("b1", "S", 1, 6)));
    expect(r.direkt).toEqual([]);
    expect(r.wege).toEqual([]);
    expect(r.abweichung).toMatchObject({ aussage: "nicht_loesbar_ohne_regelabweichung" });
  });
});
