/* ==========================================================================
   W10-RTX — ID 66 Gaps #1 / #4 / #6:
     - Gap #1: `pspWebhookDefault` Verdrahtung (`pspAdapterAusUmgebung` +
       store-gestützte `abgleichFn` auf `zahlung:zustand`, strikt fail-closed)
     - Gap #6: Persistente store-gestützte Idempotenz & atomare In-Flight-Lease
       (`erzeugePersistenterIdempotenzSpeicher`, Restart- & Parallel-Schutz)
     - Gap #4: Alle 22 ISO-20022-SEPA-R-Codes + `sonstige`, `gebuehrCent`,
       Mandatswiderruf-Markierung (`MD01`, `MD06`, `MS02`, `SL01`), `ANBIETER`
       inkl. `sepa_lastschrift` & `ueberweisung`, `ruecklastschriftAusBankEreignisBuchen`,
       idempotentes Mahnwesen ohne Doppelmahnung, RBAC & Mandantentrennung.

   Feste Systemuhr (`vi.useFakeTimers` + `vi.setSystemTime`); ausschließlich synthetische Daten;
   LIVE_ZAHLUNG_FREIGEGEBEN / BUCHUNG_AKTIV / SEPA_AUTO_EINZUG_ERLAUBT = false.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  RUECKLASTSCHRIFT_R_CODES,
  ADAPTER_FEHLERCODES,
  zuBasisRuecklastschriftCode,
} from "../server/lib/zahlungsadapter.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../server/lib/sepa-mandat.mjs";

const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T08:00:00.000Z";
const FEST_MS = Date.parse(FEST_ISO);
const FEST_SEK = Math.floor(FEST_MS / 1000);
const WEBHOOK_TEST_WERT = "0".repeat(32);

const ENV_KEYS = Object.freeze([
  "CENTRIC_PSP_WEBHOOK_AN",
  "CENTRIC_PSP_WEBHOOK_GEHEIMNIS",
  "CENTRIC_PSP_ANBIETER_ID",
  "CENTRIC_PSP_BASIS_URL",
  "CENTRIC_PSP_API_SCHLUESSEL",
]);

function loeschePspEnv() {
  for (const k of ENV_KEYS) delete process.env[k];
}

function signiereBody(rohText, tsSek, secret = WEBHOOK_TEST_WERT) {
  return createHmac("sha256", secret).update(`${tsSek}.${rohText}`).digest("hex");
}

function baueWebhookReq(bodyObj, { tsSek = FEST_SEK, secret = WEBHOOK_TEST_WERT, ip = "10.66.0.1", rohText = null } = {}) {
  const text = rohText ?? JSON.stringify(bodyObj);
  return new Request(`http://${WIRT}/api/psp-webhook`, {
    method: "POST",
    headers: {
      host: WIRT,
      "content-type": "application/json",
      "x-forwarded-for": ip,
      "x-centric-psp-zeitstempel": String(tsSek),
      "x-centric-psp-signatur": signiereBody(text, tsSek, secret),
    },
    body: text,
  });
}

let wurzel, store, datenHandler, zahlungsMod, webhookMod, schutz, grenzenAlt, kontoSchreiben, ablageSchluessel, B;
let betreiberToken, kundenTokenA, kundenTokenB;
let reqNr = 0;

async function httpAufruf(handler, pfad, { methode = "GET", token = null, body = null, extra = {}, optionen = {} } = {}) {
  reqNr += 1;
  const headers = {
    host: WIRT,
    "x-forwarded-for": `10.67.${Math.floor(reqNr / 250)}.${reqNr % 250}`,
    ...extra,
  };
  if (methode !== "GET") headers.origin = `http://${WIRT}`;
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== null) headers["content-type"] = "application/json";
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    body: body !== null ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  }), {
    store,
    jetztIso: FEST_ISO,
    ...(pfad.startsWith("/api/zahlungsstatus") && methode === "POST"
      ? { betreiberFaktorFrischFn: async () => ({ aktiv: true }) }
      : {}),
    ...optionen,
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, json, text };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(FEST_ISO));
  loeschePspEnv();
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w10-rtx-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "0".repeat(32);

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenzenAlt = {
    schreiben: { ...schutz.GRENZEN.schreiben },
    zahlungsstatus: { ...schutz.GRENZEN.zahlungsstatus },
  };
  schutz.GRENZEN.schreiben = { ...grenzenAlt.schreiben, versuche: 100000 };
  schutz.GRENZEN.zahlungsstatus = { ...grenzenAlt.zahlungsstatus, versuche: 100000 };

  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  zahlungsMod = await import("../server/funktionen/zahlungsstatus.mjs");
  webhookMod = await import("../server/funktionen/psp-webhook.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");

  const mkBetrieb = (id) => ({
    id,
    name: `Betrieb ${id}`,
    einheiten: [{ id: "e1" }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [{ id: "lt", vorname: "Erika", nachname: "Test", rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
    abweichungen: {},
    abwesenheiten: [],
    nachrichten: [],
    notrufe: [],
    anfragen: [],
    einstellungen: {},
  });
  await B.bestandSchreiben(store, "w10a", { version: 9, mandanten: [mkBetrieb("m-w10-a")] }, { durch: "Test" });
  await B.bestandSchreiben(store, "w10b", { version: 9, mandanten: [mkBetrieb("m-w10-b")] }, { durch: "Test" });

  await kontoSchreiben(store, ablageSchluessel("W10B-BBBB-0001"), {
    name: "Betreiber W10",
    bestand: "w10a",
    rolle: "betreiber",
    person: "bt",
    zweifaktor: true,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  await kontoSchreiben(store, ablageSchluessel("W10A-LLLL-0002"), {
    name: "Leitung A",
    bestand: "w10a",
    rolle: "leitung",
    person: "lt",
    betrieb: 0,
    mandantId: "m-w10-a",
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  await kontoSchreiben(store, ablageSchluessel("W10B-LLLL-0003"), {
    name: "Leitung B",
    bestand: "w10b",
    rolle: "leitung",
    person: "lt",
    betrieb: 0,
    mandantId: "m-w10-b",
    angelegt: "2026-01-01T00:00:00.000Z",
  });

  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  const anmelden = async (code) => {
    const res = await httpAufruf(datenHandler, "/api/anmelden", { methode: "POST", body: { zugangscode: code } });
    expect(res.json.token, res.text).toBeTruthy();
    return res.json.token;
  };
  betreiberToken = (await sitzungAnlegen({
    bestand: "w10a", name: "Betreiber W10", rolle: "betreiber", person: "bt", betrieb: 0, mandantId: null,
    konto: ablageSchluessel("W10B-BBBB-0001"), zweifaktor: true,
  }, 24 * 3600 * 1000)).token;
  kundenTokenA = await anmelden("W10A-LLLL-0002");
  kundenTokenB = await anmelden("W10B-LLLL-0003");
}, 60000);

beforeEach(() => {
  loeschePspEnv();
});

afterEach(() => {
  loeschePspEnv();
});

afterAll(async () => {
  loeschePspEnv();
  vi.useRealTimers();
  if (schutz && grenzenAlt) {
    schutz.GRENZEN.schreiben = grenzenAlt.schreiben;
    schutz.GRENZEN.zahlungsstatus = grenzenAlt.zahlungsstatus;
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

async function rechnungAnlegen(mandantId, raum, nr, { anbieter = "sepa_lastschrift", brutto = 89, datum = "2026-12-01", faelligAm = "2026-12-15", status = "offen" } = {}) {
  const res = await httpAufruf(zahlungsMod.zahlungsstatusBehandeln, "/api/zahlungsstatus", {
    methode: "POST",
    token: betreiberToken,
    body: {
      aktion: "anlegen",
      mandantId,
      raum,
      rechnungsNummer: nr,
      anbieter,
      datum,
      faelligAm,
      status,
      steuersatz: 0,
      positionen: [{ text: "Tarif Basis", betragEuro: brutto }],
    },
  });
  expect(res.status, res.text).toBe(201);
  return res.json.rechnung;
}

describe("W10-RTX (ID 66 Gaps #1/#4/#6): Webhook-Verdrahtung, Persistente Idempotenz & 22 SEPA-R-Codes", () => {
  it("hält alle harten Zahlungssperren geschlossen und erweitert ANBIETER um sepa_lastschrift + ueberweisung", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(zahlungsMod.ANBIETER).toEqual(["rechnung", "testausgang", "sepa_lastschrift", "ueberweisung"]);
    expect(zahlungsMod.SEPA_R_CODES).toEqual(RUECKLASTSCHRIFT_R_CODES);
    expect(zahlungsMod.SEPA_R_CODES).toHaveLength(23);
    expect(zahlungsMod.RUECKLASTSCHRIFT_CODES).toEqual(["AC01", "AC04", "AM04", "MD01", "sonstige"]);
    expect(zahlungsMod.MANDAT_WIDERRUF_R_CODES).toEqual([
      "AC01",
      "AC04",
      "AC06",
      "AC13",
      "AG01",
      "MD01",
      "MD02",
      "MD06",
      "MD07",
      "MS02",
      "RR01",
      "RR02",
      "RR03",
      "RR04",
      "SL01",
    ]);

    const bad = zahlungsMod.rechnungValidieren({
      mandantId: "m-w10-a",
      anbieter: "paypal",
      positionen: [{ text: "X", betragEuro: 10 }],
    }, { jetztIso: FEST_ISO });
    expect(bad.ok).toBe(false);

    const sepaOk = zahlungsMod.rechnungValidieren({
      mandantId: "m-w10-a",
      anbieter: "sepa_lastschrift",
      positionen: [{ text: "Basis", betragEuro: 89 }],
    }, { jetztIso: FEST_ISO });
    const uebOk = zahlungsMod.rechnungValidieren({
      mandantId: "m-w10-a",
      anbieter: "ueberweisung",
      positionen: [{ text: "Basis", betragEuro: 89 }],
    }, { jetztIso: FEST_ISO });
    expect(sepaOk.ok).toBe(true);
    expect(uebOk.ok).toBe(true);
  });

  it("verdrahtet pspWebhookDefault fail-closed (404 aus, 503 ohne Secret, 202 LIVE_GESPERRT + persistente Idempotenz)", async () => {
    // 1. Schalter aus -> 404
    const ausRes = await webhookMod.default(baueWebhookReq({ ereignisId: "evt-def-aus", typ: "bezahlt" }));
    expect(ausRes.status).toBe(404);

    // 2. Schalter an ohne Geheimnis -> 503
    process.env.CENTRIC_PSP_WEBHOOK_AN = "1";
    const ohneSecret = await webhookMod.default(baueWebhookReq({ ereignisId: "evt-def-nosec", typ: "bezahlt" }));
    expect(ohneSecret.status).toBe(503);

    // 3. Schalter an + Geheimnis, aber LIVE_ZAHLUNG_FREIGEGEBEN=false -> 202 LIVE_GESPERRT, zahlung:zustand unverändert
    process.env.CENTRIC_PSP_WEBHOOK_GEHEIMNIS = WEBHOOK_TEST_WERT;
    const inv = await rechnungAnlegen("m-w10-a", "w10a", "RE-W10-DEF-01", { brutto: 89 });
    const body = {
      ereignisId: "evt-def-live-gesperrt-1",
      mandantId: "m-w10-a",
      rechnungsNummer: inv.rechnungsNummer,
      typ: "ruecklastschrift",
      datum: "2026-12-28",
      grundcode: "MD06",
      betragCent: 8900,
      gebuehrCent: 350,
    };
    const r1 = await webhookMod.default(baueWebhookReq(body));
    expect(r1.status).toBe(202);
    const j1 = await r1.json();
    expect(j1).toMatchObject({
      ok: true,
      angenommen: true,
      verarbeitet: false,
      code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
      liveZahlungFreigegeben: false,
      buchungAktiv: false,
    });

    // zahlung:zustand wurde nicht verändert
    const depot = await zahlungsMod.zahlungLesen(store);
    expect(depot.rechnungen.find((x) => x.id === inv.id).status).toBe("offen");

    // Persistenter Eintrag unter psp:idempotenz: vorhanden (ohne Klartext-IDs im Key)
    const keys = await store.list({ prefix: webhookMod.PSP_IDEMPOTENZ_PRAEFIX });
    expect(keys.blobs.length).toBeGreaterThan(0);
    expect(keys.blobs.every((b) => !b.key.includes("evt-def-live-gesperrt-1") && !b.key.includes("m-w10-a"))).toBe(true);

    // Identisches Replay -> 200 Duplikat; abweichender Inhalt -> 409 IDEMPOTENZ_KONFLIKT
    const rDup = await webhookMod.default(baueWebhookReq(body));
    expect(rDup.status).toBe(200);
    expect(await rDup.json()).toMatchObject({ ok: true, duplikat: true, code: "EREIGNIS_BEREITS_VERARBEITET" });

    const rKonf = await webhookMod.default(baueWebhookReq({ ...body, grundcode: "AM04" }));
    expect(rKonf.status).toBe(409);
    expect((await rKonf.json()).code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
  });

  it("erzwingt persistente store-gestützte Idempotenz & atomare In-Flight-Lease (Restart, Parallel, 503-Retry, Lease-Ablauf, TOCTOU & TTL-Sweep)", async () => {
    const idem1 = webhookMod.erzeugePersistenterIdempotenzSpeicher(store, { ttlMs: 60_000, leaseMs: 5_000 });
    const idem2 = webhookMod.erzeugePersistenterIdempotenzSpeicher(store, { ttlMs: 60_000, leaseMs: 5_000 });
    const idem3 = webhookMod.erzeugePersistenterIdempotenzSpeicher(store, { ttlMs: 60_000, leaseMs: 5_000 });

    const c1 = await idem1.beanspruchen("evt-lease-1", "sig-a", FEST_MS);
    expect(c1.status).toBe("beansprucht");
    expect(c1.leaseToken).toMatch(/^[0-9a-f]{32}$/);

    // Zweite Instanz (anderer Prozess) sieht aktive Lease -> in_arbeit
    const c2 = await idem2.beanspruchen("evt-lease-1", "sig-a", FEST_MS + 1_000);
    expect(c2.status).toBe("in_arbeit");

    // Fehlendes/falsches Token darf Lease weder abschließen noch freigeben
    expect(await idem2.abschliessen("evt-lease-1", "sig-a", FEST_MS + 1_000)).toBe(false);
    expect(await idem2.freigeben("evt-lease-1")).toBe(false);
    expect(await idem2.freigeben("evt-lease-1", "falscher-token")).toBe(false);

    // (a) Parallele Übernahme einer abgelaufenen Lease -> genau EIN Aufrufer gewinnt (kein TOCTOU)
    const wettlauf = await Promise.all([
      idem1.beanspruchen("evt-lease-1", "sig-a", FEST_MS + 6_000),
      idem2.beanspruchen("evt-lease-1", "sig-a", FEST_MS + 6_000),
      idem3.beanspruchen("evt-lease-1", "sig-a", FEST_MS + 6_000),
    ]);
    const gewinner = wettlauf.filter((x) => x.status === "beansprucht");
    const verlierer = wettlauf.filter((x) => x.status === "in_arbeit");
    expect(gewinner).toHaveLength(1);
    expect(verlierer).toHaveLength(2);
    const c3 = gewinner[0];
    expect(c3.leaseToken).toMatch(/^[0-9a-f]{32}$/);
    expect(c3.leaseToken).not.toBe(c1.leaseToken);

    // (b) Veralteter Besitzer (c1) darf weder die neue aktive Lease freigeben noch abschließen
    expect(await idem1.freigeben("evt-lease-1", c1.leaseToken)).toBe(false);
    expect(await idem1.abschliessen("evt-lease-1", "sig-stale", FEST_MS + 6_500, c1.leaseToken)).toBe(false);
    expect((await idem3.beanspruchen("evt-lease-1", "sig-a", FEST_MS + 6_500)).status).toBe("in_arbeit");

    // Nur der aktuelle Besitzer (c3) darf abschließen
    expect(await idem2.abschliessen("evt-lease-1", "sig-a", FEST_MS + 6_000, c3.leaseToken)).toBe(true);
    // Auch nach Abschluss darf alter Besitzer (c1 oder c3) den erledigten Eintrag nicht löschen
    expect(await idem1.freigeben("evt-lease-1", c1.leaseToken)).toBe(false);
    expect(await idem2.freigeben("evt-lease-1", c3.leaseToken)).toBe(false);

    // Restart-Nachweis über neue Instanz idem1
    expect((await idem1.beanspruchen("evt-lease-1", "sig-a", FEST_MS + 7_000)).status).toBe("identisch");
    expect((await idem1.beanspruchen("evt-lease-1", "sig-b", FEST_MS + 7_000)).status).toBe("konflikt");

    // TTL-Bereinigung löscht nur abgelaufene Einträge, lässt aktive erledigt & aktive in_arbeit-Leases unberührt
    const abgelaufen = await idem1.beanspruchen("evt-ttl-expired", "sig-e", FEST_MS - 120_000);
    expect(abgelaufen.status).toBe("beansprucht");
    expect(await idem1.abschliessen("evt-ttl-expired", "sig-e", FEST_MS - 120_000, abgelaufen.leaseToken)).toBe(true);
    const aktivLease = await idem1.beanspruchen("evt-ttl-active-lease", "sig-l", FEST_MS + 6_000);
    expect(aktivLease.status).toBe("beansprucht");
    const geloescht = await idem1.bereinigen(FEST_MS + 7_000, 100);
    expect(geloescht).toBeGreaterThanOrEqual(1);
    expect((await idem1.beanspruchen("evt-ttl-expired", "sig-e", FEST_MS + 7_000)).status).toBe("beansprucht");
    expect((await idem1.beanspruchen("evt-lease-1", "sig-a", FEST_MS + 7_000)).status).toBe("identisch");
    expect((await idem1.beanspruchen("evt-ttl-active-lease", "sig-l", FEST_MS + 7_000)).status).toBe("in_arbeit");

    // Opportunistischer Sweep in beanspruchen() räumt abgelaufene Dateien ebenfalls automatisch ab
    const idemSweep = webhookMod.erzeugePersistenterIdempotenzSpeicher(store, {
      ttlMs: 1_000,
      leaseMs: 1_000,
      aufraeumIntervallMs: 1_000,
      aufraeumMaxProAufruf: 50,
    });
    const exp2 = await idemSweep.beanspruchen("evt-ttl-sweep", "sig-s", FEST_MS - 10_000);
    expect(await idemSweep.abschliessen("evt-ttl-sweep", "sig-s", FEST_MS - 10_000, exp2.leaseToken)).toBe(true);
    await idemSweep.beanspruchen("evt-ttl-trigger", "sig-t", FEST_MS + 20_000);
    const restKeys = await store.list({ prefix: webhookMod.PSP_IDEMPOTENZ_PRAEFIX });
    const exp2Key = `${webhookMod.PSP_IDEMPOTENZ_PRAEFIX}${(await import("node:crypto")).createHash("sha256").update("evt-ttl-sweep").digest("hex")}`;
    expect(restKeys.blobs.some((b) => b.key === exp2Key)).toBe(false);

    // Transientes 503 in abgleichFn gibt die persistente Lease frei, Retry gelingt
    let versuch = 0;
    const mockAdapter = {
      ereignisVerarbeiten: async (e) => ({ ok: true, daten: { ereignis: { basisCode: zuBasisRuecklastschriftCode(e.grundcode) } } }),
    };
    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: WEBHOOK_TEST_WERT };
    const body = { ereignisId: "evt-lease-retry", mandantId: "m-w10-a", typ: "bezahlt", datum: "2026-12-28", betragCent: 8900 };
    const abgleich = async () => {
      versuch += 1;
      if (versuch === 1) return { ok: false, code: "PSP_NICHT_VERFUEGBAR" };
      return { ok: true, aktion: "bezahlt", zuStatus: "bezahlt", idempotent: false };
    };
    const r503 = await webhookMod.pspWebhookBehandeln(baueWebhookReq(body), { env, store, jetztSek: FEST_SEK, adapter: mockAdapter, abgleichFn: abgleich });
    expect(r503.status).toBe(503);
    const r200 = await webhookMod.pspWebhookBehandeln(baueWebhookReq(body), { env, store, jetztSek: FEST_SEK, adapter: mockAdapter, abgleichFn: abgleich });
    expect(r200.status).toBe(200);
    const rReplay = await webhookMod.pspWebhookBehandeln(baueWebhookReq(body), { env, store, jetztSek: FEST_SEK, adapter: mockAdapter, abgleichFn: abgleich });
    expect(rReplay.status).toBe(200);
    expect((await rReplay.json()).duplikat).toBe(true);

    // Verlorene Lease während Verarbeitung -> fail-closed 409 statt falschem 200
    const lostLeaseSpeicher = {
      beanspruchen: async () => ({ status: "beansprucht", leaseToken: "tok-lost" }),
      abschliessen: async () => false,
      freigeben: async () => false,
    };
    const rLost = await webhookMod.pspWebhookBehandeln(
      baueWebhookReq({ ...body, ereignisId: "evt-lease-lost" }),
      { env, idempotenzSpeicher: lostLeaseSpeicher, jetztSek: FEST_SEK, adapter: mockAdapter, abgleichFn: async () => ({ ok: true }) },
    );
    expect(rLost.status).toBe(409);
    expect((await rLost.json()).code).toBe("EREIGNIS_IN_BEARBEITUNG");
  });

  it("akzeptiert alle 22 ISO-20022-SEPA-R-Codes + sonstige, gebuehrCent und Mandatswiderruf-Flags auf HTTP & Bank-Abgleich", async () => {
    const revCodes = new Set(zahlungsMod.MANDAT_WIDERRUF_R_CODES);
    const explizitWiderruf = new Set(["MD01", "MD06", "SL01"]);
    let idx = 0;
    for (const rCode of zahlungsMod.SEPA_R_CODES) {
      idx += 1;
      const nr = `RE-W10-RC-${String(idx).padStart(2, "0")}`;
      const inv = await rechnungAnlegen("m-w10-a", "w10a", nr, { brutto: 50 });
      const res = await httpAufruf(zahlungsMod.zahlungsstatusBehandeln, "/api/zahlungsstatus/ruecklastschrift", {
        methode: "POST",
        token: betreiberToken,
        body: {
          id: inv.id,
          ereignisId: `evt-rc-${idx}`,
          datum: "2026-12-28",
          grundcode: rCode,
          gebuehrCent: 450,
        },
      });
      expect(res.status, `R-Code ${rCode}: ${res.text}`).toBe(200);
      const erwartetVorschlag = revCodes.has(rCode)
        ? (explizitWiderruf.has(rCode) ? "widerrufen" : "ausgesetzt")
        : null;
      expect(res.json.ruecklastschrift).toMatchObject({
        ereignisId: `evt-rc-${idx}`,
        rTransaktionscode: rCode,
        grundcode: zuBasisRuecklastschriftCode(rCode),
        gebuehrCent: 450,
        mandatWiderrufenZuPruefen: revCodes.has(rCode),
        mandatSperrGrund: revCodes.has(rCode) ? zahlungsMod.MANDAT_SPERR_GRUENDE[rCode] : null,
        mandatStatusVorschlag: erwartetVorschlag,
      });
      expect(zahlungsMod.RUECKLASTSCHRIFT_CODES).toContain(res.json.ruecklastschrift.grundcode);

      // Idempotentes Retry via HTTP -> kein zweiter Eintrag, kein Konflikt
      const dup = await httpAufruf(zahlungsMod.zahlungsstatusBehandeln, "/api/zahlungsstatus/ruecklastschrift", {
        methode: "POST",
        token: betreiberToken,
        body: {
          id: inv.id,
          ereignisId: `evt-rc-${idx}`,
          datum: "2026-12-28",
          grundcode: rCode,
          gebuehrCent: 450,
        },
      });
      expect(dup.status).toBe(200);
      expect(dup.json.idempotent).toBe(true);
      expect(dup.json.rechnung.ruecklastschriften).toHaveLength(1);
    }

    // Ablehnung ungültiger R-Codes, negativer/float gebuehrCent, Nicht-String hinweis & Klartext-IBAN in ereignisId
    const invBad = await rechnungAnlegen("m-w10-a", "w10a", "RE-W10-BAD-01", { brutto: 50 });
    for (const badBody of [
      { id: invBad.id, grundcode: "XX99" },
      { id: invBad.id, grundcode: "AM04", gebuehrCent: -1 },
      { id: invBad.id, grundcode: "AM04", gebuehrCent: 12.5 },
      { id: invBad.id, grundcode: "AM04", gebuehrCent: "350" },
      { id: invBad.id, grundcode: "AM04", ereignisId: "DE89370400440532013000" },
      { id: invBad.id, grundcode: "AM04", hinweis: 123 },
      { id: invBad.id, grundcode: "AM04", hinweis: { text: "obj" } },
      { id: invBad.id, grundcode: "AM04", hinweis: ["arr"] },
    ]) {
      const rBad = await httpAufruf(zahlungsMod.zahlungsstatusBehandeln, "/api/zahlungsstatus/ruecklastschrift", {
        methode: "POST",
        token: betreiberToken,
        body: badBody,
      });
      expect(rBad.status, JSON.stringify(badBody)).toBe(422);
    }

    // RBAC: Kundenrolle darf nicht schreiben
    const rKunde = await httpAufruf(zahlungsMod.zahlungsstatusBehandeln, "/api/zahlungsstatus/ruecklastschrift", {
      methode: "POST",
      token: kundenTokenA,
      body: { id: invBad.id, grundcode: "AM04" },
    });
    expect(rKunde.status).toBe(403);
    const rUnauth = await httpAufruf(zahlungsMod.zahlungsstatusBehandeln, "/api/zahlungsstatus/ruecklastschrift", {
      methode: "POST",
      body: { id: invBad.id, grundcode: "AM04" },
    });
    expect(rUnauth.status).toBe(401);
  });

  it("verbucht Bankereignisse idempotent ohne Doppelmahnung, wahrt Mandantentrennung & integriert Webhook -> zahlung:zustand", async () => {
    const invA = await rechnungAnlegen("m-w10-a", "w10a", "RE-W10-E2E-A", { brutto: 249, datum: "2026-12-01", faelligAm: "2026-12-20" });
    const invA2 = await rechnungAnlegen("m-w10-a", "w10a", "RE-W10-E2E-A2", { brutto: 249, datum: "2026-12-01", faelligAm: "2026-12-20" });
    const invB = await rechnungAnlegen("m-w10-b", "w10b", "RE-W10-E2E-B", { brutto: 249, datum: "2026-12-01", faelligAm: "2026-12-20" });

    // 1. Mahnwesen auf mahnung_1_entwurf (Tag 8 seit Fälligkeit 2026-12-20)
    const v1 = await httpAufruf(zahlungsMod.zahlungsstatusBehandeln, "/api/zahlungsstatus", {
      methode: "POST",
      token: betreiberToken,
      body: { aktion: "verzug_pruefen" },
    });
    expect(v1.status).toBe(200);
    // Wiederholtes verzug_pruefen -> keine Doppelmahnung (nur unverändert)
    const v2 = await httpAufruf(zahlungsMod.zahlungsstatusBehandeln, "/api/zahlungsstatus", {
      methode: "POST",
      token: betreiberToken,
      body: { aktion: "verzug_pruefen" },
    });
    expect(v2.status).toBe(200);
    expect(v2.json.geaendert).toBe(0);

    // 2. End-to-End Webhook -> ruecklastschriftAusBankEreignisBuchen (MD06 + gebuehrCent)
    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: WEBHOOK_TEST_WERT };
    const mockAdapter = {
      ereignisVerarbeiten: async (e) => ({
        ok: true,
        daten: { ereignis: { basisCode: zuBasisRuecklastschriftCode(e.grundcode) }, mandatPruefenEmpfohlen: true },
      }),
    };
    const evMd06 = {
      ereignisId: "evt-w10-e2e-md06",
      mandantId: "m-w10-a",
      rechnungsNummer: invA.rechnungsNummer,
      typ: "ruecklastschrift",
      datum: "2026-12-28",
      grundcode: "MD06",
      betragCent: 24900,
      gebuehrCent: 600,
    };
    const hookRes = await webhookMod.pspWebhookBehandeln(baueWebhookReq(evMd06), {
      env,
      store,
      jetztSek: FEST_SEK,
      adapter: mockAdapter,
      abgleichFn: ({ ereignis }) => zahlungsMod.ruecklastschriftAusBankEreignisBuchen(store, ereignis, { jetztIso: FEST_ISO }),
    });
    expect(hookRes.status).toBe(200);
    expect(await hookRes.json()).toMatchObject({
      ok: true,
      verarbeitet: true,
      mandatPruefenEmpfohlen: true,
      abgleich: {
        ok: true,
        aktion: "ruecklastschrift",
        zuStatus: "ruecklastschrift",
        idempotent: false,
        mandatWiderrufenZuPruefen: true,
        mandatSperrGrund: "erstattung_durch_zahler",
      },
    });

    // Mahnstatus darf nicht von mahnung_2_entwurf (Tag 8) zurück auf hinweis_entwurf fallen!
    const depotNach = await zahlungsMod.zahlungLesen(store);
    const invANach = depotNach.rechnungen.find((x) => x.id === invA.id);
    expect(invANach.status).toBe("ruecklastschrift");
    expect(invANach.mahnstatus).toBe("mahnung_2_entwurf");
    expect(invANach.letzteRuecklastschrift.gebuehrCent).toBe(600);
    expect(invANach.letzteRuecklastschrift.mandatWiderrufenZuPruefen).toBe(true);

    // 3. Direkte Wiederholung von ruecklastschriftAusBankEreignisBuchen -> idempotent, kein zweiter Audit-/RL-Eintrag
    const auditVor = depotNach.audit.length;
    const replayBank = await zahlungsMod.ruecklastschriftAusBankEreignisBuchen(store, evMd06, { jetztIso: FEST_ISO });
    expect(replayBank).toMatchObject({ ok: true, status: 200, idempotent: true, aktion: "bereits_abgeglichen" });
    const depotReplay = await zahlungsMod.zahlungLesen(store);
    expect(depotReplay.audit.length).toBe(auditVor);
    expect(depotReplay.rechnungen.find((x) => x.id === invA.id).ruecklastschriften).toHaveLength(1);

    // 4. Cross-Invoice-Replay mit derselben ereignisId -> 409 IDEMPOTENZ_KONFLIKT (auch über Raumgrenze)
    const crossInv = await zahlungsMod.ruecklastschriftAusBankEreignisBuchen(store, {
      ...evMd06,
      rechnungsNummer: invA2.rechnungsNummer,
    }, { jetztIso: FEST_ISO });
    expect(crossInv).toMatchObject({ ok: false, status: 409, code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT });

    const invAOtherRaum = await rechnungAnlegen("m-w10-a", "w10a", "RE-W10-E2E-A-R2", { brutto: 249, datum: "2026-12-01", faelligAm: "2026-12-20" });
    await zahlungsMod.zahlungAendern(store, (depot) => {
      const target = depot.rechnungen.find((x) => x.id === invAOtherRaum.id);
      if (target) target.raum = "w10b";
      return { ok: true };
    });
    const crossRaum = await zahlungsMod.ruecklastschriftAusBankEreignisBuchen(store, {
      ...evMd06,
      rechnungsNummer: invAOtherRaum.rechnungsNummer,
    }, { jetztIso: FEST_ISO, raum: "w10b" });
    expect(crossRaum).toMatchObject({ ok: false, status: 409, code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT });

    // 5. Cross-Tenant-Schutz -> 409 MANDAT_MANDANT_KONFLIKT
    const crossTenant = await zahlungsMod.ruecklastschriftAusBankEreignisBuchen(store, {
      ...evMd06,
      ereignisId: "evt-w10-cross-tenant",
      mandantId: "m-w10-b",
      rechnungsNummer: invA.rechnungsNummer,
    }, { jetztIso: FEST_ISO });
    expect(crossTenant).toMatchObject({ ok: false, status: 409, code: ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT });

    // Kunde B sieht Rechnung A nicht
    const listB = await httpAufruf(zahlungsMod.zahlungsstatusBehandeln, "/api/zahlungsstatus", { token: kundenTokenB });
    expect(listB.status).toBe(200);
    expect(listB.json.rechnungen.every((x) => x.mandantId === "m-w10-b")).toBe(true);

    // 6. Malformed Payload inkl. Nicht-String hinweis -> fail-closed ohne Absturz
    expect((await zahlungsMod.ruecklastschriftAusBankEreignisBuchen(store, null)).ok).toBe(false);
    expect((await zahlungsMod.ruecklastschriftAusBankEreignisBuchen(store, JSON.parse('{"__proto__":{"a":1}}'))).ok).toBe(false);
    expect((await zahlungsMod.ruecklastschriftAusBankEreignisBuchen(store, { ...evMd06, ereignisId: "evt-bad-betrag", betragCent: 100 })).ok).toBe(false);
    for (const badHinweis of [123, { a: 1 }, ["x"], true]) {
      const rHinweis = await zahlungsMod.ruecklastschriftAusBankEreignisBuchen(store, {
        ...evMd06,
        ereignisId: "evt-bad-hinweis",
        hinweis: badHinweis,
      }, { jetztIso: FEST_ISO });
      expect(rHinweis).toMatchObject({ ok: false, status: 422, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG });
    }

    // 7. bezahlt-Ereignis klärt Mahnstatus; eingereicht ändert nichts
    const eing = await zahlungsMod.ruecklastschriftAusBankEreignisBuchen(store, {
      ereignisId: "evt-w10-eingereicht",
      mandantId: "m-w10-b",
      rechnungsNummer: invB.rechnungsNummer,
      typ: "eingereicht",
      datum: "2026-12-28",
    }, { jetztIso: FEST_ISO });
    expect(eing).toMatchObject({ ok: true, aktion: "keine_aenderung", zuStatus: "ueberfaellig" });

    const bez = await zahlungsMod.ruecklastschriftAusBankEreignisBuchen(store, {
      ereignisId: "evt-w10-bezahlt-a",
      mandantId: "m-w10-a",
      rechnungsNummer: invA.rechnungsNummer,
      typ: "bezahlt",
      datum: "2026-12-28",
      betragCent: 24900,
    }, { jetztIso: FEST_ISO });
    expect(bez).toMatchObject({ ok: true, aktion: "bezahlt", zuStatus: "bezahlt" });
    const depotEnd = await zahlungsMod.zahlungLesen(store);
    expect(depotEnd.rechnungen.find((x) => x.id === invA.id).mahnstatus).toBe("geklaert");

    // 8. POST /api/zahlungsstatus/ruecklastschrift prüft auch inv.verlauf auf ereignisId-Konflikt
    const verlaufKonf = await httpAufruf(zahlungsMod.zahlungsstatusBehandeln, "/api/zahlungsstatus/ruecklastschrift", {
      methode: "POST",
      token: betreiberToken,
      body: {
        id: invA2.id,
        ereignisId: "evt-w10-bezahlt-a",
        datum: "2026-12-28",
        grundcode: "AM04",
      },
    });
    expect(verlaufKonf.status).toBe(409);
    expect(verlaufKonf.json.code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
  });

  it("behält Sweep-Throttle (5 min) und rotierenden sweepZeiger über mehrere pspWebhookBehandeln()-Aufrufe", async () => {
    const vorherDaten = process.env.CENTRIC_DATEN;
    const sweepWurzel = await mkdtemp(path.join(tmpdir(), "centric-w10-sweep-"));
    process.env.CENTRIC_DATEN = sweepWurzel;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const basisStore = getStore({ name: "centric", consistency: "strong" });
      let listAufrufe = 0;
      const gezaehlterStore = {
        get: (...a) => basisStore.get(...a),
        setJSON: (...a) => basisStore.setJSON(...a),
        setJSONWennNeu: (...a) => basisStore.setJSONWennNeu(...a),
        delete: (...a) => basisStore.delete(...a),
        list: (...a) => {
          listAufrufe += 1;
          return basisStore.list(...a);
        },
      };

      // 30 gültige Einträge vor Index 30 + 3 abgelaufene Einträge jenseits Index 25
      for (let i = 0; i < 30; i += 1) {
        await basisStore.setJSON(`${webhookMod.PSP_IDEMPOTENZ_PRAEFIX}${String(i).padStart(64, "0")}`, {
          zustand: "erledigt",
          signatur: "sig-live",
          ablaufMs: (FEST_SEK + 3600) * 1000,
        });
      }
      const abgelaufenKeys = [1, 2, 3].map(
        (n) => `${webhookMod.PSP_IDEMPOTENZ_PRAEFIX}${"f".repeat(63)}${n}`,
      );
      for (const k of abgelaufenKeys) {
        await basisStore.setJSON(k, {
          zustand: "erledigt",
          signatur: "sig-exp",
          ablaufMs: (FEST_SEK - 10) * 1000,
        });
      }

      const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: WEBHOOK_TEST_WERT };
      const mockAdapter = { ereignisVerarbeiten: async () => ({ ok: true, daten: {} }) };
      const aufruf = (id, sek) => webhookMod.pspWebhookBehandeln(
        baueWebhookReq({ ereignisId: id, mandantId: "m-w10-a", typ: "bezahlt", datum: "2026-12-28", betragCent: 100 }, { tsSek: sek }),
        { env, store: gezaehlterStore, jetztSek: sek, adapter: mockAdapter, abgleichFn: async () => ({ ok: true }) },
      );

      // Aufruf 1: erster Sweep prüft Index 0..24 -> listAufrufe = 1, abgelaufene ff...-Keys noch vorhanden
      expect((await aufruf("evt-sw-1", FEST_SEK)).status).toBe(200);
      expect(listAufrufe).toBe(1);
      for (const k of abgelaufenKeys) {
        expect(await basisStore.get(k, { type: "json" })).not.toBeNull();
      }

      // Aufruf 2 (60 s später, innerhalb 5-min-Throttle): kein redundantes list()
      expect((await aufruf("evt-sw-2", FEST_SEK + 60)).status).toBe(200);
      expect(listAufrufe).toBe(1);

      // Aufruf 3 (301 s später, nach 5-min-Throttle): sweepZeiger rotiert ab Index 25 und löscht alle abgelaufenen Keys
      expect((await aufruf("evt-sw-3", FEST_SEK + 301)).status).toBe(200);
      expect(listAufrufe).toBe(2);
      for (const k of abgelaufenKeys) {
        expect(await basisStore.get(k, { type: "json" })).toBeNull();
      }
    } finally {
      process.env.CENTRIC_DATEN = vorherDaten;
      await rm(sweepWurzel, { recursive: true, force: true });
    }
  });

  it("fängt synchrone Fehler in pspWebhookDefault fail-closed als 503 WEBHOOK_NICHT_KONFIGURIERT ohne Fehlerleak ab", async () => {
    process.env.CENTRIC_PSP_WEBHOOK_AN = "1";
    process.env.CENTRIC_PSP_WEBHOOK_GEHEIMNIS = WEBHOOK_TEST_WERT;
    vi.resetModules();
    vi.doMock("../server/lib/ablage.mjs", () => ({
      getStore: () => { throw new Error("internes-store-detail-geheim"); },
    }));
    try {
      const modKaputt = await import("../server/funktionen/psp-webhook.mjs");
      const res = await modKaputt.default(baueWebhookReq({ ereignisId: "evt-def-throw", typ: "bezahlt" }));
      expect(res.status).toBe(503);
      const text = await res.text();
      expect(text).not.toContain("internes-store-detail-geheim");
      expect(JSON.parse(text)).toEqual({
        ok: false,
        code: "WEBHOOK_NICHT_KONFIGURIERT",
        fehler: "Webhook ist derzeit nicht verfügbar.",
      });
    } finally {
      vi.doUnmock("../server/lib/ablage.mjs");
      vi.resetModules();
    }
  });
});
