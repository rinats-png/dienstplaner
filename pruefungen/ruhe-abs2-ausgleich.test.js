/* ==========================================================================
   Betreiberentscheidung 12.12.2026 ab 19:00, Abschnitt 2 — § 5 Abs. 2 ArbZG:
   - erfüllter oder eingeplanter Ausgleich hebt die Elf-Stunden-Sperre auf (Bestätigung der Planung, keine Sperre);
   - höchstens eine Stunde, nur mit Hinterlegung; Ausgleich ≥ 12 h im Kalendermonat ODER in vier Wochen (28 Tage);
   - jeder Ausgleich nur einmal; Zustände erfüllt / geplant / offen / versäumt, geplant nie als erfüllt;
   - Selbstplanung sperrt weiter, Vorschläge nutzen die Ausnahme nicht, Planfreigabe zählt offene/versäumte als Unterschreitung;
   - Ist-Erfassung bleibt möglich.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { ABS2_FELD, ABS2_REGEL, ABS2_ENTFAELLT_REGEL as REGEL, abs2Hinterlegung, abs2InFrist, abs2Fristende, abs2Zuordnung, abs2Zustand, abs2Lage, istAbs2Verkuerzung }
  from "../server/lib/ruhezeit-ausnahme.mjs";
import { ruhezeitUnterschreitungen, ruhezeitVermerk } from "../server/lib/ruhezeit-freigabe.mjs";
import { einteilungsBefunde } from "../server/lib/fachpruefung.mjs";
import { BEFUND_KATALOG, SERVER_REGELN, sperrtBefund, serverSetztDurch } from "../server/lib/bestaetigungen.mjs";
import { fachpruefungUebermittlung } from "../server/lib/schutzdurchsetzung.mjs";
import { hindertVorschlag } from "../server/lib/engine/einsatz.mjs";
import { darfSelbstEintragen } from "../src/lib/selbstplanung.js";
import { freigabeRueckfrage, abs2Teile } from "../src/ansichten/freigabeleiste.jsx";
import { pruefErgebnis } from "../src/lib/entwurfsansicht.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Warndialog } from "../src/ansichten/warndialog.jsx";

const H = { bereich: "krankenhaus", nachweis: "Krankenhaus, § 5 Abs. 2 ArbZG", am: "2027-01-01T00:00:00.000Z", von: "l1" };
const HG = abs2Hinterlegung({ [ABS2_FELD]: H });

describe("Ausgleichszeitraum: Kalendermonat ODER 28 Kalendertage", () => {
  it("Kalendermonat: derselbe Monat, davor oder danach; Vormonat zählt nicht", () => {
    expect(abs2InFrist("2027-02-03", "2027-02-01")).toBe(true);
    expect(abs2InFrist("2027-02-03", "2027-02-28")).toBe(true);
    expect(abs2InFrist("2027-02-03", "2027-01-31")).toBe(false);
  });
  it("vier Wochen: bis Tag 28 nach der Verkürzung, Tag 29 nicht (kein pauschaler Monat)", () => {
    expect(abs2InFrist("2027-01-05", "2027-02-02")).toBe(true);              // 28 Tage
    expect(abs2InFrist("2027-01-05", "2027-02-03")).toBe(false);             // 29 Tage
    expect(abs2InFrist("2027-02-27", "2027-03-27")).toBe(true);
    expect(abs2InFrist("2027-02-27", "2027-03-28")).toBe(false);
    expect(abs2InFrist("2027-01-31", "2027-02-28")).toBe(true);              // ein Monat wäre 28.02. bis 03.03 — gezählt wird in Tagen
    expect(abs2InFrist("2027-01-31", "2027-03-01")).toBe(false);
  });
  it("Fristende: der spätere der beiden Tage", () => {
    expect(abs2Fristende("2027-01-05")).toBe("2027-02-02");
    expect(abs2Fristende("2027-01-02")).toBe("2027-01-31");
    expect(abs2Fristende("2027-02-01")).toBe("2027-03-01");
  });
  it("höchstens eine Stunde: 10 h ja, 9,99 h nein", () => {
    expect(istAbs2Verkuerzung(10)).toBe(true);
    expect(istAbs2Verkuerzung(9.99)).toBe(false);
    expect(istAbs2Verkuerzung(10.99)).toBe(true);
  });
});

describe("jeder Ausgleich nur einmal", () => {
  it("zwei Verkürzungen, ein Ausgleich: genau eine gedeckt", () => {
    const z = abs2Zuordnung([{ tag: "2027-02-02", stunden: 10.5 }, { tag: "2027-02-03", stunden: 10.5 }, { tag: "2027-02-10", stunden: 40 }]);
    expect([...z.values()].filter(Boolean)).toEqual(["2027-02-10"]);
    expect(z.get(0)).toBe("2027-02-10");
    expect(z.get(1)).toBeNull();
  });
  it("größtmögliche Zuordnung: die frühe Verkürzung weicht auf den späteren Ausgleich aus", () => {
    /* 10.01. und 31.01. konkurrieren um den Ausgleich am 20.01.; mit einem zweiten am 25.02. (nur für den 31.01. in
       28 Tagen) sind beide gedeckt, jeder Ausgleich genau einmal. */
    const ruhen = [{ tag: "2027-01-20", stunden: 12 }, { tag: "2027-01-31", stunden: 10 }, { tag: "2027-01-10", stunden: 10 }];
    const z = abs2Zuordnung(ruhen);
    expect(z.get(2)).toBe("2027-01-20");
    expect(z.get(1)).toBeNull();
    const zwei = abs2Zuordnung([...ruhen, { tag: "2027-02-25", stunden: 13 }]);
    expect(new Set([zwei.get(1), zwei.get(2)])).toEqual(new Set(["2027-01-20", "2027-02-25"]));
  });
  it("die verkürzte Ruhe selbst und Ruhen unter 12 h gleichen nicht aus", () => {
    expect(abs2Zuordnung([{ tag: "2027-02-02", stunden: 10.5 }, { tag: "2027-02-05", stunden: 11.99 }]).get(0)).toBeNull();
  });
});

