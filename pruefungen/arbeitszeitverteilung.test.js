/* ==========================================================================
   ARBEITSZEITVERTEILUNG (Betreiberentscheidung 2026-12-12 Nr. 1)

   Beschäftigte ohne Schichtfolge: Urlaub und Krankheit werden nach der
   hinterlegten Verteilung gutgeschrieben; ohne Verteilung keine stillen 0 h,
   sondern ein gekennzeichneter, gemeldeter Fall. Mit Schichtfolge unverändert.
   Abgeschlossene Monate bleiben, wie sie abgeschlossen wurden. Die Wertform
   prüft der Server für jede Rolle; Altbestände ohne Feld laden.

   Mai 2026, Hessen: 21 Werktage, Feiertage 1. (Fr), 14. (Do), 25. (Mo).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { leererMandant } from "../src/lib/mandant-anlage.js";
import { sollStunden, istStunden, pruefen, urlaubskonto } from "../src/lib/fachlogik.js";
import { istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import { istTag, gutschriftStunden } from "../server/lib/engine/plan.mjs";
import { azvWertFehler, arbeitszeitverteilungWertFehler, azvTag, azvStunden, urlaubsReferenz, gutschriftGrundlage, AZV_UNGUELTIG_CODE, azvWochensumme }
  from "../server/lib/arbeitszeitverteilung.mjs";
import { zusammenfuehren, bestandFuerRolle } from "../server/lib/rechte.mjs";
import { projektionFuerFaden } from "../server/lib/planer-auftrag.mjs";
import { PLANER_PERSONENFELDER } from "../server/lib/engine/planer-uebernahme.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { VERSION } from "../src/migration.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OhneGutschriftHinweis, gutschriftHinweis, HINWEIS_OHNE_VERTEILUNG, HINWEIS_NUR_FREI } from "../src/ansichten/arbeitszeitverteilung.jsx";

const MAI = "2026-05";
const WOCHE = ["2026-05-04", "2026-05-08"];   // Mo–Fr ohne Feiertag
const WOCHE_TAGE = ["2026-05-04", "2026-05-05", "2026-05-06", "2026-05-07", "2026-05-08"];

function betrieb({ person = {}, abwesenheiten = [], abweichungen = {} } = {}) {
  const m = leererMandant("Erfunden", "sonstige");
  m.dienstarten = [{ ...m.dienstarten[0], id: "F", start: "06:00", ende: "14:30", pause: 30 }];
  m.zyklus = { tage: ["F"] };
  m.anker = "2026-01-05";
  const p = { id: "p1", vorname: "Erfundene", nachname: "Person", eintritt: "2026-01-01", wochenstunden: 40,
    urlaubsanspruch: 30, urlaubsuebertrag: 0, stundenuebertrag: 0, imSchichtdienst: false, qualifikationen: [],
    bereich: m.einheiten[0].id, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: m.einheiten[0].id }], ...person };
  m.personen = [p];
  m.abwesenheiten = abwesenheiten.map(([art, von, bis], i) => ({ id: `a${i}`, personId: "p1", art, von, bis }));
  m.abweichungen = Object.fromEntries(Object.entries(abweichungen).map(([d, id]) => [`p1|${d}`, id]));
  return { m, p };
}
const ist = ({ m, p }) => istStunden(m, p, MAI);
const MOFR = [0, 1, 2, 3, 4];

describe("Gutschrift ohne Schichtfolge nach der Arbeitszeitverteilung", () => {
  it.each([
    ["40 h / 5 Tage = 8 h", 40, MOFR, undefined, 40],
    ["20 h / 5 Tage = 4 h", 20, MOFR, undefined, 20],
    ["24 h / 3 Tage (Mo, Mi, Fr) = 8 h", 24, [0, 2, 4], undefined, 24],
    ["unterschiedliche Tageszeiten (Mo 10 h, Di 6 h)", 16, [0, 1], { 0: 10, 1: 6 }, 16],
  ])("%s: Urlaub Mo–Fr schreibt die Woche gut", (_, w, tage, stunden, erwartet) => {
    const x = betrieb({ person: { wochenstunden: w, arbeitszeitverteilung: [{ ab: "2026-01-01", tage, ...(stunden ? { stunden } : {}) }] },
      abwesenheiten: [["urlaub", ...WOCHE]] });
    expect(ist(x)).toMatchObject({ gutgeschrieben: erwartet, gesamt: erwartet });
    expect(ist(x).verteilungOffen).toBeUndefined();
  });

  it("Springer und Krankheit; Geschäftszimmer mit eingeteilten Diensten: die Stunden fallen nicht mehr ersatzlos weg", () => {
    const azv = [{ ab: "2026-01-01", tage: MOFR }];
    expect(ist(betrieb({ person: { springer: true, imSchichtdienst: true, arbeitszeitverteilung: azv }, abwesenheiten: [["krank", ...WOCHE]] })).gutgeschrieben).toBe(40);
    const eingeteilt = Object.fromEntries(["04", "05", "06", "07", "08"].map((t) => [`2026-05-${t}`, "F"]));
    expect(ist(betrieb({ person: { arbeitszeitverteilung: azv }, abweichungen: eingeteilt, abwesenheiten: [["urlaub", ...WOCHE]] })).gesamt).toBe(40);
  });

  it("Hinweis „nichts gutgeschrieben“: nur Anzeige für staff.edit; neue Betriebe mit nur freier Schichtfolge eingeschlossen", () => {
    const frei = betrieb({ person: { imSchichtdienst: true } });
    frei.m.zyklus = { wochen: 3, tage: new Array(21).fill("-") };
    expect(gutschriftHinweis(frei.m, frei.p, WOCHE[0])).toBe(HINWEIS_NUR_FREI);
    expect(gutschriftHinweis(frei.m, { ...frei.p, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: MOFR }] }, WOCHE[0])).toBeNull();
    const ohne = betrieb();
    expect(gutschriftHinweis(ohne.m, ohne.p, WOCHE[0])).toBe(HINWEIS_OHNE_VERTEILUNG);
    const mitAzv = betrieb({ person: { arbeitszeitverteilung: [{ ab: "2026-01-01", tage: MOFR }] } });
    expect(gutschriftHinweis(mitAzv.m, mitAzv.p, WOCHE[0])).toBeNull();
    const folge = betrieb({ person: { imSchichtdienst: true } });
    folge.m.zyklus = { tage: ["F", "-"] };
    expect(gutschriftHinweis(folge.m, folge.p, WOCHE[0])).toBeNull();
    const html = (rolle, art = "krank") => renderToStaticMarkup(createElement(OhneGutschriftHinweis,
      { sitz: { rolle, person: { ...frei.p, rolle }, mandant: frei.m }, m: frei.m, p: frei.p, art, von: WOCHE[0] }));
    expect(html("leitung")).toContain("Keine Gutschrift");
    expect(html("mitarbeiter")).toBe("");
    expect(html("leitung", "frei")).toBe("");
  });

  describe("Schichtfolge nur aus freien Tagen (neuer Betrieb)", () => {
    const eingeteilt = Object.fromEntries(["04", "05", "06", "07", "08"].map((t) => [`2026-05-${t}`, "F"]));
    const frei = (person = {}) => {
      const x = betrieb({ person: { imSchichtdienst: true, ...person }, abwesenheiten: [["urlaub", ...WOCHE]], abweichungen: eingeteilt });
      x.m.zyklus = { wochen: 3, tage: new Array(21).fill("-") };
      return x;
    };
    const azv = { arbeitszeitverteilung: [{ ab: "2026-01-01", tage: MOFR }] };
    const stand = (x) => ({ ist: ist(x).gesamt, urlaub: urlaubskonto(x.m, x.p, 2026).genommen });

    it("mit Verteilung gilt sie; ohne bleibt alles wie bisher; mit echter Folge ändert die Verteilung die Gutschrift nicht", () => {
      expect(stand(frei(azv))).toEqual({ ist: 40, urlaub: 5 });
      expect(stand(frei())).toEqual({ ist: 0, urlaub: 0 });
      expect(ist(frei()).verteilungOffen).toBeUndefined();
      const folge = frei(azv);
      folge.m.zyklus = { tage: ["F", "-"] };
      expect(gutschriftGrundlage(folge.m, folge.p, WOCHE[0])).toEqual({ folge: true });
    });

    it("vor und nach dem Stichtag schichtdienstAb gilt die Verteilung", () => {
      const x = frei({ ...azv, schichtdienstAb: "2026-05-06" });
      expect(stand(x)).toEqual({ ist: 40, urlaub: 5 });
    });

    it("abgeschlossene Monate ändern sich nicht: ohne oder vor der Regel abgeschlossen; mit der Regel abgeschlossen bleibt fest", () => {
      const zu = (x) => { x.m.monatsabschluss = { [MAI]: { abgeschlossen: true } }; x.m.istEingefroren = istEinfrieren(x.m, MAI); return x; };
      /* Ohne Verteilung abgeschlossen, danach hinterlegt. */
      const alt = zu(frei());
      const danach = { m: { ...alt.m, personen: [{ ...alt.p, ...azv }] }, p: { ...alt.p, ...azv } };
      expect(stand(danach)).toEqual(stand(alt));
      /* Vor dieser Regel abgeschlossen: Verteilung festgehalten (az), aber keine Gutschrift je Tag (gs). */
      const vorher = zu(frei(azv));
      for (const t of Object.values(vorher.m.istEingefroren)) if (t && typeof t === "object") { delete t.gs; if ("gg" in t) t.gg = t.ig = 0; }
      expect(stand({ m: structuredClone(vorher.m), p: vorher.p })).toEqual({ ist: 0, urlaub: 0 });   // Kopie: ohne Zwischenspeicher des Abschlusses
      /* Mit der Regel abgeschlossen: bleibt auch ohne Verteilung an der Person. */
      const neu = zu(frei(azv));
      const spaeter = { m: { ...neu.m, personen: [{ ...neu.p, arbeitszeitverteilung: null }] }, p: { ...neu.p, arbeitszeitverteilung: null } };
      expect(stand(spaeter)).toEqual({ ist: 40, urlaub: 5 });
    });
  });

  it("an Nicht-Arbeitstagen und Feiertagen keine Gutschrift (das Soll zählt Feiertage nicht)", () => {
    const x = betrieb({ person: { wochenstunden: 24, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0, 2, 3] }] },
      abwesenheiten: [["urlaub", "2026-05-11", "2026-05-17"]] });   // Mo 11., Mi 13., Do 14. = Christi Himmelfahrt
    expect(ist(x).gutgeschrieben).toBe(16);
    /* 17.12.2026, Betreiberentscheidung Planer Nr. 3 (Monatssoll nach dem Arbeitszeitmodell, server/lib/monatssoll.mjs): Das Soll folgt
       jetzt derselben Verteilung wie die Gutschrift — Mo, Mi, Do je 8 h; Mai 2026 hat 12 solche Tage, davon zwei Feiertage (Christi
       Himmelfahrt Do 14., Pfingstmontag 25.) ⇒ 10 · 8 = 80 h. Bisher pauschal 18 Werktage · 24/5 = 86,4 h (hier stand bis dahin
       „Soll unverändert“); der Erwartungswert ist bewusst mit der Regel geändert, die Prüfung der Gutschrift bleibt. */
    expect(sollStunden(x.m, x.p, MAI)).toBe(80);
  });

  it("unterjähriger Wechsel: ab dem Stichtag gilt der neue Eintrag", () => {
    const x = betrieb({ person: { arbeitszeitverteilung: [{ ab: "2026-01-01", tage: MOFR }, { ab: "2026-05-06", tage: [0, 1] }] },
      abwesenheiten: [["urlaub", ...WOCHE]] });
    /* Mo, Di 8 h (alt: 40/5); Mi–Fr nach neuem Eintrag keine Arbeitstage; Stunden aus 40 h / 2 Tage gälten erst ab Mo 11. */
    expect(ist(x).gutgeschrieben).toBe(16);
    expect(azvTag(x.p, "2026-05-11")).toEqual({ arbeitstag: true, stunden: 20 });
  });

  it("unbezahlte Abwesenheit schreibt nichts gut und meldet nichts", () => {
    const x = betrieb({ abwesenheiten: [["frei", ...WOCHE]] });
    expect(ist(x)).toMatchObject({ gutgeschrieben: 0 });
    expect(ist(x).verteilungOffen).toBeUndefined();
  });
});

