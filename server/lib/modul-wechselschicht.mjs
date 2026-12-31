/* ==========================================================================
   MODUL WECHSELSCHICHT — Komplexe Wechselschichtmodelle (W-BP-WECHSEL, BE-12 P0.2)

   Branchenpaket: `komplexe_wechselschicht` (99 €).
   Synergie mit `kontimodelle`, `rotation`, `bereitschaftsdienst` und der
   automatischen Dienstplanung (`wechselschichtSollDienstFuer`).

   Datenfelder:
     - Sachfeld `wechselgruppen`: Liste von Gruppen mit Schichtsystem
       ("4-schicht" | "5-schicht" | "6-schicht" | "individuell"),
       Rotationsrichtung ("vorwaerts" | "rueckwaerts" | "flexibel"),
       Zyklusfolge, optionaler betrieblicher Obergrenze für Nachtschichten
       in Folge (1..14, null = keine Vorgabe — keine gesetzliche Zahl im Code!),
       Soll-Gruppenstärke (>= 1) und optionaler Ziel-Wochenendquote (0..100 %,
       null = aus).
     - Personenfeld `wechselPlan`: Form { "personId|JJJJ-MM-TT": gruppenId | { gruppe, phase } }.

   Alle Befunde sind vorläufige `branche`-Hinweise (pruefstatus "provisional",
   hoechsteStufe "hinweis") und sperren nie. Es werden keine gesetzlichen
   oder tariflichen Grenzwerte erfunden.

   Rein: keine Ablage, keine Uhr (der Stichtag kommt als Argument).
   ========================================================================== */
import { modulAktiv, BRANCHENMODULE } from "./branchenmodule.mjs";
import { branchenregel, alsEinteilungsBefund } from "./branchenkatalog.mjs";
import { addDays, between, dow } from "./regelwerk.mjs";
import { inLuecke } from "./beschaeftigung.mjs";

export const WECHSELSCHICHT_SCHICHTSYSTEME = Object.freeze([
  "4-schicht",
  "5-schicht",
  "6-schicht",
  "individuell",
]);

export const WECHSELSCHICHT_ROTATIONSRICHTUNGEN = Object.freeze([
  "vorwaerts",
  "rueckwaerts",
  "flexibel",
]);

export const WECHSELSCHICHT_GRENZEN = Object.freeze({
  gruppen: 100,
  planEintraege: 200_000,
  tageSpanne: 731,
  idMax: 60,
  textMax: 120,
  zyklusMax: 366,
  codeMax: 12,
  nachtblockMin: 1,
  nachtblockMax: 14,
  sollMin: 1,
  sollMax: 999,
  periodeTageMin: 7,
  periodeTageMax: 366,
  befundeJeGruppeMax: 10,
});

export const WECHSELSCHICHT_STANDARD_ANKER = "2024-01-01";
export const WECHSELSCHICHT_STANDARD_PERIODE = 28;
export const WECHSELSCHICHT_STANDARD_TOLERANZ = 10;

const GRUPPEN_FELDER = Object.freeze([
  "id",
  "name",
  "schichtsystem",
  "rotationsrichtung",
  "zyklusfolge",
  "maxNachtschichtfolge",
  "sollGruppenstaerke",
  "zielWochenendquote",
  "anker",
]);

const PLAN_FELDER = Object.freeze(["gruppe", "phase"]);
const ORG_EDIT_ROLLEN = new Set(["leitung", "kunde"]);
const PLAN_EDIT_ROLLEN = new Set(["leitung", "planer", "kunde"]);
const ORG_EDIT_RECHTE = new Set(["leitung", "kunde", "org.edit"]);
const PLAN_EDIT_RECHTE = new Set(["leitung", "planer", "kunde", "planung", "voll", "org.edit", "plan.edit", "plan.edit.all", "pattern.edit"]);
const FREI_CODES = new Set(["-", "FREI", "F0", "OFF", "X", "RUHE"]);
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const mod = (a, n) => ((a % n) + n) % n;
const idOk = (s) => typeof s === "string" && s.length >= 1 && s.length <= WECHSELSCHICHT_GRENZEN.idMax
  && s.trim() === s && !s.includes("|");
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const ECHTER_TAG_CACHE = new Map();
/** Prüft streng, ob `s` ein realer Kalendertag JJJJ-MM-TT ist. @param {any} s @returns {boolean} */
export function echterWechselschichtTag(s) {
  if (typeof s !== "string") return false;
  const hit = ECHTER_TAG_CACHE.get(s);
  if (hit !== undefined) return hit;
  let ok = false;
  if (TAG_RE.test(s)) {
    const t = new Date(`${s}T12:00:00Z`);
    ok = !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
  }
  if (ECHTER_TAG_CACHE.size > 4096) ECHTER_TAG_CACHE.clear();
  ECHTER_TAG_CACHE.set(s, ok);
  return ok;
}

const imFenster = (s, jetzt = Date.now()) =>
  Math.abs(new Date(`${s}T12:00:00Z`).getTime() - jetzt) <= WECHSELSCHICHT_GRENZEN.tageSpanne * 86400000 + 43200000;

/** Kennzeichnet freie Tage im Zyklus (case-insensitive). @param {any} code */
export function istFreiSchichtCode(code) {
  if (typeof code !== "string") return true;
  const norm = code.trim().toUpperCase();
  return !norm || FREI_CODES.has(norm);
}

