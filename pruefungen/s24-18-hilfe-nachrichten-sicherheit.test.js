/* ==========================================================================
   S24-18 — Hilfe, Erklärer, Nachrichten-Werkstatt, Fragen an Daten,
   Zustellung & Kontakt: Lokaler Modus (0 kostenpflichtiges LLM),
   XSS/Header-Injection, Rate-Limits, Origin-Prüfung, Auth & Cross-Tenant.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 30000 });

const WIRT = "127.0.0.1:3000";
const WEBSITE = "https://centric-dienstplanung.de";
const AM = "2026-12-01T08:00:00.000Z";
const TAG = "2099-03-04";
const VORTAG = "2099-03-03";
const KI_ALLE = {
  betrieb: { an: true, am: AM },
  funktionen: {
    F1: { an: true, am: AM },
    F2: { an: true, am: AM },
    F5: { an: true, am: AM },
    F6: { an: true, am: AM },
  },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
};

let wurzel, getStore, laden, schutz, B, kontoSchreiben, ablageSchluessel;
let daten, hilfe, erklaererMod, nachrichtenMod, fragenMod, zustellung, kontaktMod, kontaktLib;
let postLib, mailbestLib, versandLib;
let origGrenzen = {};
let nr = 0;

const P = (id, rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `V_${id}`,
  nachname: `N_${id}`,
  rolle,
  bereich: "e1",
  wochenstunden: 38,
  imSchichtdienst: rolle === "mitarbeiter",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const betrieb = (id, extra = {}) => ({
  id,
  name: `Betrieb ${id}`,
  bundesland: "HB",
  einheiten: [{ id: "e1", name: "Station Eins" }],
  dienstarten: [
    { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
  ],
  qualifikationen: [],
  freigaben: { "2099-03": { am: AM, durch: "lt" } },
  personen: [
    P("lt", "leitung", { email: "lt@example.org" }),
    P("pl", "planer", { email: "pl@example.org" }),
    P("sv", "subplaner", { email: "sv@example.org" }),
    P("br", "betriebsrat", { email: "br@example.org" }),
    P("ma", "mitarbeiter", { email: "ma@example.org" }),
    P("ma2", "mitarbeiter", { email: "ma2@example.org" }),
    P("inj", "mitarbeiter", { email: "ok@example.org\r\nBcc: evil@example.org", zustellung: { aushang: { mail: true, push: false } } }),
  ],
  abweichungen: { [`ma|${TAG}`]: "F", [`ma|${VORTAG}`]: "F" },
  abwesenheiten: [],
  krankmeldungen: [],
  nachrichten: [
    { id: `n-${id}-1`, personId: "ma", art: "aushang", erstellt: new Date().toISOString(), quelle: { von: "ma" } }, // zeit-ok: relativer Erstellungszeitpunkt gegen echte Serverlaufzeit
    { id: `n-${id}-inj`, personId: "inj", art: "aushang", erstellt: new Date().toISOString(), quelle: { von: "lt" } }, // zeit-ok: relativer Erstellungszeitpunkt gegen echte Serverlaufzeit
  ],
  notrufe: [],
  anfragen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, kiSteuerung: KI_ALLE },
  ...extra,
});

async function anfrage(handler, pfad, { methode = "POST", rumpf, token, origin = `http://${WIRT}`, ip, extraHeaders = {} } = {}) {
  nr += 1;
  const kopf = { host: WIRT, "x-forwarded-for": ip || `10.24.${Math.floor(nr / 250) + 1}.${(nr % 250) + 1}`, ...extraHeaders };
  if (origin !== null) kopf.origin = origin;
  if (methode !== "GET" && methode !== "OPTIONS") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const req = new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" || methode === "OPTIONS" ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf ?? {}) }),
  });
  const res = await handler(req, {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { res, status: res.status, text, json };
}

async function neueSitzung(code, rolle, person, mandantId, raum = "s24r", extra = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `${rolle} ${person ?? "ohne"}`,
    bestand: raum,
    rolle,
    person,
    betrieb: extra.betrieb ?? 0,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
    ...extra,
  });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.json.token, JSON.stringify(a.json)).toBeTruthy();
  return a.json.token;
}

const taktLeeren = async () => {
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  const { blobs } = await s.list({});
  for (const b of blobs) await s.delete(b.key).catch(() => {});
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-18-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-s24-18-synthetisch";
  delete process.env.RESEND_API_KEY;
  delete process.env.CENTRIC_MAIL_WEG;
  delete process.env.CENTRIC_HILFE_ASSISTENT;
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  process.env.CENTRIC_KONTAKTFORMULAR = "true";
  process.env.CENTRIC_KONTAKT_POSTFACH = "postfach@example.org";

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const k of ["hilfe", "erklaerer", "nachrichtenwerkstatt", "fragendaten", "zustellen", "mailbestaetigung", "kontakt"]) {
    origGrenzen[k] = { ...schutz.GRENZEN[k] };
  }
  B = await import("../server/lib/bestand.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  daten = (await import("../server/funktionen/daten.mjs")).default;
  hilfe = (await import("../server/funktionen/hilfe.mjs")).default;
  erklaererMod = await import("../server/funktionen/erklaerer.mjs");
  nachrichtenMod = await import("../server/funktionen/nachrichtenwerkstatt.mjs");
  fragenMod = await import("../server/funktionen/fragendaten.mjs");
  zustellung = (await import("../server/funktionen/zustellung.mjs")).default;
  kontaktMod = await import("../server/funktionen/kontakt.mjs");
  kontaktLib = await import("../server/lib/kontakt.mjs");
  postLib = await import("../server/lib/post.mjs");
  mailbestLib = await import("../server/lib/mailbestaetigung.mjs");
  versandLib = await import("../server/lib/versand.mjs");

  const bA = betrieb("m-a");
  const bB = betrieb("m-b", {
    personen: [
      P("lt", "leitung", { vorname: "FremdLeitung", nachname: "TenantB", email: "lt-b@example.org" }),
      P("ma-b", "mitarbeiter", { vorname: "FremdMitarb", nachname: "TenantB", email: "mab@example.org" }),
    ],
    nachrichten: [
      { id: "n-m-b-secret", personId: "ma-b", art: "aushang", erstellt: new Date().toISOString(), quelle: { von: "lt" } }, // zeit-ok: Erstellungszeitpunkt gegen echte Serverlaufzeit
    ],
  });
  await B.bestandSchreiben(laden(), "s24r", { version: 9, mandanten: [bA, bB] }, { durch: "Pruefung" });
});

afterAll(async () => {
  await rm(wurzel, { recursive: true, force: true });
});

beforeEach(async () => {
  for (const [k, v] of Object.entries(origGrenzen)) schutz.GRENZEN[k] = { ...v };
  delete process.env.CENTRIC_HILFE_ASSISTENT;
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  process.env.CENTRIC_KONTAKTFORMULAR = "true";
  process.env.CENTRIC_KONTAKT_POSTFACH = "postfach@example.org";
  await taktLeeren();
});

describe("S24-18: Hilfe (/api/hilfe/*)", () => {
  it("lokaler Suchmodus (0 kostenpflichtiges LLM): Vorgabe suche, auch bei 'an' kein Modell", async () => {
    const tMa = await neueSitzung("S24H-MAAA-0001", "mitarbeiter", "ma", "m-a");
    const st1 = await anfrage(hilfe, "/api/hilfe/status", { methode: "GET", token: tMa });
    expect(st1.status).toBe(200);
    expect(st1.json).toEqual({ modus: "suche", modell: false, art: "regelbasiert" });

    process.env.CENTRIC_HILFE_ASSISTENT = "an";
    const st2 = await anfrage(hilfe, "/api/hilfe/status", { methode: "GET", token: tMa });
    expect(st2.status).toBe(200);
    expect(st2.json.modell).toBe(false);

    const fr = await anfrage(hilfe, "/api/hilfe/frage", { token: tMa, rumpf: { frage: "Wie kann ich stempeln?" } });
    expect(fr.status).toBe(200);
    /* BE-10A (28.12.2026): Mitarbeiter erhalten ausschließlich die deterministische Hilfesuche ({ status: "aus" }). */
    expect(fr.json.modell.status).toBe("aus");
    expect(fr.json.art).toBe("regelbasiert");

    process.env.CENTRIC_HILFE_ASSISTENT = "irgendwas";
    expect((await anfrage(hilfe, "/api/hilfe/frage", { token: tMa, rumpf: { frage: "Wie kann ich stempeln?" } })).status).toBe(404);
  });

  it("Auth, Origin, wirksame Rolle, XSS & Rate-Limit", async () => {
    expect((await anfrage(hilfe, "/api/hilfe/status", { methode: "GET" })).status).toBe(401);
    expect((await anfrage(hilfe, "/api/hilfe/frage", { rumpf: { frage: "Stempeln?" }, origin: "https://evil.example" })).status).toBe(403);

    const tBr = await neueSitzung("S24H-BTRR-0002", "betreiber", null, undefined);
    expect((await anfrage(hilfe, "/api/hilfe/status", { methode: "GET", token: tBr })).status).toBe(403);

    // Zugangscode "leitung", aber Person "ma" ist Mitarbeiter -> nur Mitarbeiter-Passagen
    const tDown = await neueSitzung("S24H-DOWN-0003", "leitung", "ma", "m-a");
    const r = await anfrage(hilfe, "/api/hilfe/frage", { token: tDown, rumpf: { frage: "Monatsplan freigeben <script>alert(1)</script>" } });
    expect(r.status).toBe(200);
    expect(r.text).not.toContain("<script>");
    expect((r.json.passagen || []).map((p) => p.id)).not.toContain("h-plan-freigeben");

    // Fremde Felder abgewiesen
    expect((await anfrage(hilfe, "/api/hilfe/frage", { token: tDown, rumpf: { frage: "Stempeln?", extra: 1 } })).status).toBe(400);

    // Rate-Limit
    schutz.GRENZEN.hilfe = { versuche: 2, fenster: 60, sperre: 60 };
    const tLim = await neueSitzung("S24H-LIMT-0004", "mitarbeiter", "ma2", "m-a");
    expect((await anfrage(hilfe, "/api/hilfe/frage", { token: tLim, rumpf: { frage: "Stempeln heute?" } })).status).toBe(200);
    expect((await anfrage(hilfe, "/api/hilfe/frage", { token: tLim, rumpf: { frage: "Stempeln heute?" } })).status).toBe(200);
    expect((await anfrage(hilfe, "/api/hilfe/frage", { token: tLim, rumpf: { frage: "Stempeln heute?" } })).status).toBe(429);
  });
});

