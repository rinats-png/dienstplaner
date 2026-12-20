/* ==========================================================================
   AUSFALLKETTE — Reiner Fachkern (P0-C, §§ 6.1–6.9)

   Vollautomatische, nachvollziehbare, faire und datenschutzsichere
   Ausfall- und Nachbesetzungskette. Rein: keine Ablage, kein Versand,
   keine Timer. Persistenz, atomare Claims und restart-fester Takt liegen
   in server/lib/ausfallkette-takt.mjs.

   Grundsätze:
   - Strenges Opt-in für Bestandskunden: Master-Schalter AUSFALLKETTE_AN = false
     UND Betriebsschalter m.einstellungen.ausfallkette.an === true mit gültiger
     freigabeRef. Ohne beide geschieht nichts (fail-closed).
   - Genau 13 Zustände mit expliziter Übergangstabelle (ERLAUBTE_UEBERGAENGE).
   - Keine Abwertung nach Krankheit, Abwesenheitsart oder früheren Ablehnungen (§ 6.3).
   - Datenschutz (§ 6.4): Push/E-Mail tragen ausschließlich den neutralen Hinweis
     aus zustellregeln.mjs; In-App nennt weder Name/ID der ausgefallenen Person
     noch Abwesenheitsgrund, „krank“, Ranglistenposition oder Kandidatenzahl.
   - Autorisierter System-Akteur (§ 6.9): `system:ausfallkette` + freigabeRef —
     niemals Wiederverwendung einer persönlichen Benutzersitzung.
   ========================================================================== */

import { besetzung, personTag } from "./engine/plan.mjs";
import { ersatzKandidaten, KANDIDATEN_MAX } from "./engine/ersatzfakten.mjs";
import { folgeHinderung } from "./engine/einsatz.mjs";
import { neuesVorgabenBudget } from "./vorgabenwirkung.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { offenePersonenAm } from "./klaerung.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { hinweis } from "./zustellregeln.mjs";
import { addDays } from "./regelwerk.mjs";
import { nachtraegeAmRand } from "./berichtigung-rand.mjs";
import { zeitpunktAusWanduhr } from "./betriebszeit.mjs";

/** Master-Schalter (dunkel bis zur Betreiberfreigabe; per Env `AUSFALLKETTE_AN=true` oder Prüfungs-Parameter `an` steuerbar). */
export const AUSFALLKETTE_AN = process.env.AUSFALLKETTE_AN === "true";

/** Fester Dienstbezeichner des eng begrenzten System-Akteurs (§ 6.9). */
export const SYSTEM_AKTEUR_DIENST = "ausfallkette";
export const SYSTEM_AKTEUR_VON = "system:ausfallkette";

/** Exakt 13 Zustände der persistenten Ausfallkette (§ 6.8). */
export const AUSFALLKETTE_ZUSTAENDE = Object.freeze({
  ERKANNT: "ERKANNT",
  KANDIDATEN_GEPRUEFT: "KANDIDATEN_GEPRUEFT",
  ANFRAGE_AUSSTEHEND: "ANFRAGE_AUSSTEHEND",
  WARTET_ANTWORT: "WARTET_ANTWORT",
  WEITERLEITUNG: "WEITERLEITUNG",
  ZUSAGE_NACHPRUEFUNG: "ZUSAGE_NACHPRUEFUNG",
  BESETZT: "BESETZT",
  ESKALIERT: "ESKALIERT",
  PAUSIERT: "PAUSIERT",
  UEBERNOMMEN: "UEBERNOMMEN",
  GELOEST_EXTERN: "GELOEST_EXTERN",
  ABGEBROCHEN: "ABGEBROCHEN",
  KONFLIKT_MANUELL: "KONFLIKT_MANUELL",
});

const Z = AUSFALLKETTE_ZUSTAENDE;

export const ENDZUSTAENDE = Object.freeze(new Set([
  Z.BESETZT,
  Z.UEBERNOMMEN,
  Z.GELOEST_EXTERN,
  Z.ABGEBROCHEN,
]));

