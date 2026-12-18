/* ==========================================================================
   EIGENES SOLL DER TEILROLLEN BEI PLANWIRKUNG (server/lib/schichtfolge-teilrollen.mjs sollFuerEigenePerson, monatssoll.mjs
   sollServerSetzen)

   Befund (Durchspielen des Jahreswechsels 2026/2027, isolierter Wegwerfserver): Beschäftigte und Schichtverantwortung rechnen
   nicht selbst nach den Schichtmodellen (sie kennen die Zuordnungen anderer nicht). Ihr Monatssoll und Stundenkonto folgten deshalb
   der Betriebsfolge bzw. den Werktagen — bei Wochenend- und Nachtmodellen andere Zahlen als Leitung, Planung und Lohnexport
   (Beispiel Januar 2027, 25 h Wochenendmodell: 100 h statt 125 h). Jetzt schickt der Server das Tagessoll der EIGENEN Person.

   1. Die Reihe des Servers = das Tagessoll der Rechenstelle, wo sie nach der Folge rechnet; sonst null (die Oberfläche rechnet selbst).
   2. Die Oberfläche (Wirkung aus, wie bei Teilrollen) rechnet mit der Reihe Monatssoll und Konto wie die volle Rolle; ohne Reihe das
      bisherige Soll (Gegenprobe); andere Personen bleiben unberührt.
   3. Keine Reihe: Wirkung aus, Betrieb gesperrt, volle Rolle, Betriebsrat, Betreiber, Springer, nur Betriebsmodell, unbekannte Person.
   4. Ungültige Angaben des Servers gelten als keine Angabe.
   Nur erfundene Daten; feste Tage, keine Systemuhr.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { leererMandant } from "../src/lib/mandant-anlage.js";
import { sollMonat, sollTag, sollServerSetzen, sollZeitraum, gutschriftTag } from "../server/lib/monatssoll.mjs";
import { sollFuerEigenePerson, schichtfolgeFuerSicht, SOLL_FENSTER } from "../server/lib/schichtfolge-teilrollen.mjs";
import { schichtmodellWirkungSetzen, schichtmodellStichtagSetzen, schichtfolgeServerSetzen } from "../server/lib/fachpruefung.mjs";
import { sollStunden, stundenkonto } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";

const HEUTE = "2027-01-12";
afterEach(() => { schichtmodellWirkungSetzen(false); schichtmodellStichtagSetzen(null); sollServerSetzen(null); schichtfolgeServerSetzen(null); });
const voll = () => { schichtmodellWirkungSetzen(() => true); schichtmodellStichtagSetzen("2027-01-01"); };
const teil = () => { schichtmodellWirkungSetzen(false); schichtmodellStichtagSetzen(null); };

function betrieb() {
  const m = leererMandant("Erfunden", "pflege");
  m.bundesland = "HE";
  const d0 = m.dienstarten[0];
  m.dienstarten = ["F", "S", "N"].map((id) => ({ ...d0, id, kurz: id, name: id, start: "06:00", ende: "14:30", pause: 30 }));
  m.zyklus = null; m.anker = "2025-12-29";                                    // Betrieb ohne Betriebsfolge: Plan und Soll je Person
  m.einheiten = [{ ...m.einheiten[0] }];
  m.einstellungen = { ...m.einstellungen, sollWochenstunden: 39, kontobeginn: "2026-10-01" };
  m.schichtmodelle = [
    { id: "we", name: "Wochenende", tage: ["-", "-", "-", "-", "-", "F", "F"] },
    { id: "nacht", name: "Nacht 7/7", tage: [...Array(7).fill("N"), ...Array(7).fill("-")] },
  ];
  const e = m.einheiten[0].id;
  const P = (id, w, extra = {}) => ({ id, vorname: id, nachname: id, eintritt: "2026-01-01", wochenstunden: w, imSchichtdienst: true, urlaubsanspruch: 30,
    urlaubsuebertrag: 0, stundenuebertrag: 0, bereich: e, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: e }], ...extra });
  const Z = (modellId, versatz) => [{ id: `z-${modellId}`, modellId, gueltigAb: "2027-01-01", gueltigBis: null, versatz }];
  m.personen = [P("we", 25, { schichtmodellZuordnungen: Z("we", 4) }), P("nacht", 39, { schichtmodellZuordnungen: Z("nacht", 0) }),
    P("betrieb", 39), P("springer", 30, { springer: true, schichtmodellZuordnungen: Z("we", 4) })];
  m.abwesenheiten = []; m.abweichungen = {};
  return m;
}
const p = (m, id) => m.personen.find((x) => x.id === id);

describe("1. Die Reihe des Servers", () => {
  it("Wochenendmodell: Tagessoll 12,5 h an Samstag und Sonntag, Feiertag Freitag 01.01. null Stunden, Fenster ab Wirkungsbeginn", () => {
    voll();
    const m = betrieb();
    const r = sollFuerEigenePerson(m, "we", HEUTE, { rolle: "mitarbeiter" });
    expect(r).not.toBeNull();
    expect(r.person).toBe("we");
    expect(r.von).toBe("2027-01-01");                                         // nie vor dem Wirkungsbeginn
    expect(r.bis).toBe(addDays(HEUTE, SOLL_FENSTER.nachTage));
    expect(r.h).toHaveLength(Math.round((Date.parse(r.bis) - Date.parse(r.von)) / 86400000) + 1);
    expect(r.h.slice(0, 4)).toEqual([0, 12.5, 12.5, 0]);                      // Fr 01.01. (Feiertag, Werktag), Sa, So, Mo
  });
  it("jeder Tag der Reihe ist das Tagessoll der Rechenstelle (volle Rolle), Nachtmodell eingeschlossen", () => {
    voll();
    const m = betrieb();
    for (const pid of ["we", "nacht"]) {
      const r = sollFuerEigenePerson(m, pid, HEUTE, { rolle: "mitarbeiter" });
      r.h.forEach((v, i) => { const d = addDays(r.von, i); expect(v, `${pid} ${d}`).toBe(Math.round(sollTag(m, p(m, pid), d).stunden * 10000) / 10000); });
    }
    expect(sollFuerEigenePerson(m, "nacht", HEUTE, { rolle: "mitarbeiter" }).h[1]).toBeCloseTo(11.1429, 3);   // 39 h / 3,5 Arbeitstage
  });
});

describe("2. Die Oberfläche der Teilrolle rechnet damit wie die volle Rolle", () => {
  it("Monatssoll Januar und Februar: mit Reihe = volle Rolle (125 h und 100 h); ohne Reihe das bisherige Werktagesoll (Gegenprobe)", () => {
    const m = betrieb();
    voll();
    const vollJan = sollMonat(m, p(m, "we"), "2027-01"), vollFeb = sollMonat(m, p(m, "we"), "2027-02");
    expect(vollJan).toBe(125);
    expect(vollFeb).toBe(100);
    const reihe = sollFuerEigenePerson(m, "we", HEUTE, { rolle: "mitarbeiter" });
    teil();                                                                   // die Teilrolle schaltet die Wirkung nicht ein
    expect(sollMonat(m, p(m, "we"), "2027-01")).toBe(100);                    // vorher: 25 h / 5 je Werktag, nicht 125 h
    sollServerSetzen(reihe);
    expect(sollMonat(m, p(m, "we"), "2027-01")).toBe(vollJan);
    expect(sollMonat(m, p(m, "we"), "2027-02")).toBe(vollFeb);
    expect(sollZeitraum(m, p(m, "we"), "2027-01-01", "2027-01-12")).toBe(50);   // zwei Wochenenden: 02./03. und 09./10.
    expect(gutschriftTag(m, p(m, "we"), "2027-01-02")).toMatchObject({ grundlage: "folge", stunden: 12.5 });
    /* Andere Personen und Tage vor dem Wirkungsbeginn: unverändert die bisherige Rechnung. */
    expect(sollMonat(m, p(m, "betrieb"), "2027-01")).toBe((() => { sollServerSetzen(null); return sollMonat(m, p(m, "betrieb"), "2027-01"); })());
    sollServerSetzen(reihe);
    expect(sollMonat(m, p(m, "we"), "2026-12")).toBe(110);
  });
  it("Nachtmodell: Soll und Stundenkonto der Teilrolle gleich dem der vollen Rolle", () => {
    const m = betrieb();
    voll();
    const reihe = sollFuerEigenePerson(m, "nacht", HEUTE, { rolle: "mitarbeiter" });
    const sollVoll = sollStunden(m, p(m, "nacht"), "2027-01");
    const kontoVoll = mitTagesdatum(HEUTE, () => stundenkonto(m, p(m, "nacht"), "2027-01"));
    const folge = schichtfolgeFuerSicht(m, m, HEUTE, undefined, { rolle: "mitarbeiter" });   // der Dienst des Servers (Plan der Teilrolle)
    expect(sollVoll).toBeCloseTo(178.29, 2);
    const m2 = betrieb();                                                     // frischer Betrieb: kein Zwischenspeicher der vollen Rechnung
    teil();
    expect(sollStunden(m2, p(m2, "nacht"), "2027-01")).toBe(156);             // Werktage: 39 h / 5 · 20
    sollServerSetzen(reihe); schichtfolgeServerSetzen(folge);
    const m3 = betrieb();
    expect(sollStunden(m3, p(m3, "nacht"), "2027-01")).toBeCloseTo(sollVoll, 2);
    expect(mitTagesdatum(HEUTE, () => stundenkonto(m3, p(m3, "nacht"), "2027-01"))).toBe(kontoVoll);
  });
});

