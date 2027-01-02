/* ==========================================================================
   P27-W14 — Referenzbetrieb (100 % lösbar), fail-closed Planungsreife &
   alle 5 VERBESSERN_WEGE über den echten Handler (server/funktionen/daten.mjs).

   Nur synthetische Daten, feste Uhr (vi.useFakeTimers, nur Date), 0 Netz,
   0 Regelaufweichung. Der Planer (PLANER_AN) bleibt ungemockt; nur der
   Rechenpool läuft über rechenpoolImFaden im Prüfprozess.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { planungsreife, vorschlagErlaubt } from "../server/lib/engine/planungsreife.mjs";
import { planerEinstieg, PLANER_AN } from "../server/lib/engine/planer.mjs";
import { planVerbessern } from "../server/lib/engine/planer-verbessern.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { hindernisBefunde, folgeVorwaerts, planbefundeNeu, ersatzZaehlen, ersatzVorschlaege, stufeRang } from "../server/lib/engine/einsatz.mjs";
import { pruefen, nachtfolgeBefunde } from "../server/lib/engine/befunde.mjs";
import { maxFolgeLage, maxNachtFolgeLage, ruhezeitReifeLage, pad } from "../server/lib/regelwerk.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { VERBESSERN_WEGE } from "../server/lib/planer-verbessern-aktion.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { nachAuftrag } from "./hilfen/planer-auftrag-pruefung.mjs";

vi.mock("../server/lib/planer-rechenpool.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  const h = await import("./hilfen/planer-auftrag-pruefung.mjs");
  return { ...o, rechenpoolErzeugen: (e) => h.rechenpoolImFaden(e) };
});

const REF_HEUTE = "2026-12-20";
const REF_YM = "2027-02";
const REF_VON = "2027-02-01";
const REF_BIS = "2027-02-28";
const REF_TAGE = Array.from({ length: 28 }, (_, i) => `${REF_YM}-${pad(i + 1)}`);
const REF_OPT = { von: REF_VON, bis: REF_BIS, heute: REF_HEUTE };

const T0 = "2026-11-27T10:00:00.000Z";
const VERB_YM = "2026-12";
const VERB_HEUTE = "2026-11-27";
const WIRT = "127.0.0.1:3000";
const STEMPEL = { am: T0, vonRolle: "leitung", vonPerson: "zl1" };
const KI_AUTO = Object.freeze({
  betrieb: { an: true, ...STEMPEL },
  betriebsratFrage: { antwort: "nein", ...STEMPEL },
  pause: { aktiv: false, nr: 1, ...STEMPEL },
  planerSchalter: { an: true, ...STEMPEL },
  planerModus: { modus: "automatisch", ...STEMPEL },
});

const tiefEinfrieren = (x) => {
  if (x && typeof x === "object" && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) tiefEinfrieren(v);
  }
  return x;
};
const kopie = (x) => structuredClone(x);

/**
 * Kleiner, nachweislich 100 % lösbarer Referenzbetrieb (12 MA: 4 FK + 8 NF,
 * 28 Tage, F=3/S=2/N=2 mit je 1 FK => 196 Schichten).
 * Zyklus FK (Länge 4): F, S, N, -  (jede Schicht 1 FK, >= 24 h Ruhe, Folge <= 3)
 * Zyklus NF (Länge 8): F, F, S, N, -, -, -, -  (2 F, 1 S, 1 N, >= 16 h Ruhe, Folge <= 4)
 */
