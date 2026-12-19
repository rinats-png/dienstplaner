/* ==========================================================================
   MODUL ROTATION — geplanter Wechsel zwischen Einheiten (WP-19, Strang B)

   Nach der Entscheidungsmatrix (vorläufig bis zur Nutzerentscheidung):
     X1 a  Rotation = geplanter Wechsel zwischen organisatorischen Einheiten.
           Schichtrotation bleibt Sache der Schichtmodelle.
     X2 a  Zwei Arten, beide zeitlich nachvollziehbar:
           „einsatz“        befristeter Einsatz in einer anderen Einheit (Plan),
           „zugehoerigkeit“ tatsächliche Änderung der Zugehörigkeit (ab einem Tag).
           Ein Eintrag im Dienstplan ändert die Zugehörigkeit nie: Sie ändert
           sich nur durch einen eigenen Rotationseintrag dieser Art — und er wirkt erst mit der ausdrücklichen Bestätigung der
           Leitung (`bestaetigt`, Vermerk; ohne Bestätigung nur ein Hinweis, RO-3).
     X3 b  Ziele (Pflichtstationen) als Checkliste. Erfüllt heißt: ein
           abgeschlossener Einsatz in der Einheit. Keine Weiterbildungs-
           bescheinigung (die ersetzt diese Liste nicht).

   Betriebsfeld `rotationen` (Personenfeld), Form „Kennung|von“. Art „ziel“
   trägt das Datum der Festlegung in `von`.
   Rein: keine Ablage, keine Uhr (der Stichtag kommt als Argument).
   ========================================================================== */

import { modulAktiv, BRANCHENMODULE } from "./branchenmodule.mjs";
import { REGELN_BRANCHEN, alsEinteilungsBefund } from "./branchenkatalog.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const echterTag = (s) => { if (typeof s !== "string" || !TAG.test(s)) return false; const t = new Date(`${s}T12:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s; };
const idOk = (s) => typeof s === "string" && s.length >= 1 && s.length <= 60;

export const ROTATION_ARTEN = Object.freeze(["einsatz", "zugehoerigkeit", "ziel"]);
export const ROTATION_GRENZEN = Object.freeze({ eintraege: 20_000, spanneJahre: 5 });
/** Letzter erlaubter Tag einer Rotation, die an `von` beginnt (spanneJahre Jahre, der 29. Februar rutscht auf den 28.). */
const spanneEnde = (von) => { const j = Number(von.slice(0, 4)) + ROTATION_GRENZEN.spanneJahre; const md = von.slice(5); return `${String(j).padStart(4, "0")}-${md === "02-29" ? "02-28" : md}`; };
const FELDER = Object.freeze(["id", "personId", "art", "einheitId", "von", "bis", "pflicht", "bestaetigt", "vermerk"]);
const VERMERK_MAX = 200;

/** Die Einträge als Liste aus der Form { "Kennung|von": Eintrag }. Keine Form dieser Art → leer. */
export function rotationListe(w) {
  if (!istObjekt(w)) return [];
  return Object.values(w).filter(istObjekt);
}

/**
 * Prüft einen Eintrag. `einheiten` sind die Einheiten des Betriebs.
 * @param {any} e
 * @param {{ einheiten?: any[] }} [o]
 * @returns {string | null}
 */