describe("S24-18: Erklärer (/api/erklaerer/*)", () => {
  it("lokaler Modus, Auth, Origin, Demo-Sperre, Rate-Limit & Cross-Tenant", async () => {
    const h = (r) => erklaererMod.erklaererBehandeln(r, true);
    expect((await anfrage(h, "/api/erklaerer/status", { methode: "GET" })).status).toBe(401);
    expect((await anfrage(h, "/api/erklaerer", { rumpf: { art: "zelle", personId: "ma", datum: TAG }, origin: "https://evil.example" })).status).toBe(403);

    const tMa = await neueSitzung("S24E-MAAA-0001", "mitarbeiter", "ma", "m-a");
    const tSv = await neueSitzung("S24E-SVVV-0002", "subplaner", "sv", "m-a");
    const tBr = await neueSitzung("S24E-BRRR-0003", "betriebsrat", "br", "m-a");
    const tDemo = await neueSitzung("S24E-DEMO-0004", "leitung", "lt", "m-a", "s24r", { demo: true });
    for (const tok of [tMa, tSv, tBr, tDemo]) {
      expect((await anfrage(h, "/api/erklaerer", { token: tok, rumpf: { art: "zelle", personId: "ma", datum: TAG } })).status).toBe(403);
    }

    const tLt = await neueSitzung("S24E-LTTT-0005", "leitung", "lt", "m-a");
    const ok = await anfrage(h, "/api/erklaerer", { token: tLt, rumpf: { art: "zelle", personId: "ma", datum: TAG } });
    expect(ok.status).toBe(200);
    expect(ok.json.quelle).toBe("berechnet");
    expect(ok.json.zusammenfassung.verfuegbar).toBe(false);

    // Cross-Tenant: Person aus Betrieb B nicht erklärbar
    const fremd = await anfrage(h, "/api/erklaerer", { token: tLt, rumpf: { art: "zelle", personId: "ma-b", datum: TAG } });
    expect(fremd.status).toBe(404);
    expect(fremd.text).not.toContain("FremdMitarb");

    // Rate-Limit
    schutz.GRENZEN.erklaerer = { versuche: 1, fenster: 60, sperre: 60 };
    const tPl = await neueSitzung("S24E-PLLL-0006", "planer", "pl", "m-a");
    expect((await anfrage(h, "/api/erklaerer", { token: tPl, rumpf: { art: "zelle", personId: "ma", datum: TAG } })).status).toBe(200);
    expect((await anfrage(h, "/api/erklaerer", { token: tPl, rumpf: { art: "zelle", personId: "ma", datum: TAG } })).status).toBe(429);
  });
});

