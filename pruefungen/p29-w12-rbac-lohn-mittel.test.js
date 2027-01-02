/* ==========================================================================
   P29-W12 — RBAC-Tiefenprüfung & Härtung (IDs: 05.01, 07.03, 08.02, 08.04)
   Prüft ausschließlich synthetische Daten in temporärer Ablage:
     1. 08.02 BR-Geltungsbereich: GET /api/br-auswertung (403 bei unklarem
        Geltungsbereich, Einheitsfilter ohne Cache-Mutation, 0 Schreibpfade).
     2. 05.01 / 08.02 SV-Bereichsbindung: GET /api/wechselschicht filtert
        wechselPlan auf eigene Einheit; PUT /api/bestand sperrt betriebsmittel.
     3. 08.04 Lohnfreigabe-Widerruf/-Ablauf & Sitzungs-Guards
        (platzhalter / intelligence / nurSicherung / leere person / verfallen /
        widerrufen / karenz / wartet).
     4. 07.03 Betriebsmittel-Übergabe/Rückgabe (UI-Guards für ausgeschiedene
        oder unbekannte Personen, DnD-Guard, Aktions-Allowlist & seit-Logik).
   ========================================================================== */
// zeit-ok: alle Daten und Zeitpunkte sind festgesetzt.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VERSION } from "../src/migration.js";
import { Betriebsmittel } from "../src/ansichten/betriebsmittel.jsx";
import { aktionenBranchen } from "../src/app/aktionen/branchen.js";
import { WECHSELSCHICHT_MODUL_VERTRAG } from "../server/lib/modul-wechselschicht.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const HEUTE = "2027-04-10";
const PFEFFER = ["pfeffer", "p29", "w12", "nur", "pruefung", "0123456789abcdef"].join("-");
const SCHALTER = [
  "CENTRIC_BR_GELTUNG_SERVER",
  "CENTRIC_LOHN_FREIGABE_PERSON",
  "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
  "CENTRIC_TEILSPEICHERUNG",
];

let wurzel;
let zustand;
let laden;
let daten;
let wechselschicht;
let B;
let BR;
let K;
let ZF;
let BZ;
let sitzungAnlegen;
let A;
let nr = 0;

const WS_REGISTRY = Object.freeze([WECHSELSCHICHT_MODUL_VERTRAG]);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p29-w12-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-p29-w12-zust-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_LOESCHBUCH;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  daten = (await import("../server/funktionen/daten.mjs")).default;
  wechselschicht = (await import("../server/funktionen/wechselschicht.mjs")).wechselschichtBehandeln;
  B = await import("../server/lib/bestand.mjs");
  BR = await import("../server/lib/br-auswertung.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
}, 120000);

afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

afterEach(() => {
  for (const k of SCHALTER) delete process.env[k];
  process.env.CENTRIC_PFEFFER = PFEFFER;
  vi.setSystemTime(new Date(JETZT));
  BR.auswertungenVergessen();
});

async function aufruf(handler, pfad, { methode = "GET", rumpf, token, extraOpt } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.12.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const req = new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  });
  const res = await handler(req, extraOpt);
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, text, json, headers: res.headers };
}

async function schreibeRaum(raum, mandant) {
  const erg = await B.bestandSchreiben(
    laden(),
    raum,
    { version: VERSION, mandanten: [mandant] },
    { durch: "TestP29W12" },
  );
  expect(erg.ok).toBe(true);
  return erg.stand;
}

