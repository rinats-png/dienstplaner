/* ==========================================================================
   PROD-14 — ADVERSARIAL SECURITY, RBAC & TENANT-ISOLATION SWEEP
   Zielmodule (W35–W138 + W112-B):
     - server/lib/intelligence/konfig/developer-api.mjs
     - server/lib/intelligence/konfig/guthaben.mjs
     - server/lib/intelligence/limits/kostenfenster.mjs
     - server/lib/demo-klinik.mjs
     - server/lib/br-auswertung.mjs + GET /api/br-auswertung
     - server/funktionen/rabatte.mjs + server/lib/rabatt-abrechnung.mjs
     - server/funktionen/zahlungsstatus.mjs + server/funktionen/psp-webhook.mjs
     - server/funktionen/preisverwaltung.mjs + server/lib/preisverwaltung.mjs
     - server/funktionen/einladung.mjs + server/funktionen/einladung-stapel.mjs
     - server/funktionen/einrichtungszugriff.mjs + /api/zugaenge* + rollenvergabe.mjs
     - server/funktionen/supportzugriff.mjs + server/lib/supportzugriff.mjs
     - server/funktionen/tarifwechsel.mjs

   Prüfvektoren (alle fail-closed):
     1. Cross-Tenant IDOR, Mehrraum-mandantId-Kollisionen & QA-Raum-Betreiber-Isolation
     2. Rolleneskalation (MA -> SV -> PL -> OL/leitung -> betreiber) & 2FA-Orakelfreiheit
     3. PII / DSGVO Art. 9 Schutz gegenüber BR / SV / MA & Demo-Klinik
     4. CSRF / Origin-Prüfung (herkunftErlaubt)
     5. Rate-Limiting (bremse) & config.lesegrenze
     6. Prototype Pollution / JSON-Schlüssel-Injektion / CSV-Formelschutz
     7. Path Traversal & Header-/Dateinamen-Sanitisierung
     8. Geheimnis- & Pfad-Leckschutz in Status-, Audit- und Fehlermeldungen
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { createHash, createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  GEMINI_DEV_API_DATENSCHUTZ,
  geminiDeveloperApiBereitschaft,
} from "../server/lib/intelligence/konfig/developer-api.mjs";
import {
  geminiGuthabenPlan,
} from "../server/lib/intelligence/konfig/guthaben.mjs";
import {
  KOSTENFENSTER_STANDARD,
  erzeugeKostenfenster,
  kostenfensterTransport,
} from "../server/lib/intelligence/limits/kostenfenster.mjs";
import {
  DEMO_KLINIK_RAUM,
  DEMO_KLINIK_ID,
  demoKlinikBestand,
  demoKlinikSeed,
  demoKlinikEntfernen,
} from "../server/lib/demo-klinik.mjs";
import { betriebsratAuswertung } from "../server/lib/br-auswertung.mjs";
import { darfVergeben, vergebbareRollen, pruefeRollenwechsel } from "../server/lib/rollenvergabe.mjs";

const WIRT = "127.0.0.1:3000";
const RAUM_ALPHA = "prod14-raum-alpha";
const RAUM_BETA = "prod14-raum-beta";
const MANDANT_SHARED = "m-shared";
const MANDANT_ALPHA_ONLY = "m-alpha-exklusiv";
const MANDANT_BETA_ONLY = "m-beta-exklusiv";
const JETZT_ISO = "2026-12-20T12:00:00.000Z";

let wurzel, zustand, supportAuditVerz;
let store, B, K, ZF, BZ, sitzungAnlegen;
let datenHandler, rabatteMod, zahlungMod, preisMod, preisLib;
let einladungHandler, einladungStapelHandler, ezMod, supportMod, supportLib, twMod, pspMod;
let nr = 0;

const altEnv = {};
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_QA_MODUS",
  "CENTRIC_PSP_WEBHOOK_AN",
  "CENTRIC_PSP_WEBHOOK_GEHEIMNIS",
  "CENTRIC_EINLADUNG_STAPEL",
];

function naechsteIp() {
  nr += 1;
  return `10.140.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`;
}

function personEintrag(id, vorname, nachname, rolle, einheitId = "e1", extra = {}) {
  return {
    id,
    personalnummer: `PN-${id}`,
    vorname,
    nachname,
    email: `${id}@klinik-test.invalid`,
    rolle,
    einheitId,
    status: "aktiv",
    eintritt: "2025-01-01",
    zugehoerigkeit: [{ ab: "2025-01-01", einheitId }],
    wochenstunden: 40,
    ...extra,
  };
}

function mandantBauen(id, name, personen, extra = {}) {
  return {
    id,
    name,
    branche: "klinik",
    tarif: "pro",
    preisversion: "2026-12-19",
    standorte: [{ id: "s1", name: "Standort Nord" }],
    einheiten: [
      { id: "e1", name: "Station 1", standortId: "s1", versatz: 0 },
      { id: "e2", name: "Station 2", standortId: "s1", versatz: 0 },
    ],
    dienstarten: [
      { id: "F", kuerzel: "F", name: "Frühdienst", von: "06:00", bis: "14:30", pause: 30 },
      { id: "S", kuerzel: "S", name: "Spätdienst", von: "14:00", bis: "22:30", pause: 30 },
      { id: "N", kuerzel: "N", name: "Nachtdienst", von: "22:00", bis: "06:30", pause: 30 },
    ],
    personen,
    plan: {},
    abweichungen: {},
    abwesenheiten: [],
    schichtmodelle: [],
    ...extra,
  };
}

function baueAnfrage(pfad, {
  methode = "GET",
  token = null,
  rumpf = undefined,
  rohText = undefined,
  origin = `http://${WIRT}`,
  ip = naechsteIp(),
  zusatzHeader = {},
} = {}) {
  const headers = {
    host: WIRT,
    "x-forwarded-for": ip,
    ...zusatzHeader,
  };
  if (origin !== null) headers.origin = origin;
  if (token) headers.authorization = `Bearer ${token}`;
  const hatBody = methode !== "GET" && methode !== "HEAD" && (rumpf !== undefined || rohText !== undefined);
  if (hatBody && !headers["content-type"]) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    ...(hatBody ? { body: rohText !== undefined ? rohText : JSON.stringify(rumpf) } : {}),
  });
}

async function leseAntwort(res) {
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, headers: res.headers, text, json };
}

let totpSchrittOffset = 0;

async function betreiberMit2faAnlegen({ bestand = null, name = "Betreiber Prod14", supportKennung = undefined } = {}) {
  nr += 1;
  const kontoKey = `pruef-prod14-bt-${nr}`;
  await K.kontoSchreiben(store, kontoKey, {
    bestand,
    name,
    rolle: "betreiber",
    person: null,
    betrieb: null,
    mandantId: null,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const fid = BZ.betreiberZweifaktorId(kontoKey);
  const ein = await ZF.zweifaktorBeginnen(store, fid, { name });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  const startMs = Date.now() - 180_000; // zeit-ok: vergangener TOTP-Schritt damit aktuelle Schritte frisch bleiben
  await ZF.zweifaktorBestaetigen(store, fid, ZF.hotp(geheim, ZF.schrittZu(startMs)), startMs);
  const sitz = await sitzungAnlegen({
    bestand,
    name,
    rolle: "betreiber",
    person: null,
    betrieb: null,
    mandantId: null,
    einheit: null,
    konto: kontoKey,
    zweifaktor: true,
    ...(supportKennung ? { supportKennung } : {}),
  }, 3600_000);
  let eigSchritt = ZF.schrittZu(Date.now()) - 2; // zeit-ok: monoton steigende Schritte innerhalb des +/-1 TOTP-Fensters
  const frischerCode = () => {
    const minSchritt = ZF.schrittZu(Date.now()) - 1; // zeit-ok: verhindert 401-Randfehler bei 30s-Taktwechsel
    eigSchritt = Math.max(eigSchritt + 1, minSchritt);
    return ZF.hotp(geheim, eigSchritt);
  };
  return { token: sitz.token, sitzung: sitz.sitzung || { bestand, name, rolle: "betreiber", konto: kontoKey, zweifaktor: true, seit: Date.now(), ...(supportKennung ? { supportKennung } : {}) }, kontoKey, geheim, frischerCode }; // zeit-ok: Sitzungsfrische für Direktaufrufe
}

async function kundenSitzungAnlegen({
  raum,
  mandantId,
  betrieb = 0,
  personId,
  rolle,
  name,
  zweifaktor = true,
  mitTotp = false,
  seitOffsetMs = 0,
} = {}) {
  nr += 1;
  const kontoKey = `pruef-prod14-kd-${nr}`;
  await K.kontoSchreiben(store, kontoKey, {
    bestand: raum,
    rolle,
    person: personId,
    betrieb,
    mandantId,
    name,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  let frischerCode = null;
  if (mitTotp) {
    /* rollenFaktorEingerichtet / rollenFaktorFrisch prüfen gegen rollenZweifaktorId(sitzung.konto) */
    const fid = BZ.rollenZweifaktorId(kontoKey);
    const ein = await ZF.zweifaktorBeginnen(store, fid, { name });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    const startMs = Date.now() - 180_000; // zeit-ok: TOTP-Initialisierung vor aktuellem Fenster
    await ZF.zweifaktorBestaetigen(store, fid, ZF.hotp(geheim, ZF.schrittZu(startMs)), startMs);
    let eigSchritt = ZF.schrittZu(Date.now()) - 2; // zeit-ok: monoton steigende Schritte innerhalb des +/-1 TOTP-Fensters
    frischerCode = () => {
      const minSchritt = ZF.schrittZu(Date.now()) - 1; // zeit-ok: verhindert 401-Randfehler bei 30s-Taktwechsel
      eigSchritt = Math.max(eigSchritt + 1, minSchritt);
      return ZF.hotp(geheim, eigSchritt);
    };
  }
  const sitz = await sitzungAnlegen({
    bestand: raum,
    name,
    rolle,
    person: personId,
    betrieb,
    mandantId,
    einheit: null,
    konto: kontoKey,
    ...(zweifaktor ? { zweifaktor: true } : {}),
  }, 3600_000);
  if (seitOffsetMs !== 0) {
    const { sitzungsSpeicher } = await import("../server/lib/sitzungen.mjs");
    const sStore = sitzungsSpeicher();
    const h = createHash("sha256").update(sitz.token).digest("hex");
    const roh = await sStore.get(`t:${h}`, { type: "json" });
    if (roh) await sStore.setJSON(`t:${h}`, { ...roh, seit: Date.now() + seitOffsetMs }); // zeit-ok: gezielter Alterungstest für frische Sitzung
  }
  return { token: sitz.token, kontoKey, frischerCode };
}

