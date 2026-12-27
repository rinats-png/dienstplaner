/* S7 nach Betreiberentscheidung 04.12.2026 Nr. 8 (W47): Die zweite Freigabe ist Standard. Lohnfreigabe, Storno und die
   Kennzeichnung veralteter Folgemonate wirken als Standard ab einem Stichtag (Abrechnungsmonat). Seit der Entscheidung
   04.12.2026 09:00 Nr. 1 (W52) je Betrieb: CENTRIC_LOHN_FREIGABE_STANDARD_AB ist nur noch der früheste Monat (seit NEU-3B ab 2027-01, zuvor 2027-02) und
   Notaus; wirksam wird der Standard erst mit der Einführung im Betrieb (einstellungen.lohnFreigabeStandard, Betreiberweg,
   pruefungen/s7-person-lohnfreigabe.test.js). Die Monate dieser Datei liegen ab 2027-02 (VOR = 2027-01, weiterhin vor dem gesetzten Wert);
   der Ausnahmeweg für Betriebe mit genau einer freigabeberechtigten Person gilt nur für Korrekturen mit Anlass „gesetzlich“,
   mit Pflichtbegründung und Protokoll, dunkel hinter CENTRIC_LOHN_AUSNAHME_GESETZLICH. Über den echten Serverweg
   (server/funktionen/daten.mjs), Wegwerfablage im Temp-Verzeichnis, erfundene Daten. */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const SCHALTER = ["CENTRIC_LOHN_ZWEITE_FREIGABE", "CENTRIC_LOHN_STORNO", "CENTRIC_LOHN_FOLGEMONATE", "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
  "CENTRIC_LOHN_AUSNAHME_GESETZLICH"];
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, FL, MA;
/** Wirkungsmonat der Einführung im Betrieb, den betrieb() einträgt (null: nicht eingeführt). */
let standardFuerBetrieb = null;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s7-nr8-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-s7-nr8-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
  MA = await import("../server/lib/monatsabschluss.mjs");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(() => { for (const k of SCHALTER) delete process.env[k]; vi.setSystemTime(new Date(JETZT)); standardFuerBetrieb = null; });
/** W52: Standard im Test ab 2027-02 gesetzt (Umgebung; Untergrenze seit NEU-3B: 2027-01) und im Betrieb ab `ab` eingeführt (wie nach dem Betreiberweg). */
const standardAb = async (ab) => {
  process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02";
  standardFuerBetrieb = ab;
};

