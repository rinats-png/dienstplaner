/* ==========================================================================
   FB6-10 — Regressionstests:
   1. Explizites 2FA-Flag-Gate (betreiberPflicht) & Sonderflag-Schutz auf
      POST /api/preisversion und POST /api/lohnfreigabe-standard (analog FB6-01).
   2. Server-Sicht (sicht.mjs): lohnFreigabeStandard nur bei gesetztem Schalter,
      ohne PII.
   3. Client-Transport (speicher.js) & Aktionen (aktionenBetreiber): fail-closed,
      offener Ausgang bei Störung, keine Vorab-Änderung im Fehlerfall.
   4. Crystal-1.5-UI in BetreiberDetail (PreisversionSteuerung &
      LohnfreigabeStandardSteuerung): klare Bestätigungs-/Fehlerzustände,
      keine rückwirkende Rücknahme, 0 Alt-Petrol, 0 Farb-/Radiusliterale,
      kein setzeMandantFeld(..., preisversion).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { BetreiberDetail, PreisversionSteuerung, LohnfreigabeStandardSteuerung } from "../src/ansichten/betreiberdetail.jsx";
import { quittungAusstellen } from "../server/lib/lohn-standard.mjs";
import { aktionenBetreiber } from "../src/app/aktionen/betreiber.js";
import * as SP from "../src/speicher.js";
import { bestandSichtBetreiber } from "../server/lib/sicht.mjs";
import { AKTUELLE_PREISVERSION, ALTE_PREISVERSION } from "../server/lib/preise.mjs";

const WURZEL = path.resolve(new URL("..", import.meta.url).pathname);
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const FESTZEIT = new Date("2026-12-20T10:00:00.000Z");

const WIRT = "127.0.0.1:3000";
const RAUM = "fb610-raum";
const RECHNUNG_ALT = { nummer: "202611-FB610", mandantId: "m1", monat: "2026-11", brutto: 117.81, netto: 99 };

let wurzel, laden, daten, B, S, BZ, K, ZF, PS, anlegen, betreiberMitFaktor;
let nr = 0;

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.90.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const text = await a.text();
  let d = {};
  try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};

const grundstand = () => ({
  version: 9,
  rechnungen: [RECHNUNG_ALT],
  mandanten: [{
    id: "m1",
    name: "FB610 Betrieb (synthetisch)",
    status: "aktiv",
    tarif: "pro",
    pakete: [],
    einstellungen: { ruhezeit: 11 },
    einheiten: [{ id: "e1", name: "WB 1" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [
      { id: "l1", vorname: "Geheim", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ],
    abweichungen: {},
    einstempeln: {},
    erfassung: {},
    anfragen: [],
    nachrichten: [],
    abwesenheiten: [],
  }],
});

const merkmale = {
  env: null,
  pflicht: null,
  lohnAb: null,
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FESTZEIT);
  merkmale.env = process.env.NODE_ENV;
  merkmale.pflicht = process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  merkmale.lohnAb = process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-fb610-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-fb610-nur-test-0123456789";
  delete process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  S = await import("../server/lib/sitzungen.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  PS = await import("../server/lib/paketstand.mjs");
  anlegen = async (extra = {}) => (await S.sitzungAnlegen({ rolle: "betreiber", bestand: RAUM, name: "BT", mandantId: null, person: null, ...extra })).token;
  betreiberMitFaktor = async () => {
    nr += 1;
    const schluessel = `pruef-fb610-bt-${nr}`;
    await K.kontoSchreiben(laden(), schluessel, {
      bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      name: "BT", angelegt: "2026-01-01T00:00:00.000Z",
    });
    const id = BZ.betreiberZweifaktorId(schluessel);
    const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "BT" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    let ms = Date.now();
    await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
    const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
    const token = await anlegen({ konto: schluessel, zweifaktor: true });
    return { token, code };
  };
  await B.bestandSchreiben(laden(), RAUM, grundstand(), { durch: "Pruefung" });
}, 120000);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.setSystemTime(FESTZEIT);
  if (merkmale.env === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = merkmale.env;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
});

afterAll(async () => {
  vi.useRealTimers();
  if (merkmale.env === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = merkmale.env;
  if (merkmale.pflicht === undefined) delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  else process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = merkmale.pflicht;
  if (merkmale.lohnAb === undefined) delete process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
  else process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = merkmale.lohnAb;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("FB6-10 Server: 2FA-Flag-Gate und Sonderflags", () => {
  it("POST /api/preisversion: unter Pflicht ohne zweifaktor: true → 401 & Sitzung beendet (Defense-in-Depth)", async () => {
    for (const modus of [
      { NODE_ENV: "production", pflicht: "" },
      { NODE_ENV: "test", pflicht: "1" },
    ]) {
      process.env.NODE_ENV = modus.NODE_ENV;
      if (modus.pflicht) process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = modus.pflicht;
      else delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
      expect(BZ.betreiberPflicht()).toBe(true);
      const tOhne = await anlegen({ zweifaktor: false });
      const r = await anfrage("/api/preisversion", { token: tOhne, rumpf: { mandantId: "m1", von: "Leitung" } });
      expect(r.status, `${modus.NODE_ENV}: ${r.roh}`).toBe(401);
      const danach = await anfrage("/api/bestand", { methode: "GET", token: tOhne });
      expect(danach.status, "Sitzung muss beendet sein").toBe(401);
      expect(await S.sitzungLesen(new Request(`http://${WIRT}/api/bestand`, { headers: { authorization: `Bearer ${tOhne}` } }))).toBeNull();
    }
    const datenSrc = lies("server/funktionen/daten.mjs");
    for (const route of ['pfad === "lohnfreigabe-standard"', 'pfad === "preisversion"']) {
      const start = datenSrc.indexOf(route);
      expect(start, route).toBeGreaterThan(0);
      const block = datenSrc.slice(start, start + 1200);
      expect(block, route).toContain("betreiberPflicht() && s0.zweifaktor !== true");
      expect(block, route).toContain("sitzungBeenden(merkmalAus(req))");
      expect(block, route).toContain('zweifaktor: "neu-anmelden"');
      for (const flag of ["s.demo", "s.nurSicherung", "s.intelligence", "s.platzhalter"]) {
        expect(block, `${route} ${flag}`).toContain(flag);
      }
    }
    const g = await B.bestandLesen(laden(), RAUM);
    expect(g.bestand.mandanten[0].preisversion).toBeUndefined();
    expect(g.bestand.rechnungen).toEqual([RECHNUNG_ALT]);
  });

  it("POST /api/preisversion & POST /api/lohnfreigabe-standard: Sonderflags werden fail-closed abgewiesen", async () => {
    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter"]) {
      const erwarteterStatus = flag === "nurSicherung" ? 401 : 403;
      const t = await anlegen({ zweifaktor: true, [flag]: true });
      const rp = await anfrage("/api/preisversion", { token: t, rumpf: { mandantId: "m1", von: "Leitung" } });
      expect(rp.status, `preisversion ${flag}`).toBe(erwarteterStatus);
      const rl = await anfrage("/api/lohnfreigabe-standard", { token: t, rumpf: { mandantId: "m1", wiederherstellen: { mandantId: "m1" } } });
      expect(rl.status, `lohnfreigabe-standard ${flag}`).toBe(erwarteterStatus);
    }
  });

  it("POST /api/lohnfreigabe-standard: unter Pflicht ohne 2FA → 401 & Sitzung beendet; ohne Pflicht → 403", async () => {
    process.env.NODE_ENV = "production";
    const tPflicht = await anlegen({ zweifaktor: false });
    const r401 = await anfrage("/api/lohnfreigabe-standard", { token: tPflicht, rumpf: { mandantId: "m1", wiederherstellen: { mandantId: "m1" } } });
    expect(r401.status, r401.roh).toBe(401);
    expect((await anfrage("/api/bestand", { methode: "GET", token: tPflicht })).status).toBe(401);
    expect(await S.sitzungLesen(new Request(`http://${WIRT}/api/bestand`, { headers: { authorization: `Bearer ${tPflicht}` } }))).toBeNull();

    process.env.NODE_ENV = "test";
    const tTestOhne = await anlegen({ zweifaktor: false });
    const r403 = await anfrage("/api/lohnfreigabe-standard", { token: tTestOhne, rumpf: { mandantId: "m1", wiederherstellen: { mandantId: "m1" } } });
    expect(r403.status, r403.roh).toBe(403);
  });

  it("POST /api/preisversion & POST /api/lohnfreigabe-standard: unter Pflicht mit 2FA; Einführen/Rücknahme 409 STANDARD_KUNDENWEG, Quittungs-Wiederherstellung 200", async () => {
    process.env.NODE_ENV = "production";
    const bMit = await betreiberMitFaktor();

    const pv = await anfrage("/api/preisversion", {
      token: bMit.token,
      rumpf: { mandantId: "m1", von: "Leitung FB610", datum: "1999-01-01", zweifaktor: bMit.code() },
    });
    expect(pv.status, pv.roh).toBe(200);
    expect(pv.preisversion).toBe(AKTUELLE_PREISVERSION);
    expect(pv.preisversionZustimmungen).toEqual([{
      von: "Leitung FB610",
      datum: PS.paketTag(),
      von_version: ALTE_PREISVERSION,
      zu_version: AKTUELLE_PREISVERSION,
    }]);

    const ein = await anfrage("/api/lohnfreigabe-standard", { token: bMit.token, rumpf: { mandantId: "m1", ab: "2027-03", zweifaktor: bMit.code() } });
    expect([ein.status, ein.code]).toEqual([409, "STANDARD_KUNDENWEG"]);
    const zur = await anfrage("/api/lohnfreigabe-standard", { token: bMit.token, rumpf: { mandantId: "m1", zuruecknehmen: true, zweifaktor: bMit.code() } });
    expect([zur.status, zur.code]).toEqual([409, "STANDARD_KUNDENWEG"]);

    const q = quittungAusstellen({ mandantId: "m1", raum: RAUM, ab: "2027-03", eingefuehrtAm: new Date().toISOString() });
    const wh = await anfrage("/api/lohnfreigabe-standard", { token: bMit.token, rumpf: { mandantId: "m1", wiederherstellen: q, bestaetigt: true, zweifaktor: bMit.code() } });
    expect(wh.status, wh.roh).toBe(200);
    expect(wh.ereignis).toMatchObject({ aktion: "eingefuehrt", wirksam: "wiederhergestellt", ab: "2027-03" });

    const g = await B.bestandLesen(laden(), RAUM);
    expect(g.bestand.rechnungen).toEqual([RECHNUNG_ALT]);
  });
});

describe("FB6-10 Server-Sicht: lohnFreigabeStandard (Variante C, lesend)", () => {
  it("immer rein lesender Stand ohne einstellungen/Personenbezug — Altformat ab/eingefuehrtAm wird kompatibel gelesen", () => {
    const roh = { ...grundstand().mandanten[0], einstellungen: { ruhezeit: 11, lohnFreigabeStandard: { ab: "2027-04", eingefuehrtAm: "2026-12-20T10:00:00.000Z", von: "betreiber" } } };
    const sicht = bestandSichtBetreiber({ version: 9, mandanten: [roh] }).mandanten[0];
    expect(sicht).not.toHaveProperty("einstellungen");
    expect(sicht.lohnFreigabeStandard).toMatchObject({ version: 0 });
    expect(typeof sicht.lohnFreigabeStandard.aktiv).toBe("boolean");
    expect(JSON.stringify(sicht)).not.toContain("Geheim");

    const rohV2 = { ...grundstand().mandanten[0], einstellungen: { ruhezeit: 11, lohnFreigabeStandard: { schema: 2, regeln: [
      { version: 1, aktiv: true, wirksam: "sofort", wirksamAb: "2026-01-01T00:00:00.000Z", am: "2026-01-01T00:00:00.000Z", von: { personId: "l1", name: "Geheim Name" } },
      { version: 2, aktiv: false, wirksam: "monat", ab: "2099-03", wirksamAb: "2099-02-28T23:00:00.000Z", am: "2026-01-02T00:00:00.000Z" },
    ] } } };
    const sichtV2 = bestandSichtBetreiber({ version: 9, mandanten: [rohV2] }).mandanten[0];
    expect(sichtV2.lohnFreigabeStandard).toEqual({
      aktiv: true,
      version: 1,
      seit: "2026-01-01T00:00:00.000Z",
      vorgemerkt: { aktiv: false, wirksamAb: "2099-02-28T23:00:00.000Z" },
    });
    expect(JSON.stringify(sichtV2)).not.toContain("Geheim");
  });
});

describe("FB6-10 Client-Transport & Aktionen (fail-closed)", () => {
  const fehlerVon = async (p) => {
    try { await p; } catch (e) { return e; }
    throw new Error("kein Fehler — falscher Erfolg");
  };

  it("speicher.js: verlorene Antwort, leere 200 und 500 sind offen; 403/409 klare Absage", async () => {
    for (const [name, fn] of [
      ["preisversionWechseln", () => SP.preisversionWechseln({ mandantId: "m1", von: "Leitung" })],
      ["lohnfreigabeStandard", () => SP.lohnfreigabeStandard({ mandantId: "m1", ab: "2027-03" })],
    ]) {
      vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
      const eNetz = await fehlerVon(fn());
      expect(eNetz.offen, name).toBe(true);
      vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 200 })));
      const eLeer = await fehlerVon(fn());
      expect(eLeer.offen, name).toBe(true);
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ fehler: "intern" }), { status: 500 })));
      const e500 = await fehlerVon(fn());
      expect(e500.offen, name).toBe(true);
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ fehler: "Abgelehnt.", text: "Klarer Grund." }), { status: 409 })));
      const e409 = await fehlerVon(fn());
      expect([e409.status, e409.offen, e409.message], name).toEqual([409, false, "Klarer Grund."]);
    }
  });

  it("aktionenBetreiber: Erfolg lädt Serverstand nach; Fehler spiegelt nichts", async () => {
    const db = { mandanten: [{ id: "m1", name: "Synth", preisversion: ALTE_PREISVERSION, lohnFreigabeStandard: { aktiv: false, version: 0, seit: null, vorgemerkt: null } }] };
    let nachgeladen = null;
    const meldungen = [];
    const gesendet = [];
    vi.stubGlobal("fetch", vi.fn(async (url, o) => {
      gesendet.push([url, JSON.parse(o.body)]);
      if (url === "/api/preisversion") {
        return new Response(JSON.stringify({ ok: true, preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [{ von: "Leitung", datum: "2026-12-20", von_version: ALTE_PREISVERSION, zu_version: AKTUELLE_PREISVERSION }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, ereignis: { aktion: "eingefuehrt", ab: "2027-03", version: 1, wirksamAb: "2026-12-20T10:00:00.000Z", am: "2026-12-20T10:00:00.000Z" } }), { status: 200 });
    }));
    const a = aktionenBetreiber({ db, melde: (t) => meldungen.push(t), upd: () => { throw new Error("nicht lokal"); }, bLog: (s) => s,
      serverstandNachladen: async (f) => { nachgeladen = f(db); } });
    await a.preisversionWechseln("m1", "Leitung");
    expect(nachgeladen.mandanten[0].preisversion).toBe(AKTUELLE_PREISVERSION);
    await a.preisversionWechseln("m1", "Leitung", "123456");
    await a.lohnfreigabeStandardSetzen("m1", { wiederherstellen: { mandantId: "m1", ab: "2027-03" }, zweifaktor: "654321" });
    expect(nachgeladen.mandanten[0].lohnFreigabeStandard).toMatchObject({ aktiv: true, version: 1, seit: "2026-12-20T10:00:00.000Z" });
    expect(gesendet).toEqual([
      ["/api/preisversion", { mandantId: "m1", von: "Leitung" }],
      ["/api/preisversion", { mandantId: "m1", von: "Leitung", zweifaktor: "123456" }],
      ["/api/lohnfreigabe-standard", { wiederherstellen: { mandantId: "m1", ab: "2027-03" }, zweifaktor: "654321", mandantId: "m1" }],
    ]);
    expect(meldungen).toHaveLength(3);

    let gespiegelt = false;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ fehler: "Selbstverwaltung durch den Betrieb.", code: "STANDARD_KUNDENWEG" }), { status: 409 })));
    const aFehler = aktionenBetreiber({ db, melde() {}, upd: () => { gespiegelt = true; }, bLog: (s) => s,
      serverstandNachladen: async () => { gespiegelt = true; } });
    await expect(aFehler.lohnfreigabeStandardSetzen("m1", { ab: "2027-01" })).rejects.toMatchObject({ status: 409, code: "STANDARD_KUNDENWEG" });
    expect(gespiegelt).toBe(false);
  });
});

describe("FB6-10 UI: BetreiberDetail Crystal 1.5 & Zustände", () => {
  it("betreiberdetail.jsx: 0 Alt-Petrol, 0 Farb-/Radiusliterale, 0 Übergang, kein setzeMandantFeld für preisversion", () => {
    const src = lies("src/ansichten/betreiberdetail.jsx");
    expect(src).not.toMatch(/#0f766e/i);
    expect(src).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(src).not.toMatch(/\brgba?\(/i);
    expect(src).not.toMatch(/transition/i);
    expect(src).not.toMatch(/setzeMandantFeld\([^)]*preisversion/);
  });

  it("PreisversionSteuerung: verborgen bei aktueller Version; Altversion mit Bestätigungsformular (fail-closed ohne Aktion)", () => {
    const mAktuell = { id: "m1", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] };
    expect(renderToStaticMarkup(h(PreisversionSteuerung, { m: mAktuell, akt: { preisversionWechseln: () => {} } }))).toBe("");

    const mAlt = { id: "m1", preisversion: ALTE_PREISVERSION, preisversionZustimmungen: [] };
    const geschlossen = renderToStaticMarkup(h(PreisversionSteuerung, { m: mAlt, akt: { preisversionWechseln: () => {} } }));
    expect(geschlossen).toContain("Preisversion wechseln");
    expect(geschlossen).not.toContain("vereinbart");

    const offen = renderToStaticMarkup(h(PreisversionSteuerung, { m: mAlt, akt: { preisversionWechseln: () => {} }, offenVorgabe: true }));
    expect(offen).toContain("Zustimmung durch (Pflicht)");
    expect(offen).toContain("Code aus der Authenticator-App (zweiter Faktor)");
    expect(offen).toContain('autoComplete="one-time-code"');
    expect(offen).toContain('type="checkbox"');
    expect(offen).toContain("Bestehende Rechnungen bleiben unverändert.");
    expect(offen).toMatch(/<button[^>]*disabled=""[^>]*>Wechsel bestätigen<\/button>/);

    const ohneAktion = renderToStaticMarkup(h(PreisversionSteuerung, { m: mAlt, akt: {} }));
    expect(ohneAktion).toMatch(/<button[^>]*disabled=""[^>]*>Preisversion wechseln<\/button>/);
  });

  it("LohnfreigabeStandardSteuerung: verborgen ohne Serverstand; lesender Status (aktiv/version/seit/vorgemerkt) & Quittungs-Wiederherstellung", () => {
    expect(renderToStaticMarkup(h(LohnfreigabeStandardSteuerung, { m: { id: "m1" }, akt: {} }))).toBe("");

    const mAus = { id: "m1", lohnFreigabeStandard: { aktiv: false, version: 0, seit: null, vorgemerkt: null } };
    const htmlAus = renderToStaticMarkup(h(LohnfreigabeStandardSteuerung, { m: mAus, akt: { lohnfreigabeStandardSetzen: () => {} } }));
    expect(htmlAus).toContain("Deaktiviert");
    expect(htmlAus).toContain("Version 0");
    expect(htmlAus).not.toContain("Lohn-Standard einführen");
    expect(htmlAus).not.toContain("Einführung zurücknehmen");
    expect(htmlAus).toContain("Nach Datenverlust wiederherstellen");
    const htmlWhOffen = renderToStaticMarkup(h(LohnfreigabeStandardSteuerung, { m: mAus, akt: { lohnfreigabeStandardSetzen: () => {} }, offenVorgabe: "wiederherstellen" }));
    expect(htmlWhOffen).toContain("Signierte Quittung (JSON)");
    expect(htmlWhOffen).toContain("Code aus der Authenticator-App (zweiter Faktor)");
    expect(htmlWhOffen).toMatch(/<button[^>]*disabled=""[^>]*>Wiederherstellung bestätigen<\/button>/);

    const mVorgemerkt = { id: "m1", lohnFreigabeStandard: { aktiv: false, version: 0, seit: null, vorgemerkt: { aktiv: true, wirksamAb: "2027-03-01T00:00:00.000Z" } } };
    const htmlVor = renderToStaticMarkup(h(LohnfreigabeStandardSteuerung, { m: mVorgemerkt, akt: { lohnfreigabeStandardSetzen: () => {} } }));
    expect(htmlVor).toContain("Aktivierung vorgemerkt ab 2027-03-01");
    expect(htmlVor).not.toContain("Nach Datenverlust wiederherstellen");

    const mAktiv = { id: "m1", lohnFreigabeStandard: { aktiv: true, version: 2, seit: "2026-12-01T00:00:00.000Z", vorgemerkt: null } };
    const htmlAktiv = renderToStaticMarkup(h(LohnfreigabeStandardSteuerung, { m: mAktiv, akt: { lohnfreigabeStandardSetzen: () => {} } }));
    expect(htmlAktiv).toContain("Aktiv seit 2026-12-01");
    expect(htmlAktiv).toContain("Version 2");
    expect(htmlAktiv).toContain("aktiv");
    expect(htmlAktiv).not.toContain("Einführung zurücknehmen");
    expect(htmlAktiv).not.toContain("Nach Datenverlust wiederherstellen");
  });

  it("BetreiberDetail bindet beide Steuerungen ein", () => {
    const db = demobestand();
    db.mandanten[0] = {
      ...db.mandanten[0],
      preisversion: ALTE_PREISVERSION,
      preisversionZustimmungen: [],
      lohnFreigabeStandard: { aktiv: false, version: 0, seit: null, vorgemerkt: null },
    };
    const html = renderToStaticMarkup(h(BetreiberDetail, { db, akt: { preisversionWechseln: () => {}, lohnfreigabeStandardSetzen: () => {} }, mandantId: db.mandanten[0].id, zurueck: () => {} }));
    expect(html).toContain("Preisversion wechseln");
    expect(html).toContain("Vier-Augen-Prinzip Lohnabrechnung (lesend)");
    expect(html).toContain("Nach Datenverlust wiederherstellen");
  });
});
