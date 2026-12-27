/* ==========================================================================
   WAVE 30 — PB-35 Pflege & PeBeM (§ 113c SGB XI)

   Prüft:
     1. Exakte gesetzliche Personalanhaltswerte § 113c Abs. 1 Nr. 1–3 SGB XI
        (PG 1–5 × 3 Qualifikationsstufen) + arithmetische Summen/Quotienten
     2. Vollständige Wahrung von PEBEM_STANDARD_VERSIONEN (fail-closed null)
     3. Strikte Trennung Bundes-Obergrenzen vs. offene Landesrahmenverträge
        (alle 16 Bundesländer null/vorläufig/offen_landesrechtlich)
     4. Übergang 2026→2027 (Abs. 3-Frist 31.12.2026, PflFAssG ab 01.01.2027,
        Ausbildungsbeginn-Frist 30.12.2028) & append-only Integration
     5. Strikte Abgrenzung § 43b SGB XI (Betreuung getrennt, nie in § 113c)
        und ambulante/teilstationäre/gemischte Versorgung (FN-12)
     6. Validierungsgrenzen (negativ, NaN, Infinity, -0, Überlauf, Prototyp-
        Schlüssel, unbekannte Bundesländer/Qualifikationen, sperrt: false)
     7. Rechtsquellen-URLs, epistemische Marker, unzugängliche Dokumente
        und 8-Felder-Betreiberpaket-Eintrag (ohne Geheimnisse)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  PEBEM_STANDARD_VERSIONEN,
  PEBEM_PFLEGEGRADE,
  PEBEM_QUELLEN_STAND,
  PEBEM_EPISTEMISCHE_MARKER,
  PEBEM_BUNDESLAND_CODES,
  PEBEM_RECHTSQUELLEN_2026_2027,
  PEBEM_QUALIFIKATIONSSTUFEN,
  PEBEM_BUNDESANHALTSWERTE_S113C,
  PEBEM_S113C_ABSATZ_UEBERSICHT,
  PEBEM_S43B_ABGRENZUNG,
  PEBEM_AMBULANT_FN12_ABGRENZUNG,
  PEBEM_BUNDESLAENDER_LRV_STATUS,
  PEBEM_BUNDESVERSIONEN_2026_2027,
  PEBEM_INACCESSIBLE_DOKUMENTE,
  PEBEM_BETREIBERPAKET_OFFEN,
  pruefePebemFassung,
  pebemVersionAnhaengen,
  bewertePebemEinheit,
  waehlePebemBundesfassung,
  berechnePebemObergrenzenS113c,
} from "../server/lib/modul-pebem.mjs";
import * as tarifQuellen from "../server/lib/tarifdaten/pflege-pebem-quellen-2026-2027.mjs";

const HEUTE_2026 = "2026-12-31";
const HEUTE_2027 = "2027-01-01";
const runde4 = (x) => Math.round((x + Number.EPSILON) * 10000) / 10000;

describe("Wave 30 PB-35: § 113c Abs. 1 SGB XI Bundeswerte & Modul-Parität", () => {
  it("re-exportiert alle Konstanten identisch aus tarifdaten/pflege-pebem-quellen-2026-2027.mjs", () => {
    expect(PEBEM_QUELLEN_STAND).toBe(tarifQuellen.PEBEM_QUELLEN_STAND);
    expect(PEBEM_RECHTSQUELLEN_2026_2027).toBe(tarifQuellen.PEBEM_RECHTSQUELLEN_2026_2027);
    expect(PEBEM_BUNDESANHALTSWERTE_S113C).toBe(tarifQuellen.PEBEM_BUNDESANHALTSWERTE_S113C);
    expect(PEBEM_BUNDESVERSIONEN_2026_2027).toBe(tarifQuellen.PEBEM_BUNDESVERSIONEN_2026_2027);
    expect(PEBEM_BUNDESLAENDER_LRV_STATUS).toBe(tarifQuellen.PEBEM_BUNDESLAENDER_LRV_STATUS);
    expect(PEBEM_S43B_ABGRENZUNG).toBe(tarifQuellen.PEBEM_S43B_ABGRENZUNG);
    expect(PEBEM_AMBULANT_FN12_ABGRENZUNG).toBe(tarifQuellen.PEBEM_AMBULANT_FN12_ABGRENZUNG);
    expect(PEBEM_INACCESSIBLE_DOKUMENTE).toBe(tarifQuellen.PEBEM_INACCESSIBLE_DOKUMENTE);
    expect(PEBEM_BETREIBERPAKET_OFFEN).toBe(tarifQuellen.PEBEM_BETREIBERPAKET_OFFEN);
  });

  it("lässt PEBEM_STANDARD_VERSIONEN unverändert fail-closed (null/vorlaeufig)", () => {
    expect(Object.isFrozen(PEBEM_STANDARD_VERSIONEN)).toBe(true);
    expect(PEBEM_STANDARD_VERSIONEN).toHaveLength(1);
    expect(PEBEM_STANDARD_VERSIONEN[0]).toMatchObject({
      version: "113c-vorlaeufig-1",
      quellenUrl: "https://www.gesetze-im-internet.de/sgb_11/__113c.html",
      stand: null,
      geprueftAm: null,
      pruefstatus: "vorlaeufig",
      anhaltswerte: null,
      fachkraftAnteilZiel: null,
    });
  });

  it("bildet alle 15 gesetzlichen VZÄ-Obergrenzen aus § 113c Abs. 1 Nr. 1–3 SGB XI exakt und tief eingefroren ab", () => {
    const w = PEBEM_BUNDESANHALTSWERTE_S113C;
    expect(Object.isFrozen(w)).toBe(true);
    expect(Object.isFrozen(w.hilfskraftOhneAusbildung)).toBe(true);
    expect(Object.isFrozen(w.assistenzMinEinJahr)).toBe(true);
    expect(Object.isFrozen(w.fachkraft)).toBe(true);
    expect(Object.isFrozen(w.gesamtVzaeObergrenzeJePg)).toBe(true);
    expect(Object.isFrozen(w.abgeleiteterFachkraftAnteilObergrenzeJePg)).toBe(true);

    expect(w.rechtscharakter).toBe("bundesrechtliche_obergrenze_vzae");
    expect(w.versorgungsformGeltung).toBe("vollstationaer");
    expect(w.epistemischerStatus).toBe(PEBEM_EPISTEMISCHE_MARKER.PRIMAERQUELLE_VERIFIZIERT);

    expect(w.hilfskraftOhneAusbildung).toEqual({
      pg1: 0.0872,
      pg2: 0.1202,
      pg3: 0.1449,
      pg4: 0.1627,
      pg5: 0.1758,
    });
    expect(w.assistenzMinEinJahr).toEqual({
      pg1: 0.0564,
      pg2: 0.0675,
      pg3: 0.1074,
      pg4: 0.1413,
      pg5: 0.1102,
    });
    expect(w.fachkraft).toEqual({
      pg1: 0.077,
      pg2: 0.1037,
      pg3: 0.1551,
      pg4: 0.2463,
      pg5: 0.3842,
    });

    for (const pg of PEBEM_PFLEGEGRADE) {
      const summe = runde4(w.hilfskraftOhneAusbildung[pg] + w.assistenzMinEinJahr[pg] + w.fachkraft[pg]);
      expect(w.gesamtVzaeObergrenzeJePg[pg], `summe ${pg}`).toBe(summe);
      const quote = runde4(w.fachkraft[pg] / summe);
      expect(w.abgeleiteterFachkraftAnteilObergrenzeJePg[pg], `quote ${pg}`).toBe(quote);
    }
    expect(w.abgeleiteterFachkraftAnteilObergrenzeJePg.epistemischerStatus).toBe(
      PEBEM_EPISTEMISCHE_MARKER.RECHNERISCH_ABGELEITET,
    );
    expect(w.abgeleiteterFachkraftAnteilObergrenzeJePg.verbindlicheMindestQuote).toBe(false);

    expect(Object.keys(PEBEM_QUALIFIKATIONSSTUFEN)).toEqual([
      "hilfskraftOhneAusbildung",
      "assistenzMinEinJahr",
      "fachkraft",
    ]);
    expect(PEBEM_QUALIFIKATIONSSTUFEN.hilfskraftOhneAusbildung.mappingModulGruppe).toBe("sonstige");
    expect(PEBEM_QUALIFIKATIONSSTUFEN.assistenzMinEinJahr.mappingModulGruppe).toBe("assistenz");
    expect(PEBEM_QUALIFIKATIONSSTUFEN.fachkraft.mappingModulGruppe).toBe("fachkraft");
    expect(Object.keys(PEBEM_S113C_ABSATZ_UEBERSICHT)).toEqual([
      "abs1", "abs2", "abs3", "abs4", "abs5", "abs6", "abs7", "abs8",
    ]);
  });

  it("hält alle 16 Bundesländer-Landesrahmenverträge strikt null, vorlaeufig und offen_landesrechtlich", () => {
    expect(PEBEM_BUNDESLAND_CODES).toHaveLength(16);
    expect(Object.keys(PEBEM_BUNDESLAENDER_LRV_STATUS)).toHaveLength(16);
    for (const code of PEBEM_BUNDESLAND_CODES) {
      const lrv = PEBEM_BUNDESLAENDER_LRV_STATUS[code];
      expect(Object.isFrozen(lrv)).toBe(true);
      expect(lrv.bundesland).toBe(code);
      expect(lrv.mindestPersonalausstattung).toBeNull();
      expect(lrv.fachkraftAnteilZiel).toBeNull();
      expect(lrv.lrvFundstelle).toBeNull();
      expect(lrv.lrvQuellenUrl).toBeNull();
      expect(lrv.pruefstatus).toBe("vorlaeufig");
      expect(lrv.epistemischerStatus).toBe(PEBEM_EPISTEMISCHE_MARKER.OFFEN_LANDESRECHTLICH);
      expect(lrv.offenerNachweis).toBe(true);
    }
  });
});

describe("Wave 30 PB-35: Übergang 2026→2027 & append-only Versionierung", () => {
  it("validiert beide Bundesversionen über pruefePebemFassung und lässt sie append-only anhängen", () => {
    expect(PEBEM_BUNDESVERSIONEN_2026_2027).toHaveLength(2);
    const [v26, v27] = PEBEM_BUNDESVERSIONEN_2026_2027;

    const p26 = pruefePebemFassung(v26, { heute: HEUTE_2026 });
    expect(p26.ok).toBe(true);
    expect(p26.pruefstatus).toBe("vorlaeufig");
    expect(p26.wirkung).toBe("hinweis");
    expect(p26.veraltet).toBe(false);
    expect(p26.nochNichtGueltig).toBe(false);

    const p27 = pruefePebemFassung(v27, { heute: HEUTE_2027 });
    expect(p27.ok).toBe(true);
    expect(p27.pruefstatus).toBe("vorlaeufig");
    expect(p27.wirkung).toBe("hinweis");
    expect(p27.veraltet).toBe(false);
    expect(p27.nochNichtGueltig).toBe(false);

    const r1 = pebemVersionAnhaengen(PEBEM_STANDARD_VERSIONEN, v26, { heute: HEUTE_2026 });
    expect(r1.ok).toBe(true);
    const r2 = pebemVersionAnhaengen(r1.versionen, v27, { heute: HEUTE_2027 });
    expect(r2.ok).toBe(true);
    expect(r2.versionen).toHaveLength(3);
    expect(PEBEM_STANDARD_VERSIONEN).toHaveLength(1);
    expect(r2.fassung.mappingNiveaus.betreuungS43b).toBeNull();
    expect(Object.isFrozen(r2.fassung.anhaltswerteNachQualifikation)).toBe(true);
  });

  it("löst Stichtage 2025-12-31, 2026-12-31 und 2027-01-01 sowie Bundesland-Prüfung korrekt auf", () => {
    const vor = waehlePebemBundesfassung("2025-12-31");
    expect(vor.ok).toBe(true);
    expect(vor.anwendbar).toBe(false);
    expect(vor.fassung).toBeNull();
    expect(vor.landesrahmenvertragOffen).toBe(true);
    expect(vor.sperrt).toBe(false);

    const am31 = waehlePebemBundesfassung("2026-12-31", { bundesland: "by" });
    expect(am31.ok).toBe(true);
    expect(am31.anwendbar).toBe(true);
    expect(am31.fassung.version).toBe("113c-bund-2026");
    expect(am31.uebergangAbs3Aktiv).toBe(true);
    expect(am31.pflegefachassistenzGesetzAktiv).toBe(false);
    expect(am31.ausbildungsfristAbs3Bis).toBe("2028-12-30");
    expect(am31.landesrahmenvertrag.bundesland).toBe("BY");
    expect(am31.landesrahmenvertrag.mindestPersonalausstattung).toBeNull();
    expect(am31.landesrahmenvertragOffen).toBe(true);
    expect(am31.sperrt).toBe(false);

    const am01 = waehlePebemBundesfassung("2027-01-01", { bundesland: "NW" });
    expect(am01.ok).toBe(true);
    expect(am01.anwendbar).toBe(true);
    expect(am01.fassung.version).toBe("113c-bund-2027");
    expect(am01.uebergangAbs3Aktiv).toBe(false);
    expect(am01.pflegefachassistenzGesetzAktiv).toBe(true);
    expect(am01.landesrahmenvertrag.bundesland).toBe("NW");
    expect(am01.landesrahmenvertragOffen).toBe(true);
    expect(am01.sperrt).toBe(false);

    expect(waehlePebemBundesfassung("2026-02-30").ok).toBe(false);
    expect(waehlePebemBundesfassung("2026-06-01", { bundesland: "XX" }).ok).toBe(false);
    expect(waehlePebemBundesfassung("2026-06-01", { bundesland: 42 }).ok).toBe(false);
  });

  it("lehnt ungültige Qualifikationsstufen, PG-Schlüssel und Werte in anhaltswerteNachQualifikation ab", () => {
    const basis = PEBEM_BUNDESVERSIONEN_2026_2027[0];
    expect(pruefePebemFassung({ ...basis, anhaltswerteNachQualifikation: "falsch" }, { heute: HEUTE_2026 }).ok).toBe(false);
    expect(pruefePebemFassung({ ...basis, anhaltswerteNachQualifikation: { betreuungS43b: { pg1: 0.05 } } }, { heute: HEUTE_2026 }).ok).toBe(false);
    expect(pruefePebemFassung({ ...basis, anhaltswerteNachQualifikation: { fachkraft: { pg6: 0.1 } } }, { heute: HEUTE_2026 }).ok).toBe(false);
    expect(pruefePebemFassung({ ...basis, anhaltswerteNachQualifikation: { fachkraft: { pg1: -0.1 } } }, { heute: HEUTE_2026 }).ok).toBe(false);
    expect(pruefePebemFassung({ ...basis, anhaltswerteNachQualifikation: JSON.parse('{"__proto__":{"pg1":1}}') }, { heute: HEUTE_2026 }).ok).toBe(false);
  });
});

describe("Wave 30 PB-35: berechnePebemObergrenzenS113c, § 43b & FN-12", () => {
  it("berechnet exakte VZÄ-Obergrenzen für eine vollstationäre Pflegeeinheit (2026 und 2027 identische Zahlen)", () => {
    const bewohner = { pg1: 10, pg2: 20, pg3: 30, pg4: 25, pg5: 15 };
    const r26 = berechnePebemObergrenzenS113c(bewohner, {
      stichtag: HEUTE_2026,
      bundesland: "BW",
      betreuung: 5,
    });
    const r27 = berechnePebemObergrenzenS113c(bewohner, {
      stichtag: HEUTE_2027,
      bundesland: "BW",
      betreuung: 5,
    });

    expect(r26.ok).toBe(true);
    expect(r26.zustand).toBe("vorlaeufig");
    expect(r26.pruefstatus).toBe("vorlaeufig");
    expect(r26.wirkung).toBe("hinweis");
    expect(r26.sperrt).toBe(false);
    expect(r26.pebemVersion).toBe("113c-bund-2026");
    expect(r27.pebemVersion).toBe("113c-bund-2027");
    expect(r26.uebergangAbs3Aktiv).toBe(true);
    expect(r27.uebergangAbs3Aktiv).toBe(false);
    expect(r26.pflegefachassistenzGesetzAktiv).toBe(false);
    expect(r27.pflegefachassistenzGesetzAktiv).toBe(true);
    expect(r26.mindestPersonalausstattung).toBeNull();
    expect(r26.landesrahmenvertragOffen).toBe(true);

    // Exakte Sollrechnung:
    // HK:  10*0.0872 + 20*0.1202 + 30*0.1449 + 25*0.1627 + 15*0.1758 = 14.3275
    // ASS: 10*0.0564 + 20*0.0675 + 30*0.1074 + 25*0.1413 + 15*0.1102 = 10.3215
    // FK:  10*0.0770 + 20*0.1037 + 30*0.1551 + 25*0.2463 + 15*0.3842 = 19.4175
    // Sum: 14.3275 + 10.3215 + 19.4175 = 44.0665
    expect(r26.obergrenzen.bewohnerGesamt).toBe(100);
    expect(r26.obergrenzen.hilfskraftOhneAusbildung).toBe(14.3275);
    expect(r26.obergrenzen.assistenzMinEinJahr).toBe(10.3215);
    expect(r26.obergrenzen.fachkraft).toBe(19.4175);
    expect(r26.obergrenzen.gesamt).toBe(44.0665);
    expect(r26.obergrenzen.abgeleiteterFachkraftAnteilObergrenze).toBe(runde4(19.4175 / 44.0665));
    expect(r26.obergrenzen.verbindlicheMindestQuote).toBe(false);
    expect(r26.obergrenzen.betreuungGetrennt).toBe(5);
    expect(r26.obergrenzen).toEqual(r27.obergrenzen);
    expect(Object.isFrozen(r26.obergrenzen)).toBe(true);
    expect(Object.isFrozen(r26.obergrenzen.jePflegegrad)).toBe(true);
  });

  it("trennt ambulante, teilstationäre und gemischte Versorgung strikt ab (FN-12) und schließt § 43b hart aus", () => {
    for (const form of [...PEBEM_AMBULANT_FN12_ABGRENZUNG.nichtAnwendbareFormen, null, "unbekannt"]) {
      const res = berechnePebemObergrenzenS113c({ pg3: 10 }, { stichtag: HEUTE_2026, versorgungsform: form });
      expect(res.ok, String(form)).toBe(true);
      expect(res.zustand, String(form)).toBe("nicht_anwendbar");
      expect(res.obergrenzen, String(form)).toBeNull();
      expect(res.sperrt, String(form)).toBe(false);
      expect(res.grund, String(form)).toMatch(/FN-12/);
    }

    expect(PEBEM_S43B_ABGRENZUNG.in113cAnhaltswertenEnthalten).toBe(false);
    expect(PEBEM_S43B_ABGRENZUNG.inFachkraftquoteZaehlbar).toBe(false);
    expect(PEBEM_S43B_ABGRENZUNG.inPflegekraefteZaehlbar).toBe(false);
    expect(PEBEM_S43B_ABGRENZUNG.schluesselBundeseinheitlich).toBeNull();

    const quals = [
      { id: "q-pfk", name: "Pflegefachkraft", fachkraft: true },
      { id: "q-43b", name: "Betreuungskraft § 43b SGB XI", fachkraft: false, grundlage: "§ 43b SGB XI" },
    ];
    const mit43b = berechnePebemObergrenzenS113c(
      { pg3: 10 },
      { stichtag: HEUTE_2026, qualifikationen: quals, qualifikationenInZaehlung: ["q-pfk", "q-43b"] },
    );
    expect(mit43b.ok).toBe(false);
    expect(mit43b.sperrt).toBe(false);
    expect(mit43b.obergrenzen).toBeNull();
    expect(mit43b.fehler.join(" ")).toMatch(/43b SGB XI/);

    // bewertePebemEinheit mit 113c-bund-2026 bleibt strikt hinweisgebend ohne Mindestquote
    const bew = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", bewohnerNachPflegegrad: { pg1: 1, pg2: 2, pg3: 3, pg4: 2, pg5: 1 }, fachkraefte: 3, pflegekraefte: 6, betreuung: 1 },
      { fassung: PEBEM_BUNDESVERSIONEN_2026_2027[0], heute: HEUTE_2026 },
    );
    expect(bew.ok).toBe(true);
    expect(bew.zustand).toBe("vorlaeufig");
    expect(bew.sperrt).toBe(false);
    expect(bew.kennzahlen.fachkraftAnteilZiel).toBeNull();
    expect(bew.kennzahlen.zielErreicht).toBeNull();
    expect(bew.kennzahlen.betreuungGetrennt).toBe(1);
    expect(bew.kennzahlen.anhaltswerte).toEqual(PEBEM_BUNDESANHALTSWERTE_S113C.gesamtVzaeObergrenzeJePg);
  });

  it("fängt fehlende/null/negative/NaN/Infinity/Überlauf/-0/Doppel-Keys und fehlenden Stichtag sauber ab", () => {
    const leer = berechnePebemObergrenzenS113c({ pg1: -0, pg2: 0 }, { betreuung: -0 });
    expect(leer.ok).toBe(true);
    expect(leer.sperrt).toBe(false);
    expect(leer.pebemVersion).toBe("113c-abs1-matrix");
    expect(Object.is(leer.obergrenzen.bewohnerGesamt, 0)).toBe(true);
    expect(Object.is(leer.obergrenzen.gesamt, 0)).toBe(true);
    expect(Object.is(leer.obergrenzen.betreuungGetrennt, 0)).toBe(true);
    expect(leer.obergrenzen.abgeleiteterFachkraftAnteilObergrenze).toBeNull();
    expect(leer.fehlendeGrade).toEqual(["pg3", "pg4", "pg5"]);
    expect(leer.warnungen.join(" ")).toMatch(/Kein Stichtag/);

    for (const bad of [null, [], "abc", { pg0: 1 }, { pg1: -1 }, { pg1: Number.NaN }, { pg1: Number.POSITIVE_INFINITY }, { pg1: 1, 1: 2 }, { pg1: 1e12 }]) {
      const r = berechnePebemObergrenzenS113c(bad, { stichtag: HEUTE_2026 });
      expect(r.ok, JSON.stringify(bad)).toBe(false);
      expect(r.sperrt).toBe(false);
      expect(r.obergrenzen).toBeNull();
    }

    expect(berechnePebemObergrenzenS113c({ pg1: 1 }, { stichtag: "2026-02-30" }).ok).toBe(false);
    expect(berechnePebemObergrenzenS113c({ pg1: 1 }, { stichtag: HEUTE_2026, bundesland: "ZZ" }).ok).toBe(false);
    expect(berechnePebemObergrenzenS113c({ pg1: 1 }, { stichtag: HEUTE_2026, betreuung: -1 }).ok).toBe(false);
  });
});

describe("Wave 30 PB-35: Quellen-URLs, unzugängliche Dokumente & Betreiberpaket", () => {
  it("verwendet ausschließlich gültige https://-URLs ohne Redirects und dokumentiert unzugängliche Dokumente und 8-Felder-Betreiberpaket", () => {
    expect(PEBEM_RECHTSQUELLEN_2026_2027.length).toBeGreaterThanOrEqual(6);
    for (const q of PEBEM_RECHTSQUELLEN_2026_2027) {
      expect(q.url.startsWith("https://")).toBe(true);
      expect(q.url).not.toContain("vertexaisearch.cloud.google.com");
      expect(Object.values(PEBEM_EPISTEMISCHE_MARKER)).toContain(q.epistemischerStatus);
    }

    expect(PEBEM_INACCESSIBLE_DOKUMENTE.length).toBeGreaterThanOrEqual(5);
    for (const d of PEBEM_INACCESSIBLE_DOKUMENTE) {
      expect(d.portalUrl.startsWith("https://")).toBe(true);
      expect(d.grund.length).toBeGreaterThan(10);
      expect(d.offenerPruefbedarf.length).toBeGreaterThan(10);
    }

    expect(PEBEM_BETREIBERPAKET_OFFEN).toHaveLength(1);
    const bp = PEBEM_BETREIBERPAKET_OFFEN[0];
    expect(Object.keys(bp)).toEqual([
      "id",
      "bereich",
      "art",
      "status",
      "verantwortlich",
      "benoetigteAngaben",
      "grund",
      "naechsterSchritt",
    ]);
    expect(bp.status).toBe("offen");
    expect(JSON.stringify(bp)).not.toMatch(/secret|token|password|api[_-]?key/i);

    const kh = tarifQuellen.PEBEM_KRANKENHAUS_ABGRENZUNG_2026;
    expect(Object.isFrozen(kh)).toBe(true);
    expect(Object.isFrozen(kh.ppbvPpr20)).toBe(true);
    expect(Object.isFrozen(kh.ppugv7AendV)).toBe(true);
    expect(kh.nichtBetroffenS113c).toBe(true);
    expect(kh.ppbvPpr20).toMatchObject({ status: "aufgehoben", aufgehobenAb: "2026-07-30" });
    expect(kh.ppugv7AendV).toMatchObject({
      status: "in_kraft",
      bgbl: "BGBl. 2026 I Nr. 334",
      verkuendetAm: "2026-11-09",
      inkraftAb: "2026-11-10",
      url: "https://www.recht.bund.de/eli/bund/bgbl-1/2026/334",
    });
  });
});
