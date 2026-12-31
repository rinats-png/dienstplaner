/* ==========================================================================
   BETRIEBS-, KONTAKT- UND FREIGABERICHTLINIEN (Beschlüsse #24–#32, 31.12.2026)

   Reine, nebenwirkungsfreie und fail-closed Prüfbibliothek für die neun
   verbindlichen Betreiberbeschlüsse vom 31.12.2026 (16:46 CET):

   - #24 Interne Ausfallalarme vorerst nur an den Betreiber per E-Mail und
         Android-Push (keine Kundenadressen; Allowlist-Durchsetzung).
   - #25 Betroffene Pilotbetriebe bei akuter Blockade sofort informieren
         (0 min), sonst erst nach 30 Minuten fortdauernder Störung.
   - #26 Hauptkontakt und Vertretung eines Pilotbetriebs gleichzeitig informieren.
   - #27 Zwischenmeldungen nur bei wesentlichen Änderungen; Entwarnung erst nach
         überprüfter Behebung (kein stiller Auto-Versand).
   - #28 Vertragsempfänger je Pilotbetrieb separat und ausdrücklich benennen.
   - #29 Export- und Löschberechtigte je Betrieb ausdrücklich benennen.
   - #30 Für eine Löschung genügt eine ausdrücklich berechtigte Person mit
         Bestätigung über einen zweiten, getrennten Kontaktweg.
   - #31 Jeden vollständigen Export (Vollausgabe) über den Betreiber abwickeln
         und über einen zweiten, getrennten Kontaktweg bestätigen.
   - #32 Download in CENTRIC bevorzugen; als Ausweichlösung verschlüsseltes
         Archiv nur mit Passwortübermittlung über einen getrennten Weg.

   Invarianten:
   - Kein Versand, kein Export, keine Löschung, keine Netzaufrufe, keine freie Uhr.
   - Keine E-Mail-Adressen, Endpunkte, Geheimnisse oder Personendaten in
     Fehlertexten oder Rückgabewerten über das Eingabe-Echo hinaus.
   - Tief eingefrorene Rückgaben; strikte Abwehr von Prototype-Pollution-Schlüsseln.
   ========================================================================== */

import { emailKonfig } from "./email-design/konfig.mjs";
import { betreiberEmpfaengerErlaubt } from "./email-design/vorlagen-betrieb.mjs";
import { pushEndpunktErlaubt } from "./pushziel.mjs";

export const RICHTLINIE_FASSUNG = 1;

/** #24: Zulässige interne Alarmkanäle (vorerst nur Betreiber per E-Mail & Android-Push). */
export const INTERNE_ALARM_KANAELE = Object.freeze(["email", "android_push"]);
/** #24: Hosts für Android-Push (FCM / Android-Push-Endpunkte, Teilmenge von pushziel.mjs). */
export const ANDROID_PUSH_HOSTS = Object.freeze(["fcm.googleapis.com", "android.googleapis.com"]);

/** #25: Schwelle für nicht-akute, fortdauernde Störungen vor Pilot-Info. */
export const PILOT_STOERUNG_SCHWELLE_MINUTEN = 30;
export const STOERUNGS_KLASSEN = Object.freeze(["akut_blockade", "fortdauernd"]);

/** #27: Zulässige Meldungsarten an betroffene Pilotbetriebe. */
export const MELDUNGS_ARTEN = Object.freeze(["erstinformation", "zwischenmeldung", "entwarnung"]);

/** #26/#30/#31/#32: Bekannte Kommunikations- und Bestätigungskanäle. */
export const KONTAKT_KANAELE = Object.freeze([
  "email",
  "telefon",
  "sms",
  "signal",
  "push",
  "schriftlich",
  "persoenlich",
  "centric_in_app",
]);

/** #30/#31: Kanäle für die Bestätigung über einen zweiten Kontaktweg (außerhalb der App). */
export const ZWEITER_KONTAKTWEG_KANAELE = Object.freeze([
  "email",
  "telefon",
  "sms",
  "signal",
  "push",
  "schriftlich",
  "persoenlich",
]);

/** #30: Mindestzahl ausdrücklich löschberechtigter Personen je Löschantrag. */
export const LOESCHUNG_BERECHTIGTE_MIN = 1;

/** #32: Übergabemodi für vollständige Exporte (Reihenfolge = Präferenz). */
export const EXPORT_UEBERGABE_MODI = Object.freeze(["centric_download", "verschluesseltes_archiv"]);
export const ARCHIV_VERSCHLUESSELUNGEN = Object.freeze([
  "aes-256",
  "7z-aes-256",
  "zip-aes-256",
  "age",
  "gpg",
]);

const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const VERBOTENE_GEHEIM_FELDER = new Set(["passwort", "password", "kennwort", "passphrase", "secret", "geheimnis", "token"]);
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const MAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_RE = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

