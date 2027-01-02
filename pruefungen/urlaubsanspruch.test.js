/* Teil-, Mindest- und Zusatzurlaub (Betreiberentscheidung 2026-12-12, 19:00, Abschnitt 4): §§ 3–6 BUrlG, § 208 SGB IX
   als Rechnung, Übernahme je Jahr und Sichtbarkeit nur für die Leitung. */
import { describe, it, expect } from "vitest";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { urlaubsBerechnung, volleMonate, monatsfristEnde, teilurlaubRunden, anspruchImJahr, urlaubsfelderWertFehler } from "../server/lib/urlaubsanspruch.mjs";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { EXPORT_PERSON } from "../server/lib/sicherungen.mjs";
import { PLANER_PERSONENFELDER } from "../server/lib/engine/planer-uebernahme.mjs";
import { urlaubskonto } from "../src/lib/fachlogik.js";
import { UrlaubsanspruchKarte } from "../src/ansichten/urlaubsanspruch.jsx";
import { betriebWiederherstellen, betriebsSicherung, eigenerBetrieb } from "../server/lib/sicherungen.mjs";
import { berichtstext, vorschau } from "../server/lib/aufbewahrung.mjs";

globalThis.React = React;
const rechne = (e) => urlaubsBerechnung({ jahr: 2026, eintritt: "2020-01-01", arbeitstage: 5, referenz: 30, ...e });
const werte = (e) => { const r = rechne(e); return [r.mindest, r.mehr]; };

describe("Fristen und Rundung", () => {
  it("volle Monate nach §§ 187, 188 BGB, auch am Monatsende", () => {
    expect(monatsfristEnde("2026-07-01", 6)).toBe("2026-12-31");
    expect(monatsfristEnde("2026-07-02", 6)).toBe("2027-01-01");
    expect(monatsfristEnde("2026-01-31", 1)).toBe("2026-02-28");
    expect(monatsfristEnde("2026-08-31", 6)).toBe("2027-02-28");
    expect(volleMonate("2026-01-01", "2026-06-30")).toBe(6);
    expect(volleMonate("2026-01-01", "2026-06-29")).toBe(5);
    expect(volleMonate("2026-03-15", "2026-03-14")).toBe(0);
  });
  it("ab einem halben Tag aufwärts, kleinere Bruchteile bleiben", () => {
    expect(teilurlaubRunden(11.666)).toBe(12);
    expect(teilurlaubRunden(12.5)).toBe(13);
    expect(teilurlaubRunden(8.333333)).toBe(8.33);
  });
});

