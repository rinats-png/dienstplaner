/* ==========================================================================
   PASSWORT ZURÜCKSETZEN — Angriffsprüfungen (test-first)

     POST /api/account/passwort-vergessen     { email }
     POST /api/account/passwort-zuruecksetzen { token, passwort }

   Geprüft wird der echte Handler (funktionen/anmeldung.mjs → lib/passwortzuruecksetzen.mjs):
     - Aufzählung: unbekannt, aktiv, gesperrt, eingeladen, im Widerrufbuch, unbrauchbar → byte-gleiche Antwort;
       Mail nur an das aktive Konto; die Antwort wartet nicht auf Ablage und Versand
     - Replay: ein Link genau einmal; Ablauf nach 30 min; neuer Link entwertet alten; Passwortwechsel entwertet
     - Rücksprung: zurückgespielter Link + Konto aus einer früheren Schlüsselepoche gilt nicht
     - Bremse je Adresse (über Herkünfte) und je Herkunft (über Adressen); Einlösen je Herkunft
     - Wirkung: neues Passwort gilt, altes nicht (auch nicht nach Rücksprung: Widerrufbuch), alle Sitzungen enden,
       zweiter Faktor am Konto bleibt Pflicht, Regel wie beim ersten Passwort (Tippfehler verbrennt den Link nicht)
     - keine Geheimnisse in Antwort und Protokoll
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

/* Der Versand: abgefangen, damit die Prüfung den Link aus der „Mail" lesen kann. */
vi.mock("../server/lib/post.mjs", async (original) => {
  const m = await original();
  return { ...m, sendeMail: (...a) => globalThis.__postfach(...a) };
});

let wurzel, getStore, handler, KEKS, A, P, KF, KB, ZF, ZR, SCH, BZ;
const LIMIT = 60000;
/* A3 (W116): fester Zeitpunkt für die Bremse-Fälle; 10:35 UTC liegt mitten im 600-s-Fenster (Anteil 0,5) und im 3600-s-Fenster (0,58). */
const BREMSE_UHR = Date.parse("2026-12-04T10:35:00.000Z");
const WIRT = "127.0.0.1:3000";
const ALT = "Nordwind und Sonne 1846";
const NEU = "Sieben Raben auf dem Dach";
const P_VERG = "/api/account/passwort-vergessen";
const P_ZUR = "/api/account/passwort-zuruecksetzen";

/** @type {{an: string, betreff: string, text: string}[]} */
let post = [];
let haltPost = null;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-pw-zur-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_BASIS = "https://app.beispiel.test";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  const modul = await import("../server/funktionen/anmeldung.mjs");
  handler = modul.default;
  KEKS = modul.COOKIE;
  A = await import("../server/lib/accounts.mjs");
  P = await import("../server/lib/passwoerter.mjs");
  KF = await import("../server/lib/kontofaktor.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  ZR = await import("../server/lib/passwortzuruecksetzen.mjs");
  SCH = await import("../server/lib/schutz.mjs");
  BZ = await import("../server/lib/accountanmeldung.mjs");
});

