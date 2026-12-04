/* W71 P6 (1) und (2) [S] (Betreiberentscheidung 03.12. §3, präzisiert E-9; ABSCHLUSS-ABGLEICH A-3 Nr. 3):
   (1) Freigabe je Betrieb, fail-closed. CENTRIC_SCHICHTMODELL_WIRKUNG und …_AB sind global; wer sie setzt, schaltete die
       Wirkung bisher für ALLE Betriebe ein. Neu: CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE nennt je Betrieb
       „<raum>/<betrieb>=<Stichtag>“. Nur genannte Betriebe werden festgeschrieben und wirken; alle anderen sind gesperrt
       (wie ohne festgeschriebenen Beginn). Leer, fehlend oder ungültig: kein Betrieb (fail-closed). Der Stichtag je
       Betrieb folgt den E-9-Regeln (Monatserster, frühestens 2027-01-01); es gilt der spätere von global und Betrieb.
       So gilt „01.02.2027 nur Prüfbetrieb A“: CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE=<raumA>/<betriebA>=2027-02-01.
   (2) Vorprüfung je Betrieb: nur lesend, nur Zahlen und Monate (keine Personen), GET /einrichten/wirkungsvorpruefung.
   Nur synthetische Daten; Wirkung nur im Test eingeschaltet. */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const FELD = "schichtmodellWirkungAb";
const LISTE = "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE";
const DA = [
  { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
];
const betrieb = (id, extra = {}) => ({
  id, name: `Betrieb ${id}`, bundesland: "HE", dienstarten: JSON.parse(JSON.stringify(DA)),
  schichtmodelle: [{ id: "nacht", name: "Nacht", tage: ["N"] }],
  zyklus: { tage: ["F"], wochen: 1 }, anker: "2026-01-05", einheiten: [{ id: "e1", name: "E1", versatzTage: 0 }],
  personen: [{ id: `${id}p`, vorname: "V", nachname: "Erfunden", eintritt: "2020-01-01", wochenstunden: 40, urlaubsanspruch: 30,
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    schichtmodellZuordnungen: [{ id: "z", modellId: "nacht", gueltigAb: "2026-11-01", gueltigBis: null, versatz: 0 }] }],
  abweichungen: {}, abwesenheiten: [], qualifikationen: [], einstellungen: { ruhezeit: 11, sollWochenstunden: 40 }, ...extra,
});

let S, SP, SW, FP, SZ, B, A, basis;
const env = {};
const NAMEN = ["CENTRIC_SCHICHTMODELL_WIRKUNG", "CENTRIC_SCHICHTMODELL_WIRKUNG_AB", LISTE, "CENTRIC_DATEN"];
const wirksam = (an, liste) => {
  if (an) { process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true"; process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01"; }
  else { delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB; }
  if (liste === undefined) delete process.env[LISTE]; else process.env[LISTE] = liste;
};
beforeAll(async () => {
  for (const k of NAMEN) env[k] = process.env[k];
  basis = await mkdtemp(path.join(tmpdir(), "centric-w71-freigabe-"));
  process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = "pfeffer-w71-freigabe-0123456789abcdef";
  process.env.CENTRIC_DATEN = basis;
  S = await import("../server/lib/schalter.mjs");
  SP = await import("../server/lib/schichtmodell-sperre.mjs");
  SW = await import("../server/lib/schichtmodell-wirkung.mjs");
  FP = await import("../server/lib/fachpruefung.mjs");
  SZ = await import("../server/lib/schichtzuordnung.mjs");
  B = await import("../server/lib/bestand.mjs");
  A = await import("../server/lib/ablage.mjs");
  SP.wirkungsbeginnHeuteSetzen(() => "2026-12-03");
});
afterEach(() => { wirksam(false); if (SW) SW.schichtmodellWirkungVerbinden(); });
afterAll(async () => {
  for (const k of NAMEN) if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k];
  if (SP) SP.wirkungsbeginnHeuteSetzen(null);
  if (basis) await rm(basis, { recursive: true, force: true });
});

