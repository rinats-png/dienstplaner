/* ==========================================================================
   VERTRAGS-LEBENSZYKLUS — Zeitliche Versionierung, Zusatzpositionen, Pilot-/Testphasen
   & Kündigungsbewertung (WR-02: W-R03 + W-R06) — reine Bibliothek, fail-closed

   Wiederverwendet ausschließlich die bestehenden Fachmodule (keine zweite Preis- oder
   Statusmaschine):
   - ../vertragsstatus.mjs (Hashketten-Statusmodell, LOESCHUNG_DURCH_VERTRAGSENDE = false)
   - ../vertragslaufzeit.mjs (Monats-/Jahresabschnitte, kuendigungZum)
   - ../vertragsfristen.mjs (Termine nach Vertragsende, nur Anzeige)
   - ../preise.mjs (PILOT_FREITAGE, testphaseRegel, testphaseZustand, zuCent, preisversion)
   - ../testbetrieb.mjs (TESTTAGE, testphaseTagAusDatum)
   - ../betriebszeit.mjs (BETRIEBSZONE = Europe/Berlin, betriebstag)

   Invarianten:
   - Keine freie Uhr (`Date.now()` / `new Date()` ohne Argument). Alle Stichtage kommen herein.
   - Keine rückwirkende Mutation vergangener Versionen: Jede Version wird tief gefroren und
     über eine SHA-256-Hashkette unveränderlich angehängt.
   - Keine stillschweigende kostenpflichtige Umwandlung nach Ablauf einer 60-Tage-Pilot- oder
     30-Tage-Testphase: Ein Übergang in `aktiv` verlangt stets eine dokumentierte
     `vertraglicheGrundlage`.
   - Einrichtungsgebühren und ausdrückliche Einmalpositionen bleiben separat berechenbar;
     0-EUR-Inklusivpositionen (z. B. Klinik → Pflege) bleiben ausdrücklich erhalten.
   - `LOESCHUNG_DURCH_VERTRAGSENDE = false` bleibt unverändert.
   ========================================================================== */
import { createHash } from "node:crypto";
import { BETRIEBSZONE, betriebstag } from "../betriebszeit.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  FRIST_S9_HINWEIS,
  vertragAnlegen,
  statusWechseln,
  vertragPruefen,
  abrechnungPruefen,
  genehmigteExportVerlaengerungTage,
} from "../vertragsstatus.mjs";
import { JAHRES_MONATE, LAUFZEIT_HINWEIS, laufzeitAm, kuendigungZum } from "../vertragslaufzeit.mjs";
import { vertragsendeFristen } from "../vertragsfristen.mjs";
import {
  AKTUELLE_PREISVERSION,
  PILOT_FREITAGE,
  istTarifUpgrade,
  preisversion,
  preisversionBekannt,
  prozentKaskadeCent,
  tarifVon,
  testphaseRegel,
  testphaseZustand,
  zuCent,
} from "../preise.mjs";
import { TESTTAGE, testphaseTagAusDatum } from "../testbetrieb.mjs";

export { LOESCHUNG_DURCH_VERTRAGSENDE, FRIST_S9_HINWEIS, JAHRES_MONATE };

export const LEBENSZYKLUS_FORMAT = 1;
export const PILOT_TAGE = PILOT_FREITAGE;
export const TEST_TAGE = TESTTAGE;

export const VERTRAGS_AENDERUNG_ARTEN = Object.freeze([
  "initial",
  "tarifwechsel",
  "addon_gebucht",
  "addon_beendet",
  "menge",
  "rabatt",
  "kuendigung",
  "kuendigung_zurueckgenommen",
  "verlaengerung",
  "pilot_umwandlung",
  "sonstige",
]);

export const POSITION_ARTEN = Object.freeze([
  "grundtarif",
  "addon_wiederkehrend",
  "addon_einmalig",
  "einrichtungsgebuehr",
  "rabatt",
]);

export const ABRECHNUNGS_INTERVALL = Object.freeze(["monatlich", "jaehrlich", "einmalig"]);
export const STANDARD_WARN_TAGE = Object.freeze([14, 7, 3, 1, 0]);
export const NACHWEIS_ARTEN = Object.freeze([
  "angebot_bestaetigung",
  "vertrag_unterschrieben",
  "elektronische_annahme",
  "auftrag_schriftlich",
]);

const NULL_HASH = "0".repeat(64);
const HEX64 = /^[0-9a-f]{64}$/;
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MIT_ZEIT_RE = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const KENNUNG_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const DURCH_RE = /^[A-Za-z0-9._:-]{1,80}$/;
const POS_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const TAG_MS = 86_400_000;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

const absage = (code, grund, status = 422) => ({ ok: false, code, grund, status });
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Prüft rekursiv auf Prototype-Pollution-Schlüssel (`__proto__`, `constructor`, `prototype`). */
export function hatVerboteneSchluessel(wert, gesehen = new WeakSet()) {
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    return wert.some((item) => hatVerboteneSchluessel(item, gesehen));
  }
  for (const key of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(key)) return true;
    if (hatVerboteneSchluessel(wert[key], gesehen)) return true;
  }
  return false;
}

/** Friert einen Wert tief ein (Kopie von Objekten/Arrays, keine Seiteneffekte auf Eingaben). */
export function tiefFrieren(wert) {
  if (!wert || typeof wert !== "object") return wert;
  if (Array.isArray(wert)) {
    return Object.freeze(wert.map((item) => tiefFrieren(item)));
  }
  const kopie = {};
  for (const key of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(key)) continue;
    kopie[key] = tiefFrieren(wert[key]);
  }
  return Object.freeze(kopie);
}

/** Kanonische JSON-Serialisierung mit sortierten Schlüsseln (deterministisch für SHA-256). */
export function kanonischJson(wert) {
  if (wert === undefined) return "null";
  if (wert === null || typeof wert !== "object") return JSON.stringify(wert);
  if (Array.isArray(wert)) return `[${wert.map(kanonischJson).join(",")}]`;
  return `{${Object.keys(wert)
    .filter((k) => wert[k] !== undefined && !VERBOTENE_SCHLUESSEL.has(k))
    .sort()
    .map((k) => `${JSON.stringify(k)}:${kanonischJson(wert[k])}`)
    .join(",")}}`;
}

/** SHA-256-Hash über die kanonische JSON-Form (ohne optionales `hash`-Feld). */
export function hashKanonisch(obj) {
  if (!istObjekt(obj)) return NULL_HASH;
  const ohneHash = {};
  for (const key of Object.keys(obj)) {
    if (key !== "hash") ohneHash[key] = obj[key];
  }
  return createHash("sha256").update(kanonischJson(ohneHash)).digest("hex");
}

/** Strenger Kalendertag `JJJJ-MM-TT` (2000..2999), optional aus ISO-Zeitstempel in `Europe/Berlin`. */
export function zuBerlinTag(wert) {
  if (typeof wert !== "string" || !wert) return null;
  const m = TAG_RE.exec(wert);
  if (m) {
    const j = Number(m[1]);
    const mo = Number(m[2]);
    const t = Number(m[3]);
    if (j < 2000 || j > 2999 || mo < 1 || mo > 12 || t < 1 || t > 31) return null;
    const ms = Date.UTC(j, mo - 1, t);
    const d = new Date(ms);
    if (d.getUTCFullYear() !== j || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== t) return null;
    return wert;
  }
  const iso = ISO_MIT_ZEIT_RE.exec(wert);
  if (!iso) return null;
  const datumTeil = zuBerlinTag(iso[1]);
  if (!datumTeil) return null;
  const d = new Date(wert);
  if (!Number.isFinite(d.getTime())) return null;
  try {
    const berlin = betriebstag(d, BETRIEBSZONE);
    return zuBerlinTag(berlin);
  } catch {
    return null;
  }
}

