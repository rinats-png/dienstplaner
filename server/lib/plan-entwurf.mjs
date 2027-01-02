/* ==========================================================================
   ENTWURF SCHREIBEN — Serverweg (WP-23 Option C, P18-7)

   docs/acc45/P18-SCHNITT.md (P18-7), Entscheidungsvorlage 2.3.
   POST /api/plan-entwurf { ym, basisVersion, marke, zellen: [{ person, tag, wert }] }
   - wert: Dienstart des Betriebs oder "-" (frei) setzt die Entwurfszelle; null verwirft sie. Ist der Wert der
     veröffentlichte, fällt die Zelle weg (keine Änderung). Hat der Monat danach keine Zelle, fällt auch entwuerfe[ym].
   - folge: true (statt wert, Review W10 M-9): zurück zur Schichtfolge — die Zelle trägt wert null und entfernt die
     veröffentlichte Abweichung mit der Veröffentlichung; ohne veröffentlichte Abweichung fällt die Zelle weg.
   - `basis` setzt der Server: der veröffentlichte Wert, aufgelöst auf dem vollen, frisch gelesenen Stand (Review W6b
     I-3); bei erneutem Setzen der heutige veröffentlichte Wert. `von` aus der Sitzung, nur eine aktive Person des
     Betriebs (I-1); `herkunft` "mensch", `am` vom Server. Ein Client setzt keines dieser Felder.
   - Nur Monate mit Version (die Basisversion eines Entwurfs ist ab 1, 2.2); Basisversion und Entwurfsmarke der Anfrage
     müssen zum gespeicherten Stand passen. Die Marke ist undurchsichtig (entwurfsmarke.mjs, Review Koordinator
     „Hash-Leck“); der Inhaltshash geht weder in die Anfrage noch in die Antwort. Ohne Serverschlüssel: einrichtung-fehlt. Nur Tage nach heute, nie in einem abgeschlossenen Monat.
   - Rechte wie die Planbearbeitung: plan.edit.all mit vollem Schreibumfang, die Schichtverantwortung (plan.edit.unit)
     nur für Personen ihrer Einheit am Tag und sich selbst. Nie Demo, Sicherungsschlüssel, Intelligence.
   - Fachprüfung nur als Hinweis (Koordinator 2026-12-03): Zahlen sperrend/warnend; verbindlich prüft das Veröffentlichen.
   - Verfall (Tageswechsel, Monatsabschluss): Zellen mit Tag ≤ heute oder in einem abgeschlossenen Monat gehen bei jedem
     Schreiben weg, die Entwurf-Hashes der betroffenen Monate werden nachgeführt (Zahl in Antwort und Spur).
   - Unter der Raumsperre frisch lesen, EIN bestandSchreiben mit erwartetem Stand. Antwort und Spur ohne Person, Tag, Dienst.

   Sperre im PUT (direkteAenderungGesperrt): Im aktivierten Betrieb weist PUT /api/bestand jede Änderung an `abweichungen`
   in einem Monat mit Version ab (Sofortweg: P18-8).

   Dunkel: Ohne ENTWURFSMODELL_AN === true antwortet die Aktion entwurfsmodell-aus, ohne zu lesen; daten.mjs leitet den
   Pfad dann gar nicht hierher und prüft die Sperre nicht. Der Schalter-Parameter ist nur für Prüfungen.
   ========================================================================== */
import { ENTWURFSMODELL_AN, ENTWURF_MONATE_HOECHSTENS, betriebMarkiert, aufgeloesterMonat, entwurfZellenHash, entwurfUeberlagert,
  pruefeEntwurfsmodell, laeuftNochVomVortag, planInhaltHash, NACHTRAG, verlaufBegrenzen } from "./entwurfsmodell.mjs";
import { darf, schreibumfang, SCHREIBEN_VOLL, SCHREIBEN_EINHEIT, eigenerMandant, schichtBereich } from "./rechte.mjs";
import { fachpruefungUebermittlungAsync } from "./schutzdurchsetzung.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { betriebstag, zeitpunktAusWanduhr } from "./betriebszeit.mjs";
import { entwurfMarke, MARKE } from "./entwurfsmarke.mjs";
import { personDerSitzung } from "./platzhalter.mjs";
import { aktivePerson as aktivePersonBasis } from "./personengueltig.mjs";

