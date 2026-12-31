/* ==========================================================================
   AUSNAHME-WARTESCHLANGE (WR-04 / W-R21)

   Zentrale, mandantengetrennte Warteschlange für Fehler aus:
     - Rechnungslauf (`rechnungslauf`)
     - Versand (`versand`)
     - Bankimport (`bankimport`)
     - Zahlungs-Timeout / unklare Zahlung (`zahlungs_timeout`, `zahlung_unklar`)

   Sicherheits- & Zuverlässigkeitsregeln:
     - Unklare Zahlungen / Timeouts (`wiederholbar: false` oder entsprechende
       Fehlerart) werden NIEMALS automatisch wiederholt — sie landen direkt in
       `klaerung_erforderlich`, um Doppelabbuchungen zuverlässig auszuschließen.
     - Begrenzter exponentieller Backoff (`maxVersuche`).
     - Alle Meldungen, Codes und Details laufen durch `auditDetailsBereinigen`
       (IBAN-Maskierung, Geheimnis-/Token-Redaktion).
     - Feste Kapazitätsgrenze ohne stilles Verwerfen offener Ausnahmen:
       Nur bereits erledigte Einträge dürfen verdrängt werden; sind zu viele
       unerledigte Einträge vorhanden, schlägt das Eintragen explizit fail-closed
       mit `WARTESCHLANGE_VOLL` (507) fehl.
     - Persistenz serialisiert über `unterRaumsperre(AUSNAHME_SPERRE, ...)`.
       Externe Wiederholungsaktionen laufen außerhalb der Sperre.
   ========================================================================== */

import { randomBytes } from "node:crypto";
import { unterRaumsperre } from "../raumsperre.mjs";
import { auditDetailsBereinigen } from "../zahlungsadapter.mjs";

export const AUSNAHME_WARTESCHLANGE_KEY = "abrechnung:ausnahmen:zustand";
export const AUSNAHME_SPERRE = "@abrechnung-ausnahmen";
export const AUSNAHME_MAX_EINTRAGE = 500;
export const AUSNAHME_STANDARD_MAX_VERSUCHE = 5;
export const AUSNAHME_BASIS_BACKOFF_MS = 60_000;
export const AUSNAHME_MAX_BACKOFF_MS = 24 * 60 * 60 * 1000;

export const AUSNAHME_ARTEN = Object.freeze([
  "rechnungslauf",
  "versand",
  "bankimport",
  "zahlungs_timeout",
  "zahlung_unklar",
  "sonstige",
]);

export const NICHT_WIEDERHOLBARE_ARTEN = Object.freeze(
  new Set(["zahlungs_timeout", "zahlung_unklar"]),
);

export const NICHT_WIEDERHOLBARE_CODES = Object.freeze(
  new Set([
    "ZAHLUNG_TIMEOUT",
    "ZAHLUNGS_TIMEOUT",
    "ZAHLUNG_UNKLAR",
    "LASTSCHRIFT_TIMEOUT",
    "VERSAND_UNSICHER",
    "VERSAND_UNSICHER_GESPERRT",
  ]),
);

export const istNichtWiederholbarerCode = (code) => (
  NICHT_WIEDERHOLBARE_CODES.has(String(code || "").trim().toUpperCase())
);

export const AUSNAHME_STATUS = Object.freeze({
  OFFEN: "offen",
  IN_ARBEIT: "in_arbeit",
  KLAERUNG_ERFORDERLICH: "klaerung_erforderlich",
  ERLEDIGT: "erledigt",
});

const KENUNG_RE = /^[A-Za-z0-9_.:-]{1,120}$/;
const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const AKTIVE_STATUS = new Set([
  AUSNAHME_STATUS.OFFEN,
  AUSNAHME_STATUS.IN_ARBEIT,
  AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH,
]);

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const neueId = () => `ausn_${randomBytes(8).toString("hex")}`;

function zeitpunktMs(jetzt) {
  if (jetzt === undefined || jetzt === null) return Date.now();
  const d = jetzt instanceof Date ? jetzt : new Date(jetzt);
  const ms = d.getTime();
  if (!Number.isFinite(ms)) throw new RangeError("Ungültiger Zeitpunkt.");
  return ms;
}

