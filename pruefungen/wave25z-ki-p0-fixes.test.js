/* ==========================================================================
   WAVE 25Z — KI P0/P1 FIXES
   Prüft:
     1. Kanonisches Buchungsschema `preisgestaltung.intelligence` in
        `kiBuchungAuswerten` und allen exportierten `creditsGesperrt()`-Routen
        plus `GET /api/governance` (inkl. Altschema-Parität & fail-closed).
     2. 54-F3 (`ausfallvorschlag` + `hilfe/gateway.mjs`) liefert `ausfaelle`-
        Ersatzkandidaten-Fakten; 54-F17 (`vorgabenKonflikte`) liefert
        `regelKonflikteFakten` inkl. P-10-Gegenrechnung.
     3. 54-F18 (`Gutachten.jsx`): expliziter Bestätigungsschritt mit
        `creditsFreigabe: 8`; deterministischer Weg bleibt unverändert.
     4. `gemini-status.mjs`: fehlende Entwicklungsreserve bei gesetztem
        Guthaben, strikte `CENTRIC_KI_EUR_JE_USD`-Prüfung, `geminiGuthabenPlan`-
        Kopplung sowie Profil-Auflösung in `gemini-status.mjs` & `gutachten.mjs`.
     5. `batch-lauf.mjs`: konsistente `betriebKey`-Normalisierung (`0` / `"0"` /
        `"00"` / `undefined`) & `ki-loeschkontrolle.mjs`: `ki:zaehler:roll`-Auslesung.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const RT = vi.hoisted(() => ({ aktiv: false, i: 0, slots: [], wartend: [], dirty: false }));
vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const slot = (neu) => {
    const i = RT.i++;
    if (!(i in RT.slots)) RT.slots[i] = neu();
    return RT.slots[i];
  };
  const gleich = (a, b) => !!a && !!b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
  const useState = (init) => {
    if (!RT.aktiv) return R.useState(init);
    const s = slot(() => ({ w: typeof init === "function" ? init() : init }));
    return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; RT.dirty = true; }];
  };
  const useRef = (init) => (RT.aktiv ? slot(() => ({ current: init })) : R.useRef(init));
  const useEffect = (fn, deps) => {
    if (!RT.aktiv) return R.useEffect(fn, deps);
    const s = slot(() => ({ deps: null, cleanup: null }));
    if (!gleich(s.deps, deps)) {
      s.deps = deps;
      RT.wartend.push(() => {
        if (typeof s.cleanup === "function") s.cleanup();
        const c = fn();
        s.cleanup = typeof c === "function" ? c : null;
      });
    }
  };
  return { ...R, useState, useRef, useEffect, default: { ...(R.default || R), useState, useRef, useEffect } };
});

import { kiBuchungAuswerten } from "../server/lib/intelligence-buchung.mjs";
import { creditsGesperrt as erklaererCredits } from "../server/funktionen/erklaerer.mjs";
import { creditsGesperrt as ausfallCredits } from "../server/funktionen/ausfallvorschlag.mjs";
import { creditsGesperrt as werkstattCredits } from "../server/funktionen/nachrichtenwerkstatt.mjs";
import { creditsGesperrt as fragenCredits } from "../server/funktionen/fragendaten.mjs";
import { creditsGesperrt as schichtmodellCredits } from "../server/funktionen/schichtmodell-analyse.mjs";
import { creditsGesperrt as regelCredits } from "../server/funktionen/regel-erklaerer.mjs";
import { governanceBehandeln } from "../server/funktionen/governance.mjs";
import { uebersichtHandler, KI_LOESCHKONTROLLE_BASIS } from "../server/funktionen/ki-loeschkontrolle.mjs";
import { erzeugeKiLoeschkontrolle } from "../server/lib/ki-loeschkontrolle.mjs";
import { ausfallVorschlag } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { regelKonflikteFakten, vorgabenKonflikte, F17_FAKTEN_MAX } from "../server/lib/vorgaben-konflikte.mjs";
import {
  erzeugeProzessFaktenUndGegenrechnung,
  mitAufrufFaktenKontext,
} from "../server/lib/intelligence/hilfe/gateway.mjs";
import {
  GEMINI_ENV_NAMEN,
  geminiProduktivBudgetAusEnv,
  geminiLaufzeitStatus,
  geminiFunktionsKatalogFuerProfil,
  GEMINI_FUNKTIONS_KATALOG_19,
} from "../server/lib/intelligence/transport/gemini-status.mjs";
import {
  F13_SPEZIFIKATION,
  F18_SPEZIFIKATION,
  spezifikationFuerProfil,
} from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { erzeugeBatchLauf } from "../server/lib/intelligence/funktionen/batch-lauf.mjs";
import { GUTACHTEN_KI_CREDITS, GUTACHTEN_UI, PlanGutachten } from "../src/ansichten/intelligence/Gutachten.jsx";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { PREISVERSION_BE02, PREISVERSION_2027, PREISVERSION_1211 } from "../server/lib/preise.mjs";

const MONAT = "2026-12";
const HEUTE = "2026-12-10";
const FESTE_ZEIT_MS = Date.parse("2026-12-26T10:00:00.000Z");
const TEST_KEY = ["synth", "wave25z", "nur", "lokal", "0123456789abcdef"].join("-");
const ZU = (datum) => ({ von: "Leitung Synth", datum });
const SCHALTER_AN = Object.freeze({ prozess: () => "an", laufzeit: () => "an" });

const basisBudgetEnv = (extra = {}) => ({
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
  ...extra,
});

function konfliktMandant() {
  return {
    id: "m-f17",
    name: "Konfliktbetrieb",
    personen: [{ id: "p1", vorname: "Alex", nachname: "Beispiel", rolle: "leitung", bereich: "ALLE", wochenstunden: 40 }],
    einheiten: [{ id: "e1", name: "Bereich 1" }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
    abweichungen: {},
    abwesenheiten: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    vorgaben: [
      {
        id: "vg-min",
        name: "Mindestens 5 Früh",
        status: "aktiv",
        regelart: "zaehlregel",
        staerke: "muss",
        grundlage: { art: "hausregel" },
        parameter: { ereignis: "F", richtung: "mindestens", grenze: 5, fenster: { art: "rollierend", laenge: 7, einheit: "tage" } },
      },
      {
        id: "vg-max",
        name: "Höchstens 3 Früh",
        status: "aktiv",
        regelart: "zaehlregel",
        staerke: "soll",
        grundlage: { art: "hausregel" },
        parameter: { ereignis: "F", richtung: "hoechstens", grenze: 3, fenster: { art: "rollierend", laenge: 7, einheit: "tage" } },
      },
    ],
  };
}

function f3Mandant() {
  return {
    id: "m-f3",
    name: "Ersatzbetrieb",
    einheiten: [{ id: "e1", name: "Bereich 1", versatz: 0 }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    qualifikationen: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [
      { id: "lt", vorname: "Lena", nachname: "Plan", rolle: "leitung", bereich: "ALLE", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "p1", vorname: "Mara", nachname: "Eins", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "p2", vorname: "Otto", nachname: "Zwei", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ],
    abweichungen: { [`p1|${HEUTE}`]: "F" },
    abwesenheiten: [],
    einspruenge: [],
  };
}

describe("Wave 25Z · 1. creditsGesperrt() & kiBuchungAuswerten() (kanonisches Schema)", () => {
  const routes = [
    ["erklaerer", erklaererCredits],
    ["ausfallvorschlag", ausfallCredits],
    ["nachrichtenwerkstatt", werkstattCredits],
    ["fragendaten", fragenCredits],
    ["schichtmodell-analyse", schichtmodellCredits],
    ["regel-erklaerer", regelCredits],
  ];

  it("wertet preisgestaltung.intelligence fail-closed aus und wahrt Altschema-Kompatibilität", () => {
    const gueltig = {
      preisversion: PREISVERSION_BE02,
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-12", zustimmung: ZU("2026-12-01") } },
    };
    expect(kiBuchungAuswerten(gueltig, MONAT)).toMatchObject({
      quelle: "preisgestaltung",
      gesperrt: false,
      creditsGesamt: 2500,
    });

    // Unbekannte oder fehlende Preisversion darf nie still auf aktivePreisversionId() hochgestuft werden.
    const unbekannteVersion = {
      preisversion: "2099-99-99",
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-12", zustimmung: ZU("2026-12-01") } },
    };
    const fehlendeVersion = {
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-12", zustimmung: ZU("2026-12-01") } },
    };
    const ungueltigerWechsel = {
      preisversion: PREISVERSION_BE02,
      preisversionZustimmungen: [{ von: "X", datum: "2026-11-01", von_version: "2026-12-11", zu_version: "2026-12-24" }],
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-12", zustimmung: ZU("2026-12-01") } },
    };
    expect(kiBuchungAuswerten(unbekannteVersion, MONAT)).toEqual({ quelle: "preisgestaltung", gesperrt: true, standEingabe: null });
    expect(kiBuchungAuswerten(fehlendeVersion, MONAT)).toEqual({ quelle: "preisgestaltung", gesperrt: true, standEingabe: null });
    expect(kiBuchungAuswerten(ungueltigerWechsel, MONAT)).toMatchObject({ quelle: "preisgestaltung", gesperrt: false, creditsGesamt: 2500 });
    expect(kiBuchungAuswerten({
      preisversion: PREISVERSION_1211,
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-12", zustimmung: ZU("2026-12-01") } },
    }, MONAT)).toMatchObject({ quelle: "preisgestaltung", gesperrt: false, creditsGesamt: 2500 });
    // Auch geworfener Fehler aus preisversion(...) (z. B. Getter) führt zu fail-closed statt 500.
    const werfendeVersion = Object.defineProperty(
      { preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-12", zustimmung: ZU("2026-12-01") } } },
      "preisversion",
      { enumerable: true, get() { throw new Error("kaputt"); } },
    );
    expect(kiBuchungAuswerten(werfendeVersion, MONAT)).toEqual({ quelle: "preisgestaltung", gesperrt: true, standEingabe: null });

    const ohneZustimmung = {
      preisversion: PREISVERSION_BE02,
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-12" } },
    };
    const abgelaufen = {
      preisversion: PREISVERSION_BE02,
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-01", bis: "2026-11", zustimmung: ZU("2026-01-01") } },
    };
    const ohneBudgetVersion = {
      preisversion: PREISVERSION_2027,
      preisgestaltung: { intelligence: { tarif: "assist", ab: "2026-12", zustimmung: ZU("2026-12-01") } },
    };
    const erschoepft = {
      preisversion: PREISVERSION_BE02,
      preisgestaltung: { intelligence: { tarif: "intelligence", ab: "2026-12", zustimmung: ZU("2026-12-01"), verbrauchCredits: 1000 } },
    };
    const kaputtPg = { preisversion: PREISVERSION_BE02, preisgestaltung: "kaputt" };
    const kombinationKaputt = {
      preisversion: PREISVERSION_BE02,
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-12", zustimmung: ZU("2026-12-01") } },
      intelligenceBuchung: { tarif: "intelligence", verbrauchCredits: 1000 },
    };
    const kaputtMitAlt = {
      preisversion: PREISVERSION_BE02,
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-12" } },
      intelligenceBuchung: { tarif: "plus", verbrauchCredits: 0 },
    };

    for (const [name, fn] of routes) {
      expect(fn(gueltig, MONAT), `${name}: gueltig`).toBe(false);
      expect(fn(ohneZustimmung, MONAT), `${name}: ohneZustimmung`).toBe(true);
      expect(fn(abgelaufen, MONAT), `${name}: abgelaufen`).toBe(true);
      expect(fn(ohneBudgetVersion, MONAT), `${name}: ohneBudgetVersion`).toBe(true);
      expect(fn(erschoepft, MONAT), `${name}: erschoepft`).toBe(true);
      expect(fn(kaputtPg, MONAT), `${name}: kaputtPg`).toBe(true);
      expect(fn(kombinationKaputt, MONAT), `${name}: kombinationKaputt`).toBe(true);
      expect(fn(kaputtMitAlt, MONAT), `${name}: kaputtMitAlt`).toBe(true);
      expect(fn({}, MONAT), `${name}: leer`).toBe(false);
      expect(fn({ intelligenceBuchung: { tarif: "intelligence", verbrauchCredits: 12 } }, MONAT), `${name}: legacy ok`).toBe(false);
      expect(fn({ intelligenceBuchung: { tarif: "intelligence", verbrauchCredits: 1000 } }, MONAT), `${name}: legacy voll`).toBe(true);
    }
  });

  describe("GET /api/governance nutzt preisgestaltung.intelligence", () => {
    let wurzel;
    const vorher = {};
    const KEYS = ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT"];

    afterEach(async () => {
      for (const k of KEYS) {
        if (vorher[k] === undefined) delete process.env[k];
        else process.env[k] = vorher[k];
      }
      if (wurzel && wurzel.startsWith(tmpdir())) await rm(wurzel, { recursive: true, force: true });
      wurzel = null;
    });

    it("liefert Credit-Stand aus preisgestaltung.intelligence und unterdrückt ungültige Buchungen", async () => {
      for (const k of KEYS) vorher[k] = process.env[k];
      wurzel = await mkdtemp(path.join(tmpdir(), "w25z-gov-"));
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "w25z-gov-pfeffer-nur-lokal-0123456789";
      process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "0";
      const { getStore } = await import("../server/lib/ablage.mjs");
      const B = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const { laufenderTag } = await import("../server/lib/planfreigabe.mjs");
      const tag = laufenderTag();
      const monat = tag.slice(0, 7);
      const store = getStore({ name: "centric", consistency: "strong" });

      await B.bestandSchreiben(store, "gov-ok", {
        version: 9,
        mandanten: [{
          id: "m1",
          name: "Gov OK",
          preisversion: PREISVERSION_BE02,
          preisgestaltung: { intelligence: { tarif: "plus", ab: monat, zustimmung: ZU(tag) } },
          einheiten: [],
          personen: [{ id: "lt", vorname: "A", nachname: "B", rolle: "leitung", bereich: "ALLE" }],
          einstellungen: {},
        }],
      }, { durch: "w25z" });
      await kontoSchreiben(store, ablageSchluessel("W25Z-GOV1-CODE"), {
        name: "Lt", bestand: "gov-ok", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z",
      });
      const tokOk = (await sitzungAnlegen({
        bestand: "gov-ok", name: "Lt", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m1", konto: ablageSchluessel("W25Z-GOV1-CODE"),
      }, 3600_000)).token;

      const resOk = await governanceBehandeln(new Request("http://127.0.0.1:3000/api/governance", {
        headers: { host: "127.0.0.1:3000", authorization: `Bearer ${tokOk}`, "x-forwarded-for": "10.25.0.1" },
      }), true);
      expect(resOk.status).toBe(200);
      const dataOk = await resOk.json();
      expect(dataOk.credits).toMatchObject({ tarifId: "plus", creditsGesamt: 2500, creditsRest: 2500, gesperrt: false });

      await B.bestandSchreiben(store, "gov-bad", {
        version: 9,
        mandanten: [{
          id: "m2",
          name: "Gov Bad",
          preisversion: PREISVERSION_BE02,
          preisgestaltung: { intelligence: { tarif: "plus", ab: monat } },
          intelligenceBuchung: { tarif: "plus", verbrauchCredits: 0 },
          einheiten: [],
          personen: [{ id: "lt", vorname: "A", nachname: "B", rolle: "leitung", bereich: "ALLE" }],
          einstellungen: {},
        }],
      }, { durch: "w25z" });
      await kontoSchreiben(store, ablageSchluessel("W25Z-GOV2-CODE"), {
        name: "Lt", bestand: "gov-bad", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m2", angelegt: "2026-01-01T00:00:00.000Z",
      });
      const tokBad = (await sitzungAnlegen({
        bestand: "gov-bad", name: "Lt", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m2", konto: ablageSchluessel("W25Z-GOV2-CODE"),
      }, 3600_000)).token;

      const resBad = await governanceBehandeln(new Request("http://127.0.0.1:3000/api/governance", {
        headers: { host: "127.0.0.1:3000", authorization: `Bearer ${tokBad}`, "x-forwarded-for": "10.25.0.2" },
      }), true);
      expect(resBad.status).toBe(200);
      expect((await resBad.json()).credits).toBeUndefined();

      // Parität mit kiBuchungAuswerten bei individuelleEinheiten, kostenfreieEinheiten, nachbuchungen und zusatzpakete > 50
      await B.bestandSchreiben(store, "gov-custom", {
        version: 9,
        mandanten: [{
          id: "m3",
          name: "Gov Custom",
          preisversion: PREISVERSION_BE02,
          preisgestaltung: {
            intelligence: {
              tarif: "plus",
              ab: monat,
              zustimmung: ZU(tag),
              individuelleEinheiten: 300,
              kostenfreieEinheiten: 50,
              zusatzpakete: [{ monat, anzahl: 51, zustimmung: ZU(tag) }],
              nachbuchungen: [{ monat, paketId: "zusatz_500", anzahl: 2, zustimmung: ZU(tag) }],
              verbrauchCredits: 26850,
            },
          },
          einheiten: [],
          personen: [{ id: "lt", vorname: "A", nachname: "B", rolle: "leitung", bereich: "ALLE" }],
          einstellungen: {},
        }],
      }, { durch: "w25z" });
      await kontoSchreiben(store, ablageSchluessel("W25Z-GOV3-CODE"), {
        name: "Lt", bestand: "gov-custom", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m3", angelegt: "2026-01-01T00:00:00.000Z",
      });
      const tokCustom = (await sitzungAnlegen({
        bestand: "gov-custom", name: "Lt", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m3", konto: ablageSchluessel("W25Z-GOV3-CODE"),
      }, 3600_000)).token;
      const resCustom = await governanceBehandeln(new Request("http://127.0.0.1:3000/api/governance", {
        headers: { host: "127.0.0.1:3000", authorization: `Bearer ${tokCustom}`, "x-forwarded-for": "10.25.0.3" },
      }), true);
      expect(resCustom.status).toBe(200);
      const dataCustom = await resCustom.json();
      expect(dataCustom.credits).toMatchObject({
        tarifId: "plus",
        creditsGesamt: 26850,
        creditsVerbraucht: 26850,
        creditsRest: 0,
        auslastungProzent: 100,
        warnstufe: 100,
        gesperrt: true,
      });

      // Auch individuelleEinheiten < Tarif-Standard spiegelt exakt kiBuchungAuswerten wider
      await B.bestandSchreiben(store, "gov-ind", {
        version: 9,
        mandanten: [{
          id: "m4",
          name: "Gov Ind",
          preisversion: PREISVERSION_BE02,
          preisgestaltung: {
            intelligence: {
              tarif: "plus",
              ab: monat,
              zustimmung: ZU(tag),
              individuelleEinheiten: 100,
              kostenfreieEinheiten: 20,
              verbrauchCredits: 120,
            },
          },
          einheiten: [],
          personen: [{ id: "lt", vorname: "A", nachname: "B", rolle: "leitung", bereich: "ALLE" }],
          einstellungen: {},
        }],
      }, { durch: "w25z" });
      await kontoSchreiben(store, ablageSchluessel("W25Z-GOV4-CODE"), {
        name: "Lt", bestand: "gov-ind", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m4", angelegt: "2026-01-01T00:00:00.000Z",
      });
      const tokInd = (await sitzungAnlegen({
        bestand: "gov-ind", name: "Lt", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m4", konto: ablageSchluessel("W25Z-GOV4-CODE"),
      }, 3600_000)).token;
      const resInd = await governanceBehandeln(new Request("http://127.0.0.1:3000/api/governance", {
        headers: { host: "127.0.0.1:3000", authorization: `Bearer ${tokInd}`, "x-forwarded-for": "10.25.0.4" },
      }), true);
      expect(resInd.status).toBe(200);
      expect((await resInd.json()).credits).toMatchObject({
        tarifId: "plus",
        creditsGesamt: 120,
        creditsVerbraucht: 120,
        creditsRest: 0,
        gesperrt: true,
      });
    });
  });
});

describe("Wave 25Z · 2. 54-F3 ausfaelle & 54-F17 vorgabenKonflikte in hilfe/gateway.mjs", () => {
  it("F3 leitet ausfaelle und RB-5-/Mehrfachausfall-Ausschlüsse weiter und überspringt fehlerhafte Einträge", async () => {
    const m = {
      ...f3Mandant(),
      personen: [
        ...f3Mandant().personen,
        { id: "p3", vorname: "Klara", nachname: "Drei", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
    };
    const ausfuehren = vi.fn(async () => ({
      ok: true,
      modus: "gemini_gateway",
      ergebnis: {
        status: "fertig",
        ergebnis: { text: "Ersatzkandidat ist verfügbar." },
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      },
    }));
    const dispatcher = { status: () => ({ bereit: true }), ausfuehren };
    const r = await ausfallVorschlag({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f3", betrieb: 0 },
      anfrage: { ausfaelle: [{ personId: "p1", von: HEUTE }] },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      ausgeschlossenAm: () => ["p2"],
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F3"],
      dispatcher,
      creditsFreigabe: 8,
    });
    expect(r.zusammenfassung.verfuegbar).toBe(true);
    expect(ausfuehren).toHaveBeenCalledTimes(1);
    expect(ausfuehren.mock.calls[0][0].ausfaelle).toEqual([{ datum: HEUTE, dienst: "F" }]);
    expect(ausfuehren.mock.calls[0][0].ausschluss).toEqual([
      { datum: HEUTE, personId: "p1" },
      { datum: HEUTE, personId: "p2" },
    ]);

    const { faktenquelle, gegenrechnung } = erzeugeProzessFaktenUndGegenrechnung();
    // Strenges ISO-Datum, endliche Zahl als dienst, RB-5 + Mehrfachausfall ausgefiltert
    const fakten = mitAufrufFaktenKontext(
      {
        sicht: m,
        heute: HEUTE,
        imTarif: true,
        ausfaelle: [
          { datum: "2026-02-31", dienst: "F" },
          { datum: "2026-12-1", dienst: "F" },
          { datum: HEUTE, dienst: Number.NaN },
          { datum: HEUTE, dienst: Number.POSITIVE_INFINITY },
          { datum: HEUTE, dienst: "F" },
        ],
        ausschluss: [
          { datum: HEUTE, personId: "p1" },
          { datum: HEUTE, personId: "p2" },
        ],
      },
      () => faktenquelle({ funktion: "F3", sicht: m, zeitraum: { von: HEUTE, bis: HEUTE } }),
    );
    expect(fakten.some((f) => f.feld === "kandidat.zulaessig" && f.person === "p3" && f.wert === true)).toBe(true);
    expect(fakten.some((f) => f.person === "p2" && f.feld.startsWith("kandidat."))).toBe(false);
    expect(fakten.some((f) => f.person === "p1" && f.feld.startsWith("kandidat."))).toBe(false);
    const gg = mitAufrufFaktenKontext(
      {
        sicht: m,
        heute: HEUTE,
        imTarif: true,
        ausfaelle: [
          { datum: "2026-02-31", dienst: "F" },
          { datum: HEUTE, dienst: Number.NaN },
          { datum: HEUTE, dienst: "F" },
        ],
        ausschluss: [
          { datum: HEUTE, personId: "p1" },
          { datum: HEUTE, personId: "p2" },
        ],
      },
      () => gegenrechnung({ ausgabe: { text: "Vorschlag geprüft." }, paket: { funktion: "F3", zeitraum: { von: HEUTE, bis: HEUTE }, fakten } }),
    );
    expect(gg.ok).toBe(true);

    // Nur ungültige Einträge oder korrupter Ausschluss → kein Crash, fail-closed keine Kandidatenfakten
    const nurKaputt = mitAufrufFaktenKontext(
      { sicht: m, heute: HEUTE, imTarif: true, ausfaelle: [{ datum: "2026-12-99", dienst: "F" }, { datum: HEUTE, dienst: Number.NaN }] },
      () => faktenquelle({ funktion: "F3", sicht: m, zeitraum: { von: HEUTE, bis: HEUTE } }),
    );
    expect(nurKaputt.some((f) => f.feld.startsWith("kandidat."))).toBe(false);
    const ausschlussKaputt = mitAufrufFaktenKontext(
      { sicht: m, heute: HEUTE, imTarif: true, ausfaelle: [{ datum: HEUTE, dienst: "F" }], ausschluss: "kaputt" },
      () => faktenquelle({ funktion: "F3", sicht: m, zeitraum: { von: HEUTE, bis: HEUTE } }),
    );
    expect(ausschlussKaputt.some((f) => f.feld.startsWith("kandidat."))).toBe(false);
  });

  it("F17 filtert nach Zeitraum, schützt nachId vor inaktiven Duplikaten und deckelt Faktenzahl", () => {
    const m = konfliktMandant();
    expect(vorgabenKonflikte(m)).toHaveLength(1);
    const fk = regelKonflikteFakten(m);
    expect(fk).toContainEqual({ feld: "kennzahl.wert", ref: "konflikte.anzahl", wert: 1 });
    expect(fk).toContainEqual({ feld: "regel.art", ref: "vg-min", wert: "zaehlregel" });
    expect(fk).toContainEqual({ feld: "regel.art", ref: "vg-max", wert: "zaehlregel" });
    expect(fk.some((f) => f.feld === "kennzahl.wert" && f.wert === 5)).toBe(true);
    expect(fk.some((f) => f.feld === "kennzahl.wert" && f.wert === 3)).toBe(true);

    // Zeitraumfilter: außerhalb [von, bis] → 0 Konflikte; innerhalb → 1 Konflikt
    const mZeit = {
      ...m,
      vorgaben: m.vorgaben.map((v) => ({ ...v, gueltigAb: "2026-11-01", gueltigBis: "2026-11-30" })),
    };
    expect(regelKonflikteFakten(mZeit, { von: "2026-12-01", bis: "2026-12-31" })).toEqual([
      { feld: "kennzahl.wert", ref: "konflikte.anzahl", wert: 0 },
    ]);
    expect(regelKonflikteFakten(mZeit, { von: "2026-11-10", bis: "2026-11-20" }).find((f) => f.ref === "konflikte.anzahl")?.wert).toBe(1);
    expect(regelKonflikteFakten(mZeit, { von: "2026-02-31", bis: "2026-12-31" })).toEqual([
      { feld: "kennzahl.wert", ref: "konflikte.anzahl", wert: 0 },
    ]);

    // Inaktives Duplikat mit derselben id überschreibt niemals die aktive regelart
    const mDup = {
      ...m,
      vorgaben: [
        ...m.vorgaben,
        { id: "vg-min", name: "Alt", status: "inaktiv", regelart: "blockregel", parameter: {} },
      ],
    };
    expect(regelKonflikteFakten(mDup).find((f) => f.feld === "regel.art" && f.ref === "vg-min")?.wert).toBe("zaehlregel");

    // Harte Obergrenze exakt === F17_FAKTEN_MAX (120) — ungedeckelt: 1 + 20 * 6 = 121
    const vieleRegeln = [];
    for (let i = 0; i < 20; i++) {
      vieleRegeln.push(
        {
          id: `vmin-${i}`, name: `Min ${i}`, status: "aktiv", regelart: "zaehlregel", staerke: "muss",
          grundlage: { art: "hausregel" },
          parameter: { ereignis: `D${i}`, richtung: "mindestens", grenze: 6, fenster: { art: "rollierend", laenge: 7, einheit: "tage" } },
        },
        {
          id: `vver-${i}`, name: `Verbot ${i}`, status: "aktiv", regelart: "musterregel", staerke: "soll",
          grundlage: { art: "hausregel" },
          parameter: { art: "verbotenFolge", von: [`D${i}`], dann: [`D${i}`], abstandTage: 2 },
        },
      );
    }
    const vieleFakten = regelKonflikteFakten({ ...m, vorgaben: vieleRegeln });
    expect(vieleFakten.length).toBe(F17_FAKTEN_MAX);

    const { faktenquelle, gegenrechnung } = erzeugeProzessFaktenUndGegenrechnung();
    const fakten = mitAufrufFaktenKontext(
      { sicht: mZeit, heute: HEUTE, imTarif: true },
      () => faktenquelle({ funktion: "F17", sicht: mZeit, zeitraum: { von: "2026-11-01", bis: "2026-11-30" } }),
    );
    const kz = fakten.filter((f) => f.feld === "kennzahl.wert" && f.ref && !f.ref.startsWith("plan."));
    expect(kz.length).toBeGreaterThanOrEqual(3);
    const ok = mitAufrufFaktenKontext(
      { sicht: mZeit, heute: HEUTE, imTarif: true },
      () => gegenrechnung({ ausgabe: { text: "Konflikt erkannt." }, paket: { funktion: "F17", zeitraum: { von: "2026-11-01", bis: "2026-11-30" }, fakten } }),
    );
    expect(ok.ok).toBe(true);

    const manipuliert = fakten.map((f) => (f.ref === "konflikte.anzahl" ? { ...f, wert: 99 } : f));
    const fail = mitAufrufFaktenKontext(
      { sicht: mZeit, heute: HEUTE, imTarif: true },
      () => gegenrechnung({ ausgabe: { text: "Konflikt erkannt." }, paket: { funktion: "F17", zeitraum: { von: "2026-11-01", bis: "2026-11-30" }, fakten: manipuliert } }),
    );
    expect(fail.ok).toBe(false);

    expect(regelKonflikteFakten({ ...m, vorgaben: [] })).toEqual([{ feld: "kennzahl.wert", ref: "konflikte.anzahl", wert: 0 }]);
  });
});

describe("Wave 25Z · 3. 54-F18 Gutachten.jsx Bestätigungsschritt (verhaltensbasiert)", () => {
  const findeKnoten = (baum, praedikat) => {
    if (!baum || typeof baum !== "object") return null;
    if (Array.isArray(baum)) {
      for (const x of baum) {
        const hit = findeKnoten(x, praedikat);
        if (hit) return hit;
      }
      return null;
    }
    if (praedikat(baum)) return baum;
    return baum.props ? findeKnoten(baum.props.children, praedikat) : null;
  };
  const nachlauf = () => new Promise((r) => setTimeout(r, 0));

  it("durchläuft Erstellen → KI-Anfordern → Abbrechen → Monatswechsel-Reset → Freigabe mit creditsFreigabe: 8", async () => {
    expect(GUTACHTEN_KI_CREDITS).toBe(8);
    expect(GUTACHTEN_UI.kiKnopf).toContain("8 Credits");
    expect(GUTACHTEN_UI.kiFreigeben).toContain("8 Credits");

    RT.slots = [];
    RT.wartend = [];
    const statusFn = vi.fn(async () => true);
    const ladenFn = vi.fn(async (_ym, opt) => ({
      status: 200,
      daten: {
        konflikte: [],
        gut: [],
        eng: [],
        empfehlung: "OK",
        hinweis: "Hinweis",
        leer: false,
        ...(opt && opt.creditsFreigabe === 8
          ? {
            zusammenfassung: {
              verfuegbar: true,
              text: "Zusammenfassung",
              kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false },
            },
          }
          : {}),
      },
    }));
    let props = { ym: "2026-12", sitz: { person: { rolle: "leitung" } }, status: statusFn, laden: ladenFn };
    const rendere = (neu = {}) => {
      props = { ...props, ...neu };
      let baum = null;
      for (let n = 0; n < 12; n++) {
        RT.aktiv = true;
        RT.i = 0;
        RT.dirty = false;
        RT.wartend = [];
        try { baum = PlanGutachten(props); } finally { RT.aktiv = false; }
        const effekte = RT.wartend;
        RT.wartend = [];
        for (const fn of effekte) fn();
        if (!RT.dirty && !RT.wartend.length) break;
      }
      return baum;
    };

    try {
      rendere();
      await nachlauf();
      let baum = rendere();
      const erstellen = findeKnoten(baum, (n) => n.props?.children === GUTACHTEN_UI.knopf);
      expect(erstellen).not.toBeNull();
      erstellen.props.onClick();
      await nachlauf();
      baum = rendere();
      expect(ladenFn).toHaveBeenCalledTimes(1);
      expect(ladenFn).toHaveBeenLastCalledWith("2026-12");

      // KI-Anfordern öffnet Bestätigung ohne Laden
      const kiBtn = findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-anfordern");
      expect(kiBtn).not.toBeNull();
      expect(findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-bestaetigung")).toBeNull();
      kiBtn.props.onClick();
      baum = rendere();
      expect(findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-bestaetigung")).not.toBeNull();
      expect(ladenFn).toHaveBeenCalledTimes(1);

      // Abbrechen schließt Bestätigung ohne Laden
      const abbrechen = findeKnoten(baum, (n) => n.props?.children === GUTACHTEN_UI.kiAbbrechen);
      expect(abbrechen).not.toBeNull();
      abbrechen.props.onClick();
      baum = rendere();
      expect(findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-bestaetigung")).toBeNull();
      expect(ladenFn).toHaveBeenCalledTimes(1);

      // Monatswechsel setzt Ergebnis & Bestätigung zurück
      findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-anfordern").props.onClick();
      baum = rendere();
      expect(findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-bestaetigung")).not.toBeNull();
      baum = rendere({ ym: "2027-01" });
      expect(findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-bestaetigung")).toBeNull();
      expect(findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-anfordern")).toBeNull();

      // Im neuen Monat bestätigte Freigabe sendet creditsFreigabe: 8
      findeKnoten(baum, (n) => n.props?.children === GUTACHTEN_UI.knopf).props.onClick();
      await nachlauf();
      baum = rendere();
      findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-anfordern").props.onClick();
      baum = rendere();
      findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-freigeben").props.onClick();
      await nachlauf();
      baum = rendere();
      expect(ladenFn).toHaveBeenLastCalledWith("2027-01", { creditsFreigabe: 8 });
      expect(findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-bestaetigung")).toBeNull();
      expect(findeKnoten(baum, (n) => n.props?.["data-testid"] === "gutachten-ki-anfordern")).toBeNull();
    } finally {
      for (const s of RT.slots) if (s && typeof s.cleanup === "function") s.cleanup();
      RT.slots = [];
      RT.wartend = [];
      RT.aktiv = false;
    }
  });
});

describe("Wave 25Z · 4. gemini-status.mjs Budget-Härtung & Profil-Auflösung", () => {
  it("sperrt fail-closed bei fehlender Entwicklungsreserve trotz gesetztem Guthaben", () => {
    for (const reserveWert of [undefined, "", "   ", "kaputt", "-1"]) {
      const env = basisBudgetEnv();
      if (reserveWert === undefined) delete env[GEMINI_ENV_NAMEN.entwicklungsReserveEuro];
      else env[GEMINI_ENV_NAMEN.entwicklungsReserveEuro] = reserveWert;
      const b = geminiProduktivBudgetAusEnv(env);
      expect(b.budgetFehler, String(reserveWert)).toBe(true);
      expect(b.effektivesMonatsBudgetEuro, String(reserveWert)).toBe(0);
      const st = geminiLaufzeitStatus(env, () => FESTE_ZEIT_MS);
      expect(st.bereit, String(reserveWert)).toBe(false);
      expect(st.fehlend, String(reserveWert)).toContain("PRODUKTIV_BUDGET_ERSCHOEPFT");
    }
  });

  it("validiert CENTRIC_KI_EUR_JE_USD strikt und nutzt Standard 1.0 nur wenn ungesetzt", () => {
    const leerEnv = basisBudgetEnv();
    delete leerEnv[GEMINI_ENV_NAMEN.eurJeUsd];
    const stLeer = geminiLaufzeitStatus(leerEnv, () => FESTE_ZEIT_MS);
    expect(stLeer.bereit).toBe(true);
    expect(stLeer.wechselkursEuroJeUsd).toBe(1.0);

    const stOk = geminiLaufzeitStatus(basisBudgetEnv({ [GEMINI_ENV_NAMEN.eurJeUsd]: "0.92" }), () => FESTE_ZEIT_MS);
    expect(stOk.bereit).toBe(true);
    expect(stOk.wechselkursEuroJeUsd).toBe(0.92);

    // Whitespace-only Env-Werte sind ungültig (nicht ungesetzt), "" bleibt ungesetzt
    const wsBudget = geminiProduktivBudgetAusEnv(basisBudgetEnv({ [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "   " }));
    expect(wsBudget.budgetFehler).toBe(true);
    expect(wsBudget.effektivesMonatsBudgetEuro).toBe(0);
    expect(geminiLaufzeitStatus(basisBudgetEnv({ [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "   " }), () => FESTE_ZEIT_MS).bereit).toBe(false);

    // Grenzen EUR_JE_USD: 0.1 und 5 gültig, " ", "NaN", "-1", "5.1" ungültig mit spezifischem Fehlercode
    for (const okVal of ["0.1", "5"]) {
      const st = geminiLaufzeitStatus(basisBudgetEnv({ [GEMINI_ENV_NAMEN.eurJeUsd]: okVal }), () => FESTE_ZEIT_MS);
      expect(st.bereit, okVal).toBe(true);
      expect(st.wechselkursEuroJeUsd, okVal).toBe(Number(okVal));
    }
    for (const bad of [" ", "NaN", "abc", "0", "-1", "1e1", "0x1", "0.01", "5.01", "5.1", "999"]) {
      const env = basisBudgetEnv({ [GEMINI_ENV_NAMEN.eurJeUsd]: bad });
      const b = geminiProduktivBudgetAusEnv(env);
      expect(b.budgetFehler, bad).toBe(true);
      expect(b.effektivesMonatsBudgetEuro, bad).toBe(0);
      const st = geminiLaufzeitStatus(env, () => FESTE_ZEIT_MS);
      expect(st.bereit, bad).toBe(false);
      expect(st.fehlend, bad).toContain("EUR_JE_USD_UNGUELTIG");
    }
  });

  it("bindet geminiGuthabenPlan (plan.bereit) ein und löst Profil-Modelle dynamisch auf", () => {
    const b = geminiProduktivBudgetAusEnv(basisBudgetEnv({ [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "2.5" }));
    expect(b.budgetFehler).toBe(true);
    expect(b.effektivesMonatsBudgetEuro).toBe(0);

    // Reserve >= Guthaben: plan.bereit === false (auch ohne PROJEKT_OBERGRENZE_UNTER_FENSTER) → budgetFehler: true
    const bErsch = geminiProduktivBudgetAusEnv(basisBudgetEnv({
      [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "40",
      [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "41.06",
      [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "70",
    }));
    expect(bErsch.budgetFehler).toBe(true);
    expect(bErsch.effektivesMonatsBudgetEuro).toBe(0);

    // Parität zu konfig/guthaben.mjs: wenn beide Guthaben- und Reserve-Env fehlen,
    // bleibt budgetFehler=false (keine Sperre für Alt-/Bestandskombinationen),
    // aber die fehlenden Angaben werden explizit ausgewiesen.
    const bBeideUnset = geminiProduktivBudgetAusEnv({
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "10",
    });
    expect(bBeideUnset.budgetFehler).toBe(false);
    expect(bBeideUnset.verfuegbaresGuthabenGesetzt).toBe(false);
    expect(bBeideUnset.entwicklungsReserveGesetzt).toBe(false);
    expect(bBeideUnset.guthabenHinweise).toEqual([
      "VERFUEGBARES_GUTHABEN_FEHLT",
      "ENTWICKLUNGSRESERVE_FEHLT",
      "PROJEKT_OBERGRENZE_FEHLT",
    ]);

    // Reserve >= Monatsbudget (auch ohne gesetztes Guthaben) → budgetFehler: true, ...guthabenMeta erhalten
    const bResUeberMonat = geminiProduktivBudgetAusEnv({
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "10",
      [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "12",
    });
    expect(bResUeberMonat.budgetFehler).toBe(true);
    expect(bResUeberMonat.effektivesMonatsBudgetEuro).toBe(0);
    expect(bResUeberMonat.verfuegbaresGuthabenGesetzt).toBe(false);
    expect(bResUeberMonat.entwicklungsReserveGesetzt).toBe(true);
    expect(bResUeberMonat.guthabenHinweise).toEqual([
      "VERFUEGBARES_GUTHABEN_FEHLT",
      "PROJEKT_OBERGRENZE_FEHLT",
    ]);

    const qualKat = geminiFunktionsKatalogFuerProfil("qualitaet");
    expect(qualKat.find((e) => e.code === "F3")?.modell).toBe("gemini-4-neon");
    expect(qualKat.find((e) => e.code === "F13")?.modell).toBe("gemini-4-neon");
    expect(qualKat.find((e) => e.code === "F18")?.modell).toBe("gemini-4-neon");
    expect(GEMINI_FUNKTIONS_KATALOG_19.find((e) => e.code === "F18")?.modell).toBe("gemini-4-hydrogen");

    expect(spezifikationFuerProfil("F13", "qualitaet")?.modell).toBe("gemini-4-neon");
    expect(spezifikationFuerProfil("F18", "qualitaet")?.modell).toBe("gemini-4-neon");
    expect(spezifikationFuerProfil("F18", "standard")?.modell).toBe("gemini-4-hydrogen");
    expect(F13_SPEZIFIKATION.modell).toBe("gemini-4-hydrogen");
    expect(F18_SPEZIFIKATION.modell).toBe("gemini-4-hydrogen");
  });
});

describe("Wave 25Z · 5. Minor Fixes (batch-lauf & ki-loeschkontrolle)", () => {
  it("normalisiert gültige betrieb-Werte in batch-lauf.mjs (0 / '0' / '00' / ' 0 ') und lehnt fehlende/ungültige ab", async () => {
    const limits = new Limits({
      jetzt: () => FESTE_ZEIT_MS,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 1000,
      gesamtHartTagesCredits: 2000,
      gesamtHartTagesKostenMikroEuro: 10 * MIKRO_JE_EURO,
      gesamtHartMonatsKostenMikroEuro: 20 * MIKRO_JE_EURO,
    });
    const gw = {
      ausfuehren: vi.fn(async () => ({
        status: "fertig",
        ergebnis: { text: "OK" },
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      })),
    };
    const batch = erzeugeBatchLauf({
      gateway: gw,
      limits,
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F4"],
      kostenMaxJeStufe: () => 100,
      jetzt: () => FESTE_ZEIT_MS,
    });
    const spec = {
      schluessel: "w25z-idem-0001",
      eintraege: [{ funktion: "F4", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } } }],
    };
    const a = await batch.starten({ rolle: "leitung", person: "lt", bestand: "raum-1", betrieb: 0 }, spec);
    const b = await batch.starten({ rolle: "leitung", person: "lt", bestand: "raum-1", betrieb: "0" }, spec);
    const c = await batch.starten({ rolle: "leitung", person: "lt", bestand: "raum-1", betrieb: "00" }, spec);
    const d = await batch.starten({ rolle: "leitung", person: "lt", bestand: "raum-1", betrieb: " 0 " }, spec);
    const e = await batch.starten({ rolle: "leitung", person: "lt", bestand: "raum-1", betrieb: 1 }, spec);
    await batch.warten({ rolle: "leitung", person: "lt", bestand: "raum-1", betrieb: 0 }, a.id);
    await batch.warten({ rolle: "leitung", person: "lt", bestand: "raum-1", betrieb: 1 }, e.id);
    expect(a.neu).toBe(true);
    expect([b.id, c.id, d.id]).toEqual([a.id, a.id, a.id]);
    expect([b.neu, c.neu, d.neu]).toEqual([false, false, false]);
    expect(e.id).not.toBe(a.id);
    expect(e.neu).toBe(true);
    for (const schlecht of [undefined, null, "", "   ", "-0", "-1", "abc", 1.5]) {
      const sitzBad = schlecht === undefined
        ? { rolle: "leitung", person: "lt", bestand: "raum-1" }
        : { rolle: "leitung", person: "lt", bestand: "raum-1", betrieb: schlecht };
      await expect(batch.starten(sitzBad, spec), String(schlecht)).rejects.toMatchObject({ code: "KI_EINGABE" });
    }
  });

  it("härtet ki:zaehler:roll in ki-loeschkontrolle uebersichtHandler (Schlüssel, Monat, Degradierungsstatus)", async () => {
    const map = new Map();
    const betriebeObj = JSON.parse(
      `{"0123456789abcdef":{"monat":"${MONAT}","tag":"${HEUTE}","crMonat":42,"crTag":5,"kMonat":1000},`
      + `"fedcba9876543210":{"monat":"2026-11","tag":"2026-11-15","crMonat":999,"crTag":0,"kMonat":5000},`
      + `"1111222233334444":{"credits":88},`
      + `"5555666677778888":{"monat":"kaputt","crMonat":55},`
      + `"__proto__":{"monat":"${MONAT}","tag":"${HEUTE}","crMonat":777,"crTag":0,"kMonat":0}}`,
    );
    map.set("ki:zaehler:roll", {
      v: 2,
      betriebe: betriebeObj,
      gesamt: { tag: HEUTE, cr: 5, kTag: 1000 },
      gefaltet: [],
    });
    const store = {
      async get(k) { return map.has(k) ? structuredClone(map.get(k)) : null; },
      async setJSON(k, v) { map.set(k, structuredClone(v)); },
      async list({ prefix = "" } = {}) {
        return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
      },
    };
    const dienst = erzeugeKiLoeschkontrolle({ store, jetzt: () => FESTE_ZEIT_MS });
    const res = await uebersichtHandler(
      new Request(`http://127.0.0.1:3000${KI_LOESCHKONTROLLE_BASIS}`, { headers: { host: "127.0.0.1:3000" } }),
      {
        store,
        dienst,
        jetzt: () => FESTE_ZEIT_MS,
        env: basisBudgetEnv(),
        bremsePruefen: false,
        sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true } }),
      },
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.geminiLaufzeit.auslastung).toEqual({
      aktiveBetriebe: 1,
      bekannteMandanten: 0,
      creditsVerbrauchtGesamt: 42,
      aufrufeGesamt: 0,
    });
    expect(json.geminiLaufzeit.zaehlerStatus).toMatchObject({
      status: "degradiert",
      monat: MONAT,
      uebersprungen: 3,
      fehler: "ZAEHLER_EINTRAG_UNGUELTIG",
    });

    // Lesefehler ist klar von gesundem Nullverbrauch unterscheidbar
    const fehlerStore = {
      async get(k) {
        if (k === "ki:zaehler:roll") throw new Error("io");
        return null;
      },
      async setJSON() {},
      async list() { return { blobs: [] }; },
    };
    const resFehler = await uebersichtHandler(
      new Request(`http://127.0.0.1:3000${KI_LOESCHKONTROLLE_BASIS}`, { headers: { host: "127.0.0.1:3000" } }),
      {
        store: fehlerStore,
        dienst: erzeugeKiLoeschkontrolle({ store: fehlerStore, jetzt: () => FESTE_ZEIT_MS }),
        jetzt: () => FESTE_ZEIT_MS,
        env: basisBudgetEnv(),
        bremsePruefen: false,
        sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true } }),
      },
    );
    expect(resFehler.status).toBe(200);
    const jsonFehler = await resFehler.json();
    expect(jsonFehler.geminiLaufzeit.zaehlerStatus).toMatchObject({
      status: "fehler",
      monat: MONAT,
      fehler: "ZAEHLER_LESEFEHLER",
    });
  });
});
