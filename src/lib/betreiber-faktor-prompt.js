/* ==========================================================================
   CRYSTAL 1.5 — Wiederverwendbare Abfrage eines frischen Betreiber-2FA-Codes

   Nutzt den zentralen <Fenster>-Dialog (src/ui/rueckfrage.jsx) mit den
   Passwortverwalter-Schutzattributen aus src/lib/eingabefelder.js (CODEFELD).
   Der eingegebene Code wird weder in State noch im Storage abgelegt und nach
   dem Versuch sofort verworfen.
   ========================================================================== */
import { eingabeDialog } from "../ui/rueckfrage.jsx";
import { CODEFELD } from "./eingabefelder.js";

const MAX_VERSUCHE = 3;

export function istFrischerFaktorFehler(errOderAntwort) {
  if (!errOderAntwort || typeof errOderAntwort !== "object") return false;
  const status = errOderAntwort.status;
  const zf = errOderAntwort.zweifaktor || (errOderAntwort.daten && errOderAntwort.daten.zweifaktor);
  return status === 401 && (zf === "erforderlich" || zf === "falsch");
}

export async function betreiberFaktorAbfragen({
  aktion = "Diese Aktion",
  fehlermeldung = "",
  eingabeFn = eingabeDialog,
} = {}) {
  const hinweis = fehlermeldung
    ? `${fehlermeldung}\n\nBitte einen aktuellen 6-stelligen Code aus der Authenticator-App (oder einen Wiederherstellungscode) eingeben.`
    : `${aktion} erfordert eine frische Bestätigung.\n\nBitte den aktuellen 6-stelligen Code aus der Authenticator-App (oder einen Wiederherstellungscode) eingeben.`;
  const roh = await eingabeFn(hinweis, {
    titel: "Frischer 2FA-Code erforderlich",
    label: "Code aus der App (TOTP) oder Wiederherstellungscode",
    platzhalter: "6-stelliger Code",
    jaText: "Bestätigen",
    neinText: "Abbrechen",
    eingabetyp: "text",
    inpProps: { ...CODEFELD, maxLength: 24 },
  });
  if (typeof roh !== "string") return null;
  const code = roh.trim();
  return code || null;
}

/**
 * Führt eine Betreiber-Schreibaktion aus. Bei `401` mit
 * `zweifaktor: "erforderlich"` oder `"falsch"` wird der zentrale 2FA-Dialog
 * geöffnet und die Aktion mit dem frischen Code wiederholt (ohne die Sitzung
 * zu beenden und ohne den Code zu speichern). `403` (`einrichten`) wird direkt
 * weitergereicht, damit kein aussichtsloser Code-Dialog erscheint.
 *
 * @template T
 * @param {(zweifaktor?: string) => Promise<T>} aktionFn
 * @param {{ aktion?: string, eingabeFn?: typeof eingabeDialog, maxVersuche?: number }} [opt]
 * @returns {Promise<T>}
 */
export async function mitFrischemBetreiberFaktor(aktionFn, {
  aktion = "Diese Aktion",
  eingabeFn = eingabeDialog,
  maxVersuche = MAX_VERSUCHE,
} = {}) {
  let code = "";
  for (let versuch = 0; versuch <= maxVersuche; versuch++) {
    try {
      return await aktionFn(code || undefined);
    } catch (err) {
      if (!istFrischerFaktorFehler(err) || versuch >= maxVersuche) throw err;
      const zf = err.zweifaktor || (err.daten && err.daten.zweifaktor);
      const fehlermeldung = zf === "falsch"
        ? (err.message || "Der eingegebene Code stimmt nicht oder wurde bereits verwendet.")
        : "";
      const neu = await betreiberFaktorAbfragen({ aktion, fehlermeldung, eingabeFn });
      if (!neu) {
        throw Object.assign(new Error("Abgebrochen — kein frischer 2FA-Code eingegeben."), {
          status: err.status || 401,
          zweifaktor: zf,
          abgebrochen: true,
        });
      }
      code = neu;
    }
  }
}

/**
 * Variante für Fetch-Helfer, die `{ status, daten }` statt einer Exception
 * zurückgeben (z. B. `rueckmeldungSenden`).
 *
 * @param {(zweifaktor?: string) => Promise<{ status: number, daten: any }>} aktionFn
 * @param {{ aktion?: string, eingabeFn?: typeof eingabeDialog, maxVersuche?: number }} [opt]
 * @returns {Promise<{ status: number, daten: any }>}
 */
export async function mitFrischemBetreiberFaktorAntwort(aktionFn, {
  aktion = "Diese Aktion",
  eingabeFn = eingabeDialog,
  maxVersuche = MAX_VERSUCHE,
} = {}) {
  let code = "";
  for (let versuch = 0; versuch <= maxVersuche; versuch++) {
    const res = await aktionFn(code || undefined);
    if (!istFrischerFaktorFehler(res) || versuch >= maxVersuche) return res;
    const zf = res.daten && res.daten.zweifaktor;
    const fehlermeldung = zf === "falsch"
      ? ((res.daten && res.daten.fehler) || "Der eingegebene Code stimmt nicht oder wurde bereits verwendet.")
      : "";
    const neu = await betreiberFaktorAbfragen({ aktion, fehlermeldung, eingabeFn });
    if (!neu) {
      return {
        ...res,
        daten: {
          ...(res.daten && typeof res.daten === "object" ? res.daten : {}),
          fehler: "Abgebrochen — kein frischer 2FA-Code eingegeben.",
          abgebrochen: true,
        },
      };
    }
    code = neu;
  }
}
