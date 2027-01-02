/* ==========================================================================
   P30-W08 — Readiness-Pruefung Konto-Auth & Selbststart (IDs 02.03/02.04/02.05/03.03)

   Prueft und verankert die Haertung von:
   - Geschlossenem Auslieferungszustand (FREIGEGEBENER_STAND === null, fail-closed 403/404/405)
   - Z3: E-Mail/Passwort-Anmeldung (/api/account/*)
   - Z4: Selbstregistrierung (/api/registrierung*)
   - Z5: Selbststart Testbetrieb (/starten, /starten/modus)
   - Konto-ohne-Betrieb (/api/account/testbetrieb, mitgliedschaften, betrieb)
   ========================================================================== */
import "./hilfen/ohne-produktschalter.mjs";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw, TESTSTAND } from "./hilfen/einwilligung.mjs";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const T0 = Date.parse("2026-12-25T12:00:00.000Z");
const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const PFEFFER = ["pfeffer", "p30", "w08", "test", "0123456789abcd"].join("-");
const GUT_PW = "Nordwind und Sonne 1846";
const PROFIL = { vorname: "Mara", nachname: "Beispiel", betriebsname: "Pflegehaus Testlicht" };

const ENV_KEYS = [
  "CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER",
  "CENTRIC_BASIS", "CENTRIC_SELBSTSTART", "CENTRIC_PUBLIC_REGISTRATION",
  "CENTRIC_DEMO_REGISTRIERUNG", "CENTRIC_PRUEFLINK", "REDIS_REST_URL", "REDIS_REST_TOKEN",
];
const envBackup = {};

let wurzel, zustand, getStore, laden, taktStore, sitzStore;
let E, ADR, PW, A, R, AA, PROV, DR, KT;
let anmeldungMod, anmeldungHandler, regMod, regHandler, startenMod, startenHandler, KEKS;

let ipZaehler = 0;
const nextIp = () => `10.188.${Math.floor(++ipZaehler / 250) % 250}.${(ipZaehler % 250) + 1}`;

async function http(handler, pfad, { methode = "POST", rumpf = {}, rohRumpf = null, origin = EIGEN, headers = {}, keks = null, ip = null } = {}) {
  const kopf = { host: WIRT, "x-forwarded-for": ip || nextIp(), ...headers };
  if (origin !== null) kopf.origin = origin;
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const hatRumpf = methode !== "GET" && methode !== "HEAD";
  if (hatRumpf && !("content-type" in kopf)) kopf["content-type"] = "application/json";
  const body = hatRumpf ? (rohRumpf !== null ? rohRumpf : JSON.stringify(rumpf)) : undefined;
  const antwort = await handler(new Request(`${EIGEN}${pfad}`, { method: methode, headers: kopf, ...(body !== undefined ? { body } : {}) }));
  let daten = null;
  try { daten = await antwort.clone().json(); } catch { daten = null; }
  return { status: antwort.status, daten, antwort, setKeks: antwort.headers.get("set-cookie") };
}

const keksAus = (setKeks) => (setKeks ? (new RegExp(`${KEKS}=([^;]*)`).exec(setKeks) || [])[1] || "" : "");

async function kontoMitPasswort(email, { status = "aktiv", verifiziert = true, passwort = GUT_PW, selbstbedienung = false } = {}) {
  const s = laden();
  const angelegt = await A.accountAnlegen(s, { email, status: "eingeladen", selbstbedienung, profil: PROFIL });
  if (!angelegt.ok) throw new Error(`accountAnlegen fehlgeschlagen: ${angelegt.grund}`);
  const id = angelegt.account.id;
  if (verifiziert) await A.emailBestaetigen(s, id);
  if (passwort) await A.passwortSetzen(s, id, await PW.passwortAblegen(passwort));
  if (status === "gesperrt") await A.accountSperren(s, id);
  else if (status === "aktiv" && !passwort) await A.accountAendern(s, id, { status: "aktiv" });
  return id;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  for (const k of ENV_KEYS) envBackup[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p30-w08-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-p30-w08-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_BASIS = EIGEN;
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  laden = () => getStore({ name: "centric", consistency: "strong" });
  taktStore = () => getStore({ name: "centric-takt", consistency: "strong" });
  sitzStore = () => getStore({ name: "centric-sitzungen", consistency: "strong" });

  E = await import("../server/lib/einwilligung.mjs");
  ADR = await import("../server/lib/adressen.mjs");
  PW = await import("../server/lib/passwoerter.mjs");
  A = await import("../server/lib/accounts.mjs");
  R = await import("../server/lib/registrierung.mjs");
  AA = await import("../server/lib/accountanmeldung.mjs");
  PROV = await import("../server/lib/provisionierung.mjs");
  DR = await import("../server/lib/demo-registrierung.mjs");
  KT = await import("../server/lib/kontakt.mjs");

  anmeldungMod = await import("../server/funktionen/anmeldung.mjs");
  anmeldungHandler = anmeldungMod.default;
  KEKS = anmeldungMod.COOKIE;
  regMod = await import("../server/funktionen/registrierung.mjs");
  regHandler = regMod.default;
  startenMod = await import("../server/funktionen/starten.mjs");
  startenHandler = startenMod.default;
});

