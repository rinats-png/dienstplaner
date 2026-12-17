/* ==========================================================================
   NEUER ZUGANG NACH EINGERICHTETEM ZWEITEM FAKTOR — ZWEITE LEITUNG
   (I.10, Schalter CENTRIC_ZUGANG_ZWEITE_LEITUNG, Vorgabe AN, nur „aus“ schaltet ab)

   Echte Handler (einladung.mjs, daten.mjs), Wegwerfablage, erfundene Daten.

     - „aus“: Sperren und neu Einladen wie früher
     - Vorgabe (ohne Angabe): Gab es für die Person schon einen Zugang mit zweitem
       Faktor und gibt es eine weitere Leitung, braucht die Einladung deren
       Zugangscode und frischen Code aus der App
     - legitime Wege bleiben: Personen ohne früheren Faktor, Betrieb ohne
       weitere Leitung, gewöhnliche Vorgänge
     - Zustimmung gilt einmal und nur im Zeitfenster; verlorene Antworten
     - andere Wege zum selben Zugang öffnen sich nicht

   Aufruf: npx vitest run pruefungen/zugang-zweite-leitung.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { alleKlaeren } from "./identitaet-alle-klaeren.mjs";

vi.setConfig({ testTimeout: 60000, hookTimeout: 120000 });

const WIRT = "127.0.0.1:3000";
const RAUM = "zweite-leitung-probe";
let wurzel, laden, daten, einladung, K, CODES, SCHUTZ;
let nr = 0;
let jetzt = Date.UTC(2026, 10, 10, 9, 0, 15);
const weiter = (s = 30) => { jetzt += s * 1000; vi.setSystemTime(jetzt); };
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));

const anfrage = async (handler, pfad, rumpf, token) => {
  /* Variante A: Identitäten geklärt wie durch den Betreiber (Prüfhilfe); die Klärung prüft identitaetsklaerung.test.js. */
  if (pfad === "/api/einladung") await alleKlaeren(RAUM);
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
    "x-forwarded-for": `10.65.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf,
    body: JSON.stringify(rumpf || {}) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

const ROLLE = { p: "planer", y: "planer", m: "mitarbeiter", w: "planer", q: "planer", r: "planer", o: "planer", z: "planer", k: "planer", l: "planer" };
const person = (id) => ({ id, vorname: "V", nachname: `N${id}`, rolle: ROLLE[id] || "leitung",
  bereich: "e1", status: "aktiv", personalnummer: `PN-${id}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv", einheiten: [{ id: "e1" }],
  standorte: [], dienstarten: [{ id: "F", name: "F" }], personen: personen.map(person),
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] });
/* Änderungen an der Personalliste über den echten Schreibweg der Ausstellerin; `aendern` erhält den eigenen Betrieb. */
const lesen = async (token) => {
  const a = await daten(new Request(`http://${WIRT}/api/bestand`, { headers: { host: WIRT, authorization: `Bearer ${token}` } }), {});
  expect(a.status).toBe(200);
  return a.json();
};
async function speichern(token, aendern) {
  const g = await lesen(token);
  aendern(g.bestand.mandanten.find((x) => x.id === "m3"));
  nr += 1;
  const a = await daten(new Request(`http://${WIRT}/api/bestand`, { method: "PUT", headers: { host: WIRT,
    origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${token}`,
    "x-forwarded-for": `10.66.0.${nr % 250}` }, body: JSON.stringify({ bestand: g.bestand, etag: g.etag }) }), {});
  return { status: a.status, roh: await a.text() };
}

/* m1: drei Leitungen, Planung, Beschäftigte; m2: eine Leitung und eine Planung (keine weitere Leitung). */
const Z = {
  a: { person: "a", betrieb: 0, mandantId: "m1" }, b: { person: "b", betrieb: 0, mandantId: "m1" },
  c: { person: "c", betrieb: 0, mandantId: "m1" }, p: { person: "p", betrieb: 0, mandantId: "m1" },
  m: { person: "m", betrieb: 0, mandantId: "m1" },
  x: { person: "x", betrieb: 1, mandantId: "m2" }, y: { person: "y", betrieb: 1, mandantId: "m2" },
  /* m3: zwei Leitungen und eine Planung, für Änderungen an der Personalliste. */
  u: { person: "u", betrieb: 2, mandantId: "m3" }, v: { person: "v", betrieb: 2, mandantId: "m3" },
  w: { person: "w", betrieb: 2, mandantId: "m3" },
  /* m4: zwei Leitungen und eine Planung (Ablauf, verlorene Antworten, andere Wege); n ist ein Leitungszugang ohne Person. */
  d: { person: "d", betrieb: 3, mandantId: "m4" }, e: { person: "e", betrieb: 3, mandantId: "m4" },
  q: { person: "q", betrieb: 3, mandantId: "m4" }, n: { person: null, betrieb: 3, mandantId: "m4" },
  /* m5: vier Leitungen und eine Planung, für das Zusammenspiel mit der Sperrung des eigenen Zugangs (lib/eigensperre.mjs). */
  f: { person: "f", betrieb: 4, mandantId: "m5" }, g: { person: "g", betrieb: 4, mandantId: "m5" },
  h: { person: "h", betrieb: 4, mandantId: "m5" }, r: { person: "r", betrieb: 4, mandantId: "m5" },
  i: { person: "i", betrieb: 4, mandantId: "m5" },
  /* m6: zwei Leitungen (s, t) und zwei Planungen (o, z): eine Zustimmung darf nicht für zwei Einladungen gelten. */
  s: { person: "s", betrieb: 5, mandantId: "m6" }, t: { person: "t", betrieb: 5, mandantId: "m6" },
  o: { person: "o", betrieb: 5, mandantId: "m6" }, z: { person: "z", betrieb: 5, mandantId: "m6" },
  k: { person: "k", betrieb: 5, mandantId: "m6" }, l: { person: "l", betrieb: 5, mandantId: "m6" },
};
const F = {};

const protokollText = async () => {
  const { getStore } = await import("../server/lib/ablage.mjs");
  const spur = getStore({ name: "centric-spur" });
  return JSON.stringify(await Promise.all((await spur.list({ prefix: "" })).blobs
    .map((x) => spur.get(x.key, { type: "json" }))));
};
const annehmen = (token) => anfrage(einladung, "/api/einladung/annehmen", { einladung: token });

async function einrichten(name) {
  const code = Z[name].code;
  const b = await anfrage(daten, "/api/anmelden", { zugangscode: code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anfrage(daten, "/api/anmelden",
    { zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  F[name] = b.geheimnis;
  if (name === "v") F.wiederherstellungV = f.wiederherstellung[0];
}
async function angemeldet(name) {
  weiter();
  const a = await anfrage(daten, "/api/anmelden", { zugangscode: Z[name].code, zweifaktor: totp(F[name]) });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
}
async function sperren(token, name) {
  const r = await anfrage(daten, "/api/zugang-sperren",
    { kennung: CODES.ablageSchluessel(Z[name].code).slice(-8) }, token);
  expect(r.status, r.roh).toBe(200);
  expect(r.gesperrt, r.roh).toBe(1);
}
async function einladen(token, ausstellerin, personId, zweite) {
  weiter();
  return anfrage(einladung, "/api/einladung", { personId, bestaetigung: { zweifaktor: totp(F[ausstellerin]) },
    ...(zweite ? { zweiteLeitung: zweite } : {}) }, token);
}
const zweiteVon = (name) => { weiter(); return { zugangscode: Z[name].code, zweifaktor: totp(F[name]) }; };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(jetzt);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-zl-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-zweite-leitung-0123456789abcdef";
  delete process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SCHUTZ = await import("../server/lib/schutz.mjs");
  /* Die Bremsen sind hier nicht Gegenstand. */
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  const B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, stand: 1, session: null,
    mandanten: [betrieb("m1", ["a", "b", "c", "p", "m"]), betrieb("m2", ["x", "y"]), betrieb("m3", ["u", "v", "w"]),
      betrieb("m4", ["d", "e", "q"]), betrieb("m5", ["f", "g", "h", "i", "r"]), betrieb("m6", ["s", "t", "o", "z", "k", "l"])] }, { durch: "Pruefung" });
  let i = 0;
  for (const [name, z] of Object.entries(Z)) {
    i += 1;
    z.code = `ZL${i}0-PRUE-000${i}`;
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(z.code), { name: "Test", bestand: RAUM,
      rolle: ROLLE[name] || "leitung", person: z.person, betrieb: z.betrieb, mandantId: z.mandantId, demo: false,
      angelegt: "2026-01-01T00:00:00.000Z" });
  }
  for (const name of ["a", "b", "c", "p", "x", "y", "u", "v", "w", "d", "e", "q", "n", "f", "g", "h", "r", "s", "t", "o", "z", "k", "l"]) await einrichten(name);
});
afterEach(() => { delete process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG; });
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("neuer Zugang und zweite Leitung", () => {
  it("Vorgabe: eine Leitung allein bekommt keine Einladung für eine Person mit früherem Faktor", async () => {
    const t = await angemeldet("a");
    await sperren(t, "p");
    const r = await einladen(t, "a", "p");
    expect(r.status, r.roh).toBe(403);
    expect(r.zweiteLeitung).toBe("erforderlich");
    expect(r.einladung).toBeUndefined();
  });

  it("Vorgabe: eigene Person, Zielperson, gesperrter Zugang, falscher Code aus der App zählen nicht", async () => {
    const t = await angemeldet("a");
    for (const zweite of [zweiteVon("a"), zweiteVon("p"), zweiteVon("x"),
      { zugangscode: Z.c.code, zweifaktor: "000000" }, { zugangscode: "NICHT-DA00-0000", zweifaktor: "000000" }]) {
      const r = await einladen(t, "a", "p", zweite);
      expect(r.status, r.roh).toBe(403);
      expect(r.einladung).toBeUndefined();
    }
  });

  it("Vorgabe: mit der zweiten Leitung entsteht die Einladung und lässt sich einlösen", async () => {
    const t = await angemeldet("a");
    const r = await einladen(t, "a", "p", zweiteVon("c"));
    expect(r.status, r.roh).toBe(200);
    const z = await anfrage(einladung, "/api/einladung/annehmen", { einladung: r.einladung });
    expect(z.status, z.roh).toBe(200);
    Z.p.code = z.zugangscode;
    await einrichten("p");
  });

  it("Vorgabe: das Sperren der anderen Leitungen hebt die Bedingung nicht auf", async () => {
    const t = await angemeldet("a");
    await sperren(t, "b");
    await sperren(t, "c");
    await sperren(t, "p");
    const r = await einladen(t, "a", "p");
    expect(r.status, r.roh).toBe(403);
    expect(r.zweiteLeitung).toBe("erforderlich");
  });

  it("Vorgabe: Person ohne früheren Faktor wie bisher", async () => {
    const t = await angemeldet("a");
    await sperren(t, "m");
    const r = await einladen(t, "a", "m");
    expect(r.status, r.roh).toBe(200);
    expect(r.ohneZweiteLeitung).toBeUndefined();
  });

  it("Vorgabe: gibt es keine weitere Leitung, bleibt der bisherige Weg", async () => {
    const t = await angemeldet("x");
    await sperren(t, "y");
    const r = await einladen(t, "x", "y");
    expect(r.status, r.roh).toBe(200);
    expect(r.ohneZweiteLeitung).toBe(true);
    const z = await anfrage(einladung, "/api/einladung/annehmen", { einladung: r.einladung });
    expect(z.status, z.roh).toBe(200);
    expect(await protokollText()).toContain("keine weitere Leitung");
  });

  it.each(["", "false", "true", "0", "AUS", "aus "])("nur genau „aus“ schaltet ab (%j bleibt an)", async (wert) => {
    process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = wert;
    const t = await angemeldet("a");
    const r = await einladen(t, "a", "p");
    expect(r.status, r.roh).toBe(403);
    expect(r.zweiteLeitung).toBe("erforderlich");
  });

  it("mit „aus“: Sperren und neu Einladen wie früher", async () => {
    process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = "aus";
    const t = await angemeldet("a");
    const r = await einladen(t, "a", "p");
    expect(r.status, r.roh).toBe(200);
    /* Der Entfall steht auch bei „aus“ am Vorgang, mit Grund (Entscheidung 12.12.2026, Nachtrag). */
    expect(r.ohneZweiteLeitung).toBe(true);
    expect(r.ohneZweiteLeitungGrund).toContain("Vom Betreiber abgeschaltet");
    weiter();
    const l = await anfrage(einladung, "/api/einladung/liste", {}, t);
    expect(l.einladungen.find((x) => x.id === r.id).zweiteLeitung.grund).toContain("Vom Betreiber abgeschaltet");
    expect(await protokollText()).toContain("zweite Leitung abgeschaltet");

  });
});

describe("Änderungen an der Personalliste durch die ausstellende Leitung", () => {
  const v = (m) => m.personen.find((x) => x.id === "v");
  const konto = (n) => K.kontoLesen(laden(), CODES.ablageSchluessel(Z[n].code));
  /* Testaufbau, kein Weg der Anwendung: Für eine Leitung lässt sich dort kein Zugang neu vergeben. */
  let neu = 0;
  const neuerZugang = async (name) => {
    neu += 1;
    Z[name].code = `ZL${name.toUpperCase()}0-NEU0-${String(neu).padStart(4, "0")}`;
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(Z[name].code), { name: "Test", bestand: RAUM,
      rolle: ROLLE[name] || "leitung", person: Z[name].person, betrieb: Z[name].betrieb, mandantId: Z[name].mandantId,
      demo: false, angelegt: new Date(jetzt).toISOString() });
    await einrichten(name);
  };
  /* Stellt die Personalliste wieder her. Ein dabei beendeter Zugang bleibt beendet (S1, rueckkehr.mjs): Er wird nicht
     zurückgeschrieben, der nächste Fall bekommt sichtbar einen neuen. Von der Leitung Gesperrtes bleibt gesperrt. */
  const zurueck = async (t) => {
    const offen = [];
    for (const n of ["v", "w"]) if (!(await konto(n)).gesperrt) offen.push(n);
    const r = await speichern(t, (m) => { m.personen = ["u", "v", "w"].map(person); });
    expect(r.status, r.roh).toBe(200);
    for (const n of offen) if ((await konto(n)).gesperrt) await neuerZugang(n);
  };
  it.each([
    ["ausgeschieden", (m) => { v(m).status = "ausgeschieden"; }, true],
    ["Austritt", (m) => { v(m).austritt = "2020-01-31"; }, true],
    ["doppelte Kennung", (m) => { m.personen.push({ ...v(m), personalnummer: "PN-v2" }); }, false],
    ["andere Rolle", (m) => { v(m).rolle = "planer"; }, false],
    ["gelöscht", (m) => { m.personen = m.personen.filter((x) => x.id !== "v"); }, false],
    ["Personalnummer der Ausstellerin", (m) => { v(m).personalnummer = "PN-u"; }, false],
  ])("weitere Leitung %s: die Bedingung bleibt", async (_, aendern, zugangEndet) => {
    const t = await angemeldet("u");
    const vorher = neu;
    await speichern(t, aendern);
    if (!(await konto("w")).gesperrt) await sperren(t, "w");
    const r = await einladen(t, "u", "w");
    expect(r.status, r.roh).toBe(403);
    expect(r.zweiteLeitung).toBe("erforderlich");
    await zurueck(t);
    expect(neu > vorher, "v brauchte nach der Rückkehr einen neuen Zugang").toBe(zugangEndet);
  });

  it("zurückgekehrte Leitung und Planung: niemand kann zustimmen, die Antwort sagt es, die Bedingung bleibt", async () => {
    const t = await angemeldet("u");
    await speichern(t, (m) => { for (const x of m.personen) if (x.id !== "u") x.status = "ausgeschieden"; });
    await speichern(t, (m) => { m.personen = ["u", "v", "w"].map(person); });
    expect((await konto("v")).gesperrt).toBeTruthy();
    expect((await konto("w")).gesperrt).toBeTruthy();
    for (const zweite of [undefined, zweiteVon("v")]) {
      weiter();
      const r = await einladen(t, "u", "w", zweite);
      expect(r.status, r.roh).toBe(403);
      expect(r.fehler).toContain("zurzeit kann das keine");
      expect(r.fehler).toContain("an den Betreiber");
    }
    expect((await einladen(t, "u", "v")).status, "eine Leitung lädt keine Leitung ein").toBe(403);
    /* Der dokumentierte Weg des Betreibers (BETRIEBSHANDBUCH) löst die Planung, nicht die Leitung. */
    process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = "aus";
    expect((await einladen(t, "u", "w")).status).toBe(200);
    expect((await einladen(t, "u", "v")).status).toBe(403);
    delete process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG;
    await neuerZugang("v");
  });
});

describe("wer als weitere Leitung zählt", () => {
  const rolleAmZugang = async (rolle) => {
    const schl = CODES.ablageSchluessel(Z.v.code);
    await K.kontoAendern(laden(), schl, (k) => ({ ...k, rolle }));
  };

  it.each(["planer", "kunde"])("die Person zählt, nicht die Rolle am Zugang (%s)", async (rolle) => {
    await rolleAmZugang(rolle);
    const t = await angemeldet("u");
    const ohne = await einladen(t, "u", "w");
    expect(ohne.status, ohne.roh).toBe(403);
    const mit = await einladen(t, "u", "w", zweiteVon("v"));
    expect(mit.status, mit.roh).toBe(200);
    await rolleAmZugang("leitung");
  });

  it("die zweite Leitung braucht einen Code aus der App, kein Wiederherstellungscode", async () => {
    const t = await angemeldet("u");
    const r = await einladen(t, "u", "w", { zugangscode: Z.v.code, zweifaktor: F.wiederherstellungV });
    expect(r.status, r.roh).toBe(403);
    expect(r.einladung).toBeUndefined();
  });

  it("ein abgewiesener Nachweis der zweiten Leitung bleibt in der Gesamtzählung, ein stimmender nicht", async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const gezaehlt = async () => (await getStore({ name: "centric-takt", consistency: "strong" }).list({ prefix: "" }))
      .blobs.filter((x) => x.key.startsWith("v:einladung-nachweis:gesamt:")).length;
    /* Kein beiläufiges Aufräumen alter Fenster während der Zählung. */
    const zufall = vi.spyOn(Math, "random").mockReturnValue(0.5);
    const t = await angemeldet("u");
    const vorher = await gezaehlt();
    const falsch = await einladen(t, "u", "w", { zugangscode: "NICHT-DA00-0000", zweifaktor: "000000" });
    expect(falsch.status, falsch.roh).toBe(403);
    expect(await gezaehlt()).toBe(vorher + 1);
    const richtig = await einladen(t, "u", "w", zweiteVon("v"));
    expect(richtig.status, richtig.roh).toBe(200);
    expect(await gezaehlt()).toBe(vorher + 1);
    zufall.mockRestore();
  });

  it("nach dem Ausscheiden mit gesperrtem Zugang zählt eine Leitung nicht mehr (keine Aussperrung)", async () => {
    const t = await angemeldet("u");
    await sperren(t, "v");
    const s = await speichern(t, (m) => { m.personen.find((x) => x.id === "v").status = "ausgeschieden"; });
    expect(s.status, s.roh).toBe(200);
    const r = await einladen(t, "u", "w");
    expect(r.status, r.roh).toBe(200);
  });

  it("weder Zugangscodes noch App-Codes der zweiten Leitung stehen in der Ablage des Protokolls", async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const spur = getStore({ name: "centric-spur" });
    const alles = JSON.stringify(await Promise.all((await spur.list({ prefix: "" })).blobs
      .map((x) => spur.get(x.key, { type: "json" }))));
    expect(alles).toContain("zweite Leitung");
    for (const z of Object.values(Z)) expect(alles).not.toContain(z.code);
    expect(alles).not.toContain(F.wiederherstellungV);
  });

  /* Zuletzt: Eine Anonymisierung lässt sich nicht zurücknehmen. */
  it("eine nachträglich anonymisierte weitere Leitung mit nutzbarem Zugang zählt weiter", async () => {
    const g = await (await import("../server/lib/bestand.mjs")).bestandLesenStreng(laden(), RAUM);
    const m3 = g.bestand.mandanten.find((x) => x.id === "m3");
    m3.personen = ["u", "v", "w"].map(person);
    m3.personen[1].anonym = true;
    await (await import("../server/lib/bestand.mjs")).bestandSchreiben(laden(), RAUM, g.bestand, { durch: "Pruefung" });
    const schl = CODES.ablageSchluessel(Z.v.code);
    await K.kontoAendern(laden(), schl, (k) => ({ ...k, gesperrt: false }));
    const t = await angemeldet("u");
    const w = (await K.alleKontenStreng(laden()))[CODES.ablageSchluessel(Z.w.code)];
    if (!w.gesperrt) await sperren(t, "w");
    const r = await einladen(t, "u", "w");
    expect(r.status, r.roh).toBe(403);
  });
});

/* Die folgenden Fälle bauen aufeinander auf (Betrieb m4, Zielperson q). */
describe("Zustimmung: einmalig, befristet, verlorene Antworten", () => {
  it("falsche und fehlende Angaben: je ein fester Satz, der nicht verrät, was nicht stimmt", async () => {
    const t = await angemeldet("d");
    await sperren(t, "q");
    const ohne = await einladen(t, "d", "q");
    expect(ohne.fehler).toContain("weitere Leitung mit ihrem Zugangscode");
    const falsch = [];
    for (const z of [{ zugangscode: "NICHT-DA00-0000", zweifaktor: "000000" }, { zugangscode: Z.e.code, zweifaktor: "000000" },
      zweiteVon("d")]) falsch.push(await einladen(t, "d", "q", z));
    for (const r of falsch) {
      expect(r.status, r.roh).toBe(403);
      expect(r.zweiteLeitung).toBe("erforderlich");
    }
    expect(new Set(falsch.map((r) => r.fehler)).size).toBe(1);
    expect(falsch[0].fehler).toContain("nicht angenommen");
  });

  it("ein Code der weiteren Leitung aus einem früheren Zeitfenster gilt nicht", async () => {
    const t = await angemeldet("d");
    const alt = zweiteVon("e");
    weiter(150);
    const r = await einladen(t, "d", "q", alt);
    expect(r.status, r.roh).toBe(403);
    expect(r.zweiteLeitung).toBe("erforderlich");
    expect(r.einladung).toBeUndefined();
  });

  it("Antwort verloren: erneut ausstellen braucht eine neue Zustimmung; die erste Einladung ist ungültig", async () => {
    /* Frische Anmeldung mit Faktor: Die Ausstellerin braucht keinen eigenen Code, es zählt allein die Zustimmung. */
    const t = await angemeldet("d");
    const zweite = zweiteVon("e");
    const rufen = (mit) => anfrage(einladung, "/api/einladung", { personId: "q", ...(mit ? { zweiteLeitung: mit } : {}) }, t);
    const verloren = await rufen(zweite);
    expect(verloren.status, verloren.roh).toBe(200);
    for (const [r, satz] of [[await rufen(), "mit ihrem Zugangscode"], [await rufen(zweite), "nicht angenommen"]]) {
      expect(r.status, r.roh).toBe(403);
      expect(r.zweiteLeitung).toBe("erforderlich");
      expect(r.fehler).toContain(satz);
    }
    const neu = await rufen(zweiteVon("e"));
    expect(neu.status, neu.roh).toBe(200);
    expect((await annehmen(verloren.einladung)).status).toBe(410);
    const z = await annehmen(neu.einladung);
    expect(z.status, z.roh).toBe(200);
    expect((await annehmen(neu.einladung)).status).toBe(410);
  });

  it("Antwort beim Einlösen verloren: sperren und neu einladen verlangt wieder die Zustimmung", async () => {
    const t = await angemeldet("d");
    const belegt = await einladen(t, "d", "q", zweiteVon("e"));
    expect(belegt.status, belegt.roh).toBe(409);
    const s = await anfrage(daten, "/api/zugang-sperren", { alleDesBetriebs: false, pruefsumme: (Object.entries(
      await K.alleKontenStreng(laden())).find(([, k]) => k.person === "q" && !k.gesperrt) || [])[0] }, t);
    expect(s.gesperrt, s.roh).toBe(1);
    const ohne = await einladen(t, "d", "q");
    expect(ohne.status, ohne.roh).toBe(403);
    const mit = await einladen(t, "d", "q", zweiteVon("e"));
    expect(mit.status, mit.roh).toBe(200);
  });

  it("eine Einladung mit Zustimmung läuft wie jede andere nach sieben Tagen ab", async () => {
    const t = await angemeldet("d");
    const r = await einladen(t, "d", "q", zweiteVon("e"));
    expect(r.status, r.roh).toBe(200);
    weiter(8 * 24 * 3600);
    expect((await annehmen(r.einladung)).status).toBe(410);
  });
});

describe("Umgehungsversuche und andere Wege", () => {
  it("dieselbe Personalnummer unter neuer Kennung zählt wie die Person mit früherem Faktor", async () => {
    const B = await import("../server/lib/bestand.mjs");
    const g = await B.bestandLesenStreng(laden(), RAUM);
    const m4 = g.bestand.mandanten.find((x) => x.id === "m4");
    m4.personen.push({ ...person("q2"), rolle: "planer", personalnummer: "PN-q" });
    await B.bestandSchreiben(laden(), RAUM, g.bestand, { durch: "Pruefung" });
    const t = await angemeldet("d");
    const r = await einladen(t, "d", "q2");
    expect(r.status, r.roh).toBe(403);
    expect(r.zweiteLeitung).toBe("erforderlich");
  });

  it("der Code für den zweiten Faktor (Konto) entsteht ohne Konto nicht", async () => {
    const t = await angemeldet("d");
    weiter();
    const r = await anfrage(einladung, "/api/einladung/faktorcode",
      { personId: "q", bestaetigung: { zweifaktor: totp(F.d) } }, t);
    expect(r.status, r.roh).toBe(404);
    expect(r.code).toBeUndefined();
  });

  it("die Betreiberwege legen für den bestehenden Betrieb keinen Zugang an", async () => {
    const t = await angemeldet("d");
    const vorher = Object.keys(await K.alleKontenStreng(laden())).length;
    const r = await anfrage(daten, "/api/zugaenge",
      { bestand: RAUM, eintraege: [{ rolle: "planer", personId: "q" }] }, t);
    expect(r.status, r.roh).toBe(403);
    const S = await import("../server/lib/kundenraumschutz.mjs");
    const lage = await S.raumLage(laden(), RAUM);
    expect(S.neueZugaengeErlaubt(lage, false)).toBe(false);
    expect(Object.keys(await K.alleKontenStreng(laden())).length).toBe(vorher);
  });

  it("ein Leitungszugang ohne Person kann die Zustimmung nicht nutzen und erfährt den Weg", async () => {
    const t = await angemeldet("n");
    const r = await einladen(t, "n", "q", zweiteVon("e"));
    expect(r.status, r.roh).toBe(403);
    expect(r.fehler).toContain("persönlichen Leitungszugang");
    expect(r.zweiteLeitung).toBeUndefined();
    expect(r.einladung).toBeUndefined();
  });

  it("ein Zugang ohne Person (auch einer Leitung) zählt nicht als Zustimmung", async () => {
    const t = await angemeldet("d");
    const r = await einladen(t, "d", "q", zweiteVon("n"));
    expect(r.status, r.roh).toBe(403);
    expect(r.zweiteLeitung).toBe("erforderlich");
    expect(r.einladung).toBeUndefined();
  });

  it("gewöhnliche Vorgänge brauchen keine zweite Leitung", async () => {
    const t = await angemeldet("d");
    const g = await lesen(t);
    nr += 1;
    const a = await daten(new Request(`http://${WIRT}/api/bestand`, { method: "PUT", headers: { host: WIRT,
      origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${t}`,
      "x-forwarded-for": `10.66.1.${nr % 250}` }, body: JSON.stringify({ bestand: g.bestand, etag: g.etag }) }), {});
    expect(a.status).toBe(200);
    await sperren(t, "n");
  });

  it("Notweg: Kann die einzige weitere Leitung nicht zustimmen, bleibt es zu — bis der Betreiber „aus“ setzt", async () => {
    const t = await angemeldet("d");
    await sperren(t, "e");
    const zu = await einladen(t, "d", "q");
    expect(zu.status, zu.roh).toBe(403);
    process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = "aus";
    const auf = await einladen(t, "d", "q");
    expect(auf.status, auf.roh).toBe(200);
  });
});

describe("Zusammenspiel mit der Sperrung des eigenen Zugangs (Betrieb m5)", () => {
  const eigenenSperren = async (name) => {
    const t = await angemeldet(name);
    const r = await anfrage(daten, "/api/zugang-sperren", { eigenenSperren: true }, t);
    expect(r.status, r.roh).toBe(200);
  };

  it("selbst gesperrt zählt eine Leitung nicht (sonst bliebe die übrige stecken), von anderen gesperrt weiter", async () => {
    await angemeldet("f");
    await eigenenSperren("g");
    await eigenenSperren("h");
    const t = await angemeldet("f");
    await sperren(t, "r");
    const auf = await einladen(t, "f", "r");
    expect(auf.status, auf.roh).toBe(200);
    expect(auf.ohneZweiteLeitung).toBe(true);
    expect(await protokollText()).toContain("früherer zweiter Faktor, keine weitere Leitung");

    /* Eine weitere Leitung i mit zweitem Faktor: Sperrt f deren Zugang, bleibt die Bedingung (kein Umweg über das
       Sperren anderer). */
    await einrichten("i");
    await sperren(t, "i");
    const zu = await einladen(t, "f", "r");
    expect(zu.status, zu.roh).toBe(403);
    expect(zu.zweiteLeitung, zu.roh).toBe("erforderlich");
  });
});

describe("Zweite Zustimmung gilt für genau eine Einladung (Vier-Augen)", () => {
  it("dieselbe Zustimmung (Code und Code aus der App) trägt keine zweite Einladung, auch nicht für eine andere Person im selben Zeitfenster", async () => {
    const t = await angemeldet("s");
    await sperren(t, "o");
    await sperren(t, "z");
    const zustimmung = zweiteVon("t");
    const rufen = (person) => anfrage(einladung, "/api/einladung", { personId: person, zweiteLeitung: zustimmung }, t);
    const erste = await rufen("o");
    expect(erste.status, erste.roh).toBe(200);
    const zweite = await rufen("z");
    expect(zweite.status, zweite.roh).toBe(403);
    expect(zweite.zweiteLeitung).toBe("erforderlich");
    expect(zweite.einladung).toBeUndefined();
    /* Eine frische Zustimmung für die zweite Person genügt dagegen. */
    const frisch = await rufen2(t, "z", zweiteVon("t"));
    expect(frisch.status, frisch.roh).toBe(200);
  });

  it("die Einladung ohne Zustimmung entsteht nicht, auch nicht mit einer abweichenden Rolle im Aufruf", async () => {
    const t = await angemeldet("s");
    await sperren(t, "k");
    const ohne = await anfrage(einladung, "/api/einladung", { personId: "k" }, t);
    expect(ohne.status, ohne.roh).toBe(403);
    expect(ohne.einladung).toBeUndefined();
    const rolle = await anfrage(einladung, "/api/einladung", { personId: "k", rolle: "leitung", zweiteLeitung: zweiteVon("t") }, t);
    expect(rolle.status, rolle.roh).toBe(409);
    expect(rolle.einladung).toBeUndefined();
  });

  it("eine Planung stellt keine Einladung aus, auch nicht mit der Zustimmung einer Leitung", async () => {
    const t = await angemeldet("l");
    const r = await anfrage(einladung, "/api/einladung", { personId: "k", zweiteLeitung: zweiteVon("s") }, t);
    expect([401, 403], r.roh).toContain(r.status);
    expect(r.einladung).toBeUndefined();
  });
});
const rufen2 = (t, person, zweite) => anfrage(einladung, "/api/einladung", { personId: person, zweiteLeitung: zweite }, t);
