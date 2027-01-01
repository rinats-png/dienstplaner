import { sitzungsRaumTor } from "./loeschbuch.mjs";
import { bestandLesenStreng, voruebergehend } from "./bestand.mjs";
import { wirksameRolle, eigenerMandant } from "./rechte.mjs";
import { rollenSitzungOhneFaktor } from "./betreiber-zweifaktor.mjs";
import { sitzungBeenden } from "./sitzungen.mjs";
import { kiBetriebsEntscheidung } from "./ki-steuerung.mjs";
import { kiNotschalterGreift } from "./schalter.mjs";
import { tarifZugriffPruefen } from "./tarif-weg.mjs";
import { TARIF_FEHLERCODES } from "./tarifzugriff.mjs";

/* ==========================================================================
   GEMEINSAMER ROUTENSCHUTZ FÜR INTELLIGENCE-ENDPUNKTE (W29-19 P2/P3)

   Reine Server-Prüfhilfe ohne Gateway-Import:
   - `istFremdSitzung`: sperrt Demo-, Sicherungs-, Intelligence-, Platzhalter-
     und Support-Sitzungen (`s.support === true`) einheitlich.
   - `kiFrischFrei`: prüft nach asynchronen Schritten (Bremse, Rumpflesen,
     optionaler KI-Aufruf) Raumtor, streng gelesenen Bestand, Pflicht-2FA
     (`rollenSitzungOhneFaktor` inkl. `sitzungBeenden`), wirksame Rolle,
     Notschalter, Betriebssteuerung, optional Tarif (`R16`) und optional
     Credit-Sperre (fail-closed). Bei Post-Call-Prüfung (`nachAufruf` bzw.
     gesetztes `creditsPruefen`): Tarif-Sperre → `403`, Credit-Sperre →
     `402` (`KI_KONTINGENT`, `kiStatus`/`hinweisCode: "credits_erschoepft"`).
   - `mitKiHinweis`: ergänzt optionale, zulässige Status-/Hinweisfelder
     (`kiStatus` / `hinweisCode`: `"credits_erschoepft"` | `"limit_erreicht"`).
   ========================================================================== */

export const KI_HINWEIS_CODES = Object.freeze({
  creditsErschoepft: "credits_erschoepft",
  limitErreicht: "limit_erreicht",
});

/** @type {Set<string>} */
const ERLAUBTE_HINWEIS_CODES = new Set(Object.values(KI_HINWEIS_CODES));

/** Ergänzt optionale, einheitliche Status-/Hinweisfelder (`kiStatus`, `hinweisCode`) für KI-Rückfälle. */
export function mitKiHinweis(payload, hinweisCode = null) {
  const basis = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const code = typeof hinweisCode === "string" && ERLAUBTE_HINWEIS_CODES.has(hinweisCode) ? hinweisCode : null;
  if (!code) return basis;
  return { ...basis, kiStatus: code, hinweisCode: code };
}

const standardAntwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

/** True für Sonder-/Fremdzugänge, die auf regulären KI-/Governance-Endpunkten abzuweisen sind. */
export const istFremdSitzung = (s) =>
  !s || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;

/**
 * Frische Fail-Closed-Prüfung vor einem KI-Aufruf (nach Bremse/Rumpflesen) und nach einem KI-Aufruf.
 * @param {{
 *   store: any,
 *   s: any,
 *   sitzungsToken?: string | null,
 *   rollen: Set<string>,
 *   funktionen: string[],
 *   pfad: string,
 *   art?: "lesen" | "schreiben",
 *   tarifPruefen?: boolean,
 *   creditsPruefen?: ((mandant: any) => boolean) | null,
 *   nachAufruf?: boolean,
 *   antwort?: (d: any, status?: number) => Response,
 * }} opt
 */
export async function kiFrischFrei({
  store,
  s,
  sitzungsToken = null,
  rollen,
  funktionen,
  pfad,
  art = "lesen",
  tarifPruefen = false,
  creditsPruefen = null,
  nachAufruf = typeof creditsPruefen === "function",
  antwort = standardAntwort,
}) {
  try {
    const tor = await sitzungsRaumTor(store, s);
    if (tor) return { ok: false, response: tor };
  } catch {
    return {
      ok: false,
      response: antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503),
    };
  }

  let neu = null;
  try {
    neu = await bestandLesenStreng(store, s.bestand);
  } catch (e) {
    if (voruebergehend(e)) {
      return {
        ok: false,
        response: antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503),
      };
    }
    return {
      ok: false,
      response: antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500),
    };
  }
  if (!neu || !neu.bestand) {
    return { ok: false, response: antwort({ fehler: "Gibt es nicht." }, 404) };
  }

  const rolleWirksam = wirksameRolle(s, neu.bestand);
  if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
    if (sitzungsToken) await sitzungBeenden(sitzungsToken);
    return {
      ok: false,
      response: antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401),
    };
  }
  if (!rollen || !rollen.has(rolleWirksam)) {
    return { ok: false, response: antwort({ fehler: "Keine Berechtigung." }, 403) };
  }

  const mandant = eigenerMandant(neu.bestand, s);
  const erlaubteFunktionen = mandant && !kiNotschalterGreift(s.bestand, mandant.id)
    ? funktionen.filter((f) => kiBetriebsEntscheidung(mandant.einstellungen, f) === "OK")
    : [];
  if (!mandant || erlaubteFunktionen.length === 0) {
    return { ok: false, response: antwort({ fehler: "Gibt es nicht." }, 404) };
  }

  if (tarifPruefen === true) {
    try {
      const tarifErg = await tarifZugriffPruefen({
        store,
        s: { ...s, rolle: rolleWirksam },
        betrieb: mandant,
        funktionsNr: "R16",
        pfad,
        art,
        wer: { rolle: rolleWirksam, weg: pfad },
      });
      if (!tarifErg || tarifErg.blockiert) {
        return {
          ok: false,
          response: antwort(
            nachAufruf
              ? {
                ok: false,
                code: (tarifErg && tarifErg.code) || TARIF_FEHLERCODES.NICHT_ENTHALTEN,
                fehler: "Diese Funktion ist im aktuellen Tarif nicht enthalten.",
              }
              : { fehler: "Gibt es nicht." },
            nachAufruf ? 403 : 404,
          ),
        };
      }
    } catch (e) {
      if (voruebergehend(e)) {
        return {
          ok: false,
          response: antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503),
        };
      }
      return {
        ok: false,
        response: antwort(
          nachAufruf
            ? {
              ok: false,
              code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
              fehler: "Diese Funktion ist im aktuellen Tarif nicht enthalten.",
            }
            : { fehler: "Gibt es nicht." },
          nachAufruf ? 403 : 404,
        ),
      };
    }
  }

  if (typeof creditsPruefen === "function" && creditsPruefen(mandant)) {
    return {
      ok: false,
      response: antwort(
        mitKiHinweis(
          {
            ok: false,
            code: "KI_KONTINGENT",
            fehler: "Das monatliche Credit-Kontingent ist ausgeschöpft.",
          },
          KI_HINWEIS_CODES.creditsErschoepft,
        ),
        402,
      ),
    };
  }

  return { ok: true, bestand: neu.bestand, mandant, rolleWirksam, erlaubteFunktionen };
}
