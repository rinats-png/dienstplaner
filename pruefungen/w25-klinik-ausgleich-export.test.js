/* ==========================================================================
   W25-KLINIK — Konfigurierbarer Ausgleichszeitraum (ausgleichsWochen) für
   BEREIT-HOECHST-01 sowie Bereitschaftsdienst-Konsistenz in Monatsabschluss
   und Lohn-/Stundenexport (R1/R2).

   Schutzgrenzen:
     - Keine gesetzliche Wochenzahl erfunden (kein gesetzMax).
     - Vorgabe ausgleichsWochen = 1 (byte-gleich zu bisherigem Einzelwochenverhalten).
     - Abweichung > 1 braucht gültige E-3-Grundlage; ohne sie Rückfall auf Einzelwoche + E-3-Hinweis.
     - Wirkung höchstens Hinweis (info), nie Sperre (danger).
     - DATEV-Format (8 Spalten, BOM, CRLF) und bestehende Byte-Pins bleiben unverändert.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  BRANCHENMODULE, pruefeModulEinstellung, modulParameter,
  betrieblicheGrenzeStand, grenzeNichtWirksamText,
} from "../server/lib/branchenmodule.mjs";
import {
  bereitschaftWochenBefunde, bereitschaftMonatsMinuten,
  bereitschaftKontoTage, bereitschaftRuheBefunde,
} from "../server/lib/modul-bereitschaftsdienst.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { istStunden, istZeitraum, sollStunden, stundenkonto, kontoPrognose } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { istEinfrieren, datevAusFreeze } from "../server/lib/isteinfrieren.mjs";
import { datevZeilenAbdruck, lohnexportVergleich } from "../server/lib/monatsabschluss.mjs";
import { datevSaetze, datevCSV } from "../src/lib/fachlogik.js";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const STUFEN = [
  { id: "B", name: "Stufe B", art: "bereitschaft", faktor: 0.25, quelle: "Tarif X" },
  { id: "R", name: "Ruf", art: "rufbereitschaft", faktor: 0.125, quelle: "Tarif X" },
  { id: "O", name: "ohne Tarifwert", art: "bereitschaft", faktor: null },
];
const DIENST = (extra = {}) => ({ stufe: "B", beginn: "16:00", ende: "08:00", ...extra }); // 16 h
const DIENST_24 = (extra = {}) => ({ stufe: "B", beginn: "00:00", ende: "23:59", ...extra });
const DIENST_8 = (extra = {}) => ({ stufe: "B", beginn: "16:00", ende: "00:00", ...extra }); // 8 h
const GRUNDLAGE_HOECHST = { art: "tarifvertrag", bezeichnung: "TV Klinik", fundstelle: "§ 7 Abs. 1", gueltigVon: "2026-01-01" };
const GRUNDLAGE_AUSGLEICH = { art: "betriebsvereinbarung", bezeichnung: "BV Ausgleich", fundstelle: "Nr. 4.2", gueltigVon: "2026-01-01" };
const GRUNDLAGE_KONTO = { art: "betriebsvereinbarung", bezeichnung: "BV Konto", fundstelle: "Nr. 3.1", gueltigVon: "2026-01-01" };

/** Betrieb: a1 arbeitet laut Zyklus Montag bis Freitag Früh (8 h, 40 h je Woche). */
function betrieb({
  an = true,
  grenze = 0,
  grenzeGrundlage = GRUNDLAGE_HOECHST,
  ausgleichsWochen = undefined,
  ausgleichGrundlage = GRUNDLAGE_AUSGLEICH,
  kontoModus = "aus",
  kontoGrundlage = GRUNDLAGE_KONTO,
  bereitschaft = {},
  stufen = STUFEN,
  personenMod = null,
  lohnarten = null,
} = {}) {
  const parameter = {
    ...(grenze ? { hoechstArbeitszeitStunden: grenze } : {}),
    ...(ausgleichsWochen !== undefined ? { ausgleichsWochen } : {}),
    kontoModus,
  };
  const grundlagen = {
    ...(grenze && grenzeGrundlage ? { hoechstArbeitszeitStunden: grenzeGrundlage } : {}),
    ...(ausgleichsWochen !== undefined && ausgleichsWochen !== 1 && ausgleichGrundlage ? { ausgleichsWochen: ausgleichGrundlage } : {}),
    ...(kontoModus !== "aus" && kontoGrundlage ? { kontoModus: kontoGrundlage } : {}),
  };
  const modul = an ? {
    bereitschaftsdienst: {
      an: true,
      parameter,
      ...(Object.keys(grundlagen).length ? { grundlagen } : {}),
    },
  } : {};
  const m = branchenbestand({ pakete: ["klinik"], branchenmodule: modul }).mandanten[0];
  m.dienstarten = [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00" }];
  m.qualifikationen = [];
  m.personen = m.personen.map((p) => {
    const basis = { qualifikationen: [], personalnummer: p.id, ...p };
    return personenMod ? personenMod(basis) : basis;
  });
  m.bereitschaftStufen = stufen;
  m.bereitschaft = bereitschaft;
  m.einstellungen = { ...m.einstellungen, kontobeginn: "2026-11-01" };
  if (lohnarten) m.lohnarten = lohnarten;
  return m;
}

const a1 = (m) => m.personen.find((p) => p.id === "a1");
const befunde = (m, von, bis) => pruefen(m, von, bis).filter((x) => x.art === "bereitschaft");

describe("Aufgabe 1 — Schema und E-3-Validierung von ausgleichsWochen", () => {
  it("Registry definiert ausgleichsWochen ohne gesetzliche Wochenzahl (Vorgabe 1, 1..26 ganzzahlig, E-3-Grundlage)", () => {
    const mod = BRANCHENMODULE.find((x) => x.id === "bereitschaftsdienst");
    const s = mod.parameter.ausgleichsWochen;
    expect(s).toMatchObject({
      typ: "zahl",
      standard: 1,
      min: 1,
      max: 26,
      ganzzahl: true,
      vorlaeufig: true,
      grundlage: { bezeichnung: "Ausgleichszeitraum der wöchentlichen Höchstarbeitszeit", einheit: "Wochen" },
    });
    expect(s.grundlage).not.toHaveProperty("gesetzMax");
    expect(modulParameter(betrieb(), "bereitschaftsdienst").ausgleichsWochen).toBe(1);
  });

  it("pruefeModulEinstellung prüft Typ, Bereich, Ganzzahligkeit und E-3-Grundlagenpflicht", () => {
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { ausgleichsWochen: 1 } })).toBeNull();
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { ausgleichsWochen: 4 } })).toMatch(/Grundlage/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { ausgleichsWochen: 26 }, grundlagen: { ausgleichsWochen: GRUNDLAGE_AUSGLEICH } })).toBeNull();
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { ausgleichsWochen: 0 }, grundlagen: { ausgleichsWochen: GRUNDLAGE_AUSGLEICH } })).toMatch(/mindestens 1/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { ausgleichsWochen: 27 }, grundlagen: { ausgleichsWochen: GRUNDLAGE_AUSGLEICH } })).toMatch(/höchstens 26/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { ausgleichsWochen: 2.5 }, grundlagen: { ausgleichsWochen: GRUNDLAGE_AUSGLEICH } })).toMatch(/ganze Zahl/);
  });

  it("grenzeNichtWirksamText nennt „Wochen“ statt „h“ für ausgleichsWochen", () => {
    const mOhne = betrieb({ grenze: 48, ausgleichsWochen: 4, ausgleichGrundlage: null });
    const stand = betrieblicheGrenzeStand(mOhne, "bereitschaftsdienst", "ausgleichsWochen", "2026-11-02");
    expect(stand.zustand).toBe("ohneGrundlage");
    const txt = grenzeNichtWirksamText(stand, "2026-11-02");
    expect(txt).toContain("4 Wochen");
    expect(txt).not.toContain("4 h"); // kollision-ok: Einheitenangabe (Wochen statt Stunden), keine Zufalls-ID
  });
});