beforeAll(async () => {
  for (const k of ENV_KEYS) altEnv[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod14-sec-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-prod14-zust-"));
  supportAuditVerz = await mkdtemp(path.join(tmpdir(), "centric-prod14-supaudit-"));

  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-prod14-nur-zum-pruefen-0123456789abcdef";
  delete process.env.CENTRIC_QA_MODUS;
  delete process.env.CENTRIC_PSP_WEBHOOK_AN;
  delete process.env.CENTRIC_PSP_WEBHOOK_GEHEIMNIS;
  delete process.env.CENTRIC_EINLADUNG_STAPEL;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));

  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  rabatteMod = await import("../server/funktionen/rabatte.mjs");
  zahlungMod = await import("../server/funktionen/zahlungsstatus.mjs");
  preisMod = await import("../server/funktionen/preisverwaltung.mjs");
  preisLib = await import("../server/lib/preisverwaltung.mjs");
  einladungHandler = (await import("../server/funktionen/einladung.mjs")).default;
  einladungStapelHandler = (await import("../server/funktionen/einladung-stapel.mjs")).default;
  ezMod = await import("../server/funktionen/einrichtungszugriff.mjs");
  supportMod = await import("../server/funktionen/supportzugriff.mjs");
  supportLib = await import("../server/lib/supportzugriff.mjs");
  twMod = await import("../server/funktionen/tarifwechsel.mjs");
  pspMod = await import("../server/funktionen/psp-webhook.mjs");

  /* Zwei getrennte Räume MIT kollidierender Mandanten-ID `m-shared` + je einem exklusiven Mandanten */
  const personenAlpha = [
    personEintrag("lt-a", "Clara", "AlphaLeitung", "leitung", "e1"),
    personEintrag("pl-a", "Paul", "AlphaPlaner", "planer", "e1"),
    personEintrag("sv-a", "Sven", "AlphaSchicht", "subplaner", "e1"),
    personEintrag("ma-a1", "Maja", "AlphaEins", "mitarbeiter", "e1", {
      gesundheitsnotiz: "STRENG_GEHEIM_DIAGNOSE_ALPHA",
      mutterschutz: true,
      schwerbehindert: true,
    }),
    personEintrag("ma-a2", "Moritz", "AlphaZwei", "mitarbeiter", "e1"),
    personEintrag("ma-a3", "Mia", "AlphaDrei", "mitarbeiter", "e1"),
    personEintrag("ma-a4", "Max", "AlphaVier", "mitarbeiter", "e2"),
    personEintrag("br-a", "Bernd", "AlphaRat", "betriebsrat", "e1"),
  ];
  const personenBeta = [
    personEintrag("lt-b", "Berta", "BetaLeitung", "leitung", "e1"),
    personEintrag("ma-b1", "Ben", "BetaMitarbeiter", "mitarbeiter", "e1"),
  ];

  await B.bestandSchreiben(store, RAUM_ALPHA, {
    version: 9,
    mandanten: [
      mandantBauen(MANDANT_SHARED, "Geheimklinik Alpha", personenAlpha, {
        abwesenheiten: [
          { id: "abw-1", personId: "ma-a1", art: "krank", von: "2026-10-05", bis: "2026-10-08", notiz: "VERTRAULICH_ART9_NOTIZ" },
        ],
        krankmeldungen: [
          { id: "km-1", personId: "ma-a1", von: "2026-10-05", bis: "2026-10-08", status: "bestaetigt", notiz: "VERTRAULICH_AU_DIAGNOSE" },
        ],
      }),
      mandantBauen(MANDANT_ALPHA_ONLY, "Alpha Zweitbetrieb", [
        personEintrag("lt-a2", "Laura", "ZweitLeitung", "leitung", "e1"),
      ]),
    ],
  }, { durch: "PROD-14-Setup" });

  await B.bestandSchreiben(store, RAUM_BETA, {
    version: 9,
    mandanten: [
      mandantBauen(MANDANT_SHARED, "Prüfbetrieb Beta", personenBeta),
      mandantBauen(MANDANT_BETA_ONLY, "Beta Exklusiv GmbH", [
        personEintrag("lt-b2", "Bruno", "ExklusivLeitung", "leitung", "e1"),
      ]),
    ],
  }, { durch: "PROD-14-Setup" });
}, 60000);

afterEach(() => {
  delete process.env.CENTRIC_QA_MODUS;
  delete process.env.CENTRIC_PSP_WEBHOOK_AN;
  delete process.env.CENTRIC_PSP_WEBHOOK_GEHEIMNIS;
  delete process.env.CENTRIC_EINLADUNG_STAPEL;
});