/**
 * Bereinigt Freitext für Persistenz und Protokolle: maskiert IBANs und entfernt
 * inline übergebene Zugangsdaten (`Bearer ...`, `secret token ...`, `key=val`).
 * @param {unknown} wert
 * @param {number} [max]
 * @returns {string}
 */
const GEHEIM_TEXT_RE = /(?:AIza[0-9A-Za-z_-]{20,}|(?<![A-Za-z0-9])sk-[0-9A-Za-z_-]{16,}|(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]{0,8192}?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)|[Bb][Ee][Aa][Rr][Ee][Rr]\s+[A-Za-z0-9._~+/=-]{12,})/g;

export function textFuerAblageBereinigen(wert, max = 300) {
  if (wert === null || wert === undefined) return "";
  let text = String(auditDetailsBereinigen(String(wert)));
  text = text
    .replace(GEHEIM_TEXT_RE, "[ENTFERNT]")
    .replace(/\b(Bearer\s+)\S+/gi, "$1[ENTFERNT]")
    .replace(/\b(secret\s+token\s+)\S+/gi, "$1[ENTFERNT]")
    .replace(/\b((?:api[_-]?key|secret|token|password|passwort)\s*[:=]\s*)\S+/gi, "$1[ENTFERNT]");
  return text.slice(0, max);
}

const sauberText = textFuerAblageBereinigen;

function kennungPruefen(wert, name) {
  const s = typeof wert === "string" ? wert.trim() : "";
  if (!KENUNG_RE.test(s) || s.includes("..")) {
    return { ok: false, fehler: `Ungültige Kennung für ${name}.` };
  }
  return { ok: true, wert: s };
}

function zustandPruefen(roh) {
  if (roh === null || roh === undefined) {
    return { ok: true, doc: { version: 1, eintraege: [] } };
  }
  if (!istObjekt(roh) || !Array.isArray(roh.eintraege)) {
    return { ok: false, fehler: "Ausnahme-Warteschlange ist beschädigt (fail-closed)." };
  }
  return {
    ok: true,
    doc: {
      version: Number.isInteger(roh.version) ? roh.version : 1,
      eintraege: roh.eintraege.map((e) => (istObjekt(e) ? { ...e } : e)),
    },
  };
}

function storeVerfuegbar(store) {
  return !!store && typeof store.get === "function" && typeof store.setJSON === "function";
}

function bereinigteKopie(eintrag) {
  return {
    ...eintrag,
    historie: Array.isArray(eintrag.historie) ? eintrag.historie.map((h) => ({ ...h })) : [],
  };
}

/**
 * Berechnet den exponentiellen Backoff in Millisekunden (rein, begrenzt).
 * @param {number} versuchNr 1-basiert
 * @param {{ basisMs?: number, maxMs?: number }} [opt]
 * @returns {number}
 */
export function backoffBerechnen(versuchNr, opt = {}) {
  const basisMs = Number.isInteger(opt.basisMs) && opt.basisMs >= 0 ? opt.basisMs : AUSNAHME_BASIS_BACKOFF_MS;
  const maxMs = Number.isInteger(opt.maxMs) && opt.maxMs >= basisMs ? opt.maxMs : AUSNAHME_MAX_BACKOFF_MS;
  const n = Number.isInteger(versuchNr) && versuchNr >= 1 ? versuchNr : 1;
  const faktor = Math.min(2 ** Math.min(n - 1, 30), maxMs === 0 ? 0 : Math.ceil(maxMs / Math.max(1, basisMs)));
  return Math.min(maxMs, basisMs * faktor);
}

