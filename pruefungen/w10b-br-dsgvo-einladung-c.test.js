/* ==========================================================================
   W10-B — Fachprüfung, Fehlerbehebung & Verhaltensprüfungen für 5 aktive
   C-Funktionen (+ Nachtrag W9-B `setzeRollenname`):
     1. br-geltung-server (CENTRIC_BR_GELTUNG_SERVER=true)
     2. vertretung-aggregiert (CENTRIC_VERTRETUNG_AGGREGIERT=true)
     3. berichtigung-nachtrag (CENTRIC_BERICHTIGUNG_NACHTRAG=true)
     4. governance-gutachten (GOVERNANCE_AN, GUTACHTEN_AN, NACHRICHTENWERKSTATT_AN)
     5. einladungen (Einzellink-Ausstellung + /api/einladung/annehmen)
     6. setzeRollenname (src/app/aktionen/betrieb.js, W9-B-Nachtrag)

   Rein synthetische Daten, Wegwerfablage im Temp-Ordner, kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const haken = vi.hoisted(() => ({ fehlerOverride: null, stelle: 0 }));
vi.mock("react", async (echt) => {
  const o = /** @type {any} */ (await echt());
  const useState = (start) => {
    if (haken.fehlerOverride === null) return o.useState(start);
    const i = haken.stelle++;
    const wert = i === 1 ? haken.fehlerOverride : (typeof start === "function" ? start() : start);
    return [wert, () => {}];
  };
  return { ...o, useState, default: { ...o, useState } };
});

const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const PFEFFER = "pfeffer-w10b-nur-zum-pruefen-0123456789";
const SCHALTER_BR = "CENTRIC_BR_GELTUNG_SERVER";
const SCHALTER_VA = "CENTRIC_VERTRETUNG_AGGREGIERT";
const SCHALTER_MB = "CENTRIC_BERICHTIGUNG_NACHTRAG";
const EIN = "2026-10-01T08:00:00.000Z";
const AUS = { an: false, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
const KI_F18_F5 = {
  betrieb: { an: true, am: EIN, vonRolle: "leitung" },
  funktionen: {
    F18: { an: true, am: EIN, vonRolle: "leitung" },
    F5: { an: true, am: EIN, vonRolle: "leitung" },
  },
  planerSchalter: { an: true, am: EIN, vonRolle: "leitung" },
  betriebsratFrage: { antwort: "nein", am: EIN, vonRolle: "leitung" },
  protokoll: [{ art: "betrieb-an", ziel: "betrieb", wert: true, am: EIN, vonRolle: "leitung" }],
};

let wurzel, zustand, laden, daten, einladungHandler, governanceBehandeln, gutachtenBehandeln, werkstattBehandeln;
let GOVERNANCE_AN, GUTACHTEN_AN, NACHRICHTENWERKSTATT_AN;
let B, K, ZF, BZ, MB, R, E, schutz, sitzungAnlegen, ablageSchluessel, VERSION;
const umgebung = {};
let nr = 0;

const anfrage = async (handler, pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.210.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  }), {});
  const roh = await res.text();
  let d = {};
  try { d = JSON.parse(roh); } catch { /* leer */ }
  return { ...d, status: res.status, roh };
};

const person = (id, rolle, einheit = "e1", extra = {}) => ({
  id,
  vorname: `V${id}`,
  nachname: `N${id}`,
  rolle,
  bereich: einheit,
  status: "aktiv",
  wochenstunden: 38,
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  ...extra,
});

