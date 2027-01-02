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
const ECHTER_TAG_CACHE = new Map();
const echterTag = (s) => {
  if (typeof s !== "string") return false;
  const hit = ECHTER_TAG_CACHE.get(s);
  if (hit !== undefined) return hit;
  let ok = false;
  if (TAG.test(s)) {
    const t = new Date(`${s}T12:00:00Z`);
    ok = !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
  }
  if (ECHTER_TAG_CACHE.size > 4096) ECHTER_TAG_CACHE.clear();
  ECHTER_TAG_CACHE.set(s, ok);
  return ok;
};
let ROTATION_BASIS_REGEL = null;
const rotationBasisRegel = () => {
  if (!ROTATION_BASIS_REGEL) {
    ROTATION_BASIS_REGEL = REGELN_BRANCHEN.find((r) => r.id === "ROTATION-UEBERSCHNEIDUNG-01") || null;
    if (!ROTATION_BASIS_REGEL) throw new Error("ROTATION-UEBERSCHNEIDUNG-01 fehlt im Branchenkatalog.");
  }
  return ROTATION_BASIS_REGEL;
};
const idOk = (s) => typeof s === "string" && s.trim().length >= 1 && s.length <= 60;
const idSchluessel = (id) => (typeof id === "string" ? (id.trim().length >= 1 ? id : null) : typeof id === "number" && Number.isFinite(id) ? String(id) : null);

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
  if (!idOk(e.id) || e.id.includes("|")) return "Rotation: Kennung fehlt oder ist zu lang.";
  const wo = `Rotation ${String(e.id).slice(0, 20)}`;
  if (!idOk(e.personId)) return `${wo}: Person fehlt.`;
  if (!ROTATION_ARTEN.includes(e.art)) return `${wo}: Art ist „einsatz“, „zugehoerigkeit“ oder „ziel“.`;
  if (!idOk(e.einheitId) || !Array.isArray(einheiten) || !einheiten.some((x) => istObjekt(x) && x.id === e.einheitId)) return `${wo}: Einheit unbekannt.`;
  if (!echterTag(e.von)) return `${wo}: Beginn (von) im Format JJJJ-MM-TT.`;
  const hatB = e.bestaetigt !== undefined && e.bestaetigt !== null;
  const hatV = e.vermerk !== undefined && e.vermerk !== null;
  if (e.art === "ziel") {
    if (e.bis !== undefined && e.bis !== null) return `${wo}: ein Ziel hat kein Ende.`;
    if (e.pflicht !== undefined && typeof e.pflicht !== "boolean") return `${wo}: Pflicht ist ja oder nein.`;
    if (hatB || hatV) return `${wo}: eine Bestätigung gibt es nur für den Wechsel der Zugehörigkeit.`;
    return null;
  }
  if (e.bis !== undefined && e.bis !== null && (!echterTag(e.bis) || e.bis < e.von)) return `${wo}: Ende (bis) liegt vor dem Beginn oder ist ungültig.`;
  if (e.art === "einsatz" && (e.bis === undefined || e.bis === null)) return `${wo}: ein Einsatz braucht ein Ende.`;
  /* N-RO2: höchstens spanneJahre von Beginn bis Ende (offene Wechsel der Zugehörigkeit haben kein Ende und bleiben frei). */
  if (e.bis !== undefined && e.bis !== null && e.bis > spanneEnde(e.von)) return `${wo}: die Spanne ist auf ${ROTATION_GRENZEN.spanneJahre} Jahre begrenzt.`;
  if (e.pflicht !== undefined) return `${wo}: Pflicht gilt nur für Ziele.`;
  /* RO-3 / X2: Nur ein Wechsel der Zugehörigkeit trägt eine Bestätigung der Leitung (Tag der Bestätigung, Vermerk). */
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
  if (!istObjekt(e) || !idOk(e.personId) || !idOk(e.einheitId) || !echterTag(e.von)) return false;
  if (e.art === "einsatz") return echterTag(e.bis) && e.bis >= e.von;
  return e.art === "zugehoerigkeit" && echterTag(e.bestaetigt)
    && (e.bis === undefined || e.bis === null || (echterTag(e.bis) && e.bis >= e.von));
}

/**
 * Einmaliger O(E)-Index der Rotationen je Person (wie bereitschaftIndex in W67).
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} w
 */
