/* ==========================================================================
   MODUL ANLAGEN — Anlagenbindung (WP-19, Strang C)

   Nach der Entscheidungsmatrix (Empfehlungen, vorläufig bis zur
   Nutzerentscheidung):
     A1 a  Eine Anlage ist ein Betriebsmittel der Art „anlage" — kein
           eigener Datensatz. Einweisungen je Gerät (Kompetenzen,
           § 12 BetrSichV) funktionieren damit unverändert.
     A2 a  Laufzeitkalender: Wochenmuster (Montag bis Sonntag) plus
           Ausnahmen je Tag.
     A3 a  Unterbesetzung ist ein Hinweis aus der vorläufigen Registerregel
           ANLAGEN-BESETZUNG-01 (server/lib/branchenkatalog.mjs), nie eine
           Sperre.

   Felder an einem Betriebsmittel der Art „anlage":
     mindestBesetzung  { [dienstartId]: ganze Zahl 0..99 }
     grundlage         optional, Freitext 3 bis 200 Zeichen (nach Trimmen): Dokumentreferenz oder Datum der betrieblichen Vorgabe
                       (z. B. Gefährdungsbeurteilung); der Hinweis nennt sie, ohne sie steht dort „Grundlage nicht
                       hinterlegt" (A3 a, Abnahme WP-19.10). Keine Rechtsbehauptung, nur ein Verweis des Betriebs.
     laufzeit          { wochentage: boolean[7] (Mo..So), ausnahmen?: [{ datum, laeuft }] }
   Fehlt die Laufzeit, ist der Betrieb der Anlage „nicht bewertbar": Ihr
   Bedarf zählt mit, der Befund sagt es (nie still „erfüllt").

   Befunde entstehen nur, wenn das Modul im Betrieb aktiv ist (modulAktiv).
   Gerechnet wird mit der Regelart des Baukastens; bis der Baukasten
   serverfähig ist (Andockpunkt A3), reicht der Aufrufer die Auswertung
   herein (`auswerten`).

   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { modulAktiv, regelwertAnwenden, BRANCHENMODULE } from "./branchenmodule.mjs";
import { REGELN_BRANCHEN, alsEinteilungsBefund } from "./branchenkatalog.mjs";

export const ANLAGE_ART = "anlage";
export const ANLAGEN_GRENZEN = Object.freeze({ besetzungMax: 99, ausnahmenMax: 366, dienstartenMax: 50, grundlageMax: 200, grundlageMin: 3 });
const REGEL_ID = "ANLAGEN-BESETZUNG-01";
let BASIS_REGEL = null;
const basisRegel = () => {
  if (!BASIS_REGEL) {
    BASIS_REGEL = REGELN_BRANCHEN.find((r) => r.id === REGEL_ID) || null;
    if (!BASIS_REGEL) throw new Error(`${REGEL_ID} fehlt im Branchenkatalog.`);
  }
  return BASIS_REGEL;
};

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const echterTag = (s) => {
  if (typeof s !== "string" || !TAG.test(s)) return false;
  const t = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
};
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const idSchluessel = (id) => (typeof id === "string" ? (id.trim().length >= 1 ? id : null) : typeof id === "number" && Number.isFinite(id) ? String(id) : null);

/** @param {any} bm */
export const istAnlage = (bm) => istObjekt(bm) && bm.art === ANLAGE_ART;

/**
 * Prüft die Anlagenfelder eines Betriebsmittels. Kein Betriebsmittel der Art
 * „anlage" → nichts zu prüfen (null). Sonst der Grund oder null.
 * @param {any} bm
 * @returns {string | null}
 */
