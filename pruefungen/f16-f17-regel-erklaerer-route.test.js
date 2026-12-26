/* ==========================================================================
   54-F16 & 54-F17 — HTTP-Route POST /api/regel-uebersetzen & /api/regel-konflikte

   Prüft Methoden-Guard, Authentifizierung, CSRF/Origin, sitzungsRaumTor, 2FA,
   Rollenprüfung gemäß positivliste.mjs (leitung, planer), FREMD-Abweisung,
   Betriebssteuerung (F16/F17 getrennt, Pause, Notschalter), Tarifprüfung
   (protokoll-Header, strikt 403), Rumpfvalidierung (JSON, Größe, Tiefe,
   Schlüssel, Feldgrenzen), Rate-Limit, Determinismus, 0 Schreibvorgänge in
   den Bestand, Freiheit von PII und neutrale 500-Antwort.
   ========================================================================== */
// zeit-ok: Session-Ablauf und aktuelle Betriebstag-Tarifprüfung der HTTP-Route gegen echte Server-Zeit
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { FUNKTIONEN } from "../server/lib/intelligence/positivliste.mjs";
import { SATZ_MAX, satzUebersetzen } from "../server/lib/regel-satz.mjs";
import { vorgabenKonflikte } from "../server/lib/vorgaben-konflikte.mjs";
import { TARIF_FEHLERCODES } from "../server/lib/tarifzugriff.mjs";
import { PREISVERSION_2027 } from "../server/lib/preise.mjs";
import { tarifShadowZuruecksetzen } from "../server/lib/tarif-weg.mjs";

const WIRT = "127.0.0.1:3000";
const PFAD_F16 = "/api/regel-uebersetzen";
const PFAD_F17 = "/api/regel-konflikte";
const RUMPF_MAX = 16 * 1024;
const AM = "2026-12-01T08:00:00.000Z";
const GUELTIGER_SATZ = "Nach Nachtdienst kein Frühdienst";
const KI_BEIDE_AN = {
  betrieb: { an: true, am: AM },
  funktionen: {
    F16: { an: true, am: AM },
    F17: { an: true, am: AM },
  },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
};
const INTEL_AKTIV = {
  intelligence: {
    tarif: "assist",
    ab: "2020-01",
    zustimmung: { von: "Testleitung", datum: "2020-01-01" },
  },
};

const basisVorgabe = (id, regelart, parameter, extra = {}) => ({
  id,
  name: id,
  status: "aktiv",
  regelart,
  parameter,
  geltung: { art: "betrieb" },
  staerke: "muss",
  prioritaet: 1,
  grundlage: { art: "hausregel" },
  ...extra,
});
const KONFLIKT_VORGABEN = [
  basisVorgabe("z-min-n", "zaehlregel", { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "mindestens", grenze: 10 }),
  basisVorgabe("z-max-n", "zaehlregel", { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 4 }),
];

let wurzel, laden, daten, modul, kontoSchreiben, ablageSchluessel, B, schutz, loeschbuch, sitzungen, rechte, kiSteuerung, grenze;
let nr = 0;
/** @type {Record<string, string>} */
const T = {};

