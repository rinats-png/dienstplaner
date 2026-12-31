/* ==========================================================================
   MODUL LAGERWELLEN — Lager- und Verladewellenplanung (Branchenpaket logistik)

   Verbindet Lagerbereiche (Rampen-/Tore-Kapazität), zeitlich definierte
   Verladewellen mit Sollbesetzung, erforderliche Nachweise (z. B.
   Flurförderzeug/Staplerschein, ADR Gefahrgut, Ladungssicherung) und die
   tagesgenaue Welleneinteilung (`wellenPlan`).

   Grundsätze (vorläufig bis zur fachlichen Freigabe, BE-12 P0.2):
     - Alle Regeln sind vorläufig (`pruefstatus: "provisional"`), höchstens
       Stufe „hinweis“ (`art: "branche"`, `ebene: "betrieb"`), sperren nie.
     - Keine erfundenen gesetzlichen oder tariflichen Zahlen.
     - Strikte Eingabeprüfung, Prototyp-Schutz, Waisenschutz und fail-closed
       Schreibrechtprüfung (`org.edit` für Lagerbereiche, `org.edit` oder
       `plan.edit`/`plan.edit.all` für Welleneinteilungen).
     - Synergie mit `maschinenqual` / `anlagen` / `kontimodelle` (die
       bestehenden Regeln `ANLAGEN-BESETZUNG-01` und `MASCHQUAL-BESETZUNG-01`
       decken bereits `scope.branche: ["produktion", "logistik"]` ab).

   Rein: keine Ablage, keine Uhr (außer optionalem `heute`/`jetztMs`).
   ========================================================================== */
import { modulAktiv, modulVon, BRANCHENMODULE } from "./branchenmodule.mjs";
import { branchenregel, alsEinteilungsBefund } from "./branchenkatalog.mjs";
import { pruefeRegel } from "./regelbaukasten.mjs";
import { kompetenzGilt } from "./regelwerk.mjs";

export const LAGERWELLEN_GRENZEN = Object.freeze({
  bereiche: 100,
  rampenMax: 500,
  wellenJeBereich: 50,
  sollMax: 200,
  planEintraege: 200_000,
  wellenProTagMax: 12,
  tageSpanne: 731,
  nachweiseMax: 50,
  textMax: 120,
  idMax: 60,
});

/** Kanonische Referenzkennungen üblicher Logistik-Nachweise (nicht abschließend). */
export const LAGERWELLEN_STANDARD_NACHWEISE = Object.freeze({
  flurfoerderzeug: "Flurförderzeug (Staplerschein)",
  adr_gefahrgut: "ADR Gefahrgut",
  ladungssicherung: "Ladungssicherung",
});

const BEREICH_FELDER = Object.freeze(["id", "name", "rampen", "wellen", "nachweise"]);
const WELLE_FELDER = Object.freeze(["id", "name", "von", "bis", "soll", "qualifikationen", "spitzenlast"]);
const EINTRAG_FELDER = Object.freeze(["bereich", "welle"]);
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const UHR_VON_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const UHR_BIS_RE = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const TAG_MS = 86_400_000;

/** @param {any} x @returns {x is Record<string, any>} */
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** @param {object} o @param {string} k */
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** @param {any} x */
const hatVerboteneSchluessel = (x) => {
  if (!x || typeof x !== "object") return false;
  const stapel = [x];
  while (stapel.length) {
    const cur = stapel.pop();
    if (!cur || typeof cur !== "object") continue;
    const keys = Object.keys(cur);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (VERBOTENE_SCHLUESSEL.has(k)) return true;
      const v = cur[k];
      if (v && typeof v === "object") stapel.push(v);
    }
  }
  return false;
};
/** @param {any} s @returns {s is string} */
const idOk = (s) => typeof s === "string" && s.length >= 1 && s.length <= LAGERWELLEN_GRENZEN.idMax
  && !/[\s|]/.test(s) && !VERBOTENE_SCHLUESSEL.has(s);
/** @param {any} a */
const stabil = (a) => (Array.isArray(a) ? a.map(stabil) : istObjekt(a)
  ? Object.fromEntries(Object.keys(a).sort().map((k) => [k, stabil(a[k])])) : a);
/** @param {any} a @param {any} b */
const gleich = (a, b) => JSON.stringify(stabil(a)) === JSON.stringify(stabil(b));

/** @param {any} s @returns {s is string} */
const echterTag = (s) => {
  if (typeof s !== "string" || !TAG_RE.test(s)) return false;
  const t = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
};

/** @param {any} s @param {boolean} [erlaube24] @returns {number | null} */
function uhrMinuten(s, erlaube24 = false) {
  if (typeof s !== "string") return null;
  if (erlaube24 ? !UHR_BIS_RE.test(s) : !UHR_VON_RE.test(s)) return null;
  return Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
}

/** @param {string} tag @param {number} [jetztMs] */
const imZeitfenster = (tag, jetztMs = Date.now()) =>
  Math.abs(new Date(`${tag}T12:00:00Z`).getTime() - jetztMs) <= LAGERWELLEN_GRENZEN.tageSpanne * TAG_MS + 43_200_000;

/** @param {number} aVon @param {number} aBis @param {number} bVon @param {number} bBis */
const ueberlappt = (aVon, aBis, bVon, bBis) => Math.max(aVon, bVon) < Math.min(aBis, bBis);

/** @param {any} x @param {readonly string[]} erlaubt */
const hatUnbekannteFelder = (x, erlaubt) => Object.keys(x).some((k) => VERBOTENE_SCHLUESSEL.has(k) || !erlaubt.includes(k));

/**
 * Vorläufige Registerregeln des Moduls `lagerwellen`.
 * Keine gesetzlichen oder tariflichen Vorgaben; höchstens Hinweis, sperrt nie.
 */
