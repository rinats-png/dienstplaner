/* ==========================================================================
   VERWAISTE TAGESZUORDNUNGEN (einsatzbereiche, Springer-Zuordnung)

   `einsatzbereiche["Person|Tag"]` ordnet einen Dienst, den eine Person an diesem Tag hat, einer Einheit zu (einsatzbereiche.mjs). Fällt der
   Dienst weg, würde die Zuordnung stehen bleiben und gälte still wieder, sobald die Person an dem Tag erneut eingeteilt wird — dann in einer
   Einheit, die niemand mehr bestimmt hat. Dieses Modul nimmt sie in demselben Schreibvorgang mit:

   - Entfernt wird nur ein Eintrag, dessen Person am Tag VORHER einen Dienst hatte und NACHHER keinen mehr hat (Abweichung geändert oder
     entfernt, Abwesenheiten zählen nicht), und dessen Zuordnung dieser Schreibvorgang nicht selbst ändert.
   - Alles andere bleibt: Zuordnungen ohne Dienst, die schon vorher so standen (vorbereitete Einträge, ältere Bestände), und Zuordnungen zu
     Tagen, an denen sich nichts ändert. Ein Betrieb ohne `einsatzbereiche` (ältere Pläne) bleibt unverändert.
   - Gerechnet wird nur über die Schlüssel, deren `abweichungen` sich unterscheiden und die eine Zuordnung tragen.
   Rein, ohne Uhr; Eingaben bleiben unverändert; wirft nie.
   ========================================================================== */
import { personTag } from "./engine/plan.mjs";
import { einsatzSchluessel } from "./einsatzbereiche.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Der Betrieb für die Frage „hat die Person an dem Tag einen Dienst?“: ohne Abwesenheiten und ohne Entwurfssicht. @param {any} m */
const alsPlan = (m) => ({ ...m, sichtEntwuerfe: undefined, abwesenheiten: [], abweichungen: istObjekt(m.abweichungen) ? m.abweichungen : {},
  personen: Array.isArray(m.personen) ? m.personen : [], dienstarten: Array.isArray(m.dienstarten) ? m.dienstarten : [], einheiten: Array.isArray(m.einheiten) ? m.einheiten : [] });
const dienstAm = (m, p, d) => { const id = personTag(m, p, d).dienstId; return typeof id === "string" && id !== "" && id !== "-"; };

/**
 * Die Zuordnungen, die der Übergang `vorher` → `nachher` (ein Betrieb, roh) verwaist: Schlüssel „Person|Tag“.
 * @param {any} vorher @param {any} nachher @returns {string[]}
 */
export function waisenZuordnungen(vorher, nachher) {
  try {
    if (!istObjekt(vorher) || !istObjekt(nachher) || !istObjekt(nachher.einsatzbereiche)) return [];
    const eb = nachher.einsatzbereiche, ebAlt = istObjekt(vorher.einsatzbereiche) ? vorher.einsatzbereiche : {};
    const abAlt = istObjekt(vorher.abweichungen) ? vorher.abweichungen : {}, abNeu = istObjekt(nachher.abweichungen) ? nachher.abweichungen : {};
    const kandidaten = Object.keys(eb).filter((k) => hat(ebAlt, k) && ebAlt[k] === eb[k] && abAlt[k] !== abNeu[k]);
    if (!kandidaten.length) return [];
    const personen = new Map((Array.isArray(nachher.personen) ? nachher.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
    const A = alsPlan(vorher), N = alsPlan(nachher);
    return kandidaten.filter((k) => {
      const s = einsatzSchluessel(k), p = s ? personen.get(s.pid) : undefined;
      return !!s && !!p && dienstAm(A, p, s.tag) && !dienstAm(N, p, s.tag);
    });
  } catch {
    return [];
  }
}

/**
 * Der Betrieb `nachher` ohne die verwaisten Zuordnungen; ohne Waise dasselbe Objekt.
 * @param {any} vorher @param {any} nachher @returns {{ mandant: any, entfernt: number }}
 */
export function zuordnungenBereinigen(vorher, nachher) {
  const waisen = waisenZuordnungen(vorher, nachher);
  if (!waisen.length) return { mandant: nachher, entfernt: 0 };
  const weg = new Set(waisen);
  return { mandant: { ...nachher, einsatzbereiche: Object.fromEntries(Object.entries(nachher.einsatzbereiche).filter(([k]) => !weg.has(k))) }, entfernt: waisen.length };
}

/**
 * Im Bestand, an Ort und Stelle (wie einsatzbereicheAngleichen): je Betrieb die verwaisten Zuordnungen gegen den gespeicherten Stand entfernen.
 * `m.einsatzbereiche` wird ersetzt, nie verändert (das Objekt kann mit dem gespeicherten Stand geteilt sein). Ohne gespeicherten Stand: nichts.
 * @param {any} bestand zu schreiben @param {any} vorher gespeichert @returns {number} Zahl der entfernten Zuordnungen
 */
export function bestandZuordnungenBereinigen(bestand, vorher) {
  let n = 0;
  if (!istObjekt(bestand) || !Array.isArray(bestand.mandanten)) return 0;
  const alt = new Map((Array.isArray(vorher && vorher.mandanten) ? vorher.mandanten : []).filter(istObjekt).map((m) => [m.id, m]));
  let mandantenNeu = null;
  for (let mi = 0; mi < bestand.mandanten.length; mi++) {
    const m = bestand.mandanten[mi];
    const a = istObjekt(m) ? alt.get(m.id) : undefined;
    if (!a) continue;
    const r = zuordnungenBereinigen(a, m);
    if (!r.entfernt) continue;
    n += r.entfernt;
    if (Object.isFrozen(m)) {
      if (!mandantenNeu) mandantenNeu = [...bestand.mandanten];
      mandantenNeu[mi] = { ...m, einsatzbereiche: r.mandant.einsatzbereiche };
    } else {
      m.einsatzbereiche = r.mandant.einsatzbereiche;
    }
  }
  if (mandantenNeu) bestand.mandanten = mandantenNeu;
  return n;
}
