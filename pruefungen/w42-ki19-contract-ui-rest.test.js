// zeit-ok: Session-Ablauf und aktuelle Betriebstag-Tarifprüfung gegen echte Handler-Uhr (0 Netzaufrufe)
/* ==========================================================================
   W42 — KI-19 POST-CALL CONTRACT-PARITÄT (F8, F9, F10, F13, F14, F16, F17, F7A),
   54-F12/F11 NICHT-BEWERTET-BEGRÜNDUNG (Crystal 1.5), 55-F7A KI_MODUS=aus
   & 54-F5 (E6 EN/PL/TR-Katalog ohne LLM)

   Strikt 0,00 € / 0 Netzaufrufe (`globalThis.fetch` blockiert).
   Alle synthetischen Prüfgeheimnisse per Array-Join zusammengesetzt.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { LEITSTAND_NICHT_BEWERTET, LEITSTAND_NICHT_BEWERTET_GRUENDE } from "../server/lib/leitstand-hinweise.mjs";
import { BERICHT_RANGFOLGE, AUSSAGE_VORSCHLAG } from "../server/lib/engine/erfuellungsbericht.mjs";
import { TARIF_FEHLERCODES } from "../server/lib/tarifzugriff.mjs";
import { tarifShadowZuruecksetzen } from "../server/lib/tarif-weg.mjs";
import { HILFE_ART } from "../server/lib/intelligence/hilfe/assistent.mjs";
import { nachrichtenEntwurf } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { UEBERSETZUNG_FREIGABE_HINWEIS } from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";

const hilfeSpion = vi.hoisted(() => ({ gateway: null }));
vi.mock("../server/lib/intelligence/hilfe/gateway.mjs", async (original) => {
  const actual = /** @type {any} */ (await original());
  return { ...actual, hilfeGateway: () => hilfeSpion.gateway };
});

import { LeitstandHinweise, NICHT_BEWERTET, NICHT_BEWERTET_GRUENDE } from "../src/komponenten/leitstand-hinweise.jsx";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { planvorschlagErklaerungHolen, VORSCHLAG_TEXTE } from "../src/ansichten/planer-vorschlag.jsx";
import { personalansatzVomServer, PERSONALANSATZ_SERVER_TEXTE } from "../src/ansichten/personalansatz.jsx";
import { regelUebersetzenVomServer, regelKonflikteVomServer, REGEL_SERVER_TEXTE } from "../src/komponenten/vorgaben-hilfen.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const BASIS = `http://${WIRT}`;
const AM = "2026-12-01T08:00:00.000Z";
const YM = "2026-12";
const STICHTAG = "2026-11-16";
const PFEFFER = ["pfeffer", "w42", "ki19", "nur", "pruefung", "0123456789"].join("-");
const KI_KEY_ENV = ["CENTRIC_KI", "ANBIETER_SCHLUESSEL"].join("_");
const SYNTH_KEY = ["synth", "w42", "ki19", "nicht", "prod", "0001"].join("-");

const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_TARIFDURCHSETZUNG",
  "CENTRIC_KI_NOTSCHALTER",
  "CENTRIC_KI_MODUS",
  "CENTRIC_PERSONALANSATZ_AN",
  "CENTRIC_ALTPLAN_VORSCHAU",
  "CENTRIC_HILFE_ASSISTENT",
  "CENTRIC_KI_ANBIETER_LIVE",
  KI_KEY_ENV,
  "CENTRIC_GEMINI_ENDPUNKT",
  "CENTRIC_GEMINI_PROJEKT",
  "CENTRIC_GEMINI_REGION",
  "CENTRIC_KI_AVV_DATUM",
  "CENTRIC_KI_MONATSBUDGET_GESAMT",
];

const INTEL_TARIF = {
  tarif: "enterprise",
  intelligence: {
    tarif: "intelligence",
    ab: "2020-01",
    zustimmung: { von: "Testleitung", datum: "2020-01-01" },
  },
};

const BASIS_TARIF = {
  tarif: "basis",
};

const kiAn = (fnIds = ["F5", "F7A", "F8", "F9", "F10", "F12", "F13", "F14", "F16", "F17"]) => ({
  betrieb: { an: true, am: AM, vonRolle: "leitung" },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  funktionen: Object.fromEntries(fnIds.map((f) => [f, { an: true, am: AM, vonRolle: "leitung" }])),
});