const betriebBasis = (id = "m1", extra = {}) => ({
  id,
  name: `Betrieb ${id}`,
  status: "aktiv",
  tarif: "pro",
  pakete: ["sicherheit"],
  bundesland: "HB",
  einheiten: [{ id: "e1", name: "Station Nord" }, { id: "e2", name: "Station Süd" }],
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
  qualifikationen: [],
  personen: [
    person("l1", "leitung", "e1"),
    person("p1", "planer", "e1"),
    person("a1", "mitarbeiter", "e1"),
    person("a2", "mitarbeiter", "e2"),
    person("b1", "betriebsrat", "e1"),
  ],
  objekte: [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }, { id: "po3", name: "Rampe", soll: { F: 1 } }] }],
  postenPlan: { "a1|2027-04-07": "po1" },
  unterschreitungen: [{ id: "u1", datum: "2027-04-07", dienstId: "F", grund: "Person Muster krank", durch: "Lea Leitung", zeit: EIN }],
  einstellungen: { branchenmodule: { posten: { ...AUS } }, ruhezeit: 11, maxFolge: 6, planFreigabePflicht: true },
  abweichungen: { "a1|2027-04-07": "F", "a2|2027-04-07": "F" },
  abwesenheiten: [],
  krankmeldungen: [],
  anfragen: [],
  nachrichten: [],
  notrufe: [],
  ...extra,
});

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", SCHALTER_BR, SCHALTER_VA, SCHALTER_MB]) {
    umgebung[k] = process.env[k];
  }
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w10b-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w10b-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einladungHandler = (await import("../server/funktionen/einladung.mjs")).default;
  ({ governanceBehandeln, GOVERNANCE_AN } = await import("../server/funktionen/governance.mjs"));
  ({ gutachtenBehandeln, GUTACHTEN_AN } = await import("../server/funktionen/gutachten.mjs"));
  ({ nachrichtenwerkstattBehandeln: werkstattBehandeln, NACHRICHTENWERKSTATT_AN } = await import("../server/funktionen/nachrichtenwerkstatt.mjs"));
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  MB = await import("../server/lib/modul-berichtigung.mjs");
  R = await import("../server/lib/rechte.mjs");
  E = await import("../server/lib/einladungen.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ VERSION } = await import("../src/migration.js"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
}, 120000);

afterEach(() => {
  delete process.env[SCHALTER_BR];
  delete process.env[SCHALTER_VA];
  delete process.env[SCHALTER_MB];
});

