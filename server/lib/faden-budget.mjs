/* ==========================================================================
   GEMEINSAMES FADEN-SPEICHERBUDGET (W32, 2048-MiB-Container)

   Koordiniert die Arbeitsspeicher-Belegung zwischen den Planer-Rechenfäden
   (`server/lib/planer-rechenpool.mjs`) und dem Schichtprüfungs-Faden
   (`server/lib/import/schichtpruefung-faden.mjs`), ohne statische Konstanten
   (`SPEICHER_BUDGET`, `PLANER_POOL_STANDARD`, `PRUEF_FADEN`) zu verändern.

   Budget-Herleitung (Referenz: `SPEICHER_BUDGET` in `server/lib/planer-auftrag.mjs`):
     2048 (Container)
     − 320 (Hauptprozess)
     −  32 (Warteschlange)
     −   8 (Gehalten)
     −  32 (Ergebnisse)
     − 512 (2 × 256 Import-Parser-Kindprozesse)
     − 410 (20-%-Reserve)
     = 734 MiB gemeinsames Faden-Budget (inkl. 48 MiB Grundlast je Faden).

   Kombinationen (Standardgrenzen: Planer 192/24 ⇒ 284 MiB, Prüfung 128/16 ⇒ 208 MiB):
     2 × Planer            = 568 MiB ≤ 734 MiB  (zulässig)
     1 × Planer + 1 × Prüf = 492 MiB ≤ 734 MiB  (zulässig)
     2 × Planer + 1 × Prüf = 776 MiB > 734 MiB  (blockiert)
     1 × Planer + 2 × Prüf = 700 MiB ≤ 734 MiB  (CI #690: direkter Folgelauf neben 1 Planer)

   Sonderfall Einzel-Faden (`gesamtMb === 0`): Ein einzelner Faden wird auch dann
   zugelassen, wenn sein konfigurierter Wert über 734 MiB liegt (z. B. Prüfläufe
   mit `speicherMb: 2048` wegen `NODE_OPTIONS --max-old-space-size`), damit ein
   isolierter Faden nie ewig verhungert. Jede gleichzeitige Überlappung über
   `limitMb` wird jedoch strikt blockiert.

   Keine Importe (weder `node:*` noch Projektmodule): zyklusfrei, kein Overhead
   im Startpfad und kein Import von `server/lib/import/*`.
   ========================================================================== */

/** Gemeinsames Faden-Speicherbudget (MiB) im 2048-MiB-Container. */
export const FADEN_BUDGET_LIMIT_MB = 734;

/** Feste Grundlast je Worker-Thread (MiB), Spiegel von `SPEICHER_BUDGET.fadenGrundlastMb`. */
export const FADEN_GRUNDLAST_MB = 48;

/** @type {Set<{ art: string, mb: number }>} */
const aktiv = new Set();
/** @type {Set<() => void>} */
const freiListener = new Set();
/** @type {Set<() => void>} */
const evictListener = new Set();

function gesamtMb() {
  let summe = 0;
  for (const eintrag of aktiv) summe += eintrag.mb;
  return summe;
}

/** @param {Set<() => void>} listener */
function benachrichtigen(listener) {
  for (const fn of [...listener]) {
    try { fn(); } catch { /* Fehler eines Listeners darf Freigabe oder Räumung nicht blockieren */ }
  }
}

/**
 * Nur lesender Stand des gemeinsamen Budgets (keine Kennungen, keine Personen).
 * @param {number} [limitMb]
 * @returns {{ limitMb: number, belegtMb: number, arten: Record<string, number> }}
 */
export function fadenBudgetStatus(limitMb = FADEN_BUDGET_LIMIT_MB) {
  /** @type {Record<string, number>} */
  const arten = {};
  let belegtMb = 0;
  for (const eintrag of aktiv) {
    belegtMb += eintrag.mb;
    arten[eintrag.art] = (arten[eintrag.art] || 0) + eintrag.mb;
  }
  return { limitMb, belegtMb, arten };
}

/**
 * Reserviert `mb` MiB für einen Faden der Art `art`.
 * Gibt eine idempotente Freigabefunktion zurück oder `null`, wenn das Budget
 * durch andere laufende/beendende Fäden überschritten würde (oder Eingaben ungültig sind).
 * @param {string} art
 * @param {number} mb
 * @param {{ limitMb?: number }} [opt]
 * @returns {(() => void) | null}
 */
export function fadenSlotNehmen(art, mb, { limitMb = FADEN_BUDGET_LIMIT_MB } = {}) {
  if (typeof art !== "string" || !art.length || !Number.isFinite(mb) || mb <= 0 || !Number.isFinite(limitMb) || limitMb <= 0) {
    return null;
  }
  const belegt = gesamtMb();
  if (belegt > 0 && belegt + mb > limitMb) return null;
  const eintrag = { art, mb };
  aktiv.add(eintrag);
  let freigegeben = false;
  return () => {
    if (freigegeben) return;
    freigegeben = true;
    aktiv.delete(eintrag);
    benachrichtigen(freiListener);
  };
}

/**
 * Registriert Pool-Rückrufe für Budgetfreigabe (`onFrei`) und Bedarfsräumung
 * untätiger Fäden (`evictIdle`). Gibt eine idempotente Abmeldefunktion zurück.
 * @param {{ onFrei?: () => void, evictIdle?: () => void }} [hooks]
 * @returns {() => void}
 */
export function fadenBudgetRegistrieren({ onFrei, evictIdle } = {}) {
  const hatFrei = typeof onFrei === "function";
  const hatEvict = typeof evictIdle === "function";
  if (hatFrei) freiListener.add(onFrei);
  if (hatEvict) evictListener.add(evictIdle);
  let abgemeldet = false;
  return () => {
    if (abgemeldet) return;
    abgemeldet = true;
    if (hatFrei) freiListener.delete(onFrei);
    if (hatEvict) evictListener.delete(evictIdle);
  };
}

/** Fordert alle registrierten Pools auf, untätige Fäden zu beenden. */
export function idleFadenRaeumen() {
  benachrichtigen(evictListener);
}