describe("3. Wann es keine Reihe gibt", () => {
  it("Wirkung aus, Betrieb gesperrt, volle Rollen, Betriebsrat, Betreiber, Springer, nur Betriebsmodell, unbekannte Person", () => {
    const m = betrieb();
    teil();
    expect(sollFuerEigenePerson(m, "we", HEUTE, { rolle: "mitarbeiter" })).toBeNull();                   // Wirkung aus
    schichtmodellWirkungSetzen(() => true); schichtmodellStichtagSetzen(() => false);
    expect(sollFuerEigenePerson(m, "we", HEUTE, { rolle: "mitarbeiter" })).toBeNull();                   // für diesen Betrieb gesperrt
    voll();
    for (const rolle of ["leitung", "planer", "betriebsrat", "betreiber"]) expect(sollFuerEigenePerson(m, "we", HEUTE, { rolle }), rolle).toBeNull();
    expect(sollFuerEigenePerson(m, "springer", HEUTE, { rolle: "mitarbeiter" })).toBeNull();
    expect(sollFuerEigenePerson(m, "betrieb", HEUTE, { rolle: "mitarbeiter" })).toBeNull();               // folgt nur dem Betriebsmodell
    expect(sollFuerEigenePerson(m, "unbekannt", HEUTE, { rolle: "mitarbeiter" })).toBeNull();
    expect(sollFuerEigenePerson(m, null, HEUTE, { rolle: "mitarbeiter" })).toBeNull();
    expect(sollFuerEigenePerson(m, "we", "kein Tag", { rolle: "mitarbeiter" })).toBeNull();
    expect(sollFuerEigenePerson(m, "we", HEUTE, { rolle: "subplaner" })).not.toBeNull();                // Schichtverantwortung: die eigene Person
  });
  it("vor dem Wirkungsbeginn gibt es keine Angabe (alles null) — heute weit davor", () => {
    voll();
    const m = betrieb();
    expect(sollFuerEigenePerson(m, "we", "2026-06-01", { rolle: "mitarbeiter" })).toBeNull();
  });
});

