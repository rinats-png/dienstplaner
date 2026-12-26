// P16 (Stabilisierung): Sperre der Schichtmodell-Wirkung am echten Server-Einstieg (schichtmodell-wirkung.mjs verbindet die
// Planrechnung mit der Umgebung). Geprüft wird, was Betreiber und Betrieb erreicht: Voreinstellung aus, nur genau `true`,
// ohne gültigen Stichtag aus, ohne Eintrag in CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE je Betrieb gesperrt (fail-closed),
// und eine Gegenprobe, dass ein freigegebener Betrieb tatsächlich wirkt (sonst prüften die Sperrfälle nichts).
// Nur synthetische Daten, keine Ablage, kein Netz.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { schichtmodellWirkungAm, schichtmodellGesperrt, schichtmodellWirkungAktiv } from "../server/lib/fachpruefung.mjs";
import { schichtmodellWirkungAn, schichtmodellWirkungWirksam } from "../server/lib/schalter.mjs";
import "../server/lib/schichtmodell-wirkung.mjs";   // verbindet die Planrechnung mit der Umgebung (Server-Einstieg)
import { imWirkungsRaum, wirkungsbeginnServer, wirkungsbeginnFestschreiben, WIRKUNG_AB_FELD } from "../server/lib/schichtmodell-sperre.mjs";

const NAMEN = ["CENTRIC_SCHICHTMODELL_WIRKUNG", "CENTRIC_SCHICHTMODELL_WIRKUNG_AB", "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE"];
const gesichert = {};
function umgebung(wirkung, ab, liste) {
  for (const [n, w] of [[NAMEN[0], wirkung], [NAMEN[1], ab], [NAMEN[2], liste]]) {
    if (w === undefined) delete process.env[n]; else process.env[n] = w;
  }
}
beforeEach(() => { for (const n of NAMEN) gesichert[n] = process.env[n]; umgebung(undefined, undefined, undefined); });
afterEach(() => { for (const n of NAMEN) { if (gesichert[n] === undefined) delete process.env[n]; else process.env[n] = gesichert[n]; } });

const TAG = "2027-03-15";
const betrieb = (id, extra = {}) => ({ id, name: "Probe", einheiten: [], personen: [], ...extra });
/** Die Planrechnung fragt in der Anfrage eines Raums; hier mit festgeschriebenem Wirkungsbeginn am Betrieb. */
const wirkt = (raum, m, tag = TAG) => imWirkungsRaum(raum, () => schichtmodellWirkungAm(tag, m));

describe("P16: Voreinstellung (§ 7.3: an, nur `aus` schaltet ab) und Stichtag/Freigabe fail-closed", () => {
  it("ohne jede Umgebung: Schalter ist an, aber ohne Stichtag/Freigabe wirkt kein Betrieb (fail-closed)", () => {
    const m = betrieb("b1", { [WIRKUNG_AB_FELD]: "2027-02-01" });
    expect(schichtmodellWirkungAn()).toBe(true);
    expect(schichtmodellWirkungWirksam()).toBe(false);
    expect(schichtmodellWirkungAktiv()).toBe(false);
    expect(wirkt("raum-a", m)).toBe(false);
    expect(wirkungsbeginnServer(m)).toBeNull();
  });

  it("nur genau `aus` schaltet ab; andere Werte sind an (geschützt durch Stichtag und Freigabeliste)", () => {
    const m = betrieb("b1", { [WIRKUNG_AB_FELD]: "2027-02-01" });
    umgebung("aus", "2027-01-01", "raum-a/b1=2027-02-01");
    expect(schichtmodellWirkungAn()).toBe(false);
    expect(schichtmodellWirkungWirksam()).toBe(false);
    expect(wirkt("raum-a", m)).toBe(false);
    for (const w of ["", " ", "TRUE", "True", " true", "true ", "1", "yes", "ja", "an", "on", "false"]) {
      umgebung(w, "2027-01-01", "raum-a/b1=2027-02-01");
      expect(schichtmodellWirkungWirksam(), JSON.stringify(w)).toBe(true);
      expect(wirkt("raum-a", m), JSON.stringify(w)).toBe(true);
    }
  });

  it("`true` ohne gültigen Stichtag wirkt nicht (fehlt, kein Monatserster, vor 2027, kein Kalendertag)", () => {
    const m = betrieb("b1", { [WIRKUNG_AB_FELD]: "2027-02-01" });
    for (const ab of [undefined, "", "2027-01-15", "2026-12-01", "2027-02-30", "morgen", "2027-1-1"]) {
      umgebung("true", ab, "raum-a/b1=2027-02-01");
      expect(schichtmodellWirkungWirksam(), String(ab)).toBe(false);
      expect(wirkt("raum-a", m), String(ab)).toBe(false);
    }
  });
});