function tagZuUtcMs(tag) {
  const norm = zuBerlinTag(tag);
  if (!norm) return null;
  const [j, mo, t] = norm.split("-").map(Number);
  return Date.UTC(j, mo - 1, t);
}

/** Addiert `tage` (ganzzahlig) kalendergenau (DST-frei auf Europe/Berlin-Tagesebene). */
export function tageAddieren(tag, tage) {
  const ms = tagZuUtcMs(tag);
  if (ms === null || !Number.isInteger(tage)) return null;
  const d = new Date(ms + tage * TAG_MS);
  const j = d.getUTCFullYear();
  if (j < 2000 || j > 2999) return null;
  return d.toISOString().slice(0, 10);
}

/** Kalendertage zwischen `von` und `bis` (`bis - von`). */
export function tageDifferenz(von, bis) {
  const a = tagZuUtcMs(von);
  const b = tagZuUtcMs(bis);
  if (a === null || b === null) return null;
  return Math.round((b - a) / TAG_MS);
}

const vermerkBereinigen = (wert, max = 240) => {
  if (wert === undefined || wert === null || wert === "") return { ok: true, wert: null };
  if (typeof wert !== "string") return absage("VERMERK", "Vermerk muss Text sein.", 422);
  const t = wert.trim();
  if (t.length > max || t.includes("@") || [...t].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) {
    return absage("VERMERK", `Vermerk: höchstens ${max} Zeichen, keine E-Mail-Adressen oder Steuerzeichen.`, 422);
  }
  return { ok: true, wert: t || null };
};

const kennungOk = (k) => typeof k === "string" && KENNUNG_RE.test(k) && !VERBOTENE_SCHLUESSEL.has(k);
const durchOk = (d) => typeof d === "string" && DURCH_RE.test(d);

/** Validiert eine dokumentierte vertragliche Grundlage (Pflicht für kostenpflichtigen Übergang). */
export function grundlageNormalisieren(eingabe) {
  if (eingabe === undefined || eingabe === null) return { ok: true, wert: null };
  if (!istObjekt(eingabe) || hatVerboteneSchluessel(eingabe)) {
    return absage("VERTRAGLICHE_GRUNDLAGE", "Ungültige Struktur der vertraglichen Grundlage.", 422);
  }
  if (!NACHWEIS_ARTEN.includes(eingabe.art)) {
    return absage("VERTRAGLICHE_GRUNDLAGE", `Unbekannte Nachweisart (erwartet: ${NACHWEIS_ARTEN.join(", ")}).`, 422);
  }
  if (!kennungOk(eingabe.referenz)) {
    return absage("VERTRAGLICHE_GRUNDLAGE", "Referenz der vertraglichen Grundlage fehlt oder ist ungültig.", 422);
  }
  const bestaetigtAm = zuBerlinTag(eingabe.bestaetigtAm);
  if (!bestaetigtAm) {
    return absage("VERTRAGLICHE_GRUNDLAGE", "Bestätigungsdatum fehlt oder ist ungültig.", 422);
  }
  if (!durchOk(eingabe.bestaetigtDurch)) {
    return absage("VERTRAGLICHE_GRUNDLAGE", "Kennung der bestätigenden Person/Rolle fehlt.", 422);
  }
  const notizP = vermerkBereinigen(eingabe.vermerk, 200);
  if (!notizP.ok) return notizP;
  return {
    ok: true,
    wert: tiefFrieren({
      art: eingabe.art,
      referenz: eingabe.referenz,
      bestaetigtAm,
      bestaetigtDurch: eingabe.bestaetigtDurch,
      vermerk: notizP.wert,
    }),
  };
}

/** Validiert und normiert eine einzelne Vertrags-/Angebotsposition auf exakte Ganzzahl-Cent. */
export function positionNormalisieren(roh) {
  if (!istObjekt(roh) || hatVerboteneSchluessel(roh)) {
    return absage("POSITION", "Position muss ein gültiges Objekt sein.", 422);
  }
  if (typeof roh.id !== "string" || !POS_ID_RE.test(roh.id) || VERBOTENE_SCHLUESSEL.has(roh.id)) {
    return absage("POSITION_ID", "Positionskennung fehlt oder ist ungültig.", 422);
  }
  if (!POSITION_ARTEN.includes(roh.art)) {
    return absage("POSITION_ART", `Unbekannte Positionsart: ${String(roh.art)}.`, 422);
  }
  if (typeof roh.bezeichnung !== "string" || roh.bezeichnung.trim().length < 2 || roh.bezeichnung.trim().length > 160) {
    return absage("POSITION_BEZEICHNUNG", "Bezeichnung: 2 bis 160 Zeichen.", 422);
  }
  const menge = roh.menge === undefined ? 1 : roh.menge;
  if (!Number.isSafeInteger(menge) || menge < 1 || menge > 100_000) {
    return absage("POSITION_MENGE", "Menge muss eine positive Ganzzahl (1..100000) sein.", 422);
  }

  let einzelpreisCent;
  if (roh.einzelpreisCent !== undefined) {
    if (!Number.isSafeInteger(roh.einzelpreisCent)) {
      return absage("POSITION_PREIS", "einzelpreisCent muss eine Ganzzahl sein.", 422);
    }
    einzelpreisCent = roh.einzelpreisCent;
  } else if (roh.einzelpreisEuro !== undefined) {
    if (typeof roh.einzelpreisEuro !== "number" || !Number.isFinite(roh.einzelpreisEuro)) {
      return absage("POSITION_PREIS", "einzelpreisEuro muss eine endliche Zahl sein.", 422);
    }
    einzelpreisCent = zuCent(roh.einzelpreisEuro);
  } else {
    return absage("POSITION_PREIS", "einzelpreisCent oder einzelpreisEuro ist erforderlich.", 422);
  }

  if (roh.art === "rabatt" && einzelpreisCent > 0) {
    return absage("POSITION_PREIS", "Rabattpositionen dürfen keinen positiven Betrag haben (<= 0 Cent).", 422);
  }
  if (roh.art !== "rabatt" && einzelpreisCent < 0) {
    return absage("POSITION_PREIS", "Negative Beträge sind nur für Rabattpositionen zulässig.", 422);
  }

  const gesamtCent = menge * einzelpreisCent;
  if (!Number.isSafeInteger(gesamtCent)) {
    return absage("POSITION_PREIS", "Positionsbetrag überschreitet sicheren Ganzzahlbereich.", 422);
  }
  if (roh.gesamtCent !== undefined && roh.gesamtCent !== gesamtCent) {
    return absage("POSITION_PREIS", "gesamtCent stimmt nicht mit menge * einzelpreisCent überein.", 422);
  }

  const sollEinmalig = roh.art === "einrichtungsgebuehr" || roh.art === "addon_einmalig";
  const intervall = roh.intervall === undefined ? (sollEinmalig ? "einmalig" : "monatlich") : roh.intervall;
  if (!ABRECHNUNGS_INTERVALL.includes(intervall)) {
    return absage("POSITION_INTERVALL", `Unbekanntes Intervall: ${String(intervall)}.`, 422);
  }
  if (sollEinmalig && intervall !== "einmalig") {
    return absage("POSITION_INTERVALL", `Positionsart „${roh.art}“ muss Intervall „einmalig“ haben.`, 422);
  }

  const inklusiv = roh.inklusiv === true;
  if (inklusiv && einzelpreisCent !== 0) {
    return absage("POSITION_INKLUSIV", "Inklusivpositionen müssen 0 Cent Einzelpreis haben.", 422);
  }

  const kostenpflichtig = inklusiv ? false : (roh.art === "rabatt" ? false : gesamtCent > 0);
  const rabattfaehig = roh.rabattfaehig === undefined
    ? (roh.art === "grundtarif" || roh.art === "addon_wiederkehrend")
    : roh.rabattfaehig === true;
  if (roh.art === "einrichtungsgebuehr" && roh.rabattfaehig === true) {
    return absage("POSITION_RABATTFAEHIG", "Einrichtungsgebühren sind separat und standardmäßig nicht rabattfähig.", 422);
  }
  const phasenBefreit = roh.phasenBefreit === true;
  if (phasenBefreit && roh.art !== "addon_wiederkehrend" && roh.art !== "grundtarif") {
    return absage("POSITION_PHASENBEFREIT", "Nur Grundtarif oder wiederkehrende Branchen-/KI-Pakete dürfen pilotbefreit sein.", 422);
  }

  const quelleHinweis = vermerkBereinigen(roh.quelleHinweis, 160);
  if (!quelleHinweis.ok) return quelleHinweis;

  return {
    ok: true,
    position: tiefFrieren({
      id: roh.id,
      art: roh.art,
      bezeichnung: roh.bezeichnung.trim(),
      menge,
      einzelpreisCent,
      gesamtCent,
      intervall,
      inklusiv,
      kostenpflichtig,
      rabattfaehig,
      ...(phasenBefreit ? { phasenBefreit: true } : {}),
      ...(roh.katalogRef !== undefined && roh.katalogRef !== null ? { katalogRef: String(roh.katalogRef) } : {}),
      quelleHinweis: quelleHinweis.wert,
    }),
  };
}