describe("W71 P6 (1): Freigabe je Betrieb, fail-closed", () => {
  it("F1 Liste: nur gültige Einträge (Raum/Betrieb=Monatserster ≥ 2027-01-01); Widerspruch, Unsinn und leer zählen nicht", () => {
    wirksam(false, " raum-a/b1=2027-02-01, raum-b/b2=2027-03-01\nraum-c/b3=2027-02-15,raum-d/b4=2026-12-01,ohne-betrieb=2027-01-01,"
      + "raum-e/b5=2027-01-01,raum-e/b5=2027-02-01,x/b6=2027-01-01,raum-f/b7=");
    const l = S.schichtmodellWirkungBetriebe();
    expect([...l.eintraege.entries()]).toEqual([["raum-a/b1", "2027-02-01"], ["raum-b/b2", "2027-03-01"]]);
    expect(l.ungueltig).toBe(7);
    expect(S.schichtmodellWirkungBetriebStichtag("raum-a", "b1")).toBe("2027-02-01");
    expect(S.schichtmodellWirkungBetriebStichtag("raum-b", "b1")).toBeNull();
    wirksam(false, "");
    expect(S.schichtmodellWirkungBetriebe().eintraege.size).toBe(0);
    wirksam(false);
    expect(S.schichtmodellWirkungBetriebe()).toEqual({ eintraege: new Map(), ungueltig: 0 });
  });

  it("F2 festschreiben (rein): nur der freigegebene Betrieb, mit dem späteren Stichtag; ohne Raum oder Liste nichts", () => {
    const alt = { mandanten: [betrieb("pa"), betrieb("pb")] };
    const opt = { wirksam: true, stichtag: "2027-01-01", heute: "2026-12-03", durch: "T", jetzt: "2026-12-03T09:00:00.000Z" };
    const frei = (raum, id) => (raum === "raum-a" && id === "pa" ? "2027-02-01" : null);
    const aus = SP.wirkungsbeginnFestschreiben(alt, alt, { ...opt, raum: "raum-a", freigabe: frei });
    expect(aus.mandanten.map((x) => x[FELD] ?? null)).toEqual(["2027-02-01", null]);
    expect(aus.mandanten[0].schichtmodellWirkungNachweis.grundlage).toMatchObject({ stichtag: "2027-02-01", freigabe: "2027-02-01" });
    /* globaler Stichtag später als der des Betriebs: der globale */
    const spaeter = SP.wirkungsbeginnFestschreiben(alt, alt, { ...opt, stichtag: "2027-04-01", raum: "raum-a", freigabe: frei });
    expect(spaeter.mandanten[0][FELD]).toBe("2027-04-01");
    /* ohne Raum (Aufrufer kennt ihn nicht) oder ohne Eintrag: nichts festgeschrieben */
    expect(SP.wirkungsbeginnFestschreiben(alt, alt, { ...opt, freigabe: frei })).toBe(alt);
    expect(SP.wirkungsbeginnFestschreiben(alt, alt, { ...opt, raum: "raum-a", freigabe: () => null })).toBe(alt);
    /* Vorgabe aus der Umgebung: leer ⇒ nichts */
    expect(SP.wirkungsbeginnFestschreiben(alt, alt, { ...opt, raum: "raum-a" })).toBe(alt);
  });

  it("F3 Laufzeit: ein festgeschriebener Beginn wirkt nur, solange der Betrieb freigegeben ist (Rücknahme sperrt)", () => {
    const m = betrieb("pa", { [FELD]: "2027-02-01" });
    expect(SP.wirkungsbeginnServer(m, "2027-01-01", { raum: "raum-a", freigabe: () => "2027-01-01" })).toBe("2027-02-01");
    expect(SP.wirkungsbeginnServer(m, "2027-01-01", { raum: "raum-a", freigabe: () => null })).toBe(false);
    wirksam(true, "raum-a/pa=2027-02-01");
    expect(SP.imWirkungsRaum("raum-a", () => SP.wirkungsbeginnServer(m))).toBe("2027-02-01");
    wirksam(true, "raum-a/andere=2027-02-01");
    expect(SP.imWirkungsRaum("raum-a", () => SP.wirkungsbeginnServer(m))).toBe(false);
    SW.schichtmodellWirkungVerbinden();
    expect(SP.imWirkungsRaum("raum-a", () => FP.schichtmodellWirkungAm("2027-03-02", m))).toBe(false);
  });

  it("F4 Schreibweg: zwei Betriebe in einem Raum, nur Prüfbetrieb A freigegeben — B bleibt gesperrt und rechnet wie AUS", async () => {
    const store = A.getStore({ name: "centric", consistency: "strong" });
    const raum = "w71-freigabe-raum";
    let e = await B.bestandSchreiben(store, raum, { mandanten: [betrieb("pa"), betrieb("pb")] }, { durch: "P" });
    wirksam(true, `${raum}/pa=2027-02-01`);
    SW.schichtmodellWirkungVerbinden();
    e = await B.bestandSchreiben(store, raum, { mandanten: [betrieb("pa"), betrieb("pb")] }, { erwarteterStand: e.stand, durch: "Leitung" });
    expect(e.ok).toBe(true);
    const [ma, mb] = (await B.bestandLesenStreng(store, raum)).bestand.mandanten;
    expect(ma[FELD]).toBe("2027-02-01");
    expect(FELD in mb).toBe(false);
    SP.imWirkungsRaum(raum, () => {   // Opus W71: Laufzeit im Raum der Anfrage
      expect(FP.schichtmodellWirkungAm("2027-02-02", ma)).toBe(true);
      expect(FP.schichtmodellWirkungAm("2027-01-31", ma)).toBe(false);
      expect(FP.schichtmodellWirkungAm("2027-02-02", mb)).toBe(false);
      expect(FP.planDienst(ma, ma.personen[0], "2027-02-02")).toBe("N");
      expect(FP.planDienst(mb, mb.personen[0], "2027-02-02")).toBe("F");
    });
    /* Erste Beobachtung im Raum: B wird auch dann nicht festgeschrieben. */
    expect((await B.wirkungsbeginnBeobachten(store, raum)).geschrieben).toBe(false);
  });

  it("F6 Opus 1: die Laufzeit prüft Raum UND Betrieb — gleiche Betriebs-id in Raum B bleibt gesperrt", () => {
    const m = betrieb("pa", { [FELD]: "2027-02-01" });
    wirksam(true, "raum-a/pa=2027-02-01");
    SW.schichtmodellWirkungVerbinden();
    expect(SP.wirkungsbeginnServer(m, "2027-01-01", { raum: "raum-a" })).toBe("2027-02-01");
    expect(SP.wirkungsbeginnServer(m, "2027-01-01", { raum: "raum-b" })).toBe(false);
    expect(SP.wirkungsbeginnServer(m, "2027-01-01", { raum: null })).toBe(false);
    /* Ohne Raum der Anfrage (kein Kontext) gesperrt; im Kontext nur der freigegebene Raum. */
    expect(SP.wirkungsbeginnServer(m)).toBe(false);
    expect(FP.schichtmodellWirkungAm("2027-03-02", m)).toBe(false);
    expect(SP.imWirkungsRaum("raum-a", () => FP.schichtmodellWirkungAm("2027-03-02", m))).toBe(true);
    expect(SP.imWirkungsRaum("raum-b", () => FP.schichtmodellWirkungAm("2027-03-02", m))).toBe(false);
    expect(SP.imWirkungsRaum("raum-b", () => FP.planDienst(m, m.personen[0], "2027-03-02"))).toBe("F");
    expect(SP.imWirkungsRaum("raum-a", () => FP.planDienst(m, m.personen[0], "2027-03-02"))).toBe("N");
    /* Widersprüchlicher Raum in einer Anfrage: gesperrt. */
    expect(SP.imWirkungsRaum("raum-a", () => { SP.wirkungsRaumMerken("raum-b"); return SP.wirkungsbeginnServer(m); })).toBe(false);
    expect(SP.imWirkungsRaum("raum-a", () => { SP.wirkungsRaumMerken("raum-a"); return SP.wirkungsbeginnServer(m); })).toBe("2027-02-01");
  });

  it("F6b Opus 1: Kopie bzw. Rücksicherung in einen anderen Raum — der mitgebrachte Wert wirkt dort nur mit Eintrag für DIESEN Raum", async () => {
    const store = A.getStore({ name: "centric", consistency: "strong" });
    const ra = "w71-kopie-quelle", rb = "w71-kopie-ziel", rc = "w71-kopie-frei";
    let e = await B.bestandSchreiben(store, ra, { mandanten: [betrieb("pa")] }, { durch: "P" });
    wirksam(true, `${ra}/pa=2027-02-01,${rc}/pa=2027-03-01`);
    SW.schichtmodellWirkungVerbinden();
    e = await B.bestandSchreiben(store, ra, { mandanten: [betrieb("pa")] }, { erwarteterStand: e.stand, durch: "Leitung" });
    expect(e.ok).toBe(true);
    const quelle = (await B.bestandLesenStreng(store, ra)).bestand;
    expect(quelle.mandanten[0][FELD]).toBe("2027-02-01");
    /* Raum B ohne Eintrag: der mitgebrachte Wert wird nicht übernommen und wirkt nicht. */
    expect((await B.bestandSchreiben(store, rb, JSON.parse(JSON.stringify(quelle)), { durch: "Kopie" })).ok).toBe(true);
    const mb = (await B.bestandLesenStreng(store, rb)).bestand.mandanten[0];
    expect(FELD in mb).toBe(false);
    expect(SP.imWirkungsRaum(rb, () => FP.schichtmodellWirkungAm("2027-03-02", mb))).toBe(false);
    /* Auch ein Wert, der am Schreibweg vorbei im Bestand steht, wirkt in B nicht. */
    const roh = JSON.parse(JSON.stringify(quelle.mandanten[0]));
    expect(SP.imWirkungsRaum(rb, () => FP.schichtmodellWirkungAm("2027-03-02", roh))).toBe(false);
    expect((await B.wirkungsbeginnBeobachten(store, rb)).geschrieben).toBe(false);
    /* Raum C mit eigenem Eintrag: der Wert bleibt, wirkt aber erst ab dem späteren Stichtag des Eintrags. */
    expect((await B.bestandSchreiben(store, rc, JSON.parse(JSON.stringify(quelle)), { durch: "Kopie" })).ok).toBe(true);
    const mc = (await B.bestandLesenStreng(store, rc)).bestand.mandanten[0];
    expect(mc[FELD]).toBe("2027-02-01");
    expect(SP.imWirkungsRaum(rc, () => FP.schichtmodellWirkungAm("2027-02-15", mc))).toBe(false);
    expect(SP.imWirkungsRaum(rc, () => FP.schichtmodellWirkungAm("2027-03-01", mc))).toBe(true);
    /* Die Quelle selbst wirkt weiter, in ihrem Raum. */
    expect(SP.imWirkungsRaum(ra, () => FP.schichtmodellWirkungAm("2027-02-02", quelle.mandanten[0]))).toBe(true);
  });

  it("F7 Opus 2: zur Laufzeit gilt der spätere von festgeschriebenem Wert und Stichtag des Eintrags", () => {
    const m = betrieb("pa", { [FELD]: "2027-01-01" });
    wirksam(true, "raum-a/pa=2027-02-01");
    SW.schichtmodellWirkungVerbinden();
    expect(SP.wirkungsbeginnServer(m, "2027-01-01", { raum: "raum-a" })).toBe("2027-02-01");
    expect(SP.imWirkungsRaum("raum-a", () => FP.schichtmodellWirkungAm("2027-01-15", m))).toBe(false);
    expect(SP.imWirkungsRaum("raum-a", () => FP.schichtmodellWirkungAm("2027-01-31", m))).toBe(false);
    expect(SP.imWirkungsRaum("raum-a", () => FP.schichtmodellWirkungAm("2027-02-01", m))).toBe(true);
    /* Später festgeschrieben als der Eintrag: der festgeschriebene Wert. */
    expect(SP.wirkungsbeginnServer(betrieb("pa", { [FELD]: "2027-04-01" }), "2027-01-01", { raum: "raum-a" })).toBe("2027-04-01");
  });

  it("F8 Opus 1: der Datenweg und die Sitzungsprüfung merken den Raum der Anfrage; der Server legt je Anfrage einen Kontext an", async () => {
    const lies = (p) => readFile(path.join(path.dirname(new URL(import.meta.url).pathname), "..", p), "utf8");
    expect(await lies("server/funktionen/daten.mjs")).toMatch(/wirkungsRaumMerken\(s\.nurSicherung \? null : s\.bestand\)/);
    expect(await lies("server/lib/arbeitssitzung.mjs")).toMatch(/wirkungsRaumMerken\(/);
    expect(await lies("server.mjs")).toMatch(/imWirkungsRaum\(null, \(\) => route\.handler\(anfrage, kontext\)\)/);
    /* Opus (Raumbindung) 1: der Kalender-Feed läuft ohne Sitzung und merkt den Raum seines Eintrags. */
    expect(await lies("server/funktionen/kalender.mjs")).toMatch(/wirkungsRaumMerken\(eintrag\.bestand\)/);
    /* Der echte Anfrageweg: pruefungen/w71-wirkungsraum-anfrage.test.js (server.mjs als Kindprozess). */
  });

  it("F9 Opus (Raumbindung) 2: ohne Kontext der Anfrage setzt wirkungsRaumMerken nichts (fail-closed)", async () => {
    const m = betrieb("pa", { [FELD]: "2027-02-01" });
    wirksam(true, "raum-a/pa=2027-02-01");
    SP.wirkungsRaumMerken("raum-a");
    expect(SP.wirkungsRaum()).toBeNull();
    expect(SP.wirkungsbeginnServer(m)).toBe(false);
    await Promise.resolve();
    expect(SP.wirkungsRaum()).toBeNull();
    /* Im Kontext wirkt dasselbe Merken. */
    expect(SP.imWirkungsRaum(null, () => { SP.wirkungsRaumMerken("raum-a"); return SP.wirkungsbeginnServer(m); })).toBe("2027-02-01");
  });

  it("F5 /einrichten: Übersicht nennt die Freigabe je Betrieb, Vorschau nur für freigegebene; Warnungen bei leerer oder fehlerhafter Liste", async () => {
    const bestand = { mandanten: [betrieb("pa"), betrieb("pb")] };
    const u = SP.wirkungsbeginnUebersicht(bestand, { wirksam: true, stichtag: "2027-01-01", heute: "2026-12-03", raum: "raum-a",
      freigabe: (r, id) => (id === "pa" ? "2027-02-01" : null) });
    expect(u).toEqual([
      { id: "pa", name: "Betrieb pa", stand: "offen", wirkungsbeginn: null, freigabe: "2027-02-01", vorschau: "2027-02-01",
        vorpruefung: { ab: "2027-02-01", zulaessig: true, fruehester: "2027-01-01", konflikte: [], personen: 0, begrenzt: false, passt: true } },
      { id: "pb", name: "Betrieb pb", stand: "offen", wirkungsbeginn: null, freigabe: null },
    ]);
    wirksam(true);
    expect(SP.wirkungsfreigabeWarnungen().join(" ")).toMatch(/keinen Betrieb frei/);
    wirksam(true, "raum-a/pa=2027-02-15");
    expect(SP.wirkungsfreigabeWarnungen().join(" ")).toMatch(/1 Eintrag.*ungültig/);
    wirksam(true, "raum-a/pa=2027-02-01");
    expect(SP.wirkungsfreigabeWarnungen()).toEqual([]);
    wirksam(false);
    expect(SP.wirkungsfreigabeWarnungen()).toEqual([]);
    const ein = await readFile(path.resolve(import.meta.dirname, "../server/funktionen/einrichten.mjs"), "utf8");
    expect(ein).toMatch(/wirkungsbeginnUebersicht\(gelesenW\.bestand, \{ raum \}\)/);
    expect(ein).toMatch(/wirkungsfreigabeWarnungen\(\)/);
  });
});

describe("W71 P6 (2): Vorprüfung je Betrieb", () => {
  it("V1 rein: zulässig, frühester Beginn, Konflikte mit Art, betroffene Personen nur als Zahl", () => {
    const m = betrieb("pa", { freigaben: { "2027-02": { stand: 1 } } });
    const v = SP.wirkungsVorpruefungBetrieb(m, { ab: "2027-02-01", heute: "2026-12-03" });
    expect(v).toMatchObject({ ab: "2027-02-01", zulaessig: true, fruehester: "2027-03-01", konflikte: [{ monat: "2027-02", arten: ["freigegeben"] }], passt: false });
    expect(v.personen).toBe(1);   // im freigegebenen Februar rechnete die Person bisher F, mit Wirkung N
    expect(JSON.stringify(v)).not.toMatch(/Erfunden|pap/);
    const gut = SP.wirkungsVorpruefungBetrieb(m, { ab: "2027-03-01", heute: "2026-12-03" });
    expect(gut).toMatchObject({ zulaessig: true, konflikte: [], personen: 0, passt: true });
    expect(SP.wirkungsVorpruefungBetrieb(m, { ab: "2027-03-15", heute: "2026-12-03" })).toMatchObject({ zulaessig: false, passt: false });
    expect(SP.wirkungsVorpruefungBetrieb(m, { ab: "2026-12-01", heute: "2026-12-03" })).toMatchObject({ zulaessig: false, passt: false });
    /* ohne ab: der früheste zulässige Beginn wird geprüft */
    expect(SP.wirkungsVorpruefungBetrieb(m, { heute: "2026-12-03" })).toMatchObject({ ab: "2027-03-01", passt: true });
    /* derselbe Kern wie das Werkzeug für den ganzen Bestand */
    expect(SZ.wirkungsbeginn(m, "2026-12-03")).toBe("2027-03-01");
  });

  it("V2 Weg: GET /einrichten/wirkungsvorpruefung je Raum und Betrieb, nur lesend; die Übersicht nennt sie für freigegebene Betriebe", async () => {
    const ein = await readFile(path.resolve(import.meta.dirname, "../server/funktionen/einrichten.mjs"), "utf8");
    const i = ein.indexOf('pfad === "wirkungsvorpruefung"');
    expect(i).toBeGreaterThan(0);
    const block = ein.slice(i, i + 1800);
    expect(block).toMatch(/req\.method !== "GET"/);
    expect(block).toMatch(/wirkungsVorpruefungBetrieb\(/);
    expect(block).not.toMatch(/bestandSchreiben|teileSchreiben|wirkungsbeginnBeobachten/);
    const u = SP.wirkungsbeginnUebersicht({ mandanten: [betrieb("pa", { freigaben: { "2027-02": { stand: 1 } } })] },
      { wirksam: true, stichtag: "2027-01-01", heute: "2026-12-03", raum: "r", freigabe: () => "2027-02-01" });
    expect(u[0].vorpruefung).toMatchObject({ ab: "2027-02-01", passt: false, konflikte: [{ monat: "2027-02", arten: ["freigegeben"] }] });
  });
});
