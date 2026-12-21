/* ==========================================================================
   „MEINEN STAND ÜBERNEHMEN“ NACH EINEM KONFLIKT

   Der eigene Stand ersetzt den gespeicherten — außer dort, wo der Server das
   über das Speichern nie annimmt: Stempel und Ist-Zeiten gestempelter Tage,
   Ist-Zeiten abgeschlossener Monate, Tage mit einer Selbstauskunft, die der
   eigene Stand nicht so kennt, und die eigene Ist-Zeit (auch unter einer
   zweiten Kennung mit gleicher Personalnummer). Dort gilt der gespeicherte
   Wert, sonst würde der ganze Stand abgewiesen. Was davon selbst geändert
   wurde und abweicht, steht in `ausgelassen`. Ob die Sitzung über die Zeit
   von Leitung und Planung entscheiden darf, weiß nur der Server: Sagt er
   ENTSCHEIDENDE_NEU, gehen diese Ist-Zeiten ein zweites Mal nicht mit.
   Die Prüfung selbst bleibt beim Server.
   ========================================================================== */

import { personalnummerNorm, fruehereNummern } from "../../server/lib/personalnummer.mjs";
import { bestaetigtText } from "../../server/lib/pruefstand.mjs";
import { heute as heuteBerlin } from "../lib/datum.js";

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const gleich = (a, b) => {
  if (a === b) return true;
  if (!objekt(a) || !objekt(b)) return Array.isArray(a) && Array.isArray(b) && JSON.stringify(a) === JSON.stringify(b);
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every((f) => gleich(a[f], b[f]));
};
/* Wie schreibumfang(rolle) === "voll" auf dem Server (rechte.mjs). */
const VOLL = ["leitung", "planer", "kunde"];

const nummern = (p) => new Set(p ? [personalnummerNorm(p.personalnummer), ...fruehereNummern(p)].filter(Boolean) : []);
const person = (m, id) => (Array.isArray(m && m.personen) ? m.personen : []).find((x) => x && String(x.id) === String(id));
/* Wie selbeIdentitaet auf dem Server: dieselbe Kennung oder eine gemeinsame (auch frühere) Personalnummer. */
function selbe(m, a, b) {
  if (String(a) === String(b)) return true;
  const na = nummern(person(m, a));
  return [...nummern(person(m, b))].some((n) => na.has(n));
}
/* Leitung und Planung: Über ihre Zeit entscheidet der Server strenger. */
const entscheidet = (p, heute) => !!p && !p.anonym && VOLL.includes(p.rolle)
  && !(typeof p.austritt === "string" && p.austritt && p.austritt.slice(0, 10) < heute);
/* Der Antragsteil einer Selbstauskunft entsteht und ändert sich nie über das Speichern (stempelintegritaet.mjs). */
const antragFest = (x) => [x.id, x.von, x.gestellt, x.vorschlag, x.grund, x.wieGeplant, x.abweichung, x.status, x.entschieden ?? null];
function selbstauskunftWiderspricht(meiner, dort) {
  const a = objekt(dort) ? dort.selbstauskunft : undefined, e = objekt(meiner) ? meiner.selbstauskunft : undefined;
  if (a === undefined && e === undefined) return false;
  if (!objekt(a) || !objekt(e)) return true;
  return !gleich(antragFest(e), antragFest(a)) || (a.status !== "genehmigt" && meiner.bestaetigt === true);
}

/**
 * @param {any} meiner  eigener Stand der Oberfläche
 * @param {any} server  aktueller Stand aus der Konfliktantwort
 * @param {{rolle?: string|null, person?: string|number|null}|null} zugang
 * @param {{gelesen?: any, ohneEntscheidende?: boolean, heute?: string}} [o]  gelesen: der zuletzt vom Server
 *   gelesene oder gespeicherte Stand — was dagegen unverändert ist, hat niemand hier geändert und wird nicht genannt.
 * @returns {{ bestand: any, ausgelassen: {name: string, datum: string, meiner: any, gespeichert: any}[] }}
 */
