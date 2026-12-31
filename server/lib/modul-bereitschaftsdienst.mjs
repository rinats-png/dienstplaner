/* ==========================================================================
   MODUL BEREITSCHAFTSDIENST — Stufen, Inanspruchnahme, Anrechnung (WP-19, Strang B)

   Nach der Entscheidungsmatrix (vorläufig bis zur Nutzerentscheidung):
     R1 a  Tarifabhängige Stufen mit Quelle und Fassung; ohne Tarifwert bleibt
           der Faktor leer („ungeklärt“). Keine universellen Faktoren im Code.
     R2 c  Vergütungsbewertung (Stufenfaktor) und Arbeitszeit werden getrennt
           berechnet. Die Arbeitszeit einer Bereitschaft wird nie mit dem
           Faktor verkürzt.
     R4 a  Rufbereitschaft ist eine eigene Stufenart: Arbeitszeit zählt nur die
           tatsächliche Inanspruchnahme; die Vergütung folgt dem Faktor.
     Umgesetzt (fachliche/rechtliche Aktivierung je Betrieb mit Grundlage):
           Opt-out nach § 7 Abs. 2a/7 ArbZG (R3: pruefeBereitschaftOptOut,
           optOutWirksamAm), Ruhezeit nach Inanspruchnahme (R4:
           bereitschaftRuheBefunde) und Konto-Wirkung (WP-22:
           bereitschaftKontoTage, Vorgabe kontoModus „aus“).

   Betriebsfelder: `bereitschaftStufen` (Sachfeld: Liste mit id) und
   `bereitschaft` (Personenfeld: Form „personId|Tag“, Wert: der Dienst mit
   Stufe, Fenster und Inanspruchnahmen).

   Monatsabschluss und Rückwirkung (M-BD2, Nachholreview WP-19):
     (a) Ein Eintrag „Person|Tag“ in einem abgeschlossenen Monat (WP-16) ist
         unveränderlich: Anlegen, Ändern und Entfernen werden abgewiesen. Maß-
         geblich ist der GESPEICHERTE Abschlussstand (altM), nie der Rumpf.
         Unveränderte Alteinträge bleiben speicherbar (wie abschlussWiderspruch).
     (b) Die Stufe ist die Tarifversion des Eintrags: Art und ein gesetzter
         Faktor (auch ein leerer, „ungeklärt“) einer Stufe, die ein gespeicherter
         Dienst am oder vor dem Prüftag oder in einem abgeschlossenen Monat trägt,
         sind nicht mehr änderbar. Ein Tarifwert oder eine neue Tariffassung ist
         eine neue Stufe (neue Kennung); vergangene Dienste behalten ihre Stufe
         und damit ihre Vergütung (auch „ungeklärt“). Einen leeren Faktor
         erstmals setzen geht nur bei einer Stufe ohne gebundenen Dienst.

   Rein: keine Ablage, keine Uhr. Der Prüftag (heute, „JJJJ-MM-TT“) kommt vom
   Aufrufer (modul-wege.mjs: betriebstag der Serveruhr).
   ========================================================================== */
import { modulAktiv, modulParameter, betrieblicheGrenzeStand, grenzeText, grenzeNichtWirksamText } from "./branchenmodule.mjs";
import { REGELN_BRANCHEN, alsEinteilungsBefund } from "./branchenkatalog.mjs";
import { MONAT, monatAbgeschlossen, monatVon } from "./monatsabschluss-stand.mjs";
import { between, uhrversatz } from "./regelwerk.mjs";
const MONATSNAMEN = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const monatText = (monat) => (MONAT.test(String(monat))
  ? `${MONATSNAMEN[Number(monat.slice(5, 7)) - 1]} ${monat.slice(0, 4)}` : String(monat));

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const TAG_MS = 86_400_000;
const CACHE_MAX = 8192;
const cacheSet = (cache, key, val) => { if (cache.size >= CACHE_MAX) cache.clear(); cache.set(key, val); return val; };
const tagOkCache = new Map();
const tagMsCache = new Map();
const wocheCache = new Map();
const addTageCache = new Map();
const monatEndeCache = new Map();

const formatTagUtc = (utcMs) => {
  const d = new Date(utcMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
};

const echterTag = (s) => {
  if (typeof s !== "string" || s.length !== 10) return false;
  const hit = tagOkCache.get(s);
  if (hit !== undefined) return hit;
  if (!TAG.test(s)) return cacheSet(tagOkCache, s, false);
  const j = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), t = Number(s.slice(8, 10));
  const d = new Date(Date.UTC(j, m - 1, t));
  const ok = d.getUTCFullYear() === j && d.getUTCMonth() === m - 1 && d.getUTCDate() === t;
  return cacheSet(tagOkCache, s, ok);
};
const idOk = (s) => typeof s === "string" && s.length >= 1 && s.length <= 60;
const minuten = (z) => Number(z.slice(0, 2)) * 60 + Number(z.slice(3, 5));

export const BEREITSCHAFT_ARTEN = Object.freeze(["bereitschaft", "rufbereitschaft"]);
export const BEREITSCHAFT_GRENZEN = Object.freeze({ stufen: 50, eintraege: 20_000, inanspruchnahmen: 20, quelleMax: 200, nameMax: 60 });
export const OPT_OUT_WIDERRUFSFRIST_MONATE = 6;
export const OPT_OUT_MAX_STUNDEN = 60;
const OPT_OUT_FELDER = Object.freeze(["erteilt", "schriftlich", "seit", "widerrufenAm", "wirksamBis"]);
const TAG_MIN = 1440;

/** Addiert Kalendermonate auf ein Datum JJJJ-MM-TT mit Monatsende-Klemmung (rein UTC, ohne Uhr). */
export function addKalenderMonate(tag, monate) {
  if (!echterTag(tag) || !Number.isInteger(monate)) return null;
  const j = Number(tag.slice(0, 4)), mo = Number(tag.slice(5, 7)), t = Number(tag.slice(8, 10));
  const gesamt = j * 12 + (mo - 1) + monate;
  const nj = Math.floor(gesamt / 12);
  const nm = (gesamt % 12) + 1;
  const maxTag = new Date(Date.UTC(nj, nm, 0)).getUTCDate();
  return `${nj}-${String(nm).padStart(2, "0")}-${String(Math.min(t, maxTag)).padStart(2, "0")}`;
}

/**
 * Prüft das freitextfreie Opt-out-Objekt an einer Person (§ 7 Abs. 2a, Abs. 7 ArbZG).
 * @param {any} o
 * @returns {string | null}
 */
export function pruefeBereitschaftOptOut(o) {
  if (o === undefined || o === null) return null;
  if (!istObjekt(o)) return "Opt-out: erwartet wird ein Datensatz.";
  if (Object.keys(o).some((k) => !OPT_OUT_FELDER.includes(k))) return "Opt-out: unbekannte Felder.";
  if (typeof o.erteilt !== "boolean") return "Opt-out: Feld „erteilt“ erwartet (ja/nein).";
  if (o.schriftlich !== undefined && typeof o.schriftlich !== "boolean") return "Opt-out: Feld „schriftlich“ muss ein Wahrheitswert sein.";
  if (o.erteilt === true) {
    if (o.schriftlich !== true) return "Opt-out: schriftliche Einwilligung erforderlich (§ 7 Abs. 2a ArbZG).";
    if (!echterTag(o.seit)) return "Opt-out: gültiges Datum „seit“ erforderlich (JJJJ-MM-TT).";
  } else if (o.seit !== undefined && o.seit !== null && !echterTag(o.seit)) {
    return "Opt-out: Datum „seit“ im Format JJJJ-MM-TT.";
  }
  if (o.widerrufenAm !== undefined && o.widerrufenAm !== null) {
    if (!echterTag(o.widerrufenAm)) return "Opt-out: Datum „widerrufenAm“ im Format JJJJ-MM-TT.";
    if (echterTag(o.seit) && o.widerrufenAm < o.seit) return "Opt-out: „widerrufenAm“ darf nicht vor „seit“ liegen.";
  }
  if (o.wirksamBis !== undefined && o.wirksamBis !== null) {
    if (!echterTag(o.wirksamBis)) return "Opt-out: Datum „wirksamBis“ im Format JJJJ-MM-TT.";
    if (echterTag(o.seit) && o.wirksamBis < o.seit) return "Opt-out: „wirksamBis“ darf nicht vor „seit“ liegen.";
  }
  return null;
}

/**
 * Prüft fail-closed, ob eine Person am Tag `tag` über ein wirksames Opt-out verfügt (§ 7 Abs. 2a, Abs. 7 ArbZG).
 * @param {any} person
 * @param {string} tag
 * @returns {{ wirksam: boolean, grund: string, endetAm: string | null, seit?: string, widerrufenAm?: string | null }}
 */