function positionenListeNormalisieren(rohListe) {
  if (!Array.isArray(rohListe)) return absage("POSITIONEN", "positionen muss ein Array sein.", 422);
  const gesehen = new Set();
  const out = [];
  for (const roh of rohListe) {
    const p = positionNormalisieren(roh);
    if (!p.ok) return p;
    if (gesehen.has(p.position.id)) {
      return absage("POSITION_DUPLIKAT", `Doppelte Positionskennung „${p.position.id}“.`, 422);
    }
    gesehen.add(p.position.id);
    out.push(p.position);
  }
  return { ok: true, positionen: tiefFrieren(out) };
}

function phaseNormalisieren(roh) {
  if (roh === undefined || roh === null) return { ok: true, wert: null };
  if (!istObjekt(roh) || hatVerboteneSchluessel(roh)) {
    return absage("PHASE", "Ungültige Test-/Pilotphasen-Konfiguration.", 422);
  }
  const modus = roh.modus === "pilot" || roh.istPilot === true ? "pilot" : (roh.modus === "regulaer" || roh.istPilot === false ? "regulaer" : null);
  if (!modus) return absage("PHASE_MODUS", "Phasenmodus muss „pilot“ oder „regulaer“ sein.", 422);
  const startDatum = zuBerlinTag(roh.startDatum);
  if (!startDatum) return absage("PHASE_DATUM", "Startdatum der Test-/Pilotphase fehlt oder ist ungültig.", 422);
  const regel = testphaseRegel({ modus });
  const endDatum = tageAddieren(startDatum, regel.tage - 1);
  if (!endDatum) return absage("PHASE_DATUM", "Enddatum der Test-/Pilotphase liegt außerhalb des gültigen Bereichs.", 422);
  let warnTage = STANDARD_WARN_TAGE;
  if (roh.warnTage !== undefined) {
    if (!Array.isArray(roh.warnTage) || roh.warnTage.some((n) => !Number.isInteger(n) || n < 0 || n > regel.tage)) {
      return absage("PHASE_WARNTAGE", "warnTage müssen Ganzzahlen zwischen 0 und der Phasendauer sein.", 422);
    }
    warnTage = Object.freeze([...new Set(roh.warnTage)].sort((a, b) => b - a));
  }
  return {
    ok: true,
    wert: tiefFrieren({
      modus,
      tage: regel.tage,
      startDatum,
      endDatum,
      warnTage,
      automatischeUmwandlung: false,
    }),
  };
}

/**
 * Berechnet exakte Ganzzahl-Cent-Summen über Positionslisten unter Berücksichtigung
 * einer aktiven 60-Tage-Pilot- oder 30-Tage-Testphase (Einrichtungsgebühren & Einmalposten
 * bleiben stets separat berechenbar; 0-EUR-Inklusivposten bleiben sichtbar erhalten).
 */
export function positionenSummenBerechnen(positionen, { phaseAktiv = false, phaseModus = null, rabattProzent = 0 } = {}) {
  const regel = phaseAktiv && phaseModus ? testphaseRegel({ modus: phaseModus }) : null;
  let wiederkehrendMonatCent = 0;
  let wiederkehrendJahrCent = 0;
  let einmaligCent = 0;
  let einrichtungsgebuehrCent = 0;
  let rabattBasisMonatCent = 0;
  let rabattBasisJahrCent = 0;
  let positionsRabattMonatCent = 0;
  let positionsRabattJahrCent = 0;
  let positionsRabattEinmaligCent = 0;
  const inklusivPositionen = [];
  const kostenfreiePositionen = [];
  const kostenpflichtigePositionen = [];

  for (const pos of positionen) {
    const gesamtCent = Number.isSafeInteger(pos.gesamtCent)
      ? pos.gesamtCent
      : (pos.menge ?? 1) * pos.einzelpreisCent;
    const istRabattfaehig = pos.rabattfaehig === undefined
      ? (pos.art === "grundtarif" || pos.art === "addon_wiederkehrend")
      : pos.rabattfaehig === true;
    if (pos.inklusiv === true || pos.einzelpreisCent === 0) {
      inklusivPositionen.push(pos);
      kostenfreiePositionen.push(pos);
      continue;
    }
    if (pos.art === "rabatt") {
      if (pos.intervall === "einmalig") positionsRabattEinmaligCent += gesamtCent;
      else if (pos.intervall === "jaehrlich") positionsRabattJahrCent += gesamtCent;
      else positionsRabattMonatCent += gesamtCent;
      kostenfreiePositionen.push(pos);
      continue;
    }

    let phasenFrei = false;
    if (regel) {
      if (pos.art === "grundtarif" && regel.grundtarifKostenlos) phasenFrei = true;
      else if (pos.art === "addon_wiederkehrend" && regel.ausgewaehltePaketeKostenlos && pos.phasenBefreit === true) phasenFrei = true;
      /* Nicht pilotbefreite Zusatzpositionen (Branding, SSO, Spezialberichte, Premium-Support),
         Einrichtungsgebühren & Einmalposten bleiben auch in der Pilotphase berechenbar! */
    }

    if (phasenFrei) {
      kostenfreiePositionen.push(pos);
      continue;
    }

    kostenpflichtigePositionen.push(pos);
    if (pos.art === "einrichtungsgebuehr") {
      einrichtungsgebuehrCent += gesamtCent;
    } else if (pos.intervall === "einmalig") {
      einmaligCent += gesamtCent;
    } else if (pos.intervall === "jaehrlich") {
      wiederkehrendJahrCent += gesamtCent;
      if (istRabattfaehig) rabattBasisJahrCent += gesamtCent;
    } else {
      wiederkehrendMonatCent += gesamtCent;
      if (istRabattfaehig) rabattBasisMonatCent += gesamtCent;
    }
  }

  const effRabattPct = Number.isFinite(rabattProzent) && rabattProzent > 0 && rabattProzent <= 100 ? rabattProzent : 0;
  const kaskadeMonat = effRabattPct > 0 ? prozentKaskadeCent(rabattBasisMonatCent, [effRabattPct]).rabattCent : 0;
  const kaskadeJahr = effRabattPct > 0 ? prozentKaskadeCent(rabattBasisJahrCent, [effRabattPct]).rabattCent : 0;

  const rabattMonatCent = kaskadeMonat + Math.abs(positionsRabattMonatCent);
  const rabattJahrCent = kaskadeJahr + Math.abs(positionsRabattJahrCent);
  const rabattEinmaligCent = Math.abs(positionsRabattEinmaligCent);

  const nettoMonatCent = Math.max(0, wiederkehrendMonatCent - rabattMonatCent);
  const nettoJahrCent = Math.max(0, wiederkehrendJahrCent - rabattJahrCent);
  const nettoEinmaligOhneEinrichtungCent = Math.max(0, einmaligCent - rabattEinmaligCent);
  const gesamtEinmaligCent = nettoEinmaligOhneEinrichtungCent + einrichtungsgebuehrCent;

  return tiefFrieren({
    wiederkehrendMonatCent,
    wiederkehrendJahrCent,
    einmaligCent,
    einrichtungsgebuehrCent,
    rabattMonatCent,
    rabattJahrCent,
    rabattEinmaligCent,
    rabattCent: rabattMonatCent + rabattJahrCent + rabattEinmaligCent,
    nettoMonatCent,
    nettoJahrCent,
    gesamtEinmaligCent,
    inklusivPositionen,
    kostenfreiePositionen,
    kostenpflichtigePositionen,
  });
}

