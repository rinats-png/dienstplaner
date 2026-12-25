/* ==========================================================================
   P27-W05 / PB-35 — Härtung regelbaukasten-erweitert.mjs & UI-Hilfen

   Prüft:
     1. Randwert- und Fail-Closed-Härtung in server/lib/regelbaukasten-erweitert.mjs
        (kein stilles Umwandeln von null/""/Boolean/Array in 0 oder 1,
        wert: null bleibt strikt unbestimmt, ungültige Parameter werfen,
        ungültige Zeiträume/Optionen in wochenendZaehlregel werden nie grün).
     2. src/lib/branchenregelwerk-ui-hilfen.js:
        - vollstaendigkeitZusammenfassen (Tarifvorlagen, fail-closed <= 99 % bei offenen Punkten)
        - konflikteGruppieren (deterministisch, ohne Verlust unbekannter Einträge)
        - fehlendeFelderWarnungen (Tarifvorlagen & alle 8 Regelarten, wert: null)
        - sichereSchemaVorschau (ohne DOM/React, begrenzt, bereinigt, JSON-sicher)
        - keinerlei erfundene Tarif-/Rechtswerte, keine Mutation von Eingaben.
   Alle Daten sind synthetisch.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  musterregel,
  blockregel,
  verteilungsregel,
  wunschregel,
  wuenscheGeordnet,
  wochenendEreignisse,
  wochenendZaehlregel,
  testlauf,
  pruefeRegel,
} from "../server/lib/regelbaukasten-erweitert.mjs";
import {
  TARIFVORLAGEN_GERUESTE,
  TARIFVORLAGEN_REGIONAL_ENTWUERFE,
  UNBESTIMMT_WERT_LABEL,
  tarifMandantZustandNeu,
  tarifMandantEntwurfAnlegen,
  tarifMandantBearbeiten,
  tarifvorlageOffenePunkte,
} from "../server/lib/tarifvorlagen.mjs";
import {
  vollstaendigkeitZusammenfassen,
  konflikteGruppieren,
  fehlendeFelderWarnungen,
  sichereSchemaVorschau,
} from "../src/lib/branchenregelwerk-ui-hilfen.js";

const HEUTE = "2026-12-23";
const MO = "2026-03-02";
const SO = "2026-03-08";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const R = (o) => ({
  id: "PB35-TEST-01",
  typ: "musterregel",
  bezeichnung: "PB35 Testregel",
  ebene: "betrieb",
  quelle: null,
  fundstelle: null,
  gueltigAb: null,
  gueltigBis: null,
  pruefstatus: "verified",
  geprueftAm: HEUTE,
  regelstand: "2026.12",
  scope: { branche: null, bundesland: null, beschaeftigungsmodell: null },
  hoechsteStufe: "achtung",
  folge: null,
  parameter: {},
  ...o,
});

const tiefEinfrieren = (o) => {
  if (o && typeof o === "object") {
    Object.values(o).forEach(tiefEinfrieren);
    Object.freeze(o);
  }
  return o;
};

const SYN_EINSTELLUNG = { wochenstunden: 38, urlaubsanspruch: 30, ruhezeit: 11, maxTagesstunden: 10, ausgleichWochen: 12, nachtVon: "22:00", nachtBis: "06:00" };
const SYN_PAUSE = { ab6h: 30, ab9h: 45 };
const beleg = (extra = {}) => ({
  quelle: "Synthetische Testquelle",
  fundstelle: "Testfundstelle § 1",
  quellenUrl: "https://example.org/test.pdf",
  gueltigAb: "2026-01-01",
  gueltigBis: null,
  geprueftAm: HEUTE,
  begruendung: "Synthetischer Testbeleg für PB-35.",
  durch: "tester-w05",
  am: "2026-12-23T10:00:00.000Z",
  ...extra,
});

function angabenFuer(vorlage, punkt) {
  const { bereich, schluessel } = punkt.korrektur;
  if (bereich === "geltung") return beleg({ bereich, schluessel, wert: "Testgebiet" });
  if (bereich === "einstellungenVorlage") return beleg({ bereich, schluessel, wert: vorlage.einstellungenVorlage[schluessel] ?? SYN_EINSTELLUNG[schluessel] });
  if (bereich === "pausenVorlage") return beleg({ bereich, schluessel, wert: vorlage.pausenVorlage[schluessel] ?? SYN_PAUSE[schluessel] });
  if (bereich === "zuschlagssaetze") {
    const z = vorlage.zuschlagssaetze.find((x) => (x.id ?? x.art) === schluessel);
    return typeof z.wert === "number"
      ? beleg({ bereich, schluessel })
      : beleg({ bereich, schluessel, berechnungsart: "prozent", wert: 20, aktiv: true });
  }
  if (bereich === "bereitschaftsVorlage") {
    const b = vorlage.bereitschaftsVorlage.find((x) => x.stufe === schluessel);
    return beleg({ bereich, schluessel, wert: typeof b.faktor === "number" ? b.faktor : 0.25 });
  }
  if (bereich === "entgeltrunde") return beleg({ bereich, schluessel, wert: schluessel === "prozent" ? 3 : (schluessel === "wirksamAb" ? "2026-09-01" : undefined) });
  return beleg({ bereich, schluessel });
}

function vorstufeBefuellt(basis) {
  let zustand = tarifMandantEntwurfAnlegen(tarifMandantZustandNeu(), basis, { id: "pb35-kopie", durch: "tester-w05", am: "2026-12-23T09:00:00.000Z" }, { heute: HEUTE }).zustand;
  for (let i = 0; i < 100; i += 1) {
    const v = zustand.vorlagen["pb35-kopie"].vorlage;
    const punkt = tarifvorlageOffenePunkte(v, { heute: HEUTE }).find((p) => p.bereich !== "freigabe");
    if (!punkt) break;
    const r = tarifMandantBearbeiten(zustand, "pb35-kopie", "parameter", angabenFuer(v, punkt), { heute: HEUTE });
    expect(r.ok, `${punkt.bereich}.${punkt.schluessel}: ${r.grund}`).toBe(true);
    zustand = r.zustand;
  }
  return zustand;
}

describe("regelbaukasten-erweitert.mjs — Härtung gegen stille Umwandlung & Randwerte", () => {
  it("verteilungsregel lehnt null, Leerstring, Boolean, Array und Whitespace-groesse ab (kein stilles 0/1)", () => {
    for (const bad of [null, "", "   ", false, true, [], [1], "1", NaN, Infinity, -0.1]) {
      expect(() => verteilungsregel(R({ typ: "verteilungsregel", parameter: { groesse: "Nächte", maxAbweichung: bad } }), { werte: { a: 0, b: 0 } }), String(bad)).toThrow(/unvollständige Parameter/);
    }
    expect(() => verteilungsregel(R({ typ: "verteilungsregel", parameter: { groesse: "   ", maxAbweichung: 1 } }), { werte: { a: 0, b: 1 } })).toThrow(/unvollständige Parameter/);
  });

  it("verteilungsregel bewahrt wert: null in Eingabewerten als offen, nie als 0", () => {
    const r = R({ typ: "verteilungsregel", parameter: { groesse: "Nächte", maxAbweichung: 1 } });
    const e = verteilungsregel(r, { werte: { a: 1, b: 2, c: null } });
    expect(e.status).toBe("offen");
    expect(e.fakten.unbekannt).toBe(1);
    expect(e.fakten.min).toBe(1);
    expect(e.fakten.max).toBe(2);
  });

  it("musterregel lehnt null/Boolean/Text/Array für abstandTage, max, danachFrei, frei und Whitespace-Klassen ab", () => {
    for (const bad of [null, "", "1", true, false, [1], 0, 1.5]) {
      expect(() => musterregel(R({ parameter: { art: "verbotenFolge", von: ["N"], dann: ["F"], abstandTage: bad } }), { tage: {}, von: MO, bis: SO }), String(bad)).toThrow(/abstandTage/);
    }
    for (const bad of [null, "", "2", true, false, [2], 0, 2.5]) {
      expect(() => musterregel(R({ parameter: { art: "hoechstensFolge", klassen: ["N"], max: bad } }), { tage: {}, von: MO, bis: SO }), String(bad)).toThrow(/max\/danachFrei/);
    }
    for (const bad of [null, "", "0", true, false, [0], -1, 0.5]) {
      expect(() => musterregel(R({ parameter: { art: "hoechstensFolge", klassen: ["N"], max: 2, danachFrei: bad } }), { tage: {}, von: MO, bis: SO }), String(bad)).toThrow(/max\/danachFrei/);
    }
    for (const badFrei of [null, "", "   ", 1]) {
      expect(() => musterregel(R({ parameter: { art: "hoechstensFolge", klassen: ["N"], max: 2, frei: badFrei } }), { tage: {}, von: MO, bis: SO }), String(badFrei)).toThrow(/frei/);
    }
    expect(() => musterregel(R({ parameter: { art: "verbotenFolge", von: ["   "], dann: ["F"] } }), { tage: {}, von: MO, bis: SO })).toThrow(/von/);
    expect(() => musterregel(R({ parameter: { art: "montagFrei", klassen: ["N", " Frei "] } }), { tage: {}, von: MO, bis: SO })).toThrow(/klassen/);
  });

  it("musterregel behandelt Whitespace, null und Arrays als unbekannt (offen) und bewahrt parameter.wert: null", () => {
    const r = R({ parameter: { art: "verbotenFolge", von: ["N"], dann: ["F"], wert: null } });
    expect(musterregel(r, { tage: { [MO]: "N", "2026-03-03": "   " }, von: MO, bis: "2026-03-03" }).status).toBe("offen");
    expect(musterregel(r, { tage: { [MO]: "N", "2026-03-03": null }, von: MO, bis: "2026-03-03" }).status).toBe("offen");
    expect(musterregel(r, { tage: ["N", "F"], von: MO, bis: "2026-03-03" }).status).toBe("offen");
    expect(r.parameter.wert).toBeNull();
  });

  it("blockregel weist ungültige gruppen (Array, Primitive, null/Leerwerte) und frei zurück", () => {
    expect(() => blockregel(R({ typ: "blockregel", parameter: { wochentage: [5, 6], gruppen: ["tag"] } }), { tage: {}, von: MO, bis: SO })).toThrow(/gruppen/);
    expect(() => blockregel(R({ typ: "blockregel", parameter: { wochentage: [5, 6], gruppen: "tag" } }), { tage: {}, von: MO, bis: SO })).toThrow(/gruppen/);
    expect(() => blockregel(R({ typ: "blockregel", parameter: { wochentage: [5, 6], gruppen: { F: null, S: null } } }), { tage: {}, von: MO, bis: SO })).toThrow(/gruppen/);
    expect(() => blockregel(R({ typ: "blockregel", parameter: { wochentage: [5, 6], gruppen: { F: "   " } } }), { tage: {}, von: MO, bis: SO })).toThrow(/gruppen/);
    expect(() => blockregel(R({ typ: "blockregel", parameter: { wochentage: [5, 6], frei: "" } }), { tage: {}, von: MO, bis: SO })).toThrow(/frei/);
  });

  it("wunschregel lehnt ungültige prioritaet und stille Misch-Invalidität bei wochentage/daten ab", () => {
    for (const bad of [null, "", "1", true, false, [2], 0, 6, 1.5]) {
      expect(() => wunschregel(R({ typ: "wunschregel", parameter: { wunsch: "frei", wochentage: [1], prioritaet: bad } }), { tage: {}, von: MO, bis: SO }), String(bad)).toThrow(/prioritaet/);
    }
    expect(() => wunschregel(R({ typ: "wunschregel", parameter: { wunsch: "frei", wochentage: [1, 9], daten: [MO] } }), { tage: {}, von: MO, bis: SO })).toThrow(/wochentage/);
    expect(() => wunschregel(R({ typ: "wunschregel", parameter: { wunsch: "frei", wochentage: [1], daten: ["2026-02-30"] } }), { tage: {}, von: MO, bis: SO })).toThrow(/daten/);
    expect(() => wunschregel(R({ typ: "wunschregel", parameter: { wunsch: "frei", wochentage: "1" } }), { tage: {}, von: MO, bis: SO })).toThrow(/wochentage/);
  });

  it("kopf/ohnePersonenbewertung/pruefeRegel/testlauf/wuenscheGeordnet weisen defekte Eingaben sauber ab", () => {
    expect(() => musterregel(R({ parameter: "kaputt" }), { von: MO, bis: SO })).toThrow(/parameter/);
    expect(() => musterregel(R({ parameter: [] }), { von: MO, bis: SO })).toThrow(/parameter/);
    const zyklisch = {};
    zyklisch.selbst = zyklisch;
    expect(() => musterregel(R({ parameter: zyklisch }), { von: MO, bis: SO })).toThrow(/parameter/);
    expect(() => pruefeRegel([], {})).toThrow(/nicht im Register/);
    expect(() => pruefeRegel(42, {})).toThrow(/nicht im Register/);
    expect(() => testlauf(R({ typ: "blockregel", parameter: { wochentage: [5, 6] } }), [null])).toThrow(/Ungültiger Fall/);
    expect(wuenscheGeordnet(null)).toEqual([]);
    expect(wuenscheGeordnet([
      { regelId: "b", status: "erfuellt", fakten: { prioritaet: 99 } },
      { regelId: "a", status: "verletzt", fakten: { prioritaet: 3 } },
      null,
    ]).map((x) => (x ? x.regelId : null))).toEqual(["a", "b", null]);
  });

  it("wochenendEreignisse und wochenendZaehlregel sind fail-closed bei null-opt, ungültigem Zeitraum und ungültigen wochentage", () => {
    const zMax = R({
      id: "WE-MAX",
      typ: "zaehlregel",
      parameter: { ereignis: "WE", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 2 },
    });
    expect(wochenendEreignisse({}, MO, SO, null).vollstaendig).toBe(false);
    expect(wochenendEreignisse({ "2026-03-07": "frei", "2026-03-08": "frei" }, MO, SO, null)).toMatchObject({
      frei: ["2026-03-07"],
      vollstaendig: true,
    });
    expect(wochenendEreignisse({}, MO, SO, { wochentage: [5, 9] }).vollstaendig).toBe(false);
    expect(wochenendEreignisse({}, MO, SO, { wochentage: [5, 5] }).vollstaendig).toBe(false);
    expect(wochenendEreignisse({}, MO, SO, { frei: "   " }).vollstaendig).toBe(false);
    expect(wochenendZaehlregel(zMax, "frei", { tage: {}, stichtag: MO }).status).toBe("offen");
    expect(wochenendZaehlregel(zMax, "frei", { tage: {}, von: "ungueltig", bis: SO, stichtag: MO }).status).toBe("offen");
    expect(wochenendZaehlregel(zMax, "frei", { tage: {}, von: MO, bis: SO, stichtag: MO, wochentage: [5, 9] }).status).toBe("offen");
    // Inaktive Regel bleibt nicht_anwendbar trotz fehlendem Zeitraum.
    expect(wochenendZaehlregel({ ...zMax, pruefstatus: "watchlist" }, "frei", { tage: {}, stichtag: MO }).status).toBe("nicht_anwendbar");
  });
});

describe("branchenregelwerk-ui-hilfen.js — reine Modulprüfung (kein React/DOM)", () => {
  it("hat keinerlei React-, DOM- oder Node-Abhängigkeit im Quelltext", () => {
    const quelle = readFileSync(path.join(WURZEL, "src/lib/branchenregelwerk-ui-hilfen.js"), "utf8");
    expect(quelle).not.toMatch(/from\s+["']react|from\s+["']node:|document\.|window\.|HTMLElement/);
  });

  it("vollstaendigkeitZusammenfassen: Gerüste unvollständig, Vorstufe bereit_zur_freigabe (<= 99 %), Freigabe 100 %", () => {
    for (const geruest of [...TARIFVORLAGEN_GERUESTE, ...TARIFVORLAGEN_REGIONAL_ENTWUERFE]) {
      const s = vollstaendigkeitZusammenfassen(geruest, { heute: HEUTE });
      expect(s.vollstaendig, geruest.id).toBe(false);
      expect(s.status, geruest.id).toBe("unvollstaendig");
      expect(s.prozent, geruest.id).toBeLessThanOrEqual(99);
      expect(s.werteOffen + s.belegeOffen, geruest.id).toBeGreaterThan(0);
      expect(s.bereiche.length, geruest.id).toBeGreaterThan(0);
    }

    const vorstufeZ = vorstufeBefuellt(TARIFVORLAGEN_REGIONAL_ENTWUERFE[0]);
    const vorstufe = vorstufeZ.vorlagen["pb35-kopie"].vorlage;
    const bereit = vollstaendigkeitZusammenfassen(vorstufe, { heute: HEUTE });
    expect(bereit.status).toBe("bereit_zur_freigabe");
    expect(bereit.bereitZurFreigabe).toBe(true);
    expect(bereit.vollstaendig).toBe(false);
    expect(bereit.freigabenOffen).toBe(1);
    expect(bereit.prozent).toBeLessThanOrEqual(99);

    const frei = tarifMandantBearbeiten(vorstufeZ, "pb35-kopie", "freigeben", beleg({ erledigteFreigaben: vorstufe.offeneFreigaben }), { heute: HEUTE });
    expect(frei.ok).toBe(true);
    const fertig = vollstaendigkeitZusammenfassen(frei.zustand.vorlagen["pb35-kopie"].vorlage, { heute: HEUTE });
    expect(fertig.status).toBe("vollstaendig");
    expect(fertig.vollstaendig).toBe(true);
    expect(fertig.prozent).toBe(100);
    expect(fertig.offen).toBe(0);
    expect(fertig.erledigt).toBe(fertig.gesamt);

    expect(vollstaendigkeitZusammenfassen(null)).toMatchObject({ status: "ungueltig", vollstaendig: false, prozent: 0, ungueltig: 1 });
  });

  it("konflikteGruppieren: deterministisch, ohne Verlust, bewahrt wert: null und zählt ungültige Einträge", () => {
    const eingabe = [
      { ids: ["r2", "r1", "r1"], ursache: "Blockregel widerspricht Folge", nachgebend: "r2", wert: null },
      { ids: ["r3"], ursache: "ArbZG Ruhezeit unterschritten", schwere: "kritisch" },
      { ids: ["r4"], ursache: "Sonderfall ohne Kategorie", schwere: "unbekannt" },
      { ids: ["r5"], ursache: "Freiklasse weicht ab", kategorie: "freiklasse", stufe: "hinweis" },
      null,
    ];
    const eingefroren = tiefEinfrieren(structuredClone(eingabe));
    const a = konflikteGruppieren(eingefroren);
    const b = konflikteGruppieren([...eingabe].reverse());
    expect(a).toEqual(b);
    expect(a.gesamt).toBe(4);
    expect(a.kritisch).toBe(1);
    expect(a.ungueltig).toBe(1);
    expect(a.gruppen[0].schluessel).toBe("recht");
    const muster = a.gruppen.find((g) => g.schluessel === "muster");
    expect(muster.eintraege[0].regelIds).toEqual(["r1", "r2"]);
    expect(muster.eintraege[0].wert).toBeNull();
    expect(a.gruppen.find((g) => g.schluessel === "sonstige").eintraege[0].schwere).toBe("offen");
    expect(konflikteGruppieren(null)).toEqual({ gesamt: 0, kritisch: 0, gruppen: [], ungueltig: 0 });
    expect(konflikteGruppieren("falsch")).toEqual({ gesamt: 0, kritisch: 0, gruppen: [], ungueltig: 1 });
  });

  it("fehlendeFelderWarnungen: meldet offene Tarifwerte und Regelparameter ohne erfundene Werte", () => {
    const geruest = TARIFVORLAGEN_GERUESTE[0];
    const vorher = JSON.stringify(geruest);
    const tw = fehlendeFelderWarnungen(geruest, { heute: HEUTE });
    expect(JSON.stringify(geruest)).toBe(vorher);
    expect(tw.some((w) => w.code === "WERT_OFFEN" && w.wert === null && w.hinweis.includes(UNBESTIMMT_WERT_LABEL))).toBe(true);
    expect(tw.some((w) => w.code === "FREIGABE_OFFEN")).toBe(true);

    const vw = fehlendeFelderWarnungen(R({ typ: "verteilungsregel", parameter: { groesse: "Nächte", maxAbweichung: null, wert: null } }));
    expect(vw.some((w) => w.schluessel === "maxAbweichung" && w.code === "WERT_OFFEN" && w.wert === null)).toBe(true);
    expect(vw.some((w) => w.schluessel === "wert" && w.code === "WERT_OFFEN" && w.wert === null)).toBe(true);

    const gw = fehlendeFelderWarnungen(R({ typ: "grenzregel", parameter: { groesse: "Std", grenzeAus: "betrieb.max" } }));
    expect(gw.some((w) => w.schluessel === "grenzeAus" && w.schwere === "hinweis" && w.wert === null)).toBe(true);

    const mw = fehlendeFelderWarnungen(R({ typ: "musterregel", parameter: { art: "montagFrei", klassen: ["frei"] } }));
    expect(mw.some((w) => w.code === "WERT_UNGUELTIG" && w.schluessel === "klassen")).toBe(true);

    const bw = fehlendeFelderWarnungen(R({ typ: "blockregel", parameter: { wochentage: [5], gruppen: { F: "" } } }));
    expect(bw.some((w) => w.schluessel === "wochentage")).toBe(true);
    expect(bw.some((w) => w.schluessel === "gruppen")).toBe(true);

    const ww = fehlendeFelderWarnungen(R({ typ: "wunschregel", parameter: { wunsch: "dienstart", wochentage: [1, 8], daten: ["2026-02-30"], prioritaet: null } }));
    expect(ww.some((w) => w.schluessel === "klassen")).toBe(true);
    expect(ww.some((w) => w.schluessel === "wochentage")).toBe(true);
    expect(ww.some((w) => w.schluessel === "daten")).toBe(true);
    expect(ww.some((w) => w.schluessel === "prioritaet" && w.wert === null)).toBe(true);

    const zw = fehlendeFelderWarnungen({ id: "", typ: "zaehlregel", pruefstatus: "verified", parameter: { grenze: null } });
    expect(zw.some((w) => w.bereich === "provenienz" && w.schluessel === "quelle")).toBe(true);
    expect(zw.some((w) => w.schluessel === "grenze" && w.code === "WERT_OFFEN" && w.wert === null)).toBe(true);

    expect(fehlendeFelderWarnungen(null)[0].code).toBe("EINTRAG_UNGUELTIG");
    expect(fehlendeFelderWarnungen({ id: "x", typ: "unbekannt" })[0].code).toBe("FELD_FEHLT");
  });

  it("sichereSchemaVorschau: bewahrt wert: null, entfernt gefährliche/sensible Schlüssel, begrenzt Tiefe/Zyklen/Listen", () => {
    const roh = {
      id: "RULE-PREVIEW-1",
      typ: "grenzregel",
      bezeichnung: "Vorschau-Test",
      pruefstatus: "provisional",
      apiKey: "nur-synthetischer-platzhalter",
      accessToken: "synthetisch-token",
      schluessel: "darf-bleiben",
      zahlInf: Infinity,
      big: 123n,
      fn: () => "nie",
      lang: "x".repeat(400),
      liste: Array.from({ length: 40 }, (_, i) => i),
      datum: new Date("2026-12-23T12:00:00.000Z"),
      parameter: { groesse: "Stunden", wert: null },
      tiefe: { a: { b: { c: { d: { e: { f: "tief" } } } } } },
    };
    Object.defineProperty(roh, "constructor", { value: { polluted: true }, enumerable: true });
    roh.zyklus = roh;

    const p = sichereSchemaVorschau(roh, { heute: HEUTE, maxTiefe: 4, maxEintraege: 5, maxTextLaenge: 50 });
    expect(p.ok).toBe(true);
    expect(p.art).toBe("regel");
    expect(p.pruefstatus).toBe("vorlaeufig");
    expect(p.offeneWerteAnzahl).toBe(1);
    expect(p.gekuerzt).toBe(true);
    expect(p.vorschau.apiKey).toBe("[entfernt]");
    expect(p.vorschau.accessToken).toBe("[entfernt]");
    expect(p.vorschau.schluessel).toBe("darf-bleiben");
    expect(p.vorschau.zahlInf).toBeNull();
    expect(p.vorschau.big).toBe("123");
    expect(p.vorschau.fn).toBeUndefined();
    expect(p.vorschau.parameter.wert).toBeNull();
    expect(p.vorschau.liste).toHaveLength(5);
    expect(p.vorschau.datum).toBe("2026-12-23T12:00:00.000Z");
    expect(p.vorschau.zyklus).toBe("[Zirkulaerer Verweis]");
    expect(Object.prototype.hasOwnProperty.call(p.vorschau, "constructor")).toBe(false);
    expect(() => JSON.stringify(p)).not.toThrow();
    expect(p.felder.some((f) => f.pfad === "parameter.wert" && f.wert === null && f.offen === true && f.anzeige === UNBESTIMMT_WERT_LABEL)).toBe(true);

    const tv = sichereSchemaVorschau(TARIFVORLAGEN_GERUESTE[0], { heute: HEUTE });
    expect(tv.art).toBe("tarifvorlage");
    expect(tv.offeneWerteAnzahl).toBeGreaterThan(0);
    expect(tv.pruefstatus).toBe("vorlaeufig");

    expect(sichereSchemaVorschau(null)).toMatchObject({ ok: false, art: "unbekannt", vorschau: null });
  });
});
