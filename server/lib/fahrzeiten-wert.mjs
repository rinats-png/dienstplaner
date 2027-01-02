/* Wertform der Lenk- und Ruhezeiten (`fahrzeiten`, Ansicht „Lenkzeiten“). Je Schlüssel „Person|Tag“ ein Eintrag mit
   Lenkzeit und Ruhezeit davor (Minuten, ganze Zahl ab 0), Unterbrechungen (Liste von Minuten über 0) und Kennzeichen (Text).
   Ein Eintrag mit anderer Form (Text als Lenkzeit, Unterbrechungen als Text) brachte die Ansicht zum Absturz, sobald die
   Leitung sie öffnete. Wie anonymWertFehler: neu gesetzt oder geändert nur gültig; ein unverändert zurückgeschriebener,
   schon vorhandener Eintrag blockiert das Speichern nicht. Rein. */
export const FAHRZEIT_UNGUELTIG_CODE = "FAHRZEIT_UNGUELTIG";

const minuten = (w) => w === undefined || (typeof w === "number" && Number.isFinite(w) && w >= 0 && w <= 10080);

/** @param {unknown} e @returns {boolean} */
function eintragGueltig(e) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return false;
  const x = /** @type {Record<string, any>} */ (e);
  if (!minuten(x.lenkzeit) || !minuten(x.ruhezeitDavor)) return false;
  if (x.kennzeichen !== undefined && (typeof x.kennzeichen !== "string" || x.kennzeichen.length > 40)) return false;
  if (x.unterbrechungen !== undefined && !(Array.isArray(x.unterbrechungen) && x.unterbrechungen.length <= 24
    && x.unterbrechungen.every((n) => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 10080))) return false;
  return true;
}

/**
 * @param {any} alt gespeicherter Bestand (null: alles ist neu) @param {any} neu zu schreibender Bestand
 * @returns {string | null}
 */
export function fahrzeitenWertFehler(alt, neu) {
  const liste = (/** @type {any} */ x) => (x && Array.isArray(x.mandanten) ? x.mandanten : []).filter((m) => m && typeof m === "object");
  for (const m of liste(neu)) {
    const f = m.fahrzeiten;
    if (f === undefined || f === null) continue;
    if (typeof f !== "object" || Array.isArray(f)) return "Die Lenk- und Ruhezeiten haben eine ungültige Form.";
    const vorher = liste(alt).find((a) => a.id === m.id);
    const vf = vorher && vorher.fahrzeiten && typeof vorher.fahrzeiten === "object" ? vorher.fahrzeiten : {};
    for (const [k, e] of Object.entries(f)) {
      if (eintragGueltig(e) || JSON.stringify(vf[k]) === JSON.stringify(e)) continue;
      return "Lenkzeit und Ruhezeit müssen Minuten ab 0 sein, Unterbrechungen eine Liste von Minuten und das Kennzeichen ein Text.";
    }
  }
  return null;
}
