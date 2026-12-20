/* ==========================================================================
   P18-4 — VERÖFFENTLICHEN, SCHREIBEN (WP-23 Option C, T2 Teil 2)

   docs/acc45/P18-SCHNITT.md, Paket P18-4; Vorlage 2.4 Schritte 4–6, 2.5.
   POST /api/plan-veroeffentlichen { ym, basisVersion, entwurf, bestaetigt: true }:
   unter der Raumsperre frisch lesen, dieselbe Prüfung wie P18-3 (Basisversion, Entwurf-Hash,
   aktive Person, Konflikte), dann
   - Abbild-Blob veroeffentlicht:<raum>:<mandantId>:<JJJJ-MM>:<sha256-hex> VOR dem Bestand,
   - EIN bestandSchreiben mit erwartetem Stand: künftige Entwurfszellen nach `abweichungen`,
     Entwurf des Monats leer (auch verfallene Zellen), Version + Verlauf, freigaben[ym]
     gespiegelt (durch: null).
   Wiederholung nach Erfolg: 409 bereits-veroeffentlicht mit der neuen Version.
   Auflagen W6b: I-5 (kein Intelligence-Weg ruft die Route), I-6 (frische Sitzung, Raumsperre,
   Vergleichen-und-Setzen), I-7 (nur aktive Person).
   Mitteilungen: P18-5 (entwuerfe-p18-5-mitteilungen.test.js). Dunkel wie P18-3 (Route nur mit der Konstante).
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell } from "../server/lib/entwurfsmodell.mjs";
import { veroeffentlichenAktion, abbildSchluessel } from "../server/lib/plan-veroeffentlichen.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const zelle = (wert, basis) => ({ wert, basis, herkunft: "mensch", am: "2099-05-01T08:00:00Z", von: "p1" });
/* Folge F F S frei ab 2099-05-01 (12. frei, 13. F). Entwurf: a1 am 12. S, b1 am 13. frei, a1 am 05. (verfallen) S. */
/* Spät 10–18 Uhr: 12 h Ruhe bis Früh 6 Uhr — fachlich sauber. spaet: ["14:00","22:00"] gibt die Ruhezeitsperre (Review W6b H-1). */
function betrieb({ id = "m1", zellen, extra = {}, p1 = {}, spaet = ["10:00", "18:00"] } = {}) {
  const m = { id, name: `Haus ${id}`, einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: spaet[0], ende: spaet[1] }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1"), person("p1", "planer", p1), person("l1", "leitung")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: "PL" } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
    entwurfAbweichungen: zellen || { "a1|2099-05-12": zelle("S", "-"), "b1|2099-05-13": zelle("-", "F"), "a1|2099-05-05": zelle("S", "F"),
      "a1|2099-06-03": zelle("S", "F") },
    ...extra };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: 3, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  m.entwuerfe = { [YM]: { status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(m, YM), geaendertAm: "2099-05-01T09:00:00Z", zurPruefung: null } };
  return m;
}
const rumpf = (m, extra = {}) => ({ ym: YM, basisVersion: 3, entwurf: m.entwuerfe[YM].entwurf, bestaetigt: true, ...extra });
const PL = (raum, extra = {}) => ({ rolle: "planer", person: "p1", bestand: raum, betrieb: 0, mandantId: "m1", ...extra });