function versionHashBerechnen(v) {
  return hashKanonisch({
    version: v.version,
    gueltigAb: v.gueltigAb,
    gueltigBis: v.gueltigBis,
    erstelltAm: v.erstelltAm,
    erstelltDurch: v.erstelltDurch,
    grund: v.grund,
    vermerk: v.vermerk,
    tarifId: v.tarifId,
    preisversion: v.preisversion,
    zahlweise: v.zahlweise,
    jahresAb: v.jahresAb,
    standorte: v.standorte,
    planer: v.planer,
    positionen: v.positionen,
    rabattProzent: v.rabattProzent,
    phase: v.phase,
    geplanterStatus: v.geplanterStatus,
    vertragsendeAm: v.vertragsendeAm,
    kuendigungsfristTage: v.kuendigungsfristTage,
    angebotRef: v.angebotRef,
    vertraglicheGrundlage: v.vertraglicheGrundlage,
    vertragBasisHash: v.vertragBasis.historie[v.vertragBasis.historie.length - 1].hash,
    vorherHash: v.vorherHash,
  });
}

/**
 * Legt einen neuen zeitlich versionierten Vertrag (Version 1) an.
 * Reused `vertragAnlegen` (+ optional `statusWechseln` bei dokumentierter `vertraglicheGrundlage`).
 */
export function vertragsLebenszyklusAnlegen(eingabe) {
  if (!istObjekt(eingabe) || hatVerboteneSchluessel(eingabe)) {
    return absage("ANGABEN", "Ungültige Vertragseingabe.", 400);
  }
  const erstelltAm = zuBerlinTag(eingabe.erstelltAm);
  const gueltigAb = zuBerlinTag(eingabe.gueltigAb ?? eingabe.vertragsbeginn ?? eingabe.erstelltAm);
  if (!erstelltAm || !gueltigAb) {
    return absage("DATUM", "erstelltAm und gueltigAb müssen gültige Europe/Berlin-Daten sein.", 422);
  }
  let gueltigBis = null;
  if (eingabe.gueltigBis !== undefined && eingabe.gueltigBis !== null) {
    gueltigBis = zuBerlinTag(eingabe.gueltigBis);
    if (!gueltigBis || gueltigBis < gueltigAb) {
      return absage("DATUM", "gueltigBis ist ungültig oder liegt vor gueltigAb.", 422);
    }
  }
  if (!durchOk(eingabe.durch)) {
    return absage("DURCH", "Kennung der anlegenden Rolle fehlt.", 400);
  }

  const pvId = eingabe.preisversion ?? AKTUELLE_PREISVERSION;
  if (typeof pvId !== "string" || !preisversionBekannt(pvId)) {
    return absage("PREISVERSION", `Unbekannte Preisversion „${String(pvId)}“.`, 422);
  }
  const pv = preisversion(pvId);

  const tarifId = eingabe.tarifId;
  if (typeof tarifId !== "string" || !kennungOk(tarifId)) {
    return absage("TARIF", "tarifId fehlt oder ist ungültig.", 422);
  }
  const sonderTarif = tarifId === "corporate" || tarifId === "individual";
  if (!sonderTarif && !tarifVon(pv, tarifId)) {
    return absage("TARIF", `Unbekannter Tarif „${tarifId}“ in Preisversion ${pvId}.`, 422);
  }

  const zahlweise = eingabe.zahlweise ?? "monat";
  if (zahlweise !== "monat" && zahlweise !== "jahr") {
    return absage("ZAHLWEISE", "zahlweise muss „monat“ oder „jahr“ sein.", 422);
  }
  let jahresAb = null;
  if (eingabe.jahresAb !== undefined && eingabe.jahresAb !== null) {
    jahresAb = zuBerlinTag(eingabe.jahresAb);
    if (!jahresAb || jahresAb < gueltigAb) {
      return absage("DATUM", "jahresAb ist ungültig oder liegt vor gueltigAb.", 422);
    }
  } else if (zahlweise === "jahr") {
    jahresAb = gueltigAb;
  }

  const standorte = eingabe.standorte ?? 1;
  const planer = eingabe.planer ?? 1;
  if (!Number.isSafeInteger(standorte) || standorte < 1 || !Number.isSafeInteger(planer) || planer < 1) {
    return absage("MENGE", "standorte und planer müssen positive Ganzzahlen sein.", 422);
  }

  const rabattProzent = eingabe.rabattProzent ?? 0;
  if (typeof rabattProzent !== "number" || !Number.isFinite(rabattProzent) || rabattProzent < 0 || rabattProzent > 100) {
    return absage("RABATT", "rabattProzent muss zwischen 0 und 100 liegen.", 422);
  }

  let kuendigungsfristTage = null;
  if (eingabe.kuendigungsfristTage !== undefined && eingabe.kuendigungsfristTage !== null) {
    if (!Number.isSafeInteger(eingabe.kuendigungsfristTage) || eingabe.kuendigungsfristTage < 0 || eingabe.kuendigungsfristTage > 365) {
      return absage("KUENDIGUNGSFRIST", "kuendigungsfristTage muss eine Ganzzahl (0..365) sein.", 422);
    }
    kuendigungsfristTage = eingabe.kuendigungsfristTage;
  }

  const phaseP = phaseNormalisieren(eingabe.phase);
  if (!phaseP.ok) return phaseP;

  const grundlageP = grundlageNormalisieren(eingabe.vertraglicheGrundlage);
  if (!grundlageP.ok) return grundlageP;

  const vermerkP = vermerkBereinigen(eingabe.vermerk);
  if (!vermerkP.ok) return vermerkP;

  const posP = positionenListeNormalisieren(eingabe.positionen ?? []);
  if (!posP.ok) return posP;

  let angebotRef = null;
  if (eingabe.angebotRef !== undefined && eingabe.angebotRef !== null) {
    if (!istObjekt(eingabe.angebotRef) || hatVerboteneSchluessel(eingabe.angebotRef)
      || !kennungOk(eingabe.angebotRef.angebotId)
      || !Number.isSafeInteger(eingabe.angebotRef.angebotVersion) || eingabe.angebotRef.angebotVersion < 1
      || (eingabe.angebotRef.angebotHash !== undefined && !HEX64.test(eingabe.angebotRef.angebotHash))) {
      return absage("ANGEBOT_REF", "angebotRef ist ungültig.", 422);
    }
    angebotRef = tiefFrieren({
      angebotId: eingabe.angebotRef.angebotId,
      angebotVersion: eingabe.angebotRef.angebotVersion,
      angebotHash: eingabe.angebotRef.angebotHash ?? null,
    });
  }

  const startStatus = eingabe.startStatus ?? (phaseP.wert ? "testbetrieb" : (grundlageP.wert ? "testbetrieb" : "entwurf"));
  const angelegt = vertragAnlegen({
    raum: eingabe.raum,
    mandantId: eingabe.mandantId,
    heute: erstelltAm,
    durch: eingabe.durch,
    kaufmaennischeRef: eingabe.kaufmaennischeRef ?? null,
    kundenId: eingabe.kundenId ?? null,
    vertragsId: eingabe.vertragsId ?? null,
    startStatus: startStatus === "aktiv" ? "testbetrieb" : startStatus,
  });
  if (!angelegt.ok) return angelegt;

  let vertragBasis = angelegt.vertrag;
  let geplanterStatus = null;
  if (eingabe.startStatus === "aktiv" || (!phaseP.wert && grundlageP.wert && eingabe.sofortAktiv !== false)) {
    if (!grundlageP.wert) {
      return absage("VERTRAGLICHE_GRUNDLAGE_FEHLT", "Aktivierung ohne dokumentierte vertragliche Grundlage ist unzulässig.", 409);
    }
    if (gueltigAb <= erstelltAm) {
      const aktiv = statusWechseln(vertragBasis, {
        nach: "aktiv",
        am: erstelltAm,
        heute: erstelltAm,
        durch: eingabe.durch,
        vertragsbeginn: gueltigAb,
        vermerk: vermerkP.wert ?? `Aktivierung auf Grundlage ${grundlageP.wert.referenz}`,
      });
      if (!aktiv.ok) return aktiv;
      vertragBasis = aktiv.vertrag;
    } else {
      geplanterStatus = "aktiv";
    }
  }

  const rohVersion = {
    version: 1,
    gueltigAb,
    gueltigBis,
    erstelltAm,
    erstelltDurch: eingabe.durch,
    grund: "initial",
    vermerk: vermerkP.wert,
    tarifId,
    preisversion: pvId,
    zahlweise,
    jahresAb,
    standorte,
    planer,
    positionen: posP.positionen,
    rabattProzent,
    phase: phaseP.wert,
    geplanterStatus,
    vertragsendeAm: null,
    kuendigungsfristTage,
    angebotRef,
    vertraglicheGrundlage: grundlageP.wert,
    vertragBasis,
    vorherHash: NULL_HASH,
  };
  const v1 = tiefFrieren({ ...rohVersion, hash: versionHashBerechnen(rohVersion) });

  return {
    ok: true,
    lebenszyklus: tiefFrieren({
      format: LEBENSZYKLUS_FORMAT,
      raum: eingabe.raum,
      mandantId: eingabe.mandantId,
      kundenId: eingabe.kundenId ?? null,
      vertragsId: eingabe.vertragsId ?? null,
      loeschungDurchVertragsende: LOESCHUNG_DURCH_VERTRAGSENDE,
      versionen: [v1],
    }),
  };
}

