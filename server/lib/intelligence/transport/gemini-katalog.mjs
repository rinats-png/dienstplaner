/* ==========================================================================
   INTELLIGENCE — OFFIZIELLER GOOGLE-GEMINI-MODELLKATALOG & BE-02-TARIFDECKEL

   Verbindliche Betreiberentscheidung BE-02 (24.12.2026): Google Gemini API
   ersetzt Anthropic Claude Haiku/Sonnet/Opus für alle 19 UB-03-BE02-Funktionen.
   Modellkennungen und Tokenpreise stammen aus der offiziellen Google-Doku:

     Modelle:   https://ai.google.dev/gemini-api/docs/models                 (abgerufen 2026-12-24)
     Preise:    https://ai.google.dev/gemini-api/docs/pricing                (abgerufen 2026-12-24)
     Vertex AI: https://cloud.google.com/vertex-ai/generative-ai/pricing     (abgerufen 2026-12-24)

   Wirtschaftliche Grundsätze:
   - Feste §-2-Tarife & harte API-Budgets (03.12./11.12.2026, unverändert):
       Intelligence      19,00 EUR / 1.000 Credits / max.  8,00 EUR API-Budget
       Intelligence Plus 39,00 EUR / 2.500 Credits / max. 20,00 EUR API-Budget
       Intelligence Max  89,00 EUR / 5.000 Credits / max. 35,00 EUR API-Budget
       Zusatzpaket       15,00 EUR /  +500 Credits / max. +4,00 EUR API-Budget
   - EU-Datenresidenz (`europe-west3`, Frankfurt auf Vertex AI): Faktor 1,10.
   - Konservativer Wechselkurs: 1,00 EUR/USD (betreiberseitig konfigurierbar).
   - Thinking-/Reasoning-Tokens zählen vollständig als Ausgabetoken;
     `promptCaching: false`, Cache-Tokens zählen vollständig als Eingabetoken.
   - Keine Umgebungsvariablen, kein Netz, keine Schlüssel; liegt bewusst
     außerhalb von `gateway/` und `anbieter/` (Modulgrenzen WP-I13).
   ========================================================================== */

import { erzeugeRegistry } from "../gateway/registry.mjs";
import { EINGABE_GRENZEN } from "../gateway/limits.mjs";
import { MIKRO_JE_EURO, CREDITS_JE_ART } from "../credits-vorgaben.mjs";

export const GEMINI_ABRUFDATUM = "2026-12-24";
export const GEMINI_QUELLEN = Object.freeze({
  modelle: "https://ai.google.dev/gemini-api/docs/models",
  preise: "https://ai.google.dev/gemini-api/docs/pricing",
  vertexPreise: "https://cloud.google.com/vertex-ai/generative-ai/pricing",
});

const GEMINI_QUELLE = Object.freeze({
  preis: GEMINI_QUELLEN.preise,
  kennung: GEMINI_QUELLEN.modelle,
  vertex: GEMINI_QUELLEN.vertexPreise,
  abgerufen: GEMINI_ABRUFDATUM,
});

/** Standard-3-Stufen-Katalog (Stufe 1 schnell, 2 Standard, 3 tief). Preise USD je 1M Token. */
export const GEMINI_MODELLKATALOG = Object.freeze({
  "gemini-3.5-flash-lite": Object.freeze({
    stufe: 1,
    eingabeUsdJeMTok: 0.30,
    ausgabeUsdJeMTok: 2.50,
    bestaetigt: true,
    thinkingInAusgabe: true,
    quelle: GEMINI_QUELLE,
    hinweis: "Stufe 1: schnelle Erklärungen, Standardformulierungen, Zusammenfassungen, Klassifizierung.",
  }),
  "gemini-4-hydrogen": Object.freeze({
    stufe: 2,
    eingabeUsdJeMTok: 1.50,
    ausgabeUsdJeMTok: 7.50,
    bestaetigt: true,
    thinkingInAusgabe: true,
    quelle: GEMINI_QUELLE,
    hinweis: "Stufe 2: anspruchsvolle Standardaufgaben (Variantenvergleiche, Ersatzvorschläge, Planungsunterstützung).",
  }),
  "gemini-4-carbon": Object.freeze({
    stufe: 3,
    eingabeUsdJeMTok: 4.00,
    ausgabeUsdJeMTok: 20.00,
    bestaetigt: true,
    thinkingInAusgabe: true,
    quelle: GEMINI_QUELLE,
    hinweis: "Stufe 3: komplexe Gutachten, schwierige Regelkonflikte, mehrdimensionale Analysen.",
  }),
});