/**
 * Trägt eine neue Ausnahme idempotent und datensparsam (IBAN-/Secret-redigiert)
 * in die zentrale Warteschlange ein. Wirft niemals stille Verdrängung offener Einträge.
 *
 * @param {any} store
 * @param {{
 *   raum: string,
 *   mandantId: string,
 *   art: string,
 *   fehlerCode?: string,
 *   meldung?: string,
 *   details?: any,
 *   dedupKey?: string,
 *   monat?: string|null,
 *   ausfuehrungsId?: string|null,
 *   wiederholbar?: boolean,
 *   maxVersuche?: number,
 * }} eingabe
 * @param {{
 *   jetzt?: Date|string|number,
 *   maxKapazitaet?: number,
 *   basisBackoffMs?: number,
 *   maxBackoffMs?: number,
 * }} [optionen]
 */
export async function ausnahmeEintragen(store, eingabe, optionen = {}) {
  if (!storeVerfuegbar(store)) {
    return { ok: false, status: 503, code: "STORE_NICHT_VERFUEGBAR", fehler: "Ablage derzeit nicht verfügbar." };
  }
  if (!istObjekt(eingabe)) {
    return { ok: false, status: 422, code: "EINGABE_UNGUELTIG", fehler: "Ausnahme-Daten fehlen." };
  }
  const raumPr = kennungPruefen(eingabe.raum, "raum");
  if (!raumPr.ok) return { ok: false, status: 422, code: "RAUM_UNGUELTIG", fehler: raumPr.fehler };
  const mandantPr = kennungPruefen(eingabe.mandantId, "mandantId");
  if (!mandantPr.ok) return { ok: false, status: 422, code: "MANDANT_UNGUELTIG", fehler: mandantPr.fehler };
  if (typeof eingabe.art !== "string" || !AUSNAHME_ARTEN.includes(eingabe.art)) {
    return { ok: false, status: 422, code: "ART_UNGUELTIG", fehler: `Unbekannte Ausnahme-Art: ${String(eingabe.art).slice(0, 40)}.` };
  }
  if (eingabe.monat !== undefined && eingabe.monat !== null && (typeof eingabe.monat !== "string" || !MONAT_RE.test(eingabe.monat))) {
    return { ok: false, status: 422, code: "MONAT_UNGUELTIG", fehler: "Ungültiger Monat (JJJJ-MM erwartet)." };
  }

  let jetztMs;
  try {
    jetztMs = zeitpunktMs(optionen.jetzt);
  } catch {
    return { ok: false, status: 422, code: "ZEITPUNKT_UNGUELTIG", fehler: "Ungültiger Zeitpunkt." };
  }
  const jetztIso = new Date(jetztMs).toISOString();
  const maxKapazitaet = Number.isInteger(optionen.maxKapazitaet) && optionen.maxKapazitaet >= 1
    ? optionen.maxKapazitaet
    : AUSNAHME_MAX_EINTRAGE;
  const maxVersuche = Number.isInteger(eingabe.maxVersuche) && eingabe.maxVersuche >= 1 && eingabe.maxVersuche <= 20
    ? eingabe.maxVersuche
    : AUSNAHME_STANDARD_MAX_VERSUCHE;

  const fehlerCodeRoh = sauberText(eingabe.fehlerCode || (NICHT_WIEDERHOLBARE_ARTEN.has(eingabe.art) ? eingabe.art.toUpperCase() : "FEHLER"), 80);
  const codeGesperrt = istNichtWiederholbarerCode(fehlerCodeRoh);
  const artGesperrt = NICHT_WIEDERHOLBARE_ARTEN.has(eingabe.art);
  const wiederholbar = !artGesperrt && !codeGesperrt && eingabe.wiederholbar !== false;
  const status = wiederholbar ? AUSNAHME_STATUS.OFFEN : AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH;
  const fehlerCode = fehlerCodeRoh;
  const meldung = sauberText(eingabe.meldung || "Unbekannter Fehler in der Abrechnung.", 500);
  const details = eingabe.details !== undefined ? auditDetailsBereinigen(eingabe.details) : null;
  const dedupKey = typeof eingabe.dedupKey === "string" && eingabe.dedupKey.trim()
    ? sauberText(eingabe.dedupKey.trim(), 160)
    : null;
  const ausfuehrungsId = typeof eingabe.ausfuehrungsId === "string" && eingabe.ausfuehrungsId.trim()
    ? sauberText(eingabe.ausfuehrungsId.trim(), 120)
    : null;

  return unterRaumsperre(AUSNAHME_SPERRE, async () => {
    let roh;
    try {
      roh = await store.get(AUSNAHME_WARTESCHLANGE_KEY, { type: "json" });
    } catch {
      return { ok: false, status: 503, code: "STORE_NICHT_LESBAR", fehler: "Ausnahme-Warteschlange nicht lesbar." };
    }
    const pr = zustandPruefen(roh);
    if (!pr.ok) return { ok: false, status: 500, code: "WARTESCHLANGE_BESCHAEDIGT", fehler: pr.fehler };
    const doc = pr.doc;

    if (dedupKey) {
      const vorhanden = doc.eintraege.find((e) => (
        istObjekt(e)
        && e.raum === raumPr.wert
        && e.mandantId === mandantPr.wert
        && e.dedupKey === dedupKey
        && AKTIVE_STATUS.has(e.status)
      ));
      if (vorhanden) {
        return { ok: true, idempotent: true, eintrag: bereinigteKopie(vorhanden) };
      }
    }

    /* Kapazitätskontrolle: NIEMALS offene/in_arbeit/klaerung_erforderlich verwerfen! */
    if (doc.eintraege.length >= maxKapazitaet) {
      const zuEntfernen = doc.eintraege.length - maxKapazitaet + 1;
      const erledigtIndizes = [];
      for (let i = 0; i < doc.eintraege.length; i++) {
        if (istObjekt(doc.eintraege[i]) && doc.eintraege[i].status === AUSNAHME_STATUS.ERLEDIGT) {
          erledigtIndizes.push(i);
        }
      }
      if (erledigtIndizes.length < zuEntfernen) {
        return {
          ok: false,
          status: 507,
          code: "WARTESCHLANGE_VOLL",
          fehler: `Ausnahme-Warteschlange voll (${maxKapazitaet}); offene Einträge werden nicht still verworfen.`,
        };
      }
      const weg = new Set(erledigtIndizes.slice(0, zuEntfernen));
      doc.eintraege = doc.eintraege.filter((_e, idx) => !weg.has(idx));
    }

    const naechsterVersuchAm = wiederholbar
      ? new Date(jetztMs + backoffBerechnen(1, { basisMs: optionen.basisBackoffMs, maxMs: optionen.maxBackoffMs })).toISOString()
      : null;

    const eintrag = {
      id: neueId(),
      raum: raumPr.wert,
      mandantId: mandantPr.wert,
      art: eingabe.art,
      status,
      wiederholbar,
      fehlerCode,
      meldung,
      details,
      dedupKey,
      monat: eingabe.monat || null,
      ausfuehrungsId,
      versuche: 0,
      maxVersuche,
      erstelltAm: jetztIso,
      aktualisiertAm: jetztIso,
      letzterVersuchAm: null,
      naechsterVersuchAm,
      erledigtAm: null,
      historie: [{
        zeit: jetztIso,
        ereignis: wiederholbar ? "eingetragen" : "klaerung_erforderlich",
        fehlerCode,
        meldung,
      }],
    };
    doc.eintraege.push(eintrag);
    await store.setJSON(AUSNAHME_WARTESCHLANGE_KEY, doc);
    return { ok: true, idempotent: false, eintrag: bereinigteKopie(eintrag) };
  });
}