afterAll(async () => {
  vi.useRealTimers();
  for (const [k, v] of Object.entries(envBackup)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

beforeEach(async () => {
  vi.setSystemTime(T0);
  delete process.env.CENTRIC_SELBSTSTART;
  delete process.env.CENTRIC_PUBLIC_REGISTRATION;
  delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
  delete process.env.CENTRIC_PRUEFLINK;
  E.standFuerPruefungen(null);
  const t = taktStore();
  for (const b of (await t.list({})).blobs) await t.delete(b.key).catch(() => {});
  const c = laden();
  for (const p of ["testbetriebe-tag:", "demo-registrierung-tag"]) {
    for (const b of (await c.list({ prefix: p })).blobs) await c.delete(b.key).catch(() => {});
  }
});

describe("Fail-closed bei FREIGEGEBENER_STAND = null", () => {
  it("haelt /starten, /api/registrierung* und /api/account/testbetrieb strikt geschlossen", async () => {
    expect(E.FREIGEGEBENER_STAND).toBeNull();
    process.env.CENTRIC_SELBSTSTART = "true";
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";

    const vorherKerne = (await laden().list({ prefix: "kern:" })).blobs.length;
    expect((await http(startenHandler, "/starten/modus", { methode: "GET" })).status).toBe(403);
    expect((await http(startenHandler, "/starten", { rumpf: mitEinw({ name: "Gesperrte Firma", branche: "pflege" }) })).status).toBe(403);
    expect((await http(startenHandler, "/starten", { methode: "GET" })).status).toBe(405);
    expect((await http(startenHandler, "/starten/modus", { methode: "POST" })).status).toBe(405);

    for (const [m, p] of [
      ["GET", "/api/registrierung/angebot"],
      ["POST", "/api/registrierung"],
      ["POST", "/api/registrierung/verifizieren"],
      ["POST", "/api/registrierung/passwort"],
    ]) {
      const r = await http(regHandler, p, { methode: m, rumpf: {} });
      expect(r.status, `${m} ${p}`).toBe(404);
    }

    expect((await http(anmeldungHandler, "/api/account/testbetrieb", { rumpf: {} })).status).toBe(404);
    expect((await http(anmeldungHandler, "/api/account/testbetrieb", { methode: "GET" })).status).toBe(405);
    expect((await http(anmeldungHandler, "/api/account/testbetrieb", { origin: "https://evil.example" })).status).toBe(403);

    /* Demo-Stand oeffnet den alten Selbststart /starten niemals. */
    process.env.CENTRIC_DEMO_REGISTRIERUNG = "true";
    expect((await http(startenHandler, "/starten/modus", { methode: "GET" })).status).toBe(403);
    expect((await http(startenHandler, "/starten", { rumpf: mitEinw({ name: "Demo darf nicht" }) })).status).toBe(403);
    expect((await laden().list({ prefix: "kern:" })).blobs.length).toBe(vorherKerne);
  });
});

describe("E-Mail-Normalisierung, Unicode/Steuerzeichen und Passwort-Policy", () => {
  it("normalisiert NFC/Case/Randleerzeichen und weist Nicht-Strings (z. B. Arrays) als leer ab", () => {
    const nfc = "müller@example.org";
    const nfd = "mu\u0308ller@example.org";
    expect(ADR.mailNormieren(nfd)).toBe(nfc);
    expect(ADR.mailNormieren("  MAX@EXAMPLE.ORG  ")).toBe("max@example.org");
    expect(ADR.mailNormieren(["max@example.org"])).toBe("");
    expect(ADR.mailNormieren({ toString: () => "max@example.org" })).toBe("");
    expect(ADR.mailBrauchbar(["max@example.org"])).toBe(false);
  });

  it("weist C0/C1/DEL, Zeilenumbruch, Zero-Width, Soft-Hyphen, Bidi und BOM in E-Mail-Adressen ab", () => {
    for (const schlecht of [
      "max@example.org\r\n",
      "max@example.org\n",
      "max@example.org\u0000",
      "max\u0085@example.org",
      "max\u009b@example.org",
      "max\u00ad@example.org",
      "max\u200b@example.org",
      "max\u200e@example.org",
      "max\u2028@example.org",
      "max\u2029@example.org",
      "max\u202e@example.org",
      "max\u2066@example.org",
      "max\ufeff@example.org",
    ]) {
      expect(ADR.mailBrauchbar(schlecht), JSON.stringify(schlecht)).toBe(false);
    }
    expect(ADR.mailBrauchbar("müller+schicht@sub.example.org")).toBe(true);
  });

  it("pruefeRegel weist Leerzeichen-only, Steuerzeichen und unsichtbare Unicode-Zeichen ab, behaelt Randleerzeichen mit Inhalt", () => {
    for (const schlecht of [
      "            ",
      "\t\t\t\t\t\t\t\t\t\t\t\t",
      "passwort\u0000lang12",
      "passwort\r\nlang12",
      "passwort\u0085lang12",
      "passwort\u200blang12",
      "passwort\u2028lang12",
      "passwort\u202elang12",
      "passwort\ufefflang12",
      "Sommer2026!!",
      "meinCENTRICzugang",
      "pflegehaus-test-123",
    ]) {
      expect(PW.pruefeRegel(schlecht, ["pflegehaus"]).ok, JSON.stringify(schlecht)).toBe(false);
    }
    expect(PW.pruefeRegel(" zehnzeiche ").ok).toBe(true);
    expect(PW.pruefeRegel("Café am Hafen 12").ok).toBe(true);
    expect(PW.pruefeRegel("Café am Hafen 12").ok).toBe(true);
  });

  it("profilPruefen weist C1, Zero-Width und Bidi-Steuerzeichen in Profilfeldern ab", () => {
    for (const wert of ["Anna\u0085Test", "Anna\u200bTest", "Anna\u202eTest", "Anna\u2066Test", "Anna\ufeffTest"]) {
      expect(A.profilPruefen({ ...PROFIL, vorname: wert }).ok, JSON.stringify(wert)).toBe(false);
      expect(A.profilPruefen({ ...PROFIL, betriebsname: wert }).ok, JSON.stringify(wert)).toBe(false);
    }
    expect(A.profilPruefen(PROFIL).ok).toBe(true);
  });
});

describe("Z3: E-Mail/Passwort-Anmeldung (/api/account/*)", () => {
  it("erzwingt CSRF/Origin-Pruefung, Methoden, Sicherheitskoepfe und sichere Cookie-Attribute", async () => {
    const email = "z3-ok@example.org";
    await kontoMitPasswort(email);

    expect((await http(anmeldungHandler, "/api/account/anmelden", { origin: null, rumpf: { email, passwort: GUT_PW } })).status).toBe(403);
    expect((await http(anmeldungHandler, "/api/account/anmelden", { origin: "null", rumpf: { email, passwort: GUT_PW } })).status).toBe(403);
    expect((await http(anmeldungHandler, "/api/account/anmelden", { origin: "https://fremd.example", rumpf: { email, passwort: GUT_PW } })).status).toBe(403);
    expect((await http(anmeldungHandler, "/api/account/anmelden", { headers: { "sec-fetch-site": "cross-site" }, rumpf: { email, passwort: GUT_PW } })).status).toBe(403);
    expect((await http(anmeldungHandler, "/api/account/sitzung", { methode: "GET", headers: { "sec-fetch-site": "same-site" } })).status).toBe(403);
    expect((await http(anmeldungHandler, "/api/account/anmelden", { methode: "GET" })).status).toBe(405);

    const ok = await http(anmeldungHandler, "/api/account/anmelden", { rumpf: { email: "  Z3-OK@EXAMPLE.ORG ", passwort: GUT_PW } });
    expect(ok.status).toBe(200);
    expect(ok.antwort.headers.get("cache-control")).toBe("no-store");
    expect(ok.antwort.headers.get("x-content-type-options")).toBe("nosniff");
    expect(ok.setKeks).toMatch(/^__Host-centric_konto=[A-Za-z0-9_-]{43};/);
    expect(ok.setKeks).toContain("HttpOnly");
    expect(ok.setKeks).toContain("Secure");
    expect(ok.setKeks).toContain("SameSite=Strict");
    expect(ok.setKeks).toContain("Path=/");
    expect(ok.setKeks).not.toContain("Domain=");
    expect(JSON.stringify(ok.daten)).not.toContain(keksAus(ok.setKeks));
  });

  it("liefert fuer alle Anmeldeabsagen identische Fehlercode und Hinweistexte (Enumeration-Schutz)", async () => {
    await kontoMitPasswort("z3-aktiv@example.org");
    await kontoMitPasswort("z3-unver@example.org", { verifiziert: false });
    await kontoMitPasswort("z3-gesp@example.org", { status: "gesperrt" });
    await kontoMitPasswort("z3-ohnepw@example.org", { passwort: null });

    const faelle = [
      { email: "z3-unbekannt@example.org", passwort: GUT_PW },
      { email: "z3-aktiv@example.org", passwort: "Falsches Passwort 99" },
      { email: "z3-unver@example.org", passwort: GUT_PW },
      { email: "z3-gesp@example.org", passwort: GUT_PW },
      { email: "z3-ohnepw@example.org", passwort: GUT_PW },
      { email: ["z3-aktiv@example.org"], passwort: GUT_PW },
    ];
    for (const f of faelle) {
      const r = await http(anmeldungHandler, "/api/account/anmelden", { rumpf: f });
      expect(r.status, JSON.stringify(f)).toBe(401);
      expect(r.daten, JSON.stringify(f)).toEqual({ ok: false, fehler: "zugangsdaten", hinweis: AA.HINWEIS_ANMELDUNG });
    }
  });

  it("bremst Brute-Force nach 8 Versuchen je Herkunft und zaehlt Gross-/Kleinschreibung als dasselbe Ziel", async () => {
    const ip = nextIp();
    const status = [];
    for (let i = 0; i < 9; i++) {
      const r = await http(anmeldungHandler, "/api/account/anmelden", {
        ip,
        rumpf: { email: i % 2 === 0 ? "z3-rate@example.org" : "Z3-RATE@EXAMPLE.ORG", passwort: "Falsch aber lang 12" },
      });
      status.push(r.status);
    }
    expect(status.slice(0, 8).every((s) => s === 401)).toBe(true);
    expect(status[8]).toBe(429);
  });

  it("passwort-vergessen antwortet immer identisch (Enumeration-Schutz)", async () => {
    await kontoMitPasswort("z3-reset@example.org");
    for (const email of ["z3-reset@example.org", "z3-gibt-es-nicht@example.org", "kaputt", ["z3-reset@example.org"]]) {
      const r = await http(anmeldungHandler, "/api/account/passwort-vergessen", { rumpf: { email } });
      expect(r.status).toBe(200);
      expect(r.daten.ok).toBe(true);
      expect(r.daten.hinweis).toMatch(/Wenn zu dieser Adresse ein Konto gehört/);
    }
  });
});

describe("Z4: Selbstregistrierung (/api/registrierung*)", () => {
  it("weist Origin: null und fremde Herkunft ab, begrenzt UTF-8-Bytes auf 16 KiB und legt keine Ziel-Blobs fuer ungueltige Adressen an", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    E.standFuerPruefungen(TESTSTAND);

    expect(regMod.config.rumpfMax).toBe(16 * 1024);
    expect((await http(regHandler, "/api/registrierung", { origin: "null", rumpf: mitEinw({ ...PROFIL, email: "x@example.org" }) })).status).toBe(403);
    expect((await http(regHandler, "/api/registrierung", { origin: "https://fremd.example", rumpf: mitEinw({ ...PROFIL, email: "x@example.org" }) })).status).toBe(403);

    /* 5000 4-Byte-Emojis = 10000 UTF-16 Code Units (< 16384), aber 20000 UTF-8 Bytes (> 16384). */
    const zuGrossUtf8 = JSON.stringify({ ...PROFIL, email: "utf8@example.org", fueller: "\u{1F600}".repeat(5000) });
    expect(zuGrossUtf8.length).toBeLessThan(16 * 1024);
    expect(Buffer.byteLength(zuGrossUtf8, "utf8")).toBeGreaterThan(16 * 1024);
    const rGross = await http(regHandler, "/api/registrierung", { rohRumpf: zuGrossUtf8 });
    expect(rGross.status).toBe(413);
    expect(rGross.daten.fehler).toBe("zu-gross");

    const vorherZiel = (await taktStore().list({ prefix: "v:registrierung:ziel:" })).blobs.length;
    const rUngueltig = await http(regHandler, "/api/registrierung", { rumpf: mitEinw({ ...PROFIL, email: "nicht-brauchbar" }) });
    expect(rUngueltig.status).toBe(400);
    expect((await taktStore().list({ prefix: "v:registrierung:ziel:" })).blobs.length).toBe(vorherZiel);
  });

  it("liefert identische 200-Antwort fuer neue, wartende, aktive und gesperrte Adressen und bremst nach 5 Versuchen", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    E.standFuerPruefungen(TESTSTAND);
    await kontoMitPasswort("z4-aktiv@example.org");
    await kontoMitPasswort("z4-gesp@example.org", { status: "gesperrt" });

    for (const email of ["z4-neu@example.org", "z4-neu@example.org", "z4-aktiv@example.org", "z4-gesp@example.org"]) {
      const r = await http(regHandler, "/api/registrierung", { rumpf: mitEinw({ ...PROFIL, email }) });
      expect(r.status, email).toBe(200);
      expect(r.antwort.headers.get("cache-control")).toBe("no-store");
      expect(r.antwort.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.daten, email).toEqual({ ok: true, hinweis: R.HINWEIS_GENERISCH });
    }

    const ip = nextIp();
    const status = [];
    for (let i = 0; i < 6; i++) {
      const r = await http(regHandler, "/api/registrierung", { ip, rumpf: mitEinw({ ...PROFIL, email: `z4-rl-${i}@example.org` }) });
      status.push(r.status);
    }
    expect(status.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(status[5]).toBe(429);
  });

  it("demoTagesplatz schliesst fail-closed bei beschaedigtem Tageszaehler", async () => {
    await laden().setJSON("demo-registrierung-tag", { tag: "2026-12-25", n: "kaputt" });
    expect(await DR.demoTagesplatz(laden(), { jetzt: T0 })).toEqual({ ok: false, grund: "nicht-pruefbar" });
    await laden().setJSON("demo-registrierung-tag", "kein-objekt");
    expect(await DR.demoTagesplatz(laden(), { jetzt: T0 })).toEqual({ ok: false, grund: "nicht-pruefbar" });
    await laden().delete("demo-registrierung-tag");
    expect(KT.markePruefen(KT.markeAusstellen(T0 - 10_000, DR.DEMO_MARKE_ZWECK), T0, DR.DEMO_MARKE_ZWECK)).toBe("gut");
  });
});

describe("Z5: Selbststart Testbetrieb (/starten)", () => {
  it("weist Origin: null, Uebergroesse (UTF-8 Bytes > 16 KiB) und Steuer-/Unsichtbarzeichen in Name und E-Mail ab und setzt nosniff", async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    E.standFuerPruefungen(TESTSTAND);

    expect(startenMod.config.rumpfMax).toBe(16 * 1024);
    expect((await http(startenHandler, "/starten", { origin: "null", rumpf: mitEinw({ name: "Test GmbH" }) })).status).toBe(403);
    expect((await http(startenHandler, "/starten", { origin: "https://fremd.example", rumpf: mitEinw({ name: "Test GmbH" }) })).status).toBe(403);

    const zuGross = JSON.stringify(mitEinw({ name: "Test GmbH", fueller: "\u{1F600}".repeat(5000) }));
    const rGross = await http(startenHandler, "/starten", { rohRumpf: zuGross });
    expect(rGross.status).toBe(413);
    expect(rGross.antwort.headers.get("x-content-type-options")).toBe("nosniff");
    expect(rGross.antwort.headers.get("cache-control")).toBe("no-store");

    for (const badName of ["Firma\r\nBcc:evil@example.org", "Firma\u0085Test", "Firma\u200bTest", "Firma\u202eTest", "Firma\u2028Test"]) {
      const r = await http(startenHandler, "/starten", { rumpf: mitEinw({ name: badName }) });
      expect(r.status, JSON.stringify(badName)).toBe(400);
    }
    for (const badEmail of ["a\u0085@b.de", "a\u200b@b.de", "a\u202e@b.de", "a\u2028@b.de", "a@b c"]) {
      const r = await http(startenHandler, "/starten", { rumpf: mitEinw({ name: "Gueltige Firma", email: badEmail }) });
      expect(r.status, JSON.stringify(badEmail)).toBe(400);
    }
  });
});

describe("Konto-ohne-Betrieb (/api/account/testbetrieb, mitgliedschaften, betrieb)", () => {
  it("unangemeldete Versuche treffen die Herkunftsbremse (429), verbrauchen aber nicht starten:gesamt", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    E.standFuerPruefungen(TESTSTAND);

    const ip = nextIp();
    const vorherGesamt = (await taktStore().list({ prefix: "v:starten:gesamt:" })).blobs.length;
    const status = [];
    for (let i = 0; i < 4; i++) status.push((await http(anmeldungHandler, "/api/account/testbetrieb", { ip })).status);
    expect(status).toEqual([401, 401, 401, 429]);
    expect((await taktStore().list({ prefix: "v:starten:gesamt:" })).blobs.length).toBe(vorherGesamt);
  });

  it("testbetriebFuerAccountAnlegen schliesst fail-closed bei beschaedigtem Tageszaehler", async () => {
    const id = await kontoMitPasswort("kob-corrupt@example.org", { selbstbedienung: true });
    await laden().setJSON(PROV.testbetriebeTagSchluessel("2026-12-25"), { n: "kaputt" });
    const erg = await PROV.testbetriebFuerAccountAnlegen(laden(), sitzStore(), { accountId: id, jetzt: () => T0 });
    expect(erg).toEqual({ ok: false, grund: "tagesgrenze-nicht-pruefbar" });
  });

  it("Konto ohne Betrieb bleibt angemeldet mit leerer Liste, darf keinen fremden Raum oeffnen und legt seinen Testbetrieb genau einmal an", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    E.standFuerPruefungen(TESTSTAND);
    const email = "kob-flow@example.org";
    const id = await kontoMitPasswort(email, { selbstbedienung: true });

    const an = await http(anmeldungHandler, "/api/account/anmelden", { rumpf: { email, passwort: GUT_PW } });
    expect(an.status).toBe(200);
    const keks = keksAus(an.setKeks);

    const leer = await http(anmeldungHandler, "/api/account/mitgliedschaften", { methode: "GET", keks });
    expect(leer.status).toBe(200);
    expect(leer.daten).toEqual({ ok: true, mitgliedschaften: [] });

    const fremd = await http(anmeldungHandler, "/api/account/betrieb", { rumpf: { raum: "fremd-raum-123" }, keks });
    expect(fremd.status).toBe(403);
    expect(fremd.daten.fehler).toBe("kein-zugang");

    const tb1 = await http(anmeldungHandler, "/api/account/testbetrieb", { keks });
    expect(tb1.status).toBe(201);
    expect(Object.keys(tb1.daten).sort()).toEqual(["laeuftAb", "name", "ok", "raum"]);
    expect(JSON.stringify(tb1.daten)).not.toContain(id);

    const tb2 = await http(anmeldungHandler, "/api/account/testbetrieb", { keks });
    expect(tb2.status).toBe(409);
    expect(tb2.daten.fehler).toBe("kein-anspruch");
  });
});
