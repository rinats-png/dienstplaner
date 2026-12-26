/* ==========================================================================
   FC-P2-FB313 — Einheitliche Bereitschafts-Schlüssel, fail-closed
   bk.ungeklaert-Export und Anbindung an server/lib/lohnrechnung.mjs.

   Prüft:
     1. lohnrechnung.mjs ist die eine Quelle für BEREITSCHAFT_SCHLUESSEL,
        BEREITSCHAFT_KONTO_MODI, bereitschaftKontoMinuten,
        bereitschaftBegleitfelder und bereitschaftAusFreeze (ohne erfundene
        Tarif- oder Zuschlagswerte).
     2. Offener Monat (plan.mjs istStunden), Freeze (isteinfrieren.mjs) und
        eingefrorener Monat (plan.mjs + datevHinweise) liefern konsistente
        Schlüssel — insbesondere bereitschaftUngeklaert (inkl. bk.ungeklaert
        bei fehlendem Faktor unter kontoModus „faktor“) und
        bereitschaftKontoOhneGrundlage.
     3. Alt-Schlüssel (bereitschaftOhneStufe im offenen Monat,
        bereitschaftOhneGrundlage im Bestands-Freeze) bleiben kompatibel
        lesbar und werden nicht still verschluckt.
     4. Fail-closed bei unbekanntem kontoModus, fehlendem Kontowert sowie
        nicht-endlichen oder negativen Zahlenwerten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  BEREITSCHAFT_KONTO_MODI,
  BEREITSCHAFT_SCHLUESSEL,
  bereitschaftKontoMinuten,
  bereitschaftBegleitfelder,
  bereitschaftAusFreeze,
} from "../server/lib/lohnrechnung.mjs";
import { KONTO_MODI } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { istStunden } from "../server/lib/engine/plan.mjs";
import { istEinfrieren, datevHinweise } from "../server/lib/isteinfrieren.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const STUFEN = [
  { id: "B", name: "Stufe B", art: "bereitschaft", faktor: 0.25, quelle: "Tarif X" },
  { id: "O", name: "ohne Tarifwert", art: "bereitschaft", faktor: null },
  { id: "RO", name: "Ruf ohne Tarifwert", art: "rufbereitschaft", faktor: null },
];
const GRUNDLAGE_KONTO = { art: "betriebsvereinbarung", bezeichnung: "BV Konto", fundstelle: "Nr. 3.1", gueltigVon: "2026-01-01" };
const DIENST = (extra = {}) => ({ stufe: "B", beginn: "16:00", ende: "08:00", ...extra });

function betrieb({ kontoModus = "aus", kontoGrundlage = GRUNDLAGE_KONTO, bereitschaft = {}, stufen = STUFEN } = {}) {
  const parameter = { kontoModus };
  const grundlagen = kontoModus !== "aus" && kontoGrundlage ? { kontoModus: kontoGrundlage } : undefined;
  const m = branchenbestand({
    pakete: ["klinik"],
    branchenmodule: {
      bereitschaftsdienst: {
        an: true,
        parameter,
        ...(grundlagen ? { grundlagen } : {}),
      },
    },
  }).mandanten[0];
  m.dienstarten = [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00" }];
  m.qualifikationen = [];
  m.personen = m.personen.map((p) => ({ qualifikationen: [], personalnummer: p.id, ...p, wochenstunden: 40 }));
  m.bereitschaftStufen = stufen;
  m.bereitschaft = bereitschaft;
  m.einstellungen = { ...m.einstellungen, kontobeginn: "2026-11-01" };
  return m;
}

const a1 = (m) => m.personen.find((p) => p.id === "a1");
const abgeschlossen = (m, fz) => ({
  ...m,
  monatsabschluss: { "2026-11": { abgeschlossen: true, am: "2026-12-01T10:00:00Z", wer: "l1", stand: "s1", schema: 3 } },
  istEingefroren: fz,
});

describe("FB3-13: lohnrechnung.mjs Bereitschafts-Vertrag", () => {
  it("BEREITSCHAFT_KONTO_MODI entspricht KONTO_MODI aus modul-bereitschaftsdienst.mjs", () => {
    expect(BEREITSCHAFT_KONTO_MODI).toEqual(KONTO_MODI);
    expect(BEREITSCHAFT_SCHLUESSEL).toMatchObject({
      arbeitszeit: "bereitschaftArbeitszeit",
      konto: "bereitschaftKonto",
      kontoModus: "bereitschaftKontoModus",
      ungeklaert: "bereitschaftUngeklaert",
      ohneGrundlage: "bereitschaftKontoOhneGrundlage",
    });
  });

  it("bereitschaftKontoMinuten ist fail-closed bei aus, unbekanntem Modus und ungültigen Tageswerten", () => {
    expect(bereitschaftKontoMinuten(null)).toBe(0);
    expect(bereitschaftKontoMinuten({ modus: "aus", tage: { "2026-11-07": 480 } })).toBe(0);
    expect(bereitschaftKontoMinuten({ modus: "kaputt", tage: { "2026-11-07": 480 } })).toBe(0);
    expect(bereitschaftKontoMinuten({ modus: "arbeitszeit", tage: [480] })).toBe(0);
    expect(bereitschaftKontoMinuten({
      modus: "faktor",
      tage: { "2026-11-07": 120, "2026-11-08": Number.NaN, "2026-11-09": -60, "2026-11-10": Number.POSITIVE_INFINITY, "2026-11-11": 30 },
    })).toBe(150);
  });

  it("bereitschaftBegleitfelder exportiert bk.ungeklaert und schätzt bei unbekanntem Modus nichts", () => {
    const leer = bereitschaftBegleitfelder({ minuten: 0, ungeklaert: 0 }, { modus: "aus", tage: {}, ungeklaert: 0, ohneGrundlage: 0 });
    expect(leer).toEqual({ kontoMinuten: 0, ungeklaert: 0, ohneGrundlage: 0, unklar: false, felder: {} });

    const faktorOhneWert = bereitschaftBegleitfelder(
      { minuten: 240, ungeklaert: 0 },
      { modus: "faktor", tage: {}, ungeklaert: 1, ohneGrundlage: 0 },
      { mitOhneStufe: true },
    );
    expect(faktorOhneWert.unklar).toBe(true);
    expect(faktorOhneWert.kontoMinuten).toBe(0);
    expect(faktorOhneWert.felder).toEqual({
      bereitschaftArbeitszeit: 4,
      bereitschaftKonto: 0,
      bereitschaftKontoModus: "faktor",
      bereitschaftUngeklaert: 1,
    });

    const kaputterModus = bereitschaftBegleitfelder(
      { minuten: 240, ungeklaert: 0 },
      { modus: "unbekannt", tage: { "2026-11-07": 240 }, ungeklaert: 2, ohneGrundlage: 1 },
    );
    expect(kaputterModus.kontoMinuten).toBe(0);
    expect(kaputterModus.unklar).toBe(true);
    expect(kaputterModus.felder).toEqual({
      bereitschaftArbeitszeit: 4,
      bereitschaftUngeklaert: 2,
      bereitschaftKontoOhneGrundlage: 1,
    });
  });

  it("bereitschaftAusFreeze liest Alt-Schlüssel fail-closed und lehnt unbekannten kontoModus ab", () => {
    const altGrundlage = bereitschaftAusFreeze({
      bereitschaftArbeitszeit: 16,
      bereitschaftKonto: 0,
      bereitschaftKontoModus: "arbeitszeit",
      bereitschaftOhneGrundlage: 2,
    });
    expect(altGrundlage.unklar).toBe(true);
    expect(altGrundlage.ohneGrundlage).toBe(2);
    expect(altGrundlage.felder).toEqual({
      bereitschaftArbeitszeit: 16,
      bereitschaftKonto: 0,
      bereitschaftKontoModus: "arbeitszeit",
      bereitschaftKontoOhneGrundlage: 2,
    });

    const altStufe = bereitschaftAusFreeze({ bereitschaftArbeitszeit: 0, bereitschaftOhneStufe: 1 });
    expect(altStufe.unklar).toBe(true);
    expect(altStufe.ungeklaert).toBe(1);
    expect(altStufe.felder).toEqual({
      bereitschaftArbeitszeit: 0,
      bereitschaftUngeklaert: 1,
      bereitschaftOhneStufe: 1,
    });

    const defekt = bereitschaftAusFreeze({
      bereitschaftArbeitszeit: 8,
      bereitschaftKonto: 8,
      bereitschaftKontoModus: "kaputt",
      bereitschaftUngeklaert: 1,
    });
    expect(defekt.kontoModus).toBeNull();
    expect(defekt.konto).toBeNull();
    expect(defekt.unklar).toBe(true);
    expect(defekt.felder).toEqual({ bereitschaftArbeitszeit: 8, bereitschaftUngeklaert: 1 });

    const fehlendesKonto = bereitschaftAusFreeze({
      bereitschaftKontoModus: "faktor",
      bereitschaftKonto: Number.NaN,
    });
    expect(fehlendesKonto.konto).toBeNull();
    expect(fehlendesKonto.unklar).toBe(true);
    expect(fehlendesKonto.felder).toEqual({ bereitschaftKontoModus: "faktor" });
  });
});

describe("FB3-13: Parität zwischen offenem Monat, Freeze, eingefrorenem Monat und datevHinweise", () => {
  it("kontoModus faktor mit fehlendem Tarifwert (stufe O): bk.ungeklaert wird auch offen fail-closed exportiert", () => {
    mitTagesdatum("2026-12-05", () => {
      const mBasis = betrieb({ kontoModus: "aus", bereitschaft: {} });
      const mFak = betrieb({
        kontoModus: "faktor",
        bereitschaft: { "a1|2026-11-14": { stufe: "O", beginn: "16:00", ende: "20:00" } },
      });
      const istBasis = istStunden(mBasis, a1(mBasis), "2026-11");
      const istOffen = istStunden(mFak, a1(mFak), "2026-11");
      expect(istOffen.bereitschaftArbeitszeit).toBe(4);
      expect(istOffen.bereitschaftKonto).toBe(0);
      expect(istOffen.bereitschaftKontoModus).toBe("faktor");
      expect(istOffen.bereitschaftUngeklaert).toBe(1);
      expect(istOffen.bereitschaftOhneStufe).toBeUndefined();
      expect(istOffen.gesamt).toBe(istBasis.gesamt);

      const fz = istEinfrieren(mFak, "2026-11");
      const fm = fz["a1|2026-11"];
      expect(fm.bereitschaftUngeklaert).toBe(1);
      expect(fm.bereitschaftKonto).toBe(0);
      expect(fm.bereitschaftKontoModus).toBe("faktor");

      const mAbg = abgeschlossen(mFak, fz);
      const istAbg = istStunden(mAbg, a1(mAbg), "2026-11");
      expect(istAbg.bereitschaftArbeitszeit).toBe(istOffen.bereitschaftArbeitszeit);
      expect(istAbg.bereitschaftKonto).toBe(istOffen.bereitschaftKonto);
      expect(istAbg.bereitschaftKontoModus).toBe(istOffen.bereitschaftKontoModus);
      expect(istAbg.bereitschaftUngeklaert).toBe(istOffen.bereitschaftUngeklaert);

      expect(datevHinweise(mAbg, "2026-11").bereitschaftUngeklaert)
        .toEqual([expect.objectContaining({ personId: "a1", anzahl: 1 })]);
    });
  });

  it("Rufbereitschaft ohne Tarifwert und ohne Inanspruchnahme: bk.ungeklaert trotz 0 Arbeitszeitminuten", () => {
    mitTagesdatum("2026-12-05", () => {
      const m = betrieb({
        kontoModus: "faktor",
        bereitschaft: { "a1|2026-11-14": { stufe: "RO", beginn: "16:00", ende: "20:00" } },
      });
      const istOffen = istStunden(m, a1(m), "2026-11");
      expect(istOffen.bereitschaftKonto).toBe(0);
      expect(istOffen.bereitschaftKontoModus).toBe("faktor");
      expect(istOffen.bereitschaftUngeklaert).toBe(1);
      expect(istOffen.bereitschaftArbeitszeit).toBeUndefined();

      const fz = istEinfrieren(m, "2026-11");
      const mAbg = abgeschlossen(m, fz);
      expect(fz["a1|2026-11"].bereitschaftUngeklaert).toBe(1);
      expect(istStunden(mAbg, a1(mAbg), "2026-11").bereitschaftUngeklaert).toBe(1);
      expect(datevHinweise(mAbg, "2026-11").bereitschaftUngeklaert)
        .toEqual([expect.objectContaining({ personId: "a1", anzahl: 1 })]);
    });
  });

  it("Mischfall fehlende Stufe (X) + fehlender Faktor (O) unter kontoModus faktor", () => {
    mitTagesdatum("2026-12-05", () => {
      const m = betrieb({
        kontoModus: "faktor",
        bereitschaft: {
          "a1|2026-11-07": DIENST({ stufe: "X" }),
          "a1|2026-11-14": { stufe: "O", beginn: "16:00", ende: "20:00" },
        },
      });
      const istOffen = istStunden(m, a1(m), "2026-11");
      expect(istOffen.bereitschaftUngeklaert).toBe(2);
      expect(istOffen.bereitschaftOhneStufe).toBe(1);

      const fz = istEinfrieren(m, "2026-11");
      const mAbg = abgeschlossen(m, fz);
      const istAbg = istStunden(mAbg, a1(mAbg), "2026-11");
      expect(fz["a1|2026-11"].bereitschaftUngeklaert).toBe(2);
      expect(fz["a1|2026-11"].bereitschaftOhneStufe).toBe(1);
      expect(istAbg.bereitschaftUngeklaert).toBe(2);
      expect(istAbg.bereitschaftOhneStufe).toBe(1);
      expect(datevHinweise(mAbg, "2026-11").bereitschaftUngeklaert)
        .toEqual([expect.objectContaining({ personId: "a1", anzahl: 2 })]);
    });
  });

  it("ohne E-3-Grundlage: Freeze schreibt einheitliches bereitschaftKontoOhneGrundlage + Alt-Schlüssel; Alt-Freeze bleibt lesbar", () => {
    mitTagesdatum("2026-12-05", () => {
      const mOhne = betrieb({
        kontoModus: "arbeitszeit",
        kontoGrundlage: null,
        bereitschaft: { "a1|2026-11-07": DIENST() },
      });
      const istOffen = istStunden(mOhne, a1(mOhne), "2026-11");
      expect(istOffen.bereitschaftKontoOhneGrundlage).toBe(2);

      const fz = istEinfrieren(mOhne, "2026-11");
      expect(fz["a1|2026-11"].bereitschaftKontoOhneGrundlage).toBe(2);
      expect(fz["a1|2026-11"].bereitschaftOhneGrundlage).toBe(2);

      // Simulierter Bestands-Freeze, der nur den Alt-Schlüssel trägt
      const altFz = { ...fz, "a1|2026-11": { ...fz["a1|2026-11"] } };
      delete altFz["a1|2026-11"].bereitschaftKontoOhneGrundlage;
      const mAlt = abgeschlossen(mOhne, altFz);
      expect(istStunden(mAlt, a1(mAlt), "2026-11").bereitschaftKontoOhneGrundlage).toBe(2);
      expect(datevHinweise(mAlt, "2026-11").bereitschaftKontoOhneGrundlage)
        .toEqual([expect.objectContaining({ personId: "a1", anzahl: 2 })]);

      // Korrupte Freeze-Einstellung: unbekannter kontoModus wird fail-closed nicht als Konto ausgegeben
      const defektFz = {
        ...fz,
        "a1|2026-11": { ...fz["a1|2026-11"], bereitschaftKonto: 16, bereitschaftKontoModus: "kaputt" },
      };
      const mDefekt = abgeschlossen(mOhne, defektFz);
      const istDefekt = istStunden(mDefekt, a1(mDefekt), "2026-11");
      expect(istDefekt.bereitschaftKonto).toBeUndefined();
      expect(istDefekt.bereitschaftKontoModus).toBeUndefined();
      expect(istDefekt.bereitschaftKontoOhneGrundlage).toBe(2);
    });
  });

  it("kontoModus aus mit fehlender Stufe (X): bereitschaftUngeklaert und bereitschaftOhneStufe konsistent", () => {
    mitTagesdatum("2026-12-05", () => {
      const m = betrieb({
        kontoModus: "aus",
        bereitschaft: { "a1|2026-11-07": DIENST({ stufe: "X" }) },
      });
      const istOffen = istStunden(m, a1(m), "2026-11");
      expect(istOffen.bereitschaftUngeklaert).toBe(1);
      expect(istOffen.bereitschaftOhneStufe).toBe(1);
      expect(istOffen.bereitschaftKonto).toBeUndefined();

      const fz = istEinfrieren(m, "2026-11");
      const mAbg = abgeschlossen(m, fz);
      const istAbg = istStunden(mAbg, a1(mAbg), "2026-11");
      expect(fz["a1|2026-11"].bereitschaftUngeklaert).toBe(1);
      expect(fz["a1|2026-11"].bereitschaftOhneStufe).toBe(1);
      expect(istAbg.bereitschaftUngeklaert).toBe(1);
      expect(istAbg.bereitschaftOhneStufe).toBe(1);
      expect(datevHinweise(mAbg, "2026-11").bereitschaftUngeklaert)
        .toEqual([expect.objectContaining({ personId: "a1", anzahl: 1 })]);
    });
  });
});
