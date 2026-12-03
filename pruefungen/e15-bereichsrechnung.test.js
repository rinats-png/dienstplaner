/* ==========================================================================
   E-15 SCHRITT 2 — Rechnung je Einheit (server/lib/engine/bereich.mjs)

   - Bereichswerte nur aus dem Bedarf der Einheit; der betriebsweite Bedarf erscheint nie als Bereichswert.
   - Ohne Bedarf: soll null, bedarfOffen, keine Lücke, keine Quote („kein Bedarf hinterlegt“), nie erfunden.
   - Zurechnung: Tageszuordnung vor Rotation vor Zugehörigkeit; Springerpool zählt in keiner Einheit.
   - Prüfung je Einheit: Personenbefunde nach Einsatzbereich am Tag, Besetzung gegen den Einheitsbedarf,
     betriebsweite Dienstbefunde fehlen.
   - Ohne Bedarfswerte rechnet der Betrieb wie bisher (besetzung/pruefen unverändert).

   Aufruf: npx vitest run pruefungen/e15-bereichsrechnung.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { einsatzEinheitAm, bedarfEinheitFuer, besetzungEinheit, besetzungsVerlaufEinheit, pruefenEinheit, ohneEinsatzbereich,
  bereichsLageTag, einheitHatBedarf, bereichsEinheiten, BETRIEBSWEITE_ARTEN,
  einsatzZurechnungAm, ohneEinsatzbereichNachGrund, EINSATZ_ANDERE } from "../server/lib/engine/bereich.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { modulAktiv } from "../server/lib/branchenmodule.mjs";

/* 2026-12-07 ist ein Montag, 2026-12-25 ein Feiertag (Freitag). */
const MO = "2026-12-07";
const person = (id, einheit, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle: "mitarbeiter", status: "aktiv",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...extra });
const S = (mo_do, fr = mo_do, sa = mo_do, so = mo_do) => ({ mo_do, fr, sa, so });

function betrieb({ bedarf = true, extra = {} } = {}) {
  return {
    id: "m1", name: "Haus", bundesland: "BE", einheitLabel: "Wohnbereich",
    einheiten: [{ id: "e1", name: "WB 1", ...(bedarf ? { bedarf: { F: S(2, 2, 1, 1) } } : {}) },
      { id: "e2", name: "WB 2", ...(bedarf ? { bedarf: { F: S(1), N: S(1) } } : {}) },
      { id: "pool", name: "Springer", pool: true }],
    dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: S(5) },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: S(2) }],
    einstellungen: { ruhezeit: 11, maxFolge: 6 }, qualifikationen: [], aufgaben: [], unterschreitungen: [],
    personen: [person("a1", "e1"), person("a2", "e1"), person("b1", "e2"), person("sp", "pool", { springer: true }), person("c1", "e2")],
    abweichungen: { [`a1|${MO}`]: "F", [`a2|${MO}`]: "N", [`b1|${MO}`]: "F", [`sp|${MO}`]: "F", [`c1|${MO}`]: "N" },
    abwesenheiten: [], erfassung: {}, einstempeln: {},
    ...extra,
  };
}

describe("Zurechnung (einsatzEinheitAm)", () => {
  it("Zugehörigkeit; Springerpool zählt in keiner Einheit; Tageszuordnung geht vor", () => {
    const m = betrieb();
    const p = (id) => m.personen.find((x) => x.id === id);
    expect(einsatzEinheitAm(m, p("a1"), MO)).toBe("e1");
    expect(einsatzEinheitAm(m, p("sp"), MO)).toBeNull();
    const m2 = betrieb({ extra: { einsatzbereiche: { [`sp|${MO}`]: "e2", [`a1|${MO}`]: "e2", [`a2|${MO}`]: "unbekannt", [`b1|${MO}`]: "pool" } } });
    const q = (id) => m2.personen.find((x) => x.id === id);
    expect(einsatzEinheitAm(m2, q("sp"), MO)).toBe("e2");
    expect(einsatzEinheitAm(m2, q("a1"), MO)).toBe("e2");
    expect(einsatzEinheitAm(m2, q("a2"), MO)).toBe("e1");               // unbekannte Einheit: Zugehörigkeit
    expect(einsatzEinheitAm(m2, q("b1"), MO)).toBeNull();               // ausdrücklich in den Pool: keine Einheit
    expect(einsatzEinheitAm(m2, q("sp"), "2026-12-08")).toBeNull();     // nur an dem Tag
  });
  it("Rotation (nur bei aktivem Modul) vor der Zugehörigkeit, nach der Tageszuordnung", () => {
    const rot = { r1: { id: "r1", art: "einsatz", personId: "a1", einheitId: "e2", von: "2026-12-01", bis: "2026-12-31" } };
    const aus = betrieb({ extra: { rotationen: rot } });
    expect(einsatzEinheitAm(aus, aus.personen[0], MO)).toBe("e1");
    const an = betrieb({ extra: { rotationen: rot, pakete: ["klinik"], einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { rotation: { an: true } } } } });
    expect(modulAktiv(an, "rotation")).toBe(true);
    expect(einsatzEinheitAm(an, an.personen[0], MO)).toBe("e2");
    expect(einsatzEinheitAm(an, an.personen[0], "2027-01-04")).toBe("e1");   // nach dem Einsatz wieder die Zugehörigkeit
    const vorrang = betrieb({ extra: { rotationen: rot, einsatzbereiche: { [`a1|${MO}`]: "e1" } } });
    expect(einsatzEinheitAm(vorrang, vorrang.personen[0], MO)).toBe("e1");
  });
});

