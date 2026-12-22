/* ==========================================================================
   ABN-A2 / ABN-S2 — NEGATIVTESTS ZUR SICHERHEITSBEWERTUNG (BL-16, P1-6)

   Bewertung: docs/acc45/SICHERHEITSBEWERTUNG-ABN-A2-S2.md
   Echte Handler (server/funktionen/einladung.mjs, daten.mjs), Wegwerfablage,
   ECHTE Grenzwerte (nichts angehoben), nur erfundene Testdaten.

   Feste Uhr: Date ist gefälscht (vi.useFakeTimers, nur Date, läuft mit der
   echten Zeit weiter). Jeder Block beginnt kurz nach dem Beginn eines
   600-s-Fensters — so liegt jede Zählung sicher in einem Fenster, und ein
   Sprung um 1200 s leert alle Fensterzähler (laufendes und voriges Fenster).

   ABN-A2  Einladungsbremse `zugaenge` zählte VOR der Rollenprüfung je Raum
           (+ installationsweite Gesamtgrenze 40/10 min, geteilt mit dem
           Zurückziehen von Zugängen und den Betreiberwegen).
           A2-1, A2-2, A2-4: rot vor der Behebung, grün danach.
           A2-3: Rateschutz für die Leitung bleibt unverändert (vorher/nachher grün).
           A2-5a..d: R-A2-1 behoben (Leitungen aus ≥ 4 Räumen sperren Einladen,
           Zurückziehen und Betreiberwege anderer nicht mehr); A2-5c hält den Rest
           fest (falsche Nachweise füllen die Rategrenze 40/600 s).
   ABN-S2  Anmeldeflut aus vielen Herkünften (vorbestehend). S2-1..S2-3 halten
           das Ist-Verhalten fest und belegen die Grenzen des Angriffs (kein
           Zugang, kein Orakel, Fensterende, eine Herkunft allein genügt nicht).
           ABN-S2-b behoben: Einlösen zählt in der eigenen Art
           `einladung-annehmen` (S2-2 fürs Einlösen umgekehrt; S2-b1..S2-b3).
           ABN-S2-a behoben für Stufe 1: ein gültiger Betreibercode zählt nur je
           Herkunft (S2-2 für den Betreiber umgekehrt; S2-a1..S2-a5, Rest in S2-3).

   Aufruf: npx vitest run pruefungen/abn-a2-s2-sicherheit.test.js --maxWorkers=1 --testTimeout=120000
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { rateverzoegerungVerkuerzen } from "./hilfen/rateverzoegerung.mjs";

vi.setConfig({ testTimeout: 180000, hookTimeout: 120000 });

const WIRT = "127.0.0.1:3000";
const FENSTER_MS = 600 * 1000;
let wurzel, laden, daten, einladung, kontoSchreiben, ablageSchluessel, B, SCH, GESUND;

let nr = 0;
/** Eine frische IPv4-Herkunft je Aufruf (die Herkunft ist hier nie Gegenstand, außer bei ABN-S2). */
const frischeIp = () => { nr += 1; return `10.42.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`; };

async function anfrage(handler, pfad, { rumpf, token, ip = frischeIp() } = {}) {
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": ip };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf,
    body: JSON.stringify(rumpf || {}) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, retryAfter: a.headers.get("retry-after"), ...d };
}
async function lesenGet(token) {
  const a = await daten(new Request(`http://${WIRT}/api/bestand`, { method: "GET",
    headers: { host: WIRT, authorization: `Bearer ${token}`, "x-forwarded-for": frischeIp() } }), {});
  return a.status;
}

const person = (id, rolle) => ({ id, vorname: `Pruef${id}`, nachname: `Fall${id}`, rolle, bereich: "e1",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
/** Ein Raum mit einem Betrieb: Leitung l1, Planung p1, Betriebsrat r1, Beschäftigte m1, 30 einladbare Personen z1..z30. */
async function raumAnlegen(raum) {
  const personen = [person("l1", "leitung"), person("p1", "planer"), person("r1", "betriebsrat"), person("m1", "mitarbeiter")];
  for (let i = 1; i <= 30; i++) personen.push(person(`z${i}`, "mitarbeiter"));
  await B.bestandSchreiben(laden(), raum, { version: 9, stand: 1, session: null, mandanten: [{
    id: `m-${raum}`, name: `Betrieb ${raum}`, status: "aktiv", tarif: "pro", einheiten: [{ id: "e1" }], standorte: [],
    dienstarten: [{ id: "F", name: "F" }], personen, abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [],
    dienstbuch: [], abwesenheiten: [] }] }, { durch: "Pruefung" });
}

let codeNr = 0;
/** Ein Zugangscode direkt in der Ablage (wie /api/zugaenge ihn anlegt). */
async function codeAnlegen(raum, rolle, personId, { demo = false, mandantId = `m-${raum}`, betrieb = 0 } = {}) {
  codeNr += 1;
  const code = `PRUF-${String(codeNr).padStart(4, "0")}-ABNS`;
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "Pruefung", bestand: raum, rolle, person: personId,
    betrieb, mandantId: rolle === "betreiber" ? null : mandantId, demo, angelegt: "2026-01-01T00:00:00.000Z" });
  return code;
}
async function anmelden(code, ip) {
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code }, ip });
  return a;
}
async function sitzung(raum, rolle, personId, opt) {
  const code = await codeAnlegen(raum, rolle, personId, opt);
  const a = await anmelden(code);
  expect(a.status, a.roh).toBe(200);
  return { token: a.token, code };
}

const einladen = (token, rumpf) => anfrage(einladung, "/api/einladung", { token, rumpf });
const zurueckziehen = (token) => anfrage(daten, "/api/zugang-sperren", { token, rumpf: { kennung: "0badc0de" } });

/** Uhr auf den Beginn des übernächsten 600-s-Fensters + 1 s stellen (leert alle Fensterzähler). */
function neuesFenster() {
  const jetzt = Date.now();
  vi.setSystemTime(Math.floor(jetzt / FENSTER_MS) * FENSTER_MS + 2 * FENSTER_MS + 1000);
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-abn-a2-s2-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-abn-a2-s2-0123";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SCH = await import("../server/lib/schutz.mjs");
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  GESUND = await import("../server/lib/gesund.mjs");
});
afterAll(async () => {
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
  await rm(`${wurzel}-zustand`, { recursive: true, force: true });
});
beforeEach(() => {
  neuesFenster();
  SCH.sperrversuchZuruecksetzen();
});

describe("Grenzwerte, auf die sich die Bewertung stützt (Ist-Stand, unverändert)", () => {
  it("zugaenge 10/600 s, Sperre 1800 s steigend bis 86 400 s, fail-closed; Gesamt 40/600 s; anmelden 8/300 s, Gesamt 400/300 s; Dienst-Deckel 1200/300 s", () => {
    expect(SCH.GRENZEN.zugaenge).toMatchObject({ versuche: 10, fenster: 600, sperre: 1800, steigend: true, max: 86400, failClosed: true });
    expect(SCH.WEITERE.zugaenge.gesamt).toEqual({ versuche: 40, fenster: 600 });
    /* R-A2-1: eigene Zähler für Einladen und Zurückziehen mit genau den Zahlen von `zugaenge` (keine neue Grenze). */
    for (const art of ["einladung", "einladung-nachweis", "zugang-sperren"]) expect(SCH.GRENZEN[art], art).toEqual(SCH.GRENZEN.zugaenge);
    expect(SCH.WEITERE["einladung-nachweis"]).toEqual({ gesamt: { versuche: 40, fenster: 600 } });
    expect(SCH.WEITERE.einladung).toBeUndefined();
    expect(SCH.WEITERE["zugang-sperren"]).toBeUndefined();
    expect(SCH.GRENZEN.anmelden).toMatchObject({ versuche: 8, fenster: 300, sperre: 300, steigend: true, max: 7200 });
    expect(SCH.WEITERE.anmelden.gesamt).toEqual({ versuche: 400, fenster: 300 });
    expect(SCH.SPERRVERSUCHE.gesamt).toEqual({ versuche: 1200, fenster: 300 });
    expect(SCH.SPERRVERSUCHE.herkunft).toEqual({ versuche: 8 });
    /* ABN-S2-b: Einlösen je Herkunft mit den Zahlen von `anmelden`, aber eigene Art; eigene Gesamtgrenze 200/300 s. */
    expect(SCH.GRENZEN["einladung-annehmen"]).toEqual(SCH.GRENZEN.anmelden);
    expect(SCH.GRENZEN["einladung-annehmen"]).not.toBe(SCH.GRENZEN.anmelden);
    expect(SCH.EINLADUNG_ANNEHMEN_GESAMT).toEqual({ versuche: 200, fenster: 300 });
    expect(SCH.WEITERE["einladung-annehmen"]).toEqual({ gesamt: SCH.EINLADUNG_ANNEHMEN_GESAMT });
  });
  it("die gefälschte Uhr läuft mit und steht kurz nach einem Fensterbeginn", async () => {
    const t0 = Date.now();
    expect(t0 % FENSTER_MS).toBeLessThan(5000);
    await new Promise((r) => setTimeout(r, 30));
    expect(Date.now()).toBeGreaterThan(t0);
  });
});

describe("ABN-A2: Einladungsbremse — Rollen ohne Rollenvergabe sperren niemanden", () => {
  it("A2-1: Beschäftigte, Planung und Betriebsrat hämmern je 12× → immer 403, nie 429; die Leitung desselben Betriebs lädt danach ein und zieht zurück", async () => {
    const raum = "abn-a2-eins";
    await raumAnlegen(raum);
    const leitung = await sitzung(raum, "leitung", "l1");
    for (const [rolle, p] of [["mitarbeiter", "m1"], ["planer", "p1"], ["betriebsrat", "r1"]]) {
      const s = await sitzung(raum, rolle, p);
      const st = [];
      for (let i = 0; i < 12; i++) st.push((await einladen(s.token, { personId: "z30" })).status);
      expect(st, `${rolle}: jede Antwort ist eine Rollenabsage, keine Bremse`).toEqual(Array(12).fill(403));
    }
    const e = await einladen(leitung.token, { personId: "z1" });
    expect(e.status, `Leitung stellt aus: ${e.roh}`).toBe(200);
    const z = await zurueckziehen(leitung.token);
    expect(z.status, `Leitung zieht zurück: ${z.roh}`).not.toBe(429);
  });

  it("A2-2: je eine Beschäftigte in vier Räumen (je 12×) → Leitung eines fünften Betriebs lädt ein und zieht zurück; der Betreiber zieht zurück", async () => {
    for (let r = 1; r <= 4; r++) {
      const raum = `abn-a2-fremd-${r}`;
      await raumAnlegen(raum);
      const s = await sitzung(raum, "mitarbeiter", "m1");
      for (let i = 0; i < 12; i++) expect((await einladen(s.token, { personId: "z1" })).status).toBe(403);
    }
    const ziel = "abn-a2-opfer";
    await raumAnlegen(ziel);
    const leitung = await sitzung(ziel, "leitung", "l1");
    const betreiber = await sitzung("abn-a2-betreiber", "betreiber", null);
    const e = await einladen(leitung.token, { personId: "z1" });
    expect(e.status, `fremde Leitung stellt aus: ${e.roh}`).toBe(200);
    const z = await zurueckziehen(leitung.token);
    expect(z.status, `fremde Leitung zieht zurück: ${z.roh}`).not.toBe(429);
    const zb = await zurueckziehen(betreiber.token);
    expect(zb.status, `Betreiber zieht zurück: ${zb.roh}`).not.toBe(429);
  });

  it("A2-3: Rateschutz unverändert — Leitung mit älterer Anmeldung: 10× falscher Zugangscode 403, dann 429 (1800 s); der richtige Code wartet ebenfalls", async () => {
    const raum = "abn-a2-raten";
    await raumAnlegen(raum);
    const leitung = await sitzung(raum, "leitung", "l1");
    /* Anmeldung älter als fünf Minuten: Ab jetzt verlangt das Ausstellen einen Nachweis. Im selben 600-s-Fenster. */
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    const ohne = await einladen(leitung.token, { personId: "z1" });
    expect(ohne.status, ohne.roh).toBe(403);
    expect(ohne.bestaetigung, "Rückfrage nach dem Nachweis").toBeTruthy();
    const st = [];
    for (let i = 0; i < 10; i++) {
      st.push((await einladen(leitung.token, { personId: "z1", bestaetigung: { zugangscode: `FALS-CHXX-${String(i).padStart(4, "0")}` } })).status);
    }
    /* Die Rückfrage oben zählt mit (Ist-Stand): Aufruf 11 ist der 10. Fehlversuch und wird gebremst. Exakt, damit
       auch eine Grenzwertänderung (10 → 11) hier auffällt (Review #534, H2). */
    expect(st).toEqual([...Array(9).fill(403), 429]);
    const gesperrt = await einladen(leitung.token, { personId: "z1", bestaetigung: { zugangscode: "FALS-CHXX-9999" } });
    expect(gesperrt.status).toBe(429);
    expect(Number(gesperrt.retryAfter)).toBeGreaterThan(1700);
    const richtig = await einladen(leitung.token, { personId: "z1", bestaetigung: { zugangscode: leitung.code } });
    expect(richtig.status, "auch der richtige Nachweis wartet bis zum Ende der Sperre").toBe(429);
    expect(richtig.einladung).toBeUndefined();
  });

  it("A2-4: ohne Sitzung 401 und Demo-Leitung 403 — je 12×; beides sperrt die echte Leitung des Raums nicht", async () => {
    const raum = "abn-a2-demo";
    await raumAnlegen(raum);
    const leitung = await sitzung(raum, "leitung", "l1");
    const demo = await sitzung(raum, "leitung", "l1", { demo: true });
    for (let i = 0; i < 12; i++) {
      expect((await einladen(null, { personId: "z1" })).status).toBe(401);
      expect((await einladen(`gefaelscht-${i}`, { personId: "z1" })).status).toBe(401);
      expect((await einladen(demo.token, { personId: "z1" })).status).toBe(403);
    }
    const e = await einladen(leitung.token, { personId: "z2" });
    expect(e.status, e.roh).toBe(200);
  });

  it("A2-6 Vorbremse: eine Rolle ohne Rollenvergabe bekommt nach 120 Aufrufen in 60 s 429 (schreiben je Person) — nur sie, die Leitung bleibt frei (Review #534, H1)", async () => {
    const raum = "abn-a2-vorbremse";
    await raumAnlegen(raum);
    const leitung = await sitzung(raum, "leitung", "l1");
    const s = await sitzung(raum, "mitarbeiter", "m1");
    /* Uhr je Aufruf auf denselben 60-s-Abschnitt zurückstellen: neuesFenster() steht 1 s nach einem 600-s-Beginn,
       also auch nach einem 60-s-Beginn. So liegen alle 121 Aufrufe sicher in einem Fenster der Art schreiben. */
    const t0 = Date.now();
    const st = [];
    for (let i = 0; i < 121; i++) {
      vi.setSystemTime(t0 + i * 10);
      st.push((await einladen(s.token, { personId: "z1" })).status);
    }
    expect(st.slice(0, 120).every((x) => x === 403), "die ersten 120 sind Rollenabsagen").toBe(true);
    expect(st[120], "Aufruf 121: Vorbremse schreiben je Person").toBe(429);
    vi.setSystemTime(t0 + 2000);
    const e = await einladen(leitung.token, { personId: "z1" });
    expect(e.status, `Leitung frei: ${e.roh}`).toBe(200);
  });

});

