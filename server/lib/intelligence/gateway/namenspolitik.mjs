/* ==========================================================================
   INTELLIGENCE-GATEWAY — NAMENSPOLITIK VOR FREITEXT-FUNKTIONEN (WP-I13)

   Bedingung 6 aus wp-i11-nachweis.md: bevor eine Funktion mit Fremdtext
   (Positivliste `fremdtext: true`: F5, F6, F7A, F9, F16) freigeschaltet
   wird, ist die Namenspolitik festgelegt. Sie ist ein Entscheidungsdatensatz
   der Produktverantwortung, KEINE Personendaten:

     version        Kennung der Fassung (z. B. "np-1")
     sperrliste     "betrieb"   — Sperrliste aus dem ganzen gespeicherten Betrieb
     kurznamen      "sperren"   — kurze Namen sperren (mehr Falsch-Positive, fail closed)
     doppelgaenger  "sperren"   — Doppelgänger-Zeichen normalisieren und sperren
     fremdeSchrift  "sperren"   — Text in fremder Schrift sperren
     freigabe       "produktverantwortung" — wer festgelegt hat (Rolle, nie ein Name)

   Jeder andere Wert ist keine Namenspolitik. Eine lockere Politik gibt es
   hier bewusst nicht: wer sie lockern will, ändert diese Datei mit Review.

   INVARIANTEN
   N1  Ohne gültige Namenspolitik verweigert das Gateway jede Freitext-Funktion
       vor Limits, Bestand und Anbieter (KI_FUNKTION, grund "namenspolitik").
   N2  Eine übergebene, aber ungültige Politik ist ein Konfigurationsfehler:
       das Gateway startet nicht (KI_INTERN) — es sperrt nicht still und
       öffnet nie.
   N3  Nur eigene Felder, genau diese Felder; Ergebnis ist eine eingefrorene Kopie.
   ========================================================================== */

import { KiFehler } from "../fehler.mjs";

export const NAMENSPOLITIK_WERTE = Object.freeze({
  sperrliste: "betrieb",
  kurznamen: "sperren",
  doppelgaenger: "sperren",
  fremdeSchrift: "sperren",
  freigabe: "produktverantwortung",
});
const SCHLUESSEL = Object.freeze(["version", ...Object.keys(NAMENSPOLITIK_WERTE)].sort());
const VERSION = /^np-[0-9a-z.-]{1,32}$/;

/**
 * @param {unknown} p
 * @returns {Readonly<{ version: string, sperrliste: string, kurznamen: string, doppelgaenger: string, fremdeSchrift: string, freigabe: string }>}
 */
export function namenspolitikPruefen(p) {
  const ungueltig = () => new KiFehler("KI_INTERN", "Namenspolitik ungültig.");
  if (!p || typeof p !== "object" || Array.isArray(p) || Object.getPrototypeOf(p) !== Object.prototype) throw ungueltig();
  const eigene = Object.getOwnPropertyNames(p).sort();
  if (eigene.length !== SCHLUESSEL.length || eigene.some((k, i) => k !== SCHLUESSEL[i])) throw ungueltig();
  if (typeof p.version !== "string" || !VERSION.test(p.version)) throw ungueltig();
  for (const [k, soll] of Object.entries(NAMENSPOLITIK_WERTE)) if (p[k] !== soll) throw ungueltig();
  return Object.freeze({ version: p.version, ...NAMENSPOLITIK_WERTE });
}

/* ==========================================================================
   DUALE KLARNAMEN-ID-POLITIK (`np-kn-1`, opt-in neben `pseudonym`)

   Das bestehende `pseudonym`-Profil oben bleibt 100 % unverändert.
   Dieses zweite Profil beschreibt die streng geregelte Nutzung von Klarnamen
   mit verpflichtender interner Mitarbeiter-ID:
     - Auflösung und Zuordnung erfolgen AUSSCHLIESSLICH über die interne `id`
       (nie allein über Namen; identische Namen werden sicher getrennt)
     - Mandantentrennung strikt über `(raum, betriebId)`
     - Gesundheits-/Diagnosedaten strikt gesperrt
     - Training beim Anbieter strikt verboten
     - Maximale Regelfrist 7 Tage (kein ZDR zugesagt; Ausnahme <= 55 Tage nur für dokumentierte Google-Missbrauchsüberwachung gem. Betreiberentscheidung 28.12.2026)
   ========================================================================== */