export function pruefeAnlage(bm) {
  if (!istAnlage(bm)) return null;
  const name = String(bm.name || bm.id || "Anlage").slice(0, 60);
  if (bm.mindestBesetzung !== undefined && bm.mindestBesetzung !== null) {
    if (!istObjekt(bm.mindestBesetzung)) return `Anlage ${name}: Mindestbesetzung je Dienstart erwartet.`;
    const e = Object.entries(bm.mindestBesetzung);
    if (e.length > ANLAGEN_GRENZEN.dienstartenMax) return `Anlage ${name}: zu viele Dienstarten.`;
    for (const [k, n] of e) {
      if (!k.trim() || k.length > 60) return `Anlage ${name}: Dienstart-Kennung ungültig.`;
      if (!Number.isInteger(n) || n < 0 || n > ANLAGEN_GRENZEN.besetzungMax)
        return `Anlage ${name}: Mindestbesetzung ist eine ganze Zahl von 0 bis ${ANLAGEN_GRENZEN.besetzungMax}.`;
    }
  }
  if (bm.grundlage !== undefined && bm.grundlage !== null) {
    const g = typeof bm.grundlage === "string" ? bm.grundlage.trim() : null;
    if (g === null || g.length > ANLAGEN_GRENZEN.grundlageMax || (g.length > 0 && g.length < ANLAGEN_GRENZEN.grundlageMin))
      return `Anlage ${name}: Grundlage der Mindestbesetzung ist ein Text von ${ANLAGEN_GRENZEN.grundlageMin} bis ${ANLAGEN_GRENZEN.grundlageMax} Zeichen (oder leer).`;
  }
  if (bm.laufzeit !== undefined && bm.laufzeit !== null) {
    const l = bm.laufzeit;
    const form = `Anlage ${name}: Laufzeit erwartet { wochentage: sieben Ja/Nein-Werte, ausnahmen: [{ datum, laeuft }] }.`;
    if (!istObjekt(l) || Object.keys(l).some((k) => k !== "wochentage" && k !== "ausnahmen")) return form;
    if (!Array.isArray(l.wochentage) || l.wochentage.length !== 7 || l.wochentage.some((x) => typeof x !== "boolean")) return form;
    if (l.ausnahmen !== undefined) {
      if (!Array.isArray(l.ausnahmen) || l.ausnahmen.length > ANLAGEN_GRENZEN.ausnahmenMax) return form;
      const gesehen = new Set();
      for (const a of l.ausnahmen) {
        if (!istObjekt(a) || !echterTag(a.datum) || typeof a.laeuft !== "boolean"
          || Object.keys(a).some((k) => k !== "datum" && k !== "laeuft")) return form;
        if (gesehen.has(a.datum)) return `Anlage ${name}: Ausnahmetag ${a.datum} kommt doppelt vor.`;
        gesehen.add(a.datum);
      }
    }
  }
  return null;
}

/** Wochentag eines Tages, Montag = 0 (mit begrenztem reinem String-Cache). */
const WOCHENTAG_CACHE = new Map();
const wochentag = (datum) => {
  const hit = WOCHENTAG_CACHE.get(datum);
  if (hit !== undefined) return hit;
  const wt = (new Date(`${datum}T12:00:00Z`).getUTCDay() + 6) % 7;
  if (WOCHENTAG_CACHE.size > 4096) WOCHENTAG_CACHE.clear();
  WOCHENTAG_CACHE.set(datum, wt);
  return wt;
};

/**
 * Einmaliger Index der Anlagen eines Betriebs (wie bereitschaftIndex in W67).
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} m
 */
export function anlagenIndex(m) {
  const anlagen = [];
  const raw = Array.isArray(m && m.betriebsmittel) ? m.betriebsmittel : [];
  for (let i = 0; i < raw.length; i += 1) {
    const a = raw[i];
    if (!istAnlage(a) || !istObjekt(a.mindestBesetzung)) continue;
    const l = a.laufzeit;
    const hatLaufzeit = istObjekt(l) && Array.isArray(l.wochentage) && l.wochentage.length === 7
      && l.wochentage.every((x) => typeof x === "boolean");
    let ausnahmenMap = null;
    if (hatLaufzeit && Array.isArray(l.ausnahmen) && l.ausnahmen.length > 0) {
      ausnahmenMap = new Map();
      for (let j = 0; j < l.ausnahmen.length; j += 1) {
        const x = l.ausnahmen[j];
        if (!x || !echterTag(x.datum)) continue;
        const wert = typeof x.laeuft === "boolean" ? x.laeuft : null;
        if (!ausnahmenMap.has(x.datum)) ausnahmenMap.set(x.datum, wert);
        else if (ausnahmenMap.get(x.datum) !== wert) ausnahmenMap.set(x.datum, null);
      }
    }
    anlagen.push({
      id: a.id,
      name: a.name,
      mindestBesetzung: a.mindestBesetzung,
      grundlage: typeof a.grundlage === "string" ? a.grundlage.trim() : "",
      hatLaufzeit,
      wochentage: hatLaufzeit ? l.wochentage : null,
      ausnahmenMap,
    });
  }
  return { anlagen, bedarfCache: new Map(), quelleCache: new Map() };
}

/**
 * Läuft die Anlage an diesem Tag? Ohne Laufzeitkalender: nicht bewertbar.
 * @param {any} anlage
 * @param {string} datum JJJJ-MM-TT
 * @returns {{ laeuft: boolean | null, offen: boolean }}
 */
