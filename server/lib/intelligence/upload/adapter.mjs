/* ==========================================================================
   INTELLIGENCE F7B — STECKBARE ADAPTER-VERTRÄGE FÜR SCANNER & OCR (W-P0A-F7B)

   Dieses Modul bleibt rein (kein Netz, keine Umgebung, kein Dateisystem, kein
   Gateway-Import, kein Anbietername). Konkrete Daemons oder externe
   Vision-/Texterkennungsdienste sind externe Betreiberentscheidungen
   (Schadsoftware-Scanner, DSFA E-26, BE-02 AVV/ZDR/Budget) und werden hier
   niemals still verdrahtet.

   FAIL-CLOSED-REGELN
   A1  Standard-Schadsoftware-Scanner ist immer `nicht_verbunden` mit
       `pruefe: null`, sodass `scannerKonfiguriert()` falsch liefert und die
       Quarantäne niemals still `geprueft` erreicht.
   A2  Ein verbundener Scanner-Adapter liefert nur ein validiertes Urteil
       (`sauber` | `befall`) mit passendem SHA-256 der übergebenen Bytes;
       Rohtexte oder Fehlermeldungen des Scanners verlassen den Adapter nie.
   A3  Standard-OCR-Pipeline ist immer `nicht_verbunden`; selbst mit gesetzter
       `ocrFn` bleibt sie `gesperrt`, solange nicht ALLE Tore erfüllt sind:
         - DSFA E-26 (`dsfaFreigabe === true`)
         - BE-02 (`freigabe === true`, `avvBestaetigt === true`,
           `zdrBestaetigt === true`, `apiBudgetFreigegeben === true`,
           endliches `monatsbudget > 0`)
         - Klarnamen-Live-Gate (`zeroTraining === true`, ganzzahlige
           `loeschfristTage` in `0..7`, optional injizierter
           `klarnamenGatePruefer` wie `klarnamenLiveGate` liefert `offen: true`
           und optionale `pruefeFreigabe()` bestätigt zur Laufzeit).
   A4  Deterministische Test-Adapter am Dateiende sind ausschließlich für
       Unit-/Integrationstests bestimmt und dürfen nie in Produktion verdrahtet
       werden.
   ========================================================================== */
import { createHash } from "node:crypto";
import { erzeugeScanAttrappe } from "./scan-attrappe.mjs";

export const ADAPTER_STATUS = Object.freeze({
  NICHT_VERBUNDEN: "nicht_verbunden",
  GESPERRT: "gesperrt",
  BEREIT: "bereit",
});

export const EXTERN_GATES_F7B = Object.freeze({
  malwareScanner: "scanner_daemon",
  dsfa: "E-26",
  visionBe02: "BE-02",
});

export const OCR_CODES = Object.freeze({
  NICHT_VERBUNDEN: "OCR_NICHT_VERBUNDEN",
  GATE_GESPERRT: "OCR_GATE_GESPERRT",
  DSFA_FEHLT: "OCR_DSFA_AUSSTEHEND",
  BE02_FEHLT: "OCR_BE02_AUSSTEHEND",
  KLARNAMEN_GATE: "OCR_KLARNAMEN_GATE_GESPERRT",
  EINGABE_UNGUELTIG: "OCR_EINGABE_UNGUELTIG",
  FEHLER: "OCR_FEHLER",
});

export class UploadOcrFehler extends Error {
  /** @param {string} code */
  constructor(code) {
    super("Texterkennung nicht verfügbar.");
    this.name = "UploadOcrFehler";
    this.code = Object.values(OCR_CODES).includes(code) ? code : OCR_CODES.FEHLER;
  }
}

const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");
const eigen = (o, k) => (o && typeof o === "object" && !Array.isArray(o) && Object.hasOwn(o, k) ? o[k] : undefined);

/** Standard-Malware-Scanner ohne Daemon: fail-closed (`pruefe: null`, nie `geprueft`). */
export function erzeugeStandardMalwareScannerAdapter() {
  const statusObj = Object.freeze({
    zustand: ADAPTER_STATUS.NICHT_VERBUNDEN,
    verbunden: false,
    grund: "SCANNER_NICHT_KONFIGURIERT",
  });
  return Object.freeze({
    art: "malwareScanner",
    name: "standard",
    zustand: ADAPTER_STATUS.NICHT_VERBUNDEN,
    verbunden: false,
    grund: "SCANNER_NICHT_KONFIGURIERT",
    pruefe: null,
    status: () => statusObj,
    pruefeStatus: () => statusObj,
  });
}