describe("ohne Verteilung: gekennzeichnet statt still 0 h", () => {
  it("Gutschrift 0 h, verteilungOffen zählt die Tage, Befund mit Konfigurationsweg", () => {
    const x = betrieb({ abwesenheiten: [["urlaub", ...WOCHE]] });
    expect(ist(x)).toMatchObject({ gutgeschrieben: 0, verteilungOffen: 5 });
    const b = pruefen(x.m, "2026-05-01", "2026-05-31").filter((f) => f.art === "arbeitszeitverteilung");
    expect(b).toHaveLength(1);
    expect(b[0].text).toContain("Arbeitszeitverteilung");
  });
  it("Wochenende und Feiertag zählen nicht als Abwesenheitstage", () => {
    /* 11.–17.05.2026: Mo–So mit Christi Himmelfahrt am 14.05. */
    expect(ist(betrieb({ abwesenheiten: [["urlaub", "2026-05-11", "2026-05-17"]] })).verteilungOffen).toBe(4);
  });
  it("ungültiger Altwert zählt als nicht hinterlegt (kein unterstelltes Modell)", () => {
    const x = betrieb({ person: { arbeitszeitverteilung: [{ ab: "kaputt", tage: [9] }] }, abwesenheiten: [["urlaub", ...WOCHE]] });
    expect(ist(x)).toMatchObject({ gutgeschrieben: 0, verteilungOffen: 5 });
  });
});

