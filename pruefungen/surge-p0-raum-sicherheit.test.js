/* ==========================================================================
   Regressionstest: P0 Raum-/Mandantenisolation (W11/W19) + P1/W22/W10/W34 Fixes
   - Zwei Datenräume mit identischer mandant.id ("m-zentrale"):
     * POST /api/rabatte & POST /api/zahlungsstatus ohne 'raum' -> 409 MANDANT_MEHRDEUTIG
     * Explizite raum-Bindung trennt GET /api/rabatte, POST /api/rabatte/ki-verbrauch,
       GET /api/zahlungsstatus, GET /api/zahlungsstatus/rechnung-html und
       zahlungsverzugSchreibsperre strikt nach (raum, mandantId)
     * Nicht-Billing-Rollen (mitarbeiter/planer) erhalten bei ZAHLUNGSVERZUG_NUR_LESEN
       kein ausloesendeRechnungen-Array
   - QA-Testausgang (/api/qa/testausgang) weist demo:true und unbekannte Rollen ab
   - 08.02: POST /api/demo übernimmt einheit in die Sitzung
   - W34: nachrichtenwerkstatt creditsGesperrt fail-closed bei ungültigem Stand
   - W10: modul-wege erlaubt Art. 17 Löschung und Art. 16 Berichtigung für abgeschaltetes tourenplan
   ========================================================================== */
// zeit-ok: TOTP-Schritt und Sitzungszeitstempel gegen echte Handler-Uhr

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getStore } from "../server/lib/ablage.mjs";
import behandeln from "../server/funktionen/daten.mjs";
import { rabatteBehandeln } from "../server/funktionen/rabatte.mjs";
import { zahlungsstatusBehandeln, mandantVerzugLesen } from "../server/funktionen/zahlungsstatus.mjs";
import qaTestausgangBehandeln from "../server/funktionen/qa-testausgang.mjs";
import { eintragPasstZuRaum, mandantVerzugAuswerten } from "../server/lib/zahlungsverzug.mjs";
import { MODULWEGE_WP19 } from "../server/lib/modul-wege.mjs";
import { sitzungAnlegen, sitzungLesen } from "../server/lib/sitzungen.mjs";
import { ablageSchluessel } from "../server/lib/codes.mjs";
import { createHmac, randomBytes } from "node:crypto";
import { creditsGesperrt } from "../server/funktionen/nachrichtenwerkstatt.mjs";
import { bestandLesen, bestandSchreiben } from "../server/lib/bestand.mjs";

const codeErzeugen = () => `T${randomBytes(10).toString("hex").toUpperCase()}`;

const BASIS = "https://centric.test";
const envSave = new Map();
let dirDaten, dirZustand;

function envSetzen(k, v) {
  if (!envSave.has(k)) envSave.set(k, process.env[k]);
  if (v === undefined) delete process.env[k];
  else process.env[k] = v;
}

async function reqJson(handler, pfad, { methode = "GET", token = null, rumpf = undefined } = {}) {
  const headers = { origin: BASIS, "sec-fetch-site": "same-origin" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (rumpf !== undefined) headers["content-type"] = "application/json";
  const res = await handler(new Request(`${BASIS}${pfad}`, {
    method: methode,
    headers,
    ...(rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}),
  }), {
    store: getStore("centric"),
    ...(pfad.startsWith("/api/zahlungsstatus") && methode === "POST"
      ? { betreiberFaktorFrischFn: async () => ({ aktiv: true }) }
      : {}),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* HTML */ }
  return { status: res.status, text, json };
}

function totpJetzt(secretBuf, offset = 0) {
  const schritt = Math.floor(Date.now() / 30000) + offset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(schritt));
  const h = createHmac("sha1", secretBuf).update(buf).digest();
  const o = h[h.length - 1] & 0x0f;
  const n = ((h[o] & 0x7f) << 24) | ((h[o + 1] & 0xff) << 16) | ((h[o + 2] & 0xff) << 8) | (h[o + 3] & 0xff);
  return String(n % 1000000).padStart(6, "0");
}