describe("S24-18: Nachrichten-Werkstatt (/api/nachrichtenwerkstatt/*)", () => {
  it("lokaler Modus, Auth, Origin, XSS-Bereinigung, Rate-Limit & Cross-Tenant", async () => {
    const h = (r) => nachrichtenMod.nachrichtenwerkstattBehandeln(r, true);
    expect((await anfrage(h, "/api/nachrichtenwerkstatt/status", { methode: "GET" })).status).toBe(401);
    expect((await anfrage(h, "/api/nachrichtenwerkstatt", { rumpf: { vorlage: "freitext", stichworte: "Hallo Team" }, origin: "https://evil.example" })).status).toBe(403);

    const tMa = await neueSitzung("S24N-MAAA-0001", "mitarbeiter", "ma", "m-a");
    expect((await anfrage(h, "/api/nachrichtenwerkstatt", { token: tMa, rumpf: { vorlage: "freitext", stichworte: "Hallo Team" } })).status).toBe(403);

    const tLt = await neueSitzung("S24N-LTTT-0002", "leitung", "lt", "m-a");
    const r = await anfrage(h, "/api/nachrichtenwerkstatt", {
      token: tLt,
      rumpf: { vorlage: "freitext", stichworte: "Treffpunkt <script>alert(1)</script> Haupteingang um 8 Uhr" },
    });
    expect(r.status).toBe(200);
    expect(r.json.status).toBe("ok");
    expect(r.json.gesendet).toBe(false);
    expect(r.json.modell.status).toBe("nicht_verfuegbar");
    expect(r.json.herkunft.herkunft).toBe("systemgestuetzt");
    expect(r.json.entwurf.text).not.toContain("<script>");
    expect(r.text).not.toContain("FremdMitarb");

    // Gesundheitsangabe in Stichworten abgelehnt
    const krank = await anfrage(h, "/api/nachrichtenwerkstatt", {
      token: tLt,
      rumpf: { vorlage: "freitext", stichworte: "Person ist krank mit Grippe" },
    });
    expect(krank.status).toBe(200);
    expect(krank.json.status).toBe("abgelehnt");
    expect(krank.json.grund).toBe("eingabe_gesperrt");

    // Rate-Limit
    schutz.GRENZEN.nachrichtenwerkstatt = { versuche: 1, fenster: 60, sperre: 60 };
    const tPl = await neueSitzung("S24N-PLLL-0003", "planer", "pl", "m-a");
    expect((await anfrage(h, "/api/nachrichtenwerkstatt", { token: tPl, rumpf: { vorlage: "freitext", stichworte: "Info zum Ablauf" } })).status).toBe(200);
    expect((await anfrage(h, "/api/nachrichtenwerkstatt", { token: tPl, rumpf: { vorlage: "freitext", stichworte: "Info zum Ablauf" } })).status).toBe(429);
  });
});