const KONFLIKT_VORGABEN = [
  {
    id: "z-min-n", name: "MinN", status: "aktiv", regelart: "zaehlregel",
    parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "mindestens", grenze: 10 },
    geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" },
  },
  {
    id: "z-max-n", name: "MaxN", status: "aktiv", regelart: "zaehlregel",
    parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 4 },
    geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" },
  },
];

const kat = (name, extra) => ({ kategorie: name, rang: BERICHT_RANGFOLGE.indexOf(name), ...extra });
const np = (name, status, extra = {}) => kat(name, { umfang: "vorschlag", bestandGeprueft: false, geprueft: 12, verletzt: 0, status, ...extra });

function baueBericht(offen = 2) {
  const voll = 20 - offen;
  return {
    ok: true,
    ym: YM,
    startwert: 1,
    massgeblich: { kategorie: "besetzung", status: "offen" },
    erstesProblem: { kategorie: "besetzung", status: "offen" },
    zusammenfassung: {
      eigeneEinteilungen: 12,
      stellen: { gesamt: 20, voll, offen, bedarfOffen: 0 },
      konflikte: { gesamt: offen, gelistet: offen, abgeschnitten: false, mitWegen: 0, wegeUnvollstaendig: 0, ursacheUnvollstaendig: 0 },
    },
    kategorien: [
      np("gesetz", "erfuellt", { aussage: AUSSAGE_VORSCHLAG }),
      kat("qualifikation", { stellen: 2, offen: 0, status: "erfuellt" }),
      kat("besetzung", { stellen: 20, voll, offen, bedarf: 20, fehlt: offen, bedarfOffen: 0, status: "offen" }),
      np("muss", "erfuellt", { vorgaben: 2, aussage: AUSSAGE_VORSCHLAG }),
      np("soll", "erfuellt", { verletzt: 0, vorgaben: 1, aussage: AUSSAGE_VORSCHLAG }),
      kat("verteilung", { nachgelagert: true, status: "erfuellt", erfuellt: 1, verletzt: 0, nichtBewertbar: 0, vorgaben: [] }),
      kat("wunsch", { status: "erfuellt", vorgaben: [] }),
    ],
    konflikte: Array.from({ length: offen }, (_, i) => ({
      datum: `${YM}-0${i + 1}`,
      dienstId: "F",
      art: "besetzung",
      fehlt: 1,
      qualFehlt: false,
      fehlendeQualifikationen: [],
      ursache: "direktMoeglich",
      regeln: [],
      wegeStatus: "keine",
      wege: [],
    })),
  };
}