describe("mit Schichtfolge unverändert", () => {
  it("eine hinterlegte Verteilung ändert die Gutschrift nach dem Plan nicht", () => {
    const ohne = betrieb({ person: { imSchichtdienst: true }, abwesenheiten: [["urlaub", "2026-05-11", "2026-05-17"]] });
    const mit = betrieb({ person: { imSchichtdienst: true, wochenstunden: 40, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0] }] },
      abwesenheiten: [["urlaub", "2026-05-11", "2026-05-17"]] });
    expect(ist(mit)).toEqual(ist(ohne));
    /* Erwartung bewusst geändert (Betreiberentscheidung 15.12.2026, Gutschrift = Tagessoll, keine Doppelgutschrift am Feiertag):
       bisher 56 h = 7 Plantage · 40/5 (auch am Feiertag 14.5., dessen Soll schon entfallen war). Jetzt 6 Diensttage ohne den
       Feiertag · Tagessoll der Folge (40 h / 7 Arbeitstage je Woche) = 34,29 h. Die Aussage des Tests bleibt: Eine hinterlegte
       Verteilung ändert bei einer Person mit Schichtfolge nichts (mit = ohne). */
    expect(ist(ohne).gutgeschrieben).toBe(34.29);
    expect(gutschriftGrundlage(mit.m, mit.p, "2026-05-11")).toEqual({ folge: true });
  });
});

