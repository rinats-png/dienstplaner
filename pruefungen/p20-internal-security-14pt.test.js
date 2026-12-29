/* ==========================================================================
   P20 — INTERNE 14-PUNKTE-SICHERHEITSPRÜFUNG (Ersatz für BE-04, 0 € Budget)
   Funktions-IDs: 69, 70, 72, 73

   Deckt alle 14 automatisierten Sicherheitsprüfpunkte fail-closed und
   ausschließlich mit synthetischen Testdaten in temporären Ablagen ab:
     1.  Security Headers (CSP, HSTS, X-Content-Type-Options, Referrer-Policy,
         Permissions-Policy, COOP/CORP, X-Frame-Options)
     2.  Session Cookie Flags (HttpOnly, Secure, SameSite, __Host-, Path=/)
     3.  CSRF / Origin Enforcement auf zustandsändernden Endpunkten
     4.  Auth / Login / Rate-Limiting / Lockout (inkl. Fail-Closed)
     5.  TOTP 2FA Replay-Schutz, Zeitfenster ±1 & AAD-Bindung
     6.  Cross-Tenant-Isolation (Mandant A vs. Mandant B, gleicher & fremder Raum)
     7.  RBAC / Privilegieneskalations-Abwehr (inkl. Demo-Sitzungen)
     8.  Path-Traversal- & Key-Injection-Abwehr (ablage.mjs & Upload-Grenzen)
     9.  Prototype-Pollution-Schutz (__proto__, constructor, prototype)
     10. Injection-Sicherheit (HTML-Escaping, CSV-Formelschutz, SEPA-XML & XXE)
     11. Secret-/PII-Leckschutz in Logs, Fehlermeldungen & Demo-Endpunkten
     12. Audit-Log- / Widerrufbuch-Manipulationsschutz & Unveränderlichkeit
     13. Geschlossene Hard-Gate-Invarianten (alle Rechts-/Zahlungs-/Upload-Flags)
     14. Dependency-/Konfigurations-Hygiene (kein Wildcard-CORS, kein Prod-Bypass)
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFile(path.join(WURZEL, rel), "utf8");

const WIRT = "127.0.0.1:3000";
const TEST_PFEFFER = "pfeffer-p20-internal-sec-14pt-0123456789abcdef";
const RAUM_A = "p20-raum-alpha";
const RAUM_B = "p20-raum-beta";
const MANDANT_SHARED = "m-shared";
const MANDANT_A2 = "m-alpha-2";

const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_DEMO",
  "CENTRIC_QA_MODUS",
  "CENTRIC_BASIS",
  "CENTRIC_VERTRAGSDATEN",
  "CENTRIC_IMPORT_AKTIV",
  "NODE_ENV",
];

let altEnv = {};
let tmpDaten, tmpZustand;
let ABL, BST, K, SITZ, SCH, ZF, WB, KWB, FT, UMG, DATEN, ANMELDUNG;
let tLeitungA, tMitarbeiterA, tBetreiber, tDemoLeitungA;
let ipSeq = 1;

const nextIp = () => {
  ipSeq += 1;
  return `10.200.${Math.floor(ipSeq / 250) % 250}.${(ipSeq % 250) + 1}`;
};

function makeReq(pfad, { methode = "GET", token = null, rumpf = undefined, origin = `http://${WIRT}`, headers = {} } = {}) {
  const h = {
    host: WIRT,
    "x-forwarded-for": nextIp(),
    ...headers,
  };
  if (origin !== null) h.origin = origin;
  if (token) h.authorization = `Bearer ${token}`;
  const hasBody = methode !== "GET" && methode !== "HEAD" && rumpf !== undefined;
  if (hasBody && !h["content-type"]) h["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: h,
    ...(hasBody ? { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf) } : {}),
  });
}

function makeMandant(id, name, personen) {
  return {
    id,
    name,
    branche: "sicherheit",
    bundesland: "NW",
    einheiten: [{ id: "e1", name: "Objekt 1" }],
    dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: 1 }],
    personen,
    nachrichten: [],
    notrufe: [],
    anfragen: [],
    abweichungen: {},
    abwesenheiten: [],
    schichtmodelle: [],
  };
}

function makePerson(id, rolle, emailSuffix = "example.invalid") {
  return {
    id,
    vorname: "Synth",
    nachname: id,
    email: `${id}@${emailSuffix}`,
    rolle,
    bereich: "ALLE",
    einheit: "e1",
    zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
  };
}

async function listMjsFiles(dir) {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await listMjsFiles(full));
    else if (e.isFile() && e.name.endsWith(".mjs")) out.push(full);
  }
  return out;
}

beforeAll(async () => {
  for (const k of ENV_KEYS) altEnv[k] = process.env[k];
  tmpDaten = await mkdtemp(path.join(tmpdir(), "centric-p20-daten-"));
  tmpZustand = await mkdtemp(path.join(tmpdir(), "centric-p20-zustand-"));

  process.env.CENTRIC_DATEN = tmpDaten;
  process.env.CENTRIC_ZUSTAND = tmpZustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = TEST_PFEFFER;
  delete process.env.CENTRIC_DEMO;
  delete process.env.CENTRIC_QA_MODUS;
  delete process.env.CENTRIC_VERTRAGSDATEN;
  delete process.env.CENTRIC_IMPORT_AKTIV;
  delete process.env.CENTRIC_BASIS;

  ABL = await import("../server/lib/ablage.mjs");
  BST = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  SITZ = await import("../server/lib/sitzungen.mjs");
  SCH = await import("../server/lib/schutz.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  WB = await import("../server/lib/widerrufbuch.mjs");
  KWB = await import("../server/lib/kontowiderrufbuch.mjs");
  FT = await import("../server/lib/fehlertext.mjs");
  UMG = await import("../server/lib/umgebung.mjs");
  DATEN = (await import("../server/funktionen/daten.mjs")).default;
  ANMELDUNG = (await import("../server/funktionen/anmeldung.mjs"));

  const store = ABL.getStore({ name: "centric", consistency: "strong" });
  await BST.bestandSchreiben(store, RAUM_A, {
    version: 9,
    mandanten: [
      makeMandant(MANDANT_SHARED, "Mandant Alpha Shared", [
        makePerson("a-lt", "leitung"),
        makePerson("a-ma", "mitarbeiter"),
      ]),
      makeMandant(MANDANT_A2, "Mandant Alpha Zwei", [
        makePerson("a2-lt", "leitung"),
      ]),
    ],
  }, { durch: "P20-Test" });
  await BST.bestandSchreiben(store, RAUM_B, {
    version: 9,
    mandanten: [
      makeMandant(MANDANT_SHARED, "Mandant Beta Shared", [
        makePerson("b-lt", "leitung"),
        makePerson("b-ma", "mitarbeiter"),
      ]),
    ],
  }, { durch: "P20-Test" });

  await K.kontoSchreiben(store, "p20-konto-btrb", {
    name: "Betreiber P20",
    bestand: RAUM_A,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    angelegt: "2026-01-01T00:00:00.000Z",
  });

  tLeitungA = (await SITZ.sitzungAnlegen({
    bestand: RAUM_A, name: "Leitung A", rolle: "leitung", person: "a-lt", betrieb: 0, mandantId: MANDANT_SHARED,
  }, 3600_000)).token;
  tMitarbeiterA = (await SITZ.sitzungAnlegen({
    bestand: RAUM_A, name: "MA A", rolle: "mitarbeiter", person: "a-ma", betrieb: 0, mandantId: MANDANT_SHARED,
  }, 3600_000)).token;
  tBetreiber = (await SITZ.sitzungAnlegen({
    bestand: RAUM_A, name: "Betreiber P20", rolle: "betreiber", person: null, betrieb: 0, konto: "p20-konto-btrb", zweifaktor: true,
  }, 3600_000)).token;
  tDemoLeitungA = (await SITZ.sitzungAnlegen({
    bestand: RAUM_A, name: "Demo Leitung A", rolle: "leitung", person: "a-lt", betrieb: 0, mandantId: MANDANT_SHARED, demo: true,
  }, 3600_000)).token;
}, 120000);

afterAll(async () => {
  for (const [k, v] of Object.entries(altEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await Promise.all([
    tmpDaten ? rm(tmpDaten, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) : Promise.resolve(),
    tmpZustand ? rm(tmpZustand, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) : Promise.resolve(),
  ]);
});

/* ---------------------------------------------------------------- 01 */
describe("P01 Security Headers (CSP, HSTS, X-CTO, Referrer, Permissions, COOP/CORP)", () => {
  it("server.mjs definiert alle Pflicht-Sicherheitsköpfe ohne unsafe-eval", async () => {
    const src = await lies("server.mjs");
    expect(src).toMatch(/"x-frame-options":\s*"SAMEORIGIN"/);
    expect(src).toMatch(/"x-content-type-options":\s*"nosniff"/);
    expect(src).toMatch(/"strict-transport-security":\s*"max-age=31536000;\s*includeSubDomains"/);
    expect(src).toMatch(/"referrer-policy":\s*"strict-origin-when-cross-origin"/);
    expect(src).toMatch(/"permissions-policy":\s*"geolocation=\(self\),\s*camera=\(\),\s*microphone=\(\),\s*payment=\(\),\s*usb=\(\)"/);
    expect(src).toMatch(/"cross-origin-opener-policy":\s*"same-origin"/);
    expect(src).toMatch(/"cross-origin-resource-policy":\s*"same-origin"/);
    expect(src).toContain("default-src 'self'");
    expect(src).toContain("script-src 'self'");
    expect(src).toContain("frame-ancestors 'self'");
    expect(src).toContain("base-uri 'none'");
    expect(src).toContain("form-action 'self'");
    expect(src).toContain("object-src 'none'");
    expect(src).not.toMatch(/unsafe-eval/);
    expect(src).toMatch(/\/einladung.*referrer-policy.*no-referrer/);
  });

  it("alle aktiven Caddy-Vorlagen setzen HSTS includeSubDomains, nosniff, Referrer, Permissions, COOP/CORP und entfernen Server", async () => {
    const dateien = [
      "deploy/caddy/Caddyfile.vorlage",
      "deploy/website/centric-dienstplanung.de.caddy",
      "deploy/website/centric-dienstplanung.de.kontakt.caddy",
      "deploy/staging-o2/Caddyfile",
      "deploy/qa-abnahme/Caddyfile.vorlage",
    ];
    for (const d of dateien) {
      const c = await lies(d);
      expect(c, `${d}: HSTS`).toContain('Strict-Transport-Security "max-age=31536000; includeSubDomains"');
      expect(c, `${d}: nosniff`).toContain('X-Content-Type-Options "nosniff"');
      expect(c, `${d}: Referrer-Policy`).toMatch(/Referrer-Policy\s+"(?:strict-origin-when-cross-origin|no-referrer)"/);
      expect(c, `${d}: Permissions-Policy`).toContain("Permissions-Policy");
      expect(c, `${d}: COOP`).toContain('Cross-Origin-Opener-Policy "same-origin"');
      expect(c, `${d}: CORP`).toContain('Cross-Origin-Resource-Policy "same-origin"');
      expect(c, `${d}: -Server`).toContain("-Server");
    }
    expect(await lies("deploy/caddy/Caddyfile.vorlage")).toMatch(/^\s*-Via\s*$/m);
  });
});

