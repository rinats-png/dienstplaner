/* ==========================================================================
   CHUNK-ERHOLUNG BEI ROLLENDEN AUSLIEFERUNGEN & INSTABILEM NETZ (PROD-20)

   Wenn ein Tab über eine Auslieferung hinweg offen bleibt (#131 -> #132),
   wechseln die Hash-Dateinamen nachgeladener Ansichten (/assets/*-<hash>.js).
   Ein Klick auf eine noch nicht geladene Ansicht trifft dann auf 404 oder
   einen MIME-Fehler beim dynamischen import().

   Schutz in drei Stufen:
     1. istChunkLadefehler(): erkennt Chunk-/Modul-Ladefehler über Chrome,
        Firefox, Safari und Vite-CSS-Preload, ohne normale Laufzeitfehler
        (z. B. TypeError im Render-Code) falsch zuzuordnen.
     2. chunkNeuladenVersuchen(): maximal EIN gesicherter Neuladeversuch je
        60 Sekunden über sessionStorage (kein Endlos-Reload!). Unterbleibt
        offline, bei ungespeicherten Änderungen (SP.ausstehend) oder wenn
        sessionStorage nicht beschreibbar ist.
     3. mitChunkErholung() + vitePreloadFehlerUeberwachen(): bei kurzem
        Netzabbruch ein einzelner verzögerter Wiederholversuch; schlägt auch
        dieser fehl, einmaliger gesicherter Reload oder kontrolliertes
        Weiterreichen an die ErrorBoundary (AnsichtFehlerSchutz).
   ========================================================================== */

import { fluechtigeStempelOffen } from "../stempelpuffer.js";

export const CHUNK_NEULADEN_SCHLUESSEL = "centric_chunk_reload_v1";
export const CHUNK_NEULADEN_SPERRE_MS = 60 * 1000;

const CHUNK_MUSTER = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /unable to preload css for/i,
  /loading (?:css )?chunk [^\s]+ failed/i,
  /dynamically imported module/i,
];

/** Prüft, ob ein Fehler auf einen fehlgeschlagenen dynamischen Chunk-/Modul-Abruf zurückgeht. */
export function istChunkLadefehler(fehler) {
  if (!fehler) return false;
  const name = typeof fehler === "object" && typeof fehler.name === "string" ? fehler.name : "";
  if (name === "ChunkLoadError") return true;
  const nachricht = typeof fehler === "string"
    ? fehler
    : (typeof fehler === "object" && typeof fehler.message === "string" ? fehler.message : "");
  if (!nachricht) return false;
  return CHUNK_MUSTER.some((re) => re.test(nachricht));
}

function defaultStorage() {
  try {
    return typeof window !== "undefined" && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function defaultOnline() {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.onLine === "boolean") {
      return navigator.onLine;
    }
  } catch { /* ignorieren */ }
  return true;
}

function defaultNeuladen(swWartendFn) {
  const w = typeof swWartendFn === "function" ? swWartendFn() : null;
  if (w && typeof w.postMessage === "function") {
    try { w.postMessage({ art: "aktivieren" }); } catch { /* weiter mit reload */ }
  }
  if (typeof window !== "undefined" && window.location && typeof window.location.reload === "function") {
    window.location.reload();
  }
}

/**
 * Versucht genau einen gesicherten Seiten-Reload zur Chunk-Erholung.
 * Gibt true zurück, wenn ein Reload ausgelöst wurde; false bei Sperrfrist,
 * Offline-Lage, ungespeicherten Änderungen oder fehlendem sessionStorage.
 */