describe("abgeschlossener Monat bleibt unverändert", () => {
  const abschluss = (x) => { x.m.monatsabschluss = { [MAI]: { abgeschlossen: true } }; x.m.istEingefroren = istEinfrieren(x.m, MAI); return x; };
  it("Verteilung nach dem Abschluss hinterlegt: Gutschrift, Konto und Soll wie zum Abschluss", () => {
    const x = abschluss(betrieb({ abwesenheiten: [["urlaub", ...WOCHE]] }));
    const vorher = { ist: ist(x), soll: sollStunden(x.m, x.p, MAI) };
    expect(vorher.ist).toMatchObject({ gutgeschrieben: 0, verteilungOffen: 5 });
    const p2 = { ...x.p, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: MOFR }] };
    const m2 = { ...x.m, personen: [p2] };
    expect(istStunden(m2, p2, MAI)).toEqual(vorher.ist);
    expect(sollStunden(m2, p2, MAI)).toBe(vorher.soll);
  });
  it("Abschluss mit Verteilung friert die Gutschrift ein (gs); spätere Änderung wirkt nicht", () => {
    const x = abschluss(betrieb({ person: { arbeitszeitverteilung: [{ ab: "2026-01-01", tage: MOFR }] }, abwesenheiten: [["urlaub", ...WOCHE]] }));
    expect(x.m.istEingefroren["p1|2026-05-04"]).toMatchObject({ gs: 8 });
    expect(x.m.istEingefroren["p1|2026-05"]).toMatchObject({ gg: 40 });
    const p2 = { ...x.p, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0] }], wochenstunden: 10 };
    expect(istStunden({ ...x.m, personen: [p2] }, p2, MAI).gutgeschrieben).toBe(40);
  });
  /* Erwartung bewusst geändert (Betreiberentscheidung 15.12.2026): Ein NEUER Abschluss hält bei Schichtfolge die Gutschrift in Höhe
     des Tagessolls fest (gt), damit eine spätere Änderung von Folge, Wochenstunden oder Regel den abgeschlossenen Monat nicht mehr
     erreicht. Die Felder der Verteilung (gs, vo) fehlen weiter. Ein ALTER Abschluss ohne gt rechnet unverändert (pl und w). */
  it("Freeze ohne Verteilung und mit Schichtfolge: Tageseintrag mit der festgehaltenen Gutschrift (gt), ohne Felder der Verteilung", () => {
    const x = abschluss(betrieb({ person: { imSchichtdienst: true }, abwesenheiten: [["urlaub", ...WOCHE]] }));
    expect(Object.keys(x.m.istEingefroren["p1|2026-05-04"]).sort()).toEqual(["a", "gt", "pl", "w"]);
  });
  it("Altabschluss mit Schichtfolge ohne gt: Gutschrift weiter Wochenstunden / 5 je Plantag (keine rückwirkende Änderung)", () => {
    const x = abschluss(betrieb({ person: { imSchichtdienst: true }, abwesenheiten: [["urlaub", ...WOCHE]] }));
    for (const k of Object.keys(x.m.istEingefroren)) if (x.m.istEingefroren[k] && typeof x.m.istEingefroren[k] === "object") delete x.m.istEingefroren[k].gt;
    for (const d of WOCHE_TAGE) expect(gutschriftStunden(istTag(x.m, x.p, d))).toBe(8);
  });
});