export const KLARNAMEN_ID_POLITIK_WERTE = Object.freeze({
  modus: "klarnamen_mit_id",
  identitaet: "interne_id_pflicht",
  namensgleichheit: "nur_id_aufloesung",
  mandantentrennung: "raum_und_betrieb",
  gesundheit: "strikt_sperren",
  training: "verboten",
  loeschfristTageMax: 7,
});

/**
 * Enge Ausnahme (Betreiberentscheidung 28.12.2026) ausschließlich für
 * Google Gemini Paid Tier Missbrauchsüberwachung / Policy-Enforcement (<= 55 Tage).
 * Alle übrigen Fristen (optionale API-Logs, F7B-Originale, eigene Löschfristen,
 * andere Anbieter, unbestätigte Konfigurationen) bleiben strikt bei <= 7 Tagen.
 */
export const GOOGLE_MISSBRAUCH_AUSNAHME = Object.freeze({
  anbieter: "google_gemini",
  zweck: "missbrauchsueberwachung",
  maxTage: 55,
  optionaleFristTageMax: 7,
  optionaleLogsAusPflicht: true,
  zeroTrainingPflicht: true,
});

export const KLARNAMEN_POLITIK_STANDARD = Object.freeze({
  version: "np-kn-1",
  ...KLARNAMEN_ID_POLITIK_WERTE,
});

const SCHLUESSEL_KN = Object.freeze(["version", ...Object.keys(KLARNAMEN_ID_POLITIK_WERTE)].sort());
const VERSION_KN = /^np-kn-[0-9a-z.-]{1,32}$/;
const INTERNE_ID_MUSTER = /^[A-Za-z0-9_.:-]{1,64}$/;
const MANDANT_TEIL_MUSTER = /^[A-Za-z0-9_.:-]{1,80}$/;

const GESUNDHEIT_FELDER = new Set([
  "gesundheit",
  "diagnose",
  "krankheit",
  "krankheitsgrund",
  "arbeitsunfaehigkeit",
  "attest",
  "befund",
  "mutterschutz",
  "schwerbehindert",
  "icd",
  "arzt",
  "medikament",
]);

const GESUNDHEIT_TEXT_MUSTER = /\b(?:diagnose|icd[-\s]?10|arbeitsunfaehig|arbeitsunfähig|krankheitsgrund|krankheitsbedingt|krankgeschrieben|krankmeldung|krankheit|erkrankung(?:en)?|krank|fehlzeit(?:en)?|attest|krankschreibung|schwanger(?:schaft)?|mutterschutz|schwerbehinder(?:t(?:e|en|er|ung)?|ung)?|chemotherap|depression|grippe|rueckenschmerz|rückenschmerz)\b/i;

function einfachesObjekt(x) {
  return !!x && typeof x === "object" && !Array.isArray(x) && Object.getPrototypeOf(x) === Object.prototype;
}

/**
 * Prüft ein Klarnamen-ID-Politikobjekt streng (fail closed).
 * @param {unknown} p
 */
export function klarnamenPolitikPruefen(p) {
  const ungueltig = () => new KiFehler("KI_INTERN", "Klarnamen-ID-Politik ungültig.");
  if (!einfachesObjekt(p)) throw ungueltig();
  const eigene = Object.getOwnPropertyNames(p).sort();
  if (eigene.length !== SCHLUESSEL_KN.length || eigene.some((k, i) => k !== SCHLUESSEL_KN[i])) throw ungueltig();
  if (typeof p.version !== "string" || !VERSION_KN.test(p.version)) throw ungueltig();
  for (const [k, soll] of Object.entries(KLARNAMEN_ID_POLITIK_WERTE)) {
    if (p[k] !== soll) throw ungueltig();
  }
  return Object.freeze({ version: p.version, ...KLARNAMEN_ID_POLITIK_WERTE });
}

/**
 * Prüft Vertrags- und Übermittlungsparameter für den Klarnamen-ID-Pfad (fail closed).
 * Optionale 55-Tage-Ausnahme gilt ausschließlich für `anbieter === "google_gemini"`
 * mit `zeroTraining === true`, `optionaleLogsAus === true`, `optionaleFristTage <= 7`
 * und `missbrauchsUeberwachungTage <= 55` (Zweck: Missbrauchsüberwachung / Policy-Enforcement).
 * @param {{
 *   politik: unknown,
 *   zeroTraining?: unknown,
 *   loeschfristTage?: unknown,
 *   gesundheitEnthalten?: unknown,
 *   anbieter?: unknown,
 *   optionaleLogsAus?: unknown,
 *   optionaleFristTage?: unknown,
 *   missbrauchsUeberwachungTage?: unknown,
 *   missbrauchsUeberwachungZweck?: unknown,
 * }} eingabe
 */