describe("R-A2-1 behoben: Leitungen anderer Betriebe sperren weder Einladen noch Zurückziehen noch Betreiberwege", () => {
  /* einladungen.mjs wartet 400 ms je falschem Nachweis; hier geht es um Zähler und Sperren (über 300 falsche Nachweise
     nacheinander). Die übrigen Blöcke (gleichzeitige Anfragen, Anmeldeflut) laufen mit der echten Dauer. */
  let verzoegerung;
  beforeAll(() => { verzoegerung = rateverzoegerungVerkuerzen(400); });
  afterAll(() => {
    verzoegerung.ende();
    expect(verzoegerung.anzahl, "die Verzögerung je falschem Nachweis (400 ms) wurde angefordert").toBeGreaterThan(0);
  });
  /** Vier Räume mit je einer Leitung; `alt`: Anmeldung älter als fünf Minuten (Ausstellen verlangt dann einen Nachweis). */
  async function vierLeitungen(praefix) {
    const l = [];
    for (let r = 1; r <= 4; r++) {
      const raum = `${praefix}-${r}`;
      await raumAnlegen(raum);
      l.push(await sitzung(raum, "leitung", "l1"));
    }
    return l;
  }
  /** Opfer: Leitung eines fünften Betriebs (eine ältere und eine junge Sitzung) und der Betreiber. */
  async function opfer(raum, betreiberRaum) {
    await raumAnlegen(raum);
    const alt = await sitzung(raum, "leitung", "l1");
    const betreiber = await sitzung(betreiberRaum, "betreiber", null);
    return { alt, betreiber };
  }
  const nachweis = (s) => ({ zugangscode: s.code });

  it("A2-5a: vier Leitungen laden je 12× ein (junge Anmeldung) und ziehen je 12× zurück → fremde Leitung lädt ein (mit und ohne Nachweis) und zieht zurück, der Betreiber zieht zurück", async () => {
    const leit = await vierLeitungen("abn-r1-a");
    const o = await opfer("abn-r1-a-opfer", "abn-r1-a-betreiber");
    for (const s of leit) {
      const st = [];
      for (let i = 1; i <= 12; i++) st.push((await einladen(s.token, { personId: `z${i}` })).status);
      /* Je Raum unverändert: zehn Einladungen, dann die eigene Sperre (R-A2-2, nicht Gegenstand dieses Pakets). */
      expect(st).toEqual([...Array(10).fill(200), 429, 429]);
      const zs = [];
      for (let i = 0; i < 12; i++) zs.push((await zurueckziehen(s.token)).status);
      /* Zurückziehen je Betrieb: 10 frei, dann die eigene Sperre — Zahlen wie `zugaenge`. */
      expect(zs.slice(0, 10).every((x) => x !== 429), JSON.stringify(zs)).toBe(true);
      expect(zs.slice(10)).toEqual([429, 429]);
    }
    /* Ältere Sitzung des Opfers: Ausstellen nur mit Nachweis. */
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    const mit = await einladen(o.alt.token, { personId: "z1", bestaetigung: nachweis(o.alt) });
    expect(mit.status, `fremde Leitung mit Nachweis: ${mit.roh}`).toBe(200);
    const jung = await sitzung("abn-r1-a-opfer", "leitung", "l1");
    const ohne = await einladen(jung.token, { personId: "z2" });
    expect(ohne.status, `fremde Leitung, junge Anmeldung: ${ohne.roh}`).toBe(200);
    const z = await zurueckziehen(jung.token);
    expect(z.status, `fremde Leitung zieht zurück: ${z.roh}`).not.toBe(429);
    const zb = await zurueckziehen(o.betreiber.token);
    expect(zb.status, `Betreiber zieht zurück: ${zb.roh}`).not.toBe(429);
  });

  it("A2-5b: vier Leitungen stellen je 10 Einladungen mit RICHTIGEM Nachweis aus → gelungene Nachweise füllen die Rategrenze nicht; fremde Leitung mit Nachweis 200", async () => {
    const leit = await vierLeitungen("abn-r1-b");
    const o = await opfer("abn-r1-b-opfer", "abn-r1-b-betreiber");
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    for (const s of leit) {
      const st = [];
      for (let i = 1; i <= 10; i++) st.push((await einladen(s.token, { personId: `z${i}`, bestaetigung: nachweis(s) })).status);
      expect(st).toEqual(Array(10).fill(200));
    }
    const mit = await einladen(o.alt.token, { personId: "z1", bestaetigung: nachweis(o.alt) });
    expect(mit.status, `fremde Leitung mit Nachweis: ${mit.roh}`).toBe(200);
    expect((await zurueckziehen(o.betreiber.token)).status).not.toBe(429);
  });

  it("A2-5e: Rückfragen ohne Nachweis und Nachweise, die an der eigenen Raumsperre abprallen, zählen nicht in der Rategrenze — fremde Leitung mit Nachweis 200", async () => {
    const leit = await vierLeitungen("abn-r1-e");
    const o = await opfer("abn-r1-e-opfer", "abn-r1-e-betreiber");
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    for (const s of leit) {
      const st = [];
      for (let i = 0; i < 10; i++) st.push((await einladen(s.token, { personId: "z1" })).status);
      expect(st, "Rückfragen (Nachweis fehlt)").toEqual(Array(10).fill(403));
      const gesperrt = [];
      for (let i = 0; i < 10; i++) {
        gesperrt.push((await einladen(s.token, { personId: "z1",
          bestaetigung: { zugangscode: `FALS-SPXX-${String(i).padStart(4, "0")}` } })).status);
      }
      expect(gesperrt, "eigene Raumsperre: nicht verglichen").toEqual(Array(10).fill(429));
    }
    const mit = await einladen(o.alt.token, { personId: "z1", bestaetigung: nachweis(o.alt) });
    expect(mit.status, `fremde Leitung mit Nachweis: ${mit.roh}`).toBe(200);
  });

  it("A2-5c Rest (Ist, festgehalten): vier Leitungen schicken je 10 FALSCHE Nachweise → nur das Ausstellen MIT Nachweis wartet installationsweit (≤ 600 s); ohne Nachweis, Zurückziehen und Betreiber frei", async () => {
    const leit = await vierLeitungen("abn-r1-c");
    const o = await opfer("abn-r1-c-opfer", "abn-r1-c-betreiber");
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    for (const s of leit) {
      const st = [];
      for (let i = 0; i < 10; i++) {
        st.push((await einladen(s.token, { personId: "z1",
          bestaetigung: { zugangscode: `FALS-CHXX-${String(i).padStart(4, "0")}` } })).status);
      }
      expect(st).toEqual(Array(10).fill(403));
    }
    const mit = await einladen(o.alt.token, { personId: "z1", bestaetigung: nachweis(o.alt) });
    expect(mit.status, "Rategrenze für Nachweise (40/600 s) voll — Restrisiko, Bewertung §3.5").toBe(429);
    expect(Number(mit.retryAfter)).toBeLessThanOrEqual(600);
    /* Das Opfer versucht es während der Wartezeit noch zehnmal: Das darf seinen eigenen Raumzähler nicht füllen. */
    for (let i = 0; i < 10; i++) expect((await einladen(o.alt.token, { personId: "z1", bestaetigung: nachweis(o.alt) })).status).toBe(429);
    const jung = await sitzung("abn-r1-c-opfer", "leitung", "l1");
    const ohne = await einladen(jung.token, { personId: "z2" });
    expect(ohne.status, `ohne Nachweis (junge Anmeldung) frei: ${ohne.roh}`).toBe(200);
    expect((await zurueckziehen(jung.token)).status).not.toBe(429);
    expect((await zurueckziehen(o.betreiber.token)).status).not.toBe(429);
    /* Die Wartezeit hat den Raumzähler des Opfers nicht verbraucht: Nach dem Fenster stellt die ältere Sitzung aus. */
    neuesFenster();
    const danach = await einladen(o.alt.token, { personId: "z3", bestaetigung: nachweis(o.alt) });
    expect(danach.status, danach.roh).toBe(200);
  });

  it("A2-5i Schalter CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT=true: vier Leitungen mit je 10 falschen Nachweisen füllen keine installationsweite Grenze — fremde Leitung mit Nachweis 200; der Rateschutz je Raum bleibt (ab der 11. Anfrage wartet auch der richtige Nachweis)", async () => {
    process.env.CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT = "true";
    try {
      const leit = await vierLeitungen("abn-r1-i");
      const o = await opfer("abn-r1-i-opfer", "abn-r1-i-betreiber");
      vi.setSystemTime(Date.now() + 6 * 60 * 1000);
      for (const s of leit) {
        const st = [];
        for (let i = 0; i < 10; i++) {
          st.push((await einladen(s.token, { personId: "z1",
            bestaetigung: { zugangscode: `FALS-CHXX-${String(i).padStart(4, "0")}` } })).status);
        }
        expect(st).toEqual(Array(10).fill(403));
        /* Je Raum unverändert: der 11. Aufruf löst die Sperre aus, auch der richtige Nachweis wartet (1800 s). */
        expect((await einladen(s.token, { personId: "z1", bestaetigung: { zugangscode: "FALS-CHXX-9999" } })).status).toBe(429);
        const richtig = await einladen(s.token, { personId: "z1", bestaetigung: nachweis(s) });
        expect(richtig.status).toBe(429);
        expect(Number(richtig.retryAfter)).toBeGreaterThan(1700);
      }
      const mit = await einladen(o.alt.token, { personId: "z1", bestaetigung: nachweis(o.alt) });
      expect(mit.status, `fremde Leitung bleibt frei: ${mit.roh}`).toBe(200);
      /* Der Schalter gilt nur bei genau `true`: "TRUE" und "1" lassen die Gesamtgrenze wirken (Gegenprobe unten). */
    } finally { delete process.env.CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT; }
  });

  it("A2-5j Schalter nur bei genau `true`: \"TRUE\", \"1\", \"ja\" und leer lassen die Gesamtgrenze für Nachweise wirken (Vorgabe aus)", async () => {
    for (const wert of ["TRUE", "1", "ja", "", " true"]) {
      neuesFenster();
      process.env.CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT = wert;
      try {
        const tag = `abn-r1-j${nr}`;
        const leit = await vierLeitungen(tag);
        const o = await opfer(`${tag}-opfer`, `${tag}-betreiber`);
        vi.setSystemTime(Date.now() + 6 * 60 * 1000);
        for (const s of leit) {
          for (let i = 0; i < 10; i++)
            await einladen(s.token, { personId: "z1", bestaetigung: { zugangscode: `FALS-CHXX-${String(i).padStart(4, "0")}` } });
        }
        const mit = await einladen(o.alt.token, { personId: "z1", bestaetigung: nachweis(o.alt) });
        expect(mit.status, `Wert „${wert}“ darf den Schalter nicht einschalten`).toBe(429);
      } finally { delete process.env.CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT; }
    }
  });

  it("A2-5d: Zurückziehen zählt je Betrieb — die Sperre einer Leitung trifft eine andere nicht; Einladen und Zurückziehen teilen keinen Zähler mehr", async () => {
    const [a, b] = await vierLeitungen("abn-r1-d");
    const za = [];
    for (let i = 0; i < 11; i++) za.push((await zurueckziehen(a.token)).status);
    expect(za[10]).toBe(429);
    expect((await zurueckziehen(b.token)).status).not.toBe(429);
    /* Eigene Sperre beim Zurückziehen sperrt das eigene Einladen nicht (vorher derselbe Raumzähler `zugaenge`). */
    expect((await einladen(a.token, { personId: "z1" })).status).toBe(200);
  });

  it("A2-5g: eine Abweisung im Sperrpfad nimmt nur IHRE Gesamtvermerke zurück — die von anderen gefüllte Rategrenze bleibt voll (Delta-Review #536, Mutant c)", async () => {
    const leit = await vierLeitungen("abn-r1-g");
    await raumAnlegen("abn-r1-g-fuenf");
    const fuenf = await sitzung("abn-r1-g-fuenf", "leitung", "l1");
    await raumAnlegen("abn-r1-g-opfer");
    const opferL = await sitzung("abn-r1-g-opfer", "leitung", "l1");
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    /* Raum 5: zehn Einladungen mit RICHTIGEM Nachweis — Raumzähler `einladung-nachweis` voll, Gesamtgrenze leer. */
    for (let i = 1; i <= 10; i++) expect((await einladen(fuenf.token, { personId: `z${i}`, bestaetigung: nachweis(fuenf) })).status).toBe(200);
    const falsch = (s, i) => einladen(s.token, { personId: "z1", bestaetigung: { zugangscode: `FALS-GXXX-${String(i).padStart(4, "0")}` } });
    /* Drei Räume je 10, der vierte 9 falsche Nachweise: 39 Gesamtvermerke. */
    for (const [n, s] of leit.entries()) for (let i = 0; i < (n === 3 ? 9 : 10); i++) expect((await falsch(s, i)).status).toBe(403);
    /* Raum 5, Aufruf 11 mit Nachweis: Abweisung im Sperrpfad von `einladung-nachweis` (nimmt nur den eigenen Vermerk zurück). */
    expect((await einladen(fuenf.token, { personId: "z11", bestaetigung: nachweis(fuenf) })).status).toBe(429);
    /* Der 40. Fehlversuch füllt die Rategrenze. */
    expect((await falsch(leit[3], 9)).status).toBe(403);
    const mit = await einladen(opferL.token, { personId: "z1", bestaetigung: nachweis(opferL) });
    expect(mit.status, `Rategrenze bleibt voll: ${mit.roh}`).toBe(429);
  });

  it("A2-5h: der Raumzähler `einladung-nachweis` für sich — weder eine Abweisung noch ein richtiger Nachweis setzt ihn zurück (Delta-Review #536, Mutanten d/d2)", async () => {
    await raumAnlegen("abn-r1-h-a");
    await raumAnlegen("abn-r1-h-b");
    const a = await sitzung("abn-r1-h-a", "leitung", "l1");
    const b = await sitzung("abn-r1-h-b", "leitung", "l1");
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    const falsch = (s, i) => einladen(s.token, { personId: "z1", bestaetigung: { zugangscode: `FALS-HXXX-${String(i).padStart(4, "0")}` } });
    /* Direkt am Zähler prüfen, damit der zweite Zähler `einladung` die Eigenschaft nicht verdeckt. */
    const raumZaehler = (raum) => SCH.bremse("einladung-nachweis", SCH.kennung(null, { bestand: raum }));
    /* d2: 9 falsche + 1 richtiger Nachweis = 10 gezählte Versuche; der richtige entlastet den Raumzähler NICHT. */
    for (let i = 0; i < 9; i++) expect((await falsch(a, i)).status).toBe(403);
    expect((await einladen(a.token, { personId: "z2", bestaetigung: nachweis(a) })).status).toBe(200);
    const za = await raumZaehler("abn-r1-h-a");
    expect(za.frei, `11. Versuch am Raumzähler A: ${JSON.stringify(za)}`).toBe(false);
    /* d: 10 falsche, der 11. wird an `einladung-nachweis` abgewiesen; Sperre und Zähler bleiben bestehen. */
    for (let i = 0; i < 10; i++) expect((await falsch(b, i)).status).toBe(403);
    const elf = await falsch(b, 10);
    expect(elf.status).toBe(429);
    expect(Number(elf.retryAfter)).toBeGreaterThan(1700);
    const zb = await raumZaehler("abn-r1-h-b");
    expect(zb.frei, `Raumzähler B nach der Abweisung: ${JSON.stringify(zb)}`).toBe(false);
    expect(zb.grund).toBe("gesperrt");
  });

  it("A2-5f: zwei Betriebe in EINEM Raum — Zurückziehen zählt je Betrieb, Ausstellen je Raum (Review #536, Mutanten f/h)", async () => {
    const raum = "abn-r1-f-zwei";
    const betrieb = (m) => ({ id: m, name: `Betrieb ${m}`, status: "aktiv", tarif: "pro", einheiten: [{ id: "e1" }],
      standorte: [], dienstarten: [{ id: "F", name: "F" }],
      personen: [person("l1", "leitung"), ...Array.from({ length: 12 }, (_, i) => person(`z${i + 1}`, "mitarbeiter"))],
      abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] });
    await B.bestandSchreiben(laden(), raum, { version: 9, stand: 1, session: null,
      mandanten: [betrieb("m-f-a"), betrieb("m-f-b")] }, { durch: "Pruefung" });
    const anmeldenAls = async (mandantId, nr) => {
      const code = await codeAnlegen(raum, "leitung", "l1", { mandantId, betrieb: nr });
      const a = await anmelden(code);
      expect(a.status, a.roh).toBe(200);
      return { token: a.token, code };
    };
    const a = await anmeldenAls("m-f-a", 0);
    const b = await anmeldenAls("m-f-b", 1);
    /* Zurückziehen je Betrieb: Die Sperre von A trifft B im selben Raum nicht. */
    const za = [];
    for (let i = 0; i < 11; i++) za.push((await zurueckziehen(a.token)).status);
    expect(za[10]).toBe(429);
    const zb = await zurueckziehen(b.token);
    expect(zb.status, `B zieht zurück: ${zb.roh}`).not.toBe(429);
    /* Ausstellen je Raum (Rateschutz wie vorher): Zehn Aufrufe von A verbrauchen auch das Kontingent von B. */
    const ea = [];
    for (let i = 1; i <= 10; i++) ea.push((await einladen(a.token, { personId: `z${i}` })).status);
    expect(ea, JSON.stringify(ea)).toEqual(Array(10).fill(200));
    const eb = await einladen(b.token, { personId: "z1" });
    expect(eb.status, `B im selben Raum: ${eb.roh}`).toBe(429);
  });
});

