/* ==========================================================================
   PROD-01 — KI 54-F13 (Planvorschlag Variantenvergleich / Vorgaben je Monat)
   & 54-F18 (Plan-Gutachten Synthese, Prüfbelege, EU-KI-VO & Gemini Developer API W112-B)

   Strikt ohne echtes Netz, ohne echte Schlüssel, ohne PII, feste Uhr:
     1. Router STARTSTUFE (F13=2, F18=2), Qualitätsprofil (Gemini Neon / Carbon)
        & 19-Funktions-Katalog-Parität.
     2. 54-F13: serverseitige Erfüllung je Vorgabe/Monat (inkl. mehr-monatlich &
        Kleingruppenschutz), Variantenvergleich (ausgewogen/wunschnah/stabil,
        Rangfolge, „nicht-bewertbar“ != 0, keine Prozente/Scores/PII),
        `variantenVergleichText`, `planvorschlagKennzahlenGeprueft`, P-10-Sperren.
     3. 54-F13 LLM-Transport via W112-B `gemini_generate`: F13-/E-17-Gate (`PLANERTEXT_AN=true`,
        explizites `planertextFreigegeben=false` sperrt fail-closed mit 0 Aufrufen), explizite Test-Freigabe mit Neon/Carbon,
        `store: false`, `x-goog-api-key`, `kostenfenster`, Stufe-2 `creditsFreigabe >= 8`,
        RBAC/Demo/BR-Pause/Notschalter & P-10-Gegenrechnung.
     4. 54-F18: strukturierte Plan-Gutachten-Synthese, verifizierbare Prüfbelege (`belege`),
        EU-KI-VO-Transparenz (`GUTACHTEN_TRANSPARENZ`), 0 PII, 0 Rechtsgrundlagen-Begriffe,
        deterministische Parität mit/ohne Dispatcher, `gutachtenKennzahlenGeprueft` & P-10.
     5. 54-F18 End-to-End mit W112-B `gemini_generate`: `store: false`, `kostenfenster`-429
        ohne Netz, Neon (Stufe 2) -> Carbon (Stufe 3) Eskalation bei P-10-Verstoß,
        `thoughtsTokenCount`-Abrechnung, Free-Pilot-Kompatibilität, `CENTRIC_KI_ANBIETER_LIVE=aus`
        bleibt strikt geschlossen (0 HTTP), EU-KI-VO-Sperrwörter (`rechtssicher`, `Score`).
     6. Prozess-Kontext (`hilfe/gateway.mjs`): W112-B Env-Signatur (Projekt-Obergrenze &
        10-Minuten-Kostenfenster), F13/F18 in `erzeugeProzessFaktenUndGegenrechnung`.
     7. Client-UI-Hooks (`GutachtenText`, `gutachtenHolen`, `gutachtenLaden`):
        Prüfbelege, EU-KI-VO-Transparenzhinweis, HTML-Escaping, `creditsFreigabe`-Durchreichung.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { STARTSTUFE, startstufe, stufenKette } from "../server/lib/intelligence/gateway/router.mjs";
import { GEMINI_MODELLKATALOG_QUALITAET, geminiRegistryAusKatalog } from "../server/lib/intelligence/transport/gemini-katalog.mjs";
import { GEMINI_ENV_NAMEN, GEMINI_FUNKTIONS_KATALOG_19 } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { geminiKatalogParitaetPruefen, erzeugeProduktivenGeminiDispatcher } from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { geminiDeveloperApiBereitschaft } from "../server/lib/intelligence/konfig/developer-api.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { BERICHT_RANGFOLGE, AUSSAGE_VORSCHLAG } from "../server/lib/engine/erfuellungsbericht.mjs";
import { PLANERTEXT_AN, vorschlagText, variantenVergleichText } from "../server/lib/planer-erklaerung.mjs";
import {
  F13_TRANSPARENZ,
  F13_VARIANTEN_SCHLUESSEL,
  planvorschlagVorgabenJeMonat,
  planvorschlagVorgabenUeberMonate,
  planvorschlagVariantenVergleich,
  planvorschlagKennzahlenGeprueft,
  planvorschlagTextZulaessig,
  planvorschlagGegenrechnung,
  planvorschlagMitDispatcher,
} from "../server/lib/intelligence/funktionen/planvorschlag-fakten.mjs";
import {
  GUTACHTEN_HINWEIS,
  GUTACHTEN_TRANSPARENZ,
  F13_SPEZIFIKATION,
  F18_SPEZIFIKATION,
  gutachtenText,
  gutachtenTextZulaessig,
  gutachtenKennzahlenGeprueft,
  gutachtenFaktenquelle,
  gutachtenGegenrechnung,
  begutachten,
} from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import { erzeugeProzessFaktenUndGegenrechnung, mitAufrufFaktenKontext } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { GutachtenText, gutachtenHolen, GUTACHTEN_UI } from "../src/ansichten/intelligence/Gutachten.jsx";

const WURZEL = path.resolve(import.meta.dirname, "..");
const FESTE_ZEIT_MS = Date.parse("2026-12-26T10:00:00.000Z");
const HEUTE = "2026-12-26";
const YM = "2099-03";
const YM_NEXT = "2099-04";
const TAG = "2099-03-04";
const VORTAG = "2099-03-03";
const AM = "2026-12-01T08:00:00.000Z";
const TEST_KEY = ["synth", "prod01", "nur", "lokal", "0123456789abcdef"].join("-");
const TEST_ALIAS_HEX = Array.from({ length: 32 }, (_, i) => ((i * 7 + 3) % 256).toString(16).padStart(2, "0")).join("");
const TEST_MAC_HEX = Array.from({ length: 32 }, (_, i) => ((i * 11 + 5) % 256).toString(16).padStart(2, "0")).join("");
const SCHALTER_AN = Object.freeze({ prozess: () => "an", laufzeit: () => "an" });

const w112QualitaetEnv = (extra = {}) => ({
  [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
  [GEMINI_ENV_NAMEN.schluessel]: TEST_KEY,
  [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
  [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-24",
  [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "70",
  [GEMINI_ENV_NAMEN.profil]: "qualitaet",
  [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
  [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "111.06",
  [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "41.06",
  [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "5",
  [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "70",
  [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "2.5",
  [SCHLUESSEL_NAMEN.alias]: TEST_ALIAS_HEX,
  [SCHLUESSEL_NAMEN.mac]: TEST_MAC_HEX,
  ...extra,
});

const geminiOkAntwort = (text, usage = { promptTokenCount: 800, candidatesTokenCount: 150, thoughtsTokenCount: 250 }) => ({
  status: 200,
  headers: new Headers({ "content-type": "application/json" }),
  text: async () => JSON.stringify({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ text }) }] } }],
    usageMetadata: usage,
  }),
});

const md = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
const synthPerson = (id, rolle = "mitarbeiter") => ({
  id,
  vorname: `Vorname${id}`,
  nachname: `Nachname${id}`,
  rolle,
  bereich: "e1",
  wochenstunden: 38,
  imSchichtdienst: rolle === "mitarbeiter",
  eintritt: "2020-01-01",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

function synthBetrieb(id = "m-prod01", extra = {}) {
  return {
    id,
    name: `Pilotbetrieb ${id}`,
    bundesland: "HB",
    einheiten: [{ id: "e1", name: "Station Nord", bedarf: { F: md(2), S: md(1) } }],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30, mindest: md(2) },
      { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", pause: 30, mindest: md(1) },
    ],
    qualifikationen: [],
    personen: [
      synthPerson("lt", "leitung"),
      synthPerson("pl", "planer"),
      synthPerson("br", "betriebsrat"),
      synthPerson("ma1", "mitarbeiter"),
      synthPerson("ma2", "mitarbeiter"),
      synthPerson("ma3", "mitarbeiter"),
      synthPerson("ma4", "mitarbeiter"),
      synthPerson("ma5", "mitarbeiter"),
    ],
    zyklus: { tage: ["F", "F", "S", "-", "-"] },
    anker: HEUTE,
    abweichungen: {
      [`ma1|${VORTAG}`]: "S",
      [`ma1|${TAG}`]: "F", // Ruhezeitkonflikt: S (bis 22:00) -> F (ab 06:00) = 8h < 11h
      [`ma2|${TAG}`]: "F",
    },
    abwesenheiten: [],
    einspruenge: [],
    anfragen: [],
    nachrichten: [],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      kiSteuerung: {
        betrieb: { an: true, am: AM, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
        funktionen: {
          F13: { an: true, am: AM, vonRolle: "leitung" },
          F18: { an: true, am: AM, vonRolle: "leitung" },
        },
      },
    },
    ...extra,
  };
}

const kat = (name, extra) => ({ kategorie: name, rang: BERICHT_RANGFOLGE.indexOf(name), ...extra });
const np = (name, status, extra = {}) => kat(name, { umfang: "vorschlag", bestandGeprueft: false, geprueft: 12, verletzt: 0, status, ...extra });

function baueBericht(opt = {}) {
  const ym = opt.ym || YM;
  const offen = opt.offen ?? 2;
  const voll = 20 - offen;
  const vtVerletzt = opt.vtVerletzt ?? 1;
  const wuNichtErfuellt = opt.wuNichtErfuellt ?? 2;
  const klein = opt.kleineGruppe === true;
  return {
    ok: true,
    ym,
    startwert: 1,
    massgeblich: { kategorie: offen ? "besetzung" : "soll", status: offen ? "offen" : "erfuellt" },
    erstesProblem: offen ? { kategorie: "besetzung", status: "offen" } : null,
    zusammenfassung: {
      eigeneEinteilungen: opt.eigeneEinteilungen ?? 12,
      stellen: { gesamt: 20, voll, offen, bedarfOffen: 0 },
      konflikte: { gesamt: offen, gelistet: offen, abgeschnitten: false, mitWegen: 0, wegeUnvollstaendig: 0, ursacheUnvollstaendig: 0 },
      ...(opt.nichtImPlan ? { vorgabenNichtImPlan: opt.nichtImPlan } : {}),
    },
    kategorien: [
      np("gesetz", "erfuellt", { aussage: AUSSAGE_VORSCHLAG }),
      kat("qualifikation", { stellen: 2, offen: 0, status: "erfuellt" }),
      kat("besetzung", { stellen: 20, voll, offen, bedarf: 20, fehlt: offen, bedarfOffen: 0, status: offen ? "offen" : "erfuellt" }),
      np("muss", "erfuellt", { vorgaben: 2, aussage: AUSSAGE_VORSCHLAG }),
      np("soll", opt.sollStatus || "erfuellt", { verletzt: opt.sollVerletzt ?? 0, vorgaben: 1, ...(opt.sollStatus ? {} : { aussage: AUSSAGE_VORSCHLAG }) }),
      kat("verteilung", {
        nachgelagert: true,
        status: vtVerletzt ? "verletzt" : "erfuellt",
        erfuellt: vtVerletzt ? 0 : 1,
        verletzt: vtVerletzt,
        nichtBewertbar: 0,
        vorgaben: [{
          vorgabeId: "vt-nacht",
          staerke: "soll",
          status: vtVerletzt ? "verletzt" : "erfuellt",
          kleineGruppe: klein,
          spannweite: klein ? null : (vtVerletzt ? 4 : 1),
          maxAbweichung: 2,
          ueberschreitung: klein ? null : (vtVerletzt ? 2 : 0),
          personen: klein ? 2 : 6,
        }],
      }),
      kat("wunsch", {
        status: wuNichtErfuellt ? "verletzt" : "erfuellt",
        vorgaben: [{
          vorgabeId: "wu-we",
          staerke: "wunsch",
          status: wuNichtErfuellt ? "verletzt" : "erfuellt",
          kleineGruppe: klein,
          erfuellt: klein ? null : 5,
          nichtErfuellt: klein ? null : wuNichtErfuellt,
          unbekannt: klein ? null : 0,
          personen: klein ? 2 : 6,
        }],
      }),
    ],
    konflikte: Array.from({ length: offen }, (_, i) => ({
      datum: `${ym}-0${i + 1}`,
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

let fetchGuard;
beforeEach(() => {
  fetchGuard = vi.fn(() => {
    throw new Error("Unerlaubter echter globalThis.fetch-Aufruf in prod01-ki-f13-f18!");
  });
  vi.stubGlobal("fetch", fetchGuard);
});
afterEach(() => {
  expect(fetchGuard).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("PROD-01 §1: Router STARTSTUFE, Qualitäts-Routing (Neon/Carbon) & Katalog-Parität", () => {
  it("routet F13 und F18 auf Stufe 2 -> Gemini Neon (Eskalation Stufe 3 -> Gemini Carbon)", () => {
    expect(STARTSTUFE.F13).toBe(2);
    expect(STARTSTUFE.F18).toBe(2);
    expect(startstufe("F13")).toBe(2);
    expect(startstufe("F18")).toBe(2);
    expect(stufenKette("F13", 3)).toEqual([2, 3]);
    expect(stufenKette("F18", 3)).toEqual([2, 3]);
    expect(geminiKatalogParitaetPruefen().ok).toBe(true);

    const reg = geminiRegistryAusKatalog({ katalog: GEMINI_MODELLKATALOG_QUALITAET });
    expect(reg.modellFuer(startstufe("F13"))).toBe("gemini-4-neon");
    expect(reg.modellFuer(startstufe("F18"))).toBe("gemini-4-neon");
    expect(reg.modellFuer(3)).toBe("gemini-4-carbon");

    const f13Kat = GEMINI_FUNKTIONS_KATALOG_19.find((e) => e.id === "54-F13");
    const f18Kat = GEMINI_FUNKTIONS_KATALOG_19.find((e) => e.id === "54-F18");
    expect(f13Kat?.stufe).toBe(2);
    expect(f18Kat?.stufe).toBe(2);
    expect(F13_SPEZIFIKATION.rechtlichGeprueft).toBe(false);
    expect(F18_SPEZIFIKATION.rechtlichGeprueft).toBe(false);
  });

  it("hält CENTRIC_KI_ANBIETER_LIVE=aus in der W112-B-Bereitschaftsprüfung fail-closed geschlossen", () => {
    const bereit = geminiDeveloperApiBereitschaft(
      w112QualitaetEnv({ [GEMINI_ENV_NAMEN.liveSchalter]: "aus" }),
      () => FESTE_ZEIT_MS,
    );
    expect(bereit.bereit).toBe(false);
    expect(bereit.gateOffen).toBe(false);
    expect(bereit.modelle).toEqual({
      stufe1: "gemini-3.5-flash-lite",
      stufe2: "gemini-4-neon",
      stufe3: "gemini-4-carbon",
    });
    expect(bereit.eskalationsModell).toBe("gemini-4-carbon");
    expect(bereit.pruefpunkte.find((p) => p.id === "LIVE_SCHALTER")?.status).toBe("BLOCKED");
    expect(bereit.pruefpunkte.find((p) => p.id === "ANWENDUNG_STORE_FALSE")?.status).toBe("NOT_APPLICABLE");
    expect(bereit.pruefpunkte.find((p) => p.id === "KLARNAMEN_GESUNDHEITSSCHUTZ")?.status).toBe("PASS");
  });
});

describe("PROD-01 §2: 54-F13 Vorgabenerfüllung je Monat & Variantenvergleich (deterministisch)", () => {
  it("berechnet Erfüllung je Vorgabe/Monat & mehr-monatliche Aggregation mit Kleingruppenschutz und ohne PII/Prozente", () => {
    const b1 = baueBericht({
      ym: YM,
      nichtImPlan: [{ vorgabeId: "vg-alt", regelart: "sonder", staerke: "soll", grund: "nicht_im_plan" }],
    });
    const m1 = planvorschlagVorgabenJeMonat(b1, { ym: YM });
    expect(m1.verfuegbar).toBe(true);
    expect(m1.ym).toBe(YM);
    expect(m1.zaehler).toEqual({ erfuellt: 0, verletzt: 2, offen: 0, nichtBewertbar: 1, nichtImPlan: 1 });
    expect(m1.vorgaben.map((v) => [v.kategorie, v.vorgabeId, v.status])).toEqual([
      ["verteilung", "vt-nacht", "verletzt"],
      ["wunsch", "wu-we", "verletzt"],
      ["nicht-im-plan", "vg-alt", "nicht-bewertbar"],
    ]);
    expect(m1.kategorieSummen.map((k) => k.kategorie)).toEqual([...BERICHT_RANGFOLGE]);
    expect(m1.kategorieSummen.every((k) => k.rechtlichGeprueft === false)).toBe(true);

    // Kleingruppenschutz unterdrückt Spannweite & Wunschtag-Zahlen
    const bKlein = baueBericht({ ym: YM_NEXT, kleineGruppe: true });
    const mKlein = planvorschlagVorgabenJeMonat(bKlein);
    expect(mKlein.vorgaben[0]).toMatchObject({ kategorie: "verteilung", kleineGruppe: true, spannweite: null, ueberschreitung: null });
    expect(mKlein.vorgaben[1]).toMatchObject({ kategorie: "wunsch", kleineGruppe: true, erfuellt: null, nichtErfuellt: null, unbekannt: null });

    // Falsche Monate / ungültige Berichte fail-closed
    expect(planvorschlagVorgabenJeMonat(b1, { ym: YM_NEXT })).toMatchObject({ verfuegbar: false, grund: "anderer_monat" });
    expect(planvorschlagVorgabenJeMonat({ ok: false })).toMatchObject({ verfuegbar: false, grund: "bericht_ungueltig" });

    // Mehrmonats-Aggregation sortiert aufsteigend und zählt ungültige ehrlich
    const agg = planvorschlagVorgabenUeberMonate([bKlein, { ok: false }, b1]);
    expect(agg.monate.map((x) => x.ym)).toEqual([YM, YM_NEXT]);
    expect(agg.gesamt).toMatchObject({ monateVerfuegbar: 2, monateNichtVerfuegbar: 1, verletzt: 4, nichtImPlan: 1 });
  });

  it("vergleicht Varianten (ausgewogen, wunschnah, stabil) streng in Rangfolge ohne Scores/Prozente; „nicht-bewertbar“ != 0", () => {
    expect(F13_VARIANTEN_SCHLUESSEL).toEqual(["ausgewogen", "wunschnah", "stabil"]);
    const basis = baueBericht({ offen: 2, vtVerletzt: 1, wuNichtErfuellt: 3 });
    const wunschnah = baueBericht({ offen: 2, vtVerletzt: 1, wuNichtErfuellt: 0 });
    const stabil = baueBericht({ offen: 1, vtVerletzt: 0, wuNichtErfuellt: 4, sollStatus: "nicht-bewertbar" });

    const vg = planvorschlagVariantenVergleich(basis, [
      { schluessel: "wunschnah", bericht: wunschnah },
      { schluessel: "stabil", bericht: stabil },
    ]);
    expect(vg.vergleichbar).toBe(true);
    expect(vg.verfuegbarAnzahl).toBe(3);
    expect(vg.autoUebernahme).toBe(false);
    expect(vg.rechtlichGeprueft).toBe(false);

    const bes = vg.unterschiede.find((u) => u.feld === "besetzungOffen");
    expect(bes).toMatchObject({ status: "unterschied", kleinsterWert: 1, groessterWert: 2, niedrigsteVarianten: ["stabil"] });
    const wu = vg.unterschiede.find((u) => u.feld === "wunschNichtErfuellt");
    expect(wu).toMatchObject({ status: "unterschied", kleinsterWert: 0, groessterWert: 4, niedrigsteVarianten: ["wunschnah"] });
    const soll = vg.unterschiede.find((u) => u.feld === "sollVerletzt");
    expect(soll).toMatchObject({ status: "nicht-vergleichbar", kleinsterWert: null });
    expect(vg.abwaegung.some((a) => a.feld === "besetzungOffen")).toBe(true);
    expect(vg.abwaegung.some((a) => a.feld === "wunschNichtErfuellt")).toBe(true);

    const saetze = variantenVergleichText(basis, [
      { schluessel: "wunschnah", bericht: wunschnah },
      { schluessel: "stabil", bericht: stabil },
    ]);
    expect(saetze.length).toBeGreaterThanOrEqual(4);
    expect(saetze[0]).toContain("rechtlich nicht geprüft");
    expect(saetze.at(-1)).toContain("Bestätigung");
    expect(saetze.join(" ")).not.toMatch(/%|Prozent|Score|Punktzahl/i);
    expect(vorschlagText(basis).some((s) => s.includes("rechtlich nicht geprüft"))).toBe(true);
  });
});

describe("PROD-01 §3: 54-F13 LLM-Transport (W112-B gemini_generate, E-17-Gate, Neon/Carbon & P-10)", () => {
  it("öffnet PLANERTEXT_AN=true deterministisch und respektiert planertextFreigegeben=false fail-closed (0 Dispatcher-Aufrufe)", async () => {
    expect(PLANERTEXT_AN).toBe(true);
    expect(F13_TRANSPARENZ.planertextGateOffen).toBe(true);
    const spyDispatcher = { status: vi.fn(() => ({ bereit: true })), ausfuehren: vi.fn() };
    const basis = baueBericht();
    const res = await planvorschlagMitDispatcher({
      sitzung: { rolle: "leitung", person: "lt", bestand: "raum-f13", betrieb: 0 },
      bericht: basis,
      varianten: [{ schluessel: "stabil", bericht: baueBericht({ offen: 1 }) }],
      freigegeben: true,
      planertextFreigegeben: false,
      dispatcher: spyDispatcher,
      creditsFreigabe: 8,
    });
    expect(res.ok).toBe(true);
    expect(res.e17Gesperrt).toBe(true);
    expect(res.zusammenfassung).toBeNull();
    expect(res.vorgabenMonat.verfuegbar).toBe(true);
    expect(res.variantenVergleich.vergleichbar).toBe(true);
    expect(spyDispatcher.ausfuehren).not.toHaveBeenCalled();

    const detRes = await planvorschlagMitDispatcher({
      sitzung: { rolle: "leitung", person: "lt", bestand: "raum-f13", betrieb: 0 },
      bericht: basis,
      varianten: [{ schluessel: "stabil", bericht: baueBericht({ offen: 1 }) }],
      freigegeben: true,
      dispatcher: null,
    });
    expect(detRes.ok).toBe(true);
    expect(detRes.e17Gesperrt).toBe(false);
    expect(detRes.zusammenfassung).toBeNull();
    expect(detRes.vorgabenMonat.verfuegbar).toBe(true);
    expect(detRes.variantenVergleich.vergleichbar).toBe(true);
  });

  it("verdrahtet F13 bei expliziter Test-Freigabe über W112-B gemini_generate (Neon, store:false, creditsFreigabe>=8, P-10)", async () => {
    const m = synthBetrieb("m-f13-w112");
    const basis = baueBericht({ offen: 2, vtVerletzt: 1 });
    const stabil = baueBericht({ offen: 1, vtVerletzt: 0 });
    const sitzung = { rolle: "leitung", person: "lt", bestand: "raum-f13", betrieb: 0 };
    const httpCalls = [];
    const fetchFn = async (url, init) => {
      httpCalls.push({ url: String(url), headers: init.headers, body: JSON.parse(String(init.body)) });
      return geminiOkAntwort("Anzahl der Varianten im Vergleich: 2. Neue Einteilungen: 12. Offene Konflikte: 2.");
    };

    const { faktenquelle, gegenrechnung } = erzeugeProzessFaktenUndGegenrechnung();
    const dispatcher = erzeugeProduktivenGeminiDispatcher({
      env: w112QualitaetEnv(),
      jetzt: () => FESTE_ZEIT_MS,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      schluesselbund: erzeugeSchluesselbund({ env: w112QualitaetEnv() }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
      tarifFuer: () => "intelligence",
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F13", "F18"],
      schalter: SCHALTER_AN,
      faktenquelle,
      gegenrechnung,
      pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: "2026-12-26", credits: 0, kostenTag: 0 } },
      fetchFn,
    });
    expect(dispatcher).not.toBeNull();

    // Ohne creditsFreigabe (>= 8 Pflicht bei Stufe 2): fail-closed, 0 Netzaufrufe
    const ohneCr = await mitAufrufFaktenKontext(
      { sicht: m, heute: HEUTE, imTarif: true, planvorschlag: { bericht: basis, varianten: [{ schluessel: "stabil", bericht: stabil }] } },
      () => planvorschlagMitDispatcher({
        sitzung,
        bericht: basis,
        varianten: [{ schluessel: "stabil", bericht: stabil }],
        freigegeben: true,
        planertextFreigegeben: true,
        kiSteuerung: m.einstellungen.kiSteuerung,
        dispatcher,
        rohMandant: m,
      }),
    );
    expect(ohneCr.zusammenfassung).toBeNull();
    expect(httpCalls).toHaveLength(0);

    // Mit creditsFreigabe: 8 -> routet auf gemini-4-neon, sendet store:false, 0 PII
    const mitCr = await mitAufrufFaktenKontext(
      { sicht: m, heute: HEUTE, imTarif: true, planvorschlag: { bericht: basis, varianten: [{ schluessel: "stabil", bericht: stabil }] } },
      () => planvorschlagMitDispatcher({
        sitzung,
        bericht: basis,
        varianten: [{ schluessel: "stabil", bericht: stabil }],
        freigegeben: true,
        planertextFreigegeben: true,
        kiSteuerung: m.einstellungen.kiSteuerung,
        dispatcher,
        rohMandant: m,
        creditsFreigabe: 8,
      }),
    );
    expect(mitCr.e17Gesperrt).toBe(false);
    expect(mitCr.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: "Anzahl der Varianten im Vergleich: 2. Neue Einteilungen: 12. Offene Konflikte: 2.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    expect(httpCalls).toHaveLength(1);
    expect(httpCalls[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent");
    expect(httpCalls[0].headers["x-goog-api-key"]).toBe(TEST_KEY);
    expect(Object.hasOwn(httpCalls[0].body, "store")).toBe(false);
    expect(httpCalls[0].body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
    const contentsStr = JSON.stringify(httpCalls[0].body.contents);
    // F13 ist laut positivliste.mjs personenbezug: true (KN-1 Klarnamen-ID-Pfad ohne Roh-IDs, Aliase, Gesundheitsdaten oder Schlüssel).
    expect(contentsStr).not.toMatch(/"ma1"|"ma2"/);
    expect(contentsStr).not.toMatch(/\bP_[BCDFGHJKLMNPQRSTVWXZ]{8}\b/);
    expect(contentsStr).not.toMatch(/krank|diagnose|grippe|mutterschutz|schwerbehinder/i);
    expect(JSON.stringify(httpCalls[0].body)).not.toContain(TEST_KEY);

    // RBAC (Betriebsrat), Demo-Sitzung & Notschalter: 0 weitere Netzaufrufe
    const vor = httpCalls.length;
    for (const extra of [
      { sitzung: { ...sitzung, rolle: "betriebsrat" } },
      { sitzung: { ...sitzung, demo: true } },
      { notschalter: true },
    ]) {
      const r = await planvorschlagMitDispatcher({
        sitzung,
        bericht: basis,
        freigegeben: true,
        planertextFreigegeben: true,
        dispatcher,
        rohMandant: m,
        creditsFreigabe: 8,
        ...extra,
      });
      expect(r.zusammenfassung).toBeNull();
    }
    expect(httpCalls).toHaveLength(vor);
  });

  it("sperrt Prozente, Scores und erfundene Zahlen in F13 P-10-Gegenrechnung fail-closed", () => {
    const basis = baueBericht({ offen: 2 });
    const fakten = planvorschlagKennzahlenGeprueft(basis);
    expect(Array.isArray(fakten) && fakten.length > 0).toBe(true);
    const paket = { funktion: "F13", zeitraum: { von: `${YM}-01`, bis: `${YM}-31` }, fakten };

    expect(planvorschlagTextZulaessig("Der Entwurf erreicht 95% Gesamtnote.")).toBe(false);
    expect(planvorschlagTextZulaessig("Score der Variante liegt bei 2.")).toBe(false);
    expect(planvorschlagTextZulaessig("Der Plan ist rechtssicher.")).toBe(false);
    expect(planvorschlagTextZulaessig("Der Plan ist rechts\u034fsicher.")).toBe(false);
    expect(planvorschlagTextZulaessig("Deckung pro\u034fzent.")).toBe(false);
    expect(planvorschlagTextZulaessig("Der Plan ist rechts\u0307sicher.")).toBe(false);
    expect(planvorschlagTextZulaessig("Guter Plan.\u0007")).toBe(false);
    expect(planvorschlagTextZulaessig("Guter\u0000Plan.")).toBe(false);
    expect(planvorschlagTextZulaessig("Überblick für den Plan ist sachlich.")).toBe(true);
    expect(planvorschlagGegenrechnung({ ausgabe: { text: "Es gibt 2 offene Konflikte." }, paket }).ok).toBe(true);
    expect(planvorschlagGegenrechnung({ ausgabe: { text: "Es gibt 999 offene Konflikte." }, paket }).ok).toBe(false);
    expect(planvorschlagGegenrechnung({ ausgabe: { text: "2 Prozent offen." }, paket }).ok).toBe(false);
  });
});

describe("PROD-01 §4: 54-F18 Plan-Gutachten Synthese, Prüfbelege, EU-KI-VO & W112-B Transport", () => {
  it("liefert strukturierte Synthese, verifizierbare Prüfbelege und EU-KI-VO-Transparenz ohne PII und ohne Rechtsgrundlagen", async () => {
    const m = synthBetrieb("m-f18-syn");
    const sitzung = { rolle: "leitung", person: "lt", bestand: "raum-f18", betrieb: 0 };
    const rOhne = await begutachten({
      sitzung,
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      freigegeben: true,
    });

    expect(rOhne.funktion).toBe("F18");
    expect(rOhne.hinweis).toBe(GUTACHTEN_HINWEIS);
    expect(rOhne.transparenz).toEqual(GUTACHTEN_TRANSPARENZ);
    expect(Array.isArray(rOhne.belege) && rOhne.belege.length >= 2).toBe(true);
    expect(rOhne.belege.some((b) => b.id === "beleg-besetzung" && b.bereich === "besetzung")).toBe(true);
    expect(rOhne.belege.some((b) => b.bereich === "konflikt" && b.anzahl >= 1)).toBe(true);
    expect(rOhne.belege.some((b) => b.id === "beleg-probe" && b.bereich === "belastbarkeit")).toBe(true);
    expect(rOhne.synthese).toMatchObject({
      lage: "konflikte",
      konfliktGruppenAnzahl: rOhne.konflikte.length,
    });
    expect(rOhne.synthese.schwerpunkte.length).toBeGreaterThan(0);
    for (const sp of rOhne.synthese.schwerpunkte) {
      expect(rOhne.belege.some((b) => b.id === sp.belegId), sp.belegId).toBe(true);
    }

    // Strikte Datenschutz- und Rechtsgrundlagen-Prüfung (identisch zu intelligence-gutachten.test.js G6)
    const roh = JSON.stringify(rOhne);
    expect(roh).not.toMatch(/Vorname|Nachname|ma1|ma2|§|ArbZG|BUrlG|MuSchG|JArbSchG|SGB|BetrVG|Gesetz|gesetzlich|Tarif/i);

    // Leerer Monat liefert leere Belege & Synthese `lage: "leer"`
    const leer = gutachtenText({ ...m, abweichungen: {}, zyklus: { tage: [] } }, YM);
    expect(leer.leer).toBe(true);
    expect(leer.belege).toEqual([]);
    expect(leer.synthese.lage).toBe("leer");
  });

  it("eskaliert F18 über W112-B gemini_generate von Gemini Neon (Stufe 2) auf Gemini Carbon (Stufe 3) bei P-10-Verstoß & hält Kostenfenster ein", async () => {
    const m = synthBetrieb("m-f18-esc");
    const sitzung = { rolle: "leitung", person: "lt", bestand: "raum-f18", betrieb: 0 };
    const faktenF18 = gutachtenKennzahlenGeprueft(m, YM, HEUTE);
    expect(Array.isArray(faktenF18) && faktenF18.length > 0).toBe(true);
    const befundeGesamt = faktenF18.find((f) => f.ref === "gutachten.befunde_gesamt")?.wert ?? 0;

    const aufrufe = [];
    const fetchFn = async (url, init) => {
      const urlStr = String(url);
      aufrufe.push({ url: urlStr, headers: init.headers, body: JSON.parse(String(init.body)) });
      // Versuch 1 (Stufe 2, Gemini Neon): gibt unzulässige Rechtsgarantie zurück -> Prüfer P-10 lehnt ab -> Eskalation auf Stufe 3 (Carbon)!
      if (aufrufe.length === 1) {
        return geminiOkAntwort("Der Plan ist rechtssicher und fehlerfrei.", { promptTokenCount: 900, candidatesTokenCount: 100, thoughtsTokenCount: 200 });
      }
      // Versuch 2 (Stufe 3, Gemini Carbon): liefert faktentreuen Entwurf mit gegengerechneter Zahl
      return geminiOkAntwort(`Die Zahl der Befunde im Monat beträgt ${befundeGesamt}.`, { promptTokenCount: 1000, candidatesTokenCount: 120, thoughtsTokenCount: 380 });
    };

    const { faktenquelle, gegenrechnung } = erzeugeProzessFaktenUndGegenrechnung();
    const dispatcher = erzeugeProduktivenGeminiDispatcher({
      env: w112QualitaetEnv(),
      jetzt: () => FESTE_ZEIT_MS,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      schluesselbund: erzeugeSchluesselbund({ env: w112QualitaetEnv() }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
      tarifFuer: () => "max",
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F18"],
      schalter: SCHALTER_AN,
      faktenquelle,
      gegenrechnung,
      pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: "2026-12-26", credits: 0, kostenTag: 0 } },
      fetchFn,
    });
    expect(dispatcher).not.toBeNull();

    // Ohne creditsFreigabe (Stufe 2 = 8 Cr, G23): fail-closed KI_BESTAETIGUNG, 0 HTTP-Aufrufe
    const ohneFreigabe = await mitAufrufFaktenKontext({ sicht: m, heute: HEUTE, imTarif: true }, () => begutachten({
      sitzung,
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      freigegeben: true,
      dispatcher,
    }));
    expect(ohneFreigabe.zusammenfassung).toBeUndefined();
    expect(aufrufe).toHaveLength(0);

    // creditsFreigabe: 40 erlaubt Eskalation von Stufe 2 (8 Cr, Neon) auf Stufe 3 (40 Cr, Carbon)
    const res = await mitAufrufFaktenKontext({ sicht: m, heute: HEUTE, imTarif: true }, () => begutachten({
      sitzung,
      anfrage: { ym: YM, creditsFreigabe: 40 },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      freigegeben: true,
      dispatcher,
    }));

    expect(aufrufe).toHaveLength(2);
    expect(aufrufe[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent");
    expect(aufrufe[1].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-4-carbon:generateContent");
    for (const a of aufrufe) {
      expect(a.headers["x-goog-api-key"]).toBe(TEST_KEY);
      expect(Object.hasOwn(a.body, "store")).toBe(false);
      expect(JSON.stringify(a.body)).not.toMatch(/Vorname|Nachname/);
    }
    expect(res.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: `Die Zahl der Befunde im Monat beträgt ${befundeGesamt}.`,
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    // Deterministische Parität: ohne `zusammenfassung` identisch zum Lauf ohne Dispatcher
    const ohne = await begutachten({
      sitzung,
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      freigegeben: true,
    });
    const { zusammenfassung: _z, ...kernMit } = res;
    expect(kernMit).toEqual(ohne);
  });

  it("blockiert F18 bei CENTRIC_KI_ANBIETER_LIVE=aus, zu engem Kostenfenster und EU-KI-VO-Sperrwörtern fail-closed", async () => {
    const m = synthBetrieb("m-f18-guard");
    const sitzung = { rolle: "leitung", person: "lt", bestand: "raum-f18", betrieb: 0 };

    // 1. Live-Schalter aus -> Dispatcher strikt null
    const dispAus = erzeugeProduktivenGeminiDispatcher({
      env: w112QualitaetEnv({ [GEMINI_ENV_NAMEN.liveSchalter]: "aus" }),
      jetzt: () => FESTE_ZEIT_MS,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      schluesselbund: erzeugeSchluesselbund({ env: w112QualitaetEnv() }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
      tarifFuer: () => "intelligence",
      betriebAktiv: () => true,
      schalter: SCHALTER_AN,
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: "2026-12-26", credits: 0, kostenTag: 0 } },
    });
    expect(dispAus).toBeNull();

    // 2. Zu kleines 10-Minuten-Kostenfenster -> 0 HTTP-Aufrufe, deterministischer Kern bleibt erhalten
    const fetchSpy = vi.fn();
    const dispEng = erzeugeProduktivenGeminiDispatcher({
      env: w112QualitaetEnv({ [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "0.01" }),
      jetzt: () => FESTE_ZEIT_MS,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      schluesselbund: erzeugeSchluesselbund({ env: w112QualitaetEnv() }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
      tarifFuer: () => "intelligence",
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F18"],
      schalter: SCHALTER_AN,
      pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: "2026-12-26", credits: 0, kostenTag: 0 } },
      fetchFn: fetchSpy,
    });
    const rEng = await begutachten({
      sitzung,
      anfrage: { ym: YM, creditsFreigabe: 8 },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      freigegeben: true,
      dispatcher: dispEng,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(rEng.zusammenfassung).toBeUndefined();
    expect(rEng.belege.length).toBeGreaterThan(0);

    // 3. EU-KI-VO-Sperrwörter im Entwurfstext werden auch direkt in begutachten() & gutachtenGegenrechnung() verworfen
    expect(gutachtenTextZulaessig("Dieser Plan hat Score 90 und ist rechtssicher.")).toBe(false);
    expect(gutachtenTextZulaessig("Der s\u034fcore ist unauffällig.")).toBe(false);
    expect(gutachtenTextZulaessig("Eine Rang\u034fliste fehlt.")).toBe(false);
    expect(gutachtenTextZulaessig("Eine Rang\u0307liste fehlt.")).toBe(false);
    expect(gutachtenTextZulaessig("Sachliches Gutachten.\u0007")).toBe(false);
    expect(gutachtenTextZulaessig("Überblick für das Gutachten ist sachlich.")).toBe(true);
    const badDisp = {
      status: () => ({ bereit: true }),
      ausfuehren: async () => ({
        ok: true,
        modus: "gemini_gateway",
        ergebnis: {
          status: "fertig",
          ergebnis: { text: "Der Plan ist rechtssicher." },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      }),
    };
    const rBad = await begutachten({
      sitzung,
      anfrage: { ym: YM, creditsFreigabe: 8 },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      freigegeben: true,
      dispatcher: badDisp,
    });
    expect(rBad.zusammenfassung).toBeUndefined();

    // 4. P-10-Gegenrechnung prüft manipulierte gutachten.*-Fakten fail-closed
    const gr = rechenkernGegenrechnungErzeugen({ sichtFuer: () => m, heute: HEUTE });
    const echteFakten = gutachtenFaktenquelle(HEUTE)({ funktion: "F18", sicht: m, zeitraum: { von: `${YM}-01`, bis: `${YM}-31` } });
    expect(gr({ ausgabe: { text: "Entwurf." }, paket: { funktion: "F18", zeitraum: { von: `${YM}-01`, bis: `${YM}-31` }, fakten: echteFakten } }).ok).toBe(true);
    const gefaelscht = echteFakten.map((f, i) => (i === 0 ? { ...f, wert: f.wert + 77 } : f));
    expect(gr({ ausgabe: { text: "Entwurf." }, paket: { funktion: "F18", zeitraum: { von: `${YM}-01`, bis: `${YM}-31` }, fakten: gefaelscht } }).ok).toBe(false);
    expect(gutachtenGegenrechnung({ ausgabe: { text: "Punktzahl 5" }, paket: { funktion: "F18", fakten: [] } }).ok).toBe(false);
  });
});

describe("PROD-01 §5: Client-UI-Hooks (GutachtenText Belege & EU-KI-VO-Transparenz) & Strang-C-Hygiene", () => {
  it("rendert Prüfbelege und EU-KI-VO-Transparenzhinweis sicher und reicht creditsFreigabe in gutachtenHolen durch", async () => {
    const m = synthBetrieb("m-ui");
    const det = gutachtenText(m, YM);
    const html = renderToStaticMarkup(h(GutachtenText, {
      ergebnis: {
        ...det,
        hinweis: GUTACHTEN_HINWEIS,
        zusammenfassung: {
          verfuegbar: true,
          text: "Synthese ohne <script>x</script> Risiko.",
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      },
    }));
    expect(html).toContain('data-testid="gutachten-belege"');
    expect(html).toContain(GUTACHTEN_UI.belege);
    expect(html).toContain('data-testid="gutachten-ki-transparenz"');
    expect(html).toContain(GUTACHTEN_UI.kiTransparenz);
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).not.toMatch(/ style=|Vorname|Nachname/);

    const ladenSpy = vi.fn(async () => ({ status: 200, daten: { ...det, hinweis: GUTACHTEN_HINWEIS } }));
    const res = await gutachtenHolen(YM, ladenSpy, { creditsFreigabe: 8 });
    expect(res.ergebnis).not.toBeNull();
    expect(ladenSpy).toHaveBeenCalledWith(YM, { creditsFreigabe: 8 });
  });

  it("wahrt Strang-C-Modulhygiene in planvorschlag-fakten.mjs, gutachten.mjs, planer-erklaerung.mjs und W112-B-Env-Signatur in hilfe/gateway.mjs", () => {
    for (const datei of [
      "server/lib/intelligence/funktionen/planvorschlag-fakten.mjs",
      "server/lib/intelligence/funktionen/gutachten.mjs",
      "server/lib/planer-erklaerung.mjs",
    ]) {
      const text = readFileSync(path.join(WURZEL, datei), "utf8");
      expect(text, datei).not.toMatch(/from\s+["'][^"']*gateway|fetch\(|process\.env|bestandSchreiben/);
    }
    const gwSrc = readFileSync(path.join(WURZEL, "server/lib/intelligence/hilfe/gateway.mjs"), "utf8");
    expect(gwSrc).toContain("GEMINI_ENV_NAMEN.projektObergrenzeEuro");
    expect(gwSrc).toContain("GEMINI_ENV_NAMEN.fensterBudgetEuro");
  });
});
