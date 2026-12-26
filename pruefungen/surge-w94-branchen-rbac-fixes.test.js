/* ==========================================================================
   SURGE-W94 — Fail-Closed RBAC-, Kleingruppen- (`k=5`) & Art.-9-Fixes
   für `GET /api/wechselschicht` & `GET /api/lagerwellen` (Befunde aus W52 & W95)

   Deckt ab:
     1. W52-L1 + W95-01 (`server/funktionen/wechselschicht.mjs` — `subplaner` / SV):
        - `wechselgruppen: []` (analog `sicht.mjs` `WEG`, keine Sachfeld-Namen)
        - `wechselPlan` tagesgenau über `umfangImZeitraum` + `SICHTFENSTER` +
          `betriebMitEinsatz` gefiltert (kein Leak nach Versetzung `e1 -> e2`,
          kein Leak außerhalb des Sichtfensters, kein Leak während Rotation nach `e2`)
        - `befunde: []` für `subplaner` (W95-01: keine fremden Bereichs-/Gruppenbefunde)
     2. W52-L2 (`server/funktionen/lagerwellen.mjs` — `betriebsrat` / BR):
        - Keine `bereiche`-Details, keine Rampenzahlen, keine Bereichs-/Wellennamen
        - Keine `< k=5` (`BR_MINDESTGRUPPE` / `kleingruppeK`) Einzel-/Kleingruppenzahlen
          in `lage` (`doppelbuchungen`, `unbekannteWellen`) oder `befunde`
        - Keine `nurStatus`-Gesundheitsnachweise (`ART9_FELDER.nurStatusNachweise`,
          § 20 IfSG / `msg`) in `lage` oder `befunde` — selbst bei `>= k=5` Personen!
        - Positivkontrolle: `leitung` & `planer` erhalten weiterhin volle Details;
          neutralisierte Aggregate `>= k` ohne Art.-9-Bezug bleiben für BR lesbar.
     3. W52-L3 (`server/funktionen/wechselschicht.mjs` — `betriebsrat` / BR):
        - Keine ungefilterte `zuordnungenAnzahl` bei `< k=5` Einträgen oder `< k=5`
          unterschiedlichen Personen (inkl. W52-Fall: 5 Einträge über nur 4 Personen
          sowie erhöhtes `einstellungen.kleingruppeK`)
        - Keine Gruppennamen/-IDs und keine `< k=5` Unterdeckungs-/Wochenendzahlen
          in `befunde`; strukturelle Zyklushinweise (`WECHSEL-ROTATION-01`,
          `WECHSEL-NACHTBLOCK-01`) werden namensfrei neutralisiert ausgeliefert.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BR_MINDESTGRUPPE, ART9_FELDER, SICHTFENSTER } from "../server/lib/sicht.mjs";
import { WECHSELSCHICHT_MODUL_VERTRAG } from "../server/lib/modul-wechselschicht.mjs";
import { LAGERWELLEN_MODUL_VERTRAG } from "../server/lib/modul-lagerwellen.mjs";
import { lagerwellenBehandeln } from "../server/funktionen/lagerwellen.mjs";

const WIRT = "127.0.0.1:3000";
const ORIGIN = `http://${WIRT}`;
const HEUTE = "2026-12-25";
const JETZT_ISO = "2026-12-25T10:00:00.000Z";
const TAG_VOR_VERSETZUNG = "2026-12-20";
const TAG_NACH_VERSETZUNG = "2027-01-15";
const TAG_VOR_SICHTFENSTER = "2026-08-15";

const WS_REGISTRY = Object.freeze([WECHSELSCHICHT_MODUL_VERTRAG]);
const LW_REGISTRY = Object.freeze([LAGERWELLEN_MODUL_VERTRAG]);

function makeLagerDeps({ mandant, sitzung, heute = HEUTE, module = LW_REGISTRY }) {
  const bestand = { version: 9, mandanten: [structuredClone(mandant)] };
  return {
    store: {},
    heute,
    module,
    sitzungLesenFn: async () => ({ sitzung }),
    bestandLesenFn: async () => ({ bestand: structuredClone(bestand), stand: "v1" }),
    bestandSchreibenFn: async () => ({ ok: true }),
    protokollFn: async () => {},
    bremseFn: async () => ({ frei: true }),
  };
}

const lwReq = (pfad) => new Request(`${ORIGIN}${pfad}`, {
  method: "GET",
  headers: { host: WIRT, origin: ORIGIN },
});

describe("SURGE-W94: W52-L1, W95-01 & W52-L3 — /api/wechselschicht (SV & BR)", () => {
  let wurzel;
  let laden;
  let daten;
  let wechselschicht;
  let kontoSchreiben;
  let ablageSchluessel;
  let B;
  let schutz;
  let alteGrenzen;
  let origDaten;
  let origAblage;
  let origPfeffer;
  let nr = 0;

  async function anfrage(handler, pfad, { methode = "GET", rumpf, token, module = WS_REGISTRY } = {}) {
    nr += 1;
    const headers = {
      host: WIRT,
      origin: ORIGIN,
      "x-forwarded-for": `10.94.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
    };
    if (methode !== "GET") headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await handler(
      new Request(`${ORIGIN}${pfad}`, {
        method: methode,
        headers,
        ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
      }),
      { module },
    );
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, text, json };
  }

  async function schreibeRaum(raum, mandant) {
    const erg = await B.bestandSchreiben(
      laden(),
      raum,
      { version: 9, mandanten: [mandant] },
      { durch: "TestSurgeW94" },
    );
    expect(erg.ok).toBe(true);
  }

  async function sitzungToken(code, rolle, person, mandantId, raum) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${person}`,
      bestand: raum,
      rolle,
      person,
      betrieb: 0,
      mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const res = await anfrage(daten, "/api/anmelden", {
      methode: "POST",
      rumpf: { zugangscode: code },
    });
    expect(res.status, res.text).toBe(200);
    return res.json.token;
  }

  beforeAll(async () => {
    expect(BR_MINDESTGRUPPE).toBe(5);
    expect(SICHTFENSTER).toEqual({ vorTage: 60, nachTage: 90 });
    expect(ART9_FELDER.nurStatusNachweise.length).toBeGreaterThanOrEqual(2);

    origDaten = process.env.CENTRIC_DATEN;
    origAblage = process.env.CENTRIC_ABLAGE;
    origPfeffer = process.env.CENTRIC_PFEFFER;

    wurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w94-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-surge-w94-0123456789";
    delete process.env.CENTRIC_LOESCHBUCH;

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    alteGrenzen = Object.fromEntries(Object.entries(schutz.GRENZEN).map(([k, v]) => [k, { ...v }]));
    for (const k of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[k] = { ...schutz.GRENZEN[k], versuche: 200_000 };
    }
    daten = (await import("../server/funktionen/daten.mjs")).default;
    wechselschicht = await import("../server/funktionen/wechselschicht.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT_ISO));
  }, 90_000);

  afterEach(() => {
    vi.setSystemTime(new Date(JETZT_ISO));
  });

  afterAll(async () => {
    vi.useRealTimers();
    if (schutz && alteGrenzen) {
      for (const [k, v] of Object.entries(alteGrenzen)) schutz.GRENZEN[k] = v;
    }
    if (origDaten === undefined) delete process.env.CENTRIC_DATEN;
    else process.env.CENTRIC_DATEN = origDaten;
    if (origAblage === undefined) delete process.env.CENTRIC_ABLAGE;
    else process.env.CENTRIC_ABLAGE = origAblage;
    if (origPfeffer === undefined) delete process.env.CENTRIC_PFEFFER;
    else process.env.CENTRIC_PFEFFER = origPfeffer;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("W52-L1 + W95-01: SV (subplaner) erhält wechselgruppen=[], befunde=[] und tagesgenau gefilterten wechselPlan (Versetzung e1->e2, Sichtfenster & Rotation)", async () => {
    const mandant = {
      id: "m-w94-sv",
      name: "Werk W94 SV",
      pakete: ["komplexe_wechselschicht"],
      einstellungen: { branchenmodule: { wechselschicht: { an: true }, rotation: { an: true } } },
      einheiten: [
        { id: "e1", name: "Einheit Nord", pool: false },
        { id: "e2", name: "Einheit Süd", pool: false },
      ],
      personen: [
        { id: "lt", vorname: "Lea", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "sv", vorname: "Sven", nachname: "Schicht", rolle: "subplaner", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "ma1", vorname: "Max", nachname: "Nord", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "fx", vorname: "Felix", nachname: "Sued", rolle: "mitarbeiter", bereich: "e2", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
        /* mv: bis 2026-12-31 in e1, ab 2027-01-01 in e2 versetzt! */
        {
          id: "mv",
          vorname: "Mila",
          nachname: "Versetzt",
          rolle: "mitarbeiter",
          bereich: "e1",
          status: "aktiv",
          zugehoerigkeit: [
            { ab: "2020-01-01", einheitId: "e1" },
            { ab: "2027-01-01", einheitId: "e2" },
          ],
        },
        /* alt: schon vor dem 60-Tage-Sichtfenster (2026-09-01) nach e2 gewechselt! */
        {
          id: "alt",
          vorname: "Arno",
          nachname: "Altversetzt",
          rolle: "mitarbeiter",
          bereich: "e2",
          status: "aktiv",
          zugehoerigkeit: [
            { ab: "2020-01-01", einheitId: "e1" },
            { ab: "2026-09-01", einheitId: "e2" },
          ],
        },
        /* rot: Stamm e1, aber am HEUTE per Rotationseinsatz in e2! */
        {
          id: "rot",
          vorname: "Rosa",
          nachname: "Rotation",
          rolle: "mitarbeiter",
          bereich: "e1",
          status: "aktiv",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
        },
      ],
      rotationen: {
        [`r-rot|${HEUTE}`]: {
          id: "r-rot",
          personId: "rot",
          art: "einsatz",
          einheitId: "e2",
          von: HEUTE,
          bis: HEUTE,
        },
      },
      wechselgruppen: [
        {
          id: "wg-geheim",
          name: "GEHEIM_WECHSELGRUPPE_SACHFELD",
          schichtsystem: "4-schicht",
          rotationsrichtung: "vorwaerts",
          zyklusfolge: ["N", "S", "F", "FREI"],
          maxNachtschichtfolge: 2,
          sollGruppenstaerke: 5,
          zielWochenendquote: null,
          anker: "2026-01-01",
        },
      ],
      wechselPlan: {
        [`sv|${HEUTE}`]: "wg-geheim",
        [`ma1|${HEUTE}`]: "wg-geheim",
        [`mv|${TAG_VOR_VERSETZUNG}`]: "wg-geheim", // in e1 -> sichtbar für SV
        [`mv|${TAG_NACH_VERSETZUNG}`]: "wg-geheim", // in e2 -> VERBOTEN für SV!
        [`fx|${HEUTE}`]: "wg-geheim", // fremde Einheit e2 -> VERBOTEN
        [`alt|${TAG_VOR_SICHTFENSTER}`]: "wg-geheim", // außerhalb SICHTFENSTER -> VERBOTEN
        [`rot|${HEUTE}`]: "wg-geheim", // am Tag per Rotation in e2 -> VERBOTEN
        [`rot|${TAG_VOR_VERSETZUNG}`]: "wg-geheim", // vor Rotation in e1 -> sichtbar
      },
    };

    await schreibeRaum("r-w94-sv", mandant);
    const tSv = await sitzungToken("W94S-SV01-0001", "subplaner", "sv", mandant.id, "r-w94-sv");
    const tLt = await sitzungToken("W94S-LT01-0002", "leitung", "lt", mandant.id, "r-w94-sv");

    /* Paritätsabgleich mit GET /api/bestand (sicht.mjs) */
    const bestandRes = await anfrage(daten, "/api/bestand", { token: tSv });
    expect(bestandRes.status).toBe(200);
    const mSicht = bestandRes.json.bestand.mandanten[0];
    expect(mSicht.wechselgruppen).toEqual([]);
    expect(mSicht.wechselPlan[`mv|${TAG_NACH_VERSETZUNG}`]).toBeUndefined();

    /* GET /api/wechselschicht für SV */
    const svRes = await anfrage(wechselschicht.wechselschichtBehandeln, `/api/wechselschicht?tag=${HEUTE}`, { token: tSv });
    expect(svRes.status).toBe(200);
    expect(svRes.json.wechselgruppen).toEqual([]);
    expect(svRes.json.befunde).toEqual([]);
    expect(svRes.json.wechselPlan).toEqual(mSicht.wechselPlan);
    expect(Object.keys(svRes.json.wechselPlan).sort()).toEqual([
      `ma1|${HEUTE}`,
      `mv|${TAG_VOR_VERSETZUNG}`,
      `rot|${TAG_VOR_VERSETZUNG}`,
      `sv|${HEUTE}`,
    ]);
    expect(svRes.json.wechselPlan[`mv|${TAG_NACH_VERSETZUNG}`]).toBeUndefined();
    expect(svRes.json.wechselPlan[`fx|${HEUTE}`]).toBeUndefined();
    expect(svRes.json.wechselPlan[`alt|${TAG_VOR_SICHTFENSTER}`]).toBeUndefined();
    expect(svRes.json.wechselPlan[`rot|${HEUTE}`]).toBeUndefined();
    expect(svRes.json.zuordnungenAnzahl).toBe(4);
    expect(svRes.text).not.toContain("GEHEIM_WECHSELGRUPPE_SACHFELD");

    /* Positivkontrolle Leitung: sieht alle Gruppen, alle 8 Zuordnungen und die Befunde */
    const ltRes = await anfrage(wechselschicht.wechselschichtBehandeln, `/api/wechselschicht?tag=${HEUTE}`, { token: tLt });
    expect(ltRes.status).toBe(200);
    expect(ltRes.json.wechselgruppen).toHaveLength(1);
    expect(ltRes.json.zuordnungenAnzahl).toBe(8);
    expect(ltRes.json.befunde.length).toBeGreaterThan(0);
  });

  it("W52-L3: BR (betriebsrat) erhält auf GET /api/wechselschicht keine Gruppennamen, keine < k=5 Unterdeckungszahlen und keine < k=5 zuordnungenAnzahl (inkl. 5 Einträge über 4 Personen & erhöhtes kleingruppeK)", async () => {
    /* Fall A: Exakter W52-Randfall — 5 Plan-Einträge über nur 4 Personen, am Stichtag 3 von 4 besetzt (< k=5) */
    const mKlein = {
      id: "m-w94-br-klein",
      name: "Werk W94 BR Klein",
      pakete: ["komplexe_wechselschicht"],
      einstellungen: { branchenmodule: { wechselschicht: { an: true } } },
      personen: [
        { id: "lt", vorname: "Lea", nachname: "Leitung", rolle: "leitung", status: "aktiv" },
        { id: "br", vorname: "Bruno", nachname: "Rat", rolle: "betriebsrat", status: "aktiv" },
        { id: "ma1", vorname: "M1", nachname: "N1", rolle: "mitarbeiter", status: "aktiv" },
        { id: "ma2", vorname: "M2", nachname: "N2", rolle: "mitarbeiter", status: "aktiv" },
        { id: "fx", vorname: "M3", nachname: "N3", rolle: "mitarbeiter", status: "aktiv" },
        { id: "mv", vorname: "M4", nachname: "N4", rolle: "mitarbeiter", status: "aktiv" },
      ],
      wechselgruppen: [
        {
          id: "wg-1",
          name: "MARKE_WECHSELGRUPPE_SACHFELD",
          schichtsystem: "4-schicht",
          rotationsrichtung: "vorwaerts",
          zyklusfolge: ["N", "N", "N", "N", "S", "F", "FREI", "FREI"], // strukturell: Rückwärts + 4 Nächte > 3
          maxNachtschichtfolge: 3,
          sollGruppenstaerke: 4, // am HEUTE 3 von 4 -> < k=5 Unterdeckung!
          zielWochenendquote: 40, // nur 4 Personen in Periode -> < k=5 Wochenendquote!
          anker: "2026-01-01",
        },
      ],
      wechselPlan: {
        [`ma1|${HEUTE}`]: "wg-1",
        [`ma2|${HEUTE}`]: "wg-1",
        [`fx|${HEUTE}`]: "wg-1",
        [`ma1|2027-02-10`]: "wg-1",
        [`mv|2027-01-15`]: "wg-1",
      },
    };

    await schreibeRaum("r-w94-br-klein", mKlein);
    const tBrKlein = await sitzungToken("W94B-BR01-0001", "betriebsrat", "br", mKlein.id, "r-w94-br-klein");

    const brKlein = await anfrage(wechselschicht.wechselschichtBehandeln, `/api/wechselschicht?tag=${HEUTE}`, { token: tBrKlein });
    expect(brKlein.status).toBe(200);
    expect(brKlein.json.wechselgruppen).toEqual([]);
    expect(brKlein.json.wechselPlan).toEqual({});
    expect(brKlein.json.zuordnungenAnzahl).toBeNull();
    expect(brKlein.text).not.toContain("MARKE_WECHSELGRUPPE_SACHFELD");
    expect(brKlein.text).not.toContain("wg-1");
    expect(brKlein.text).not.toContain("3 von 4");
    expect(brKlein.json.befunde.some((b) => b.regelId === "WECHSEL-GRUPPE-01")).toBe(false);
    /* Strukturelle Zyklushinweise (Rotation & Nachtblock) bleiben ohne Gruppennamen erhalten */
    expect(brKlein.json.befunde.map((b) => b.regelId)).toEqual(
      expect.arrayContaining(["WECHSEL-ROTATION-01", "WECHSEL-NACHTBLOCK-01"]),
    );

    /* Fall B: Großgruppe (>= k=5 besetzt UND >= k=5 fehlend: 6 von 12) + Komplementfall (6 von 8 -> fehlend 2 < 5 muss unterdrückt werden!) */
    const personenGross = [
      { id: "lt", vorname: "Lea", nachname: "Leitung", rolle: "leitung", status: "aktiv" },
      { id: "br", vorname: "Bruno", nachname: "Rat", rolle: "betriebsrat", status: "aktiv" },
      ...Array.from({ length: 12 }, (_, i) => ({
        id: `p${i + 1}`,
        vorname: `Vor${i + 1}`,
        nachname: `Nach${i + 1}`,
        rolle: "mitarbeiter",
        status: "aktiv",
      })),
    ];
    const planGross = {};
    for (let i = 1; i <= 6; i += 1) planGross[`p${i}|${HEUTE}`] = "wg-gross";
    for (let i = 7; i <= 12; i += 1) planGross[`p${i}|${HEUTE}`] = "wg-knapp";

    const mGross = {
      id: "m-w94-br-gross",
      name: "Werk W94 BR Gross",
      pakete: ["komplexe_wechselschicht"],
      einstellungen: { branchenmodule: { wechselschicht: { an: true } } },
      personen: personenGross,
      wechselgruppen: [
        {
          id: "wg-gross",
          name: "GEHEIME_GROSSGRUPPE",
          schichtsystem: "4-schicht",
          rotationsrichtung: "vorwaerts",
          zyklusfolge: ["F", "S", "N", "FREI"],
          maxNachtschichtfolge: 3,
          sollGruppenstaerke: 12, // 6 von 12 -> ist=6 >= 5 UND fehlt=6 >= 5 (erlaubt, ohne Name!)
          zielWochenendquote: null,
          anker: "2026-01-01",
        },
        {
          id: "wg-knapp",
          name: "GEHEIME_KNAPPGRUPPE",
          schichtsystem: "4-schicht",
          rotationsrichtung: "vorwaerts",
          zyklusfolge: ["F", "S", "N", "FREI"],
          maxNachtschichtfolge: 3,
          sollGruppenstaerke: 8, // 6 von 8 -> fehlt=2 < 5 (Unterdeckungszahl < 5 -> unterdrücken!)
          zielWochenendquote: null,
          anker: "2026-01-01",
        },
      ],
      wechselPlan: planGross,
    };

    await schreibeRaum("r-w94-br-gross", mGross);
    const tBrGross = await sitzungToken("W94B-BR02-0002", "betriebsrat", "br", mGross.id, "r-w94-br-gross");
    const brGross = await anfrage(wechselschicht.wechselschichtBehandeln, `/api/wechselschicht?tag=${HEUTE}`, { token: tBrGross });
    expect(brGross.status).toBe(200);
    expect(brGross.json.zuordnungenAnzahl).toBe(12);
    expect(brGross.text).not.toContain("GEHEIME_GROSSGRUPPE");
    expect(brGross.text).not.toContain("GEHEIME_KNAPPGRUPPE");
    expect(brGross.text).not.toContain("6 von 8");
    expect(brGross.json.befunde.some((b) => b.text.includes("6 von 12 besetzt"))).toBe(true);

    /* Fall C: Erhöhte betriebliche Mindestgruppe kleingruppeK = 15 unterdrückt auch 12 */
    await schreibeRaum("r-w94-br-k15", {
      ...mGross,
      id: "m-w94-br-k15",
      einstellungen: { ...mGross.einstellungen, kleingruppeK: 15 },
    });
    const tBrK15 = await sitzungToken("W94B-BR03-0003", "betriebsrat", "br", "m-w94-br-k15", "r-w94-br-k15");
    const brK15 = await anfrage(wechselschicht.wechselschichtBehandeln, `/api/wechselschicht?tag=${HEUTE}`, { token: tBrK15 });
    expect(brK15.status).toBe(200);
    expect(brK15.json.zuordnungenAnzahl).toBeNull();
    expect(brK15.json.befunde).toEqual([]);
  });
});