const istObjekt = (wert) => !!wert && typeof wert === "object" && !Array.isArray(wert);

function hatVerboteneSchluessel(wert, gesehen = new WeakSet()) {
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) return wert.some((x) => hatVerboteneSchluessel(x, gesehen));
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k) || hatVerboteneSchluessel(wert[k], gesehen)) return true;
  }
  return false;
}

// eslint-disable-next-line no-control-regex -- Steuer-, C1-, Bidi- und BOM-Zeichen müssen gezielt abgewiesen werden
const STEUERZEICHEN_RE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
const MAX_PRUEF_TIEFE = 16;

function hatSteuerzeichen(text) {
  return STEUERZEICHEN_RE.test(text);
}

function hatVerboteneGeheimFelder(wert, gesehen = new WeakSet(), tiefe = 0) {
  if (!wert || typeof wert !== "object") return false;
  if (tiefe > MAX_PRUEF_TIEFE) return true;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    return wert.some((x) => hatVerboteneGeheimFelder(x, gesehen, tiefe + 1));
  }
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_GEHEIM_FELDER.has(k.toLowerCase()) || hatVerboteneGeheimFelder(wert[k], gesehen, tiefe + 1)) {
      return true;
    }
  }
  return false;
}

function sauberId(wert) {
  if (typeof wert !== "string") return "";
  const t = wert.trim();
  if (!t || hatSteuerzeichen(t) || !ID_RE.test(t) || VERBOTENE_SCHLUESSEL.has(t)) return "";
  return t;
}

function sauberText(wert, max = 300) {
  if (typeof wert !== "string") return "";
  if (hatSteuerzeichen(wert)) return "";
  const t = wert.trim();
  if (!t || t.length > max) return "";
  return t;
}

function normMail(wert) {
  if (typeof wert !== "string") return "";
  if (hatSteuerzeichen(wert)) return "";
  const t = wert.trim().toLowerCase();
  if (!t || t.length > 254 || !MAIL_RE.test(t)) return "";
  return t;
}

function teileMails(wert) {
  if (Array.isArray(wert)) return wert.map(normMail).filter(Boolean);
  if (typeof wert !== "string") return [];
  return wert.split(",").map(normMail).filter(Boolean);
}

function istGueltigerKalendertag(wert) {
  const m = TAG_RE.exec(wert);
  if (!m) return false;
  const j = Number(m[1]);
  const mo = Number(m[2]);
  const t = Number(m[3]);
  if (j < 2000 || j > 2999 || mo < 1 || mo > 12 || t < 1 || t > 31) return false;
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}

function normDatumOderZeitpunkt(wert, { nurZeitstempel = false } = {}) {
  if (typeof wert !== "string") return "";
  const t = wert.trim();
  if (!t || hatSteuerzeichen(t)) return "";
  if (!nurZeitstempel && istGueltigerKalendertag(t)) return t;
  const m = ISO_RE.exec(t);
  if (!m || !istGueltigerKalendertag(m[1])) return "";
  const ms = Date.parse(t);
  return Number.isFinite(ms) ? t : "";
}

function normKanal(wert, erlaubt = KONTAKT_KANAELE) {
  if (typeof wert !== "string") return "";
  const k = wert.trim().toLowerCase();
  return erlaubt.includes(k) ? k : "";
}

function tiefFrieren(wert) {
  if (!wert || typeof wert !== "object") return wert;
  if (Array.isArray(wert)) return Object.freeze(wert.map(tiefFrieren));
  /** @type {Record<string, any>} */
  const kopie = {};
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) continue;
    kopie[k] = tiefFrieren(wert[k]);
  }
  return Object.freeze(kopie);
}

/**
 * Prüft, ob eine explizite Betreiber-Empfänger-Allowlist in Konfiguration oder Umgebung gesetzt ist.
 * @param {Record<string, any>} [konfig]
 * @param {Record<string, string | undefined>} [env]
 */
export function alarmAllowlistAktiv(konfig = emailKonfig(), env = process.env) {
  const k = istObjekt(konfig) ? konfig : {};
  const e = istObjekt(env) ? env : {};
  return [
    ...teileMails(k.betreiberMail),
    ...teileMails(k.alarmMail),
    ...teileMails(k.betreiberEmpfaenger),
    ...teileMails(e.CENTRIC_ALARM_EMPFAENGER),
    ...teileMails(e.CENTRIC_BETREIBER_MAIL),
    ...teileMails(e.CENTRIC_ALARM_MAIL),
  ].length > 0;
}

/**
 * #24: Prüft, ob ein Empfänger für interne Ausfallalarme zulässig ist
 * (vorerst ausschließlich Betreiber per E-Mail oder Android-Push; niemals Kundenadressen).
 *
 * @param {{
 *   kanal: string,
 *   empfaenger?: unknown,
 *   endpoint?: unknown,
 *   kundenAdressen?: Iterable<unknown>,
 *   konfig?: Record<string, any>,
 *   env?: Record<string, string | undefined>,
 *   allowlistPflicht?: boolean,
 * }} eingabe
 */