/** Strenge Übergangstabelle: jeder nicht gelistete Übergang schlägt fail-closed fehl. */
export const ERLAUBTE_UEBERGAENGE = Object.freeze({
  [Z.ERKANNT]: Object.freeze([Z.KANDIDATEN_GEPRUEFT, Z.GELOEST_EXTERN, Z.ABGEBROCHEN]),
  [Z.KANDIDATEN_GEPRUEFT]: Object.freeze([Z.ANFRAGE_AUSSTEHEND, Z.ESKALIERT, Z.PAUSIERT, Z.GELOEST_EXTERN, Z.ABGEBROCHEN]),
  [Z.ANFRAGE_AUSSTEHEND]: Object.freeze([Z.WARTET_ANTWORT, Z.WEITERLEITUNG, Z.ESKALIERT, Z.PAUSIERT, Z.GELOEST_EXTERN, Z.ABGEBROCHEN]),
  [Z.WARTET_ANTWORT]: Object.freeze([
    Z.ZUSAGE_NACHPRUEFUNG, Z.WEITERLEITUNG, Z.GELOEST_EXTERN, Z.PAUSIERT, Z.UEBERNOMMEN, Z.ABGEBROCHEN, Z.ESKALIERT, Z.KONFLIKT_MANUELL,
  ]),
  [Z.WEITERLEITUNG]: Object.freeze([Z.ANFRAGE_AUSSTEHEND, Z.ESKALIERT, Z.GELOEST_EXTERN, Z.PAUSIERT, Z.ABGEBROCHEN]),
  [Z.ZUSAGE_NACHPRUEFUNG]: Object.freeze([Z.BESETZT, Z.KONFLIKT_MANUELL, Z.WEITERLEITUNG, Z.ESKALIERT, Z.GELOEST_EXTERN]),
  [Z.KONFLIKT_MANUELL]: Object.freeze([Z.UEBERNOMMEN, Z.WEITERLEITUNG, Z.ESKALIERT, Z.GELOEST_EXTERN, Z.ABGEBROCHEN]),
  [Z.ESKALIERT]: Object.freeze([Z.ANFRAGE_AUSSTEHEND, Z.UEBERNOMMEN, Z.GELOEST_EXTERN, Z.ABGEBROCHEN, Z.PAUSIERT]),
  [Z.PAUSIERT]: Object.freeze([Z.KANDIDATEN_GEPRUEFT, Z.WARTET_ANTWORT, Z.UEBERNOMMEN, Z.ABGEBROCHEN, Z.GELOEST_EXTERN]),
  [Z.BESETZT]: Object.freeze([]),
  [Z.UEBERNOMMEN]: Object.freeze([]),
  [Z.GELOEST_EXTERN]: Object.freeze([]),
  [Z.ABGEBROCHEN]: Object.freeze([]),
});

/** Dringlichkeitsstufen mit konfigurierbaren Antwortfristen (§ 6.6). */
export const DRINGLICHKEIT_VORGABEN = Object.freeze({
  normal: Object.freeze({ fristMin: 240, dringendPush: false, minRestVorBeginnMin: 120 }),
  dringend: Object.freeze({ fristMin: 60, dringendPush: true, minRestVorBeginnMin: 45 }),
  kritisch: Object.freeze({ fristMin: 15, dringendPush: true, minRestVorBeginnMin: 10 }),
});

/** Erlaubte Auslöser nach § 6.1. */
export const AUSLOESER_ARTEN = Object.freeze([
  "krankmeldung_endgueltig",
  "abwesenheit",
  "planaenderung",
  "bedarfserhoehung",
  "austritt_oder_quali",
]);

/** Steueraktionen für Planung/Leitung (§ 6.8). */
export const STEUER_AKTIONEN = Object.freeze([
  "pause",
  "fortsetzen",
  "uebernehmen",
  "abbrechen",
  "notfall_oeffnen",
]);

const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const gleich = (a, b) => String(a) === String(b);

/** Prüft, ob die Ausfallkette für den Betrieb explizit freigeschaltet ist (Opt-in für Bestandskunden). */
export function ausfallketteKonfig(m) {
  const k = istObj(m) && istObj(m.einstellungen) && istObj(m.einstellungen.ausfallkette)
    ? m.einstellungen.ausfallkette
    : null;
  const aktiv = !!k && k.an === true && typeof k.freigabeRef === "string" && k.freigabeRef.trim().length > 0;
  return {
    an: aktiv,
    freigabeRef: aktiv ? k.freigabeRef.trim() : null,
    notfallParallel: !!k && k.notfallParallel === true,
    notfallParallelMax: k && Number.isInteger(k.notfallParallelMax) && k.notfallParallelMax >= 2 && k.notfallParallelMax <= 10
      ? k.notfallParallelMax
      : 3,
    fristenMin: {
      normal: k && Number.isFinite(k.fristNormalMin) && k.fristNormalMin >= 5 ? k.fristNormalMin : DRINGLICHKEIT_VORGABEN.normal.fristMin,
      dringend: k && Number.isFinite(k.fristDringendMin) && k.fristDringendMin >= 5 ? k.fristDringendMin : DRINGLICHKEIT_VORGABEN.dringend.fristMin,
      kritisch: k && Number.isFinite(k.fristKritischMin) && k.fristKritischMin >= 5 ? k.fristKritischMin : DRINGLICHKEIT_VORGABEN.kritisch.fristMin,
    },
  };
}