describe("Zustände: erfüllt, geplant, offen, versäumt", () => {
  const z = (a, heute) => abs2Zustand(HG, 10.5, "2027-02-03", a, heute);
  it("erfüllt nur, wenn die Ausgleichsruhe vor heute endete; am Tag selbst noch geplant", () => {
    expect(z("2027-02-10", "2027-02-11")).toMatchObject({ erfuellt: true, zustand: "erfuellt" });
    expect(z("2027-02-10", "2027-02-10")).toMatchObject({ erfuellt: true, zustand: "geplant" });
    expect(z("2027-02-10", "2027-02-01").grund).toMatch(/Ausgleich geplant/);
  });
  it("offen bis einschließlich Fristende, danach versäumt", () => {
    expect(abs2Fristende("2027-02-03")).toBe("2027-03-03");
    expect(z(null, "2027-03-03")).toMatchObject({ erfuellt: false, zustand: "offen", fristende: "2027-03-03" });
    expect(z(null, "2027-03-04")).toMatchObject({ erfuellt: false, zustand: "versaeumt" });
  });
  it("ohne Hinterlegung oder über eine Stunde: kein Zustand, keine Ausnahme", () => {
    expect(abs2Zustand(abs2Hinterlegung({}), 10.5, "2027-02-03", "2027-02-10", "2027-02-01")).toMatchObject({ erfuellt: false, zustand: null });
    expect(abs2Zustand(HG, 9.5, "2027-02-03", "2027-02-10", "2027-02-01")).toMatchObject({ erfuellt: false, zustand: null });
  });
});

