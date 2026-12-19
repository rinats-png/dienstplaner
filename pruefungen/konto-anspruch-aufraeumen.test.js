/* ==========================================================================
   W6e: Bedingungen 2 und 3 aus dem Review des öffentlichen Kontowegs (W6d)

   B2  Unbestätigte selbstregistrierte Konten (kein Passwort, keine Mitgliedschaft,
       auch keine frühere) verschwinden nach UNBESTAETIGT_LOESCHEN_TAGE (Vorgabe 7,
       CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE) seit der letzten Änderung im täglichen
       Lauf — samt Kennungszeiger, Versandbuch und Token. Protokoll nur die Anzahl.
       Eingeladene, bestätigte, frische, gerade erneut angeschriebene und Konten
       mit Mitgliedschaft bleiben.
   B3  Testbetrieb-Anspruch je normalisierter Adresse (Kleinschreibung, +tag weg;
       bei gmail.com/googlemail.com auch Punkte im lokalen Teil — Google stellt
       sie ohnehin zu): „max+1@…", „m.a.x@gmail.com" und „max@googlemail.com"
       bekommen keinen zweiten Testbetrieb. Dazu höchstens
       KONTO_TESTBETRIEBE_JE_TAG (Vorgabe 50, CENTRIC_KONTO_TESTBETRIEBE_JE_TAG)
       Konto-Testbetriebe je Tag (UTC), fail-closed.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, getStore, handler, KEKS, A, P, PR, R, AUF;
const GUT = "Nordwind und Sonne 1846";
const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const P_TB = "/api/account/testbetrieb";
const TAG = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 3, 9, 0, 0);
const PROFIL = { vorname: "Erika", nachname: "Muster", betriebsname: "Pflegeheim Sonnenhof" };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w6e-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w6e-0123456789abcdef";
  delete process.env.RESEND_API_KEY;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  const modul = await import("../server/funktionen/anmeldung.mjs");
  handler = modul.default; KEKS = modul.COOKIE;
  A = await import("../server/lib/accounts.mjs");
  P = await import("../server/lib/passwoerter.mjs");
  PR = await import("../server/lib/provisionierung.mjs");
  R = await import("../server/lib/registrierung.mjs");
  AUF = await import("../server/lib/aufraeumen.mjs");
});
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_PUBLIC_REGISTRATION;
  await rm(wurzel, { recursive: true, force: true });
});
beforeEach(async () => {
  process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
  delete process.env.CENTRIC_KONTO_TESTBETRIEBE_JE_TAG;
  delete process.env.CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE;
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await s.list({})).blobs) await s.delete(b.key).catch(() => {});
});
afterEach(() => { vi.setSystemTime(T0); });

const laden = () => getStore({ name: "centric", consistency: "strong" });
let zaehler = 0;
const herkunft = () => `10.9.${Math.floor(++zaehler / 250) + 1}.${(zaehler % 250) + 1}`;

async function anfrage(pfad, { rumpf = {}, keks = null } = {}) {
  const kopf = { "x-forwarded-for": herkunft(), host: WIRT, "content-type": "application/json", origin: EIGEN };
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const a = await handler(new Request(`${EIGEN}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf) }));
  let daten = null; try { daten = await a.clone().json(); } catch { /* */ }
  return { status: a.status, daten, text: JSON.stringify(daten), setKeks: a.headers.get("set-cookie") };
}

async function selbstregistriert(email) {
  const s = laden();
  const e = await A.accountAnlegen(s, { email, status: "eingeladen", selbstbedienung: true, profil: PROFIL });
  if (!e.ok) throw new Error(`Account: ${e.grund}`);
  await A.emailBestaetigen(s, e.account.id);
  await A.passwortSetzen(s, e.account.id, await P.passwortAblegen(GUT));
  await A.accountAendern(s, e.account.id, { status: "aktiv" });
  const an = await anfrage("/api/account/anmelden", { rumpf: { email, passwort: GUT } });
  expect(an.status, an.text).toBe(200);
  return { id: e.account.id, keks: (new RegExp(`${KEKS}=([^;]*)`).exec(an.setKeks) || [])[1] };
}
const testbetrieb = async (email) => anfrage(P_TB, { keks: (await selbstregistriert(email)).keks });

async function spur() {
  const texte = [];
  const gehe = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
    const q = path.join(d, e.name); if (e.isDirectory()) await gehe(q); else if (/centric-spur/.test(q)) texte.push(await readFile(q, "utf8")); } };
  await gehe(wurzel);
  return texte.join("\n");
}