/** Dokumentierte alternative Produktionsmodelle für zentrale Konfigurationswechsel. */
export const GEMINI_OPTIONEN = Object.freeze({
  "gemini-3.8-flash": Object.freeze({
    stufe: 2,
    eingabeUsdJeMTok: 1.50,
    ausgabeUsdJeMTok: 7.50,
    einfuehrungBis20261231: Object.freeze({ eingabeUsdJeMTok: 0.75, ausgabeUsdJeMTok: 3.75 }),
    bestaetigt: true,
    thinkingInAusgabe: true,
    quelle: GEMINI_QUELLE,
  }),
  "gemini-4-neon": Object.freeze({
    stufe: 3,
    eingabeUsdJeMTok: 3.00,
    ausgabeUsdJeMTok: 15.00,
    bestaetigt: true,
    thinkingInAusgabe: true,
    quelle: GEMINI_QUELLE,
  }),
});

/** Belegte Regionalfaktoren (EU regional endpoint auf Vertex AI = +10 %). */
export const GEMINI_PREISFAKTOREN = Object.freeze({
  datenresidenzEu: Object.freeze({
    faktor: 1.10,
    region: "europe-west3",
    quelle: GEMINI_QUELLEN.vertexPreise,
    abgerufen: GEMINI_ABRUFDATUM,
  }),
  global: Object.freeze({
    faktor: 1.0,
    region: "global",
    quelle: GEMINI_QUELLEN.preise,
    abgerufen: GEMINI_ABRUFDATUM,
  }),
});

/** Konservativer Wechselkurs (kein Google-Vertragswert; betreiberseitig überschreibbar). */
export const GEMINI_WECHSELKURS_VORGABE = Object.freeze({
  euroJeUsd: 1.0,
  bestaetigt: false,
  quelle: null,
  hinweis: "Konservativer Startwert 1,00 EUR/USD; über CENTRIC_KI_EUR_JE_USD anpassbar.",
});

/** Verbindliche BE-02-Tarif- und Kostendeckel-Tabelle (§ 2, 03.12./11.12.2026). */
export const GEMINI_TARIF_DECKEL_BE02 = Object.freeze({
  intelligence: Object.freeze({ preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO, restEuro: 11 }),
  plus: Object.freeze({ preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO, restEuro: 19 }),
  max: Object.freeze({ preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO, restEuro: 54 }),
  zusatzpaket: Object.freeze({ preisNettoEuro: 15, credits: 500, budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO, restEuro: 11 }),
});

/** Typische reale Anfragegröße für die Wirtschaftlichkeitsprüfung der Credits (Schnitt). */
const REFERENZ_TOKEN = Object.freeze({
  1: Object.freeze({ eingabe: 2_500, ausgabe: 600 }),
  2: Object.freeze({ eingabe: 6_000, ausgabe: 1_500 }),
  3: Object.freeze({ eingabe: 12_000, ausgabe: 3_000 }),
});

const KENNUNG = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const DATUM = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DOKU_PRAEFIXE = ["https://ai.google.dev/", "https://cloud.google.com/"];
const ganzePlus = (v) => Number.isInteger(v) && v > 0;
const preis = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1000;
const istDoku = (u) => typeof u === "string" && DOKU_PRAEFIXE.some((p) => u.startsWith(p));
const fehler = (was) => new Error(`Gemini-Modellkatalog ungültig: ${was}`);

