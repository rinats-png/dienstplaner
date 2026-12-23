/* ==========================================================================
   GEMEINSAME ZUGANGSPRÜFUNG FÜR BETREIBER-COMPLIANCE-ANSICHTEN

   Zyklenfreies Hilfsmodul (ohne Importe), damit Governance- und
   KI-Löschkontroll-Ansichten dieselbe Rollen- und 2FA-Schranke nutzen.
   ========================================================================== */

/**
 * Rollen- und 2FA-Schranke für Betreiber-Compliance-Ansichten (fail-closed).
 * - `streng2fa: true` (Standard, z. B. KI-Löschkontrolle): verlangt `sitz.zweifaktor === true`.
 * - `streng2fa: false` (Governance-Übersicht, Bestandsschutz für Alt-Aufrufe ohne Feld): blockiert `sitz.zweifaktor === false`.
 * @param {any} sitz
 * @param {{ streng2fa?: boolean }} [opt]
 * @returns {{ ok: true } | { ok: false, grund: "rolle" | "zweifaktor", meldung: string }}
 */
export function betreiberZugangPruefen(sitz, { streng2fa = true } = {}) {
  if (!sitz || sitz.rolle !== "betreiber"
    || sitz.demo === true || sitz.nurSicherung === true
    || sitz.intelligence === true || sitz.platzhalter === true) {
    return {
      ok: false,
      grund: "rolle",
      meldung: "Zugriff verweigert: Dieser Bereich ist ausschließlich für den regulären Betreiberzugang freigegeben.",
    };
  }
  const zweifaktorFehlt = streng2fa ? sitz.zweifaktor !== true : sitz.zweifaktor === false;
  if (zweifaktorFehlt) {
    return {
      ok: false,
      grund: "zweifaktor",
      meldung: "Für diesen Betreiber-Bereich ist ein zweiter Faktor (2FA) Pflicht. Bitte unter „Zwei-Faktor“ einrichten und neu anmelden.",
    };
  }
  return { ok: true };
}