describe("4. Ungültige Angaben des Servers", () => {
  it("falsche Länge, Nicht-Zahlen, unplausible Werte, falsche Typen: keine Angabe, das bisherige Soll gilt", () => {
    const m = betrieb();
    teil();
    const gut = { person: "we", von: "2027-01-01", bis: "2027-01-03", h: [0, 12.5, 12.5] };
    for (const schlecht of [null, [], "x", { ...gut, h: [0, 12.5] }, { ...gut, h: [0, "12.5", 12.5] }, { ...gut, h: [0, NaN, 12.5] },
      { ...gut, h: [0, 99, 12.5] }, { ...gut, person: "" }, { ...gut, von: "2027-02-30" }, { ...gut, bis: "2026-12-31" }, { ...gut, person: 7 }]) {
      sollServerSetzen(schlecht);
      expect(sollTag(m, p(m, "we"), "2027-01-02").grundlage, JSON.stringify(schlecht)).toBe("werktage");
    }
    sollServerSetzen(gut);
    expect(sollTag(m, p(m, "we"), "2027-01-02")).toMatchObject({ grundlage: "folge", arbeitstag: true, stunden: 12.5 });
    expect(sollTag(m, p(m, "we"), "2027-01-04").grundlage).toBe("werktage");                         // außerhalb der Reihe
    expect(sollTag(m, p(m, "betrieb"), "2027-01-02").grundlage).not.toBe("x");                       // andere Person: eigene Rechnung
    sollServerSetzen(undefined);
    expect(sollTag(m, p(m, "we"), "2027-01-02").grundlage).toBe("werktage");
  });
});