export function rotationIndex(w) {
  /** @type {Map<any, { einsaetze: any[], wirksamZug: any[], ziele: any[] }>} */
  const nachPerson = new Map();
  if (!istObjekt(w)) return { nachPerson };
  const werte = Object.values(w);
  for (let i = 0; i < werte.length; i += 1) {
    const e = werte[i];
    if (!istObjekt(e) || idSchluessel(e.personId) === null || !idOk(e.einheitId) || !echterTag(e.von)) continue;
    if (e.art === "einsatz" && (!echterTag(e.bis) || e.bis < e.von)) continue;
    if (e.art === "ziel" && !idOk(e.id)) continue;
    let entry = nachPerson.get(e.personId);
    if (!entry) {
      entry = { einsaetze: [], wirksamZug: [], ziele: [] };
      nachPerson.set(e.personId, entry);
    }
    if (e.art === "einsatz") entry.einsaetze.push(e);
    else if (e.art === "ziel") entry.ziele.push(e);
    else if (rotationWirksam(e)) entry.wirksamZug.push(e);
  }
  return { nachPerson };
}

/**
 * Wechsel der Zugehörigkeit, die ab dem Stichtag gelten sollen, aber nicht bestätigt sind (Hinweis an die Leitung, RO-3):
 * sie wirken nicht, die Zugehörigkeit bleibt unverändert, bis die Leitung bestätigt.
 * @param {any} w @param {string} heute
 * @returns {any[]}
 */