/**
 * Listet Einträge mandantenbezogen und gefiltert auf (ohne schreibenden Zugriff).
 * @param {any} store
 * @param {{
 *   raum?: string,
 *   mandantId?: string,
 *   status?: string,
 *   art?: string,
 *   faelligVor?: string|Date|number,
 *   limit?: number,
 * }} [filter]
 */
export async function ausnahmenAuflisten(store, filter = {}) {
  if (!store || typeof store.get !== "function") {
    return { ok: false, status: 503, code: "STORE_NICHT_VERFUEGBAR", eintraege: [] };
  }
  let roh;
  try {
    roh = await store.get(AUSNAHME_WARTESCHLANGE_KEY, { type: "json" });
  } catch {
    return { ok: false, status: 503, code: "STORE_NICHT_LESBAR", eintraege: [] };
  }
  const pr = zustandPruefen(roh);
  if (!pr.ok) return { ok: false, status: 500, code: "WARTESCHLANGE_BESCHAEDIGT", fehler: pr.fehler, eintraege: [] };

  let faelligMs = null;
  if (filter.faelligVor !== undefined && filter.faelligVor !== null) {
    try {
      faelligMs = zeitpunktMs(filter.faelligVor);
    } catch {
      return { ok: false, status: 422, code: "ZEITPUNKT_UNGUELTIG", fehler: "Ungültiger Filterzeitpunkt.", eintraege: [] };
    }
  }
  const limit = Number.isInteger(filter.limit) && filter.limit >= 1
    ? Math.min(filter.limit, AUSNAHME_MAX_EINTRAGE)
    : AUSNAHME_MAX_EINTRAGE;

  const gefiltert = pr.doc.eintraege.filter((e) => {
    if (!istObjekt(e)) return false;
    if (filter.raum && e.raum !== filter.raum) return false;
    if (filter.mandantId && e.mandantId !== filter.mandantId) return false;
    if (filter.status && e.status !== filter.status) return false;
    if (filter.art && e.art !== filter.art) return false;
    if (faelligMs !== null) {
      if (!e.wiederholbar || e.status !== AUSNAHME_STATUS.OFFEN || !e.naechsterVersuchAm) return false;
      const nMs = Date.parse(e.naechsterVersuchAm);
      if (!Number.isFinite(nMs) || nMs > faelligMs) return false;
    }
    return true;
  });

  const zusammenfassung = {
    gesamt: gefiltert.length,
    offen: gefiltert.filter((e) => e.status === AUSNAHME_STATUS.OFFEN).length,
    inArbeit: gefiltert.filter((e) => e.status === AUSNAHME_STATUS.IN_ARBEIT).length,
    klaerungErforderlich: gefiltert.filter((e) => e.status === AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH).length,
    erledigt: gefiltert.filter((e) => e.status === AUSNAHME_STATUS.ERLEDIGT).length,
  };

  return {
    ok: true,
    zusammenfassung,
    eintraege: gefiltert.slice(0, limit).map(bereinigteKopie),
  };
}

