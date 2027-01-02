/* ==========================================================================
   Zeitnachweis (Tag für Tag) und Jahresübersicht Urlaub/Zeitkonto: Tabelle und CSV-Ausgabe

   Geprüft (feste Uhr über mitTagesdatum, kein Netz):
     - Zeitnachweis: je Tag Dienst oder Abwesenheit mit Zeit, Pause, Dauer und „Zählt“; die Summe der Tage ist die Monatssumme der
       Engine (istStunden); bestätigt, geplant/nicht bestätigt, zur Prüfung, gestempelt ohne Ende, Gutschrift bezahlter Abwesenheit;
       Mehrarbeit (mehr als zehn Stunden) und unterschrittene Ruhezeit als Hinweis, nichts wird verändert;
     - Jahresübersicht: Anspruch, genommen, Rest aus urlaubskonto, Soll/Ist/Konto aus der Engine, leer statt 0 bei fehlendem Wert;
     - Rechte (Bestand der Rolle über bestandFuerRolle, nicht nur die Oberfläche): Mitarbeitende nur sich selbst, Schichtverantwortung
       nur den eigenen Bereich, fremde Einheit und fremde Person: keine Zeilen, keine Datei, klare Meldung;
     - Dateien: BOM, CRLF, Semikolon, Dezimalkomma, leere Zelle statt 0, Formel-Injection im Namen entschärft;
     - Oberfläche: gestapelt für 390 px (raster-stapel, data-label), zugeklappt nur Knöpfe, Jahresansicht mit Form „Tabelle“.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
const dateien = [];
vi.mock("../src/lib/download.js", () => ({ lade: (name, inhalt) => { dateien.push({ name, inhalt }); return true; } }));
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { istStunden, sollStunden, stundenkonto } from "../server/lib/engine/plan.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { urlaubskonto } from "../src/lib/fachlogik.js";
import { aktionenAusgaben } from "../src/app/aktionen/ausgaben.js";
import { zeitnachweisZeilen, zeitnachweisSondereinsaetze, zeitnachweisSumme, zeitnachweisSichtbar, zeitnachweisCSV, nachweisDateiname, NACHWEIS_KOPF, TAGES_GRENZE_STUNDEN } from "../src/lib/zeitnachweis.js";
import { jahresuebersichtZeilen, jahresuebersichtSumme, jahresuebersichtCSV, jahresuebersichtAusgabe, jahresDateiname, jahresPersonen, einheitErlaubt, dateiTage, JAHR_KOPF } from "../src/lib/jahresuebersicht.js";
import { ZeitnachweisKarte } from "../src/komponenten/zeitnachweis.jsx";
import { JahresUebersicht } from "../src/komponenten/jahresuebersicht.jsx";
import { Jahresansicht } from "../src/ansichten/jahresansicht.jsx";
import { StempelBefunde } from "../src/ansichten/korrekturen.jsx";

const HEUTE = "2026-12-08";   // Dienstag
const am = (f) => mitTagesdatum(HEUTE, f);

const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: `V-${id}`, nachname: `N-${id}`, rolle, bereich: einheit, status: "aktiv",
  eintritt: "2020-01-01", austritt: null, wochenstunden: 40, stundenuebertrag: 0, urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [],
  personalnummer: `PN-${id}`, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...extra });
const tage = (id, liste, dienst = "F") => Object.fromEntries(liste.map((d) => [`${id}|${d}`, dienst]));
const betrieb = (personen, { einst = {}, abweichungen = {}, erfassung = {}, einstempeln = {}, abwesenheiten = [] } = {}) => ({ id: "m1", name: "Haus", einheitLabel: "Team",
  branche: "pflege", bundesland: "BE", status: "aktiv", einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 }],
  qualifikationen: [], dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 },
    { id: "L", name: "Lang", kurz: "L", start: "06:00", ende: "18:00", pause: 30 }],
  zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, bundesland: "BE", ...einst },
  personen, abweichungen, erfassung, einstempeln, wuensche: [], anfragen: [], nachrichten: [], abwesenheiten,
  freigaben: {}, bestaetigungen: [], protokoll: [], zuschlaege: [] });

const best = (id, zeit) => ({ start: zeit[0], ende: zeit[1], pause: 30, bestaetigt: true, grund: "x" });
/** November: Mo 2. bestätigt 06:00–14:30; Di 3. gestempelt ohne Ende; Mi 4. bestätigt 06:00–18:00 (11,5 h); Do 5. Urlaub; Mo 9. bis 20:30, Di 10. ab 06:00 (beide bestätigt). */
function nachweisBetrieb(extra = {}) {
  const dienst = { ...tage("a1", ["2026-11-02", "2026-11-03", "2026-11-05", "2026-11-10"]), ...tage("a1", ["2026-11-04"], "L"), ...tage("a1", ["2026-11-09"], "L") };
  return betrieb([person("a1", "mitarbeiter", "e1")], { abweichungen: dienst, abwesenheiten: [{ id: "u1", personId: "a1", art: "urlaub", von: "2026-11-05", bis: "2026-11-05" }],
    erfassung: { "a1|2026-11-02": best("a1", ["06:00", "14:30"]), "a1|2026-11-04": best("a1", ["06:00", "18:00"]),
      "a1|2026-11-09": best("a1", ["06:00", "20:30"]), "a1|2026-11-10": best("a1", ["06:00", "14:00"]) },
    einstempeln: { "a1|2026-11-03": { start: "05:58" } }, ...extra });
}
const NOV = (m) => zeitnachweisZeilen(m, m.personen[0], "2026-11");

