/* ==========================================================================
   MODUL BEREITSCHAFTSDIENST — OPT-OUT (§ 7 Abs. 2a, Abs. 7 ArbZG)

   Prüft:
     1. E-3/Registry-Vertrag: hoechstArbeitszeitStunden bleibt 48 h,
        optOutHoechstArbeitszeitStunden verlangt Grundlage und max. 60 h.
     2. Fail-closed ohne schriftliche Einwilligung / ohne Betriebsgrundlage.
     3. Individuelle Wirkung: 56 h nur für p1 mit gültigem Opt-out; p2 ohne
        Einwilligung bleibt bei 48 h; > 56 h meldet Verstoß mit § 7 Abs. 2a.
     4. Widerruf: 6 Monate Widerrufsfrist (§ 7 Abs. 7 ArbZG), Monatsende-
        Klemmung, Rückfall auf 48 h ab Folgetag nach Ablauf bzw. früherem wirksamBis.
     5. Ausgleichszeitraum (Wochen & volle Kalendermonate): Einwilligung muss
        das gesamte Fenster abdecken, sonst Rückfall auf 48 h.
     6. Schreibweg bereitschaftZusammen weist fehlerhafte Einträge ab.
     7. Datenschutz sicht.mjs: eigene Person lesend (nicht in SELBST_FELDER),
        fremde Beschäftigte & Betriebsrat ohne bereitschaftOptOut.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  OPT_OUT_WIDERRUFSFRIST_MONATE,
  OPT_OUT_MAX_STUNDEN,
  addKalenderMonate,
  pruefeBereitschaftOptOut,
  optOutWirksamAm,
  bereitschaftWochenBefunde,
  bereitschaftZusammen,
} from "../server/lib/modul-bereitschaftsdienst.mjs";
import { BRANCHENMODULE, modulVon, pruefeModulEinstellung } from "../server/lib/branchenmodule.mjs";
import { PERSONENFELDER, bestandSicht } from "../server/lib/sicht.mjs";
import { readFileSync } from "node:fs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { BranchenModule } from "../src/module/kern.jsx";

const TV_48 = { art: "tarifvertrag", bezeichnung: "TV Klinik Test", fundstelle: "§ 7 Abs. 1", gueltigVon: "2026-01-01", gueltigBis: "2027-12-31" };
const TV_OPT = { art: "tarifvertrag", bezeichnung: "TV Klinik Opt-out", fundstelle: "§ 7 Abs. 2a", gueltigVon: "2026-01-01", gueltigBis: "2027-12-31" };
const STUFEN = [{ id: "B", name: "Bereitschaft", art: "bereitschaft", faktor: 0.25, quelle: "TV Test" }];
const AKTIV = BRANCHENMODULE.map((x) => (x.id === "bereitschaftsdienst" ? { ...x, status: "vorlaeufig" } : x));

const dienst = () => ({ stufe: "B", beginn: "00:00", ende: "18:00" }); // 18 h Bereitschaft je Tag

const baueBetrieb = ({ optOutStunden = 56, optOutGrundlage = TV_OPT, ausgleichsWochen = 1, ausgleichsKalendermonate = 0, personen = [], bereitschaft = {} } = {}) => {
  const parameter = {
    hoechstArbeitszeitStunden: 48,
    ...(optOutStunden !== undefined ? { optOutHoechstArbeitszeitStunden: optOutStunden } : {}),
    ...(ausgleichsWochen > 1 ? { ausgleichsWochen } : {}),
    ...(ausgleichsKalendermonate > 0 ? { ausgleichsKalendermonate } : {}),
  };
  const grundlagen = {
    hoechstArbeitszeitStunden: TV_48,
    ...(optOutStunden && optOutGrundlage ? { optOutHoechstArbeitszeitStunden: optOutGrundlage } : {}),
    ...(ausgleichsWochen > 1 ? { ausgleichsWochen: TV_48 } : {}),
    ...(ausgleichsKalendermonate > 0 ? { ausgleichsKalendermonate: TV_48 } : {}),
  };
  return {
    id: "m1",
    pakete: ["klinik"],
    personen,
    bereitschaftStufen: STUFEN,
    bereitschaft,
    einstellungen: { branchenmodule: { bereitschaftsdienst: { an: true, parameter, grundlagen } } },
  };
};

describe("Registry & E-3-Vertrag für Opt-out (§ 7 Abs. 2a ArbZG)", () => {
  it("hoechstArbeitszeitStunden bleibt 48 h; optOutHoechstArbeitszeitStunden verlangt Grundlage und max. 60 h", () => {
    const mod = modulVon("bereitschaftsdienst");
    expect(mod.parameter.hoechstArbeitszeitStunden.grundlage.gesetzMax).toBe(48);
    expect(mod.parameter.optOutHoechstArbeitszeitStunden).toMatchObject({ standard: 0, min: 0, max: 60 });
    expect(mod.parameter.optOutHoechstArbeitszeitStunden.grundlage.gesetzMax).toBe(60);
    expect(OPT_OUT_WIDERRUFSFRIST_MONATE).toBe(6);
    expect(OPT_OUT_MAX_STUNDEN).toBe(60);
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { hoechstArbeitszeitStunden: 48.5 }, grundlagen: { hoechstArbeitszeitStunden: TV_48 } })).toMatch(/48/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { optOutHoechstArbeitszeitStunden: 0 } })).toBeNull();
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { optOutHoechstArbeitszeitStunden: 56 } })).toMatch(/Grundlage/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { optOutHoechstArbeitszeitStunden: 60 }, grundlagen: { optOutHoechstArbeitszeitStunden: TV_OPT } })).toBeNull();
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, parameter: { optOutHoechstArbeitszeitStunden: 60.5 }, grundlagen: { optOutHoechstArbeitszeitStunden: TV_OPT } })).toMatch(/60/);
  });
});

describe("Einwilligungsprüfung & Widerrufsfrist (§ 7 Abs. 7 ArbZG)", () => {
  it("addKalenderMonate klemmt Monatsenden korrekt (UTC)", () => {
    expect(addKalenderMonate("2026-08-31", 6)).toBe("2027-02-28");
    expect(addKalenderMonate("2026-01-15", 6)).toBe("2026-07-15");
    expect(addKalenderMonate("2027-08-31", 6)).toBe("2028-02-29");
  });

  it("pruefeBereitschaftOptOut ist freitextfrei und fail-closed", () => {
    expect(pruefeBereitschaftOptOut(undefined)).toBeNull();
    expect(pruefeBereitschaftOptOut(null)).toBeNull();
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: true, seit: "2026-01-01" })).toBeNull();
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: true, seit: "2026-01-01", widerrufenAm: "2026-03-01", wirksamBis: null })).toBeNull();
    expect(pruefeBereitschaftOptOut({ erteilt: false })).toBeNull();
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: false, seit: "2026-01-01" })).toMatch(/schriftlich/);
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: true, seit: "2026-02-30" })).toMatch(/seit/);
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: true, seit: "2026-01-01", grundlage: "Freitext" })).toMatch(/unbekannte Felder/);
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: true, seit: "2026-05-01", widerrufenAm: "2026-04-01" })).toMatch(/vor/);
    expect(pruefeBereitschaftOptOut({ erteilt: true, schriftlich: true, seit: "2026-05-01", wirksamBis: "2026-04-01" })).toMatch(/vor/);
  });

  it("optOutWirksamAm beachtet Schriftlichkeit, Beginn, 6-Monats-Widerrufsfrist und kürzere Befristung", () => {
    expect(optOutWirksamAm({ id: "p1" }, "2026-06-01")).toMatchObject({ wirksam: false, grund: "keine_einwilligung" });
    expect(optOutWirksamAm({ id: "p1", bereitschaftOptOut: { erteilt: true, schriftlich: false, seit: "2026-01-01" } }, "2026-06-01")).toMatchObject({ wirksam: false });
    const widerrufen = { id: "p1", bereitschaftOptOut: { erteilt: true, schriftlich: true, seit: "2026-01-01", widerrufenAm: "2026-03-01" } };
    expect(optOutWirksamAm(widerrufen, "2025-12-31")).toMatchObject({ wirksam: false, grund: "noch_nicht_gueltig" });
    expect(optOutWirksamAm(widerrufen, "2026-02-28")).toMatchObject({ wirksam: true, grund: "aktiv" });
    expect(optOutWirksamAm(widerrufen, "2026-09-01")).toMatchObject({ wirksam: true, grund: "widerrufen_in_frist", endetAm: "2026-09-01" });
    expect(optOutWirksamAm(widerrufen, "2026-09-02")).toMatchObject({ wirksam: false, grund: "widerrufen_abgelaufen", endetAm: "2026-09-01" });

    const befristet = { id: "p1", bereitschaftOptOut: { erteilt: true, schriftlich: true, seit: "2026-01-01", widerrufenAm: "2026-03-01", wirksamBis: "2026-06-30" } };
    expect(optOutWirksamAm(befristet, "2026-06-30")).toMatchObject({ wirksam: true, endetAm: "2026-06-30" });
    expect(optOutWirksamAm(befristet, "2026-07-01")).toMatchObject({ wirksam: false, grund: "befristung_abgelaufen", endetAm: "2026-06-30" });
  });
});

describe("Wochen-, Ausgleichs- und Kalendermonatsprüfung mit Opt-out", () => {
  it("p1 (54 h) mit Opt-out 56 h: kein Befund; p2 ohne Opt-out: Verstoß > 48 h; ohne Betriebsgrundlage: 48 h greift für beide", () => {
    const woche = {
      "p1|2026-11-02": dienst(), "p1|2026-11-03": dienst(), "p1|2026-11-04": dienst(), // 54 h
      "p2|2026-11-02": dienst(), "p2|2026-11-03": dienst(), "p2|2026-11-04": dienst(), // 54 h
    };
    const personen = [
      { id: "p1", bereitschaftOptOut: { erteilt: true, schriftlich: true, seit: "2026-01-01" } },
      { id: "p2" },
    ];
    const m = baueBetrieb({ optOutStunden: 56, personen, bereitschaft: woche });
    const bef = bereitschaftWochenBefunde(m, { module: AKTIV });
    expect(bef.filter((x) => x.personId === "p1")).toEqual([]);
    expect(bef.filter((x) => x.personId === "p2")).toHaveLength(1);
    expect(bef.find((x) => x.personId === "p2")).toMatchObject({ zustand: "verletzt", grenze: 48 });

    // Ohne gültige Betriebsgrundlage greift 48 h fail-closed auch für p1
    const mOhneGrundlage = baueBetrieb({ optOutStunden: 56, optOutGrundlage: null, personen, bereitschaft: woche });
    const befOhne = bereitschaftWochenBefunde(mOhneGrundlage, { module: AKTIV });
    expect(befOhne.filter((x) => x.personId === "p1")).toHaveLength(1);
    expect(befOhne.find((x) => x.personId === "p1")).toMatchObject({ zustand: "verletzt", grenze: 48 });
  });

  it("58 h mit Opt-out 56 h meldet Verstoß mit optOutAktiv: true und § 7 Abs. 2a ArbZG", () => {
    const personen = [{ id: "p1", bereitschaftOptOut: { erteilt: true, schriftlich: true, seit: "2026-01-01" } }];
    const m = baueBetrieb({
      optOutStunden: 56,
      personen,
      bereitschaft: { "p1|2026-11-02": dienst(), "p1|2026-11-03": dienst(), "p1|2026-11-04": dienst(), "p1|2026-11-05": { stufe: "B", beginn: "00:00", ende: "04:00" } }, // 58 h
    });
    const bef = bereitschaftWochenBefunde(m, { module: AKTIV });
    expect(bef).toHaveLength(1);
    expect(bef[0]).toMatchObject({ personId: "p1", zustand: "verletzt", grenze: 56, optOutAktiv: true });
    expect(bef[0].befund.text).toMatch(/§ 7 Abs\. 2a ArbZG/);
    expect(bef[0].befund.quelle).toMatch(/§ 7 Abs\. 2a ArbZG/);
  });

  it("Widerruf: in der 6-Monats-Frist 56 h wirksam, danach automatischer Rückfall auf 48 h", () => {
    const personen = [{ id: "p1", bereitschaftOptOut: { erteilt: true, schriftlich: true, seit: "2026-01-01", widerrufenAm: "2026-04-01" } }]; // endet 2026-10-01
    const inFrist = baueBetrieb({
      optOutStunden: 56,
      personen,
      bereitschaft: { "p1|2026-09-21": dienst(), "p1|2026-09-22": dienst(), "p1|2026-09-23": dienst() }, // 54 h, Mo-So <= 2026-10-01
    });
    expect(bereitschaftWochenBefunde(inFrist, { module: AKTIV })).toEqual([]);

    const nachAblauf = baueBetrieb({
      optOutStunden: 56,
      personen,
      bereitschaft: { "p1|2026-10-05": dienst(), "p1|2026-10-06": dienst(), "p1|2026-10-07": dienst() }, // 54 h, nach 2026-10-01
    });
    const bef = bereitschaftWochenBefunde(nachAblauf, { module: AKTIV });
    expect(bef).toHaveLength(1);
    expect(bef[0]).toMatchObject({ zustand: "verletzt", grenze: 48 });
  });

  it("Ausgleichszeitraum (2 Wochen und 1 Kalendermonat): Teilabdeckung fällt fail-closed auf 48 h zurück", () => {
    // 2 Wochen ab 2026-11-02 bis 2026-11-15: Opt-out erst ab 2026-11-05 -> nicht ganzes Fenster abgedeckt!
    const pTeil = [{ id: "p1", bereitschaftOptOut: { erteilt: true, schriftlich: true, seit: "2026-11-05" } }];
    const mW = baueBetrieb({
      optOutStunden: 56,
      ausgleichsWochen: 2,
      personen: pTeil,
      bereitschaft: {
        "p1|2026-11-02": dienst(), "p1|2026-11-03": dienst(), "p1|2026-11-04": dienst(),
        "p1|2026-11-09": dienst(), "p1|2026-11-10": dienst(), "p1|2026-11-11": dienst(),
      },
    });
    const befW = bereitschaftWochenBefunde(mW, { module: AKTIV, von: "2026-11-09", bis: "2026-11-15" });
    expect(befW).toHaveLength(1);
    expect(befW[0]).toMatchObject({ zustand: "verletzt", grenze: 48, ausgleichsWochen: 2 });

    // Kalendermonat 2026-11: Opt-out endet am 2026-11-29 -> Rückfall auf 48 h
    const pMonat = [{ id: "p1", bereitschaftOptOut: { erteilt: true, schriftlich: true, seit: "2026-01-01", wirksamBis: "2026-11-29" } }];
    const mM = baueBetrieb({
      optOutStunden: 56,
      ausgleichsKalendermonate: 1,
      personen: pMonat,
      bereitschaft: Object.fromEntries(
        ["02", "03", "04", "09", "10", "11", "16", "17", "18", "23", "24", "25"].map((t) => [`p1|2026-11-${t}`, dienst()]),
      ), // 12 * 18 = 216 h / (30/7) = 50,4 h/Woche
    });
    const befM = bereitschaftWochenBefunde(mM, { module: AKTIV, von: "2026-11-01", bis: "2026-11-30" });
    expect(befM).toHaveLength(1);
    expect(befM[0]).toMatchObject({ zustand: "verletzt", grenze: 48, ausgleichsKalendermonate: 1 });
  });
});

describe("Schreibweg, Datenschutz (sicht.mjs) und Darstellung", () => {
  it("bereitschaftZusammen weist ungültige bereitschaftOptOut ab", () => {
    expect(bereitschaftZusammen({
      personen: [{ id: "p1", bereitschaftOptOut: { erteilt: true, schriftlich: false, seit: "2026-01-01" } }],
    }, undefined, { heute: "2026-11-18" }).grund).toMatch(/schriftlich/);
    expect(bereitschaftZusammen({
      personen: [{ id: "p1", bereitschaftOptOut: { erteilt: true, schriftlich: true, seit: "2026-01-01" } }],
    }, undefined, { heute: "2026-11-18" })).toEqual({});
  });

  it("sicht.mjs: bereitschaftOptOut nur für eigene Person (lesend), nie fremde Beschäftigte/BR, nicht in SELBST_FELDER / nicht selbst beschreibbar", () => {
    expect(PERSONENFELDER).toContain("bereitschaftOptOut");
    const rechteText = readFileSync(new URL("../server/lib/rechte.mjs", import.meta.url), "utf8");
    const selbstBlock = rechteText.slice(rechteText.indexOf("const SELBST_FELDER = ["), rechteText.indexOf("];", rechteText.indexOf("const SELBST_FELDER = [")));
    expect(selbstBlock).not.toContain("bereitschaftOptOut");
    const opt = { erteilt: true, schriftlich: true, seit: "2026-01-01" };
    const m = {
      id: "m1",
      personen: [
        { id: "p1", vorname: "Anna", nachname: "A", rolle: "mitarbeiter", bereitschaftOptOut: opt },
        { id: "p2", vorname: "Bernd", nachname: "B", rolle: "mitarbeiter", bereitschaftOptOut: opt },
        { id: "br1", vorname: "Clara", nachname: "C", rolle: "betriebsrat" },
      ],
    };
    const gesamt = { version: 1, mandanten: [m] };
    const sichtMA = bestandSicht(gesamt, { rolle: "mitarbeiter", person: "p1", betrieb: "m1" }, m).mandanten[0];
    expect(sichtMA.personen.find((p) => p.id === "p1").bereitschaftOptOut).toEqual(opt);
    expect(sichtMA.personen.find((p) => p.id === "p2").bereitschaftOptOut).toBeUndefined();
    const sichtBR = bestandSicht(gesamt, { rolle: "betriebsrat", person: "br1", betrieb: "m1" }, m).mandanten[0];
    expect(sichtBR.personen.find((p) => p.id === "p1").bereitschaftOptOut).toBeUndefined();
    expect(sichtBR.personen.find((p) => p.id === "p2").bereitschaftOptOut).toBeUndefined();
    const altB = { version: 1, mandanten: [{ ...m, personen: [{ id: "p1", vorname: "Anna", nachname: "A", rolle: "mitarbeiter" }, m.personen[1], m.personen[2]] }] };
    const neuB = { version: 1, mandanten: [{ ...m, personen: [{ id: "p1", vorname: "Anna", nachname: "A", rolle: "mitarbeiter", bereitschaftOptOut: opt }, m.personen[1], m.personen[2]] }] };
    const erg = zusammenfuehren(altB, neuB, { rolle: "mitarbeiter", person: "p1", betrieb: "m1" });
    expect(erg.mandanten[0].personen.find((p) => p.id === "p1").bereitschaftOptOut).toBeUndefined();
  });

  it("BranchenModule rendert die E-3-Einstellungsmaske optOutHoechstArbeitszeitStunden (§ 7 Abs. 2a ArbZG)", () => {
    const m = baueBetrieb({ optOutStunden: 56 });
    const html = renderToStaticMarkup(h(BranchenModule, {
      sitz: { rolle: "leitung", mandant: m, person: { id: "l1", rolle: "leitung" } },
      akt: { setzeEinstellung: () => {}, moduldatenAusnahme: () => {} },
      darf: (r) => r === "org.edit",
      liste: AKTIV,
      kontext: { personenImDienst: () => [] },
    }));
    expect(html).toContain("Opt-out-Höchstarbeitszeit je Woche (§ 7 Abs. 2a ArbZG)");
    expect(html).toContain("grenze-bereitschaftsdienst-optOutHoechstArbeitszeitStunden-wert");
  });
});
