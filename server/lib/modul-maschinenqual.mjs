/* ==========================================================================
   MODUL MASCHINENQUAL — Maschinenqualifikationen (WP-19, Strang C)

   Nach der Entscheidungsmatrix (Empfehlungen, vorläufig bis zur
   Nutzerentscheidung):
     M1 a  keine neue Struktur: Eine Maschinenqualifikation ist eine
           Kompetenz der Art „geraet", deren betriebsmittelId auf eine
           Anlage zeigt (server/lib/modul-anlagen.mjs). Die Matrix
           Person × Anlage liest die bestehenden Kompetenznachweise.
     M2 a  Wiederholung (Unterweisung) jährlich als Vorgabe der Vorlage,
           vom Betrieb änderbar (§ 12 BetrSichV, § 12 ArbSchG — zu prüfen).
     M3 a  befähigte Person (Prüfungen an Arbeitsmitteln, § 2 Abs. 6
           BetrSichV, TRBS 1203 — zu prüfen) als Merkmal der Kompetenz
           `befaehigtePerson: true`; sie zählt nicht als Bedienung.

   Qualifizierte Besetzung je Anlage ist die vorläufige Registerregel
   MASCHQUAL-BESETZUNG-01 (höchstens Hinweis). Wirkt nur, wenn das Modul
   aktiv ist — und damit auch „anlagen" (Abhängigkeit in der Registry).

   Der Stand einer Kompetenz (kompetenzStand) wird hereingereicht: Er liegt
   heute in src/regelwerk.js und nach WP-22 in server/lib/regelwerk.mjs —
   eine Rechnung, nicht zwei.

   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { modulAktiv, BRANCHENMODULE } from "./branchenmodule.mjs";
import { REGELN_BRANCHEN, alsEinteilungsBefund } from "./branchenkatalog.mjs";
import { istAnlage, anlagenBedarf, anlagenIndex } from "./modul-anlagen.mjs";

/** Vorgabe der Wiederholung in Monaten (M2 a, vorläufig). */
export const MASCHQUAL_WIEDERHOLUNG_MONATE = 12;
const REGEL_ID = "MASCHQUAL-BESETZUNG-01";
const RANG = { gueltig: 3, laeuft_ab: 2, abgelaufen: 1, fehlt: 0 };
let BASIS_REGEL = null;
const basisRegel = () => {
  if (!BASIS_REGEL) {
    BASIS_REGEL = REGELN_BRANCHEN.find((r) => r.id === REGEL_ID) || null;
    if (!BASIS_REGEL) throw new Error(`${REGEL_ID} fehlt im Branchenkatalog.`);
  }
  return BASIS_REGEL;
};

/** @typedef {(kompetenz: any, nachweis: any, datum: string) => { stand: string, bis?: string|null }} StandFn */

const liste = (w) => (Array.isArray(w) ? w.filter((x) => x && typeof x === "object") : []);
const idSchluessel = (id) => (typeof id === "string" ? (id ? id : null) : typeof id === "number" && Number.isFinite(id) ? String(id) : null);

/**
 * Vorlage einer Kompetenz für eine Anlage.
 * @param {any} anlage
 * @param {{ befaehigt?: boolean }} [o]
 */
export function maschinenKompetenzVorlage(anlage, { befaehigt = false } = {}) {
  return { name: `${befaehigt ? "Befähigte Person" : "Bedienung"} ${anlage.name}`, art: "geraet",
    betriebsmittelId: anlage.id, wiederholungMonate: MASCHQUAL_WIEDERHOLUNG_MONATE, befaehigtePerson: befaehigt,
    stufe: "", freigabeStelle: "", grundlage: befaehigt ? "§ 2 Abs. 6 BetrSichV, TRBS 1203 (zu prüfen)" : "§ 12 BetrSichV (zu prüfen)",
    pflichtFuer: [], zugedacht: [] };
}

/**
 * Prüft die Felder, die dieses Modul an einer Kompetenz liest. Liefert den Grund oder null.
 * @param {any} k
 * @returns {string | null}
 */
