/* ==========================================================================
   W32 — server/lib/versand.mjs: sperrWert / CENTRIC_PFEFFER .trim()-Prüfung

   Stellt sicher (analog W31/48f3d1c7f für codes, mailbestaetigung, zweifaktor):
   - Leer-/Nur-Leerraum-CENTRIC_PFEFFER gilt als fehlend:
     * NODE_ENV=production → null (fail-closed: keine Adresssperre gespeichert,
       keine bestehende Sperre greift, kein schwacher Leerraum-HMAC).
     * NODE_ENV=test       → Dev-Fallback SHA-256 wie ungesetzt (kein
       Leerraum-HMAC).
   - Gültige (nicht nur aus Leerraum bestehende) CENTRIC_PFEFFER-Werte werden
     unverändert (roh, ohne Trim) für den HMAC genutzt — keine stille
     Schlüsseländerung bei Randleerzeichen.
   - mailAdresse() und zustellKonfiguration() behandeln Nur-Leerraum korrekt.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { createHash, createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const post = vi.hoisted(() => ({ mails: [], mailAntworten: [] }));
vi.mock("../server/lib/post.mjs", async (original) => ({
  ...(await original()),
  sendeMail: async (an, betreff, text, opt = {}) => {
    const a = post.mailAntworten.length ? post.mailAntworten.shift() : { ok: true };
    post.mails.push({ an, betreff, text, idempotenz: opt.idempotenz });
    return a;
  },
}));

const RAUM = "w32";
const JETZT = Date.parse("2026-12-27T06:00:00.000Z");
const EMAIL = "L1@Kunde.Example";
const EMAIL_LOWER = EMAIL.toLowerCase();
const devHash = (a) => createHash("sha256").update(String(a)).digest("hex").slice(0, 24);
const hmacHash = (key, a) => createHmac("sha256", key).update(`unzustellbar:${a}`).digest("hex").slice(0, 32);

let wurzel, store, V, Z;
let origNodeEnv, origPfeffer;
let origResend, origAbsender, origMailWeg, origVapidPub, origVapidPriv;

const person = (id, email = EMAIL) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle: "leitung",
  email,
});
const mitteilung = (id, personId, art = "planGeaendert") => ({
  id,
  personId,
  art,
  titel: `T-${id}`,
  text: `X-${id}`,
  ziel: "meine",
  zeit: "x",
  erstellt: new Date(JETZT).toISOString(),
  gelesen: false,
  dringend: true,
});
const betrieb = (nachrichten, email = EMAIL) => ({
  id: "m-w32",
  name: "Betrieb W32",
  einheiten: [{ id: "e1" }],
  personen: [person("l1", email)],
  nachrichten,
  notrufe: [],
  anfragen: [],
  abweichungen: {},
});
const stelleZu = (m, ids) =>
  V.zustellen(store, { raum: RAUM, bestand: { mandanten: [m] }, m, ids, jetzt: JETZT });
const leseStatus = (m, nid) =>
  store.get(V.statusSchluessel(RAUM, m.id, nid, "mail"), { type: "json" });
const leseSperre = (m, personId = "l1") =>
  store.get(V.sperrSchluessel(RAUM, m.id, personId), { type: "json" });

const setEnv = (k, v) => {
  if (v === undefined) delete process.env[k];
  else process.env[k] = v;
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w32-versand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_ZUSTELL_PERSON_MAIL = "1000";
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  V = await import("../server/lib/versand.mjs");
  Z = await import("../server/lib/zustellzaehler.mjs");
});

afterAll(async () => {
  await rm(wurzel, { recursive: true, force: true });
});

beforeEach(async () => {
  origNodeEnv = process.env.NODE_ENV;
  origPfeffer = process.env.CENTRIC_PFEFFER;
  origResend = process.env.RESEND_API_KEY;
  origAbsender = process.env.CENTRIC_ABSENDER;
  origMailWeg = process.env.CENTRIC_MAIL_WEG;
  origVapidPub = process.env.VAPID_PUBLIC;
  origVapidPriv = process.env.VAPID_PRIVATE;
  post.mails.length = 0;
  post.mailAntworten.length = 0;
  Z.zustellZaehlungLeeren();
  V.kontingentCacheLeeren();
  process.env.CENTRIC_ZUSTELL_BACKOFF = "0,0";
  for (const praefix of ["zustellung:", "zustellclaim:", "zustellwarte:", "zustellquote:", "unzustellbar:", "push:"]) {
    const { blobs } = await store.list({ prefix: praefix });
    for (const b of blobs) await store.delete(b.key);
  }
});

afterEach(() => {
  setEnv("NODE_ENV", origNodeEnv);
  setEnv("CENTRIC_PFEFFER", origPfeffer);
  setEnv("RESEND_API_KEY", origResend);
  setEnv("CENTRIC_ABSENDER", origAbsender);
  setEnv("CENTRIC_MAIL_WEG", origMailWeg);
  setEnv("VAPID_PUBLIC", origVapidPub);
  setEnv("VAPID_PRIVATE", origVapidPriv);
});

describe("W32 versand.mjs sperrWert & .trim()-Härtung", () => {
  it.each([
    ["undefined", undefined],
    ["leer", ""],
    ["Leerzeichen", "   "],
    ["Tab/Zeilenumbruch", "\t\r\n "],
  ])("Produktion + CENTRIC_PFEFFER=%s: fail-closed (keine Sperre geschrieben, keine Sperre greift)", async (_label, bad) => {
    process.env.NODE_ENV = "production";
    setEnv("CENTRIC_PFEFFER", bad);
    const m = betrieb([mitteilung("n1", "l1"), mitteilung("n2", "l1", "planFreigegeben"), mitteilung("n3", "l1", "planGeaendert")]);

    post.mailAntworten.push({ ok: false, klasse: "dauerhaft", status: 422, ursache: "empfaenger" });
    await stelleZu(m, ["n1"]);
    expect(await leseStatus(m, "n1")).toMatchObject({ status: "gescheitert", grund: "dauerhaft", code: "http-422" });
    expect(await leseSperre(m)).toBeNull();

    // Zweite Mitteilung wird erneut versucht (nicht als unzustellbar übersprungen).
    await stelleZu(m, ["n2"]);
    expect(post.mails).toHaveLength(2);
    expect(await leseStatus(m, "n2")).toMatchObject({ status: "gesendet" });

    // Auch eine vorab gespeicherte Leerraum-HMAC- oder Dev-Hash-Sperre greift in Produktion nicht.
    const fakeAdresse = typeof bad === "string" && bad.length > 0 ? hmacHash(bad, EMAIL_LOWER) : devHash(EMAIL_LOWER);
    await store.setJSON(V.sperrSchluessel(RAUM, m.id, "l1"), {
      adresse: fakeAdresse,
      ursache: "empfaenger",
      zeit: new Date(JETZT).toISOString(),
    });
    await stelleZu(m, ["n3"]);
    expect(post.mails).toHaveLength(3);
    expect(await leseStatus(m, "n3")).toMatchObject({ status: "gesendet" });
  });

  it.each([
    ["undefined", undefined],
    ["leer", ""],
    ["Leerzeichen", "   "],
    ["Tab/Zeilenumbruch", "\t\n"],
  ])("Nicht-Produktion + CENTRIC_PFEFFER=%s: nutzt Dev-Hash statt Leerraum-HMAC", async (_label, bad) => {
    process.env.NODE_ENV = "test";
    setEnv("CENTRIC_PFEFFER", bad);
    const m = betrieb([mitteilung("d1", "l1"), mitteilung("d2", "l1", "planFreigegeben")]);

    post.mailAntworten.push({ ok: false, klasse: "dauerhaft", status: 422, ursache: "empfaenger" });
    await stelleZu(m, ["d1"]);
    const sp = await leseSperre(m);
    expect(sp).toMatchObject({ adresse: devHash(EMAIL_LOWER), ursache: "empfaenger" });
    if (typeof bad === "string" && bad.length > 0) {
      expect(sp.adresse).not.toBe(hmacHash(bad, EMAIL_LOWER));
    }

    await stelleZu(m, ["d2"]);
    expect(post.mails).toHaveLength(1);
    expect(await leseStatus(m, "d2")).toMatchObject({ status: "uebersprungen", grund: "unzustellbar" });
  });

  it("Nicht-Produktion: vorab gespeicherter Leerraum-HMAC sperrt nicht", async () => {
    process.env.NODE_ENV = "test";
    process.env.CENTRIC_PFEFFER = "   ";
    const m = betrieb([mitteilung("d3", "l1")]);
    await store.setJSON(V.sperrSchluessel(RAUM, m.id, "l1"), {
      adresse: hmacHash("   ", EMAIL_LOWER),
      ursache: "empfaenger",
      zeit: new Date(JETZT).toISOString(),
    });

    await stelleZu(m, ["d3"]);
    expect(post.mails).toHaveLength(1);
    expect(await leseStatus(m, "d3")).toMatchObject({ status: "gesendet" });
  });

  it("Gültiger CENTRIC_PFEFFER behält exakten Rohwert (kein Trim bei Randleerzeichen)", async () => {
    process.env.NODE_ENV = "production";
    const keyOhneRand = "w32-raw-key";
    const keyMitRand = "  w32-raw-key  ";
    const m = betrieb([
      mitteilung("r1", "l1"),
      mitteilung("r2", "l1", "planFreigegeben"),
      mitteilung("r3", "l1", "planGeaendert"),
    ]);

    process.env.CENTRIC_PFEFFER = keyMitRand;
    post.mailAntworten.push({ ok: false, klasse: "dauerhaft", status: 422, ursache: "empfaenger" });
    await stelleZu(m, ["r1"]);
    const sp = await leseSperre(m);
    expect(sp).toMatchObject({ adresse: hmacHash(keyMitRand, EMAIL_LOWER), ursache: "empfaenger" });
    expect(sp.adresse).not.toBe(hmacHash(keyOhneRand, EMAIL_LOWER));

    // Mit identischem Rohwert greift die Sperre.
    await stelleZu(m, ["r2"]);
    expect(post.mails).toHaveLength(1);
    expect(await leseStatus(m, "r2")).toMatchObject({ status: "uebersprungen", grund: "unzustellbar" });

    // Ohne Randleerzeichen ergibt sich ein anderer HMAC → Sperre passt nicht mehr.
    process.env.CENTRIC_PFEFFER = keyOhneRand;
    await stelleZu(m, ["r3"]);
    expect(post.mails).toHaveLength(2);
    expect(await leseStatus(m, "r3")).toMatchObject({ status: "gesendet" });
  });

  it("mailAdresse trimmt gültige Adressen und weist Nur-Leerraum als keinWeg ab", async () => {
    process.env.NODE_ENV = "test";
    const mLeer = betrieb([mitteilung("m1", "l1")], "   \t  ");
    await stelleZu(mLeer, ["m1"]);
    expect(post.mails).toHaveLength(0);
    expect(await leseStatus(mLeer, "m1")).toMatchObject({ status: "uebersprungen", grund: "keinWeg" });

    const mRand = betrieb([mitteilung("m2", "l1")], "  nutzer@kunde.example  ");
    await stelleZu(mRand, ["m2"]);
    expect(post.mails).toHaveLength(1);
    expect(post.mails[0].an).toBe("nutzer@kunde.example");
    expect(await leseStatus(mRand, "m2")).toMatchObject({ status: "gesendet" });
  });

  it("zustellKonfiguration wertet Nur-Leerraum in Mail-/Push-Variablen als ungesetzt", () => {
    delete process.env.CENTRIC_MAIL_WEG;
    process.env.RESEND_API_KEY = "   ";
    process.env.CENTRIC_ABSENDER = "  post@example.org  ";
    process.env.VAPID_PUBLIC = "  \t ";
    process.env.VAPID_PRIVATE = " \n ";
    expect(V.zustellKonfiguration()).toEqual({ mail: false, push: false });

    process.env.RESEND_API_KEY = "re_synth";
    process.env.VAPID_PUBLIC = "BPUB";
    process.env.VAPID_PRIVATE = "BPRIV";
    expect(V.zustellKonfiguration()).toEqual({ mail: true, push: true });
  });
});
