/* ==========================================================================
   W30-W12 — RBAC, MANDANTENTRENNUNG (20 UNTERNEHMEN / 100 PROFILE / 320
   MULTI-STANDORT-BESCHÄFTIGTE), QA-RAUM-ISOLATION, SUPPORT-SONDERZUGANG,
   ZUGÄNGE, WIEDERHERSTELLUNG, 2FA-ANTI-REPLAY, CSRF & RATE-LIMITS

   Ausschließlich synthetische Testdaten (0 echte Konten, 0 VPS-Zugriff).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RAEUME = ["qa-w12-r0", "qa-w12-r1", "qa-w12-r2", "qa-w12-r3"];
const COMPANIES_PER_ROOM = 5; // 4 * 5 = 20 Unternehmen
const PROFILES_PER_COMPANY = 5; // 20 * 5 = 100 Nutzerprofile
const WORKERS_PER_COMPANY = 16; // 20 * 16 = 320 Multi-Standort-Beschäftigte

const tag = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const marke = (cid, feld) => `M12-${cid}-${feld}`;

function baueUnternehmen(idx, raum) {
  const cid = `c-${String(idx).padStart(2, "0")}`;
  const einheiten = [
    { id: "e0", name: `${marke(cid, "E0")}`, standortId: "s0" },
    { id: "e1", name: `${marke(cid, "E1")}`, standortId: "s1" },
    { id: "pool0", name: `${marke(cid, "POOL")}`, standortId: "s0", pool: true },
  ];
  const standorte = [
    { id: "s0", name: `${marke(cid, "S0")}` },
    { id: "s1", name: `${marke(cid, "S1")}` },
  ];
  const rollen = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
  const profile = rollen.map((rolle, rIdx) => {
    const id = `u-${cid}-${rolle}`;
    const einheit = "e0";
    return {
      id,
      vorname: `V${idx}_${rIdx}`,
      nachname: marke(cid, `N_${rolle}`),
      rolle,
      bereich: einheit,
      status: "aktiv",
      eintritt: "2024-01-01",
      wochenstunden: 40,
      email: `${id}@beispiel.invalid`,
      telefon: `030-${100000 + idx * 10 + rIdx}`,
      mobil: `0170-${200000 + idx * 10 + rIdx}`,
      anschrift: marke(cid, `ADDR_${rolle}`),
      iban: `DE02${String(100000000000000000n + BigInt(idx * 100 + rIdx))}`,
      steuerId: `12345678${String(idx).padStart(2, "0")}${rIdx}`,
      sozialversicherung: marke(cid, `SV_${rolle}`),
      geburtsdatum: "1990-05-01",
      notiz: marke(cid, `NOTIZ_${rolle}`),
      mutterschutz: rolle === "mitarbeiter" ? { aktiv: true, von: tag(-10) } : undefined,
      schwerbehindert: rolle === "mitarbeiter" ? true : undefined,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: einheit }],
    };
  });
  const beschaeftigte = Array.from({ length: WORKERS_PER_COMPANY }, (_, wIdx) => {
    const id = `w-${cid}-${String(wIdx).padStart(2, "0")}`;
    const istS1 = wIdx >= 8 && wIdx < 13;
    const istPool = wIdx >= 13;
    const einheit = istPool ? "pool0" : istS1 ? "e1" : "e0";
    const transfer = wIdx === 12
      ? [{ ab: "2024-01-01", einheitId: "e0" }, { ab: tag(-180), einheitId: "e1" }]
      : [{ ab: "2024-01-01", einheitId: einheit }];
    return {
      id,
      vorname: `W${idx}_${wIdx}`,
      nachname: marke(cid, `WN_${wIdx}`),
      rolle: "mitarbeiter",
      bereich: einheit,
      springer: istPool,
      status: "aktiv",
      eintritt: "2024-01-01",
      wochenstunden: 38.5,
      email: `${id}@beispiel.invalid`,
      telefon: `030-${500000 + idx * 20 + wIdx}`,
      mobil: `0171-${600000 + idx * 20 + wIdx}`,
      anschrift: marke(cid, `WADDR_${wIdx}`),
      iban: `DE89${String(200000000000000000n + BigInt(idx * 100 + wIdx))}`,
      steuerId: `98765432${String(idx).padStart(2, "0")}${wIdx % 10}`,
      sozialversicherung: marke(cid, `WSV_${wIdx}`),
      geburtsdatum: "1988-03-14",
      notiz: marke(cid, `WNOTIZ_${wIdx}`),
      mutterschutz: wIdx === 9 ? { aktiv: true, von: tag(-5) } : undefined,
      schwerbehindert: wIdx === 10 ? true : undefined,
      zugehoerigkeit: transfer,
    };
  });
  return {
    id: cid,
    raum,
    name: marke(cid, "BETRIEB"),
    status: "aktiv",
    tarif: "pro",
    branche: "sicherheit",
    bundesland: "BE",
    einheiten,
    standorte,
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    personen: [...profile, ...beschaeftigte],
    abweichungen: {
      [`w-${cid}-00|${tag(2)}`]: "F",
      [`w-${cid}-08|${tag(2)}`]: "F",
    },
    erfassung: {
      [`u-${cid}-mitarbeiter|${tag(-1)}`]: { start: "06:00", ende: "14:00", notiz: marke(cid, "ERF_MA") },
      [`w-${cid}-08|${tag(-1)}`]: { start: "06:00", ende: "14:00", notiz: marke(cid, "ERF_S1") },
    },
    einstempeln: {},
    anfragen: [
      { id: `anq-${cid}`, typ: "urlaub", status: "offen", personId: `w-${cid}-08`, von: tag(10), bis: tag(12), text: marke(cid, "ANFRAGE") },
    ],
    wuensche: [{ id: `wu-${cid}`, personId: `w-${cid}-08`, datum: tag(15), art: "frei", text: marke(cid, "WUNSCH") }],
    abwesenheiten: [
      { id: `ab-${cid}`, personId: `w-${cid}-08`, art: "krank", von: tag(4), bis: tag(5), notiz: marke(cid, "KRANK") },
    ],
    krankmeldungen: [
      { id: `km-${cid}`, personId: `w-${cid}-08`, von: tag(4), bis: tag(5), notiz: marke(cid, "KM_NOTIZ"), status: "offen" },
    ],
    urlaubskonten: { [`w-${cid}-08`]: { rest: 20, vermerk: marke(cid, "UK") } },
    dienstbuch: [
      { id: `db0-${cid}`, datum: tag(-1), einheitId: "e0", text: marke(cid, "DB_E0") },
      { id: `db1-${cid}`, datum: tag(-1), einheitId: "e1", text: marke(cid, "DB_E1") },
    ],
    uebergaben: [
      { id: `ue0-${cid}`, datum: tag(-1), einheitId: "e0", text: marke(cid, "UE_E0") },
      { id: `ue1-${cid}`, datum: tag(-1), einheitId: "e1", text: marke(cid, "UE_E1") },
    ],
    wachbuch: {
      [`wb0-${cid}`]: { id: `wb0-${cid}`, einheitId: "e0", vonId: `u-${cid}-mitarbeiter`, text: marke(cid, "WB_E0") },
      [`wb1-${cid}`]: { id: `wb1-${cid}`, einheitId: "e1", vonId: `w-${cid}-08`, text: marke(cid, "WB_E1") },
    },
    notizen: {
      [`tag|${tag(-1)}`]: [
        { id: `nt0-${cid}`, einheitId: "e0", text: marke(cid, "NOTIZ_E0") },
        { id: `nt1-${cid}`, einheitId: "e1", text: marke(cid, "NOTIZ_E1") },
      ],
    },
    protokoll: [{ zeit: new Date().toISOString(), art: "test", text: marke(cid, "PROT") }],
  };
}

let wurzel, zustand, store, B, K, ZF, BZ, sitzungAnlegen, schutz, accounts, accAnm, pwReset, vertretungLib;
let datenHandler, lageHandler, wr4Handler, vertretungHandler, supportHandler, anmHandler;
let qaBtToken, qaBtCode, qaBtKonto;
let nr = 0;
const unternehmen = [];
const sitzungen = new Map(); // key: `${cid}:${rolle}` -> { token, raum, cid, idxInRoom }

async function call(handler, pfad, { methode = "GET", rumpf, token, headers = {} } = {}) {
  nr += 1;
  const h = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.120.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...headers,
  };
  if (methode !== "GET" && rumpf !== undefined) h["content-type"] = "application/json";
  const req = new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: h,
    ...(methode === "GET" || rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }),
  });
  const res = await handler(req, {});
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, text, json, headers: res.headers };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w12-daten-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w12-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w30-w12-rbac-2fa-0123456789abcdef";
  process.env.CENTRIC_REGELREGISTER_SCHREIBEN = "true";
  process.env.CENTRIC_VERTRAGSDATEN = "true";
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  delete process.env.CENTRIC_ABLOESEBUCH;
  delete process.env.CENTRIC_QA_MODUS;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  schutz = await import("../server/lib/schutz.mjs");
  accounts = await import("../server/lib/accounts.mjs");
  accAnm = await import("../server/lib/accountanmeldung.mjs");
  pwReset = await import("../server/lib/passwortzuruecksetzen.mjs");
  vertretungLib = await import("../server/lib/kontowiederherstellung-vertretung.mjs");

  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  lageHandler = (await import("../server/funktionen/lage.mjs")).default;
  wr4Handler = (await import("../server/funktionen/betreiber-wr4-status.mjs")).default;
  vertretungHandler = (await import("../server/funktionen/vertretung.mjs")).default;
  supportHandler = (await import("../server/funktionen/supportzugriff.mjs")).default;
  anmHandler = (await import("../server/funktionen/anmeldung.mjs")).default;

  // 4 Räume × 5 Unternehmen = 20 Unternehmen, 100 Profile, 320 Multi-Standort-Beschäftigte
  for (let r = 0; r < RAEUME.length; r++) {
    const raum = RAEUME[r];
    const mandanten = [];
    for (let c = 0; c < COMPANIES_PER_ROOM; c++) {
      const idx = r * COMPANIES_PER_ROOM + c;
      const m = baueUnternehmen(idx, raum);
      mandanten.push(m);
      unternehmen.push({ idx, cid: m.id, raum, betrieb: c });
    }
    await B.bestandSchreiben(store, raum, { version: 9, stand: 1, session: null, mandanten }, { durch: "W12-Setup" });
  }
  await store.setJSON("selbststarts", [
    { raum: RAEUME[1], name: "Fremdraum 1" },
    { raum: RAEUME[2], name: "Fremdraum 2" },
  ]);

  // 100 Nutzerprofile als aktive Arbeitssitzungen
  const rollen = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
  for (const u of unternehmen) {
    for (const rolle of rollen) {
      const personId = `u-${u.cid}-${rolle}`;
      const ks = `w12-${u.cid}-${rolle}`;
      await K.kontoSchreiben(store, ks, {
        bestand: u.raum,
        name: `Test ${u.cid} ${rolle}`,
        rolle,
        person: personId,
        betrieb: u.betrieb,
        mandantId: u.cid,
        angelegt: new Date().toISOString(),
      });
      const s = await sitzungAnlegen({
        bestand: u.raum,
        name: `Test ${u.cid} ${rolle}`,
        rolle,
        person: personId,
        betrieb: u.betrieb,
        mandantId: u.cid,
        einheit: rolle === "subplaner" ? "e0" : null,
        konto: ks,
        zweifaktor: true,
      }, 12 * 3600 * 1000);
      sitzungen.set(`${u.cid}:${rolle}`, { ...s, ...u, personId, konto: ks });
    }
  }

  // Raumgebundener Betreiber in RAEUME[0] mit echtem TOTP-2FA
  vi.useFakeTimers({ toFake: ["Date"] });
  qaBtKonto = "w12-qa-betreiber-r0";
  await K.kontoSchreiben(store, qaBtKonto, {
    bestand: RAEUME[0],
    name: "QA Betreiber R0",
    rolle: "betreiber",
    person: null,
    betrieb: null,
    mandantId: null,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const fid = BZ.betreiberZweifaktorId(qaBtKonto);
  const beg = await ZF.zweifaktorBeginnen(store, fid, "QA Betreiber R0");
  const geheim = ZF.base32Dekodieren(beg.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(store, fid, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  qaBtCode = () => {
    ms += 30_000;
    vi.setSystemTime(new Date(ms));
    return ZF.hotp(geheim, ZF.schrittZu(ms));
  };
  const btSitz = await sitzungAnlegen({
    bestand: RAEUME[0],
    name: "QA Betreiber R0",
    rolle: "betreiber",
    person: null,
    betrieb: null,
    mandantId: null,
    einheit: null,
    konto: qaBtKonto,
    zweifaktor: true,
  }, 2 * 3600 * 1000);
  qaBtToken = btSitz.token;

  // Vertragsdatensatz im Fremdraum RAEUME[1] für Cross-Room-Check
  const { vertragAnlegen } = await import("../server/lib/vertragsstatus.mjs");
  const { vertragSchreiben } = await import("../server/lib/vertragsstatus-ablage.mjs");
  const v0 = vertragAnlegen({ raum: RAEUME[0], mandantId: "c-00", heute: tag(0), durch: "setup", startStatus: "aktiv" });
  const v1 = vertragAnlegen({ raum: RAEUME[1], mandantId: "c-05", heute: tag(0), durch: "setup", startStatus: "aktiv" });
  if (v0.ok) await vertragSchreiben(store, v0.vertrag, { mitAnker: true });
  if (v1.ok) await vertragSchreiben(store, v1.vertrag, { mitAnker: true });
}, 60000);

afterEach(() => {
  delete process.env.CENTRIC_QA_MODUS;
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_QA_MODUS;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("1. 20 Unternehmen / 100 Profile / 320 Multi-Standort-Beschäftigte — Mandanten- & Rollen-Matrix", () => {
  it("enthält genau 20 Unternehmen, 100 Nutzerprofile und 320 zusätzliche Multi-Standort-Beschäftigte", async () => {
    let gesamtUnternehmen = 0;
    let gesamtProfile = 0;
    let gesamtWorkers = 0;
    for (const r of RAEUME) {
      const g = await B.bestandLesenStreng(store, r);
      gesamtUnternehmen += g.bestand.mandanten.length;
      for (const m of g.bestand.mandanten) {
        gesamtProfile += m.personen.filter((p) => p.id.startsWith("u-")).length;
        gesamtWorkers += m.personen.filter((p) => p.id.startsWith("w-")).length;
      }
    }
    expect(gesamtUnternehmen).toBe(20);
    expect(gesamtProfile).toBe(20 * PROFILES_PER_COMPANY);
    expect(gesamtWorkers).toBe(20 * WORKERS_PER_COMPANY);
  });

  it("20×19 Cross-Tenant-IDOR-Matrix: GET /api/bestand liefert jedem Mandanten ausschließlich eigene Daten", async () => {
    for (const u of unternehmen) {
      const s = sitzungen.get(`${u.cid}:leitung`);
      const fremd = unternehmen[(u.idx + 1) % unternehmen.length];
      const res = await call(datenHandler, `/api/bestand?mandantId=${fremd.cid}&betrieb=${fremd.betrieb}&bestand=${fremd.raum}`, { token: s.token });
      expect(res.status).toBe(200);
      expect(res.json.bestand.mandanten).toHaveLength(1);
      expect(res.json.bestand.mandanten[0].id).toBe(u.cid);
      for (const other of unternehmen) {
        if (other.cid === u.cid) continue;
        expect(res.text).not.toContain(`M12-${other.cid}-`);
      }
    }
  });

  it("Cross-Tenant-Schreibangriff: PUT /api/bestand mit fremdem Mandanten wird abgewiesen ohne Fremddaten zu ändern", async () => {
    const lt0 = sitzungen.get("c-00:leitung");
    const get0 = await call(datenHandler, "/api/bestand", { token: lt0.token });
    expect(get0.status).toBe(200);
    const fremdGleichRaum = "c-01";
    const fremdAndererRaum = "c-05";
    const vor01 = JSON.stringify((await B.bestandLesenStreng(store, RAEUME[0])).bestand.mandanten.find((m) => m.id === fremdGleichRaum));
    const vor05 = JSON.stringify((await B.bestandLesenStreng(store, RAEUME[1])).bestand.mandanten.find((m) => m.id === fremdAndererRaum));

    const r1 = await call(datenHandler, "/api/bestand", {
      methode: "PUT",
      token: lt0.token,
      rumpf: { etag: get0.json.etag, bestand: { version: 9, stand: 1, mandanten: [{ id: fremdGleichRaum, name: "GEKAPERT" }] } },
    });
    expect(r1.status).toBe(403);

    const r2 = await call(datenHandler, "/api/bestand", {
      methode: "PUT",
      token: lt0.token,
      rumpf: { etag: get0.json.etag, bestand: { version: 9, stand: 1, mandanten: [{ id: fremdAndererRaum, name: "GEKAPERT" }] } },
    });
    expect(r2.status).toBe(403);

    const nach01 = JSON.stringify((await B.bestandLesenStreng(store, RAEUME[0])).bestand.mandanten.find((m) => m.id === fremdGleichRaum));
    const nach05 = JSON.stringify((await B.bestandLesenStreng(store, RAEUME[1])).bestand.mandanten.find((m) => m.id === fremdAndererRaum));
    expect(nach01).toBe(vor01);
    expect(nach05).toBe(vor05);
  });

  it("betriebsrat: read-only und frei von Kontakt-, Bank-, Steuer-, Gesundheits- und Ist-Einzeldaten", async () => {
    const br = sitzungen.get("c-00:betriebsrat");
    const res = await call(datenHandler, "/api/bestand", { token: br.token });
    expect(res.status).toBe(200);
    const m = res.json.bestand.mandanten[0];
    expect(m.id).toBe("c-00");
    // Verbotene Sammlungen und Felder
    expect(Object.keys(m.erfassung || {})).toHaveLength(0);
    expect(Object.keys(m.urlaubskonten || {})).toHaveLength(0);
    expect(m.krankmeldungen || []).toHaveLength(0);
    expect(m.anfragen || []).toHaveLength(0);
    expect(m.wuensche || []).toHaveLength(0);
    expect(m.dienstbuch || []).toHaveLength(0);
    expect(m.uebergaben || []).toHaveLength(0);
    expect(Object.keys(m.wachbuch || {})).toHaveLength(0);
    expect(m.protokoll || []).toHaveLength(0);
    for (const p of m.personen) {
      if (p.id === br.personId) continue;
      expect(p.email).toBeUndefined();
      expect(p.telefon).toBeUndefined();
      expect(p.mobil).toBeUndefined();
      expect(p.anschrift).toBeUndefined();
      expect(p.iban).toBeUndefined();
      expect(p.steuerId).toBeUndefined();
      expect(p.sozialversicherung).toBeUndefined();
      expect(p.geburtsdatum).toBeUndefined();
      expect(p.mutterschutz).toBeUndefined();
      expect(p.schwerbehindert).toBeUndefined();
      expect(p.notiz).toBeUndefined();
    }
    expect(res.text).not.toContain("DE89");
    expect(res.text).not.toContain("WSV_");
    expect(res.text).not.toContain("KM_NOTIZ");
    expect(res.text).not.toContain("ERF_S1");

    // Schreibversuch (Read-only)
    const put = await call(datenHandler, "/api/bestand", {
      methode: "PUT",
      token: br.token,
      rumpf: { etag: res.json.etag, bestand: { ...res.json.bestand, mandanten: [{ ...m, name: "BR-UNZULAESSIG" }] } },
    });
    expect(put.status).toBe(403);
    expect((await call(datenHandler, "/api/vollausgabe", { token: br.token })).status).toBe(403);
  });

  it("subplaner (objektleitung/standort): auf e0 begrenzt, kein Zugriff auf s1/e1-Daten oder -Dienstpläne", async () => {
    const sv = sitzungen.get("c-00:subplaner");
    const res = await call(datenHandler, "/api/bestand", { token: sv.token });
    expect(res.status).toBe(200);
    const m = res.json.bestand.mandanten[0];
    const pS1 = m.personen.find((p) => p.id === "w-c-00-08");
    const pPool = m.personen.find((p) => p.id === "w-c-00-13");
    const pTransferAlt = m.personen.find((p) => p.id === "w-c-00-12");
    expect(pS1.sichtbereich).toBe("fremd");
    expect(pS1.email).toBeUndefined();
    expect(pS1.telefon).toBeUndefined();
    expect(pS1.iban).toBeUndefined();
    expect(pS1.notiz).toBeUndefined();
    expect(pPool.sichtbereich).toBe("pool");
    expect(pTransferAlt.sichtbereich).toBe("fremd");
    expect(res.text).not.toContain("DB_E1");
    expect(res.text).not.toContain("UE_E1");
    expect(res.text).not.toContain("WB_E1");
    expect(res.text).not.toContain("NOTIZ_E1");
    expect(res.text).not.toContain("ERF_S1");

    // Versuch, Dienstplan in fremdem Standort (e1) zu ändern
    const put = await call(datenHandler, "/api/bestand", {
      methode: "PUT",
      token: sv.token,
      rumpf: {
        etag: res.json.etag,
        bestand: {
          ...res.json.bestand,
          mandanten: [{ ...m, abweichungen: { ...m.abweichungen, [`w-c-00-08|${tag(3)}`]: "F" } }],
        },
      },
    });
    expect(put.status).toBe(403);
  });

  it("horizontale & vertikale Eskalation blockiert (mitarbeiter/planer/leitung)", async () => {
    const ma = sitzungen.get("c-00:mitarbeiter");
    const pl = sitzungen.get("c-00:planer");
    const lt = sitzungen.get("c-00:leitung");

    expect((await call(datenHandler, "/api/auskunft?person=w-c-00-08", { token: ma.token })).status).toBe(403);
    expect((await call(datenHandler, "/api/auskunft?person=u-c-01-leitung", { token: lt.token })).status).toBe(404);
    expect((await call(datenHandler, "/api/vollausgabe", { token: ma.token })).status).toBe(403);
    expect((await call(datenHandler, "/api/vollausgabe", { token: pl.token })).status).toBe(403);
    expect((await call(datenHandler, "/api/zugaenge", { methode: "POST", token: lt.token, rumpf: { bestand: RAEUME[0], eintraege: [{ rolle: "mitarbeiter", personId: "w-c-00-00" }] } })).status).toBe(403);

    // Planer darf keine zweite Leitung/Planer ernennen
    const plGet = await call(datenHandler, "/api/bestand", { token: pl.token });
    const plM = plGet.json.bestand.mandanten[0];
    const eskalation = await call(datenHandler, "/api/bestand", {
      methode: "PUT",
      token: pl.token,
      rumpf: {
        etag: plGet.json.etag,
        bestand: {
          ...plGet.json.bestand,
          mandanten: [{
            ...plM,
            personen: plM.personen.map((p) => (p.id === pl.personId ? { ...p, rolle: "leitung" } : p)),
          }],
        },
      },
    });
    expect(eskalation.status).toBe(403);
  });
});

describe("2. QA-Raum-Isolation (Regression für alle behobenen Lücken in daten/lage/wr4/vertretung)", () => {
  it("sperrt raumgebundene QA-Betreiber auf allen betreiberfähigen Endpunkten gegen Fremdräume und globale Daten", async () => {
    process.env.CENTRIC_QA_MODUS = "1";

    const checkQa = async (pfad, opts = {}) => {
      const r = await call(opts.handler || datenHandler, pfad, { ...opts, token: qaBtToken });
      expect(r.status, `${opts.methode || "GET"} ${pfad}`).toBe(403);
      expect(r.json?.code, `${opts.methode || "GET"} ${pfad}`).toBe("QA_RAUM_VERWEIGERT");
    };

    await checkQa("/api/zugaenge", { methode: "POST", rumpf: { bestand: RAEUME[1], eintraege: [{ rolle: "mitarbeiter", personId: "w-c-05-00" }], zweifaktor: qaBtCode() } });
    await checkQa(`/api/raum-loeschen-vorschau?bestand=${RAEUME[1]}`);
    await checkQa("/api/raum-loeschen", { methode: "POST", rumpf: { bestand: RAEUME[1], bestaetigung: "X", vorschau: "Y" } });
    await checkQa(`/api/zugaenge-uebersicht?bestand=${RAEUME[1]}`);
    await checkQa("/api/bestand-anlegen", { methode: "POST", rumpf: { neu: true, vorlage: "leer", name: "QA-Ausbruch" } });
    await checkQa("/api/bestand-anlegen", { methode: "POST", rumpf: { bestand: "qa-w12-fremd-neu", vorlage: "leer", name: "QA-Ausbruch" } });
    await checkQa("/api/regelregister");
    await checkQa("/api/regelregister-aendern", { methode: "POST", rumpf: { aktion: "vorschau", antrag: {}, zweifaktor: qaBtCode() } });
    await checkQa(`/api/vertraege?raum=${RAEUME[1]}&mandantId=c-05`);
    await checkQa("/api/vertrag-aendern", { methode: "POST", rumpf: { aktion: "anlegen", raum: RAEUME[1], mandantId: "c-05", zweifaktor: qaBtCode() } });
    await checkQa("/api/identitaetsklaerung-oeffnen", { methode: "POST", rumpf: { raum: RAEUME[1], mandantId: "c-05", zweifaktor: qaBtCode() } });
    await checkQa("/api/identitaetsklaerung", { methode: "POST", rumpf: { raum: RAEUME[1], mandantId: "c-05", person: "u-c-05-leitung", aktion: "bestaetigen", art: "persoenlich-bekannt", zweifaktor: qaBtCode() } });
    await checkQa("/api/personentrennung", { methode: "POST", rumpf: { raum: RAEUME[1], mandantId: "c-05", a: "a", b: "b", aktion: "trennen", art: "persoenlich-bekannt", zweifaktor: qaBtCode() } });
    await checkQa("/lage", { handler: lageHandler });
    await checkQa("/lage", { handler: lageHandler, methode: "POST", rumpf: { aktion: "mail", adresse: "x@beispiel.invalid" } });
    await checkQa("/api/betreiber/wr4/status", { handler: wr4Handler });

    // Listen liefern ausschließlich eigenen Raum (0 Fremdraum-Lecks)
    const vertraege = await call(datenHandler, "/api/vertraege", { token: qaBtToken });
    expect(vertraege.status).toBe(200);
    expect(vertraege.json.vertraege.every((v) => v.raum === RAEUME[0])).toBe(true);
    expect(vertraege.text).not.toContain(RAEUME[1]);

    const klaer = await call(datenHandler, "/api/identitaetsklaerungen", { token: qaBtToken });
    expect(klaer.status).toBe(200);
    expect(klaer.text).not.toContain(RAEUME[1]);
    expect(klaer.text).not.toContain("Fremdraum 1");

    // eigener Raum bleibt in Übersicht zugänglich
    const eigenUeb = await call(datenHandler, `/api/zugaenge-uebersicht?bestand=${RAEUME[0]}`, { token: qaBtToken });
    expect(eigenUeb.status).toBe(200);
  });

  it("sperrt support-Sonderzugang auf Betreiberwegen und ohne aktiven Kunden-Grant", async () => {
    const sup = await sitzungAnlegen({
      bestand: RAEUME[0],
      name: "Support Test",
      rolle: "betreiber",
      person: null,
      betrieb: null,
      mandantId: null,
      einheit: null,
      konto: qaBtKonto,
      zweifaktor: true,
      support: true,
    }, 3600 * 1000);
    expect((await call(lageHandler, "/lage", { token: sup.token })).status).toBe(403);
    expect((await call(wr4Handler, "/api/betreiber/wr4/status", { token: sup.token })).status).toBe(403);
    expect((await call(datenHandler, "/api/zugaenge", { methode: "POST", token: sup.token, rumpf: { bestand: RAEUME[0], eintraege: [{ rolle: "mitarbeiter", personId: "w-c-00-00" }] } })).status).toBe(403);
    expect((await call(datenHandler, `/api/zugaenge-uebersicht?bestand=${RAEUME[0]}`, { token: sup.token })).status).toBe(403);
    expect((await call(datenHandler, "/api/vertraege", { token: sup.token })).status).toBe(403);
    expect((await call(datenHandler, "/api/regelregister", { token: sup.token })).status).toBe(403);
    expect((await call(datenHandler, "/api/identitaetsklaerungen", { token: sup.token })).status).toBe(403);
    expect((await call(supportHandler, `/api/support-einsicht?raum=${RAEUME[0]}&mandantId=c-00&grantId=sg-000000000000000000000000`, { token: qaBtToken })).status).toBe(404);
  });
});

describe("3. Zugänge, 2FA Anti-Replay, Sitzungsende, Session-Fixation, CSRF & Rate-Limits", () => {
  it("TOTP Anti-Replay: derselbe 6-stellige Code wird beim zweiten Mal abgewiesen", async () => {
    const id = "w12-totp-replay-check";
    const beg = await ZF.zweifaktorBeginnen(store, id, "Replay");
    const geheim = ZF.base32Dekodieren(beg.geheimnis);
    const ms = Date.now();
    const code1 = ZF.hotp(geheim, ZF.schrittZu(ms));
    await ZF.zweifaktorBestaetigen(store, id, code1, ms);
    const replay = await ZF.zweifaktorPruefen(store, id, { code: code1, nachweisErlaubt: false, ms });
    expect(replay.ok).toBe(false);
    expect(replay.grund).toBe("wiederholt");
    const code2 = ZF.hotp(geheim, ZF.schrittZu(ms + 30_000));
    const ok2 = await ZF.zweifaktorPruefen(store, id, { code: code2, nachweisErlaubt: false, ms: ms + 30_000 });
    expect(ok2.ok).toBe(true);
    const replay2 = await ZF.zweifaktorPruefen(store, id, { code: code2, nachweisErlaubt: false, ms: ms + 30_000 });
    expect(replay2.ok).toBe(false);
    expect(replay2.grund).toBe("wiederholt");
  });

  it("Sitzungsende: POST /api/abmelden entwertet das Token sofort", async () => {
    const s = await sitzungAnlegen({
      bestand: RAEUME[0],
      name: "Abmelden Test",
      rolle: "mitarbeiter",
      person: "u-c-00-mitarbeiter",
      betrieb: 0,
      mandantId: "c-00",
      zweifaktor: true,
    }, 3600 * 1000);
    expect((await call(datenHandler, "/api/bestand", { token: s.token })).status).toBe(200);
    expect((await call(datenHandler, "/api/abmelden", { methode: "POST", token: s.token })).status).toBe(200);
    expect((await call(datenHandler, "/api/bestand", { token: s.token })).status).toBe(401);
  });

  it("Session-Fixation & Passwort-Reset: Altcookie wird widerrufen, Reset-Token ist einmalig", async () => {
    const mail = "w12-fixation@beispiel.invalid";
    const pw1 = "StarkesTestPasswort!2026";
    const pw2 = "NeuesTestPasswort!2027";
    const { passwortAblegen } = await import("../server/lib/passwoerter.mjs");
    const acc = await accounts.accountAnlegen(store, { email: mail, status: "aktiv" });
    await accounts.passwortSetzen(store, acc.account.id, await passwortAblegen(pw1));
    await accounts.emailBestaetigen(store, acc.account.id);

    const login1 = await accAnm.anmelden(store, { email: mail, passwort: pw1 });
    expect(login1.ok).toBe(true);
    const cookie1 = `__Host-centric_konto=${login1.token}`;

    // Login mit mitgebrachtem altem Cookie → altes widerrufen, neues Merkmal gesetzt
    const login2 = await call(anmHandler, "/api/account/anmelden", {
      methode: "POST",
      rumpf: { email: mail, passwort: pw1 },
      headers: { cookie: cookie1 },
    });
    expect(login2.status).toBe(200);
    const setCookie = login2.headers.get("set-cookie") || "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Strict");
    expect((await accAnm.sitzungPruefen(store, login1.token)).ok).toBe(false);

    // Passwort-Reset mit Einmal-Token
    let capturedLink = "";
    const resetReq = await pwReset.passwortVergessen(store, {
      email: mail,
      versand: async (_an, _betr, text) => { capturedLink = text; return { ok: true, trocken: true }; },
    });
    expect(resetReq.fall).toBe("gesendet-trocken");
    const tokenMatch = /#token=([A-Za-z0-9_-]+)/.exec(capturedLink);
    expect(tokenMatch).not.toBeNull();
    const resetToken = tokenMatch[1];

    const rOk = await pwReset.passwortZuruecksetzen(store, { token: resetToken, passwort: pw2 });
    expect(rOk.ok).toBe(true);
    const rReplay = await pwReset.passwortZuruecksetzen(store, { token: resetToken, passwort: "NochEinPasswort!2028" });
    expect(rReplay.ok).toBe(false);
    expect((await accAnm.anmelden(store, { email: mail, passwort: pw1 })).ok).toBe(false);
    expect((await accAnm.anmelden(store, { email: mail, passwort: pw2 })).ok).toBe(true);
  });

  it("CSRF/Herkunft & Rate-Limit: fremder Origin, null-Origin und fehlender Origin (Cookie) werden blockiert; Brute-Force trifft 429", async () => {
    expect(schutz.herkunftErlaubt(new Request(`http://${WIRT}/api/bestand`, { method: "PUT", headers: { host: WIRT, origin: "https://boese.example" } }))).toBe(false);
    expect(schutz.herkunftErlaubt(new Request(`http://${WIRT}/api/bestand`, { method: "PUT", headers: { host: WIRT, origin: "null" } }))).toBe(false);
    expect(schutz.herkunftErlaubt(new Request(`https://${WIRT}/api/bestand`, { method: "PUT", headers: { host: WIRT, origin: `http://${WIRT}` } }))).toBe(false);
    expect(schutz.herkunftStreng(new Request(`http://${WIRT}/api/account/anmelden`, { method: "POST", headers: { host: WIRT } }))).toBe(false);
    expect(schutz.herkunftStreng(new Request(`http://${WIRT}/api/account/anmelden`, { method: "POST", headers: { host: WIRT, "sec-fetch-site": "cross-site", origin: `http://${WIRT}` } }))).toBe(false);
    expect(schutz.herkunftStreng(new Request(`http://${WIRT}/api/account/anmelden`, { method: "POST", headers: { host: WIRT, "sec-fetch-site": "same-site", origin: `http://${WIRT}` } }))).toBe(false);

    let hit429 = false;
    for (let i = 0; i < 12; i++) {
      const r = await call(datenHandler, "/api/anmelden", {
        methode: "POST",
        rumpf: { zugangscode: `FAKE-${String(i).padStart(4, "0")}-RATE` },
        headers: { "x-forwarded-for": "10.250.250.9" },
      });
      if (r.status === 429) {
        expect(r.headers.get("retry-after")).toBeTruthy();
        hit429 = true;
        break;
      }
    }
    expect(hit429).toBe(true);
  });

  it("vertretung: qaRaum sperrt Rückrufweg-Hinterlegung für fremden Raum", async () => {
    // Im QA-Modus mit temporär gebundenem Ablösebuch-Stub
    process.env.CENTRIC_QA_MODUS = "1";
    process.env.CENTRIC_ABLOESEBUCH = "true";
    process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true";
    await ZF.abloesebuchQuelle({
      pruefen: async () => false,
      vermerken: async () => ({ geschrieben: true }),
    });
    try {
      const res = await call(vertretungHandler, "/api/vertretung/rueckrufweg-hinterlegen", {
        methode: "POST",
        token: qaBtToken,
        rumpf: { bestand: RAEUME[1], mandantId: "c-05", bezug: "AZ-W12", person: "vp-test", zweifaktor: qaBtCode() },
      });
      expect(res.status).toBe(403);
      expect(res.json?.code).toBe("QA_RAUM_VERWEIGERT");
    } finally {
      ZF.abloesebuchQuelle(undefined);
      delete process.env.CENTRIC_ABLOESEBUCH;
      delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
    }
  });
});