describe("§§ 3–5 BUrlG", () => {
  it("volles Jahr: gesetzlich und Mehrurlaub getrennt", () => {
    expect(rechne({})).toMatchObject({ fehlt: null, voll: true, mindest: 20, zusatz: 0, mehr: 10, gesamt: 30 });
  });
  it("Eintritt 30.6. voll, 1.7. und 2.7. Zwölftel; Mehrurlaub ohne Vertragsregel offen", () => {
    expect(werte({ eintritt: "2026-06-30" })).toEqual([20, null]);
    expect(rechne({ eintritt: "2026-06-30" }).voll).toBe(true);
    expect(rechne({ eintritt: "2026-07-01" })).toMatchObject({ voll: false, monate: 6, mindest: 10, mehr: null, gesamt: null });
    /* 2.7.: 5 Monate, 8,33 bleibt ungerundet stehen. */
    expect(rechne({ eintritt: "2026-07-02" })).toMatchObject({ voll: false, monate: 5, mindest: 8.33 });
    expect(rechne({ eintritt: "2026-07-01" }).hinweise.join(" ")).toContain("Mehrurlaub offen");
  });
  it("angegebener Mehrurlaub wird übernommen, nicht gekürzt", () => {
    expect(rechne({ eintritt: "2026-07-01", mehrurlaub: 5 })).toMatchObject({ mehr: 5, gesamt: 15 });
  });
  it("Austritt 30.6. Zwölftel, 1.7. voller Mindesturlaub", () => {
    expect(rechne({ austritt: "2026-06-30" })).toMatchObject({ voll: false, monate: 6, mindest: 10 });
    expect(rechne({ austritt: "2026-07-01" })).toMatchObject({ voll: true, mindest: 20, mehr: null });
  });
  it("Wartezeit über den Jahreswechsel", () => {
    const e = { eintritt: "2025-10-01" };
    expect(rechne({ ...e, jahr: 2025 })).toMatchObject({ voll: false, monate: 3, mindest: 5 });
    expect(rechne(e)).toMatchObject({ voll: true, mindest: 20 });
    /* Ausscheiden vor erfüllter Wartezeit (bis 31.3.2026). */
    expect(rechne({ ...e, austritt: "2026-02-28" })).toMatchObject({ voll: false, monate: 2, mindest: 3.33 });
  });
  it("Ein- und Austritt im selben Jahr", () => {
    expect(rechne({ eintritt: "2026-02-01", austritt: "2026-05-31" })).toMatchObject({ voll: false, monate: 4, mindest: 7 });
    expect(rechne({ eintritt: "2026-01-01", austritt: "2026-09-30" })).toMatchObject({ voll: true, mindest: 20 });
    expect(rechne({ eintritt: "2026-08-01", austritt: "2026-12-31" })).toMatchObject({ voll: false, monate: 5 });
    expect(rechne({ eintritt: "2026-07-01", austritt: "2026-12-31" })).toMatchObject({ voll: false, monate: 6 }); // wie ohne Austritt
  });
  it("Sechstagewoche und Teilzeit nach Arbeitstagen", () => {
    expect(rechne({ arbeitstage: 6 })).toMatchObject({ mindest: 24, mehr: 12, gesamt: 36 });
    expect(rechne({ arbeitstage: 3 })).toMatchObject({ mindest: 12, mehr: 6, gesamt: 18 });
    expect(rechne({ arbeitstage: 3, eintritt: "2026-08-01" })).toMatchObject({ monate: 5, mindest: 5 });
  });
  it("Referenz unter dem Minimum: Gesetz gilt, Hinweis", () => {
    const r = rechne({ referenz: 18 });
    expect(r).toMatchObject({ mindest: 20, mehr: 0, gesamt: 20 });
    expect(r.hinweise.join(" ")).toContain("unter dem gesetzlichen Mindesturlaub");
  });
  it("ohne Eintritt oder Arbeitstage keine Rechnung; außerhalb des Beschäftigungsjahres null", () => {
    expect(rechne({ eintritt: "" }).fehlt).toHaveLength(1);
    expect(rechne({ arbeitstage: null }).fehlt).toHaveLength(1);
    expect(rechne({ eintritt: "2027-03-01" })).toMatchObject({ gesetzlich: 0, gesamt: 0 });
  });
});

describe("§ 6 BUrlG: früherer Arbeitgeber", () => {
  it("bei vollem Anspruch wird voll angerechnet; Mehrurlaub offen", () => {
    expect(rechne({ eintritt: "2026-04-01", vorurlaub: 6 })).toMatchObject({ anrechnung: 6, mindest: 14, mehr: null });
    expect(rechne({ eintritt: "2026-04-01", vorurlaub: 30 })).toMatchObject({ anrechnung: 20, mindest: 0 });
  });
  it("bei Teilurlaub nur das Überschneidende, als offene Frage benannt", () => {
    const r = rechne({ eintritt: "2026-07-01", vorurlaub: 10 });
    expect(r).toMatchObject({ anrechnung: 0, mindest: 10 });
    expect(r.hinweise.join(" ")).toContain("Offene Rechtsfrage");
    expect(rechne({ eintritt: "2026-07-01", vorurlaub: 15 })).toMatchObject({ anrechnung: 5, mindest: 5 });
  });
});