/** Prüft die Unversehrtheit eines Lebenszyklus (Hashkette, keine Überlappungen, Statuskette). */
export function lebenszyklusPruefen(lz) {
  if (!istObjekt(lz) || hatVerboteneSchluessel(lz) || lz.format !== LEBENSZYKLUS_FORMAT) {
    return absage("LEBENSZYKLUS_UNGUELTIG", "Unbekanntes oder beschädigtes Vertragsformat.", 503);
  }
  if (lz.loeschungDurchVertragsende !== false) {
    return absage("LOESCHUNG_VERBOTEN", "LOESCHUNG_DURCH_VERTRAGSENDE muss strikt false sein.", 503);
  }
  if (!Array.isArray(lz.versionen) || lz.versionen.length === 0) {
    return absage("LEBENSZYKLUS_UNGUELTIG", "Keine Vertragsversionen vorhanden.", 503);
  }
  let vorherHash = NULL_HASH;
  let vorherAb = null;
  let vorherBis = null;
  for (let i = 0; i < lz.versionen.length; i += 1) {
    const v = lz.versionen[i];
    if (!istObjekt(v) || hatVerboteneSchluessel(v)) {
      return absage("VERSION_UNGUELTIG", `Version ${i + 1} ist ungültig.`, 503);
    }
    if (v.version !== i + 1 || v.vorherHash !== vorherHash) {
      return absage("HASHKETTE_GEBROCHEN", `Hashkette in Version ${i + 1} unterbrochen.`, 503);
    }
    if (!vertragPruefen(v.vertragBasis).ok) {
      return absage("VERTRAG_UNGUELTIG", `Basis-Vertragsstatus in Version ${i + 1} nicht unversehrt.`, 503);
    }
    if (v.vertragBasis.raum !== lz.raum || v.vertragBasis.mandantId !== lz.mandantId) {
      return absage("VERTRAG_UNGUELTIG", `Mandantenabweichung in Version ${i + 1}.`, 503);
    }
    if (!zuBerlinTag(v.gueltigAb) || (v.gueltigBis !== null && (!zuBerlinTag(v.gueltigBis) || v.gueltigBis < v.gueltigAb))) {
      return absage("DATUM_UNGUELTIG", `Ungültiger Zeitraum in Version ${i + 1}.`, 503);
    }
    if (vorherAb !== null && (v.gueltigAb < vorherAb || (v.gueltigAb === vorherAb && v.grund !== "tarifwechsel"))) {
      return absage("UEBERLAPPUNG", `Version ${i + 1} beginnt nicht strikt nach Version ${i}.`, 409);
    }
    if (vorherBis !== null && v.gueltigAb <= vorherBis && v.grund !== "kuendigung_zurueckgenommen") {
      return absage("UEBERLAPPUNG", `Version ${i + 1} überlappt das Enddatum von Version ${i}.`, 409);
    }
    const sollHash = versionHashBerechnen(v);
    if (v.hash !== sollHash) {
      return absage("HASH_ABWEICHUNG", `Prüfsumme von Version ${i + 1} stimmt nicht.`, 503);
    }
    vorherHash = v.hash;
    vorherAb = v.gueltigAb;
    vorherBis = v.gueltigBis;
  }
  return { ok: true };
}

/**
 * Plant bzw. bucht eine neue unveränderliche Vertragsversion (`v(n+1)`), ohne vergangene
 * Versionen jemals zu verändern. Rückwirkende Änderungen (`gueltigAb < heute`) sind gesperrt.
 */