export function pruefeRotationEintrag(e, { einheiten = [] } = {}) {
  if (!istObjekt(e)) return "Rotation: erwartet wird ein Eintrag.";
  if (Object.keys(e).some((k) => !FELDER.includes(k))) return "Rotation: unbekannte Felder.";
  if (!idOk(e.id)) return "Rotation: Kennung fehlt oder ist zu lang.";
  const wo = `Rotation ${String(e.id).slice(0, 20)}`;
  if (!idOk(e.personId)) return `${wo}: Person fehlt.`;
  if (!ROTATION_ARTEN.includes(e.art)) return `${wo}: Art ist „einsatz“, „zugehoerigkeit“ oder „ziel“.`;
  if (!idOk(e.einheitId) || !einheiten.some((x) => istObjekt(x) && x.id === e.einheitId)) return `${wo}: Einheit unbekannt.`;
  if (!echterTag(e.von)) return `${wo}: Beginn (von) im Format JJJJ-MM-TT.`;
  if (e.art === "ziel") {
    if (e.bis !== undefined && e.bis !== null) return `${wo}: ein Ziel hat kein Ende.`;
    if (e.pflicht !== undefined && typeof e.pflicht !== "boolean") return `${wo}: Pflicht ist ja oder nein.`;
    return null;
  }
  if (e.bis !== undefined && e.bis !== null && (!echterTag(e.bis) || e.bis < e.von)) return `${wo}: Ende (bis) liegt vor dem Beginn oder ist ungültig.`;
  if (e.art === "einsatz" && (e.bis === undefined || e.bis === null)) return `${wo}: ein Einsatz braucht ein Ende.`;
  /* N-RO2: höchstens spanneJahre von Beginn bis Ende (offene Wechsel der Zugehörigkeit haben kein Ende und bleiben frei). */
  if (e.bis !== undefined && e.bis !== null && e.bis > spanneEnde(e.von)) return `${wo}: die Spanne ist auf ${ROTATION_GRENZEN.spanneJahre} Jahre begrenzt.`;
  if (e.pflicht !== undefined) return `${wo}: Pflicht gilt nur für Ziele.`;
  /* RO-3 / X2: Nur ein Wechsel der Zugehörigkeit trägt eine Bestätigung der Leitung (Tag der Bestätigung, Vermerk). */
  const hatB = e.bestaetigt !== undefined && e.bestaetigt !== null;
  const hatV = e.vermerk !== undefined && e.vermerk !== null;
  if ((hatB || hatV) && e.art !== "zugehoerigkeit") return `${wo}: eine Bestätigung gibt es nur für den Wechsel der Zugehörigkeit.`;
  if (hatB && !echterTag(e.bestaetigt)) return `${wo}: Bestätigung im Format JJJJ-MM-TT.`;
  if (hatV && !hatB) return `${wo}: ein Vermerk gehört zur Bestätigung.`;
  if (hatB && !hatV) return `${wo}: die Bestätigung braucht einen Vermerk.`;
  if (hatV && (typeof e.vermerk !== "string" || e.vermerk.trim().length < 3 || e.vermerk.length > VERMERK_MAX))
    return `${wo}: der Vermerk hat 3 bis ${VERMERK_MAX} Zeichen.`;
  return null;
}

/**
 * Wirkt der Eintrag auf Plan, Sicht und Schreibgrenzen? Ein Einsatz immer; ein Wechsel der Zugehörigkeit nur nach der
 * ausdrücklichen Bestätigung der Leitung (`bestaetigt`, mit Vermerk); ein Ziel nie (es ist eine Checkliste).
 * @param {any} e
 */
export function rotationWirksam(e) {
  if (!istObjekt(e)) return false;
  if (e.art === "einsatz") return true;
  return e.art === "zugehoerigkeit" && echterTag(e.bestaetigt);
}

/**
 * Wechsel der Zugehörigkeit, die ab dem Stichtag gelten sollen, aber nicht bestätigt sind (Hinweis an die Leitung, RO-3):
 * sie wirken nicht, die Zugehörigkeit bleibt unverändert, bis die Leitung bestätigt.
 * @param {any} w @param {string} heute
 * @returns {any[]}
 */
export function rotationUnbestaetigt(w, heute) {
  return rotationListe(w).filter((e) => e.art === "zugehoerigkeit" && !echterTag(e.bestaetigt) && typeof e.von === "string" && e.von <= heute)
    .sort((a, b) => (a.von + a.id < b.von + b.id ? -1 : 1));
}

/**
 * Schreibweg (Prüfung): jeder Eintrag geprüft, Schlüssel passen zu Kennung und Beginn.
 * @param {any} neuM
 * @returns {{ grund?: string }}
 */
export function rotationZusammen(neuM) {
  if (!neuM || typeof neuM !== "object" || neuM.rotationen === undefined) return {};
  const w = neuM.rotationen;
  if (!istObjekt(w)) return { grund: "Rotation: erwartet wird { \"Kennung|von\": Eintrag }." };
  const keys = Object.keys(w);
  if (keys.length > ROTATION_GRENZEN.eintraege) return { grund: `Rotation: höchstens ${ROTATION_GRENZEN.eintraege} Einträge.` };
  for (const k of keys) {
    const e = w[k];
    const f = pruefeRotationEintrag(e, { einheiten: neuM.einheiten });
    if (f) return { grund: f };
    if (Array.isArray(neuM.personen) && !neuM.personen.some((p) => istObjekt(p) && String(p.id) === e.personId)) return { grund: "Rotation: die Person gehört nicht zum Betrieb." };
    if (k !== `${e.id}|${e.von}`) return { grund: "Rotation: der Schlüssel passt nicht zu Kennung und Beginn." };
  }
  return {};
}

