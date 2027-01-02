/* ==========================================================================
   MONATLICHER RECHNUNGSLAUF-PLANER (WR-04 / W-R09)

   Serverseitige Planung, WAL-gesicherte Ausführung, Nachholung verpasster
   Monate und Einzelkunden-Wiederholung — vollständig entkoppelt von der
   konkreten Rechnungserzeugung über `rechnungErstellenFn`.

   Schutzregeln:
     - Harte Livesperre: `AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = false`.
       `modus: "produktiv"` wird fail-closed mit `LIVE_GESPERRT` abgewiesen.
       `modus: "vorschau"` und `modus: "test"` verbrauchen keine Live-Zähler
       und verändern keinen Live-Zustand.
     - Zeitrechnung ausschließlich in `Europe/Berlin` (DST-sicher über
       `betriebstag` aus `../betriebszeit.mjs`), Abrechnungstag 1..28.
     - WAL-Checkpoints je Lauf und je Kunde (`offen` → `in_arbeit` →
       `erstellt` / `uebersprungen` / `fehler`), serialisiert über
       `unterRaumsperre` plus `ausfuehrungsId`-Lease gegen Doppelabrechnung
       bei Absturz oder Neustart.
     - Strenge Fehlerisolation: 1 fehlerhafter Kunde blockiert niemals die
       übrigen Kunden; Fehler landen redigiert in `ausnahme-warteschlange.mjs`.
   ========================================================================== */

import { randomBytes } from "node:crypto";
import { BETRIEBSZONE, betriebstag } from "../betriebszeit.mjs";
import { unterRaumsperre } from "../raumsperre.mjs";
import { auditDetailsBereinigen } from "../zahlungsadapter.mjs";
import {
  ausnahmeEintragen,
  istNichtWiederholbarerCode,
  textFuerAblageBereinigen,
} from "./ausnahme-warteschlange.mjs";

import {
  autoRechnungslaufLiveFreigegeben,
  pruefeAutoRechnungslaufLive,
} from "./abrechnung-freigaben.mjs";
import { vertragLaufendFuerHintergrund } from "../vertragsstatus-ablage.mjs";

/** Rückwärtskompatible Default-Konstante (`false`). Maßgeblich zur Laufzeit ist `betreiber-freigaben.mjs`. */
export const AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = false;
const autoRechnungslaufLiveOffen = (opts = {}) => autoRechnungslaufLiveFreigegeben(opts);

export const RECHNUNGSLAUF_ZUSTAND_KEY = "abrechnung:rechnungslauf:zustand";
export const RECHNUNGSLAUF_TEST_KEY = "abrechnung:rechnungslauf:test";
export const RECHNUNGSLAUF_TAKT_KEY = "abrechnung:rechnungslauf:takt";
export const RECHNUNGSLAUF_TEST_TAKT_KEY = "abrechnung:rechnungslauf:test:takt";
export const RECHNUNGSLAUF_SPERRE = "@abrechnung-rechnungslauf";
export const RECHNUNGSLAUF_ZONE = BETRIEBSZONE;
export const RECHNUNGSLAUF_STANDARD_TAG = 1;
export const RECHNUNGSLAUF_MAX_NACHHOL_MONATE = 12;
export const RECHNUNGSLAUF_LEASE_TTL_MS = 10 * 60 * 1000;
export const RECHNUNGSLAUF_START_MS = 90_000;
export const RECHNUNGSLAUF_INTERVALL_MS = 60 * 60 * 1000;

export const RECHNUNGSLAUF_MODUS = Object.freeze({
  VORSCHAU: "vorschau",
  TEST: "test",
  PRODUKTIV: "produktiv",
});

export const RECHNUNGSLAUF_STATUS = Object.freeze({
  OFFEN: "offen",
  IN_ARBEIT: "in_arbeit",
  ERSTELLT: "erstellt",
  UEBERSPRUNGEN: "uebersprungen",
  FEHLER: "fehler",
});

const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const KENNUNG_RE = /^[A-Za-z0-9_.:-]{1,120}$/;
const ABGESCHLOSSEN_KUNDEN_STATUS = new Set([RECHNUNGSLAUF_STATUS.ERSTELLT, RECHNUNGSLAUF_STATUS.UEBERSPRUNGEN]);
const istKundeNichtWiederholbar = (stand) => (
  !!stand && (stand.wiederholbar === false || istNichtWiederholbarerCode(stand.fehlerCode))
);

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const neueAusfuehrungsId = () => `rl_${randomBytes(8).toString("hex")}`;
const kundenKey = (raum, mandantId) => `${raum}::${mandantId}`;
const zustandKeyFuerModus = (modus) => (modus === RECHNUNGSLAUF_MODUS.TEST ? RECHNUNGSLAUF_TEST_KEY : RECHNUNGSLAUF_ZUSTAND_KEY);
const taktKeyFuerModus = (modus) => (modus === RECHNUNGSLAUF_MODUS.TEST ? RECHNUNGSLAUF_TEST_TAKT_KEY : RECHNUNGSLAUF_TAKT_KEY);

function zeitpunktMs(jetzt) {
  if (jetzt === undefined || jetzt === null) return Date.now();
  const d = jetzt instanceof Date ? jetzt : new Date(jetzt);
  const ms = d.getTime();
  if (!Number.isFinite(ms)) throw new RangeError("Ungültiger Zeitpunkt.");
  return ms;
}

const sauberText = textFuerAblageBereinigen;

function monatZuIndex(monat) {
  return Number(monat.slice(0, 4)) * 12 + (Number(monat.slice(5, 7)) - 1);
}

