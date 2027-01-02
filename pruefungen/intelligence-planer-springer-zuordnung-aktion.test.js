/* ==========================================================================
   PLANER — TAGESZUORDNUNG DER SPRINGERDIENSTE, SERVER-AKTION (server/lib/planer-aktion.mjs über den echten Handler daten.mjs)
   POST /api/planer-vorschlag, /api/planer-uebernahme, /api/planer-rueckgaengig

   Nur synthetische Daten, Uhr fest (vi.useFakeTimers, nur Date). Der Planer wird wie in pruefungen/intelligence-planer-uebernahme-aktion.test.js
   nur über den Prüf-Zugang freigegeben und im Prüfprozess gerechnet.
   1. Der Vorschlag nennt je Springerdienst die Einheit (`einheitId`), sonst nichts Neues — keine Namen.
   2. Übernahme durch Planung/Leitung: Dienste und Tageszuordnungen in EINEM Schreibvorgang; die Bereichsrechnung zeigt je Einheit nichts
      Fehlendes; Protokoll nur mit der Zahl; Prüfung ohne Bestätigung schreibt nichts.
   3. Rechte und Sicht unverändert: Schichtverantwortung, Betriebsrat und Beschäftigte übernehmen nie; die Springerin sieht die
      Tageszuordnung eines nicht veröffentlichten Monats nicht; die Auswahl nimmt keine Einheit an.
   4. Rücknahme entfernt Dienst und Zuordnung zusammen; eine inzwischen geänderte Zuordnung lehnt ab, nichts geschrieben.
   5. Entwurfsweg (Monat mit Version): die Dienste gehen in den Entwurf, die Tageszuordnung als `einheit` an die Entwurfszelle — `einsatzbereiche` des
      veröffentlichten Stands bleibt bis zur Veröffentlichung unberührt (Betreiberentscheidung 17.12.: veröffentlichte Pläne nie eigenmächtig geändert).
   6. Entwurfsweg: die Rücknahme entfernt Zelle und Zuordnung zusammen; die Veröffentlichung des Entwurfs schreibt die Zuordnungen mit.
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-springer-zuordnung-aktion.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { besetzungEinheit } from "../server/lib/engine/bereich.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { aufgeloesterMonat, planInhaltHash } from "../server/lib/entwurfsmodell.mjs";
import { nachAuftrag } from "./hilfen/planer-auftrag-pruefung.mjs";

vi.mock("../server/lib/engine/planer.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, get PLANER_AN() { return globalThis.__springerZuFrei === true; } };
});
vi.mock("../server/lib/planer-rechenpool.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  const h = await import("./hilfen/planer-auftrag-pruefung.mjs");
  return { ...o, rechenpoolErzeugen: (e) => h.rechenpoolImFaden(e) };
});

const T0 = "2026-11-27T10:00:00.000Z", HEUTE = "2026-11-27";
const YM = "2026-12";
const TAGE = Array.from({ length: 31 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);
const WIRT = "127.0.0.1:3000";
const st = { am: T0, vonRolle: "leitung" };
const FREI = Object.freeze({ betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } });
const satz = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

let wurzel, S, Z, nr = 0, raumNr = 0;

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date(T0), toFake: ["Date"] });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-springerzu-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  S = { laden: () => getStore({ name: "centric", consistency: "strong" }), daten: (await import("../server/funktionen/daten.mjs")).default,
    B: await import("../server/lib/bestand.mjs"), G: await import("../server/lib/gestalt.mjs"), sitzungAnlegen: (await import("../server/lib/sitzungen.mjs")).sitzungAnlegen,
    R: await import("../server/lib/planer-rueckgaengig.mjs") };
  Z = await import("../server/lib/planer-entwurfsziel.mjs");
  globalThis.__springerZuFrei = true;
}, 180000);
afterAll(async () => {
  await (await import("../server/lib/planer-auftrag.mjs")).planerAuftraegeSchliessen();
  vi.useRealTimers();
  globalThis.__springerZuFrei = false;
  if (Z) Z._pruefhaken.an = null;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});
afterEach(() => { Z._pruefhaken.an = null; vi.setSystemTime(new Date(T0)); });

/* ---------------------------------- Betrieb ---------------------------------- */
const STAB = [["l1", "leitung", "ALLE"], ["pl1", "planer", "ALLE"], ["sv1", "subplaner", "B"], ["br1", "betriebsrat", "ALLE"]];
/** Einheiten A und B mit Bedarf 2 im Frühdienst, Springerpool SP; B hat nur zwei Personen — der Pool muss einspringen. */
function bestandFuer() {
  const g = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" });
  const m = g.mandanten[0];
  m.id = "m1";
  m.status = "aktiv";
  const einheit = (id, pool) => ({ id, name: `Bereich ${id}`, farbe: "#017070", versatz: 0, pool, standortId: "st1", ...(pool ? {} : { bedarf: { F: satz(2) } }) });
  m.einheiten = [einheit("A", false), einheit("B", false), einheit("SP", true)];
  const planbar = (id, eid, springer) => ({ id, vorname: "Vorname", nachname: `Zuname-${id}`, eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: eid, ab: "2020-01-01" }],
    wochenstunden: 40, status: "aktiv", springer, qualifikationen: [] });
  m.personen = [...[0, 1, 2, 3, 4, 5].map((i) => planbar(`a${i}`, "A", false)), ...[0, 1].map((i) => planbar(`b${i}`, "B", false)), ...[0, 1].map((i) => planbar(`s${i}`, "SP", true)),
    ...STAB.map(([pid, rolle, bereich]) => ({ id: pid, vorname: "Stab", nachname: `Stabname-${pid}`, rolle, status: "aktiv", wochenstunden: 40, bereich, qualifikationen: [] }))];
  m.dienstarten.forEach((d, k) => { d.mindest = satz(k === 0 ? 4 : 0); });
  m.pakete = ["pflege"];
  m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(FREI) };
  g.version = 9;
  return g;
}
const SITZ = { LT: ["l1", "leitung"], PL: ["pl1", "planer"], SV: ["sv1", "subplaner"], BR: ["br1", "betriebsrat"], MA: ["s0", "mitarbeiter"] };
async function raum(aendern) {
  const name = `springerzu-${++raumNr}`;
  const g = bestandFuer();
  if (aendern) aendern(g.mandanten[0]);
  await S.B.bestandSchreiben(S.laden(), name, S.G.personenAngleichen(g), { durch: "Pruefung" });
  const r = { name, t: {} };
  for (const [k, [person, rolle]] of Object.entries(SITZ))
    r.t[k] = (await S.sitzungAnlegen({ bestand: name, name: `Sitzung ${person}`, rolle, person, betrieb: 0, mandantId: "m1", einheit: rolle === "subplaner" ? "B" : null }, 30 * 24 * 3600 * 1000)).token;
  return r;
}
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.82.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await S.daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf === undefined ? {} : rumpf) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const post = (pfad, rumpf, token) => anfrage(pfad, { methode: "POST", token, rumpf });
const vorschlag = async (r, token = r.t.PL) => nachAuftrag(anfrage, await post("/api/planer-vorschlag", { ym: YM }, token), token);
const uebernehmen = (id, auswahl, token, bestaetigt = true) => post("/api/planer-uebernahme", { vorschlag: id, auswahl, bestaetigt }, token);
const lesen = async (name) => S.B.bestandLesenStreng(S.laden(), name);
const gespeichert = async (name) => (await lesen(name)).bestand.mandanten[0];
const abdruck = async (name) => { const l = await lesen(name); return JSON.stringify({ stand: l.stand, bestand: l.bestand }); };
/** Fehlende und überzählige Besetzungen je Einheit im Frühdienst über den Monat (Bereichsrechnung der Anzeige). */
const lage = (m) => mitTagesdatum(HEUTE, () => {
  const aus = { A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } };
  for (const d of TAGE) for (const eid of ["A", "B"]) { const x = besetzungEinheit(m, eid, d).F; aus[eid].fehlt += Math.max(0, -x.diff); aus[eid].ueber += Math.max(0, x.diff); }
  return aus;
});
const springer = (v) => v.eintraege.filter((e) => e.personId.startsWith("s"));
const erwartet = (v) => Object.fromEntries(springer(v).map((e) => [`${e.personId}|${e.datum}`, e.einheitId]));