export function internerAlarmEmpfaengerPruefen(eingabe) {
  if (!istObjekt(eingabe) || hatVerboteneSchluessel(eingabe)) {
    return tiefFrieren({ ok: false, grund: "EINGABE_UNGUELTIG", kanal: null, allowlistGeprueft: false, kundenSperreGeprueft: false });
  }
  const kanal = typeof eingabe.kanal === "string" ? eingabe.kanal.trim().toLowerCase() : "";
  if (!INTERNE_ALARM_KANAELE.includes(kanal)) {
    return tiefFrieren({ ok: false, grund: "KANAL_NICHT_ERLAUBT", kanal: kanal || null, allowlistGeprueft: false, kundenSperreGeprueft: false });
  }

  if (kanal === "email") {
    const adr = normMail(eingabe.empfaenger);
    if (!adr) {
      return tiefFrieren({ ok: false, grund: "EMAIL_UNGUELTIG", kanal: "email", allowlistGeprueft: false, kundenSperreGeprueft: false });
    }
    const kundenMenge = new Set();
    if (eingabe.kundenAdressen !== undefined && eingabe.kundenAdressen !== null) {
      if (typeof eingabe.kundenAdressen === "string" || typeof eingabe.kundenAdressen[Symbol.iterator] !== "function") {
        return tiefFrieren({ ok: false, grund: "KUNDENADRESSEN_UNGUELTIG", kanal: "email", allowlistGeprueft: false, kundenSperreGeprueft: false });
      }
      for (const kAdr of eingabe.kundenAdressen) {
        const norm = normMail(kAdr);
        if (norm) kundenMenge.add(norm);
      }
    }
    if (kundenMenge.has(adr)) {
      return tiefFrieren({ ok: false, grund: "KUNDENADRESSE_GESPERRT", kanal: "email", allowlistGeprueft: false, kundenSperreGeprueft: true });
    }
    const env = istObjekt(eingabe.env) ? eingabe.env : process.env;
    const konfig = istObjekt(eingabe.konfig) ? eingabe.konfig : emailKonfig(env);
    const pruefeAllowlist = eingabe.allowlistPflicht === true || alarmAllowlistAktiv(konfig, env);
    if (pruefeAllowlist && !betreiberEmpfaengerErlaubt(adr, /** @type {any} */ (konfig), env)) {
      return tiefFrieren({ ok: false, grund: "NICHT_IN_BETREIBER_ALLOWLIST", kanal: "email", allowlistGeprueft: true, kundenSperreGeprueft: true });
    }
    return tiefFrieren({ ok: true, kanal: "email", allowlistGeprueft: pruefeAllowlist, kundenSperreGeprueft: true });
  }

  const endpoint = typeof eingabe.endpoint === "string" ? eingabe.endpoint.trim() : "";
  if (!endpoint || !pushEndpunktErlaubt(endpoint)) {
    return tiefFrieren({ ok: false, grund: "PUSH_ENDPUNKT_UNGUELTIG", kanal: "android_push", androidPushHost: false, allowlistGeprueft: false, kundenSperreGeprueft: false });
  }
  let host = "";
  try { host = new URL(endpoint).hostname.toLowerCase(); } catch { host = ""; }
  if (!ANDROID_PUSH_HOSTS.includes(host)) {
    return tiefFrieren({ ok: false, grund: "KEIN_ANDROID_PUSH_HOST", kanal: "android_push", androidPushHost: false, allowlistGeprueft: false, kundenSperreGeprueft: false });
  }
  return tiefFrieren({ ok: true, kanal: "android_push", androidPushHost: true, allowlistGeprueft: false, kundenSperreGeprueft: false });
}

