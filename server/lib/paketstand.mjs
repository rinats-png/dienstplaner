/* ==========================================================================
   PAKETSTAND — Re-Export der reinen Paketbasis + dynamische Selbststart-Freigabe

   Der reine, umgebungs- und freigabefreie Teil (für Browser/Vite, Planer- und
   Import-Worker) liegt in `./paketstand-basis.mjs`. Hier bleibt zusätzlich die
   dynamische Auswertung von `SELBSTSTART_BUCHT_PAKET` über
   `./betreiber-freigaben-leser.mjs` (ohne `node:*`-Importe).
   ========================================================================== */
import { BRANCHENMODULE } from "./branchenmodule.mjs";
import { PAKET_FREIGABEN, paketBuchbar } from "./paketstand-basis.mjs";
import { istFreigegeben, freigabeMeta, freigabeAktiviertAm } from "./betreiber-freigaben-leser.mjs";

export * from "./paketstand-basis.mjs";

/**
 * Selbststart bucht ohne ausdrückliche Betreiberfreigabe NIE ein Paket still zu (Betreiberentscheidung G9, Review F1):
 * Standard ohne Freigabe bleibt `false`. Dynamisch ausgewertet über `server/lib/betreiber-freigaben.mjs`
 * (`CENTRIC_SELBSTSTART_BUCHT_PAKET=true` oder verifizierter Snapshot `SELBSTSTART_BUCHT_PAKET`); globaler/einzelner
 * Not-Aus schließt sofort.
 */
export const SELBSTSTART_BUCHT_PAKET_ENV = "CENTRIC_SELBSTSTART_BUCHT_PAKET";
export const SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY = "SELBSTSTART_BUCHT_PAKET";
const NOT_AUS_WERTE = new Set(["false", "aus", "0", "nein", "off"]);
const istNotAusWert = (roh) => roh === false || (typeof roh === "string" && NOT_AUS_WERTE.has(roh.trim().toLowerCase()));
const standardEnv = () => (typeof process !== "undefined" && process && process.env ? process.env : undefined);
const istVitest = () => Boolean(typeof process !== "undefined" && process && process.env && process.env.VITEST);
let selbststartBuchtWirksam = false;

export function selbststartBuchtPaket(env = standardEnv()) {
  const meta = freigabeMeta(SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY);
  if (meta?.notAus === true || meta?.quelle === "notaus") return false;
  const stdEnv = standardEnv();
  if (env && typeof env === "object" && env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS === "true") return false;
  const roh = env && typeof env === "object" && Object.hasOwn(env, SELBSTSTART_BUCHT_PAKET_ENV)
    ? env[SELBSTSTART_BUCHT_PAKET_ENV]
    : undefined;
  if (roh !== undefined && istNotAusWert(roh)) return false;

  if (env === stdEnv) {
    if (meta?.quelle === "snapshot") return istFreigegeben(SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY) === true;
    if (meta?.quelle === "env") {
      return roh === "true" && istFreigegeben(SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY) === true;
    }
    return istVitest() && selbststartBuchtWirksam === true;
  }
  if (meta?.quelle === "snapshot") return istFreigegeben(SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY) === true;
  if (roh !== undefined) return roh === "true";
  return istVitest() && selbststartBuchtWirksam === true;
}

/** Initialer Auswertungs-Snapshot beim Modulladen; Laufzeitpfade werten selbststartBuchtPaket() dynamisch aus. */
export const SELBSTSTART_BUCHT_PAKET = selbststartBuchtPaket();
export const selbststartBuchtPaketAktiviertAm = () => freigabeAktiviertAm(SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY);

/** NUR FÜR PRÜFUNGEN: wirft außerhalb von vitest. */
export function selbststartBuchtPaketFuerPruefungen(wert) {
  if (!istVitest()) throw new Error("selbststartBuchtPaketFuerPruefungen: nur unter vitest");
  selbststartBuchtWirksam = wert === true;
}

/**
 * Das Paket, das ein Selbststart für die Branche NEU zubucht — oder null. Ohne Freigabe immer null
 * (`selbststartBuchtPaket() === false`); bei aktivierter Freigabe ausschließlich für nutzbare Zustand-5-Pakete
 * (`paketBuchbar`). Die 13 zurückgestellten Z1-Pakete bleiben strikt ausgeschlossen. Bestehende Buchungen fasst das nicht an.
 */
export function paketFuerNeubuchung(paketId, liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN,
  bucht = selbststartBuchtPaket()) {
  return bucht === true && Boolean(paketId) && paketBuchbar(paketId, liste, freigaben) ? paketId : null;
}