describe("Wertform und Schreibweg", () => {
  it("gültige und ungültige Formen", () => {
    expect(azvWertFehler(undefined)).toBeNull();
    expect(azvWertFehler(null)).toBeNull();
    expect(azvWertFehler([{ ab: "2026-01-01", tage: [0, 2], stunden: { 0: 8, 2: 4 } }])).toBeNull();
    for (const w of [{}, [{ ab: "2026-13-01", tage: [0] }], [{ ab: "2026-02-31", tage: [0] }], [{ ab: "2026-02-29", tage: [0] }],
      [{ ab: "2026-04-31", tage: [0] }], [{ ab: "2026-01-01", tage: [] }], [{ ab: "2026-01-01", tage: [0, 0] }],
      [{ ab: "2026-01-01", tage: [7] }], [{ ab: "2026-01-01", tage: [0], stunden: { 1: 8 } }], [{ ab: "2026-01-01", tage: [0], stunden: { 0: 0 } }],
      [{ ab: "2026-01-01", tage: [0], x: 1 }], [{ ab: "2026-01-01", tage: [0] }, { ab: "2026-01-01", tage: [1] }]])
      expect(azvWertFehler(w)).toBeTruthy();
    expect(azvWertFehler([{ ab: "2024-02-29", tage: [0] }])).toBeNull();
    expect(azvWochensumme({ ab: "2026-01-01", tage: [0, 2, 4] }, 24)).toBe(24);
  });

  const bestand = (person) => { const { m } = betrieb({ person }); m.id = "m1"; return { version: VERSION, mandanten: [m] }; };
  const LEITUNG = { rolle: "leitung", bestand: "t-azv", person: null, betrieb: 0, mandantId: "m1" };
  it("Leitung: gültige Verteilung wird gespeichert, ungültige 422 mit Code", () => {
    const g = bestand({});
    const gut = structuredClone(g); gut.mandanten[0].personen[0].arbeitszeitverteilung = [{ ab: "2026-01-01", tage: [0, 1, 2] }];
    const a = zusammenfuehren(g, gut, LEITUNG);
    expect(a.verweigert).toBeUndefined();
    expect(a.mandanten[0].personen[0].arbeitszeitverteilung).toEqual([{ ab: "2026-01-01", tage: [0, 1, 2] }]);
    const schlecht = structuredClone(g); schlecht.mandanten[0].personen[0].arbeitszeitverteilung = [{ ab: "2026-01-01", tage: ["Mo"] }];
    expect(zusammenfuehren(g, schlecht, LEITUNG)).toMatchObject({ code: AZV_UNGUELTIG_CODE, status: 422 });
  });
  it("Altbestand ohne Feld lädt und speichert; ein unverändert zurückgeschriebener Altwert blockiert nicht", () => {
    const g = bestand({});
    expect(zusammenfuehren(g, structuredClone(g), LEITUNG).verweigert).toBeUndefined();
    const alt = bestand({ arbeitszeitverteilung: "kaputt" });
    expect(arbeitszeitverteilungWertFehler(alt, structuredClone(alt))).toBeNull();
    expect(arbeitszeitverteilungWertFehler(null, alt)).toBeTruthy();
  });
});

