/* ==========================================================================
   MODUL TOURENPLAN — Tourenrahmenplanung für die ambulante Pflege (BE-12 P0.2, W-BP-AMB)

   Branchenpaket `ambulante_pflege` (49 €). Zentrale Einbindung (Registry,
   Branchenkatalog, Paketstand, Sicht, Aufbewahrung, Server) erfolgt in Bundle-S.

   Datenschutz-Grundsatz (strikt, fail-closed):
     - KEINE Patienten-Klardaten und KEINE patientenbezogene Routen-/Kartenoptimierung
       (keine Namen, Adressen, Diagnosen, Pflegegrade, Versichertennummern o. Ä.).
       Sowohl `touren` als auch `tourenPlan` prüfen ihre Felder gegen eine strenge
       Positivliste und lehnen unbekannte Felder kompromisslos ab.

   Datenfelder:
     - `touren`      Sachfeld: Liste von Touren ohne Personenbezug
                     { id, name, gebiet, zeitfenster: { von, bis },
                       fahrzeitpufferMinuten, sollbesetzung,
                       pflichtqualifikationen? }
     - `tourenPlan`  Personenfeld: { "personId|JJJJ-MM-TT": tourId
                       | [{ tour, von, bis }, …] }

   Regeln (vorläufig, höchstens Hinweis, sperrt nie; keine erfundenen Rechts-
   oder Tarifzahlen im Code):
     - TOUREN-BESETZUNG-01   Sollbesetzung einer Tour
     - TOUREN-QUAL-01        Pflichtqualifikation für eine Tour
     - TOUREN-WEGEZEIT-01    Zeitfenster-Überschneidung und Fahrzeitpuffer

   Rein: keine Ablage, keine Uhr (außer optionalem `kontext.jetzt` / `opt.heute`).
   ========================================================================== */
import { BRANCHENMODULE, modulAktiv, modulVon } from "./branchenmodule.mjs";
import { alsEinteilungsBefund, branchenregel } from "./branchenkatalog.mjs";

export const TOUREN_GRENZEN = Object.freeze({
  touren: 200,
  planEintraege: 200_000,
  tageSpanne: 731,
  sollMax: 99,
  pufferMax: 240,
  qualifikationen: 50,
  abschnitte: 12,
  textMax: 120,
  idMax: 60,
});

export const TOUR_ID_MUSTER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/;
const QUAL_ID_MUSTER = /^[A-Za-z0-9][A-Za-z0-9_:-]{0,59}$/;
const PERSON_ID_MUSTER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,59}$/;
const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/;
const UHRZEIT_MUSTER = /^([01]\d|2[0-3]):[0-5]\d$/;

const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const TOUR_FELDER = Object.freeze([
  "id",
  "name",
  "gebiet",
  "zeitfenster",
  "fahrzeitpufferMinuten",
  "sollbesetzung",
  "pflichtqualifikationen",
]);
const ZEITFENSTER_FELDER = Object.freeze(["von", "bis"]);
const ABSCHNITT_FELDER = Object.freeze(["tour", "von", "bis"]);

const ORG_EDIT_ROLLEN = new Set(["leitung", "kunde"]);
const PLAN_EDIT_ROLLEN = new Set(["leitung", "planer", "kunde"]);

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const liste = (w) => (Array.isArray(w) ? w.filter(istObjekt) : []);
const hat = (o, k) => !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const minuten = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

const ECHTER_TAG_CACHE = new Map();
/** Prüft auf ein echtes ISO-Kalenderdatum JJJJ-MM-TT (z. B. kein 30.02.). @param {any} s */
export function echterTag(s) {
  if (typeof s !== "string") return false;
  const hit = ECHTER_TAG_CACHE.get(s);
  if (hit !== undefined) return hit;
  let ok = false;
  if (TAG_MUSTER.test(s)) {
    const t = new Date(`${s}T12:00:00Z`);
    ok = !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
  }
  if (ECHTER_TAG_CACHE.size > 4096) ECHTER_TAG_CACHE.clear();
  ECHTER_TAG_CACHE.set(s, ok);
  return ok;
}

const imFenster = (s, jetzt = Date.now()) =>
  Math.abs(new Date(`${s}T12:00:00Z`).getTime() - jetzt) <= TOUREN_GRENZEN.tageSpanne * 86400000 + 43200000;

const fremdesFeld = (obj, erlaubt) => {
  for (const k of Object.keys(obj)) {
    if (VERBOTENE_SCHLUESSEL.has(k) || !erlaubt.includes(k)) return k;
  }
  return null;
};

