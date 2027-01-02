/* ==========================================================================
   P27-W13 — Geschlossene Tore (ID 02.03..05.02 / 64-V4-A / 66 / 67, FEHL-05)
   End-to-End-Bereitschaftspruefung ohne Aenderung produktiver Vorgaben.

   1. Jeder produktive Standardwert bleibt strikt geschlossen (false / null,
      fail-closed).
   2. Jeder Opt-In-Pfad (ausschliesslich ueber Funktionsparameter, Test-Hooks
      oder injizierte Attrappen — niemals durch Aendern von Quelltexten) laeuft
      ende-zu-ende sauber (Hash-Bindung, Ablehnung veralteter/manipulierter
      Hashes, PSP-Attrappe, Einwilligungs-/Vertragskette, Loesch-Ankerfehler
      -> 503, Selbstbuchungs-Pruefung, Dokument-Upload-Tor, KI-Steuerung &
      Positivliste).
   3. Rein synthetische Daten, keine Netzaufrufe, keine Produktionspfade.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date) und feste Stichtage.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-20T09:00:00Z";
const HEUTE = "2026-12-20";
const AB_REGEL = "2027-01-25";
const PFEFFER = "pfeffer-p27-w13-nur-synthetisch-0123456789";
const HASH_AGB = "1".repeat(64);
const HASH_AVV = "2".repeat(64);
const TEST_IBAN = "DE89370400440532013000"; // Oeffentliche ISO-13616-Pruef-IBAN
const BEGRUENDUNG = "Datenschutzpruefung abgeschlossen, Regelstand bestaetigt.";
const RECHTSGRUNDLAGE = {
  quelle: "Interne Datenschutzpruefung",
  fundstelle: "Pruefvermerk 2026-12 Nr. 13",
  fassung: "1",
  geprueftAm: "2026-12-19",
};

const pdfSauber = () => Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF", "latin1");
const pdfAktiv = () => Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/OpenAction<</S/JavaScript/JS(app.alert(1))>>>>endobj\n%%EOF", "latin1");
const pngSynthetisch = () => Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("synthetisch-png"),
]);

let wurzel, zustand, laden, daten, regHandler, uploadMod;
let B, K, ZF, BZ, sitzungAnlegen, schutz, grenzenAlt, A;
let EW, REG_SCHALTER, VA_M, VAA, SB, RR, RRA, VS, VSA, L, ZA, PL, KS, SCHEMAS;
let UPLOAD_ADAPTER, UPLOAD_DIENST, UPLOAD_SCAN_TEST, QUAR_SPEICHER, LOKAL_PIPE;
let nr = 0;

const anfrage = async (handler, pfad, { methode = "POST", rumpf, body, token, contentType, headers = {} } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.27.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...headers,
  };
  if (token) kopf.authorization = `Bearer ${token}`;
  const init = { method: methode, headers: kopf };
  if (methode !== "GET" && methode !== "HEAD") {
    if (body !== undefined) {
      if (contentType) kopf["content-type"] = contentType;
      init.body = body;
    } else {
      kopf["content-type"] = contentType || "application/json";
      init.body = JSON.stringify(rumpf ?? {});
    }
  }
  const res = await handler(new Request(`http://${WIRT}${pfad}`, init), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, text, json, headers: res.headers };
};

const betreiberMitFaktor = async (raum, { faktor = true } = {}) => {
  nr += 1;
  const schluessel = `pruef-w13-betr-${raum}-${nr}`;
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
    ms += 30_000;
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
    zweifaktor: faktor,
  }, 24 * 3600 * 1000)).token;
  return { token, code };
};

const sitzungFuer = async (raum, rolle = "leitung", { person = "l1", zweifaktor = true, mandantId = "m1" } = {}) => {
  nr += 1;
  return (await sitzungAnlegen({
    bestand: raum,
    name: `Rolle ${rolle}`,
    rolle,
    person,
    betrieb: 0,
    mandantId,
    einheit: null,
    konto: `pruef-w13-${rolle}-${nr}`,
    zweifaktor,
  }, 3600_000)).token;
};

const betriebAnlegen = async (raum, { aendern = {}, mitVertrag = true } = {}) => {
  const m = A.leererMandant("Beispielbetrieb W13", "pflege");
  Object.assign(m, {
    id: "m1",
    status: "aktiv",
    tarif: "basis",
    preisversion: AKTUELLE_PREISVERSION,
    preisversionZustimmungen: [],
    pakete: [],
    einheiten: [{ id: "e1", name: "Bereich Nord" }],
    dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00" }],
    personen: [
      { id: "l1", name: "Lena Beispiel", vorname: "Lena", nachname: "Beispiel", rolle: "leitung", personalnummer: "1001", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "p1", name: "Pat Beispiel", vorname: "Pat", nachname: "Beispiel", rolle: "planer", personalnummer: "1002", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "b1", name: "Bo Beispiel", vorname: "Bo", nachname: "Beispiel", rolle: "betriebsrat", personalnummer: "1003", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "a1", name: "Alex Beispiel", vorname: "Alex", nachname: "Beispiel", rolle: "mitarbeiter", personalnummer: "1004", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ],
    uebergaben: [{ id: "u1", datum: "2020-03-01", text: "synthetisch" }],
    ...aendern,
  });
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
  if (mitVertrag) {
    let v = VS.vertragAnlegen({ raum, mandantId: "m1", heute: "2026-11-01", durch: "betreiber-w13" }).vertrag;
    v = VS.statusWechseln(v, {
      nach: "aktiv",
      am: "2026-11-01",
      heute: "2026-11-01",
      durch: "betreiber-w13",
      vertragsbeginn: "2026-11-01",
    }).vertrag;
    await VSA.vertragSchreiben(laden(), v, { mitAnker: true });
    return v;
  }
  return null;
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p27-w13-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-p27-w13-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenzenAlt = {};
  for (const art of Object.keys(schutz.GRENZEN)) {
    grenzenAlt[art] = { ...schutz.GRENZEN[art] };
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));

  daten = (await import("../server/funktionen/daten.mjs")).default;
  regHandler = (await import("../server/funktionen/registrierung.mjs")).default;
  uploadMod = await import("../server/funktionen/altplan-upload.mjs");
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  A = await import("../src/App.jsx");

  EW = await import("../server/lib/einwilligung.mjs");
  REG_SCHALTER = await import("../server/lib/registrierung-schalter.mjs");
  VA_M = await import("../server/lib/vertragsannahme.mjs");
  VAA = await import("../server/lib/vertragsannahme-anker.mjs");
  SB = await import("../server/lib/selbstbuchung.mjs");
  RR = await import("../server/lib/regelregister.mjs");
  RRA = await import("../server/lib/regelregister-ablage.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  VSA = await import("../server/lib/vertragsstatus-ablage.mjs");
  L = await import("../server/lib/loeschregeln.mjs");
  ZA = await import("../server/lib/zahlungsadapter.mjs");
  PL = await import("../server/lib/intelligence/positivliste.mjs");
  KS = await import("../server/lib/ki-steuerung.mjs");
  SCHEMAS = await import("../server/lib/intelligence/schemas.mjs");
  UPLOAD_ADAPTER = await import("../server/lib/intelligence/upload/adapter.mjs");
  UPLOAD_DIENST = await import("../server/lib/intelligence/upload/dienst.mjs");
  UPLOAD_SCAN_TEST = await import("../server/lib/intelligence/upload/scan-attrappe.mjs");
  QUAR_SPEICHER = await import("../server/lib/intelligence/quarantaene/speicher.mjs");
  LOKAL_PIPE = await import("../server/lib/intelligence/lokal-dokument/pipeline.mjs");
  // vite.config.js setupFiles setzt unter Vitest vorab "R3-test"; auf den realen Produktivwert (null) zuruecksetzen.
  EW.standFuerPruefungen(EW.FREIGEGEBENER_STAND);
}, 120000);

afterAll(async () => {
  vi.useRealTimers();
  if (schutz && grenzenAlt) {
    for (const [art, wert] of Object.entries(grenzenAlt)) schutz.GRENZEN[art] = wert;
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

afterEach(async () => {
  delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
  delete process.env.CENTRIC_PUBLIC_REGISTRATION;
  delete process.env.CENTRIC_VERTRAGSDATEN;
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  delete process.env.CENTRIC_REGELREGISTER_SCHREIBEN;
  EW.standFuerPruefungen(null);
  VA_M.unterlagenFuerPruefungen(null);
  SB.selbstbuchungFuerPruefungen(false);
  vi.setSystemTime(new Date(JETZT));
  for (const praefix of ["vertrag", "vertragsannahme:", "selbstbuchung:", "regelregister:"]) {
    for (const b of (await laden().list({ prefix: praefix })).blobs) {
      await laden().delete(b.key);
    }
  }
  await rm(path.join(zustand, RR.REGISTER_ANKER_DATEI), { force: true });
  await rm(path.join(zustand, VSA.VERTRAG_ANKER_DATEI), { force: true });
  await rm(path.join(zustand, VAA.ANNAHME_ANKER_DATEI), { force: true });
});

describe("P27-W13 Teil 1: Produktions-Defaults strikt geschlossen (fail-closed)", () => {
  it("alle 8 Tore halten ihre Produktions-Defaults strikt auf false/null", async () => {
    // 1. Einwilligung
    expect(EW.FREIGEGEBENER_STAND).toBeNull();
    expect(EW.freigegebenerStand()).toBeNull();
    expect(EW.rechtstextStand()).toBeNull();
    expect(EW.demoRegistrierungAn()).toBe(false);
    expect(EW.einwilligungPruefen({ stand: "R1", texte: [...EW.RECHTSTEXTE_PFLICHT] })).toEqual({ ok: false, grund: "geschlossen" });
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    expect(REG_SCHALTER.oeffentlicheRegistrierungOffen()).toBe(false);
    expect((await anfrage(regHandler, "/api/registrierung/angebot", { methode: "GET" })).status).toBe(404);

    // 2. Vertragsannahme
    expect(VA_M.FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(VA_M.freigegebeneUnterlagen()).toBeNull();
    expect(VA_M.annehmen([], {
      person: "l1",
      am: JETZT,
      fassung: "V1",
      dokumente: [{ id: "agb", sha256: HASH_AGB }, { id: "avv", sha256: HASH_AVV }],
      vertretungsberechtigt: true,
    })).toMatchObject({ ok: false, code: "NICHT_FREIGEGEBEN", status: 409 });

    // 3. Selbstbuchung
    expect(SB.SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SB.selbstbuchungFreigegeben()).toBe(false);

    // 4. Regelregister
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(RR.wirksameRegeln(L.LOESCHREGELN, RR.registerLeer(), HEUTE)).toBe(L.LOESCHREGELN);

    // 5. Altplan-Upload
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload")).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload/status")).toBe(true);
    const stdScan = UPLOAD_ADAPTER.erzeugeStandardMalwareScannerAdapter();
    expect(UPLOAD_ADAPTER.istMalwareScannerBereit(stdScan)).toBe(false);
    expect(UPLOAD_ADAPTER.erzeugeOcrPipelineAdapter().bereit).toBe(false);
    expect(LOKAL_PIPE.erzeugeLokalenVerarbeitungsAdapter().bereit).toBe(false);

    // 6. Zahlungsadapter
    expect(ZA.LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(ZA.BUCHUNG_AKTIV).toBe(false);
    expect(ZA.liveZahlungFreigegeben()).toBe(false);
    expect(ZA.produktiverZahlungsadapterHolen()).toMatchObject({
      ok: false,
      aktiv: false,
      liveZahlungFreigegeben: false,
      buchungAktiv: false,
      adapter: null,
      code: ZA.ADAPTER_FEHLERCODES.LIVE_GESPERRT,
    });
    const liveProbe = {
      anbieterId: "live-probe",
      istMock: false,
      unterstuetzteVerfahren: ["sepa_lastschrift"],
      ...Object.fromEntries(ZA.ADAPTER_PFLICHTMETHODEN.map((m) => [m, async () => ({ ok: true })])),
    };
    expect(ZA.zahlungsadapterVertragPruefen(liveProbe)).toMatchObject({
      ok: false,
      code: ZA.ADAPTER_FEHLERCODES.LIVE_GESPERRT,
    });

    // 7. Positivliste & 8. KI-Steuerung
    expect(PL.NIE_AUSLOESEN).toEqual(["betriebsrat", "betreiber"]);
    expect(PL.ROLLEN_ERLAUBT).toEqual(["leitung", "planer", "mitarbeiter"]);
    expect(PL.funktionEintrag("__proto__")).toBeNull();
    expect(Object.keys(PL.FREISCHALTUNG_GESPERRT)).toEqual(Object.keys(KS.KI_GESPERRT));
    expect(KS.KI_FUNKTIONEN).toEqual(SCHEMAS.FUNKTIONEN_IDS);
    expect(KS.KI_ROLLEN_AUSLOESEN).toEqual(PL.ROLLEN_ERLAUBT);
    expect(KS.intelligenceEntscheidung({ einstellungen: {} }, "F1", "leitung")).toEqual({ erlaubt: false, code: "KI_AUS" });
    expect(KS.intelligenceEntscheidung({ einstellungen: {} }, "F1", "leitung", { prozess: "an" })).toEqual({ erlaubt: false, code: "KI_AUS" });
    expect(KS.intelligenceEntscheidung({ einstellungen: { kiSteuerung: "kaputt" } }, "F1", "leitung", { prozess: "an" }))
      .toEqual({ erlaubt: false, code: "KI_PAUSIERT" });
  });

  it("HTTP-Endpunkte bleiben bei geschlossenen Code-/Env-Toren auf 404", async () => {
    await betriebAnlegen("w13-zu");
    const tL = await sitzungFuer("w13-zu", "leitung");
    const { token: tB } = await betreiberMitFaktor("w13-zu");

    process.env.CENTRIC_VERTRAGSDATEN = "true";
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    expect((await anfrage(daten, "/api/vertragsunterlagen", { methode: "GET", token: tL })).status).toBe(404);
    expect((await anfrage(daten, "/api/selbstbuchung", { methode: "GET", token: tL })).status).toBe(404);
    expect((await anfrage(daten, "/api/selbstbuchung", { token: tL, rumpf: { bereich: "tarif", zu: "pro", gesamtpreis: 249, zugestimmt: true } })).status).toBe(404);
    expect((await anfrage(daten, "/api/regelregister", { methode: "GET", token: tB })).status).toBe(404);
    expect((await anfrage(daten, "/api/regelregister-aendern", { token: tB, rumpf: { aktion: "vorschau" } })).status).toBe(404);

    const upRes = await anfrage(uploadMod.default, "/api/altplan-upload", {
      token: tL,
      contentType: "application/pdf",
      body: pdfSauber(),
    });
    expect(upRes.status).toBe(404);
    expect(upRes.json.code).toBe("UPLOAD_AUS");

    const stRes = await anfrage(uploadMod.default, "/api/altplan-upload/status", { methode: "GET", token: tL });
    expect(stRes.status).toBe(200);
    expect(stRes.json).toMatchObject({
      aktiviert: false,
      bereit: false,
      uploadBereit: false,
      ocrBereit: false,
      lokalBereit: false,
      schalterAn: false,
      dsfaFreigabe: false,
      scannerKonfiguriert: false,
    });
  });
});

describe("P27-W13 Teil 2: Einwilligung (einwilligung.mjs & /api/registrierung)", () => {
  it("Stand-Bindung prueft exakt, lehnt veralteten/manipulierten Stand ab und trennt Demo von /starten", async () => {
    EW.standFuerPruefungen("ungueltig mit leerzeichen");
    expect(EW.freigegebenerStand()).toBeNull();

    EW.standFuerPruefungen("R9-1a2b3c4d");
    expect(EW.einwilligungPruefen(true)).toEqual({ ok: false, grund: "fehlt" });
    expect(EW.einwilligungPruefen({ stand: "R8-alt00000", texte: [...EW.RECHTSTEXTE_PFLICHT] })).toEqual({ ok: false, grund: "stand" });
    expect(EW.einwilligungPruefen({ stand: "R9-1a2b3c4d", texte: ["agb"] })).toEqual({ ok: false, grund: "unvollstaendig" });
    expect(EW.einwilligungPruefen({ stand: "R9-1a2b3c4d", texte: ["agb", "datenschutz", "unbekannt"] })).toEqual({
      ok: true,
      nachweis: { stand: "R9-1a2b3c4d", texte: ["agb", "datenschutz"], am: "2026-12-20T09:00:00.000Z" },
    });

    // HTTP-Angebot und Ablehnung eines veralteten Stands
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    const ang = await anfrage(regHandler, "/api/registrierung/angebot", { methode: "GET" });
    expect(ang.status).toBe(200);
    expect(ang.json).toMatchObject({ ok: true, rechtstextStand: "R9-1a2b3c4d", rechtstexte: ["agb", "datenschutz"] });

    const stale = await anfrage(regHandler, "/api/registrierung", {
      rumpf: {
        email: "neu@example.invalid",
        vorname: "Lena",
        nachname: "Beispiel",
        betriebsname: "Beispielbetrieb",
        einwilligung: { stand: "R8-veraltet", texte: ["agb", "datenschutz"] },
      },
    });
    expect(stale.status).toBe(409);
    expect(stale.json).toMatchObject({ ok: false, fehler: "einwilligung" });

    // Demo-Stand oeffnet niemals nurFreigegeben (/starten)
    EW.standFuerPruefungen(null);
    process.env.CENTRIC_DEMO_REGISTRIERUNG = "true";
    expect(EW.rechtstextStand()).toBe(EW.DEMO_STAND);
    expect(EW.freigegebenerStand()).toBeNull();
    expect(EW.einwilligungPruefen({ stand: EW.DEMO_STAND, texte: [...EW.DEMO_RECHTSTEXTE_PFLICHT] }, { nurFreigegeben: true }))
      .toEqual({ ok: false, grund: "geschlossen" });
    expect(EW.einwilligungPruefen({ stand: EW.DEMO_STAND, texte: [...EW.DEMO_RECHTSTEXTE_PFLICHT] })).toMatchObject({
      ok: true,
      nachweis: { stand: EW.DEMO_STAND, texte: [...EW.DEMO_RECHTSTEXTE_PFLICHT] },
    });
    expect(EW.einwilligungPruefen({ stand: "DEMO-1-alt", texte: [...EW.DEMO_RECHTSTEXTE_PFLICHT] }))
      .toEqual({ ok: false, grund: "stand" });

    // Freigegebener Stand hat Vorrang vor Demo
    EW.standFuerPruefungen("R9-1a2b3c4d");
    expect(EW.demoStandAktiv()).toBe(false);
    expect(EW.rechtstextStand()).toBe("R9-1a2b3c4d");
  });
});

describe("P27-W13 Teil 3: Vertragsannahme-Kette & Vertragsanker (/api/vertragsunterlagen)", () => {
  const FREI = { fassung: "V1", dokumente: [{ id: "agb", sha256: HASH_AGB }, { id: "avv", sha256: HASH_AVV }] };

  it("Hash-Bindung, Ketten-Integritaet, Kuendigung/Ruecknahme und Anker-Fehler -> 503", async () => {
    expect(VS.LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    await betriebAnlegen("w13-va");
    const tL = await sitzungFuer("w13-va", "leitung");
    const tP = await sitzungFuer("w13-va", "planer", { person: "p1" });

    // Nur eines der beiden Tore offen -> weiterhin 404
    VA_M.unterlagenFuerPruefungen(FREI);
    expect((await anfrage(daten, "/api/vertragsunterlagen", { methode: "GET", token: tL })).status).toBe(404);
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    expect((await anfrage(daten, "/api/vertragsunterlagen", { methode: "GET", token: tP })).status).toBe(403);

    // Fehlende Vertretungsbestaetigung & manipulierte Dokument-Hashes
    const ohneVertr = await anfrage(daten, "/api/vertragsunterlagen", {
      token: tL,
      rumpf: { aktion: "annehmen", ...FREI, vertretungsberechtigt: false },
    });
    expect(ohneVertr.status).toBe(422);
    expect(ohneVertr.json.code).toBe("VERTRETUNG");

    const manipuliert = await anfrage(daten, "/api/vertragsunterlagen", {
      token: tL,
      rumpf: {
        aktion: "annehmen",
        fassung: "V1",
        dokumente: [{ id: "agb", sha256: HASH_AGB }, { id: "avv", sha256: "f".repeat(64) }],
        vertretungsberechtigt: true,
      },
    });
    expect(manipuliert.status).toBe(409);
    expect(manipuliert.json.code).toBe("FASSUNG");

    // Gueltige Annahme -> Kuendigung -> Duplikat abgewiesen -> Ruecknahme
    const vaStand = await anfrage(daten, "/api/vertragsunterlagen", { methode: "GET", token: tL });
    expect(vaStand.status).toBe(200);
    const ok1 = await anfrage(daten, "/api/vertragsunterlagen", {
      token: tL,
      rumpf: { aktion: "annehmen", preisversion: vaStand.json.preisversion, ...FREI, vertretungsberechtigt: true },
    });
    expect(ok1.status).toBe(200);
    expect(ok1.json.historie).toHaveLength(1);
    expect(VA_M.kettePruefen(ok1.json.historie)).toBe(true);

    const dup = await anfrage(daten, "/api/vertragsunterlagen", {
      token: tL,
      rumpf: { aktion: "annehmen", preisversion: vaStand.json.preisversion, ...FREI, vertretungsberechtigt: true },
    });
    expect(dup.status).toBe(409);
    expect(dup.json.code).toBe("SCHON_ANGENOMMEN");

    const ok2 = await anfrage(daten, "/api/vertragsunterlagen", {
      token: tL,
      rumpf: { aktion: "kuendigen", vertretungsberechtigt: true },
    });
    expect(ok2.status).toBe(200);
    expect(ok2.json.historie).toHaveLength(2);
    expect(ok2.json.historie[1].vorher).toBe(ok2.json.historie[0].hash);
    expect(ok2.json.vertrag.status).toBe("gekuendigt"); // § 11: Kündigung synchronisiert Vertragsstatus

    const dupK = await anfrage(daten, "/api/vertragsunterlagen", {
      token: tL,
      rumpf: { aktion: "kuendigen", vertretungsberechtigt: true },
    });
    expect(dupK.status).toBe(409);
    expect(dupK.json.code).toBe("SCHON_GEKUENDIGT");

    const ok3 = await anfrage(daten, "/api/vertragsunterlagen", {
      token: tL,
      rumpf: { aktion: "kuendigungZuruecknehmen", vertretungsberechtigt: true },
    });
    expect(ok3.status).toBe(200);
    expect(ok3.json.vertrag.status).toBe("aktiv");
    expect(ok3.json.historie).toHaveLength(3);
    expect(VA_M.kettePruefen(ok3.json.historie)).toBe(true);

    // Kuerzen der Kette wird von annahmeSchreiben abgewiesen
    await expect(VA_M.annahmeSchreiben(laden(), "w13-va", "m1", ok1.json.historie)).rejects.toThrow();

    // Manipulierter externer Vertragsanker -> 503 VERTRAG_UNLESBAR (zentrales § 12-/BE19-Gate in arbeitssitzungLesen)
    const ankerPfad = path.join(zustand, VSA.VERTRAG_ANKER_DATEI);
    const ankerObj = JSON.parse(await readFile(ankerPfad, "utf8"));
    ankerObj.siegel = "0".repeat(64);
    await writeFile(ankerPfad, JSON.stringify(ankerObj), "utf8");
    const ankerFail = await anfrage(daten, "/api/vertragsunterlagen", { methode: "GET", token: tL });
    expect(ankerFail.status).toBe(503);
    expect(ankerFail.json.code).toBe("VERTRAG_UNLESBAR");
  });
});

describe("P27-W13 Teil 4: Regelregister & Loesch-Anker-Schutz (/api/regelregister*)", () => {
  const ANTRAG = {
    name: "uebergaben",
    status: "bestaetigt",
    begruendung: BEGRUENDUNG,
    rechtsgrundlage: RECHTSGRUNDLAGE,
    gueltigAb: AB_REGEL,
  };

  it("Vorschau-Hash, Anker-Manipulation/Verlust -> 503 und Opt-In wirksameRegeln", async () => {
    await betriebAnlegen("w13-rr");
    const b = await betreiberMitFaktor("w13-rr");
    process.env.CENTRIC_REGELREGISTER_SCHREIBEN = "true";

    const vRes = await anfrage(daten, "/api/regelregister-aendern", {
      token: b.token,
      rumpf: { aktion: "vorschau", antrag: ANTRAG, zweifaktor: b.code() },
    });
    expect(vRes.status).toBe(200);
    expect(vRes.json.vorschau.hash).toMatch(/^[0-9a-f]{64}$/);

    // Falscher Vorschau-Hash -> 409 VORSCHAU_ABWEICHEND
    const falsch = await anfrage(daten, "/api/regelregister-aendern", {
      token: b.token,
      rumpf: { aktion: "aendern", antrag: ANTRAG, vorschauHash: "a".repeat(64), zweifaktor: b.code() },
    });
    expect(falsch.status).toBe(409);
    expect(falsch.json.code).toBe("VORSCHAU_ABWEICHEND");

    // Gueltiger Vorschau-Hash -> gespeichert, Loeschwirkung bleibt false
    const ok = await anfrage(daten, "/api/regelregister-aendern", {
      token: b.token,
      rumpf: { aktion: "aendern", antrag: ANTRAG, vorschauHash: vRes.json.vorschau.hash, zweifaktor: b.code() },
    });
    expect(ok.status).toBe(200);
    expect(ok.json.loeschwirkung).toEqual({ freigegeben: false });
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);

    // Opt-In wirksameRegeln mit gueltigem Anker ueberlagert nur eine gefrorene Kopie
    const gelesen = await RRA.registerLesen(laden(), { mitAnker: true });
    expect(gelesen.ok).toBe(true);
    expect(gelesen.verankert).toBe(true);
    const anker = await RR.registerAnkerLesen();
    expect(anker).not.toBeNull();
    const effOhneLoesch = RR.wirksameRegeln(L.LOESCHREGELN, gelesen.register, "2027-02-01", {
      wirksam: true,
      anker,
      pfeffer: PFEFFER,
    });
    expect(effOhneLoesch.uebergaben.quelle.pruefstatus).not.toBe("geprueft");
    const eff = RR.wirksameRegeln(L.LOESCHREGELN, gelesen.register, "2027-02-01", {
      wirksam: true,
      loeschwirkung: true,
      anker,
      pfeffer: PFEFFER,
    });
    expect(eff).not.toBe(L.LOESCHREGELN);
    expect(eff.uebergaben.quelle.pruefstatus).toBe("geprueft");
    expect(L.LOESCHREGELN.uebergaben.quelle.pruefstatus).not.toBe("geprueft");

    // Fehlender, gekuerzter oder falsch gesiegelter Anker -> RegelregisterAnkerFehler
    expect(() => RR.wirksameRegeln(L.LOESCHREGELN, gelesen.register, "2027-02-01", { wirksam: true, anker: null }))
      .toThrow(RR.RegelregisterAnkerFehler);
    expect(() => RR.wirksameRegeln(L.LOESCHREGELN, RR.registerLeer(), "2027-02-01", { wirksam: true, anker, pfeffer: PFEFFER }))
      .toThrow(RR.RegelregisterAnkerFehler);
    expect(() => RR.wirksameRegeln(L.LOESCHREGELN, gelesen.register, "2027-02-01", { wirksam: true, anker, pfeffer: "falsch" }))
      .toThrow(RR.RegelregisterAnkerFehler);

    // Manipulierter Anker -> HTTP 503
    const ankerPfad = path.join(zustand, RR.REGISTER_ANKER_DATEI);
    const defekt = JSON.parse(await readFile(ankerPfad, "utf8"));
    defekt.kopfHash = "0".repeat(64);
    await writeFile(ankerPfad, JSON.stringify(defekt), "utf8");
    const getDefekt = await anfrage(daten, "/api/regelregister", { methode: "GET", token: b.token });
    expect(getDefekt.status).toBe(503);
    expect(getDefekt.json.code).toBe("REGISTER_UNGUELTIG");

    // Geloeschter Anker bei nicht-leerem Register -> HTTP 503
    await rm(ankerPfad, { force: true });
    const getFehlt = await anfrage(daten, "/api/regelregister", { methode: "GET", token: b.token });
    expect(getFehlt.status).toBe(503);
    expect(getFehlt.json.code).toBe("REGISTER_UNGUELTIG");
    const postFehlt = await anfrage(daten, "/api/regelregister-aendern", {
      token: b.token,
      rumpf: { aktion: "vorschau", antrag: ANTRAG, zweifaktor: b.code() },
    });
    expect(postFehlt.status).toBe(503);
    expect(postFehlt.json.code).toBe("REGISTER_UNGUELTIG");
  });
});

describe("P27-W13 Teil 5: Selbstbuchung (/api/selbstbuchung)", () => {
  it("Rollen, Zustimmung, Preispruefung, Sonderfall, Historie und Anker-Fehler -> 503", async () => {
    await betriebAnlegen("w13-sb");
    const tL = await sitzungFuer("w13-sb", "leitung");
    const tLohne2FA = await sitzungFuer("w13-sb", "leitung", { zweifaktor: false });
    const tP = await sitzungFuer("w13-sb", "planer", { person: "p1" });

    process.env.CENTRIC_VERTRAGSDATEN = "true";
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    const FREI_SB = { fassung: "W13-SB-1", dokumente: [{ id: "agb", sha256: HASH_AGB }, { id: "avv", sha256: HASH_AVV }] };
    VA_M.unterlagenFuerPruefungen(FREI_SB);
    SB.selbstbuchungFuerPruefungen(true);
    const aK = VA_M.annehmen([], { person: "l1", am: new Date().toISOString(), fassung: FREI_SB.fassung, dokumente: FREI_SB.dokumente, vertretungsberechtigt: true });
    if (!aK.ok) throw new Error(`Annahme-Seed fehlgeschlagen: ${aK.code}`);
    await VAA.annahmeSchreibenVerankert(laden(), "w13-sb", "m1", aK.kette, { mitAnker: true });

    expect((await anfrage(daten, "/api/selbstbuchung", { methode: "GET" })).status).toBe(401);
    expect((await anfrage(daten, "/api/selbstbuchung", { methode: "GET", token: tP })).status).toBe(403);
    expect((await anfrage(daten, "/api/selbstbuchung", { methode: "GET", token: tLohne2FA })).status).toBe(403);

    const ang = await anfrage(daten, "/api/selbstbuchung", { methode: "GET", token: tL });
    expect(ang.status).toBe(200);
    const optPro = ang.json.optionen.find((o) => o.bereich === "tarif" && o.zu === "pro");
    expect(optPro).toBeTruthy();
    expect(optPro.ab).toBe("2026-12");
    expect(optPro.sofort).toBe(true);

    const ohneZust = await anfrage(daten, "/api/selbstbuchung", {
      token: tL,
      rumpf: { bereich: "tarif", zu: "pro", gesamtpreis: optPro.preisNeu, zugestimmt: false },
    });
    expect(ohneZust.status).toBe(422);
    expect(ohneZust.json.code).toBe("ZUSTIMMUNG_FEHLT");

    const falschPreis = await anfrage(daten, "/api/selbstbuchung", {
      token: tL,
      rumpf: { bereich: "tarif", zu: "pro", gesamtpreis: optPro.preisNeu - 1, zugestimmt: true },
    });
    expect(falschPreis.status).toBe(409);
    expect(falschPreis.json.code).toBe("PREIS_GEAENDERT");

    const ok = await anfrage(daten, "/api/selbstbuchung", {
      token: tL,
      rumpf: { bereich: "tarif", zu: "pro", gesamtpreis: optPro.preisNeu, zugestimmt: true },
    });
    expect(ok.status).toBe(200);
    expect(ok.json.ab).toBe("2026-12");
    const hist = await SB.historieLesen(laden(), "w13-sb", "m1");
    expect(hist.ok).toBe(true);
    expect(SB.historieGueltig(hist.kette)).toBe(true);
    expect(hist.kette).toHaveLength(1);

    // Sonderfall sperrt Selbstbuchung
    const sonder = SB.buchungRechnen(
      { id: "m1", tarif: "basis", preisversion: "2026-12-21", pakete: [], personen: [], preisgestaltung: { sonderpreis: true } },
      { bereich: "tarif", zu: "pro" },
      { heute: HEUTE, von: "Lena", tarifwechsel: true },
    );
    expect(sonder).toMatchObject({ ok: false, code: "BETREIBERFREIGABE", sonderfall: true, status: 409 });

    // Manipulierter Vertragsanker -> 503 VERTRAG_UNLESBAR (zentrales § 12-/BE19-Gate in arbeitssitzungLesen)
    const ankerPfad = path.join(zustand, VSA.VERTRAG_ANKER_DATEI);
    const ankerObj = JSON.parse(await readFile(ankerPfad, "utf8"));
    ankerObj.siegel = "f".repeat(64);
    await writeFile(ankerPfad, JSON.stringify(ankerObj), "utf8");
    const failAnker = await anfrage(daten, "/api/selbstbuchung", { methode: "GET", token: tL });
    expect(failAnker.status).toBe(503);
    expect(failAnker.json.code).toBe("VERTRAG_UNLESBAR");
  });
});

describe("P27-W13 Teil 6: Altplan-Upload-Tor & Adapter-Gates", () => {
  it("Teiltore -> 503, Voll-Opt-In mit Attrappen -> 201 ohne Klartext-PII, OCR-/Scan-Hash-Pruefung fail-closed", async () => {
    await betriebAnlegen("w13-up");
    const tL = await sitzungFuer("w13-up", "leitung");

    // Schalter an, aber Scanner fehlt -> 503
    const hOhneScan = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      schalter: () => true,
      dsfaFreigabe: true,
    });
    const rOhneScan = await anfrage(hOhneScan, "/api/altplan-upload", {
      token: tL,
      contentType: "application/pdf",
      body: pdfSauber(),
    });
    expect(rOhneScan.status).toBe(503);
    expect(rOhneScan.json.code).toBe("SCANNER_NICHT_KONFIGURIERT");

    // Schalter + Scanner an, aber DSFA fehlt -> 503
    const hOhneDsfa = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      schalter: () => true,
      dsfaFreigabe: false,
      scannerAdapter: UPLOAD_SCAN_TEST.erzeugeTestMalwareScannerAdapter({ modus: "erkennt" }),
    });
    const rOhneDsfa = await anfrage(hOhneDsfa, "/api/altplan-upload", {
      token: tL,
      contentType: "application/pdf",
      body: pdfSauber(),
    });
    expect(rOhneDsfa.status).toBe(503);
    expect(rOhneDsfa.json.code).toBe("UPLOAD_DSFA_AUSSTEHEND");

    // Vollstaendig injiziertes Opt-In (lokaler 0-EUR-Weg)
    const speicher = QUAR_SPEICHER.erzeugeSpeicherAttrappe();
    const lokalOk = LOKAL_PIPE.erzeugeLokalenVerarbeitungsAdapter({
      scannerBereit: true,
      dsfaFreigabe: true,
      netzwerkIsoliert: true,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7 },
      ocrEngine: async () => ({
        format: "text",
        quelle: "pdftotext",
        inhalt: "Name\t20.12.2026\nSynthetik Person\tF\n",
      }),
    });
    const hOk = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      schalter: () => true,
      dsfaFreigabe: true,
      scannerAdapter: UPLOAD_SCAN_TEST.erzeugeTestMalwareScannerAdapter({ modus: "erkennt" }),
      lokalAdapter: lokalOk,
      speicher,
      audit: () => {},
      zufallId: () => "W13UploadObj000001",
    });

    const st = await anfrage(hOk, "/api/altplan-upload/status", { methode: "GET", token: tL });
    expect(st.status).toBe(200);
    expect(st.json).toMatchObject({ aktiviert: true, uploadBereit: true, lokalBereit: true, ocrBereit: false, bereit: true });

    // Falsche Magic-Bytes -> 415; aktives PDF -> 422
    const falschMime = await anfrage(hOk, "/api/altplan-upload", {
      token: tL,
      contentType: "application/pdf",
      body: pngSynthetisch(),
    });
    expect(falschMime.status).toBe(415);
    expect(falschMime.json.code).toBe("UPLOAD_TYP");

    const aktiv = await anfrage(hOk, "/api/altplan-upload", {
      token: tL,
      contentType: "application/pdf",
      body: pdfAktiv(),
    });
    expect(aktiv.status).toBe(422);
    expect(aktiv.json.code).toBe("UPLOAD_AKTIV");

    // Gueltiges PDF -> 201, ohne Klartext-Name, GET liefert nur Metadaten, DELETE verwirft Bytes
    const up = await anfrage(hOk, "/api/altplan-upload", {
      token: tL,
      contentType: "application/pdf",
      body: pdfSauber(),
      headers: { "x-altplan-monat": "2026-12" },
    });
    expect(up.status).toBe(201);
    expect(up.json.lokaleAuswertung.verarbeitungsweg).toBe("lokal_0eur");
    expect(up.json.lokaleAuswertung.vorschauHash).toMatch(/^[0-9a-f]{64}$/);
    expect(up.text).not.toMatch(/Synthetik Person/);

    const meta = await anfrage(hOk, "/api/altplan-upload/W13UploadObj000001", { methode: "GET", token: tL });
    expect(meta.status).toBe(200);
    expect(meta.json.bytes).toBeUndefined();

    const del = await anfrage(hOk, "/api/altplan-upload/W13UploadObj000001", { methode: "DELETE", token: tL });
    expect(del.status).toBe(200);
    expect(del.json.zustand).toBe("verworfen");

    // Scanner-Hash-Abweichung blockt Uebergang zu "geprueft"
    const s2 = QUAR_SPEICHER.erzeugeSpeicherAttrappe();
    const dienstHash = UPLOAD_DIENST.erzeugeUploadDienst({
      schalter: () => true,
      speicher: s2,
      scanner: UPLOAD_SCAN_TEST.erzeugeScanAttrappe("fremder_hash"),
      audit: () => {},
      zufallId: () => "W13HashObj00000001",
    });
    const sitzKern = { bestand: "w13-up", betrieb: "m1", person: "l1", rolle: "leitung" };
    await dienstHash.hochladen(sitzKern, { mime: "image/png", bytes: pngSynthetisch() });
    const scanErg = await dienstHash.pruefen(sitzKern, "W13HashObj00000001");
    expect(scanErg.zustand).toBe("neu");

    // OCR-Pipeline-Adapter prueft DSFA, BE-02 und Klarnamen-Gate getrennt
    const be02Voll = { freigabe: true, avvBestaetigt: true, zdrBestaetigt: true, apiBudgetFreigegeben: true, monatsbudget: 100 };
    const knVoll = { zeroTraining: true, loeschfristTage: 7 };
    expect(UPLOAD_SCAN_TEST.erzeugeTestOcrPipelineAdapter({ dsfaFreigabe: false, be02: be02Voll, klarnamenGate: knVoll }).grund)
      .toBe(UPLOAD_ADAPTER.OCR_CODES.DSFA_FEHLT);
    expect(UPLOAD_SCAN_TEST.erzeugeTestOcrPipelineAdapter({ dsfaFreigabe: true, be02: { ...be02Voll, zdrBestaetigt: false }, klarnamenGate: knVoll }).grund)
      .toBe(UPLOAD_ADAPTER.OCR_CODES.BE02_FEHLT);
    expect(UPLOAD_SCAN_TEST.erzeugeTestOcrPipelineAdapter({ dsfaFreigabe: true, be02: be02Voll, klarnamenGate: { zeroTraining: true, loeschfristTage: 8 } }).grund)
      .toBe(UPLOAD_ADAPTER.OCR_CODES.KLARNAMEN_GATE);
    const ocrOk = UPLOAD_SCAN_TEST.erzeugeTestOcrPipelineAdapter({ dsfaFreigabe: true, be02: be02Voll, klarnamenGate: knVoll });
    expect(ocrOk.bereit).toBe(true);
    const ocrErg = await ocrOk.auswerten({ mime: "image/png", bytes: pngSynthetisch(), mandant: "a".repeat(24) });
    expect(ocrErg.status).toBe("ok");
  });
});

describe("P27-W13 Teil 7: Zahlungsadapter PSP-Attrappe (zahlungsadapter.mjs)", () => {
  it("SEPA-Lebenszyklus, Maskierung, Idempotenz, Ruecklastschrift, Zuordnung und Verzug-DI", async () => {
    const adapter = ZA.erzeugeMockZahlungsadapter({ anbieterId: "stub-psp-w13", jetzt: () => JETZT });
    expect(ZA.zahlungsadapterVertragPruefen(adapter)).toMatchObject({
      ok: true,
      istMock: true,
      liveFreigegeben: false,
      buchungAktiv: false,
    });

    const erstell = await adapter.mandatErstellen({
      mandantId: "m1",
      mandatReferenz: "MREF-W13-001",
      zeichnungsDatum: "2026-12-01",
      kontoinhaber: "Beispielbetrieb",
      iban: TEST_IBAN,
      jetztIso: JETZT,
    });
    expect(erstell.ok).toBe(true);
    expect(erstell.mandat.ibanMaskiert).toBe("DE**...3000");
    expect(JSON.stringify(erstell.mandat)).not.toContain(TEST_IBAN);

    // Vorabankündigung vor Aktivierung -> MANDAT_NICHT_AKTIV
    const vorabEntwurf = await adapter.vorabankuenigungErstellen({
      vorabankuenigungId: "VA-W13-001",
      mandatReferenz: "MREF-W13-001",
      mandantId: "m1",
      rechnungsNummer: "RE-2026-100",
      betragCent: 8900,
      versandDatum: "2026-12-20",
      faelligkeitsDatum: "2027-01-10",
    });
    expect(vorabEntwurf).toMatchObject({ ok: false, code: ZA.ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV });

    const aktiv = await adapter.mandatAktivieren({
      mandatReferenz: "MREF-W13-001",
      mandantId: "m1",
      pruefungBestaetigt: true,
      aktivierungsDatum: "2026-12-05",
      jetztIso: JETZT,
    });
    expect(aktiv.ok).toBe(true);

    // Frist < 14 Tage -> VORANKUENDIGUNG_FRIST_ZU_KURZ
    const zuKurz = await adapter.vorabankuenigungErstellen({
      vorabankuenigungId: "VA-W13-KURZ",
      mandatReferenz: "MREF-W13-001",
      mandantId: "m1",
      rechnungsNummer: "RE-2026-100",
      betragCent: 8900,
      versandDatum: "2026-12-20",
      faelligkeitsDatum: "2026-12-25",
    });
    expect(zuKurz).toMatchObject({ ok: false, code: ZA.ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ });

    const vorab = await adapter.vorabankuenigungErstellen({
      vorabankuenigungId: "VA-W13-001",
      mandatReferenz: "MREF-W13-001",
      mandantId: "m1",
      rechnungsNummer: "RE-2026-100",
      betragCent: 8900,
      versandDatum: "2026-12-20",
      faelligkeitsDatum: "2027-01-10",
    });
    expect(vorab.ok).toBe(true);

    // Abweichender Betrag -> VORANKUENDIGUNG_UNGUELTIG
    const falschBetrag = await adapter.einzugAnstossen({
      idempotenzSchluessel: "idem-w13-falsch",
      mandantId: "m1",
      mandatReferenz: "MREF-W13-001",
      vorabankuenigungId: "VA-W13-001",
      rechnungsNummer: "RE-2026-100",
      endeZuEndeId: "E2E-W13-100",
      betragCent: 9000,
      einreichungsDatum: "2026-12-20",
      faelligkeitsDatum: "2027-01-10",
    });
    expect(falschBetrag).toMatchObject({ ok: false, code: ZA.ADAPTER_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG });

    const einzug = await adapter.einzugAnstossen({
      idempotenzSchluessel: "idem-w13-ok-001",
      mandantId: "m1",
      mandatReferenz: "MREF-W13-001",
      vorabankuenigungId: "VA-W13-001",
      rechnungsNummer: "RE-2026-100",
      endeZuEndeId: "E2E-W13-100",
      betragCent: 8900,
      einreichungsDatum: "2026-12-20",
      faelligkeitsDatum: "2027-01-10",
    });
    expect(einzug).toMatchObject({ ok: true, idempotent: false });

    const replay = await adapter.einzugAnstossen({
      idempotenzSchluessel: "idem-w13-ok-001",
      mandantId: "m1",
      mandatReferenz: "MREF-W13-001",
      vorabankuenigungId: "VA-W13-001",
      rechnungsNummer: "RE-2026-100",
      endeZuEndeId: "E2E-W13-100",
      betragCent: 8900,
      einreichungsDatum: "2026-12-20",
      faelligkeitsDatum: "2027-01-10",
    });
    expect(replay).toMatchObject({ ok: true, idempotent: true });

    const konflikt = await adapter.einzugAnstossen({
      idempotenzSchluessel: "idem-w13-ok-001",
      mandantId: "m1",
      mandatReferenz: "MREF-W13-001",
      vorabankuenigungId: "VA-W13-001",
      rechnungsNummer: "RE-2026-100",
      endeZuEndeId: "E2E-W13-100",
      betragCent: 9100,
      einreichungsDatum: "2026-12-20",
      faelligkeitsDatum: "2027-01-10",
    });
    expect(konflikt).toMatchObject({ ok: false, code: ZA.ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT });

    const rls = await adapter.ereignisVerarbeiten({
      ereignisId: "EV-W13-001",
      einzugId: einzug.einzug.einzugId,
      typ: "ruecklastschrift",
      datum: "2027-01-12",
      grundcode: "AM04",
      gebuehrCent: 500,
    });
    expect(rls.ok).toBe(true);
    expect(ZA.ruecklastschriftZuZahlungsstatus(rls.ereignis)).toMatchObject({
      ok: true,
      payload: { grundcode: "AM04", rTransaktionscode: "AM04", gebuehrCent: 500 },
    });
    expect(JSON.stringify(adapter.auditLesen())).not.toContain(TEST_IBAN);

    // Zahlungszuordnung + Verzug-DI
    const rechnungen = [{ nummer: "RE-2026-100", mandantId: "m1", faellig: "2026-12-01", bruttoCent: 8900, endeZuEndeId: "E2E-W13-100" }];
    expect(ZA.zahlungZuordnen({ zahlung: { betragCent: 8900, endeZuEndeId: "E2E-W13-100" }, offeneRechnungen: rechnungen }))
      .toMatchObject({ ok: true, zugeordnet: true, art: "exakt", empfohlenerStatus: "bezahlt" });
    expect(ZA.zahlungZuordnen({ zahlung: { betragCent: 4000, rechnungsNummer: "RE-2026-100" }, offeneRechnungen: rechnungen }))
      .toMatchObject({ ok: true, zugeordnet: true, art: "teilzahlung", restbetragCent: 4900 });
    expect(ZA.zahlungZuordnen({ zahlung: { betragCent: 8900, waehrung: "CHF" }, offeneRechnungen: rechnungen }))
      .toMatchObject({ ok: true, zugeordnet: false, art: "waehrung_abweichend" });
    expect(ZA.verzugBewerten(rechnungen[0], HEUTE)).toMatchObject({ ok: false, code: ZA.ADAPTER_FEHLERCODES.VERZUG_RECHNER_FEHLT });
    expect(ZA.verzugBewerten(rechnungen[0], HEUTE, {
      verzugTermineFn: () => ({ termine: [{ erreicht: true }, { erreicht: false }] }),
    })).toMatchObject({ ok: true, offen: true, empfohlenerMahnstatus: "hinweis_entwurf" });
  });
});

describe("P27-W13 Teil 8: KI-Steuerung & Positivliste (ki-steuerung.mjs, positivliste.mjs)", () => {
  it("erzwingt Mitbestimmungs-Pause, CAS-Aufhebung, Rollensperren und Positivlisten-Schnitt", () => {
    const leitung = { rolle: "leitung", person: "l1" };
    const br = { rolle: "betriebsrat", person: "b1" };

    // Einschalten ohne Beantwortung der Frage wird abgelehnt
    expect(KS.kiSteuerungZusammen({ einstellungen: {} }, { einstellungen: { kiSteuerung: { betrieb: { an: true } } } }, leitung, { jetzt: JETZT }))
      .toHaveProperty("grund");

    // Frage "ja" setzt automatisch leitungPause (fail-closed)
    const r1 = KS.kiSteuerungZusammen(
      { id: "m1", einstellungen: {}, personen: [{ id: "b1", rolle: "betriebsrat" }] },
      { id: "m1", einstellungen: { kiSteuerung: { betrieb: { an: true }, betriebsratFrage: { antwort: "ja" }, funktionen: { F1: { an: true } } } } },
      leitung,
      { jetzt: JETZT },
    );
    expect(r1).toHaveProperty("mandant");
    expect(r1.mandant.einstellungen.kiSteuerung.leitungPause).toMatchObject({ aktiv: true, nr: 1 });
    expect(KS.intelligenceEntscheidung(r1.mandant, "F1", "leitung", { prozess: "an" }))
      .toEqual({ erlaubt: false, code: "KI_PAUSIERT" });

    // Falsche Revisionsnummer (CAS) hebt Pause nicht auf
    const rCasFail = KS.kiSteuerungZusammen(
      r1.mandant,
      { ...r1.mandant, einstellungen: { kiSteuerung: { leitungPause: { aktiv: false, am: JETZT, nr: 99 } } } },
      leitung,
      { jetzt: "2026-12-20T09:05:00Z" },
    );
    expect(rCasFail.mandant.einstellungen.kiSteuerung.leitungPause.aktiv).toBe(true);

    // Exakter CAS-Stempel hebt Pause auf -> F1 erlaubt fuer leitung, gesperrt fuer verbotene Rollen
    const rAuf = KS.kiSteuerungZusammen(
      r1.mandant,
      { ...r1.mandant, einstellungen: { kiSteuerung: { leitungPause: { aktiv: false, am: JETZT, nr: 1 } } } },
      leitung,
      { jetzt: "2026-12-20T09:05:00Z" },
    );
    const mOffen = { ...rAuf.mandant, id: "m1", personen: [{ id: "b1", rolle: "betriebsrat" }] };
    expect(KS.intelligenceEntscheidung(mOffen, "F1", "leitung", { prozess: "an" })).toEqual({ erlaubt: true, code: "OK" });
    expect(KS.intelligenceEntscheidung(mOffen, "F1", "betreiber", { prozess: "an" })).toEqual({ erlaubt: false, code: "KI_ROLLE" });
    expect(KS.intelligenceEntscheidung(mOffen, "F1", "betriebsrat", { prozess: "an" })).toEqual({ erlaubt: false, code: "KI_ROLLE" });
    expect(KS.intelligenceEntscheidung(mOffen, "F1", "subplaner", { prozess: "an" })).toEqual({ erlaubt: false, code: "KI_ROLLE" });

    // Betriebsrat-Pause sperrt erneut und schuetzt BR-Konten
    const brPause = KS.kiPauseDurchBetriebsrat(
      mOffen,
      { einstellungen: { kiSteuerung: { pause: { aktiv: true } } } },
      br,
      { schalter: true, jetzt: "2026-12-20T09:10:00Z" },
    );
    expect(brPause && "mandant" in brPause).toBe(true);
    expect(KS.intelligenceEntscheidung(brPause.mandant, "F1", "leitung", { prozess: "an" }))
      .toEqual({ erlaubt: false, code: "KI_PAUSIERT" });
    expect(KS.betriebsratKontenSperre(brPause.mandant, { ...brPause.mandant, personen: [] }).ok).toBe(false);

    // Positivliste: strikter Rollen-/Feldschnitt (BE-10A: F9 nur leitung/planer)
    expect(PL.rolleDarf(PL.funktionEintrag("F9"), "mitarbeiter")).toBe(false);
    expect(PL.rolleDarf(PL.funktionEintrag("F9"), "kunde")).toBe(false);
    expect(PL.rolleDarf(PL.funktionEintrag("F9"), "leitung")).toBe(true);
    expect(PL.rolleDarf(PL.funktionEintrag("F9"), "planer")).toBe(true);
    expect(PL.rolleDarf(PL.funktionEintrag("F1"), "mitarbeiter")).toBe(false);
    expect(PL.rolleDarf(PL.funktionEintrag("F4"), "leitung")).toBe(true);
    expect(PL.rolleDarf(PL.funktionEintrag("F4"), "planer")).toBe(false);
    expect(PL.rolleDarf(PL.funktionEintrag("F1"), "betriebsrat")).toBe(false);
    expect(PL.rolleDarf(PL.funktionEintrag("F1"), "betreiber")).toBe(false);
    expect(PL.feldErlaubt(PL.funktionEintrag("F4"), "kennzahl.wert")).toBe(true);
    expect(PL.feldErlaubt(PL.funktionEintrag("F4"), "person.vorhanden")).toBe(false);
    expect(PL.feldErlaubt(PL.funktionEintrag("F4"), "unbekannt.feld")).toBe(false);
  });
});