/* Plan: Spät 13–21, Früh 07:30–13:30 (10,5 h danach), Früh7 07:00 (10 h), Früh630 06:30 (9,5 h). */
const S = { id: "s", name: "Spät", kurz: "S", start: "13:00", ende: "21:00", pause: 0 };
const F = { id: "f", name: "Früh", kurz: "F", start: "07:30", ende: "13:30", pause: 0 };
const F7 = { id: "f7", name: "Früh 7", kurz: "F7", start: "07:00", ende: "13:00", pause: 0 };
const F6 = { id: "f6", name: "Früh 6:30", kurz: "F6", start: "06:30", ende: "12:30", pause: 0 };
const L = { id: "l", name: "Lang", kurz: "L", start: "07:30", ende: "21:00", pause: 0 };
const p = { id: "p1", vorname: "V", nachname: "N", einheitId: "e1", qualifikationen: [], rolle: "mitarbeiter" };
const betrieb = (abw, einst = { [ABS2_FELD]: H }) => ({ id: "m1", personen: [p], einheiten: [{ id: "e1", name: "E" }], dienstarten: [S, F, F7, F6, L],
  abwesenheiten: [], qualifikationen: [], anfragen: [], einstellungen: { maxFolge: 6, ...einst }, erfassung: {}, abweichungen: abw, freigaben: {} });
const ruhe = (m, da, d, heute = "2027-02-01") => einteilungsBefunde(m, p, da, d, { heute,
  dienstAm: (_, t) => (m.abweichungen[`p1|${t}`] || null), alleinOhnePartner: () => false }).filter((b) => /ruhezeit/i.test(b.regel));
const MIT_AUSGLEICH = { "p1|2027-02-08": "s", "p1|2027-02-15": "f" };

describe("Einteilung: Ausnahme hebt die Sperre nur mit erfülltem oder eingeplantem Ausgleich auf", () => {
  it("10,5 h, Hinterlegung, Ausgleich im Plan: ruhezeitAbs2 (Achtung, Bestätigung), kein ruhezeitGesetz", () => {
    const b = ruhe(betrieb(MIT_AUSGLEICH), F, "2027-02-09");
    expect(b.map((x) => x.regel)).toEqual([ABS2_REGEL]);
    expect(b[0]).toMatchObject({ stufe: "achtung", zustand: "geplant", ausgleich: "2027-02-15" });
    expect(b[0].text).toMatch(/Ausgleich geplant/);
    expect(sperrtBefund(ABS2_REGEL)).toBe(false);
    expect(SERVER_REGELN).toContain(ABS2_REGEL);
    expect(serverSetztDurch(ABS2_REGEL)).toBe(true);
    expect(hindertVorschlag(b[0])).toBe(true);                                // Vorschläge/Assistent nutzen sie nicht
    expect(BEFUND_KATALOG[ABS2_REGEL].quelle).toBe("§ 5 Abs. 2 ArbZG");
  });
  it("Ausgleich in der Vergangenheit: als erfüllt benannt", () => {
    const m = betrieb({ "p1|2027-02-01": "f", "p1|2027-02-04": "s" });     // Ruhe bis 04.02. ≥ 12 h, Verkürzung am 05.02.
    expect(ruhe(m, F, "2027-02-05", "2027-02-10")[0]).toMatchObject({ regel: ABS2_REGEL, zustand: "erfuellt" });
  });
  it("10 h ist die Grenze; 9,5 h bleibt gesperrt", () => {
    expect(ruhe(betrieb(MIT_AUSGLEICH), F7, "2027-02-09").map((x) => x.regel)).toEqual([ABS2_REGEL]);
    expect(ruhe(betrieb(MIT_AUSGLEICH), F6, "2027-02-09").map((x) => x.regel)).toEqual(["ruhezeitGesetz"]);
  });
  it("ohne Ausgleich im Plan, ohne Hinterlegung oder mit fremdem Bereich: Sperre bleibt", () => {
    expect(ruhe(betrieb({ "p1|2027-02-08": "s" }), F, "2027-02-09").map((x) => x.regel)).toEqual(["ruhezeitGesetz"]);
    expect(ruhe(betrieb(MIT_AUSGLEICH, {}), F, "2027-02-09").map((x) => x.regel)).toEqual(["ruhezeitGesetz"]);
    expect(ruhe(betrieb(MIT_AUSGLEICH, { [ABS2_FELD]: { ...H, bereich: "pflege" } }), F, "2027-02-09").map((x) => x.regel)).toEqual(["ruhezeitGesetz"]);
    expect(ruhe(betrieb(MIT_AUSGLEICH, { [ABS2_FELD]: { ...H, von: null } }), F, "2027-02-09").map((x) => x.regel)).toEqual(["ruhezeitGesetz"]);
  });
  it("ein schon vergebener Ausgleich trägt keine zweite Verkürzung", () => {
    /* L 07:30–21:00 täglich: 10,5 h je Nacht. 08.→09. ist schon verkürzt und hat den einzigen Ausgleich (bis 15.02.). */
    const m = betrieb({ "p1|2027-02-08": "l", "p1|2027-02-09": "l", "p1|2027-02-15": "l" });
    expect(abs2Lage(m.einstellungen, (t) => m.abweichungen[`p1|${t}`] || null, (id) => m.dienstarten.find((x) => x.id === id), "2027-02-09", "2027-02-01"))
      .toMatchObject({ erfuellt: true, ausgleich: "2027-02-15" });
    expect(ruhe(m, L, "2027-02-10").map((x) => x.regel)).toEqual(["ruhezeitGesetz"]);
  });
});