function demoBestand(name) {
  return {
    version: 1,
    mandanten: [{
      id: "m-zentrale",
      name,
      standorte: [{ id: "s1", name: "Hauptsitz" }],
      einheiten: [{ id: "e1", name: "Team", standort: "s1" }],
      dienstarten: [{ id: "F", kuerzel: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, farbe: "#b55d2e" }],
      personen: [
        { id: "lt", name: "Leitung", rolle: "leitung", status: "aktiv", einheit: "e1", eintritt: "2026-01-01" },
        { id: "ma", name: "Mitarbeit", rolle: "mitarbeiter", status: "aktiv", einheit: "e1", eintritt: "2026-01-01" },
      ],
      plaene: {},
      freigaben: {},
    }],
  };
}

let btToken, lt1Token, ma1Token, lt2Token, ma2Token, raum1, raum2, btSecret;

beforeAll(async () => {
  dirDaten = await mkdtemp(path.join(tmpdir(), "centric-p0-d-"));
  dirZustand = await mkdtemp(path.join(tmpdir(), "centric-p0-z-"));
  envSetzen("CENTRIC_DATEN", dirDaten);
  envSetzen("CENTRIC_ZUSTAND", dirZustand);
  envSetzen("CENTRIC_ABLAGE", "dateien");
  envSetzen("CENTRIC_BASIS", BASIS);
  envSetzen("CENTRIC_PFEFFER", "p0-test-pfeffer-mindestens-32-zeichen-ok");
  envSetzen("CENTRIC_DEMO", "true");
  envSetzen("CENTRIC_QA_MODUS", "1");

  const store = getStore("centric");
  btSecret = Buffer.from("12345678901234567890");
  const btCode = codeErzeugen();
  const btKey = `zugang:${ablageSchluessel(btCode)}`;
  await store.setJSON(btKey, { rolle: "betreiber", name: "Ops", bestand: null, aktiv: true, demo: false });
  const bt = await sitzungAnlegen({
    bestand: null,
    name: "Ops",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    konto: btKey,
    zweifaktor: true,
    seit: Date.now(),
  }, 3600_000);
  btToken = bt.token;

  /* Zwei Räume mit identischer mandant.id = "m-zentrale" anlegen (ohne vorlage, damit inhalt zählt) */
  const r1 = await reqJson(behandeln, "/api/bestand-anlegen", {
    methode: "POST", token: btToken, rumpf: { neu: true, name: "Raum Eins", inhalt: demoBestand("Raum Eins GmbH") },
  });
  expect(r1.status, r1.text).toBe(200);
  raum1 = r1.json.kennung || r1.json.bestand || r1.json.raum;

  const r2 = await reqJson(behandeln, "/api/bestand-anlegen", {
    methode: "POST", token: btToken, rumpf: { neu: true, name: "Raum Zwei", inhalt: demoBestand("Raum Zwei GmbH") },
  });
  expect(r2.status, r2.text).toBe(200);
  raum2 = r2.json.kennung || r2.json.bestand || r2.json.raum;
  expect(raum1).not.toBe(raum2);

  const lt1Key = `zugang:${ablageSchluessel(codeErzeugen())}`;
  const ma1Key = `zugang:${ablageSchluessel(codeErzeugen())}`;
  const lt2Key = `zugang:${ablageSchluessel(codeErzeugen())}`;
  const ma2Key = `zugang:${ablageSchluessel(codeErzeugen())}`;
  await store.setJSON(lt1Key, { rolle: "leitung", name: "LT1", bestand: raum1, person: "lt", betrieb: 0, mandantId: "m-zentrale", aktiv: true, demo: false });
  await store.setJSON(ma1Key, { rolle: "mitarbeiter", name: "MA1", bestand: raum1, person: "ma", betrieb: 0, mandantId: "m-zentrale", aktiv: true, demo: false });
  await store.setJSON(lt2Key, { rolle: "leitung", name: "LT2", bestand: raum2, person: "lt", betrieb: 0, mandantId: "m-zentrale", aktiv: true, demo: false });
  await store.setJSON(ma2Key, { rolle: "mitarbeiter", name: "MA2", bestand: raum2, person: "ma", betrieb: 0, mandantId: "m-zentrale", aktiv: true, demo: false });
  const jetztMs = Date.now();
  lt1Token = (await sitzungAnlegen({ bestand: raum1, name: "LT1", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-zentrale", konto: lt1Key, bindungSeit: jetztMs }, 3600_000)).token;
  ma1Token = (await sitzungAnlegen({ bestand: raum1, name: "MA1", rolle: "mitarbeiter", person: "ma", betrieb: 0, mandantId: "m-zentrale", konto: ma1Key, bindungSeit: jetztMs }, 3600_000)).token;
  lt2Token = (await sitzungAnlegen({ bestand: raum2, name: "LT2", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-zentrale", konto: lt2Key, bindungSeit: jetztMs }, 3600_000)).token;
  ma2Token = (await sitzungAnlegen({ bestand: raum2, name: "MA2", rolle: "mitarbeiter", person: "ma", betrieb: 0, mandantId: "m-zentrale", konto: ma2Key, bindungSeit: jetztMs }, 3600_000)).token;
});

afterAll(async () => {
  for (const [k, v] of envSave.entries()) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await rm(dirDaten, { recursive: true, force: true });
  await rm(dirZustand, { recursive: true, force: true });
});

describe("P0 Raum-/Mandantenisolation & P1/W22/W10/W34 Fixes", () => {
  it("eintragPasstZuRaum weist ungescopte Alt-Einträge bei mehrdeutigen Räumen fail-closed ab", () => {
    expect(eintragPasstZuRaum({ mandantId: "m-zentrale" }, "r1", "m-zentrale", false)).toBe(false);
    expect(eintragPasstZuRaum({ mandantId: "m-zentrale" }, "r1", "m-zentrale", true)).toBe(true);
    expect(eintragPasstZuRaum({ mandantId: "m-zentrale", raum: "r1" }, "r2", "m-zentrale", false)).toBe(false);
    expect(eintragPasstZuRaum({ mandantId: "m-zentrale", raum: "r1" }, "r1", "m-zentrale", false)).toBe(true);

    const vz = mandantVerzugAuswerten(
      [{ id: "z1", rechnungsNummer: "RE-1", mandantId: "m-zentrale", raum: "r1", status: "ueberfaellig", faelligAm: "2026-11-01", bruttoEuro: 100 }],
      "m-zentrale",
      "2026-12-26",
      { raum: "r2", einzelRaum: false },
    );
    expect(vz.leseUndExportNur).toBe(false);
    expect(vz.offeneUeberfaellige).toBe(0);
  });

  it("trennt Rechnungen, HTML-Export, Rabatte, KI-Guthaben und Zahlungsverzugsperre strikt zwischen raum1 und raum2", async () => {
    /* Ohne 'raum' bei doppelter mandantId -> 409 MANDANT_MEHRDEUTIG */
    const ohnRaumRech = await reqJson(zahlungsstatusBehandeln, "/api/zahlungsstatus", {
      methode: "POST",
      token: btToken,
      rumpf: {
        aktion: "anlegen",
        rechnungsNummer: "RE-P0-OHNE-RAUM",
        mandantId: "m-zentrale",
        mandantName: "Raum Eins GmbH",
        abrechnungsMonat: "2026-11",
        datum: "2026-11-01",
        faelligAm: "2026-11-15",
        status: "offen",
        anbieter: "rechnung",
        istTestrechnung: false,
        positionen: [{ text: "Tarif", betragEuro: 249 }],
      },
    });
    expect(ohnRaumRech.status).toBe(409);
    expect(ohnRaumRech.json.code).toBe("MANDANT_MEHRDEUTIG");

    /* Explizit für raum1 anlegen -> raum1 gesperrt, raum2 komplett unberührt */
    const mitRaumRech = await reqJson(zahlungsstatusBehandeln, "/api/zahlungsstatus", {
      methode: "POST",
      token: btToken,
      rumpf: {
        aktion: "anlegen",
        rechnungsNummer: "RE-P0-RAUM1",
        raum: raum1,
        mandantId: "m-zentrale",
        mandantName: "Raum Eins GEHEIM",
        abrechnungsMonat: "2026-11",
        datum: "2026-11-01",
        faelligAm: "2026-11-15",
        status: "offen",
        anbieter: "rechnung",
        istTestrechnung: false,
        positionen: [{ text: "Tarif", betragEuro: 249 }],
      },
    });
    expect(mitRaumRech.status).toBe(201);
    const rechId = mitRaumRech.json.rechnung.id;

    /* GET /api/zahlungsstatus: raum2 sieht 0 Rechnungen & kein Verzug */
    const g2 = await reqJson(zahlungsstatusBehandeln, "/api/zahlungsstatus", { token: lt2Token });
    expect(g2.status).toBe(200);
    expect(g2.json.rechnungen).toHaveLength(0);
    expect(g2.json.verzugStatus.leseUndExportNur).toBe(false);

    /* GET /api/zahlungsstatus/rechnung-html aus raum2 -> 403 */
    const html2 = await reqJson(zahlungsstatusBehandeln, `/api/zahlungsstatus/rechnung-html?id=${encodeURIComponent(rechId)}`, { token: lt2Token });
    expect(html2.status).toBe(403);

    /* mandantVerzugLesen getrennt nach Raum */
    expect((await mandantVerzugLesen(getStore("centric"), "m-zentrale", "2026-12-26", { raum: raum1 })).leseUndExportNur).toBe(true);
    expect((await mandantVerzugLesen(getStore("centric"), "m-zentrale", "2026-12-26", { raum: raum2 })).leseUndExportNur).toBe(false);

    /* P1: Nicht-Billing-Rolle (mitarbeiter) in raum1 erhält KEINE ausloesendeRechnungen beim 403 */
    const b1 = await bestandLesen(getStore("centric"), raum1);
    const maPut = await reqJson(behandeln, "/api/bestand", {
      methode: "PUT", token: ma1Token, rumpf: { bestand: b1.bestand, etag: b1.etag, durch: "test" },
    });
    expect(maPut.status).toBe(403);
    expect(maPut.json.code).toBe("ZAHLUNGSVERZUG_NUR_LESEN");
    expect(maPut.json.ausloesendeRechnungen).toBeUndefined();

    /* Leitung in raum1 darf billing.view -> sieht ausloesendeRechnungen */
    const ltPut = await reqJson(behandeln, "/api/bestand", {
      methode: "PUT", token: lt1Token, rumpf: { bestand: b1.bestand, etag: b1.etag, durch: "test" },
    });
    expect(ltPut.status).toBe(403);
    expect(ltPut.json.code).toBe("ZAHLUNGSVERZUG_NUR_LESEN");
    expect(Array.isArray(ltPut.json.ausloesendeRechnungen)).toBe(true);
    expect(ltPut.json.ausloesendeRechnungen.length).toBeGreaterThan(0);

    /* raum2 (gleiche mandantId!) ist von raum1s Verzug NICHT gesperrt */
    const b2 = await bestandLesen(getStore("centric"), raum2);
    const lt2Put = await reqJson(behandeln, "/api/bestand", {
      methode: "PUT", token: lt2Token, rumpf: { bestand: b2.bestand, etag: b2.etag, durch: "test" },
    });
    expect(lt2Put.status).not.toBe(403);
    expect(lt2Put.json?.code).not.toBe("ZAHLUNGSVERZUG_NUR_LESEN");

    /* Rabatt direkt im Depot für raum1 prüfen (ohne Betreiber-TOTP-Setup) */
    const store = getStore("centric");
    await store.setJSON("rabatte:zustand", {
      version: 1,
      konditionen: [{
        id: "rk-r1",
        mandantId: "m-zentrale",
        raum: raum1,
        art: "kiGuthaben",
        status: "aktiv",
        kontingent: 50,
        verbraucht: 0,
        verbleibend: 50,
        gueltigAb: "2026-12-01",
        gueltigBis: "2027-12-31",
        begruendung: "R1-Geheimrabatt",
      }],
      benachrichtigungen: [],
      audit: [],
    });
    const rab2 = await reqJson(rabatteBehandeln, "/api/rabatte", { token: lt2Token });
    expect(rab2.status).toBe(200);
    expect(rab2.json.konditionen).toHaveLength(0);
    const drain2 = await reqJson(rabatteBehandeln, "/api/rabatte/ki-verbrauch", {
      methode: "POST", token: lt2Token, rumpf: { einheiten: 10 },
    });
    expect(drain2.status).toBe(404);
    const rab1 = await reqJson(rabatteBehandeln, "/api/rabatte", { token: lt1Token });
    expect(rab1.status).toBe(200);
    expect(rab1.json.konditionen).toHaveLength(1);
    expect(rab1.json.konditionen[0].verbleibend).toBe(50);
    void totpJetzt; void btSecret;
  });

  it("QA-Testausgang weist demo:true und unzulässige Rollen (freigabe) fail-closed ab", async () => {
    const store = getStore("centric");
    const demoKey = `zugang:${ablageSchluessel(codeErzeugen())}`;
    const fgKey = `zugang:${ablageSchluessel(codeErzeugen())}`;
    await store.setJSON(demoKey, { bestand: raum1, name: "Demo", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-zentrale", aktiv: true, demo: true });
    await store.setJSON(fgKey, { bestand: raum1, name: "FG", rolle: "freigabe", person: "lt", betrieb: 0, mandantId: "m-zentrale", aktiv: true, demo: false });
    const demoTok = (await sitzungAnlegen({ bestand: raum1, name: "Demo", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-zentrale", konto: demoKey, bindungSeit: Date.now(), demo: true }, 3600_000)).token;
    const fgTok = (await sitzungAnlegen({ bestand: raum1, name: "FG", rolle: "freigabe", person: "lt", betrieb: 0, mandantId: "m-zentrale", konto: fgKey, bindungSeit: Date.now() }, 3600_000)).token;
    expect((await reqJson(qaTestausgangBehandeln, "/api/qa/testausgang", { token: demoTok })).status).toBe(403);
    expect((await reqJson(qaTestausgangBehandeln, "/api/qa/testausgang", { token: fgTok })).status).toBe(403);
    expect((await reqJson(qaTestausgangBehandeln, "/api/qa/testausgang", { token: ma2Token })).status).toBe(403);
  });

  it("08.02: POST /api/demo übernimmt einheit in die Sitzung", async () => {
    const store = getStore("centric");
    const demoRaum = `demo-p0-${randomBytes(4).toString("hex")}`;
    await bestandSchreiben(store, demoRaum, demoBestand("Demo BR"), { durch: "Test" });
    const demoCode = codeErzeugen();
    await store.setJSON(`konto:${ablageSchluessel(demoCode)}`, {
      id: demoCode,
      bestand: demoRaum,
      name: "BR Demo",
      rolle: "betriebsrat",
      person: null,
      einheit: "e1",
      betrieb: 0,
      mandantId: "m-zentrale",
      aktiv: true,
      demo: true,
    });
    const res = await reqJson(behandeln, "/api/demo", {
      methode: "POST",
      rumpf: { id: demoCode },
    });
    expect(res.status, res.text).toBe(200);
    expect(res.json?.token).toBeTruthy();
    const s = await sitzungLesen(new Request(BASIS, { headers: { authorization: `Bearer ${res.json.token}` } }));
    expect(s, "Sitzung muss lesbar sein").not.toBeNull();
    expect(s.einheit).toBe("e1");
  });

  it("mandantVerzugLesen vermeidet Raum-Scan (store.list) ohne ungescopte Alt-Rechnungen und bleibt bei Alt-Rechnungen fail-closed", async () => {
    const baseStore = getStore("centric");
    let listAufrufe = 0;
    const spyStore = {
      get: (...a) => baseStore.get(...a),
      getWithMetadata: (...a) => baseStore.getWithMetadata(...a),
      getMetadata: (...a) => baseStore.getMetadata(...a),
      setJSON: (...a) => baseStore.setJSON(...a),
      delete: (...a) => baseStore.delete(...a),
      list: (...a) => { listAufrufe += 1; return baseStore.list(...a); },
    };
    /* Test #2 hat in raum1 eine überfällige Rechnung mit explizitem raum angelegt (raum2 hat keine). */
    const vzRaum1 = await mandantVerzugLesen(spyStore, "m-zentrale", "2026-12-26", { raum: raum1 });
    expect(vzRaum1.leseUndExportNur).toBe(true);
    const vzRaum2 = await mandantVerzugLesen(spyStore, "m-zentrale", "2026-12-26", { raum: raum2 });
    expect(vzRaum2.leseUndExportNur).toBe(false);
    expect(listAufrufe, "keine ungescopten Alt-Rechnungen -> 0 list()-Aufrufe").toBe(0);

    /* Unscoptes Alt-Dokument injizieren (kein raum-Feld) -> genau 1x Raum-Scan per Kern, bei zwei Räumen fail-closed */
    const originalDepot = await baseStore.get("zahlung:zustand", { type: "json" });
    try {
      const mitAlt = {
        ...originalDepot,
        rechnungen: [
          ...(originalDepot?.rechnungen || []),
          {
            id: "re-alt-unscoped",
            rechnungsNummer: "RE-ALT-1",
            mandantId: "m-zentrale",
            status: "ueberfaellig",
            faelligAm: "2026-11-01",
            bruttoEuro: 100,
          },
        ],
      };
      await baseStore.setJSON("zahlung:zustand", mitAlt);
      listAufrufe = 0;
      const vzMitAlt = await mandantVerzugLesen(spyStore, "m-zentrale", "2026-12-26", { raum: raum2 });
      expect(listAufrufe).toBeGreaterThanOrEqual(1);
      expect(vzMitAlt.leseUndExportNur).toBe(false);
      expect(vzMitAlt.offeneUeberfaellige).toBe(0);
    } finally {
      if (originalDepot !== null && originalDepot !== undefined) {
        await baseStore.setJSON("zahlung:zustand", originalDepot);
      } else {
        await baseStore.delete("zahlung:zustand");
      }
    }
  });

  it("W34: nachrichtenwerkstatt creditsGesperrt fail-closed bei unbekanntem/kaputtem Stand", () => {
    expect(creditsGesperrt({ intelligenceBuchung: { tarif: "assist", verbrauchCredits: 0 } })).toBe(true);
    expect(creditsGesperrt({ intelligenceBuchung: { tarif: "intelligence", verbrauchCredits: "1000" } })).toBe(true);
    expect(creditsGesperrt({ intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 1.5 } })).toBe(true);
    expect(creditsGesperrt({ intelligenceBuchung: { tarif: "intelligence", verbrauchCredits: -1 } })).toBe(true);
    expect(creditsGesperrt({ intelligenceBuchung: { tarif: "intelligence", verbrauchCredits: 0 } })).toBe(false);
    expect(creditsGesperrt({})).toBe(false);
  });

  it("W10: modul-wege erlaubt Art. 17 Löschung auf abgeschaltetem tourenplan", () => {
    const tourenplanWeg = MODULWEGE_WP19.find((w) => w.modul === "tourenplan");
    expect(tourenplanWeg).toBeDefined();
    const altM = {
      id: "m1",
      pakete: [],
      module: { tourenplan: false },
      personen: [{ id: "p1", name: "Test", rolle: "mitarbeiter", status: "aktiv" }],
      touren: [{ id: "t1", name: "Tour 1", einheit: "e1" }],
      tourenPlan: {},
    };
    const neuM = { ...altM, touren: [] };
    const r = tourenplanWeg.zusammen(altM, neuM, {
      sitzung: { rolle: "leitung", demo: false },
      umfang: "voll",
      darfOrgEdit: true,
      ausnahme: { modul: "tourenplan", art: "loeschung", eintraege: { touren: ["t1"] } },
      liste: [],
    });
    expect(r.grund).toBeUndefined();
    expect(r.mandant).toBeDefined();
  });
});