/** Strenger Gate-Check (Master-Schalter + explizites Betriebs-Opt-in mit freigabeRef). */
export const istAusfallketteAktiv = (m, masterAn = AUSFALLKETTE_AN) =>
  masterAn === true && ausfallketteKonfig(m).an === true;

/** Eng begrenzter System-Akteur (§ 6.9) — niemals eine persönliche Benutzersitzung. */
export function systemAkteurFuer(raum, mandantId, freigabeRef) {
  if (!raum || !mandantId || typeof freigabeRef !== "string" || !freigabeRef.trim()) {
    throw new Error("System-Akteur erfordert raum, mandantId und freigabeRef (fail-closed).");
  }
  return Object.freeze({
    typ: "system",
    dienst: SYSTEM_AKTEUR_DIENST,
    von: SYSTEM_AKTEUR_VON,
    bestand: String(raum),
    mandantId: String(mandantId),
    freigabeRef: freigabeRef.trim(),
  });
}

/**
 * Führt einen Zustandsübergang fail-closed über ERLAUBTE_UEBERGAENGE aus.
 * @param {any} kette
 * @param {string} ziel
 * @param {{ jetzt?: Date | string | number, grund?: string | null, durch?: string, extra?: Record<string, any> }} [opt]
 */
export function zustandWechseln(kette, ziel, { jetzt, grund = null, durch = SYSTEM_AKTEUR_VON, extra = {} } = {}) {
  if (!kette || !Object.prototype.hasOwnProperty.call(ERLAUBTE_UEBERGAENGE, kette.status)) {
    throw new Error(`Unbekannter Ausgangszustand: ${kette && kette.status}`);
  }
  const erlaubt = ERLAUBTE_UEBERGAENGE[kette.status];
  if (!erlaubt.includes(ziel)) {
    throw new Error(`Unerlaubter Zustandsübergang: ${kette.status} -> ${ziel}`);
  }
  const zeit = (jetzt instanceof Date ? jetzt : new Date(jetzt || Date.now())).toISOString();
  const eintrag = { von: kette.status, nach: ziel, zeit, durch: String(durch), ...(grund ? { grund: String(grund) } : {}) };
  return {
    ...kette,
    ...extra,
    status: ziel,
    version: (Number.isInteger(kette.version) ? kette.version : 0) + 1,
    aktualisiertAm: zeit,
    verlauf: [...(Array.isArray(kette.verlauf) ? kette.verlauf : []), eintrag],
  };
}

/** Kanonischer Deduplizierungsschlüssel je offener Unterbesetzung. */
export const lueckeSchluessel = (datum, dienstId, einheitId = "ALLE") =>
  `${datum}|${dienstId}|${einheitId || "ALLE"}`;

function dienstBeginnMs(datum, da) {
  const start = da && typeof da.start === "string" && /^\d{2}:\d{2}$/.test(da.start) ? da.start : "06:00";
  const [hh, mm] = start.split(":").map(Number);
  try {
    return zeitpunktAusWanduhr(datum, hh * 60 + mm);
  } catch {
    return NaN;
  }
}

/**
 * Bestimmt die Dringlichkeit aus dem Vorlauf bis Dienstbeginn (§ 6.6, DST-sicher über Europe/Berlin).
 * @param {string} datum JJJJ-MM-TT
 * @param {any} da Dienstart ({ start })
 * @param {Date} jetzt
 */
export function bestimmeDringlichkeit(datum, da, jetzt) {
  const beginnMs = dienstBeginnMs(datum, da);
  const vorlaufStd = Number.isFinite(beginnMs) ? (beginnMs - jetzt.getTime()) / 3600_000 : 72;
  if (vorlaufStd < 12) return "kritisch";
  if (vorlaufStd <= 48) return "dringend";
  return "normal";
}