/**
 * Bestimmt den Rotationsrang eines Schichtcodes: 1 = Früh/Tag, 2 = Spät, 3 = Nacht, null = frei/unbekannt.
 * @param {any} code
 * @returns {1 | 2 | 3 | null}
 */
export function schichtCodeRang(code) {
  if (istFreiSchichtCode(code)) return null;
  const norm = code.trim().toUpperCase();
  if (norm === "N" || norm.startsWith("N") || norm.startsWith("NACHT")) return 3;
  if (norm === "S" || norm.startsWith("S") || norm.startsWith("SPAET") || norm.startsWith("SPÄT")) return 2;
  if (norm === "F" || norm.startsWith("F") || norm.startsWith("FRUEH") || norm.startsWith("FRÜH")
    || norm === "T" || norm.startsWith("T") || norm.startsWith("TAG")) return 1;
  return null;
}

/** Ist der Schichtcode eine Nachtschicht? @param {any} code @returns {boolean} */
export const istNachtSchichtCode = (code) => schichtCodeRang(code) === 3;

/**
 * Registerregeln des Moduls (vorläufig, höchstens Hinweis, ebene „betrieb“).
 * Keine erfundenen gesetzlichen oder tariflichen Grenzwerte.
 */
export const WECHSELSCHICHT_REGELN = Object.freeze([
  Object.freeze(branchenregel({
    id: "WECHSEL-ROTATION-01",
    modul: "wechselschicht",
    typ: "musterregel",
    bezeichnung: "Rückwärtswechsel in einer Wechselschichtgruppe",
    ebene: "betrieb",
    scope: { branche: ["komplexe_wechselschicht", "produktion"] },
    parameter: { art: "verbotenFolge", von: ["N"], dann: ["F", "S"], verboten: [["N", "S"], ["N", "F"], ["S", "F"]] },
    pruefhinweis: "Vorwärts wechselnde Folgen (Früh → Spät → Nacht) gelten als verträglicher; im Code steht keine feste gesetzliche Zahl. Nur vorläufiger Hinweis des Betriebs (nie Sperre).",
  })),
  Object.freeze(branchenregel({
    id: "WECHSEL-GRUPPE-01",
    modul: "wechselschicht",
    typ: "besetzungsregel",
    bezeichnung: "Soll-Gruppenstärke und Wochenendverteilung",
    ebene: "betrieb",
    scope: { branche: ["komplexe_wechselschicht", "produktion"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "wechselgruppen.sollGruppenstaerke" },
    pruefhinweis: "Soll-Gruppenstärke und Ziel-Wochenendquote legt der Betrieb selbst fest; keine Rechts- oder Tarifzahl im Code. Nur vorläufiger Hinweis (nie Sperre).",
  })),
  Object.freeze(branchenregel({
    id: "WECHSEL-NACHTBLOCK-01",
    modul: "wechselschicht",
    typ: "grenzregel",
    bezeichnung: "Betriebliche Obergrenze aufeinanderfolgender Nachtschichten",
    ebene: "betrieb",
    scope: { branche: ["komplexe_wechselschicht", "produktion"] },
    parameter: { groesse: "Nachtschichten in Folge", grenzeAus: "wechselgruppen.maxNachtschichtfolge" },
    pruefhinweis: "Betriebliche Vorgabe (1–14, null = keine Vorgabe); keine gesetzliche Zahl im Code (§ 6 Abs. 1 ArbZG nennt keine Zahl). Nur vorläufiger Hinweis (nie Sperre).",
  })),
]);

const REGEL_MAP = new Map(WECHSELSCHICHT_REGELN.map((r) => [r.id, r]));

/**
 * Prüft, ob eine Gruppen-ID im Betrieb existiert (`m.wechselgruppen[].id`).
 * @param {any} w
 * @param {any} m
 * @returns {boolean}
 */
export function bekannteWechselgruppe(w, m) {
  if (typeof w !== "string" || !idOk(w)) return false;
  if (!m || !Array.isArray(m.wechselgruppen)) return false;
  return m.wechselgruppen.some((g) => istObjekt(g) && typeof g.id === "string" && g.id !== "" && g.id === w);
}

/**
 * Wertschema für Art.-16-Berichtigungen am Personenfeld `wechselPlan`:
 * akzeptiert eine bekannte Gruppen-ID (`string`) oder `{ gruppe, phase? }`
 * mit bekannter Gruppe und gültiger Phase innerhalb der Zyklusfolge.
 * @param {any} w
 * @param {any} m
 * @returns {boolean}
 */
export function bekannteWechselgruppeOderEintrag(w, m) {
  if (typeof w === "string") return bekannteWechselgruppe(w, m);
  if (!istObjekt(w)) return false;
  const keys = Object.keys(w);
  if (!keys.length || keys.some((k) => !PLAN_FELDER.includes(k))) return false;
  if (!bekannteWechselgruppe(w.gruppe, m)) return false;
  if (w.phase === undefined || w.phase === null) return true;
  if (!Number.isInteger(w.phase) || w.phase < 0) return false;
  const g = m.wechselgruppen.find((x) => istObjekt(x) && x.id === w.gruppe);
  if (!g || !Array.isArray(g.zyklusfolge) || !g.zyklusfolge.length) return false;
  return w.phase < g.zyklusfolge.length;
}

/**
 * Modulvertrag für die zentrale Registrierung in `server/lib/branchenmodule.mjs` (Bundle-S).
 */
export const WECHSELSCHICHT_MODUL_VERTRAG = Object.freeze({
  id: "wechselschicht",
  merkmal: "wechselschicht",
  name: "Komplexe Wechselschichtmodelle",
  pakete: Object.freeze(["komplexe_wechselschicht"]),
  status: "vorlaeufig",
  abnahme: Object.freeze({
    datum: "2026-12-24",
    nachweis: "W-BP-WECHSEL: pruefungen/modul-wechselschicht.test.js",
  }),
  abhaengigVon: Object.freeze([]),
  mitbestimmung: false,
  beschreibung: "4-, 5-, 6-Schicht- und individuelle Wechselgruppen mit Rotationsprüfung, betrieblicher Nachtblock-Vorgabe, Gruppen-Besetzungshinweis und Wochenendquote.",
  parameter: Object.freeze({}),
  datenfelder: Object.freeze(["wechselgruppen", "wechselPlan"]),
  personenfelder: Object.freeze(["wechselPlan"]),
  sachfelder: Object.freeze(["wechselgruppen"]),
  regelIds: Object.freeze(["WECHSEL-ROTATION-01", "WECHSEL-GRUPPE-01", "WECHSEL-NACHTBLOCK-01"]),
  ausnahmeUi: true,
  berichtigungsWerte: Object.freeze({ wechselPlan: bekannteWechselgruppeOderEintrag }),
});

/**
 * Prüft fail-closed, ob `wechselschicht` für den Betrieb aktiv ist (kapselt `modulAktiv` im Modul).
 * @param {any} m
 * @param {readonly any[]} [module]
 * @param {string} [stichtag]
 */
export function wechselschichtAktiv(m, module = BRANCHENMODULE, stichtag = undefined) {
  const liste = Array.isArray(module) ? module : BRANCHENMODULE;
  return Boolean(m && modulAktiv(m, "wechselschicht", liste, undefined, stichtag));
}

/**
 * Parst einen `wechselPlan`-Eintrag in `{ gruppe, phase }` oder `null` bei ungültiger Form.
 * @param {any} wert
 * @returns {{ gruppe: string, phase: number } | null}
 */
export function wechselPlanEintrag(wert) {
  if (typeof wert === "string") return idOk(wert) ? { gruppe: wert, phase: 0 } : null;
  if (!istObjekt(wert)) return null;
  const keys = Object.keys(wert);
  if (!keys.length || keys.some((k) => !PLAN_FELDER.includes(k))) return null;
  if (!idOk(wert.gruppe)) return null;
  if (wert.phase === undefined || wert.phase === null) return { gruppe: wert.gruppe, phase: 0 };
  if (!Number.isInteger(wert.phase) || wert.phase < 0 || wert.phase >= WECHSELSCHICHT_GRENZEN.zyklusMax) return null;
  return { gruppe: wert.gruppe, phase: wert.phase };
}

/**
 * Prüft eine einzelne Wechselgruppe. Liefert den Fehlertext oder `null`.
 * @param {any} g
 * @returns {string | null}
 */
export function pruefeWechselgruppe(g) {
  if (!istObjekt(g)) return "Wechselgruppe: erwartet wird ein Datensatz.";
  if (Object.keys(g).some((k) => !GRUPPEN_FELDER.includes(k))) {
    return "Wechselgruppe: unbekannte Felder.";
  }
  if (!idOk(g.id)) return "Wechselgruppe: Kennung fehlt, enthält „|“ oder ist zu lang.";
  const wo = `Wechselgruppe ${String(g.id).slice(0, 40)}`;
  if (typeof g.name !== "string" || !g.name.trim() || g.name.length > WECHSELSCHICHT_GRENZEN.textMax) {
    return `${wo}: Name fehlt oder ist zu lang.`;
  }
  if (typeof g.schichtsystem !== "string" || !WECHSELSCHICHT_SCHICHTSYSTEME.includes(g.schichtsystem)) {
    return `${wo}: Schichtsystem muss 4-schicht, 5-schicht, 6-schicht oder individuell sein.`;
  }
  if (typeof g.rotationsrichtung !== "string" || !WECHSELSCHICHT_ROTATIONSRICHTUNGEN.includes(g.rotationsrichtung)) {
    return `${wo}: Rotationsrichtung muss vorwaerts, rueckwaerts oder flexibel sein.`;
  }
  if (!Array.isArray(g.zyklusfolge) || !g.zyklusfolge.length || g.zyklusfolge.length > WECHSELSCHICHT_GRENZEN.zyklusMax) {
    return `${wo}: Zyklusfolge braucht 1 bis ${WECHSELSCHICHT_GRENZEN.zyklusMax} Einträge.`;
  }
  if (g.zyklusfolge.some((c) => typeof c !== "string" || !c.trim() || c.length > WECHSELSCHICHT_GRENZEN.codeMax)) {
    return `${wo}: Jeder Tag der Zyklusfolge ist ein Schichtcode (1 bis ${WECHSELSCHICHT_GRENZEN.codeMax} Zeichen).`;
  }
  if (g.maxNachtschichtfolge !== undefined && g.maxNachtschichtfolge !== null) {
    if (!Number.isInteger(g.maxNachtschichtfolge)
      || g.maxNachtschichtfolge < WECHSELSCHICHT_GRENZEN.nachtblockMin
      || g.maxNachtschichtfolge > WECHSELSCHICHT_GRENZEN.nachtblockMax) {
      return `${wo}: Maximale Nachtschichtfolge muss eine ganze Zahl zwischen ${WECHSELSCHICHT_GRENZEN.nachtblockMin} und ${WECHSELSCHICHT_GRENZEN.nachtblockMax} oder null sein.`;
    }
  }
  if (!Number.isInteger(g.sollGruppenstaerke)
    || g.sollGruppenstaerke < WECHSELSCHICHT_GRENZEN.sollMin
    || g.sollGruppenstaerke > WECHSELSCHICHT_GRENZEN.sollMax) {
    return `${wo}: Soll-Gruppenstärke muss eine ganze Zahl von ${WECHSELSCHICHT_GRENZEN.sollMin} bis ${WECHSELSCHICHT_GRENZEN.sollMax} sein.`;
  }
  if (g.zielWochenendquote !== undefined && g.zielWochenendquote !== null) {
    if (typeof g.zielWochenendquote !== "number" || !Number.isFinite(g.zielWochenendquote)
      || g.zielWochenendquote < 0 || g.zielWochenendquote > 100) {
      return `${wo}: Ziel-Wochenendquote muss zwischen 0 und 100 Prozent oder null liegen.`;
    }
  }
  if (g.anker !== undefined && g.anker !== null && !echterWechselschichtTag(g.anker)) {
    return `${wo}: Anker muss ein gültiger Kalendertag (JJJJ-MM-TT) oder null sein.`;
  }
  return null;
}

/**
 * Prüft die Liste der Wechselgruppen. Fehlend/null ist zulässig.
 * @param {any} gruppen
 * @returns {string | null}
 */
export function pruefeWechselgruppen(gruppen) {
  if (gruppen === undefined || gruppen === null) return null;
  if (!Array.isArray(gruppen)) return "Wechselgruppen: erwartet wird eine Liste.";
  if (gruppen.length > WECHSELSCHICHT_GRENZEN.gruppen) {
    return `Wechselgruppen: höchstens ${WECHSELSCHICHT_GRENZEN.gruppen} Gruppen.`;
  }
  const ids = new Set();
  for (const g of gruppen) {
    const f = pruefeWechselgruppe(g);
    if (f) return f;
    if (ids.has(g.id)) return `Wechselgruppe ${String(g.id).slice(0, 40)}: Kennung kommt doppelt vor.`;
    ids.add(g.id);
  }
  return null;
}

/**
 * Prüft das Personenfeld `wechselPlan` ({ "personId|JJJJ-MM-TT": gruppenId | { gruppe, phase } }).
 * Mit `alt` werden nur neue oder geänderte Einträge auf das Zeitfenster geprüft.
 * @param {any} plan
 * @param {any} [alt]
 * @returns {string | null}
 */
export function pruefeWechselPlan(plan, alt) {
  if (plan === undefined || plan === null) return null;
  if (!istObjekt(plan)) return "Wechselplan: erwartet wird { \"Person|JJJJ-MM-TT\": Gruppe oder { gruppe, phase } }.";
  const keys = Object.keys(plan);
  if (keys.length > WECHSELSCHICHT_GRENZEN.planEintraege) {
    return `Wechselplan: höchstens ${WECHSELSCHICHT_GRENZEN.planEintraege} Einträge.`;
  }
  const vorher = istObjekt(alt) ? alt : {};
  for (const k of keys) {
    if (hat(vorher, k) && gleich(vorher[k], plan[k])) continue;
    const sep = k.lastIndexOf("|");
    if (sep < 1 || sep > WECHSELSCHICHT_GRENZEN.idMax || !echterWechselschichtTag(k.slice(sep + 1))) {
      return "Wechselplan: Schlüssel haben die Form „Person|JJJJ-MM-TT“.";
    }
    if (!imFenster(k.slice(sep + 1))) {
      return "Wechselplan: der Tag liegt mehr als zwei Jahre von heute entfernt.";
    }
    if (!wechselPlanEintrag(plan[k])) {
      return "Wechselplan: Wert muss eine Gruppen-ID oder { gruppe, phase } ohne unbekannte Felder sein.";
    }
  }
  return null;
}

/**
 * Deterministische Hilfsfunktion für die automatische Dienstplanung:
 * Liefert den geplanten Schichtcode für eine Wechselgruppe an `tag` mit Versatz `phase`
 * anhand von `(diff + phase) % len` ohne jede Mutation.
 * @param {any} gruppe
 * @param {string} tag Kalendertag JJJJ-MM-TT
 * @param {number} [phase]
 * @param {string} [basisAnker]
 * @returns {string | null}
 */
export function wechselschichtSollDienstFuer(gruppe, tag, phase = 0, basisAnker = WECHSELSCHICHT_STANDARD_ANKER) {
  if (!istObjekt(gruppe) || !Array.isArray(gruppe.zyklusfolge) || !gruppe.zyklusfolge.length) return null;
  if (!echterWechselschichtTag(tag)) return null;
  const p = phase === undefined || phase === null ? 0 : phase;
  if (!Number.isInteger(p)) return null;
  const anker = echterWechselschichtTag(gruppe.anker)
    ? gruppe.anker
    : (echterWechselschichtTag(basisAnker) ? basisAnker : WECHSELSCHICHT_STANDARD_ANKER);
  const diff = between(anker, tag);
  if (!Number.isFinite(diff)) return null;
  const len = gruppe.zyklusfolge.length;
  const code = gruppe.zyklusfolge[mod(diff + p, len)];
  return typeof code === "string" ? code : null;
}

function rechteAus(berechtigung) {
  if (typeof berechtigung === "string") {
    return {
      darfGruppen: ORG_EDIT_RECHTE.has(berechtigung),
      darfPlan: PLAN_EDIT_RECHTE.has(berechtigung),
    };
  }
  if (istObjekt(berechtigung) && berechtigung.demo !== true) {
    if (typeof berechtigung.darf === "function") {
      const darfGruppen = berechtigung.darf("org.edit") === true;
      const darfPlan = darfGruppen
        || berechtigung.darf("plan.edit.all") === true
        || berechtigung.darf("plan.edit") === true;
      return { darfGruppen, darfPlan };
    }
    const rolle = typeof berechtigung.rolle === "string" ? berechtigung.rolle : "";
    const hatOrgFlag = berechtigung.darfOrgEdit !== undefined
      || berechtigung.orgEdit !== undefined
      || berechtigung["org.edit"] !== undefined;
    const darfGruppen = hatOrgFlag
      ? (berechtigung.darfOrgEdit === true || berechtigung.orgEdit === true || berechtigung["org.edit"] === true)
      : ORG_EDIT_ROLLEN.has(rolle);
    const darfPlan = darfGruppen
      || berechtigung.darfPlanEditAll === true
      || berechtigung.darfPlanEdit === true
      || berechtigung.planEdit === true
      || berechtigung["plan.edit.all"] === true
      || berechtigung["plan.edit"] === true
      || berechtigung.schreiben === true
      || berechtigung.umfang === "voll"
      || PLAN_EDIT_ROLLEN.has(rolle);
    return { darfGruppen, darfPlan };
  }
  return { darfGruppen: false, darfPlan: false };
}

/**
 * Strenger Schreibweg für `wechselgruppen` und `wechselPlan` inkl. Waisenschutz,
 * Zyklus-/Schichtsystem-Prüfung, Referenzprüfung und optionalem Modul-Gate.
 * - `wechselgruppen`: nur `org.edit` / `leitung` / `kunde` (nie `planer`, nie `demo`)
 * - `wechselPlan`: `org.edit` oder `plan.edit.all` / `planer` (nie `demo`)
 * Liefert `{ ok: true }` oder `{ ok: false, status, code, grund }` (kompatibel mit `if (r.grund)`).
 * @param {any} alt gespeicherter Betrieb
 * @param {any} neu übermittelter Betrieb
 * @param {any} [berechtigung] Rolle, Recht oder `{ rolle, darfOrgEdit, darfPlanEditAll, darf, demo }`
 * @param {{ waisen?: boolean, bekannt?: boolean, module?: readonly any[], pruefeModul?: boolean, modulAktiv?: boolean, stichtag?: string }} [kontext]
 * @returns {{ ok: true } | { ok: false, status: number, code: string, grund: string }}
 */
export function wechselschichtZusammen(alt, neu, berechtigung, kontext = {}) {
  const { darfGruppen, darfPlan } = rechteAus(berechtigung);
  if (!darfGruppen && !darfPlan) {
    return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", grund: "Keine Berechtigung zum Ändern der Wechselschichtdaten." };
  }
  if (!istObjekt(neu)) {
    return { ok: false, status: 422, code: "UNGUELTIG", grund: "Wechselschichtdaten fehlen oder sind ungültig." };
  }
  const altObj = istObjekt(alt) ? alt : null;
  if (kontext && (kontext.pruefeModul === true || kontext.modulAktiv === true || Array.isArray(kontext.module))) {
    const reg = Array.isArray(kontext.module) ? kontext.module : BRANCHENMODULE;
    const zielM = altObj && Object.keys(altObj).length ? altObj : neu;
    if (!wechselschichtAktiv(zielM, reg, kontext.stichtag)) {
      return { ok: false, status: 404, code: "MODUL_INAKTIV", grund: "Das Modul wechselschicht ist in diesem Betrieb nicht aktiv." };
    }
  }
  const waisen = kontext.waisen !== false;
  const bekannt = kontext.bekannt !== false;

  const gruppenGeaendert = hat(neu, "wechselgruppen") && !(altObj && gleich(neu.wechselgruppen, altObj.wechselgruppen));
  const planGeaendert = hat(neu, "wechselPlan") && !(altObj && gleich(neu.wechselPlan, altObj.wechselPlan));

  if (gruppenGeaendert && !darfGruppen) {
    return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", grund: "Wechselgruppen darf nur die Leitung (org.edit) ändern." };
  }
  if (planGeaendert && !darfPlan) {
    return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", grund: "Keine Berechtigung zum Ändern des Wechselplans." };
  }

  if (gruppenGeaendert) {
    const f = pruefeWechselgruppen(neu.wechselgruppen);
    if (f) return { ok: false, status: 422, code: "WECHSELGRUPPE_UNGUELTIG", grund: f };
  }

  /* Waisenschutz: entfernte Gruppe darf im effektiven Wechselplan nicht mehr vorkommen. */
  if (waisen && altObj && Array.isArray(altObj.wechselgruppen) && neu.wechselgruppen !== undefined) {
    const bleibt = new Set((Array.isArray(neu.wechselgruppen) ? neu.wechselgruppen : []).filter(istObjekt).map((g) => g.id));
    const plan = istObjekt(neu.wechselPlan) ? neu.wechselPlan : (istObjekt(altObj.wechselPlan) ? altObj.wechselPlan : {});
    const genutzt = new Set();
    for (const v of Object.values(plan)) {
      const e = wechselPlanEintrag(v);
      if (e) genutzt.add(e.gruppe);
    }
    const verwaist = altObj.wechselgruppen.find((g) => istObjekt(g) && !bleibt.has(g.id) && genutzt.has(g.id));
    if (verwaist) {
      return {
        ok: false,
        status: 422,
        code: "WAISEN_GRUPPE",
        grund: `Wechselgruppe ${String(verwaist.name || verwaist.id).slice(0, 40)}: Es verweisen noch Zuordnungen im Wechselplan darauf — erst die Zuordnungen lösen.`,
      };
    }
  }

  if (planGeaendert) {
    const f2 = pruefeWechselPlan(neu.wechselPlan, altObj && altObj.wechselPlan);
    if (f2) return { ok: false, status: 422, code: "WECHSELPLAN_UNGUELTIG", grund: f2 };
  }

  if (bekannt && planGeaendert && istObjekt(neu.wechselPlan)) {
    const effektiveGruppen = neu.wechselgruppen !== undefined
      ? (Array.isArray(neu.wechselgruppen) ? neu.wechselgruppen : [])
      : (altObj && Array.isArray(altObj.wechselgruppen) ? altObj.wechselgruppen : []);
    const gruppenMap = new Map(effektiveGruppen.filter(istObjekt).map((g) => [g.id, g]));
    const personenRaw = Array.isArray(neu.personen)
      ? neu.personen
      : (altObj && Array.isArray(altObj.personen) ? altObj.personen : null);
    const personenIds = personenRaw ? new Set(personenRaw.filter(istObjekt).map((p) => String(p.id))) : null;
    const vorher = istObjekt(altObj && altObj.wechselPlan) ? altObj.wechselPlan : {};
    for (const [k, v] of Object.entries(neu.wechselPlan)) {
      if (hat(vorher, k) && gleich(vorher[k], v)) continue;
      const e = wechselPlanEintrag(v);
      if (!e) return { ok: false, status: 422, code: "WECHSELPLAN_UNGUELTIG", grund: "Wechselplan: ungültiger Eintrag." };
      const g = gruppenMap.get(e.gruppe);
      if (!g) return { ok: false, status: 422, code: "GRUPPE_UNBEKANNT", grund: "Wechselplan: die Wechselgruppe ist unbekannt." };
      if (!Array.isArray(g.zyklusfolge) || e.phase >= g.zyklusfolge.length) {
        return { ok: false, status: 422, code: "PHASE_UNGUELTIG", grund: "Wechselplan: die Phase liegt außerhalb der Zyklusfolge." };
      }
      const pid = k.slice(0, k.lastIndexOf("|"));
      if (personenIds && !personenIds.has(pid)) {
        return { ok: false, status: 422, code: "PERSON_UNBEKANNT", grund: "Wechselplan: die Person gehört nicht zum Betrieb." };
      }
    }
  }

  return { ok: true };
}

/** Längste zusammenhängende Nachtschichtfolge im periodischen Zyklus. */
function laengsteNachtfolge(zyklus) {
  if (!Array.isArray(zyklus) || !zyklus.length) return 0;
  const len = zyklus.length;
  if (zyklus.every((c) => istNachtSchichtCode(c))) return len;
  let max = 0;
  let lauf = 0;
  for (let i = 0; i < len * 2; i += 1) {
    if (istNachtSchichtCode(zyklus[i % len])) {
      lauf += 1;
      if (lauf > max) max = lauf;
    } else {
      lauf = 0;
    }
  }
  return Math.min(max, len);
}

const personInaktivAm = (p, d) => {
  if (!p) return false;
  if (typeof p.eintritt === "string" && p.eintritt && d < p.eintritt) return true;
  if (typeof p.austritt === "string" && p.austritt && d > p.austritt) return true;
  if (inLuecke(p, d)) return true;
  return p.status === "gesperrt" || p.status === "archiviert" || p.status === "inaktiv";
};

/**
 * Einmaliger Index für Wechselschicht-Prüfungen (gruppiert aktive `wechselPlan`-Einträge je Tag in O(E)).
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} m
 */
export function wechselschichtIndex(m) {
  const gruppen = Array.isArray(m && m.wechselgruppen) ? m.wechselgruppen.filter(istObjekt) : [];
  const personenMap = new Map((Array.isArray(m && m.personen) ? m.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  /** @type {Map<string, { pid: string, gruppe: string, phase: number }[]>} */
  const nachTag = new Map();
  const plan = istObjekt(m && m.wechselPlan) ? m.wechselPlan : null;
  if (plan) {
    const keys = Object.keys(plan);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      const sep = k.lastIndexOf("|");
      if (sep < 1) continue;
      const pid = k.slice(0, sep);
      const d = k.slice(sep + 1);
      if (!echterWechselschichtTag(d)) continue;
      const e = wechselPlanEintrag(plan[k]);
      if (!e) continue;
      const p = personenMap.get(pid);
      if (personenMap.size && !p) continue;
      if (personInaktivAm(p, d)) continue;
      let l = nachTag.get(d);
      if (!l) { l = []; nachTag.set(d, l); }
      l.push({ pid, gruppe: e.gruppe, phase: e.phase });
    }
  }
  return { mandant: m, gruppen, personenMap, nachTag };
}

/**
 * Erzeugt vorläufige, nicht-blockierende Hinweise für das Modul `wechselschicht`:
 *   - Rückwärtswechsel (`N→S`, `N→F`, `S→F`)
 *   - Überschreitung der betrieblichen Nachtschichtfolge (`maxNachtschichtfolge`)
 *   - Gruppen-Unterdeckung am Stichtag (Ist < Soll)
 *   - Abweichende oder ungleiche Wochenendverteilung über `periodeTage`
 *
 * Inaktives Modul → `[]` (fail-closed). Keine PII in den Meldungstexten.
 * @param {any} m
 * @param {string} tag Kalendertag JJJJ-MM-TT
 * @param {{ module?: readonly any[], periodeTage?: number, toleranzProzentpunkte?: number, index?: ReturnType<typeof wechselschichtIndex> | null }} [opt]
 * @returns {any[]}
 */
export function wechselschichtBefunde(m, tag, opt = {}) {
  const registry = opt.module === undefined ? BRANCHENMODULE : opt.module;
  if (!m || !echterWechselschichtTag(tag) || !modulAktiv(m, "wechselschicht", registry)) return [];
  const idx = opt && opt.index && opt.index.mandant === m ? opt.index : null;
  const gruppen = idx ? idx.gruppen : (Array.isArray(m.wechselgruppen) ? m.wechselgruppen.filter(istObjekt) : []);
  if (!gruppen.length) return [];

  const periodeRoh = opt.periodeTage === undefined ? WECHSELSCHICHT_STANDARD_PERIODE : opt.periodeTage;
  const periodeTage = Number.isInteger(periodeRoh)
    ? Math.max(WECHSELSCHICHT_GRENZEN.periodeTageMin, Math.min(WECHSELSCHICHT_GRENZEN.periodeTageMax, periodeRoh))
    : WECHSELSCHICHT_STANDARD_PERIODE;
  const toleranz = typeof opt.toleranzProzentpunkte === "number" && Number.isFinite(opt.toleranzProzentpunkte) && opt.toleranzProzentpunkte >= 0
    ? opt.toleranzProzentpunkte
    : WECHSELSCHICHT_STANDARD_TOLERANZ;

  const rRotation = REGEL_MAP.get("WECHSEL-ROTATION-01");
  const rGruppe = REGEL_MAP.get("WECHSEL-GRUPPE-01");
  const rNacht = REGEL_MAP.get("WECHSEL-NACHTBLOCK-01");

  /* Zuordnungen einmal nach Gruppe und Tag indexieren. */
  const besetztAmTag = new Map();
  const personenJeGruppePeriode = new Map();
  if (idx) {
    for (let i = 0; i < periodeTage; i += 1) {
      const d = addDays(tag, i);
      const list = idx.nachTag.get(d);
      if (!list) continue;
      const istStichtag = i === 0;
      for (let j = 0; j < list.length; j += 1) {
        const entry = list[j];
        if (istStichtag) {
          let set = besetztAmTag.get(entry.gruppe);
          if (!set) { set = new Set(); besetztAmTag.set(entry.gruppe, set); }
          set.add(entry.pid);
        }
        let pMap = personenJeGruppePeriode.get(entry.gruppe);
        if (!pMap) { pMap = new Map(); personenJeGruppePeriode.set(entry.gruppe, pMap); }
        let tMap = pMap.get(entry.pid);
        if (!tMap) { tMap = new Map(); pMap.set(entry.pid, tMap); }
        tMap.set(d, entry.phase);
      }
    }
  } else {
    const plan = istObjekt(m.wechselPlan) ? m.wechselPlan : {};
    const personenMap = new Map((Array.isArray(m.personen) ? m.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
    const periodeEnde = addDays(tag, periodeTage - 1);
    for (const [k, v] of Object.entries(plan)) {
      const sep = k.lastIndexOf("|");
      if (sep < 1) continue;
      const pid = k.slice(0, sep);
      const d = k.slice(sep + 1);
      if (!echterWechselschichtTag(d)) continue;
      const e = wechselPlanEintrag(v);
      if (!e) continue;
      const p = personenMap.get(pid);
      if (personenMap.size && !p) continue;
      if (personInaktivAm(p, d)) continue;
      if (d === tag) {
        let set = besetztAmTag.get(e.gruppe);
        if (!set) { set = new Set(); besetztAmTag.set(e.gruppe, set); }
        set.add(pid);
      }
      if (d >= tag && d <= periodeEnde) {
        let pMap = personenJeGruppePeriode.get(e.gruppe);
        if (!pMap) { pMap = new Map(); personenJeGruppePeriode.set(e.gruppe, pMap); }
        let tMap = pMap.get(pid);
        if (!tMap) { tMap = new Map(); pMap.set(pid, tMap); }
        tMap.set(d, e.phase);
      }
    }
  }

  const wochenendTage = [];
  for (let i = 0; i < periodeTage; i += 1) {
    const d = addDays(tag, i);
    const wt = dow(d);
    if (wt === 5 || wt === 6) wochenendTage.push(d);
  }

  const befunde = [];
  for (const g of gruppen) {
    const zyklus = Array.isArray(g.zyklusfolge) ? g.zyklusfolge : [];
    const name = String(g.name || g.id).slice(0, 60);

    /* 1. Rückwärtswechsel (N→S, N→F, S→F) */
    if (g.rotationsrichtung !== "flexibel" && zyklus.length >= 2) {
      const rueck = [];
      for (let i = 0; i < zyklus.length; i += 1) {
        const a = zyklus[i];
        const b = zyklus[(i + 1) % zyklus.length];
        const ra = schichtCodeRang(a);
        const rb = schichtCodeRang(b);
        if (ra !== null && rb !== null && rb < ra) {
          rueck.push({ von: a, nach: b, tagNr: i + 1, folgeTagNr: ((i + 1) % zyklus.length) + 1 });
        }
      }
      if (g.rotationsrichtung === "vorwaerts") {
        for (const r of rueck.slice(0, WECHSELSCHICHT_GRENZEN.befundeJeGruppeMax)) {
          const bf = alsEinteilungsBefund(rRotation, {
            zustand: "verletzt",
            text: `Wechselgruppe ${name}: Rückwärtswechsel ${r.von} → ${r.nach} (Zyklustag ${r.tagNr} auf ${r.folgeTagNr}).`,
          });
          if (bf) befunde.push(bf);
        }
      } else if (g.rotationsrichtung === "rueckwaerts" && rueck.length > 0) {
        const muster = [...new Set(rueck.map((r) => `${r.von}→${r.nach}`))].join(", ");
        const bf = alsEinteilungsBefund(rRotation, {
          zustand: "verletzt",
          text: `Wechselgruppe ${name}: Rückwärtswechsel (${muster}) im Zyklus — Vorwärtsrotation gilt als verträglicher.`,
        });
        if (bf) befunde.push(bf);
      }
    }

    /* 2. Betriebliche Nachtschichtfolge (nur wenn gesetzt, keine gesetzliche Zahl!) */
    if (Number.isInteger(g.maxNachtschichtfolge)) {
      const maxNacht = laengsteNachtfolge(zyklus);
      if (maxNacht > g.maxNachtschichtfolge) {
        const bf = alsEinteilungsBefund(rNacht, {
          zustand: "verletzt",
          text: `Wechselgruppe ${name}: ${maxNacht} Nachtschichten in Folge überschreiten die betriebliche Vorgabe von ${g.maxNachtschichtfolge}.`,
        });
        if (bf) befunde.push(bf);
      }
    }

    /* 3. Gruppen-Unterdeckung am Stichtag */
    if (Number.isInteger(g.sollGruppenstaerke) && g.sollGruppenstaerke >= 1) {
      const istSet = besetztAmTag.get(g.id);
      const ist = istSet ? istSet.size : 0;
      if (ist < g.sollGruppenstaerke) {
        const bf = alsEinteilungsBefund(rGruppe, {
          zustand: "verletzt",
          text: `Wechselgruppe ${name} am ${tag}: ${ist} von ${g.sollGruppenstaerke} besetzt (Unterdeckung).`,
        });
        if (bf) befunde.push(bf);
      }
    }

    /* 4. Wochenendverteilung über konfigurierbare Periode */
    if (typeof g.zielWochenendquote === "number" && Number.isFinite(g.zielWochenendquote) && wochenendTage.length > 0) {
      const pMap = personenJeGruppePeriode.get(g.id);
      const quoten = [];
      if (pMap && pMap.size > 0) {
        for (const tMap of pMap.values()) {
          let arbeit = 0;
          let geplant = 0;
          for (const d of wochenendTage) {
            if (!tMap.has(d)) continue;
            geplant += 1;
            const code = wechselschichtSollDienstFuer(g, d, tMap.get(d));
            if (code !== null && !istFreiSchichtCode(code)) arbeit += 1;
          }
          if (geplant > 0) quoten.push((arbeit / geplant) * 100);
        }
      }
      if (quoten.length > 0) {
        const avg = quoten.reduce((a, b) => a + b, 0) / quoten.length;
        if (Math.abs(avg - g.zielWochenendquote) > toleranz) {
          const bf = alsEinteilungsBefund(rGruppe, {
            zustand: "verletzt",
            text: `Wechselgruppe ${name}: Wochenendquote ${Math.round(avg)} % weicht von Zielwert ${g.zielWochenendquote} % ab (${periodeTage} Tage ab ${tag}).`,
          });
          if (bf) befunde.push(bf);
        }
        if (quoten.length >= 2) {
          let minQ = quoten[0];
          let maxQ = quoten[0];
          for (let qi = 1; qi < quoten.length; qi += 1) {
            if (quoten[qi] < minQ) minQ = quoten[qi];
            if (quoten[qi] > maxQ) maxQ = quoten[qi];
          }
          if (maxQ - minQ > toleranz) {
            const bf = alsEinteilungsBefund(rGruppe, {
              zustand: "verletzt",
              text: `Wechselgruppe ${name}: ungleiche Wochenendverteilung innerhalb der Gruppe (${Math.round(minQ)} % bis ${Math.round(maxQ)} % über ${periodeTage} Tage).`,
            });
            if (bf) befunde.push(bf);
          }
        }
      } else if (zyklus.length > 0) {
        let arbeit = 0;
        for (const d of wochenendTage) {
          const code = wechselschichtSollDienstFuer(g, d, 0);
          if (code !== null && !istFreiSchichtCode(code)) arbeit += 1;
        }
        const quote = (arbeit / wochenendTage.length) * 100;
        if (Math.abs(quote - g.zielWochenendquote) > toleranz) {
          const bf = alsEinteilungsBefund(rGruppe, {
            zustand: "verletzt",
            text: `Wechselgruppe ${name}: Wochenendquote ${Math.round(quote)} % weicht von Zielwert ${g.zielWochenendquote} % ab (${periodeTage} Tage ab ${tag}).`,
          });
          if (bf) befunde.push(bf);
        }
      }
    }
  }

  return befunde;
}
