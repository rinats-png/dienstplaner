/* ==========================================================================
   ABN-A2-Folge: Rateschutz je Person/Konto, fail-closed Kontingente und
   Gleichzeitigkeits-Dichtheit (ohne bestehende Raum-/IP-Grenzen aufzuweichen)

   Prüft:
   - GRENZEN / GLEICHZEITIG_DICHT: einladung-nachweis-person,
     einladung-ausstellen (30/600 s), einladung-betrieb (40/600 s), alle
     failClosed; bestehende Raumgrenzen (einladung, einladung-nachweis) bleiben
     unverändert.
   - kennungNachweisPerson: Konto-Sitzungen zählen raumübergreifend je Konto
     (nur Hashwert, kein Klartext); Codesitzungen wie kennungPerson.
   - Kontingente und Ausfall (EIO): sauber 429 mit positivem Retry-After.
   - Parallelität (G5): einladung-ausstellen (≤ 30), einladung-betrieb (≤ 40),
     zugang-sperren (≤ 10, Stufe nur einmal erhöht).
   - Echte Handler: /api/einladung (raumübergreifender Konto-Nachweisschutz,
     kein Gesamtvermerk-Leck bei Abweisung, Kontingent-429 mit Retry-After)
     und /api/einladung/stapel (Start).
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { rateverzoegerungVerkuerzen } from "./hilfen/rateverzoegerung.mjs";

const { stoerung } = vi.hoisted(() => ({ stoerung: { wirft: null } }));
vi.mock("../server/lib/ablage.mjs", async (original) => {
  const echt = await original();
  return {
    ...echt,
    getStore: (angabe) => {
      const s = echt.getStore(angabe);
      const ablage = typeof angabe === "string" ? angabe : angabe && angabe.name;
      return new Proxy(s, {
        get(ziel, name) {
          const wert = ziel[name];
          if (typeof wert !== "function") return wert;
          return (...args) => {
            const key = typeof args[0] === "string" ? args[0]
              : args[0] && args[0].prefix !== undefined ? args[0].prefix : "";
            if (stoerung.wirft && stoerung.wirft(String(name), key, ablage)) {
              const e = new Error(`EIO: gestört (${String(name)} ${key})`);
              /** @type {any} */ (e).code = "EIO";
              return Promise.reject(e);
            }
            return wert.apply(ziel, args);
          };
        },
      });
    },
  };
});

vi.setConfig({ testTimeout: 120000, hookTimeout: 120000 });

const WIRT = "127.0.0.1:3000";
const FENSTER_MS = 600 * 1000;
const PRUEFWERT = "Nur-Ein-Testpasswort-2026!";

let wurzel, laden, SCH, daten, einladung, stapel, B, kontoSchreiben, ablageSchluessel, A, AC, BA, passwortAblegen;
let verzoegerung;
let nr = 0;
const frischeIp = () => { nr += 1; return `10.55.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`; };

async function anfrage(handler, pfad, { rumpf, token, ip = frischeIp() } = {}) {
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": ip };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf,
    body: JSON.stringify(rumpf || {}) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, retryAfter: a.headers.get("retry-after"), ...d };
}

const person = (id, rolle) => ({ id, vorname: `Pruef${id}`, nachname: `Folge${id}`, rolle, bereich: "e1",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });

async function raumAnlegen(raum, personenAnzahl = 5) {
  const personen = [person("l1", "leitung"), ...Array.from({ length: personenAnzahl }, (_, i) => person(`z${i + 1}`, "mitarbeiter"))];
  await B.bestandSchreiben(laden(), raum, { version: 9, stand: 1, session: null, mandanten: [{
    id: `m-${raum}`, name: `Betrieb ${raum}`, status: "aktiv", tarif: "pro", einheiten: [{ id: "e1" }], standorte: [],
    dienstarten: [{ id: "F", name: "F" }], personen, abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [],
    dienstbuch: [], abwesenheiten: [] }] }, { durch: "Pruefung" });
}

