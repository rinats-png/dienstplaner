/* ==========================================================================
   IST-DATEN UND ROLLENSCHUTZ

   Die tatsächlich erfassten Arbeitszeiten (m.erfassung) erhält nicht jede
   Rolle: Beschäftigte nur die eigenen, der Betriebsrat keine
   (server/lib/rechte.mjs, bestandFuerRolle). Der Server vermerkt das in der
   Antwort als `m.sichtIstDaten`:

     { umfang: "eigene", person: <id> }   Beschäftigte
     { umfang: "keine" }                  Betriebsrat
     { umfang: "personen", personen: [] } Schichtverantwortung: sie selbst und
                                          der eigene Bereich; dazu zeitraeume:
                                          { id: [{von, bis}] } für Personen,
                                          die nur an diesen Tagen zum
                                          Bereich gehörten (WP-43)
     (fehlt)                              alle Ist-Daten vorhanden

   Fehlt eine Erfassung, rechnet die Anwendung sonst mit der geplanten Zeit —
   für die Leitung richtig, denn dort heißt „keine Erfassung" wirklich
   „nicht erfasst". Wo die Erfassung nur aus Datenschutzgründen fehlt, wäre
   derselbe Rückfall falsch: Er zeigte die Planzeit als tatsächliche
   Arbeitszeit. Für diese Personen ist die Ist-Zeit deshalb „nicht
   verfügbar", nicht „gleich dem Plan".

   Reine Planinformation (Dienstplan, Ruhezeit nach Plan, Besetzung) bleibt
   davon unberührt.
   ========================================================================== */
import { dauerAm } from "./regelwerk.mjs";
import { pauseZuLang } from "./zeitregeln.mjs";
import { istPrueffall } from "./pruefstand.mjs";
import { geplanterDienst } from "./zeiterfassung.mjs";

export const ISTDATEN_TEXT = "Ist-Arbeitszeit für diese Rolle nicht personenbezogen verfügbar.";

/**
 * Sind die Ist-Daten dieser Person in diesem Bestand zugänglich — an einem
 * Tag `d` oder, ohne Tag, für Auswertungen über Zeiträume (Konten, Monate,
 * Ausgleichszeitraum)?
 *
 * Tagesgenau (WP-43): Für eine Person, die zeitweise einer anderen Einheit
 * angehörte, nennt der Server in `sichtIstDaten.zeitraeume[id]` die Tage, an
 * denen die Schichtverantwortung ihre Erfassung bekommt. An allen anderen
 * Tagen fehlt sie aus Datenschutzgründen — dort „nicht verfügbar", nie die
 * Planzeit.
 *
 * `d` ist ein Tag („JJJJ-MM-TT") oder ein Zeitraum `{von, bis}` — den
 * übergeben die Auswertungen (Monat, Jahr, Kontozeitraum, Ausgleich). Ein
 * Zeitraum ist verfügbar, wenn er vollständig in den zugänglichen Tagen
 * liegt; eine alte oder künftige Versetzung außerhalb des Zeitraums stört
 * also nicht (WP-43, Nachtrag N1). Ohne Tag und ohne Zeitraum gilt eine
 * solche Person als nicht verfügbar (fail-closed).
 */
const FROZEN_SICHT_CACHE = new WeakMap();
function inSichtPersonen(liste, pid) {
  if (liste.length === 0) return false;
  /* Nur echt eingefrorene Arrays (Object.isFrozen) dürfen in den WeakMap-Set-Cache:
     String-Elemente sind unveränderlich, Innenindex-Mutationen ausgeschlossen. */
  if (liste.length >= 8 && Object.isFrozen(liste)) {
    let set = FROZEN_SICHT_CACHE.get(liste);
    if (!set) {
      set = new Set(liste);
      FROZEN_SICHT_CACHE.set(liste, set);
    }
    return set.has(pid);
  }
  return liste.includes(pid);
}

