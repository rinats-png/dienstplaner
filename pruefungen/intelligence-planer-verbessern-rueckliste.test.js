/* ==========================================================================
   WP-I9 PR-C — VERBESSERN, LISTE DER RÜCKNAHMEN: POST /api/planer-verbessern-rueckgaengig-liste (server/lib/planer-verbessern-aktion.mjs)

   Nur lesen, nur Leitung und Planung. Geprüft über den echten Handler (daten.mjs), nur synthetische Daten, Uhr fest (nur Date). Der Planer ist im Code AN;
   der Prüf-Zugang (vi.mock von engine/planer.mjs, globalThis.__rlFrei) schaltet ihn für die Übernahmen ein und für „Planer aus“ wieder ab. Gerechnet wird
   im Prüfprozess (Ersatz des Rechenpools, pruefungen/hilfen/planer-auftrag-pruefung.mjs).
   1. Rollen: Leitung, Planung ja; alle anderen 403; ohne Sitzung 401; Rumpf-Positivliste.
   2. Inhalt: nur Kennung, Monat, Zahl, Zeitraum, Frist, Sperre — keine Namen, kein Person|Tag, keine Vorwerte, kein Zeitpunkt; neueste zuerst; nichts geschrieben.
   3. Trennung: nur Verbessern-Datensätze (die der Planvorschlag-Übernahme stehen in ihrer eigenen Liste und umgekehrt); nur der eigene Betrieb/Raum.
   4. Sichtbarkeitssperre (T0): freigegebener Monat und Betrieb ohne Planfreigabe tragen `gesperrt`; ohne Sperre null.
   5. Frist, Monatsabschluss, unbrauchbare Datensätze; unabhängig von der Planer-Freigabe.
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-verbessern-rueckliste.test.js --maxWorkers=1 --testTimeout=180000
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { nachAuftrag } from "./hilfen/planer-auftrag-pruefung.mjs";

vi.mock("../server/lib/engine/planer.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, get PLANER_AN() { return globalThis.__rlFrei === true; } };
});
vi.mock("../server/lib/planer-rechenpool.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  const h = await import("./hilfen/planer-auftrag-pruefung.mjs");
  return { ...o, rechenpoolErzeugen: (e) => h.rechenpoolImFaden(e) };
});

const T0 = "2026-11-27T10:00:00.000Z";
const YM = "2026-12";
const WIRT = "127.0.0.1:3000";
const st = { am: T0, vonRolle: "leitung" };
const FREI = Object.freeze({ betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } });
const kopie = (x) => JSON.parse(JSON.stringify(x));
const frei = (an) => { globalThis.__rlFrei = an; };
const NAMEN = /Zuname|Stabname|Vorname|Stab z/;
const LISTE = "/api/planer-verbessern-rueckgaengig-liste";

let wurzel, S, nr = 0, raumNr = 0;

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date(T0), toFake: ["Date"] });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wpi9c-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  S = { laden: () => getStore({ name: "centric", consistency: "strong" }), daten: (await import("../server/funktionen/daten.mjs")).default,
    B: await import("../server/lib/bestand.mjs"), G: await import("../server/lib/gestalt.mjs"), sitzungAnlegen: (await import("../server/lib/sitzungen.mjs")).sitzungAnlegen,
    V: await import("../server/lib/planer-verbessern-aktion.mjs"), R: await import("../server/lib/planer-rueckgaengig.mjs") };
}, 180000);
afterAll(async () => {
  await (await import("../server/lib/planer-auftrag.mjs")).planerAuftraegeSchliessen();
  vi.useRealTimers();
  frei(false);
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});
afterEach(() => { vi.setSystemTime(new Date(T0)); frei(false); });

/* ---------------------------------- Betrieb (wie intelligence-planer-verbessern-aktion.test.js) ---------------------------------- */
const STAB = [["zl1", "leitung"], ["zl2", "leitung"], ["zpl1", "planer"], ["zs1", "subplaner"], ["za1", "mitarbeiter"], ["zb1", "betriebsrat"], ["zk1", "kunde"]];
const P = (i) => `tp-${1000 + i}`;
function bestandFuer(id = "m1") {
  const g = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" });
  const m = g.mandanten[0];
  m.id = id;
  m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  m.personen = [
    ...[0, 1, 2, 3, 4].map((i) => ({ id: P(i), vorname: "Vorname", nachname: `Zuname${i}`, eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }],
      wochenstunden: 40, status: "aktiv", qualifikationen: [] })),
    ...STAB.map(([pid, rolle]) => ({ id: pid, vorname: "Stab", nachname: `Stabname-${pid}`, rolle, status: "aktiv", wochenstunden: 40, bereich: rolle === "subplaner" ? e1 : "ALLE", qualifikationen: [] })),
  ];
  m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(FREI), maxFolge: 1 };
  m.abweichungen = {
    [`${P(0)}|2026-12-09`]: "S", [`${P(0)}|2026-12-10`]: "F", [`${P(1)}|2026-12-10`]: "S", [`${P(1)}|2026-12-11`]: "F",
    ...Object.fromEntries([P(2), P(3), P(4), ...STAB.map(([pid]) => pid)].map((pid) => [`${pid}|2026-12-11`, "-"])),
    [`${P(4)}|2026-12-20`]: "-",
  };
  m.angeheftet = { [`${P(4)}|2026-12-20`]: { am: T0, vonRolle: "leitung" } };
  g.version = 9;
  return g;
}
const SITZ = { LT: ["zl1", "leitung"], PL: ["zpl1", "planer"], SV: ["zs1", "subplaner"], MA: ["za1", "mitarbeiter"], BR: ["zb1", "betriebsrat"],
  KD: ["zk1", "kunde"], DLT: ["zl1", "leitung", true], DPL: ["zpl1", "planer", true], LTO: [null, "leitung"] };
