/* ==========================================================================
   P0-A H1 — Striktes Fail-Closed für zwingende Planungsvorgaben

   Prüft Punkte 1, 2, 3 und 5 der P0-A-Entscheidung (20.12.2026):
   - Keine still erfundenen produktiven Standardwerte (11/6/4).
   - Fehlende, negative, nicht-numerische, NaN-, Infinity- oder sonst ungültige
     Werte für maxFolge, maxNachtFolge und ruhezeit blockieren in planungsreife.mjs
     (und auch mit teilplan: true in planerEinstieg).
   - Kein stilles Deaktivieren in regelwerk.mjs, einsatz.mjs, befunde.mjs,
     plan.mjs, planer.mjs und planer-partition.mjs.

   Aufruf: npm run pruefung:intelligence
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  ruhezeitReifeLage,
  maxFolgeLage,
  maxNachtFolgeLage,
  ruhezeitVerletzt,
  pauseGenuegt,
  tagesgrenzeVerletzt,
  ausgleichszeitraum,
  folgenUeberGrenze,
  stundengrenzeHinweis,
  aufgabeGedeckt,
} from "../server/lib/regelwerk.mjs";
import { planungsreife, REIFE_PUNKTE } from "../server/lib/engine/planungsreife.mjs";
import {
  hindernisBefunde,
  hindertVorschlag,
  folgeVorwaerts,
  planbefundeNeu,
  planbefundAufwandHoechst,
  planbefundAufwandMonat,
  ersatzZaehlen,
  ersatzVorschlaege,
} from "../server/lib/engine/einsatz.mjs";
import { pruefen, nachtfolgeBefunde, fachkraftLage, mitMerkmalen } from "../server/lib/engine/befunde.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { planeVorschlag, planerEinstieg, rangVergleich } from "../server/lib/engine/planer.mjs";
import { einheitenPartitionPruefen, planeVorschlagPartitioniert } from "../server/lib/engine/planer-partition.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

const HEUTE = "2026-12-20";
const YM = "2027-02";
const OPT = { von: "2027-02-01", bis: "2027-02-28", heute: HEUTE };
const STEMPEL = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
const KI_AUTO = {
  betrieb: { an: true, ...STEMPEL },
  betriebsratFrage: { antwort: "nein", ...STEMPEL },
  pause: { aktiv: false, nr: 1, ...STEMPEL },
  planerSchalter: { an: true, ...STEMPEL },
  planerModus: { modus: "automatisch", ...STEMPEL },
};

const UNGUELTIGE_FOLGE = [undefined, null, "", "6", NaN, Infinity, -Infinity, -1, 0, 2.5, 367, 1e9, true, {}, []];
const UNGUELTIGE_RUHE = [undefined, null, "", "11", NaN, Infinity, -Infinity, -1, 0, 10, 10.9, 24.1, 25, true, {}, []];

function betrieb(einstExtra = {}, extra = {}) {
  return {
    id: "fc-b1",
    name: "FailClosed-Test",
    bundesland: "NW",
    personen: Array.from({ length: 6 }, (_, i) => ({
      id: `p${i + 1}`,
      vorname: `V${i + 1}`,
      nachname: `N${i + 1}`,
      status: "aktiv",
      eintritt: "2024-01-01",
      austritt: null,
      wochenstunden: 40,
      geburtstag: "1990-01-01",
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
      qualifikationen: i < 2 ? ["fk"] : [],
      einschraenkungen: {},
      imSchichtdienst: true,
    })),
    einheiten: [{ id: "e1", name: "Einheit 1" }],
    qualifikationen: [{ id: "fk", name: "Fachkraft", fachkraft: true }],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
    ],
    abwesenheiten: [],
    abweichungen: {},
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    /* Bewusst NICHT 11/6/4, um harte Standardwerte auszuschließen. */
    einstellungen: {
      planFreigabe: true,
      ruhezeit: 12,
      maxFolge: 5,
      maxNachtFolge: 3,
      kiSteuerung: KI_AUTO,
      ...einstExtra,
    },
    ...extra,
  };
}

