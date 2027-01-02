/* ==========================================================================
   W5 — POST /api/account/testbetrieb (server/funktionen/anmeldung.mjs)

   Ein selbst registriertes Konto bekommt über die Kontositzung seinen einen
   kostenlosen Testbetrieb (lib/provisionierung.mjs, testbetriebFuerAccountAnlegen):
   - nur mit gültiger Kontositzung (Cookie), nur eigener Herkunft, nur bei
     eingeschalteter Selbstregistrierung (CENTRIC_PUBLIC_REGISTRATION=true);
   - gebremst wie der Selbststart (Bremsart „starten“: drei je Stunde und Herkunft);
   - genau einmal je Konto (Anspruch verbraucht), kein Zugangscode (ohne Rollenpflicht), keine Buchung;
   - Antwort ohne Kontokennung, Person oder Mandant — nur Raum, Name und Ablauf;
   - danach öffnet /api/account/betrieb den Betrieb mit Rolle Leitung.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, getStore, dateiname, handler, KEKS, A, P;
const GUT = "Nordwind und Sonne 1846";
const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const P_TB = "/api/account/testbetrieb";

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-konto-tb-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  ({ getStore, dateiname } = await import("../server/lib/ablage.mjs"));
  const modul = await import("../server/funktionen/anmeldung.mjs");
  handler = modul.default;
  KEKS = modul.COOKIE;
  A = await import("../server/lib/accounts.mjs");
  P = await import("../server/lib/passwoerter.mjs");
});
afterAll(async () => { delete process.env.CENTRIC_PUBLIC_REGISTRATION; await rm(wurzel, { recursive: true, force: true }); });
beforeEach(async () => {
  process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  const { blobs } = await s.list({});
  for (const b of blobs) await s.delete(b.key).catch(() => {});
});

const laden = () => getStore({ name: "centric", consistency: "strong" });
let zaehler = 0;
const herkunft = () => `10.8.${Math.floor(++zaehler / 250) + 1}.${(zaehler % 250) + 1}`;

async function anfrage(pfad, { methode = "POST", rumpf = {}, keks = null, origin = EIGEN, xff = null } = {}) {
  const kopf = { "x-forwarded-for": xff || herkunft(), host: WIRT };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (origin) kopf.origin = origin;
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const a = await handler(new Request(`${EIGEN}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf) }) }));
  let daten = null; try { daten = await a.clone().json(); } catch { /* */ }
  return { status: a.status, daten, text: JSON.stringify(daten), setKeks: a.headers.get("set-cookie") };
}

/** Ein selbst registriertes, fertiges Konto (Profil, bestätigt, Passwort, Anspruch offen) und seine Sitzung. */
async function selbstregistriert(email, { anspruch = true } = {}) {
  const s = laden();
  const e = await A.accountAnlegen(s, { email, status: "eingeladen", selbstbedienung: anspruch,
    profil: { vorname: "Erika", nachname: "Muster", betriebsname: "Pflegeheim Sonnenhof" } });
  if (!e.ok) throw new Error(`Account: ${e.grund}`);
  await A.emailBestaetigen(s, e.account.id);
  await A.passwortSetzen(s, e.account.id, await P.passwortAblegen(GUT));
  await A.accountAendern(s, e.account.id, { status: "aktiv" });
  const an = await anfrage("/api/account/anmelden", { rumpf: { email, passwort: GUT } });
  expect(an.status, an.text).toBe(200);
  const keks = (new RegExp(`${KEKS}=([^;]*)`).exec(an.setKeks) || [])[1];
  expect(keks).toBeTruthy();
  return { id: e.account.id, keks };
}