describe("Zeitnachweis: Rechnung", () => {
  it("je Tag Zeit, Pause, Dauer, Zählt und Status; die Summe der Tage ist die Monatssumme der Engine", () => am(() => {
    const m = nachweisBetrieb(), p = m.personen[0];
    const { zeilen } = NOV(m);
    expect(zeilen.map((z) => z.datum)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-09", "2026-11-10"]);
    const z2 = zeilen[0];
    expect(z2).toMatchObject({ tag: "Mo 02.11.", art: "dienst", bezeichnung: "Früh", zeit: "06:00–14:30", pause: 30, dauer: 8, zaehlt: 8, status: "bestätigt", lang: false });
    expect(zeilen[1]).toMatchObject({ status: "geplant, nicht bestätigt", zeit: "06:00–14:00", dauer: 7.5 });
    expect(zeilen[1].hinweis).toBe("Gestempelt ab 05:58, noch kein Ende.");
    const summeTage = Math.round(zeilen.reduce((a, z) => a + (z.zaehlt || 0), 0) * 100) / 100;
    expect(summeTage).toBe(Math.round(istStunden(m, p, "2026-11").gesamt * 100) / 100);
    const s = zeitnachweisSumme(m, p, "2026-11");
    expect(s).toEqual({ soll: Math.round(sollStunden(m, p, "2026-11") * 100) / 100, ist: summeTage, differenz: Math.round((summeTage - sollStunden(m, p, "2026-11")) * 100) / 100,
      konto: Math.round(stundenkonto(m, p, "2026-11") * 10) / 10 });
  }));

  it("Mehrarbeit: mehr als zehn Stunden an einem Tag ist gekennzeichnet, genau zehn nicht", () => am(() => {
    expect(TAGES_GRENZE_STUNDEN).toBe(10);
    const { zeilen } = NOV(nachweisBetrieb());
    const lang = zeilen.find((z) => z.datum === "2026-11-04");
    expect(lang).toMatchObject({ dauer: 11.5, lang: true });
    expect(lang.hinweis).toContain("§ 3 ArbZG");
    expect(zeilen.filter((z) => z.lang).map((z) => z.datum)).toEqual(["2026-11-04", "2026-11-09"]);
    const m = nachweisBetrieb();
    m.erfassung["a1|2026-11-04"] = { start: "06:00", ende: "16:30", pause: 30, bestaetigt: true, grund: "x" };   // genau 10 h
    expect(NOV(m).zeilen.find((z) => z.datum === "2026-11-04")).toMatchObject({ dauer: 10, lang: false, hinweis: "" });
  }));

  it("Ruhezeit: Hinweis aus den erfassten Zeiten mit den Stunden, ohne etwas zu verändern", () => am(() => {
    const m = nachweisBetrieb(), vorher = JSON.stringify(m);
    const { ruhe } = NOV(m);
    expect(ruhe).toEqual([{ tag: "2026-11-10", vorTag: "2026-11-09", stunden: 9.5, vorlaeufig: false }]);
    expect(JSON.stringify(m)).toBe(vorher);
  }));

  it("Abwesenheit: bezahlte mit Plan schreibt gut, ohne Plan nichts; die Zeile sagt es", () => am(() => {
    const m = nachweisBetrieb();
    m.zyklus = { tage: ["F"] };   // jeden Tag Frühdienst nach Schichtfolge: der Urlaubstag hat einen Plan
    const u = zeitnachweisZeilen(m, m.personen[0], "2026-11").zeilen.find((z) => z.datum === "2026-11-05");
    expect(u).toMatchObject({ art: "abwesenheit", bezeichnung: "Urlaub", status: "Gutschrift" });
    /* Erwartung bewusst geändert (Betreiberentscheidung 15.12.2026, Gutschrift = Tagessoll des Modells): bisher 8 h (Wochenstunden / 5).
       Die Folge sieht jeden Tag einen Dienst vor (7 Arbeitstage je Woche) ⇒ Tagessoll 40 h / 7 = 5,71 h; das Konto bleibt durch den
       Urlaubstag unverändert. */
    expect(u.zaehlt).toBe(5.71);
    const ohne = NOV(nachweisBetrieb()).zeilen.find((z) => z.datum === "2026-11-05");
    expect(ohne).toMatchObject({ zaehlt: null, status: "bezahlt, ohne Gutschrift" });
    const summe = Math.round(zeitnachweisZeilen(m, m.personen[0], "2026-11").zeilen.reduce((a, z) => a + (z.zaehlt || 0), 0) * 100) / 100;
    expect(summe).toBe(Math.round(istStunden(m, m.personen[0], "2026-11").gesamt * 100) / 100);
  }));

  it("ungültige Eingaben: keine Zeilen, kein Absturz; andere Monate ohne Dienste sind leer", () => am(() => {
    const m = nachweisBetrieb();
    expect(zeitnachweisZeilen(m, m.personen[0], "2026-13")).toEqual({ zeilen: [], ruhe: [] });
    expect(zeitnachweisZeilen(m, null, "2026-11")).toEqual({ zeilen: [], ruhe: [] });
    expect(zeitnachweisZeilen(null, m.personen[0], "2026-11")).toEqual({ zeilen: [], ruhe: [] });
    expect(zeitnachweisSumme(m, null, "2026-11")).toEqual({ soll: null, ist: null, differenz: null, konto: null });
    expect(zeitnachweisZeilen(m, m.personen[0], "2026-03").zeilen).toEqual([]);
  }));

  it("SI-02: Sondereinsätze erscheinen getrennt im Zeitnachweis und CSV (ohne Einrechnung ins Regelarbeitszeitkonto)", () => am(() => {
    const m = nachweisBetrieb();
    m.sondereinsaetze = [
      { id: "se-1", bezeichnung: "=Stadtfest", datum: "2026-11-02", start: "18:00", ende: "23:00", kostenstelle: "SE-1", auftraggeber: "Stadt", zugeteilt: ["a1"] },
      { id: "se-2", bezeichnung: "Fremd", datum: "2026-11-02", start: "18:00", ende: "22:00", zugeteilt: ["b1"] },
      { id: "se-3", bezeichnung: "Anderer Monat", datum: "2026-12-02", start: "18:00", ende: "22:00", zugeteilt: ["a1"] },
    ];
    const p = m.personen[0];
    const erg = zeitnachweisZeilen(m, p, "2026-11");
    expect(zeitnachweisSondereinsaetze(m, p, "2026-11")).toHaveLength(1);
    expect(erg.sondereinsaetze).toHaveLength(1);
    const se = erg.zeilen.find((z) => z.art === "sondereinsatz");
    expect(se).toMatchObject({ id: "se-1", datum: "2026-11-02", bezeichnung: "=Stadtfest", zeit: "18:00–23:00", pause: null, dauer: 5, zaehlt: null, status: "getrennt (Sondereinsatz)", lang: false });
    expect(se.hinweis).toContain("nicht im Regelarbeitszeitkonto");
    expect(se.hinweis).toContain("Kostenstelle SE-1 · Stadt");
    const summeTage = Math.round(erg.zeilen.reduce((a, z) => a + (z.zaehlt || 0), 0) * 100) / 100;
    expect(summeTage).toBe(Math.round(istStunden(m, p, "2026-11").gesamt * 100) / 100);
    const csvZeile = zeitnachweisCSV(p, erg.zeilen).slice(1).split("\r\n").find((x) => x.includes(";Sondereinsatz;"));
    expect(csvZeile).toContain(";Sondereinsatz;'=Stadtfest;18:00–23:00;;5,00;;getrennt (Sondereinsatz);");
    expect(csvZeile).not.toContain(";=Stadtfest;");
  }));
});

/* ---------------------------------- Rechte ---------------------------------- */
const bestandMit = (m) => ({ version: 9, stand: 1, session: null, mandanten: [m] });
const mehrere = () => betrieb([person("s1", "subplaner", "e1"), person("a1", "mitarbeiter", "e1"), person("b1", "mitarbeiter", "e2"),
  person("l1", "leitung", "e2", { nachname: "Leit" })], { einst: { ausgleichGrenze: 40 },
  abweichungen: { ...tage("a1", ["2026-11-02", "2026-11-03"]), ...tage("b1", ["2026-11-02"]), ...tage("s1", ["2026-11-02"]) },
  erfassung: { "a1|2026-11-02": best("a1", ["06:00", "14:30"]), "b1|2026-11-02": best("b1", ["06:00", "14:00"]) } });
function sicht(rolle, id, betriebM = mehrere()) {
  const m = bestandFuerRolle(bestandMit(betriebM), { rolle, person: id, betrieb: 0 }).mandanten[0];
  return { m, sitz: { rolle: "kunde", mandant: m, person: m.personen.find((p) => p.id === id), zugangRolle: rolle } };
}

describe("Zeitnachweis: Rechte", () => {
  it("Mitarbeitende sehen den eigenen Nachweis, nicht den einer Kollegin; Leitung sieht beide", () => am(() => {
    const { m, sitz } = sicht("mitarbeiter", "a1");
    expect(zeitnachweisSichtbar(sitz, m.personen.find((p) => p.id === "a1"))).toBe(true);
    const fremd = m.personen.find((p) => p.id === "b1");
    expect(zeitnachweisSichtbar(sitz, fremd)).toBe(false);
    expect(zeitnachweisSichtbar(null, fremd)).toBe(false);
    expect(zeitnachweisSichtbar(sitz, null)).toBe(false);
    const l = sicht("leitung", "l1");
    expect(l.m.personen.filter((p) => zeitnachweisSichtbar(l.sitz, p)).map((p) => p.id).sort()).toEqual(["a1", "b1", "l1", "s1"]);
  }));

  it("Schichtverantwortung: eigener Bereich ja, fremder Bereich nein", () => am(() => {
    const { m, sitz } = sicht("subplaner", "s1");
    expect(zeitnachweisSichtbar(sitz, m.personen.find((p) => p.id === "a1"))).toBe(true);
    expect(zeitnachweisSichtbar(sitz, m.personen.find((p) => p.id === "b1"))).toBe(false);
  }));

  it("die Daten der Kollegin kommen gar nicht erst in den Bestand der Mitarbeiterin", () => am(() => {
    const { m } = sicht("mitarbeiter", "a1");
    expect(m.erfassung["b1|2026-11-02"]).toBeUndefined();
    expect(Object.keys(m.erfassung).every((k) => k.startsWith("a1|"))).toBe(true);
  }));
});

/* ---------------------------------- Dateien --------------------------------- */
const BOM = "﻿";
describe("Zeitnachweis: Dateiinhalt", () => {
  it("BOM, CRLF, Semikolon, Dezimalkomma, Kopf wie festgelegt, leere Zelle statt 0", () => am(() => {
    const m = nachweisBetrieb(), p = m.personen[0];
    const inhalt = zeitnachweisCSV(p, NOV(m).zeilen);
    expect(inhalt.startsWith(BOM)).toBe(true);
    const z = inhalt.slice(1).split("\r\n");
    expect(z).toHaveLength(7);
    expect(z[0]).toBe(NACHWEIS_KOPF.join(";"));
    const tag2 = z[1].split(";");
    expect(tag2.slice(0, 11)).toEqual(["N-a1", "V-a1", "PN-a1", "2026-11-02", "Mo", "Dienst", "Früh", "06:00–14:30", "30", "8,00", "8,00"]);
    expect(tag2[11]).toBe("bestätigt");
    const urlaub = z.find((x) => x.includes(";2026-11-05;")).split(";");
    expect(urlaub.slice(5, 11)).toEqual(["Abwesenheit", "Urlaub", "", "", "", ""]);
    expect(z.every((x) => x.split(";").length === NACHWEIS_KOPF.length)).toBe(true);
  }));

  it("Name mit Formelanfang wird entschärft; Dateiname ohne Pfadzeichen, Umlaute bleiben", () => am(() => {
    const m = betrieb([person("a1", "mitarbeiter", "e1", { nachname: "=HYPERLINK(\"x\")", vorname: "+1" })], { abweichungen: tage("a1", ["2026-11-02"]) });
    const zeilen = zeitnachweisCSV(m.personen[0], NOV(m).zeilen).slice(1).split("\r\n");
    expect(zeilen[1].startsWith("\"'=HYPERLINK(\"\"x\"\")\";'+1;PN-a1;2026-11-02;")).toBe(true);
    expect(nachweisDateiname({ nachname: "Müller/Süd", vorname: "Anna Lena" }, "2026-11")).toBe("zeitnachweis_Müller_Süd_Anna_Lena_2026-11.csv");
  }));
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

describe("Zeitnachweis: Ausgabe mit Rechtecheck und Rückmeldung", () => {
  it("Leitung gibt den Nachweis einer Person aus; die Rückmeldung nennt Tage und offene Dienste", () => am(() => {
    const { a, meldungen } = aktionen("leitung", "l1");
    a.exportZeitnachweis("a1", "2026-11");
    expect(dateien).toHaveLength(1);
    expect(dateien[0].name).toBe("zeitnachweis_N_a1_V_a1_2026-11.csv");
    expect(dateien[0].inhalt).toContain("N-a1;V-a1;PN-a1;2026-11-02;Mo;Dienst");
    expect(meldungen[0]).toContain("2 Tage als Datei ausgegeben");
    expect(meldungen[0]).toContain("1 Dienst ist noch nicht bestätigt");
  }));

  it("Mitarbeitende: nur der eigene Nachweis; fremder: keine Datei, klare Meldung", () => am(() => {
    const { a, meldungen } = aktionen("mitarbeiter", "a1");
    a.exportZeitnachweis("b1", "2026-11");
    expect(dateien).toHaveLength(0);
    expect(meldungen[0]).toContain("nicht einsehbar");
    expect(meldungen[0]).toContain("keine Datei");
    a.exportZeitnachweis("a1", "2026-11");
    expect(dateien).toHaveLength(1);
    expect(dateien[0].inhalt).not.toContain("PN-b1");
  }));

  it("unbekannte Person oder Monat ohne Dienste: keine Datei, Meldung", () => am(() => {
    const x = aktionen("leitung", "l1");
    x.a.exportZeitnachweis("gibt-es-nicht", "2026-11");
    x.a.exportZeitnachweis("a1", "2026-03");
    expect(dateien).toHaveLength(0);
    expect(x.meldungen).toHaveLength(2);
    expect(x.meldungen[1]).toContain("keine Dienste");
  }));
});

/* ----------------------------- Jahresübersicht ------------------------------ */
/** Mai 2026 wie gutschrift-abwesenheit-iststand: Frühdienst jeden Tag nach Schichtfolge, fünf Tage Urlaub Mo–Fr. */
function jahrBetrieb() {
  const m = betrieb([person("a1", "mitarbeiter", "e1"), person("a2", "mitarbeiter", "e1"), person("b1", "mitarbeiter", "e2"), person("l1", "leitung", "e2")],
    { einst: { ausgleichGrenze: 40 }, abwesenheiten: [{ id: "u1", personId: "a1", art: "urlaub", von: "2026-05-04", bis: "2026-05-08" }] });
  m.zyklus = { tage: ["F"] };
  return m;
}

describe("Jahresübersicht: Rechnung", () => {
  it("Urlaub aus urlaubskonto, Soll, Ist und Konto aus der Engine; eine Zeile je Person der Einheit, nach Namen", () => am(() => {
    const { m, sitz } = sicht("leitung", "l1", jahrBetrieb());
    const z = jahresuebersichtZeilen(sitz, m, 2026, "e1");
    expect(z.map((x) => x.id)).toEqual(["a1", "a2"]);
    const a1 = z[0], p = m.personen.find((x) => x.id === "a1");
    const u = urlaubskonto(m, p, 2026);
    expect(a1.anspruch).toBe(u.anspruch);
    expect(a1.genommen).toBe(5);
    expect(a1.rest).toBe(u.rest);
    expect(a1.rest).toBe(a1.anspruch - 5);
    const monate = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);
    expect(a1.soll).toBe(Math.round(monate.reduce((a, ym) => a + sollStunden(m, p, ym), 0) * 100) / 100);
    expect(a1.ist).toBe(Math.round(monate.reduce((a, ym) => a + istStunden(m, p, ym).gesamt, 0) * 100) / 100);
    expect(a1.differenz).toBe(Math.round((a1.ist - a1.soll) * 100) / 100);
    expect(a1.konto).toBe(Math.round(stundenkonto(m, p, "2026-12") * 10) / 10);
    expect(a1.hinweis).toContain("Jahr läuft");
    const s = jahresuebersichtSumme(z);
    expect(s.personen).toBe(2);
    expect(s.restTage).toBe(Math.round((z[0].rest + z[1].rest) * 100) / 100);
  }));

  it("früheres Jahr: kein Laufhinweis; Zukunft: nur Planzeit; ungültiges Jahr oder Einheit: keine Zeilen", () => am(() => {
    const { m, sitz } = sicht("leitung", "l1", jahrBetrieb());
    expect(jahresuebersichtZeilen(sitz, m, 2025, "e1")[0].hinweis).not.toContain("läuft");
    expect(jahresuebersichtZeilen(sitz, m, 2027, "e1")[0].hinweis).toContain("Zukunft");
    expect(jahresuebersichtZeilen(sitz, m, "jahr", "e1")).toEqual([]);
    expect(jahresuebersichtZeilen(sitz, m, 2026, "gibt-es-nicht")).toEqual([]);
    expect(jahresuebersichtZeilen(null, m, 2026, "e1")).toEqual([]);
    expect(jahresPersonen(m, 2026, "e2").map((p) => p.id)).toEqual(["b1", "l1"]);
  }));

  it("Konto vor dem Kontobeginn: leer statt 0, mit Grund; Tage mit Dezimalkomma", () => am(() => {
    const b = jahrBetrieb(); b.einstellungen.kontobeginn = "2027-01-01";
    const { m, sitz } = sicht("leitung", "l1", b);
    const a1 = jahresuebersichtZeilen(sitz, m, 2026, "e1")[0];
    expect(a1.konto).toBe(null);
    expect(a1.status).toBe("nicht verfügbar");
    expect(a1.hinweis).toContain("kein Stundenkonto");
    expect(dateiTage(25)).toBe("25");
    expect(dateiTage(12.5)).toBe("12,5");
    expect(dateiTage(null)).toBe("");
  }));
});

describe("Jahresübersicht: Rechte", () => {
  it("Mitarbeitende sehen nur sich selbst, Schichtverantwortung den eigenen Bereich, die fremde Einheit gar nichts", () => am(() => {
    let x = sicht("mitarbeiter", "a1", jahrBetrieb());
    expect(jahresuebersichtZeilen(x.sitz, x.m, 2026, "e1").map((z) => z.id)).toEqual(["a1"]);
    expect(JSON.stringify(jahresuebersichtZeilen(x.sitz, x.m, 2026, "e1"))).not.toContain("PN-a2");
    expect(jahresuebersichtZeilen(x.sitz, x.m, 2026, "e2")).toEqual([]);
    const b = jahrBetrieb(); b.personen.push(person("s1", "subplaner", "e1"));
    x = sicht("subplaner", "s1", b);
    expect(jahresuebersichtZeilen(x.sitz, x.m, 2026, "e1").map((z) => z.id)).toEqual(["a1", "a2", "s1"]);
    expect(jahresuebersichtZeilen(x.sitz, x.m, 2026, "e2")).toEqual([]);
  }));

  it("Geltungsbereich des Servers (Betriebsrat ohne Personenbindung): nur die genannte Einheit, ALLE jede", () => {
    const m = { einheiten: [{ id: "e1" }, { id: "e2" }], sichtGeltung: { einheit: "e1" } };
    const sitz = { person: { id: "x" } };
    expect(einheitErlaubt(sitz, m, "e1")).toBe(true);
    expect(einheitErlaubt(sitz, m, "e2")).toBe(false);
    expect(einheitErlaubt(sitz, { ...m, sichtGeltung: { einheit: "ALLE" } }, "e2")).toBe(true);
    expect(einheitErlaubt(sitz, { ...m, sichtGeltung: { einheit: null } }, "e1")).toBe(false);
    expect(einheitErlaubt(sitz, m, "gibt-es-nicht")).toBe(false);
    expect(einheitErlaubt(null, m, "e1")).toBe(false);
  });
});

describe("Jahresübersicht: Datei und Ausgabe", () => {
  it("BOM, CRLF, Semikolon, Dezimalkomma, Kopf; leere Zelle statt 0; Name mit Formelanfang entschärft", () => am(() => {
    const b = jahrBetrieb(); b.personen[0].nachname = "=1+1"; b.einstellungen.kontobeginn = "2027-01-01";
    const { m, sitz } = sicht("leitung", "l1", b);
    const inhalt = jahresuebersichtCSV(jahresuebersichtZeilen(sitz, m, 2026, "e1"), 2026, 40);
    expect(inhalt.startsWith(BOM)).toBe(true);
    const z = inhalt.slice(1).split("\r\n");
    expect(z[0]).toBe(JAHR_KOPF.join(";"));
    expect(z[1].startsWith("'=1+1;V-a1;PN-a1;2026;")).toBe(true);
    const f = z[1].split(";");
    expect(f.length).toBeGreaterThanOrEqual(JAHR_KOPF.length);   // die Hinweisspalte darf Semikolons enthalten: dann steht sie in Anführungszeichen
    expect(f[13].startsWith("\"")).toBe(f.length > JAHR_KOPF.length);
    expect(f[5]).toBe("5");   // genommen
    expect(f[10]).toBe("");   // kein Konto vor dem Kontobeginn
    expect(f[7]).toMatch(/^\d+,\d{2}$/);   // Soll
    expect(jahresDateiname(2026, "WB 1/Süd")).toBe("urlaub_zeitkonto_2026_WB_1_Süd.csv");
  }));

  it("Ausgabe: Leitung bekommt die Einheit, Mitarbeitende nur sich; fremde Einheit und unbekannte: keine Datei mit klarer Meldung", () => am(() => {
    let x = sicht("leitung", "l1", jahrBetrieb());
    let a = jahresuebersichtAusgabe(x.sitz, x.m, 2026, "e1");
    expect(a.ok).toBe(true);
    expect(a.name).toBe("urlaub_zeitkonto_2026_WB_1.csv");
    expect(a.inhalt.slice(1).split("\r\n")).toHaveLength(3);
    expect(a.meldung).toContain("2 Personen als Datei ausgegeben");
    x = sicht("mitarbeiter", "a1", jahrBetrieb());
    a = jahresuebersichtAusgabe(x.sitz, x.m, 2026, "e1");
    expect(a.inhalt.slice(1).split("\r\n")).toHaveLength(2);
    expect(a.inhalt).not.toContain("PN-a2");
    expect(a.meldung).toContain("1 Person ");
    for (const e of ["e2", "gibt-es-nicht"]) {
      const n = jahresuebersichtAusgabe(x.sitz, x.m, 2026, e);
      expect(n.ok).toBe(false);
      expect(n.meldung).toContain("keine Datei");
      expect(n.inhalt).toBeUndefined();
    }
    expect(jahresuebersichtAusgabe(x.sitz, null, 2026, "e1").ok).toBe(false);
  }));
});

/* ------------------------------- Oberfläche (390 px) ------------------------ */
describe("Oberfläche", () => {
  it("Zeitnachweis: zugeklappt zwei Knöpfe; aufgeklappt gestapelte Tabelle mit benannten Zellen, Summe, Hinweise", () => am(() => {
    const m = nachweisBetrieb();
    const sitz = { rolle: "kunde", mandant: m, person: m.personen[0], zugangRolle: "mitarbeiter" };
    const akt = { exportZeitnachweis: () => {} };
    const zu = renderToStaticMarkup(h(ZeitnachweisKarte, { sitz, m, p: m.personen[0], ym: "2026-11", akt }));
    expect(zu).toContain("Zeitnachweis des Monats");
    expect(zu).toContain("Zeitnachweis als CSV ausgeben");
    expect(zu).not.toContain("<table");
    const auf = renderToStaticMarkup(h(ZeitnachweisKarte, { sitz, m, p: m.personen[0], ym: "2026-11", akt, start: true }));
    expect(auf).toContain("raster raster-stapel");
    expect(auf).not.toContain("min-width");
    expect(auf).toContain('aria-expanded="true"');
    const zellen = auf.match(/<td[^>]*>/g) || [];
    expect(zellen).toHaveLength(6 * 7);
    expect(zellen.filter((t) => t.includes("data-label=")).length).toBe(6 * 6);   // jede Zelle außer der Tageszelle benannt
    expect(auf).toContain("November 2026");
    expect(auf).toContain("Vormonat");
    expect(auf).toContain("Folgemonat");
    expect(auf).toContain("Mehr als 10 Stunden an einem Tag (§ 3 ArbZG)");
    expect(auf).toContain("Gestempelt ab 05:58");
    expect(auf).toContain("9,50 Stunden Ruhezeit");
    expect(auf).toContain("die Leitung entscheidet");
    expect(auf).toContain("data-nachweis-summe");
  }));

  it("Zeitnachweis: fremde Person oder ohne Ausgabeweg: nichts bzw. kein CSV-Knopf; leerer Monat: Hinweis", () => am(() => {
    const { m, sitz } = sicht("mitarbeiter", "a1");
    expect(renderToStaticMarkup(h(ZeitnachweisKarte, { sitz, m, p: m.personen.find((p) => p.id === "b1"), ym: "2026-11", akt: { exportZeitnachweis: () => {} }, start: true }))).toBe("");
    const eigen = m.personen.find((p) => p.id === "a1");
    expect(renderToStaticMarkup(h(ZeitnachweisKarte, { sitz, m, p: eigen, ym: "2026-11" }))).not.toContain("als CSV ausgeben");
    expect(renderToStaticMarkup(h(ZeitnachweisKarte, { sitz, m, p: eigen, ym: "2026-03", start: true }))).toContain("keine Dienste und keine Abwesenheiten");
  }));

  it("Jahresübersicht: Kacheln, gestapelte Tabelle, Ausgabeknopf; leere Sicht zeigt den Leerzustand", () => am(() => {
    const { m, sitz } = sicht("leitung", "l1", jahrBetrieb());
    const html = renderToStaticMarkup(h(JahresUebersicht, { sitz, m, jahr: 2026, einheitId: "e1" }));
    expect(html).toContain("Urlaub und Zeitkonto 2026");
    expect(html).toContain("Jahresübersicht als CSV ausgeben");
    expect(html).toContain("raster raster-stapel");
    expect(html).toContain("N-a1, V-a1");
    expect(html).not.toContain("N-b1");
    expect((html.match(/data-label="Resturlaub"/g) || []).length).toBe(2);
    expect(html).toContain("Konto Jahresende");
    expect(html).toContain("Entgelte werden nicht berechnet");
    const leer = renderToStaticMarkup(h(JahresUebersicht, { sitz, m, jahr: 2026, einheitId: "e-fremd" }));
    expect(leer).toContain("Keine Konten");
    expect(leer).toContain("disabled");
  }));

  it("Jahresansicht: neben Säulen und Abweichung gibt es die Form „Tabelle“", () => am(() => {
    const { m, sitz } = sicht("leitung", "l1", jahrBetrieb());
    const html = renderToStaticMarkup(h(Jahresansicht, { sitz, ym: "2026-12", oeffnePerson: () => {} }));
    expect(html).toContain("Säulen");
    expect(html).toContain("Abweichung");
    expect(html).toContain(">Tabelle<");
  }));

  it("Stempelbefunde: die Tabelle der Stempel ist für 390 px gestapelt (raster-stapel, benannte Zellen)", () => am(() => {
    const m = nachweisBetrieb({ einstempeln: { "a1|2026-11-03": { start: "05:58", ende: "14:02", markierungen: [] }, "a1|2026-11-10": { start: "06:01" } } });
    const html = renderToStaticMarkup(h(StempelBefunde, { ym: "2026-11", sitz: { mandant: m, person: { id: "l1", rolle: "leitung" } } }));
    expect(html).toContain("raster raster-stapel");
    expect(html).not.toContain("border-collapse");
    const zeilen = html.split("<tbody>")[1].split("</tr>").filter((x) => x.includes("<td"));
    expect(zeilen).toHaveLength(2);
    for (const z of zeilen) {
      const zellen = z.match(/<td[^>]*>/g) || [];
      expect(zellen).toHaveLength(8);
      expect(zellen.filter((t) => t.includes("data-label=")).length).toBe(7);   // die Personenzelle trägt den Namen selbst
    }
    expect(html).toContain('data-label="Befund Start"');
    expect(html).toContain('data-label="Kennzeichen"');
  }));
});
