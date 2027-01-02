/* ==========================================================================
   TARIFDATEN-FASSADE (Server-seitig, PB-35) — Zentrale Zusammenführung

   Bewusst getrennt von `server/lib/tarifvorlagen.mjs` und
   `server/lib/branchenregelwerke.mjs`, damit die umfangreichen
   Primärquellenregister (BDSW, AVR Diakonie, 25er-Regeln; ~496 KB) niemals
   in den Browser-Hauptchunk (`dist/assets/App-*.js`) gelangen. Die
   verifizierten § 113c-Bundesanhaltswerte (`PEBEM_BUNDESANHALTSWERTE_S113C`
   und zugehörige PeBeM-Metadaten) werden bewusst über
   `server/lib/modul-pebem.mjs` auch für den Client bereitgestellt.

   Rein, ohne `node:*`-Importe, ohne Ablage und ohne Systemuhr.
   Alle Exporte sind tief gefroren; `EPISTEMISCHE_MARKER`-Namenskollisionen
   sind sauber per Alias aufgelöst.
   ========================================================================== */
import {
  AVR_QUELLEN_STAND,
  AVR_REGIONEN,
  AVR_DD_ANLAGEN_KATALOG,
  AVR_TARIFVORLAGE_ABWEICHUNGEN,
  avrDiakonieFuerRegion,
} from "./avr-diakonie-quellen-2026-2027.mjs";
import {
  BDSW_RECHERCHE_STAND,
  BDSW_BUNDESLAENDER_CODES,
  BDSW_BUNDESGESETZE,
  bdswQuellenFuerLand,
  bdswZusammenfassungJeLand,
} from "./bdsw-quellen-2026-2027.mjs";
import {
  BRANCHEN_REGELN_25_STAND,
  AKTIVE_Z5_BRANCHENPAKETE_8,
  EPISTEMISCHE_MARKER as BRANCHEN_REGELN_25_MARKER,
  GESETZLICHE_BASISWERTE_2026_2027,
  auditZusammenfassung,
  holeGesetzlichenWertAmStichtag,
  regelnFuerPaket,
} from "./branchen-regeln-25-2026-2027.mjs";
import {
  PEBEM_QUELLEN_STAND,
  PEBEM_QUALIFIKATIONSSTUFEN,
  PEBEM_BUNDESANHALTSWERTE_S113C,
  PEBEM_S113C_ABSATZ_UEBERSICHT,
  PEBEM_S43B_ABGRENZUNG,
  PEBEM_AMBULANT_FN12_ABGRENZUNG,
  PEBEM_BUNDESLAENDER_LRV_STATUS,
  PEBEM_BUNDESVERSIONEN_2026_2027,
} from "./pflege-pebem-quellen-2026-2027.mjs";
import {
  QUELLEN_KLASSIFIKATION_STAND,
  QUELLEN_KLASSIFIKATION_CODES,
  TARIFQUELLEN_DEDUPLIZIERT_2027,
  tarifquellenZusammenfassung2027,
  tarifquellenFuerPaket2027,
} from "./quellen-klassifikation-2027.mjs";
import { PEBEM_STANDARD_VERSIONEN } from "../modul-pebem.mjs";
import { BUNDESLAENDER, VERBOTENE_SCHLUESSEL, Z5_BRANCHENPAKET_PROFILE } from "../branchenregelwerke.mjs";

export {
  AVR_QUELLEN_STAND,
  EPISTEMISCHE_STATUS as AVR_EPISTEMISCHE_STATUS,
  AVR_MVG_EKD_REFERENZ,
  AVR_DD_ANLAGEN_KATALOG,
  AVR_TARIFVORLAGE_ABWEICHUNGEN,
  AVR_REGIONEN,
  avrDiakonieFuerRegion,
  avrOffeneDokumente,
} from "./avr-diakonie-quellen-2026-2027.mjs";