export function vertragsAenderungPlanen(lz, aenderung) {
  const pruef = lebenszyklusPruefen(lz);
  if (!pruef.ok) return pruef;
  if (!istObjekt(aenderung) || hatVerboteneSchluessel(aenderung)) {
    return absage("ANGABEN", "Ungültige Änderungsangaben.", 400);
  }
  const heute = zuBerlinTag(aenderung.heute ?? aenderung.erstelltAm);
  const gueltigAb = zuBerlinTag(aenderung.gueltigAb);
  if (!heute || !gueltigAb) {
    return absage("DATUM", "heute und gueltigAb müssen gültige Europe/Berlin-Daten sein.", 422);
  }
  if (gueltigAb < heute) {
    return absage("RUECKWIRKEND_GESPERRT", "Rückwirkende Vertragsänderungen sind unzulässig; Vergangenheit bleibt unverändert.", 422);
  }
  if (!durchOk(aenderung.durch)) {
    return absage("DURCH", "Kennung der ändernden Rolle fehlt.", 400);
  }
  if (!VERTRAGS_AENDERUNG_ARTEN.includes(aenderung.grund) || aenderung.grund === "initial") {
    return absage("GRUND", `Ungültiger Änderungsgrund: ${String(aenderung.grund)}.`, 422);
  }

  const letzte = lz.versionen[lz.versionen.length - 1];
  const zielPvId = aenderung.preisversion ?? letzte.preisversion;
  const zielTarifId = aenderung.tarifId ?? letzte.tarifId;
  const gleichtagUpgrade = gueltigAb === letzte.gueltigAb
    && aenderung.grund === "tarifwechsel"
    && aenderung.sofort === true
    && typeof zielPvId === "string"
    && preisversionBekannt(zielPvId)
    && istTarifUpgrade(zielPvId, letzte.tarifId, zielTarifId);
  if (gueltigAb < letzte.gueltigAb || (gueltigAb === letzte.gueltigAb && !gleichtagUpgrade)) {
    return absage("UEBERLAPPUNG", `gueltigAb (${gueltigAb}) muss strikt nach dem Beginn der letzten Version (${letzte.gueltigAb}) liegen.`, 409);
  }
  if (letzte.gueltigBis !== null && gueltigAb <= letzte.gueltigBis && aenderung.grund !== "kuendigung_zurueckgenommen") {
    return absage("UEBERLAPPUNG", `gueltigAb (${gueltigAb}) überlappt das gesetzte Enddatum (${letzte.gueltigBis}).`, 409);
  }

  let gueltigBis = letzte.gueltigBis;
  if (aenderung.gueltigBis !== undefined) {
    if (aenderung.gueltigBis === null) {
      gueltigBis = null;
    } else {
      const gb = zuBerlinTag(aenderung.gueltigBis);
      if (!gb || gb < gueltigAb) {
        return absage("DATUM", "gueltigBis ist ungültig oder liegt vor gueltigAb.", 422);
      }
      gueltigBis = gb;
    }
  }

  const vermerkP = vermerkBereinigen(aenderung.vermerk);
  if (!vermerkP.ok) return vermerkP;

  const pvId = aenderung.preisversion ?? letzte.preisversion;
  if (typeof pvId !== "string" || !preisversionBekannt(pvId)) {
    return absage("PREISVERSION", `Unbekannte Preisversion „${String(pvId)}“.`, 422);
  }
  const pv = preisversion(pvId);
  const tarifId = aenderung.tarifId ?? letzte.tarifId;
  const sonderTarif = tarifId === "corporate" || tarifId === "individual";
  if (!kennungOk(tarifId) || (!sonderTarif && !tarifVon(pv, tarifId))) {
    return absage("TARIF", `Unbekannter Tarif „${String(tarifId)}“ in Preisversion ${pvId}.`, 422);
  }

  const zahlweise = aenderung.zahlweise ?? letzte.zahlweise;
  if (zahlweise !== "monat" && zahlweise !== "jahr") {
    return absage("ZAHLWEISE", "zahlweise muss „monat“ oder „jahr“ sein.", 422);
  }
  let jahresAb = aenderung.jahresAb === undefined ? letzte.jahresAb : (aenderung.jahresAb === null ? null : zuBerlinTag(aenderung.jahresAb));
  if (aenderung.jahresAb !== undefined && aenderung.jahresAb !== null && !jahresAb) {
    return absage("DATUM", "jahresAb ist ungültig.", 422);
  }
  if (aenderung.grund === "verlaengerung" && zahlweise === "jahr" && aenderung.jahresAb === undefined) {
    jahresAb = gueltigAb;
  }

  const standorte = aenderung.standorte ?? letzte.standorte;
  const planer = aenderung.planer ?? letzte.planer;
  if (!Number.isSafeInteger(standorte) || standorte < 1 || !Number.isSafeInteger(planer) || planer < 1) {
    return absage("MENGE", "standorte und planer müssen positive Ganzzahlen sein.", 422);
  }
  const rabattProzent = aenderung.rabattProzent ?? letzte.rabattProzent;
  if (typeof rabattProzent !== "number" || !Number.isFinite(rabattProzent) || rabattProzent < 0 || rabattProzent > 100) {
    return absage("RABATT", "rabattProzent muss zwischen 0 und 100 liegen.", 422);
  }

  /* Positionen fortschreiben (0-EUR-Inklusivpositionen bleiben erhalten, sofern nicht ausdrücklich beendet). */
  let positionen = [...letzte.positionen];
  if (Array.isArray(aenderung.positionenEntfernen)) {
    const entfernen = new Set(aenderung.positionenEntfernen);
    positionen = positionen.filter((p) => !entfernen.has(p.id));
  }
  if (aenderung.positionenHinzufuegen !== undefined) {
    const hinzP = positionenListeNormalisieren(aenderung.positionenHinzufuegen);
    if (!hinzP.ok) return hinzP;
    const existIds = new Set(positionen.map((p) => p.id));
    for (const neuPos of hinzP.positionen) {
      if (existIds.has(neuPos.id)) {
        positionen = positionen.map((p) => (p.id === neuPos.id ? neuPos : p));
      } else {
        positionen.push(neuPos);
      }
    }
  }
  if (aenderung.positionenErsetzen !== undefined) {
    const ersP = positionenListeNormalisieren(aenderung.positionenErsetzen);
    if (!ersP.ok) return ersP;
    positionen = [...ersP.positionen];
  }
  const frozenPositionen = tiefFrieren(positionen);

  let grundlage = letzte.vertraglicheGrundlage;
  if (aenderung.vertraglicheGrundlage !== undefined) {
    const gP = grundlageNormalisieren(aenderung.vertraglicheGrundlage);
    if (!gP.ok) return gP;
    grundlage = gP.wert;
  }

  let kuendigungsfristTage = letzte.kuendigungsfristTage;
  if (aenderung.kuendigungsfristTage !== undefined) {
    if (aenderung.kuendigungsfristTage !== null
      && (!Number.isSafeInteger(aenderung.kuendigungsfristTage) || aenderung.kuendigungsfristTage < 0 || aenderung.kuendigungsfristTage > 365)) {
      return absage("KUENDIGUNGSFRIST", "kuendigungsfristTage muss null oder eine Ganzzahl (0..365) sein.", 422);
    }
    kuendigungsfristTage = aenderung.kuendigungsfristTage;
  }

  let vertragBasis = letzte.vertragBasis;
  let geplanterStatus = letzte.geplanterStatus;
  let vertragsendeAm = letzte.vertragsendeAm;
  let phase = letzte.phase;

  if (aenderung.phase !== undefined) {
    return absage(
      "PHASE_NICHT_AENDERBAR",
      "Die Laufzeit einer Test- oder Pilotphase wird über diesen Änderungsweg nicht stillschweigend verändert.",
      422,
    );
  }

  if (aenderung.grund === "pilot_umwandlung") {
    if (vertragBasis.status !== "testbetrieb") {
      return absage(
        "UEBERGANG",
        `Pilotumwandlung erfordert Status „testbetrieb“ (aktuell: „${vertragBasis.status}“).`,
        409,
      );
    }
    if (letzte.phase?.beendetDurchUmwandlungAm || letzte.geplanterStatus === "aktiv") {
      return absage(
        "UEBERGANG",
        "Eine Pilotumwandlung wurde bereits ausgeführt oder vorgemerkt.",
        409,
      );
    }
    if (!grundlage) {
      return absage(
        "VERTRAGLICHE_GRUNDLAGE_FEHLT",
        "Kostenpflichtige Umwandlung nach Pilot-/Testphase ohne dokumentierte vertragliche Grundlage ist gesperrt.",
        409,
      );
    }
    phase = letzte.phase ? tiefFrieren({ ...letzte.phase, beendetDurchUmwandlungAm: gueltigAb }) : null;
    if (gueltigAb <= heute) {
      const aktiv = statusWechseln(vertragBasis, {
        nach: "aktiv",
        am: heute,
        heute,
        durch: aenderung.durch,
        vertragsbeginn: gueltigAb,
        vermerk: vermerkP.wert ?? `Pilotumwandlung mit Grundlage ${grundlage.referenz}`,
      });
      if (!aktiv.ok) return aktiv;
      vertragBasis = aktiv.vertrag;
      geplanterStatus = null;
    } else {
      geplanterStatus = "aktiv";
    }
  } else if (aenderung.grund === "kuendigung") {
    const ende = zuBerlinTag(aenderung.vertragsendeAm ?? gueltigBis);
    if (!ende || ende < gueltigAb) {
      return absage("DATUM", "vertragsendeAm fehlt oder liegt vor gueltigAb.", 422);
    }
    vertragsendeAm = ende;
    gueltigBis = ende;
    if ((vertragBasis.status === "aktiv" || vertragBasis.status === "pausiert") && gueltigAb <= heute) {
      const gek = statusWechseln(vertragBasis, {
        nach: "gekuendigt",
        am: gueltigAb,
        heute,
        durch: aenderung.durch,
        vertragsendeAm: ende,
        vermerk: vermerkP.wert ?? "Ordentliche Kündigung vorgemerkt",
      });
      if (!gek.ok) return gek;
      vertragBasis = gek.vertrag;
    } else {
      geplanterStatus = "gekuendigt";
    }
  } else if (aenderung.grund === "kuendigung_zurueckgenommen") {
    if (vertragBasis.status !== "gekuendigt" && letzte.geplanterStatus !== "gekuendigt") {
      return absage("KEINE_OFFENE_KUENDIGUNG", "Keine offene oder geplante Kündigung zur Rücknahme vorhanden.", 409);
    }
    if ((typeof letzte.vertragsendeAm === "string" && heute >= letzte.vertragsendeAm)
      || (typeof vertragBasis.vertragsendeAm === "string" && heute >= vertragBasis.vertragsendeAm)) {
      return absage("STICHTAG_ERREICHT", "Das Vertragsende ist bereits erreicht; die Kündigung kann nicht mehr zurückgenommen werden.", 409);
    }
    vertragsendeAm = null;
    gueltigBis = null;
    if (vertragBasis.status === "gekuendigt" && gueltigAb <= heute) {
      const rueck = statusWechseln(vertragBasis, {
        nach: "aktiv",
        am: gueltigAb,
        heute,
        durch: aenderung.durch,
        vermerk: vermerkP.wert ?? "Kündigung zurückgenommen",
      });
      if (!rueck.ok) return rueck;
      vertragBasis = rueck.vertrag;
    }
    geplanterStatus = null;
  }

  const rohVersion = {
    version: letzte.version + 1,
    gueltigAb,
    gueltigBis,
    erstelltAm: heute,
    erstelltDurch: aenderung.durch,
    grund: aenderung.grund,
    vermerk: vermerkP.wert,
    tarifId,
    preisversion: pvId,
    zahlweise,
    jahresAb,
    standorte,
    planer,
    positionen: frozenPositionen,
    rabattProzent,
    phase,
    geplanterStatus,
    vertragsendeAm,
    kuendigungsfristTage,
    angebotRef: letzte.angebotRef,
    vertraglicheGrundlage: grundlage,
    vertragBasis,
    vorherHash: letzte.hash,
  };
  const neuVersion = tiefFrieren({ ...rohVersion, hash: versionHashBerechnen(rohVersion) });

  return {
    ok: true,
    version: neuVersion,
    lebenszyklus: tiefFrieren({
      ...lz,
      versionen: [...lz.versionen, neuVersion],
    }),
  };
}

