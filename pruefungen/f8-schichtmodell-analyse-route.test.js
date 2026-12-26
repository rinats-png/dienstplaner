/* ==========================================================================
   54-F8 — HTTP-Route POST /api/schichtmodell-analyse (deterministisch)

   Prüft Methoden-Guard, Authentifizierung, CSRF/Origin, sitzungsRaumTor,
   Rollenprüfung (strikt F8_ROLLEN), Betriebssteuerung (F8, Pause, Notschalter),
   Tarifprüfung (inkl. Downgrade-/Stichtag-Umgehungsschutz), Rumpfvalidierung
   (JSON, Größe, Tiefe, Schlüssel, Stichtag), Rate-Limit, Determinismus,
   Freiheit von PII und Schreibvorgängen sowie sichere Fehlerantworten.
   ========================================================================== */
// zeit-ok: Session-Ablauf und aktuelle Betriebstag-Pruefung der HTTP-Route gegen echte Server-Zeit
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { F8_ROLLEN, F8_TARIF, HINWEIS_SCHICHTMODELL } from "../server/lib/schichtmodell-analyse.mjs";
import { TARIF_FEHLERCODES } from "../server/lib/tarifzugriff.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";

const WIRT = "127.0.0.1:3000";
const PFAD = "/api/schichtmodell-analyse";
const AM = "2026-12-01T08:00:00.000Z";
const STICHTAG = "2026-11-16";
const KI_F8_AN = {
  betrieb: { an: true, am: AM },
  funktionen: { F8: { an: true, am: AM } },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
};

let wurzel, laden, daten, modul, kontoSchreiben, ablageSchluessel, B, schutz, loeschbuch, sitzungen, rechte, kiSteuerung, grenze;
let nr = 0;
/** @type {Record<string, string>} */
const T = {};

const da = (id, start, ende, n) => ({
  id, kurz: id, name: `Dienst${id}`, start, ende, pause: 30,
  mindest: { mo_do: n, fr: n, sa: n, so: n },
});