function indexZuMonat(idx) {
  const jahr = Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  return `${String(jahr).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
}

function zustandPruefen(roh) {
  if (roh === null || roh === undefined) {
    return { ok: true, doc: { version: 1, letzterAbgeschlossenerMonat: null, laeufe: {} } };
  }
  if (!istObjekt(roh) || !istObjekt(roh.laeufe)) {
    return { ok: false, fehler: "Rechnungslauf-Zustand ist beschädigt (fail-closed)." };
  }
  if (roh.letzterAbgeschlossenerMonat !== null && roh.letzterAbgeschlossenerMonat !== undefined
    && (typeof roh.letzterAbgeschlossenerMonat !== "string" || !MONAT_RE.test(roh.letzterAbgeschlossenerMonat))) {
    return { ok: false, fehler: "letzterAbgeschlossenerMonat ist ungültig (fail-closed)." };
  }
  return {
    ok: true,
    doc: {
      version: Number.isInteger(roh.version) ? roh.version : 1,
      letzterAbgeschlossenerMonat: roh.letzterAbgeschlossenerMonat || null,
      laeufe: { ...roh.laeufe },
    },
  };
}

function kundeNormalisieren(k) {
  if (!istObjekt(k)) return null;
  const raum = typeof k.raum === "string" ? k.raum.trim() : "";
  const mandantId = typeof k.mandantId === "string" ? k.mandantId.trim() : "";
  if (!KENNUNG_RE.test(raum) || !KENNUNG_RE.test(mandantId) || raum.includes("..") || mandantId.includes("..")) {
    return null;
  }
  return { ...k, raum, mandantId };
}

function kundenDeduplizieren(liste) {
  const gesehen = new Set();
  const sauber = [];
  let ungueltig = 0;
  for (const roh of Array.isArray(liste) ? liste : []) {
    const k = kundeNormalisieren(roh);
    if (!k) {
      ungueltig += 1;
      continue;
    }
    const key = kundenKey(k.raum, k.mandantId);
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    sauber.push(k);
  }
  return { kunden: sauber, ungueltig };
}

/**
 * @typedef {{ ok: boolean, kunden?: any[], ungueltig?: number, status?: number, code?: string, fehler?: string }} KundenAufloesung
 */

/**
 * @param {any} optionen
 * @param {string} monat
 * @param {any} ctx
 * @returns {Promise<KundenAufloesung>}
 */
async function kundenFuerMonatAufloesen(optionen, monat, ctx) {
  if (optionen.kunden !== undefined && optionen.kunden !== null) {
    return { ok: true, ...kundenDeduplizieren(optionen.kunden) };
  }
  if (typeof optionen.kundenLadenFn !== "function") {
    return { ok: true, kunden: [], ungueltig: 0 };
  }
  let geladen;
  try {
    geladen = await optionen.kundenLadenFn(monat, ctx);
  } catch (e) {
    return {
      ok: false,
      status: 503,
      code: "KUNDEN_LADEN_FEHLGESCHLAGEN",
      fehler: sauberText(e && e.message ? e.message : String(e), 400),
    };
  }
  if (Array.isArray(geladen)) {
    return { ok: true, ...kundenDeduplizieren(geladen) };
  }
  if (istObjekt(geladen) && geladen.ok === true && Array.isArray(geladen.kunden)) {
    return { ok: true, ...kundenDeduplizieren(geladen.kunden) };
  }
  return {
    ok: false,
    status: istObjekt(geladen) && Number.isInteger(geladen.status) ? geladen.status : 503,
    code: sauberText((geladen && geladen.code) || "KUNDEN_LADEN_FEHLGESCHLAGEN", 80),
    fehler: sauberText((geladen && (geladen.fehler || geladen.meldung)) || "Kundenliste konnte nicht geladen werden.", 400),
  };
}

function laufIstAbgeschlossen(lauf) {
  if (!lauf || !istObjekt(lauf.kunden)) return false;
  const werte = Object.values(lauf.kunden);
  if (!werte.length) return lauf.status === "abgeschlossen";
  return werte.every((k) => istObjekt(k) && ABGESCHLOSSEN_KUNDEN_STATUS.has(k.status));
}

function letzterMonatFortschreiben(doc, abgeschlossenerMonat) {
  if (!doc.letzterAbgeschlossenerMonat) {
    /* Nur übernehmen, wenn kein früherer Lauf im Zustand noch offen/fehlerhaft ist. */
    const frueherOffen = Object.values(doc.laeufe).some((l) => (
      istObjekt(l)
      && typeof l.monat === "string"
      && l.monat < abgeschlossenerMonat
      && l.status !== "abgeschlossen"
    ));
    if (frueherOffen) return;
    doc.letzterAbgeschlossenerMonat = abgeschlossenerMonat;
  }
  let zeiger = monatZuIndex(doc.letzterAbgeschlossenerMonat) + 1;
  while (true) {
    const m = indexZuMonat(zeiger);
    const l = doc.laeufe[m];
    if (l && l.status === "abgeschlossen") {
      doc.letzterAbgeschlossenerMonat = m;
      zeiger += 1;
    } else {
      break;
    }
  }
}

/**
 * Validiert den konfigurierten monatlichen Abrechnungstag (1..28).
 * @param {unknown} tag
 * @returns {{ ok: boolean, tag?: number, fehler?: string }}
 */
export function abrechnungstagPruefen(tag) {
  if (typeof tag !== "number" || !Number.isInteger(tag) || tag < 1 || tag > 28) {
    return { ok: false, fehler: "Abrechnungstag muss eine ganze Zahl zwischen 1 und 28 sein." };
  }
  return { ok: true, tag };
}

/**
 * Ermittelt DST-sicher in `Europe/Berlin`, welcher Abrechnungsmonat (`JJJJ-MM`)
 * zum Zeitpunkt `jetzt` spätestens fällig ist.
 * @param {Date|string|number} [jetzt]
 * @param {number} [abrechnungstag] 1..28
 * @param {string} [zone]
 * @returns {{ stichtag: string, monat: string, tag: number, abrechnungstag: number }}
 */
export function faelligerMonat(jetzt, abrechnungstag = RECHNUNGSLAUF_STANDARD_TAG, zone = RECHNUNGSLAUF_ZONE) {
  const tagPr = abrechnungstagPruefen(abrechnungstag);
  if (!tagPr.ok) throw new RangeError(tagPr.fehler);
  const stichtag = betriebstag(new Date(zeitpunktMs(jetzt)), zone);
  const aktuellerMonat = stichtag.slice(0, 7);
  const lokalerTag = Number(stichtag.slice(8, 10));
  const monat = lokalerTag >= tagPr.tag
    ? aktuellerMonat
    : indexZuMonat(monatZuIndex(aktuellerMonat) - 1);
  return { stichtag, monat, tag: lokalerTag, abrechnungstag: tagPr.tag };
}

/**
 * Berechnet verpasste Monate in deterministischer aufsteigender Reihenfolge
 * (begrenzt, damit kein unbegrenzter Rückstau in einem Lauf abgearbeitet wird).
 * @param {string|null|undefined} letzterAbgeschlossenerMonat
 * @param {string} zielMonat
 * @param {number} [maxMonate]
 * @returns {{ monate: string[], begrenzt: boolean, verbleibend: number }}
 */
export function verpassteMonateBerechnen(
  letzterAbgeschlossenerMonat,
  zielMonat,
  maxMonate = RECHNUNGSLAUF_MAX_NACHHOL_MONATE,
) {
  if (!MONAT_RE.test(String(zielMonat || ""))) {
    throw new RangeError(`Ungültiger Zielmonat: ${String(zielMonat)}`);
  }
  const limit = Number.isInteger(maxMonate) && maxMonate >= 1 ? maxMonate : RECHNUNGSLAUF_MAX_NACHHOL_MONATE;
  if (!letzterAbgeschlossenerMonat) {
    return { monate: [zielMonat], begrenzt: false, verbleibend: 0 };
  }
  if (!MONAT_RE.test(letzterAbgeschlossenerMonat)) {
    throw new RangeError(`Ungültiger Referenzmonat: ${String(letzterAbgeschlossenerMonat)}`);
  }
  const start = monatZuIndex(letzterAbgeschlossenerMonat) + 1;
  const ende = monatZuIndex(zielMonat);
  if (start > ende) {
    return { monate: [], begrenzt: false, verbleibend: 0 };
  }
  const gesamt = ende - start + 1;
  const anzahl = Math.min(gesamt, limit);
  const monate = [];
  for (let i = 0; i < anzahl; i++) {
    monate.push(indexZuMonat(start + i));
  }
  return {
    monate,
    begrenzt: gesamt > limit,
    verbleibend: Math.max(0, gesamt - limit),
  };
}

function storeVerfuegbar(store, schreibend) {
  if (!store || typeof store.get !== "function") return false;
  if (schreibend && typeof store.setJSON !== "function") return false;
  return true;
}

function leaseAktiv(lauf, eigeneId, jetztMs, ttlMs, uebernahme) {
  if (uebernahme || !lauf || !lauf.lease || !lauf.lease.ausfuehrungsId) return false;
  if (lauf.lease.ausfuehrungsId === eigeneId) return false;
  const seitMs = Date.parse(lauf.lease.gehaltenSeit || "");
  if (!Number.isFinite(seitMs)) return true; // fail-closed bei fehlendem/defektem Lease-Zeitstempel
  return jetztMs - seitMs < ttlMs;
}

function kundeAktivGesperrt(stand, lauf, jetztMs, ttlMs, uebernahme) {
  if (uebernahme || !stand || stand.status !== RECHNUNGSLAUF_STATUS.IN_ARBEIT) return false;
  const refZeit = stand.aktualisiertAm || (lauf && lauf.lease && lauf.lease.gehaltenSeit) || "";
  const refMs = Date.parse(refZeit);
  if (!Number.isFinite(refMs)) return true; // fail-closed bei fehlendem/defektem Zeitstempel
  return jetztMs - refMs < ttlMs;
}

async function fehlerInWarteschlange(store, ausnahmeFn, { raum, mandantId, monat, ausfuehrungsId, code, fehler, wiederholbar, jetzt }) {
  const istTimeout = istNichtWiederholbarerCode(code);
  const art = istTimeout ? "zahlungs_timeout" : "rechnungslauf";
  const daten = {
    raum,
    mandantId,
    art,
    fehlerCode: code || "RECHNUNGSLAUF_FEHLER",
    meldung: fehler || "Rechnungserzeugung fehlgeschlagen.",
    dedupKey: `rechnungslauf:${monat}:${raum}:${mandantId}`,
    monat,
    ausfuehrungsId,
    wiederholbar: istTimeout ? false : wiederholbar !== false,
  };
  try {
    if (typeof ausnahmeFn === "function") return await ausnahmeFn(daten);
    return await ausnahmeEintragen(store, daten, { jetzt });
  } catch {
    return { ok: false, code: "AUSNAHME_EINTRAG_FEHLGESCHLAGEN" };
  }
}

/**
 * Führt einen monatlichen Rechnungslauf (oder eine Vorschau) aus.
 * @param {any} store
 * @param {{
 *   modus?: "vorschau"|"test"|"produktiv",
 *   jetzt?: Date|string|number,
 *   abrechnungstag?: number,
 *   zone?: string,
 *   monat?: string,
 *   kunden?: Array<{ raum: string, mandantId: string, [k: string]: any }>,
 *   kundenLadenFn?: (monat: string, ctx: any) => Promise<any>|any,
 *   rechnungErstellenFn?: (kunde: any, ctx: any) => Promise<any>|any,
 *   ausnahmeFn?: (daten: any) => Promise<any>|any,
 *   maxNachholMonate?: number,
 *   leaseTtlMs?: number,
 *   ausfuehrungsId?: string,
 *   uebernahme?: boolean,
 *   vertragStore?: any,
 *   abbruch?: () => boolean,
 * }} [optionen]
 */
export async function rechnungslaufAusfuehren(store, optionen = {}) {
  const modus = optionen.modus || RECHNUNGSLAUF_MODUS.VORSCHAU;
  if (!Object.values(RECHNUNGSLAUF_MODUS).includes(modus)) {
    return { ok: false, status: 422, code: "MODUS_UNGUELTIG", fehler: `Unbekannter Modus: ${String(modus).slice(0, 40)}.` };
  }
  const istProduktiv = modus === RECHNUNGSLAUF_MODUS.PRODUKTIV;
  if (istProduktiv) {
    const livePruef = pruefeAutoRechnungslaufLive();
    if (!livePruef.aktiv) {
      return {
        ok: false,
        status: 403,
        code: "LIVE_GESPERRT",
        fehler: livePruef.code === "NOTAUS_AKTIV" || livePruef.code === "AKTIVIERT_AM_UNGUELTIG"
          ? livePruef.grund
          : "Automatischer produktiver Rechnungslauf ist gesperrt (AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN=false).",
      };
    }
  }

  const tagPr = abrechnungstagPruefen(optionen.abrechnungstag ?? RECHNUNGSLAUF_STANDARD_TAG);
  if (!tagPr.ok) return { ok: false, status: 422, code: "ABRECHNUNGSTAG_UNGUELTIG", fehler: tagPr.fehler };

  let jetztMs;
  let faellig;
  try {
    jetztMs = zeitpunktMs(optionen.jetzt);
    faellig = faelligerMonat(jetztMs, tagPr.tag, optionen.zone || RECHNUNGSLAUF_ZONE);
  } catch (e) {
    return { ok: false, status: 422, code: "ZEIT_UNGUELTIG", fehler: e && e.message ? e.message : String(e) };
  }
  const jetztIso = new Date(jetztMs).toISOString();
  const istVorschau = modus === RECHNUNGSLAUF_MODUS.VORSCHAU;

  if (optionen.monat !== undefined && optionen.monat !== null && !MONAT_RE.test(optionen.monat)) {
    return { ok: false, status: 422, code: "MONAT_UNGUELTIG", fehler: "Ungültiger Monat (JJJJ-MM erwartet)." };
  }

  if (!storeVerfuegbar(store, !istVorschau)) {
    return { ok: false, status: 503, code: "STORE_NICHT_VERFUEGBAR", fehler: "Ablage derzeit nicht verfügbar." };
  }
  if (!istVorschau && typeof optionen.rechnungErstellenFn !== "function") {
    return { ok: false, status: 422, code: "RECHNUNG_FN_FEHLT", fehler: "rechnungErstellenFn ist außerhalb der Vorschau Pflicht." };
  }

  const statischeKunden = optionen.kunden !== undefined && optionen.kunden !== null
    ? kundenDeduplizieren(optionen.kunden)
    : null;
  const stateKey = zustandKeyFuerModus(modus);
  const abbruch = typeof optionen.abbruch === "function" ? optionen.abbruch : () => false;
  const leaseTtlMs = Number.isInteger(optionen.leaseTtlMs) && optionen.leaseTtlMs >= 0
    ? optionen.leaseTtlMs
    : RECHNUNGSLAUF_LEASE_TTL_MS;

  let rohZustand;
  try {
    rohZustand = await store.get(stateKey, { type: "json" });
  } catch {
    return { ok: false, status: 503, code: "STORE_NICHT_LESBAR", fehler: "Rechnungslauf-Zustand derzeit nicht lesbar." };
  }
  const pr = zustandPruefen(rohZustand);
  if (!pr.ok) {
    return { ok: false, status: 500, code: "ZUSTAND_BESCHAEDIGT", fehler: pr.fehler };
  }

  const nachholBasis = optionen.monat
    ? { monate: [optionen.monat], begrenzt: false, verbleibend: 0 }
    : verpassteMonateBerechnen(pr.doc.letzterAbgeschlossenerMonat, faellig.monat, optionen.maxNachholMonate);

  let nachhol = nachholBasis;
  if (istProduktiv) {
    const livePruef = pruefeAutoRechnungslaufLive({
      stichtag: faellig.stichtag,
      monat: optionen.monat || undefined,
    });
    if (!livePruef.aktiv) {
      return {
        ok: false,
        status: 403,
        code: livePruef.code === "RUECKWIRKUNG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "LIVE_GESPERRT",
        fehler: livePruef.grund || "Automatischer produktiver Rechnungslauf ist gesperrt.",
      };
    }
    if (livePruef.aktiviertTag) {
      const mindestMonat = livePruef.aktiviertTag.slice(0, 7);
      const gefiltert = nachholBasis.monate.filter((m) => m >= mindestMonat);
      nachhol = { ...nachholBasis, monate: gefiltert };
    }
  }

  /* Vorschau: keinerlei Schreibzugriffe, kein Verbrauch von Live-Zählern oder Ausnahmen. */
  if (istVorschau) {
    const monatsErgebnisse = [];
    let gesamtUngueltig = 0;
    for (const monat of nachhol.monate) {
      /** @type {KundenAufloesung} */
      const kundenErg = statischeKunden
        ? { ok: true, ...statischeKunden }
        : await kundenFuerMonatAufloesen(optionen, monat, {
            monat,
            modus,
            stichtag: faellig.stichtag,
            jetztIso,
            ausfuehrungsId: null,
          });
      if (!kundenErg.ok) {
        return {
          ok: false,
          status: kundenErg.status,
          code: kundenErg.code,
          fehler: kundenErg.fehler,
          monat,
          monate: monatsErgebnisse,
        };
      }
      gesamtUngueltig += kundenErg.ungueltig;
      const altLauf = pr.doc.laeufe[monat] || null;
      const eintraege = [];
      for (const k of kundenErg.kunden) {
        const key = kundenKey(k.raum, k.mandantId);
        const stand = altLauf && istObjekt(altLauf.kunden) ? altLauf.kunden[key] : null;
        if (stand && ABGESCHLOSSEN_KUNDEN_STATUS.has(stand.status)) {
          eintraege.push({ raum: k.raum, mandantId: k.mandantId, status: stand.status, rechnungsNr: stand.rechnungsNr || null, vorschau: true });
          continue;
        }
        if (!(await vertragLaufendFuerHintergrund(optionen.vertragStore || store, k.raum, k.mandantId, faellig.stichtag))) {
          eintraege.push({ raum: k.raum, mandantId: k.mandantId, status: RECHNUNGSLAUF_STATUS.UEBERSPRUNGEN, grund: "vertrag_beendet", vorschau: true });
          continue;
        }
        if (typeof optionen.rechnungErstellenFn === "function") {
          const v = await optionen.rechnungErstellenFn(k, {
            monat,
            modus,
            vorschau: true,
            stichtag: faellig.stichtag,
            jetztIso,
            ausfuehrungsId: null,
          });
          eintraege.push({
            raum: k.raum,
            mandantId: k.mandantId,
            status: v && v.ok === false ? RECHNUNGSLAUF_STATUS.FEHLER : RECHNUNGSLAUF_STATUS.OFFEN,
            vorschau: true,
            ergebnis: v ? (typeof v === "string" ? sauberText(v) : auditDetailsBereinigen(v)) : null,
          });
        } else {
          eintraege.push({ raum: k.raum, mandantId: k.mandantId, status: RECHNUNGSLAUF_STATUS.OFFEN, vorschau: true });
        }
      }
      monatsErgebnisse.push({ monat, eintraege });
    }
    return {
      ok: true,
      modus,
      stichtag: faellig.stichtag,
      zielMonat: faellig.monat,
      liveZaehlerVerbraucht: false,
      ungueltigeKunden: statischeKunden ? statischeKunden.ungueltig : gesamtUngueltig,
      begrenzt: nachhol.begrenzt,
      verbleibend: nachhol.verbleibend,
      monate: monatsErgebnisse,
    };
  }

  const ausfuehrungsId = typeof optionen.ausfuehrungsId === "string" && KENNUNG_RE.test(optionen.ausfuehrungsId)
    ? optionen.ausfuehrungsId
    : neueAusfuehrungsId();

  const monatsErgebnisse = [];
  let abgebrochen = false;
  let gesamtErstellt = 0;
  let gesamtUebersprungen = 0;
  let gesamtBereitsErledigt = 0;
  let gesamtFehler = 0;
  let gesamtUngueltig = 0;

  for (const monat of nachhol.monate) {
    if (abbruch()) {
      abgebrochen = true;
      break;
    }

    /** @type {KundenAufloesung} */
    const kundenErg = statischeKunden
      ? { ok: true, ...statischeKunden }
      : await kundenFuerMonatAufloesen(optionen, monat, {
          monat,
          modus,
          stichtag: faellig.stichtag,
          jetztIso,
          ausfuehrungsId,
        });
    if (!kundenErg.ok) {
      return {
        ok: false,
        status: kundenErg.status,
        code: kundenErg.code,
        fehler: kundenErg.fehler,
        monat,
        monate: monatsErgebnisse,
      };
    }
    const { kunden, ungueltig } = kundenErg;
    gesamtUngueltig += ungueltig;

    /* Lease-Übernahme und Kunden-Initialisierung atomar unter RECHNUNGSLAUF_SPERRE. */
    const startErg = await unterRaumsperre(RECHNUNGSLAUF_SPERRE, async () => {
      const aktuellRoh = await store.get(stateKey, { type: "json" });
      const aktPr = zustandPruefen(aktuellRoh);
      if (!aktPr.ok) return { ok: false, status: 500, code: "ZUSTAND_BESCHAEDIGT", fehler: aktPr.fehler };
      const doc = aktPr.doc;
      const lauf = istObjekt(doc.laeufe[monat])
        ? { ...doc.laeufe[monat], kunden: istObjekt(doc.laeufe[monat].kunden) ? { ...doc.laeufe[monat].kunden } : {} }
        : {
            monat,
            modus,
            ausfuehrungsId,
            status: RECHNUNGSLAUF_STATUS.OFFEN,
            gestartetAm: jetztIso,
            abgeschlossenAm: null,
            lease: null,
            kunden: {},
          };

      if (leaseAktiv(lauf, ausfuehrungsId, jetztMs, leaseTtlMs, optionen.uebernahme === true)) {
        return { ok: false, status: 409, code: "LAUF_GESPERRT", fehler: `Rechnungslauf ${monat} wird bereits ausgeführt.` };
      }

      lauf.ausfuehrungsId = ausfuehrungsId;
      lauf.status = RECHNUNGSLAUF_STATUS.IN_ARBEIT;
      lauf.lease = { ausfuehrungsId, gehaltenSeit: jetztIso };
      for (const k of kunden) {
        const key = kundenKey(k.raum, k.mandantId);
        if (!lauf.kunden[key]) {
          lauf.kunden[key] = {
            raum: k.raum,
            mandantId: k.mandantId,
            status: RECHNUNGSLAUF_STATUS.OFFEN,
            ausfuehrungsId: null,
            rechnungsNr: null,
            fehlerCode: null,
            fehler: null,
            versuche: 0,
            aktualisiertAm: jetztIso,
          };
        }
      }
      doc.laeufe[monat] = lauf;
      await store.setJSON(stateKey, doc);
      return { ok: true, lauf };
    });

    if (!startErg.ok) {
      return {
        ok: false,
        status: startErg.status,
        code: startErg.code,
        fehler: startErg.fehler,
        monat,
        monate: monatsErgebnisse,
      };
    }

    let erstellt = 0;
    let uebersprungen = 0;
    let bereitsErledigt = 0;
    let fehler = 0;
    const eintraege = [];

    let monatAbgeschlossen = false;
    try {
      for (const k of kunden) {
        if (abbruch()) {
          abgebrochen = true;
          break;
        }
        const key = kundenKey(k.raum, k.mandantId);

        const checkpointVor = await unterRaumsperre(RECHNUNGSLAUF_SPERRE, async () => {
          const aktPr = zustandPruefen(await store.get(stateKey, { type: "json" }));
          if (!aktPr.ok) return { ok: false, code: "ZUSTAND_BESCHAEDIGT" };
          const doc = aktPr.doc;
          const lauf = doc.laeufe[monat];
          if (!lauf || lauf.lease?.ausfuehrungsId !== ausfuehrungsId) {
            return { ok: true, leaseVerloren: true };
          }
          const stand = lauf.kunden[key];
          if (ABGESCHLOSSEN_KUNDEN_STATUS.has(stand.status)) {
            return { ok: true, skip: true, stand: { ...stand } };
          }
          if (istKundeNichtWiederholbar(stand)) {
            return { ok: true, skip: true, nichtWiederholbar: true, stand: { ...stand } };
          }
          const wiederaufnahme = stand.status === RECHNUNGSLAUF_STATUS.IN_ARBEIT;
          const kundenAusfId = wiederaufnahme && stand.ausfuehrungsId ? stand.ausfuehrungsId : ausfuehrungsId;
          stand.status = RECHNUNGSLAUF_STATUS.IN_ARBEIT;
          stand.ausfuehrungsId = kundenAusfId;
          stand.versuche = (Number.isInteger(stand.versuche) ? stand.versuche : 0) + 1;
          stand.aktualisiertAm = jetztIso;
          if (lauf.lease && lauf.lease.ausfuehrungsId === ausfuehrungsId) {
            lauf.lease.gehaltenSeit = jetztIso;
          }
          await store.setJSON(stateKey, doc);
          return { ok: true, skip: false, wiederaufnahme, kundenAusfId };
        });

        if (!checkpointVor.ok) {
          return { ok: false, status: 500, code: checkpointVor.code, monat, monate: monatsErgebnisse };
        }
        if (checkpointVor.leaseVerloren) {
          abgebrochen = true;
          break;
        }
        if (checkpointVor.skip) {
          if (checkpointVor.nichtWiederholbar) {
            fehler += 1;
            eintraege.push({
              raum: k.raum,
              mandantId: k.mandantId,
              status: RECHNUNGSLAUF_STATUS.FEHLER,
              fehlerCode: checkpointVor.stand.fehlerCode || "NICHT_WIEDERHOLBAR",
              nichtWiederholbar: true,
              klaerungErforderlich: true,
            });
            continue;
          }
          if (checkpointVor.stand.status === RECHNUNGSLAUF_STATUS.ERSTELLT) erstellt += 1;
          else uebersprungen += 1;
          bereitsErledigt += 1;
          eintraege.push({ raum: k.raum, mandantId: k.mandantId, status: checkpointVor.stand.status, uebersprungenBereitsErledigt: true });
          continue;
        }

        let ergebnis;
        try {
          if (!(await vertragLaufendFuerHintergrund(optionen.vertragStore || store, k.raum, k.mandantId, faellig.stichtag))) {
            ergebnis = { ok: true, status: RECHNUNGSLAUF_STATUS.UEBERSPRUNGEN, rechnungsNr: null };
          } else {
            const rohErg = await unterRaumsperre(k.raum, () => optionen.rechnungErstellenFn(k, {
              monat,
              modus,
              vorschau: false,
              stichtag: faellig.stichtag,
              jetztIso,
              ausfuehrungsId: checkpointVor.kundenAusfId,
              wiederaufnahme: checkpointVor.wiederaufnahme,
            }));
            if (rohErg && rohErg.ok === true) {
              ergebnis = {
                ok: true,
                status: rohErg.status === RECHNUNGSLAUF_STATUS.UEBERSPRUNGEN
                  ? RECHNUNGSLAUF_STATUS.UEBERSPRUNGEN
                  : RECHNUNGSLAUF_STATUS.ERSTELLT,
                rechnungsNr: typeof rohErg.rechnungsNr === "string" ? sauberText(rohErg.rechnungsNr, 80) : null,
              };
            } else {
              const errCode = sauberText((rohErg && rohErg.code) || "RECHNUNGSLAUF_FEHLER", 80);
              ergebnis = {
                ok: false,
                code: errCode,
                fehler: sauberText((rohErg && (rohErg.fehler || rohErg.meldung)) || "Rechnungserzeugung fehlgeschlagen.", 400),
                wiederholbar: !(rohErg && rohErg.wiederholbar === false) && !istNichtWiederholbarerCode(errCode),
              };
            }
          }
        } catch (e) {
          const errCode = sauberText((e && e.code) || "EXCEPTION", 80);
          ergebnis = {
            ok: false,
            code: errCode,
            fehler: sauberText(e && e.message ? e.message : String(e), 400),
            wiederholbar: !istNichtWiederholbarerCode(errCode),
          };
        }

        let checkpointNachStatus = "ok";
        await unterRaumsperre(RECHNUNGSLAUF_SPERRE, async () => {
          const aktPr = zustandPruefen(await store.get(stateKey, { type: "json" }));
          if (!aktPr.ok) {
            checkpointNachStatus = "zustand";
            return;
          }
          const doc = aktPr.doc;
          const lauf = doc.laeufe[monat];
          if (!lauf || lauf.lease?.ausfuehrungsId !== ausfuehrungsId) {
            checkpointNachStatus = "lease_verloren";
            return;
          }
          const stand = lauf.kunden?.[key];
          if (!stand || ABGESCHLOSSEN_KUNDEN_STATUS.has(stand.status)) {
            checkpointNachStatus = "bereits_abgeschlossen";
            return;
          }
          stand.aktualisiertAm = jetztIso;
          if (ergebnis.ok) {
            stand.status = ergebnis.status;
            stand.rechnungsNr = ergebnis.rechnungsNr;
            stand.fehlerCode = null;
            stand.fehler = null;
            stand.wiederholbar = true;
          } else {
            stand.status = RECHNUNGSLAUF_STATUS.FEHLER;
            stand.fehlerCode = ergebnis.code;
            stand.fehler = ergebnis.fehler;
            stand.wiederholbar = ergebnis.wiederholbar !== false && !istNichtWiederholbarerCode(ergebnis.code);
          }
          await store.setJSON(stateKey, doc);
        });
        if (checkpointNachStatus === "lease_verloren") {
          abgebrochen = true;
          break;
        }
        if (checkpointNachStatus !== "ok") {
          continue;
        }

        if (ergebnis.ok) {
          if (ergebnis.status === RECHNUNGSLAUF_STATUS.ERSTELLT) erstellt += 1;
          else uebersprungen += 1;
          eintraege.push({ raum: k.raum, mandantId: k.mandantId, status: ergebnis.status, rechnungsNr: ergebnis.rechnungsNr });
        } else {
          fehler += 1;
          await fehlerInWarteschlange(store, optionen.ausnahmeFn, {
            raum: k.raum,
            mandantId: k.mandantId,
            monat,
            ausfuehrungsId: checkpointVor.kundenAusfId,
            code: ergebnis.code,
            fehler: ergebnis.fehler,
            wiederholbar: ergebnis.wiederholbar,
            jetzt: jetztMs,
          });
          eintraege.push({
            raum: k.raum,
            mandantId: k.mandantId,
            status: RECHNUNGSLAUF_STATUS.FEHLER,
            fehlerCode: ergebnis.code,
            fehler: ergebnis.fehler,
          });
        }
      }
    } finally {
      await unterRaumsperre(RECHNUNGSLAUF_SPERRE, async () => {
        const aktPr = zustandPruefen(await store.get(stateKey, { type: "json" }));
        if (!aktPr.ok) return;
        const doc = aktPr.doc;
        const lauf = doc.laeufe[monat];
        if (!lauf || lauf.lease?.ausfuehrungsId !== ausfuehrungsId) return;
        lauf.lease = null;
        const leerOhneFehler = Object.keys(lauf.kunden).length === 0 && ungueltig === 0 && !abgebrochen && fehler === 0;
        if (!abgebrochen && (leerOhneFehler || laufIstAbgeschlossen(lauf))) {
          lauf.status = "abgeschlossen";
          lauf.abgeschlossenAm = jetztIso;
          letzterMonatFortschreiben(doc, monat);
        } else if (Object.values(lauf.kunden).some((s) => istObjekt(s) && s.status === RECHNUNGSLAUF_STATUS.FEHLER)) {
          lauf.status = "teilweise_fehlerhaft";
        } else {
          lauf.status = RECHNUNGSLAUF_STATUS.OFFEN;
        }
        monatAbgeschlossen = lauf.status === "abgeschlossen";
        await store.setJSON(stateKey, doc);
      });
    }

    gesamtErstellt += erstellt;
    gesamtUebersprungen += uebersprungen;
    gesamtBereitsErledigt += bereitsErledigt;
    gesamtFehler += fehler;
    monatsErgebnisse.push({
      monat,
      erstellt,
      uebersprungen,
      bereitsErledigt,
      fehler,
      abgeschlossen: monatAbgeschlossen,
      eintraege,
    });
  }

  return {
    ok: true,
    modus,
    ausfuehrungsId,
    stichtag: faellig.stichtag,
    zielMonat: faellig.monat,
    abgebrochen,
    liveZaehlerVerbraucht: false,
    ungueltigeKunden: statischeKunden ? statischeKunden.ungueltig : gesamtUngueltig,
    begrenzt: nachhol.begrenzt,
    verbleibend: nachhol.verbleibend,
    erstellt: gesamtErstellt,
    uebersprungen: gesamtUebersprungen,
    bereitsErledigt: gesamtBereitsErledigt,
    fehler: gesamtFehler,
    monate: monatsErgebnisse,
  };
}

/**
 * Manuelle Trockenlauf-Vorschau ohne Live-Zähler- oder Zustandsänderung.
 * @param {any} store
 * @param {Parameters<typeof rechnungslaufAusfuehren>[1]} [optionen]
 */
export function laufVorschau(store, optionen = {}) {
  return rechnungslaufAusfuehren(store, { ...optionen, modus: RECHNUNGSLAUF_MODUS.VORSCHAU });
}

/**
 * Wiederholt gezielt genau einen Kunden für einen Abrechnungsmonat, ohne andere
 * Kunden zu berühren oder bereits erstellte Rechnungen doppelt auszuführen.
 * @param {any} store
 * @param {{
 *   modus?: "test"|"produktiv",
 *   monat: string,
 *   kunde: { raum: string, mandantId: string, [k: string]: any },
 *   rechnungErstellenFn: (kunde: any, ctx: any) => Promise<any>|any,
 *   ausnahmeFn?: (daten: any) => Promise<any>|any,
 *   jetzt?: Date|string|number,
 *   ausfuehrungsId?: string,
 *   leaseTtlMs?: number,
 *   uebernahme?: boolean,
 * }} optionen
 */
export async function einzelKundeWiederholen(store, optionen) {
  const modus = optionen && optionen.modus ? optionen.modus : RECHNUNGSLAUF_MODUS.TEST;
  if (modus === RECHNUNGSLAUF_MODUS.PRODUKTIV) {
    const livePruef = pruefeAutoRechnungslaufLive({
      monat: optionen && typeof optionen.monat === "string" ? optionen.monat : undefined,
    });
    if (!livePruef.aktiv) {
      return {
        ok: false,
        status: 403,
        code: livePruef.code === "RUECKWIRKUNG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "LIVE_GESPERRT",
        fehler: livePruef.code === "RUECKWIRKUNG_GESPERRT" || livePruef.code === "NOTAUS_AKTIV" || livePruef.code === "AKTIVIERT_AM_UNGUELTIG"
          ? livePruef.grund
          : "Produktive Einzelkunden-Wiederholung ist gesperrt (AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN=false).",
      };
    }
  }
  if (modus !== RECHNUNGSLAUF_MODUS.TEST && modus !== RECHNUNGSLAUF_MODUS.PRODUKTIV) {
    return { ok: false, status: 422, code: "MODUS_UNGUELTIG", fehler: "Ungültiger Modus für Einzelkunden-Wiederholung." };
  }
  if (!optionen || !MONAT_RE.test(String(optionen.monat || ""))) {
    return { ok: false, status: 422, code: "MONAT_UNGUELTIG", fehler: "Ungültiger Monat (JJJJ-MM erwartet)." };
  }
  const kunde = kundeNormalisieren(optionen.kunde);
  if (!kunde) {
    return { ok: false, status: 422, code: "KUNDE_UNGUELTIG", fehler: "Ungültiger Kunde (raum/mandantId)." };
  }
  if (typeof optionen.rechnungErstellenFn !== "function") {
    return { ok: false, status: 422, code: "RECHNUNG_FN_FEHLT", fehler: "rechnungErstellenFn fehlt." };
  }
  if (!storeVerfuegbar(store, true)) {
    return { ok: false, status: 503, code: "STORE_NICHT_VERFUEGBAR", fehler: "Ablage derzeit nicht verfügbar." };
  }

  const jetztMs = zeitpunktMs(optionen.jetzt);
  const jetztIso = new Date(jetztMs).toISOString();
  const stichtag = betriebstag(new Date(jetztMs), RECHNUNGSLAUF_ZONE);
  if (modus === RECHNUNGSLAUF_MODUS.PRODUKTIV) {
    const tagPruef = pruefeAutoRechnungslaufLive({ stichtag, monat: optionen.monat });
    if (!tagPruef.aktiv) {
      return {
        ok: false,
        status: 403,
        code: tagPruef.code === "RUECKWIRKUNG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "LIVE_GESPERRT",
        fehler: tagPruef.grund || "Produktive Einzelkunden-Wiederholung ist gesperrt.",
      };
    }
  }
  const stateKey = zustandKeyFuerModus(modus);
  const key = kundenKey(kunde.raum, kunde.mandantId);
  const monat = optionen.monat;
  const leaseTtlMs = Number.isInteger(optionen.leaseTtlMs) && optionen.leaseTtlMs >= 0
    ? optionen.leaseTtlMs
    : RECHNUNGSLAUF_LEASE_TTL_MS;
  const uebernahme = optionen.uebernahme === true;
  const ausfuehrungsId = typeof optionen.ausfuehrungsId === "string" && KENNUNG_RE.test(optionen.ausfuehrungsId)
    ? optionen.ausfuehrungsId
    : neueAusfuehrungsId();

  const vor = await unterRaumsperre(RECHNUNGSLAUF_SPERRE, async () => {
    const aktPr = zustandPruefen(await store.get(stateKey, { type: "json" }));
    if (!aktPr.ok) return { ok: false, status: 500, code: "ZUSTAND_BESCHAEDIGT", fehler: aktPr.fehler };
    const doc = aktPr.doc;
    const lauf = istObjekt(doc.laeufe[monat])
      ? { ...doc.laeufe[monat], kunden: istObjekt(doc.laeufe[monat].kunden) ? { ...doc.laeufe[monat].kunden } : {} }
      : {
          monat,
          modus,
          ausfuehrungsId,
          status: RECHNUNGSLAUF_STATUS.OFFEN,
          gestartetAm: jetztIso,
          abgeschlossenAm: null,
          lease: null,
          kunden: {},
        };
    if (leaseAktiv(lauf, ausfuehrungsId, jetztMs, leaseTtlMs, uebernahme)) {
      return { ok: false, status: 409, code: "LAUF_GESPERRT", fehler: `Rechnungslauf ${monat} wird bereits ausgeführt.` };
    }
    const stand = lauf.kunden[key] || {
      raum: kunde.raum,
      mandantId: kunde.mandantId,
      status: RECHNUNGSLAUF_STATUS.OFFEN,
      ausfuehrungsId: null,
      rechnungsNr: null,
      fehlerCode: null,
      fehler: null,
      wiederholbar: true,
      versuche: 0,
      aktualisiertAm: jetztIso,
    };
    if (ABGESCHLOSSEN_KUNDEN_STATUS.has(stand.status)) {
      return { ok: true, idempotent: true, status: stand.status, rechnungsNr: stand.rechnungsNr || null };
    }
    if (istKundeNichtWiederholbar(stand)) {
      return {
        ok: false,
        status: 409,
        code: "NICHT_WIEDERHOLBAR",
        fehler: "Unklare Zahlung / Timeout darf nicht automatisch wiederholt werden.",
        monat,
        raum: kunde.raum,
        mandantId: kunde.mandantId,
      };
    }
    if (kundeAktivGesperrt(stand, lauf, jetztMs, leaseTtlMs, uebernahme)) {
      return {
        ok: false,
        status: 409,
        code: "LAUF_GESPERRT",
        fehler: `Kunde ${kunde.mandantId} wird für ${monat} bereits verarbeitet.`,
      };
    }
    const wiederaufnahme = stand.status === RECHNUNGSLAUF_STATUS.IN_ARBEIT;
    stand.status = RECHNUNGSLAUF_STATUS.IN_ARBEIT;
    stand.ausfuehrungsId = wiederaufnahme && stand.ausfuehrungsId ? stand.ausfuehrungsId : ausfuehrungsId;
    stand.versuche = (Number.isInteger(stand.versuche) ? stand.versuche : 0) + 1;
    stand.aktualisiertAm = jetztIso;
    lauf.lease = { ausfuehrungsId, gehaltenSeit: jetztIso };
    lauf.kunden[key] = stand;
    doc.laeufe[monat] = lauf;
    await store.setJSON(stateKey, doc);
    return { ok: true, idempotent: false, wiederaufnahme, kundenAusfId: stand.ausfuehrungsId };
  });

  if (!vor.ok || vor.idempotent) return vor;

  let ergebnis;
  let leaseVerloren = false;
  let kundeFehlt = false;
  let bereitsAbgeschlossen = false;
  let vorhandenStatus = null;
  let vorhandenNr = null;
  try {
    const rohErg = await unterRaumsperre(kunde.raum, () => optionen.rechnungErstellenFn(kunde, {
      monat,
      modus,
      vorschau: false,
      einzelWiederholung: true,
      stichtag,
      ausfuehrungsId: vor.kundenAusfId,
      wiederaufnahme: vor.wiederaufnahme,
    }));
    if (rohErg && rohErg.ok === true) {
      ergebnis = {
        ok: true,
        status: rohErg.status === RECHNUNGSLAUF_STATUS.UEBERSPRUNGEN
          ? RECHNUNGSLAUF_STATUS.UEBERSPRUNGEN
          : RECHNUNGSLAUF_STATUS.ERSTELLT,
        rechnungsNr: typeof rohErg.rechnungsNr === "string" ? sauberText(rohErg.rechnungsNr, 80) : null,
      };
    } else {
      const errCode = sauberText((rohErg && rohErg.code) || "RECHNUNGSLAUF_FEHLER", 80);
      ergebnis = {
        ok: false,
        code: errCode,
        fehler: sauberText((rohErg && (rohErg.fehler || rohErg.meldung)) || "Wiederholung fehlgeschlagen.", 400),
        wiederholbar: !(rohErg && rohErg.wiederholbar === false) && !istNichtWiederholbarerCode(errCode),
      };
    }
  } catch (e) {
    const errCode = sauberText((e && e.code) || "EXCEPTION", 80);
    ergebnis = {
      ok: false,
      code: errCode,
      fehler: sauberText(e && e.message ? e.message : String(e), 400),
      wiederholbar: !istNichtWiederholbarerCode(errCode),
    };
  } finally {
    await unterRaumsperre(RECHNUNGSLAUF_SPERRE, async () => {
      const aktPr = zustandPruefen(await store.get(stateKey, { type: "json" }));
      if (!aktPr.ok) return;
      const doc = aktPr.doc;
      const lauf = doc.laeufe[monat];
      if (!lauf || lauf.lease?.ausfuehrungsId !== ausfuehrungsId) {
        leaseVerloren = true;
        return;
      }
      lauf.lease = null;
      if (ergebnis) {
        const stand = lauf.kunden?.[key];
        if (!stand) {
          kundeFehlt = true;
          await store.setJSON(stateKey, doc);
          return;
        }
        if (ABGESCHLOSSEN_KUNDEN_STATUS.has(stand.status)) {
          bereitsAbgeschlossen = true;
          vorhandenStatus = stand.status;
          vorhandenNr = stand.rechnungsNr || null;
          await store.setJSON(stateKey, doc);
          return;
        }
        stand.aktualisiertAm = jetztIso;
        if (ergebnis.ok) {
          stand.status = ergebnis.status;
          stand.rechnungsNr = ergebnis.rechnungsNr;
          stand.fehlerCode = null;
          stand.fehler = null;
          stand.wiederholbar = true;
          if (laufIstAbgeschlossen(lauf)) {
            lauf.status = "abgeschlossen";
            lauf.abgeschlossenAm = jetztIso;
            letzterMonatFortschreiben(doc, monat);
          }
        } else {
          stand.status = RECHNUNGSLAUF_STATUS.FEHLER;
          stand.fehlerCode = ergebnis.code;
          stand.fehler = ergebnis.fehler;
          stand.wiederholbar = ergebnis.wiederholbar !== false && !istNichtWiederholbarerCode(ergebnis.code);
          lauf.status = "teilweise_fehlerhaft";
        }
      }
      await store.setJSON(stateKey, doc);
    });
  }

  if (leaseVerloren) {
    return {
      ok: false,
      status: 409,
      code: "LEASE_VERLOREN",
      fehler: "Wiederholung wurde durch einen neueren Lauf abgelöst.",
      monat,
      raum: kunde.raum,
      mandantId: kunde.mandantId,
    };
  }
  if (kundeFehlt) {
    return {
      ok: false,
      status: 409,
      code: "KUNDE_FEHLT",
      fehler: "Kundeneintrag wurde während der Wiederholung entfernt.",
      monat,
      raum: kunde.raum,
      mandantId: kunde.mandantId,
    };
  }
  if (bereitsAbgeschlossen) {
    return {
      ok: true,
      idempotent: true,
      status: vorhandenStatus,
      rechnungsNr: vorhandenNr,
      monat,
      raum: kunde.raum,
      mandantId: kunde.mandantId,
    };
  }

  if (!ergebnis.ok) {
    await fehlerInWarteschlange(store, optionen.ausnahmeFn, {
      raum: kunde.raum,
      mandantId: kunde.mandantId,
      monat,
      ausfuehrungsId: vor.kundenAusfId,
      code: ergebnis.code,
      fehler: ergebnis.fehler,
      wiederholbar: ergebnis.wiederholbar,
      jetzt: jetztMs,
    });
    return {
      ok: false,
      status: 502,
      code: ergebnis.code,
      fehler: ergebnis.fehler,
      monat,
      raum: kunde.raum,
      mandantId: kunde.mandantId,
    };
  }

  return {
    ok: true,
    idempotent: false,
    monat,
    raum: kunde.raum,
    mandantId: kunde.mandantId,
    status: ergebnis.status,
    rechnungsNr: ergebnis.rechnungsNr,
  };
}

/* ==========================================================================
   HINTERGRUND-TAKT (W-R09)

   Idempotenter, stoppbarer Server-Takt analog zu `tarif-rabatt-takt.mjs`:
     - Gekoppelt an `CENTRIC_AUFRAEUMEN` (Vorgabe `an`; `aus` schaltet ab).
       Es gibt keinen eigenen ENV-Schalter für die Livesperre.
     - Beide Timer (`setTimeout` + `setInterval`) sind `.unref()`'d und über
       `rechnungslaufTaktStoppen()` beim Herunterfahren sofort stoppbar.
     - In-Prozess-Re-Entrancy-Schutz (`TAKT_LAEUFT`) plus `RECHNUNGSLAUF_SPERRE`
       plus Lease-Wiederaufnahme über `RECHNUNGSLAUF_LEASE_TTL_MS`.
     - Fail-closed: Solange `modus !== "test"` und
       `AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN !== true`, wird ein strukturierter
       Sperrzustand (`gesperrt_live_schalter`) unter `RECHNUNGSLAUF_TAKT_KEY`
       abgelegt — ohne Live-Rechnungen, ohne Änderung an `RECHNUNGSLAUF_ZUSTAND_KEY`
       und ohne Log-Flut je Takt.
   ========================================================================== */

let TAKT_START_TIMER = null;
let TAKT_INTERVALL_TIMER = null;
let TAKT_LAEUFT = false;
let TAKT_GESTOPPT = false;
let TAKT_GESPERRT_GELOGGT = false;
let TAKT_AKTUELLE_START_MS = RECHNUNGSLAUF_START_MS;
let TAKT_AKTUELLES_INTERVALL_MS = RECHNUNGSLAUF_INTERVALL_MS;
/** @type {Promise<any> | null} */
let TAKT_AKTIVER_LAUF = null;
/** @type {Record<string, any> | null} */
let TAKT_LETZTER_STATUS = null;

function taktZeitpunktMs(opt) {
  if (opt && typeof opt.clock === "function") return zeitpunktMs(opt.clock());
  if (opt && opt.jetzt !== undefined && opt.jetzt !== null) return zeitpunktMs(opt.jetzt);
  if (opt && typeof opt.jetztFn === "function") return zeitpunktMs(opt.jetztFn());
  return Date.now();
}

async function naechsterFaelligerMonatErmitteln(store, stateKey, jetztMs, abrechnungstag, zone, maxNachholMonate) {
  const faellig = faelligerMonat(jetztMs, abrechnungstag, zone);
  if (!storeVerfuegbar(store, false)) {
    return { faellig, naechsterFaelligerMonat: faellig.monat, letzterAbgeschlossenerMonat: null, zustandFehler: null };
  }
  let roh;
  try {
    roh = await store.get(stateKey, { type: "json" });
  } catch {
    return { faellig, naechsterFaelligerMonat: faellig.monat, letzterAbgeschlossenerMonat: null, zustandFehler: "store_nicht_lesbar" };
  }
  const pr = zustandPruefen(roh);
  if (!pr.ok) {
    return { faellig, naechsterFaelligerMonat: faellig.monat, letzterAbgeschlossenerMonat: null, zustandFehler: pr.fehler };
  }
  const letzter = pr.doc.letzterAbgeschlossenerMonat;
  if (!letzter) {
    return { faellig, naechsterFaelligerMonat: faellig.monat, letzterAbgeschlossenerMonat: null, zustandFehler: null };
  }
  const verpasste = verpassteMonateBerechnen(letzter, faellig.monat, maxNachholMonate);
  const naechster = verpasste.monate.length > 0
    ? verpasste.monate[0]
    : indexZuMonat(monatZuIndex(faellig.monat) + 1);
  return { faellig, naechsterFaelligerMonat: naechster, letzterAbgeschlossenerMonat: letzter, zustandFehler: null };
}

async function taktStatusSpeichern(store, key, statusDoc) {
  if (!storeVerfuegbar(store, true)) return false;
  try {
    await unterRaumsperre(RECHNUNGSLAUF_SPERRE, async () => {
      await store.setJSON(key, statusDoc);
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Liefert den aktuellen Status des Rechnungslauf-Hintergrundtakts (nur Metadaten).
 */
export function rechnungslaufTaktStatus() {
  return {
    aktiv: Boolean(TAKT_START_TIMER || TAKT_INTERVALL_TIMER),
    laeuft: TAKT_LAEUFT,
    gestoppt: TAKT_GESTOPPT,
    liveFreigegeben: autoRechnungslaufLiveOffen(),
    startVerzoegerungMs: TAKT_AKTUELLE_START_MS,
    intervallMs: TAKT_AKTUELLES_INTERVALL_MS,
    status: TAKT_LETZTER_STATUS ? TAKT_LETZTER_STATUS.status : "wartend",
    letzterTaktIso: TAKT_LETZTER_STATUS ? TAKT_LETZTER_STATUS.letzterTaktIso : null,
    naechsterFaelligerMonat: TAKT_LETZTER_STATUS ? TAKT_LETZTER_STATUS.naechsterFaelligerMonat : null,
    letzterStand: TAKT_LETZTER_STATUS ? { ...TAKT_LETZTER_STATUS } : null,
  };
}

/**
 * Führt genau einen idempotenten Takt-Durchgang des Rechnungslauf-Planers aus.
 * Solange `modus !== "test"` und `AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN !== true`,
 * wird fail-closed `gesperrt_live_schalter` protokolliert, ohne Rechnungen zu
 * erzeugen oder Kundendaten zu verändern.
 *
 * @param {any} store
 * @param {{
 *   modus?: "produktiv"|"vorschau"|"test"|string,
 *   clock?: () => Date|string|number,
 *   jetzt?: Date|string|number,
 *   jetztFn?: () => Date|string|number,
 *   abrechnungstag?: number,
 *   zone?: string,
 *   kunden?: Array<{ raum: string, mandantId: string, [k: string]: any }>,
 *   kundenLadenFn?: (monat: string, ctx: any) => Promise<any>|any,
 *   rechnungErstellenFn?: (kunde: any, ctx: any) => Promise<any>|any,
 *   ausnahmeFn?: (daten: any) => Promise<any>|any,
 *   maxNachholMonate?: number,
 *   leaseTtlMs?: number,
 *   ausfuehrungsId?: string,
 *   uebernahme?: boolean,
 *   vertragStore?: any,
 *   abbruch?: () => boolean,
 *   logger?: { log?: Function, error?: Function },
 * }} [opt]
 */
export async function rechnungslaufTaktEinmalig(store, opt = {}) {
  const logger = opt && opt.logger ? opt.logger : console;
  const liveFreigegeben = autoRechnungslaufLiveOffen();

  let jetztMs;
  try {
    jetztMs = taktZeitpunktMs(opt);
  } catch (e) {
    const fehlerDoc = {
      status: "fehler",
      modus: typeof opt.modus === "string" ? sauberText(opt.modus, 40) : RECHNUNGSLAUF_MODUS.PRODUKTIV,
      liveFreigegeben,
      letzterTaktIso: new Date().toISOString(),
      naechsterFaelligerMonat: null,
      fehlerCode: "ZEIT_UNGUELTIG",
      fehler: sauberText(e && e.message ? e.message : String(e), 200),
    };
    TAKT_LETZTER_STATUS = { ...fehlerDoc };
    return { ok: false, uebersprungen: true, code: "ZEIT_UNGUELTIG", ...fehlerDoc };
  }
  const jetztIso = new Date(jetztMs).toISOString();

  if (TAKT_LAEUFT) {
    return {
      ok: true,
      uebersprungen: true,
      status: "bereits_aktiv",
      grund: "reentrancy_schutz",
      liveFreigegeben,
      letzterTaktIso: jetztIso,
    };
  }

  const tagPr = abrechnungstagPruefen(opt.abrechnungstag ?? RECHNUNGSLAUF_STANDARD_TAG);
  if (!tagPr.ok) {
    const fehlerDoc = {
      status: "fehler",
      modus: typeof opt.modus === "string" ? sauberText(opt.modus, 40) : RECHNUNGSLAUF_MODUS.PRODUKTIV,
      liveFreigegeben,
      letzterTaktIso: jetztIso,
      naechsterFaelligerMonat: null,
      fehlerCode: "ABRECHNUNGSTAG_UNGUELTIG",
      fehler: tagPr.fehler,
    };
    TAKT_LETZTER_STATUS = { ...fehlerDoc };
    return { ok: false, uebersprungen: true, code: "ABRECHNUNGSTAG_UNGUELTIG", ...fehlerDoc };
  }

  const zone = opt.zone || RECHNUNGSLAUF_ZONE;
  const istTestModus = opt.modus === RECHNUNGSLAUF_MODUS.TEST;
  const stateKey = istTestModus ? RECHNUNGSLAUF_TEST_KEY : RECHNUNGSLAUF_ZUSTAND_KEY;
  const taktKey = taktKeyFuerModus(istTestModus ? RECHNUNGSLAUF_MODUS.TEST : RECHNUNGSLAUF_MODUS.PRODUKTIV);

  TAKT_LAEUFT = true;
  /** @type {Promise<any>} */
  const lauf = (async () => {
    let erm;
    try {
      erm = await naechsterFaelligerMonatErmitteln(store, stateKey, jetztMs, tagPr.tag, zone, opt.maxNachholMonate);
    } catch (e) {
      const fehlerDoc = {
        status: "fehler",
        modus: istTestModus ? RECHNUNGSLAUF_MODUS.TEST : (typeof opt.modus === "string" ? sauberText(opt.modus, 40) : RECHNUNGSLAUF_MODUS.PRODUKTIV),
        liveFreigegeben,
        letzterTaktIso: jetztIso,
        naechsterFaelligerMonat: null,
        fehlerCode: "ZEIT_UNGUELTIG",
        fehler: sauberText(e && e.message ? e.message : String(e), 200),
      };
      TAKT_LETZTER_STATUS = { ...fehlerDoc };
      return { ok: false, uebersprungen: true, code: "ZEIT_UNGUELTIG", ...fehlerDoc };
    }

    if (!istTestModus) {
      const taktPruef = pruefeAutoRechnungslaufLive({ stichtag: erm.faellig.stichtag });
      if (taktPruef.aktiv && taktPruef.aktiviertTag) {
        const mindestMonat = taktPruef.aktiviertTag.slice(0, 7);
        if (erm.naechsterFaelligerMonat && erm.naechsterFaelligerMonat < mindestMonat) {
          erm = { ...erm, naechsterFaelligerMonat: mindestMonat };
        }
      }
      if (!taktPruef.aktiv && taktPruef.code === "RUECKWIRKUNG_GESPERRT") {
        const statusDoc = {
          status: "gesperrt_rueckwirkung",
          modus: typeof opt.modus === "string" ? sauberText(opt.modus, 40) : RECHNUNGSLAUF_MODUS.PRODUKTIV,
          liveFreigegeben: true,
          letzterTaktIso: jetztIso,
          stichtag: erm.faellig.stichtag,
          zone,
          abrechnungstag: tagPr.tag,
          naechsterFaelligerMonat: erm.naechsterFaelligerMonat,
          letzterAbgeschlossenerMonat: erm.letzterAbgeschlossenerMonat,
          aktiviertAm: taktPruef.aktiviertAm,
        };
        const gespeichert = await taktStatusSpeichern(store, RECHNUNGSLAUF_TAKT_KEY, statusDoc);
        TAKT_LETZTER_STATUS = { ...statusDoc };
        return {
          ok: true,
          uebersprungen: true,
          ...statusDoc,
          ...(gespeichert ? {} : { speicherFehler: true }),
        };
      }
    }

    if (!istTestModus && !liveFreigegeben) {
      const statusDoc = {
        status: "gesperrt_live_schalter",
        modus: typeof opt.modus === "string" ? sauberText(opt.modus, 40) : RECHNUNGSLAUF_MODUS.PRODUKTIV,
        liveFreigegeben: false,
        letzterTaktIso: jetztIso,
        stichtag: erm.faellig.stichtag,
        zone,
        abrechnungstag: tagPr.tag,
        naechsterFaelligerMonat: erm.naechsterFaelligerMonat,
        letzterAbgeschlossenerMonat: erm.letzterAbgeschlossenerMonat,
      };
      const gespeichert = await taktStatusSpeichern(store, RECHNUNGSLAUF_TAKT_KEY, statusDoc);
      TAKT_LETZTER_STATUS = { ...statusDoc };
      if (!TAKT_GESPERRT_GELOGGT) {
        TAKT_GESPERRT_GELOGGT = true;
        logger.log?.(
          `Rechnungslauf-Takt gesperrt (AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN=false, nächster fälliger Monat: ${erm.naechsterFaelligerMonat}).`,
        );
      }
      return {
        ok: true,
        uebersprungen: true,
        ...statusDoc,
        ...(gespeichert ? {} : { speicherFehler: true }),
      };
    }

    const ausfuehrungsModus = istTestModus
      ? RECHNUNGSLAUF_MODUS.TEST
      : ((opt.modus === undefined || opt.modus === null || opt.modus === RECHNUNGSLAUF_MODUS.PRODUKTIV)
          ? RECHNUNGSLAUF_MODUS.PRODUKTIV
          : null);
    if (!ausfuehrungsModus) {
      const fehlerDoc = {
        status: "fehler",
        modus: typeof opt.modus === "string" ? sauberText(opt.modus, 40) : String(opt.modus).slice(0, 40),
        liveFreigegeben,
        letzterTaktIso: jetztIso,
        stichtag: erm.faellig.stichtag,
        zone,
        abrechnungstag: tagPr.tag,
        naechsterFaelligerMonat: erm.naechsterFaelligerMonat,
        letzterAbgeschlossenerMonat: erm.letzterAbgeschlossenerMonat,
        fehlerCode: "MODUS_UNGUELTIG",
        fehler: `Ungültiger Takt-Modus: ${sauberText(String(opt.modus), 40)}. Erlaubt sind "test" oder "produktiv".`,
      };
      await taktStatusSpeichern(store, taktKey, fehlerDoc);
      TAKT_LETZTER_STATUS = { ...fehlerDoc };
      return { ok: false, uebersprungen: true, code: "MODUS_UNGUELTIG", ...fehlerDoc };
    }
    const erg = await rechnungslaufAusfuehren(store, {
      modus: ausfuehrungsModus,
      jetzt: jetztMs,
      abrechnungstag: tagPr.tag,
      zone,
      ...(opt.kunden !== undefined && opt.kunden !== null ? { kunden: opt.kunden } : {}),
      ...(typeof opt.kundenLadenFn === "function" ? { kundenLadenFn: opt.kundenLadenFn } : {}),
      rechnungErstellenFn: opt.rechnungErstellenFn,
      ausnahmeFn: opt.ausnahmeFn,
      maxNachholMonate: opt.maxNachholMonate,
      leaseTtlMs: opt.leaseTtlMs,
      ausfuehrungsId: opt.ausfuehrungsId,
      uebernahme: opt.uebernahme,
      abbruch: opt.abbruch,
    });

    if (!erg.ok) {
      const istGesperrt = erg.code === "LAUF_GESPERRT";
      const statusDoc = {
        status: istGesperrt ? "gesperrt_lauf_aktiv" : "fehler",
        modus: ausfuehrungsModus,
        liveFreigegeben,
        letzterTaktIso: jetztIso,
        stichtag: erm.faellig.stichtag,
        zone,
        abrechnungstag: tagPr.tag,
        naechsterFaelligerMonat: erg.monat || erm.naechsterFaelligerMonat,
        letzterAbgeschlossenerMonat: erm.letzterAbgeschlossenerMonat,
        fehlerCode: erg.code,
      };
      await taktStatusSpeichern(store, taktKey, statusDoc);
      TAKT_LETZTER_STATUS = { ...statusDoc };
      return {
        ok: false,
        uebersprungen: istGesperrt,
        code: erg.code,
        ...statusDoc,
        ergebnis: erg,
      };
    }

    const nach = await naechsterFaelligerMonatErmitteln(store, stateKey, jetztMs, tagPr.tag, zone, opt.maxNachholMonate);
    const monateListe = Array.isArray(erg.monate) ? erg.monate : [];
    const status = erg.abgebrochen
      ? "abgebrochen"
      : (monateListe.length === 0
          ? "nichts_faellig"
          : (erg.fehler > 0 ? "teilweise_fehlerhaft" : "abgeschlossen"));
    const statusDoc = {
      status,
      modus: ausfuehrungsModus,
      liveFreigegeben,
      letzterTaktIso: jetztIso,
      stichtag: erg.stichtag,
      zone,
      abrechnungstag: tagPr.tag,
      naechsterFaelligerMonat: nach.naechsterFaelligerMonat,
      letzterAbgeschlossenerMonat: nach.letzterAbgeschlossenerMonat,
      erstellt: erg.erstellt,
      uebersprungenKunden: erg.uebersprungen,
      bereitsErledigt: erg.bereitsErledigt,
      fehler: erg.fehler,
    };
    await taktStatusSpeichern(store, taktKey, statusDoc);
    TAKT_LETZTER_STATUS = { ...statusDoc };
    return {
      ok: true,
      ...statusDoc,
      uebersprungen: monateListe.length === 0,
      ergebnis: erg,
    };
  })();

  TAKT_AKTIVER_LAUF = lauf;
  try {
    return await lauf;
  } finally {
    TAKT_LAEUFT = false;
    if (TAKT_AKTIVER_LAUF === lauf) TAKT_AKTIVER_LAUF = null;
  }
}

/**
 * Startet den periodischen Rechnungslauf-Takt (beide Timer `.unref()`'d).
 * Gekoppelt an `CENTRIC_AUFRAEUMEN` (Vorgabe `an`, `aus` schaltet ab).
 *
 * @param {any} store
 * @param {{
 *   startVerzoegerungMs?: number,
 *   intervallMs?: number,
 *   env?: NodeJS.ProcessEnv,
 *   modus?: "produktiv"|"vorschau"|"test"|string,
 *   clock?: () => Date|string|number,
 *   jetztFn?: () => Date|string|number,
 *   abrechnungstag?: number,
 *   zone?: string,
 *   kunden?: Array<{ raum: string, mandantId: string, [k: string]: any }>,
 *   kundenLadenFn?: (monat: string, ctx: any) => Promise<any>|any,
 *   rechnungErstellenFn?: (kunde: any, ctx: any) => Promise<any>|any,
 *   ausnahmeFn?: (daten: any) => Promise<any>|any,
 *   maxNachholMonate?: number,
 *   leaseTtlMs?: number,
 *   logger?: { log?: Function, error?: Function },
 * }} [opt]
 */
export function rechnungslaufTaktStarten(store, opt = {}) {
  const env = opt.env || process.env;
  if (TAKT_START_TIMER || TAKT_INTERVALL_TIMER) return false;
  if (String(env.CENTRIC_AUFRAEUMEN || "an").trim().toLowerCase() === "aus") return false;

  const startVerzoegerungMs = Number.isInteger(opt.startVerzoegerungMs) && opt.startVerzoegerungMs >= 0
    ? opt.startVerzoegerungMs
    : RECHNUNGSLAUF_START_MS;
  const intervallMs = Number.isInteger(opt.intervallMs) && opt.intervallMs >= 10
    ? opt.intervallMs
    : RECHNUNGSLAUF_INTERVALL_MS;

  TAKT_AKTUELLE_START_MS = startVerzoegerungMs;
  TAKT_AKTUELLES_INTERVALL_MS = intervallMs;
  TAKT_GESTOPPT = false;
  TAKT_GESPERRT_GELOGGT = false;

  const logger = opt.logger || console;
  const tick = () => {
    if (TAKT_LAEUFT || TAKT_GESTOPPT) return Promise.resolve();
    return rechnungslaufTaktEinmalig(store, {
      ...opt,
      abbruch: () => TAKT_GESTOPPT,
    }).catch((e) => {
      logger.error?.(`Rechnungslauf-Takt fehlgeschlagen: ${e && e.message ? e.message : String(e)}`);
    });
  };

  TAKT_START_TIMER = setTimeout(() => {
    TAKT_START_TIMER = null;
    tick();
  }, startVerzoegerungMs);
  TAKT_START_TIMER.unref();

  TAKT_INTERVALL_TIMER = setInterval(tick, intervallMs);
  TAKT_INTERVALL_TIMER.unref();

  return true;
}

/**
 * Stoppt alle Timer des Rechnungslauf-Takts sofort (idempotent) und liefert
 * ein Drain-Promise auf einen ggf. noch laufenden Durchgang.
 */
export function rechnungslaufTaktStoppen() {
  TAKT_GESTOPPT = true;
  if (TAKT_START_TIMER) {
    clearTimeout(TAKT_START_TIMER);
    TAKT_START_TIMER = null;
  }
  if (TAKT_INTERVALL_TIMER) {
    clearInterval(TAKT_INTERVALL_TIMER);
    TAKT_INTERVALL_TIMER = null;
  }
  return TAKT_AKTIVER_LAUF ?? Promise.resolve();
}