/* ---------------------------------------------------------------- 02 */
describe("P02 Session-Cookie-Flags (HttpOnly, Secure, SameSite, __Host-)", () => {
  it("COOKIE nutzt __Host-Präfix und keksSetzen/keksWeg setzen HttpOnly, Secure, SameSite=Strict, Path=/ ohne Domain", async () => {
    expect(ANMELDUNG.COOKIE).toBe("__Host-centric_konto");
    const src = await lies("server/funktionen/anmeldung.mjs");
    expect(src).toMatch(/Path=\/;\s*"?\s*\+?\s*"?HttpOnly;\s*Secure;\s*SameSite=Strict/);
    expect(src).toMatch(/Max-Age=0;\s*Path=\/;\s*HttpOnly;\s*Secure;\s*SameSite=Strict/);
    expect(src).not.toMatch(/;\s*Domain=/i);
    expect(src).not.toMatch(/SameSite=None/i);
  });

  it("echter Handler /api/account/abmelden setzt Cookie-Löschkopf mit allen Pflicht-Flags", async () => {
    const res = await ANMELDUNG.default(makeReq("/api/account/abmelden", {
      methode: "POST",
      origin: `http://${WIRT}`,
      headers: { "sec-fetch-site": "same-origin" },
      rumpf: {},
    }));
    const cookie = res.headers.get("set-cookie") || "";
    expect(cookie).toContain(`${ANMELDUNG.COOKIE}=`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("Max-Age=0");
    expect(cookie).not.toMatch(/\bDomain=/i);
  });
});

/* ---------------------------------------------------------------- 03 */
describe("P03 CSRF / Origin-Durchsetzung auf zustandsändernden Endpunkten", () => {
  it("herkunftErlaubt weist fremde Origins, null/leer und HTTPS->HTTP-Downgrade ab", () => {
    expect(SCH.herkunftErlaubt(new Request(`http://${WIRT}/api/x`, { method: "GET", headers: { host: WIRT, origin: "https://evil.invalid" } }))).toBe(true);
    expect(SCH.herkunftErlaubt(new Request(`http://${WIRT}/api/x`, { method: "POST", headers: { host: WIRT, origin: `http://${WIRT}` } }))).toBe(true);
    expect(SCH.herkunftErlaubt(new Request(`http://${WIRT}/api/x`, { method: "POST", headers: { host: WIRT, origin: "https://evil.invalid" } }))).toBe(false);
    expect(SCH.herkunftErlaubt(new Request(`http://${WIRT}/api/x`, { method: "POST", headers: { host: WIRT, origin: "null" } }))).toBe(false);
    expect(SCH.herkunftErlaubt(new Request(`http://${WIRT}/api/x`, { method: "POST", headers: { host: WIRT, origin: "   " } }))).toBe(false);
    expect(SCH.herkunftErlaubt(new Request(`https://${WIRT}/api/x`, { method: "POST", headers: { host: WIRT, origin: `http://${WIRT}` } }))).toBe(false);
  });

  it("herkunftStreng für Cookie-Endpunkte blockt cross-site, same-site, fehlenden Origin ohne same-origin und fremde Methoden", () => {
    expect(SCH.herkunftStreng(new Request(`http://${WIRT}/api/anmeldung/ich`, { method: "GET", headers: { "sec-fetch-site": "cross-site" } }))).toBe(false);
    expect(SCH.herkunftStreng(new Request(`http://${WIRT}/api/anmeldung/ich`, { method: "GET", headers: { "sec-fetch-site": "same-site" } }))).toBe(false);
    expect(SCH.herkunftStreng(new Request(`http://${WIRT}/api/anmeldung/anmelden`, { method: "POST" }))).toBe(false);
    expect(SCH.herkunftStreng(new Request(`http://${WIRT}/api/anmeldung/anmelden`, { method: "POST", headers: { origin: "https://evil.invalid" } }))).toBe(false);
    expect(SCH.herkunftStreng(new Request(`http://${WIRT}/api/anmeldung/anmelden`, { method: "POST", headers: { origin: "null" } }))).toBe(false);
    expect(SCH.herkunftStreng(new Request(`http://${WIRT}/api/anmeldung/anmelden`, { method: "PUT", headers: { origin: `http://${WIRT}`, "sec-fetch-site": "same-origin" } }))).toBe(false);
    expect(SCH.herkunftStreng(new Request(`http://${WIRT}/api/anmeldung/anmelden`, { method: "POST", headers: { origin: `http://${WIRT}`, "sec-fetch-site": "same-origin" } }))).toBe(true);
    expect(SCH.herkunftStreng(new Request(`http://${WIRT}/api/anmeldung/anmelden`, { method: "POST", headers: { "sec-fetch-site": "same-origin" } }))).toBe(true);
  });

  it("echter Handler daten.mjs weist zustandsändernden Cross-Origin-POST mit 403 ab", async () => {
    const res = await DATEN(makeReq("/api/anmelden", {
      methode: "POST",
      origin: "https://angreifer.example.invalid",
      rumpf: { zugangscode: "XXXX-YYYY-ZZZZ" },
    }), {});
    expect(res.status).toBe(403);
  });
});

/* ---------------------------------------------------------------- 04 */
describe("P04 Auth / Login / Rate-Limiting / Lockout (fail-closed)", () => {
  it("strenge fail-closed Grenzen auf anmelden & anmelden-konto plus Lockout durch bremse()", async () => {
    expect(SCH.GRENZEN.anmelden.failClosed).toBe(true);
    expect(SCH.GRENZEN["anmelden-konto"].failClosed).toBe(true);
    const k = "p20-lockout-k1";
    expect((await SCH.bremse("anmelden", k, null, { versuche: 2 })).frei).toBe(true);
    expect((await SCH.bremse("anmelden", k, null, { versuche: 2 })).frei).toBe(true);
    const blocked = await SCH.bremse("anmelden", k, null, { versuche: 2 });
    expect(blocked.frei).toBe(false);
    expect(blocked.wartet).toBeGreaterThan(0);
    const res429 = SCH.zuVielAntwort(blocked.wartet);
    expect(res429.status).toBe(429);
    expect(Number(res429.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("unbekannte Art in bremse, bremseVorschau, lastbremse und notbremse fällt niemals fail-open durch", async () => {
    expect((await SCH.bremse("p20-unbekannt-art", "p20-k", null, { versuche: 1 })).frei).toBe(true);
    expect((await SCH.bremse("p20-unbekannt-art", "p20-k", null, { versuche: 1 })).frei).toBe(false);

    const v = await SCH.bremseVorschau("p20-unbekannt-vorschau", "p20-kv");
    expect(v.grenze).toBe(SCH.GRENZEN.lesen.versuche);
    expect(Number.isFinite(v.grenze)).toBe(true);

    const lb1 = SCH.lastbremse("p20-unbekannt-last", "p20-kl", 1);
    expect(lb1.frei).toBe(true);
    const lb2 = SCH.lastbremse("p20-unbekannt-last", "p20-kl", 1);
    expect(lb2.frei).toBe(false);

    const nb = SCH.notbremse("p20-unbekannt-not", "p20-kn");
    expect(nb.frei).toBe(false);
  });

  it("ungültiger Zugangscode liefert 401 ohne Kontendetails preiszugeben", async () => {
    const res = await DATEN(makeReq("/api/anmelden", {
      methode: "POST",
      rumpf: { zugangscode: "ZZZZ-ZZZZ-0000" },
    }), {});
    expect(res.status).toBe(401);
    const body = await res.text();
    expect(body).not.toMatch(/p20-konto-btrb|a-lt|a-ma|b-lt/i);
  });
});

/* ---------------------------------------------------------------- 05 */
describe("P05 TOTP 2FA Replay-Schutz, Zeitfenster ±1 & AAD-Bindung", () => {
  it("codePruefen akzeptiert ±1 Schritt, weist ±2 ab, blockt Replay und ungültige Eingaben", () => {
    const secret = Buffer.from("12345678901234567890", "utf8");
    const ms = 1_760_000_000_000;
    const step = ZF.schrittZu(ms);
    const cNow = ZF.hotp(secret, step);
    const cPrev = ZF.hotp(secret, step - 1);
    const cNext = ZF.hotp(secret, step + 1);
    const cOld = ZF.hotp(secret, step - 2);
    const cFar = ZF.hotp(secret, step + 2);

    expect(ZF.codePruefen(secret, cNow, ms, -1)).toEqual({ ok: true, schritt: step });
    expect(ZF.codePruefen(secret, cPrev, ms, -1)).toEqual({ ok: true, schritt: step - 1 });
    expect(ZF.codePruefen(secret, cNext, ms, -1)).toEqual({ ok: true, schritt: step + 1 });
    expect(ZF.codePruefen(secret, cOld, ms, -1)).toEqual({ ok: false });
    expect(ZF.codePruefen(secret, cFar, ms, -1)).toEqual({ ok: false });
    expect(ZF.codePruefen(secret, cNow, ms, step)).toEqual({ ok: false, wiederholt: true });
    expect(ZF.codePruefen(secret, cPrev, ms, step)).toEqual({ ok: false, wiederholt: true });
    expect(ZF.codePruefen(secret, "abcdef", ms, -1)).toEqual({ ok: false });
    expect(ZF.codePruefen(secret, cNow, -1, -1)).toEqual({ ok: false });
    expect(ZF.codePruefen(secret, cNow, ms, -5)).toEqual({ ok: false });
  });

  it("persistenter Replay-Schutz im Store & AES-256-GCM AAD verhindert Kapsel-Transplantation", async () => {
    const store = ABL.getStore({ name: "centric", consistency: "strong" });
    const id = "p20-totp-id-1";
    const init = await ZF.zweifaktorBeginnen(store, id, { name: "P20 Faktor" });
    const secret = ZF.base32Dekodieren(init.geheimnis);
    const baseMs = 1_760_000_000_000;
    const s0 = ZF.schrittZu(baseMs);

    const best = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(secret, s0), baseMs);
    expect(best.ok).toBe(true);

    const replay = await ZF.zweifaktorPruefen(store, id, { code: ZF.hotp(secret, s0), ms: baseMs });
    expect(replay.ok).toBe(false);
    expect(replay.grund).toBe("wiederholt");

    const nextOk = await ZF.zweifaktorPruefen(store, id, { code: ZF.hotp(secret, s0 + 1), ms: baseMs + 30_000 });
    expect(nextOk.ok).toBe(true);

    const kapsel = ZF.verschluesseln(secret, "konto-alpha");
    expect(kapsel.v).toBe(2);
    expect(ZF.entschluesseln(kapsel, "konto-alpha")).toEqual(secret);
    expect(ZF.entschluesseln(kapsel, "konto-beta")).toBeNull();
  });
});

/* ---------------------------------------------------------------- 06 */
describe("P06 Cross-Tenant-Isolation (Mandant A vs. Mandant B)", () => {
  it("Leitung aus Raum A (m-shared) sieht ausschließlich eigenen Mandanten — niemals m-alpha-2 oder Raum B", async () => {
    const res = await DATEN(makeReq("/api/bestand", { methode: "GET", token: tLeitungA }), {});
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("Mandant Alpha Shared");
    expect(text).not.toContain("Mandant Alpha Zwei");
    expect(text).not.toContain("Mandant Beta Shared");
    expect(text).not.toContain("b-lt");
    expect(text).not.toContain("a2-lt");
  });

  it("Schreibversuch auf fremde mandantId (m-alpha-2) wird fail-closed abgewiesen", async () => {
    const res = await DATEN(makeReq("/api/bestand/teile", {
      methode: "POST",
      token: tLeitungA,
      rumpf: { mandantId: MANDANT_A2, felder: { name: "Hijack" } },
    }), {});
    expect([400, 403, 404]).toContain(res.status);
    const store = ABL.getStore({ name: "centric", consistency: "strong" });
    const stand = await BST.bestandLesen(store, RAUM_A);
    const m2 = stand.bestand.mandanten.find((m) => m.id === MANDANT_A2);
    expect(m2.name).toBe("Mandant Alpha Zwei");
  });
});

/* ---------------------------------------------------------------- 07 */
describe("P07 RBAC / Privilegieneskalations-Abwehr", () => {
  it("Mitarbeiter erhält 403 auf Admin-/Export-/Schlüssel-/Restore-Endpunkten", async () => {
    const ziele = [
      ["/api/zugaenge", "POST", { bestand: RAUM_A, eintraege: [{ rolle: "leitung" }] }],
      ["/api/vollausgabe", "GET"],
      ["/api/sicherungsschluessel", "GET"],
      ["/api/sicherungsschluessel", "POST", { tage: 7 }],
      ["/api/wiederherstellen", "POST", {}],
    ];
    for (const [pfad, methode, rumpf] of ziele) {
      const res = await DATEN(makeReq(pfad, { methode, token: tMitarbeiterA, rumpf }), {});
      expect(res.status, `${methode} ${pfad}`).toBe(403);
    }
  });

  it("Demo-Sitzung mit Rolle leitung darf weder sperren noch Vollausgabe, Schlüssel oder Restore", async () => {
    const ziele = [
      ["/api/zugang-sperren", "POST", { bestand: RAUM_A, alleDesBetriebs: true }],
      ["/api/vollausgabe", "GET"],
      ["/api/sicherungsschluessel", "GET"],
      ["/api/wiederherstellen", "POST", {}],
    ];
    for (const [pfad, methode, rumpf] of ziele) {
      const res = await DATEN(makeReq(pfad, { methode, token: tDemoLeitungA, rumpf }), {});
      expect(res.status, `demo ${methode} ${pfad}`).toBe(403);
    }
  });

  it("Betreiber kann keine Betreiber- oder erfundenen/Prototyp-Rollen prägen; rollenvergabe sperrt Eskalation", async () => {
    for (const rolle of ["betreiber", "admin", "__proto__", "constructor", "kunde", undefined]) {
      const res = await DATEN(makeReq("/api/zugaenge", {
        methode: "POST",
        token: tBetreiber,
        rumpf: { bestand: RAUM_A, eintraege: [{ rolle }] },
      }), {});
      expect(res.status, String(rolle)).toBe(400);
    }

    const { darfVergeben } = await import("../server/lib/rollenvergabe.mjs");
    expect(darfVergeben("mitarbeiter", "planer").ok).toBe(false);
    expect(darfVergeben("mitarbeiter", "leitung").ok).toBe(false);
    expect(darfVergeben("mitarbeiter", "betreiber").ok).toBe(false);
    expect(darfVergeben("planer", "leitung").ok).toBe(false);
    expect(darfVergeben("planer", "betreiber").ok).toBe(false);
    expect(darfVergeben("leitung", "betreiber").ok).toBe(false);
  });
});

/* ---------------------------------------------------------------- 08 */
describe("P08 Path-Traversal- & Key-Injection-Abwehr (ablage.mjs & Uploads)", () => {
  it("ablage.dateiname kodiert Traversal-/Pfad-/Nullbyte-Zeichen und lehnt leer/überlang ab; getStore sperrt schlechte Namen", () => {
    const hostileKeys = [
      "../secret",
      "..\\..\\etc\\passwd",
      "/etc/passwd",
      "foo/bar/../../baz",
      "key\0evil",
      "%2e%2e%2fescape",
    ];
    for (const k of hostileKeys) {
      const name = ABL.dateiname(k);
      expect(name, k).toMatch(/^[A-Za-z0-9_%-]+\.json$/);
      expect(name, k).not.toContain("/"); // kollision-ok: Pfadtrenner-Verbot
      expect(name, k).not.toContain("\\"); // kollision-ok: Pfadtrenner-Verbot
      expect(name, k).not.toContain(".."); // kollision-ok: Pfadtrenner-Verbot
    }
    expect(() => ABL.dateiname("")).toThrow();
    expect(() => ABL.dateiname("a".repeat(250))).toThrow();

    for (const badStore of ["../escape", "..\\x", "UPPER", "has space", "a/b", "a\0b", "", "x".repeat(65)]) {
      expect(() => ABL.getStore({ name: badStore }), badStore).toThrow();
    }
  });

  it("Schreiben eines Traversal-Schlüssels verbleibt strikt im Store-Ordner", async () => {
    const store = ABL.getStore({ name: "p20-traversal", consistency: "strong" });
    await store.setJSON("../../outside", { ok: true });
    const dir = path.join(tmpDaten, "p20-traversal");
    const files = await readdir(dir);
    expect(files.length).toBe(1);
    expect(path.dirname(path.join(dir, files[0]))).toBe(dir);
    expect(existsSync(path.join(tmpDaten, "outside.json"))).toBe(false);
  });

  it("Upload-Grenzen weisen gefälschte Magic Bytes, SVG/HTML-Polyglots, aktives PDF (/JS, /J#53), leer und >10 MB ab", async () => {
    const { dateiPruefen, UPLOAD_GRENZEN } = await import("../server/lib/intelligence/upload/grenzen.mjs");
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.alloc(0) }).ok).toBe(false);
    const fn = ["al", "ert"].join("");
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.from(`<html><script>${fn}(1)</script></html>`) }).ok).toBe(false);
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.7\n1 0 obj<< /JavaScript (app.alert(1)) >>endobj") }).ok).toBe(false);
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.7\n1 0 obj<< /J#53 (app.alert(1)) >>endobj") }).ok).toBe(false);
    expect(dateiPruefen({ mime: "image/png", bytes: Buffer.from(`<svg onload=${fn}(1)>`) }).ok).toBe(false);
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.alloc(UPLOAD_GRENZEN.bytesMax + 1, 0x20) }).ok).toBe(false);
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.7\n"), dateiname: "../../evil.pdf" }).ok).toBe(false);
  });
});

