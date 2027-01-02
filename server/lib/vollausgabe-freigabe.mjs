/* ==========================================================================
   VOLLAUSGABE-FREIGABE — Serverseitige Betreiberfreigabe (W35-31 / ID 71)

   Persistiert die vom Betreiber (mit frischem 2FA-Code) geprüfte Freigabe
   eines vollständigen Kundenexports außerhalb des Betriebsbestands
   (`vollausgabe-freigabe:<raum>:<mandantId>`). Kein Kunden-Endpunkt darf
   diesen Datensatz schreiben. Verhindert selbst behauptete Freigaben und
   synthetische `bestaetigtAm`-Zeitstempel bei `GET /api/vollausgabe`.
   ========================================================================== */

import { KONTAKT_KANAELE, ZWEITER_KONTAKTWEG_KANAELE } from "./betriebs-richtlinien.mjs";

export const VOLLAUSGABE_FREIGABE_FORMAT = 1;
export const VOLLAUSGABE_FREIGABE_PRAEFIX = "vollausgabe-freigabe:";
export const VOLLAUSGABE_FREIGABE_STANDARD_MS = 24 * 60 * 60 * 1000;
export const VOLLAUSGABE_FREIGABE_MAX_MS = 7 * 24 * 60 * 60 * 1000;

const TEIL_RE = /^[A-Za-z0-9._-]{1,120}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const ISO_RE = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const VERBOTENE_GEHEIM_FELDER = new Set(["passwort", "password", "kennwort", "passphrase", "secret", "geheimnis", "token"]);
const ERLAUBTE_FELDER = new Set([
  "format",
  "raum",
  "mandantId",
  "betreiberRef",
  "bestaetigungsRef",
  "berechtigtePersonId",
  "primaerKanal",
  "bestaetigungsKanal",
  "bestaetigtAm",
  "gueltigBis",
  "freigegebenAm",
  "freigegebenDurch",
]);

/** @param {any} x */
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** @param {any} v */
function sauberId(v) {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return ID_RE.test(s) ? s : null;
}

/** @param {any} v */
function isoGueltig(v) {
  if (typeof v !== "string") return false;
  const s = v.trim();
  if (!ISO_RE.test(s)) return false;
  const ms = Date.parse(s);
  return Number.isFinite(ms);
}

/** @param {any} v @param {readonly string[]} erlaubt */
function normKanal(v, erlaubt) {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  return erlaubt.includes(s) ? s : null;
}

/** @param {any} o @param {WeakSet<object>} [gesehen] @param {number} [tiefe] */
function hatVerboteneFelder(o, gesehen = new WeakSet(), tiefe = 0) {
  if (!o || typeof o !== "object") return false;
  if (tiefe > 16) return true;
  if (gesehen.has(o)) return false;
  gesehen.add(o);
  if (Array.isArray(o)) return o.some((x) => hatVerboteneFelder(x, gesehen, tiefe + 1));
  for (const k of Object.keys(o)) {
    if (VERBOTENE_SCHLUESSEL.has(k) || VERBOTENE_GEHEIM_FELDER.has(k.toLowerCase())) return true;
    if (hatVerboteneFelder(o[k], gesehen, tiefe + 1)) return true;
  }
  return false;
}

/**
 * @param {string} raum
 * @param {string} mandantId
 * @returns {string}
 */
export function vollausgabeFreigabeSchluessel(raum, mandantId) {
  for (const t of [raum, mandantId]) {
    if (typeof t !== "string" || !TEIL_RE.test(t) || /^\.+$/.test(t)) {
      throw new Error("Vollausgabe-Freigabe: Raum und Betrieb nur als Kennung.");
    }
  }
  return `${VOLLAUSGABE_FREIGABE_PRAEFIX}${raum}:${mandantId}`;
}

/**
 * @param {any} roh
 * @returns {{ ok: true, freigabe: Record<string, any> } | { ok: false, code: string, grund: string, status: number }}
 */
