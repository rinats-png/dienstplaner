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
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
import { regelKonflikteFakten, vorgabenKonflikte } from "../server/lib/vorgaben-konflikte.mjs";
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
import { GUTACHTEN_KI_CREDITS, GUTACHTEN_UI } from "../src/ansichten/intelligence/Gutachten.jsx";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { PREISVERSION_BE02, PREISVERSION_2027 } from "../server/lib/preise.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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
    });
  });
});

describe("Wave 25Z · 2. 54-F3 ausfaelle & 54-F17 vorgabenKonflikte in hilfe/gateway.mjs", () => {
  it("F3 leitet ausfaelle an den Dispatcher weiter und erzeugt ersatzKandidaten-Fakten inkl. Gegenrechnung", async () => {
    const m = f3Mandant();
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
      ausgeschlossenAm: () => [],
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F3"],
      dispatcher,
      creditsFreigabe: 8,
    });
    expect(r.zusammenfassung.verfuegbar).toBe(true);
    expect(ausfuehren).toHaveBeenCalledTimes(1);
    expect(ausfuehren.mock.calls[0][0].ausfaelle).toEqual([{ datum: HEUTE, dienst: "F" }]);

    const { faktenquelle, gegenrechnung } = erzeugeProzessFaktenUndGegenrechnung();
    const fakten = mitAufrufFaktenKontext(
      { sicht: m, heute: HEUTE, imTarif: true, ausfaelle: [{ datum: HEUTE, dienst: "F" }] },
      () => faktenquelle({ funktion: "F3", sicht: m, zeitraum: { von: HEUTE, bis: HEUTE } }),
    );
    expect(fakten.some((f) => f.feld === "kandidat.zulaessig" && f.person === "p2" && f.wert === true)).toBe(true);
    const gg = mitAufrufFaktenKontext(
      { sicht: m, heute: HEUTE, imTarif: true, ausfaelle: [{ datum: HEUTE, dienst: "F" }] },
      () => gegenrechnung({ ausgabe: { text: "Vorschlag geprüft." }, paket: { funktion: "F3", zeitraum: { von: HEUTE, bis: HEUTE }, fakten } }),
    );
    expect(gg.ok).toBe(true);
  });

  it("F17 erzeugt regelKonflikteFakten aus vorgabenKonflikte(sicht) und prüft sie in gegenrechnung", () => {
    const m = konfliktMandant();
    expect(vorgabenKonflikte(m)).toHaveLength(1);
    const fk = regelKonflikteFakten(m);
    expect(fk).toContainEqual({ feld: "kennzahl.wert", ref: "konflikte.anzahl", wert: 1 });
    expect(fk).toContainEqual({ feld: "regel.art", ref: "vg-min", wert: "zaehlregel" });
    expect(fk).toContainEqual({ feld: "regel.art", ref: "vg-max", wert: "zaehlregel" });
    expect(fk.some((f) => f.feld === "kennzahl.wert" && f.wert === 5)).toBe(true);
    expect(fk.some((f) => f.feld === "kennzahl.wert" && f.wert === 3)).toBe(true);

    const { faktenquelle, gegenrechnung } = erzeugeProzessFaktenUndGegenrechnung();
    const fakten = mitAufrufFaktenKontext(
      { sicht: m, heute: HEUTE, imTarif: true },
      () => faktenquelle({ funktion: "F17", sicht: m, zeitraum: { von: HEUTE, bis: HEUTE } }),
    );
    const kz = fakten.filter((f) => f.feld === "kennzahl.wert" && f.ref && !f.ref.startsWith("plan."));
    expect(kz.length).toBeGreaterThanOrEqual(3);
    const ok = mitAufrufFaktenKontext(
      { sicht: m, heute: HEUTE, imTarif: true },
      () => gegenrechnung({ ausgabe: { text: "Konflikt erkannt." }, paket: { funktion: "F17", zeitraum: { von: HEUTE, bis: HEUTE }, fakten } }),
    );
    expect(ok.ok).toBe(true);

    const manipuliert = fakten.map((f) => (f.ref === "konflikte.anzahl" ? { ...f, wert: 99 } : f));
    const fail = mitAufrufFaktenKontext(
      { sicht: m, heute: HEUTE, imTarif: true },
      () => gegenrechnung({ ausgabe: { text: "Konflikt erkannt." }, paket: { funktion: "F17", zeitraum: { von: HEUTE, bis: HEUTE }, fakten: manipuliert } }),
    );
    expect(fail.ok).toBe(false);

    expect(regelKonflikteFakten({ ...m, vorgaben: [] })).toEqual([{ feld: "kennzahl.wert", ref: "konflikte.anzahl", wert: 0 }]);
  });
});

describe("Wave 25Z · 3. 54-F18 Gutachten.jsx Bestätigungsschritt", () => {
  it("erzwingt explizite 8-Credit-Freigabe nur für die KI-Zusammenfassung und lässt das deterministische Gutachten unberührt", () => {
    expect(GUTACHTEN_KI_CREDITS).toBe(8);
    expect(GUTACHTEN_UI.kiKnopf).toContain("8 Credits");
    expect(GUTACHTEN_UI.kiFreigeben).toContain("8 Credits");
    const quelle = readFileSync(path.join(WURZEL, "src/ansichten/intelligence/Gutachten.jsx"), "utf8");
    expect(quelle).toContain("creditsFreigabe: GUTACHTEN_KI_CREDITS");
    expect(quelle).toContain('data-testid="gutachten-ki-bestaetigung"');
    expect(quelle).toContain('onClick={() => holen()}');
    expect(quelle).not.toMatch(/style=/);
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

    for (const bad of ["abc", "0", "-1", "1e1", "0x1", "0.01", "5.01", "999"]) {
      const env = basisBudgetEnv({ [GEMINI_ENV_NAMEN.eurJeUsd]: bad });
      const b = geminiProduktivBudgetAusEnv(env);
      expect(b.budgetFehler, bad).toBe(true);
      expect(b.effektivesMonatsBudgetEuro, bad).toBe(0);
      expect(geminiLaufzeitStatus(env, () => FESTE_ZEIT_MS).bereit, bad).toBe(false);
    }
  });

  it("bindet geminiGuthabenPlan ein und löst Profil-Modelle dynamisch auf", () => {
    const b = geminiProduktivBudgetAusEnv(basisBudgetEnv({ [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "2.5" }));
    expect(b.budgetFehler).toBe(true);
    expect(b.effektivesMonatsBudgetEuro).toBe(0);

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
  it("normalisiert betriebKey in batch-lauf.mjs (0 / '0' / '00' / undefined identisch)", async () => {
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
    const d = await batch.starten({ rolle: "leitung", person: "lt", bestand: "raum-1" }, spec);
    await batch.warten({ rolle: "leitung", person: "lt", bestand: "raum-1", betrieb: 0 }, a.id);
    expect(a.neu).toBe(true);
    expect([b.id, c.id, d.id]).toEqual([a.id, a.id, a.id]);
    expect([b.neu, c.neu, d.neu]).toEqual([false, false, false]);
  });

  it("liests ki:zaehler:roll in ki-loeschkontrolle uebersichtHandler fail-soft aus", async () => {
    const map = new Map();
    map.set("ki:zaehler:roll", {
      v: 2,
      betriebe: {
        "0123456789abcdef": { monat: MONAT, tag: HEUTE, crMonat: 42, crTag: 5, kMonat: 1000 },
      },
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
  });
});
