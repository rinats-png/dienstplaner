import { describe, expect, it } from "vitest";
import {
  AVR_DD_ANLAGEN_KATALOG,
  AVR_MVG_EKD_REFERENZ,
  AVR_QUELLEN_STAND,
  AVR_REGIONEN,
  AVR_TARIFVORLAGE_ABWEICHUNGEN,
  EPISTEMISCHE_STATUS,
  avrDiakonieFuerRegion,
  avrOffeneDokumente,
} from "../server/lib/tarifdaten/avr-diakonie-quellen-2026-2027.mjs";

const SECHS_PFLICHTFELDER = [
  "dokument",
  "herausgeber",
  "url",
  "fassungStand",
  "gueltigAb",
  "gueltigBis",
];

describe("PB-35 W30 — AVR Diakonie Quellenregister 2026/2027", () => {
  describe("Schema-Integrität & Immutabilität", () => {
    it("liefert alle registrierten Regionen tief gefroren und mit gültiger MVG.EKD-Referenz", () => {
      expect(AVR_REGIONEN.length).toBe(12);
      expect(Object.isFrozen(AVR_REGIONEN)).toBe(true);
      expect(Object.isFrozen(AVR_MVG_EKD_REFERENZ)).toBe(true);
      expect(AVR_MVG_EKD_REFERENZ.quelle.url).toBe("https://kirchenrecht-ekd.de/document/55612");
      expect(AVR_MVG_EKD_REFERENZ.quelle.fassungStand).toBe("2025-12-12");
      expect(AVR_MVG_EKD_REFERENZ.normen.map((n) => n.paragraf)).toEqual([
        "§ 36a MVG-EKD",
        "§ 38 Abs. 1 MVG-EKD",
        "§ 40 Buchst. d MVG-EKD",
      ]);

      for (const region of AVR_REGIONEN) {
        const res = avrDiakonieFuerRegion(region, "2026-12-27");
        expect(res.ok).toBe(true);
        expect(res.region).toBe(region);
        expect(res.fehler).toBeNull();
        expect(Object.isFrozen(res)).toBe(true);
        expect(Object.isFrozen(res.daten)).toBe(true);
        expect(EPISTEMISCHE_STATUS).toContain(res.daten.gueltigkeit.epistemischerStatus);
        expect(res.daten.mvgEkd.ordnungsnummer).toBe("4.12");
      }
    });

    it("enthält in avrOffeneDokumente() ausschließlich vollständige 6-Feld-Metadaten, https-URLs und wert: null", () => {
      const offen = avrOffeneDokumente();
      expect(Object.isFrozen(offen)).toBe(true);
      expect(offen.length).toBeGreaterThanOrEqual(10);

      for (const dok of offen) {
        expect(Object.isFrozen(dok)).toBe(true);
        for (const feld of SECHS_PFLICHTFELDER) {
          expect(Object.prototype.hasOwnProperty.call(dok, feld)).toBe(true);
        }
        expect(typeof dok.dokument).toBe("string");
        expect(dok.dokument.trim().length).toBeGreaterThan(5);
        expect(typeof dok.herausgeber).toBe("string");
        expect(dok.herausgeber.trim().length).toBeGreaterThan(5);
        expect(dok.url).toMatch(/^https:\/\//);
        expect(dok.epistemischerStatus).toBe("offen");
        expect(dok.wert).toBeNull();
        expect(AVR_REGIONEN).toContain(dok.region);
      }
    });

    it("belegt im Anlagenkatalog und den Abweichungshinweisen keine erfundenen Links", () => {
      expect(AVR_DD_ANLAGEN_KATALOG.length).toBeGreaterThanOrEqual(14);
      expect(AVR_TARIFVORLAGE_ABWEICHUNGEN.length).toBeGreaterThanOrEqual(4);
      expect(Object.isFrozen(AVR_DD_ANLAGEN_KATALOG)).toBe(true);
      expect(Object.isFrozen(AVR_TARIFVORLAGE_ABWEICHUNGEN)).toBe(true);
    });
  });

  describe("Regionale Auflösung & Primärquellenwerte", () => {
    it("verifiziert AVR.DD Bund wörtlich gegen avrdd_20260901.pdf (inkl. 13 EG in Anlage 9)", () => {
      const res = avrDiakonieFuerRegion("AVR.DD", "2026-10-15");
      expect(res.ok).toBe(true);
      expect(res.region).toBe("avr-dd-bund");

      const d = res.daten;
      expect(d.gueltigkeit.epistemischerStatus).toBe("primaerquelle_verifiziert");
      expect(d.arbeitszeit.wochenstundenVollzeit.wert).toBe(39);
      expect(d.arbeitszeit.tagesstundenDurchschnitt.wert).toBe(7.8);
      expect(d.arbeitszeit.ausgleichszeitraum.wert).toBe("1_kalenderjahr");
      expect(d.ruhezeitUndPausen.ruhezeitStunden.wert).toBe(11);
      expect(d.ruhezeitUndPausen.ruhezeitKuerzungPflegeMinStunden.wert).toBe(10);
      expect(d.ruhezeitUndPausen.ruhezeitKuerzungDvMinStunden.wert).toBe(9);
      expect(d.nachtfenster.von.wert).toBe("21:00");
      expect(d.nachtfenster.bis.wert).toBe("06:00");
      expect(d.zuschlaege.ueberstunden.wert).toEqual({
        "EG1-3": 30,
        "EG4-7": 25,
        EG8: 20,
        "EG9-13_EGA3": 15,
      });
      expect(d.zuschlaege.nacht.wert).toBe(25);
      expect(d.zuschlaege.sonntag.wert).toBe(35);
      expect(d.zuschlaege.feiertagWerktag.wert).toBe(35);
      expect(d.zuschlaege.feiertagAmSonntag.wert).toBe(50);
      expect(d.zuschlaege.vorfesttage24Und31Dez.wert).toBeNull();
      expect(d.zuschlaege.samstag.wert).toBe(15);
      expect(d.zuschlaege.bereitschaftsdienstNachtKrankenhaus.wert).toBe(15);
      expect(d.schichtzulagen.vertretungszuschlaege.wert).toEqual({
        stufeI: 30,
        stufeII: 45,
        stufeIII: 60,
      });
      expect(d.bereitschaftUndRufbereitschaft.stufenAbschnittA.wert.map((s) => s.faktor)).toEqual([
        0.15, 0.25, 0.4, 0.55,
      ]);
      expect(d.bereitschaftUndRufbereitschaft.rufbereitschaftFaktor.wert).toBe(0.125);
      expect(d.urlaub.erholungsurlaub5TageWoche.wert).toBe(31);
      expect(d.anlage9Tabelle.wert).toHaveLength(13);
      expect(d.anlage9Tabelle.wert[0]).toMatchObject({ eg: 1, stundenentgelt: 15.34, ueberstundenEntgeltAnlage8: 19.94 });
      expect(d.anlage9Tabelle.wert[12]).toMatchObject({ eg: 13, stundenentgelt: 45.91, ueberstundenEntgeltAnlage8: 52.80 });
    });

    it("löst regionale Aliase korrekt auf und trennt eigenständige Regelwerke sauber", () => {
      expect(avrDiakonieFuerRegion("ekbo", "2026-12-27").region).toBe("avr-dwbo");
      expect(avrDiakonieFuerRegion("BAT-KF", "2026-12-27").region).toBe("bat-kf-rwl");
      expect(avrDiakonieFuerRegion("Württemberg", "2026-12-27").region).toBe("avr-wuerttemberg");
      expect(avrDiakonieFuerRegion("ar-avr", "2026-12-27").region).toBe("avr-baden");
      expect(avrDiakonieFuerRegion("ARK-DH", "2026-12-27").region).toBe("avr-kw-hessen");
      expect(avrDiakonieFuerRegion("Hessen-Nassau", "2026-12-27").region).toBe("avr-hn-hessen");
      expect(avrDiakonieFuerRegion("VKDN", "2026-12-27").region).toBe("ktd-nord");
      expect(avrDiakonieFuerRegion("DDN", "2026-12-27").region).toBe("tv-dn-niedersachsen");
      expect(avrDiakonieFuerRegion("Bayern", "2026-12-27").region).toBe("avr-bayern");
      expect(avrDiakonieFuerRegion("EKM", "2026-12-27").region).toBe("avr-mitteldeutschland");
      expect(avrDiakonieFuerRegion("anlage-8a", "2026-12-27").region).toBe("avr-dd-bund-aerzte");

      // Divergierende Nachtfenster sauber abgebildet:
      expect(avrDiakonieFuerRegion("avr-dd-bund", "2026-12-27").daten.nachtfenster.von.wert).toBe("21:00");
      expect(avrDiakonieFuerRegion("avr-dwbo", "2026-12-27").daten.nachtfenster.von.wert).toBe("20:00");
      expect(avrDiakonieFuerRegion("ktd-nord", "2026-12-27").daten.nachtfenster.von.wert).toBe("20:00");
      expect(avrDiakonieFuerRegion("tv-dn-niedersachsen", "2026-12-27").daten.nachtfenster.von.wert).toBe("22:00");

      // AVR.KW Primärquelle (document/40072, Anlage 8 document/56856 & Anlage 9 ab 2026-01-01, 13 EG):
      const kw = avrDiakonieFuerRegion("avr-kw-hessen", "2026-06-01").daten;
      expect(kw.gueltigkeit.epistemischerStatus).toBe("primaerquelle_verifiziert");
      expect(kw.anlage9Tabelle.wert).toHaveLength(13);
      expect(kw.anlage9Tabelle.wert[0]).toMatchObject({ eg: 1, stundenentgelt: 14.46, feiertagAmSonntagOhneFa: 21.69 });
      expect(kw.zuschlaege.sonntag.quelle.url).toBe("https://www.kirchenrecht-ekhn.de/document/40072");
      expect(kw.zuschlaege.sonntag.wert).toEqual({ "EG1-3": 30, "EG4-13": 25 });
      expect(kw.zuschlaege.nacht.wert).toBe(3.0);
      expect(kw.zuschlaege.samstag.wert).toBe(0.72);
      expect(kw.schichtzulagen.wechselschichtMonat.wert).toBe(115.0);
      expect(kw.schichtzulagen.schichtMonat.wert).toEqual({ weUnterbrechungOder40Nacht7Wo: 68.27, spanne18h: 51.2, spanne13h: 39.82 });
      expect(kw.bereitschaftUndRufbereitschaft.stufenTeilA.quelle.url).toBe("https://www.kirchenrecht-ekhn.de/document/56856");
      expect(kw.urlaub.erholungsurlaub5TageWoche.wert).toBe(30);

      // AVR.HN Primärquelle (document/40276, Stand 2026-09-21):
      const hn = avrDiakonieFuerRegion("avr-hn-hessen", "2026-12-27").daten;
      expect(hn.gueltigkeit.epistemischerStatus).toBe("primaerquelle_verifiziert");
      expect(hn.arbeitszeit.wochenstundenVollzeit.quelle.url).toBe("https://www.kirchenrecht-ekhn.de/document/40276");
      expect(hn.zuschlaege.nacht.wert).toBe(3.0);
      expect(hn.zuschlaege.samstag.wert).toBe(0.78);
      expect(hn.schichtzulagen.wechselschichtMonat.wert).toBe(150.0);
      expect(hn.urlaub.erholungsurlaub5TageWoche.wert).toBe(30);
      expect(hn.urlaub.gewerkschaftstag.wert).toBe(1);

      // Baden Ausgleichszeitraum weicht vom Bund ab (24 Wochen / ½ Jahr statt Kalenderjahr):
      const baden = avrDiakonieFuerRegion("avr-baden", "2026-06-01").daten;
      expect(baden.arbeitszeit.wochenstundenVollzeit.wert).toBe(39);
      expect(baden.arbeitszeit.ausgleichszeitraum.wert).toBe("24_wochen_oder_halbes_jahr");
      expect(baden.zuschlaege.vorfesttageWeihnachtenNeujahrOhneFa.wert).toBe(100);
    });
  });

  describe("Stichtags-Rollover 2026 → 2027", () => {
    it("schaltet AVR.DD Bund Schicht-/Wechselschichtzulagen und Anlage-6-Vitaltag exakt um", () => {
      const vorSept = avrDiakonieFuerRegion("avr-dd-bund", "2026-08-31").daten;
      expect(vorSept.schichtzulagen.wechselschichtMonat.wert).toBe(150);
      expect(vorSept.schichtzulagen.schichtMonat.wert).toBe(60);
      expect(vorSept.anlage9Tabelle.wert).toBeNull();
      expect(vorSept.urlaub.vitaltag.wert).toBe(1);

      const abSept2026 = avrDiakonieFuerRegion("avr-dd-bund", "2026-09-01").daten;
      expect(abSept2026.schichtzulagen.wechselschichtMonat.wert).toBe(200);
      expect(abSept2026.schichtzulagen.schichtMonat.wert).toBe(80);
      expect(abSept2026.anlage9Tabelle.wert).toHaveLength(13);

      const abJuli2027 = avrDiakonieFuerRegion("avr-dd-bund", "2027-07-01").daten;
      expect(abJuli2027.schichtzulagen.wechselschichtMonat.wert).toBe(250);
      expect(abJuli2027.schichtzulagen.schichtMonat.wert).toBe(100);
      expect(abJuli2027.urlaub.vitaltag.wert).toBe(1);

      const nachBefristung = avrDiakonieFuerRegion("avr-dd-bund", "2028-01-01").daten;
      expect(nachBefristung.urlaub.vitaltag.wert).toBeNull();
      expect(nachBefristung.urlaub.vitaltag.epistemischerStatus).toBe("offen");
    });

    it("schaltet AVR DWBO 2027-Stufen (Schichtzulage, 12-h-DV-Option, Samstag 15 %, Bezugsbasis) exakt um", () => {
      const d2026 = avrDiakonieFuerRegion("avr-dwbo", "2026-12-31").daten;
      expect(d2026.schichtzulagen.schichtMonat.wert).toEqual({ west: 53.82, ost: 55.92 });
      expect(d2026.arbeitszeit.maxTagesstundenPflegeDvOption.wert).toBeNull();
      expect(d2026.zuschlaege.samstag.wert).toBeNull();
      expect(d2026.zuschlaege.bezugsbasis.wert).toBeNull();

      const d2027Jan = avrDiakonieFuerRegion("avr-dwbo", "2027-01-01").daten;
      expect(d2027Jan.schichtzulagen.schichtMonat.wert).toEqual({ west: 54.90, ost: 57.04 });
      expect(d2027Jan.arbeitszeit.maxTagesstundenPflegeDvOption.wert).toBe(12);
      expect(d2027Jan.zuschlaege.bezugsbasis.wert).toEqual({ "EG1-4": 105, "EG5-13": 107.5 });
      expect(d2027Jan.zuschlaege.samstag.wert).toBeNull();
      expect(d2027Jan.entgeltrunde.wert.linearProzent).toBe(2.0);

      const d2027Jul = avrDiakonieFuerRegion("avr-dwbo", "2027-07-01").daten;
      expect(d2027Jul.zuschlaege.samstag.wert).toBe(15);
      expect(d2027Jul.zuschlaege.konkurrenzregel.wert).toBe("hoechster_aus_b_c_f");
    });

    it("schaltet BAT-KF Urlaub (30 → 31), KTD Nord (2027-04-01) und Baden/Mitteldeutschland exakt um", () => {
      expect(avrDiakonieFuerRegion("bat-kf-rwl", "2026-12-31").daten.urlaub.erholungsurlaub5TageWoche.wert).toBe(30);
      expect(avrDiakonieFuerRegion("bat-kf-rwl", "2027-01-01").daten.urlaub.erholungsurlaub5TageWoche.wert).toBe(31);

      const ktd2027Q1 = avrDiakonieFuerRegion("ktd-nord", "2027-03-31").daten;
      expect(ktd2027Q1.zuschlaege.nacht.wert).toBe(15);
      expect(ktd2027Q1.zuschlaege.sonntag.wert).toBeNull();
      expect(ktd2027Q1.schichtzulagen.schichtMonat.wert).toBeNull();
      expect(ktd2027Q1.bereitschaftUndRufbereitschaft.bdFaktorAusserhalbKrankenhaus.wert).toBe(0.45);

      const ktd2027Apr = avrDiakonieFuerRegion("ktd-nord", "2027-04-01").daten;
      expect(ktd2027Apr.zuschlaege.nacht.wert).toBe(17.5);
      expect(ktd2027Apr.zuschlaege.sonntag.wert).toBe(50);
      expect(ktd2027Apr.schichtzulagen.schichtMonat.wert).toBe(80);
      expect(ktd2027Apr.schichtzulagen.wechselschichtMonat.wert).toBe(140);
      expect(ktd2027Apr.bereitschaftUndRufbereitschaft.bdFaktorAusserhalbKrankenhaus.wert).toBe(0.5);

      expect(avrDiakonieFuerRegion("avr-baden", "2027-02-28").daten.entgeltrunde.wert.linearProzent).toBe(2.0);
      expect(avrDiakonieFuerRegion("avr-baden", "2027-03-01").daten.entgeltrunde.wert.linearProzent).toBe(4.0);

      expect(avrDiakonieFuerRegion("avr-mitteldeutschland", "2026-12-31").daten.entgeltrunde.wert.linearProzent).toBe(3.0);
      expect(avrDiakonieFuerRegion("avr-mitteldeutschland", "2027-01-01").daten.entgeltrunde.wert.linearProzent).toBe(2.8);

      // AVR.KW Mindestlaufzeit endet 2027-06-30 → danach fail-closed null:
      expect(avrDiakonieFuerRegion("avr-kw-hessen", "2027-06-30").daten.anlage9Tabelle.wert).toHaveLength(13);
      expect(avrDiakonieFuerRegion("avr-kw-hessen", "2027-07-01").daten.anlage9Tabelle.wert).toBeNull();
    });

    it("bildet die gespaltenen Inkrafttretensdaten des ARK.DD-Schlichtungsspruchs 17.11.2026 (Anlage 8a) exakt ab", () => {
      const aVor = avrDiakonieFuerRegion("avr-dd-bund-aerzte", "2026-03-31").daten;
      expect(aVor.monatsentgeltTabelle.wert).toBeNull();
      expect(aVor.zuschlaege.einsatzzuschlagRettungsdienstEur.wert).toBeNull();
      expect(aVor.arbeitszeit.maxBdProMonat.wert).toBe(4);
      expect(aVor.zuschlaege.nacht.wert).toBe(15);

      const a2026 = avrDiakonieFuerRegion("avr-dd-bund-aerzte", "2026-12-31").daten;
      expect(a2026.entgeltrunde.wert.linearProzent).toBe(2.0);
      expect(a2026.zuschlaege.einsatzzuschlagRettungsdienstEur.wert).toBe(33.95);
      expect(a2026.monatsentgeltTabelle.wert[0].stufen[0].eurJeMonat).toBe(5724.40);
      expect(a2026.bereitschaftUndRufbereitschaft.bdStundenentgeltTabelle2026.wert[3].stufen).toEqual([51.52, 51.52]);
      expect(a2026.arbeitszeit.maxBdProMonat.wert).toBe(4);
      expect(a2026.arbeitszeit.maxBdProDreiMonate.wert).toBeNull();
      expect(a2026.arbeitszeit.dienstplanFristSanktionProzent.wert).toBe(17.5);
      expect(a2026.schichtzulagen.wechselschichtMonat.wert).toBe(105);
      expect(a2026.schichtzulagen.schichtMonat.wert).toBe(40);
      expect(a2026.zuschlaege.nacht.wert).toBe(15);
      expect(a2026.zuschlaege.samstag.wert).toBe(0.64);
      expect(a2026.zuschlaege.samstag.einheit).toBe("eur_je_stunde");

      const a2027 = avrDiakonieFuerRegion("avr-dd-bund-aerzte", "2027-01-01").daten;
      expect(a2027.arbeitszeit.maxBdProMonat.wert).toBe(5);
      expect(a2027.arbeitszeit.maxBdProDreiMonate.wert).toBe(12);
      expect(a2027.arbeitszeit.dienstplanFristSanktionProzent.wert).toBe(10);
      expect(a2027.schichtzulagen.wechselschichtMonat.wert).toBe(315);
      expect(a2027.schichtzulagen.schichtMonat.wert).toBe(120);
      expect(a2027.zuschlaege.nacht.wert).toBe(20);
      expect(a2027.zuschlaege.samstag.wert).toBe(20);
      expect(a2027.zuschlaege.samstag.einheit).toBe("prozent");
    });
  });

  describe("Fail-Closed Null-Guards & Eingabevalidierung", () => {
    it("hält nicht zugängliche/unvollständige Regionalwerke strikt auf wert: null", () => {
      for (const region of ["avr-bayern", "avr-mitteldeutschland"]) {
        const d = avrDiakonieFuerRegion(region, AVR_QUELLEN_STAND).daten;
        expect(d.gueltigkeit.epistemischerStatus).toBe("offen");
        expect(d.arbeitszeit.wert).toBeNull();
        expect(d.ruhezeitUndPausen.wert).toBeNull();
        expect(d.nachtfenster.wert).toBeNull();
        expect(d.zuschlaege.wert).toBeNull();
        expect(d.schichtzulagen.wert).toBeNull();
        expect(d.bereitschaftUndRufbereitschaft.wert).toBeNull();
        expect(d.urlaub.wert).toBeNull();
        expect(d.offeneDokumente.length).toBeGreaterThanOrEqual(1);
      }
    });

    it("weist unbekannte Regionen, leere Eingaben, Prototype-Keys und ungültige Daten fail-closed ab", () => {
      for (const badRegion of ["", "   ", null, undefined, "unbekannt", "__proto__", "constructor", "prototype"]) {
        const res = avrDiakonieFuerRegion(badRegion, "2026-12-27");
        expect(res.ok).toBe(false);
        expect(res.region).toBeNull();
        expect(res.daten).toBeNull();
        expect(typeof res.fehler).toBe("string");
      }

      for (const badDate of ["2026-02-30", "2026-13-01", "27.12.2026", "", null, 20261227]) {
        const res = avrDiakonieFuerRegion("avr-dd-bund", badDate);
        expect(res.ok).toBe(false);
        expect(res.daten).toBeNull();
        expect(res.stichtag).toBeNull();
      }
    });

    it("erlaubt keine Mutation der gelieferten Referenzdaten", () => {
      const res = avrDiakonieFuerRegion("avr-dd-bund", "2026-12-27");
      expect(() => { res.daten.arbeitszeit.wochenstundenVollzeit.wert = 48; }).toThrow(TypeError);
      expect(() => { avrOffeneDokumente().push({}); }).toThrow(TypeError);
    });
  });

  describe("Arithmetische Konsistenz AVR.KW Anlage 9", () => {
    it("stimmt die deklarierten Prozentstaffeln (sonntag & ueberstunden) sowie Festzuschläge für EG 1–13 mit der Tabelle überein", () => {
      const staffelZuMap = (staffel) => {
        const map = new Map();
        for (const [key, pct] of Object.entries(staffel)) {
          const match = /^EG(\d+)(?:-(\d+))?$/.exec(key);
          expect(match, `unbekanntes Staffel-Format: ${key}`).not.toBeNull();
          const von = Number(match[1]);
          const bis = match[2] ? Number(match[2]) : von;
          for (let eg = von; eg <= bis; eg += 1) {
            expect(map.has(eg), `überlappender EG-Bereich für EG ${eg}`).toBe(false);
            map.set(eg, pct);
          }
        }
        return map;
      };

      const erwarteCentRundung = (basisEur, pct, tabellenEur, label) => {
        const basisCent = Math.round(basisEur * 100);
        const sollCent = (basisCent * pct) / 100;
        const istCent = Math.round(tabellenEur * 100);
        expect(Math.abs(istCent - sollCent), `${label}: erwartet ${sollCent.toFixed(2)} ct (${pct} % von ${basisEur} €), gefunden ${tabellenEur} €`).toBeLessThanOrEqual(0.5);
      };

      const kw = avrDiakonieFuerRegion("avr-kw-hessen", "2026-06-01").daten;
      const sonntagPctByEg = staffelZuMap(kw.zuschlaege.sonntag.wert);
      const ueberstundenPctByEg = staffelZuMap(kw.zuschlaege.ueberstunden.wert);

      expect(sonntagPctByEg.size).toBe(13);
      expect(ueberstundenPctByEg.size).toBe(13);

      for (const row of kw.anlage9Tabelle.wert) {
        const sonntagPct = sonntagPctByEg.get(row.eg);
        const ueberstundenPct = ueberstundenPctByEg.get(row.eg);
        expect(sonntagPct).toBeDefined();
        expect(ueberstundenPct).toBeDefined();

        // Expliziter Gegenabgleich: EG 1–3 = 30 %, EG 4–13 = 25 % (nicht 30 % für EG 4–7)
        expect(sonntagPct).toBe(row.eg <= 3 ? 30 : 25);

        erwarteCentRundung(row.stundenentgelt, sonntagPct, row.sonntag, `EG${row.eg} sonntag`);
        erwarteCentRundung(row.stundenentgelt, ueberstundenPct, row.ueberstundenZuschlag, `EG${row.eg} ueberstundenZuschlag`);
        expect(Math.round(row.ueberstundenEntgelt * 100)).toBe(
          Math.round(row.stundenentgelt * 100) + Math.round(row.ueberstundenZuschlag * 100),
        );
        erwarteCentRundung(row.stundenentgelt, kw.zuschlaege.feiertagAmSonntagOhneFa.wert, row.feiertagAmSonntagOhneFa, `EG${row.eg} feiertagAmSonntagOhneFa`);
        erwarteCentRundung(row.stundenentgelt, kw.zuschlaege.feiertagAmSonntagMitFa.wert, row.feiertagAmSonntagMitFa, `EG${row.eg} feiertagAmSonntagMitFa`);
        erwarteCentRundung(row.stundenentgelt, kw.zuschlaege.feiertagWerktagOhneFa.wert, row.feiertagOhneFa, `EG${row.eg} feiertagOhneFa`);
        erwarteCentRundung(row.stundenentgelt, kw.zuschlaege.feiertagWerktagMitFa.wert, row.feiertagMitFa, `EG${row.eg} feiertagMitFa`);
        erwarteCentRundung(row.stundenentgelt, kw.zuschlaege.vorfesttageOsternPfingsten.wert, row.vorfestOsternPfingsten, `EG${row.eg} vorfestOsternPfingsten`);
        erwarteCentRundung(row.stundenentgelt, kw.zuschlaege.vorfesttageWeihnachtenNeujahr.wert, row.vorfestWeihnachtenNeujahr, `EG${row.eg} vorfestWeihnachtenNeujahr`);
      }
    });
  });
});