describe("§ 208 SGB IX", () => {
  const sbv = { ab: "2020-05-01" };
  it("ganzes Jahr: so viele Tage wie Arbeitstage je Woche; bei Teilurlaub gezwölftelt", () => {
    expect(rechne({ sbv })).toMatchObject({ zusatz: 5, gesetzlich: 25, gesamt: 35 });
    expect(rechne({ sbv, arbeitstage: 6 }).zusatz).toBe(6);
    expect(rechne({ sbv, arbeitstage: 3 }).zusatz).toBe(3);
    expect(rechne({ sbv, eintritt: "2026-07-01" }).zusatz).toBe(3); // 5 × 6/12 = 2,5 → 3
    expect(rechne({ sbv, austritt: "2026-07-01" }).zusatz).toBe(5);
  });
  it("Eigenschaft nur ein Teil des Jahres: Zwölftel, keine zweite Kürzung", () => {
    expect(rechne({ sbv: { ab: "2026-07-01" } }).zusatz).toBe(3);
    expect(rechne({ sbv: { ab: "2026-03-15" } }).zusatz).toBe(4); // 9 volle Monate: 3,75 → 4
    expect(rechne({ sbv: { ab: "2020-01-01", bis: "2026-02-28" } }).zusatz).toBe(1); // 0,83 → 1
    expect(rechne({ sbv: { ab: "2020-01-01", bis: "2026-01-31" } }).zusatz).toBe(0.42); // unter einem halben Tag: bleibt
    expect(rechne({ sbv: { ab: "2026-03-01" }, eintritt: "2026-07-01" }).zusatz).toBe(3);
    expect(rechne({ sbv: { ab: "2027-01-01" } }).zusatz).toBe(0);
  });
  it("die Herleitung zeigt das Runden statt einer falschen Gleichung", () => {
    const zeile = (e) => rechne(e).schritte.find((t) => t.startsWith("Zusatzurlaub"));
    expect(zeile({ sbv: { ab: "2026-09-01" } })).toContain("5 × 4/12 = 1,67, aufgerundet 2 Tage");
    expect(zeile({ sbv: { ab: "2020-01-01" }, eintritt: "2026-07-01" })).toContain("× 6/12 = 2,5, aufgerundet 3 Tage");
    expect(zeile({ sbv: { ab: "2020-01-01", bis: "2026-01-31" } })).toContain("5 × 1/12 = 0,42 Tage");
  });
});

describe("Übernahme, Wertform, Konto", () => {
  it("der übernommene Anspruch gilt nur für sein Jahr", () => {
    const p = { id: "p1", urlaubsanspruch: 30, urlaubsuebertrag: 2, urlaubsanspruchJahr: { 2026: 15 } };
    expect([anspruchImJahr(p, 2025), anspruchImJahr(p, 2026), anspruchImJahr(p, 2027)]).toEqual([30, 15, 30]);
    const m = { personen: [p], abwesenheiten: [], einstellungen: {}, einheiten: [] };
    expect(urlaubskonto(m, p, 2026).anspruch).toBe(17);
    expect(urlaubskonto(m, p, 2025).anspruch).toBe(32);
  });
  it("ungültige Werte und Änderungen an vergangenen Jahren werden abgewiesen", () => {
    const b = (p) => ({ mandanten: [{ id: "m1", personen: [{ id: "p1", ...p }] }] });
    expect(urlaubsfelderWertFehler(null, b({ zusatzurlaubSbv: { ab: "2026-01-01", grad: 50 } }))).toContain("nur");
    expect(urlaubsfelderWertFehler(null, b({ urlaubsanspruchJahr: { 2026: -1 } }))).toContain("0 bis 366");
    expect(urlaubsfelderWertFehler(b({ urlaubsanspruchJahr: { 2025: 30 } }), b({ urlaubsanspruchJahr: { 2025: 20 } }), 2026)).toContain("vergangener");
    expect(urlaubsfelderWertFehler(b({ urlaubsanspruchJahr: { 2025: 30 } }), b({ urlaubsanspruchJahr: { 2025: 30, 2026: 20 } }), 2026)).toBe(null);
  });
});

/* ------------------------------- Sichtbarkeit ------------------------------- */
const GEHEIM = "2019-03-07";
const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], urlaubsanspruch: 30, ...extra });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m1", name: "Haus", einheiten: [{ id: "e1" }],
  dienstarten: [], einstellungen: {}, abwesenheiten: [], abweichungen: {}, nachrichten: [], anfragen: [],
  personen: [person("l1", "leitung"), person("pl", "planer"), person("s1", "subplaner"), person("r1", "betriebsrat"), person("ma", "mitarbeiter"),
    person("x", "mitarbeiter", { zusatzurlaubSbv: { ab: GEHEIM }, urlaubVorarbeitgeber: { 2026: 7 } })] }] });
