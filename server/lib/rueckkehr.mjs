/* ==========================================================================
   RÜCKKEHR UND RUHE (Stabilisierung S1): Der Datensatz darf zurückkommen, ein beendeter Zugang nicht.

   Ein Zugang scheitert, solange seine Person nicht gilt (personengueltig.mjs). Zwei Fälle, verschieden behandelt:

   ENDGÜLTIG (Austritt, auch als Status „ausgeschieden“/„ausgetreten“, Anonymisierung, Entfernen): Vor jedem Schreiben, mit dem die Person wieder gilt oder mit dem ein
   wirksamer Austritt bzw. eine Anonymisierung zurückgenommen wird, enden alle Zugänge dieser Kennung.

   RUHE (reine Statussperre): Die Zugänge bleiben bestehen, öffnen aber nichts. Dafür führt der Server an der Person
   `zugangRuht`. Kein Schreibweg setzt es aus der Übermittlung oder entfernt es: PUT, Teilweg, Import, Rücksicherung und
   Läufe übernehmen es vom gespeicherten Stand. Aufgehoben wird es nur ausdrücklich (`ruheAufheben`): durch das
   Betreiberwerkzeug oder durch eine neue Einladung der Leitung, die zuvor alle alten Zugänge beendet.

   Gefragt wird an der Ablage (bestand.mjs), also für jeden Schreibweg. Reine Funktionen, ohne Ablage.
   ========================================================================== */
import { geltendePerson } from "./personengueltig.mjs";
import { istTiefGefroren } from "./nachgeben.mjs";

export const ZUGANG_NICHT_BEENDET = "ZUGANG_NICHT_BEENDET";
const PERSONEN_OHNE_SPERRE = new WeakMap();
function personenOhneSperre(liste) {
  if (!Array.isArray(liste) || !istTiefGefroren(liste)) return false;
  const cached = PERSONEN_OHNE_SPERRE.get(liste);
  if (cached !== undefined) return cached;
  let sauber = true;
  const ids = new Set();
  for (let i = 0; i < liste.length; i++) {
    const p = liste[i];
    if (!p || typeof p !== "object" || Array.isArray(p)) { sauber = false; break; }
    const key = String(p.id);
    if (ids.has(key)) { sauber = false; break; }
    ids.add(key);
    if (statusAus(p) || p.zugangRuht !== undefined) { sauber = false; break; }
  }
  PERSONEN_OHNE_SPERRE.set(liste, sauber);
  return sauber;
}

function jeKennung(m) {
  const aus = new Map();
  for (const p of m && Array.isArray(m.personen) ? m.personen : []) {
    if (!p || p.id === undefined || p.id === null || p.id === "") continue;
    const id = String(p.id);
    const liste = aus.get(id);
    if (liste) liste.push(p); else aus.set(id, [p]);
  }
  return aus;
}

/** Die Betriebe des neuen Stands, die auch der gespeicherte kennt, je mit beiden Personenlisten nach Kennung. */
function betriebsPaare(alt, neu) {
  if (!alt || !Array.isArray(alt.mandanten) || !neu || !Array.isArray(neu.mandanten)) return [];
  const vorher = new Map(alt.mandanten.filter(Boolean).map((m) => [m.id, m]));
  return neu.mandanten.filter((m) => m && vorher.has(m.id))
    .map((m) => ({ mandantId: m.id, frueher: jeKennung(vorher.get(m.id)), jetzt: jeKennung(m) }));
}

const statusAus = (p) => p.status !== undefined && p.status !== null && p.status !== "aktiv";
/* Austritt, der im Status steht statt im Austrittsdatum: keine bloße Sperre. */
const AUSTRITT_STATUS = new Set(["ausgeschieden", "ausgetreten"]);
/** Wirksam ausgeschieden oder anonymisiert: was nur endgültig endet. */
const endeWirksam = (p, heute) => !!p.anonym || AUSTRITT_STATUS.has(p.status) || (!!p.austritt && String(p.austritt) < heute);
export const ruheSchluessel = (mandantId, personId) => `${mandantId}\u0000${personId}`;

/** Reine Statussperre: deaktiviert, weder ausgetreten noch anonymisiert. Nur sie lässt die Zugänge ruhen. */
const reineSperre = (p, heute) => statusAus(p) && !endeWirksam(p, heute);
/** Nur eine Statussperre, sonst nichts: genau ein Eintrag. */
const nurStatus = (liste, heute) => liste.length === 1 && reineSperre(liste[0], heute);

/**
 * Wessen Zugänge enden mit diesem Schreibvorgang endgültig? Wer wieder gilt, ohne bloß deaktiviert gewesen zu sein, und
 * wessen wirksamer Austritt (oder Anonymisierung) zurückgenommen wird, auch wenn er deaktiviert bleibt. Nur in Betrieben,
 * die schon gespeichert sind (einen entfernten und wieder eingefügten Betrieb deckt betriebsfolge.mjs). `unbekannt`: Der
 * gespeicherte Stand kennt die Kennung gar nicht — eine Rückkehr ist das nur, wenn sie früher vergeben war
 * (fruehere-kennungen.mjs).
 * @param {any} alt gespeicherter Stand oder Kern @param {any} neu zu schreibender Stand oder Kern
 * @param {string} heute JJJJ-MM-TT (Europe/Berlin)
 * @returns {{mandantId: string, personId: string, unbekannt: boolean}[]}
 */