async function raum(mandanten) {
  const r = `p18-4-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => B.bestandLesen(laden(), r);
const los = (r, m, sitz = PL(r), extra = {}) => veroeffentlichenAktion({ store: laden(), sitzung: sitz, rumpf: rumpf(m, extra), jetzt: JETZT }, true);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-4-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("P18-4 Schreiben", () => {
  it("ein Schreibvorgang: künftige Zellen wirksam, Entwurf leer, Version 4 mit Verlauf, Freigabe gespiegelt", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await los(r, m0);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten).toEqual({ ok: true, geschrieben: true, ym: YM, version: 4, aenderungen: 2, betroffene: 2, konflikte: 0, mitteilungen: 2 });
    const nach = await lesen(r);
    /* Pflicht-Mutation „zweites Schreiben statt eines“: genau ein Stand weiter. */
    expect(Number(nach.stand)).toBe(Number(vorher.stand) + 1);
    const m = nach.bestand.mandanten[0];
    expect(m.abweichungen).toEqual({ "a1|2099-05-12": "S", "b1|2099-05-13": "-" });   // die verfallene Zelle am 05. wird nie wirksam
    expect(m.entwurfAbweichungen).toEqual({ "a1|2099-06-03": zelle("S", "F") });       // anderer Monat bleibt
    expect(m.entwuerfe).toEqual({});
    const v = m.veroeffentlichung[YM];
    const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
    expect(v).toMatchObject({ version: 4, inhalt, am: JETZT.toISOString(), von: "p1", rolle: "planer", art: "veroeffentlichung", basisStand: Number(vorher.stand) });
    expect(v.verlauf).toHaveLength(2);
    expect(v.verlauf[1]).toEqual({ version: 4, art: "veroeffentlichung", am: JETZT.toISOString(), von: "p1", inhalt, geaendert: 2, empfaenger: 2, mitwirkung: 0 });   // P18-5 c
    expect(m.freigaben[YM]).toEqual({ stand: 4, zeit: JETZT.toISOString(), durch: null,
      ruhezeit: { unterschreitungen: 0, ausnahmenAbs2: 0,
        abs2: { erfuellt: 0, geplant: 0, offen: 0, versaeumt: 0 }, geprueft: JETZT.toISOString() } });   // 12.12.2026, Abschnitt 3
    expect(pruefeEntwurfsmodell(m)).toBeNull();
    expect(e.spur).toBe(`Plan veröffentlicht · Monat ${YM} · Version 4 · Rolle planer · Änderungen 2 · Betroffene 2 · Bestätigungen 0 · Mitteilungen 2`);
    expect(e.spur).not.toMatch(/a1|b1|p1|2099-05-1/);
  });

  it("das Abbild liegt mandantengebunden und inhaltsadressiert vor dem Bestand", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    await los(r, m0);
    const m = (await lesen(r)).bestand.mandanten[0];
    const inhalt = m.veroeffentlichung[YM].inhalt;
    const schluessel = abbildSchluessel(r, "m1", YM, inhalt);
    expect(schluessel).toBe(`veroeffentlicht:${r}:m1:${YM}:${inhalt.slice("sha256:".length)}`);
    const abbild = await laden().get(schluessel, { type: "json" });
    expect(abbild).toEqual({ mandantId: "m1", ym: YM, version: 4, inhalt, plan: aufgeloesterMonat(m, YM) });
  });

  it("Pflicht-Mutation: Abbild eines fremden Mandanten — die Sitzung von m2 schreibt nur unter m2, m1 bleibt unberührt", async () => {
    const m1 = betrieb({ id: "m1" }), m2 = betrieb({ id: "m2" });
    const r = await raum([m1, m2]);
    const e = await los(r, m2, PL(r, { betrieb: 1, mandantId: "m2" }));
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const nach = (await lesen(r)).bestand;
    expect(nach.mandanten[0]).toEqual(m1);
    const { blobs } = await laden().list({ prefix: `veroeffentlicht:${r}:` });
    expect(blobs.map((b) => b.key.split(":")[2])).toEqual(["m2"]);
    /* Mandantenkennung der Sitzung passt nicht zum Index: nichts geschrieben. */
    const falsch = await los(r, m1, PL(r, { betrieb: 0, mandantId: "m2" }));
    expect(falsch.daten.code).toBe("betrieb-unbekannt");
  });

  it("Wiederholung nach Erfolg: 409 bereits-veroeffentlicht mit der neuen Version, nichts geschrieben", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    expect((await los(r, m0)).status).toBe(200);
    const stand = (await lesen(r)).stand;
    const e = await los(r, m0);
    expect(e).toMatchObject({ status: 409, daten: { ok: false, code: "bereits-veroeffentlicht", version: 4 }, ausgang: "abgewiesen" });
    expect((await lesen(r)).stand).toBe(stand);
  });

  it("Konflikt (2.5): 409 entwurf-konflikt mit der Zahl, nichts geschrieben", async () => {
    const m0 = betrieb({ extra: { abweichungen: { "a1|2099-05-12": "F" } } });
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await los(r, m0);
    expect(e).toMatchObject({ status: 409, daten: { ok: false, code: "entwurf-konflikt", konflikte: 1 } });
    expect(JSON.stringify(e.daten)).not.toMatch(/a1|2099-05-12/);
    expect(JSON.stringify((await lesen(r)).bestand)).toBe(JSON.stringify(vorher.bestand));
  });

  const nichts = async (name, code, m0, sitz, extra) => it(`${name} → ${code}, nichts geschrieben`, async () => {
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await los(r, m0, sitz ? sitz(r) : undefined, extra);
    expect(e.daten.code).toBe(code);
    expect((await lesen(r)).stand).toBe(vorher.stand);
    const { blobs } = await laden().list({ prefix: `veroeffentlicht:${r}:` });
    expect(blobs).toEqual([]);
  });
  nichts("Pflicht-Mutation: Basisversion veraltet", "veroeffentlichung-geaendert", betrieb(), undefined, { basisVersion: 2 });
  nichts("Pflicht-Mutation: Entwurf-Hash veraltet", "entwurf-geaendert", betrieb(), undefined, { entwurf: `sha256:${"d".repeat(64)}` });
  nichts("Person ausgetreten (I-7)", "benutzerkennung-fehlt", betrieb({ p1: { austritt: "2099-05-01" } }));
  nichts("Person anonymisiert (I-7)", "benutzerkennung-fehlt", betrieb({ p1: { anonym: true } }));
  nichts("Schichtverantwortung", "keine-berechtigung", betrieb(), (r) => PL(r, { rolle: "subplaner" }));
  nichts("Betrieb nicht aktiviert", "entwurfsmodell-aus", betrieb({ extra: { einstellungen: {} } }));

  it("Austritt erst nach heute: die Person darf noch veröffentlichen", async () => {
    const m0 = betrieb({ p1: { austritt: "2099-06-30" } });
    const r = await raum([m0]);
    expect((await los(r, m0)).status).toBe(200);
  });

  it("Schalter aus (Parameter false): entwurfsmodell-aus, auch mit bestaetigt, ohne zu lesen", async () => {
    const store = { get: () => { throw new Error("gelesen"); }, getWithMetadata: () => { throw new Error("gelesen"); }, setJSON: () => { throw new Error("geschrieben"); } };
    const e = await veroeffentlichenAktion({ store, sitzung: PL("x"), rumpf: { bestaetigt: true }, jetzt: JETZT }, false);
    expect(e.daten.code).toBe("entwurfsmodell-aus");
  });
});

/* ---------------------------------------------------------------- Review W6b H-1: Fachprüfung */
describe("P18-4b Fachprüfung beim Veröffentlichen (Review W6b H-1)", () => {
  const blobs = async (r) => (await laden().list({ prefix: `veroeffentlicht:${r}:` })).blobs;
  const pruefen = (r, m, extra = {}) => veroeffentlichenAktion({ store: laden(), sitzung: PL(r), rumpf: rumpf(m, { bestaetigt: false, ...extra }), jetzt: JETZT }, true);

  it("Pflicht-Mutation: Spät bis 22 Uhr vor Früh um 6 (Ruhezeit) — Absage befund-sperrt, Stand unverändert, kein Abbild", async () => {
    const m0 = betrieb({ spaet: ["14:00", "22:00"] });
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await los(r, m0);
    expect(e).toMatchObject({ status: 409, daten: { ok: false, code: "befund-sperrt" }, ausgang: "abgewiesen" });
    expect(e.daten.text).toMatch(/Ruhezeit unter 11 Stunden/);
    expect(e.spur).toBe("Plan veröffentlichen · Rolle planer · befund-sperrt");
    expect(JSON.stringify((await lesen(r)).bestand)).toBe(JSON.stringify(vorher.bestand));
    expect(await blobs(r)).toEqual([]);
  });

  it("Prüfmodus meldet die Befunde als Zahlen", async () => {
    const m0 = betrieb({ spaet: ["14:00", "22:00"] });
    const r = await raum([m0]);
    const e = await pruefen(r, m0);
    expect(e.status).toBe(200);
    expect(e.daten.befunde).toEqual({ sperrend: 1, warnend: 0 });
    const sauber = betrieb();
    const r2 = await raum([sauber]);
    expect((await pruefen(r2, sauber)).daten.befunde).toEqual({ sperrend: 0, warnend: 0 });
  });

  it("Entwurf sauber, danach Sofortänderung im veröffentlichten Plan: die Prüfung beim Veröffentlichen sperrt", async () => {
    /* Beim Anlegen: a1 am 13. frei → Spät am 12. sauber. Danach (veröffentlicht) Früh am 13. → Ruhezeit. */
    const m0 = betrieb({ spaet: ["14:00", "22:00"], extra: { abweichungen: { "a1|2099-05-13": "F" } },
      zellen: { "a1|2099-05-12": zelle("S", "-") } });
    m0.abweichungen["a1|2099-05-13"] = "F";
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await los(r, m0);
    expect(e.daten.code).toBe("befund-sperrt");
    expect((await lesen(r)).stand).toBe(vorher.stand);
  });

  it("neue Vorgabe nach dem Entwurf (Ruhezeit des Betriebs 13 h): bestaetigung-noetig; mit Bestätigung im selben Schreiben", async () => {
    const m0 = betrieb({ extra: { einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" }, ruhezeit: 13 } } });
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await los(r, m0);
    expect(e).toMatchObject({ status: 409, daten: { code: "bestaetigung-noetig" } });
    expect(e.daten.fachbefunde.length).toBeGreaterThan(0);
    expect((await lesen(r)).stand).toBe(vorher.stand);
    expect(await blobs(r)).toEqual([]);
    const bestaetigungen = e.daten.fachbefunde.map((f, i) => ({ id: `bp-${i + 1}`, personId: f.personId, datum: f.datum, dienstId: f.dienstId,
      befunde: f.befunde.map((b) => ({ regel: b.regel })), aktion: "veroeffentlichen", gelesen: true }));
    const ok = await los(r, m0, PL(r), { bestaetigungen });
    expect(ok.status, JSON.stringify(ok.daten)).toBe(200);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(m.bestaetigungen.map((b) => [b.id, b.durchId, b.rolle])).toEqual(bestaetigungen.map((b) => [b.id, "p1", "planer"]));
    expect(ok.spur).toMatch(/Bestätigungen 1 · Mitteilungen \d+$/);
  });

  it("sperrender Befund lässt sich nicht bestätigen", async () => {
    const m0 = betrieb({ spaet: ["14:00", "22:00"] });
    const r = await raum([m0]);
    const e = await los(r, m0, PL(r), { bestaetigungen: [{ id: "bp-1", personId: "a1", datum: "2099-05-12", dienstId: "S",
      befunde: [{ regel: "ruhezeitGesetz" }], aktion: "veroeffentlichen", gelesen: true }] });
    expect(e.daten.code).toBe("bestaetigung-ungueltig");
    expect(await blobs(r)).toEqual([]);
  });

  it("Abbild erst nach allen Prüfungen: scheitert das Schreiben (Konflikt), bleibt kein neues Abbild liegen", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    const store = laden();
    const umweg = new Proxy(store, { get: (t, k) => (k === "setJSON"
      ? async (...a) => { const x = await t.setJSON(...a); if (String(a[0]).startsWith("veroeffentlicht:"))
        await B.bestandSchreiben(t, r, { version: 9, mandanten: [{ ...m0, name: "dazwischen" }] }, { durch: "Pruefung" }); return x; }
      : typeof t[k] === "function" ? t[k].bind(t) : t[k]) });
    const e = await veroeffentlichenAktion({ store: umweg, sitzung: PL(r), rumpf: rumpf(m0), jetzt: JETZT }, true);
    expect(e.daten.code).toBe("konflikt");
    expect(await blobs(r)).toEqual([]);
  });
});

describe("P18-4 Quelltext", () => {
  const daten = () => readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
  const aktion = () => readFileSync(path.join(WURZEL, "server/lib/plan-veroeffentlichen.mjs"), "utf8");

  it("I-6: Schreiben nur mit frischer Sitzung; die Route bleibt dunkel", () => {
    const d = daten();
    const route = d.slice(d.indexOf('pfad === "plan-veroeffentlichen"'), d.indexOf('pfad === "plan-veroeffentlichen"') + 900);
    expect(route).toMatch(/if \(rumpf && rumpf\.bestaetigt === true && !frisch\(s\)\) return neuAnmelden\(\);/);
    expect(d).toMatch(/if \(ENTWURFSMODELL_AN === true && pfad === "plan-veroeffentlichen" && req\.method === "POST"\)/);
  });

  it("I-6: Lesen, Prüfen und Schreiben unter der Raumsperre, mit erwartetem Stand", () => {
    const a = aktion();
    expect(a).toMatch(/unterRaumsperre\(String\(sitzung\.bestand\), async \(\) => \{\s*const mit = await bestandLesenStreng\(store, sitzung\.bestand\);/);
    expect(a).toMatch(/bestandSchreiben\(store, raum, neu, \{ erwarteterStand: mit\.stand, durch: "Plan veröffentlichen" \}\)/);
    expect((a.match(/bestandSchreiben\(/g) || []).length).toBe(1);
  });

  it("I-5: nur daten.mjs importiert die Aktion; kein Intelligence- oder Planer-Modul nennt die Route", () => {
    const dateien = (dir) => readdirSync(dir).flatMap((n) => {
      const p = path.join(dir, n);
      return statSync(p).isDirectory() ? (n === "node_modules" ? [] : dateien(p)) : /\.(m?js|jsx)$/.test(n) ? [p] : [];
    });
    const alle = [...dateien(path.join(WURZEL, "server")), ...dateien(path.join(WURZEL, "src")), path.join(WURZEL, "server.mjs")];
    const importe = alle.filter((p) => /(from\s*|import\s*\(\s*)["'][^"']*plan-veroeffentlichen\.mjs["']/.test(readFileSync(p, "utf8")));
    /* P18-8a: plan-sofort.mjs nutzt Hilfen (Fachprüfung, Betrieb, Abbildschlüssel), nie die Aktion. */
    /* Entscheidung 4: einsatz-zusagen.mjs ebenso (Fachprüfung, Betrieb), nie die Aktion. */
    /* P0-C: ausfallkette-takt.mjs nutzt Hilfen (Fachprüfung, Betrieb), nie die Aktion. */
    /* A-4: entwurfsmodell-aktivierung.mjs nur eigenerBetrieb. P18-11 (W33): entwurfsmodell-migration.mjs ebenso. */
    expect(importe.map((p) => path.relative(WURZEL, p))).toEqual(["server/funktionen/daten.mjs", "server/lib/ausfallkette-takt.mjs",
      "server/lib/einsatz-zusagen.mjs", "server/lib/entwurfsmodell-aktivierung.mjs", "server/lib/entwurfsmodell-migration.mjs", "server/lib/plan-sofort.mjs"]);
    expect(readFileSync(path.join(WURZEL, "server/lib/ausfallkette-takt.mjs"), "utf8")).not.toMatch(/veroeffentlichenAktion/);
    expect(readFileSync(path.join(WURZEL, "server/lib/entwurfsmodell-migration.mjs"), "utf8")).not.toMatch(/veroeffentlichenAktion/);
    expect(readFileSync(path.join(WURZEL, "server/lib/entwurfsmodell-aktivierung.mjs"), "utf8")).not.toMatch(/veroeffentlichenAktion/);
    expect(readFileSync(path.join(WURZEL, "server/lib/einsatz-zusagen.mjs"), "utf8")).not.toMatch(/veroeffentlichenAktion/);
    expect(readFileSync(path.join(WURZEL, "server/lib/plan-sofort.mjs"), "utf8")).not.toMatch(/veroeffentlichenAktion/);
    const nennen = alle.filter((p) => /intelligence|planer-/.test(path.basename(p))
      && /plan-veroeffentlichen|plan-sofort|plan-entwurf/.test(readFileSync(p, "utf8")));
    expect(nennen).toEqual([]);
  });

  it("Raumlöschung nimmt die Abbilder mit", () => {
    expect(readFileSync(path.join(WURZEL, "server/lib/raumloeschung.mjs"), "utf8")).toMatch(/praefixWeg\(`veroeffentlicht:\$\{raum\}:`\)/);
  });
});