export function pruefeMaschinenKompetenz(k) {
  if (!k || typeof k !== "object") return null;
  const name = String(k.name || k.id || "Kompetenz").slice(0, 60);
  if (k.befaehigtePerson !== undefined && typeof k.befaehigtePerson !== "boolean")
    return `Kompetenz ${name}: „befähigte Person“ ist Ja oder Nein.`;
  const w = k.wiederholungMonate;
  if (w !== undefined && w !== null && w !== "" && (typeof w !== "number" || !Number.isInteger(w) || w < 1 || w > 120))
    return `Kompetenz ${name}: Wiederholung in ganzen Monaten von 1 bis 120.`;
  return null;
}

/** Bedienungskompetenzen je Anlage (ohne befähigte Person). */
function kompetenzenJeAnlage(m) {
  const anlagen = [];
  /** @type {Map<string, any[]>} */
  const je = new Map();
  const bm = Array.isArray(m && m.betriebsmittel) ? m.betriebsmittel : [];
  for (let i = 0; i < bm.length; i += 1) {
    const a = bm[i];
    if (!istAnlage(a)) continue;
    anlagen.push(a);
    const key = idSchluessel(a.id);
    if (key !== null && !je.has(key)) je.set(key, []);
  }
  const komps = Array.isArray(m && m.kompetenzen) ? m.kompetenzen : [];
  for (let i = 0; i < komps.length; i += 1) {
    const k = komps[i];
    if (!k || typeof k !== "object" || k.art !== "geraet" || k.befaehigtePerson === true) continue;
    const key = idSchluessel(k.betriebsmittelId);
    const arr = key !== null ? je.get(key) : undefined;
    if (arr) arr.push(k);
  }
  return { anlagen, je };
}

/**
 * Einmaliger Index der Maschinenqualifikationen eines Betriebs (wie bereitschaftIndex in W67).
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} m
 */
export function maschinenqualIndex(m) {
  const { anlagen, je } = kompetenzenJeAnlage(m);
  /** @type {Map<string, any[]>} */
  const kompZuAnlage = new Map();
  for (let i = 0; i < anlagen.length; i += 1) {
    const a = anlagen[i];
    const anlageKey = idSchluessel(a.id);
    if (anlageKey === null) continue;
    const ks = je.get(anlageKey) || [];
    for (let j = 0; j < ks.length; j += 1) {
      const k = ks[j];
      const kKey = idSchluessel(k.id);
      if (kKey === null) continue;
      let arr = kompZuAnlage.get(kKey);
      if (!arr) {
        arr = [];
        kompZuAnlage.set(kKey, arr);
      }
      arr.push({ k, anlageId: a.id, anlageKey });
    }
  }
  return {
    anlagen,
    je,
    kompZuAnlage,
    anlagenIdx: anlagenIndex(m),
    leerCacheJeStand: new WeakMap(),
    merkmaleJeStand: new WeakMap(),
    befundCacheJePersonen: new WeakMap(),
  };
}

/** Hat die Rolle die Kompetenznachweise dieser Person bekommen? Beschäftigte und Schichtverantwortung bekommen
    die der anderen nicht (Positivkatalog, RECHTEMATRIX): Dann ist der Stand unbekannt, nie „fehlt". */
const nachweiseBekannt = (p) => !!p && Array.isArray(p.kompetenzNachweise);
const UNBEKANNT = Object.freeze({ stand: "unbekannt", bis: null, kompetenzId: null });