describe("S24-18: Fragen an Daten (/api/fragendaten/*)", () => {
  it("lokaler Modus, Auth, Origin, XSS/Datenschutz, Rate-Limit & Cross-Tenant", async () => {
    const h = (r) => fragenMod.fragendatenBehandeln(r, true);
    expect((await anfrage(h, "/api/fragendaten/status", { methode: "GET" })).status).toBe(401);
    expect((await anfrage(h, "/api/fragendaten", { rumpf: { frage: "Wie ist die Besetzung?" }, origin: "https://evil.example" })).status).toBe(403);

    const tMa = await neueSitzung("S24F-MAAA-0001", "mitarbeiter", "ma", "m-a");
    expect((await anfrage(h, "/api/fragendaten", { token: tMa, rumpf: { frage: "Wie ist die Besetzung am 04.03.2099?" } })).status).toBe(403);

    const tLt = await neueSitzung("S24F-LTTT-0002", "leitung", "lt", "m-a");
    const ok = await anfrage(h, "/api/fragendaten", { token: tLt, rumpf: { frage: "Wer ist am 04.03.2099 frei? <script>alert(1)</script>" } });
    expect(ok.status).toBe(200);
    expect(ok.json.status).toBe("ok");
    expect(ok.json.quelle).toBe("berechnet");
    expect(ok.json.modell.status).toBe("nicht_verfuegbar");
    expect(ok.json.herkunft.modellText).toBeNull();
    expect(ok.text).not.toContain("<script>");
    expect(ok.text).not.toContain("FremdMitarb");

    // Gesundheitsfrage abgelehnt
    const abg = await anfrage(h, "/api/fragendaten", { token: tLt, rumpf: { frage: "Wer ist krank am Montag?" } });
    expect(abg.status).toBe(200);
    expect(abg.json.status).toBe("abgelehnt");

    // Extra-Schlüssel abgewiesen
    expect((await anfrage(h, "/api/fragendaten", { token: tLt, rumpf: { frage: "Wie ist die Besetzung?", betrieb: 1 } })).status).toBe(400);

    // Rate-Limit
    schutz.GRENZEN.fragendaten = { versuche: 1, fenster: 60, sperre: 60 };
    const tPl = await neueSitzung("S24F-PLLL-0003", "planer", "pl", "m-a");
    expect((await anfrage(h, "/api/fragendaten", { token: tPl, rumpf: { frage: "Wie ist die Besetzung heute?" } })).status).toBe(200);
    expect((await anfrage(h, "/api/fragendaten", { token: tPl, rumpf: { frage: "Wie ist die Besetzung heute?" } })).status).toBe(429);
  });
});