function kontaktBasisPruefen(roh, rolle, { benennungPflicht = false, getrenntPflicht = false } = {}) {
  const fehler = [];
  if (!istObjekt(roh) || hatVerboteneSchluessel(roh)) {
    return { ok: false, fehler: [`${rolle}: Objekt fehlt oder ist ungültig.`], wert: null };
  }
  const id = sauberId(roh.id);
  if (!id) fehler.push(`${rolle}: gültige id fehlt.`);
  const kanal = normKanal(roh.kanal);
  if (!kanal) fehler.push(`${rolle}: gültiger kanal fehlt.`);
  const adresseRef = roh.adresseRef === undefined || roh.adresseRef === null || roh.adresseRef === ""
    ? null
    : sauberText(roh.adresseRef, 160);
  if (roh.adresseRef !== undefined && roh.adresseRef !== null && roh.adresseRef !== "" && !adresseRef) {
    fehler.push(`${rolle}: adresseRef ist ungültig.`);
  }
  let benanntAm = null;
  let benanntDurch = null;
  if (benennungPflicht) {
    if (roh.ausdruecklichBenannt !== true) fehler.push(`${rolle}: ausdruecklichBenannt muss true sein.`);
    benanntAm = normDatumOderZeitpunkt(roh.benanntAm);
    if (!benanntAm) fehler.push(`${rolle}: gültiges benanntAm (Datum oder ISO-Zeitstempel) fehlt.`);
    benanntDurch = sauberId(roh.benanntDurch);
    if (!benanntDurch) fehler.push(`${rolle}: gültige benanntDurch-Kennung fehlt.`);
  }
  if (getrenntPflicht && roh.getrenntVonRechnungsempfaenger !== true) {
    fehler.push(`${rolle}: getrenntVonRechnungsempfaenger muss true sein.`);
  }
  if (fehler.length) return { ok: false, fehler, wert: null };
  return {
    ok: true,
    fehler: [],
    wert: {
      id,
      kanal,
      adresseRef,
      ...(benennungPflicht ? { ausdruecklichBenannt: true, benanntAm, benanntDurch } : {}),
      ...(getrenntPflicht ? { getrenntVonRechnungsempfaenger: true } : {}),
    },
  };
}

function kontaktPaarPruefen(kontakte) {
  if (!istObjekt(kontakte) || hatVerboteneSchluessel(kontakte)) {
    return { ok: false, fehler: ["kontakte: hauptkontakt und vertretung fehlen."], hauptkontakt: null, vertretung: null };
  }
  const haupt = kontaktBasisPruefen(kontakte.hauptkontakt, "hauptkontakt");
  const vertr = kontaktBasisPruefen(kontakte.vertretung, "vertretung");
  const fehler = [...haupt.fehler, ...vertr.fehler];
  if (haupt.ok && vertr.ok) {
    if (haupt.wert.id.toLowerCase() === vertr.wert.id.toLowerCase()) {
      fehler.push("vertretung: muss sich von hauptkontakt unterscheiden (id).");
    }
    if (
      haupt.wert.adresseRef
      && vertr.wert.adresseRef
      && haupt.wert.adresseRef.toLowerCase() === vertr.wert.adresseRef.toLowerCase()
    ) {
      fehler.push("vertretung: adresseRef muss sich von hauptkontakt unterscheiden.");
    }
  }
  if (fehler.length) return { ok: false, fehler, hauptkontakt: null, vertretung: null };
  return { ok: true, fehler: [], hauptkontakt: haupt.wert, vertretung: vertr.wert };
}

/**
 * #25–#27: Bewertet eine geplante Meldung an betroffene Pilotbetriebe (ohne Versand!).
 *
 * @param {{
 *   stoerungKlasse: string,
 *   dauerMinuten?: number,
 *   meldungArt: string,
 *   kontakte: { hauptkontakt: Record<string, any>, vertretung: Record<string, any> },
 *   wesentlicheAenderung?: boolean,
 *   aenderungsgrund?: string,
 *   erstinfoGesendet?: boolean,
 *   behebungGeprueft?: boolean,
 *   geprueftAm?: string,
 *   geprueftDurch?: string,
 * }} eingabe
 */
