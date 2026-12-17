/* ==========================================================================
   Arbeitszeitkonten: Verlauf je Person und Übersicht je Monat (Tabelle und CSV-Ausgabe)

   Geprüft (feste Uhr über mitTagesdatum, kein Netz):
     - Rechnung: Soll, Ist, Konto und Veränderung stimmen mit der Engine überein (Pause nach ArbZG § 4 abgezogen: ein Dienst
       06:00–14:00 mit 30 min Pause zählt 7,5 h), Rundung auf 0,01 h (Soll/Ist) und 0,1 h (Konto), nie „−0“;
     - Jahreswechsel: keine Veränderung über die Jahresgrenze; Monate vor dem Kontobeginn: leer, nicht 0;
     - Grenze in beide Richtungen, genau auf der Grenze „im Rahmen“;
     - Datei: BOM, CRLF, Semikolon, Dezimalkomma, leere Zelle statt 0, Formel-Injection im Namen entschärft, Hinweisspalte;
     - Rechte: Leitung sieht alle, Mitarbeitende nur das eigene Konto, Schichtverantwortung nur den eigenen Bereich; die
       Ausgabe verweigert fremde Konten mit Rückmeldung und erstellt keine Datei;
     - Oberfläche: Tabelle und Übersicht gestapelt für 390 px (raster-stapel, data-label), Rückmeldung nach der Ausgabe.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
const dateien = [];
vi.mock("../src/lib/download.js", () => ({ lade: (name, inhalt) => { dateien.push({ name, inhalt }); return true; } }));
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { stundenkonto, sollStunden, istStunden } from "../server/lib/engine/plan.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { aktionenAusgaben } from "../src/app/aktionen/ausgaben.js";
import { kontoVerlaufZeilen, zeitkontenZeilen, zeitkontenSumme, grenzeUrteil, dateiZahl, rund1, rund2, kontoVerlaufCSV, zeitkontenCSV,
  verlaufDateiname, uebersichtDateiname, VERLAUF_KOPF, UEBERSICHT_KOPF } from "../src/lib/zeitkonten.js";
import { KontoVerlaufTabelle, ZeitkontenUebersicht } from "../src/komponenten/zeitkonten.jsx";

const HEUTE = "2026-12-08";   // Dienstag
const am = (f) => mitTagesdatum(HEUTE, f);

const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: `V-${id}`, nachname: `N-${id}`, rolle, bereich: einheit, status: "aktiv",
  eintritt: "2020-01-01", austritt: null, wochenstunden: 40, stundenuebertrag: 0, qualifikationen: [], personalnummer: `PN-${id}`,
  imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...extra });
const tage = (id, liste) => Object.fromEntries(liste.map((d) => [`${id}|${d}`, "F"]));
const betrieb = (personen, einst = {}, abweichungen = {}, erfassung = {}) => ({ id: "m1", name: "Haus", einheitLabel: "Team", branche: "pflege",
  bundesland: "BE", status: "aktiv", einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 }],
  qualifikationen: [], dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, bundesland: "BE", ...einst },
  personen, abweichungen, erfassung, einstempeln: {}, wuensche: [], anfragen: [], nachrichten: [], abwesenheiten: [],
  freigaben: {}, bestaetigungen: [], protokoll: [], zuschlaege: [] });

/** Drei Frühdienste im November (je 7,5 h netto nach 30 min Pause) und zwei im Dezember bis heute. */
const NOV = ["2026-11-02", "2026-11-03", "2026-11-04"], DEZ = ["2026-12-01", "2026-12-02"];
const einfach = (extra = {}, einst = {}) => betrieb([person("a1", "mitarbeiter", "e1", extra)], einst, tage("a1", [...NOV, ...DEZ]));

