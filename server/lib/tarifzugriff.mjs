/* ==========================================================================
   TARIFZUGRIFF — Zentrale, reine, fail-closed Tarif- und Paketprüfung (§ 12 D-08)

   Rein: kein Speicher, keine Umgebung außer `tarifDurchsetzungModus()`, keine
   Netzwerkaufrufe, keine Seiteneffekte. Alle Entscheidungen sind deterministisch
   und liefern stabile Fehlercodes ohne interne oder fremde Daten.

   Modi (`CENTRIC_TARIFDURCHSETZUNG`):
     "aus"        Prüfung abgeschaltet (immer erlaubt, nicht blockiert)
     "protokoll"  Shadow-Mode (Standard): volle Prüfung, 0 Sperren (`erlaubt: true`,
                  `blockiert: false`, `waereBlockiert: true/false`, `pruefStatus: 403`)
     "strikt"     Durchsetzung aktiv (`erlaubt: false`, `blockiert: true`, `status: 403`)

   Verbindliche Prüfreihenfolge:
     1. Gesetzliche Pflichtfunktionen (`GESETZLICHE_PFLICHTFUNKTIONEN`),
        DSGVO/Art. 15–20, `modus === "entfernen"`, `betriebsrat`-Zugang zu
        `governance` / `br-auswertung` (`R6`).
     2. Zeitgenaue Preisversion und Tarif über `preisversionImMonat` +
        `tarifImMonat` (nie rohes `betrieb.tarif`!).
     3. Zeitraumgeprüfter `kundenOverride.funktionsumfang` (`overrideImZeitraum`,
        Invariante `overrideDarfSicherheitUmgehen === false`).
     4. `pilot` (`pilotImZeitraum`): ausgewählte gebuchte, ungekündigte Pakete
        (`!paketGekuendigtZum`) sowie Intelligence.
     5. Bestandsschutz für Altverträge (`versionId` vor `2026-12-21`, insb.
        `R7`/`R8` nie für Alt-`basis` sperren; Paketmodule und Intelligence
        bleiben weiterhin buchungspflichtig).
     6. Intelligence-Abo (`intelligenceImMonat`).
     7. `funktionErlaubtFuerBetrieb` inkl. Abdeckung dynamischer Folgeversionen
        ab `2026-12-21` über `FUNKTIONEN_2027_MINDESTTARIF` sowie Paketprüfung
        (`PAKET_GEKUENDIGT` vs. `PAKET_NICHT_GEBUCHT`).

   Wachstumsschutz (14 Tage / 10 %): führt NIEMALS zu HTTP 403.
   ========================================================================== */

import {
  FUNKTIONEN_2027_MINDESTTARIF,
  GESETZLICHE_PFLICHTFUNKTIONEN,
  PREISVERSION_2027,
  PAKET_BENOETIGTE_FUNKTIONEN,
  TARIF_RANG_VOLL,
  datumGueltig,
  funktionErlaubtFuerBetrieb,
  istPrioritySupportId,
  normalisiereTarifSchluessel,
  overrideImZeitraum,
  paketIstGekuendigt,
  preisversion,
  preisversionImMonat,
  tarifImMonat,
  tarifVon,
} from "./preise.mjs";
export { FUNKTIONEN_2027_MINDESTTARIF, GESETZLICHE_PFLICHTFUNKTIONEN };
import { PAKET_MERKMALE, kanonischesPaket, paketTag, tagGueltig } from "./paketstand.mjs";
import { intelligenceImMonat } from "./intelligence-buchung.mjs";
import { overrideDarfSicherheitUmgehen } from "./preisverwaltung.mjs";

/** Zulässige Durchsetzungsmodi für `CENTRIC_TARIFDURCHSETZUNG`. */
export const TARIF_DURCHSETZUNG_MODI = Object.freeze(["aus", "protokoll", "strikt"]);

/** Stabile Fehlercodes für Tarif- und Paketzugriffsprüfungen (HTTP 403). */
export const TARIF_FEHLERCODES = Object.freeze({
  NICHT_ENTHALTEN: "TARIF_FUNKTION_NICHT_ENTHALTEN",
  PAKET_GEKUENDIGT: "PAKET_GEKUENDIGT",
  PAKET_NICHT_GEBUCHT: "PAKET_NICHT_GEBUCHT",
  INTELLIGENCE_NICHT_GEBUCHT: "INTELLIGENCE_NICHT_GEBUCHT",
});

/** Sicherheits-, Identitäts- und Prototypschlüssel, die ein Override niemals beeinflussen darf (normalisiert). */
const VERBOTENE_OVERRIDE_SCHLUESSEL = new Set([
  "rolle", "rollen", "matrix", "sperreGesetz", "arbzg", "ruhezeit",
  "SELBSTBUCHUNG_FREIGEGEBEN", "buchungAktiv", "buchung_aktiv", "prioritySupportAktiv",
  "support:priority", "support.priority", "priority_support", "priority-support", "prioritySupport",
  "mandantId", "raum",
  "zweifaktor", "overrideDarfSicherheitUmgehen",
  "__proto__", "constructor", "prototype",
].map(normalisiereTarifSchluessel));
const istVerbotenerOverrideSchluessel = (k) => (typeof k === "string"
  && (PROTOTYP_SCHLUESSEL.has(k)
    || VERBOTENE_OVERRIDE_SCHLUESSEL.has(normalisiereTarifSchluessel(k))
    || istPrioritySupportId(k)));
