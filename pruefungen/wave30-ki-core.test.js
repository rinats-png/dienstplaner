/* ==========================================================================
   WAVE 30 — CENTRIC INTELLIGENCE (53, 54-F1..F18, 55-F7A)

   Prüft gezielt die in Wave 30 geschlossenen Lücken und Paritätsinvarianten:
   1. 1:1-Parität zwischen GEMINI_FUNKTIONS_KATALOG_19, STARTSTUFE (insb. F8,
      F13, F16, F17, F18) und FUNKTIONS_TOKEN_LIMITS (inkl. doppelteCodes,
      fehlendInTokenLimits, Ausschluss von 55-F7B/58, Standard-Literal
      "gemini-4-hydrogen" vs. Qualitätsprofil "gemini-4-neon"/"gemini-4-carbon").
   2. Klare Statusunterscheidung vorgesehen vs. hinterlegt vs. authentifiziert
      in gemini-status.mjs, developer-api.mjs, gemini-dispatcher.mjs und
      Betreiberübersicht — ohne Geheimnisausgabe, ohne bezahlte Netzaufrufe.
   3. Fail-closed Defaults (CENTRIC_KI_ANBIETER_LIVE=aus,
      CENTRIC_GEMINI_GLOBAL_FREIGABE=aus) in hilfeGateway(),
      laufenderKiDispatcher() und Batch-Nachtlauf.
   4. 54-F11/F12: ehrliche nichtBewertet-Ausweisung (inkl. keine Gleichsetzung
      von kontoGrenzeHart mit ueberstundengrenze).
   5. 54-F4/F11: Kalenderprüfung in batch-nachtlauf.mjs (2026-02-31 →
      KI_EINGABE) und ehrliches Feld konfiguriert in batch-nachtlauf-takt.mjs.
   ========================================================================== */

import { describe, it, expect, afterEach, vi } from "vitest";
import { STARTSTUFE, startstufe, stufenKette } from "../server/lib/intelligence/gateway/router.mjs";
import { FUNKTIONS_TOKEN_LIMITS, funktionsTokenLimit } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import {
  GEMINI_ENV_NAMEN,
  GEMINI_FUNKTIONS_KATALOG_19,
  GEMINI_SCHLUESSEL_STATUS,
  geminiBetreiberUebersicht,
  geminiFunktionsKatalogFuerProfil,
  geminiLaufzeitStatus,
} from "../server/lib/intelligence/transport/gemini-status.mjs";
import {
  geminiAktivierungsVorpruefung,
  geminiKatalogParitaetPruefen,
  erzeugeGeminiFunktionsDispatcher,
} from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { geminiDeveloperApiBereitschaft } from "../server/lib/intelligence/konfig/developer-api.mjs";
import { hilfeGateway, laufenderKiDispatcher } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { erzeugeBatchNachtlauf } from "../server/lib/intelligence/funktionen/batch-nachtlauf.mjs";
import { erzeugeBatchNachtlaufTakt } from "../server/lib/intelligence/transport/batch-nachtlauf-takt.mjs";
import {
  LEITSTAND_NICHT_BEWERTET,
  LEITSTAND_NICHT_BEWERTET_GRUENDE,
  abschlussPruefliste,
  fruehwarnungen,
} from "../server/lib/leitstand-hinweise.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";

const FESTE_ZEIT_MS = Date.parse("2026-12-27T08:00:00.000Z");
const SYNTH_KEY = ["w30", "synth", "nur", "test", "0123456789abcdef"].join("-");
const SYNTH_ALIAS_HEX = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1)).toString("hex");
const SYNTH_MAC_HEX = Buffer.from(Array.from({ length: 32 }, (_, i) => 200 - i)).toString("hex");
const SCHALTER_AN = { prozess: () => "an", laufzeit: () => "an" };

