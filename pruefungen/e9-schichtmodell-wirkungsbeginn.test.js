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