export function rotationUnbestaetigt(w, heute) {
  const aus = [];
  if (!echterTag(heute)) return aus;
  if (istObjekt(w)) {
    const werte = Object.values(w);
    for (let i = 0; i < werte.length; i += 1) {
      const e = werte[i];
      if (istObjekt(e) && e.art === "zugehoerigkeit" && idOk(e.id) && idOk(e.personId) && idOk(e.einheitId)
        && !echterTag(e.bestaetigt) && echterTag(e.von) && e.von <= heute) {
        aus.push(e);
      }
    }
  }
  return aus.sort((a, b) => (a.von < b.von ? -1 : a.von > b.von ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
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
  const personenIds = Array.isArray(neuM.personen)
    ? new Set(neuM.personen.filter(istObjekt).map((p) => idSchluessel(p.id)).filter((x) => x !== null))
    : null;
  for (const k of keys) {
    const e = w[k];
    const f = pruefeRotationEintrag(e, { einheiten: neuM.einheiten });
    if (f) return { grund: f };
    const pidKey = idSchluessel(e.personId);
    if (personenIds && (pidKey === null || !personenIds.has(pidKey))) return { grund: "Rotation: die Person gehört nicht zum Betrieb." };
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
  const bleibt = new Set(neuM.einheiten.filter(istObjekt).map((e) => idSchluessel(e.id)).filter((x) => x !== null));
  const eintraege = rotationListe(neuM.rotationen !== undefined ? neuM.rotationen : altM.rotationen);
  if (!eintraege.length) return {};
  for (const e of altM.einheiten.filter(istObjekt)) {
    const eid = idSchluessel(e.id);
    if (eid === null || bleibt.has(eid)) continue;
    const n = rotationVerweise(eintraege, eid);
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
  const ziel = idSchluessel(einheitId);
  if (ziel === null) return 0;
  const l = Array.isArray(w) ? w.filter(istObjekt) : rotationListe(w);
  return l.filter((e) => idSchluessel(e.einheitId) === ziel).length;
}

/**
 * Die Einheit, in der eine Person an einem Tag eingesetzt ist (Einsatz vor bestätigter Zugehörigkeit), oder null.
 * @param {any} w
 * @param {string} personId
 * @param {string} tag
 * @param {ReturnType<typeof rotationIndex> | null} [index]
 */
export function einheitAm(w, personId, tag, index = null) {
  if (idSchluessel(personId) === null || !echterTag(tag)) return null;
  let bestEinsatz = null;
  let bestZug = null;
  if (index) {
    const entry = index.nachPerson.get(personId);
    if (!entry) return null;
    const es = entry.einsaetze;
    for (let i = 0; i < es.length; i += 1) {
      const e = es[i];
      if (e.von <= tag && e.bis >= tag) {
        if (!bestEinsatz || e.von >= bestEinsatz.von) bestEinsatz = e;
      }
    }
    if (bestEinsatz) return bestEinsatz.einheitId;
    const zs = entry.wirksamZug;
    for (let i = 0; i < zs.length; i += 1) {
      const e = zs[i];
      if (e.von <= tag && (e.bis === undefined || e.bis === null || e.bis >= tag)) {
        if (!bestZug || e.von >= bestZug.von) bestZug = e;
      }
    }
    return bestZug ? bestZug.einheitId : null;
  }
  if (!istObjekt(w)) return null;
  const werte = Object.values(w);
  for (let i = 0; i < werte.length; i += 1) {
    const e = werte[i];
    if (!istObjekt(e) || e.personId !== personId || e.art === "ziel" || !idOk(e.einheitId) || !echterTag(e.von) || !(e.von <= tag)) continue;
    if (e.art === "einsatz") {
      if (echterTag(e.bis) && e.bis >= e.von && e.bis >= tag && (!bestEinsatz || e.von >= bestEinsatz.von)) bestEinsatz = e;
    } else if (!bestEinsatz && rotationWirksam(e) && (e.bis === undefined || e.bis === null || e.bis >= tag)) {
      if (!bestZug || e.von >= bestZug.von) bestZug = e;
    }
  }
  if (bestEinsatz) return bestEinsatz.einheitId;
  return bestZug ? bestZug.einheitId : null;
}

/**
 * Einsatzbereich aus der Rotation für die Bereichsrechnung (E-15, engine/bereich.mjs): nur bei aktivem Modul, sonst
 * null. Die Modulabfrage bleibt hier im Modul (G10, pruefungen/modul-kern-nachtrag.test.js N7).
 * @param {any} m Betrieb @param {string} personId @param {string} tag
 */
export function einsatzEinheitRotation(m, personId, tag, index = null) {
  return m && modulAktiv(m, "rotation") ? einheitAm(m.rotationen, personId, tag, index) : null;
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
    if (!rotationWirksam(e) || !echterTag(e.von)) continue;
    if (e.art === "einsatz" && !echterTag(e.bis)) continue;
    if (e.bis !== undefined && e.bis !== null && (!echterTag(e.bis) || e.bis < e.von)) continue;
    const art = e.art === "einsatz" ? "einsatz" : "wechsel";
    const seg = { art, von: e.von, bis: e.bis === undefined || e.bis === null ? "9999-12-31" : e.bis, einheitId: String(e.einheitId) };
    const k = String(e.personId);
    if (!je.has(k)) je.set(k, []);
    /** @type {any[]} */ (je.get(k)).push(seg);
  }
  for (const [k, l] of je) if (l.length > UEBER_JE_PERSON_MAX) je.set(k, l.sort((a, b) => (a.von < b.von ? -1 : a.von > b.von ? 1 : 0)).slice(-UEBER_JE_PERSON_MAX));
  return je;
}

/**
 * Interne Berechnung der Überschneidungen, optional auf `personId` und `tag` eingegrenzt.
 * @param {any} w
 * @param {{ personId?: string | number | null, tag?: string | null }} [o]
 * @returns {{ personId: string, datum: string, einheiten: string[] }[]}
 */
function rotationUeberschneidungenIntern(w, { personId, tag } = {}) {
  if (!istObjekt(w)) return [];
  const pidFilter = personId !== undefined ? idSchluessel(personId) : undefined;
  if (personId !== undefined && pidFilter === null) return [];
  if (tag !== undefined && !echterTag(tag)) return [];
  /** @type {Map<string, any[]>} */
  const jePerson = new Map();
  const werte = Object.values(w);
  for (let i = 0; i < werte.length; i += 1) {
    const e = werte[i];
    if (!istObjekt(e) || e.art !== "einsatz") continue;
    const pid = idSchluessel(e.personId);
    if (pid === null || !idOk(e.einheitId) || !echterTag(e.von) || !echterTag(e.bis) || e.bis < e.von) continue;
    if (pidFilter !== undefined && pid !== pidFilter) continue;
    if (tag !== undefined && (e.von > tag || e.bis < tag)) continue;
    let l = jePerson.get(pid);
    if (!l) {
      l = [];
      jePerson.set(pid, l);
    }
    l.push(e);
  }
  const aus = [];
  for (const einsaetze of jePerson.values()) {
    if (einsaetze.length < 2) continue;
    einsaetze.sort((a, b) => (a.von < b.von ? -1 : a.von > b.von ? 1 : 0));
    for (let i = 0; i < einsaetze.length; i += 1) {
      const a = einsaetze[i];
      for (let j = i + 1; j < einsaetze.length; j += 1) {
        const b = einsaetze[j];
        if (b.von > a.bis) break;
        const von = a.von > b.von ? a.von : b.von;
        const bis = a.bis < b.bis ? a.bis : b.bis;
        if (von <= bis && (tag === undefined || (von <= tag && tag <= bis))) {
          const e0 = a.einheitId;
          const e1 = b.einheitId;
          aus.push({ personId: a.personId, datum: von, einheiten: e0 <= e1 ? [e0, e1] : [e1, e0] });
        }
      }
    }
  }
  return aus.sort((x, y) => (x.personId < y.personId ? -1 : x.personId > y.personId ? 1
    : x.datum < y.datum ? -1 : x.datum > y.datum ? 1
    : x.einheiten.join("|") < y.einheiten.join("|") ? -1 : x.einheiten.join("|") > y.einheiten.join("|") ? 1 : 0));
}

/**
 * Einmaliger O(E log k)-Index aller zeitlichen Überschneidungen je Person.
 * Enthält das exakte Schnittintervall `[von, bis]`, sodass Tagesabfragen in
 * `rotationBefunde(..., { index })` in O(k_p) statt O(E) laufen.
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} w
 * @returns {{ nachPerson: Map<string, { personId: any, von: string, bis: string, einheiten: string[] }[]> }}
 */
export function rotationUeberschneidungenIndex(w) {
  /** @type {Map<string, { personId: any, von: string, bis: string, einheiten: string[] }[]>} */
  const nachPerson = new Map();
  if (!istObjekt(w)) return { nachPerson };
  /** @type {Map<string, any[]>} */
  const jePerson = new Map();
  const werte = Object.values(w);
  for (let i = 0; i < werte.length; i += 1) {
    const e = werte[i];
    if (!istObjekt(e) || e.art !== "einsatz") continue;
    const pid = idSchluessel(e.personId);
    if (pid === null || !idOk(e.einheitId) || !echterTag(e.von) || !echterTag(e.bis) || e.bis < e.von) continue;
    let l = jePerson.get(pid);
    if (!l) {
      l = [];
      jePerson.set(pid, l);
    }
    l.push(e);
  }
  for (const [pid, einsaetze] of jePerson.entries()) {
    if (einsaetze.length < 2) continue;
    einsaetze.sort((a, b) => (a.von < b.von ? -1 : a.von > b.von ? 1 : 0));
    /** @type {{ personId: any, von: string, bis: string, einheiten: string[] }[]} */
    const ueber = [];
    for (let i = 0; i < einsaetze.length; i += 1) {
      const a = einsaetze[i];
      for (let j = i + 1; j < einsaetze.length; j += 1) {
        const b = einsaetze[j];
        if (b.von > a.bis) break;
        const von = a.von > b.von ? a.von : b.von;
        const bis = a.bis < b.bis ? a.bis : b.bis;
        if (von <= bis) {
          const e0 = a.einheitId;
          const e1 = b.einheitId;
          ueber.push({ personId: a.personId, von, bis, einheiten: e0 <= e1 ? [e0, e1] : [e1, e0] });
        }
      }
    }
    if (ueber.length) {
      ueber.sort((x, y) => (x.von < y.von ? -1 : x.von > y.von ? 1
        : x.einheiten.join("|") < y.einheiten.join("|") ? -1 : x.einheiten.join("|") > y.einheiten.join("|") ? 1 : 0));
      nachPerson.set(pid, ueber);
    }
  }
  return { nachPerson };
}

/**
 * Überschneidungen: je Person zwei Einsätze, die sich an einem Tag überlappen.
 * Gruppiert nach Person und sortiert nach Beginn: O(E log k) statt O(E²).
 * @param {any} w
 * @returns {{ personId: string, datum: string, einheiten: string[] }[]}
 */
export function rotationUeberschneidungen(w) {
  return rotationUeberschneidungenIntern(w);
}

/**
 * Hinweise zu Überschneidungen (Regel ROTATION-UEBERSCHNEIDUNG-01). Inaktives Modul → keine.
 * Mit `personId`/`tag` nur Überschneidungen dieser Person bzw. an diesem Tag; ohne beide Filter
 * alle Überschneidungen des Betriebs. Der Text nennt keine Person, nur Tag und Sachverhalt.
 * @param {any} m
 * @param {{ module?: readonly any[], personId?: string | number | null, tag?: string | null, index?: ReturnType<typeof rotationUeberschneidungenIndex> | null }} [o]
 * @returns {any[]}
 */
export function rotationBefunde(m, { module = BRANCHENMODULE, personId, tag, index = null } = {}) {
  if (!modulAktiv(m, "rotation", module)) return [];
  const regel = rotationBasisRegel();
  let treffer;
  if (index && index.nachPerson instanceof Map) {
    if (tag !== undefined && !echterTag(tag)) return [];
    const pidFilter = personId !== undefined ? idSchluessel(personId) : undefined;
    if (personId !== undefined && pidFilter === null) return [];
    if (pidFilter !== undefined) {
      const listeP = index.nachPerson.get(pidFilter);
      if (!listeP || !listeP.length) return [];
      treffer = [];
      for (let i = 0; i < listeP.length; i += 1) {
        const u = listeP[i];
        if (tag === undefined || (u.von <= tag && tag <= u.bis)) {
          treffer.push({ personId: u.personId, datum: u.von, einheiten: u.einheiten });
        }
      }
    } else {
      treffer = [];
      for (const listeP of index.nachPerson.values()) {
        for (let i = 0; i < listeP.length; i += 1) {
          const u = listeP[i];
          if (tag === undefined || (u.von <= tag && tag <= u.bis)) {
            treffer.push({ personId: u.personId, datum: u.von, einheiten: u.einheiten });
          }
        }
      }
      treffer.sort((x, y) => (x.personId < y.personId ? -1 : x.personId > y.personId ? 1
        : x.datum < y.datum ? -1 : x.datum > y.datum ? 1
        : x.einheiten.join("|") < y.einheiten.join("|") ? -1 : x.einheiten.join("|") > y.einheiten.join("|") ? 1 : 0));
    }
  } else {
    treffer = rotationUeberschneidungenIntern(m.rotationen, { personId, tag });
  }
  return treffer
    .map((u) => {
      const datum = typeof tag === "string" ? tag : u.datum;
      return alsEinteilungsBefund(regel, { zustand: "verletzt",
        text: u.einheiten[0] === u.einheiten[1]
          ? `Eine Person hat am ${datum} zwei sich überschneidende Einsätze in derselben Einheit`
          : `Eine Person ist am ${datum} in zwei Einheiten eingesetzt` });
    })
    .filter(Boolean);
}

/**
 * Checkliste der Ziele einer Person (X3 b). Erfüllt, wenn ein abgeschlossener
 * Einsatz (bis vor dem Stichtag) in der Einheit liegt.
 * @param {any} w
 * @param {string} personId
 * @param {string} heute
 * @param {ReturnType<typeof rotationIndex> | null} [index]
 * @returns {{ id: string, einheitId: string, pflicht: boolean, erfuellt: boolean }[]}
 */
export function rotationZiele(w, personId, heute, index = null) {
  if (idSchluessel(personId) === null || !echterTag(heute)) return [];
  let einsaetze;
  let ziele;
  if (index) {
    const entry = index.nachPerson.get(personId);
    if (!entry || !entry.ziele.length) return [];
    einsaetze = entry.einsaetze;
    ziele = entry.ziele.slice();
  } else {
    einsaetze = [];
    ziele = [];
    if (istObjekt(w)) {
      const werte = Object.values(w);
      for (let i = 0; i < werte.length; i += 1) {
        const e = werte[i];
        if (!istObjekt(e) || e.personId !== personId || !idOk(e.einheitId)) continue;
        if (e.art === "einsatz" && echterTag(e.von) && echterTag(e.bis) && e.bis >= e.von) einsaetze.push(e);
        else if (e.art === "ziel" && idOk(e.id)) ziele.push(e);
      }
    }
    if (!ziele.length) return [];
  }
  const heuteOk = echterTag(heute);
  const erfuellteEinheiten = new Set();
  for (let i = 0; i < einsaetze.length; i += 1) {
    const e = einsaetze[i];
    if (heuteOk && echterTag(e.bis) && e.bis < heute) erfuellteEinheiten.add(e.einheitId);
  }
  return ziele
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((z) => ({ id: z.id, einheitId: z.einheitId, pflicht: z.pflicht !== false,
      erfuellt: erfuellteEinheiten.has(z.einheitId) }));
}

const VERSETZUNG_HINWEIS_DAUERHAFT =
  "Dauerhafter Wechsel der Zugehörigkeit — Versetzung nach § 99 BetrVG prüfen (Beteiligung des Betriebsrats).";
const VERSETZUNG_HINWEIS_WECHSEL_BEFRISTET =
  "Wechsel der Zugehörigkeit (befristet) — Versetzung nach § 99 BetrVG prüfen (Beteiligung des Betriebsrats).";
const VERSETZUNG_HINWEIS_MONAT =
  "Einsatz überschreitet die Dauer von einem Monat — Versetzung nach § 99 BetrVG prüfen (Beteiligung des Betriebsrats).";

const pad2 = (n) => String(n).padStart(2, "0");
const pad4 = (n) => String(n).padStart(4, "0");
const utcMs = (y, mIdx, d) => {
  const dt = new Date(0);
  dt.setUTCHours(0, 0, 0, 0);
  dt.setUTCFullYear(y, mIdx, d);
  return dt.getTime();
};
const tageImMonat = (y, m) => {
  const dt = new Date(0);
  dt.setUTCHours(0, 0, 0, 0);
  dt.setUTCFullYear(y, m, 0);
  return dt.getUTCDate();
};
const tagZuUtcMs = (s) => utcMs(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));

/**
 * Prüft nach BGB §§ 187 Abs. 2 S. 1, 188 Abs. 2–3 (§ 95 Abs. 3 S. 1 BetrVG),
 * ob ein befristeter Einsatz [von, bis] (beide Tage inklusive) die Dauer von
 * einem Kalendermonat überschreitet.
 * @param {string} von
 * @param {string} bis
 * @returns {boolean}
 */
export function einsatzUeberschreitetEinenMonat(von, bis) {
  if (!echterTag(von) || !echterTag(bis) || bis < von) return false;
  const y = Number(von.slice(0, 4));
  const m = Number(von.slice(5, 7));
  const d = Number(von.slice(8, 10));
  let ende;
  if (d === 1) {
    ende = `${pad4(y)}-${pad2(m)}-${pad2(tageImMonat(y, m))}`;
  } else {
    const ny = m === 12 ? y + 1 : y;
    const nm = m === 12 ? 1 : m + 1;
    const tageImZielMonat = tageImMonat(ny, nm);
    const endTag = d <= tageImZielMonat ? d - 1 : tageImZielMonat;
    ende = `${pad4(ny)}-${pad2(nm)}-${pad2(endTag)}`;
  }
  return bis > ende;
}

/**
 * Bewertet rein und ohne Nebenwirkungen, ob ein Rotationseintrag als
 * Versetzung nach § 99 BetrVG (RO-1 / RO-2) zu prüfen ist.
 * @param {any} e
 * @returns {Readonly<{ versetzungRelevant: boolean, grund: "dauerhafter_wechsel"|"dauer_ueber_ein_monat"|null, paragraph: "§ 99 BetrVG"|null, dauerTage: number|null, hinweis: string|null }>}
 */
export function rotationVersetzungPruefen(e) {
  const nichtRelevant = Object.freeze({
    versetzungRelevant: false,
    grund: null,
    paragraph: null,
    dauerTage: null,
    hinweis: null,
  });
  if (!istObjekt(e)) return nichtRelevant;
  if (e.art === "zugehoerigkeit" && echterTag(e.von)) {
    const hatBis = e.bis !== undefined && e.bis !== null && e.bis !== "";
    if (hatBis) {
      if (!echterTag(e.bis) || e.bis < e.von) return nichtRelevant;
      const dauerTage = Math.round((tagZuUtcMs(e.bis) - tagZuUtcMs(e.von)) / 86_400_000) + 1;
      return Object.freeze({
        versetzungRelevant: true,
        grund: "dauerhafter_wechsel",
        paragraph: "§ 99 BetrVG",
        dauerTage,
        hinweis: VERSETZUNG_HINWEIS_WECHSEL_BEFRISTET,
      });
    }
    return Object.freeze({
      versetzungRelevant: true,
      grund: "dauerhafter_wechsel",
      paragraph: "§ 99 BetrVG",
      dauerTage: null,
      hinweis: VERSETZUNG_HINWEIS_DAUERHAFT,
    });
  }
  if (e.art === "einsatz" && echterTag(e.von) && echterTag(e.bis) && e.bis >= e.von) {
    const dauerTage = Math.round((tagZuUtcMs(e.bis) - tagZuUtcMs(e.von)) / 86_400_000) + 1;
    if (einsatzUeberschreitetEinenMonat(e.von, e.bis)) {
      return Object.freeze({
        versetzungRelevant: true,
        grund: "dauer_ueber_ein_monat",
        paragraph: "§ 99 BetrVG",
        dauerTage,
        hinweis: VERSETZUNG_HINWEIS_MONAT,
      });
    }
    return Object.freeze({ versetzungRelevant: false, grund: null, paragraph: null, dauerTage, hinweis: null });
  }
  return nichtRelevant;
}

/**
 * Listet alle nach § 99 BetrVG prüfpflichtigen Rotationen deterministisch sortiert (von, id).
 * @param {any} w
 */
export function rotationVersetzungen(w) {
  const aus = [];
  for (const e of rotationListe(w)) {
    if (!idOk(e.id) || !idOk(e.personId) || !idOk(e.einheitId)) continue;
    const pruefung = rotationVersetzungPruefen(e);
    if (!pruefung.versetzungRelevant) continue;
    aus.push(Object.freeze({
      id: e.id,
      personId: e.personId,
      art: e.art,
      einheitId: e.einheitId,
      von: e.von,
      bis: typeof e.bis === "string" && e.bis.length > 0 ? e.bis : null,
      pruefung,
    }));
  }
  return aus.sort((a, b) => (
    a.von < b.von ? -1 : a.von > b.von ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  ));
}

/**
 * Erzeugt eine PII-minimierte Vorlage für den Mitbestimmungs-Workflow (§ 99 BetrVG).
 * Enthält bewusst keine Personennamen, E-Mail-Adressen oder Personenkennungen.
 * @param {any} e
 * @param {{ einheitName?: string } | null | undefined} [opt]
 */
export function rotationMitbestimmungVorlage(e, opt = {}) {
  const pruefung = rotationVersetzungPruefen(e);
  if (!pruefung.versetzungRelevant || !idOk(e.id) || !idOk(e.einheitId)) return null;
  const einheitId = e.einheitId.trim();
  if (!einheitId || einheitId === "ALLE" || einheitId.includes(":")) return null;
  const rawName = opt && typeof opt === "object" && !Array.isArray(opt) ? opt.einheitName : undefined;
  const einheitText = typeof rawName === "string" && rawName.trim().length > 0
    ? `${rawName.trim().slice(0, 80)} (${einheitId})`
    : einheitId;
  const bis = typeof e.bis === "string" && e.bis.length > 0 ? e.bis : null;
  const artText = e.art === "zugehoerigkeit"
    ? (bis ? "Befristeter Wechsel der Zugehörigkeit" : "Dauerhafter Wechsel der Zugehörigkeit")
    : "Befristeter Einsatz (> 1 Monat)";
  const zeitraum = bis ? `vom ${e.von} bis ${bis}` : `ab ${e.von} (offen)`;
  return Object.freeze({
    gegenstand: "vereinbarung",
    rechtsgrundlage: "§ 99 BetrVG",
    geltung: `einheit:${einheitId}`,
    titel: `${artText} — § 99 BetrVG (${einheitText})`,
    beschreibung: `${artText} in Einheit ${einheitText} ${zeitraum}. ${pruefung.hinweis}`,
    rotationId: e.id,
    von: e.von,
    bis,
    /* Bewusst literal false statt Import aus mitbestimmung-workflow.mjs, damit der initiale Client-Chunk nicht monatsabschluss.mjs zieht. */
    genehmigtDurchZeitablauf: false,
  });
}