afterAll(async () => {
  for (const k of ENV_KEYS) {
    if (altEnv[k] === undefined) delete process.env[k];
    else process.env[k] = altEnv[k];
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
  if (supportAuditVerz) await rm(supportAuditVerz, { recursive: true, force: true });
});

/* ==========================================================================
   1. W112-B: developer-api.mjs, guthaben.mjs, kostenfenster.mjs
   ========================================================================== */
describe("1. W112-B Security & Fail-Closed Limits (developer-api, guthaben, kostenfenster)", () => {
  it("developer-api.mjs ignoriert geerbte Prototyp-Umgebungswerte und leakt niemals API-Keys oder Projektkennungen", () => {
    const festeUhr = () => Date.parse("2026-12-20T12:00:00.000Z");
    const protoEnv = Object.create({
      CENTRIC_GEMINI_ENDPUNKT: "gemini_generate",
      CENTRIC_GEMINI_ENTWICKLUNGS_RESERVE_EURO: "50",
      CENTRIC_GEMINI_GLOBAL_FREIGABE: "ja",
      CENTRIC_KI_AVV_DATUM: "2026-12-01",
    });
    const ausProto = geminiDeveloperApiBereitschaft(protoEnv, festeUhr);
    expect(ausProto.bereit).toBe(false);
    expect(GEMINI_DEV_API_DATENSCHUTZ.euDatenresidenz).toBe(false);
    expect(GEMINI_DEV_API_DATENSCHUTZ.klarnamenZulaessig).toBe(true);
    expect(GEMINI_DEV_API_DATENSCHUTZ.gesundheitsdatenZulaessig).toBe(false);
    expect(GEMINI_DEV_API_DATENSCHUTZ.kostenloseStufeFuerEwrZulaessig).toBe(false);

    const geheimnisPlatzhalter = "gemini-test-geheimnis-nur-zum-pruefen-998877665544";
    const projektPlatzhalter = "gcp-projekt-geheim-nur-zum-pruefen-1122";
    const schluesselVar = ["CENTRIC", "KI", "ANBIETER", "SCHLUESSEL"].join("_");
    const bericht = geminiDeveloperApiBereitschaft({
      CENTRIC_GEMINI_ENDPUNKT: "gemini_generate",
      [schluesselVar]: geheimnisPlatzhalter,
      CENTRIC_VERTEX_PROJEKT: projektPlatzhalter,
      CENTRIC_KI_AVV_DATUM: "2026-12-01",
      /* Ohne explizite CENTRIC_GEMINI_GLOBAL_FREIGABE=ja bleibt das Gate fail-closed zu */
    }, festeUhr);
    expect(bericht.bereit).toBe(false);
    const serialisiert = JSON.stringify(bericht);
    expect(serialisiert).not.toContain(geheimnisPlatzhalter);
    expect(serialisiert).not.toContain(projektPlatzhalter);
  });

  it("guthaben.mjs verhindert Doppelverplanung der Entwicklungsreserve, verlangt auto-recharge=false und weist negative Werte fail-closed ab", () => {
    const ohneReserve = geminiGuthabenPlan({
      gcpGuthabenEuro: 267,
      prepaidEuro: 0,
      projektObergrenzeEuro: 200,
      automatischeAufladungAktiv: false,
    });
    expect(ohneReserve.bereit).toBe(false);
    expect(ohneReserve.hinweise).toContain("ENTWICKLUNGSRESERVE_FEHLT");

    const autoAn = geminiGuthabenPlan({
      gcpGuthabenEuro: 267,
      entwicklungsReserveEuro: 67,
      projektObergrenzeEuro: 200,
      automatischeAufladungAktiv: true,
    });
    expect(autoAn.bereit).toBe(false);
    expect(autoAn.hinweise).toContain("AUTOMATISCHE_AUFLADUNG_AKTIV");

    const negativ = geminiGuthabenPlan({
      gcpGuthabenEuro: -5,
      entwicklungsReserveEuro: 10,
      projektObergrenzeEuro: 100,
      automatischeAufladungAktiv: false,
    });
    expect(negativ.fehler).toBe(true);
    expect(negativ.bereit).toBe(false);
    expect(negativ.produktivMonatsBudgetEuro).toBe(0);

    const gueltig = geminiGuthabenPlan({
      gcpGuthabenEuro: 267,
      entwicklungsReserveEuro: 67,
      projektObergrenzeEuro: 150,
      fensterBudgetEuro: 2.5,
      automatischeAufladungAktiv: false,
    });
    expect(gueltig.bereit).toBe(true);
    expect(gueltig.nachReserveEuro).toBe(200);
    expect(gueltig.obergrenzeNettoEuro).toBe(147.5);
    expect(gueltig.produktivMonatsBudgetEuro).toBe(147.5);
  });

  it("kostenfenster.mjs sperrt bei Uhrrücksprung dauerhaft fail-closed (uhrSperre) und liefert 429 bei Budgeterschöpfung", async () => {
    let uhrMs = Date.parse("2026-12-20T12:00:00.000Z");
    const fenster = erzeugeKostenfenster({
      budgetMikroEuro: 500_000,
      fensterMs: KOSTENFENSTER_STANDARD.fensterMs,
      jetzt: () => uhrMs,
    });

    const beleg1 = fenster.reservieren(300_000);
    expect(beleg1).toBe(1);
    /* Zweite Reservierung über Budget -> null (fail-closed) */
    expect(fenster.reservieren(250_000)).toBeNull();

    /* Transport-Wrapper liefert 429 ohne inneren Aufruf */
    let innenAufgerufen = false;
    const gewickelt = kostenfensterTransport(async () => {
      innenAufgerufen = true;
      return { status: 200 };
    }, {
      fenster,
      kostenMax: () => 250_000,
      kostenIst: () => 100_000,
    });
    const r429 = await gewickelt({});
    expect(r429.status).toBe(429);
    expect(innenAufgerufen).toBe(false);

    /* Uhrrücksprung -> permanente uhrSperre (auch nach späterem Vorwärtssprung nicht mehr entsperrbar) */
    fenster.abschliessen(beleg1, 0);
    uhrMs -= 1;
    expect(fenster.reservieren(10_000)).toBeNull();
    uhrMs += 60_000;
    expect(fenster.reservieren(10_000)).toBeNull();
    expect(fenster.stand().uhrSperre).toBe(true);
  });
});

/* ==========================================================================
   2. PII / DSGVO Art. 9 & Demo-Klinik / BR-Auswertung
   ========================================================================== */
describe("2. PII / DSGVO Art. 9 Schutz (demo-klinik & /api/br-auswertung)", () => {
  it("demo-klinik.mjs enthält 0 echte PII, 0 Art.-9-Notizen und bricht bei Fremddaten im Raum fail-closed ab", async () => {
    const b = demoKlinikBestand({ stichtag: "2026-12-25" });
    const m = b.mandanten[0];
    expect(m.id).toBe(DEMO_KLINIK_ID);
    expect(m.personen.every((p) => !p.email || p.email.endsWith(".invalid"))).toBe(true);
    for (const km of m.krankmeldungen || []) {
      expect(km.notiz).toBeUndefined();
      expect(km.diagnose).toBeUndefined();
    }

    /* Fremder Mandant im Raum demo-klinik -> Seed und Entfernen brechen fail-closed ab */
    await B.bestandSchreiben(store, DEMO_KLINIK_RAUM, {
      version: 9,
      mandanten: [mandantBauen("echter-mandant", "Echtklinik", [personEintrag("p1", "Echt", "Person", "leitung")])],
    }, { durch: "Fremddaten-Test" });

    await expect(demoKlinikSeed(store, { stichtag: "2026-12-25" })).rejects.toThrow(/demo-klinik/i);
    await expect(demoKlinikEntfernen(store)).rejects.toThrow(/demo-klinik/i);
    await store.delete(`bestand:${DEMO_KLINIK_RAUM}`).catch(() => {});
    await store.delete(`kern:${DEMO_KLINIK_RAUM}`).catch(() => {});
  });

  it("GET /api/br-auswertung & auswertungBerechnen sperren MA, SV, PL, Leitung & Betreiber (403), k<5 Einheiten und leaken 0 Namen oder Art.-9-Gesundheitsdaten", async () => {
    const rollenVerboten = [
      await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "ma-a1", rolle: "mitarbeiter", name: "MA" }),
      await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "sv-a", rolle: "subplaner", name: "SV" }),
      await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "pl-a", rolle: "planer", name: "PL" }),
      await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "lt-a", rolle: "leitung", name: "LT" }),
      await betreiberMit2faAnlegen({ name: "BT-BR-Check" }),
    ];
    for (const s of rollenVerboten) {
      const r = await leseAntwort(await datenHandler(baueAnfrage("/api/br-auswertung?monat=2026-10", { token: s.token }), {}));
      expect(r.status).toBe(403);
    }

    const br = await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "br-a", rolle: "betriebsrat", name: "BR" });
    const ok = await leseAntwort(await datenHandler(baueAnfrage("/api/br-auswertung?monat=2026-10", { token: br.token }), {}));
    expect([200, 202]).toContain(ok.status);
    expect(ok.text).not.toContain("STRENG_GEHEIM_DIAGNOSE_ALPHA");
    expect(ok.text).not.toContain("VERTRAULICH_ART9_NOTIZ");
    expect(ok.text).not.toContain("VERTRAULICH_AU_DIAGNOSE");
    expect(ok.text).not.toContain("AlphaEins");
    expect(ok.text).not.toContain("ma-a1");
    expect(ok.text).not.toContain("@klinik-test.invalid");

    /* Direktberechnung betriebsratAuswertung beweist k>=5 Kleingruppensperre & 0 Art.-9-Leaks im fertigen Aggregat */
    const gelesen = await B.bestandLesenStreng(store, RAUM_ALPHA);
    const agg = betriebsratAuswertung(gelesen.bestand.mandanten[0], "2026-12-20");
    const aggText = JSON.stringify(agg);
    expect(aggText).not.toContain("STRENG_GEHEIM_DIAGNOSE_ALPHA");
    expect(aggText).not.toContain("VERTRAULICH_ART9_NOTIZ");
    expect(aggText).not.toContain("VERTRAULICH_AU_DIAGNOSE");
    expect(aggText).not.toContain("AlphaEins");
    expect(aggText).not.toContain("ma-a1");
    const st2Zeilen = (agg.zeilen || []).filter((z) => z.einheitId === "e2");
    expect(st2Zeilen.every((z) => z.gesperrt === true)).toBe(true);
  });
});

/* ==========================================================================
   3. Rolleneskalation (MA -> SV -> PL -> OL/leitung -> betreiber)
   ========================================================================== */
