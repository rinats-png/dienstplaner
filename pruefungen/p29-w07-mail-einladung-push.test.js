/* ==========================================================================
   P29-W07 (IDs 03.01, 03.07, PB-39) — Haertung & Edge-Case-Pruefungen:
     1. Mailbestaetigung (Z19): Demo-Konten, Ablauf, Replay, Race, Fail-Closed,
        Cross-Tenant, fehlender Pfeffer, Delete-Fehler-Sperre, Rate-Limits
     2. Einladungen & Stapeleinladung (Z7/Z14): Demo-Sperre, Token-Ablauf (NaN/exakt),
        Replay/Race, Cross-Tenant, RAM-Token-Revalidierung (Widerruf/Rollenwechsel/Zugang),
        Abbruch-Race, Testraum-Kontingent-Freigabe, korrupte Laufzeit
     3. Web-Push / Push-Sperre / Zustelltakt (PB-39): Demo-Schutz, entfernte Person,
        2FA-Pflicht bei Push-Anmeldung, Push-Sperre, SSRF-Zielpruefung, Timeout ohne
        unhandledRejection, zustellregeln-Leerwert-Haertung

   Ohne Netz, ohne Browser, ohne echte Mails/Pushes; nur synthetische Testdaten.
   ========================================================================== */
// zeit-ok: Echte Uhr fuer Sitzungen/Handler, feste Zeitstempel fuer Bibliothekspruefungen (FEST).

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const io = vi.hoisted(() => ({
  mails: [],
  pushes: [],
  mailImpl: null,
  pushImpl: null,
}));

vi.mock("../server/lib/post.mjs", async (original) => ({
  ...(await original()),
  sendeMail: async (an, betreff, text, opt) => {
    if (io.mailImpl) return io.mailImpl(an, betreff, text, opt);
    io.mails.push({ an, betreff, text, opt });
    return { ok: true, trocken: true };
  },
}));

vi.mock("web-push", () => ({
  setVapidDetails: () => {},
  sendNotification: async (anmeldung, nutzlast, opt) => {
    if (io.pushImpl) return io.pushImpl(anmeldung, nutzlast, opt);
    io.pushes.push({ endpoint: anmeldung && anmeldung.endpoint, nutzlast, opt });
    return { statusCode: 201 };
  },
}));

const WIRT = "127.0.0.1:3000";
const FEST = Date.parse("2026-12-20T10:00:00.000Z");
const RAUM = "p29-w07-raum";
const DEMO_RAUM = "demo-p29-w07";
const SPERREN = ["CENTRIC_PUSH_ANMELDUNG_SPERRE", "CENTRIC_PUSH_ZUSTELLUNG_SPERRE"];

let wurzel, laden, daten, zustellung, einladung, stapel;
let B, MB, S, E, TK, WP, PZ, PB, ZR, schutz, kontoSchreiben, ablageSchluessel, alleKonten;
let nr = 0;

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.77.${Math.floor(nr / 250)}.${(nr % 250) + 1}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  }), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, text, ...json };
};

const person = (id, rolle, extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: "e1",
  status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  email: `${id}@kunde.example`,
  ...extra,
});

const betrieb = (id, name, personen, extra = {}) => ({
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
  nachrichten: [],
  dienstbuch: [],
  abwesenheiten: [],
  ...extra,
});

async function sitzung(raum, code, rolle, personId, { betriebNr = 0, mandantId = "m-a", demo = false } = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `${rolle} ${personId || "ohne"}`,
    bestand: raum,
    rolle,
    person: personId,
    betrieb: betriebNr,
    ...(mandantId ? { mandantId } : {}),
    demo,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, a.text).toBeTruthy();
  return a.token;
}

