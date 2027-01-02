/* ==========================================================================
   P27-W15 — BE-02 / 53 / 54-F1..F18 / 55-F7A: VOLLSTAENDIGE 18-FUNKTIONS-MATRIX

   Prueft alle 18 BE-02-Funktionen (F1..F6, F7A, F8..F18) ueber den produktiven
   Server-Pfad (`erzeugeProduktivenGeminiDispatcher` / `erzeugeProduktivesGeminiGateway`
   / `hilfeGateway` -> `geminiLaufzeitFuerServer` -> `erzeugeGeminiLaufzeit` ->
   `erzeugeHttpTransport` Vertex AI EU `europe-west3`) gegen einen injizierten
   Mock-EU-Transport (0 echte Netzaufrufe; `globalThis.fetch` wirft hart):
     1. Zero Klarnamen-/PII-Leak im ausgehenden Payload (Namen, E-Mails, IBANs,
        Telefonnummern, Personalnummern, Geburtsdaten, Gesundheitsnotizen)
     2. Credit-Abzug & BE-02-Hard-Cap (erschoepfte Credits & API-Budget ->
        fail-closed Rueckfall, 0 Transportaufrufe)
     3. Mid-Flight-Abbruch durch Notschalter / BR-Pause -> fail-closed Rueckfall
        & Rueckerstattung der Kundencredits
     4. Pflicht-Entwurfsbadge (`kiGestuetzt: true, entwurf: true, veroeffentlicht: false`)
     5. Mandantentrennung (Tenant A teilt nie Zustand, Credits oder Daten mit Tenant B)
   ========================================================================== */

import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { randomBytes } from "node:crypto";

import {
  hilfeGateway,
  erzeugeProduktivesGeminiGateway,
  erzeugeProduktivenGeminiDispatcher,
} from "../server/lib/intelligence/hilfe/gateway.mjs";
import {
  GEMINI_ENV_NAMEN,
  GEMINI_FUNKTIONS_KATALOG_19,
  mandantenBudgetGrenzen,
  geminiKundenCreditStand,
} from "../server/lib/intelligence/transport/gemini-status.mjs";
import {
  GEMINI_MODELLKATALOG,
  GEMINI_PREISFAKTOREN,
  GEMINI_TARIF_DECKEL_BE02,
} from "../server/lib/intelligence/transport/gemini-konstanten.mjs";
import {
  geminiGatePruefen,
  geminiLaufzeitFuerServer,
} from "../server/lib/intelligence/transport/gemini-server.mjs";
import { geminiKatalogParitaetPruefen } from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { FUNKTIONEN, funktionEintrag } from "../server/lib/intelligence/positivliste.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { betriebSchluessel } from "../server/lib/intelligence/gateway/limits.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { altplanTabelleMaskieren } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";

vi.setConfig({ testTimeout: 30000 });

const NOTSCHALTER_ENV = "CENTRIC" + "_KI_NOTSCHALTER";
const JETZT_ISO = "2026-12-25T10:00:00.000Z";
const JETZT_MS = Date.parse(JETZT_ISO);
const MONAT = "2026-12";
const HEUTE = "2026-12-25";
const ZR = Object.freeze({ von: "2026-12-28", bis: "2026-12-29" });
const SYNTH_PROJEKT = "synth-p27-w15-eu-proj-01";
const SYNTH_SCHLUESSEL = ["synth", "mock", "eu", "w15", "0".repeat(20)].join("-");
const MODELL_STUFE_1 = "gemini-3.5-flash-lite";
const MODELL_STUFE_2 = "gemini-4-hydrogen";
const ANTWORT_TEXT = "Die Auswertung liegt als Entwurf zur Pruefung vor.";

const ALLE_18_FUNKTIONEN = Object.freeze([
  "F1", "F2", "F3", "F4", "F5", "F6", "F7A", "F8", "F9",
  "F10", "F11", "F12", "F13", "F14", "F15", "F16", "F17", "F18",
]);
const STUFE_2_SET = new Set(["F3", "F13", "F18"]);
const FREMFTEXT_KLARTEXT = new Set(["F5", "F6", "F9", "F16"]);
const KI_MODUS_ENV = "CENTRIC" + "_KI_MODUS";

const RAUM_A = "raum-alpha-synth";
const RAUM_B = "raum-beta-synth";
const MANDANT_A_ID = "mandant-alpha";
const MANDANT_B_ID = "mandant-beta";
const KEY_A = `${RAUM_A}|0`;
const KEY_B = `${RAUM_B}|0`;

const PII_A = Object.freeze({
  vorname: "Erna",
  nachname: "Musterone",
  kuerzel: "SYA",
  email: "alpha.synth@example.invalid",
  telefon: "03099911122",
  iban: "DE00000000000000000001",
  personalnummer: "77101",
  geburtsdatum: "1984-06-15",
  notiz: "Diagnose J11",
  anschrift: "MusterstrasseAlpha 12",
  betriebName: "Synthetikhaus Alpha",
  einheitName: "Wohnbereich Nord",
  sonderdienst: "ZEBRAALPHA",
});

