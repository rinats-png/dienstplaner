/* ==========================================================================
   S24-19 — Branchen-Rechenlogik: Randwerte, Division durch 0, fehlende/NaN-
   Felder und Determinismus.

   Prüft: src/ppugv.js, src/ppprl.js, src/fahrzeit.js, src/regelbaukasten.js
   (+ server/lib/regelbaukasten.mjs, erweitert), server/lib/einsatz.mjs,
   server/lib/einsatz-uebersicht.mjs, server/lib/intelligence/funktionen/
   gutachten.mjs, server/lib/betrieb-lage.mjs und server/funktionen/lage.mjs.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { pruefeSchicht, monatslage, grenzeFuer } from "../src/ppugv.js";
import { richtwerte, pruefeWoche as pruefePpprlWoche, BERUFSGRUPPEN } from "../src/ppprl.js";
import { pruefeTag, pruefeWoche as pruefeFahrzeitWoche, wochentage, luecken } from "../src/fahrzeit.js";
import {
  zeitraum, grenzregel, besetzungsregel, paarregel, verteilungsregel,
  testlauf, wuenscheGeordnet, wunschregel,
} from "../src/regelbaukasten.js";
import { einsatzAuswerten, EINSATZ_FEHLER } from "../server/lib/einsatz.mjs";
import { einsatzUebersicht } from "../server/lib/einsatz-uebersicht.mjs";
import { gutachtenText } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { protokollMenge, protokollAuswahl } from "../server/lib/betrieb-lage.mjs";

const DATUM = "2026-09-09";
const R = (o) => ({
  id: "S24-19-REGEL", typ: "grenzregel", bezeichnung: "Testregel", ebene: "betrieb",
  quelle: "Betrieb", fundstelle: null, gueltigAb: null, gueltigBis: null,
  pruefstatus: "verified", geprueftAm: "2026-09-09", regelstand: "2026.09",
  scope: { branche: null, bundesland: null, beschaeftigungsmodell: null },
  hoechsteStufe: "achtung", folge: null, parameter: {}, ...o,
});

describe("src/ppugv.js — Randwerte, fehlende/NaN-Felder, Determinismus", () => {
  const basis = { bereich: "intensiv", schicht: "tag", datum: DATUM };

  it("weist ungültige Patientenzahlen (negativ, Boolean, Array, Leerstring, Infinity) als grau ab", () => {
    for (const patienten of [null, undefined, "", "   ", NaN, Infinity, -Infinity, -1, false, true, [], [8], "abc"]) {
      const r = pruefeSchicht({ ...basis, patienten, fachkraefte: 10 });
      expect(r.urteil, `patienten=${String(patienten)}`).toBe("grau");
      expect(r.grund).toBe("keinePatientenzahl");
    }
  });

  it("normalisiert -0 Patienten sauber zu 0 und hält 0 Patienten grün", () => {
    const r = pruefeSchicht({ ...basis, patienten: -0, fachkraefte: 0, hilfskraefte: 0 });
    expect(r.urteil).toBe("gruen");
    expect(Object.is(r.patienten, 0)).toBe(true);
    expect(Object.is(r.noetig, 0)).toBe(true);
  });

  it("weist ungültige Personalzahlen als grau ab statt NaN/String-Verkettung zu liefern", () => {
    for (const wert of [NaN, Infinity, -Infinity, -1, false, true, [], "abc", "   "]) {
      const rFk = pruefeSchicht({ ...basis, patienten: 8, fachkraefte: wert, hilfskraefte: 0 });
      expect(rFk.urteil, `fachkraefte=${String(wert)}`).toBe("grau");
      expect(rFk.grund).toBe("ungueltigePersonalzahl");

      const rHk = pruefeSchicht({ ...basis, patienten: 8, fachkraefte: 4, hilfskraefte: wert });
      expect(rHk.urteil, `hilfskraefte=${String(wert)}`).toBe("grau");
      expect(rHk.grund).toBe("ungueltigePersonalzahl");
    }
  });

  it("rechnet numerische Strings für Personal numerisch (kein '2' + '0' === '20')", () => {
    const r = pruefeSchicht({ ...basis, patienten: 8, fachkraefte: "2", hilfskraefte: "0" });
    expect(r.urteil).toBe("rot");
    expect(r.fachkraefte).toBe(2);
    expect(r.hilfskraefte).toBe(0);
    expect(r.angerechnet).toBe(2);
    expect(r.fehlend).toBe(2);
  });

  it("rundet gebrochenen Schlüssel (Neonatologie 3.5) deterministisch auf", () => {
    expect(grenzeFuer("neonatologie", "tag", DATUM).patientenJeKraft).toBe(3.5);
    expect(pruefeSchicht({ bereich: "neonatologie", schicht: "tag", datum: DATUM, patienten: 7, fachkraefte: 2 }).urteil).toBe("gruen");
    expect(pruefeSchicht({ bereich: "neonatologie", schicht: "tag", datum: DATUM, patienten: 8, fachkraefte: 2 }).urteil).toBe("rot");
    expect(pruefeSchicht({ bereich: "neonatologie", schicht: "tag", datum: DATUM, patienten: 8, fachkraefte: 3 }).urteil).toBe("gruen");
  });

  it("monatslage: ignoriert null/ungültige Einträge und schützt vor Prototyp-Schlüsseln", () => {
    const l = monatslage([
      null,
      undefined,
      { urteil: "gruen" },
      { urteil: "rot" },
      { urteil: "toString" },
    ]);
    expect(l.gesamt).toBe(3);
    expect(l.gruen).toBe(1);
    expect(l.rot).toBe(1);
    expect(l.grau).toBe(1);
    expect(typeof l.toString).toBe("function");
    expect(l.quote).toBe(33);
    expect(monatslage([]).quote).toBe(null);
  });

  it("ist deterministisch bei gleichen Eingaben", () => {
    const eingabe = { bereich: "geriatrie", schicht: "tag", datum: DATUM, patienten: 21, fachkraefte: 2, hilfskraefte: 1 };
    expect(pruefeSchicht(eingabe)).toEqual(pruefeSchicht(eingabe));
  });
});

describe("src/ppprl.js — Randwerte, fehlende/NaN-Felder, Determinismus", () => {
  const basis = { bereich: "psych_erwachsene", art: "vollstationaer", datum: DATUM };

  it("richtwerte liefert null, wenn kein Grundsatz gilt und eigene den Schlüssel nicht enthält", () => {
    expect(richtwerte("psych_erwachsene", "vollstationaer", "2019-01-01", {})).toBe(null);
    expect(richtwerte("psych_erwachsene", "vollstationaer", "2019-01-01", { "psych_kjp|vollstationaer": { pflege: 100 } })).toBe(null);
    expect(richtwerte("psych_erwachsene", "vollstationaer", "2019-01-01", { "psych_erwachsene|vollstationaer": {} })).toBe(null);
    const r = pruefePpprlWoche({ ...basis, datum: "2019-01-01", patienten: 10, minuten: { pflege: 0 }, eigene: {} });
    expect(r.urteil).toBe("grau");
    expect(r.grund).toBe("keineRichtwerte");
  });

  it("weist ungültige Patientenzahlen (negativ, Boolean, Array, Leerstring) als grau ab", () => {
    for (const patienten of [null, undefined, "", "   ", NaN, Infinity, -5, false, true, []]) {
      const r = pruefePpprlWoche({ ...basis, patienten, minuten: { pflege: 100 } });
      expect(r.urteil, `patienten=${String(patienten)}`).toBe("grau");
      expect(r.grund).toBe("keinePatientenzahl");
    }
  });

  it("stürzt bei minuten: null oder Array nicht ab und meldet keineMinuten", () => {
    for (const minuten of [null, undefined, [], {}, { pflege: false, aerzte: [], sozialdienst: "   ", psychologen: NaN, spezialtherapie: Infinity }]) {
      const r = pruefePpprlWoche({ ...basis, patienten: 10, minuten });
      expect(r.urteil).toBe("grau");
      expect(r.grund).toBe("keineMinuten");
    }
  });

  it("patienten: 0 verursacht keine Division durch 0", () => {
    const r = pruefePpprlWoche({ ...basis, patienten: 0, minuten: { pflege: 0 } });
    for (const z of r.zeilen) {
      expect(z.soll).toBe(0);
      expect(z.quote).toBe(null);
    }
  });

  it("ist an der 90%- und 100%-Schwelle exakt und deterministisch", () => {
    const rw = richtwerte(basis.bereich, basis.art, basis.datum, null).werte;
    const min100 = Object.fromEntries(BERUFSGRUPPEN.map((g) => [g.id, rw[g.id] * 10]));
    const min90 = Object.fromEntries(BERUFSGRUPPEN.map((g) => [g.id, rw[g.id] * 9]));
    expect(pruefePpprlWoche({ ...basis, patienten: 10, minuten: min100 }).urteil).toBe("gruen");
    expect(pruefePpprlWoche({ ...basis, patienten: 10, minuten: min90 }).urteil).toBe("gelb");
    expect(pruefePpprlWoche({ ...basis, patienten: 10, minuten: min90 }))
      .toEqual(pruefePpprlWoche({ ...basis, patienten: 10, minuten: min90 }));
  });
});

describe("src/fahrzeit.js — Randwerte, fehlende/NaN-Felder, Determinismus", () => {
  it("behandelt false, true, [], Leerstring und negative Lenkzeit als nicht bewertbar (grau)", () => {
    for (const lenkzeit of [null, undefined, "", "   ", NaN, Infinity, -Infinity, -60, false, true, []]) {
      const r = pruefeTag({ datum: DATUM, lenkzeit });
      expect(r.urteil, `lenkzeit=${String(lenkzeit)}`).toBe("grau");
    }
  });

  it("lehnt Infinity, Boolean und Nicht-Arrays in unterbrechungen ab", () => {
    expect(pruefeTag({ datum: DATUM, lenkzeit: 300, unterbrechungen: [Infinity] }).urteil).toBe("rot");
    expect(pruefeTag({ datum: DATUM, lenkzeit: 300, unterbrechungen: [true, 44] }).urteil).toBe("rot");
    expect(pruefeTag({ datum: DATUM, lenkzeit: 300, unterbrechungen: "45" }).urteil).toBe("rot");
    expect(pruefeTag({ datum: DATUM, lenkzeit: 300, unterbrechungen: [15, 0, 30] }).urteil).toBe("gruen");
    expect(pruefeTag({ datum: DATUM, lenkzeit: 300, unterbrechungen: [14, 30] }).urteil).toBe("rot");
    expect(pruefeTag({ datum: DATUM, lenkzeit: 300, unterbrechungen: [15, 29] }).urteil).toBe("rot");
  });

  it("prüft exakt 4.5h, 56h und 90h Grenze", () => {
    expect(pruefeTag({ datum: DATUM, lenkzeit: 270, unterbrechungen: [] }).urteil).toBe("gruen");
    expect(pruefeTag({ datum: DATUM, lenkzeit: 271, unterbrechungen: [] }).urteil).toBe("rot");

    const tage = wochentage(DATUM);
    const genau56 = [600, 600, 540, 540, 540, 540].map((lenkzeit, i) => ({ datum: tage[i], lenkzeit, unterbrechungen: [45] }));
    expect(pruefeFahrzeitWoche(genau56).summe).toBe(56 * 60);
    expect(pruefeFahrzeitWoche(genau56).urteil).toBe("gruen");
    expect(pruefeFahrzeitWoche(genau56, 34 * 60).urteil).toBe("gruen");
    expect(pruefeFahrzeitWoche(genau56, 34 * 60 + 1).urteil).toBe("rot");
  });

  it("negativer Tag mindert die Wochensumme nicht; luecken verträgt null-Einträge", () => {
    const tage = wochentage(DATUM);
    const r = pruefeFahrzeitWoche([
      { datum: tage[0], lenkzeit: 540, unterbrechungen: [45] },
      { datum: tage[1], lenkzeit: -300, unterbrechungen: [45] },
    ]);
    expect(r.summe).toBe(540);
    expect(r.erfasst).toBe(1);
    expect(r.fehlend).toBe(1);
    expect(luecken([null, { datum: tage[0], lenkzeit: false }, { datum: tage[1], lenkzeit: 60 }])).toEqual([undefined, tage[0]]);
  });

  it("ist deterministisch", () => {
    const tage = wochentage(DATUM).map((datum) => ({ datum, lenkzeit: 480, unterbrechungen: [15, 30], ruhezeitDavor: 660 }));
    expect(pruefeFahrzeitWoche(tage, 2000)).toEqual(pruefeFahrzeitWoche(tage, 2000));
  });
});

describe("src/regelbaukasten.js — Randwerte, Div-0, NaN und Determinismus", () => {
  it("zeitraum lehnt Infinity, Dezimalzahl, 0 und ungültige Daten ab", () => {
    for (const laenge of [Infinity, -Infinity, NaN, 1.5, 0, -3]) {
      expect(() => zeitraum({ art: "rollierend", einheit: "tage", laenge }, DATUM), `laenge=${laenge}`).toThrow();
    }
    expect(() => zeitraum({ art: "rollierend", einheit: "tage", laenge: 7 }, "2026-02-30")).toThrow();
  });

  it("grenzregel akzeptiert NaN/Leerstring/Boolean/Array nicht als Grenze und meldet NaN/Infinity-Werte als offen", () => {
    for (const bad of [NaN, Infinity, -Infinity, "", "   ", false, true, [], "abc"]) {
      const rBad = R({ typ: "grenzregel", parameter: { groesse: "Std", hoechstens: bad } });
      expect(() => grenzregel(rBad, { wert: 10 }), `hoechstens=${String(bad)}`).toThrow();
      const rBadMin = R({ typ: "grenzregel", parameter: { groesse: "Std", mindestens: bad } });
      expect(() => grenzregel(rBadMin, { wert: 10 }), `mindestens=${String(bad)}`).toThrow();
      const rAus = R({ typ: "grenzregel", parameter: { groesse: "Std", hoechstens: bad, grenzeAus: "betrieb" } });
      expect(grenzregel(rAus, { wert: 10 }).status, `grenzeAus=${String(bad)}`).toBe("offen");
    }

    const rStr = R({ typ: "grenzregel", parameter: { groesse: "Std", hoechstens: "10" } });
    expect(grenzregel(rStr, { wert: 10 }).status).toBe("erfuellt");
    expect(grenzregel(rStr, { wert: 11 }).status).toBe("verletzt");

    const r = R({ typ: "grenzregel", parameter: { groesse: "Std", hoechstens: 0.3 } });
    expect(grenzregel(r, { wert: 0.1 + 0.2 }).status).toBe("erfuellt");
    for (const wert of [NaN, Infinity, -Infinity, null, undefined, "0.2"]) {
      expect(grenzregel(r, { wert }).status, `wert=${String(wert)}`).toBe("offen");
    }
  });

  it("besetzungsregel: quoteMit ohne Personen und verhaeltnis ohne Nenner teilen nie durch 0", () => {
    const rq = R({ typ: "besetzungsregel", parameter: { anforderungen: [{ art: "quoteMit", merkmal: "fach", min: 0.5 }] } });
    expect(besetzungsregel(rq, { personen: [] }).status).toBe("offen");

    const rv = R({ typ: "besetzungsregel", parameter: { anforderungen: [{ art: "verhaeltnis", zaehler: "a", nenner: "b", min: 0.5 }] } });
    expect(besetzungsregel(rv, { personen: [{ id: "p1", merkmale: [] }] }).status).toBe("erfuellt");
  });

  it("paarregel ohne Voraussetzung ist nicht_anwendbar, nie verletzt", () => {
    const rp = R({ typ: "paarregel", parameter: { wenn: "a", dann: "b", min: 1 } });
    expect(paarregel(rp, { personen: [] }).status).toBe("nicht_anwendbar");
  });

  it("verteilungsregel ist schlüsselreihenfolge-unabhängig und filtert NaN/Infinity", () => {
    const r = R({ typ: "verteilungsregel", parameter: { groesse: "Naechte", maxAbweichung: 1 } });
    const a = verteilungsregel(r, { werte: { p2: 2, p1: 1, p3: NaN, p4: Infinity } });
    const b = verteilungsregel(r, { werte: { p4: Infinity, p1: 1, p3: NaN, p2: 2 } });
    expect(a.status).toBe("offen");
    expect(a).toEqual(b);
  });

  it("testlauf auf leerer Liste ist nie grün; wuenscheGeordnet ist deterministisch", () => {
    const r = R({ typ: "grenzregel", parameter: { groesse: "Std", hoechstens: 10 } });
    expect(testlauf(r, []).gruen).toBe(false);

    const w1 = wunschregel(R({ id: "W-B", typ: "wunschregel", parameter: { wunsch: "frei", daten: [DATUM], prioritaet: 2 } }),
      { tage: { [DATUM]: "F" }, von: DATUM, bis: DATUM });
    const w2 = wunschregel(R({ id: "W-A", typ: "wunschregel", parameter: { wunsch: "frei", daten: [DATUM], prioritaet: 2 } }),
      { tage: { [DATUM]: "F" }, von: DATUM, bis: DATUM });
    expect(wuenscheGeordnet([w1, w2]).map((x) => x.regelId)).toEqual(["W-A", "W-B"]);
  });
});

describe("einsatz, gutachten und lage — Randwerte, Div-0 und Determinismus", () => {
  it("einsatzAuswerten lehnt ungültige Zeiten und Pausen sauber ab", () => {
    const s = "2026-09-09T08:00:00Z";
    expect(einsatzAuswerten({ startAm: s, endeAm: s }).fehler).toBe(EINSATZ_FEHLER.ENDE_VOR_BEGINN);
    expect(einsatzAuswerten({ startAm: s, endeAm: "2026-09-09T10:00:00Z", pauseMin: 120 }).fehler).toBe(EINSATZ_FEHLER.PAUSE_UNGUELTIG);
    expect(einsatzAuswerten({ startAm: s, endeAm: "2026-09-09T10:00:00Z", pauseMin: NaN }).fehler).toBe(EINSATZ_FEHLER.PAUSE_UNGUELTIG);
    expect(einsatzAuswerten({ startAm: s, endeAm: "2026-09-09T10:00:00Z", pauseMin: 1.5 }).fehler).toBe(EINSATZ_FEHLER.PAUSE_UNGUELTIG);
    expect(einsatzAuswerten({ startAm: s, endeAm: "2026-09-09T10:00:00Z" }, { zone: "Mars/Olympus" }).fehler).toBe(EINSATZ_FEHLER.ZONE_UNBEKANNT);
  });

  it("einsatzUebersicht verträgt leeren Betrieb deterministisch", () => {
    const m = { personen: [{ id: "p1" }], dienstarten: [], abwesenheiten: [], abweichungen: {}, einstellungen: {} };
    const a = einsatzUebersicht(m, { id: "p1" }, "2026-09");
    const b = einsatzUebersicht(m, { id: "p1" }, "2026-09");
    expect(a.einsaetze).toEqual([]);
    expect(a).toEqual(b);
  });

  it("gutachtenText erkennt leeren Monat und ist deterministisch", () => {
    const m = { personen: [], dienstarten: [], abwesenheiten: [], abweichungen: {}, einspruenge: [], qualifikationen: [], einheiten: [], einstellungen: {} };
    const a = gutachtenText(m, "2026-09", 0);
    const b = gutachtenText(m, "2026-09", 0);
    expect(a.leer).toBe(true);
    expect(a).toEqual(b);
  });

  it("protokollMenge und protokollAuswahl begrenzen Randwerte sauber", () => {
    expect(protokollMenge(NaN)).toBe(100);
    expect(protokollMenge(-5)).toBe(100);
    expect(protokollMenge(0)).toBe(100);
    expect(protokollMenge(999)).toBe(200);
    expect(protokollMenge("12.9")).toBe(12);
    expect(protokollAuswahl(null)).toEqual({ treffer: 0, zeilen: [] });
  });
});

describe("server/funktionen/lage.mjs — tage-Parameter-Randwerte", () => {
  const WIRT = "pruef.invalid";
  let wurzel, lage, token;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-19-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    lage = (await import("../server/funktionen/lage.mjs")).default;
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    token = (await sitzungAnlegen({ bestand: "raum-s24-19", name: "b", rolle: "betreiber", person: null, betrieb: 0, mandantId: null }, 600000)).token;
  }, 120000);

  afterAll(async () => {
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("normalisiert ungültige, negative, 0- und zu große tage-Werte auf [1, 30] bzw. Vorgabe 7", async () => {
    const ruf = async (q) => {
      const r = await lage(new Request(`http://${WIRT}/lage${q}`, { headers: { host: WIRT, authorization: `Bearer ${token}` } }));
      return { status: r.status, ...(await r.json()) };
    };
    expect((await ruf("?tage=abc")).tage).toBe(7);
    expect((await ruf("?tage=-5")).tage).toBe(7);
    expect((await ruf("?tage=0")).tage).toBe(7);
    expect((await ruf("?tage=999")).tage).toBe(30);
    expect((await ruf("?tage=2.9")).tage).toBe(2);
  });
});
