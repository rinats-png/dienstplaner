/* ==========================================================================
   INTELLIGENCE STUFE 2 — MODELLKATALOG UND KOSTENRECHNER (Registry mit Fundstellen)

   Koordination 03.12.2026:
   - Modellkennungen und Preise NUR aus der offiziellen Anthropic-Doku, mit Fundstelle (URL und Abrufdatum)
     im Register. Nichts aus dem Gedächtnis. Das persönliche Claude-Code-Abo ist kein Kunden-Backend.
   - Das Register läuft ohne Schlüssel und ohne AVV vollständig dunkel (keine Umgebung, kein Netz).
   - Unbestätigte Werte (z. B. Wechselkurs) sind als „unbestätigt“ markiert und konfigurierbar; das €-Budget
     rechnet konservativ (höchste Preisstufe, Aufschlag, aufgerundet).
   ========================================================================== */

import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import {
  MODELLKATALOG, QUELLEN, ABRUFDATUM, PREISFAKTOREN, WECHSELKURS_VORGABE,
  katalogPruefen, registryAusKatalog, erzeugeKostenrechner,
} from "../server/lib/intelligence/anbieter/modellkatalog.mjs";
import { registryPruefen } from "../server/lib/intelligence/gateway/registry.mjs";
import { EINGABE_GRENZEN } from "../server/lib/intelligence/gateway/limits.mjs";
import { MIKRO_JE_EURO } from "../server/lib/intelligence/gateway/credits.mjs";

const QUELLTEXT = readFileSync(new URL("../server/lib/intelligence/anbieter/modellkatalog.mjs", import.meta.url), "utf8");

describe("Katalog: nur belegte Kennungen und Preise (Fundstelle je Eintrag)", () => {
  it("Fundstellen sind offizielle Doku-Seiten mit Abrufdatum 2026-12-03", () => {
    expect(ABRUFDATUM).toBe("2026-12-03");
    expect(QUELLEN.preise).toBe("https://platform.claude.com/docs/en/about-claude/pricing");
    expect(QUELLEN.modelle).toBe("https://platform.claude.com/docs/en/models/overview");
  });
  it("genau drei Stufen: Haiku 5.5, Sonnet 5.5, Opus 5.5 mit den Preisen der Doku (USD je MTok)", () => {
    expect(Object.keys(MODELLKATALOG).sort()).toEqual(["claude-haiku-5-5", "claude-opus-5-5", "claude-sonnet-5-5"]);
    expect(MODELLKATALOG["claude-haiku-5-5"]).toMatchObject({ stufe: 1, eingabeUsdJeMTok: 0.5, ausgabeUsdJeMTok: 2.5, bestaetigt: true });
    expect(MODELLKATALOG["claude-sonnet-5-5"]).toMatchObject({ stufe: 2, eingabeUsdJeMTok: 2, ausgabeUsdJeMTok: 10, bestaetigt: true });
    expect(MODELLKATALOG["claude-opus-5-5"]).toMatchObject({ stufe: 3, eingabeUsdJeMTok: 4, ausgabeUsdJeMTok: 20, bestaetigt: true });
  });
  it("jeder Eintrag trägt Preis- und Modell-Fundstelle mit Abrufdatum; Haiku: konservativ die Stufe über 100.000 Token", () => {
    for (const [id, e] of Object.entries(MODELLKATALOG)) {
      expect(e.quelle, id).toEqual({ preis: QUELLEN.preise, kennung: QUELLEN.modelle, abgerufen: ABRUFDATUM });
      expect(Object.isFrozen(e), id).toBe(true);
    }
    expect(MODELLKATALOG["claude-haiku-5-5"].hinweis).toMatch(/100[.\s]?000/);
  });
  it("Katalog und Einträge sind eingefroren; der Katalog besteht die eigene Prüfung", () => {
    expect(Object.isFrozen(MODELLKATALOG)).toBe(true);
    expect(() => katalogPruefen(MODELLKATALOG)).not.toThrow();
  });
  it("Preisfaktor Datenresidenz 1,1 belegt; Wechselkurs ist ausdrücklich unbestätigt (keine Anthropic-Fundstelle)", () => {
    expect(PREISFAKTOREN.datenresidenzUs).toEqual({ faktor: 1.1, quelle: `${QUELLEN.preise}#data-residency-pricing`, abgerufen: ABRUFDATUM });
    expect(WECHSELKURS_VORGABE).toMatchObject({ euroJeUsd: 1, bestaetigt: false, quelle: null });
  });
  it("katalogPruefen lehnt ab: fremde Felder, Kennung als Adresse, Preis 0/negativ/Text, Quelle außerhalb der Doku, Datum kaputt, doppelte Stufe, Lücke", () => {
    const gut = { "claude-haiku-5-5": MODELLKATALOG["claude-haiku-5-5"] };
    const mit = (id, o) => ({ [id]: { ...MODELLKATALOG["claude-haiku-5-5"], ...o } });
    const schlecht = [
      null, [], {}, mit("https://x", {}), mit("claude-haiku-5-5", { eingabeUsdJeMTok: 0 }), mit("claude-haiku-5-5", { ausgabeUsdJeMTok: -1 }),
      mit("claude-haiku-5-5", { eingabeUsdJeMTok: "0.5" }), mit("claude-haiku-5-5", { extra: 1 }), mit("claude-haiku-5-5", { stufe: 4 }),
      mit("claude-haiku-5-5", { bestaetigt: "ja" }), mit("claude-haiku-5-5", { quelle: { preis: "https://example.com/preise", kennung: QUELLEN.modelle, abgerufen: ABRUFDATUM } }),
      mit("claude-haiku-5-5", { quelle: { preis: QUELLEN.preise, kennung: QUELLEN.modelle, abgerufen: "gestern" } }),
      { ...gut, "claude-haiku-4-5": { ...MODELLKATALOG["claude-haiku-5-5"] } },                  // Stufe 1 doppelt
      { "claude-sonnet-5-5": MODELLKATALOG["claude-sonnet-5-5"] },                               // Stufe 1 fehlt
    ];
    for (const k of schlecht) expect(() => katalogPruefen(k), JSON.stringify(k)?.slice(0, 90)).toThrow();
    expect(() => katalogPruefen(gut)).not.toThrow();
  });
});