const ROLLEN = { l1: "leitung", l2: "leitung", p1: "planer", a1: "mitarbeiter", a2: "mitarbeiter" };
const TAGE = { "2027-01": ["11", "12", "13", "14", "16"], "2027-02": ["01", "02", "03", "04", "06"], "2027-03": ["01", "02", "03", "04", "06"] };
function betrieb({ mitL1 = false } = {}) {
  const m = A.leererMandant("Lohn S7 Nr. 8 (erfunden)", "pflege");
  const e1 = m.einheiten[0].id;
  const ohneVorgabe = { mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} };
  m.id = "m1";
  m.bundesland = "BY";
  m.dienstarten = [{ ...m.dienstarten[0], ...ohneVorgabe, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" }];
  m.einstellungen = { ...m.einstellungen, nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11,
    ...(standardFuerBetrieb ? { lohnFreigabeStandard: { ab: standardFuerBetrieb, eingefuehrtAm: "2026-12-01T09:00:00.000Z", von: "betreiber" } } : {}) };
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01" }));
  m.abweichungen = {}; m.erfassung = {};
  for (const id of mitL1 ? ["a1", "a2", "l1"] : ["a1", "a2"]) for (const [mon, tage] of Object.entries(TAGE)) for (const t of tage) {
    m.abweichungen[`${id}|${mon}-${t}`] = "F";
    m.erfassung[`${id}|${mon}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  return m;
}

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.47.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const token = async (id, raum) => (await sitzungAnlegen({ bestand: raum, name: `V ${id.toUpperCase()}`, rolle: ROLLEN[id], person: id,
  betrieb: 0, mandantId: "m1", einheit: null }, 24 * 3600 * 1000)).token;
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const schreiben = async (raum, m) => { await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" }); };
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
const GRUND = "Berichtigung nach Betriebsprüfung der Rentenversicherung, Bescheid vom 01.04.2027";
const post = (t, monat, rumpf) => anfrage("monatsabschluss", { token: t, rumpf: { monat, ...rumpf } });
const sicht = async (t) => (await anfrage("bestand", { methode: "GET", token: t })).bestand.mandanten[0];
const stand = async (t, monat) => FL.lohnexportStand(await sicht(t), monat);
/** Monat abschließen und den ersten Export mit zwei Personen bestätigen (l1 gibt frei, l2 bestätigt). */
const exportZuZweit = async (tL1, tL2, monat) => {
  expect((await post(tL1, monat, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
  const fg = await post(tL1, monat, { aktion: "lohnexport-freigeben", ...(await stand(tL1, monat)) });
  expect(fg.status, fg.roh).toBe(200);
  const ex = await post(tL2, monat, { aktion: "lohnexport", ...(await stand(tL2, monat)), ...TROTZ });
  expect(ex.status, ex.roh).toBe(200);
};
/** a1 hat den Samstagsdienst am 06.02.2027 nicht geleistet (PUT durch die Person mit dem Token). */
const istAendern = async (t, tag = "a1|2027-02-06") => {
  const g = await anfrage("bestand", { methode: "GET", token: t });
  const b = JSON.parse(JSON.stringify(g.bestand));
  delete b.mandanten[0].abweichungen[tag];
  delete b.mandanten[0].erfassung[tag];
  const put = await anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
  expect(put.status, put.roh).toBe(200);
};
/** W204 (Weglassen ist Löschen): Die eigene Ist-Zeit ändert die Leitung nicht über das Speichern (W78 F4, 403
 *  SELBSTKORREKTUR) — in der Praxis kommt sie über einen Korrekturantrag, den eine andere Person entscheidet. Für
 *  Befund 2 zählt nur, dass die Korrektur eigene Lohnzeilen ändert; die Änderung steht deshalb direkt im gespeicherten
 *  Stand (wie nach einem entschiedenen Antrag), nicht über den gesperrten Speicherweg. */
const istAendernGespeichert = async (raum, tag) => {
  const g = await B.bestandLesen(laden(), raum);
  const b = structuredClone(g.bestand);
  delete b.mandanten[0].abweichungen[tag];
  delete b.mandanten[0].erfassung[tag];
  const w = await B.bestandSchreiben(laden(), raum, b, { durch: "Pruefung (entschiedener Korrekturantrag)" });
  expect(w && w.ok).toBe(true);
};
/** Nach dem ersten Export wird l2 Planung — danach gibt es genau eine freigabeberechtigte Person (l1). */
const nurNochEineLeitung = async (raum) => {
  const m = await mandant(raum);
  await schreiben(raum, { ...m, personen: m.personen.map((p) => (p.id === "l2" ? { ...p, rolle: "planer" } : p)) });
};
const VOR = "2027-01", M1 = "2027-02", M2 = "2027-03";

/* W52 (Entscheidung 04.12.2026 09:00 Nr. 1): Die Tests zum globalen, bei der ersten Beobachtung festgeschriebenen Stichtag
   (Befund 3, Hostverlust-Werkzeug) entfallen — der Umgebungswert stellt keinen Betrieb mehr um; Stichtag und Einführung
   je Betrieb prüft pruefungen/s7-person-lohnfreigabe.test.js. */
describe("Nr. 8: Schalter", () => {
  it("Ausnahmeweg nur genau „true“; die Einzelschalter wirken weiter für alle Monate", async () => {
    const S = await import("../server/lib/schalter.mjs");
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    expect(S.zweiteFreigabeFuer(betrieb(), VOR)).toBe(true);
    for (const w of [undefined, "", "1", "TRUE", "yes"]) {
      if (w === undefined) delete process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH; else process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = w;
      expect(S.ausnahmeGesetzlichAn(), String(w)).toBe(false);
    }
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    expect(S.ausnahmeGesetzlichAn()).toBe(true);
  });

  it("RELEASE-SCHALTER, Betriebshandbuch und .env.example nennen alle Einträge; Vorgabe aus", async () => {
    const j = JSON.parse(await readFile(new URL("../docs/acc45/RELEASE-SCHALTER.json", import.meta.url), "utf8"));
    expect(j.variablen.CENTRIC_LOHN_FREIGABE_STANDARD_AB.klasse).toBe("konfiguration");
    expect(j.variablen.CENTRIC_LOHN_AUSNAHME_GESETZLICH.klasse).toBe("schalter-aus");
    expect(j.variablen.CENTRIC_LOHN_FREIGABE_PERSON.klasse).toBe("schalter-aus");
    const hb = await readFile(new URL("../docs/BETRIEBSHANDBUCH.md", import.meta.url), "utf8");
    for (const v of ["CENTRIC_LOHN_FREIGABE_STANDARD_AB", "CENTRIC_LOHN_AUSNAHME_GESETZLICH", "CENTRIC_LOHN_FREIGABE_PERSON"]) expect(hb).toContain(`\`${v}\``);
    const env = await readFile(new URL("../.env.example", import.meta.url), "utf8");
    expect(env).toContain("# CENTRIC_LOHN_FREIGABE_STANDARD_AB=");
    expect(env).toContain("# CENTRIC_LOHN_AUSNAHME_GESETZLICH=true");
    expect(env).toContain("# CENTRIC_LOHN_FREIGABE_PERSON=true");
  });
});

