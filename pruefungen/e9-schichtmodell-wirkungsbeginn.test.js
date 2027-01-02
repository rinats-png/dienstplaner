/* ==========================================================================
   E-9 WIRKUNGSBEGINN DER SCHICHTMODELLE (Betreiberentscheidung 2026-12-03) und P2-28 Variante B

   E-9: Die Planwirkung gilt nur zukünftig, frühestens ab 01.01.2027, ab dem ersten geeigneten Monat, der weder
   abgeschlossen noch freigegeben (auch nicht veröffentlicht, P18 veroeffentlichung[ym]) ist. Keine rückwirkende Änderung
   von Plänen, Abrechnungs- oder Urlaubskonten. Geprüft:

   W. Stichtag am Server (CENTRIC_SCHICHTMODELL_WIRKUNG_AB): nur der Erste eines Monats, frühestens 2027-01-01;
      sonst fail-closed (Wirkung AUS, /einrichten warnt).
   B. wirkungsbeginn: frühester zulässiger Stichtag je Betrieb und für einen ganzen Bestand (Monatsabschluss,
      Freigabe, Veröffentlichung; frühestens der Folgemonat von heute); Konflikte eines gewählten Stichtags.
   U. Urlaubskonto: Tage vor dem Stichtag zählen nach der Betriebsfolge, erst ab ihm nach dem Modell.
   T. P2-28 B: Teilzeitquote nicht zusätzlich auf das eigene Modell (das Modell ist die Teilzeit); Betriebsmodell und
      Wochentage-Modus unverändert; Teilzeitprofil nach dem Modell (Review #431 Befund 4).
   K. Vorprüfwerkzeug auf einer synthetischen Datenkopie: nur lesend, Pseudonyme, Ausgang 0/1/2; Zusatz D-1 (geteilte
      Dienste in Altabschlüssen vor Schema 3 oder ohne std je Tag, nur Zahlen).

   Aufruf: npx vitest run pruefungen/e9-schichtmodell-wirkungsbeginn.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { imWirkungsRaum } from "../server/lib/wirkungsraum.mjs";


const tagNach = (s, n) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const tageVon = (von, bis) => { const aus = []; for (let d = von; d <= bis; d = tagNach(d, 1)) aus.push(d); return aus; };

let FP, SZ, S, F;
beforeAll(async () => {
  FP = await import("../server/lib/fachpruefung.mjs");
  SZ = await import("../server/lib/schichtzuordnung.mjs");
  S = await import("../server/lib/schalter.mjs");
  F = await import("../src/lib/fachlogik.js");
}, 240000);
afterEach(() => { if (FP) { FP.schichtmodellWirkungSetzen(false); FP.schichtmodellStichtagSetzen(null); } });

const DA = [
  { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
];
const betrieb = (personen, extra = {}) => ({
  id: "b1", name: "Testbetrieb", bundesland: "HE", dienstarten: JSON.parse(JSON.stringify(DA)),
  schichtmodelle: [{ id: "frueh1", name: "Früh", tage: ["F"] }, { id: "fsn", name: "FSN frei", tage: ["F", "F", "S", "S", "N", "N", "-", "-"] }],
  zyklus: { tage: ["F", "S", "N", "-"], wochen: 1 }, anker: "2026-01-05",
  einheiten: [{ id: "e1", name: "E1", versatzTage: 0 }],
  personen, abweichungen: {}, abwesenheiten: [], qualifikationen: [], einstellungen: { ruhezeit: 11, sollWochenstunden: 40 }, ...extra,
});
const person = (id, zuordnungen, extra = {}) => ({ id, vorname: "V", nachname: id, eintritt: "2020-01-01", wochenstunden: 40,
  urlaubsanspruch: 30, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...(zuordnungen ? { schichtmodellZuordnungen: zuordnungen } : {}), ...extra });
const zu = (id, modellId, gueltigAb, gueltigBis = null, versatz = 0) => ({ id, modellId, gueltigAb, gueltigBis, versatz });
/* W71 P6 (1): Freigabe je Betrieb (CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE) — die Räume und Betriebe dieser Prüfungen. Reine
   Aufrufe bekommen Raum und Freigabe ausdrücklich (FREI). Ohne Freigabe wird nichts festgeschrieben (w71-p6-freigabe.test.js). */
const E9_FREIGABEN = ["e9f-raum/b1", "e9f-teilweg/b1", "e9m-beob/b1", "e9m-beob/b2", "e9m-altbestand/b1", "e9m-altbestand-aus/b1", "x/f", "e9-rein/f"]
  .map((k) => `${k}=2027-01-01`).join(",");
const FREI = { raum: "e9-rein", freigabe: () => "2027-01-01" };