describe("Registry aus dem Katalog", () => {
  it("Stufe → Kennung aus dem Katalog; echte Registry für das Gateway; Opus allein abschaltbar", () => {
    const r = registryAusKatalog({ version: "rr-2026-12-03" });
    expect(() => registryPruefen(r)).not.toThrow();
    expect([1, 2, 3].map((s) => r.modellFuer(s))).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"]);
    expect(r).toMatchObject({ modellOrt: "extern", hoechsteStufe: 3 });
    const ohneOpus = registryAusKatalog({ version: "rr-2", hoechsteStufe: 2 });
    expect(ohneOpus.hoechsteStufe).toBe(2);
    expect(ohneOpus.modellFuer(3)).toBe(null);
  });
  it("unbestätigte Einträge nur mit ausdrücklicher Zulassung", () => {
    const k = { ...MODELLKATALOG, "claude-haiku-5-5": { ...MODELLKATALOG["claude-haiku-5-5"], bestaetigt: false } };
    expect(() => registryAusKatalog({ version: "rr-3", katalog: k })).toThrow();
    expect(registryAusKatalog({ version: "rr-3", katalog: k, unbestaetigteZulassen: true }).modellFuer(1)).toBe("claude-haiku-5-5");
  });
  it("ungültige Angaben werfen (Version, Stufe 0/4, fremde Felder)", () => {
    for (const a of [undefined, {}, { version: "" }, { version: "rr", hoechsteStufe: 0 }, { version: "rr", hoechsteStufe: 4 }, { version: "rr", extra: 1 }])
      expect(() => registryAusKatalog(a), JSON.stringify(a)).toThrow();
  });
});