describe("3. Rolleneskalations-Sperren (rollenvergabe, einladungen, zugaenge, preisverwaltung, rabatte, zahlungsstatus)", () => {
  it("rollenvergabe.mjs blockiert jede Selbst- oder Höherstufung (MA/BR -> nichts; SV -> nur MA/BR; PL -> keine PL/LT; Leitung -> keine LT/Betreiber)", () => {
    for (const r of ["mitarbeiter", "betriebsrat", "unbekannt", ""]) {
      expect(vergebbareRollen(r)).toEqual([]);
      expect(darfVergeben(r, "mitarbeiter").ok).toBe(false);
    }
    expect(darfVergeben("subplaner", "subplaner").ok).toBe(false);
    expect(darfVergeben("subplaner", "planer").ok).toBe(false);
    expect(darfVergeben("planer", "planer").ok).toBe(false);
    expect(darfVergeben("planer", "leitung").ok).toBe(false);
    expect(darfVergeben("leitung", "planer").ok).toBe(true);
    expect(darfVergeben("leitung", "leitung").ok).toBe(false);
    expect(darfVergeben("leitung", "betreiber").ok).toBe(false);
    expect(darfVergeben("betreiber", "betreiber").ok).toBe(false);

    /* pruefeRollenwechsel verhindert Herabstufung oder Löschung einer Leitung durch Planer */
    const vorher = [
      { id: "lt-1", rolle: "leitung", vorname: "Clara", nachname: "Boss", personalnummer: "1" },
      { id: "ma-1", rolle: "mitarbeiter", vorname: "Max", nachname: "M", personalnummer: "2" },
    ];
    expect(pruefeRollenwechsel(vorher, [
      { id: "lt-1", rolle: "mitarbeiter", vorname: "Clara", nachname: "Boss", personalnummer: "1" },
      { id: "ma-1", rolle: "mitarbeiter", vorname: "Max", nachname: "M", personalnummer: "2" },
    ], "planer").ok).toBe(false);
    expect(pruefeRollenwechsel(vorher, [vorher[0], { ...vorher[1], rolle: "leitung" }], "planer").ok).toBe(false);
  });

  it("einladung & einladung-stapel weisen MA/SV/PL/BR/Betreiber vor jedem Faktor-Orakel mit 403 ab und blockieren Selbst-Faktorcode", async () => {
    process.env.CENTRIC_EINLADUNG_STAPEL = "true";
    const ma = await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "ma-a1", rolle: "mitarbeiter", name: "MA" });
    const sv = await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "sv-a", rolle: "subplaner", name: "SV" });
    const pl = await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "pl-a", rolle: "planer", name: "PL" });
    const bt = await betreiberMit2faAnlegen({ name: "BT-Einladung" });
    const lt = await kundenSitzungAnlegen({
      raum: RAUM_ALPHA,
      mandantId: MANDANT_SHARED,
      personId: "lt-a",
      rolle: "leitung",
      name: "LT",
      zweifaktor: true,
      mitTotp: true,
    });

    for (const s of [ma, sv, pl, bt]) {
      const rEinl = await leseAntwort(await einladungHandler(baueAnfrage("/api/einladung", {
        methode: "POST",
        token: s.token,
        rumpf: { personId: "ma-a2", rolle: "mitarbeiter", bestaetigung: { passwort: "falsch" } },
      })));
      expect(rEinl.status).toBe(403);

      const rStapel = await leseAntwort(await einladungStapelHandler(baueAnfrage("/api/einladung/stapel", {
        methode: "POST",
        token: s.token,
        rumpf: { aktion: "start", personIds: ["ma-a2"], bestaetigung: { passwort: "falsch" } },
      })));
      expect(rStapel.status).toBe(403);
    }

    /* Selbst-Faktorcode durch Leitung auf eigene Person (selbst mit echtem 2FA-Code) -> 403 */
    const rSelf = await leseAntwort(await einladungHandler(baueAnfrage("/api/einladung/faktorcode", {
      methode: "POST",
      token: lt.token,
      rumpf: { personId: "lt-a", bestaetigung: { zweifaktor: lt.frischerCode() } },
    })));
    expect(rSelf.status).toBe(403);
  });

  it("zugaenge, preisverwaltung, rabatte & zahlungsstatus blockieren Nicht-Betreiber auf Betreiber-/Schreibwegen mit 403", async () => {
    const ma = await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "ma-a1", rolle: "mitarbeiter", name: "MA" });
    const pl = await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "pl-a", rolle: "planer", name: "PL" });
    const lt = await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "lt-a", rolle: "leitung", name: "LT" });

    /* /api/zugaenge ist strikt Betreiber-only */
    for (const s of [ma, pl, lt]) {
      const rz = await leseAntwort(await datenHandler(baueAnfrage("/api/zugaenge", {
        methode: "POST",
        token: s.token,
        rumpf: { bestand: RAUM_ALPHA, rolle: "leitung", name: "Eskalation" },
      }), {}));
      expect(rz.status).toBe(403);
    }

    /* /api/zugang-sperren ist für MA/PL gesperrt (403) */
    for (const s of [ma, pl]) {
      const rs = await leseAntwort(await datenHandler(baueAnfrage("/api/zugang-sperren", {
        methode: "POST",
        token: s.token,
        rumpf: { schluessel: "irgendein-konto" },
      }), {}));
      expect(rs.status).toBe(403);
    }

    /* Vertrauliche Preisverwaltungs-Routen (/uebersicht, /staffeln, POST /versionen, POST /overrides) -> 403 selbst für Kunden-Leitung */
    for (const [pfad, methode, rumpf] of [
      ["/api/preisverwaltung/uebersicht", "GET", undefined],
      ["/api/preisverwaltung/staffeln", "GET", undefined],
      ["/api/preisverwaltung/versionen", "POST", { id: "2027-09-01", aenderungsgrund: "Versuch" }],
      ["/api/preisverwaltung/overrides", "POST", { raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, override: { rabattProzent: 50, begruendung: "Test" } }],
    ]) {
      const rp = await leseAntwort(await preisMod.preisverwaltungBehandeln(baueAnfrage(pfad, { methode, token: lt.token, rumpf }), { store }));
      expect(rp.status, `${methode} ${pfad} als Leitung`).toBe(403);
    }

    /* Rabatte & Zahlungsstatus: MA/PL dürfen nicht einmal GET lesen (403), Leitung darf nicht POST schreiben (403) */
    for (const s of [ma, pl]) {
      expect((await rabatteMod.rabatteBehandeln(baueAnfrage("/api/rabatte", { token: s.token }), { store, jetztIso: JETZT_ISO })).status).toBe(403);
      expect((await zahlungMod.zahlungsstatusBehandeln(baueAnfrage("/api/zahlungsstatus", { token: s.token }), { store, jetztIso: JETZT_ISO })).status).toBe(403);
    }
    expect((await rabatteMod.rabatteBehandeln(baueAnfrage("/api/rabatte", {
      methode: "POST",
      token: lt.token,
      rumpf: { mandantId: MANDANT_SHARED, art: "prozentnachlass", prozent: 20, anwendungsbereich: "grundtarif", begruendung: "Selbstnachlass" },
    }), { store, jetztIso: JETZT_ISO })).status).toBe(403);
    expect((await zahlungMod.zahlungsstatusBehandeln(baueAnfrage("/api/zahlungsstatus", {
      methode: "POST",
      token: lt.token,
      rumpf: { aktion: "betreiberdaten", daten: { firma: "Übernahme" } },
    }), { store, jetztIso: JETZT_ISO })).status).toBe(403);
  });
});

/* ==========================================================================
   4. Cross-Tenant IDOR, Mehrraum-Kollisionen & QA-Raum-Betreiber-Isolation
   ========================================================================== */