/* ======================================================================== */
describe("W. Stichtag am Server: Erster eines Monats, frühestens 2027-01-01 (E-9)", () => {
  const umgebung = async (w, ab, f) => {
    const v = { w: process.env.CENTRIC_SCHICHTMODELL_WIRKUNG, ab: process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB };
    try {
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = w;
      if (ab === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB; else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = ab;
      return await f();
    } finally {
      for (const [k, x] of [["CENTRIC_SCHICHTMODELL_WIRKUNG", v.w], ["CENTRIC_SCHICHTMODELL_WIRKUNG_AB", v.ab]])
        if (x === undefined) delete process.env[k]; else process.env[k] = x;
    }
  };
  it("die Untergrenze ist 2027-01-01 und an allen Stellen dieselbe", () => {
    expect(S.SCHICHTMODELL_WIRKUNG_FRUEHESTENS).toBe("2027-01-01");
    expect(SZ.WIRKUNG_FRUEHESTENS).toBe(S.SCHICHTMODELL_WIRKUNG_FRUEHESTENS);
  });
  it("vor 2027-01-01 oder nicht der Erste eines Monats: kein Stichtag, Wirkung AUS (fail-closed)", async () => {
    for (const ab of ["2026-12-01", "2026-12-31", "2000-01-01", "2027-01-10", "2027-02-15", "2027-01-31"])
      await umgebung("true", ab, () => {
        expect(S.schichtmodellWirkungAb(), ab).toBeNull();
        expect(S.schichtmodellWirkungWirksam(), ab).toBe(false);
      });
  });
  it("Erster eines Monats ab 2027-01-01: Stichtag gilt (Rand ohne Leerzeichen)", async () => {
    for (const ab of ["2027-01-01", " 2027-02-01\n", "2028-03-01"])
      await umgebung("true", ab, () => {
        expect(S.schichtmodellWirkungAb(), ab).toBe(ab.trim());
        expect(S.schichtmodellWirkungWirksam(), ab).toBe(true);
      });
  });
  it("/einrichten nennt den Grund, wenn ein gesetzter Stichtag verworfen wird", async () => {
    const quelle = await readFile(path.resolve(import.meta.dirname, "../server/funktionen/einrichten.mjs"), "utf8");
    expect(quelle).toMatch(/SCHICHTMODELL_WIRKUNG_FRUEHESTENS/);
    expect(quelle).toMatch(/Erste[n]? eines Monats/);
  });
});

/* ======================================================================== */
describe("B. wirkungsbeginn: erster geeigneter Monat je Betrieb und Bestand", () => {
  const HEUTE = "2026-12-03";
  it("nichts abgeschlossen, freigegeben oder veröffentlicht: 2027-01-01", () => {
    expect(SZ.wirkungsbeginn(betrieb([]), HEUTE)).toBe("2027-01-01");
  });
  it("frühestens der Folgemonat von heute (laufender Monat nie)", () => {
    expect(SZ.wirkungsbeginn(betrieb([]), "2027-03-10")).toBe("2027-04-01");
    expect(SZ.wirkungsbeginn(betrieb([]), "2027-03-31")).toBe("2027-04-01");
    expect(SZ.wirkungsbeginn(betrieb([]), "2027-12-01")).toBe("2028-01-01");
  });
  it("nach dem spätesten abgeschlossenen, freigegebenen oder veröffentlichten Monat", () => {
    const m = betrieb([], {
      monatsabschluss: { "2027-01": { abgeschlossen: true }, "2027-04": { abgeschlossen: false } },   // April wiedergeöffnet
      freigaben: { "2027-02": { stand: 3, zeit: "x" }, "2027-05": null },                              // Mai: keine Freigabe
    });
    expect(SZ.wirkungsbeginn(m, HEUTE)).toBe("2027-03-01");
    const mitP18 = { ...m, veroeffentlichung: { "2027-06": { version: 1, inhalt: {} } } };
    expect(SZ.wirkungsbeginn(mitP18, HEUTE)).toBe("2027-07-01");
    /* Eine Lücke davor ändert nichts: ab dem gewählten Monat darf kein späterer Monat geschützt sein. */
    const luecke = betrieb([], { freigaben: { "2027-01": { stand: 1 }, "2027-03": { stand: 1 } } });
    expect(SZ.wirkungsbeginn(luecke, HEUTE)).toBe("2027-04-01");
  });
  it("Monate vor 2027 heben die Untergrenze nicht; ungültige Schlüssel zählen nicht", () => {
    const m = betrieb([], { monatsabschluss: { "2026-10": { abgeschlossen: true }, x: { abgeschlossen: true } },
      freigaben: { "2026-11": { stand: 1 }, "2027-13": { stand: 1 } }, veroeffentlichung: { "2026-12": { version: 2 }, "2027-02": "kaputt" } });
    expect(SZ.wirkungsbeginn(m, HEUTE)).toBe("2027-01-01");
  });
  it("Konflikte eines gewählten Stichtags: alle geschützten Monate ab ihm, mit Art", () => {
    const m = betrieb([], { monatsabschluss: { "2027-01": { abgeschlossen: true } }, freigaben: { "2027-01": { stand: 1 }, "2027-02": { stand: 1 } },
      veroeffentlichung: { "2027-03": { version: 1 } } });
    expect(SZ.wirkungsbeginnKonflikte(m, "2027-02-01")).toEqual([
      { monat: "2027-02", arten: ["freigegeben"] }, { monat: "2027-03", arten: ["veroeffentlicht"] }]);
    expect(SZ.wirkungsbeginnKonflikte(m, "2027-01-01")[0]).toEqual({ monat: "2027-01", arten: ["abgeschlossen", "freigegeben"] });
    expect(SZ.wirkungsbeginnKonflikte(m, "2027-04-01")).toEqual([]);
  });
  it("ganzer Bestand: der späteste Beginn aller Betriebe (ein Stichtag gilt für alle)", () => {
    const a = betrieb([], { freigaben: { "2027-02": { stand: 1 } } });
    const b = { ...betrieb([]), id: "b2", monatsabschluss: { "2027-05": { abgeschlossen: true } } };
    expect(SZ.wirkungsbeginnBestand([a, b], HEUTE)).toBe("2027-06-01");
    expect(SZ.wirkungsbeginnBestand([], HEUTE)).toBe("2027-01-01");
    expect(SZ.wirkungsbeginnBestand([null, "x", a], HEUTE)).toBe("2027-03-01");
  });
  it("der Vorschlag ist selbst ein zulässiger Stichtag (Erster eines Monats, ≥ Untergrenze) und hat keine Konflikte", () => {
    const m = betrieb([], { freigaben: { "2027-08": { stand: 1 } }, monatsabschluss: { "2027-07": { abgeschlossen: true } } });
    for (const heute of ["2026-12-03", "2027-06-15", "2027-09-30"]) {
      const ab = SZ.wirkungsbeginn(m, heute);
      expect(SZ.stichtagZulaessig(ab), `${heute} → ${ab}`).toBe(true);
      expect(SZ.wirkungsbeginnKonflikte(m, ab)).toEqual([]);
      expect(ab > heute).toBe(true);
    }
    for (const s of ["2026-12-01", "2027-01-02", "2027-1-01", null, 20270101]) expect(SZ.stichtagZulaessig(s), String(s)).toBe(false);
  });
});

/* ======================================================================== */
describe("U. Urlaubskonto: keine Rückwirkung vor dem Stichtag", () => {
  it("Urlaubstage vor dem Stichtag nach der Betriebsfolge, ab ihm nach dem Modell; ohne Wirkung wie bisher", () => {
    /* Modell „Früh“ jeden Tag ab 2027-01-01; Betriebsfolge F S N - (jeder vierte Tag frei). Urlaub 2027-01-20 … 2027-02-10. */
    const p = person("a1", [zu("z1", "frueh1", "2027-01-01")]);
    const m = betrieb([p], { abwesenheiten: [{ id: "u1", personId: "a1", art: "urlaub", von: "2027-01-20", bis: "2027-02-10" }] });
    const ohne = F.urlaubskonto(m, p, 2027).genommen;
    const kopie = () => JSON.parse(JSON.stringify(m));
    FP.schichtmodellWirkungSetzen(true); FP.schichtmodellStichtagSetzen("2027-02-01");
    const mit = F.urlaubskonto(kopie(), p, 2027).genommen;
    /* Unabhängig gezählt: Januar-Tage nach der Betriebsfolge (Feiertage in HE im Zeitraum: keine), Februar alle 10 Tage. */
    const folge = ["F", "S", "N", "-"];
    const idx = (d) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse("2026-01-05T00:00:00Z")) / 86400000) % 4;
    const jan = tageVon("2027-01-20", "2027-01-31").filter((d) => folge[idx(d)] !== "-").length;
    expect(ohne).toBe(jan + tageVon("2027-02-01", "2027-02-10").filter((d) => folge[idx(d)] !== "-").length);
    expect(mit).toBe(jan + 10);
    /* Stichtag nach dem Urlaub: genau wie ohne Wirkung. */
    FP.schichtmodellStichtagSetzen("2027-03-01");
    expect(F.urlaubskonto(kopie(), p, 2027).genommen).toBe(ohne);
  });
});