afterAll(async () => {
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

const laden = () => getStore({ name: "centric", consistency: "strong" });
const hash = (s) => createHash("sha256").update(String(s)).digest("hex");

beforeEach(async () => {
  post = [];
  haltPost = null;
  globalThis.__postfach = async (an, betreff, text) => {
    post.push({ an, betreff, text });
    if (haltPost) await haltPost;
    return { ok: true, trocken: true };
  };
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  const { blobs } = await s.list({});
  for (const b of blobs) await s.delete(b.key).catch(() => {});
});
afterEach(async () => { await ZR.hintergrundAbwarten(); ZF.wiederherstellungEpocheQuelle(undefined); });

let zaehler = 0;
const herkunft = () => `10.9.${Math.floor(++zaehler / 250) + 1}.${(zaehler % 250) + 1}`;
const adresse = (was) => `${was}-${++zaehler}@example.org`;

async function anfrage(pfad, rumpf, { von = null, keks = null, methode = "POST" } = {}) {
  const kopf = { "x-forwarded-for": von || herkunft(), host: WIRT, origin: `http://${WIRT}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }) }));
  const roh = await a.clone().text();
  let d = null; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, d, keks: a.headers.get("set-cookie") };
}
const vergessen = async (email, o) => { const r = await anfrage(P_VERG, { email }, o); await ZR.hintergrundAbwarten(); return r; };
const setzen = (token, passwort, o) => anfrage(P_ZUR, { token, passwort }, o);
const anmelden = (email, passwort, extra = {}) => anfrage("/api/account/anmelden", { email, passwort, ...extra });
const tokenAus = (m) => { const t = /\/zuruecksetzen#token=([A-Za-z0-9_-]+)/.exec(m.text); return t ? t[1] : null; };
const letzterLink = () => tokenAus(post[post.length - 1]);
const keksWert = (kopf) => { const m = new RegExp(`${KEKS.replace(/[-$]/g, "\\$&")}=([^;]*)`).exec(String(kopf || "")); return m ? m[1] : null; };

/** Ein anmeldefähiges Konto. */
async function konto(email, passwort = ALT) {
  const s = laden();
  const e = await A.accountAnlegen(s, { email });
  if (!e.ok) throw new Error(e.grund);
  await A.emailBestaetigen(s, e.account.id);
  const g = await A.passwortSetzen(s, e.account.id, await P.passwortAblegen(passwort));
  return g.account;
}

describe("Aufzählung: keine Auskunft über Konten", () => {
  it("unbekannt, aktiv, gesperrt, eingeladen, Widerrufbuch, unbrauchbar: dieselbe Antwort; Mail nur ans aktive Konto", async () => {
    const aktiv = adresse("aktiv"); await konto(aktiv);
    const gesperrt = adresse("gesperrt"); const g = await konto(gesperrt); await A.accountSperren(laden(), g.id);
    const eingeladen = adresse("eingeladen"); await A.accountAnlegen(laden(), { email: eingeladen });
    const buch = adresse("buch"); const b = await konto(buch); await KB.kontoSperreVermerken(laden(), b.id);
    const antworten = [];
    for (const e of [adresse("unbekannt"), aktiv, gesperrt, eingeladen, buch, "keine-adresse", ""]) {
      const r = await vergessen(e);
      antworten.push(`${r.status} ${r.roh}`);
    }
    expect(new Set(antworten).size, antworten.join("\n")).toBe(1);
    expect(antworten[0]).toMatch(/^200 /);
    expect(post.map((m) => m.an)).toEqual([aktiv]);
    expect(letzterLink()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(post[0].text).toContain("https://app.beispiel.test/zuruecksetzen#token=");
  }, LIMIT);

  it("die Antwort wartet nicht auf Ablage und Versand (Laufzeit verrät nichts)", async () => {
    const aktiv = adresse("lauf"); await konto(aktiv);
    let frei; haltPost = new Promise((r) => { frei = r; });
    const r = await anfrage(P_VERG, { email: aktiv });
    expect(r.status).toBe(200);
    /* Der Versand hängt noch — die Antwort ist trotzdem da. */
    frei();
    await ZR.hintergrundAbwarten();
    expect(post.map((m) => m.an)).toEqual([aktiv]);
  }, LIMIT);

  it("Einlösen: unbekannt, verbraucht, kaputt — dieselbe Absage; nichts über das Konto", async () => {
    const a = [];
    for (const t of ["A".repeat(43), "kurz", 42, null]) { const r = await setzen(t, NEU); a.push(`${r.status} ${r.roh}`); }
    expect(new Set(a).size, a.join("\n")).toBe(1);
    expect(a[0]).toMatch(/^400 .*ungueltiger-oder-abgelaufener-link/);
  }, LIMIT);
});

describe("Wirkung", () => {
  it("neues Passwort gilt, altes nicht; alle Sitzungen enden; altes Passwort im Widerrufbuch; keine Sitzung aus dem Link", async () => {
    const email = adresse("wirk"); const k = await konto(email);
    const sitz = await anmelden(email, ALT);
    expect(sitz.status, sitz.roh).toBe(200);
    const merkmal = keksWert(sitz.keks);
    expect((await anfrage("/api/account/sitzung", null, { keks: merkmal, methode: "GET" })).status).toBe(200);
    const alterPruefwert = (await A.accountLesenPerId(laden(), k.id)).passwort;

    await vergessen(email);
    const r = await setzen(letzterLink(), NEU);
    expect(r.status, r.roh).toBe(200);
    expect(r.d).toEqual({ ok: true });
    expect(r.keks).toBeNull();

    expect((await anfrage("/api/account/sitzung", null, { keks: merkmal, methode: "GET" })).status).toBe(401);
    expect((await anmelden(email, ALT)).status).toBe(401);
    expect((await anmelden(email, NEU)).status).toBe(200);
    expect(await KB.passwortAbgeloestImBuch(laden(), k.id, alterPruefwert)).toBe(true);
  }, LIMIT);

  it("Passwortregel wie beim ersten Passwort; ein Regelfehler verbrennt den Link nicht", async () => {
    const email = adresse("regel"); await konto(email);
    await vergessen(email);
    const t = letzterLink();
    const kurz = await setzen(t, "kurz");
    expect(kurz.status).toBe(400);
    expect(kurz.d.fehler).toBe("passwort");
    expect((await setzen(t, email)).d.fehler).toBe("passwort");   // die eigene Adresse ist kein Passwort
    expect((await setzen(t, NEU)).status).toBe(200);
  }, LIMIT);

  it("zweiter Faktor am Konto bleibt: nach dem Zurücksetzen ohne Code keine Anmeldung", async () => {
    const email = adresse("faktor"); const k = await konto(email);
    const b = await KF.kontoFaktorBeginnen(laden(), k.id);
    expect(b.ok).toBe(true);
    const code = ZF.totp(ZF.base32Dekodieren(b.geheimnis), Date.now());
    expect((await KF.kontoFaktorBestaetigen(laden(), k.id, code)).ok).toBe(true);
    const vorher = await laden().get(`zweifaktor:${KF.kontoFaktorId(k.id)}`, { type: "json" });

    await vergessen(email);
    expect((await setzen(letzterLink(), NEU)).status).toBe(200);
    expect(await laden().get(`zweifaktor:${KF.kontoFaktorId(k.id)}`, { type: "json" })).toEqual(vorher);
    const ohne = await anmelden(email, NEU);
    expect(ohne.status, ohne.roh).toBe(401);
    expect(ohne.d.zweifaktor, ohne.roh).toBeTruthy();
    expect(keksWert(ohne.keks) || null).toBeNull();   // höchstens ein Lösch-Cookie, nie ein Merkmal
  }, LIMIT);
});

describe("Benachrichtigung „Passwort geändert“ (Restrisiko 3)", () => {
  it("nach dem Zurücksetzen: Mail an die Kontoadresse, ohne Link, ohne Token, mit Hinweis", async () => {
    const email = adresse("benach"); await konto(email);
    await vergessen(email);
    const t = letzterLink();
    post = [];
    expect((await setzen(t, NEU)).status).toBe(200);
    await ZR.hintergrundAbwarten();
    expect(post.map((m) => m.an)).toEqual([email]);
    const m = post[0];
    expect(m.betreff).toMatch(/Passwort wurde geändert/);
    expect(m.text).not.toMatch(/https?:\/\//);
    expect(m.text).not.toContain(t);
    expect(m.text).not.toContain(NEU);
    expect(m.text).toMatch(/Passwort vergessen/);          // was zu tun ist, wenn man es nicht war
    expect(m.text).toMatch(/abgemeldet/);
  }, LIMIT);

  it("kein Zurücksetzen, keine Benachrichtigung (Regelfehler, ungültiger Link, Replay)", async () => {
    const email = adresse("keinebenach"); await konto(email);
    await vergessen(email);
    const t = letzterLink();
    post = [];
    expect((await setzen(t, "kurz")).status).toBe(400);
    expect((await setzen("C".repeat(43), NEU)).status).toBe(400);
    await ZR.hintergrundAbwarten();
    expect(post).toEqual([]);
    expect((await setzen(t, NEU)).status).toBe(200);
    expect((await setzen(t, NEU)).status).toBe(400);
    await ZR.hintergrundAbwarten();
    expect(post).toHaveLength(1);
  }, LIMIT);

  it("die Antwort wartet nicht auf die Benachrichtigung", async () => {
    const email = adresse("benach-lauf"); await konto(email);
    await vergessen(email);
    const t = letzterLink();
    let frei; haltPost = new Promise((r) => { frei = r; });
    expect((await setzen(t, NEU)).status).toBe(200);
    frei();
    await ZR.hintergrundAbwarten();
    expect(post.at(-1).betreff).toMatch(/geändert/);
  }, LIMIT);
});

describe("Hintergrund mit Obergrenze (Restrisiko 1)", () => {
  /* Zeitabhängigkeit gehärtet (W24, 2026-12-03): Früher maß der Test die Frist an der echten Uhr (`Date.now() - t0 < 1500`).
     Unter Last (Volllauf mit 4 Arbeitern) dauerte der 200-ms-Wecker länger, die Prüfung schlug fehl, und `frei()` lief nie:
     Die Arbeit blieb für immer in der Liste des Moduls. Jedes spätere `hintergrundAbwarten()` ohne Frist (afterEach, `vergessen`)
     wartete dann endlos — Hook-Timeout hier, Test-Timeout in den neun folgenden Fällen (Replay, Ablauf, Bremse, Geheimnisse).
     Jetzt: künstliche Uhr für Wecker und Date (die Frist läuft genau 200 ms, nicht früher), und `frei()` im finally. */
  it("hintergrundAbwarten({ frist }) kehrt nach der Frist zurück und nennt, was offen ist", async () => {
    let frei = () => {};
    ZR.imHintergrund(new Promise((r) => { frei = r; }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      let e = null;
      const warten = ZR.hintergrundAbwarten({ frist: 200 }).then((x) => { e = x; });
      await vi.advanceTimersByTimeAsync(199);
      expect(e, "vor Ablauf der Frist noch nicht zurück").toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      await warten;
      expect(e).toEqual({ fertig: false, offen: 1 });
    } finally {
      vi.useRealTimers();
      frei();
    }
    expect(await ZR.hintergrundAbwarten({ frist: 1000 })).toEqual({ fertig: true, offen: 0 });
  }, LIMIT);
});

describe("Replay, Ablauf, Entwertung, Rücksprung", () => {
  it("ein Link gilt genau einmal — auch bei gleichzeitigen Versuchen", async () => {
    const email = adresse("einmal"); await konto(email);
    await vergessen(email);
    const t = letzterLink();
    const r = await Promise.all([setzen(t, NEU), setzen(t, "Ganz anderes Passwort 99"), setzen(t, "Drittes langes Passwort")]);
    expect(r.filter((x) => x.status === 200)).toHaveLength(1);
    expect((await setzen(t, NEU)).status).toBe(400);
  }, LIMIT);

  it("nach 30 Minuten abgelaufen", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const t0 = Date.now();
      const email = adresse("frist"); await konto(email);
      await vergessen(email);
      const t = letzterLink();
      vi.setSystemTime(t0 + 30 * 60 * 1000 + 1000);
      const r = await setzen(t, NEU);
      expect(r.status).toBe(400);
      expect(r.d.fehler).toBe("ungueltiger-oder-abgelaufener-link");
      expect((await anmelden(email, ALT)).status).toBe(200);
    } finally { vi.useRealTimers(); }
  }, LIMIT);

  it("ein neuer Link entwertet den alten; eine Passwortänderung entwertet jeden offenen Link", async () => {
    const email = adresse("entw"); const k = await konto(email);
    await vergessen(email); const t1 = letzterLink();
    await vergessen(email); const t2 = letzterLink();
    expect((await setzen(t1, NEU)).status).toBe(400);
    await vergessen(email); const t3 = letzterLink();
    /* Passwort ändert sich auf anderem Weg (Kontoepoche + 1). */
    await A.passwortSetzen(laden(), k.id, await P.passwortAblegen("Ein ganz anderer Weg 2026"));
    expect((await setzen(t3, NEU)).status).toBe(400);
    expect(t2).not.toBe(t3);
  }, LIMIT);

  it("Rücksprung: zurückgespielter Link und Kontostand aus einer früheren Schlüsselepoche gelten nicht", async () => {
    let epoche = "E1";
    ZF.wiederherstellungEpocheQuelle(async () => epoche);
    const email = adresse("rueck"); const k = await konto(email);
    await vergessen(email);
    const t = letzterLink();
    const s = laden();
    const kontoSchl = A.accountSchluessel(k.emailNorm);
    const sicherung = { token: await s.get(`token:${hash(t)}`, { type: "json" }), konto: await s.get(kontoSchl, { type: "json" }) };
    expect((await setzen(t, NEU)).status).toBe(200);
    /* Die Sicherung von vorhin wird zurückgespielt; die Wiederherstellung wechselt die Schlüsselepoche. */
    await s.setJSON(`token:${hash(t)}`, sicherung.token);
    await s.setJSON(kontoSchl, sicherung.konto);
    epoche = "E2";
    const r = await setzen(t, "Das Passwort des Angreifers 1");
    expect(r.status, r.roh).toBe(400);
    /* Epoche nicht feststellbar: kein Link, kein Einlösen (fail-closed). */
    ZF.wiederherstellungEpocheQuelle(async () => { throw new Error("weg"); });
    post = [];
    expect((await vergessen(email)).status).toBe(200);
    expect(post).toHaveLength(0);
  }, LIMIT);

  it("ein nach der Anfrage gesperrtes Konto kann den Link nicht mehr einlösen", async () => {
    const email = adresse("spaet"); const k = await konto(email);
    await vergessen(email); const t = letzterLink();
    await A.accountSperren(laden(), k.id);
    expect((await setzen(t, NEU)).status).toBe(400);
  }, LIMIT);
});

describe("Bremse", () => {
  /* A3 (W116): Die Bremse zählt die Versuche der letzten 600 s bzw. 3600 s (seit W118 genau nach Zeitstempel; bis dahin
     gewichtete sie das vorige feste Fenster, und an einer Fenstergrenze zählten frühere Versuche nur noch anteilig). Die Fälle
     hier sollen nicht an der echten Uhr hängen: Nur `Date` steht still, mitten in beiden Fenstern; Wecker und Ablage laufen echt.
     Die Erwartungen bleiben unverändert. Die Fenstergrenze selbst prüft pruefungen/w118-bremse-fenstergrenze.test.js. */
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(BREMSE_UHR); });
  afterEach(() => { vi.useRealTimers(); });

  it("läuft mit gesteuerter Uhr, mitten in den Zählfenstern (600 s und 3600 s), nicht an der echten Uhr", () => {
    expect(Date.now()).toBe(BREMSE_UHR);
    for (const fenster of [600, 3600]) {
      const anteil = (BREMSE_UHR % (fenster * 1000)) / (fenster * 1000);
      expect(anteil, `Fenster ${fenster} s`).toBeGreaterThan(0.25);
      expect(anteil, `Fenster ${fenster} s`).toBeLessThan(0.75);
    }
  });

  it("je Adresse über viele Herkünfte: ab der vierten Anfrage 429 — gleich, ob es das Konto gibt", async () => {
    const bekannt = adresse("bremse"); await konto(bekannt);
    const unbekannt = adresse("bremse-unbekannt");
    for (const e of [bekannt, unbekannt]) {
      const st = [];
      for (let i = 0; i < 4; i++) st.push((await vergessen(e)).status);
      expect(st, e).toEqual([200, 200, 200, 429]);
    }
    expect(post).toHaveLength(3);
  }, LIMIT);

  it("je Herkunft über viele Adressen: ab der sechsten Anfrage 429", async () => {
    const von = "10.250.1.1";
    const st = [];
    for (let i = 0; i < 6; i++) st.push((await vergessen(adresse("herkunft"), { von })).status);
    expect(st).toEqual([200, 200, 200, 200, 200, 429]);
  }, LIMIT);

  it("Einlösen je Herkunft: ab dem elften Versuch 429", async () => {
    const von = "10.250.2.2";
    const st = [];
    for (let i = 0; i < 11; i++) st.push((await setzen("B".repeat(43), NEU, { von })).status);
    expect(st.slice(0, 10).every((x) => x === 400)).toBe(true);
    expect(st[10]).toBe(429);
  }, LIMIT);
});

describe("keine Geheimnisse", () => {
  it("weder Token noch Adresse in Antworten und Protokoll", async () => {
    const email = adresse("geheim"); await konto(email);
    const r1 = await vergessen(email);
    const t = letzterLink();
    const r2 = await setzen(t, NEU);
    for (const r of [r1, r2]) { expect(r.roh).not.toContain(t); expect(r.roh).not.toContain(email); }
    const texte = [];
    const gehe = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      const q = path.join(d, e.name); if (e.isDirectory()) await gehe(q); else if (/centric-spur/i.test(q)) texte.push(await readFile(q, "utf8")); } };
    await gehe(wurzel);
    const spur = texte.join("\n");
    expect(spur).toMatch(/passwort-vergessen/);
    expect(spur).not.toContain(t);
    expect(spur).not.toContain(email);
    expect(spur).not.toContain(NEU);
  }, LIMIT);
});