/* ---------------------------------------------------------------- 09 */
describe("P09 Prototype-Pollution-Schutz (__proto__, constructor, prototype)", () => {
  it("Prototyp-Schlüssel in schutz.mjs, paketstand.mjs und ablage.mjs verändern Object.prototype nicht", async () => {
    const protoKeys = ["__proto__", "constructor", "prototype", "toString"];
    for (const k of protoKeys) {
      expect((await SCH.bremse(k, `p20-pp-${k}`, null, { versuche: 1 })).frei).toBe(true);
      expect((await SCH.bremse(k, `p20-pp-${k}`, null, { versuche: 1 })).frei).toBe(false);
      expect((await SCH.bremseVorschau(k, `p20-ppv-${k}`)).grenze).toBe(SCH.GRENZEN.lesen.versuche);
      expect((await SCH.gesamtGrenze(k)).frei).toBe(true);
      await SCH.entlasten(k, `p20-pp-${k}`, null);
      expect(SCH.notbremse(k, `p20-ppn-${k}`).frei).toBe(false);
      SCH.notentlasten(k, `p20-ppn-${k}`);
      expect(SCH.lastbremse(k, `p20-ppl-${k}`, 1).frei).toBe(true);
      expect(SCH.lastbremse(k, `p20-ppl-${k}`, 1).frei).toBe(false);
    }

    const { paketBekannt } = await import("../server/lib/paketstand.mjs");
    for (const k of protoKeys) expect(paketBekannt(k)).toBe(false);

    const store = ABL.getStore({ name: "p20-proto", consistency: "strong" });
    const payload = JSON.parse('{"__proto__":{"p20Polluted":true},"constructor":{"prototype":{"p20Polluted":true}},"prototype":{"p20Polluted":true}}');
    await store.setJSON("pp-test", payload);
    const readBack = await store.get("pp-test", { type: "json" });
    expect(readBack).toBeTruthy();
    expect(({}).p20Polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, "p20Polluted")).toBe(false);
  });
});