export function vollausgabeFreigabeValidieren(roh) {
  /** @returns {{ ok: false, code: string, grund: string, status: number }} */
  const fehler = (/** @type {string} */ code, /** @type {string} */ grund, status = 422) => ({ ok: false, code, grund, status });
  if (!istObjekt(roh)) return fehler("FREIGABE_UNGUELTIG", "Die Exportfreigabe fehlt oder ist ungültig.");
  if (hatVerboteneFelder(roh)) return fehler("KLARTEXT_PASSWORT_VERBOTEN", "Passwörter oder Geheimnisse dürfen nicht in der Exportfreigabe stehen.");
  for (const k of Object.keys(roh)) {
    if (!ERLAUBTE_FELDER.has(k)) return fehler("FREIGABE_UNGUELTIG", "Die Exportfreigabe enthält unbekannte Angaben.");
  }
  if (roh.format !== VOLLAUSGABE_FREIGABE_FORMAT) return fehler("FREIGABE_UNGUELTIG", "Unbekanntes Format der Exportfreigabe.");
  const raum = typeof roh.raum === "string" && TEIL_RE.test(roh.raum) && !/^\.+$/.test(roh.raum) ? roh.raum : null;
  const mandantId = typeof roh.mandantId === "string" && TEIL_RE.test(roh.mandantId) && !/^\.+$/.test(roh.mandantId) ? roh.mandantId : null;
  if (!raum || !mandantId) return fehler("FREIGABE_UNGUELTIG", "Raum oder Betrieb der Exportfreigabe ist ungültig.");
  const betreiberRef = sauberId(roh.betreiberRef);
  const bestaetigungsRef = sauberId(roh.bestaetigungsRef);
  const berechtigtePersonId = sauberId(roh.berechtigtePersonId);
  if (!betreiberRef || !bestaetigungsRef || !berechtigtePersonId) {
    return fehler("FREIGABE_UNVOLLSTAENDIG", "betreiberRef, bestaetigungsRef und berechtigtePersonId sind Pflicht.");
  }
  const primaerKanal = normKanal(roh.primaerKanal, KONTAKT_KANAELE);
  const bestaetigungsKanal = normKanal(roh.bestaetigungsKanal, ZWEITER_KONTAKTWEG_KANAELE);
  if (!primaerKanal || !bestaetigungsKanal || primaerKanal === bestaetigungsKanal) {
    return fehler("ZWEITER_KONTAKTWEG_FEHLT", "Primaer- und Bestätigungskanal müssen gültig und verschieden sein.");
  }
  if (!isoGueltig(roh.bestaetigtAm) || !isoGueltig(roh.freigegebenAm) || !isoGueltig(roh.gueltigBis)) {
    return fehler("FREIGABE_ZEIT_UNGUELTIG", "bestaetigtAm, freigegebenAm und gueltigBis müssen gültige ISO-Zeitstempel sein.");
  }
  const bestaetigtMs = Date.parse(roh.bestaetigtAm);
  const freigegebenMs = Date.parse(roh.freigegebenAm);
  const gueltigBisMs = Date.parse(roh.gueltigBis);
  if (bestaetigtMs > freigegebenMs || gueltigBisMs <= freigegebenMs || gueltigBisMs - freigegebenMs > VOLLAUSGABE_FREIGABE_MAX_MS) {
    return fehler("FREIGABE_ZEIT_UNGUELTIG", "Zeitfenster der Exportfreigabe ist unzulässig (max. 7 Tage, bestaetigtAm nicht in der Zukunft).");
  }
  const freigegebenDurch = sauberId(roh.freigegebenDurch);
  if (!freigegebenDurch) return fehler("FREIGABE_UNGUELTIG", "Betreiberkennung der Exportfreigabe fehlt.");
  return {
    ok: true,
    freigabe: Object.freeze({
      format: VOLLAUSGABE_FREIGABE_FORMAT,
      raum,
      mandantId,
      betreiberRef,
      bestaetigungsRef,
      berechtigtePersonId,
      primaerKanal,
      bestaetigungsKanal,
      bestaetigtAm: roh.bestaetigtAm.trim(),
      gueltigBis: roh.gueltigBis.trim(),
      freigegebenAm: roh.freigegebenAm.trim(),
      freigegebenDurch,
    }),
  };
}

/**
 * @param {any} store
 * @param {string} raum
 * @param {string} mandantId
 * @returns {Promise<{ ok: true, freigabe: Record<string, any> | null } | { ok: false, grund: string }>}
 */
export async function vollausgabeFreigabeLesen(store, raum, mandantId) {
  let schluessel;
  try {
    schluessel = vollausgabeFreigabeSchluessel(raum, mandantId);
  } catch {
    return { ok: false, grund: "Kennung" };
  }
  let roh;
  try {
    roh = await store.get(schluessel, { type: "json" });
  } catch {
    return { ok: false, grund: "Ablage" };
  }
  if (roh === null || roh === undefined) return { ok: true, freigabe: null };
  const pr = vollausgabeFreigabeValidieren(roh);
  if (!pr.ok) return { ok: false, grund: "grund" in pr ? pr.grund : "Kennung" };
  if (!("freigabe" in pr) || pr.freigabe.raum !== raum || pr.freigabe.mandantId !== mandantId) {
    return { ok: false, grund: "Kennung" };
  }
  return { ok: true, freigabe: pr.freigabe };
}

/**
 * @param {any} store
 * @param {Record<string, any>} eingabe
 * @returns {Promise<{ ok: true, freigabe: Record<string, any> } | { ok: false, code: string, grund: string, status: number }>}
 */