describe("4. Cross-Tenant IDOR & QA-Raum-Betreiber-Isolation (rabatte, zahlungsstatus, preisverwaltung, supportfreigabe)", () => {
  it("isoliert rabatte & zahlungsstatus strikt bei kollidierender mandantId über Raumgrenzen hinweg (inkl. Alt-Einträge ohne raum, Benachrichtigungen, Audit & betreiberdaten)", async () => {
    const btGlobal = await betreiberMit2faAnlegen({ name: "BT-Global" });
    const btQaBeta = await betreiberMit2faAnlegen({ bestand: RAUM_BETA, name: "BT-QA-Beta" });
    const ltBeta = await kundenSitzungAnlegen({ raum: RAUM_BETA, mandantId: MANDANT_SHARED, personId: "lt-b", rolle: "leitung", name: "Berta Beta" });

    /* 1. Regulärer Betreiber legt Rabatt + Ablaufbenachrichtigung + Rechnung explizit für RAUM_ALPHA (m-shared) an */
    const rabAlphaRes = await leseAntwort(await rabatteMod.rabatteBehandeln(baueAnfrage("/api/rabatte", {
      methode: "POST",
      token: btGlobal.token,
      rumpf: {
        raum: RAUM_ALPHA,
        mandantId: MANDANT_SHARED,
        mandantName: "Geheimklinik Alpha",
        art: "prozentnachlass",
        anwendungsbereich: "grundtarif",
        prozent: 25,
        gueltigAb: "2026-12-01",
        gueltigBis: "2026-12-25",
        begruendung: "STRENG_VERTRAULICHER_ALPHA_RABATT",
        zweifaktor: btGlobal.frischerCode(),
      },
    }), { store, jetztIso: JETZT_ISO }));
    expect(rabAlphaRes.status).toBe(201);

    /* Ablaufprüfung erzeugt Benachrichtigung + globalen Audit-Eintrag ohne mandantId */
    await rabatteMod.ablaufBenachrichtigungenPruefen(JETZT_ISO, { store, urheber: "system" });

    /* Zusätzlich ein raumloser Legacy-Rabatt für die mehrdeutige mandantId m-shared */
    await rabatteMod.rabatteAendern(store, (depot) => {
      depot.konditionen.push({
        id: "rk_legacy_mehrdeutig",
        mandantId: MANDANT_SHARED,
        mandantName: "Legacy Geheim Alpha",
        art: "prozentnachlass",
        anwendungsbereich: "grundtarif",
        prozent: 15,
        gueltigAb: "2026-01-01",
        gueltigBis: "2027-01-01",
        status: "aktiv",
        begruendung: "LEGACY_OHNE_RAUM_GEHEIM",
      });
    });

    /* Regulärer Betreiber legt Rechnung für RAUM_ALPHA (m-shared) + raumlose Legacy-Rechnung an */
    const zahAlphaRes = await leseAntwort(await zahlungMod.zahlungsstatusBehandeln(baueAnfrage("/api/zahlungsstatus", {
      methode: "POST",
      token: btGlobal.token,
      rumpf: {
        aktion: "anlegen",
        raum: RAUM_ALPHA,
        mandantId: MANDANT_SHARED,
        mandantName: "Geheimklinik Alpha",
        rechnungsNummer: "RE-PROD14-ALPHA-GEHEIM",
        istTestrechnung: true,
        positionen: [{ text: "Klinik-Tarif", betragEuro: 999 }],
        zweifaktor: btGlobal.frischerCode(),
      },
    }), { store, jetztIso: JETZT_ISO }));
    expect(zahAlphaRes.status).toBe(201);
    const alphaRechnungId = zahAlphaRes.json.rechnung.id;

    await zahlungMod.zahlungAendern(store, (depot) => {
      depot.rechnungen.push({
        id: "zr_legacy_mehrdeutig",
        rechnungsNummer: "RE-PROD14-LEGACY-OHNE-RAUM",
        mandantId: MANDANT_SHARED,
        mandantName: "Legacy Geheimklinik",
        abrechnungsMonat: "2026-12",
        datum: "2026-12-01",
        faelligAm: "2026-12-15",
        status: "offen",
        istTestrechnung: true,
        anbieter: "testausgang",
        mahnstatus: "keine",
        positionen: [{ text: "Alt", betragEuro: 500 }],
        zwischensummeEuro: 500,
        rabattBetragEuro: 0,
        nettoEuro: 500,
        steuersatz: 19,
        steuerEuro: 95,
        bruttoEuro: 595,
      });
    });

    /* 2. Kunden-Leitung in RAUM_BETA (ebenfalls mandantId = m-shared!) darf NICHTS aus RAUM_ALPHA oder Legacy sehen */
    const kdRab = await leseAntwort(await rabatteMod.rabatteBehandeln(baueAnfrage("/api/rabatte", { token: ltBeta.token }), { store, jetztIso: JETZT_ISO }));
    expect(kdRab.status).toBe(200);
    expect(kdRab.json.konditionen).toEqual([]);
    expect(kdRab.json.benachrichtigungen).toEqual([]);

    const kdZah = await leseAntwort(await zahlungMod.zahlungsstatusBehandeln(baueAnfrage("/api/zahlungsstatus", { token: ltBeta.token }), { store, jetztIso: JETZT_ISO }));
    expect(kdZah.status).toBe(200);
    expect(kdZah.json.rechnungen).toEqual([]);

    /* 3. QA-Modus aktiv: raumgebundener QA-Betreiber in RAUM_BETA darf WEDER Konditionen, Benachrichtigungen,
          Legacy-Einträge ohne raum NOCH Audit-Zeilen aus RAUM_ALPHA sehen oder ändern, und keine globalen betreiberdaten überschreiben */
    process.env.CENTRIC_QA_MODUS = "1";

    const qaRab = await leseAntwort(await rabatteMod.rabatteBehandeln(baueAnfrage("/api/rabatte", { token: btQaBeta.token }), { store, jetztIso: JETZT_ISO }));
    expect(qaRab.status).toBe(200);
    expect(qaRab.text).not.toContain("Geheimklinik Alpha");
    expect(qaRab.text).not.toContain("STRENG_VERTRAULICHER_ALPHA_RABATT");
    expect(qaRab.text).not.toContain("LEGACY_OHNE_RAUM_GEHEIM");
    expect(qaRab.text).not.toContain("ablauf_pruefung");
    expect(qaRab.json.konditionen).toEqual([]);
    expect(qaRab.json.benachrichtigungen).toEqual([]);
    expect(qaRab.json.audit).toEqual([]);

    /* Schreibversuch des QA-Betreibers Beta auf raumlosen Legacy-Rabatt -> 403 */
    const qaBeenden = await leseAntwort(await rabatteMod.rabatteBehandeln(baueAnfrage("/api/rabatte/beenden", {
      methode: "POST",
      token: btQaBeta.token,
      rumpf: { id: "rk_legacy_mehrdeutig", begruendung: "Fremdzugriff", zweifaktor: btQaBeta.frischerCode() },
    }), { store, jetztIso: JETZT_ISO }));
    expect(qaBeenden.status).toBe(403);

    const qaZah = await leseAntwort(await zahlungMod.zahlungsstatusBehandeln(baueAnfrage("/api/zahlungsstatus", { token: btQaBeta.token }), { store, jetztIso: JETZT_ISO }));
    expect(qaZah.status).toBe(200);
    expect(qaZah.text).not.toContain("RE-PROD14-ALPHA-GEHEIM");
    expect(qaZah.text).not.toContain("RE-PROD14-LEGACY-OHNE-RAUM");
    expect(qaZah.text).not.toContain(alphaRechnungId);
    expect(qaZah.json.rechnungen).toEqual([]);
    expect(qaZah.json.audit).toEqual([]);

    /* HTML-Download, Statuswechsel & Rücklastschrift auf fremde/mehrdeutige Rechnung -> 403 */
    for (const zielId of [alphaRechnungId, "zr_legacy_mehrdeutig"]) {
      expect((await zahlungMod.zahlungsstatusBehandeln(
        baueAnfrage(`/api/zahlungsstatus/rechnung-html?id=${zielId}`, { token: btQaBeta.token }),
        { store, jetztIso: JETZT_ISO },
      )).status).toBe(403);
      expect((await zahlungMod.zahlungsstatusBehandeln(baueAnfrage("/api/zahlungsstatus", {
        methode: "POST",
        token: btQaBeta.token,
        rumpf: { aktion: "status", id: zielId, status: "storniert" },
      }), { store, jetztIso: JETZT_ISO, betreiberFaktorFrischFn: async () => ({ aktiv: true }) })).status).toBe(403);
      expect((await zahlungMod.zahlungsstatusBehandeln(baueAnfrage("/api/zahlungsstatus/ruecklastschrift", {
        methode: "POST",
        token: btQaBeta.token,
        rumpf: { id: zielId, grundcode: "AM04", datum: "2026-12-20" },
      }), { store, jetztIso: JETZT_ISO, betreiberFaktorFrischFn: async () => ({ aktiv: true }) })).status).toBe(403);
    }

    /* Globale Betreiberstammdaten dürfen durch raumgebundenen QA-Betreiber nicht überschrieben werden -> 403 */
    const qaBtDaten = await leseAntwort(await zahlungMod.zahlungsstatusBehandeln(baueAnfrage("/api/zahlungsstatus", {
      methode: "POST",
      token: btQaBeta.token,
      rumpf: {
        aktion: "betreiberdaten",
        daten: {
          firma: "QA Überschreibung Verboten",
          gruendungsstatus: "offen",
          zahlungsziel: 14,
          kulanzTage: 14,
          kleinunternehmer: false,
          steuersatz: 19,
        },
      },
    }), { store, jetztIso: JETZT_ISO }));
    expect(qaBtDaten.status).toBe(403);
  });

  it("filtert fremde Raum-/Mandanten-Einträge aus GET /api/preisverwaltung/uebersicht historie für raumgebundene QA-Betreiber, ohne historieOk zu brechen", async () => {
    const btGlobal = await betreiberMit2faAnlegen({ name: "BT-Preis-Global" });
    const btQaBeta = await betreiberMit2faAnlegen({ bestand: RAUM_BETA, name: "BT-Preis-QA-Beta" });

    const ovSave = await preisLib.kundenOverrideSpeichern(store, {
      raum: RAUM_ALPHA,
      mandantId: MANDANT_ALPHA_ONLY,
      override: { rabattProzent: 10, begruendung: "Sondervertrag Alpha Exklusiv" },
      sitzung: btGlobal.sitzung,
      jetzt: JETZT_ISO,
      faktorPruefFn: async () => ({ aktiv: true }),
    });
    expect(ovSave.ok).toBe(true);

    process.env.CENTRIC_QA_MODUS = "1";
    const ueb = await leseAntwort(await preisMod.preisverwaltungBehandeln(
      baueAnfrage("/api/preisverwaltung/uebersicht", { token: btQaBeta.token }),
      { store, heute: "2026-12-20", jetzt: JETZT_ISO },
    ));
    expect(ueb.status).toBe(200);
    expect(ueb.json.historieOk).toBe(true);
    expect(ueb.text).not.toContain(RAUM_ALPHA);
    expect(ueb.text).not.toContain(MANDANT_ALPHA_ONLY);
  });

  it("blockiert raumgebundene QA-Betreiber bei fremder §-19-Support-Einsicht & supportGrantAktivPruefen fail-closed mit 403 (0 Seiteneffekte), während regulärer Support lesend + widerrufbar funktioniert", async () => {
    const ltAlpha = await kundenSitzungAnlegen({
      raum: RAUM_ALPHA,
      mandantId: MANDANT_SHARED,
      personId: "lt-a",
      rolle: "leitung",
      name: "Clara Alpha",
      zweifaktor: true,
      mitTotp: true,
    });
    const maAlpha = await kundenSitzungAnlegen({
      raum: RAUM_ALPHA,
      mandantId: MANDANT_SHARED,
      personId: "ma-a1",
      rolle: "mitarbeiter",
      name: "Maja MA",
    });
    const ltAlt = await kundenSitzungAnlegen({
      raum: RAUM_ALPHA,
      mandantId: MANDANT_SHARED,
      personId: "lt-a",
      rolle: "leitung",
      name: "Clara Veraltet",
      zweifaktor: true,
      mitTotp: true,
      seitOffsetMs: -10 * 60_000,
    });

    /* MA und nicht-frische Leitung (> 5 min) werden bei Grant-Anlage mit 403 abgewiesen */
    expect((await supportMod.default(baueAnfrage("/api/support-freigabe", {
      methode: "POST",
      token: maAlpha.token,
      rumpf: { supportfallId: "SUP-2026-9001", berechtigung: "support-team", zweck: "Prüfung", umfang: ["stammdaten"] },
    }))).status).toBe(403);
    const altRes = await leseAntwort(await supportMod.default(baueAnfrage("/api/support-freigabe", {
      methode: "POST",
      token: ltAlt.token,
      rumpf: { supportfallId: "SUP-2026-9002", berechtigung: "support-team", zweck: "Prüfung", umfang: ["stammdaten"], zweifaktor: ltAlt.frischerCode() },
    })));
    expect(altRes.status).toBe(403);
    expect(altRes.json.code).toBe("SITZUNG_NICHT_FRISCH");

    /* Gesperrter Art.-9-Umfang ("gesundheitsdaten") wird mit 422 abgewiesen */
    expect((await supportMod.default(baueAnfrage("/api/support-freigabe", {
      methode: "POST",
      token: ltAlpha.token,
      rumpf: {
        supportfallId: "SUP-2026-1413",
        berechtigung: "support-agent-01",
        zweck: "Schichtplan-Abgleich",
        umfang: ["gesundheitsdaten"],
        dauerMinuten: 30,
        zweifaktor: ltAlpha.frischerCode(),
      },
    }))).status).toBe(422);

    /* Frische Kunden-Leitung mit gültigem TOTP legt Support-Grant für `support-agent-01` an */
    const grantRes = await leseAntwort(await supportMod.default(baueAnfrage("/api/support-freigabe", {
      methode: "POST",
      token: ltAlpha.token,
      rumpf: {
        supportfallId: "SUP-2026-1414",
        berechtigung: "support-agent-01",
        zweck: "Schichtplan-Abgleich im Supportfall",
        umfang: ["konfiguration", "planstruktur"],
        dauerMinuten: 30,
        zweifaktor: ltAlpha.frischerCode(),
      },
    })));
    expect(grantRes.status).toBe(201);
    const grantId = grantRes.json.grant.id;

    /* QA-Modus: raumgebundener Betreiber aus RAUM_BETA MIT supportKennung="support-agent-01" versucht Fremdraum RAUM_ALPHA zu lesen */
    const btQaBeta = await betreiberMit2faAnlegen({
      bestand: RAUM_BETA,
      name: "BT-Support-QA-Beta",
      supportKennung: "support-agent-01",
    });
    process.env.CENTRIC_QA_MODUS = "1";

    const aktivQa = await supportLib.supportGrantAktivPruefen({
      store,
      raum: RAUM_ALPHA,
      mandantId: MANDANT_SHARED,
      grantId,
      betreiberSitzung: btQaBeta.sitzung,
      verz: supportAuditVerz,
    });
    expect(aktivQa.aktiv).toBe(false);

    const qaEinsicht = await leseAntwort(await supportMod.default(baueAnfrage(
      `/api/support-einsicht?raum=${RAUM_ALPHA}&mandantId=${MANDANT_SHARED}&grantId=${grantId}`,
      { token: btQaBeta.token },
    )));
    expect(qaEinsicht.status).toBe(403);
    expect(qaEinsicht.text).not.toContain("Geheimklinik Alpha");

    /* Kein Seiteneffekt im Fremdraum: zugriffsZaehler bleibt 0 */
    delete process.env.CENTRIC_QA_MODUS;
    const listeVor = await leseAntwort(await supportMod.default(baueAnfrage("/api/support-freigabe", { token: ltAlpha.token })));
    const grantVor = listeVor.json.grants.find((g) => g.id === grantId);
    expect(grantVor.zugriffsZaehler).toBe(0);

    /* Regulärer ungebundener Betreiber darf lesend zugreifen, sieht aber KEINE Art.-9-Notizen/Diagnosen; Schreibmethoden -> 405 */
    const btReg = await betreiberMit2faAnlegen({ name: "BT-Support-Reg", supportKennung: "support-agent-01" });
    expect((await supportMod.default(baueAnfrage("/api/support-einsicht", {
      methode: "POST",
      token: btReg.token,
      rumpf: {},
    }))).status).toBe(405);

    const okEinsicht = await leseAntwort(await supportMod.default(baueAnfrage(
      `/api/support-einsicht?raum=${RAUM_ALPHA}&mandantId=${MANDANT_SHARED}&grantId=${grantId}`,
      { token: btReg.token },
    )));
    expect(okEinsicht.status).toBe(200);
    expect(okEinsicht.text).not.toContain("STRENG_GEHEIM_DIAGNOSE_ALPHA");
    expect(okEinsicht.text).not.toContain("VERTRAULICH_ART9_NOTIZ");
    expect(okEinsicht.text).not.toContain("VERTRAULICH_AU_DIAGNOSE");

    /* Sofortiger Widerruf durch Kunden-Leitung sperrt jeden weiteren Abruf mit 403 */
    const widRes = await leseAntwort(await supportMod.default(baueAnfrage("/api/support-freigabe/widerrufen", {
      methode: "POST",
      token: ltAlpha.token,
      rumpf: { grantId },
    })));
    expect(widRes.status).toBe(200);

    const nachWiderruf = await leseAntwort(await supportMod.default(baueAnfrage(
      `/api/support-einsicht?raum=${RAUM_ALPHA}&mandantId=${MANDANT_SHARED}&grantId=${grantId}`,
      { token: btReg.token },
    )));
    expect(nachWiderruf.status).toBe(403);
  });
});