function historieAnhaengen(eintrag, satz) {
  if (!Array.isArray(eintrag.historie)) eintrag.historie = [];
  eintrag.historie.push(satz);
  if (eintrag.historie.length > 50) eintrag.historie.splice(0, eintrag.historie.length - 50);
}

function mandantStimmt(eintrag, optionen) {
  if (optionen.raum && eintrag.raum !== optionen.raum) return false;
  if (optionen.mandantId && eintrag.mandantId !== optionen.mandantId) return false;
  return true;
}

/**
 * Wiederholt genau eine wiederholbare Ausnahme unter Backoff- und Versuchsgrenze.
 * Unklare Zahlungen / Timeouts (`wiederholbar: false` oder `NICHT_WIEDERHOLBARE_ARTEN`)
 * werden hart blockiert und niemals ausgeführt.
 *
 * @param {any} store
 * @param {string} id
 * @param {{
 *   wiederholenFn?: (eintrag: any) => Promise<any>|any,
 *   jetzt?: Date|string|number,
 *   raum?: string,
 *   mandantId?: string,
 *   sofort?: boolean,
 *   basisBackoffMs?: number,
 *   maxBackoffMs?: number,
 *   akteur?: string,
 * }} optionen
 */
export async function ausnahmeWiederholen(store, id, optionen = {}) {
  if (!storeVerfuegbar(store)) {
    return { ok: false, status: 503, code: "STORE_NICHT_VERFUEGBAR", fehler: "Ablage derzeit nicht verfügbar." };
  }
  if (typeof optionen.wiederholenFn !== "function") {
    return { ok: false, status: 422, code: "WIEDERHOLEN_FN_FEHLT", fehler: "Ausführungsfunktion fehlt." };
  }
  let jetztMs;
  try {
    jetztMs = zeitpunktMs(optionen.jetzt);
  } catch {
    return { ok: false, status: 422, code: "ZEITPUNKT_UNGUELTIG", fehler: "Ungültiger Zeitpunkt." };
  }
  const jetztIso = new Date(jetztMs).toISOString();
  const akteur = sauberText(optionen.akteur || "system", 120);

  const reservierung = await unterRaumsperre(AUSNAHME_SPERRE, async () => {
    const roh = await store.get(AUSNAHME_WARTESCHLANGE_KEY, { type: "json" });
    const pr = zustandPruefen(roh);
    if (!pr.ok) return { ok: false, status: 500, code: "WARTESCHLANGE_BESCHAEDIGT", fehler: pr.fehler };
    const doc = pr.doc;
    const eintrag = doc.eintraege.find((e) => istObjekt(e) && e.id === id);
    if (!eintrag || !mandantStimmt(eintrag, optionen)) {
      return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Ausnahme nicht gefunden." };
    }
    if (eintrag.status === AUSNAHME_STATUS.ERLEDIGT) {
      return { ok: false, status: 409, code: "BEREITS_ERLEDIGT", eintrag: bereinigteKopie(eintrag) };
    }
    if (eintrag.wiederholbar === false || NICHT_WIEDERHOLBARE_ARTEN.has(eintrag.art) || istNichtWiederholbarerCode(eintrag.fehlerCode)) {
      eintrag.wiederholbar = false;
      eintrag.status = AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH;
      eintrag.naechsterVersuchAm = null;
      eintrag.aktualisiertAm = jetztIso;
      await store.setJSON(AUSNAHME_WARTESCHLANGE_KEY, doc);
      return {
        ok: false,
        status: 409,
        code: "NICHT_WIEDERHOLBAR",
        fehler: "Unklare Zahlung / Timeout darf nicht automatisch wiederholt werden.",
        eintrag: bereinigteKopie(eintrag),
      };
    }
    if (eintrag.status === AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH) {
      return { ok: false, status: 409, code: "KLAERUNG_ERFORDERLICH", eintrag: bereinigteKopie(eintrag) };
    }
    if (eintrag.status === AUSNAHME_STATUS.IN_ARBEIT) {
      return { ok: false, status: 409, code: "BEREITS_IN_ARBEIT", eintrag: bereinigteKopie(eintrag) };
    }
    if (eintrag.versuche >= eintrag.maxVersuche) {
      eintrag.status = AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH;
      eintrag.naechsterVersuchAm = null;
      eintrag.aktualisiertAm = jetztIso;
      historieAnhaengen(eintrag, { zeit: jetztIso, ereignis: "max_versuche_erreicht", akteur });
      await store.setJSON(AUSNAHME_WARTESCHLANGE_KEY, doc);
      return { ok: false, status: 409, code: "MAX_VERSUCHE_ERREICHT", eintrag: bereinigteKopie(eintrag) };
    }
    if (!optionen.sofort && eintrag.naechsterVersuchAm) {
      const nMs = Date.parse(eintrag.naechsterVersuchAm);
      if (Number.isFinite(nMs) && jetztMs < nMs) {
        return {
          ok: false,
          status: 429,
          code: "BACKOFF_AKTIV",
          naechsterVersuchAm: eintrag.naechsterVersuchAm,
          eintrag: bereinigteKopie(eintrag),
        };
      }
    }

    eintrag.status = AUSNAHME_STATUS.IN_ARBEIT;
    eintrag.versuche += 1;
    eintrag.letzterVersuchAm = jetztIso;
    eintrag.aktualisiertAm = jetztIso;
    historieAnhaengen(eintrag, { zeit: jetztIso, ereignis: "versuch_gestartet", versuch: eintrag.versuche, akteur });
    await store.setJSON(AUSNAHME_WARTESCHLANGE_KEY, doc);
    return { ok: true, eintrag: bereinigteKopie(eintrag) };
  });

  if (!reservierung.ok) return reservierung;

  let ausfuehrung;
  try {
    const erg = await optionen.wiederholenFn(bereinigteKopie(reservierung.eintrag));
    const retCode = sauberText((erg && erg.code) || reservierung.eintrag.fehlerCode || "FEHLER", 80);
    ausfuehrung = erg && erg.ok === true
      ? { ok: true }
      : {
          ok: false,
          wiederholbar: !(erg && erg.wiederholbar === false) && !istNichtWiederholbarerCode(retCode),
          fehlerCode: retCode,
          meldung: sauberText((erg && (erg.fehler || erg.meldung)) || "Wiederholung fehlgeschlagen.", 500),
        };
  } catch (e) {
    const errCode = sauberText((e && e.code) || "EXCEPTION", 80);
    ausfuehrung = {
      ok: false,
      wiederholbar: !istNichtWiederholbarerCode(errCode),
      fehlerCode: errCode,
      meldung: sauberText(e && e.message ? e.message : String(e), 500),
    };
  }

  return unterRaumsperre(AUSNAHME_SPERRE, async () => {
    const roh = await store.get(AUSNAHME_WARTESCHLANGE_KEY, { type: "json" });
    const pr = zustandPruefen(roh);
    if (!pr.ok) return { ok: false, status: 500, code: "WARTESCHLANGE_BESCHAEDIGT", fehler: pr.fehler };
    const doc = pr.doc;
    const eintrag = doc.eintraege.find((e) => istObjekt(e) && e.id === id);
    if (!eintrag) {
      return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Ausnahme während der Ausführung entfernt." };
    }

    eintrag.aktualisiertAm = jetztIso;
    if (ausfuehrung.ok) {
      eintrag.status = AUSNAHME_STATUS.ERLEDIGT;
      eintrag.erledigtAm = jetztIso;
      eintrag.naechsterVersuchAm = null;
      historieAnhaengen(eintrag, { zeit: jetztIso, ereignis: "erledigt_nach_wiederholung", versuch: eintrag.versuche, akteur });
      await store.setJSON(AUSNAHME_WARTESCHLANGE_KEY, doc);
      return { ok: true, status: 200, eintrag: bereinigteKopie(eintrag) };
    }

    eintrag.fehlerCode = ausfuehrung.fehlerCode;
    eintrag.meldung = ausfuehrung.meldung;
    if (!ausfuehrung.wiederholbar) {
      eintrag.wiederholbar = false;
      eintrag.status = AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH;
      eintrag.naechsterVersuchAm = null;
      historieAnhaengen(eintrag, {
        zeit: jetztIso,
        ereignis: "klaerung_erforderlich",
        versuch: eintrag.versuche,
        fehlerCode: ausfuehrung.fehlerCode,
        meldung: ausfuehrung.meldung,
      });
    } else if (eintrag.versuche >= eintrag.maxVersuche) {
      eintrag.status = AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH;
      eintrag.naechsterVersuchAm = null;
      historieAnhaengen(eintrag, {
        zeit: jetztIso,
        ereignis: "max_versuche_erreicht",
        versuch: eintrag.versuche,
        fehlerCode: ausfuehrung.fehlerCode,
      });
    } else {
      const warteMs = backoffBerechnen(eintrag.versuche + 1, {
        basisMs: optionen.basisBackoffMs,
        maxMs: optionen.maxBackoffMs,
      });
      eintrag.status = AUSNAHME_STATUS.OFFEN;
      eintrag.naechsterVersuchAm = new Date(jetztMs + warteMs).toISOString();
      historieAnhaengen(eintrag, {
        zeit: jetztIso,
        ereignis: "fehlgeschlagen_backoff",
        versuch: eintrag.versuche,
        fehlerCode: ausfuehrung.fehlerCode,
        naechsterVersuchAm: eintrag.naechsterVersuchAm,
      });
    }
    await store.setJSON(AUSNAHME_WARTESCHLANGE_KEY, doc);
    return {
      ok: false,
      status: eintrag.status === AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH ? 409 : 502,
      code: eintrag.status === AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH ? "KLAERUNG_ERFORDERLICH" : "WIEDERHOLUNG_FEHLGESCHLAGEN",
      eintrag: bereinigteKopie(eintrag),
    };
  });
}

