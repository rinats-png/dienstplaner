/* ==========================================================================
   W6d: ÖFFENTLICHER KONTOWEG — Angriffsprüfungen vor CENTRIC_PUBLIC_REGISTRATION

   R1  Aufzählung über die Antwortzeit: POST /api/registrierung wartete auf den
       Mailanbieter, aber nur für neue und wartende Adressen. Ein aktives oder
       gesperrtes Konto bekam keine Mail und antwortete sofort. Die Antwort war
       gleich, die Dauer nicht: Wer Adressen durchprobiert, erfährt so, wer
       Kunde ist. Erwartet: Versand nach der Antwort, und jede Antwort des
       Starts dauert gleich lang (Mindestdauer).

   R2  Postfach eines Dritten fluten: Je Adresse bremste nur ein Stundenfenster
       (5 je Stunde, WEITERE.registrierung.ziel). Mit wechselnden Herkünften
       kamen so bis zu 120 Bestätigungsmails am Tag an eine fremde Adresse.
       Erwartet: höchstens BESTAETIGUNGEN_JE_TAG Mails je Konto in 24 Stunden,
       danach still nichts (dieselbe Antwort).

   R3  Speicherwachstum: Jede Registrierung legt ein Token ab; abgelaufene
       wurden nie entfernt (tokenAufraeumen hatte keinen Aufrufer). Erwartet:
       der tägliche Lauf entfernt abgelaufene Token.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw } from "./hilfen/einwilligung.mjs";

vi.mock("../server/lib/post.mjs", async (original) => {
  const m = await original();
  return { ...m, sendeMail: (...a) => globalThis.__w6dPost(...a) };
});

let wurzel, getStore, handler, A, R, ZR;
const PROFIL = { vorname: "Rina", nachname: "Schmitt", betriebsname: "Wachdienst Nordlicht" };
/** @type {{an: string, betreff: string}[]} */
let post = [];
let verzoegerung = 0;

/* Feste Uhr nur für Date (Token, Versandbuch, Bremsfenster). setTimeout und performance.now bleiben echt: R1 misst
   die echte Antwortdauer gegen die Mindestdauer und einen verzögerten Mailanbieter. */
const FEST = Date.UTC(2026, 11, 3, 9, 0, 0);
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FEST);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w6d-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w6d-0123456789abcdef";
  process.env.CENTRIC_BASIS = "https://app.centric-dienstplanung.de";
  delete process.env.RESEND_API_KEY;
  delete process.env.CENTRIC_PRUEFLINK;
  process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
  globalThis.__w6dPost = async (an, betreff) => {
    if (verzoegerung) await new Promise((r) => setTimeout(r, verzoegerung));
    post.push({ an, betreff });
    return { ok: true, trocken: true };
  };
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  handler = (await import("../server/funktionen/registrierung.mjs")).default;
  A = await import("../server/lib/accounts.mjs");
  R = await import("../server/lib/registrierung.mjs");
  ZR = await import("../server/lib/passwortzuruecksetzen.mjs");
});
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

const laden = () => getStore({ name: "centric", consistency: "strong" });
beforeEach(async () => {
  await ZR.hintergrundAbwarten();
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await s.list({})).blobs) await s.delete(b.key).catch(() => {});
  post = []; verzoegerung = 0;
});