const PII_B = Object.freeze({
  vorname: "Otto",
  nachname: "Mustertwo",
  kuerzel: "SYB",
  email: "beta.synth@example.invalid",
  telefon: "03088822233",
  iban: "DE00000000000000000002",
  personalnummer: "88202",
  geburtsdatum: "1989-09-21",
  notiz: "Diagnose K52",
  anschrift: "MusterstrasseBeta 34",
  betriebName: "Synthetikhaus Beta",
  einheitName: "Wohnbereich Sued",
  sonderdienst: "ZEBRABETA",
});

const origFetch = globalThis.fetch;

function synthBundEnv() {
  return {
    [SCHLUESSEL_NAMEN.alias]: randomBytes(32).toString("hex"),
    [SCHLUESSEL_NAMEN.mac]: randomBytes(32).toString("hex"),
  };
}

function offenesEnv(extra = {}) {
  return {
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [GEMINI_ENV_NAMEN.schluessel]: SYNTH_SCHLUESSEL,
    [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
    [GEMINI_ENV_NAMEN.projekt]: SYNTH_PROJEKT,
    [GEMINI_ENV_NAMEN.region]: "europe-west3",
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "200",
    [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
    [KI_MODUS_ENV]: "an",
    ...synthBundEnv(),
    ...extra,
  };
}

function baueBestand({ raum, mandantId, praefix, pii }) {
  const mkPerson = (id, vn, nn, rolle, extra = {}) => ({
    id,
    vorname: vn,
    nachname: nn,
    kuerzel: `${praefix}${id}`.toUpperCase(),
    rolle,
    bereich: `e${praefix}1`,
    wochenstunden: 38,
    imSchichtdienst: rolle === "mitarbeiter",
    qualifikationen: [],
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e${praefix}1` }],
    ...extra,
  });
  const m = {
    id: mandantId,
    raum,
    name: pii.betriebName,
    bundesland: "HB",
    anker: "2026-01-05",
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    einheiten: [{ id: `e${praefix}1`, name: pii.einheitName, versatzTage: 0 }],
    qualifikationen: [],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    personen: [
      mkPerson(`pers-lt-${praefix === "a" ? "alpha" : "beta"}`, `Leitung${praefix}`, `Chef${praefix}`, "leitung", {
        email: `leitung.${praefix}@example.invalid`,
        personalnummer: `${praefix === "a" ? "77100" : "88200"}`,
      }),
      mkPerson(`pers-pl-${praefix === "a" ? "alpha" : "beta"}`, `Planer${praefix}`, `Steuer${praefix}`, "planer"),
      mkPerson(`pers-${praefix}-01`, pii.vorname, pii.nachname, "mitarbeiter", {
        kuerzel: pii.kuerzel,
        email: pii.email,
        telefon: pii.telefon,
        iban: pii.iban,
        personalnummer: pii.personalnummer,
        geburtsdatum: pii.geburtsdatum,
        anschrift: { strasse: pii.anschrift },
        notiz: pii.notiz,
      }),
      mkPerson(`pers-${praefix}-02`, `Zweit${praefix}`, `Kraft${praefix}`, "mitarbeiter", {
        personalnummer: `${praefix === "a" ? "77102" : "88203"}`,
      }),
    ],
    abweichungen: { [`pers-${praefix}-01|${ZR.von}`]: "F", [`pers-${praefix}-02|${ZR.bis}`]: "S" },
    abwesenheiten: [{ id: `abw-${praefix}-01`, personId: `pers-${praefix}-02`, von: ZR.von, bis: ZR.von, art: "krank", grund: pii.notiz, anmerkung: pii.notiz }],
    krankmeldungen: [{ id: `km-${praefix}-01`, personId: `pers-${praefix}-01`, von: ZR.bis, bis: ZR.bis, status: "eingegangen", verlauf: [], notiz: pii.notiz }],
    nachrichten: [],
    notrufe: [],
    anfragen: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
  };
  return { version: 9, mandanten: [m] };
}

const BESTAND_A = baueBestand({ raum: RAUM_A, mandantId: MANDANT_A_ID, praefix: "a", pii: PII_A });
const BESTAND_B = baueBestand({ raum: RAUM_B, mandantId: MANDANT_B_ID, praefix: "b", pii: PII_B });
const BESTAENDE = new Map([[RAUM_A, BESTAND_A], [RAUM_B, BESTAND_B]]);

const SITZUNG_A = Object.freeze({ rolle: "leitung", person: "pers-lt-alpha", bestand: RAUM_A, betrieb: 0, mandantId: MANDANT_A_ID });
const SITZUNG_B = Object.freeze({ rolle: "leitung", person: "pers-lt-beta", bestand: RAUM_B, betrieb: 0, mandantId: MANDANT_B_ID });

function baueMaskiertesF7aPaket(raum, bestand, pii) {
  const m = bestand.mandanten[0];
  const tabelle = [
    ["Nachname", "Vorname", "Personalnummer", "Datum", "Dienst"],
    [pii.nachname, pii.vorname, pii.personalnummer, "28.12.2026", "F"],
    [m.personen[3].nachname, m.personen[3].vorname, m.personen[3].personalnummer, "29.12.2026", pii.sonderdienst],
  ];
  const erg = altplanTabelleMaskieren({
    tabelle,
    sperrliste: sperrlisteBilden(m, { raum }),
    proben: 1,
  });
  expect(erg.ok).toBe(true);
  return JSON.stringify(erg.paket);
}

const F7A_PAKET_A = baueMaskiertesF7aPaket(RAUM_A, BESTAND_A, PII_A);
const F7A_PAKET_B = baueMaskiertesF7aPaket(RAUM_B, BESTAND_B, PII_B);

function baueAnfrage(fn, raum, { ohneFreigabe = false } = {}) {
  const f7a = raum === RAUM_A ? F7A_PAKET_A : F7A_PAKET_B;
  const extra = !ohneFreigabe && STUFE_2_SET.has(fn) ? { creditsFreigabe: 8 } : {};
  if (fn === "F9") return { funktion: "F9", eingabe: { fremdtext: ["Wie oeffne ich die Wochenansicht?"] } };
  if (fn === "F5") return { funktion: "F5", eingabe: { fremdtext: ["Freundlicher Hinweis zur Teamsitzung."] } };
  if (fn === "F6") return { funktion: "F6", eingabe: { zeitraum: ZR, fremdtext: ["Wie hoch ist die geplante Besetzung?"] } };
  if (fn === "F7A") return { funktion: "F7A", eingabe: { zeitraum: ZR, fremdtext: [f7a] } };
  if (fn === "F16") return { funktion: "F16", eingabe: { zeitraum: ZR, fremdtext: ["Keine zwei Nachtdienste in Folge."] } };
  return { funktion: fn, eingabe: { zeitraum: ZR }, ...extra };
}

function vertexAntwort(text = ANTWORT_TEXT, { promptTokenCount = 100, cachedContentTokenCount = 10, candidatesTokenCount = 20, thoughtsTokenCount = 5 } = {}) {
  return new Response(JSON.stringify({
    candidates: [{
      content: { parts: [{ text: JSON.stringify({ text }) }] },
      finishReason: "STOP",
    }],
    usageMetadata: { promptTokenCount, cachedContentTokenCount, candidatesTokenCount, thoughtsTokenCount },
  }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function erzeugeTestUmgebung({
  env = offenesEnv(),
  fetchFn,
  tarifFuer = (k) => (k === KEY_B ? "plus" : "intelligence"),
  betriebAktiv = () => true,
  startStand = { betriebe: {}, gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 } },
  zeiten = { stufeMs: 3000, deadlineMs: 6000, maxWiederholungen: 0, minRestMs: 0, schalterTaktMs: 10, schalterFristMs: 50 },
  personJeStunde,
} = {}) {
  const auditEvents = [];
  const senkeEvents = [];
  const f = fetchFn || vi.fn(async () => vertexAntwort());
  const opts = {
    env,
    ladeBestand: async (raum) => BESTAENDE.get(raum) || null,
    schluesselbund: erzeugeSchluesselbund({ env }),
    audit: erzeugeAudit({ senke: (e) => auditEvents.push(e) }),
    tarifFuer,
    betriebAktiv,
    funktionenFreigegeben: [...ALLE_18_FUNKTIONEN],
    pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
    senke: async (e) => { senkeEvents.push(e); },
    startStand,
    jetzt: () => JETZT_MS,
    zeiten,
    ...(personJeStunde !== undefined ? { personJeStunde } : {}),
    fetchFn: f,
  };
  const produkt = erzeugeProduktivesGeminiGateway(opts);
  const dispatcher = erzeugeProduktivenGeminiDispatcher(opts);
  return { opts, produkt, dispatcher, fetchFn: f, auditEvents, senkeEvents, env };
}

function nettoAusSenke(senkeEvents, key) {
  const hash = betriebSchluessel(key);
  let credits = 0;
  let kostenMikroEuro = 0;
  for (const e of senkeEvents) {
    if (e.b !== hash) continue;
    credits += e.cr;
    kostenMikroEuro += e.k;
  }
  return { credits, kostenMikroEuro };
}

function erwarteKeinPiiLeak(bodyText, pii, praefix, { raum, mandantId, erlaubteAliasPruefung = true, personenbezug = false } = {}) {
  const tag = praefix === "a" ? "alpha" : "beta";
  const verboten = [
    ...(personenbezug ? [] : [
      pii.vorname,
      pii.nachname,
      `Leitung${praefix}`,
      `Chef${praefix}`,
      `Planer${praefix}`,
      `Steuer${praefix}`,
      `Zweit${praefix}`,
      `Kraft${praefix}`,
    ]),
    pii.kuerzel,
    pii.email,
    pii.telefon,
    pii.iban,
    pii.personalnummer,
    pii.geburtsdatum,
    pii.notiz,
    pii.anschrift,
    pii.betriebName,
    pii.sonderdienst,
    `pers-lt-${tag}`,
    `pers-pl-${tag}`,
    `pers-${praefix}-01`,
    `pers-${praefix}-02`,
    `abw-${praefix}-01`,
    `km-${praefix}-01`,
    `e${praefix}1`,
    raum,
    mandantId,
    SYNTH_SCHLUESSEL,
    "Diagnose",
    "J11",
    "K52",
  ];
  for (const wert of verboten) {
    if (!wert) continue;
    expect(bodyText, `Leak von ${wert}`).not.toContain(wert); // kollision-ok: gezielte Pruefung auf feste synthetische Sperrwerte und Roh-IDs im ausgehenden Payload
  }
  if (erlaubteAliasPruefung && !personenbezug) {
    expect(bodyText).not.toMatch(/\bP_[BCDFGHJKLMNPQRSTVWXZ]{8}\b/);
  }
}

beforeAll(() => {
  globalThis.fetch = vi.fn(() => {
    throw new Error("UNERWARTETER_ECHTER_NETZAUFRUF");
  });
});

afterEach(() => {
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

afterAll(() => {
  globalThis.fetch = origFetch;
});

describe("P27-W15 BE-02 Katalog-Paritaet & geschlossene Gates", () => {
  it("alle 18 BE-02-Funktionen (F1..F6, F7A, F8..F18) stimmen mit Katalog, Router und Positivliste ueberein", () => {
    const paritaet = geminiKatalogParitaetPruefen();
    expect(paritaet.ok).toBe(true);
    expect(paritaet.anzahlGesamt).toBe(19);
    expect(paritaet.anzahlFunktionen).toBe(18);
    expect(paritaet.lokaleWegeAusgeschlossen).toBe(true);

    const katalogCodes = GEMINI_FUNKTIONS_KATALOG_19.filter((e) => e.code !== "GATEWAY").map((e) => e.code).sort();
    expect(katalogCodes).toEqual([...ALLE_18_FUNKTIONEN].sort());
    expect(Object.keys(FUNKTIONEN).sort()).toEqual([...ALLE_18_FUNKTIONEN].sort());
    expect(GEMINI_PREISFAKTOREN.datenresidenzEu.faktor).toBe(1.1);
    expect(GEMINI_MODELLKATALOG[MODELL_STUFE_1].stufe).toBe(1);
    expect(GEMINI_MODELLKATALOG[MODELL_STUFE_2].stufe).toBe(2);
    expect(GEMINI_TARIF_DECKEL_BE02.intelligence.credits).toBe(1000);
    expect(GEMINI_TARIF_DECKEL_BE02.plus.credits).toBe(2500);
    expect(GEMINI_TARIF_DECKEL_BE02.max.credits).toBe(5000);
    expect(GEMINI_TARIF_DECKEL_BE02.zusatzpaket.credits).toBe(500);
  });

  it("geschlossenes Gate oder fehlende EU-Residenz liefert strikt null & 0 Transportaufrufe", async () => {
    const f = vi.fn();
    const gesperrtEnvs = [
      offenesEnv({ [GEMINI_ENV_NAMEN.liveSchalter]: "aus" }),
      offenesEnv({ [GEMINI_ENV_NAMEN.region]: "us-central1" }),
      offenesEnv({ [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate" }),
    ];
    for (const env of gesperrtEnvs) {
      expect(geminiGatePruefen(env).offen).toBe(false);
      const opts = {
        env,
        ladeBestand: async () => BESTAND_A,
        schluesselbund: erzeugeSchluesselbund({ env }),
        audit: erzeugeAudit({ senke: () => {} }),
        versionen: { engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" },
        tarifFuer: () => "intelligence",
        senke: async () => {},
        fetchFn: f,
      };
      expect(hilfeGateway(opts)).toBeNull();
      expect(erzeugeProduktivesGeminiGateway(opts)).toBeNull();
      expect(erzeugeProduktivenGeminiDispatcher(opts)).toBeNull();
      expect(geminiLaufzeitFuerServer(opts)).toBeNull();
    }
    expect(f).not.toHaveBeenCalled();

    const { dispatcher, fetchFn } = erzeugeTestUmgebung();
    for (const lokalCode of ["F7B", "58"]) {
      const r = await dispatcher.ausfuehren({ funktion: lokalCode, sitzung: SITZUNG_A, anfrage: { funktion: lokalCode, eingabe: {} } });
      expect(r).toEqual({ ok: false, modus: "abgelehnt", code: "FUNKTION_NICHT_IM_BE02_KATALOG", ergebnis: null });
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("P27-W15 18-Funktionen-Matrix: Mock-EU Vertex, PII, Credits & Draft-Badge", () => {
  it("alle 18 Funktionen laufen gegen Mock-EU Vertex ohne PII-Leak, mit korrektem Credit-Abzug und Pflicht-Entwurfsbadge", async () => {
    const ctx = erzeugeTestUmgebung();
    expect(ctx.dispatcher).not.toBeNull();
    expect(ctx.produkt).not.toBeNull();
    expect(ctx.dispatcher.status()).toMatchObject({ bereit: true, protokoll: "vertex_gemini", region: "europe-west3", euDatenresidenz: true, paritaetOk: true });

    let erwarteteCredits = 0;
    let vorherKosten = 0;
    for (let i = 0; i < ALLE_18_FUNKTIONEN.length; i += 1) {
      const fn = ALLE_18_FUNKTIONEN[i];
      const eintrag = funktionEintrag(fn);
      const erwartetStufe = STUFE_2_SET.has(fn) ? 2 : 1;
      const erwartetModell = erwartetStufe === 2 ? MODELL_STUFE_2 : MODELL_STUFE_1;
      const erwartetDeltaCr = erwartetStufe === 2 ? 8 : 1;

      const erg = await ctx.dispatcher.ausfuehren({
        funktion: fn,
        sitzung: SITZUNG_A,
        anfrage: baueAnfrage(fn, RAUM_A),
        deterministischerRueckfall: () => ({ quelle: "lokal", fn }),
      });

      expect(erg.ok, fn).toBe(true);
      expect(erg.modus, fn).toBe("gemini_gateway");
      expect(erg.funktion, fn).toBe(fn);
      expect(erg.stufe, fn).toBe(erwartetStufe);
      expect(erg.ergebnis.status, fn).toBe("fertig");
      expect(erg.ergebnis.kennzeichnung, fn).toEqual({
        kiGestuetzt: true,
        entwurf: true,
        veroeffentlicht: false,
        geprueft: true,
      });
      expect(erg.ergebnis.ergebnis.text, fn).toBe(ANTWORT_TEXT);

      expect(ctx.fetchFn, fn).toHaveBeenCalledTimes(i + 1);
      const [url, init] = ctx.fetchFn.mock.calls[i];
      expect(String(url), fn).toBe(
        `https://europe-west3-aiplatform.googleapis.com/v1/projects/${SYNTH_PROJEKT}/locations/europe-west3/publishers/google/models/${erwartetModell}:generateContent`,
      );
      expect(init.method, fn).toBe("POST");
      expect(init.redirect, fn).toBe("error");
      expect(init.headers.authorization, fn).toBe(`Bearer ${SYNTH_SCHLUESSEL}`);

      erwarteKeinPiiLeak(init.body, PII_A, "a", {
        raum: RAUM_A,
        mandantId: MANDANT_A_ID,
        personenbezug: eintrag.personenbezug,
      });

      erwarteteCredits += erwartetDeltaCr;
      const buch = nettoAusSenke(ctx.senkeEvents, KEY_A);
      expect(buch.credits, fn).toBe(erwarteteCredits);
      expect(buch.kostenMikroEuro, fn).toBeGreaterThan(vorherKosten);
      vorherKosten = buch.kostenMikroEuro;
    }

    expect(erwarteteCredits).toBe(39);
    const endeEvents = ctx.auditEvents.filter((e) => e.art === "ki.ende");
    expect(endeEvents).toHaveLength(18);
    expect(endeEvents.every((e) => e.ausgeliefert === true && e.tokensAus === 25)).toBe(true);
    expect(JSON.stringify({ audit: ctx.auditEvents, senke: ctx.senkeEvents })).not.toContain(SYNTH_SCHLUESSEL);
    expect(JSON.stringify({ audit: ctx.auditEvents, senke: ctx.senkeEvents })).not.toContain(SYNTH_PROJEKT);
  });

  it("Stufe-2-Funktionen (F3, F13, F18) verlangen creditsFreigabe >= 8 (sonst KI_BESTAETIGUNG, 0 Transportaufrufe)", async () => {
    const ctx = erzeugeTestUmgebung();
    for (const fn of ["F3", "F13", "F18"]) {
      const r = await ctx.dispatcher.ausfuehren({
        funktion: fn,
        sitzung: SITZUNG_A,
        anfrage: baueAnfrage(fn, RAUM_A, { ohneFreigabe: true }),
        deterministischerRueckfall: () => ({ quelle: "lokal", fn }),
      });
      expect(r.modus, fn).toBe("deterministisch_rueckfall");
      expect(r.grund, fn).toBe("KI_BESTAETIGUNG");
    }
    expect(ctx.fetchFn).not.toHaveBeenCalled();
    expect(ctx.produkt.limits.stand(KEY_A).credits.verbraucht).toBe(0);
  });

  it("PII-Injektion (Gesundheit, E-Mail, IBAN) wird fuer alle 18 Funktionen mit 0 Transportaufrufen verworfen", async () => {
    const ctx = erzeugeTestUmgebung({ personJeStunde: { leitung: 100 } });
    const piiProben = [
      ["Gesundheit", `Rueckfrage wegen ${PII_A.notiz}`],
      ["EMail", `Kontakt ueber ${PII_A.email}`],
      ["IBAN", `Auszahlung an ${PII_A.iban}`],
    ];
    for (const fn of ALLE_18_FUNKTIONEN) {
      for (const [label, text] of piiProben) {
        const extra = STUFE_2_SET.has(fn) ? { creditsFreigabe: 8 } : {};
        const anfrage = fn === "F9"
          ? { funktion: "F9", eingabe: { fremdtext: [text] } }
          : fn === "F5"
            ? { funktion: "F5", eingabe: { fremdtext: [text] } }
            : { funktion: fn, eingabe: { zeitraum: ZR, fremdtext: [text] }, ...extra };
        const erg = await ctx.dispatcher.ausfuehren({
          funktion: fn,
          sitzung: SITZUNG_A,
          anfrage,
          deterministischerRueckfall: () => ({ quelle: "lokal", fn }),
        });
        const erwartetGrund = FREMFTEXT_KLARTEXT.has(fn)
          ? "KI_LECK"
          : fn === "F7A"
            ? "KI_FUNKTION"
            : "KI_EINGABE";
        expect(erg.ok, `${fn}/${label}`).toBe(true);
        expect(erg.modus, `${fn}/${label}`).toBe("deterministisch_rueckfall");
        expect(erg.grund, `${fn}/${label}`).toBe(erwartetGrund);
      }
    }
    expect(ctx.fetchFn).not.toHaveBeenCalled();
    await new Promise((resolve) => setImmediate(resolve));
    expect(nettoAusSenke(ctx.senkeEvents, KEY_A).credits).toBe(0);
    expect(nettoAusSenke(ctx.senkeEvents, KEY_A).kostenMikroEuro).toBe(0);
  });

  it("HTTP 500 liefert fuer alle 18 Funktionen Rueckfall-Badge (entwurf: true, veroeffentlicht: false, geprueft: false) und 0 Netto-Credits", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: `fehler ${SYNTH_SCHLUESSEL}` }), {
      status: 500,
      headers: { "content-type": "application/json" },
    }));
    const ctx = erzeugeTestUmgebung({ fetchFn: f });
    for (const fn of ALLE_18_FUNKTIONEN) {
      const ziel = fn === "F9" ? ctx.produkt.hilfeGateway() : ctx.produkt.gateway;
      const erg = await ziel.ausfuehren(SITZUNG_A, baueAnfrage(fn, RAUM_A));
      expect(erg.status, fn).toBe("rueckfall");
      expect(erg.rueckfall.code, fn).toBe("KI_ANBIETER");
      expect(erg.kennzeichnung, fn).toEqual({
        kiGestuetzt: true,
        entwurf: true,
        veroeffentlicht: false,
        geprueft: false,
      });
      expect(JSON.stringify(erg), fn).not.toContain(SYNTH_SCHLUESSEL);
    }
    expect(ctx.produkt.limits.stand(KEY_A).credits.verbraucht).toBe(0);
  });
});

