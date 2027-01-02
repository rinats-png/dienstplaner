/* ==========================================================================
   W26 / W02 — REGISTRIERUNG, ZUGANG & ROLLEN
   Ziel-IDs: 02.03, 02.04, 02.05, 03.01, 03.03, 03.07, 08.01, 08.02, 08.04, 68, 69

   Prüft:
   1. Demo-Sitzungen auf GET /zustellung/mailbestaetigung (200 neutral statt 400)
      und SP.mailBestaetigungStand() — ohne Sicherheitsprüfung für echte Konten,
      POST-Wege oder gefälschte demo:true-Sitzungen außerhalb demo-* abzuschwächen.
   2. Echten Nicht-Demo-MA- vs. BR-Zugriff gegen server/lib/sicht.mjs,
      GET /api/bestand und GET /api/br-auswertung (inkl. Entwurfsfilter,
      betriebsweite Summen/Bedarf, PII-Maskierung, BR-Auswertung).
   3. 08.01 (Rollenmodell/Altrolle), 08.02 (BR-Geltungsbereich),
      08.04 (Einzelrecht Lohnfreigabe fail-closed), 69 (2FA fail-closed).

   Streng lokal, Wegwerfablage, keine Netzaufrufe, keine Kundendaten.
   ========================================================================== */
// zeit-ok: Die Handlerwege laufen auf der echten Uhr (Sitzungen, laufenderTag); Fristen werden über relative Tage (addDays) gebildet.

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const post = vi.hoisted(() => ({ mails: [] }));
vi.mock("../server/lib/post.mjs", async (original) => ({
  ...(await original()),
  sendeMail: async (an, betreff, text) => {
    post.mails.push({ an, betreff, text });
    return { ok: true, trocken: true };
  },
}));

const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const DEMO_RAUM = "demo-w02-zugang";
const REAL_RAUM = "real-w02-zugang";

let datenDir, zustandDir, store;
let datenHandler, zustellungHandler;
let bestandMod, kontenMod, sitzungenMod, codesMod;
let rechteMod, sichtMod, planfreigabeMod, zweifaktorMod, lohnPersonMod, regelwerkMod, brAuswertungMod;
let nr = 0;

const ip = () => `10.26.${Math.floor(++nr / 250) % 250}.${(nr % 250) + 1}`;