const istGesperrtePriorityFunktion = (nr) => istPrioritySupportId(nr);
const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

/** Unbedingt freie DSGVO-, Art. 15–20-, Sicherheits- und Betriebsgrundfunktionen (Step 1). */
const DSGVO_UND_PFLICHT_AUSNAHMEN = new Set([
  ...GESETZLICHE_PFLICHTFUNKTIONEN,
  "dsgvo", "art15", "art16", "art17", "art18", "art19", "art20",
  "auskunft", "selbstauskunft", "datenmitnahme", "loeschlauf", "sicherung",
  "berichtigung", "einschraenkung", "widerspruch", "datenuebertragbarkeit",
  /* docs/acc45/TARIFZUORDNUNG-VORSCHLAG.json mit mindesttarif: "alle" */
  "Z1", "Z2", "Z3", "Z7", "Z8", "Z10", "Z14", "Z18", "Z19", "Z20", "Z22",
  "R1", "R2", "R3", "R9",
  "S1", "S2", "S3",
  "D13", "D15",
  "B1", "B2", "B3", "B4", "B5", "B6",
]);

/** Betriebsrat-Zugänge, die für `rolle === "betriebsrat"` in jedem Tarif frei bleiben (Step 1). */
const BETRIEBSRAT_FREIE_FUNKTIONEN = new Set(["governance", "br-auswertung", "R6", "R15", "intelligence-steuerung"]);

const eintrag = (nr, mindesttarif, aliase = []) => Object.freeze({
  nr,
  mindesttarif,
  ...(mindesttarif.startsWith("paket:") ? { paket: mindesttarif.slice("paket:".length) } : {}),
  ...(mindesttarif === "intelligence" ? { intelligence: true } : {}),
  aliase: Object.freeze(aliase),
});

/**
 * Zentrale Zuordnung aus `docs/acc45/TARIFZUORDNUNG-VORSCHLAG.json` ↔
 * `FUNKTIONEN_2027_MINDESTTARIF`. Enthält jede tarifrelevante Funktionsnummer
 * sowie deren kanonische fachliche Schlüssel.
 */