export function chunkNeuladenVersuchen({
  storage = defaultStorage(),
  jetzt = Date.now(),
  sperreMs = CHUNK_NEULADEN_SPERRE_MS,
  online = defaultOnline(),
  hatAusstehend = false,
  neuladen,
  swWartend,
} = {}) {
  const ausstehend = typeof hatAusstehend === "function" ? !!hatAusstehend() : !!hatAusstehend;
  if (!online || ausstehend || fluechtigeStempelOffen()) return false;
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
    return false;
  }
  try {
    const vorher = Number(storage.getItem(CHUNK_NEULADEN_SCHLUESSEL) || 0);
    if (Number.isFinite(vorher) && vorher > 0 && (jetzt - vorher) < sperreMs) {
      return false;
    }
    storage.setItem(CHUNK_NEULADEN_SCHLUESSEL, String(jetzt));
  } catch {
    return false;
  }
  if (typeof neuladen === "function") neuladen();
  else defaultNeuladen(swWartend);
  return true;
}

const ueberwachteZiele = new WeakSet();

/**
 * Registriert einen idempotenten Listener für Vite's "vite:preloadError".
 * Verhindert bei ausgelöstem Einzel-Reload die unbehandelte Ablehnung;
 * bei unterdrücktem Reload läuft der Fehler in die React-ErrorBoundary.
 */
export function vitePreloadFehlerUeberwachen({
  ziel = typeof window !== "undefined" ? window : null,
  storage,
  sperreMs = CHUNK_NEULADEN_SPERRE_MS,
  online,
  hatAusstehend,
  neuladen,
  swWartend,
} = {}) {
  if (!ziel || typeof ziel.addEventListener !== "function") return () => {};
  if (ueberwachteZiele.has(ziel)) return () => {};
  ueberwachteZiele.add(ziel);

  const behandler = (ereignis) => {
    const ausgelost = chunkNeuladenVersuchen({
      storage: storage !== undefined ? storage : defaultStorage(),
      jetzt: Date.now(),
      sperreMs,
      online: typeof online === "function" ? online() : (online !== undefined ? online : defaultOnline()),
      hatAusstehend,
      neuladen,
      swWartend,
    });
    if (ausgelost && ereignis && typeof ereignis.preventDefault === "function") {
      ereignis.preventDefault();
    }
  };
  ziel.addEventListener("vite:preloadError", behandler);
  return () => {
    if (typeof ziel.removeEventListener === "function") {
      ziel.removeEventListener("vite:preloadError", behandler);
    }
    ueberwachteZiele.delete(ziel);
  };
}

/**
 * Umhüllt ein dynamisches import()-Werk:
 *   1. Bei Chunk-Fehler online: ein einzelner verzögerter Wiederholversuch
 *      (fängt kurze Netz-Aussetzer ab).
 *   2. Scheitert auch der Wiederholversuch mit Chunk-Fehler: ein gesicherter
 *      Seiten-Reload (mit 60s-Schleifenschutz); sonst Weiterreichen an die
 *      ErrorBoundary.
 */
export async function mitChunkErholung(laden, {
  verzoegerungMs = 250,
  storage,
  sperreMs = CHUNK_NEULADEN_SPERRE_MS,
  online,
  hatAusstehend,
  neuladen,
  swWartend,
} = {}) {
  try {
    return await laden();
  } catch (ersterFehler) {
    if (!istChunkLadefehler(ersterFehler)) throw ersterFehler;
    const istOnline = typeof online === "function" ? online() : (online !== undefined ? online : defaultOnline());
    let letzterFehler = ersterFehler;
    if (istOnline) {
      if (verzoegerungMs > 0) {
        await new Promise((ok) => setTimeout(ok, verzoegerungMs));
      }
      try {
        return await laden();
      } catch (zweiterFehler) {
        letzterFehler = zweiterFehler;
      }
    }
    if (istChunkLadefehler(letzterFehler)) {
      const neugeladen = chunkNeuladenVersuchen({
        storage: storage !== undefined ? storage : defaultStorage(),
        jetzt: Date.now(),
        sperreMs,
        online: istOnline,
        hatAusstehend,
        neuladen,
        swWartend,
      });
      if (neugeladen) {
        return new Promise(() => {});
      }
    }
    throw letzterFehler;
  }
}