export function anlageLaeuft(anlage, datum) {
  if (!echterTag(datum)) return { laeuft: null, offen: true };
  const l = anlage && anlage.laufzeit;
  if (!istObjekt(l) || !Array.isArray(l.wochentage) || l.wochentage.length !== 7
    || l.wochentage.some((x) => typeof x !== "boolean")) return { laeuft: null, offen: true };
  if (Array.isArray(l.ausnahmen)) {
    let treffer = /** @type {boolean | null | undefined} */ (undefined);
    for (let i = 0; i < l.ausnahmen.length; i += 1) {
      const a = l.ausnahmen[i];
      if (!a || a.datum !== datum) continue;
      const wert = typeof a.laeuft === "boolean" ? a.laeuft : null;
      if (treffer === undefined) treffer = wert;
      else if (treffer !== wert) return { laeuft: null, offen: true };
    }
    if (treffer !== undefined) return treffer === null ? { laeuft: null, offen: true } : { laeuft: treffer, offen: false };
  }
  return { laeuft: l.wochentage[wochentag(datum)] === true, offen: false };
}

/**
 * Bedarf an Personen für eine Dienstart an einem Tag: Summe der
 * Mindestbesetzung der laufenden Anlagen. Anlagen ohne Laufzeit zählen mit
 * und machen das Ergebnis „offen".
 * @param {any} m Betrieb
 * @param {string} datum
 * @param {string} dienstId
 * @param {ReturnType<typeof anlagenIndex> | null} [index]
 */
export function anlagenBedarf(m, datum, dienstId, index = null) {
  const dKey = idSchluessel(dienstId);
  if (dKey === null) return { summe: 0, offen: false, anlagen: [] };
  if (index) {
    const key = `${datum}|${dKey}`;
    const hit = index.bedarfCache.get(key);
    if (hit) return hit;
    const anlagen = [];
    let summe = 0, offen = false;
    const datumOk = echterTag(datum);
    const wt = datumOk ? wochentag(datum) : -1;
    const listeA = index.anlagen;
    for (let i = 0; i < listeA.length; i += 1) {
      const a = listeA[i];
      const soll = hat(a.mindestBesetzung, dKey) && Number.isInteger(a.mindestBesetzung[dKey]) ? a.mindestBesetzung[dKey] : 0;
      if (soll <= 0) continue;
      let laeuft;
      let aOffen;
      if (!datumOk || !a.hatLaufzeit) {
        laeuft = null;
        aOffen = true;
      } else if (a.ausnahmenMap && a.ausnahmenMap.has(datum)) {
        const v = a.ausnahmenMap.get(datum);
        laeuft = v;
        aOffen = v === null;
      } else {
        laeuft = a.wochentage[wt] === true;
        aOffen = false;
      }
      if (laeuft === false) continue;
      anlagen.push({ id: a.id, name: a.name, soll, laeuft, offen: aOffen, grundlage: a.grundlage });
      summe += soll;
      offen = offen || aOffen;
    }
    const res = { summe, offen, anlagen };
    index.bedarfCache.set(key, res);
    return res;
  }
  const anlagen = [];
  let summe = 0, offen = false;
  const raw = Array.isArray(m && m.betriebsmittel) ? m.betriebsmittel : [];
  for (let i = 0; i < raw.length; i += 1) {
    const a = raw[i];
    if (!istAnlage(a) || !istObjekt(a.mindestBesetzung)) continue;
    const soll = hat(a.mindestBesetzung, dKey) && Number.isInteger(a.mindestBesetzung[dKey]) ? a.mindestBesetzung[dKey] : 0;
    if (soll <= 0) continue;
    const l = anlageLaeuft(a, datum);
    if (l.laeuft === false) continue;
    anlagen.push({ id: a.id, name: a.name, soll, laeuft: l.laeuft, offen: l.offen,
      grundlage: typeof a.grundlage === "string" ? a.grundlage.trim() : "" });
    summe += soll;
    offen = offen || l.offen;
  }
  return { summe, offen, anlagen };
}

/**
 * Die Regelinstanz für einen Bedarf: der Registereintrag mit der
 * Anforderung „mindestens `bedarf` Personen".
 * @param {number} bedarf
 */
export function anlagenRegel(bedarf) {
  return { ...basisRegel(), parameter: { anforderungen: [{ art: "anzahl", min: bedarf }] } };
}