describe("B3: Anspruchsadresse", () => {
  it("normalisiert +tag und Großschreibung; Punkte nur bei Gmail", () => {
    const n = PR.anspruchsAdresse;
    expect(n("Max+Probe@Example.org")).toBe("max@example.org");
    expect(n("max+a+b@example.org")).toBe("max@example.org");
    expect(n("m.a.x@example.org")).toBe("m.a.x@example.org");        // fremder Anbieter: Punkte bleiben
    expect(n("M.a.X+1@gmail.com")).toBe("max@gmail.com");
    expect(n("max@googlemail.com")).toBe("max@gmail.com");
    expect(n("+nur@example.org")).toBe("+nur@example.org");          // kein lokaler Teil vor dem +: unverändert
    expect(n("kaputt")).toBe(null);
  });
});

describe("B3: ein Testbetrieb je normalisierter Adresse (Angriff über Aliasse)", () => {
  it("max+1, m.a.x und googlemail nach max@gmail.com: kein zweiter Betrieb", async () => {
    const erst = await testbetrieb("max.mueller@gmail.com");
    expect(erst.status, erst.text).toBe(201);
    for (const alias of ["maxmueller+1@gmail.com", "m.a.x.mueller@gmail.com", "MaxMueller@googlemail.com"]) {
      const r = await testbetrieb(alias);
      expect(r.status, `${alias}: ${r.text}`).toBe(409);
      expect(r.daten).toMatchObject({ ok: false, fehler: "kein-anspruch" });
    }
    const fremd = await testbetrieb("andere.person@example.org");
    expect(fremd.status, fremd.text).toBe(201);
    const fremdAlias = await testbetrieb("Andere.Person+test@example.org");
    expect(fremdAlias.status, fremdAlias.text).toBe(409);
    /* Punkte bei fremden Anbietern sind eine andere Adresse. */
    expect((await testbetrieb("andereperson@example.org")).status).toBe(201);
  }, 60000);
});

describe("B3: Tagesobergrenze für Konto-Testbetriebe (fail-closed)", () => {
  it("über der Grenze 429 ohne Betrieb, Anspruch bleibt offen; am nächsten Tag wieder", async () => {
    vi.setSystemTime(T0 + 10 * TAG);
    process.env.CENTRIC_KONTO_TESTBETRIEBE_JE_TAG = "2";
    expect((await testbetrieb("tag-a@example.org")).status).toBe(201);
    expect((await testbetrieb("tag-b@example.org")).status).toBe(201);
    const k = await selbstregistriert("tag-c@example.org");
    const r = await anfrage(P_TB, { keks: k.keks });
    expect(r.status, r.text).toBe(429);
    expect(r.daten).toMatchObject({ ok: false, fehler: "tagesgrenze" });
    const konto = await A.accountLesenPerId(laden(), k.id);
    expect(konto.testbetriebVerbrauchtAm).toBe(null);
    expect(konto.testbetriebRaum).toBe(null);
    vi.setSystemTime(T0 + 11 * TAG);
    /* Die Kontositzung ist nach einem Tag abgelaufen: neu anmelden. */
    const an = await anfrage("/api/account/anmelden", { rumpf: { email: "tag-c@example.org", passwort: GUT } });
    const keks = (new RegExp(`${KEKS}=([^;]*)`).exec(an.setKeks) || [])[1];
    const r2 = await anfrage(P_TB, { keks });
    expect(r2.status, r2.text).toBe(201);
  }, 60000);

  it("ungültiger Wert gilt als Vorgabe; 0 heißt keiner", async () => {
    expect(PR.kontoTestbetriebeJeTag({})).toBe(PR.KONTO_TESTBETRIEBE_JE_TAG);
    expect(PR.kontoTestbetriebeJeTag({ CENTRIC_KONTO_TESTBETRIEBE_JE_TAG: "abc" })).toBe(PR.KONTO_TESTBETRIEBE_JE_TAG);
    expect(PR.kontoTestbetriebeJeTag({ CENTRIC_KONTO_TESTBETRIEBE_JE_TAG: "-3" })).toBe(PR.KONTO_TESTBETRIEBE_JE_TAG);
    expect(PR.kontoTestbetriebeJeTag({ CENTRIC_KONTO_TESTBETRIEBE_JE_TAG: "0" })).toBe(0);
    expect(PR.kontoTestbetriebeJeTag({ CENTRIC_KONTO_TESTBETRIEBE_JE_TAG: "12" })).toBe(12);
    expect(PR.KONTO_TESTBETRIEBE_JE_TAG).toBe(50);
  });

  it("Zähler nicht lesbar: kein Betrieb (fail-closed), Anspruch bleibt offen", async () => {
    vi.setSystemTime(T0 + 20 * TAG);
    const k = await selbstregistriert("zaehler-kaputt@example.org");
    const s = laden();
    const kaputt = new Proxy(s, { get(z, n) {
      if (n === "get") return async (key, o) => { if (String(key).startsWith("testbetriebe-tag:")) throw Object.assign(new Error("EIO"), { code: "EIO" }); return z.get(key, o); };
      const v = z[n]; return typeof v === "function" ? v.bind(z) : v;
    } });
    const e = await PR.testbetriebFuerAccountAnlegen(kaputt, getStore({ name: "centric-sitzungen", consistency: "strong" }),
      { accountId: k.id });
    expect(e).toMatchObject({ ok: false, grund: "tagesgrenze-nicht-pruefbar" });
    const konto = await A.accountLesenPerId(s, k.id);
    expect(konto.testbetriebVerbrauchtAm).toBe(null);
    expect(konto.testbetriebRaum).toBe(null);
  }, 60000);
});