/** Codes und ihr Status. */
export const ENTWURF_SCHREIBEN_STATUS = Object.freeze({
  "keine-berechtigung": 403, "benutzerkennung-fehlt": 409, "anfrage-ungueltig": 400, "entwurfsmodell-aus": 409,
  "betrieb-unbekannt": 404, "monat-abgeschlossen": 409, "vergangen": 409, "keine-version": 409,
  "veroeffentlichung-geaendert": 409, "entwurf-geaendert": 409, "entwurf-unstimmig": 409, "konflikt": 409,
  "bestand-grenze": 422, "schreiben-unklar": 500, "einrichtung-fehlt": 503,
});
/** Höchstens so viele Zellen je Anfrage. */
export const ZELLEN_JE_ANFRAGE = 5000;   // Review W10 L-18: ein Monat in einem Stück (kein halber Entwurf)

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^(\d{4})-(0[1-9]|1[0-2])$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const KENNUNG = /^[A-Za-z0-9_.-]{1,64}$/;
const RUMPF_FELDER = ["ym", "basisVersion", "marke", "zellen"];
const ZELLE_FELDER = ["person", "tag", "wert", "folge"];
const nein = (code, mehr = {}) => ({ status: ENTWURF_SCHREIBEN_STATUS[code], daten: { ok: false, code, ...mehr } });
const letzterTag = (ym) => { const [y, mo] = ym.split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; };
const tagDes = (k) => String(k).split("|")[1] || "";

/** Darf die Sitzung den Plan bearbeiten (ohne Betrieb)? Voll: plan.edit.all; Einheit: plan.edit.unit. Auch P18-8. */
export function umfangDer(sitzung) {
  if (!istObjekt(sitzung) || sitzung.nurSicherung === true || sitzung.demo === true || sitzung.intelligence === true) return null;
  const r = sitzung.rolle;
  if (typeof r !== "string") return null;
  if (schreibumfang(r) === SCHREIBEN_VOLL && darf(r, "plan.edit.all")) return SCHREIBEN_VOLL;
  if (schreibumfang(r) === SCHREIBEN_EINHEIT && darf(r, "plan.edit.unit")) return SCHREIBEN_EINHEIT;
  return null;
}

/** Aktive Person des Betriebs (I-1, SI-P2) oder null. Auch P18-8. */
export function aktivePerson(m, id, heute) {
  return typeof id === "string" ? aktivePersonBasis(m, id, heute) : null;
}

function rumpfOk(r, minBasisVersion = 1) {
  if (!istObjekt(r) || !Object.keys(r).every((k) => RUMPF_FELDER.includes(k))) return false;
  if (typeof r.ym !== "string" || !MONAT.test(r.ym)) return false;
  if (!Number.isInteger(r.basisVersion) || r.basisVersion < minBasisVersion) return false;
  if (!(r.marke === null || (typeof r.marke === "string" && MARKE.test(r.marke)))) return false;
  if (!Array.isArray(r.zellen) || r.zellen.length < 1 || r.zellen.length > ZELLEN_JE_ANFRAGE) return false;
  return r.zellen.every((z) => istObjekt(z) && Object.keys(z).every((k) => ZELLE_FELDER.includes(k))
    && typeof z.person === "string" && KENNUNG.test(z.person) && typeof z.tag === "string" && TAG.test(z.tag)
    && (z.folge === true ? !("wert" in z) : !("folge" in z) && (z.wert === null || typeof z.wert === "string")));
}

/** Entwurf-Metadaten der Monate `monate` an die Zellen angleichen: ohne Zelle kein Entwurf, sonst Hash nachgeführt. */
function entwuerfeAngleichen(m, monate) {
  const entwuerfe = { ...(istObjekt(m.entwuerfe) ? m.entwuerfe : {}) };
  const zellen = istObjekt(m.entwurfAbweichungen) ? m.entwurfAbweichungen : {};
  for (const ym of monate) {
    if (!istObjekt(entwuerfe[ym])) continue;
    if (!Object.keys(zellen).some((k) => tagDes(k).startsWith(`${ym}-`))) delete entwuerfe[ym];
    else entwuerfe[ym] = { ...entwuerfe[ym], entwurf: entwurfZellenHash(m, ym) };
  }
  return { ...m, entwuerfe };
}

/**
 * Verfall (rein): Entwurfszellen mit Tag ≤ heute oder in einem abgeschlossenen Monat entfallen; die Entwürfe der
 * betroffenen Monate werden angeglichen. Ohne Verfall kommt derselbe Betrieb zurück.
 * @param {any} m @param {string} heute JJJJ-MM-TT
 * @returns {{ mandant: any, zahl: number }}
 */