/** Berechnet die Antwortfrist (`fristBis` ISO) unter Berücksichtigung des Dienstbeginns (DST-sicher). */
export function berechneFristBis(datum, da, dringlichkeit, konfig, jetzt) {
  const vorgabe = DRINGLICHKEIT_VORGABEN[dringlichkeit] || DRINGLICHKEIT_VORGABEN.normal;
  const fristMin = (konfig && konfig.fristenMin && konfig.fristenMin[dringlichkeit]) || vorgabe.fristMin;
  const roh = jetzt.getTime() + fristMin * 60_000;
  const beginnMs = dienstBeginnMs(datum, da);
  if (Number.isFinite(beginnMs)) {
    const deckel = beginnMs - vorgabe.minRestVorBeginnMin * 60_000;
    if (deckel > jetzt.getTime() + 60_000) return new Date(Math.min(roh, deckel)).toISOString();
  }
  return new Date(roh).toISOString();
}

/** Bestimmt die Rundengröße (§ 6.6): sequenziell (1) als Vorgabe; parallel nur bei explizitem Betriebsschalter. */
export function waehleRundenGroesse(kette, konfig) {
  if (kette.modus === "notfall_parallel" && konfig && konfig.notfallParallel) {
    return konfig.notfallParallelMax;
  }
  return 1;
}

/**
 * Erkennt alle aktuellen Unterbesetzungen im Plan (§ 6.1).
 * Ignoriert vergangene Tage, abgeschlossene Monate und unbestätigte/offene Krankmeldungen (RB-2/RB-5 fail-closed).
 * @param {any} m
 * @param {{ heute?: string, tage?: number, ausloeser?: string }} [opt]
 */
export function erkenneUnterbesetzungen(m, { heute, tage = 14, ausloeser = "planaenderung" } = {}) {
  if (!istObj(m) || !heute) return [];
  const funde = [];
  for (let i = 0; i < tage; i++) {
    const d = addDays(heute, i);
    const ym = d.slice(0, 7);
    if (monatAbgeschlossen(m, ym)) continue;
    const bes = besetzung(m, d);
    for (const [dienstId, b] of Object.entries(bes)) {
      if (b && !b.bedarfOffen && Number.isFinite(b.soll) && b.soll > 0 && b.diff < 0) {
        funde.push({
          datum: d,
          dienstId,
          einheitId: "ALLE",
          soll: b.soll,
          ist: b.ist,
          fehlt: Math.abs(b.diff),
          ausloeser,
          schluessel: lueckeSchluessel(d, dienstId, "ALLE"),
        });
      }
    }
  }
  return funde;
}

/**
 * Berechnet die faire, deterministische Rangfolge aller direkt geeigneten Kandidaten (§ 6.2 & § 6.3).
 * - Nur `direkt` aus ersatzKandidaten (harte Regeln + DST-korrekte Ruhezeit).
 * - Nicht-Domino-Pflichtprüfung via folgeHinderung (server/lib/engine/einsatz.mjs).
 * - Kein Kandidat mit eigenem Dienst an diesem Tag (verhindert Ketten-Lücken).
 * - Kein offener Krankmeldungsfall (offenePersonenAm, RB-5).
 * - Keine Abwertung wegen Krankheit, Abwesenheitsart oder früherer Ablehnungen!
 * - Deterministischer Tie-Break: FIFO (längste Zeit ohne Anfrage) -> personId aufsteigend.
 * @param {any} m
 * @param {string} datum
 * @param {string} dienstId
 * @param {{ heute?: string, ausfallPersonId?: any, geblocktePersonen?: Set<any>, letzteAnfrageJePerson?: Map<any, any>, vorgabenBudget?: any }} [opt]
 */