describe("Kostenrechner (konservativ, Mikroeuro, aufgerundet)", () => {
  const registry = registryAusKatalog({ version: "rr-k" });
  const grund = { registry, ausgabeTokenMax: 8000 };
  it("Höchstwert je Stufe: größte Eingabe × Eingabepreis + Ausgabegrenze × Ausgabepreis, × 1,1, × Kurs, aufgerundet", () => {
    const k = erzeugeKostenrechner(grund);
    const erwartet = (ein, aus) => Math.ceil(((EINGABE_GRENZEN.gross * ein + 8000 * aus) / 1e6) * 1.1 * 1 * MIKRO_JE_EURO - 1e-6);
    expect(k.kostenMaxJeStufe(1)).toBe(erwartet(0.5, 2.5));
    expect(k.kostenMaxJeStufe(2)).toBe(erwartet(2, 10));
    expect(k.kostenMaxJeStufe(3)).toBe(erwartet(4, 20));
    expect(k.kostenMaxJeStufe(1)).toBe(104_500);       // 0,0950 USD × 1,1 = 0,1045 €
    expect(k.kostenMaxJeStufe(3)).toBe(836_000);       // 0,7600 USD × 1,1 = 0,8360 €
    for (const s of [1, 2, 3]) expect(Number.isInteger(k.kostenMaxJeStufe(s))).toBe(true);
  });
  it("Stufe ohne Modell, unbekannte Kennung oder Unsinn → null (das Gateway sperrt dann, fail closed)", () => {
    const k = erzeugeKostenrechner({ ...grund, registry: registryAusKatalog({ version: "rr-o", hoechsteStufe: 2 }) });
    for (const s of [3, 0, 4, 1.5, "1", null]) expect(k.kostenMaxJeStufe(/** @type {any} */ (s)), String(s)).toBe(null);
  });
  it("Kurs und Aufschlag konfigurierbar; der Aufschlag sinkt nie unter 1", () => {
    const k = erzeugeKostenrechner({ ...grund, euroJeUsd: 0.95, aufschlag: 1.2 });
    expect(k.kostenMaxJeStufe(3)).toBe(Math.ceil(0.76 * 1.2 * 0.95 * MIKRO_JE_EURO - 1e-6));
    for (const falsch of [{ euroJeUsd: 0 }, { euroJeUsd: -1 }, { euroJeUsd: NaN }, { euroJeUsd: "1" }, { aufschlag: 0.9 }, { aufschlag: Infinity },
      { ausgabeTokenMax: 0 }, { ausgabeTokenMax: 1.5 }, { eingabeTokenMax: -1 }, { registry: {} }, { registry: undefined }, { extra: 1 }])
      expect(() => erzeugeKostenrechner({ ...grund, ...falsch }), JSON.stringify(falsch)).toThrow();
  });
  it("Istkosten aus der Nutzung (für spätere Abrechnung): aufgerundet, ohne Nutzung null", () => {
    const k = erzeugeKostenrechner(grund);
    expect(k.kostenIst(2, { eingabeToken: 1000, ausgabeToken: 500 })).toBe(Math.ceil(((1000 * 2 + 500 * 10) / 1e6) * 1.1 * MIKRO_JE_EURO - 1e-6));
    for (const n of [null, {}, { eingabeToken: -1, ausgabeToken: 0 }, { eingabeToken: 1, ausgabeToken: NaN }]) expect(k.kostenIst(2, /** @type {any} */ (n))).toBe(null);
    expect(k.kostenIst(9, { eingabeToken: 1, ausgabeToken: 1 })).toBe(null);
  });
  it("die Istkosten übersteigen nie den Höchstwert, solange die Nutzung in den Grenzen liegt", () => {
    const k = erzeugeKostenrechner(grund);
    for (const s of [1, 2, 3]) expect(k.kostenIst(s, { eingabeToken: EINGABE_GRENZEN.gross, ausgabeToken: 8000 })).toBeLessThanOrEqual(/** @type {number} */ (k.kostenMaxJeStufe(s)));
  });
  it("unbestätigte Preise nur mit Zulassung; sonst null", () => {
    const kat = { ...MODELLKATALOG, "claude-opus-5-5": { ...MODELLKATALOG["claude-opus-5-5"], bestaetigt: false } };
    const r = registryAusKatalog({ version: "rr-u", katalog: kat, unbestaetigteZulassen: true });
    expect(erzeugeKostenrechner({ ...grund, registry: r, katalog: kat }).kostenMaxJeStufe(3)).toBe(null);
    expect(erzeugeKostenrechner({ ...grund, registry: r, katalog: kat, unbestaetigteZulassen: true }).kostenMaxJeStufe(3)).toBeGreaterThan(0);
  });
});