export const LAGERWELLEN_REGELN = Object.freeze([
  Object.freeze(branchenregel({
    id: "LAGER-BESETZUNG-01",
    modul: "lagerwellen",
    typ: "besetzungsregel",
    bezeichnung: "Sollbesetzung und Doppelbuchung einer Verladewelle",
    ebene: "betrieb",
    scope: { branche: ["logistik", "produktion"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "lagerbereiche.wellen.soll" },
    pruefhinweis: "Sollbesetzung je Verladewelle legt der Betrieb fest; keine gesetzlichen oder tariflichen Zahlen. Zeitliche Doppelbuchungen werden als betrieblicher Hinweis gemeldet und sperren nie.",
  })),
  Object.freeze(branchenregel({
    id: "LAGER-QUAL-01",
    modul: "lagerwellen",
    typ: "besetzungsregel",
    bezeichnung: "Erforderliche Nachweise für eine Verladewelle",
    ebene: "betrieb",
    scope: { branche: ["logistik", "produktion"] },
    parameter: { anforderungen: [{ art: "anzahlMit", merkmal: "qual", min: 1 }], bedarfAus: "lagerbereiche.wellen.qualifikationen" },
    pruefhinweis: "Erforderliche Nachweise (z. B. Flurförderzeug/Staplerschein, ADR Gefahrgut, Ladungssicherung) trägt der Betrieb ein; keine festen gesetzlichen Zahlen im Code. Vorläufiger Hinweis, sperrt nie.",
  })),
  Object.freeze(branchenregel({
    id: "LAGER-SPITZENLAST-01",
    modul: "lagerwellen",
    typ: "besetzungsregel",
    bezeichnung: "Spitzenlast-Verladewelle und Rampenkapazität",
    ebene: "betrieb",
    scope: { branche: ["logistik", "produktion"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "lagerbereiche.wellen.spitzenlast" },
    pruefhinweis: "Meldet unterdeckte Spitzenlast-Wellen sowie mehr zeitgleiche Wellen als hinterlegte Rampen/Tore. Ausschließlicher Betriebshinweis, sperrt nie.",
  })),
]);

const REGEL_MAP = new Map(LAGERWELLEN_REGELN.map((r) => [r.id, r]));

/**
 * Sucht eine Welle in `m.lagerbereiche` über `{ bereich, welle }`.
 * Liefert `{ bereich, welle, vonMin, bisMin }` oder `null`.
 * @param {any} eintrag
 * @param {any} m
 */
function welleAufloesen(eintrag, m, bereichMap = null) {
  if (!istObjekt(eintrag) || hatVerboteneSchluessel(eintrag) || hatUnbekannteFelder(eintrag, EINTRAG_FELDER)) return null;
  if (!idOk(eintrag.bereich) || !idOk(eintrag.welle)) return null;
  if (bereichMap) {
    const be = bereichMap.get(eintrag.bereich);
    if (!be) return null;
    const we = be.wellenMap.get(eintrag.welle);
    if (!we) return null;
    return we;
  }
  const bereiche = Array.isArray(m && m.lagerbereiche) ? m.lagerbereiche : [];
  const b = bereiche.find((x) => istObjekt(x) && x.id === eintrag.bereich);
  if (!b || !Array.isArray(b.wellen)) return null;
  const w = b.wellen.find((x) => istObjekt(x) && x.id === eintrag.welle);
  if (!w) return null;
  const vonMin = uhrMinuten(w.von, false);
  const bisMin = uhrMinuten(w.bis, true);
  if (vonMin === null || bisMin === null || bisMin <= vonMin) return null;
  return { bereich: b, welle: w, vonMin, bisMin };
}

/**
 * Einmaliger Index für Lagerwellen-Prüfungen (gruppiert `wellenPlan` je Tag in O(E)).
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} m
 */
export function lagerwellenIndex(m) {
  const bereiche = Array.isArray(m && m.lagerbereiche) ? m.lagerbereiche.filter(istObjekt) : [];
  const bereichMap = new Map();
  for (let i = 0; i < bereiche.length; i += 1) {
    const b = bereiche[i];
    if (!idOk(b.id) || bereichMap.has(b.id)) continue;
    const wellenMap = new Map();
    const wellen = Array.isArray(b.wellen) ? b.wellen : [];
    for (let j = 0; j < wellen.length; j += 1) {
      const w = wellen[j];
      if (!istObjekt(w) || !idOk(w.id) || wellenMap.has(w.id)) continue;
      const vonMin = uhrMinuten(w.von, false);
      const bisMin = uhrMinuten(w.bis, true);
      if (vonMin === null || bisMin === null || bisMin <= vonMin) continue;
      wellenMap.set(w.id, { bereich: b, welle: w, vonMin, bisMin });
    }
    bereichMap.set(b.id, { bereich: b, wellenMap });
  }
  const personenListe = Array.isArray(m && m.personen) ? m.personen.filter(istObjekt) : [];
  const personenMap = new Map(personenListe.map((p) => [String(p.id), p]));
  const qualNameMap = new Map();
  const qRaw = Array.isArray(m && m.qualifikationen) ? m.qualifikationen : [];
  for (let i = 0; i < qRaw.length; i += 1) {
    const q = qRaw[i];
    if (istObjekt(q) && q.id !== undefined && !qualNameMap.has(q.id) && typeof q.name === "string" && q.name.trim()) {
      qualNameMap.set(q.id, q.name.trim().slice(0, 60));
    }
  }
  /** @type {Map<string, [string, any][]>} */
  const nachTag = new Map();
  const plan = istObjekt(m && m.wellenPlan) ? m.wellenPlan : null;
  if (plan) {
    const keys = Object.keys(plan);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      const sep = k.lastIndexOf("|");
      if (sep <= 0) continue;
      const pid = k.slice(0, sep);
      if (!idOk(pid)) continue;
      const d = k.slice(sep + 1);
      let l = nachTag.get(d);
      if (!l) { l = []; nachTag.set(d, l); }
      l.push([pid, plan[k]]);
    }
  }
  return { mandant: m, bereiche, bereichMap, personenMap, qualNameMap, nachTag };
}

/**
 * Art.-16-Wertschema & Waisenschutz: ist `w` eine bekannte `{ bereich, welle }`-Zuordnung in `m`?
 * Fail-closed bei unbekanntem Bereich, unbekannter Welle, falschem Bereich, Zusatzfeldern oder Prototyp-Schlüsseln.
 * @param {any} w
 * @param {any} m
 * @returns {boolean}
 */
export function bekannteWelle(w, m) {
  return welleAufloesen(w, m) !== null;
}

/**
 * Art.-16-Wertschema für `wellenPlan`: eine bekannte `{ bereich, welle }`-Zuordnung ODER
 * eine nicht-leere Liste nicht-überlappender, eindeutiger bekannter Welleneinteilungen.
 * @param {any} w
 * @param {any} m
 * @returns {boolean}
 */
export function bekannteWelleOderListe(w, m) {
  if (istObjekt(w)) return bekannteWelle(w, m);
  if (!Array.isArray(w) || w.length < 1 || w.length > LAGERWELLEN_GRENZEN.wellenProTagMax) return false;
  const gesehen = new Set();
  /** @type {{ vonMin: number, bisMin: number }[]} */
  const fenster = [];
  for (let i = 0; i < w.length; i += 1) {
    const res = welleAufloesen(w[i], m);
    if (!res) return false;
    const key = `${res.bereich.id}|${res.welle.id}`;
    if (gesehen.has(key)) return false;
    gesehen.add(key);
    for (let j = 0; j < fenster.length; j += 1) {
      if (ueberlappt(fenster[j].vonMin, fenster[j].bisMin, res.vonMin, res.bisMin)) return false;
    }
    fenster.push({ vonMin: res.vonMin, bisMin: res.bisMin });
  }
  return true;
}

/**
 * Modulvertrag zur Aufnahme in `BRANCHENMODULE` (Bundle-S).
 */
export const LAGERWELLEN_MODUL_VERTRAG = Object.freeze({
  id: "lagerwellen",
  merkmal: "lagerwellen",
  name: "Lager- und Verladewellenplanung",
  pakete: Object.freeze(["logistik"]),
  status: "vorlaeufig",
  abhaengigVon: Object.freeze([]),
  mitbestimmung: false,
  parameter: Object.freeze({}),
  datenfelder: Object.freeze(["lagerbereiche", "wellenPlan"]),
  personenfelder: Object.freeze(["wellenPlan"]),
  sachfelder: Object.freeze(["lagerbereiche"]),
  regelIds: Object.freeze(["LAGER-BESETZUNG-01", "LAGER-QUAL-01", "LAGER-SPITZENLAST-01"]),
  ausnahmeUi: true,
  berichtigungsWerte: Object.freeze({ wellenPlan: bekannteWelleOderListe }),
  beschreibung: "Lagerbereiche mit Rampen-/Tore-Kapazität, Verladewellen mit Sollbesetzung und Nachweisen (z. B. Flurförderzeug, ADR Gefahrgut, Ladungssicherung) sowie nicht-überlappende Welleneinteilungen.",
  abnahme: Object.freeze({
    datum: "2026-12-24",
    nachweis: "W-BP-LOG (BE-12 P0.2): Modulvertrag, HTTP-Handler, Crystal-1.5-UI und Vitest-Prüfung",
  }),
});

/**
 * Prüft fail-closed, ob das Modul `lagerwellen` im Betrieb aktiv ist.
 * Wird `module` explizit übergeben, gilt ausschließlich diese Liste.
 * @param {any} m
 * @param {readonly any[]} [module]
 * @param {string} [stichtag]
 * @returns {boolean}
 */
export function lagerwellenAktiv(m, module, stichtag) {
  const liste = Array.isArray(module)
    ? module
    : (modulVon("lagerwellen", BRANCHENMODULE) ? BRANCHENMODULE : [LAGERWELLEN_MODUL_VERTRAG]);
  if (typeof stichtag === "string" && echterTag(stichtag)) {
    return modulAktiv(m, "lagerwellen", liste, new Set(), stichtag);
  }
  return modulAktiv(m, "lagerwellen", liste);
}

/**
 * Prüft eine Liste von Nachweis-/Qualifikationskennungen.
 * @param {any} liste
 * @param {string} wo
 * @param {string} feldName
 * @returns {{ grund: string, code: string } | null}
 */
function pruefeNachweisListe(liste, wo, feldName) {
  if (liste === undefined || liste === null) return null;
  if (!Array.isArray(liste)) return { grund: `${wo}: ${feldName} als Liste erwartet.`, code: "UNGUELTIGE_LISTE" };
  if (liste.length > LAGERWELLEN_GRENZEN.nachweiseMax) {
    return { grund: `${wo}: höchstens ${LAGERWELLEN_GRENZEN.nachweiseMax} Einträge in ${feldName}.`, code: "GRENZE_UEBERSCHRITTEN" };
  }
  const gesehen = new Set();
  for (let i = 0; i < liste.length; i += 1) {
    const q = liste[i];
    if (!idOk(q)) return { grund: `${wo}: ungültige Kennung in ${feldName}.`, code: "UNGUELTIGE_KENNUNG" };
    if (gesehen.has(q)) return { grund: `${wo}: doppelte Kennung in ${feldName}.`, code: "DOPPELTE_KENNUNG" };
    gesehen.add(q);
  }
  return null;
}

/**
 * Prüft das Sachfeld `lagerbereiche`. Liefert `{ grund, code }` oder `null`.
 * @param {any} bereiche
 * @returns {{ grund: string, code: string } | null}
 */
export function pruefeLagerbereicheFehler(bereiche) {
  if (bereiche === undefined || bereiche === null) return null;
  if (!Array.isArray(bereiche)) return { grund: "Lagerbereiche: erwartet wird eine Liste.", code: "UNGUELTIGE_FORM" };
  if (bereiche.length > LAGERWELLEN_GRENZEN.bereiche) {
    return { grund: `Lagerbereiche: höchstens ${LAGERWELLEN_GRENZEN.bereiche}.`, code: "GRENZE_UEBERSCHRITTEN" };
  }
  const bereichIds = new Set();
  for (let bi = 0; bi < bereiche.length; bi += 1) {
    const b = bereiche[bi];
    if (!istObjekt(b)) return { grund: "Lagerbereich: erwartet wird ein Datensatz.", code: "UNGUELTIGE_FORM" };
    if (hatVerboteneSchluessel(b) || hatUnbekannteFelder(b, BEREICH_FELDER)) {
      return { grund: "Lagerbereich: unbekannte oder unzulässige Felder.", code: "UNBEKANNTES_FELD" };
    }
    const wo = `Lagerbereich ${String(b.name || b.id || "").slice(0, 40)}`.trim();
    if (!idOk(b.id)) return { grund: `${wo}: Kennung fehlt oder ist ungültig.`, code: "UNGUELTIGE_KENNUNG" };
    if (bereichIds.has(b.id)) return { grund: `${wo}: Kennung kommt doppelt vor.`, code: "DOPPELTE_KENNUNG" };
    bereichIds.add(b.id);
    if (typeof b.name !== "string" || !b.name.trim() || b.name.length > LAGERWELLEN_GRENZEN.textMax) {
      return { grund: `${wo}: Name fehlt oder ist zu lang.`, code: "UNGUELTIGER_NAME" };
    }
    if (!Number.isInteger(b.rampen) || b.rampen < 0 || b.rampen > LAGERWELLEN_GRENZEN.rampenMax) {
      return { grund: `${wo}: Rampen-/Tore-Anzahl ist eine ganze Zahl von 0 bis ${LAGERWELLEN_GRENZEN.rampenMax}.`, code: "UNGUELTIGE_RAMPEN" };
    }
    const nErr = pruefeNachweisListe(b.nachweise, wo, "Nachweise");
    if (nErr) return nErr;
    if (b.wellen !== undefined && b.wellen !== null) {
      if (!Array.isArray(b.wellen)) return { grund: `${wo}: Verladewellen als Liste erwartet.`, code: "UNGUELTIGE_FORM" };
      if (b.wellen.length > LAGERWELLEN_GRENZEN.wellenJeBereich) {
        return { grund: `${wo}: höchstens ${LAGERWELLEN_GRENZEN.wellenJeBereich} Verladewellen je Bereich.`, code: "GRENZE_UEBERSCHRITTEN" };
      }
      const wellenIds = new Set();
      for (let wi = 0; wi < b.wellen.length; wi += 1) {
        const w = b.wellen[wi];
        if (!istObjekt(w)) return { grund: `${wo}: Verladewelle erwartet einen Datensatz.`, code: "UNGUELTIGE_FORM" };
        if (hatVerboteneSchluessel(w) || hatUnbekannteFelder(w, WELLE_FELDER)) {
          return { grund: `${wo}: Verladewelle enthält unbekannte oder unzulässige Felder.`, code: "UNBEKANNTES_FELD" };
        }
        const ww = `${wo}, Welle ${String(w.name || w.id || "").slice(0, 40)}`;
        if (!idOk(w.id)) return { grund: `${ww}: Kennung fehlt oder ist ungültig.`, code: "UNGUELTIGE_KENNUNG" };
        if (wellenIds.has(w.id)) return { grund: `${ww}: Kennung kommt doppelt vor.`, code: "DOPPELTE_KENNUNG" };
        wellenIds.add(w.id);
        if (typeof w.name !== "string" || !w.name.trim() || w.name.length > LAGERWELLEN_GRENZEN.textMax) {
          return { grund: `${ww}: Name fehlt oder ist zu lang.`, code: "UNGUELTIGER_NAME" };
        }
        const vonMin = uhrMinuten(w.von, false);
        const bisMin = uhrMinuten(w.bis, true);
        if (vonMin === null || bisMin === null || bisMin <= vonMin) {
          return { grund: `${ww}: Zeitfenster erfordert gültige Uhrzeiten HH:MM mit Ende nach Beginn (bis höchstens 24:00).`, code: "UNGUELTIGES_ZEITFENSTER" };
        }
        if (!Number.isInteger(w.soll) || w.soll < 1 || w.soll > LAGERWELLEN_GRENZEN.sollMax) {
          return { grund: `${ww}: Sollbesetzung ist eine ganze Zahl von 1 bis ${LAGERWELLEN_GRENZEN.sollMax}.`, code: "UNGUELTIGES_SOLL" };
        }
        if (w.spitzenlast !== undefined && typeof w.spitzenlast !== "boolean") {
          return { grund: `${ww}: Spitzenlast ist wahr oder falsch.`, code: "UNGUELTIGE_FORM" };
        }
        const qErr = pruefeNachweisListe(w.qualifikationen, ww, "Qualifikationen");
        if (qErr) return qErr;
      }
    }
  }
  return null;
}

/**
 * Kompatibilitätshelfer wie `pruefeFunktionsbereiche`: liefert den Grund oder `null`.
 * @param {any} bereiche
 * @returns {string | null}
 */
export function pruefeLagerbereiche(bereiche) {
  const f = pruefeLagerbereicheFehler(bereiche);
  return f ? f.grund : null;
}

/**
 * Normalisiert einen Planwert auf eine Liste von `{ bereich, welle }`-Referenzen (oder `null`).
 * @param {any} wert
 * @returns {{ bereich: string, welle: string }[] | null}
 */
function eintragListe(wert) {
  if (istObjekt(wert)) {
    if (hatVerboteneSchluessel(wert) || hatUnbekannteFelder(wert, EINTRAG_FELDER)) return null;
    if (!idOk(wert.bereich) || !idOk(wert.welle)) return null;
    return [{ bereich: wert.bereich, welle: wert.welle }];
  }
  if (Array.isArray(wert) && wert.length >= 1 && wert.length <= LAGERWELLEN_GRENZEN.wellenProTagMax) {
    const out = [];
    for (let i = 0; i < wert.length; i += 1) {
      const e = wert[i];
      if (!istObjekt(e) || hatVerboteneSchluessel(e) || hatUnbekannteFelder(e, EINTRAG_FELDER)) return null;
      if (!idOk(e.bereich) || !idOk(e.welle)) return null;
      out.push({ bereich: e.bereich, welle: e.welle });
    }
    return out;
  }
  return null;
}

/**
 * Prüft das Personenfeld `wellenPlan` inkl. Form, Datumsfenster, unbekannten Feldern,
 * Verweisen auf bekannte Wellen und Überlappungsfreiheit je Person/Tag.
 * @param {any} plan
 * @param {any} [alt]
 * @param {{ lagerbereiche?: any, personen?: any, heute?: string, jetztMs?: number }} [kontext]
 * @returns {{ grund: string, code: string } | null}
 */
function pruefeWellenPlanFehler(plan, alt, kontext = {}) {
  if (plan === undefined || plan === null) return null;
  if (!istObjekt(plan)) return { grund: "Wellenplan: erwartet wird { \"personId|JJJJ-MM-TT\": { bereich, welle } }.", code: "UNGUELTIGE_FORM" };
  if (hatVerboteneSchluessel(plan)) return { grund: "Wellenplan: unzulässige Felder.", code: "UNBEKANNTES_FELD" };
  const keys = Object.keys(plan);
  if (keys.length > LAGERWELLEN_GRENZEN.planEintraege) {
    return { grund: `Wellenplan: höchstens ${LAGERWELLEN_GRENZEN.planEintraege} Einträge.`, code: "GRENZE_UEBERSCHRITTEN" };
  }
  const jetztMs = typeof kontext.jetztMs === "number" && Number.isFinite(kontext.jetztMs)
    ? kontext.jetztMs
    : (typeof kontext.heute === "string" && echterTag(kontext.heute)
      ? new Date(`${kontext.heute}T12:00:00Z`).getTime()
      : Date.now());
  const vorher = istObjekt(alt) ? alt : {};
  const zielMandant = kontext.lagerbereiche !== undefined ? { lagerbereiche: kontext.lagerbereiche } : null;
  const personenSet = Array.isArray(kontext.personen)
    ? new Set(kontext.personen.filter(istObjekt).map((p) => String(p.id)))
    : null;

  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    const v = plan[k];
    if (hat(vorher, k) && gleich(vorher[k], v)) continue;
    const sep = k.lastIndexOf("|");
    const pid = sep > 0 ? k.slice(0, sep) : "";
    const tag = sep > 0 ? k.slice(sep + 1) : "";
    if (!idOk(pid) || !echterTag(tag)) {
      return { grund: "Wellenplan: Schlüssel haben die Form „personId|JJJJ-MM-TT“.", code: "UNGUELTIGER_SCHLUESSEL" };
    }
    if (!imZeitfenster(tag, jetztMs)) {
      return { grund: "Wellenplan: der Tag liegt mehr als zwei Jahre vom Bezugsdatum entfernt.", code: "DATUM_AUSSERHALB" };
    }
    if (personenSet && !personenSet.has(pid)) {
      return { grund: "Wellenplan: die Person gehört nicht zum Betrieb.", code: "PERSON_UNBEKANNT" };
    }
    const items = eintragListe(v);
    if (!items) {
      return { grund: "Wellenplan: erwartet wird { bereich, welle } oder eine Liste daraus ohne unbekannte Felder.", code: "UNBEKANNTES_FELD" };
    }
    if (zielMandant) {
      const gesehen = new Set();
      /** @type {{ vonMin: number, bisMin: number }[]} */
      const fenster = [];
      for (let j = 0; j < items.length; j += 1) {
        const res = welleAufloesen(items[j], zielMandant);
        if (!res) return { grund: "Wellenplan: Bereich oder Verladewelle ist unbekannt.", code: "WAISEN_VERWEIS" };
        const wk = `${res.bereich.id}|${res.welle.id}`;
        if (gesehen.has(wk)) return { grund: "Wellenplan: doppelte Welleneinteilung am selben Tag.", code: "DOPPELBUCHUNG" };
        gesehen.add(wk);
        for (let f = 0; f < fenster.length; f += 1) {
          if (ueberlappt(fenster[f].vonMin, fenster[f].bisMin, res.vonMin, res.bisMin)) {
            return { grund: "Wellenplan: zeitliche Doppelbuchung — Verladewellen überschneiden sich.", code: "DOPPELBUCHUNG" };
          }
        }
        fenster.push({ vonMin: res.vonMin, bisMin: res.bisMin });
      }
    }
  }
  return null;
}