export function pilotStoerungsmeldungBewerten(eingabe) {
  if (!istObjekt(eingabe) || hatVerboteneSchluessel(eingabe)) {
    return tiefFrieren({ ok: false, code: "EINGABE_UNGUELTIG", fehler: ["Ungültige Meldungsbewertung."], autoVersand: false });
  }
  const stoerungKlasse = typeof eingabe.stoerungKlasse === "string" ? eingabe.stoerungKlasse.trim().toLowerCase() : "";
  if (!STOERUNGS_KLASSEN.includes(stoerungKlasse)) {
    return tiefFrieren({ ok: false, code: "STOERUNGSKLASSE_UNGUELTIG", fehler: ["stoerungKlasse muss akut_blockade oder fortdauernd sein."], autoVersand: false });
  }
  const meldungArt = typeof eingabe.meldungArt === "string" ? eingabe.meldungArt.trim().toLowerCase() : "";
  if (!MELDUNGS_ARTEN.includes(meldungArt)) {
    return tiefFrieren({ ok: false, code: "MELDUNGSART_UNGUELTIG", fehler: ["meldungArt muss erstinformation, zwischenmeldung oder entwarnung sein."], autoVersand: false });
  }

  // #26: Hauptkontakt und Vertretung immer gleichzeitig und getrennt benannt.
  const paar = kontaktPaarPruefen(eingabe.kontakte);
  if (!paar.ok) {
    return tiefFrieren({ ok: false, code: "KONTAKTE_UNVOLLSTAENDIG", fehler: paar.fehler, autoVersand: false });
  }

  // #25: Akute Blockade -> sofort (0 min); sonst >= 30 min fortdauernde Störung.
  const schwelleMinuten = stoerungKlasse === "akut_blockade" ? 0 : PILOT_STOERUNG_SCHWELLE_MINUTEN;
  const dauerMinuten = eingabe.dauerMinuten === undefined ? (stoerungKlasse === "akut_blockade" ? 0 : NaN) : eingabe.dauerMinuten;
  if (typeof dauerMinuten !== "number" || !Number.isFinite(dauerMinuten) || dauerMinuten < 0) {
    return tiefFrieren({ ok: false, code: "DAUER_UNGUELTIG", fehler: ["dauerMinuten muss eine nicht-negative Zahl sein."], schwelleMinuten, autoVersand: false });
  }
  if ((meldungArt === "erstinformation" || meldungArt === "zwischenmeldung") && dauerMinuten < schwelleMinuten) {
    return tiefFrieren({
      ok: false,
      code: "SCHWELLE_30_MIN_NICHT_ERREICHT",
      fehler: [`Fortdauernde Störung erst ab ${PILOT_STOERUNG_SCHWELLE_MINUTEN} Minuten melden.`],
      schwelleMinuten,
      warteMinuten: Math.max(0, schwelleMinuten - dauerMinuten),
      autoVersand: false,
    });
  }
  if (stoerungKlasse === "fortdauernd" && meldungArt === "entwarnung" && eingabe.erstinfoGesendet !== true && dauerMinuten < schwelleMinuten) {
    return tiefFrieren({
      ok: false,
      code: "SCHWELLE_30_MIN_NICHT_ERREICHT",
      fehler: [`Entwarnung vor ${PILOT_STOERUNG_SCHWELLE_MINUTEN} Minuten erfordert eine bereits gesendete Erstinformation.`],
      schwelleMinuten,
      warteMinuten: Math.max(0, schwelleMinuten - dauerMinuten),
      autoVersand: false,
    });
  }

  // #27: Zwischenmeldungen nur bei wesentlichen Änderungen; Entwarnung erst nach überprüfter Behebung.
  if (meldungArt === "zwischenmeldung") {
    const grund = sauberText(eingabe.aenderungsgrund, 300);
    if (eingabe.wesentlicheAenderung !== true || !grund) {
      return tiefFrieren({
        ok: false,
        code: "KEINE_WESENTLICHE_AENDERUNG",
        fehler: ["Zwischenmeldung erfordert wesentlicheAenderung=true und einen knappen aenderungsgrund."],
        schwelleMinuten,
        autoVersand: false,
      });
    }
    return tiefFrieren({
      ok: true,
      meldungArt: "zwischenmeldung",
      stoerungKlasse,
      schwelleMinuten,
      dauerMinuten,
      empfaenger: ["hauptkontakt", "vertretung"],
      gleichzeitig: true,
      wesentlicheAenderung: true,
      aenderungsgrund: grund,
      autoVersand: false,
    });
  }

  if (meldungArt === "entwarnung") {
    const geprueftAm = normDatumOderZeitpunkt(eingabe.geprueftAm, { nurZeitstempel: true });
    const geprueftDurch = sauberId(eingabe.geprueftDurch);
    if (eingabe.behebungGeprueft !== true || !geprueftAm || !geprueftDurch) {
      return tiefFrieren({
        ok: false,
        code: "BEHEBUNG_NICHT_GEPRUEFT",
        fehler: ["Entwarnung erfordert behebungGeprueft=true, ISO-Zeitstempel geprueftAm und geprueftDurch."],
        schwelleMinuten,
        autoVersand: false,
      });
    }
    return tiefFrieren({
      ok: true,
      meldungArt: "entwarnung",
      stoerungKlasse,
      schwelleMinuten,
      dauerMinuten,
      empfaenger: ["hauptkontakt", "vertretung"],
      gleichzeitig: true,
      behebungGeprueft: true,
      geprueftAm,
      geprueftDurch,
      autoVersand: false,
    });
  }

  return tiefFrieren({
    ok: true,
    meldungArt: "erstinformation",
    stoerungKlasse,
    schwelleMinuten,
    dauerMinuten,
    sofort: schwelleMinuten === 0,
    empfaenger: ["hauptkontakt", "vertretung"],
    gleichzeitig: true,
    autoVersand: false,
  });
}