async function raum(o = {}) {
  const name = `wpi9c-${++raumNr}`;
  const g = o.bestand || bestandFuer(o.id || "m1");
  await S.B.bestandSchreiben(S.laden(), name, S.G.personenAngleichen(g), { durch: "Pruefung" });
  return frisch({ name, t: {}, mid: g.mandanten[0].id, einheit: g.mandanten[0].einheiten[0].id });
}
/** Neue Sitzungen zur jetzigen (Prüf-)Uhr: nach einem Zeitsprung sind die alten abgelaufen. */
async function frisch(r) {
  for (const [k, [person, rolle, demo]] of Object.entries(SITZ))
    r.t[k] = (await S.sitzungAnlegen({ bestand: r.name, name: `Stab ${person}`, rolle, person, betrieb: 0, mandantId: r.mid, einheit: rolle === "subplaner" ? r.einheit : null,
      ...(demo ? { demo: true } : {}) }, 30 * 24 * 3600 * 1000)).token;
  return r;
}
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.83.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await S.daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf === undefined ? {} : rumpf) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const post = (pfad, rumpf, token) => anfrage(pfad, { methode: "POST", token, rumpf });
const rueckListe = (r, token = r.t.LT, ym = YM) => post(LISTE, { ym }, token);
const lesen = async (name) => S.B.bestandLesenStreng(S.laden(), name);
const abdruck = async (name) => { const l = await lesen(name); return JSON.stringify({ stand: l.stand, bestand: l.bestand }); };
const aendern = async (name, f) => { const b = kopie((await lesen(name)).bestand); f(b.mandanten[0], b); await S.B.bestandSchreiben(S.laden(), name, b, { durch: "Pruefung" }); };
/** Planer frei, Liste erzeugt (zwei Ersetzungen), Auswahl übernommen; danach Planer wieder aus. */
async function uebernommen(r, auswahl = [0, 1], token = r.t.LT) {
  frei(true);
  const v = await nachAuftrag(anfrage, await post("/api/planer-verbessern", { ym: YM }, token), token);
  expect(v.status, JSON.stringify(v).slice(0, 400)).toBe(201);
  const u = await post("/api/planer-verbessern-uebernahme", { vorschlag: v.vorschlag, auswahl, bestaetigt: true, nichtBewertetBestaetigt: true }, token);
  expect(u.status, JSON.stringify(u).slice(0, 400)).toBe(200);
  frei(false);
  return { v, u };
}

describe("1. Rollen und Rumpf", { timeout: 300000 }, () => {
  it("Leitung und Planung ja (auch ohne Freigabe des Planers); Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle, Demo 403; ohne Sitzung 401", async () => {
    const r = await raum();
    frei(false);
    for (const k of ["LT", "PL"]) expect(await rueckListe(r, r.t[k]), k).toMatchObject({ status: 200, ok: true, ym: YM, eintraege: [] });
    for (const k of ["SV", "MA", "BR", "KD", "DLT", "DPL"]) { const x = await rueckListe(r, r.t[k]); expect([x.status, x.code], k).toEqual([403, "keine-berechtigung"]); }
    expect((await post(LISTE, { ym: YM })).status).toBe(401);
  });
  it("Leitung ohne Personenkennung darf die Liste lesen (nur lesen; die Rücknahme selbst verlangt die Kennung)", async () => {
    const r = await raum();
    expect((await rueckListe(r, r.t.LTO)).status).toBe(200);
  });
  it("Rumpf-Positivliste: unbekannte Felder, falscher Monat, kein Objekt 400; nichts geschrieben; GET nicht angenommen", async () => {
    const r = await raum();
    const vorher = await abdruck(r.name);
    for (const rumpf of [{ ym: YM, freigabe: true }, { ym: YM, rolle: "leitung" }, { ym: YM, uebernahme: `pu-${"a".repeat(32)}` }, {}, []]) {
      const x = await post(LISTE, rumpf, r.t.LT);
      expect(x.status, JSON.stringify(rumpf)).toBe(400);
      expect(["anfrage-ungueltig", "monat-ungueltig"], JSON.stringify(rumpf)).toContain(x.code);
    }
    for (const ym of [202612, "2026-13", "2026-1", "2026-12-01", null]) expect((await post(LISTE, { ym }, r.t.LT)).code, String(ym)).toBe("monat-ungueltig");
    expect((await anfrage(LISTE, { token: r.t.LT })).status).not.toBe(200);
    expect(await abdruck(r.name)).toBe(vorher);
  });
});