function betrieb(id, { je = 6, folge = ["F", "F", "S", "S", "-", "-", "-"], mindest = 2, tarif = "enterprise", kiSteuerung = KI_F8_AN, extra = {} } = {}) {
  const einheiten = ["e1", "e2", "e3"].map((eid, i) => ({ id: eid, name: `Gruppe ${eid}`, versatzTage: i * 2 }));
  const personen = [
    { id: "lt", vorname: "LeitVorname", nachname: "LeitNachname", rolle: "leitung", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ltlim", vorname: "LimitVorname", nachname: "LimitNachname", rolle: "leitung", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "pl", vorname: "PlanVorname", nachname: "PlanNachname", rolle: "planer", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "sv", vorname: "SubVorname", nachname: "SubNachname", rolle: "subplaner", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "br", vorname: "BratVorname", nachname: "BratNachname", rolle: "betriebsrat", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ku", vorname: "KundeVorname", nachname: "KundeNachname", rolle: "kunde", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ma", vorname: "MitarbVorname", nachname: "MitarbNachname", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ...einheiten.flatMap((e) => Array.from({ length: je }, (_, i) => ({
      id: `${e.id}p${i}`, vorname: `Vorname${id}${i}`, nachname: `Nachname${id}${i}`,
      wochenstunden: 38, rolle: "mitarbeiter", qualifikationen: [],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e.id }], bereich: e.id,
    }))),
  ];
  const einstellungen = { ruhezeit: 11, maxFolge: 6, ...(kiSteuerung ? { kiSteuerung: structuredClone(kiSteuerung) } : {}) };
  return {
    id, name: `Haus ${id}`, bundesland: "HB", ...(tarif !== null ? { tarif } : {}), anker: "2026-01-05", zyklus: { tage: folge },
    einheiten, personen, qualifikationen: [],
    dienstarten: [da("F", "06:00", "14:00", mindest), da("S", "14:00", "22:00", mindest), da("N", "22:00", "06:00", 0)],
    abweichungen: {}, abwesenheiten: [], einstellungen, ...extra,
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
  const kopf = { host: WIRT, "x-forwarded-for": `10.12.${Math.floor(nr / 250)}.${nr % 250}`, ...extraKopf };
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

const aufruf = (token, rumpf = { stichtag: STICHTAG }, extra = {}) =>
  anfrage(modul.default, PFAD, { token, rumpf, ...extra });

async function sitzung(code, rolle, person, mandantId, raum = "f8-ent", extra = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `${rolle} ${person}`, bestand: raum, rolle, person, betrieb: 0, mandantId,
    angelegt: "2026-01-01T00:00:00.000Z", ...extra,
  });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.json.token, a.text).toBeTruthy();
  return a.json.token;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-f8-route-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_LOESCHBUCH;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenze = { ...schutz.GRENZEN.gutachten };
  schutz.GRENZEN.gutachten = { ...grenze, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  modul = await import("../server/funktionen/schichtmodell-analyse.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  loeschbuch = await import("../server/lib/loeschbuch.mjs");
  sitzungen = await import("../server/lib/sitzungen.mjs");
  rechte = await import("../server/lib/rechte.mjs");
  kiSteuerung = await import("../server/lib/ki-steuerung.mjs");

  await schreiben("f8-ent", betrieb("m-ent", { tarif: "enterprise" }));
  await schreiben("f8-geloescht", betrieb("m-del", { tarif: "enterprise" }));
  await schreiben("f8-corp", betrieb("m-corp", { tarif: "corporate" }));
  await schreiben("f8-ind", betrieb("m-ind", { tarif: "individual" }));
  await schreiben("f8-pro", betrieb("m-pro", { tarif: "pro" }));
  await schreiben("f8-basis", betrieb("m-basis", { tarif: "basis" }));
  await schreiben("f8-starter", betrieb("m-starter", { tarif: "starter" }));
  await schreiben("f8-notarif", betrieb("m-notarif", { tarif: null }));
  await schreiben("f8-aus", betrieb("m-aus", { tarif: "enterprise", kiSteuerung: null }));
  await schreiben("f8-leer", betrieb("m-leer", { tarif: "enterprise", folge: ["-", "-"] }));

  T.lt = await sitzung("F801-LLLL-0001", "leitung", "lt", "m-ent", "f8-ent");
  T.pl = await sitzung("F802-PPPP-0002", "planer", "pl", "m-ent", "f8-ent");
  T.sv = await sitzung("F803-SSSS-0003", "subplaner", "sv", "m-ent", "f8-ent");
  T.br = await sitzung("F804-BBBB-0004", "betriebsrat", "br", "m-ent", "f8-ent");
  T.ma = await sitzung("F805-MMMM-0005", "mitarbeiter", "ma", "m-ent", "f8-ent");
  T.ku = await sitzung("F806-KKKK-0006", "kunde", "ku", "m-ent", "f8-ent");
  T.betr = await sitzung("F807-BTRB-0007", "betreiber", null, null, "f8-ent");
  T.herab = await sitzung("F808-HRAB-0008", "leitung", "ma", "m-ent", "f8-ent");
  T.demo = await sitzung("F809-DEMO-0009", "leitung", "lt", "m-ent", "f8-ent", { demo: true });
  T.sich = "f8-sicherungsschluessel-test-token";
  await sitzungen.sitzungsSpeicher().setJSON(
    `sk:${createHash("sha256").update(T.sich).digest("hex")}`,
    { bestand: "f8-ent", rolle: "leitung", person: "lt", mandantId: "m-ent", betrieb: 0, bis: Date.now() + 600_000 },
  );
  T.ohnePerson = await sitzung("F811-OHNP-0011", "leitung", null, "m-ent", "f8-ent");
  T.corp = await sitzung("F812-CORP-0012", "leitung", "lt", "m-corp", "f8-corp");
  T.ind = await sitzung("F813-INDI-0013", "leitung", "lt", "m-ind", "f8-ind");
  T.pro = await sitzung("F814-PROP-0014", "leitung", "lt", "m-pro", "f8-pro");
  T.basis = await sitzung("F815-BASI-0015", "leitung", "lt", "m-basis", "f8-basis");
  T.starter = await sitzung("F816-STRT-0016", "leitung", "lt", "m-starter", "f8-starter");
  T.notarif = await sitzung("F817-NOTR-0017", "leitung", "lt", "m-notarif", "f8-notarif");
  T.aus = await sitzung("F818-KAUS-0018", "leitung", "lt", "m-aus", "f8-aus");
  T.leer = await sitzung("F819-LEER-0019", "leitung", "lt", "m-leer", "f8-leer");
  T.del = await sitzung("F821-LOES-0021", "leitung", "lt", "m-del", "f8-geloescht");
}, 180000);

afterAll(async () => {
  schutz.GRENZEN.gutachten = grenze;
  await rm(wurzel, { recursive: true, force: true });
});