function berechtigtenListePruefen(rohListe, rolle) {
  if (!Array.isArray(rohListe) || rohListe.length === 0) {
    return { ok: false, fehler: [`${rolle}: mindestens eine ausdrücklich benannte Person ist erforderlich.`], liste: [] };
  }
  const fehler = [];
  const gesehen = new Set();
  const liste = [];
  for (let i = 0; i < rohListe.length; i += 1) {
    const p = kontaktBasisPruefen(rohListe[i], `${rolle}[${i}]`, { benennungPflicht: true });
    if (!p.ok) {
      fehler.push(...p.fehler);
      continue;
    }
    const normId = p.wert.id.toLowerCase();
    if (gesehen.has(normId)) {
      fehler.push(`${rolle}[${i}]: doppelte Kennung.`);
      continue;
    }
    gesehen.add(normId);
    liste.push(p.wert);
  }
  if (fehler.length) return { ok: false, fehler, liste: [] };
  return { ok: true, fehler: [], liste };
}

/**
 * #26, #28, #29: Prüft und normiert das Kontakt- und Berechtigungsprofil eines Pilotbetriebs.
 * Fail-closed: fehlender separater Vertragsempfänger oder leere Export-/Löschberechtigtenlisten werden abgewiesen.
 * @param {Record<string, any>} profil
 */
export function pilotBetriebsKontaktePruefen(profil) {
  if (!istObjekt(profil) || hatVerboteneSchluessel(profil)) {
    return tiefFrieren({ ok: false, code: "PROFIL_UNGUELTIG", fehler: ["Kontaktprofil fehlt oder ist ungültig."], profil: null });
  }
  const fehler = [];
  const mandantId = sauberId(profil.mandantId);
  if (!mandantId) fehler.push("mandantId: gültige Kennung fehlt.");

  const paar = kontaktPaarPruefen({ hauptkontakt: profil.hauptkontakt, vertretung: profil.vertretung });
  if (!paar.ok) fehler.push(...paar.fehler);

  const vertrag = kontaktBasisPruefen(profil.vertragsempfaenger, "vertragsempfaenger", {
    benennungPflicht: true,
    getrenntPflicht: true,
  });
  if (!vertrag.ok) fehler.push(...vertrag.fehler);

  const exportListe = berechtigtenListePruefen(profil.exportberechtigte, "exportberechtigte");
  if (!exportListe.ok) fehler.push(...exportListe.fehler);

  const loeschListe = berechtigtenListePruefen(profil.loeschberechtigte, "loeschberechtigte");
  if (!loeschListe.ok) fehler.push(...loeschListe.fehler);

  if (fehler.length) {
    return tiefFrieren({ ok: false, code: "PROFIL_UNVOLLSTAENDIG", fehler, profil: null });
  }
  return tiefFrieren({
    ok: true,
    code: null,
    fehler: [],
    profil: {
      fassung: RICHTLINIE_FASSUNG,
      mandantId,
      hauptkontakt: paar.hauptkontakt,
      vertretung: paar.vertretung,
      vertragsempfaenger: vertrag.wert,
      exportberechtigte: exportListe.liste,
      loeschberechtigte: loeschListe.liste,
    },
  });
}

function zweiterKontaktwegPruefen(antrag) {
  const fehler = [];
  const primaerKanal = normKanal(antrag.primaerKanal, KONTAKT_KANAELE);
  const bestaetigungsKanal = normKanal(antrag.bestaetigungsKanal, ZWEITER_KONTAKTWEG_KANAELE);
  if (!primaerKanal) fehler.push("primaerKanal: gültiger Kanal fehlt.");
  if (!bestaetigungsKanal) fehler.push("bestaetigungsKanal: gültiger zweiter Kontaktweg fehlt.");
  if (antrag.zweiterKontaktwegBestaetigt !== true) {
    fehler.push("zweiterKontaktwegBestaetigt: muss true sein.");
  }
  if (primaerKanal && bestaetigungsKanal && primaerKanal === bestaetigungsKanal) {
    fehler.push("bestaetigungsKanal: muss sich vom primaerKanal unterscheiden.");
  }
  const bestaetigtAm = normDatumOderZeitpunkt(antrag.bestaetigtAm, { nurZeitstempel: true });
  if (!bestaetigtAm) fehler.push("bestaetigtAm: gültiger ISO-Zeitstempel fehlt.");
  const bestaetigungsRef = sauberId(antrag.bestaetigungsRef);
  if (!bestaetigungsRef) fehler.push("bestaetigungsRef: gültige Nachweiskennung fehlt.");
  if (fehler.length) return { ok: false, fehler, wert: null };
  return {
    ok: true,
    fehler: [],
    wert: { primaerKanal, bestaetigungsKanal, zweiterKontaktwegBestaetigt: true, bestaetigtAm, bestaetigungsRef },
  };
}

/**
 * #29, #30: Prüft die Freigabe einer Löschung. Eine ausdrücklich löschberechtigte Person genügt,
 * sofern die Bestätigung über einen zweiten, getrennten Kontaktweg vorliegt.
 * @param {Record<string, any>} profil
 * @param {Record<string, any>} antrag
 */
