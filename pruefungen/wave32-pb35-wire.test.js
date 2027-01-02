import { describe, expect, it } from "vitest";
import * as avrSrc from "../server/lib/tarifdaten/avr-diakonie-quellen-2026-2027.mjs";
import * as bdswSrc from "../server/lib/tarifdaten/bdsw-quellen-2026-2027.mjs";
import * as restSrc from "../server/lib/tarifdaten/branchen-regeln-25-2026-2027.mjs";
import * as pebemSrc from "../server/lib/tarifdaten/pflege-pebem-quellen-2026-2027.mjs";
import * as modulPebem from "../server/lib/modul-pebem.mjs";
import * as tarifvorlagen from "../server/lib/tarifvorlagen.mjs";
import * as branchenregelwerke from "../server/lib/branchenregelwerke.mjs";
import * as tarifdatenIndex from "../server/lib/tarifdaten/index.mjs";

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
  it("re-exportiert alle 4 Quellenmodule referenzidentisch über die Server-Fassade tarifdaten/index.mjs (ohne Client-Leak)", () => {
    // AVR Diakonie
    expect(tarifdatenIndex.AVR_QUELLEN_STAND).toBe(avrSrc.AVR_QUELLEN_STAND);
    expect(tarifdatenIndex.AVR_EPISTEMISCHE_STATUS).toBe(avrSrc.EPISTEMISCHE_STATUS);
    expect(tarifdatenIndex.AVR_MVG_EKD_REFERENZ).toBe(avrSrc.AVR_MVG_EKD_REFERENZ);
    expect(tarifdatenIndex.AVR_DD_ANLAGEN_KATALOG).toBe(avrSrc.AVR_DD_ANLAGEN_KATALOG);
    expect(tarifdatenIndex.AVR_TARIFVORLAGE_ABWEICHUNGEN).toBe(avrSrc.AVR_TARIFVORLAGE_ABWEICHUNGEN);
    expect(tarifdatenIndex.AVR_REGIONEN).toBe(avrSrc.AVR_REGIONEN);
    expect(tarifdatenIndex.avrDiakonieFuerRegion).toBe(avrSrc.avrDiakonieFuerRegion);
    expect(tarifdatenIndex.avrOffeneDokumente).toBe(avrSrc.avrOffeneDokumente);

    // BDSW
    expect(tarifdatenIndex.BDSW_QUELLEN_SCHEMA).toBe(bdswSrc.BDSW_QUELLEN_SCHEMA);
    expect(tarifdatenIndex.BDSW_QUELLEN_VERSION).toBe(bdswSrc.BDSW_QUELLEN_VERSION);
    expect(tarifdatenIndex.BDSW_RECHERCHE_STAND).toBe(bdswSrc.BDSW_RECHERCHE_STAND);
    expect(tarifdatenIndex.BDSW_FUNKTIONS_ID).toBe(bdswSrc.BDSW_FUNKTIONS_ID);
    expect(tarifdatenIndex.BDSW_EPISTEMISCHE_MARKER).toBe(bdswSrc.EPISTEMISCHE_MARKER);
    expect(tarifdatenIndex.BDSW_BUNDESLAENDER_CODES).toBe(bdswSrc.BDSW_BUNDESLAENDER_CODES);
    expect(tarifdatenIndex.BDSW_BUNDESGESETZE).toBe(bdswSrc.BDSW_BUNDESGESETZE);
    expect(tarifdatenIndex.BDSW_LAENDER_QUELLEN).toBe(bdswSrc.BDSW_LAENDER_QUELLEN);
    expect(tarifdatenIndex.bdswQuellenFuerLand).toBe(bdswSrc.bdswQuellenFuerLand);
    expect(tarifdatenIndex.bdswOffeneDokumente).toBe(bdswSrc.bdswOffeneDokumente);
    expect(tarifdatenIndex.bdswZusammenfassungJeLand).toBe(bdswSrc.bdswZusammenfassungJeLand);
    expect(tarifdatenIndex.bdswValidiereQuellenbestand).toBe(bdswSrc.bdswValidiereQuellenbestand);

    // 25er-Branchenregeln & gesetzliche Basiswerte
    expect(tarifdatenIndex.BRANCHEN_REGELN_25_SCHEMA).toBe(restSrc.BRANCHEN_REGELN_25_SCHEMA);
    expect(tarifdatenIndex.BRANCHEN_REGELN_25_SCHEMA_VERSION).toBe(restSrc.BRANCHEN_REGELN_25_SCHEMA_VERSION);
    expect(tarifdatenIndex.BRANCHEN_REGELN_25_VERSION).toBe(restSrc.BRANCHEN_REGELN_25_VERSION);
    expect(tarifdatenIndex.BRANCHEN_REGELN_25_STAND).toBe(restSrc.BRANCHEN_REGELN_25_STAND);
    expect(tarifdatenIndex.AKTIVE_Z5_BRANCHENPAKETE_8).toBe(restSrc.AKTIVE_Z5_BRANCHENPAKETE_8);
    expect(tarifdatenIndex.BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER).toBe(restSrc.EPISTEMISCHE_MARKER);
    expect(tarifdatenIndex.SECHS_FELD_META_SCHLUESSEL).toBe(restSrc.SECHS_FELD_META_SCHLUESSEL);
    expect(tarifdatenIndex.ACHT_FELD_BETREIBERPAKET_SCHLUESSEL).toBe(restSrc.ACHT_FELD_BETREIBERPAKET_SCHLUESSEL);
    expect(tarifdatenIndex.NICHT_OEFFENTLICHE_DOKUMENTE_6FELD).toBe(restSrc.NICHT_OEFFENTLICHE_DOKUMENTE_6FELD);
    expect(tarifdatenIndex.GESETZLICHE_BASISWERTE_2026_2027).toBe(restSrc.GESETZLICHE_BASISWERTE_2026_2027);
    expect(tarifdatenIndex.REGELN_BRANCHEN_AUDIT_25).toBe(restSrc.REGELN_BRANCHEN_AUDIT_25);
    expect(tarifdatenIndex.Z5_PAKETE_AUDIT_8).toBe(restSrc.Z5_PAKETE_AUDIT_8);
    expect(tarifdatenIndex.BETREIBERPAKET_PB35_REST_8FELD).toBe(restSrc.BETREIBERPAKET_PB35_REST_8FELD);
    expect(tarifdatenIndex.holeGesetzlichenWertAmStichtag).toBe(restSrc.holeGesetzlichenWertAmStichtag);
    expect(tarifdatenIndex.regelnFuerPaket).toBe(restSrc.regelnFuerPaket);
    expect(tarifdatenIndex.auditZusammenfassung).toBe(restSrc.auditZusammenfassung);
    expect(tarifdatenIndex.pruefeBranchenRegeln25Stand).toBe(restSrc.pruefeBranchenRegeln25Stand);

    // PeBeM § 113c SGB XI
    expect(tarifdatenIndex.PEBEM_QUELLEN_STAND).toBe(pebemSrc.PEBEM_QUELLEN_STAND);
    expect(tarifdatenIndex.PEBEM_EPISTEMISCHE_MARKER).toBe(pebemSrc.PEBEM_EPISTEMISCHE_MARKER);
    expect(tarifdatenIndex.PEBEM_BUNDESLAND_CODES).toBe(pebemSrc.PEBEM_BUNDESLAND_CODES);
    expect(tarifdatenIndex.PEBEM_RECHTSQUELLEN_2026_2027).toBe(pebemSrc.PEBEM_RECHTSQUELLEN_2026_2027);
    expect(tarifdatenIndex.PEBEM_QUALIFIKATIONSSTUFEN).toBe(pebemSrc.PEBEM_QUALIFIKATIONSSTUFEN);
    expect(tarifdatenIndex.PEBEM_BUNDESANHALTSWERTE_S113C).toBe(pebemSrc.PEBEM_BUNDESANHALTSWERTE_S113C);
    expect(tarifdatenIndex.PEBEM_S113C_ABSATZ_UEBERSICHT).toBe(pebemSrc.PEBEM_S113C_ABSATZ_UEBERSICHT);
    expect(tarifdatenIndex.PEBEM_S43B_ABGRENZUNG).toBe(pebemSrc.PEBEM_S43B_ABGRENZUNG);
    expect(tarifdatenIndex.PEBEM_AMBULANT_FN12_ABGRENZUNG).toBe(pebemSrc.PEBEM_AMBULANT_FN12_ABGRENZUNG);
    expect(tarifdatenIndex.PEBEM_BUNDESLAENDER_LRV_STATUS).toBe(pebemSrc.PEBEM_BUNDESLAENDER_LRV_STATUS);
    expect(tarifdatenIndex.PEBEM_BUNDESVERSIONEN_2026_2027).toBe(pebemSrc.PEBEM_BUNDESVERSIONEN_2026_2027);
    expect(tarifdatenIndex.PEBEM_INACCESSIBLE_DOKUMENTE).toBe(pebemSrc.PEBEM_INACCESSIBLE_DOKUMENTE);
    expect(tarifdatenIndex.PEBEM_BETREIBERPAKET_OFFEN).toBe(pebemSrc.PEBEM_BETREIBERPAKET_OFFEN);
    expect(tarifdatenIndex.PEBEM_BUNDESVERSIONEN_2026_2027).toBe(modulPebem.PEBEM_BUNDESVERSIONEN_2026_2027);

    expect(tarifdatenIndex.TARIFDATEN_QUELLEN_STAND).toEqual({
      avrDiakonie: avrSrc.AVR_QUELLEN_STAND,
      bdsw: bdswSrc.BDSW_RECHERCHE_STAND,
      branchenRegeln25: restSrc.BRANCHEN_REGELN_25_STAND,
      pebem: pebemSrc.PEBEM_QUELLEN_STAND,
    });

    // Schutz vor erneutem Client-Bundle-Leak in den vom Frontend importierten Modulen
    for (const clientMod of [tarifvorlagen, branchenregelwerke]) {
      for (const serverOnly of [
        "AVR_QUELLEN_STAND",
        "BDSW_QUELLEN_SCHEMA",
        "BRANCHEN_REGELN_25_SCHEMA",
        "TARIFDATEN_QUELLEN_STAND",
        "branchenTarifdatenReferenz",
        "tarifdatenKatalogReferenz",
        "bdswValidiereQuellenbestand",
        "REGELN_BRANCHEN_AUDIT_25",
      ]) {
        expect(serverOnly in clientMod, `${serverOnly} darf nicht aus Client-nahem Modul exportiert werden`).toBe(false);
      }
    }
  });

  it("löst die EPISTEMISCHE_MARKER-Namenskollision sauber per Alias auf", () => {
    expect("EPISTEMISCHE_MARKER" in tarifdatenIndex).toBe(false);
    expect(Array.isArray(tarifdatenIndex.BDSW_EPISTEMISCHE_MARKER)).toBe(true);
    expect(tarifdatenIndex.BDSW_EPISTEMISCHE_MARKER).toContain("NICHT_OEFFENTLICH_OFFEN");
    expect(Array.isArray(tarifdatenIndex.BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER)).toBe(false);
    expect(tarifdatenIndex.BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER.UNBESTAETIGT_NULL).toBe("unbestaetigt_null");
    expect(tarifdatenIndex.BDSW_EPISTEMISCHE_MARKER).not.toBe(tarifdatenIndex.BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER);
    expect(Array.isArray(tarifdatenIndex.AVR_EPISTEMISCHE_STATUS)).toBe(true);
    expect(tarifdatenIndex.PEBEM_EPISTEMISCHE_MARKER.NICHT_ANWENDBAR_FN12).toBe("nicht_anwendbar_fn12");
  });

  it("bewahrt tiefes Einfrieren (Deep-Freeze) und Selbstprüfungen aller Quellenmodule", () => {
    pruefeTiefGefroren(tarifdatenIndex.TARIFDATEN_QUELLEN_STAND);
    pruefeTiefGefroren(tarifvorlagen.BEZUGSBASEN);
    pruefeTiefGefroren(tarifvorlagen.TARIFVORLAGEN_GERUESTE);
    pruefeTiefGefroren(tarifvorlagen.TARIFVORLAGEN_REGIONAL_ENTWUERFE);
    pruefeTiefGefroren(tarifdatenIndex.AVR_TARIFVORLAGE_ABWEICHUNGEN);
    pruefeTiefGefroren(tarifdatenIndex.BDSW_EPISTEMISCHE_MARKER);
    pruefeTiefGefroren(tarifdatenIndex.BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER);
    pruefeTiefGefroren(modulPebem.PEBEM_STANDARD_VERSIONEN);
    pruefeTiefGefroren(branchenregelwerke.BRANCHENREGELWERK_VORLAGEN);

    expect(() => { tarifvorlagen.BEZUGSBASEN.push("erfunden"); }).toThrow(TypeError);
    expect(() => { tarifdatenIndex.TARIFDATEN_QUELLEN_STAND.bdsw = "2099-01-01"; }).toThrow(TypeError);
    expect(tarifdatenIndex.bdswValidiereQuellenbestand()).toEqual({ ok: true, fehler: [] });
    expect(tarifdatenIndex.pruefeBranchenRegeln25Stand()).toEqual({ ok: true, fehler: [] });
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
      const ref = tarifdatenIndex.branchenTarifdatenReferenz(paketId, { stichtag: HEUTE_2026 });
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
    const bdsw2026 = tarifdatenIndex.branchenTarifdatenReferenz("sicherheit", { stichtag: HEUTE_2026, land: "HB" });
    expect(bdsw2026.bdsw).not.toBeNull();
    expect(bdsw2026.bdsw.laenderCodes).toHaveLength(16);
    expect(bdsw2026.bdsw.land.land).toBe("HB");
    expect(bdsw2026.bdsw.verifizierteLaenderGesamt).toBe(15);
    expect(bdsw2026.bdsw.bundesgesetzeVerifiziert.length).toBeGreaterThanOrEqual(20);
    expect(bdsw2026.bdsw.verifizierteEintraege.length).toBeGreaterThan(0);
    expect(bdsw2026.quellenAbdeckung.verifizierteWerteNutzbar).toBe(true);
    expect(bdsw2026.quellenAbdeckung.nichtOeffentlicheFelderNull).toBe(true);
    expect(bdsw2026.avr).toBeNull();
    expect(bdsw2026.pebem).toBeNull();
    expect(() => { bdsw2026.bdsw.zusammenfassung.push({}); }).toThrow(TypeError);

    // SH 2027: Drohnenabwehrzulage (1,50 €/h, max. 12 h/Schicht, AVE-Vorbehalt) über verifizierteEintraege nutzbar
    const sh2027 = tarifdatenIndex.branchenTarifdatenReferenz("sicherheit", { stichtag: "2027-01-01", land: "SH" });
    const drohneSh = sh2027.bdsw.verifizierteEintraege.find((e) => e.schluessel === "zulage.drohnenabwehr.2027");
    expect(drohneSh?.wert).toBe(1.5);
    expect(drohneSh?.bedingung).toMatch(/12 Stunden pro Schicht/);
    expect(drohneSh?.hinweis).toMatch(/AVE/);
    expect(sh2027.bdsw.zusammenfassung.every((l) => typeof l.verifiziertAmtlich === "number")).toBe(true);

    // Historischer Stichtag: verifizierteWerteNutzbar wird dynamisch berechnet (1950 -> false, 1990 -> JArbSchG aktiv)
    const hist1950 = tarifdatenIndex.branchenTarifdatenReferenz("sicherheit", { stichtag: "1950-01-01" });
    expect(hist1950.quellenAbdeckung.gesetzlicheBasisVerifiziert).toBe(0);
    expect(hist1950.quellenAbdeckung.bdswVerifizierteLaender).toBe(0);
    expect(hist1950.quellenAbdeckung.pebemBundeswerteVerfuegbar).toBe(false);
    expect(hist1950.quellenAbdeckung.verifizierteWerteNutzbar).toBe(false);
    const hist1990 = tarifdatenIndex.branchenTarifdatenReferenz("sicherheit", { stichtag: "1990-01-01" });
    expect(hist1990.quellenAbdeckung.bdswVerifizierteLaender).toBe(0);
    expect(hist1990.quellenAbdeckung.verifizierteWerteNutzbar).toBe(hist1990.quellenAbdeckung.gesetzlicheBasisVerifiziert > 0);

    // AVR + PeBeM (Pflege/Klinik) 2026 -> 2027 inkl. PEBEM_BUNDESANHALTSWERTE_S113C (0 null-Felder)
    const pflege2026 = tarifdatenIndex.branchenTarifdatenReferenz("pflege", {
      stichtag: HEUTE_2026,
      land: "NW",
      region: "avr-dd-bund",
    });
    expect(pflege2026.avr.region.ok).toBe(true);
    expect(pflege2026.avr.region.region).toBe("avr-dd-bund");
    expect(pflege2026.pebem.anwendbar).toBe(true);
    expect(pflege2026.pebem.standardVersion).toBe(modulPebem.PEBEM_STANDARD_VERSIONEN[0]);
    expect(pflege2026.pebem.bundesversion.version).toBe("113c-bund-2026");
    expect(pflege2026.pebem.bundesanhaltswerte).toBe(pebemSrc.PEBEM_BUNDESANHALTSWERTE_S113C);
    expect(JSON.stringify(pflege2026.pebem.bundesanhaltswerte)).not.toContain(":null");
    expect(pflege2026.pebem.qualifikationsstufen).toBe(pebemSrc.PEBEM_QUALIFIKATIONSSTUFEN);
    expect(pflege2026.pebem.absatzUebersicht).toBe(pebemSrc.PEBEM_S113C_ABSATZ_UEBERSICHT);
    expect(pflege2026.quellenAbdeckung.pebemBundeswerteVerfuegbar).toBe(true);
    expect(pflege2026.pebem.lrvStatus.mindestPersonalausstattung).toBeNull();

    const pflege2027 = tarifdatenIndex.branchenTarifdatenReferenz("klinik", {
      stichtag: HEUTE_2027,
      land: "BY",
      region: "avr-dwbo",
    });
    expect(pflege2027.pebem.bundesversion.version).toBe("113c-bund-2027");
    expect(pflege2027.pebem.bundesanhaltswerte).toBe(pebemSrc.PEBEM_BUNDESANHALTSWERTE_S113C);
    expect(pflege2027.avr.region.region).toBe("avr-dwbo");

    // Ambulante Pflege: strikte FN-12-Trennung von § 113c SGB XI
    const amb = tarifdatenIndex.branchenTarifdatenReferenz("ambulante_pflege", {
      stichtag: HEUTE_2027,
      land: "NW",
      region: "avr-dd-bund",
    });
    expect(amb.pebem.anwendbar).toBe(false);
    expect(amb.pebem.bundesversion).toBeNull();
    expect(amb.pebem.bundesversionen).toBeNull();
    expect(amb.pebem.bundesanhaltswerte).toBeNull();
    expect(amb.pebem.qualifikationsstufen).toBeNull();
    expect(amb.pebem.absatzUebersicht).toBeNull();
    expect(amb.pebem.lrvStatus).toBeNull();
    expect(amb.quellenAbdeckung.pebemBundeswerteVerfuegbar).toBe(false);
    expect(amb.pebem.abgrenzungFn12.code).toBe("FN-12");

    // Kompakte Katalog-Übersicht für Server-Endpunkt / Tarifeditor (deep-frozen, fail-closed)
    const katalog = tarifdatenIndex.tarifdatenKatalogReferenz({ stichtag: HEUTE_2026 });
    expect(katalog).not.toBeNull();
    pruefeTiefGefroren(katalog);
    expect(katalog.pruefstatus).toBe("vorlaeufig");
    expect(katalog.grundgeruest).toBe(true);
    expect(katalog.sperrt).toBe(false);
    expect(Object.keys(katalog.pakete)).toHaveLength(8);
    expect(katalog.bdsw.laenderGesamt).toBe(16);
    expect(katalog.pebem.bundesanhaltswerte).toBe(pebemSrc.PEBEM_BUNDESANHALTSWERTE_S113C);
    expect(katalog.auditZusammenfassung25.basisAufgeloestPrimaer).toBe(36);
    expect(katalog.auditZusammenfassung25.basisOeffentlichVorlaeufig).toBe(2);
    expect(katalog.auditZusammenfassung25.basisNochNull).toBe(5);
    expect(tarifdatenIndex.tarifdatenKatalogReferenz({ stichtag: "2026-02-30" })).toBeNull();

    // Fail-closed für unbekannte/gefährliche Eingaben
    for (const badPaket of ["", "unbekannt", "__proto__", "constructor", "prototype", null, 42]) {
      expect(tarifdatenIndex.branchenTarifdatenReferenz(badPaket, { stichtag: HEUTE_2026 })).toBeNull();
    }
    for (const badDatum of ["2026-02-30", "2026-13-01", "", 20261227, "27.12.2026"]) {
      expect(tarifdatenIndex.branchenTarifdatenReferenz("sicherheit", { stichtag: badDatum })).toBeNull();
    }
    for (const badLand of ["XX", "", "__proto__", "constructor", 99]) {
      expect(tarifdatenIndex.branchenTarifdatenReferenz("sicherheit", { stichtag: HEUTE_2026, land: badLand })).toBeNull();
    }
    for (const badRegion of ["unbekannt", "", "__proto__", "constructor"]) {
      expect(tarifdatenIndex.branchenTarifdatenReferenz("pflege", { stichtag: HEUTE_2026, region: badRegion })).toBeNull();
    }
    expect(tarifdatenIndex.branchenTarifdatenReferenz("logistik", { stichtag: HEUTE_2026, region: "avr-dd-bund" })).toBeNull();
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