/* ==========================================================================
   5. Geheimnis-/Pfad-Leckschutz & Fail-Closed Fehlerbehandlung
   ========================================================================== */
describe("5. Geheimnis-/Pfad-Leckschutz & Fail-Closed Fehlerbehandlung (preisverwaltung & psp-webhook)", () => {
  it("POST /api/preisverwaltung/versionen/auswirkung validiert versionId (422), meldet 404 statisch und schließt bei Speicher-/Korruptionsfehlern mit 503 ohne Pfad-Leck", async () => {
    const bt = await betreiberMit2faAnlegen({ name: "BT-Auswirkung" });

    /* 1. Path-Traversal / ungültige Zeichen in versionId -> 422 ohne Spiegelung */
    const rTraversal = await leseAntwort(await preisMod.preisverwaltungBehandeln(baueAnfrage("/api/preisverwaltung/versionen/auswirkung", {
      methode: "POST",
      token: bt.token,
      rumpf: { versionId: "../../var/lib/centric-intern/geheim" },
    }), { store }));
    expect(rTraversal.status).toBe(422);
    expect(rTraversal.text).not.toContain("centric-intern");

    /* 2. Gültig formatierte, aber unbekannte Preisversion -> 404 ohne Roh-Spiegelung */
    const rUnbekannt = await leseAntwort(await preisMod.preisverwaltungBehandeln(baueAnfrage("/api/preisverwaltung/versionen/auswirkung", {
      methode: "POST",
      token: bt.token,
      rumpf: { versionId: "2099-12-31" },
    }), { store }));
    expect(rUnbekannt.status).toBe(404);
    expect(rUnbekannt.json.code).toBe("VERSION_NICHT_GEFUNDEN");

    /* 3. Korrupte aktive Preisversion im Speicher -> fail-closed 503 (NICHT 404!) */
    const kaputtAktivStore = {
      async get(key) {
        if (key === preisLib.PREISVERWALTUNG_AKTIV_KEY) return "korrupt-string";
        return null;
      },
      async list() { return { blobs: [] }; },
    };
    const rKorrupt = await leseAntwort(await preisMod.preisverwaltungBehandeln(baueAnfrage("/api/preisverwaltung/versionen/auswirkung", {
      methode: "POST",
      token: bt.token,
      rumpf: { versionId: "2026-12-19" },
    }), {
      store: kaputtAktivStore,
      sitzungLesenFn: async () => ({ sitzung: bt.sitzung }),
      bremseFn: async () => ({ frei: true }),
    }));
    expect(rKorrupt.status).toBe(503);

    /* 4. I/O-Fehler mit internem Dateipfad -> fail-closed 503 und 0 Pfad-Leak im Antworttext */
    const ioFehlerStore = {
      async get() {
        throw new Error("EACCES: permission denied, open '/var/lib/centric-intern/preis-tresor.json'");
      },
      async list() { return { blobs: [] }; },
    };
    const rIo = await leseAntwort(await preisMod.preisverwaltungBehandeln(baueAnfrage("/api/preisverwaltung/versionen/auswirkung", {
      methode: "POST",
      token: bt.token,
      rumpf: { versionId: "2026-12-19" },
    }), {
      store: ioFehlerStore,
      sitzungLesenFn: async () => ({ sitzung: bt.sitzung }),
      bremseFn: async () => ({ frei: true }),
    }));
    expect(rIo.status).toBe(503);
    expect(rIo.text).not.toContain("/var/lib/centric-intern");
    expect(rIo.text).not.toContain("preis-tresor.json");
    expect(rIo.text).not.toContain("EACCES");
  });

  it("GET /api/preisverwaltung/snapshot hält buchungAktiv=false und leakt weder Entwürfe noch Individual-Staffeln; psp-webhook bleibt dunkel=404 und prüft HMAC/Replay strikt", async () => {
    const snap = await leseAntwort(await preisMod.preisverwaltungBehandeln(baueAnfrage("/api/preisverwaltung/snapshot"), { store }));
    expect(snap.status).toBe(200);
    expect(snap.json.buchungAktiv).toBe(false);
    expect(snap.json.snapshot.buchungAktiv).toBe(false);
    expect(snap.text).not.toContain("Sondervertrag Alpha Exklusiv");

    /* PSP-Webhook ohne Schalter -> 404 */
    expect((await pspMod.pspWebhookBehandeln(baueAnfrage("/api/psp-webhook", { methode: "POST", rumpf: {} }))).status).toBe(404);

    /* PSP-Webhook mit Schalter + Testgeheimnis: falsche Signatur -> 403, Klartext-IBAN in ereignisId -> 400 ohne Leak, Replay mit anderem Payload -> 409 */
    const secret = "psp-webhook-geheimnis-nur-zum-pruefen-0123456789";
    process.env.CENTRIC_PSP_WEBHOOK_AN = "1";
    process.env.CENTRIC_PSP_WEBHOOK_GEHEIMNIS = secret;
    const ts = Math.floor(Date.parse(JETZT_ISO) / 1000);

    const falsch = await leseAntwort(await pspMod.pspWebhookBehandeln(baueAnfrage("/api/psp-webhook", {
      methode: "POST",
      rohText: JSON.stringify({ ereignisId: "evt_prod14_1", typ: "bezahlt", datum: "2026-12-20" }),
      zusatzHeader: { "x-centric-psp-zeitstempel": String(ts), "x-centric-psp-signatur": "0".repeat(64) },
    }), { jetztSek: ts }));
    expect(falsch.status).toBe(403);
    expect(falsch.text).not.toContain(secret);

    const ibanRoh = JSON.stringify({
      ereignisId: "DE89370400440532013000",
      typ: "fehlgeschlagen",
      datum: "2026-12-20",
    });
    const sigIban = createHmac("sha256", secret).update(`${ts}.${ibanRoh}`).digest("hex");
    const rIban = await leseAntwort(await pspMod.pspWebhookBehandeln(baueAnfrage("/api/psp-webhook", {
      methode: "POST",
      rohText: ibanRoh,
      zusatzHeader: { "x-centric-psp-zeitstempel": String(ts), "x-centric-psp-signatur": sigIban },
    }), { jetztSek: ts }));
    expect(rIban.status).toBe(400);
    expect(rIban.text).not.toContain("DE89370400440532013000");
    expect(rIban.text).not.toContain(secret);

    const body1 = JSON.stringify({
      ereignisId: "evt_prod14_replay",
      typ: "fehlgeschlagen",
      datum: "2026-12-20",
      betragCent: 6900,
      waehrung: "EUR",
    });
    const sig1 = createHmac("sha256", secret).update(`${ts}.${body1}`).digest("hex");
    const ok1 = await leseAntwort(await pspMod.pspWebhookBehandeln(baueAnfrage("/api/psp-webhook", {
      methode: "POST",
      rohText: body1,
      zusatzHeader: { "x-centric-psp-zeitstempel": String(ts), "x-centric-psp-signatur": sig1 },
    }), { jetztSek: ts }));
    expect([200, 202]).toContain(ok1.status);
    expect(ok1.text).not.toContain(secret);

    const body2 = JSON.stringify({
      ereignisId: "evt_prod14_replay",
      typ: "bezahlt",
      datum: "2026-12-20",
      betragCent: 6900,
      waehrung: "EUR",
    });
    const sig2 = createHmac("sha256", secret).update(`${ts}.${body2}`).digest("hex");
    const replayMismatch = await leseAntwort(await pspMod.pspWebhookBehandeln(baueAnfrage("/api/psp-webhook", {
      methode: "POST",
      rohText: body2,
      zusatzHeader: { "x-centric-psp-zeitstempel": String(ts), "x-centric-psp-signatur": sig2 },
    }), { jetztSek: ts }));
    expect(replayMismatch.status).toBe(409);
  });
});

