/* ==========================================================================
   P0-BEREICH A — DYNAMISCHE LAUFZEIT-FREIGABEN & NICHT-RÜCKWIRKUNG (01–03)

   Delegiert ausschließlich an das zentrale Register `../betreiber-freigaben.mjs`:
     01. AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN   <-> CENTRIC_AUTO_RECHNUNGSLAUF_LIVE
     02. AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN <-> CENTRIC_AUTO_RECHNUNGSVERSAND_LIVE
     03. AUTO_MAHNUNG_LIVE_FREIGEGEBEN          <-> CENTRIC_AUTO_MAHNUNG_LIVE

   Schutzregeln:
     - Default bleibt fail-closed `false`.
     - Not-Aus-Vorrang und Snapshot-/Hashketten-Prüfung erfolgen zentral in
       `../betreiber-freigaben.mjs`.
     - Nicht-Rückwirkung: Ist `freigabeAktiviertAm(key)` gesetzt, muss es ein
       gültiges ISO-Datum/ISO-Zeitstempel sein (sonst fail-closed `false`), und
       kein Stichtag, Fälligkeitsdatum, Ausstellungsdatum oder Abrechnungsmonat
       vor `aktiviertAm` darf produktiv abgerechnet, versendet oder gemahnt werden.
   ========================================================================== */

import {
  istFreigegeben,
  freigabeMeta,
  freigabeAktiviertAm,
} from "../betreiber-freigaben-leser.mjs";

export const ENV_AUTO_RECHNUNGSLAUF_LIVE = "CENTRIC_AUTO_RECHNUNGSLAUF_LIVE";
export const ENV_AUTO_RECHNUNGSVERSAND_LIVE = "CENTRIC_AUTO_RECHNUNGSVERSAND_LIVE";
export const ENV_AUTO_MAHNUNG_LIVE = "CENTRIC_AUTO_MAHNUNG_LIVE";

export const FREIGABE_KEY_RECHNUNGSLAUF = "AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN";
export const FREIGABE_KEY_RECHNUNGSVERSAND = "AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN";
export const FREIGABE_KEY_MAHNUNG = "AUTO_MAHNUNG_LIVE_FREIGEGEBEN";

/* Rückwärtskompatible Default-Konstanten (Sicherheitsdefault = false). */
export const AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = false;
export const AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN = false;
export const AUTO_MAHNUNG_LIVE_FREIGEGEBEN = false;

const ISO_TAG_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ISO_MONAT_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const ISO_ZEIT_PRAEFIX_RE = /^(\d{4}-\d{2}-\d{2})(?:T[0-9:.+-Z]+)?$/;