/**
 * Quelle des Hinweises (A3 a): die Grundlagen der beteiligten Anlagen, oder — fehlt bei einer die Angabe — „Grundlage nicht
 * hinterlegt“. Kein Rechtsbezug; die Vorgabe bleibt eine Vorgabe des Betriebs.
 * @param {{ name: any, grundlage: string }[]} anlagen
 */
function quelleMitGrundlage(anlagen) {
  for (let i = 0; i < anlagen.length; i += 1) {
    if (!anlagen[i].grundlage) return "Vorgabe des Betriebs, Grundlage nicht hinterlegt (vorläufig)";
  }
  const gesehen = new Set();
  let g = "";
  for (let i = 0; i < anlagen.length; i += 1) {
    const gl = anlagen[i].grundlage;
    if (gesehen.has(gl)) continue;
    gesehen.add(gl);
    g = g ? `${g}; ${gl}` : gl;
  }
  return `Vorgabe des Betriebs, Grundlage: ${g}`.slice(0, 240) + " (vorläufig)";
}

/**
 * Befunde zur Anlagenbesetzung eines Dienstes — in der Form von
 * einteilungsBefunde, Stufe höchstens Hinweis, Befundart „branche".
 * Inaktives Modul → keine Befunde.
 * @param {any} m
 * @param {string} datum
 * @param {string} dienstId
 * @param {{ id: any, merkmale?: string[] }[]} personen die im Dienst Eingeteilten
 * @param {{ auswerten: (regel: any, kontext: any) => any, module?: readonly any[], index?: ReturnType<typeof anlagenIndex> | null }} o
 */
export function anlagenBefunde(m, datum, dienstId, personen, { auswerten, module = BRANCHENMODULE, index = null } = /** @type {any} */ ({})) {
  if (!modulAktiv(m, "anlagen", module)) return [];
  if (typeof auswerten !== "function") throw new Error("anlagenBefunde: Auswertung (Regelbaukasten) fehlt.");
  const bedarf = anlagenBedarf(m, datum, dienstId, index);
  if (bedarf.summe <= 0) return [];
  const r = anlagenRegel(bedarf.summe);
  const erg = auswerten(r, { personen, datum });
  const status = erg && (erg.status || erg.zustand);
  let quelle;
  if (index) {
    const qk = `${datum}|${dienstId}`;
    quelle = index.quelleCache.get(qk);
    if (quelle === undefined) {
      quelle = quelleMitGrundlage(bedarf.anlagen);
      index.quelleCache.set(qk, quelle);
    }
  } else {
    quelle = quelleMitGrundlage(bedarf.anlagen);
  }
  if (status === "erfuellt" && bedarf.offen) {
    const namen = bedarf.anlagen.filter((a) => a.offen).map((a) => a.name).join(", ");
    const b = alsEinteilungsBefund(r, { zustand: "offen", text: `Laufzeit unbekannt (${namen}) — Anlagenbesetzung nicht bewertbar` });
    if (b) b.quelle = quelle;
    return b ? [b] : [];
  }
  const b = alsEinteilungsBefund(r, erg);
  if (b) b.quelle = quelle;
  return b ? [b] : [];
}

/**
 * Planprüfungs-Befunde zur Anlagenbesetzung eines Dienstes (inkl. angewandtem betrieblichen Regelwert),
 * bereit für den Rechenkern. Inaktives Modul oder Rollen ohne Anlagenfelder → keine Befunde.
 * @param {any} m
 * @param {string} datum
 * @param {string} dienstId
 * @param {string} dienstName
 * @param {{ id: any }[]} personen die im Dienst Eingeteilten
 * @param {{ auswerten: (regel: any, kontext: any) => any, module?: readonly any[], index?: ReturnType<typeof anlagenIndex> | null }} o
 */
export function anlagenPruefBefunde(m, datum, dienstId, dienstName, personen, { auswerten, module = BRANCHENMODULE, index = null } = /** @type {any} */ ({})) {
  if (!modulAktiv(m, "anlagen", module)) return [];
  const teilnehmer = (Array.isArray(personen) ? personen : []).filter(istObjekt).map((p) => ({ id: p.id, merkmale: [] }));
  return anlagenBefunde(m, datum, dienstId, teilnehmer, { auswerten, module, index }).map((roh) => {
    const ab = regelwertAnwenden(m, roh, datum);
    return {
      art: "branche",
      schwere: ab.stufe === "achtung" ? "warn" : "info",
      datum,
      ref: `${dienstId}|${ab.regelId}`,
      regelId: ab.regelId,
      modul: ab.modul,
      titel: ab.offen ? `${dienstName}: Anlagenbesetzung nicht bewertbar` : `${dienstName}: Anlagenbesetzung unterschritten`,
      text: ab.text,
      quelle: ab.quelle,
      ebene: "betrieb",
      ...(ab.offen ? { offen: true } : {}),
    };
  });
}

