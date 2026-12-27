/* ==========================================================================
   WAVE 30 — PB-35 BDSW PRIMÄRQUELLEN 2026→2027

   Prüft:
     1. Schema-Integrität, Unveränderlichkeit (deep freeze), alle 16 Bundesländer
        und keine Redirect-/Proxy-URLs.
     2. Korrekten 2026→2027-Jahreswechsel (MiLoV5, BW, HE, TH, HB 01.02.2027,
        BY Nachwirkung/Verhandlung, NW/SH Abschluss mit offener AVE).
     3. Fail-closed Null-Disziplin: jedes `NICHT_OEFFENTLICH_OFFEN`-Element hat
        strikt `wert: null` und alle 6 Pflicht-Metadatenfelder.
     4. Saubere Fehlerabweisung bei unbekanntem Bundesland oder ungültigem
        Stichtag (kein Fallback, keine Systemuhr, keine erfundenen Sätze).
     5. Abgrenzung Bundesrecht (§ 3b EStG vs. ArbZG § 6, BewachV/Destatis).
   ========================================================================== */
import { describe, expect, it } from "vitest";
import {
  BDSW_BUNDESGESETZE,
  BDSW_BUNDESLAENDER_CODES,
  BDSW_FUNKTIONS_ID,
  BDSW_LAENDER_QUELLEN,
  BDSW_QUELLEN_SCHEMA,
  EPISTEMISCHE_MARKER,
  bdswOffeneDokumente,
  bdswQuellenFuerLand,
  bdswValidiereQuellenbestand,
  bdswZusammenfassungJeLand,
} from "../server/lib/tarifdaten/bdsw-quellen-2026-2027.mjs";

const finde = (liste, schluessel) => liste.find((e) => e.schluessel === schluessel);

function pruefeRekursivEingefroren(wert, gesehen = new WeakSet(), pfad = "root") {
  if (wert === null || typeof wert !== "object") return;
  if (gesehen.has(wert)) return;
  gesehen.add(wert);
  expect(Object.isFrozen(wert), `${pfad} ist nicht eingefroren`).toBe(true);
  if (Array.isArray(wert)) {
    for (let i = 0; i < wert.length; i += 1) {
      pruefeRekursivEingefroren(wert[i], gesehen, `${pfad}[${i}]`);
    }
  } else {
    for (const [schluessel, kind] of Object.entries(wert)) {
      pruefeRekursivEingefroren(kind, gesehen, `${pfad}.${schluessel}`);
    }
  }
}

