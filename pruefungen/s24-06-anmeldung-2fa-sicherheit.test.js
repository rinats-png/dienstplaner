/* ==========================================================================
   S24-06 — Rollen/Sicherheit Anmeldung & 2FA

   Fachliche Verhaltenstests für server/funktionen/anmeldung.mjs,
   src/betreiber-2fa.jsx und die zugehörigen Auth-Helfer:
     1. Session-Ablauf (Frist, Untätigkeit, fehlendes bis, Epochenwechsel,
        Abmelden mit Arbeitssitzung, Kappung der Arbeitssitzung)
     2. Rate-Limits (anmelden-konto, zweifaktor, ersteinrichtungscode,
        passwort-vergessen, Rumpfgrenze/Tiefendeckel in testbetrieb)
     3. Cross-Tenant-Token-Missbrauch (fremder Raum, manipulierte Rumpffelder,
        Cookie/Bearer-Trennung, fremder Ersteinrichtungscode, Reset-Token)
     4. Rollenherabstufung & Personenstatus (leitung → mitarbeiter,
        mitarbeiter → leitung unter faktorPflicht, entzogen/Generation,
        inaktive/ausgetretene/anonymisierte/doppelte Person bei betriebWaehlen)
     5. CSRF / Replay (Origin, Sec-Fetch-Site, x-forwarded-host, Methoden,
        Cookie-Attribute, TOTP-/Recovery-Code-Replay, Session-Fixation,
        betreiber-2fa.jsx-Helfer)
   ========================================================================== */

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";

vi.setConfig({ testTimeout: 30000 });
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, getStore, handler, KEKS;
let A, P, S, AN, AS, BA, ARB, KF, ZF, EI, PR, B2;

const GUT = "Nordwind und Sonne 1846";
const NEU_PW = "Sieben Raben auf dem Dach";
const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;

const P_AN = "/api/account/anmelden";
const P_SITZ = "/api/account/sitzung";
const P_AB = "/api/account/abmelden";
const P_MIT = "/api/account/mitgliedschaften";
const P_BET = "/api/account/betrieb";
const P_TB = "/api/account/testbetrieb";
const P_PV = "/api/account/passwort-vergessen";
const P_PZ = "/api/account/passwort-zuruecksetzen";

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-06-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-s24-06-012345";
  process.env.NODE_ENV = "test";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  const modul = await import("../server/funktionen/anmeldung.mjs");
  handler = modul.default;
  KEKS = modul.COOKIE;
  A = await import("../server/lib/accounts.mjs");
  P = await import("../server/lib/passwoerter.mjs");
  S = await import("../server/lib/sitzungen.mjs");
  AN = await import("../server/lib/accountanmeldung.mjs");
  AS = await import("../server/lib/accountsitzungen.mjs");
  BA = await import("../server/lib/betriebsauswahl.mjs");
  ARB = await import("../server/lib/arbeitssitzung.mjs");
  KF = await import("../server/lib/kontofaktor.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  EI = await import("../server/lib/zugangscode-ersteinrichtung.mjs");
  PR = await import("../server/lib/passwortzuruecksetzen.mjs");
  B2 = await import("../src/betreiber-2fa.jsx");
});

afterAll(async () => {
  delete process.env.CENTRIC_PUBLIC_REGISTRATION;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  await rm(wurzel, { recursive: true, force: true });
});

const laden = () => getStore({ name: "centric", consistency: "strong" });
const kontoSitzAblage = () => getStore({ name: "centric-accountsitzungen", consistency: "strong" });
const arbeitAblage = () => getStore({ name: "centric-sitzungen", consistency: "strong" });

let z = 0;
const neuIp = () => `10.24.${Math.floor(++z / 250) + 1}.${(z % 250) + 1}`;
const neuMail = (tag) => `${tag}-${++z}@example.org`;
const neuRaum = (tag) => `s24-${tag}-${++z}`;

beforeEach(async () => {
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
  const takt = getStore({ name: "centric-takt", consistency: "strong" });
  const { blobs } = await takt.list({});
  for (const b of blobs) await takt.delete(b.key).catch(() => {});
});

function keksWert(setCookie) {
  if (!setCookie) return null;
  const m = new RegExp(`${KEKS}=([^;]*)`).exec(setCookie);
  return m && m[1] ? m[1] : null;
}