describe("Dunkel ohne Schlüssel und ohne AVV", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it("das Modul liest keine Umgebung, ruft kein Netz, kennt keine Adresse und keinen Schlüssel", () => {
    expect(QUELLTEXT).not.toMatch(/process\.env|fetch\s*\(|import\s*\(|require\s*\(|node:(http|https|net|tls|dns|child_process)|anbieter-live|api\.anthropic|x-api-key|SCHLUESSEL/);
    expect(QUELLTEXT).toMatch(/Claude-Code-Abo/);   // Hinweis: kein Kunden-Backend
  });
  /* Das Gateway bleibt anbieterneutral (intelligence-gateway-grenzen: kein Anbietername in gateway/). Der Katalog liegt
     deshalb in intelligence/anbieter/ und wird von keinem Modul des Gateways, des Kerns oder der Funktionen importiert;
     er kommt erst mit der Verdrahtung (nach Betreiberfreigabe) von außen als Registry und Kostenrechner hinein. */
  it("Anbietername nur in intelligence/anbieter/; kein Gateway-, Kern- oder Funktionsmodul importiert den Katalog", () => {
    const wurzel = new URL("../server/lib/intelligence/", import.meta.url);
    for (const d of ["", "gateway/", "funktionen/", "hilfe/"]) {
      for (const f of readdirSync(new URL(d, wurzel)).filter((x) => x.endsWith(".mjs"))) {
        const q = readFileSync(new URL(d + f, wurzel), "utf8");
        expect(q, d + f).not.toMatch(/anbieter\/modellkatalog|from\s+["'][^"']*\/anbieter\//);
      }
    }
    expect(readdirSync(new URL("anbieter/", wurzel)).sort()).toEqual(["modellkatalog.mjs"]);
  });
  it("Registry und Rechner entstehen ohne Umgebung, ohne Schlüssel, ohne AVV — und ohne Netzaufruf", () => {
    const netz = vi.fn(() => { throw new Error("kein Netz erlaubt"); });
    vi.stubGlobal("fetch", netz);
    vi.stubEnv("CENTRIC_KI_ANBIETER_LIVE", "");
    vi.stubEnv("CENTRIC_KI_ANBIETER_SCHLUESSEL", "");
    const r = registryAusKatalog({ version: "rr-dunkel" });
    const k = erzeugeKostenrechner({ registry: r, ausgabeTokenMax: 8000 });
    expect(k.kostenMaxJeStufe(1)).toBeGreaterThan(0);
    expect(netz).not.toHaveBeenCalled();
  });
});

/* Hinweis W10 zu Stufe 2 (Info für Stufe 3) und L-30b: die Annahmen des Kostenrechners sind im Katalog vermerkt. */
describe("Kostenannahmen für den Live-Adapter", () => {
  it("Prompt-Caching ist nicht abgebildet; Eingabe-Obergrenze in Bytes + Zuschlag ist benannt", async () => {
    const { KOSTEN_ANNAHMEN } = await import("../server/lib/intelligence/anbieter/modellkatalog.mjs");
    expect(Object.isFrozen(KOSTEN_ANNAHMEN)).toBe(true);
    expect(KOSTEN_ANNAHMEN.promptCaching).toBe(false);
    expect(KOSTEN_ANNAHMEN.cacheHinweis).toMatch(/Cache-Token/);
    expect(KOSTEN_ANNAHMEN.eingabeObergrenze).toMatch(/EINGABE_ZUSCHLAG_TOKEN/);
  });
});