describe("Aufgabe 1 — bereitschaftWochenBefunde mit rollierendem Ausgleichszeitraum", () => {
  it("Vorgabe ausgleichsWochen = 1 ist identisch zum bisherigen Einzelwochen-Verhalten", () => {
    const daten = { "a1|2026-11-07": DIENST() }; // 40 h Dienst + 16 h Bereitschaft = 56 h
    const ohneParam = bereitschaftWochenBefunde(betrieb({ grenze: 48, bereitschaft: daten }), { personId: "a1", von: "2026-11-02", bis: "2026-11-08", regulaerMinuten: () => 2400 });
    const mitEins = bereitschaftWochenBefunde(betrieb({ grenze: 48, ausgleichsWochen: 1, bereitschaft: daten }), { personId: "a1", von: "2026-11-02", bis: "2026-11-08", regulaerMinuten: () => 2400 });
    expect(mitEins).toEqual(ohneParam);
    expect(mitEins).toHaveLength(1);
    expect(mitEins[0]).not.toHaveProperty("ausgleichsWochen");
    expect(mitEins[0].befund.text).not.toContain("Durchschnitt");
  });

  it("hoechstArbeitszeitStunden = 0: keine Prüfung auch bei gesetztem ausgleichsWochen", () => {
    const m = betrieb({ grenze: 0, ausgleichsWochen: 4, bereitschaft: { "a1|2026-11-07": DIENST() } });
    expect(befunde(m, "2026-11-02", "2026-11-08")).toEqual([]);
  });

  it("ausgleichsWochen > 1 ohne gültige E-3-Grundlage: Einzelwoche wird geprüft + E-3-Hinweis", () => {
    const mOhne = betrieb({ grenze: 48, ausgleichsWochen: 4, ausgleichGrundlage: null, bereitschaft: { "a1|2026-11-07": DIENST() } });
    const b = befunde(mOhne, "2026-11-02", "2026-11-08");
    expect(b).toHaveLength(2);
    expect(b.every((x) => x.schwere === "info")).toBe(true);
    const offen = b.find((x) => /Ausgleichszeitraum nicht angewendet/.test(x.titel));
    const einzel = b.find((x) => /Höchstarbeitszeit überschritten/.test(x.titel));
    expect(offen).toBeTruthy();
    expect(offen.text).toMatch(/4 Wochen/);
    expect(offen.text).toMatch(/Einzelwoche wird geprüft/);
    expect(einzel).toBeTruthy();
    expect(einzel.text).toMatch(/56 Stunden/);
    expect(offen.id).not.toBe(einzel.id);
  });

  it("ausgleichsWochen > 1 außerhalb der Gültigkeit der Grundlage: Rückfall auf Einzelwoche + Hinweis", () => {
    const mSpaeter = betrieb({
      grenze: 48,
      ausgleichsWochen: 4,
      ausgleichGrundlage: { ...GRUNDLAGE_AUSGLEICH, gueltigVon: "2026-12-01" },
      bereitschaft: { "a1|2026-11-07": DIENST() },
    });
    const b = befunde(mSpaeter, "2026-11-02", "2026-11-08");
    expect(b).toHaveLength(2);
    expect(b.some((x) => /Ausgleichszeitraum nicht angewendet/.test(x.titel) && /gilt am 02\.11\.2026 nicht/.test(x.text))).toBe(true);
    expect(b.some((x) => /Höchstarbeitszeit überschritten/.test(x.titel))).toBe(true);
  });

  it("Spitzenwoche wird im 4-Wochen-Ausgleich geglättet: 56 + 40 + 40 + 40 = 44 h/Woche → kein Befund", () => {
    const m = betrieb({ grenze: 48, ausgleichsWochen: 4, bereitschaft: { "a1|2026-11-07": DIENST() } });
    expect(befunde(m, "2026-11-02", "2026-11-08")).toEqual([]);
  });

  it("rollierender Durchschnitt über Vorlaufwochen vor `von`: 64 + 64 + 40 + 48 = 54 h/Woche → Hinweis, nie Sperre", () => {
    // 2026-10-12 (Mo): 40 + 24 h; 2026-10-19 (Mo): 40 + 24 h; 2026-10-26 (Mo): 40 + 0 h; 2026-11-02 (Mo): 40 + 8 h
    const daten = {
      "a1|2026-10-17": DIENST_24(), // Sa 00:00–23:59 (1439 min ≈ 24 h)
      "a1|2026-10-16": { stufe: "B", beginn: "23:59", ende: "00:00" }, // +1 min = exakt 24 h in Woche 12.10.
      "a1|2026-10-24": DIENST_24(),
      "a1|2026-10-23": { stufe: "B", beginn: "23:59", ende: "00:00" }, // exakt 24 h in Woche 19.10.
      "a1|2026-11-07": DIENST_8(), // exakt 8 h in Woche 02.11.
    };
    const m = betrieb({ grenze: 48, ausgleichsWochen: 4, bereitschaft: daten });
    // Einzelwoche am 02.11. wäre exakt 48 h (kein Verstoß); im 4-Wochen-Durchschnitt 54 h > 48 h!
    const b = befunde(m, "2026-11-02", "2026-11-08");
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ schwere: "info", personId: "a1", ebene: "betrieb", datum: "2026-11-02" });
    expect(b[0].text).toContain("4-Wochen-Durchschnitt ab 2026-10-12");
    expect(b[0].text).toMatch(/54 Stunden je Woche/);
    expect(b[0].text).toContain("TV Klinik");
    expect(b[0].text).toContain("BV Ausgleich");
    expect(b[0].quelle).toContain("BV Ausgleich");
    expect(pruefen(m, "2026-11-02", "2026-11-08").filter((x) => x.art === "bereitschaft" && x.schwere === "danger")).toEqual([]);
  });

  it("exakte Durchschnitts-Grenze (48,0 h/Woche → kein Befund; 1 Minute darüber → Hinweis)", () => {
    const exakt = {
      "a1|2026-10-17": DIENST(), // 16 h (Woche 12.10.)
      "a1|2026-11-07": DIENST(), // 16 h (Woche 02.11.) => (40*4 + 32)/4 = 48.0 h
    };
    const mOk = betrieb({ grenze: 48, ausgleichsWochen: 4, bereitschaft: exakt });
    expect(befunde(mOk, "2026-11-02", "2026-11-08")).toEqual([]);

    const drueber = { ...exakt, "a1|2026-11-06": { stufe: "B", beginn: "20:00", ende: "20:01" } }; // +1 min
    const mUeber = betrieb({ grenze: 48, ausgleichsWochen: 4, bereitschaft: drueber });
    const w = bereitschaftWochenBefunde(mUeber, { personId: "a1", von: "2026-11-02", bis: "2026-11-08", regulaerMinuten: () => 2400 });
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ zustand: "verletzt", ausgleichsWochen: 4, grenze: 48 });
  });

  it("über Jahres- und Mitternachtsgrenze (So 16:00 → Mo 08:00 am 27.12./28.12.2026)", () => {
    // 2026-12-27 (So) 16:00 → 2026-12-28 (Mo) 08:00: 8 h in Woche 2026-12-21, 8 h in Woche 2026-12-28
    // 2027-01-02 (Sa) 16:00 → 2027-01-03 (So) 08:00: 16 h in Woche 2026-12-28 (insg. 24 h in Woche 28.12.)
    const daten = {
      "a1|2026-12-27": DIENST(),
      "a1|2027-01-02": DIENST(),
    };
    const m2 = betrieb({ grenze: 48, ausgleichsWochen: 2, bereitschaft: daten });
    // Woche 2026-12-28 mit 2-Wochen-Fenster ab 2026-12-21: (40+8 + 40+24) / 2 = 112 / 2 = 56 h > 48 h
    const b = befunde(m2, "2026-12-28", "2027-01-03");
    expect(b).toHaveLength(1);
    expect(b[0].text).toContain("2-Wochen-Durchschnitt ab 2026-12-21");
    expect(b[0].text).toMatch(/56 Stunden je Woche/);
  });

  it("numerische personId wird in allen Bereitschafts-Hilfsfunktionen konsistent behandelt", () => {
    const m = betrieb({ grenze: 10, kontoModus: "arbeitszeit", bereitschaft: { "42|2026-11-07": DIENST({ inanspruchnahmen: [{ von: "02:00", bis: "03:00" }] }) } });
    expect(bereitschaftMonatsMinuten(m, /** @type {any} */ (42), "2026-11").minuten).toBe(960);
    expect(bereitschaftKontoTage(m, /** @type {any} */ (42), "2026-11-01", "2026-11-30").tage).toEqual({ "2026-11-07": 480, "2026-11-08": 480 });
    expect(bereitschaftKontoTage(m, "42", "2026-11-01", "2026-11-30", { modus: "kaputt" }).modus).toBe("aus");
    expect(bereitschaftWochenBefunde(m, { personId: /** @type {any} */ (42), von: "2026-11-02", bis: "2026-11-08" })).toHaveLength(1);
    m.einstellungen.branchenmodule.bereitschaftsdienst.parameter.ruhezeitNachEinsatzStunden = 11;
    expect(bereitschaftRuheBefunde(m, { personId: /** @type {any} */ (42), von: "2026-11-07", bis: "2026-11-09", dienstStart: (t) => (t === "2026-11-08" ? "06:00" : null) })).toHaveLength(1);
  });
});