export function optOutWirksamAm(person, tag) {
  if (!istObjekt(person) || !istObjekt(person.bereitschaftOptOut) || !echterTag(tag)) {
    return { wirksam: false, grund: "keine_einwilligung", endetAm: null };
  }
  const o = person.bereitschaftOptOut;
  if (pruefeBereitschaftOptOut(o) !== null) return { wirksam: false, grund: "ungueltig", endetAm: null };
  if (o.erteilt !== true || o.schriftlich !== true) return { wirksam: false, grund: "nicht_schriftlich_erteilt", endetAm: null };
  if (tag < o.seit) return { wirksam: false, grund: "noch_nicht_gueltig", endetAm: null };
  const widerrufEnde = o.widerrufenAm ? addKalenderMonate(o.widerrufenAm, OPT_OUT_WIDERRUFSFRIST_MONATE) : null;
  const befristung = o.wirksamBis || null;
  const endetAm = widerrufEnde && befristung ? (widerrufEnde < befristung ? widerrufEnde : befristung) : (widerrufEnde || befristung);
  if (endetAm && tag > endetAm) {
    const ablaufDurchWiderruf = !!widerrufEnde && (!befristung || widerrufEnde <= befristung);
    return { wirksam: false, grund: ablaufDurchWiderruf ? "widerrufen_abgelaufen" : "befristung_abgelaufen", endetAm };
  }
  const widerrufWirksam = !!o.widerrufenAm && tag >= o.widerrufenAm;
  return { wirksam: true, grund: widerrufWirksam ? "widerrufen_in_frist" : "aktiv", seit: o.seit, widerrufenAm: o.widerrufenAm || null, endetAm };
}

/** Dauer eines Fensters von beginn bis ende in Minuten (über Mitternacht erlaubt, nie 0). */
export function fensterMinuten(beginn, ende) {
  if (typeof beginn !== "string" || typeof ende !== "string" || !ZEIT.test(beginn) || !ZEIT.test(ende)) return 0;
  const d = (minuten(ende) - minuten(beginn) + TAG_MIN) % TAG_MIN;
  return d === 0 ? 0 : d;
}

const gueltigerFaktor = (f) => (typeof f === "number" && Number.isFinite(f) && f >= 0 && f <= 1 ? f : null);
const gueltigerIndex = (index, m) => (index && (!("mandant" in index) || index.mandant === m) ? index : null);

/** Minuten ab Beginn des Fensters, mit Überlauf über Mitternacht. */
const relativ = (beginn, z) => (minuten(z) - minuten(beginn) + TAG_MIN) % TAG_MIN;

/** Baut eine Map stufeId -> stufe (O(S)). */
function stufenMapBauen(stufen) {
  const map = new Map();
  if (Array.isArray(stufen)) {
    for (const s of stufen) if (istObjekt(s) && idOk(s.id) && !map.has(s.id)) map.set(s.id, s);
  }
  return map;
}

/**
 * Einmaliger O(E)-Index für einen unveränderten Betrieb `m` (vermeidet O(P × E)-Scans in Schleifen über alle Personen).
 * @param {any} m
 * @returns {{ stufenMap: Map<string, any>, nachPerson: Map<string, { tag: string, eintrag: any }[]>, personById: Map<string, any>, mandant: any, metaByModule: Map<any, { aktiv: boolean, params: any, kontoModus: string, grenzeCache: Map<string, any> }> }}
 */
export function bereitschaftIndex(m) {
  const stufenMap = stufenMapBauen(m && m.bereitschaftStufen);
  const nachPerson = new Map();
  const b = m && m.bereitschaft;
  if (b && typeof b === "object" && !Array.isArray(b)) {
    for (const [k, eintrag] of Object.entries(b)) {
      const i = k.lastIndexOf("|");
      if (i < 1) continue;
      const pid = k.slice(0, i);
      const tag = k.slice(i + 1);
      let liste = nachPerson.get(pid);
      if (!liste) { liste = []; nachPerson.set(pid, liste); }
      liste.push({ tag, eintrag });
    }
  }
  const personById = new Map();
  if (Array.isArray(m && m.personen)) {
    for (let i = 0; i < m.personen.length; i += 1) {
      const p = m.personen[i];
      if (istObjekt(p) && p.id !== undefined) personById.set(String(p.id), p);
    }
  }
  return { stufenMap, nachPerson, personById, mandant: m, metaByModule: new Map() };
}

/**
 * Einmalige Auflösung von `modulAktiv`, `modulParameter`, `kontoModus` und `betrieblicheGrenzeStand`
 * pro `(index, module)`-Paar (nur wenn `index` explizit übergeben und `index.mandant === m`).
 */
function modulMetaFuer(m, module, index) {
  if (index && index.mandant === m && index.metaByModule) {
    let meta = index.metaByModule.get(module);
    if (!meta) {
      const aktiv = !!(m && modulAktiv(m, "bereitschaftsdienst", module));
      const params = aktiv ? modulParameter(m, "bereitschaftsdienst", module) : null;
      const kontoModus = params && KONTO_MODI.includes(params.kontoModus) ? params.kontoModus : "aus";
      meta = { aktiv, params, kontoModus, grenzeCache: new Map() };
      if (index.metaByModule.size >= 16) index.metaByModule.clear();
      index.metaByModule.set(module, meta);
    }
    return meta;
  }
  const aktiv = !!(m && modulAktiv(m, "bereitschaftsdienst", module));
  const params = aktiv ? modulParameter(m, "bereitschaftsdienst", module) : null;
  const kontoModus = params && KONTO_MODI.includes(params.kontoModus) ? params.kontoModus : "aus";
  return { aktiv, params, kontoModus, grenzeCache: new Map() };
}

/**
 * Prüft eine Bereitschaftsstufe. Faktor: Zahl von 0 bis 1 oder null (ungeklärt).
 * @param {any} s
 * @param {any[]} [andere] übrige Stufen für die Eindeutigkeit
 * @returns {string | null}
 */
export function pruefeBereitschaftStufe(s, andere = []) {
  if (!istObjekt(s)) return "Stufe: erwartet wird ein Datensatz.";
  if (Object.keys(s).some((k) => !["id", "name", "art", "faktor", "quelle"].includes(k))) return "Stufe: unbekannte Felder.";
  if (!idOk(s.id)) return "Stufe: Kennung fehlt oder ist zu lang.";
  const wo = `Stufe ${String(s.name || s.id).slice(0, 30)}`;
  if (Array.isArray(andere) && andere.some((x) => istObjekt(x) && x.id === s.id && x !== s)) return `${wo}: Kennung kommt doppelt vor.`;
  if (typeof s.name !== "string" || !s.name.trim() || s.name.length > BEREITSCHAFT_GRENZEN.nameMax) return `${wo}: Name fehlt oder ist zu lang.`;
  if (!BEREITSCHAFT_ARTEN.includes(s.art)) return `${wo}: Art ist „bereitschaft“ oder „rufbereitschaft“.`;
  if (s.faktor !== undefined && s.faktor !== null && (typeof s.faktor !== "number" || !Number.isFinite(s.faktor) || s.faktor < 0 || s.faktor > 1))
    return `${wo}: Faktor ist eine Zahl von 0 bis 1 oder leer (ungeklärt).`;
  if (s.quelle !== undefined && s.quelle !== null && (typeof s.quelle !== "string" || s.quelle.length > BEREITSCHAFT_GRENZEN.quelleMax))
    return `${wo}: Quelle ist zu lang.`;
  return null;
}

/**
 * Prüft einen Eintrag „Bereitschaft je Person und Tag“. Inanspruchnahmen liegen
 * im Fenster; das Fenster darf über Mitternacht gehen.
 * @param {any} e
 * @param {(id: string) => boolean} stufenHat
 * @returns {string | null}
 */
function pruefeBereitschaftEintragIntern(e, stufenHat) {
  if (!istObjekt(e)) return "Bereitschaft: erwartet wird ein Dienst.";
  for (const k in e) if (k !== "stufe" && k !== "beginn" && k !== "ende" && k !== "inanspruchnahmen" && hat(e, k)) return "Bereitschaft: unbekannte Felder.";
  if (!idOk(e.stufe) || !stufenHat(e.stufe)) return "Bereitschaft: Stufe unbekannt.";
  if (typeof e.beginn !== "string" || !ZEIT.test(e.beginn) || typeof e.ende !== "string" || !ZEIT.test(e.ende)) return "Bereitschaft: Beginn und Ende im Format HH:MM.";
  const dauer = fensterMinuten(e.beginn, e.ende);
  if (dauer <= 0) return "Bereitschaft: das Fenster hat keine Dauer.";
  const liste = e.inanspruchnahmen === undefined ? [] : e.inanspruchnahmen;
  if (!Array.isArray(liste) || liste.length > BEREITSCHAFT_GRENZEN.inanspruchnahmen) return `Inanspruchnahme: höchstens ${BEREITSCHAFT_GRENZEN.inanspruchnahmen} Einträge als Liste.`;
  for (const i of liste) {
    if (!istObjekt(i) || !("von" in i) || !("bis" in i) || Object.keys(i).some((k) => !["von", "bis"].includes(k))) return "Inanspruchnahme: erwartet wird { von, bis }.";
    if (typeof i.von !== "string" || !ZEIT.test(i.von) || typeof i.bis !== "string" || !ZEIT.test(i.bis)) return "Inanspruchnahme: Zeiten im Format HH:MM.";
    const laenge = inanspruchnahmeLaenge(i);
    if (laenge <= 0) return "Inanspruchnahme: das Ende muss nach dem Beginn liegen.";
    if (relativ(e.beginn, i.von) + laenge > dauer) return "Inanspruchnahme: liegt außerhalb des Fensters.";
  }
  return null;
}