export const TARIF_FUNKTIONS_SCHLUESSEL = Object.freeze({
  /* Basis-Funktionen ("basis") */
  P1: eintrag("P1", "basis"),
  P2: eintrag("P2", "basis"),
  P3: eintrag("P3", "basis"),
  P4: eintrag("P4", "basis"),
  P5: eintrag("P5", "basis"),
  P8: eintrag("P8", "basis"),
  P11: eintrag("P11", "basis"),
  P12: eintrag("P12", "basis"),
  P13: eintrag("P13", "basis"),
  P14: eintrag("P14", "basis"),
  P15: eintrag("P15", "basis"),
  P16: eintrag("P16", "basis"),
  P17: eintrag("P17", "basis"),
  P18: eintrag("P18", "basis"),
  P19: eintrag("P19", "basis"),
  P20: eintrag("P20", "basis"),
  T1: eintrag("T1", "basis"),
  T2: eintrag("T2", "basis"),
  T8: eintrag("T8", "basis"),
  T10: eintrag("T10", "basis"),
  T11: eintrag("T11", "basis"),
  R5: eintrag("R5", "basis"),
  R7: eintrag("R7", "basis", ["zeiterfassung", "stempeln"]),
  R8: eintrag("R8", "basis", ["stempelkorrektur"]),
  R10: eintrag("R10", "basis"),
  R11: eintrag("R11", "basis"),
  R17: eintrag("R17", "basis"),
  S10: eintrag("S10", "basis"),
  D1: eintrag("D1", "basis"),
  D2: eintrag("D2", "basis"),
  D3: eintrag("D3", "basis"),
  D4: eintrag("D4", "basis"),
  D5: eintrag("D5", "basis"),
  D6: eintrag("D6", "basis"),
  D7: eintrag("D7", "basis"),
  D8: eintrag("D8", "basis"),
  D9: eintrag("D9", "basis"),
  D10: eintrag("D10", "basis"),
  D11: eintrag("D11", "basis"),
  D12: eintrag("D12", "basis"),
  D17: eintrag("D17", "basis"),

  /* Business-/Pro-Funktionen ("pro") */
  P6: eintrag("P6", "pro"),
  P9: eintrag("P9", "pro", ["selbstplanung"]),
  P10: eintrag("P10", "pro", ["sondereinsaetze"]),
  P21: eintrag("P21", "pro"),
  T3: eintrag("T3", "pro"),
  T4: eintrag("T4", "pro"),
  T5: eintrag("T5", "pro", ["einarbeitung"]),
  T6: eintrag("T6", "pro", ["betriebsmittel"]),
  T7: eintrag("T7", "pro"),
  R4: eintrag("R4", "pro", ["belastungsanalyse"]),
  R6: eintrag("R6", "pro", ["br-auswertung", "governance"]),
  R12: eintrag("R12", "pro"),
  R13: eintrag("R13", "pro"),
  S4: eintrag("S4", "pro", ["monatsabschluss"]),
  S5: eintrag("S5", "pro", ["monatsabschluss_erweitert"]),
  S6: eintrag("S6", "pro", ["lohnvorbereitung", "lohnexport"]),
  S7: eintrag("S7", "pro"),
  S8: eintrag("S8", "pro"),

  /* Enterprise-/Corporate-/Individual-Funktionen ("enterprise") */
  R14: eintrag("R14", "enterprise", ["planer-aggregate", "vorgabenbudgets", "F10", "F14", "personalansatz"]),
  S11: eintrag("S11", "enterprise", ["leistungsnachweis"]),
  F8: eintrag("F8", "enterprise", ["schichtmodell-analyse", "schichtmodellAnalyse"]),

  /* Intelligence-Zusatz ("intelligence") */
  R15: eintrag("R15", "intelligence", ["intelligence-steuerung"]),
  R16: eintrag("R16", "intelligence", ["intelligence", "ki"]),

  /* Branchenpakete ("paket:*") */
  M1: eintrag("M1", "paket:sicherheit", ["posten"]),
  M2: eintrag("M2", "paket:sicherheit", ["wachbuch"]),
  M3: eintrag("M3", "paket:sicherheit", ["objektbericht"]),
  K1: eintrag("K1", "paket:sicherheit", ["sicherheit"]),
  M4: eintrag("M4", "paket:pflege", ["bereichsplan"]),
  M5: eintrag("M5", "paket:pflege", ["pflegequal"]),
  K2: eintrag("K2", "paket:pflege", ["pflege", "pflegeeinrichtungen"]),
  tourenplan: eintrag("tourenplan", "paket:ambulante_pflege", ["ambulante_pflege"]),
  lagerwellen: eintrag("lagerwellen", "paket:logistik", ["logistik"]),
  revierkontrolle: eintrag("revierkontrolle", "paket:werk_objektschutz", ["werk_objektschutz"]),
  wechselschicht: eintrag("wechselschicht", "paket:komplexe_wechselschicht", ["komplexe_wechselschicht"]),
  M6: eintrag("M6", "paket:klinik", ["bereitschaftsdienst"]),
  M7: eintrag("M7", "paket:klinik", ["geteilterdienst"]),
  M8: eintrag("M8", "paket:klinik", ["funktionsdienst"]),
  M9: eintrag("M9", "paket:klinik", ["rotation"]),
  K3: eintrag("K3", "paket:klinik", ["klinik", "krankenhaus"]),
  M10: eintrag("M10", "paket:industrie", ["anlagen"]),
  M11: eintrag("M11", "paket:industrie", ["maschinenqual"]),
  M12: eintrag("M12", "paket:industrie", ["kontimodelle"]),
  K4: eintrag("K4", "paket:industrie", ["industrie"]),

  /* Semantische Schlüssel aus FUNKTIONEN_2027_MINDESTTARIF (bewusst entkoppelt von T3/T4/M5,
     damit Paketpflichtfunktionen exakt zu preise.mjs:funktionErlaubtFuerBetrieb paritätisch bleiben
     und M5-Overrides niemals fachkraftquote steuern). */
  qualifikationsmanagement: eintrag("qualifikationsmanagement", "pro"),
  qualifikation_ablauf: eintrag("qualifikation_ablauf", "pro"),
  fachkraftquote: eintrag("fachkraftquote", "pro"),
  betriebsmittel: eintrag("T6", "pro", ["betriebsmittel"]),
  belastungsanalyse: eintrag("R4", "pro", ["belastungsanalyse"]),
  lohnvorbereitung: eintrag("S6", "pro", ["lohnvorbereitung", "lohnexport"]),
  monatsabschluss_erweitert: eintrag("S5", "pro", ["monatsabschluss_erweitert"]),
});

/** Index von Alias/Schlüssel → Eintrag in TARIF_FUNKTIONS_SCHLUESSEL (nur einmalig beim Laden aufgebaut). */
const SCHLUESSEL_INDEX = (() => {
  const map = new Map();
  for (const [k, e] of Object.entries(TARIF_FUNKTIONS_SCHLUESSEL)) {
    if (!map.has(k)) map.set(k, e);
    for (const alias of e.aliase) {
      if (!map.has(alias)) map.set(alias, e);
    }
  }
  return map;
})();

const PAKET_NACH_FUNKTION = (() => {
  const map = new Map();
  for (const [pid, funktionen] of Object.entries(PAKET_BENOETIGTE_FUNKTIONEN)) {
    for (const fn of funktionen) {
      if (!map.has(fn)) map.set(fn, []);
      map.get(fn).push(pid);
    }
  }
  return map;
})();