let nr = 0;
async function registrieren(email) {
  nr += 1;
  const req = new Request("http://127.0.0.1:3000/api/registrierung", { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.77.${Math.floor(nr / 250)}.${nr % 250}` },
    body: JSON.stringify(mitEinw({ ...PROFIL, email })) });
  const t0 = performance.now();
  const a = await handler(req);
  const ms = performance.now() - t0;
  return { status: a.status, daten: await a.json(), ms };
}

describe("R1: keine Aufzählung über die Antwortzeit", () => {
  it("ein langsamer Mailanbieter verzögert die Antwort nicht; die Mail geht trotzdem hinaus", async () => {
    verzoegerung = 1500;
    const r = await registrieren("neu-r1@example.org");
    expect(r.status).toBe(200);
    expect(r.ms).toBeLessThan(1200);
    expect(post).toEqual([]);                          // noch unterwegs
    await ZR.hintergrundAbwarten();
    expect(post.map((p) => p.an)).toEqual(["neu-r1@example.org"]);
  }, 20000);

  it("aktive, gesperrte, wartende und neue Adresse: gleiche Antwort, jede mindestens die Mindestdauer", async () => {
    const aktiv = await A.accountAnlegen(laden(), { email: "aktiv-r1@example.org", status: "eingeladen" });
    await A.emailBestaetigen(laden(), aktiv.account.id);
    await A.passwortSetzen(laden(), aktiv.account.id, "s1$platzhalter");
    const gesperrt = await A.accountAnlegen(laden(), { email: "gesperrt-r1@example.org", status: "eingeladen" });
    await A.accountSperren(laden(), gesperrt.account.id);
    await registrieren("wartend-r1@example.org");
    const zeiten = {};
    for (const email of ["aktiv-r1@example.org", "gesperrt-r1@example.org", "wartend-r1@example.org", "neu2-r1@example.org"]) {
      const r = await registrieren(email);
      expect(r.status, email).toBe(200);
      expect(r.daten).toEqual({ ok: true, hinweis: R.HINWEIS_GENERISCH });
      zeiten[email] = r.ms;
    }
    for (const [email, ms] of Object.entries(zeiten)) expect(ms, email).toBeGreaterThanOrEqual(R.START_MINDESTDAUER_MS - 5);
  }, 20000);
});

describe("R2: Bestätigungsmails je Adresse und Tag gedeckelt", () => {
  it("auch über Stunden und Herkünfte hinweg höchstens BESTAETIGUNGEN_JE_TAG Mails in 24 h, danach wieder eine", async () => {
    const T = Date.UTC(2026, 11, 3, 8, 0, 0);
    const versand = async (an) => { post.push({ an, betreff: "x" }); return { ok: true, trocken: true }; };
    const ziel = "opfer-r2@example.org";
    for (let i = 0; i < 20; i++) {
      const e = await R.registrierungStarten(laden(), { ...PROFIL, email: ziel, versand, jetzt: () => T + i * 60 * 60 * 1000 });
      expect(e.ok).toBe(true);
      expect(e.hinweis).toBe(R.HINWEIS_GENERISCH);
    }
    expect(post.length).toBe(R.BESTAETIGUNGEN_JE_TAG);
    const spaeter = await R.registrierungStarten(laden(), { ...PROFIL, email: ziel, versand,
      jetzt: () => T + 25 * 60 * 60 * 1000 });
    expect(spaeter.ok).toBe(true);
    expect(post.length).toBe(R.BESTAETIGUNGEN_JE_TAG + 1);
    /* Gilt auch für „Link erneut senden“. */
    for (let i = 0; i < 10; i++)
      await R.verifizierungErneutSenden(laden(), { email: ziel, versand, jetzt: () => T + 26 * 60 * 60 * 1000 + i });
    expect(post.length).toBeLessThanOrEqual(2 * R.BESTAETIGUNGEN_JE_TAG);
  });
});

describe("R3: abgelaufene Token verschwinden im täglichen Lauf", () => {
  it("testbetriebeAufraeumen entfernt abgelaufene Token, gültige bleiben", async () => {
    const T = await import("../server/lib/token.mjs");
    const alt = await T.tokenAusstellen(laden(), { zweck: "verifizierung", nr: 1, inhalt: { accountId: "a_alt" },
      jetzt: () => FEST - 3 * 24 * 60 * 60 * 1000 });
    const neu = await T.tokenAusstellen(laden(), { zweck: "verifizierung", nr: 1, inhalt: { accountId: "a_neu" } });
    const vorher = (await laden().list({ prefix: "token:" })).blobs.length;
    const { testbetriebeAufraeumen } = await import("../server/lib/aufraeumen.mjs");
    const v = await testbetriebeAufraeumen(laden(), getStore({ name: "centric-sitzungen", consistency: "strong" }));
    expect(v.token).toBeGreaterThanOrEqual(1);
    expect((await laden().list({ prefix: "token:" })).blobs.length).toBe(vorher - v.token);
    expect((await T.tokenAnsehen(laden(), neu.token, { zweck: "verifizierung" })).eintrag).toBeTruthy();
    expect((await T.tokenAnsehen(laden(), alt.token, { zweck: "verifizierung" })).eintrag).toBeFalsy();
  });
});