describe("B2: unbestätigte Selbstregistrierungen verschwinden nach 7 Tagen", () => {
  const sitzungen = () => getStore({ name: "centric-sitzungen", consistency: "strong" });
  const versand = async () => ({ ok: true, trocken: true });
  const registriert = async (email) => {
    const e = await R.registrierungStarten(laden(), { ...PROFIL, email, versand });
    expect(e.ok).toBe(true);
    return (await A.accountLesenPerMail(laden(), email)).id;
  };

  it("löscht nur Eindeutiges, samt Zeiger, Versandbuch und Token; Protokoll nur die Anzahl", async () => {
    const B = T0 + 40 * TAG;
    vi.setSystemTime(B);
    const alt = await registriert("alt-b2@example.org");
    const bestaetigt = await registriert("bestaetigt-b2@example.org");
    await A.emailBestaetigen(laden(), bestaetigt);
    const mitglied = await registriert("mitglied-b2@example.org");
    await A.mitgliedschaftAnlegen(laden(), { accountId: mitglied, raum: "probe-b2", mandantId: "m1", rolle: "mitarbeiter" });
    const eingeladen = (await A.accountAnlegen(laden(), { email: "eingeladen-b2@example.org" })).account.id;
    const erneut = await registriert("erneut-b2@example.org");
    vi.setSystemTime(B + 6 * TAG);
    await registriert("erneut-b2@example.org");                   // erneuter Link: frisch angefasst
    const frisch = await registriert("frisch-b2@example.org");

    vi.setSystemTime(B + 7 * TAG + 60000);
    const v = await AUF.testbetriebeAufraeumen(laden(), sitzungen());
    expect(v.unbestaetigt).toBe(1);
    expect(await A.accountLesenPerId(laden(), alt)).toBe(null);
    expect(await A.accountLesenPerMail(laden(), "alt-b2@example.org")).toBe(null);
    expect(await laden().get(A.kontoIdSchluessel(alt), { type: "json" })).toBe(null);
    expect(await laden().get(`regversand:${alt}`, { type: "json" })).toBe(null);
    for (const b of (await laden().list({ prefix: "token:" })).blobs) {
      const t = await laden().get(b.key, { type: "json" });
      expect(t && t.accountId).not.toBe(alt);
    }
    for (const id of [bestaetigt, mitglied, eingeladen, erneut, frisch])
      expect(await A.accountLesenPerId(laden(), id), id).not.toBe(null);
    const p = await spur();
    expect(p).toMatch(/1 unbestätigte Selbstregistrierung/);
    expect(p).not.toContain("alt-b2@example.org");
    expect(p).not.toContain(alt);

    /* Die Adresse ist danach wieder frei. */
    expect((await R.registrierungStarten(laden(), { ...PROFIL, email: "alt-b2@example.org", versand })).ok).toBe(true);
    expect((await A.accountLesenPerMail(laden(), "alt-b2@example.org")).id).not.toBe(alt);
  }, 60000);

  it("Frist über CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE; ungültiger Wert gilt als Vorgabe 7", async () => {
    expect(A.unbestaetigtLoeschenTage({})).toBe(7);
    expect(A.unbestaetigtLoeschenTage({ CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE: "x" })).toBe(7);
    expect(A.unbestaetigtLoeschenTage({ CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE: "0" })).toBe(7);
    expect(A.unbestaetigtLoeschenTage({ CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE: "3" })).toBe(3);
    const B = T0 + 80 * TAG;
    vi.setSystemTime(B);
    const id = await registriert("frist-b2@example.org");
    vi.setSystemTime(B + 4 * TAG);
    process.env.CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE = "3";
    const v = await AUF.testbetriebeAufraeumen(laden(), getStore({ name: "centric-sitzungen", consistency: "strong" }));
    expect(v.unbestaetigt).toBeGreaterThanOrEqual(1);
    expect(await A.accountLesenPerId(laden(), id)).toBe(null);
  }, 60000);
});