afterAll(async () => {
  vi.useRealTimers();
  for (const [k, v] of Object.entries(umgebung)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

/* ======================================================================== */
describe("1. br-geltung-server (CENTRIC_BR_GELTUNG_SERVER=true)", () => {
  it("Leitung setzt Einheit für BR-Code ohne Person; alte Sitzung endet; BR sieht nach Neuanmeldung nur diese Einheit; Negativrollen 403", async () => {
    process.env[SCHALTER_BR] = "true";
    const raum = "w10b-br";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [betriebBasis("m1")] }, { durch: "Pruefung" });
    const lCode = "W10B-LEIT-00001";
    const brCode = "W10B-BRCC-00001";
    await K.kontoSchreiben(laden(), ablageSchluessel(lCode), {
      name: "Leitung", bestand: raum, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", demo: false, angelegt: EIN,
    });
    await K.kontoSchreiben(laden(), ablageSchluessel(brCode), {
      name: "Betriebsrat", bestand: raum, rolle: "betriebsrat", person: null, betrieb: 0, mandantId: "m1", demo: false, angelegt: EIN,
    });
    const t = async (rolle, extra = {}) => {
      const person = Object.hasOwn(extra, "person") ? extra.person : rolle === "leitung" ? "l1" : rolle === "planer" ? "p1" : "a1";
      const mandantId = Object.hasOwn(extra, "mandantId") ? extra.mandantId : "m1";
      const passtZuLeitung = rolle === "leitung" && person === "l1" && mandantId === "m1";
      return (await sitzungAnlegen({
        bestand: raum, name: rolle, rolle, person, betrieb: 0, mandantId,
        ...(passtZuLeitung ? { konto: ablageSchluessel(lCode) } : {}), zweifaktor: true, ...extra,
      }, 3600000)).token;
    };
    const tLeitung = await t("leitung");
    const kurz = ablageSchluessel(brCode).slice(-8);

    for (const [label, tok] of [
      ["planer", await t("planer")],
      ["mitarbeiter", await t("mitarbeiter")],
      ["betriebsrat", await t("betriebsrat", { person: "b1" })],
      ["demo", await t("leitung", { demo: true })],
      ["ohnePerson", await t("leitung", { person: null })],
      ["betreiber", await t("betreiber", { person: null, mandantId: null })],
    ]) {
      const nein = await anfrage(daten, "/api/zugang-br-einheit", { methode: "POST", token: tok, rumpf: { kennung: kurz, einheit: "e1" } });
      expect(nein.status, label).toBe(403);
    }

    const altBr = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: brCode } });
    expect(altBr.status).toBe(200);
    const inv = await anfrage(daten, "/api/zugaenge-gemeinsam", { token: tLeitung });
    expect(inv.brGeltung.offen).toBe(1);

    const gesetzt = await anfrage(daten, "/api/zugang-br-einheit", { methode: "POST", token: tLeitung, rumpf: { kennung: kurz, einheit: "e1" } });
    expect(gesetzt.status, gesetzt.roh).toBe(200);
    expect(gesetzt).toMatchObject({ ok: true, einheit: "e1", vorher: null, beendet: 1 });

    expect((await anfrage(daten, "/api/bestand", { token: altBr.token })).status).toBe(401);

    const neuBr = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: brCode } });
    expect(neuBr.status).toBe(200);
    const sicht = await anfrage(daten, "/api/bestand", { token: neuBr.token });
    expect(sicht.status).toBe(200);
    expect(sicht.brGeltungServer).toBe(true);
    const m = sicht.bestand.mandanten[0];
    expect(m.sichtGeltung).toEqual({ einheit: "e1" });
    const ids = m.personen.map((p) => p.id);
    expect(ids).toContain("a1");
    expect(ids).not.toContain("a2"); // kollision-ok: Personen-ID-Array, exakter Elementvergleich
    expect(m.unterschreitungen[0]).toMatchObject({ grund: "", grundVerborgen: true });
    expect(sicht.roh).not.toContain("Muster");
  });

  it("Oberfläche: ZugangsUebergang, BrGeltungHinweis, Einsatzplan & Fehlerband ohne Übergang", async () => {
    const { ZugangsUebergang } = await import("../src/ansichten/zugangsuebergang.jsx");
    const { BrGeltungHinweis } = await import("../src/komponenten/br-geltung-hinweis.jsx");
    const { BR_GELTUNG_EINHEIT, BR_GELTUNG_OHNE_EINHEIT } = await import("../src/lib/br-geltung.js");
    const { Einsatzplan, GELTUNG_UNKLAR_TEXT } = await import("../src/ansichten/einsatzplan.jsx");

    const sitzL = { person: { id: "l1", rolle: "leitung" }, mandant: { personen: [], einheiten: [{ id: "e1", name: "Station Nord" }] } };
    const brInv = { codes: [{ kennung: "0a1b2c3d", einheit: null, art: "keine", seit: "2027-04-01" }], offen: 1, einheiten: [{ id: "e1", name: "Station Nord" }] };
    const htmlZu = renderToStaticMarkup(h(ZugangsUebergang, { sitz: sitzL, api: {}, vorgabe: { ok: true, codes: [], uebergang: null, brGeltung: brInv } }));
    expect(htmlZu).toContain("data-br-geltung");
    expect(htmlZu).toContain("Geltungsbereich …0a1b2c3d");
    expect(htmlZu).toContain("Alle Einheiten");

    const mBase = betriebBasis("m1");
    expect(renderToStaticMarkup(h(BrGeltungHinweis, { sitz: { mandant: { ...mBase, sichtGeltung: { einheit: "e1" } } }, gemeldet: true })))
      .toContain(BR_GELTUNG_EINHEIT("Station Nord"));
    expect(renderToStaticMarkup(h(BrGeltungHinweis, { sitz: { mandant: { ...mBase, sichtGeltung: { einheit: null } } }, gemeldet: true })))
      .toContain(BR_GELTUNG_OHNE_EINHEIT);
    expect(renderToStaticMarkup(h(BrGeltungHinweis, { sitz: { mandant: { ...mBase, sichtGeltung: { einheit: "ALLE" } } }, gemeldet: true }))).toBe("");

    const epUnklar = renderToStaticMarkup(h(Einsatzplan, {
      sitz: { person: { id: "b1", rolle: "betriebsrat", bereich: null }, mandant: { ...mBase, sichtGeltung: { einheit: null } }, rechte: [] },
      ym: "2027-04", setYm() {}, akt: {}, oeffnePerson() {},
    }));
    expect(epUnklar).toContain(GELTUNG_UNKLAR_TEXT);

    const epE1 = renderToStaticMarkup(h(Einsatzplan, {
      sitz: { person: { id: "b1", rolle: "betriebsrat", bereich: null }, mandant: { ...mBase, sichtGeltung: { einheit: "e1" } }, rechte: [] },
      ym: "2027-04", setYm() {}, akt: {}, oeffnePerson() {},
    }));
    expect(epE1).toContain("Station Nord");
    expect(epE1).not.toContain("Station Süd");
  });

  it("Bugfix ZugangsUebergang: Reload-Fehler nach brEinheitSetzen wird auch ohne Übergangskarte als role=alert gezeigt", async () => {
    const { ZugangsUebergang } = await import("../src/ansichten/zugangsuebergang.jsx");
    const brInv = { codes: [{ kennung: "0a1b2c3d", einheit: "e1", art: "einheit", seit: "2027-04-01" }], offen: 0, einheiten: [{ id: "e1", name: "Station Nord" }] };
    const vorgabe = { ok: true, codes: [], uebergang: null, brGeltung: brInv };
    haken.fehlerOverride = "Neuladen fehlgeschlagen (500).";
    haken.stelle = 0;
    try {
      const html = renderToStaticMarkup(h(ZugangsUebergang, { sitz: { mandant: { einheiten: [] } }, api: {}, vorgabe }));
      expect(html).toContain('role="alert"');
      expect(html).toContain("Neuladen fehlgeschlagen (500).");
      expect(html).toContain("data-br-geltung");
    } finally {
      haken.fehlerOverride = null;
      haken.stelle = 0;
    }
  });
});