describe("strengere Vorgabe von Tarif oder Betrieb (über 11 h) bleibt neben der Ausnahme bestehen", () => {
  const streng = { [ABS2_FELD]: H, ruhezeit: 12 };
  const F1130 = { id: "f1130", name: "Früh 8:30", kurz: "F8", start: "08:30", ende: "14:30", pause: 0 };
  it("Einteilung: ruhezeitAbs2 hebt nur die gesetzliche Sperre auf, ruhezeitBetrieb wird zusätzlich gemeldet wie ohne Ausnahme", () => {
    const b = ruhe(betrieb(MIT_AUSGLEICH, streng), F, "2027-02-09");
    expect(b.map((x) => x.regel)).toEqual([ABS2_REGEL, "ruhezeitBetrieb"]);
    expect(b[1]).toMatchObject({ stufe: "achtung", quelle: "Ruhezeit 12,0 h laut Tarif oder Betrieb" });
    /* Vergleich ohne Ausnahme: 11,5 h unter der Vorgabe 12 h → derselbe Betriebsbefund. */
    const m = { ...betrieb(MIT_AUSGLEICH, streng), dienstarten: [S, F, F1130] };
    expect(ruhe(m, F1130, "2027-02-09").map((x) => [x.regel, x.stufe])).toEqual([["ruhezeitBetrieb", "achtung"]]);
  });
  it("ohne strengere Vorgabe kein Betriebsbefund", () => {
    expect(ruhe(betrieb(MIT_AUSGLEICH), F, "2027-02-09").map((x) => x.regel)).toEqual([ABS2_REGEL]);
  });
  it("Server: beide Befunde brauchen ihre Bestätigung; nur die Ausnahme bestätigt reicht nicht", () => {
    const alt = betrieb(MIT_AUSGLEICH, streng);
    const neu = { ...alt, abweichungen: { ...alt.abweichungen, "p1|2027-02-09": "f" } };
    const r = fachpruefungUebermittlung(alt, neu, "2027-02-01");
    expect(r && r.sperre).toBeFalsy();
    expect(r.warnungen[0].befunde.map((x) => x.regel).sort()).toEqual(["ruhezeitAbs2", "ruhezeitBetrieb"]);
    const nurAbs2 = { id: "b1", personId: "p1", datum: "2027-02-09", befunde: [{ regel: ABS2_REGEL }] };
    expect(fachpruefungUebermittlung(alt, { ...neu, bestaetigungen: [nurAbs2] }, "2027-02-01").warnungen[0].befunde.map((x) => x.regel)).toEqual(["ruhezeitBetrieb"]);
    const beide = { ...nurAbs2, befunde: [{ regel: ABS2_REGEL }, { regel: "ruhezeitBetrieb" }] };
    expect(fachpruefungUebermittlung(alt, { ...neu, bestaetigungen: [beide] }, "2027-02-01")).toBeNull();
  });
  it("Selbstplanung sperrt; Freigabe zählt wie bisher nur die gesetzliche Einordnung", () => {
    const runde = { id: "r", monat: "2027-02", status: "offen", eintraege: [] };
    expect(darfSelbstEintragen(betrieb(MIT_AUSGLEICH, streng), runde, "p1", "2027-02-09", "f")).toMatchObject({ darf: false });
    const plan = { ...MIT_AUSGLEICH, "p1|2027-02-09": "f" };
    expect(ruhezeitUnterschreitungen(betrieb(plan, streng), "2027-02", { heute: "2027-02-01" }))
      .toMatchObject(ruhezeitUnterschreitungen(betrieb(plan), "2027-02", { heute: "2027-02-01" }));
  });
});