/* M-MQ-1 (Betreiberentscheidung 2026-11-30): Ein fehlendes Feld `kompetenzNachweise` heißt zweierlei — bei eingeschränkter
   Sicht „nicht ausgeliefert“ (unbekannt, bleibt „nicht bewertbar“), bei vollständiger Sicht „keine Nachweise“ (fehlt).
   Vollständig ist die Sicht nur für die Rollen, denen der Server die Kompetenznachweise JEDER Person ungekürzt gibt
   (server/lib/sicht.mjs: Planung und Leitung über VOLL_PERSON, Betriebsrat über FREMD_BETRIEBSRAT). Beschäftigte
   (nur eigene), Schichtverantwortung (nur Bereich und Pool), Kundenrolle und Unbekanntes: nicht vollständig (fail-closed).
   pruefungen/modul-maschinenqual.test.js gleicht die Liste mit bestandFuerRolle ab. Am Server liegt der gespeicherte
   Stand vor; die Befunde (maschinenqualBefunde) bleiben unverändert vorsichtig. */
export const NACHWEISE_VOLLSTAENDIG_ROLLEN = Object.freeze(["leitung", "planer", "betriebsrat"]);

/** Bekommt die Rolle die Kompetenznachweise aller Personen vollständig? @param {any} rolle */
export function nachweiseVollstaendigFuer(rolle) {
  return typeof rolle === "string" && NACHWEISE_VOLLSTAENDIG_ROLLEN.includes(rolle);
}

/**
 * Der Betrieb für Matrix und Merkmale bei vollständiger Sicht: Personen ohne Feld `kompetenzNachweise` tragen eine leere
 * Liste (keine Nachweise ⇒ „fehlt“). Ohne vollständige Sicht unverändert (unbekannt ⇒ „nicht bewertbar“). Ein vorhandenes,
 * aber unlesbares Feld bleibt unbekannt. Liefert keine weiteren Personendaten, nur die leere Liste.
 * @param {any} m
 * @param {boolean} vollstaendig
 */
export function mitVollstaendigenNachweisen(m, vollstaendig) {
  if (vollstaendig !== true || !m || typeof m !== "object" || !Array.isArray(m.personen)) return m;
  return { ...m, personen: m.personen.map((p) => (p && typeof p === "object" && !Array.isArray(p)
    && !Object.prototype.hasOwnProperty.call(p, "kompetenzNachweise") ? { ...p, kompetenzNachweise: [] } : p)) };
}

/** Bester Stand einer Person über die Kompetenzen einer Anlage (ohne unnötige Zwischenlisten). */
function besterStand(p, kompetenzen, datum, stand, leerCache = null) {
  if (!nachweiseBekannt(p)) return { ...UNBEKANNT };
  const nachweise = p && Array.isArray(p.kompetenzNachweise) ? p.kompetenzNachweise : [];
  let best = null;
  if (nachweise.length === 0) {
    for (const k of kompetenzen) {
      let s = leerCache ? leerCache.get(k) : undefined;
      if (s === undefined) {
        s = stand(k, null, datum);
        if (leerCache) leerCache.set(k, s);
      }
      if (!best || (RANG[s.stand] || 0) > (RANG[best.stand] || 0)) best = { stand: s.stand, bis: s.bis || null, kompetenzId: k.id };
    }
    return best;
  }
  for (const k of kompetenzen) {
    const kKey = idSchluessel(k.id);
    let treffer = 0;
    for (let i = 0; i < nachweise.length; i += 1) {
      const n = nachweise[i];
      if (!n || typeof n !== "object" || kKey === null || idSchluessel(n.kompetenzId) !== kKey) continue;
      treffer += 1;
      const s = stand(k, n, datum);
      if (!best || (RANG[s.stand] || 0) > (RANG[best.stand] || 0)) best = { stand: s.stand, bis: s.bis || null, kompetenzId: k.id };
    }
    if (treffer === 0) {
      let s = leerCache ? leerCache.get(k) : undefined;
      if (s === undefined) {
        s = stand(k, null, datum);
        if (leerCache) leerCache.set(k, s);
      }
      if (!best || (RANG[s.stand] || 0) > (RANG[best.stand] || 0)) best = { stand: s.stand, bis: s.bis || null, kompetenzId: k.id };
    }
  }
  return best;
}

/**
 * Matrix Person × Anlage. Zelle null: für die Anlage ist keine Qualifikation hinterlegt.
 * @param {any} m
 * @param {string} datum
 * @param {StandFn} stand
 */
