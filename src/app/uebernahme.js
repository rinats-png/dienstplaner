/* ==========================================================================
   „MEINEN STAND ÜBERNEHMEN“ NACH EINEM KONFLIKT

   Der eigene Stand ersetzt den gespeicherten — außer dort, wo der Server das
   über das Speichern nie annimmt: Stempel und Ist-Zeiten gestempelter Tage,
   Ist-Zeiten abgeschlossener Monate und die eigene Ist-Zeit von Leitung und
   Planung. Dort gilt der gespeicherte Wert, sonst würde der ganze Stand
   abgewiesen. Was davon vom eigenen Stand abweicht, steht in `ausgelassen`.
   Die Prüfung selbst bleibt beim Server.
   ========================================================================== */

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const gleich = (a, b) => {
  if (a === b) return true;
  if (!objekt(a) || !objekt(b)) return Array.isArray(a) && Array.isArray(b) && JSON.stringify(a) === JSON.stringify(b);
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every((f) => gleich(a[f], b[f]));
};
/* Wie schreibumfang(rolle) === "voll" auf dem Server (rechte.mjs). */
const VOLL = ["leitung", "planer", "kunde"];

/**
 * @param {any} meiner  eigener Stand der Oberfläche
 * @param {any} server  aktueller Stand aus der Konfliktantwort
 * @param {{rolle?: string|null, person?: string|number|null}|null} zugang
 * @returns {{ bestand: any, ausgelassen: {name: string, datum: string, meiner: any, gespeichert: any}[] }}
 */
export function meinStandAngleichen(meiner, server, zugang) {
  const ausgelassen = [];
  if (!meiner || !Array.isArray(meiner.mandanten) || !server || !Array.isArray(server.mandanten))
    return { bestand: meiner, ausgelassen };
  const eigen = zugang && VOLL.includes(String(zugang.rolle)) && zugang.person !== null && zugang.person !== undefined
    ? String(zugang.person) : null;
  const mandanten = meiner.mandanten.map((m) => {
    const s = m && server.mandanten.find((x) => x && x.id === m.id);
    if (!s) return m;
    const aus = { ...m };
    for (const f of ["einstempeln", "monatsabschluss", "istEingefroren"]) if (s[f] !== undefined) aus[f] = s[f];
    const meine = objekt(m.erfassung) ? m.erfassung : {}, dort = objekt(s.erfassung) ? s.erfassung : {};
    const erfassung = { ...meine };
    for (const k of new Set([...Object.keys(meine), ...Object.keys(dort)])) {
      const [pid, datum = ""] = k.split("|");
      const abschluss = objekt(s.monatsabschluss) ? s.monatsabschluss[datum.slice(0, 7)] : null;
      const fest = !!(objekt(s.einstempeln) && s.einstempeln[k]) || !!(abschluss && abschluss.abgeschlossen === true)
        || pid === eigen;
      if (!fest || gleich(meine[k], dort[k])) continue;
      if (dort[k] === undefined) delete erfassung[k]; else erfassung[k] = dort[k];
      const p = (m.personen || []).find((x) => x && String(x.id) === pid);
      ausgelassen.push({ name: p ? `${p.vorname} ${p.nachname}` : pid, datum, meiner: meine[k] ?? null, gespeichert: dort[k] ?? null });
    }
    aus.erfassung = erfassung;
    return aus;
  });
  return { bestand: { ...meiner, mandanten }, ausgelassen };
}