export function klarnamenUebermittlungPruefen(eingabe) {
  if (!einfachesObjekt(eingabe)) return Object.freeze({ ok: false, grund: "eingabe_ungueltig" });
  let politik;
  try { politik = klarnamenPolitikPruefen(eingabe.politik); } catch { return Object.freeze({ ok: false, grund: "politik_ungueltig" }); }
  if (eingabe.zeroTraining !== true) return Object.freeze({ ok: false, grund: "training_nicht_verboten" });
  if (typeof eingabe.loeschfristTage !== "number" || !Number.isInteger(eingabe.loeschfristTage)
    || eingabe.loeschfristTage < 0 || eingabe.loeschfristTage > politik.loeschfristTageMax) {
    return Object.freeze({ ok: false, grund: "loeschfrist_ueberschritten" });
  }
  if (eingabe.gesundheitEnthalten === true) return Object.freeze({ ok: false, grund: "gesundheit_gesperrt" });
  if (eingabe.gesundheitEnthalten !== undefined && eingabe.gesundheitEnthalten !== false) {
    return Object.freeze({ ok: false, grund: "eingabe_ungueltig" });
  }
  if (eingabe.optionaleLogsAus !== undefined && eingabe.optionaleLogsAus !== true) {
    return Object.freeze({ ok: false, grund: "optionale_logs_nicht_aus" });
  }
  if (eingabe.optionaleFristTage !== undefined && (typeof eingabe.optionaleFristTage !== "number"
    || !Number.isInteger(eingabe.optionaleFristTage)
    || eingabe.optionaleFristTage < 0
    || eingabe.optionaleFristTage > politik.loeschfristTageMax)) {
    return Object.freeze({ ok: false, grund: "loeschfrist_ueberschritten" });
  }
  if (eingabe.missbrauchsUeberwachungZweck !== undefined
    && eingabe.missbrauchsUeberwachungZweck !== GOOGLE_MISSBRAUCH_AUSNAHME.zweck) {
    return Object.freeze({ ok: false, grund: "missbrauchsausnahme_nicht_erlaubt" });
  }
  if (eingabe.missbrauchsUeberwachungTage !== undefined) {
    if (typeof eingabe.missbrauchsUeberwachungTage !== "number"
      || !Number.isInteger(eingabe.missbrauchsUeberwachungTage)
      || eingabe.missbrauchsUeberwachungTage < 0
      || eingabe.missbrauchsUeberwachungTage > GOOGLE_MISSBRAUCH_AUSNAHME.maxTage) {
      return Object.freeze({ ok: false, grund: "missbrauchsfrist_ueberschritten" });
    }
    if (eingabe.missbrauchsUeberwachungTage > politik.loeschfristTageMax) {
      if (eingabe.anbieter !== GOOGLE_MISSBRAUCH_AUSNAHME.anbieter) {
        return Object.freeze({ ok: false, grund: "missbrauchsausnahme_nicht_erlaubt" });
      }
      if (eingabe.optionaleLogsAus !== true) {
        return Object.freeze({ ok: false, grund: "optionale_logs_nicht_aus" });
      }
      if (eingabe.optionaleFristTage === undefined) {
        return Object.freeze({ ok: false, grund: "loeschfrist_ueberschritten" });
      }
      if (eingabe.missbrauchsUeberwachungZweck !== GOOGLE_MISSBRAUCH_AUSNAHME.zweck) {
        return Object.freeze({ ok: false, grund: "missbrauchsausnahme_nicht_erlaubt" });
      }
      return Object.freeze({
        ok: true,
        grund: null,
        politik,
        missbrauchsAusnahmeAktiv: true,
        missbrauchsUeberwachungTage: eingabe.missbrauchsUeberwachungTage,
        missbrauchsUeberwachungZweck: GOOGLE_MISSBRAUCH_AUSNAHME.zweck,
      });
    }
  }
  return Object.freeze({ ok: true, grund: null, politik });
}

