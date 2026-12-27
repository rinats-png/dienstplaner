import { describe, expect, it } from "vitest";
import * as avrSrc from "../server/lib/tarifdaten/avr-diakonie-quellen-2026-2027.mjs";
import * as bdswSrc from "../server/lib/tarifdaten/bdsw-quellen-2026-2027.mjs";
import * as restSrc from "../server/lib/tarifdaten/branchen-regeln-25-2026-2027.mjs";
import * as pebemSrc from "../server/lib/tarifdaten/pflege-pebem-quellen-2026-2027.mjs";
import * as modulPebem from "../server/lib/modul-pebem.mjs";
import * as tarifvorlagen from "../server/lib/tarifvorlagen.mjs";
import * as branchenregelwerke from "../server/lib/branchenregelwerke.mjs";

const HEUTE_2026 = "2026-12-27";
const HEUTE_2027 = "2027-02-01";

function pruefeTiefGefroren(wert, gesehen = new WeakSet()) {
  if (wert === null || typeof wert !== "object") return;
  if (gesehen.has(wert)) return;
  gesehen.add(wert);
  expect(Object.isFrozen(wert)).toBe(true);
  if (Array.isArray(wert)) {
    for (const e of wert) pruefeTiefGefroren(e, gesehen);
  } else {
    for (const v of Object.values(wert)) pruefeTiefGefroren(v, gesehen);
  }
}