/** Prüft eine einzelne Abschnittsliste [{ tour, von, bis }]. @param {any} wert @returns {string | null} */
function abschnitteFehler(wert) {
  if (!Array.isArray(wert)) return "Tourenplan: erwartet wird eine Tour-ID oder eine Abschnittsliste.";
  if (wert.length < 1) return "Tourenplan: eine Abschnittsliste darf nicht leer sein.";
  if (wert.length > TOUREN_GRENZEN.abschnitte) {
    return `Tourenplan: höchstens ${TOUREN_GRENZEN.abschnitte} Abschnitte je Person und Tag.`;
  }
  let vorherBis = -1;
  for (let i = 0; i < wert.length; i += 1) {
    const a = wert[i];
    if (!istObjekt(a)) return `Tourenplan: Abschnitt ${i + 1} ist kein Datensatz.`;
    const fremd = fremdesFeld(a, ABSCHNITT_FELDER);
    if (fremd) {
      return `Tourenplan: unerlaubtes Feld „${String(fremd).slice(0, 40)}“ in Abschnitt ${i + 1} (keine Patienten-Klardaten erlaubt).`;
    }
    if (typeof a.tour !== "string" || !TOUR_ID_MUSTER.test(a.tour)) {
      return `Tourenplan: ungültige Tour-ID in Abschnitt ${i + 1}.`;
    }
    if (typeof a.von !== "string" || !UHRZEIT_MUSTER.test(a.von) || typeof a.bis !== "string" || !UHRZEIT_MUSTER.test(a.bis)) {
      return `Tourenplan: Abschnitt ${i + 1} benötigt gültige Uhrzeiten (HH:MM) für von und bis.`;
    }
    const v = minuten(a.von);
    const b = minuten(a.bis);
    if (b <= v) return `Tourenplan: Abschnitt ${i + 1}: „bis“ (${a.bis}) muss nach „von“ (${a.von}) liegen.`;
    if (i > 0 && v < vorherBis) {
      return `Tourenplan: Zeitfenster-Überschneidung oder falsche Reihenfolge ab Abschnitt ${i + 1} (${a.von}–${a.bis}).`;
    }
    vorherBis = b;
  }
  return null;
}

/** Alle Tour-IDs aus einem Tourenplan-Wert (ohne Doppelte). Unlesbar → []. @param {any} wert @returns {string[]} */
export function tourenIdsVon(wert) {
  if (typeof wert === "string") return TOUR_ID_MUSTER.test(wert) ? [wert] : [];
  if (!Array.isArray(wert) || abschnitteFehler(wert)) return [];
  return [...new Set(wert.map((a) => a.tour))];
}

/** Alle bekannten Touren eines Betriebs als Map<tourId, tour>. @param {any} m */
export function tourenIndex(m) {
  const ix = new Map();
  for (const t of liste(m && m.touren)) {
    if (typeof t.id === "string" && TOUR_ID_MUSTER.test(t.id)) ix.set(t.id, t);
  }
  return ix;
}

/**
 * Prüft, ob `w` eine im Betrieb `m` bekannte Tour-ID ist (Art.-16-Wertschema & Waisenschutz).
 * @param {any} w
 * @param {any} m
 * @returns {boolean}
 */
export function bekannteTour(w, m) {
  if (typeof w !== "string" || !TOUR_ID_MUSTER.test(w)) return false;
  return tourenIndex(m).has(w);
}

/**
 * Art.-16-Berichtigungsschema für `tourenPlan`: entweder eine bekannte Tour-ID
 * oder eine gültige, geordnete, überschneidungsfreie Abschnittsliste bekannter Touren.
 * @param {any} w
 * @param {any} m
 * @returns {boolean}
 */
export function bekannteTourOderAbschnitt(w, m) {
  if (typeof w === "string") return bekannteTour(w, m);
  if (!Array.isArray(w)) return false;
  if (abschnitteFehler(w)) return false;
  const ix = tourenIndex(m);
  return w.every((a) => ix.has(a.tour));
}

/**
 * Vorläufige Registerregeln für das Modul `tourenplan` (keine erfundenen Rechts-
 * oder Tarifzahlen im Code; höchstens Hinweis, sperrt nie).
 */