describe("Bedarf je Einheit", () => {
  it("Wochentage, Feiertag hebt auf den So-Wert an, fehlend → null", () => {
    const m = betrieb();
    expect(bedarfEinheitFuer(m, "e1", "F", MO)).toBe(2);
    expect(bedarfEinheitFuer(m, "e1", "F", "2026-12-12")).toBe(1);   // Samstag
    expect(bedarfEinheitFuer(m, "e1", "N", MO)).toBeNull();          // Dienstart ohne Bedarf in e1
    expect(bedarfEinheitFuer(m, "pool", "F", MO)).toBeNull();
    expect(bedarfEinheitFuer(betrieb({ bedarf: false }), "e1", "F", MO)).toBeNull();
    const fei = betrieb({ extra: { einheiten: [{ id: "e1", name: "WB 1", bedarf: { F: S(1, 1, 1, 4) } }] } });
    expect(bedarfEinheitFuer(fei, "e1", "F", "2026-12-25")).toBe(4);
    expect(bedarfEinheitFuer(fei, "e1", "F", "2026-12-24")).toBe(1);
    expect(einheitHatBedarf(m, "e1")).toBe(true);
    expect(einheitHatBedarf(betrieb({ bedarf: false }), "e1")).toBe(false);
    expect(bereichsEinheiten(m).map((e) => e.id)).toEqual(["e1", "e2"]);
  });
});

describe("Besetzung, Lage und Verlauf je Einheit", () => {
  it("nur Personen der Einheit; Soll nur aus dem Einheitsbedarf, nie aus mindest", () => {
    const m = betrieb();
    const e1 = besetzungEinheit(m, "e1", MO);
    expect(e1.F).toMatchObject({ anzahl: 1, soll: 2, diff: -1, status: "warn" });
    expect(e1.F.personen.map((p) => p.id)).toEqual(["a1"]);
    expect(e1.N).toMatchObject({ anzahl: 1, soll: null, diff: null, status: "offen", bedarfOffen: true });
    const e2 = besetzungEinheit(m, "e2", MO);
    expect(e2.F).toMatchObject({ anzahl: 1, soll: 1, diff: 0, status: "ok" });
    expect(e2.N).toMatchObject({ anzahl: 1, soll: 1 });
    /* Betriebsweit bleibt alles wie bisher: der Springer zählt dort, mindest gilt dort. */
    expect(besetzung(m, MO).F).toMatchObject({ anzahl: 3, soll: 5 });
    expect(ohneEinsatzbereich(m, MO).map((p) => p.id)).toEqual(["sp"]);
  });
  it("ohne Bedarf: Lage ohne Soll und ohne Lücken, Verlauf ohne Quote — nichts erfunden", () => {
    const m = betrieb({ bedarf: false });
    const l = bereichsLageTag(m, "e1", MO);
    /* W13 L-4: ohne Bedarf soll und ist null — nie 0 (vorher hier 0 erwartet, das war der Befund). */
    expect(l).toMatchObject({ soll: null, ist: null, offen: 0, bedarfHinterlegt: false });
    expect(l.ohneBedarf.map((b) => b.da.id)).toEqual(["F", "N"]);
    expect(l.eingeteilt.map((p) => p.id)).toEqual(["a1", "a2"]);
    const v = besetzungsVerlaufEinheit(m, "e1", MO, 2);
    expect(v[0]).toEqual({ datum: MO, ist: 2, soll: null, luecken: 0, bedarfOffen: true, quote: null });
  });
  it("mit Bedarf: Lage und Verlauf der Einheit", () => {
    const m = betrieb();
    const l = bereichsLageTag(m, "e1", MO);
    expect(l).toMatchObject({ soll: 2, ist: 1, offen: 1, bedarfHinterlegt: true });
    expect(l.luecken.map((b) => b.da.id)).toEqual(["F"]);
    const v = besetzungsVerlaufEinheit(m, "e1", MO, 1);
    expect(v[0]).toEqual({ datum: MO, ist: 2, soll: 2, luecken: 1, bedarfOffen: false, quote: 50 });
  });
  it("Springer mit Tageszuordnung zählt im Einsatzbereich und schließt dort die Lücke", () => {
    const m = betrieb({ extra: { einsatzbereiche: { [`sp|${MO}`]: "e1" } } });
    expect(besetzungEinheit(m, "e1", MO).F).toMatchObject({ anzahl: 2, soll: 2, diff: 0 });
    expect(ohneEinsatzbereich(m, MO)).toEqual([]);
  });
});

