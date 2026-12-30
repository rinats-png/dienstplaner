/* ==========================================================================
   ISOLIERTE E2E- & REGRESSIONSPRÜFUNG FÜR 3 NNM-IDs (04.04, 63, 68)
   IDs: 04.04 (S-9 Vertragsende), 63 (60-Tage-Pilotkunden), 68 (WR-4 Vier-Augen)

   Rein synthetische Daten, isolierte temporäre Verzeichnisse (CENTRIC_DATEN +
   separates CENTRIC_ZUSTAND), feste Uhr, 0 Mocks zur Sicherheitsumgehung.
   ========================================================================== */
// zeit-ok: feste Uhr (vi.setSystemTime) und explizite Kalendertage für Frist-/TOTP-/DST-Tests.

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 45_000 });

const WIRT = "127.0.0.1:3000";
const BASIS = `http://${WIRT}`;
const T0 = Date.UTC(2027, 2, 10, 10, 0, 10);
const PFEFFER = ["pfeffer", "nnm", "synthetisch", "0123456789abcdef0123456789abcdef"].join("-");
const BT_CODE = "NNMPROBE-BTRB-1001";
const BT_ZIEL = "NNMPROBE-BTRB-1002";
const BT_RAUM = "op-nnmprobe-konsole";
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_BETREIBER_WR4_FREIGABE",
  "CENTRIC_VERTRAGSDATEN",
  "NODE_ENV",
];

let savedEnv;
let wurzel;
let datenDir;
let zustandDir;
let store;
let sitzungenStore;
let datenHandler;
let wr4StatusHandler;
let C;
let K;
let ZF;
let BZF;
let S;
let VS;
let VSA;
let AU;
let RR;
let VLZ;
let TB;
let PS;
let ABR;
let WR4;
let WR4CLI;
let SE;
let SP;
let VertragsdatenKarte;
let Wr4StatusKarte;
let BetreiberSicherungen;
let jetzt = T0;
let ipNr = 0;

function snapEnv() {
  const s = {};
  for (const k of ENV_KEYS) s[k] = process.env[k];
  return s;
}

function restoreEnv(s) {
  for (const k of ENV_KEYS) {
    if (s[k] === undefined) delete process.env[k];
    else process.env[k] = s[k];
  }
}

function setzeUhr(ms) {
  jetzt = ms;
  vi.setSystemTime(ms);
}

function totpCode(b32) {
  return ZF.hotp(ZF.base32Dekodieren(b32), ZF.schrittZu(jetzt));
}