export const TOURENPLAN_REGELN = Object.freeze([
  branchenregel({
    id: "TOUREN-BESETZUNG-01",
    modul: "tourenplan",
    typ: "besetzungsregel",
    bezeichnung: "Sollbesetzung einer Tour",
    ebene: "betrieb",
    scope: { branche: ["ambulante_pflege", "pflege"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "touren.sollbesetzung" },
    pruefhinweis: "Die Sollbesetzung je Tour legt der Betrieb anhand seines Versorgungsauftrags fest; keine gesetzlichen oder tariflichen Zahlen im Code. Ausschließlich vorläufiger Hinweis, sperrt nie.",
  }),
  branchenregel({
    id: "TOUREN-QUAL-01",
    modul: "tourenplan",
    typ: "besetzungsregel",
    bezeichnung: "Pflichtqualifikation für eine Tour",
    ebene: "betrieb",
    scope: { branche: ["ambulante_pflege", "pflege"] },
    parameter: { anforderungen: [{ art: "anzahlMit", merkmal: "qual", min: 1 }], bedarfAus: "touren.pflichtqualifikationen" },
    pruefhinweis: "Erforderliche Qualifikationen je Tour (etwa Fachkraft, Führerschein) trägt der Betrieb ein; gesetzliche und vertragliche Vorgaben (z. B. SGB XI, Landesrahmenverträge) sind je Betrieb an der Primärquelle zu prüfen. Ausschließlich vorläufiger Hinweis, sperrt nie.",
  }),
  branchenregel({
    id: "TOUREN-WEGEZEIT-01",
    modul: "tourenplan",
    typ: "grenzregel",
    bezeichnung: "Zeitfenster-Überschneidung und Fahrzeitpuffer zwischen Touren",
    ebene: "betrieb",
    scope: { branche: ["ambulante_pflege", "pflege"] },
    parameter: { groesse: "Fahrzeitpuffer in Minuten", grenzeAus: "touren.fahrzeitpufferMinuten" },
    pruefhinweis: "Den Fahrzeitpuffer je Tour in Minuten legt der Betrieb fest; keine gesetzlichen oder tariflichen Fahrzeitwerte im Code. Zeitfenster-Überschneidungen und zu knappe Übergänge werden ausschließlich als vorläufiger Hinweis gemeldet und sperren nie.",
  }),
]);

/** Exaktes Registry-Objekt für `BRANCHENMODULE` (Verdrahtung durch Bundle-S). */
export const TOURENPLAN_MODUL_VERTRAG = Object.freeze({
  id: "tourenplan",
  merkmal: "tourenplan",
  name: "Tourenplan (Ambulante Pflege)",
  pakete: Object.freeze(["ambulante_pflege"]),
  status: "vorlaeufig",
  abnahme: Object.freeze({
    datum: "2026-12-24",
    nachweis: "W-BP-AMB (BE-12 P0.2): Fachmodul tourenplan inkl. Validierung, Befunde, HTTP-Handler, UI und Stufe-3-Tests; Integration durch Bundle-S",
  }),
  abhaengigVon: Object.freeze([]),
  mitbestimmung: false,
  parameter: Object.freeze({}),
  regelIds: Object.freeze(["TOUREN-BESETZUNG-01", "TOUREN-QUAL-01", "TOUREN-WEGEZEIT-01"]),
  datenfelder: Object.freeze(["touren", "tourenPlan"]),
  personenfelder: Object.freeze(["tourenPlan"]),
  sachfelder: Object.freeze(["touren"]),
  ausnahmeUi: true,
  berichtigungsWerte: Object.freeze({ tourenPlan: bekannteTourOderAbschnitt }),
  beschreibung: "Tourenrahmenplanung für ambulante Pflegedienste ohne Patienten-Klardaten und ohne patientenbezogene Routenoptimierung: Versorgungsgebiete, Zeitfenster, Fahrzeitpuffer, Sollbesetzung und Pflichtqualifikationen.",
});

/**
 * Liefert eine Registry-Liste mit `TOURENPLAN_MODUL_VERTRAG`, solange Bundle-S
 * den Vertrag noch nicht in `BRANCHENMODULE` aufgenommen hat. Ist `tourenplan`
 * dort bereits registriert, wird die Basisliste unverändert zurückgegeben
 * (z. B. damit ein späteres „geplant“ in `BRANCHENMODULE` fail-closed bleibt).
 * @param {readonly any[]} [basis]
 * @returns {readonly any[]}
 */
export function tourenplanRegistry(basis = BRANCHENMODULE) {
  const quelle = Array.isArray(basis) ? basis : BRANCHENMODULE;
  return modulVon("tourenplan", quelle) ? quelle : [...quelle, TOURENPLAN_MODUL_VERTRAG];
}

/**
 * Prüft fail-closed, ob `tourenplan` für den Betrieb aktiv ist (kapselt `modulAktiv` im Modul).
 * @param {any} m
 * @param {readonly any[]} [module]
 * @param {string} [stichtag]
 */
export function tourenplanAktiv(m, module = BRANCHENMODULE, stichtag = undefined) {
  const liste = Array.isArray(module) ? module : BRANCHENMODULE;
  return Boolean(m && modulAktiv(m, "tourenplan", liste, undefined, stichtag));
}

const regelNach = (id) => {
  const r = TOURENPLAN_REGELN.find((x) => x.id === id);
  if (!r) throw new Error(`${id} fehlt in TOURENPLAN_REGELN.`);
  return r;
};

/**
 * Prüft das Sachfeld `touren` streng (fail-closed gegen unbekannte Felder /
 * Patienten-Klardaten). Leer oder fehlend ist zulässig.
 * @param {any} touren
 * @returns {string | null}
 */
export function pruefeTouren(touren) {
  if (touren === undefined || touren === null) return null;
  if (!Array.isArray(touren)) return "Touren: erwartet wird eine Liste.";
  if (touren.length > TOUREN_GRENZEN.touren) return `Touren: höchstens ${TOUREN_GRENZEN.touren} Touren.`;
  const ids = new Set();
  for (let i = 0; i < touren.length; i += 1) {
    const t = touren[i];
    if (!istObjekt(t)) return `Tour ${i + 1}: erwartet wird ein Datensatz.`;
    const fremd = fremdesFeld(t, TOUR_FELDER);
    const wo = `Tour ${typeof t.id === "string" ? t.id.slice(0, 40) : i + 1}`;
    if (fremd) {
      return `${wo}: unerlaubtes Feld „${String(fremd).slice(0, 40)}“ — keine Patienten-Klardaten oder fremden Felder erlaubt.`;
    }
    if (typeof t.id !== "string" || !TOUR_ID_MUSTER.test(t.id)) {
      return `${wo}: Tour-ID ungültig (erlaubt: 1–${TOUREN_GRENZEN.idMax} Zeichen, A-Z, a-z, 0-9, _, -, Beginn alphanumerisch).`;
    }
    if (ids.has(t.id)) return `${wo}: Tour-ID „${t.id}“ kommt doppelt vor.`;
    ids.add(t.id);
    if (typeof t.name !== "string" || !t.name.trim() || t.name.length > TOUREN_GRENZEN.textMax) {
      return `${wo}: Name fehlt oder ist länger als ${TOUREN_GRENZEN.textMax} Zeichen.`;
    }
    if (typeof t.gebiet !== "string" || !t.gebiet.trim() || t.gebiet.length > TOUREN_GRENZEN.textMax) {
      return `${wo}: Versorgungsgebiet fehlt oder ist länger als ${TOUREN_GRENZEN.textMax} Zeichen.`;
    }
    if (!istObjekt(t.zeitfenster)) {
      return `${wo}: Zeitfenster als { von, bis } (HH:MM) erwartet.`;
    }
    const zFremd = fremdesFeld(t.zeitfenster, ZEITFENSTER_FELDER);
    if (zFremd) {
      return `${wo}: unerlaubtes Feld „${String(zFremd).slice(0, 40)}“ im Zeitfenster.`;
    }
    if (typeof t.zeitfenster.von !== "string" || !UHRZEIT_MUSTER.test(t.zeitfenster.von)
      || typeof t.zeitfenster.bis !== "string" || !UHRZEIT_MUSTER.test(t.zeitfenster.bis)) {
      return `${wo}: Zeitfenster benötigt gültige Uhrzeiten (HH:MM) für von und bis.`;
    }
    if (minuten(t.zeitfenster.bis) <= minuten(t.zeitfenster.von)) {
      return `${wo}: Zeitfenster „bis“ (${t.zeitfenster.bis}) muss nach „von“ (${t.zeitfenster.von}) liegen.`;
    }
    if (!Number.isInteger(t.fahrzeitpufferMinuten) || t.fahrzeitpufferMinuten < 0 || t.fahrzeitpufferMinuten > TOUREN_GRENZEN.pufferMax) {
      return `${wo}: Fahrzeitpuffer muss eine ganze Zahl von 0 bis ${TOUREN_GRENZEN.pufferMax} Minuten sein.`;
    }
    if (!Number.isInteger(t.sollbesetzung) || t.sollbesetzung < 1 || t.sollbesetzung > TOUREN_GRENZEN.sollMax) {
      return `${wo}: Sollbesetzung muss eine ganze Zahl von 1 bis ${TOUREN_GRENZEN.sollMax} sein.`;
    }
    if (t.pflichtqualifikationen !== undefined && t.pflichtqualifikationen !== null) {
      if (!Array.isArray(t.pflichtqualifikationen) || t.pflichtqualifikationen.length > TOUREN_GRENZEN.qualifikationen) {
        return `${wo}: Pflichtqualifikationen als Liste mit höchstens ${TOUREN_GRENZEN.qualifikationen} Einträgen erwartet.`;
      }
      const qSeen = new Set();
      for (const q of t.pflichtqualifikationen) {
        if (typeof q !== "string" || !QUAL_ID_MUSTER.test(q)) {
          return `${wo}: ungültige Qualifikations-ID „${String(q).slice(0, 40)}“.`;
        }
        if (qSeen.has(q)) return `${wo}: Qualifikation „${q}“ kommt doppelt vor.`;
        qSeen.add(q);
      }
    }
  }
  return null;
}

/**
 * Prüft das Personenfeld `tourenPlan` ({ "personId|JJJJ-MM-TT": tourId | [{ tour, von, bis }] }).
 * Mit `alt` werden nur neue oder geänderte Einträge streng geprüft.
 * @param {any} plan
 * @param {any} [alt]
 * @param {Set<string> | null} [bekannt]
 * @param {{ jetzt?: number, pruefeFenster?: boolean }} [opt]
 * @returns {string | null}
 */
export function pruefeTourenPlan(plan, alt = undefined, bekannt = null, opt = {}) {
  if (plan === undefined || plan === null) return null;
  if (!istObjekt(plan)) return "Tourenplan: erwartet wird { \"personId|JJJJ-MM-TT\": Tour-ID | Abschnittsliste }.";
  const schluessel = Object.keys(plan);
  if (schluessel.length > TOUREN_GRENZEN.planEintraege) {
    return `Tourenplan: höchstens ${TOUREN_GRENZEN.planEintraege} Einträge.`;
  }
  const vorher = istObjekt(alt) ? alt : {};
  const jetzt = typeof opt.jetzt === "number" && Number.isFinite(opt.jetzt) ? opt.jetzt : Date.now();
  const pruefeFenster = opt.pruefeFenster !== false;
  for (const k of schluessel) {
    if (VERBOTENE_SCHLUESSEL.has(k)) return "Tourenplan: ungültiger Schlüssel.";
    if (hat(vorher, k) && gleich(vorher[k], plan[k])) continue;
    const i = k.lastIndexOf("|");
    const pid = i > 0 ? k.slice(0, i) : "";
    const tag = i > 0 ? k.slice(i + 1) : "";
    if (!pid || !PERSON_ID_MUSTER.test(pid) || pid.includes("|") || !echterTag(tag)) {
      return "Tourenplan: Schlüssel haben die Form „personId|JJJJ-MM-TT“ mit gültigem Kalenderdatum.";
    }
    if (pruefeFenster && !imFenster(tag, jetzt)) {
      return "Tourenplan: der Tag liegt mehr als zwei Jahre vom Bezugsdatum entfernt.";
    }
    const w = plan[k];
    if (typeof w === "string") {
      if (!TOUR_ID_MUSTER.test(w)) return "Tourenplan: Tour-ID ungültig.";
    } else if (Array.isArray(w)) {
      const f = abschnitteFehler(w);
      if (f) return f;
    } else {
      return "Tourenplan: erwartet wird eine Tour-ID oder eine Abschnittsliste.";
    }
    if (bekannt) {
      for (const tid of tourenIdsVon(w)) {
        if (!bekannt.has(tid)) return `Tourenplan: die Tour „${tid}“ gibt es im Betrieb nicht.`;
      }
    }
  }
  return null;
}

function normalisiereTouren(touren) {
  if (touren === undefined) return undefined;
  if (touren === null) return [];
  return touren.map((t) => ({
    id: t.id,
    name: t.name.trim(),
    gebiet: t.gebiet.trim(),
    zeitfenster: { von: t.zeitfenster.von, bis: t.zeitfenster.bis },
    fahrzeitpufferMinuten: t.fahrzeitpufferMinuten,
    sollbesetzung: t.sollbesetzung,
    pflichtqualifikationen: Array.isArray(t.pflichtqualifikationen) ? [...t.pflichtqualifikationen] : [],
  }));
}

function normalisierePlan(plan) {
  if (plan === undefined) return undefined;
  if (plan === null) return {};
  /** @type {Record<string, string | { tour: string, von: string, bis: string }[]>} */
  const out = {};
  for (const [k, v] of Object.entries(plan)) {
    out[k] = typeof v === "string"
      ? v
      : v.map((a) => ({ tour: a.tour, von: a.von, bis: a.bis }));
  }
  return out;
}

function rechteAus(berechtigung) {
  if (!istObjekt(berechtigung) || berechtigung.demo === true) {
    return { orgEdit: false, planEdit: false };
  }
  if (typeof berechtigung.darf === "function") {
    const orgEdit = berechtigung.darf("org.edit") === true;
    const planEdit = orgEdit
      || berechtigung.darf("plan.edit") === true
      || berechtigung.darf("plan.edit.all") === true;
    return { orgEdit, planEdit };
  }
  const rolle = typeof berechtigung.rolle === "string" ? berechtigung.rolle : "";
  return {
    orgEdit: ORG_EDIT_ROLLEN.has(rolle),
    planEdit: PLAN_EDIT_ROLLEN.has(rolle),
  };
}

/**
 * Strenger Schreibweg für `touren` und `tourenPlan`.
 * - Fail-closed ohne `org.edit` / `plan.edit` (403)
 * - Änderungen an `touren` verlangen `org.edit` (403)
 * - Strenge Feldvalidierung ohne Patienten-Klardaten (422)
 * - Waisenschutz beim Entfernen referenzierter Touren und bei unbekannten Verweisen (422)
 * - Liefert ausschließlich mengenbezogenen `protokollhinweis` ohne Personen- oder Patientendaten
 *
 * @param {any} alt gespeicherter Mandant
 * @param {any} neu zu prüfender Mandant
 * @param {{ rolle?: string, darf?: (recht: string) => boolean, demo?: boolean }} berechtigung
 * @param {{ waisen?: boolean, bekannt?: boolean, jetzt?: number, module?: readonly any[], pruefeModul?: boolean, pruefeFenster?: boolean }} [kontext]
 */
export function tourenplanZusammen(alt, neu, berechtigung, kontext = {}) {
  const { orgEdit, planEdit } = rechteAus(berechtigung);
  if (!orgEdit && !planEdit) {
    return {
      ok: false,
      status: 403,
      code: "TOUREN_RECHT",
      grund: "Keine Berechtigung zum Ändern des Tourenplans (erforderlich: org.edit oder plan.edit).",
    };
  }
  if (!istObjekt(neu)) {
    return { ok: false, status: 422, code: "TOUREN_FORM", grund: "Tourenplan: ungültige Betriebsdaten." };
  }
  const altM = istObjekt(alt) ? alt : {};
  if (kontext && (kontext.pruefeModul === true || Array.isArray(kontext.module))) {
    const reg = Array.isArray(kontext.module) ? kontext.module : tourenplanRegistry();
    if (!modulAktiv(altM && Object.keys(altM).length ? altM : neu, "tourenplan", reg)) {
      return { ok: false, status: 404, code: "MODUL_INAKTIV", grund: "Das Modul tourenplan ist in diesem Betrieb nicht aktiv." };
    }
  }

  const tourenGeaendertFlag = hat(neu, "touren") && !gleich(neu.touren, altM.touren);
  const planGeaendertFlag = hat(neu, "tourenPlan") && !gleich(neu.tourenPlan, altM.tourenPlan);

  if (tourenGeaendertFlag && !orgEdit) {
    return {
      ok: false,
      status: 403,
      code: "TOUREN_RECHT",
      grund: "Touren darf nur die Leitung (org.edit) anlegen, ändern oder entfernen.",
    };
  }

  const zielTourenRoh = hat(neu, "touren") ? neu.touren : altM.touren;
  if (tourenGeaendertFlag) {
    const ft = pruefeTouren(neu.touren);
    if (ft) return { ok: false, status: 422, code: "TOUREN_FORM", grund: ft };
  }

  const bekanntPruefen = kontext?.bekannt !== false;
  const waisenPruefen = kontext?.waisen !== false;
  const zielTourenListe = liste(zielTourenRoh);
  const bekannteIds = new Set(zielTourenListe.map((t) => t.id).filter((id) => typeof id === "string"));

  const zielPlanRoh = hat(neu, "tourenPlan") ? neu.tourenPlan : altM.tourenPlan;
  if (planGeaendertFlag) {
    const fp = pruefeTourenPlan(
      neu.tourenPlan,
      altM.tourenPlan,
      bekanntPruefen ? bekannteIds : null,
      { jetzt: kontext?.jetzt, pruefeFenster: kontext?.pruefeFenster },
    );
    if (fp) return { ok: false, status: 422, code: "TOUREN_FORM", grund: fp };

    if (bekanntPruefen && istObjekt(neu.tourenPlan) && Array.isArray(neu.personen)) {
      const personenIds = new Set(liste(neu.personen).map((p) => String(p.id)));
      const vorher = istObjekt(altM.tourenPlan) ? altM.tourenPlan : {};
      for (const [k, v] of Object.entries(neu.tourenPlan)) {
        if (hat(vorher, k) && gleich(vorher[k], v)) continue;
        const pid = k.slice(0, k.lastIndexOf("|"));
        if (!personenIds.has(pid)) {
          return {
            ok: false,
            status: 422,
            code: "TOUREN_PERSON",
            grund: "Tourenplan: die zugeordnete Person gehört nicht zum Betrieb.",
          };
        }
      }
    }
  }

  if (waisenPruefen && Array.isArray(altM.touren) && istObjekt(zielPlanRoh)) {
    const entfernt = liste(altM.touren)
      .map((t) => t.id)
      .filter((id) => typeof id === "string" && !bekannteIds.has(id));
    if (entfernt.length) {
      const weg = new Set(entfernt);
      for (const v of Object.values(zielPlanRoh)) {
        const hit = tourenIdsVon(v).find((tid) => weg.has(tid));
        if (hit) {
          return {
            ok: false,
            status: 422,
            code: "TOUREN_WAISE",
            grund: `Tourenplan: die Tour „${hit}“ hat noch Einteilungen — erst die Einteilungen lösen.`,
          };
        }
      }
    }
  }

  const altTourenMap = new Map(liste(altM.touren).map((t) => [t.id, t]));
  const neuTouren = tourenGeaendertFlag ? normalisiereTouren(neu.touren) : (altM.touren !== undefined ? normalisiereTouren(altM.touren) : undefined);
  const neuTourenMap = new Map((neuTouren || []).map((t) => [t.id, t]));
  let tourenNeu = 0;
  let tourenGeaendert = 0;
  let tourenEntfernt = 0;
  for (const [id, t] of neuTourenMap) {
    if (!altTourenMap.has(id)) tourenNeu += 1;
    else if (!gleich(altTourenMap.get(id), t)) tourenGeaendert += 1;
  }
  for (const id of altTourenMap.keys()) {
    if (!neuTourenMap.has(id)) tourenEntfernt += 1;
  }

  const altPlanObj = istObjekt(altM.tourenPlan) ? altM.tourenPlan : {};
  const neuPlan = planGeaendertFlag ? normalisierePlan(neu.tourenPlan) : (altM.tourenPlan !== undefined ? normalisierePlan(altM.tourenPlan) : undefined);
  const neuPlanObj = neuPlan || {};
  let planNeu = 0;
  let planGeaendert = 0;
  let planEntfernt = 0;
  for (const [k, v] of Object.entries(neuPlanObj)) {
    if (!hat(altPlanObj, k)) planNeu += 1;
    else if (!gleich(altPlanObj[k], v)) planGeaendert += 1;
  }
  for (const k of Object.keys(altPlanObj)) {
    if (!hat(neuPlanObj, k)) planEntfernt += 1;
  }

  const aenderungen = {
    tourenNeu,
    tourenGeaendert,
    tourenEntfernt,
    planNeu,
    planGeaendert,
    planEntfernt,
  };
  const protokollhinweis = `Tourenplan aktualisiert (Touren: +${tourenNeu}/~${tourenGeaendert}/-${tourenEntfernt}, Einteilungen: +${planNeu}/~${planGeaendert}/-${planEntfernt})`;

  return {
    ok: true,
    touren: neuTouren,
    tourenPlan: neuPlan,
    protokollhinweis,
    aenderungen,
  };
}

/**
 * Lokaler Fallback für Qualifikationsgültigkeit (entspricht `fachpruefung.mjs` ohne Importzyklus).
 * @param {any} m
 * @param {any} person
 * @param {string} qualId
 * @param {string} heute
 * @returns {boolean}
 */
function standardQualGueltig(m, person, qualId, heute, qualMap = null) {
  if (!person || !Array.isArray(person.qualifikationen) || !person.qualifikationen.includes(qualId)) return false;
  const q = qualMap ? qualMap.get(qualId) : liste(m && m.qualifikationen).find((x) => x.id === qualId);
  if (!q) return false;
  const n = liste(person.qualNachweise).find((x) => x.qualId === qualId);
  if (q.nurStatus) {
    if (!n || !n.vorhanden) return false;
    if (n.ablauf !== undefined && n.ablauf !== null && n.ablauf !== "") {
      return typeof n.ablauf === "string" && echterTag(n.ablauf) && n.ablauf >= heute;
    }
    return true;
  }
  if (!q.gueltigMonate) return true;
  if (!n || typeof n.ablauf !== "string" || !echterTag(n.ablauf)) return false;
  return n.ablauf >= heute;
}

/**
 * Einmaliger Index für Tourenplan-Prüfungen (gruppiert `tourenPlan` je Tag in O(E)).
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} m
 */
export function tourenplanIndex(m) {
  const touren = liste(m && m.touren);
  const tMap = tourenIndex(m);
  const personenMap = new Map(liste(m && m.personen).map((p) => [String(p.id), p]));
  const qualListe = liste(m && m.qualifikationen);
  const qualMap = new Map();
  const qualKatalog = new Set();
  const qualNameMap = new Map();
  for (let i = 0; i < qualListe.length; i += 1) {
    const q = qualListe[i];
    if (!qualMap.has(q.id)) qualMap.set(q.id, q);
    qualKatalog.add(q.id);
    if (!qualNameMap.has(q.id)) qualNameMap.set(q.id, typeof q.name === "string" && q.name.trim() ? q.name.trim() : q.id);
  }
  /** @type {Map<string, [string, any][]>} */
  const nachTag = new Map();
  const plan = istObjekt(m && m.tourenPlan) ? m.tourenPlan : null;
  if (plan) {
    const keys = Object.keys(plan);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      const sep = k.lastIndexOf("|");
      if (sep <= 0) continue;
      const pid = k.slice(0, sep);
      if (!pid) continue;
      const d = k.slice(sep + 1);
      let l = nachTag.get(d);
      if (!l) { l = []; nachTag.set(d, l); }
      l.push([pid, plan[k]]);
    }
  }
  return { mandant: m, touren, tMap, personenMap, qualMap, qualKatalog, qualNameMap, nachTag };
}