export function berechneKandidatenRangliste(m, datum, dienstId, {
  heute,
  ausfallPersonId = null,
  geblocktePersonen = new Set(),
  letzteAnfrageJePerson = new Map(),
  vorgabenBudget = null,
} = {}) {
  const da = (Array.isArray(m && m.dienstarten) ? m.dienstarten : []).find((x) => gleich(x.id, dienstId));
  if (!da) return [];
  const offene = new Set(offenePersonenAm(m, datum).map(String));
  const geblockt = new Set([...geblocktePersonen].map(String));
  if (ausfallPersonId !== null && ausfallPersonId !== undefined) geblockt.add(String(ausfallPersonId));

  const budget = vorgabenBudget || neuesVorgabenBudget();
  const ek = ersatzKandidaten(m, datum, String(dienstId), { vorgabenBudget: budget, nachtraege: nachtraegeAmRand() });
  const personenMap = new Map((Array.isArray(m.personen) ? m.personen : []).filter(istObj).map((p) => [String(p.id), p]));

  const geeignet = [];
  for (const k of ek.direkt.slice(0, KANDIDATEN_MAX)) {
    const pid = String(k.personId);
    if (offene.has(pid) || geblockt.has(pid)) continue;
    const p = personenMap.get(pid);
    if (!p || !aktivePerson(m, pid, heute)) continue;
    // Kein eigener Dienstverlust (verhindert Domino-Lücken).
    let eigenerDienst = null;
    try { eigenerDienst = personTag(m, p, datum).dienstId || null; } catch { continue; }
    if (eigenerDienst) continue;
    // Harte Nicht-Domino-Folgeprüfung (Folgetage, Nachtfolge, freie Sonntage, Ersatzruhe § 11 ArbZG).
    if (folgeHinderung(m, p, datum, da)) continue;

    const letzte = letzteAnfrageJePerson.has(pid) ? String(letzteAnfrageJePerson.get(pid) || "") : "";
    geeignet.push({
      personId: pid,
      punkte: k.punkte,
      letzteAnfrageAm: letzte || null,
    });
  }

  // Faire, deterministische Sortierung ohne Array-Order-Bias und ohne Krankheits-/Ablehnungs-Abwertung:
  // 1. Punkte absteigend (Qualifikation, Stundenkonto, bisherige Einsprünge, Springerpool, Dienstphase)
  // 2. Längste Zeit ohne Anfrage zuerst (null = noch nie angefragt -> bevorzugt)
  // 3. Stabile Personenkennung aufsteigend
  geeignet.sort((a, b) => {
    if (b.punkte !== a.punkte) return b.punkte - a.punkte;
    const la = a.letzteAnfrageAm || "";
    const lb = b.letzteAnfrageAm || "";
    if (la !== lb) return la < lb ? -1 : 1;
    return a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0;
  });
  return geeignet;
}

/**
 * Erzeugt die datenschutzsichere In-App-Mitteilung + externen Push-Hinweis (§ 6.4).
 * Weder Name/ID der ausgefallenen Person noch Grund/„krank“, Rangliste oder andere Kandidaten.
 */
export function baueNeutraleAnfrageMitteilung({ kette, personId, da, fristBis, anfrageId }) {
  const dienstName = da && typeof da.name === "string" ? da.name : kette.dienstId;
  const zeit = da && da.start && da.ende ? ` (${da.start}–${da.ende})` : "";
  const datumDe = `${kette.datum.slice(8, 10)}.${kette.datum.slice(5, 7)}.${kette.datum.slice(0, 4)}`;
  const fristKurz = fristBis ? ` · Antwort bitte bis ${fristBis.slice(11, 16)} UTC` : "";
  const id = `n-ausfall-${anfrageId}`;
  const nachricht = servermitteilung({
    id,
    personId: String(personId),
    art: "einspringen",
    titel: `Einsatzanfrage für ${datumDe}`,
    text: `${dienstName}${zeit}${fristKurz} — bitte in „Meine Schichten“ zusagen oder absagen.`,
    ziel: "meine",
    quelle: { art: "ausfallkette", ketteId: kette.id, anfrageId },
  });
  // Nach außen (Web Push / Mail) ausschließlich den neutralen Hinweis aus zustellregeln.mjs (§ 6.4).
  const push = {
    ...hinweis(nachricht),
    ziel: "meine",
    topic: `ausfall-${kette.id}-${kette.runden.length + 1}`,
    dringend: kette.dringlichkeit !== "normal",
  };
  return { nachricht, push };
}

/** Berechnet strukturierte Eskalationsalternativen (nur Vorschläge, 0 automatische Änderung, § 6.7). */
export function berechneEskalationsAlternativen(m, datum, dienstId, opt = {}) {
  const budget = opt.vorgabenBudget || neuesVorgabenBudget();
  const ek = ersatzKandidaten(m, datum, String(dienstId), { vorgabenBudget: budget, nachtraege: nachtraegeAmRand() });
  return {
    nearMiss: ek.nahe.map((n) => ({
      personId: n.personId,
      hinderung: n.hinderung,
      spielraumMin: n.spielraumMin,
    })),
    optionen: ["tauschkette_pruefen", "offene_schicht_ausschreiben", "unterschreitung_dokumentieren"],
  };
}