describe("P0-A H1 — regelwerk.mjs Fail-Closed", () => {
  it("ruhezeitReifeLage akzeptiert nur endliche Zahlen von 11 bis 24", () => {
    for (const ok of [11, 11.5, 12, 24]) expect(ruhezeitReifeLage(ok).gueltig, String(ok)).toBe(true);
    for (const bad of UNGUELTIGE_RUHE) expect(ruhezeitReifeLage(bad).gueltig, String(bad)).toBe(false);
  });

  it("maxFolgeLage und maxNachtFolgeLage akzeptieren nur ganze Zahlen von 1 bis 366", () => {
    for (const ok of [1, 3, 5, 31, 366]) {
      expect(maxFolgeLage(ok).gueltig, String(ok)).toBe(true);
      expect(maxNachtFolgeLage(ok).gueltig, String(ok)).toBe(true);
    }
    for (const bad of UNGUELTIGE_FOLGE) {
      expect(maxFolgeLage(bad).gueltig, String(bad)).toBe(false);
      expect(maxNachtFolgeLage(bad).gueltig, String(bad)).toBe(false);
    }
  });

  it("ruhezeitVerletzt behandelt NaN fail-closed und bewahrt ohneZeiten (Infinity)", () => {
    const f = { start: "06:00", ende: "14:00", pause: 30 };
    expect(ruhezeitVerletzt({ ruhezeit: 11 }, "2027-02-01", { start: "xx:yy", ende: "14:00" }, f)).toBe(true);
    expect(ruhezeitVerletzt({ ruhezeit: 11 }, "2027-02-01", {}, f)).toBe(false);
  });

  it("pauseGenuegt, tagesgrenzeVerletzt, ausgleichszeitraum, folgenUeberGrenze, stundengrenzeHinweis, aufgabeGedeckt", () => {
    for (const p of [-5, NaN, Infinity, "30"]) {
      expect(pauseGenuegt({ start: "06:00", ende: "16:00", pause: p }), String(p)).toBe(false);
    }
    expect(pauseGenuegt(null)).toBe(false);

    for (const s of [undefined, null, "", NaN, Infinity, -1]) {
      expect(tagesgrenzeVerletzt(s), String(s)).toBe(true);
    }
    for (const g of [NaN, Infinity, 0, -5, "10"]) {
      expect(tagesgrenzeVerletzt(8, /** @type {any} */ (g)), String(g)).toBe(true);
    }

    expect(ausgleichszeitraum(() => 4, "2027-02-28", { wochen: NaN }).eingehalten).toBe(false);
    expect(ausgleichszeitraum(() => 4, "2027-02-28", { wochen: -2 }).eingehalten).toBe(false);
    expect(ausgleichszeitraum(() => 4, "2027-02-28", { grenze: 0 }).eingehalten).toBe(false);
    expect(ausgleichszeitraum(() => 4, "2027-02-28", { grenze: Infinity }).eingehalten).toBe(false);
    expect(ausgleichszeitraum(() => NaN, "2027-02-28").eingehalten).toBe(false);
    expect(ausgleichszeitraum(() => Infinity, "2027-02-28").eingehalten).toBe(false);

    for (const g of [undefined, null, NaN, Infinity, 0, -1, 2.5, "6"]) {
      const f = folgenUeberGrenze(() => true, "2027-02-01", "2027-02-10", g);
      expect(f.length, String(g)).toBe(1);
      expect(f[0].offen, String(g)).toBe(true);
    }

    const f = { start: "06:00", ende: "14:00", pause: 30 };
    for (const max of [NaN, Infinity, -1]) {
      expect(stundengrenzeHinweis({ einschraenkungen: { wiedereingliederung: { von: "2027-02-01", bis: "2027-02-28", maxStundenWoche: max } } }, f, "2027-02-05", 0), String(max)).not.toBeNull();
    }

    for (const mind of [0, -1, NaN, Infinity, 1.5, "2"]) {
      const u = aufgabeGedeckt({ name: "Test", qualifikationId: "fk", mindestens: mind }, [], () => true);
      expect(u.gedeckt, String(mind)).toBe(false);
      expect(u.offen, String(mind)).toBe(true);
    }
  });
});