/**
 * Filter-Einträge für die Prüfansicht: nur bei aktivem Modul und Planungsrecht sichtbar.
 * @param {any} m
 * @param {boolean} darfPlanen
 * @param {readonly any[]} [module]
 * @returns {[string, string][]}
 */
export function anlagenPruefFilter(m, darfPlanen, module = BRANCHENMODULE) {
  return darfPlanen && modulAktiv(m, "anlagen", module) ? [["branche", "Anlagenbesetzung"]] : [];
}

/**
 * Schreibweg: prüft die Anlagenfelder der übermittelten Betriebsmittel.
 * Andere Betriebsmittel bleiben unberührt. Mit `altM` wird nur Neues oder
 * Geändertes streng geprüft: Ein alter fehlerhafter Eintrag blockiert nicht
 * den ganzen Betrieb (Review-Auflage 2).
 * @param {any} neuM übermittelter Betrieb
 * @param {any} [altM] gespeicherter Betrieb
 * @returns {{ grund?: string }}
 */
export function anlagenZusammen(neuM, altM) {
  const vorher = new Map();
  for (const x of Array.isArray(altM && altM.betriebsmittel) ? altM.betriebsmittel : []) {
    if (!istObjekt(x)) continue;
    const key = idSchluessel(x.id);
    if (key !== null) vorher.set(key, JSON.stringify(x));
  }
  for (const bm of Array.isArray(neuM && neuM.betriebsmittel) ? neuM.betriebsmittel : []) {
    if (istObjekt(bm)) {
      const key = idSchluessel(bm.id);
      if (key !== null && vorher.get(key) === JSON.stringify(bm)) continue;
    }
    const f = pruefeAnlage(bm);
    if (f) return { grund: f };
  }
  return {};
}

/**
 * Waisenschutz (M-UI-4): Eine gespeicherte Anlage, die die Übermittlung entfernt (oder zu einer anderen Art macht), darf keine
 * Kompetenz mehr als Betriebsmittel nennen — sonst zeigte eine Maschinenqualifikation auf nichts. Geprüft nur, wenn das Feld
 * betriebsmittel mitkommt; die Kompetenzen aus der Übermittlung, fehlen sie dort, aus dem gespeicherten Stand. Der Grund nennt nur
 * Anlage und Kompetenzen, keine Person. Aufgerufen in rechte.mjs NACH den Modulschreibwegen (die Wache eines nicht wirkenden
 * Moduls meldet zuerst), unabhängig vom Modulstatus.
 * @param {any} neuM übermittelter Betrieb
 * @param {any} [altM] gespeicherter Betrieb
 * @returns {{ grund?: string }}
 */
export function anlagenWaisenschutz(neuM, altM) {
  if (neuM && Array.isArray(neuM.betriebsmittel)) {
    const bleibt = new Set(neuM.betriebsmittel.filter(istAnlage).map((x) => idSchluessel(x.id)).filter((x) => x !== null));
    const mitKompetenzen = Array.isArray(neuM.kompetenzen) ? neuM : altM;
    for (const a of (Array.isArray(altM && altM.betriebsmittel) ? altM.betriebsmittel : []).filter(istAnlage)) {
      const aid = idSchluessel(a.id);
      if (aid === null || bleibt.has(aid)) continue;
      const v = anlageVerweise(mitKompetenzen, aid);
      if (v.length) return { grund: `Anlage ${String(a.name || a.id).slice(0, 60)}: Es verweisen noch Kompetenzen darauf (${v.join(", ")}) — erst die Kompetenzen lösen.` };
    }
  }
  return {};
}

/**
 * Namen der Kompetenzen des Betriebs, die die Anlage als Betriebsmittel nennen (Waisenschutz der Pflege und des Schreibwegs).
 * @param {any} m @param {any} anlageId
 * @returns {string[]}
 */
export function anlageVerweise(m, anlageId) {
  const ziel = idSchluessel(anlageId);
  if (ziel === null) return [];
  return (Array.isArray(m && m.kompetenzen) ? m.kompetenzen : [])
    .filter((k) => istObjekt(k) && idSchluessel(k.betriebsmittelId) === ziel)
    .map((k) => String(k.name || k.id || "Kompetenz").slice(0, 60));
}
