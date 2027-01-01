/* ==========================================================================
   BETRIEBSERINNERUNGEN & AUSHANG-MITTEILUNGEN

   Drei Zustellarten aus ZUSTELLARTEN (src/lib/zustellung.js, server/lib/mitteilungen.mjs)
   waren in den persönlichen Benachrichtigungseinstellungen und im Serverversand
   vollständig eingerichtet, hatten aber noch keinen Erzeuger in den Aktionen:
     - `aushang`:        Neuer Aushang am Schwarzen Brett an die aktiven Personen im Betrieb
     - `uebergabeFehlt`: Erinnerung der Planung / Schichtverantwortung an die Beteiligten
                         einer vergangenen Schicht ohne hinterlegte Übergabe (24 h Sperrfrist)
     - `zeitFehlt`:      Erinnerung der Planung / Leitung an eine Person mit unbestätigten
                         vergangenen Schichtzeiten (7 Tage Sperrfrist wie Nachweis-Erinnerung)

   Rein fachliche Hilfsfunktionen ohne Ablage oder Versand — der Server prüft
   Rechte, Längen und Zustellwege wie bei jeder anderen Mitteilung.
   ========================================================================== */
import { besetzung, uebergabeAm, offeneErfassung, anBereichErlaubt, begriff } from "./fachlogik.js";
import { imDienst, einheitAm } from "../../server/lib/fachpruefung.mjs";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { addDays } from "../regelwerk.js";
import { darf } from "./berechtigung.js";
import { baueMitteilung } from "./zustellung.js";
import { heute, fDatum, fKurz } from "./datum.js";

export const ERINNERUNG_UEBERGABE_STUNDEN = 24;
export const ERINNERUNG_ZEIT_SPERRE_TAGE = 7;

const darfAnPersonSenden = (sitz, p) => !sitz || darf(sitz, "org.edit") || anBereichErlaubt(sitz, p);

/**
 * Erzeugt Mitteilungen der Art `aushang` für einen neuen, nicht bereits abgelaufenen Aushang
 * an alle aktiven, nicht anonymisierten Personen im Schreibumfang (ohne die verfassende Person selbst).
 * @param {any} m Betrieb @param {any} sitz Sitzung @param {any} f Formularwerte ({ titel, text, wichtig, bis })
 * @param {{ heuteTag?: string }} [o]
 * @returns {Array<any>}
 */
export function aushangMitteilungen(m, sitz, f, o = {}) {
  if (!m || !f || typeof f !== "object") return [];
  const tag = typeof o.heuteTag === "string" ? o.heuteTag : heute();
  if (f.bis && String(f.bis) < tag) return [];
  const titelRoh = String(f.titel ?? "").trim() || "Aushang am Schwarzen Brett";
  const titel = (f.wichtig ? `Wichtig: ${titelRoh}` : titelRoh).slice(0, 120);
  const text = String(f.text ?? "").trim().slice(0, 500);
  const ichId = sitz && sitz.person ? String(sitz.person.id) : null;
  return (m.personen || [])
    .filter((p) => p && !p.anonym && p.status !== "inaktiv" && imDienst(p, tag)
      && String(p.id) !== ichId && darfAnPersonSenden(sitz, p))
    .map((p) => baueMitteilung(m, p.id, "aushang", titel, text, "aushang"))
    .filter(Boolean);
}

export const uebergabeBezug = (datum, dienstId, einheitId = null) => `ueb|${datum}|${dienstId}|${einheitId || ""}`;

/**
 * Letzte Erinnerung zu einer fehlenden Schichtübergabe (für Anzeige und 24-Stunden-Sperrfrist).
 * @param {any} m Betrieb @param {string} datum @param {string} dienstId @param {string|null} [einheitId]
 * @param {{ jetzt?: number }} [o]
 * @returns {null | { zeit: number, datum: string, gesperrt: boolean }}
 */
export function letzteUebergabeErinnerung(m, datum, dienstId, einheitId = null, o = {}) {
  const bezug = uebergabeBezug(datum, dienstId, einheitId);
  const jetzt = typeof o.jetzt === "number" ? o.jetzt : Date.now();   // zeit-ok: Sperrfrist gegen Mehrfachversand, kein Fachdatum
  const zeit = (m && Array.isArray(m.nachrichten) ? m.nachrichten : [])
    .filter((n) => n && n.art === "uebergabeFehlt" && n.bezug === bezug)
    .map((n) => Date.parse(n.erstellt || "")).filter((t) => t > 0).sort((a, b) => b - a)[0];
  if (!zeit) return null;
  return { zeit, datum: betriebstag(new Date(zeit)), gesperrt: jetzt - zeit < ERINNERUNG_UEBERGABE_STUNDEN * 3600000 };
}

/**
 * Baut Erinnerungen der Art `uebergabeFehlt` an die eingeteilten Personen einer vergangenen Schicht ohne Übergabe.
 * @param {any} m Betrieb @param {any} sitz Sitzung @param {string} datum @param {string} dienstId @param {string|null} [einheitId]
 * @param {{ jetzt?: number, heuteTag?: string }} [o]
 * @returns {{ ok: true, nachrichten: Array<any> } | { ok: false, grund: string }}
 */
