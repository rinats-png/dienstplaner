/* ==========================================================================
   TARIF-WEG — Gemeinsame Routen-Verdrahtung & Shadow-Telemetrie (§ 12 D-08)

   Zentraler Adapter für Server-Routen über dem reinen Kern `tarifzugriff.mjs`:
     - lädt Preis-Cache und minimalen Kunden-Override fail-closed (503 in `strikt`)
     - setzt im Shadow-Mode (`CENTRIC_TARIFDURCHSETZUNG="protokoll"`, Default)
       den Header `x-centric-tarif-pruefung: waere-blockiert`
     - erfasst PII-freie, mandantenfreie Shadow-Telemetrie (begrenzter
       In-Memory-Zähler + Spurzeile ohne Personen-/Mandantenkennung)
     - erzeugt neutrale HTTP-403-/503-Antworten ohne interne oder fremde Daten
   ========================================================================== */

import {
  TARIF_FEHLERCODES,
  pruefeTarifZugriff,
  tarifDurchsetzungModus,
  tarifFehlerAntwort,
  tarifShadowEreignis,
} from "./tarifzugriff.mjs";
import { kundenOverrideFuerTarifpruefung, preisCacheAusStoreLaden } from "./preisverwaltung.mjs";
import { TARIF_RANG_VOLL } from "./preise.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { protokoll } from "./schutz.mjs";

const SHADOW_ZAEHLER_MAX = 500;
const SHADOW_LOG_MAX = 500;
const SHADOW_LOG_FENSTER_MS = 60 * 60 * 1000;
/** @type {Set<string>} */
const BEKANNTE_CODES = new Set(Object.values(TARIF_FEHLERCODES));
const BEKANNTE_TARIFE = new Set(TARIF_RANG_VOLL);
const FUNKTIONS_KEY_FORM = /^[A-Za-z0-9_:-]{1,32}$/;
/** @type {Map<string, number>} */
const shadowZaehler = new Map();
/** @type {Map<string, number>} */
const striktZaehler = new Map();
/** @type {Map<string, number>} */
const shadowLogZuletzt = new Map();

const block503 = (durchsetzung, funktionsNr) => ({
  erlaubt: false,
  blockiert: true,
  waereBlockiert: true,
  status: 503,
  code: "TARIFPRUEFUNG_NICHT_VERFUEGBAR",
  grund: "Die Tarifprüfung ist derzeit nicht verfügbar.",
  durchsetzung,
  funktionsNr: typeof funktionsNr === "string" ? funktionsNr : null,
});

const shadowTarifWert = (tarif) => {
  if (tarif === null || tarif === undefined || tarif === "") return "kein_tarif";
  if (typeof tarif === "string" && BEKANNTE_TARIFE.has(tarif)) return tarif;
  return "unbekannt";
};
const shadowTarifAusSchluessel = (tarif) => {
  if (tarif === "kein_tarif") return "kein_tarif";
  if (BEKANNTE_TARIFE.has(tarif)) return tarif;
  return "unbekannt";
};

const shadowSchluessel = (ev) => {
  const fn = typeof ev.funktionsNr === "string" && FUNKTIONS_KEY_FORM.test(ev.funktionsNr) ? ev.funktionsNr : "unbekannt";
  const code = typeof ev.code === "string" && BEKANNTE_CODES.has(ev.code) ? ev.code : "SONSTIGER_CODE";
  const tarif = shadowTarifWert(ev.tarif);
  return `${fn}|${code}|${tarif}`;
};

const jsonAntwort = (daten, status = 200) => new Response(JSON.stringify(daten), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

/** Wandelt ein blockiertes Tarifprüfungsergebnis sicher in HTTP 503 oder neutrales HTTP 403 um. */
export function tarifAntwortAus(erg) {
  if (erg && erg.status === 503) {
    return {
      status: 503,
      koerper: {
        ok: false,
        code: erg.code || "TARIFPRUEFUNG_NICHT_VERFUEGBAR",
        fehler: erg.grund || "Die Tarifprüfung ist derzeit nicht verfügbar.",
      },
    };
  }
  return tarifFehlerAntwort(erg);
}

/** Markiert Shadow-Mode-Antworten mit `x-centric-tarif-pruefung: waere-blockiert`. */
export function mitTarifHinweis(res, erg) {
  if (res && erg && erg.waereBlockiert && !erg.blockiert) {
    try {
      const kopf = new Headers(res.headers);
      kopf.set("x-centric-tarif-pruefung", "waere-blockiert");
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers: kopf });
    } catch {
      try { res.headers.set("x-centric-tarif-pruefung", "waere-blockiert"); } catch { /* unveränderliche Response */ }
    }
  }
  return res;
}