/**
 * Löschschutz der Einheiten (Betreiberentscheidung 2026-11-30): Eine gespeicherte Einheit, die die Übermittlung entfernt, darf in
 * keinem Rotationseintrag mehr als Einheit stehen — sonst zeigte ein Einsatz, eine Zugehörigkeit oder ein Ziel auf nichts.
 * Wie der Waisenschutz der übrigen Module: geprüft nur, wenn das Feld `einheiten` mitkommt; die Rotationen aus der Übermittlung,
 * fehlen sie dort, aus dem gespeicherten Stand. Greift, sobald Rotationsdaten bestehen — auch bei ausgeschaltetem Modul; ohne
 * Rotationseinträge ändert sich nichts. Der Ausnahmeweg (Art. 17) dieses Moduls bleibt unverändert: Er löscht die Einträge, danach
 * lässt sich die Einheit entfernen. Der Grund nennt Einheit und Zahl der Einträge, keine Person.
 * @param {any} neuM übermittelter Betrieb
 * @param {any} [altM] gespeicherter Betrieb
 * @returns {{ grund?: string }}
 */
export function rotationEinheitenSchutz(neuM, altM) {
  if (!istObjekt(neuM) || !Array.isArray(neuM.einheiten) || !istObjekt(altM) || !Array.isArray(altM.einheiten)) return {};
  const bleibt = new Set(neuM.einheiten.filter(istObjekt).map((e) => String(e.id)));
  const eintraege = rotationListe(neuM.rotationen !== undefined ? neuM.rotationen : altM.rotationen);
  if (!eintraege.length) return {};
  for (const e of altM.einheiten.filter(istObjekt)) {
    if (bleibt.has(String(e.id))) continue;
    const n = rotationVerweise(eintraege, e.id);
    if (n) return { grund: `Einheit ${String(e.name || e.id).slice(0, 60)}: Es verweisen noch ${n === 1 ? "ein Rotationseintrag" : `${n} Rotationseinträge`} darauf — erst die Rotationen lösen.` };
  }
  return {};
}

/**
 * Zahl der Rotationseinträge (Einsatz, Zugehörigkeit, Ziel), die die Einheit nennen. Nur eine Zahl, keine Person.
 * @param {any} w Rotationen (Form { "Kennung|von": Eintrag }) oder schon eine Liste
 * @param {any} einheitId
 * @returns {number}
 */
export function rotationVerweise(w, einheitId) {
  const l = Array.isArray(w) ? w.filter(istObjekt) : rotationListe(w);
  return l.filter((e) => e.einheitId !== undefined && e.einheitId !== null && String(e.einheitId) === String(einheitId)).length;
}

/** Die Einheit, in der eine Person an einem Tag eingesetzt ist (Einsatz vor bestätigter Zugehörigkeit), oder null. */
export function einheitAm(w, personId, tag) {
  const liste = rotationListe(w).filter((e) => e.personId === personId && e.art !== "ziel" && e.von <= tag);
  const einsatz = liste.filter((e) => e.art === "einsatz" && e.bis >= tag);
  if (einsatz.length) return einsatz.sort((a, b) => (a.von < b.von ? -1 : a.von > b.von ? 1 : 0))[einsatz.length - 1].einheitId;
  const zug = liste.filter((e) => rotationWirksam(e) && (e.bis === undefined || e.bis === null || e.bis >= tag));
  return zug.length ? zug.sort((a, b) => (a.von < b.von ? -1 : a.von > b.von ? 1 : 0))[zug.length - 1].einheitId : null;
}

/**
 * Einsatzbereich aus der Rotation für die Bereichsrechnung (E-15, engine/bereich.mjs): nur bei aktivem Modul, sonst
 * null. Die Modulabfrage bleibt hier im Modul (G10, pruefungen/modul-kern-nachtrag.test.js N7).
 * @param {any} m Betrieb @param {string} personId @param {string} tag
 */
export function einsatzEinheitRotation(m, personId, tag) {
  return m && modulAktiv(m, "rotation") ? einheitAm(m.rotationen, personId, tag) : null;
}

export const UEBER_JE_PERSON_MAX = 400;