describe("P0-A H1 — planungsreife.mjs ohne stille 11/6/4-Defaults", () => {
  it("explizite gültige Werte (12/5/3) sind planungsreif und enthalten REIFE_PUNKTE inkl. regeln", () => {
    const r = planungsreife(betrieb(), OPT);
    expect(r).toMatchObject({ urteil: "bereit", bereit: true, luecken: [] });
    expect(REIFE_PUNKTE).toContain("regeln");
    expect(r.punkte.map((p) => p.id).sort()).toEqual([...REIFE_PUNKTE].sort());
  });

  it("ohne einstellungen fehlen alle drei Pflichtgrenzen (ruhezeit, maxFolge, maxNachtFolge)", () => {
    const m = betrieb();
    delete m.einstellungen;
    const r = planungsreife(m, OPT);
    expect(r.urteil).toBe("nicht_bereit");
    const ids = r.luecken.filter((l) => l.punkt === "regeln" && !l.hinweis).flatMap((l) => l.ids);
    expect(ids.sort()).toEqual(["maxFolge", "maxNachtFolge", "ruhezeit"]);
  });

  it("blockiert alle ungültigen Werte für maxFolge, maxNachtFolge und ruhezeit", () => {
    for (const bad of UNGUELTIGE_FOLGE) {
      const rF = planungsreife(betrieb({ maxFolge: bad }), OPT);
      expect(rF.urteil, `maxFolge=${String(bad)}`).toBe("nicht_bereit");
      expect(rF.luecken.some((l) => l.punkt === "regeln" && !l.hinweis && l.ids.includes("maxFolge"))).toBe(true);

      const rN = planungsreife(betrieb({ maxNachtFolge: bad }), OPT);
      expect(rN.urteil, `maxNachtFolge=${String(bad)}`).toBe("nicht_bereit");
      expect(rN.luecken.some((l) => l.punkt === "regeln" && !l.hinweis && l.ids.includes("maxNachtFolge"))).toBe(true);
    }
    for (const bad of UNGUELTIGE_RUHE) {
      const rR = planungsreife(betrieb({ ruhezeit: bad }), OPT);
      expect(rR.urteil, `ruhezeit=${String(bad)}`).toBe("nicht_bereit");
      expect(rR.luecken.some((l) => l.punkt === "regeln" && !l.hinweis && l.ids.includes("ruhezeit"))).toBe(true);
    }
  });

  it("blockiert weitere ungültige Planungsvorgaben (maxUrlaubJeEinheit, Nachtfenster, Kontogrenzen, Dienstart, Einschränkungen, Freigaben)", () => {
    expect(planungsreife(betrieb({ maxUrlaubJeEinheit: -1 }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ maxUrlaubJeEinheit: null }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ maxUrlaubJeEinheit: 0 }), OPT).urteil).toBe("bereit");
    expect(planungsreife(betrieb({ nachtVon: "25:00" }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ nachtschichtAbStunden: Infinity }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ ausgleichGrenze: 0 }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ kontoGrenzeHart: -5 }), OPT).urteil).toBe("nicht_bereit");

    const mFrei = betrieb({}, { freigaben: "kaputt" });
    expect(planungsreife(mFrei, OPT).urteil).toBe("nicht_bereit");

    const mDa = betrieb();
    mDa.dienstarten[0].pause = -10;
    expect(planungsreife(mDa, OPT).urteil).toBe("nicht_bereit");

    const mFq = betrieb();
    mFq.dienstarten[0].fachkraftQuote = 1.5;
    expect(planungsreife(mFq, OPT).urteil).toBe("nicht_bereit");

    const mMq = betrieb();
    mMq.dienstarten[0].mindestQual = { fk: NaN };
    expect(planungsreife(mMq, OPT).urteil).toBe("nicht_bereit");

    const mMin = betrieb();
    mMin.dienstarten[0].mindest = { mo_do: 1.5, fr: 1, sa: 1, so: 1 };
    expect(planungsreife(mMin, OPT).urteil).toBe("nicht_bereit");

    const mP = betrieb();
    mP.personen[0].einschraenkungen = { maxDiensteWoche: 8 };
    expect(planungsreife(mP, OPT).urteil).toBe("nicht_bereit");
  });
});

