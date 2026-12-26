/* ==========================================================================
   BERICHTIGUNG NACH ART. 16 DSGVO ALS NACHTRAG (W81 F9, Betreiberentscheidung 04.12.2026 15:00 F9)

   Dunkel hinter CENTRIC_BERICHTIGUNG_NACHTRAG (nur genau `true`, server/lib/schalter.mjs). Ohne Schalter gilt
   unverändert der Ausnahmeweg (modulschreibwege.mjs), der den Wert überschreibt und den Vorgang ohne Werte
   protokolliert.

   Mit Schalter berichtigt die Leitung die Daten eines AUSGESCHALTETEN Moduls (nur lesbar, G3) nicht mehr durch
   Überschreiben, sondern durch einen Nachtrag im Betriebsfeld `modulBerichtigungen`:
     { id, modul, feld, schluessel, wert, grund: "art16", aktenzeichen, am, von, nachAbschluss?, monat? }
   - Das Original im Datenfeld bleibt byte-gleich (Nachweis). Der Nachtrag wirkt beim LESEN: Anzeigen, Exporte der
     Oberfläche, Auskunft und Selbstauskunft, Modulberichte sehen den berichtigten Wert (berichtigungenWirken; der
     Server wendet ihn in bestandFuerRolle an). Die Vollausgabe (Sicherung) bleibt roh — sie ist der Rückweg.
   - Die Leitung sieht beides: berichtigungenSicht (Original und Berichtigung, „berichtigt am … (Art. 16)“).
   - Die Auskunft enthält Original und Berichtigung der Person (berichtigungenZurPerson).
   - Abgeschlossener Monat: nur Nachtrag mit Vermerk `nachAbschluss`, keine Neuberechnung des Abschlusses.
   - Das Modul bleibt aus; der Nachtrag ist nur für ausgeschaltete Module zulässig (keine Reaktivierung).
   - Modulprotokoll ohne Schlüssel und ohne Werte (Art, Modul, Feld, Anzahl, Grund, Aktenzeichen, Wann/Wer).
   - Schreiben nur über POST /api/modul-berichtigung (Leitung, zweiter Faktor mit frischem Code; daten.mjs). Über
     PUT /api/bestand ist das Feld wirkungslos: es kommt immer aus dem gespeicherten Stand (berichtigungAusGespeichert).

   W86 (Opus-Befund 1): Jeder Nachtrag trägt den Prüfwert des Originals zur Zeit des Nachtrags (`originalPruef`, kein Wert).
   Er WIRKT nur, solange der gespeicherte Wert noch dieses Original ist und er nicht als überholt vermerkt ist; sonst ist er
   „überholt“ — in Sicht und Auskunft gekennzeichnet, ohne Wirkung, und nichts wird still zurückgesetzt (etwa nachdem das
   Modul wieder eingeschaltet und der Datensatz gewöhnlich geändert wurde). Ohne Prüfwert (Altbestand): überholt (fail-closed).
   Die Fachprüfung rechnet mit demselben Wert wie die Anzeige (branchenbefunde.mjs wendet wirkende Nachträge an).

   Rein: keine Ablage, keine Uhr, keine Umgebung (der Schalter kommt als Angabe).
   ========================================================================== */
import { BRANCHENMODULE, modulVon, modulNurLesen, AKTENZEICHEN_MUSTER } from "./branchenmodule.mjs";
import { monatAbgeschlossen } from "./monatsabschluss-stand.mjs";   // W93: Blattmodul, kein Zyklus über aufbewahrung
import { postenZusammen } from "./modul-posten.mjs";