describe("POST /api/account/testbetrieb", () => {
  it("legt genau einen Testbetrieb an; danach Mitgliedschaft Leitung und Arbeitssitzung", async () => {
    const k = await selbstregistriert("tb-eins@example.org");
    const r = await anfrage(P_TB, { keks: k.keks });
    expect(r.status, r.text).toBe(201);
    expect(r.daten).toMatchObject({ ok: true, name: "Pflegeheim Sonnenhof" });
    expect(r.daten.raum).toMatch(/^t-[acdefghjkmnpqrtuvwxy34679]{16}$/); /* S-7 (Betreiberentscheidung 03.12.): Raumkennungen sind zufällig und ohne Namensteil (raumkennung.mjs) */
    /* Ohne Rollenpflicht kein Ersteinrichtungscode; mit Pflicht siehe konto-testbetrieb-faktor.test.js. */
    expect(Object.keys(r.daten).sort()).toEqual(["laeuftAb", "name", "ok", "raum"]);
    expect(r.text).not.toContain(k.id);

    const liste = await anfrage("/api/account/mitgliedschaften", { methode: "GET", keks: k.keks });
    expect(liste.daten.mitgliedschaften).toEqual([{ raum: r.daten.raum, name: "Pflegeheim Sonnenhof" }]);
    const b = await anfrage("/api/account/betrieb", { rumpf: { raum: r.daten.raum }, keks: k.keks });
    expect(b.status, b.text).toBe(200);
    expect(b.daten).toMatchObject({ ok: true, rolle: "leitung", raum: r.daten.raum });

    const konto = await A.accountLesenPerId(laden(), k.id);
    expect(konto.testbetriebVerbrauchtAm).toBeTruthy();
    /* zweiter Versuch: kein zweiter Betrieb */
    const r2 = await anfrage(P_TB, { keks: k.keks });
    expect(r2.status, r2.text).toBe(409);
    expect(r2.daten).toMatchObject({ ok: false, fehler: "kein-anspruch" });
    expect((await anfrage("/api/account/mitgliedschaften", { methode: "GET", keks: k.keks })).daten.mitgliedschaften).toHaveLength(1);
  });

  it("ohne Anspruch (eingeladenes Konto): 409, nichts angelegt", async () => {
    const k = await selbstregistriert("tb-eingeladen@example.org", { anspruch: false });
    const r = await anfrage(P_TB, { keks: k.keks });
    expect(r.status, r.text).toBe(409);
    expect(r.daten.fehler).toBe("kein-anspruch");
    expect((await anfrage("/api/account/mitgliedschaften", { methode: "GET", keks: k.keks })).daten.mitgliedschaften).toEqual([]);
  });

  it("ohne oder mit ungültiger Kontositzung: 401, nichts angelegt", async () => {
    expect((await anfrage(P_TB)).status).toBe(401);
    expect((await anfrage(P_TB, { keks: "x".repeat(43) })).status).toBe(401);
  });

  it("fremde Herkunft: 403; nur POST", async () => {
    const k = await selbstregistriert("tb-herkunft@example.org");
    expect((await anfrage(P_TB, { keks: k.keks, origin: "https://fremd.example" })).status).toBe(403);
    expect((await anfrage(P_TB, { methode: "GET", keks: k.keks })).status).toBe(405);
    const konto = await A.accountLesenPerId(laden(), k.id);
    expect(konto.testbetriebVerbrauchtAm || null).toBe(null);
  });

  it("Selbstregistrierung aus: 404 nicht verfügbar, nichts angelegt", async () => {
    const k = await selbstregistriert("tb-aus@example.org");
    for (const w of [undefined, "", "1", "TRUE"]) {
      if (w === undefined) delete process.env.CENTRIC_PUBLIC_REGISTRATION; else process.env.CENTRIC_PUBLIC_REGISTRATION = w;
      const r = await anfrage(P_TB, { keks: k.keks });
      expect(r.status, `${w}`).toBe(404);
      expect(r.daten.fehler).toBe("nicht-verfuegbar");
    }
    expect((await A.accountLesenPerId(laden(), k.id)).testbetriebVerbrauchtAm || null).toBe(null);
  });

  it("gebremst wie der Selbststart: drei je Stunde und Herkunft, dann 429 mit Wartezeit", async () => {
    const xff = "10.99.1.1";
    const st = [];
    for (let i = 0; i < 4; i++) st.push((await anfrage(P_TB, { xff })).status);   // ohne Sitzung — die Bremse zählt trotzdem
    expect(st.slice(0, 3)).toEqual([401, 401, 401]);
    expect(st[3]).toBe(429);
  });

  it("liefert 503 (nicht 500), wenn Mitgliedschaft oder Bestandskern bei Wiederaufnahme unlesbar sind", async () => {
    const k = await selbstregistriert("tb-503@example.org");
    const r = await anfrage(P_TB, { keks: k.keks });
    expect(r.status, r.text).toBe(201);
    await A.accountAendern(laden(), k.id,
      { testbetriebVerbrauchtAm: null, testbetriebOffenSeit: new Date().toISOString() }); // zeit-ok: laufende Wiederaufnahme wird gegen die Systemuhr geprüft, keine Kalenderabhängigkeit

    const mitgliedDatei = path.join(wurzel, "centric", dateiname(A.mitgliedSchluessel(k.id, r.daten.raum)));
    const mitgliedVorher = await readFile(mitgliedDatei, "utf8");
    try {
      await writeFile(mitgliedDatei, "{kaputt");
      const fehlerMit = await anfrage(P_TB, { keks: k.keks });
      expect(fehlerMit.status, fehlerMit.text).toBe(503);
      expect((await A.accountLesenPerId(laden(), k.id)).testbetriebRaum).toBe(r.daten.raum);
    } finally {
      await writeFile(mitgliedDatei, mitgliedVorher);
    }

    const kernDatei = path.join(wurzel, "centric", dateiname(`kern:${r.daten.raum}`));
    const kernVorher = await readFile(kernDatei, "utf8");
    try {
      await writeFile(kernDatei, "{kaputt");
      const fehlerKern = await anfrage(P_TB, { keks: k.keks });
      expect(fehlerKern.status, fehlerKern.text).toBe(503);
      expect((await A.accountLesenPerId(laden(), k.id)).testbetriebRaum).toBe(r.daten.raum);
    } finally {
      await writeFile(kernDatei, kernVorher);
    }

    const wieder = await anfrage(P_TB, { keks: k.keks });
    expect(wieder.status, wieder.text).toBe(201);
    expect(wieder.daten.raum).toBe(r.daten.raum);
  });
});

