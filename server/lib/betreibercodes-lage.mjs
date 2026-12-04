/* ==========================================================================
   BETREIBERCODES IN DER BETRIEBSLAGE (W71 Z11; Betreiberentscheidung 03.12. E-8: ein personengebundener Zugang)

   Wie viele Betreibercodes sind aktiv (über alle Räume)? Mehr als einer widerspricht E-8 — die Betriebslage (/lage,
   nur Betreiber) und die Betreiberkonsole warnen. Bewusst NICHT in /gesund: Die Zahl der Betreiberzugänge ginge sonst
   an jeden, der /gesund erreicht. Nur die Zahl, keine Codes, Prüfsummen, Räume oder Namen.
   Aktiv heißt: Rolle betreiber, nicht gesperrt, kein Demozugang, nicht abgelaufen (wie deploy/betreiber/zugaenge-
   kontrolle.mjs, dazu der Ablauf). Rein: die Konten und der Zeitpunkt kommen herein.
   ========================================================================== */

/**
 * @param {Record<string, any>} konten alle Konten (alleKontenStreng)
 * @param {number} jetzt Millisekunden
 * @returns {{ aktiv: number, stufe: "ok" | "warnung" | "keiner", hinweis: string | null }}
 */
export function betreibercodesLage(konten, jetzt) {
  let aktiv = 0;
  for (const k of Object.values(konten && typeof konten === "object" ? konten : {})) {
    if (!k || typeof k !== "object" || k.rolle !== "betreiber" || k.gesperrt || k.demo) continue;
    if (typeof k.laeuftAb === "string" && Date.parse(k.laeuftAb) <= jetzt) continue;
    aktiv += 1;
  }
  if (aktiv > 1) return { aktiv, stufe: "warnung", hinweis: `${aktiv} Betreibercodes aktiv — nach E-8 gilt ein personengebundener `
    + "Zugang. Herkunft klären (Raum, Kennung, Anlagezeit), dann den überzähligen in der Betreiberkonsole sperren "
    + "(docs/acc45/E8-ZUGANGSERNEUERUNG-ABLAUF.md Abschnitt D, Incident-Runbook §15)." };
  return { aktiv, stufe: aktiv === 1 ? "ok" : "keiner", hinweis: null };
}