function baueReferenzbetrieb() {
  const fkPat = ["F", "S", "N", "-"];
  const nfPat = ["F", "F", "S", "N", "-", "-", "-", "-"];
  const personen = [];
  const muster = {};

  for (let i = 0; i < 4; i++) {
    const id = `ref-fk-${i + 1}`;
    personen.push({
      id, vorname: "Test", nachname: `FK${i + 1}`, bereich: "e1",
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
      eintritt: "2024-01-01", austritt: null, wochenstunden: 40,
      qualifikationen: ["fk"], imSchichtdienst: true, status: "aktiv", rolle: "mitarbeiter",
    });
    for (let d = 0; d < REF_TAGE.length; d++) {
      const sh = fkPat[(d + i) % fkPat.length];
      if (sh !== "-") muster[`${id}|${REF_TAGE[d]}`] = sh;
    }
  }
  for (let i = 0; i < 8; i++) {
    const id = `ref-nf-${i + 1}`;
    personen.push({
      id, vorname: "Test", nachname: `NF${i + 1}`, bereich: "e1",
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
      eintritt: "2024-01-01", austritt: null, wochenstunden: 40,
      qualifikationen: [], imSchichtdienst: true, status: "aktiv", rolle: "mitarbeiter",
    });
    for (let d = 0; d < REF_TAGE.length; d++) {
      const sh = nfPat[(d + i) % nfPat.length];
      if (sh !== "-") muster[`${id}|${REF_TAGE[d]}`] = sh;
    }
  }

  const m = {
    id: "ref-p27-w14-12", name: "Referenzbetrieb 12 MA", bundesland: "HE",
    einheiten: [{ id: "e1", name: "Einheit 1" }],
    personen,
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 3, fr: 3, sa: 3, so: 3 }, mindestQual: { fk: 1 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 }, mindestQual: { fk: 1 } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 }, mindestQual: { fk: 1 } },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft", fachkraft: true }],
    abwesenheiten: [], abweichungen: {}, freigaben: {}, vorgaben: [], wuensche: [],
    einstellungen: {
      planFreigabe: true,
      wochenstunden: 40,
      sollWochenstunden: 40,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      maxTagesstunden: 10,
      pausen: { ab6h: 30, ab9h: 45 },
      kiSteuerung: kopie(KI_AUTO),
    },
  };
  return { m, muster };
}

/** Verifiziert einen Plan gegen Besetzung, Qualifikation und harte ArbZG-/Muss-Prüfungen. */
function pruefePlan(m, abw, tage = REF_TAGE, ym = REF_YM) {
  const stand = { ...m, abweichungen: abw };
  const budget = neuesVorgabenBudget();
  const pMap = new Map(m.personen.map((p) => [p.id, p]));
  const daMap = new Map(m.dienstarten.map((d) => [d.id, d]));
  const ohneAb = { ...abw };
  let gesetz = 0, muss = 0, vorw = 0, pf = 0, geprueft = 0;

  for (const [k, did] of Object.entries(abw)) {
    if (did === "-") continue;
    const sep = k.lastIndexOf("|");
    const pid = k.slice(0, sep), d = k.slice(sep + 1);
    if (!d.startsWith(ym)) continue;
    geprueft++;
    const p = pMap.get(pid), da = daMap.get(did);
    delete ohneAb[k];
    const ohne = { ...stand, abweichungen: ohneAb };
    for (const b of hindernisBefunde(ohne, p, d, da, { vorgabenBudget: budget, vorgabenAutomatisch: true })) {
      if (b.stufe === "recht") gesetz++;
      else if (stufeRang(b.stufe) >= 2) muss++;
    }
    if (folgeVorwaerts(ohne, p, d, da, () => true, stand)) vorw++;
    if (planbefundeNeu(ohne, p, d, da, () => true, stand)) pf++;
    ohneAb[k] = did;
  }

  let soll = 0, fehl = 0, qualFehl = 0;
  for (const d of tage) {
    const bes = besetzung(stand, d);
    for (const da of m.dienstarten) {
      soll += bes[da.id].soll;
      if (bes[da.id].diff < 0) fehl += -bes[da.id].diff;
      if (bes[da.id].qualFehlt) qualFehl++;
    }
  }
  const befunde = pruefen(stand, tage[0], tage[tage.length - 1]);
  const harteArbzg = befunde.filter((b) =>
    ["ruhezeit", "pause", "tagesgrenze", "ersatzruhe"].includes(b.art) && b.schwere !== "hinweis"
  );
  return { soll, fehl, qualFehl, gesetz, muss, vorw, pf, geprueft, harteArbzg };
}

/* ==========================================================================
   1. Nachweislich 100 % lösbarer Referenzbetrieb
   ========================================================================== */
