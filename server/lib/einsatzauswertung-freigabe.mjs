/* ==========================================================================
   EINSATZAUSWERTUNG — REINE FREIGABEPRÜFUNG (20.03 & 22.02, E7.3 / L-10)

   Aus entwurfsmodell-aktivierung.mjs herausgelöst (dort weiter re-exportiert),
   damit server/lib/sicht.mjs die wirksame Freigabe inkl. automatischer Sperrung
   nach einer Erhöhung von mitbestimmungsnachweis.stand zyklusfrei und ohne
   Ablage-/Rechte-Importbaum prüfen kann.
   ========================================================================== */
import { einsatzAuswertungAn } from "./schalter.mjs";

export const NACHWEIS_FELD = "mitbestimmungsnachweis";
export const EINSATZ_AUSWERTUNG_FELD = "einsatzAuswertung";
export const VERTRETUNGEN = Object.freeze(["betriebsrat", "personalrat", "mav", "keine"]);

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const text = (x, min, max) => typeof x === "string" && x.trim().length >= min && x.length <= max;

/**
 * Der gespeicherte Nachweis, wenn vollständig (vom Server gesetzt), sonst null.
 * @param {any} m
 */
export function gespeicherterNachweis(m) {
  const n = istObjekt(m) && istObjekt(m.einstellungen) ? m.einstellungen[NACHWEIS_FELD] : null;
  return istObjekt(n) && Number.isInteger(n.stand) && n.stand >= 1 && typeof n.am === "string" && typeof n.von === "string"
    && VERTRETUNGEN.includes(n.vertretung) ? n : null;
}

/**
 * Ist die Einsatzauswertung (20.03 & 22.02, inkl. Nachweise verlängerter Einsätze)
 * für Betrieb `m` per PB-37-analogem 2-Schritt-Opt-in freigegeben? Fail-closed:
 * verlangt globalen Schalter, aktiv === true, gültigen Mitbestimmungsnachweis im
 * exakt referenzierten Stand, konsistenten Vertretungsmodus und dokumentierte Grundlage.
 * @param {any} m Betrieb (Mandant)
 * @param {any} [an] globaler Schalter
 */
export function einsatzAuswertungFreigegeben(m, an = einsatzAuswertungAn()) {
  if (an !== true || !istObjekt(m) || !istObjekt(m.einstellungen)) return false;
  const e = m.einstellungen[EINSATZ_AUSWERTUNG_FELD];
  if (!istObjekt(e) || e.aktiv !== true) return false;
  if (!Number.isInteger(e.nachweisStand) || e.nachweisStand < 1) return false;
  if (!text(e.rechtsgrundlage, 10, 1000)) return false;
  const n = gespeicherterNachweis(m);
  if (!n || n.stand !== e.nachweisStand) return false;
  if (n.vertretung === "keine") {
    return e.vertretungsModus === "ohne_vertretung"
      && e.ohneVertretungBestaetigt === true
      && text(n.keineVertretungGrund, 10, 500);
  }
  return e.vertretungsModus === "mit_vertretung"
    && text(e.dokumentationRef, 3, 300)
    && Array.isArray(n.vereinbarungen)
    && n.vereinbarungen.length >= 1
    && n.vereinbarungen.every((v) => istObjekt(v) && text(v.fundstelle, 3, 300));
}