/** Liest den Durchsetzungsmodus aus `CENTRIC_TARIFDURCHSETZUNG` (Default: `"protokoll"`, Shadow-Mode). */
export function tarifDurchsetzungModus(env = process.env) {
  const roh = env && typeof env.CENTRIC_TARIFDURCHSETZUNG === "string"
    ? env.CENTRIC_TARIFDURCHSETZUNG.trim().toLowerCase()
    : "";
  if (roh === "aus" || roh === "protokoll" || roh === "strikt") return roh;
  return "protokoll";
}

function modusAufloesen(durchsetzung) {
  if (durchsetzung === undefined) return tarifDurchsetzungModus();
  if (typeof durchsetzung === "string") {
    const m = durchsetzung.trim().toLowerCase();
    if (m === "aus" || m === "protokoll" || m === "strikt") return m;
  }
  return "protokoll";
}

function istObjekt(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

/** Prüft, ob eine Preisversion zur Architektur ab 2026-12-21 gehört (inkl. dynamischer Folgeversionen). */
function istVersionAb2027(versionId, vObj) {
  if (vObj && typeof vObj.gueltigAb === "string" && /^\d{4}-\d{2}-\d{2}$/.test(vObj.gueltigAb)) {
    return vObj.gueltigAb >= PREISVERSION_2027;
  }
  return typeof versionId === "string" && /^\d{4}-\d{2}-\d{2}$/.test(versionId) && versionId >= PREISVERSION_2027;
}

const PILOT_TEXT_MAX = 500;
const pilotTextGueltig = (x) => typeof x === "string" && x.trim() !== "" && x.length <= PILOT_TEXT_MAX;
const pilotEintragGueltig = (p) => istObjekt(p) && tagGueltig(p.seit) && pilotTextGueltig(p.von) && pilotTextGueltig(p.grund);

/** Punktgenaue Pilot-Prüfung am Stichtag (z. B. pilot.seit > stichtag im selben Monat → false). */
function pilotAmStichtag(m, stichtag) {
  if (!tagGueltig(stichtag)) return false;
  const pg = m && istObjekt(m.preisgestaltung) ? m.preisgestaltung : null;
  if (!pg) return false;
  const zeitraeume = [];
  if (Array.isArray(pg.pilotHistorie)) {
    for (const h of pg.pilotHistorie) {
      if (pilotEintragGueltig(h) && tagGueltig(h.bis) && h.seit <= h.bis) {
        zeitraeume.push({ seit: h.seit, bis: h.bis });
      }
    }
  }
  if (pilotEintragGueltig(pg.pilot)) {
    zeitraeume.push({ seit: pg.pilot.seit, bis: null });
  }
  return zeitraeume.some((z) => z.seit <= stichtag && (z.bis === null || stichtag <= z.bis));
}

function eintragAufloesen(nr) {
  if (Object.hasOwn(TARIF_FUNKTIONS_SCHLUESSEL, nr)) return TARIF_FUNKTIONS_SCHLUESSEL[nr];
  return SCHLUESSEL_INDEX.get(nr) || null;
}

function istIntelligenceFunktion(nr, e) {
  return !!(e && e.intelligence === true) || nr === "R15" || nr === "R16" || nr === "intelligence" || nr === "ki";
}

/** Gemeinsam genutzte Branchenmodule gemäß BRANCHENMODULE / PAKET_MERKMALE (Parität zu preise.mjs PAKET_MODUL_FUNKTIONEN). */
const SHARED_MODUL_PAKETE = Object.freeze({
  M1: Object.freeze(["sicherheit", "werk_objektschutz"]),
  M2: Object.freeze(["sicherheit", "werk_objektschutz"]),
  M3: Object.freeze(["sicherheit", "werk_objektschutz"]),
  M5: Object.freeze(["pflege", "klinik", "ambulante_pflege"]),
  M6: Object.freeze(["klinik", "komplexe_wechselschicht"]),
  M7: Object.freeze(["klinik", "ambulante_pflege"]),
  M9: Object.freeze(["klinik", "komplexe_wechselschicht"]),
  M10: Object.freeze(["industrie", "logistik"]),
  M11: Object.freeze(["industrie", "logistik"]),
  M12: Object.freeze(["industrie", "logistik", "komplexe_wechselschicht"]),
});

const MERKMAL_PAKETE = (() => {
  const map = new Map();
  for (const [pid, merkmale] of Object.entries(PAKET_MERKMALE)) {
    if (pid === "kern") continue;
    for (const merkmal of merkmale) {
      if (!map.has(merkmal)) map.set(merkmal, []);
      map.get(merkmal).push(pid);
    }
  }
  return map;
})();

function benoetigtePaketeFuer(nr, e) {
  const set = new Set();
  if (e && e.paket) set.add(e.paket);
  if (e && Object.hasOwn(SHARED_MODUL_PAKETE, e.nr)) {
    for (const pid of SHARED_MODUL_PAKETE[e.nr]) set.add(pid);
  }
  for (const cand of [nr, ...(e ? [e.nr, ...e.aliase] : [])]) {
    const liste = PAKET_NACH_FUNKTION.get(cand);
    if (liste) for (const pid of liste) set.add(pid);
    const merkmalPakete = MERKMAL_PAKETE.get(cand);
    if (merkmalPakete) for (const pid of merkmalPakete) set.add(pid);
  }
  return [...set];
}

function passendeGebuchtePakete(betrieb, zielPakete, vObj, stichtag) {
  const gebucht = Array.isArray(betrieb.pakete) ? betrieb.pakete : [];
  const aliase = vObj && istObjekt(vObj.paketAliase) ? vObj.paketAliase : {};
  const enthaelt = vObj && istObjekt(vObj.paketEnthaelt) ? vObj.paketEnthaelt : {};
  const vPakete = vObj && istObjekt(vObj.pakete) ? vObj.pakete : {};
  const aktiv = [];
  const gekuendigt = [];

  for (const pid of gebucht) {
    if (typeof pid !== "string" || PROTOTYP_SCHLUESSEL.has(pid)) continue;
    const kanonPid = kanonischesPaket(pid);
    if (!Object.hasOwn(vPakete, pid) && !Object.hasOwn(vPakete, kanonPid)) continue;
    const aliasZiel = Object.hasOwn(aliase, pid) ? aliase[pid] : null;
    const unter = Object.hasOwn(enthaelt, pid) && Array.isArray(enthaelt[pid])
      ? enthaelt[pid]
      : (Object.hasOwn(enthaelt, kanonPid) && Array.isArray(enthaelt[kanonPid]) ? enthaelt[kanonPid] : []);

    const passt = zielPakete.some((ziel) => {
      const kanonZiel = kanonischesPaket(ziel);
      if (pid === ziel || kanonPid === kanonZiel) return true;
      if (aliasZiel && (aliasZiel === ziel || kanonischesPaket(aliasZiel) === kanonZiel)) return true;
      return unter.some((u) => u === ziel || kanonischesPaket(u) === kanonZiel);
    });
    if (!passt) continue;

    if (paketIstGekuendigt(betrieb, pid, vObj, stichtag)) gekuendigt.push(pid);
    else aktiv.push(pid);
  }
  return { aktiv, gekuendigt };
}

function overrideFlagPruefen(kundenOverride, stichtag, nr, e) {
  if (overrideDarfSicherheitUmgehen !== false) return null;
  if (!istObjekt(kundenOverride)) return null;
  if (!overrideImZeitraum(kundenOverride, stichtag)) return null;
  const fu = kundenOverride.funktionsumfang;
  if (!istObjekt(fu)) return null;

  /* Sicherheits- und Identitätsschlüssel sowie gesperrter Priority-Support darf ein Override niemals setzen oder umgehen. */
  if (istVerbotenerOverrideSchluessel(nr)) return null;

  const kandidaten = [...new Set([nr, ...(e ? [e.nr, ...e.aliase] : [])])];
  let hatTrue = false;
  for (const k of kandidaten) {
    if (istVerbotenerOverrideSchluessel(k) || !Object.hasOwn(fu, k)) continue;
    const val = fu[k];
    if (val === false) return false; // fail-closed: false gewinnt immer über alle Aliase
    if (val === true) hatTrue = true;
  }
  return hatTrue ? true : null;
}

function ja({ durchsetzung, stufe, grund, versionId = null, tarif = null, funktionsNr = null }) {
  return {
    erlaubt: true,
    blockiert: false,
    waereBlockiert: false,
    status: 200,
    code: null,
    grund,
    durchsetzung,
    stufe,
    versionId,
    tarif,
    funktionsNr,
  };
}

function nein({ durchsetzung, stufe, code, grund, versionId = null, tarif = null, funktionsNr = null }) {
  const strikt = durchsetzung === "strikt";
  return {
    erlaubt: !strikt,
    blockiert: strikt,
    waereBlockiert: true,
    status: strikt ? 403 : 200,
    pruefStatus: 403,
    code,
    grund,
    durchsetzung,
    stufe,
    versionId,
    tarif,
    funktionsNr,
  };
}

/**
 * Erzeugt eine sichere HTTP-403-Fehlerantwort ohne interne oder fremde Daten.
 * @param {{ code: string | null, grund: string }} ergebnis
 */
export function tarifFehlerAntwort(ergebnis) {
  return {
    status: 403,
    koerper: {
      ok: false,
      code: (ergebnis && ergebnis.code) || TARIF_FEHLERCODES.NICHT_ENTHALTEN,
      fehler: (ergebnis && ergebnis.grund) || "Diese Funktion ist im aktuellen Tarif nicht enthalten.",
    },
  };
}

const BEKANNTE_SHADOW_CODES = new Set(Object.values(TARIF_FEHLERCODES));
const BEKANNTE_SHADOW_TARIFE = new Set(TARIF_RANG_VOLL);
const SHADOW_PFAD_FORM = /^\/?[a-z][a-z0-9_-]*(?:\/[a-z][a-z0-9_-]*){0,4}$/;
const SHADOW_ROLLE_FORM = /^[a-z][a-z0-9_-]{0,23}$/;
const istBekannteShadowFunktion = (nr) => typeof nr === "string"
  && (Object.hasOwn(TARIF_FUNKTIONS_SCHLUESSEL, nr)
    || SCHLUESSEL_INDEX.has(nr)
    || Object.hasOwn(FUNKTIONEN_2027_MINDESTTARIF, nr)
    || GESETZLICHE_PFLICHTFUNKTIONEN.has(nr)
    || istGesperrtePriorityFunktion(nr));

/**
 * Erzeugt ein rein PII-freies, mandantenfreies Shadow-Telemetrie-Ereignis für den
 * Modus `"protokoll"` (0 Sperren). Liefert `null`, wenn kein Shadow-Treffer vorliegt.
 * @param {any} ergebnis
 * @param {{ pfad?: string | null, rolle?: string | null }} [meta]
 */
export function tarifShadowEreignis(ergebnis, { pfad = null, rolle = null } = {}) {
  if (!ergebnis || !ergebnis.waereBlockiert || ergebnis.blockiert) return null;
  const effCode = typeof ergebnis.code === "string" && BEKANNTE_SHADOW_CODES.has(ergebnis.code)
    ? ergebnis.code
    : (ergebnis.code ? "SONSTIGER_CODE" : TARIF_FEHLERCODES.NICHT_ENTHALTEN);
  const effPfad = typeof pfad === "string" && pfad.length <= 60 && SHADOW_PFAD_FORM.test(pfad) ? pfad : null;
  const effRolle = typeof rolle === "string" && SHADOW_ROLLE_FORM.test(rolle) ? rolle : null;
  const effDurchsetzung = typeof ergebnis.durchsetzung === "string" && TARIF_DURCHSETZUNG_MODI.includes(ergebnis.durchsetzung)
    ? ergebnis.durchsetzung
    : "protokoll";
  return Object.freeze({
    ereignis: "tarif-shadow-waere-blockiert",
    funktionsNr: istBekannteShadowFunktion(ergebnis.funktionsNr) ? ergebnis.funktionsNr : null,
    code: effCode,
    stufe: typeof ergebnis.stufe === "number" && Number.isFinite(ergebnis.stufe) ? ergebnis.stufe : null,
    versionId: typeof ergebnis.versionId === "string" && /^[0-9A-Za-z._-]{1,64}$/.test(ergebnis.versionId) ? ergebnis.versionId : null,
    tarif: typeof ergebnis.tarif === "string" && BEKANNTE_SHADOW_TARIFE.has(ergebnis.tarif) ? ergebnis.tarif : null,
    durchsetzung: effDurchsetzung,
    pfad: effPfad,
    rolle: effRolle,
  });
}

/**
 * Zentrale, fail-closed Tarif- und Paketzugriffsprüfung (§ 12 D-08).
 *
 * Wachstumsschutz (14 Tage / 10 %) wird hier bewusst NICHT geprüft und führt
 * niemals zu HTTP 403.
 *
 * @param {{
 *   betrieb?: any,
 *   funktionsNr?: string,
 *   stichtag?: string,
 *   kundenOverride?: any,
 *   modus?: string,
 *   durchsetzung?: string,
 *   rolle?: string | null,
 * }} [eingabe]
 */
export function pruefeTarifZugriff({
  betrieb = null,
  funktionsNr = "",
  stichtag = paketTag(),
  kundenOverride = null,
  modus = "nutzen",
  durchsetzung = undefined,
  rolle = null,
} = {}) {
  const effDurchsetzung = modusAufloesen(durchsetzung);
  const nr = typeof funktionsNr === "string" ? funktionsNr.trim() : "";

  if (effDurchsetzung === "aus") {
    return ja({ durchsetzung: "aus", stufe: "aus", grund: "durchsetzung-aus", funktionsNr: nr || null });
  }

  /* 1. Gesetzliche Pflichtfunktionen, DSGVO/Art. 15–20, Entfernen & Betriebsrat-Governance */
  if (modus === "entfernen") {
    return ja({ durchsetzung: effDurchsetzung, stufe: 1, grund: "entfernen-erlaubt", funktionsNr: nr || null });
  }
  if (!nr || PROTOTYP_SCHLUESSEL.has(nr)) {
    return nein({
      durchsetzung: effDurchsetzung,
      stufe: 1,
      code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
      grund: "Unbekannte oder fehlende Funktionskennung.",
      funktionsNr: null,
    });
  }
  /* D-10 (fail-closed): Priority-Support bleibt bis zur Bestätigung der Leistungsfähigkeit hart gesperrt. */
  if (istGesperrtePriorityFunktion(nr)) {
    return nein({
      durchsetzung: effDurchsetzung,
      stufe: 1,
      code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
      grund: "Priority-Support ist derzeit nicht freigegeben (Gate geschlossen).",
      funktionsNr: nr,
    });
  }
  if (DSGVO_UND_PFLICHT_AUSNAHMEN.has(nr)) {
    return ja({ durchsetzung: effDurchsetzung, stufe: 1, grund: "gesetzlich-oder-dsgvo", funktionsNr: nr });
  }
  if (rolle === "betriebsrat" && BETRIEBSRAT_FREIE_FUNKTIONEN.has(nr)) {
    return ja({ durchsetzung: effDurchsetzung, stufe: 1, grund: "betriebsrat-governance", funktionsNr: nr });
  }

  /* 2. Preisversion und Tarif im Monat (nie rohes betrieb.tarif!) */
  if (!istObjekt(betrieb) || !datumGueltig(stichtag)) {
    return nein({
      durchsetzung: effDurchsetzung,
      stufe: 2,
      code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
      grund: "Tarifzugriff konnte ohne gültigen Betrieb und Stichtag nicht geprüft werden.",
      funktionsNr: nr,
    });
  }
  const monat = stichtag.slice(0, 7);
  let versionId;
  let vObj;
  let tarifId;
  try {
    versionId = preisversionImMonat(betrieb, monat);
    vObj = preisversion(versionId);
    tarifId = tarifImMonat(betrieb, monat, stichtag);
  } catch {
    return nein({
      durchsetzung: effDurchsetzung,
      stufe: 2,
      code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
      grund: "Preisversion oder Tarifstand ist ungültig.",
      funktionsNr: nr,
    });
  }
  if (typeof tarifId !== "string" || !tarifVon(vObj, tarifId)) {
    return nein({
      durchsetzung: effDurchsetzung,
      stufe: 2,
      code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
      grund: "Kein gültiger Tarif für diesen Zeitraum hinterlegt.",
      versionId,
      tarif: null,
      funktionsNr: nr,
    });
  }

  const eintragInfo = eintragAufloesen(nr);
  const vFunktionen = vObj && istObjekt(vObj.funktionen) ? vObj.funktionen : null;
  const bekanntInVersion = !!(vFunktionen && Object.hasOwn(vFunktionen, nr));
  const bekanntIn2027 = Object.hasOwn(FUNKTIONEN_2027_MINDESTTARIF, nr);

  /* 3. Zeitraumgeprüfter kundenOverride.funktionsumfang (overrideDarfSicherheitUmgehen === false) */
  const ovFlag = overrideFlagPruefen(kundenOverride, stichtag, nr, eintragInfo);
  if (ovFlag === true) {
    return ja({
      durchsetzung: effDurchsetzung,
      stufe: 3,
      grund: "kunden-override",
      versionId,
      tarif: tarifId,
      funktionsNr: nr,
    });
  }
  if (ovFlag === false) {
    return nein({
      durchsetzung: effDurchsetzung,
      stufe: 3,
      code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
      grund: "Diese Funktion ist vertraglich deaktiviert.",
      versionId,
      tarif: tarifId,
      funktionsNr: nr,
    });
  }

  /* Unbekannte Funktionen fail-closed abweisen (nach gesetzlichen Ausnahmen und gültigem Override). */
  if (!eintragInfo && !bekanntInVersion && !bekanntIn2027) {
    return nein({
      durchsetzung: effDurchsetzung,
      stufe: 2,
      code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
      grund: "Diese Funktion ist im aktuellen Tarif nicht enthalten.",
      versionId,
      tarif: tarifId,
      funktionsNr: nr,
    });
  }

  const istIntel = istIntelligenceFunktion(nr, eintragInfo);
  const istPaketPflicht = !!(eintragInfo && eintragInfo.paket);
  const zielPakete = benoetigtePaketeFuer(nr, eintragInfo);
  const paketStand = zielPakete.length
    ? passendeGebuchtePakete(betrieb, zielPakete, vObj, stichtag)
    : { aktiv: [], gekuendigt: [] };

  /* 4. Pilot: ausgewählte gebuchte, ungekündigte Pakete (!paketGekuendigtZum) & Intelligence (punktgenau auf stichtag) */
  if (pilotAmStichtag(betrieb, stichtag)) {
    if (istIntel) {
      return ja({
        durchsetzung: effDurchsetzung,
        stufe: 4,
        grund: "pilot-intelligence",
        versionId,
        tarif: tarifId,
        funktionsNr: nr,
      });
    }
    if (zielPakete.length && paketStand.aktiv.length > 0) {
      return ja({
        durchsetzung: effDurchsetzung,
        stufe: 4,
        grund: "pilot-paket",
        versionId,
        tarif: tarifId,
        funktionsNr: nr,
      });
    }
  }

  /* 5. Bestandsschutz für Altverträge (< 2026-12-21, insb. R7/R8 nie für Alt-basis sperren!) */
  const ab2027 = istVersionAb2027(versionId, vObj);
  if (!ab2027 && !istPaketPflicht && !istIntel) {
    return ja({
      durchsetzung: effDurchsetzung,
      stufe: 5,
      grund: "bestandsschutz",
      versionId,
      tarif: tarifId,
      funktionsNr: nr,
    });
  }

  /* 6. Intelligence-Abo (intelligenceImMonat) */
  if (istIntel) {
    const intelAbo = intelligenceImMonat(versionId, betrieb, monat);
    if (intelAbo) {
      return ja({
        durchsetzung: effDurchsetzung,
        stufe: 6,
        grund: "intelligence-gebucht",
        versionId,
        tarif: tarifId,
        funktionsNr: nr,
      });
    }
    return nein({
      durchsetzung: effDurchsetzung,
      stufe: 6,
      code: TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT,
      grund: "Für diese Funktion ist ein aktives Intelligence-Abo erforderlich.",
      versionId,
      tarif: tarifId,
      funktionsNr: nr,
    });
  }

  /* 7. Branchenpaket-Pflichtfunktionen & funktionErlaubtFuerBetrieb (inkl. dynamische Folgeversionen >= 2026-12-21) */
  if (istPaketPflicht) {
    if (paketStand.aktiv.length > 0) {
      return ja({
        durchsetzung: effDurchsetzung,
        stufe: 7,
        grund: "paket-gebucht",
        versionId,
        tarif: tarifId,
        funktionsNr: nr,
      });
    }
    if (paketStand.gekuendigt.length > 0) {
      return nein({
        durchsetzung: effDurchsetzung,
        stufe: 7,
        code: TARIF_FEHLERCODES.PAKET_GEKUENDIGT,
        grund: "Das zugehörige Branchenpaket ist zum gewählten Stichtag gekündigt.",
        versionId,
        tarif: tarifId,
        funktionsNr: nr,
      });
    }
    return nein({
      durchsetzung: effDurchsetzung,
      stufe: 7,
      code: TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT,
      grund: "Für diese Funktion ist ein passendes Branchenpaket erforderlich.",
      versionId,
      tarif: tarifId,
      funktionsNr: nr,
    });
  }

  const aktivePaketeFuerCheck = Array.isArray(betrieb.pakete)
    ? betrieb.pakete.filter((pid) => typeof pid === "string"
      && !PROTOTYP_SCHLUESSEL.has(pid)
      && !paketIstGekuendigt(betrieb, pid, vObj, stichtag))
    : [];
  const effBetrieb = { ...betrieb, tarif: tarifId, pakete: aktivePaketeFuerCheck };
  const pruefKandidaten = [...new Set([nr, ...(eintragInfo ? [eintragInfo.nr, ...eintragInfo.aliase] : [])])];
  /* Explizite Einträge in vFunktionen (für irgendeinen Alias/Kandidaten) haben stets Vorrang — kein Alias-Aushebeln! */
  const explizitInVersion = !!(vFunktionen && pruefKandidaten.some((k) => Object.hasOwn(vFunktionen, k)));
  for (const k of pruefKandidaten) {
    if (explizitInVersion && !(vFunktionen && Object.hasOwn(vFunktionen, k))) continue;
    if (funktionErlaubtFuerBetrieb(versionId, effBetrieb, k, { stichtag })) {
      return ja({
        durchsetzung: effDurchsetzung,
        stufe: 7,
        grund: "funktion-erlaubt",
        versionId,
        tarif: tarifId,
        funktionsNr: nr,
      });
    }
  }

  /* Aktives Paket nach Alias-/Enthält-Auflösung (z. B. klinik enthält pflege, pflegeeinrichtungen ↔ pflege) */
  if (zielPakete.length && paketStand.aktiv.length > 0) {
    return ja({
      durchsetzung: effDurchsetzung,
      stufe: 7,
      grund: "paket-benoetigte-funktion",
      versionId,
      tarif: tarifId,
      funktionsNr: nr,
    });
  }

  /* Dynamische Folgeversionen >= 2026-12-21 über FUNKTIONEN_2027_MINDESTTARIF & TARIF_FUNKTIONS_SCHLUESSEL. */
  const istRang = TARIF_RANG_VOLL.indexOf(tarifId);
  if (ab2027 && istRang >= 0 && !explizitInVersion) {
    for (const k of pruefKandidaten) {
      if (Object.hasOwn(FUNKTIONEN_2027_MINDESTTARIF, k)) {
        const sollRang = TARIF_RANG_VOLL.indexOf(FUNKTIONEN_2027_MINDESTTARIF[k]);
        if (sollRang >= 0 && istRang >= sollRang) {
          return ja({
            durchsetzung: effDurchsetzung,
            stufe: 7,
            grund: "tarif-2027-folgeversion",
            versionId,
            tarif: tarifId,
            funktionsNr: nr,
          });
        }
      }
    }
    if (eintragInfo && TARIF_RANG_VOLL.includes(eintragInfo.mindesttarif)) {
      const sollRang = TARIF_RANG_VOLL.indexOf(eintragInfo.mindesttarif);
      if (sollRang >= 0 && istRang >= sollRang) {
        return ja({
          durchsetzung: effDurchsetzung,
          stufe: 7,
          grund: "tarif-inklusive",
          versionId,
          tarif: tarifId,
          funktionsNr: nr,
        });
      }
    }
  }

  if (zielPakete.length && paketStand.gekuendigt.length > 0) {
    return nein({
      durchsetzung: effDurchsetzung,
      stufe: 7,
      code: TARIF_FEHLERCODES.PAKET_GEKUENDIGT,
      grund: "Das zugehörige Branchenpaket ist zum gewählten Stichtag gekündigt.",
      versionId,
      tarif: tarifId,
      funktionsNr: nr,
    });
  }

  return nein({
    durchsetzung: effDurchsetzung,
    stufe: 7,
    code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
    grund: "Diese Funktion ist im aktuellen Tarif nicht enthalten.",
    versionId,
    tarif: tarifId,
    funktionsNr: nr,
  });
}