export const BERICHTIGUNG_FELD = "modulBerichtigungen";
/** Art des Eintrags im Modulprotokoll (ohne Schlüssel, ohne Werte). */
export const BERICHTIGUNG_PROTOKOLL_ART = "moduldaten-berichtigung-nachtrag";
/** Höchstzahl der Nachträge je Betrieb. */
export const BERICHTIGUNG_GRENZE = 5000;
export const BERICHTIGUNG_GRUND = "art16";
/** Die Angaben der Anfrage (ohne mandantId und zweifaktor, die der Weg selbst liest). */
export const BERICHTIGUNG_ANGABEN = Object.freeze(["modul", "feld", "schluessel", "wert", "grund", "aktenzeichen"]);
export const ZWEITER_FAKTOR_EINRICHTEN = "Für die Berichtigung nach Art. 16 DSGVO braucht die Leitung einen eingerichteten zweiten Faktor. "
  + "Bitte zuerst den zweiten Faktor einrichten.";
export const NACH_ABSCHLUSS_TEXT = "Berichtigung nach Abschluss";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => istObjekt(o) && Object.prototype.hasOwnProperty.call(o, k);
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
function kanonisch(x) {
  if (x === undefined || x === null || typeof x !== "object") return JSON.stringify(x === undefined ? null : x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}
const gleich = (a, b) => kanonisch(a) === kanonisch(b);
const kopie = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const TAG = /^\d{4}-\d{2}-\d{2}$/;

/** „berichtigt am TT.MM.JJJJ (Art. 16)“ — die Kennzeichnung in Ansicht und Auskunft. */
export function berichtigtText(am) {
  const t = typeof am === "string" ? am.slice(0, 10) : "";
  if (!TAG.test(t)) return "berichtigt (Art. 16)";
  const [j, m, d] = t.split("-");
  return `berichtigt am ${d}.${m}.${j} (Art. 16)`;
}

function pruefwertAusText(t) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `p1:${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}`;
}

/**
 * Prüfwert eines gespeicherten Werts (W86): erkennt eine spätere Änderung des Originals, ohne den Wert selbst zu speichern.
 * Kein Geheimnis und kein Schutz gegen Absicht (der Wert liegt ohnehin daneben) — nur der Vergleich. Rein (auch im Browser).
 * @param {any} wert
 */
export function originalPruefwert(wert) {
  return pruefwertAusText(kanonisch(wert));
}
const originalPruefwertRoh = (wert) => pruefwertAusText(JSON.stringify(wert === undefined ? null : wert));
export const UEBERHOLT_TEXT = "überholt — der Datensatz wurde nach der Berichtigung geändert; der Nachtrag wirkt nicht mehr";
/** Opus-Nachtrag W86: ein Nachtrag ohne Prüfwert (vor W86 angelegt) ist nicht „geändert“, sondern nicht prüfbar. */
export const UNPRUEFBAR_TEXT = "nicht prüfbar — ohne Prüfwert des Originals erfasst; der Nachtrag wirkt nicht, bei Bedarf neu erfassen";
/**
 * Lage eines Nachtrags zum vorhandenen Datensatz (für Sicht und Auskunft): „wirkt“, „ueberholt“ oder „unpruefbar“.
 * @param {any} m @param {any} b
 */
function nachtragLage(m, b) {
  if (berichtigungWirkt(m, b)) return "wirkt";
  return b.ueberholt !== true && typeof b.originalPruef !== "string" ? "unpruefbar" : "ueberholt";
}
/** @param {string} lage @param {string} am */
const lageText = (lage, am) => (lage === "ueberholt" ? `${berichtigtText(am)} · ${UEBERHOLT_TEXT}`
  : lage === "unpruefbar" ? `${berichtigtText(am)} · ${UNPRUEFBAR_TEXT}` : berichtigtText(am));
/** @param {string} lage */
const lageFlag = (lage) => (lage === "ueberholt" ? { ueberholt: true } : lage === "unpruefbar" ? { unpruefbar: true } : {});

/**
 * Opus-Nachtrag W86: Abgleich auf JEDEM Schreibweg (bestand.mjs, vor dem Ablegen). Ein Nachtrag, dessen Datensatz nicht mehr
 * das Original von damals ist (geändert oder entfernt — Schalter aus, Ausnahmeweg, Import, Wiederherstellen …), wird dauerhaft
 * als überholt vermerkt: Er wirkt nie wieder, auch wenn der Rohwert später wieder dem Original gleicht. Ohne Änderung dasselbe
 * Objekt. Altbestand ohne Prüfwert bleibt unberührt (wirkt ohnehin nicht).
 * @param {any} m zu speichernder Betrieb
 */