describe("Aufgabe 2 — Bereitschaftsdienst-Konsistenz in Monatsabschluss & Export (R1/R2)", () => {
  it("kontoModus aus: bereitschaftArbeitszeit neben dem Ist, DATEV/Konto/Freeze unverändert", () => {
    mitTagesdatum("2026-12-05", () => {
      const mLeer = betrieb({ kontoModus: "aus", bereitschaft: {} });
      const mMit = betrieb({ kontoModus: "aus", bereitschaft: { "a1|2026-11-07": DIENST() } });
      const istLeer = istStunden(mLeer, a1(mLeer), "2026-11");
      const istMit = istStunden(mMit, a1(mMit), "2026-11");
      expect(istMit.bereitschaftArbeitszeit).toBe(16);
      expect(istMit).not.toHaveProperty("bereitschaftKonto");
      expect(istMit.gesamt).toBe(istLeer.gesamt);
      expect(istMit.geleistet).toBe(istLeer.geleistet);
      expect(stundenkonto(mMit, a1(mMit), "2026-11")).toBe(stundenkonto(mLeer, a1(mLeer), "2026-11"));
      expect(datevSaetze(mMit, "2026-11")).toEqual(datevSaetze(mLeer, "2026-11"));
      expect(datevCSV(mMit, "2026-11")).toBe(datevCSV(mLeer, "2026-11"));
    });
  });

  it("kontoModus arbeitszeit und faktor: konsistent durch Ist, Konto, Freeze, datevAusFreeze, datevSaetze und datevCSV", () => {
    mitTagesdatum("2026-12-05", () => {
      const mBasis = betrieb({ kontoModus: "aus", bereitschaft: {}, personenMod: (p) => ({ ...p, wochenstunden: 40 }) });
      const baseIst = istStunden(mBasis, a1(mBasis), "2026-11");
      const baseSoll = sollStunden(mBasis, a1(mBasis), "2026-11");
      const baseKto = stundenkonto(mBasis, a1(mBasis), "2026-11");

      // Faktor: 14 h * 0,25 + 2 h * 1 = 5,5 h; Arbeitszeit daneben bleibt voll 16 h (R2 c)
      const daten = { "a1|2026-11-07": DIENST({ inanspruchnahmen: [{ von: "02:00", bis: "04:00" }] }) };
      const mFak = betrieb({
        kontoModus: "faktor",
        bereitschaft: daten,
        personenMod: (p) => ({ ...p, wochenstunden: 40 }),
        lohnarten: { mehrarbeit: { nr: "1200", text: "Mehrarbeit", form: "zuwachs" } },
      });
      const istFak = istStunden(mFak, a1(mFak), "2026-11");
      expect(istFak.bereitschaftArbeitszeit).toBe(16);
      expect(istFak.bereitschaftKonto).toBe(5.5);
      expect(istFak.bereitschaftKontoModus).toBe("faktor");
      expect(istFak.gesamt).toBe(Math.round((baseIst.gesamt + 5.5) * 100) / 100);
      expect(sollStunden(mFak, a1(mFak), "2026-11")).toBe(baseSoll);
      expect(istZeitraum(mFak, a1(mFak), "2026-11-07", "2026-11-08"))
        .toBe(Math.round((istZeitraum(mBasis, a1(mBasis), "2026-11-07", "2026-11-08") + 5.5) * 100) / 100);
      expect(stundenkonto(mFak, a1(mFak), "2026-11")).toBe(Math.round((baseKto + 5.5) * 10) / 10);
      expect(kontoPrognose(mFak, a1(mFak), "2026-11")).toBe(Math.round((baseKto + 5.5) * 10) / 10);

      // Einfrieren (Schema 3) und DATEV-Export aus Freeze
      const fz = istEinfrieren(mFak, "2026-11");
      expect(fz["a1|2026-11"].ig).toBe(Math.round((baseIst.gesamt + 5.5) * 100) / 100);
      expect(fz["a1|2026-11"].k).toBe(Math.round((baseKto + 5.5) * 10) / 10);
      const erwartetZuwachs = Math.round((fz["a1|2026-11"].ig - fz["a1|2026-11"].s) * 100) / 100;
      expect(fz["a1|2026-11"].kz).toBe(erwartetZuwachs);

      // Mehrarbeit im offenen Monat (datevSaetze) stimmt mit abgeschlossener Ausgabe überein
      const mAbg = {
        ...mFak,
        monatsabschluss: { "2026-11": { abgeschlossen: true, am: "2026-12-01T10:00:00Z", wer: "l1", stand: "s1", schema: 3 } },
        istEingefroren: fz,
      };
      const zeilenFreeze = datevAusFreeze(mAbg, "2026-11");
      expect(datevSaetze(mAbg, "2026-11")).toEqual(zeilenFreeze);
      const maZeile = zeilenFreeze.find((z) => z.personalnummer === "a1" && z.lohnart === "1200");
      if (erwartetZuwachs > 0) expect(maZeile?.stunden).toBe(erwartetZuwachs);

      // Nach Abschluss kontoModus ändern: Freeze und Export bleiben unverändert
      const abdruckVor = datevZeilenAbdruck(zeilenFreeze);
      const mAbgGeaendert = {
        ...mAbg,
        monatsabschluss: {
          "2026-11": { ...mAbg.monatsabschluss["2026-11"], lohnexport: { am: "2026-12-02T10:00:00Z", zeilen: abdruckVor, n: zeilenFreeze.length } },
        },
        einstellungen: { ...mAbg.einstellungen, branchenmodule: { bereitschaftsdienst: { an: true, parameter: { kontoModus: "aus" } } } },
      };
      expect(datevZeilenAbdruck(datevAusFreeze(mAbgGeaendert, "2026-11"))).toBe(abdruckVor);
      expect(lohnexportVergleich(mAbgGeaendert, "2026-11").status).toBe("gleich");

      // DATEV-CSV-Format (BOM, CRLF, exakt 8 Spalten unverändert)
      const csv = datevCSV(mAbg, "2026-11");
      expect(csv.startsWith("\uFEFF")).toBe(true);
      expect(csv).toContain("\r\n");
      const kopf = csv.slice(1).split("\r\n")[0];
      expect(kopf).toBe("Personalnummer;Nachname;Vorname;Lohnart;Bezeichnung;Stunden;Monat;Jahr");
    });
  });

  it("kontoModus ohne E-3-Grundlage wirkt nicht in Ist, Freeze oder DATEV (fail-closed)", () => {
    mitTagesdatum("2026-12-05", () => {
      const mOhne = betrieb({ kontoModus: "arbeitszeit", kontoGrundlage: null, bereitschaft: { "a1|2026-11-07": DIENST() } });
      const mAus = betrieb({ kontoModus: "aus", bereitschaft: { "a1|2026-11-07": DIENST() } });
      const istOhne = istStunden(mOhne, a1(mOhne), "2026-11");
      const istAus = istStunden(mAus, a1(mAus), "2026-11");
      expect(istOhne.bereitschaftArbeitszeit).toBe(16);
      expect(istOhne.bereitschaftKonto).toBe(0);
      expect(istOhne.bereitschaftKontoOhneGrundlage).toBeGreaterThan(0);
      expect(istOhne.gesamt).toBe(istAus.gesamt);
      expect(istEinfrieren(mOhne, "2026-11")["a1|2026-11"].ig).toBe(istEinfrieren(mAus, "2026-11")["a1|2026-11"].ig);
    });
  });

  it("Jahresgrenze: 31.12. 16:00 → 01.01. 08:00 teilt sich 8 h / 8 h in beide Monate", () => {
    const m = betrieb({ kontoModus: "arbeitszeit", bereitschaft: { "a1|2026-12-31": DIENST() } });
    expect(bereitschaftMonatsMinuten(m, "a1", "2026-12").minuten).toBe(480);
    expect(bereitschaftMonatsMinuten(m, "a1", "2027-01").minuten).toBe(480);
    expect(bereitschaftKontoTage(m, "a1", "2026-12-01", "2026-12-31").tage).toEqual({ "2026-12-31": 480 });
    expect(bereitschaftKontoTage(m, "a1", "2027-01-01", "2027-01-31").tage).toEqual({ "2027-01-01": 480 });
  });
});