async function basisBetrieb(id, extra = {}) {
  const m = A.leererMandant("P29 W12 Testbetrieb", "industrie");
  m.id = id;
  m.tarif = "enterprise";
  m.tarifVerlauf = [{ ab: "2026-01", tarif: "enterprise" }];
  m.pakete = ["komplexe_wechselschicht"];
  m.einheiten = [
    { id: "e1", name: "Einheit Nord", versatzTage: 0 },
    { id: "e2", name: "Einheit Sued", versatzTage: 0 },
  ];
  m.dienstarten = [
    { id: "F", name: "Frueh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 },
    { id: "S", name: "Spaet", kurz: "S", start: "14:00", ende: "22:00", pause: 30 },
  ];
  m.zyklus = { tage: ["F", "F", "S", "S", "-", "-", "-"] };
  m.anker = "2026-01-05";
  const personen = [
    { id: "p-leit", vorname: "Lea", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", personalnummer: "LT-1", eintritt: "2020-01-01", status: "aktiv", angelegtAm: "2020-01-01T00:00:00.000Z", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p-plan", vorname: "Petra", nachname: "Plan", rolle: "planer", bereich: "ALLE", personalnummer: "PL-1", eintritt: "2020-01-01", status: "aktiv", angelegtAm: "2020-01-01T00:00:00.000Z", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p-sv", vorname: "Sven", nachname: "Schicht", rolle: "subplaner", bereich: "e1", personalnummer: "SV-1", eintritt: "2020-01-01", status: "aktiv", angelegtAm: "2020-01-01T00:00:00.000Z", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p-br", vorname: "Bruno", nachname: "Rat", rolle: "betriebsrat", bereich: "ALLE", personalnummer: "BR-1", eintritt: "2020-01-01", status: "aktiv", angelegtAm: "2020-01-01T00:00:00.000Z", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  ];
  for (let i = 1; i <= 5; i += 1) {
    personen.push({
      id: `p-e1-${i}`,
      vorname: "Nord",
      nachname: `Kraft${i}`,
      rolle: "mitarbeiter",
      bereich: "e1",
      personalnummer: `N-${i}`,
      eintritt: "2020-01-01",
      status: "aktiv",
      angelegtAm: "2020-01-01T00:00:00.000Z",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    });
    personen.push({
      id: `p-e2-${i}`,
      vorname: "Sued",
      nachname: `Kraft${i}`,
      rolle: "mitarbeiter",
      bereich: "e2",
      personalnummer: `S-${i}`,
      eintritt: "2020-01-01",
      status: "aktiv",
      angelegtAm: "2020-01-01T00:00:00.000Z",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }],
    });
  }
  m.personen = personen;
  m.betriebsmittel = [
    { id: "bm-1", art: "schluessel", name: "Tor Nord", kennung: "S-10", personId: "p-e1-1", seit: "2026-06-01" },
  ];
  m.einstellungen = {
    ...m.einstellungen,
    branchenmodule: { wechselschicht: { an: true } },
    lohnFreigabeStandard: { ab: "2027-02", eingefuehrtAm: "2026-12-01T09:00:00.000Z", von: "betreiber" },
  };
  m.wechselgruppen = [
    { id: "grp-a", name: "Gruppe A", zyklusfolge: ["F", "S", "N", "-"], rotationsrichtung: "vorwaerts", sollGruppenstaerke: 2 },
  ];
  m.wechselPlan = {
    [`p-e1-1|${HEUTE}`]: "grp-a",
    [`p-e2-1|${HEUTE}`]: "grp-a",
  };
  m.nachrichten = [];
  return { ...m, ...extra };
}

