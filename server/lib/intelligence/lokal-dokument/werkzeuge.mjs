/* ==========================================================================
   INTELLIGENCE F7B / 58 — SONDE FÜR DIE LOKALEN HILFSWERKZEUGE (0 €, ohne Netz)

   Stellt fest, ob auf diesem Host wirklich bereitstehen:
     - ClamAV   (clamdscan mit erreichbarem clamd, sonst clamscan)  → Schadsoftware-Prüfung
     - Tesseract (inkl. deutscher Sprachdaten „deu“)                → Texterkennung für Bilder/Scans
     - Poppler  (pdftotext, pdftoppm)                              → PDF-Text bzw. Rasterbild
   und liefert dafür FESTE Codes und FESTE deutsche Meldungen. Nie ein Pfad, nie ein Rohtext eines Werkzeugs
   (stdout/stderr), nie eine Versionszeichenfolge: die Antwort darf unverändert an die Oberfläche gehen.

   Kein Shell-Aufruf (execFile über pipeline.mjs), kurze Fristen, Ergebnis kurz zwischengespeichert
   (Erfolg länger als Misserfolg, damit eine nachträgliche Installation bald erkannt wird).
   Ein fehlendes Werkzeug öffnet nichts: ohne `bereit` gibt es weder Upload noch Auswertung (fail closed).
   ========================================================================== */
import { lokalAusfuehren, LokaleVerarbeitungFehler, LOKAL_CODES } from "./pipeline.mjs";
import { DATEIFORMAT_MATRIX } from "../upload/grenzen.mjs";

export const WERKZEUG_FORMAT_GRENZEN = DATEIFORMAT_MATRIX;

export const WERKZEUG_CODES = Object.freeze({
  CLAMAV_FEHLT: "LOKAL_CLAMAV_FEHLT",
  CLAMD_NICHT_ERREICHBAR: "LOKAL_CLAMD_NICHT_ERREICHBAR",
  TESSERACT_FEHLT: "LOKAL_TESSERACT_FEHLT",
  TESSERACT_SPRACHE_FEHLT: "LOKAL_TESSERACT_DEU_FEHLT",
  POPPLER_FEHLT: "LOKAL_POPPLER_FEHLT",
});

/** Feste Meldungen für Leitung/Betreiber (enthalten keine Daten des Hosts). */
export const WERKZEUG_MELDUNGEN = Object.freeze({
  LOKAL_CLAMAV_FEHLT: "Die Schadsoftware-Prüfung (ClamAV) ist auf diesem Server nicht installiert. Der Upload bleibt gesperrt, bis der Betreiber ClamAV bereitstellt.",
  LOKAL_CLAMD_NICHT_ERREICHBAR: "Der Virenscanner-Dienst (clamd) ist auf diesem Server nicht erreichbar. Der Upload bleibt gesperrt, bis der Betreiber den Dienst startet.",
  LOKAL_TESSERACT_FEHLT: "Die Texterkennung (Tesseract) ist auf diesem Server nicht installiert. Die Auswertung bleibt gesperrt, bis der Betreiber Tesseract bereitstellt.",
  LOKAL_TESSERACT_DEU_FEHLT: "Der Texterkennung fehlen die deutschen Sprachdaten (deu). Die Auswertung bleibt gesperrt, bis der Betreiber sie nachinstalliert.",
  LOKAL_POPPLER_FEHLT: "Die PDF-Werkzeuge (Poppler: pdftotext, pdftoppm) sind auf diesem Server nicht installiert. Die Auswertung bleibt gesperrt, bis der Betreiber sie bereitstellt.",
});

const SONDE_FRIST_MS = 5_000;
const SONDE_MAX_BYTES = 65_536;

/** true, wenn der Prozess gestartet werden konnte (egal mit welchem Exit-Code); false bei „nicht vorhanden“/Zeitüberschreitung. */
async function startbar(ausfuehren, binaer, args) {
  try {
    await ausfuehren(binaer, args, { fristMs: SONDE_FRIST_MS, maxBytes: SONDE_MAX_BYTES });
    return true;
  } catch (e) {
    if (e instanceof LokaleVerarbeitungFehler && (e.code === LOKAL_CODES.WERKZEUG_FEHLT || e.code === LOKAL_CODES.FRIST)) return false;
    return false;
  }
}

async function exitNull(ausfuehren, binaer, args) {
  try {
    const r = await ausfuehren(binaer, args, { fristMs: SONDE_FRIST_MS, maxBytes: SONDE_MAX_BYTES });
    return !!r && r.code === 0;
  } catch {
    return false;
  }
}