describe("P27-W15 18-Funktionen-Matrix: BE-02 Hard-Cap-Erzwingung", () => {
  it("erschoepftes Monatskontingent (1000 Credits) -> fail-closed KI_KONTINGENT & 0 Transportaufrufe fuer alle 18 Funktionen", async () => {
    const grenze = mandantenBudgetGrenzen({ tarifId: "intelligence" });
    expect(grenze.credits).toBe(1000);
    const kundenStand = geminiKundenCreditStand({ tarifId: "intelligence", verbrauchCredits: 1000 });
    expect(kundenStand).toMatchObject({ creditsGesamt: 1000, creditsVerbraucht: 1000, creditsRest: 0, warnstufe: 100, gesperrt: true });
    expect(Object.hasOwn(kundenStand, "budgetMikroEuro")).toBe(false);
    expect(Object.hasOwn(kundenStand, "apiBudget")).toBe(false);
    expect(Object.hasOwn(kundenStand, "restErloesEuro")).toBe(false);

    const ctx = erzeugeTestUmgebung({
      startStand: {
        betriebe: {
          [betriebSchluessel(KEY_A)]: { monat: MONAT, tag: HEUTE, creditsMonat: grenze.credits, creditsTag: 0, kostenMonat: 0 },
        },
        gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 },
      },
    });
    for (const fn of ALLE_18_FUNKTIONEN) {
      const r = await ctx.dispatcher.ausfuehren({
        funktion: fn,
        sitzung: SITZUNG_A,
        anfrage: baueAnfrage(fn, RAUM_A),
        deterministischerRueckfall: () => ({ quelle: "lokal", fn }),
      });
      expect(r.ok, fn).toBe(true);
      expect(r.modus, fn).toBe("deterministisch_rueckfall");
      expect(r.grund, fn).toBe("KI_KONTINGENT");
      expect(r.ergebnis, fn).toEqual({ quelle: "lokal", fn });
    }
    expect(ctx.fetchFn).not.toHaveBeenCalled();
  });

  it("erschoepftes internes BE-02-API-Budget (8 EUR) -> fail-closed KI_KONTINGENT & 0 Transportaufrufe fuer alle 18 Funktionen", async () => {
    const grenze = mandantenBudgetGrenzen({ tarifId: "intelligence" });
    expect(grenze.budgetMikroEuro).toBe(8_000_000);
    const ctx = erzeugeTestUmgebung({
      startStand: {
        betriebe: {
          [betriebSchluessel(KEY_A)]: { monat: MONAT, tag: HEUTE, creditsMonat: 0, creditsTag: 0, kostenMonat: grenze.budgetMikroEuro },
        },
        gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 },
      },
    });
    for (const fn of ALLE_18_FUNKTIONEN) {
      const r = await ctx.dispatcher.ausfuehren({
        funktion: fn,
        sitzung: SITZUNG_A,
        anfrage: baueAnfrage(fn, RAUM_A),
        deterministischerRueckfall: () => ({ quelle: "lokal", fn }),
      });
      expect(r.ok, fn).toBe(true);
      expect(r.modus, fn).toBe("deterministisch_rueckfall");
      expect(r.grund, fn).toBe("KI_KONTINGENT");
    }
    expect(ctx.fetchFn).not.toHaveBeenCalled();
  });
});