describe("Nr. 8: zweite Freigabe als Standard ab dem Stichtag", { timeout: 240000 }, () => {
  it("vor dem Stichtag bestätigt eine Leitung wie bisher; ab dem Stichtag ohne Freigabe 409, dieselbe Person 409, zweite Person 200", async () => {
    await standardAb(M1);
    const raum = "s7-nr8-standard";
    await schreiben(raum, betrieb());
    const [tL1, tL2] = [await token("l1", raum), await token("l2", raum)];
    /* Januar 2027 liegt vor dem Wirkungsmonat: keine Überraschung, eine Person bestätigt. */
    expect((await post(tL1, VOR, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const dez = await post(tL1, VOR, { aktion: "lohnexport", ...(await stand(tL1, VOR)), ...TROTZ });
    expect(dez.status, dez.roh).toBe(200);
    /* Februar 2027: Standard. */
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const s = await stand(tL1, M1);
    const ohne = await post(tL1, M1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect([ohne.status, ohne.code]).toEqual([409, "ZWEITE_FREIGABE_FEHLT"]);
    expect((await post(tL1, M1, { aktion: "lohnexport-freigeben", ...s })).status).toBe(200);
    const selbst = await post(tL1, M1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect([selbst.status, selbst.code]).toEqual([409, "ZWEITE_FREIGABE_SELBST"]);
    expect((await mandant(raum)).monatsabschluss[M1].lohnexport).toBeUndefined();
    const ok = await post(tL2, M1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect(ok.status, ok.roh).toBe(200);
    const e = (await mandant(raum)).monatsabschluss[M1];
    expect(e.lohnexport.freigabe).toMatchObject({ wer: { personId: "l1" } });
    expect(e.lohnexport.wer.personId).toBe("l2");
  });

  it("erster Export: kein Ausnahmeweg — auch bei genau einer Leitung und eingeschaltetem Ausnahmeschalter (409, nichts bestätigt)", async () => {
    await standardAb(M1);
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    const raum = "s7-nr8-erster-export";
    const m = betrieb();
    await schreiben(raum, { ...m, personen: m.personen.map((p) => (p.id === "l2" ? { ...p, rolle: "planer" } : p)) });
    const tL1 = await token("l1", raum);
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const r = await post(tL1, M1, { aktion: "lohnexport", ...(await stand(tL1, M1)), ...TROTZ, ohneZweiteFreigabe: true,
      ohneZweiteFreigabeGrund: GRUND, anlass: "gesetzlich" });
    expect([r.status, r.code]).toEqual([409, "AUSNAHME_NUR_GESETZLICH"]);
    expect((await mandant(raum)).monatsabschluss[M1].lohnexport).toBeUndefined();
  });

  it("Storno braucht zwei Personen; die bestätigte Fassung bleibt unverändert, die Korrektur ist eine neue Revision", async () => {
    await standardAb(M1);
    const raum = "s7-nr8-storno";
    await schreiben(raum, betrieb());
    const [tL1, tL2] = [await token("l1", raum), await token("l2", raum)];
    await exportZuZweit(tL1, tL2, M1);
    const vorher = structuredClone((await mandant(raum)).monatsabschluss[M1]);
    const b = await post(tL1, M1, { aktion: "korrektur-beginnen", anlass: "fehler", grund: "Samstagsdienst war nicht geleistet", exportform: "storno" });
    expect(b.status, b.roh).toBe(200);
    await istAendern(tL1);
    const zu = await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect([zu.status, zu.code]).toEqual([409, "KORREKTUR_FREIGABE_ERFORDERLICH"]);
    const selbst = await post(tL1, M1, { aktion: "korrektur-freigeben", differenz: zu.differenz.abdruck });
    expect([selbst.status, selbst.code]).toEqual([403, "KORREKTUR_ZWEITE_PERSON"]);
    const v = await post(tL2, M1, { aktion: "korrektur-freigeben" });
    expect(v.code, v.roh).toBe("KORREKTUR_DIFFERENZ_FEHLT");
    expect((await post(tL2, M1, { aktion: "korrektur-freigeben", differenz: v.differenz.abdruck })).status).toBe(200);
    const z = await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect(z.status, z.roh).toBe(200);
    const e = (await mandant(raum)).monatsabschluss[M1];
    expect(e.revision).toBe(2);
    expect(e.korrektur.exportform).toBe("storno");
    expect(e.revisionen).toHaveLength(1);
    expect(e.revisionen[0]).toMatchObject({ revision: 1, abdruck: vorher.abdruck, stand: vorher.stand, lohnexport: vorher.lohnexport });
    expect(e.abdruck).not.toBe(vorher.abdruck);
    const zeilen = MA.exportZeilenFuer(await mandant(raum), M1).zeilen;
    expect(zeilen.some((x) => /^Storno R2 zu R1: /.test(x.bezeichnung))).toBe(true);
  });

  it("veraltete Folgemonate werden gekennzeichnet (Standard, ohne CENTRIC_LOHN_FOLGEMONATE)", async () => {
    await standardAb(M1);
    const raum = "s7-nr8-folgemonate";
    await schreiben(raum, betrieb());
    const [tL1, tL2] = [await token("l1", raum), await token("l2", raum)];
    await exportZuZweit(tL1, tL2, M1);
    await exportZuZweit(tL1, tL2, M2);
    expect((await post(tL1, M1, { aktion: "korrektur-beginnen", anlass: "fehler", grund: "Samstagsdienst war nicht geleistet" })).status).toBe(200);
    await istAendern(tL1);
    const v = await post(tL2, M1, { aktion: "korrektur-freigeben" });
    expect((await post(tL2, M1, { aktion: "korrektur-freigeben", differenz: v.differenz.abdruck })).status).toBe(200);
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const m = await mandant(raum);
    expect(m.monatsabschluss[M2].kontoVeraltet).toEqual([expect.objectContaining({ durch: M1, revision: 2 })]);
    expect(MA.veralteteFolgemonate(m).map((x) => x.monat)).toEqual([M2]);
  });
});

describe("Nr. 8: Ausnahmeweg nur für gesetzliche Berichtigungen bei genau einer Leitung", { timeout: 300000 }, () => {
  /** Januar zu zweit exportieren, dann l2 zur Planung machen und eine Korrektur mit `anlass` beginnen und das Ist ändern. */
  const vorbereitet = async (raum, anlass, { eineLeitung = true, mitL1 = false, tag = "a1|2027-02-06" } = {}) => {
    await schreiben(raum, betrieb({ mitL1 }));
    const [tL1, tL2] = [await token("l1", raum), await token("l2", raum)];
    await exportZuZweit(tL1, tL2, M1);
    if (eineLeitung) await nurNochEineLeitung(raum);
    const b = await post(tL1, M1, { aktion: "korrektur-beginnen", anlass, grund: "Berichtigung des Samstagsdienstes" });
    expect(b.status, b.roh).toBe(200);
    if (tag.startsWith("l1|")) await istAendernGespeichert(raum, tag); else await istAendern(tL1, tag);
    return { tL1, tL2, vorher: structuredClone((await mandant(raum)).monatsabschluss[M1].revisionen) };
  };
  const ohne = (grund = GRUND) => ({ aktion: "abschliessen", trotzPrueffaellen: true, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: grund });

  it("Anlass „gesetzlich“, eine Leitung, Begründung: abgeschlossen, protokolliert, bestätigte Fassung unverändert, Vermerk am Export", async () => {
    await standardAb(M1);
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    const raum = "s7-nr8-ausnahme-ok";
    const { tL1, vorher } = await vorbereitet(raum, "gesetzlich");
    const ohneAngabe = await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect([ohneAngabe.status, ohneAngabe.code]).toEqual([409, "KORREKTUR_FREIGABE_ERFORDERLICH"]);
    expect((await post(tL1, M1, { ...ohne(), ohneZweiteFreigabe: "true" })).code).toBe("KORREKTUR_FREIGABE_ERFORDERLICH");
    expect((await post(tL1, M1, ohne("zu kurz"))).status).toBe(422);
    expect((await post(tL1, M1, ohne("x".repeat(501)))).status).toBe(422);
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true, ohneZweiteFreigabe: true })).status).toBe(422);
    expect((await mandant(raum)).monatsabschluss[M1].abgeschlossen).toBe(false);
    const ok = await post(tL1, M1, ohne(`  ${GRUND}  `));
    expect(ok.status, ok.roh).toBe(200);
    const e = (await mandant(raum)).monatsabschluss[M1];
    expect(e.abgeschlossen).toBe(true);
    expect(e.revision).toBe(2);
    expect(e.revisionen).toEqual(vorher);                                   // bestätigte Fassung R1 unverändert
    const abschlussEreignis = e.verlauf.at(-1);
    expect(abschlussEreignis).toMatchObject({ art: "abschluss", revision: 2, ohneZweiteFreigabe: { anlass: "gesetzlich", grund: GRUND } });
    /* Befund 4: die Begründung steht nur einmal (im Verlauf); Korrektur und Export verweisen auf den Eintrag. */
    expect(e.korrektur.ohneZweiteFreigabe).toEqual({ anlass: "gesetzlich", verlauf: abschlussEreignis.id, am: abschlussEreignis.am, wer: abschlussEreignis.wer });
    expect(e.korrektur.ohneZweiteFreigabe.wer).toMatchObject({ personId: "l1" });
    expect(e.korrektur.freigabe ?? null).toBe(null);
    /* Der Korrekturexport trägt den Vermerk; bestätigen kann die eine Leitung (Korrekturexporte tragen ihre eigene Freigabe). */
    const ex = await post(tL1, M1, { aktion: "lohnexport", ...(await stand(tL1, M1)), ...TROTZ });
    expect(ex.status, ex.roh).toBe(200);
    const e2 = (await mandant(raum)).monatsabschluss[M1];
    expect(e2.lohnexport).toMatchObject({ revision: 2, korrekturZu: 1, ohneZweiteFreigabe: true, ausnahme: "gesetzlich" });
    expect(e2.verlauf.at(-1).ohneZweiteFreigabe).toEqual({ anlass: "gesetzlich", verlauf: abschlussEreignis.id });
    expect(JSON.stringify(e2).split(GRUND).length - 1).toBe(1);
    expect(e2.revisionen).toEqual(vorher);
  });

  it("Befund 1a: mit Ausnahmeschalter (ohne Standard) setzt eine Leitung den Austritt der anderen nicht per PUT (403)", async () => {
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    const raum = "s7-nr8-rang";
    await schreiben(raum, betrieb());
    const tL1 = await token("l1", raum);
    const g = await anfrage("bestand", { methode: "GET", token: tL1 });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "l2" ? { ...p, austritt: "2027-03-09" } : p));
    const put = await anfrage("bestand", { methode: "PUT", token: tL1, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(403);
    expect((await mandant(raum)).personen.find((p) => p.id === "l2").austritt ?? null).toBe(null);
  });

  it("Befund 1b: gezählt wird gegen die Liste beim Korrekturbeginn — ein späterer Austritt der zweiten Leitung öffnet den Weg nicht", async () => {
    await standardAb(M1);
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    const raum = "s7-nr8-liste-beginn";
    const { tL1 } = await vorbereitet(raum, "gesetzlich", { eineLeitung: false });
    expect((await mandant(raum)).monatsabschluss[M1].korrektur.freigabeBerechtigte).toEqual(["l1", "l2"]);
    const m = await mandant(raum);
    await schreiben(raum, { ...m, personen: m.personen.map((p) => (p.id === "l2" ? { ...p, austritt: "2027-03-09" } : p)) });
    const r = await post(tL1, M1, ohne());
    expect([r.status, r.code], r.roh).toEqual([409, "ZWEITE_FREIGABE_MOEGLICH"]);
    expect((await mandant(raum)).monatsabschluss[M1].abgeschlossen).toBe(false);
  });

  it("Befund 2: ändert die Korrektur eigene Lohnzeilen der einzigen Leitung, gilt der Ausnahmeweg nicht (409)", async () => {
    await standardAb(M1);
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    const raum = "s7-nr8-eigene-zeilen";
    const { tL1 } = await vorbereitet(raum, "gesetzlich", { mitL1: true, tag: "l1|2027-02-06" });
    const r = await post(tL1, M1, ohne());
    expect([r.status, r.code], r.roh).toEqual([409, "AUSNAHME_EIGENE_ZEILEN"]);
    expect((await mandant(raum)).monatsabschluss[M1].abgeschlossen).toBe(false);
  });

  it("Nachprüfung: Korrektur ohne Ausnahmeschalter begonnen (keine Liste), Schalter danach an → 409", async () => {
    await standardAb(M1);
    const raum = "s7-nr8-liste-fehlt";
    const { tL1 } = await vorbereitet(raum, "gesetzlich");
    expect((await mandant(raum)).monatsabschluss[M1].korrektur.freigabeBerechtigte).toBeUndefined();
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    const r = await post(tL1, M1, ohne());
    expect([r.status, r.code], r.roh).toEqual([409, "ZWEITE_FREIGABE_MOEGLICH"]);
    expect((await mandant(raum)).monatsabschluss[M1].abgeschlossen).toBe(false);
  });

  it("Nachprüfung: zweite Leitung erst nach dem Korrekturbeginn angelegt → 409", async () => {
    await standardAb(M1);
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    const raum = "s7-nr8-leitung-neu";
    const { tL1 } = await vorbereitet(raum, "gesetzlich");
    expect((await mandant(raum)).monatsabschluss[M1].korrektur.freigabeBerechtigte).toEqual(["l1"]);
    const m = await mandant(raum);
    await schreiben(raum, { ...m, personen: [...m.personen, { ...m.personen.find((p) => p.id === "l1"), id: "l3", nachname: "L3", personalnummer: "P9" }] });
    const r = await post(tL1, M1, ohne());
    expect([r.status, r.code], r.roh).toEqual([409, "ZWEITE_FREIGABE_MOEGLICH"]);
    expect((await mandant(raum)).monatsabschluss[M1].abgeschlossen).toBe(false);
  });

  it("anderer Anlass: abgewiesen (409), auch wenn der Rumpf „gesetzlich“ behauptet", async () => {
    await standardAb(M1);
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    for (const anlass of ["fehler", "nachtrag", "sonstiges"]) {
      const raum = `s7-nr8-ausnahme-${anlass}`;
      const { tL1 } = await vorbereitet(raum, anlass);
      const r = await post(tL1, M1, { ...ohne(), anlass: "gesetzlich" });
      expect([r.status, r.code], anlass).toEqual([409, "AUSNAHME_NUR_GESETZLICH"]);
      expect((await mandant(raum)).monatsabschluss[M1].abgeschlossen, anlass).toBe(false);
    }
  });

  it("zwei oder mehr Leitungen: abgewiesen (409 ZWEITE_FREIGABE_MOEGLICH), nichts geschlossen", async () => {
    await standardAb(M1);
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    const raum = "s7-nr8-ausnahme-zwei";
    const { tL1 } = await vorbereitet(raum, "gesetzlich", { eineLeitung: false });
    const r = await post(tL1, M1, ohne());
    expect([r.status, r.code]).toEqual([409, "ZWEITE_FREIGABE_MOEGLICH"]);
    expect((await mandant(raum)).monatsabschluss[M1].abgeschlossen).toBe(false);
  });

  it("Schalter aus: die Angabe ändert nichts — die Freigabe einer zweiten Person bleibt Pflicht", async () => {
    await standardAb(M1);
    const raum = "s7-nr8-ausnahme-aus";
    const { tL1 } = await vorbereitet(raum, "gesetzlich");
    const r = await post(tL1, M1, ohne());
    expect([r.status, r.code]).toEqual([409, "KORREKTUR_FREIGABE_ERFORDERLICH"]);
    expect((await mandant(raum)).monatsabschluss[M1].abgeschlossen).toBe(false);
  });
});