export function istVerfuegbar(m, p, d) {
  const s = m && m.sichtIstDaten;
  if (!s) return true;
  if (s.umfang === "eigene") return !!p && s.person !== null && s.person !== undefined
    && String(p.id) === String(s.person);
  if (s.umfang === "personen") {
    if (!p || !Array.isArray(s.personen) || !inSichtPersonen(s.personen, String(p.id))) return false;
    const z = s.zeitraeume && typeof s.zeitraeume === "object" ? s.zeitraeume[String(p.id)] : undefined;
    if (z === undefined) return true;
    if (!Array.isArray(z)) return false;
    if (typeof d === "string") return TAG.test(d) && abgedeckt(z, d, d);
    if (d && typeof d === "object" && TAG.test(String(d.von)) && TAG.test(String(d.bis)) && d.von <= d.bis)
      return abgedeckt(z, d.von, d.bis);
    return false;
  }
  return false;
}

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const naechsterTag = (t) => new Date(Date.parse(`${t}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
/** Liegt [von, bis] lückenlos in den Abschnitten z? */
function abgedeckt(z, von, bis) {
  const abschnitte = z.filter((x) => x && TAG.test(String(x.von)) && TAG.test(String(x.bis)) && x.von <= x.bis)
    .sort((a, b) => a.von.localeCompare(b.von));
  let ab = von;
  for (const x of abschnitte) {
    if (x.von > ab) return false;                       // Lücke vor diesem Abschnitt
    if (x.bis >= ab) {
      if (x.bis >= bis) return true;
      ab = naechsterTag(x.bis);
    }
  }
  return false;
}

const TAGE_IM_MONAT = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const letzterTag = (j, mo) => {
  if (!Number.isInteger(j) || !Number.isInteger(mo) || mo < 1 || mo > 12) {
    return new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10);
  }
  const schalt = mo === 2 && ((j % 4 === 0 && j % 100 !== 0) || j % 400 === 0);
  const tage = TAGE_IM_MONAT[mo] + (schalt ? 1 : 0);
  return `${String(j).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(tage).padStart(2, "0")}`;
};
const ZEITRAUM_MONAT_SPEICHER = new Map();
/** Der Zeitraum eines Monats „JJJJ-MM". */
export function zeitraumMonat(ym) {
  const key = String(ym);
  const hit = ZEITRAUM_MONAT_SPEICHER.get(key);
  if (hit) return { von: hit.von, bis: hit.bis };
  const [j, mo] = key.split("-").map(Number);
  const wert = { von: `${key}-01`, bis: letzterTag(j, mo) };
  if (ZEITRAUM_MONAT_SPEICHER.size > 4000) ZEITRAUM_MONAT_SPEICHER.clear();
  ZEITRAUM_MONAT_SPEICHER.set(key, wert);
  return { von: wert.von, bis: wert.bis };
}
/** Vom 1. Januar bis zum Ende des Monats „JJJJ-MM" (Stundenkonto des Jahres). */
export function zeitraumBisMonat(ym) {
  return { von: `${String(ym).slice(0, 4)}-01-01`, bis: zeitraumMonat(ym).bis };
}
/** Ein Kalenderjahr. */
export function zeitraumJahr(jahr) {
  return { von: `${jahr}-01-01`, bis: `${jahr}-12-31` };
}

/**
 * Eine Erfassung, die die Stempeluhr zur Prüfung durch die Leitung gestellt hat:
 * ein langer Dienst (LANGER_DIENST, WP-17), ein ungeplanter Dienst (WP-13) oder ein
 * Offline-Stempel, der spät einging oder dessen Geräteuhr abwich (OFFLINE_PRUEFEN, WP-07).
 */
export const zurPruefung = (e) => !!e && e.bestaetigt === false
  && ((typeof e.grund === "string" && (e.grund.startsWith("LANGER_DIENST") || e.grund.startsWith("OFFLINE_PRUEFEN")
    || e.grund.startsWith("DAUER_NULL") || e.grund.startsWith("ZEITUMSTELLUNG") || e.grund.startsWith("PAUSE_ZU_LANG")
    || e.grund.startsWith("GETEILT_PRUEFEN")))
    || e.ungeplant === true);

/** Ein Dienst, der gestempelt wurde, ohne dass an diesem Tag einer geplant war (WP-13). */
export const istUngeplant = (e) => !!e && e.ungeplant === true;

const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Name des gestempelten Dienstes ohne Plan — in Listen und Auswertungen. */
export const UNGEPLANT_NAME = "Ungeplanter Dienst";

/**
 * Der Dienst eines Tages, an dem nichts geplant war, die Person aber gestempelt
 * hat und die Leitung die Ist-Zeit bestätigt hat (WP-13): eine Dienstart mit
 * genau den gestempelten Zeiten, ohne Pause, ohne Zuschlagsvorgabe. So zählt
 * der Tag in Konto, Zuschlägen und Lohnausgabe mit der Ist-Dauer — nie mit
 * einer Planzeit, die es nicht gibt. Unbestätigte Fälle (zur Prüfung) zählen
 * nicht; sie stehen im Hinweis (pruefHinweis). Ohne Zugang zu den Ist-Daten null.
 * Der Aufrufer prüft, dass an dem Tag kein Dienst geplant und keine Abwesenheit ist.
 * @returns {null | {id: string, name: string, kurz: string, start: string, ende: string, pause: number, ungeplant: true}}
 */
export function ungeplanterDienst(m, p, d) {
  if (!m || !p || !istVerfuegbar(m, p, d)) return null;
  const e = m.erfassung ? m.erfassung[`${p.id}|${d}`] : null;
  /* Nur, was der Server als ungeplant gestempelt hat (`ungeplant`) und die
     Leitung bestätigt hat — nicht jede alte Erfassung an einem freien Tag
     (etwa nach einem Tausch). Die Marke setzt nur der Server. */
  if (!e || e.ungeplant !== true || e.bestaetigt !== true || !UHR.test(String(e.start)) || !UHR.test(String(e.ende))) return null;
  /* Die Pause trägt die Leitung bei der Bestätigung ein (WP-14, C4); ohne Angabe 0. */
  const pause = Number.isFinite(Number(e.pause)) && e.pause !== null ? Number(e.pause) : 0;
  return { id: "_ungeplant", name: UNGEPLANT_NAME, kurz: "U", start: e.start, ende: e.ende, pause, ungeplant: true };
}

/**
 * Stempel-Erfassungen eines Monats, die die Leitung noch prüfen muss.
 * @returns {Array<{personId: string, datum: string, erfassung: object}>}
 */
export function erfassungenZurPruefung(m, ym) {
  return erfassungenImMonat(m, ym, zurPruefung);
}

const vergleichDatum = (a, b) => (a.datum === b.datum ? 0
  : (TAG.test(a.datum) && TAG.test(b.datum) ? (a.datum < b.datum ? -1 : 1) : a.datum.localeCompare(b.datum)));

function erfassungenImMonat(m, ym, trifft, personId) {
  const erf = m && m.erfassung;
  if (!erf || typeof erf !== "object") return [];
  const ymStr = String(ym);
  const ymLen = ymStr.length;
  const filterPid = personId === undefined || personId === null ? null : String(personId);
  const out = [];
  for (const k in erf) {
    if (!Object.prototype.hasOwnProperty.call(erf, k)) continue;
    const sep = k.indexOf("|");
    if (sep < 0) continue;
    const sep2 = k.indexOf("|", sep + 1);
    const ende = sep2 < 0 ? k.length : sep2;
    const datumLen = ende - (sep + 1);
    if (datumLen <= 0 || ymLen > datumLen || !k.startsWith(ymStr, sep + 1)) continue;
    if (filterPid !== null && (sep !== filterPid.length || !k.startsWith(filterPid, 0))) continue;
    const e = erf[k];
    if (!trifft(e)) continue;
    out.push({ personId: k.slice(0, sep), datum: k.slice(sep + 1, ende), erfassung: e });
  }
  return out.sort(vergleichDatum);
}

/** Kennzeichnung eines Tages, dessen Ist-Zeit noch geprüft werden muss (WP-17, W1). */
export const ZUR_PRUEFUNG_TEXT = "zur Prüfung, Planzeit vorläufig";
/** … und eines ungeplanten Dienstes, der noch nicht bestätigt und deshalb noch nicht gezählt ist (WP-13). */
export const UNGEPLANT_PRUEFUNG_TEXT = "ungeplant, zur Prüfung, noch nicht gezählt";
/** … und eines Prüffalls an einem Tag, für den kein Dienst geplant ist: Dort zählt keine Planzeit. */
export const PRUEFUNG_OHNE_PLAN_TEXT = "zur Prüfung, keine Planzeit an diesem Tag";
/** Kennzeichnung eines bestätigten ungeplanten Dienstes. */
export const UNGEPLANT_TEXT = "ungeplant";
/** Der Grund im Korrekturereignis, wenn die Leitung einen Prüffall bestätigt (WP-13, C2). */
export const bestaetigungsGrund = (e) => (istUngeplant(e)
  ? "Ungeplanter Dienst geprüft und bestätigt"
  : e && typeof e.grund === "string" && e.grund.startsWith("OFFLINE_PRUEFEN")
    ? "Offline-Stempel geprüft und bestätigt"
    : e && typeof e.grund === "string" && e.grund.startsWith("ZEITUMSTELLUNG")
      ? "Dienst in der Nacht der Zeitumstellung geprüft und bestätigt"
      : e && typeof e.grund === "string" && e.grund.startsWith("PAUSE_ZU_LANG")
        ? "Dienst mit zu langer Pause geprüft und bestätigt"
        : e && typeof e.grund === "string" && e.grund.startsWith("GETEILT_PRUEFEN")
          ? "Zweites Stempelpaar des geteilten Dienstes geprüft und bestätigt" : "Langer Dienst geprüft und bestätigt");

/** Text zu einem bestätigten ungeplanten Dienst an einem Tag mit Abwesenheit (C1): er zählt dort nicht. */
export const UNGEPLANT_ABWESEND_TEXT = "zählt wegen der Abwesenheit an diesem Tag nicht im Stundenkonto";

/** WP-14c-Nachbesserung: Kennzeichnung einer BESTÄTIGTEN Ist-Zeit, deren Pause die Anwesenheit erreicht (istZeitFuer:
    pauseUeberAnwesenheit) — sie zählt 0 h, die Leitung prüft und berichtigt sie über die Korrektur. */
export const PAUSE_ANWESENHEIT_TEXT = "Pause so lang wie die Anwesenheit oder länger, zählt 0 h, zur Prüfung";

/** Der Kennzeichnungstext eines Prüffalls (art aus pruefHinweis: "lang" | "ungeplant"; ohnePlan: siehe ohnePlanTag). */
export const pruefFallText = (art, ohnePlan) => (art === "ungeplant" ? UNGEPLANT_PRUEFUNG_TEXT
  : ohnePlan ? PRUEFUNG_OHNE_PLAN_TEXT : ZUR_PRUEFUNG_TEXT);

function bauePersonIndex(list) {
  const map = new Map();
  if (!Array.isArray(list)) return map;
  for (let i = 0; i < list.length; i += 1) {
    const x = list[i];
    if (!x) continue;
    const xk = String(x.id);
    if (!map.has(xk)) map.set(xk, x);
  }
  return map;
}

/** Ist für die Person an diesem Tag kein Dienst geplant? Ohne die Person im Bestand keine Aussage (false). */
export function ohnePlanTag(m, pid, datum, personIndex = null) {
  const key = String(pid);
  const p = personIndex
    ? personIndex.get(key)
    : ((m && Array.isArray(m.personen)) ? m.personen.find((x) => x && String(x.id) === key) : undefined);
  return !!p && !geplanterDienst(m, p, datum);
}

/* Ein DAUER_NULL-Prüffall aus der Zeit vor der Marke (WP-14b, M3): Der Stempel trägt UNGEPLANTER_DIENST — dann
   gibt es keine Planzeit, die vorläufig zählen könnte; er ist „ungeplant“, nicht „Planzeit vorläufig“. */
const ohnePlanDauerNull = (m, pid, datum, e) => !!e && typeof e.grund === "string" && e.grund.startsWith("DAUER_NULL")
  && (() => { const s = m && m.einstempeln ? m.einstempeln[`${pid}|${datum}`] : null;
    return !!s && Array.isArray(s.markierungen) && s.markierungen.includes("UNGEPLANTER_DIENST"); })();

const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September",
  "Oktober", "November", "Dezember"];

const monatLabel = (ym) => {
  const [j, mo] = String(ym).split("-");
  return `${MONATE[Number(mo) - 1] || mo} ${j}`;
};

/**
 * Der Hinweis für Lohnausgabe und Stundenkonto, solange im Monat Ist-Zeiten
 * zur Prüfung offen sind — dort zählt sonst still die Planzeit (WP-17, W1).
 * P8: dieselben Prüffälle wie beim Monatsabschluss (istPrueffall), also auch ein Eintrag ohne `bestaetigt`, den die
 * Stempelbefunde (erfassungenZurPruefung) nicht zum Bestätigen anbieten — vorher sperrte er den Abschluss, der Export schwieg.
 * Mit `personId` nur die Fälle dieser Person. Ohne offene Fälle null.
 * @returns {null | {anzahl: number, monat: string, faelle: Array<{personId: string, datum: string, art: string, ohnePlan?: boolean}>, lang: number, ungeplant: number, text: string}}
 */
export function pruefHinweis(m, ym, personId) {
  const roh = erfassungenImMonat(m, ym, (e) => zurPruefung(e) || istPrueffall(e), personId);
  if (!roh.length) return null;
  /* Pro-Aufruf-lokaler Personenindex (kein globaler Cache): vermeidet O(K×N) bei vielen Prüffällen ohne Stale-Read-Risiko. */
  const personIndex = roh.length >= 2 ? bauePersonIndex(m && m.personen) : null;
  const faelle = roh.map(({ personId: pid, datum, erfassung }) => {
    const art = istUngeplant(erfassung) || ohnePlanDauerNull(m, pid, datum, erfassung) ? "ungeplant" : "lang";
    return { personId: pid, datum, art, ...(art === "lang" && ohnePlanTag(m, pid, datum, personIndex) ? { ohnePlan: true } : {}) };
  });
  const monat = monatLabel(ym);
  const n = faelle.length;
  const lang = faelle.filter((f) => f.art === "lang").length, ungeplant = n - lang;
  const teile = [];
  const ohnePlan = faelle.filter((f) => f.ohnePlan).length, mitPlan = lang - ohnePlan;
  const istZeiten = (x) => (x === 1 ? "1 Ist-Zeit" : `${x} Ist-Zeiten`);
  if (mitPlan) teile.push(`${istZeiten(mitPlan)} im ${monat} zur Prüfung: Bis zur Bestätigung zählen dort `
    + "im Stundenkonto und in der Lohnausgabe vorläufig die Planzeiten.");
  if (ohnePlan) teile.push(`${istZeiten(ohnePlan)} im ${monat} zur Prüfung an ${ohnePlan === 1 ? "einem Tag" : "Tagen"} ohne geplanten Dienst: `
    + "Dort gibt es keine Planzeit, die vorläufig zählen könnte.");
  if (ungeplant) teile.push(`${ungeplant === 1 ? "1 ungeplanter Dienst" : `${ungeplant} ungeplante Dienste`} im ${monat} zur Prüfung: `
    + "Bis zur Bestätigung durch die Leitung zählen sie nicht im Stundenkonto und nicht in der Lohnausgabe (es gibt keine Planzeit).");
  return { anzahl: n, monat, faelle, lang, ungeplant, text: teile.join(" ") };
}

/**
 * Vormonate (bis zu `monate` vor ym, ym selbst nicht), in denen noch Ist-Zeiten
 * zur Prüfung offen sind — für den Hinweis im Zwölf-Monats-Verlauf (Nachprüfung
 * WP-17, A2). Mit `personId` nur die Fälle dieser Person.
 * @returns {Array<{ym: string, anzahl: number, monat: string}>}  älteste zuerst
 */
export function vormonateMitPruefung(m, ym, personId, monate = 12) {
  const [j, mo] = String(ym).split("-").map(Number);
  const keys = [];
  let alleSieben = true;
  for (let i = monate; i >= 1; i--) {
    const d = new Date(Date.UTC(j, mo - 1 - i, 1));
    const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    keys.push(k);
    if (k.length !== 7) alleSieben = false;
  }
  if (!keys.length) return [];
  if (!alleSieben) {
    const out = [];
    for (const k of keys) {
      const h = pruefHinweis(m, k, personId);
      if (h) out.push({ ym: k, anzahl: h.anzahl, monat: h.monat });
    }
    return out;
  }
  const erf = m && m.erfassung;
  if (!erf || typeof erf !== "object") return [];
  const zaehler = new Map();
  for (const k of keys) zaehler.set(k, 0);
  const filterPid = personId === undefined || personId === null ? null : String(personId);
  for (const key in erf) {
    if (!Object.prototype.hasOwnProperty.call(erf, key)) continue;
    const sep = key.indexOf("|");
    if (sep < 0) continue;
    const sep2 = key.indexOf("|", sep + 1);
    const ende = sep2 < 0 ? key.length : sep2;
    if (ende - (sep + 1) < 7) continue;
    if (filterPid !== null && (sep !== filterPid.length || !key.startsWith(filterPid, 0))) continue;
    const kYm = key.slice(sep + 1, sep + 8);
    const c = zaehler.get(kYm);
    if (c === undefined) continue;
    const e = erf[key];
    if (zurPruefung(e) || istPrueffall(e)) zaehler.set(kYm, c + 1);
  }
  const out = [];
  for (const k of keys) {
    const n = zaehler.get(k);
    if (n > 0) out.push({ ym: k, anzahl: n, monat: monatLabel(k) });
  }
  return out;
}

/**
 * Die Rückfrage vor einem Lohn-Export (Lohnausgabe-CSV, Zuschläge-CSV), solange
 * im Monat Ist-Zeiten zur Prüfung offen sind; sonst null.
 */
export function exportWarnung(m, ym) {
  const h = pruefHinweis(m, ym);
  if (!h) return null;
  return [h.text, `Betroffen: ${h.faelle.map((f) => `${f.datum} (${pruefFallText(f.art, f.ohnePlan)})`).join(", ")}.`, "Trotzdem jetzt ausgeben?"].join("\n\n");
}

/**
 * Tatsächliche Dauer eines Dienstes: erfasste Zeit schlägt die geplante.
 * Ohne Zugang zu den Ist-Daten: std null und nichtVerfuegbar — nie die Planzeit.
 * @returns {{ std: any, erfasst: boolean, abweichung: number, nichtVerfuegbar?: boolean, zurPruefung?: boolean, pauseUeberAnwesenheit?: boolean }}
 */
export function istZeitFuer(m, p, d, da) {
  if (!istVerfuegbar(m, p, d)) return { std: null, erfasst: false, abweichung: 0, nichtVerfuegbar: true };
  /* dauerAm statt dauer: In den beiden Nächten der Zeitumstellung dauert
     ein Nachtdienst sieben oder neun Stunden, nicht acht. */
  const e = m.erfassung ? m.erfassung[`${p.id}|${d}`] : null;
  /* Ein gestempelter langer Dienst, den die Leitung noch nicht bestätigt hat
     (WP-17, LANGER_DIENST): Bis zur Bestätigung zählt die Planzeit — aber
     nicht still: `zurPruefung` lässt Konto und Auswertung darauf hinweisen. */
  if (e && !e.bestaetigt && zurPruefung(e)) return { std: dauerAm(d, da), erfasst: false, abweichung: 0, zurPruefung: true };
  if (!e || !e.bestaetigt) return { std: dauerAm(d, da), erfasst: false, abweichung: 0 };
  /* Eine bei der Korrektur genannte Pause (WP-14) gilt vor der der Dienstart. Geteilter Dienst (W56 D-2): beide Abschnitte. */
  const gleichDa = istGleichDa(e, da);
  const roh = gleichDa ? da : istZeiten(e, da);
  /* Nie negativ (WP-14b, M2): Altdaten mit einer Pause über der wirklichen Anwesenheit (Frühjahrsnacht)
     zählen 0 — eine negative Ist-Zeit zöge Konto, Zuschläge und Lohn ins Minus. */
  const planStd = dauerAm(d, da);
  const std = gleichDa ? Math.max(0, planStd) : Math.max(0, dauerAm(d, roh));
  /* WP-14c (F2): Eine Pause, die die Anwesenheit erreicht oder übersteigt (Altdaten), bleibt bei 0 h — aber nicht
     still: Sie ist ein Prüffall (`zurPruefung`), Konto und Auswertung weisen darauf hin. Dieselbe Grenze (>=) wie
     beim Stempeln und bei der Korrektur (pauseZuLang, mit der wirklichen Anwesenheit am Tag) — M-14c-1: vorher nur
     bei negativem Ist, Pause = Anwesenheit zählte still 0 h. Nur Kennzeichnung: Stunden und Daten bleiben. */
  const pauseErreicht = std <= 0 || pauseZuLang(roh.start, roh.ende, roh.pause, d, roh.zweiterAbschnitt);
  return { std, erfasst: true, abweichung: Math.round((std - planStd) * 100) / 100,
    ...(pauseErreicht ? { zurPruefung: true, pauseUeberAnwesenheit: true } : {}) };
}

export function istGleichDa(e, da) {
  return (!e.start || e.start === da.start) && (!e.ende || e.ende === da.ende)
    && (e.pause === undefined || e.pause === null || (typeof e.pause === "string" && e.pause.trim() === "") || !Number.isFinite(Number(e.pause)) || Number(e.pause) === (da.pause || 0))
    && !(e.zweiterAbschnitt && typeof e.zweiterAbschnitt === "object")
    && !(da && da.zweiterAbschnitt);
}

/** Nur die Ist-Stunden eines Dienstes (ohne Pause-/Abweichungsprüfung; exakt `istZeitFuer(m, p, d, da).std`). */
export function istStundenFuer(m, p, d, da) {
  if (!istVerfuegbar(m, p, d)) return null;
  const e = m.erfassung ? m.erfassung[`${p.id}|${d}`] : null;
  if (!e || !e.bestaetigt) return dauerAm(d, da);
  if (istGleichDa(e, da)) return Math.max(0, dauerAm(d, da));
  return Math.max(0, dauerAm(d, istZeiten(e, da)));
}

/**
 * Die Zeiten, gegen die Pause und Tagesgrenze geprüft werden: bestätigte
 * Erfassung, sonst der Plan. Ohne Zugang zu den Ist-Daten null — die Prüfung
 * ist dann nicht bewertbar.
 */
export function pruefZeitFuer(m, p, d, da) {
  if (!istVerfuegbar(m, p, d)) return null;
  const e = m.erfassung ? m.erfassung[`${p.id}|${d}`] : null;
  /* Eine erfasste Pause (Stempeln, Korrektur, Selbstauskunft; WP-14/WP-16) gilt vor der der Dienstart —
     dieselbe Regel wie istZeitFuer. */
  return e && e.bestaetigt ? istZeiten(e, da) : da;
}

/**
 * Die Zeiten einer bestätigten Ist-Zeit (Beginn, Ende, Pause; eine erfasste Pause gilt vor der der Dienstart).
 * Geteilter Dienst (W56 D-2 / E6-8): Ein zweites Stempelpaar steht als `zweiterAbschnitt` an der Ist-Zeit und zählt;
 * „wie geplant“ (Beginn und Ende leer) übernimmt den zweiten Abschnitt der Dienstart — vorher zählte dann nur der
 * erste. Ein einziges gestempeltes Paar bleibt, was gestempelt wurde.
 */
function istZeiten(e, da) {
  const roh = { start: e.start || da.start, ende: e.ende || da.ende,
    pause: e.pause !== undefined && e.pause !== null && (typeof e.pause !== "string" || e.pause.trim() !== "") && Number.isFinite(Number(e.pause)) ? Number(e.pause) : (da.pause || 0) };
  if (e.zweiterAbschnitt && typeof e.zweiterAbschnitt === "object") roh.zweiterAbschnitt = { start: e.zweiterAbschnitt.start, ende: e.zweiterAbschnitt.ende };
  else if (!e.start && !e.ende && da.zweiterAbschnitt) roh.zweiterAbschnitt = da.zweiterAbschnitt;
  return roh;
}

/** Leeres Ergebnis von istStunden für Personen ohne zugängliche Ist-Daten. */
export const IST_NICHT_VERFUEGBAR = Object.freeze({
  geleistet: null, gutgeschrieben: null, gesamt: null, nacht: null,
  dienste: null, naechte: null, erfasst: null, nichtVerfuegbar: true,
});

/** Anzeige einer Stundenzahl, die fehlen darf: null → „–" statt „0". */
export const stundenText = (wert, format) => (wert === null || wert === undefined ? "–" : format(wert));

/* --------------------------------------------------------------------------
   WP-14c (F5, F7): gemessene Dauer und „überholter“ Antrag — eine Rechnung für Server und Oberfläche.
   -------------------------------------------------------------------------- */

/**
 * Die gemessene Dauer eines Stempels in Minuten: Zeit zwischen den eindeutigen Zeitpunkten (startAm, endeAm).
 * null, wenn einer fehlt oder das Ende vor dem Beginn liegt.
 * @param {any} stempel  Eintrag aus m.einstempeln
 * @returns {number|null}
 */
export function gemesseneDauerMin(stempel) {
  if (!stempel || typeof stempel !== "object") return null;
  const a = Date.parse(String(stempel.startAm)), b = Date.parse(String(stempel.endeAm));
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.round((b - a) / 60000);
}

/** „7:32 h“ — für die Stempelbefunde. */
export function dauerMinText(min) {
  if (!Number.isFinite(min) || min === null) return "";
  return `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")} h`;
}

/** Der vergleichbare Teil einer Ist-Zeit (WP-14b M5): Beginn, Ende, bestätigt, Pause — "null" ohne Ist-Zeit. */
export const istStand = (e) => (e && typeof e === "object" && !Array.isArray(e)
  ? JSON.stringify([e.start || null, e.ende || null, !!e.bestaetigt, e.pause !== undefined && e.pause !== null ? Number(e.pause) : null])
  : "null");

/**
 * Ist ein Korrekturantrag überholt? Die Ist-Zeit hat sich seit dem Antrag geändert (direkte Korrektur,
 * nachgereichtes Ende) — die Genehmigung würde diese Änderung überschreiben und der Server weist sie ab (409).
 * @param {any} antrag
 * @param {any} aktuelleErfassung  m.erfassung[Person|Tag]
 */
export const antragUeberholt = (antrag, aktuelleErfassung) => !!antrag && antrag.status === "offen"
  && istStand(antrag.ist) !== istStand(aktuelleErfassung);

/**
 * Prüffälle, die sich nicht „wie gestempelt“ bestätigen lassen — die Leitung trägt die Zeiten über die Korrektur ein
 * (Dauer 0, Zeitumstellung, Pause so lang wie die Anwesenheit).
 */
export const nurKorrekturGrund = (grund) => /^(DAUER_NULL|ZEITUMSTELLUNG|PAUSE_ZU_LANG)/.test(String(grund || ""));