/* Oberfläche (src/lib/konto-api.js, src/konto.jsx): ein Aufruf ohne Rumpfinhalt an den neuen Weg,
   verständliche Meldungen aus den Antworten des Servers, Aktion nur im Zweig „noch kein Betrieb“. */
describe("Oberfläche: Testbetrieb anlegen", () => {
  const attrappe = (status, rumpf) => {
    const aufrufe = [];
    const f = async (url, o) => { aufrufe.push({ url, o }); return { status, json: async () => rumpf }; };
    return { f, aufrufe };
  };

  it("ruft POST /api/account/testbetrieb mit leerem Rumpf und Cookie der eigenen Seite", async () => {
    const K = await import("../src/lib/konto-api.js");
    const a = attrappe(201, { ok: true, raum: "t-x-abcde", name: "X", laeuftAb: "2027-01-02T00:00:00.000Z" });
    const d = await K.testbetriebAnlegen(a.f);
    expect(d.raum).toBe("t-x-abcde");
    expect(a.aufrufe).toHaveLength(1);
    expect(a.aufrufe[0].url).toBe(P_TB);
    expect(a.aufrufe[0].o).toMatchObject({ method: "POST", credentials: "same-origin", body: "{}" });
  });

  it("Meldungen: kein Anspruch, abgeschaltet, gebremst — der Text des Servers", async () => {
    const K = await import("../src/lib/konto-api.js");
    const fall = async (status, rumpf) => K.testbetriebAnlegen(attrappe(status, rumpf).f).then(() => null, (e) => e);
    const kein = await fall(409, { ok: false, fehler: "kein-anspruch", hinweis: "Für dieses Konto steht kein kostenloser Testbetrieb (mehr) zur Verfügung." });
    expect(kein.message).toMatch(/kein kostenloser Testbetrieb/);
    expect(kein.fehler).toBe("kein-anspruch");
    const aus = await fall(404, { ok: false, fehler: "nicht-verfuegbar", hinweis: "Das Anlegen eines Testbetriebs ist derzeit nicht verfügbar." });
    expect(aus.message).toMatch(/Testbetriebs ist derzeit nicht verfügbar/);
    const zu = await fall(429, { fehler: "zu viele Anfragen", text: "Bitte in 20 Minuten erneut versuchen.", wartet: 1200 });
    expect(zu.message).toBe("Bitte in 20 Minuten erneut versuchen.");
    expect((await fall(500, {})).message).toMatch(/Testbetrieb konnte nicht angelegt werden/);
  });

  it("die Aktion steht nur im Zweig ohne Mitgliedschaft und lädt danach die Arbeitsbereiche neu", async () => {
    const { readFileSync } = await import("node:fs");
    const q = readFileSync(new URL("../src/konto.jsx", import.meta.url), "utf8");
    const ab = q.indexOf("data-konto-leer");
    const leer = q.slice(ab, q.indexOf("Arbeitsbereich wählen", ab));
    expect(leer).toContain("<TestbetriebAnlegen");
    expect(leer).toContain("bereiche(stand.email))}");   /* ohne Ersteinrichtungscode: Liste neu laden (mit: zweiter Faktor, konto-testbetrieb-faktor.test.js) */
    expect(q.match(/<TestbetriebAnlegen/g)).toHaveLength(1);
    expect(q).toContain("await api.testbetriebAnlegen()");
  });
});
