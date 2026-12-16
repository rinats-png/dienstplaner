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

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** @returns {Promise<"sauber" | "befall" | "fehler">} */
export async function scanAusfuehren(scanner, bytes, { fristMs = 30_000 } = {}) {
  if (!scanner || typeof scanner.pruefe !== "function" || !Number.isFinite(fristMs) || fristMs < 1) return "fehler";
  const ac = new AbortController();
  let timer;
  const frist = new Promise((_, nein) => { timer = setTimeout(() => { ac.abort(); nein(new Error("frist")); }, fristMs); if (timer.unref) timer.unref(); });
  try {
    const r = await Promise.race([Promise.resolve().then(() => scanner.pruefe(Buffer.from(bytes), { signal: ac.signal })), frist]);
    if (!r || typeof r !== "object") return "fehler";
    if (r.sha256 !== sha256(bytes)) return "fehler";
    if (r.urteil === "befall") return "befall";
    return r.urteil === "sauber" ? "sauber" : "fehler";
  } catch {
    return "fehler";
  } finally {
    clearTimeout(timer);
  }
}