function betrieb(id, {
  tarif = "pro",
  preisgestaltung = INTEL_AKTIV,
  kiSteuerung = KI_BEIDE_AN,
  vorgaben = KONFLIKT_VORGABEN,
  extra = {},
} = {}) {
  const personen = [
    { id: "lt", vorname: "LeitVorname", nachname: "LeitNachname", rolle: "leitung", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ltlim", vorname: "LimitVorname", nachname: "LimitNachname", rolle: "leitung", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ltzf", vorname: "ZweiVorname", nachname: "ZweiNachname", rolle: "leitung", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "pl", vorname: "PlanVorname", nachname: "PlanNachname", rolle: "planer", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "plzf", vorname: "PlanZweiVorname", nachname: "PlanZweiNachname", rolle: "planer", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "sv", vorname: "SubVorname", nachname: "SubNachname", rolle: "subplaner", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "br", vorname: "BratVorname", nachname: "BratNachname", rolle: "betriebsrat", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ku", vorname: "KundeVorname", nachname: "KundeNachname", rolle: "kunde", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ma", vorname: "Mira", nachname: "Testfall", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  ];
  const einstellungen = { ruhezeit: 11, maxFolge: 6, ...(kiSteuerung ? { kiSteuerung: structuredClone(kiSteuerung) } : {}) };
  return {
    id,
    name: `Haus ${id}`,
    bundesland: "HB",
    tarif,
    preisversion: PREISVERSION_2027,
    einheiten: [{ id: "e1", name: "Gruppe e1" }],
    personen,
    qualifikationen: [{ id: "q1", kurz: "PFK", name: "Pflegefachkraft" }],
    dienstarten: [
      { id: "d-f", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30 },
      { id: "d-s", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00", pause: 30 },
      { id: "d-n", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30 },
    ],
    vorgaben: structuredClone(vorgaben),
    abweichungen: {},
    abwesenheiten: [],
    einstellungen,
    ...(preisgestaltung ? { preisgestaltung: structuredClone(preisgestaltung) } : {}),
    ...extra,
  };
}

const schreiben = (raum, b) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [b] }, { durch: "Pruefung" });
const aendern = async (raum, id, fn) => {
  const g = await B.bestandLesen(laden(), raum);
  const b = structuredClone(g.bestand.mandanten.find((m) => m.id === id));
  fn(b);
  await schreiben(raum, b);
};

async function anfrage(handler, pfad, { methode = "POST", rumpf, token, herkunft = true, extraKopf = {} } = {}) {
  nr += 1;
  /** @type {Record<string, string>} */
  const kopf = { host: WIRT, "x-forwarded-for": `10.16.${Math.floor(nr / 250)}.${nr % 250}`, ...extraKopf };
  if (herkunft) kopf.origin = typeof herkunft === "string" ? herkunft : `http://${WIRT}`;
  if (methode !== "GET" && methode !== "HEAD") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const init = { method: methode, headers: kopf };
  if (methode !== "GET" && methode !== "HEAD" && rumpf !== undefined) {
    init.body = typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf);
  }
  const res = await handler(new Request(`http://${WIRT}${pfad}`, init), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, headers: res.headers, text, json };
}

const f16 = (token, rumpf = { satz: GUELTIGER_SATZ }, extra = {}) =>
  anfrage(modul.default, PFAD_F16, { token, rumpf, ...extra });
const f17 = (token, rumpf = {}, extra = {}) =>
  anfrage(modul.default, PFAD_F17, { token, rumpf, ...extra });

async function sitzung(code, rolle, person, mandantId, raum = "re-intel", extra = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `${rolle} ${person}`, bestand: raum, rolle, person, betrieb: 0, mandantId,
    angelegt: "2026-01-01T00:00:00.000Z", ...extra,
  });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.json.token, a.text).toBeTruthy();
  return a.json.token;
}