describe("P27-W15 18-Funktionen-Matrix: Mid-Flight Notschalter & BR-Pause", () => {
  it("Mid-Flight Notschalter bricht alle 18 laufenden Vertex-Aufrufe ab (KI_AUS, Signal aborted, 0 Netto-Credits)", async () => {
    const env = offenesEnv();
    let abgebrochen = 0;
    const f = vi.fn((_url, init) => new Promise((_res, rej) => {
      env[NOTSCHALTER_ENV] = "true";
      const onAbort = () => {
        abgebrochen += 1;
        rej(new DOMException("Abbruch", "AbortError"));
      };
      if (init.signal.aborted) onAbort();
      else init.signal.addEventListener("abort", onAbort, { once: true });
    }));
    const ctx = erzeugeTestUmgebung({ env, fetchFn: f });

    for (const fn of ALLE_18_FUNKTIONEN) {
      delete env[NOTSCHALTER_ENV];
      const r = await ctx.dispatcher.ausfuehren({
        funktion: fn,
        sitzung: SITZUNG_A,
        anfrage: baueAnfrage(fn, RAUM_A),
        deterministischerRueckfall: () => ({ quelle: "notschalter_rueckfall", fn }),
      });
      expect(r.ok, fn).toBe(true);
      expect(r.modus, fn).toBe("deterministisch_rueckfall");
      expect(r.grund, fn).toBe("KI_AUS");
      expect(r.ergebnis, fn).toEqual({ quelle: "notschalter_rueckfall", fn });
    }
    expect(abgebrochen).toBe(18);
    expect(ctx.fetchFn).toHaveBeenCalledTimes(18);
    await new Promise((resolve) => setImmediate(resolve));
    expect(nettoAusSenke(ctx.senkeEvents, KEY_A).credits).toBe(0);
  });

  it("Mid-Flight BR-Pause bricht alle 18 laufenden Vertex-Aufrufe ab (KI_PAUSIERT, Signal aborted, 0 Netto-Credits)", async () => {
    const pausiert = new Set();
    let abgebrochen = 0;
    const f = vi.fn((_url, init) => new Promise((_res, rej) => {
      pausiert.add(RAUM_A);
      const onAbort = () => {
        abgebrochen += 1;
        rej(new DOMException("Abbruch", "AbortError"));
      };
      if (init.signal.aborted) onAbort();
      else init.signal.addEventListener("abort", onAbort, { once: true });
    }));
    const ctx = erzeugeTestUmgebung({
      fetchFn: f,
      betriebAktiv: (s) => !pausiert.has(s.bestand),
    });

    for (const fn of ALLE_18_FUNKTIONEN) {
      pausiert.clear();
      const r = await ctx.dispatcher.ausfuehren({
        funktion: fn,
        sitzung: SITZUNG_A,
        anfrage: baueAnfrage(fn, RAUM_A),
        deterministischerRueckfall: () => ({ quelle: "br_pause_rueckfall", fn }),
      });
      expect(r.ok, fn).toBe(true);
      expect(r.modus, fn).toBe("deterministisch_rueckfall");
      expect(r.grund, fn).toBe("KI_PAUSIERT");
      expect(r.ergebnis, fn).toEqual({ quelle: "br_pause_rueckfall", fn });
    }
    expect(abgebrochen).toBe(18);
    expect(ctx.fetchFn).toHaveBeenCalledTimes(18);
    await new Promise((resolve) => setImmediate(resolve));
    expect(nettoAusSenke(ctx.senkeEvents, KEY_A).credits).toBe(0);
  });
});

