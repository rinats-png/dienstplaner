/* ==========================================================================
   MODUL REVIERKONTROLLE — Werk- & Objektschutz (Track C, BE-12 P0.2)

   Fachmodul für das Branchenpaket `werk_objektschutz` (99 €), in Synergie
   mit `posten`, `wachbuch` und `objektbericht`:
     - Sachfeld `reviere`: Revier-ID, Werk-/Tor-Bezeichnung, Kontrollpunkte
       ({ id, bezeichnung, pflicht }), Kontrollintervall (15–1440 Min.),
       Sollbesetzung (>= 1), optionale Pflichtqualifikationen (z. B.
       sachkunde_34a, brandschutzhelfer, werkschutz_ihk, ersthelfer),
       optionaler Objektbezug (`objektId`).
     - Personenfeld `revierPlan`: Form { "personId|JJJJ-MM-TT": revierId |
       [{ revier, von, bis, kontrollpunkte }] } (keine Überschneidungen).
     - Compliance: `mitbestimmung: true` (§ 87 Abs. 1 Nr. 6 BetrVG, fail-closed
       ohne bestätigte Grundlage) und `bewachvFrist: true` (T-08, kein vorzeitiges
       automatisches Löschen ohne geprüften BewachV-Fristtyp).
     - Regeln: ausschließlich vorläufige Hinweise (`pruefstatus: "provisional"`,
       `hoechsteStufe: "hinweis"`, Befundart `"branche"`), sperren nie;
       § 34a GewO nur als Hinweis zur Einzelfallprüfung, keine festen
       Rechtszahlen im Code.

   Rein: keine Ablage, keine Uhr (Stichtag/Tag kommen als Argument).
   ========================================================================== */
import { modulAktiv, mitbestimmungBestaetigt, modulEinstellung, gleich } from "./branchenmodule.mjs";
import { branchenregel, alsEinteilungsBefund } from "./branchenkatalog.mjs";

export const REVIERKONTROLLE_ID = "revierkontrolle";
export const REVIERKONTROLLE_PAKET = "werk_objektschutz";

export const REVIERKONTROLLE_GRENZEN = Object.freeze({
  reviere: 200,
  kontrollpunkteJeRevier: 100,
  planEintraege: 200_000,
  abschnitteJeTag: 24,
  intervallMin: 15,
  intervallMax: 1440,
  sollMin: 1,
  sollMax: 99,
  qualifikationenMax: 50,
  textMax: 120,
  idMax: 60,
  tageSpanne: 731,
});

export const REVIERKONTROLLE_STANDARD_QUALIFIKATIONEN = Object.freeze([
  "sachkunde_34a",
  "brandschutzhelfer",
  "werkschutz_ihk",
  "ersthelfer",
]);

export const BEWACHV_FRIST_HINWEIS = "Aufbewahrungsschutz aktiv (BewachV, T-08): Aufzeichnungen der Revierkontrolle "
  + "werden nicht pauschal nach dem Eintragstag gelöscht, solange kein geprüfter BewachV-Fristtyp hinterlegt ist.";

const REVIER_FELDER = Object.freeze([
  "id",
  "bezeichnung",
  "kontrollpunkte",
  "kontrollintervallMinuten",
  "sollbesetzung",
  "qualifikationen",
  "objektId",
]);
const KONTROLLPUNKT_FELDER = Object.freeze(["id", "bezeichnung", "pflicht"]);
const ABSCHNITT_FELDER = Object.freeze(["revier", "von", "bis", "kontrollpunkte"]);

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
const liste = (w) => (Array.isArray(w) ? w.filter(istObjekt) : []);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const uhrMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

const idOk = (s) => typeof s === "string"
  && s.length >= 1
  && s.length <= REVIERKONTROLLE_GRENZEN.idMax
  && s.trim() === s
  && !s.includes("|")
  && !/\s/.test(s);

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