function istObjekt(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

/** Strikte Kalendertagsprüfung inkl. Schaltjahreskontrolle (ohne Systemuhr). */
export function istGueltigerFreigabeTag(wert) {
  if (typeof wert !== "string") return false;
  const m = ISO_TAG_RE.exec(wert.trim());
  if (!m) return false;
  const j = Number(m[1]);
  const mon = Number(m[2]);
  const t = Number(m[3]);
  const dt = new Date(Date.UTC(j, mon - 1, t));
  return dt.getUTCFullYear() === j && dt.getUTCMonth() === mon - 1 && dt.getUTCDate() === t;
}

/** Extrahiert `JJJJ-MM-TT` aus einem ISO-Tag oder ISO-Zeitstempel (fail-closed `null`). */
export function extrahiereFreigabeTag(wert) {
  if (wert instanceof Date) {
    return Number.isFinite(wert.getTime()) ? wert.toISOString().slice(0, 10) : null;
  }
  if (typeof wert !== "string") return null;
  const sauber = wert.trim();
  if (!sauber) return null;
  const m = ISO_ZEIT_PRAEFIX_RE.exec(sauber);
  if (!m) return null;
  if (sauber.length > 10 && !Number.isFinite(Date.parse(sauber))) return null;
  return istGueltigerFreigabeTag(m[1]) ? m[1] : null;
}

/**
 * Liefert den ISO-Tag `JJJJ-MM-TT` aus `freigabeAktiviertAm(key)`, oder `null`,
 * falls kein Aktivierungszeitpunkt hinterlegt ist. Bei gesetztem aber ungültigem
 * Wert liefert die Funktion `{ ok: false, tag: null }` (fail-closed).
 * @param {string} key
 */
export function aktiviertAmPruefen(key) {
  const roh = freigabeAktiviertAm(key);
  if (roh === null || roh === undefined || roh === "") {
    return Object.freeze({ ok: true, tag: null, roh: null });
  }
  const tag = extrahiereFreigabeTag(roh);
  if (!tag) {
    return Object.freeze({ ok: false, tag: null, roh });
  }
  return Object.freeze({ ok: true, tag, roh });
}

/** Liefert `JJJJ-MM-TT` von `aktiviertAm` oder `null`. */
export function aktiviertAmTagFuer(key) {
  const erg = aktiviertAmPruefen(key);
  return erg.ok ? erg.tag : null;
}

/**
 * Zentrale dynamische Prüfung für Abrechnungs-Freigaben 01–03 inkl.
 * Nicht-Rückwirkungs-Schutz gegen `aktiviertAm`.
 * @param {string} key
 * @param {{
 *   stichtag?: string | Date | null,
 *   datum?: string | Date | null,
 *   ausstellungsDatum?: string | Date | null,
 *   faelligAm?: string | Date | null,
 *   rechnungsDatum?: string | Date | null,
 *   monat?: string | null,
 *   abrechnungsMonat?: string | null,
 *   aktiviertAm?: string | Date | null,
 * }} [opts]
 */
export function pruefeAbrechnungFreigabe(key, opts = {}) {
  const o = istObjekt(opts) ? opts : {};
  const meta = freigabeMeta(key);
  const aktiv = istFreigegeben(key) === true;

  if (!aktiv) {
    const istNotAus = Boolean(meta && meta.notAus === true);
    return Object.freeze({
      aktiv: false,
      notAus: istNotAus,
      vorAktiviertAm: false,
      aktiviertAm: meta && typeof meta.aktiviertAm === "string" ? meta.aktiviertAm : null,
      aktiviertTag: null,
      quelle: meta ? meta.quelle : "default",
      code: istNotAus ? "NOTAUS_AKTIV" : "LIVE_GESPERRT",
      grund: istNotAus
        ? `${key} ist per Not-Aus deaktiviert.`
        : `${key} ist standardmäßig geschlossen (fail-closed).`,
    });
  }

  const aktPr = aktiviertAmPruefen(key);
  if (!aktPr.ok) {
    return Object.freeze({
      aktiv: false,
      notAus: false,
      vorAktiviertAm: false,
      aktiviertAm: null,
      aktiviertTag: null,
      quelle: meta ? meta.quelle : "default",
      code: "AKTIVIERT_AM_UNGUELTIG",
      grund: `Konfigurierter Aktivierungszeitpunkt (aktiviertAm) für ${key} ist ungültig (fail-closed).`,
    });
  }

  let grenzeTag = aktPr.tag;
  if (o.aktiviertAm !== undefined && o.aktiviertAm !== null && o.aktiviertAm !== "") {
    const optTag = extrahiereFreigabeTag(o.aktiviertAm);
    if (!optTag) {
      return Object.freeze({
        aktiv: false,
        notAus: false,
        vorAktiviertAm: false,
        aktiviertAm: aktPr.roh,
        aktiviertTag: grenzeTag,
        quelle: meta ? meta.quelle : "default",
        code: "AKTIVIERT_AM_UNGUELTIG",
        grund: `Übergebener Aktivierungszeitpunkt für ${key} ist ungültig (fail-closed).`,
      });
    }
    if (!grenzeTag || optTag > grenzeTag) grenzeTag = optTag;
  }

  if (grenzeTag) {
    const pruefTage = [
      o.stichtag,
      o.datum,
      o.ausstellungsDatum,
      o.faelligAm,
      o.rechnungsDatum,
    ].filter((w) => w !== undefined && w !== null && w !== "");
    for (const rohTag of pruefTage) {
      const t = extrahiereFreigabeTag(rohTag);
      if (!t) {
        return Object.freeze({
          aktiv: false,
          notAus: false,
          vorAktiviertAm: false,
          aktiviertAm: aktPr.roh,
          aktiviertTag: grenzeTag,
          quelle: meta ? meta.quelle : "default",
          code: "STICHTAG_UNGUELTIG",
          grund: `Prüfdatum für ${key} ist kein gültiges ISO-Datum (fail-closed).`,
        });
      }
      if (t < grenzeTag) {
        return Object.freeze({
          aktiv: false,
          notAus: false,
          vorAktiviertAm: true,
          aktiviertAm: aktPr.roh,
          aktiviertTag: grenzeTag,
          quelle: meta ? meta.quelle : "default",
          code: "RUECKWIRKUNG_GESPERRT",
          grund: `Datum ${t} liegt vor aktiviertAm (${grenzeTag}) — keine rückwirkende Ausführung.`,
        });
      }
    }

    const grenzeMonat = grenzeTag.slice(0, 7);
    const pruefMonate = [o.monat, o.abrechnungsMonat].filter(
      (w) => w !== undefined && w !== null && w !== "",
    );
    for (const rohMonat of pruefMonate) {
      const sauber = typeof rohMonat === "string" ? rohMonat.trim() : "";
      if (!ISO_MONAT_RE.test(sauber)) {
        return Object.freeze({
          aktiv: false,
          notAus: false,
          vorAktiviertAm: false,
          aktiviertAm: aktPr.roh,
          aktiviertTag: grenzeTag,
          quelle: meta ? meta.quelle : "default",
          code: "MONAT_UNGUELTIG",
          grund: `Abrechnungsmonat für ${key} ist kein gültiges JJJJ-MM (fail-closed).`,
        });
      }
      if (sauber < grenzeMonat) {
        return Object.freeze({
          aktiv: false,
          notAus: false,
          vorAktiviertAm: true,
          aktiviertAm: aktPr.roh,
          aktiviertTag: grenzeTag,
          quelle: meta ? meta.quelle : "default",
          code: "RUECKWIRKUNG_GESPERRT",
          grund: `Monat ${sauber} liegt vor aktiviertAm-Monat (${grenzeMonat}) — keine rückwirkende Abrechnung.`,
        });
      }
    }
  }

  return Object.freeze({
    aktiv: true,
    notAus: false,
    vorAktiviertAm: false,
    aktiviertAm: aktPr.roh,
    aktiviertTag: grenzeTag,
    quelle: meta ? meta.quelle : "default",
    code: null,
    grund: null,
  });
}

export function pruefeAutoRechnungslaufLive(opts = {}) {
  return pruefeAbrechnungFreigabe(FREIGABE_KEY_RECHNUNGSLAUF, opts);
}

export function pruefeAutoRechnungsversandLive(opts = {}) {
  return pruefeAbrechnungFreigabe(FREIGABE_KEY_RECHNUNGSVERSAND, opts);
}

export function pruefeAutoMahnungLive(opts = {}) {
  return pruefeAbrechnungFreigabe(FREIGABE_KEY_MAHNUNG, opts);
}

export function autoRechnungslaufLiveFreigegeben(opts = {}) {
  return pruefeAutoRechnungslaufLive(opts).aktiv === true;
}

export function autoRechnungsversandLiveFreigegeben(opts = {}) {
  return pruefeAutoRechnungsversandLive(opts).aktiv === true;
}

export function autoMahnungLiveFreigegeben(opts = {}) {
  return pruefeAutoMahnungLive(opts).aktiv === true;
}