async function clamavSondieren(ausfuehren) {
  let daemonVorhanden = false;
  if (await startbar(ausfuehren, "clamdscan", ["--version"])) {
    daemonVorhanden = true;
    if (await exitNull(ausfuehren, "clamdscan", ["--ping", "1:1"])) {
      return Object.freeze({ bereit: true, binaer: "clamdscan", code: null });
    }
  }
  if (await startbar(ausfuehren, "clamscan", ["--version"])) {
    return Object.freeze({ bereit: true, binaer: "clamscan", code: null });
  }
  return Object.freeze({
    bereit: false,
    binaer: null,
    code: daemonVorhanden ? WERKZEUG_CODES.CLAMD_NICHT_ERREICHBAR : WERKZEUG_CODES.CLAMAV_FEHLT,
  });
}

async function tesseractSondieren(ausfuehren) {
  if (!(await startbar(ausfuehren, "tesseract", ["--version"]))) {
    return Object.freeze({ bereit: false, code: WERKZEUG_CODES.TESSERACT_FEHLT });
  }
  let sprachen = "";
  try {
    const r = await ausfuehren("tesseract", ["--list-langs"], { fristMs: SONDE_FRIST_MS, maxBytes: SONDE_MAX_BYTES });
    sprachen = r && r.code === 0 ? `${r.stdout || ""}\n${r.stderr || ""}` : "";
  } catch {
    sprachen = "";
  }
  const deu = sprachen.split(/\r?\n/).some((z) => z.trim() === "deu");
  return Object.freeze({ bereit: deu, code: deu ? null : WERKZEUG_CODES.TESSERACT_SPRACHE_FEHLT });
}

async function popplerSondieren(ausfuehren) {
  const ok = (await startbar(ausfuehren, "pdftotext", ["-v"])) && (await startbar(ausfuehren, "pdftoppm", ["-v"]));
  return Object.freeze({ bereit: ok, code: ok ? null : WERKZEUG_CODES.POPPLER_FEHLT });
}

/**
 * Einmalige Sonde ohne Zwischenspeicher.
 * @param {(binaer: string, args: readonly string[], opts: any) => Promise<{ code: number, stdout?: any, stderr?: any }>} [ausfuehren]
 */
export async function werkzeugeSondieren(ausfuehren = lokalAusfuehren) {
  const [clamav, tesseract, poppler] = await Promise.all([
    clamavSondieren(ausfuehren), tesseractSondieren(ausfuehren), popplerSondieren(ausfuehren),
  ]);
  const fehlend = [clamav.code, tesseract.code, poppler.code].filter(Boolean);
  return Object.freeze({
    clamav,
    tesseract,
    poppler,
    /** Upload braucht nur den Scanner; die Auswertung zusätzlich Tesseract und Poppler. */
    uploadBereit: clamav.bereit,
    auswertungBereit: clamav.bereit && tesseract.bereit && poppler.bereit,
    fehlend: Object.freeze(fehlend),
    meldungen: Object.freeze(fehlend.map((c) => WERKZEUG_MELDUNGEN[c])),
  });
}

/**
 * Sonde mit kurzem Zwischenspeicher (gleichzeitige Aufrufe teilen sich eine Messung).
 * @param {{ ausfuehren?: Function | null, jetzt?: () => number, ttlOkMs?: number, ttlFehlerMs?: number }} [o]
 */
export function erzeugeWerkzeugProbe(o = {}) {
  const cfg = o && typeof o === "object" ? o : {};
  const ausfuehren = typeof cfg.ausfuehren === "function" ? cfg.ausfuehren : lokalAusfuehren;
  const jetzt = typeof cfg.jetzt === "function" ? cfg.jetzt : Date.now;
  const ttlOk = Number.isInteger(cfg.ttlOkMs) && cfg.ttlOkMs >= 0 ? cfg.ttlOkMs : 60_000;
  const ttlFehler = Number.isInteger(cfg.ttlFehlerMs) && cfg.ttlFehlerMs >= 0 ? cfg.ttlFehlerMs : 10_000;
  /** @type {{ bis: number, wert: Awaited<ReturnType<typeof werkzeugeSondieren>> } | null} */
  let stand = null;
  /** @type {Promise<Awaited<ReturnType<typeof werkzeugeSondieren>>> | null} */
  let laufend = null;
  return async function sonde() {
    if (stand && jetzt() < stand.bis) return stand.wert;
    if (!laufend) {
      laufend = werkzeugeSondieren(ausfuehren)
        .then((wert) => {
          stand = { wert, bis: jetzt() + (wert.auswertungBereit ? ttlOk : ttlFehler) };
          return wert;
        })
        .finally(() => { laufend = null; });
    }
    return laufend;
  };
}