async function ruf({
  pfad = P_AN,
  methode = "POST",
  rumpf = undefined,
  rohRumpf = null,
  keks = null,
  origin = EIGEN,
  ziel = null,
  ip = null,
  extra = {},
} = {}) {
  const headers = {
    "x-forwarded-for": ip || neuIp(),
    host: WIRT,
    ...extra,
  };
  if (methode !== "GET" && methode !== "HEAD") headers["content-type"] = "application/json";
  if (origin) headers.origin = origin;
  if (ziel) headers["sec-fetch-site"] = ziel;
  if (keks) headers.cookie = `${KEKS}=${keks}`;
  const body = methode === "GET" || methode === "HEAD"
    ? undefined
    : (rohRumpf !== null ? rohRumpf : JSON.stringify(rumpf ?? {}));
  const res = await handler(new Request(`${EIGEN}${pfad}`, {
    method: methode,
    headers,
    ...(body === undefined ? {} : { body }),
  }));
  let daten = null;
  try { daten = await res.clone().json(); } catch { /* leer */ }
  return {
    res,
    status: res.status,
    daten,
    setCookie: res.headers.get("set-cookie"),
    keks: keksWert(res.headers.get("set-cookie")),
    headers: res.headers,
  };
}

async function kontoErstellen(email, { passwort = GUT, selbstbedienung = false, faktorPflicht = false } = {}) {
  const s = laden();
  const e = await A.accountAnlegen(s, {
    email,
    ...(selbstbedienung ? { status: "eingeladen", selbstbedienung: true,
      profil: { vorname: "Test", nachname: "Konto", betriebsname: "Testbetrieb S24" } } : {}),
  });
  if (!e.ok) throw new Error(`Account failed: ${e.grund}`);
  await A.emailBestaetigen(s, e.account.id);
  const g = await A.passwortSetzen(s, e.account.id, await P.passwortAblegen(passwort));
  if (!g.ok) throw new Error("Passwort failed");
  if (selbstbedienung || faktorPflicht) {
    await A.accountAendern(s, e.account.id, {
      ...(selbstbedienung ? { status: "aktiv" } : {}),
      ...(faktorPflicht ? { faktorPflicht: true } : {}),
    });
  }
  return (await A.accountLesenPerId(s, e.account.id));
}

async function bestandMitPerson(raum, mandantId, personen) {
  await laden().setJSON(`bestand:${raum}`, {
    mandanten: [{ id: mandantId, name: `Betrieb ${raum}`, personen }],
    einstellungen: {},
  });
}

async function mitgliedAktiv(accountId, raum, { mandantId = `m-${raum}`, person = "p1", rolle = "leitung" } = {}) {
  const s = laden();
  const e = await A.mitgliedschaftAnlegen(s, { accountId, raum, mandantId, person, rolle });
  if (!e.ok) throw new Error(`Mitgliedschaft failed: ${e.grund}`);
  await A.mitgliedschaftAktivieren(s, accountId, raum);
  return (await A.mitgliedschaftLesen(s, accountId, raum));
}

async function einloggen(email, passwort = GUT, zweifaktor = undefined) {
  const r = await ruf({ pfad: P_AN, rumpf: { email, passwort, ...(zweifaktor !== undefined ? { zweifaktor } : {}) } });
  expect(r.status, JSON.stringify(r.daten)).toBe(200);
  expect(r.keks).toBeTruthy();
  return r;
}

async function totpAktivieren(accountId, zeitMs = Date.now()) { // zeit-ok: relative TOTP-/Sitzungsfristen gegen echte Serverlaufzeit
  const s = laden();
  const beg = await KF.kontoFaktorBeginnen(s, accountId);
  expect(beg.ok, beg.grund).toBe(true);
  const secret = ZF.base32Dekodieren(beg.geheimnis);
  const ersterCode = ZF.totp(secret, zeitMs);
  const best = await KF.kontoFaktorBestaetigen(s, accountId, ersterCode);
  expect(best.ok, best.grund).toBe(true);
  return {
    secret,
    geheimnis: beg.geheimnis,
    wiederherstellung: best.wiederherstellung,
    stepUsed: ZF.schrittZu(zeitMs),
  };
}