/**
 * Kompatibilitätshelfer: liefert den Grund oder `null`.
 * @param {any} plan
 * @param {any} [alt]
 * @param {{ lagerbereiche?: any, personen?: any, heute?: string, jetztMs?: number }} [kontext]
 * @returns {string | null}
 */
export function pruefeWellenPlan(plan, alt, kontext) {
  const f = pruefeWellenPlanFehler(plan, alt, kontext);
  return f ? f.grund : null;
}

/**
 * Wertet die übergebene Berechtigung fail-closed aus.
 * @param {any} berechtigung
 * @returns {{ orgEdit: boolean, planEdit: boolean }}
 */
function rechteAus(berechtigung) {
  if (!berechtigung) return { orgEdit: false, planEdit: false };
  if (Array.isArray(berechtigung) || berechtigung instanceof Set) {
    const s = new Set(berechtigung);
    const orgEdit = s.has("org.edit");
    return { orgEdit, planEdit: orgEdit || s.has("plan.edit") || s.has("plan.edit.all") };
  }
  if (istObjekt(berechtigung)) {
    const orgEdit = berechtigung.orgEdit === true
      || berechtigung.darfOrgEdit === true
      || berechtigung["org.edit"] === true;
    const planEdit = orgEdit
      || berechtigung.planEdit === true
      || berechtigung.darfPlanEdit === true
      || berechtigung["plan.edit"] === true
      || berechtigung["plan.edit.all"] === true;
    return { orgEdit, planEdit };
  }
  return { orgEdit: false, planEdit: false };
}

