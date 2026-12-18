/* ==========================================================================
   FACHKRAFTQUOTE JE DIENSTART — Wertebereich und Schreibweg (Pflege, Klinik)

   Die Quote ist der Mindestanteil der Fachkräfte an der Besetzung eines Dienstes (Dienstart `fachkraftQuote`, Anteil
   zwischen 0 und 1; die Rechnung steht in engine/befunde.mjs fachkraftLage). Welche Qualifikationen als Fachkraft zählen,
   kennzeichnet der Betrieb an der Qualifikation (`fachkraft`, true/false; Typprüfung in modul-pflegequal.mjs). Der
   Betrieb legt die Zahl selbst fest; es gibt keine Vorgabe des Systems und keinen Standardwert (fachliche Werte je
   Einrichtung und Landesrecht sind offen, docs/acc45/BACKLOG-PHASEN.md, WP-19.5).

   Zulässig: kein Wert (null oder fehlend = keine Quote) oder eine Zahl über 0 bis höchstens 1. Der Schreibweg
   (PUT /api/bestand, Voll- und Teilweg, jede Rolle; Anlegen mit altBestand null) weist eine NEUE oder GEÄNDERTE Quote
   außerhalb ab; eine unveränderte gespeicherte Dienstart blockiert nie. Rein: keine Ablage, keine Uhr.
   ========================================================================== */

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Grund, warum eine Quote ungültig ist — oder null (kein Wert ist gültig). @param {any} q */
export function fachkraftQuoteFehler(q) {
  if (q === null || q === undefined) return null;
  if (typeof q !== "number" || !Number.isFinite(q) || q <= 0 || q > 1) return "Die Fachkraftquote ist ein Anteil über 0 bis 100 Prozent.";
  return null;
}

/**
 * Die Quote aus der Eingabe in Prozent (ganze Zahl 1 bis 100): { wert } als Anteil, { wert: null } für leer, sonst { fehler }.
 * @param {any} text
 * @returns {{ wert: number | null } | { fehler: string }}
 */
export function quoteAusProzent(text) {
  const t = String(text === undefined || text === null ? "" : text).trim();
  if (t === "") return { wert: null };
  if (!/^\d{1,3}$/.test(t) || Number(t) < 1 || Number(t) > 100) return { fehler: "Bitte eine ganze Zahl von 1 bis 100 eingeben oder das Feld leeren (keine Quote)." };
  return { wert: Number(t) / 100 };
}

/** Die Quote als Prozent für die Anzeige (ganze Zahl, sonst leer). @param {any} q */
export function quoteProzent(q) {
  return typeof q === "number" && Number.isFinite(q) && q > 0 && q <= 1 ? String(Math.round(q * 100)) : "";
}

/**
 * Schreibweg: die erste Dienstart, die NEU ist oder deren Quote sich GEÄNDERT hat und deren Quote ungültig ist.
 * @param {any} altBestand gespeicherter Bestand (oder null) @param {any} neuBestand zu schreibender Bestand
 * @returns {{ grund: string, feld: string } | null}
 */
export function bestandFachkraftquoteFehler(altBestand, neuBestand) {
  const alt = new Map();
  for (const m of altBestand && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : []) {
    if (!objekt(m)) continue;
    for (const da of Array.isArray(m.dienstarten) ? m.dienstarten : []) if (objekt(da)) alt.set(`${m.id}\u0000${da.id}`, JSON.stringify(da.fachkraftQuote ?? null));
  }
  const neu = neuBestand && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : [];
  for (let i = 0; i < neu.length; i++) {
    const m = neu[i];
    if (!objekt(m) || !Array.isArray(m.dienstarten)) continue;
    for (let j = 0; j < m.dienstarten.length; j++) {
      const da = m.dienstarten[j];
      if (!objekt(da)) continue;
      const grund = fachkraftQuoteFehler(da.fachkraftQuote);
      if (!grund) continue;
      if (alt.get(`${m.id}\u0000${da.id}`) === JSON.stringify(da.fachkraftQuote ?? null)) continue;   // unverändert: nie blockieren
      return { grund: `Dienstart „${String(da.name || da.id || "").slice(0, 60)}“: ${grund}`, feld: `mandanten[${i}].dienstarten[${j}].fachkraftQuote` };
    }
  }
  return null;
}
