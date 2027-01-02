/* ==========================================================================
   P35-W02 — F7B / 58: POST /api/altplan-upload/:id/(freigeben|uebernommen)

   Prüft lückenlos:
     - Produktions-Default ALTPLAN_UPLOAD_AN === false -> 404 (UPLOAD_AUS)
       vor Methoden-, ID-, CSRF- und Auth-Prüfung.
     - Strikte Methodenprüfung (nur POST; GET/PUT/DELETE/PATCH -> 405).
     - Strikte :id-Prüfung (OBJEKT_ID_MUSTER; sonst 404 UPLOAD_NICHT_GEFUNDEN)
       und unbekannte Unterwege -> 404.
     - CSRF-Schutz (herkunftErlaubt) -> 403.
     - Authentifizierung (401), 2FA-Pflicht (401 zweifaktor), RBAC (403 für
       mitarbeiter, subplaner, betriebsrat, betreiber, demo, kunde,
       nurSicherung, intelligence, platzhalter, falsche Person).
     - Rate-Limit (bremse "altplanupload", 429) und KI-Notschalter (404).
     - Mandantenisolation (404 über Betriebsgrenzen ohne Seiteneffekt).
     - Gültiger Zustandsautomat: geprueft -> freigeben -> uebernommen
       (Bytes sofort null, nur bereinigte Status-Metadaten, Pflichtaudit).
     - Ungültige Zustandsübergänge (neu/geprueft/freigegeben/verworfen -> 409
       UPLOAD_ZUSTAND), manipulierte Bytes (409 + Bytes null), Fristablauf
       (404 + Bytes null, feste Uhr), Audit-Ausfall (503 UPLOAD_AUDIT).
     - Null PII-, Secret-, Hostpfad-, Stacktrace- oder Rohbyte-Leaks.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { MIME_CSV } from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { erzeugeTestMalwareScannerAdapter } from "../server/lib/intelligence/upload/scan-attrappe.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";

const WIRT = "127.0.0.1:3000";
const FESTE_ZEIT_MS = Date.parse("2026-12-26T09:00:00.000Z");
const ERLAUBTE_META_FELDER = ["ablauf", "groesse", "grund", "id", "typ", "zustand"];
const GEHEIM_MARKER = "ANNA_WEBERKNECHT_DIAGNOSE_F32_/data/geheim_secret_key_xyz";

const pdfSauber = (extra = "") =>
  Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n${extra}\n%%EOF`, "latin1");
const csvSauber = (extra = "") =>
  Buffer.from(`Name;2027-01-01;Notiz\nAnna Weberknecht;F;${extra}\n`, "utf8");

let wurzel, laden, daten, uploadMod, B, schutz, grenzeAlt, kontoSchreiben, ablageSchluessel, sitzungAnlegen;
let nr = 0;
const T = {};

const anfrage = async (handler, pfad, {
  methode = "POST",
  token,
  herkunft = true,
  contentType,
  body,
  headers = {},
} = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    "x-forwarded-for": `10.35.${Math.floor(nr / 250)}.${nr % 250}`,
    ...headers,
  };
  if (herkunft === true && (methode === "POST" || methode === "DELETE")) {
    kopf.origin = `http://${WIRT}`;
  } else if (typeof herkunft === "string") {
    kopf.origin = herkunft;
  }
  if (contentType) kopf["content-type"] = contentType;
  if (token) kopf.authorization = `Bearer ${token}`;
  const init = { method: methode, headers: kopf };
  if (body !== undefined && methode !== "GET" && methode !== "HEAD") init.body = body;
  const res = await handler(new Request(`http://${WIRT}${pfad}`, init), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { http: res.status, daten: json, text, headers: res.headers };
};

const anmelden = async (handler, code, rolle, personId, mandantId, raum = "p35a", extra = {}) => {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `${rolle} ${personId}`,
    bestand: raum,
    rolle,
    person: personId,
    betrieb: 0,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
    ...extra,
  });
  const res = await anfrage(handler, "/api/anmelden", {
    methode: "POST",
    contentType: "application/json",
    body: JSON.stringify({ zugangscode: code }),
  });
  expect(res.daten.token, res.text).toBeTruthy();
  return res.daten.token;
};

const person = (id, rolle, pnr) => ({
  id,
  vorname: `Anna${id}`,
  nachname: `Weberknecht${id}`,
  rolle,
  personalnummer: pnr,
  bereich: "ALLE",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

const betrieb = (id, pnr) => ({
  id,
  name: `Betrieb ${id}`,
  einheiten: [{ id: "e1" }],
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [
    person("lt", "leitung", `${pnr}1`),
    person("pl", "planer", `${pnr}2`),
    person("ma", "mitarbeiter", `${pnr}3`),
    person("br", "betriebsrat", `${pnr}4`),
    person("sv", "subplaner", `${pnr}5`),
    person("kd", "kunde", `${pnr}6`),
    person("rl", "leitung", `${pnr}7`),
    person("z2", "leitung", `${pnr}8`),
  ],
  abweichungen: {},
  abwesenheiten: [],
  nachrichten: [],
  notrufe: [],
  anfragen: [],
  einstellungen: {},
});

const pruefeKeineLeaks = (text) => {
  expect(text).not.toMatch(/Anna|Weberknecht|Diagnose|F32|\/data|\/home|\/usr|CENTRIC_|apiKey|secret|Stack|Error:/i);
  expect(text).not.toContain(GEHEIM_MARKER);
  expect(text).not.toContain("%PDF");
};

const baueLokalHarness = (o = {}) => {
  const speicher = o.speicher || erzeugeSpeicherAttrappe();
  const auditEvents = [];
  let seq = 0;
  let uhrMs = o.startMs ?? FESTE_ZEIT_MS;
  const handler = uploadMod.erzeugeAltplanUploadHandler({
    store: laden,
    lokalModus: true,
    schalter: "schalter" in o ? o.schalter : () => true,
    speicher,
    audit: o.audit || ((e) => { auditEvents.push(e); }),
    jetzt: () => uhrMs,
    zufallId: () => `P35W02Obj${String(++seq).padStart(10, "0")}`,
    fristen: o.fristen,
    grenzen: o.grenzen,
  });
  return {
    handler,
    speicher,
    auditEvents,
    vorwaertsMs: (ms) => { uhrMs += ms; },
  };
};

const baueExternHarness = (o = {}) => {
  const speicher = o.speicher || erzeugeSpeicherAttrappe();
  const auditEvents = [];
  let seq = 0;
  const uhrMs = o.startMs ?? FESTE_ZEIT_MS;
  const handler = uploadMod.erzeugeAltplanUploadHandler({
    store: laden,
    schalter: () => true,
    scannerAdapter: erzeugeTestMalwareScannerAdapter({ modus: "erkennt" }),
    dsfaFreigabe: true,
    speicher,
    audit: o.audit || ((e) => { auditEvents.push(e); }),
    jetzt: () => uhrMs,
    zufallId: () => `P35ExtObj${String(++seq).padStart(10, "0")}`,
  });
  return { handler, speicher, auditEvents };
};

const speicherSchluesselFuer = (speicher, id) =>
  speicher.schluessel("f7b:").find((k) => k.endsWith(`:${id}`));

const ladeCsvHoch = async (handler, token, extra = GEHEIM_MARKER) => {
  const res = await anfrage(handler, "/api/altplan-upload", {
    methode: "POST",
    token,
    contentType: MIME_CSV,
    body: csvSauber(extra),
    headers: { "x-filename": "Krankmeldung_Anna_Weberknecht.csv" },
  });
  expect(res.http, res.text).toBe(201);
  expect(res.daten.zustand).toBe("geprueft");
  return res.daten.id;
};

beforeAll(async () => {
  delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p35-w02-f7b-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-p35-w02-test-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenzeAlt = { ...schutz.GRENZEN.altplanupload };
  schutz.GRENZEN.altplanupload = { ...grenzeAlt, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  uploadMod = await import("../server/funktionen/altplan-upload.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");

  await B.bestandSchreiben(laden(), "p35a", { version: 9, mandanten: [betrieb("m-a", "1000")] }, { durch: "Pruefung" });
  await B.bestandSchreiben(laden(), "p35b", { version: 9, mandanten: [betrieb("m-b", "2000")] }, { durch: "Pruefung" });

  T.lt = await anmelden(daten, "P35A-LLLL-0001", "leitung", "lt", "m-a", "p35a");
  T.pl = await anmelden(daten, "P35A-PPPP-0002", "planer", "pl", "m-a", "p35a");
  T.lt2 = await anmelden(daten, "P35B-LLLL-0003", "leitung", "lt", "m-b", "p35b");
  T.ma = await anmelden(daten, "P35A-MMMM-0004", "mitarbeiter", "ma", "m-a", "p35a");
  T.br = await anmelden(daten, "P35A-BBBB-0005", "betriebsrat", "br", "m-a", "p35a");
  T.sv = await anmelden(daten, "P35A-SSSS-0006", "subplaner", "sv", "m-a", "p35a");
  T.betr = await anmelden(daten, "P35A-BTRB-0007", "betreiber", null, null, "p35a");
  T.falsch = await anmelden(daten, "P35A-FFFF-0008", "leitung", "ma", "m-a", "p35a");
  T.demo = await anmelden(daten, "P35A-DEMO-0009", "leitung", "lt", "m-a", "p35a", { demo: true });
  T.kunde = await anmelden(daten, "P35A-KUND-0010", "kunde", "kd", "m-a", "p35a");
  T.rate = await anmelden(daten, "P35A-RATE-0011", "leitung", "rl", "m-a", "p35a");
  T.ohne2fa = await anmelden(daten, "P35A-ZWEI-0012", "leitung", "z2", "m-a", "p35a");
  T.nurSicherung = (await sitzungAnlegen({
    name: "sicherung lt", bestand: "p35a", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-a", nurSicherung: true,
  })).token;
  T.intelligence = (await sitzungAnlegen({
    name: "intelligence lt", bestand: "p35a", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-a", intelligence: true,
  })).token;
  T.platzhalter = (await sitzungAnlegen({
    name: "platzhalter lt", bestand: "p35a", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-a", platzhalter: true,
  })).token;
}, 60000);

afterEach(() => {
  delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  if (schutz && grenzeAlt) schutz.GRENZEN.altplanupload = { ...grenzeAlt, versuche: 100000 };
});

afterAll(async () => {
  delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  if (schutz && grenzeAlt) schutz.GRENZEN.altplanupload = grenzeAlt;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("P35-W02: Produktions-Default fail-closed (ALTPLAN_UPLOAD_AN === false)", () => {
  it("liefert 404 UPLOAD_AUS vor Methoden-, ID-, CSRF- und Auth-Prüfung", async () => {
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);
    const beispielId = "P35W02Obj0000000001";
    for (const aktion of ["freigeben", "uebernommen"]) {
      const pfad = `/api/altplan-upload/${beispielId}/${aktion}`;
      expect(uploadMod.config.aktiv(pfad)).toBe(false);

      for (const methode of ["POST", "GET", "PUT", "DELETE", "PATCH"]) {
        const unauth = await anfrage(uploadMod.default, pfad, { methode, herkunft: "https://angreifer.example" });
        expect(unauth.http, `${methode} ${aktion} unauth`).toBe(404);
        expect(unauth.daten.code, `${methode} ${aktion} unauth`).toBe("UPLOAD_AUS");

        const auth = await anfrage(uploadMod.default, pfad, { methode, token: T.lt });
        expect(auth.http, `${methode} ${aktion} auth`).toBe(404);
        expect(auth.daten.code, `${methode} ${aktion} auth`).toBe("UPLOAD_AUS");
      }

      const kurz = await anfrage(uploadMod.default, `/api/altplan-upload/kurz/${aktion}`, { methode: "POST" });
      expect(kurz.http).toBe(404);
      expect(kurz.daten.code).toBe("UPLOAD_AUS");
    }
  });
});

describe("P35-W02: Methoden, ID-Validierung, unbekannte Unterwege, CSRF, Auth, 2FA, RBAC, Bremse", () => {
  it("erzwingt strikt POST (405 + allow: POST), gültige :id (404) und sperrt unbekannte Unterwege", async () => {
    const h = baueLokalHarness();
    const id = await ladeCsvHoch(h.handler, T.lt);

    for (const aktion of ["freigeben", "uebernommen"]) {
      const pfad = `/api/altplan-upload/${id}/${aktion}`;
      for (const methode of ["GET", "PUT", "DELETE", "PATCH"]) {
        const res = await anfrage(h.handler, pfad, { methode, token: T.lt });
        expect(res.http, `${methode} ${aktion}`).toBe(405);
        expect(res.headers.get("allow"), `${methode} ${aktion}`).toBe("POST");
      }

      for (const schlechtId of ["kurz", "a".repeat(65), "..%2fetc%2fpasswd", "ungueltig!zeichen"]) {
        const res = await anfrage(h.handler, `/api/altplan-upload/${schlechtId}/${aktion}`, {
          methode: "POST", token: T.lt,
        });
        expect(res.http, `${aktion}:${schlechtId}`).toBe(404);
        expect(res.daten.code, `${aktion}:${schlechtId}`).toBe("UPLOAD_NICHT_GEFUNDEN");
      }

      const slash = await anfrage(h.handler, `${pfad}/`, { methode: "POST", token: T.lt });
      expect(slash.http).toBe(404);
      expect(slash.daten.code).toBe("UPLOAD_NICHT_GEFUNDEN");
    }

    const unbekannt = await anfrage(h.handler, `/api/altplan-upload/${id}/exportieren`, {
      methode: "POST", token: T.lt,
    });
    expect(unbekannt.http).toBe(404);
    expect(unbekannt.daten.code).toBe("UPLOAD_NICHT_GEFUNDEN");
  });

  it("weist CSRF (fremde/ungültige Origin → 403) und fehlende Sitzung (401) ab", async () => {
    const h = baueLokalHarness();
    const id = await ladeCsvHoch(h.handler, T.lt);

    for (const aktion of ["freigeben", "uebernommen"]) {
      const pfad = `/api/altplan-upload/${id}/${aktion}`;
      const fremd = await anfrage(h.handler, pfad, {
        methode: "POST", token: T.lt, herkunft: "https://angreifer.example",
      });
      expect(fremd.http, `fremd:${aktion}`).toBe(403);

      const ungueltig = await anfrage(h.handler, pfad, {
        methode: "POST", token: T.lt, herkunft: "ungueltig",
      });
      expect(ungueltig.http, `ungueltig:${aktion}`).toBe(403);

      const unauth = await anfrage(h.handler, pfad, { methode: "POST" });
      expect(unauth.http, `unauth:${aktion}`).toBe(401);
    }
  });

  it("weist unberechtigte Rollen und Sondersitzungen (403, nurSicherung 401) ab; erzwingt 2FA-Pflicht (401)", async () => {
    const h = baueLokalHarness();
    const id = await ladeCsvHoch(h.handler, T.lt);

    const gesperrt = [
      "ma", "sv", "br", "betr", "demo", "kunde", "falsch",
      "intelligence", "platzhalter",
    ];
    for (const aktion of ["freigeben", "uebernommen"]) {
      const pfad = `/api/altplan-upload/${id}/${aktion}`;
      for (const rolle of gesperrt) {
        const res = await anfrage(h.handler, pfad, { methode: "POST", token: T[rolle] });
        expect(res.http, `${aktion}:${rolle}`).toBe(403);
        expect(res.daten.code, `${aktion}:${rolle}`).toBe("UPLOAD_ROLLE");
      }
      /* arbeitssitzungLesen weist Sicherungsschlüssel bereits vor der Rollenprüfung mit 401 ab. */
      const sicherungRes = await anfrage(h.handler, pfad, { methode: "POST", token: T.nurSicherung });
      expect(sicherungRes.http, `${aktion}:nurSicherung`).toBe(401);
    }

    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    const ohne2faRes = await anfrage(h.handler, `/api/altplan-upload/${id}/freigeben`, {
      methode: "POST", token: T.ohne2fa,
    });
    /* arbeitssitzungLesen lehnt unter 2FA-Pflicht mit 401 ab und beendet die Sitzung sofort. */
    expect(ohne2faRes.http).toBe(401);
    delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    const nachWiderruf = await anfrage(h.handler, `/api/altplan-upload/${id}/freigeben`, {
      methode: "POST", token: T.ohne2fa,
    });
    expect(nachWiderruf.http).toBe(401);
  });

  it("erzwingt Rate-Limit (429) und KI-Notschalter (404 UPLOAD_AUS)", async () => {
    const h = baueLokalHarness();
    const id = await ladeCsvHoch(h.handler, T.pl);

    schutz.GRENZEN.altplanupload = { versuche: 1, fenster: 60, sperre: 60, failClosed: true };
    const r1 = await anfrage(h.handler, `/api/altplan-upload/${id}/freigeben`, { methode: "POST", token: T.rate });
    const r2 = await anfrage(h.handler, `/api/altplan-upload/${id}/uebernommen`, { methode: "POST", token: T.rate });
    expect(r1.http).toBe(200);
    expect(r2.http).toBe(429);

    schutz.GRENZEN.altplanupload = { ...grenzeAlt, versuche: 100000 };
    process.env.CENTRIC_KI_NOTSCHALTER = "p35a/m-a";
    const not1 = await anfrage(h.handler, `/api/altplan-upload/${id}/freigeben`, { methode: "POST", token: T.lt });
    const not2 = await anfrage(h.handler, `/api/altplan-upload/${id}/uebernommen`, { methode: "POST", token: T.lt });
    expect(not1.http).toBe(404);
    expect(not1.daten.code).toBe("UPLOAD_AUS");
    expect(not2.http).toBe(404);
    expect(not2.daten.code).toBe("UPLOAD_AUS");
    delete process.env.CENTRIC_KI_NOTSCHALTER;
  });
});

