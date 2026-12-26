/* ==========================================================================
   W41-KERNBUGS-SERVER — Regressionstests für die 4 Server-Defekte aus W40-KERNABLAEUFE-AUDIT

   1. server/lib/tausch-gegenseite.mjs: Partnerwechsel (A → B) oder offenes Gesuch ohne Zustimmung von B
      darf bei `vorher.partnerAntwort === undefined` nicht still genehmigt (oder im Zweischritt ohne "offen"
      umgestellt) werden; echte Altbestands-Genehmigung für denselben Partner bleibt unverändert möglich.
   2. server/lib/urlaubskonto.mjs: `jahreswechsel` und `ereignis` schließen `person.anonym === true` aus.
   3. server/lib/urlaubskonto.mjs: `halbtag` weist Tage in bereits abgeschlossenen Monaten mit 409 ab.
   4. server/lib/einladung-stapel.mjs: `postenBearbeiten` prüft vor `einladungAusstellen` explizit `e.ersetzen`
      und ersetzt bei `e.ersetzen !== true` keine inzwischen offene Einladung (auch nach `wiederholen`).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { tauschZustimmungFehler } from "../server/lib/tausch-gegenseite.mjs";
import { bestandFuerRolle, zusammenfuehren, darf } from "../server/lib/rechte.mjs";
import { urlaubskontoAktion } from "../server/lib/urlaubskonto.mjs";
import { urlaubsfristen, halbtagLage } from "../src/lib/fachlogik.js";

describe("1. tausch-gegenseite: Partnerwechsel / offenes Gesuch ohne Zustimmung", () => {
  const person = (id, rolle = "mitarbeiter") => ({
    id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", funktion: "Fachkraft",
    zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], eintritt: "2024-01-01",
    austritt: null, status: "aktiv", qualifikationen: [], wochenstunden: 38.5,
  });
  const basis = (antrag) => ({
    version: 9, stand: 1, session: null,
    mandanten: [{
      id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }],
      personen: [person("a"), person("b"), person("c"), person("pl", "planer")],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 }],
      abweichungen: { "a|2027-03-10": "F", "b|2027-03-10": "S", "c|2027-03-10": "S" },
      abwesenheiten: [], selbstplanung: [], notrufe: [], wuensche: [], ausschreibungen: [], erfassung: {}, nachrichten: [],
      anfragen: [antrag],
    }],
  });
  const PL = { rolle: "planer", person: "pl", betrieb: 0 };
  const putPlaner = (alt, aendern) => {
    const neu = JSON.parse(JSON.stringify(bestandFuerRolle(alt, PL)));
    aendern(neu.mandanten[0].anfragen[0]);
    return zusammenfuehren(alt, neu, PL);
  };

  it("Altbestand mit Partner A: Wechsel A → B ohne Zustimmung von B mit status=genehmigt wird abgewiesen", () => {
    const alt = basis({ id: "t1", personId: "a", partnerId: "b", typ: "tausch", status: "offen", von: "2027-03-10", bis: "2027-03-10", interessenten: [], erstellt: "x" });
    const r = putPlaner(alt, (t) => { t.partnerId = "c"; delete t.partnerAntwort; t.status = "genehmigt"; });
    expect(r.verweigert).toMatch(/Zustimmung der Gegenseite/);
  });

  it("offenes Gesuch ohne Partner: Setzen von partnerId=B ohne Zustimmung mit status=genehmigt wird abgewiesen", () => {
    const alt = basis({ id: "t1", personId: "a", partnerId: null, typ: "tausch", status: "offen", von: "2027-03-10", bis: "2027-03-10", interessenten: [], erstellt: "x" });
    const r = putPlaner(alt, (t) => { t.partnerId = "c"; delete t.partnerAntwort; t.status = "genehmigt"; });
    expect(r.verweigert).toMatch(/Zustimmung der Gegenseite/);
  });

  it("Zweischritt-Umgehung (erst partnerId=B mit partnerAntwort=undefined, status=offen) wird abgewiesen", () => {
    const alt = basis({ id: "t1", personId: "a", partnerId: "b", typ: "tausch", status: "offen", von: "2027-03-10", bis: "2027-03-10", interessenten: [], erstellt: "x" });
    const r = putPlaner(alt, (t) => { t.partnerId = "c"; delete t.partnerAntwort; t.status = "offen"; });
    expect(r.verweigert).toMatch(/neue Zustimmung/);
  });

  it("Altbestand mit Partner A ohne partnerAntwort: selbst Partner A darf bei gleichzeitigem Wechsel auf B nicht „zugestimmt“ setzen", () => {
    const altM = { personen: [{ id: "a" }, { id: "b" }, { id: "c" }], anfragen: [{ id: "t1", personId: "a", partnerId: "b", typ: "tausch", status: "offen" }] };
    const neuM = { ...altM, anfragen: [{ id: "t1", personId: "a", partnerId: "c", typ: "tausch", status: "genehmigt", partnerAntwort: "zugestimmt" }] };
    expect(tauschZustimmungFehler(altM, neuM, "b")).toMatch(/nur die Gegenseite selbst/);
  });

  it("legitimer Wechsel A → B mit partnerAntwort=offen und status=offen bleibt erlaubt", () => {
    const alt = basis({ id: "t1", personId: "a", partnerId: "b", typ: "tausch", status: "offen", von: "2027-03-10", bis: "2027-03-10", interessenten: [], erstellt: "x" });
    const r = putPlaner(alt, (t) => { t.partnerId = "c"; t.partnerAntwort = "offen"; t.status = "offen"; });
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].anfragen[0]).toMatchObject({ partnerId: "c", partnerAntwort: "offen", status: "offen" });
  });

  it("echte Altbestands-Genehmigung für denselben bereits benannten Partner bleibt erlaubt", () => {
    const alt = basis({ id: "t1", personId: "a", partnerId: "b", typ: "tausch", status: "offen", von: "2027-03-10", bis: "2027-03-10", interessenten: [], erstellt: "x" });
    const r = putPlaner(alt, (t) => { t.status = "genehmigt"; });
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].anfragen[0].status).toBe("genehmigt");
  });

  it("offenes Gesuch mit echtem Interessenten: Zuteilung an c mit status=genehmigt ohne partnerAntwort bleibt erlaubt", () => {
    const alt = basis({ id: "t1", personId: "a", partnerId: null, typ: "tausch", status: "offen", von: "2027-03-10", bis: "2027-03-10", interessenten: ["c"], erstellt: "x" });
    const r = putPlaner(alt, (t) => { t.partnerId = "c"; delete t.partnerAntwort; t.status = "genehmigt"; });
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].anfragen[0]).toMatchObject({ partnerId: "c", status: "genehmigt" });
  });

  it("Planer darf keine fremde Person c nachträglich in interessenten eines offenen Gesuchs eintragen", () => {
    const alt = basis({ id: "t1", personId: "a", partnerId: null, typ: "tausch", status: "offen", von: "2027-03-10", bis: "2027-03-10", interessenten: [], erstellt: "x" });
    const r = putPlaner(alt, (t) => { t.interessenten = ["c"]; });
    expect(r.verweigert).toMatch(/nur die Person selbst/);
  });

  it("Planer darf kein neues Tauschgesuch mit vorbelegten fremden interessenten anlegen", () => {
    const alt = basis({ id: "t0", personId: "a", partnerId: null, typ: "tausch", status: "offen", von: "2027-03-10", bis: "2027-03-10", interessenten: [], erstellt: "x" });
    const neu = JSON.parse(JSON.stringify(bestandFuerRolle(alt, PL)));
    neu.mandanten[0].anfragen.push({ id: "t2", personId: "a", partnerId: null, typ: "tausch", status: "offen", von: "2027-03-11", bis: "2027-03-11", interessenten: ["c"], erstellt: "x" });
    const r = zusammenfuehren(alt, neu, PL);
    expect(r.verweigert).toMatch(/nur die Person selbst/);
  });

  it("Kollege c darf sich selbst weiter in interessenten eintragen", () => {
    const alt = basis({ id: "t1", personId: "a", partnerId: null, typ: "tausch", status: "offen", von: "2027-03-10", bis: "2027-03-10", interessenten: [], erstellt: "x" });
    const C = { rolle: "mitarbeiter", person: "c", betrieb: 0 };
    const neu = JSON.parse(JSON.stringify(bestandFuerRolle(alt, C)));
    neu.mandanten[0].anfragen[0].interessenten = ["c"];
    const r = zusammenfuehren(alt, neu, C);
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].anfragen[0].interessenten).toEqual(["c"]);
  });
});

describe("2. urlaubskonto: anonymisierte Personen ausgeschlossen", () => {
  const JETZT = new Date("2028-01-15T09:00:00Z");
  const HEUTE = "2028-01-15";
  const person = (id, rolle, extra = {}) => ({
    id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
    eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    urlaubsanspruch: 30, urlaubsuebertrag: 0, ...extra,
  });
  const betrieb = () => ({
    id: "m1", name: "Haus", einheiten: [{ id: "e1" }], dienstarten: [],
    einstellungen: { urlaubsfristen: { ab: 2027, halbeTage: { grundlage: "TV § 3" } } },
    abwesenheiten: [], abweichungen: {}, nachrichten: [], anfragen: [],
    personen: [person("l1", "leitung"), person("aktiv", "mitarbeiter"), person("anon", "mitarbeiter", { anonym: true })],
  });
  const aktion = (m, rumpf) => urlaubskontoAktion(m, rumpf, { personId: "l1", name: "VL", rolle: "leitung" }, (r) => darf("leitung", r),
    { jetzt: JETZT, heute: HEUTE, fristen: urlaubsfristen, arbeitstag: halbtagLage });

  it("jahreswechsel legt kein Urlaubskonto/Ereignis für anonymisierte Personen an", () => {
    const r = aktion(betrieb(), { aktion: "jahreswechsel" });
    expect(r.status).toBeUndefined();
    expect(r.ereignisse.map((e) => e.personId)).toEqual(["l1", "aktiv"]);
    expect(r.mandant.urlaubskonten.anon).toBeUndefined();
    expect(r.mandant.urlaubskonten.aktiv.ereignisse).toHaveLength(1);
  });

  it("ereignis weist anonymisierte Personen mit 404 ab und legt kein Konto an", () => {
    const m = betrieb();
    const r = aktion(m, { aktion: "ereignis", personId: "anon", ereignis: { typ: "korrektur", jahr: 2027, art: "mindest", tage: 1, grund: "Test" } });
    expect(r).toMatchObject({ status: 404 });
    expect(m.urlaubskonten).toBeUndefined();
  });
});

describe("3. urlaubskonto: halbtag respektiert Monatsabschluss", () => {
  const JETZT = new Date("2028-01-15T09:00:00Z");
  const HEUTE = "2028-01-15";
  const MO_FR = [{ ab: "2020-01-01", tage: [0, 1, 2, 3, 4] }];
  const betrieb = (monatsabschluss = {}) => ({
    id: "m1", name: "Haus", einheiten: [{ id: "e1" }], dienstarten: [],
    einstellungen: { urlaubsfristen: { ab: 2027, halbeTage: { grundlage: "TV § 3" } } },
    monatsabschluss, abwesenheiten: [], abweichungen: {}, nachrichten: [], anfragen: [],
    personen: [
      { id: "l1", vorname: "VL", nachname: "NL", rolle: "leitung", bereich: "e1", status: "aktiv", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], urlaubsanspruch: 30 },
      { id: "x", vorname: "VX", nachname: "NX", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], urlaubsanspruch: 30, arbeitszeitverteilung: MO_FR },
    ],
    urlaubskonten: { x: { ereignisse: [{ id: "a1", typ: "aufteilung", jahr: 2027, tage: { mindest: 20, vertrag: 10 }, am: "2027-01-02T09:00:00.000Z", von: { personId: "l1", rolle: "leitung" } }] } },
  });
  const halb = (m, datum) => urlaubskontoAktion(m, { aktion: "ereignis", personId: "x", ereignis: { typ: "halbtag", datum } },
    { personId: "l1", name: "VL", rolle: "leitung" }, (r) => darf("leitung", r),
    { jetzt: JETZT, heute: HEUTE, fristen: urlaubsfristen, arbeitstag: halbtagLage });

  it("abgeschlossener Monat: halbtag wird mit 409 abgewiesen", () => {
    const r = halb(betrieb({ "2027-03": { abgeschlossen: true } }), "2027-03-02");
    expect(r).toMatchObject({ status: 409, grund: expect.stringMatching(/2027-03.*abgeschlossen/) });
  });

  it("offener Monat: halbtag bleibt möglich", () => {
    const r = halb(betrieb({ "2027-03": { abgeschlossen: false } }), "2027-03-02");
    expect(r.status).toBeUndefined();
    expect(r.ereignisse).toHaveLength(1);
    expect(r.ereignisse[0]).toMatchObject({ typ: "halbtag", datum: "2027-03-02" });
  });
});

describe("4. einladung-stapel: postenBearbeiten ersetzt ohne e.ersetzen keine offene Einladung", () => {
  const T0 = Date.parse("2026-12-18T09:00:00Z");
  const WIRT = "127.0.0.1:3000";
  const ENV_KEYS = ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_BASIS", "CENTRIC_EINLADUNG_STAPEL"];
  const envBackup = {};
  let wurzel, laden, B, ES, MB, EINL, schutz, K, ablageSchluessel, daten, einladungHandler, stapelHandler;
  let nr = 0;

  const anfrage = async (handler, pfad, { rumpf, token } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.41.${Math.floor(nr / 250)}.${(nr % 250) + 1}` };
    if (token) kopf.authorization = `Bearer ${token}`;
    const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf || {}) }), {});
    const text = await a.text();
    let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
    return { status: a.status, roh: text, ...d };
  };
  const person = (id, rolle, extra = {}) => ({
    id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
    status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra,
  });
  async function raumAnlegen(raum, mid, personen) {
    const store = laden();
    await B.bestandSchreiben(store, raum, {
      version: 9, stand: 1, session: null,
      mandanten: [{ id: mid, name: `Betrieb ${raum}`, status: "aktiv", tarif: "pro", einheiten: [{ id: "e1" }], standorte: [],
        dienstarten: [{ id: "F", name: "F" }], personen, abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] }],
    }, { durch: "Pruefung" });
    for (const p of personen) {
      const an = MB.personAdresse(p);
      if (an) await store.setJSON(MB.bestaetigtSchluessel(raum, mid, p.id), { adresse: MB.adressWert(an), am: new Date().toISOString() });
    }
  }
  async function leitungToken(code, raum, mid) {
    await K.kontoSchreiben(laden(), ablageSchluessel(code), {
      name: "Testleitung", bestand: raum, rolle: "leitung", person: "l1",
      betrieb: 0, mandantId: mid, demo: false, angelegt: "2026-01-01T00:00:00.000Z",
    });
    const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
    expect(a.token, a.roh).toBeTruthy();
    return a.token;
  }

  beforeAll(async () => {
    for (const k of ENV_KEYS) envBackup[k] = process.env[k];
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w41-stapel-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w41-kernbugs-server-0123456789";
    process.env.CENTRIC_BASIS = "https://app.example.invalid";
    process.env.CENTRIC_EINLADUNG_STAPEL = "true";

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
    ES = await import("../server/lib/einladung-stapel.mjs");
    MB = await import("../server/lib/mailbestaetigung.mjs");
    EINL = await import("../server/lib/einladungen.mjs");
    schutz = await import("../server/lib/schutz.mjs");
    K = await import("../server/lib/konten.mjs");
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    daten = (await import("../server/funktionen/daten.mjs")).default;
    einladungHandler = (await import("../server/funktionen/einladung.mjs")).default;
    stapelHandler = (await import("../server/funktionen/einladung-stapel.mjs")).default;

    for (const art of Object.keys(schutz.GRENZEN)) {
      if (art === "einladung" || art === "einladung-nachweis") continue;
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    }
  });
  afterAll(async () => {
    vi.useRealTimers();
    ES.stapelMailWeg();
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    await rm(wurzel, { recursive: true, force: true });
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    ES._tokenLeeren();
  });

  it("nach wiederholen mit ersetzen=false wird eine inzwischen manuell ausgestellte offene Einladung nicht ersetzt", async () => {
    const raum = "w41-stapel-nicht-ersetzen";
    const mid = "m-w41-1";
    const gesendet = [];
    ES.stapelMailWeg(async (an) => { gesendet.push(an); return { ok: true }; }, () => true);
    await raumAnlegen(raum, mid, [person("l1", "leitung"), person("p1", "mitarbeiter")]);
    const code = "W41A-LEIT-0001";
    let token = await leitungToken(code, raum, mid);

    const start = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token, rumpf: { aktion: "start", personIds: ["p1"], ersetzen: false, bestaetigung: { zugangscode: code } },
    });
    expect(start.status, start.roh).toBe(200);
    expect((await anfrage(stapelHandler, "/api/einladung/stapel", { token, rumpf: { aktion: "status" } })).stapel.posten[0])
      .toMatchObject({ stand: "fehler", grund: "keine-adresse" });

    // Adresse nachtragen & bestätigen, dann manuell eine offene Einladung ausstellen.
    await raumAnlegen(raum, mid, [person("l1", "leitung"), person("p1", "mitarbeiter", { email: "p1@example.invalid" })]);
    vi.setSystemTime(Date.now() + 601_000);
    token = await leitungToken(code, raum, mid);
    const manuell = await anfrage(einladungHandler, "/api/einladung", { token, rumpf: { personId: "p1", bestaetigung: { zugangscode: code } } });
    expect(manuell.status, manuell.roh).toBe(200);

    // Fehler wiederholen & Stapellauf starten: bestehende Einladung darf nicht still ersetzt werden.
    expect((await anfrage(stapelHandler, "/api/einladung/stapel", { token, rumpf: { aktion: "wiederholen" } })).status).toBe(200);
    vi.setSystemTime(Date.now() + 601_000);
    await ES.stapelLauf(laden(), { mail: async (an) => { gesendet.push(an); return { ok: true }; } });

    expect(gesendet).toHaveLength(0);
    token = await leitungToken(code, raum, mid);
    const status = await anfrage(stapelHandler, "/api/einladung/stapel", { token, rumpf: { aktion: "status" } });
    expect(status.stapel.posten[0]).toMatchObject({ stand: "uebersprungen", grund: "offene-einladung" });

    const offen = await EINL.offeneEinladungen(laden(), { raum, mandantId: mid, personId: "p1" });
    expect(offen.map((x) => x.id)).toEqual([manuell.id]);
  });

  it("mit ersetzen=true wird eine inzwischen offene Einladung weiterhin bewusst ersetzt", async () => {
    const raum = "w41-stapel-ersetzen";
    const mid = "m-w41-2";
    const gesendet = [];
    ES.stapelMailWeg(async (an) => { gesendet.push(an); return { ok: true }; }, () => true);
    await raumAnlegen(raum, mid, [person("l1", "leitung"), person("p1", "mitarbeiter")]);
    const code = "W41B-LEIT-0002";
    let token = await leitungToken(code, raum, mid);

    const start = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token, rumpf: { aktion: "start", personIds: ["p1"], ersetzen: true, bestaetigung: { zugangscode: code } },
    });
    expect(start.status, start.roh).toBe(200);

    await raumAnlegen(raum, mid, [person("l1", "leitung"), person("p1", "mitarbeiter", { email: "p1@example.invalid" })]);
    vi.setSystemTime(Date.now() + 601_000);
    token = await leitungToken(code, raum, mid);
    const manuell = await anfrage(einladungHandler, "/api/einladung", { token, rumpf: { personId: "p1", bestaetigung: { zugangscode: code } } });
    expect(manuell.status, manuell.roh).toBe(200);

    expect((await anfrage(stapelHandler, "/api/einladung/stapel", { token, rumpf: { aktion: "wiederholen" } })).status).toBe(200);
    vi.setSystemTime(Date.now() + 601_000);
    await ES.stapelLauf(laden(), { mail: async (an) => { gesendet.push(an); return { ok: true }; } });

    expect(gesendet).toEqual(["p1@example.invalid"]);
    token = await leitungToken(code, raum, mid);
    const status = await anfrage(stapelHandler, "/api/einladung/stapel", { token, rumpf: { aktion: "status" } });
    expect(status.stapel.zaehler.gesendet).toBe(1);

    const offen = await EINL.offeneEinladungen(laden(), { raum, mandantId: mid, personId: "p1" });
    expect(offen).toHaveLength(1);
    expect(offen[0].id).not.toBe(manuell.id);
  });

  it("auch wenn der Stapel selbst zuvor E1 ausstellte: wird inzwischen manuell E2 ausgestellt, ersetzt ersetzen=false E2 nicht", async () => {
    const raum = "w41-stapel-fremd-nach-eigener";
    const mid = "m-w41-3";
    const gesendet = [];
    ES.stapelMailWeg(async () => ({ ok: false, klasse: "dauerhaft" }), () => true);
    await raumAnlegen(raum, mid, [person("l1", "leitung"), person("p1", "mitarbeiter", { email: "p1@example.invalid" })]);
    const code = "W41C-LEIT-0003";
    let token = await leitungToken(code, raum, mid);

    expect((await anfrage(stapelHandler, "/api/einladung/stapel", {
      token, rumpf: { aktion: "start", personIds: ["p1"], ersetzen: false, bestaetigung: { zugangscode: code } },
    })).status).toBe(200);
    vi.setSystemTime(Date.now() + 601_000);
    await ES.stapelLauf(laden(), { mail: async () => ({ ok: false, klasse: "dauerhaft" }) });

    // Stapel hat p.einladung = E1 gesetzt und auf versand-dauerhaft gestellt.
    token = await leitungToken(code, raum, mid);
    expect((await anfrage(stapelHandler, "/api/einladung/stapel", { token, rumpf: { aktion: "status" } })).stapel.posten[0])
      .toMatchObject({ stand: "fehler", grund: "versand-dauerhaft" });

    // Leitung stellt manuell eine neue Einladung E2 aus (widerruft E1).
    vi.setSystemTime(Date.now() + 601_000);
    token = await leitungToken(code, raum, mid);
    const manuell = await anfrage(einladungHandler, "/api/einladung", { token, rumpf: { personId: "p1", bestaetigung: { zugangscode: code } } });
    expect(manuell.status, manuell.roh).toBe(200);

    // Nach wiederholen darf der Stapel E2 NICHT still ersetzen.
    expect((await anfrage(stapelHandler, "/api/einladung/stapel", { token, rumpf: { aktion: "wiederholen" } })).status).toBe(200);
    vi.setSystemTime(Date.now() + 601_000);
    await ES.stapelLauf(laden(), { mail: async (an) => { gesendet.push(an); return { ok: true }; } });

    expect(gesendet).toHaveLength(0);
    token = await leitungToken(code, raum, mid);
    expect((await anfrage(stapelHandler, "/api/einladung/stapel", { token, rumpf: { aktion: "status" } })).stapel.posten[0])
      .toMatchObject({ stand: "uebersprungen", grund: "offene-einladung" });
    const offen = await EINL.offeneEinladungen(laden(), { raum, mandantId: mid, personId: "p1" });
    expect(offen.map((x) => x.id)).toEqual([manuell.id]);
  });
});