export function qualifikationsMatrix(m, datum, stand) {
  const { anlagen, je } = kompetenzenJeAnlage(m);
  const personen = liste(m && m.personen).filter((p) => !p.anonym && !(p.austritt && p.austritt < datum));
  const leerCache = new Map();
  return {
    anlagen: anlagen.map((a) => ({ id: a.id, name: a.name })),
    zeilen: personen.map((p) => ({ personId: p.id, name: `${p.vorname || ""} ${p.nachname || ""}`.trim(),
      zellen: Object.fromEntries(anlagen.map((a) => {
        const key = idSchluessel(a.id);
        const ks = key !== null ? (je.get(key) || []) : [];
        return [a.id, ks.length ? besterStand(p, ks, datum, stand, leerCache) : null];
      })) })),
  };
}

/** Hilfsfunktion: Single-pass-Berechnung der Anlagen-Merkmale einer Person. */
function anlagenMerkmaleEinmal(anlagen, je, kompZuAnlage, p, datum, stand, leerCache, immerGueltig) {
  if (!nachweiseBekannt(p)) return null;
  const nachweise = p.kompetenzNachweise;
  if (nachweise.length === 0) {
    if (immerGueltig && immerGueltig.size === 0) return [];
    const aus = [];
    for (let i = 0; i < anlagen.length; i += 1) {
      const a = anlagen[i];
      const aKey = idSchluessel(a.id);
      if (aKey === null) continue;
      if (immerGueltig ? immerGueltig.has(aKey) : false) {
        aus.push(`anlage:${a.id}`);
        continue;
      }
      const ks = je.get(aKey);
      if (!ks || !ks.length) continue;
      for (let j = 0; j < ks.length; j += 1) {
        const k = ks[j];
        let s = leerCache ? leerCache.get(k) : undefined;
        if (s === undefined) {
          s = stand(k, null, datum);
          if (leerCache) leerCache.set(k, s);
        }
        if (s && (s.stand === "gueltig" || s.stand === "laeuft_ab")) {
          aus.push(`anlage:${a.id}`);
          break;
        }
      }
    }
    return aus;
  }
  const treffer = immerGueltig && immerGueltig.size ? new Set(immerGueltig) : new Set();
  for (let i = 0; i < nachweise.length; i += 1) {
    const n = nachweise[i];
    if (!n || typeof n !== "object") continue;
    const nKey = idSchluessel(n.kompetenzId);
    if (nKey === null) continue;
    const eintraege = kompZuAnlage.get(nKey);
    if (!eintraege) continue;
    for (let j = 0; j < eintraege.length; j += 1) {
      const { k, anlageKey } = eintraege[j];
      if (treffer.has(anlageKey)) continue;
      const s = stand(k, n, datum);
      if (s && (s.stand === "gueltig" || s.stand === "laeuft_ab")) treffer.add(anlageKey);
    }
  }
  if (!immerGueltig) {
    for (let i = 0; i < anlagen.length; i += 1) {
      const a = anlagen[i];
      const aKey = idSchluessel(a.id);
      if (aKey === null || treffer.has(aKey)) continue;
      const ks = je.get(aKey);
      if (!ks || !ks.length) continue;
      for (let j = 0; j < ks.length; j += 1) {
        const k = ks[j];
        let s = leerCache ? leerCache.get(k) : undefined;
        if (s === undefined) {
          s = stand(k, null, datum);
          if (leerCache) leerCache.set(k, s);
        }
        if (s && (s.stand === "gueltig" || s.stand === "laeuft_ab")) {
          treffer.add(aKey);
          break;
        }
      }
    }
  }
  if (treffer.size === 0) return [];
  const aus = [];
  for (let i = 0; i < anlagen.length; i += 1) {
    const a = anlagen[i];
    const aKey = idSchluessel(a.id);
    if (aKey !== null && treffer.has(aKey)) aus.push(`anlage:${a.id}`);
  }
  return aus;
}