/* ======================================================================== */
describe("2. vertretung-aggregiert (CENTRIC_VERTRETUNG_AGGREGIERT=true)", () => {
  it("GET /api/bestand setzt sichtStandard nur für betriebsrat und nur mit Schalter; PUT speichert es nie", async () => {
    const raum = "w10b-va";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [betriebBasis("m1")] }, { durch: "Pruefung" });
    const tok = async (rolle, pid) => (await sitzungAnlegen({ bestand: raum, name: rolle, rolle, person: pid, betrieb: 0, mandantId: "m1" }, 3600000)).token;
    const tBr = await tok("betriebsrat", "b1");
    const tBrOhne = await tok("betriebsrat", null);
    const tL = await tok("leitung", "l1");
    const tP = await tok("planer", "p1");
    const tM = await tok("mitarbeiter", "a1");

    expect((await anfrage(daten, "/api/bestand", { token: tBr })).bestand.mandanten[0].sichtStandard).toBeUndefined();
    process.env[SCHALTER_VA] = "true";
    expect((await anfrage(daten, "/api/bestand", { token: tBr })).bestand.mandanten[0].sichtStandard).toEqual({ auswertung: "aggregiert", operativ: "nach-rechten" });
    expect((await anfrage(daten, "/api/bestand", { token: tBrOhne })).bestand.mandanten[0].sichtStandard).toEqual({ auswertung: "aggregiert", operativ: "nach-rechten" });
    for (const tk of [tL, tP, tM]) expect((await anfrage(daten, "/api/bestand", { token: tk })).bestand.mandanten[0].sichtStandard).toBeUndefined();

    const bereinigt = R.abgeleiteteEntfernen({ mandanten: [{ id: "m1", sichtStandard: { auswertung: "aggregiert" }, personen: [] }] });
    expect(bereinigt.mandanten[0].sichtStandard).toBeUndefined();
  });
});