export function verfalleneEntfernen(m, heute) {
  if (!istObjekt(m) || !istObjekt(m.entwurfAbweichungen)) return { mandant: m, zahl: 0 };
  /** @type {Record<string, any>} */
  const behalten = {};
  const monate = new Set();
  let zahl = 0;
  for (const [k, z] of Object.entries(m.entwurfAbweichungen)) {
    const tag = tagDes(k);
    if (!TAG.test(tag) || tag <= heute || monatAbgeschlossen(m, tag.slice(0, 7))) { zahl++; monate.add(tag.slice(0, 7)); }
    else behalten[k] = z;
  }
  if (!zahl) return { mandant: m, zahl: 0 };
  return { mandant: entwuerfeAngleichen({ ...m, entwurfAbweichungen: behalten }, monate), zahl };
}

/**
 * Sperre im PUT (rein): Im aktivierten Betrieb ist jede Änderung an `abweichungen` in einem Monat mit Version
 * abzuweisen — für HEUTE und künftige Tage (P18-8b, Koordinator 2026-12-03: heute läuft über den Sofortweg). Tage VOR heute
 * (Korrekturen, Ist, Löschlauf der Leitung — deckt Review W6b L-3) bleiben frei, ohne Version und ohne Mitteilung.
 * Maßgeblich sind Marke und Versionen des GESPEICHERTEN Betriebs. Review W10 M-3: Ein Dienst von gestern, der über
 * Mitternacht zum Zeitpunkt `jetzt` noch läuft (alter oder neuer Wert, genaue Dienstzeit), zählt wie heute.
 * @param {any} altM gespeicherter Betrieb @param {any} neuM zu schreibender Betrieb @param {any} an Schalter
 * @param {string} [heute] JJJJ-MM-TT (Betriebstag)
 * @param {Date} [jetzt] Zeitpunkt; ohne Angabe 12:00 des Tages `heute` (dann läuft kein Nachtdienst mehr)
 * @returns {{ code: string } | null}
 */
export function direkteAenderungGesperrt(altM, neuM, an, heute = betriebstag(new Date()), jetzt = undefined) {
  if (an !== true || !istObjekt(altM) || !betriebMarkiert(altM)) return null;
  const v = istObjekt(altM.veroeffentlichung) ? altM.veroeffentlichung : {};
  const monate = new Set(Object.keys(v).filter((ym) => istObjekt(v[ym])));
  if (!monate.size) return null;
  const a = istObjekt(altM.abweichungen) ? altM.abweichungen : {};
  const n = istObjekt(neuM) && istObjekt(neuM.abweichungen) ? neuM.abweichungen : {};
  if (!TAG.test(String(heute)) || !Number.isFinite(Date.parse(`${heute}T12:00:00Z`))) return { code: "entwurf-noetig" };
  const zeit = jetzt instanceof Date && Number.isFinite(jetzt.getTime()) ? jetzt : new Date(zeitpunktAusWanduhr(heute, 12 * 60));
  const laufend = laufendeVortagsZellen(altM, neuM, heute, zeit);
  for (const k of new Set([...Object.keys(a), ...Object.keys(n)])) {
    if (JSON.stringify(a[k]) === JSON.stringify(n[k])) continue;
    if (tagDes(k) < heute && !laufend(k)) continue;   // vor heute: Korrektur, Ist, Löschlauf (8b) — außer laufender Nacht (M-3)
    if (monate.has(tagDes(k).slice(0, 7))) return { code: "entwurf-noetig" };
  }
  return null;
}