export {
  BDSW_QUELLEN_SCHEMA,
  BDSW_QUELLEN_VERSION,
  BDSW_RECHERCHE_STAND,
  BDSW_FUNKTIONS_ID,
  EPISTEMISCHE_MARKER as BDSW_EPISTEMISCHE_MARKER,
  BDSW_BUNDESLAENDER_CODES,
  BDSW_BUNDESGESETZE,
  BDSW_LAENDER_QUELLEN,
  bdswQuellenFuerLand,
  bdswOffeneDokumente,
  bdswZusammenfassungJeLand,
  bdswValidiereQuellenbestand,
} from "./bdsw-quellen-2026-2027.mjs";

export {
  BRANCHEN_REGELN_25_SCHEMA,
  BRANCHEN_REGELN_25_SCHEMA_VERSION,
  BRANCHEN_REGELN_25_VERSION,
  BRANCHEN_REGELN_25_STAND,
  AKTIVE_Z5_BRANCHENPAKETE_8,
  EPISTEMISCHE_MARKER as BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER,
  SECHS_FELD_META_SCHLUESSEL,
  ACHT_FELD_BETREIBERPAKET_SCHLUESSEL,
  NICHT_OEFFENTLICHE_DOKUMENTE_6FELD,
  GESETZLICHE_BASISWERTE_2026_2027,
  REGELN_BRANCHEN_AUDIT_25,
  Z5_PAKETE_AUDIT_8,
  BETREIBERPAKET_PB35_REST_8FELD,
  holeGesetzlichenWertAmStichtag,
  regelnFuerPaket,
  auditZusammenfassung,
  pruefeBranchenRegeln25Stand,
} from "./branchen-regeln-25-2026-2027.mjs";

export {
  PEBEM_QUELLEN_STAND,
  PEBEM_EPISTEMISCHE_MARKER,
  PEBEM_BUNDESLAND_CODES,
  PEBEM_RECHTSQUELLEN_2026_2027,
  PEBEM_QUALIFIKATIONSSTUFEN,
  PEBEM_BUNDESANHALTSWERTE_S113C,
  PEBEM_S113C_ABSATZ_UEBERSICHT,
  PEBEM_S43B_ABGRENZUNG,
  PEBEM_AMBULANT_FN12_ABGRENZUNG,
  PEBEM_BUNDESLAENDER_LRV_STATUS,
  PEBEM_BUNDESVERSIONEN_2026_2027,
  PEBEM_INACCESSIBLE_DOKUMENTE,
  PEBEM_BETREIBERPAKET_OFFEN,
} from "./pflege-pebem-quellen-2026-2027.mjs";

export {
  QUELLEN_KLASSIFIKATION_STAND,
  QUELLEN_KLASSIFIKATION_CODES,
  TARIFQUELLEN_DEDUPLIZIERT_2027,
  tarifquellenZusammenfassung2027,
  tarifquellenFuerPaket2027,
};

export const TARIFDATEN_QUELLEN_STAND = Object.freeze({
  avrDiakonie: AVR_QUELLEN_STAND,
  bdsw: BDSW_RECHERCHE_STAND,
  branchenRegeln25: BRANCHEN_REGELN_25_STAND,
  pebem: PEBEM_QUELLEN_STAND,
});

const TAG_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const BUNDESLAND_CODES = new Set(BUNDESLAENDER.map((b) => b.code));
const VERBOTENE_SET = new Set(VERBOTENE_SCHLUESSEL);