describe("Wave 30 PB-35 BDSW — Schema-Integrität & Primärquellen-Hygiene", () => {
  it("besteht die Selbstprüfung für alle 16 Bundesländer und Bundesgesetze", () => {
    const res = bdswValidiereQuellenbestand();
    expect(res.fehler).toEqual([]);
    expect(res.ok).toBe(true);
    expect(Object.keys(BDSW_LAENDER_QUELLEN).sort()).toEqual([...BDSW_BUNDESLAENDER_CODES].sort());
    expect(BDSW_BUNDESLAENDER_CODES).toHaveLength(16);
  });

  it("ist rekursiv eingefroren und nutzt ausschließlich erlaubte Marker ohne Redirect-URLs", () => {
    pruefeRekursivEingefroren(BDSW_BUNDESGESETZE, new WeakSet(), "BDSW_BUNDESGESETZE");
    pruefeRekursivEingefroren(BDSW_BUNDESLAENDER_CODES, new WeakSet(), "BDSW_BUNDESLAENDER_CODES");
    pruefeRekursivEingefroren(BDSW_LAENDER_QUELLEN, new WeakSet(), "BDSW_LAENDER_QUELLEN");
    pruefeRekursivEingefroren(EPISTEMISCHE_MARKER, new WeakSet(), "EPISTEMISCHE_MARKER");

    const alle = [
      ...BDSW_BUNDESGESETZE,
      ...BDSW_BUNDESLAENDER_CODES.flatMap((c) => BDSW_LAENDER_QUELLEN[c].eintraege),
    ];
    for (const e of alle) {
      expect(EPISTEMISCHE_MARKER).toContain(e.marker);
      expect(e.funktions_id).toBe(BDSW_FUNKTIONS_ID);
      if (e.quellenUrl !== null) {
        expect(e.quellenUrl.startsWith("https://")).toBe(true);
        expect(e.quellenUrl).not.toMatch(/vertexaisearch\.cloud\.google\.com/i);
        if (new URL(e.quellenUrl).pathname === "/") {
          expect(typeof e.quellenHinweis).toBe("string");
          expect(e.quellenHinweis.trim().length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("hält jedes offene Dokument fail-closed auf wert: null mit Pflicht-Metadaten", () => {
    const offen = bdswOffeneDokumente();
    expect(offen.length).toBeGreaterThanOrEqual(20);
    for (const d of offen) {
      expect(d.marker).toBe("NICHT_OEFFENTLICH_OFFEN");
      expect(d.wert).toBeNull();
      expect(d.funktions_id).toBe("PB-35");
      expect(d.dokumentname.trim().length).toBeGreaterThan(0);
      expect(d.herausgeber.trim().length).toBeGreaterThan(0);
      expect(d.fassung.trim().length).toBeGreaterThan(0);
      expect(d.fehlende_info.trim().length).toBeGreaterThan(0);
      expect(d.bezugsquelle.trim().length).toBeGreaterThan(0);
      expect(d.land).toBeTruthy();
    }
  });
});

describe("Wave 30 PB-35 BDSW — 2026→2027 Rollover & Stichtagsauswahl", () => {
  it("wechselt den gesetzlichen Mindestlohn (MiLoV5) exakt am 2027-01-01 von 13,90 € auf 14,60 €", () => {
    const bw2026 = bdswQuellenFuerLand("BW", "2026-12-31");
    const bw2027 = bdswQuellenFuerLand("BW", "2027-01-01");
    expect(bw2026.mindestlohnEurJeStunde).toBe(13.90);
    expect(bw2027.mindestlohnEurJeStunde).toBe(14.60);
  });

  it("wählt in BW, HE und TH am 2027-01-01 die 2027er-Stufe (15,70 €/h)", () => {
    for (const code of ["BW", "HE", "TH"]) {
      const r26 = bdswQuellenFuerLand(code, "2026-12-31");
      const r27 = bdswQuellenFuerLand(code, "2027-01-01");
      const l26 = r26.eintraege.filter((e) => e.kategorie === "stundenlohn" && e.marker !== "NICHT_OEFFENTLICH_OFFEN");
      const l27 = r27.eintraege.filter((e) => e.kategorie === "stundenlohn" && e.marker !== "NICHT_OEFFENTLICH_OFFEN");
      expect(l26.some((e) => e.wert === 15.14 || e.wert === 15.15)).toBe(true);
      expect(l27.some((e) => e.wert === 15.70)).toBe(true);
      expect(l27.some((e) => e.wert === 15.14 || e.wert === 15.15)).toBe(false);
    }
  });

  it("bildet in Bremen die verzögerte Erhöhung erst zum 2027-02-01 exakt ab", () => {
    const feb26 = bdswQuellenFuerLand("HB", "2026-02-28");
    const mar26 = bdswQuellenFuerLand("HB", "2026-03-01");
    const jan27 = bdswQuellenFuerLand("HB", "2027-01-15");
    const feb27 = bdswQuellenFuerLand("HB", "2027-02-01");

    expect(finde(feb26.eintraege, "eg.objektschutz.2026_01")?.wert).toBe(14.60);
    expect(finde(mar26.eintraege, "eg.objektschutz.2026_03")?.wert).toBe(15.15);
    expect(finde(jan27.eintraege, "eg.objektschutz.2026_03")?.wert).toBe(15.15);
    expect(finde(jan27.eintraege, "eg.objektschutz.2027_02")).toBeUndefined();
    expect(finde(feb27.eintraege, "eg.objektschutz.2027_02")?.wert).toBe(15.70);
    expect(jan27.rolloverHinweis).toMatch(/greift erst ab 2027-02-01/);
    expect(feb27.rolloverHinweis).toMatch(/seit 2027-02-01 aktiv/);
    expect(feb27.rolloverHinweis).not.toMatch(/greift erst/);
  });

  it("kennzeichnet für BW-NSL die regelmäßige AVE-Ausnahme laut zoll.de (§ 2 Abschn. I Nr. 2)", () => {
    const bw26 = bdswQuellenFuerLand("BW", "2026-12-31");
    const bw27 = bdswQuellenFuerLand("BW", "2027-01-01");
    expect(bw26.vertraege[0].hinweis).toMatch(/§ 2 Abschn\. I Nr\. 2/);
    expect(bw26.vertraege[0].hinweis).toMatch(/betriebseigene Notruf- und Serviceleitstellen/i);
    for (const [res, key] of [[bw26, "eg.nsl.2026"], [bw27, "eg.nsl.2027"]]) {
      const eintrag = finde(res.eintraege, key);
      expect(eintrag?.hinweis).toMatch(/zoll\.de/);
      expect(eintrag?.hinweis).toMatch(/§ 2 Abschn\. I Nr\. 2/);
      expect(eintrag?.hinweis).toMatch(/betriebseigene Notruf- und Serviceleitstellen/i);
      expect(eintrag?.hinweis).toMatch(/ausgenommen/i);
    }
  });

  it("kennzeichnet Bayern 2027 ehrlich als Nachwirkung/Verhandlung ohne erfundene 2027-Sätze", () => {
    const by26 = bdswQuellenFuerLand("BY", "2026-12-31");
    const by27 = bdswQuellenFuerLand("BY", "2027-01-01");
    expect(by26.nachwirkung).toBe(false);
    expect(finde(by26.eintraege, "zuschlag.nacht")?.wert).toBe(23);
    expect(finde(by26.eintraege, "zuschlag.sonntag_tag")?.wert).toBe(26);
    expect(finde(by26.eintraege, "zuschlag.feiertag_nacht")?.wert).toBe(77);

    expect(by27.nachwirkung).toBe(true);
    expect(finde(by27.eintraege, "zuschlag.nacht")).toBeUndefined();
    const offen27 = finde(by27.offeneEintraege, "ltv.anschluss_2027");
    expect(offen27).toBeDefined();
    expect(offen27.wert).toBeNull();
  });

  it("trennt in NRW und SH abgeschlossene 2027er-LTV ohne AVE ehrlich von AVE-Verträgen", () => {
    const nw26 = bdswQuellenFuerLand("NW", "2026-12-31");
    const nw27 = bdswQuellenFuerLand("NW", "2027-01-01");
    expect(nw26.vertraege[0].ave).toBe(true);
    expect(finde(nw26.eintraege, "eg.objektschutz.2026")?.wert).toBe(15.11);
    expect(nw27.vertraege[0].ave).toBe(false);
    expect(nw27.vertraege[0].status).toBe("abgeschlossen_ave_offen");
    expect(finde(nw27.eintraege, "eg.objektschutz.2027")?.wert).toBe(15.70);

    const sh27 = bdswQuellenFuerLand("SH", "2027-01-01");
    expect(sh27.vertraege[0].ave).toBe(false);
    expect(finde(sh27.eintraege, "ltv2027.erhoehung_prozent")?.wert).toBe(3.97);
    expect(finde(sh27.eintraege, "eg.fachkraft_sicherheit.2027")?.wert).toBe(17.63);
    expect(finde(sh27.eintraege, "zulage.drohnenabwehr.2027")?.wert).toBe(1.5);
    expect(finde(sh27.eintraege, "zulage.drohnenabwehr.2027")?.marker).toBe("VERIFIZIERT_VERBAND");
    expect(finde(sh27.offeneEintraege, "eg.objektschutz_und_zulagen")?.wert).toBeNull();
  });

  it("markiert NI (allgemeiner GÖD-LTV) und SN (GÖD) ehrlich als nicht allgemeinverbindlich", () => {
    const ni = bdswQuellenFuerLand("NI", "2026-12-27");
    const sn = bdswQuellenFuerLand("SN", "2026-12-27");
    expect(ni.aveStatus).toBe("allgemeiner_ltv_nicht_ave_sparten_ave");
    expect(ni.vertraege.find((v) => v.id === "ni-ltv-goed-2026-2027")?.ave).toBe(false);
    expect(ni.vertraege.filter((v) => v.ave)).toHaveLength(2);
    expect(sn.aveStatus).toBe("nicht_allgemeinverbindlich");
    expect(finde(sn.eintraege, "mehrarbeit.schwelle_monatsstunden")?.wert).toBe(221);
  });
});

describe("Wave 30 PB-35 BDSW — Bundesland-Abfrage, Bundesrecht & Fail-Closed", () => {
  it("normalisiert Länderkürzel und weist unbekannte Länder oder ungültige Daten fail-closed ab", () => {
    const be = bdswQuellenFuerLand(" be ", "2026-07-02");
    expect(be?.schema).toBe(BDSW_QUELLEN_SCHEMA);
    expect(be?.land).toBe("BE");
    expect(be?.aveFundstellen[0]).toContain("BAnz AT 02.07.2026 B8");

    expect(bdswQuellenFuerLand("XX", "2026-12-27")).toBeNull();
    expect(bdswQuellenFuerLand("", "2026-12-27")).toBeNull();
    expect(bdswQuellenFuerLand(null, "2026-12-27")).toBeNull();
    expect(bdswQuellenFuerLand("BW", "2026-02-30")).toBeNull();
    expect(bdswQuellenFuerLand("BW", "nicht-ein-datum")).toBeNull();
    expect(bdswOffeneDokumente("XX")).toBeNull();
    expect(bdswZusammenfassungJeLand("2026-13-01")).toBeNull();
  });

  it("trennt § 3b EStG (20:00–06:00) von ArbZG § 6 (23:00–06:00) und nennt Destatis für BewachV", () => {
    const arbzgNacht = finde(BDSW_BUNDESGESETZE, "arbzg.nachtzeit_fenster");
    const estgNacht = finde(BDSW_BUNDESGESETZE, "estg3b.nacht_prozent_max");
    const bewachvMelde = finde(BDSW_BUNDESGESETZE, "bewachv.meldepflicht_bewacherregister");
    expect(arbzgNacht?.wert).toBe("23:00-06:00");
    expect(estgNacht?.zeitraumVon).toBe("20:00");
    expect(estgNacht?.wert).toBe(25);
    expect(bewachvMelde?.bezeichnung).toMatch(/Destatis/);
    expect(bewachvMelde?.hinweis).toMatch(/Statistische Bundesamt \(Destatis\)/);
    expect(bewachvMelde?.hinweis).toMatch(/10\.10\.2022/);
    expect(bewachvMelde?.hinweis).toMatch(/BAFA.*01\.06\.2019–09\.10\.2022/);
    expect(bewachvMelde?.hinweis).not.toMatch(/unzutreffend Destatis/i);
    const haftpflicht = finde(BDSW_BUNDESGESETZE, "bewachv.haftpflicht_mindestdeckung");
    expect(haftpflicht?.marker).toBe("VERIFIZIERT_AMTLICH");
    expect(haftpflicht?.quellenUrl).toBe("https://www.gesetze-im-internet.de/bewachv_2019/__14.html");
    expect(haftpflicht?.wert).toEqual({
      personenschaedenEur: 1000000,
      sachschaedenEur: 250000,
      abhandenkommenBewachterSachenEur: 15000,
      reineVermoegensschaedenEur: 12500,
      jahresmaximierungFaktor: 2,
    });
    const aufbewahrung = finde(BDSW_BUNDESGESETZE, "bewachv.aufbewahrungsfristen");
    expect(aufbewahrung?.marker).toBe("VERIFIZIERT_AMTLICH");
    expect(aufbewahrung?.quellenUrl).toBe("https://www.gesetze-im-internet.de/bewachv_2019/__21.html");
    expect(aufbewahrung?.wert).toEqual({
      grundregelJahreNachKalenderjahrende: 3,
      vertraegeUndVersicherungJahreNachVertragsende: 3,
      wachpersonenUndBeschaeftigungJahreNachBeschaeftigungsende: 3,
      laengereFristenHgbAoUnberuehrt: true,
    });
  });

  it("liefert eine lückenlose Übersicht aller 16 Länder für 2026 und 2027", () => {
    const z26 = bdswZusammenfassungJeLand("2026-12-27");
    const z27 = bdswZusammenfassungJeLand("2027-02-01");
    expect(z26).toHaveLength(16);
    expect(z27).toHaveLength(16);
    expect(z26.find((x) => x.code === "TH")?.verifiziertTarifregister).toBeGreaterThanOrEqual(5);
    expect(z27.find((x) => x.code === "BY")?.nachwirkung).toBe(true);
    expect(z27.every((x) => x.offen >= 1)).toBe(true);
  });
});