export function berichtigungenAbgleichen(m) {
  if (!istObjekt(m) || !Array.isArray(m[BERICHTIGUNG_FELD])) return m;
  let neu = false;
  const l = m[BERICHTIGUNG_FELD].map((b) => {
    if (!istObjekt(b) || b.ueberholt === true || typeof b.originalPruef !== "string" || berichtigungWirkt(m, b)) return b;
    neu = true;
    return { ...b, ueberholt: true };
  });
  return neu ? { ...m, [BERICHTIGUNG_FELD]: l } : m;
}
/**
 * Wirkt dieser Nachtrag (Datensatz vorhanden, noch das Original von damals, nicht als überholt vermerkt)?
 * @param {any} m gespeicherter Betrieb @param {any} b Nachtrag
 */
export function berichtigungWirkt(m, b) {
  if (!istObjekt(b) || b.ueberholt === true || typeof b.originalPruef !== "string") return false;
  const roh = istObjekt(m) ? m[b.feld] : undefined;
  if (!istObjekt(roh) || !hat(roh, b.schluessel)) return false;
  const w = roh[b.schluessel];
  return originalPruefwert(w) === b.originalPruef || originalPruefwertRoh(w) === b.originalPruef;
}

/** Felder eines Moduls, die sich als Nachtrag berichtigen lassen: Personenfelder mit Wertschema. */
export function berichtigbareFelder(mod) {
  if (!mod || !Array.isArray(mod.personenfelder) || !istObjekt(mod.berichtigungsWerte)) return [];
  return mod.personenfelder.filter((f) => typeof mod.berichtigungsWerte[f] === "function");
}

/** Die gespeicherten Nachträge (nur wohlgeformte). */
export function berichtigungenListe(m) {
  const l = istObjekt(m) && Array.isArray(m[BERICHTIGUNG_FELD]) ? m[BERICHTIGUNG_FELD] : [];
  return l.filter((b) => istObjekt(b) && typeof b.modul === "string" && typeof b.feld === "string" && typeof b.schluessel === "string"
    && !VERBOTENE_SCHLUESSEL.has(b.feld) && !VERBOTENE_SCHLUESSEL.has(b.schluessel) && hat(b, "wert"));
}

/**
 * Der Betrieb, wie er gelesen wird: je Datensatz gilt der jüngste Nachtrag (Reihenfolge der Liste). Ein Nachtrag zu einem
 * Datensatz, den es nicht mehr gibt (gelöscht), wirkt nicht. Ohne Nachträge: dasselbe Objekt.
 * @param {any} m gespeicherter Betrieb
 */
export function berichtigungenWirken(m) {
  const liste = berichtigungenListe(m);
  if (!liste.length) return m;
  let aus = m;
  /** @type {Record<string, any>} */
  const neu = Object.create(null);
  for (const b of liste) {
    if (!berichtigungWirkt(m, b)) continue;                    // W86: gelöscht, geändert (überholt) oder ohne Prüfwert
    const roh = m[b.feld];
    if (!neu[b.feld]) neu[b.feld] = { ...roh };
    neu[b.feld][b.schluessel] = kopie(b.wert);
  }
  for (const [feld, w] of Object.entries(neu)) if (!gleich(w, m[feld])) aus = { ...aus, [feld]: w };
  return aus;
}

/** Alle Betriebe eines Bestands mit wirkenden Nachträgen (für bestandFuerRolle). Ohne Nachträge: derselbe Bestand. */
export function bestandMitBerichtigungen(bestand) {
  if (!istObjekt(bestand) || !Array.isArray(bestand.mandanten)) return bestand;
  let anders = false;
  const mandanten = bestand.mandanten.map((m) => { const w = berichtigungenWirken(m); if (w !== m) anders = true; return w; });
  return anders ? { ...bestand, mandanten } : bestand;
}