/**
 * Prüft am Tag `tag` Sollbesetzung, Zeitfenster-Überschneidungen derselben Person,
 * unzureichenden Fahrzeitpuffer zwischen zwei Touren derselben Person und fehlende
 * Pflichtqualifikationen. Liefert ausschließlich vorläufige `branche`-Hinweise (sperrt nie).
 *
 * @param {any} m Mandant
 * @param {string} tag JJJJ-MM-TT
 * @param {{ module?: readonly any[], qualGueltig?: (m: any, p: any, qid: string, heute: string) => boolean, heute?: string, index?: ReturnType<typeof tourenplanIndex> | null }} [opt]
 * @returns {any[]}
 */
export function tourenplanBefunde(m, tag, opt = {}) {
  if (!m || !echterTag(tag)) return [];
  const moduleListe = opt && Array.isArray(opt.module) ? opt.module : tourenplanRegistry();
  if (!modulAktiv(m, "tourenplan", moduleListe)) return [];

  const rBesetzung = regelNach("TOUREN-BESETZUNG-01");
  const rQual = regelNach("TOUREN-QUAL-01");
  const rWegezeit = regelNach("TOUREN-WEGEZEIT-01");

  const idx = opt && opt.index && opt.index.mandant === m ? opt.index : null;
  const touren = idx ? idx.touren : liste(m.touren);
  const tMap = idx ? idx.tMap : tourenIndex(m);
  const personenMap = idx ? idx.personenMap : new Map(liste(m.personen).map((p) => [String(p.id), p]));
  const qualListe = idx ? null : liste(m.qualifikationen);
  const qualMap = idx ? idx.qualMap : new Map(qualListe.map((q) => [q.id, q]));
  const qualKatalog = idx ? idx.qualKatalog : new Set(qualListe.map((q) => q.id));
  const qualNameMap = idx ? idx.qualNameMap : new Map(qualListe.map((q) => [q.id, typeof q.name === "string" && q.name.trim() ? q.name.trim() : q.id]));
  const hatCustomQual = typeof opt.qualGueltig === "function";

  /** @type {any[]} */
  const befunde = [];
  /** @type {Map<string, Set<string>>} */
  const besetzungJeTour = new Map();
  const qualGeprueft = new Set();

  /** @type {[string, any][]} */
  let tagesEintraege;
  if (idx) {
    tagesEintraege = idx.nachTag.get(tag) || [];
  } else {
    tagesEintraege = [];
    const plan = istObjekt(m.tourenPlan) ? m.tourenPlan : {};
    const suffix = `|${tag}`;
    for (const [schluessel, wert] of Object.entries(plan)) {
      if (!schluessel.endsWith(suffix)) continue;
      const pid = schluessel.slice(0, -suffix.length);
      if (!pid) continue;
      tagesEintraege.push([pid, wert]);
    }
  }

  for (let ei = 0; ei < tagesEintraege.length; ei += 1) {
    const [pid, wert] = tagesEintraege[ei];

    /** @type {{ tour: string, tourName: string, vonMin: number, bisMin: number, vonStr: string, bisStr: string, puffer: number, tourObj: any }[]} */
    const segmente = [];

    if (typeof wert === "string") {
      const t = tMap.get(wert);
      if (!t || !istObjekt(t.zeitfenster) || !UHRZEIT_MUSTER.test(t.zeitfenster.von) || !UHRZEIT_MUSTER.test(t.zeitfenster.bis)) {
        const b = alsEinteilungsBefund(rBesetzung, {
          zustand: "offen",
          text: `Tourenplan am ${tag}: unbekannte oder unvollständige Tour „${String(wert).slice(0, 40)}“ — nicht bewertbar`,
        });
        if (b) befunde.push(b);
        continue;
      }
      segmente.push({
        tour: t.id,
        tourName: t.name || t.id,
        vonMin: minuten(t.zeitfenster.von),
        bisMin: minuten(t.zeitfenster.bis),
        vonStr: t.zeitfenster.von,
        bisStr: t.zeitfenster.bis,
        puffer: Number.isInteger(t.fahrzeitpufferMinuten) ? t.fahrzeitpufferMinuten : 0,
        tourObj: t,
      });
    } else if (Array.isArray(wert)) {
      let alleGueltig = true;
      for (const a of wert) {
        if (!istObjekt(a) || typeof a.tour !== "string"
          || typeof a.von !== "string" || !UHRZEIT_MUSTER.test(a.von)
          || typeof a.bis !== "string" || !UHRZEIT_MUSTER.test(a.bis)
          || minuten(a.bis) <= minuten(a.von)) {
          alleGueltig = false;
          break;
        }
        const t = tMap.get(a.tour);
        if (!t) {
          const b = alsEinteilungsBefund(rBesetzung, {
            zustand: "offen",
            text: `Tourenplan am ${tag}: unbekannte Tour „${String(a.tour).slice(0, 40)}“ in Abschnittsliste — nicht bewertbar`,
          });
          if (b) befunde.push(b);
          continue;
        }
        segmente.push({
          tour: t.id,
          tourName: t.name || t.id,
          vonMin: minuten(a.von),
          bisMin: minuten(a.bis),
          vonStr: a.von,
          bisStr: a.bis,
          puffer: Number.isInteger(t.fahrzeitpufferMinuten) ? t.fahrzeitpufferMinuten : 0,
          tourObj: t,
        });
      }
      if (!alleGueltig) {
        const b = alsEinteilungsBefund(rWegezeit, {
          zustand: "offen",
          text: `Tourenplan am ${tag}: unlesbare Abschnittsliste — nicht bewertbar`,
        });
        if (b) befunde.push(b);
      }
    } else {
      const b = alsEinteilungsBefund(rBesetzung, {
        zustand: "offen",
        text: `Tourenplan am ${tag}: ungültiger Eintrag — nicht bewertbar`,
      });
      if (b) befunde.push(b);
      continue;
    }

    for (const seg of segmente) {
      let menge = besetzungJeTour.get(seg.tour);
      if (!menge) {
        menge = new Set();
        besetzungJeTour.set(seg.tour, menge);
      }
      menge.add(pid);

      const qKey = `${pid}|${seg.tour}`;
      if (!qualGeprueft.has(qKey)) {
        qualGeprueft.add(qKey);
        const pflicht = Array.isArray(seg.tourObj.pflichtqualifikationen) ? seg.tourObj.pflichtqualifikationen : [];
        if (pflicht.length) {
          const person = personenMap.get(pid);
          if (!person) {
            const b = alsEinteilungsBefund(rQual, {
              zustand: "offen",
              text: `Tour ${seg.tourName} (${seg.tour}): zugeordnete Person am ${tag} nicht gefunden — Qualifikation nicht bewertbar`,
            });
            if (b) befunde.push(b);
          } else {
            for (const qid of pflicht) {
              if (!hatCustomQual && !qualKatalog.has(qid)) {
                const b = alsEinteilungsBefund(rQual, {
                  zustand: "offen",
                  text: `Tour ${seg.tourName} (${seg.tour}): Qualifikation „${String(qid).slice(0, 40)}“ ist nicht bekannt — nicht bewertbar`,
                });
                if (b) befunde.push(b);
                continue;
              }
              const ok = hatCustomQual
                ? !!opt.qualGueltig(m, person, qid, tag)
                : standardQualGueltig(m, person, qid, tag, qualMap);
              if (!ok) {
                const qName = qualNameMap.get(qid) || qid;
                const b = alsEinteilungsBefund(rQual, {
                  zustand: "verletzt",
                  text: `Tour ${seg.tourName} (${seg.tour}): Pflichtqualifikation „${qName}“ fehlt oder ist abgelaufen (${tag})`,
                });
                if (b) befunde.push(b);
              }
            }
          }
        }
      }
    }

    if (segmente.length > 1) {
      segmente.sort((a, b) => a.vonMin - b.vonMin || a.bisMin - b.bisMin);
      let vorher = segmente[0];
      for (let i = 1; i < segmente.length; i += 1) {
        const aktuell = segmente[i];
        if (aktuell.vonMin < vorher.bisMin) {
          const b = alsEinteilungsBefund(rWegezeit, {
            zustand: "verletzt",
            text: `Zeitfenster-Überschneidung am ${tag}: ${vorher.tourName} (${vorher.vonStr}–${vorher.bisStr}) und ${aktuell.tourName} (${aktuell.vonStr}–${aktuell.bisStr})`,
          });
          if (b) befunde.push(b);
          if (aktuell.bisMin > vorher.bisMin) vorher = aktuell;
          continue;
        }
        const luecke = aktuell.vonMin - vorher.bisMin;
        const erforderlich = Math.max(vorher.puffer, aktuell.puffer);
        if (vorher.tour !== aktuell.tour && erforderlich > 0 && luecke < erforderlich) {
          const b = alsEinteilungsBefund(rWegezeit, {
            zustand: "verletzt",
            text: `Fahrzeitpuffer zu knapp am ${tag} zwischen ${vorher.tourName} (${vorher.bisStr}) und ${aktuell.tourName} (${aktuell.vonStr}): ${luecke} Min., benötigt ${erforderlich} Min.`,
          });
          if (b) befunde.push(b);
        }
        vorher = aktuell;
      }
    }
  }

  for (const t of touren) {
    if (!Number.isInteger(t.sollbesetzung) || t.sollbesetzung < 1) continue;
    const ist = besetzungJeTour.get(t.id)?.size || 0;
    if (ist < t.sollbesetzung) {
      const b = alsEinteilungsBefund(rBesetzung, {
        zustand: "verletzt",
        text: `Tour ${t.name || t.id} (${t.id}): ${ist} von ${t.sollbesetzung} besetzt (${tag})`,
      });
      if (b) befunde.push(b);
    }
  }

  return befunde;
}