/**
 * Sammelt alle `(bereich|welle)`-Schlüssel, die im `wellenPlan` referenziert sind.
 * @param {any} plan
 * @returns {Set<string>}
 */
function referenzierteWellen(plan) {
  const refs = new Set();
  if (!istObjekt(plan)) return refs;
  const keys = Object.keys(plan);
  for (let i = 0; i < keys.length; i += 1) {
    const v = plan[keys[i]];
    const items = Array.isArray(v) ? v : (istObjekt(v) ? [v] : []);
    for (let j = 0; j < items.length; j += 1) {
      const e = items[j];
      if (istObjekt(e) && typeof e.bereich === "string" && typeof e.welle === "string") {
        refs.add(`${e.bereich}|${e.welle}`);
      }
    }
  }
  return refs;
}

/**
 * Strenger Schreibweg für `lagerbereiche` und `wellenPlan`.
 * Fail-closed ohne `org.edit` / `plan.edit` sowie mit Waisenschutz (keine Entfernung
 * referenzierter Lagerbereiche oder Verladewellen).
 * @param {any} altM gespeicherter Betrieb
 * @param {any} neuM übermittelter Betrieb / Änderungsnutzlast
 * @param {any} berechtigung `{ orgEdit, planEdit }`, `string[]` oder `Set<string>`
 * @param {{ waisen?: boolean, heute?: string, jetztMs?: number, pruefeModul?: boolean, module?: readonly any[] }} [kontext]
 * @returns {{ mandant: any, grund?: undefined, code?: undefined } | { grund: string, code: string, mandant?: undefined }}
 */
