/* ==========================================================================
   P0-PB33 — Persistiertes `istNeukunde`, Bestandskundenabgrenzung,
   Preisverwaltung-Wachstumsschutz (inkl. W-P09 Review-P2s) & BetreiberTarife
   ========================================================================== */
// zeit-ok: feste Systemzeit (vi.useFakeTimers, nur Date) für deterministische Stichtags-, Cache- und Frischeprüfungen.

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm, chmod } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { getStore } from "../server/lib/ablage.mjs";
import { bestandSchreiben, bestandLesenStreng } from "../server/lib/bestand.mjs";
import { sitzungAnlegen } from "../server/lib/sitzungen.mjs";
import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  NEUKUNDE_FELD,
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSION_BE02,
  PREISVERSION_FELDER,
  neukundenStatusBestimmen,
  preisCacheInvalidieren,
  preisfelderAusGespeichert,
  preisfelderNeu,
  preisversion,
} from "../server/lib/preise.mjs";
import {
  PREISVERWALTUNG_AKTIV_KEY,
  PREISVERWALTUNG_HISTORIE_KEY,
  PREISVERWALTUNG_VERSIONEN_KEY,
  VERBOTENE_SNAPSHOT_SCHLUESSEL,
  mandantNeukundeSetzen,
  oeffentlichenSnapshotErstellen,
  preisverwaltungHistoriePruefen,
} from "../server/lib/preisverwaltung.mjs";
import { preisverwaltungBehandeln } from "../server/funktionen/preisverwaltung.mjs";
import { VOLL_BETRIEB, VOLL_BETRIEB_WEG, bestandSicht, bestandSichtBetreiber } from "../server/lib/sicht.mjs";
import { BetreiberTarife } from "../src/ansichten/betreiber-tarife.jsx";
import { LIVE_ZAHLUNG_FREIGEGEBEN, BUCHUNG_AKTIV } from "../server/lib/zahlungsadapter.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../server/lib/sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN } from "../server/lib/regelregister.mjs";

const BASIS = "https://centric-pb33.test";
const JETZT = "2027-01-15T10:00:00.000Z";
const HEUTE = "2027-01-15";
const SYNTH_PFEFFER = `synth-pb33-${"0".repeat(32)}`;
const RAUM = "r-pb33-haupt";
const RAUM_FREMD = "r-pb33-fremd";
const ENV_KEYS = ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "NODE_ENV"];

let savedEnv;
let datenDir;
let zustandDir;
let store;
let ipNr = 0;

function personenListe(anzahl) {
  const out = [
    {
      id: "lt",
      vorname: "Lena",
      nachname: "Leitung",
      name: "Lena Leitung",
      rolle: "leitung",
      status: "aktiv",
      einheit: "e1",
      zugehoerigkeit: [{ einheitId: "e1", ab: "2026-01-01" }],
      eintritt: "2026-01-01",
    },
  ];
  for (let i = 1; i < anzahl; i++) {
    out.push({
      id: `ma-${i}`,
      vorname: "Test",
      nachname: `Person ${i}`,
      name: `Test Person ${i}`,
      rolle: "mitarbeiter",
      status: "aktiv",
      einheit: "e1",
      zugehoerigkeit: [{ einheitId: "e1", ab: "2026-01-01" }],
      eintritt: "2026-01-01",
    });
  }
  return out;
}