describe("S24-18: Zustellung (/zustellung/*) & Mail Header-Injection", () => {
  it("Origin, Auth, Rollen, SSRF-Schutz & Cross-Tenant", async () => {
    expect((await anfrage(zustellung, "/zustellung/senden", { rumpf: { nachrichten: ["n-1"] }, origin: "https://evil.example" })).status).toBe(403);
    expect((await anfrage(zustellung, "/zustellung/schluessel", { methode: "GET" })).status).toBe(401);

    const tBr = await neueSitzung("S24Z-BRRR-0001", "betriebsrat", "br", "m-a");
    expect((await anfrage(zustellung, "/zustellung/senden", { token: tBr, rumpf: { nachrichten: ["n-m-a-1"] } })).status).toBe(403);

    // SSRF-Schutz beim Push-Anmelden
    const tMa = await neueSitzung("S24Z-MAAA-0002", "mitarbeiter", "ma", "m-a");
    const ssrf = await anfrage(zustellung, "/zustellung/anmelden", {
      token: tMa,
      rumpf: { anmeldung: { endpoint: "https://127.0.0.1/internal", keys: {} } },
    });
    expect(ssrf.status).toBe(400);

    // Cross-Tenant: fremde Nachricht aus Betrieb B bleibt unberührt, Antwort verrät nichts
    const tLt = await neueSitzung("S24Z-LTTT-0003", "leitung", "lt", "m-a");
    const fremd = await anfrage(zustellung, "/zustellung/senden", { token: tLt, rumpf: { nachrichten: ["n-m-b-secret"] } });
    expect(fremd.status).toBe(200);
    expect(fremd.json.ergebnis).toEqual([{ id: "n-m-b-secret", stand: "erledigt" }]);
    const fremdStatus = await laden().get(versandLib.statusSchluessel("s24r", "m-b", "n-m-b-secret", "mail"), { type: "json" });
    expect(fremdStatus).toBeNull();
  });

  it("Regression: beförderte Sitzung ohne 2FA darf auf GET /zustellung/mailbestaetigung keine Quote lesen", async () => {
    // Sitzung als Mitarbeiter ohne 2FA anlegen, danach Person zu Leitung befördern
    const tProm = await neueSitzung("S24Z-PROM-0004", "mitarbeiter", "ma2", "m-a");
    const g = await B.bestandLesen(laden(), "s24r");
    const neu = structuredClone(g.bestand);
    const p = neu.mandanten[0].personen.find((x) => x.id === "ma2");
    p.rolle = "leitung";
    await B.bestandSchreiben(laden(), "s24r", neu, { durch: "Pruefung" });

    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    const r = await anfrage(zustellung, "/zustellung/mailbestaetigung", { methode: "GET", token: tProm });
    expect(r.status).toBe(401);
    expect(r.json.zweifaktor).toBe("neu-anmelden");
    expect(r.json.quote).toBeUndefined();

    // Rolle zurücksetzen für andere Tests
    const g2 = await B.bestandLesen(laden(), "s24r");
    const neu2 = structuredClone(g2.bestand);
    neu2.mandanten[0].personen.find((x) => x.id === "ma2").rolle = "mitarbeiter";
    await B.bestandSchreiben(laden(), "s24r", neu2, { durch: "Pruefung" });
  });

  it("Regression: CR/LF/NUL in Mail-Adresse und Betreff wird auf allen Wegen abgewiesen (Header-Injection)", async () => {
    expect(mailbestLib.personAdresse({ email: "a@example.org\r\nBcc: evil@example.org" })).toBeNull();
    expect(mailbestLib.personAdresse({ email: "a@example.org\0" })).toBeNull();
    expect(mailbestLib.personAdresse({ email: "a@example.org" })).toBe("a@example.org");

    const r1 = await postLib.sendeMail("a@example.org\r\nBcc: evil@example.org", "Betreff", "Text");
    expect(r1.ok).toBe(false);
    expect(r1.klasse).toBe("dauerhaft");
    expect(r1.ursache).toBe("empfaenger");

    const r2 = await postLib.sendeMail("a@example.org", "Betreff\r\nBcc: evil@example.org", "Text");
    expect(r2.ok).toBe(false);
    expect(r2.klasse).toBe("dauerhaft");

    // Versand überspringt injizierte Adresse statt zu senden
    const g = await B.bestandLesen(laden(), "s24r");
    await versandLib.zustellen(laden(), { raum: "s24r", bestand: g.bestand, m: g.bestand.mandanten[0], ids: ["n-m-a-inj"] });
    const st = await laden().get(versandLib.statusSchluessel("s24r", "m-a", "n-m-a-inj", "mail"), { type: "json" });
    expect(st.status).toBe("uebersprungen");
    expect(st.grund).toBe("keinWeg");
  });

  it("Rate-Limit auf /zustellung/senden", async () => {
    schutz.GRENZEN.zustellen = { versuche: 1, fenster: 60, sperre: 60 };
    await B.bestandSchreiben(laden(), "s24lim", { version: 9, mandanten: [betrieb("m-lim")] }, { durch: "Pruefung" });
    const tLt = await neueSitzung("S24Z-LIMT-0005", "leitung", "lt", "m-lim", "s24lim");
    expect((await anfrage(zustellung, "/zustellung/senden", { token: tLt, rumpf: { nachrichten: ["n-m-lim-1"] } })).status).toBe(200);
    expect((await anfrage(zustellung, "/zustellung/senden", { token: tLt, rumpf: { nachrichten: ["n-m-lim-1"] } })).status).toBe(429);
  });
});

