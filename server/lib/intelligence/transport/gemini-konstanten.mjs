/* ==========================================================================
   INTELLIGENCE — GOOGLE-GEMINI-KONSTANTEN & BE-02-TARIFDECKEL

   Reines Datenmodul ohne `gateway/`-Importe, ohne Umgebungsvariablen und
   ohne Netzcode. Getrennt von `gemini-katalog.mjs`, damit reine Statusmodule
   keine Gateway-Dateien in den Server-Importgraphen ziehen (Strang C).
   ========================================================================== */

import { MIKRO_JE_EURO } from "../credits-vorgaben.mjs";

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

/** Verbindlicher Qualitäts-3-Stufen-Katalog (Stufe 2: Gemini Neon, Stufe 3: Gemini Carbon). Preise USD je 1M Token. */
export const GEMINI_MODELLKATALOG_QUALITAET = Object.freeze({
  "gemini-3.5-flash-lite": Object.freeze({
    stufe: 1,
    eingabeUsdJeMTok: 0.30,
    ausgabeUsdJeMTok: 2.50,
    bestaetigt: true,
    thinkingInAusgabe: true,
    quelle: GEMINI_QUELLE,
    hinweis: "Stufe 1: schnelle Erklärungen, Standardformulierungen, Zusammenfassungen, Klassifizierung (8 EUR / 1.000 Credits Deckel).",
  }),
  "gemini-4-neon": Object.freeze({
    stufe: 2,
    eingabeUsdJeMTok: 3.00,
    ausgabeUsdJeMTok: 15.00,
    bestaetigt: true,
    thinkingInAusgabe: true,
    quelle: GEMINI_QUELLE,
    hinweis: "Stufe 2 (Qualitätsprofil): Gemini Neon für anspruchsvolle Aufgaben (F3, F13, F18) und Eskalationen.",
  }),
  "gemini-4-carbon": Object.freeze({
    stufe: 3,
    eingabeUsdJeMTok: 4.00,
    ausgabeUsdJeMTok: 20.00,
    bestaetigt: true,
    thinkingInAusgabe: true,
    quelle: GEMINI_QUELLE,
    hinweis: "Stufe 3 (Qualitätsprofil): Gemini Carbon für komplexe Gutachten, Regelkonflikte und Eskalationen.",
  }),
});

/** Wählt den Modellkatalog für das konfigurierte Profil (`"qualitaet"` oder `"standard"`). */
export function geminiKatalogFuerProfil(profil) {
  return typeof profil === "string" && profil.trim().toLowerCase() === "qualitaet"
    ? GEMINI_MODELLKATALOG_QUALITAET
    : GEMINI_MODELLKATALOG;
}

/** Verbindliche BE-02-Tarif- und Kostendeckel-Tabelle (§ 2, 03.12./11.12.2026). */
export const GEMINI_TARIF_DECKEL_BE02 = Object.freeze({
  intelligence: Object.freeze({ preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO, restEuro: 11 }),
  plus: Object.freeze({ preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO, restEuro: 19 }),
  max: Object.freeze({ preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO, restEuro: 54 }),
  zusatzpaket: Object.freeze({ preisNettoEuro: 15, credits: 500, budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO, restEuro: 11 }),
});