/* ======================================================================== */
describe("3. berichtigung-nachtrag (CENTRIC_BERICHTIGUNG_NACHTRAG=true)", () => {
  it("POST /api/modul-berichtigung mit 2FA speichert Nachtrag, Original bleibt byte-gleich, Replay und Rollennegativfälle 403", async () => {
    process.env[SCHALTER_MB] = "true";
    const raum = "w10b-mb";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [betriebBasis("m1")] }, { durch: "Pruefung" });
    const lMit = "W10B-L2FA-00001";
    const lOhne = "W10B-LNO2-00001";
    const sch = ablageSchluessel(lMit);
    await K.kontoSchreiben(laden(), sch, { name: "Leitung 2FA", bestand: raum, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", demo: false, angelegt: EIN });
    await K.kontoSchreiben(laden(), ablageSchluessel(lOhne), { name: "Leitung ohne 2FA", bestand: raum, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", demo: false, angelegt: EIN });
    const faktorId = BZ.rollenZweifaktorId(sch);
    const ein = await ZF.zweifaktorBeginnen(laden(), faktorId, { name: "Leitung" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    let ms = Date.now();
    await ZF.zweifaktorBestaetigen(laden(), faktorId, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
    ms += 30_000;
    vi.setSystemTime(new Date(ms));
    const totp = ZF.hotp(geheim, ZF.schrittZu(ms));

    const tMit = (await sitzungAnlegen({ bestand: raum, name: "L1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", konto: sch, zweifaktor: true }, 3600000)).token;
    const tOhne = (await sitzungAnlegen({ bestand: raum, name: "L1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", konto: ablageSchluessel(lOhne) }, 3600000)).token;
    const tBetreiber = (await sitzungAnlegen({ bestand: raum, name: "B", rolle: "betreiber", person: null, betrieb: 0, mandantId: null }, 3600000)).token;
    const tPlaner = (await sitzungAnlegen({ bestand: raum, name: "P", rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" }, 3600000)).token;
    const tMa = (await sitzungAnlegen({ bestand: raum, name: "A", rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" }, 3600000)).token;
    const rumpf = (code) => ({ mandantId: "m1", modul: "posten", feld: "postenPlan", schluessel: "a1|2027-04-07", wert: "po3", grund: "art16", aktenzeichen: "DS-2027-10", zweifaktor: code });

    expect((await anfrage(daten, "/api/modul-berichtigung", { methode: "POST", token: tBetreiber, rumpf: rumpf(totp) })).status).toBe(403);
    expect((await anfrage(daten, "/api/modul-berichtigung", { methode: "POST", token: tPlaner, rumpf: rumpf(totp) })).status).toBe(403);
    expect((await anfrage(daten, "/api/modul-berichtigung", { methode: "POST", token: tMa, rumpf: rumpf(totp) })).status).toBe(403);
    const ohneFaktor = await anfrage(daten, "/api/modul-berichtigung", { methode: "POST", token: tOhne, rumpf: rumpf(totp) });
    expect(ohneFaktor.status).toBe(403);
    expect(ohneFaktor.zweifaktor).toBe("einrichten");

    const ok = await anfrage(daten, "/api/modul-berichtigung", { methode: "POST", token: tMit, rumpf: rumpf(totp) });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.ok).toBe(true);

    const replay = await anfrage(daten, "/api/modul-berichtigung", { methode: "POST", token: tMit, rumpf: rumpf(totp) });
    expect(replay.status).toBe(403);

    const geladen = await anfrage(daten, "/api/bestand", { token: tMit });
    expect(geladen.status).toBe(200);
    expect(geladen.bestand.mandanten[0].postenPlan["a1|2027-04-07"]).toBe("po3");
    expect(geladen.bestand.mandanten[0].modulBerichtigungen[0]).toMatchObject({ original: "po1", wert: "po3", aktenzeichen: "DS-2027-10" });

    const spoof = { ...geladen.bestand, mandanten: [{ ...geladen.bestand.mandanten[0], modulBerichtigungen: [] }] };
    const put = await anfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: tMit,
      rumpf: { bestand: spoof, etag: geladen.etag },
    });
    expect(put.status, put.roh).toBe(200);

    const rohBestand = await B.bestandLesen(laden(), raum);
    expect(rohBestand.bestand.mandanten[0].postenPlan["a1|2027-04-07"]).toBe("po1");
    expect(rohBestand.bestand.mandanten[0].modulBerichtigungen).toHaveLength(1);
  });

  it("Oberfläche: ModulBerichtigung zeigt Original/Nachtrag nur mit Feld, Formularprüfung lehnt fehlendes Aktenzeichen/2FA ab", async () => {
    const { ModulBerichtigung, berichtigungRumpf } = await import("../src/komponenten/modul-berichtigung.jsx");
    const m = betriebBasis("m1");
    expect(renderToStaticMarkup(h(ModulBerichtigung, { m, akt: { modulBerichtigen: async () => ({ ok: true }) } }))).toBe("");

    process.env[SCHALTER_MB] = "true";
    const mit = MB.berichtigungAnwenden(m, { modul: "posten", feld: "postenPlan", schluessel: "a1|2027-04-07", wert: "po3", grund: "art16", aktenzeichen: "DS-2027-10" }, { id: "mb-1", jetzt: JETZT, von: "l1" }).mandant;
    const sicht = R.bestandFuerRolle({ version: VERSION, mandanten: [mit] }, { rolle: "leitung", person: "l1", betrieb: 0 }).mandanten[0];
    const html = renderToStaticMarkup(h(ModulBerichtigung, { m: sicht, akt: { modulBerichtigen: async () => ({ ok: true }) } }));
    expect(html).toContain("Berichtigung nach Art. 16 DSGVO");
    expect(html).toContain("Original: po1");
    expect(html).toContain("DS-2027-10");
    expect(html).toContain("Berichtigung speichern");

    expect(berichtigungRumpf(m, { wahl: "posten§postenPlan§a1|2027-04-07", wert: "po3", aktenzeichen: "", code: "123456" }).fehler).toContain("Aktenzeichen");
    expect(berichtigungRumpf(m, { wahl: "posten§postenPlan§a1|2027-04-07", wert: "po3", aktenzeichen: "DS-2027-10", code: "12" }).fehler).toContain("sechs Ziffern");
    expect(berichtigungRumpf(m, { wahl: "posten§postenPlan§a1|2027-04-07", wert: "po3", aktenzeichen: "DS-2027-10", code: "123456" }).rumpf).toMatchObject({ modul: "posten", wert: "po3", grund: "art16" });
  });
});

/* ======================================================================== */
describe("4. governance-gutachten (GOVERNANCE_AN, GUTACHTEN_AN, NACHRICHTENWERKSTATT_AN)", () => {
  it("Handler & Rollennegativfälle für alle drei aktiven Routen", async () => {
    expect([GOVERNANCE_AN, GUTACHTEN_AN, NACHRICHTENWERKSTATT_AN]).toEqual([true, true, true]);
    const raum = "w10b-gov";
    const mAn = betriebBasis("m1", { einstellungen: { ...betriebBasis("m1").einstellungen, kiSteuerung: KI_F18_F5 } });
    const mAus = betriebBasis("m2");
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [mAn, mAus] }, { durch: "Pruefung" });
    const tok = async (rolle, personId, mandantId = "m1", betrieb = 0, extra = {}) => (await sitzungAnlegen({
      bestand: raum, name: rolle, rolle, person: personId, betrieb, mandantId, zweifaktor: true, ...extra,
    }, 3600000)).token;
    const tL = await tok("leitung", "l1");
    const tP = await tok("planer", "p1");
    const tBr = await tok("betriebsrat", "b1");
    const tBrOhne = await tok("betriebsrat", null);
    const tM = await tok("mitarbeiter", "a1");
    const tB = await tok("betreiber", null, null, 0);
    const tAusL = await tok("leitung", "l1", "m2", 1);

    const gov = (req) => governanceBehandeln(req);
    const gutH = (req) => gutachtenBehandeln(req);
    const werkH = (req) => werkstattBehandeln(req);

    expect((await anfrage(gov, "/api/governance")).status).toBe(401);
    for (const tk of [tL, tP, tBr, tBrOhne]) expect((await anfrage(gov, "/api/governance", { token: tk })).status).toBe(200);
    for (const tk of [tM, tB]) expect((await anfrage(gov, "/api/governance", { token: tk })).status).toBe(403);

    expect((await anfrage(gutH, "/api/gutachten/status", { token: tL })).verfuegbar).toBe(true);
    expect((await anfrage(gutH, "/api/gutachten/status", { token: tAusL })).verfuegbar).toBe(false);
    expect((await anfrage(gutH, "/api/gutachten", { methode: "POST", token: tAusL, rumpf: { ym: "2027-05" } })).status).toBe(404);
    for (const tk of [tBr, tBrOhne, tM, tB]) expect((await anfrage(gutH, "/api/gutachten/status", { token: tk })).status).toBe(403);
    const gut = await anfrage(gutH, "/api/gutachten", { methode: "POST", token: tL, rumpf: { ym: "2027-05" } });
    expect(gut.status, gut.roh).toBe(200);
    expect(Array.isArray(gut.konflikte)).toBe(true);

    expect((await anfrage(werkH, "/api/nachrichtenwerkstatt/status", { token: tP })).verfuegbar).toBe(true);
    expect((await anfrage(werkH, "/api/nachrichtenwerkstatt/status", { token: tAusL })).verfuegbar).toBe(false);
    for (const tk of [tBr, tBrOhne, tM, tB]) expect((await anfrage(werkH, "/api/nachrichtenwerkstatt/status", { token: tk })).status).toBe(403);
    const entwurf = await anfrage(werkH, "/api/nachrichtenwerkstatt", {
      methode: "POST", token: tP, rumpf: { vorlage: "freitext", stichworte: "Teamsitzung am Freitag", sprache: "de" },
    });
    expect(entwurf.status, entwurf.roh).toBe(200);
    expect(entwurf.herkunft).toBeTruthy();

    expect((await gutachtenBehandeln(new Request(`http://${WIRT}/api/gutachten/status`), false)).status).toBe(404);
    expect((await werkstattBehandeln(new Request(`http://${WIRT}/api/nachrichtenwerkstatt/status`), false)).status).toBe(404);
  });

  it("Oberfläche & Fehlerzustände: Governance, Gutachten, NachrichtenWerkstatt", async () => {
    const { GovernanceBlaetter } = await import("../src/ansichten/intelligence/Governance.jsx");
    const { gutachtenHolen, GUTACHTEN_UI } = await import("../src/ansichten/intelligence/Gutachten.jsx");
    const { werkstattAusfuehren, WerkstattFormular, WERKSTATT_TEXTE } = await import("../src/ansichten/intelligence/NachrichtenWerkstatt.jsx");
    const { governanceBlaetter } = await import("../server/lib/intelligence/governance.mjs");
    const { kiSteuerungLesen } = await import("../server/lib/ki-steuerung.mjs");
    const { RANGFOLGE } = await import("../server/lib/engine/planer.mjs");

    const blaetter = governanceBlaetter(kiSteuerungLesen({ kiSteuerung: KI_F18_F5 }), "betriebsrat", RANGFOLGE);
    const gHtml = renderToStaticMarkup(h(GovernanceBlaetter, { blaetter }));
    expect(gHtml).toContain("Intelligence: Erklär- und Änderungsblatt");
    expect(gHtml).toContain("Rangfolge des Rechenkerns");

    expect(await gutachtenHolen("2027-05", async () => ({ status: 429, daten: {} }))).toEqual({ ergebnis: null, meldung: GUTACHTEN_UI.zuViele });
    expect(await gutachtenHolen("2027-05", async () => ({ status: 500, daten: {} }))).toEqual({ ergebnis: null, meldung: GUTACHTEN_UI.fehler });
    expect(await gutachtenHolen("2027-05", async () => { throw new Error("Netz"); })).toEqual({ ergebnis: null, meldung: GUTACHTEN_UI.fehler });

    expect(await werkstattAusfuehren(null, async () => ({}))).toEqual({ ergebnis: null, meldung: WERKSTATT_TEXTE.eingabe });
    expect(await werkstattAusfuehren({ vorlage: "freitext" }, async () => ({ status: 400, daten: {} }))).toEqual({ ergebnis: null, meldung: WERKSTATT_TEXTE.eingabe });
    expect(await werkstattAusfuehren({ vorlage: "freitext" }, async () => ({ status: 429, daten: {} }))).toEqual({ ergebnis: null, meldung: WERKSTATT_TEXTE.zuViele });
    expect(await werkstattAusfuehren({ vorlage: "freitext" }, async () => { throw new Error("Netz"); })).toEqual({ ergebnis: null, meldung: WERKSTATT_TEXTE.fehler });

    expect(renderToStaticMarkup(h(WerkstattFormular, {
      rolle: "mitarbeiter", katalog: { vorlagen: [], sprachen: ["de"] }, einheiten: [], dienstarten: [],
      eingaben: { vorlage: "" }, busy: false, meldung: "", ergebnis: null, kopiert: false,
      onEingabe() {}, onLos() {}, onText() {}, onKopieren() {},
    }))).toBe("");
  });
});

/* ======================================================================== */
describe("5. einladungen (Einzellink-Ausstellung & /api/einladung/annehmen)", () => {
  it("Leitung stellt Einladung aus, Beschäftigte löst sie ein und meldet sich an; Zweiteinlösung 410; Leerzeichen-Token 400; Rollennegativfälle 403", async () => {
    const raum = "w10b-einl";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [betriebBasis("m1")] }, { durch: "Pruefung" });
    const lCode = "W10B-EINL-LEIT1";
    await K.kontoSchreiben(laden(), ablageSchluessel(lCode), {
      name: "Leitung", bestand: raum, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", demo: false, angelegt: EIN,
    });
    const tL = (await sitzungAnlegen({ bestand: raum, name: "L1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", konto: ablageSchluessel(lCode) }, 3600000)).token;
    const tP = (await sitzungAnlegen({ bestand: raum, name: "P1", rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" }, 3600000)).token;
    const tM = (await sitzungAnlegen({ bestand: raum, name: "A1", rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" }, 3600000)).token;
    const tDemo = (await sitzungAnlegen({ bestand: raum, name: "D", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", demo: true }, 3600000)).token;

    expect((await anfrage(einladungHandler, "/api/einladung", { methode: "POST", token: tM, rumpf: { personId: "a2", bestaetigung: { zugangscode: lCode } } })).status).toBe(403);
    expect((await anfrage(einladungHandler, "/api/einladung", { methode: "POST", token: tP, rumpf: { personId: "l1", bestaetigung: { zugangscode: lCode } } })).status).toBe(403);
    expect((await anfrage(einladungHandler, "/api/einladung", { methode: "POST", token: tDemo, rumpf: { personId: "a2", bestaetigung: { zugangscode: lCode } } })).status).toBe(403);

    const leer = await anfrage(einladungHandler, "/api/einladung/annehmen", { methode: "POST", rumpf: { einladung: " ".repeat(25) } });
    expect(leer.status).toBe(400);
    const kurzPad = await E.einladungEinloesen(laden(), { einladung: "  kurz  ".padEnd(25, " "), bestandLesen: (r) => B.bestandLesenStreng(laden(), r) });
    expect(kurzPad.ok).toBe(false);
    expect(kurzPad.status).toBe(400);

    const aus = await anfrage(einladungHandler, "/api/einladung", { methode: "POST", token: tL, rumpf: { personId: "a2", bestaetigung: { zugangscode: lCode } } });
    expect(aus.status, aus.roh).toBe(200);
    expect(aus.einladung).toBeTruthy();

    const an = await anfrage(einladungHandler, "/api/einladung/annehmen", { methode: "POST", rumpf: { einladung: ` ${aus.einladung} ` } });
    expect(an.status, an.roh).toBe(200);
    expect(an.zugangscode).toBeTruthy();
    expect(an.rolle).toBe("mitarbeiter");

    const nochmal = await anfrage(einladungHandler, "/api/einladung/annehmen", { methode: "POST", rumpf: { einladung: aus.einladung } });
    expect(nochmal.status).toBe(410);

    const login = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: an.zugangscode } });
    expect(login.status).toBe(200);
    expect((await anfrage(daten, "/api/bestand", { token: login.token })).status).toBe(200);
  });

  it("Oberfläche: Einladungen, EinladungAnnehmen und Link-Extraktion", async () => {
    const { Einladungen, EinladungAnnehmen, einladungAusEingabe, einladungsLink } = await import("../src/ansichten/einladungen.jsx");
    const m = betriebBasis("m1");
    const htmlL = renderToStaticMarkup(h(Einladungen, { sitz: { rolle: "leitung", mandant: m, person: m.personen[0] }, api: {} }));
    expect(htmlL).toContain("Einladung ausstellen");
    expect(htmlL).toContain("Va2 Na2");
    expect(renderToStaticMarkup(h(Einladungen, { sitz: { rolle: "mitarbeiter", mandant: m, person: m.personen[2] }, api: {} }))).toBe("");

    const htmlA = renderToStaticMarkup(h(EinladungAnnehmen, { api: {} }));
    expect(htmlA).toContain("Einladung einlösen");
    const token = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
    expect(einladungAusEingabe(einladungsLink("https://app.example.org", token))).toBe(token);
  });
});

/* ======================================================================== */
describe("6. W9-B Nachtrag: setzeRollenname in betrieb.js", () => {
  it("lässt Einzelzeichen und Leerzeichen beim Tippen zu, begrenzt bei 40 Zeichen und setzt bei nur Leerzeichen zurück", async () => {
    const { aktionenBetrieb } = await import("../src/app/aktionen/betrieb.js");
    const { rollenName } = await import("../src/lib/rollen.js");
    let m = { id: "m1", rollennamen: {} };
    const meldungen = [];
    const akt = aktionenBetrieb({
      mUpd: (fn) => { m = fn(m); },
      melde: (t) => meldungen.push(t),
      ref: { current: { mandanten: [m], session: { mandantId: "m1" } } },
      sitz: { mandant: m, person: { id: "l1", rolle: "leitung" } },
    });

    akt.setzeRollenname("subplaner", "T");
    expect(m.rollennamen.subplaner).toBe("T");
    akt.setzeRollenname("subplaner", "Team ");
    expect(m.rollennamen.subplaner).toBe("Team ");
    expect(rollenName(m, "subplaner")).toBe("Team");
    akt.setzeRollenname("subplaner", "Team Leitung");
    expect(m.rollennamen.subplaner).toBe("Team Leitung");
    expect(meldungen).toEqual([]);

    akt.setzeRollenname("subplaner", "x".repeat(41));
    expect(m.rollennamen.subplaner).toBe("Team Leitung");
    expect(meldungen).toEqual(["Höchstens vierzig Zeichen."]);

    akt.setzeRollenname("subplaner", "   ");
    expect("subplaner" in m.rollennamen).toBe(false);
  });
});