/**
 * Steckbarer Adapter-Vertrag für einen Schadsoftware-Scanner-Daemon.
 * Fehlt `scanFn`, wird der fail-closed Standard-Adapter zurückgegeben.
 * @param {{ scanFn?: ((bytes: Buffer, opts: { signal?: AbortSignal }) => Promise<unknown>) | null, name?: string }} [o]
 */
export function erzeugeMalwareScannerAdapter(o = {}) {
  const scanFn = eigen(o, "scanFn");
  if (typeof scanFn !== "function") return erzeugeStandardMalwareScannerAdapter();
  const rohName = eigen(o, "name");
  const name = typeof rohName === "string" && /^[a-z0-9_-]{1,32}$/i.test(rohName) ? rohName : "extern";
  const statusObj = Object.freeze({
    zustand: ADAPTER_STATUS.BEREIT,
    verbunden: true,
    grund: null,
  });

  async function pruefe(bytes, opts = {}) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 1) {
      throw new Error("SCAN_EINGABE_UNGUELTIG");
    }
    const kopie = Buffer.from(bytes);
    const sollHash = sha256Hex(kopie);
    const signal = opts && typeof opts === "object" ? opts.signal : undefined;
    let roh;
    try {
      roh = await scanFn(Buffer.from(kopie), { signal });
    } catch {
      throw new Error("SCAN_FEHLER");
    }
    if (!roh || typeof roh !== "object" || Array.isArray(roh)) throw new Error("SCAN_URTEIL_UNGUELTIG");
    const urteil = eigen(roh, "urteil");
    const hash = eigen(roh, "sha256");
    if (typeof hash !== "string" || hash !== sollHash) throw new Error("SCAN_HASH_ABWEICHUNG");
    if (urteil !== "sauber" && urteil !== "befall") throw new Error("SCAN_URTEIL_UNGUELTIG");
    return Object.freeze({ urteil, sha256: sollHash });
  }

  return Object.freeze({
    art: "malwareScanner",
    name,
    zustand: ADAPTER_STATUS.BEREIT,
    verbunden: true,
    grund: null,
    pruefe,
    status: () => statusObj,
    pruefeStatus: () => statusObj,
  });
}

/** Prüft, ob ein Scanner-Adapter betriebsbereit verbunden ist. */
export const istMalwareScannerBereit = (adapter) =>
  !!adapter
  && adapter.art === "malwareScanner"
  && adapter.verbunden === true
  && adapter.zustand === ADAPTER_STATUS.BEREIT
  && typeof adapter.pruefe === "function";

/**
 * Validiert `be02`- und `klarnamenGate`-Freigaben für eine OCR-/Vision-Pipeline (fail-closed).
 * @param {{
 *   ocrFn?: ((eingabe: { mime: string, bytes: Buffer, mandant: string, zeroTraining: true, loeschfristTage: number, signal?: AbortSignal }) => Promise<unknown>) | null,
 *   dsfaFreigabe?: boolean,
 *   be02?: { freigabe?: boolean, avvBestaetigt?: boolean, zdrBestaetigt?: boolean, apiBudgetFreigegeben?: boolean, monatsbudget?: number } | null,
 *   klarnamenGate?: { zeroTraining?: boolean, loeschfristTage?: number, pruefeFreigabe?: Function } | null,
 *   klarnamenGatePruefer?: ((konfig: unknown) => { offen?: boolean, zeroTraining?: boolean, loeschfristTage?: number | null }) | null,
 * }} [o]
 */