describe("R-A2-1: gleichzeitige Anfragen (Review #536, Proben G1–G3)", () => {
  const parallel = (n, f) => Promise.all(Array.from({ length: n }, (_, i) => f(i)));

  it("G3: EINE Leitung schickt 60 Einladungen und 60 Rückzüge gleichzeitig → fremde Leitung lädt ein und zieht zurück, Betreiber zieht zurück (vorher alle 429)", async () => {
    await raumAnlegen("abn-g3-angreifer");
    await raumAnlegen("abn-g3-opfer");
    const t = await sitzung("abn-g3-angreifer", "leitung", "l1");
    const o = await sitzung("abn-g3-opfer", "leitung", "l1");
    const betreiber = await sitzung("abn-g3-betreiber", "betreiber", null);
    await parallel(60, (i) => einladen(t.token, { personId: `z${(i % 30) + 1}` }));
    await parallel(60, () => zurueckziehen(t.token));
    const e = await einladen(o.token, { personId: "z1" });
    expect(e.status, `fremde Leitung lädt ein: ${e.roh}`).toBe(200);
    expect((await zurueckziehen(o.token)).status, "fremde Leitung zieht zurück").not.toBe(429);
    expect((await zurueckziehen(betreiber.token)).status, "Betreiber zieht zurück").not.toBe(429);
  });

  it("G1: EINE Leitung schickt 60 falsche Nachweise gleichzeitig → keiner wird ausgestellt; die Leitung eines anderen Raums stellt mit richtigem Nachweis aus", async () => {
    await raumAnlegen("abn-g1-angreifer");
    await raumAnlegen("abn-g1-opfer");
    const t = await sitzung("abn-g1-angreifer", "leitung", "l1");
    const o = await sitzung("abn-g1-opfer", "leitung", "l1");
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    const st = await parallel(60, (i) => einladen(t.token, { personId: "z1",
      bestaetigung: { zugangscode: `FALS-PARX-${String(i).padStart(4, "0")}` } }));
    expect(st.some((x) => x.status === 200 || x.einladung), "kein falscher Nachweis stellt aus").toBe(false);
    const mit = await einladen(o.token, { personId: "z1", bestaetigung: { zugangscode: o.code } });
    expect(mit.status, `anderer Raum mit richtigem Nachweis: ${mit.roh}`).toBe(200);
  });

  it("G2: kein Freikaufen — richtige und falsche Nachweise im Wechsel: höchstens 10 Versuche je Fenster werden verglichen", async () => {
    await raumAnlegen("abn-g2");
    const l = await sitzung("abn-g2", "leitung", "l1");
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    const st = [];
    for (let i = 0; i < 30; i++) {
      const bestaetigung = { zugangscode: i % 2 === 0 ? l.code : `FALS-WECH-${String(i).padStart(4, "0")}` };
      st.push((await einladen(l.token, { personId: `z${(i % 30) + 1}`, bestaetigung })).status);
    }
    expect(st.filter((x) => x !== 429).length, JSON.stringify(st)).toBeLessThanOrEqual(10);
    expect(st.slice(10).every((x) => x === 429), JSON.stringify(st)).toBe(true);
  });

  it("G4: sechs Leitungen schicken je 12 falsche Nachweise GLEICHZEITIG → installationsweit höchstens 40 verglichen (Rategrenze), je Raum höchstens 10; keiner stellt aus", async () => {
    const t = [];
    for (let r = 1; r <= 6; r++) {
      await raumAnlegen(`abn-g4-${r}`);
      t.push(await sitzung(`abn-g4-${r}`, "leitung", "l1"));
    }
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    const st = await parallel(72, (i) => einladen(t[i % 6].token, { personId: "z1",
      bestaetigung: { zugangscode: `FALS-G4-${String(i).padStart(4, "0")}` } }));
    expect(st.some((x) => x.status === 200 || x.einladung)).toBe(false);
    const verglichen = st.filter((x) => x.status !== 429);
    expect(verglichen.every((x) => x.status === 403), JSON.stringify(st.map((x) => x.status))).toBe(true);
    for (let r = 0; r < 6; r++)
      expect(st.filter((x, i) => i % 6 === r && x.status !== 429).length, `Raum ${r + 1}`).toBeLessThanOrEqual(10);
    expect(verglichen.length, "Rategrenze einladung-nachweis:gesamt (40) auch gleichzeitig").toBeLessThanOrEqual(40);
  });
});

