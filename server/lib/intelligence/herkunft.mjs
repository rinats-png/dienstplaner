/* ==========================================================================
   INTELLIGENCE — HERKUNFTSKENNZEICHNUNG (Betreiberbeschluss V-P18, WP-I30/I31)

   Wer hat an einem Text oder einer Auskunft tatsächlich mitgewirkt? Die Kennzeichnung folgt der TATSÄCHLICHEN Mitwirkung:

     Herkunft         Bedeutung                                         Kennzeichnung
     manuell          vollständig vom Menschen geschrieben               keine (kein KI-Hinweis)
     systemgestuetzt  aus Vorlage oder regelbasierter Rechnung           „Systemgestützt erstellt“
     ki               ein Modell hat Text geliefert, der übernommen wurde „KI-unterstützt erstellt“

   Hat ein Mensch das Ergebnis danach selbst geändert (`bearbeitet`), kommt dazu: „… und manuell bearbeitet“
   (Beschluss: „KI-unterstützt und manuell bearbeitet“; für den systemgestützten Fall sinngemäß, Fachfrage im Nachweis).
   Eine unbekannte Herkunft wird als „ki“ gekennzeichnet (im Zweifel mehr offenlegen, nie weniger).

   Das ist nur die Kennzeichnung (reine Funktion, keine Abhängigkeit, kein Zustand): Veröffentlichen, Versenden und Übernehmen
   bleibt Menschen vorbehalten; Intelligence veröffentlicht nichts. Die Wortlaute stehen hier, damit Server, Oberfläche und Tests
   denselben Text benutzen; ob und wo sie ausgegeben werden, bestimmt die jeweilige (dunkle) Funktion.
   ========================================================================== */

export const HERKUNFT_WERTE = Object.freeze(["manuell", "systemgestuetzt", "ki"]);

export const HERKUNFT_TEXTE = Object.freeze({
  systemgestuetzt: "Systemgestützt erstellt",
  systemgestuetzt_bearbeitet: "Systemgestützt erstellt und manuell bearbeitet",
  ki: "KI-unterstützt erstellt",
  ki_bearbeitet: "KI-unterstützt und manuell bearbeitet",
});

/**
 * @param {{ herkunft?: unknown, bearbeitet?: unknown }} [o]
 * @returns {{ herkunft: "manuell"|"systemgestuetzt"|"ki", bearbeitet: boolean, text: string|null }}
 */
export function herkunftKennzeichnung(o) {
  const w = o && typeof o === "object" ? o : {};
  const bearbeitet = w.bearbeitet === true;
  if (w.herkunft === "manuell") return { herkunft: "manuell", bearbeitet, text: null };
  if (w.herkunft === "systemgestuetzt") {
    return { herkunft: "systemgestuetzt", bearbeitet, text: bearbeitet ? HERKUNFT_TEXTE.systemgestuetzt_bearbeitet : HERKUNFT_TEXTE.systemgestuetzt };
  }
  return { herkunft: "ki", bearbeitet, text: bearbeitet ? HERKUNFT_TEXTE.ki_bearbeitet : HERKUNFT_TEXTE.ki };
}

/** Herkunft aus der Antwort einer Funktion (F5, F6): hat das Modell Text geliefert, der in der Antwort steht, dann „ki“, sonst „systemgestuetzt“. */
export function herkunftAusAntwort(antwort) {
  const m = antwort && typeof antwort === "object" ? antwort.modell : null;
  const ki = !!m && typeof m === "object" && m.status === "fertig" && !!m.kennzeichnung && m.kennzeichnung.kiGestuetzt === true;
  return ki ? "ki" : "systemgestuetzt";
}
