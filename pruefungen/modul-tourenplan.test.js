/* ==========================================================================
   MODUL TOURENPLAN — Stufe-3-Tests (BE-12 § 9, W-BP-AMB): POSITIV + NEGATIV

   Deckt ab:
     - Registry- & Katalogvertrag (TOURENPLAN_MODUL_VERTRAG, TOURENPLAN_REGELN)
     - Validierung `touren` (inkl. strikter Ablehnung von Patienten-Klardaten)
     - Validierung `tourenPlan` (Einzel-Tour, geordnete Abschnitte, Überschneidung)
     - Art.-16-Wertschema (bekannteTour / bekannteTourOderAbschnitt)
     - Schreibweg tourenplanZusammen (Rechte, Waisenschutz, Protokollhinweis)
     - Befunde tourenplanBefunde (Sollbesetzung, Qualifikation, Überschneidung,
       Fahrzeitpuffer; ausschließlich vorläufige `branche`-Hinweise, sperrt nie)
     - HTTP-Handler GET/POST /api/tourenplan (401, 403, 404, 422, 200 Roundtrip)
     - Crystal-1.5-UI SSR-Render (0 Hex-Literale, Schreibrecht-Steuerung)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  TOURENPLAN_MODUL_VERTRAG,
  TOURENPLAN_REGELN,
  bekannteTour,
  bekannteTourOderAbschnitt,
  pruefeTouren,
  pruefeTourenPlan,
  tourenplanBefunde,
  tourenplanRegistry,
  tourenplanZusammen,
} from "../server/lib/modul-tourenplan.mjs";
import { BRANCHENMODULE, pruefeModulRegistry, pruefeModulStatus } from "../server/lib/branchenmodule.mjs";
import { TourenplanAnsicht } from "../src/module/TourenplanAnsicht.jsx";

const TAG = "2026-12-24";
const WIRT = "127.0.0.1:3000";

const QUALS = [
  { id: "fachkraft", name: "Examinierte Pflegefachkraft", fachkraft: true, gueltigMonate: null, nachweisPflicht: false },
  { id: "fuehrerschein_b", name: "Führerschein Klasse B", fachkraft: false, gueltigMonate: null, nachweisPflicht: false },
  { id: "pflegehelfer", name: "Pflegehelfer", fachkraft: false, gueltigMonate: null, nachweisPflicht: false },
];

const TOUREN = [
  {
    id: "frueh-nord",
    name: "Frühtour Nord",
    gebiet: "Bezirk Nord",
    zeitfenster: { von: "07:00", bis: "10:00" },
    fahrzeitpufferMinuten: 20,
    sollbesetzung: 2,
    pflichtqualifikationen: ["fachkraft", "fuehrerschein_b"],
  },
  {
    id: "mittag-sued",
    name: "Mittagstour Süd",
    gebiet: "Bezirk Süd",
    zeitfenster: { von: "10:30", bis: "13:00" },
    fahrzeitpufferMinuten: 15,
    sollbesetzung: 1,
    pflichtqualifikationen: ["fuehrerschein_b"],
  },
];

const person = (id, rolle, quals = []) => ({
  id,
  vorname: `V-${id}`,
  nachname: `N-${id}`,
  rolle,
  status: "aktiv",
  qualifikationen: quals,
  bereich: "ALLE",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

const betrieb = ({ id = "amb-1", pakete = ["ambulante_pflege"], an = true, touren = TOUREN, plan = {} } = {}) => ({
  id,
  name: `Betrieb ${id}`,
  pakete,
  einstellungen: { branchenmodule: an ? { tourenplan: { an: true } } : {} },
  einheiten: [{ id: "e1", name: "Ambulant" }],
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:30", ende: "14:00" }],
  qualifikationen: QUALS,
  personen: [
    person("lt", "leitung", ["fachkraft", "fuehrerschein_b"]),
    person("pl", "planer", ["fachkraft", "fuehrerschein_b"]),
    person("ma1", "mitarbeiter", ["fachkraft", "fuehrerschein_b"]),
    person("ma2", "mitarbeiter", ["pflegehelfer"]),
    person("br", "betriebsrat", []),
  ],
  touren,
  tourenPlan: plan,
  abweichungen: {},
  abwesenheiten: [],
  nachrichten: [],
  notrufe: [],
  anfragen: [],
});

describe("Registry- und Regelvertrag (BE-12 P0.2)", () => {
  it("TOURENPLAN_MODUL_VERTRAG erfüllt pruefeModulRegistry und pruefeModulStatus", () => {
    expect(TOURENPLAN_MODUL_VERTRAG).toMatchObject({
      id: "tourenplan",
      merkmal: "tourenplan",
      pakete: ["ambulante_pflege"],
      status: "vorlaeufig",
      datenfelder: ["touren", "tourenPlan"],
      personenfelder: ["tourenPlan"],
      sachfelder: ["touren"],
      regelIds: ["TOUREN-BESETZUNG-01", "TOUREN-QUAL-01", "TOUREN-WEGEZEIT-01"],
      ausnahmeUi: true,
    });
    expect(typeof TOURENPLAN_MODUL_VERTRAG.berichtigungsWerte.tourenPlan).toBe("function");
    const reg = tourenplanRegistry(BRANCHENMODULE);
    expect(pruefeModulRegistry(reg, { regelIds: [...TOURENPLAN_REGELN.map((r) => r.id), ...reg.flatMap((m) => m.regelIds)] })).toEqual([]);
    expect(pruefeModulStatus([TOURENPLAN_MODUL_VERTRAG])).toEqual([]);
    expect(pruefeModulStatus([{ ...TOURENPLAN_MODUL_VERTRAG, berichtigungsWerte: undefined }]).join()).toMatch(/Wertschema/);
  });

  it("TOURENPLAN_REGELN sind alle vorläufig, betrieblich und höchstens Hinweis", () => {
    expect(TOURENPLAN_REGELN.map((r) => r.id)).toEqual([
      "TOUREN-BESETZUNG-01",
      "TOUREN-QUAL-01",
      "TOUREN-WEGEZEIT-01",
    ]);
    for (const r of TOURENPLAN_REGELN) {
      expect(r).toMatchObject({
        modul: "tourenplan",
        pruefstatus: "provisional",
        hoechsteStufe: "hinweis",
        ebene: "betrieb",
        scope: { branche: ["ambulante_pflege", "pflege"] },
      });
    }
  });
});

describe("Validierung, Art.-16-Wertschema & Schreibweg", () => {
  it("Positiv: gültige Touren, Einzel-Einteilung und geordnete Abschnittsliste bestehen", () => {
    expect(pruefeTouren(TOUREN)).toBeNull();
    expect(pruefeTourenPlan(
      {
        [`ma1|${TAG}`]: "frueh-nord",
        [`ma2|${TAG}`]: [
          { tour: "frueh-nord", von: "07:00", bis: "09:30" },
          { tour: "mittag-sued", von: "10:00", bis: "12:30" },
        ],
      },
      undefined,
      new Set(TOUREN.map((t) => t.id)),
      { jetzt: Date.parse(`${TAG}T12:00:00Z`) },
    )).toBeNull();
  });

  it("Positiv: bekannteTour und bekannteTourOderAbschnitt prüfen gegen den Betrieb", () => {
    const m = betrieb();
    expect(bekannteTour("frueh-nord", m)).toBe(true);
    expect(bekannteTourOderAbschnitt("frueh-nord", m)).toBe(true);
    expect(bekannteTourOderAbschnitt([
      { tour: "frueh-nord", von: "07:00", bis: "09:00" },
      { tour: "mittag-sued", von: "09:30", bis: "11:00" },
    ], m)).toBe(true);
  });

  it("Negativ: Art.-16-Wertschema lehnt unbekannte Touren, Überschneidung und Fremdfelder ab", () => {
    const m = betrieb();
    expect(bekannteTour("unbekannt", m)).toBe(false);
    expect(bekannteTour("", m)).toBe(false);
    expect(bekannteTourOderAbschnitt("unbekannt", m)).toBe(false);
    expect(bekannteTourOderAbschnitt([
      { tour: "frueh-nord", von: "07:00", bis: "10:00" },
      { tour: "mittag-sued", von: "09:30", bis: "11:00" },
    ], m)).toBe(false);
    expect(bekannteTourOderAbschnitt([{ tour: "frueh-nord", von: "07:00", bis: "10:00", patient: "Max" }], m)).toBe(false);
    expect(bekannteTourOderAbschnitt(null, m)).toBe(false);
  });

  it("Negativ: lehnt Patienten-Klardaten, ungültige Zeiten/Datum, Puffer- und Besetzungsgrenzen fail-closed ab", () => {
    for (const badField of ["patient", "patientName", "adresse", "diagnose", "pflegegrad", "versichertennummer"]) {
      expect(pruefeTouren([{ ...TOUREN[0], [badField]: "Verboten" }])).toMatch(/unerlaubtes Feld/);
    }
    expect(pruefeTouren([{ ...TOUREN[0], zeitfenster: { von: "07:00", bis: "10:00", adresse: "Weg 1" } }])).toMatch(/unerlaubtes Feld/);
    expect(pruefeTouren([{ ...TOUREN[0], zeitfenster: { von: "25:00", bis: "26:00" } }])).toMatch(/Uhrzeiten/);
    expect(pruefeTouren([{ ...TOUREN[0], zeitfenster: { von: "08:60", bis: "10:00" } }])).toMatch(/Uhrzeiten/);
    expect(pruefeTouren([{ ...TOUREN[0], zeitfenster: { von: "12:00", bis: "10:00" } }])).toMatch(/nach/);
    expect(pruefeTouren([{ ...TOUREN[0], fahrzeitpufferMinuten: -1 }])).toMatch(/Fahrzeitpuffer/);
    expect(pruefeTouren([{ ...TOUREN[0], fahrzeitpufferMinuten: 241 }])).toMatch(/Fahrzeitpuffer/);
    expect(pruefeTouren([{ ...TOUREN[0], fahrzeitpufferMinuten: 12.5 }])).toMatch(/Fahrzeitpuffer/);
    expect(pruefeTouren([{ ...TOUREN[0], sollbesetzung: 0 }])).toMatch(/Sollbesetzung/);
    expect(pruefeTourenPlan({ [`ma1|2026-02-30`]: "frueh-nord" })).toMatch(/Kalenderdatum/);
    expect(pruefeTourenPlan({ [`ma1|13.13.2026`]: "frueh-nord" })).toMatch(/Kalenderdatum/);
    expect(pruefeTourenPlan({
      [`ma1|${TAG}`]: [
        { tour: "frueh-nord", von: "07:00", bis: "10:00" },
        { tour: "mittag-sued", von: "09:45", bis: "12:00" },
      ],
    }, undefined, null, { jetzt: Date.parse(`${TAG}T12:00:00Z`) })).toMatch(/Überschneidung/);
  });

  it("Schreibweg tourenplanZusammen: fail-closed ohne Recht, Waisenschutz, Protokollhinweis ohne PII", () => {
    const alt = betrieb({ plan: { [`ma1|${TAG}`]: "frueh-nord" } });

    expect(tourenplanZusammen(alt, alt, { rolle: "mitarbeiter" })).toMatchObject({ ok: false, status: 403 });
    expect(tourenplanZusammen(alt, alt, { rolle: "leitung", demo: true })).toMatchObject({ ok: false, status: 403 });
    expect(tourenplanZusammen(alt, { ...alt, touren: [] }, { rolle: "planer" })).toMatchObject({ ok: false, status: 403 });
    expect(tourenplanZusammen(alt, { ...alt, touren: [TOUREN[1]] }, { rolle: "leitung" })).toMatchObject({
      ok: false,
      status: 422,
      code: "TOUREN_WAISE",
    });
    expect(tourenplanZusammen(alt, { ...alt, tourenPlan: { [`ma1|${TAG}`]: "gibts-nicht" } }, { rolle: "planer" })).toMatchObject({
      ok: false,
      status: 422,
    });

    const okPlan = tourenplanZusammen(
      alt,
      { ...alt, tourenPlan: { [`ma1|${TAG}`]: "frueh-nord", [`ma2|${TAG}`]: "mittag-sued" } },
      { rolle: "planer" },
      { jetzt: Date.parse(`${TAG}T12:00:00Z`) },
    );
    expect(okPlan.ok).toBe(true);
    expect(okPlan.protokollhinweis).toMatch(/Einteilungen: \+1\/~0\/-0/);
    expect(okPlan.protokollhinweis).not.toMatch(/ma1|ma2/);
  });
});

describe("Befunde tourenplanBefunde (nur vorläufige Hinweise, sperrt nie)", () => {
  it("erkennt Unterdeckung, fehlende Qualifikation, knappen Fahrzeitpuffer und Überschneidung", () => {
    const m = betrieb({
      plan: {
        // ma2 hat weder fachkraft noch fuehrerschein_b und fährt zwei Touren zu knapp hintereinander (10 Min. < 20 Min.)
        [`ma2|${TAG}`]: [
          { tour: "frueh-nord", von: "07:00", bis: "10:00" },
          { tour: "mittag-sued", von: "10:10", bis: "12:00" },
        ],
        // gespeicherte Überschneidung (Altbestand)
        [`ma1|${TAG}`]: [
          { tour: "frueh-nord", von: "07:00", bis: "10:30" },
          { tour: "mittag-sued", von: "10:00", bis: "12:00" },
        ],
      },
    });
    const b = tourenplanBefunde(m, TAG, { heute: TAG });
    expect(b.every((x) => x.art === "branche" && x.stufe === "hinweis" && x.sperrt !== true)).toBe(true);
    expect(b.some((x) => x.regelId === "TOUREN-QUAL-01" && /Examinierte Pflegefachkraft/.test(x.text))).toBe(true);
    expect(b.some((x) => x.regelId === "TOUREN-QUAL-01" && /Führerschein/.test(x.text))).toBe(true);
    expect(b.some((x) => x.regelId === "TOUREN-WEGEZEIT-01" && /Fahrzeitpuffer zu knapp.*10 Min\., benötigt 20 Min\./.test(x.text))).toBe(true);
    expect(b.some((x) => x.regelId === "TOUREN-WEGEZEIT-01" && /Überschneidung/.test(x.text))).toBe(true);

    const mUnter = betrieb({ plan: { [`ma1|${TAG}`]: "frueh-nord" } });
    const bUnter = tourenplanBefunde(mUnter, TAG, { heute: TAG });
    expect(bUnter.some((x) => x.regelId === "TOUREN-BESETZUNG-01" && /1 von 2 besetzt/.test(x.text))).toBe(true);
  });

  it("Positiv: vollständig besetzt, qualifiziert und ausreichend Fahrzeitpuffer → keine Befunde", () => {
    const m = betrieb({
      plan: {
        [`ma1|${TAG}`]: [
          { tour: "frueh-nord", von: "07:00", bis: "10:00" },
          { tour: "mittag-sued", von: "10:30", bis: "13:00" },
        ],
        [`lt|${TAG}`]: "frueh-nord",
      },
    });
    expect(tourenplanBefunde(m, TAG, { heute: TAG })).toEqual([]);
  });

  it("Negativ: inaktives oder nicht gebuchtes Modul → []", () => {
    const mAus = betrieb({ an: false, plan: { [`ma2|${TAG}`]: "frueh-nord" } });
    const mOhnePaket = betrieb({ pakete: ["pflege"], plan: { [`ma2|${TAG}`]: "frueh-nord" } });
    expect(tourenplanBefunde(mAus, TAG, { heute: TAG })).toEqual([]);
    expect(tourenplanBefunde(mOhnePaket, TAG, { heute: TAG })).toEqual([]);
  });
});

describe("HTTP-Handler GET & POST /api/tourenplan", () => {
  let wurzel, laden, daten, handler, B, kontoSchreiben, ablageSchluessel, schutz, grenzeLesen, grenzeSchreiben;
  let nr = 0;
  const T = {};

  const anfrage = async (fn, pfad, { methode = "GET", rumpf, token, herkunft = true } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, "x-forwarded-for": `10.12.${Math.floor(nr / 250)}.${nr % 250}` };
    if (herkunft) kopf.origin = typeof herkunft === "string" ? herkunft : `http://${WIRT}`;
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await fn(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    }), {});
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, json, text };
  };

  async function sitzung(code, rolle, personId, mandantId, raum) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${personId}`,
      bestand: raum,
      rolle,
      person: personId,
      betrieb: 0,
      mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const res = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    expect(res.json.token, JSON.stringify(res)).toBeTruthy();
    return res.json.token;
  }

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-tourenplan-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-tourenplan-test-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    grenzeLesen = { ...schutz.GRENZEN.lesen };
    grenzeSchreiben = { ...schutz.GRENZEN.schreiben };
    schutz.GRENZEN.lesen = { ...grenzeLesen, versuche: 100000 };
    schutz.GRENZEN.schreiben = { ...grenzeSchreiben, versuche: 100000 };

    daten = (await import("../server/funktionen/daten.mjs")).default;
    handler = (await import("../server/funktionen/tourenplan.mjs")).default;
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");

    await B.bestandSchreiben(laden(), "amb-raum", { version: 9, mandanten: [betrieb({ id: "amb-1" })] }, { durch: "Test" });
    await B.bestandSchreiben(laden(), "fremd-raum", { version: 9, mandanten: [betrieb({ id: "amb-2", an: false })] }, { durch: "Test" });

    T.lt = await sitzung("AMB1-LLLL-0001", "leitung", "lt", "amb-1", "amb-raum");
    T.pl = await sitzung("AMB2-PPPP-0002", "planer", "pl", "amb-1", "amb-raum");
    T.ma = await sitzung("AMB3-MMMM-0003", "mitarbeiter", "ma1", "amb-1", "amb-raum");
    T.br = await sitzung("AMB4-BBBB-0004", "betriebsrat", "br", "amb-1", "amb-raum");
    T.betr = await sitzung("AMB5-BTRB-0005", "betreiber", null, null, null);
    T.inaktiv = await sitzung("AMB6-LLLL-0006", "leitung", "lt", "amb-2", "fremd-raum");
  }, 60000);

  afterAll(async () => {
    schutz.GRENZEN.lesen = grenzeLesen;
    schutz.GRENZEN.schreiben = grenzeSchreiben;
    await rm(wurzel, { recursive: true, force: true });
  });

  it("Positiv: Roundtrip GET -> POST Tour + Einteilung -> GET erneut laden", async () => {
    const g0 = await anfrage(handler, `/api/tourenplan?tag=${TAG}`, { token: T.lt });
    expect(g0.status).toBe(200);
    expect(g0.json.touren).toHaveLength(2);
    expect(g0.json.schreibrecht).toEqual({ touren: true, tourenPlan: true });

    const neueTour = {
      id: "abend-west",
      name: "Abendtour West",
      gebiet: "Bezirk West",
      zeitfenster: { von: "17:00", bis: "20:00" },
      fahrzeitpufferMinuten: 25,
      sollbesetzung: 1,
      pflichtqualifikationen: ["fachkraft"],
    };
    const p1 = await anfrage(handler, "/api/tourenplan", {
      methode: "POST",
      token: T.lt,
      rumpf: { tag: TAG, touren: [...TOUREN, neueTour], tourenPlan: { [`ma1|${TAG}`]: "abend-west" } },
    });
    expect(p1.status).toBe(200);
    expect(p1.json.ok).toBe(true);
    expect(p1.json.touren.some((t) => t.id === "abend-west")).toBe(true);
    expect(p1.json.tourenPlan[`ma1|${TAG}`]).toBe("abend-west");

    const g1 = await anfrage(handler, `/api/tourenplan?tag=${TAG}`, { token: T.pl });
    expect(g1.status).toBe(200);
    expect(g1.json.touren).toHaveLength(3);
    expect(g1.json.tourenPlan[`ma1|${TAG}`]).toBe("abend-west");
    expect(g1.json.schreibrecht).toEqual({ touren: false, tourenPlan: true });
  });

  it("Negativ: 401 unauth, 403 falsche Rolle / CSRF, 404 fremder Mandant / inaktives Modul, 422 Patienten-Felder / Waise", async () => {
    expect((await anfrage(handler, `/api/tourenplan?tag=${TAG}`)).status).toBe(401);
    expect((await anfrage(handler, `/api/tourenplan?tag=${TAG}`, { token: T.ma })).status).toBe(403);
    expect((await anfrage(handler, `/api/tourenplan?tag=${TAG}`, { token: T.br })).status).toBe(403);
    expect((await anfrage(handler, `/api/tourenplan?tag=${TAG}`, { token: T.betr })).status).toBe(403);
    expect((await anfrage(handler, "/api/tourenplan", { methode: "POST", token: T.pl, rumpf: { touren: [] } })).status).toBe(403);
    expect((await anfrage(handler, "/api/tourenplan", { methode: "POST", token: T.lt, herkunft: "https://fremd.example", rumpf: {} })).status).toBe(403);

    expect((await anfrage(handler, `/api/tourenplan?tag=${TAG}&mandantId=amb-2`, { token: T.lt })).status).toBe(404);
    expect((await anfrage(handler, "/api/tourenplan", { methode: "POST", token: T.lt, rumpf: { mandantId: "amb-2" } })).status).toBe(404);
    expect((await anfrage(handler, `/api/tourenplan?tag=${TAG}`, { token: T.inaktiv })).status).toBe(404);

    const pBad = await anfrage(handler, "/api/tourenplan", {
      methode: "POST",
      token: T.lt,
      rumpf: { tag: TAG, touren: [{ ...TOUREN[0], diagnose: "verboten" }] },
    });
    expect(pBad.status).toBe(422);

    const pWaise = await anfrage(handler, "/api/tourenplan", {
      methode: "POST",
      token: T.lt,
      rumpf: { tag: TAG, touren: TOUREN }, // abend-west wird noch von ma1|TAG referenziert
    });
    expect(pWaise.status).toBe(422);
    expect(pWaise.json.code).toBe("TOUREN_WAISE");

    expect((await anfrage(handler, "/api/tourenplan?tag=2026-02-30", { token: T.lt })).status).toBe(422);

    const pUtf8Gross = await anfrage(handler, "/api/tourenplan", {
      methode: "POST",
      token: T.lt,
      rumpf: { tag: TAG, touren: [{ ...TOUREN[0], name: "ä".repeat(70_000) }] },
    });
    expect(pUtf8Gross.status).toBe(413);
    expect(pUtf8Gross.json.code).toBe("TOUREN_ZU_GROSS");
  });
});

describe("Crystal-1.5-UI TourenplanAnsicht", () => {
  it("rendert responsiv ohne Hex-Literale, zeigt Befunde und blendet Formulare ohne Schreibrecht aus", () => {
    const htmlRead = renderToStaticMarkup(h(TourenplanAnsicht, {
      tag: TAG,
      touren: TOUREN,
      tourenPlan: { [`ma1|${TAG}`]: "frueh-nord" },
      befunde: [{ regelId: "TOUREN-BESETZUNG-01", text: "Tour Frühtour Nord: 1 von 2 besetzt" }],
      schreibrecht: { touren: false, tourenPlan: false },
    }));
    expect(htmlRead).toMatch(/c15f-karte/);
    expect(htmlRead).toMatch(/Frühtour Nord/);
    expect(htmlRead).toMatch(/TOUREN-BESETZUNG-01/);
    expect(htmlRead).not.toMatch(/Tour anlegen oder aktualisieren/);

    const htmlWrite = renderToStaticMarkup(h(TourenplanAnsicht, {
      tag: TAG,
      touren: TOUREN,
      tourenPlan: {},
      befunde: [],
      schreibrecht: { touren: true, tourenPlan: true },
    }));
    expect(htmlWrite).toMatch(/Tour anlegen oder aktualisieren/);
    expect(htmlWrite).toMatch(/Einteilung am .* speichern/);
    expect(htmlWrite).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it("Quelltext enthält 0 Hex-Literale und nutzt Crystal-1.5-Klassen", async () => {
    const quelle = await readFile(path.resolve("src/module/TourenplanAnsicht.jsx"), "utf8");
    expect(quelle).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(quelle).not.toMatch(/\brgba?\(|\bhsla?\(/);
    expect(quelle).toMatch(/c15f-karte/);
    expect(quelle).toMatch(/c15f-einlass/);
  });
});