async function call(handler, pfad, { method = "GET", token = null, body = undefined } = {}) {
  const headers = { host: WIRT, origin: EIGEN, "x-forwarded-for": ip() };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const resp = await handler(new Request(`${EIGEN}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }), {});
  const text = await resp.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* kein JSON */ }
  return { status: resp.status, text, json };
}

function erzeugeBestand(mandantId, { planFreigabePflicht = true, brEntwurfVerbergen = false, freigaben = undefined } = {}) {
  const heute = planfreigabeMod.laufenderTag();
  const zukunftTag = regelwerkMod.addDays(heute, 45);
  const zukunftMonat = zukunftTag.slice(0, 7);
  const vergangenTag = regelwerkMod.addDays(heute, -5);
  const laufenderMonat = heute.slice(0, 7);
  const freigabeStand = freigaben !== undefined
    ? freigaben
    : { [laufenderMonat]: { stand: 1, zeit: "2026-12-01T00:00:00.000Z", durch: "Planung" } };
  return {
    version: 9,
    stand: 1,
    session: null,
    mandanten: [{
      id: mandantId,
      name: "Synthetik W02 GmbH",
      branche: "pflege",
      tarif: "basis",
      status: "aktiv",
      standorte: [{ id: "s1", name: "Nord" }],
      einheiten: [
        { id: "e1", name: "Station A", standortId: "s1", bedarf: { F: 2, S: 1 } },
        { id: "e2", name: "Station B", standortId: "s1", bedarf: { F: 3 } },
      ],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      einstellungen: {
        planFreigabePflicht,
        ...(brEntwurfVerbergen ? { brEntwurfVerbergen: true } : {}),
      },
      freigaben: freigabeStand,
      personen: [
        { id: "p-lt", vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", email: "lt@w02.example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p-pl", vorname: "Pia", nachname: "Planung", rolle: "planer", bereich: "ALLE", status: "aktiv", email: "pl@w02.example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
          lohnfreigabe: { am: "2026-12-01T00:00:00.000Z", von: "p-lt", rolle: "leitung", kennung: "lf-1", buch: "gen-geheim", betreiberFreigabe: { status: "freigegeben", seit: "2026-12-01" } } },
        { id: "p-ma1", vorname: "Max", nachname: "Mitarbeit", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", email: "ma1@w02.example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p-ma2", vorname: "Mila", nachname: "Fremd", rolle: "mitarbeiter", bereich: "e2", status: "aktiv", email: "ma2@w02.example.invalid", iban: "DE00SYNTHIBAN999999", notiz: "GEHEIME-NOTIZ-MA2", mutterschutz: true, schwerbehindert: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
        { id: "p-br", vorname: "Bea", nachname: "Rat", rolle: "betriebsrat", bereich: "ALLE", status: "aktiv", email: "br@w02.example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p-m3", vorname: "Tim", nachname: "Drei", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p-m4", vorname: "Lea", nachname: "Vier", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p-m5", vorname: "Jan", nachname: "Fuenf", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      abwesenheiten: [
        { id: "ab-fremd", personId: "p-ma2", art: "krank", von: vergangenTag, bis: vergangenTag, notiz: "SENSIBLE-KRANK-NOTIZ" },
      ],
      krankmeldungen: [
        { id: "km-1", personId: "p-ma2", von: vergangenTag, bis: vergangenTag, notiz: "KM-GEHEIM", status: "offen" },
      ],
      abweichungen: {
        [`p-ma1|${heute}`]: "F",
        [`p-ma1|${zukunftTag}`]: "F",
        [`p-ma2|${zukunftTag}`]: "F",
      },
      planstaende: {
        [laufenderMonat]: { [`p-ma1|${heute}`]: "F" },
        [zukunftMonat]: { [`p-ma2|${zukunftTag}`]: "F" },
      },
      unterschreitungen: [
        { datum: heute, dienstId: "F", grund: "Sichtbar heute" },
        { datum: zukunftTag, dienstId: "F", grund: "Entwurf-Unterdeckung" },
      ],
      ausschreibungen: [
        { id: "au-entwurf", datum: zukunftTag, dienstId: "F", vergebenAn: "p-ma1", vergebenZeit: "2026-12-20T08:00:00.000Z", bewerbungen: [{ personId: "p-ma2" }] },
      ],
      postenPlan: {
        [`p-ma1|${heute}`]: { postenId: "po1" },
        [`p-ma1|${zukunftTag}`]: { postenId: "po2" },
      },
      erfassung: {
        [`p-ma1|${vergangenTag}`]: { start: "06:00", ende: "14:00", bestaetigt: true },
        [`p-ma2|${vergangenTag}`]: { start: "06:00", ende: "14:00", bestaetigt: true },
      },
      urlaubskonten: {
        "p-ma1": { rest: 10 },
        "p-ma2": { rest: 22 },
      },
      bestaetigungen: [
        { id: "b1", personId: "p-ma2", datum: vergangenTag, stufe: "warnung", befunde: [{ regel: "ruhezeit" }], grund: "GEHEIMGRUND" },
      ],
      nachrichten: [
        { id: "n-heute", personId: "p-ma1", art: "info", titel: "Heute", tag: heute },
        { id: "n-entwurf", personId: "p-ma1", art: "planGeaendert", titel: "Entwurf-Dienst", tag: zukunftTag },
      ],
      anfragen: [],
      notrufe: [],
      dienstbuch: [],
      _metaTest: { zukunftTag, heute, laufenderMonat, zukunftMonat, vergangenTag },
    }],
  };
}

async function tokenErstellen({ bestand, mandantId, rolle, person, name, demo = false, zweifaktor = false, einheit = undefined }) {
  const { token } = await sitzungenMod.sitzungAnlegen({
    bestand,
    name: name || rolle,
    rolle,
    person,
    betrieb: 0,
    ...(mandantId !== undefined ? { mandantId } : {}),
    ...(einheit !== undefined ? { einheit } : {}),
    demo,
    zweifaktor,
  }, 1000 * 60 * 60);
  return token;
}

const TOK = {};

beforeAll(async () => {
  datenDir = await mkdtemp(path.join(tmpdir(), "centric-w26-w02-daten-"));
  zustandDir = await mkdtemp(path.join(tmpdir(), "centric-w26-w02-zustand-"));
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w26-w02-nur-zum-pruefen-0123456789abcdef";
  process.env.CENTRIC_DEMO = "true";
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_LOHN_FREIGABE_PERSON;
  delete process.env.CENTRIC_TESTRAUM_MAIL;

  const { getStore } = await import("../server/lib/ablage.mjs");
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  store = getStore({ name: "centric", consistency: "strong" });
  bestandMod = await import("../server/lib/bestand.mjs");
  kontenMod = await import("../server/lib/konten.mjs");
  sitzungenMod = await import("../server/lib/sitzungen.mjs");
  codesMod = await import("../server/lib/codes.mjs");
  rechteMod = await import("../server/lib/rechte.mjs");
  sichtMod = await import("../server/lib/sicht.mjs");
  planfreigabeMod = await import("../server/lib/planfreigabe.mjs");
  zweifaktorMod = await import("../server/lib/betreiber-zweifaktor.mjs");
  lohnPersonMod = await import("../server/lib/lohnfreigabe-person.mjs");
  regelwerkMod = await import("../server/lib/regelwerk.mjs");
  brAuswertungMod = await import("../server/lib/br-auswertung.mjs");

  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  zustellungHandler = (await import("../server/funktionen/zustellung.mjs")).default;

  await bestandMod.bestandSchreiben(store, DEMO_RAUM, erzeugeBestand("m-demo"));
  await bestandMod.bestandSchreiben(store, REAL_RAUM, erzeugeBestand("m-real"));

  await kontenMod.kontoSchreiben(store, "hash-demo-w02-ma-ohne", {
    id: "d-w02-ma-ohne", name: "Demo MA ohne Person", bestand: DEMO_RAUM,
    rolle: "mitarbeiter", person: null, betrieb: 0, mandantId: "m-demo",
    demo: true, gruppe: "Test", angelegt: "2026-01-01T00:00:00.000Z",
  });
  const demoLogin = await call(datenHandler, "/api/demo", { method: "POST", body: { id: "d-w02-ma-ohne" } });
  expect(demoLogin.status, demoLogin.text).toBe(200);
  TOK.demoOhnePerson = demoLogin.json.token;

  TOK.demoMitPerson = await tokenErstellen({ bestand: DEMO_RAUM, mandantId: "m-demo", rolle: "leitung", person: "p-lt", demo: true });
  TOK.realBetreiber = await tokenErstellen({ bestand: REAL_RAUM, mandantId: null, rolle: "betreiber", person: null, demo: false });
  TOK.realOhnePerson = await tokenErstellen({ bestand: REAL_RAUM, mandantId: "m-real", rolle: "mitarbeiter", person: null, demo: false });
  TOK.forgedDemo = await tokenErstellen({ bestand: REAL_RAUM, mandantId: "m-real", rolle: "mitarbeiter", person: null, demo: true });
  TOK.realMa = await tokenErstellen({ bestand: REAL_RAUM, mandantId: "m-real", rolle: "mitarbeiter", person: "p-ma1", demo: false });
  TOK.realBr = await tokenErstellen({ bestand: REAL_RAUM, mandantId: "m-real", rolle: "betriebsrat", person: "p-br", demo: false });
  TOK.realLtNo2fa = await tokenErstellen({ bestand: REAL_RAUM, mandantId: "m-real", rolle: "leitung", person: "p-lt", demo: false, zweifaktor: false });
  TOK.forgedDemoLt = await tokenErstellen({ bestand: REAL_RAUM, mandantId: "m-real", rolle: "leitung", person: "p-lt", demo: true, zweifaktor: false });
  TOK.escMaToLt = await tokenErstellen({ bestand: REAL_RAUM, mandantId: "m-real", rolle: "mitarbeiter", person: "p-lt", demo: false, zweifaktor: false });
  TOK.escMaToLtStatus = await tokenErstellen({ bestand: REAL_RAUM, mandantId: "m-real", rolle: "mitarbeiter", person: "p-lt", demo: false, zweifaktor: false });
});

afterAll(async () => {
  delete process.env.CENTRIC_MAILBESTAETIGUNG;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_LOHN_FREIGABE_PERSON;
  await rm(datenDir, { recursive: true, force: true });
  await rm(zustandDir, { recursive: true, force: true });
});

beforeEach(() => {
  post.mails.length = 0;
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_LOHN_FREIGABE_PERSON;
});

describe("Demo GET /zustellung/mailbestaetigung & SP.mailBestaetigungStand", () => {
  it("Demo-Sitzung ohne Person liefert 200 neutral statt 400 (auch mit Person keine Mailadresse/Quote)", async () => {
    const rOhne = await call(zustellungHandler, "/zustellung/mailbestaetigung", { token: TOK.demoOhnePerson });
    expect(rOhne.status, rOhne.text).toBe(200);
    expect(rOhne.json).toEqual({ modus: "angebot", adresse: false, bestaetigt: false, ausstehend: false, demo: true });

    const rMit = await call(zustellungHandler, "/zustellung/mailbestaetigung", { token: TOK.demoMitPerson });
    expect(rMit.status, rMit.text).toBe(200);
    expect(rMit.json).toEqual({ modus: "angebot", adresse: false, bestaetigt: false, ausstehend: false, demo: true });
    expect(rMit.json.quote).toBeUndefined();
    expect(rMit.text).not.toContain("example.invalid");
  });

  it("Schalter aus und falsche HTTP-Methode bleiben auch in der Demo 404", async () => {
    process.env.CENTRIC_MAILBESTAETIGUNG = "aus";
    expect((await call(zustellungHandler, "/zustellung/mailbestaetigung", { token: TOK.demoOhnePerson })).status).toBe(404);
    process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
    expect((await call(zustellungHandler, "/zustellung/mailbestaetigung", { method: "POST", token: TOK.demoOhnePerson, body: {} })).status).toBe(404);
  });

  it("POST-Wege in der Demo sowie echte Konten und gefaelschte demo-Tokens bleiben streng geschuetzt", async () => {
    expect((await call(zustellungHandler, "/zustellung/mailbestaetigung/anfordern", { method: "POST", token: TOK.demoOhnePerson, body: {} })).status).toBe(400);
    const anfDemo = await call(zustellungHandler, "/zustellung/mailbestaetigung/anfordern", { method: "POST", token: TOK.demoMitPerson, body: {} });
    expect(anfDemo.status).toBe(409);
    expect(anfDemo.json?.grund).toBe("testraum");
    expect(post.mails).toEqual([]);

    expect((await call(zustellungHandler, "/zustellung/mailbestaetigung", { token: TOK.realBetreiber })).status).toBe(400);
    expect((await call(zustellungHandler, "/zustellung/mailbestaetigung", { token: TOK.realOhnePerson })).status).toBe(400);
    expect((await call(zustellungHandler, "/zustellung/mailbestaetigung", { token: TOK.forgedDemo })).status).toBe(400);
  });

  it("SP.mailBestaetigungStand() ruft in Demo-Sitzungen keinen Mailbestaetigungs-Endpunkt auf", async () => {
    vi.resetModules();
    const aufrufe = [];
    const mem = () => {
      const m = new Map();
      return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
    };
    const resp = (status, d) => ({ status, ok: status < 400, json: async () => d, headers: { get: () => null } });
    globalThis.localStorage = mem();
    globalThis.sessionStorage = mem();
    Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: {} });
    globalThis.window = { addEventListener: () => {}, removeEventListener: () => {}, location: { reload: () => {} } };
    globalThis.document = { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" };
    globalThis.fetch = (url) => {
      aufrufe.push(url);
      if (url === "/api/demo") return Promise.resolve(resp(200, { token: "t-demo", name: "D", rolle: "mitarbeiter", person: null, betrieb: 0, demo: true }));
      if (url === "/zustellung/schluessel") return Promise.resolve(resp(200, { vapid: null, mail: false, mailbestaetigung: true }));
      if (url === "/zustellung/mailbestaetigung") return Promise.resolve(resp(400, { fehler: "darf nicht gerufen werden" }));
      return Promise.resolve(resp(404, {}));
    };
    const SP = await import("../src/speicher.js");
    await SP.demoOeffnen("d-w02-ma-ohne", false);
    expect(await SP.mailBestaetigungStand()).toBeNull();
    expect(aufrufe).not.toContain("/zustellung/mailbestaetigung");
    expect(aufrufe).not.toContain("/zustellung/schluessel");
  });
});

describe("Echter Nicht-Demo MA vs. BR gegen sicht.mjs, /api/bestand und /api/br-auswertung", () => {
  it("echter MA: Entwuerfe verborgen, betriebsweiter Bedarf & fremde PII/Ist-Daten entfernt, BR-Auswertung 403", async () => {
    const r = await call(datenHandler, "/api/bestand", { token: TOK.realMa });
    expect(r.status, r.text).toBe(200);
    const m = r.json.bestand.mandanten[0];
    const heute = planfreigabeMod.laufenderTag();
    const zukunftTag = regelwerkMod.addDays(heute, 45);
    const vergangenTag = regelwerkMod.addDays(heute, -5);

    expect(m.sichtEntwuerfe).toEqual({ heute });
    expect(m.abweichungen[`p-ma1|${heute}`]).toBe("F");
    expect(m.abweichungen[`p-ma1|${zukunftTag}`]).toBeUndefined();
    expect(m.abweichungen[`p-ma2|${zukunftTag}`]).toBeUndefined();
    expect(m.postenPlan[`p-ma1|${heute}`]).toEqual({ postenId: "po1" });
    expect(m.postenPlan[`p-ma1|${zukunftTag}`]).toBeUndefined();
    expect(m.unterschreitungen.map((u) => u.datum)).toEqual([heute]);
    expect(m.ausschreibungen[0].vergebenAn).toBeNull();
    expect(m.ausschreibungen[0].vergebenZeit).toBeNull();
    expect(m.nachrichten.map((n) => n.id)).toEqual(["n-heute"]);
    expect(m.entwuerfe).toBeUndefined();
    expect(m.entwurfAbweichungen).toBeUndefined();

    // Keine betriebsweiten Bedarfs-/Bestätigungs-/Fremd-Ist-Summen für MA
    expect(m.einheiten.every((e) => e.bedarf === undefined)).toBe(true);
    expect(m.bestaetigungen).toEqual([]);
    expect(Object.keys(m.erfassung)).toEqual([`p-ma1|${vergangenTag}`]);
    expect(Object.keys(m.urlaubskonten)).toEqual(["p-ma1"]);
    expect(m.krankmeldungen).toEqual([]);
    const fremd = m.personen.find((p) => p.id === "p-ma2");
    expect(fremd.iban).toBeUndefined();
    expect(fremd.email).toBeUndefined();
    expect(fremd.notiz).toBeUndefined();
    expect(fremd.mutterschutz).toBeUndefined();
    expect(fremd.schwerbehindert).toBeUndefined();
    expect(m.abwesenheiten[0].art).toBe("abwesend");
    expect(m.abwesenheiten[0].notiz).toBeUndefined();

    // Dokumentiertes Übergangsverhalten: Ohne aktive Planfreigabe bleibt entwurfVerbergenFuer false
    const altBetrieb = erzeugeBestand("m-alt", { planFreigabePflicht: false, freigaben: {} }).mandanten[0];
    expect(planfreigabeMod.entwurfVerbergenFuer(altBetrieb, "mitarbeiter")).toBe(false);

    // BR-Auswertung für MA und Demo-Leitung -> 403
    const maAusw = await call(datenHandler, "/api/br-auswertung", { token: TOK.realMa });
    expect(maAusw.status).toBe(403);
    expect(maAusw.json?.fehler).toBe("Keine Berechtigung.");

    const demoLtAusw = await call(datenHandler, "/api/br-auswertung", { token: TOK.demoMitPerson });
    expect(demoLtAusw.status).toBe(403);
    expect(demoLtAusw.json?.fehler).toBe("Keine Berechtigung.");
  });

  it("echter BR: Auswertung liefert Aggregate (auch im basis-Tarif), Bestand ohne fremde Ist-Daten/Krankmeldungen", async () => {
    const holeBisFertig = async () => {
      for (let i = 0; i < 150; i++) {
        const r = await call(datenHandler, "/api/br-auswertung", { token: TOK.realBr });
        if (r.status !== 202) return r;
        await new Promise((res) => setTimeout(res, 20));
      }
      throw new Error("BR-Auswertung nicht rechtzeitig fertig");
    };
    const r = await holeBisFertig();
    expect(r.status, r.text).toBe(200);
    expect(r.json.status).toBe("fertig");
    expect(r.json.auswertung.mindestgruppe).toBe(brAuswertungMod.BR_MINDESTGRUPPE);
    expect(Array.isArray(r.json.auswertung.zeilen)).toBe(true);
    expect(r.text).not.toMatch(/p-ma1|p-ma2|Mitarbeit|Fremd|GEHEIME-NOTIZ|SENSIBLE-KRANK/);

    const b = await call(datenHandler, "/api/bestand", { token: TOK.realBr });
    expect(b.status, b.text).toBe(200);
    const m = b.json.bestand.mandanten[0];
    expect(m.erfassung).toEqual({});
    expect(m.urlaubskonten).toBeUndefined();
    expect(m.krankmeldungen).toEqual([]);
    expect(m.bestaetigungen).toEqual([]); // aktueller Monat noch nicht abgeschlossen + Nachfrist

    // Entwurfsfilter BR: Vorgabe false (§ 87 BetrVG), Opt-in brEntwurfVerbergen=true verbirgt Entwürfe
    const heute = planfreigabeMod.laufenderTag();
    const zukunftTag = regelwerkMod.addDays(heute, 45);
    expect(m.abweichungen[`p-ma1|${zukunftTag}`]).toBe("F");
    const optIn = erzeugeBestand("m-br-optin", { planFreigabePflicht: true, brEntwurfVerbergen: true }).mandanten[0];
    const sichtOptIn = sichtMod.betriebSicht(optIn, { rolle: "betriebsrat", person: "p-br" });
    expect(sichtOptIn.abweichungen[`p-ma1|${zukunftTag}`]).toBeUndefined();
    expect(sichtOptIn.abweichungen[`p-ma1|${heute}`]).toBe("F");
  });
});

describe("08.01, 08.02, 08.04 und 69 (2FA fail-closed)", () => {
  it("08.01: kunde nicht vergebbar, unbekannte Rolle fail-closed", () => {
    expect(rechteMod.ROLLEN_VERGEBBAR).not.toContain("kunde");
    expect(rechteMod.sitzungsRolleBekannt(undefined)).toBe(false);
    expect(rechteMod.bestandFuerRolle(erzeugeBestand("m-x"), { rolle: "unbekannt", person: "p-ma1", betrieb: 0 })).toBeNull();
  });

  it("08.02: BR-Geltungsbereich trennt e1, ALLE und unbekannte Einheit fail-closed", () => {
    const roh = erzeugeBestand("m-g").mandanten[0];
    expect(sichtMod.brGeltung(roh, { rolle: "betriebsrat", person: null, einheit: "e1" })).toEqual({ einheit: "e1" });
    expect(sichtMod.brGeltung(roh, { rolle: "betriebsrat", person: null, einheit: "ALLE" })).toEqual({ einheit: "ALLE" });
    expect(sichtMod.brGeltung(roh, { rolle: "betriebsrat", person: null, einheit: "unbekannt" })).toEqual({ einheit: null });

    const brSicht = sichtMod.betriebSicht(roh, { rolle: "betriebsrat", person: null, einheit: "e1" });
    const gefiltert = sichtMod.brGeltungFiltern(brSicht, roh, "e1");
    expect(gefiltert.personen.some((p) => p.id === "p-ma2")).toBe(false);
    expect(gefiltert.personen.some((p) => p.id === "p-ma1")).toBe(true);
    const zukunftTag = roh._metaTest.zukunftTag;
    expect(gefiltert.abweichungen[`p-ma2|${zukunftTag}`]).toBeUndefined();
    expect(gefiltert.planstaende[roh._metaTest.zukunftMonat]).toEqual({});

    const leer = sichtMod.brGeltungFiltern(brSicht, roh, null);
    expect(leer.personen.some((p) => p.id === "p-ma1")).toBe(false);
  });

  it("08.04: Einzelrecht Lohnfreigabe ist schaltergebunden, verbirgt buch und verlangt Betreiberfreigabe bei < 2 Leitungen", () => {
    const roh = erzeugeBestand("m-lf").mandanten[0];
    const planer = roh.personen.find((p) => p.id === "p-pl");
    expect(sichtMod.vollPersonSicht(planer, "p-lt", "leitung").lohnfreigabe).toBeUndefined();
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    try {
      const fuerLt = sichtMod.vollPersonSicht(planer, "p-lt", "leitung");
      expect(fuerLt.lohnfreigabe).toMatchObject({ kennung: "lf-1", betreiberFreigabe: { status: "freigegeben" } });
      expect(fuerLt.lohnfreigabe.buch).toBeUndefined();
      expect(sichtMod.vollPersonSicht(planer, "p-lt", "planer").lohnfreigabe).toBeUndefined();
    } finally {
      delete process.env.CENTRIC_LOHN_FREIGABE_PERSON;
    }
    expect(lohnPersonMod.betreiberFreigabeNoetig(roh, roh._metaTest.heute)).toBe(true);
  });

  it("69: 2FA fail-closed fuer echte Leitung, gefaelschtes demo-Token und M1-Hochstufung", async () => {
    expect(zweifaktorMod.demoSitzung({ demo: true, bestand: DEMO_RAUM })).toBe(true);
    expect(zweifaktorMod.demoSitzung({ demo: true, bestand: REAL_RAUM })).toBe(false);
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    try {
      const rLt = await call(datenHandler, "/api/bestand", { token: TOK.realLtNo2fa });
      expect(rLt.status).toBe(401);

      const rForged = await call(datenHandler, "/api/bestand", { token: TOK.forgedDemoLt });
      expect(rForged.status).toBe(401);

      const rEscMail = await call(zustellungHandler, "/zustellung/mailbestaetigung", { token: TOK.escMaToLt });
      expect(rEscMail.status).toBe(401);
      expect(rEscMail.json?.zweifaktor).toBe("neu-anmelden");

      const rEscStatus = await call(zustellungHandler, "/zustellung/status", { token: TOK.escMaToLtStatus });
      expect(rEscStatus.status).toBe(401);
      expect(rEscStatus.json?.zweifaktor).toBe("neu-anmelden");
    } finally {
      delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    }
  });
});
