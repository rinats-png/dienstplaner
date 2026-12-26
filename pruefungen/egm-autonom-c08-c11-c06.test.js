/* ==========================================================================
   EGM-Autonom-Rest: C08 (c–g), C11 (tarifbindung), C06 (vertragsannahme), C15 (Pilotgrenze mit/ohne `pilot`).
   Reine Bibliotheksprüfungen, keine Ablage auf Platte.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import {
  preisRechnen, tarifImMonat, jahresVorauszahlungBerechnen, jahresUpgradeDifferenzBerechnen,
  PREISVERSION_1219, PREISVERSION_2027, AKTUELLE_PREISVERSION, preisversion,
} from "../server/lib/preise.mjs";
import { preisgestaltungVertragFehler } from "../server/lib/intelligence-buchung.mjs";
import { tarifbindungFehler, bestandTarifbindungFehler } from "../server/lib/tarifbindung.mjs";
import * as VA from "../server/lib/vertragsannahme.mjs";

describe("C08c: testbetrieb ohne Tag schaltet keine Gratisphase frei (fail-closed)", () => {
  const basis = { tarif: "basis", planer: 1, testbetrieb: true };
  it("ohne testphaseTag/Startdatum: aktiv false, regulärer Preis", () => {
    const r = preisRechnen(PREISVERSION_2027, basis);
    expect(r.testphase.aktiv).toBe(false);
    expect(r.gesamt).toBeGreaterThan(0);
  });
  it("mit testphaseTag 1 oder Start- und Stichtag: Grundtarif kostenlos", () => {
    expect(preisRechnen(PREISVERSION_2027, { ...basis, testphaseTag: 1 })).toMatchObject({ gesamt: 0, testphase: { aktiv: true } });
    expect(preisRechnen(PREISVERSION_2027, { ...basis, testphaseStartDatum: "2027-01-01", stichtag: "2027-01-10" }))
      .toMatchObject({ gesamt: 0, testphase: { aktiv: true, tagNr: 10 } });
  });
  it("historische Version bleibt unverändert: testbetrieb = 0", () => {
    expect(preisRechnen(PREISVERSION_1219, basis).gesamt).toBe(0);
  });
});

describe("C08e: Freimonat nullt bewusst den gesamten Monatsbetrag inkl. Festbeträge", () => {
  it("Gesamt 0, festbetrag bleibt ausgewiesen", () => {
    const r = preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, vertragsmonat: 1, override: { freimonate: 1 }, einmalig: [{ art: "services", betrag: 50 }] });
    expect(r).toMatchObject({ gesamt: 0, freimonatAngewendet: true });
    expect(r.festbetrag).toBeGreaterThan(0);
  });
});

describe("C08f: tarifImMonat nutzt den Zieltarif des wirksamen Übergangs", () => {
  const e = (ab, von, zu) => ({ ab, von_tarif: von, zu_tarif: zu, datum: "2027-01-01", von: "x", zustimmung: "z" });
  it("letzter Übergang gilt mit seinem zu_tarif, auch wenn m.tarif davon abweicht", () => {
    const m = { tarif: "enterprise", tarifVerlauf: [e("2027-03", "basis", "business")] };
    expect(tarifImMonat(m, "2027-02")).toBe("basis");
    expect(tarifImMonat(m, "2027-03")).toBe("business");
    expect(tarifImMonat(m, "2027-09")).toBe("business");
  });
  it("mehrere Übergänge; ohne Verlauf gilt m.tarif", () => {
    const m = { tarif: "enterprise", tarifVerlauf: [e("2027-03", "basis", "business"), e("2027-06", "business", "enterprise")] };
    expect(tarifImMonat(m, "2027-04")).toBe("business");
    expect(tarifImMonat(m, "2027-06")).toBe("enterprise");
    expect(tarifImMonat({ tarif: "basis" }, "2027-04")).toBe("basis");
  });
});

describe("C08g: Jahres-Defaults bleiben der historische Satz 2026-12-19 (Vertragsvertrag), Aufrufer übergeben ihren Satz", () => {
  it("Default 10 %, ausdrücklicher Satz der aktiven Version wirkt", () => {
    expect(jahresVorauszahlungBerechnen(79).rabattProzent).toBe(10);
    expect(jahresUpgradeDifferenzBerechnen(79, 199, 6).rabattProzent).toBe(10);
    const p = preisversion(AKTUELLE_PREISVERSION).rabatte.jahresvorauszahlungProzent;
    expect(jahresVorauszahlungBerechnen(79, p).rabattProzent).toBe(p);
  });
});

describe("C15: Pilotgrenze aus Vertragsversion MIT `pilot`, Rückfall bei `pilot: null`", () => {
  const pilotM = (version, nummer) => ({ id: "m1", preisversion: version, preisgestaltung: { pilotrabatt: { nummer, seit: "2027-01-01" } } });
  it("Version mit pilot: 1..hoechstKunden erlaubt, darüber abgewiesen", () => {
    const h = preisversion(PREISVERSION_1219).rabatte.pilot.hoechstKunden;
    expect(preisgestaltungVertragFehler(pilotM(PREISVERSION_1219, h), null)).toBeNull();
    expect(preisgestaltungVertragFehler(pilotM(PREISVERSION_1219, h + 1), null)).toMatch(/Pilotnummer/);
  });
  it("Altversion mit pilot null: Rückfall auf aktive Version (gleiche Grenze, kein ungeprüftes Durchlassen)", () => {
    const altOhnePilot = "2026-11-24";
    expect(preisversion(altOhnePilot).rabatte.pilot).toBeNull();
    const h = preisversion(AKTUELLE_PREISVERSION).rabatte.pilot.hoechstKunden;
    expect(preisgestaltungVertragFehler(pilotM(altOhnePilot, h), null)).toBeNull();
    expect(preisgestaltungVertragFehler(pilotM(altOhnePilot, h + 1), null)).toMatch(new RegExp(`1 bis ${h}`));
  });
});

describe("C11: Tarifbindung — Validierung und kanonischer Vergleich", () => {
  const GUT = { gebunden: true, art: "haustarif", bezeichnung: "Haus-TV", fundstelle: "Akte 12", gueltigVon: "2026-01-01" };
  it("Steuerzeichen, Nicht-String-Art, Nicht-Datum und Null-Felder werden abgewiesen", () => {
    expect(tarifbindungFehler(GUT)).toBeNull();
    expect(tarifbindungFehler({ ...GUT, bezeichnung: "Haus\u0000TV" })).toMatch(/Steuerzeichen/);
    expect(tarifbindungFehler({ ...GUT, fundstelle: "Akte\n12" })).toMatch(/Steuerzeichen/);
    expect(tarifbindungFehler({ ...GUT, art: ["haustarif"] })).toMatch(/Art/);
    expect(tarifbindungFehler({ ...GUT, art: null })).toMatch(/Art/);
    expect(tarifbindungFehler({ ...GUT, bezeichnung: null })).toMatch(/Bezeichnung/);
    expect(tarifbindungFehler({ ...GUT, gueltigVon: "2026-02-30" })).toMatch(/Gültig ab/);
    expect(tarifbindungFehler({ ...GUT, gueltigVon: null })).toMatch(/Gültig ab/);
    expect(tarifbindungFehler({ ...GUT, gueltigBis: "2025-01-01" })).toMatch(/vor/);
    expect(tarifbindungFehler({ ...GUT, bezeichnung: `  ${"x".repeat(201)}  ` })).toMatch(/höchstens/);
  });
  it("Schlüsselreihenfolge ändert den Vergleich nicht; Änderung bleibt erkannt", () => {
    const umgestellt = { gueltigVon: GUT.gueltigVon, fundstelle: GUT.fundstelle, bezeichnung: GUT.bezeichnung, art: GUT.art, gebunden: true };
    const bestand = (t) => ({ mandanten: [{ id: "m1", einstellungen: { tarifbindung: t } }] });
    const kaputtAlt = { ...GUT, bezeichnung: "" };
    const kaputtUmgestellt = { bezeichnung: "", gueltigVon: GUT.gueltigVon, gebunden: true, fundstelle: GUT.fundstelle, art: GUT.art };
    expect(bestandTarifbindungFehler(bestand(kaputtAlt), bestand(kaputtUmgestellt))).toBeNull();
    expect(bestandTarifbindungFehler(bestand(GUT), bestand(umgestellt))).toBeNull();
    expect(bestandTarifbindungFehler(bestand(GUT), bestand({ ...GUT, bezeichnung: "" }))).not.toBeNull();
  });
  it("Betrieb ohne Kennung wird nie mit dem String „undefined“ gleichgesetzt", () => {
    const ohneId = (t) => ({ mandanten: [{ einstellungen: { tarifbindung: t } }] });
    const ungueltig = { gebunden: true };
    expect(bestandTarifbindungFehler(ohneId(ungueltig), ohneId(ungueltig))).not.toBeNull();
  });
});

describe("C06: Vertragsannahme — Kettenform und serverseitige Idempotenz", () => {
  const HASH = (c) => c.repeat(64);
  const unterlagen = { fassung: "F1", dokumente: [{ id: "agb", sha256: HASH("a") }, { id: "avv", sha256: HASH("b") }] };
  const speicher = () => {
    const d = new Map();
    return { d, get: async (k) => (d.has(k) ? structuredClone(d.get(k)) : null), setJSON: async (k, v) => { d.set(k, structuredClone(v)); } };
  };
  const annahme = (kette, am = "2027-01-01T10:00:00.000Z") => {
    const r = VA.annehmen(kette, { person: "l1", am, fassung: "F1", dokumente: unterlagen.dokumente, vertretungsberechtigt: true });
    if (!r.ok) throw new Error(r.code);
    return r.kette;
  };
  afterEach(() => VA.unterlagenFuerPruefungen(null));

  it("kettePruefen weist Eintragsformfehler ab, auch bei neu berechnetem Hash", () => {
    VA.unterlagenFuerPruefungen(unterlagen);
    const k = annahme([]);
    expect(VA.kettePruefen(k)).toBe(true);
    for (const kaputt of [{ person: "" }, { person: 7 }, { art: "loeschen" }, { am: "kein-datum" }, { vertretung: false }, { fremd: 1 }, { wirksamZum: "morgen" }, { dokumente: [] }]) {
      expect(VA.kettePruefen([{ ...k[0], ...kaputt }])).toBe(false);
    }
    expect(VA.kettePruefen([null])).toBe(false);
  });

  it("annahmeSchreiben: Wiederholung ist folgenlos, veraltete oder ersetzende Kette wird abgewiesen", async () => {
    VA.unterlagenFuerPruefungen(unterlagen);
    const s = speicher();
    const k1 = annahme([]);
    await VA.annahmeSchreiben(s, "raum", "m1", k1);
    await VA.annahmeSchreiben(s, "raum", "m1", k1); // idempotent
    expect((await VA.annahmeLesen(s, "raum", "m1")).kette).toHaveLength(1);
    const andere = annahme([], "2027-01-02T10:00:00.000Z"); // parallel entstandene, andere Kette gleicher Länge
    await expect(VA.annahmeSchreiben(s, "raum", "m1", andere)).rejects.toThrow(/verlängert/);
    const k2 = VA.kuendigen(k1, { person: "l1", am: "2027-01-03T10:00:00.000Z", heute: "2027-01-03", vertrag: { status: "aktiv", historie: [] }, jahresAb: null, vertretungsberechtigt: true });
    if (k2.ok) {
      await VA.annahmeSchreiben(s, "raum", "m1", k2.kette);
      await expect(VA.annahmeSchreiben(s, "raum", "m1", k1)).rejects.toThrow(/verlängert/);
    }
  });
});
