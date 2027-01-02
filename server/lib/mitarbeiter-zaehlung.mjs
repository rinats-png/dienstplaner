/* ==========================================================================
   MITARBEITERZÄHLUNG — kundenweit eindeutig, ohne Namens-Merge (§ 9, § 10)

   Rein, ohne Ablage, ohne Importzyklen (nutzt ./planer-zaehlung.mjs).
   Regeln (PREISARCHITEKTUR 2027):
     - Zählt aktive Vollzeit-, Teilzeit-, Minijob-, Aushilfs-, Azubi-,
       krankgeschriebene und im Urlaub befindliche aktive Mitarbeitende.
     - Schließt aus: Ausgeschiedene, Archivierte, Bewerber, verifizierte
       technische Testzugänge, ruhende Beschäftigungsverhältnisse.
     - Dedupliziert kundenweit (über Standorte, Qualifikationen, Rollen,
       Verträge und Planerrolle) via Union-Find über stabile IDs / exakte
       E-Mail — NIEMALS über identische Namen!
     - Erkennt kurzzeitige Archivierung + Reaktivierung als Anti-Umgehungs-Flag
       (setzt den Wachstumsschutz nicht zurück).
   ========================================================================== */

import { createHash } from "node:crypto";
import { personenRollenAm } from "./planer-zaehlung.mjs";

const TAG_MS = 86_400_000;
const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}/;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const tagKurz = (wert) => {
  if (typeof wert !== "string") return null;
  const treffer = TAG_MUSTER.exec(wert.trim());
  return treffer ? treffer[0] : null;
};
const tageDifferenz = (von, bis) => {
  const tv = tagKurz(von);
  const tb = tagKurz(bis);
  if (!tv || !tb) return null;
  const a = Date.UTC(Number(tv.slice(0, 4)), Number(tv.slice(5, 7)) - 1, Number(tv.slice(8, 10)));
  const b = Date.UTC(Number(tb.slice(0, 4)), Number(tb.slice(5, 7)) - 1, Number(tb.slice(8, 10)));
  return Math.round((b - a) / TAG_MS);
};
const emailNorm = (wert) => {
  if (typeof wert !== "string") return null;
  const s = wert.trim().toLowerCase();
  return s.length >= 3 && s.includes("@") ? s : null;
};
const nameNorm = (p) => {
  const voll = typeof p.name === "string" && p.name.trim()
    ? p.name
    : `${typeof p.vorname === "string" ? p.vorname : ""} ${typeof p.nachname === "string" ? p.nachname : ""}`;
  const n = voll.trim().toLowerCase().replace(/\s+/g, " ");
  return n || null;
};
const stabilerHash = (text) => `p_${createHash("sha256").update(String(text)).digest("hex").slice(0, 12)}`;

function inLueckeAm(p, tag) {
  if (!Array.isArray(p.luecken) || !tag) return false;
  for (const l of p.luecken) {
    if (!istObjekt(l)) continue;
    const von = tagKurz(l.von);
    const bis = tagKurz(l.bis);
    if (!von) continue;
    if (von <= tag && (!bis || tag <= bis)) return true;
  }
  return false;
}

/**
 * Klassifiziert eine Person am Stichtag für die tarifpflichtige Mitarbeiterzählung.
 * @param {any} p
 * @param {string} stichtag
 * @param {{ testZugaenge?: Set<string> }} [opts]
 * @returns {{ zaehlt: boolean, grund: string, kategorie: string|null }}
 */