describe("P16: CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE fail-closed (Schalter an, Stichtag gültig)", () => {
  const m = betrieb("b1", { [WIRKUNG_AB_FELD]: "2027-02-01" });

  it("Gegenprobe: der freigegebene Betrieb im freigegebenen Raum wirkt ab seinem Beginn, davor nicht", () => {
    umgebung("true", "2027-01-01", "raum-a/b1=2027-02-01");
    expect(schichtmodellWirkungWirksam()).toBe(true);
    expect(wirkt("raum-a", m, "2027-03-15")).toBe(true);
    expect(wirkt("raum-a", m, "2027-02-01")).toBe(true);
    expect(wirkt("raum-a", m, "2027-01-31")).toBe(false);
  });

  it("keine, leere oder ungültige Liste: kein Betrieb wirkt", () => {
    for (const liste of [undefined, "", " ", "true", "1", "*", "raum-a/*=2027-02-01", "raum-a/b1", "raum-a/b1=2027-02-15",
      "raum-a/b1=2026-12-01", "raum-a/b1=2027-02-01,raum-a/b1=2027-03-01", "b1=2027-02-01", "raum-a/b1=morgen"]) {
      umgebung("true", "2027-01-01", liste);
      expect(wirkt("raum-a", m), String(liste)).toBe(false);
      expect(imWirkungsRaum("raum-a", () => schichtmodellGesperrt(m)), String(liste)).toBe(true);
    }
  });

  it("anderer Raum, anderer Betrieb, kein Raum der Anfrage und widersprüchlicher Raum: gesperrt", () => {
    umgebung("true", "2027-01-01", "raum-a/b1=2027-02-01");
    expect(wirkt("raum-b", m)).toBe(false);
    expect(wirkt("raum-a", betrieb("b2", { [WIRKUNG_AB_FELD]: "2027-02-01" }))).toBe(false);
    expect(schichtmodellWirkungAm(TAG, m), "ohne Kontext der Anfrage").toBe(false);
    expect(wirkt(null, m), "Anfrage ohne Raum").toBe(false);
    expect(wirkt("", m), "leerer Raum").toBe(false);
  });

  it("freigegebener Betrieb ohne festgeschriebenen oder mit ungültigem Beginn: gesperrt", () => {
    umgebung("true", "2027-01-01", "raum-a/b1=2027-02-01");
    expect(wirkt("raum-a", betrieb("b1"))).toBe(false);
    expect(wirkt("raum-a", betrieb("b1", { [WIRKUNG_AB_FELD]: "kaputt" }))).toBe(false);
    expect(wirkt("raum-a", betrieb("b1", { [WIRKUNG_AB_FELD]: null }))).toBe(false);
  });

  it("kein Betrieb als Argument (undefined, null, Zahl, Text, Liste): gesperrt, auch nicht der allgemeine Stichtag", () => {
    umgebung("true", "2027-01-01", "raum-a/b1=2027-02-01");
    for (const x of [undefined, null, 5, "b1", []]) {
      expect(wirkt("raum-a", x), JSON.stringify(x)).toBe(false);
      expect(imWirkungsRaum("raum-a", () => wirkungsbeginnServer(x)), JSON.stringify(x)).toBe(false);
    }
  });

  it("Festschreiben: nur der freigegebene Betrieb bekommt einen Beginn, jeder andere keinen", () => {
    umgebung("true", "2027-01-01", "raum-a/b1=2027-02-01");
    const neu = { mandanten: [betrieb("b1"), betrieb("b2")] };
    const r = wirkungsbeginnFestschreiben(null, neu, { raum: "raum-a", heute: "2026-12-15", durch: "p16-probe" });
    expect(r.mandanten.find((x) => x.id === "b1")[WIRKUNG_AB_FELD]).toBe("2027-02-01");
    expect(WIRKUNG_AB_FELD in r.mandanten.find((x) => x.id === "b2")).toBe(false);
    const ohneRaum = wirkungsbeginnFestschreiben(null, neu, { heute: "2026-12-15", durch: "p16-probe" });
    expect(ohneRaum.mandanten.some((x) => WIRKUNG_AB_FELD in x), "ohne Raum nie").toBe(false);
    umgebung("true", "2027-01-01", undefined);
    const ohneListe = wirkungsbeginnFestschreiben(null, neu, { raum: "raum-a", heute: "2026-12-15", durch: "p16-probe" });
    expect(ohneListe.mandanten.some((x) => WIRKUNG_AB_FELD in x), "ohne Liste nie").toBe(false);
  });
});