async function zugangMitFaktor(raum, mandantId, person, rolle, alterTage = 60) {
  nr += 1;
  const schluessel = `w12-${raum}-${person || "ohne"}-${rolle}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, {
    bestand: raum,
    rolle,
    person,
    betrieb: 0,
    mandantId,
    name: `${rolle} ${person || "ohne"}`,
    angelegt: new Date(Date.now() - alterTage * 86400000).toISOString(),
  });
  const fid = BZ.rollenZweifaktorId(schluessel);
  await laden().setJSON(`zweifaktor:${fid}`, {
    stand: "aktiv",
    geheimnis: ZF.verschluesseln(Buffer.from(`g-${schluessel}`), fid),
    generation: 1,
    aktiviert: new Date(Date.now() - alterTage * 86400000).toISOString(),
  });
  return schluessel;
}

async function tokenErstellen(raum, mandantId, { rolle, person = null, einheit = null, konto = null, extra = {} }) {
  return (await sitzungAnlegen({
    bestand: raum,
    name: `${rolle} ${person || "ohne"}`,
    rolle,
    person,
    betrieb: 0,
    mandantId,
    einheit,
    konto,
    zweifaktor: true,
    ...extra,
  }, 24 * 3600 * 1000)).token;
}

async function betreiberTokenMitFaktor(raum, extra = {}) {
  nr += 1;
  const schluessel = `w12-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, {
    bestand: raum,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    name: "Betreiber",
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => {
    ms = Math.max(ms + 30_000, Date.now() + 30_000);
    vi.setSystemTime(new Date(ms));
    return ZF.hotp(geheim, ZF.schrittZu(ms));
  };
  const token = (await sitzungAnlegen({
    bestand: raum,
    name: "Betreiber",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    einheit: null,
    konto: schluessel,
    zweifaktor: true,
    ...extra,
  }, 24 * 3600 * 1000)).token;
  return { token, code, schluessel };
}

async function brAuswertungFertig(token) {
  for (let i = 0; i < 120; i += 1) {
    const r = await aufruf(daten, "/api/br-auswertung", { token });
    if (r.status !== 202) return r;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error("BR-Auswertung wurde nicht fertig");
}

describe("P29-W12: 08.02 BR-Geltungsbereich & 0 Schreibpfade", () => {
  it("filtert GET /api/br-auswertung fuer BR ohne Person auf seine Einheit, sperrt unklaren Bereich (403) und mutiert den Cache nicht", async () => {
    process.env.CENTRIC_BR_GELTUNG_SERVER = "true";
    const raum = "r-w12-br";
    const m = await basisBetrieb("m-w12-br", {
      standorte: [{ id: "st-1", name: "Standort Alpha", land: "DE", bundesland: "HE" }],
    });
    await schreibeRaum(raum, m);

    const brOhne = await tokenErstellen(raum, m.id, { rolle: "betriebsrat", person: null, einheit: null });
    const brE1 = await tokenErstellen(raum, m.id, { rolle: "betriebsrat", person: null, einheit: "e1" });
    const brAlle = await tokenErstellen(raum, m.id, { rolle: "betriebsrat", person: null, einheit: "ALLE" });

    // Unklarer Geltungsbereich -> 403 fail-closed
    const unklar = await aufruf(daten, "/api/br-auswertung", { token: brOhne });
    expect(unklar.status).toBe(403);
    expect(unklar.json.code).toBe("BR_GELTUNG_UNKLAR");

    // Einheitsgebundener BR -> nur e1-Zeilen, kein Gesamt (null), keine Standorte
    const nurE1 = await brAuswertungFertig(brE1);
    expect(nurE1.status, nurE1.text).toBe(200);
    expect(nurE1.json.auswertung.geltungsbereich).toBe("e1");
    expect(nurE1.json.auswertung.zeilen.length).toBeGreaterThan(0);
    expect(nurE1.json.auswertung.zeilen.every((z) => z.einheitId === "e1")).toBe(true);
    expect(nurE1.json.auswertung.standorte).toEqual([]);

    // Betriebsweiter BR erhaelt weiterhin den unbeschnittenen Cache (e1, e2, null)
    const alle = await brAuswertungFertig(brAlle);
    expect(alle.status).toBe(200);
    const einheiten = new Set(alle.json.auswertung.zeilen.map((z) => z.einheitId));
    expect(einheiten.has("e1")).toBe(true);
    expect(einheiten.has("e2")).toBe(true);
    expect(einheiten.has(null)).toBe(true);

    // 0 Schreibpfade fuer BR (alle schreibenden Endpunkte -> 403)
    const ladenBr = await aufruf(daten, "/api/bestand", { token: brE1 });
    expect(ladenBr.status).toBe(200);
    expect((await aufruf(daten, "/api/bestand", {
      methode: "PUT",
      token: brE1,
      rumpf: { bestand: { ...ladenBr.json.bestand, mandanten: [{ ...ladenBr.json.bestand.mandanten[0], name: "Manipuliert" }] }, etag: ladenBr.json.etag },
    })).status).toBe(403);
    expect((await aufruf(daten, "/api/bestand/teile", { methode: "POST", token: brE1, rumpf: {} })).status).toBe(404);
    expect((await aufruf(daten, "/api/loeschlauf", { methode: "POST", token: brE1, rumpf: {} })).status).toBe(404);
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    expect((await aufruf(daten, "/api/bestand/teile", { methode: "POST", token: brE1, rumpf: {} })).status).toBe(403);
    expect((await aufruf(daten, "/api/loeschlauf", { methode: "POST", token: brE1, rumpf: {} })).status).toBe(403);
    expect((await aufruf(daten, "/api/monatsabschluss", { methode: "POST", token: brE1, rumpf: { aktion: "abschliessen", monat: "2027-03" } })).status).toBe(403);
    expect((await aufruf(daten, "/api/lohnfreigabe-recht", { methode: "POST", token: brE1, rumpf: { personId: "p-plan", erteilen: true } })).status).toBe(404);
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    expect((await aufruf(daten, "/api/lohnfreigabe-recht", { methode: "POST", token: brE1, rumpf: { personId: "p-plan", erteilen: true } })).status).toBe(403);
    expect((await aufruf(wechselschicht, "/api/wechselschicht", {
      methode: "POST",
      token: brE1,
      rumpf: { tag: HEUTE, wechselgruppen: [] },
      extraOpt: { module: WS_REGISTRY },
    })).status).toBe(403);
  });

  it("weist BR-Auswertung bei Namenskollision mit Einheit ID 'ALLE' fail-closed mit 403 ab", async () => {
    process.env.CENTRIC_BR_GELTUNG_SERVER = "true";
    const raum = "r-w12-br-koll";
    const m = await basisBetrieb("m-w12-br-koll", {
      einheiten: [
        { id: "ALLE", name: "Kollision", versatzTage: 0 },
        { id: "e1", name: "Einheit 1", versatzTage: 0 },
      ],
    });
    await schreibeRaum(raum, m);
    const brAlle = await tokenErstellen(raum, m.id, { rolle: "betriebsrat", person: null, einheit: "ALLE" });
    const res = await aufruf(daten, "/api/br-auswertung", { token: brAlle });
    expect(res.status).toBe(403);
    expect(res.json.code).toBe("BR_GELTUNG_UNKLAR");
  });
});

describe("P29-W12: 05.01 / 08.02 SV-Bereichsbindung", () => {
  it("filtert GET /api/wechselschicht fuer SV auf den eigenen Bereich und sperrt Betriebsmittel-Schreiben im PUT", async () => {
    const raum = "r-w12-sv";
    const m = await basisBetrieb("m-w12-sv");
    await schreibeRaum(raum, m);

    const kSv = await zugangMitFaktor(raum, m.id, "p-sv", "subplaner");
    const tSv = await tokenErstellen(raum, m.id, { rolle: "subplaner", person: "p-sv", einheit: "e1", konto: kSv });

    const ws = await aufruf(wechselschicht, `/api/wechselschicht?tag=${HEUTE}`, {
      token: tSv,
      extraOpt: { module: WS_REGISTRY },
    });
    expect(ws.status, ws.text).toBe(200);
    expect(ws.json.schreibrecht).toBe(false);
    expect(Object.keys(ws.json.wechselPlan)).toEqual([`p-e1-1|${HEUTE}`]);
    expect(ws.json.zuordnungenAnzahl).toBe(1);
    expect(ws.text).not.toContain("p-e2-1");

    const wsPost = await aufruf(wechselschicht, "/api/wechselschicht", {
      methode: "POST",
      token: tSv,
      rumpf: { tag: HEUTE, wechselPlan: { [`p-e1-1|${HEUTE}`]: "grp-a" } },
      extraOpt: { module: WS_REGISTRY },
    });
    expect(wsPost.status).toBe(403);

    // SV darf Betriebsmittel nicht aendern (weder anlegen noch uebergeben noch loeschen)
    const vor = await aufruf(daten, "/api/bestand", { token: tSv });
    expect(vor.status).toBe(200);
    const mSv = vor.json.bestand.mandanten[0];
    const versuch = await aufruf(daten, "/api/bestand", {
      methode: "PUT",
      token: tSv,
      rumpf: {
        bestand: {
          ...vor.json.bestand,
          mandanten: [{ ...mSv, betriebsmittel: [{ id: "bm-1", art: "schluessel", name: "Tor Nord", kennung: "S-10", personId: null, seit: null }] }],
        },
        etag: vor.json.etag,
      },
    });
    expect([200, 403]).toContain(versuch.status);
    const frisch = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(frisch.betriebsmittel).toEqual(m.betriebsmittel);
  });
});

describe("P29-W12: 08.04 Lohnfreigabe-Widerruf, -Ablauf & Sitzungs-Guards", () => {
  it("weist unzulaessige Sitzungsmerkmale (platzhalter, intelligence, nurSicherung, leere person) fail-closed ab", async () => {
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02";
    const raum = "r-w12-lf-guards";
    const m = await basisBetrieb("m-w12-lf-guards");
    await schreibeRaum(raum, m);

    const kLeit = await zugangMitFaktor(raum, m.id, "p-leit", "leitung");
    for (const bad of [
      { person: "" },
      { extra: { platzhalter: true } },
      { extra: { intelligence: true } },
      { extra: { nurSicherung: true } },
      { extra: { demo: true } },
    ]) {
      const tok = await tokenErstellen(raum, m.id, {
        rolle: "leitung",
        person: "person" in bad ? bad.person : "p-leit",
        konto: kLeit,
        extra: bad.extra || {},
      });
      const r = await aufruf(daten, "/api/lohnfreigabe-recht", {
        methode: "POST",
        token: tok,
        rumpf: { personId: "p-plan", erteilen: true },
      });
      if ("person" in bad || (bad.extra && bad.extra.nurSicherung)) expect([401, 403], `${JSON.stringify(bad)}: ${r.text}`).toContain(r.status);
      else expect(r.status, `${JSON.stringify(bad)}: ${r.text}`).toBe(403);
    }

    const kPlan = await zugangMitFaktor(raum, m.id, "p-plan", "planer");
    for (const bad of [
      { person: "" },
      { extra: { platzhalter: true } },
      { extra: { intelligence: true } },
      { extra: { nurSicherung: true } },
    ]) {
      const tok = await tokenErstellen(raum, m.id, {
        rolle: "planer",
        person: "person" in bad ? bad.person : "p-plan",
        konto: kPlan,
        extra: bad.extra || {},
      });
      const r = await aufruf(daten, "/api/monatsabschluss", {
        methode: "POST",
        token: tok,
        rumpf: { aktion: "lohnexport-freigeben", monat: "2027-03" },
      });
      if ("person" in bad || (bad.extra && bad.extra.nurSicherung)) expect([401, 403], `${JSON.stringify(bad)}: ${r.text}`).toContain(r.status);
      else expect(r.status, `${JSON.stringify(bad)}: ${r.text}`).toBe(403);
    }

    for (const extra of [{ nurSicherung: true }, { intelligence: true }, { platzhalter: true }]) {
      const { token } = await betreiberTokenMitFaktor(raum, extra);
      const erwartet = extra.nurSicherung ? [401, 403] : [403];
      expect(erwartet).toContain((await aufruf(daten, "/api/lohnfreigabe-wartend", { token })).status);
      expect(erwartet).toContain((await aufruf(daten, "/api/lohnfreigabe-freigabeansicht", {
        methode: "POST",
        token,
        rumpf: { mandantId: m.id, kennung: `lf-${"a".repeat(24)}`, zweifaktor: "000000" },
      })).status);
      expect(erwartet).toContain((await aufruf(daten, "/api/lohnfreigabe-betreiberfreigabe", {
        methode: "POST",
        token,
        rumpf: { mandantId: m.id, kennung: `lf-${"a".repeat(24)}`, entscheidung: "ablehnen", zweifaktor: "000000" },
      })).status);
    }
  });

  it("erzwingt Ablauf (30 Tage) und sofortigen Widerruf im HTTP-Ablauf", async () => {
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02";
    const raum = "r-w12-lf-ablauf";
    const m = await basisBetrieb("m-w12-lf-ablauf");
    await schreibeRaum(raum, m);

    const kLeit = await zugangMitFaktor(raum, m.id, "p-leit", "leitung");
    const tLeit = await tokenErstellen(raum, m.id, { rolle: "leitung", person: "p-leit", konto: kLeit });
    const kPlan = await zugangMitFaktor(raum, m.id, "p-plan", "planer");
    const tPlan = await tokenErstellen(raum, m.id, { rolle: "planer", person: "p-plan", konto: kPlan });
    const betr = await betreiberTokenMitFaktor(raum);

    // 1. Vergabe (1 Leitung -> wartet auf Betreiberfreigabe)
    const ert = await aufruf(daten, "/api/lohnfreigabe-recht", {
      methode: "POST",
      token: tLeit,
      rumpf: { personId: "p-plan", erteilen: true },
    });
    expect(ert.status, ert.text).toBe(200);
    expect(ert.json.ereignis.betreiberFreigabe).toBe("ausstehend");
    const kennung1 = ert.json.ereignis.kennung;

    // Solange es wartet -> keine Lohnfreigabe moeglich (403 EINZELRECHT_BETREIBER)
    const versuchWartet = await aufruf(daten, "/api/monatsabschluss", {
      methode: "POST",
      token: tPlan,
      rumpf: { aktion: "lohnexport-freigeben", monat: "2027-03" },
    });
    expect(versuchWartet.status).toBe(403);
    expect(versuchWartet.json.code).toBe("EINZELRECHT_BETREIBER");

    // 2. Zeit +30 Tage -> verfallen: Freigabeansicht 409, Ablehnen 200 (mit Widerrufbuch)
    vi.setSystemTime(new Date(Date.parse(JETZT) + 30 * 86400000));
    const tBetrNach = (await sitzungAnlegen({
      bestand: raum,
      name: "Betreiber",
      rolle: "betreiber",
      person: null,
      betrieb: 0,
      mandantId: null,
      einheit: null,
      konto: betr.schluessel,
      zweifaktor: true,
    }, 24 * 3600 * 1000)).token;
    const ansVerfallen = await aufruf(daten, "/api/lohnfreigabe-freigabeansicht", {
      methode: "POST",
      token: tBetrNach,
      rumpf: { mandantId: m.id, kennung: kennung1, zweifaktor: betr.code() },
    });
    expect(ansVerfallen.status, ansVerfallen.text).toBe(409);
    expect(ansVerfallen.json.code).toBe("EINZELRECHT_FREIGABE_VERFALLEN");

    const ablehnenVerfallen = await aufruf(daten, "/api/lohnfreigabe-betreiberfreigabe", {
      methode: "POST",
      token: tBetrNach,
      rumpf: { mandantId: m.id, kennung: kennung1, entscheidung: "ablehnen", zweifaktor: betr.code() },
    });
    expect(ablehnenVerfallen.status, ablehnenVerfallen.text).toBe(200);

    // 3. Neuvergabe & sofortiger Widerruf durch Leitung
    const tLeitNach = await tokenErstellen(raum, m.id, { rolle: "leitung", person: "p-leit", konto: kLeit });
    const tPlanNach = await tokenErstellen(raum, m.id, { rolle: "planer", person: "p-plan", konto: kPlan });
    const ert2 = await aufruf(daten, "/api/lohnfreigabe-recht", {
      methode: "POST",
      token: tLeitNach,
      rumpf: { personId: "p-plan", erteilen: true },
    });
    expect(ert2.status, ert2.text).toBe(200);
    const ent = await aufruf(daten, "/api/lohnfreigabe-recht", {
      methode: "POST",
      token: tLeitNach,
      rumpf: { personId: "p-plan", erteilen: false },
    });
    expect(ent.status, ent.text).toBe(200);

    const nachWiderruf = await aufruf(daten, "/api/monatsabschluss", {
      methode: "POST",
      token: tPlanNach,
      rumpf: { aktion: "lohnexport-freigeben", monat: "2027-03" },
    });
    expect(nachWiderruf.status).toBe(403);
    expect(nachWiderruf.json.code).toBe("EINZELRECHT_FEHLT");
  });
});

describe("P29-W12: 07.03 Betriebsmittel-Uebergabe & -Rueckgabe (UI & Aktionen)", () => {
  const aktStub = new Proxy({}, { get: () => () => undefined });

  it("zeigt ausgeschiedene und unbekannte Personen als zugewiesene Option (Rueckgabe moeglich) und schuetzt Rollen", async () => {
    const m = await basisBetrieb("m-w12-bm");
    m.personen.push({
      id: "p-alt",
      vorname: "Gabi",
      nachname: "Gewesen",
      rolle: "mitarbeiter",
      bereich: "e1",
      austritt: "2027-01-31",
      status: "aktiv",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    });
    m.betriebsmittel = [
      { id: "bm-alt", art: "schluessel", name: "Schluessel Alt", kennung: "S-9", personId: "p-alt", seit: "2026-01-10" },
      { id: "bm-unb", art: "geraet", name: "Funk Unbekannt", kennung: "F-1", personId: "p-ghost", seit: "2026-02-01" },
      { id: "bm-anl", art: "anlage", name: "Presse 1", kennung: "A-1", mindestBesetzung: { F: 2 } },
    ];
    const sitzLeit = { rolle: "kunde", mandant: m, person: m.personen.find((p) => p.id === "p-leit") };
    const htmlLeit = renderToStaticMarkup(h(Betriebsmittel, { sitz: sitzLeit, akt: aktStub, liste: [] }));
    expect(htmlLeit).toContain("Gewesen, Gabi (nicht im Dienst)");
    expect(htmlLeit).toContain("Unbekannte Person (zugewiesen)");
    expect(htmlLeit).toContain("Presse 1");
    expect(htmlLeit).toContain("Betriebsmittel anlegen");
    expect(htmlLeit).toContain("Ausgabe per Ziehen");

    for (const rolle of ["mitarbeiter", "subplaner", "betriebsrat"]) {
      const p = m.personen.find((x) => x.rolle === rolle);
      const htmlRolle = renderToStaticMarkup(h(Betriebsmittel, { sitz: { rolle: "kunde", mandant: m, person: p }, akt: aktStub, liste: [] }));
      expect(htmlRolle).not.toContain("Betriebsmittel anlegen");
      expect(htmlRolle).not.toContain("Ausgabe per Ziehen");
      expect(htmlRolle).not.toContain("<select");
    }
  });

  it("haertet aktionenBranchen: Trimmen, Art-Allowlist, Feld-Allowlist und seit-Verhalten bei Uebergabe/Rueckgabe", async () => {
    let stand = await basisBetrieb("m-w12-akt");
    const akt = aktionenBranchen({
      mUpd: (fn) => { stand = fn(stand); },
      melde: () => {},
      sitz: { person: stand.personen[0] },
      serverstandNachladen: async () => {},
    });

    // Ungueltige Anlagenart oder leerer Name werden abgewiesen
    const vorherLen = stand.betriebsmittel.length;
    akt.neuesMittel({ art: "anlage", name: "Darf nicht", kennung: "X-1", personId: "" });
    akt.neuesMittel({ art: "schluessel", name: "   ", kennung: "X-2", personId: "" });
    expect(stand.betriebsmittel.length).toBe(vorherLen);

    // Gueltige Anlage trimmt Name/Kennung und setzt seit bei Ausgabe
    akt.neuesMittel({ art: "geraet", name: "  Scanner 7  ", kennung: "  SC-7 ", personId: "p-e1-1" });
    const neu = stand.betriebsmittel.at(-1);
    expect(neu).toMatchObject({ art: "geraet", name: "Scanner 7", kennung: "SC-7", personId: "p-e1-1", seit: HEUTE });

    // Unzulaessige Felder oder Artwechsel auf "anlage" werden ignoriert
    akt.setzeMittel(neu.id, "id", "gefaelscht");
    akt.setzeMittel(neu.id, "art", "anlage");
    expect(stand.betriebsmittel.at(-1).id).toBe(neu.id);
    expect(stand.betriebsmittel.at(-1).art).toBe("geraet");

    // Re-Auswahl derselben Person behaelt das urspruengliche seit-Datum
    const bmAlt = stand.betriebsmittel[0];
    expect(bmAlt.seit).toBe("2026-06-01");
    akt.setzeMittel(bmAlt.id, "personId", "p-e1-1");
    expect(stand.betriebsmittel[0].seit).toBe("2026-06-01");

    // Uebergabe an andere Person aktualisiert seit auf heute
    akt.setzeMittel(bmAlt.id, "personId", "p-e1-2");
    expect(stand.betriebsmittel[0]).toMatchObject({ personId: "p-e1-2", seit: HEUTE });

    // Rueckgabe mit leerem String normalisiert personId und seit auf null
    akt.setzeMittel(bmAlt.id, "personId", "");
    expect(stand.betriebsmittel[0]).toMatchObject({ personId: null, seit: null });

    // Loeschen entfernt genau den Eintrag
    akt.loescheMittel("");
    expect(stand.betriebsmittel.some((x) => x.id === neu.id)).toBe(true);
    akt.loescheMittel(neu.id);
    expect(stand.betriebsmittel.some((x) => x.id === neu.id)).toBe(false);
  });
});