function klassifizieren(p, stichtag, opts = {}) {
  if (!istObjekt(p)) return { zaehlt: false, grund: "ungueltig", kategorie: null };
  if (p.anonym === true) return { zaehlt: false, grund: "archiviert", kategorie: null };

  const testSet = opts.testZugaenge instanceof Set ? opts.testZugaenge : null;
  if ((p.technischerTestzugang === true && p.verifiziert === true) || (testSet && p.id && testSet.has(p.id))) {
    return { zaehlt: false, grund: "testzugang", kategorie: null };
  }

  const status = typeof p.status === "string" ? p.status.trim().toLowerCase() : "";
  const typ = typeof p.typ === "string" ? p.typ.trim().toLowerCase() : "";
  if (status === "bewerber" || typ === "bewerber" || p.rolle === "bewerber") {
    return { zaehlt: false, grund: "bewerber", kategorie: null };
  }
  if (p.archiviert === true || status === "archiviert") {
    return { zaehlt: false, grund: "archiviert", kategorie: null };
  }
  if (p.ausgeschieden === true || status === "ausgeschieden") {
    return { zaehlt: false, grund: "ausgeschieden", kategorie: null };
  }
  if (p.zugangRuht === true || p.ruhend === true || status === "ruhend") {
    return { zaehlt: false, grund: "ruhend", kategorie: null };
  }
  if (p.aktiv === false || p.deaktiviert === true || p.gesperrt === true) {
    return { zaehlt: false, grund: "ausgeschieden", kategorie: null };
  }
  if (p.eintritt === null || p.eintritt === "") {
    return { zaehlt: false, grund: "ausgeschieden", kategorie: null };
  }

  const tag = tagKurz(stichtag);
  if (tag) {
    const eintritt = tagKurz(p.eintritt);
    if (eintritt && eintritt > tag) return { zaehlt: false, grund: "ausgeschieden", kategorie: null };
    const austritt = tagKurz(p.austritt);
    if (austritt && austritt <= tag) return { zaehlt: false, grund: "ausgeschieden", kategorie: null };
    if (inLueckeAm(p, tag)) return { zaehlt: false, grund: "ruhend", kategorie: null };

    const gueltigAb = tagKurz(p.gueltigAb ?? p.zugangGueltigAb);
    if (gueltigAb && gueltigAb > tag) return { zaehlt: false, grund: "ausgeschieden", kategorie: null };
    const gueltigBis = tagKurz(p.gueltigBis ?? p.zugangGueltigBis);
    if (gueltigBis && gueltigBis < tag) return { zaehlt: false, grund: "ausgeschieden", kategorie: null };
    const ablauf = tagKurz(p.ablauf ?? p.zugangAblauf);
    if (ablauf && ablauf <= tag) return { zaehlt: false, grund: "ausgeschieden", kategorie: null };
  }

  if (status && !["aktiv", "krank", "urlaub"].includes(status)) {
    return { zaehlt: false, grund: "ausgeschieden", kategorie: null };
  }

  if (status === "krank" || p.krank === true) return { zaehlt: true, grund: "aktiv", kategorie: "krank" };
  if (status === "urlaub" || p.urlaub === true) return { zaehlt: true, grund: "aktiv", kategorie: "urlaub" };

  const art = String(p.beschaeftigungsart ?? p.vertragsart ?? p.anstellung ?? "").trim().toLowerCase();
  if (art === "vollzeit") return { zaehlt: true, grund: "aktiv", kategorie: "vollzeit" };
  if (art === "teilzeit") return { zaehlt: true, grund: "aktiv", kategorie: "teilzeit" };
  if (art === "minijob") return { zaehlt: true, grund: "aktiv", kategorie: "minijob" };
  if (art === "aushilfe") return { zaehlt: true, grund: "aktiv", kategorie: "aushilfe" };
  if (art === "azubi" || art === "auszubildende" || art === "auszubildender" || art === "ausbildung") {
    return { zaehlt: true, grund: "aktiv", kategorie: "azubi" };
  }
  return { zaehlt: true, grund: "aktiv", kategorie: "sonstigAktiv" };
}

/**
 * Zählt eine Person am Stichtag gegen die reguläre Tarifgrenze?
 * @param {any} p
 * @param {string} stichtag JJJJ-MM-TT
 * @param {{ testZugaenge?: Set<string> }} [opts]
 * @returns {boolean}
 */
export function istTarifpflichtigeBeschaeftigung(p, stichtag, opts = {}) {
  return klassifizieren(p, stichtag, opts).zaehlt;
}