describe("SURGE-W94: W52-L2 — /api/lagerwellen (BR: keine bereiche-Details, k=5 & Art.-9 nurStatus)", () => {
  const sBr = { rolle: "betriebsrat", person: "br", mandantId: "m-lw-w94", bestand: "raum-lw-w94" };
  const sPlaner = { rolle: "planer", person: "pl", mandantId: "m-lw-w94", bestand: "raum-lw-w94" };

  it("unterdrückt für betriebsrat bereiche/Rampen/Namen, < k=5 Kleingruppenzahlen und §-20-IfSG-nurStatus-Nachweise (selbst bei >= k=5 Personen!)", async () => {
    /* 12 Beschäftigte auf einer Welle (soll: 18 -> 12 von 18, fehlt: 6 >= 5):
       - 6 ohne Staplerschein (`flurfoerderzeug`, kein Art. 9 -> 6 >= 5 fehlt & 6 >= 5 vorhanden -> neutralisierter Hinweis erlaubt)
       - 6 ohne Masernschutz (`msg`, `nurStatus: true`, § 20 IfSG Art. 9 -> MUSS trotz 6 >= 5 vollständig verborgen bleiben!)
       Dazu eine zweite Kleingruppen-Welle mit 3 von 4 besetzt (< k=5 -> komplett unterdrückt)
       und 1 Doppelbuchung (< k=5 -> komplett unterdrückt) sowie Rampen-Überbelegung (Rampendetail -> verborgen). */
    const personen = [
      { id: "lt", vorname: "Lea", nachname: "Leitung", rolle: "leitung", status: "aktiv", qualifikationen: [] },
      { id: "pl", vorname: "Petra", nachname: "Plan", rolle: "planer", status: "aktiv", qualifikationen: [] },
      { id: "br", vorname: "Bruno", nachname: "Rat", rolle: "betriebsrat", status: "aktiv", qualifikationen: [] },
      ...Array.from({ length: 12 }, (_, i) => {
        const hatStapler = i < 6;
        const hatMasern = i >= 6;
        return {
          id: `lw-p${i + 1}`,
          vorname: `LagerVor${i + 1}`,
          nachname: `LagerNach${i + 1}`,
          rolle: "mitarbeiter",
          status: "aktiv",
          qualifikationen: [
            ...(hatStapler ? ["flurfoerderzeug"] : []),
            ...(hatMasern ? ["msg"] : []),
          ],
          qualNachweise: [
            ...(hatStapler ? [{ qualId: "flurfoerderzeug", ablauf: "2028-01-01" }] : []),
            { qualId: "msg", vorhanden: hatMasern },
          ],
        };
      }),
    ];

    const wellenPlan = {};
    for (let i = 1; i <= 12; i += 1) {
      wellenPlan[`lw-p${i}|${HEUTE}`] = { bereich: "lb-geheim", welle: "wl-gross" };
    }
    /* Kleingruppe (3 Personen < 5) + 1 Doppelbuchung auf überlappender Welle */
    wellenPlan[`lw-p1|${HEUTE}`] = [
      { bereich: "lb-geheim", welle: "wl-gross" },
      { bereich: "lb-geheim", welle: "wl-klein-parallel" }, // 06:00-10:00 & 08:00-11:00 -> 1 Doppelbuchung (< 5)
    ];
    wellenPlan[`lw-p2|${HEUTE}`] = [
      { bereich: "lb-geheim", welle: "wl-gross" },
      { bereich: "lb-geheim", welle: "wl-klein-spuet" },
    ];
    wellenPlan[`lw-p3|${HEUTE}`] = [
      { bereich: "lb-geheim", welle: "wl-gross" },
      { bereich: "lb-geheim", welle: "wl-klein-spuet" },
    ];
    wellenPlan[`lw-p4|${HEUTE}`] = [
      { bereich: "lb-geheim", welle: "wl-gross" },
      { bereich: "lb-geheim", welle: "wl-unbekannt" }, // 1 unbekannte Welle (< 5)
    ];

    const mandant = {
      id: "m-lw-w94",
      name: "Logistik W94",
      pakete: ["logistik"],
      einstellungen: { branchenmodule: { lagerwellen: { an: true } } },
      qualifikationen: [
        { id: "flurfoerderzeug", name: "Flurförderzeug (Staplerschein)", gueltigMonate: 24, nurStatus: false },
        { id: "msg", name: "Masernschutz — Status (§ 20 IfSG)", gueltigMonate: null, nurStatus: true },
      ],
      lagerbereiche: [
        {
          id: "lb-geheim",
          name: "MARKE_LAGERBEREICH_SACHFELD",
          rampen: 1, // 2 parallele Wellen -> Rampen-Überbelegung (darf für BR keine Rampenzahl/Bereichsnamen leaken!)
          nachweise: ["msg"],
          wellen: [
            {
              id: "wl-gross",
              name: "GEHEIME_GROSSWELLE",
              von: "06:00",
              bis: "10:00",
              soll: 18, // 12 von 18 besetzt (ist=12 >= 5, fehlt=6 >= 5)
              qualifikationen: ["flurfoerderzeug", "msg"],
              spitzenlast: true,
            },
            {
              id: "wl-klein-parallel",
              name: "GEHEIME_PARALLELWELLE",
              von: "08:00",
              bis: "11:00",
              soll: 4, // 1 von 4 (< k=5)
              qualifikationen: ["msg"],
              spitzenlast: false,
            },
            {
              id: "wl-klein-spuet",
              name: "GEHEIME_SPAETWELLE",
              von: "14:00",
              bis: "18:00",
              soll: 4, // 2 von 4 (< k=5)
              qualifikationen: [],
              spitzenlast: false,
            },
          ],
        },
      ],
      wellenPlan,
      personen,
    };

    const brRes = await lagerwellenBehandeln(lwReq(`/api/lagerwellen?tag=${HEUTE}`), makeLagerDeps({ mandant, sitzung: sBr }));
    expect(brRes.status).toBe(200);
    const brText = await brRes.text();
    const brJson = JSON.parse(brText);

    /* 1. Keine Sachfeld-/Bereichs-/Rampen-/Wellen-Struktur oder Namen */
    expect(brJson.lagerbereiche).toEqual([]);
    expect(brJson.wellenPlan).toBeUndefined();
    expect(brJson.lage.bereiche).toEqual([]);
    expect(brText).not.toContain("MARKE_LAGERBEREICH_SACHFELD");
    expect(brText).not.toContain("lb-geheim");
    expect(brText).not.toContain("GEHEIME_GROSSWELLE");
    expect(brText).not.toContain("GEHEIME_PARALLELWELLE");
    expect(brText).not.toContain("GEHEIME_SPAETWELLE");
    expect(brText).not.toMatch(/Rampe|Toren/i);

    /* 2. Keine < k=5 Kleingruppenzahlen in lage oder befunde */
    expect(brJson.lage.doppelbuchungen).toBeNull();
    expect(brJson.lage.unbekannteWellen).toBeNull();
    expect(brText).not.toContain("1 von 4");
    expect(brText).not.toContain("2 von 4");
    expect(brText).not.toContain("Doppelbuchung");
    expect(brText).not.toContain("unbekannte Wellenzuordnung");

    /* 3. Art.-9-Schutz: NULL Vorkommen von `msg` / Masernschutz / § 20 IfSG (trotz 6 >= 5 fehlender Personen!) */
    expect(brText).not.toMatch(/\bmsg\b|Masernschutz|IfSG/i);

    /* 4. Erlaubte Aggregate >= k=5 (12 von 18 besetzt, 6 von 12 ohne Staplerschein) sind neutralisiert vorhanden */
    expect(brJson.befunde).toEqual(brJson.lage.befunde);
    expect(brJson.befunde.some((b) => b.regelId === "LAGER-BESETZUNG-01" && b.text.includes("12 von 18"))).toBe(true);
    expect(brJson.befunde.some((b) => b.regelId === "LAGER-QUAL-01" && b.text.includes("Flurförderzeug") && b.text.includes("6 von 12"))).toBe(true);

    /* 5. Positivkontrolle Planer: erhält volle Bereiche, Rampen, Wellenplan und alle Detailbefunde */
    const plRes = await lagerwellenBehandeln(lwReq(`/api/lagerwellen?tag=${HEUTE}`), makeLagerDeps({ mandant, sitzung: sPlaner }));
    expect(plRes.status).toBe(200);
    const plJson = await plRes.json();
    expect(plJson.lagerbereiche).toHaveLength(1);
    expect(plJson.wellenPlan).toBeDefined();
    expect(plJson.lage.bereiche).toHaveLength(1);
    expect(plJson.lage.bereiche[0].name).toBe("MARKE_LAGERBEREICH_SACHFELD");
  });
});