describe("Tageszuordnung der Springerdienste über die Server-Aktion", { timeout: 300000 }, () => {
  it("1. der Vorschlag nennt je Springerdienst die Einheit; andere Einträge und die Antwort bleiben wie bisher, ohne Namen", async () => {
    const r = await raum();
    const v = await vorschlag(r);
    expect(v.status, JSON.stringify(v).slice(0, 400)).toBe(201);
    expect(springer(v).length).toBeGreaterThan(0);
    for (const e of v.eintraege)
      expect(Object.keys(e).sort(), e.personId).toEqual(e.personId.startsWith("s") ? ["art", "datum", "dienstId", "einheitId", "index", "personId"] : ["art", "datum", "dienstId", "index", "personId"]);
    expect(springer(v).every((e) => e.einheitId === "B")).toBe(true);
    expect(JSON.stringify(v)).not.toMatch(/Zuname|Stabname|Vorname/);
    /* Erzeugen schreibt nichts. */
    expect(hat(await gespeichert(r.name), "einsatzbereiche")).toBe(false);
  });

  it("2. Übernahme: Dienste und Tageszuordnungen in einem Schreibvorgang; je Einheit fehlt danach nichts; Protokoll nur mit der Zahl", async () => {
    const r = await raum();
    const v = await vorschlag(r);
    const alle = v.eintraege.map((e) => e.index);
    const vorher = await abdruck(r.name);
    const p = await uebernehmen(v.vorschlag, alle, r.t.PL, false);
    expect([p.status, p.geprueft, p.geschrieben]).toEqual([200, true, false]);
    expect(await abdruck(r.name)).toBe(vorher);
    const u = await uebernehmen(v.vorschlag, alle, r.t.PL);
    expect(u.status, JSON.stringify(u).slice(0, 400)).toBe(200);
    expect(u.anzahl).toBe(alle.length);
    expect(JSON.stringify(u)).not.toMatch(/einheit|Zuname/);
    const m = await gespeichert(r.name);
    expect(m.einsatzbereiche).toEqual(erwartet(v));
    for (const e of v.eintraege) expect(m.abweichungen[`${e.personId}|${e.datum}`]).toBe(e.dienstId);
    expect(lage(m)).toEqual({ A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } });
    /* Gegenprobe: ohne die Tageszuordnungen wiese die Bereichsrechnung genau die Springerdienste als fehlend aus. */
    expect(lage({ ...m, einsatzbereiche: {} }).B.fehlt).toBe(springer(v).length);
    const eintrag = m.einstellungen.modulprotokoll.find((x) => x.art === "planer-uebernommen");
    expect(eintrag).toMatchObject({ modul: "planer", anzahl: alle.length, tageszuordnungen: springer(v).length });
    expect(JSON.stringify(eintrag)).not.toMatch(/\||Zuname/);
    const rs = S.R.rueckgaengigListe(m);
    expect(rs.length).toBe(1);
    expect(rs[0].eintraege.filter((e) => hat(e, "einheit")).length).toBe(springer(v).length);
  });

  it("3. Rechte und Sicht: Schichtverantwortung, Betriebsrat und Beschäftigte übernehmen nie; die Springerin sieht die Zuordnung des unveröffentlichten Monats nicht; die Auswahl nimmt keine Einheit an", async () => {
    const r = await raum();
    const v = await vorschlag(r);
    const alle = v.eintraege.map((e) => e.index);
    const vorher = await abdruck(r.name);
    for (const k of ["SV", "BR", "MA"]) {
      const x = await uebernehmen(v.vorschlag, alle, r.t[k]);
      expect([x.status, x.code], k).toEqual([403, "keine-berechtigung"]);
      expect((await post("/api/planer-vorschlag", { ym: YM }, r.t[k])).status, k).toBe(403);
    }
    /* Eingeschleust: Einheit in der Auswahl oder im Rumpf — 400, nichts geschrieben. */
    const sp = springer(v)[0];
    for (const rumpf of [{ vorschlag: v.vorschlag, auswahl: [{ index: sp.index, einheitId: "A" }], bestaetigt: true },
      { vorschlag: v.vorschlag, auswahl: alle, bestaetigt: true, einsatzbereiche: { [`${sp.personId}|${sp.datum}`]: "A" } },
      { vorschlag: v.vorschlag, auswahl: alle, bestaetigt: true, einheitId: "A" }]) {
      const x = await post("/api/planer-uebernahme", rumpf, r.t.PL);
      expect(x.status, JSON.stringify(rumpf).slice(0, 120)).toBe(400);
    }
    expect(await abdruck(r.name)).toBe(vorher);
    expect((await uebernehmen(v.vorschlag, alle, r.t.LT)).status).toBe(404);   // der Vorschlag gehört der Planung, nicht der Leitung
    expect((await uebernehmen(v.vorschlag, alle, r.t.PL)).status).toBe(200);
    const m = await gespeichert(r.name);
    expect(Object.keys(m.einsatzbereiche).some((k) => k.startsWith("s0|"))).toBe(true);
    /* Die Springerin selbst: der Monat ist nicht veröffentlicht — weder der Dienst noch die Tageszuordnung gehen hinaus. */
    const ma = await anfrage("/api/bestand", { token: r.t.MA });
    expect(ma.status).toBe(200);
    const mm = ma.bestand.mandanten[0];
    expect(Object.keys(mm.einsatzbereiche || {}).filter((k) => k.slice(-10, -3) === YM)).toEqual([]);
    expect(Object.keys(mm.abweichungen || {}).filter((k) => k.slice(-10, -3) === YM)).toEqual([]);
    expect(JSON.stringify(ma)).not.toContain("planerRueckgaengig");
  });

  it("4. Rücknahme entfernt Dienst und Zuordnung zusammen; eine inzwischen geänderte Zuordnung lehnt ab, nichts geschrieben", async () => {
    const r = await raum();
    const v0 = await gespeichert(r.name);
    const v = await vorschlag(r);
    const u = await uebernehmen(v.vorschlag, v.eintraege.map((e) => e.index), r.t.PL);
    expect(u.status).toBe(200);
    /* Die Schichtverantwortung (oder Planung) ordnet einen der Springer inzwischen anders zu. */
    const k = Object.keys(erwartet(v))[0];
    const l = await lesen(r.name);
    const geaendert = { ...l.bestand, mandanten: l.bestand.mandanten.map((x) => ({ ...x, einsatzbereiche: { ...x.einsatzbereiche, [k]: "A" } })) };
    expect((await S.B.bestandSchreiben(S.laden(), r.name, geaendert, { erwarteterStand: l.stand, durch: "Pruefung" })).ok).toBe(true);
    const vorher = await abdruck(r.name);
    const x = await post("/api/planer-rueckgaengig", { uebernahme: u.uebernahme, bestaetigt: true }, r.t.LT);
    expect([x.status, x.code]).toEqual([422, "eintrag-abgelehnt"]);
    expect(x.abgelehnt.map((a) => a.grund)).toEqual(["seit-uebernahme-geaendert"]);
    expect(await abdruck(r.name)).toBe(vorher);
    /* Zuordnung wieder wie übernommen: die Rücknahme (hier durch die Leitung) stellt den Stand vor der Übernahme her. */
    const l2 = await lesen(r.name);
    const zurueck = { ...l2.bestand, mandanten: l2.bestand.mandanten.map((y) => ({ ...y, einsatzbereiche: { ...y.einsatzbereiche, [k]: "B" } })) };
    expect((await S.B.bestandSchreiben(S.laden(), r.name, zurueck, { erwarteterStand: l2.stand, durch: "Pruefung" })).ok).toBe(true);
    const z = await post("/api/planer-rueckgaengig", { uebernahme: u.uebernahme, bestaetigt: true }, r.t.LT);
    expect(z.status, JSON.stringify(z).slice(0, 300)).toBe(200);
    const m = await gespeichert(r.name);
    expect(m.einsatzbereiche).toEqual({});
    expect(m.abweichungen).toEqual(v0.abweichungen);
    expect(S.R.rueckgaengigListe(m)).toEqual([]);
    expect(m.einstellungen.modulprotokoll.find((y) => y.art === "planer-rueckgaengig")).toMatchObject({ tageszuordnungen: springer(v).length });
  });

  /** Betrieb im Monat mit Version (Entwurfsmodell aktiv, kein Entwurf). */
  const imEntwurfsmonat = (m) => {
    m.einstellungen = { ...m.einstellungen, entwurfsmodell: { aktiv: true, am: "2026-11-01T08:00:00Z", von: "l1" } };
    const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
    m.veroeffentlichung = { [YM]: { version: 1, inhalt, am: "2026-11-20T08:00:00Z", von: "pl1", rolle: "planer", art: "veroeffentlichung",
      verlauf: [{ version: 1, art: "veroeffentlichung", am: "2026-11-20T08:00:00Z", von: "pl1", inhalt, geaendert: 0 }] } };
    m.freigaben = { [YM]: { stand: 1, zeit: "2026-11-20T08:00:00.000Z", durch: null } };
    m.entwurfAbweichungen = {};
    m.entwuerfe = {};
  };

  /* Erwartung geändert gegenüber dem Stand vor dem Entwurfs-Paket („Tageszuordnung wird nicht geschrieben“): Die Zuordnung steht jetzt als Vorschlag
     im Entwurf (`einheit` an der Zelle); veröffentlicht ist weiter nichts. */
  it("5. Entwurfsweg (Monat mit Version): die Dienste gehen in den Entwurf, die Zuordnung als `einheit` an die Zelle; veröffentlicht bleibt unberührt", async () => {
    Z._pruefhaken.an = true;
    const r = await raum(imEntwurfsmonat);
    const v = await vorschlag(r);
    expect(v.status, JSON.stringify(v).slice(0, 400)).toBe(201);
    expect(springer(v).length).toBeGreaterThan(0);
    const u = await uebernehmen(v.vorschlag, v.eintraege.map((e) => e.index), r.t.PL);
    expect(u.status, JSON.stringify(u).slice(0, 400)).toBe(200);
    const m = await gespeichert(r.name);
    /* Veröffentlichter Stand: keine Abweichung, keine Tageszuordnung. */
    expect(hat(m, "einsatzbereiche")).toBe(false);
    expect(Object.keys(m.abweichungen || {}).filter((k) => k.slice(-10, -3) === YM)).toEqual([]);
    /* Entwurf: je Eintrag eine Zelle; die Zellen der Springerdienste tragen die Einheit, die der Vorschlag nannte, die übrigen keine. */
    expect(Object.keys(m.entwurfAbweichungen).length).toBe(v.eintraege.length);
    const einheiten = Object.fromEntries(Object.entries(m.entwurfAbweichungen).filter(([, z]) => hat(z, "einheit")).map(([k, z]) => [k, z.einheit]));
    expect(einheiten).toEqual(erwartet(v));
    expect(Object.keys(einheiten).length).toBe(springer(v).length);
    const rs = S.R.rueckgaengigListe(m);
    expect(rs[0].ziel).toBe("entwurf");
    expect(Object.fromEntries(rs[0].eintraege.filter((e) => hat(e, "einheit")).map((e) => [e.schluessel, e.einheit]))).toEqual(erwartet(v));
    expect(m.einstellungen.modulprotokoll.find((x) => x.art === "planer-uebernommen")).toMatchObject({ tageszuordnungen: springer(v).length });
    expect(JSON.stringify(m.einstellungen.modulprotokoll)).not.toMatch(/"s\d\|/);
  });

  it("6. Entwurfsweg: die Rücknahme entfernt Zelle und Zuordnung zusammen; die Veröffentlichung des Entwurfs schreibt die Zuordnungen mit", async () => {
    Z._pruefhaken.an = true;
    const r = await raum(imEntwurfsmonat);
    const v = await vorschlag(r);
    const u = await uebernehmen(v.vorschlag, v.eintraege.map((e) => e.index), r.t.PL);
    expect(u.status, JSON.stringify(u).slice(0, 300)).toBe(200);
    /* Rücknahme: Entwurf wieder leer, nichts wurde veröffentlicht. */
    const x = await post("/api/planer-rueckgaengig", { uebernahme: u.uebernahme, bestaetigt: true }, r.t.PL);
    expect(x.status, JSON.stringify(x).slice(0, 300)).toBe(200);
    const leer = await gespeichert(r.name);
    expect(leer.entwurfAbweichungen).toEqual({});
    expect(hat(leer, "einsatzbereiche")).toBe(false);
    /* Noch einmal übernehmen und den Entwurf veröffentlichen (Planung, Prüfmodus und Bestätigung). */
    const v2 = await vorschlag(r);
    const u2 = await uebernehmen(v2.vorschlag, v2.eintraege.map((e) => e.index), r.t.PL);
    expect(u2.status, JSON.stringify(u2).slice(0, 300)).toBe(200);
    const m = await gespeichert(r.name);
    const rumpf = { ym: YM, basisVersion: 1, entwurf: m.entwuerfe[YM].entwurf };
    const pruef = await post("/api/plan-veroeffentlichen", rumpf, r.t.PL);
    expect(pruef.status, JSON.stringify(pruef).slice(0, 300)).toBe(200);
    expect(hat(await gespeichert(r.name), "einsatzbereiche")).toBe(false);
    const ver = await post("/api/plan-veroeffentlichen", { ...rumpf, bestaetigt: true }, r.t.PL);
    expect(ver.status, JSON.stringify(ver).slice(0, 400)).toBe(200);
    const nach = await gespeichert(r.name);
    expect(nach.einsatzbereiche).toEqual(erwartet(v2));
    expect(nach.entwurfAbweichungen).toEqual({});
    /* Mit den veröffentlichten Zuordnungen fehlt in der Bereichsrechnung nichts. */
    expect(lage(nach).A.ueber + lage(nach).B.ueber).toBe(0);
    expect(lage(nach).B.fehlt).toBe(0);
  });
});