/** Prüft einen Gemini-Katalog streng fail-closed (Stufen 1–3 lückenlos, offizielle Doku-Quellen). */
export function geminiKatalogPruefen(k) {
  if (!k || typeof k !== "object" || Array.isArray(k) || !Object.keys(k).length) {
    throw fehler("leer oder kein Objekt");
  }
  const stufen = new Map();
  for (const [id, e] of Object.entries(k)) {
    if (!KENNUNG.test(id)) throw fehler("Kennung");
    if (!e || typeof e !== "object" || Array.isArray(e)) throw fehler("Eintrag");
    if (![1, 2, 3].includes(e.stufe)) throw fehler("Stufe");
    if (!preis(e.eingabeUsdJeMTok) || !preis(e.ausgabeUsdJeMTok)) throw fehler("Preis");
    if (typeof e.bestaetigt !== "boolean") throw fehler("bestaetigt");
    if (!e.quelle || !istDoku(e.quelle.preis) || !istDoku(e.quelle.kennung) || !DATUM.test(String(e.quelle.abgerufen || ""))) {
      throw fehler("Fundstelle");
    }
    if (stufen.has(e.stufe)) throw fehler("Stufe doppelt");
    stufen.set(e.stufe, id);
  }
  const vorhanden = [...stufen.keys()].sort();
  if (vorhanden.some((s, i) => s !== i + 1)) throw fehler("Stufen lückenhaft");
  return stufen;
}

/** Erzeugt eine `erzeugeRegistry`-Instanz (modellOrt: "extern") aus dem Gemini-Katalog. */
export function geminiRegistryAusKatalog(a = {}) {
  const katalog = a.katalog ?? GEMINI_MODELLKATALOG;
  const stufen = geminiKatalogPruefen(katalog);
  const hoechste = a.hoechsteStufe ?? Math.max(...stufen.keys());
  if (![1, 2, 3].includes(hoechste) || !stufen.has(hoechste)) throw fehler("hoechsteStufe");
  /** @type {Record<string, string>} */
  const tabelle = {};
  for (let s = 1; s <= hoechste; s += 1) {
    const id = stufen.get(s);
    if (!katalog[id].bestaetigt && a.unbestaetigteZulassen !== true) {
      throw fehler(`Stufe ${s} unbestätigt`);
    }
    tabelle[String(s)] = id;
  }
  return erzeugeRegistry({
    version: a.version || `gemini-${GEMINI_ABRUFDATUM}`,
    modellOrt: "extern",
    stufen: tabelle,
  });
}

/**
 * Kostenrechner kompatibel zu `erzeugeGateway` (`kostenMaxJeStufe`, `kostenIst`).
 * Rundet konservativ auf ganze Mikroeuro AUF (`Math.ceil`), rechnet ohne Prompt-Caching.
 */
export function erzeugeGeminiKostenrechner(a) {
  if (!a || !a.registry || typeof a.registry.modellFuer !== "function") throw fehler("Registry");
  const katalog = a.katalog ?? GEMINI_MODELLKATALOG;
  geminiKatalogPruefen(katalog);
  const eingabeMax = a.eingabeTokenMax ?? EINGABE_GRENZEN.gross;
  const ausgabeMax = a.ausgabeTokenMax;
  const kurs = a.euroJeUsd ?? GEMINI_WECHSELKURS_VORGABE.euroJeUsd;
  const aufschlag = a.aufschlag ?? GEMINI_PREISFAKTOREN.datenresidenzEu.faktor;
  if (!ganzePlus(eingabeMax) || !ganzePlus(ausgabeMax)) throw fehler("Tokengrenze");
  if (!preis(kurs) || kurs > 5 || !preis(aufschlag) || aufschlag < 1 || aufschlag > 3) throw fehler("Faktor/Kurs");

  const rechneMikro = (eintrag, einTok, ausTok) => {
    const usd = (einTok * eintrag.eingabeUsdJeMTok + ausTok * eintrag.ausgabeUsdJeMTok) / 1_000_000;
    const exakt = usd * aufschlag * kurs * MIKRO_JE_EURO;
    return Math.ceil(Math.max(0, exakt - 1e-6));
  };

  const eintragFuerStufe = (stufe) => {
    const id = a.registry.modellFuer(stufe);
    if (!id || !Object.hasOwn(katalog, id)) return null;
    const e = katalog[id];
    if (!e.bestaetigt && a.unbestaetigteZulassen !== true) return null;
    return e;
  };

  return Object.freeze({
    promptCaching: false,
    kurs,
    aufschlag,
    /** Konservativer Höchstwert je Aufruf (Mikroeuro, für Vorab-Reservierung B9). */
    kostenMaxJeStufe(stufe, grenzen = null) {
      const e = eintragFuerStufe(stufe);
      if (!e) return Infinity;
      const ein = grenzen && ganzePlus(grenzen.maxEingabeTokens) ? grenzen.maxEingabeTokens : eingabeMax;
      const aus = grenzen && ganzePlus(grenzen.maxAusgabeTokens) ? grenzen.maxAusgabeTokens : ausgabeMax;
      return rechneMikro(e, ein, aus);
    },
    /** Tatsächliche Kosten nach Antwort (inkl. Thinking-/Cache-Tokens, oder null bei fehlenden Werten). */
    kostenIst(stufe, nutzung) {
      const e = eintragFuerStufe(stufe);
      if (!e || !nutzung || typeof nutzung !== "object") return null;
      const ein = nutzung.eingabeToken;
      const aus = nutzung.ausgabeToken;
      if (!Number.isInteger(ein) || ein < 0 || !Number.isInteger(aus) || aus < 0) return null;
      return rechneMikro(e, ein, aus);
    },
  });
}