/**
 * Die Sicht der Leitung: je Nachtrag Original (gespeicherter Wert) und Berichtigung, mit Kennzeichnung.
 * @param {any} m gespeicherter Betrieb
 * @param {{ voll?: boolean }} [o] voll: false — ohne Schlüssel und Werte (Planung: nur der Hinweis im Monatsabschluss)
 */
export function berichtigungenSicht(m, { voll = true } = {}) {
  return berichtigungenListe(m).map((b) => {
    const roh = istObjekt(m[b.feld]) && hat(m[b.feld], b.schluessel) ? m[b.feld][b.schluessel] : undefined;
    const lage = roh === undefined ? "wirkt" : nachtragLage(m, b);
    const kopf = { id: b.id, modul: b.modul, feld: b.feld, am: b.am, grund: b.grund, text: lageText(lage, b.am),
      ...(b.nachAbschluss === true ? { nachAbschluss: true, monat: b.monat } : {}), ...lageFlag(lage) };
    /* W86 (Opus-Befund 2): zu einem gelöschten Datensatz weder Wert noch Schlüssel — nur Kopf und Vermerk. */
    if (roh === undefined) return { ...kopf, geloescht: true };
    if (!voll) return kopf;
    return { ...kopf, schluessel: b.schluessel, wert: kopie(b.wert), original: kopie(roh),
      ...(typeof b.aktenzeichen === "string" ? { aktenzeichen: b.aktenzeichen } : {}) };
  });
}

/**
 * Für die Auskunft nach Art. 15: die Nachträge zu Datensätzen der Person („Person|Tag“) mit Original und Berichtigung.
 * @param {any} m gespeicherter Betrieb
 * @param {any} pid
 */
export function berichtigungenZurPerson(m, pid) {
  if (pid === null || pid === undefined || pid === "") return [];
  const praefix = `${String(pid)}|`;
  return berichtigungenListe(m).filter((b) => b.schluessel.startsWith(praefix)).map((b) => {
    const roh = istObjekt(m[b.feld]) && hat(m[b.feld], b.schluessel) ? m[b.feld][b.schluessel] : undefined;
    const lage = roh === undefined ? "wirkt" : nachtragLage(m, b);
    return { modul: b.modul, feld: b.feld, datum: b.schluessel.slice(praefix.length), original: roh === undefined ? null : kopie(roh),
      berichtigt: kopie(b.wert), am: b.am, grund: "Art. 16 DSGVO", vermerk: lageText(lage, b.am), ...lageFlag(lage) };
  }).filter((x) => x.original !== null);
}

/**
 * Schreibweg (rechte.mjs, PUT /api/bestand): Das Feld der Nachträge gehört dem Server — mitgeschickt ist es wirkungslos (für jede
 * Rolle, auch ohne Schalter: ein untergeschobener Nachtrag wirkt nie). Mit Schalter gibt der Client den Betrieb so zurück, wie er ihn
 * gelesen hat (berichtigt): Steht ein Datensatz genau auf dem berichtigten Wert, gilt wieder das gespeicherte Original — damit bleibt
 * es byte-gleich, und gewöhnliches Speichern ist keine Änderung der nur lesbaren Daten.
 * @param {any} altM gespeicherter Betrieb
 * @param {any} neuM übermittelter Betrieb
 * @param {{ an?: boolean }} [o]
 */