export function lagerwellenZusammen(altM, neuM, berechtigung, kontext = {}) {
  if (!istObjekt(neuM) || hatVerboteneSchluessel(neuM)) {
    return { grund: "Lagerwellen: ungültige Eingabedaten.", code: "UNBEKANNTES_FELD" };
  }
  const alt = istObjekt(altM) ? altM : {};
  if (kontext && (kontext.pruefeModul === true || Array.isArray(kontext.module))) {
    const zielM = Object.keys(alt).length ? alt : neuM;
    if (!lagerwellenAktiv(zielM, kontext.module, kontext.heute)) {
      return { grund: "Das Modul lagerwellen ist in diesem Betrieb nicht aktiv.", code: "MODUL_INAKTIV" };
    }
  }
  const rechte = rechteAus(berechtigung);
  const waisen = kontext.waisen !== false;

  const bereicheMitgegeben = hat(neuM, "lagerbereiche");
  const planMitgegeben = hat(neuM, "wellenPlan");
  const bereicheGeaendert = bereicheMitgegeben && !gleich(neuM.lagerbereiche, alt.lagerbereiche);
  const planGeaendert = planMitgegeben && !gleich(neuM.wellenPlan, alt.wellenPlan);

  if (!rechte.orgEdit && !rechte.planEdit) {
    if (bereicheGeaendert || planGeaendert) {
      return { grund: "Keine Berechtigung zum Ändern der Lager- und Verladewellen.", code: "BERECHTIGUNG_FEHLT" };
    }
    return { mandant: { ...alt } };
  }
  if (bereicheGeaendert && !rechte.orgEdit) {
    return { grund: "Lagerbereiche darf nur die Leitung (org.edit) ändern.", code: "BERECHTIGUNG_FEHLT" };
  }

  /* 1. Sachfeld `lagerbereiche` streng prüfen, wenn geändert. */
  const zielBereiche = bereicheMitgegeben ? neuM.lagerbereiche : alt.lagerbereiche;
  if (bereicheGeaendert) {
    const f = pruefeLagerbereicheFehler(neuM.lagerbereiche);
    if (f) return f;
  }

  /* 2. Waisenschutz: entfernte Bereiche oder Wellen dürfen im wirksamen `wellenPlan` nicht mehr vorkommen. */
  const zielPlan = planMitgegeben ? neuM.wellenPlan : alt.wellenPlan;
  if (waisen && bereicheGeaendert && Array.isArray(alt.lagerbereiche)) {
    const bleibt = new Set();
    const neueListe = Array.isArray(zielBereiche) ? zielBereiche : [];
    for (let i = 0; i < neueListe.length; i += 1) {
      const b = neueListe[i];
      if (!istObjekt(b) || !Array.isArray(b.wellen)) continue;
      for (let j = 0; j < b.wellen.length; j += 1) {
        const w = b.wellen[j];
        if (istObjekt(w) && typeof w.id === "string") bleibt.add(`${b.id}|${w.id}`);
      }
    }
    const referenziert = referenzierteWellen(zielPlan);
    for (let i = 0; i < alt.lagerbereiche.length; i += 1) {
      const ab = alt.lagerbereiche[i];
      if (!istObjekt(ab) || !Array.isArray(ab.wellen)) continue;
      for (let j = 0; j < ab.wellen.length; j += 1) {
        const aw = ab.wellen[j];
        if (!istObjekt(aw) || typeof aw.id !== "string") continue;
        const wk = `${ab.id}|${aw.id}`;
        if (!bleibt.has(wk) && referenziert.has(wk)) {
          return {
            grund: `Verladewelle „${String(aw.name || aw.id).slice(0, 40)}“ im Bereich „${String(ab.name || ab.id).slice(0, 40)}“: Es sind noch Personen eingeteilt — erst die Welleneinteilungen lösen.`,
            code: "WAISEN_VERWEIS",
          };
        }
      }
    }
  }

  /* 3. Personenfeld `wellenPlan` streng prüfen, wenn geändert. */
  if (planGeaendert) {
    const personen = Array.isArray(neuM.personen) ? neuM.personen : (Array.isArray(alt.personen) ? alt.personen : undefined);
    const f = pruefeWellenPlanFehler(neuM.wellenPlan, alt.wellenPlan, {
      lagerbereiche: Array.isArray(zielBereiche) ? zielBereiche : [],
      personen,
      heute: kontext.heute,
      jetztMs: kontext.jetztMs,
    });
    if (f) return f;
  }

  const out = { ...alt, ...neuM };
  if (bereicheMitgegeben) out.lagerbereiche = neuM.lagerbereiche;
  else if (hat(alt, "lagerbereiche")) out.lagerbereiche = alt.lagerbereiche;
  if (planMitgegeben) out.wellenPlan = neuM.wellenPlan;
  else if (hat(alt, "wellenPlan")) out.wellenPlan = alt.wellenPlan;
  return { mandant: out };
}

