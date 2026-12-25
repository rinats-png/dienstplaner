/* ==========================================================================
   P27-W11 — SYNTHETISCHE TRANSPORT-STUB-E2E-PRUEFUNG (03.01 / 03.07 / PB-39)

   Geprüft über die echten Handler (zustellung.mjs, einladung-stapel.mjs,
   einladung.mjs, daten.mjs) und die echte Versandkette (post.mjs, versand.mjs,
   mailbestaetigung.mjs, einladung-stapel.mjs, webpush.mjs, push-betrieb.mjs).
   Ersetzt sind ausschließlich die Netzgrenzen (`globalThis.fetch` für Resend,
   `web-push` für Push-Dienste). Kein echtes Netz, keine echten Adressen,
   keine Geheimnisse, Wegwerfablage, feste Uhr (`Date`).

   Abdeckung:
   - 03.01: Mailbestätigung E2E, Wiederholung mit Backoff (503 / Netz / 429),
            Hard-Bounce (422 invalid_to_address) vs. Konfiguration/Validation,
            Ratenbegrenzung (429), 0 PII-/Token-/Link-/Geheimnislecks.
   - 03.07: Stapeleinladung (einladung-stapel), ungültige/doppelte Zeilen,
            Rollen-/Demo-/Herkunftsschranken (401/403), Vorschau im Demoraum,
            Idempotenz, Wiederholen nach Neustart, Konfigurationshalt, Einlösen.
   - PB-39: Push-/Mail-Zustellung, CENTRIC_PUSH_ZUSTELLUNG_SPERRE fail-closed,
            Erlöschen (410) & SSRF-Abweisung, Warteschlangengrenzen.
   ========================================================================== */

import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const wp = vi.hoisted(() => ({ gesendet: [], antwort: null }));
vi.mock("web-push", () => ({
  setVapidDetails: () => {},
  sendNotification: async (anmeldung, nutzlast, opt) => {
    wp.gesendet.push({ anmeldung, nutzlast, opt });
    if (wp.antwort) {
      const a = typeof wp.antwort === "function" ? wp.antwort(anmeldung, nutzlast, opt) : wp.antwort;
      if (a instanceof Error) throw a;
    }
    return { statusCode: 201 };
  },
}));

const WIRT = "127.0.0.1:3000";
const RAUM = "p27w11-raum";
const DEMO_RAUM = "demo-p27w11";
const START = Date.parse("2026-12-20T09:00:00.000Z");
const TEST_KEY = ["schluessel", "nur", "synthetisch", "resend", "0001"].join("-");
const TEST_VAPID_PUB = ["vapid", "oeffentlich", "synthetisch", "0001"].join("-");
const TEST_VAPID_PRIV = ["vapid", "privat", "synthetisch", "0001"].join("-");
const TEST_ABSENDER = "CENTRIC <noreply@example.invalid>";
const TEST_PFEFFER = ["pfeffer", "nur", "synthetisch", "p27w11", "0123456789"].join("-");
const GEHEIM_TITEL = "GEHEIME-DIAGNOSE-991";
const GEHEIM_TEXT = "Sensibler Klartext darf niemals hinausgehen 991";
const GEHEIM_BETRIEB = "Klinik-GEHEIM-P27";
const PUSH_TOKEN_GEHEIM = ["GEHEIMER", "PUSH", "TOKEN", "7742"].join("-");
const SPERREN = ["CENTRIC_PUSH_ANMELDUNG_SPERRE", "CENTRIC_PUSH_ZUSTELLUNG_SPERRE"];

const echtesFetch = globalThis.fetch;
const URSPRUNG_ENV = { ...process.env };
const URSPRUNG_GRENZEN = {};

let wurzel, laden, spurStore, daten, zustellung, einladung, stapel;
let B, V, MB, S, PB, SC, kontoSchreiben, ablageSchluessel;
let nr = 0;
let fetchAufrufe = [];
let fetchReaktion = () => ({ status: 200, json: { id: "mail-ok" } });
let gespeicherteAntworten = [];
let konsolenTexte = [];
let bekannteMailCodes = [];
let bekannteZugangscodes = [];
let bekannteStapelToken = [];
let bekannteEinzelToken = [];
let consoleSpies = [];

const vor = (sekunden) => vi.setSystemTime(Date.now() + sekunden * 1000);
const mailEnvAn = () => {
  process.env.RESEND_API_KEY = TEST_KEY;
  process.env.CENTRIC_ABSENDER = TEST_ABSENDER;
  delete process.env.CENTRIC_MAIL_WEG;
};
const pushEnvAn = () => {
  process.env.VAPID_PUBLIC = TEST_VAPID_PUB;
  process.env.VAPID_PRIVATE = TEST_VAPID_PRIV;
};
const sperrenSetzen = (belegung = {}) => {
  for (const n of SPERREN) delete process.env[n];
  Object.assign(process.env, belegung);
};

function fetchStubInstallieren() {
  globalThis.fetch = async (url, opt = {}) => {
    const ziel = String(url);
    if (ziel !== "https://api.resend.com/emails") {
      throw new Error(`Unerwarteter Netzzugriff blockiert: ${ziel}`);
    }
    const rumpf = opt.body ? JSON.parse(String(opt.body)) : {};
    const eintrag = {
      url: ziel,
      methode: opt.method || "GET",
      kopf: opt.headers || {},
      rumpf,
    };
    fetchAufrufe.push(eintrag);
    const reaktion = await fetchReaktion(eintrag, fetchAufrufe.length);
    if (reaktion instanceof Error) throw reaktion;
    const status = reaktion.status ?? 200;
    const text = reaktion.text !== undefined ? reaktion.text : JSON.stringify(reaktion.json ?? {});
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => text,
      json: async () => {
        if (reaktion.kaputtJson) throw new Error("kaputtes JSON");
        return reaktion.json !== undefined ? reaktion.json : JSON.parse(text);
      },
    };
  };
}

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token, origin = `http://${WIRT}` } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    "x-forwarded-for": `10.42.${Math.floor(nr / 250)}.${nr % 250}`,
  };
  if (origin !== null) kopf.origin = origin;
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await handler(
    new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    }),
    {},
  );
  const roh = await res.text();
  gespeicherteAntworten.push(roh);
  let json = {};
  try { json = JSON.parse(roh); } catch { /* leer */ }
  return { status: res.status, roh, kopf: res.headers, ...json };
};

const person = (id, rolle, extra = {}) => ({
  id,
  vorname: `KlarnameV${id}`,
  nachname: `KlarnameN${id}`,
  rolle,
  bereich: "e1",
  status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  email: `${id}@example.invalid`,
  ...extra,
});

const nachricht = (id, personId, extra = {}) => ({
  id,
  personId,
  art: "planFreigegeben",
  titel: GEHEIM_TITEL,
  text: GEHEIM_TEXT,
  ziel: "meine",
  zeit: "heute",
  erstellt: new Date().toISOString(),
  gelesen: false,
  dringend: false,
  ...extra,
});