function musterMandant(id, name, extra = {}, personenAnzahl = 2) {
  return {
    id,
    name,
    status: "aktiv",
    tarif: "corporate",
    preisversion: PREISVERSION_BE02,
    standorte: [{ id: "s1", name: "Standort 1" }],
    einheiten: [{ id: "e1", name: "Team 1", standortId: "s1" }],
    dienstarten: [{ id: "F", kuerzel: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    personen: personenListe(personenAnzahl),
    plaene: {},
    freigaben: {},
    ...extra,
  };
}

async function callApi(pfad, { methode = "GET", token = null, rumpf = undefined, deps = {} } = {}) {
  ipNr += 1;
  const headers = {
    origin: BASIS,
    "sec-fetch-site": "same-origin",
    "x-forwarded-for": `10.33.${Math.floor(ipNr / 250) % 250}.${(ipNr % 250) + 1}`,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (rumpf !== undefined) headers["content-type"] = "application/json";
  const res = await preisverwaltungBehandeln(new Request(`${BASIS}${pfad}`, {
    method: methode,
    headers,
    ...(rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}),
  }), {
    store,
    heute: HEUTE,
    jetzt: JETZT,
    ...deps,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, text, json };
}

beforeAll(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));

  datenDir = await mkdtemp(path.join(tmpdir(), "centric-p0-pb33-daten-"));
  zustandDir = await mkdtemp(path.join(tmpdir(), "centric-p0-pb33-zustand-"));
  await chmod(datenDir, 0o700);
  await chmod(zustandDir, 0o700);

  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
  process.env.NODE_ENV = "test";
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  store = getStore("centric");

  await bestandSchreiben(store, RAUM, {
    version: 1,
    mandanten: [
      musterMandant("m-neu-501", "Neu GmbH", { istNeukunde: true, seit: "2027-01-05" }, 501),
      musterMandant("m-bestand-501", "Bestand GmbH", { istNeukunde: false, preisversion: PREISVERSION_1219, seit: "2026-10-01" }, 501),
      musterMandant("m-legacy-alt", "Legacy Alt GmbH", { preisversion: PREISVERSION_1219 }, 501),
      musterMandant("m-ungueltig-tarif", "Fallback Tarif GmbH", { istNeukunde: false, tarif: "unbekannt_alt" }, 2),
    ],
  }, { durch: "test-seed" });

  await bestandSchreiben(store, RAUM_FREMD, {
    version: 1,
    mandanten: [
      musterMandant("m-fremd", "Fremd GmbH", { istNeukunde: true }, 2),
    ],
  }, { durch: "test-seed" });
});

afterEach(() => {
  preisCacheInvalidieren();
});

afterAll(async () => {
  preisCacheInvalidieren();
  vi.useRealTimers();
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  await rm(datenDir, { recursive: true, force: true });
  await rm(zustandDir, { recursive: true, force: true });
});

describe("P0-PB33 — Harte Produktivsperren unverändert geschlossen", () => {
  it("lässt alle harten Rechts- und Zahlungssperren geschlossen", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
  });
});