async function rawSitzung(token, eintrag, prefix = "sk") {
  await sitzungen.sitzungsSpeicher().setJSON(
    `${prefix}:${createHash("sha256").update(token).digest("hex")}`,
    {
      bestand: "re-intel",
      rolle: "leitung",
      person: "lt",
      mandantId: "m-intel",
      betrieb: 0,
      bis: Date.now() + 600_000,
      zuletzt: Date.now(),
      ...eintrag,
    },
  );
  return token;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-f16-f17-route-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_LOESCHBUCH;
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenze = { ...schutz.GRENZEN.gutachten };
  schutz.GRENZEN.gutachten = { ...grenze, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  modul = await import("../server/funktionen/regel-erklaerer.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  loeschbuch = await import("../server/lib/loeschbuch.mjs");
  sitzungen = await import("../server/lib/sitzungen.mjs");
  rechte = await import("../server/lib/rechte.mjs");
  kiSteuerung = await import("../server/lib/ki-steuerung.mjs");

  await schreiben("re-intel", betrieb("m-intel", { preisgestaltung: INTEL_AKTIV }));
  await schreiben("re-ohne-intel", betrieb("m-ohne-intel", { preisgestaltung: null }));
  await schreiben("re-aus", betrieb("m-aus", { kiSteuerung: null }));
  await schreiben("re-leer", betrieb("m-leer", { vorgaben: [] }));
  await schreiben("re-geloescht", betrieb("m-del"));

  T.lt = await sitzung("RE01-LLLL-0001", "leitung", "lt", "m-intel", "re-intel");
  T.pl = await sitzung("RE02-PPPP-0002", "planer", "pl", "m-intel", "re-intel");
  T.sv = await sitzung("RE03-SSSS-0003", "subplaner", "sv", "m-intel", "re-intel");
  T.br = await sitzung("RE04-BBBB-0004", "betriebsrat", "br", "m-intel", "re-intel");
  T.ma = await sitzung("RE05-MMMM-0005", "mitarbeiter", "ma", "m-intel", "re-intel");
  T.ku = await sitzung("RE06-KKKK-0006", "kunde", "ku", "m-intel", "re-intel");
  T.betr = await sitzung("RE07-BTRB-0007", "betreiber", null, null, "re-intel");
  T.herab = await sitzung("RE08-HRAB-0008", "leitung", "ma", "m-intel", "re-intel");
  T.demo = await sitzung("RE09-DEMO-0009", "leitung", "lt", "m-intel", "re-intel", { demo: true });
  T.ohnePerson = await sitzung("RE10-OHNP-0010", "leitung", null, "m-intel", "re-intel");
  T.sich = await rawSitzung("re-sicherungsschluessel-test-token", {});
  T.fremdIntel = await rawSitzung("re-fremd-intel-test-token", { intelligence: true }, "t");
  T.fremdPlatz = await rawSitzung("re-fremd-platz-test-token", { platzhalter: true }, "t");
  T.ohneIntel = await sitzung("RE13-NOIN-0013", "leitung", "lt", "m-ohne-intel", "re-ohne-intel");
  T.aus = await sitzung("RE14-KAUS-0014", "leitung", "lt", "m-aus", "re-aus");
  T.leer = await sitzung("RE15-LEER-0015", "leitung", "lt", "m-leer", "re-leer");
  T.del = await sitzung("RE16-LOES-0016", "leitung", "lt", "m-del", "re-geloescht");
}, 180000);

afterAll(async () => {
  schutz.GRENZEN.gutachten = grenze;
  await rm(wurzel, { recursive: true, force: true });
});

afterEach(() => {
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_LOESCHBUCH;
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  loeschbuch.loeschbuchVergessen();
  tarifShadowZuruecksetzen();
  schutz.GRENZEN.gutachten = { ...grenze, versuche: 100000 };
  vi.restoreAllMocks();
});

describe("54-F16/F17 Route-Metadaten, Methoden-Guard, CSRF, 401 und Raumtor", () => {
  it("exportiert beide Pfade, 16 KiB Größenlimit und Lesegrenze", () => {
    expect(modul.config).toEqual({
      path: [PFAD_F16, PFAD_F17],
      rumpfMax: RUMPF_MAX,
      lesegrenze: true,
      kiDispatcher: true,
    });
    expect(FUNKTIONEN.F16.rollen).toEqual(["leitung", "planer"]);
    expect(FUNKTIONEN.F17.rollen).toEqual(["leitung", "planer"]);
  });

  it("weist andere Methoden als POST mit 405 und Allow: POST ab (beide Routen)", async () => {
    for (const methode of ["GET", "PUT", "DELETE", "PATCH"]) {
      for (const r of [await f16(T.lt, undefined, { methode }), await f17(T.lt, undefined, { methode })]) {
        expect(r.status, methode).toBe(405);
        expect(r.headers.get("allow")).toBe("POST");
      }
    }
  });

  it("weist unbekannten Pfad mit 404 ab", async () => {
    const r = await anfrage(modul.regelErklaererBehandeln, "/api/regel-uebersetzen/extra", { token: T.lt, rumpf: {} });
    expect(r.status).toBe(404);
  });

  it("weist Anfragen ohne gültige Sitzung fail-closed mit 401 ab (beide Routen)", async () => {
    for (const fn of [f16, f17]) {
      expect((await fn(undefined)).status).toBe(401);
      expect((await fn("ungueltig-token")).status).toBe(401);
    }
  });

  it("weist fremde oder ungültige Origin-Header (CSRF) mit 403 ab (beide Routen)", async () => {
    for (const [fn, body] of [[f16, { satz: GUELTIGER_SATZ }], [f17, {}]]) {
      expect((await fn(T.lt, body, { herkunft: "https://boese.example" })).status).toBe(403);
      expect((await fn(T.lt, body, { herkunft: "kein-url" })).status).toBe(403);
    }
  });

  it("sperrt bei aktivem sitzungsRaumTor vor Betriebssteuerung und Kernlogik (503)", async () => {
    expect((await loeschbuch.loeschungenVermerken(laden(), [{ art: "raum", raum: "re-geloescht" }])).geschrieben).toBe(true);
    process.env.CENTRIC_LOESCHBUCH = "true";
    loeschbuch.loeschbuchVergessen();
    for (const fn of [f16, f17]) {
      const torSpy = vi.spyOn(loeschbuch, "sitzungsRaumTor");
      const steuerSpy = vi.spyOn(kiSteuerung, "kiBetriebsEntscheidung");
      const r = await fn(T.del);
      expect(r.status).toBe(503);
      expect(torSpy).toHaveBeenCalledTimes(1);
      expect(steuerSpy).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    }
  });
});

describe("54-F16/F17 Zweiter Faktor, Rollenprüfung und FREMD-Zugänge", () => {
  it("erzwingt 2FA bei aktiver Pflicht (401 + neu-anmelden + Sitzung beendet) für leitung und planer", async () => {
    const tLt = await sitzung("RE20-ZFLT-0020", "mitarbeiter", "ltzf", "m-intel", "re-intel");
    const tPl = await sitzung("RE21-ZFPL-0021", "mitarbeiter", "plzf", "m-intel", "re-intel");
    const tLtDirekt = await sitzung("RE23-ZFLD-0023", "leitung", "ltzf", "m-intel", "re-intel");
    expect((await f16(tLt)).status).toBe(200);
    expect((await f17(tPl)).status).toBe(200);

    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    const r1 = await f16(tLt);
    expect(r1.status).toBe(401);
    expect(r1.json.zweifaktor).toBe("neu-anmelden");
    expect(r1.json.vorgabe).toBeUndefined();

    const r2 = await f17(tPl);
    expect(r2.status).toBe(401);
    expect(r2.json.zweifaktor).toBe("neu-anmelden");
    expect(r2.json.konflikte).toBeUndefined();

    expect((await f16(tLtDirekt)).status).toBe(401);
    expect((await f16(T.ma)).status).toBe(403);
    delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    expect((await f16(tLt)).status).toBe(401);
    expect((await f17(tPl)).status).toBe(401);
  });

  it("erlaubt genau leitung und planer (positivliste.mjs); weist andere Rollen/FREMD mit 403 und Sicherungsschlüssel mit 401 ab", async () => {
    for (const k of ["lt", "pl"]) {
      expect((await f16(T[k])).status, `F16 ${k}`).toBe(200);
      expect((await f17(T[k])).status, `F17 ${k}`).toBe(200);
    }
    for (const k of ["sv", "br", "ma", "ku", "betr", "herab", "demo", "ohnePerson", "fremdIntel", "fremdPlatz"]) {
      expect((await f16(T[k])).status, `F16 ${k}`).toBe(403);
      expect((await f17(T[k])).status, `F17 ${k}`).toBe(403);
    }
    expect((await f16(T.sich)).status).toBe(401);
    expect((await f17(T.sich)).status).toBe(401);
  });
});

describe("54-F16/F17 Betriebssteuerung, Notschalter und Tarifprüfung", () => {
  it("antwortet 404 bei fehlender Steuerung, Hauptschalter aus, unbeantworteter Frage und getrennten Schaltern", async () => {
    expect((await f16(T.aus)).status).toBe(404);
    expect((await f17(T.aus)).status).toBe(404);

    for (const steuerung of [
      { ...KI_BEIDE_AN, betrieb: { an: false, am: AM } },
      { betrieb: { an: true, am: AM }, funktionen: { F16: { an: true, am: AM }, F17: { an: true, am: AM } } },
    ]) {
      await aendern("re-intel", "m-intel", (b) => { b.einstellungen.kiSteuerung = structuredClone(steuerung); });
      expect((await f16(T.lt)).status).toBe(404);
      expect((await f17(T.lt)).status).toBe(404);
    }

    await aendern("re-intel", "m-intel", (b) => {
      b.einstellungen.kiSteuerung = { ...structuredClone(KI_BEIDE_AN), funktionen: { F16: { an: false, am: AM }, F17: { an: true, am: AM } } };
    });
    expect((await f16(T.lt)).status).toBe(404);
    expect((await f17(T.lt)).status).toBe(200);

    await aendern("re-intel", "m-intel", (b) => {
      b.einstellungen.kiSteuerung = { ...structuredClone(KI_BEIDE_AN), funktionen: { F16: { an: true, am: AM }, F17: { an: false, am: AM } } };
    });
    expect((await f16(T.lt)).status).toBe(200);
    expect((await f17(T.lt)).status).toBe(404);

    await aendern("re-intel", "m-intel", (b) => { b.einstellungen.kiSteuerung = structuredClone(KI_BEIDE_AN); });
  });

  it("antwortet 404 bei Betriebsrat-Pause, Leitung-Pause und Systemsperre", async () => {
    for (const sperre of [
      { pause: { aktiv: true, nr: 1, am: AM, vonRolle: "betriebsrat" } },
      { leitungPause: { aktiv: true, nr: 1, am: AM, vonRolle: "leitung" } },
      { systemSperre: { aktiv: true, nr: 1, am: AM, vonRolle: "system" } },
    ]) {
      await aendern("re-intel", "m-intel", (b) => { b.einstellungen.kiSteuerung = { ...structuredClone(KI_BEIDE_AN), ...sperre }; });
      expect((await f16(T.lt)).status).toBe(404);
      expect((await f17(T.lt)).status).toBe(404);
    }
    await aendern("re-intel", "m-intel", (b) => { b.einstellungen.kiSteuerung = structuredClone(KI_BEIDE_AN); });
  });

  it("antwortet 404 bei globalem und betriebsbezogenem Notschalter", async () => {
    process.env.CENTRIC_KI_NOTSCHALTER = "true";
    expect((await f16(T.lt)).status).toBe(404);
    expect((await f17(T.lt)).status).toBe(404);
    process.env.CENTRIC_KI_NOTSCHALTER = "re-intel/m-intel";
    expect((await f16(T.lt)).status).toBe(404);
    expect((await f17(T.lt)).status).toBe(404);
    process.env.CENTRIC_KI_NOTSCHALTER = "anderer-raum/anderer-betrieb";
    expect((await f16(T.lt)).status).toBe(200);
    expect((await f17(T.lt)).status).toBe(200);
  });

  it("prüft Tarif (Default protokoll mit Hinweis-Header; strikt 403 ohne Intelligence-Abo)", async () => {
    // Default = protokoll
    const r16Prot = await f16(T.ohneIntel);
    const r17Prot = await f17(T.ohneIntel);
    expect(r16Prot.status).toBe(200);
    expect(r17Prot.status).toBe(200);
    expect(r16Prot.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");
    expect(r17Prot.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");

    // Mit aktivem Intelligence-Abo kein Shadow-Header
    const r16Ok = await f16(T.lt);
    const r17Ok = await f17(T.lt);
    expect(r16Ok.status).toBe(200);
    expect(r17Ok.status).toBe(200);
    expect(r16Ok.headers.get("x-centric-tarif-pruefung")).toBeNull();
    expect(r17Ok.headers.get("x-centric-tarif-pruefung")).toBeNull();

    // Strikt-Modus ohne Intelligence-Abo → 403
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const r16Strikt = await f16(T.ohneIntel);
    const r17Strikt = await f17(T.ohneIntel);
    expect([r16Strikt.status, r16Strikt.json.code]).toEqual([403, TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT]);
    expect([r17Strikt.status, r17Strikt.json.code]).toEqual([403, TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT]);
    expect((await f16(T.lt)).status).toBe(200);
    expect((await f17(T.lt)).status).toBe(200);
  });
});

describe("54-F16/F17 Rumpfvalidierung und Rate-Limit", () => {
  it("weist ungültiges JSON, Nicht-Objekte, unbekannte/verbotene Schlüssel und zu tiefe Rümpfe mit 400 ab", async () => {
    const tief = "[".repeat(70) + "]".repeat(70);
    for (const body of ["{kaputt", "[]", "null", "\"text\"", "42", "{\"extra\":1}", "{\"__proto__\":{}}", "{\"toString\":1}", tief]) {
      expect((await f16(T.lt, body)).status, `F16 ${body}`).toBe(400);
      expect((await f17(T.lt, body)).status, `F17 ${body}`).toBe(400);
    }
    expect((await f16(T.lt, "")).status).toBe(400);
    for (const bad of [{}, { satz: 123 }, { satz: "a".repeat(SATZ_MAX + 1) }, { satz: GUELTIGER_SATZ, mandant: {} }, { satz: GUELTIGER_SATZ, id: "BAD_ID" }, { satz: GUELTIGER_SATZ, id: null }]) {
      expect((await f16(T.lt, bad)).status, `F16 ${JSON.stringify(bad)}`).toBe(400);
    }
  });

  it("weist zu große Rümpfe (Bytes, Mehrbyte-UTF-8 und Content-Length) mit 413 ab", async () => {
    const gross = JSON.stringify({ satz: "a".repeat(RUMPF_MAX + 10) });
    const mehrbyte = JSON.stringify({ satz: "ä".repeat(RUMPF_MAX / 2 + 5) });
    expect(Buffer.byteLength(mehrbyte, "utf8")).toBeGreaterThan(RUMPF_MAX);
    for (const fn of [f16, f17]) {
      expect((await fn(T.lt, gross)).status).toBe(413);
      expect((await fn(T.lt, mehrbyte)).status).toBe(413);
      expect((await fn(T.lt, "{}", { extraKopf: { "content-length": String(RUMPF_MAX + 1) } })).status).toBe(413);
    }
  });

  it("begrenzt überzählige Anfragen mit 429", async () => {
    schutz.GRENZEN.gutachten = { versuche: 2, fenster: 60, sperre: 60 };
    const tLim = await sitzung("RE22-LIMT-0022", "leitung", "ltlim", "m-intel", "re-intel");
    expect((await f16(tLim)).status).toBe(200);
    expect((await f17(tLim)).status).toBe(200);
    expect((await f16(tLim)).status).toBe(429);
  });
});

describe("54-F16/F17 Determinismus, 0 Writes, Datenschutz und Fehlerhärtung", () => {
  it("F16 delegiert deterministisch an satzUebersetzen ohne Bestandsänderung und ohne Personen-Leak", async () => {
    const vorher = JSON.stringify((await B.bestandLesen(laden(), "re-intel")).bestand);
    const mandant = (await B.bestandLesen(laden(), "re-intel")).bestand.mandanten[0];
    const erwartet = satzUebersetzen(GUELTIGER_SATZ, mandant, "vg-entwurf");

    const r1 = await f16(T.lt, { satz: GUELTIGER_SATZ });
    const r2 = await f16(T.lt, { satz: GUELTIGER_SATZ });
    expect(r1.status).toBe(200);
    expect(r1.text).toBe(r2.text);
    expect(r1.headers.get("cache-control")).toBe("no-store");
    expect(r1.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r1.json).toEqual({ ok: true, funktion: "F16", ...erwartet });

    const rId = await f16(T.pl, { satz: GUELTIGER_SATZ, id: "vg-eigene-1" });
    expect(rId.status).toBe(200);
    expect(rId.json.vorgabe.id).toBe("vg-eigene-1");

    const rLeer = await f16(T.lt, { satz: "   " });
    expect(rLeer.status).toBe(200);
    expect(rLeer.json.status).toBe("rueckfrage");

    const rMerkmal = await f16(T.lt, { satz: "K r a n k nach Nachtdienst kein Frühdienst" });
    expect(rMerkmal.status).toBe(200);
    expect(rMerkmal.json.status).toBe("abgelehnt");
    expect(rMerkmal.text).not.toContain("K r a n k");

    const rName = await f16(T.lt, { satz: "Nach Nachtdienst kein Frühdienst für Mira" });
    expect(rName.status).toBe(200);
    expect(rName.json.status).toBe("abgelehnt");
    expect(rName.text).not.toMatch(/Mira|Testfall|Vorname|Nachname|Haus m-intel/);

    expect(JSON.stringify((await B.bestandLesen(laden(), "re-intel")).bestand)).toBe(vorher);
  });

  it("F17 delegiert deterministisch an vorgabenKonflikte ohne Bestandsänderung und ohne Personen-Leak", async () => {
    const vorher = JSON.stringify((await B.bestandLesen(laden(), "re-intel")).bestand);
    const mandant = (await B.bestandLesen(laden(), "re-intel")).bestand.mandanten[0];
    const erwartet = vorgabenKonflikte(mandant);

    const r1 = await f17(T.lt, "");
    const r2 = await f17(T.pl, {});
    expect(r1.status).toBe(200);
    expect(r1.text).toBe(r2.text);
    expect(r1.headers.get("cache-control")).toBe("no-store");
    expect(r1.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r1.json).toEqual({ ok: true, funktion: "F17", konflikte: erwartet });
    expect(r1.json.konflikte[0].ids).toEqual(["z-min-n", "z-max-n"]);
    expect(r1.text).not.toMatch(/Mira|Testfall|Vorname|Nachname|Haus m-intel/);

    const rLeer = await f17(T.leer, {});
    expect(rLeer.status).toBe(200);
    expect(rLeer.json).toEqual({ ok: true, funktion: "F17", konflikte: [] });

    expect(JSON.stringify((await B.bestandLesen(laden(), "re-intel")).bestand)).toBe(vorher);
  });

  it("gibt bei unerwartetem Fehler eine neutrale 500-Antwort ohne Exceptiontext oder PII zurück", async () => {
    for (const fn of [f16, f17]) {
      vi.spyOn(rechte, "eigenerMandant").mockImplementationOnce(() => { throw new Error("GEHEIM-INTERN-99 Mira Testfall"); });
      const r = await fn(T.lt);
      expect(r.status).toBe(500);
      expect(r.text).not.toMatch(/GEHEIM-INTERN-99|Mira|Testfall/);
    }
  });
});
