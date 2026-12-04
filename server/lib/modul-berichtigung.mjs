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

   Rein: keine Ablage, keine Uhr, keine Umgebung (der Schalter kommt als Angabe).
   ========================================================================== */
import { BRANCHENMODULE, modulVon, modulNurLesen, AKTENZEICHEN_MUSTER } from "./branchenmodule.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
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
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const kopie = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const TAG = /^\d{4}-\d{2}-\d{2}$/;

/** „berichtigt am TT.MM.JJJJ (Art. 16)“ — die Kennzeichnung in Ansicht und Auskunft. */
export function berichtigtText(am) {
  const t = typeof am === "string" ? am.slice(0, 10) : "";
  if (!TAG.test(t)) return "berichtigt (Art. 16)";
  const [j, m, d] = t.split("-");
  return `berichtigt am ${d}.${m}.${j} (Art. 16)`;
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
    && hat(b, "wert"));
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
  const neu = {};
  for (const b of liste) {
    const roh = m[b.feld];
    if (!istObjekt(roh) || !hat(roh, b.schluessel)) continue;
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
    const kopf = { id: b.id, modul: b.modul, feld: b.feld, am: b.am, grund: b.grund, text: berichtigtText(b.am),
      ...(b.nachAbschluss === true ? { nachAbschluss: true, monat: b.monat } : {}) };
    if (!voll) return kopf;
    const roh = istObjekt(m[b.feld]) && hat(m[b.feld], b.schluessel) ? m[b.feld][b.schluessel] : undefined;
    return { ...kopf, schluessel: b.schluessel, wert: kopie(b.wert), original: roh === undefined ? null : kopie(roh),
      ...(typeof b.aktenzeichen === "string" ? { aktenzeichen: b.aktenzeichen } : {}), ...(roh === undefined ? { geloescht: true } : {}) };
  });
}

/**
 * Für die Auskunft nach Art. 15: die Nachträge zu Datensätzen der Person („Person|Tag“) mit Original und Berichtigung.
 * @param {any} m gespeicherter Betrieb
 * @param {any} pid
 */
export function berichtigungenZurPerson(m, pid) {
  const praefix = `${String(pid)}|`;
  return berichtigungenListe(m).filter((b) => b.schluessel.startsWith(praefix)).map((b) => {
    const roh = istObjekt(m[b.feld]) && hat(m[b.feld], b.schluessel) ? m[b.feld][b.schluessel] : undefined;
    return { modul: b.modul, feld: b.feld, datum: b.schluessel.slice(praefix.length), original: roh === undefined ? null : kopie(roh),
      berichtigt: kopie(b.wert), am: b.am, grund: "Art. 16 DSGVO", vermerk: berichtigtText(b.am) };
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
  for (const b of berichtigungenListe(altM)) {
    const geschickt = aus[b.feld], roh = altM[b.feld];
    if (!istObjekt(geschickt) || !hat(geschickt, b.schluessel) || !istObjekt(roh) || !hat(roh, b.schluessel)) continue;
    if (!gleich(geschickt[b.schluessel], wirk[b.feld][b.schluessel]) || gleich(geschickt[b.schluessel], roh[b.schluessel])) continue;
    aus = { ...aus, [b.feld]: { ...aus[b.feld], [b.schluessel]: roh[b.schluessel] } };
  }
  return aus;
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
  if (typeof a.schluessel !== "string" || !a.schluessel || a.schluessel.length > 200) return form;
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
  const eintrag = { id, modul: mod.id, feld: a.feld, schluessel: a.schluessel, wert: kopie(a.wert), grund: BERICHTIGUNG_GRUND,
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