describe("ABN-S2: Anmeldeflut aus vielen Herkünften (vorbestehend) — Ist-Verhalten und Grenzen des Angriffs", () => {
  /** Je Herkunft `n` falsche Codes, nacheinander; die Herkünfte parallel in Gruppen zu 50. */
  async function flut(herkuenfte, n) {
    const st = [];
    for (let g = 0; g < herkuenfte.length; g += 50) {
      const teil = await Promise.all(herkuenfte.slice(g, g + 50).map(async (ip) => {
        const r = [];
        for (let i = 0; i < n; i++) {
          const a = await anmelden(`FLUT-${String(nr).padStart(4, "0")}-${String(i).padStart(4, "0")}`, ip);
          r.push({ status: a.status, token: a.token, roh: a.roh });
        }
        return r;
      }));
      for (const t of teil) st.push(...t);
    }
    return st;
  }
  const ips = (anzahl, netz) => Array.from({ length: anzahl }, (_, i) => `10.${netz}.${Math.floor(i / 250)}.${(i % 250) + 1}`);

  it("S2-1: eine einzelne Herkunft (80 Fehlversuche) sperrt nur sich selbst — Betreiber und Leitung melden sich von anderswo an", async () => {
    const raum = "abn-s2-eins";
    await raumAnlegen(raum);
    const codeB = await codeAnlegen("abn-s2-betreiber-1", "betreiber", null);
    const codeL = await codeAnlegen(raum, "leitung", "l1");
    const st = await flut(["10.77.0.1"], 80);
    expect(st.filter((x) => x.status === 401).length, "8 freie Fehlversuche").toBe(8);
    expect(st.every((x) => x.status === 401 || x.status === 429)).toBe(true);
    expect(st.some((x) => x.token)).toBe(false);
    expect((await anmelden(codeB)).status).toBe(200);
    expect((await anmelden(codeL)).status).toBe(200);
  });

  it("S2-d1: Alarm-Prüfung „anmeldebremse“ — ohne Schalter (auch „1“, „TRUE“) gibt es sie nicht, auch während der Flut", async () => {
    await flut(Array.from({ length: 60 }, frischeIp), 9); // 60 × 8 > 400: sicher über der Gesamtgrenze
    for (const wert of ["", "1", "TRUE"]) {
      vi.stubEnv("CENTRIC_ALARM_ANMELDEBREMSE", wert);
      const z = await GESUND.zustand({ frisch: true });
      expect(Object.keys(z.pruefungen), wert).not.toContain("anmeldebremse");
    }
    vi.unstubAllEnvs();
  });

  it("S2-d2: mit Schalter — Flut über die Gesamtgrenze → Warnung (nie kritisch), Alarm nennt nur die Prüfung; nach 15 min wieder ok", async () => {
    vi.stubEnv("CENTRIC_ALARM_ANMELDEBREMSE", "true");
    expect((await GESUND.zustand({ frisch: true })).pruefungen.anmeldebremse.stufe).toBe("ok");
    await flut(Array.from({ length: 60 }, frischeIp), 9); // 60 × 8 > 400: sicher über der Gesamtgrenze
    const z = await GESUND.zustand({ frisch: true });
    expect(z.pruefungen.anmeldebremse).toMatchObject({ stufe: "warnung", fensterMinuten: 15 });
    expect(z.pruefungen.anmeldebremse.abweisungenGesamt).toBeGreaterThanOrEqual(1);
    const gesendet = [];
    const geber = GESUND.alarmGeber({ entprellungMs: 0, wiederholungMs: 3600000, senden: async (n) => gesendet.push(n) });
    await geber.beobachten({ stufe: "warnung", pruefungen: { anmeldebremse: z.pruefungen.anmeldebremse } });
    expect(gesendet.map((n) => [n.art, n.stufe, n.betroffen])).toEqual([["alarm", "warnung", ["anmeldebremse"]]]);
    vi.setSystemTime(Date.now() + 15 * 60 * 1000 + 1000);
    expect((await GESUND.zustand({ frisch: true })).pruefungen.anmeldebremse.stufe).toBe("ok");
    vi.unstubAllEnvs();
  });

  it("S2-d3: mit Schalter — Abweisungen nur je Herkunft (eine Person, viele Fehlversuche) lösen nichts aus", async () => {
    vi.stubEnv("CENTRIC_ALARM_ANMELDEBREMSE", "true");
    const st = await flut([frischeIp()], 12);
    expect(st.some((x) => x.status === 429)).toBe(true);
    expect((await GESUND.zustand({ frisch: true })).pruefungen.anmeldebremse.stufe).toBe("ok");
    vi.unstubAllEnvs();
  });

  it("S2-2 Stufe 1 (Befund S-2): 45 Herkünfte × 9 falsche Codes → Betreiber-Neuanmeldung 200 (ABN-S2-a) und Einlösen 200 (ABN-S2-b, eigene Art), Leitung mit gültigem Code und bestehende Sitzungen frei; Gegenprobe: falscher Code 429; kein Zugang, kein Orakel", async () => {
    const raum = "abn-s2-stufe1";
    await raumAnlegen(raum);
    const codeB = await codeAnlegen("abn-s2-betreiber-2", "betreiber", null);
    const leitung = await sitzung(raum, "leitung", "l1");
    const einl = await einladen(leitung.token, { personId: "z1" });
    expect(einl.status, einl.roh).toBe(200);

    const st = await flut(ips(45, 81), 9);
    expect(st.length).toBe(405);
    expect(st.some((x) => x.token), "kein Fehlversuch erzeugt eine Sitzung").toBe(false);
    expect(st.every((x) => x.status === 401 || x.status === 429)).toBe(true);
    /* Kein Orakel: Alle 401-Antworten sagen dasselbe (ohne den Resthinweis, der nur von der Zählung abhängt). */
    const texte = new Set(st.filter((x) => x.status === 401).map((x) => JSON.parse(x.roh).fehler));
    expect([...texte]).toEqual(["Unbekannter Zugangscode."]);

    /* ABN-S2-a (umgekehrt, vorher 429): Der gültige Betreibercode zählt nur je Herkunft, nicht in anmelden:gesamt. */
    const b = await anmelden(codeB);
    expect(b.status, `ABN-S2-a: Betreiber-Neuanmeldung trotz anmelden:gesamt voll: ${b.roh}`).toBe(200);
    expect(b.token).toBeTruthy();
    const fremd = await anmelden("FALS-NACH-FLUT");
    expect(fremd.status, "Gegenprobe: ein falscher Code von einer frischen Herkunft wartet (anmelden:gesamt voll)").toBe(429);
    /* S2-d (Auflage Pilot Form I): Der Alarm des Betreibers sucht in der Spur nach „anmelden · gebremst (gesamt)“.
       Der Schlüssel muss über den echten Weg entstehen, sonst bliebe die Auflage ein stiller Leerlauf. */
    const spur = await SCH.spurLesen(1);
    const alarm = spur.filter((z) => z.art === "anmelden" && z.ausgang === "gebremst" && /\(gesamt\)$/.test(z.zusatz || ""));
    expect(alarm.length, "Alarmschlüssel „anmelden · gebremst (gesamt)“ steht in der Spur").toBeGreaterThan(0);
    expect(alarm[0].zusatz).toBe("ungewöhnlich hohes Aufkommen (gesamt)");
    expect(JSON.stringify(alarm), "kein Zugangscode und keine Herkunft in der Alarmzeile").not.toMatch(/FLUT-|10\.8\d\./);
    /* ABN-S2-b (umgekehrt, vorher 429): Das Einlösen zählt in `einladung-annehmen`, die Anmeldeflut füllt es nicht. */
    const ein = await anfrage(einladung, "/api/einladung/annehmen", { rumpf: { einladung: einl.einladung } });
    expect(ein.status, `ABN-S2-b: Einlösen trotz Anmeldeflut frei: ${ein.roh}`).toBe(200);
    expect(ein.zugangscode, "Einlösen liefert den persönlichen Zugangscode").toBeTruthy();
    const l = await anmelden(leitung.code);
    expect(l.status, "SI-P7: ein gültiger Leitungscode kommt in Stufe 1 durch").toBe(200);
    expect(await lesenGet(leitung.token), "bestehende Sitzung liest weiter").toBe(200);

    /* Fensterende: die Betreiber-Neuanmeldung ist wieder frei. */
    neuesFenster();
    expect((await anmelden(codeB)).status).toBe(200);
  });

  it("S2-3 Stufe 2 (Befund S-2, Ist): ab etwa 134 Herkünften (Dienst-Deckel 1200 Sperrversuche) wartet auch die Leitung mit gültigem Code; bestehende Sitzungen bleiben frei", async () => {
    const raum = "abn-s2-stufe2";
    await raumAnlegen(raum);
    const leitung = await sitzung(raum, "leitung", "l1");
    /* Stufe 2 braucht beides: Dienst-Deckel gerissen (sonst SI-P7-Durchlass) UND anmelden:gesamt voll (sonst lässt
       die Bremse den gültigen Code durch). Laufzeit: 90 Herkünfte tragen ihre je 9 Sperrversuche direkt bei (wie
       anmeldesperre.test.js, „Dienst-Deckel exakt“), zusammen 810. Dann 45 Herkünfte über HTTP, je 8 Fehlversuche
       + 9 abgewiesene: 405 in anmelden:gesamt (≥ 400) und 405 weitere Sperrversuche (1215 > 1200). */
    for (let q = 0; q < 90; q++) for (let i = 0; i < 9; i++) SCH.sperrversuchZaehlen(`a:vorab-${q}`, 300);
    expect(SCH.gueltigeDurchlassen("a:unbeteiligt"), "810: Deckel noch nicht gerissen").toBe(true);
    expect((await anmelden(leitung.code)).status, "vor der Flut: gültiger Leitungscode frei").toBe(200);
    const st = await flut(ips(45, 82), 17);
    expect(st.some((x) => x.token)).toBe(false);
    expect(SCH.gueltigeDurchlassen("a:unbeteiligt"), "Dienst-Deckel gerissen").toBe(false);
    const l = await anmelden(leitung.code);
    expect(l.status, "Befund S-2 Stufe 2: auch der gültige Leitungscode wartet").toBe(429);
    expect(await lesenGet(leitung.token), "bestehende Sitzung liest weiter").toBe(200);
    /* ABN-S2-b: auch in Stufe 2 bleibt das Einlösen frei (eigene Art, kein Dienst-Deckel, kein `anmelden:gesamt`). */
    const einl = await einladen(leitung.token, { personId: "z1" });
    expect(einl.status, einl.roh).toBe(200);
    const ein = await anfrage(einladung, "/api/einladung/annehmen", { rumpf: { einladung: einl.einladung } });
    expect(ein.status, `ABN-S2-b Stufe 2: Einlösen frei: ${ein.roh}`).toBe(200);
    /* ABN-S2-a Rest (Ist, festgehalten, Bewertung §4.7): Ist der Dienst-Deckel gerissen, nimmt auch der gültige
       Betreibercode den vollen Weg (kein Ratekanal bei verteiltem Raten) und wartet bis Fensterende. */
    const codeB = await codeAnlegen("abn-s2-betreiber-3", "betreiber", null);
    expect((await anmelden(codeB)).status, "ABN-S2-a Rest: Betreiber in Stufe 2").toBe(429);
    neuesFenster();
    expect((await anmelden(leitung.code)).status).toBe(200);
  });

  /* ---------------- ABN-S2-a: Betreiberzugang vom Fremdverkehr getrennt (Bewertung §4.7) ---------------- */
  const raten = (ip, n, praefix) => (async () => {
    const r = [];
    for (let i = 0; i < n; i++) r.push((await anmelden(`${praefix}-${String(i).padStart(4, "0")}`, ip)).status);
    return r;
  })();

  it("S2-a1 kein Ratekanal: anmelden:gesamt voll, eine Herkunft rät weiter — nach mehr als 8 abgewiesenen Anfragen wartet auch der gültige Betreibercode dieser Herkunft (harte Sperre wie SI-P7); andere Herkünfte frei", async () => {
    const codeB = await codeAnlegen("abn-s2a-betreiber-1", "betreiber", null);
    const st = await flut(ips(45, 86), 9);
    expect(st.some((x) => x.token)).toBe(false);
    const ip = "10.87.0.1";
    /* Gesamtgrenze voll: Diese Fehlversuche weist die Gesamtgrenze ab, bevor die Herkunft zählt — gezählt werden sie
       als Sperrversuche (sperrversuchZaehlen). Bis 8 gilt die Trennung noch: Der gültige Code kommt durch. */
    expect(await raten(ip, 8, "FALS-RATA")).toEqual(Array(8).fill(429));
    const vorher = await anmelden(codeB, ip);
    expect(vorher.status, `8 Sperrversuche: noch getrennt: ${vorher.roh}`).toBe(200);
    /* Der 9. abgewiesene Versuch macht die Herkunft hart gesperrt: Ab jetzt sieht diese Herkunft für den gültigen
       Betreibercode dieselbe Antwort wie für jeden falschen — ein Treffer verrät sich nicht. */
    expect(await raten(ip, 1, "FALS-RATB")).toEqual([429]);
    const danach = await anmelden(codeB, ip);
    expect(danach.status, "harte Sperre: gültiger Betreibercode wartet wie ein Fehlversuch").toBe(429);
    expect(danach.token).toBeUndefined();
    expect(danach.roh, "dieselbe Antwortform wie ein abgewiesener Fehlversuch").toMatch(/zu viele Anfragen/);
    const anders = await anmelden(codeB, "10.87.0.2");
    expect(anders.status, `andere Herkunft: ${anders.roh}`).toBe(200);
  });

  it("S2-a2 Herkunft bleibt Pflicht: 9 eigene Fehlversuche einer Herkunft sperren auch den gültigen Betreibercode dieser Herkunft (ohne Flut)", async () => {
    const codeB = await codeAnlegen("abn-s2a-betreiber-2", "betreiber", null);
    const ip = "10.88.0.1";
    expect(await raten(ip, 9, "FALS-HERK")).toEqual([...Array(8).fill(401), 429]);
    const b = await anmelden(codeB, ip);
    expect(b.status, "Sperre der Herkunft gilt auch für den Betreibercode").toBe(429);
    expect(b.token).toBeUndefined();
    expect((await anmelden(codeB, "10.88.0.2")).status).toBe(200);
    /* Der Betreibercode zählt selbst je Herkunft mit: nach 8 Fehlversuchen ist er der 9. Versuch und löst die Sperre aus
       (wie vorher). Ohne Herkunftszählung käme er durch (Mutant „Herkunft übersprungen“). */
    const ip2 = "10.88.0.3";
    expect(await raten(ip2, 8, "FALS-HERZ")).toEqual(Array(8).fill(401));
    const neunter = await anmelden(codeB, ip2);
    expect(neunter.status, "der gültige Betreibercode ist der 9. gezählte Versuch dieser Herkunft").toBe(429);
    expect(neunter.token).toBeUndefined();
  });

  it("S2-a3 Zielgrenze: 40 Versuche mit einem gesperrten Code desselben Betreiberraums füllen anmelden:ziel — der gültige Betreibercode kommt durch, der gesperrte wartet", async () => {
    const raum = "abn-s2a-ziel";
    const codeB = await codeAnlegen(raum, "betreiber", null);
    const alt = "PRUF-ALTB-ABNS";
    await kontoSchreiben(laden(), ablageSchluessel(alt), { name: "Pruefung", bestand: raum, rolle: "betreiber", person: null,
      betrieb: 0, mandantId: null, gesperrt: true, angelegt: "2026-01-01T00:00:00.000Z" });
    const st = [];
    for (let q = 0; q < 5; q++) st.push(...await (async () => {
      const r = [];
      for (let i = 0; i < 8; i++) r.push((await anmelden(alt, `10.89.0.${q + 1}`)).status);
      return r;
    })());
    expect(st, "gesperrter Code: 40 × 403").toEqual(Array(40).fill(403));
    const g = await anmelden(alt, "10.89.1.1");
    expect(g.status, "Zielgrenze voll: der gesperrte Code wartet").toBe(429);
    const b = await anmelden(codeB, "10.89.1.2");
    expect(b.status, `ABN-S2-a: gültiger Betreibercode an der Zielgrenze vorbei: ${b.roh}`).toBe(200);
  });

  it("S2-a4 Notgrenze im Speicher: Gesamt 400 voll → gültiger Betreibercode 200, falscher Code 429; die Rücknahme nur je Herkunft verringert den Gesamtzähler nicht", async () => {
    const codeB = await codeAnlegen("abn-s2a-betreiber-4", "betreiber", null);
    const g = SCH.NOTGRENZEN.anmelden.gesamt;
    for (let i = 0; i < g; i++) expect(SCH.notbremse("anmelden", `a:not-${i}`).frei).toBe(true);
    /* Genau an der Grenze: Die Rücknahme `nurHerkunft` darf den Gesamtzähler nicht senken (sonst nähme ein
       Betreiber fremde Fehlversuche heraus); der nächste fremde Versuch reißt die Grenze. */
    SCH.notentlasten("anmelden", "a:not-0", { nurHerkunft: true });
    expect(SCH.notbremse("anmelden", "a:not-neu").dimension, "Gesamtgrenze gerissen").toBe("gesamt");
    const b = await anmelden(codeB);
    expect(b.status, `ABN-S2-a: Betreiber trotz voller Notgrenze: ${b.roh}`).toBe(200);
    const f = await anmelden("FALS-NOTG-0001");
    expect(f.status, "falscher Code: Notgrenze gesamt").toBe(429);
  });

  it("S2-a5 zweiter Faktor bleibt Pflicht: unter der Flut ohne Faktorcode 401 (kein Zugang), falsche Faktorcodes nach 5 Versuchen 429, danach auch der richtige", async () => {
    const { hotp, base32Dekodieren, schrittZu } = await import("../server/lib/zweifaktor.mjs");
    const totp = (b32, d = 0) => hotp(base32Dekodieren(b32), schrittZu(Date.now()) + d);
    const codeB = await codeAnlegen("abn-s2a-betreiber-5", "betreiber", null);
    const roh = (rumpf, ip) => anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: codeB, ...rumpf }, ip });
    const beg = await roh({ zweifaktorAktion: "beginnen" });
    expect(beg.geheimnis, beg.roh).toBeTruthy();
    const fest = await roh({ zweifaktorAktion: "bestaetigen", zweifaktor: totp(beg.geheimnis) });
    expect(fest.status, fest.roh).toBe(200);
    neuesFenster();
    const st = await flut(ips(45, 90), 9);
    expect(st.some((x) => x.token)).toBe(false);
    const ohne = await roh({}, "10.91.0.1");
    expect(ohne.status, ohne.roh).toBe(401);
    expect(ohne.zweifaktor).toBe("erforderlich");
    expect(ohne.token).toBeUndefined();
    const falsch = [];
    for (let i = 0; i < 6; i++) falsch.push((await roh({ zweifaktor: String(100000 + i) }, "10.91.0.2")).status);
    expect(falsch, "Faktorbremse je Faktor und Herkunft: 5 frei, dann 429").toEqual([...Array(5).fill(401), 429]);
    const richtig = await roh({ zweifaktor: totp(beg.geheimnis, 1) }, "10.91.0.3");
    expect(richtig.status, "Faktor gesperrt: auch der richtige Code wartet").toBe(429);
    expect(richtig.token).toBeUndefined();
  });
});

