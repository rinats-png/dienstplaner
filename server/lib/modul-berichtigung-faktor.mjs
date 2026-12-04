/* ==========================================================================
   W81 F9: Zweiter Faktor der Leitung für die Berichtigung nach Art. 16 DSGVO (POST /api/modul-berichtigung)

   Verlangt: ein eingerichteter zweiter Faktor UND ein frischer Code aus der App (sechs Ziffern; kein
   Wiederherstellungscode, kein Nachweis, keine junge Anmeldung als Ersatz). Ein Code gilt einmal
   (zweifaktorPruefen merkt den Zeitschritt) — eine Wiederholung wird abgewiesen.
   - Sitzung aus einem Konto: Faktor des Kontos (kontofaktor.mjs, einladungen.mjs kontoFaktorFrisch).
   - Sitzung aus einem Zugangscode: Faktor des Zugangs (betreiber-zweifaktor.mjs rollenFaktorFrisch).
   Ohne eingerichteten Faktor: 403 mit der Aufforderung, ihn einzurichten — keine Abkürzung.
   Ablage nicht lesbar: 503. Nie ein Ja im Zweifel.
   ========================================================================== */
import { kontoFaktorAktiv } from "./kontofaktor.mjs";
import { kontoFaktorFrisch } from "./einladungen.mjs";
import { rollenFaktorEingerichtet, rollenFaktorFrisch } from "./betreiber-zweifaktor.mjs";
import { ZWEITER_FAKTOR_EINRICHTEN } from "./modul-berichtigung.mjs";

const NICHT_PRUEFBAR = "Der zweite Faktor lässt sich gerade nicht prüfen. Bitte später erneut versuchen.";

/**
 * @param {{ store: any, k: string, sitzung: any, code: unknown }} a
 * @returns {Promise<{ ok: true } | { ok: false, status: number, fehler: string, grund: string, zweifaktor?: string, wartet?: number }>}
 */
export async function berichtigungFaktorFrisch({ store, k, sitzung, code }) {
  const nein = (status, fehler, grund, extra = {}) => ({ ok: false, status, fehler, grund, ...extra });
  const accountId = sitzung && sitzung.herkunft && typeof sitzung.herkunft === "object" ? String(sitzung.herkunft.accountId || "") : "";
  let eingerichtet;
  try {
    eingerichtet = accountId ? await kontoFaktorAktiv(store, accountId) : await rollenFaktorEingerichtet({ store, sitzung });
  } catch { return nein(503, NICHT_PRUEFBAR, "faktor nicht lesbar"); }
  if (!eingerichtet) return nein(403, ZWEITER_FAKTOR_EINRICHTEN, "kein faktor", { zweifaktor: "einrichten" });
  const c = typeof code === "string" ? code.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(c))
    return nein(403, "Bitte den aktuellen Code aus der App eingeben (kein Wiederherstellungscode).", "faktor fehlt", { zweifaktor: "code" });
  const f = accountId ? await kontoFaktorFrisch({ store, k, sitzung, code: c }) : await rollenFaktorFrisch({ store, k, sitzung, code: c });
  if (f.ok === true) return { ok: true };
  return { ...nein(f.status, f.fehler, f.grund, { zweifaktor: "code" }), ...(f.wartet ? { wartet: f.wartet } : {}) };
}