describe("Server, Selbstplanung, Ist-Erfassung", () => {
  const heute = "2027-02-01";
  it("Server: mit Ausgleich verlangt die Einteilung eine Bestätigung (409), keine Sperre; ohne Ausgleich 403", () => {
    const alt = betrieb(MIT_AUSGLEICH);
    const neu = { ...alt, abweichungen: { ...alt.abweichungen, "p1|2027-02-09": "f" } };
    const r = fachpruefungUebermittlung(alt, neu, heute);
    expect(r && r.sperre).toBeFalsy();
    expect(r.warnungen[0].befunde.map((b) => b.regel)).toEqual([ABS2_REGEL]);
    const best = { id: "b1", personId: "p1", datum: "2027-02-09", befunde: [{ regel: ABS2_REGEL }] };
    expect(fachpruefungUebermittlung(alt, { ...neu, bestaetigungen: [best] }, heute)).toBeNull();
    const ohne = betrieb({ "p1|2027-02-08": "s" });
    expect(fachpruefungUebermittlung(ohne, { ...ohne, abweichungen: { ...ohne.abweichungen, "p1|2027-02-09": "f" } }, heute).sperre).toMatch(/Ruhezeit/);
  });
  it("Selbstplanung kennt die Ausnahme nicht: gesperrt", () => {
    const runde = { id: "r", monat: "2027-02", status: "offen", eintraege: [] };
    const aus = darfSelbstEintragen(betrieb(MIT_AUSGLEICH), runde, "p1", "2027-02-09", "f");
    expect(aus).toMatchObject({ darf: false });
    expect(aus.grund).toMatch(/Ruhezeit/);
  });
  it("Ist-Erfassung bleibt möglich: tatsächliche Zeit nach verkürzter Ruhe wird nicht abgewiesen", () => {
    const alt = betrieb({ "p1|2027-02-08": "s", "p1|2027-02-09": "f" });
    expect(fachpruefungUebermittlung(alt, { ...alt, erfassung: { "p1|2027-02-09": { start: "06:00", ende: "13:30", pause: 0 } } }, heute)).toBeNull();
  });
});