describe("P0-A H1 — einsatz.mjs, befunde.mjs & plan.mjs Fail-Closed", () => {
  it("hindernisBefunde, folgeVorwaerts, ersatzZaehlen & ersatzVorschlaege scheitern fail-closed bei ungültigem maxFolge", () => {
    for (const bad of UNGUELTIGE_FOLGE) {
      const m = betrieb({ maxFolge: bad });
      const p = m.personen[0];
      const f = m.dienstarten[0];
      const bef = mitTagesdatum(HEUTE, () => hindernisBefunde(m, p, "2027-02-05", f));
      const fb = bef.find((b) => b.regel === "folge");
      expect(fb, `maxFolge=${String(bad)}`).toBeTruthy();
      expect(hindertVorschlag(fb), `hindert maxFolge=${String(bad)}`).toBe(true);

      const fv = mitTagesdatum(HEUTE, () => folgeVorwaerts(m, p, "2027-02-05", f, () => true));
      expect(fv && typeof fv === "object" ? fv.regel : fv, `folgeVorwaerts ${String(bad)}`).toBe("folge");

      expect(mitTagesdatum(HEUTE, () => ersatzZaehlen(m, "2027-02-05", "F")), `ersatzZaehlen ${String(bad)}`).toBe(0);
      const ev = mitTagesdatum(HEUTE, () => ersatzVorschlaege(m, "2027-02-05", "F"));
      expect(ev.every((x) => !x.moeglich), `ersatzVorschlaege ${String(bad)}`).toBe(true);
    }
    const ohneEinst = betrieb();
    delete ohneEinst.einstellungen;
    expect(mitTagesdatum(HEUTE, () => hindernisBefunde(ohneEinst, ohneEinst.personen[0], "2027-02-05", ohneEinst.dienstarten[0])).some((b) => b.regel === "folge" && hindertVorschlag(b))).toBe(true);
    expect(mitTagesdatum(HEUTE, () => ersatzZaehlen(ohneEinst, "2027-02-05", "F"))).toBe(0);
  });

  it("planbefundeNeu und Aufwandsrechner sind sicher gegen Infinity/1e9/ungültiges maxNachtFolge", () => {
    for (const bad of [undefined, null, NaN, Infinity, -1, 0, 2.5, "4", 999]) {
      const m = betrieb({ maxNachtFolge: bad });
      const pf = mitTagesdatum(HEUTE, () => planbefundeNeu(m, m.personen[0], "2027-02-05", m.dienstarten[1], () => true));
      expect(pf && typeof pf === "object" ? pf.regel : pf, String(bad)).toBe("nachtfolge");
      expect(Number.isFinite(planbefundAufwandHoechst(m, 2027))).toBe(true);
      expect(Number.isFinite(planbefundAufwandMonat(m, YM).jeEinteilung)).toBe(true);
    }
  });

  it("befunde.mjs meldet ungültige/fehlende maxFolge, maxNachtFolge, maxUrlaubJeEinheit, maxDiensteWoche, Wiedereingliederung und fachkraftQuote", () => {
    const m = betrieb({ maxFolge: undefined, maxNachtFolge: NaN, maxUrlaubJeEinheit: -1 });
    m.personen[0].einschraenkungen = { maxDiensteWoche: 0, wiedereingliederung: { von: "2027-02-01", bis: "2027-02-28", maxStundenWoche: Infinity } };
    m.abweichungen["p1|2027-02-01"] = "F";
    const erg = mitTagesdatum(HEUTE, () => pruefen(m, "2027-02-01", "2027-02-07"));
    expect(erg.some((b) => b.art === "folge" && b.ref === "einstellungen|maxFolge")).toBe(true);
    expect(erg.some((b) => b.art === "nachtfolge" && b.ref === "einstellungen|maxNachtFolge")).toBe(true);
    expect(erg.some((b) => b.art === "urlaub" && b.ref === "einstellungen|maxUrlaubJeEinheit")).toBe(true);
    expect(erg.some((b) => b.art === "einschraenkung" && b.text.includes("Dienste je Woche"))).toBe(true);
    expect(erg.some((b) => b.art === "einschraenkung" && b.text.includes("Wochenstundengrenze"))).toBe(true);

    const nf = mitTagesdatum(HEUTE, () => nachtfolgeBefunde(betrieb({ maxNachtFolge: Infinity }), m.personen[0], "2027-02-01", "2027-02-07"));
    expect(nf).toHaveLength(1);
    expect(nf[0].art).toBe("nachtfolge");

    const mFk = betrieb();
    mFk.dienstarten[0].fachkraftQuote = -0.5;
    const fl = mitMerkmalen(() => true, () => fachkraftLage(mFk, "2027-02-01", "F"));
    expect(fl).toMatchObject({ erfuellt: false, ungueltig: true });
  });

  it("plan.mjs besetzung meldet ungültiges mindestQual fail-closed", () => {
    for (const bad of [{ fk: NaN }, { fk: -1 }, { fk: Infinity }, { fk: 1.5 }, { fk: "2" }, "kaputt"]) {
      const m = betrieb();
      m.dienstarten[0].mindestQual = /** @type {any} */ (bad);
      const b = mitTagesdatum(HEUTE, () => besetzung(m, "2027-02-01").F);
      expect(b.qualFehlt, JSON.stringify(bad)).toBe(true);
      expect(b.qual.some((q) => q.ok === false && q.offen === true), JSON.stringify(bad)).toBe(true);
    }
  });
});