describe("2. Inhalt: nur Kennung, Monat, Zahl, Zeitraum, Frist, Sperre", { timeout: 300000 }, () => {
  it("nach einer Übernahme von zwei Änderungen genau ein Eintrag; keine Namen, kein Person|Tag, keine Vorwerte; nichts geschrieben", async () => {
    const r = await raum();
    const { u } = await uebernommen(r);
    const vorher = await abdruck(r.name);
    const x = await rueckListe(r);
    expect(x, JSON.stringify(x)).toMatchObject({ status: 200, ok: true, ym: YM });
    expect(x.eintraege).toEqual([{ uebernahme: u.uebernahme, ym: YM, anzahl: 2, von: "2026-12-10", bis: "2026-12-11", rueckgaengigBis: u.rueckgaengigBis, gesperrt: null, ziel: "plan" }]);
    expect(u.uebernahme).toMatch(/^pu-[0-9a-f]{32}$/);
    const roh = JSON.stringify(x);
    expect(NAMEN.test(roh)).toBe(false);
    expect(/\|\d{4}-\d{2}-\d{2}/.test(roh)).toBe(false);
    expect(/tp-1\d{3}|vorher|nachher|"am"/.test(roh)).toBe(false);
    expect(await abdruck(r.name)).toBe(vorher);
  });
  it("zwei Übernahmen zu je einer Änderung: neueste zuerst; anderer Monat: leer", async () => {
    const r = await raum();
    const a = await uebernommen(r, [0]);
    vi.setSystemTime(new Date("2026-11-27T11:00:00.000Z"));
    await frisch(r);
    const b = await uebernommen(r, [0]);   // die zweite Liste enthält nur noch die verbleibende Ersetzung
    const x = await rueckListe(r);
    expect(x.eintraege.map((e) => [e.uebernahme, e.anzahl])).toEqual([[b.u.uebernahme, 1], [a.u.uebernahme, 1]]);
    expect((await rueckListe(r, r.t.LT, "2027-01")).eintraege).toEqual([]);
  });
  it("nach der Rücknahme steht der Datensatz nicht mehr in der Liste (einmalig)", async () => {
    const r = await raum();
    const { u } = await uebernommen(r);
    const z = await post("/api/planer-verbessern-rueckgaengig", { uebernahme: u.uebernahme, bestaetigt: true }, r.t.LT);
    expect(z.status, JSON.stringify(z).slice(0, 300)).toBe(200);
    expect((await rueckListe(r)).eintraege).toEqual([]);
  });
});

describe("3. Trennung der Listen und der Betriebe", { timeout: 300000 }, () => {
  it("Verbessern-Datensätze stehen nicht in der Liste des Planvorschlags; Datensätze des Planvorschlags nicht in dieser", async () => {
    const r = await raum();
    const { u } = await uebernommen(r);
    const alt = await post("/api/planer-rueckgaengig-liste", { ym: YM }, r.t.LT);
    expect(alt, JSON.stringify(alt)).toMatchObject({ status: 200, eintraege: [] });
    /* Ein Datensatz der Planvorschlag-Übernahme (gleiche Form, andere Art) erscheint hier nicht. */
    await aendern(r.name, (m) => {
      const satz = m[S.R.RUECKGAENGIG_FELD][0];
      m[S.R.RUECKGAENGIG_FELD].push({ ...satz, id: `pu-${"b".repeat(32)}`, art: "planer-uebernahme" });
    });
    expect((await rueckListe(r)).eintraege.map((e) => e.uebernahme)).toEqual([u.uebernahme]);
  });
  it("anderer Raum (fremder Betrieb): eigene Liste leer, die Kennung des anderen taucht nie auf", async () => {
    const r1 = await raum();
    const r2 = await raum();
    const { u } = await uebernommen(r1);
    expect((await rueckListe(r2)).eintraege).toEqual([]);
    expect(JSON.stringify(await rueckListe(r2))).not.toContain(u.uebernahme);
    expect((await rueckListe(r1)).eintraege).toHaveLength(1);
  });
  it("zweiter Betrieb im selben Raum: die Sitzung sieht nur den eigenen Betrieb", async () => {
    const r = await raum();
    const { u } = await uebernommen(r);
    await aendern(r.name, (m, b) => {
      const zweit = kopie(m);
      zweit.id = "m2";
      zweit.name = "Zweit";
      delete zweit[S.R.RUECKGAENGIG_FELD];
      b.mandanten.push(zweit);
    });
    const t2 = (await S.sitzungAnlegen({ bestand: r.name, name: "Stab zl1", rolle: "leitung", person: "zl1", betrieb: 1, mandantId: "m2" }, 30 * 24 * 3600 * 1000)).token;
    const x2 = await post(LISTE, { ym: YM }, t2);
    expect(x2, JSON.stringify(x2)).toMatchObject({ status: 200, eintraege: [] });
    expect((await rueckListe(r)).eintraege.map((e) => e.uebernahme)).toEqual([u.uebernahme]);
  });
});