/* ======================================================================== */
describe("T. P2-28 Variante B: das eigene Modell ist die Teilzeit", () => {
  const tage = tageVon("2027-01-01", tagNach("2027-01-01", 8 * 30 - 1));
  it("Quote im eigenen Modell: keine zusätzliche Ausdünnung — jeder Modell-Dienst bleibt", () => {
    const p = person("a1", [zu("a", "fsn", "2027-01-01")], { wochenstunden: 20, teilzeit: { aktiv: true, modus: "quote" } });
    const voll = person("a1", [zu("a", "fsn", "2027-01-01")]);
    const m = betrieb([p]);
    FP.schichtmodellWirkungSetzen(true);
    expect(tage.map((d) => FP.dienstAm(m, p, d))).toEqual(tage.map((d) => FP.dienstAm(betrieb([voll]), voll, d)));
    expect(tage.filter((d) => FP.dienstAm(m, p, d)).length).toBe(30 * 6);
  });
  it("Betriebsmodell mit Quote: unverändert ausgedünnt (AN gleich AUS)", () => {
    const p = person("a1", null, { wochenstunden: 20, teilzeit: { aktiv: true, modus: "quote" } });
    const m = betrieb([p]);
    const vorher = tage.map((d) => FP.dienstAm(m, p, d));
    FP.schichtmodellWirkungSetzen(true);
    expect(tage.map((d) => FP.dienstAm(m, p, d))).toEqual(vorher);
    expect(vorher.filter(Boolean).length).toBeLessThan(tage.length * 0.75 * 0.6);
  });
  it("Wochentage-Modus im eigenen Modell: weiter nur an den genannten Wochentagen", () => {
    const p = person("a1", [zu("a", "frueh1", "2027-01-04")], { teilzeit: { aktiv: true, modus: "wochentage", wochentage: [1, 3] } });
    const m = betrieb([p]);
    FP.schichtmodellWirkungSetzen(true);
    const t = tageVon("2027-01-04", "2027-01-17");
    expect(t.map((d) => FP.dienstAm(m, p, d) || "-").join("")).toBe(t.map((d) => ([1, 3].includes((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) ? "F" : "-")).join(""));
  });
  it("vor dem Stichtag gilt die Quote auf der Betriebsfolge wie bisher", () => {
    const p = person("a1", [zu("z0", "betrieb", null, "2027-01-31"), zu("a", "fsn", "2027-02-01")], { wochenstunden: 20, teilzeit: { aktiv: true, modus: "quote" } });
    const m = betrieb([p]);
    const jan = tageVon("2027-01-01", "2027-01-31");
    const vorher = jan.map((d) => FP.dienstAm(m, p, d));
    FP.schichtmodellWirkungSetzen(true); FP.schichtmodellStichtagSetzen("2027-02-01");
    expect(jan.map((d) => FP.dienstAm(m, p, d))).toEqual(vorher);
  });
  it("Teilzeitprofil (Review #431 Befund 4): nach dem eigenen Modell, nicht nach m.zyklus", () => {
    const p = person("a1", [zu("a", "fsn", "2027-01-01")], { wochenstunden: 20, teilzeit: { aktiv: true, modus: "quote" } });
    const m = betrieb([p]);
    const alt = F.teilzeitProfil(m, p, "2027-03-01");
    expect(alt).toMatchObject({ teilzeit: true, modus: "quote", gesamt: 3, quote: 0.5 });     // AUS: Betriebsfolge F S N -
    expect(alt.modell).toBeUndefined();
    FP.schichtmodellWirkungSetzen(true);
    expect(F.teilzeitProfil(m, p, "2027-03-01")).toMatchObject({ teilzeit: true, modus: "quote", modell: "fsn", gesamt: 6, dienste: 6, quote: 0.5 });
    /* Vor dem Stichtag: wie AUS. */
    FP.schichtmodellStichtagSetzen("2027-04-01");
    expect(F.teilzeitProfil(m, p, "2027-03-01")).toEqual(alt);
    FP.schichtmodellStichtagSetzen(null);
    /* Betriebsmodell: wie bisher. */
    const q = person("a2", null, { wochenstunden: 20, teilzeit: { aktiv: true, modus: "quote" } });
    expect(F.teilzeitProfil(betrieb([q]), q, "2027-03-01")).toEqual(alt);
    /* Wochentage im Modell: gezählt über einen Modellzyklus ab dem Tag. */
    const w = person("a3", [zu("a", "fsn", "2027-03-01")], { teilzeit: { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2, 3, 4] } });
    const pw = F.teilzeitProfil(betrieb([w]), w, "2027-03-01");      // 2027-03-01 ist ein Montag: Mo–Fr = F F S S N
    expect(pw).toMatchObject({ teilzeit: true, modus: "wochentage", modell: "fsn", gesamt: 6, dienste: 5 });
  });
});