describe("Verlauf: Rechnung und Rundung", () => {
  it("zwölf Monate bis Dezember; Soll, Ist und Konto stammen aus der Engine, die Pause ist abgezogen", () => am(() => {
    const m = einfach();
    const p = m.personen[0];
    const z = kontoVerlaufZeilen(m, p, "2026-12", 12);
    expect(z).toHaveLength(12);
    expect(z[0].ym).toBe("2026-01");
    expect(z[11].ym).toBe("2026-12");
    const nov = z.find((x) => x.ym === "2026-11");
    /* ArbZG § 4: 8 h Anwesenheit abzüglich 30 min Pause = 7,5 h je Dienst, nicht 8 h */
    expect(nov.ist).toBe(22.5);
    expect(nov.soll).toBe(rund2(sollStunden(m, p, "2026-11")));
    expect(nov.konto).toBe(rund1(stundenkonto(m, p, "2026-11")));
    expect(z[11].konto).toBe(rund1(stundenkonto(m, p, "2026-12")));
    expect(z[11].ist).toBe(rund2(istStunden(m, p, "2026-12").gesamt));
  }));

  it("Veränderung = Konto minus Vormonat im selben Jahr (auf 0,1 h); über den Jahreswechsel keine", () => am(() => {
    const m = einfach();
    const z = kontoVerlaufZeilen(m, m.personen[0], "2026-12", 12);
    const nov = z.find((x) => x.ym === "2026-11"), okt = z.find((x) => x.ym === "2026-10");
    expect(nov.veraenderung).toBe(rund1(nov.konto - okt.konto));
    /* ohne Buchungen entspricht sie Ist − Soll des Monats (Konto auf 0,1 h gerundet) */
    expect(Math.abs(nov.veraenderung - (nov.ist - nov.soll))).toBeLessThanOrEqual(0.100001);
    /* Januar: der Vormonat liegt im Vorjahr */
    expect(z[0].veraenderung).toBe(null);
    const ueber = kontoVerlaufZeilen(einfach(), einfach().personen[0], "2027-01", 2);
    expect(ueber[1].ym).toBe("2027-01");
    expect(ueber[1].veraenderung).toBe(null);
  }));

  it("vor dem Kontobeginn: leer statt 0, mit Grund; ab dem Kontobeginn gerechnet", () => am(() => {
    const m = einfach({}, { kontobeginn: "2026-12-01" });
    const z = kontoVerlaufZeilen(m, m.personen[0], "2026-12", 3);
    expect(z.map((x) => x.ym)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(z[0].konto).toBe(null);
    expect(z[0].veraenderung).toBe(null);
    expect(z[0].hinweis).toContain("vor Kontobeginn");
    expect(z[2].konto).toBe(rund1(stundenkonto(m, m.personen[0], "2026-12")));
    /* November hat kein Vormonatskonto: keine erfundene Veränderung für Dezember */
    expect(z[2].veraenderung).toBe(null);
  }));

  it("laufender Monat wird als solcher gekennzeichnet; abgeschlossene und alte Monate nicht", () => am(() => {
    const m = einfach();
    const z = kontoVerlaufZeilen(m, m.personen[0], "2026-12", 12);
    expect(z[11].hinweis).toContain("laufender Monat");
    expect(z[10].hinweis).toBe("");
  }));

  it("ungeprüfte Ist-Zeit nennt die Zeile (zählt wie erfasst) — und der Monat ohne bleibt ohne Hinweis", () => am(() => {
    const m = einfach();
    m.erfassung = { "a1|2026-11-02": { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true, grund: "x" } };
    const z = kontoVerlaufZeilen(m, m.personen[0], "2026-12", 12);
    expect(z.find((x) => x.ym === "2026-11").hinweis).toMatch(/nicht geprüft/);
    expect(z.find((x) => x.ym === "2026-10").hinweis).toBe("");
  }));

  it("Rundungshilfen: nie „−0“, Dezimalkomma, leer bei fehlendem Wert", () => {
    expect(Object.is(rund1(-0.04), 0)).toBe(true);
    expect(Object.is(rund2(-0.004), 0)).toBe(true);
    expect(rund2(7.499999)).toBe(7.5);
    expect(rund1(12.34)).toBe(12.3);
    expect(dateiZahl(7.5, 2)).toBe("7,50");
    expect(dateiZahl(-3.2, 1)).toBe("-3,2");
    expect(dateiZahl(0, 1)).toBe("0,0");
    expect(dateiZahl(null, 1)).toBe("");
    expect(dateiZahl(NaN, 2)).toBe("");
    expect(dateiZahl(undefined, 2)).toBe("");
  });

  it("ungültige Eingaben liefern keine Zeilen (kein Absturz)", () => am(() => {
    const m = einfach();
    expect(kontoVerlaufZeilen(m, m.personen[0], "2026-13", 12)).toEqual([]);
    expect(kontoVerlaufZeilen(m, m.personen[0], "Dezember", 12)).toEqual([]);
    expect(kontoVerlaufZeilen(m, null, "2026-12", 12)).toEqual([]);
    expect(zeitkontenZeilen(null, m, "2026-12")).toEqual([]);
    expect(zeitkontenZeilen({ person: m.personen[0], mandant: m }, m, "2026-00")).toEqual([]);
  }));
});

describe("Grenze des Ausgleichs", () => {
  it("in beide Richtungen; genau auf der Grenze im Rahmen; ohne Wert nicht verfügbar", () => {
    expect(grenzeUrteil(40.1, 40)).toBe("über der Grenze");
    expect(grenzeUrteil(40, 40)).toBe("im Rahmen");
    expect(grenzeUrteil(-40, 40)).toBe("im Rahmen");
    expect(grenzeUrteil(-40.1, 40)).toBe("unter der Grenze");
    expect(grenzeUrteil(null, 40)).toBe("nicht verfügbar");
    expect(grenzeUrteil(NaN, 40)).toBe("nicht verfügbar");
  });
});

/* ---------------------------------- Rechte ---------------------------------- */
const bestandMit = (m) => ({ version: 9, stand: 1, session: null, mandanten: [m] });
const mehrere = () => betrieb([person("s1", "subplaner", "e1"), person("a1", "mitarbeiter", "e1"), person("b1", "mitarbeiter", "e2"),
  person("l1", "leitung", "e2", { nachname: "Leit" })], { ausgleichGrenze: 40 }, { ...tage("a1", NOV), ...tage("b1", NOV), ...tage("s1", NOV) });
function sicht(rolle, id, betriebM = mehrere()) {
  const m = bestandFuerRolle(bestandMit(betriebM), { rolle, person: id, betrieb: 0 }).mandanten[0];
  return { m, sitz: { rolle: "kunde", mandant: m, person: m.personen.find((p) => p.id === id), zugangRolle: rolle } };
}

describe("Rechte: nur Konten im Sichtumfang", () => {
  it("Leitung sieht alle vier Beschäftigten, sortiert nach Name", () => am(() => {
    const { m, sitz } = sicht("leitung", "l1");
    const z = zeitkontenZeilen(sitz, m, "2026-11");
    expect(z.map((x) => x.id)).toEqual(["l1", "a1", "b1", "s1"]);   // „Leit“ vor „N-…“
    expect(z.every((x) => x.soll !== null && x.konto !== null)).toBe(true);
  }));

  it("Mitarbeitende sehen nur das eigene Konto", () => am(() => {
    const { m, sitz } = sicht("mitarbeiter", "a1");
    const z = zeitkontenZeilen(sitz, m, "2026-11");
    expect(z.map((x) => x.id)).toEqual(["a1"]);
    expect(JSON.stringify(z)).not.toContain("b1"); // kollision-ok: feste Personenkennung der Prüfdaten
    expect(JSON.stringify(z)).not.toContain("PN-b1");
  }));

  it("Schichtverantwortung: nur der eigene Bereich", () => am(() => {
    const { m, sitz } = sicht("subplaner", "s1");
    const z = zeitkontenZeilen(sitz, m, "2026-11");
    expect(z.map((x) => x.id).sort()).toEqual(["a1", "s1"]);
  }));

  it("Summe: Personen, Konten über und unter der Grenze, ohne Konto", () => am(() => {
    const { m, sitz } = sicht("leitung", "l1", betrieb([person("l1", "leitung", "e1"), person("a1", "mitarbeiter", "e1"), person("a2", "mitarbeiter", "e1")],
      { ausgleichGrenze: 5 }, tage("a1", NOV)));
    const z = zeitkontenZeilen(sitz, m, "2026-11");
    const s = zeitkontenSumme(z);
    expect(s.personen).toBe(3);
    expect(s.ueber + s.unter + z.filter((x) => x.status === "im Rahmen").length + s.ohneKonto).toBe(3);
    expect(s.unter).toBeGreaterThanOrEqual(1);   // Soll ohne Ist: weit unter −5 h
    expect(s.unter).toBe(z.filter((x) => x.konto !== null && x.konto < -5).length);
  }));
});

/* ---------------------------------- Dateien --------------------------------- */
const BOM = "﻿";
describe("Dateiinhalt", () => {
  it("Verlauf: BOM, CRLF, Semikolon, Dezimalkomma, Kopf wie festgelegt", () => am(() => {
    const m = einfach();
    const p = m.personen[0];
    const inhalt = kontoVerlaufCSV(p, kontoVerlaufZeilen(m, p, "2026-12", 12));
    expect(inhalt.startsWith(BOM)).toBe(true);
    const zeilen = inhalt.slice(1).split("\r\n");
    expect(zeilen).toHaveLength(13);
    expect(zeilen[0]).toBe(VERLAUF_KOPF.join(";"));
    const nov = zeilen.find((x) => x.includes(";2026-11;")).split(";");
    expect(nov.slice(0, 4)).toEqual(["N-a1", "V-a1", "PN-a1", "2026-11"]);
    expect(nov[5]).toBe("22,50");   // Ist
    expect(nov[4]).toMatch(/^\d+,\d{2}$/);   // Soll mit zwei Nachkommastellen
    expect(nov[7]).toMatch(/^-?\d+,\d$/);   // Konto mit einer Nachkommastelle
    expect(nov).toHaveLength(9);
  }));

  it("fehlendes Konto: leere Zelle statt 0 und Grund in der Hinweisspalte", () => am(() => {
    const m = einfach({}, { kontobeginn: "2026-12-01" });
    const p = m.personen[0];
    const zeilen = kontoVerlaufCSV(p, kontoVerlaufZeilen(m, p, "2026-12", 3)).slice(1).split("\r\n");
    const okt = zeilen.find((x) => x.includes(";2026-10;")).split(";");
    expect(okt[7]).toBe("");
    expect(okt[6]).toBe("");
    expect(okt[8]).toContain("vor Kontobeginn");
  }));

  it("Übersicht: Kopf, Grenze, Stand zur Grenze; Name mit Formelanfang wird entschärft", () => am(() => {
    const m = betrieb([person("a1", "mitarbeiter", "e1", { nachname: "=HYPERLINK(\"x\")", vorname: "+1" })], { ausgleichGrenze: 40 }, tage("a1", NOV));
    const sitz = { rolle: "kunde", mandant: m, person: m.personen[0], zugangRolle: "leitung" };
    const inhalt = zeitkontenCSV(zeitkontenZeilen(sitz, m, "2026-11"), "2026-11", 40);
    const zeilen = inhalt.slice(1).split("\r\n");
    expect(zeilen[0]).toBe(UEBERSICHT_KOPF.join(";"));
    expect(zeilen[1].startsWith("\"'=HYPERLINK(\"\"x\"\")\";'+1;PN-a1;2026-11;")).toBe(true);
    const f = zeilen[1].split(";");
    expect(f.at(-3)).toBe("40,0");
    expect(["über der Grenze", "unter der Grenze", "im Rahmen"]).toContain(f.at(-2));
  }));

  it("Dateinamen ohne Pfadzeichen, Umlaute bleiben", () => {
    expect(verlaufDateiname({ nachname: "Müller/Süd", vorname: "Anna Lena" }, "2026-12")).toBe("stundenkonto_Müller_Süd_Anna_Lena_bis_2026-12.csv");
    expect(uebersichtDateiname("2026-11")).toBe("zeitkonten_2026-11.csv");
  });
});

/* ------------------------------ Ausgabe mit Rückmeldung --------------------- */
function aktionen(rolle, id) {
  const { m, sitz } = sicht(rolle, id);
  const meldungen = [], ausgaben = [];
  dateien.length = 0;
  const k = { sitz, ref: { current: { mandanten: [m], session: { mandantId: "m1", personId: id } } }, melde: (t) => meldungen.push(t),
    setAusgabe: (a) => ausgaben.push(a), ym: "2026-12" };
  return { a: aktionenAusgaben(k), meldungen, ausgaben, m, sitz };
}

describe("Ausgabe: Rechtecheck und Rückmeldung", () => {
  it("Leitung gibt den Verlauf einer Person aus und bekommt die Rückmeldung", () => am(() => {
    const { a, meldungen } = aktionen("leitung", "l1");
    a.exportKontoVerlauf("a1", "2026-12");
    expect(dateien).toHaveLength(1);
    expect(dateien[0].name).toBe("stundenkonto_N_a1_V_a1_bis_2026-12.csv");
    expect(dateien[0].inhalt).toContain("N-a1;V-a1;PN-a1;2026-11;");
    expect(meldungen).toHaveLength(1);
    expect(meldungen[0]).toContain("12 Monate als Datei ausgegeben");
  }));

  it("Mitarbeitende dürfen nur das eigene Konto ausgeben; fremdes: keine Datei, klare Meldung", () => am(() => {
    const { a, meldungen } = aktionen("mitarbeiter", "a1");
    a.exportKontoVerlauf("b1", "2026-12");
    expect(dateien).toHaveLength(0);
    expect(meldungen[0]).toContain("nicht einsehbar");
    expect(meldungen[0]).toContain("keine Datei");
    a.exportKontoVerlauf("a1", "2026-12");
    expect(dateien).toHaveLength(1);
    expect(dateien[0].inhalt).not.toContain("PN-b1");
  }));

  it("unbekannte Person: keine Datei", () => am(() => {
    const { a, meldungen } = aktionen("leitung", "l1");
    a.exportKontoVerlauf("gibt-es-nicht", "2026-12");
    expect(dateien).toHaveLength(0);
    expect(meldungen).toHaveLength(1);
  }));

  it("Übersicht: Leitung bekommt alle, Mitarbeitende nur sich selbst; Rückmeldung nennt die Zahl", () => am(() => {
    let x = aktionen("leitung", "l1");
    x.a.exportZeitkonten("2026-11");
    expect(dateien).toHaveLength(1);
    expect(dateien[0].name).toBe("zeitkonten_2026-11.csv");
    expect(dateien[0].inhalt.slice(1).split("\r\n")).toHaveLength(5);
    expect(x.meldungen[0]).toContain("4 Personen");
    x = aktionen("mitarbeiter", "a1");
    x.a.exportZeitkonten("2026-11");
    const zeilen = dateien[0].inhalt.slice(1).split("\r\n");
    expect(zeilen).toHaveLength(2);
    expect(dateien[0].inhalt).not.toContain("b1"); // kollision-ok: feste Personenkennung der Prüfdaten
    expect(x.meldungen[0]).toContain("1 Person ");
  }));

  it("ohne Monat im Sichtumfang: keine Datei, Meldung", () => am(() => {
    const x = aktionen("leitung", "l1");
    x.a.exportZeitkonten("2026-13");
    expect(dateien).toHaveLength(0);
    expect(x.meldungen[0]).toContain("keine Datei");
  }));
});

/* ------------------------------- Oberfläche (390 px) ------------------------ */
describe("Oberfläche", () => {
  it("Verlaufstabelle: zugeklappt nur zwei Knöpfe, aufgeklappt gestapelte Tabelle mit data-label und ohne feste Mindestbreite", () => am(() => {
    const { m, sitz } = sicht("mitarbeiter", "a1");
    const p = m.personen.find((x) => x.id === "a1");
    const akt = { exportKontoVerlauf: () => {} };
    const zu = renderToStaticMarkup(h(KontoVerlaufTabelle, { sitz, m, p, ym: "2026-12", akt }));
    expect(zu).toContain("Monatswerte als Tabelle");
    expect(zu).toContain("Verlauf als CSV ausgeben");
    expect(zu).not.toContain("<table");
    const auf = renderToStaticMarkup(h(KontoVerlaufTabelle, { sitz, m, p, ym: "2026-12", akt, start: true }));
    expect(auf).toContain("raster raster-stapel");
    expect(auf).not.toContain("min-width");
    const zellen = auf.match(/<td[^>]*>/g) || [];
    expect(zellen.length).toBe(12 * 5);
    expect(zellen.filter((t) => t.includes("data-label=")).length).toBe(12 * 5);   // jede Zelle benannt (die erste zeigt die Stapelung nicht)
    expect(auf).toContain('aria-expanded="true"');
    expect(auf).toContain("0,01 h");
  }));

  it("Verlaufstabelle: ohne Sichtrecht oder ohne Werte erscheint nichts; ohne akt kein Ausgabeknopf", () => am(() => {
    const { m, sitz } = sicht("mitarbeiter", "a1");
    expect(renderToStaticMarkup(h(KontoVerlaufTabelle, { sitz, m, p: { ...m.personen[0], id: "fremd", sichtbereich: "fremd" }, ym: "2026-12" }))).toBe("");
    const p = m.personen.find((x) => x.id === "a1");
    expect(renderToStaticMarkup(h(KontoVerlaufTabelle, { sitz, m, p, ym: "2026-12" }))).not.toContain("CSV"); // kollision-ok: feste Beschriftung des Ausgabeknopfs
  }));

  it("Übersicht: Kacheln, gestapelte Tabelle, Ausgabeknopf; leere Sicht zeigt den Leerzustand", () => am(() => {
    const { m, sitz } = sicht("leitung", "l1");
    const html = renderToStaticMarkup(h(ZeitkontenUebersicht, { sitz, ym: "2026-11", akt: { exportZeitkonten: () => {} } }));
    expect(html).toContain("Arbeitszeitkonten November 2026");
    expect(html).toContain("Zeitkonten als CSV ausgeben");
    expect(html).toContain("raster raster-stapel");
    expect(html).toContain("N-a1, V-a1");
    expect((html.match(/data-label="Konto"/g) || []).length).toBe(4);
    expect(html).toContain("Stand zur Grenze");
    const leer = renderToStaticMarkup(h(ZeitkontenUebersicht, { sitz: { ...sitz, mandant: { ...m, personen: [] } }, ym: "2026-11", akt: { exportZeitkonten: () => {} } }));
    expect(leer).toContain("Keine Konten");
    expect(leer).toContain("disabled");
  }));
});