export function meinStandAngleichen(meiner, server, zugang, o = {}) {
  const ausgelassen = [];
  if (!meiner || !Array.isArray(meiner.mandanten) || !server || !Array.isArray(server.mandanten))
    return { bestand: meiner, ausgelassen };
  const voll = !!zugang && VOLL.includes(String(zugang.rolle));
  const ich = voll && zugang.person !== null && zugang.person !== undefined && String(zugang.person) !== ""
    ? String(zugang.person) : null;
  const heute = o.heute || heuteBerlin();
  const mandanten = meiner.mandanten.map((m) => {
    const s = m && server.mandanten.find((x) => x && x.id === m.id);
    if (!s) return m;
    const aus = { ...m };
    for (const f of ["einstempeln", "monatsabschluss", "istEingefroren"]) if (s[f] !== undefined) aus[f] = s[f];
    const meine = objekt(m.erfassung) ? m.erfassung : {}, dort = objekt(s.erfassung) ? s.erfassung : {};
    const erfassung = { ...meine };
    const g = o.gelesen && Array.isArray(o.gelesen.mandanten) ? o.gelesen.mandanten.find((x) => x && x.id === m.id) : null;
    const gelesen = g ? (objekt(g.erfassung) ? g.erfassung : {}) : null;
    /* Zugang ohne Person: Als eigene Zeit zählt jede von Leitung und Planung (wie daten.mjs). */
    const fremdeSperre = (pid) => (ich !== null ? selbe(s, ich, pid) : voll && entscheidet(person(s, pid), heute))
      || (!!o.ohneEntscheidende && entscheidet(person(s, pid), heute));
    for (const k of new Set([...Object.keys(meine), ...Object.keys(dort)])) {
      const [pid, datum = ""] = k.split("|");
      const abschluss = objekt(s.monatsabschluss) ? s.monatsabschluss[datum.slice(0, 7)] : null;
      const fest = !!(objekt(s.einstempeln) && s.einstempeln[k]) || !!(abschluss && abschluss.abgeschlossen === true)
        || selbstauskunftWiderspricht(meine[k], dort[k]) || fremdeSperre(pid);
      if (!fest || gleich(meine[k], dort[k])) continue;
      if (dort[k] === undefined) delete erfassung[k]; else erfassung[k] = dort[k];
      if (gelesen && gleich(meine[k], gelesen[k])) continue;   // nur von anderen geändert
      const p = person(m, pid);
      ausgelassen.push({ name: p ? `${p.vorname} ${p.nachname}` : pid, datum, meiner: meine[k] ?? null, gespeichert: dort[k] ?? null });
    }
    aus.erfassung = erfassung;
    return aus;
  });
  return { bestand: { ...meiner, mandanten }, ausgelassen };
}

/** Eine Zeile der Liste „Nicht übernommen“: eigener und gespeicherter Wert, mit allem, worin sie sich unterscheiden. */
export function abweichungText({ meiner, gespeichert }) {
  const beide = [meiner, gespeichert].map((e) => (objekt(e) ? e : {}));
  const anders = (f) => !gleich(beide[0][f] ?? null, beide[1][f] ?? null);
  const [a, b] = beide.map((e) => {
    const t = [e.start ? `${e.start}–${e.ende || "?"}` : "keine Ist-Zeit"];
    if (anders("pause") && e.pause !== undefined && e.pause !== null) t.push(`Pause ${e.pause} Min.`);
    if (anders("zweiterAbschnitt")) t.push(e.zweiterAbschnitt ? `zweiter Abschnitt ${e.zweiterAbschnitt.start}–${e.zweiterAbschnitt.ende}` : "ohne zweiten Abschnitt");
    if (anders("bestaetigt") && e.start) t.push(bestaetigtText(e));
    if (e.selbstauskunft) t.push("mit Selbstauskunft");
    return t.join(", ");
  });
  const rest = a === b || ["grund", "abschnitt2"].some(anders);
  return `dein Stand ${a}, gespeichert ${b}${rest ? "; weitere Angaben weichen ab" : ""}`;
}

/**
 * Die bestätigte Übernahme senden. Erfolg wird erst gemeldet, wenn der Server gespeichert hat. Weist er die Zeit von
 * Leitung oder Planung ab (ENTSCHEIDENDE_NEU), geht derselbe Stand einmal ohne diese Ist-Zeiten hinaus; `onRest`
 * bekommt dann sofort die selbst geänderten, nicht übernommenen Zellen samt eigenem Stand (bleibender Hinweis).
 * @param {{ angleichen: (stand: any, o?: any) => ReturnType<typeof meinStandAngleichen>, stand: () => any,
 *   setzen: (bestand: any) => any, schreib: (bestand: any, o: any) => any, onFehler: (lage: any) => void,
 *   onRest: (rest: {liste: ReturnType<typeof meinStandAngleichen>["ausgelassen"], meiner: any}) => void,
 *   melde: (text: string) => void }} o
 */
export function uebernahmeSenden({ angleichen, stand, setzen, schreib, onFehler, onRest, melde }) {
  const meiner = stand();
  const senden = (ohneEntscheidende) => {
    const r = angleichen(stand(), ohneEntscheidende ? { ohneEntscheidende } : {});
    const rest = ohneEntscheidende && r.ausgelassen.length ? r.ausgelassen : null;
    if (rest) onRest({ liste: rest, meiner });
    schreib(setzen(r.bestand), { durch: "Übernahme nach Konflikt", sofort: true,
      onFehler: (l) => (!ohneEntscheidende && l && l.fehler && l.fehler.code === "ENTSCHEIDENDE_NEU" ? senden(true) : onFehler(l)),
      onGespeichert: () => melde(`Dein Stand wurde übernommen.${rest ? " Nicht alle Ist-Zeiten: siehe Liste." : ""}`) });
  };
  senden(false);
}