function tagGueltig(t) {
  if (typeof t !== "string" || !TAG_RE.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
}

function tiefFrieren(x, gesehen = new WeakSet()) {
  if (!x || typeof x !== "object") return x;
  if (gesehen.has(x)) return x;
  gesehen.add(x);
  if (Array.isArray(x)) for (const e of x) tiefFrieren(e, gesehen);
  else for (const v of Object.values(x)) tiefFrieren(v, gesehen);
  return Object.freeze(x);
}

function zaehleVerifizierteLaender(zusammenfassung) {
  return zusammenfassung.filter(
    (l) => (l.verifiziertAmtlich || 0) + l.verifiziertTarifregister + l.verifiziertVerband > 0,
  ).length;
}

function erstelleBranchenTarifdatenReferenz(paketId, { stichtag = null, land = null, region = null } = {}, vorgebBdswZusammenfassung = null) {
  if (typeof paketId !== "string" || !Object.prototype.hasOwnProperty.call(Z5_BRANCHENPAKET_PROFILE, paketId)) {
    return null;
  }
  const effektiverStichtag = stichtag === null || stichtag === undefined ? BRANCHEN_REGELN_25_STAND : stichtag;
  if (!tagGueltig(effektiverStichtag)) return null;

  let landCode = null;
  if (land !== null && land !== undefined) {
    if (typeof land !== "string") return null;
    const normLand = land.trim().toUpperCase();
    if (!BUNDESLAND_CODES.has(normLand)) return null;
    landCode = normLand;
  }

  let avrRegionErgebnis = null;
  const profil = Z5_BRANCHENPAKET_PROFILE[paketId];
  const istPflege = profil.familie === "avr-diakonie";
  const istBdsw = profil.familie === "bdsw";

  if (region !== null && region !== undefined) {
    if (typeof region !== "string" || VERBOTENE_SET.has(region.trim().toLowerCase())) return null;
    if (istPflege) {
      const erg = avrDiakonieFuerRegion(region, effektiverStichtag);
      if (!erg.ok) return null;
      avrRegionErgebnis = erg;
    } else {
      return null;
    }
  }

  const gesetzlicheBasis = GESETZLICHE_BASISWERTE_2026_2027
    .filter((b) => Array.isArray(b.pakete) && b.pakete.includes(paketId))
    .map((b) => holeGesetzlichenWertAmStichtag(b.id, effektiverStichtag))
    .filter((e) => e !== null);
  const regelAudit25 = regelnFuerPaket(paketId);

  let bdsw = null;
  if (istBdsw) {
    const landQuellen = landCode ? bdswQuellenFuerLand(landCode, effektiverStichtag) : null;
    if (landCode && !landQuellen) return null;
    const zusammenfassung = vorgebBdswZusammenfassung || bdswZusammenfassungJeLand(effektiverStichtag);
    if (!zusammenfassung) return null;
    const bundesgesetzeVerifiziert = BDSW_BUNDESGESETZE.filter((e) => (
      e.marker !== "NICHT_OEFFENTLICH_OFFEN"
      && (e.gueltigAb === null || effektiverStichtag >= e.gueltigAb)
      && (e.gueltigBis === null || effektiverStichtag <= e.gueltigBis)
    ));
    const verifizierteEintraege = landQuellen
      ? landQuellen.eintraege.filter((e) => e.marker !== "NICHT_OEFFENTLICH_OFFEN")
      : [];
    const offeneEintraegeAnzahl = landQuellen
      ? landQuellen.offeneEintraege.length
      : zusammenfassung.reduce((summe, l) => summe + l.offen, 0);
    const verifizierteLaenderGesamt = zaehleVerifizierteLaender(zusammenfassung);
    bdsw = {
      schreibbar: false,
      pruefstatus: "vorlaeufig",
      grundgeruest: true,
      sperrt: false,
      laenderCodes: BDSW_BUNDESLAENDER_CODES,
      land: landQuellen,
      verifizierteEintraege,
      offeneEintraegeAnzahl,
      verifizierteLaenderGesamt,
      bundesgesetzeVerifiziert,
      zusammenfassung,
    };
  }

  let avr = null;
  let pebem = null;
  if (istPflege) {
    avr = {
      schreibbar: false,
      pruefstatus: "vorlaeufig",
      grundgeruest: true,
      sperrt: false,
      regionen: AVR_REGIONEN,
      region: avrRegionErgebnis,
      abweichungenHinweis: AVR_TARIFVORLAGE_ABWEICHUNGEN,
    };
    const istAmbulant = paketId === "ambulante_pflege";
    const bundesversion = istAmbulant
      ? null
      : (PEBEM_BUNDESVERSIONEN_2026_2027.find((v) => (
        (v.gueltigVon === null || effektiverStichtag >= v.gueltigVon)
        && (v.gueltigBis === null || effektiverStichtag <= v.gueltigBis)
      )) || null);
    pebem = {
      schreibbar: false,
      pruefstatus: "vorlaeufig",
      grundgeruest: true,
      sperrt: false,
      anwendbar: !istAmbulant,
      abgrenzungFn12: PEBEM_AMBULANT_FN12_ABGRENZUNG,
      abgrenzungS43b: PEBEM_S43B_ABGRENZUNG,
      standardVersion: PEBEM_STANDARD_VERSIONEN[0],
      bundesversion,
      bundesversionen: istAmbulant ? null : PEBEM_BUNDESVERSIONEN_2026_2027,
      bundesanhaltswerte: istAmbulant ? null : PEBEM_BUNDESANHALTSWERTE_S113C,
      qualifikationsstufen: istAmbulant ? null : PEBEM_QUALIFIKATIONSSTUFEN,
      absatzUebersicht: istAmbulant ? null : PEBEM_S113C_ABSATZ_UEBERSICHT,
      lrvStatus: !istAmbulant && landCode && Object.prototype.hasOwnProperty.call(PEBEM_BUNDESLAENDER_LRV_STATUS, landCode)
        ? PEBEM_BUNDESLAENDER_LRV_STATUS[landCode]
        : null,
    };
  }

  const gesetzlicheBasisVerifiziert = gesetzlicheBasis.filter((b) => b.epistemischerMarker === BRANCHEN_REGELN_25_MARKER.PRIMAERQUELLE).length;
  const pebemBundeswerteVerfuegbar = !!(pebem && pebem.anwendbar && pebem.bundesanhaltswerte);
  const bdswVerifizierteLaender = bdsw ? bdsw.verifizierteLaenderGesamt : 0;
  const verifizierteWerteNutzbar = gesetzlicheBasisVerifiziert > 0
    || pebemBundeswerteVerfuegbar
    || (bdsw ? bdsw.verifizierteLaenderGesamt > 0 : false);

  const quellenAbdeckung = {
    regelnGesamt: regelAudit25.length,
    regelnAufgeloestGesetzlich: regelAudit25.filter((r) => r.loesungsStatus === "aufgeloest_gesetzlich").length,
    regelnTeilaufgeloest: regelAudit25.filter((r) => r.loesungsStatus === "teilaufgeloest_gesetzlich_plus_null").length,
    regelnNochNull: regelAudit25.filter((r) => r.loesungsStatus === "unbestaetigt_null").length,
    gesetzlicheBasisGesamt: gesetzlicheBasis.length,
    gesetzlicheBasisVerifiziert,
    gesetzlicheBasisVorlaeufig: gesetzlicheBasis.filter((b) => b.epistemischerMarker === BRANCHEN_REGELN_25_MARKER.OEFFENTLICH_VORLAEUFIG).length,
    gesetzlicheBasisOffenNull: gesetzlicheBasis.filter((b) => b.epistemischerMarker === BRANCHEN_REGELN_25_MARKER.UNBESTAETIGT_NULL).length,
    pebemBundeswerteVerfuegbar,
    bdswVerifizierteLaender,
    verifizierteWerteNutzbar,
    nichtOeffentlicheFelderNull: true,
  };

  return tiefFrieren({
    paketId,
    familie: profil.familie,
    stichtag: effektiverStichtag,
    pruefstatus: "vorlaeufig",
    grundgeruest: true,
    schreibbar: false,
    sperrt: false,
    quellenAbdeckung,
    regelAudit25,
    gesetzlicheBasis,
    bdsw,
    avr,
    pebem,
  });
}

/**
 * Reine, fail-closed und tief gefrorene Laufzeit-Verknüpfung eines aktiven Z5-Branchenpakets
 * zu den 4 verifizierten Quellenregistern (BDSW, AVR Diakonie, PeBeM § 113c SGB XI, 25er-Regeln).
 * Überschreibt niemals Mandantendaten und setzt niemals `sperrt: true` oder `pruefstatus: "geprueft"`.
 * @param {string} paketId
 * @param {{ stichtag?: string | null, land?: string | null, region?: string | null }} [opt]
 */
export function branchenTarifdatenReferenz(paketId, opt = {}) {
  return erstelleBranchenTarifdatenReferenz(paketId, opt);
}

/**
 * Kompakte, server-seitige Katalog- und Tarifeditor-Übersicht über alle 8 Z5-Pakete.
 * Trennt verifizierte Primärquellen (direkt als Referenz/Vorschlag nutzbar) strikt von
 * nicht-öffentlichen oder betrieblichen `wert: null`-Feldern (Z07).
 * @param {{ stichtag?: string | null }} [opt]
 */
export function tarifdatenKatalogReferenz({ stichtag = null } = {}) {
  const effektiverStichtag = stichtag === null || stichtag === undefined ? BRANCHEN_REGELN_25_STAND : stichtag;
  if (!tagGueltig(effektiverStichtag)) return null;
  const bdswZusammenfassung = bdswZusammenfassungJeLand(effektiverStichtag);
  if (!bdswZusammenfassung) return null;
  const pakete = {};
  for (const paketId of AKTIVE_Z5_BRANCHENPAKETE_8) {
    const ref = erstelleBranchenTarifdatenReferenz(paketId, { stichtag: effektiverStichtag }, bdswZusammenfassung);
    if (!ref) return null;
    pakete[paketId] = {
      paketId,
      familie: ref.familie,
      pruefstatus: ref.pruefstatus,
      grundgeruest: ref.grundgeruest,
      schreibbar: false,
      sperrt: false,
      quellenAbdeckung: ref.quellenAbdeckung,
      pebemAnwendbar: ref.pebem ? ref.pebem.anwendbar : null,
    };
  }
  const pebemBundesversion = PEBEM_BUNDESVERSIONEN_2026_2027.find((v) => (
    (v.gueltigVon === null || effektiverStichtag >= v.gueltigVon)
    && (v.gueltigBis === null || effektiverStichtag <= v.gueltigBis)
  )) || null;
  return tiefFrieren({
    stichtag: effektiverStichtag,
    quellenStand: TARIFDATEN_QUELLEN_STAND,
    pruefstatus: "vorlaeufig",
    grundgeruest: true,
    schreibbar: false,
    sperrt: false,
    auditZusammenfassung25: auditZusammenfassung(),
    quellenKlassifikationSummary: tarifquellenZusammenfassung2027(),
    avr: {
      schreibbar: false,
      pruefstatus: "vorlaeufig",
      grundgeruest: true,
      sperrt: false,
      regionenGesamt: AVR_REGIONEN.length,
      regionen: AVR_REGIONEN,
      anlagenGesamt: AVR_DD_ANLAGEN_KATALOG.length,
      abweichungenHinweis: AVR_TARIFVORLAGE_ABWEICHUNGEN,
    },
    bdsw: {
      schreibbar: false,
      pruefstatus: "vorlaeufig",
      grundgeruest: true,
      sperrt: false,
      laenderGesamt: bdswZusammenfassung.length,
      verifizierteLaenderGesamt: zaehleVerifizierteLaender(bdswZusammenfassung),
      offeneEintraegeGesamt: bdswZusammenfassung.reduce((summe, l) => summe + l.offen, 0),
      laender: bdswZusammenfassung,
    },
    pebem: {
      schreibbar: false,
      pruefstatus: "vorlaeufig",
      grundgeruest: true,
      sperrt: false,
      rechtsgrundlage: PEBEM_BUNDESANHALTSWERTE_S113C.rechtsgrundlage,
      versorgungsformGeltung: PEBEM_BUNDESANHALTSWERTE_S113C.versorgungsformGeltung,
      abgrenzungFn12Code: PEBEM_AMBULANT_FN12_ABGRENZUNG.code,
      bundesversion: pebemBundesversion,
      bundesanhaltswerte: PEBEM_BUNDESANHALTSWERTE_S113C,
    },
    pakete,
  });
}