export function loeschfreigabePruefen(profil, antrag) {
  const p = pilotBetriebsKontaktePruefen(profil);
  if (!p.ok) return tiefFrieren({ ok: false, code: p.code, fehler: p.fehler, autoAusfuehrung: false });
  if (!istObjekt(antrag) || hatVerboteneSchluessel(antrag)) {
    return tiefFrieren({ ok: false, code: "ANTRAG_UNGUELTIG", fehler: ["Löschantrag fehlt oder ist ungültig."], autoAusfuehrung: false });
  }
  if (hatVerboteneGeheimFelder(antrag)) {
    return tiefFrieren({ ok: false, code: "KLARTEXT_PASSWORT_VERBOTEN", fehler: ["Passwörter oder Geheimnisse dürfen nicht in den Antragsdaten stehen."], autoAusfuehrung: false });
  }
  if (antrag.mandantId !== undefined && antrag.mandantId !== null) {
    const antragMandantId = sauberId(antrag.mandantId);
    if (!antragMandantId || antragMandantId !== p.profil.mandantId) {
      return tiefFrieren({
        ok: false,
        code: "MANDANT_ABWEICHUNG",
        fehler: ["Antrags-Mandant stimmt nicht mit dem Kontaktprofil überein."],
        autoAusfuehrung: false,
      });
    }
  }
  const personId = sauberId(antrag.berechtigtePersonId);
  const berechtigt = !!personId && p.profil.loeschberechtigte.some((e) => e.id === personId);
  if (!berechtigt) {
    return tiefFrieren({
      ok: false,
      code: "NICHT_LOESCHBERECHTIGT",
      fehler: ["Person ist nicht ausdrücklich als löschberechtigt benannt."],
      autoAusfuehrung: false,
    });
  }
  const weg = zweiterKontaktwegPruefen(antrag);
  if (!weg.ok) {
    return tiefFrieren({ ok: false, code: "ZWEITER_KONTAKTWEG_FEHLT", fehler: weg.fehler, autoAusfuehrung: false });
  }
  return tiefFrieren({
    ok: true,
    code: null,
    fehler: [],
    mandantId: p.profil.mandantId,
    berechtigtePersonId: personId,
    anzahlErforderlich: LOESCHUNG_BERECHTIGTE_MIN,
    ...weg.wert,
    autoAusfuehrung: false,
  });
}

/**
 * #32: Prüft den Übergabeweg eines vollständigen Exports.
 * Bevorzugt `centric_download`; `verschluesseltes_archiv` nur mit getrennter Passwortübermittlung.
 * @param {Record<string, any> | null | undefined} uebergabe
 */
export function exportUebergabePruefen(uebergabe = undefined) {
  if (uebergabe === undefined || uebergabe === null) {
    return tiefFrieren({
      ok: true,
      code: null,
      fehler: [],
      modus: "centric_download",
      bevorzugt: true,
      passwortGetrennt: null,
    });
  }
  if (!istObjekt(uebergabe) || hatVerboteneSchluessel(uebergabe)) {
    return tiefFrieren({ ok: false, code: "UEBERGABE_UNGUELTIG", fehler: ["Übergabeangaben sind ungültig."] });
  }
  if (hatVerboteneGeheimFelder(uebergabe)) {
    return tiefFrieren({ ok: false, code: "KLARTEXT_PASSWORT_VERBOTEN", fehler: ["Passwörter oder Geheimnisse dürfen nicht in den Übergabedaten stehen."] });
  }
  const modus = typeof uebergabe.modus === "string" ? uebergabe.modus.trim().toLowerCase() : "";
  if (!EXPORT_UEBERGABE_MODI.includes(modus)) {
    return tiefFrieren({ ok: false, code: "UEBERGABE_MODUS_UNGUELTIG", fehler: ["modus muss centric_download oder verschluesseltes_archiv sein."] });
  }
  if (modus === "centric_download") {
    return tiefFrieren({
      ok: true,
      code: null,
      fehler: [],
      modus: "centric_download",
      bevorzugt: true,
      passwortGetrennt: null,
    });
  }
  const fehler = [];
  const verschluesselung = typeof uebergabe.verschluesselung === "string"
    ? uebergabe.verschluesselung.trim().toLowerCase()
    : "";
  if (!ARCHIV_VERSCHLUESSELUNGEN.includes(verschluesselung)) {
    fehler.push(`verschluesselung: muss eines von ${ARCHIV_VERSCHLUESSELUNGEN.join(", ")} sein.`);
  }
  const archivKanal = normKanal(uebergabe.archivUebermittlungsKanal, KONTAKT_KANAELE);
  if (!archivKanal) fehler.push("archivUebermittlungsKanal: gültiger Kanal fehlt.");
  const passwortKanal = normKanal(uebergabe.passwortUebermittlungsKanal, KONTAKT_KANAELE);
  if (!passwortKanal) fehler.push("passwortUebermittlungsKanal: gültiger Kanal fehlt.");
  if (uebergabe.passwortGetrennterWeg !== true) {
    fehler.push("passwortGetrennterWeg: muss true sein.");
  }
  if (archivKanal && passwortKanal && archivKanal === passwortKanal) {
    fehler.push("passwortUebermittlungsKanal: muss sich vom archivUebermittlungsKanal unterscheiden.");
  }
  if (fehler.length) {
    return tiefFrieren({ ok: false, code: "ARCHIV_PASSWORTWEG_UNGUELTIG", fehler });
  }
  return tiefFrieren({
    ok: true,
    code: null,
    fehler: [],
    modus: "verschluesseltes_archiv",
    bevorzugt: false,
    verschluesselung,
    archivUebermittlungsKanal: archivKanal,
    passwortUebermittlungsKanal: passwortKanal,
    passwortGetrennt: true,
  });
}