/**
 * Standard-Qualifikationsabgleich ohne externe Callback-Übergabe.
 * Liefert `true` (gültig), `false` (fehlt/abgelaufen) oder `null` (Nachweisdaten fehlen / nicht bewertbar).
 * @param {any} m
 * @param {any} person
 * @param {string} qid
 * @param {string} stichtag
 * @returns {boolean | null}
 */
function standardQualGueltig(m, person, qid, stichtag) {
  if (!istObjekt(person)) return false;
  const hatQualFeld = hat(person, "qualifikationen") && Array.isArray(person.qualifikationen);
  const hatQualNachweiseFeld = hat(person, "qualNachweise") && Array.isArray(person.qualNachweise);
  const hatNachweisFeld = hat(person, "nachweise") && Array.isArray(person.nachweise);
  const hatKompFeld = hat(person, "kompetenzNachweise") && Array.isArray(person.kompetenzNachweise);
  if (!hatQualFeld && !hatQualNachweiseFeld && !hatNachweisFeld && !hatKompFeld) return null;

  const qDef = Array.isArray(m && m.qualifikationen)
    ? m.qualifikationen.find((q) => istObjekt(q) && q.id === qid) || null
    : null;
  const qn = hatQualNachweiseFeld
    ? person.qualNachweise.find((x) => istObjekt(x) && x.qualId === qid) || null
    : null;

  const eintragPasst = (eintrag) => {
    if (typeof eintrag === "string") return eintrag === qid;
    if (!istObjekt(eintrag)) return false;
    const kennung = eintrag.id || eintrag.qualId || eintrag.qualifikationId || eintrag.nachweis || eintrag.art || eintrag.typ;
    if (kennung !== qid) return false;
    if (eintrag.vorhanden === false) return false;
    if (eintrag.status === "abgelaufen" || eintrag.status === "fehlt") return false;
    if (typeof eintrag.ablauf === "string" && echterTag(eintrag.ablauf) && eintrag.ablauf < stichtag) return false;
    if (typeof eintrag.gueltigBis === "string" && echterTag(eintrag.gueltigBis) && eintrag.gueltigBis < stichtag) return false;
    return true;
  };

  /* Repo-Standard (server/lib/fachpruefung.mjs `nachweisStand`):
     `qualNachweise` (`ablauf`, `vorhanden`) sowie Katalog-Flags (`nurStatus`, `gueltigMonate`)
     vor bloßen String-Einträgen in `person.qualifikationen` prüfen. */
  if (qDef && qDef.nurStatus) {
    if (!qn || !qn.vorhanden) return false;
    if (qn.ablauf !== undefined && qn.ablauf !== null && qn.ablauf !== "") {
      if (typeof qn.ablauf !== "string" || !echterTag(qn.ablauf) || qn.ablauf < stichtag) return false;
    }
    return hatQualFeld ? person.qualifikationen.some(eintragPasst) : true;
  }
  if (qDef && qDef.gueltigMonate) {
    if (!qn || typeof qn.ablauf !== "string" || !echterTag(qn.ablauf)) return false;
    if (qn.vorhanden === false || qn.status === "abgelaufen" || qn.status === "fehlt" || qn.ablauf < stichtag) return false;
    if (typeof qn.gueltigBis === "string" && echterTag(qn.gueltigBis) && qn.gueltigBis < stichtag) return false;
    return hatQualFeld ? person.qualifikationen.some(eintragPasst) : true;
  }
  if (qn) {
    if (qn.vorhanden === false) return false;
    if (qn.status === "abgelaufen" || qn.status === "fehlt") return false;
    if (typeof qn.ablauf === "string" && echterTag(qn.ablauf) && qn.ablauf < stichtag) return false;
    if (typeof qn.gueltigBis === "string" && echterTag(qn.gueltigBis) && qn.gueltigBis < stichtag) return false;
    if (hatQualFeld) return person.qualifikationen.some(eintragPasst);
    return qn.vorhanden === true
      || (typeof qn.ablauf === "string" && echterTag(qn.ablauf) && qn.ablauf >= stichtag)
      || (typeof qn.gueltigBis === "string" && echterTag(qn.gueltigBis) && qn.gueltigBis >= stichtag);
  }

  if (hatQualFeld && person.qualifikationen.some(eintragPasst)) return true;
  if (hatNachweisFeld && person.nachweise.some(eintragPasst)) return true;
  if (hatKompFeld) {
    const kompetenzen = Array.isArray(m && m.kompetenzen) ? m.kompetenzen : [];
    const passendeKomp = new Map();
    const passendeKompIds = new Set([qid]);
    for (let i = 0; i < kompetenzen.length; i += 1) {
      const k = kompetenzen[i];
      if (!istObjekt(k)) continue;
      if (k.id === qid || k.art === qid || k.nachweis === qid) {
        if (typeof k.id === "string") {
          passendeKompIds.add(k.id);
          passendeKomp.set(k.id, k);
        }
      }
    }
    const gesetzt = (v) => v !== undefined && v !== null && v !== "";
    for (let i = 0; i < person.kompetenzNachweise.length; i += 1) {
      const n = person.kompetenzNachweise[i];
      if (!istObjekt(n) || !passendeKompIds.has(n.kompetenzId)) continue;
      if (n.zurueckgenommen) continue;
      if (n.vorhanden === false || n.status === "abgelaufen" || n.status === "fehlt") continue;
      let enddatumOk = true;
      let hatGueltigesEnddatum = false;
      for (const feld of [n.ablauf, n.gueltigBis, n.bis]) {
        if (!gesetzt(feld)) continue;
        if (typeof feld !== "string" || !echterTag(feld) || feld < stichtag) {
          enddatumOk = false;
          break;
        }
        hatGueltigesEnddatum = true;
      }
      if (!enddatumOk) continue;
      if (passendeKomp.has(n.kompetenzId)) {
        const k = passendeKomp.get(n.kompetenzId);
        if (gesetzt(n.ab)) {
          if (typeof n.ab !== "string" || !echterTag(n.ab) || !kompetenzGilt(k, n, stichtag)) continue;
        } else if (k.wiederholungMonate && !hatGueltigesEnddatum) {
          continue;
        }
      }
      return true;
    }
  }
  return false;
}

/**
 * Lesbarer Name eines Nachweises ohne erfundene Rechtsaussagen.
 * @param {any} m
 * @param {string} qid
 * @returns {string}
 */
function nachweisLabel(m, qid, qualNameMap = null) {
  if (hat(LAGERWELLEN_STANDARD_NACHWEISE, qid)) return LAGERWELLEN_STANDARD_NACHWEISE[qid];
  if (qualNameMap) return qualNameMap.get(qid) || String(qid).slice(0, 60);
  const liste = Array.isArray(m && m.qualifikationen) ? m.qualifikationen : [];
  const treffer = liste.find((q) => istObjekt(q) && q.id === qid);
  if (treffer && typeof treffer.name === "string" && treffer.name.trim()) return treffer.name.trim().slice(0, 60);
  return String(qid).slice(0, 60);
}