describe("Planfreigabe: Zustände getrennt, geplant nie als erfüllt, jeder Ausgleich einmal", () => {
  const plan = { "p1|2027-02-08": "s", "p1|2027-02-09": "f", "p1|2027-02-15": "f" };
  const r = (abw, heute, einst) => ruhezeitUnterschreitungen(betrieb(abw, einst), "2027-02", { heute });
  it("geplant vor dem Ausgleich, erfüllt danach", () => {
    expect(r(plan, "2027-02-01")).toMatchObject({ unterschreitungen: 0, ausnahmenAbs2: 1, abs2: { geplant: 1, erfuellt: 0 } });
    expect(r(plan, "2027-02-20")).toMatchObject({ unterschreitungen: 0, ausnahmenAbs2: 1, abs2: { geplant: 0, erfuellt: 1 } });
  });
  it("offen und versäumt zählen als Unterschreitung", () => {
    const ohne = { "p1|2027-02-08": "s", "p1|2027-02-09": "f" };
    expect(r(ohne, "2027-03-09")).toMatchObject({ unterschreitungen: 1, ausnahmenAbs2: 0, abs2: { offen: 1, versaeumt: 0 } });
    expect(r(ohne, "2027-03-10")).toMatchObject({ unterschreitungen: 1, ausnahmenAbs2: 0, abs2: { offen: 0, versaeumt: 1 } });
  });
  it("zwei Verkürzungen, ein Ausgleich: eine Ausnahme, eine Unterschreitung", () => {
    const x = r({ "p1|2027-02-08": "l", "p1|2027-02-09": "l", "p1|2027-02-10": "l", "p1|2027-02-15": "l" }, "2027-02-01");
    expect(x).toMatchObject({ unterschreitungen: 1, ausnahmenAbs2: 1, abs2: { geplant: 1, offen: 1 } });
  });
  it("Vermerk mit Zuständen; Rückfrage nennt geplant und offen getrennt", () => {
    const v = ruhezeitVermerk(betrieb(plan), "2027-02", new Date("2027-02-01T08:00:00Z"));
    expect(v).toMatchObject({ unterschreitungen: 0, ausnahmenAbs2: 1, abs2: { geplant: 1, erfuellt: 0, offen: 0, versaeumt: 0 } });
    const t = freigabeRueckfrage(0, 0, { unterschreitungen: 1, ausnahmenAbs2: 1, abs2: { erfuellt: 0, geplant: 1, offen: 1, versaeumt: 0 } });
    expect(t).toMatch(/1 Ausgleich offen/);
    expect(t).toMatch(/1 Ausgleich geplant/);
    expect(t).not.toMatch(/erfüllt\)/);
    expect(abs2Teile({ ausnahmenAbs2: 1 }, ["erfuellt"])).toBe("");          // alter Vermerk ohne Zustände
  });
  it("Entwurfsmodell: Prüfergebnis reicht die Zustände durch, alte Antworten ohne Zustände bleiben gültig", () => {
    const d = { ok: true, aenderungen: 1, betroffene: 1, konflikte: 0, befunde: { sperrend: 0, warnend: 0 } };
    expect(pruefErgebnis({ ...d, ruhezeit: { unterschreitungen: 0, ausnahmenAbs2: 1, abs2: { geplant: 1 } } }).ruheAbs2Zustaende).toEqual({ geplant: 1 });
    expect(pruefErgebnis({ ...d, ruhezeit: { unterschreitungen: 0, ausnahmenAbs2: 1 } }).ruheAbs2Zustaende).toBeNull();
  });
});

describe("Jugendliche und Mutterschutz: keine Verkürzung nach § 5 Abs. 2 ArbZG", () => {
  const mit = (extra) => { const m = betrieb(MIT_AUSGLEICH); m.personen = [{ ...p, ...extra }]; return m; };
  const ruheP = (m, da, d) => einteilungsBefunde(m, m.personen[0], da, d, { heute: "2027-02-01",
    dienstAm: (_, t) => (m.abweichungen[`p1|${t}`] || null), alleinOhnePartner: () => false }).filter((b) => /ruhezeit/i.test(b.regel));
  it("Einteilung: Sperre bleibt trotz Hinterlegung und Ausgleich", () => {
    expect(ruheP(mit({ geburtsdatum: "2010-06-01" }), F, "2027-02-09").map((x) => x.regel)).toEqual(["ruhezeitGesetz"]);
    expect(ruheP(mit({ mutterschutz: true }), F, "2027-02-09").map((x) => x.regel)).toEqual(["ruhezeitGesetz"]);
    expect(ruheP(mit({ geburtsdatum: "1990-06-01" }), F, "2027-02-09").map((x) => x.regel)).toEqual([ABS2_REGEL]);
  });
  it("Planfreigabe: zählt als Unterschreitung, nicht als Ausnahme", () => {
    const m = mit({ mutterschutz: true });
    Object.assign(m.abweichungen, { "p1|2027-02-09": "f" });
    expect(ruhezeitUnterschreitungen(m, "2027-02", { heute: "2027-02-01" })).toMatchObject({ unterschreitungen: 1, ausnahmenAbs2: 0 });
  });
});

/* Entscheidung 12.12.2026: Nimmt eine spätere Einteilung einer Verkürzung ihren eingeplanten Ausgleich, wird das beim
   Einplanen benannt — Bestätigung wie sonst, keine Sperre, der Server maßgeblich. */