const codeAus = (mail) => (/Bestätigungscode: ([A-Z0-9-]+)/.exec(mail.text) || [])[1];
const mailLinkToken = (text) => decodeURIComponent(/#einladung=([A-Za-z0-9_%-]+)/.exec(text)[1]);

const bestaetigenImStore = async (raum, mandantId, personId, email) => {
  await laden().setJSON(MB.bestaetigtSchluessel(raum, mandantId, personId), {
    adresse: MB.adressWert(email),
    am: new Date().toISOString(),
  });
};

const basisBestand = (mandanten) => ({ version: 9, stand: 1, session: null, mandanten });

const T = {};
let postStapel = [];
let stapelMailImpl = null;
const stapelMail = async (an, betreff, text, opt) => {
  if (stapelMailImpl) return stapelMailImpl(an, betreff, text, opt);
  postStapel.push({ an, betreff, text, opt });
  return { ok: true };
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p29-w07-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["pfeffer", "p29", "w07", "testlauf", "0123456789"].join("-");
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  process.env.CENTRIC_EINLADUNG_STAPEL = "true";
  process.env.VAPID_PUBLIC = "vapid-oeffentlich-test";
  process.env.VAPID_PRIVATE = "vapid-privat-test";

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  for (const art of Object.keys(schutz.WEITERE)) {
    for (const dim of Object.keys(schutz.WEITERE[art])) {
      schutz.WEITERE[art][dim] = { ...schutz.WEITERE[art][dim], versuche: 100000 };
    }
  }

  daten = (await import("../server/funktionen/daten.mjs")).default;
  zustellung = (await import("../server/funktionen/zustellung.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  stapel = (await import("../server/funktionen/einladung-stapel.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  MB = await import("../server/lib/mailbestaetigung.mjs");
  S = await import("../server/lib/einladung-stapel.mjs");
  E = await import("../server/lib/einladungen.mjs");
  TK = await import("../server/lib/token.mjs");
  WP = await import("../server/lib/webpush.mjs");
  PZ = await import("../server/lib/pushziel.mjs");
  PB = await import("../server/lib/push-betrieb.mjs");
  ZR = await import("../server/lib/zustellregeln.mjs");
  ({ kontoSchreiben, alleKonten } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));

  S.stapelMailWeg(stapelMail, () => true);

  await B.bestandSchreiben(laden(), RAUM, basisBestand([
    betrieb("m-a", "Betrieb A", [
      person("l1", "leitung"),
      person("p1", "planer", { bereich: "ALLE" }),
      person("a1", "mitarbeiter"),
      person("d1", "mitarbeiter"),
      person("weg", "mitarbeiter"),
      person("promo", "mitarbeiter"),
      person("anon", "mitarbeiter", { anonym: true }),
      person("s_rev", "mitarbeiter"),
      person("s_role", "mitarbeiter"),
      person("s_zug", "mitarbeiter"),
      person("s_abt", "mitarbeiter"),
    ], {
      nachrichten: [
        { id: "n-demo-block", personId: "a1", art: "planFreigegeben", titel: "T", text: "X", ziel: "meine", zeit: "x", erstellt: new Date().toISOString(), gelesen: false, dringend: false },
      ],
    }),
    betrieb("m-b", "Betrieb B", [
      person("bl", "leitung"),
      person("a1", "mitarbeiter", { email: "a1@kunde.example" }),
    ]),
  ]), { durch: "P29-W07" });

  await B.bestandSchreiben(laden(), DEMO_RAUM, basisBestand([
    betrieb("m-d", "Demo Betrieb", [
      person("dl", "leitung"),
      person("da1", "mitarbeiter"),
    ], {
      nachrichten: [
        { id: "n-demo-ok", personId: "da1", art: "planFreigegeben", titel: "T", text: "X", ziel: "meine", zeit: "x", erstellt: new Date().toISOString(), gelesen: false, dringend: false },
      ],
    }),
  ]), { durch: "P29-W07" });

  T.l1 = await sitzung(RAUM, "W07L-AAAA-0001", "leitung", "l1", { mandantId: "m-a" });
  T.p1 = await sitzung(RAUM, "W07P-AAAA-0002", "planer", "p1", { mandantId: "m-a" });
  T.a1 = await sitzung(RAUM, "W07A-AAAA-0003", "mitarbeiter", "a1", { mandantId: "m-a" });
  T.demoNormal = await sitzung(RAUM, "W07D-AAAA-0004", "leitung", "d1", { mandantId: "m-a", demo: true });
  T.demoRaum = await sitzung(DEMO_RAUM, "W07D-BBBB-0005", "leitung", "dl", { mandantId: "m-d", demo: true });
  T.betr = await sitzung(RAUM, "W07B-BBBB-0006", "betreiber", null, { mandantId: null });
  T.bl = await sitzung(RAUM, "W07L-BBBB-0007", "leitung", "bl", { betriebNr: 1, mandantId: "m-b" });
  T.weg = await sitzung(RAUM, "W07W-AAAA-0008", "planer", "weg", { mandantId: "m-a" });
});

beforeEach(() => {
  io.mails.length = 0;
  io.pushes.length = 0;
  io.mailImpl = null;
  io.pushImpl = null;
  postStapel = [];
  stapelMailImpl = null;
  S._tokenLeeren();
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  process.env.CENTRIC_EINLADUNG_STAPEL = "true";
  delete process.env.CENTRIC_TESTRAUM_MAIL;
  delete process.env.CENTRIC_TESTRAUM_MAIL_TAG_MAX;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  for (const n of SPERREN) delete process.env[n];
  PB.pushBetriebZuruecksetzenFuerPruefungen();
});

afterEach(() => {
  delete process.env.CENTRIC_TESTRAUM_MAIL;
  delete process.env.CENTRIC_TESTRAUM_MAIL_TAG_MAX;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  for (const n of SPERREN) delete process.env[n];
  vi.useRealTimers();
});

afterAll(async () => {
  S.stapelMailWeg();
  delete process.env.CENTRIC_MAILBESTAETIGUNG;
  delete process.env.CENTRIC_EINLADUNG_STAPEL;
  await rm(wurzel, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("1. Z19 Mailbestaetigung — Demo, Ablauf, Replay, Race, Fail-Closed", () => {
  it("Demo-Konten senden keine Mail und erhalten keine fehlerhaften 400er (auch mit CENTRIC_TESTRAUM_MAIL=ja und im Normalraum)", async () => {
    process.env.CENTRIC_TESTRAUM_MAIL = "ja";
    for (const tok of [T.demoNormal, T.demoRaum]) {
      const sch = await anfrage(zustellung, "/zustellung/schluessel", { methode: "GET", token: tok });
      expect(sch.status).toBe(200);
      expect(sch.mailbestaetigung).toBe(false);

      const st = await anfrage(zustellung, "/zustellung/mailbestaetigung", { methode: "GET", token: tok });
      // W25C-Vertrag (w26-w02): echte Demo-Räume (demo-*) liefern neutrales 200 ohne Adresse/Quote; Normalraum-Demo bleibt 403.
      if (tok === T.demoRaum) {
        expect(st.status).toBe(200);
        expect(st.adresse).toBe(false);
        expect(st.demo).toBe(true);
      } else {
        expect(st.status).toBe(403);
      }
      expect(st.status).not.toBe(400);

      const anf = await anfrage(zustellung, "/zustellung/mailbestaetigung/anfordern", { token: tok, rumpf: {} });
      expect(anf.status).toBe(409);
      expect(anf.grund).toBe("testraum");

      const best = await anfrage(zustellung, "/zustellung/mailbestaetigung/bestaetigen", { token: tok, rumpf: { code: "ABCD-EFGH-JKLM" } });
      expect(best.status).toBe(403);
      expect(best.status).not.toBe(400);
    }
    expect(io.mails).toEqual([]);
    const schBetr = await anfrage(zustellung, "/zustellung/schluessel", { methode: "GET", token: T.betr });
    expect(schBetr.status).toBe(200);
    expect(schBetr.mailbestaetigung).toBe(false);
  });

  it("exakter Ablaufzeitpunkt, korrupte/erschoepfte fehlversuche und Delete-Fehler sind fail-closed", async () => {
    const m = { id: "m-fc", name: "FC", personen: [] };
    const p = { id: "fc1", email: "fc1@kunde.example" };
    const store = laden();

    expect(await MB.bestaetigungAnfordern(store, { raum: "rfc", m, p, jetzt: FEST })).toEqual({ ok: true, trocken: true });
    const c1 = codeAus(io.mails.at(-1));
    // Exakt bei Ablauf (ablauf === jetzt): abgelaufen
    expect(await MB.bestaetigen(store, { raum: "rfc", m, p, code: c1, jetzt: FEST + MB.CODE_FRIST_MS })).toEqual({ ok: false, grund: "ungueltig" });

    // Negativer Fehlversuchszaehler: fail-closed (auch echter Code abgewiesen und geloescht)
    const p2 = { id: "fc2", email: "fc2@kunde.example" };
    expect(await MB.bestaetigungAnfordern(store, { raum: "rfc", m, p: p2, jetzt: FEST })).toEqual({ ok: true, trocken: true });
    const c2 = codeAus(io.mails.at(-1));
    const ck2 = MB.codeSchluessel("rfc", m.id, p2.id);
    const eintrag2 = await store.get(ck2, { type: "json" });
    await store.setJSON(ck2, { ...eintrag2, fehlversuche: -10 });
    expect(await MB.bestaetigungStand(store, { raum: "rfc", m, p: p2, jetzt: FEST })).toMatchObject({ ausstehend: false });
    expect(await MB.bestaetigen(store, { raum: "rfc", m, p: p2, code: c2, jetzt: FEST + 1000 })).toEqual({ ok: false, grund: "ungueltig" });
    expect(await store.get(ck2, { type: "json" })).toBeNull();

    // Delete-Fehler beim 5. Fehlversuch: Eintrag bleibt auf FEHLVERSUCHE_MAX, richtiger Code scheitert danach weiter
    const p3 = { id: "fc3", email: "fc3@kunde.example" };
    expect(await MB.bestaetigungAnfordern(store, { raum: "rfc", m, p: p3, jetzt: FEST })).toEqual({ ok: true, trocken: true });
    const c3 = codeAus(io.mails.at(-1));
    const ck3 = MB.codeSchluessel("rfc", m.id, p3.id);
    const eintrag3 = await store.get(ck3, { type: "json" });
    await store.setJSON(ck3, { ...eintrag3, fehlversuche: MB.FEHLVERSUCHE_MAX - 1 });
    const kaputtDelete = {
      get: (k, o) => store.get(k, o),
      setJSON: (k, v) => store.setJSON(k, v),
      delete: async () => { throw new Error("disk-busy"); },
    };
    expect(await MB.bestaetigen(kaputtDelete, { raum: "rfc", m, p: p3, code: "ZZZZ-ZZZZ-ZZZZ", jetzt: FEST + 1000 })).toEqual({ ok: false, grund: "ungueltig" });
    expect((await store.get(ck3, { type: "json" }))?.fehlversuche).toBe(MB.FEHLVERSUCHE_MAX);
    expect(await MB.bestaetigen(store, { raum: "rfc", m, p: p3, code: c3, jetzt: FEST + 2000 })).toEqual({ ok: false, grund: "ungueltig" });
  });

  it("anonymisierte Person und fehlender Pfeffer in Produktion sind fail-closed ohne offenen Code zu zerstoeren", async () => {
    const store = laden();
    const m = { id: "m-pf", name: "PF", personen: [] };
    const pAnon = { id: "pa1", email: "stale@kunde.example", anonym: true };
    expect(await MB.bestaetigungAnfordern(store, { raum: "rpf", m, p: pAnon, jetzt: FEST })).toEqual({ ok: false, grund: "keineAdresse" });
    expect(io.mails).toEqual([]);

    const p = { id: "pf1", email: "pf1@kunde.example" };
    expect(await MB.bestaetigungAnfordern(store, { raum: "rpf", m, p, jetzt: FEST })).toEqual({ ok: true, trocken: true });
    const code = codeAus(io.mails.at(-1));
    const ck = MB.codeSchluessel("rpf", m.id, p.id);

    const altPfeffer = process.env.CENTRIC_PFEFFER;
    const altEnv = process.env.NODE_ENV;
    delete process.env.CENTRIC_PFEFFER;
    process.env.NODE_ENV = "production";
    try {
      expect(await MB.bestaetigen(store, { raum: "rpf", m, p, code, jetzt: FEST + 1000 })).toEqual({ ok: false, grund: "ungueltig" });
      expect(await store.get(ck, { type: "json" })).not.toBeNull();
    } finally {
      process.env.CENTRIC_PFEFFER = altPfeffer;
      if (altEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = altEnv;
    }
    expect(await MB.bestaetigen(store, { raum: "rpf", m, p, code, jetzt: FEST + 2000 })).toEqual({ ok: true });
  });

  it("Race zwischen bestaetigen (Fehlversuch) und bestaetigungAnfordern ueberschreibt den neuen Code nicht; Cross-Tenant-Code gilt nicht", async () => {
    const store = laden();
    const mA = { id: "m-race-a", name: "A", personen: [] };
    const mB = { id: "m-race-b", name: "B", personen: [] };
    const p = { id: "same-id", email: "same@kunde.example" };

    expect(await MB.bestaetigungAnfordern(store, { raum: "rr", m: mA, p, jetzt: FEST })).toEqual({ ok: true, trocken: true });
    const c1 = codeAus(io.mails.at(-1));
    // Cross-Tenant: derselbe Code & dieselbe person.id & dieselbe Adresse in Betrieb B schlaegt fehl
    expect(await MB.bestaetigen(store, { raum: "rr", m: mB, p, code: c1, jetzt: FEST + 1000 })).toEqual({ ok: false, grund: "ungueltig" });

    // Verzoegertes get in bestaetigen: waehrenddessen fordert die Person nach Cooldown einen neuen Code c2 an
    let signalGelesen;
    const gelesen = new Promise((r) => { signalGelesen = r; });
    const verzoegert = {
      get: async (k, o) => {
        const w = await store.get(k, o);
        if (k === MB.codeSchluessel("rr", mA.id, p.id)) {
          signalGelesen();
          await new Promise((r) => setTimeout(r, 40));
        }
        return w;
      },
      setJSON: (k, v) => store.setJSON(k, v),
      setJSONWennNeu: (k, v) => store.setJSONWennNeu(k, v),
      delete: (k) => store.delete(k),
    };
    const falschLauf = MB.bestaetigen(verzoegert, { raum: "rr", m: mA, p, code: "ZZZZ-ZZZZ-ZZZZ", jetzt: FEST + MB.NEU_FRUEHESTENS_MS + 1000 });
    await gelesen;
    const neuLauf = MB.bestaetigungAnfordern(store, { raum: "rr", m: mA, p, jetzt: FEST + MB.NEU_FRUEHESTENS_MS + 2000 });
    const [rFalsch, rNeu] = await Promise.all([falschLauf, neuLauf]);
    expect(rFalsch).toEqual({ ok: false, grund: "ungueltig" });
    expect(rNeu).toEqual({ ok: true, trocken: true });
    const c2 = codeAus(io.mails.at(-1));
    expect(c2).not.toBe(c1);
    expect(await MB.bestaetigen(store, { raum: "rr", m: mA, p, code: c2, jetzt: FEST + MB.NEU_FRUEHESTENS_MS + 3000 })).toEqual({ ok: true });
    // Doppelte Bestaetigung: Replay scheitert
    expect(await MB.bestaetigen(store, { raum: "rr", m: mA, p, code: c2, jetzt: FEST + MB.NEU_FRUEHESTENS_MS + 4000 })).toEqual({ ok: false, grund: "ungueltig" });
  });
});

describe("2. Z7/Z14 Einladungen & Stapeleinladung — Ablauf, Race, RAM-Token, Demo, Testraum-Quote", () => {
  it("Demo-Konto erhaelt 403 auf Stapeleinladung; Token mit exaktem Ablauf oder NaN-bis wird abgewiesen", async () => {
    expect((await anfrage(stapel, "/api/einladung/stapel", { token: T.demoNormal, rumpf: { aktion: "vorschau" } })).status).toBe(403);
    expect((await anfrage(stapel, "/api/einladung/stapel", { token: T.demoRaum, rumpf: { aktion: "vorschau" } })).status).toBe(403);

    const store = laden();
    const t1 = await TK.tokenAusstellen(store, { zweck: "einladung", nr: 1, inhalt: { art: "zugang" }, jetzt: () => FEST });
    // Vertrag wie registrierung.test.js: `bis` ist einschließlich gültig, ab `bis + 1 ms` abgelaufen.
    expect((await TK.tokenAnsehen(store, t1.token, { zweck: "einladung", jetzt: () => t1.bis })).grund).toBe(null);
    expect((await TK.tokenAnsehen(store, t1.token, { zweck: "einladung", jetzt: () => t1.bis + 1 })).grund).toBe("abgelaufen");
    expect((await TK.tokenEinloesen(store, t1.token, { zweck: "einladung", jetzt: () => t1.bis + 1 })).grund).toBe("abgelaufen");

    const t2 = await TK.tokenAusstellen(store, { zweck: "einladung", nr: 1, inhalt: { art: "zugang" }, jetzt: () => FEST });
    await store.setJSON(t2.schluessel, { zweck: "einladung", nr: 1, bis: "kaputt", art: "zugang" });
    expect((await TK.tokenAnsehen(store, t2.token, { zweck: "einladung", jetzt: () => FEST })).grund).toBe("abgelaufen");
    expect((await TK.tokenEinloesen(store, t2.token, { zweck: "einladung", jetzt: () => FEST })).grund).toBe("abgelaufen");
  });

  it("RAM-Token-Retry versendet keinen Link nach Widerruf, Rollenwechsel oder bereits erstelltem Zugang", async () => {
    const store = laden();
    for (const id of ["s_rev", "s_role", "s_zug"]) {
      await bestaetigenImStore(RAUM, "m-a", id, `${id}@kunde.example`);
    }
    stapelMailImpl = () => ({ ok: false, klasse: "temporaer" });
    const start = await anfrage(stapel, "/api/einladung/stapel", {
      token: T.l1,
      rumpf: { aktion: "start", personIds: ["s_rev", "s_role", "s_zug"], bestaetigung: { zugangscode: "W07L-AAAA-0001" } },
    });
    expect(start.status, start.text).toBe(200);
    await S.stapelLauf(store, { mail: stapelMail, jetzt: () => Date.now() });

    const sKey = S.stapelSchluessel(RAUM, "m-a");
    const eintrag = await store.get(sKey, { type: "json" });
    const invRev = eintrag.posten.find((p) => p.person === "s_rev")?.einladung;
    expect(invRev).toBeTruthy();

    // 1) Einladung fuer s_rev manuell widerrufen
    expect((await anfrage(einladung, "/api/einladung/widerrufen", { token: T.l1, rumpf: { id: invRev } })).status).toBe(200);
    // 2) Rolle fuer s_role geaendert
    const g = await B.bestandLesen(store, RAUM);
    const neuB = structuredClone(g.bestand);
    neuB.mandanten[0].personen.find((p) => p.id === "s_role").rolle = "subplaner";
    await B.bestandSchreiben(store, RAUM, neuB, { durch: "P29-W07" });
    // 3) s_zug hat inzwischen einen aktiven Zugang
    await kontoSchreiben(store, ablageSchluessel("W07Z-ZUGA-9999"), {
      name: "Zugang", bestand: RAUM, rolle: "mitarbeiter", person: "s_zug", betrieb: 0, mandantId: "m-a", demo: false, angelegt: "2026-01-01T00:00:00.000Z",
    });

    stapelMailImpl = null;
    await S.stapelLauf(store, { mail: stapelMail, jetzt: () => Date.now() + 120_000 });
    expect(postStapel).toEqual([]);

    const status = await anfrage(stapel, "/api/einladung/stapel", { token: T.l1, rumpf: { aktion: "status" } });
    expect(status.stapel.posten.find((p) => p.person.id === "s_rev")).toMatchObject({ stand: "fehler", grund: "abgewiesen" });
    expect(status.stapel.posten.find((p) => p.person.id === "s_role")).toMatchObject({ stand: "fehler", grund: "abgewiesen" });
    expect(status.stapel.posten.find((p) => p.person.id === "s_zug")).toMatchObject({ stand: "uebersprungen", grund: "hat-zugang" });
  });

  it("Abbruch waehrend laufender Pruefung verhindert Ausstellen und Versand", async () => {
    const store = laden();
    await bestaetigenImStore(RAUM, "m-a", "s_abt", "s_abt@kunde.example");
    const start = await anfrage(stapel, "/api/einladung/stapel", {
      token: T.l1,
      rumpf: { aktion: "start", personIds: ["s_abt"], bestaetigung: { zugangscode: "W07L-AAAA-0001" } },
    });
    expect(start.status, start.text).toBe(200);
    const sKey = S.stapelSchluessel(RAUM, "m-a");
    let abgebrochen = false;
    let abbruchStatus = 0;
    const raceStore = {
      get: async (k, o) => {
        if (!abgebrochen && k.includes("mailbest:")) {
          abgebrochen = true;
          abbruchStatus = (await anfrage(stapel, "/api/einladung/stapel", { token: T.l1, rumpf: { aktion: "abbrechen" } })).status;
        }
        return store.get(k, o);
      },
      getWithMetadata: (k, o) => store.getWithMetadata(k, o),
      setJSON: (k, v, o) => store.setJSON(k, v, o),
      setJSONWennNeu: (k, v) => store.setJSONWennNeu(k, v),
      delete: (k) => store.delete(k),
      list: (o) => store.list(o),
      getMetadata: (k) => store.getMetadata(k),
    };
    await S.stapelLauf(raceStore, { mail: stapelMail, jetzt: () => Date.now() });
    expect(abgebrochen).toBe(true);
    expect(abbruchStatus).toBe(200);
    expect(postStapel).toEqual([]);
    const e = await store.get(sKey, { type: "json" });
    expect(e.status).toBe("abgebrochen");
    expect(e.posten[0].stand).toBe("abgebrochen");
    expect(await E.offeneEinladungen(store, { raum: RAUM, mandantId: "m-a", personId: "s_abt" })).toEqual([]);
  });

  it("Testraum-Kontingent wird bei klasse=konfiguration wieder freigegeben; korrupter Startzeitpunkt haelt fail-closed an", async () => {
    const store = laden();
    const tRaum = "t-p29-w07-konfig";
    await B.bestandSchreiben(store, tRaum, basisBestand([
      betrieb("m-t", "Testbetrieb", [person("tl", "leitung"), person("tm1", "mitarbeiter"), person("tm2", "mitarbeiter")]),
    ]), { durch: "P29-W07" });
    await bestaetigenImStore(tRaum, "m-t", "tm1", "tm1@kunde.example");
    await bestaetigenImStore(tRaum, "m-t", "tm2", "tm2@kunde.example");
    const tLeit = await sitzung(tRaum, "W07T-LEIT-0001", "leitung", "tl", { mandantId: "m-t" });

    process.env.CENTRIC_TESTRAUM_MAIL = "ja";
    process.env.CENTRIC_TESTRAUM_MAIL_TAG_MAX = "1";
    stapelMailImpl = () => ({ ok: false, klasse: "konfiguration" });
    const st = await anfrage(stapel, "/api/einladung/stapel", {
      token: tLeit,
      rumpf: { aktion: "start", personIds: ["tm1"], bestaetigung: { zugangscode: "W07T-LEIT-0001" } },
    });
    expect(st.status, st.text).toBe(200);
    await S.stapelLauf(store, { mail: stapelMail, jetzt: () => Date.now() });
    let e = await store.get(S.stapelSchluessel(tRaum, "m-t"), { type: "json" });
    expect(e).toMatchObject({ status: "angehalten", anhaltGrund: "mail-konfiguration" });

    // Nach Behebung der Mail-Konfiguration ist der einzige Testraum-Platz noch frei
    stapelMailImpl = null;
    expect((await anfrage(stapel, "/api/einladung/stapel", { token: tLeit, rumpf: { aktion: "fortsetzen" } })).status).toBe(200);
    await S.stapelLauf(store, { mail: stapelMail, jetzt: () => Date.now() + 120_000 });
    expect(postStapel).toHaveLength(1);
    expect(postStapel[0].an).toBe("tm1@kunde.example");

    // Korrupter Startzeitpunkt (ohne laufStart, unlesbares gestartet) haelt fail-closed an
    const sKey = S.stapelSchluessel(tRaum, "m-t");
    e = await store.get(sKey, { type: "json" });
    e.status = "laeuft";
    delete e.laufStart;
    e.gestartet = "kaputt";
    e.posten.push({ person: "tm2", rolle: "mitarbeiter", stand: "wartet", versuche: 0 });
    await store.setJSON(sKey, e);
    postStapel = [];
    await S.stapelLauf(store, { mail: stapelMail, jetzt: () => Date.now() + 240_000 });
    expect(postStapel).toEqual([]);
    expect(await store.get(sKey, { type: "json" })).toMatchObject({ status: "angehalten", anhaltGrund: "laufzeit" });
  });
});

describe("3. PB-39 Web-Push, Push-Sperre & Zustellregeln", () => {
  it("Demo-Sitzung im Normalraum wird bei /zustellung/senden mit 403 blockiert; im Demoraum 200 ohne Mail", async () => {
    expect((await anfrage(zustellung, "/zustellung/senden", { token: T.demoNormal, rumpf: { nachrichten: ["n-demo-block"] } })).status).toBe(403);
    expect(io.mails).toEqual([]);
    expect(io.pushes).toEqual([]);

    const demoRes = await anfrage(zustellung, "/zustellung/senden", { token: T.demoRaum, rumpf: { nachrichten: ["n-demo-ok"] } });
    expect(demoRes.status).toBe(200);
    expect(io.mails).toEqual([]);
  });

  it("entfernte Person kann nicht mehr zustellen (403); befoerderte Sitzung ohne 2FA darf kein Push anmelden (401), aber abmelden (200)", async () => {
    const store = laden();
    const g = await B.bestandLesen(store, RAUM);
    const neu = structuredClone(g.bestand);
    neu.mandanten[0].personen = neu.mandanten[0].personen.filter((p) => p.id !== "weg");
    await B.bestandSchreiben(store, RAUM, neu, { durch: "P29-W07" });
    expect([401, 403]).toContain((await anfrage(zustellung, "/zustellung/senden", { token: T.weg, rumpf: { nachrichten: ["n-demo-block"] } })).status);

    const tPromo1 = await sitzung(RAUM, "W07M-PROM-0001", "mitarbeiter", "promo", { mandantId: "m-a" });
    const tPromo2 = await sitzung(RAUM, "W07M-PROM-0002", "mitarbeiter", "promo", { mandantId: "m-a" });
    const g2 = await B.bestandLesen(store, RAUM);
    const neu2 = structuredClone(g2.bestand);
    neu2.mandanten[0].personen.find((p) => p.id === "promo").rolle = "leitung";
    await B.bestandSchreiben(store, RAUM, neu2, { durch: "P29-W07" });

    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    const an = await anfrage(zustellung, "/zustellung/anmelden", {
      token: tPromo1,
      rumpf: { anmeldung: { endpoint: "https://fcm.googleapis.com/push/promo", keys: { p256dh: "Abcd_-12=", auth: "xy_-9" } } },
    });
    expect(an.status).toBe(401);
    expect(an.zweifaktor).toBe("neu-anmelden");
    expect((await anfrage(zustellung, "/zustellung/abmelden", { token: tPromo2, rumpf: { geraet: null } })).status).toBe(200);
  });

  it("Push-Sperre (423 ohne 5xx), SSRF-Endpunktpruefung und sendePush-Timeout ohne unhandledRejection", async () => {
    process.env.CENTRIC_PUSH_ANMELDUNG_SPERRE = "ja";
    expect((await anfrage(zustellung, "/zustellung/anmelden", {
      token: T.a1,
      rumpf: { anmeldung: { endpoint: "https://fcm.googleapis.com/push/blocked", keys: {} } },
    })).status).toBe(423);
    expect((await anfrage(zustellung, "/zustellung/schluessel", { methode: "GET", token: T.a1 })).pushAnmeldung).toBe(false);
    expect((await anfrage(zustellung, "/zustellung/abmelden", { token: T.a1, rumpf: { geraet: null } })).status).toBe(200);

    process.env.CENTRIC_PUSH_ZUSTELLUNG_SPERRE = "1";
    expect(await WP.sendePush({ endpoint: "https://fcm.googleapis.com/push/ok", keys: {} }, "T", "X", null))
      .toEqual({ ok: false, erloschen: false, klasse: "gesperrt", fehler: "push-gesperrt" });
    delete process.env.CENTRIC_PUSH_ANMELDUNG_SPERRE;
    delete process.env.CENTRIC_PUSH_ZUSTELLUNG_SPERRE;

    expect(PZ.pushEndpunktErlaubt("https://fcm.googleapis.com/push/1")).toBe(true);
    for (const schlecht of [
      "http://fcm.googleapis.com/push/1",
      "https://fcm.googleapis.com:8443/push/1",
      "https://127.0.0.1/push/1",
      "https://127.0.0.1;.push.apple.com/x",
      "https://u:p@fcm.googleapis.com/push/1",
      "https://fcm.googleapis.com\\@evil.example/x",
    ]) {
      expect(PZ.pushEndpunktErlaubt(schlecht), schlecht).toBe(false);
    }

    vi.useFakeTimers();
    const unbehandelt = [];
    const fang = (e) => unbehandelt.push(e);
    process.on("unhandledRejection", fang);
    try {
      io.pushImpl = () => new Promise((_, nein) => {
        setTimeout(() => nein(Object.assign(new Error("spaet"), { statusCode: 503 })), WP.PUSH_FRIST_MS + 2000);
      });
      const p = WP.sendePush({ endpoint: "https://fcm.googleapis.com/push/slow", keys: {} }, "T", "X", null);
      await vi.advanceTimersByTimeAsync(WP.PUSH_FRIST_MS + 1000);
      expect(await p).toEqual({ ok: false, erloschen: false, klasse: "temporaer", status: undefined, fehler: "zeit" });
      await vi.advanceTimersByTimeAsync(2000);
      await Promise.resolve();
      expect(unbehandelt).toEqual([]);
    } finally {
      process.off("unhandledRejection", fang);
    }
  });

  it("zustellregeln: leere Eintraege in backoffPlan und leere Env-Werte in kontingente() fallen auf Vorgaben zurueck", () => {
    expect(ZR.backoffPlan("60,,300")).toEqual([60, 300, 1800, 7200]);
    const altP = process.env.CENTRIC_ZUSTELL_PERSON_MAIL;
    const altB = process.env.CENTRIC_ZUSTELL_BETRIEB_MAIL;
    try {
      process.env.CENTRIC_ZUSTELL_PERSON_MAIL = "";
      process.env.CENTRIC_ZUSTELL_BETRIEB_MAIL = "   ";
      const k = ZR.kontingente();
      expect(k.personMail).toBe(10);
      expect(k.betriebMail).toBe(200);
    } finally {
      if (altP === undefined) delete process.env.CENTRIC_ZUSTELL_PERSON_MAIL; else process.env.CENTRIC_ZUSTELL_PERSON_MAIL = altP;
      if (altB === undefined) delete process.env.CENTRIC_ZUSTELL_BETRIEB_MAIL; else process.env.CENTRIC_ZUSTELL_BETRIEB_MAIL = altB;
    }
  });
});