/**
 * Wirksame Segmente je Person aus den Rotationseinträgen des Betriebs (nur bei aktivem Modul; die Modulabfrage bleibt hier, G10).
 * Nur Einsatz (mit Ende) und bestätigter Wechsel. Höchstens UEBER_JE_PERSON_MAX je Person (die zuletzt beginnenden).
 * @param {any} m
 * @returns {Map<string, { art: "einsatz"|"wechsel", von: string, bis: string, einheitId: string }[]>}
 */
export function einsatzSegmente(m, { module = BRANCHENMODULE } = {}) {
  /** @type {Map<string, any[]>} */
  const je = new Map();
  if (!m || !modulAktiv(m, "rotation", module)) return je;
  for (const e of rotationListe(m.rotationen)) {
    if (!rotationWirksam(e)) continue;
    const art = e.art === "einsatz" ? "einsatz" : "wechsel";
    const seg = { art, von: e.von, bis: e.bis === undefined || e.bis === null ? "9999-12-31" : e.bis, einheitId: String(e.einheitId) };
    const k = String(e.personId);
    if (!je.has(k)) je.set(k, []);
    /** @type {any[]} */ (je.get(k)).push(seg);
  }
  for (const [k, l] of je) if (l.length > UEBER_JE_PERSON_MAX) je.set(k, l.sort((a, b) => (a.von < b.von ? -1 : 1)).slice(-UEBER_JE_PERSON_MAX));
  return je;
}

/**
 * Überschneidungen: je Person zwei Einsätze, die sich an einem Tag überlappen.
 * @param {any} w
 * @returns {{ personId: string, datum: string, einheiten: string[] }[]}
 */
export function rotationUeberschneidungen(w) {
  const einsaetze = rotationListe(w).filter((e) => e.art === "einsatz");
  const aus = [];
  for (let i = 0; i < einsaetze.length; i++) for (let j = i + 1; j < einsaetze.length; j++) {
    const a = einsaetze[i];
    const b = einsaetze[j];
    if (a.personId !== b.personId) continue;
    const von = a.von > b.von ? a.von : b.von;
    const bis = a.bis < b.bis ? a.bis : b.bis;
    if (von <= bis) aus.push({ personId: a.personId, datum: von, einheiten: [a.einheitId, b.einheitId].sort() });
  }
  return aus.sort((x, y) => (x.personId < y.personId ? -1 : x.personId > y.personId ? 1
    : x.datum < y.datum ? -1 : x.datum > y.datum ? 1
    : x.einheiten.join("|") < y.einheiten.join("|") ? -1 : x.einheiten.join("|") > y.einheiten.join("|") ? 1 : 0));
}

/**
 * Hinweise zu Überschneidungen (Regel ROTATION-UEBERSCHNEIDUNG-01). Inaktives Modul → keine.
 * Der Text nennt keine Person, nur Tag und Sachverhalt.
 * @param {any} m
 * @param {{ module?: readonly any[] }} [o]
 * @returns {any[]}
 */
export function rotationBefunde(m, { module = BRANCHENMODULE } = {}) {
  if (!modulAktiv(m, "rotation", module)) return [];
  const regel = REGELN_BRANCHEN.find((r) => r.id === "ROTATION-UEBERSCHNEIDUNG-01");
  if (!regel) throw new Error("ROTATION-UEBERSCHNEIDUNG-01 fehlt im Branchenkatalog.");
  return rotationUeberschneidungen(m.rotationen)
    .map((u) => alsEinteilungsBefund(regel, { zustand: "verletzt",
      text: u.einheiten[0] === u.einheiten[1]
        ? `Eine Person hat am ${u.datum} zwei sich überschneidende Einsätze in derselben Einheit`
        : `Eine Person ist am ${u.datum} in zwei Einheiten eingesetzt` }))
    .filter(Boolean);
}

/**
 * Checkliste der Ziele einer Person (X3 b). Erfüllt, wenn ein abgeschlossener
 * Einsatz (bis vor dem Stichtag) in der Einheit liegt.
 * @param {any} w
 * @param {string} personId
 * @param {string} heute
 * @returns {{ id: string, einheitId: string, pflicht: boolean, erfuellt: boolean }[]}
 */
export function rotationZiele(w, personId, heute) {
  const einsaetze = rotationListe(w).filter((e) => e.art === "einsatz" && e.personId === personId);
  return rotationListe(w).filter((e) => e.art === "ziel" && e.personId === personId)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((z) => ({ id: z.id, einheitId: z.einheitId, pflicht: z.pflicht !== false,
      erfuellt: einsaetze.some((e) => e.einheitId === z.einheitId && e.bis < heute) }));
}