/* ==========================================================================
   6. CSRF / Origin-Schutz (herkunftErlaubt)
   ========================================================================== */
describe("6. CSRF / Cross-Origin Abwehr auf allen zustandsändernden Endpunkten", () => {
  it("weist fremde, leere und literale 'null'-Origin-Header auf POST/PATCH-Endpunkten strikt mit 403 ab", async () => {
    const bt = await betreiberMit2faAnlegen({ name: "BT-CSRF" });
    const lt = await kundenSitzungAnlegen({ raum: RAUM_ALPHA, mandantId: MANDANT_SHARED, personId: "lt-a", rolle: "leitung", name: "LT-CSRF" });

    for (const badOrigin of ["https://angreifer.invalid", "null", "   "]) {
      expect((await rabatteMod.rabatteBehandeln(
        baueAnfrage("/api/rabatte", { methode: "POST", token: bt.token, origin: badOrigin, rumpf: {} }),
        { store, jetztIso: JETZT_ISO },
      )).status).toBe(403);

      expect((await zahlungMod.zahlungsstatusBehandeln(
        baueAnfrage("/api/zahlungsstatus", { methode: "POST", token: bt.token, origin: badOrigin, rumpf: {} }),
        { store, jetztIso: JETZT_ISO },
      )).status).toBe(403);

      expect((await preisMod.preisverwaltungBehandeln(
        baueAnfrage("/api/preisverwaltung/versionen", { methode: "POST", token: bt.token, origin: badOrigin, rumpf: {} }),
        { store },
      )).status).toBe(403);

      expect((await ezMod.default(
        baueAnfrage("/api/einrichtungszugriff/anfragen", { methode: "POST", token: bt.token, origin: badOrigin, rumpf: {} }),
      )).status).toBe(403);

      expect((await supportMod.default(
        baueAnfrage("/api/support-freigabe", { methode: "POST", token: lt.token, origin: badOrigin, rumpf: {} }),
      )).status).toBe(403);

      expect((await einladungHandler(
        baueAnfrage("/api/einladung", { methode: "POST", token: lt.token, origin: badOrigin, rumpf: {} }),
      )).status).toBe(403);

      expect((await twMod.tarifwechselBehandeln(
        baueAnfrage("/api/tarifwechsel/vormerken", { methode: "POST", token: bt.token, origin: badOrigin, rumpf: {} }),
        { store },
      )).status).toBe(403);
    }
  });
});