describe("ABN-S2-b behoben: Einlösen und Anmelden teilen keinen Zähler mehr", () => {
  const einloesen = (token, ip) => anfrage(einladung, "/api/einladung/annehmen", { rumpf: { einladung: token }, ip });
  /** Ein Token, das es nicht gibt (Länge 20..200; Einlösen antwortet einheitlich 410). */
  let tokNr = 0;
  const falschesToken = () => { tokNr += 1; return `FALSCH-${String(tokNr).padStart(8, "0")}-${"x".repeat(40)}`; };
  async function gueltigeEinladung(raum, personId) {
    const leitung = await sitzung(raum, "leitung", "l1");
    const e = await einladen(leitung.token, { personId });
    expect(e.status, e.roh).toBe(200);
    return { leitung, token: e.einladung };
  }

  it("S2-b1: Einlöseflut aus 45 Herkünften × 9 falschen Tokens → Einlösen wartet (eigene Gesamtgrenze 200/300 s), Betreiber-Neuanmeldung und Leitung frei; nach Fensterende Einlösen 200", async () => {
    const raum = "abn-s2b-flut";
    await raumAnlegen(raum);
    const codeB = await codeAnlegen("abn-s2b-betreiber-1", "betreiber", null);
    const { leitung, token } = await gueltigeEinladung(raum, "z1");
    /* Nacheinander, damit die Zählung exakt ist (keine gleichzeitigen Vermerke): 405 Anfragen wie Stufe 1 bei S2-2. */
    const st = [];
    for (let q = 0; q < 45; q++) for (let i = 0; i < 9; i++) st.push(await einloesen(falschesToken(), `10.83.0.${q + 1}`));
    expect(st.length).toBe(405);
    expect(st.some((x) => x.zugangscode), "kein falsches Token liefert einen Code").toBe(false);
    expect(st.every((x) => x.status === 410 || x.status === 429), JSON.stringify(st.map((x) => x.status))).toBe(true);
    /* Exakt aus den Grenzen: Jede Herkunft trägt 9 Gesamtvermerke bei (8 freie + der 9., der sie sperrt); ab 200
       weist die Gesamtgrenze ab. 22 volle Herkünfte (198) + 2 Versuche der 23. ⇒ 22 × 8 + 2 = 178 verglichene Tokens. */
    const G = SCH.EINLADUNG_ANNEHMEN_GESAMT.versuche, je = SCH.GRENZEN["einladung-annehmen"].versuche + 1;
    expect(st.filter((x) => x.status === 410).length, "Rate bei falschen Tokens bleibt begrenzt")
      .toBe(Math.floor(G / je) * (je - 1) + Math.min(G % je, je - 1));
    const gueltig = await einloesen(token, "10.83.1.1");
    expect(gueltig.status, "eigene Gesamtgrenze voll: auch ein gültiges Token wartet").toBe(429);
    expect(Number(gueltig.retryAfter)).toBeLessThanOrEqual(300);
    expect(gueltig.zugangscode).toBeUndefined();
    /* Kernaussage ABN-S2-b: 405 Einlöseversuche füllen `anmelden:gesamt` (400) nicht mehr. Vorher: Betreiber 429. */
    const b = await anmelden(codeB);
    expect(b.status, `Betreiber-Neuanmeldung trotz Einlöseflut: ${b.roh}`).toBe(200);
    /* Unterscheidet auch ohne Betreiberzugang (seit ABN-S2-a gilt der Betreiber ohnehin je Herkunft): ein falscher Code
       einer frischen Herkunft wird noch ausgewertet (401), `anmelden:gesamt` ist nicht gefüllt. */
    const fremd = await anmelden("FALS-NACH-EINLOESEFLUT", "10.83.9.9");
    expect(fremd.status, `anmelden:gesamt bleibt von der Einlöseflut unberührt: ${fremd.roh}`).toBe(401);
    expect((await anmelden(leitung.code)).status, "Leitung mit gültigem Code").toBe(200);
    expect(await lesenGet(leitung.token), "bestehende Sitzung liest weiter").toBe(200);
    /* Die Einladung ist nicht verbraucht: nach Fensterende eingelöst. */
    neuesFenster();
    const danach = await einloesen(token, "10.83.1.2");
    expect(danach.status, danach.roh).toBe(200);
    expect(danach.zugangscode).toBeTruthy();
  });

  it("S2-d4 Alarm „anmeldebremse“ (Schalter an) erfasst auch eine Einlöseflut an der Gesamtgrenze von einladung-annehmen — getrennt gezählt, nur Zahlen", async () => {
    vi.stubEnv("CENTRIC_ALARM_ANMELDEBREMSE", "true");
    try {
      expect((await GESUND.zustand({ frisch: true })).pruefungen.anmeldebremse.stufe).toBe("ok");
      for (let q = 0; q < 25; q++) for (let i = 0; i < 9; i++) await einloesen(falschesToken(), `10.84.0.${q + 1}`);
      const a = (await GESUND.zustand({ frisch: true })).pruefungen.anmeldebremse;
      expect(a).toMatchObject({ stufe: "warnung", fensterMinuten: 15, abweisungenGesamt: 0 });
      expect(a.abweisungenEinloesenGesamt).toBeGreaterThanOrEqual(1);
      expect(Object.keys(a).sort()).toEqual(["abweisungenEinloesenGesamt", "abweisungenGesamt", "fensterMinuten", "stufe"]);
      vi.setSystemTime(Date.now() + 16 * 60 * 1000);
      expect((await GESUND.zustand({ frisch: true })).pruefungen.anmeldebremse.stufe, "nach 15 min wieder ok").toBe("ok");
    } finally { vi.unstubAllEnvs(); }
  });

  it("S2-b2 Gegenprobe je Herkunft: 9 falsche Tokens → [8 × 410, 429], dann wartet auch das gültige Token dieser Herkunft; dieselbe Herkunft meldet sich mit dem Betreibercode an", async () => {
    const raum = "abn-s2b-herkunft";
    await raumAnlegen(raum);
    const codeB = await codeAnlegen("abn-s2b-betreiber-2", "betreiber", null);
    const { token } = await gueltigeEinladung(raum, "z2");
    const ip = "10.84.0.1";
    const st = [];
    for (let i = 0; i < 9; i++) st.push((await einloesen(falschesToken(), ip)).status);
    expect(st, "Einlösen bleibt je Herkunft gebremst").toEqual([...Array(8).fill(410), 429]);
    const gesperrt = await einloesen(token, ip);
    expect(gesperrt.status, "gültiges Token derselben Herkunft wartet bis zum Ende der Sperre").toBe(429);
    expect(Number(gesperrt.retryAfter)).toBeGreaterThan(0);
    expect(gesperrt.zugangscode).toBeUndefined();
    /* Getrennte Zähler je Herkunft: Die Einlösesperre sperrt das Anmelden derselben Herkunft nicht (Betreibercodes
       haben keinen SI-P7-Durchlass, sähen eine gemeinsame Sperre also sofort). */
    const b = await anmelden(codeB, ip);
    expect(b.status, `Betreiber derselben Herkunft: ${b.roh}`).toBe(200);
    /* Von anderswo ist die Einladung einlösbar. */
    expect((await einloesen(token, "10.84.0.2")).status).toBe(200);
  });

  it("S2-b3 umgekehrt je Herkunft: 9 falsche Zugangscodes sperren das Anmelden dieser Herkunft, nicht ihr Einlösen", async () => {
    const raum = "abn-s2b-umgekehrt";
    await raumAnlegen(raum);
    const codeB = await codeAnlegen("abn-s2b-betreiber-3", "betreiber", null);
    const { token } = await gueltigeEinladung(raum, "z3");
    const ip = "10.85.0.1";
    const st = [];
    for (let i = 0; i < 9; i++) st.push((await anmelden(`FALS-S2BX-${String(i).padStart(4, "0")}`, ip)).status);
    expect(st).toEqual([...Array(8).fill(401), 429]);
    expect((await anmelden(codeB, ip)).status, "Betreibercode derselben Herkunft wartet (volle Bremse)").toBe(429);
    const e = await einloesen(token, ip);
    expect(e.status, `Einlösen derselben Herkunft frei: ${e.roh}`).toBe(200);
  });
});

/* W190 (Betreiberentscheidung F5, Option 1, docs/acc45/W84-F2-F5-PRUEFUNG.md): Eine gelungene Einlösung nimmt nur ihre
   eigenen Vermerke (Herkunft, Gesamt) zurück. Fehlversuche, Sperren und Sperrstufen anderer bleiben; die Gesamtgrenze
   200/300 s bleibt. */