/** M-3: Prüfer für Zellen von gestern, deren alter oder neuer Dienst zum Zeitpunkt noch läuft (aufgelöster Plan). */
function laufendeVortagsZellen(altM, neuM, heute, jetzt) {
  const vortag = new Date(Date.parse(`${heute}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
  if (betriebstag(jetzt) !== heute) return () => false;
  let alt = null, neu = null;
  return (k) => {
    if (tagDes(k) !== vortag) return false;
    if (!alt) { alt = aufgeloesterMonat(altM, vortag.slice(0, 7)); neu = aufgeloesterMonat(neuM, vortag.slice(0, 7)); }
    return laeuftNochVomVortag(altM, alt[k], vortag, jetzt) || laeuftNochVomVortag(altM, neu[k], vortag, jetzt);
  };
}

/**
 * Nachweis rückwirkender PUT-Änderungen (Review W10 I-3, Koordinator 2026-12-03, rein): Ändert ein PUT im aktivierten
 * Betrieb Tage vor heute in einem Monat mit Version, hängt der Verlauf dieser Version einen Eintrag `nachtrag` an —
 * gleiche Version, keine Mitteilung, nur Zahl der Zellen und Tage. Derselbe Betriebstag und dieselbe Person: ein Eintrag
 * (Tage vereinigt, Zahl addiert). Ohne Wirkung: `neuM` unverändert (dasselbe Objekt).
 * @param {any} altM gespeicherter Betrieb @param {any} neuM zu schreibender Betrieb @param {any} an Schalter
 * @param {{ heute: string, am: string, von: any }} o
 */
export function nachtragVermerken(altM, neuM, an, { heute, am, von }) {
  if (an !== true || !istObjekt(altM) || !istObjekt(neuM) || !betriebMarkiert(altM)) return neuM;
  const v = istObjekt(neuM.veroeffentlichung) ? neuM.veroeffentlichung : {};
  const a = istObjekt(altM.abweichungen) ? altM.abweichungen : {};
  const n = istObjekt(neuM.abweichungen) ? neuM.abweichungen : {};
  /** @type {Map<string, { zahl: number, tage: Set<string> }>} */
  const je = new Map();
  for (const k of new Set([...Object.keys(a), ...Object.keys(n)])) {
    if (JSON.stringify(a[k]) === JSON.stringify(n[k])) continue;
    const tag = tagDes(k);
    if (!TAG.test(tag) || tag >= heute) continue;
    const ym = tag.slice(0, 7);
    if (!istObjekt(v[ym]) || !Number.isInteger(v[ym].version) || !Array.isArray(v[ym].verlauf)) continue;
    const e = je.get(ym) || { zahl: 0, tage: new Set() };
    e.zahl++; e.tage.add(tag);
    je.set(ym, e);
  }
  if (!je.size) return neuM;
  const wer = typeof von === "string" ? von : null;
  const veroeffentlichung = { ...v };
  for (const [ym, e] of je) {
    const alt = v[ym];
    const inhalt = planInhaltHash(aufgeloesterMonat(neuM, ym));
    const letzter = alt.verlauf.at(-1);
    const zusammen = istObjekt(letzter) && letzter.art === NACHTRAG && letzter.von === wer && letzter.version === alt.version
      && typeof letzter.am === "string" && letzter.am.slice(0, 10) === String(am).slice(0, 10);
    const tage = [...new Set([...(zusammen ? letzter.tage : []), ...e.tage])].sort().slice(0, 31);
    const eintrag = { version: alt.version, art: NACHTRAG, am, von: wer, inhalt, geaendert: (zusammen ? letzter.geaendert : 0) + e.zahl, tage };
    const verlauf = zusammen ? [...alt.verlauf.slice(0, -1), eintrag] : [...alt.verlauf, eintrag];
    veroeffentlichung[ym] = { ...alt, verlauf: verlaufBegrenzen(verlauf) };
  }
  return { ...neuM, veroeffentlichung };
}

/** Rechnung (rein): { absage } oder { mandant, ym, verfallen, zellen, entwurf, kandidat }. Nur auf dem vollen Stand (I-3). */
function berechnen(m, r, { sitzung, heute, am }, an) {
  if (an !== true) return { absage: nein("entwurfsmodell-aus") };
  const umfang = umfangDer(sitzung);
  if (!umfang) return { absage: nein("keine-berechtigung") };
  if (!istObjekt(m)) return { absage: nein("betrieb-unbekannt") };
  const ich = aktivePerson(m, personDerSitzung(sitzung), heute);   // B-3: Platzhalter = keine Person
  if (!ich) return { absage: nein("benutzerkennung-fehlt") };
  if (!rumpfOk(r)) return { absage: nein("anfrage-ungueltig") };
  if (!betriebMarkiert(m)) return { absage: nein("entwurfsmodell-aus") };
  const ym = r.ym;
  if (monatAbgeschlossen(m, ym)) return { absage: nein("monat-abgeschlossen") };
  if (letzterTag(ym) <= heute) return { absage: nein("vergangen") };
  const v = istObjekt(m.veroeffentlichung) && istObjekt(m.veroeffentlichung[ym]) ? m.veroeffentlichung[ym] : null;
  const version = v && Number.isInteger(v.version) ? v.version : 0;
  if (version < 1) return { absage: nein("keine-version") };
  if (r.basisVersion !== version) return { absage: nein("veroeffentlichung-geaendert") };
  const e = istObjekt(m.entwuerfe) && istObjekt(m.entwuerfe[ym]) ? m.entwuerfe[ym] : null;
  const gespeichert = e && typeof e.entwurf === "string" ? e.entwurf : null;
  const marke = entwurfMarke(m, ym);
  if (marke === undefined) return { absage: nein("einrichtung-fehlt") };
  if (r.marke !== marke) return { absage: nein("entwurf-geaendert") };
  if (pruefeEntwurfsmodell(m)) return { absage: nein("entwurf-unstimmig") };
  if (gespeichert && entwurfZellenHash(m, ym) !== gespeichert) return { absage: nein("entwurf-unstimmig") };

  /* Review W13 L-2/L-3: Bereich der Schichtverantwortung (dieselbe Regel wie der PUT, rechte.mjs schichtBereich). */
  const imBereich = umfang === SCHREIBEN_EINHEIT ? schichtBereich(m, sitzung) : null;
  const sichtbar = (k) => !imBereich || imBereich(k.slice(0, k.lastIndexOf("|")), tagDes(k));
  const { mandant: frisch } = verfalleneEntfernen(m, heute);
  const nachVerfall = istObjekt(frisch.entwurfAbweichungen) ? frisch.entwurfAbweichungen : {};
  const verfallen = Object.keys(istObjekt(m.entwurfAbweichungen) ? m.entwurfAbweichungen : {})
    .filter((k) => !(k in nachVerfall) && sichtbar(k)).length;
  /* Veröffentlichter Wert je Person und Tag im Dienst, auf dem vollen gespeicherten Stand (I-3). */
  const veroeffentlicht = aufgeloesterMonat(frisch, ym);
  const dienste = new Set((Array.isArray(frisch.dienstarten) ? frisch.dienstarten : []).filter((d) => istObjekt(d) && typeof d.id === "string").map((d) => d.id));
  const personen = new Map((Array.isArray(frisch.personen) ? frisch.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  const zellen = { ...(istObjekt(frisch.entwurfAbweichungen) ? frisch.entwurfAbweichungen : {}) };
  for (const z of r.zellen) {
    if (!z.tag.startsWith(`${ym}-`)) return { absage: nein("anfrage-ungueltig") };
    if (z.tag <= heute) return { absage: nein("vergangen") };
    /* L-3: der Bereich zuerst — sonst verriete die Absage, ob es die Person gibt (Existenzorakel). */
    if (imBereich && !imBereich(z.person, z.tag)) return { absage: nein("keine-berechtigung") };
    const p = personen.get(z.person);
    const k = `${z.person}|${z.tag}`;
    if (!p || p.anonym === true || typeof veroeffentlicht[k] !== "string") return { absage: nein("anfrage-ungueltig") };
    if (z.folge !== true && !(z.wert === null || z.wert === "-" || (z.wert !== "" && dienste.has(z.wert)))) return { absage: nein("anfrage-ungueltig") };
    const basis = veroeffentlicht[k];
    /* Review W10 M-9: folge — zurück zur Schichtfolge: die Zelle entfernt die veröffentlichte Abweichung (wert null);
       ohne veröffentlichte Abweichung gilt die Folge schon, die Zelle fällt weg. */
    if (z.folge === true) {
      if (istObjekt(frisch.abweichungen) && typeof frisch.abweichungen[k] === "string")
        zellen[k] = { wert: null, basis, herkunft: "mensch", am, von: ich.id };
      else delete zellen[k];
      continue;
    }
    if (z.wert === null || z.wert === basis) delete zellen[k];
    /* Review W10 L-31: derselbe Wert erneut — die Zelle bleibt samt Herkunft, Zeit und Person. */
    else if (istObjekt(zellen[k]) && zellen[k].wert === z.wert && zellen[k].basis === basis) continue;
    else zellen[k] = { wert: z.wert, basis, herkunft: "mensch", am, von: ich.id };
  }
  let mandant = { ...frisch, entwurfAbweichungen: zellen };
  const imMonat = Object.keys(zellen).filter((k) => tagDes(k).startsWith(`${ym}-`)).length;
  const imMonatSichtbar = Object.keys(zellen).filter((k) => tagDes(k).startsWith(`${ym}-`) && sichtbar(k)).length;
  const entwuerfe = { ...(istObjekt(mandant.entwuerfe) ? mandant.entwuerfe : {}) };
  if (imMonat) entwuerfe[ym] = { status: "offen", basisVersion: version, entwurf: entwurfZellenHash(mandant, ym), geaendertAm: am, zurPruefung: null };
  else delete entwuerfe[ym];
  mandant = { ...mandant, entwuerfe };
  /* Prüfkandidat für den Hinweis: veröffentlichter Stand ⊕ künftige Zellen des Monats — für die Schichtverantwortung nur
     die ihres Bereichs, geprüft mit ihrem Bereich (L-2, W6b I-12): die Zahlen verraten nichts über fremde Zellen. */
  const kuenftig = Object.fromEntries(Object.entries(zellen).filter(([k]) => tagDes(k).startsWith(`${ym}-`) && tagDes(k) > heute && sichtbar(k)));
  const kandidat = entwurfUeberlagert({ ...m, entwurfAbweichungen: kuenftig }, ym);
  return { mandant, ym, verfallen, zellen: imMonatSichtbar, marke: imMonat ? entwurfMarke(mandant, ym) : null, kandidat, imBereich };
}

function eigenerBetrieb(mit, sitzung) {
  const roh = mit && mit.bestand ? eigenerMandant(mit.bestand, sitzung) : null;
  return istObjekt(roh) && (sitzung.mandantId === undefined || sitzung.mandantId === null || String(roh.id) === String(sitzung.mandantId)) ? roh : null;
}

/**
 * Die Aktion hinter POST /api/plan-entwurf.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} a
 * @param {any} [an] Schalter — nur für Prüfungen
 * @returns {Promise<{ status: number, daten: any, ausgang: string, spur: string }>}
 */
export async function entwurfSchreibenAktion({ store, sitzung, rumpf, jetzt }, an = ENTWURFSMODELL_AN) {
  const rolle = istObjekt(sitzung) && typeof sitzung.rolle === "string" ? sitzung.rolle : "?";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `Entwurf · Rolle ${rolle} · ${e.daten.code}` });
  if (an !== true) return ab(nein("entwurfsmodell-aus"));
  if (!umfangDer(sitzung)) return ab(nein("keine-berechtigung"));
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return ab(nein("anfrage-ungueltig"));
  const heute = betriebstag(jetzt);
  const am = jetzt.toISOString();
  const raum = String(sitzung.bestand);
  return await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    const m = eigenerBetrieb(mit, sitzung);
    const b = berechnen(m, rumpf, { sitzung, heute, am }, an);
    if (b.absage) return ab(b.absage);
    if (pruefeEntwurfsmodell(b.mandant)) return ab(nein("entwurf-unstimmig"));
    /* Hinweis, nie Sperre: die verbindliche Fachprüfung macht das Veröffentlichen. */
    let hinweise = null;
    try {
      const fach = await fachpruefungUebermittlungAsync(m, b.kandidat, heute, b.imBereich ? { imBereich: b.imBereich } : {});
      hinweise = fach && fach.zeitbudget ? null
        : { sperrend: fach && fach.sperre ? 1 : 0, warnend: fach && fach.warnungen ? fach.warnungen.length : 0 };
    } catch { hinweise = null; }
    const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? b.mandant : x)) };
    if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return ab(nein("bestand-grenze"));
    try {
      const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: "Entwurf" });
      if (!erg.ok) return ab(nein("konflikt"));
    } catch {
      /* Unklar, ob geschrieben: die Oberfläche liest neu (die Entwurfsmarke zeigt, was gilt). */
      return ab(nein("schreiben-unklar"));
    }
    const h = hinweise ? `sperrend ${hinweise.sperrend} warnend ${hinweise.warnend}` : "nicht geprüft";
    return { status: 200, ausgang: "erfolg",
      spur: `Entwurf gespeichert · Monat ${b.ym} · Rolle ${rolle} · Zellen ${b.zellen} · Verfallen ${b.verfallen} · Hinweise ${h}`,
      daten: { ok: true, geschrieben: true, ym: b.ym, marke: b.marke, zellen: b.zellen, verfallen: b.verfallen, hinweise } };
  });
}

/**
 * Mehrere Monate atomar unter genau einer Raumsperre in den Entwurf schreiben (E26-D/E).
 * Prüft vor dem ersten Verfall/Schreiben alle Monate, Basisversionen, Marken und Zellen;
 * bricht bei jedem ungültigen oder unvollständigen Monat vollständig ohne Änderung ab.
 * @param {{ store: any, sitzung: any, monate: any[], erwarteterStand?: string | null, jetzt: Date, erstplanAlsEntwurfErlauben?: boolean }} a
 * @param {any} [an] Schalter — nur für Prüfungen
 * @returns {Promise<{ status: number, daten: any, ausgang: string, spur: string }>}
 */
export async function entwurfMonateSchreibenAktion({ store, sitzung, monate, erwarteterStand = null, jetzt, erstplanAlsEntwurfErlauben = false }, an = ENTWURFSMODELL_AN) {
  const rolle = istObjekt(sitzung) && typeof sitzung.rolle === "string" ? sitzung.rolle : "?";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `Entwurf-Stapel · Rolle ${rolle} · ${e.daten.code}` });
  if (an !== true) return ab(nein("entwurfsmodell-aus"));
  const umfang = umfangDer(sitzung);
  if (!umfang) return ab(nein("keine-berechtigung"));
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return ab(nein("anfrage-ungueltig"));
  if (!Array.isArray(monate) || monate.length < 1 || monate.length > ENTWURF_MONATE_HOECHSTENS) return ab(nein("anfrage-ungueltig"));
  const minBasisVersion = erstplanAlsEntwurfErlauben === true ? 0 : 1;
  const geseheneMonate = new Set();
  for (const r of monate) {
    if (!rumpfOk(r, minBasisVersion) || geseheneMonate.has(r.ym)) return ab(nein("anfrage-ungueltig"));
    geseheneMonate.add(r.ym);
  }
  const heute = betriebstag(jetzt);
  const am = jetzt.toISOString();
  const raum = String(sitzung.bestand);
  return await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    if (erwarteterStand !== null && erwarteterStand !== undefined && String(erwarteterStand) !== String(mit && mit.stand)) {
      return ab(nein("konflikt"));
    }
    const m = eigenerBetrieb(mit, sitzung);
    if (!istObjekt(m)) return ab(nein("betrieb-unbekannt"));
    const ich = aktivePerson(m, personDerSitzung(sitzung), heute);
    if (!ich) return ab(nein("benutzerkennung-fehlt"));
    if (!betriebMarkiert(m)) return ab(nein("entwurfsmodell-aus"));
    if (pruefeEntwurfsmodell(m)) return ab(nein("entwurf-unstimmig"));

    /* Phase 1: Alle Monate gegen den unveränderten gespeicherten Stand prüfen (kein Teil-Verfall). */
    const versionen = new Map();
    for (const r of monate) {
      const ym = r.ym;
      if (monatAbgeschlossen(m, ym)) return ab(nein("monat-abgeschlossen"));
      if (letzterTag(ym) <= heute) return ab(nein("vergangen"));
      const v = istObjekt(m.veroeffentlichung) && istObjekt(m.veroeffentlichung[ym]) ? m.veroeffentlichung[ym] : null;
      const version = v && Number.isInteger(v.version) ? v.version : 0;
      if (version < minBasisVersion) return ab(nein("keine-version"));
      if (r.basisVersion !== version) return ab(nein("veroeffentlichung-geaendert"));
      const e = istObjekt(m.entwuerfe) && istObjekt(m.entwuerfe[ym]) ? m.entwuerfe[ym] : null;
      const gespeichert = e && typeof e.entwurf === "string" ? e.entwurf : null;
      const marke = entwurfMarke(m, ym);
      if (marke === undefined) return ab(nein("einrichtung-fehlt"));
      if (r.marke !== marke) return ab(nein("entwurf-geaendert"));
      if (gespeichert && entwurfZellenHash(m, ym) !== gespeichert) return ab(nein("entwurf-unstimmig"));
      versionen.set(ym, version);
    }

    /* Phase 2: Einmaliger Verfall und atomare Anwendung aller Monate auf einer Kopie. */
    const imBereich = umfang === SCHREIBEN_EINHEIT ? schichtBereich(m, sitzung) : null;
    const sichtbar = (k) => !imBereich || imBereich(k.slice(0, k.lastIndexOf("|")), tagDes(k));
    const { mandant: frisch } = verfalleneEntfernen(m, heute);
    const nachVerfall = istObjekt(frisch.entwurfAbweichungen) ? frisch.entwurfAbweichungen : {};
    const verfallen = Object.keys(istObjekt(m.entwurfAbweichungen) ? m.entwurfAbweichungen : {})
      .filter((k) => !(k in nachVerfall) && sichtbar(k)).length;
    const dienste = new Set((Array.isArray(frisch.dienstarten) ? frisch.dienstarten : []).filter((d) => istObjekt(d) && typeof d.id === "string").map((d) => d.id));
    const personen = new Map((Array.isArray(frisch.personen) ? frisch.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
    const zellen = { ...(istObjekt(frisch.entwurfAbweichungen) ? frisch.entwurfAbweichungen : {}) };
    const entwuerfe = { ...(istObjekt(frisch.entwuerfe) ? frisch.entwuerfe : {}) };
    const kandidaten = [];
    const monatsMeta = [];

    for (const r of monate) {
      const ym = r.ym;
      const version = versionen.get(ym);
      const veroeffentlicht = aufgeloesterMonat(frisch, ym);
      for (const z of r.zellen) {
        if (!z.tag.startsWith(`${ym}-`)) return ab(nein("anfrage-ungueltig"));
        if (z.tag <= heute) return ab(nein("vergangen"));
        if (imBereich && !imBereich(z.person, z.tag)) return ab(nein("keine-berechtigung"));
        const p = personen.get(z.person);
        const k = `${z.person}|${z.tag}`;
        if (!p || p.anonym === true || typeof veroeffentlicht[k] !== "string") return ab(nein("anfrage-ungueltig"));
        if (z.folge !== true && !(z.wert === null || z.wert === "-" || (z.wert !== "" && dienste.has(z.wert)))) return ab(nein("anfrage-ungueltig"));
        const basis = veroeffentlicht[k];
        if (z.folge === true) {
          if (istObjekt(frisch.abweichungen) && typeof frisch.abweichungen[k] === "string")
            zellen[k] = { wert: null, basis, herkunft: "mensch", am, von: ich.id };
          else delete zellen[k];
          continue;
        }
        if (z.wert === null || z.wert === basis) delete zellen[k];
        else if (istObjekt(zellen[k]) && zellen[k].wert === z.wert && zellen[k].basis === basis) continue;
        else zellen[k] = { wert: z.wert, basis, herkunft: "mensch", am, von: ich.id };
      }
      const zwischenstand = { ...frisch, entwurfAbweichungen: zellen, entwuerfe };
      const imMonat = Object.keys(zellen).filter((k) => tagDes(k).startsWith(`${ym}-`)).length;
      const imMonatSichtbar = Object.keys(zellen).filter((k) => tagDes(k).startsWith(`${ym}-`) && sichtbar(k)).length;
      if (imMonat) entwuerfe[ym] = { status: "offen", basisVersion: version, entwurf: entwurfZellenHash(zwischenstand, ym), geaendertAm: am, zurPruefung: null };
      else delete entwuerfe[ym];
      const kuenftig = Object.fromEntries(Object.entries(zellen).filter(([k]) => tagDes(k).startsWith(`${ym}-`) && tagDes(k) > heute && sichtbar(k)));
      kandidaten.push(entwurfUeberlagert({ ...m, entwurfAbweichungen: kuenftig }, ym));
      monatsMeta.push({ ym, basisVersion: version, zellen: imMonatSichtbar, imMonat });
    }

    const zielMandant = { ...frisch, entwurfAbweichungen: zellen, entwuerfe };
    if (pruefeEntwurfsmodell(zielMandant)) return ab(nein("entwurf-unstimmig"));

    let sperrend = 0;
    let warnend = 0;
    let geprueft = true;
    for (const kandidat of kandidaten) {
      try {
        const fach = await fachpruefungUebermittlungAsync(m, kandidat, heute, imBereich ? { imBereich } : {});
        if (fach && fach.zeitbudget) { geprueft = false; break; }
        sperrend += fach && fach.sperre ? 1 : 0;
        warnend += fach && fach.warnungen ? fach.warnungen.length : 0;
      } catch {
        geprueft = false;
        break;
      }
    }
    const hinweise = geprueft ? { sperrend, warnend } : null;
    const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? zielMandant : x)) };
    if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return ab(nein("bestand-grenze"));
    let erg;
    try {
      erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: "Entwurf" });
      if (!erg.ok) return ab(nein("konflikt"));
    } catch {
      return ab(nein("schreiben-unklar"));
    }
    const ergebnisse = monatsMeta.map((mm) => ({
      ym: mm.ym,
      basisVersion: mm.basisVersion,
      marke: mm.imMonat ? entwurfMarke(zielMandant, mm.ym) : null,
      zellen: mm.zellen,
    }));
    const gesamtZellen = ergebnisse.reduce((summe, x) => summe + x.zellen, 0);
    const h = hinweise ? `sperrend ${hinweise.sperrend} warnend ${hinweise.warnend}` : "nicht geprüft";
    return { status: 200, ausgang: "erfolg",
      spur: `Entwurf gespeichert · Monate ${ergebnisse.map((x) => x.ym).join(",")} · Rolle ${rolle} · Zellen ${gesamtZellen} · Verfallen ${verfallen} · Hinweise ${h}`,
      daten: { ok: true, geschrieben: true, stand: erg.stand, monate: ergebnisse, zellen: gesamtZellen, verfallen, hinweise } };
  });
}