const TAG_PLUS_CACHE = new Map();
const tagPlus = (s, n) => {
  const k = `${s}|${n}`;
  const hit = TAG_PLUS_CACHE.get(k);
  if (hit !== undefined) return hit;
  const v = new Date(new Date(`${s}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
  if (TAG_PLUS_CACHE.size > 4096) TAG_PLUS_CACHE.clear();
  TAG_PLUS_CACHE.set(k, v);
  return v;
};

const textKurz = (s, max = REVIERKONTROLLE_GRENZEN.textMax) => typeof s === "string" && !!s.trim() && s.length <= max;

const formatMin = (m) => {
  const norm = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(norm / 60)).padStart(2, "0")}:${String(norm % 60).padStart(2, "0")}`;
};

/**
 * Intervall eines Kontrollgang-Abschnitts in Minuten [s, e) mit Nachtübergang (e > 1440).
 * Liefert null bei ungültigem Format oder `von === bis`.
 * @param {string} von
 * @param {string} bis
 * @returns {{ s: number, e: number, dauer: number } | null}
 */
function abschnittIntervall(von, bis) {
  if (typeof von !== "string" || typeof bis !== "string" || !ZEIT.test(von) || !ZEIT.test(bis)) return null;
  const s = uhrMin(von);
  let e = uhrMin(bis);
  if (e === s) return null;
  if (e < s) e += 1440;
  return { s, e, dauer: e - s };
}

/** Prüft, ob zwei 24h-Intervalle (inkl. Überhang über Mitternacht) einander echt überlappen. */
function ueberlappen(a, b) {
  const schneidet = (s1, e1, s2, e2) => Math.max(s1, s2) < Math.min(e1, e2);
  return schneidet(a.s, a.e, b.s, b.e)
    || schneidet(a.s + 1440, a.e + 1440, b.s, b.e)
    || schneidet(a.s, a.e, b.s + 1440, b.e + 1440);
}

/**
 * Registerregeln des Moduls (vorläufig, höchstens Hinweis, nie Sperre).
 * Keine erfundenen festen Rechtszahlen (§ 34a GewO nur als Hinweis zur Einzelfallprüfung).
 */
export const REVIERKONTROLLE_REGELN = Object.freeze([
  branchenregel({
    id: "REVIER-BESETZUNG-01",
    modul: REVIERKONTROLLE_ID,
    typ: "besetzungsregel",
    bezeichnung: "Sollbesetzung eines Reviers",
    ebene: "betrieb",
    scope: { branche: ["werk_objektschutz", "sicherheit"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "reviere.sollbesetzung" },
    pruefhinweis: "Die Sollbesetzung je Revier legt der Betrieb nach Auftrag und Gefährdungsbeurteilung fest; "
      + "keine Rechtsvorschrift mit festen Zahlen. Stufe nach Nutzerentscheidung (G4).",
  }),
  branchenregel({
    id: "REVIER-QUAL-01",
    modul: REVIERKONTROLLE_ID,
    typ: "besetzungsregel",
    bezeichnung: "Qualifikation für ein Revier",
    ebene: "betrieb",
    scope: { branche: ["werk_objektschutz", "sicherheit"] },
    parameter: { anforderungen: [{ art: "anzahlMit", merkmal: "qual", min: 1 }], bedarfAus: "reviere.qualifikationen" },
    pruefhinweis: "Welche Qualifikation ein Revier verlangt, trägt der Betrieb ein; ob die Sachkunde nach "
      + "§ 34a GewO für die Tätigkeit vorgeschrieben ist, an der Primärquelle und im Einzelfall prüfen. "
      + "Keine festen Rechtszahlen im Code.",
  }),
  branchenregel({
    id: "REVIER-INTERVALL-01",
    modul: REVIERKONTROLLE_ID,
    typ: "grenzregel",
    bezeichnung: "Kontrollintervall, Pflicht-Kontrollpunkte und zeitliche Überschneidungen",
    ebene: "betrieb",
    scope: { branche: ["werk_objektschutz", "sicherheit"] },
    parameter: {
      groesse: "Kontrollintervall in Minuten",
      mindestens: REVIERKONTROLLE_GRENZEN.intervallMin,
      hoechstens: REVIERKONTROLLE_GRENZEN.intervallMax,
      bedarfAus: "reviere.kontrollintervallMinuten",
    },
    pruefhinweis: "Kontrollintervalle und Pflicht-Kontrollpunkte legt der Betrieb nach Auftrag und "
      + "Gefährdungsbeurteilung fest; keine Rechtsvorschrift mit festen Zahlen. Hinweise sperren nie.",
  }),
]);

/** Alle Reviere eines Betriebs nach Kennung. @param {any} m @returns {Map<string, any>} */
export function revierIndex(m) {
  const ix = new Map();
  for (const r of liste(m && m.reviere)) {
    if (idOk(r.id)) ix.set(r.id, r);
  }
  return ix;
}

/**
 * Prüft ein einzelnes Revier-ID-Verzeichnis im Betrieb (Waisenschutz & Art.-16-Grundlage).
 * @param {any} w
 * @param {any} m
 * @returns {boolean}
 */
export function bekanntesRevier(w, m) {
  return idOk(w) && liste(m && m.reviere).some((r) => r.id === w);
}

/**
 * Prüft einen Abschnitt eines Revierplan-Eintrags.
 * @param {any} a
 * @param {Map<string, any> | null} ix
 * @returns {string | null}
 */
function pruefeAbschnitt(a, ix) {
  if (!istObjekt(a)) return "Revierplan: jeder Kontrollgang-Abschnitt ist ein Datensatz.";
  if (Object.keys(a).some((k) => !ABSCHNITT_FELDER.includes(k))) {
    return "Revierplan: unbekannte Felder im Kontrollgang-Abschnitt.";
  }
  if (!idOk(a.revier)) return "Revierplan: Revier-Kennung im Abschnitt fehlt oder ist ungültig.";
  const rev = ix ? ix.get(a.revier) : null;
  if (ix && !rev) return "Revierplan: das angegebene Revier ist im Betrieb unbekannt.";
  if (!abschnittIntervall(a.von, a.bis)) {
    return "Revierplan: Abschnitt braucht gültige Uhrzeiten von/bis (HH:MM) mit unterschiedlicher Start- und Endzeit.";
  }
  if (!Array.isArray(a.kontrollpunkte) || a.kontrollpunkte.length > REVIERKONTROLLE_GRENZEN.kontrollpunkteJeRevier) {
    return "Revierplan: Kontrollpunkte im Abschnitt als Liste erwartet.";
  }
  const kpGesehen = new Set();
  const bekannteKp = rev && Array.isArray(rev.kontrollpunkte)
    ? new Set(liste(rev.kontrollpunkte).map((kp) => kp.id))
    : null;
  for (const kpid of a.kontrollpunkte) {
    if (!idOk(kpid)) return "Revierplan: ungültige Kontrollpunkt-Kennung im Abschnitt.";
    if (kpGesehen.has(kpid)) return "Revierplan: doppelte Kontrollpunkt-Kennung im selben Abschnitt.";
    kpGesehen.add(kpid);
    if (bekannteKp && !bekannteKp.has(kpid)) {
      return "Revierplan: ein angegebener Kontrollpunkt gehört nicht zum gewählten Revier.";
    }
  }
  return null;
}

/**
 * Prüft eine Liste von Kontrollgang-Abschnitten inklusive Überschneidungsschutz.
 * @param {any} arr
 * @param {Map<string, any> | null} ix
 * @returns {string | null}
 */
function pruefeAbschnitte(arr, ix) {
  if (!Array.isArray(arr) || arr.length === 0) {
    return "Revierplan: mindestens ein Kontrollgang-Abschnitt oder eine Revier-Kennung erwartet.";
  }
  if (arr.length > REVIERKONTROLLE_GRENZEN.abschnitteJeTag) {
    return `Revierplan: höchstens ${REVIERKONTROLLE_GRENZEN.abschnitteJeTag} Abschnitte je Person und Tag.`;
  }
  /** @type {{ s: number, e: number, dauer: number }[]} */
  const intervalle = [];
  for (const a of arr) {
    const f = pruefeAbschnitt(a, ix);
    if (f) return f;
    const iv = /** @type {{ s: number, e: number, dauer: number }} */ (abschnittIntervall(a.von, a.bis));
    if (intervalle.some((vor) => ueberlappen(vor, iv))) {
      return "Revierplan: Kontrollgang-Abschnitte einer Person dürfen sich zeitlich nicht überschneiden.";
    }
    intervalle.push(iv);
  }
  return null;
}

/**
 * Art.-16-Berichtigungsschema für `revierPlan`: akzeptiert nur eine bekannte
 * Revier-Kennung oder eine gültige, überschneidungsfreie Abschnittsliste,
 * deren Reviere und Kontrollpunkte im Betrieb existieren (Waisenschutz).
 * @param {any} w
 * @param {any} m
 * @returns {boolean}
 */
export function bekanntesRevierOderAbschnitt(w, m) {
  if (typeof w === "string") return bekanntesRevier(w, m);
  if (!Array.isArray(w)) return false;
  return pruefeAbschnitte(w, revierIndex(m)) === null;
}

/**
 * Modulvertrag für Registry (`BRANCHENMODULE`), Aufbewahrung (`bewachvFrist`),
 * Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG) und Ausnahmeweg (Art. 16/17 DSGVO).
 */
export const REVIERKONTROLLE_MODUL_VERTRAG = Object.freeze({
  id: REVIERKONTROLLE_ID,
  merkmal: REVIERKONTROLLE_ID,
  name: "Revierkontrolle & Werkschutz",
  pakete: Object.freeze([REVIERKONTROLLE_PAKET]),
  status: "vorlaeufig",
  abhaengigVon: Object.freeze([]),
  mitbestimmung: true,
  bewachvFrist: true,
  parameter: Object.freeze({}),
  regelIds: Object.freeze(REVIERKONTROLLE_REGELN.map((r) => r.id)),
  datenfelder: Object.freeze(["reviere", "revierPlan"]),
  personenfelder: Object.freeze(["revierPlan"]),
  sachfelder: Object.freeze(["reviere"]),
  ausnahmeUi: true,
  beschreibung: "Reviere mit Werk-/Tor-Bezeichnung, Pflicht-Kontrollpunkten, Kontrollintervall (15–1440 Min.), "
    + "Sollbesetzung und Qualifikationen; Einteilung je Person und Tag oder in überschneidungsfreien Kontrollgang-Abschnitten.",
  abnahme: Object.freeze({
    datum: "2026-12-24",
    nachweis: "Track C BE-12 P0.2 (W-BP-WERK); pruefungen/modul-revierkontrolle.test.js",
  }),
  berichtigungsWerte: Object.freeze({
    revierPlan: bekanntesRevierOderAbschnitt,
  }),
});

/** Standard-Modulliste, solange die zentrale Registry (`BRANCHENMODULE`) noch nicht verdrahtet ist. */
export const REVIERKONTROLLE_MODULE_LISTE = Object.freeze([REVIERKONTROLLE_MODUL_VERTRAG]);

/**
 * Wirkt das Modul im Betrieb (Paket `werk_objektschutz` gebucht & nicht gekündigt,
 * Status wirksam, eingeschaltet UND Mitbestimmungsgrundlage bestätigt)?
 * @param {any} m
 * @param {readonly any[]} [module]
 * @param {string} [stichtag]
 * @returns {boolean}
 */
export function revierkontrolleAktiv(m, module = REVIERKONTROLLE_MODULE_LISTE, stichtag = undefined) {
  return stichtag !== undefined
    ? modulAktiv(m, REVIERKONTROLLE_ID, module, new Set(), stichtag)
    : modulAktiv(m, REVIERKONTROLLE_ID, module);
}

/**
 * Alle Revier-Kennungen, auf die ein Revierplan-Wert verweist.
 * @param {any} wert
 * @returns {string[]}
 */
export function revierIdsVon(wert) {
  if (typeof wert === "string") return idOk(wert) ? [wert] : [];
  if (!Array.isArray(wert)) return [];
  const ids = new Set();
  for (const a of wert) if (istObjekt(a) && idOk(a.revier)) ids.add(a.revier);
  return [...ids];
}

/**
 * Prüft das Sachfeld `reviere`. Leer oder fehlend ist zulässig.
 * @param {any} reviere
 * @returns {string | null}
 */
export function pruefeReviere(reviere) {
  if (reviere === undefined || reviere === null) return null;
  if (!Array.isArray(reviere)) return "Reviere: erwartet wird eine Liste.";
  if (reviere.length > REVIERKONTROLLE_GRENZEN.reviere) {
    return `Reviere: höchstens ${REVIERKONTROLLE_GRENZEN.reviere} Reviere.`;
  }
  const revierIds = new Set();
  for (const r of reviere) {
    if (!istObjekt(r)) return "Revier: erwartet wird ein Datensatz.";
    if (Object.keys(r).some((k) => !REVIER_FELDER.includes(k))) return "Revier: unbekannte Felder.";
    if (!idOk(r.id)) return "Revier: Kennung fehlt oder ist ungültig.";
    if (revierIds.has(r.id)) return "Revier: Kennung kommt doppelt vor.";
    revierIds.add(r.id);
    if (!textKurz(r.bezeichnung)) return "Revier: Werk-/Tor-Bezeichnung fehlt oder ist zu lang.";
    if (!Number.isInteger(r.kontrollintervallMinuten)
      || r.kontrollintervallMinuten < REVIERKONTROLLE_GRENZEN.intervallMin
      || r.kontrollintervallMinuten > REVIERKONTROLLE_GRENZEN.intervallMax) {
      return `Revier: Kontrollintervall muss eine ganze Zahl von ${REVIERKONTROLLE_GRENZEN.intervallMin} bis ${REVIERKONTROLLE_GRENZEN.intervallMax} Minuten sein.`;
    }
    if (!Number.isInteger(r.sollbesetzung)
      || r.sollbesetzung < REVIERKONTROLLE_GRENZEN.sollMin
      || r.sollbesetzung > REVIERKONTROLLE_GRENZEN.sollMax) {
      return `Revier: Sollbesetzung muss eine ganze Zahl von ${REVIERKONTROLLE_GRENZEN.sollMin} bis ${REVIERKONTROLLE_GRENZEN.sollMax} sein.`;
    }
    if (!Array.isArray(r.kontrollpunkte)) return "Revier: Kontrollpunkte müssen eine Liste sein.";
    if (r.kontrollpunkte.length > REVIERKONTROLLE_GRENZEN.kontrollpunkteJeRevier) {
      return `Revier: höchstens ${REVIERKONTROLLE_GRENZEN.kontrollpunkteJeRevier} Kontrollpunkte je Revier.`;
    }
    const kpIds = new Set();
    for (const kp of r.kontrollpunkte) {
      if (!istObjekt(kp)) return "Kontrollpunkt: erwartet wird ein Datensatz.";
      if (Object.keys(kp).some((k) => !KONTROLLPUNKT_FELDER.includes(k))) {
        return "Kontrollpunkt: unbekannte Felder.";
      }
      if (!idOk(kp.id)) return "Kontrollpunkt: Kennung fehlt oder ist ungültig.";
      if (kpIds.has(kp.id)) return "Kontrollpunkt: Kennung kommt im selben Revier doppelt vor.";
      kpIds.add(kp.id);
      if (!textKurz(kp.bezeichnung)) return "Kontrollpunkt: Bezeichnung fehlt oder ist zu lang.";
      if (typeof kp.pflicht !== "boolean") return "Kontrollpunkt: Feld pflicht muss wahr oder falsch sein.";
    }
    if (r.qualifikationen !== undefined && r.qualifikationen !== null) {
      if (!Array.isArray(r.qualifikationen)
        || r.qualifikationen.length > REVIERKONTROLLE_GRENZEN.qualifikationenMax
        || r.qualifikationen.some((q) => !idOk(q))) {
        return "Revier: Qualifikationen als Liste gültiger Kennungen erwartet.";
      }
    }
    if (r.objektId !== undefined && r.objektId !== null && !idOk(r.objektId)) {
      return "Revier: Objektbezug ungültig.";
    }
  }
  return null;
}

/**
 * Prüft das Personenfeld `revierPlan` ({ "personId|JJJJ-MM-TT": revierId | Abschnitte[] }).
 * Mit `alt` werden nur neue oder geänderte Einträge streng geprüft (Altbestand blockiert nicht).
 * @param {any} plan
 * @param {any} [alt]
 * @param {Map<string, any> | null} [reviereIx]
 * @param {Set<string> | null} [personenIds]
 * @returns {string | null}
 */
export function pruefeRevierPlan(plan, alt = null, reviereIx = null, personenIds = null) {
  if (plan === undefined || plan === null) return null;
  if (!istObjekt(plan)) return "Revierplan: erwartet wird { \"Person|Tag\": Revier oder Abschnitte }.";
  const schluessel = Object.keys(plan);
  if (schluessel.length > REVIERKONTROLLE_GRENZEN.planEintraege) {
    return `Revierplan: höchstens ${REVIERKONTROLLE_GRENZEN.planEintraege} Einträge.`;
  }
  const vorher = istObjekt(alt) ? alt : {};
  for (const k of schluessel) {
    if (hat(vorher, k) && gleich(vorher[k], plan[k])) continue;
    const i = k.lastIndexOf("|");
    if (i < 1 || i > REVIERKONTROLLE_GRENZEN.idMax || !echterTag(k.slice(i + 1))) {
      return "Revierplan: Schlüssel haben die Form „Person|JJJJ-MM-TT“.";
    }
    const personId = k.slice(0, i);
    if (!idOk(personId)) return "Revierplan: ungültige Personenkennung im Schlüssel.";
    if (personenIds && !personenIds.has(personId)) {
      return "Revierplan: zugeordnete Person gehört nicht zum Betrieb.";
    }
    const wert = plan[k];
    if (typeof wert === "string") {
      if (!idOk(wert)) return "Revierplan: ungültige Revier-Kennung.";
      if (reviereIx && !reviereIx.has(wert)) return "Revierplan: das angegebene Revier ist im Betrieb unbekannt.";
    } else if (Array.isArray(wert)) {
      const f = pruefeAbschnitte(wert, reviereIx);
      if (f) return f;
    } else {
      return "Revierplan: erwartet wird eine Revier-Kennung oder eine Liste von Kontrollgang-Abschnitten.";
    }
  }
  return null;
}

/**
 * Löst eine Berechtigungsangabe streng fail-closed auf.
 * - `reviere` (Konfiguration, Intervalle, Qualifikationen): nur Leitung/org.edit (nicht Demo).
 * - `revierPlan` (Einteilung): Leitung oder Planung (nicht Demo).
 */
function rechteAus(berechtigung) {
  if (berechtigung === "leitung" || berechtigung === "org.edit") {
    return { darfReviere: true, darfPlan: true };
  }
  if (berechtigung === "planer" || berechtigung === "planung" || berechtigung === "voll") {
    return { darfReviere: false, darfPlan: true };
  }
  if (istObjekt(berechtigung) && berechtigung.demo !== true) {
    const darfReviere = berechtigung.darfOrgEdit === true
      || berechtigung.rolle === "leitung"
      || berechtigung.rolle === "kunde";
    const darfPlan = darfReviere
      || berechtigung.umfang === "voll"
      || berechtigung.rolle === "planer";
    return { darfReviere, darfPlan };
  }
  return { darfReviere: false, darfPlan: false };
}

/**
 * Strenger Schreibweg für `reviere` und `revierPlan`:
 *   - Modul- und Mitbestimmungs-Guard (§ 87 Abs. 1 Nr. 6 BetrVG, fail-closed)
 *   - Rollen-/Berechtigungsprüfung (Demo gesperrt)
 *   - Formprüfung (Intervall 15–1440, Soll >= 1, keine Überschneidungen, keine unbekannten Felder)
 *   - Waisenschutz (entferntes Revier oder entfernter Kontrollpunkt darf keine Zuordnung im Plan behalten)
 *
 * Einzige Ausnahme vom Modul-Guard: geprüfte Löschung nach Art. 17 DSGVO (`kontext.ausnahme`).
 *
 * @param {any} alt gespeicherter Betrieb
 * @param {any} neu übermittelter Betrieb
 * @param {any} berechtigung Rolle oder Rechtekontext
 * @param {{ module?: readonly any[], liste?: readonly any[], waisen?: boolean, bekannt?: boolean, ausnahme?: any, stichtag?: string, modulGeprueft?: boolean }} [kontext]
 * @returns {{ mandant: any, grund?: undefined, code?: undefined } | { grund: string, code: string, mandant?: undefined }}
 */
export function revierkontrolleZusammen(alt, neu, berechtigung, kontext = {}) {
  if (!istObjekt(neu)) return { mandant: neu };
  const altObj = istObjekt(alt) ? alt : {};
  const reviereGeaendert = hat(neu, "reviere") && !gleich(altObj.reviere, neu.reviere);
  const planGeaendert = hat(neu, "revierPlan") && !gleich(altObj.revierPlan, neu.revierPlan);
  if (!reviereGeaendert && !planGeaendert) return { mandant: neu };

  const ausnahme = kontext && istObjekt(kontext.ausnahme) ? kontext.ausnahme : null;
  const istLoeschung = !!ausnahme && ausnahme.modul === REVIERKONTROLLE_ID && ausnahme.art === "loeschung";
  /* W58 F-04: Art. 16 (Berichtigung) bleibt wie Art. 17 auch auf abgeschaltetem Modul möglich (modul-wege.mjs); der
     Waisenschutz (unten) wird weiterhin nur bei Löschung gelockert. */
  const istAusnahme = istLoeschung || (!!ausnahme && ausnahme.modul === REVIERKONTROLLE_ID && ausnahme.art === "berichtigung");
  const module = Array.isArray(kontext.module) ? kontext.module
    : Array.isArray(kontext.liste) ? kontext.liste
    : REVIERKONTROLLE_MODULE_LISTE;

  /* Mitbestimmungs- und Aktiv-Guard: maßgeblich ist der gespeicherte Stand (pakete & einstellungen), außer der Aufrufer
     (modul-wege.mjs `weg`) hat modulAktiv bereits gegen den servergeprüften Stand nach branchenmoduleZusammen verifiziert. */
  if (!istAusnahme && kontext.modulGeprueft !== true) {
    const aktiv = revierkontrolleAktiv(altObj, module, kontext.stichtag);
    if (!aktiv) {
      const einstellung = modulEinstellung(altObj, REVIERKONTROLLE_ID);
      if (einstellung && einstellung.an === true && !mitbestimmungBestaetigt(einstellung)) {
        return {
          grund: "Branchenmodul revierkontrolle: Ohne bestätigte Mitbestimmungsgrundlage (§ 87 Abs. 1 Nr. 6 BetrVG) sind Änderungen gesperrt.",
          code: "MITBESTIMMUNG_FEHLT",
        };
      }
      return {
        grund: "Branchenmodul revierkontrolle wirkt in diesem Betrieb nicht (nicht gebucht, ausgeschaltet, in Vorbereitung oder ohne Mitbestimmungsbestätigung).",
        code: "MODUL_WIRKT_NICHT",
      };
    }
  }

  /* Berechtigungsprüfung (fail-closed, Demo gesperrt). */
  const { darfReviere, darfPlan } = rechteAus(berechtigung);
  if (reviereGeaendert && !darfReviere) {
    return {
      grund: "Revierkontrolle: Änderungen an den Revieren darf nur die Leitung (org.edit).",
      code: "BERECHTIGUNG",
    };
  }
  if (planGeaendert && !darfPlan) {
    return {
      grund: "Revierkontrolle: Änderungen am Revierplan dürfen nur Leitung und Planung.",
      code: "BERECHTIGUNG",
    };
  }

  const waisen = kontext.waisen !== undefined ? kontext.waisen : !istLoeschung;
  const bekannt = kontext.bekannt !== undefined ? kontext.bekannt : true;

  /* 1. Sachfeld `reviere` prüfen */
  if (reviereGeaendert) {
    const f = pruefeReviere(neu.reviere);
    if (f) return { grund: f, code: "REVIER_FORM" };
  }

  const effektiveReviere = hat(neu, "reviere") ? neu.reviere : altObj.reviere;
  const effektiverPlan = hat(neu, "revierPlan") ? neu.revierPlan : altObj.revierPlan;
  const neuIx = revierIndex({ reviere: effektiveReviere });

  /* 2. Personenfeld `revierPlan` prüfen */
  if (planGeaendert) {
    const personenQuelle = Array.isArray(altObj.personen) ? altObj.personen
      : Array.isArray(neu.personen) ? neu.personen
      : null;
    const personenIds = personenQuelle
      ? new Set(liste(personenQuelle).filter((p) => p.id !== undefined && p.id !== null).map((p) => String(p.id)))
      : null;
    const f2 = pruefeRevierPlan(neu.revierPlan, altObj.revierPlan, bekannt ? neuIx : null, personenIds);
    if (f2) return { grund: f2, code: "REVIERPLAN_FORM" };
  }

  /* 3. Waisenschutz: kein Revier oder Kontrollpunkt entfernen, solange der Revierplan darauf verweist. */
  if (waisen && reviereGeaendert && istObjekt(effektiverPlan)) {
    const altIx = revierIndex(altObj);
    const entferntReviere = new Set([...altIx.keys()].filter((id) => !neuIx.has(id)));
    if (entferntReviere.size > 0) {
      for (const wert of Object.values(effektiverPlan)) {
        if (revierIdsVon(wert).some((id) => entferntReviere.has(id))) {
          return {
            grund: "Revierplan: ein entferntes Revier hat noch Einteilungen — erst die Einteilungen lösen.",
            code: "WAISEN_REVIER",
          };
        }
      }
    }
    for (const [rid, altRev] of altIx.entries()) {
      const neuRev = neuIx.get(rid);
      if (!neuRev) continue;
      const neuKp = new Set(liste(neuRev.kontrollpunkte).map((kp) => kp.id));
      const entferntKp = new Set(liste(altRev.kontrollpunkte).map((kp) => kp.id).filter((id) => !neuKp.has(id)));
      if (entferntKp.size === 0) continue;
      for (const wert of Object.values(effektiverPlan)) {
        if (!Array.isArray(wert)) continue;
        for (const a of wert) {
          if (istObjekt(a) && a.revier === rid && Array.isArray(a.kontrollpunkte)
            && a.kontrollpunkte.some((kpid) => entferntKp.has(kpid))) {
            return {
              grund: "Revierplan: ein entfernter Kontrollpunkt wird noch in Kontrollgang-Abschnitten verwendet — erst die Zuordnung lösen.",
              code: "WAISEN_KONTROLLPUNKT",
            };
          }
        }
      }
    }
  }

  return { mandant: neu };
}

/**
 * Lokaler Fallback für Qualifikationsgültigkeit (spiegelt `fachpruefung.mjs` ohne Importzyklus).
 * @param {any} m
 * @param {any} person
 * @param {string} qualId
 * @param {string} tag
 * @returns {boolean}
 */
function standardQualGueltig(m, person, qualId, tag, qualMap = null) {
  if (!person || !Array.isArray(person.qualifikationen) || !person.qualifikationen.includes(qualId)) return false;
  const q = qualMap ? qualMap.get(String(qualId)) : liste(m && m.qualifikationen).find((x) => x.id === qualId);
  const nachweis = liste(person.qualNachweise).find((x) => x.qualId === qualId);
  if (!q) return false;
  if (q.nurStatus) {
    if (!nachweis || !nachweis.vorhanden) return false;
    if (nachweis.ablauf !== undefined && nachweis.ablauf !== null && nachweis.ablauf !== "") {
      return typeof nachweis.ablauf === "string" && echterTag(nachweis.ablauf) && nachweis.ablauf >= tag;
    }
    return true;
  }
  if (!q.gueltigMonate) return true;
  if (!nachweis || typeof nachweis.ablauf !== "string" || !echterTag(nachweis.ablauf)) return false;
  return nachweis.ablauf >= tag;
}

/**
 * Einmaliger Index für Revierkontrolle-Prüfungen (gruppiert `revierPlan` und
 * Wachbuch-Kontrollgänge je Tag in O(E + W)).
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} m
 */
export function revierkontrolleIndex(m) {
  const reviere = liste(m && m.reviere);
  const personenMap = new Map(liste(m && m.personen).filter((p) => p.id !== undefined && p.id !== null).map((p) => [String(p.id), p]));
  const qualMap = new Map(liste(m && m.qualifikationen).map((q) => [String(q.id), q]));
  /** @type {Map<string, [string, any][]>} */
  const nachTag = new Map();
  /** @type {Map<string, [string, any[]][]>} */
  const listenNachTag = new Map();
  const plan = istObjekt(m && m.revierPlan) ? m.revierPlan : null;
  if (plan) {
    const keys = Object.keys(plan);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      const sep = k.lastIndexOf("|");
      if (sep <= 0) continue;
      const pid = k.slice(0, sep);
      if (!pid) continue;
      const d = k.slice(sep + 1);
      const wert = plan[k];
      let l = nachTag.get(d);
      if (!l) { l = []; nachTag.set(d, l); }
      l.push([pid, wert]);
      if (Array.isArray(wert)) {
        let ll = listenNachTag.get(d);
        if (!ll) { ll = []; listenNachTag.set(d, ll); }
        ll.push([pid, wert]);
      }
    }
  }
  /** @type {Map<string, any[]>} */
  const kontrollgaengeNachTag = new Map();
  if (istObjekt(m && m.wachbuch)) {
    const werte = Object.values(m.wachbuch);
    for (let i = 0; i < werte.length; i += 1) {
      const e = werte[i];
      if (!istObjekt(e) || e.art !== "kontrollgang") continue;
      const kgTag = typeof e.datum === "string" && echterTag(e.datum) ? e.datum : "__ohne__";
      let l = kontrollgaengeNachTag.get(kgTag);
      if (!l) { l = []; kontrollgaengeNachTag.set(kgTag, l); }
      l.push(e);
    }
  }
  return { mandant: m, reviere, personenMap, qualMap, nachTag, listenNachTag, kontrollgaengeNachTag };
}

const regelMap = new Map(REVIERKONTROLLE_REGELN.map((r) => [r.id, r]));

/**
 * Erzeugt die vorläufigen Befunde der Revierkontrolle für einen Kalendertag:
 *   1. Zeitliche Überschneidungen je Person im Revierplan (auch bei Altbestand)
 *   2. Sollbesetzung je Revier (`REVIER-BESETZUNG-01`)
 *   3. Pflichtqualifikationen je Revier (`REVIER-QUAL-01`)
 *   4. Pflicht-Kontrollpunkte abgedeckt (`REVIER-INTERVALL-01`)
 *   5. Kontrollintervall eingehalten vs. überschritten (`REVIER-INTERVALL-01`)
 *
 * Alle Befunde sind vorläufige `branche`-Hinweise (`stufe: "hinweis"`, sperren nie).
 * Inaktives Modul oder fehlende Mitbestimmungsbestätigung → `[]` (fail-closed).
 *
 * @param {any} m Betrieb
 * @param {string} tag JJJJ-MM-TT
 * @param {{
 *   module?: readonly any[],
 *   qualGueltig?: (m: any, person: any, qualId: string, tag: string) => boolean,
 *   personenImDienst?: any[] | null,
 *   kontrollgaenge?: { revier?: string, revierId?: string, objektId?: string, datum?: string, uhrzeit: string, kontrollpunkte?: string[] }[] | null,
 *   fenster?: { von: string, bis: string } | null,
 *   stichtag?: string,
 *   index?: ReturnType<typeof revierkontrolleIndex> | null,
 * }} [opt]
 * @returns {any[]}
 */
export function revierkontrolleBefunde(m, tag, opt = {}) {
  const module = Array.isArray(opt.module) ? opt.module : /** @type {readonly any[]} */ (REVIERKONTROLLE_MODULE_LISTE);
  if (!istObjekt(m) || !echterTag(tag) || !modulAktiv(m, REVIERKONTROLLE_ID, module, undefined, opt.stichtag) || !revierkontrolleAktiv(m, module, opt.stichtag)) return [];

  const idx = opt && opt.index && opt.index.mandant === m ? opt.index : null;
  const hatCustomQual = typeof opt.qualGueltig === "function";
  const qualPruefen = hatCustomQual ? opt.qualGueltig : standardQualGueltig;
  const reviere = idx ? idx.reviere : liste(m.reviere);
  const plan = istObjekt(m.revierPlan) ? m.revierPlan : {};
  const personenMap = idx ? idx.personenMap : new Map(liste(m.personen).filter((p) => p.id !== undefined && p.id !== null).map((p) => [String(p.id), p]));
  const dienstFilter = Array.isArray(opt.personenImDienst)
    ? new Set(opt.personenImDienst.map((x) => String(istObjekt(x) ? x.id : x)))
    : null;
  const qualMap = idx ? idx.qualMap : new Map(liste(m.qualifikationen).map((q) => [String(q.id), q]));

  const rBesetzung = /** @type {any} */ (regelMap.get("REVIER-BESETZUNG-01"));
  const rQual = /** @type {any} */ (regelMap.get("REVIER-QUAL-01"));
  const rIntervall = /** @type {any} */ (regelMap.get("REVIER-INTERVALL-01"));

  /** @type {any[]} */
  const befunde = [];
  const hinzu = (r, erg) => {
    const b = alsEinteilungsBefund(r, erg);
    if (b) befunde.push(b);
  };

  /** @type {Map<string, Set<string>>} */
  const besetzungJeRevier = new Map();
  /** @type {Map<string, Set<string>>} */
  const abgedecktJeRevier = new Map();
  /** @type {Map<string, boolean>} */
  const hatAbschnittJeRevier = new Map();
  /** @type {Map<string, { s: number, e: number }[]>} */
  const abschnitteJeRevier = new Map();

  for (const rev of reviere) {
    if (!idOk(rev.id)) continue;
    besetzungJeRevier.set(rev.id, new Set());
    abgedecktJeRevier.set(rev.id, new Set());
    hatAbschnittJeRevier.set(rev.id, false);
    abschnitteJeRevier.set(rev.id, []);
  }

  /* Nachtüberhang vom Vortag (`tag-1`, Ende > 24:00) nur für Überschneidungsprüfung erfassen. */
  const vortag = tagPlus(tag, -1);
  /** @type {Map<string, { s: number, e: number }[]>} */
  const ueberhangJePerson = new Map();
  /** @type {[string, any[]][]} */
  let vortagListen;
  if (idx) {
    vortagListen = idx.listenNachTag.get(vortag) || [];
  } else {
    vortagListen = [];
    const vortagSuffix = `|${vortag}`;
    for (const [schluessel, wert] of Object.entries(plan)) {
      if (!schluessel.endsWith(vortagSuffix) || !Array.isArray(wert)) continue;
      const personId = schluessel.slice(0, -vortagSuffix.length);
      if (!personId) continue;
      vortagListen.push([personId, wert]);
    }
  }
  for (let vi = 0; vi < vortagListen.length; vi += 1) {
    const [personId, wert] = vortagListen[vi];
    if (dienstFilter && !dienstFilter.has(personId)) continue;
    for (const a of wert) {
      if (!istObjekt(a) || !idOk(a.revier)) continue;
      const iv = abschnittIntervall(a.von, a.bis);
      if (!iv || iv.e <= 1440) continue;
      let list = ueberhangJePerson.get(personId);
      if (!list) { list = []; ueberhangJePerson.set(personId, list); }
      list.push({ s: 0, e: iv.e - 1440 });
    }
  }

  /** @type {[string, any][]} */
  let tagesEintraege;
  if (idx) {
    tagesEintraege = idx.nachTag.get(tag) || [];
  } else {
    tagesEintraege = [];
    const suffix = `|${tag}`;
    for (const [schluessel, wert] of Object.entries(plan)) {
      if (!schluessel.endsWith(suffix)) continue;
      const personId = schluessel.slice(0, -suffix.length);
      if (!personId) continue;
      tagesEintraege.push([personId, wert]);
    }
  }
  for (let ti = 0; ti < tagesEintraege.length; ti += 1) {
    const [personId, wert] = tagesEintraege[ti];
    if (dienstFilter && !dienstFilter.has(personId)) continue;

    if (typeof wert === "string") {
      const bes = besetzungJeRevier.get(wert);
      if (bes) bes.add(personId);
      continue;
    }

    if (!Array.isArray(wert)) continue;
    /** @type {{ s: number, e: number, dauer?: number }[]} */
    const eigeneIntervalle = [];
    const vortagUeberhang = ueberhangJePerson.get(personId) || [];
    let ueberschneidungGemeldet = false;
    for (const a of wert) {
      if (!istObjekt(a) || !idOk(a.revier)) continue;
      const bes = besetzungJeRevier.get(a.revier);
      if (bes) {
        bes.add(personId);
        hatAbschnittJeRevier.set(a.revier, true);
      }
      const iv = abschnittIntervall(a.von, a.bis);
      if (iv) {
        if (!ueberschneidungGemeldet
          && (eigeneIntervalle.some((vor) => ueberlappen(vor, iv))
            || vortagUeberhang.some((vor) => Math.max(vor.s, iv.s) < Math.min(vor.e, iv.e)))) {
          ueberschneidungGemeldet = true;
          hinzu(rIntervall, {
            zustand: "verletzt",
            text: `Revierplan am ${tag}: zeitliche Überschneidung von Kontrollgang-Abschnitten bei einer Person.`,
          });
        }
        eigeneIntervalle.push(iv);
        const list = abschnitteJeRevier.get(a.revier);
        if (list) list.push({ s: iv.s, e: iv.e });
      }
      const abg = abgedecktJeRevier.get(a.revier);
      if (abg && Array.isArray(a.kontrollpunkte)) {
        for (const kpid of a.kontrollpunkte) if (idOk(kpid)) abg.add(kpid);
      }
    }
  }

  /* Synergie mit Wachbuch / übergebenen Kontrollgängen */
  const folgetag = tagPlus(tag, 1);
  const fensterIv = opt.fenster && istObjekt(opt.fenster) ? abschnittIntervall(opt.fenster.von, opt.fenster.bis) : null;
  let quelleKontrollgaenge;
  if (Array.isArray(opt.kontrollgaenge)) {
    quelleKontrollgaenge = opt.kontrollgaenge;
  } else if (idx) {
    const kgTagList = idx.kontrollgaengeNachTag.get(tag) || [];
    const kgOhne = idx.kontrollgaengeNachTag.get("__ohne__") || [];
    const kgFolge = fensterIv && fensterIv.e > 1440 ? (idx.kontrollgaengeNachTag.get(folgetag) || []) : [];
    quelleKontrollgaenge = (kgOhne.length || kgFolge.length)
      ? [...kgTagList, ...kgOhne, ...kgFolge]
      : kgTagList;
  } else if (istObjekt(m.wachbuch)) {
    quelleKontrollgaenge = Object.values(m.wachbuch).filter((e) => istObjekt(e) && e.art === "kontrollgang");
  } else {
    quelleKontrollgaenge = [];
  }

  for (const rev of reviere) {
    if (!idOk(rev.id)) continue;
    const wo = `Revier ${textKurz(rev.bezeichnung) ? rev.bezeichnung.trim() : rev.id}`;
    const zugeordnet = besetzungJeRevier.get(rev.id) || new Set();
    const soll = Number.isInteger(rev.sollbesetzung) && rev.sollbesetzung >= 1 ? rev.sollbesetzung : 1;

    /* 1. Sollbesetzung */
    if (zugeordnet.size < soll) {
      hinzu(rBesetzung, {
        zustand: "verletzt",
        text: `${wo}: ${zugeordnet.size} von ${soll} besetzt`,
      });
    }

    /* 2. Pflichtqualifikationen je eingeteilter Person (keine Personennamen im Befundtext) */
    const quals = Array.isArray(rev.qualifikationen) ? rev.qualifikationen : [];
    if (quals.length > 0 && zugeordnet.size > 0) {
      for (const pid of zugeordnet) {
        const person = personenMap.get(pid);
        if (!person) {
          hinzu(rQual, {
            zustand: "offen",
            text: `${wo}: unbekannte Person im Revierplan — Qualifikation nicht bewertbar`,
          });
          continue;
        }
        for (const qid of quals) {
          if (!hatCustomQual && !qualMap.has(String(qid))) {
            hinzu(rQual, {
              zustand: "offen",
              text: `${wo}: Qualifikation „${String(qid).slice(0, 30)}“ ist nicht bekannt — nicht bewertbar`,
            });
            continue;
          }
          if (!(hatCustomQual ? qualPruefen(m, person, qid, tag) : standardQualGueltig(m, person, qid, tag, qualMap))) {
            const qName = qualMap.get(String(qid))?.name || String(qid);
            const hinweis34a = String(qid) === "sachkunde_34a"
              ? " (§ 34a GewO im Einzelfall prüfen)"
              : "";
            hinzu(rQual, {
              zustand: "verletzt",
              text: `${qName} fehlt oder ist abgelaufen — verlangt für ${wo}${hinweis34a}`,
            });
          }
        }
      }
    }

    /* 3. Pflicht-Kontrollpunkte abgedeckt (aus Revierplan-Abschnitten + Kontrollgängen) */
    const abgedeckt = new Set(abgedecktJeRevier.get(rev.id) || []);
    /** @type {number[]} */
    const zeitpunkte = [];
    for (const kg of quelleKontrollgaenge) {
      if (!istObjekt(kg)) continue;
      const passtRevier = kg.revier === rev.id
        || kg.revierId === rev.id
        || (!!rev.objektId && kg.objektId === rev.objektId);
      if (!passtRevier) continue;
      const kgTag = typeof kg.datum === "string" && echterTag(kg.datum) ? kg.datum : tag;
      if (kgTag !== tag && !(fensterIv && fensterIv.e > 1440 && kgTag === folgetag)) continue;
      if (Array.isArray(kg.kontrollpunkte)) {
        for (const kpid of kg.kontrollpunkte) if (idOk(kpid)) abgedeckt.add(kpid);
      }
      if (typeof kg.uhrzeit === "string" && ZEIT.test(kg.uhrzeit)) {
        const min = (kgTag === folgetag ? 1440 : 0) + uhrMin(kg.uhrzeit);
        if (!fensterIv || (min >= fensterIv.s && min <= fensterIv.e)) {
          zeitpunkte.push(min);
        }
      }
    }

    const pflichtPunkte = liste(rev.kontrollpunkte).filter((kp) => kp.pflicht === true);
    if (pflichtPunkte.length > 0) {
      const fehlend = pflichtPunkte.filter((kp) => !abgedeckt.has(kp.id));
      if (fehlend.length > 0) {
        const namen = fehlend.slice(0, 5).map((kp) => kp.bezeichnung || kp.id).join(", ");
        const rest = fehlend.length > 5 ? ` (+${fehlend.length - 5} weitere)` : "";
        const belegt = hatAbschnittJeRevier.get(rev.id) === true || zeitpunkte.length > 0 || abgedeckt.size > 0;
        hinzu(rIntervall, {
          zustand: belegt ? "verletzt" : "offen",
          text: belegt
            ? `${wo}: Pflicht-Kontrollpunkt nicht abgedeckt: ${namen}${rest}`
            : `${wo}: Pflicht-Kontrollpunkte noch nicht durch Kontrollgang-Abschnitte belegt: ${namen}${rest}`,
        });
      }
    }

    /* 4. Kontrollintervall eingehalten vs. überschritten */
    const intervall = Number.isInteger(rev.kontrollintervallMinuten) ? rev.kontrollintervallMinuten : 0;
    if (intervall >= REVIERKONTROLLE_GRENZEN.intervallMin) {
      if (zeitpunkte.length > 0) {
        const punkte = fensterIv ? [fensterIv.s, ...zeitpunkte, fensterIv.e] : [...zeitpunkte];
        punkte.sort((a, b) => a - b);
        for (let i = 1; i < punkte.length; i += 1) {
          const abstand = punkte[i] - punkte[i - 1];
          if (abstand > intervall) {
            hinzu(rIntervall, {
              zustand: "verletzt",
              text: `${wo}: Kontrollintervall überschritten (${abstand} Min. zwischen ${formatMin(punkte[i - 1])} und ${formatMin(punkte[i])}, Vorgabe höchstens ${intervall} Min.)`,
            });
          }
        }
      } else {
        const segmente = (abschnitteJeRevier.get(rev.id) || []).slice().sort((a, b) => a.s - b.s || a.e - b.e);
        if (segmente.length >= 2) {
          for (let i = 1; i < segmente.length; i += 1) {
            const luecke = segmente[i].s - segmente[i - 1].e;
            if (luecke > intervall) {
              hinzu(rIntervall, {
                zustand: "verletzt",
                text: `${wo}: Kontrollintervall überschritten (${luecke} Min. Lücke zwischen ${formatMin(segmente[i - 1].e)} und ${formatMin(segmente[i].s)}, Vorgabe höchstens ${intervall} Min.)`,
              });
            }
          }
        }
      }
    }
  }

  return befunde;
}

/* Re-Export für bequemen Zugriff */
export { gleich };
