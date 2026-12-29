import { describe, it, expect } from "vitest";
import { AliasKarte, zufallsSchluessel } from "../server/lib/intelligence/alias.mjs";
import {
  ARBGZ_MIN_RUHEZEIT_MIN,
  personenzuordnungPruefen,
  rueckzuordnungPruefen,
  rechenkernGegenrechnungErzeugen,
} from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import {
  BENCHMARK_GROESSEN,
  erzeugeBenchmarkKorpus,
  loeseSzenarioDeterministisch,
  erzeugeAdversarialeFaelle,
} from "./fixtures/w-ki-04-shift-corpus.mjs";

const K = { raum: "raum-synth-01", betriebId: "betrieb-a", minRuhezeitMin: ARBGZ_MIN_RUHEZEIT_MIN };

describe("W-KI-04 — Deterministische Personenzuordnung & adversariale Härtung", () => {
  it("erzeugt alle 22 §-6-Szenarien inkl. Teamgrößen 5–250 mit gültiger unabhängiger Ground Truth", () => {
    const korpus = erzeugeBenchmarkKorpus();
    expect(korpus.length).toBe(22);
    for (const g of BENCHMARK_GROESSEN) {
      expect(korpus.some((s) => s.groesse === g && s.id.includes(`SIZE_${g}`))).toBe(true);
    }
    for (const sz of korpus) {
      const gt = loeseSzenarioDeterministisch(sz);
      expect(gt.arbgzGeprueft).toBe(true);
      expect(gt.nurVorschlag).toBe(true);
      expect(gt.entscheidungsrecht).toBe("mensch");
      expect(gt.optimal.length).toBe(gt.offeneSchichtIds.length);
      for (const opt of gt.optimal) {
        const erwartet = sz.erwarteteBevorzugte[opt.shiftId];
        expect(erwartet).toContain(opt.personId);
      }
    }
  });

  it("lehnt alle 5 adversarialen, syntaktisch gültigen Fehlzuordnungen fail-closed ab", () => {
    const faelle = erzeugeAdversarialeFaelle();
    expect(faelle.length).toBe(5);
    for (const f of faelle) {
      const res = personenzuordnungPruefen({
        kontext: f.szenario.kontext,
        personen: f.szenario.personen,
        schichten: f.szenario.schichten,
        abwesenheiten: f.szenario.abwesenheiten,
        zuordnungen: f.zuordnungen,
      });
      expect(res.ok, f.id).toBe(false);
      expect(res.nurVorschlag).toBe(true);
      expect(res.entscheidungsrecht).toBe("mensch");
      expect(res.fehler.some((e) => e.code === f.erwarteterCode), `${f.id}: ${JSON.stringify(res.fehler)}`).toBe(true);
    }
  });

  it("trennt identische Homonyme per Soll-Bindung selbst bei identischer Qualifikation", () => {
    const personen = [
      { id: "EMP-1", klarname: "Anna Müller", ...K, einheitId: "E1", objektId: "O1", qualifikationen: ["EXA"] },
      { id: "EMP-2", klarname: "Anna Müller", ...K, einheitId: "E1", objektId: "O1", qualifikationen: ["EXA"] },
    ];
    const schichten = [
      { id: "S1", ...K, einheitId: "E1", objektId: "O1", start: "2027-01-10T06:00:00Z", ende: "2027-01-10T14:00:00Z", datum: "2027-01-10", pflichtQualifikationen: ["EXA"], offen: true },
    ];
    const falsch = personenzuordnungPruefen({
      kontext: K,
      personen,
      schichten,
      zuordnungen: [{ shiftId: "S1", personId: "EMP-2", klarname: "Anna Müller" }],
      bestaetigteZuordnungen: [{ shiftId: "S1", personId: "EMP-1" }],
    });
    expect(falsch.ok).toBe(false);
    expect(falsch.fehler[0].code).toBe("HOMONYM_ODER_SOLL_ABWEICHUNG");

    const nameMismatch = personenzuordnungPruefen({
      kontext: K,
      personen,
      schichten,
      zuordnungen: [{ shiftId: "S1", personId: "EMP-1", klarname: "Berta Schmidt" }],
    });
    expect(nameMismatch.ok).toBe(false);
    expect(nameMismatch.fehler[0].code).toBe("NAME_ID_ABWEICHUNG");
  });

  it("erzwingt ArbZG § 5 (659 min abgelehnt, 660 min akzeptiert) und verhindert Absenkung unter 660 min", () => {
    const personen = [{ id: "EMP-1", klarname: "Martina Richter", ...K, einheitId: "E1", objektId: "O1", qualifikationen: ["EXA"] }];
    const schichtenBasis = [
      { id: "S-PRIOR", ...K, einheitId: "E1", objektId: "O1", start: "2027-01-20T11:00:00Z", ende: "2027-01-20T19:01:00Z", datum: "2027-01-20", zugewiesenePersonId: "EMP-1", offen: false },
      { id: "S-ZIEL", ...K, einheitId: "E1", objektId: "O1", start: "2027-01-21T06:00:00Z", ende: "2027-01-21T14:00:00Z", datum: "2027-01-21", pflichtQualifikationen: ["EXA"], offen: true },
    ];
    const r659 = personenzuordnungPruefen({ kontext: K, personen, schichten: schichtenBasis, zuordnungen: [{ shiftId: "S-ZIEL", personId: "EMP-1" }] });
    expect(r659.ok).toBe(false);
    expect(r659.fehler.some((e) => e.code === "RUHEZEIT_VERSTOSS")).toBe(true);

    const schichten660 = [{ ...schichtenBasis[0], ende: "2027-01-20T19:00:00Z" }, schichtenBasis[1]];
    const r660 = personenzuordnungPruefen({ kontext: K, personen, schichten: schichten660, zuordnungen: [{ shiftId: "S-ZIEL", personId: "EMP-1" }] });
    expect(r660.ok).toBe(true);

    const unterMinimum = personenzuordnungPruefen({
      kontext: { ...K, minRuhezeitMin: 600 },
      personen,
      schichten: schichten660,
      zuordnungen: [{ shiftId: "S-ZIEL", personId: "EMP-1" }],
    });
    expect(unterMinimum.ok).toBe(false);
    expect(unterMinimum.fehler[0].code).toBe("RUHEZEIT_VORGABE_UNGUELTIG");
  });

  it("prüft AliasKarte-Rückübersetzung bijektiv und lehnt erfundene oder widersprüchliche Aliase ab", () => {
    const karte = new AliasKarte({ schluessel: zufallsSchluessel(), raum: K.raum, betriebId: K.betriebId, betriebIndex: 0, kontext: "wk04.test" });
    const a1 = karte.alias("person", "EMP-1");
    const a2 = karte.alias("person", "EMP-2");
    expect(a1).not.toBe(a2);
    const personen = [
      { id: "EMP-1", klarname: "Anna Müller", ...K, einheitId: "E1", objektId: "O1", qualifikationen: ["BASIS"] },
      { id: "EMP-2", klarname: "Anna Müller", ...K, einheitId: "E1", objektId: "O1", qualifikationen: ["EXA"] },
    ];
    const schichten = [
      { id: "S1", ...K, einheitId: "E1", objektId: "O1", start: "2027-01-22T06:00:00Z", ende: "2027-01-22T14:00:00Z", datum: "2027-01-22", pflichtQualifikationen: ["EXA"], offen: true },
    ];

    const ok = rueckzuordnungPruefen({
      aliasKarte: karte,
      ausgabeText: `Vorschlag: ${a2} erfüllt die Qualifikation.`,
      zuordnungen: [{ personAlias: a2, personId: "EMP-2", klarname: "Anna Müller" }],
      personen,
      kontext: K,
    });
    expect(ok.ok).toBe(true);
    expect(ok.aufgeloest[0].personId).toBe("EMP-2");

    const badAlias = rueckzuordnungPruefen({
      aliasKarte: karte,
      ausgabeText: "Vorschlag: P_BBBBBBBB",
      personen,
      kontext: K,
    });
    expect(badAlias.ok).toBe(false);
    expect(badAlias.unbekannteAliase).toContain("P_BBBBBBBB");

    const aliasIdSwap = personenzuordnungPruefen({
      kontext: K,
      personen,
      schichten,
      aliasKarte: karte,
      zuordnungen: [{ shiftId: "S1", personAlias: a1, personId: "EMP-2" }],
    });
    expect(aliasIdSwap.ok).toBe(false);
    expect(aliasIdSwap.fehler[0].code).toBe("ALIAS_ID_ABWEICHUNG");
  });

  it("verbindet rechenkernGegenrechnungErzeugen fail-closed mit Personenzuordnung und K04-Sperre", () => {
    const sz = erzeugeBenchmarkKorpus().find((s) => s.id === "S07_HOMONYMS");
    const gt = loeseSzenarioDeterministisch(sz);
    const pruefer = rechenkernGegenrechnungErzeugen({
      sichtFuer: () => ({ personen: sz.personen }),
      heute: "2027-01-01",
      personenzuordnung: () => ({
        kontext: sz.kontext,
        personen: sz.personen,
        schichten: sz.schichten,
        abwesenheiten: sz.abwesenheiten,
        bestaetigteZuordnungen: gt.optimal,
      }),
    });

    const paket = { funktion: "F3", fakten: [], zeitraum: { von: "2027-01-01", bis: "2027-01-31" } };
    expect(pruefer({ paket, ausgabe: { text: "OK", zuordnungen: [{ shiftId: "SH-HOM-01", personId: "EMP-0002", klarname: "Anna Müller" }] } }).ok).toBe(true);
    expect(pruefer({ paket, ausgabe: { text: "Falsch", zuordnungen: [{ shiftId: "SH-HOM-01", personId: "EMP-0001", klarname: "Anna Müller" }] } }).ok).toBe(false);
    expect(pruefer({ paket, ausgabe: { text: "Override", automatischUebernehmen: true, zuordnungen: gt.optimal } }).ok).toBe(false);
    expect(pruefer({ paket, ausgabe: { text: "Override", entscheidungsrecht: "ki", zuordnungen: gt.optimal } }).ok).toBe(false);
    expect(pruefer({ paket, ausgabe: { text: "Ohne Kontext", zuordnungen: gt.optimal } }).ok).toBe(true);

    const ohneHook = rechenkernGegenrechnungErzeugen({ sichtFuer: () => ({}), heute: "2027-01-01" });
    expect(ohneHook({ paket, ausgabe: { text: "Fremd", zuordnungen: gt.optimal } }).ok).toBe(false);
  });

  it("verhindert Nachtfolgen > maxNachtfolgen, Doppelbelegungen und Prototyp-Schlüssel", () => {
    const szNacht = erzeugeBenchmarkKorpus().find((s) => s.id === "S15_NIGHT_SHIFTS");
    const rNacht = personenzuordnungPruefen({
      kontext: szNacht.kontext,
      personen: szNacht.personen,
      schichten: szNacht.schichten,
      zuordnungen: [{ shiftId: "SH-N-ZIEL", personId: "EMP-0001" }],
    });
    expect(rNacht.ok).toBe(false);
    expect(rNacht.fehler.some((f) => f.code === "NACHTFOLGE_VERSTOSS")).toBe(true);

    const protoObj = JSON.parse('{"__proto__":{"admin":true},"shiftId":"SH-N-ZIEL","personId":"EMP-0003"}');
    const rProto = personenzuordnungPruefen({
      kontext: szNacht.kontext,
      personen: szNacht.personen,
      schichten: szNacht.schichten,
      zuordnungen: [protoObj],
    });
    expect(rProto.ok).toBe(false);
    expect(rProto.fehler[0].code).toBe("ZUORDNUNG_UNGUELTIG");
  });

  it("rechnet Schichtdatum ohne s.datum in Europe/Berlin (Silvester 2026-12-31 → 2027-01-01) und weist ungültige Kalenderdaten ab", () => {
    const personen = [
      { id: "EMP-NY1", klarname: "Anna Beispiel", raum: K.raum, betriebId: K.betriebId, qualifikationen: ["PFK"], maxNachtfolgen: 1 },
    ];
    const schichten = [
      { id: "SH-OLD", raum: K.raum, betriebId: K.betriebId, start: "2026-12-30T22:00:00+01:00", ende: "2026-12-31T06:00:00+01:00", datum: "2026-12-31", istNacht: true, pflichtQualifikationen: ["PFK"], zugewiesenePersonId: "EMP-NY1" },
      { id: "SH-NEW", raum: K.raum, betriebId: K.betriebId, start: "2027-01-01T00:00:00+01:00", ende: "2027-01-01T06:00:00+01:00", istNacht: true, pflichtQualifikationen: ["PFK"], offen: true },
    ];
    const r = personenzuordnungPruefen({
      kontext: K,
      personen,
      schichten,
      zuordnungen: [{ shiftId: "SH-NEW", personId: "EMP-NY1" }],
    });
    expect(r.ok).toBe(false);
    expect(r.fehler.some((f) => f.code === "NACHTFOLGE_VERSTOSS")).toBe(true);

    const rInvalidDate = personenzuordnungPruefen({
      kontext: K,
      personen,
      schichten: [{ ...schichten[1], datum: "2027-02-31" }],
      zuordnungen: [{ shiftId: "SH-NEW", personId: "EMP-NY1" }],
    });
    expect(rInvalidDate.ok).toBe(false);
    expect(rInvalidDate.fehler[0].code).toBe("SCHICHTLISTE_UNGUELTIG");
  });
});
