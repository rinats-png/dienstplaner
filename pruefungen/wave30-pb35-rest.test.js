/* ==========================================================================
   Wave 30 / Worker 04 — PB-35 Restliche Branchen (8 Z5-Pakete / 25 Regeln)
   Prüft Vollständigkeit, Quellen-URLs, 2026->2027-Rollover, 6-/8-Feld-Metadaten
   und fail-closed null-Verhalten gegen branchenkatalog.mjs & paketstand.mjs.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { AKTIVE_BRANCHEN_Z5, REGELN_BRANCHEN } from "../server/lib/branchenkatalog.mjs";
import { PAKET_FREIGABEN, paketZustand } from "../server/lib/paketstand.mjs";
import {
  AKTIVE_Z5_BRANCHENPAKETE_8,
  ACHT_FELD_BETREIBERPAKET_SCHLUESSEL,
  BETREIBERPAKET_PB35_REST_8FELD,
  BRANCHEN_REGELN_25_SCHEMA,
  BRANCHEN_REGELN_25_STAND,
  BRANCHEN_REGELN_25_VERSION,
  EPISTEMISCHE_MARKER,
  GESETZLICHE_BASISWERTE_2026_2027,
  NICHT_OEFFENTLICHE_DOKUMENTE_6FELD,
  REGELN_BRANCHEN_AUDIT_25,
  SECHS_FELD_META_SCHLUESSEL,
  Z5_PAKETE_AUDIT_8,
  auditZusammenfassung,
  holeGesetzlichenWertAmStichtag,
  pruefeBranchenRegeln25Stand,
  regelnFuerPaket,
} from "../server/lib/tarifdaten/branchen-regeln-25-2026-2027.mjs";

const ERWARTETE_PAKETE = [
  "industrie",
  "klinik",
  "pflege",
  "sicherheit",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
];

describe("W30 PB-35 Rest: 8 Z5-Branchenpakete & 25/25 REGELN_BRANCHEN", () => {
  it("besteht die eigene Datenintegritäts-Selbstprüfung vollständig", () => {
    const erg = pruefeBranchenRegeln25Stand();
    expect(erg.fehler).toEqual([]);
    expect(erg.ok).toBe(true);
    expect(BRANCHEN_REGELN_25_SCHEMA).toBe("centric.branchen-regeln-25");
    expect(BRANCHEN_REGELN_25_STAND).toBe("2026-12-27");
    expect(BRANCHEN_REGELN_25_VERSION).toMatch(/^2026\.12-/);
  });

  it("deckt exakt alle 8 zugelassenen Z5-Pakete ab (Parität mit branchenkatalog & paketstand)", () => {
    expect([...AKTIVE_Z5_BRANCHENPAKETE_8].sort()).toEqual([...ERWARTETE_PAKETE].sort());
    expect([...AKTIVE_Z5_BRANCHENPAKETE_8].sort()).toEqual([...AKTIVE_BRANCHEN_Z5].sort());
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...ERWARTETE_PAKETE].sort());
    expect(Z5_PAKETE_AUDIT_8.map((p) => p.id).sort()).toEqual([...ERWARTETE_PAKETE].sort());

    for (const p of Z5_PAKETE_AUDIT_8) {
      expect(paketZustand(p.id), p.id).toBe(5);
      expect(p.g9ZustandCode, p.id).toBe(5);
      expect(Object.isFrozen(p), p.id).toBe(true);
      expect(regelnFuerPaket(p.id).length, p.id).toBeGreaterThan(0);
    }

    const driftPakete = Z5_PAKETE_AUDIT_8.filter((p) => p.g9ZustandMatrix2026_12_24 !== p.g9ZustandCode).map((p) => p.id).sort();
    expect(driftPakete).toEqual(["ambulante_pflege", "komplexe_wechselschicht", "logistik", "werk_objektschutz"]);
    for (const p of Z5_PAKETE_AUDIT_8.filter((x) => driftPakete.includes(x.id))) {
      expect(p.driftMatrixVsCode).toMatch(/paketstand\.mjs/);
    }
  });

  it("deckt exakt alle 25/25 REGELN_BRANCHEN-IDs ohne Duplikate oder Sperrwirkung ab", () => {
    const katalogIds = REGELN_BRANCHEN.map((r) => r.id).sort();
    const auditIds = REGELN_BRANCHEN_AUDIT_25.map((r) => r.id).sort();
    expect(katalogIds).toHaveLength(25);
    expect(auditIds).toEqual(katalogIds);

    for (const r of REGELN_BRANCHEN_AUDIT_25) {
      const quelle = REGELN_BRANCHEN.find((x) => x.id === r.id);
      expect(quelle, r.id).toBeTruthy();
      expect(r.modul, r.id).toBe(quelle.modul);
      expect(r.typ, r.id).toBe(quelle.typ);
      expect(r.ebene, r.id).toBe(quelle.ebene);
      expect(r.sperrt, r.id).toBe(false);
      expect(Object.isFrozen(r), r.id).toBe(true);
    }
  });

  it("liefert konsistente 2026->2027-Rollover-Werte aus verifizierten Primärquellen", () => {
    /* MiLoV5: 13,90 EUR (2026) -> 14,60 EUR (2027) */
    expect(holeGesetzlichenWertAmStichtag("MILOG-MILOV5-2026-2027", "2026-12-31")?.wert).toBe(13.9);
    expect(holeGesetzlichenWertAmStichtag("MILOG-MILOV5-2026-2027", "2027-01-01")?.wert).toBe(14.6);

    /* 6. PflegeArbbV (bis 2026-06-30, BGBl. 2023 I Nr. 336) -> 7. PflegeArbbV (2026-07-01 / 2027-07-01, BGBl. 2026 I Nr. 58) */
    const hilfsVor = holeGesetzlichenWertAmStichtag("PFLEGEARBBV7-HILFSKRAFT", "2026-06-30");
    expect(hilfsVor?.wert).toBe(16.1);
    expect(hilfsVor?.epistemischerMarker).toBe(EPISTEMISCHE_MARKER.PRIMAERQUELLE);
    expect(hilfsVor?.pruefstatus).toBe("geprueft");
    expect(holeGesetzlichenWertAmStichtag("PFLEGEARBBV7-QUAL-HILFSKRAFT", "2026-06-30")?.wert).toBe(17.35);
    expect(holeGesetzlichenWertAmStichtag("PFLEGEARBBV7-FACHKRAFT", "2026-06-30")?.wert).toBe(20.5);

    expect(holeGesetzlichenWertAmStichtag("PFLEGEARBBV7-HILFSKRAFT", "2026-07-01")?.wert).toBe(16.52);
    expect(holeGesetzlichenWertAmStichtag("PFLEGEARBBV7-HILFSKRAFT", "2027-07-01")?.wert).toBe(16.95);
    expect(holeGesetzlichenWertAmStichtag("PFLEGEARBBV7-QUAL-HILFSKRAFT", "2026-07-01")?.wert).toBe(17.8);
    expect(holeGesetzlichenWertAmStichtag("PFLEGEARBBV7-QUAL-HILFSKRAFT", "2027-07-01")?.wert).toBe(18.26);
    expect(holeGesetzlichenWertAmStichtag("PFLEGEARBBV7-FACHKRAFT", "2026-07-01")?.wert).toBe(21.03);
    expect(holeGesetzlichenWertAmStichtag("PFLEGEARBBV7-FACHKRAFT", "2027-07-01")?.wert).toBe(21.58);
    expect(holeGesetzlichenWertAmStichtag("PFLEGEARBBV7-MEHRURLAUB", "2026-12-27")?.wert).toBe(9);

    /* Fahrpersonalrecht, BKrFQG/BKrFQV & ArbZG § 21a */
    const bkrfq = holeGesetzlichenWertAmStichtag("BKRFQG-2021-RAHMEN", "2026-12-27");
    expect(bkrfq?.quellenUrl).toBe("https://www.gesetze-im-internet.de/bkrfqg_2020/__5.html");
    expect(bkrfq?.epistemischerMarker).toBe(EPISTEMISCHE_MARKER.PRIMAERQUELLE);
    expect(bkrfq?.pruefstatus).toBe("vorlaeufig");
    expect(bkrfq?.wert).toEqual({
      rhythmusJahre: 5,
      abweichungMinJahre: 3,
      abweichungMaxJahre: 7,
      weiterbildungUnterrichtseinheiten: 35,
      einheitMinuten: 60,
      mindestEinheitUe: 7,
    });
    expect(holeGesetzlichenWertAmStichtag("ARBZG-21A-WOCHENHOECHST-SCHNITT", "2026-12-27")?.wert).toBe(48);
    expect(holeGesetzlichenWertAmStichtag("ARBZG-21A-WOCHENHOECHST-MAX", "2026-12-27")?.wert).toBe(60);
    expect(holeGesetzlichenWertAmStichtag("EU561-2026-AB-2KOMMA5T", "2026-06-30")).toBeNull();
    expect(holeGesetzlichenWertAmStichtag("EU561-2026-AB-2KOMMA5T", "2026-07-01")?.wert).toEqual({
      schwelleTonnenExklusiv: 2.5,
      obergrenzeTonnenInklusiv: 3.5,
      kontrollgeraet: "Smart Tachograph Gen2V2",
    });
    expect(holeGesetzlichenWertAmStichtag("FPERSG-FPERSV-INLAND", "2026-12-27")?.wert).toEqual({
      schwelleTonnenExklusiv: 2.8,
      obergrenzeTonnenInklusiv: 3.5,
    });

    /* ArbZG, JArbSchG, MuSchG, BUrlG, PflFAssG */
    expect(holeGesetzlichenWertAmStichtag("ARBZG-5-RUHEZEIT", "2027-01-01")?.wert).toBe(11);
    expect(holeGesetzlichenWertAmStichtag("ARBZG-11-SONNTAGE-FREI-JAHR", "2027-01-01")?.wert).toBe(15);
    expect(holeGesetzlichenWertAmStichtag("JARBSCHG-13-FREIZEIT", "2027-01-01")?.wert).toBe(12);
    expect(holeGesetzlichenWertAmStichtag("MUSCHG-4-5-6-ARBEITSZEIT", "2027-01-01")?.wert.ruhezeitStd).toBe(11);
    expect(holeGesetzlichenWertAmStichtag("BURLG-3-MINDESTURLAUB", "2027-01-01")?.wert).toBe(24);
    expect(holeGesetzlichenWertAmStichtag("PFLFASSG-2027-EINFUEHRUNG", "2026-12-31")).toBeNull();
    expect(holeGesetzlichenWertAmStichtag("PFLFASSG-2027-EINFUEHRUNG", "2027-01-01")?.wert.ausbildungVollzeitMonate).toBe(18);

    /* TVöD Rollover 2026 -> 2027 -> offenes Ende ab 2027-04-01 */
    const tvoed2026 = holeGesetzlichenWertAmStichtag("TVOED-BASIS-2026-2027", "2026-12-31");
    expect(tvoed2026?.wert.urlaubArbeitstage5TageWoche).toBe(30);
    expect(tvoed2026?.pruefstatus).toBe("vorlaeufig");
    const tvoed2027 = holeGesetzlichenWertAmStichtag("TVOED-BASIS-2026-2027", "2027-01-01");
    expect(tvoed2027?.wert.urlaubArbeitstage5TageWoche).toBe(31);
    expect(tvoed2027?.wert.zulagenDynamisiert).toBe(true);
    const tvoedOffen = holeGesetzlichenWertAmStichtag("TVOED-BASIS-2026-2027", "2027-04-01");
    expect(tvoedOffen?.wert).toBeNull();
    expect(tvoedOffen?.pruefstatus).toBe("vorlaeufig");
    expect(tvoedOffen?.epistemischerMarker).toBe(EPISTEMISCHE_MARKER.UNBESTAETIGT_NULL);

    /* TV-L Wochenstunden bleiben strikt null */
    expect(holeGesetzlichenWertAmStichtag("TVL-BASIS-2026-2027", "2026-04-01")?.wert.wochenstunden).toBeNull();
    expect(holeGesetzlichenWertAmStichtag("TVL-BASIS-2026-2027", "2027-03-01")?.wert.entgelterhoehungProzent).toBe(2.0);

    /* 7. PpUGVÄndV (BGBl. 2026 I Nr. 334, in Kraft 2026-11-10) verifiziert; kombinierter PPP-RL-Verweis bleibt null */
    expect(holeGesetzlichenWertAmStichtag("PPUGV-2026-7AENDV", "2026-11-09")).toBeNull();
    const ppugv7 = holeGesetzlichenWertAmStichtag("PPUGV-2026-7AENDV", "2026-11-10");
    expect(ppugv7?.pruefstatus).toBe("geprueft");
    expect(ppugv7?.epistemischerMarker).toBe(EPISTEMISCHE_MARKER.PRIMAERQUELLE);
    expect(ppugv7?.quellenUrl).toBe("https://www.recht.bund.de/eli/bund/bgbl-1/2026/334");
    expect(ppugv7?.wert).toMatchObject({ bgblNummer: "2026 I Nr. 334", inKraftAm: "2026-11-10" });
    const ppprl = holeGesetzlichenWertAmStichtag("KLINIK-PPUGV-PPPRL-VERWEIS", "2026-12-27");
    expect(ppprl?.wert).toBeNull();
    expect(ppprl?.pruefstatus).toBe("vorlaeufig");
    expect(ppprl?.hinweis).toContain("6. ÄndV BGBl. 2025 I Nr. 267");
    expect(ppprl?.hinweis).toContain("7. ÄndV BGBl. 2026 I Nr. 334");
    expect(ppprl?.hinweis).not.toContain("Rechtsstand 2023");
  });

  it("arbeitet fail-closed bei ungültigen Stichtagen, unbekannten Paketen/IDs und null-Feldern", () => {
    expect(holeGesetzlichenWertAmStichtag("MILOG-MILOV5-2026-2027", "2026-02-30")).toBeNull();
    expect(holeGesetzlichenWertAmStichtag("MILOG-MILOV5-2026-2027", "kein-datum")).toBeNull();
    expect(holeGesetzlichenWertAmStichtag("UNBEKANNT-ID", "2026-12-27")).toBeNull();
    expect(regelnFuerPaket("gastronomie")).toEqual([]);
    expect(regelnFuerPaket("__proto__")).toEqual([]);

    for (const r of REGELN_BRANCHEN_AUDIT_25.filter((x) => x.loesungsStatus === "unbestaetigt_null")) {
      expect(r.aufgeloesterGesetzlicherWert, r.id).toBeNull();
      expect(r.offenerTarifOderBetriebsWert, r.id).toBeNull();
      expect(r.pruefstatus, r.id).toBe("vorlaeufig");
      expect(r.dokumentMetaIds.length, r.id).toBeGreaterThan(0);
    }

    for (const b of GESETZLICHE_BASISWERTE_2026_2027) {
      expect(b.quellenUrl, b.id).toMatch(/^https:\/\/[^\s]+$/);
      expect(Object.isFrozen(b), b.id).toBe(true);
    }

    for (const d of NICHT_OEFFENTLICHE_DOKUMENTE_6FELD) {
      for (const k of SECHS_FELD_META_SCHLUESSEL) {
        expect(d[k], `${d.id}.${k}`).toBeTruthy();
      }
    }

    for (const bp of BETREIBERPAKET_PB35_REST_8FELD) {
      for (const k of ACHT_FELD_BETREIBERPAKET_SCHLUESSEL) {
        expect(bp[k], `${bp.id}.${k}`).not.toBeUndefined();
      }
      expect(JSON.stringify(bp)).not.toMatch(/API_KEY|SECRET|PASSWORD|TOKEN/i);
    }

    const bpById = Object.fromEntries(BETREIBERPAKET_PB35_REST_8FELD.map((bp) => [bp.id, bp]));
    expect(bpById["BP-PB35-REST-01"].blocker).toBe(false);
    expect(bpById["BP-PB35-REST-01"].prioritaet).toBe("niedrig");
    expect(bpById["BP-PB35-REST-01"].benoetigteAktion).toMatch(/modul-tourenplan\.mjs/);
    expect(bpById["BP-PB35-REST-02"].blocker).toBe(false);
    expect(bpById["BP-PB35-REST-03"].blocker).toBe(true);
    expect(bpById["BP-PB35-REST-04"].blocker).toBe(true);
    expect(bpById["BP-PB35-REST-05"].blocker).toBe(false);

    const tourenWegezeit = REGELN_BRANCHEN_AUDIT_25.find((r) => r.id === "TOUREN-WEGEZEIT-01");
    expect(tourenWegezeit?.rollover2027).toMatch(/modul-tourenplan\.mjs/);
    expect(tourenWegezeit?.rollover2027).not.toMatch(/bereinigen/i);

    const bewachv = holeGesetzlichenWertAmStichtag("GEWO-34A-BEWACHV", "2026-12-27");
    expect(bewachv?.wert).toBeNull();
    expect(bewachv?.pruefstatus).toBe("vorlaeufig");
    expect(bewachv?.hinweis).toMatch(/§ 21 Abs\. 4 BewachV/);
    expect(bewachv?.hinweis).toMatch(/3\. auf die Entstehung folgenden Kalenderjahres/);
    expect(bewachv?.hinweis).toMatch(/Beschäftigungsverhältnis endete/);
  });

  it("liefert konsistente Zählsummen in auditZusammenfassung()", () => {
    const z = auditZusammenfassung();
    expect(z.pakete8Gesamt).toBe(8);
    expect(z.regeln25Gesamt).toBe(25);
    expect(z.regelnAufgeloestGesetzlich + z.regelnTeilaufgeloest + z.regelnNochNull).toBe(25);
    expect(z.basisAufgeloestPrimaer + z.basisOeffentlichVorlaeufig + z.basisNochNull).toBe(z.basisGesamt);
    expect(z.nichtOeffentlicheDokumente6Feld).toBe(NICHT_OEFFENTLICHE_DOKUMENTE_6FELD.length);
    expect(z.betreiberpaket8Feld).toBe(BETREIBERPAKET_PB35_REST_8FELD.length);
  });
});