describe("entfallender Ausgleich", () => {
  const art = (id, start, ende) => ({ id, name: id, kurz: id, start, ende, pause: 0 });
  /* 08. Spät → 09. Lang: 10,5 h (Verkürzung). Ausgleich: die freie Zeit vom 09. bis 11. Mitte 08:30–20:00 am 10. lässt
     davor und danach je 11,5 h — nicht verkürzt, aber auch kein Ausgleich. */
  const ARTEN = [art("s", "13:00", "21:00"), art("l", "07:30", "21:00"), art("f", "07:30", "13:30"), art("m", "08:30", "20:00"),
    art("k", "10:00", "14:00")];
  const da = (id) => ARTEN.find((x) => x.id === id);
  const PLAN = { "p1|2027-02-08": "s", "p1|2027-02-09": "l", "p1|2027-02-11": "f" };
  const betrieb = (abw = PLAN, einst = { [ABS2_FELD]: H }) => ({ id: "m1", personen: [p], einheiten: [{ id: "e1", name: "E" }],
    dienstarten: ARTEN, abwesenheiten: [], qualifikationen: [], anfragen: [], einstellungen: { maxFolge: 6, ...einst }, erfassung: {},
    abweichungen: abw, freigaben: {} });
  const befunde = (m, id, d) => einteilungsBefunde(m, p, da(id), d, { heute: "2027-02-01",
    dienstAm: (_, t) => m.abweichungen[`p1|${t}`] || null, alleinOhnePartner: () => false }).filter((b) => b.regel === REGEL);
  const mit = (m, tag, id) => ({ ...m, abweichungen: { ...m.abweichungen, [`p1|${tag}`]: id } });

  describe("Einteilung auf den Ruheraum eines eingeplanten Ausgleichs", () => {
    it("nennt den entfallenden Ausgleich und die Verkürzung; Achtung mit Bestätigung, keine Sperre", () => {
      const b = befunde(betrieb(), "m", "2027-02-10");
      expect(b).toHaveLength(1);
      expect(b[0].text).toMatch(/Ruhe bis 11\.02\..*am 09\.02\..*Ausgleich offen, Frist bis 09\.03\./);
      expect(b[0].stufe).toBe("achtung");
      expect(sperrtBefund(REGEL)).toBe(false);
      expect(serverSetztDurch(REGEL)).toBe(true);
      expect(hindertVorschlag(b[0])).toBe(true);
    });
    it("kein Befund, wenn ein Ausgleich bleibt, ohne Hinterlegung oder wenn er schon fehlte", () => {
      expect(befunde(betrieb(), "k", "2027-02-10")).toEqual([]);                                        // 13 h davor
      expect(befunde(betrieb({ ...PLAN, "p1|2027-02-20": "f" }), "m", "2027-02-10")).toEqual([]);       // anderer Ausgleich
      expect(befunde(betrieb(PLAN, {}), "m", "2027-02-10")).toEqual([]);
      expect(befunde(betrieb(mit(betrieb(), "2027-02-10", "m").abweichungen), "m", "2027-02-10")).toEqual([]);   // schon eingeplant
    });
    it("Server: Bestätigung verlangt, mit benanntem Ausgleich; mit Bestätigung gespeichert", () => {
      const alt = betrieb(), neu = mit(alt, "2027-02-10", "m");
      const r = fachpruefungUebermittlung(alt, neu, "2027-02-01");
      expect(r && r.sperre).toBeFalsy();
      expect(r.warnungen.map((w) => [w.datum, w.befunde.map((b) => b.regel)])).toEqual([["2027-02-10", [REGEL]]]);
      expect(r.warnungen[0].befunde[0].text).toMatch(/Ruhe bis 11\.02\./);
      const best = { id: "b1", personId: "p1", datum: "2027-02-10", befunde: [{ regel: REGEL }] };
      expect(fachpruefungUebermittlung(alt, { ...neu, bestaetigungen: [best] }, "2027-02-01")).toBeNull();
    });
    it("Server: nur an der verursachenden Einteilung, nicht an unbeteiligten desselben Speicherns", () => {
      const alt = betrieb(), neu = mit(mit(alt, "2027-02-10", "m"), "2027-03-25", "f");
      expect(fachpruefungUebermittlung(alt, neu, "2027-02-01").warnungen.map((w) => w.datum)).toEqual(["2027-02-10"]);
    });
    it("Ist-Erfassung bleibt unberührt", () => {
      const alt = mit(betrieb(), "2027-02-10", "m");
      expect(fachpruefungUebermittlung(alt, { ...alt, erfassung: { "p1|2027-02-10": { start: "08:30", ende: "20:00", pause: 0 } } }, "2027-02-01")).toBeNull();
    });
  });
});