describe("Wave 32 W01 — PB-35 Runtime-Wiring (4 tarifdaten-Module)", () => {
  it("re-exportiert alle 4 Quellenmodule referenzidentisch aus tarifvorlagen.mjs und branchenregelwerke.mjs", () => {
    for (const mod of [tarifvorlagen, branchenregelwerke]) {
      // AVR Diakonie
      expect(mod.AVR_QUELLEN_STAND).toBe(avrSrc.AVR_QUELLEN_STAND);
      expect(mod.AVR_EPISTEMISCHE_STATUS).toBe(avrSrc.EPISTEMISCHE_STATUS);
      expect(mod.AVR_MVG_EKD_REFERENZ).toBe(avrSrc.AVR_MVG_EKD_REFERENZ);
      expect(mod.AVR_DD_ANLAGEN_KATALOG).toBe(avrSrc.AVR_DD_ANLAGEN_KATALOG);
      expect(mod.AVR_TARIFVORLAGE_ABWEICHUNGEN).toBe(avrSrc.AVR_TARIFVORLAGE_ABWEICHUNGEN);
      expect(mod.AVR_REGIONEN).toBe(avrSrc.AVR_REGIONEN);
      expect(mod.avrDiakonieFuerRegion).toBe(avrSrc.avrDiakonieFuerRegion);
      expect(mod.avrOffeneDokumente).toBe(avrSrc.avrOffeneDokumente);

      // BDSW
      expect(mod.BDSW_QUELLEN_SCHEMA).toBe(bdswSrc.BDSW_QUELLEN_SCHEMA);
      expect(mod.BDSW_QUELLEN_VERSION).toBe(bdswSrc.BDSW_QUELLEN_VERSION);
      expect(mod.BDSW_RECHERCHE_STAND).toBe(bdswSrc.BDSW_RECHERCHE_STAND);
      expect(mod.BDSW_FUNKTIONS_ID).toBe(bdswSrc.BDSW_FUNKTIONS_ID);
      expect(mod.BDSW_EPISTEMISCHE_MARKER).toBe(bdswSrc.EPISTEMISCHE_MARKER);
      expect(mod.BDSW_BUNDESLAENDER_CODES).toBe(bdswSrc.BDSW_BUNDESLAENDER_CODES);
      expect(mod.BDSW_BUNDESGESETZE).toBe(bdswSrc.BDSW_BUNDESGESETZE);
      expect(mod.BDSW_LAENDER_QUELLEN).toBe(bdswSrc.BDSW_LAENDER_QUELLEN);
      expect(mod.bdswQuellenFuerLand).toBe(bdswSrc.bdswQuellenFuerLand);
      expect(mod.bdswOffeneDokumente).toBe(bdswSrc.bdswOffeneDokumente);
      expect(mod.bdswZusammenfassungJeLand).toBe(bdswSrc.bdswZusammenfassungJeLand);
      expect(mod.bdswValidiereQuellenbestand).toBe(bdswSrc.bdswValidiereQuellenbestand);

      // 25er-Branchenregeln & gesetzliche Basiswerte
      expect(mod.BRANCHEN_REGELN_25_SCHEMA).toBe(restSrc.BRANCHEN_REGELN_25_SCHEMA);
      expect(mod.BRANCHEN_REGELN_25_SCHEMA_VERSION).toBe(restSrc.BRANCHEN_REGELN_25_SCHEMA_VERSION);
      expect(mod.BRANCHEN_REGELN_25_VERSION).toBe(restSrc.BRANCHEN_REGELN_25_VERSION);
      expect(mod.BRANCHEN_REGELN_25_STAND).toBe(restSrc.BRANCHEN_REGELN_25_STAND);
      expect(mod.AKTIVE_Z5_BRANCHENPAKETE_8).toBe(restSrc.AKTIVE_Z5_BRANCHENPAKETE_8);
      expect(mod.BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER).toBe(restSrc.EPISTEMISCHE_MARKER);
      expect(mod.SECHS_FELD_META_SCHLUESSEL).toBe(restSrc.SECHS_FELD_META_SCHLUESSEL);
      expect(mod.ACHT_FELD_BETREIBERPAKET_SCHLUESSEL).toBe(restSrc.ACHT_FELD_BETREIBERPAKET_SCHLUESSEL);
      expect(mod.NICHT_OEFFENTLICHE_DOKUMENTE_6FELD).toBe(restSrc.NICHT_OEFFENTLICHE_DOKUMENTE_6FELD);
      expect(mod.GESETZLICHE_BASISWERTE_2026_2027).toBe(restSrc.GESETZLICHE_BASISWERTE_2026_2027);
      expect(mod.REGELN_BRANCHEN_AUDIT_25).toBe(restSrc.REGELN_BRANCHEN_AUDIT_25);
      expect(mod.Z5_PAKETE_AUDIT_8).toBe(restSrc.Z5_PAKETE_AUDIT_8);
      expect(mod.BETREIBERPAKET_PB35_REST_8FELD).toBe(restSrc.BETREIBERPAKET_PB35_REST_8FELD);
      expect(mod.holeGesetzlichenWertAmStichtag).toBe(restSrc.holeGesetzlichenWertAmStichtag);
      expect(mod.regelnFuerPaket).toBe(restSrc.regelnFuerPaket);
      expect(mod.auditZusammenfassung).toBe(restSrc.auditZusammenfassung);
      expect(mod.pruefeBranchenRegeln25Stand).toBe(restSrc.pruefeBranchenRegeln25Stand);

      // PeBeM § 113c SGB XI
      expect(mod.PEBEM_QUELLEN_STAND).toBe(pebemSrc.PEBEM_QUELLEN_STAND);
      expect(mod.PEBEM_EPISTEMISCHE_MARKER).toBe(pebemSrc.PEBEM_EPISTEMISCHE_MARKER);
      expect(mod.PEBEM_BUNDESLAND_CODES).toBe(pebemSrc.PEBEM_BUNDESLAND_CODES);
      expect(mod.PEBEM_RECHTSQUELLEN_2026_2027).toBe(pebemSrc.PEBEM_RECHTSQUELLEN_2026_2027);
      expect(mod.PEBEM_QUALIFIKATIONSSTUFEN).toBe(pebemSrc.PEBEM_QUALIFIKATIONSSTUFEN);
      expect(mod.PEBEM_BUNDESANHALTSWERTE_S113C).toBe(pebemSrc.PEBEM_BUNDESANHALTSWERTE_S113C);
      expect(mod.PEBEM_S113C_ABSATZ_UEBERSICHT).toBe(pebemSrc.PEBEM_S113C_ABSATZ_UEBERSICHT);
      expect(mod.PEBEM_S43B_ABGRENZUNG).toBe(pebemSrc.PEBEM_S43B_ABGRENZUNG);
      expect(mod.PEBEM_AMBULANT_FN12_ABGRENZUNG).toBe(pebemSrc.PEBEM_AMBULANT_FN12_ABGRENZUNG);
      expect(mod.PEBEM_BUNDESLAENDER_LRV_STATUS).toBe(pebemSrc.PEBEM_BUNDESLAENDER_LRV_STATUS);
      expect(mod.PEBEM_BUNDESVERSIONEN_2026_2027).toBe(pebemSrc.PEBEM_BUNDESVERSIONEN_2026_2027);
      expect(mod.PEBEM_INACCESSIBLE_DOKUMENTE).toBe(pebemSrc.PEBEM_INACCESSIBLE_DOKUMENTE);
      expect(mod.PEBEM_BETREIBERPAKET_OFFEN).toBe(pebemSrc.PEBEM_BETREIBERPAKET_OFFEN);
      expect(mod.PEBEM_BUNDESVERSIONEN_2026_2027).toBe(modulPebem.PEBEM_BUNDESVERSIONEN_2026_2027);
    }

    expect(tarifvorlagen.TARIFDATEN_QUELLEN_STAND).toEqual({
      avrDiakonie: avrSrc.AVR_QUELLEN_STAND,
      bdsw: bdswSrc.BDSW_RECHERCHE_STAND,
      branchenRegeln25: restSrc.BRANCHEN_REGELN_25_STAND,
      pebem: pebemSrc.PEBEM_QUELLEN_STAND,
    });
  });

  it("löst die EPISTEMISCHE_MARKER-Namenskollision sauber per Alias auf", () => {
    for (const mod of [tarifvorlagen, branchenregelwerke]) {
      expect("EPISTEMISCHE_MARKER" in mod).toBe(false);
      expect(Array.isArray(mod.BDSW_EPISTEMISCHE_MARKER)).toBe(true);
      expect(mod.BDSW_EPISTEMISCHE_MARKER).toContain("NICHT_OEFFENTLICH_OFFEN");
      expect(Array.isArray(mod.BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER)).toBe(false);
      expect(mod.BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER.UNBESTAETIGT_NULL).toBe("unbestaetigt_null");
      expect(mod.BDSW_EPISTEMISCHE_MARKER).not.toBe(mod.BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER);
      expect(Array.isArray(mod.AVR_EPISTEMISCHE_STATUS)).toBe(true);
      expect(mod.PEBEM_EPISTEMISCHE_MARKER.NICHT_ANWENDBAR_FN12).toBe("nicht_anwendbar_fn12");
    }
  });

  it("bewahrt tiefes Einfrieren (Deep-Freeze) und Selbstprüfungen aller Quellenmodule", () => {
    pruefeTiefGefroren(tarifvorlagen.TARIFDATEN_QUELLEN_STAND);
    pruefeTiefGefroren(tarifvorlagen.BEZUGSBASEN);
    pruefeTiefGefroren(tarifvorlagen.TARIFVORLAGEN_GERUESTE);
    pruefeTiefGefroren(tarifvorlagen.TARIFVORLAGEN_REGIONAL_ENTWUERFE);
    pruefeTiefGefroren(tarifvorlagen.AVR_TARIFVORLAGE_ABWEICHUNGEN);
    pruefeTiefGefroren(tarifvorlagen.BDSW_EPISTEMISCHE_MARKER);
    pruefeTiefGefroren(tarifvorlagen.BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER);
    pruefeTiefGefroren(modulPebem.PEBEM_STANDARD_VERSIONEN);
    pruefeTiefGefroren(branchenregelwerke.BRANCHENREGELWERK_VORLAGEN);

    expect(() => { tarifvorlagen.BEZUGSBASEN.push("erfunden"); }).toThrow(TypeError);
    expect(() => { tarifvorlagen.TARIFDATEN_QUELLEN_STAND.bdsw = "2099-01-01"; }).toThrow(TypeError);
    expect(branchenregelwerke.bdswValidiereQuellenbestand()).toEqual({ ok: true, fehler: [] });
    expect(branchenregelwerke.pruefeBranchenRegeln25Stand()).toEqual({ ok: true, fehler: [] });
  });

  it("bindet AVR Items 1–4 inkl. BEZUGSBASEN 'anlage9_ueberstundenentgelt' ein und hält Item 5 strikt zurück (HOLD)", () => {
    expect(tarifvorlagen.BEZUGSBASEN).toContain("anlage9_ueberstundenentgelt");

    const avr = tarifvorlagen.TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "avr-dd-bundesrahmen-2026");
    expect(avr).toBeDefined();
    expect(avr.pruefstatus).toBe("vorlaeufig");
    expect(avr.grundgeruest).toBe(true);

    const nachId = new Map(avr.zuschlagssaetze.map((z) => [z.id, z]));

    // Item 1: Samstag ohne Schicht-/Wechselschicht-Ausschluss
    const samstag = nachId.get("samstag");
    expect(samstag.wert).toBe(15);
    expect(samstag.zeitraumVon).toBe("13:00");
    expect(samstag.zeitraumBis).toBe("21:00");
    expect(samstag.bedingung.toLowerCase()).not.toContain("nicht bei regulärer schicht");
    expect(samstag.bedingung).toContain("ohne Schicht-/Wechselschicht-Ausschluss");

    // Item 2: Feiertag werktags weist auf Bundesrahmen vs. regionale Abweichungen hin
    const feiertagWerktag = nachId.get("feiertag-werktag");
    expect(feiertagWerktag.bedingung).toContain("§ 20a Buchst. d gestrichen");
    expect(feiertagWerktag.bedingung).toContain("AVR DWBO");
    expect(feiertagWerktag.bedingung).toContain("BAT-KF");
    expect(feiertagWerktag.bedingung).toContain("AR-AVR Baden");

    // Item 3: Bereitschaftsdienst-Nacht gemäß § 28b Abs. 6 mit anlage9_ueberstundenentgelt
    const bdNacht = nachId.get("bereitschaftsdienst-nacht");
    expect(bdNacht.name).toContain("§ 28b Abs. 6");
    expect(bdNacht.zeitraumVon).toBe("21:00");
    expect(bdNacht.zeitraumBis).toBe("06:00");
    expect(bdNacht.bezugsbasis).toBe("anlage9_ueberstundenentgelt");
    expect(bdNacht.bedingung).toContain("Nicht-ärztliche Mitarbeitende in Krankenhäusern");
    expect(bdNacht.bedingung).toContain("nicht in Freizeit abgeltbar");
    expect(bdNacht.kumulativMitNacht).toBeNull();

    // Item 4: § 20a Abs. 2 Unterabs. 1 — b), c), f) kumulativ mit Nachtarbeit e)
    for (const id of ["nacht", "sonntag", "feiertag-werktag", "feiertag-sonntag", "samstag"]) {
      expect(nachId.get(id).kumulativMitNacht, id).toBe(true);
    }

    // Alle Zuschlagssätze bleiben weiterhin unfreigegeben / vorläufig
    for (const z of avr.zuschlagssaetze) {
      expect(z.pruefstatus).toBe("vorlaeufig");
      expect(z.fundstelle).toBeNull();
      expect(z.quellenUrl).toBeNull();
      expect(z.geprueftAm).toBeNull();
    }

    // HOLD Item 5: einstellungenVorlage bleibt strikt null (kein ausgleichWochen=52 > 24 ArbZG!)
    expect(avr.einstellungenVorlage).toEqual({
      wochenstunden: null,
      urlaubsanspruch: null,
      ruhezeit: null,
      maxTagesstunden: null,
      ausgleichWochen: null,
      nachtVon: "21:00",
      nachtBis: "06:00",
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    });
    expect(avr.hinweise.join(" ")).toContain("HOLD Item 5");

    // Gegenprobe: 52 Wochen Ausgleichszeitraum wird fail-closed gegen ArbZG § 3 (24 W.) blockiert
    const verletzt = {
      ...avr,
      einstellungenVorlage: { ...avr.einstellungenVorlage, ausgleichWochen: 52 },
    };
    const prVerletzt = tarifvorlagen.pruefeTarifvorlage(verletzt, { heute: HEUTE_2026 });
    expect(prVerletzt.ok).toBe(false);
    expect(prVerletzt.arbzgVerstoesse.length).toBeGreaterThan(0);

    // Original-Entwurf bleibt gültig, vorläufig und ein Hinweis-Grundgerüst
    const prAvr = tarifvorlagen.pruefeTarifvorlage(avr, { heute: HEUTE_2026 });
    expect(prAvr.ok).toBe(true);
    expect(prAvr.pruefstatus).toBe("vorlaeufig");
    expect(prAvr.wirkung).toBe("hinweis");
    expect(prAvr.grundgeruest).toBe(true);
  });

  it("hält PEBEM_STANDARD_VERSIONEN exakt auf Länge 1 und strikt fail-closed", () => {
    expect(modulPebem.PEBEM_STANDARD_VERSIONEN).toHaveLength(1);
    expect(modulPebem.PEBEM_STANDARD_VERSIONEN[0]).toMatchObject({
      version: "113c-vorlaeufig-1",
      pruefstatus: "vorlaeufig",
      anhaltswerte: null,
      fachkraftAnteilZiel: null,
    });

    const pflegeRw = branchenregelwerke.vorlageFuerBranchenpaket("pflege");
    const quote = branchenregelwerke.pruefePflegePersonalquoteS113c(pflegeRw, {
      einheit: { versorgungsform: "vollstationaer", bewohnerNachPg: { pg3: 10 }, personal: [] },
      stichtag: HEUTE_2026,
    });
    expect(quote.pebemVersion).toBe("113c-vorlaeufig-1");
    expect(quote.sperrt).toBe(false);
    expect(quote.pruefstatus).toBe("vorlaeufig");
  });

  it("verdrahtet alle 8 Z5-Pakete über branchenTarifdatenReferenz() fail-closed, tief gefroren und FN-12-getrennt", () => {
    for (const paketId of branchenregelwerke.AKTIVE_Z5_BRANCHENPAKETE) {
      const ref = branchenregelwerke.branchenTarifdatenReferenz(paketId, { stichtag: HEUTE_2026 });
      expect(ref, paketId).not.toBeNull();
      pruefeTiefGefroren(ref);
      expect(ref.paketId).toBe(paketId);
      expect(ref.pruefstatus).toBe("vorlaeufig");
      expect(ref.grundgeruest).toBe(true);
      expect(ref.sperrt).toBe(false);
      expect(ref.regelAudit25.length).toBeGreaterThan(0);
      expect(ref.gesetzlicheBasis.length).toBeGreaterThan(0);
    }

    // BDSW (Sicherheit & Werk-/Objektschutz) mit Stichtags-Rollover 2026 -> 2027
    const bdsw2026 = branchenregelwerke.branchenTarifdatenReferenz("sicherheit", { stichtag: HEUTE_2026, land: "HB" });
    expect(bdsw2026.bdsw).not.toBeNull();
    expect(bdsw2026.bdsw.laenderCodes).toHaveLength(16);
    expect(bdsw2026.bdsw.land.land).toBe("HB");
    expect(bdsw2026.avr).toBeNull();
    expect(bdsw2026.pebem).toBeNull();
    expect(() => { bdsw2026.bdsw.zusammenfassung.push({}); }).toThrow(TypeError);

    // AVR + PeBeM (Pflege/Klinik) 2026 -> 2027
    const pflege2026 = branchenregelwerke.branchenTarifdatenReferenz("pflege", {
      stichtag: HEUTE_2026,
      land: "NW",
      region: "avr-dd-bund",
    });
    expect(pflege2026.avr.region.ok).toBe(true);
    expect(pflege2026.avr.region.region).toBe("avr-dd-bund");
    expect(pflege2026.pebem.anwendbar).toBe(true);
    expect(pflege2026.pebem.standardVersion).toBe(modulPebem.PEBEM_STANDARD_VERSIONEN[0]);
    expect(pflege2026.pebem.bundesversion.version).toBe("113c-bund-2026");
    expect(pflege2026.pebem.lrvStatus.mindestPersonalausstattung).toBeNull();

    const pflege2027 = branchenregelwerke.branchenTarifdatenReferenz("klinik", {
      stichtag: HEUTE_2027,
      land: "BY",
      region: "avr-dwbo",
    });
    expect(pflege2027.pebem.bundesversion.version).toBe("113c-bund-2027");
    expect(pflege2027.avr.region.region).toBe("avr-dwbo");

    // Ambulante Pflege: strikte FN-12-Trennung von § 113c SGB XI
    const amb = branchenregelwerke.branchenTarifdatenReferenz("ambulante_pflege", {
      stichtag: HEUTE_2027,
      land: "NW",
      region: "avr-dd-bund",
    });
    expect(amb.pebem.anwendbar).toBe(false);
    expect(amb.pebem.bundesversion).toBeNull();
    expect(amb.pebem.lrvStatus).toBeNull();
    expect(amb.pebem.abgrenzungFn12.code).toBe("FN-12");

    // Fail-closed für unbekannte/gefährliche Eingaben
    for (const badPaket of ["", "unbekannt", "__proto__", "constructor", "prototype", null, 42]) {
      expect(branchenregelwerke.branchenTarifdatenReferenz(badPaket, { stichtag: HEUTE_2026 })).toBeNull();
    }
    for (const badDatum of ["2026-02-30", "2026-13-01", "", 20261227, "27.12.2026"]) {
      expect(branchenregelwerke.branchenTarifdatenReferenz("sicherheit", { stichtag: badDatum })).toBeNull();
    }
    for (const badLand of ["XX", "", "__proto__", "constructor", 99]) {
      expect(branchenregelwerke.branchenTarifdatenReferenz("sicherheit", { stichtag: HEUTE_2026, land: badLand })).toBeNull();
    }
    for (const badRegion of ["unbekannt", "", "__proto__", "constructor"]) {
      expect(branchenregelwerke.branchenTarifdatenReferenz("pflege", { stichtag: HEUTE_2026, region: badRegion })).toBeNull();
    }
    expect(branchenregelwerke.branchenTarifdatenReferenz("logistik", { stichtag: HEUTE_2026, region: "avr-dd-bund" })).toBeNull();
  });

  it("wahrt Mandantentrennung, Monatsabschluss-Schutz und unveränderte Null-Grundgerüste", () => {
    // Mandantenisolierte Ablageschlüssel
    const k1 = branchenregelwerke.branchenregelwerkeSchluessel("raum-a", "mandant-1");
    const k2 = branchenregelwerke.branchenregelwerkeSchluessel("raum-a", "mandant-2");
    const k3 = branchenregelwerke.branchenregelwerkeSchluessel("raum-b", "mandant-1");
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k2).not.toBe(k3);

    // TARIFVORLAGEN_GERUESTE bleiben ehrliche Null-Gerüste
    for (const geruest of tarifvorlagen.TARIFVORLAGEN_GERUESTE) {
      expect(geruest.pruefstatus).toBe("vorlaeufig");
      expect(geruest.grundgeruest).toBe(true);
      expect(geruest.zuschlagssaetze.every((z) => z.wert === null && z.aktiv === false)).toBe(true);
    }

    // BRANCHENREGELWERK_VORLAGEN bleiben ehrliche Null-Gerüste (nur ArbZG ist gesetzlich geprüft)
    for (const vorlage of branchenregelwerke.BRANCHENREGELWERK_VORLAGEN) {
      expect(vorlage.pruefstatus).toBe("vorlaeufig");
      expect(vorlage.grundgeruest).toBe(true);
      for (const z of Object.values(vorlage.zuschlaege)) {
        expect(z.wert).toBeNull();
        expect(z.quelle).toBe(branchenregelwerke.QUELLE_BETRIEBLICH);
      }
    }

    // Vorschau auf AVR-Entwurf: nur Hinweis, keine Überschreibung aktiver Bereitschaftsstufen, Monatsabschluss greift
    const avr = tarifvorlagen.TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "avr-dd-bundesrahmen-2026");
    const mandantOffen = {
      id: "m-test",
      einstellungen: {},
      zuschlaege: [],
      bereitschaftStufen: [{ stufe: "aktiv-1", faktor: 0.3 }],
    };
    const vorschau = tarifvorlagen.tarifvorlageAnwendenVorschau(mandantOffen, avr, {
      wirksamAb: "2027-01-01",
      heute: HEUTE_2026,
    });
    expect(vorschau.ok).toBe(true);
    expect(vorschau.anwendbar).toBe(false);
    expect(vorschau.nurHinweis).toBe(true);
    expect(vorschau.ueberschreibtAktiveStufen).toBe(false);
    expect(mandantOffen.bereitschaftStufen).toEqual([{ stufe: "aktiv-1", faktor: 0.3 }]);

    const mandantGesperrt = {
      ...mandantOffen,
      monatsabschluss: {
        "2026-12": { abgeschlossen: true, am: "2026-12-31T23:00:00.000Z" },
      },
    };
    const blockiert = tarifvorlagen.tarifvorlageAnwendenVorschau(mandantGesperrt, avr, {
      wirksamAb: "2026-12-01",
      heute: HEUTE_2026,
    });
    expect(blockiert.ok).toBe(false);
    expect(blockiert.code).toBe("MONAT_ABGESCHLOSSEN");
  });
});