export function berichtigungAusGespeichert(altM, neuM, { an = false } = {}) {
  if (!istObjekt(neuM)) return neuM;
  let aus = neuM;
  const gespeichert = istObjekt(altM) && hat(altM, BERICHTIGUNG_FELD);
  if (hat(neuM, BERICHTIGUNG_FELD) || gespeichert) {
    aus = { ...neuM };
    if (gespeichert) aus[BERICHTIGUNG_FELD] = altM[BERICHTIGUNG_FELD]; else delete aus[BERICHTIGUNG_FELD];
  }
  if (!an || !istObjekt(altM)) return aus;
  const wirk = berichtigungenWirken(altM);
  if (wirk === altM) return aus;
  /* W86 (Opus-Befund 1): Zurückgesetzt wird nur auf einen WIRKENDEN Nachtrag — die Sicht trug den berichtigten Wert, er kommt
     unverändert zurück, das Original bleibt byte-gleich und Anzeige wie Fachprüfung zeigen weiter die Berichtigung (kein
     Unterschied, keine stille Änderung). Ein überholter Nachtrag setzt nie etwas zurück: Ein danach bewusst gleich
     eingetragener Wert bleibt stehen. Eine echte Änderung vermerken berichtigungenUeberholtDurch/-Setzen. */
  for (const b of berichtigungenListe(altM)) {
    if (!berichtigungWirkt(altM, b)) continue;
    const geschickt = aus[b.feld], roh = altM[b.feld];
    if (!istObjekt(geschickt) || !hat(geschickt, b.schluessel)) continue;
    const g = geschickt[b.schluessel];
    if (!gleich(g, wirk[b.feld][b.schluessel]) || gleich(g, roh[b.schluessel])) continue;
    aus = { ...aus, [b.feld]: { ...aus[b.feld], [b.schluessel]: roh[b.schluessel] } };
  }
  return aus;
}

/**
 * W86 (Opus-Befund 1): Welche wirkenden Nachträge überholt eine Übermittlung? Bei wieder eingeschaltetem Modul jede, die für den
 * Datensatz einen ANDEREN Wert als den berichtigten schickt — eine gewöhnliche Änderung, auch das bewusste Zurücksetzen auf das
 * Original (das sich am gespeicherten Wert nicht zeigt, deshalb vor berichtigungAusGespeichert zu fragen). Bei ausgeschaltetem
 * Modul keine (nur lesbar, der gewöhnliche Weg weist eine Änderung ab). Ohne Schalter keine.
 * @param {any} altM gespeicherter Betrieb @param {any} neuM rohe Übermittlung
 * @param {{ an?: boolean, liste?: readonly any[] }} [o]
 * @returns {string[]} Kennungen
 */
export function berichtigungenUeberholtDurch(altM, neuM, { an = false, liste = BRANCHENMODULE } = {}) {
  if (!an || !istObjekt(altM) || !istObjekt(neuM)) return [];
  const wirk = berichtigungenWirken(altM);
  if (wirk === altM) return [];
  /** @type {string[]} */
  const ids = [];
  for (const b of berichtigungenListe(altM)) {
    if (!berichtigungWirkt(altM, b) || modulNurLesen(altM, b.modul, liste)) continue;
    const geschickt = neuM[b.feld];
    const neu = istObjekt(geschickt) && hat(geschickt, b.schluessel) ? geschickt[b.schluessel] : undefined;
    if (neu !== undefined && !gleich(neu, wirk[b.feld][b.schluessel])) ids.push(b.id);
  }
  return ids;
}

/**
 * Vermerkt die Nachträge `ids` als überholt (W86) — in der Liste, die gespeichert wird. Ohne Kennungen dasselbe Objekt.
 * @param {any} m zu speichernder Betrieb @param {readonly string[]} ids
 */
export function berichtigungenUeberholtSetzen(m, ids) {
  if (!istObjekt(m) || !ids || !ids.length || !Array.isArray(m[BERICHTIGUNG_FELD])) return m;
  return { ...m, [BERICHTIGUNG_FELD]: m[BERICHTIGUNG_FELD].map((b) =>
    (istObjekt(b) && ids.includes(b.id) && b.ueberholt !== true ? { ...b, ueberholt: true } : b)) };
}

/**
 * Nachträge zu Datensätzen, die es nicht mehr gibt (Löschung nach Art. 17, Löschlauf), entfallen mit ihnen — der berichtigte
 * Wert ist selbst ein personenbezogenes Datum. Ohne solche: dasselbe Objekt.
 * @param {any} m Betrieb nach dem Schreiben
 */