describe("fehlender Ausgleich und Dialogtext", () => {
  const OHNE = { "p1|2027-02-08": "s" };
  it("die Sperre nennt den fehlenden Ausgleich samt Frist — auch in der Antwort des Servers", () => {
    expect(ruhe(betrieb(OHNE), F, "2027-02-09")[0].text).toMatch(/Ausgleich nach § 5 Abs\. 2 ArbZG fehlt .*Frist bis 09\.03\./);
    const alt = betrieb(OHNE);
    expect(fachpruefungUebermittlung(alt, { ...alt, abweichungen: { ...OHNE, "p1|2027-02-09": "f" } }, "2027-02-01").sperre).toMatch(/Ausgleich .* fehlt/);
    expect(ruhe(betrieb(OHNE, {}), F, "2027-02-09")[0].text).not.toMatch(/Ausgleich/);                // ohne Hinterlegung
    expect(ruhe(betrieb(OHNE), F6, "2027-02-09")[0].text).not.toMatch(/Ausgleich/);                   // über eine Stunde
  });
  const dialog = (m) => {
    const befunde = ruhe(m, F, "2027-02-09").map((b) => ({ ...b, sperrt: sperrtBefund(b.regel) }));
    return renderToStaticMarkup(createElement(Warndialog, { sitz: { rolle: "leitung", mandant: m }, onClose() {},
      vorgang: { titel: "Einteilung prüfen", knopf: "Einteilen", geprueft: [{ personId: "p1", person: p, datum: "2027-02-09", dienstId: "f", befunde }] } }));
  };
  it("sperrend: der Dialog behauptet nicht, CENTRIC sperre nicht", () => {
    const t = dialog(betrieb(OHNE));
    expect(t).toMatch(/Diese Einteilung ist gesperrt\. Lies/);
    expect(t).toMatch(/Ausgleich nach § 5 Abs\. 2 ArbZG fehlt/);
    expect(t).not.toMatch(/sperrt nicht|sperrt hier nicht|dennoch|Dennoch/);
  });
  it("bestätigbar: ändern oder dennoch fortfahren", () => {
    const t = dialog(betrieb(MIT_AUSGLEICH));
    expect(t).toMatch(/CENTRIC sperrt hier nicht/);
    expect(t).toMatch(/Dennoch übernehmen/);
    expect(t).not.toMatch(/ist gesperrt/);
  });
});

describe("Dienstart ohne Uhrzeiten als Ausgleich", () => {
  it("zählt nicht als Ausgleichsruhe >= 12 h (fail-closed bei fehlenden oder ungültigen Zeiten)", () => {
    const OHNE_ZEIT = { id: "oz", name: "Ohne Zeit", kurz: "O", start: "", ende: "", pause: 0 };
    const TEIL_ZEIT = { id: "tz", name: "Teilzeit", kurz: "T", start: "08:00", ende: "", pause: 0 };
    const arten = { s: S, f: F, oz: OHNE_ZEIT, tz: TEIL_ZEIT };
    const plan = { "2027-02-08": "s", "2027-02-09": "f", "2027-02-10": "oz", "2027-02-11": "f" };
    const l = abs2Lage({ [ABS2_FELD]: H }, (d) => plan[d] || null, (id) => arten[id] || null, "2027-02-09", "2027-02-01");
    expect(l).toMatchObject({ erfuellt: false, zustand: "offen", ausgleich: null });

    const planLang = { "2027-02-08": "s", "2027-02-09": "f", "2027-02-10": "tz", "2027-02-14": "f" };
    const lLang = abs2Lage({ [ABS2_FELD]: H }, (d) => planLang[d] || null, (id) => arten[id] || null, "2027-02-09", "2027-02-01");
    expect(lLang).toMatchObject({ erfuellt: false, zustand: "offen", ausgleich: null });
  });
});
