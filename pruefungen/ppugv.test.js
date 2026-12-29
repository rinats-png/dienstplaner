/* ==========================================================================
   PFLEGEPERSONALUNTERGRENZEN

   Die Rechnung ist einfach, die Fallstricke sind es nicht: Aufrunden statt
   Abrunden, der gedeckelte Hilfskraftanteil, und vor allem der Unterschied
   zwischen „eingehalten" und „nicht bewertbar".
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { BEREICHE, bereichVon, satzAm, grenzeFuer, pruefeSchicht, monatslage }
  from "../src/ppugv.js";

const heute = "2026-09-09";

describe("Bereiche und Regelsätze", () => {
  it("kennt die pflegesensitiven Bereiche mit Paragraf", () => {
    expect(BEREICHE.length).toBeGreaterThanOrEqual(15);
    for (const b of BEREICHE) {
      expect(b.id).toBeTruthy();
      expect(b.name).toBeTruthy();
      expect(b.paragraf).toMatch(/PpUGV/);
    }
  });

  it("die Kennungen sind eindeutig", () => {
    const ids = BEREICHE.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("findet den Regelsatz zum Stichtag", () => {
    expect(satzAm(heute)).toBeTruthy();
    expect(satzAm("2020-01-01")).toBe(null);
  });

  it("Intensivmedizin: 2:1 am Tag, 3:1 in der Nacht", () => {
    expect(grenzeFuer("intensiv", "tag", heute).patientenJeKraft).toBe(2);
    expect(grenzeFuer("intensiv", "nacht", heute).patientenJeKraft).toBe(3);
  });

  it("jeder Bereich hat Werte für Tag und Nacht", () => {
    for (const b of BEREICHE) {
      for (const schicht of ["tag", "nacht"]) {
        const g = grenzeFuer(b.id, schicht, heute);
        expect(g, `${b.id}/${schicht}`).toBeTruthy();
        expect(g.patientenJeKraft).toBeGreaterThan(0);
        expect(g.hilfskraftAnteil).toBeGreaterThanOrEqual(0);
        expect(g.hilfskraftAnteil).toBeLessThan(1);
      }
    }
  });

  it("die Nacht ist nie strenger als der Tag", () => {
    for (const b of BEREICHE) {
      expect(grenzeFuer(b.id, "nacht", heute).patientenJeKraft,
        b.id).toBeGreaterThanOrEqual(grenzeFuer(b.id, "tag", heute).patientenJeKraft);
    }
  });

  it("nennt Fassung und Paragraf", () => {
    const g = grenzeFuer("intensiv", "tag", heute);
    expect(g.fassung).toMatch(/PpUGV/);
    expect(g.paragraf).toBe("§ 6 Abs. 1 Nr. 2 PpUGV");
    expect(g.hilfskraftAnteilTag).toBe(0.05);
    expect(g.hilfskraftAnteilNacht).toBe(0.05);
  });

  it("bildet alle 20 Bereiche exakt nach § 6 Abs. 1 und 2 PpUGV samt Tag-/Nacht-Hilfskraftanteil ab", () => {
    const erwartet = [
      ["intensiv", "§ 6 Abs. 1 Nr. 2 PpUGV", 2, 3, 0.05, 0.05],
      ["intensiv_paed", "§ 6 Abs. 1 Nr. 2 PpUGV", 2, 3, 0.05, 0.05],
      ["geriatrie", "§ 6 Abs. 1 Nr. 3 PpUGV", 10, 20, 0.15, 0.20],
      ["allgemeine_chirurgie", "§ 6 Abs. 1 Nr. 5 PpUGV", 10, 20, 0.10, 0.10],
      ["unfallchirurgie", "§ 6 Abs. 1 Nr. 5 PpUGV", 10, 20, 0.10, 0.10],
      ["orthopaedie", "§ 6 Abs. 1 Nr. 5 PpUGV", 10, 20, 0.10, 0.10],
      ["innere", "§ 6 Abs. 1 Nr. 6 PpUGV", 10, 22, 0.10, 0.10],
      ["kardiologie", "§ 6 Abs. 1 Nr. 6 PpUGV", 10, 22, 0.10, 0.10],
      ["herzchirurgie", "§ 6 Abs. 1 Nr. 7 PpUGV", 7, 15, 0.05, 0.00],
      ["neurologie", "§ 6 Abs. 1 Nr. 8 PpUGV", 10, 20, 0.08, 0.08],
      ["neurologie_schlaganfall", "§ 6 Abs. 1 Nr. 9 PpUGV", 3, 5, 0.00, 0.00],
      ["neurologie_fruehreha", "§ 6 Abs. 1 Nr. 10 PpUGV", 5, 12, 0.10, 0.10],
      ["paediatrie", "§ 6 Abs. 1 Nr. 12 PpUGV", 6, 10, 0.05, 0.05],
      ["paediatrie_speziell", "§ 6 Abs. 1 Nr. 13 PpUGV", 6, 14, 0.05, 0.05],
      ["neonatologie", "§ 6 Abs. 1 Nr. 14 PpUGV", 3.5, 5, 0.05, 0.05],
      ["gynaekologie", "§ 6 Abs. 1 Nr. 15 PpUGV", 7.5, 15, 0.05, 0.00],
      ["hno", "§ 6 Abs. 1 Nr. 16 PpUGV", 10, 22, 0.10, 0.05],
      ["urologie", "§ 6 Abs. 1 Nr. 16 PpUGV", 10, 22, 0.10, 0.05],
      ["rheumatologie", "§ 6 Abs. 1 Nr. 17 PpUGV", 13, 30, 0.10, 0.05],
      ["neurochirurgie", "§ 6 Abs. 1 Nr. 18 PpUGV", 9, 18, 0.10, 0.05],
    ];
    expect(BEREICHE.length).toBe(erwartet.length);
    for (const [id, paragraf, tag, nacht, hkTag, hkNacht] of erwartet) {
      const gTag = grenzeFuer(id, "tag", heute);
      const gNacht = grenzeFuer(id, "nacht", heute);
      expect(gTag.paragraf, id).toBe(paragraf);
      expect(gTag.patientenJeKraft, `${id}/tag`).toBe(tag);
      expect(gNacht.patientenJeKraft, `${id}/nacht`).toBe(nacht);
      expect(gTag.hilfskraftAnteil, `${id}/hkTag`).toBe(hkTag);
      expect(gNacht.hilfskraftAnteil, `${id}/hkNacht`).toBe(hkNacht);
      expect(gTag.hilfskraftAnteilTag, `${id}/metaTag`).toBe(hkTag);
      expect(gTag.hilfskraftAnteilNacht, `${id}/metaNacht`).toBe(hkNacht);
    }
  });

  it("respektiert die gestuften Inkrafttretensdaten 2021–2024", () => {
    expect(grenzeFuer("orthopaedie", "tag", "2021-12-31")).toBe(null);
    expect(grenzeFuer("orthopaedie", "tag", "2022-01-01").patientenJeKraft).toBe(10);
    expect(grenzeFuer("paediatrie_speziell", "nacht", "2021-12-31")).toBe(null);
    expect(grenzeFuer("paediatrie_speziell", "nacht", "2022-01-01").patientenJeKraft).toBe(14);
    expect(grenzeFuer("gynaekologie", "tag", "2022-12-31")).toBe(null);
    expect(grenzeFuer("gynaekologie", "tag", "2023-01-01").patientenJeKraft).toBe(7.5);
    expect(grenzeFuer("neurochirurgie", "tag", "2023-12-31")).toBe(null);
    expect(grenzeFuer("neurochirurgie", "tag", "2024-01-01").patientenJeKraft).toBe(9);
  });

  it("bereichVon findet und gibt sonst null", () => {
    expect(bereichVon("geriatrie").name).toBe("Geriatrie");
    expect(bereichVon("gibtesnicht")).toBe(null);
  });
});

describe("Eine Schicht prüfen", () => {
  const basis = { bereich: "intensiv", schicht: "tag", datum: heute };

  it("genug Personal ist grün", () => {
    const r = pruefeSchicht({ ...basis, patienten: 8, fachkraefte: 4, hilfskraefte: 0 });
    expect(r.urteil).toBe("gruen");
    expect(r.noetig).toBe(4);
  });

  it("zu wenig Personal ist rot und beziffert die Lücke", () => {
    const r = pruefeSchicht({ ...basis, patienten: 8, fachkraefte: 2, hilfskraefte: 0 });
    expect(r.urteil).toBe("rot");
    expect(r.noetig).toBe(4);
    expect(r.fehlend).toBe(2);
    expect(r.text).toContain("Es fehlen 2");
  });

  it("wird aufgerundet — ein halber Mensch steht nicht im Dienst", () => {
    const r = pruefeSchicht({ ...basis, patienten: 9, fachkraefte: 4, hilfskraefte: 0 });
    expect(r.noetig).toBe(5);
    expect(r.urteil).toBe("rot");
  });

  it("Hilfskräfte zählen nur bis zum gedeckelten Anteil (§ 6 Abs. 2 PpUGV)", () => {
    /* Intensiv ab 01.02.2021: höchstens 5 Prozent je Schicht. Bei zehn Köpfen ist das 0. */
    const r = pruefeSchicht({ ...basis, patienten: 20, fachkraefte: 5, hilfskraefte: 5 });
    expect(r.hilfskraefteAnrechenbar).toBe(0);
    expect(r.angerechnet).toBe(5);
    expect(r.urteil).toBe("rot");
    expect(r.text).toContain("konnten nicht angerechnet werden");
    expect(r.text).toContain("höchstens 5 Prozent");

    /* Stroke Unit (§ 6 Abs. 2 Nr. 9): 0 % Hilfskräfte in Tag- und Nachtschicht. */
    const su = pruefeSchicht({ bereich: "neurologie_schlaganfall", schicht: "tag", datum: heute,
      patienten: 6, fachkraefte: 1, hilfskraefte: 1 });
    expect(su.hilfskraefteAnrechenbar).toBe(0);
    expect(su.hilfskraefteNichtAngerechnet).toBe(1);
    expect(su.urteil).toBe("rot");

    /* Herzchirurgie (§ 6 Abs. 2 Nr. 7): 5 % am Tag, 0 % in der Nacht. */
    const hcTag = pruefeSchicht({ bereich: "herzchirurgie", schicht: "tag", datum: heute,
      patienten: 140, fachkraefte: 19, hilfskraefte: 1 });
    expect(hcTag.hilfskraefteAnrechenbar).toBe(1);
    expect(hcTag.urteil).toBe("gruen");
    const hcNacht = pruefeSchicht({ bereich: "herzchirurgie", schicht: "nacht", datum: heute,
      patienten: 300, fachkraefte: 19, hilfskraefte: 1 });
    expect(hcNacht.hilfskraefteAnrechenbar).toBe(0);
    expect(hcNacht.urteil).toBe("rot");
  });

  it("in der Geriatrie gilt 15 % am Tag und 20 % in der Nacht", () => {
    /* Tag: 15 Prozent von 20 Köpfen sind drei. */
    const tag = pruefeSchicht({ bereich: "geriatrie", schicht: "tag", datum: heute,
      patienten: 100, fachkraefte: 10, hilfskraefte: 10 });
    expect(tag.hilfskraefteAnrechenbar).toBe(3);
    expect(tag.angerechnet).toBe(13);
    expect(tag.noetig).toBe(10);
    expect(tag.urteil).toBe("gruen");
    /* Nacht: 20 Prozent von 20 Köpfen sind vier. */
    const nacht = pruefeSchicht({ bereich: "geriatrie", schicht: "nacht", datum: heute,
      patienten: 200, fachkraefte: 16, hilfskraefte: 4 });
    expect(nacht.hilfskraefteAnrechenbar).toBe(4);
    expect(nacht.urteil).toBe("gruen");
  });

  it("nachts gilt der andere Schlüssel", () => {
    const tag = pruefeSchicht({ ...basis, patienten: 9, fachkraefte: 3, hilfskraefte: 0 });
    const nacht = pruefeSchicht({ ...basis, schicht: "nacht", patienten: 9, fachkraefte: 3, hilfskraefte: 0 });
    expect(tag.urteil).toBe("rot");
    expect(nacht.urteil).toBe("gruen");
  });

  it("ohne Patientenzahl ist nichts bewertbar — nicht grün", () => {
    for (const wert of [null, undefined, "", NaN]) {
      const r = pruefeSchicht({ ...basis, patienten: wert, fachkraefte: 4 });
      expect(r.urteil, String(wert)).toBe("grau");
      expect(r.grund).toBe("keinePatientenzahl");
      expect(r.text).toContain("nicht dasselbe wie eingehalten");
    }
  });

  it("ohne hinterlegten Bereich ist nichts bewertbar", () => {
    const r = pruefeSchicht({ bereich: null, schicht: "tag", datum: heute, patienten: 10 });
    expect(r.urteil).toBe("grau");
    expect(r.grund).toBe("keinBereich");
  });

  it("vor Inkrafttreten der Fassung ist nichts bewertbar", () => {
    const r = pruefeSchicht({ ...basis, datum: "2019-05-05", patienten: 4, fachkraefte: 2 });
    expect(r.urteil).toBe("grau");
    expect(r.grund).toBe("keinRegelsatz");
  });

  it("das Urteil nennt seine Quelle", () => {
    const r = pruefeSchicht({ ...basis, patienten: 8, fachkraefte: 4 });
    expect(r.quelle).toContain("§ 6 Abs. 1 Nr. 2 PpUGV");
  });

  it("null Patienten ist eine Zahl, keine fehlende Angabe", () => {
    const r = pruefeSchicht({ ...basis, patienten: 0, fachkraefte: 0 });
    expect(r.urteil).toBe("gruen");
    expect(r.noetig).toBe(0);
  });
});

describe("Monatslage", () => {
  it("zählt und hebt die roten heraus", () => {
    const p = [
      pruefeSchicht({ bereich: "intensiv", schicht: "tag", datum: heute, patienten: 8, fachkraefte: 4 }),
      pruefeSchicht({ bereich: "intensiv", schicht: "tag", datum: heute, patienten: 8, fachkraefte: 1 }),
      pruefeSchicht({ bereich: "intensiv", schicht: "tag", datum: heute, patienten: null, fachkraefte: 4 }),
    ];
    const l = monatslage(p);
    expect(l.gesamt).toBe(3);
    expect(l.gruen).toBe(1);
    expect(l.rot).toBe(1);
    expect(l.grau).toBe(1);
    expect(l.rote.length).toBe(1);
  });

  it("verträgt eine leere Liste", () => {
    expect(monatslage([]).gesamt).toBe(0);
    expect(monatslage(undefined).quote).toBe(null);
  });
});