async function aufruf(handler, pfad, { method = "GET", token = null, body = undefined } = {}) {
  ipNr += 1;
  const headers = {
    host: WIRT,
    origin: BASIS,
    "x-forwarded-for": `10.92.${Math.floor(ipNr / 250) % 250}.${(ipNr % 250) + 1}`,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await handler(
    new Request(`${BASIS}${pfad}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    {},
  );
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* kein JSON */ }
  return { status: res.status, headers: res.headers, text, json };
}

beforeAll(async () => {
  savedEnv = snapEnv();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);

  wurzel = await mkdtemp(path.join(tmpdir(), "centric-nnmprobe-"));
  datenDir = path.join(wurzel, "daten");
  zustandDir = path.join(wurzel, "zustand");
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
  process.env.CENTRIC_VERTRAGSDATEN = "true";
  delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE;
  process.env.NODE_ENV = "test";

  const ablage = await import("../server/lib/ablage.mjs");
  store = ablage.getStore({ name: "centric", consistency: "strong" });
  sitzungenStore = ablage.getStore({ name: "centric-sitzungen", consistency: "strong" });
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  wr4StatusHandler = (await import("../server/funktionen/betreiber-wr4-status.mjs")).default;
  C = await import("../server/lib/codes.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZF = await import("../server/lib/betreiber-zweifaktor.mjs");
  S = await import("../server/lib/sitzungen.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  VSA = await import("../server/lib/vertragsstatus-ablage.mjs");
  AU = await import("../server/lib/aufraeumen.mjs");
  RR = await import("../server/lib/regelregister.mjs");
  VLZ = await import("../server/lib/abrechnung/vertrags-lebenszyklus.mjs");
  TB = await import("../server/lib/testbetrieb.mjs");
  PS = await import("../server/lib/paketstand.mjs");
  ABR = await import("../server/funktionen/abrechnung.mjs");
  WR4 = await import("../server/lib/betreiber-wiederherstellung.mjs");
  WR4CLI = await import("../werkzeug/betreiber-wr4.mjs");
  SE = await import("../server/lib/schluesselepoche.mjs");
  SP = await import("../src/speicher.js");
  ({ VertragsdatenKarte } = await import("../src/ansichten/lohnfreigabe-freigaben.jsx"));
  ({ Wr4StatusKarte, BetreiberSicherungen } = await import("../src/ansichten/betreiber-governance.jsx"));

  await K.kontoSchreiben(store, C.ablageSchluessel(BT_CODE), {
    name: "NNMPROBE Betreiber",
    bestand: BT_RAUM,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    demo: false,
  });
  await K.kontoSchreiben(store, C.ablageSchluessel(BT_ZIEL), {
    name: "NNMPROBE Betreiber Ziel",
    bestand: BT_RAUM,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    demo: false,
  });
});

beforeEach(() => {
  process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
  process.env.CENTRIC_VERTRAGSDATEN = "true";
  delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE;
  process.env.NODE_ENV = "test";
});

afterAll(async () => {
  vi.useRealTimers();
  restoreEnv(savedEnv);
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("NNM · ID 04.04 (S-9): Vertragsende ohne Auto-Löschung, Fristen & UI", () => {
  it("hält abgelaufene t-*-Räume mit Vertragsdatensatz und bei unlesbarer Vertragsliste fail-closed fest", async () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(VS.LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);

    const alt = "2026-01-01T00:00:00.000Z";
    const raumMitVertrag = "t-nnmprobe-vertrag";
    const raumOhneVertrag = "t-nnmprobe-frei";
    for (const r of [raumMitVertrag, raumOhneVertrag]) {
      await store.setJSON(`kern:${r}`, {
        version: 9,
        mandanten: [{ id: `m-${r}`, name: r, status: "test", selbstAngelegt: true, laeuftAb: alt, personen: [] }],
      });
      await store.setJSON(`konto:k-${r}`, {
        bestand: r,
        rolle: "leitung",
        selbstAngelegt: true,
        laeuftAb: alt,
      });
    }
    const v0 = VS.vertragAnlegen({
      raum: raumMitVertrag,
      mandantId: `m-${raumMitVertrag}`,
      heute: "2026-01-10",
      durch: "nnmprobe",
      startStatus: "testbetrieb",
    });
    expect(v0.ok).toBe(true);
    const v1 = VS.statusWechseln(v0.vertrag, { nach: "aktiv", am: "2026-01-15", heute: "2026-01-15", durch: "nnmprobe", vertragsbeginn: "2026-01-15", vermerk: "Start Test" });
    const v2 = VS.statusWechseln(v1.vertrag, { nach: "gekuendigt", am: "2026-09-01", heute: "2026-09-01", durch: "nnmprobe", vertragsendeAm: "2026-11-30", vermerk: "Kuendigung Ende November" });
    const v3 = VS.statusWechseln(v2.vertrag, { nach: "vertragsende", am: "2026-12-01", heute: "2026-12-02", durch: "nnmprobe", vermerk: "Vertragsende erreicht" });
    expect(v3.ok).toBe(true);
    await VSA.vertragSchreiben(store, v3.vertrag);

    // Reine Funktion: Raum mit Vertrag bleibt, Raum ohne Vertrag wird gewählt; unvollständige Vertragsliste stoppt alles
    const kerne = [
      { raum: raumMitVertrag, kern: await store.get(`kern:${raumMitVertrag}`, { type: "json" }) },
      { raum: raumOhneVertrag, kern: await store.get(`kern:${raumOhneVertrag}`, { type: "json" }) },
    ];
    const konten = [
      await store.get(`konto:k-${raumMitVertrag}`, { type: "json" }),
      await store.get(`konto:k-${raumOhneVertrag}`, { type: "json" }),
    ];
    expect(AU.zuLoeschendeTestraeume(kerne, jetzt, { konten, vertragsraeume: [raumMitVertrag] })).toEqual([raumOhneVertrag]);
    expect(AU.zuLoeschendeTestraeume(kerne, jetzt, { konten, vertraegeUnvollstaendig: true })).toEqual([]);

    // Echter Aufräumlauf: Raum mit Vertrag bleibt erhalten, freier abgelaufener Testraum wird entfernt
    const erg = await AU.testbetriebeAufraeumen(store, sitzungenStore, { jetzt: new Date(jetzt) });
    expect(erg.geloescht).toContain(raumOhneVertrag);
    expect(erg.geloescht).not.toContain(raumMitVertrag);
    expect(await store.get(`kern:${raumMitVertrag}`, { type: "json" })).toBeTruthy();
    expect(await store.get(`kern:${raumOhneVertrag}`, { type: "json" })).toBeNull();

    // Unlesbare Vertragsliste im Lauf -> fail-closed: nichts löschen
    await store.setJSON("kern:t-nnmprobe-liste", {
      version: 9,
      mandanten: [{ id: "m-l", name: "Liste", status: "test", selbstAngelegt: true, laeuftAb: alt, personen: [] }],
    });
    await store.setJSON("konto:k-t-nnmprobe-liste", { bestand: "t-nnmprobe-liste", rolle: "leitung", selbstAngelegt: true, laeuftAb: alt });
    const fehlerStore = {
      get: (...a) => store.get(...a),
      setJSON: (...a) => store.setJSON(...a),
      setJSONWennNeu: (...a) => store.setJSONWennNeu(...a),
      delete: (...a) => store.delete(...a),
      list: async (opt) => (opt && opt.prefix === "vertrag:" ? Promise.reject(new Error("LIST_FAIL")) : store.list(opt)),
    };
    const ergFehler = await AU.testbetriebeAufraeumen(fehlerStore, sitzungenStore, { jetzt: new Date(jetzt + 1000) });
    expect(ergFehler.geloescht).not.toContain("t-nnmprobe-liste");
    expect(ergFehler.fehler.some((f) => String(f.grund).includes("Vertragsliste nicht lesbar"))).toBe(true);
    expect(await store.get("kern:t-nnmprobe-liste", { type: "json" })).toBeTruthy();
  });

  it("liefert auf POST /api/vertrag-aendern sofort fristen & S-9-Folge und rendert Export-/Statushinweise in VertragsdatenKarte", async () => {
    const raum = "r-nnmprobe-s9";
    const mandantId = "m-nnmprobe-s9";
    await store.setJSON(`kern:${raum}`, { version: 9, mandanten: [{ id: mandantId, name: "S9 Test", personen: [] }] });

    const beg = await aufruf(datenHandler, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_CODE, zweifaktorAktion: "beginnen" },
    });
    expect(beg.status).toBe(200);
    const best = await aufruf(datenHandler, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_CODE, zweifaktorAktion: "bestaetigen", zweifaktor: totpCode(beg.json.geheimnis) },
    });
    expect(best.status).toBe(200);
    const btSecret = beg.json.geheimnis;
    setzeUhr(jetzt + 31_000);
    const login = await aufruf(datenHandler, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_CODE, zweifaktor: totpCode(btSecret) },
    });
    expect(login.status).toBe(200);
    const btTok = login.json.token;

    const wechsel = async (body) => {
      setzeUhr(jetzt + 31_000);
      return aufruf(datenHandler, "/api/vertrag-aendern", {
        method: "POST",
        token: btTok,
        body: { raum, mandantId, ...body, zweifaktor: totpCode(btSecret) },
      });
    };

    expect((await wechsel({ aktion: "anlegen", startStatus: "testbetrieb" })).status).toBe(200);
    expect((await wechsel({ aktion: "wechseln", nach: "aktiv", am: "2027-03-10", vertragsbeginn: "2027-03-10", vermerk: "Aktivierung S9 Test" })).status).toBe(200);
    const gek = await wechsel({ aktion: "wechseln", nach: "gekuendigt", am: "2027-03-10", vertragsendeAm: "2027-03-10", vermerk: "Kuendigung zum Stichtag" });
    expect(gek.status).toBe(200);
    expect(gek.json.folge).toEqual({ loeschung: false, hinweis: VS.FRIST_S9_HINWEIS });
    expect(gek.json.fristen).toMatchObject({ lage: "export_vorgesehen" });

    const ende = await wechsel({ aktion: "wechseln", nach: "vertragsende", am: "2027-03-10", vermerk: "Vertragsende erreicht" });
    expect(ende.status).toBe(200);
    expect(ende.json.folge.loeschung).toBe(false);
    expect(ende.json.fristen).toBeTruthy();

    // UI-SSR: entwurf / pausiert zeigen gültige Folgestatus (nicht fälschlich „Abgeschlossen“); vertragsende zeigt S-9-Exporthinweis
    const liste = { vertraege: [{ raum, mandantId, status: "vertragsende" }], unlesbar: 0 };
    const htmlEntwurf = renderToStaticMarkup(h(VertragsdatenKarte, { vorgabe: liste, detailVorgabe: { raum, mandantId, status: "entwurf", historie: [] } }));
    expect(htmlEntwurf).toContain("Testbetrieb</option>");
    expect(htmlEntwurf).not.toContain("Abgeschlossen; kein weiterer Übergang.");

    const htmlPausiert = renderToStaticMarkup(h(VertragsdatenKarte, { vorgabe: liste, detailVorgabe: { raum, mandantId, status: "pausiert", historie: [] } }));
    expect(htmlPausiert).toContain("Aktiv</option>");
    expect(htmlPausiert).toContain("Gekündigt</option>");
    expect(htmlPausiert).not.toContain("Abgeschlossen; kein weiterer Übergang.");

    const htmlEnde = renderToStaticMarkup(h(VertragsdatenKarte, {
      vorgabe: liste,
      detailVorgabe: { raum, mandantId, status: "vertragsende", historie: ende.json.vertrag.historie, fristen: ende.json.fristen },
    }));
    expect(htmlEnde).toContain("data-s9-hinweis");
    expect(htmlEnde).toContain("Datenexport über die Betriebsleitung sichern");
    expect(htmlEnde).toContain("Abwicklung</option>");
  });
});

describe("NNM · ID 63: 60-Tage-Pilotkundenverwaltung (Ablauf, Umwandlung, Doppelaktivierung, DST)", () => {
  const NACHWEIS = {
    art: "angebot_bestaetigung",
    referenz: "ANG-NNMPROBE-001",
    bestaetigtAm: "2027-01-10",
    bestaetigtDurch: "betriebsleitung-nnmprobe",
    vermerk: "Synthetische Bestätigung",
  };
  const POS = [
    { id: "p-grund", art: "grundtarif", bezeichnung: "Pro Tarif", menge: 1, einzelpreisCent: 19900, intervall: "monatlich" },
    { id: "p-ki", art: "addon_wiederkehrend", bezeichnung: "KI Assist", menge: 1, einzelpreisCent: 4900, intervall: "monatlich", rabattfaehig: false, phasenBefreit: true },
  ];

  it("rechnet DST-Wechsel (CET/CEST) und Schaltjahr 2028 taggenau ab und blockt stille Umwandlung trotz Grundlage", () => {
    // 2027-03-27T23:30:00Z = 2027-03-28 00:30 CET (Frühjahrs-DST-Tag in Berlin)
    expect(VLZ.zuBerlinTag("2027-03-27T23:30:00Z")).toBe("2027-03-28");
    // 2027-10-30T22:30:00Z = 2027-10-31 00:30 CEST (Herbst-DST-Tag in Berlin)
    expect(VLZ.zuBerlinTag("2027-10-30T22:30:00Z")).toBe("2027-10-31");
    // 2027-10-31T23:30:00Z = 2027-11-01 00:30 CET
    expect(VLZ.zuBerlinTag("2027-10-31T23:30:00Z")).toBe("2027-11-01");

    // Schaltjahr 2028: Start 2028-01-01 -> Tag 60 = 2028-02-29, Tag 61 = 2028-03-01
    expect(TB.testphaseTagAusDatum("2028-01-01", "2028-02-29")).toBe(60);
    expect(TB.testphaseTagAusDatum("2028-01-01", "2028-03-01")).toBe(61);
    expect(TB.testphaseZustand({ istPilot: true, startDatum: "2028-01-01", stichtag: "2028-02-29" })).toMatchObject({ aktiv: true, abgelaufen: false, restTage: 0 });
    expect(TB.testphaseZustand({ istPilot: true, startDatum: "2028-01-01", stichtag: "2028-03-01" })).toMatchObject({ aktiv: false, abgelaufen: true, automatischeUmwandlung: false });

    // Vertrag mit Pilotphase + bereits hinterlegter vertraglicheGrundlage (wie nach Angebotsübernahme):
    // An Tag 61 OHNE pilot_umwandlung darf abrechnungErlaubt NICHT still auf true kippen!
    const p = VLZ.vertragsLebenszyklusAnlegen({
      raum: "r-nnmprobe-pilot",
      mandantId: "m-nnmprobe-pilot",
      vertragsId: "vt-nnmprobe-pilot-1",
      erstelltAm: "2027-02-01",
      gueltigAb: "2027-02-01",
      durch: "betreiber-1",
      tarifId: "pro",
      positionen: POS,
      phase: { modus: "pilot", startDatum: "2027-02-01" },
      startStatus: "testbetrieb",
      vertraglicheGrundlage: NACHWEIS,
    });
    expect(p.ok).toBe(true);
    // 2027-02-01 + 59 = 2027-04-01 (Tag 60, quert Sommerzeitumstellung 2027-03-28!)
    const tag60 = VLZ.vertragStandAm(p.lebenszyklus, "2027-04-01");
    expect(tag60.phaseStatus).toMatchObject({ aktiv: true, tagNr: 60, restTage: 0, endDatum: "2027-04-01" });
    const tag61 = VLZ.vertragStandAm(p.lebenszyklus, "2027-04-02");
    expect(tag61.phaseStatus).toMatchObject({ aktiv: false, abgelaufen: true, automatischeUmwandlung: false });
    expect(tag61.abrechnungErlaubt).toBe(false);

    // Zukünftige pilot_umwandlung sperrt zweite pilot_umwandlung (409 UEBERGANG)
    const umw1 = VLZ.vertragsAenderungPlanen(p.lebenszyklus, {
      heute: "2027-03-20",
      gueltigAb: "2027-04-02",
      durch: "betreiber-1",
      grund: "pilot_umwandlung",
      vertraglicheGrundlage: NACHWEIS,
    });
    expect(umw1.ok).toBe(true);
    expect(VLZ.vertragStandAm(umw1.lebenszyklus, "2027-04-02").abrechnungErlaubt).toBe(true);

    const umwDoppelt = VLZ.vertragsAenderungPlanen(umw1.lebenszyklus, {
      heute: "2027-03-21",
      gueltigAb: "2027-04-10",
      durch: "betreiber-1",
      grund: "pilot_umwandlung",
      vertraglicheGrundlage: NACHWEIS,
    });
    expect(umwDoppelt).toMatchObject({ ok: false, status: 409, code: "UEBERGANG" });

    // Stille Verlängerung über aenderung.phase wird fail-closed abgewiesen (422 PHASE_NICHT_AENDERBAR)
    const verlBad = VLZ.vertragsAenderungPlanen(p.lebenszyklus, {
      heute: "2027-03-20",
      gueltigAb: "2027-04-02",
      durch: "betreiber-1",
      grund: "verlaengerung",
      phase: { modus: "pilot", startDatum: "2027-04-02" },
    });
    expect(verlBad).toMatchObject({ ok: false, status: 422, code: "PHASE_NICHT_AENDERBAR" });

    // Clock-Skew-Schutz in pilotNachServerregel: bis >= seit
    const skewed = PS.pilotNachServerregel({}, { pilot: { seit: "2027-05-10", von: "op", grund: "Pilot" } }, "2027-05-01");
    expect(skewed.pilotHistorie).toEqual([{ seit: "2027-05-10", bis: "2027-05-10", von: "op", grund: "Pilot" }]);
  });

  it("verhindert in POST /api/abrechnung/vertraege sowohl Doppel-vertragsId als auch zweite Pilotphase", async () => {
    const baueReq = (body) => new Request(`${BASIS}/api/abrechnung/vertraege`, {
      method: "POST",
      headers: { host: WIRT, origin: BASIS, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const deps = {
      store,
      jetztIso: "2027-03-10T10:00:00.000Z",
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", konto: "k-nnmprobe-betreiber", zweifaktor: true } }),
      sitzungBeendenFn: async () => {},
      merkmalAusFn: () => "merkmal-nnmprobe",
      betreiberPflichtFn: () => true,
      faktorPruefFn: async () => ({ aktiv: true }),
      bremseFn: async () => ({ frei: true, wartet: 0 }),
      herkunftFn: (req) => req.headers.get("origin") === BASIS,
      protokollFn: async () => {},
    };

    const erst = await ABR.abrechnungBehandeln(baueReq({
      vertrag: {
        raum: "r-nnmprobe-api",
        mandantId: "m-nnmprobe-api",
        vertragsId: "vt-nnmprobe-api-1",
        gueltigAb: "2027-03-10",
        tarifId: "pro",
        positionen: POS,
        phase: { modus: "pilot", startDatum: "2027-03-10" },
      },
    }), deps);
    expect(erst.status).toBe(201);

    // Gleiche vertragsId -> 409 VERTRAG_VORHANDEN (kein Überschreiben!)
    const dupId = await ABR.abrechnungBehandeln(baueReq({
      vertrag: {
        raum: "r-nnmprobe-api",
        mandantId: "m-nnmprobe-api",
        vertragsId: "vt-nnmprobe-api-1",
        gueltigAb: "2027-03-10",
        tarifId: "enterprise",
        positionen: POS,
      },
    }), deps);
    expect(dupId.status).toBe(409);
    expect((await dupId.json()).code).toBe("VERTRAG_VORHANDEN");

    // Andere vertragsId, derselbe Betrieb, zweite Pilotphase -> 409 PILOT_BEREITS_AKTIVIERT
    const dupPilot = await ABR.abrechnungBehandeln(baueReq({
      vertrag: {
        raum: "r-nnmprobe-api",
        mandantId: "m-nnmprobe-api",
        vertragsId: "vt-nnmprobe-api-2",
        gueltigAb: "2027-06-01",
        tarifId: "pro",
        positionen: POS,
        phase: { modus: "pilot", startDatum: "2027-06-01" },
      },
    }), deps);
    expect(dupPilot.status).toBe(409);
    expect((await dupPilot.json()).code).toBe("PILOT_BEREITS_AKTIVIERT");
  });
});

describe("NNM · ID 68 (WR-4): CLI + API + UI + Epochen-Invalidierung + Fail-Closed", () => {
  it("bleibt ohne CENTRIC_BETREIBER_WR4_FREIGABE=1 vollständig gesperrt und durchläuft CLI/API/Reset/UI isoliert", async () => {
    const btSitz = await S.sitzungAnlegen({
      bestand: BT_RAUM,
      name: "NNMPROBE WR4 Probe",
      rolle: "betreiber",
      person: null,
      betrieb: 0,
      mandantId: null,
      konto: C.ablageSchluessel(BT_CODE),
      zweifaktor: true,
    }, 60 * 60_000);

    // 1. Default AUS (unset / "0"): API inaktiv, CLI + Lib fail-closed
    const sAus = await aufruf(wr4StatusHandler, "/api/betreiber/wr4/status", { token: btSitz.token });
    expect(sAus.status).toBe(200);
    expect(sAus.json).toMatchObject({ ok: true, aktiv: false, schalterAn: false, stand: "inaktiv", vertrauenspersonen: 0 });
    expect(WR4.wr4SchalterAn({})).toBe(false);
    expect(WR4.wr4SchalterAn({ CENTRIC_BETREIBER_WR4_FREIGABE: "0" })).toBe(false);
    const cliAus = await WR4CLI.ausfuehren(["vertrauensperson-setzen", "--person", "vp-1", "--zugang", "z-1", "--faktor", "f-1", "--verfahren", "persoenlich", "--hinterlegt-von", "admin-1"], {
      ...process.env,
      CENTRIC_BETREIBER_WR4_FREIGABE: "0",
    });
    expect(cliAus.ok).toBe(false);
    expect(cliAus.text).toContain("CENTRIC_BETREIBER_WR4_FREIGABE");

    // 2. UI SSR (fail-closed ohne 2FA + saubere Anzeige mit 2FA, 0 Secrets)
    expect(renderToStaticMarkup(h(Wr4StatusKarte, { sitz: { rolle: "betreiber", zweifaktor: false }, vorgabeDaten: sAus.json }))).toBe("");
    const uiHtml = renderToStaticMarkup(h(BetreiberSicherungen, {
      sitz: { rolle: "betreiber", zweifaktor: true },
      vorgabeDaten: { meldungen: {} },
      vorgabeProtokoll: null,
      vorgabeWr4: sAus.json,
    }));
    expect(uiHtml).toContain("data-wr4-status");
    expect(uiHtml).toContain("Optionaler zusätzlicher Schutz");
    expect(uiHtml).toContain("keine zweite Person erforderlich");
    expect(uiHtml).toContain("werkzeug/betreiber-wr4.mjs");
    expect(uiHtml).toContain("werkzeug/betreiber-2fa-zuruecksetzen.mjs");
    expect(uiHtml).toContain("kein Solo-Reset");
    expect(uiHtml).toContain("Schalter: AUS");
    expect(uiHtml).toContain("inaktiv");
    expect(uiHtml).not.toContain(PFEFFER);

    // 3. Client-Wrapper wr4StatusLesen() (ok + fail-closed 503)
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify(sAus.json), { status: 200, headers: { "content-type": "application/json" } }));
    try {
      expect(await SP.wr4StatusLesen()).toMatchObject({ stand: "inaktiv", aktiv: false });
      globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ ok: false, stand: "fehler", buchOk: false, fehler: "Vorgangsbuch nicht lesbar" }), { status: 503, headers: { "content-type": "application/json" } }));
      await expect(SP.wr4StatusLesen()).rejects.toThrow();
    } finally {
      globalThis.fetch = origFetch;
    }

    // 4. Vollständiger Durchlauf mit Schalter=1 + Epochen-Invalidierung
    process.env.CENTRIC_BETREIBER_WR4_FREIGABE = "1";
    const zielS = C.ablageSchluessel(BT_ZIEL);
    const beg = await aufruf(datenHandler, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_ZIEL, zweifaktorAktion: "beginnen" },
    });
    const best = await aufruf(datenHandler, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_ZIEL, zweifaktorAktion: "bestaetigen", zweifaktor: totpCode(beg.json.geheimnis) },
    });
    expect(best.status).toBe(200);
    setzeUhr(jetzt + 31_000);
    const zielLogin = await aufruf(datenHandler, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_ZIEL, zweifaktor: totpCode(beg.json.geheimnis) },
    });
    expect(zielLogin.status).toBe(200);

    const faktorId = BZF.betreiberZweifaktorId(zielS);
    const stVor = await ZF.zweifaktorStand(store, faktorId);
    const traeger = { id: faktorId, personId: `betreiber:${zielS}`, zugangKennung: zielS, faktorKennung: stVor.faktorKennung };

    const vp = await WR4.wr4VertrauenspersonHinterlegen({
      store,
      personId: "vp-nnmprobe-01",
      zugangKennung: "vp-z-nnmprobe-01",
      faktorId: "vp-f-nnmprobe-01",
      verifikationsArt: "hardware_token",
      hinterlegtVon: "admin-nnmprobe-01",
      traeger,
      ms: jetzt,
      env: process.env,
      verz: zustandDir,
    });
    expect(vp.ok).toBe(true);

    // Epoche anlegen, Fall ohne Epochenbindung (Legacy/Tamper) unter NODE_ENV=production einlegen -> Status-API muss ihn als invalidiert (0 offen) zählen!
    await writeFile(path.join(zustandDir, SE.EPOCHE_DATEI), JSON.stringify({ epoche: "a".repeat(32), bindung: "b".repeat(32) }), { mode: 0o600 });
    await chmod(path.join(zustandDir, SE.EPOCHE_DATEI), 0o600);
    const legacyFallId = WR4.wr4FallKennungNeu();
    await store.setJSON(`betreiber-wr4:fall:${legacyFallId}`, {
      v: 1,
      fallId: legacyFallId,
      traeger,
      stand: "offen",
      eroeffnetMs: jetzt,
      bisMs: jetzt + WR4.WR4_ANTRAG_FRIST_MS,
      epoche: null,
      epocheGebunden: false,
      freigabe: null,
      token: null,
    });
    process.env.NODE_ENV = "production";
    try {
      const nachLegacy = await aufruf(wr4StatusHandler, "/api/betreiber/wr4/status", { token: btSitz.token });
      expect(nachLegacy.status).toBe(200);
      expect(nachLegacy.json).toMatchObject({ ok: true, aktiv: true, stand: "aktiv", offeneFaelle: 0, freigegebeneFaelle: 0 });
    } finally {
      process.env.NODE_ENV = "test";
      await store.delete(`betreiber-wr4:fall:${legacyFallId}`);
      await rm(path.join(zustandDir, SE.EPOCHE_DATEI), { force: true });
    }

    // Regulärer Fall -> Freigabe -> Reset -> Sitzung weg -> Replay gesperrt
    setzeUhr(jetzt + 1000);
    const fall = await WR4.wr4FallEroeffnen({ store, traeger, ms: jetzt, env: process.env, verz: zustandDir });
    expect(fall.ok).toBe(true);
    setzeUhr(jetzt + 1000);
    const frei = await WR4.wr4FallFreigeben({
      store,
      fallId: fall.fallId,
      vpId: vp.id,
      bestaetigung: {
        personId: "vp-nnmprobe-01",
        zugangKennung: "vp-z-nnmprobe-01",
        faktorId: "vp-f-nnmprobe-01",
        verfahren: "hardware_token",
        aktenzeichen: "AZ-NNMPROBE-001",
      },
      ms: jetzt,
      env: process.env,
      verz: zustandDir,
    });
    expect(frei.ok).toBe(true);
    const mitFrei = await aufruf(wr4StatusHandler, "/api/betreiber/wr4/status", { token: btSitz.token });
    expect(mitFrei.json.freigegebeneFaelle).toBe(1);
    expect(mitFrei.text).not.toContain(fall.fallId);
    expect(mitFrei.text).not.toContain(frei.token);

    setzeUhr(jetzt + 1000);
    const reset = await BZF.betreiberZweifaktorZuruecksetzen({
      store,
      code: BT_ZIEL,
      wiederherstellungFallId: fall.fallId,
      wiederherstellungToken: frei.token,
      jetztMs: jetzt,
      env: process.env,
      verz: zustandDir,
    });
    expect(reset.ok).toBe(true);
    expect(await S.sitzungLesen(new Request(`${BASIS}/api/bestand`, { headers: { authorization: `Bearer ${zielLogin.token}` } }))).toBeNull();

    const replay = await BZF.betreiberZweifaktorZuruecksetzen({
      store,
      code: BT_ZIEL,
      wiederherstellungFallId: fall.fallId,
      wiederherstellungToken: frei.token,
      jetztMs: jetzt,
      env: process.env,
      verz: zustandDir,
    });
    expect(replay.ok).toBe(false);
  });
});
