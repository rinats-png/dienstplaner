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

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Prüft, ob ein Scanner-Port einsatzbereit konfiguriert ist (ohne ihn aufzurufen). */
export const scannerKonfiguriert = (scanner) => !!scanner && typeof scanner.pruefe === "function";

/**
 * Fail-closed Scan mit strukturiertem Code (ohne Scanner-Texte oder Dateiinhalte).
 * `scanner === null/undefined` oder fehlendes `pruefe` liefert immer `SCANNER_NICHT_KONFIGURIERT`.
 * @returns {Promise<Readonly<{ urteil: "sauber" | "befall" | "fehler", code: string }>>}
 */
export async function scanAusfuehrenMitBefund(scanner, bytes, { fristMs = 30_000 } = {}) {
  const ergebnis = (urteil, code) => Object.freeze({ urteil, code });
  if (!scannerKonfiguriert(scanner)) return ergebnis("fehler", SCAN_CODES.NICHT_KONFIGURIERT);
  if (!Number.isFinite(fristMs) || fristMs < 1 || !(bytes instanceof Uint8Array)) return ergebnis("fehler", SCAN_CODES.FEHLER);
  const kopie = Buffer.from(bytes);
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