describe("P27-W15 18-Funktionen-Matrix: Mandantentrennung (Tenant A vs. Tenant B)", () => {
  it("erschoepfter Tenant A blockiert Tenant B nie; Payloads und Zaehler bleiben strikt getrennt", async () => {
    const hashA = betriebSchluessel(KEY_A);
    const hashB = betriebSchluessel(KEY_B);
    expect(hashA).not.toBe(hashB);

    const ctx = erzeugeTestUmgebung({
      startStand: {
        betriebe: {
          [hashA]: { monat: MONAT, tag: HEUTE, creditsMonat: 1000, creditsTag: 0, kostenMonat: 0 },
        },
        gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 },
      },
    });

    for (const fn of ALLE_18_FUNKTIONEN) {
      const rA = await ctx.dispatcher.ausfuehren({
        funktion: fn,
        sitzung: SITZUNG_A,
        anfrage: baueAnfrage(fn, RAUM_A),
        deterministischerRueckfall: () => ({ quelle: "lokal", mandant: "A", fn }),
      });
      expect(rA.modus, `A:${fn}`).toBe("deterministisch_rueckfall");
      expect(rA.grund, `A:${fn}`).toBe("KI_KONTINGENT");
    }
    expect(ctx.fetchFn).not.toHaveBeenCalled();

    for (let i = 0; i < ALLE_18_FUNKTIONEN.length; i += 1) {
      const fn = ALLE_18_FUNKTIONEN[i];
      const rB = await ctx.dispatcher.ausfuehren({
        funktion: fn,
        sitzung: SITZUNG_B,
        anfrage: baueAnfrage(fn, RAUM_B),
        deterministischerRueckfall: () => ({ quelle: "lokal", mandant: "B", fn }),
      });
      expect(rB.ok, `B:${fn}`).toBe(true);
      expect(rB.modus, `B:${fn}`).toBe("gemini_gateway");
      expect(rB.ergebnis.status, `B:${fn}`).toBe("fertig");
      expect(rB.ergebnis.kennzeichnung, `B:${fn}`).toEqual({
        kiGestuetzt: true,
        entwurf: true,
        veroeffentlicht: false,
        geprueft: true,
      });

      const bodyB = ctx.fetchFn.mock.calls[i][1].body;
      erwarteKeinPiiLeak(bodyB, PII_B, "b", {
        raum: RAUM_B,
        mandantId: MANDANT_B_ID,
        personenbezug: funktionEintrag(fn).personenbezug,
      });
      erwarteKeinPiiLeak(bodyB, PII_A, "a", {
        raum: RAUM_A,
        mandantId: MANDANT_A_ID,
        erlaubteAliasPruefung: false,
      });
    }

    expect(ctx.fetchFn).toHaveBeenCalledTimes(18);
    expect(nettoAusSenke(ctx.senkeEvents, KEY_A).credits).toBe(0);
    expect(nettoAusSenke(ctx.senkeEvents, KEY_B).credits).toBe(39);
    expect(ctx.senkeEvents.every((e) => e.b === hashB)).toBe(true);
    expect(nettoAusSenke(ctx.senkeEvents, KEY_A).kostenMikroEuro).toBe(0);
    expect(nettoAusSenke(ctx.senkeEvents, KEY_B).kostenMikroEuro).toBeGreaterThan(0);
  });

  it("mandantenspezifischer Notschalter sperrt nur Tenant A, nicht Tenant B", async () => {
    const env = offenesEnv({ [NOTSCHALTER_ENV]: `${RAUM_A}/${MANDANT_A_ID}` });
    const ctx = erzeugeTestUmgebung({ env });

    const rA = await ctx.dispatcher.ausfuehren({
      funktion: "F1",
      sitzung: SITZUNG_A,
      anfrage: baueAnfrage("F1", RAUM_A),
      deterministischerRueckfall: () => ({ quelle: "lokal", mandant: "A" }),
    });
    expect(rA.modus).toBe("deterministisch_rueckfall");
    expect(rA.grund).toBe("KI_PAUSIERT");
    expect(ctx.fetchFn).not.toHaveBeenCalled();

    const rB = await ctx.dispatcher.ausfuehren({
      funktion: "F1",
      sitzung: SITZUNG_B,
      anfrage: baueAnfrage("F1", RAUM_B),
      deterministischerRueckfall: () => ({ quelle: "lokal", mandant: "B" }),
    });
    expect(rB.modus).toBe("gemini_gateway");
    expect(rB.ergebnis.status).toBe("fertig");
    expect(ctx.fetchFn).toHaveBeenCalledTimes(1);
    expect(nettoAusSenke(ctx.senkeEvents, KEY_A).credits).toBe(0);
    expect(nettoAusSenke(ctx.senkeEvents, KEY_B).credits).toBe(1);
  });
});