describe("W190: gelungene Einlösungen zählen nicht, Fehlversuche weiter", () => {
  const einloesen = (token, ip) => anfrage(einladung, "/api/einladung/annehmen", { rumpf: { einladung: token }, ip });
  let nr = 0;
  const falsch = () => { nr += 1; return `W190-FALSCH-${String(nr).padStart(6, "0")}-${"y".repeat(40)}`; };
  async function einladungen(raum, n, praefix) {
    let leitung = await sitzung(raum, "leitung", "l1");
    const aus = [];
    for (let i = 0; i < n; i++) {
      /* Einladen: 10 je 600 s; nach dem Zeitsprung frische Anmeldung (Bestätigung der eigenen Anmeldung). */
      if (i && i % 9 === 0) { neuesFenster(); leitung = await sitzung(raum, "leitung", "l1"); }
      const e = await einladen(leitung.token, { personId: `z${i + 1}` });   // Personen z1..z30 (raumAnlegen)
      expect(e.status, e.roh).toBe(200);
      aus.push(e.einladung);
    }
    return { leitung, tokens: aus };
  }
  it("Firmen-WLAN: 30 Einlösungen von einer IPv4 gelingen alle", async () => {
    neuesFenster();
    const raum = "w190-wlan";
    await raumAnlegen(raum);
    const { tokens } = await einladungen(raum, 30, "w");
    const st = [];
    for (const t of tokens) st.push((await einloesen(t, "10.190.0.1")).status);
    expect(st).toEqual(Array(30).fill(200));
  });
  it("eigene Fehlversuche bleiben gezählt: 7 falsch, 1 gültig, dann [410, 429]", async () => {
    neuesFenster();
    const raum = "w190-eigen";
    await raumAnlegen(raum);
    const { tokens } = await einladungen(raum, 1, "e");
    const ip = "10.190.1.1";
    for (let i = 0; i < 7; i++) expect((await einloesen(falsch(), ip)).status).toBe(410);
    expect((await einloesen(tokens[0], ip)).status).toBe(200);
    expect([(await einloesen(falsch(), ip)).status, (await einloesen(falsch(), ip)).status]).toEqual([410, 429]);
  });
  it("verbrauchte und widerrufene Einladung erneut: zählt als Fehlversuch", async () => {
    neuesFenster();
    const raum = "w190-wieder";
    await raumAnlegen(raum);
    const { leitung, tokens } = await einladungen(raum, 2, "v");
    const ip = "10.190.2.1";
    expect((await einloesen(tokens[0], ip)).status).toBe(200);
    const liste = await anfrage(einladung, "/api/einladung/liste", { token: leitung.token, methode: "GET" });
    const zweite = (liste.einladungen || []).find((x) => x.person && x.person.id === "z2" && x.status === "offen");
    expect(zweite, liste.roh).toBeTruthy();
    const w = await anfrage(einladung, "/api/einladung/widerrufen", { token: leitung.token, rumpf: { id: zweite.id } });
    expect(w.status, w.roh).toBe(200);
    const st = [];
    for (let i = 0; i < 4; i++) { st.push((await einloesen(tokens[0], ip)).status); st.push((await einloesen(tokens[1], ip)).status); }
    st.push((await einloesen(falsch(), ip)).status);
    expect(st).toEqual([...Array(8).fill(410), 429]);
  });
  it("parallele Einlösungen derselben Einladung: genau eine gelingt, die übrigen bleiben gezählt", async () => {
    neuesFenster();
    const raum = "w190-parallel";
    await raumAnlegen(raum);
    const { tokens } = await einladungen(raum, 1, "p");
    const ip = "10.190.3.1";
    const st = (await Promise.all(Array.from({ length: 5 }, () => einloesen(tokens[0], ip)))).map((x) => x.status);
    expect(st.filter((x) => x === 200)).toHaveLength(1);
    expect(st.filter((x) => x === 410)).toHaveLength(4);
    const danach = [];
    for (let i = 0; i < 5; i++) danach.push((await einloesen(falsch(), ip)).status);
    expect(danach).toEqual([410, 410, 410, 410, 429]);
  });
  it("Angreifer mit eigenem gültigem Token: fremde Sperre und Fehlversuche anderer Herkünfte bleiben", async () => {
    neuesFenster();
    const raum = "w190-angriff";
    await raumAnlegen(raum);
    const { tokens } = await einladungen(raum, 2, "a");
    const opfer = "10.190.4.1", angreifer = "10.190.4.2";
    const st = [];
    for (let i = 0; i < 9; i++) st.push((await einloesen(falsch(), opfer)).status);
    expect(st).toEqual([...Array(8).fill(410), 429]);
    expect((await einloesen(tokens[0], angreifer)).status).toBe(200);
    expect((await einloesen(falsch(), opfer)).status, "Sperre der anderen Herkunft bleibt").toBe(429);
    expect((await einloesen(tokens[1], opfer)).status, "auch gültig wartet die gesperrte Herkunft").toBe(429);
    /* Unterschiedliche Herkünfte: die Gesamtgrenze bleibt dieselbe Zahl. */
    expect(SCH.EINLADUNG_ANNEHMEN_GESAMT).toMatchObject({ versuche: 200, fenster: 300 });
  });
});