/**
 * Prüft für einen BE-02-Tarif (oder `zusatzpaket`), ob sämtliche zugesagten Credits
 * unter dem verbindlichen API-Budget-Deckel im typischen Produktionsprofil wirtschaftlich nutzbar sind.
 * @param {"intelligence"|"plus"|"max"|"zusatzpaket"} tarifId
 * @param {{ euResidenz?: boolean, euroJeUsd?: number }} [opt]
 */
export function pruefeCreditWirtschaftlichkeit(tarifId, opt = {}) {
  if (!Object.hasOwn(GEMINI_TARIF_DECKEL_BE02, tarifId)) {
    return { ok: false, grund: "TARIF_UNBEKANNT" };
  }
  const t = GEMINI_TARIF_DECKEL_BE02[tarifId];
  const budgetMikro = "budgetMikroEuro" in t ? t.budgetMikroEuro : t.budgetErhoehungMikroEuro;
  const reg = geminiRegistryAusKatalog();
  const rechner = erzeugeGeminiKostenrechner({
    registry: reg,
    ausgabeTokenMax: 8_000,
    aufschlag: opt.euResidenz === false ? GEMINI_PREISFAKTOREN.global.faktor : GEMINI_PREISFAKTOREN.datenresidenzEu.faktor,
    euroJeUsd: opt.euroJeUsd ?? GEMINI_WECHSELKURS_VORGABE.euroJeUsd,
  });
  /** @type {Record<string, { creditsJeAufruf: number, kostenEuroJeAufruf: number, kostenJeCreditCent: number, maxAufrufeImBudget: number, decktVolleCredits: boolean }>} */
  const jeStufe = {};
  const crJeStufe = { 1: CREDITS_JE_ART.einfach, 2: CREDITS_JE_ART.erweitert, 3: CREDITS_JE_ART.tiefenanalyse };
  for (const stufe of [1, 2, 3]) {
    const ref = REFERENZ_TOKEN[stufe];
    const kostenMikro = rechner.kostenIst(stufe, { eingabeToken: ref.eingabe, ausgabeToken: ref.ausgabe });
    if (!Number.isFinite(kostenMikro) || kostenMikro === null || kostenMikro <= 0) {
      return { ok: false, grund: "KOSTEN_UNBEKANNT" };
    }
    const credits = crJeStufe[stufe];
    const maxAufrufe = Math.floor(budgetMikro / kostenMikro);
    jeStufe[`stufe${stufe}`] = {
      creditsJeAufruf: credits,
      kostenEuroJeAufruf: Number((kostenMikro / MIKRO_JE_EURO).toFixed(6)),
      kostenJeCreditCent: Number(((kostenMikro / credits) / 10_000).toFixed(4)),
      maxAufrufeImBudget: maxAufrufe,
      decktVolleCredits: maxAufrufe * credits >= t.credits,
    };
  }
  const alleAbgedeckt = Object.values(jeStufe).every((x) => x.decktVolleCredits);
  return Object.freeze({
    ok: true,
    tarifId,
    credits: t.credits,
    preisNettoEuro: t.preisNettoEuro,
    apiBudgetEuro: budgetMikro / MIKRO_JE_EURO,
    restEuroVorSonstigen: t.restEuro,
    alleStufenDeckenVolleCredits: alleAbgedeckt,
    jeStufe,
  });
}