export function rueckkehrer(alt, neu, heute) {
  if (!alt || !Array.isArray(alt.mandanten) || !neu || !Array.isArray(neu.mandanten)) return [];
  const vorherMandanten = new Map(alt.mandanten.filter(Boolean).map((m) => [m.id, m]));
  const aus = [];
  for (const m of neu.mandanten) {
    if (!m || !vorherMandanten.has(m.id)) continue;
    const altM = vorherMandanten.get(m.id);
    if (altM.personen === m.personen && istTiefGefroren(m.personen)) continue;
    const frueher = jeKennung(altM);
    const jetzt = jeKennung(m);
    const mandantId = m.id;
    for (const [id, liste] of jetzt) {
      const vorher = frueher.get(id) || [];
      const wieder = !!geltendePerson({ personen: liste }, id, heute) && !geltendePerson({ personen: vorher }, id, heute)
        && !nurStatus(vorher, heute);
      const zurueckgenommen = vorher.some((p) => endeWirksam(p, heute)) && !liste.some((p) => endeWirksam(p, heute));
      if (wieder || zurueckgenommen) aus.push({ mandantId, personId: id, unbekannt: !frueher.has(id) });
    }
  }
  return aus;
}

/**
 * `zugangRuht` für den zu schreibenden Stand festlegen — vom Server, gleich was die Übermittlung trägt. Ruht, wer schon
 * ruhte, wer rein deaktiviert war oder wird; wessen Zugänge mit diesem Schreiben endgültig enden, hat nichts Ruhendes mehr.
 * Ohne gespeicherten Stand (leerer Raum) und für neu hinzukommende Betriebe bleibt der mitgebrachte Wert.
 * @param {any} alt @param {any} neu @param {string} heute
 * @param {Set<string>|null} [aufheben] ausdrücklich aufgehoben (ruheSchluessel)
 * @returns {any} `neu` selbst, wenn nichts zu ändern ist
 */
export function ruheFortschreiben(alt, neu, heute, aufheben = null) {
  if (!alt || !Array.isArray(alt.mandanten) || !neu || !Array.isArray(neu.mandanten)) return neu;
  const vorherMandanten = new Map(alt.mandanten.filter(Boolean).map((m) => [m.id, m]));
  if (!aufheben) {
    let alleUnveraendert = true;
    for (const m of neu.mandanten) {
      if (!m || !vorherMandanten.has(m.id)) continue;
      const altM = vorherMandanten.get(m.id);
      if (altM.personen === m.personen && personenOhneSperre(m.personen)) continue;
      alleUnveraendert = false;
      break;
    }
    if (alleUnveraendert) return neu;
  }
  const paare = new Map();
  for (const m of neu.mandanten) {
    if (!m || !vorherMandanten.has(m.id)) continue;
    const altM = vorherMandanten.get(m.id);
    if (!aufheben && altM.personen === m.personen && personenOhneSperre(m.personen)) continue;
    paare.set(m.id, { mandantId: m.id, frueher: jeKennung(altM), jetzt: jeKennung(m) });
  }
  if (!paare.size) return neu;
  const endet = new Set(rueckkehrer(alt, neu, heute).map((x) => ruheSchluessel(x.mandantId, x.personId)));
  let geaendert = false;
  const mandanten = neu.mandanten.map((m) => {
    const paar = m && paare.get(m.id);
    if (!paar || !Array.isArray(m.personen)) return m;
    let betrieb = false;
    const personen = m.personen.map((p) => {
      if (!p || p.id === undefined || p.id === null || p.id === "") return p;
      const vorher = paar.frueher.get(String(p.id)) || [];
      const k = ruheSchluessel(m.id, String(p.id));
      const soll = !!vorher.length && !(aufheben && aufheben.has(k))
        && (endet.has(k) ? statusAus(p)
          : reineSperre(p, heute) || vorher.some((x) => x.zugangRuht || reineSperre(x, heute)));
      if (soll ? p.zugangRuht === true : p.zugangRuht === undefined) return p;
      betrieb = geaendert = true;
      const rest = { ...p, zugangRuht: true };
      if (!soll) delete rest.zugangRuht;
      return rest;
    });
    return betrieb ? { ...m, personen } : m;
  });
  return geaendert ? { ...neu, mandanten } : neu;
}

/** Wessen Zugänge ruhen ab diesem Schreibvorgang neu? @returns {{mandantId: string, personId: string}[]} */
export function neuRuhende(alt, neu) {
  const aus = [];
  for (const { mandantId, frueher, jetzt } of betriebsPaare(alt, neu))
    for (const [id, liste] of jetzt)
      if (frueher.has(id) && liste.some((p) => p.zugangRuht) && !frueher.get(id).some((p) => p.zugangRuht))
        aus.push({ mandantId, personId: id });
  return aus;
}

/**
 * Was an einem Personendatensatz einen Zugang schließt — für den Widerrufstand (widerrufstand.mjs): „austritt“ mit dem Tag
 * (leer: sofort, auch Status und Anonymisierung), „ruht“ für die reine Statussperre.
 * @returns {{art: "austritt"|"ruht", ab: string}[]}
 */
export function einschraenkungen(p) {
  const aus = [];
  const sofort = !!p.anonym || AUSTRITT_STATUS.has(p.status);
  if (sofort) aus.push({ art: /** @type {const} */ ("austritt"), ab: "" });
  else if (p.austritt) aus.push({ art: /** @type {const} */ ("austritt"), ab: String(p.austritt).slice(0, 10) });
  if (p.zugangRuht || (statusAus(p) && !sofort)) aus.push({ art: /** @type {const} */ ("ruht"), ab: "" });
  return aus;
}

/** Kennungen, die der neue Stand aus der Personalliste entfernt. @returns {{mandantId: string, personId: string}[]} */
export function entfernteKennungen(alt, neu) {
  const aus = [];
  for (const { mandantId, frueher, jetzt } of betriebsPaare(alt, neu))
    for (const id of frueher.keys()) if (!jetzt.has(id)) aus.push({ mandantId, personId: id });
  return aus;
}