/**
 * Stellt eine Ausnahme explizit zur manuellen Klärung zurück.
 * @param {any} store
 * @param {string} id
 * @param {{ grund?: string, akteur?: string, jetzt?: Date|string|number, raum?: string, mandantId?: string }} [optionen]
 */
export async function ausnahmeZurKlaerung(store, id, optionen = {}) {
  if (!storeVerfuegbar(store)) {
    return { ok: false, status: 503, code: "STORE_NICHT_VERFUEGBAR", fehler: "Ablage derzeit nicht verfügbar." };
  }
  const jetztIso = new Date(zeitpunktMs(optionen.jetzt)).toISOString();
  const grund = sauberText(optionen.grund || "Zur manuellen Klärung überstellt.", 400);
  const akteur = sauberText(optionen.akteur || "system", 120);

  return unterRaumsperre(AUSNAHME_SPERRE, async () => {
    const roh = await store.get(AUSNAHME_WARTESCHLANGE_KEY, { type: "json" });
    const pr = zustandPruefen(roh);
    if (!pr.ok) return { ok: false, status: 500, code: "WARTESCHLANGE_BESCHAEDIGT", fehler: pr.fehler };
    const eintrag = pr.doc.eintraege.find((e) => istObjekt(e) && e.id === id);
    if (!eintrag || !mandantStimmt(eintrag, optionen)) {
      return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Ausnahme nicht gefunden." };
    }
    if (eintrag.status === AUSNAHME_STATUS.ERLEDIGT) {
      return { ok: false, status: 409, code: "BEREITS_ERLEDIGT", eintrag: bereinigteKopie(eintrag) };
    }
    eintrag.status = AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH;
    eintrag.naechsterVersuchAm = null;
    eintrag.aktualisiertAm = jetztIso;
    historieAnhaengen(eintrag, { zeit: jetztIso, ereignis: "klaerung_erforderlich", grund, akteur });
    await store.setJSON(AUSNAHME_WARTESCHLANGE_KEY, pr.doc);
    return { ok: true, eintrag: bereinigteKopie(eintrag) };
  });
}