describe("4. Sichtbarkeitssperre (T0)", { timeout: 300000 }, () => {
  it("Monat veröffentlicht: der Eintrag trägt `gesperrt: monat-veroeffentlicht`; die Rücknahme selbst wird abgelehnt; nichts geschrieben", async () => {
    const r = await raum();
    const { u } = await uebernommen(r);
    await aendern(r.name, (m) => { m.freigaben = { [YM]: { am: T0, von: "zl1" } }; });
    const vorher = await abdruck(r.name);
    const x = await rueckListe(r);
    expect(x.eintraege, JSON.stringify(x)).toEqual([expect.objectContaining({ uebernahme: u.uebernahme, gesperrt: "monat-veroeffentlicht" })]);
    const z = await post("/api/planer-verbessern-rueckgaengig", { uebernahme: u.uebernahme, bestaetigt: true }, r.t.LT);
    expect([z.status, z.code]).toEqual([409, "monat-veroeffentlicht"]);
    expect(await abdruck(r.name)).toBe(vorher);
  });
  it("Betrieb ohne Planfreigabe: `gesperrt: plan-sichtbar`; ein anderer Monat freigegeben und dieser Entwurf: null", async () => {
    const r = await raum();
    const { u } = await uebernommen(r);
    await aendern(r.name, (m) => { m.einstellungen.planFreigabePflicht = false; delete m.freigaben; });
    expect((await rueckListe(r)).eintraege[0]).toMatchObject({ uebernahme: u.uebernahme, gesperrt: "plan-sichtbar" });
    await aendern(r.name, (m) => { m.freigaben = { "2026-11": { am: T0, von: "zl1" } }; });
    expect((await rueckListe(r)).eintraege[0]).toMatchObject({ uebernahme: u.uebernahme, gesperrt: null });
  });
  it("unlesbare Freigabedaten: fail closed (gesperrt: betrieb-ungueltig), nie null", async () => {
    const r = await raum();
    await uebernommen(r);
    await aendern(r.name, (m) => { m.freigaben = "kaputt"; });
    expect((await rueckListe(r)).eintraege[0].gesperrt).toBe("betrieb-ungueltig");
  });
});

describe("5. Frist, unbrauchbare Datensätze, Planer aus", { timeout: 300000 }, () => {
  it("nach der Frist (Monatsende + 7 Tage) nicht mehr angeboten; ohne Freigabe des Planers weiter da", async () => {
    const r = await raum();
    const { u } = await uebernommen(r);
    frei(false);
    expect((await rueckListe(r)).eintraege.map((e) => e.uebernahme)).toEqual([u.uebernahme]);
    vi.setSystemTime(new Date("2027-01-07T10:00:00.000Z"));
    await frisch(r);
    expect((await rueckListe(r)).eintraege).toHaveLength(1);
    vi.setSystemTime(new Date("2027-01-08T10:00:00.000Z"));
    await frisch(r);
    expect((await rueckListe(r)).eintraege).toEqual([]);
  });
  it("unbrauchbare Datensätze (ungerade Zahl Schlüssel, ohne Einträge, Schlüssel ohne Tag) werden nicht angeboten, die Liste bleibt 200", async () => {
    const r = await raum();
    const { u } = await uebernommen(r);
    await aendern(r.name, (m) => {
      const satz = m[S.R.RUECKGAENGIG_FELD][0];
      m[S.R.RUECKGAENGIG_FELD].push({ ...satz, id: `pu-${"c".repeat(32)}`, eintraege: satz.eintraege.slice(0, 1) },
        { ...satz, id: `pu-${"d".repeat(32)}`, eintraege: [] },
        { ...satz, id: `pu-${"e".repeat(32)}`, eintraege: satz.eintraege.map((e) => ({ ...e, schluessel: "kaputt" })) });
    });
    const x = await rueckListe(r);
    expect([x.status, x.eintraege.map((e) => e.uebernahme)]).toEqual([200, [u.uebernahme]]);
  });
});
