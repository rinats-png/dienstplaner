/* ==========================================================================
   AUSFALLKETTE — Reiner Fachkern (P0-C, §§ 6.1–6.9)

   Vollautomatische, nachvollziehbare, faire und datenschutzsichere
   Ausfall- und Nachbesetzungskette. Rein: keine Ablage, kein Versand,
   keine Timer. Persistenz, atomare Claims und restart-fester Takt liegen
   in server/lib/ausfallkette-takt.mjs.

   Grundsätze:
   - Strenges Opt-in für Bestandskunden: Master-Schalter CENTRIC_AUSFALLKETTE_AN = false
     (Alt-Fallback AUSFALLKETTE_AN nur bei ungesetztem CENTRIC_AUSFALLKETTE_AN)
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
import { ersatzKandidaten, ERSATZ_DIREKT_POOL_INTERN, KANDIDATEN_MAX } from "./engine/ersatzfakten.mjs";

/** Sicherheitsdeckel für aufwendige Nicht-Domino-Folgeprüfungen je Ranglisten-Berechnung (5.000-MA-Schutz). */
const FOLGE_PRUEF_MAX = 100;
/** Obergrenze neu zu startender Ketten pro einzelner Speicheraktion (Schutz vor Ketten-Flut, L3). */
export const MAX_KETTEN_PRO_SPEICHERN = 25;
/** Obergrenze gleichzeitig nicht-terminaler Ausfallketten je Betrieb (L3). */
export const MAX_OFFENE_KETTEN_MANDANT = 100;
import { folgeHinderung } from "./engine/einsatz.mjs";
import { neuesVorgabenBudget } from "./vorgabenwirkung.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { offenePersonenAm } from "./klaerung.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { hinweis } from "./zustellregeln.mjs";
import { addDays } from "./regelwerk.mjs";
import { nachtraegeAmRand } from "./berichtigung-rand.mjs";
import { betriebstag, wanduhr, zeitpunktAusWanduhr } from "./betriebszeit.mjs";
import { einheitAm } from "./fachpruefung.mjs";
import { tagGueltig } from "./paketstand.mjs";

/**
 * Liest den Master-Schalter der Ausfallkette fail-closed (Vorgabe: false).
 * Primär gilt `CENTRIC_AUSFALLKETTE_AN` (nur genau `"true"` schaltet ein).
 * Abwärtskompatibler Fallback auf `AUSFALLKETTE_AN` greift nur, wenn
 * `CENTRIC_AUSFALLKETTE_AN` nicht gesetzt ist (`undefined`).
 */
export function ausfallketteMasterAn(env = process.env) {
  const quelle = env && typeof env === "object" ? env : {};
  if (quelle.CENTRIC_AUSFALLKETTE_AN !== undefined) {
    return quelle.CENTRIC_AUSFALLKETTE_AN === "true";
  }
  return quelle.AUSFALLKETTE_AN === "true";
}

/**
 * Liest den Prüftakt des Ausfallkette-Workers in Millisekunden.
 * Wirkt nur im QA-Modus (`CENTRIC_QA_MODUS=1`, geklemmt auf 200..30000 ms, Vorgabe 500 ms),
 * sonst fest 30000 ms. Primär `CENTRIC_AUSFALLKETTE_TAKT_MS`, Alt-Fallback `AUSFALLKETTE_TAKT_MS`
 * nur bei ungesetztem `CENTRIC_AUSFALLKETTE_TAKT_MS` (`undefined`).
 */
export function ausfallketteTaktMs(env = process.env) {
  const quelle = env && typeof env === "object" ? env : {};
  if (quelle.CENTRIC_QA_MODUS !== "1") return 30_000;
  const roh = quelle.CENTRIC_AUSFALLKETTE_TAKT_MS !== undefined
    ? quelle.CENTRIC_AUSFALLKETTE_TAKT_MS
    : quelle.AUSFALLKETTE_TAKT_MS;
  return Math.max(200, Math.min(30_000, Number(roh) || 500));
}

/** Master-Schalter (dunkel bis zur Betreiberfreigabe; per Env `CENTRIC_AUSFALLKETTE_AN=true`, Alt-Fallback `AUSFALLKETTE_AN=true`, oder Prüfungs-Parameter `an` steuerbar). */
export const AUSFALLKETTE_AN = ausfallketteMasterAn(process.env);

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
  [Z.ZUSAGE_NACHPRUEFUNG]: Object.freeze([Z.WARTET_ANTWORT, Z.BESETZT, Z.KONFLIKT_MANUELL, Z.WEITERLEITUNG, Z.ESKALIERT, Z.GELOEST_EXTERN]),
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

const ZUSTELLPRUEFUNG_AM_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})?)?$/;
/** Prüft, ob `zustellpruefungAm` ein echter Kalendertag (JJJJ-MM-TT) oder gültiger ISO-Zeitstempel ist. */
export const istZustellpruefungAmGueltig = (v) => typeof v === "string" && v.length <= 40
  && ZUSTELLPRUEFUNG_AM_RE.test(v.trim()) && tagGueltig(v.trim().slice(0, 10))
  && Number.isFinite(Date.parse(v.trim()));