/* Betreiberentscheidung 12.12. 19:00 Nr. 1: Die Verteilung geht an den Rechenfaden des Planers, sonst an niemanden zusätzlich. */
describe("Verteilung bei nur freier Folge: freie Tage, Planer-Projektion", () => {
  const nurFrei = (person) => {
    const tage = ["09", "10", "11", "12", "13", "14", "15", "16", "17"].map((t) => `2026-05-${t}`);
    const x = betrieb({ person: { imSchichtdienst: true, ...person }, abwesenheiten: [["urlaub", "2026-05-11", "2026-05-17"]],
      abweichungen: Object.fromEntries(tage.slice(2).map((d) => [d, "F"])) });   // Dienste auch am Feiertag und Wochenende eingeteilt
    x.m.zyklus = { wochen: 3, tage: new Array(21).fill("-") };
    return x;
  };
  const azv = { wochenstunden: 24, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0, 2, 3] }] };

  it("Nicht-Arbeitstage der Verteilung und Feiertage: keine Gutschrift, kein Urlaubstag; Arbeitstage genau einmal", () => {
    const x = nurFrei(azv);
    for (const d of ["2026-05-12", "2026-05-14", "2026-05-16", "2026-05-17"])   // Di, Himmelfahrt, Sa, So
      expect(gutschriftGrundlage(x.m, x.p, d), d).toEqual({ stunden: 0 });
    expect(ist(x)).toMatchObject({ gutgeschrieben: 16, gesamt: 16 });   // Mo, Mi je 8 h — nicht zusätzlich der eingeteilte Dienst
    expect(urlaubskonto(x.m, x.p, 2026).genommen).toBe(2);   // Mo, Mi; der Feiertag (Do) verbraucht keinen Urlaubstag
  });

  it("der Planerfaden rechnet wie der Server und erhält von der Person kein weiteres Feld", () => {
    const x = nurFrei({ ...azv, iban: "DE00", notiz: "n" });
    const b = projektionFuerFaden(x.m);
    expect(b.personen[0].arbeitszeitverteilung).toEqual(azv.arbeitszeitverteilung);
    expect(Object.keys(b.personen[0]).filter((k) => !PLANER_PERSONENFELDER.includes(k))).toEqual([]);
    expect(istStunden(b, b.personen[0], MAI)).toEqual(ist(x));
  });

  it("Lesesicht unverändert: fremde Personen (Beschäftigte, Betriebsrat) und Springer-Pool ohne Verteilung", () => {
    const x = nurFrei(azv);
    for (const rolle of ["mitarbeiter", "betriebsrat"])
      expect(bestandFuerRolle({ mandanten: [x.m] }, { rolle, person: "andere", mandantId: x.m.id }).mandanten[0].personen[0], rolle)
        .not.toHaveProperty("arbeitszeitverteilung");
  });

  it("nichts an externe Anbieter: die KI-Wege kennen weder Feld noch Planerprojektion", () => {
    const wurzel = new URL("../server/lib/intelligence/", import.meta.url);
    const dateien = readdirSync(wurzel, { recursive: true }).filter((f) => String(f).endsWith(".mjs"));
    expect(dateien.length).toBeGreaterThan(20);
    for (const f of dateien)
      expect(readFileSync(new URL(String(f), wurzel), "utf8"), String(f)).not.toMatch(/arbeitszeitverteilung|planer-auftrag|planer-uebernahme|PLANER_PERSONENFELDER/);
  });

  it("weisen Booleans, Arrays und leere Strings bei Wochenstunden und Urlaubsreferenz ab", () => {
    const eintrag = { ab: "2026-01-01", tage: [0, 2, 4] };
    for (const falsch of [true, false, [30], {}, "", "   ", NaN, Infinity, -5, 0]) {
      expect(azvStunden(eintrag, falsch, 0), String(falsch)).toBeNull();
      expect(urlaubsReferenz({ einstellungen: { urlaubsanspruch: falsch } }), String(falsch)).toBe(30);
    }
    expect(azvStunden(eintrag, "24", 0)).toBe(8);
    expect(urlaubsReferenz({ einstellungen: { urlaubsanspruch: "28" } })).toBe(28);
  });
});