/**
 * Berechnet die maximale Anzahl gleichzeitig laufender Verladewellen (Sweep-Line).
 * Aneinandergrenzende Wellen (`06:00–10:00` und `10:00–14:00`) zählen nicht doppelt.
 * @param {{ vonMin: number, bisMin: number }[]} wellen
 * @returns {number}
 */
function maxParalleleWellen(wellen) {
  /** @type {{ zeit: number, delta: number }[]} */
  const events = [];
  for (let i = 0; i < wellen.length; i += 1) {
    events.push({ zeit: wellen[i].vonMin, delta: 1 });
    events.push({ zeit: wellen[i].bisMin, delta: -1 });
  }
  events.sort((a, b) => (a.zeit !== b.zeit ? a.zeit - b.zeit : a.delta - b.delta));
  let aktiv = 0;
  let peak = 0;
  for (let i = 0; i < events.length; i += 1) {
    aktiv += events[i].delta;
    if (aktiv > peak) peak = aktiv;
  }
  return peak;
}

/**
 * Berechnet den Tagesüberblick und sämtliche vorläufigen `branche`-Hinweise.
 * @param {any} m Betrieb
 * @param {string} tag JJJJ-MM-TT
 * @param {{ auswerten?: (r: any, k: any) => any, qualGueltig?: (m: any, p: any, qid: string, tag: string) => boolean | null, heute?: string, module?: readonly any[], personen?: any[], index?: ReturnType<typeof lagerwellenIndex> | null }} [opt]
 */