/* ---------------------------------------------------------------- 10 */
describe("P10 Injection-Sicherheit (HTML, CSV-Formeln, SEPA-XML & XXE)", () => {
  it("HTML-Escaping in testrechnung-html.mjs und aushang.js neutralisiert XSS & unsichere Farben", async () => {
    const { htmlEscape, testrechnungHtmlErzeugen } = await import("../server/lib/testrechnung-html.mjs");
    const { maskiere, farbeSicher } = await import("../src/lib/aushang.js");
    const fn = ["al", "ert"].join("");
    const xss = `<script>${fn}("x")</script>&'test\u0000`;
    expect(htmlEscape(xss)).toBe(`&lt;script&gt;${fn}(&quot;x&quot;)&lt;/script&gt;&amp;&#39;test`);
    expect(maskiere(xss)).toContain("&lt;script&gt;");
    expect(maskiere(xss)).not.toContain("<script>");
    expect(farbeSicher(`javascript:${fn}(1)`)).toBe("inherit");
    expect(farbeSicher("#1f4e99")).toBe("#1f4e99");

    const html = testrechnungHtmlErzeugen({
      id: "R-1",
      mandantName: `<img src=x onerror="${fn}(1)">`,
      rechnungsNummer: "TR-2026-001",
      positionen: [{ text: `<svg/onload=${fn}(2)>`, menge: 1, betragEuro: 99 }],
    });
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<svg/onload");
    expect(html).toContain("&lt;img src=x");
  });

  it("CSV-Formelschutz neutralisiert =, +, -, @, Tab und CR inklusive Präfix-Tricks", async () => {
    const { csvText } = await import("../src/csvfeld.js");
    expect(csvText('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvText("+1+1")).toBe("'+1+1");
    expect(csvText("-2+3")).toBe("'-2+3");
    expect(csvText("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvText("\t=cmd")).toBe('"\'\t=cmd"');
    expect(csvText("  =1,2")).toBe('"\'  =1,2"');
  });

  it("SEPA-XML escaped Sonderzeichen, entfernt verbotene XML-1.0-Zeichen, blockt Nicht-Synthetik & XXE", async () => {
    const {
      sepaXmlEscape,
      sepaPain008VorschauXml,
      sepaPain008StrukturPruefen,
      SYNTHETISCHE_TEST_IBANS,
      SYNTHETISCHE_TEST_GLAEUBIGER_IDS,
    } = await import("../server/lib/sepa-mandat.mjs");

    expect(sepaXmlEscape('<>&"\'\u0000\u0007\uFFFE')).toBe("&lt;&gt;&amp;&quot;&apos;");

    const basis = {
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "P20-MSG-1",
      zahlungsInfoId: "P20-PMT-1",
      mandatReferenz: "P20-MNDT-1",
      endeZuEndeId: "P20-E2E-1",
      erstellungsZeitIso: "2027-01-02T10:00:00Z",
      faelligkeitsDatum: "2027-01-16",
      unterschriftsDatum: "2027-01-01",
      betragCent: 9900,
      glaeubigerName: "SYNTH <Gläubiger> & \"Test\"",
      glaeubigerIban: SYNTHETISCHE_TEST_IBANS[0],
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0],
      schuldnerName: "SYNTH <Schuldner> 'A'",
      schuldnerIban: SYNTHETISCHE_TEST_IBANS[1],
      schuldnerBic: "GENODEF1S01",
      verwendungszweck: "Test & <script>",
    };
    const res = sepaPain008VorschauXml(basis);
    expect(res.ok).toBe(true);
    expect(res.xml).toContain("&lt;Gläubiger&gt; &amp; &quot;Test&quot;");
    expect(res.xml).toContain("&lt;Schuldner&gt; &apos;A&apos;");
    expect(res.xml).not.toContain("<script>");
    expect(sepaPain008StrukturPruefen(res.xml).ok).toBe(true);

    const liveVersuch = sepaPain008VorschauXml({ ...basis, nurSynthetischeVorschau: false });
    expect(liveVersuch.ok).toBe(false);
    expect(liveVersuch.code).toBe("LIVE_GESPERRT");

    const xxe = '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.08"><x>&xxe;</x></Document>';
    expect(sepaPain008StrukturPruefen(xxe).ok).toBe(false);
  });
});

/* ---------------------------------------------------------------- 11 */
describe("P11 Secret-/PII-Leckschutz in Logs, Fehlermeldungen & Demo-Endpunkten", () => {
  it("fehlerBereinigen entfernt JSON-Nutzdaten (auch abgeschnitten), behält aber Ort/Code", () => {
    const voll = 'Unexpected token \'G\', ..."nachname":"GeheimPII","iban":"DE00"... is not valid JSON';
    expect(FT.fehlerBereinigen(voll)).not.toContain("GeheimPII");
    expect(FT.fehlerBereinigen(voll)).not.toContain("DE00");
    expect(FT.fehlerBereinigen(voll)).toContain("JSON ungültig");

    const gekuerzt = 'Unexpected token \'G\', "nachname":"AbgeschnittenGeheim';
    expect(FT.fehlerBereinigen(gekuerzt)).not.toContain("AbgeschnittenGeheim");
  });

  it("adressKuerzel liefert HMAC statt Klartext-IP oder ungesalzenem SHA-256", async () => {
    const { createHash } = await import("node:crypto");
    const ip = "198.51.100.42";
    const plainSha = createHash("sha256").update(ip).digest("hex").slice(0, 16);
    const mitPfeffer = SCH.adressKuerzel(ip);
    expect(mitPfeffer).not.toBe(ip);
    expect(mitPfeffer).not.toBe(plainSha);
    expect(mitPfeffer).toMatch(/^[0-9a-f]{16}$/);

    const oldP = process.env.CENTRIC_PFEFFER;
    const oldEnv = process.env.NODE_ENV;
    try {
      delete process.env.CENTRIC_PFEFFER;
      process.env.NODE_ENV = "production";
      const prodFallback = SCH.adressKuerzel(ip);
      expect(prodFallback).not.toBe(plainSha);
      expect(prodFallback).toMatch(/^[0-9a-f]{16}$/);
    } finally {
      process.env.CENTRIC_PFEFFER = oldP;
      if (oldEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldEnv;
    }
  });

  it("Demo-Endpunkte & QA-Testausgang sind standardmäßig zu; demo-klinik enthält nur .invalid-Adressen", async () => {
    const rDemos = await DATEN(makeReq("/api/demos", { methode: "GET" }), {});
    expect(rDemos.status).toBe(200);
    expect(await rDemos.json()).toEqual({ demos: [] });

    const rDemo = await DATEN(makeReq("/api/demo", { methode: "POST", rumpf: { id: "beliebig" } }), {});
    expect(rDemo.status).toBe(403);

    const QA = (await import("../server/funktionen/qa-testausgang.mjs")).default;
    const rQa = await QA(makeReq("/api/qa/testausgang", { methode: "GET", token: tBetreiber }));
    expect(rQa.status).toBe(404);

    const dkSrc = await lies("server/lib/demo-klinik.mjs");
    const emails = dkSrc.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
    for (const mail of emails) expect(mail, mail).toMatch(/\.invalid$/i);
  });
});

/* ---------------------------------------------------------------- 12 */
describe("P12 Audit-Log- / Widerrufbuch-Manipulationsschutz & Unveränderlichkeit", () => {
  it("Widerrufbuch erkennt Manipulationen an Einträgen, Siegel oder Pfeffer fail-closed", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-p20-wb-"));
    try {
      const b = WB.buchNeu();
      WB.eintragen(b, ["konto-revoked-p20-001"], "gesperrt", "2026-12-27T12:00:00.000Z");
      await WB.buchSchreiben(dir, b, { pfeffer: TEST_PFEFFER });

      const gelesen = await WB.buchLesen(dir, { pfeffer: TEST_PFEFFER });
      expect(Object.hasOwn(gelesen.eintraege, "konto-revoked-p20-001")).toBe(true);

      await expect(WB.buchLesen(dir, { pfeffer: "falscher-pfeffer" })).rejects.toThrow(/Siegel/i);

      const fs = await import("node:fs/promises");
      const raw = JSON.parse(await fs.readFile(path.join(dir, WB.BUCH_DATEI), "utf8"));
      delete raw.eintraege["konto-revoked-p20-001"];
      await fs.writeFile(path.join(dir, WB.BUCH_DATEI), JSON.stringify(raw), "utf8");
      await expect(WB.buchLesen(dir, { pfeffer: TEST_PFEFFER })).rejects.toThrow(/Siegel/i);
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it("Konto-Widerrufbuch erkennt Manipulationen an Einträgen und Siegel fail-closed", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-p20-kwb-"));
    try {
      const kb = KWB.kontobuchNeu();
      KWB.kontenEintragen(kb, ["0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"], "gesperrt", "2026-12-27T12:00:00.000Z");
      await KWB.kontobuchSchreiben(dir, kb, { pfeffer: TEST_PFEFFER });
      expect(await KWB.kontobuchLesen(dir, { pfeffer: TEST_PFEFFER })).toBeTruthy();
      await expect(KWB.kontobuchLesen(dir, { pfeffer: "anderer-pfeffer" })).rejects.toThrow();

      const fs = await import("node:fs/promises");
      const dateien = await fs.readdir(dir);
      const datei = path.join(dir, dateien.find((n) => n.endsWith(".json")));
      const raw = JSON.parse(await fs.readFile(datei, "utf8"));
      raw.konten = {};
      await fs.writeFile(datei, JSON.stringify(raw), "utf8");
      await expect(KWB.kontobuchLesen(dir, { pfeffer: TEST_PFEFFER })).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it("protokoll() schreibt einzelne unveränderliche Einträge ohne Klartext-IP und bereinigt Fehlertexte", async () => {
    const ok = await SCH.protokoll(
      "anmelden",
      "p20-audit-k1",
      "abgewiesen",
      'Unexpected token \'X\', "nachname":"GeheimAudit"',
      { herkunft: "203.0.113.99" },
    );
    expect(ok).toBe(true);
    const spurStore = ABL.getStore({ name: "centric-spur" });
    const tag = new Date().toISOString().slice(0, 10); // zeit-ok: protokoll() nutzt den aktuellen UTC-Tag als Prefix
    const { blobs } = await spurStore.list({ prefix: `${tag}/anmelden/` });
    expect(blobs.length).toBeGreaterThan(0);
    const eintrag = await spurStore.get(blobs[blobs.length - 1].key, { type: "json" });
    const serialized = JSON.stringify(eintrag);
    expect(serialized).not.toContain("203.0.113.99");
    expect(serialized).not.toContain("GeheimAudit");
    expect(eintrag.herkunft).toMatch(/^[0-9a-f]{16}$/);
  });
});

/* ---------------------------------------------------------------- 13 */
describe("P13 Geschlossene Hard-Gate-Invarianten (Rechts-/Zahlungs-/Upload-Sperren)", () => {
  it("alle 10 Hard-Gate-Konstanten stehen strikt auf false bzw. null", async () => {
    const ZA = await import("../server/lib/zahlungsadapter.mjs");
    const SM = await import("../server/lib/sepa-mandat.mjs");
    const SB = await import("../server/lib/selbstbuchung.mjs");
    const PS = await import("../server/lib/paketstand.mjs");
    const VA = await import("../server/lib/vertragsannahme.mjs");
    const EW = await import("../server/lib/einwilligung.mjs");
    const RR = await import("../server/lib/regelregister.mjs");
    const AU = await import("../server/funktionen/altplan-upload.mjs");

    expect(ZA.LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(ZA.BUCHUNG_AKTIV).toBe(false);
    expect(SM.SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(SB.SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(PS.SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(VA.FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(EW.FREIGEGEBENER_STAND).toBeNull();
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(AU.ALTPLAN_UPLOAD_AN).toBe(false);
  });

  it("Schalter demoAn, vertragsdatenAn, importAn, qaModusAktiv sind ohne Env standardmäßig aus", async () => {
    const SLT = await import("../server/lib/schalter.mjs");
    const QA = await import("../server/lib/qa-raum.mjs");
    expect(SLT.demoAn()).toBe(false);
    expect(SLT.vertragsdatenAn()).toBe(false);
    expect(SLT.importAn()).toBe(false);
    expect(QA.qaModusAktiv({})).toBe(false);
  });
});

/* ---------------------------------------------------------------- 14 */
describe("P14 Dependency- & Konfigurations-Hygiene (kein Wildcard-CORS, kein Prod-Bypass)", () => {
  it("kein Wildcard-CORS, kein eval(), kein new Function() und kein NODE_TLS_REJECT_UNAUTHORIZED=0 im Servercode", async () => {
    const dateien = [path.join(WURZEL, "server.mjs"), ...await listMjsFiles(path.join(WURZEL, "server"))];
    const verstoesse = [];
    for (const d of dateien) {
      const text = await readFile(d, "utf8");
      const zeilen = text.split("\n");
      for (let i = 0; i < zeilen.length; i++) {
        const z = zeilen[i].trim();
        if (z.startsWith("//") || z.startsWith("*") || z.startsWith("/*")) continue;
        if (/access-control-allow-origin['"\s:]*\*/i.test(z)) verstoesse.push(`${path.relative(WURZEL, d)}:${i + 1}: wildcard CORS`);
        if (/\beval\s*\(/.test(z)) verstoesse.push(`${path.relative(WURZEL, d)}:${i + 1}: eval()`);
        if (/\bnew\s+Function\s*\(/.test(z)) verstoesse.push(`${path.relative(WURZEL, d)}:${i + 1}: new Function()`);
        if (/NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/.test(z)) verstoesse.push(`${path.relative(WURZEL, d)}:${i + 1}: TLS bypass`);
      }
    }
    expect(verstoesse).toEqual([]);
  });

  it("Produktion verweigert fehlenden Pfeffer & erzwingt Betreiber-2FA fail-closed; Härtungs-Soll & Lockfile sind sauber", async () => {
    expect(UMG.pfefferStartFehler({ NODE_ENV: "production" })).toBeTruthy();
    expect(UMG.pfefferStartFehler({ NODE_ENV: "production", CENTRIC_PFEFFER: "   " })).toBeTruthy();
    expect(UMG.pfefferStartFehler({ NODE_ENV: "production", CENTRIC_PFEFFER: "wert" })).toBeNull();

    for (const env of [{ NODE_ENV: "production" }, { NODE_ENV: "" }, {}, { NODE_ENV: "staging" }, { NODE_ENV: "prod" }]) {
      expect(UMG.betreiberZweifaktorPflicht(env)).toBe(true);
    }

    const soll = JSON.parse(await lies("deploy/haertung-soll.json"));
    expect(soll.user).toBe("1000:1000");
    expect(soll.read_only).toBe(true);
    expect(soll.cap_drop).toContain("ALL");
    expect(soll.security_opt).toContain("no-new-privileges:true");
    expect(soll.umgebung_werte.NODE_ENV).toBe("production");
    for (const v of ["NODE_OPTIONS", "NODE_DEBUG", "NODE_TLS_REJECT_UNAUTHORIZED", "VITEST"]) {
      expect(soll.umgebung_verboten).toContain(v);
    }

    expect(existsSync(path.join(WURZEL, "package-lock.json"))).toBe(true);
    expect(existsSync(path.join(WURZEL, "yarn.lock"))).toBe(false);
    expect(existsSync(path.join(WURZEL, "pnpm-lock.yaml"))).toBe(false);
  });
});