describe("1. Referenzbetrieb (12 MA, 196 Schichten, 0 ArbZG-Verstöße)", () => {
  it("PLANER_AN ist aktiv und der Referenzbetrieb ist planungsreif", () => {
    expect(PLANER_AN).toBe(true);
    const { m } = baueReferenzbetrieb();
    const reife = planungsreife(m, REF_OPT);
    expect(reife).toMatchObject({ urteil: "bereit", bereit: true, luecken: [], gruende: [] });
    expect(reife.zaehler).toMatchObject({ personen: 12, dienstarten: 3, tage: 28, monate: 1 });
  });

  it("Musterlösung deckt 100 % (196/196) ohne Gesetz-, Muss- oder ArbZG-Verstöße", () => {
    const { m, muster } = baueReferenzbetrieb();
    expect(Object.keys(muster).length).toBe(196);
    const v = mitTagesdatum(REF_HEUTE, () => pruefePlan(m, muster));
    expect(v).toMatchObject({
      soll: 196, fehl: 0, qualFehl: 0, gesetz: 0, muss: 0, vorw: 0, pf: 0, geprueft: 196, harteArbzg: [],
    });
  });

  it("planerEinstieg erzeugt deterministisch 100 %-Lösung ohne Regelaufweichung", () => {
    const { m } = baueReferenzbetrieb();
    tiefEinfrieren(m);
    const vorEinstellungen = JSON.stringify(m.einstellungen);

    const r1 = planerEinstieg(m, REF_YM, { knopf: false, heute: REF_HEUTE, sollOrientiert: true });
    const r2 = planerEinstieg(m, REF_YM, { knopf: false, heute: REF_HEUTE, sollOrientiert: true });

    expect(r1.status).toBe("ok");
    expect(r1.gesetzt.length).toBe(196);
    expect(r1.offen).toEqual([]);
    expect(r1.rang).toMatchObject({ gesetz: 0, muss: 0, besetzung: 0 });
    expect(r2.gesetzt).toEqual(r1.gesetzt);
    expect(JSON.stringify(m.einstellungen)).toBe(vorEinstellungen);

    const erzeugterPlan = Object.fromEntries(r1.gesetzt.map((e) => [`${e.personId}|${e.datum}`, e.dienstId]));
    const v = mitTagesdatum(REF_HEUTE, () => pruefePlan(m, erzeugterPlan));
    expect(v).toMatchObject({
      soll: 196, fehl: 0, qualFehl: 0, gesetz: 0, muss: 0, vorw: 0, pf: 0, geprueft: 196, harteArbzg: [],
    });
  });
});

/* ==========================================================================
   2. Fail-closed Planungsreife & keine stille Regelumgehung
   ========================================================================== */