const betrieb = (id, name, personen, nachrichten = []) => ({
  id,
  name,
  status: "aktiv",
  tarif: "pro",
  einheiten: [{ id: "e1" }],
  standorte: [],
  dienstarten: [{ id: "F", name: "F" }],
  personen,
  abweichungen: {},
  anfragen: [],
  notrufe: [],
  nachrichten,
  dienstbuch: [],
  abwesenheiten: [],
});

async function bestandMutieren(raum, fn) {
  const g = await B.bestandLesen(laden(), raum);
  const kopie = structuredClone(g.bestand);
  fn(kopie);
  await B.bestandSchreiben(laden(), raum, kopie, { durch: "Pruefung" });
}

async function nachrichtAnlegen(raum, mandantId, msg) {
  await bestandMutieren(raum, (b) => {
    const m = b.mandanten.find((x) => x.id === mandantId);
    m.nachrichten.push(msg);
  });
}

async function adressenBestaetigen(raum, ausnahmen = new Set()) {
  const g = await B.bestandLesen(laden(), raum);
  for (const m of g.bestand.mandanten) {
    for (const p of m.personen) {
      const an = MB.personAdresse(p);
      if (an && !ausnahmen.has(p.id)) {
        await laden().setJSON(MB.bestaetigtSchluessel(raum, m.id, p.id), {
          adresse: MB.adressWert(an),
          am: new Date().toISOString(),
        });
      }
    }
  }
}

async function sitzung(code, rolle, personId, { raum = RAUM, betriebNr = 0, mandantId = "m-a", demo = false } = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `Konto-${code}`,
    bestand: raum,
    rolle,
    person: personId,
    betrieb: betriebNr,
    ...(mandantId ? { mandantId } : {}),
    demo,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.status, a.roh).toBe(200);
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};

const codeAusMail = (text) => {
  const treffer = /Bestätigungscode: ([A-Z0-9-]+)/.exec(String(text || ""));
  if (treffer) bekannteMailCodes.push(treffer[1]);
  return treffer ? treffer[1] : null;
};

const tokenAusMail = (text) => {
  const treffer = /#einladung=([A-Za-z0-9_%-]+)/.exec(String(text || ""));
  if (!treffer) return null;
  const tok = decodeURIComponent(treffer[1]);
  bekannteStapelToken.push(tok);
  return tok;
};

const statusLesen = (raum, mandantId, nid, kanal) =>
  laden().get(V.statusSchluessel(raum, mandantId, nid, kanal), { type: "json" });
const warteLesen = (raum, mandantId, nid, kanal) =>
  laden().get(V.warteSchluessel(raum, mandantId, nid, kanal), { type: "json" });
const sperreLesen = (raum, mandantId, personId) =>
  laden().get(V.sperrSchluessel(raum, mandantId, personId), { type: "json" });