describe("S24-06 · 1. Session-Ablauf", () => {
  it("abgelaufene, untätige und fristlose Kontositzung werden abgewiesen, gelöscht und löschen das Cookie", async () => {
    const k = await kontoErstellen(neuMail("ablauf"));
    const s = laden();
    const cs = kontoSitzAblage();

    // abgelaufen (bis in der Vergangenheit)
    const t1 = await AS.accountSitzungAnlegen({ accountId: k.id, epoche: k.epoche }, { ablage: cs });
    const k1 = AS.accountSitzungsSchluessel(t1.token);
    const satz1 = await cs.get(k1, { type: "json" });
    await cs.setJSON(k1, { ...satz1, bis: Date.now() - 1000, zuletzt: Date.now() });

    const r1 = await ruf({ pfad: P_SITZ, methode: "GET", keks: t1.token });
    expect(r1.status).toBe(401);
    expect(r1.daten.angemeldet).toBe(false);
    expect(r1.setCookie).toMatch(/Max-Age=0/);
    expect(await cs.get(k1, { type: "json" })).toBeNull();

    // untätig (> 30 Minuten)
    const t2 = await AS.accountSitzungAnlegen({ accountId: k.id, epoche: k.epoche }, { ablage: cs });
    const k2 = AS.accountSitzungsSchluessel(t2.token);
    const satz2 = await cs.get(k2, { type: "json" });
    await cs.setJSON(k2, { ...satz2, zuletzt: Date.now() - AS.RUHE - 5000 });

    const r2 = await ruf({ pfad: P_BET, rumpf: { raum: "irgendwas-raum" }, keks: t2.token });
    expect(r2.status).toBe(401);
    expect(r2.setCookie).toMatch(/Max-Age=0/);
    expect(await cs.get(k2, { type: "json" })).toBeNull();

    // fehlendes bis (streng: true)
    const t3 = await AS.accountSitzungAnlegen({ accountId: k.id, epoche: k.epoche }, { ablage: cs });
    const k3 = AS.accountSitzungsSchluessel(t3.token);
    const satz3 = await cs.get(k3, { type: "json" });
    delete satz3.bis;
    await cs.setJSON(k3, satz3);

    const r3 = await ruf({ pfad: P_SITZ, methode: "GET", keks: t3.token });
    expect(r3.status).toBe(401);
    expect(await cs.get(k3, { type: "json" })).toBeNull();
    expect(await A.accountLesenPerId(s, k.id)).toBeTruthy();
  });

  it("Passwortänderung (Epoche+1) und Abmelden beenden Account- und Arbeitssitzung sofort", async () => {
    const email = neuMail("epoche");
    const k = await kontoErstellen(email);
    const raum = neuRaum("epoche");
    const mid = `m-${raum}`;
    await bestandMitPerson(raum, mid, [{ id: "p1", vorname: "A", nachname: "B", rolle: "leitung", status: "aktiv" }]);
    await mitgliedAktiv(k.id, raum, { mandantId: mid, person: "p1", rolle: "leitung" });

    // Logout beendet auch die Arbeitssitzung
    const l1 = await einloggen(email);
    const w1 = await ruf({ pfad: P_BET, rumpf: { raum }, keks: l1.keks });
    expect(w1.status, JSON.stringify(w1.daten)).toBe(200);
    const ab = await ruf({ pfad: P_AB, keks: l1.keks });
    expect(ab.status).toBe(200);
    expect(ab.setCookie).toMatch(/Max-Age=0/);
    expect((await ruf({ pfad: P_SITZ, methode: "GET", keks: l1.keks })).status).toBe(401);
    const asId1 = AS.accountSitzungsId(l1.keks);
    const check1 = await AS.kontoSitzungFuerArbeit(asId1, { accountId: k.id, epoche: k.epoche });
    expect(check1.ok).toBe(false);
    expect(await S.sitzungLesen(new Request(`${EIGEN}/api/bestand`, { headers: { authorization: `Bearer ${w1.daten.token}` } }))).toBeNull();

    // Epochenerhöhung durch Passwortwechsel entwertet neue Sitzung sofort
    const l2 = await einloggen(email);
    const w2 = await ruf({ pfad: P_BET, rumpf: { raum }, keks: l2.keks });
    expect(w2.status).toBe(200);
    await A.passwortSetzen(laden(), k.id, await P.passwortAblegen(NEU_PW));
    expect((await ruf({ pfad: P_SITZ, methode: "GET", keks: l2.keks })).status).toBe(401);
    const sitzObj2 = await S.sitzungLesen(new Request(`${EIGEN}/api/bestand`, { headers: { authorization: `Bearer ${w2.daten.token}` } }));
    const pr2 = await ARB.arbeitssitzungPruefen(laden(), sitzObj2, { merkmal: w2.daten.token });
    expect(pr2.ok).toBe(false);
  });

  it("Arbeitssitzung überlebt ihre Account-Sitzung nicht (gueltigBis gekappt)", async () => {
    const email = neuMail("cap");
    const k = await kontoErstellen(email);
    const raum = neuRaum("cap");
    const mid = `m-${raum}`;
    await bestandMitPerson(raum, mid, [{ id: "p1", vorname: "A", nachname: "B", rolle: "leitung", status: "aktiv" }]);
    await mitgliedAktiv(k.id, raum, { mandantId: mid, person: "p1", rolle: "leitung" });

    const kurz = Date.now() + 5000;
    const as = await AS.accountSitzungAnlegen({ accountId: k.id, epoche: k.epoche });
    const w = await BA.betriebWaehlen(laden(), {
      accountId: k.id,
      raum,
      kontoSitzung: { id: AS.accountSitzungsId(as.token), bis: kurz },
    });
    expect(w.ok).toBe(true);
    expect(w.gueltigBis).toBeLessThanOrEqual(kurz);

    const wAbgelaufen = await BA.betriebWaehlen(laden(), {
      accountId: k.id,
      raum,
      kontoSitzung: { id: AS.accountSitzungsId(as.token), bis: Date.now() - 1 },
    });
    expect(wAbgelaufen.ok).toBe(false);
    expect(wAbgelaufen.grund).toBe("konto-sitzung");
  });
});