describe("2. Fail-closed Planungsreife & Pflichtparameter", () => {
  const UNGUELTIGE_FOLGE = [
    undefined, null, Number.NaN, "6", "abc", "", "   ",
    Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -1, -6, 2.5, 367, true, {}, [],
  ];
  const UNGUELTIGE_RUHE = [
    undefined, null, Number.NaN, "11", "abc", "", "   ",
    Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -5, 10, 10.9, 24.1, 25, true, {}, [],
  ];

  it("maxFolge: lehnt alle fehlenden/ungültigen Werte fail-closed ab", () => {
    for (const wert of UNGUELTIGE_FOLGE) {
      const lage = maxFolgeLage(wert);
      expect(lage.gueltig, `maxFolgeLage(${String(wert)})`).toBe(false);
      expect(lage.wert, `maxFolgeLage(${String(wert)}).wert`).toBeNull();

      const { m } = baueReferenzbetrieb();
      if (wert === undefined) delete m.einstellungen.maxFolge;
      else m.einstellungen.maxFolge = wert;

      const reife = planungsreife(m, REF_OPT);
      expect(reife.urteil, `planungsreife maxFolge=${String(wert)}`).toBe("nicht_bereit");
      expect(reife.bereit).toBe(false);
      expect(reife.luecken.some((l) => l.punkt === "regeln" && !l.hinweis && l.ids.includes("maxFolge"))).toBe(true);
      expect(vorschlagErlaubt(reife, "automatisch")).toEqual({ erlaubt: false, grund: "nicht_bereit" });
      expect(vorschlagErlaubt(reife, "knopfdruck", true)).toEqual({ erlaubt: false, grund: "nicht_bereit" });

      const erg = planerEinstieg(m, REF_YM, { knopf: true, heute: REF_HEUTE });
      expect(erg.status).toBe("nicht_planungsreif");
      expect(erg.gesetzt).toEqual([]);
    }
  });

  it("maxNachtFolge: lehnt alle fehlenden/ungültigen Werte fail-closed ab", () => {
    for (const wert of UNGUELTIGE_FOLGE) {
      const lage = maxNachtFolgeLage(wert);
      expect(lage.gueltig, `maxNachtFolgeLage(${String(wert)})`).toBe(false);
      expect(lage.wert, `maxNachtFolgeLage(${String(wert)}).wert`).toBeNull();

      const { m } = baueReferenzbetrieb();
      if (wert === undefined) delete m.einstellungen.maxNachtFolge;
      else m.einstellungen.maxNachtFolge = wert;

      const reife = planungsreife(m, REF_OPT);
      expect(reife.urteil, `planungsreife maxNachtFolge=${String(wert)}`).toBe("nicht_bereit");
      expect(reife.bereit).toBe(false);
      expect(reife.luecken.some((l) => l.punkt === "regeln" && !l.hinweis && l.ids.includes("maxNachtFolge"))).toBe(true);
      expect(vorschlagErlaubt(reife, "automatisch")).toEqual({ erlaubt: false, grund: "nicht_bereit" });
      expect(vorschlagErlaubt(reife, "knopfdruck", true)).toEqual({ erlaubt: false, grund: "nicht_bereit" });

      const erg = planerEinstieg(m, REF_YM, { knopf: true, heute: REF_HEUTE });
      expect(erg.status).toBe("nicht_planungsreif");
      expect(erg.gesetzt).toEqual([]);
    }
  });

  it("ruhezeit: lehnt alle fehlenden/ungültigen/untergesetzlichen Werte fail-closed ab", () => {
    for (const wert of UNGUELTIGE_RUHE) {
      const lage = ruhezeitReifeLage(wert);
      expect(lage.gueltig, `ruhezeitReifeLage(${String(wert)})`).toBe(false);
      expect(lage.wert, `ruhezeitReifeLage(${String(wert)}).wert`).toBeNull();

      const { m } = baueReferenzbetrieb();
      if (wert === undefined) delete m.einstellungen.ruhezeit;
      else m.einstellungen.ruhezeit = wert;

      const reife = planungsreife(m, REF_OPT);
      expect(reife.urteil, `planungsreife ruhezeit=${String(wert)}`).toBe("nicht_bereit");
      expect(reife.bereit).toBe(false);
      expect(reife.luecken.some((l) => l.punkt === "regeln" && !l.hinweis && l.ids.includes("ruhezeit"))).toBe(true);

      const erg = planerEinstieg(m, REF_YM, { knopf: true, heute: REF_HEUTE });
      expect(erg.status).toBe("nicht_planungsreif");
      expect(erg.gesetzt).toEqual([]);
    }
  });

  it("fehlende/kaputte einstellungen blockieren alle drei zwingenden Regelparameter", () => {
    for (const roh of [undefined, null, [], "ungueltig"]) {
      const { m } = baueReferenzbetrieb();
      m.einstellungen = /** @type {any} */ (roh);
      const reife = planungsreife(m, REF_OPT);
      expect(reife.urteil).toBe("nicht_bereit");
      const ids = reife.luecken.filter((l) => l.punkt === "regeln" && !l.hinweis).flatMap((l) => l.ids);
      expect(ids).toEqual(expect.arrayContaining(["ruhezeit", "maxFolge", "maxNachtFolge"]));
    }
  });

  it("weitere Pflicht- und Regelparameter weisen ungültige Werte fail-closed ab", () => {
    const { m: basis } = baueReferenzbetrieb();
    const pruefFaelle = [
      ["wochenstunden=undefined", (m) => { delete m.personen[0].wochenstunden; }, "vertragsstunden"],
      ["wochenstunden=0", (m) => { m.personen[0].wochenstunden = 0; }, "vertragsstunden"],
      ["wochenstunden=NaN", (m) => { m.personen[0].wochenstunden = Number.NaN; }, "vertragsstunden"],
      ["wochenstunden=str", (m) => { m.personen[0].wochenstunden = "40"; }, "vertragsstunden"],
      ["wochenstunden=Inf", (m) => { m.personen[0].wochenstunden = Number.POSITIVE_INFINITY; }, "vertragsstunden"],
      ["mindest=null", (m) => { m.dienstarten[0].mindest.mo_do = null; }, "bedarf"],
      ["mindest=neg", (m) => { m.dienstarten[0].mindest.fr = -1; }, "bedarf"],
      ["mindest=NaN", (m) => { m.dienstarten[0].mindest.sa = Number.NaN; }, "bedarf"],
      ["mindest=str", (m) => { m.dienstarten[0].mindest.so = "2"; }, "bedarf"],
      ["mindest=Inf", (m) => { m.dienstarten[0].mindest.mo_do = Number.POSITIVE_INFINITY; }, "bedarf"],
      ["pause=neg", (m) => { m.dienstarten[0].pause = -1; }, "dienstarten"],
      ["pause=NaN", (m) => { m.dienstarten[0].pause = Number.NaN; }, "dienstarten"],
      ["pause=str", (m) => { m.dienstarten[0].pause = "30"; }, "dienstarten"],
      ["fachkraftQuote>1", (m) => { m.dienstarten[0].fachkraftQuote = 1.2; }, "bedarf"],
      ["fachkraftQuote<0", (m) => { m.dienstarten[0].fachkraftQuote = -0.1; }, "bedarf"],
      ["maxUrlaubJeEinheit=null", (m) => { m.einstellungen.maxUrlaubJeEinheit = null; }, "regeln"],
      ["maxUrlaubJeEinheit=-1", (m) => { m.einstellungen.maxUrlaubJeEinheit = -1; }, "regeln"],
      ["nachtschichtAbStunden=0", (m) => { m.einstellungen.nachtschichtAbStunden = 0; }, "regeln"],
      ["nachtschichtAbStunden=Inf", (m) => { m.einstellungen.nachtschichtAbStunden = Number.POSITIVE_INFINITY; }, "regeln"],
      ["ausgleichGrenze=0", (m) => { m.einstellungen.ausgleichGrenze = 0; }, "regeln"],
      ["ausgleichGrenze=NaN", (m) => { m.einstellungen.ausgleichGrenze = Number.NaN; }, "regeln"],
      ["nachtFenster gleich", (m) => { m.einstellungen.nachtVon = "22:00"; m.einstellungen.nachtBis = "22:00"; }, "regeln"],
      ["nachtFenster format", (m) => { m.einstellungen.nachtVon = "25:00"; m.einstellungen.nachtBis = "06:00"; }, "regeln"],
    ];

    for (const [label, aendern, punkt] of pruefFaelle) {
      const m = kopie(basis);
      aendern(m);
      const reife = planungsreife(m, REF_OPT);
      expect(reife.urteil, label).toBe("nicht_bereit");
      expect(reife.luecken.some((l) => l.punkt === punkt && !l.hinweis), `${label} -> ${punkt}`).toBe(true);
    }
  });

  it("kein stiller Bypass der Regelprüfungen bei ungültigem maxFolge/maxNachtFolge", () => {
    const werte = [undefined, null, Number.NaN, "6", Number.POSITIVE_INFINITY, 0, -1];
    for (const wert of werte) {
      const { m } = baueReferenzbetrieb();
      if (wert === undefined) {
        delete m.einstellungen.maxFolge;
        delete m.einstellungen.maxNachtFolge;
      } else {
        m.einstellungen.maxFolge = wert;
        m.einstellungen.maxNachtFolge = wert;
      }
      const p = m.personen[0];
      const da = m.dienstarten[0];

      const befunde = mitTagesdatum(REF_HEUTE, () => pruefen(m, REF_VON, REF_BIS));
      expect(befunde.some((b) => b.art === "folge" && b.ref === "einstellungen|maxFolge"), `pruefen folge ${String(wert)}`).toBe(true);
      expect(befunde.some((b) => b.art === "nachtfolge" && b.ref === "einstellungen|maxNachtFolge"), `pruefen nachtfolge ${String(wert)}`).toBe(true);

      const nf = mitTagesdatum(REF_HEUTE, () => nachtfolgeBefunde(m, p, REF_VON, REF_BIS));
      expect(nf.length, `nachtfolgeBefunde ${String(wert)}`).toBe(1);
      expect(nf[0].art).toBe("nachtfolge");
      expect(nf[0].titel).toContain("nicht bewertbar");

      const hb = mitTagesdatum(REF_HEUTE, () => hindernisBefunde(m, p, "2027-02-05", da));
      expect(hb.some((b) => b.regel === "folge" && b.stufe === "achtung"), `hindernisBefunde ${String(wert)}`).toBe(true);

      const fv = mitTagesdatum(REF_HEUTE, () => folgeVorwaerts(m, p, "2027-02-05", da, () => true));
      expect(fv && typeof fv === "object" && fv.regel === "folge", `folgeVorwaerts ${String(wert)}`).toBe(true);

      const ez = mitTagesdatum(REF_HEUTE, () => ersatzZaehlen(m, "2027-02-05", "F"));
      expect(ez, `ersatzZaehlen ${String(wert)}`).toBe(0);

      const ev = mitTagesdatum(REF_HEUTE, () => ersatzVorschlaege(m, "2027-02-05", "F"));
      expect(ev.filter((x) => x.moeglich), `ersatzVorschlaege moeglich ${String(wert)}`).toEqual([]);
    }

    const { m: ohneEinst } = baueReferenzbetrieb();
    ohneEinst.einstellungen = /** @type {any} */ (undefined);
    const rv = planVerbessern(ohneEinst, REF_YM, { heute: REF_HEUTE });
    expect(rv.ok).toBe(false);

    for (const wert of [undefined, null, Number.NaN, "6", Number.POSITIVE_INFINITY, 0, -1]) {
      const { m: mitKaputterFolge } = baueReferenzbetrieb();
      if (wert === undefined) delete mitKaputterFolge.einstellungen.maxFolge;
      else mitKaputterFolge.einstellungen.maxFolge = wert;
      mitKaputterFolge.abweichungen = { "ref-fk-1|2027-02-04": "S", "ref-fk-1|2027-02-05": "F" };
      const rv2 = planVerbessern(mitKaputterFolge, REF_YM, { heute: REF_HEUTE });
      expect(rv2.ok === false || rv2.aenderungen.length === 0, `planVerbessern maxFolge=${String(wert)}`).toBe(true);
    }
  });
});