describe("P0-PB33 — neukundenStatusBestimmen, Serverfelder, Sichtbarkeit & Snapshot-Schutz", () => {
  it("bevorzugt persistiertes boolesches istNeukunde und ignoriert nicht-boolesche Werte", () => {
    const mTrue = { istNeukunde: true, seit: "2020-01-01", preisversion: ALTE_PREISVERSION, preisversionZustimmungen: [{ von: "x" }] };
    const snapVor = JSON.stringify(mTrue);
    expect(neukundenStatusBestimmen(mTrue, "2027-01-01")).toEqual({
      istNeukunde: true,
      quelle: "persistiert",
      altbestand: false,
      begruendung: "istNeukunde_true",
      stichtag: "2027-01-01",
    });
    expect(JSON.stringify(mTrue)).toBe(snapVor);

    expect(neukundenStatusBestimmen({ istNeukunde: false, seit: "2027-02-01" }, "2027-01-01")).toMatchObject({
      istNeukunde: false,
      quelle: "persistiert",
      altbestand: false,
      begruendung: "istNeukunde_false",
    });

    expect(neukundenStatusBestimmen({ istNeukunde: "true" }, "2027-01-01")).toMatchObject({
      istNeukunde: false,
      quelle: "altbestand_abgeleitet",
      altbestand: true,
      begruendung: "ohne_historische_angaben_bestandsschutz",
    });
  });

  it("leitet Altbestände deterministisch und bestandsschutzsicher ohne Mutation ab", () => {
    expect(neukundenStatusBestimmen({ preisversion: PREISVERSION_1219 }, "2026-12-24")).toMatchObject({
      istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "preisversion_vor_stichtag",
    });
    expect(neukundenStatusBestimmen({ preisversion: PREISVERSION_BE02, preisversionZustimmungen: [{ von: "B", datum: "2026-12-20", von_version: PREISVERSION_1219, zu_version: PREISVERSION_BE02 }] }, "2026-12-24")).toMatchObject({
      istNeukunde: false, altbestand: true, begruendung: "preisversion_zustimmungen",
    });
    expect(neukundenStatusBestimmen({ preisversion: PREISVERSION_BE02, tarifVerlauf: [{ ab: "2027-01" }] }, "2026-12-24")).toMatchObject({
      istNeukunde: false, altbestand: true, begruendung: "tarifverlauf_vorhanden",
    });
    expect(neukundenStatusBestimmen({ seit: "2026-11" }, "2026-12-24")).toMatchObject({
      istNeukunde: false, altbestand: true, begruendung: "seit_vor_stichtag",
    });
    expect(neukundenStatusBestimmen({ seit: "2026-12-20T08:00:00.000Z" }, "2026-12-24")).toMatchObject({
      istNeukunde: false, altbestand: true, begruendung: "seit_vor_stichtag",
    });
    expect(neukundenStatusBestimmen({ seit: "2027-01-01", preisversion: "unbekannt" }, "2026-12-24")).toMatchObject({
      istNeukunde: false, altbestand: true, begruendung: "preisversion_unbekannt_bestandsschutz",
    });
    expect(neukundenStatusBestimmen({ seit: "2027-01-01" }, "2026-12-24")).toMatchObject({
      istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "preisversion_fehlt_bestandsschutz",
    });
    expect(neukundenStatusBestimmen({ seit: "2027-01-01", preisversion: null }, "2026-12-24")).toMatchObject({
      istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "preisversion_fehlt_bestandsschutz",
    });
    expect(neukundenStatusBestimmen({ seit: "2027-01-01", preisversion: PREISVERSION_BE02 }, "2026-12-24")).toMatchObject({
      istNeukunde: true, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "seit_ab_stichtag",
    });
    expect(neukundenStatusBestimmen({}, "2026-12-24")).toMatchObject({
      istNeukunde: false, altbestand: true, begruendung: "ohne_historische_angaben_bestandsschutz",
    });
    expect(neukundenStatusBestimmen(null, "2026-12-24")).toMatchObject({
      istNeukunde: false, altbestand: true, begruendung: "kein_mandant",
    });
    expect(neukundenStatusBestimmen({ seit: "2027-01-01" }, "2026-02-30")).toMatchObject({
      istNeukunde: false, altbestand: true, begruendung: "stichtag_ungueltig", stichtag: null,
    });
  });

  it("schützt istNeukunde als Serverfeld, in VOLL_BETRIEB_WEG, in bestandSicht und gegen Snapshot-Leaks", () => {
    expect(PREISVERSION_FELDER).toContain(NEUKUNDE_FELD);
    expect(preisfelderNeu({ id: "m-neu", istNeukunde: false, tarifVerlauf: [{ ab: "2026-01" }] })).toMatchObject({
      preisversion: AKTUELLE_PREISVERSION,
      preisversionZustimmungen: [],
      istNeukunde: true,
    });
    expect(preisfelderAusGespeichert({ istNeukunde: true }, { id: "m1", istNeukunde: false }).istNeukunde).toBe(true);
    expect(preisfelderAusGespeichert({ istNeukunde: false }, { id: "m1", istNeukunde: true }).istNeukunde).toBe(false);
    expect(preisfelderAusGespeichert({}, { id: "m1", istNeukunde: true })).not.toHaveProperty("istNeukunde");

    expect(VOLL_BETRIEB_WEG).toContain("istNeukunde");
    expect(VOLL_BETRIEB).not.toContain("istNeukunde");
    const sichtMa = bestandSicht({ mandanten: [musterMandant("m1", "A", { istNeukunde: true })] }, { rolle: "mitarbeiter", betrieb: 0, person: "ma-1" });
    expect(JSON.stringify(sichtMa)).not.toContain("istNeukunde");

    expect(VERBOTENE_SNAPSHOT_SCHLUESSEL.has("istNeukunde")).toBe(true);
    const basis = preisversion(PREISVERSION_BE02);
    const snapOhneLeak = oeffentlichenSnapshotErstellen({ ...basis, istNeukunde: true });
    expect(snapOhneLeak).not.toHaveProperty("istNeukunde");
    expect(JSON.stringify(snapOhneLeak)).not.toContain("istNeukunde");
    expect(() => oeffentlichenSnapshotErstellen({
      ...basis,
      testbetrieb: { ...(basis.testbetrieb || {}), istNeukunde: true },
    })).toThrow(/istNeukunde/);
  });
});