afterEach(() => {
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_LOESCHBUCH;
  loeschbuch.loeschbuchVergessen();
  schutz.GRENZEN.gutachten = { ...grenze, versuche: 100000 };
  vi.restoreAllMocks();
});

describe("54-F8 Route-Metadaten, Methoden-Guard, CSRF und Authentifizierung", () => {
  it("exportiert den exakten Pfad, Größenlimit und Lesegrenze", () => {
    expect(modul.config).toEqual({ path: PFAD, rumpfMax: 1024, lesegrenze: true, kiDispatcher: true });
    expect(F8_TARIF).toBe("enterprise");
    expect(F8_ROLLEN).toEqual(["leitung"]);
  });

  it("weist andere Methoden als POST mit 405 und Allow: POST ab", async () => {
    for (const methode of ["GET", "PUT", "DELETE", "PATCH"]) {
      const r = await aufruf(T.lt, undefined, { methode });
      expect(r.status, methode).toBe(405);
      expect(r.headers.get("allow")).toBe("POST");
    }
  });

  it("weist unbekannten Pfad mit 404 ab", async () => {
    const r = await anfrage(modul.schichtmodellAnalyseBehandeln, "/api/schichtmodell-analyse/extra", { token: T.lt, rumpf: {} });
    expect(r.status).toBe(404);
  });

  it("weist Anfragen ohne gültige Sitzung fail-closed mit 401 ab", async () => {
    expect((await aufruf(undefined)).status).toBe(401);
    expect((await aufruf("ungueltig-token")).status).toBe(401);
  });

  it("weist fremde oder ungültige Origin-Header (CSRF) mit 403 ab", async () => {
    expect((await aufruf(T.lt, { stichtag: STICHTAG }, { herkunft: "https://boese.example" })).status).toBe(403);
    expect((await aufruf(T.lt, { stichtag: STICHTAG }, { herkunft: "kein-url" })).status).toBe(403);
  });

  it("sperrt bei aktivem sitzungsRaumTor vor der Betriebssteuerung und F8-Auswertung (503)", async () => {
    expect((await loeschbuch.loeschungenVermerken(laden(), [{ art: "raum", raum: "f8-geloescht" }])).geschrieben).toBe(true);
    process.env.CENTRIC_LOESCHBUCH = "true";
    loeschbuch.loeschbuchVergessen();
    const torSpy = vi.spyOn(loeschbuch, "sitzungsRaumTor");
    const steuerSpy = vi.spyOn(kiSteuerung, "kiBetriebsEntscheidung");
    const r = await aufruf(T.del);
    expect(r.status).toBe(503);
    expect(torSpy).toHaveBeenCalledTimes(1);
    expect(steuerSpy).not.toHaveBeenCalled();
  });
});

describe("54-F8 Rollenprüfung (strikt F8_ROLLEN)", () => {
  it("erlaubt ausschließlich wirksame Rolle leitung; weist alle anderen Rollen und Sondertypen mit 403 ab und Sicherungsschlüssel fail-closed mit 401", async () => {
    expect((await aufruf(T.lt)).status).toBe(200);
    for (const k of ["ma", "pl", "sv", "br", "betr", "ku", "herab", "demo", "ohnePerson"]) {
      const r = await aufruf(T[k]);
      expect([k, r.status, r.json.ebenen]).toEqual([k, 403, undefined]);
    }
    const rSich = await aufruf(T.sich);
    expect([rSich.status, rSich.json.ebenen]).toEqual([401, undefined]);
  });
});