/** Identitätsschlüssel (Union-Find) — NIEMALS Name/Vorname/Nachname! */
function identitaetsSchluessel(p, index, mandantPrefix) {
  const keys = [];
  const natId = typeof p.natuerlichePersonId === "string" && p.natuerlichePersonId.trim() !== ""
    ? p.natuerlichePersonId.trim()
    : (typeof p.natuerlichePersonId === "number" && Number.isFinite(p.natuerlichePersonId) ? String(p.natuerlichePersonId) : null);
  for (const feld of ["natuerlichePersonId", "personId", "id"]) {
    const wert = p[feld];
    if (typeof wert === "string" && wert.trim() !== "") keys.push(`id:${wert.trim()}`);
    else if (typeof wert === "number" && Number.isFinite(wert)) keys.push(`id:${String(wert)}`);
  }
  const mail = emailNorm(p.email ?? p.mail);
  if (mail) keys.push(`email:${mail}`);
  if (!keys.length) keys.push(`idx:${mandantPrefix}:${index}`);
  return { keys: [...new Set(keys)], natId };
}

function standorteFuerPerson(p, mandant) {
  const ids = new Set();
  if (typeof p.standortId === "string" && p.standortId.trim()) ids.add(p.standortId.trim());
  if (Array.isArray(p.standortIds)) {
    for (const s of p.standortIds) if (typeof s === "string" && s.trim()) ids.add(s.trim());
  }
  if (Array.isArray(p.standorte)) {
    for (const s of p.standorte) {
      if (typeof s === "string" && s.trim()) ids.add(s.trim());
      else if (istObjekt(s) && typeof s.id === "string" && s.id.trim()) ids.add(s.id.trim());
    }
  }
  if (!ids.size && istObjekt(mandant) && Array.isArray(mandant.einheiten) && Array.isArray(p.zugehoerigkeit)) {
    const map = new Map();
    for (const e of mandant.einheiten) {
      if (istObjekt(e) && e.id && e.standortId) map.set(e.id, e.standortId);
    }
    for (const z of p.zugehoerigkeit) {
      const sid = istObjekt(z) && z.einheitId ? map.get(z.einheitId) : null;
      if (sid) ids.add(sid);
    }
  }
  return [...ids];
}

/**
 * Zählt aktive Mitarbeitende kundenweit eindeutig über Standorte, Rollen und Verträge.
 * @param {any} mandant
 * @param {string} stichtag JJJJ-MM-TT
 * @param {{
 *   kundenMandanten?: any[],
 *   archivVerlauf?: Array<{ personenId?: string, personId?: string, natuerlichePersonId?: string, archiviertAm?: string, reaktiviertAm?: string }>,
 *   testZugaenge?: Set<string>,
 *   reaktivierungsKarenzTage?: number,
 * }} [opts]
 */