/* ==========================================================================
   7. Rate-Limiting (bremse) & config.lesegrenze
   ========================================================================== */
describe("7. Rate-Limiting & config.lesegrenze Durchsetzung", () => {
  it("erzwingt config.lesegrenze === true auf allen bestandslesenden Zielmodulen", () => {
    expect(preisMod.config.lesegrenze).toBe(true);
    expect(supportMod.config.lesegrenze).toBe(true);
    expect(twMod.config.lesegrenze).toBe(true);
    expect(ezMod.config.lesegrenze).toBe(true);
    expect(rabatteMod.config.lesegrenze).toBe(true);
    expect(zahlungMod.config.lesegrenze).toBe(true);
  });

  it("bremst GET /api/tarifwechsel/status über bremse('lesen') mit 429 + Retry-After", async () => {
    const bt = await betreiberMit2faAnlegen({ name: "BT-TW-RateLimit" });
    let aufrufe = 0;
    const bremseFn = async (art) => {
      aufrufe += 1;
      expect(art).toBe("lesen");
      return { frei: false, wartet: 42 };
    };
    const res = await leseAntwort(await twMod.tarifwechselBehandeln(
      baueAnfrage("/api/tarifwechsel/status", { token: bt.token }),
      { store, bremseFn },
    ));
    expect(aufrufe).toBe(1);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(42);
  });

  it("bremst auch Nicht-Upload-Endpunkte in einrichtungszugriff.mjs (429 mit Retry-After nach Erreichen des Schreiblimits)", async () => {
    const schutz = await import("../server/lib/schutz.mjs");
    const schreibLimit = schutz.GRENZEN.schreiben.versuche;
    const bt = await betreiberMit2faAnlegen({ bestand: "prod14-rl-ez-bucket", name: "BT-EZ-NonUpload-RL" });

    for (let i = 0; i < schreibLimit; i++) {
      const r = await ezMod.default(baueAnfrage("/api/einrichtungszugriff/uebergeben", {
        methode: "POST",
        token: bt.token,
        rumpf: { id: "ez-0000000000000000" },
      }));
      expect(r.status).toBe(404);
    }
    const gebremst = await ezMod.default(baueAnfrage("/api/einrichtungszugriff/uebergeben", {
      methode: "POST",
      token: bt.token,
      rumpf: { id: "ez-0000000000000000" },
    }));
    expect(gebremst.status).toBe(429);
    expect(Number(gebremst.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

/* ==========================================================================
   8. Prototype Pollution, Injektion & Path Traversal
   ========================================================================== */
describe("8. Prototype Pollution, Injektion & Path Traversal Abwehr", () => {
  it("lehnt verschachtelte __proto__ / constructor / prototype Schlüssel in supportzugriff, einrichtungszugriff, preisverwaltung, rabatte & zahlungsstatus mit 400 ab", async () => {
    const bt = await betreiberMit2faAnlegen({ name: "BT-Proto" });
    const lt = await kundenSitzungAnlegen({
      raum: RAUM_ALPHA,
      mandantId: MANDANT_SHARED,
      personId: "lt-a",
      rolle: "leitung",
      name: "LT-Proto",
      zweifaktor: true,
      mitTotp: true,
    });

    const nestedProtoPayloads = [
      '{"id":"ez-0123456789abcdef","rollen":{"__proto__":"leitung"}}',
      '{"id":"ez-0123456789abcdef","personalAenderungen":[{"key":"p1","constructor":{"prototype":{"rolle":"leitung"}}}]}',
    ];
    for (const rohText of nestedProtoPayloads) {
      const rEz = await leseAntwort(await ezMod.default(baueAnfrage("/api/einrichtungszugriff/rollen", {
        methode: "POST",
        token: bt.token,
        rohText,
      })));
      expect(rEz.status).toBe(400);
    }

    const rSup1 = await leseAntwort(await supportMod.default(baueAnfrage("/api/support-freigabe", {
      methode: "POST",
      token: lt.token,
      rohText: '{"supportfallId":"SUP-1","berechtigung":"support-team","zweck":"Test","extra":{"__proto__":{"polluted":true}}}',
    })));
    expect(rSup1.status).toBe(400);

    const rSup2 = await leseAntwort(await supportMod.default(baueAnfrage("/api/support-freigabe/widerrufen", {
      methode: "POST",
      token: lt.token,
      rohText: '{"grantId":"sg-0123456789abcdef01234567","meta":{"constructor":{"prototype":{"polluted":true}}}}',
    })));
    expect(rSup2.status).toBe(400);

    const rPreis = await leseAntwort(await preisMod.preisverwaltungBehandeln(baueAnfrage("/api/preisverwaltung/versionen/auswirkung", {
      methode: "POST",
      token: bt.token,
      rohText: '{"versionId":"2026-12-19","nested":{"__proto__":{"polluted":true}}}',
    }), { store }));
    expect(rPreis.status).toBe(400);

    const rRab = await leseAntwort(await rabatteMod.rabatteBehandeln(baueAnfrage("/api/rabatte/vorschau", {
      methode: "POST",
      token: bt.token,
      rohText: '{"mandantId":"m-shared","posten":[{"__proto__":{"polluted":true}}]}',
    }), { store, jetztIso: JETZT_ISO }));
    expect(rRab.status).toBe(400);

    const rZah = await leseAntwort(await zahlungMod.zahlungsstatusBehandeln(baueAnfrage("/api/zahlungsstatus", {
      methode: "POST",
      token: bt.token,
      rohText: '{"aktion":"anlegen","mandantId":"m-shared","positionen":[{"prototype":{"polluted":true}}]}',
    }), { store, jetztIso: JETZT_ISO }));
    expect(rZah.status).toBe(400);

    expect(({}).polluted).toBeUndefined();
  });

  it("blockiert Path-Traversal in Preisverwaltungs-Schlüsseln (422) und sanitisiert Content-Disposition + CSP bei Rechnungs-HTML", async () => {
    const bt = await betreiberMit2faAnlegen({ name: "BT-Traversal" });

    expect(() => preisLib.preisverwaltungVertragKey("../etc", "m-1")).toThrow();
    expect(() => preisLib.preisverwaltungVertragKey("raum-ok", "a:b")).toThrow();

    const rOv = await leseAntwort(await preisMod.preisverwaltungBehandeln(
      baueAnfrage("/api/preisverwaltung/overrides?raum=../geheim&mandantId=m-1", { token: bt.token }),
      { store },
    ));
    expect(rOv.status).toBe(422);

    /* Rechnungsnummer mit Pfad-/Header-Sonderzeichen wird in Content-Disposition sicher entschärft */
    const angelegt = await leseAntwort(await zahlungMod.zahlungsstatusBehandeln(baueAnfrage("/api/zahlungsstatus", {
      methode: "POST",
      token: bt.token,
      rumpf: {
        aktion: "anlegen",
        raum: RAUM_BETA,
        mandantId: MANDANT_BETA_ONLY,
        mandantName: "Beta Exklusiv GmbH",
        rechnungsNummer: "../../evil\"header;name",
        istTestrechnung: true,
        positionen: [{ text: "Basis", betragEuro: 69 }],
        zweifaktor: bt.frischerCode(),
      },
    }), { store, jetztIso: JETZT_ISO }));
    expect(angelegt.status).toBe(201);

    const htmlRes = await leseAntwort(await zahlungMod.zahlungsstatusBehandeln(
      baueAnfrage(`/api/zahlungsstatus/rechnung-html?id=${angelegt.json.rechnung.id}`, { token: bt.token }),
      { store, jetztIso: JETZT_ISO },
    ));
    expect(htmlRes.status).toBe(200);
    const cd = htmlRes.headers.get("content-disposition") || "";
    expect(cd).not.toContain(".."); // kollision-ok: Content-Disposition Pfadtraversal-Pruefung
    expect(cd).not.toContain("/"); // kollision-ok: Content-Disposition Pfadtraversal-Pruefung
    expect(cd).not.toContain(";name");
    expect(htmlRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(htmlRes.headers.get("content-security-policy")).toContain("default-src 'none'");
  });
});