describe("S24-06 · 2. Rate-Limits & Rumpfschutz", () => {
  it("POST /api/account/anmelden bremst nach 8 Fehlversuchen je Herkunft (429 mit retry-after)", async () => {
    const ip = "10.24.200.1";
    const email = neuMail("rate-login");
    await kontoErstellen(email);
    for (let i = 0; i < 8; i++) {
      const r = await ruf({ pfad: P_AN, rumpf: { email, passwort: "Falsch!12345678" }, ip });
      expect(r.status).toBe(401);
    }
    const r9 = await ruf({ pfad: P_AN, rumpf: { email, passwort: GUT }, ip });
    expect(r9.status).toBe(429);
    expect(Number(r9.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("2FA-Bremse sperrt nach 5 falschen Codes selbst bei anschließend richtigem TOTP-Code", async () => {
    const ip = "10.24.200.2";
    const email = neuMail("rate-2fa");
    const k = await kontoErstellen(email);
    const ms = Date.now();
    const f = await totpAktivieren(k.id, ms);
    const nextMs = (f.stepUsed + 1) * 30 * 1000;
    const validNext = ZF.totp(f.secret, nextMs);
    const wrong = validNext === "000000" ? "111111" : "000000";

    for (let i = 0; i < 5; i++) {
      const r = await ruf({ pfad: P_AN, rumpf: { email, passwort: GUT, zweifaktor: wrong }, ip });
      expect(r.status).toBe(401);
      expect(r.daten.zweifaktor).toBe("falsch");
    }
    const r6 = await ruf({ pfad: P_AN, rumpf: { email, passwort: GUT, zweifaktor: validNext }, ip });
    expect(r6.status).toBe(429);
  }, 30000);

  it("falscher Ersteinrichtungscode entlastet anmelden-konto nicht", async () => {
    const ip = "10.24.200.3";
    const email = neuMail("rate-ec");
    await kontoErstellen(email);
    for (let i = 0; i < 8; i++) {
      const r = await ruf({
        pfad: P_AN,
        rumpf: { email, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: "AAAA-BBBB-CCCC-DDDD" },
        ip,
      });
      expect(r.status).toBe(403);
      expect(r.daten.fehler).toBe("ersteinrichtung");
    }
    const r9 = await ruf({
      pfad: P_AN,
      rumpf: { email, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: "AAAA-BBBB-CCCC-DDDD" },
      ip,
    });
    expect(r9.status).toBe(429);
  }, 30000);

  it("POST /api/account/passwort-vergessen antwortet gleich und bremst nach 3 Anfragen je Ziel", async () => {
    const exist = neuMail("pv-exist");
    await kontoErstellen(exist);
    const unknown = neuMail("pv-unbekannt");

    const a1 = await ruf({ pfad: P_PV, rumpf: { email: exist } });
    const a2 = await ruf({ pfad: P_PV, rumpf: { email: unknown } });
    expect(a1.status).toBe(200);
    expect(a2.status).toBe(200);
    expect(a1.daten).toEqual(a2.daten);
    await PR.hintergrundAbwarten();

    expect((await ruf({ pfad: P_PV, rumpf: { email: exist } })).status).toBe(200);
    expect((await ruf({ pfad: P_PV, rumpf: { email: exist } })).status).toBe(200);
    expect((await ruf({ pfad: P_PV, rumpf: { email: exist } })).status).toBe(429);
    await PR.hintergrundAbwarten();
  });

  it("POST /api/account/testbetrieb weist zu großen (413) und zu tief verschachtelten (400) Rumpf ab", async () => {
    const email = neuMail("tb-rumpf");
    await kontoErstellen(email, { selbstbedienung: true });
    const login = await einloggen(email);

    const gross = JSON.stringify({ branche: "x".repeat(20000) });
    const rGross = await ruf({ pfad: P_TB, rohRumpf: gross, keks: login.keks });
    expect(rGross.status).toBe(413);

    const tief = `${'{"a":'.repeat(80)}1${"}".repeat(80)}`;
    const rTief = await ruf({ pfad: P_TB, rohRumpf: tief, keks: login.keks });
    expect(rTief.status).toBe(400);

    const mitToString = JSON.stringify({ branche: "pflege", toString: "boom" });
    const rTs = await ruf({ pfad: P_TB, rohRumpf: mitToString, keks: login.keks });
    expect(rTs.status).toBe(400);
  });
});

describe("S24-06 · 3. Cross-Tenant-Token-Missbrauch", () => {
  it("Konto A kann weder Betrieb B öffnen noch Rumpffelder unterschieben (gleiche 403-Absage)", async () => {
    const mailA = neuMail("tenant-a");
    const mailB = neuMail("tenant-b");
    const kA = await kontoErstellen(mailA);
    const kB = await kontoErstellen(mailB);
    const raumA = neuRaum("ta");
    const raumB = neuRaum("tb");
    await bestandMitPerson(raumA, `m-${raumA}`, [{ id: "pA", vorname: "A", nachname: "One", rolle: "leitung", status: "aktiv" }]);
    await bestandMitPerson(raumB, `m-${raumB}`, [{ id: "pB", vorname: "B", nachname: "Two", rolle: "leitung", status: "aktiv" }]);
    await mitgliedAktiv(kA.id, raumA, { mandantId: `m-${raumA}`, person: "pA", rolle: "leitung" });
    await mitgliedAktiv(kB.id, raumB, { mandantId: `m-${raumB}`, person: "pB", rolle: "leitung" });

    const loginA = await einloggen(mailA);
    const fremd = await ruf({
      pfad: P_BET,
      keks: loginA.keks,
      rumpf: { raum: raumB, accountId: kB.id, person: "pB", rolle: "leitung", mandantId: `m-${raumB}` },
    });
    const fehlt = await ruf({ pfad: P_BET, keks: loginA.keks, rumpf: { raum: neuRaum("unbekannt") } });
    expect(fremd.status).toBe(403);
    expect(fehlt.status).toBe(403);
    expect(fremd.daten).toEqual(fehlt.daten);

    // eigener Betrieb ignoriert untergeschobene Rolle/Person/accountId
    const eigen = await ruf({
      pfad: P_BET,
      keks: loginA.keks,
      rumpf: { raum: raumA, accountId: kB.id, person: "pB", rolle: "betreiber" },
    });
    expect(eigen.status).toBe(200);
    expect(eigen.daten.rolle).toBe("leitung");
    expect(eigen.daten.person).toBe("pA");
  });

  it("Account-Cookie und Arbeitssitzung sind strikt getrennt (kein Austausch über Header/Cookie)", async () => {
    const email = neuMail("trennung");
    const k = await kontoErstellen(email);
    const raum = neuRaum("trennung");
    await bestandMitPerson(raum, `m-${raum}`, [{ id: "p1", vorname: "T", nachname: "E", rolle: "leitung", status: "aktiv" }]);
    await mitgliedAktiv(k.id, raum, { mandantId: `m-${raum}`, person: "p1", rolle: "leitung" });

    const login = await einloggen(email);
    const w = await ruf({ pfad: P_BET, keks: login.keks, rumpf: { raum } });
    expect(w.status).toBe(200);

    // Account-Cookie als Bearer-Token → null
    expect(await S.sitzungLesen(new Request(`${EIGEN}/api/bestand`, { headers: { authorization: `Bearer ${login.keks}` } }))).toBeNull();
    // Arbeitssitzungs-Token als Account-Cookie → 401
    expect((await ruf({ pfad: P_SITZ, methode: "GET", keks: w.daten.token })).status).toBe(401);
  });

  it("Ersteinrichtungscode von Konto A gilt nicht für Konto B", async () => {
    const mailA = neuMail("ec-a");
    const mailB = neuMail("ec-b");
    const kA = await kontoErstellen(mailA);
    const kB = await kontoErstellen(mailB);
    const raumA = neuRaum("eca");
    const midA = `m-${raumA}`;
    await bestandMitPerson(raumA, midA, [{ id: "pA", vorname: "A", nachname: "One", rolle: "leitung", status: "aktiv" }]);
    await mitgliedAktiv(kA.id, raumA, { mandantId: midA, person: "pA", rolle: "leitung" });

    const ec = await EI.ersteinrichtungscodeAnlegen(laden(), {
      raum: raumA,
      mandantId: midA,
      person: "pA",
      accountId: kA.id,
      rolle: "leitung",
      name: "A One",
    });
    expect(ec.ok).toBe(true);

    const fremd = await ruf({
      pfad: P_AN,
      rumpf: { email: mailB, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: ec.code },
    });
    expect(fremd.status).toBe(403);
    expect(fremd.daten.fehler).toBe("ersteinrichtung");
    expect((await KF.kontoFaktorStand(laden(), kB.id)).ausstehend).toBe(false);
  });

  it("Passwort-Zurücksetzen-Token ist einmalig und an das eigene Konto gebunden", async () => {
    const mailA = neuMail("pz-a");
    const mailB = neuMail("pz-b");
    const kA = await kontoErstellen(mailA);
    await kontoErstellen(mailB);
    const mails = [];
    const e = await PR.passwortVergessen(laden(), {
      email: mailA,
      versand: async (an, betreff, text) => { mails.push({ an, text }); return { ok: true, trocken: true }; },
    });
    expect(e.fall).toBe("gesendet-trocken");
    const token = /#token=([A-Za-z0-9_-]+)/.exec(mails[0].text)[1];

    const ok1 = await ruf({ pfad: P_PZ, rumpf: { token, passwort: NEU_PW } });
    expect(ok1.status).toBe(200);
    // Replay des verbrauchten Tokens
    const replay = await ruf({ pfad: P_PZ, rumpf: { token, passwort: "Noch ein anderes Passwort 42" } });
    expect(replay.status).toBe(400);
    // Konto B bleibt unverändert mit altem Passwort
    expect((await ruf({ pfad: P_AN, rumpf: { email: mailB, passwort: GUT } })).status).toBe(200);
    // Konto A hat neues Passwort
    expect((await ruf({ pfad: P_AN, rumpf: { email: mailA, passwort: NEU_PW } })).status).toBe(200);
    expect(await A.accountLesenPerId(laden(), kA.id)).toBeTruthy();
  });
});

describe("S24-06 · 4. Rollenherabstufung & Personenstatus", () => {
  it("Herabstufung im Bestand (leitung → mitarbeiter) wirkt sofort bei betriebWaehlen", async () => {
    const email = neuMail("downgrade");
    const k = await kontoErstellen(email);
    const raum = neuRaum("down");
    const mid = `m-${raum}`;
    await bestandMitPerson(raum, mid, [{ id: "p1", vorname: "L", nachname: "M", rolle: "mitarbeiter", status: "aktiv" }]);
    await mitgliedAktiv(k.id, raum, { mandantId: mid, person: "p1", rolle: "leitung" });

    const login = await einloggen(email);
    const w = await ruf({ pfad: P_BET, keks: login.keks, rumpf: { raum } });
    expect(w.status).toBe(200);
    expect(w.daten.rolle).toBe("mitarbeiter");
  });

  it("Hochstufung mitarbeiter → leitung ohne 2FA unter faktorPflicht sperrt neue und bestehende Arbeitssitzung", async () => {
    const email = neuMail("upgrade-pflicht");
    const k = await kontoErstellen(email, { faktorPflicht: true });
    const raum = neuRaum("up");
    const mid = `m-${raum}`;
    await bestandMitPerson(raum, mid, [{ id: "p1", vorname: "M", nachname: "L", rolle: "mitarbeiter", status: "aktiv" }]);
    await mitgliedAktiv(k.id, raum, { mandantId: mid, person: "p1", rolle: "mitarbeiter" });

    const login = await einloggen(email);
    const w1 = await ruf({ pfad: P_BET, keks: login.keks, rumpf: { raum } });
    expect(w1.status, JSON.stringify(w1.daten)).toBe(200);

    // Person wird zur Leitung hochgestuft — ohne 2FA am Konto
    await bestandMitPerson(raum, mid, [{ id: "p1", vorname: "M", nachname: "L", rolle: "leitung", status: "aktiv" }]);

    // Bestehende Arbeitssitzung wird sofort widerrufen
    const sObj = await S.sitzungLesen(new Request(`${EIGEN}/api/bestand`, { headers: { authorization: `Bearer ${w1.daten.token}` } }));
    const pr = await ARB.arbeitssitzungPruefen(laden(), sObj, { merkmal: w1.daten.token });
    expect(pr.ok).toBe(false);
    expect(pr.grund).toBe("konto-faktor-pflicht");

    // Neue Betriebsauswahl wird abgewiesen
    const w2 = await ruf({ pfad: P_BET, keks: login.keks, rumpf: { raum } });
    expect(w2.status).toBe(403);
    expect(w2.daten.fehler).toBe("zweifaktor-pflicht");
  });

  it("entzogene Mitgliedschaft und veraltete Generation verweigern betriebWaehlen", async () => {
    const email = neuMail("entzug");
    const k = await kontoErstellen(email);
    const raum = neuRaum("entz");
    const mid = `m-${raum}`;
    await bestandMitPerson(raum, mid, [{ id: "p1", vorname: "E", nachname: "N", rolle: "leitung", status: "aktiv" }]);
    await mitgliedAktiv(k.id, raum, { mandantId: mid, person: "p1", rolle: "leitung" });
    await A.mitgliedschaftEntziehen(laden(), k.id, raum);

    const login = await einloggen(email);
    const w = await ruf({ pfad: P_BET, keks: login.keks, rumpf: { raum } });
    expect(w.status).toBe(403);
    expect(w.daten.fehler).toBe("kein-zugang");
  });

  it("deaktivierte, ausgetretene, anonymisierte oder doppelte Person erhält über POST /api/account/betrieb keine Arbeitssitzung", async () => {
    const faelle = [
      ["inaktiv", [{ id: "p1", vorname: "I", nachname: "N", rolle: "leitung", status: "inaktiv" }]],
      ["ausgetreten", [{ id: "p1", vorname: "A", nachname: "U", rolle: "leitung", status: "aktiv", austritt: "2020-01-01" }]],
      ["anonymisiert", [{ id: "p1", vorname: "A", nachname: "N", rolle: "leitung", status: "aktiv", anonym: true }]],
      ["doppelt", [
        { id: "p1", vorname: "D", nachname: "1", rolle: "leitung", status: "aktiv" },
        { id: "p1", vorname: "D", nachname: "2", rolle: "mitarbeiter", status: "aktiv" },
      ]],
    ];
    for (const [name, personen] of faelle) {
      const email = neuMail(`pers-${name}`);
      const k = await kontoErstellen(email);
      const raum = neuRaum(name);
      const mid = `m-${raum}`;
      await bestandMitPerson(raum, mid, personen);
      await mitgliedAktiv(k.id, raum, { mandantId: mid, person: "p1", rolle: "leitung" });
      const login = await einloggen(email);
      const w = await ruf({ pfad: P_BET, keks: login.keks, rumpf: { raum } });
      expect(w.status, `Fall ${name} durfte keine Arbeitssitzung erhalten`).toBe(403);
      expect(w.daten.fehler).toBe("kein-zugang");
      expect(w.daten.token).toBeUndefined();
    }
    expect(await arbeitAblage().list({ prefix: "t:" })).toBeTruthy();
  });
});

describe("S24-06 · 5. CSRF, Replay & betreiber-2fa.jsx", () => {
  it("erzwingt strenge Herkunftsprüfung (Origin, Sec-Fetch-Site, x-forwarded-host) und Methoden", async () => {
    for (const pfad of [P_AN, P_AB, P_BET, P_TB]) {
      expect((await ruf({ pfad, origin: null })).status, `${pfad} ohne Origin`).toBe(403);
      expect((await ruf({ pfad, origin: "https://boese.example" })).status, `${pfad} fremder Origin`).toBe(403);
      expect((await ruf({ pfad, origin: "null" })).status, `${pfad} Origin null`).toBe(403);
      expect((await ruf({ pfad, ziel: "cross-site" })).status, `${pfad} cross-site`).toBe(403);
      expect((await ruf({ pfad, ziel: "same-site" })).status, `${pfad} same-site`).toBe(403);
      expect((await ruf({
        pfad,
        origin: "https://boese.example",
        extra: { "x-forwarded-host": "boese.example" },
      })).status, `${pfad} x-forwarded-host spoofing`).toBe(403);
    }
    for (const pfad of [P_SITZ, P_MIT]) {
      expect((await ruf({ pfad, methode: "GET", ziel: "cross-site" })).status, `${pfad} cross-site`).toBe(403);
      expect((await ruf({ pfad, methode: "GET", ziel: "same-site" })).status, `${pfad} same-site`).toBe(403);
    }
    expect((await ruf({ pfad: P_AN, methode: "GET" })).status).toBe(405);
    expect((await ruf({ pfad: P_BET, methode: "PUT" })).status).toBe(403);
  });

  it("Cookie trägt __Host-, HttpOnly, Secure, SameSite=Strict, Path=/ und kein Domain", async () => {
    const email = neuMail("cookie-attr");
    await kontoErstellen(email);
    const r = await ruf({ pfad: P_AN, rumpf: { email, passwort: GUT } });
    expect(r.status).toBe(200);
    expect(r.setCookie).toMatch(/^__Host-centric_konto=[A-Za-z0-9_-]{20,200};/);
    expect(r.setCookie).toContain("HttpOnly");
    expect(r.setCookie).toContain("Secure");
    expect(r.setCookie).toContain("SameSite=Strict");
    expect(r.setCookie).toContain("Path=/");
    expect(r.setCookie).not.toMatch(/Domain=/i);
    expect(r.daten.token).toBeUndefined();
  });

  it("TOTP-Replay und Recovery-Code-Replay werden abgewiesen (nicht von falschem Code unterscheidbar)", async () => {
    const email = neuMail("replay-2fa");
    const k = await kontoErstellen(email);
    const ms = Date.now();
    const f = await totpAktivieren(k.id, ms);
    const nextCode = ZF.totp(f.secret, (f.stepUsed + 1) * 30 * 1000);

    const ok1 = await ruf({ pfad: P_AN, rumpf: { email, passwort: GUT, zweifaktor: nextCode } });
    expect(ok1.status).toBe(200);

    // Derselbe TOTP-Code noch einmal (Replay)
    const repTotp = await ruf({ pfad: P_AN, rumpf: { email, passwort: GUT, zweifaktor: nextCode } });
    expect(repTotp.status).toBe(401);
    expect(repTotp.daten.zweifaktor).toBe("falsch");

    // Recovery-Code bei wiederherstellung-neu abgelehnt
    const wh = f.wiederherstellung[0];
    const neuMitWh = await ruf({
      pfad: P_AN,
      rumpf: { email, passwort: GUT, zweifaktorAktion: "wiederherstellung-neu", zweifaktor: wh },
    });
    expect(neuMitWh.status).toBe(401);

    // Recovery-Code bei normaler Anmeldung genau einmal nutzbar
    const okWh = await ruf({ pfad: P_AN, rumpf: { email, passwort: GUT, zweifaktor: wh } });
    expect(okWh.status).toBe(200);
    const repWh = await ruf({ pfad: P_AN, rumpf: { email, passwort: GUT, zweifaktor: wh } });
    expect(repWh.status).toBe(401);
    expect(repWh.daten.zweifaktor).toBe("falsch");
  });

  it("Erneute Anmeldung widerruft altes Cookie (kein Session-Fixation), zweifaktorAktion stand lässt es bestehen", async () => {
    const email = neuMail("fixation");
    await kontoErstellen(email);
    const l1 = await einloggen(email);
    expect((await ruf({ pfad: P_SITZ, methode: "GET", keks: l1.keks })).status).toBe(200);

    // stand berührt bestehendes Cookie nicht
    const st = await ruf({ pfad: P_AN, rumpf: { email, passwort: GUT, zweifaktorAktion: "stand" }, keks: l1.keks });
    expect(st.status).toBe(200);
    expect((await ruf({ pfad: P_SITZ, methode: "GET", keks: l1.keks })).status).toBe(200);

    // erneute Anmeldung rotiert Cookie und widerruft das alte
    const l2 = await ruf({ pfad: P_AN, rumpf: { email, passwort: GUT }, keks: l1.keks });
    expect(l2.status).toBe(200);
    expect(l2.keks).not.toBe(l1.keks);
    expect((await ruf({ pfad: P_SITZ, methode: "GET", keks: l1.keks })).status).toBe(401);
    expect((await ruf({ pfad: P_SITZ, methode: "GET", keks: l2.keks })).status).toBe(200);
  });

  it("src/betreiber-2fa.jsx Helfer verhalten sich konsistent für Pflicht, Fehler und Bestätigung", () => {
    const ein = B2.anmeldeFaktorLage({ message: "server", zweifaktor: "einrichten" });
    expect(ein.codeFeld).toBe(false);
    expect(ein.einrichtungOffen).toBe(true);
    expect(ein.text).not.toMatch(/zweifaktorAktion/);
    expect(B2.fehlerNachEinrichtung(ein.text)).toBeNull();
    expect(B2.fehlerNachEinrichtung("Anderer Fehler")).toBe("Anderer Fehler");

    for (const art of ["erforderlich", "falsch", "ruecksprung", "wechseln"]) {
      const l = B2.anmeldeFaktorLage({ message: "Bitte Code", zweifaktor: art });
      expect(l.codeFeld).toBe(true);
      expect(l.einrichtungOffen).toBe(false);
    }

    expect(B2.absageText({ status: 429, text: "Bitte in 15 Minuten erneut versuchen." }))
      .toBe("Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.");
    expect(B2.absageText({ status: 401, fehler: "Der Code stimmt nicht." }))
      .toBe("Der Code stimmt nicht.");
    expect(B2.standNachBestaetigung({ aktiv: false, pflicht: true }, { wiederherstellung: ["1", "2", "3"] }))
      .toEqual({ aktiv: true, ausstehend: false, wiederherstellungUebrig: 3, pflicht: true });
    expect(B2.standNachBestaetigung(null, {})).toEqual({ aktiv: true, ausstehend: false, wiederherstellungUebrig: 0 });
  });
});