const FRIST_MIN_UNTER = 5;
const FRIST_MIN_OBER = 10080;
const gueltigeFristMin = (wert, vorgabe) => (Number.isFinite(wert) && wert >= FRIST_MIN_UNTER && wert <= FRIST_MIN_OBER ? wert : vorgabe);
const hatDringlichkeit = (wert) => typeof wert === "string" && Object.prototype.hasOwnProperty.call(DRINGLICHKEIT_VORGABEN, wert);

/** Prüft, ob die Ausfallkette für den Betrieb explizit freigeschaltet ist (Opt-in für Bestandskunden, fail-closed inkl. Zustellprüfung). */
export function ausfallketteKonfig(m) {
  const k = istObj(m) && istObj(m.einstellungen) && istObj(m.einstellungen.ausfallkette)
    ? m.einstellungen.ausfallkette
    : null;
  const zustellpruefungOk = !!k && k.zustellpruefungOk === true;
  const zustellpruefungAm = k && istZustellpruefungAmGueltig(k.zustellpruefungAm)
    ? k.zustellpruefungAm.trim()
    : null;
  const zustellpruefungRef = k && typeof k.zustellpruefungRef === "string" && k.zustellpruefungRef.trim()
    ? k.zustellpruefungRef.trim()
    : null;
  const zustellpruefungVollstaendig = zustellpruefungOk && !!zustellpruefungAm && !!zustellpruefungRef;
  const aktiv = !!k && k.an === true && zustellpruefungVollstaendig
    && typeof k.freigabeRef === "string" && k.freigabeRef.trim().length > 0;
  return {
    an: aktiv,
    freigabeRef: aktiv ? k.freigabeRef.trim() : null,
    zustellpruefungOk,
    zustellpruefungAm,
    zustellpruefungRef,
    notfallParallel: !!k && k.notfallParallel === true,
    notfallParallelMax: k && Number.isInteger(k.notfallParallelMax) && k.notfallParallelMax >= 2 && k.notfallParallelMax <= 10
      ? k.notfallParallelMax
      : 3,
    fristenMin: {
      normal: gueltigeFristMin(k && k.fristNormalMin, DRINGLICHKEIT_VORGABEN.normal.fristMin),
      dringend: gueltigeFristMin(k && k.fristDringendMin, DRINGLICHKEIT_VORGABEN.dringend.fristMin),
      kritisch: gueltigeFristMin(k && k.fristKritischMin, DRINGLICHKEIT_VORGABEN.kritisch.fristMin),
    },
  };
}

/**
 * Filtert `einstellungen.ausfallkette` datenschutzsicher für Beschäftigte, Betriebsrat und Schichtverantwortung:
 * - `mitarbeiter` und `betriebsrat`: entfernt `ausfallkette` vollständig (nie `freigabeRef`, `geaendertVon`, Zustellprüfungs-Metadaten).
 * - `subplaner`: belässt nur `{ an, notfallParallel }` für die Leitstand-Anzeige (ohne `freigabeRef`/`geaendertVon`).
 */
export function ausfallketteSicht(e, rolle) {
  if (!istObj(e) || !Object.prototype.hasOwnProperty.call(e, "ausfallkette")) return e;
  const { ausfallkette: ak, ...rest } = e;
  if (rolle === "subplaner" && istObj(ak)) {
    return {
      ...rest,
      ausfallkette: {
        an: ak.an === true,
        notfallParallel: ak.notfallParallel === true,
      },
    };
  }
  if (rolle === "mitarbeiter" || rolle === "betriebsrat" || rolle === "subplaner") return rest;
  return e;
}

/** Strenger Gate-Check (Master-Schalter + explizites Betriebs-Opt-in mit freigabeRef). */
export const istAusfallketteAktiv = (m, masterAn = AUSFALLKETTE_AN) =>
  masterAn === true && ausfallketteKonfig(m).an === true;

/**
 * Reine, datensparsame Bereitschafts-Vorprüfung für die Ausfallkette (21.01).
 * Gibt ausschließlich Booleans und stabile Statuscodes zurück — niemals `freigabeRef`
 * oder `zustellpruefungRef` im Klartext. Ändert `AUSFALLKETTE_AN` nicht.
 * @param {any} m
 * @param {{ env?: Record<string, string | undefined>, masterAn?: boolean }} [opt]
 */
