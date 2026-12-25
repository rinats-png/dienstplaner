/* ==========================================================================
   INTELLIGENCE F7B — SCHNITTSTELLE ZUM SCHADSOFTWARE-SCAN (WP-I27, dunkel)

   Ein echter Scanner (z. B. ein Container mit einem Virenscanner) ist eine Betreiberentscheidung und auf dem Entwicklungsrechner
   nicht prüfbar. Hier steht nur die Schnittstelle und die Regel dazu, FAIL-CLOSED:

     scanner = { pruefe(bytes: Buffer, { signal: AbortSignal }) → Promise<{ urteil: "sauber" | "befall", sha256: string }> }

   Als "sauber" gilt AUSSCHLIESSLICH ein Ergebnis mit urteil === "sauber", das den SHA-256 genau dieser Bytes nennt (der Scanner hat
   also dieses Objekt gesehen). Alles andere ist KEIN "sauber": Befall, Ausnahme, Zeitüberschreitung, kein Scanner, fremdes
   Ergebnis, unbekanntes Urteil, falscher Hash, zusätzliche Eigenschaften mit anderem Sinn.
   Rückgabe von scanAusfuehren: "sauber" | "befall" | "fehler" — nie ein Text des Scanners (er könnte Dateiinhalt wiedergeben).
   ========================================================================== */
import { createHash } from "node:crypto";

export const SCAN_CODES = Object.freeze({
  SAUBER: "SCAN_SAUBER",
  BEFALL: "SCAN_BEFALL",
  NICHT_KONFIGURIERT: "SCANNER_NICHT_KONFIGURIERT",
  FRIST: "SCAN_FRIST",
  HASH_ABWEICHUNG: "SCAN_HASH_ABWEICHUNG",
  URTEIL_UNGUELTIG: "SCAN_URTEIL_UNGUELTIG",
  FEHLER: "SCAN_FEHLER",
});

const MAX_FRIST_MS = 2_147_483_647;
const U8_LEN_GETTER = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), "length").get;
const SCAN_ERLAUBTE_ANTWORT_FELDER = new Set(["urteil", "sha256", "pruefart", "befundCodes"]);
const SCAN_DEAKTIVIERT_FLAG = /^[a-z]{3,16}Aktiv$/;
const antwortFeldZulaessig = (r, k) => {
  if (SCAN_ERLAUBTE_ANTWORT_FELDER.has(k)) {
    if (k === "pruefart") return typeof r[k] === "string";
    if (k === "befundCodes") return Array.isArray(r[k]);
    return true;
  }
  return SCAN_DEAKTIVIERT_FLAG.test(k) && r[k] === false;
};

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Prüft, ob ein Scanner-Port einsatzbereit konfiguriert ist (ohne ihn aufzurufen). */
export const scannerKonfiguriert = (scanner) => {
  try {
    return !!scanner && typeof scanner.pruefe === "function";
  } catch {
    return false;
  }
};

/**
 * Fail-closed Scan mit strukturiertem Code (ohne Scanner-Texte oder Dateiinhalte).
 * `scanner === null/undefined` oder fehlendes `pruefe` liefert immer `SCANNER_NICHT_KONFIGURIERT`.
 * @returns {Promise<Readonly<{ urteil: "sauber" | "befall" | "fehler", code: string }>>}
 */
export async function scanAusfuehrenMitBefund(scanner, bytes, opt = {}) {
  const ergebnis = (urteil, code) => Object.freeze({ urteil, code });
  if (!scannerKonfiguriert(scanner)) return ergebnis("fehler", SCAN_CODES.NICHT_KONFIGURIERT);
  if (!opt || typeof opt !== "object" || Array.isArray(opt)) return ergebnis("fehler", SCAN_CODES.FEHLER);
  let fristMs;
  let kopie;
  try {
    fristMs = opt.fristMs === undefined ? 30_000 : opt.fristMs;
    if (!Number.isFinite(fristMs) || fristMs < 1 || fristMs > MAX_FRIST_MS || !(bytes instanceof Uint8Array)) {
      return ergebnis("fehler", SCAN_CODES.FEHLER);
    }
    const len = U8_LEN_GETTER.call(bytes);
    if (!Number.isInteger(len) || len < 1) return ergebnis("fehler", SCAN_CODES.FEHLER);
    kopie = Buffer.allocUnsafe(len);
    kopie.set(bytes);
  } catch {
    return ergebnis("fehler", SCAN_CODES.FEHLER);
  }
  const sollHash = sha256(kopie);
  const ac = new AbortController();
  let timer;
  let abgelaufen = false;
  const frist = new Promise((_, nein) => {
    timer = setTimeout(() => {
      abgelaufen = true;
      ac.abort();
      nein(new Error("frist"));
    }, fristMs);
    if (timer.unref) timer.unref();
  });
  try {
    const r = await Promise.race([Promise.resolve().then(() => scanner.pruefe(Buffer.from(kopie), { signal: ac.signal })), frist]);
    if (!r || typeof r !== "object" || Array.isArray(r)) return ergebnis("fehler", SCAN_CODES.URTEIL_UNGUELTIG);
    if (Object.getOwnPropertySymbols(r).length > 0) return ergebnis("fehler", SCAN_CODES.URTEIL_UNGUELTIG);
    if (Object.getOwnPropertyNames(r).some((k) => !antwortFeldZulaessig(r, k))) {
      return ergebnis("fehler", SCAN_CODES.URTEIL_UNGUELTIG);
    }
    if (!Object.hasOwn(r, "sha256") || !Object.hasOwn(r, "urteil")) {
      return ergebnis("fehler", SCAN_CODES.URTEIL_UNGUELTIG);
    }
    if (typeof r.sha256 !== "string" || r.sha256 !== sollHash) return ergebnis("fehler", SCAN_CODES.HASH_ABWEICHUNG);
    if (r.urteil === "befall") return ergebnis("befall", SCAN_CODES.BEFALL);
    return r.urteil === "sauber"
      ? ergebnis("sauber", SCAN_CODES.SAUBER)
      : ergebnis("fehler", SCAN_CODES.URTEIL_UNGUELTIG);
  } catch {
    return ergebnis("fehler", abgelaufen ? SCAN_CODES.FRIST : SCAN_CODES.FEHLER);
  } finally {
    clearTimeout(timer);
  }
}

/** @returns {Promise<"sauber" | "befall" | "fehler">} */
export async function scanAusfuehren(scanner, bytes, opt = {}) {
  return (await scanAusfuehrenMitBefund(scanner, bytes, opt)).urteil;
}