export function uebergabeErinnerung(m, sitz, datum, dienstId, einheitId = null, o = {}) {
  if (!m || !datum || !dienstId) return { ok: false, grund: "Tag oder Dienst fehlt." };
  const tag = typeof o.heuteTag === "string" ? o.heuteTag : heute();
  const da = (m.dienstarten || []).find((x) => x && x.id === dienstId);
  if (!da || da.posten || da.form === "ruf") return { ok: false, grund: "Für diesen Dienst ist keine Übergabe vorgesehen." };
  if (datum >= tag) return { ok: false, grund: "Für laufende oder künftige Tage wird noch keine fehlende Übergabe erinnert." };
  if (uebergabeAm(m, datum, dienstId, einheitId)) return { ok: false, grund: "Die Übergabe ist bereits erfasst." };
  const letzte = letzteUebergabeErinnerung(m, datum, dienstId, einheitId, o);
  if (letzte && letzte.gesperrt)
    return { ok: false, grund: `Für diese Schicht wurde bereits am ${fDatum(letzte.datum)} erinnert. Eine neue Erinnerung ist nach ${ERINNERUNG_UEBERGABE_STUNDEN} Stunden möglich.` };
  const b = besetzung(m, datum)[dienstId];
  const ichId = sitz && sitz.person ? String(sitz.person.id) : null;
  const empf = (b && Array.isArray(b.personen) ? b.personen : [])
    .filter((p) => p && !p.anonym && p.status !== "inaktiv" && imDienst(p, tag)
      && (!einheitId || einheitAm(p, datum) === einheitId)
      && String(p.id) !== ichId && darfAnPersonSenden(sitz, p));
  if (!empf.length) return { ok: false, grund: "Keine erreichbare Person dieser Schicht zum Erinnern gefunden." };
  const einheit = einheitId ? (m.einheiten || []).find((e) => e && e.id === einheitId) : null;
  const uebName = begriff(m, "uebergabe");
  const bezug = uebergabeBezug(datum, dienstId, einheitId);
  const titel = `${uebName} fehlt · ${da.name} ${fKurz(datum)}`;
  const text = `Für ${da.name} am ${fDatum(datum)}${einheit ? ` (${einheit.name})` : ""} ist noch keine ${uebName} hinterlegt. Bitte abstimmen bzw. nachtragen.`;
  const nachrichten = empf
    .map((p) => { const n = baueMitteilung(m, p.id, "uebergabeFehlt", titel, text, "uebergabe"); return n ? { ...n, bezug } : null; })
    .filter(Boolean);
  return nachrichten.length ? { ok: true, nachrichten } : { ok: false, grund: "Keine erreichbare Person dieser Schicht zum Erinnern gefunden." };
}

/**
 * Letzte Erinnerung zu unbestätigten vergangenen Zeiten einer Person (für Anzeige und 7-Tage-Sperrfrist).
 * @param {any} m Betrieb @param {any} personId
 * @param {{ jetzt?: number }} [o]
 * @returns {null | { zeit: number, datum: string, gesperrt: boolean }}
 */
export function letzteOffeneZeitenErinnerung(m, personId, o = {}) {
  const bezug = `zeit|${personId}`;
  const jetzt = typeof o.jetzt === "number" ? o.jetzt : Date.now();   // zeit-ok: Sperrfrist gegen Mehrfachversand, kein Fachdatum
  const zeit = (m && Array.isArray(m.nachrichten) ? m.nachrichten : [])
    .filter((n) => n && n.art === "zeitFehlt" && n.bezug === bezug)
    .map((n) => Date.parse(n.erstellt || "")).filter((t) => t > 0).sort((a, b) => b - a)[0];
  if (!zeit) return null;
  return { zeit, datum: betriebstag(new Date(zeit)), gesperrt: jetzt - zeit < ERINNERUNG_ZEIT_SPERRE_TAGE * 86400000 };
}

/**
 * Baut eine Erinnerung der Art `zeitFehlt` an eine Person mit offenen vergangenen Schichtzeiten.
 * @param {any} m Betrieb @param {any} personId
 * @param {{ jetzt?: number, heuteTag?: string }} [o]
 * @returns {{ ok: true, nachricht: any } | { ok: false, grund: string }}
 */
export function offeneZeitenErinnerung(m, personId, o = {}) {
  const tag = typeof o.heuteTag === "string" ? o.heuteTag : heute();
  const p = m && (m.personen || []).find((x) => x && x.id === personId);
  if (!p || p.anonym || p.status === "inaktiv" || !imDienst(p, tag))
    return { ok: false, grund: "Diese Person ist nicht mehr aktiv im Betrieb." };
  const offen = offeneErfassung(m, p, addDays(tag, -1));
  if (!offen.length) return { ok: false, grund: "Es sind keine vergangenen Zeiten offen." };
  const letzte = letzteOffeneZeitenErinnerung(m, personId, o);
  if (letzte && letzte.gesperrt)
    return { ok: false, grund: `Die letzte Erinnerung ging am ${fDatum(letzte.datum)} an die Person. Eine neue ist erst nach ${ERINNERUNG_ZEIT_SPERRE_TAGE} Tagen möglich.` };
  const tageText = offen.slice(0, 4).map((x) => fKurz(typeof x === "string" ? x : x.datum)).join(", ") + (offen.length > 4 ? ` (+${offen.length - 4})` : "");
  const titel = offen.length === 1 ? "1 offene Zeit bestätigen" : `${offen.length} offene Zeiten bestätigen`;
  const text = offen.length === 1
    ? `Für deine Schicht am ${tageText} steht die Zeitbestätigung noch aus. Bitte unter „Meine Schichten“ bestätigen oder korrigieren.`
    : `Für ${offen.length} vergangene Schichten (${tageText}) steht die Zeitbestätigung noch aus. Bitte unter „Meine Schichten“ bestätigen oder korrigieren.`;
  const n = baueMitteilung(m, personId, "zeitFehlt", titel, text, "meine");
  return n ? { ok: true, nachricht: { ...n, bezug: `zeit|${personId}` } } : { ok: false, grund: "Die Person ist nicht mehr vorhanden." };
}