/**
 * Historische oder zukünftige Stichtagsabfrage — liefert exakt die an `datum` (Europe/Berlin)
 * wirksame unveränderte Version inkl. Laufzeitabschnitt, Positionssummen & Nachvertragsfristen.
 */
export function vertragStandAm(lz, datum) {
  const pruef = lebenszyklusPruefen(lz);
  if (!pruef.ok) return pruef;
  const tag = zuBerlinTag(datum);
  if (!tag) return absage("DATUM", "Ungültiger Stichtag.", 422);

  let treffer = null;
  let folgeVersion = null;
  for (let i = 0; i < lz.versionen.length; i += 1) {
    const v = lz.versionen[i];
    const naechste = lz.versionen[i + 1] ?? null;
    if (naechste && naechste.gueltigAb === v.gueltigAb) continue;
    const abgeleitetBis = naechste ? tageAddieren(naechste.gueltigAb, -1) : null;
    const effektivBis = v.gueltigBis && abgeleitetBis
      ? (v.gueltigBis < abgeleitetBis ? v.gueltigBis : abgeleitetBis)
      : (v.gueltigBis ?? abgeleitetBis);
    if (tag >= v.gueltigAb && (effektivBis === null || tag <= effektivBis)) {
      treffer = { v, effektivBis };
      folgeVersion = naechste;
      break;
    }
  }
  if (!treffer) {
    return absage("KEIN_GUELTIGER_STAND", `Am Stichtag ${tag} ist keine Vertragsversion wirksam.`, 404);
  }
  const { v, effektivBis } = treffer;
  const phaseStatus = pilotStatusFuerVersion(v, tag);
  const summen = positionenSummenBerechnen(v.positionen, {
    phaseAktiv: phaseStatus.aktiv,
    phaseModus: phaseStatus.modus,
    rabattProzent: v.rabattProzent,
  });
  const laufzeit = laufzeitAm({ vertragsbeginn: lz.versionen[0].gueltigAb, jahresAb: v.jahresAb }, tag);
  const fristen = v.vertragsendeAm
    ? vertragsendeFristen(v.vertragsendeAm, tag, genehmigteExportVerlaengerungTage(v.vertragBasis))
    : null;

  return tiefFrieren({
    ok: true,
    stichtag: tag,
    version: v,
    effektivGueltigAb: v.gueltigAb,
    effektivGueltigBis: effektivBis,
    hatNachfolgeVersion: folgeVersion !== null,
    laufzeit,
    phaseStatus,
    summen,
    fristen,
    abrechnungErlaubt: (v.phase?.modus === "pilot" && !v.phase.beendetDurchUmwandlungAm)
      ? false
      : (phaseStatus.hatPhase && phaseStatus.abgelaufen
        ? (abrechnungPruefen(v.vertragBasis).ok || (v.geplanterStatus === "aktiv" && !!v.vertraglicheGrundlage))
        : (v.geplanterStatus === "aktiv" ? !!v.vertraglicheGrundlage : abrechnungPruefen(v.vertragBasis).ok)),
    loeschung: LOESCHUNG_DURCH_VERTRAGSENDE,
    hinweis: FRIST_S9_HINWEIS,
  });
}