/* Vorberechneter Anlagen-Index für eine Person (gleiche Logik wie anlagenMerkmale). */
function anlagenMerkmaleAusIndex(anlagen, je, p, datum, stand, leerCache = null) {
  if (!nachweiseBekannt(p)) return null;
  const aus = [];
  for (const a of anlagen) {
    const aKey = idSchluessel(a.id);
    if (aKey === null) continue;
    const s = besterStand(p, je.get(aKey) || [], datum, stand, leerCache);
    if (s && (s.stand === "gueltig" || s.stand === "laeuft_ab")) aus.push(`anlage:${a.id}`);
  }
  return aus;
}

/**
 * Merkmale „anlage:<id>" einer Person: gültige (auch bald ablaufende) Bedienungskompetenz.
 * Sind die Kompetenznachweise der Person nicht ausgeliefert, ist die Antwort null (unbekannt).
 * @param {any} m
 * @param {any} p
 * @param {string} datum
 * @param {StandFn} stand
 * @returns {string[] | null}
 */
export function anlagenMerkmale(m, p, datum, stand) {
  if (!nachweiseBekannt(p)) return null;
  const { anlagen, je } = kompetenzenJeAnlage(m);
  return anlagenMerkmaleAusIndex(anlagen, je, p, datum, stand);
}

/**
 * Befunde zur qualifizierten Besetzung der laufenden Anlagen eines Dienstes.
 * Inaktives Modul → keine Befunde.
 * @param {any} m
 * @param {string} datum
 * @param {string} dienstId
 * @param {any[]} personen die im Dienst Eingeteilten (Personen des Betriebs)
 * @param {{ auswerten: (regel: any, kontext: any) => any, stand: StandFn, module?: readonly any[], index?: ReturnType<typeof maschinenqualIndex> | null }} o
 */