export function ausfallketteBereitschaft(m, { env = process.env, masterAn = undefined } = {}) {
  const quelle = env && typeof env === "object" ? env : {};
  const masterAktiv = masterAn !== undefined ? masterAn === true : ausfallketteMasterAn(quelle);
  const raw = istObj(m) && istObj(m.einstellungen) && istObj(m.einstellungen.ausfallkette)
    ? m.einstellungen.ausfallkette
    : null;
  const konfig = ausfallketteKonfig(m);
  const hatFreigabeRef = !!raw && typeof raw.freigabeRef === "string" && raw.freigabeRef.trim().length > 0;
  const fehlend = [];
  if (!masterAktiv) fehlend.push("MASTER_SCHALTER_AUS");
  if (!raw || raw.an !== true) fehlend.push("BETRIEBS_OPT_IN_AUS");
  if (!hatFreigabeRef) fehlend.push("FREIGABE_REF_FEHLT");
  if (!konfig.zustellpruefungOk) fehlend.push("ZUSTELLPRUEFUNG_OFFEN");
  if (!konfig.zustellpruefungAm) fehlend.push("ZUSTELLPRUEFUNG_DATUM_UNGUELTIG");
  if (!konfig.zustellpruefungRef) fehlend.push("ZUSTELLPRUEFUNG_REF_FEHLT");
  return Object.freeze({
    bereit: fehlend.length === 0,
    aktiv: masterAktiv && konfig.an,
    masterAn: masterAktiv,
    betriebOptIn: konfig.an,
    zustellpruefungVollstaendig: konfig.zustellpruefungOk && !!konfig.zustellpruefungAm && !!konfig.zustellpruefungRef,
    schalterQuelle: masterAn !== undefined
      ? "parameter"
      : (quelle.CENTRIC_AUSFALLKETTE_AN === undefined && quelle.AUSFALLKETTE_AN !== undefined
        ? "AUSFALLKETTE_AN"
        : "CENTRIC_AUSFALLKETTE_AN"),
    fehlend: Object.freeze(fehlend),
  });
}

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
  const stufe = hatDringlichkeit(dringlichkeit) ? dringlichkeit : "normal";
  const vorgabe = DRINGLICHKEIT_VORGABEN[stufe];
  const rohFrist = konfig && istObj(konfig.fristenMin) ? konfig.fristenMin[stufe] : undefined;
  const fristMin = gueltigeFristMin(rohFrist, vorgabe.fristMin);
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

/** Ermittelt die Einheit einer Person am Tag (primär `zugehoerigkeit`, Rückfall `bereich` nur ohne `zugehoerigkeit`-Liste). */
function personEinheitAm(p, datum) {
  if (!istObj(p)) return null;
  const ausZug = einheitAm(p, datum);
  if (ausZug !== null && ausZug !== undefined && String(ausZug) !== "") return String(ausZug);
  if (!Array.isArray(p.zugehoerigkeit) && typeof p.bereich === "string" && p.bereich.trim()) return p.bereich.trim();
  return null;
}

/**
 * Prüft strikt, ob eine Person für die gesuchte Einheit / den Standort bzw. einen explizit freigegebenen Pool infrage kommt.
 * Ohne konkrete `einheitId` (oder `"ALLE"`) keine Einschränkung.
 */
export function kandidatPasstZurEinheit(m, p, datum, einheitId) {
  if (!einheitId || einheitId === "ALLE") return true;
  if (!istObj(p)) return false;
  const einheiten = Array.isArray(m && m.einheiten) ? m.einheiten.filter(istObj) : [];
  const zielEinheit = einheiten.find((e) => gleich(e.id, einheitId)) || null;
  const zielStandort = zielEinheit && zielEinheit.standortId ? String(zielEinheit.standortId) : null;
  const pEid = personEinheitAm(p, datum);
  if (pEid && gleich(pEid, einheitId)) return true;
  const pEinheit = pEid ? einheiten.find((e) => gleich(e.id, pEid)) || null : null;
  const pStandort = pEinheit && pEinheit.standortId ? String(pEinheit.standortId) : null;
  const standortOk = !zielStandort || !pStandort || pStandort === zielStandort;
  if (pEinheit && pEinheit.pool === true && standortOk) return true;
  if (p.springer === true && standortOk) return true;
  return false;
}

/**
 * Erkennt alle aktuellen Unterbesetzungen im Plan (§ 6.1).
 * Ignoriert vergangene Tage, abgeschlossene Monate und unbestätigte/offene Krankmeldungen (RB-2/RB-5 fail-closed).
 * Mit optionalem `personId` werden ausschließlich die von dieser Person am jeweiligen Tag verlassenen Dienste
 * geprüft (C-10: verhindert Falsch-Stempelung fremder vorbestehender Lücken) und deren `einheitId` durchgereicht.
 * @param {any} m
 * @param {{ heute?: string, tage?: number, ausloeser?: string, personId?: string | null, einheitId?: string | null }} [opt]
 */