/* ---------------- ABN-S2-a Stufe 2: bekannte Betreiberherkunft (Bewertung §4.8, BETREIBER_HERKUNFT.aktiv, Vorgabe aus) ---------------- */
describe("ABN-S2-a Stufe 2: bekannte Betreiberherkunft (BETREIBER_HERKUNFT, dunkel)", () => {
  const ipsN = (anzahl, netz) => Array.from({ length: anzahl }, (_, i) => `10.${netz}.${Math.floor(i / 250)}.${(i % 250) + 1}`);
  /** Stufe 2 herstellen: anmelden:gesamt voll (45 Herkünfte × 9 falsche Codes über HTTP) und Dienst-Deckel gerissen
      (134 Herkünfte × 9 Sperrversuche direkt, 1206 > 1200). */
  async function stufe2(netz) {
    const st = [];
    const herk = ipsN(45, netz);
    for (let g = 0; g < herk.length; g += 15) {
      const teil = await Promise.all(herk.slice(g, g + 15).map(async (ip, j) => {
        const r = [];
        for (let i = 0; i < 9; i++) r.push((await anmelden(`STU2-${netz}-${g + j}-${String(i).padStart(4, "0")}`, ip)).status);
        return r;
      }));
      for (const t of teil) st.push(...t);
    }
    for (let q = 0; q < 134; q++) for (let i = 0; i < 9; i++) SCH.sperrversuchZaehlen(`a:stufe2-${netz}-${q}`, 300);
    expect(SCH.gueltigeDurchlassen("a:unbeteiligt"), "Dienst-Deckel gerissen").toBe(false);
    return st;
  }
  /** Betreibercode mit eingerichtetem zweiten Faktor; liefert eine Anmeldung mit frischem Code aus der App. */
  async function betreiberMitFaktor(raum) {
    const { hotp, base32Dekodieren, schrittZu } = await import("../server/lib/zweifaktor.mjs");
    const code = await codeAnlegen(raum, "betreiber", null);
    const roh = (rumpf, ip) => anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code, ...rumpf }, ip });
    const beg = await roh({ zweifaktorAktion: "beginnen" });
    expect(beg.geheimnis, beg.roh).toBeTruthy();
    /* Jeder Code aus der App nur einmal: vorher einen Zeitschritt (30 s) weiter, innerhalb des 300-s-Fensters. */
    const totp = () => { vi.setSystemTime(Date.now() + 30000); return hotp(base32Dekodieren(beg.geheimnis), schrittZu(Date.now())); };
    const fest = await roh({ zweifaktorAktion: "bestaetigen", zweifaktor: totp() });
    expect(fest.status, fest.roh).toBe(200);
    return { code, roh, mitFaktor: (ip) => roh({ zweifaktor: totp() }, ip) };
  }
  afterEach(() => SCH.betreiberHerkunftPruefen(SCH.BETREIBER_HERKUNFT.aktiv));

  it("S2-a6 ausgeschaltet: nichts wird vermerkt, auch die Herkunft der letzten Betreiberanmeldung wartet in Stufe 2; ausgeschaltet lässt auch eine vermerkte Herkunft nichts durch (Auslieferung: an)", async () => {
    expect(SCH.BETREIBER_HERKUNFT.aktiv, "Auslieferung: an").toBe(true);
    SCH.betreiberHerkunftPruefen(false);
    const b = await betreiberMitFaktor("abn-s2a-stufe2-aus");
    const ip = "10.95.200.1";
    expect((await b.mitFaktor(ip)).status, "Anmeldung bei ausgeschalteter Ausnahme").toBe(200);
    SCH.betreiberHerkunftPruefen(true);
    const ip2 = "10.95.200.2";
    expect((await b.mitFaktor(ip2)).status).toBe(200);
    await stufe2(95);
    const r = await b.roh({}, ip);
    expect(r.status, `aus vermerkt nichts: Stufe 2 wie bisher: ${r.roh}`).toBe(429);
    SCH.betreiberHerkunftPruefen(false);
    const r2 = await b.roh({}, ip2);
    expect(r2.status, `vermerkt, aber ausgeschaltet: ${r2.roh}`).toBe(429);
  });

  it("S2-a7 Schalter an: bekannte Betreiberherkunft kommt in Stufe 2 bis zum zweiten Faktor, eine fremde Herkunft nicht; falsche Codes der bekannten Herkunft 429; kein Token ohne Faktor", async () => {
    SCH.betreiberHerkunftPruefen(true);
    const b = await betreiberMitFaktor("abn-s2a-stufe2-an");
    const bekannt = "10.96.200.1";
    const erst = await b.mitFaktor(bekannt);
    expect(erst.status, erst.roh).toBe(200);
    const st = await stufe2(96);
    expect(st.filter((x) => x !== 401 && x !== 429), "Flut: nur 401/429").toEqual([]);
    const fremd = await b.roh({}, "10.96.200.2");
    expect(fremd.status, `fremde Herkunft: Stufe 2 wie bisher: ${fremd.roh}`).toBe(429);
    expect(fremd.token).toBeUndefined();
    const ohne = await b.roh({}, bekannt);
    expect(ohne.status, `bekannte Herkunft: an der Flut vorbei, Faktor bleibt Pflicht: ${ohne.roh}`).toBe(401);
    expect(ohne.zweifaktor).toBe("erforderlich");
    expect(ohne.token).toBeUndefined();
    const mit = await b.mitFaktor(bekannt);
    expect(mit.status, `mit Faktor: Sitzung trotz Stufe 2: ${mit.roh}`).toBe(200);
    expect(mit.token).toBeTruthy();
    const falsch = await anmelden("FALS-STU2-0001", bekannt);
    expect(falsch.status, "falscher Code der bekannten Herkunft: wie jeder Fehlversuch").toBe(429);
    expect(falsch.roh).toMatch(/zu viele Anfragen/);
  });

  it("S2-a8 kein Ratekanal: rät die bekannte Herkunft (mehr als 8 abgewiesene), wartet auch ihr gültiger Betreibercode; ohne zweiten Faktor wird keine Herkunft vermerkt", async () => {
    SCH.betreiberHerkunftPruefen(true);
    const b = await betreiberMitFaktor("abn-s2a-stufe2-rat");
    const bekannt = "10.97.200.1";
    expect((await b.mitFaktor(bekannt)).status).toBe(200);
    /* Betreibercode ohne eingerichteten Faktor (Pflicht hier aus): Sitzung, aber keine bekannte Herkunft. */
    const ohneFaktor = await codeAnlegen("abn-s2a-stufe2-ohne", "betreiber", null);
    const ohneIp = "10.97.200.2";
    const s = await anmelden(ohneFaktor, ohneIp);
    expect(s.status, s.roh).toBe(200);
    expect(s.zweifaktor).toBe(false);
    await stufe2(97);
    expect((await anmelden(ohneFaktor, ohneIp)).status, "ohne Faktor nie vermerkt").toBe(429);
    for (let i = 0; i < 9; i++) expect((await anmelden(`FALS-RATS-${i}`, bekannt)).status).toBe(429);
    const danach = await b.roh({}, bekannt);
    expect(danach.status, "harte Sperre der Herkunft gilt auch für die bekannte Herkunft").toBe(429);
    expect(danach.roh).toMatch(/zu viele Anfragen/);
  });

  it("S2-a9 gleichzeitig: 30 parallele Anmeldungen mit dem gültigen Betreibercode von der bekannten Herkunft in Stufe 2 — höchstens 8 kommen bis zum Faktor (Bremse je Herkunft), keiner bekommt ein Token", async () => {
    SCH.betreiberHerkunftPruefen(true);
    const b = await betreiberMitFaktor("abn-s2a-stufe2-par");
    const bekannt = "10.98.200.1";
    expect((await b.mitFaktor(bekannt)).status).toBe(200);
    await stufe2(98);
    const r = await Promise.all(Array.from({ length: 30 }, () => b.roh({}, bekannt)));
    const durch = r.filter((x) => x.status === 401).length;
    expect(r.some((x) => x.token)).toBe(false);
    expect(r.every((x) => x.status === 401 || x.status === 429), r.map((x) => x.status).join()).toBe(true);
    expect(durch).toBeGreaterThanOrEqual(1);
    expect(durch, "Bremse je Herkunft bleibt Pflicht").toBeLessThanOrEqual(SCH.GRENZEN.anmelden.versuche);
  });

  it("S2-a10 Grenzen der Ausnahme (Speicher): aus ohne Wirkung; nur in Stufe 2, nur bekannte Herkunft, eigene Gesamtgrenze 20 je 300 s, höchstens 32 Herkünfte, 14 Tage", () => {
    const BIND = { anker: "anker-pruefung", konten: ["konto-pruefung"] };
    expect(SCH.BETREIBER_HERKUNFT).toMatchObject({ aktiv: true, tage: 14, speicher: 32, versuche: { versuche: 20, fenster: 300 } });
    SCH.betreiberHerkunftPruefen(true);
    SCH.betreiberHerkunftMerken("a:bek-0", BIND);
    expect(SCH.betreiberStufe2Durchlassen("a:bek-0", BIND.anker), "Stufe 1: hier entscheidet gueltigeDurchlassen").toBe(false);
    for (let q = 0; q < 134; q++) for (let i = 0; i < 9; i++) SCH.sperrversuchZaehlen(`a:deckel-${q}`, 300);
    expect(SCH.betreiberStufe2Durchlassen("a:fremd", BIND.anker), "unbekannte Herkunft").toBe(false);
    const st = Array.from({ length: 25 }, () => SCH.betreiberStufe2Durchlassen("a:bek-0", BIND.anker));
    expect(st.filter(Boolean).length, "eigene Gesamtgrenze").toBe(20);
    /* Speicher: die 33. vermerkte Herkunft verdrängt die am frühesten ablaufende (a:bek-0, älteste). */
    for (let i = 1; i <= 32; i++) { vi.advanceTimersByTime(1); SCH.betreiberHerkunftMerken(`a:bek-${i}`, BIND); }
    vi.setSystemTime(Date.now() + 2 * 300 * 1000 + 1000);
    for (let q = 0; q < 134; q++) for (let i = 0; i < 9; i++) SCH.sperrversuchZaehlen(`a:deckel2-${q}`, 300);
    expect(SCH.betreiberStufe2Durchlassen("a:bek-0", BIND.anker), "verdrängt").toBe(false);
    expect(SCH.betreiberStufe2Durchlassen("a:bek-32", BIND.anker)).toBe(true);
    /* Ablauf nach 14 Tagen. */
    vi.setSystemTime(Date.now() + 14 * 86400000 + 1000);
    for (let q = 0; q < 134; q++) for (let i = 0; i < 9; i++) SCH.sperrversuchZaehlen(`a:deckel3-${q}`, 300);
    expect(SCH.betreiberStufe2Durchlassen("a:bek-32", BIND.anker), "abgelaufen").toBe(false);
  });

  /* Abnahme der Aktivierungsbedingungen (Freigabe 13.12.): Bindung an Code und Faktor, Widerruf, Herkunft, Leitung, Rückweg. */
  it("S2-a11 bekannte Herkunft ersetzt keinen Faktor und keinen Code: fremder gültiger Betreibercode, gesperrter Code und falscher Code von dort warten in Stufe 2; der eigene braucht weiter den Faktor", async () => {
    SCH.betreiberHerkunftPruefen(true);
    const a = await betreiberMitFaktor("abn-s2a-bind-a");
    const b = await betreiberMitFaktor("abn-s2a-bind-b");
    const ipA = "10.91.200.1", ipB = "10.91.200.2";
    expect((await a.mitFaktor(ipA)).status).toBe(200);
    expect((await b.mitFaktor(ipB)).status).toBe(200);
    await stufe2(91);
    const fremd = await b.roh({}, ipA);
    expect(fremd.status, `Herkunft von A, Code von B: ${fremd.roh}`).toBe(429);
    expect(fremd.token).toBeUndefined();
    const ohne = await a.roh({}, ipA);
    expect(ohne.status, ohne.roh).toBe(401);
    expect(ohne.zweifaktor).toBe("erforderlich");
    const falschFaktor = await a.roh({ zweifaktor: "000000" }, ipA);
    expect(falschFaktor.token, "falscher Faktor: keine Sitzung").toBeUndefined();
    await kontoSchreiben(laden(), ablageSchluessel(b.code), { name: "Pruefung", bestand: "abn-s2a-bind-b", rolle: "betreiber",
      person: null, betrieb: 0, mandantId: null, gesperrt: true, angelegt: "2026-01-01T00:00:00.000Z" });
    const gesperrt = await b.roh({}, ipB);
    expect(gesperrt.status, `gesperrter Code von seiner bekannten Herkunft: ${gesperrt.roh}`).toBe(429);
    expect((await anmelden("FALS-BIND-0001", ipA)).status).toBe(429);
  });

  it("S2-a12 Widerruf: Faktorwechsel (auch offline zurückgesetzt) und Beenden der Sitzungen des Codes streichen seine Herkünfte; Rückweg über das Zurücksetzen bleibt", async () => {
    SCH.betreiberHerkunftPruefen(true);
    const { sitzungenBeendenWenn } = await import("../server/lib/sitzungen.mjs");
    const { betreiberZweifaktorZuruecksetzen } = await import("../server/lib/betreiber-zweifaktor.mjs");
    const { hotp, base32Dekodieren, schrittZu } = await import("../server/lib/zweifaktor.mjs");
    const a = await betreiberMitFaktor("abn-s2a-wid-a");
    const c = await betreiberMitFaktor("abn-s2a-wid-c");
    const ipA = "10.92.200.1", ipC = "10.92.200.2";
    expect((await a.mitFaktor(ipA)).status).toBe(200);
    expect((await c.mitFaktor(ipC)).status).toBe(200);
    await stufe2(92);
    expect((await a.roh({}, ipA)).status, "vor dem Widerruf: bis zum Faktor").toBe(401);
    expect((await c.roh({}, ipC)).status, "vor dem Widerruf: bis zum Faktor").toBe(401);
    /* alle Sitzungen von C beenden */
    const kC = ablageSchluessel(c.code);
    expect((await sitzungenBeendenWenn((sit) => sit.konto === kC)).beendet).toBeGreaterThan(0);
    expect((await c.roh({}, ipC)).status, "nach Beenden der Sitzungen").toBe(429);
    expect((await a.roh({}, ipA)).status, "A unberührt").toBe(401);
    /* Faktor von A offline zurückgesetzt (mit expliziter WR-4-Zweitfreigabe; anderer Prozess: nur der Anker trägt den Widerruf) */
    const { betreiberZweifaktorId } = await import("../server/lib/betreiber-zweifaktor.mjs");
    const { zweifaktorStand } = await import("../server/lib/zweifaktor.mjs");
    const WR4 = await import("../server/lib/betreiber-wiederherstellung.mjs");
    const wr4Zustand = `${wurzel}-zustand`;
    const wr4Env = { ...process.env, CENTRIC_BETREIBER_WR4_FREIGABE: "1" };
    const neuSA = ablageSchluessel(a.code);
    const idA = betreiberZweifaktorId(neuSA);
    const stA = await zweifaktorStand(laden(), idA);
    const traegerA = { id: idA, personId: `betreiber:${neuSA}`, zugangKennung: neuSA, faktorKennung: (stA && stA.faktorKennung) || "keiner" };
    const vpA = await WR4.wr4VertrauenspersonHinterlegen({
      store: laden(), personId: "vp-s2a12", zugangKennung: "vp-s2a12-z", faktorId: "vp-s2a12-f",
      verifikationsArt: "rueckruf", hinterlegtVon: "test-admin", traeger: traegerA, ms: Date.now() - 60_000, env: wr4Env, verz: wr4Zustand,
    });
    expect(vpA.ok, JSON.stringify(vpA)).toBe(true);
    const fallA = await WR4.wr4FallEroeffnen({ store: laden(), traeger: traegerA, ms: Date.now() - 10_000, env: wr4Env, verz: wr4Zustand });
    expect(fallA.ok, JSON.stringify(fallA)).toBe(true);
    const freiA = await WR4.wr4FallFreigeben({
      store: laden(), fallId: fallA.fallId, vpId: vpA.id,
      bestaetigung: { zugangKennung: "vp-s2a12-z", faktorId: "vp-s2a12-f", verfahren: "rueckruf", aktenzeichen: "AZ-S2A12" },
      ms: Date.now() - 5_000, env: wr4Env, verz: wr4Zustand,
    });
    expect(freiA.ok, JSON.stringify(freiA)).toBe(true);
    const r = await betreiberZweifaktorZuruecksetzen({
      store: laden(), code: a.code, wiederherstellungFallId: fallA.fallId, wiederherstellungToken: freiA.token,
      jetztMs: Date.now(), env: wr4Env, verz: wr4Zustand,
    });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect((await a.roh({}, ipA)).status, "nach Faktorwechsel").toBe(429);
    /* Rückweg: nach dem Ende von Stufe 2 (Dienst-Deckel abgelaufen) den neuen Faktor bestätigen und anmelden */
    SCH.sperrversuchZuruecksetzen();
    SCH.betreiberHerkunftPruefen(true);
    vi.setSystemTime(Date.now() + 30000);
    const fest = await a.roh({ zweifaktorAktion: "bestaetigen", zweifaktor: hotp(base32Dekodieren(r.geheimnis), schrittZu(Date.now())) }, ipA);
    expect(fest.status, fest.roh).toBe(200);
    vi.setSystemTime(Date.now() + 30000);
    const neu = await a.roh({ zweifaktor: hotp(base32Dekodieren(r.geheimnis), schrittZu(Date.now())) }, ipA);
    expect(neu.status, neu.roh).toBe(200);
    expect(neu.token).toBeTruthy();
  });

  it("S2-a13 Widerruf im Speicher: je Code, ohne Angabe alle; ohne Anker oder Code wird nichts vermerkt", () => {
    SCH.betreiberHerkunftPruefen(true);
    for (let q = 0; q < 134; q++) for (let i = 0; i < 9; i++) SCH.sperrversuchZaehlen(`a:wid-${q}`, 300);
    SCH.betreiberHerkunftMerken("a:w1", { anker: "A1", konten: ["k1"] });
    SCH.betreiberHerkunftMerken("a:w2", { anker: "A2", konten: ["k2", "k2alt"] });
    SCH.betreiberHerkunftMerken("a:w3", { anker: null, konten: ["k3"] });
    SCH.betreiberHerkunftMerken("a:w4", { anker: "A4", konten: [] });
    SCH.betreiberHerkunftMerken("a:w5");
    expect(["a:w3", "a:w4", "a:w5"].map((k) => SCH.betreiberStufe2Moeglich(k))).toEqual([false, false, false]);
    expect(SCH.betreiberStufe2Durchlassen("a:w1", "A2"), "anderer Anker").toBe(false);
    expect(SCH.betreiberStufe2Durchlassen("a:w1", null), "ohne Faktor").toBe(false);
    expect(SCH.betreiberHerkunftWiderrufen(["k2alt"])).toBe(1);
    expect(SCH.betreiberStufe2Durchlassen("a:w2", "A2")).toBe(false);
    expect(SCH.betreiberStufe2Durchlassen("a:w1", "A1")).toBe(true);
    SCH.betreiberHerkunftWiderrufen();
    expect(SCH.betreiberStufe2Durchlassen("a:w1", "A1")).toBe(false);
  });

  it("S2-a14 Herkunft nicht vom Client wählbar: X-Forwarded-For zählt nur von der vertrauten Gegenstelle und wird von rechts gelesen", () => {
    const v = SCH.vertrauteListe("172.30.0.2");
    expect(SCH.herkunftBestimmen("203.0.113.9", "10.91.200.1", v), "fremde Gegenstelle: Kopf verworfen").toBe("203.0.113.9");
    expect(SCH.herkunftBestimmen("172.30.0.2", "10.91.200.1, 203.0.113.9", v), "Kette: rechts zählt").toBe("203.0.113.9");
    expect(SCH.herkunftBestimmen("172.30.0.2", "203.0.113.9", v)).toBe("203.0.113.9");
    expect(SCH.herkunftBestimmen("172.30.0.2", "kein-netz, 203.0.113.9", v)).toBe("203.0.113.9");
    expect(SCH.herkunftBestimmen("172.30.0.2", "203.0.113.9, kein-netz", v), "Unsinn rechts: Gegenstelle").toBe("172.30.0.2");
    expect(SCH.herkunftBestimmen("203.0.113.9", "10.91.200.1", SCH.vertrauteListe("")), "ohne Liste: nie der Kopf").toBe("203.0.113.9");
  });

  it("S2-a15 Leitung ohne zweiten Faktor in Stufe 2, beide Ausnahmen an: der gültige Leitungscode wartet weiter (nur Code und Faktor vermerken eine Herkunft)", async () => {
    SCH.leitungHerkunftPruefen(true);
    SCH.betreiberHerkunftPruefen(true);
    const raum = "abn-s2a-leitung";
    await raumAnlegen(raum);
    const ipL = "10.93.200.1";
    const code = await codeAnlegen(raum, "leitung", "l1");
    expect((await anmelden(code, ipL)).status).toBe(200);
    const a = await betreiberMitFaktor("abn-s2a-leitung-b");
    const ipA = "10.93.200.2";
    expect((await a.mitFaktor(ipA)).status).toBe(200);
    await stufe2(93);
    expect((await a.roh({}, ipA)).status, "Betreiber: bis zum Faktor").toBe(401);
    expect((await anmelden(code, ipL)).status, "Leitung von ihrer gewohnten Herkunft").toBe(429);
  });

  it("S2-a16 Betreiber ohne gegenseitige Aussperrung: 20 Durchlässe und 32 Herkünfte je Betreibercode — ein Code, der beides verbraucht, verdrängt oder sperrt keinen anderen; voller Gesamtspeicher verdrängt nichts", () => {
    SCH.betreiberHerkunftPruefen(true);
    for (let q = 0; q < 134; q++) for (let i = 0; i < 9; i++) SCH.sperrversuchZaehlen(`a:baus-${q}`, 300);
    SCH.betreiberHerkunftMerken("a:geteilt", { anker: "A", konten: ["ka"] });
    SCH.betreiberHerkunftMerken("a:geteilt", { anker: "B", konten: ["kb"] });
    SCH.betreiberHerkunftMerken("a:nurB", { anker: "B", konten: ["kb"] });
    const a = Array.from({ length: 25 }, () => SCH.betreiberStufe2Durchlassen("a:geteilt", "A"));
    expect(a.filter(Boolean).length, "Grenze je Code").toBe(20);
    expect(SCH.betreiberStufe2Durchlassen("a:geteilt", "B"), "B an derselben Herkunft unberührt").toBe(true);
    for (let i = 0; i < 40; i++) { vi.advanceTimersByTime(1); SCH.betreiberHerkunftMerken(`a:bviele-${i}`, { anker: "A", konten: ["ka"] }); }
    expect(SCH.betreiberStufe2Durchlassen("a:nurB", "B"), "B nicht verdrängt").toBe(true);
    expect(SCH.betreiberStufe2Moeglich("a:bviele-0"), "A verdrängt nur eigene").toBe(false);
    expect(SCH.betreiberStufe2Moeglich("a:bviele-39")).toBe(true);
    SCH.betreiberHerkunftWiderrufen();
    SCH.betreiberHerkunftMerken("a:balt", { anker: "ALT", konten: ["kalt"] });
    for (let i = 1; i < SCH.BETREIBER_HERKUNFT.gesamtSpeicher; i++) SCH.betreiberHerkunftMerken(`a:bf-${i}`, { anker: `F${i}`, konten: [`kf${i}`] });
    SCH.betreiberHerkunftMerken("a:bneu", { anker: "NEU", konten: ["kneu"] });
    expect(SCH.betreiberStufe2Moeglich("a:bneu"), "voll: nichts Neues").toBe(false);
    expect(SCH.betreiberStufe2Durchlassen("a:balt", "ALT"), "voll: Bekanntes bleibt").toBe(true);
  });

  /* ---------- Stufe 2 für Leitungen (LEITUNG_HERKUNFT, Betreiberfreigabe 13.12.): je Bedingung eine Prüfung ---------- */
  /** Leitungscode (Person l1 oder angegeben) mit eingerichtetem zweitem Faktor. */
  async function leitungMitFaktor(raum, personId = "l1", rolle = "leitung") {
    const { hotp, base32Dekodieren, schrittZu } = await import("../server/lib/zweifaktor.mjs");
    const code = await codeAnlegen(raum, rolle, personId);
    const roh = (rumpf, ip) => anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code, ...rumpf }, ip });
    const beg = await roh({ zweifaktorAktion: "beginnen" });
    expect(beg.geheimnis, beg.roh).toBeTruthy();
    const totp = () => { vi.setSystemTime(Date.now() + 30000); return hotp(base32Dekodieren(beg.geheimnis), schrittZu(Date.now())); };
    const fest = await roh({ zweifaktorAktion: "bestaetigen", zweifaktor: totp() });
    expect(fest.status, fest.roh).toBe(200);
    return { code, roh, mitFaktor: (ip) => roh({ zweifaktor: totp() }, ip) };
  }
  afterEach(() => SCH.leitungHerkunftPruefen(SCH.LEITUNG_HERKUNFT.aktiv));

  it("S2-L1 Auslieferungswert (an) und Grenzen: 14 Tage, 32 Herkünfte und 20 Durchlässe je 300 s JE CODE; ausgeschaltet wird nichts vermerkt und nichts durchgelassen", async () => {
    expect(SCH.LEITUNG_HERKUNFT).toMatchObject({ aktiv: true, tage: 14, speicher: 32, versuche: { versuche: 20, fenster: 300 } });
    SCH.leitungHerkunftPruefen(false);
    await raumAnlegen("abn-s2l-aus");
    const l = await leitungMitFaktor("abn-s2l-aus");
    const ip = "10.81.200.1";
    expect((await l.mitFaktor(ip)).status).toBe(200);
    await stufe2(81);
    expect((await l.roh({}, ip)).status, "aus: Stufe 2 wie bisher").toBe(429);
  });

  it("S2-L2 keine Umgehung von Code und Faktor: bekannte Leitungsherkunft kommt in Stufe 2 nur bis zum zweiten Faktor; Token nur mit Faktor; fremde Herkunft, falscher und gesperrter Code warten", async () => {
    SCH.leitungHerkunftPruefen(true);
    const raum = "abn-s2l-an";
    await raumAnlegen(raum);
    const l = await leitungMitFaktor(raum);
    const bekannt = "10.82.200.1";
    expect((await l.mitFaktor(bekannt)).status).toBe(200);
    await stufe2(82);
    const fremd = await l.roh({}, "10.82.200.2");
    expect(fremd.status, `neue Herkunft: Stufe 2 wie bisher: ${fremd.roh}`).toBe(429);
    const ohne = await l.roh({}, bekannt);
    expect(ohne.status, ohne.roh).toBe(401);
    expect(ohne.zweifaktor).toBe("erforderlich");
    expect(ohne.token).toBeUndefined();
    const falschFaktor = await l.roh({ zweifaktor: "000000" }, bekannt);
    expect(falschFaktor.token, "falscher Faktor: keine Sitzung").toBeUndefined();
    const mit = await l.mitFaktor(bekannt);
    expect(mit.status, mit.roh).toBe(200);
    expect(mit.token).toBeTruthy();
    expect((await anmelden("FALS-LEIT-0001", bekannt)).status, "falscher Code von dort").toBe(429);
    await kontoSchreiben(laden(), ablageSchluessel(l.code), { name: "Pruefung", bestand: raum, rolle: "leitung", person: "l1",
      betrieb: 0, mandantId: `m-${raum}`, gesperrt: true, angelegt: "2026-01-01T00:00:00.000Z" });
    expect((await l.roh({}, bekannt)).status, "gesperrter Code von seiner bekannten Herkunft").toBe(429);
  });

  it("S2-L3 keine pauschale Ausnahme nach Rolle oder Herkunft: andere Leitung, Planung mit Faktor und Leitung ohne Faktor von der bekannten Herkunft warten; Planung wird nie vermerkt", async () => {
    SCH.leitungHerkunftPruefen(true);
    const raum = "abn-s2l-rolle";
    await raumAnlegen(raum);
    const a = await leitungMitFaktor(raum);
    const b = await leitungMitFaktor(raum);
    const p = await leitungMitFaktor(raum, "p1", "planer");
    const ohne = await codeAnlegen(raum, "leitung", "l1");
    const ipA = "10.83.200.1", ipP = "10.83.200.2";
    expect((await a.mitFaktor(ipA)).status).toBe(200);
    expect((await p.mitFaktor(ipP)).status).toBe(200);
    await stufe2(83);
    expect((await b.roh({}, ipA)).status, "andere Leitung, Herkunft von A").toBe(429);
    expect((await anmelden(ohne, ipA)).status, "Leitungscode ohne Faktor, Herkunft von A").toBe(429);
    expect((await p.roh({}, ipP)).status, "Planung mit Faktor: keine Ausnahme").toBe(429);
    expect((await a.roh({}, ipA)).status, "A selbst: bis zum Faktor").toBe(401);
  });

  it("S2-L4 Brute-Force-Schutz unverändert: Rateversuche der bekannten Herkunft sperren sie hart, auch für die Leitung; 30 parallele gültige Anmeldungen: höchstens 8 bis zum Faktor, kein Token", async () => {
    SCH.leitungHerkunftPruefen(true);
    const raum = "abn-s2l-rat";
    await raumAnlegen(raum);
    const l = await leitungMitFaktor(raum);
    const ipPar = "10.84.200.1", ipRat = "10.84.200.2";
    expect((await l.mitFaktor(ipPar)).status).toBe(200);
    expect((await l.mitFaktor(ipRat)).status).toBe(200);
    await stufe2(84);
    const r = await Promise.all(Array.from({ length: 30 }, () => l.roh({}, ipPar)));
    expect(r.some((x) => x.token)).toBe(false);
    expect(r.every((x) => x.status === 401 || x.status === 429), r.map((x) => x.status).join()).toBe(true);
    const durch = r.filter((x) => x.status === 401).length;
    expect(durch).toBeGreaterThanOrEqual(1);
    expect(durch, "Bremse je Herkunft bleibt Pflicht").toBeLessThanOrEqual(SCH.GRENZEN.anmelden.versuche);
    for (let i = 0; i < 9; i++) expect((await anmelden(`FALS-LRAT-${i}`, ipRat)).status).toBe(429);
    expect((await l.roh({}, ipRat)).status, "harte Sperre gilt auch für die bekannte Leitungsherkunft").toBe(429);
  });

  it("S2-L5 keine Umgehung über Kopfzeilen: der Server setzt die Herkunft selbst (server.mjs, herkunftBestimmen); ein erfundener Kopf einer fremden Gegenstelle ergibt deren Adresse, nicht die bekannte", () => {
    SCH.leitungHerkunftPruefen(true);
    const v = SCH.vertrauteListe("172.30.0.2");
    const bekannt = SCH.herkunftBestimmen("172.30.0.2", "198.51.100.7", v);
    const gefaelscht = SCH.herkunftBestimmen("203.0.113.9", "198.51.100.7", v);
    expect(gefaelscht).toBe("203.0.113.9");
    const kopf = (ip) => SCH.kennung(new Request("http://x/", { headers: { "x-forwarded-for": ip } }), null);
    for (let q = 0; q < 134; q++) for (let i = 0; i < 9; i++) SCH.sperrversuchZaehlen(`a:kopf-${q}`, 300);
    SCH.leitungHerkunftMerken(kopf(bekannt), { anker: "AK", konten: ["kk"] });
    expect(SCH.leitungStufe2Durchlassen(kopf(bekannt), "AK")).toBe(true);
    expect(SCH.leitungStufe2Durchlassen(kopf(gefaelscht), "AK"), "Kopf einer fremden Gegenstelle").toBe(false);
  });

  it("S2-L6 keine gegenseitige Aussperrung: Grenze und Speicher je Code — eine Leitung, die ihre 20 Durchlässe oder 33 Herkünfte verbraucht, verdrängt oder sperrt keine andere; voller Gesamtspeicher verdrängt nichts", () => {
    SCH.leitungHerkunftPruefen(true);
    for (let q = 0; q < 134; q++) for (let i = 0; i < 9; i++) SCH.sperrversuchZaehlen(`a:aus-${q}`, 300);
    SCH.leitungHerkunftMerken("a:geteilt", { anker: "A", konten: ["ka"] });
    SCH.leitungHerkunftMerken("a:geteilt", { anker: "B", konten: ["kb"] });
    SCH.leitungHerkunftMerken("a:nurB", { anker: "B", konten: ["kb"] });
    const a = Array.from({ length: 25 }, () => SCH.leitungStufe2Durchlassen("a:geteilt", "A"));
    expect(a.filter(Boolean).length, "Grenze je Code").toBe(20);
    expect(SCH.leitungStufe2Durchlassen("a:geteilt", "B"), "B an derselben Herkunft unberührt").toBe(true);
    for (let i = 0; i < 40; i++) { vi.advanceTimersByTime(1); SCH.leitungHerkunftMerken(`a:viele-${i}`, { anker: "A", konten: ["ka"] }); }
    expect(SCH.leitungStufe2Moeglich("a:nurB") && SCH.leitungStufe2Durchlassen("a:nurB", "B"), "B nicht verdrängt").toBe(true);
    expect(SCH.leitungStufe2Moeglich("a:viele-0"), "A verdrängt nur eigene").toBe(false);
    expect(SCH.leitungStufe2Moeglich("a:viele-39")).toBe(true);
    /* Gesamtspeicher voll: Bekanntes bleibt, Neues wird nicht vermerkt. */
    SCH.leitungHerkunftWiderrufen();
    SCH.leitungHerkunftMerken("a:alt", { anker: "ALT", konten: ["kalt"] });
    for (let i = 1; i < SCH.LEITUNG_HERKUNFT.gesamtSpeicher; i++) SCH.leitungHerkunftMerken(`a:f-${i}`, { anker: `F${i}`, konten: [`kf${i}`] });
    SCH.leitungHerkunftMerken("a:neu", { anker: "NEU", konten: ["kneu"] });
    expect(SCH.leitungStufe2Moeglich("a:neu"), "voll: nichts Neues").toBe(false);
    expect(SCH.leitungStufe2Durchlassen("a:alt", "ALT"), "voll: Bekanntes bleibt").toBe(true);
  });

  it("S2-L7 Ablauf und Widerruf: 14 Tage; Beenden der Sitzungen, Anmeldung ohne Faktor oder anderer Anker streichen bzw. passen nicht; Rückweg nach Stufe 2 unverändert", async () => {
    SCH.leitungHerkunftPruefen(true);
    const { sitzungenBeendenWenn } = await import("../server/lib/sitzungen.mjs");
    const raum = "abn-s2l-wid";
    await raumAnlegen(raum);
    const a = await leitungMitFaktor(raum);
    const c = await leitungMitFaktor(raum);
    const ipA = "10.86.200.1", ipC = "10.86.200.2";
    expect((await a.mitFaktor(ipA)).status).toBe(200);
    expect((await c.mitFaktor(ipC)).status).toBe(200);
    await stufe2(86);
    expect((await a.roh({}, ipA)).status).toBe(401);
    expect((await c.roh({}, ipC)).status).toBe(401);
    const kC = ablageSchluessel(c.code);
    expect((await sitzungenBeendenWenn((sit) => sit.konto === kC)).beendet).toBeGreaterThan(0);
    expect((await c.roh({}, ipC)).status, "nach Beenden der Sitzungen").toBe(429);
    expect((await a.roh({}, ipA)).status, "A unberührt").toBe(401);
    expect(SCH.leitungStufe2Durchlassen(SCH.kennung(new Request("http://x/", { headers: { "x-forwarded-for": ipA } }), null), "anderer-anker"),
      "anderer Faktor: kein Durchlass").toBe(false);
    /* Rückweg: Stufe 2 vorbei — gewöhnliche Anmeldung mit Faktor. */
    SCH.sperrversuchZuruecksetzen();
    SCH.leitungHerkunftPruefen(true);
    const neu = await c.mitFaktor(ipC);
    expect(neu.status, neu.roh).toBe(200);
    expect(neu.token).toBeTruthy();
    /* Ablauf: nach 14 Tagen ohne Anmeldung gilt die Herkunft nicht mehr. */
    vi.setSystemTime(Date.now() + 14 * 86400000 + 60000);
    await stufe2(87);
    expect((await c.roh({}, ipC)).status, "nach 14 Tagen").toBe(429);
    /* Widerruf im Speicher je Code */
    SCH.leitungHerkunftMerken("a:w1", { anker: "W1", konten: ["kw1"] });
    SCH.leitungHerkunftMerken("a:w2", { anker: "W2", konten: ["kw2", "kw2alt"] });
    expect(SCH.leitungHerkunftWiderrufen(["kw2alt"])).toBe(1);
    expect(SCH.leitungStufe2Durchlassen("a:w2", "W2")).toBe(false);
    expect(SCH.leitungStufe2Durchlassen("a:w1", "W1")).toBe(true);
    SCH.leitungHerkunftMerken("a:w3", { anker: null, konten: ["kw3"] });
    SCH.leitungHerkunftMerken("a:w4", { anker: "W4", konten: [] });
    expect([SCH.leitungStufe2Moeglich("a:w3"), SCH.leitungStufe2Moeglich("a:w4")]).toEqual([false, false]);
  });
});