const T = {};
const BEST_LEITUNG = { zugangscode: "P27L-EITG-0001" };
const alleGrenzenAuf = () => {
  for (const art of Object.keys(SC.GRENZEN)) {
    if (art === "einladung" || art === "einladung-nachweis") continue;
    SC.GRENZEN[art] = { ...SC.GRENZEN[art], versuche: 100000 };
  }
};
const neuAnmelden = async () => {
  T.leitung = await sitzung(BEST_LEITUNG.zugangscode, "leitung", "al");
  T.planer = await sitzung("P27P-LANR-0002", "planer", "ap");
  T.subplaner = await sitzung("P27S-UBPL-0003", "subplaner", "as");
  T.ma1 = await sitzung("P27M-ITA1-0004", "mitarbeiter", "m1");
  T.ma2 = await sitzung("P27M-ITA2-0005", "mitarbeiter", "m2");
  T.maOhne = await sitzung("P27M-OHNE-0006", "mitarbeiter", "ohne");
  T.br = await sitzung("P27R-BRAT-0007", "betriebsrat", "br");
  T.betreiber = await sitzung("P27B-ETRB-0008", "betreiber", null, { mandantId: null });
  T.demoLeitung = await sitzung("P27D-EMOL-0009", "leitung", "al", { demo: true });
  T.demoRaumLeitung = await sitzung("P27D-RAUM-0010", "leitung", "dl", { raum: DEMO_RAUM, mandantId: "m-d" });
  T.hat = await sitzung("P27H-ATZG-0011", "mitarbeiter", "hat");
  T.leitungB = await sitzung("P27B-LEIT-0012", "leitung", "bl", { betriebNr: 1, mandantId: "m-b" });
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  for (const k of ["warn", "error", "log"]) {
    consoleSpies.push(vi.spyOn(console, k).mockImplementation((...args) => {
      konsolenTexte.push(args.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    }));
  }
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p27-w11-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = TEST_PFEFFER;
  process.env.CENTRIC_EINLADUNG_STAPEL = "true";
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  process.env.CENTRIC_ZUSTELL_BACKOFF = "60,300,1800";
  mailEnvAn();
  pushEnvAn();
  fetchStubInstallieren();

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  spurStore = () => getStore({ name: "centric-spur" });
  SC = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(SC.GRENZEN)) URSPRUNG_GRENZEN[art] = { ...SC.GRENZEN[art] };
  alleGrenzenAuf();

  daten = (await import("../server/funktionen/daten.mjs")).default;
  zustellung = (await import("../server/funktionen/zustellung.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  stapel = (await import("../server/funktionen/einladung-stapel.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/versand.mjs");
  MB = await import("../server/lib/mailbestaetigung.mjs");
  S = await import("../server/lib/einladung-stapel.mjs");
  PB = await import("../server/lib/push-betrieb.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));

  await B.bestandSchreiben(laden(), RAUM, {
    version: 9,
    stand: 1,
    session: null,
    mandanten: [
      betrieb("m-a", GEHEIM_BETRIEB, [
        person("al", "leitung", { bereich: "ALLE" }),
        person("ap", "planer", { bereich: "ALLE" }),
        person("as", "subplaner"),
        person("br", "betriebsrat", { bereich: "ALLE" }),
        person("m1", "mitarbeiter"),
        person("m2", "mitarbeiter"),
        person("m3", "mitarbeiter"),
        person("m4", "mitarbeiter"),
        person("m5", "mitarbeiter"),
        person("ohne", "mitarbeiter", { email: null }),
        person("ohne2", "mitarbeiter", { email: null }),
        person("hat", "mitarbeiter"),
        person("unbest", "mitarbeiter"),
        person("mb503", "mitarbeiter"),
        person("mcrash", "mitarbeiter"),
        person("offen", "mitarbeiter"),
        person("s01", "mitarbeiter"),
        person("s02", "mitarbeiter"),
        person("s03", "mitarbeiter"),
        person("s04", "mitarbeiter"),
        person("s05", "mitarbeiter"),
        person("s06", "mitarbeiter"),
        person("bounce", "mitarbeiter"),
        person("rlp", "mitarbeiter"),
        person("rlb", "mitarbeiter"),
        person("pushp", "mitarbeiter"),
      ]),
      betrieb("m-b", "Fremdbetrieb B", [
        person("bl", "leitung", { bereich: "ALLE" }),
        person("b1", "mitarbeiter"),
      ]),
    ],
  }, { durch: "Pruefung" });

  await B.bestandSchreiben(laden(), DEMO_RAUM, {
    version: 9,
    stand: 1,
    session: null,
    mandanten: [
      betrieb("m-d", "Demobetrieb", [
        person("dl", "leitung", { bereich: "ALLE" }),
        person("d1", "mitarbeiter"),
      ]),
    ],
  }, { durch: "Pruefung" });

  await adressenBestaetigen(RAUM, new Set(["m1", "unbest", "mb503"]));
  await adressenBestaetigen(DEMO_RAUM);
  await neuAnmelden();
});

beforeEach(async () => {
  fetchAufrufe = [];
  fetchReaktion = () => ({ status: 200, json: { id: "mail-ok" } });
  wp.gesendet.length = 0;
  wp.antwort = null;
  mailEnvAn();
  pushEnvAn();
  sperrenSetzen({});
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  process.env.CENTRIC_EINLADUNG_STAPEL = "true";
  process.env.CENTRIC_ZUSTELL_BACKOFF = "60,300,1800";
  delete process.env.CENTRIC_TESTRAUM_MAIL;
  delete process.env.CENTRIC_PUSH_JE_BETRIEB_MAX;
  delete process.env.CENTRIC_ZUSTELL_PERSON_MAIL;
  delete process.env.CENTRIC_ZUSTELL_BETRIEB_MAIL;
  delete process.env.CENTRIC_ZUSTELL_RESERVE_MAIL;
  alleGrenzenAuf();
  V.kontingentCacheLeeren();
  MB.quoteVergessen();
  PB.pushBetriebZuruecksetzenFuerPruefungen();
  S._tokenLeeren();
  fetchStubInstallieren();
  await neuAnmelden();
});

afterEach(() => {
  sperrenSetzen({});
  delete process.env.CENTRIC_TESTRAUM_MAIL;
  delete process.env.CENTRIC_PUSH_JE_BETRIEB_MAX;
  delete process.env.CENTRIC_ZUSTELL_PERSON_MAIL;
  delete process.env.CENTRIC_ZUSTELL_BETRIEB_MAIL;
  delete process.env.CENTRIC_ZUSTELL_RESERVE_MAIL;
});

afterAll(async () => {
  globalThis.fetch = echtesFetch;
  for (const sp of consoleSpies) sp.mockRestore();
  vi.useRealTimers();
  for (const k of Object.keys(process.env)) if (!(k in URSPRUNG_ENV)) delete process.env[k];
  Object.assign(process.env, URSPRUNG_ENV);
  await rm(wurzel, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("03.01 — Mailbestätigung, Backoff, Hard-Bounce, 429 & Zero-Leak", () => {
  it("E2E-Bestätigung unter pflicht: ignorierter Fremdrumpf, kein Code/Mail-Leck, Sperre bis Bestätigung, Entwertung bei Adressänderung", async () => {
    process.env.CENTRIC_MAILBESTAETIGUNG = "pflicht";
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-mb-1", "m1"));

    // Vor Bestätigung: Mail wird übersprungen, Push bleibt aktiv
    await anfrage(zustellung, "/zustellung/anmelden", {
      token: T.ma1,
      rumpf: { anmeldung: { endpoint: `https://fcm.googleapis.com/send/${PUSH_TOKEN_GEHEIM}`, keys: { p256dh: "BAbc_-12=", auth: "xy_-9" } } },
    });
    const vorBest = await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-mb-1"] } });
    expect(vorBest.status, vorBest.roh).toBe(200);
    expect(await statusLesen(RAUM, "m-a", "n-mb-1", "mail")).toMatchObject({ status: "uebersprungen", grund: "unbestaetigt" });
    expect(await statusLesen(RAUM, "m-a", "n-mb-1", "push")).toMatchObject({ status: "gesendet" });
    expect(fetchAufrufe).toHaveLength(0);

    // Stand vor Anforderung: keine Adresse im Klartext
    const st0 = await anfrage(zustellung, "/zustellung/mailbestaetigung", { methode: "GET", token: T.ma1 });
    expect(st0.status).toBe(200);
    expect(st0).toMatchObject({ modus: "pflicht", adresse: true, bestaetigt: false, ausstehend: false });
    expect(st0.roh).not.toContain("@example.invalid");

    // Fremdrumpf wird ignoriert; Anbieter bekommt Idempotency-Key und Key nur im Header
    const anf = await anfrage(zustellung, "/zustellung/mailbestaetigung/anfordern", {
      token: T.ma1,
      rumpf: { email: "angriff@example.invalid", an: "angriff@example.invalid", betreff: "Fake", text: "Klick", person: "m2" },
    });
    expect(anf.status, anf.roh).toBe(200);
    expect(fetchAufrufe).toHaveLength(1);
    const reqMail = fetchAufrufe[0];
    expect(reqMail.rumpf.to).toEqual(["m1@example.invalid"]);
    expect(reqMail.kopf["idempotency-key"]).toMatch(/^mailbest-/);
    expect(reqMail.kopf.authorization).toBe(`Bearer ${TEST_KEY}`);
    expect(JSON.stringify(reqMail.rumpf)).not.toContain(TEST_KEY);
    expect(reqMail.rumpf.subject + reqMail.rumpf.text).not.toContain(GEHEIM_BETRIEB);
    expect(reqMail.rumpf.subject + reqMail.rumpf.text).not.toContain("KlarnameVm1");
    expect(reqMail.rumpf.subject + reqMail.rumpf.text).not.toContain("angriff@example.invalid");

    const code = codeAusMail(reqMail.rumpf.text);
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(anf.roh).not.toContain(code);
    expect(anf.roh).not.toContain(code.replace(/-/g, ""));
    expect(anf.roh).not.toContain("@example.invalid");

    // Ablage speichert nur Hash/HMAC
    const gespeicherterCode = JSON.stringify(await laden().get(MB.codeSchluessel(RAUM, "m-a", "m1"), { type: "json" }));
    expect(gespeicherterCode).not.toContain(code.replace(/-/g, ""));
    expect(gespeicherterCode).not.toContain("@example.invalid");

    // Fremde Person und falscher Code scheitern
    expect((await anfrage(zustellung, "/zustellung/mailbestaetigung/bestaetigen", { token: T.ma2, rumpf: { code } })).status).toBe(400);
    expect((await anfrage(zustellung, "/zustellung/mailbestaetigung/bestaetigen", { token: T.ma1, rumpf: { code: "AAAA-BBBB-CCCC" } })).status).toBe(400);

    // Gültige Einlösung klappt genau einmal
    const ok = await anfrage(zustellung, "/zustellung/mailbestaetigung/bestaetigen", { token: T.ma1, rumpf: { code } });
    expect(ok.status, ok.roh).toBe(200);
    expect((await anfrage(zustellung, "/zustellung/mailbestaetigung/bestaetigen", { token: T.ma1, rumpf: { code } })).status).toBe(400);

    // Leitung sieht nur Zählerquote, keine Adressen
    const stLeit = await anfrage(zustellung, "/zustellung/mailbestaetigung", { methode: "GET", token: T.leitung });
    expect(stLeit.status).toBe(200);
    expect(stLeit.quote.mitAdresse).toBeGreaterThan(0);
    expect(stLeit.roh).not.toContain("@example.invalid");

    // Jetzt geht Mail an bestätigte Adresse hinaus
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-mb-2", "m1"));
    const nachBest = await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-mb-2"] } });
    expect(nachBest.status).toBe(200);
    expect(await statusLesen(RAUM, "m-a", "n-mb-2", "mail")).toMatchObject({ status: "gesendet" });
    expect(fetchAufrufe).toHaveLength(2);
    expect(fetchAufrufe[1].rumpf.subject + fetchAufrufe[1].rumpf.text).not.toContain(GEHEIM_TITEL);
    expect(fetchAufrufe[1].rumpf.subject + fetchAufrufe[1].rumpf.text).not.toContain(GEHEIM_TEXT);

    // Adressänderung entwertet die Bestätigung sofort
    await bestandMutieren(RAUM, (b) => {
      const p = b.mandanten[0].personen.find((x) => x.id === "m1");
      p.email = "m1-neu@example.invalid";
    });
    const stNeu = await anfrage(zustellung, "/zustellung/mailbestaetigung", { methode: "GET", token: T.ma1 });
    expect(stNeu).toMatchObject({ adresse: true, bestaetigt: false, ausstehend: false });
  });

  it("Vorübergehender Fehler bei Bestätigungsmails liefert 503 ohne Anbietertext-Leck und ohne 60s-Blockade", async () => {
    const tokMb503 = await sitzung("P27M-B503-0098", "mitarbeiter", "mb503");
    fetchReaktion = () => ({ status: 503, json: { message: "Interner Anbieterdetail mb503@example.invalid" } });
    const r1 = await anfrage(zustellung, "/zustellung/mailbestaetigung/anfordern", { token: tokMb503 });
    expect(r1.status).toBe(503);
    expect(r1.grund).toBe("versand");
    expect(r1.roh).not.toContain("Anbieterdetail");
    expect(r1.roh).not.toContain("@example.invalid");
    expect(await laden().get(MB.codeSchluessel(RAUM, "m-a", "mb503"), { type: "json" })).toBeNull();

    // Direkt danach erneuter Versuch möglich (kein offener Code hängen geblieben)
    fetchReaktion = () => ({ status: 200, json: { id: "mb-ok-2" } });
    const r2 = await anfrage(zustellung, "/zustellung/mailbestaetigung/anfordern", { token: tokMb503 });
    expect(r2.status, r2.roh).toBe(200);
    codeAusMail(fetchAufrufe[1].rumpf.text);
  });

  it("Retry/Backoff auf 503, Netzfehler und 429 bis Erfolg — mit wachsenden Abständen und Idempotency-Key", async () => {
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-bo-1", "m3"));
    const sequenz = [
      () => ({ status: 503, json: { name: "unavailable" } }),
      () => new Error("ECONNRESET"),
      () => ({ status: 429, json: { name: "rate_limit_exceeded" } }),
      () => ({ status: 200, json: { id: "bo-final" } }),
    ];
    fetchReaktion = (_, n) => sequenz[n - 1]();

    const t0 = Date.now();
    await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-bo-1"] } });
    expect(fetchAufrufe).toHaveLength(1);
    const s1 = await statusLesen(RAUM, "m-a", "n-bo-1", "mail");
    expect(s1).toMatchObject({ status: "fehler", versuche: 1, code: "http-503", klasse: "temporaer" });
    expect(Date.parse(s1.naechster)).toBe(t0 + 60_000);

    // Vor Ablauf der ersten Frist: kein neuer Versuch
    vor(30);
    await V.nachfassen(laden(), { jetzt: Date.now() });
    expect(fetchAufrufe).toHaveLength(1);

    // Versuch 2 (t0 + 60s): Netzfehler
    vor(30);
    const t1 = Date.now();
    await V.nachfassen(laden(), { jetzt: t1 });
    expect(fetchAufrufe).toHaveLength(2);
    const s2 = await statusLesen(RAUM, "m-a", "n-bo-1", "mail");
    expect(s2).toMatchObject({ status: "fehler", versuche: 2, code: "netz", klasse: "temporaer" });
    expect(Date.parse(s2.naechster)).toBe(t1 + 300_000);
    expect(fetchAufrufe[1].kopf["idempotency-key"]).not.toBe(fetchAufrufe[0].kopf["idempotency-key"]);

    // Versuch 3 (t1 + 300s): HTTP 429
    vor(300);
    const t2 = Date.now();
    await V.nachfassen(laden(), { jetzt: t2 });
    expect(fetchAufrufe).toHaveLength(3);
    const s3 = await statusLesen(RAUM, "m-a", "n-bo-1", "mail");
    expect(s3).toMatchObject({ status: "fehler", versuche: 3, code: "http-429", klasse: "temporaer" });
    expect(Date.parse(s3.naechster)).toBe(t2 + 1_800_000);

    // Versuch 4 (t2 + 1800s): Erfolg, Wartesatz entfernt, keine weitere Zustellung
    vor(1800);
    await V.nachfassen(laden(), { jetzt: Date.now() });
    expect(fetchAufrufe).toHaveLength(4);
    expect(await statusLesen(RAUM, "m-a", "n-bo-1", "mail")).toMatchObject({ status: "gesendet", versuche: 4 });
    expect(await warteLesen(RAUM, "m-a", "n-bo-1", "mail")).toBeNull();

    await V.nachfassen(laden(), { jetzt: Date.now() + 60_000 });
    expect(fetchAufrufe).toHaveLength(4);
  });

  it("Hard-Bounce (422 invalid_to_address) sperrt HMAC-basiert ohne Wiederholung; Absender-/Validation-422 sperrt niemanden", async () => {
    // 1. Hard-Bounce
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-hb-1", "bounce"));
    fetchReaktion = () => ({ status: 422, json: { name: "invalid_to_address", message: "The `to` field is invalid for bounce@example.invalid" } });
    await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-hb-1"] } });
    expect(await statusLesen(RAUM, "m-a", "n-hb-1", "mail")).toMatchObject({ status: "gescheitert", grund: "dauerhaft", code: "http-422", klasse: "dauerhaft" });
    expect(await warteLesen(RAUM, "m-a", "n-hb-1", "mail")).toBeNull();
    const sperre = await sperreLesen(RAUM, "m-a", "bounce");
    expect(sperre).toMatchObject({ ursache: "empfaenger" });
    expect(JSON.stringify(sperre)).not.toContain("@example.invalid");

    // Folgemeldung an dieselbe Adresse wird ohne Fetch übersprungen
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-hb-2", "bounce"));
    await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-hb-2"] } });
    expect(fetchAufrufe).toHaveLength(1);
    expect(await statusLesen(RAUM, "m-a", "n-hb-2", "mail")).toMatchObject({ status: "uebersprungen", grund: "unzustellbar" });

    // Neue bestätigte Adresse hebt die Sperrwirkung auf
    await bestandMutieren(RAUM, (b) => {
      const p = b.mandanten[0].personen.find((x) => x.id === "bounce");
      p.email = "bounce-korrigiert@example.invalid";
    });
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-hb-3", "bounce"));
    fetchReaktion = () => ({ status: 200, json: { id: "hb-neu" } });
    await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-hb-3"] } });
    expect(fetchAufrufe).toHaveLength(2);
    expect(await statusLesen(RAUM, "m-a", "n-hb-3", "mail")).toMatchObject({ status: "gesendet" });

    // 2. Konfigurationsfehler (invalid_from_address) sperrt keinen Empfänger und wird zurückgestellt
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-cfg-1", "m4"));
    fetchReaktion = () => ({ status: 422, json: { name: "invalid_from_address", message: "The `from` domain is not verified" } });
    await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-cfg-1"] } });
    expect(await statusLesen(RAUM, "m-a", "n-cfg-1", "mail")).toMatchObject({ status: "fehler", klasse: "konfiguration" });
    expect(await sperreLesen(RAUM, "m-a", "m4")).toBeNull();
    // Wartesatz wegräumen, damit nachfolgende nachfassen()-Prüfungen isoliert bleiben
    await laden().delete(V.warteSchluessel(RAUM, "m-a", "n-cfg-1", "mail"));

    // 3. Allgemeiner Validierungsfehler (422 ohne empfaenger-Ursache) scheitert endgültig, sperrt aber nicht
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-val-1", "m5"));
    fetchReaktion = () => ({ status: 422, json: { name: "validation_error", message: "Too many recipients" } });
    await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-val-1"] } });
    expect(await statusLesen(RAUM, "m-a", "n-val-1", "mail")).toMatchObject({ status: "gescheitert", grund: "dauerhaft", klasse: "dauerhaft" });
    expect(await sperreLesen(RAUM, "m-a", "m5")).toBeNull();
  });

  it("Ratenbegrenzung (429): Cooldown, Tagesgrenze je Person und Sitzungsbremse auf zustellen", async () => {
    // 1. Cooldown (<60s) und Tagesgrenze (3/Tag) auf Mailbestätigung
    await bestandMutieren(RAUM, (b) => {
      b.mandanten[0].personen.push(person("mrl", "mitarbeiter"));
    });
    let tokMrl = await sitzung("P27M-RL01-0099", "mitarbeiter", "mrl");
    const r1 = await anfrage(zustellung, "/zustellung/mailbestaetigung/anfordern", { token: tokMrl });
    expect(r1.status).toBe(200);
    codeAusMail(fetchAufrufe.at(-1).rumpf.text);

    const kurzDanach = await anfrage(zustellung, "/zustellung/mailbestaetigung/anfordern", { token: tokMrl });
    expect(kurzDanach.status).toBe(429);
    expect(kurzDanach.grund).toBe("warten");

    vor(65);
    tokMrl = await sitzung("P27M-RL01-0099", "mitarbeiter", "mrl");
    expect((await anfrage(zustellung, "/zustellung/mailbestaetigung/anfordern", { token: tokMrl })).status).toBe(200);
    codeAusMail(fetchAufrufe.at(-1).rumpf.text);

    vor(65);
    tokMrl = await sitzung("P27M-RL01-0099", "mitarbeiter", "mrl");
    expect((await anfrage(zustellung, "/zustellung/mailbestaetigung/anfordern", { token: tokMrl })).status).toBe(200);
    codeAusMail(fetchAufrufe.at(-1).rumpf.text);

    vor(65);
    tokMrl = await sitzung("P27M-RL01-0099", "mitarbeiter", "mrl");
    const r4 = await anfrage(zustellung, "/zustellung/mailbestaetigung/anfordern", { token: tokMrl });
    expect(r4.status).toBe(429);
    expect(r4.grund).toBe("kontingent");

    // 2. Echte Ratenbremse auf /zustellung/senden (429 mit Retry-After)
    SC.GRENZEN.zustellen = { ...URSPRUNG_GRENZEN.zustellen };
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-rl-senden", "m3"));
    const limit = SC.GRENZEN.zustellen.versuche;
    for (let i = 0; i < limit; i += 1) {
      const a = await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-rl-senden"] } });
      expect(a.status, `Versuch ${i + 1}: ${a.roh}`).toBe(200);
    }
    const blockiert = await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-rl-senden"] } });
    expect(blockiert.status).toBe(429);
    expect(Number(blockiert.kopf.get("retry-after"))).toBeGreaterThan(0);

    // Fenster ablaufen lassen, damit nachfolgende Tests frei sind
    vor(SC.GRENZEN.zustellen.sperre + SC.GRENZEN.zustellen.fenster + 5);
  });

  it("Absturz-Wiederaufnahme nach OFFEN_FRIST sendet denselben Idempotency-Key", async () => {
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-crash-1", "mcrash"));
    const sk = V.statusSchluessel(RAUM, "m-a", "n-crash-1", "mail");
    const wk = V.warteSchluessel(RAUM, "m-a", "n-crash-1", "mail");
    const zeitAlt = new Date(Date.now() - 16 * 60 * 1000).toISOString();
    await laden().setJSON(sk, { status: "offen", versuche: 1, zeit: zeitAlt, nid: "n-crash-1" });
    await laden().setJSON(wk, { raum: RAUM, mandantId: "m-a", nid: "n-crash-1", kanal: "mail", naechster: zeitAlt });
    await V.nachfassen(laden(), { jetzt: Date.now() });
    const crashAufrufe = fetchAufrufe.filter((x) => x.rumpf.to[0] === "mcrash@example.invalid");
    expect(crashAufrufe).toHaveLength(1);
    expect(crashAufrufe[0].kopf["idempotency-key"]).toMatch(/-mail-1$/);
    expect(await statusLesen(RAUM, "m-a", "n-crash-1", "mail")).toMatchObject({ status: "gesendet", versuche: 2 });
  });
});

describe("03.07 — Stapeleinladung (einladung-stapel) E2E", () => {
  const api = (token, rumpf, extra = {}) => anfrage(stapel, "/api/einladung/stapel", { token, rumpf, ...extra });
  const starten = async (rumpf, token = T.leitung) => {
    vor(601);
    await neuAnmelden();
    return api(token === T.leitung ? T.leitung : token, { aktion: "start", bestaetigung: BEST_LEITUNG, ...rumpf });
  };

  it("Rollen-, Demo-, Herkunfts- und Methoden-Schranken (401/403/405/400)", async () => {
    expect((await anfrage(stapel, "/api/einladung/stapel", { methode: "GET", token: T.leitung })).status).toBe(405);
    expect((await api(T.leitung, { aktion: "vorschau" }, { origin: "https://fremd.example" })).status).toBe(403);
    expect((await api(null, { aktion: "vorschau" })).status).toBe(401);
    expect((await api(T.leitung, { aktion: "unbekannt" })).status).toBe(400);

    for (const tok of [T.planer, T.subplaner, T.ma1, T.br, T.betreiber, T.demoLeitung]) {
      for (const aktion of ["vorschau", "status", "start", "wiederholen", "abbrechen", "fortsetzen"]) {
        const r = await api(tok, { aktion, alle: true, bestaetigung: BEST_LEITUNG });
        expect(r.status, `${aktion}: ${r.roh}`).toBe(403);
      }
    }
  });

  it("Ungültige und doppelte Zeilen, Mandantentrennung, Vorschau im Demoraum und Einlösen", async () => {
    expect((await starten({ personIds: [] })).status).toBe(400);
    expect((await starten({ personIds: [123] })).status).toBe(400);
    expect((await starten({ personIds: [""] })).status).toBe(400);
    expect((await starten({ personIds: ["x".repeat(81)] })).status).toBe(400);

    // Offene Einzeleinladung für "offen" anlegen
    const einz = await anfrage(einladung, "/api/einladung", {
      token: T.leitung,
      rumpf: { personId: "offen", bestaetigung: BEST_LEITUNG },
    });
    expect(einz.status, einz.roh).toBe(200);
    bekannteEinzelToken.push(einz.einladung);

    // Duplikate, Unbekannte, Fremdbetrieb, bereits Zugang, offene Einladung, ohne Adresse, unbestätigt, gültige
    const st = await starten({
      personIds: ["s01", "s01", "s02", "s02", "ghost", "b1", "hat", "offen", "ohne2", "unbest"],
      ersetzen: false,
    });
    expect(st.status, st.roh).toBe(200);

    // Zweiter Start während laufendem Stapel -> 409
    const doppelt = await starten({ personIds: ["s03"] });
    expect(doppelt.status).toBe(409);

    const laufRes = await S.stapelLauf(laden());
    expect(laufRes.bearbeitet).toBe(2);
    expect(fetchAufrufe).toHaveLength(2);
    const empfaenger = fetchAufrufe.map((x) => x.rumpf.to[0]).sort();
    expect(empfaenger).toEqual(["s01@example.invalid", "s02@example.invalid"]);

    // Wiederholter Durchgang bleibt idempotent (0 weitere Mails)
    const lauf2 = await S.stapelLauf(laden());
    expect(lauf2.bearbeitet).toBe(0);
    expect(fetchAufrufe).toHaveLength(2);

    const stand = await api(T.leitung, { aktion: "status" });
    expect(stand.status, stand.roh).toBe(200);
    expect(stand.stapel.status).toBe("fertig");
    expect(stand.stapel.gesamt).toBe(8);
    expect(stand.stapel.zaehler).toMatchObject({ gesendet: 2, uebersprungen: 4, fehler: 2, wartet: 0 });
    const nachGrund = new Map(stand.stapel.posten.map((x) => [x.person.id, x.grund]));
    expect(nachGrund.get("ghost")).toBe("person-weg");
    expect(nachGrund.get("b1")).toBe("person-weg");
    expect(nachGrund.get("hat")).toBe("hat-zugang");
    expect(nachGrund.get("offen")).toBe("offene-einladung");
    expect(nachGrund.get("ohne2")).toBe("keine-adresse");
    expect(nachGrund.get("unbest")).toBe("adresse-unbestaetigt");

    // In der Ablage stehen weder Klarnamen noch vollständige Adressen noch Token
    const ablageRoh = JSON.stringify(await laden().get(S.stapelSchluessel(RAUM, "m-a"), { type: "json" }));
    expect(ablageRoh).not.toContain("@example.invalid");
    expect(ablageRoh).not.toContain("KlarnameV");
    expect(ablageRoh).not.toContain("#einladung=");

    // Ausgestelltes Token lässt sich genau einmal einlösen
    const tok1 = tokenAusMail(fetchAufrufe[0].rumpf.text);
    expect(tok1).toBeTruthy();
    expect(stand.roh).not.toContain(tok1);
    expect(ablageRoh).not.toContain(tok1);
    const ann1 = await anfrage(einladung, "/api/einladung/annehmen", { rumpf: { einladung: tok1 } });
    expect(ann1.status, ann1.roh).toBe(200);
    expect(ann1.zugangscode).toBeTruthy();
    bekannteZugangscodes.push(ann1.zugangscode);
    const ann2 = await anfrage(einladung, "/api/einladung/annehmen", { rumpf: { einladung: tok1 } });
    expect(ann2.status).toBe(410);

    // Demoraum ohne Freigabe läuft nur als Vorschau (0 Fetch-Aufrufe, Adresse maskiert)
    const demoStart = await api(T.demoRaumLeitung, { aktion: "start", bestaetigung: { zugangscode: "P27D-RAUM-0010" }, personIds: ["d1"] });
    expect(demoStart.status, demoStart.roh).toBe(200);
    await S.stapelLauf(laden());
    expect(fetchAufrufe).toHaveLength(2);
    const demoStand = await api(T.demoRaumLeitung, { aktion: "status" });
    expect(demoStand.stapel.modus).toMatchObject({ art: "vorschau", grund: "demo" });
    expect(demoStand.stapel.posten[0].an).toBe("d***@e***.invalid");
  });

  it("Wiederholung nach Neustart, Hard-Bounce, Konfigurationshalt und Fortsetzen", async () => {
    // 1. Temporäre Fehler -> 4 Versuche mit 90s Abstand & gleichem Idempotency-Key -> versand-temporaer
    const st = await starten({ personIds: ["s03", "s04", "s05"] });
    expect(st.status, st.roh).toBe(200);

    fetchReaktion = (req) => {
      const an = req.rumpf.to[0];
      if (an === "s03@example.invalid") return { status: 503, json: { name: "down" } };
      if (an === "s04@example.invalid") return { status: 422, json: { name: "invalid_to_address", message: "The `to` field is invalid" } };
      return { status: 200, json: { id: "s05-ok" } };
    };
    await S.stapelLauf(laden());
    const s03Schluessel = fetchAufrufe.find((x) => x.rumpf.to[0] === "s03@example.invalid").kopf["idempotency-key"];
    expect(s03Schluessel).toMatch(/^stapel-/);

    for (let i = 0; i < 3; i += 1) {
      vor(91);
      await S.stapelLauf(laden());
    }
    const s03Aufrufe = fetchAufrufe.filter((x) => x.rumpf.to[0] === "s03@example.invalid");
    expect(s03Aufrufe).toHaveLength(4);
    expect(new Set(s03Aufrufe.map((x) => x.kopf["idempotency-key"])).size).toBe(1);
    expect(fetchAufrufe.filter((x) => x.rumpf.to[0] === "s04@example.invalid")).toHaveLength(1);

    await neuAnmelden();
    const stand1 = await api(T.leitung, { aktion: "status" });
    expect(stand1.stapel.zaehler).toMatchObject({ gesendet: 1, fehler: 2 });
    const g1 = new Map(stand1.stapel.posten.map((x) => [x.person.id, x.grund]));
    expect(g1.get("s03")).toBe("versand-temporaer");
    expect(g1.get("s04")).toBe("versand-dauerhaft");

    // Neustart simulieren und Fehler wiederholen: bereits gesendete s05 wird nie wieder angeschrieben
    S._tokenLeeren();
    fetchAufrufe = [];
    fetchReaktion = () => ({ status: 401, json: { name: "invalid_api_key" } });
    const wh = await api(T.leitung, { aktion: "wiederholen" });
    expect(wh.status, wh.roh).toBe(200);
    expect(wh.geaendert).toBe(2);

    // 401 hält den Stapel mit mail-konfiguration an
    await S.stapelLauf(laden());
    expect(fetchAufrufe).toHaveLength(1);
    const standHalt = await api(T.leitung, { aktion: "status" });
    expect(standHalt.stapel.status).toBe("angehalten");
    expect(standHalt.stapel.anhalt.grund).toBe("mail-konfiguration");

    // Nach Behebung: fortsetzen verarbeitet nur offene Fehlerposten
    fetchAufrufe = [];
    vor(65);
    await neuAnmelden();
    fetchReaktion = () => ({ status: 200, json: { id: "nach-fix" } });
    expect((await api(T.leitung, { aktion: "fortsetzen" })).status).toBe(200);
    await S.stapelLauf(laden());
    const erneutGesendet = fetchAufrufe.map((x) => x.rumpf.to[0]).sort();
    expect(erneutGesendet).toEqual(["s03@example.invalid", "s04@example.invalid"]);
    for (const f of fetchAufrufe) tokenAusMail(f.rumpf.text);
  });
});

describe("PB-39 — Push/Mail-Zustellung, CENTRIC_PUSH_ZUSTELLUNG_SPERRE fail-closed & Warteschlangengrenzen", () => {
  it("CENTRIC_PUSH_ZUSTELLUNG_SPERRE ist fail-closed und blockiert weder Mail noch Abmelden", async () => {
    for (const w of [undefined, "", "  ", "false", "FALSE", " False "]) {
      sperrenSetzen(w === undefined ? {} : { CENTRIC_PUSH_ZUSTELLUNG_SPERRE: w });
      expect(PB.pushBetrieb().zustand).toBe("normal");
    }
    await anfrage(zustellung, "/zustellung/anmelden", {
      token: T.ma2,
      rumpf: { anmeldung: { endpoint: `https://fcm.googleapis.com/send/${PUSH_TOKEN_GEHEIM}`, keys: { p256dh: "BAbc_-12=", auth: "xy_-9" } } },
    });

    for (const w of ["true", "True", "1", "0", "ja", "nein", "tippfehler"]) {
      sperrenSetzen({ CENTRIC_PUSH_ZUSTELLUNG_SPERRE: w });
      expect(PB.pushBetrieb(), w).toEqual({
        zustand: "sicherheitsabschaltung",
        anmeldungGesperrt: true,
        zustellungGesperrt: true,
      });
    }

    sperrenSetzen({ CENTRIC_PUSH_ZUSTELLUNG_SPERRE: "tippfehler" });
    const schl = await anfrage(zustellung, "/zustellung/schluessel", { methode: "GET", token: T.ma2 });
    expect(schl.status).toBe(200);
    expect(schl.pushAnmeldung).toBe(false);

    // Client darf die Sperre nicht über den Rumpf umgehen
    const anm = await anfrage(zustellung, "/zustellung/anmelden", {
      token: T.ma2,
      rumpf: {
        CENTRIC_PUSH_ZUSTELLUNG_SPERRE: "false",
        pushBetrieb: "normal",
        anmeldung: { endpoint: "https://fcm.googleapis.com/send/neu", keys: { p256dh: "BAbc_-12=", auth: "xy_-9" } },
      },
    });
    expect(anm.status).toBe(423);
    expect(anm.grund).toBe("push-anmeldung-gesperrt");

    // Push wird endgültig übersprungen (kein Wartesatz), Mail läuft normal durch
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-pb39-sperre", "m2"));
    await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-pb39-sperre"] } });
    expect(wp.gesendet).toHaveLength(0);
    expect(fetchAufrufe).toHaveLength(1);
    expect(await statusLesen(RAUM, "m-a", "n-pb39-sperre", "push")).toMatchObject({ status: "uebersprungen", grund: "push-gesperrt" });
    expect(await warteLesen(RAUM, "m-a", "n-pb39-sperre", "push")).toBeNull();
    expect(await statusLesen(RAUM, "m-a", "n-pb39-sperre", "mail")).toMatchObject({ status: "gesendet" });

    // Nach Aufhebung erfolgt kein Rückstau-Nachholen über nachfassen
    sperrenSetzen({});
    await V.nachfassen(laden(), { jetzt: Date.now() + 3600_000 });
    expect(wp.gesendet).toHaveLength(0);

    // Abmelden bleibt selbst bei aktiver Sperre möglich
    sperrenSetzen({ CENTRIC_PUSH_ZUSTELLUNG_SPERRE: "true" });
    const abm = await anfrage(zustellung, "/zustellung/abmelden", { token: T.ma2, rumpf: {} });
    expect(abm.status).toBe(200);
    expect(await laden().get(V.pushSchluessel(RAUM, "m-a", "m2"), { type: "json" })).toBeNull();
  });

  it("SSRF-Schutz, 410-Löschung und 0 Endpunktleck bei Push-Fehlern", async () => {
    for (const schlecht of [
      "https://127.0.0.1/hook",
      "http://fcm.googleapis.com/send/x",
      "https://angriff.invalid/p",
      "https://fcm.googleapis.com:8443/send/x",
      "https://127.0.0.1;.push.apple.com/x",
      "https:fcm.googleapis.com/x",
    ]) {
      const r = await anfrage(zustellung, "/zustellung/anmelden", {
        token: T.ma2,
        rumpf: { anmeldung: { endpoint: schlecht, keys: { p256dh: "BAbc_-12=", auth: "xy_-9" } } },
      });
      expect(r.status, schlecht).toBe(400);
    }
    // In Produktion wird auch *.example abgewiesen
    const vorherNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const rProd = await anfrage(zustellung, "/zustellung/anmelden", {
        token: T.ma2,
        rumpf: { anmeldung: { endpoint: "https://angriff.example/p", keys: { p256dh: "BAbc_-12=", auth: "xy_-9" } } },
      });
      expect(rProd.status).toBe(400);
    } finally {
      if (vorherNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = vorherNodeEnv;
    }

    await anfrage(zustellung, "/zustellung/anmelden", {
      token: T.ma2,
      rumpf: { anmeldung: { endpoint: `https://fcm.googleapis.com/send/${PUSH_TOKEN_GEHEIM}`, keys: { p256dh: "BAbc_-12=", auth: "xy_-9" } } },
    });
    wp.antwort = Object.assign(new Error(`Gone: https://fcm.googleapis.com/send/${PUSH_TOKEN_GEHEIM}`), { statusCode: 410 });
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-pb39-410", "m2"));
    const send = await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-pb39-410"] } });
    expect(send.status).toBe(200);
    expect(await statusLesen(RAUM, "m-a", "n-pb39-410", "push")).toMatchObject({ status: "uebersprungen", grund: "erloschen" });
    expect(await laden().get(V.pushSchluessel(RAUM, "m-a", "m2"), { type: "json" })).toBeNull();

    const stMa = await anfrage(zustellung, "/zustellung/status", { methode: "GET", token: T.ma2 });
    expect(stMa.status).toBe(200);
    expect(stMa.roh).not.toContain(PUSH_TOKEN_GEHEIM);
    expect(stMa.roh).not.toContain(GEHEIM_TITEL);
    expect(stMa.roh).not.toContain("@example.invalid");
  });

  it("Warteschlangengrenzen: Backoff-Deckel, max/durchsicht/bis, Waisenbereinigung, Batch-200 und Kontingente", async () => {
    const { backoffPlan, versucheMax } = await import("../server/lib/zustellregeln.mjs");
    expect(backoffPlan("1,2,3,4,5,6,7,8,9,10,11")).toEqual([60, 300, 1800, 7200]);
    expect(backoffPlan("-5,10")).toEqual([60, 300, 1800, 7200]);
    expect(backoffPlan("abc")).toEqual([60, 300, 1800, 7200]);
    expect(versucheMax(backoffPlan("1,2"))).toBe(3);

    // >200 Mitteilungen je Aufruf werden abgelehnt
    const zuViele = Array.from({ length: 201 }, (_, i) => `n-${i}`);
    expect((await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: zuViele } })).status).toBe(400);

    // Push-Gerätegrenze je Betrieb (409)
    process.env.CENTRIC_PUSH_JE_BETRIEB_MAX = "1";
    expect((await anfrage(zustellung, "/zustellung/anmelden", {
      token: T.ma1,
      rumpf: { anmeldung: { endpoint: "https://fcm.googleapis.com/send/g1", keys: { p256dh: "BAbc_-12=", auth: "xy_-9" } } },
    })).status).toBe(200);
    expect((await anfrage(zustellung, "/zustellung/anmelden", {
      token: T.ma2,
      rumpf: { anmeldung: { endpoint: "https://fcm.googleapis.com/send/g2", keys: { p256dh: "BAbc_-12=", auth: "xy_-9" } } },
    })).status).toBe(409);

    // Erschöpfen aller Versuche endet in gescheitert (kein endloses Nachfassen)
    process.env.CENTRIC_ZUSTELL_BACKOFF = "10,20";
    fetchReaktion = () => ({ status: 503, json: { name: "down" } });
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-q-max", "m3"));
    await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-q-max"] } });
    vor(11);
    await V.nachfassen(laden(), { jetzt: Date.now() });
    vor(21);
    await V.nachfassen(laden(), { jetzt: Date.now() });
    expect(await statusLesen(RAUM, "m-a", "n-q-max", "mail")).toMatchObject({ status: "gescheitert", grund: "versuche", versuche: 3 });
    expect(await warteLesen(RAUM, "m-a", "n-q-max", "mail")).toBeNull();

    // nachfassen respektiert max (älteste zuerst), bis und räumt Waisen ab
    const alt = new Date(Date.now() - 5000).toISOString();
    await laden().setJSON(V.warteSchluessel(RAUM, "m-a", "waise-1", "mail"), { raum: RAUM, mandantId: "m-a", nid: "waise-1", kanal: "mail", naechster: alt });
    await laden().setJSON(V.warteSchluessel(RAUM, "m-a", "waise-2", "mail"), { raum: RAUM, mandantId: "m-a", nid: "waise-2", kanal: "mail", naechster: new Date(Date.now() - 2000).toISOString() });
    await laden().setJSON(V.warteSchluessel(RAUM, "m-a", "waise-3", "mail"), { raum: RAUM, mandantId: "m-a", nid: "waise-3", kanal: "mail", naechster: new Date(Date.now() - 1000).toISOString() });

    const abgelaufen = await V.nachfassen(laden(), { jetzt: Date.now(), bis: Date.now() - 1 });
    expect(abgelaufen.entfallen).toBe(0);

    const begrenzt = await V.nachfassen(laden(), { jetzt: Date.now(), max: 1 });
    expect(begrenzt.entfallen).toBe(1);
    expect(await warteLesen(RAUM, "m-a", "waise-1", "mail")).toBeNull();
    expect(await warteLesen(RAUM, "m-a", "waise-2", "mail")).not.toBeNull();

    const durchsicht = await V.nachfassen(laden(), { jetzt: Date.now(), durchsicht: 2, max: 10 });
    expect(durchsicht.geprueft).toBeLessThanOrEqual(2);

    await V.nachfassen(laden(), { jetzt: Date.now(), max: 10 });
    expect(await warteLesen(RAUM, "m-a", "waise-2", "mail")).toBeNull();
    expect(await warteLesen(RAUM, "m-a", "waise-3", "mail")).toBeNull();

    // Tageskontingente am frischen Tag: Personengrenze -> übersprungen, Betriebsgrenze -> zurückgestellt ohne Versuchszähler-Verbrauch
    vor(86400);
    await neuAnmelden();
    V.kontingentCacheLeeren();
    fetchAufrufe = [];
    fetchReaktion = () => ({ status: 200, json: { id: "k-ok" } });
    process.env.CENTRIC_ZUSTELL_PERSON_MAIL = "1";
    process.env.CENTRIC_ZUSTELL_BETRIEB_MAIL = "1";
    process.env.CENTRIC_ZUSTELL_RESERVE_MAIL = "0";
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-k-1", "rlp"));
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-k-2", "rlp"));
    await nachrichtAnlegen(RAUM, "m-a", nachricht("n-k-3", "rlb"));
    await anfrage(zustellung, "/zustellung/senden", { token: T.planer, rumpf: { nachrichten: ["n-k-1", "n-k-2", "n-k-3"] } });
    expect(await statusLesen(RAUM, "m-a", "n-k-1", "mail")).toMatchObject({ status: "gesendet" });
    expect(await statusLesen(RAUM, "m-a", "n-k-2", "mail")).toMatchObject({ status: "uebersprungen", grund: "kontingent" });
    expect(await statusLesen(RAUM, "m-a", "n-k-3", "mail")).toMatchObject({ status: "fehler", grund: "kontingent", versuche: 0 });
  });
});

describe("Gesamtprüfung — 0 PII-/Token-/Link-/Geheimnislecks in Spur und Antworten", () => {
  it("enthält weder Adressen noch Codes noch Einladungstoken noch Schlüssel in Logs oder Antworten", async () => {
    const spur = spurStore();
    const { blobs } = await spur.list();
    expect(blobs.length).toBeGreaterThan(0);
    const zeilen = [];
    for (const b of blobs) zeilen.push(JSON.stringify(await spur.get(b.key, { type: "json" })));
    const allesLogs = [...zeilen, ...konsolenTexte].join("\n");
    const allesAntworten = gespeicherteAntworten.join("\n");

    const verbotenLogs = [
      "@example.invalid",
      TEST_KEY,
      TEST_VAPID_PRIV,
      PUSH_TOKEN_GEHEIM,
      GEHEIM_TITEL,
      GEHEIM_TEXT,
      "#einladung=",
      "KlarnameV",
      "KlarnameN",
      ...bekannteMailCodes,
      ...bekannteMailCodes.map((c) => c.replace(/-/g, "")),
      ...bekannteZugangscodes,
      ...bekannteStapelToken,
      ...bekannteEinzelToken,
    ];
    const verbotenAntworten = [
      "@example.invalid",
      TEST_KEY,
      TEST_VAPID_PRIV,
      PUSH_TOKEN_GEHEIM,
      GEHEIM_TITEL,
      GEHEIM_TEXT,
      "#einladung=",
      ...bekannteMailCodes,
      ...bekannteMailCodes.map((c) => c.replace(/-/g, "")),
      ...bekannteStapelToken,
    ];
    for (const muster of verbotenLogs) {
      expect(allesLogs, `Log-Leck: ${muster}`).not.toContain(muster);
    }
    for (const muster of verbotenAntworten) {
      expect(allesAntworten, `Antwort-Leck: ${muster}`).not.toContain(muster);
    }
  });
});