export function erkenneUnterbesetzungen(m, { heute, tage = 14, ausloeser = "planaenderung", personId = null, einheitId = null } = {}) {
  if (!istObj(m) || !heute || !tagGueltig(heute)) return [];
  const dauerTage = Math.max(1, Math.min(366, Number.isInteger(tage) ? tage : 14));
  const zielPerson = personId !== null && personId !== undefined
    ? (Array.isArray(m.personen) ? m.personen : []).find((p) => p && gleich(p.id, personId)) || null
    : null;
  if (personId !== null && personId !== undefined && !zielPerson) return [];
  const funde = [];
  for (let i = 0; i < dauerTage; i++) {
    const d = addDays(heute, i);
    const ym = d.slice(0, 7);
    if (monatAbgeschlossen(m, ym)) continue;
    let verlassenerDienst = null;
    if (zielPerson) {
      const pt = personTag(m, zielPerson, d);
      if (pt.abweichung && pt.abweichung !== "-") verlassenerDienst = String(pt.abweichung);
      else if (pt.abweichung === null && pt.plan && pt.plan !== "-") verlassenerDienst = String(pt.plan);
      if (!verlassenerDienst) continue;
    }
    const zielEinheit = einheitId && String(einheitId) !== "ALLE"
      ? String(einheitId)
      : ((zielPerson && personEinheitAm(zielPerson, d)) || "ALLE");
    const bes = besetzung(m, d);
    for (const [dienstId, b] of Object.entries(bes)) {
      if (verlassenerDienst && !gleich(dienstId, verlassenerDienst)) continue;
      if (b && !b.bedarfOffen && Number.isFinite(b.soll) && b.soll > 0 && b.diff < 0) {
        funde.push({
          datum: d,
          dienstId,
          einheitId: zielEinheit,
          soll: b.soll,
          ist: b.ist,
          fehlt: Math.abs(b.diff),
          ausloeser,
          schluessel: lueckeSchluessel(d, dienstId, zielEinheit),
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
 * - Bei gesetzter `einheitId` (!= "ALLE") strikter Filter nach Einheit/Standort bzw. explizitem Pool/Springer.
 * - Keine Abwertung wegen Krankheit, Abwesenheitsart oder früherer Ablehnungen!
 * - Deterministischer Tie-Break: FIFO (längste Zeit ohne Anfrage) -> personId aufsteigend.
 * @param {any} m
 * @param {string} datum
 * @param {string} dienstId
 * @param {{ heute?: string, ausfallPersonId?: any, geblocktePersonen?: Set<any>, letzteAnfrageJePerson?: Map<any, any>, vorgabenBudget?: any, einheitId?: string | null }} [opt]
 */
export function berechneKandidatenRangliste(m, datum, dienstId, {
  heute,
  ausfallPersonId = null,
  geblocktePersonen = new Set(),
  letzteAnfrageJePerson = new Map(),
  vorgabenBudget = null,
  einheitId = null,
} = {}) {
  const da = (Array.isArray(m && m.dienstarten) ? m.dienstarten : []).find((x) => gleich(x.id, dienstId));
  if (!da) return [];
  const offene = new Set(offenePersonenAm(m, datum).map(String));
  const geblockt = new Set([...geblocktePersonen].map(String));
  if (ausfallPersonId !== null && ausfallPersonId !== undefined) geblockt.add(String(ausfallPersonId));

  const budget = vorgabenBudget || neuesVorgabenBudget();
  // DRIFT-REQ042-KANDIDATEN-MAX: Alle direkten Kandidaten mit FIFO-Tie-Break VOR dem Abschneiden sortieren,
  // damit in Großbetrieben nicht nur die ersten 10 Personen rotieren; teure Folgeprüfung stoppt nach KANDIDATEN_MAX Treffern.
  const ek = ersatzKandidaten(m, datum, String(dienstId), {
    vorgabenBudget: budget,
    nachtraege: nachtraegeAmRand(),
    letzteAnfrageJePerson,
    internPool: ERSATZ_DIREKT_POOL_INTERN,
  });
  const personenMap = new Map((Array.isArray(m.personen) ? m.personen : []).filter(istObj).map((p) => [String(p.id), p]));

  const geeignet = [];
  let folgeGeprueft = 0;
  for (const k of ek.direkt) {
    const pid = String(k.personId);
    if (offene.has(pid) || geblockt.has(pid)) continue;
    const p = personenMap.get(pid);
    if (!p || !aktivePerson(m, pid, heute)) continue;
    if (einheitId && einheitId !== "ALLE" && !kandidatPasstZurEinheit(m, p, datum, einheitId)) continue;
    // Kein eigener Dienstverlust (verhindert Domino-Lücken).
    let eigenerDienst = null;
    try { eigenerDienst = personTag(m, p, datum).dienstId || null; } catch { continue; }
    if (eigenerDienst) continue;
    // Sicherheitsdeckel gegen pathologische Großbetriebs-Läufe (folgeVorwaerts klont abweichungen je Aufruf).
    if (folgeGeprueft >= FOLGE_PRUEF_MAX) break;
    folgeGeprueft += 1;
    // Harte Nicht-Domino-Folgeprüfung (Folgetage, Nachtfolge, freie Sonntage, Ersatzruhe § 11 ArbZG).
    if (folgeHinderung(m, p, datum, da)) continue;

    const letzte = letzteAnfrageJePerson.has(pid) ? String(letzteAnfrageJePerson.get(pid) || "") : "";
    geeignet.push({
      personId: pid,
      punkte: k.punkte,
      letzteAnfrageAm: letzte || null,
    });
    if (geeignet.length >= KANDIDATEN_MAX) break;
  }

  // Reihenfolge entspricht bereits ersatzKandidaten (Punkte absteigend, FIFO aufsteigend, personId aufsteigend).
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
  let fristKurz = "";
  if (fristBis) {
    try {
      const uhr = wanduhr(fristBis);
      const fTag = betriebstag(fristBis);
      fristKurz = ` · Antwort bitte bis ${fTag.slice(8, 10)}.${fTag.slice(5, 7)}. ${uhr} Uhr`;
    } catch {
      fristKurz = "";
    }
  }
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
  const ausloeserNorm = AUSLOESER_ARTEN.includes(ausloeser) ? ausloeser : "planaenderung";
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
    ausloeser: ausloeserNorm,
    // Interner Ausschlussvermerk; wird niemals an Beschäftigte/Push/E-Mail ausgegeben.
    ausfallPersonId: ausfallPersonId ? String(ausfallPersonId) : null,
    dringlichkeit: hatDringlichkeit(dringlichkeit) ? dringlichkeit : "normal",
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
    verlauf: [{ von: null, nach: Z.ERKANNT, zeit, durch: SYSTEM_AKTEUR_VON, grund: ausloeserNorm }],
  };
}

/** Neutralisiert Krankheitsbegriffe in API-Ausgaben (z. B. `krankmeldung_endgueltig` → `abwesenheit`). */
const neutralisiereApiGrund = (wert) => (typeof wert === "string" && wert.toLowerCase().includes("krank") ? "abwesenheit" : wert);

/**
 * Prüft, ob eine Ausfallkette im Zuständigkeitsbereich einer `plan.edit.unit`-Sitzung liegt.
 * Bei fehlender Einheitenzuordnung fail-closed (`false`).
 */
export function ketteImBereich(k, { eigene, imBereich }) {
  if (!istObj(k) || !eigene) return false;
  if (k.einheitId && k.einheitId !== "ALLE") return String(k.einheitId) === String(eigene);
  return typeof imBereich === "function" && !!k.ausfallPersonId && imBereich(k.ausfallPersonId, k.datum);
}

/**
 * Projiziert eine persistierte Ausfallkette datenschutzsicher für `GET /api/ausfallkette-status`:
 * - entfernt `ausfallPersonId` immer
 * - neutralisiert `ausloeser`, `verlauf[*].grund` und `eskalation.grund` (kein `"krank"`/`"krankmeldung_endgueltig"`)
 * - erzwingt Unit-Scoping bei `voll === false` (fremde Ketten → `null`, Personenlisten bereichsgefiltert)
 */
export function sichtbareKetteFuerApi(k, { voll = true, eigene = null, imBereich = null } = {}) {
  if (!istObj(k)) return null;
  if (!voll && !ketteImBereich(k, { eigene, imBereich })) return null;
  const sichtbar = { ...k };
  delete sichtbar.ausfallPersonId;
  sichtbar.ausloeser = neutralisiereApiGrund(sichtbar.ausloeser);
  if (Array.isArray(sichtbar.verlauf)) {
    sichtbar.verlauf = sichtbar.verlauf.map((e) => (istObj(e) && typeof e.grund === "string"
      ? { ...e, grund: neutralisiereApiGrund(e.grund) }
      : e));
  }
  if (!voll) {
    // Fail-closed: ohne Bereichsprüfer (`imBereich`) niemals fremde Personenkennungen ausliefern.
    const erlaubt = typeof imBereich === "function"
      ? (pid) => pid !== null && pid !== undefined && imBereich(pid, sichtbar.datum)
      : () => false;
    if (Array.isArray(sichtbar.rangliste)) {
      sichtbar.rangliste = sichtbar.rangliste.filter((r) => istObj(r) && erlaubt(r.personId));
    }
    if (Array.isArray(sichtbar.offeneAnfragen)) {
      sichtbar.offeneAnfragen = sichtbar.offeneAnfragen.filter((oa) => istObj(oa) && erlaubt(oa.personId));
    }
    if (Array.isArray(sichtbar.runden)) {
      sichtbar.runden = sichtbar.runden.map((r) => (istObj(r) && Array.isArray(r.anfragen)
        ? { ...r, anfragen: r.anfragen.filter((oa) => istObj(oa) && erlaubt(oa.personId)) }
        : r));
    }
    if (sichtbar.besetztDurch && !erlaubt(sichtbar.besetztDurch)) {
      delete sichtbar.besetztDurch;
    }
    if (Array.isArray(sichtbar.besetztDurchListe)) {
      sichtbar.besetztDurchListe = sichtbar.besetztDurchListe.filter(erlaubt);
    }
  }
  if (istObj(sichtbar.eskalation)) {
    const esk = { ...sichtbar.eskalation };
    if (typeof esk.grund === "string") esk.grund = neutralisiereApiGrund(esk.grund);
    if (!voll && istObj(esk.alternativen) && Array.isArray(esk.alternativen.nearMiss)) {
      const erlaubtNear = typeof imBereich === "function"
        ? (pid) => pid !== null && pid !== undefined && imBereich(pid, sichtbar.datum)
        : () => false;
      esk.alternativen = {
        ...esk.alternativen,
        nearMiss: esk.alternativen.nearMiss.filter((n) => istObj(n) && erlaubtNear(n.personId)),
      };
    }
    sichtbar.eskalation = esk;
  }
  return sichtbar;
}

const personGeplanterDienst = (m, p, d) => {
  if (!m || !p || !d) return null;
  const pt = personTag(m, p, d);
  if (pt.abweichung && pt.abweichung !== "-") return String(pt.abweichung);
  if (pt.abweichung === null && pt.plan && pt.plan !== "-") return String(pt.plan);
  return null;
};

const istLueckeOffen = (b) => !!b && !b.bedarfOffen && Number.isFinite(b.soll) && b.soll > 0 && b.diff < 0;

const qualIdSet = (p) => {
  const s = new Set();
  for (const q of Array.isArray(p && p.qualifikationen) ? p.qualifikationen : []) {
    const id = typeof q === "string" ? q : (istObj(q) && q.id !== undefined ? String(q.id) : "");
    if (id) s.add(id);
  }
  return s;
};

const AUSLOESER_PRIORITAET = Object.freeze({
  austritt_oder_quali: 4,
  abwesenheit: 3,
  planaenderung: 2,
  bedarfserhoehung: 1,
});

const abwesenheitSignatur = (a) => (istObj(a)
  ? `${String(a.personId ?? "")}|${String(a.von ?? "")}|${String(a.bis ?? "")}|${String(a.art ?? "")}`
  : "");

/** Baut je Person sortierte, verschmolzene Intervalle für O(log k)-Abdeckungstests (vermeidet O(n^2) bei Großbetrieben). */
function baueAbwesenheitIndex(liste) {
  const nachPerson = new Map();
  for (const a of liste) {
    if (!istObj(a) || a.personId === undefined || a.personId === null || typeof a.von !== "string" || typeof a.bis !== "string" || a.von > a.bis) continue;
    const pid = String(a.personId);
    let ivs = nachPerson.get(pid);
    if (!ivs) { ivs = []; nachPerson.set(pid, ivs); }
    ivs.push({ von: a.von, bis: a.bis });
  }
  for (const [pid, ivs] of nachPerson) {
    if (ivs.length <= 1) continue;
    ivs.sort((x, y) => (x.von < y.von ? -1 : x.von > y.von ? 1 : x.bis < y.bis ? -1 : x.bis > y.bis ? 1 : 0));
    const merged = [ivs[0]];
    for (let i = 1; i < ivs.length; i++) {
      const prev = merged[merged.length - 1];
      const cur = ivs[i];
      if (cur.von <= prev.bis) {
        if (cur.bis > prev.bis) prev.bis = cur.bis;
      } else {
        merged.push(cur);
      }
    }
    nachPerson.set(pid, merged);
  }
  return nachPerson;
}

const abwesenheitIndexDecktTag = (index, personId, tag) => {
  const ivs = index.get(personId);
  if (!ivs) return false;
  let lo = 0;
  let hi = ivs.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const iv = ivs[mid];
    if (tag < iv.von) hi = mid - 1;
    else if (tag > iv.bis) lo = mid + 1;
    else return true;
  }
  return false;
};

/**
 * Erkennt nach einem Speichervorgang (PUT /api/bestand, POST /api/bestand/teile) gezielt
 * Unterbesetzungen für die 4 übrigen Auslöser (`abwesenheit`, `planaenderung`,
 * `bedarfserhoehung`, `austritt_oder_quali`). Rein: keine Ablage, kein Versand.
 * Ohne `masterAn === true` und Betriebs-Opt-in liefert die Funktion sofort `[]`.
 * @param {any} mAlt
 * @param {any} mNeu
 * @param {{ heute?: string, tage?: number, maxTageAbwesenheit?: number, masterAn?: boolean }} [opt]
 */
export function ausfallketteAusloeserAusSpeichern(mAlt, mNeu, {
  heute,
  tage = 14,
  maxTageAbwesenheit = 366,
  masterAn = AUSFALLKETTE_AN,
} = {}) {
  if (!istObj(mAlt) || !istObj(mNeu) || !istAusfallketteAktiv(mNeu, masterAn) || !heute || !tagGueltig(heute)) return [];
  const dauerTage = Math.max(1, Math.min(366, Number.isInteger(tage) ? tage : 14));
  const maxAbwTage = Math.max(1, Math.min(366, Number.isInteger(maxTageAbwesenheit) ? maxTageAbwesenheit : 366));
  const maxAbwTag = addDays(heute, maxAbwTage - 1);

  const besAltCache = new Map();
  const besNeuCache = new Map();
  const besAlt = (d) => {
    if (!besAltCache.has(d)) besAltCache.set(d, besetzung(mAlt, d));
    return besAltCache.get(d);
  };
  const besNeu = (d) => {
    if (!besNeuCache.has(d)) besNeuCache.set(d, besetzung(mNeu, d));
    return besNeuCache.get(d);
  };

  const ergebnis = new Map();
  const merke = (eintrag) => {
    const schluessel = lueckeSchluessel(eintrag.datum, eintrag.dienstId, eintrag.einheitId);
    const bisher = ergebnis.get(schluessel);
    if (!bisher || (AUSLOESER_PRIORITAET[eintrag.ausloeser] || 0) > (AUSLOESER_PRIORITAET[bisher.ausloeser] || 0)) {
      ergebnis.set(schluessel, { ...eintrag, schluessel });
    }
  };

  const pAltList = Array.isArray(mAlt.personen) ? mAlt.personen.filter(istObj) : [];
  const pNeuList = Array.isArray(mNeu.personen) ? mNeu.personen.filter(istObj) : [];
  let pAltMap = null;
  let pNeuMap = null;
  const holePAltMap = () => {
    if (!pAltMap) pAltMap = new Map(pAltList.map((p) => [String(p.id), p]));
    return pAltMap;
  };
  const holePNeuMap = () => {
    if (!pNeuMap) pNeuMap = new Map(pNeuList.map((p) => [String(p.id), p]));
    return pNeuMap;
  };

  // 1. austritt_oder_quali (entfernt, inaktiv, Austritt neu/früher, Qualifikation verloren)
  if (mAlt.personen !== mNeu.personen) {
    const neuMap = holePNeuMap();
    for (const pAlt of pAltList) {
      const pid = String(pAlt.id);
      const pNeu = neuMap.get(pid) || null;
      const entfernt = !pNeu;
      const warAktiv = pAlt.status === undefined || pAlt.status === null || pAlt.status === "aktiv";
      const wurdeInaktiv = !!pNeu && warAktiv && pNeu.status !== undefined && pNeu.status !== null && pNeu.status !== "aktiv";
      const austrittFrueher = !!pNeu && typeof pNeu.austritt === "string" && tagGueltig(pNeu.austritt)
        && (typeof pAlt.austritt !== "string" || !tagGueltig(pAlt.austritt) || pNeu.austritt < pAlt.austritt);
      let qualiEntfernt = false;
      if (pNeu) {
        const neuQ = qualIdSet(pNeu);
        for (const q of qualIdSet(pAlt)) {
          if (!neuQ.has(q)) { qualiEntfernt = true; break; }
        }
      }
      if (!entfernt && !wurdeInaktiv && !austrittFrueher && !qualiEntfernt) continue;
      const startTag = austrittFrueher && !entfernt && !wurdeInaktiv && !qualiEntfernt && pNeu.austritt > heute && pNeu.austritt <= maxAbwTag
        ? pNeu.austritt
        : heute;
      for (let i = 0; i < dauerTage; i++) {
        const d = addDays(startTag, i);
        if (monatAbgeschlossen(mNeu, d.slice(0, 7))) continue;
        const dienstId = personGeplanterDienst(mAlt, pAlt, d);
        if (!dienstId) continue;
        const bNeu = besNeu(d)[dienstId];
        if (!istLueckeOffen(bNeu)) continue;
        const bAlt = besAlt(d)[dienstId];
        const verschlechtert = !bAlt || !Number.isFinite(bAlt.diff) || bNeu.diff < bAlt.diff || (qualiEntfernt && bNeu.qualFehlt && !bAlt.qualFehlt);
        if (!verschlechtert) continue;
        merke({
          datum: d,
          dienstId,
          einheitId: personEinheitAm(pAlt, d) || "ALLE",
          ausloeser: "austritt_oder_quali",
          ausfallPersonId: pid,
        });
      }
    }
  }

  // 2. abwesenheit (neu angelegte oder geänderte/verlängerte Abwesenheiten in mNeu.abwesenheiten)
  if (mAlt.abwesenheiten !== mNeu.abwesenheiten) {
    const abwAlt = Array.isArray(mAlt.abwesenheiten) ? mAlt.abwesenheiten.filter(istObj) : [];
    const abwNeu = Array.isArray(mNeu.abwesenheiten) ? mNeu.abwesenheiten.filter(istObj) : [];
    const abwAltSigs = new Set(abwAlt.map(abwesenheitSignatur));
    const abwAltById = new Map(abwAlt.filter((a) => a.id !== undefined).map((a) => [String(a.id), a]));
    let abwAltIndex = null;
    for (const a of abwNeu) {
      if (a.personId === undefined || a.personId === null || typeof a.von !== "string" || typeof a.bis !== "string") continue;
      if (!tagGueltig(a.von) || !tagGueltig(a.bis) || a.bis < a.von || a.bis < heute) continue;
      const altById = a.id !== undefined ? abwAltById.get(String(a.id)) : null;
      if (altById ? abwesenheitSignatur(altById) === abwesenheitSignatur(a) : abwAltSigs.has(abwesenheitSignatur(a))) continue;
      const pid = String(a.personId);
      const pNeu = holePNeuMap().get(pid) || null;
      const pAlt = holePAltMap().get(pid) || null;
      if (!pNeu && !pAlt) continue;
      if (!abwAltIndex) abwAltIndex = baueAbwesenheitIndex(abwAlt);
      const von = a.von < heute ? heute : a.von;
      const bis = a.bis > maxAbwTag ? maxAbwTag : a.bis;
      for (let d = von; d <= bis; d = addDays(d, 1)) {
        if (monatAbgeschlossen(mNeu, d.slice(0, 7))) continue;
        if (abwesenheitIndexDecktTag(abwAltIndex, pid, d)) continue;
        const dienstId = (pNeu && personGeplanterDienst(mNeu, pNeu, d)) || (pAlt && personGeplanterDienst(mAlt, pAlt, d));
        if (!dienstId) continue;
        const bNeu = besNeu(d)[dienstId];
        if (!istLueckeOffen(bNeu)) continue;
        const bAlt = besAlt(d)[dienstId];
        if (bAlt && Number.isFinite(bAlt.diff) && bNeu.diff >= bAlt.diff) continue;
        merke({
          datum: d,
          dienstId,
          einheitId: personEinheitAm(pNeu || pAlt, d) || "ALLE",
          ausloeser: "abwesenheit",
          ausfallPersonId: pid,
        });
      }
    }
  }

  // 3. planaenderung (geänderte oder entfernte Abweichung in mNeu.abweichungen)
  const devAlt = istObj(mAlt.abweichungen) ? mAlt.abweichungen : {};
  const devNeu = istObj(mNeu.abweichungen) ? mNeu.abweichungen : {};
  if (devAlt !== devNeu) {
    const own = Object.prototype.hasOwnProperty;
    const pruefeDevKey = (key) => {
      const sep = key.lastIndexOf("|");
      if (sep <= 0) return;
      const pid = key.slice(0, sep);
      const d = key.slice(sep + 1);
      if (!tagGueltig(d) || d < heute || monatAbgeschlossen(mNeu, d.slice(0, 7))) return;
      const pAlt = holePAltMap().get(pid) || null;
      if (!pAlt) return;
      const dienstAlt = personGeplanterDienst(mAlt, pAlt, d);
      if (!dienstAlt) return;
      const bNeu = besNeu(d)[dienstAlt];
      if (!istLueckeOffen(bNeu)) return;
      const bAlt = besAlt(d)[dienstAlt];
      if (bAlt && Number.isFinite(bAlt.diff) && bNeu.diff >= bAlt.diff) return;
      merke({
        datum: d,
        dienstId: dienstAlt,
        einheitId: personEinheitAm(pAlt, d) || "ALLE",
        ausloeser: "planaenderung",
        ausfallPersonId: pid,
      });
    };
    for (const key in devAlt) {
      if (!own.call(devAlt, key)) continue;
      const vNeu = own.call(devNeu, key) ? devNeu[key] : undefined;
      if (devAlt[key] !== vNeu) pruefeDevKey(key);
    }
    for (const key in devNeu) {
      if (!own.call(devNeu, key) || own.call(devAlt, key)) continue;
      if (devNeu[key] !== undefined) pruefeDevKey(key);
    }
  }

  // 4. bedarfserhoehung (neue Dienstart oder erhöhter/geänderter Bedarf)
  const daAltMap = new Map((Array.isArray(mAlt.dienstarten) ? mAlt.dienstarten.filter(istObj) : []).map((x) => [String(x.id), x]));
  const daNeuList = Array.isArray(mNeu.dienstarten) ? mNeu.dienstarten.filter(istObj) : [];
  const geaenderteDienste = daNeuList.filter((daNeu) => {
    const daAlt = daAltMap.get(String(daNeu.id));
    if (!daAlt) return true;
    return JSON.stringify(daAlt.mindest ?? null) !== JSON.stringify(daNeu.mindest ?? null)
      || (daAlt.bedarf ?? null) !== (daNeu.bedarf ?? null);
  });
  for (const daNeu of geaenderteDienste) {
    const dienstId = String(daNeu.id);
    const einheitId = daNeu.einheitId !== undefined && daNeu.einheitId !== null ? String(daNeu.einheitId) : "ALLE";
    for (let i = 0; i < dauerTage; i++) {
      const d = addDays(heute, i);
      if (monatAbgeschlossen(mNeu, d.slice(0, 7))) continue;
      const bNeu = besNeu(d)[dienstId];
      if (!istLueckeOffen(bNeu)) continue;
      const bAlt = besAlt(d)[dienstId];
      if (bAlt && Number.isFinite(bAlt.soll) && bNeu.soll <= bAlt.soll && bNeu.diff >= bAlt.diff) continue;
      merke({
        datum: d,
        dienstId,
        einheitId,
        ausloeser: "bedarfserhoehung",
        ausfallPersonId: null,
      });
    }
  }

  return [...ergebnis.values()].sort((a, b) =>
    (a.datum < b.datum ? -1 : a.datum > b.datum ? 1
      : a.dienstId < b.dienstId ? -1 : a.dienstId > b.dienstId ? 1
        : a.einheitId < b.einheitId ? -1 : a.einheitId > b.einheitId ? 1 : 0));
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
    return zustandWechseln(kette, Z.UEBERNOMMEN, { jetzt, durch, grund: "uebernehmen", extra: { uebernommenVon: String(durch), offeneAnfragen: [] } });
  }
  if (aktion === "abbrechen") {
    return zustandWechseln(kette, Z.ABGEBROCHEN, { jetzt, durch, grund: "abbrechen", extra: { offeneAnfragen: [] } });
  }
  if (aktion === "notfall_oeffnen") {
    if (!konfig || !konfig.notfallParallel) {
      throw new Error("Notfall-Parallelausschreibung ist im Betrieb nicht explizit aktiviert.");
    }
    const ziel = kette.status === Z.ESKALIERT ? Z.ANFRAGE_AUSSTEHEND : kette.status;
    if (ziel === kette.status) {
      const zeit = (jetzt instanceof Date ? jetzt : new Date(jetzt || Date.now())).toISOString();
      const eintrag = { von: kette.status, nach: kette.status, zeit, durch: String(durch), grund: "notfall_parallel" };
      return {
        ...kette,
        modus: "notfall_parallel",
        version: kette.version + 1,
        aktualisiertAm: zeit,
        verlauf: [...(Array.isArray(kette.verlauf) ? kette.verlauf : []), eintrag],
      };
    }
    return zustandWechseln(kette, ziel, { jetzt, durch, grund: "notfall_parallel", extra: { modus: "notfall_parallel" } });
  }
  return kette;
}