function pilotStatusFuerVersion(v, stichtag) {
  if (!v.phase) {
    return tiefFrieren({
      hatPhase: false,
      modus: null,
      regel: null,
      startDatum: null,
      endDatum: null,
      tagNr: null,
      restTage: null,
      aktiv: false,
      abgelaufen: false,
      warnstufe: "keine",
      warnung: null,
      automatischeUmwandlung: false,
      bezahlterUebergangErlaubt: !!v.vertraglicheGrundlage,
      umwandlungsSperrgrund: v.vertraglicheGrundlage ? null : "VERTRAGLICHE_GRUNDLAGE_FEHLT",
    });
  }
  const umgewandeltAm = v.phase.beendetDurchUmwandlungAm ?? null;
  const tagNr = testphaseTagAusDatum(v.phase.startDatum, stichtag);
  const zustand = testphaseZustand({ modus: v.phase.modus, tagNr });
  const aktiv = !umgewandeltAm && zustand.aktiv;
  const abgelaufen = !umgewandeltAm && zustand.abgelaufen;

  let warnstufe = "keine";
  let warnung = null;
  if (umgewandeltAm) {
    warnstufe = "umgewandelt";
  } else if (abgelaufen) {
    warnstufe = "abgelaufen";
    warnung = {
      code: v.phase.modus === "pilot" ? "PILOT_ABGELAUFEN" : "TEST_ABGELAUFEN",
      restTage: 0,
      endDatum: v.phase.endDatum,
      text: `${v.phase.modus === "pilot" ? "60-Tage-Pilotphase" : "30-Tage-Testphase"} abgelaufen; keine automatische kostenpflichtige Umwandlung.`,
    };
  } else if (aktiv && zustand.restTage !== null) {
    const grenze = v.phase.warnTage.find((t) => zustand.restTage <= t);
    if (zustand.restTage === 0) {
      warnstufe = "ablauf_heute";
      warnung = {
        code: v.phase.modus === "pilot" ? "PILOT_ENDET_HEUTE" : "TEST_ENDET_HEUTE",
        restTage: 0,
        endDatum: v.phase.endDatum,
        text: `${v.phase.modus === "pilot" ? "60-Tage-Pilotphase" : "30-Tage-Testphase"} endet heute (${v.phase.endDatum}); bezahlte Fortführung nur mit Vertragsgrundlage.`,
      };
    } else if (grenze !== undefined) {
      warnstufe = "bald_ablaufend";
      warnung = {
        code: v.phase.modus === "pilot" ? "PILOT_BALD_ABGELAUFEN" : "TEST_BALD_ABGELAUFEN",
        restTage: zustand.restTage,
        endDatum: v.phase.endDatum,
        schwelleTage: grenze,
        text: `${v.phase.modus === "pilot" ? "60-Tage-Pilotphase" : "30-Tage-Testphase"} endet in ${zustand.restTage} Tagen (${v.phase.endDatum}).`,
      };
    }
  }

  return tiefFrieren({
    hatPhase: true,
    modus: v.phase.modus,
    regel: zustand.regel,
    startDatum: v.phase.startDatum,
    endDatum: v.phase.endDatum,
    tagNr: zustand.tagNr,
    restTage: umgewandeltAm ? 0 : zustand.restTage,
    aktiv,
    abgelaufen,
    warnstufe,
    warnung,
    automatischeUmwandlung: false,
    einrichtungsgebuehrSeparat: true,
    bezahlterUebergangErlaubt: !!v.vertraglicheGrundlage,
    umwandlungsSperrgrund: v.vertraglicheGrundlage ? null : "VERTRAGLICHE_GRUNDLAGE_FEHLT",
  });
}

/** Wertet den aktuellen 60-Tage-Pilot- oder 30-Tage-Teststatus inklusive Fristenwarnung am Stichtag aus. */
export function pilotStatusAuswerten(lz, stichtag) {
  const pruef = lebenszyklusPruefen(lz);
  if (!pruef.ok) return pruef;
  const tag = zuBerlinTag(stichtag);
  if (!tag) return absage("DATUM", "Ungültiger Stichtag.", 422);
  const stand = vertragStandAm(lz, tag);
  const zielVersion = stand.ok
    ? stand.version
    : (tag < lz.versionen[0].gueltigAb ? lz.versionen[0] : lz.versionen[lz.versionen.length - 1]);
  return tiefFrieren({ ok: true, stichtag: tag, ...pilotStatusFuerVersion(zielVersion, tag) });
}

/**
 * Bewertet eine Kündigung zum Eingangsdatum `eingangDatum` anhand von `vertragslaufzeit.mjs`
 * und `vertragsfristen.mjs`. Erfindet keine Kündigungsfrist, wenn `kuendigungsfristTage` null ist.
 */
export function kuendigungBewerten(lz, eingangDatum, { kuendigungsfristTage = null } = {}) {
  const pruef = lebenszyklusPruefen(lz);
  if (!pruef.ok) return pruef;
  const eingang = zuBerlinTag(eingangDatum);
  if (!eingang) return absage("DATUM", "Ungültiges Eingangsdatum.", 422);

  const stand = vertragStandAm(lz, eingang);
  const refVersion = stand.ok ? stand.version : lz.versionen[lz.versionen.length - 1];
  const basisLaufzeit = kuendigungZum(
    { vertragsbeginn: lz.versionen[0].gueltigAb, jahresAb: refVersion.jahresAb },
    eingang,
  );
  if (!basisLaufzeit.ok) return { ...basisLaufzeit, status: 422 };

  const frist = kuendigungsfristTage === null ? refVersion.kuendigungsfristTage : kuendigungsfristTage;
  if (frist !== null && (!Number.isSafeInteger(frist) || frist < 0 || frist > 365)) {
    return absage("KUENDIGUNGSFRIST", "kuendigungsfristTage muss eine Ganzzahl (0..365) sein.", 422);
  }

  let fristEingehalten = null;
  let wirksamZum = basisLaufzeit.wirksamZum;
  let naechstMoeglichesEnde = basisLaufzeit.wirksamZum;
  if (frist !== null) {
    fristEingehalten = basisLaufzeit.restTage >= frist;
    if (!fristEingehalten) {
      let kandidat = basisLaufzeit.abschnitt;
      for (let step = 0; step < 24 && tageDifferenz(eingang, kandidat.bis) < frist; step += 1) {
        const nachEnde = tageAddieren(kandidat.bis, 1);
        const folge = nachEnde ? laufzeitAm({ vertragsbeginn: lz.versionen[0].gueltigAb, jahresAb: refVersion.jahresAb }, nachEnde) : null;
        if (!folge) break;
        kandidat = folge;
      }
      wirksamZum = kandidat.bis;
      naechstMoeglichesEnde = kandidat.bis;
    }
  }

  const fristenNachEnde = vertragsendeFristen(wirksamZum, eingang);
  return tiefFrieren({
    ok: true,
    eingangDatum: eingang,
    kuendigungsfristTage: frist,
    fristEingehalten,
    wirksamZum,
    naechstMoeglichesEnde,
    abschnitt: basisLaufzeit.abschnitt,
    restTageBisAbschnittEnde: basisLaufzeit.restTage,
    fristenNachEnde,
    loeschung: LOESCHUNG_DURCH_VERTRAGSENDE,
    hinweis: frist === null ? LAUFZEIT_HINWEIS : FRIST_S9_HINWEIS,
  });
}