let codeNr = 0;
async function codeSitzung(raum, rolle, personId) {
  codeNr += 1;
  const code = `AFOL-${String(codeNr).padStart(4, "0")}-PRUF`;
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "Pruefung", bestand: raum, rolle, person: personId,
    betrieb: 0, mandantId: `m-${raum}`, demo: false, angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.status, a.roh).toBe(200);
  return { token: a.token, code };
}

async function kontoMitZweiRaeumen(email, raumA, raumB) {
  const s = laden();
  const k = await A.accountAnlegen(s, { email, status: "aktiv",
    passwort: await passwortAblegen(PRUEFWERT), emailVerifiziertAm: new Date().toISOString() });
  if (!k.ok) throw new Error(JSON.stringify(k));
  const accountId = k.account.id;
  const mA = await A.mitgliedschaftAnlegen(s, { accountId, raum: raumA, betrieb: 0, mandantId: `m-${raumA}`,
    person: "l1", rolle: "leitung", status: "aktiv" });
  const mB = await A.mitgliedschaftAnlegen(s, { accountId, raum: raumB, betrieb: 0, mandantId: `m-${raumB}`,
    person: "l1", rolle: "leitung", status: "aktiv" });
  expect(mA.ok && mB.ok, JSON.stringify({ mA, mB })).toBe(true);
  const konto = await A.accountLesenPerId(s, accountId);
  const as = await AC.accountSitzungAnlegen({ accountId, epoche: konto.epoche });
  expect(as.ok, JSON.stringify(as)).toBe(true);
  const kontoSitzung = { id: AC.accountSitzungsId(as.token), bis: as.gueltigBis };
  const wA = await BA.betriebWaehlen(s, { accountId, raum: raumA, kontoSitzung });
  const wB = await BA.betriebWaehlen(s, { accountId, raum: raumB, kontoSitzung });
  expect(wA.ok && wB.ok, JSON.stringify({ wA, wB })).toBe(true);
  return { accountId, tokenA: wA.token, tokenB: wB.token };
}