export async function vollausgabeFreigabeSchreiben(store, eingabe) {
  const pr = vollausgabeFreigabeValidieren({ format: VOLLAUSGABE_FREIGABE_FORMAT, ...eingabe });
  if (!pr.ok) return pr;
  const schluessel = vollausgabeFreigabeSchluessel(pr.freigabe.raum, pr.freigabe.mandantId);
  await store.setJSON(schluessel, pr.freigabe);
  return { ok: true, freigabe: pr.freigabe };
}

/**
 * Gleicht einen Exportantrag aus GET /api/vollausgabe fail-closed gegen die
 * serverseitig vom Betreiber gespeicherte Exportfreigabe ab. Synthetisiert nie
 * einen Bestätigungszeitpunkt; übernimmt `bestaetigtAm` ausschließlich aus dem
 * persistierten Betreiberdatensatz.
 * @param {Record<string, any> | null} freigabe
 * @param {Record<string, any> | null} antrag
 * @param {string} jetztIso
 * @returns {{ ok: true, antrag: Record<string, any> } | { ok: false, code: string, fehler: string }}
 */
export function vollausgabeFreigabeAbgleichen(freigabe, antrag, jetztIso) {
  if (!freigabe) {
    return {
      ok: false,
      code: "BETREIBER_FREIGABE_FEHLT",
      fehler: "Für diesen vollständigen Export liegt keine vom Betreiber hinterlegte Freigabe vor.",
    };
  }
  const jetztMs = Date.parse(jetztIso);
  const bisMs = Date.parse(freigabe.gueltigBis);
  if (!Number.isFinite(jetztMs) || !Number.isFinite(bisMs) || jetztMs > bisMs) {
    return {
      ok: false,
      code: "BETREIBER_FREIGABE_ABGELAUFEN",
      fehler: "Die hinterlegte Betreiberfreigabe für diesen Export ist abgelaufen.",
    };
  }
  const a = istObjekt(antrag) ? antrag : {};
  if (a.betreiberAbwicklung !== true || a.zweiterKontaktwegBestaetigt !== true) {
    return {
      ok: false,
      code: "BETREIBER_ABWICKLUNG_ERFORDERLICH",
      fehler: "Jeder vollständige Export verlangt eine ausdrückliche Betreiber-Abwicklung und Bestätigung über einen zweiten Kontaktweg.",
    };
  }
  const betreiberRef = sauberId(a.betreiberRef);
  const bestaetigungsRef = sauberId(a.bestaetigungsRef);
  const berechtigtePersonId = sauberId(a.berechtigtePersonId);
  if (betreiberRef !== freigabe.betreiberRef
    || bestaetigungsRef !== freigabe.bestaetigungsRef
    || berechtigtePersonId !== freigabe.berechtigtePersonId) {
    return {
      ok: false,
      code: "BETREIBER_FREIGABE_ABWEICHUNG",
      fehler: "Die Exportangaben stimmen nicht mit der vom Betreiber hinterlegten Freigabe überein.",
    };
  }
  if (a.primaerKanal !== undefined && normKanal(a.primaerKanal, KONTAKT_KANAELE) !== freigabe.primaerKanal) {
    return {
      ok: false,
      code: "BETREIBER_FREIGABE_ABWEICHUNG",
      fehler: "Der Primärkanal stimmt nicht mit der hinterlegten Exportfreigabe überein.",
    };
  }
  if (a.bestaetigungsKanal !== undefined && normKanal(a.bestaetigungsKanal, ZWEITER_KONTAKTWEG_KANAELE) !== freigabe.bestaetigungsKanal) {
    return {
      ok: false,
      code: "BETREIBER_FREIGABE_ABWEICHUNG",
      fehler: "Der Bestätigungskanal stimmt nicht mit der hinterlegten Exportfreigabe überein.",
    };
  }
  if (a.bestaetigtAm !== undefined && String(a.bestaetigtAm).trim() !== freigabe.bestaetigtAm) {
    return {
      ok: false,
      code: "BETREIBER_FREIGABE_ABWEICHUNG",
      fehler: "Der Bestätigungszeitpunkt stimmt nicht mit der hinterlegten Exportfreigabe überein.",
    };
  }
  return {
    ok: true,
    antrag: {
      ...a,
      betreiberAbwicklung: true,
      betreiberRef: freigabe.betreiberRef,
      bestaetigungsRef: freigabe.bestaetigungsRef,
      berechtigtePersonId: freigabe.berechtigtePersonId,
      primaerKanal: freigabe.primaerKanal,
      bestaetigungsKanal: freigabe.bestaetigungsKanal,
      zweiterKontaktwegBestaetigt: true,
      bestaetigtAm: freigabe.bestaetigtAm,
    },
  };
}