function berechneLagerwellen(m, tag, opt = {}) {
  const leer = { tag, bereiche: [], doppelbuchungen: 0, unbekannteWellen: 0, befunde: [] };
  if (!m || !echterTag(tag) || !lagerwellenAktiv(m, opt.module, tag)) return leer;

  const auswerten = typeof opt.auswerten === "function" ? opt.auswerten : pruefeRegel;
  const qualFn = typeof opt.qualGueltig === "function" ? opt.qualGueltig : standardQualGueltig;
  const stichtag = typeof opt.heute === "string" && echterTag(opt.heute) ? opt.heute : tag;
  const idx = opt && opt.index && opt.index.mandant === m ? opt.index : null;
  const bereiche = idx ? idx.bereiche : (Array.isArray(m.lagerbereiche) ? m.lagerbereiche.filter(istObjekt) : []);
  const bereichMap = idx ? idx.bereichMap : null;
  const qualNameMap = idx ? idx.qualNameMap : null;
  const plan = istObjekt(m.wellenPlan) ? m.wellenPlan : {};
  const personenMap = Array.isArray(opt.personen)
    ? new Map(opt.personen.filter(istObjekt).map((p) => [String(p.id), p]))
    : (idx ? idx.personenMap : new Map((Array.isArray(m.personen) ? m.personen.filter(istObjekt) : []).map((p) => [String(p.id), p])));

  const rBesetzung = REGEL_MAP.get("LAGER-BESETZUNG-01");
  const rQual = REGEL_MAP.get("LAGER-QUAL-01");
  const rSpitze = REGEL_MAP.get("LAGER-SPITZENLAST-01");

  /** @type {any[]} */
  const befunde = [];
  /** @type {Map<string, Set<string>>} */
  const wellenIst = new Map();
  /** @type {Map<string, { bereichId: string, bereichName: string, welleId: string, welleName: string, von: string, bis: string, vonMin: number, bisMin: number }[]>} */
  const personZuweisungen = new Map();
  let unbekannteWellen = 0;

  /* 1. Plan-Einträge für `tag` einlesen. */
  /** @type {[string, any][]} */
  let tagesEintraege;
  if (idx) {
    tagesEintraege = idx.nachTag.get(tag) || [];
  } else {
    tagesEintraege = [];
    const suffix = `|${tag}`;
    const planKeys = Object.keys(plan);
    for (let i = 0; i < planKeys.length; i += 1) {
      const k = planKeys[i];
      if (!k.endsWith(suffix)) continue;
      const pid = k.slice(0, -suffix.length);
      if (!idOk(pid)) continue;
      tagesEintraege.push([pid, plan[k]]);
    }
  }
  for (let i = 0; i < tagesEintraege.length; i += 1) {
    const [pid, raw] = tagesEintraege[i];
    const items = Array.isArray(raw) ? raw : (istObjekt(raw) ? [raw] : []);
    for (let j = 0; j < items.length; j += 1) {
      const res = welleAufloesen(items[j], m, bereichMap);
      if (!res) {
        unbekannteWellen += 1;
        continue;
      }
      const wk = `${res.bereich.id}|${res.welle.id}`;
      let set = wellenIst.get(wk);
      if (!set) {
        set = new Set();
        wellenIst.set(wk, set);
      }
      set.add(pid);
      let pz = personZuweisungen.get(pid);
      if (!pz) {
        pz = [];
        personZuweisungen.set(pid, pz);
      }
      pz.push({
        bereichId: res.bereich.id,
        bereichName: String(res.bereich.name || res.bereich.id),
        welleId: res.welle.id,
        welleName: String(res.welle.name || res.welle.id),
        von: res.welle.von,
        bis: res.welle.bis,
        vonMin: res.vonMin,
        bisMin: res.bisMin,
      });
    }
  }

  if (unbekannteWellen > 0) {
    const f = alsEinteilungsBefund(rBesetzung, {
      zustand: "offen",
      text: `${unbekannteWellen === 1 ? "1 unbekannte Wellenzuordnung" : `${unbekannteWellen} unbekannte Wellenzuordnungen`} am ${tag} — nicht bewertbar`,
    });
    if (f) befunde.push({ ...f, ebene: "betrieb", sperrt: false });
  }

  /* 2. Zeitliche Doppelbuchungen je Person (PII-freier Hinweis). */
  let doppelbuchungen = 0;
  for (const [, zuweisungen] of personZuweisungen) {
    if (zuweisungen.length < 2) continue;
    zuweisungen.sort((a, b) => a.vonMin - b.vonMin);
    for (let i = 0; i < zuweisungen.length; i += 1) {
      for (let j = i + 1; j < zuweisungen.length; j += 1) {
        const a = zuweisungen[i];
        const b = zuweisungen[j];
        if (b.vonMin >= a.bisMin) break;
        if (!ueberlappt(a.vonMin, a.bisMin, b.vonMin, b.bisMin)) continue;
        doppelbuchungen += 1;
        const f = alsEinteilungsBefund(rBesetzung, {
          zustand: "verletzt",
          text: `Zeitliche Doppelbuchung am ${tag}: „${a.bereichName} / ${a.welleName}“ (${a.von}–${a.bis}) überschneidet sich mit „${b.bereichName} / ${b.welleName}“ (${b.von}–${b.bis})`,
        });
        if (f) befunde.push({ ...f, ebene: "betrieb", sperrt: false });
      }
    }
  }

  /* 3. Bereiche: Rampenkapazität, Wellen-Sollbesetzung, Spitzenlast und Nachweise. */
  const bereicheLage = [];
  for (let bi = 0; bi < bereiche.length; bi += 1) {
    const b = bereiche[bi];
    const bName = String(b.name || b.id).slice(0, 60);
    const rampen = Number.isInteger(b.rampen) && b.rampen >= 0 ? b.rampen : 0;
    const bNachweise = Array.isArray(b.nachweise) ? b.nachweise.filter(idOk) : [];
    const wellenRaw = Array.isArray(b.wellen) ? b.wellen.filter(istObjekt) : [];
    /** @type {{ vonMin: number, bisMin: number }[]} */
    const gueltigeFenster = [];
    const wellenLage = [];

    for (let wi = 0; wi < wellenRaw.length; wi += 1) {
      const w = wellenRaw[wi];
      const wName = String(w.name || w.id).slice(0, 60);
      const vonMin = uhrMinuten(w.von, false);
      const bisMin = uhrMinuten(w.bis, true);
      if (vonMin !== null && bisMin !== null && bisMin > vonMin) {
        gueltigeFenster.push({ vonMin, bisMin });
      }
      const soll = Number.isInteger(w.soll) && w.soll >= 1 ? w.soll : 0;
      const spitzenlast = w.spitzenlast === true;
      const wQuals = Array.isArray(w.qualifikationen) ? w.qualifikationen.filter(idOk) : [];
      const erforderlich = [...new Set([...bNachweise, ...wQuals])];
      const pids = [...(wellenIst.get(`${b.id}|${w.id}`) || new Set())];
      const istAnzahl = pids.length;
      const fehlt = Math.max(0, soll - istAnzahl);

      if (soll > 0) {
        const rb = { ...rBesetzung, parameter: { anforderungen: [{ art: "anzahl", min: soll }] } };
        const erg = auswerten(rb, { personen: pids.map((id) => ({ id })), datum: tag });
        const status = erg && (erg.status || erg.zustand);
        if (status === "verletzt") {
          const f = alsEinteilungsBefund(rb, {
            ...erg,
            text: `${bName} / ${wName} (${w.von}–${w.bis}): ${istAnzahl} von ${soll} besetzt`,
          });
          if (f) befunde.push({ ...f, ebene: "betrieb", sperrt: false });
        }
        if (spitzenlast && istAnzahl < soll) {
          const fs = alsEinteilungsBefund(rSpitze, {
            zustand: "verletzt",
            text: `${bName} / ${wName}: Spitzenlast-Welle unterdeckt (${istAnzahl} von ${soll})`,
          });
          if (fs) befunde.push({ ...fs, ebene: "betrieb", sperrt: false });
        }
      }

      let qualErfuellt = 0;
      let qualFehlt = 0;
      let qualUnbekannt = 0;
      if (istAnzahl > 0 && erforderlich.length > 0) {
        for (let qi = 0; qi < erforderlich.length; qi += 1) {
          const qid = erforderlich[qi];
          const label = nachweisLabel(m, qid, qualNameMap);
          let mit = 0;
          let ohne = 0;
          let unb = 0;
          for (let pi = 0; pi < pids.length; pi += 1) {
            const p = personenMap.get(pids[pi]) || null;
            if (!p) { unb += 1; continue; }
            const erg = qualFn(m, p, qid, stichtag);
            if (erg === true) mit += 1;
            else if (erg === false) ohne += 1;
            else unb += 1;
          }
          qualErfuellt += mit;
          qualFehlt += ohne;
          qualUnbekannt += unb;

          const rq = { ...rQual, bezeichnung: `Nachweis ${label} für ${bName} / ${wName}`,
            parameter: { anforderungen: [{ art: "anzahlMit", merkmal: `qual:${qid}`, min: istAnzahl }] } };
          if (ohne > 0) {
            const f = alsEinteilungsBefund(rq, {
              zustand: "verletzt",
              text: `${bName} / ${wName}: Nachweis „${label}“ fehlt oder ist abgelaufen (${ohne} von ${istAnzahl})`,
            });
            if (f) befunde.push({ ...f, ebene: "betrieb", sperrt: false });
          } else if (unb > 0) {
            const f = alsEinteilungsBefund(rq, {
              zustand: "offen",
              text: `${bName} / ${wName}: Nachweis „${label}“ nicht bewertbar (${unb} von ${istAnzahl} ohne Nachweisdaten)`,
            });
            if (f) befunde.push({ ...f, ebene: "betrieb", sperrt: false });
          }
        }
      }

      wellenLage.push({
        id: w.id,
        name: wName,
        von: w.von,
        bis: w.bis,
        soll,
        istAnzahl,
        fehlt,
        spitzenlast,
        qualifikationen: wQuals,
        nachweiseGesamt: erforderlich,
        qualErfuellt,
        qualFehlt,
        qualUnbekannt,
      });
    }

    const parallel = maxParalleleWellen(gueltigeFenster);
    const rampenUeberbelegt = parallel > rampen;
    if (rampenUeberbelegt) {
      const f = alsEinteilungsBefund(rSpitze, {
        zustand: "verletzt",
        text: `${bName}: Rampen-Überbelegung — ${parallel} parallele Wellen bei ${rampen} ${rampen === 1 ? "Rampe/Tor" : "Rampen/Toren"}`,
      });
      if (f) befunde.push({ ...f, ebene: "betrieb", sperrt: false });
    }

    bereicheLage.push({
      id: b.id,
      name: bName,
      rampen,
      maxParalleleWellen: parallel,
      rampenUeberbelegt,
      nachweise: bNachweise,
      wellen: wellenLage,
    });
  }

  return { tag, bereiche: bereicheLage, doppelbuchungen, unbekannteWellen, befunde };
}

/**
 * Strukturierte Tageslage für UI und HTTP-Antwort (ohne Personennamen).
 * @param {any} m Betrieb
 * @param {string} tag JJJJ-MM-TT
 * @param {{ auswerten?: (r: any, k: any) => any, qualGueltig?: (m: any, p: any, qid: string, tag: string) => boolean | null, heute?: string, module?: readonly any[], personen?: any[], index?: ReturnType<typeof lagerwellenIndex> | null }} [opt]
 */
export function lagerwellenLage(m, tag, opt = {}) {
  return berechneLagerwellen(m, tag, opt);
}

/**
 * Reine Befundfunktion für `lagerwellen`: ausschließlich vorläufige `branche`-Hinweise (sperrt nie).
 * Inaktives Modul → `[]` (fail-closed).
 * @param {any} m Betrieb
 * @param {string} tag JJJJ-MM-TT
 * @param {{ auswerten?: (r: any, k: any) => any, qualGueltig?: (m: any, p: any, qid: string, tag: string) => boolean | null, heute?: string, module?: readonly any[], personen?: any[], index?: ReturnType<typeof lagerwellenIndex> | null }} [opt]
 */
export function lagerwellenBefunde(m, tag, opt = {}) {
  if (!m || !echterTag(tag) || !modulAktiv(m, "lagerwellen", Array.isArray(opt.module) ? opt.module : BRANCHENMODULE, undefined, tag)) return [];
  return berechneLagerwellen(m, tag, opt).befunde;
}