function enthaeltGesundheit(wert, gesehen = new WeakSet(), tiefe = 0) {
  if (tiefe > 32) return true;
  if (typeof wert === "string") return GESUNDHEIT_TEXT_MUSTER.test(wert);
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    for (const item of wert) {
      if (enthaeltGesundheit(item, gesehen, tiefe + 1)) return true;
    }
    return false;
  }
  for (const k of Reflect.ownKeys(wert)) {
    const v = wert[k];
    if (typeof k === "string" && GESUNDHEIT_FELDER.has(k.toLowerCase())) {
      if (v !== undefined && v !== null && v !== false && v !== "") return true;
    }
    if (enthaeltGesundheit(v, gesehen, tiefe + 1)) return true;
  }
  return false;
}

/**
 * Prüft die strikte Zuordnung zwischen Eingabepaketen und Antwort-Referenzen:
 * - Match AUSSCHLIESSLICH über die interne `id` (nie allein über Namen)
 * - Identische Klarnamen mit unterschiedlichen internen IDs werden sauber getrennt
 * - Strikte Mandantentrennung über `(raum, betriebId)`
 * - Gesundheitsdaten und fehlende IDs → fail closed
 *
 * @param {Array<Record<string, unknown>>} pakete
 * @param {Array<Record<string, unknown>>} antwortRefs
 */
export function klarnamenZuordnungPruefen(pakete, antwortRefs) {
  if (!Array.isArray(pakete) || !Array.isArray(antwortRefs)) {
    return Object.freeze({ ok: false, grund: "eingabe_ungueltig", zuordnungen: Object.freeze([]) });
  }
  /** @type {Map<string, Readonly<{ id: string, raum: string, betriebId: string, klarname: string | null }>>} */
  const index = new Map();
  for (const p of pakete) {
    if (!einfachesObjekt(p)) {
      return Object.freeze({ ok: false, grund: "paket_ungueltig", zuordnungen: Object.freeze([]) });
    }
    if (enthaeltGesundheit(p)) {
      return Object.freeze({ ok: false, grund: "gesundheit_gesperrt", zuordnungen: Object.freeze([]) });
    }
    if (typeof p.id !== "string" || !INTERNE_ID_MUSTER.test(p.id)) {
      return Object.freeze({ ok: false, grund: "id_pflicht", zuordnungen: Object.freeze([]) });
    }
    if (typeof p.raum !== "string" || !MANDANT_TEIL_MUSTER.test(p.raum)
      || typeof p.betriebId !== "string" || !MANDANT_TEIL_MUSTER.test(p.betriebId)) {
      return Object.freeze({ ok: false, grund: "mandant_fehlt", zuordnungen: Object.freeze([]) });
    }
    const schluessel = `${p.raum}\u0000${p.betriebId}\u0000${p.id}`;
    if (index.has(schluessel)) {
      return Object.freeze({ ok: false, grund: "id_doppelt", zuordnungen: Object.freeze([]) });
    }
    const klarname = typeof p.klarname === "string" && p.klarname.trim() ? p.klarname.trim() : null;
    index.set(schluessel, Object.freeze({ id: p.id, raum: p.raum, betriebId: p.betriebId, klarname }));
  }

  const zuordnungen = [];
  for (const ref of antwortRefs) {
    if (!einfachesObjekt(ref)) {
      return Object.freeze({ ok: false, grund: "antwort_ungueltig", zuordnungen: Object.freeze([]) });
    }
    if (enthaeltGesundheit(ref)) {
      return Object.freeze({ ok: false, grund: "gesundheit_gesperrt", zuordnungen: Object.freeze([]) });
    }
    if (typeof ref.id !== "string" || !INTERNE_ID_MUSTER.test(ref.id)) {
      return Object.freeze({ ok: false, grund: "id_pflicht", zuordnungen: Object.freeze([]) });
    }
    if (typeof ref.raum !== "string" || !MANDANT_TEIL_MUSTER.test(ref.raum)
      || typeof ref.betriebId !== "string" || !MANDANT_TEIL_MUSTER.test(ref.betriebId)) {
      return Object.freeze({ ok: false, grund: "mandant_fehlt", zuordnungen: Object.freeze([]) });
    }
    const schluessel = `${ref.raum}\u0000${ref.betriebId}\u0000${ref.id}`;
    const treffer = index.get(schluessel);
    if (!treffer) {
      return Object.freeze({ ok: false, grund: "zuordnung_unbekannt_oder_fremder_mandant", zuordnungen: Object.freeze([]) });
    }
    zuordnungen.push(treffer);
  }
  return Object.freeze({ ok: true, grund: null, zuordnungen: Object.freeze(zuordnungen) });
}