export function maschinenqualBefunde(m, datum, dienstId, personen, { auswerten, stand, module = BRANCHENMODULE, index = null }) {
  if (!modulAktiv(m, "maschinenqual", module)) return [];
  if (typeof auswerten !== "function" || typeof stand !== "function")
    throw new Error("maschinenqualBefunde: Auswertung oder Kompetenzstand fehlt.");
  const basis = basisRegel();
  if (index && Array.isArray(personen)) {
    let nachDienst = index.befundCacheJePersonen.get(personen);
    if (!nachDienst) {
      nachDienst = new Map();
      index.befundCacheJePersonen.set(personen, nachDienst);
    }
    const cacheKey = `${datum}|${dienstId}`;
    const hit = nachDienst.get(cacheKey);
    if (hit && hit.stand === stand && hit.auswerten === auswerten) return hit.befunde;
  }
  const anlagen = index ? index.anlagen : null;
  const je = index ? index.je : null;
  const idxDaten = index || (() => {
    const kja = kompetenzenJeAnlage(m);
    /** @type {Map<string, any[]>} */
    const kza = new Map();
    for (let i = 0; i < kja.anlagen.length; i += 1) {
      const a = kja.anlagen[i];
      const anlageKey = idSchluessel(a.id);
      if (anlageKey === null) continue;
      const ks = kja.je.get(anlageKey) || [];
      for (let j = 0; j < ks.length; j += 1) {
        const k = ks[j];
        const kKey = idSchluessel(k.id);
        if (kKey === null) continue;
        let arr = kza.get(kKey);
        if (!arr) { arr = []; kza.set(kKey, arr); }
        arr.push({ k, anlageId: a.id, anlageKey });
      }
    }
    return { anlagen: kja.anlagen, je: kja.je, kompZuAnlage: kza, anlagenIdx: null };
  })();
  const anlListe = anlagen || idxDaten.anlagen;
  const jeMap = je || idxDaten.je;
  const bedarfAnlagen = anlagenBedarf(m, datum, dienstId, index ? index.anlagenIdx : null).anlagen;
  if (!bedarfAnlagen.length) return [];

  let hatBewertbare = false;
  for (let i = 0; i < bedarfAnlagen.length; i += 1) {
    const aKey = idSchluessel(bedarfAnlagen[i].id);
    if (aKey !== null && (jeMap.get(aKey) || []).length) { hatBewertbare = true; break; }
  }

  let imDienst = [];
  if (hatBewertbare) {
    const leerCache = new Map();
    const immerGueltig = new Set();
    for (let i = 0; i < anlListe.length; i += 1) {
      const a = anlListe[i];
      const aKey = idSchluessel(a.id);
      if (aKey === null) continue;
      const ks = jeMap.get(aKey);
      if (!ks || !ks.length) continue;
      for (let j = 0; j < ks.length; j += 1) {
        const k = ks[j];
        const s = stand(k, null, datum);
        leerCache.set(k, s);
        if (s && (s.stand === "gueltig" || s.stand === "laeuft_ab")) {
          immerGueltig.add(aKey);
          break;
        }
      }
    }
    const rawP = Array.isArray(personen) ? personen : [];
    for (let i = 0; i < rawP.length; i += 1) {
      const p = rawP[i];
      if (!p || typeof p !== "object") continue;
      imDienst.push({
        id: p.id,
        merkmale: anlagenMerkmaleEinmal(anlListe, jeMap, idxDaten.kompZuAnlage, p, datum, stand, leerCache, immerGueltig),
      });
    }
  }
  const aus = [];
  for (let i = 0; i < bedarfAnlagen.length; i += 1) {
    const a = bedarfAnlagen[i];
    const aKey = idSchluessel(a.id);
    const r = { ...basis, bezeichnung: `Qualifizierte Besetzung ${a.name}`,
      parameter: { anforderungen: [{ art: "anzahlMit", merkmal: `anlage:${a.id}`, min: a.soll }] } };
    let b;
    if (aKey === null || !(jeMap.get(aKey) || []).length)
      b = alsEinteilungsBefund(r, { zustand: "offen", text: `${a.name}: keine Qualifikation hinterlegt — nicht bewertbar` });
    else {
      const erg = auswerten(r, { personen: imDienst, datum });
      const status = erg && (erg.status || erg.zustand);
      b = status === "erfuellt" && a.offen
        ? alsEinteilungsBefund(r, { zustand: "offen", text: `${a.name}: Laufzeit unbekannt — nicht bewertbar` })
        : alsEinteilungsBefund(r, erg);
    }
    if (b) aus.push(b);
  }
  if (index && Array.isArray(personen)) {
    index.befundCacheJePersonen.get(personen).set(`${datum}|${dienstId}`, { stand, auswerten, befunde: aus });
  }
  return aus;
}

/**
 * Schreibweg: prüft die Felder dieses Moduls an Kompetenzen, die eine Anlage
 * betreffen oder `befaehigtePerson` tragen. Andere bleiben unberührt. Mit
 * `altM` nur Neues oder Geändertes streng (Review-Auflage 2).
 * @param {any} neuM
 * @param {any} [altM]
 * @returns {{ grund?: string }}
 */
export function maschinenqualZusammen(neuM, altM) {
  const anlagen = new Set();
  for (const a of liste(neuM && neuM.betriebsmittel)) {
    if (!istAnlage(a)) continue;
    const key = idSchluessel(a.id);
    if (key !== null) anlagen.add(key);
  }
  const vorher = new Map();
  for (const x of liste(altM && altM.kompetenzen)) {
    const key = idSchluessel(x.id);
    if (key !== null) vorher.set(key, JSON.stringify(x));
  }
  for (const k of liste(neuM && neuM.kompetenzen)) {
    const kKey = idSchluessel(k.id);
    if (kKey !== null && vorher.get(kKey) === JSON.stringify(k)) continue;
    const bmKey = idSchluessel(k.betriebsmittelId);
    if (k.befaehigtePerson === undefined && (bmKey === null || !anlagen.has(bmKey))) continue;
    const f = pruefeMaschinenKompetenz(k);
    if (f) return { grund: f };
  }
  return {};
}