/* ======================================================================== */
describe("K. Vorprüfwerkzeug auf einer synthetischen Datenkopie", () => {
  let basis, L, W, zaehler = 0;
  const NAME = "Nachname4711Erfunden";
  beforeAll(async () => {
    basis = await mkdtemp(path.join(tmpdir(), "centric-e9-"));
    process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = "pfeffer-e9-wirkungsbeginn-0123456789";
    process.env.CENTRIC_DATEN = path.join(basis, "unbenutzt");
    L = { ...(await import("../server/lib/ablage.mjs")), ...(await import("../server/lib/bestand.mjs")) };
    W = await import("../werkzeug/schichtmodell-wirkungsbeginn.mjs");
  });
  afterAll(async () => { if (basis) await rm(basis, { recursive: true, force: true }); });
  async function ablage(raeume) {
    const dir = path.join(basis, `a${++zaehler}`); await mkdir(dir, { recursive: true });
    const alt = process.env.CENTRIC_DATEN; process.env.CENTRIC_DATEN = dir;
    const store = L.getStore({ name: "centric", consistency: "strong" });
    for (const [i, mandanten] of raeume.entries()) {
      const erg = await L.bestandSchreiben(store, `raum-${zaehler}-${i}-geheim`, { mandanten }, { erwarteterStand: null, durch: "Prüfung" });
      expect(erg.ok).toBe(true);
    }
    process.env.CENTRIC_DATEN = alt;
    return dir;
  }
  async function lauf(argv) {
    let aus = "", err = "";
    const code = await W.main(argv, { aus: (s) => { aus += s; }, fehler: (s) => { err += s; }, env: { CENTRIC_DATEN: path.join(basis, "unbenutzt") } });
    return { code, aus, err };
  }
  async function abdruck(d) {
    const o = {}; const gehen = async (p) => { for (const e of await readdir(p, { withFileTypes: true })) {
      const q = path.join(p, e.name); if (e.isDirectory()) await gehen(q); else o[q] = createHash("sha256").update(await readFile(q)).digest("hex"); } };
    await gehen(d); return o;
  }
  const mitPerson = (extra) => betrieb([person("p1", [zu("a", "fsn", "2027-01-01")], { nachname: NAME, email: "x@beispiel.invalid" })], extra);

  it("ohne Stichtag: Vorschlag = spätester Beginn aller Betriebe; Eingabe unverändert; Ausgang 0", async () => {
    const d = await ablage([[mitPerson({ freigaben: { "2027-02": { stand: 1 } } })], [{ ...mitPerson({ monatsabschluss: { "2027-03": { abgeschlossen: true } } }), id: "b7" }]]);
    const vorher = await abdruck(d);
    const r = await lauf([d, "--heute", "2026-12-03"]);
    expect(r.code, r.err).toBe(0);
    expect(r.aus).toContain("Frühester zulässiger Stichtag: 2027-04-01");
    expect(r.aus).toMatch(/2 Räume, 2 Betriebe/);
    expect(await abdruck(d)).toEqual(vorher);
  });
  it("Stichtag mit Konflikt ⇒ 2, nennt Monate und Zählungen; zulässiger Stichtag ⇒ 0", async () => {
    const d = await ablage([[mitPerson({ freigaben: { "2027-02": { stand: 1 } }, veroeffentlichung: { "2027-02": { version: 1 } } })]]);
    const r = await lauf([d, "--heute", "2026-12-03", "--ab", "2027-01-01"]);
    expect(r.code, r.err).toBe(2);
    expect(r.aus).toContain("2027-02");
    expect(r.aus).toMatch(/KONFLIKT/);
    const ok = await lauf([d, "--heute", "2026-12-03", "--ab", "2027-03-01"]);
    expect(ok.code, ok.err).toBe(0);
    expect(ok.aus).toMatch(/Stichtag 2027-03-01 passt/);
  });
  it("unzulässiger Stichtag (vor 2027 oder nicht Monatserster) ⇒ 2 ohne Lesen der Personen", async () => {
    const d = await ablage([[mitPerson({})]]);
    for (const ab of ["2026-12-01", "2027-01-15"]) {
      const r = await lauf([d, "--heute", "2026-12-03", "--ab", ab]);
      expect(r.code, ab).toBe(2);
      expect(r.aus, ab).toMatch(/nicht zulässig/);
    }
  });
  it("keine Personendaten, Namen oder Raumkennungen in der Ausgabe", async () => {
    const d = await ablage([[mitPerson({ freigaben: { "2027-05": { stand: 1 } } })]]);
    const r = await lauf([d, "--heute", "2026-12-03", "--ab", "2027-01-01"]);
    for (const s of [NAME, "beispiel.invalid", "geheim", "Testbetrieb", "raum-"]) expect(r.aus + r.err, s).not.toContain(s);
  });
  /* D-1 (W12, geteilte Dienste): Altabschlüsse, die nach der Korrektur der Dauer geteilter Dienste neu rechneten. */
  const G = { id: "G", name: "Geteilt", start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "16:00", ende: "20:00" } };
  const E = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };
  const zu3 = (mon, da, tage, schema = 3) => ({ [`*|${mon}`]: { v: schema, da }, ...tage });
  it("D-1: zählt nur abgeschlossene Monate mit geteilten Diensten, getrennt nach Schema < 3 und Tag ohne std", () => {
    const m = betrieb([], {
      dienstarten: [G, E],
      monatsabschluss: { "2026-01": { abgeschlossen: true, schema: 3 }, "2026-02": { abgeschlossen: true, schema: 3 },
        "2026-03": { abgeschlossen: true, schema: 2 }, "2026-04": { abgeschlossen: true }, "2026-05": { abgeschlossen: true, schema: 3 },
        "2026-06": { abgeschlossen: false } },
      istEingefroren: {
        ...zu3("2026-01", { 0: G }, { "p1|2026-01-05": { d: 0, std: 8 } }),                          // Schema 3 mit std: rechnet nicht neu
        ...zu3("2026-02", { 0: G, 1: E }, { "p1|2026-02-02": { d: 1, std: 8 }, "p1|2026-02-03": { d: 0 } }),   // geteilt ohne std
        ...zu3("2026-03", { 0: G }, { "p1|2026-03-02": { d: 0, std: 8 } }, 2),                        // Schema 2
        "p1|2026-04-01": { da: G, std: 8 },                                                           // Schema 1 (Kopie am Tag)
        ...zu3("2026-05", { 0: E }, { "p1|2026-05-04": { d: 0 } }),                                   // nicht geteilt
        ...zu3("2026-06", { 0: G }, { "p1|2026-06-01": { d: 0 } }),                                   // wiedergeöffnet
      },
    });
    expect(W.geteilteAltabschluesse(m)).toEqual({ geteilt: 4, vorSchema3: 2, ohneStd: 1, betroffen: 3 });
    expect(W.geteilteAltabschluesse(betrieb([]))).toEqual({ geteilt: 0, vorSchema3: 0, ohneStd: 0, betroffen: 0 });
  });
  it("D-1: ein echter Abschluss (istEinfrieren, Schema 3) mit geteiltem Dienst zählt als geteilt, aber nicht als betroffen", async () => {
    const IE = await import("../server/lib/isteinfrieren.mjs");
    const p = person("p1", null);
    const m = betrieb([p], { dienstarten: [{ ...G, kurz: "G", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }], zyklus: { tage: ["G"], wochen: 1 } });
    m.istEingefroren = IE.istEinfrieren(m, "2026-09");
    m.monatsabschluss = { "2026-09": { abgeschlossen: true, schema: 3 } };
    expect(W.geteilteAltabschluesse(m)).toEqual({ geteilt: 1, vorSchema3: 0, ohneStd: 0, betroffen: 0 });
  });
  it("D-1 in der Ausgabe: nur Zahlen", async () => {
    const d = await ablage([[mitPerson({ dienstarten: [G], monatsabschluss: { "2026-03": { abgeschlossen: true, schema: 2 } },
      istEingefroren: zu3("2026-03", { 0: G }, { "p1|2026-03-02": { d: 0, std: 8 } }, 2) })]]);
    const r = await lauf([d, "--heute", "2026-12-03"]);
    expect(r.code, r.err).toBe(0);
    expect(r.aus).toMatch(/D-1 geteilte Dienste: abgeschlossene Monate mit geteilten Diensten 1, davon vor Schema 3 1, mit Tag ohne std 0; würden neu rechnen: 1/);
    expect(r.aus).not.toContain(NAME);
  });
  it("falscher Aufruf ⇒ 1", async () => {
    expect((await lauf([])).code).toBe(1);
    expect((await lauf([path.join(basis, "gibt-es-nicht")])).code).toBe(1);
    expect((await lauf([basis, "--ab"])).code).toBe(1);
  });
});