const sitz = (rolle, p) => ({ rolle, person: p, betrieb: 0 });
const SITZUNGEN = { planer: sitz("planer", "pl"), subplaner: sitz("subplaner", "s1"), betriebsrat: sitz("betriebsrat", "r1"),
  mitarbeiter: sitz("mitarbeiter", "ma"), selbst: sitz("mitarbeiter", "x"), betreiber: sitz("betreiber", null) };
const x = (b) => b.mandanten[0].personen.find((p) => p.id === "x");

describe("Zusatzurlaubsangaben sieht und schreibt nur die Leitung", () => {
  it("Leitung bekommt sie, sonst niemand — auch nicht Planung oder die eigene Person über den Bestand", () => {
    expect(x(bestandFuerRolle(bestand(), sitz("leitung", "l1"))).zusatzurlaubSbv).toEqual({ ab: GEHEIM });
    for (const [name, s] of Object.entries(SITZUNGEN)) {
      const text = JSON.stringify(bestandFuerRolle(bestand(), s));
      for (const f of ["zusatzurlaubSbv", "urlaubVorarbeitgeber", GEHEIM]) expect(text, `${name}: ${f}`).not.toContain(f);
    }
  });
  it("nicht in Planerprojektion und Export der Leitung", () => {
    for (const f of ["zusatzurlaubSbv", "urlaubVorarbeitgeber"]) {
      expect(PLANER_PERSONENFELDER).not.toContain(f);
      expect(EXPORT_PERSON.leitung).not.toContain(f);
    }
  });
  it("Planung speichert: verborgene Angaben bleiben, eigene Werte und Übernahmen wirken nicht", () => {
    const geschickt = bestandFuerRolle(bestand(), SITZUNGEN.planer);
    Object.assign(x(geschickt), { zusatzurlaubSbv: { ab: "2026-01-01" }, urlaubsanspruchJahr: { 2099: 5 }, funktion: "neu" });
    const aus = zusammenfuehren(bestand(), geschickt, SITZUNGEN.planer);
    expect(aus.verweigert).toBeUndefined();
    expect(x(aus).zusatzurlaubSbv).toEqual({ ab: GEHEIM });
    expect(x(aus).urlaubVorarbeitgeber).toEqual({ 2026: 7 });
    expect(x(aus).urlaubsanspruchJahr).toBeUndefined();
    expect(x(aus).funktion).toBe("neu");
  });
  it("Leitung übernimmt ausdrücklich und entfernt den Zeitraum", () => {
    const geschickt = bestandFuerRolle(bestand(), sitz("leitung", "l1"));
    Object.assign(x(geschickt), { urlaubsanspruchJahr: { 2099: 35 }, zusatzurlaubSbv: null });
    const aus = zusammenfuehren(bestand(), geschickt, sitz("leitung", "l1"));
    expect(x(aus).urlaubsanspruchJahr).toEqual({ 2099: 35 });
    expect(x(aus).zusatzurlaubSbv).toBe(null);
    expect(x(aus).urlaubsanspruch).toBe(30);
  });
  it("Karte: nur für die Leitung, mit Herleitung und ausdrücklicher Übernahme", () => {
    const m = bestand().mandanten[0];
    const p = m.personen.find((q) => q.id === "x");
    p.arbeitszeitverteilung = [{ ab: "2020-01-01", tage: [0, 1, 2, 3, 4] }];
    const html = (rolle) => renderToStaticMarkup(createElement(UrlaubsanspruchKarte,
      { sitz: { person: { rolle }, mandant: m }, m, p, akt: {}, jahr: 2099 }));
    expect(html("planer")).toBe("");
    expect(html("subplaner")).toBe("");
    expect(html("leitung")).toContain("§ 208");
    expect(html("leitung")).toContain("für 2099 übernehmen");
  });
});