describe("P0-PB33 — Preisverwaltung HTTP (wachstumsschutz, uebersicht, auswirkung, override + W-P09 P2s)", () => {
  const faktorOk = async () => ({ aktiv: true });
  const btToken = async () => (await sitzungAnlegen({
    bestand: RAUM, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, einheit: null, zweifaktor: true, konto: "bt-pb33",
  }, 3600_000)).token;
  const ltToken = async (raum, mandantId, betrieb = 0) => (await sitzungAnlegen({
    bestand: raum, name: "Lena Leitung", rolle: "leitung", person: "lt", betrieb, mandantId, einheit: "e1", zweifaktor: true,
  }, 3600_000)).token;

  it("liefert istNeukunde in uebersicht & auswirkung und lädt dynamische Preisversionen in wachstumsschutz (W-P09 P2 #1 & #2)", async () => {
    const bt = await btToken();
    const ltNeu = await ltToken(RAUM, "m-neu-501", 0);
    const ltAlt = await ltToken(RAUM, "m-legacy-alt", 2);
    const ltFallback = await ltToken(RAUM, "m-ungueltig-tarif", 3);

    const ov = await callApi("/api/preisverwaltung/uebersicht", { token: bt });
    expect(ov.status).toBe(200);
    const mNeu = ov.json.mandanten.find((m) => m.id === "m-neu-501");
    const mBestand = ov.json.mandanten.find((m) => m.id === "m-bestand-501");
    const mLegacy = ov.json.mandanten.find((m) => m.id === "m-legacy-alt");
    expect(mNeu).toMatchObject({ istNeukunde: true, neukundenStatus: { quelle: "persistiert", altbestand: false } });
    expect(mBestand).toMatchObject({ istNeukunde: false, neukundenStatus: { quelle: "persistiert", altbestand: false } });
    expect(mLegacy).toMatchObject({ istNeukunde: false, neukundenStatus: { quelle: "altbestand_abgeleitet", altbestand: true } });

    const ausw = await callApi("/api/preisverwaltung/versionen/auswirkung", {
      methode: "POST",
      token: bt,
      rumpf: { versionId: PREISVERSION_2027 },
    });
    expect(ausw.status).toBe(200);
    expect(ausw.json.auswirkung.neukundenAnzahl).toBeGreaterThanOrEqual(1);
    expect(ausw.json.auswirkung.bestandskundenAnzahl).toBeGreaterThanOrEqual(3);
    expect(ausw.json.auswirkung.altbestandAbgeleitetAnzahl).toBeGreaterThanOrEqual(1);
    expect(ausw.json.auswirkung.hinweis).toContain("Keine automatische Änderung");

    // Dynamische Preisversion nur im Store ablegen und Cache leeren -> wachstumsschutz muss sie laden (W-P09 P2 #1)
    const dynId = "2027-01-10";
    const dynBasis = JSON.parse(JSON.stringify(preisversion(PREISVERSION_BE02)));
    dynBasis.id = dynId;
    dynBasis.gueltigAb = dynId;
    dynBasis.tarife = dynBasis.tarife.map((t) => (t.id === "corporate" ? { ...t, maxMitarbeiter: 500, wachstumsschutzMaxMitarbeiter: 550 } : t));
    await store.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, {
      [dynId]: { id: dynId, status: "aktiv", gueltigAb: dynId, daten: dynBasis },
    });
    await store.setJSON(PREISVERWALTUNG_AKTIV_KEY, { versionId: dynId, geplant: [] });
    preisCacheInvalidieren();

    // Neukunde > 500 MA -> individual_erforderlich; Legacy/Bestandskunde > 500 MA -> kein individual_erforderlich
    const wsNeu = await callApi("/api/preisverwaltung/wachstumsschutz", { token: ltNeu });
    expect(wsNeu.status).toBe(200);
    expect(wsNeu.json.eintraege[0].bewertung.status).toBe("individual_erforderlich");
    expect(wsNeu.json.eintraege[0]).not.toHaveProperty("istNeukunde");
    expect(wsNeu.json.eintraege[0]).not.toHaveProperty("neukundenStatus");

    const wsAlt = await callApi("/api/preisverwaltung/wachstumsschutz", { token: ltAlt });
    expect(wsAlt.status, wsAlt.text).toBe(200);
    expect(wsAlt.json.eintraege[0].bewertung.status).not.toBe("individual_erforderlich");

    // W-P09 P2 #2: Top-level tarif stimmt mit bewertung.tarifId überein ("basis" statt "unbekannt_alt")
    const wsFallback = await callApi("/api/preisverwaltung/wachstumsschutz", { token: ltFallback });
    expect(wsFallback.status).toBe(200);
    expect(wsFallback.json.eintraege[0].tarif).toBe("basis");
    expect(wsFallback.json.eintraege[0].bewertung.tarifId).toBe("basis");

    const wsBt = await callApi("/api/preisverwaltung/wachstumsschutz", { token: bt });
    expect(wsBt.status).toBe(200);
    const btFallback = wsBt.json.eintraege.find((e) => e.mandantId === "m-ungueltig-tarif");
    expect(btFallback.tarif).toBe("basis");
    expect(btFallback.bewertung.tarifId).toBe("basis");
    expect(wsBt.json.eintraege.find((e) => e.mandantId === "m-neu-501").istNeukunde).toBe(true);
    expect(wsBt.json.eintraege.find((e) => e.mandantId === "m-legacy-alt").neukundenStatus.altbestand).toBe(true);

    // Aufräumen der dynamischen Version für nachfolgende Tests
    await store.delete(PREISVERWALTUNG_VERSIONEN_KEY);
    await store.delete(PREISVERWALTUNG_AKTIV_KEY);
    preisCacheInvalidieren();
  });

  it("erlaubt Betreiber-Update von istNeukunde nur mit 2FA, Validierung & Audit-Kette (fail-closed)", async () => {
    const bt = await btToken();
    const lt = await ltToken(RAUM, "m-neu-501");

    expect((await callApi("/api/preisverwaltung/wachstumsschutz/override", {
      methode: "POST",
      token: lt,
      rumpf: { raum: RAUM, mandantId: "m-neu-501", istNeukunde: false, begruendung: "Verboten" },
    })).status).toBe(403);

    expect((await callApi("/api/preisverwaltung/wachstumsschutz/override", {
      methode: "POST",
      token: bt,
      rumpf: { raum: RAUM, mandantId: "m-neu-501", istNeukunde: "false", begruendung: "Falscher Typ" },
      deps: { betreiberFaktorFrischFn: faktorOk },
    })).status).toBe(422);

    expect((await callApi("/api/preisverwaltung/wachstumsschutz/override", {
      methode: "POST",
      token: bt,
      rumpf: { raum: RAUM, mandantId: "m-neu-501", begruendung: "Weder override noch istNeukunde" },
      deps: { betreiberFaktorFrischFn: faktorOk },
    })).status).toBe(422);

    // Ohne 2FA-Einrichtung fail-closed 403
    expect((await callApi("/api/preisverwaltung/wachstumsschutz/override", {
      methode: "POST",
      token: bt,
      rumpf: { raum: RAUM, mandantId: "m-neu-501", istNeukunde: false, begruendung: "Ohne 2FA" },
      deps: { betreiberFaktorFrischFn: async () => ({ aktiv: false }) },
    })).status).toBe(403);

    // Korrupte Override-Historie blockiert vor jeder Mutation von mandant.istNeukunde
    await store.setJSON(`preisverwaltung:wachstumsschutz:${RAUM}:m-neu-501`, { historie: "kaputt" });
    const atomarFail = await callApi("/api/preisverwaltung/wachstumsschutz/override", {
      methode: "POST",
      token: bt,
      rumpf: {
        raum: RAUM,
        mandantId: "m-neu-501",
        istNeukunde: false,
        override: { tage: 90 },
        begruendung: "Atomarer Abbruch",
      },
      deps: { betreiberFaktorFrischFn: faktorOk },
    });
    expect(atomarFail.status, atomarFail.text).toBe(500);
    expect((await bestandLesenStreng(store, RAUM)).bestand.mandanten.find((m) => m.id === "m-neu-501").istNeukunde).toBe(true);
    await store.delete(`preisverwaltung:wachstumsschutz:${RAUM}:m-neu-501`);

    // Erfolgreiche Umstellung mit 2FA + Audit-Kette
    const okRes = await callApi("/api/preisverwaltung/wachstumsschutz/override", {
      methode: "POST",
      token: bt,
      rumpf: {
        raum: RAUM,
        mandantId: "m-neu-501",
        istNeukunde: false,
        begruendung: "Bestandskunde manuell bestaetigt",
      },
      deps: { betreiberFaktorFrischFn: faktorOk },
    });
    expect(okRes.status, okRes.text).toBe(200);
    expect(okRes.json).toMatchObject({ ok: true, istNeukunde: false, neukundenStatus: { quelle: "persistiert", altbestand: false } });
    expect((await bestandLesenStreng(store, RAUM)).bestand.mandanten.find((m) => m.id === "m-neu-501").istNeukunde).toBe(false);

    const hist = await store.get(PREISVERWALTUNG_HISTORIE_KEY, { type: "json" });
    expect(preisverwaltungHistoriePruefen(hist).ok).toBe(true);
    expect(hist.some((e) => e.ereignis === "mandant_neukunde_gesetzt" && e.mandantId === "m-neu-501")).toBe(true);

    // Beschädigte Audit-Kette -> mandantNeukundeSetzen bricht fail-closed ab ohne Bestand zu ändern
    const histBackup = JSON.parse(JSON.stringify(hist));
    await store.setJSON(PREISVERWALTUNG_HISTORIE_KEY, [{ ereignis: "kaputt", hash: "0".repeat(64) }]);
    await expect(mandantNeukundeSetzen(store, {
      raum: RAUM,
      mandantId: "m-neu-501",
      istNeukunde: true,
      begruendung: "Darf nicht schreiben",
      sitzung: { rolle: "betreiber", konto: "bt-pb33" },
      faktorPruefFn: faktorOk,
    })).rejects.toThrow(/Audit-Kette/);
    expect((await bestandLesenStreng(store, RAUM)).bestand.mandanten.find((m) => m.id === "m-neu-501").istNeukunde).toBe(false);
    await store.setJSON(PREISVERWALTUNG_HISTORIE_KEY, histBackup);

    // P2 #2: mandantNeukundeSetzen fail-closed bei !faktor || faktor.aktiv !== true
    for (const ergFaktor of [null, undefined, {}, { aktiv: false }]) {
      const fRes = await mandantNeukundeSetzen(store, {
        raum: RAUM,
        mandantId: "m-neu-501",
        istNeukunde: true,
        begruendung: "2FA fehlt",
        sitzung: { rolle: "betreiber", konto: "bt-pb33" },
        faktorPruefFn: async () => ergFaktor,
      });
      expect(fRes).toMatchObject({ ok: false, status: 403, code: "ZWEIFAKTOR_ERFORDERLICH" });
    }

    // P2 #2: 500-Zeichen-Limit in Audit-Begründung + parallele Direktaufrufe ohne Hashketten-Bruch
    const langeBegr = "B".repeat(350);
    const [p1, p2] = await Promise.all([
      mandantNeukundeSetzen(store, {
        raum: RAUM,
        mandantId: "m-neu-501",
        istNeukunde: true,
        begruendung: langeBegr,
        sitzung: { rolle: "betreiber", konto: "bt-pb33" },
        faktorPruefFn: faktorOk,
      }),
      mandantNeukundeSetzen(store, {
        raum: RAUM,
        mandantId: "m-bestand-501",
        istNeukunde: false,
        begruendung: "Paralleltest",
        sitzung: { rolle: "betreiber", konto: "bt-pb33" },
        faktorPruefFn: faktorOk,
      }),
    ]);
    expect(p1.ok && p2.ok).toBe(true);
    const histNachParallel = await store.get(PREISVERWALTUNG_HISTORIE_KEY, { type: "json" });
    expect(preisverwaltungHistoriePruefen(histNachParallel).ok).toBe(true);
    const langerEintrag = histNachParallel.find((e) => e.ereignis === "mandant_neukunde_gesetzt" && e.begruendung === langeBegr);
    expect(langerEintrag).toBeTruthy();

    // P2 #2: Rollback-Fehler nach Audit-Fehler wirft AggregateError
    const rollbackFailStore = {
      get: (...args) => store.get(...args),
      getWithMetadata: (...args) => store.getWithMetadata(...args),
      delete: (...args) => store.delete(...args),
      list: (...args) => store.list(...args),
      async setJSON(key, val, opts) {
        if (key === PREISVERWALTUNG_HISTORIE_KEY) throw new Error("audit-schreibfehler");
        if (key.includes(RAUM) && Array.isArray(val && val.mandanten)
          && val.mandanten.find((m) => m && m.id === "m-neu-501")?.istNeukunde === true) {
          throw new Error("rollback-schreibfehler");
        }
        return store.setJSON(key, val, opts);
      },
    };
    await expect(mandantNeukundeSetzen(rollbackFailStore, {
      raum: RAUM,
      mandantId: "m-neu-501",
      istNeukunde: false,
      begruendung: "Rollback-Test",
      sitzung: { rolle: "betreiber", konto: "bt-pb33" },
      faktorPruefFn: faktorOk,
    })).rejects.toBeInstanceOf(AggregateError);
    // Zustand im echten Store sauber zurücksetzen für folgenden HTTP-Test
    await mandantNeukundeSetzen(store, {
      raum: RAUM,
      mandantId: "m-neu-501",
      istNeukunde: true,
      begruendung: "Reset nach Rollback-Test",
      sitzung: { rolle: "betreiber", konto: "bt-pb33" },
      faktorPruefFn: faktorOk,
    });

    // Atomarer Dual-Write: Fehler in store.setJSON(wsKey, neu) -> 503 ohne Teilcommit von istNeukunde
    const wsKeyZiel = `preisverwaltung:wachstumsschutz:${RAUM}:m-neu-501`;
    const teilStore = {
      get: (...args) => store.get(...args),
      getWithMetadata: (...args) => store.getWithMetadata(...args),
      delete: (...args) => store.delete(...args),
      list: (...args) => store.list(...args),
      async setJSON(key, val, opts) {
        if (key === wsKeyZiel) throw new Error("ws-schreibfehler");
        return store.setJSON(key, val, opts);
      },
    };
    const teilRes = await callApi("/api/preisverwaltung/wachstumsschutz/override", {
      methode: "POST",
      token: bt,
      rumpf: {
        raum: RAUM,
        mandantId: "m-neu-501",
        istNeukunde: false,
        override: { tage: 80 },
        begruendung: "Teilfehler-Pruefung",
      },
      deps: { store: teilStore, betreiberFaktorFrischFn: faktorOk },
    });
    expect(teilRes.status, teilRes.text).toBe(503);
    expect(teilRes.json).toMatchObject({
      code: "WACHSTUMSSCHUTZ_NICHT_GESPEICHERT",
    });
    expect((await bestandLesenStreng(store, RAUM)).bestand.mandanten.find((m) => m.id === "m-neu-501").istNeukunde).toBe(true);
    expect(await store.get(wsKeyZiel, { type: "json" })).toBeNull();

    // Rollback von wsKey bei fehlgeschlagenem mandantNeukundeSetzen (Audit-Fehler)
    const auditFailStore = {
      get: (...args) => store.get(...args),
      getWithMetadata: (...args) => store.getWithMetadata(...args),
      delete: (...args) => store.delete(...args),
      list: (...args) => store.list(...args),
      async setJSON(key, val, opts) {
        if (key === PREISVERWALTUNG_HISTORIE_KEY) throw new Error("audit-schreibfehler-dual");
        return store.setJSON(key, val, opts);
      },
    };
    const rbRes = await callApi("/api/preisverwaltung/wachstumsschutz/override", {
      methode: "POST",
      token: bt,
      rumpf: {
        raum: RAUM,
        mandantId: "m-neu-501",
        istNeukunde: false,
        override: { tage: 80 },
        begruendung: "Rollback-Dual-Pruefung",
      },
      deps: { store: auditFailStore, betreiberFaktorFrischFn: faktorOk },
    });
    expect(rbRes.status, rbRes.text).toBe(500);
    expect((await bestandLesenStreng(store, RAUM)).bestand.mandanten.find((m) => m.id === "m-neu-501").istNeukunde).toBe(true);
    expect(await store.get(wsKeyZiel, { type: "json" })).toBeNull();
  });
});