describe("Zurechnung mit Grund (W13 L-2)", () => {
  it("Springerpool, keine Zuordnung, andere Einheit (Marker der Schichtsicht) und Einheit sind verschieden", () => {
    const m = betrieb({ extra: { personen: [...betrieb().personen, person("x1", "gibt-es-nicht")],
      abweichungen: { ...betrieb().abweichungen, [`x1|${MO}`]: "F", [`b1|${MO}`]: "F" },
      einsatzbereiche: { [`b1|${MO}`]: EINSATZ_ANDERE } } });
    const p = (id) => m.personen.find((x) => x.id === id);
    expect(einsatzZurechnungAm(m, p("sp"), MO)).toEqual({ einheit: null, art: "pool" });
    expect(einsatzZurechnungAm(m, p("x1"), MO)).toEqual({ einheit: null, art: "keine" });
    expect(einsatzZurechnungAm(m, p("b1"), MO)).toEqual({ einheit: null, art: "andere" });
    expect(einsatzZurechnungAm(m, p("a1"), MO)).toEqual({ einheit: "e1", art: "einheit" });
    const g = ohneEinsatzbereichNachGrund(m, MO);
    expect([g.pool, g.keine, g.andere].map((l) => l.map((x) => x.id))).toEqual([["sp"], ["x1"], ["b1"]]);
  });
});

describe("Prüfung je Einheit", () => {
  it("W13 L-3: der Urlaubsbefund der Einheit (ref = Einheit) erscheint in ihrer Prüfung, nicht in fremden", () => {
    const m = betrieb({ extra: { einstellungen: { ruhezeit: 11, maxFolge: 6, maxUrlaubJeEinheit: 0 },
      abwesenheiten: [{ id: "u1", personId: "a1", art: "urlaub", von: MO, bis: MO }] } });
    const u = (eid) => pruefenEinheit(m, eid, MO, MO).filter((x) => x.art === "urlaub");
    expect(u("e1").map((x) => x.ref)).toEqual(["e1"]);
    expect(u("e2")).toEqual([]);
  });
  it("Besetzung gegen den Einheitsbedarf; keine betriebsweiten Dienstbefunde; ohne Bedarf kein Besetzungsbefund", () => {
    const m = betrieb();
    const b = pruefenEinheit(m, "e1", MO, MO);
    const bes = b.filter((x) => x.art === "besetzung");
    expect(bes).toEqual([expect.objectContaining({ einheitId: "e1", ref: "e1|F", schwere: "warn", text: "1 von 2 — es fehlen 1" })]);
    expect(b.some((x) => BETRIEBSWEITE_ARTEN.includes(x.art) && !x.einheitId)).toBe(false);
    /* Betriebsweit gibt es Befunde (mindest 5 bzw. 2), die nie in einer Einheit erscheinen. */
    expect(pruefen(m, MO, MO).filter((x) => x.art === "besetzung").length).toBeGreaterThan(0);
    expect(pruefenEinheit(betrieb({ bedarf: false }), "e1", MO, MO).filter((x) => x.art === "besetzung")).toEqual([]);
  });
  it("Personenbefunde nach Einsatzbereich am Tag (Dienst trotz Abwesenheit)", () => {
    const m = betrieb({ extra: { abwesenheiten: [{ id: "x", personId: "b1", art: "krank", von: MO, bis: MO }] } });
    expect(pruefenEinheit(m, "e2", MO, MO).some((x) => x.art === "abwesend" && x.personId === "b1")).toBe(true);
    expect(pruefenEinheit(m, "e1", MO, MO).some((x) => x.personId === "b1")).toBe(false);
    const umgesetzt = betrieb({ extra: { abwesenheiten: [{ id: "x", personId: "b1", art: "krank", von: MO, bis: MO }],
      einsatzbereiche: { [`b1|${MO}`]: "e1" } } });
    expect(pruefenEinheit(umgesetzt, "e1", MO, MO).some((x) => x.art === "abwesend" && x.personId === "b1")).toBe(true);
    expect(pruefenEinheit(umgesetzt, "e2", MO, MO).some((x) => x.personId === "b1")).toBe(false);
  });
  it("dokumentierte Unterschreitung je Einheit: Hinweis statt Verstoß", () => {
    const m = betrieb({ extra: { einheiten: [{ id: "e1", name: "WB 1", bedarf: { F: S(3) } }],
      unterschreitungen: [{ datum: MO, dienstId: "F", einheitId: "e1", grund: "Ausfall" }] } });
    const b = pruefenEinheit(m, "e1", MO, MO).find((x) => x.art === "besetzung");
    expect(b).toMatchObject({ schwere: "warn", text: "1 von 3 — begründet: Ausfall" });
  });
});