export function berichtigungenBereinigen(m) {
  if (!istObjekt(m) || !Array.isArray(m[BERICHTIGUNG_FELD])) return m;
  const l = m[BERICHTIGUNG_FELD];
  const bleibt = l.filter((b) => istObjekt(b) && typeof b.feld === "string" && typeof b.schluessel === "string"
    && istObjekt(m[b.feld]) && hat(m[b.feld], b.schluessel));
  return bleibt.length === l.length ? m : { ...m, [BERICHTIGUNG_FELD]: bleibt };
}

/**
 * Prüft die Angaben einer Berichtigung (Form). Grund oder null.
 * @param {any} a
 * @param {readonly any[]} [liste]
 */
export function berichtigungFormFehler(a, liste = BRANCHENMODULE) {
  const form = "Berichtigung nach Art. 16 DSGVO: erwartet werden modul, feld, schluessel, wert, grund „art16“ und ein Aktenzeichen.";
  if (!istObjekt(a) || Object.keys(a).some((k) => !BERICHTIGUNG_ANGABEN.includes(k))) return form;
  if (a.grund !== BERICHTIGUNG_GRUND) return "Berichtigung nach Art. 16 DSGVO: Grund ist Pflicht und nur „art16“ (Kategorie, kein Freitext).";
  if (typeof a.aktenzeichen !== "string" || !AKTENZEICHEN_MUSTER.test(a.aktenzeichen))
    return "Berichtigung nach Art. 16 DSGVO: Aktenzeichen ist Pflicht — Ziffernfolge, ggf. mit 2 bis 5 Großbuchstaben vorweg (z. B. DS-2026-014), höchstens 20 Zeichen, keine Namen.";
  const mod = modulVon(a.modul, liste);
  if (!mod) return form;
  if (typeof a.feld !== "string" || !berichtigbareFelder(mod).includes(a.feld))
    return `Berichtigung nach Art. 16 DSGVO: ${mod.name} hat kein berichtigbares Feld „${String(a.feld).slice(0, 40)}“.`;
  if (typeof a.schluessel !== "string" || !a.schluessel || a.schluessel.length > 200 || VERBOTENE_SCHLUESSEL.has(a.schluessel)) return form;
  if (!hat(a, "wert") || a.wert === null || a.wert === undefined) return form;
  return null;
}

/**
 * Wendet eine Berichtigung als Nachtrag an (POST /api/modul-berichtigung, nach Rechte- und Faktorprüfung).
 * @param {any} m gespeicherter Betrieb
 * @param {any} a Angaben (BERICHTIGUNG_ANGABEN)
 * @param {{ id: string, jetzt: string, von: any, liste?: readonly any[], dienstAm?: (m: any, p: any, d: string) => any }} o
 * @returns {{ mandant: any, eintrag: any } | { status: number, grund: string, code?: string }}
 */