export function erzeugeOcrPipelineAdapter(o = {}) {
  const ocrFn = eigen(o, "ocrFn");
  const hatOcrFn = typeof ocrFn === "function";
  const dsfaOk = eigen(o, "dsfaFreigabe") === true;
  const be02 = eigen(o, "be02");
  const be02Freigabe = eigen(be02, "freigabe") === true;
  const avvOk = eigen(be02, "avvBestaetigt") === true;
  const zdrOk = eigen(be02, "zdrBestaetigt") === true;
  const budgetZahl = eigen(be02, "monatsbudget");
  const budgetOk = eigen(be02, "apiBudgetFreigegeben") === true
    && typeof budgetZahl === "number"
    && Number.isFinite(budgetZahl)
    && budgetZahl > 0;
  const be02Ok = be02Freigabe && avvOk && zdrOk && budgetOk;

  const knGate = eigen(o, "klarnamenGate");
  const knPruefer = eigen(o, "klarnamenGatePruefer");
  const pruefeFreigabe = eigen(knGate, "pruefeFreigabe");
  const pruefeFreigabeOk = pruefeFreigabe === undefined || typeof pruefeFreigabe === "function";
  const loeschfristRoh = eigen(knGate, "loeschfristTage");
  const eigenZeroTraining = eigen(knGate, "zeroTraining") === true;
  const eigenFristOk = typeof loeschfristRoh === "number"
    && Number.isInteger(loeschfristRoh)
    && loeschfristRoh >= 0
    && loeschfristRoh <= 7;

  let prueferErgebnis = null;
  if (typeof knPruefer === "function") {
    try {
      prueferErgebnis = knPruefer(knGate);
    } catch {
      prueferErgebnis = { offen: false, zeroTraining: false, loeschfristTage: null };
    }
  }
  const zeroTrainingOk = eigenZeroTraining && (!prueferErgebnis || eigen(prueferErgebnis, "zeroTraining") === true);
  const loeschfristOk = eigenFristOk && (!prueferErgebnis || (
    typeof eigen(prueferErgebnis, "loeschfristTage") === "number"
    && Number.isInteger(eigen(prueferErgebnis, "loeschfristTage"))
    && eigen(prueferErgebnis, "loeschfristTage") >= 0
    && eigen(prueferErgebnis, "loeschfristTage") <= 7
  ));
  const knGateOffen = zeroTrainingOk
    && loeschfristOk
    && pruefeFreigabeOk
    && (!prueferErgebnis || eigen(prueferErgebnis, "offen") === true);

  const bereit = hatOcrFn && dsfaOk && be02Ok && knGateOffen;
  const grund = bereit
    ? null
    : !hatOcrFn
      ? OCR_CODES.NICHT_VERBUNDEN
      : !dsfaOk
        ? OCR_CODES.DSFA_FEHLT
        : !be02Ok
          ? OCR_CODES.BE02_FEHLT
          : OCR_CODES.KLARNAMEN_GATE;

  const zustand = bereit
    ? ADAPTER_STATUS.BEREIT
    : hatOcrFn
      ? ADAPTER_STATUS.GESPERRT
      : ADAPTER_STATUS.NICHT_VERBUNDEN;

  const gates = Object.freeze({
    ocrAdapterVerbunden: hatOcrFn,
    dsfaE26: dsfaOk,
    be02Freigabe,
    be02Avv: avvOk,
    be02Zdr: zdrOk,
    be02ApiBudget: budgetOk,
    klarnamenZeroTraining: zeroTrainingOk,
    klarnamenLoeschfristOk: loeschfristOk,
    klarnamenGateOffen: knGateOffen,
  });

  const statusObj = Object.freeze({
    zustand,
    verbunden: hatOcrFn,
    bereit,
    grund,
    gates,
  });

  async function auswerten(eingabe) {
    if (!hatOcrFn) throw new UploadOcrFehler(OCR_CODES.NICHT_VERBUNDEN);
    if (!bereit) throw new UploadOcrFehler(grund || OCR_CODES.GATE_GESPERRT);
    if (!eingabe || typeof eingabe !== "object" || Array.isArray(eingabe)) {
      throw new UploadOcrFehler(OCR_CODES.EINGABE_UNGUELTIG);
    }
    const mime = eigen(eingabe, "mime");
    const bytes = eigen(eingabe, "bytes");
    const mandant = eigen(eingabe, "mandant");
    const signal = eigen(eingabe, "signal");
    if ((mime !== "application/pdf" && mime !== "image/png" && mime !== "image/jpeg")
      || !(bytes instanceof Uint8Array) || bytes.length < 1
      || typeof mandant !== "string" || !/^[0-9a-f]{12,64}$/.test(mandant)) {
      throw new UploadOcrFehler(OCR_CODES.EINGABE_UNGUELTIG);
    }
    if (signal && signal.aborted) throw new UploadOcrFehler(OCR_CODES.FEHLER);
    if (typeof pruefeFreigabe === "function") {
      let erlaubt = false;
      try {
        const erg = await pruefeFreigabe({ funktion: "F7B", enthaeltKlarnamen: true });
        erlaubt = erg === true || (!!erg && typeof erg === "object" && eigen(erg, "erlaubt") === true);
      } catch {
        erlaubt = false;
      }
      if (!erlaubt) throw new UploadOcrFehler(OCR_CODES.KLARNAMEN_GATE);
    }
    try {
      return await ocrFn({
        mime,
        bytes: Buffer.from(bytes),
        mandant,
        zeroTraining: true,
        loeschfristTage: loeschfristRoh,
        signal,
      });
    } catch (err) {
      if (err instanceof UploadOcrFehler) throw err;
      throw new UploadOcrFehler(OCR_CODES.FEHLER);
    }
  }

  return Object.freeze({
    art: "ocrPipeline",
    zustand,
    verbunden: hatOcrFn,
    bereit,
    grund,
    gates,
    status: () => statusObj,
    pruefeStatus: () => statusObj,
    auswerten,
  });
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
