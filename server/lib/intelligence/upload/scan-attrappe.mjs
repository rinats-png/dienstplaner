/* ==========================================================================
   INTELLIGENCE F7B — SCAN-ATTRAPPE (WP-I27, nur Tests und Entwicklung)

   Kein Virenscanner. Erkennt nur die synthetische Prüfkennung TESTBEFALL_KENNUNG im Inhalt (kein echtes Schadmuster). Modi bilden
   das Verhalten eines echten Scanners nach, auch das schlechte: Ausfall, Hänger, Unsinn, fremdes Objekt.
   ========================================================================== */
import { sha256 } from "./scan.mjs";
import { erzeugeMalwareScannerAdapter, erzeugeOcrPipelineAdapter } from "./adapter.mjs";

export const TESTBEFALL_KENNUNG = "CENTRIC-SYNTHETISCHER-TESTBEFALL-0001";
export const SCAN_ATTRAPPE_MODI = Object.freeze(["erkennt", "sauber", "befall", "fehler", "haengt", "kaputt", "unbekanntes_urteil", "fremder_hash", "leer"]);

export function erzeugeScanAttrappe(modus = "erkennt") {
  if (!SCAN_ATTRAPPE_MODI.includes(modus)) throw new Error("Scan-Attrappe: unbekannter Modus");
  const aufrufe = [];
  return {
    get aufrufe() { return aufrufe; },
    async pruefe(bytes, { signal } = {}) {
      aufrufe.push(Buffer.from(bytes));
      const h = sha256(bytes);
      switch (modus) {
        case "erkennt": return { urteil: Buffer.from(bytes).includes(Buffer.from(TESTBEFALL_KENNUNG)) ? "befall" : "sauber", sha256: h };
        case "sauber": return { urteil: "sauber", sha256: h };
        case "befall": return { urteil: "befall", sha256: h };
        case "fehler": throw new Error("Scanner nicht erreichbar: Dateiinhalt Anna Weberknecht");
        case "haengt": return new Promise((_, nein) => { if (signal) signal.addEventListener("abort", () => nein(new Error("abgebrochen"))); });
        case "kaputt": return "sauber";
        case "unbekanntes_urteil": return { urteil: "vermutlich sauber", sha256: h };
        case "fremder_hash": return { urteil: "sauber", sha256: sha256(Buffer.from("anderes Objekt")) };
        case "leer": return null;
        default: throw new Error("Modus");
      }
    },
  };
}

/* ==========================================================================
   NUR FÜR UNIT-/INTEGRATIONSTESTS — NIEMALS IN PRODUKTION VERDRAHTEN!
   ========================================================================== */

/** Deterministischer Test-Malware-Adapter über `scan-attrappe.mjs` (nur Tests). */
export function erzeugeTestMalwareScannerAdapter({ modus = "erkennt" } = {}) {
  const attrappe = erzeugeScanAttrappe(modus);
  const adapter = erzeugeMalwareScannerAdapter({
    name: "test_attrappe",
    scanFn: (bytes, opts) => attrappe.pruefe(bytes, opts),
  });
  return Object.freeze({
    ...adapter,
    get aufrufe() { return attrappe.aufrufe; },
  });
}

/** Deterministischer Test-OCR-Adapter (nur Tests; respektiert sämtliche Gates unverändert). */
export function erzeugeTestOcrPipelineAdapter({ ergebnis = { zeilen: [] }, ...gates } = {}) {
  const aufrufe = [];
  const adapter = erzeugeOcrPipelineAdapter({
    ...gates,
    ocrFn: async (eingabe) => {
      aufrufe.push({ mime: eingabe.mime, laenge: eingabe.bytes.length, mandant: eingabe.mandant, zeroTraining: eingabe.zeroTraining, loeschfristTage: eingabe.loeschfristTage });
      return Object.freeze({ status: "ok", ausgabe: ergebnis });
    },
  });
  return Object.freeze({
    ...adapter,
    get aufrufe() { return aufrufe; },
  });
}