export function mitarbeiterZaehlen(mandant, stichtag, opts = {}) {
  const tag = tagKurz(stichtag) || "";
  const karenzTage = Number.isInteger(opts.reaktivierungsKarenzTage) && opts.reaktivierungsKarenzTage >= 0
    ? opts.reaktivierungsKarenzTage
    : 30;
  const quellen = [];
  if (istObjekt(mandant)) quellen.push(mandant);
  if (Array.isArray(opts.kundenMandanten)) {
    for (const m of opts.kundenMandanten) if (istObjekt(m) && m !== mandant) quellen.push(m);
  }

  const ausgeschlossen = {
    ausgeschieden: 0,
    archiviert: 0,
    bewerber: 0,
    testzugang: 0,
    ruhend: 0,
  };
  const davonNachStatus = {
    vollzeit: 0,
    teilzeit: 0,
    minijob: 0,
    aushilfe: 0,
    azubi: 0,
    krank: 0,
    urlaub: 0,
    sonstigAktiv: 0,
  };

  /** @type {Array<{ kategorie: string, schluessel: string[], natId: string|null, name: string|null, standorte: string[], hatPlanerRolle: boolean }>} */
  const aktivEintraege = [];
  /** @type {number[]} */
  const eltern = [];
  /** @type {Array<Set<string>>} */
  const natIdsJeWurzel = [];
  /** @type {Map<string, number>} */
  const schluesselZuIdx = new Map();
  /** @type {Map<string, number[]>} */
  const emailZuIdxs = new Map();
  /** @type {Map<string, Set<number>>} */
  const standortMengen = new Map();
  /** @type {Set<string>} */
  const aktivePersonenIds = new Set();

  const finde = (i) => {
    let w = i;
    while (eltern[w] !== w) w = eltern[w];
    let c = i;
    while (eltern[c] !== w) {
      const next = eltern[c];
      eltern[c] = w;
      c = next;
    }
    return w;
  };
  const natIdKonflikt = (wa, wb) => {
    const a = natIdsJeWurzel[wa];
    const b = natIdsJeWurzel[wb];
    if (!a.size || !b.size) return false;
    for (const id of a) if (!b.has(id)) return true;
    for (const id of b) if (!a.has(id)) return true;
    return false;
  };
  const vereine = (a, b, pruefeNatKonflikt = false) => {
    const wa = finde(a);
    const wb = finde(b);
    if (wa === wb) return wa;
    if (pruefeNatKonflikt && natIdKonflikt(wa, wb)) return wa;
    eltern[wb] = wa;
    for (const id of natIdsJeWurzel[wb]) natIdsJeWurzel[wa].add(id);
    return wa;
  };

  /** @type {Array<{ personenSchluessel: string, grund: "kurzzeit_archiv_reaktivierung", archiviertAm: string, reaktiviertAm: string, zaehltTrotzdem: boolean }>} */
  const antiUmgehungFlags = [];
  const flagGesehen = new Set();
  const flagPruefen = (rawKey, archiviertAm, reaktiviertAm) => {
    const diff = tageDifferenz(archiviertAm, reaktiviertAm);
    if (diff === null || diff < 0 || diff > karenzTage) return;
    const pKey = stabilerHash(rawKey);
    const fKey = `${pKey}|${tagKurz(archiviertAm)}|${tagKurz(reaktiviertAm)}`;
    if (flagGesehen.has(fKey)) return;
    flagGesehen.add(fKey);
    antiUmgehungFlags.push({
      personenSchluessel: pKey,
      grund: "kurzzeit_archiv_reaktivierung",
      archiviertAm: /** @type {string} */ (tagKurz(archiviertAm)),
      reaktiviertAm: /** @type {string} */ (tagKurz(reaktiviertAm)),
      zaehltTrotzdem: true,
    });
  };

  for (let mIdx = 0; mIdx < quellen.length; mIdx++) {
    const m = quellen[mIdx];
    const personen = Array.isArray(m.personen) ? m.personen : [];
    for (let i = 0; i < personen.length; i++) {
      const p = personen[i];
      const kl = klassifizieren(p, tag, opts);
      if (!kl.zaehlt) {
        if (Object.hasOwn(ausgeschlossen, kl.grund)) ausgeschlossen[kl.grund]++;
        continue;
      }

      const { keys, natId } = identitaetsSchluessel(p, i, mIdx);
      const rollen = personenRollenAm(p, tag);
      const hatPlanerRolle = rollen.some((r) => ["leitung", "planer", "subplaner"].includes(r));
      const standorte = standorteFuerPerson(p, m);
      const idx = aktivEintraege.length;
      aktivEintraege.push({
        kategorie: kl.kategorie || "sonstigAktiv",
        schluessel: keys,
        natId,
        name: nameNorm(p),
        standorte,
        hatPlanerRolle,
      });
      eltern.push(idx);
      natIdsJeWurzel.push(new Set(natId ? [natId] : []));
      for (const k of keys) {
        if (k.startsWith("email:")) {
          const liste = emailZuIdxs.get(k) || [];
          liste.push(idx);
          emailZuIdxs.set(k, liste);
          continue;
        }
        aktivePersonenIds.add(k);
        if (schluesselZuIdx.has(k)) vereine(schluesselZuIdx.get(k), idx, false);
        else schluesselZuIdx.set(k, idx);
      }
      if (p.archiviertAm && p.reaktiviertAm) {
        flagPruefen(keys[0], p.archiviertAm, p.reaktiviertAm);
      }
      if (Array.isArray(p.archivVerlauf)) {
        for (const av of p.archivVerlauf) {
          if (istObjekt(av) && av.archiviertAm && av.reaktiviertAm) {
            flagPruefen(keys[0], av.archiviertAm, av.reaktiviertAm);
          }
        }
      }
    }
  }

  /* E-Mail-Zusammenführung nur ohne widersprüchliche explizite natuerlichePersonId! */
  for (const idxs of emailZuIdxs.values()) {
    for (let j = 1; j < idxs.length; j++) {
      vereine(idxs[0], idxs[j], true);
    }
  }

  if (Array.isArray(opts.archivVerlauf)) {
    for (const av of opts.archivVerlauf) {
      if (!istObjekt(av) || !av.archiviertAm || !av.reaktiviertAm) continue;
      if (tag && (tagKurz(av.archiviertAm) > tag || tagKurz(av.reaktiviertAm) > tag)) continue;
      const rohId = av.natuerlichePersonId ?? av.personId ?? av.personenId;
      if (typeof rohId !== "string" && typeof rohId !== "number") continue;
      const k = `id:${String(rohId).trim()}`;
      if (aktivePersonenIds.has(k)) {
        flagPruefen(k, av.archiviertAm, av.reaktiviertAm);
      }
    }
  }

  /** @type {Map<number, { kategorie: string, key: string, namen: Set<string>, standorte: Set<string> }>} */
  const gruppen = new Map();
  for (let i = 0; i < aktivEintraege.length; i++) {
    const w = finde(i);
    const e = aktivEintraege[i];
    if (!gruppen.has(w)) {
      gruppen.set(w, {
        kategorie: e.kategorie,
        key: e.schluessel[0],
        namen: new Set(),
        standorte: new Set(),
      });
    }
    const g = gruppen.get(w);
    if (g.kategorie === "sonstigAktiv" && e.kategorie !== "sonstigAktiv") {
      g.kategorie = e.kategorie;
    }
    if (e.name) g.namen.add(e.name);
    for (const sid of e.standorte) g.standorte.add(sid);
  }

  const nameZuWurzeln = new Map();
  const eindeutigeSchluessel = [];
  for (const [w, g] of gruppen) {
    if (Object.hasOwn(davonNachStatus, g.kategorie)) davonNachStatus[g.kategorie]++;
    else davonNachStatus.sonstigAktiv++;
    const hashKey = stabilerHash(g.key);
    eindeutigeSchluessel.push(hashKey);
    for (const sid of g.standorte) {
      if (!standortMengen.has(sid)) standortMengen.set(sid, new Set());
      standortMengen.get(sid).add(w);
    }
    for (const nm of g.namen) {
      if (!nameZuWurzeln.has(nm)) nameZuWurzeln.set(nm, new Set());
      nameZuWurzeln.get(nm).add(w);
    }
  }

  let namensKollisionenNichtZusammengefuehrt = 0;
  for (const wurzeln of nameZuWurzeln.values()) {
    if (wurzeln.size > 1) namensKollisionenNichtZusammengefuehrt += wurzeln.size - 1;
  }

  /** @type {Record<string, number>} */
  const standortAufschluesselung = {};
  for (const [sid, set] of standortMengen) standortAufschluesselung[sid] = set.size;

  const aktiveGesamt = gruppen.size;
  return {
    stichtag: tag,
    aktiveGesamt,
    davonNachStatus,
    ausgeschlossen,
    deduplizierteMehrfachzuordnungen: Math.max(0, aktivEintraege.length - aktiveGesamt),
    namensKollisionenNichtZusammengefuehrt,
    antiUmgehungFlags,
    eindeutigeSchluessel,
    standortAufschluesselung,
  };
}

/**
 * Ist standortübergreifende Planung für diesen Tarif enthalten (ab Basis in 2026-12-21)?
 * @param {any} tarifObj
 * @returns {boolean}
 */
export function standortuebergreifendErlaubt(tarifObj) {
  return Boolean(tarifObj && tarifObj.standortuebergreifend === true);
}