describe("P0-PB33 — BetreiberTarife Anzeige (Crystal 1.5, null-safe)", () => {
  it("behält persistiertes istNeukunde durch bestandSichtBetreiber und zeigt Stichtag konsistent", () => {
    const rohDb = {
      version: 9,
      stichtag: "2027-02-01",
      mandanten: [
        musterMandant("m-bt-neu", "Persistiert Neu GmbH", { istNeukunde: true, seit: "2026-01-01", preisversion: PREISVERSION_1219 }),
      ],
    };
    const betreiberDb = bestandSichtBetreiber(rohDb);
    expect(betreiberDb.mandanten[0].istNeukunde).toBe(true);
    const html = renderToStaticMarkup(h(BetreiberTarife, { db: { ...betreiberDb, stichtag: "2027-02-01" } }));
    expect(html).toContain("Kundenstatus &amp; Bestandsschutz (Stichtag 2027-02-01)");
    expect(html).toContain("Persistiert Neu GmbH");
    expect(html).toContain("Neukunde");
    expect(html).toContain("persistiert");
    expect(html).toContain(`Altbestand abgeleitet: <strong`);
    expect(html).not.toContain(">Altbestand abgeleitet</span>");

    const htmlUngueltig = renderToStaticMarkup(h(BetreiberTarife, { db: { ...betreiberDb, stichtag: "2026-02-30" } }));
    expect(htmlUngueltig).not.toContain("2026-02-30");
    expect(htmlUngueltig).toContain(`Kundenstatus &amp; Bestandsschutz (Stichtag ${PREISVERSION_BE02})`);
  });

  it("zeigt Neukunde, Bestandskunde, Altbestand-Hinweis, Tarif/Preisversion ohne Hex-Farben", () => {
    const html = renderToStaticMarkup(h(BetreiberTarife, {
      db: {
        stichtag: "2026-12-24",
        mandanten: [
          null,
          { id: "m1", name: "Neu Klinik", istNeukunde: true, tarif: "pro", preisversion: PREISVERSION_BE02 },
          { id: "m2", name: "Alt Pflege", istNeukunde: false, tarif: "basis", preisversion: PREISVERSION_1219 },
          { id: "m3", name: "Legacy Sicherheit", tarif: "enterprise", preisversion: PREISVERSION_1219 },
        ],
      },
    }));
    expect(html).toContain("Kundenstatus &amp; Bestandsschutz");
    expect(html).toContain("Neu Klinik");
    expect(html).toContain("Neukunde");
    expect(html).toContain("Alt Pflege");
    expect(html).toContain("Bestandskunde");
    expect(html).toContain("Legacy Sicherheit");
    expect(html).toContain("Altbestand abgeleitet");
    expect(html).toContain("persistiert");
    expect(html).toContain(`Preisversion: ${PREISVERSION_1219}`);
    const quelle = readFileSync(path.resolve("src/ansichten/betreiber-tarife.jsx"), "utf8");
    expect(quelle).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(quelle).not.toMatch(/\brgba?\(/i);
  });

  it("rendert leer/ungültig ohne Fehler", () => {
    for (const db of [null, undefined, {}, { mandanten: "ungueltig" }, { mandanten: [] }]) {
      const html = renderToStaticMarkup(h(BetreiberTarife, { db }));
      expect(html).toContain("Keine Mandanten im aktuellen Stand.");
    }
  });
});