/** Legt eine neue Ausfallkette im Zustand ERKANNT an. */
export function ketteAnlegen({ id, raum, mandantId, datum, dienstId, einheitId = "ALLE", soll, fehlt, ausloeser, dringlichkeit, freigabeRef, jetzt, ausfallPersonId = null }) {
  const zeit = (jetzt instanceof Date ? jetzt : new Date(jetzt || Date.now())).toISOString();
  return {
    id: String(id),
    raum: String(raum),
    mandantId: String(mandantId),
    schluessel: lueckeSchluessel(datum, dienstId, einheitId),
    datum,
    dienstId: String(dienstId),
    einheitId: String(einheitId || "ALLE"),
    soll: Number(soll) || 0,
    fehlt: Math.max(1, Number(fehlt) || 1),
    ausloeser: AUSLOESER_ARTEN.includes(ausloeser) ? ausloeser : "planaenderung",
    // Interner Ausschlussvermerk; wird niemals an Beschäftigte/Push/E-Mail ausgegeben.
    ausfallPersonId: ausfallPersonId ? String(ausfallPersonId) : null,
    dringlichkeit: DRINGLICHKEIT_VORGABEN[dringlichkeit] ? dringlichkeit : "normal",
    modus: "sequenziell",
    status: Z.ERKANNT,
    version: 1,
    rangliste: [],
    cursor: 0,
    runden: [],
    offeneAnfragen: [],
    eskalation: null,
    freigabeRef: String(freigabeRef),
    erstelltAm: zeit,
    aktualisiertAm: zeit,
    verlauf: [{ von: null, nach: Z.ERKANNT, zeit, durch: SYSTEM_AKTEUR_VON, grund: ausloeser }],
  };
}

/**
 * Wendet einen autorisierten Steuerbefehl (Planung/Leitung) rein auf die Kette an (§ 6.8).
 * @param {any} kette
 * @param {string} aktion
 * @param {{ durch?: any, jetzt?: Date | string | number, konfig?: any }} [opt]
 */
export function ketteSteuern(kette, aktion, { durch, jetzt, konfig } = {}) {
  if (!STEUER_AKTIONEN.includes(aktion)) {
    throw new Error(`Unbekannte Steueraktion: ${aktion}`);
  }
  if (ENDZUSTAENDE.has(kette.status)) {
    throw new Error(`Kette ist bereits im Endzustand ${kette.status}`);
  }
  if (aktion === "pause") {
    return zustandWechseln(kette, Z.PAUSIERT, { jetzt, durch, grund: "pause", extra: { pausiertVon: kette.status } });
  }
  if (aktion === "fortsetzen") {
    if (kette.status !== Z.PAUSIERT) throw new Error("Nur eine pausierte Kette kann fortgesetzt werden.");
    const ziel = kette.pausiertVon === Z.WARTET_ANTWORT ? Z.WARTET_ANTWORT : Z.KANDIDATEN_GEPRUEFT;
    return zustandWechseln(kette, ziel, { jetzt, durch, grund: "fortsetzen", extra: { pausiertVon: null } });
  }
  if (aktion === "uebernehmen") {
    return zustandWechseln(kette, Z.UEBERNOMMEN, { jetzt, durch, grund: "uebernehmen", extra: { uebernommenVon: String(durch) } });
  }
  if (aktion === "abbrechen") {
    return zustandWechseln(kette, Z.ABGEBROCHEN, { jetzt, durch, grund: "abbrechen" });
  }
  if (aktion === "notfall_oeffnen") {
    if (!konfig || !konfig.notfallParallel) {
      throw new Error("Notfall-Parallelausschreibung ist im Betrieb nicht explizit aktiviert.");
    }
    const ziel = kette.status === Z.ESKALIERT ? Z.ANFRAGE_AUSSTEHEND : kette.status;
    if (ziel === kette.status) {
      return {
        ...kette,
        modus: "notfall_parallel",
        version: kette.version + 1,
        aktualisiertAm: (jetzt instanceof Date ? jetzt : new Date(jetzt || Date.now())).toISOString(),
      };
    }
    return zustandWechseln(kette, ziel, { jetzt, durch, grund: "notfall_parallel", extra: { modus: "notfall_parallel" } });
  }
  return kette;
}
