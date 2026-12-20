/* ==========================================================================
   S24-08 — Vertretung, Governance, Betriebsrat- & Subplaner-Rechte

   Verhaltenstests für:
     - server/funktionen/vertretung.mjs (Rollen, Widerruf, Cross-Tenant,
       Selbstausschluss, Betreiber-2FA, mehrere Betreiber, /bestaetigen 409)
     - server/funktionen/governance.mjs (GOVERNANCE_AN, Rollen/wirksameRolle,
       Cross-Tenant, Demo/Sicherung/Betreiber, Datenarmut)
     - Betriebsrat-Rechte: VORGABEN_BETRIEBSRAT_LESEN (ohne Personenbezug),
       brEntwurfVerbergen (Lesewirkung + Schreibschutz in rechte.mjs)
     - Subplaner-Planungsrecht (eigene Einheit vs. fremde Einheit, angeheftet,
       keine Freigaben/Vorgaben/Einstellungen, Rollenwiderruf)
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";
import {
  darf,
  zusammenfuehren,
  wirksameRolle,
  PLAN_FREIGEBEN_GRUND,
} from "../server/lib/rechte.mjs";
import {
  VORGABEN_BETRIEBSRAT_LESEN,
  vorgabenBetriebsratSicht,
} from "../server/lib/vorgaben.mjs";
import { entwurfVerbergenFuer, BR_ENTWURF_VERBERGEN } from "../server/lib/planfreigabe.mjs";
import { betriebSicht, bestandSicht } from "../server/lib/sicht.mjs";

const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 11, 15, 9, 0, 15);
const H = 60 * 60 * 1000;

const person = (id, rolle, bereich = "e1") => ({
  id,
  vorname: `Vorname-${id}`,
  nachname: `Nachname-${id}`,
  rolle,
  bereich,
  status: "aktiv",
  geburtstag: "1985-04-12",
  personalnummer: `PN-${id}`,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: bereich === "ALLE" ? "e1" : bereich }],
});

const mandantBasis = (id, extra = {}) => ({
  id,
  name: `Betrieb ${id}`,
  status: "aktiv",
  einheiten: [
    { id: "e1", name: "Einheit 1", versatzTage: 0 },
    { id: "e2", name: "Einheit 2", versatzTage: 0 },
  ],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, planFreigabePflicht: true },
  personen: [
    person("lt1", "leitung", "ALLE"),
    person("lt2", "leitung", "ALLE"),
    person("pl1", "planer", "ALLE"),
    person("sv1", "subplaner", "e1"),
    person("br1", "betriebsrat", "ALLE"),
    person("ma1", "mitarbeiter", "e1"),
    person("ma2", "mitarbeiter", "e2"),
  ],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  nachrichten: [],
  bestaetigungen: [],
  freigaben: { "2099-06": { stand: 1 } },
  ...extra,
});

describe("Betriebsrat-Rechte: VORGABEN_BETRIEBSRAT_LESEN & brEntwurfVerbergen", () => {
  const vorgabe = {
    id: "v1",
    name: "Maximale Nachtdienste",
    beschreibung: "Betriebsvereinbarung Nacht",
    regelart: "grenzregel",
    parameter: { groesse: "Überstunden im Monat", hoechstens: 10 },
    geltung: { art: "personen", einheiten: ["e1"], personen: ["GEHEIM-PERS-1"] },
    grundlage: { art: "betriebsvereinbarung", fundstelle: "BV § 4" },
    ausnahmen: {
      personen: ["GEHEIM-PERS-2"],
      zeitraeume: [{ von: "2026-12-24", bis: "2026-12-26" }],
      teilzeitAnteilig: true,
    },
    bezug: "monat",
    staerke: "muss",
    prioritaet: 1,
    status: "aktiv",
    version: 2,
    geaendertAm: "2026-12-01T10:00:00.000Z",
    geaendertVon: "GEHEIM-ADMIN-1",
    aktiviertAm: "2026-12-02T10:00:00.000Z",
    aktiviertVon: "GEHEIM-ADMIN-2",
  };

  const betriebMitVorgaben = (extraEinst = {}) =>
    mandantBasis("m1", {
      vorgaben: [vorgabe],
      abweichungen: { "ma1|2099-05-10": "F", "ma1|2099-06-10": "F" },
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        planFreigabePflicht: true,
        modulprotokoll: [
          {
            art: "vorgabe-aktiviert",
            modul: "vorgaben",
            regelId: "VORGABE-V1",
            am: "2026-12-02T10:00:00.000Z",
            von: "GEHEIM-ADMIN-2",
            version: 2,
          },
        ],
        ...extraEinst,
      },
    });

  it("VORGABEN_BETRIEBSRAT_LESEN ist an; Betriebsrat sieht Vorgaben und Protokoll ohne Personenbezug", () => {
    expect(VORGABEN_BETRIEBSRAT_LESEN).toBe(true);
    const sicht = betriebSicht(betriebMitVorgaben(), { rolle: "betriebsrat", person: "br1" });
    expect(sicht.vorgaben).toHaveLength(1);
    expect(sicht.vorgaben[0]).toMatchObject({ id: "v1", name: "Maximale Nachtdienste", status: "aktiv" });
    expect(sicht.vorgaben[0].geltung).toEqual({ art: "personen", einheiten: ["e1"] });
    expect(sicht.vorgaben[0].ausnahmen).toEqual({
      zeitraeume: [{ von: "2026-12-24", bis: "2026-12-26" }],
      teilzeitAnteilig: true,
    });
    expect(JSON.stringify(sicht)).not.toContain("GEHEIM-");
    expect(sicht.einstellungen.modulprotokoll).toEqual([
      { art: "vorgabe-aktiviert", modul: "vorgaben", regelId: "VORGABE-V1", am: "2026-12-02T10:00:00.000Z", version: 2 },
    ]);
  });

  it("mit vorgabenBetriebsrat=false bleiben Vorgaben und Vorgaben-Protokoll für den Betriebsrat leer", () => {
    expect(vorgabenBetriebsratSicht([vorgabe], false)).toEqual([]);
    const sicht = betriebSicht(betriebMitVorgaben(), { rolle: "betriebsrat", person: "br1" }, { vorgabenBetriebsrat: false });
    expect(sicht.vorgaben).toEqual([]);
    expect(sicht.einstellungen.modulprotokoll).toEqual([]);
  });

  it("Beschäftigte sehen Vorgaben auch bei eingeschalteter Betriebsrat-Lesesicht nicht", () => {
    const sicht = betriebSicht(betriebMitVorgaben(), { rolle: "mitarbeiter", person: "ma1" }, { vorgabenBetriebsrat: true });
    expect(sicht.vorgaben || []).toEqual([]);
    expect(JSON.stringify(sicht)).not.toContain("VORGABE-V1");
  });

  it("brEntwurfVerbergen wirkt betriebsbezogen nur für den Betriebsrat und nur bei genau boolean true", () => {
    expect(BR_ENTWURF_VERBERGEN).toBe(false);
    const aus = betriebMitVorgaben();
    expect(entwurfVerbergenFuer(aus, "betriebsrat")).toBe(false);

    const an = betriebMitVorgaben({ brEntwurfVerbergen: true });
    expect(entwurfVerbergenFuer(an, "betriebsrat")).toBe(true);
    for (const r of ["leitung", "planer", "subplaner", "kunde", "betreiber"]) {
      expect(entwurfVerbergenFuer(an, r), r).toBe(false);
    }

    const sBr = bestandSicht({ version: 9, stand: 1, mandanten: [an] }, { rolle: "betriebsrat", person: "br1" }, an).mandanten[0];
    expect(sBr.sichtEntwuerfe).toBeTruthy();
    expect(Object.keys(sBr.abweichungen)).toEqual(["ma1|2099-06-10"]);

    for (const wert of [false, "true", 1, null]) {
      const m = betriebMitVorgaben({ brEntwurfVerbergen: wert });
      expect(entwurfVerbergenFuer(m, "betriebsrat"), String(wert)).toBe(false);
    }
  });

  it("Schreibschutz brEntwurfVerbergen: nur Leitung (org.edit + plan.publish) darf umschalten; nur boolean", () => {
    const altM = betriebMitVorgaben({ brEntwurfVerbergen: true });
    const alt = { version: 9, mandanten: [altM] };
    const mitFlag = (wert) => ({
      version: 9,
      mandanten: [{ ...altM, einstellungen: { ...altM.einstellungen, brEntwurfVerbergen: wert } }],
    });

    // Planer (Vollschreibrecht, aber ohne org.edit): Änderung bleibt wirkungslos, gespeicherter Wert bleibt erhalten.
    const plAus = zusammenfuehren(alt, mitFlag(false), { rolle: "planer", person: "pl1", betrieb: 0, mandantId: "m1" });
    expect(plAus.mandanten[0].einstellungen.brEntwurfVerbergen).toBe(true);

    const altOhne = { version: 9, mandanten: [betriebMitVorgaben()] };
    const plAn = zusammenfuehren(
      altOhne,
      { version: 9, mandanten: [{ ...altOhne.mandanten[0], einstellungen: { ...altOhne.mandanten[0].einstellungen, brEntwurfVerbergen: true } }] },
      { rolle: "planer", person: "pl1", betrieb: 0, mandantId: "m1" },
    );
    expect(plAn.mandanten[0].einstellungen.brEntwurfVerbergen).toBeUndefined();

    // Altrolle kunde (org.edit, aber kein plan.publish): Umschalten abgewiesen.
    const ku = zusammenfuehren(alt, mitFlag(false), { rolle: "kunde", person: "lt1", betrieb: 0, mandantId: "m1" });
    expect(ku.verweigert).toBe(PLAN_FREIGEBEN_GRUND);

    // Leitung (org.edit + plan.publish): falscher Typ abgewiesen, boolean true/false erlaubt.
    const ltTyp = zusammenfuehren(alt, mitFlag("true"), { rolle: "leitung", person: "lt1", betrieb: 0, mandantId: "m1" });
    expect(ltTyp.verweigert).toMatch(/true oder false/);

    const ltAus = zusammenfuehren(alt, mitFlag(false), { rolle: "leitung", person: "lt1", betrieb: 0, mandantId: "m1" });
    expect(ltAus.verweigert).toBeUndefined();
    expect(ltAus.mandanten[0].einstellungen.brEntwurfVerbergen).toBe(false);

    const ltAn = zusammenfuehren(
      ltAus,
      { version: 9, mandanten: [{ ...ltAus.mandanten[0], einstellungen: { ...ltAus.mandanten[0].einstellungen, brEntwurfVerbergen: true } }] },
      { rolle: "leitung", person: "lt1", betrieb: 0, mandantId: "m1" },
    );
    expect(ltAn.verweigert).toBeUndefined();
    expect(ltAn.mandanten[0].einstellungen.brEntwurfVerbergen).toBe(true);

    // Fehlendes Feld in einstellungen behält den gespeicherten Wert.
    const ohneFeld = { ...altM.einstellungen };
    delete ohneFeld.brEntwurfVerbergen;
    const ltOhne = zusammenfuehren(
      alt,
      { version: 9, mandanten: [{ ...altM, einstellungen: ohneFeld }] },
      { rolle: "leitung", person: "lt1", betrieb: 0, mandantId: "m1" },
    );
    expect(ltOhne.mandanten[0].einstellungen.brEntwurfVerbergen).toBe(true);

    // Betriebsrat und Subplaner dürfen weder brEntwurfVerbergen noch Vorgaben ändern.
    expect(zusammenfuehren(alt, mitFlag(false), { rolle: "betriebsrat", person: "br1", betrieb: 0, mandantId: "m1" })).toBeNull();
    const sv = zusammenfuehren(alt, mitFlag(false), { rolle: "subplaner", person: "sv1", betrieb: 0, mandantId: "m1" });
    expect(sv.verweigert).toBeTruthy();
  });
});

describe("Subplaner-Planungsrecht und Betriebsrat-Sperre", () => {
  const basis = () => ({ version: 9, mandanten: [mandantBasis("m1")] });
  const svSitz = { rolle: "subplaner", person: "sv1", betrieb: 0, mandantId: "m1" };

  it("Rechtematrix trennt subplaner und betriebsrat sauber", () => {
    expect(darf("subplaner", "plan.edit.unit")).toBe(true);
    expect(darf("subplaner", "req.approve.unit")).toBe(true);
    for (const r of ["plan.edit.all", "plan.publish", "org.edit", "roles.assign", "audit.view", "export.data"]) {
      expect(darf("subplaner", r), `subplaner:${r}`).toBe(false);
    }
    for (const r of ["plan.edit.own", "plan.edit.unit", "plan.edit.all", "plan.publish", "req.approve.unit", "org.edit", "roles.assign"]) {
      expect(darf("betriebsrat", r), `betriebsrat:${r}`).toBe(false);
    }
    expect(darf("betriebsrat", "audit.view")).toBe(true);
  });

  it("Subplaner plant im eigenen Bereich (e1), wird im fremden Bereich (e2) und bei angehefteten Tagen abgewiesen", () => {
    const alt = basis();
    const eigenPlan = { ...alt.mandanten[0], abweichungen: { "ma1|2099-05-10": "F" } };
    const ok = zusammenfuehren(alt, { version: 9, mandanten: [eigenPlan] }, svSitz);
    expect(ok.verweigert).toBeUndefined();
    expect(ok.mandanten[0].abweichungen["ma1|2099-05-10"]).toBe("F");

    const fremdPlan = { ...alt.mandanten[0], abweichungen: { "ma2|2099-05-10": "F" } };
    const neinFremd = zusammenfuehren(alt, { version: 9, mandanten: [fremdPlan] }, svSitz);
    expect(neinFremd.verweigert).toMatch(/nicht zu deinem Bereich/);

    const altMitPin = {
      version: 9,
      mandanten: [
        mandantBasis("m1", {
          angeheftet: { "ma1|2099-05-10": { am: "2026-12-10T10:00:00.000Z", vonRolle: "leitung" } },
        }),
      ],
    };
    const neinPin = zusammenfuehren(
      altMitPin,
      { version: 9, mandanten: [{ ...altMitPin.mandanten[0], abweichungen: { "ma1|2099-05-10": "F" } }] },
      svSitz,
    );
    expect(neinPin.verweigert).toMatch(/angeheftet/);
  });

  it("Subplaner darf weder Freigaben noch Planstände schreiben; Rollenwiderruf auf mitarbeiter wirkt sofort", () => {
    const alt = basis();
    const mitFreigabe = { ...alt.mandanten[0], freigaben: { "2099-05": { stand: 1 }, "2099-06": { stand: 1 } } };
    expect(zusammenfuehren(alt, { version: 9, mandanten: [mitFreigabe] }, svSitz).verweigert).toBe(PLAN_FREIGEBEN_GRUND);

    const mitPlanstand = { ...alt.mandanten[0], planstaende: { "2099-05": { hash: "abc" } } };
    expect(zusammenfuehren(alt, { version: 9, mandanten: [mitPlanstand] }, svSitz).verweigert).toBe(PLAN_FREIGEBEN_GRUND);

    const herabgestuft = {
      version: 9,
      mandanten: [
        mandantBasis("m1", {
          personen: alt.mandanten[0].personen.map((p) => (p.id === "sv1" ? { ...p, rolle: "mitarbeiter" } : p)),
        }),
      ],
    };
    expect(wirksameRolle(svSitz, herabgestuft)).toBe("mitarbeiter");
  });

  it("Betriebsrat kann weder Plan noch Vorgaben noch Freigaben schreiben", () => {
    const alt = basis();
    const brSitz = { rolle: "betriebsrat", person: "br1", betrieb: 0, mandantId: "m1" };
    expect(zusammenfuehren(alt, { version: 9, mandanten: [{ ...alt.mandanten[0], abweichungen: { "ma1|2099-05-10": "F" } }] }, brSitz)).toBeNull();
    expect(zusammenfuehren(alt, { version: 9, mandanten: [{ ...alt.mandanten[0], vorgaben: [{ id: "x" }] }] }, brSitz)).toBeNull();
    expect(zusammenfuehren(alt, { version: 9, mandanten: [{ ...alt.mandanten[0], freigaben: { "2099-05": { stand: 1 } } }] }, brSitz)).toBeNull();
  });
});

describe("Vertretung & Governance über HTTP (Rollen, Widerruf, Cross-Tenant)", () => {
  let wurzel, laden, daten, vertretungWeg, governanceModul, B, K, CODES, V, abloesebuchProbe;
  let nr = 0;
  let jetzt = T0;
  const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
  const weiter = (s = 30) => uhr(jetzt + s * 1000);
  const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));
  const kopf = (extra = {}) => ({
    host: WIRT,
    origin: `http://${WIRT}`,
    "content-type": "application/json",
    "x-forwarded-for": `10.92.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...extra,
  });
  const lies = async (res) => {
    const roh = await res.text();
    let datenObj = {};
    try { datenObj = JSON.parse(roh); } catch { /* leer */ }
    return { status: res.status, roh, ...datenObj };
  };
  const anmelden = async (rumpf) => {
    nr += 1;
    return lies(await daten(new Request(`http://${WIRT}/api/anmelden`, {
      method: "POST",
      headers: kopf(),
      body: JSON.stringify(rumpf),
    }), {}));
  };
  const vertretung = async (pfad, rumpf, token = null) => {
    nr += 1;
    return lies(await vertretungWeg(new Request(`http://${WIRT}${pfad}`, {
      method: "POST",
      headers: kopf(token ? { authorization: `Bearer ${token}` } : {}),
      body: JSON.stringify(rumpf),
    })));
  };
  const governance = async (token = null, an = undefined, methode = "GET") => {
    nr += 1;
    const req = new Request(`http://${WIRT}/api/governance`, {
      method: methode,
      headers: kopf(token ? { authorization: `Bearer ${token}` } : {}),
    });
    const res = await (an === undefined ? governanceModul.default(req) : governanceModul.governanceBehandeln(req, an));
    return lies(res);
  };

  let codeNr = 0;
  async function zugang(raum, rolle, personId, mandantId, betrieb = 0) {
    codeNr += 1;
    const code = `S24-V${String(codeNr).padStart(3, "0")}-${String(codeNr).padStart(4, "0")}`;
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(code), {
      name: `Test ${personId || rolle}`,
      bestand: raum,
      rolle,
      person: personId,
      betrieb,
      mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    return { code, geheimnis: null };
  }
  async function einrichten(z) {
    weiter();
    const b = await anmelden({ zugangscode: z.code, zweifaktorAktion: "beginnen" });
    expect(b.status, b.roh).toBe(200);
    const f = await anmelden({ zugangscode: z.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
    expect(f.status, f.roh).toBe(200);
    z.geheimnis = b.geheimnis;
  }
  async function sitzung(z) {
    weiter();
    const a = await anmelden(z.geheimnis ? { zugangscode: z.code, zweifaktor: totp(z.geheimnis) } : { zugangscode: z.code });
    expect(a.status, a.roh).toBe(200);
    return a.token;
  }

  let raum, betr, betr2, ltA1, ltA2, ltA3, plA, svA, brA, maA, ltB1, wegA, unbestWegA, benennungA;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    uhr(T0);
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-08-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-s24-08-0123456789abcdef";
    delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
    process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
    process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true";

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const SCHUTZ = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
    SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
    SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };

    daten = (await import("../server/funktionen/daten.mjs")).default;
    vertretungWeg = (await import("../server/funktionen/vertretung.mjs")).default;
    governanceModul = await import("../server/funktionen/governance.mjs");
    B = await import("../server/lib/bestand.mjs");
    K = await import("../server/lib/konten.mjs");
    CODES = await import("../server/lib/codes.mjs");
    V = await import("../server/lib/kontowiederherstellung-vertretung.mjs");
    abloesebuchProbe = await abloesebuchWirksam({ laden, wurzel });

    raum = "s24-08-raum";
    const s = (rolle, vonPerson) => ({ am: "2026-12-10T10:00:00.000Z", vonRolle: rolle, vonPerson });
    const mA = mandantBasis("mA", {
      personen: [
        person("lt1", "leitung", "ALLE"),
        person("lt2", "leitung", "ALLE"),
        person("lt3", "leitung", "ALLE"),
        person("pl1", "planer", "ALLE"),
        person("sv1", "subplaner", "e1"),
        person("br1", "betriebsrat", "ALLE"),
        person("ma1", "mitarbeiter", "e1"),
      ],
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        planFreigabePflicht: true,
        kiSteuerung: {
          betrieb: { an: true, ...s("leitung", "GEHEIM-LT-A") },
          funktionen: { F3: { an: true, ...s("leitung", "GEHEIM-LT-A") } },
          protokoll: [
            { art: "betrieb-an", ziel: "betrieb", wert: true, ...s("leitung", "GEHEIM-LT-A") },
            { art: "funktion-an", ziel: "F3", wert: true, ...s("leitung", "GEHEIM-LT-A") },
          ],
        },
      },
    });
    const mB = mandantBasis("mB", {
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        planFreigabePflicht: true,
        kiSteuerung: {
          protokoll: [
            { art: "planer-an", ziel: "planer", wert: true, ...s("leitung", "GEHEIM-LT-B") },
          ],
        },
      },
    });
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [mA, mB] }, { durch: "S24-08" });

    betr = await zugang("betreiber-s24", "betreiber", null, null, 0);
    await einrichten(betr);
    ltA1 = await zugang(raum, "leitung", "lt1", "mA", 0);
    ltA2 = await zugang(raum, "leitung", "lt2", "mA", 0);
    ltA3 = await zugang(raum, "leitung", "lt3", "mA", 0);
    plA = await zugang(raum, "planer", "pl1", "mA", 0);
    svA = await zugang(raum, "subplaner", "sv1", "mA", 0);
    brA = await zugang(raum, "betriebsrat", "br1", "mA", 0);
    maA = await zugang(raum, "mitarbeiter", "ma1", "mA", 0);
    ltB1 = await zugang(raum, "leitung", "lt1", "mB", 1);
    for (const z of [ltA1, ltA2, ltA3, ltB1]) await einrichten(z);

    // Geeigneter Rückrufweg für mA (8 Tage vor T0 bestätigt, außerhalb der 7-Tage-Karenz)
    const h = await V.rueckrufwegHinterlegen(laden(), {
      raum,
      mandantId: "mA",
      betrieb: 0,
      art: "telefon",
      bezug: "AKTE-S24-08",
      person: "gf-extern",
      von: "betreiber:initial",
      ms: jetzt - 9 * 24 * H,
    });
    expect(h.ok).toBe(true);
    expect(await V.rueckrufwegBestaetigen(laden(), { id: h.id, von: "leitung-extern", ms: jetzt - 8 * 24 * H })).toMatchObject({ ok: true });
    wegA = h.id;

    // Unbestätigter Rückrufweg für Cross-Tenant-Bestätigungstest
    const h2 = await V.rueckrufwegHinterlegen(laden(), {
      raum,
      mandantId: "mA",
      betrieb: 0,
      art: "telefon",
      bezug: "AKTE-S24-08-B",
      person: "gf-extern-2",
      von: "betreiber:initial",
      ms: jetzt - 1 * H,
    });
    expect(h2.ok).toBe(true);
    unbestWegA = h2.id;
  }, 300000);

  afterAll(async () => {
    if (abloesebuchProbe) await abloesebuchProbe.aufraeumen();
    vi.useRealTimers();
    delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
    await rm(wurzel, { recursive: true, force: true });
  });

  it("Vertretung: /bestaetigen ist immer 409; nur Leitung benennt; planer/subplaner/br/ma/betreiber erhalten 403", async () => {
    expect(await vertretung("/api/vertretung/bestaetigen", { bestaetigung: "x" })).toMatchObject({
      status: 409,
      vertretung: "rueckruf-erforderlich",
    });
    for (const z of [plA, svA, brA, maA, betr]) {
      const tok = await sitzung(z);
      for (const pfad of ["/api/vertretung/benennen", "/api/vertretung/widersprechen", "/api/vertretung/liste"]) {
        expect((await vertretung(pfad, {}, tok)).status, `${z.code} ${pfad}`).toBe(403);
      }
    }
    const tA1 = await sitzung(ltA1);
    weiter();
    const b = await vertretung("/api/vertretung/benennen", { bestaetigung: { zweifaktor: totp(ltA1.geheimnis) } }, tA1);
    expect(b.status, b.roh).toBe(200);
    expect(b.zugangscode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    benennungA = { id: b.id, code: b.zugangscode };
  });

  it("Vertretung: Betreiber vermerkt Rückruf nur mit 6-stelligem App-Code und einzigem Betreiberzugang; Selbst-Gegenzeichnung 403", async () => {
    const tBetr = await sitzung(betr);
    // Ohne gültigen 6-stelligen TOTP-Code -> 401
    expect(await vertretung("/api/vertretung/rueckruf-vermerken", { id: benennungA.id, rueckrufweg: wegA }, tBetr)).toMatchObject({
      status: 401,
      zweifaktor: "erforderlich",
    });

    // Zweiter nutzbarer Betreiberzugang -> 409 mehrere-betreiber
    betr2 = await zugang("betreiber-s24-2", "betreiber", null, null, 0);
    weiter();
    expect(await vertretung("/api/vertretung/rueckruf-vermerken", {
      id: benennungA.id,
      rueckrufweg: wegA,
      zweifaktor: totp(betr.geheimnis),
    }, tBetr)).toMatchObject({
      status: 409,
      vertretung: "mehrere-betreiber",
    });

    // Zweiten Betreiberzugang sperren -> genau ein nutzbarer Betreiberzugang
    await K.kontoAendern(laden(), CODES.ablageSchluessel(betr2.code), (alt) => ({ ...alt, gesperrt: true }));
    weiter();
    const v = await vertretung("/api/vertretung/rueckruf-vermerken", {
      id: benennungA.id,
      rueckrufweg: wegA,
      zweifaktor: totp(betr.geheimnis),
    }, tBetr);
    expect(v.status, v.roh).toBe(200);

    // Die benennende Leitung darf nicht selbst gegenzeichnen (403 selbst)
    const tA1 = await sitzung(ltA1);
    weiter();
    expect(await vertretung("/api/vertretung/gegenzeichnen", {
      id: benennungA.id,
      bestaetigung: { zweifaktor: totp(ltA1.geheimnis) },
    }, tA1)).toMatchObject({
      status: 403,
      vertretung: "selbst",
    });

    // Betreiber darf nicht gegenzeichnen
    weiter();
    expect((await vertretung("/api/vertretung/gegenzeichnen", {
      id: benennungA.id,
      bestaetigung: { zweifaktor: totp(betr.geheimnis) },
    }, tBetr)).status).toBe(403);
  });

  it("Vertretung Cross-Tenant: fremde Leitung (mB) sieht nichts, bestätigt/gegenzeichnet/widerspricht mA nicht", async () => {
    const tB = await sitzung(ltB1);
    const listeB = await vertretung("/api/vertretung/liste", {}, tB);
    expect(listeB.status).toBe(200);
    expect(listeB.benennungen).toEqual([]);

    weiter();
    expect((await vertretung("/api/vertretung/rueckrufweg-bestaetigen", {
      id: unbestWegA,
      bestaetigung: { zweifaktor: totp(ltB1.geheimnis) },
    }, tB)).status).toBe(404);

    weiter();
    expect((await vertretung("/api/vertretung/gegenzeichnen", {
      id: benennungA.id,
      bestaetigung: { zweifaktor: totp(ltB1.geheimnis) },
    }, tB)).status).toBe(404);

    const widB = await vertretung("/api/vertretung/widersprechen", { id: benennungA.id }, tB);
    expect(widB).toMatchObject({ status: 200, widersprochen: 0 });
    expect((await V.benennungLesen(laden(), benennungA.id)).widerspruch).toBeNull();
    expect((await K.kontoLesen(laden(), CODES.ablageSchluessel(benennungA.code))).gesperrt).toBeFalsy();
  });

  it("Vertretung Liste & Widerruf: Liste ohne Code/Personenkennung; Widerruf sperrt den Vertretungscode", async () => {
    const tA2 = await sitzung(ltA2);
    const listeA = await vertretung("/api/vertretung/liste", {}, tA2);
    expect(listeA.status).toBe(200);
    expect(listeA.benennungen).toHaveLength(1);
    expect(listeA.benennungen[0]).toMatchObject({ id: benennungA.id, stand: "wartet-auf-gegenzeichnung", vonMir: false });
    expect(listeA.roh).not.toContain(benennungA.code);
    expect(listeA.roh).not.toContain(wegA);
    expect(listeA.roh).not.toContain("gf-extern");

    // Zweite Leitung von mA darf gegenzeichnen
    weiter();
    const g = await vertretung("/api/vertretung/gegenzeichnen", {
      id: benennungA.id,
      bestaetigung: { zweifaktor: totp(ltA2.geheimnis) },
    }, tA2);
    expect(g.status, g.roh).toBe(200);

    // Widerruf sperrt den Code sofort
    const wid = await vertretung("/api/vertretung/widersprechen", { id: benennungA.id }, tA2);
    expect(wid).toMatchObject({ status: 200, widersprochen: 1 });
    expect(await K.kontoLesen(laden(), CODES.ablageSchluessel(benennungA.code))).toMatchObject({ gesperrt: true });
    weiter();
    const loginV = await anmelden({ zugangscode: benennungA.code, zweifaktorAktion: "beginnen" });
    expect(loginV).toMatchObject({ status: 403, fehler: "Dieser Zugang wurde zurückgezogen." });
  });

  it("Governance: Rollen, Cross-Tenant, Datenarmut, Schalter aus und wirksameRolle bei Herabstufung", async () => {
    expect(governanceModul.GOVERNANCE_AN).toBe(true);
    expect((await governance(null)).status).toBe(401);
    expect((await governance(await sitzung(brA), false)).status).toBe(404);
    expect((await governance(await sitzung(ltA1), true, "POST")).status).toBe(405);

    for (const z of [svA, maA, betr]) {
      expect((await governance(await sitzung(z))).status, z.code).toBe(403);
    }

    const gA = await governance(await sitzung(brA));
    expect(gA.status).toBe(200);
    expect(gA.roh).toContain("F3 ");
    expect(gA.roh).not.toContain("Planer eingeschaltet");
    expect(gA.roh).not.toContain("GEHEIM-");
    expect(gA.roh).not.toContain("Vorname-");

    const gB = await governance(await sitzung(ltB1));
    expect(gB.status).toBe(200);
    expect(gB.roh).toContain("Planer eingeschaltet");
    expect(gB.roh).not.toContain("Funktion eingeschaltet");
    expect(gB.roh).not.toContain("GEHEIM-");

    // Herabstufung von lt3 auf mitarbeiter entzieht sowohl Governance als auch Vertretungsrechte sofort (wirksameRolle).
    const tLt3 = await sitzung(ltA3);
    expect((await governance(tLt3)).status).toBe(200);
    const aktuell = await B.bestandLesen(laden(), raum);
    const geaendert = {
      ...aktuell.bestand,
      mandanten: aktuell.bestand.mandanten.map((m) =>
        m.id === "mA"
          ? { ...m, personen: m.personen.map((p) => (p.id === "lt3" ? { ...p, rolle: "mitarbeiter" } : p)) }
          : m),
    };
    await B.bestandSchreiben(laden(), raum, geaendert, { durch: "S24-08-Herabstufung" });
    expect((await governance(tLt3)).status).toBe(403);
    expect((await vertretung("/api/vertretung/liste", {}, tLt3)).status).toBe(403);
    expect((await vertretung("/api/vertretung/widersprechen", {}, tLt3)).status).toBe(403);
  });
});