/** Liefert eine Kopie des aktuellen PII-freien Shadow-Zählers (für Diagnose/Tests). */
export function tarifShadowZaehler() {
  return Object.fromEntries(shadowZaehler);
}

/** Liefert eine Kopie des aktuellen PII-freien Strikt-Blockier-Zählers (nur HTTP 403, keine 503-Storefehler). */
export function tarifStriktZaehler() {
  return Object.fromEntries(striktZaehler);
}

const SHADOW_AUSWERTUNG_MAX = 50;
const SHADOW_ZUSATZ_FORM = /^Tarifzugriff ([A-Za-z0-9_:-]{1,32}) \(([A-Z0-9_]{1,48})\) \[shadow\]$/;
const STRIKT_ZUSATZ_FORM = /^Tarifzugriff ([A-Za-z0-9_:-]{1,32}) \(([A-Z0-9_]{1,48})\)$/;
const SHADOW_WEG_FORM = /^\/?[a-z][a-z0-9_-]*(?:\/[a-z][a-z0-9_-]*){0,4}$/;
const SHADOW_ROLLE_FORM = /^[a-z][a-z0-9_-]{0,23}$/;
const SHADOW_ZEIT_FORM = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

const plusZaehl = (map, key, n = 1) => { map.set(key, (map.get(key) || 0) + n); };
const zaehlListe = (map, feld) => [...map.entries()]
  .sort((a, b) => (b[1] - a[1]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  .slice(0, SHADOW_AUSWERTUNG_MAX)
  .map(([wert, anzahl]) => ({ [feld]: wert, anzahl }));

/**
 * Aggregierte, PII- und mandantenfreie Auswertung der `tarif-shadow`-Ereignisse
 * (`waere-blockiert`) sowie der realen `strikt`-Abweisungen (`abgewiesen`, 403)
 * für die Betreiberkonsole (§ 12 D-08 / 08.03).
 *
 * Bewertet `waere-blockiert` unverändert für Bereitschaftsprüfungen; ergänzt
 * `striktAbgewiesen` rein additiv, ohne Personen-, Mandanten- oder rohe Freitextfelder.
 * @param {Array<any>} spurZeilen
 * @param {{ zaehler?: Record<string, number> | null, striktZaehler?: Record<string, number> | null, durchsetzung?: string }} [opt]
 */
export function tarifShadowAuswertung(spurZeilen, {
  zaehler = null,
  striktZaehler: striktMap = null,
  durchsetzung = tarifDurchsetzungModus(),
} = {}) {
  const normModus = typeof durchsetzung === "string" ? durchsetzung.trim().toLowerCase() : "";
  const modus = normModus === "strikt" || normModus === "aus" ? normModus : "protokoll";
  const nachFunktion = new Map();
  const nachCode = new Map();
  const nachWeg = new Map();
  const nachRolle = new Map();
  let gesamt = 0;
  let letztesEreignis = null;

  const sNachFunktion = new Map();
  const sNachCode = new Map();
  const sNachWeg = new Map();
  const sNachRolle = new Map();
  let sGesamt = 0;
  let sLetztesEreignis = null;

  for (const z of Array.isArray(spurZeilen) ? spurZeilen : []) {
    if (!z || typeof z !== "object") continue;
    if (z.kennung === "tarif-shadow" && z.ausgang === "waere-blockiert") {
      gesamt += 1;
      const treffer = typeof z.zusatz === "string" ? SHADOW_ZUSATZ_FORM.exec(z.zusatz) : null;
      const fn = treffer && FUNKTIONS_KEY_FORM.test(treffer[1]) ? treffer[1] : "unbekannt";
      const code = treffer && BEKANNTE_CODES.has(treffer[2]) ? treffer[2] : "SONSTIGER_CODE";
      const weg = typeof z.weg === "string" && z.weg.length <= 60 && SHADOW_WEG_FORM.test(z.weg) ? z.weg : "unbekannt";
      const rolle = typeof z.rolle === "string" && SHADOW_ROLLE_FORM.test(z.rolle) ? z.rolle : "unbekannt";
      plusZaehl(nachFunktion, fn);
      plusZaehl(nachCode, code);
      plusZaehl(nachWeg, weg);
      plusZaehl(nachRolle, rolle);
      if (typeof z.zeit === "string" && SHADOW_ZEIT_FORM.test(z.zeit) && (!letztesEreignis || z.zeit > letztesEreignis)) {
        letztesEreignis = z.zeit;
      }
      continue;
    }
    if (z.ausgang === "abgewiesen" && typeof z.zusatz === "string") {
      const sTreffer = STRIKT_ZUSATZ_FORM.exec(z.zusatz);
      if (!sTreffer || !BEKANNTE_CODES.has(sTreffer[2])) continue;
      sGesamt += 1;
      const fn = FUNKTIONS_KEY_FORM.test(sTreffer[1]) ? sTreffer[1] : "unbekannt";
      const code = sTreffer[2];
      const weg = typeof z.weg === "string" && z.weg.length <= 60 && SHADOW_WEG_FORM.test(z.weg) ? z.weg : "unbekannt";
      const rolle = typeof z.rolle === "string" && SHADOW_ROLLE_FORM.test(z.rolle) ? z.rolle : "unbekannt";
      plusZaehl(sNachFunktion, fn);
      plusZaehl(sNachCode, code);
      plusZaehl(sNachWeg, weg);
      plusZaehl(sNachRolle, rolle);
      if (typeof z.zeit === "string" && SHADOW_ZEIT_FORM.test(z.zeit) && (!sLetztesEreignis || z.zeit > sLetztesEreignis)) {
        sLetztesEreignis = z.zeit;
      }
    }
  }

  const pFunktion = new Map();
  const pCode = new Map();
  const pTarif = new Map();
  let prozessGesamt = 0;
  if (zaehler && typeof zaehler === "object") {
    for (const [schluessel, wert] of Object.entries(zaehler)) {
      if (typeof wert !== "number" || !Number.isInteger(wert) || wert <= 0) continue;
      const teile = schluessel.split("|");
      const fn = teile.length === 3 && FUNKTIONS_KEY_FORM.test(teile[0]) ? teile[0] : "unbekannt";
      const code = teile.length === 3 && BEKANNTE_CODES.has(teile[1]) ? teile[1] : "SONSTIGER_CODE";
      const tarif = teile.length === 3 ? shadowTarifAusSchluessel(teile[2]) : "unbekannt";
      prozessGesamt += wert;
      plusZaehl(pFunktion, fn, wert);
      plusZaehl(pCode, code, wert);
      plusZaehl(pTarif, tarif, wert);
    }
  }

  const spFunktion = new Map();
  const spCode = new Map();
  const spTarif = new Map();
  let sProzessGesamt = 0;
  if (striktMap && typeof striktMap === "object") {
    for (const [schluessel, wert] of Object.entries(striktMap)) {
      if (typeof wert !== "number" || !Number.isInteger(wert) || wert <= 0) continue;
      const teile = schluessel.split("|");
      const fn = teile.length === 3 && FUNKTIONS_KEY_FORM.test(teile[0]) ? teile[0] : "unbekannt";
      const code = teile.length === 3 && BEKANNTE_CODES.has(teile[1]) ? teile[1] : "SONSTIGER_CODE";
      const tarif = teile.length === 3 ? shadowTarifAusSchluessel(teile[2]) : "unbekannt";
      sProzessGesamt += wert;
      plusZaehl(spFunktion, fn, wert);
      plusZaehl(spCode, code, wert);
      plusZaehl(spTarif, tarif, wert);
    }
  }

  return {
    durchsetzung: modus,
    befundeImFenster: gesamt > 0 || prozessGesamt > 0,
    gesamt,
    nachFunktion: zaehlListe(nachFunktion, "funktionsNr"),
    nachCode: zaehlListe(nachCode, "code"),
    nachWeg: zaehlListe(nachWeg, "weg"),
    nachRolle: zaehlListe(nachRolle, "rolle"),
    letztesEreignis,
    prozessZaehler: {
      gesamt: prozessGesamt,
      nachFunktion: zaehlListe(pFunktion, "funktionsNr"),
      nachCode: zaehlListe(pCode, "code"),
      nachTarif: zaehlListe(pTarif, "tarif"),
    },
    striktAbgewiesen: {
      gesamt: sGesamt,
      nachFunktion: zaehlListe(sNachFunktion, "funktionsNr"),
      nachCode: zaehlListe(sNachCode, "code"),
      nachWeg: zaehlListe(sNachWeg, "weg"),
      nachRolle: zaehlListe(sNachRolle, "rolle"),
      letztesEreignis: sLetztesEreignis,
      prozessZaehler: {
        gesamt: sProzessGesamt,
        nachFunktion: zaehlListe(spFunktion, "funktionsNr"),
        nachCode: zaehlListe(spCode, "code"),
        nachTarif: zaehlListe(spTarif, "tarif"),
      },
    },
    hinweis: "Nur aggregierte, personen- und mandantenfreie Shadow-Treffer (waere-blockiert) sowie Strikt-Abweisungen (403). Lese-Pfade (W170/F18) erscheinen nicht in spurLesen; prozessZaehler gilt seit dem letzten Neustart.",
  };
}

/**
 * Reine Bereitschafts-Vorprüfung vor einem Wechsel von `CENTRIC_TARIFDURCHSETZUNG`
 * auf `"strikt"` (§ 12 D-08 / 08.03). Ändert den Default (`"protokoll"`) nicht.
 * @param {Array<any>} spurZeilen
 * @param {{ zaehler?: Record<string, number> | null, durchsetzung?: string, beobachtungsTage?: number, mindestTage?: number, betreiberFreigabe?: boolean }} [opt]
 */
export function tarifDurchsetzungBereitschaft(spurZeilen, {
  zaehler = null,
  durchsetzung = tarifDurchsetzungModus(),
  beobachtungsTage = 0,
  mindestTage = 14,
  betreiberFreigabe = false,
} = {}) {
  const auswertung = tarifShadowAuswertung(spurZeilen, { zaehler, durchsetzung });
  const tage = Number.isFinite(beobachtungsTage) && beobachtungsTage >= 0 ? Math.floor(beobachtungsTage) : 0;
  const schwelle = Number.isInteger(mindestTage) && mindestTage >= 1 ? mindestTage : 14;
  const fehlend = [];
  if (tage < schwelle) fehlend.push("BEOBACHTUNGSZEITRAUM_ZU_KURZ");
  if (auswertung.befundeImFenster) fehlend.push("SHADOW_BEFUNDE_OFFEN");
  if (betreiberFreigabe !== true) fehlend.push("BETREIBERFREIGABE_FEHLT");
  return Object.freeze({
    aktuellerModus: auswertung.durchsetzung,
    zielModus: "strikt",
    bereit: fehlend.length === 0,
    beobachtungsTage: tage,
    mindestTage: schwelle,
    shadowBefunde: auswertung.gesamt,
    prozessBefunde: auswertung.prozessZaehler.gesamt,
    fehlend: Object.freeze(fehlend),
    auswertung,
    hinweis: "Default bleibt protokoll (Shadow-Mode). Wechsel auf strikt erst ohne offene waere-blockiert-Befunde und mit Betreiberfreigabe.",
  });
}

/** Leert die In-Memory-Shadow- und Strikt-Zähler sowie das Log-Dedup-Fenster (nur für Tests). */
export function tarifShadowZuruecksetzen() {
  shadowZaehler.clear();
  striktZaehler.clear();
  shadowLogZuletzt.clear();
}

/**
 * Erfasst einen Shadow-Treffer (ohne Personen-/Mandantendaten) im begrenzten
 * In-Memory-Zähler und protokolliert höchstens einmal je Schlüssel und Stunde
 * unter der festen Kennung `"tarif-shadow"`.
 */
export async function tarifShadowErfassen(erg, {
  art = "lesen",
  pfad = null,
  rolle = null,
  verfahren = null,
  protokollFn = protokoll,
  jetztMs = Date.now(),
} = {}) {
  const ev = tarifShadowEreignis(erg, { pfad, rolle });
  if (!ev) return null;
  const schluessel = shadowSchluessel({ ...ev, tarif: erg.tarif });
  if (shadowZaehler.has(schluessel) || shadowZaehler.size < SHADOW_ZAEHLER_MAX) {
    shadowZaehler.set(schluessel, (shadowZaehler.get(schluessel) || 0) + 1);
  }
  if (typeof protokollFn === "function") {
    const zuletzt = shadowLogZuletzt.get(schluessel);
    if (zuletzt === undefined || jetztMs - zuletzt >= SHADOW_LOG_FENSTER_MS) {
      if (!shadowLogZuletzt.has(schluessel) && shadowLogZuletzt.size >= SHADOW_LOG_MAX) {
        const aeltester = shadowLogZuletzt.keys().next().value;
        if (aeltester !== undefined) shadowLogZuletzt.delete(aeltester);
      }
      shadowLogZuletzt.set(schluessel, jetztMs);
      const effArt = art === "schreiben" ? "schreiben" : "lesen";
      const effVerfahren = typeof verfahren === "string"
        && /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|token|cookie|code|session|system)$/i.test(verfahren)
        ? verfahren
        : null;
      const werShadow = {
        ...(ev.rolle ? { rolle: ev.rolle } : {}),
        ...(ev.pfad ? { weg: ev.pfad } : {}),
        ...(effVerfahren ? { verfahren: effVerfahren } : {}),
      };
      const fnLabel = ev.funktionsNr && FUNKTIONS_KEY_FORM.test(ev.funktionsNr) ? ev.funktionsNr : "unbekannt";
      const codeLabel = BEKANNTE_CODES.has(ev.code) ? ev.code : "SONSTIGER_CODE";
      const zusatz = `Tarifzugriff ${fnLabel} (${codeLabel}) [shadow]`;
      try {
        await protokollFn(effArt, "tarif-shadow", "waere-blockiert", zusatz, werShadow);
      } catch { /* Shadow-Telemetrie darf niemals eine Anfrage scheitern lassen */ }
    }
  }
  return ev;
}

/**
 * Prüft eine Liste von Tarifprüfungen für einen Betrieb inkl. vorgezogener
 * Ausnahmeprüfung (kein 503 für Pflicht-/DSGVO-/Entfernen-/BR-/Betreiber-Wege),
 * gekapseltem Preis-Cache-Load, fail-closed 503 bei Store-Fehler in `strikt`
 * (nur wenn ohne Override gesperrt wäre) und PII-freier Shadow-Telemetrie.
 */
export async function tarifZugriffListePruefen({
  store,
  s,
  betrieb,
  pruefungen,
  stichtag = betriebstag(new Date()),
  pfad = null,
  art = "schreiben",
  wer = null,
  protokollFn = protokoll,
}) {
  const durchsetzung = tarifDurchsetzungModus();
  const rolle = s && s.rolle ? s.rolle : null;
  if (durchsetzung === "aus") {
    const erste = pruefungen[0] || { funktionsNr: "", modus: "nutzen" };
    return pruefeTarifZugriff({ betrieb, funktionsNr: erste.funktionsNr, stichtag, modus: erste.modus, durchsetzung: "aus", rolle });
  }
  /* Vor jedem Store-Zugriff: reine Stufe-1-Ausnahmen (Pflichtfunktionen, DSGVO, entfernen, BR-Governance) beantworten. */
  const offen = [];
  let letztesAusnahme = null;
  for (const p of pruefungen) {
    const stufe1 = pruefeTarifZugriff({
      betrieb: null,
      funktionsNr: p.funktionsNr,
      stichtag,
      modus: p.modus || "nutzen",
      durchsetzung,
      rolle,
    });
    if (stufe1.stufe === 1 && stufe1.erlaubt && !stufe1.waereBlockiert) {
      letztesAusnahme = stufe1;
      continue;
    }
    offen.push(p);
  }
  if (!offen.length) return letztesAusnahme;

  let cacheFehler = false;
  try {
    const cacheErg = await preisCacheAusStoreLaden(store);
    if (cacheErg && cacheErg.ok === false) cacheFehler = true;
  } catch {
    cacheFehler = true;
  }

  /* Erst ohne Override bewerten, damit 503 bei Store-Fehler nur entsteht, wenn ohne Override wirklich gesperrt wäre. */
  let ohneOvWaereBlockiert = false;
  let ersteBlockierteNr = null;
  for (const p of offen) {
    const vorab = pruefeTarifZugriff({
      betrieb,
      funktionsNr: p.funktionsNr,
      stichtag,
      kundenOverride: null,
      modus: p.modus || "nutzen",
      durchsetzung,
      rolle,
    });
    if (vorab.waereBlockiert) {
      ohneOvWaereBlockiert = true;
      ersteBlockierteNr = p.funktionsNr;
      break;
    }
  }

  const fehlerNr = ersteBlockierteNr || (offen[0] ? offen[0].funktionsNr : null);
  if (cacheFehler && durchsetzung === "strikt" && rolle !== "betreiber" && ohneOvWaereBlockiert) {
    return block503(durchsetzung, fehlerNr);
  }

  let kundenOverride = null;
  if (betrieb && betrieb.id !== undefined && betrieb.id !== null && rolle !== "betriebsrat" && rolle !== "betreiber") {
    const ovErg = await kundenOverrideFuerTarifpruefung(store, {
      raum: s.bestand,
      mandantId: String(betrieb.id),
    });
    if (!ovErg.ok) {
      if (durchsetzung === "strikt" && ohneOvWaereBlockiert) {
        return block503(durchsetzung, fehlerNr);
      }
    } else if (ovErg.vertrag && ovErg.vertrag.aktuell && typeof ovErg.vertrag.aktuell === "object") {
      const akt = ovErg.vertrag.aktuell;
      kundenOverride = {
        ...(akt.gueltigAb !== undefined ? { gueltigAb: akt.gueltigAb } : {}),
        ...(akt.gueltigBis !== undefined ? { gueltigBis: akt.gueltigBis } : {}),
        ...(akt.funktionsumfang !== undefined ? { funktionsumfang: akt.funktionsumfang } : {}),
      };
    }
  }
  let hinweisErg = null;
  let letztes = letztesAusnahme;
  for (const p of offen) {
    const erg = pruefeTarifZugriff({
      betrieb,
      funktionsNr: p.funktionsNr,
      stichtag,
      kundenOverride,
      modus: p.modus || "nutzen",
      durchsetzung,
      rolle,
    });
    if (erg.blockiert) return erg;
    if (erg.waereBlockiert && !hinweisErg) hinweisErg = erg;
    letztes = erg;
  }
  if (hinweisErg) {
    await tarifShadowErfassen(hinweisErg, {
      art,
      pfad: pfad || (wer && wer.weg ? wer.weg : null),
      rolle,
      verfahren: wer && wer.verfahren ? wer.verfahren : null,
      protokollFn,
    });
  }
  return hinweisErg || letztes;
}

/** Prüft eine einzelne Funktionskennung inkl. Override-Laden und Shadow-Telemetrie. */
export async function tarifZugriffPruefen({
  store,
  s,
  betrieb,
  funktionsNr,
  stichtag = betriebstag(new Date()),
  modus = "nutzen",
  pfad = null,
  art = "schreiben",
  wer = null,
  protokollFn = protokoll,
}) {
  return tarifZugriffListePruefen({
    store,
    s,
    betrieb,
    pruefungen: [{ funktionsNr, modus }],
    stichtag,
    pfad,
    art,
    wer,
    protokollFn,
  });
}

/**
 * Komfort-Gate für Feature-Routen: gibt bei Sperre (nur im `strikt`-Modus oder
 * bei Store-Fehler 503) direkt eine fertige HTTP-`Response` zurück.
 */
export async function tarifWegPruefen({
  store,
  s,
  betrieb,
  funktionsNr,
  modus = "nutzen",
  stichtag = betriebstag(new Date()),
  pfad = null,
  art = "lesen",
  k = "",
  wer = null,
  protokollFn = protokoll,
}) {
  const erg = await tarifZugriffPruefen({
    store,
    s,
    betrieb,
    funktionsNr,
    stichtag,
    modus,
    pfad,
    art,
    wer,
    protokollFn,
  });
  if (erg && erg.blockiert) {
    if (erg.status === 403) {
      const sKey = shadowSchluessel({
        funktionsNr: erg.funktionsNr || funktionsNr,
        code: erg.code,
        tarif: erg.tarif,
      });
      if (striktZaehler.has(sKey) || striktZaehler.size < SHADOW_ZAEHLER_MAX) {
        striktZaehler.set(sKey, (striktZaehler.get(sKey) || 0) + 1);
      }
    }
    if (typeof protokollFn === "function") {
      try {
        await protokollFn(art, k || "", "abgewiesen", `Tarifzugriff ${funktionsNr} (${erg.code || erg.status || TARIF_FEHLERCODES.NICHT_ENTHALTEN})`, wer);
      } catch { /* Protokollieren darf die Fehlerantwort nicht verdecken */ }
    }
    const f = tarifAntwortAus(erg);
    return { ok: false, erg, response: jsonAntwort(f.koerper, f.status) };
  }
  return { ok: true, erg };
}