function baueBetrieb(id, extra = {}) {
  const einheiten = [
    { id: "e1", name: "Station Nord", versatzTage: 0, bedarf: { F: { mo_do: 2, fr: 2, sa: 2, so: 2 } } },
    { id: "e2", name: "Station Ost", versatzTage: 2, bedarf: { F: { mo_do: 2, fr: 2, sa: 2, so: 2 } } },
  ];
  const mitarbeiter = einheiten.flatMap((e, ei) => Array.from({ length: 6 }, (_, i) => ({
    id: `${e.id}p${i}`,
    personalnummer: String(9000 + ei * 10 + i),
    vorname: `Vor${ei}${i}`,
    nachname: `Nach${ei}${i}`,
    rolle: "mitarbeiter",
    bereich: e.id,
    status: "aktiv",
    eintritt: "2020-01-01",
    wochenstunden: 38,
    imSchichtdienst: true,
    qualifikationen: [],
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e.id }],
  })));
  return {
    id,
    name: `Haus ${id}`,
    status: "aktiv",
    bundesland: "HB",
    tarif: "enterprise",
    preisversion: "2026-12-24",
    preisgestaltung: structuredClone(INTEL_TARIF),
    anker: "2026-01-05",
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    einheiten,
    standorte: [],
    qualifikationen: [],
    dienstarten: [
      { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    personen: [
      { id: "lt", personalnummer: "8001", vorname: "Leit", nachname: "Kraft", rolle: "leitung", bereich: "ALLE", status: "aktiv", eintritt: "2020-01-01", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "pl", personalnummer: "8002", vorname: "Plan", nachname: "Kraft", rolle: "planer", bereich: "ALLE", status: "aktiv", eintritt: "2020-01-01", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ...mitarbeiter,
    ],
    vorgaben: structuredClone(KONFLIKT_VORGABEN),
    abweichungen: {},
    abwesenheiten: [],
    anfragen: [],
    nachrichten: [],
    erfassung: {},
    einstempeln: {},
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      kiSteuerung: kiAn(),
    },
    ...extra,
  };
}

function liveGateMockEnvSetzen() {
  process.env.CENTRIC_KI_ANBIETER_LIVE = "ja";
  process.env[KI_KEY_ENV] = SYNTH_KEY;
  process.env.CENTRIC_GEMINI_ENDPUNKT = "vertex_gemini";
  process.env.CENTRIC_GEMINI_PROJEKT = "centric-w42-synth";
  process.env.CENTRIC_GEMINI_REGION = "europe-west3";
  process.env.CENTRIC_KI_AVV_DATUM = "2026-12-01";
  process.env.CENTRIC_KI_MONATSBUDGET_GESAMT = "100";
}

function liveGateMockEnvLeeren() {
  for (const k of [
    "CENTRIC_KI_ANBIETER_LIVE",
    KI_KEY_ENV,
    "CENTRIC_GEMINI_ENDPUNKT",
    "CENTRIC_GEMINI_PROJEKT",
    "CENTRIC_GEMINI_REGION",
    "CENTRIC_KI_AVV_DATUM",
    "CENTRIC_KI_MONATSBUDGET_GESAMT",
  ]) {
    delete process.env[k];
  }
}

describe("54-F12 / 54-F11 · NICHT_BEWERTET_GRUENDE UI-Parität & Crystal-1.5-Hygiene", () => {
  afterEach(() => { auswertungSchalterSetzen(null); });

  it("hält NICHT_BEWERTET_GRUENDE in 1:1-Parität zu server/lib/leitstand-hinweise.mjs", () => {
    expect(NICHT_BEWERTET_GRUENDE).toEqual(LEITSTAND_NICHT_BEWERTET_GRUENDE);
    for (const key of [...LEITSTAND_NICHT_BEWERTET.F11, ...LEITSTAND_NICHT_BEWERTET.F12]) {
      expect(typeof NICHT_BEWERTET[key], key).toBe("string");
      expect(NICHT_BEWERTET_GRUENDE[key], key).toBe(LEITSTAND_NICHT_BEWERTET_GRUENDE[key]);
    }
  });

  it("rendert Begründungen für F12/F11 barrierefrei in <details>, ignoriert Prototyp-Schlüssel und wahrt Crystal-1.5-Tokens", () => {
    auswertungSchalterSetzen({ leitstandHinweise: true });
    const sitz = { rolle: "leitung", person: { id: "lt", rolle: "leitung" } };

    const f12Html = renderToStaticMarkup(h(LeitstandHinweise, {
      sitz,
      start: {
        ok: true,
        art: "abschluss",
        ym: "2026-11",
        punkte: [{ id: "tausch_offen|2026-11", satz: "1 Tausch ist noch nicht bestätigt." }],
        nichtBewertet: ["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung", "toString"],
      },
    }));
    expect(f12Html).toContain("Nicht bewertet: Zuschlagszuordnung, Abweichung zum Vormonat, fehlende Zeiterfassung, toString.");
    expect(f12Html).toContain('data-nicht-bewertet-gruende');
    expect(f12Html).toContain("Begründung zu nicht bewerteten Prüffeldern");
    expect(f12Html).toContain(LEITSTAND_NICHT_BEWERTET_GRUENDE.zuschlagszuordnung);
    expect(f12Html).toContain(LEITSTAND_NICHT_BEWERTET_GRUENDE.vormonatsabweichung);
    expect(f12Html).toContain(LEITSTAND_NICHT_BEWERTET_GRUENDE.fehlende_zeiterfassung);
    expect(f12Html).not.toContain("function toString()");

    const f4Html = renderToStaticMarkup(h(LeitstandHinweise, {
      sitz,
      start: { ok: true, art: "briefing", von: "2026-12-10", bis: "2026-12-16", punkte: [], nichtBewertet: [] },
    }));
    expect(f4Html).not.toContain("data-nicht-bewertet-gruende");

    const css = readFileSync(path.join(WURZEL, "src/crystal15/leitstand-nachtlauf.css"), "utf8");
    const jsx = readFileSync(path.join(WURZEL, "src/komponenten/leitstand-hinweise.jsx"), "utf8");
    expect(css).toContain(".c15-nl-gruende-summary:focus-visible");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
    expect(jsx).not.toMatch(/style\s*=\s*\{/);
  });
});

describe("W42 · Post-Call-Vertragsparität (402 KI_KONTINGENT & 403 Tarif), 55-F7A KI_MODUS=aus & 54-F5 E6", () => {
  const origEnv = {};
  let wurzel, getStore, B, sitzungAnlegen;
  let f13Mod, f10Mod, f8Mod, f16Mod, altplanMod, hilfeMod;
  let tokenLt;
  let nr = 0;

  const store = () => getStore({ name: "centric", consistency: "strong" });
  const schreiben = (m) => B.bestandSchreiben(store(), "w42-raum", { version: 9, mandanten: [m] }, { durch: "W42Pruefung" });
  const mutiereMandant = async (fn) => {
    const g = await B.bestandLesenStreng(store(), "w42-raum");
    const m = structuredClone(g.bestand.mandanten[0]);
    fn(m);
    await schreiben(m);
  };

  async function sende(handler, pfad, { methode = "POST", rumpf, token = tokenLt } = {}) {
    nr += 1;
    const headers = {
      host: WIRT,
      origin: BASIS,
      "x-forwarded-for": `10.42.${Math.floor(nr / 200)}.${(nr % 200) + 1}`,
    };
    if (methode !== "GET") headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    const req = new Request(`${BASIS}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    });
    const res = await handler(req);
    const text = await res.text();
    let daten = null;
    try { daten = JSON.parse(text); } catch { daten = text; }
    return { status: res.status, daten, text };
  }

  function mockDispatcher(text, vorAntwort = null) {
    return {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => {
        if (vorAntwort) await vorAntwort();
        return {
          ok: true,
          modus: "gemini_gateway",
          ergebnis: {
            status: "fertig",
            ergebnis: { text },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          },
        };
      }),
    };
  }

  beforeAll(async () => {
    for (const k of ENV_KEYS) origEnv[k] = process.env[k];
    vi.stubGlobal("fetch", async () => { throw new Error("Netzaufruf in W42 gesperrt"); });
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w42-ki19-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = PFEFFER;
    process.env.CENTRIC_PERSONALANSATZ_AN = "true";
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";

    ({ getStore } = await import("../server/lib/ablage.mjs"));
    B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    const schutz = await import("../server/lib/schutz.mjs");
    for (const k of ["gutachten", "personalansatz", "schichtmodellanalyse", "regelerklaerer", "altplanvorschau", "hilfe"]) {
      if (schutz.GRENZEN[k]) schutz.GRENZEN[k] = { ...schutz.GRENZEN[k], versuche: 10_000 };
    }

    f13Mod = await import("../server/funktionen/planvorschlag-erklaerung.mjs");
    f10Mod = await import("../server/funktionen/personalansatz.mjs");
    f8Mod = await import("../server/funktionen/schichtmodell-analyse.mjs");
    f16Mod = await import("../server/funktionen/regel-erklaerer.mjs");
    altplanMod = await import("../server/funktionen/altplan.mjs");
    hilfeMod = await import("../server/funktionen/hilfe.mjs");

    await schreiben(baueBetrieb("m-w42"));
    tokenLt = (await sitzungAnlegen({
      bestand: "w42-raum",
      name: "Leitung W42",
      rolle: "leitung",
      person: "lt",
      betrieb: 0,
      mandantId: "m-w42",
      einheit: null,
      zweifaktor: true,
    }, 3_600_000)).token;
  }, 60_000);

  afterEach(async () => {
    hilfeSpion.gateway = null;
    vi.restoreAllMocks();
    vi.stubGlobal("fetch", async () => { throw new Error("Netzaufruf in W42 gesperrt"); });
    liveGateMockEnvLeeren();
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    delete process.env.CENTRIC_KI_NOTSCHALTER;
    delete process.env.CENTRIC_HILFE_ASSISTENT;
    process.env.CENTRIC_KI_MODUS = "an";
    process.env.CENTRIC_PERSONALANSATZ_AN = "true";
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    tarifShadowZuruecksetzen();
    await schreiben(baueBetrieb("m-w42"));
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    for (const k of ENV_KEYS) {
      if (origEnv[k] === undefined) delete process.env[k];
      else process.env[k] = origEnv[k];
    }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("54-F13: liefert Post-Call 402 KI_KONTINGENT (credits_erschoepft) und 403 Tarif samt UI-Abbildung", async () => {
    const bericht = baueBericht(2);
    const okDisp = mockDispatcher("Offene Konflikte: 2.");
    const rOk = await sende((req) => f13Mod.planvorschlagErklaerungBehandeln(req, true, { dispatcher: okDisp }), "/api/planvorschlag-erklaerung", {
      rumpf: { bericht, creditsFreigabe: 8 },
    });
    expect(rOk.status).toBe(200);
    expect(rOk.daten.zusammenfassung).toMatchObject({ verfuegbar: true, quelle: "gemini" });

    const creditDisp = mockDispatcher("Offene Konflikte: 2.", () => mutiereMandant((m) => {
      m.intelligenceBuchung = { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 1000 };
    }));
    const r402 = await sende((req) => f13Mod.planvorschlagErklaerungBehandeln(req, true, { dispatcher: creditDisp }), "/api/planvorschlag-erklaerung", {
      rumpf: { bericht, creditsFreigabe: 8 },
    });
    expect(r402.status).toBe(402);
    expect(r402.daten).toEqual({
      ok: false,
      code: "KI_KONTINGENT",
      fehler: "Das monatliche Credit-Kontingent ist ausgeschöpft.",
      kiStatus: "credits_erschoepft",
      hinweisCode: "credits_erschoepft",
    });
    const ui402 = await planvorschlagErklaerungHolen({ bericht }, async () => r402, { creditsFreigabe: 8 });
    expect(ui402).toEqual({ ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungKontingent });

    await schreiben(baueBetrieb("m-w42"));
    const tarifDisp = mockDispatcher("Offene Konflikte: 2.", async () => {
      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      await mutiereMandant((m) => { m.tarif = "basis"; m.preisgestaltung = structuredClone(BASIS_TARIF); });
    });
    const r403 = await sende((req) => f13Mod.planvorschlagErklaerungBehandeln(req, true, { dispatcher: tarifDisp }), "/api/planvorschlag-erklaerung", {
      rumpf: { bericht, creditsFreigabe: 8 },
    });
    expect(r403.status).toBe(403);
    expect(r403.daten.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    const ui403 = await planvorschlagErklaerungHolen({ bericht }, async () => r403, { creditsFreigabe: 8 });
    expect(ui403).toEqual({ ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungVerboten });
  });

  it("54-F10 & 54-F14: liefert Post-Call 402 KI_KONTINGENT und 403 Tarif samt UI-Abbildung", async () => {
    const okDisp = mockDispatcher("Bedarf und Besetzung im Zeitraum sind geprueft.");
    const rOk = await sende((req) => f10Mod.personalansatzBehandeln(req, true, { dispatcher: okDisp }), "/api/personalansatz", {
      rumpf: { funktion: "F10", tage: 14 },
    });
    expect(rOk.status).toBe(200);
    expect(rOk.daten.zusammenfassung).toMatchObject({ verfuegbar: true, quelle: "gemini" });

    const creditDisp = mockDispatcher("Bedarf und Besetzung im Zeitraum sind geprueft.", () => mutiereMandant((m) => {
      m.intelligenceBuchung = { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 1000 };
    }));
    const r402 = await sende((req) => f10Mod.personalansatzBehandeln(req, true, { dispatcher: creditDisp }), "/api/personalansatz", {
      rumpf: { funktion: "F14", tage: 14, parameter: { personalansatz: 1 } },
    });
    expect(r402.status).toBe(402);
    expect(r402.daten).toMatchObject({ code: "KI_KONTINGENT", kiStatus: "credits_erschoepft", hinweisCode: "credits_erschoepft" });
    expect((await personalansatzVomServer({ funktion: "F14" }, async () => r402)).meldung).toBe(PERSONALANSATZ_SERVER_TEXTE.kontingent);

    await schreiben(baueBetrieb("m-w42"));
    const tarifDisp = mockDispatcher("Bedarf und Besetzung im Zeitraum sind geprueft.", () => mutiereMandant((m) => {
      m.tarif = "pro";
      m.preisgestaltung = { tarif: "pro" };
    }));
    const r403 = await sende((req) => f10Mod.personalansatzBehandeln(req, true, { dispatcher: tarifDisp }), "/api/personalansatz", {
      rumpf: { funktion: "F10", tage: 14 },
    });
    expect(r403.status).toBe(403);
    expect(r403.daten.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    expect((await personalansatzVomServer({ funktion: "F10" }, async () => r403)).meldung).toBe(PERSONALANSATZ_SERVER_TEXTE.verboten);
  });

  it("54-F8, 54-F16 & 54-F17: liefert Post-Call 402 KI_KONTINGENT und 403 Tarif bei erhaltener Notschalter-404-Sperre", async () => {
    liveGateMockEnvSetzen();

    const f8Credit = mockDispatcher("Hinweis ohne fremde Daten.", () => mutiereMandant((m) => {
      m.intelligenceBuchung = { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 1000 };
    }));
    const r8Credit = await sende((req) => f8Mod.schichtmodellAnalyseBehandeln(req, { dispatcher: f8Credit }), "/api/schichtmodell-analyse", {
      rumpf: { stichtag: STICHTAG },
    });
    expect(r8Credit.status).toBe(402);
    expect(r8Credit.daten).toMatchObject({ code: "KI_KONTINGENT", kiStatus: "credits_erschoepft" });

    await schreiben(baueBetrieb("m-w42"));
    const f8Tarif = mockDispatcher("Hinweis ohne fremde Daten.", () => mutiereMandant((m) => {
      m.tarif = "pro";
      m.preisgestaltung = { tarif: "pro" };
    }));
    const r8Tarif = await sende((req) => f8Mod.schichtmodellAnalyseBehandeln(req, { dispatcher: f8Tarif }), "/api/schichtmodell-analyse", {
      rumpf: { stichtag: STICHTAG },
    });
    expect(r8Tarif.status).toBe(403);
    expect(r8Tarif.daten.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);

    await schreiben(baueBetrieb("m-w42"));
    const f16Credit = mockDispatcher("Hinweis ohne fremde Daten.", () => mutiereMandant((m) => {
      m.intelligenceBuchung = { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 1000 };
    }));
    const r16Credit = await sende((req) => f16Mod.regelErklaererBehandeln(req, { dispatcher: f16Credit }), "/api/regel-uebersetzen", {
      rumpf: { satz: "Nach Nachtdienst kein Frühdienst" },
    });
    expect(r16Credit.status).toBe(402);
    expect(r16Credit.daten).toMatchObject({ code: "KI_KONTINGENT", hinweisCode: "credits_erschoepft" });
    expect((await regelUebersetzenVomServer("Nach Nachtdienst kein Frühdienst", "r-1", async () => r16Credit)).meldung)
      .toBe(REGEL_SERVER_TEXTE.kontingent);

    await schreiben(baueBetrieb("m-w42"));
    const f17Tarif = mockDispatcher("Hinweis ohne fremde Daten.", async () => {
      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      await mutiereMandant((m) => { m.tarif = "basis"; m.preisgestaltung = structuredClone(BASIS_TARIF); });
    });
    const r17Tarif = await sende((req) => f16Mod.regelErklaererBehandeln(req, { dispatcher: f17Tarif }), "/api/regel-konflikte", {
      rumpf: {},
    });
    expect(r17Tarif.status).toBe(403);
    expect(r17Tarif.daten.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    expect((await regelKonflikteVomServer(async () => r17Tarif)).meldung).toBe(REGEL_SERVER_TEXTE.verboten);
  });

  it("55-F7A: läuft bei KI_MODUS=aus & abgeschalteter kiSteuerung rein deterministisch und schützt den KI-Pfad Post-Call mit 402/403", async () => {
    const tabelle = [["Personalnummer", "Datum", "Dienst"], ["9000", "28.12.2026", "F"]];

    process.env.CENTRIC_KI_MODUS = "aus";
    await mutiereMandant((m) => { m.einstellungen.kiSteuerung = { betrieb: { an: false, am: AM, vonRolle: "leitung" } }; });
    const rDet = await sende((req) => altplanMod.altplanBehandeln(req), "/api/altplan-vorschau", { rumpf: { tabelle } });
    expect(rDet.status).toBe(200);
    expect(rDet.daten.status).toBe("ok");
    expect(rDet.daten.vorschau.zusammenfassung.verfuegbar).toBe(false);

    process.env.CENTRIC_KI_MODUS = "an";
    await schreiben(baueBetrieb("m-w42"));
    const creditDisp = mockDispatcher("Die maskierte Tabelle ist geprueft.", () => mutiereMandant((m) => {
      m.intelligenceBuchung = { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 1000 };
    }));
    const r402 = await sende((req) => altplanMod.altplanBehandeln(req, { dispatcher: creditDisp }), "/api/altplan-vorschau", { rumpf: { tabelle } });
    expect(r402.status).toBe(402);
    expect(r402.daten).toMatchObject({ code: "KI_KONTINGENT", kiStatus: "credits_erschoepft", hinweisCode: "credits_erschoepft" });

    await schreiben(baueBetrieb("m-w42"));
    const tarifDisp = mockDispatcher("Die maskierte Tabelle ist geprueft.", async () => {
      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      await mutiereMandant((m) => { m.tarif = "basis"; m.preisgestaltung = structuredClone(BASIS_TARIF); });
    });
    const r403 = await sende((req) => altplanMod.altplanBehandeln(req, { dispatcher: tarifDisp }), "/api/altplan-vorschau", { rumpf: { tabelle } });
    expect(r403.status).toBe(403);
    expect(r403.daten.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
  });

  it("54-F9 & 54-F5 (E6): Hilfe-Status/Post-Call-Tarif-Degradierung & deterministischer EN/PL/TR-Festkatalog ohne LLM", async () => {
    process.env.CENTRIC_HILFE_ASSISTENT = "an";
    hilfeSpion.gateway = {
      ausfuehren: async () => {
        process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
        await mutiereMandant((m) => { m.tarif = "basis"; m.preisgestaltung = structuredClone(BASIS_TARIF); });
        return {
          status: "fertig",
          ergebnis: { text: "Darf nach Tarifentzug nicht ausgeliefert werden." },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        };
      },
    };

    await mutiereMandant((m) => {
      m.intelligenceBuchung = { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 1000 };
    });
    const stLeer = await sende(hilfeMod.default, "/api/hilfe/status", { methode: "GET" });
    expect(stLeer.status).toBe(200);
    expect(stLeer.daten).toEqual({ modus: "an", modell: false, art: HILFE_ART });

    await schreiben(baueBetrieb("m-w42"));
    const stOk = await sende(hilfeMod.default, "/api/hilfe/status", { methode: "GET" });
    expect(stOk.status).toBe(200);
    expect(stOk.daten).toEqual({ modus: "an", modell: true, art: HILFE_ART });

    const frDeg = await sende(hilfeMod.default, "/api/hilfe/frage", { rumpf: { frage: "Wie kann ich ein- und ausstempeln?" } });
    expect(frDeg.status).toBe(200);
    expect(frDeg.daten.passagen.length).toBeGreaterThan(0);
    expect(frDeg.daten.modell).toEqual({ status: "nicht_verfuegbar", text: "nicht verfügbar" });
    expect(frDeg.text).not.toContain("Darf nach Tarifentzug nicht ausgeliefert werden.");

    const bestandF5 = { version: 9, mandanten: [baueBetrieb("m-f5")] };
    for (const sprache of ["en", "pl", "tr"]) {
      const rF5 = await nachrichtenEntwurf({
        sitzung: { bestand: "w42-raum", betrieb: 0, mandantId: "m-f5", rolle: "leitung", person: "lt" },
        anfrage: { vorlage: "dienstplan_veroeffentlicht", monat: "2026-12", sprache },
        heute: "2026-11-20",
        ladeBestand: async () => bestandF5,
        schalter: { prozess: () => "aus", laufzeit: () => "aus" },
        funktionenFreigegeben: ["F5"],
        dispatcher: null,
      });
      expect(rF5.status, sprache).toBe("ok");
      expect(rF5.sprache, sprache).toBe(sprache);
      expect(rF5.modell, sprache).toEqual({ status: "nicht_verfuegbar", text: "nicht verfügbar" });
      expect(rF5.uebersetzung, sprache).toEqual({
        status: "vorformuliert",
        geprueft: true,
        muttersprachlichFreigegeben: false,
        hinweis: UEBERSETZUNG_FREIGABE_HINWEIS,
      });
    }
  });
});