/* ======================================================================== */
describe("F. Laufzeitsperre: Wirkungsbeginn je Betrieb, beim ersten Wirksamwerden festgeschrieben (E-9 Nachtrag)", () => {
  let SW, B, A, basis;
  const FELD = "schichtmodellWirkungAb";
  const env = { w: undefined, ab: undefined, daten: undefined };
  const wirksam = (an, ab = "2027-01-01") => {
    if (an) { process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true"; process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = ab;
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = E9_FREIGABEN; }   // W71 P6 (1): nur freigegebene Betriebe wirken
    else { delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB; delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE; }
  };
  beforeAll(async () => {
    env.w = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; env.ab = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB; env.daten = process.env.CENTRIC_DATEN;
    basis = await mkdtemp(path.join(tmpdir(), "centric-e9f-"));
    process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = "pfeffer-e9-wirkungsbeginn-0123456789";
    process.env.CENTRIC_DATEN = basis;
    SW = await import("../server/lib/schichtmodell-wirkung.mjs");
    B = await import("../server/lib/bestand.mjs");
    A = await import("../server/lib/ablage.mjs");
    SW.wirkungsbeginnHeuteSetzen(() => "2026-12-03");   // M-6: Beobachtungstag fest (sonst hinge das Ergebnis vom Kalender ab)
  });
  afterEach(() => { wirksam(false); if (SW) SW.schichtmodellWirkungVerbinden(); });
  afterAll(async () => {
    for (const [k, x] of [["CENTRIC_SCHICHTMODELL_WIRKUNG", env.w], ["CENTRIC_SCHICHTMODELL_WIRKUNG_AB", env.ab], ["CENTRIC_DATEN", env.daten]])
      if (x === undefined) delete process.env[k]; else process.env[k] = x;
    if (basis) await rm(basis, { recursive: true, force: true });
    if (SW) SW.wirkungsbeginnHeuteSetzen(null);
  });
  const mit = (id, extra) => ({ ...betrieb([person(`${id}p`, [zu("a", "fsn", "2027-01-01")])]), id, ...extra });
  const ohneMonatsfelder = (x) => { const { abweichungen: _a, ...r } = x; return r; };   // Kern im Teilweg: ohne Monatsdaten

  it("Bibliothek: die Quelle des Stichtags bekommt den Betrieb; planDienst und schichtmodellWirkungAm rechnen je Betrieb", () => {
    FP.schichtmodellWirkungSetzen(true);
    FP.schichtmodellStichtagSetzen((m) => (m && m.id === "spaet" ? "2027-03-01" : "2027-01-01"));
    expect(FP.schichtmodellWirkungAm("2027-02-01")).toBe(true);
    expect(FP.schichtmodellWirkungAm("2027-02-01", { id: "frueh" })).toBe(true);
    expect(FP.schichtmodellWirkungAm("2027-02-01", { id: "spaet" })).toBe(false);
    expect(FP.schichtmodellWirkungAm("2027-03-01", { id: "spaet" })).toBe(true);
    const p = person("a1", [zu("a", "frueh1", "2027-01-01")]);
    const m = { ...betrieb([p]), id: "spaet" };
    /* frueh1 = jeden Tag F; die Betriebsfolge F S N - hat an einem von zwei Folgetagen etwas anderes. */
    const tage = ["2027-02-02", "2027-02-03"];
    expect(tage.some((d) => FP.planDienst(m, p, d) !== "F")).toBe(true);
    expect(tage.every((d) => FP.planDienst({ ...m, id: "frueh" }, p, d) === "F")).toBe(true);
  });

  it("wirkungsbeginnBetrieb: Stichtag oder der Monat nach dem letzten geschützten Monat dieses Betriebs (ohne Bezug auf heute)", () => {
    expect(FP.wirkungsbeginnBetrieb(mit("b", {}), "2027-01-01")).toBe("2027-01-01");
    expect(FP.wirkungsbeginnBetrieb(mit("b", { freigaben: { "2027-02": { stand: 1 } } }), "2027-01-01")).toBe("2027-03-01");
    expect(FP.wirkungsbeginnBetrieb(mit("b", { veroeffentlichung: { "2027-04": { version: 1 } } }), "2027-02-01")).toBe("2027-05-01");
    expect(FP.wirkungsbeginnBetrieb(mit("b", { monatsabschluss: { "2026-11": { abgeschlossen: true } } }), "2027-01-01")).toBe("2027-01-01");
  });

  it("Server: ein festgeschriebener Wirkungsbeginn gilt, auch wenn später Monate freigegeben wurden; ohne ihn (oder ungültig) gesperrt (M-6)", () => {
    /* W71 P6 (1): nur ein freigegebener Betrieb; ohne Freigabe (Liste leer) gesperrt, auch mit festgeschriebenem Wert. */
    const frei = { raum: "e9-rein", freigabe: () => "2027-01-01" };   // Opus W71: Freigabe je Raum UND Betrieb
    expect(SW.wirkungsbeginnServer(mit("b", { freigaben: { "2027-05": { stand: 1 } }, [FELD]: "2027-02-01" }), "2027-01-01", frei)).toBe("2027-02-01");
    expect(SW.wirkungsbeginnServer(mit("b", { freigaben: { "2027-05": { stand: 1 } }, [FELD]: "2027-02-01" }), "2027-01-01")).toBe(false);
    /* M-6 (W10 zu d47ced57): je Betrieb fail-closed — noch nicht festgeschrieben oder unlesbar heißt keine Wirkung (false),
       nie ein still berechneter Wert. Festgeschrieben wird bei der ersten Beobachtung (Abschnitt M). */
    expect(SW.wirkungsbeginnServer(mit("b", { freigaben: { "2027-05": { stand: 1 } } }), "2027-01-01", frei)).toBe(false);
    expect(SW.wirkungsbeginnServer(mit("b", { freigaben: { "2027-05": { stand: 1 } }, [FELD]: "kaputt" }), "2027-01-01", frei)).toBe(false);
    expect(SW.wirkungsbeginnServer(mit("b", { [FELD]: null }), "2027-01-01", frei)).toBe(false);
    expect(SW.wirkungsbeginnServer(undefined, "2027-01-01")).toBe(false);   // P16: ohne Betrieb gesperrt (zuvor der allgemeine Stichtag)
    expect(SW.wirkungsbeginnServer(mit("b", {}), null)).toBeNull();
  });

  it("festschreiben (rein): aus dem ALTEN Stand; unveränderlich; ohne Wirkung nie neu gesetzt; Eingaben unverändert", () => {
    const opt = { wirksam: true, stichtag: "2027-01-01", heute: "2026-12-03", ...FREI };
    const alt = { mandanten: [mit("b1", { freigaben: { "2027-02": { stand: 1 } } }), mit("b2", { [FELD]: "2027-04-01" }), mit("b3", {})] };
    /* Zwischen Kopie und Einschalten gibt b1 den März frei; der Client schickt erfundene Werte für b2 und b3. */
    const neu = { mandanten: [mit("b1", { freigaben: { "2027-02": { stand: 1 }, "2027-03": { stand: 1 } } }),
      mit("b2", { [FELD]: "2027-01-01" }), mit("b3", { [FELD]: "2027-01-01", freigaben: { "2027-01": { stand: 1 } } }),
      mit("b4", { freigaben: { "2027-06": { stand: 1 } } })] };
    const vorher = JSON.stringify([alt, neu]);
    const aus = SW.wirkungsbeginnFestschreiben(alt, neu, opt);
    expect(JSON.stringify([alt, neu])).toBe(vorher);
    expect(aus.mandanten.map((x) => x[FELD])).toEqual(["2027-03-01", "2027-04-01", "2027-01-01", "2027-07-01"]);
    /* Wirkung aus: ein festgeschriebener Wert bleibt, ein fehlender entsteht nicht, ein mitgeschickter fällt weg. */
    const aus2 = SW.wirkungsbeginnFestschreiben(alt, { mandanten: [mit("b1", { [FELD]: "2027-01-01" }), mit("b2", {}), mit("b3", {})] },
      { wirksam: false, stichtag: null });
    expect(aus2.mandanten.map((x) => FELD in x)).toEqual([false, true, false]);
    expect(aus2.mandanten[1][FELD]).toBe("2027-04-01");
    /* Betrieb ohne alten Stand (Rücksicherung in einen leeren Raum): ein gültiger mitgebrachter Wert bleibt. */
    const aus3 = SW.wirkungsbeginnFestschreiben(null, { mandanten: [mit("b9", { [FELD]: "2027-02-01", freigaben: { "2027-05": { stand: 1 } } })] }, opt);
    expect(aus3.mandanten[0][FELD]).toBe("2027-02-01");
    /* Nichts zu tun: derselbe Bestand (keine Kopie). */
    const fest = { mandanten: [mit("b2", { [FELD]: "2027-04-01" })] };
    expect(SW.wirkungsbeginnFestschreiben(fest, fest, opt)).toBe(fest);
  });

  it("Schreibwege (voller Weg und Teilweg): festgeschrieben beim ersten Schreiben unter Wirkung, danach nicht mehr änderbar", async () => {
    const store = A.getStore({ name: "centric", consistency: "strong" });
    const raum = "e9f-raum";
    const lies = async () => (await B.bestandLesenStreng(store, raum)).bestand.mandanten[0];
    /* Vor dem Einschalten: Januar freigegeben (erster Schreibvorgang des Raums); danach ein mitgeschickter Wert — nicht gespeichert. */
    let e = await B.bestandSchreiben(store, raum, { mandanten: [mit("b1", { freigaben: { "2027-01": { stand: 1 } } })] }, { durch: "P" });
    expect(e.ok).toBe(true);
    e = await B.bestandSchreiben(store, raum, { mandanten: [mit("b1", { freigaben: { "2027-01": { stand: 1 } }, [FELD]: "2027-01-01" })] },
      { erwarteterStand: e.stand, durch: "P" });
    expect(FELD in await lies()).toBe(false);
    /* Eingeschaltet: Der erste Schreibvorgang gibt Februar frei — festgeschrieben wird aus dem Stand davor (nur Januar). */
    wirksam(true);
    e = await B.bestandSchreiben(store, raum, { mandanten: [mit("b1", { freigaben: { "2027-01": { stand: 1 }, "2027-02": { stand: 1 } } })] },
      { erwarteterStand: e.stand, durch: "P" });
    expect(e.ok).toBe(true);
    expect((await lies())[FELD]).toBe("2027-02-01");
    /* PUT mit anderem Wert: unverändert. */
    e = await B.bestandSchreiben(store, raum, { mandanten: [mit("b1", { [FELD]: "2027-01-01" })] }, { erwarteterStand: e.stand, durch: "P" });
    expect((await lies())[FELD]).toBe("2027-02-01");
    /* Abgeschaltet und ohne Feld geschrieben (Rücksicherung eines älteren Stands): unverändert. */
    wirksam(false);
    e = await B.bestandSchreiben(store, raum, { mandanten: [mit("b1", {})] }, { erwarteterStand: e.stand, durch: "Rücksicherung" });
    expect((await lies())[FELD]).toBe("2027-02-01");
    /* Teilweg mit einem Kern, der den Wert ändert: unverändert. */
    const kern = { mandanten: [ohneMonatsfelder({ ...mit("b1", {}), [FELD]: "2027-01-01" })] };
    const t = await B.teileSchreiben(store, raum, { kern }, { erwarteterStand: e.stand, erwarteteEpoche: e.epoche, durch: "T" });
    expect(t.ok).toBe(true);
    expect((await lies())[FELD]).toBe("2027-02-01");
  });

  it("Teilweg als erster Schreibvorgang unter Wirkung: festgeschrieben aus dem Stand davor", async () => {
    const store = A.getStore({ name: "centric", consistency: "strong" });
    const raum = "e9f-teilweg";
    const e = await B.bestandSchreiben(store, raum, { mandanten: [mit("b1", { freigaben: { "2027-03": { stand: 1 } } })] }, { durch: "P" });
    wirksam(true);
    const kern = { mandanten: [ohneMonatsfelder(mit("b1", { freigaben: { "2027-03": { stand: 1 }, "2027-04": { stand: 1 } } }))] };
    const t = await B.teileSchreiben(store, raum, { kern }, { erwarteterStand: e.stand, erwarteteEpoche: e.epoche, durch: "T" });
    expect(t.ok).toBe(true);
    expect((await B.bestandLesenStreng(store, raum)).bestand.mandanten[0][FELD]).toBe("2027-04-01");
  });

  it("nicht nach außen und nicht über fremde Wege: kein Feld der Sicht, Teilweg NUR_SERVER, Raum und Betrieb anlegen verwerfen es; GET nennt den eigenen Beginn", async () => {
    const S2 = await import("../server/lib/sicht.mjs");
    const T = await import("../server/lib/teilweg.mjs");
    expect(Object.keys(S2.BETRIEB)).not.toContain(FELD);
    expect(T.NUR_SERVER).toContain(FELD);
    const daten = await readFile(path.resolve(import.meta.dirname, "../server/funktionen/daten.mjs"), "utf8");
    const rechte = await readFile(path.resolve(import.meta.dirname, "../server/lib/rechte.mjs"), "utf8");
    expect(daten).toMatch(/schichtmodellWirkungAb: _wa/);
    expect(rechte).toMatch(/delete neuerBetrieb\.schichtmodellWirkungAb/);
    expect(daten).toMatch(/schichtmodellWirkungAb: wirkungsbeginnServer\(/);
  });
});

/* ======================================================================== */
describe("M. M-6 (W10 zu d47ced57): je Betrieb fail-closed, erster Beobachtungstag, festgeschrieben bei der ersten Beobachtung, /einrichten", () => {
  let SW, B, A, basis;
  const FELD = "schichtmodellWirkungAb";
  const env = { w: undefined, ab: undefined, daten: undefined };
  const wirksam = (an, ab = "2027-01-01") => {
    if (an) { process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true"; process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = ab;
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = E9_FREIGABEN; }   // W71 P6 (1): nur freigegebene Betriebe wirken
    else { delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB; delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE; }
  };
  beforeAll(async () => {
    env.w = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; env.ab = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB; env.daten = process.env.CENTRIC_DATEN;
    basis = await mkdtemp(path.join(tmpdir(), "centric-e9m-"));
    process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = "pfeffer-e9-wirkungsbeginn-0123456789";
    process.env.CENTRIC_DATEN = basis;
    SW = await import("../server/lib/schichtmodell-wirkung.mjs");
    B = await import("../server/lib/bestand.mjs");
    A = await import("../server/lib/ablage.mjs");
  });
  afterEach(() => { wirksam(false); if (SW) { SW.schichtmodellWirkungVerbinden(); SW.wirkungsbeginnHeuteSetzen(null); } });
  afterAll(async () => {
    for (const [k, x] of [["CENTRIC_SCHICHTMODELL_WIRKUNG", env.w], ["CENTRIC_SCHICHTMODELL_WIRKUNG_AB", env.ab], ["CENTRIC_DATEN", env.daten]])
      if (x === undefined) delete process.env[k]; else process.env[k] = x;
    if (basis) await rm(basis, { recursive: true, force: true });
  });
  const mit = (id, extra) => ({ ...betrieb([person(`${id}p`, [zu("a", "fsn", "2027-01-01")])]), id, ...extra });

  it("Bibliothek: Beobachtungstag — frühestens der Erste des Monats NACH dem Tag (auch wenn der Tag ein Monatserster ist)", () => {
    expect(FP.wirkungsbeginnBetrieb(mit("b", {}), "2027-01-01", "2027-02-15")).toBe("2027-03-01");
    expect(FP.wirkungsbeginnBetrieb(mit("b", {}), "2027-01-01", "2027-02-01")).toBe("2027-03-01");
    expect(FP.wirkungsbeginnBetrieb(mit("b", {}), "2027-01-01", "2026-12-03")).toBe("2027-01-01");
    expect(FP.wirkungsbeginnBetrieb(mit("b", { freigaben: { "2027-05": { stand: 1 } } }), "2027-01-01", "2027-02-15")).toBe("2027-06-01");
    expect(FP.wirkungsbeginnBetrieb(mit("b", {}), "2027-01-01", "kaputt")).toBe("2027-01-01");
  });

  it("Bibliothek: eine Quelle mit false (oder ungültig, oder werfend) sperrt genau diesen Betrieb; null bleibt „keine Grenze“", () => {
    FP.schichtmodellWirkungSetzen(true);
    FP.schichtmodellStichtagSetzen((m) => (m && m.id === "zu" ? false : "2027-01-01"));
    expect(FP.schichtmodellWirkungAm("2027-06-01", { id: "zu" })).toBe(false);
    expect(FP.schichtmodellWirkungAm("2027-06-01", { id: "auf" })).toBe(true);
    expect(FP.schichtmodellGesperrt({ id: "zu" })).toBe(true);
    const p = person("a1", [zu("a", "frueh1", "2027-01-01")]);
    const tage = ["2027-02-02", "2027-02-03"];
    /* gesperrt: wie AUS (Betriebsfolge), offen: das Modell (jeden Tag F) */
    expect(tage.some((d) => FP.planDienst({ ...betrieb([p]), id: "zu" }, p, d) !== "F")).toBe(true);
    expect(tage.every((d) => FP.planDienst({ ...betrieb([p]), id: "auf" }, p, d) === "F")).toBe(true);
    expect(FP.schichtmodellKlaerungen({ ...betrieb([p]), id: "zu" }, "2027-01-01", "2027-01-31").faelle).toEqual([]);
    for (const q of ["kaputt", 20270101, () => { throw new Error("x"); }]) {
      FP.schichtmodellStichtagSetzen(typeof q === "function" ? q : () => q);
      expect(FP.schichtmodellWirkungAm("2027-06-01", { id: "x" }), String(q)).toBe(false);
    }
    FP.schichtmodellStichtagSetzen(null);
    expect(FP.schichtmodellWirkungAm("2027-06-01", { id: "x" })).toBe(true);
  });

  it("Server-Quelle: festgeschrieben gilt; fehlend oder ungültig sperrt den Betrieb (Planrechnung wie AUS)", () => {
    wirksam(true);
    SW.schichtmodellWirkungVerbinden();
    const p = person("a1", [zu("a", "frueh1", "2027-01-01")]);
    const offen = { ...betrieb([p]), id: "o" };
    const fest = { ...betrieb([p]), id: "f", [FELD]: "2027-01-01" };
    const kaputt = { ...betrieb([p]), id: "k", [FELD]: "2027-13-01" };
    const tage = ["2027-02-02", "2027-02-03"];
    /* Opus W71: die Laufzeit prüft Raum UND Betrieb; der Raum kommt aus der Anfrage (hier: Raum „e9-rein“, Freigabe „e9-rein/f“). */
    imWirkungsRaum("e9-rein", () => {
      expect(tage.every((d) => FP.planDienst(fest, p, d) === "F")).toBe(true);
      expect(tage.some((d) => FP.planDienst(offen, p, d) !== "F")).toBe(true);
      expect(tage.some((d) => FP.planDienst(kaputt, p, d) !== "F")).toBe(true);
    });
    /* Ohne Raum der Anfrage: auch der festgeschriebene Betrieb gesperrt. */
    expect(tage.some((d) => FP.planDienst(fest, p, d) !== "F")).toBe(true);
  });

  it("festschreiben: Beobachtungstag zählt; ein gespeicherter ungültiger Wert bleibt (gesperrt, nie neu berechnet)", () => {
    const opt = { wirksam: true, stichtag: "2027-01-01", heute: "2027-02-15", ...FREI };
    const alt = { mandanten: [mit("b1", {}), mit("b2", { [FELD]: "kaputt" }), mit("b3", { freigaben: { "2027-04": { stand: 1 } } })] };
    const neu = { mandanten: [mit("b1", {}), mit("b2", { [FELD]: "2027-01-01" }), mit("b3", { freigaben: { "2027-04": { stand: 1 } } })] };
    expect(SW.wirkungsbeginnFestschreiben(alt, neu, opt).mandanten.map((x) => x[FELD])).toEqual(["2027-03-01", "kaputt", "2027-05-01"]);
    /* Wirkung aus: auch der ungültige bleibt — kein Schreibweg ändert ein gespeichertes Feld. */
    expect(SW.wirkungsbeginnFestschreiben(alt, neu, { wirksam: false, stichtag: null }).mandanten.map((x) => x[FELD]))
      .toEqual([undefined, "kaputt", undefined]);
  });

  it("erste Beobachtung (GET): schreibt fest, ohne Inhalt zu ändern; danach kein Schreiben mehr; AUS: nichts", async () => {
    const store = A.getStore({ name: "centric", consistency: "strong" });
    const raum = "e9m-beob";
    const e = await B.bestandSchreiben(store, raum, { mandanten: [mit("b1", { freigaben: { "2027-02": { stand: 1 } } }), mit("b2", {})] }, { durch: "P" });
    expect(e.ok).toBe(true);
    /* AUS: nichts geschrieben */
    expect((await B.wirkungsbeginnBeobachten(store, raum)).geschrieben).toBe(false);
    wirksam(true);
    SW.wirkungsbeginnHeuteSetzen(() => "2027-03-10");
    const vorher = (await B.bestandLesenStreng(store, raum)).bestand;
    const r = await B.wirkungsbeginnBeobachten(store, raum);
    expect(r.geschrieben).toBe(true);
    const nach = await B.bestandLesenStreng(store, raum);
    expect(nach.bestand.mandanten.map((x) => x[FELD])).toEqual(["2027-04-01", "2027-04-01"]);
    /* sonst unverändert — außer dem Nachweis der Festschreibung (W71 P6 (3)), der zur Festschreibung gehört */
    expect(nach.bestand.mandanten.map((x) => x.schichtmodellWirkungNachweis?.durch)).toEqual(["Wirkungsbeginn der Schichtmodelle (erste Beobachtung)",
      "Wirkungsbeginn der Schichtmodelle (erste Beobachtung)"]);
    const ohne = (b) => JSON.stringify(b.mandanten.map((x) => { const { [FELD]: _w, schichtmodellWirkungNachweis: _n, ...rest } = x; return rest; }));
    expect(ohne(nach.bestand)).toBe(ohne(vorher));
    /* Ein späterer Beobachtungstag ändert nichts mehr, und es wird nicht erneut geschrieben. */
    SW.wirkungsbeginnHeuteSetzen(() => "2027-08-10");
    expect((await B.wirkungsbeginnBeobachten(store, raum)).geschrieben).toBe(false);
    expect((await B.bestandLesenStreng(store, raum)).stand).toBe(nach.stand);
    /* Abschalten und wieder einschalten: der Wert bleibt (beim ERSTEN Einschalten festgeschrieben). */
    wirksam(false);
    let w = await B.bestandSchreiben(store, raum, { mandanten: [mit("b1", {}), mit("b2", {})] }, { erwarteterStand: nach.stand, durch: "P" });
    wirksam(true);
    w = await B.bestandSchreiben(store, raum, { mandanten: [mit("b1", { [FELD]: "2027-01-01" }), mit("b2", {})] }, { erwarteterStand: w.stand, durch: "P" });
    expect(w.ok).toBe(true);
    expect((await B.bestandLesenStreng(store, raum)).bestand.mandanten.map((x) => x[FELD])).toEqual(["2027-04-01", "2027-04-01"]);
  });

  it("L-16: Altbestand ohne Kern (bestand:<raum>) — ein mitgeschriebenes Feld wird nicht übernommen, berechnet aus dem Altbestand", async () => {
    const store = A.getStore({ name: "centric", consistency: "strong" });
    const raum = "e9m-altbestand";
    /* Unzerlegter Altbestand: Mai 2027 freigegeben, kein Feld. */
    await store.setJSON(`bestand:${raum}`, { mandanten: [mit("b1", { freigaben: { "2027-05": { stand: 1 } } })] });
    wirksam(true);
    SW.wirkungsbeginnHeuteSetzen(() => "2026-12-03");
    /* Erster Schreibvorgang (Übernahme des Altbestands) bringt einen erfundenen Wert mit. */
    const e = await B.bestandSchreiben(store, raum, { mandanten: [mit("b1", { freigaben: { "2027-05": { stand: 1 } }, [FELD]: "2027-01-01" })] }, { durch: "P" });
    expect(e.ok).toBe(true);
    expect((await B.bestandLesenStreng(store, raum)).bestand.mandanten[0][FELD]).toBe("2027-06-01");
    /* Wirkung aus: ein mitgeschriebener Wert in einen Altbestand entsteht nie. */
    wirksam(false);
    const raum2 = "e9m-altbestand-aus";
    await store.setJSON(`bestand:${raum2}`, { mandanten: [mit("b1", {})] });
    await B.bestandSchreiben(store, raum2, { mandanten: [mit("b1", { [FELD]: "2027-01-01" })] }, { durch: "P" });
    expect(FELD in (await B.bestandLesenStreng(store, raum2)).bestand.mandanten[0]).toBe(false);
  });

  it("GET /api/bestand beobachtet vor dem Lesen; die Antwort nennt nur einen festgeschriebenen Beginn (sonst null)", async () => {
    const daten = await readFile(path.resolve(import.meta.dirname, "../server/funktionen/daten.mjs"), "utf8");
    expect(daten).toMatch(/await wirkungsbeginnBeobachtenEinmal\(/);
    expect(daten).toMatch(/schichtmodellWirkungAb: wirkungsbeginnServer\([^)]*\)\) \|\| null/);
  });

  it("/einrichten zeigt den Wirkungsbeginn je Betrieb (Stand festgeschrieben, offen mit Vorschau, ungültig)", async () => {
    const st = SW.wirkungsbeginnUebersicht({ mandanten: [mit("b1", { name: "Eins", [FELD]: "2027-02-01" }), mit("b2", { name: "Zwei" }),
      mit("b3", { name: "Drei", [FELD]: "x" })] }, { wirksam: true, stichtag: "2027-01-01", heute: "2027-01-20", ...FREI });
    expect(st).toEqual([
      { id: "b1", name: "Eins", stand: "festgeschrieben", wirkungsbeginn: "2027-02-01", freigabe: "2027-01-01", nachweis: null },   // W71 P6 (3): ohne Nachweis null
      /* W71 P6 (1)/(2): Freigabe je Betrieb; Vorprüfung für den offenen, freigegebenen Betrieb — der Januar läuft schon, der
         Freigabestichtag passt nicht (frühestens Februar), festgeschrieben würde der Februar (Vorschau); die Person rechnete an den vergangenen Januartagen anders (1). */
      { id: "b2", name: "Zwei", stand: "offen", wirkungsbeginn: null, freigabe: "2027-01-01", vorschau: "2027-02-01",
        vorpruefung: { ab: "2027-01-01", zulaessig: true, fruehester: "2027-02-01", konflikte: [], personen: 1, begrenzt: false, passt: false } },
      { id: "b3", name: "Drei", stand: "ungueltig", wirkungsbeginn: null, freigabe: "2027-01-01" },
    ]);
    const ein = await readFile(path.resolve(import.meta.dirname, "../server/funktionen/einrichten.mjs"), "utf8");
    expect(ein).toMatch(/pfad === "wirkungsbeginn"/);
    expect(ein).toMatch(/wirkungsbeginnUebersicht\(/);
  });
});