function basisEnv(extra = {}) {
  return {
    [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
    [GEMINI_ENV_NAMEN.profil]: "qualitaet",
    [GEMINI_ENV_NAMEN.liveSchalter]: "aus",
    [GEMINI_ENV_NAMEN.globalFreigabe]: "aus",
    [GEMINI_ENV_NAMEN.schluessel]: SYNTH_KEY,
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "67.50",
    [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "111.06",
    [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "41.06",
    [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "70",
    [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "2.50",
    [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "20",
    [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
    [SCHLUESSEL_NAMEN.alias]: SYNTH_ALIAS_HEX,
    [SCHLUESSEL_NAMEN.mac]: SYNTH_MAC_HEX,
    ...extra,
  };
}

function testBetrieb() {
  const m = baueLeerenBetrieb({
    name: "W30 Test",
    branche: "pflege",
    email: "w30@example.org",
    land: "HE",
    raum: "w30-raum",
  }).mandanten[0];
  m.id = "m-w30";
  m.status = "aktiv";
  m.einstellungen = { ...m.einstellungen, kontoGrenzeHart: 10 };
  return m;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Wave 30 · 53 Parität (STARTSTUFE, Katalog 19 & FUNKTIONS_TOKEN_LIMITS)", () => {
  it("prüft 1:1-Parität inkl. F8, F13, F16, F17, F18 ohne doppelteCodes/fehlendInTokenLimits und bewahrt Hydrogen/Neon", () => {
    const p = geminiKatalogParitaetPruefen();
    expect(p.ok).toBe(true);
    expect(p.anzahlGesamt).toBe(19);
    expect(p.anzahlFunktionen).toBe(18);
    expect(p.doppelteCodes).toEqual([]);
    expect(p.fehlendImKatalog).toEqual([]);
    expect(p.fehlendInStartstufe).toEqual([]);
    expect(p.fehlendInTokenLimits).toEqual([]);
    expect(p.stufenAbweichungen).toEqual([]);
    expect(p.lokaleWegeAusgeschlossen).toBe(true);

    const erwartetStufen = { F8: 1, F13: 2, F16: 1, F17: 1, F18: 2 };
    for (const [code, stufe] of Object.entries(erwartetStufen)) {
      expect(STARTSTUFE[code], code).toBe(stufe);
      expect(startstufe(code), code).toBe(stufe);
      expect(stufenKette(code, 3)[0], code).toBe(stufe);
      expect(funktionsTokenLimit(code), code).not.toBeNull();
    }
    for (const code of Object.keys(STARTSTUFE)) {
      expect(Object.hasOwn(FUNKTIONS_TOKEN_LIMITS, code), code).toBe(true);
    }
    expect(Object.hasOwn(FUNKTIONS_TOKEN_LIMITS, "F7B")).toBe(true);
    expect(Object.hasOwn(STARTSTUFE, "F7B")).toBe(false);

    // Standard-Literal "gemini-4-hydrogen" bleibt unberührt; Qualitätsprofil löst dynamisch auf Neon auf
    expect(GEMINI_FUNKTIONS_KATALOG_19.find((e) => e.code === "F13")?.modell).toBe("gemini-4-hydrogen");
    expect(GEMINI_FUNKTIONS_KATALOG_19.find((e) => e.code === "F18")?.modell).toBe("gemini-4-hydrogen");
    const qual = geminiFunktionsKatalogFuerProfil("qualitaet");
    expect(qual.find((e) => e.code === "F13")?.modell).toBe("gemini-4-neon");
    expect(qual.find((e) => e.code === "F18")?.modell).toBe("gemini-4-neon");
  });
});

describe("Wave 30 · Statusunterscheidung vorgesehen vs. hinterlegt vs. authentifiziert (ohne Secrets/Netz)", () => {
  it("unterscheidet vorgesehen (leer/Whitespace/Formatfehler) vs. hinterlegt und behauptet nie authentifiziert", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(GEMINI_SCHLUESSEL_STATUS).toEqual(["vorgesehen", "hinterlegt", "authentifiziert"]);

    // 1. Leer & Whitespace → vorgesehen ohne Formatfehler
    for (const wert of [undefined, "", "   "]) {
      const env = basisEnv();
      if (wert === undefined) delete env[GEMINI_ENV_NAMEN.schluessel];
      else env[GEMINI_ENV_NAMEN.schluessel] = wert;
      const st = geminiLaufzeitStatus(env, () => FESTE_ZEIT_MS);
      expect(st.schluesselStatus).toBe("vorgesehen");
      expect(st.schluesselFormatFehler).toBe(false);
      expect(st.authentifiziert).toBe(false);
      expect(st.authentifizierungStatus).toBe("nicht_geprueft");
      expect(st.fehlend).toContain("SCHLUESSEL_FEHLT");
      expect(st.bereit).toBe(false);

      const br = geminiDeveloperApiBereitschaft(env, () => FESTE_ZEIT_MS);
      expect(br.schluesselStatus).toBe("vorgesehen");
      expect(br.schluesselFormatFehler).toBe(false);
      expect(br.authentifiziert).toBe(false);
      expect(br.pruefpunkte.find((x) => x.id === "SCHLUESSEL_HINTERLEGT")?.hinweis).toMatch(/vorgesehen.*noch nicht hinterlegt/i);
      expect(br.pruefpunkte.find((x) => x.id === "SCHLUESSEL_AUTHENTIFIZIERT")?.status).toBe("NOT_RUN");
    }

    // 2. Zu kurz / SA-JSON auf gemini_generate → vorgesehen mit Formatfehler, ohne Wert/Länge auszugeben
    for (const kurz of ["zu-kurz-123", '{"type":"service_account","private_key":"x"}']) {
      const env = basisEnv({ [GEMINI_ENV_NAMEN.schluessel]: kurz });
      const st = geminiLaufzeitStatus(env, () => FESTE_ZEIT_MS);
      expect(st.schluesselStatus).toBe("vorgesehen");
      expect(st.schluesselFormatFehler).toBe(true);
      expect(st.authentifiziert).toBe(false);
      expect(JSON.stringify(st)).not.toContain(kurz);

      const br = geminiDeveloperApiBereitschaft(env, () => FESTE_ZEIT_MS);
      expect(br.pruefpunkte.find((x) => x.id === "SCHLUESSEL_HINTERLEGT")?.hinweis).toMatch(/Mindestanforderung nicht/i);
      expect(JSON.stringify(br)).not.toContain(kurz);
    }

    // 3. Formal gültiger Schlüssel, Gates weiterhin aus → hinterlegt, aber NICHT authentifiziert
    const envZu = basisEnv();
    const stZu = geminiLaufzeitStatus(envZu, () => FESTE_ZEIT_MS);
    expect(stZu.schluesselStatus).toBe("hinterlegt");
    expect(stZu.schluesselFormatFehler).toBe(false);
    expect(stZu.authentifiziert).toBe(false);
    expect(stZu.authentifizierungStatus).toBe("nicht_geprueft");
    expect(stZu.bereit).toBe(false);
    expect(stZu.fehlend).toContain("LIVE_SCHALTER_AUS");
    expect(stZu.fehlend).toContain("EU_RESIDENZ_FEHLT");

    const ue = geminiBetreiberUebersicht({ env: envZu });
    expect(ue.status.schluesselStatus).toBe("hinterlegt");
    expect(ue.status.authentifiziert).toBe(false);
    const vp = geminiAktivierungsVorpruefung(envZu);
    expect(vp.bereit).toBe(false);
    expect(vp.status.schluesselStatus).toBe("hinterlegt");
    expect(vp.status.authentifiziert).toBe(false);
    expect(vp.hinweise.some((h) => /formal hinterlegt.*offline nicht authentifiziert/i.test(h))).toBe(true);

    const vpLeer = geminiAktivierungsVorpruefung({});
    expect(vpLeer.hinweise.some((h) => /nur vorgesehen/i.test(h))).toBe(true);

    const brHinterlegt = geminiDeveloperApiBereitschaft(envZu, () => FESTE_ZEIT_MS);
    expect(brHinterlegt.schluesselStatus).toBe("hinterlegt");
    expect(brHinterlegt.authentifiziert).toBe(false);
    expect(brHinterlegt.pruefpunkte.find((x) => x.id === "SCHLUESSEL_HINTERLEGT")?.status).toBe("PASS");
    expect(brHinterlegt.pruefpunkte.find((x) => x.id === "SCHLUESSEL_HINTERLEGT")?.hinweis).toMatch(/nicht beim Anbieter authentifiziert/i);
    expect(brHinterlegt.pruefpunkte.find((x) => x.id === "SCHLUESSEL_AUTHENTIFIZIERT")?.status).toBe("NOT_RUN");

    for (const obj of [stZu, ue, vp, brHinterlegt]) {
      const json = JSON.stringify(obj);
      expect(json).not.toContain(SYNTH_KEY);
      expect(json).not.toContain(SYNTH_ALIAS_HEX);
      expect(json).not.toContain(SYNTH_MAC_HEX);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("erweitert Dispatcher-Status ohne Live-Authentifizierungsbehauptung und hält Default-Gates zu", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(hilfeGateway()).toBeNull();
    expect(laufenderKiDispatcher()).toBeNull();

    const env = basisEnv({
      [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
      [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
    });
    const disp = erzeugeGeminiFunktionsDispatcher({
      env,
      schluesselbund: erzeugeSchluesselbund({ env }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
      versionen: { engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" },
      ladeBestand: async () => ({ version: 1, mandanten: [testBetrieb()] }),
      tarifFuer: () => "max",
      betriebAktiv: () => true,
      schalter: SCHALTER_AN,
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: "", credits: 0, kostenTag: 0 } },
      fetchFn: fetchSpy,
      jetzt: () => FESTE_ZEIT_MS,
    });
    expect(disp).not.toBeNull();
    const st = disp.status();
    expect(st.schluesselStatus).toBe("hinterlegt");
    expect(st.authentifiziert).toBe(false);
    expect(st.authentifizierungStatus).toBe("nicht_geprueft");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("Wave 30 · 54-F11/F12 (nichtBewertet) & 54-F4/F11 (batch-nachtlauf readiness)", () => {
  it("hält nichtBewertet in F11 und F12 ehrlich getrennt (kontoGrenzeHart != ueberstundengrenze)", () => {
    const m = testBetrieb();
    const f11 = fruehwarnungen(m, "2026-12-27");
    expect(f11.ok).toBe(true);
    expect(f11.nichtBewertet).toEqual([...LEITSTAND_NICHT_BEWERTET.F11]);
    expect(f11.nichtBewertet).toContain("ueberstundengrenze");

    const f12 = abschlussPruefliste(m, "2026-12");
    expect(f12.ok).toBe(true);
    expect(f12.nichtBewertet).toEqual([...LEITSTAND_NICHT_BEWERTET.F12]);
    for (const k of [...LEITSTAND_NICHT_BEWERTET.F11, ...LEITSTAND_NICHT_BEWERTET.F12]) {
      expect(typeof LEITSTAND_NICHT_BEWERTET_GRUENDE[k], k).toBe("string");
      expect(LEITSTAND_NICHT_BEWERTET_GRUENDE[k].length, k).toBeGreaterThan(10);
    }
  });

  it("weist unmögliche Kalendertage in batch-nachtlauf.mjs fail-closed ab", async () => {
    const betriebeSpy = vi.fn(() => []);
    const lauf = erzeugeBatchNachtlauf({
      batch: { starten: vi.fn(), warten: vi.fn(), ergebnis: vi.fn(), verwerfen: vi.fn() },
      hauptbuch: { lesen: vi.fn(), schreiben: vi.fn() },
      ablage: { speichern: vi.fn() },
      schalter: SCHALTER_AN,
      prozessSchalter: "an",
    });
    const erg = await lauf.laufen({ heute: "2026-02-31", betriebe: betriebeSpy });
    expect(erg.abbruch).toBe("KI_EINGABE");
    expect(betriebeSpy).not.toHaveBeenCalled();
  });

  it("weist konfiguriert im Status von batch-nachtlauf-takt.mjs ehrlich aus", () => {
    const unkonfig = erzeugeBatchNachtlaufTakt({
      env: { CENTRIC_KI_NACHTLAUF_AN: "1" },
    });
    expect(unkonfig.status().aktiv).toBe(true);
    expect(unkonfig.status().konfiguriert).toBe(false);

    const konfig = erzeugeBatchNachtlaufTakt({
      env: { CENTRIC_KI_NACHTLAUF_AN: "1" },
      betriebe: () => [],
      nachtlauf: { laufen: async () => ({ eingeplant: 0, uebersprungen: 0, fertig: 0, offen: 0, aufgegeben: 0, entfallen: 0, abbruch: null }) },
    });
    expect(konfig.status().aktiv).toBe(true);
    expect(konfig.status().konfiguriert).toBe(true);
  });
});