/* ==========================================================================
   3. Alle 5 VERBESSERN_WEGE deterministisch über server/funktionen/daten.mjs
   ========================================================================== */
describe("3. Alle 5 VERBESSERN_WEGE (deterministisch, 0 harte Verstöße)", { timeout: 180000 }, () => {
  const STAB = [["zl1", "leitung"], ["zpl1", "planer"]];
  const P = (i) => `tp-${1000 + i}`;
  let wurzel, S, nr = 0;

  beforeAll(async () => {
    vi.useFakeTimers({ now: new Date(T0), toFake: ["Date"] });
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p27-w14-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = ["pfeffer", "nur", "fuer", "pruefung", "p27", "w14", "012345"].join("-");
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
    const { getStore } = await import("../server/lib/ablage.mjs");
    S = {
      laden: () => getStore({ name: "centric", consistency: "strong" }),
      daten: (await import("../server/funktionen/daten.mjs")).default,
      B: await import("../server/lib/bestand.mjs"),
      G: await import("../server/lib/gestalt.mjs"),
      sitzungAnlegen: (await import("../server/lib/sitzungen.mjs")).sitzungAnlegen,
      V: await import("../server/lib/planer-verbessern-aktion.mjs"),
    };
  }, 180000);

  afterAll(async () => {
    await (await import("../server/lib/planer-auftrag.mjs")).planerAuftraegeSchliessen();
    vi.useRealTimers();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  afterEach(() => {
    S.V._listen.leeren();
    vi.setSystemTime(new Date(T0));
  });

  function baueVerbessernBestand() {
    const g = baueLeerenBetrieb({ name: "P27W14", branche: "pflege", email: "x@example.org", land: "HE", raum: "r-w14" });
    const m = g.mandanten[0];
    m.id = "m-p27-w14";
    m.status = "aktiv";
    const e1 = m.einheiten[0].id;
    m.personen = [
      ...[0, 1, 2, 3, 4].map((i) => ({
        id: P(i), vorname: "Test", nachname: `Person${i}`, eintritt: "2020-01-01",
        zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [],
      })),
      ...STAB.map(([pid, rolle]) => ({
        id: pid, vorname: "Stab", nachname: `Stab${pid}`, rolle, status: "aktiv",
        wochenstunden: 40, bereich: "ALLE", qualifikationen: [],
      })),
    ];
    m.einstellungen = {
      ...m.einstellungen,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      kiSteuerung: kopie(KI_AUTO),
    };
    m.abweichungen = {
      [`${P(0)}|2026-12-09`]: "S",
      [`${P(0)}|2026-12-10`]: "F",
      [`${P(1)}|2026-12-10`]: "S",
      [`${P(1)}|2026-12-11`]: "F",
      ...Object.fromEntries([P(2), P(3), P(4), ...STAB.map(([pid]) => pid)].map((pid) => [`${pid}|2026-12-11`, "-"])),
    };
    g.version = 9;
    return g;
  }

  async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
    nr += 1;
    const kopf = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "x-forwarded-for": `10.94.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await S.daten(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf === undefined ? {} : rumpf) }),
    }), {});
    let daten = {};
    try { daten = await res.json(); } catch { /* leer */ }
    return { status: res.status, ...daten };
  }

  it("durchläuft alle 5 VERBESSERN_WEGE deterministisch ohne Fehler oder harte ArbZG-Verstöße", async () => {
    const raumName = "p27-w14-verb";
    const g = baueVerbessernBestand();
    await S.B.bestandSchreiben(S.laden(), raumName, S.G.personenAngleichen(g), { durch: "Pruefung" });
    const token = (await S.sitzungAnlegen({
      bestand: raumName, name: "Leitung", rolle: "leitung", person: "zl1", betrieb: 0, mandantId: g.mandanten[0].id, einheit: null,
    }, 30 * 24 * 3600 * 1000)).token;

    const lesen = async () => S.B.bestandLesenStreng(S.laden(), raumName);
    const urAbw = kopie((await lesen()).bestand.mandanten[0].abweichungen);
    const abdruck = async () => {
      const l = await lesen();
      return JSON.stringify({ stand: l.stand, bestand: l.bestand });
    };

    const ausgefuehrt = new Set();
    const post = async (weg, rumpf) => {
      ausgefuehrt.add(weg);
      const a = await anfrage(`/api/${weg}`, { methode: "POST", token, rumpf });
      return weg === "planer-verbessern" ? nachAuftrag(anfrage, a, token) : a;
    };

    // 1. planer-verbessern (nur Vorschlag, nichts geschrieben)
    const vor1 = await abdruck();
    const v1 = await post("planer-verbessern", { ym: VERB_YM });
    expect(v1.status).toBe(201);
    expect(v1.vorschlag).toMatch(/^vv-[0-9a-f]{32}$/);
    expect(v1.aenderungen.length).toBe(2);
    expect(v1.aenderungen.map((a) => [a.typ, a.datum, a.dienstId, a.vonPersonId, a.grund])).toEqual([
      ["ersetzen", "2026-12-10", "F", P(0), "ruhezeit"],
      ["ersetzen", "2026-12-11", "F", P(1), "ruhezeit"],
    ]);
    expect(v1.mitteilungen).toEqual({ versandt: false });
    expect(await abdruck()).toBe(vor1);

    // 2. planer-verbessern-uebernahme (erst Trockenlauf, dann bestätigt)
    const uDry = await post("planer-verbessern-uebernahme", {
      vorschlag: v1.vorschlag, auswahl: [0, 1], bestaetigt: false,
    });
    expect(uDry).toMatchObject({ status: 200, ok: true, geprueft: true, geschrieben: false, anzahl: 2 });
    expect(await abdruck()).toBe(vor1);

    const uOk = await post("planer-verbessern-uebernahme", {
      vorschlag: v1.vorschlag, auswahl: [0, 1], bestaetigt: true, nichtBewertetBestaetigt: true,
    });
    expect(uOk.status).toBe(200);
    expect(uOk).toMatchObject({ ok: true, geschrieben: true, anzahl: 2, ziel: "plan" });
    expect(uOk.uebernahme).toMatch(/^pu-[0-9a-f]{32}$/);
    expect(uOk.mitteilungen.versandt).toBe(false);

    // Nach Übernahme: 0 Ruhezeit- / harte ArbZG-Verstöße im geänderten Zeitraum
    const mNach = (await lesen()).bestand.mandanten[0];
    const befundeNach = mitTagesdatum(VERB_HEUTE, () => pruefen(mNach, "2026-12-08", "2026-12-13"));
    expect(befundeNach.filter((b) => ["ruhezeit", "pause", "tagesgrenze", "ersatzruhe"].includes(b.art))).toEqual([]);

    // 3. planer-verbessern-rueckgaengig-liste (nur lesen)
    const rl1 = await post("planer-verbessern-rueckgaengig-liste", { ym: VERB_YM });
    expect(rl1.status).toBe(200);
    expect(rl1.eintraege).toHaveLength(1);
    expect(rl1.eintraege[0]).toMatchObject({ uebernahme: uOk.uebernahme, ym: VERB_YM, anzahl: 2, gesperrt: null, ziel: "plan" });

    // 4. planer-verbessern-rueckgaengig (erst Trockenlauf, dann bestätigt)
    const vorR = await abdruck();
    const rDry = await post("planer-verbessern-rueckgaengig", { uebernahme: uOk.uebernahme, bestaetigt: false });
    expect(rDry).toMatchObject({ status: 200, ok: true, geprueft: true, geschrieben: false, anzahl: 2 });
    expect(rDry.warnung).toBeTruthy();
    expect(await abdruck()).toBe(vorR);

    const rOk = await post("planer-verbessern-rueckgaengig", { uebernahme: uOk.uebernahme, bestaetigt: true });
    expect(rOk).toMatchObject({ status: 200, ok: true, geschrieben: true, anzahl: 2, ziel: "plan" });
    expect((await lesen()).bestand.mandanten[0].abweichungen).toEqual(urAbw);

    const rl2 = await post("planer-verbessern-rueckgaengig-liste", { ym: VERB_YM });
    expect(rl2.status).toBe(200);
    expect(rl2.eintraege).toEqual([]);

    // 5. Zweiter Lauf + planer-verbessern-ablehnen (Determinismus + Protokoll)
    const v2 = await post("planer-verbessern", { ym: VERB_YM });
    expect(v2.status).toBe(201);
    expect(v2.aenderungen).toEqual(v1.aenderungen);

    const ab = await post("planer-verbessern-ablehnen", { vorschlag: v2.vorschlag });
    expect(ab).toMatchObject({ status: 200, ok: true, geschrieben: true, abgelehnt: 2 });
    const mEnde = (await lesen()).bestand.mandanten[0];
    expect(mEnde.abweichungen).toEqual(urAbw);
    expect(mEnde.einstellungen.modulprotokoll.some((e) => e.art === "verbessern-abgelehnt")).toBe(true);

    expect([...ausgefuehrt].sort()).toEqual([...VERBESSERN_WEGE].sort());
  });
});