/**
 * #29, #31, #32: Prüft die Freigabe eines vollständigen Exports (Vollausgabe).
 * Verlangt Betreiber-Abwicklung, ausdrückliche Exportberechtigung, Bestätigung über
 * einen zweiten getrennten Kontaktweg und eine zulässige Übergabeart.
 * @param {Record<string, any>} profil
 * @param {Record<string, any>} antrag
 */
export function vollausgabeFreigabePruefen(profil, antrag) {
  const p = pilotBetriebsKontaktePruefen(profil);
  if (!p.ok) return tiefFrieren({ ok: false, code: p.code, fehler: p.fehler, autoAusfuehrung: false });
  if (!istObjekt(antrag) || hatVerboteneSchluessel(antrag)) {
    return tiefFrieren({ ok: false, code: "ANTRAG_UNGUELTIG", fehler: ["Exportantrag fehlt oder ist ungültig."], autoAusfuehrung: false });
  }
  if (hatVerboteneGeheimFelder(antrag)) {
    return tiefFrieren({ ok: false, code: "KLARTEXT_PASSWORT_VERBOTEN", fehler: ["Passwörter oder Geheimnisse dürfen nicht in den Antragsdaten stehen."], autoAusfuehrung: false });
  }
  if (antrag.mandantId !== undefined && antrag.mandantId !== null) {
    const antragMandantId = sauberId(antrag.mandantId);
    if (!antragMandantId || antragMandantId !== p.profil.mandantId) {
      return tiefFrieren({
        ok: false,
        code: "MANDANT_ABWEICHUNG",
        fehler: ["Antrags-Mandant stimmt nicht mit dem Kontaktprofil überein."],
        autoAusfuehrung: false,
      });
    }
  }
  const betreiberRef = sauberId(antrag.betreiberRef);
  if (antrag.betreiberAbwicklung !== true || !betreiberRef) {
    return tiefFrieren({
      ok: false,
      code: "BETREIBER_ABWICKLUNG_ERFORDERLICH",
      fehler: ["Jeder vollständige Export muss über den Betreiber abgewickelt werden (betreiberAbwicklung=true, betreiberRef)."],
      autoAusfuehrung: false,
    });
  }
  const personId = sauberId(antrag.berechtigtePersonId);
  const berechtigt = !!personId && p.profil.exportberechtigte.some((e) => e.id === personId);
  if (!berechtigt) {
    return tiefFrieren({
      ok: false,
      code: "NICHT_EXPORTBERECHTIGT",
      fehler: ["Person ist nicht ausdrücklich als exportberechtigt benannt."],
      autoAusfuehrung: false,
    });
  }
  const weg = zweiterKontaktwegPruefen(antrag);
  if (!weg.ok) {
    return tiefFrieren({ ok: false, code: "ZWEITER_KONTAKTWEG_FEHLT", fehler: weg.fehler, autoAusfuehrung: false });
  }
  const uebergabe = exportUebergabePruefen(antrag.uebergabe);
  if (!uebergabe.ok) {
    return tiefFrieren({ ok: false, code: uebergabe.code, fehler: uebergabe.fehler, autoAusfuehrung: false });
  }
  return tiefFrieren({
    ok: true,
    code: null,
    fehler: [],
    mandantId: p.profil.mandantId,
    betreiberAbwicklung: true,
    betreiberRef,
    berechtigtePersonId: personId,
    ...weg.wert,
    uebergabe: {
      modus: uebergabe.modus,
      bevorzugt: uebergabe.bevorzugt,
      passwortGetrennt: uebergabe.passwortGetrennt,
      ...(uebergabe.modus === "verschluesseltes_archiv" ? {
        verschluesselung: uebergabe.verschluesselung,
        archivUebermittlungsKanal: uebergabe.archivUebermittlungsKanal,
        passwortUebermittlungsKanal: uebergabe.passwortUebermittlungsKanal,
      } : {}),
    },
    autoAusfuehrung: false,
  });
}