export function pruefeBereitschaftEintrag(e, stufen) {
  return pruefeBereitschaftEintragIntern(e, (id) => Array.isArray(stufen) && stufen.some((s) => istObjekt(s) && s.id === id));
}

/** Länge einer Inanspruchnahme in Minuten (über Mitternacht erlaubt; gleiche Zeit = 0). */
export const inanspruchnahmeLaenge = (i) => (istObjekt(i) && typeof i.von === "string" && typeof i.bis === "string" && ZEIT.test(i.von) && ZEIT.test(i.bis)
  ? (minuten(i.bis) - minuten(i.von) + TAG_MIN) % TAG_MIN : 0);

/**
 * Summe der Inanspruchnahmen als Vereinigung: überlappende oder doppelte
 * Zeiträume desselben Dienstes zählen nur einmal, aneinandergrenzende bleiben
 * unverändert. Die Zeiten liegen relativ zum Fensterbeginn (Mitternacht ist so
 * kein Sonderfall).
 *
 * Verbindlich für jede spätere Rechnung (Konto WP-22, Ruhezeit R4, Höchst-
 * arbeitszeit): Die Arbeitszeit der Inanspruchnahmen eines Dienstes ist DIESER
 * Wert (Vereinigung). Die Längen einzelner Inanspruchnahmen
 * (inanspruchnahmeLaenge) dürfen nie aufsummiert werden — überlappende oder
 * doppelte Einträge zählten sonst mehrfach (M-BD1, N-2).
 * @param {any} e
 * @returns {number}
 */
export function inanspruchnahmeMinuten(e) {
  if (!istObjekt(e) || typeof e.beginn !== "string" || !ZEIT.test(e.beginn)) return 0;
  const liste = (Array.isArray(e.inanspruchnahmen) ? e.inanspruchnahmen : [])
    .filter((i) => istObjekt(i) && typeof i.von === "string" && typeof i.bis === "string" && ZEIT.test(i.von) && ZEIT.test(i.bis))
    .map((i) => { const von = relativ(e.beginn, i.von); return [von, von + inanspruchnahmeLaenge(i)]; })
    .filter(([v, b]) => b > v)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let summe = 0;
  let [von, bis] = [0, 0];
  for (const [v, b] of liste) {
    if (v > bis) { summe += bis - von; [von, bis] = [v, b]; }
    else if (b > bis) bis = b;
  }
  return summe + (bis - von);
}

/**
 * Anrechnung eines Eintrags: Arbeitszeit und Vergütungsbewertung getrennt (R2 c, R4 a).
 * @param {any} e
 * @param {any} stufe
 * @returns {{ dauerMinuten: number, arbeitszeitMinuten: number, verguetungsMinuten: number | null, status: "ok" | "ungeklaert" }}
 */
export function bereitschaftAnrechnung(e, stufe) {
  if (!istObjekt(e) || !istObjekt(stufe)) return { dauerMinuten: 0, arbeitszeitMinuten: 0, verguetungsMinuten: null, status: "ungeklaert" };
  const dauer = fensterMinuten(e.beginn, e.ende);
  const inan = inanspruchnahmeMinuten(e);
  const arbeitszeit = stufe.art === "rufbereitschaft" ? inan : dauer;
  const faktor = gueltigerFaktor(stufe.faktor);
  const verguetung = faktor === null ? null : Math.round(dauer * faktor);
  return { dauerMinuten: dauer, arbeitszeitMinuten: arbeitszeit, verguetungsMinuten: verguetung, status: faktor === null ? "ungeklaert" : "ok" };
}

/** ISO-Woche (Montag als Anfang) als Schlüssel „JJJJ-Wnn“, reproduzierbar ohne Uhr. */
export function wochenSchluessel(datum) {
  const hit = wocheCache.get(datum);
  if (hit !== undefined) return hit;
  const ms = tagZuUtcMs(datum);
  const tag = (new Date(ms).getUTCDay() + 6) % 7;
  return cacheSet(wocheCache, datum, formatTagUtc(ms - tag * TAG_MS));
}

/**
 * Höchstarbeitszeit je Person und Woche einschließlich Bereitschaft (betriebliche Grenze, E-3: nur mit Grundlage,
 * nie über 48 h, wirksam, wenn der Montag der Woche im Gültigkeitszeitraum der Grundlage liegt; 0 = keine Prüfung).
 * Ein eingetragener, aber nicht wirksamer Wert wird nicht geprüft — je betroffener Woche ein offener Hinweis.
 * Liefert je Überschreitung einen Befund in der Form von einteilungsBefunde.
 * @param {any} m
 * @param {{ module?: readonly any[] }} [o]
 * @returns {any[]}
 */
export function bereitschaftHoechstBefunde(m, { module } = {}) {
  if (!modulAktiv(m, "bereitschaftsdienst", module)) return [];
  return bereitschaftWochenBefunde(m, { module }).map((w) => w.befund);
}

const tagZuUtcMs = (tag) => {
  const hit = tagMsCache.get(tag);
  if (hit !== undefined) return hit;
  const j = Number(tag.slice(0, 4)), m = Number(tag.slice(5, 7)), t = Number(tag.slice(8, 10));
  return cacheSet(tagMsCache, tag, Date.UTC(j, m - 1, t));
};
const diffTageUTC = (vonTag, bisTag) => Math.round((tagZuUtcMs(bisTag) - tagZuUtcMs(vonTag)) / TAG_MS);
const letzterTagDesMonats = (ym) => {
  const hit = monatEndeCache.get(ym);
  if (hit !== undefined) return hit;
  const j = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  return cacheSet(monatEndeCache, ym, formatTagUtc(Date.UTC(j, m, 0)));
};
const startMonatZurueck = (ym, anzahl) => {
  const [j, m] = ym.split("-").map(Number);
  const gesamt = j * 12 + (m - 1) - (anzahl - 1);
  const nj = Math.floor(gesamt / 12);
  const nm = (gesamt % 12) + 1;
  return `${nj}-${String(nm).padStart(2, "0")}`;
};
const naechsterMonatYm = (ym) => {
  const [j, m] = ym.split("-").map(Number);
  const gesamt = j * 12 + (m - 1) + 1;
  return `${Math.floor(gesamt / 12)}-${String((gesamt % 12) + 1).padStart(2, "0")}`;
};

/**
 * Wie bereitschaftHoechstBefunde, aber je Person und Woche (bzw. vollem Kalendermonat bei ausgleichsKalendermonate > 0) und mit Bezug (Prüfansicht, Planprüfung). Der Wert ist die
 * Arbeitszeit der Bereitschaft (Vereinigung der Inanspruchnahmen, nie mit dem Stufenfaktor verkürzt) zuzüglich der regulären
 * Dienste (`regulaerTagMinuten(personId, tag)` taggenau für Kalendermonate bzw. `regulaerMinuten(personId, montag)` für Wochen; ohne: nur Bereitschaft). Die Minuten
 * zählen je Kalendertag (ein Dienst über Mitternacht teilt sich auf die Tage/Wochen/Monate). Ohne wirksame Grenze mit
 * Grundlage (E-3) „offen“ (einmal je Woche/Monat, nur wenn ein Wert eingetragen ist), nie eine Prüfung.
 * Bei gespeicherter Doppelsetzung (ausgleichsKalendermonate > 0 UND ausgleichsWochen > 1) fail-closed als ausgleichsOffen: true mit Rückfall auf Einzelwoche.
 * @param {any} m
 * @param {{ module?: readonly any[], personId?: string, von?: string, bis?: string, regulaerMinuten?: (personId: string, montag: string) => number, regulaerTagMinuten?: (personId: string, tag: string) => number, index?: { stufenMap: Map<string, any>, nachPerson: Map<string, { tag: string, eintrag: any }[]>, personById?: Map<string, any> } }} [o]
 *   personId: nur diese Person; von/bis: nur Wochen/Monate, die den Zeitraum berühren (Tage JJJJ-MM-TT).
 * @returns {{ personId: string, montag: string, monat?: string, vonTag?: string, bisTag?: string, tage?: number, zustand: "offen" | "verletzt", minuten: number, grenze: number | null, ausgleichsWochen?: number, ausgleichsKalendermonate?: number, ausgleichsOffen?: boolean, befund: any }[]}
 */