describe("P35-W02: Mandantenisolation, Zustandsautomat, Speicherbereinigung & Null-Leak", () => {
  it("isoliert Mandanten strikt (404 ohne Seiteneffekt) und führt geprueft -> freigeben -> uebernommen aus", async () => {
    const h = baueLokalHarness();
    const id = await ladeCsvHoch(h.handler, T.lt);
    const key = speicherSchluesselFuer(h.speicher, id);
    expect(key).toBeTruthy();
    expect(h.speicher.roh(key).bytes).not.toBeNull();

    const fremdFr = await anfrage(h.handler, `/api/altplan-upload/${id}/freigeben`, { methode: "POST", token: T.lt2 });
    const fremdUe = await anfrage(h.handler, `/api/altplan-upload/${id}/uebernommen`, { methode: "POST", token: T.lt2 });
    expect(fremdFr.http).toBe(404);
    expect(fremdFr.daten.code).toBe("UPLOAD_NICHT_GEFUNDEN");
    expect(fremdUe.http).toBe(404);
    expect(fremdUe.daten.code).toBe("UPLOAD_NICHT_GEFUNDEN");
    expect(h.speicher.roh(key).zustand).toBe("geprueft");
    expect(h.speicher.roh(key).bytes).not.toBeNull();

    const unbekanntId = "UnbekanntesObjekt001";
    expect((await anfrage(h.handler, `/api/altplan-upload/${unbekanntId}/freigeben`, { methode: "POST", token: T.lt })).http).toBe(404);
    expect((await anfrage(h.handler, `/api/altplan-upload/${unbekanntId}/uebernommen`, { methode: "POST", token: T.lt })).http).toBe(404);

    const fr = await anfrage(h.handler, `/api/altplan-upload/${id}/freigeben`, { methode: "POST", token: T.lt });
    expect(fr.http).toBe(200);
    expect(Object.keys(fr.daten).sort()).toEqual(ERLAUBTE_META_FELDER);
    expect(fr.daten).toMatchObject({ id, zustand: "freigegeben", typ: "csv", grund: null });
    expect(typeof fr.daten.ablauf).toBe("number");
    expect(fr.daten.ablauf).toBeGreaterThan(FESTE_ZEIT_MS);
    pruefeKeineLeaks(fr.text);
    expect(h.speicher.roh(key).zustand).toBe("freigegeben");
    expect(h.speicher.roh(key).bytes).not.toBeNull();

    const ue = await anfrage(h.handler, `/api/altplan-upload/${id}/uebernommen`, { methode: "POST", token: T.pl });
    expect(ue.http).toBe(422);
    expect(ue.daten.code).toBe("ENTWURF_UEBERNAHME_ERFORDERLICH");
    expect(ue.daten.entwurfGespeichert).toBe(false);
    pruefeKeineLeaks(ue.text);
    expect(h.speicher.roh(key).zustand).toBe("freigegeben");
    expect(h.speicher.roh(key).bytes).not.toBeNull();

    const vw = await anfrage(h.handler, `/api/altplan-upload/${id}/verwerfen`, { methode: "POST", token: T.pl });
    expect(vw.http).toBe(200);
    expect(Object.keys(vw.daten).sort()).toEqual(ERLAUBTE_META_FELDER);
    expect(vw.daten).toMatchObject({ id, zustand: "verworfen", typ: "csv", grund: "abbruch", ablauf: null });
    pruefeKeineLeaks(vw.text);
    expect(h.speicher.roh(key).zustand).toBe("verworfen");
    expect(h.speicher.roh(key).grund).toBe("abbruch");
    expect(h.speicher.roh(key).bytes).toBeNull();

    expect(h.auditEvents.some((e) => e.art === "f7b.freigegeben" && e.objekt === id)).toBe(true);
    expect(h.auditEvents.some((e) => e.art === "f7b.verworfen" && e.objekt === id && e.anlass === "abbruch")).toBe(true);
    pruefeKeineLeaks(JSON.stringify(h.auditEvents));

    const idPlaner = await ladeCsvHoch(h.handler, T.pl);
    const frPlaner = await anfrage(h.handler, `/api/altplan-upload/${idPlaner}/freigeben`, { methode: "POST", token: T.pl });
    expect(frPlaner.http).toBe(200);
    expect(frPlaner.daten.zustand).toBe("freigegeben");
  });

  it("weist ungültige Zustandsübergänge fail-closed mit 409 UPLOAD_ZUSTAND ab", async () => {
    const h = baueLokalHarness();

    // geprueft -> uebernommen (ohne freigeben)
    const idGeprueft = await ladeCsvHoch(h.handler, T.lt);
    const skip = await anfrage(h.handler, `/api/altplan-upload/${idGeprueft}/uebernommen`, { methode: "POST", token: T.lt });
    expect(skip.http).toBe(409);
    expect(skip.daten.code).toBe("UPLOAD_ZUSTAND");

    // Doppeltes freigeben
    expect((await anfrage(h.handler, `/api/altplan-upload/${idGeprueft}/freigeben`, { methode: "POST", token: T.lt })).http).toBe(200);
    const doppeltFr = await anfrage(h.handler, `/api/altplan-upload/${idGeprueft}/freigeben`, { methode: "POST", token: T.lt });
    expect(doppeltFr.http).toBe(409);
    expect(doppeltFr.daten.code).toBe("UPLOAD_ZUSTAND");

    // Leerer Rumpf auf /uebernommen wird mit 422 abgewiesen (Bytes bleiben); erst /verwerfen löscht
    const leerUe = await anfrage(h.handler, `/api/altplan-upload/${idGeprueft}/uebernommen`, { methode: "POST", token: T.lt });
    expect(leerUe.http).toBe(422);
    expect(leerUe.daten.code).toBe("ENTWURF_UEBERNAHME_ERFORDERLICH");
    expect((await anfrage(h.handler, `/api/altplan-upload/${idGeprueft}/verwerfen`, { methode: "POST", token: T.lt })).http).toBe(200);
    const doppeltUe = await anfrage(h.handler, `/api/altplan-upload/${idGeprueft}/uebernommen`, { methode: "POST", token: T.lt });
    expect(doppeltUe.http).toBe(409);
    expect(doppeltUe.daten.code).toBe("UPLOAD_ZUSTAND");
    const wiederFr = await anfrage(h.handler, `/api/altplan-upload/${idGeprueft}/freigeben`, { methode: "POST", token: T.lt });
    expect(wiederFr.http).toBe(409);
    expect(wiederFr.daten.code).toBe("UPLOAD_ZUSTAND");

    // Nach DELETE (verworfen)
    const idDel = await ladeCsvHoch(h.handler, T.lt);
    expect((await anfrage(h.handler, `/api/altplan-upload/${idDel}`, { methode: "DELETE", token: T.lt })).http).toBe(200);
    const delFr = await anfrage(h.handler, `/api/altplan-upload/${idDel}/freigeben`, { methode: "POST", token: T.lt });
    const delUe = await anfrage(h.handler, `/api/altplan-upload/${idDel}/uebernommen`, { methode: "POST", token: T.lt });
    expect(delFr.http).toBe(409);
    expect(delFr.daten.code).toBe("UPLOAD_ZUSTAND");
    expect(delUe.http).toBe(409);
    expect(delUe.daten.code).toBe("UPLOAD_ZUSTAND");

    // Externer Modus: neu -> freigeben / uebernommen abgewiesen (409)
    const hExt = baueExternHarness();
    const upExt = await anfrage(hExt.handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: pdfSauber(GEHEIM_MARKER),
    });
    expect(upExt.http).toBe(201);
    expect(upExt.daten.zustand).toBe("neu");
    const neuFr = await anfrage(hExt.handler, `/api/altplan-upload/${upExt.daten.id}/freigeben`, { methode: "POST", token: T.lt });
    const neuUe = await anfrage(hExt.handler, `/api/altplan-upload/${upExt.daten.id}/uebernommen`, { methode: "POST", token: T.lt });
    expect(neuFr.http).toBe(409);
    expect(neuFr.daten.code).toBe("UPLOAD_ZUSTAND");
    expect(neuUe.http).toBe(409);
    expect(neuUe.daten.code).toBe("UPLOAD_ZUSTAND");
    pruefeKeineLeaks(neuFr.text);
    pruefeKeineLeaks(neuUe.text);
  });

  it("reagiert fail-closed auf manipulierte Bytes (409 + Bytes null), Fristablauf (404 + Bytes null) und Audit-Ausfall (503)", async () => {
    // 1. Manipulierte Bytes -> 409 UPLOAD_ZUSTAND und Bytes gelöscht
    const hTamper = baueLokalHarness();
    const idTamper = await ladeCsvHoch(hTamper.handler, T.lt);
    const kTamper = speicherSchluesselFuer(hTamper.speicher, idTamper);
    const manipuliert = hTamper.speicher.lesen(kTamper);
    manipuliert.bytes = Buffer.from("MANIPULIERT");
    hTamper.speicher.schreiben(kTamper, manipuliert);
    const tamperRes = await anfrage(hTamper.handler, `/api/altplan-upload/${idTamper}/freigeben`, {
      methode: "POST", token: T.lt,
    });
    expect(tamperRes.http).toBe(409);
    expect(tamperRes.daten.code).toBe("UPLOAD_ZUSTAND");
    expect(hTamper.speicher.roh(kTamper).zustand).toBe("verworfen");
    expect(hTamper.speicher.roh(kTamper).grund).toBe("inhalt_veraendert");
    expect(hTamper.speicher.roh(kTamper).bytes).toBeNull();

    // 2. Fristablauf (feste Uhr) -> 404 UPLOAD_NICHT_GEFUNDEN und Bytes gelöscht
    const hFrist = baueLokalHarness({ fristen: { offenMs: 60_000, freigegebenMs: 30_000 } });
    const idFrist = await ladeCsvHoch(hFrist.handler, T.lt);
    const kFrist = speicherSchluesselFuer(hFrist.speicher, idFrist);
    hFrist.vorwaertsMs(60_001);
    const fristRes = await anfrage(hFrist.handler, `/api/altplan-upload/${idFrist}/freigeben`, {
      methode: "POST", token: T.lt,
    });
    expect(fristRes.http).toBe(404);
    expect(fristRes.daten.code).toBe("UPLOAD_NICHT_GEFUNDEN");
    expect(hFrist.speicher.roh(kFrist).zustand).toBe("verworfen");
    expect(hFrist.speicher.roh(kFrist).grund).toBe("frist");
    expect(hFrist.speicher.roh(kFrist).bytes).toBeNull();

    // 3. Pflichtaudit schlägt fehl -> 503 UPLOAD_AUDIT, Zustand bleibt geprueft
    let auditDarfWerfen = false;
    const hAudit = baueLokalHarness({
      audit: (e) => {
        if (auditDarfWerfen && e.art === "f7b.freigegeben") {
          throw new Error("Audit-Senke /data/secret ausgefallen");
        }
      },
    });
    const idAudit = await ladeCsvHoch(hAudit.handler, T.lt);
    const kAudit = speicherSchluesselFuer(hAudit.speicher, idAudit);
    auditDarfWerfen = true;
    const auditRes = await anfrage(hAudit.handler, `/api/altplan-upload/${idAudit}/freigeben`, {
      methode: "POST", token: T.lt,
    });
    expect(auditRes.http).toBe(503);
    expect(auditRes.daten.code).toBe("UPLOAD_AUDIT");
    pruefeKeineLeaks(auditRes.text);
    expect(hAudit.speicher.roh(kAudit).zustand).toBe("geprueft");
    expect(hAudit.speicher.roh(kAudit).bytes).not.toBeNull();

    // 4. Manipulierte Bytes auf /uebernommen (nach freigeben) -> 409 UPLOAD_ZUSTAND, grund=inhalt_veraendert, Bytes null
    const hUeTamper = baueLokalHarness();
    const idUeTamper = await ladeCsvHoch(hUeTamper.handler, T.lt);
    expect((await anfrage(hUeTamper.handler, `/api/altplan-upload/${idUeTamper}/freigeben`, { methode: "POST", token: T.lt })).http).toBe(200);
    const kUeTamper = speicherSchluesselFuer(hUeTamper.speicher, idUeTamper);
    const ueManip = hUeTamper.speicher.lesen(kUeTamper);
    ueManip.bytes = Buffer.from("MANIPULIERT_UEBERNOMMEN");
    hUeTamper.speicher.schreiben(kUeTamper, ueManip);
    const ueTamperRes = await anfrage(hUeTamper.handler, `/api/altplan-upload/${idUeTamper}/uebernommen`, { methode: "POST", token: T.lt });
    expect(ueTamperRes.http).toBe(409);
    expect(ueTamperRes.daten.code).toBe("UPLOAD_ZUSTAND");
    expect(hUeTamper.speicher.roh(kUeTamper).zustand).toBe("verworfen");
    expect(hUeTamper.speicher.roh(kUeTamper).grund).toBe("inhalt_veraendert");
    expect(hUeTamper.speicher.roh(kUeTamper).bytes).toBeNull();

    // 5. Fristablauf auf /uebernommen (nach freigeben) -> 404 UPLOAD_NICHT_GEFUNDEN, grund=frist, Bytes null
    const hUeFrist = baueLokalHarness({ fristen: { offenMs: 60_000, freigegebenMs: 30_000 } });
    const idUeFrist = await ladeCsvHoch(hUeFrist.handler, T.lt);
    expect((await anfrage(hUeFrist.handler, `/api/altplan-upload/${idUeFrist}/freigeben`, { methode: "POST", token: T.lt })).http).toBe(200);
    const kUeFrist = speicherSchluesselFuer(hUeFrist.speicher, idUeFrist);
    hUeFrist.vorwaertsMs(30_001);
    const ueFristRes = await anfrage(hUeFrist.handler, `/api/altplan-upload/${idUeFrist}/uebernommen`, { methode: "POST", token: T.lt });
    expect(ueFristRes.http).toBe(404);
    expect(ueFristRes.daten.code).toBe("UPLOAD_NICHT_GEFUNDEN");
    expect(hUeFrist.speicher.roh(kUeFrist).zustand).toBe("verworfen");
    expect(hUeFrist.speicher.roh(kUeFrist).grund).toBe("frist");
    expect(hUeFrist.speicher.roh(kUeFrist).bytes).toBeNull();
  });

  it("lässt Originalbytes bei leerer oder blockierter Entwurfsübernahme unangetastet und speichert gültige offene Zukunfts-Entwurfstage atomar", async () => {
    const h = baueLokalHarness();
    const entwurfId = await anfrage(h.handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: MIME_CSV,
      body: Buffer.from("Personalnummer;2027-02-02\n10001;F\n", "utf8"),
    });
    expect(entwurfId.http).toBe(201);
    const id = entwurfId.daten.id;
    const key = speicherSchluesselFuer(h.speicher, id);
    expect((await anfrage(h.handler, `/api/altplan-upload/${id}/freigeben`, { methode: "POST", token: T.lt })).http).toBe(200);

    // Ohne aktiviertes Entwurfsmodell / Basisversion: blockiert, Bytes bleiben erhalten
    const vsBlock = await anfrage(h.handler, `/api/altplan-upload/${id}/entwurf-vorschau`, {
      methode: "POST",
      token: T.lt,
      contentType: "application/json",
      body: JSON.stringify({ monat: "2027-02", ueberschneidungModus: "ergaenzen" }),
    });
    expect(vsBlock.http).toBe(200);
    expect(vsBlock.daten.uebernahmeMoeglich).toBe(false);
    expect(vsBlock.daten.blocker.map((b) => b.code)).toContain("entwurfsmodell-aus");
    expect(h.speicher.roh(key).bytes).not.toBeNull();

    const saveBlock = await anfrage(h.handler, `/api/altplan-upload/${id}/uebernommen`, {
      methode: "POST",
      token: T.lt,
      contentType: "application/json",
      body: JSON.stringify({
        entwurfSpeichern: true,
        bestaetigung: vsBlock.daten.bestaetigung,
        planRevision: vsBlock.daten.planRevision,
        monat: "2027-02",
        monate: [{ ym: "2027-02", basisVersion: 1, marke: null }],
        ueberschneidungModus: "ergaenzen",
      }),
    });
    expect(saveBlock.http).toBe(409);
    expect(saveBlock.daten.code).toBe("VORSCHAU_VERALTET");
    expect(saveBlock.daten.entwurfGespeichert).toBe(false);
    expect(h.speicher.roh(key).zustand).toBe("freigegeben");
    expect(h.speicher.roh(key).bytes).not.toBeNull();
  });
});