describe("54-F8 Tarifprüfung (Enterprise+ und kein Stichtag-Bypass)", () => {
  it("weist Starter, Basis, Pro und fehlenden Tarif mit 403 ab", async () => {
    for (const k of ["starter", "basis", "pro", "notarif"]) {
      const r = await aufruf(T[k]);
      expect([k, r.status, r.json.code]).toEqual([k, 403, TARIF_FEHLERCODES.NICHT_ENTHALTEN]);
    }
  });

  it("erlaubt Enterprise, Corporate und Individual mit 200", async () => {
    for (const k of ["lt", "corp", "ind"]) {
      const r = await aufruf(T[k]);
      expect([k, r.status, r.json.ok]).toEqual([k, 200, true]);
    }
  });

  it("verhindert Tarif-Umgehung über einen historischen Stichtag nach Downgrade", async () => {
    const heuteMonat = betriebstag(new Date()).slice(0, 7);
    await aendern("f8-pro", "m-pro", (b) => {
      b.tarif = "pro";
      b.tarifVerlauf = [
        { ab: "2026-01", von_tarif: "pro", zu_tarif: "enterprise", datum: "2026-01-01", von: "lt", zustimmung: "bestaetigt" },
        { ab: heuteMonat, von_tarif: "enterprise", zu_tarif: "pro", datum: "2026-12-01", von: "lt", zustimmung: "bestaetigt" },
      ];
    });
    try {
      const r = await aufruf(T.pro, { stichtag: "2026-06-15" });
      expect(r.status).toBe(403);
      expect(r.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    } finally {
      await aendern("f8-pro", "m-pro", (b) => { b.tarif = "pro"; delete b.tarifVerlauf; });
    }
  });

  it("weist auch bei aktuellem Enterprise einen Stichtag in einem früheren Pro-Monat ab", async () => {
    await aendern("f8-ent", "m-ent", (b) => {
      b.tarifVerlauf = [{ ab: "2026-02", von_tarif: "pro", zu_tarif: "enterprise", datum: "2026-01-15", von: "lt", zustimmung: "bestaetigt" }];
    });
    try {
      const r = await aufruf(T.lt, { stichtag: "2026-01-15" });
      expect(r.status).toBe(403);
      expect(r.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    } finally {
      await aendern("f8-ent", "m-ent", (b) => { delete b.tarifVerlauf; });
    }
  });
});

describe("54-F8 Betriebssteuerung (kiBetriebsEntscheidung F8, Pause, Notschalter)", () => {
  it("antwortet 404 bei fehlender Steuerung, F8 aus, Hauptschalter aus oder unbeantworteter Frage", async () => {
    expect((await aufruf(T.aus)).status).toBe(404);
    for (const kiSteuerung of [
      { ...KI_F8_AN, betrieb: { an: false, am: AM } },
      { ...KI_F8_AN, funktionen: { F8: { an: false, am: AM } } },
      { betrieb: { an: true, am: AM }, funktionen: { F8: { an: true, am: AM } } },
    ]) {
      await aendern("f8-ent", "m-ent", (b) => { b.einstellungen.kiSteuerung = structuredClone(kiSteuerung); });
      const r = await aufruf(T.lt);
      expect(r.status).toBe(404);
    }
    await aendern("f8-ent", "m-ent", (b) => { b.einstellungen.kiSteuerung = structuredClone(KI_F8_AN); });
  });

  it("antwortet 404 bei aktiver Betriebsrat-Pause, Leitung-Pause oder Systemsperre", async () => {
    for (const sperre of [
      { pause: { aktiv: true, nr: 1, am: AM, vonRolle: "betriebsrat" } },
      { leitungPause: { aktiv: true, nr: 1, am: AM, vonRolle: "leitung" } },
      { systemSperre: { aktiv: true, nr: 1, am: AM, vonRolle: "system" } },
    ]) {
      await aendern("f8-ent", "m-ent", (b) => { b.einstellungen.kiSteuerung = { ...structuredClone(KI_F8_AN), ...sperre }; });
      expect((await aufruf(T.lt)).status).toBe(404);
    }
    await aendern("f8-ent", "m-ent", (b) => { b.einstellungen.kiSteuerung = structuredClone(KI_F8_AN); });
    expect((await aufruf(T.lt)).status).toBe(200);
  });

  it("antwortet 404 bei globalem und betriebsbezogenem Notschalter", async () => {
    process.env.CENTRIC_KI_NOTSCHALTER = "true";
    expect((await aufruf(T.lt)).status).toBe(404);
    process.env.CENTRIC_KI_NOTSCHALTER = "f8-ent/m-ent";
    expect((await aufruf(T.lt)).status).toBe(404);
    process.env.CENTRIC_KI_NOTSCHALTER = "anderer-raum/anderer-betrieb";
    expect((await aufruf(T.lt)).status).toBe(200);
  });
});

describe("54-F8 Rumpfvalidierung und Rate-Limit", () => {
  it("weist ungültiges JSON, Nicht-Objekte, unbekannte/verbotene Schlüssel und zu tiefe Rümpfe mit 400 ab", async () => {
    for (const body of ["{kaputt", "[]", "null", "\"text\"", "42", "{\"extra\":1}", "{\"__proto__\":{}}", "[".repeat(70) + "]".repeat(70)]) {
      const r = await aufruf(T.lt, body);
      expect(r.status, body).toBe(400);
    }
  });

  it("weist zu große Rümpfe (Bytes und Content-Length) mit 413 ab", async () => {
    const gross = JSON.stringify({ stichtag: "a".repeat(1100) });
    expect((await aufruf(T.lt, gross)).status).toBe(413);
    const mehrbyte = JSON.stringify({ stichtag: "ä".repeat(520) });
    expect(Buffer.byteLength(mehrbyte, "utf8")).toBeGreaterThan(1024);
    expect((await aufruf(T.lt, mehrbyte)).status).toBe(413);
    expect((await aufruf(T.lt, "{}", { extraKopf: { "content-length": "2048" } })).status).toBe(413);
  });

  it("weist ungültige stichtag-Werte mit 400 ab", async () => {
    for (const stichtag of ["2026-02-30", "2026-13-01", "kaputt", "2026-11-16T10:00:00Z", "0001-01-01", "9999-12-31", 123, null]) {
      const r = await aufruf(T.lt, { stichtag });
      expect(r.status, JSON.stringify(stichtag)).toBe(400);
    }
  });

  it("akzeptiert leeren Rumpf und {} mit dem heutigen Betriebstag", async () => {
    const heute = betriebstag(new Date());
    const r1 = await aufruf(T.lt, "");
    const r2 = await aufruf(T.lt, {});
    expect([r1.status, r1.json.stichtag]).toEqual([200, heute]);
    expect([r2.status, r2.json.stichtag]).toEqual([200, heute]);
  });

  it("begrenzt überzählige Anfragen mit 429", async () => {
    schutz.GRENZEN.gutachten = { versuche: 2, fenster: 60, sperre: 60 };
    const e = await sitzung("F820-LIMT-0020", "leitung", "ltlim", "m-ent", "f8-ent");
    expect((await aufruf(e)).status).toBe(200);
    expect((await aufruf(e)).status).toBe(200);
    expect((await aufruf(e)).status).toBe(429);
  });
});

describe("54-F8 Deterministisches Ergebnis, Datenschutz und Fehlerhärtung", () => {
  it("liefert reproduzierbare Summenebenen ohne PII und ohne Bestandsänderung", async () => {
    const vorher = JSON.stringify((await B.bestandLesen(laden(), "f8-ent")).bestand);
    const r1 = await aufruf(T.lt, { stichtag: STICHTAG });
    const r2 = await aufruf(T.lt, { stichtag: STICHTAG });
    expect(r1.status, r1.text).toBe(200);
    expect(r1.text).toBe(r2.text);
    expect(r1.headers.get("cache-control")).toBe("no-store");
    expect(r1.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r1.json).toMatchObject({
      ok: true,
      stichtag: STICHTAG,
      zyklusTage: 7,
      betrachteteTage: 7,
      hinweis: HINWEIS_SCHICHTMODELL,
    });
    expect(r1.json.zustaende).toContain("regelkonform");
    expect(Object.keys(r1.json.ebenen).sort()).toEqual(["branchenmodule", "legalitaet", "machbarkeit", "robustheit", "wechselbelastung"]);
    expect(r1.json.ebenen.legalitaet.ruhezeitVerletzungen).toBe(0);
    expect(r1.json.ebenen.machbarkeit.deckungsgrad).toBeGreaterThan(0);
    expect(Array.isArray(r1.json.bewertung)).toBe(true);
    expect(r1.text).not.toMatch(/Vorname|Nachname|e1p0|Gruppe e|Haus m-ent|m-corp|m-pro/);
    expect(JSON.stringify((await B.bestandLesen(laden(), "f8-ent")).bestand)).toBe(vorher);
  });

  it("liefert 422 KEIN_ZYKLUS bei fehlender Schichtfolge", async () => {
    const r = await aufruf(T.leer);
    expect(r.status).toBe(422);
    expect(r.json.code).toBe("KEIN_ZYKLUS");
  });

  it("gibt bei unerwartetem Fehler keine Ausnahme- oder Geheimnisdetails zurück (500)", async () => {
    vi.spyOn(rechte, "eigenerMandant").mockImplementationOnce(() => { throw new Error("GEHEIM-INTERN-42 VornameGeheim"); });
    const r = await aufruf(T.lt);
    expect(r.status).toBe(500);
    expect(r.text).not.toMatch(/GEHEIM-INTERN-42|VornameGeheim/);
  });
});