export function berichtigungAnwenden(m, a, { id, jetzt, von, liste = BRANCHENMODULE, dienstAm = undefined }) {
  const form = berichtigungFormFehler(a, liste);
  if (form) return { status: 400, grund: form };
  if (!istObjekt(m)) return { status: 404, grund: "Kein Betrieb vorhanden." };
  const mod = /** @type {any} */ (modulVon(a.modul, liste));
  /* Keine Reaktivierung: nur Daten eines ausgeschalteten Moduls; ein wirkendes Modul berichtigt der gewöhnliche Schreibweg. */
  if (!modulNurLesen(m, mod.id, liste))
    return { status: 409, code: "BERICHTIGUNG_MODUL_NICHT_AUS", grund: `Berichtigung nach Art. 16 DSGVO als Nachtrag nur für die Daten eines ausgeschalteten Moduls — ${mod.name} ist nicht ausgeschaltet.` };
  const roh = m[a.feld];
  if (!istObjekt(roh) || !hat(roh, a.schluessel))
    return { status: 404, code: "BERICHTIGUNG_UNBEKANNT", grund: "Berichtigung nach Art. 16 DSGVO: Diesen Datensatz gibt es nicht." };
  const liste0 = berichtigungenListe(m);
  if (liste0.length >= BERICHTIGUNG_GRENZE) return { status: 409, code: "BERICHTIGUNG_GRENZE", grund: "Berichtigung nach Art. 16 DSGVO: Höchstzahl der Nachträge erreicht." };
  const wirk = berichtigungenWirken(m);
  let ok = false;
  try { ok = mod.berichtigungsWerte[a.feld](a.wert, wirk) === true; } catch { ok = false; }
  if (!ok) return { status: 400, code: "BERICHTIGUNG_WERT", grund: `Berichtigung nach Art. 16 DSGVO: Der berichtigte Wert ist für ${mod.name} nicht zulässig.` };
  if (gleich(a.wert, wirk[a.feld][a.schluessel]))
    return { status: 409, code: "BERICHTIGUNG_UNVERAENDERT", grund: "Berichtigung nach Art. 16 DSGVO: Der Wert ist schon so eingetragen." };
  /* Posten: ein berichtigter Postenwechsel muss zum Dienst passen wie auf dem Ausnahmeweg (R2, PW-4). */
  if (mod.id === "posten") {
    const p = postenZusammen({ ...wirk, postenPlan: { ...wirk.postenPlan, [a.schluessel]: a.wert } }, wirk,
      { bekannt: false, dienst: true, waisen: false, dienstAm });
    if (p.grund) return { status: 400, code: "BERICHTIGUNG_WERT", grund: `Berichtigung nach Art. 16 DSGVO: ${p.grund}` };
  }
  const tag = a.schluessel.split("|")[1];
  const nach = typeof tag === "string" && TAG.test(tag) && monatAbgeschlossen(m, tag);
  const eintrag = { id, modul: mod.id, feld: a.feld, schluessel: a.schluessel, wert: kopie(a.wert),
    originalPruef: originalPruefwert(roh[a.schluessel]), grund: BERICHTIGUNG_GRUND,
    aktenzeichen: a.aktenzeichen, am: jetzt, von: von === undefined ? null : von, ...(nach ? { nachAbschluss: true, monat: tag.slice(0, 7) } : {}) };
  const e = istObjekt(m.einstellungen) ? m.einstellungen : {};
  const prot = Array.isArray(e.modulprotokoll) ? e.modulprotokoll : [];
  const zeile = { art: BERICHTIGUNG_PROTOKOLL_ART, modul: mod.id, feld: a.feld, anzahl: 1, grund: BERICHTIGUNG_GRUND,
    aktenzeichen: a.aktenzeichen, ...(nach ? { nachAbschluss: true } : {}), am: jetzt, von: eintrag.von };
  return { eintrag, mandant: { ...m, [BERICHTIGUNG_FELD]: [...liste0, eintrag], einstellungen: { ...e, modulprotokoll: [...prot, zeile] } } };
}

/**
 * Für den Monatsabschluss (Oberfläche): Zahl der Nachträge nach dem Abschluss eines Monats.
 * @param {any} m Betrieb in der Sicht (modulBerichtigungen aus berichtigungenSicht) @param {string} ym
 */
export function berichtigungenNachAbschluss(m, ym) {
  const l = istObjekt(m) && Array.isArray(m[BERICHTIGUNG_FELD]) ? m[BERICHTIGUNG_FELD] : [];
  return l.filter((b) => istObjekt(b) && b.nachAbschluss === true && b.monat === ym).length;
}

/** Hinweis im Monatsabschluss. @param {number} n */
export const nachAbschlussHinweis = (n) => `${NACH_ABSCHLUSS_TEXT}: ${n === 1 ? "1 Moduleintrag" : `${n} Moduleinträge`} nach Art. 16 DSGVO `
  + "berichtigt (Nachtrag, das Original bleibt erhalten). Der Abschluss wird nicht neu berechnet.";