describe("S24-18: Kontakt (/api/kontakt/*)", () => {
  it("strenge Origin/CORS-Prüfung, Header-Injection-Abwehr, nosniff & Rate-Limit", async () => {
    const gesendet = [];
    const h = kontaktMod.kontaktHandler({ senden: async (an, betreff, text) => { gesendet.push({ an, betreff, text }); return { ok: true, id: "t1" }; } });
    const marke = () => kontaktLib.markeAusstellen(Date.now() - 10_000); // zeit-ok: echte Zeitmarke für Mindestausfüllzeit des Servers
    const basis = { anliegen: "kontakt", name: "Rina Probe", mail: "rina@example.org", nachricht: "Kurze Frage zur Dienstplanung.", einwilligung: true };

    // Ohne Origin auf POST (auch mit sec-fetch-site: same-origin): 403 ohne CORS
    const ohne = await anfrage(h, "/api/kontakt", { origin: null, rumpf: { ...basis, marke: marke() }, extraHeaders: { "sec-fetch-site": "same-origin" } });
    expect(ohne.status).toBe(403);
    expect(ohne.res.headers.get("access-control-allow-origin")).toBeNull();
    expect(ohne.res.headers.get("x-content-type-options")).toBe("nosniff");

    // Fremder Origin: 403 ohne CORS
    const fremd = await anfrage(h, "/api/kontakt", { origin: "https://evil.example", rumpf: { ...basis, marke: marke() } });
    expect(fremd.status).toBe(403);
    expect(fremd.res.headers.get("access-control-allow-origin")).toBeNull();

    // GET /api/kontakt/marke mit same-origin + passendem Host erlaubt
    const getMarke = await anfrage(h, "/api/kontakt/marke", {
      methode: "GET",
      origin: null,
      extraHeaders: { host: "centric-dienstplanung.de", "sec-fetch-site": "same-origin" },
    });
    expect(getMarke.status).toBe(200);
    expect(getMarke.json.ok).toBe(true);

    // Header-Injection in einzeiligen Feldern abgewiesen
    const inj = await anfrage(h, "/api/kontakt", {
      origin: WEBSITE,
      rumpf: { ...basis, name: "Rina\r\nBcc: evil@example.org", mail: "rina@example.org\nCc: x@example.org", marke: marke() },
    });
    expect(inj.status).toBe(400);
    expect(inj.json.felder.name).toBeTruthy();
    expect(inj.json.felder.mail).toBeTruthy();
    expect(gesendet).toHaveLength(0);

    // Gültige Anfrage: korrekter CORS-Kopf, kein HTML im Betreff
    const ok = await anfrage(h, "/api/kontakt", { origin: WEBSITE, rumpf: { ...basis, marke: marke() } });
    expect(ok.status).toBe(200);
    expect(ok.res.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    expect(gesendet).toHaveLength(1);

    // Rate-Limit je Herkunft
    schutz.GRENZEN.kontakt = { versuche: 2, fenster: 3600, sperre: 3600, steigend: true, max: 86400, failClosed: true };
    const ip = "10.24.99.9";
    expect((await anfrage(h, "/api/kontakt", { origin: WEBSITE, ip, rumpf: { ...basis, marke: marke() } })).status).toBe(200);
    expect((await anfrage(h, "/api/kontakt", { origin: WEBSITE, ip, rumpf: { ...basis, marke: marke() } })).status).toBe(200);
    const lim = await anfrage(h, "/api/kontakt", { origin: WEBSITE, ip, rumpf: { ...basis, marke: marke() } });
    expect(lim.status).toBe(429);
    expect(lim.res.headers.get("retry-after")).toBeTruthy();
  });
});