describe("P0-A H1 — planer.mjs & planer-partition.mjs Fail-Closed", () => {
  it("planerEinstieg verweigert bei fehlendem/ungültigem ruhezeit/maxFolge/maxNachtFolge auch mit teilplan: true", () => {
    for (const patch of [{ ruhezeit: undefined }, { maxFolge: undefined }, { maxNachtFolge: NaN }]) {
      const erg = mitTagesdatum(HEUTE, () => planerEinstieg(betrieb(patch), YM, { freigabe: true, sollOrientiert: true, teilplan: true, heute: HEUTE }));
      expect(erg.status, JSON.stringify(patch)).toBe("nicht_planungsreif");
      expect(erg.gesetzt).toEqual([]);
    }
  });

  it("planeVorschlag setzt bei ungültigem maxFolge 0 Dienste (kein stiller Bypass)", () => {
    for (const bad of [undefined, null, NaN, Infinity, -1, 0]) {
      const erg = mitTagesdatum(HEUTE, () => planeVorschlag(betrieb({ maxFolge: bad }), YM, { freigabe: true, sollOrientiert: true }));
      expect(erg.gesetzt, `maxFolge=${String(bad)}`).toEqual([]);
      expect(erg.offen.length, `maxFolge=${String(bad)}`).toBeGreaterThan(0);
    }
  });

  it("rangVergleich behandelt NaN als schlechter als endliche Zahlen", () => {
    expect(rangVergleich({ gesetz: NaN, besetzung: 0, muss: 0 }, { gesetz: 0, besetzung: 0, muss: 0 })).toBeGreaterThan(0);
    expect(rangVergleich({ gesetz: 0, besetzung: 0, muss: 0 }, { gesetz: Infinity, besetzung: 0, muss: 0 })).toBeLessThan(0);
  });

  it("einheitenPartitionPruefen fällt bei fehlenden Einstellungen, ungültigem mindest/mindestQual oder defekter Zugehörigkeit fail-closed auf null zurück", () => {
    const tage = ["2027-02-01", "2027-02-02"];
    const base = betrieb({}, {
      einheiten: [{ id: "e1", name: "E1" }, { id: "e2", name: "E2" }],
      personen: [
        { id: "p1", bereich: "e1", imSchichtdienst: true, qualifikationen: [] },
        { id: "p2", bereich: "e2", imSchichtdienst: true, qualifikationen: [] },
      ],
    });
    expect(einheitenPartitionPruefen(base, YM, tage, { einheitenPartition: true }, base.dienstarten, 1000000)).not.toBeNull();

    const ohneEinst = { ...base, einstellungen: null };
    expect(einheitenPartitionPruefen(ohneEinst, YM, tage, { einheitenPartition: true }, ohneEinst.dienstarten, 1000000)).toBeNull();

    for (const mq of [{ fk: NaN }, { fk: -1 }, { fk: Infinity }, { fk: 1.5 }, { fk: "1" }, "kaputt"]) {
      const m = structuredClone(base);
      m.dienstarten[0].mindestQual = mq;
      expect(einheitenPartitionPruefen(m, YM, tage, { einheitenPartition: true }, m.dienstarten, 1000000), JSON.stringify(mq)).toBeNull();
    }

    const mMin = structuredClone(base);
    mMin.dienstarten[0].mindest = { mo_do: 1, fr: 1, sa: NaN, so: 1 };
    expect(einheitenPartitionPruefen(mMin, YM, tage, { einheitenPartition: true }, mMin.dienstarten, 1000000)).toBeNull();

    const mZug = structuredClone(base);
    mZug.personen[0].zugehoerigkeit = [null];
    expect(einheitenPartitionPruefen(mZug, YM, tage, { einheitenPartition: true }, mZug.dienstarten, 1000000)).toBeNull();

    const part = einheitenPartitionPruefen(base, YM, tage, { einheitenPartition: true }, base.dienstarten, 1000000);
    const badRang = planeVorschlagPartitioniert(base, YM, {}, part, base.dienstarten, 1, 100000, null, () => ({
      status: "ok", gesetzt: [], offen: [], rang: { gesetz: NaN, muss: 0 }, nichtBewertet: [],
    }));
    expect(badRang.status).toBe("ungueltig");

    const nullTeil = planeVorschlagPartitioniert(base, YM, {}, part, base.dienstarten, 1, 100000, null, () => null);
    expect(nullTeil.status).toBe("ungueltig");
  });
});