function neuesFenster() {
  const jetzt = Date.now();
  vi.setSystemTime(Math.floor(jetzt / FENSTER_MS) * FENSTER_MS + 2 * FENSTER_MS + 1000);
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  verzoegerung = rateverzoegerungVerkuerzen(400);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-abn-a2-folge-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-abn-a2-folge-01";
  process.env.CENTRIC_EINLADUNG_STAPEL = "true";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SCH = await import("../server/lib/schutz.mjs");
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  stapel = (await import("../server/funktionen/einladung-stapel.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  A = await import("../server/lib/accounts.mjs");
  AC = await import("../server/lib/accountsitzungen.mjs");
  BA = await import("../server/lib/betriebsauswahl.mjs");
  ({ passwortAblegen } = await import("../server/lib/passwoerter.mjs"));
});

afterEach(() => {
  stoerung.wirft = null;
});

afterAll(async () => {
  verzoegerung.ende();
  delete process.env.CENTRIC_EINLADUNG_STAPEL;
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

beforeEach(() => {
  neuesFenster();
  SCH.sperrversuchZuruecksetzen();
});

describe("ABN-A2-Folge: Grenzen, Kennungen und fail-closed 429", () => {
  it("erhält bestehende Raumgrenzen und ergänzt fail-closed Grenzen je Person und Betrieb", () => {
    expect(SCH.GRENZEN.einladung).toEqual(SCH.GRENZEN.zugaenge);
    expect(SCH.GRENZEN["einladung-nachweis"]).toEqual(SCH.GRENZEN.zugaenge);
    expect(SCH.WEITERE["einladung-nachweis"]).toEqual({ gesamt: { versuche: 40, fenster: 600 } });
    expect(SCH.GRENZEN["einladung-nachweis-person"]).toEqual(SCH.GRENZEN.zugaenge);
    expect(SCH.GRENZEN["einladung-ausstellen"]).toEqual({ versuche: 30, fenster: 600, sperre: 600, failClosed: true });
    expect(SCH.GRENZEN["einladung-betrieb"]).toEqual({ versuche: 40, fenster: 600, sperre: 600, failClosed: true });
    for (const art of Object.keys(SCH.WEITERE)) {
      expect(SCH.GLEICHZEITIG_DICHT.has(art), art).toBe(true);
    }
  });

  it("kennungNachweisPerson bindet Kontositzungen raumübergreifend als Hash und nutzt bei Codesitzungen kennungPerson", () => {
    const code = { bestand: "r1", mandantId: "m1", person: "l1", rolle: "leitung" };
    expect(SCH.kennungNachweisPerson(code)).toBe(SCH.kennungPerson(code));
    const accA = { bestand: "r1", mandantId: "m1", person: "l1", rolle: "leitung", herkunft: { art: "account", accountId: "konto-geheim-1" } };
    const accB = { bestand: "r2", mandantId: "m2", person: "l9", rolle: "leitung", herkunft: { art: "account", accountId: "konto-geheim-1" } };
    const accAndere = { ...accA, herkunft: { art: "account", accountId: "konto-geheim-2" } };
    expect(SCH.kennungNachweisPerson(accA)).toBe(SCH.kennungNachweisPerson(accB));
    expect(SCH.kennungNachweisPerson(accA)).not.toBe(SCH.kennungNachweisPerson(accAndere));
    expect(SCH.kennungNachweisPerson(accA)).not.toContain("konto-geheim-1");
  });

  it("fail-closed bei Ausfall der Zählerablage: neue Arten sperren mit positivem Retry-After", async () => {
    stoerung.wirft = (methode, key, ablage) => ablage === "centric-takt" && methode === "get" && key.startsWith("sperre:");
    for (const art of ["einladung-nachweis-person", "einladung-ausstellen", "einladung-betrieb"]) {
      const r = await SCH.bremse(art, `k:eio-${art}`);
      expect(r.frei, art).toBe(false);
      expect(r.wartet, art).toBeGreaterThan(0);
      expect(typeof r.fehler, art).toBe("string");
      const ant = SCH.zuVielAntwort(r.wartet);
      expect(ant.status).toBe(429);
      expect(Number(ant.headers.get("retry-after"))).toBe(r.wartet);
    }
  });
});

describe("ABN-A2-Folge: Rateschutz je Konto/Person und Kontingente im Handler", () => {
  it("Kontositzung in zwei Räumen: 10 falsche Passwortnachweise in Raum A sperren auch Raum B (ohne Gesamtvermerk-Leck)", async () => {
    await raumAnlegen("af-acc-a");
    await raumAnlegen("af-acc-b");
    const acc = await kontoMitZweiRaeumen("leitung-folge@example.invalid", "af-acc-a", "af-acc-b");
    const takt = await import("../server/lib/ablage.mjs").then((m) => m.getStore({ name: "centric-takt", consistency: "strong" }));

    for (let i = 0; i < 10; i++) {
      const r = await anfrage(einladung, "/api/einladung", {
        token: acc.tokenA, rumpf: { personId: "z1", bestaetigung: { passwort: `Falsch-${i}` } },
      });
      expect(r.status, r.roh).toBe(403);
    }
    const gesamtVorher = (await takt.list({ prefix: "v:einladung-nachweis:gesamt:" })).blobs.length;
    /* In Raum B ist der Raumzähler noch leer — die Sperre je Konto greift sofort (429 + Retry-After). */
    const inB = await anfrage(einladung, "/api/einladung", {
      token: acc.tokenB, rumpf: { personId: "z1", bestaetigung: { passwort: PRUEFWERT } },
    });
    expect(inB.status, inB.roh).toBe(429);
    expect(Number(inB.retryAfter)).toBeGreaterThan(1700);
    expect(inB.einladung).toBeUndefined();
    const gesamtNachher = (await takt.list({ prefix: "v:einladung-nachweis:gesamt:" })).blobs.length;
    expect(gesamtNachher, "abgewiesener Aufruf in Raum B lässt keinen Gesamtvermerk stehen").toBe(gesamtVorher);

    /* Auch /api/einladung/stapel (start) wird durch dieselbe Kontosperre gestoppt (429 + Retry-After, kein Gesamtvermerk). */
    const st = await anfrage(stapel, "/api/einladung/stapel", {
      token: acc.tokenB, rumpf: { aktion: "start", personIds: ["z1"], bestaetigung: { passwort: PRUEFWERT } },
    });
    expect(st.status, st.roh).toBe(429);
    expect(Number(st.retryAfter)).toBeGreaterThan(1700);
    expect((await takt.list({ prefix: "v:einladung-nachweis:gesamt:" })).blobs.length).toBe(gesamtVorher);
  });

  it("erschöpftes Kontingent einladung-ausstellen oder einladung-betrieb liefert 429 mit Retry-After", async () => {
    await raumAnlegen("af-kont-a");
    const lA = await codeSitzung("af-kont-a", "leitung", "l1");
    const kpA = SCH.kennungPerson({ bestand: "af-kont-a", mandantId: "m-af-kont-a", person: "l1", rolle: "leitung" });
    for (let i = 0; i < SCH.GRENZEN["einladung-ausstellen"].versuche; i++) {
      expect((await SCH.bremse("einladung-ausstellen", kpA)).frei).toBe(true);
    }
    const rA = await anfrage(einladung, "/api/einladung", { token: lA.token, rumpf: { personId: "z1" } });
    expect(rA.status, rA.roh).toBe(429);
    expect(Number(rA.retryAfter)).toBeGreaterThan(0);
    expect(rA.einladung).toBeUndefined();

    await raumAnlegen("af-kont-b");
    const lB = await codeSitzung("af-kont-b", "leitung", "l1");
    const kbB = SCH.kennungBetrieb({ bestand: "af-kont-b", mandantId: "m-af-kont-b" });
    for (let i = 0; i < SCH.GRENZEN["einladung-betrieb"].versuche; i++) {
      expect((await SCH.bremse("einladung-betrieb", kbB)).frei).toBe(true);
    }
    const rB = await anfrage(einladung, "/api/einladung", { token: lB.token, rumpf: { personId: "z1" } });
    expect(rB.status, rB.roh).toBe(429);
    expect(Number(rB.retryAfter)).toBeGreaterThan(0);
    expect(rB.einladung).toBeUndefined();
  });
});

describe("ABN-A2-Folge: Gleichzeitigkeits-Dichtheit (G5)", () => {
  it("60 parallele Aufrufe auf einladung-ausstellen: exakt 30 frei, 30 gebremst", async () => {
    const k = "s:g5-person";
    const erg = await Promise.all(Array.from({ length: 60 }, () => SCH.bremse("einladung-ausstellen", k)));
    expect(erg.filter((r) => r.frei).length).toBe(30);
    expect(erg.filter((r) => !r.frei).length).toBe(30);
  });

  it("60 parallele Aufrufe auf einladung-betrieb: exakt 40 frei, 20 gebremst", async () => {
    const k = "s:g5-betrieb";
    const erg = await Promise.all(Array.from({ length: 60 }, () => SCH.bremse("einladung-betrieb", k)));
    expect(erg.filter((r) => r.frei).length).toBe(40);
    expect(erg.filter((r) => !r.frei).length).toBe(20);
  });

  it("50 parallele zugang-sperren derselben Leitung: exakt 10 frei, Rest 429; Stufe nur einmal erhöht", async () => {
    await raumAnlegen("af-g5-sperren");
    const l = await codeSitzung("af-g5-sperren", "leitung", "l1");
    const erg = await Promise.all(Array.from({ length: 50 }, () =>
      anfrage(daten, "/api/zugang-sperren", { token: l.token, rumpf: { kennung: "0badc0de" } })));
    const nichtGebremst = erg.filter((r) => r.status !== 429);
    const gebremst = erg.filter((r) => r.status === 429);
    expect(nichtGebremst.length).toBe(10);
    expect(gebremst.length).toBe(40);
    expect(gebremst.every((r) => Number(r.retryAfter) > 0)).toBe(true);
    const takt = await import("../server/lib/ablage.mjs").then((m) => m.getStore({ name: "centric-takt", consistency: "strong" }));
    const kb = SCH.kennungBetrieb({ bestand: "af-g5-sperren", mandantId: "m-af-g5-sperren" });
    const stufe = await takt.get(`stufe:zugang-sperren:${kb}`, { type: "json" });
    expect(stufe && stufe.n).toBe(1);
  });
});