/**
 * Markiert eine Ausnahme als manuell oder automatisch erledigt.
 * @param {any} store
 * @param {string} id
 * @param {{ notiz?: string, akteur?: string, jetzt?: Date|string|number, raum?: string, mandantId?: string }} [optionen]
 */
export async function ausnahmeErledigen(store, id, optionen = {}) {
  if (!storeVerfuegbar(store)) {
    return { ok: false, status: 503, code: "STORE_NICHT_VERFUEGBAR", fehler: "Ablage derzeit nicht verfügbar." };
  }
  const jetztIso = new Date(zeitpunktMs(optionen.jetzt)).toISOString();
  const notiz = sauberText(optionen.notiz || "Erledigt.", 400);
  const akteur = sauberText(optionen.akteur || "system", 120);

  return unterRaumsperre(AUSNAHME_SPERRE, async () => {
    const roh = await store.get(AUSNAHME_WARTESCHLANGE_KEY, { type: "json" });
    const pr = zustandPruefen(roh);
    if (!pr.ok) return { ok: false, status: 500, code: "WARTESCHLANGE_BESCHAEDIGT", fehler: pr.fehler };
    const eintrag = pr.doc.eintraege.find((e) => istObjekt(e) && e.id === id);
    if (!eintrag || !mandantStimmt(eintrag, optionen)) {
      return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Ausnahme nicht gefunden." };
    }
    if (eintrag.status === AUSNAHME_STATUS.ERLEDIGT) {
      return { ok: true, idempotent: true, eintrag: bereinigteKopie(eintrag) };
    }
    eintrag.status = AUSNAHME_STATUS.ERLEDIGT;
    eintrag.naechsterVersuchAm = null;
    eintrag.erledigtAm = jetztIso;
    eintrag.aktualisiertAm = jetztIso;
    historieAnhaengen(eintrag, { zeit: jetztIso, ereignis: "erledigt", notiz, akteur });
    await store.setJSON(AUSNAHME_WARTESCHLANGE_KEY, pr.doc);
    return { ok: true, idempotent: false, eintrag: bereinigteKopie(eintrag) };
  });
}