/* Bediendurchgang Sicherung 12.12.2026: Die Angaben nur für die Leitung gehen beim Zurückspielen mit auf den Stand der
   Sicherung; Vorschau und Rückfrage des Löschlaufs melden Fälliges nicht als schon gelöscht. */
const sicherPerson = (id, mehr = {}) => ({ id, vorname: "Test", nachname: id, status: "aktiv", eintritt: "2020-01-01", ...mehr });
const sicherBestand = (a1) => ({ mandanten: [{ id: "m1", name: "Testhaus", status: "aktiv", personen: [sicherPerson("l1", { rolle: "leitung" }), a1] }] });
const sicherSitzung = { rolle: "leitung", person: "l1", mandantId: "m1", betrieb: 0, bestand: "r1" };
const angaben = { zusatzurlaubSbv: { ab: "2025-01-01" }, urlaubVorarbeitgeber: { 2026: 5 } };

function zurueck(damals, jetzt, wer = sicherSitzung) {
  const alt = sicherBestand(damals);
  const sicherung = betriebsSicherung(alt, eigenerBetrieb(alt, sicherSitzung));
  const r = betriebWiederherstellen(sicherBestand(jetzt), sicherung, wer, { marke: "2026-12-12-10-00-00" });
  expect(r.verweigert).toBeUndefined();
  return r.bestand.mandanten[0].personen.find((p) => p.id === "a1");
}

describe("Zurückspielen: Urlaubsangaben nur für die Leitung", () => {
  it("seit der Sicherung gelöschte Angaben kommen zurück", () => {
    expect(zurueck(sicherPerson("a1", angaben), sicherPerson("a1"))).toMatchObject(angaben);
  });
  it("seit der Sicherung eingetragene Angaben gehen auf den Stand der Sicherung zurück", () => {
    const p = zurueck(sicherPerson("a1"), sicherPerson("a1", angaben));
    expect(p).not.toHaveProperty("zusatzurlaubSbv");
    expect(p).not.toHaveProperty("urlaubVorarbeitgeber");
  });
  it("eine anonymisierte Person bekommt sie nicht zurück", () => {
    const p = zurueck(sicherPerson("a1", angaben), sicherPerson("a1", { anonym: true }));
    expect(p).not.toHaveProperty("zusatzurlaubSbv");
    expect(p).not.toHaveProperty("urlaubVorarbeitgeber");
  });
});

describe("Bericht der Vorschau: noch nichts geschehen", () => {
  const m = { personen: [sicherPerson("a1")], abweichungen: { "a1|2020-01-02": "F" } };
  const plan = vorschau(m, "2026-12-12");
  it("Vorschau sagt „zu löschen“, der ausgeführte Lauf „gelöscht“", () => {
    expect(berichtstext(plan, { faellig: true })).toBe("1 Plan- oder Zeiteintrag zu löschen.");
    expect(berichtstext(plan)).toBe("1 Plan- oder Zeiteintrag gelöscht.");
  });
});

describe("Strenge Zahlprüfung in urlaubsBerechnung", () => {
  it("koerziert Booleans, Arrays und Leerstrings nicht zu gültigen Tagen", () => {
    for (const falsch of [true, false, [5], {}, "", "   "]) {
      expect(rechne({ arbeitstage: falsch }).fehlt, `arbeitstage ${String(falsch)}`).toBeTruthy();
      expect(rechne({ vorurlaub: falsch }).anrechnung, `vorurlaub ${String(falsch)}`).toBe(0);
    }
    // false/""/[] als mehrurlaub dürfen keinen vertraglichen Mehrurlaub auf 0 kürzen
    for (const falsch of [false, "", "   ", [], true]) {
      expect(rechne({ mehrurlaub: falsch }).mehr, `mehrurlaub ${String(falsch)}`).toBe(10);
    }
    expect(rechne({ referenz: true }).hinweise.some((t) => t.includes("unter dem gesetzlichen Mindesturlaub"))).toBe(false);
    expect(rechne({ referenz: true }).mehr).toBe(0);
    expect(rechne({ arbeitstage: "5", vorurlaub: "2", referenz: "30", mehrurlaub: "6" })).toMatchObject({ mindest: 18, anrechnung: 2, mehr: 6 });
  });
});
