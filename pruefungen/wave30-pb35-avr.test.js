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

const P004_KATEGORIEN = [
  "oeffentlich_recherchierbar",
  "nicht_oeffentlich_tarif",
  "regional_unterschiedlich",
  "betriebsspezifisch_konfigurierbar",
  "fachlich_bewusst_nicht_pauschal",
  "fehlende_implementierung",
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
        expect(P004_KATEGORIEN).toContain(dok.p004Kategorie);
        expect(dok.wert).toBeNull();
        expect(AVR_REGIONEN).toContain(dok.region);
      }
    });

    it("belegt im Anlagenkatalog und den Abweichungshinweisen keine erfundenen Links", () => {
      expect(AVR_DD_ANLAGEN_KATALOG.length).toBeGreaterThanOrEqual(14);
      expect(AVR_TARIFVORLAGE_ABWEICHUNGEN.length).toBeGreaterThanOrEqual(4);
      expect(Object.isFrozen(AVR_DD_ANLAGEN_KATALOG)).toBe(true);
      expect(Object.isFrozen(AVR_TARIFVORLAGE_ABWEICHUNGEN)).toBe(true);
      const abwByFeld = Object.fromEntries(AVR_TARIFVORLAGE_ABWEICHUNGEN.map((a) => [a.feld, a]));
      expect(abwByFeld["zuschlagssaetze[id=samstag].bedingung"].entwurfInTarifvorlagen).toMatch(/bereits angeglichen/);
      expect(abwByFeld["zuschlagssaetze[id=feiertag-werktag].bedingung"].entwurfInTarifvorlagen).toMatch(/bereits angeglichen/);
      expect(abwByFeld["zuschlagssaetze[id=bereitschaftsdienst-nacht]"].entwurfInTarifvorlagen).toMatch(/anlage9_ueberstundenentgelt/);
      expect(abwByFeld["zuschlagssaetze[*].kumulativMitNacht"].entwurfInTarifvorlagen).toMatch(/bereits angeglichen/);
      expect(abwByFeld["einstellungenVorlage (wochenstunden, urlaubsanspruch, ruhezeit, maxTagesstunden, ausgleichWochen)"].entwurfInTarifvorlagen).toMatch(/HOLD Item 5/);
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
    it("schaltet AVR.DD Bund Schicht-/Wechselschichtzulagen, Anlage 9 (2025→2026) und Anlage-6-Vitaltag exakt um", () => {
      const vorAnlage9 = avrDiakonieFuerRegion("avr-dd-bund", "2025-02-28").daten;
      expect(vorAnlage9.anlage9Tabelle.wert).toBeNull();

      const vorSept = avrDiakonieFuerRegion("avr-dd-bund", "2026-08-31").daten;
      expect(vorSept.schichtzulagen.wechselschichtMonat.wert).toBe(150);
      expect(vorSept.schichtzulagen.schichtMonat.wert).toBe(60);
      expect(vorSept.anlage9Tabelle.wert).toHaveLength(13);
      expect(vorSept.anlage9Tabelle.quelle.url).toBe("https://www.arkdd.de/avr/avrdd_20250301.pdf");
      expect(vorSept.anlage9Tabelle.wert[0]).toMatchObject({ eg: 1, stundenentgelt: 14.56, ueberstundenEntgeltAnlage8: 18.93 });
      expect(vorSept.anlage9Tabelle.wert[12]).toMatchObject({ eg: 13, stundenentgelt: 44.57, ueberstundenEntgeltAnlage8: 51.26 });
      expect(vorSept.urlaub.vitaltag.wert).toBe(1);

      const abSept2026 = avrDiakonieFuerRegion("avr-dd-bund", "2026-09-01").daten;
      expect(abSept2026.schichtzulagen.wechselschichtMonat.wert).toBe(200);
      expect(abSept2026.schichtzulagen.schichtMonat.wert).toBe(80);
      expect(abSept2026.anlage9Tabelle.wert).toHaveLength(13);
      expect(abSept2026.anlage9Tabelle.wert[0]).toMatchObject({ eg: 1, stundenentgelt: 15.34, ueberstundenEntgeltAnlage8: 19.94 });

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
      expect(d2027Jul.bereitschaftUndRufbereitschaft.nachtBdZuschlagTeilA.wert).toBe(10);
      expect(d2027Jul.anlage9Tabelle.wert).toBeNull();
      expect(d2026.anlage9Tabelle.wert).toHaveLength(13);
      expect(d2026.anlage9Tabelle.wert[0]).toMatchObject({ eg: 1, stundenentgelt: 14.94, ueberstundenEntgeltAnlage8: 19.42 });
      expect(d2027Jan.anlage9Tabelle.wert).toHaveLength(13);
      expect(d2027Jan.anlage9Tabelle.wert[0]).toMatchObject({ eg: 1, stundenentgelt: 15.61, ueberstundenEntgeltAnlage8: 20.29 });
      expect(d2026.bereitschaftUndRufbereitschaft.stufenTeilBJugendhilfe.wert.map((s) => s.faktor)).toEqual([0.25, 0.375, 0.525, 0.675]);
      expect(d2027Jan.bereitschaftUndRufbereitschaft.stufenTeilBJugendhilfe.wert.map((s) => s.faktor)).toEqual([0.29, 0.43, 0.585, 0.72]);
      expect(d2026.bereitschaftUndRufbereitschaft.nachtBdZuschlagTeilA.wert).toBeNull();
      expect(d2026.zuschlaege.feiertagAmSonntagUndVorfest.wert).toBe(60);

      // Fail-closed Grenzen AVR DWBO (2025-12-31 & 2028-01-01):
      const d2025 = avrDiakonieFuerRegion("avr-dwbo", "2025-12-31").daten;
      expect(d2025.entgeltrunde.wert).toBeNull();
      expect(d2025.anlage9Tabelle.wert).toBeNull();
      expect(d2025.bereitschaftUndRufbereitschaft.stufenTeilBJugendhilfe.wert).toBeNull();
      const d2028 = avrDiakonieFuerRegion("avr-dwbo", "2028-01-01").daten;
      expect(d2028.anlage9Tabelle.wert).toBeNull();
      expect(d2028.bereitschaftUndRufbereitschaft.stufenTeilBJugendhilfe.wert).toBeNull();
    });

    it("verifiziert BAT-KF Anlagen 5 & 6 (2026→2027), AVR-Württemberg und TV DN 12. ÄTV inkl. Fail-Closed-Grenzen", () => {
      const bat2026Jan = avrDiakonieFuerRegion("bat-kf-rwl", "2026-01-31").daten;
      expect(bat2026Jan.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.rettungsdienstEinsatzzuschlagEur.wert).toBeNull();
      expect(bat2026Jan.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.dienstplanFristMonate.wert).toBeNull();
      expect(bat2026Jan.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.anlageATabelle.wert).toBeNull();

      const bat2026 = avrDiakonieFuerRegion("bat-kf-rwl", "2026-12-31").daten;
      expect(bat2026.ruhezeitUndPausen.pausenRegel.wert).toBe("kurzpausen_schichtbetrieb_bezahlt");
      expect(bat2026.ruhezeitUndPausen.ruhezeitStunden.wert).toBe(11);
      expect(bat2026.ruhezeitUndPausen.ruhezeitKuerzungMinStunden.wert).toBe(9);
      expect(bat2026.bereitschaftUndRufbereitschaft.anlage5Tabellen2026.wert.anlage1["15Ü"]).toBe(45.53);
      expect(bat2026.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.nachtfenster.wert).toEqual({ von: "21:00", bis: "06:00" });
      expect(bat2026.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.nachtZuschlagProzent.wert).toBe(22.5);
      expect(bat2026.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.schichtzulagen.wert).toBeNull();
      expect(bat2026.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.dienstplanFristMonate.wert).toBeNull();
      expect(bat2026.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.erholungsurlaub5TageWoche.wert).toBe(30);
      expect(bat2026.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.rettungsdienstEinsatzzuschlagEur.wert).toBe(28.7);
      expect(bat2026.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.anlageATabelle.wert[0].stufen[0]).toBe(5885);

      const bat2027 = avrDiakonieFuerRegion("bat-kf-rwl", "2027-01-01").daten;
      expect(bat2027.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.nachtfenster.wert).toEqual({ von: "20:00", bis: "06:00" });
      expect(bat2027.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.nachtZuschlagProzent.wert).toBe(25);
      expect(bat2027.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.schichtzulagen.wert).toEqual({ wechselschichtMonat: 315, schichtMonat: 315 });
      expect(bat2027.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.dienstplanFristMonate.wert).toBe(1);
      expect(bat2027.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.erholungsurlaub5TageWoche.wert).toBe(31);
      expect(avrDiakonieFuerRegion("bat-kf-rwl", "2027-04-01").daten.bereitschaftUndRufbereitschaft.anlage5Tabellen2026.wert).toBeNull();
      expect(avrDiakonieFuerRegion("bat-kf-rwl", "2027-08-01").daten.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.anlageATabelle.wert).toBeNull();
      expect(avrDiakonieFuerRegion("bat-kf-rwl", "2027-08-01").daten.bereitschaftUndRufbereitschaft.tvAerzteKfAnlage6.rettungsdienstEinsatzzuschlagEur.wert).toBeNull();
      expect(avrDiakonieFuerRegion("bat-kf-rwl", "2026-04-30").daten.bereitschaftUndRufbereitschaft.anlage5Tabellen2026.wert).toBeNull();

      const wue2025 = avrDiakonieFuerRegion("avr-wuerttemberg", "2026-04-30").daten;
      expect(wue2025.entgeltrunde.wert).toEqual({ linearProzent: 3.0, mindestbetragEur: 110 });
      expect(wue2025.anlageATabelle.wert).toHaveLength(18);
      expect(wue2025.anlageATabelle.wert[0].stufen[0]).toBe(5669.12);
      expect(wue2025.bereitschaftUndRufbereitschaft.anlageGBtkTabelle.wert.anlageA[0]).toEqual(["EG 15", 36.23]);
      expect(wue2025.bereitschaftUndRufbereitschaft.anlageGBtbTabelle.wert.anlageE[0]).toEqual(["P 16", 37.71]);
      expect(avrDiakonieFuerRegion("avr-wuerttemberg", "2025-03-31").daten.entgeltrunde.wert).toBeNull();
      expect(avrDiakonieFuerRegion("avr-wuerttemberg", "2025-03-31").daten.anlageATabelle.wert).toBeNull();
      expect(avrDiakonieFuerRegion("avr-wuerttemberg", "2025-12-31").daten.bereitschaftUndRufbereitschaft.anlageGBtbTabelle.wert.handwerkAb2026).toBeNull();
      expect(avrDiakonieFuerRegion("avr-wuerttemberg", "2026-01-01").daten.bereitschaftUndRufbereitschaft.anlageGBtbTabelle.wert.handwerkAb2026[0]).toEqual(["9a", 26.9]);

      const wue2026 = avrDiakonieFuerRegion("avr-wuerttemberg", "2026-12-31").daten;
      expect(wue2026.gueltigkeit.primaerquelleStand).toBe("2026-05-29");
      expect(wue2026.entgeltrunde.wert).toEqual({ linearProzent: 2.8, mindestbetragEur: null });
      expect(wue2026.anlageATabelle.wert).toHaveLength(18);
      expect(wue2026.anlageATabelle.wert[0].stufen[0]).toBe(5827.86);
      expect(wue2026.arbeitszeit.ausgleichszeitraum.wert).toBe("1_jahr");
      expect(wue2026.arbeitszeit.anlageALaufzeitBis.wert).toBe("2027-03-31");
      expect(wue2026.nachtfenster.von.wert).toBe("21:00");
      expect(wue2026.schichtzulagen.wechselschichtMonat.wert).toBe(200);
      expect(wue2026.schichtzulagen.schichtMonat.wert).toBe(100);
      expect(wue2026.schichtzulagen.pflegeWechselschichtMonatBtB.wert).toEqual({ staendigEurMonat: 250, nichtStaendigEurStunde: 1.47 });
      expect(wue2026.schichtzulagen.einspringzuschlag.wert).toMatchObject({ eurJeDienst: 60, vorlaufStundenMax: 96, teilzeitKuerzung: false });
      expect(wue2026.bereitschaftUndRufbereitschaft.bereitschaftsdienstStufen.wert.map((s) => s.faktor)).toEqual([0.6, 0.75, 0.9]);
      expect(wue2026.bereitschaftUndRufbereitschaft.bereitschaftsdienstStufenBtB.wert.einsatzanteilStaffel.map((s) => s.faktor)).toEqual([0.15, 0.25, 0.4, 0.55]);
      expect(wue2026.bereitschaftUndRufbereitschaft.bereitschaftsdienstStufenBtB.wert.monatsanzahlZuschlag).toEqual({ bd1Bis8: 0.25, bd9Bis12: 0.35, abBd13: 0.45 });
      expect(wue2026.bereitschaftUndRufbereitschaft.anlageGBtkTabelle.wert.aerzte[0]).toEqual(["§ 51 Abs. 3 BT-K", 50.49]);
      expect(wue2026.bereitschaftUndRufbereitschaft.anlageGBtbTabelle.wert.handwerkAb2026[0]).toEqual(["9a", 27.65]);
      expect(wue2026.urlaub.erholungsurlaub5TageWoche.wert).toBe(30);
      expect(wue2026.urlaub.zusatzurlaub.wert).toMatchObject({ wechselschichtJeMonate: 2, schichtJeMonate: 4, deckelTage: 6 });

      const wue2027 = avrDiakonieFuerRegion("avr-wuerttemberg", "2027-01-01").daten;
      expect(wue2027.urlaub.erholungsurlaub5TageWoche.wert).toBe(31);
      expect(wue2027.entgeltrunde.wert).toEqual({ linearProzent: 2.8, mindestbetragEur: null });
      expect(wue2027.schichtzulagen.wechselschichtMonat.wert).toBeNull();
      expect(wue2027.schichtzulagen.schichtMonat.wert).toBeNull();
      expect(wue2027.schichtzulagen.pflegeWechselschichtMonatBtB.wert).toBeNull();

      const wue2027Apr = avrDiakonieFuerRegion("avr-wuerttemberg", "2027-04-01").daten;
      expect(wue2027Apr.entgeltrunde.wert).toBeNull();
      expect(wue2027Apr.anlageATabelle.wert).toBeNull();
      expect(wue2027Apr.bereitschaftUndRufbereitschaft.anlageGBtkTabelle.wert).toBeNull();
      expect(wue2027Apr.bereitschaftUndRufbereitschaft.anlageGBtbTabelle.wert).toBeNull();

      const tvdn2026Jan = avrDiakonieFuerRegion("tv-dn-niedersachsen", "2026-01-15").daten;
      expect(tvdn2026Jan.entgeltrunde.wert).toBeNull();
      expect(tvdn2026Jan.aerzteEntgeltrunde.wert.linearProzent).toBe(2.0);
      expect(tvdn2026Jan.schichtzulagen.vertretungszuschlaege.wert).toBeNull();

      const tvdn2026Feb = avrDiakonieFuerRegion("tv-dn-niedersachsen", "2026-02-28").daten;
      expect(tvdn2026Feb.gueltigkeit.primaerquelleStand).toBe("2025-12-02");
      expect(tvdn2026Feb.entgeltrunde.wert).toBeNull();
      expect(tvdn2026Feb.schichtzulagen.vertretungszuschlaege.wert).toBeNull();
      expect(tvdn2026Feb.schichtzulagen.schichtMonat.wert).toEqual({ spanne18h: 46.02, spanne13h: 35.79 });
      expect(tvdn2026Feb.zuschlaege.nacht.wert).toEqual({ krankenhaeuser: 25, sonstige: 20 });
      expect(tvdn2026Feb.urlaub.erholungsurlaub5TageWoche.wert).toBe(31);

      const tvdn2026Mrz = avrDiakonieFuerRegion("tv-dn-niedersachsen", "2026-03-01").daten;
      expect(tvdn2026Mrz.entgeltrunde.wert).toMatchObject({ linearProzent: 2.8, einmalzahlungEur: 175 });
      expect(tvdn2026Mrz.schichtzulagen.vertretungszuschlaege.wert.freiUnter48h).toEqual({ moFr6Bis22: 100, sonstUndFeiertag: 120 });
      expect(tvdn2026Mrz.schichtzulagen.schichtMonat.wert).toMatchObject({ spanne18h: 145, spanne13h: 75, geteilteDienste: 50 });
      expect(tvdn2026Mrz.zuschlaege.nacht.wert).toEqual({ krankenhaeuser: 27.5, sonstige: 25 });
      expect(tvdn2026Mrz.zuschlaege.vorfesttage24Und31Dez.wert).toBe(25);
      expect(tvdn2026Mrz.bereitschaftUndRufbereitschaft.stufenAbschnittA.wert.map((s) => s.faktor)).toEqual([0.7, 0.85, 1.0]);
      expect(tvdn2026Mrz.bereitschaftUndRufbereitschaft.stufenAbschnittB.wert.map((s) => s.faktor)).toEqual([0.4, 0.55, 0.7]);

      const tvdn2026Jul = avrDiakonieFuerRegion("tv-dn-niedersachsen", "2026-07-01").daten;
      expect(tvdn2026Jul.entgeltrunde.wert.linearProzent).toBe(2.8);
      expect(tvdn2026Jul.aerzteEntgeltrunde.wert.linearProzent).toBe(2.0);

      const tvdn2027Jul = avrDiakonieFuerRegion("tv-dn-niedersachsen", "2027-07-01").daten;
      expect(tvdn2027Jul.entgeltrunde.wert.linearProzent).toBe(2.7);
      expect(tvdn2027Jul.aerzteEntgeltrunde.wert.linearProzent).toBe(2.9);
      expect(tvdn2027Jul.schichtzulagen.schichtMonat.wert).toMatchObject({ spanne18h: 180, spanne13h: 110 });
      expect(tvdn2027Jul.zuschlaege.sonntag.wert).toBe(30);
      expect(tvdn2027Jul.zuschlaege.nacht.wert).toEqual({ krankenhaeuser: 30, sonstige: 30 });
      expect(tvdn2026Feb.stundenentgelttabellen.tabelle1aZeitzuschlaege.wert.zeilen[0]).toMatchObject({ eg: "A IV", stundenentgelt: 63.87, bereitschaftA2BisA4: 60.23 });
      expect(tvdn2026Mrz.stundenentgelttabellen.tabelle1aZeitzuschlaege.wert.zeilen.find((r) => r.eg === "E 2")).toMatchObject({ stundenentgelt: 15.45, nachtNiedrig: 3.86, nachtHoch: 4.25 });
      expect(tvdn2027Jul.stundenentgelttabellen.tabelle1aZeitzuschlaege.wert.zeilen.find((r) => r.eg === "E 2")).toMatchObject({ stundenentgelt: 16.03, sonntag: 4.81, nachtHoch: 4.81 });
      expect(tvdn2027Jul.stundenentgelttabellen.tabelle1bUeberstunden.wert.zeilen.find((r) => r.eg === "E 8a").stufen).toEqual([null, [23.68, 5.92], [24.99, 6.25], [27.23, 6.81]]);
      expect(avrDiakonieFuerRegion("tv-dn-niedersachsen", "2025-01-31").daten.stundenentgelttabellen.tabelle1aZeitzuschlaege.wert).toBeNull();
      expect(avrDiakonieFuerRegion("tv-dn-niedersachsen", "2028-01-01").daten.stundenentgelttabellen.tabelle1aZeitzuschlaege.wert).toBeNull();
      expect(avrDiakonieFuerRegion("tv-dn-niedersachsen", "2028-01-01").daten.entgeltrunde.wert).toBeNull();
    });

    it("schaltet BAT-KF Urlaub (30 → 31), KTD Nord (2027-04-01) und Baden/Mitteldeutschland exakt um", () => {
      expect(avrDiakonieFuerRegion("bat-kf-rwl", "2026-12-31").daten.urlaub.erholungsurlaub5TageWoche.wert).toBe(30);
      expect(avrDiakonieFuerRegion("bat-kf-rwl", "2027-01-01").daten.urlaub.erholungsurlaub5TageWoche.wert).toBe(31);

      const ktd2027Q1 = avrDiakonieFuerRegion("ktd-nord", "2027-03-31").daten;
      expect(ktd2027Q1.gueltigkeit.epistemischerStatus).toBe("primaerquelle_teilweise");
      expect(ktd2027Q1.arbeitszeit.wochenstundenVollzeit.quelle.epistemischerStatus).toBe("primaerquelle_verifiziert");
      expect(ktd2027Q1.arbeitszeit.wochenstundenVollzeit.wert).toBe(39);
      expect(ktd2027Q1.arbeitszeit.ausgleichszeitraum.wert).toBe("kalenderhalbjahr");
      expect(ktd2027Q1.ruhezeitUndPausen.ruhezeitStunden.wert).toBeNull();
      expect(ktd2027Q1.zuschlaege.nacht.wert).toBe(15);
      expect(ktd2027Q1.zuschlaege.sonntag.wert).toBe(40);
      expect(ktd2027Q1.zuschlaege.feiertag.wert).toBe(45);
      expect(ktd2027Q1.zuschlaege.ueberstunden.wert).toBe(17.5);
      expect(ktd2027Q1.zuschlaege.samstag.wert).toBeNull();
      expect(ktd2027Q1.zuschlaege.einspringzuschlag.wert).toEqual({ moBisFrEur: 50, weFeiertagNachtEur: 75, vorlaufStunden: 48 });
      expect(ktd2027Q1.schichtzulagen.schichtMonat.wert).toBe(70);
      expect(ktd2027Q1.schichtzulagen.wechselschichtMonat.wert).toBe(120);
      expect(ktd2027Q1.bereitschaftUndRufbereitschaft.bdFaktorAusserhalbKrankenhaus.wert).toBe(0.45);
      expect(ktd2027Q1.urlaub.erholungsurlaub5TageWoche.wert).toBe(31);
      expect(ktd2027Q1.stundenentgelttabellen.abteilung1.wert.zeilen.E8).toEqual([23.29, 24.63, 26.46, 29.14, 29.66]);
      expect(ktd2027Q1.stundenentgelttabellen.abteilung4.wert.zeilen.EK15).toEqual([29.21, 31.05, 32.89, 35.56, 36.18]);
      expect(ktd2027Q1.stundenentgelttabellen.abteilung5Aerzte.wert.zeilen.A1).toEqual([32.89, 34.76, 36.10, 38.40, 41.15, 42.28]);
      expect(avrDiakonieFuerRegion("ktd-nord", "2026-12-31").daten.urlaub.erholungsurlaub5TageWoche.wert).toBe(30);
      expect(avrDiakonieFuerRegion("ktd-nord", "2025-12-31").daten.urlaub.erholungsurlaub5TageWoche.wert).toBeNull();
      expect(avrDiakonieFuerRegion("ktd-nord", "2025-02-01").daten.stundenentgelttabellen.abteilung1.wert.zeilen.E1).toEqual([14.10, 14.59, 15.10, 16.10, null]);
      expect(avrDiakonieFuerRegion("ktd-nord", "2025-12-31").daten.stundenentgelttabellen.abteilung4.wert).toBeNull();
      expect(avrDiakonieFuerRegion("ktd-nord", "2026-01-15").daten.stundenentgelttabellen.abteilung5Aerzte.wert.zeilen.A1[0]).toBe(32.24);
      expect(avrDiakonieFuerRegion("ktd-nord", "2028-01-01").daten.stundenentgelttabellen.abteilung1.wert).toBeNull();

      const ktd2027Apr = avrDiakonieFuerRegion("ktd-nord", "2027-04-01").daten;
      expect(ktd2027Apr.stundenentgelttabellen.abteilung1.wert.zeilen.E8).toEqual([23.75, 25.13, 26.99, 29.72, 30.25]);
      expect(ktd2027Apr.stundenentgelttabellen.abteilung2.wert.zeilen.ES14).toEqual([36.10, 39.85, 43.64, 48.44, 49.31]);
      expect(ktd2027Apr.stundenentgelttabellen.abteilung3.wert.zeilen.EP14).toEqual([36.10, 39.85, 43.64, 48.44, 49.31]);
      expect(ktd2027Apr.stundenentgelttabellen.abteilung4.wert.zeilen.EK15).toEqual([29.79, 31.67, 33.55, 36.28, 36.90]);
      expect(ktd2027Apr.zuschlaege.nacht.wert).toBe(17.5);
      expect(ktd2027Apr.zuschlaege.sonntag.wert).toBe(50);
      expect(ktd2027Apr.schichtzulagen.schichtMonat.wert).toBe(80);
      expect(ktd2027Apr.schichtzulagen.wechselschichtMonat.wert).toBe(140);
      expect(ktd2027Apr.bereitschaftUndRufbereitschaft.bdFaktorAusserhalbKrankenhaus.wert).toBe(0.5);

      const baden2027Feb = avrDiakonieFuerRegion("avr-baden", "2027-02-28").daten;
      expect(baden2027Feb.entgeltrunde.wert).toBeNull();
      expect(baden2027Feb.nachtfenster.von.wert).toBe("21:00");
      expect(baden2027Feb.nachtfenster.bis.wert).toBe("06:00");
      expect(baden2027Feb.erfahrungsstufe2ZuschlagEg1Bis4.wert).toEqual({ linearProzent: 2.0, geltungsbereich: "EG1-4_erfahrungsstufe_2" });
      expect(baden2027Feb.ergaenzungstabelleZu15.wert[0]).toMatchObject({ eg: 1, erfahrungsstufe1: 2577.49, erfahrungsstufe2: 2629.04 });
      expect(baden2027Feb.ruhezeitUndPausen.ruhezeitStunden.wert).toBe(11);
      const baden2027Mrz = avrDiakonieFuerRegion("avr-baden", "2027-03-01").daten;
      expect(baden2027Mrz.entgeltrunde.wert).toBeNull();
      expect(baden2027Mrz.erfahrungsstufe2ZuschlagEg1Bis4.wert).toEqual({ linearProzent: 4.0, geltungsbereich: "EG1-4_erfahrungsstufe_2" });
      expect(baden2027Mrz.ergaenzungstabelleZu15.wert[0]).toMatchObject({ eg: 1, erfahrungsstufe1: 2577.49, erfahrungsstufe2: 2680.59 });
      expect(avrDiakonieFuerRegion("avr-baden", "2026-02-28").daten.erfahrungsstufe2ZuschlagEg1Bis4.wert).toBeNull();

      expect(avrDiakonieFuerRegion("avr-mitteldeutschland", "2026-12-31").daten.entgeltrunde.wert.linearProzent).toBe(3.0);
      expect(avrDiakonieFuerRegion("avr-mitteldeutschland", "2027-01-01").daten.entgeltrunde.wert.linearProzent).toBe(2.8);

      // AVR.KW & AVR.HN Mindestlaufzeit endet 2027-06-30 → danach fail-closed null:
      const kw2027Jun = avrDiakonieFuerRegion("avr-kw-hessen", "2027-06-30").daten;
      expect(kw2027Jun.anlage9Tabelle.wert).toHaveLength(13);
      expect(kw2027Jun.anlage2Tabelle.wert).toHaveLength(13);
      expect(kw2027Jun.entgeltrunde.wert.linearProzent).toBe(4.0);
      const kw2027Jul = avrDiakonieFuerRegion("avr-kw-hessen", "2027-07-01").daten;
      expect(kw2027Jul.anlage9Tabelle.wert).toBeNull();
      expect(kw2027Jul.anlage2Tabelle.wert).toBeNull();
      expect(kw2027Jul.entgeltrunde.wert).toBeNull();

      const hn2027Jun = avrDiakonieFuerRegion("avr-hn-hessen", "2027-06-30").daten;
      expect(hn2027Jun.entgeltrunde.wert.linearProzent).toBe(4.0);
      expect(hn2027Jun.anlage2Tabelle.wert).toHaveLength(14);
      expect(hn2027Jun.anlage2ATabelleAerzte.wert).toHaveLength(4);
      expect(hn2027Jun.aerzteStundenentgelt.wert["A 1"]).toBe(35.11);
      const hn2027Jul = avrDiakonieFuerRegion("avr-hn-hessen", "2027-07-01").daten;
      expect(hn2027Jul.anlage2Tabelle.wert).toBeNull();
      expect(hn2027Jul.entgeltrunde.wert).toBeNull();
    });

    it("bildet die gespaltenen Inkrafttretensdaten des ARK.DD-Schlichtungsspruchs 17.11.2026 (Anlage 8a) exakt ab", () => {
      expect(avrDiakonieFuerRegion("avr-dd-bund-aerzte", "2024-12-31").daten.zuschlaege.einsatzzuschlagRettungsdienstEur.wert).toBeNull();

      const aVor = avrDiakonieFuerRegion("avr-dd-bund-aerzte", "2026-03-31").daten;
      expect(aVor.monatsentgeltTabelle.wert).toBeNull();
      expect(aVor.zuschlaege.einsatzzuschlagRettungsdienstEur.wert).toBe(33.28);
      expect(aVor.urlaub.erholungsurlaub5TageWoche.wert).toBe(31);
      expect(aVor.ruhezeitUndPausen.ruhezeitStunden.wert).toBeNull();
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
    it("verifiziert AVR-Bayern gegen die offizielle PDF-Ausgabe Stand 01.01.2027 inkl. Stichtagsgrenzen und hält offene Felder fail-closed", () => {
      const by2025 = avrDiakonieFuerRegion("avr-bayern", "2025-12-31").daten;
      expect(by2025.entgeltrunde.wert).toBeNull();
      expect(by2025.anlage3Tabelle.wert).toBeNull();
      expect(by2025.jahressonderzahlung.wert).toBeNull();
      expect(by2025.schichtzulagen.schichtMonat.wert).toBeNull();
      expect(by2025.schichtzulagen.schichtMitBdZusatzMonat.wert).toBeNull();
      expect(by2025.schichtzulagen.wechselschichtMonat.wert).toBeNull();
      expect(by2025.schichtzulagen.vertretungszuschlaege.wert).toBeNull();
      expect(by2025.zuschlaege.ueberstunden.wert).toBeNull();
      expect(by2025.zuschlaege.samstag.wert).toBeNull();
      expect(by2025.arbeitszeit.freieSonntageProMonatSoll.wert).toBeNull();

      const by2026Feb = avrDiakonieFuerRegion("avr-bayern", "2026-02-28").daten;
      expect(by2026Feb.gueltigkeit.epistemischerStatus).toBe("primaerquelle_teilweise");
      expect(by2026Feb.entgeltrunde.wert).toMatchObject({ linearProzent: 3.0, mindestbetragEur: 110 });
      expect(by2026Feb.anlage3Tabelle.wert.stufenBezeichnungen[5]).toBe("Sonderstufe");
      expect(by2026Feb.anlage3Tabelle.wert.zeilen).toHaveLength(13);
      expect(by2026Feb.anlage3Tabelle.wert.zeilen[0]).toMatchObject({ eg: "E 02" });
      expect(by2026Feb.schichtzulagen.schichtMonat.wert).toBe(50);
      expect(by2026Feb.schichtzulagen.schichtMitBdZusatzMonat.wert).toBeNull();
      expect(by2026Feb.schichtzulagen.wechselschichtMonat.wert).toBe(155);
      expect(by2026Feb.zuschlaege.samstag.wert).toBeNull();

      const by2026Dec = avrDiakonieFuerRegion("avr-bayern", "2026-12-31").daten;
      expect(by2026Dec.arbeitszeit.wochenstundenVollzeit.wert).toBe(40);
      expect(by2026Dec.arbeitszeit.stundenteiler.wert).toBe(173.92);
      expect(by2026Dec.arbeitszeit.ausgleichszeitraum.wert).toBe("1_kalenderjahr");
      expect(by2026Dec.arbeitszeit.freieSonntageProMonatSoll.wert).toBe(2);
      expect(by2026Dec.arbeitszeit.ersatzruhetagFristWochen.wert).toBe(2);
      expect(by2026Dec.ruhezeitUndPausen.ruhezeitStunden.wert).toBe(11);
      expect(by2026Dec.nachtfenster.von.wert).toBe("21:00");
      expect(by2026Dec.nachtfenster.bis.wert).toBe("06:00");
      expect(by2026Dec.schichtzulagen.schichtMonat.wert).toBe(100);
      expect(by2026Dec.schichtzulagen.schichtMitBdZusatzMonat.wert).toBe(30);
      expect(by2026Dec.schichtzulagen.wechselschichtMonat.wert).toBe(250);
      expect(by2026Dec.schichtzulagen.vertretungszuschlaege.wert).toMatchObject({ stufeI: 30, stufeII: 45, kurzfristigBis72h: 60 });
      expect(by2026Dec.zuschlaege.ueberstunden.wert).toEqual({ "EG1-4": 30, "EG5-8": 25, EG9: 20, "EG10-14_EI-EIV": 15 });
      expect(by2026Dec.zuschlaege.sonntag.wert).toEqual({ "EG1-4": 30, "EG5-14_EI-EIV": 25 });
      expect(by2026Dec.zuschlaege.feiertagWerktag.wert).toBe(35);
      expect(by2026Dec.zuschlaege.feiertagAmSonntag.wert).toBe(50);
      expect(by2026Dec.zuschlaege.nacht.wert).toEqual({ "EG1-9": 25, "EG10-14": 20, mindestEurJeStunde: 3.5 });
      expect(by2026Dec.zuschlaege.samstag.wert).toBeNull();
      expect(by2026Dec.jahressonderzahlung.wert).toBe(85);
      expect(by2026Dec.bereitschaftUndRufbereitschaft.stufenAllgemein.wert.map((s) => s.faktor)).toEqual([0.4, 0.5, 0.65, 0.8]);
      expect(by2026Dec.bereitschaftUndRufbereitschaft.heimeTechnikSonstigeFaktor.wert).toBe(0.25);
      expect(by2026Dec.bereitschaftUndRufbereitschaft.rufbereitschaftFaktor.wert).toBe(0.125);
      expect(by2026Dec.urlaub.erholungsurlaub5TageWoche.wert).toBe(30);
      expect(by2026Dec.urlaub.zusatzurlaubNachtStaffel.wert.stunden).toEqual([110, 220, 330, 450]);
      expect(by2026Dec.offeneDokumente).toHaveLength(1);
      expect(by2026Dec.offeneDokumente[0].url).toBe("https://ark-bayern.de/download/avr-bayern-stand-21-05-2026/?wpdmdl=6703");
      expect(by2026Dec.offeneDokumente[0].wert).toBeNull();

      const by2027Jan = avrDiakonieFuerRegion("avr-bayern", "2027-01-01").daten;
      expect(by2027Jan.entgeltrunde.wert).toMatchObject({ linearProzent: 2.5, stufe6Ab: "2027-07-01" });
      expect(by2027Jan.zuschlaege.samstag.wert).toBe(5);
      expect(by2027Jan.anlage3Tabelle.wert.stufenBezeichnungen[5]).toBe("Sonderstufe");
      expect(by2027Jan.anlage3Tabelle.wert.stufenlaufzeiten.stufe4Zu5Monate).toBe(84);

      const by2027Jul = avrDiakonieFuerRegion("avr-bayern", "2027-07-01").daten;
      expect(by2027Jul.anlage3Tabelle.wert.stufenBezeichnungen[5]).toBe("Stufe 6");
      expect(by2027Jul.anlage3Tabelle.wert.stufenlaufzeiten).toMatchObject({ stufe4Zu5Monate: 72, stufe5Zu6Monate: 60 });

      const by2028 = avrDiakonieFuerRegion("avr-bayern", "2028-01-01").daten;
      expect(by2028.entgeltrunde.wert).toBeNull();
      expect(by2028.anlage3Tabelle.wert).toBeNull();

      // Anlage 3a Ärzte (PDF Stand 01.01.2027 S. 74, Beschluss ARK-Bayern 25.02.2025)
      const byPreAerzte = avrDiakonieFuerRegion("avr-bayern", "2025-07-31").daten;
      expect(byPreAerzte.anlage3aAerzteTabelle.wert).toBeNull();

      const byMay26 = avrDiakonieFuerRegion("avr-bayern", "2026-05-31").daten;
      expect(byMay26.anlage3aAerzteTabelle.wert.zeilen).toHaveLength(4);
      expect(byMay26.anlage3aAerzteTabelle.wert.zeilen[0]).toMatchObject({ eg: "I", monatsentgelt: [5609.85, 5927.86, 6154.97, 6548.61, 7018.01, 7211.07] });
      expect(byMay26.anlage3aAerzteTabelle.wert.zeilen[2].monatsentgelt.slice(3)).toEqual([null, null, null]);
      expect(byMay26.anlage3aAerzteTabelle.wert.zeilen[3].monatsentgelt.slice(0, 2)).toEqual([10909.31, 11689.17]);

      const byJun26 = avrDiakonieFuerRegion("avr-bayern", "2026-06-01").daten;
      expect(byJun26.anlage3aAerzteTabelle.wert.zeilen).toHaveLength(4);
      expect(byJun26.anlage3aAerzteTabelle.wert.zeilen[0]).toMatchObject({ eg: "I", monatsentgelt: [5722.05, 6046.42, 6278.07, 6679.58, 7158.37, 7355.29] });
      expect(byJun26.anlage3aAerzteTabelle.wert.zeilen[1].monatsentgelt[5]).toBe(9698.61);
      expect(byJun26.anlage3aAerzteTabelle.wert.zeilen[1].stundenentgelt[5]).toBe(55.76);
      expect(byJun26.anlage3aAerzteTabelle.wert.zeilen[3].stundenentgelt.slice(0, 2)).toEqual([63.98, 68.55]);
      expect(byJun26.anlage3aAerzteTabelle.hinweis).toMatch(/9\.698,61/);
      expect(byJun26.anlage3aAerzteTabelle.hinweis).toMatch(/55,77 €\/h/);

      // × 1,02-Prüfung für die 16 regulären Anlage-3a-Zellen (Ausnahme Originaldruck II St. 6: 9.698,61 statt 9.698,91)
      let regulaere3aZellen = 0;
      for (let r = 0; r < byMay26.anlage3aAerzteTabelle.wert.zeilen.length; r += 1) {
        const z25 = byMay26.anlage3aAerzteTabelle.wert.zeilen[r];
        const z26 = byJun26.anlage3aAerzteTabelle.wert.zeilen[r];
        for (let i = 0; i < z25.monatsentgelt.length; i += 1) {
          if (z25.monatsentgelt[i] === null) continue;
          if (z25.eg === "II" && i === 5) {
            expect(z26.monatsentgelt[i]).toBe(9698.61);
            continue;
          }
          expect(z26.monatsentgelt[i], `3a ${z25.eg} St.${i + 1}`).toBe(Math.round(z25.monatsentgelt[i] * 1.02 * 100) / 100);
          regulaere3aZellen += 1;
        }
      }
      expect(regulaere3aZellen).toBe(16);

      for (const tbl of [byMay26.anlage3aAerzteTabelle.wert.zeilen, byJun26.anlage3aAerzteTabelle.wert.zeilen]) {
        for (const z of tbl) {
          for (let i = 0; i < z.monatsentgelt.length; i += 1) {
            if (z.monatsentgelt[i] === null) {
              expect(z.stundenentgelt[i]).toBeNull();
            } else {
              const erwartetStd = Math.round((z.monatsentgelt[i] / 173.92) * 100) / 100;
              expect(z.stundenentgelt[i], `${z.eg} St.${i + 1}`).toBe(erwartetStd);
            }
          }
        }
      }

      // Anlage 4 Kinder- und Jugendhilfe (§ 78f SGB VIII, PDF S. 79–80)
      expect(by2025.anlage4JugendhilfeTabelle.wert).toBeNull();
      expect(by2028.anlage4JugendhilfeTabelle.wert).toBeNull();

      const a426 = by2026Dec.anlage4JugendhilfeTabelle.wert;
      const a427Jan = by2027Jan.anlage4JugendhilfeTabelle.wert;
      const a427Jul = by2027Jul.anlage4JugendhilfeTabelle.wert;
      expect(a426.stufenBezeichnungen).toHaveLength(5);
      expect(a427Jan.stufenBezeichnungen).toHaveLength(5);
      expect(a427Jul.stufenBezeichnungen).toHaveLength(6);
      expect(a427Jul.stufenlaufzeiten).toMatchObject({ stufe4Zu5Monate: 72, stufe5Zu6Monate: 60 });
      expect(a426.zeilen.map((z) => z.eg)).toEqual(["E 8", "E 9", "E 10", "E 11"]);
      expect(a427Jan.zeilen[2].monatsentgelt[4]).toBe(5570.24);
      expect(a427Jul.zeilen[2].monatsentgelt[4]).toBe(5570.55);
      expect(by2027Jan.anlage4JugendhilfeTabelle.hinweis).toMatch(/5\.570,24/);

      for (const tbl of [a426.zeilen, a427Jan.zeilen, a427Jul.zeilen]) {
        for (const z of tbl) {
          for (let i = 0; i < z.monatsentgelt.length; i += 1) {
            expect(z.stundenentgelt[i], `Anl.4 ${z.eg} St.${i + 1}`).toBe(Math.round((z.monatsentgelt[i] / 173.92) * 100) / 100);
          }
        }
      }
      for (let r = 0; r < 4; r += 1) {
        for (let i = 0; i < 5; i += 1) {
          const exp = Math.round(a426.zeilen[r].monatsentgelt[i] * 1.025 * 100) / 100;
          expect(a427Jul.zeilen[r].monatsentgelt[i], `Anl.4 2027-07 ${a426.zeilen[r].eg} St.${i + 1}`).toBe(exp);
          if (!(r === 2 && i === 4)) {
            expect(a427Jan.zeilen[r].monatsentgelt[i], `Anl.4 2027-01 ${a426.zeilen[r].eg} St.${i + 1}`).toBe(exp);
          }
        }
      }

      expect(by2026Dec.offeneDokumente[0].hinweis).toContain("Anlage 3a Ärzte (01.08.2025, 01.06.2026");
      expect(by2026Dec.offeneDokumente[0].hinweis).toContain("Anlage 4 Kinder- und Jugendhilfe (01.01.2026, 01.01.2027, 01.07.2027");
    });

    it("hält nicht zugängliche/unvollständige Regionalwerke strikt auf wert: null", () => {
      const d = avrDiakonieFuerRegion("avr-mitteldeutschland", AVR_QUELLEN_STAND).daten;
      expect(d.gueltigkeit.epistemischerStatus).toBe("offen");
      expect(d.arbeitszeit.wert).toBeNull();
      expect(d.ruhezeitUndPausen.wert).toBeNull();
      expect(d.nachtfenster.wert).toBeNull();
      expect(d.zuschlaege.wert).toBeNull();
      expect(d.schichtzulagen.wert).toBeNull();
      expect(d.bereitschaftUndRufbereitschaft.wert).toBeNull();
      expect(d.urlaub.wert).toBeNull();
      expect(d.offeneDokumente.length).toBeGreaterThanOrEqual(1);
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

    it("stimmt AVR.DD Anlage 9 (2025-03-01) und AVR DWBO Anlage 9 (2026–2027) arithmetisch für alle 13 EG", () => {
      // Toleranz ≤ 1 ct wegen Rundung der Stundenentgeltbasis in den amtlichen PDF-Tabellen
      const erwarteCent = (basisEur, pct, tabEur, label) => {
        const sollCent = (Math.round(basisEur * 100) * pct) / 100;
        const istCent = Math.round(tabEur * 100);
        expect(Math.abs(istCent - sollCent), `${label}: ${sollCent} vs ${istCent} (Toleranz ≤ 1 ct)`).toBeLessThanOrEqual(1);
      };

      const avrdd2025 = avrDiakonieFuerRegion("avr-dd-bund", "2026-08-31").daten.anlage9Tabelle.wert;
      for (const r of avrdd2025) {
        const uPct = r.eg <= 3 ? 30 : r.eg <= 7 ? 25 : r.eg === 8 ? 20 : 15;
        erwarteCent(r.stundenentgelt, uPct, r.ueberstundenZuschlag, `AVRDD2025 EG${r.eg} ue`);
        erwarteCent(r.stundenentgelt, 35, r.sonntagOderFeiertag, `AVRDD2025 EG${r.eg} so`);
        erwarteCent(r.stundenentgelt, 50, r.feiertagAmSonntag, `AVRDD2025 EG${r.eg} fso`);
        erwarteCent(r.stundenentgelt, 25, r.nacht, `AVRDD2025 EG${r.eg} na`);
        erwarteCent(r.stundenentgelt, 15, r.samstag, `AVRDD2025 EG${r.eg} sa`);
      }

      for (const datum of ["2026-01-15", "2026-09-01", "2027-03-01"]) {
        const rows = avrDiakonieFuerRegion("avr-dwbo", datum).daten.anlage9Tabelle.wert;
        expect(rows).toHaveLength(13);
        for (const r of rows) {
          const uPct = r.eg <= 3 ? 30 : r.eg <= 7 ? 25 : r.eg === 8 ? 20 : 15;
          const sPct = r.eg <= 3 ? 40 : 35;
          erwarteCent(r.stundenentgelt, uPct, r.ueberstundenZuschlag, `DWBO ${datum} EG${r.eg} ue`);
          erwarteCent(r.stundenentgelt, sPct, r.sonntag, `DWBO ${datum} EG${r.eg} so`);
          erwarteCent(r.stundenentgelt, 60, r.feiertagAmSonntagUndVorfest, `DWBO ${datum} EG${r.eg} fso`);
          erwarteCent(r.stundenentgelt, 45, r.feiertagUndVorfest, `DWBO ${datum} EG${r.eg} ft`);
          erwarteCent(r.stundenentgelt, 30, r.nacht, `DWBO ${datum} EG${r.eg} na`);
        }
      }

      // AR-AVR Baden 59116.pdf: Erfahrungsstufe 2 = Erfahrungsstufe 1 * 1,02 (2026) bzw. * 1,04 (ab 03/2027)
      for (const [datum, faktor] of [["2026-03-01", 102], ["2026-09-01", 102], ["2027-03-01", 104]]) {
        const rows = avrDiakonieFuerRegion("avr-baden", datum).daten.ergaenzungstabelleZu15.wert;
        expect(rows).toHaveLength(4);
        for (const r of rows) {
          erwarteCent(r.erfahrungsstufe1, faktor, r.erfahrungsstufe2, `Baden ${datum} EG${r.eg}`);
        }
      }

      // AVR-Bayern Anlage 3 (PDF S. 70–72): 2027-01-01 = 2026-01-01 * 1,025; Stundenentgelt = Monatsentgelt / 173,92 (40 * 4,348)
      const by2026Rows = avrDiakonieFuerRegion("avr-bayern", "2026-01-01").daten.anlage3Tabelle.wert.zeilen;
      const by2027Rows = avrDiakonieFuerRegion("avr-bayern", "2027-01-01").daten.anlage3Tabelle.wert.zeilen;
      expect(by2026Rows).toHaveLength(13);
      expect(by2027Rows).toHaveLength(13);
      for (let i = 0; i < by2026Rows.length; i += 1) {
        const r26 = by2026Rows[i];
        const r27 = by2027Rows[i];
        expect(r27.eg).toBe(r26.eg);
        for (let s = 0; s < 6; s += 1) {
          if (r26.monatsentgelt[s] === null) {
            expect(r27.monatsentgelt[s]).toBeNull();
            expect(r26.stundenentgelt[s]).toBeNull();
            expect(r27.stundenentgelt[s]).toBeNull();
            continue;
          }
          erwarteCent(r26.monatsentgelt[s], 102.5, r27.monatsentgelt[s], `Bayern ${r26.eg} S${s + 1} +2.5%`);
          expect(Math.abs(Math.round(r26.stundenentgelt[s] * 100) - Math.round((r26.monatsentgelt[s] * 100) / 173.92))).toBeLessThanOrEqual(1);
          expect(Math.abs(Math.round(r27.stundenentgelt[s] * 100) - Math.round((r27.monatsentgelt[s] * 100) / 173.92))).toBeLessThanOrEqual(1);
        }
      }

      // AVR-Württemberg Anlage A & G (2025-04-01 → 2026-05-01 = +2,8 % für alle 106 bzw. 35/39 Zellen):
      const wueA25 = avrDiakonieFuerRegion("avr-wuerttemberg", "2026-04-30").daten.anlageATabelle.wert;
      const wueA26 = avrDiakonieFuerRegion("avr-wuerttemberg", "2026-05-01").daten.anlageATabelle.wert;
      expect(wueA25).toHaveLength(18);
      expect(wueA26).toHaveLength(18);
      for (let i = 0; i < wueA25.length; i += 1) {
        expect(wueA26[i].eg).toBe(wueA25[i].eg);
        for (let s = 0; s < 6; s += 1) {
          if (wueA25[i].stufen[s] === null) {
            expect(wueA26[i].stufen[s]).toBeNull();
            continue;
          }
          erwarteCent(wueA25[i].stufen[s], 102.8, wueA26[i].stufen[s], `Wue A EG${wueA25[i].eg} S${s + 1} +2.8%`);
        }
      }
      const wueGBtk25 = avrDiakonieFuerRegion("avr-wuerttemberg", "2026-04-30").daten.bereitschaftUndRufbereitschaft.anlageGBtkTabelle.wert;
      const wueGBtk26 = avrDiakonieFuerRegion("avr-wuerttemberg", "2026-05-01").daten.bereitschaftUndRufbereitschaft.anlageGBtkTabelle.wert;
      for (const sec of ["anlageA", "aerzte", "anlageE"]) {
        expect(wueGBtk26[sec]).toHaveLength(wueGBtk25[sec].length);
        for (let i = 0; i < wueGBtk25[sec].length; i += 1) {
          erwarteCent(wueGBtk25[sec][i][1], 102.8, wueGBtk26[sec][i][1], `Wue G BT-K ${sec} ${wueGBtk25[sec][i][0]}`);
        }
      }
      const wueGBtb25 = avrDiakonieFuerRegion("avr-wuerttemberg", "2026-04-30").daten.bereitschaftUndRufbereitschaft.anlageGBtbTabelle.wert;
      const wueGBtb26 = avrDiakonieFuerRegion("avr-wuerttemberg", "2026-05-01").daten.bereitschaftUndRufbereitschaft.anlageGBtbTabelle.wert;
      for (const sec of ["anlageA", "anlageE", "handwerkAb2026"]) {
        expect(wueGBtb26[sec]).toHaveLength(wueGBtb25[sec].length);
        for (let i = 0; i < wueGBtb25[sec].length; i += 1) {
          erwarteCent(wueGBtb25[sec][i][1], 102.8, wueGBtb26[sec][i][1], `Wue G BT-B ${sec} ${wueGBtb25[sec][i][0]}`);
        }
      }
    });

    it("prüft KTD Nord (Abt. 1–5) und TV DN (Teil B IV Nr. 1a/1b) arithmetisch gegen die offiziellen PDF-Tabellen", () => {
      const erwarteCt = (basis, pct, ist, label, tol = 1) => {
        const sollCt = (Math.round(basis * 100) * pct) / 100;
        const istCt = Math.round(ist * 100);
        expect(Math.abs(istCt - sollCt), `${label}: soll ${sollCt.toFixed(2)} ct, ist ${istCt} ct`).toBeLessThanOrEqual(tol);
      };

      // TV DN Teil B IV Nr. 1a (alle 6 Zeiträume × 18 EG)
      for (const datum of ["2025-02-01", "2026-01-15", "2026-03-01", "2026-07-01", "2027-01-01", "2027-07-01"]) {
        const t = avrDiakonieFuerRegion("tv-dn-niedersachsen", datum).daten.stundenentgelttabellen.tabelle1aZeitzuschlaege.wert;
        expect(t.zeilen, `1a ${datum}`).toHaveLength(18);
        for (const r of t.zeilen) {
          erwarteCt(r.stundenentgelt, t.sonntagProzent, r.sonntag, `1a ${datum} ${r.eg} so`);
          erwarteCt(r.stundenentgelt, t.wochenfeiertagProzent, r.wochenfeiertag, `1a ${datum} ${r.eg} wt`);
          if (t.vorfest24Und31DezProzent !== null) {
            erwarteCt(r.stundenentgelt, t.vorfest24Und31DezProzent, r.vorfest24Und31Dez, `1a ${datum} ${r.eg} vf`);
          }
          if (t.nachtNiedrigProzent !== null) {
            erwarteCt(r.stundenentgelt, t.nachtNiedrigProzent, r.nachtNiedrig, `1a ${datum} ${r.eg} nLow`);
          }
          erwarteCt(r.stundenentgelt, t.nachtHochProzent, r.nachtHoch, `1a ${datum} ${r.eg} nHigh`);
          const bdBasis = r.bereitschaftA2BisA4 ?? r.stundenentgelt;
          erwarteCt(bdBasis, t.bereitschaftZuschlagProzent, r.bereitschaftZuschlag, `1a ${datum} ${r.eg} bd`);
        }
      }

      // TV DN Teil B IV Nr. 1b (alle 6 Zeiträume × 18 EG; E 8a startet bei Stufe 2; bekannter PDF-Druckwert A I S3 am 01.02.2025)
      const uePct = (eg) => (/^E [2-4]$/.test(eg) ? 30 : /^E (5|6|7|8|8a)$/.test(eg) ? 25 : 15);
      for (const datum of ["2025-02-01", "2026-01-15", "2026-03-01", "2026-07-01", "2027-01-01", "2027-07-01"]) {
        const t = avrDiakonieFuerRegion("tv-dn-niedersachsen", datum).daten.stundenentgelttabellen.tabelle1bUeberstunden.wert;
        expect(t.zeilen, `1b ${datum}`).toHaveLength(18);
        for (const r of t.zeilen) {
          if (r.eg === "E 8a") expect(r.stufen[0], `1b ${datum} E 8a S1`).toBeNull();
          const pct = uePct(r.eg);
          r.stufen.forEach((pair, idx) => {
            if (!pair) return;
            if (datum === "2025-02-01" && r.eg === "A I" && idx === 2) {
              expect(pair).toEqual([31.54, 5.04]);
              return;
            }
            erwarteCt(pair[0], pct, pair[1], `1b ${datum} ${r.eg} S${idx + 1}`);
          });
        }
      }

      // KTD Nord Abt. 1–4 (+3 % zum 01.03.2026, +2 % zum 01.04.2027; Toleranz ≤ 2 ct wegen Monatsentgelt-Rundung)
      for (const abt of ["abteilung1", "abteilung2", "abteilung3", "abteilung4"]) {
        const t26 = avrDiakonieFuerRegion("ktd-nord", "2026-03-01").daten.stundenentgelttabellen[abt].wert;
        const t27 = avrDiakonieFuerRegion("ktd-nord", "2027-04-01").daten.stundenentgelttabellen[abt].wert;
        expect(t26.teiler).toBe(169.58);
        expect(t27.teiler).toBe(169.58);
        for (const [eg, st26] of Object.entries(t26.zeilen)) {
          const st27 = t27.zeilen[eg];
          expect(st27, `${abt} ${eg}`).toBeDefined();
          for (let i = 0; i < st26.length; i += 1) {
            erwarteCt(st26[i], 102, st27[i], `KTD ${abt} ${eg} S${i + 1} +2%`, 2);
          }
        }
      }
      // KTD Nord Abt. 5 (Ärztinnen): +2 % ab 01.06.2026 (Teiler 173,93)
      const a25 = avrDiakonieFuerRegion("ktd-nord", "2026-05-31").daten.stundenentgelttabellen.abteilung5Aerzte.wert;
      const a26 = avrDiakonieFuerRegion("ktd-nord", "2026-06-01").daten.stundenentgelttabellen.abteilung5Aerzte.wert;
      expect(a25.teiler).toBe(173.93);
      expect(a26.teiler).toBe(173.93);
      for (const [eg, st25] of Object.entries(a25.zeilen)) {
        for (let i = 0; i < st25.length; i += 1) {
          if (st25[i] === null) expect(a26.zeilen[eg][i]).toBeNull();
          else erwarteCt(st25[i], 102, a26.zeilen[eg][i], `KTD Abt5 ${eg} S${i + 1} +2%`, 2);
        }
      }
    });
  });
});