export function bereitschaftWochenBefunde(m, { module, personId, von, bis, regulaerMinuten, regulaerTagMinuten, index } = {}) {
  if (!modulAktiv(m, "bereitschaftsdienst", module)) return [];
  if ((von !== undefined && !echterTag(von)) || (bis !== undefined && !echterTag(bis))) return [];
  const gIndex = gueltigerIndex(index, m);
  const meta = modulMetaFuer(m, module, gIndex);
  if (!meta.aktiv) return [];
  const grenzeCache = meta.grenzeCache;
  const standFuer = (param, tag) => {
    const ck = `${param}|${tag}`;
    if (grenzeCache.has(ck)) return grenzeCache.get(ck);
    const v = betrieblicheGrenzeStand(m, "bereitschaftsdienst", param, tag, module);
    grenzeCache.set(ck, v);
    return v;
  };
  const standAm = (tag) => standFuer("hoechstArbeitszeitStunden", tag);
  const optOutStandAm = (tag) => standFuer("optOutHoechstArbeitszeitStunden", tag);
  if (standAm("2000-01-03").zustand === "keine") return [];
  let personById;
  if (gIndex && gIndex.personById instanceof Map) {
    personById = gIndex.personById;
  } else {
    personById = new Map();
    if (Array.isArray(m && m.personen)) {
      for (const p of m.personen) if (istObjekt(p) && p.id !== undefined) personById.set(String(p.id), p);
    }
  }
  const effektiveGrenzeFuer = (pid, basisStand, vonTag, bisTag) => {
    const basisGrenze = /** @type {number} */ (basisStand.wert);
    if (basisStand.zustand === "wirksam") {
      const oVon = optOutStandAm(vonTag);
      const oBis = optOutStandAm(bisTag);
      if (oVon.zustand === "wirksam" && oBis.zustand === "wirksam") {
        const oWert = Math.min(OPT_OUT_MAX_STUNDEN, Number(oVon.wert), Number(oBis.wert));
        if (oWert > basisGrenze) {
          const p = personById.get(pid);
          if (optOutWirksamAm(p, vonTag).wirksam && optOutWirksamAm(p, bisTag).wirksam) {
            return { grenze: oWert, grundlage: oBis.grundlage, optOutAktiv: true };
          }
        }
      }
    }
    return { grenze: basisGrenze, grundlage: basisStand.grundlage, optOutAktiv: false };
  };
  const params = meta.params;
  const ausgleichStandAm = (tag) => standFuer("ausgleichsWochen", tag);
  const monateStandAm = (tag) => standFuer("ausgleichsKalendermonate", tag);
  const ausgleichRoh = Number(params.ausgleichsWochen);
  const monateRoh = Number(params.ausgleichsKalendermonate);
  const monateAktiv = Number.isInteger(monateRoh) && monateRoh > 0;
  const wochenAktiv = Number.isInteger(ausgleichRoh) && ausgleichRoh > 1;
  const doppelKonflikt = monateAktiv && wochenAktiv;
  const lookbackWochen = !doppelKonflikt && wochenAktiv ? ausgleichRoh - 1 : 0;
  const minMo = von !== undefined ? addTage(wochenSchluessel(von), -lookbackWochen * 7) : undefined;
  const minTag = von !== undefined && monateAktiv ? `${startMonatZurueck(von.slice(0, 7), monateRoh)}-01` : undefined;
  const pidGesucht = personId !== undefined ? String(personId) : undefined;
  const sMap = gIndex ? gIndex.stufenMap : stufenMapBauen(m.bereitschaftStufen);
  const summen = new Map();
  const tagSummen = new Map();
  const monateMitEintrag = new Set();
  const verarbeite = (pid, tag, e) => {
    const stufe = istObjekt(e) ? sMap.get(e.stufe) : null;
    if (!stufe || !echterTag(tag)) return;
    for (const [t, min] of bereitschaftTagesMinuten(tag, e, stufe, "arbeitszeit")) {
      const mo = wochenSchluessel(t);
      if ((minMo === undefined || mo >= minMo) && (bis === undefined || mo <= bis)) {
        const woche = `${pid}|${mo}`;
        summen.set(woche, (summen.get(woche) || 0) + min);
      }
      if (monateAktiv && (minTag === undefined || t >= minTag) && (bis === undefined || t <= bis)) {
        const tk = `${pid}|${t}`;
        tagSummen.set(tk, (tagSummen.get(tk) || 0) + min);
        monateMitEintrag.add(`${pid}|${t.slice(0, 7)}`);
      }
    }
  };
  if (gIndex) {
    if (pidGesucht !== undefined) {
      const eintraege = gIndex.nachPerson.get(pidGesucht);
      if (eintraege) for (const { tag, eintrag } of eintraege) verarbeite(pidGesucht, tag, eintrag);
    } else {
      for (const [pid, eintraege] of gIndex.nachPerson.entries()) {
        for (const { tag, eintrag } of eintraege) verarbeite(pid, tag, eintrag);
      }
    }
  } else {
    for (const [k, e] of Object.entries(m.bereitschaft && typeof m.bereitschaft === "object" ? m.bereitschaft : {})) {
      const cut = k.lastIndexOf("|");
      const pid = k.slice(0, cut);
      if (pidGesucht !== undefined && pid !== pidGesucht) continue;
      verarbeite(pid, k.slice(cut + 1), e);
    }
  }
  const regel = REGELN_BRANCHEN.find((r) => r.id === "BEREIT-HOECHST-01");
  if (!regel) throw new Error("BEREIT-HOECHST-01 fehlt im Branchenkatalog.");
  const aus = /** @type {any[]} */ ([]);
  const offenGemeldet = new Set();
  const ausgleichOffenGemeldet = new Set();
  const rueckfallWochen = new Set();

  /* Volle Kalendermonate (§ 7 Abs. 8 S. 1/2 ArbZG) — exakt über UTC-Kalendertage ohne Wochenüberlauf oder Rundungsfehler. */
  if (monateAktiv && !doppelKonflikt) {
    // B-14 (2): Auch Monate ohne Bereitschaftseintrag berücksichtigen, wenn reguläre Tagesminuten geprüft werden.
    if (typeof regulaerTagMinuten === "function" && von !== undefined && bis !== undefined && echterTag(von) && echterTag(bis) && von <= bis) {
      const zielPersonen = pidGesucht !== undefined
        ? [pidGesucht]
        : (gIndex ? [...gIndex.nachPerson.keys()] : [...new Set([...monateMitEintrag].map((x) => x.slice(0, x.lastIndexOf("|"))))]);
      let ymCur = von.slice(0, 7);
      const ymBis = bis.slice(0, 7);
      while (ymCur <= ymBis) {
        for (const pid of zielPersonen) monateMitEintrag.add(`${pid}|${ymCur}`);
        ymCur = naechsterMonatYm(ymCur);
      }
    }
    for (const eintrag of [...monateMitEintrag].sort()) {
      const cut = eintrag.lastIndexOf("|");
      const [pid, ym] = [eintrag.slice(0, cut), eintrag.slice(cut + 1)];
      const monatStart = `${ym}-01`;
      const monatEnde = letzterTagDesMonats(ym);
      if ((von !== undefined && monatEnde < von) || (bis !== undefined && monatStart > bis)) continue;
      const stand = standAm(monatEnde);
      if (stand.zustand !== "wirksam") {
        const text = grenzeNichtWirksamText(stand, monatEnde);
        if (text && !offenGemeldet.has(ym)) {
          offenGemeldet.add(ym);
          const b = alsEinteilungsBefund(regel, { zustand: "offen", text: `Kalendermonat ${ym}: ${text}` });
          if (b) aus.push({ personId: pid, montag: monatStart, monat: ym, zustand: "offen", minuten: 0, grenze: null, befund: b });
        }
        continue;
      }
      const monateStand = monateStandAm(monatEnde);
      if (monateStand.zustand !== "wirksam" || typeof monateStand.wert !== "number" || !Number.isInteger(monateStand.wert) || monateStand.wert < 1) {
        const text = grenzeNichtWirksamText(monateStand, monatEnde);
        if (text && !ausgleichOffenGemeldet.has(ym)) {
          ausgleichOffenGemeldet.add(ym);
          const meldung = text
            .replace(/es gilt keine betriebliche Grenze, nicht geprüft\.$/, "Ausgleichszeitraum nicht angewendet, Einzelwoche wird geprüft.")
            .replace(/— nicht geprüft\.$/, "— Ausgleichszeitraum nicht angewendet, Einzelwoche wird geprüft.");
          const b = alsEinteilungsBefund(regel, { zustand: "offen", text: `Kalendermonat ${ym}: ${meldung}` });
          if (b) aus.push({ personId: pid, montag: monatStart, monat: ym, zustand: "offen", minuten: 0, grenze: null, ausgleichsOffen: true, befund: b });
        }
        rueckfallWochen.add(`${pid}|${ym}`);
        continue;
      }
      const M = monateStand.wert;
      const startYm = startMonatZurueck(ym, M);
      const vonTag = `${startYm}-01`;
      const bisTag = monatEnde;
      // B-14 (1): Grundlage muss das gesamte M-Monatsfenster (vonTag bis bisTag) abdecken, nicht nur monatEnde.
      const standStart = standAm(vonTag);
      if (standStart.zustand !== "wirksam") {
        const text = grenzeNichtWirksamText(standStart, vonTag);
        if (text && !offenGemeldet.has(ym)) {
          offenGemeldet.add(ym);
          const b = alsEinteilungsBefund(regel, { zustand: "offen", text: `Kalendermonat ${ym} (Fenster ${vonTag} bis ${bisTag}): ${text}` });
          if (b) aus.push({ personId: pid, montag: monatStart, monat: ym, vonTag, bisTag, zustand: "offen", minuten: 0, grenze: null, befund: b });
        }
        continue;
      }
      const monateStandStart = monateStandAm(vonTag);
      if (monateStandStart.zustand !== "wirksam") {
        const text = grenzeNichtWirksamText(monateStandStart, vonTag);
        if (text && !ausgleichOffenGemeldet.has(ym)) {
          ausgleichOffenGemeldet.add(ym);
          const meldung = text
            .replace(/es gilt keine betriebliche Grenze, nicht geprüft\.$/, "Ausgleichszeitraum nicht angewendet, Einzelwoche wird geprüft.")
            .replace(/— nicht geprüft\.$/, "— Ausgleichszeitraum nicht angewendet, Einzelwoche wird geprüft.");
          const b = alsEinteilungsBefund(regel, { zustand: "offen", text: `Kalendermonat ${ym} (Fenster ${vonTag} bis ${bisTag}): ${meldung}` });
          if (b) aus.push({ personId: pid, montag: monatStart, monat: ym, vonTag, bisTag, zustand: "offen", minuten: 0, grenze: null, ausgleichsOffen: true, befund: b });
        }
        rueckfallWochen.add(`${pid}|${ym}`);
        continue;
      }
      const tage = diffTageUTC(vonTag, bisTag) + 1;
      let fensterMin = 0;
      let regGesamt = 0;
      for (let d = 0; d < tage; d++) {
        const tag = addTage(vonTag, d);
        const bMin = tagSummen.get(`${pid}|${tag}`) || 0;
        const rMin = typeof regulaerTagMinuten === "function" ? Math.max(0, Number(regulaerTagMinuten(pid, tag)) || 0) : 0;
        fensterMin += bMin + rMin;
        regGesamt += rMin;
      }
      const eff = effektiveGrenzeFuer(pid, stand, vonTag, bisTag);
      /* Exakter ganzzahliger Grenzvergleich ohne Rundungsfehler: fensterMin / (tage / 7) > grenze * 60 ⇔ fensterMin * 7 > grenze * 60 * tage. */
      if (fensterMin * 7 > eff.grenze * 60 * tage) {
        const durchschnittMin = (fensterMin * 7) / tage;
        const optSuffix = eff.optOutAktiv ? " · Opt-out § 7 Abs. 2a ArbZG" : "";
        const quelle = `${grenzeText(eff.grundlage)}${optSuffix}; Ausgleichszeitraum: ${grenzeText(monateStand.grundlage)}`;
        const b = alsEinteilungsBefund(regel, { zustand: "verletzt",
          text: `Kalendermonat ${ym} (${M} ${M === 1 ? "Kalendermonat" : "Kalendermonate"}, ${vonTag} bis ${bisTag}, ${tage} Tage): ${Math.round(durchschnittMin / 60 * 10) / 10} Stunden je Woche (${regGesamt ? "Dienste und Bereitschaft" : "Bereitschaft"}), ${grenzeText(eff.grundlage)}${optSuffix}: ${String(eff.grenze).replace(".", ",")} Stunden (${grenzeText(monateStand.grundlage)})` });
        if (b) aus.push({ personId: pid, montag: monatStart, monat: ym, vonTag, bisTag, tage, zustand: "verletzt",
          minuten: Math.round(durchschnittMin), grenze: eff.grenze, ausgleichsKalendermonate: M, ...(eff.optOutAktiv ? { optOutAktiv: true } : {}), befund: { ...b, quelle } });
      }
    }
    if (!rueckfallWochen.size) return aus;
  }

  for (const [woche, bereit] of [...summen.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const cut = woche.lastIndexOf("|");
    const [pid, montag] = [woche.slice(0, cut), woche.slice(cut + 1)];
    if ((von !== undefined && addTage(montag, 6) < von) || (bis !== undefined && montag > bis)) continue;
    if (monateAktiv && !doppelKonflikt) {
      const sonntag = addTage(montag, 6);
      if (!rueckfallWochen.has(`${pid}|${montag.slice(0, 7)}`) && !rueckfallWochen.has(`${pid}|${sonntag.slice(0, 7)}`)) continue;
    }
    const stand = standAm(montag);
    if (stand.zustand !== "wirksam") {
      const text = grenzeNichtWirksamText(stand, montag);
      if (text && !offenGemeldet.has(montag)) {
        offenGemeldet.add(montag);
        const b = alsEinteilungsBefund(regel, { zustand: "offen", text: `Woche ab ${montag}: ${text}` });
        if (b) aus.push({ personId: pid, montag, zustand: "offen", minuten: bereit, grenze: null, befund: b });
      }
      continue;
    }
    if (doppelKonflikt) {
      if (!ausgleichOffenGemeldet.has(montag)) {
        ausgleichOffenGemeldet.add(montag);
        const b = alsEinteilungsBefund(regel, {
          zustand: "offen",
          text: `Woche ab ${montag}: Ausgleichszeitraum ist sowohl in Wochen (${ausgleichRoh}) als auch in Kalendermonaten (${monateRoh}) gesetzt — nicht angewendet, Einzelwoche wird geprüft.`,
        });
        if (b) aus.push({ personId: pid, montag, zustand: "offen", minuten: bereit, grenze: null, ausgleichsOffen: true, befund: b });
      }
    }
    const ausgleichStand = !monateAktiv ? ausgleichStandAm(montag) : { zustand: /** @type {const} */ ("keine"), wert: undefined, grundlage: undefined, schema: undefined };
    const wochen = !doppelKonflikt && ausgleichStand.zustand === "wirksam" && typeof ausgleichStand.wert === "number" && Number.isInteger(ausgleichStand.wert) && ausgleichStand.wert > 1
      ? ausgleichStand.wert : 1;
    if (!monateAktiv && wochen === 1 && ausgleichStand.zustand !== "keine" && ausgleichStand.zustand !== "wirksam") {
      const text = grenzeNichtWirksamText(ausgleichStand, montag);
      if (text && !ausgleichOffenGemeldet.has(montag)) {
        ausgleichOffenGemeldet.add(montag);
        const meldung = text
          .replace(/es gilt keine betriebliche Grenze, nicht geprüft\.$/, "Ausgleichszeitraum nicht angewendet, Einzelwoche wird geprüft.")
          .replace(/— nicht geprüft\.$/, "— Ausgleichszeitraum nicht angewendet, Einzelwoche wird geprüft.");
        const b = alsEinteilungsBefund(regel, { zustand: "offen", text: `Woche ab ${montag}: ${meldung}` });
        if (b) aus.push({ personId: pid, montag, zustand: "offen", minuten: bereit, grenze: null, ausgleichsOffen: true, befund: b });
      }
    }
    const sonntagW = addTage(montag, 6);
    if (wochen > 1) {
      let fensterMin = 0;
      let regGesamt = 0;
      for (let w = 0; w < wochen; w++) {
        const wm = addTage(montag, -w * 7);
        const bMin = summen.get(`${pid}|${wm}`) || 0;
        const rMin = typeof regulaerMinuten === "function" ? Math.max(0, Number(regulaerMinuten(pid, wm)) || 0) : 0;
        fensterMin += bMin + rMin;
        regGesamt += rMin;
      }
      const startMontag = addTage(montag, -(wochen - 1) * 7);
      const eff = effektiveGrenzeFuer(pid, stand, startMontag, sonntagW);
      if (fensterMin > eff.grenze * 60 * wochen) {
        const durchschnittMin = fensterMin / wochen;
        const optSuffix = eff.optOutAktiv ? " · Opt-out § 7 Abs. 2a ArbZG" : "";
        const quelle = `${grenzeText(eff.grundlage)}${optSuffix}; Ausgleichszeitraum: ${grenzeText(ausgleichStand.grundlage)}`;
        const b = alsEinteilungsBefund(regel, { zustand: "verletzt",
          text: `Woche ab ${montag} (${wochen}-Wochen-Durchschnitt ab ${startMontag}): ${Math.round(durchschnittMin / 60 * 10) / 10} Stunden je Woche (${regGesamt ? "Dienste und Bereitschaft" : "Bereitschaft"}), ${grenzeText(eff.grundlage)}${optSuffix}: ${String(eff.grenze).replace(".", ",")} Stunden (${grenzeText(ausgleichStand.grundlage)})` });
        if (b) aus.push({ personId: pid, montag, zustand: "verletzt", minuten: Math.round(durchschnittMin), grenze: eff.grenze, ausgleichsWochen: wochen, ...(eff.optOutAktiv ? { optOutAktiv: true } : {}), befund: { ...b, quelle } });
      }
      continue;
    }
    const reg = typeof regulaerMinuten === "function" ? Math.max(0, Number(regulaerMinuten(pid, montag)) || 0) : 0;
    const min = bereit + reg;
    const eff = effektiveGrenzeFuer(pid, stand, montag, sonntagW);
    if (min > eff.grenze * 60) {
      const optSuffix = eff.optOutAktiv ? " · Opt-out § 7 Abs. 2a ArbZG" : "";
      const quelle = `${grenzeText(eff.grundlage)}${optSuffix}`;
      const b = alsEinteilungsBefund(regel, { zustand: "verletzt",
        text: `Woche ab ${montag}: ${Math.round(min / 60 * 10) / 10} Stunden Arbeitszeit (${reg ? "Dienste und Bereitschaft" : "Bereitschaft"}), ${quelle}: ${String(eff.grenze).replace(".", ",")} Stunden` });
      if (b) aus.push({ personId: pid, montag, zustand: "verletzt", minuten: min, grenze: eff.grenze, ...(eff.optOutAktiv ? { optOutAktiv: true } : {}), befund: { ...b, quelle } });
    }
  }
  return aus;
}

/** Zusammengeführte Inanspruchnahmen eines Dienstes als Bereiche [von, bis) in Minuten ab Fensterbeginn, auf das Fenster beschnitten. */
function inanspruchnahmeBereiche(e) {
  const dauer = fensterMinuten(e.beginn, e.ende);
  if (dauer <= 0) return [];
  const l = (Array.isArray(e.inanspruchnahmen) ? e.inanspruchnahmen : [])
    .filter((i) => istObjekt(i) && typeof i.von === "string" && typeof i.bis === "string" && ZEIT.test(i.von) && ZEIT.test(i.bis))
    .map((i) => { const v = relativ(e.beginn, i.von); return [v, Math.min(dauer, v + inanspruchnahmeLaenge(i))]; })
    .filter(([v, b]) => b > v).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const aus = [];
  for (const [v, b] of l) { const z = aus[aus.length - 1]; if (z && v <= z[1]) z[1] = Math.max(z[1], b); else aus.push([v, b]); }
  return aus;
}

/** Berechnungsgrundlagen der Konto-Wirkung (Parameter kontoModus): aus (Vorgabe, nichts), arbeitszeit (R2 c/R4 a), faktor. */
export const KONTO_MODI = Object.freeze(["aus", "arbeitszeit", "faktor"]);

/**
 * Bewertete Abschnitte eines Dienstes in Minuten ab Mitternacht des Beginntags: [von, bis, Gewicht].
 *   arbeitszeit  Bereitschaft: ganzes Fenster (Gewicht 1); Rufbereitschaft: nur die Inanspruchnahmen (1). Nie mit Faktor gekürzt.
 *   faktor       Inanspruchnahmen voll (1), die übrige Zeit des Fensters mit dem Faktor der Stufe; ohne Faktor („ungeklärt“) Gewicht 0.
 */
function bereitschaftAbschnitte(e, stufe, modus) {
  const dauer = fensterMinuten(e.beginn, e.ende);
  if (dauer <= 0) return [];
  const b0 = minuten(e.beginn);
  const inan = inanspruchnahmeBereiche(e);
  if (modus === "arbeitszeit") return stufe.art === "rufbereitschaft" ? inan.map(([v, b]) => [b0 + v, b0 + b, 1]) : [[b0, b0 + dauer, 1]];
  const faktor = gueltigerFaktor(stufe.faktor) ?? 0;
  const aus = inan.map(([v, b]) => [b0 + v, b0 + b, 1]);
  let pos = 0;
  for (const [v, b] of [...inan, [dauer, dauer]]) { if (v > pos && faktor > 0) aus.push([b0 + pos, b0 + v, faktor]); pos = Math.max(pos, b); }
  return aus;
}

/**
 * Bewertete Minuten eines Dienstes je Kalendertag (Beginntag `tag`; über Mitternacht fällt der Rest auf den Folgetag).
 * @param {string} tag @param {any} e @param {any} stufe @param {"arbeitszeit" | "faktor"} modus
 * @returns {Map<string, number>} Tag → Minuten (ganze Minuten, je Tag gerundet)
 */
export function bereitschaftTagesMinuten(tag, e, stufe, modus) {
  if (!echterTag(tag) || !istObjekt(e) || !istObjekt(stufe) || fensterMinuten(e.beginn, e.ende) <= 0) return new Map();
  const basis = between("2000-01-01", tag) * TAG_MIN;
  const roh = new Map();
  for (const [a, b, w] of bereitschaftAbschnitte(e, stufe, modus)) {
    for (let k = Math.floor(a / TAG_MIN); k * TAG_MIN < b; k++) {
      const segStart = Math.max(a, k * TAG_MIN);
      const segEnd = Math.min(b, (k + 1) * TAG_MIN);
      const ueber = (segEnd - segStart) + uhrversatz(basis + segStart, basis + segEnd);
      if (ueber > 0) { const t = addTage(tag, k); roh.set(t, (roh.get(t) || 0) + ueber * w); }
    }
  }
  return new Map([...roh].map(([t, x]) => [t, Math.round(x)]));
}

/**
 * Arbeitszeit der Bereitschaft einer Person im Monat „JJJJ-MM“ in Minuten (Anzeige neben dem Ist, unabhängig vom Konto-Modus):
 * Bereitschaft zählt voll, Rufbereitschaft nur die Inanspruchnahme (R2 c, R4 a), nie mit dem Stufenfaktor. Minuten zählen je
 * Kalendertag (Monatsgrenze: ein Fenster über Mitternacht teilt sich auf). Ohne wirkendes Modul 0.
 * @param {any} m @param {string} personId @param {string} ym
 * @param {{ module?: readonly any[], index?: { stufenMap: Map<string, any>, nachPerson: Map<string, { tag: string, eintrag: any }[]> } }} [o]
 * @returns {{ minuten: number, ungeklaert: number, dienste: number }}
 */
export function bereitschaftMonatsMinuten(m, personId, ym, { module, index } = {}) {
  const leer = { minuten: 0, ungeklaert: 0, dienste: 0 };
  const gIndex = gueltigerIndex(index, m);
  if (!m || !modulMetaFuer(m, module, gIndex).aktiv || !istObjekt(m.bereitschaft) || typeof ym !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || !echterTag(`${ym}-01`)) return leer;
  const sMap = gIndex ? gIndex.stufenMap : stufenMapBauen(m.bereitschaftStufen);
  const aus = { ...leer };
  const pidGesucht = String(personId);
  const vorMonat = addTage(`${ym}-01`, -1);
  const verarbeite = (tag, e) => {
    if (tag.slice(0, 7) !== ym && tag !== vorMonat) return;           // nur der Vortag des Monats kann hineinreichen
    if (!echterTag(tag) || !istObjekt(e)) return;
    const stufe = sMap.get(e.stufe);
    if (!stufe) { if (tag.slice(0, 7) === ym) aus.ungeklaert++; return; }   // fehlende Stufe: nicht still 0, gezählt
    let da = false;
    for (const [t, min] of bereitschaftTagesMinuten(tag, e, stufe, "arbeitszeit")) if (t.slice(0, 7) === ym) { aus.minuten += min; da = true; }
    if (da) aus.dienste++;
  };
  if (gIndex) {
    const eintraege = gIndex.nachPerson.get(pidGesucht);
    if (eintraege) for (const { tag, eintrag } of eintraege) verarbeite(tag, eintrag);
  } else {
    for (const [k, e] of Object.entries(m.bereitschaft)) {
      const i = k.lastIndexOf("|");
      if (k.slice(0, i) !== pidGesucht) continue;
      verarbeite(k.slice(i + 1), e);
    }
  }
  return aus;
}

/**
 * Der Konto-Modus des Betriebs (Vorgabe „aus“; ohne wirkendes Modul immer „aus“).
 * @param {any} m
 * @param {{ module?: readonly any[], index?: any }} [o]
 */
export function bereitschaftKontoModus(m, { module, index } = {}) {
  if (!m) return "aus";
  return modulMetaFuer(m, module, index).kontoModus;
}

/**
 * Konto-Wirkung der Bereitschaft: bewertete Minuten je Kalendertag zwischen von und bis (einschließlich) für eine Person,
 * nach dem Modus des Betriebs (oder `modus`). Modus „aus“: leer (das Konto bleibt wie ohne Modul).
 * Ohne explizit gesetztes `modus` prüft die Funktion je Kalendertag die E-3-Grundlage für `kontoModus`; Tage ohne
 * wirksame Grundlage werden nicht angerechnet und in `ohneGrundlage` gezählt.
 * @param {any} m @param {string} personId @param {string} von @param {string} bis
 * @param {{ module?: readonly any[], modus?: string, index?: any }} [o]
 * @returns {{ modus: string, tage: Record<string, number>, ungeklaert: number, ohneGrundlage: number }}
 */
export function bereitschaftKontoTage(m, personId, von, bis, { module, modus, index } = {}) {
  const gIndex = gueltigerIndex(index, m);
  const md = modus !== undefined ? (KONTO_MODI.includes(modus) ? modus : "aus") : bereitschaftKontoModus(m, { module, index: gIndex });
  const pruefeGrundlage = modus === undefined;
  const aus = { modus: md, tage: /** @type {Record<string, number>} */ ({}), ungeklaert: 0, ohneGrundlage: 0 };
  if (!m || md === "aus" || !istObjekt(m.bereitschaft) || !echterTag(von) || !echterTag(bis) || von > bis) return aus;
  const pidGesucht = String(personId);
  const sMap = gIndex ? gIndex.stufenMap : stufenMapBauen(m.bereitschaftStufen);
  const ab = addTage(von, -1);
  const grundlageCache = pruefeGrundlage ? (gIndex && gIndex.mandant === m && gIndex.metaByModule ? modulMetaFuer(m, module, gIndex).grenzeCache : new Map()) : null;
  const grundlageWirksam = (t) => {
    if (!grundlageCache) return true;
    const ck = `kontoModus|${t}`;
    const hit = grundlageCache.get(ck);
    if (hit !== undefined) return hit.zustand === "wirksam";
    const stand = betrieblicheGrenzeStand(m, "bereitschaftsdienst", "kontoModus", t, module);
    grundlageCache.set(ck, stand);
    return stand.zustand === "wirksam";
  };
  const verarbeite = (tag, e) => {
    if (tag < ab || tag > bis || !istObjekt(e) || !echterTag(tag)) return;
    const stufe = sMap.get(e.stufe);
    if (!stufe) { if (tag >= von) aus.ungeklaert++; return; }
    let faktorUngeklaertGezaehlt = false;
    for (const [t, min] of bereitschaftTagesMinuten(tag, e, stufe, /** @type {any} */ (md))) {
      if (t < von || t > bis || !min) continue;
      if (pruefeGrundlage && !grundlageWirksam(t)) {
        aus.ohneGrundlage++;
        continue;
      }
      if (md === "faktor" && gueltigerFaktor(stufe.faktor) === null && !faktorUngeklaertGezaehlt) {
        aus.ungeklaert++;
        faktorUngeklaertGezaehlt = true;
      }
      aus.tage[t] = (aus.tage[t] || 0) + min;
    }
    if (md === "faktor" && gueltigerFaktor(stufe.faktor) === null && !faktorUngeklaertGezaehlt && tag >= von) {
      if (grundlageWirksam(tag)) aus.ungeklaert++;
      else aus.ohneGrundlage++;
    }
  };
  if (gIndex) {
    const eintraege = gIndex.nachPerson.get(pidGesucht);
    if (eintraege) for (const { tag, eintrag } of eintraege) verarbeite(tag, eintrag);
  } else {
    for (const [k, e] of Object.entries(m.bereitschaft)) {
      const i = k.lastIndexOf("|");
      if (k.slice(0, i) !== pidGesucht) continue;
      verarbeite(k.slice(i + 1), e);
    }
  }
  return aus;
}

/**
 * Ruhezeit nach Inanspruchnahme (R4, Mechanik): Beginnt ein regulärer Dienst weniger als `ruhezeitNachEinsatzStunden` nach dem
 * Ende einer Inanspruchnahme (oder währenddessen), ist das ein Hinweis (nie eine Sperre). Der Wert trägt der Betrieb ein; 0 = keine Prüfung.
 * @param {any} m
 * @param {{ module?: readonly any[], personId: string, von: string, bis: string, dienstStart: (tag: string) => string | null, index?: { stufenMap: Map<string, any>, nachPerson: Map<string, { tag: string, eintrag: any }[]> } }} o
 *   dienstStart: Beginn („HH:MM“) des regulären Dienstes der Person am Tag, sonst null.
 * @returns {{ tag: string, text: string }[]} tag: Tag des Dienstbeginns
 */
export function bereitschaftRuheBefunde(m, { module, personId, von, bis, dienstStart, index } = /** @type {any} */ ({})) {
  if (!m || !modulAktiv(m, "bereitschaftsdienst", module) || !istObjekt(m.bereitschaft)) return [];
  if (!echterTag(von) || !echterTag(bis) || von > bis || typeof dienstStart !== "function") return [];
  const ruhe = Number(modulParameter(m, "bereitschaftsdienst", module).ruhezeitNachEinsatzStunden);
  if (!Number.isFinite(ruhe) || !(ruhe > 0)) return [];
  const gIndex = gueltigerIndex(index, m);
  const aus = [];
  const gemeldet = new Set();
  const pidGesucht = String(personId);
  const ab = addTage(von, -2);
  const verarbeite = (tag, e) => {
    if (tag < ab || tag > bis || !istObjekt(e) || !echterTag(tag) || typeof e.beginn !== "string" || !ZEIT.test(e.beginn)) return;
    const bereiche = inanspruchnahmeBereiche(e);
    if (!bereiche.length) return;
    const basis = between("2000-01-01", tag) * TAG_MIN;
    for (const [v, b] of bereiche) {
      const beginn = minuten(e.beginn) + v, ende = minuten(e.beginn) + b;           // Minuten ab Mitternacht des Beginntags
      for (let d = 0; d <= 2; d++) {
        const dt = addTage(tag, d);
        if (dt < von || dt > bis || gemeldet.has(dt)) continue;
        const z = dienstStart(dt);
        if (!z || !ZEIT.test(z)) continue;
        const s = d * TAG_MIN + minuten(z);
        const luecke = (s - ende) + uhrversatz(basis + ende, basis + s);
        if (s >= beginn && luecke < ruhe * 60) {
          gemeldet.add(dt);
          aus.push({ tag: dt, text: luecke < 0 ? `Der Dienst beginnt um ${z} während einer Inanspruchnahme der Bereitschaft (Beginn ${e.beginn}, Tag ${tag}).`
            : `Nur ${Math.round(luecke / 6) / 10} Stunden zwischen dem Ende einer Inanspruchnahme (Bereitschaft vom ${tag}) und dem Dienst um ${z} — betriebliche Vorgabe: ${String(ruhe).replace(".", ",")} Stunden.` });
        }
      }
    }
  };
  if (gIndex) {
    const eintraege = gIndex.nachPerson.get(pidGesucht);
    if (eintraege) for (const { tag, eintrag } of eintraege) verarbeite(tag, eintrag);
  } else {
    for (const [k, e] of Object.entries(m.bereitschaft)) {
      const i = k.lastIndexOf("|");
      if (k.slice(0, i) !== pidGesucht) continue;
      verarbeite(k.slice(i + 1), e);
    }
  }
  return aus.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
}

/**
 * Filterliste der Prüfansicht für die Befundart „bereitschaft“ (Hilfsfunktion; die Ansicht hängt sie nur an): [[art, Beschriftung]] oder [].
 * @param {any} m
 * @param {boolean} [darfAlle]
 * @param {{ module?: readonly any[] }} [o]
 */
export function bereitschaftPruefFilter(m, darfAlle = true, { module } = {}) {
  return darfAlle && m && modulAktiv(m, "bereitschaftsdienst", module) ? [["bereitschaft", "Bereitschaft: Höchstarbeitszeit und Ruhezeit"]] : [];
}

const addTage = (tag, n) => {
  const ck = `${tag}|${n}`;
  const hit = addTageCache.get(ck);
  if (hit !== undefined) return hit;
  return cacheSet(addTageCache, ck, formatTagUtc(tagZuUtcMs(tag) + n * TAG_MS));
};

/* Zwei-Jahres-Fenster um den Prüftag (wie bisher: Abstand höchstens 731 Tage und 12 Stunden, gemessen von Tagesmitte zu Tagesmitte). */
const FENSTER_MS = 731 * TAG_MS + 43200000;
const abstandMs = (tag, heute) => Math.abs(tagZuUtcMs(tag) - tagZuUtcMs(heute));
const tagDes = (k) => k.slice(k.lastIndexOf("|") + 1);
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const abgeschlossenText = (tag) =>
  `Bereitschaft: Der Monat ${monatText(monatVon(tag))} ist abgeschlossen — Bereitschaftsdienste dieses Monats ändern sich erst nach dem Wiederöffnen durch die Leitung. Es wurde nichts gespeichert.`;
const OHNE_PRUEFTAG = "Bereitschaft: ohne Prüftag lässt sich die Änderung nicht prüfen. Es wurde nichts gespeichert.";

/**
 * Bindung der Stufen (M-BD2 b): Kennungen der Stufen, die ein GESPEICHERTER
 * Dienst am oder vor dem Prüftag oder in einem abgeschlossenen Monat trägt.
 * @param {any} altM gespeicherter Betrieb
 * @param {string} heute Prüftag „JJJJ-MM-TT“
 * @returns {Set<string>}
 */
export function gebundeneStufen(altM, heute) {
  const aus = new Set();
  const pruefTagOk = echterTag(heute);
  const alt = istObjekt(altM && altM.bereitschaft) ? altM.bereitschaft : {};
  for (const [k, e] of Object.entries(alt)) {
    const tag = tagDes(k);
    if (!istObjekt(e) || !echterTag(tag)) continue;
    if ((pruefTagOk && tag <= heute) || monatAbgeschlossen(altM, tag)) aus.add(String(e.stufe));   // der heutige Dienst läuft schon
  }
  return aus;
}

/**
 * Schreibweg-Vertrag der Stufen und Einträge (Prüfung, keine Ablage).
 * @param {any} neuM
 * @param {any} [altM] gespeicherter Stand: Mit ihm werden nur neue oder geänderte Einträge gegen Person, Monatsabschluss und
 *   Zwei-Jahres-Fenster geprüft. Monatsabschluss und Bindung der Stufen kommen nur aus ihm, nie aus neuM.
 * @param {{ heute?: string }} [o] heute: Prüftag „JJJJ-MM-TT“ des Aufrufers (Serveruhr, betriebstag).
 * @returns {{ grund?: string }}
 */
export function bereitschaftZusammen(neuM, altM, { heute } = {}) {
  if (!neuM || typeof neuM !== "object") return {};
  const tagOk = echterTag(heute);
  const mitAlt = altM !== undefined && istObjekt(altM);
  if (neuM.bereitschaftStufen !== undefined) {
    if (!Array.isArray(neuM.bereitschaftStufen) || neuM.bereitschaftStufen.length > BEREITSCHAFT_GRENZEN.stufen) return { grund: "Stufen: Liste erwartet, höchstens " + BEREITSCHAFT_GRENZEN.stufen + "." };
    for (const s of neuM.bereitschaftStufen) { const f = pruefeBereitschaftStufe(s, neuM.bereitschaftStufen); if (f) return { grund: f }; }
  }
  /* M-BD2 b: Art und Faktor (auch leer) einer gebundenen Stufe bleiben (die Stufe ist die Tarifversion vergangener Dienste). */
  if (mitAlt) {
    const vorher = Array.isArray(altM.bereitschaftStufen) ? altM.bereitschaftStufen.filter(istObjekt) : [];
    const nachher = Array.isArray(neuM.bereitschaftStufen) ? neuM.bereitschaftStufen : [];
    const geaendert = vorher.filter((s0) => {
      const s1 = nachher.find((x) => istObjekt(x) && x.id === s0.id);
      if (!s1) return false;                          // entfernt: die Einträge prüfen ihre Stufe selbst (Stufe unbekannt)
      const f0 = gueltigerFaktor(s0.faktor);
      const f1 = gueltigerFaktor(s1.faktor);
      return s1.art !== s0.art || f1 !== f0;              // auch ein leerer Faktor einer gebundenen Stufe bleibt leer
    });
    if (geaendert.length) {
      if (!tagOk) return { grund: OHNE_PRUEFTAG };
      const gebunden = gebundeneStufen(altM, /** @type {string} */ (heute));
      const s0 = geaendert.find((s) => gebunden.has(String(s.id)));
      if (s0) return { grund: `Stufe ${String(s0.name || s0.id).slice(0, 30)}: Art und Faktor gelten für vergangene oder abgeschlossene Dienste und sind nicht mehr änderbar. Für eine neue Tariffassung eine neue Stufe anlegen und künftige Dienste ihr zuordnen. Es wurde nichts gespeichert.` };
    }
  }
  const vorherE = mitAlt && istObjekt(altM.bereitschaft) ? altM.bereitschaft : {};
  /* M-BD2 a: Entfernte Einträge abgeschlossener Monate (fehlt das Feld, gilt es als leer). Auch der Ausnahmeweg (Art. 17) erst nach dem Wiederöffnen. */
  if (mitAlt) {
    const neuE = istObjekt(neuM.bereitschaft) ? neuM.bereitschaft : neuM.bereitschaft === undefined ? {} : null;
    if (neuE) {
      for (const k of Object.keys(vorherE)) {
        if (hat(neuE, k)) continue;
        if (monatAbgeschlossen(altM, tagDes(k))) return { grund: abgeschlossenText(tagDes(k)) };
      }
    }
  }
  if (neuM.bereitschaft !== undefined) {
    if (!istObjekt(neuM.bereitschaft)) return { grund: "Bereitschaft: Form „Person|Tag“ erwartet." };
    const keys = Object.keys(neuM.bereitschaft);
    if (keys.length > BEREITSCHAFT_GRENZEN.eintraege) return { grund: `Bereitschaft: höchstens ${BEREITSCHAFT_GRENZEN.eintraege} Einträge.` };
    const stufen = Array.isArray(neuM.bereitschaftStufen) ? neuM.bereitschaftStufen : [];
    const stufenIds = new Set();
    for (const s of stufen) if (istObjekt(s) && idOk(s.id)) stufenIds.add(s.id);
    const stufenHat = (id) => stufenIds.has(id);
    const personenIds = Array.isArray(neuM.personen)
      ? new Set(neuM.personen.filter(istObjekt).map((p) => String(p.id)))
      : null;
    const abschlussCache = mitAlt ? new Map() : null;
    const istAbgeschlossen = (tag) => {
      if (!abschlussCache) return false;
      const ym = tag.slice(0, 7);
      const hit = abschlussCache.get(ym);
      if (hit !== undefined) return hit;
      const v = monatAbgeschlossen(altM, tag);
      abschlussCache.set(ym, v);
      return v;
    };
    for (const k of keys) {
      const i = k.lastIndexOf("|");
      const tag = k.slice(i + 1);
      if (i < 1 || !echterTag(tag)) return { grund: "Bereitschaft: Schlüssel haben die Form „Person|JJJJ-MM-TT“." };
      const f = pruefeBereitschaftEintragIntern(neuM.bereitschaft[k], stufenHat);
      if (f) return { grund: f };
      if (altM !== undefined && hat(vorherE, k) && gleich(vorherE[k], neuM.bereitschaft[k])) continue;
      /* M-BD2 a: neu oder geändert in einem abgeschlossenen Monat (gespeicherter Abschlussstand). */
      if (mitAlt && istAbgeschlossen(tag)) return { grund: abgeschlossenText(tag) };
      if (personenIds && !personenIds.has(k.slice(0, i))) return { grund: "Bereitschaft: die Person gehört nicht zum Betrieb." };
      if (!tagOk) return { grund: OHNE_PRUEFTAG };
      if (abstandMs(tag, /** @type {string} */ (heute)) > FENSTER_MS)
        return { grund: "Bereitschaft: der Tag liegt mehr als zwei Jahre von heute entfernt." };
    }
  }
  if (Array.isArray(neuM.personen)) {
    const altPersonMap = new Map();
    if (mitAlt && Array.isArray(altM.personen)) {
      for (const p0 of altM.personen) if (istObjekt(p0) && p0.id !== undefined) altPersonMap.set(String(p0.id), p0);
    }
    for (const p of neuM.personen) {
      if (!istObjekt(p) || !hat(p, "bereitschaftOptOut") || p.bereitschaftOptOut === undefined || p.bereitschaftOptOut === null) continue;
      if (mitAlt && p.id !== undefined) {
        const p0 = altPersonMap.get(String(p.id));
        if (p0 && hat(p0, "bereitschaftOptOut") && gleich(p0.bereitschaftOptOut, p.bereitschaftOptOut)) continue;
      }
      const f = pruefeBereitschaftOptOut(p.bereitschaftOptOut);
      if (f) return { grund: f };
    }
  }
  return {};
}
