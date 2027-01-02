/* ==========================================================================
   SELBSTBUCHUNG DURCH DIE LEITUNG (Betreiberbeschluss 11.12.2026 Nr. 67, WP-I35) — dunkel

   Gebaut: regulärer Tarifwechsel, Intelligence-Tarif (buchen, wechseln, kündigen), ein Zusatzpaket Credits für den
   laufenden Monat. Tarif und Intelligence wirken ab dem Folgemonat (nie rückwirkend, keine anteilige Abrechnung).
   Jede Buchung verlangt die ausdrückliche Zustimmung zum angezeigten Monatsgesamtpreis (netto); der Server rechnet ihn
   selbst und bucht nur, wenn beide gleich sind. Sonderfälle (Nr. 67: individuelle Preise, Rabatte, Kulanz, große
   Betriebe, Migration) und was nicht entschieden ist, bucht dieser Weg nicht: die Leitung kann eine Anfrage vermerken,
   gebucht wird dann vom Betreiber über seine eigenen Wege.

   Zwei Bedingungen: CENTRIC_VERTRAGSDATEN UND die dynamische Betreiberfreigabe über server/lib/betreiber-freigaben.mjs
   (selbstbuchungFreigegeben(), Default false ohne CENTRIC_SELBSTBUCHUNG_FREIGABE=true bzw. gültigen Snapshot-Eintrag
   SELBSTBUCHUNG_FREIGEGEBEN; globaler/einzelner Not-Aus schließt sofort). Der Tarifwechsel
   braucht zusätzlich CENTRIC_TARIFWECHSEL_ZUSTIMMUNG (sonst läse die Anzeige den Verlauf nicht). Kein Versand.

   Historie: Hashkette in der Betreiberablage `selbstbuchung:<raum>:<betrieb>`, nur angehängt.
   ========================================================================== */
import { createHash } from "node:crypto";
import { vertragSchluessel } from "./vertragsstatus-ablage.mjs";
import { preisversion, preisversionImMonat, tarifImMonat, tarifVon, tarifWechseln, tarifVormerkungZuruecknehmen, istTarifUpgrade, jahresUpgradeDifferenzTaggenau, rabattEingaben, inklusivPaketeVon, paketIstGekuendigt, datumGueltig, AKTUELLE_PREISVERSION,
  PREISVERSION_CODE, TARIFWECHSEL_CODE } from "./preise.mjs";
import { laufzeitAm } from "./vertragslaufzeit.mjs";
import { PAKET_ANZEIGENAMEN } from "./tarifempfehlung.mjs";
import { effektiverPreisAufloesen } from "./preisverwaltung.mjs";
import { abrechnungsStichtag, personAktivAm, planerEingabenFuerTarif } from "./planer-zaehlung.mjs";
import { intelligenceBuchung, intelligenceImMonat, intelligenceRechnungsEingaben, intelligenceBuchungFehler, zustimmungGueltig, kiDatenschutzZustimmungGueltig, KI_DATENSCHUTZ_HINWEIS_VERSION } from "./intelligence-buchung.mjs";
export { KI_DATENSCHUTZ_HINWEIS_VERSION };
import { PAKET_FREIGABEN, ZUSTIMMUNG_INTERVALL, istPaketAlias, kanonischesPaket, paketBekannt, paketBuchbar, pilotImZeitraum, abrechnungsGrund,
  zustimmungenBereinigen, grundlageBereinigen, paketKuendigung } from "./paketstand.mjs";
import { BRANCHENMODULE } from "./branchenmodule.mjs";
import { einheitAm } from "./fachpruefung.mjs";
import { istFreigegeben, freigabeMeta, freigabeAktiviertAm } from "./betreiber-freigaben-leser.mjs";

export const SELBSTBUCHUNG_ENV = "CENTRIC_SELBSTBUCHUNG_FREIGABE";
export const SELBSTBUCHUNG_SNAPSHOT_KEY = "SELBSTBUCHUNG_FREIGEGEBEN";
const NOT_AUS_WERTE = new Set(["false", "aus", "0", "nein", "off"]);
const istNotAusWert = (roh) => roh === false || (typeof roh === "string" && NOT_AUS_WERTE.has(roh.trim().toLowerCase()));
const standardEnv = () => (typeof process !== "undefined" && process && process.env ? process.env : undefined);
const istVitest = () => Boolean(typeof process !== "undefined" && process && process.env && process.env.VITEST);
let wirksam = false;

export function selbstbuchungFreigegeben(env = standardEnv()) {
  const meta = freigabeMeta(SELBSTBUCHUNG_SNAPSHOT_KEY);
  if (meta?.notAus === true || meta?.quelle === "notaus") return false;
  const stdEnv = standardEnv();
  if (env && typeof env === "object" && env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS === "true") return false;
  const roh = env && typeof env === "object" && Object.hasOwn(env, SELBSTBUCHUNG_ENV) ? env[SELBSTBUCHUNG_ENV] : undefined;
  if (roh !== undefined && istNotAusWert(roh)) return false;

  if (env === stdEnv) {
    if (meta?.quelle === "snapshot") return istFreigegeben(SELBSTBUCHUNG_SNAPSHOT_KEY) === true;
    if (meta?.quelle === "env") {
      return roh === "true" && istFreigegeben(SELBSTBUCHUNG_SNAPSHOT_KEY) === true;
    }
    return istVitest() && wirksam === true;
  }
  if (meta?.quelle === "snapshot") return istFreigegeben(SELBSTBUCHUNG_SNAPSHOT_KEY) === true;
  if (roh !== undefined) return roh === "true";
  return istVitest() && wirksam === true;
}

/** Initialer Auswertungs-Snapshot beim Modulladen; Laufzeitpfade werten selbstbuchungFreigegeben() dynamisch aus. */
export const SELBSTBUCHUNG_FREIGEGEBEN = selbstbuchungFreigegeben();
export const selbstbuchungFreigabeAktiviertAm = () => freigabeAktiviertAm(SELBSTBUCHUNG_SNAPSHOT_KEY);

/** NUR FÜR PRÜFUNGEN: wirft außerhalb von vitest. */
export function selbstbuchungFuerPruefungen(wert) {
  if (!istVitest()) throw new Error("selbstbuchungFuerPruefungen: nur unter vitest");
  wirksam = wert === true;
}

export const SELBSTBUCHUNG_HINWEIS = "Alle Preise verstehen sich netto je Monat nach aktuellem Personal- und Standortstand. Autorisierte Tarif-Upgrades auf einen höheren Tarif wirken sofort ab heute (bei laufender Jahresvorauszahlung mit taggenauer anteiliger Differenzberechnung, keine Doppelberechnung); Tarif-Herabstufungen, Branchenpaket- und Intelligence-Änderungen gelten ab dem Folgemonat (Zusatzcredits und Nachbuchungen gelten sofort für den laufenden Monat ohne Übertrag). Keine automatische Zahlung: Die Abrechnung erfolgt per Rechnung/Überweisung bzw. nach gesonderter Freigabe per SEPA-Lastschrift. Intelligence-Buchungen erfordern vorab die ausdrückliche Bestätigung des KI-Datenschutzhinweises.";

const KI_DS_ERLAUBTE_KEYS = new Set(["version", "zugestimmt", "datum", "von"]);
const KI_DS_VERSION_RE = /^[A-Za-z0-9._-]+$/;
const nameSauber = (x) => typeof x === "string" && x.trim() !== "" && x.length <= 200
  && [...x].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && c !== "<" && c !== ">");

/**
 * Validiert und normalisiert die vorvertragliche KI-Datenschutz-Zustimmung aus einer Buchungsanfrage.
 * Datum und Name werden serverseitig verbindlich gestempelt (`heute`, `von`); vom Client übergebene
 * optionale `datum`/`von`-Felder werden streng geprüft (keine Zukunfts-/Fantasiedaten, keine Steuerzeichen).
 * @param {any} eingabe
 * @param {{ heute: string, von: string }} kontext
 * @returns {{ ok: true, wert: { version: string, zugestimmt: true, datum: string, von: string } } | { ok: false, grund: string }}
 */
export function normalisiereKiDatenschutzZustimmung(eingabe, { heute, von }) {
  if (!objekt(eingabe)) {
    return { ok: false, grund: "Ohne ausdrückliche Bestätigung des KI-Datenschutzhinweises (Google Gemini API, 55-Tage-Missbrauchsprüfung, Drittlandtransfer) wird kein Intelligence-Tarif gebucht." };
  }
  const proto = Object.getPrototypeOf(eingabe);
  if (proto !== Object.prototype && proto !== null) {
    return { ok: false, grund: "Ungültige KI-Datenschutz-Zustimmung." };
  }
  if (!Object.keys(eingabe).every((k) => KI_DS_ERLAUBTE_KEYS.has(k))) {
    return { ok: false, grund: "Unbekannte Felder in der KI-Datenschutz-Zustimmung." };
  }
  if (eingabe.zugestimmt !== true) {
    return { ok: false, grund: "Bitte bestätige den KI-Datenschutzhinweis ausdrücklich (Kontrollkästchen)." };
  }
  const version = typeof eingabe.version === "string" ? eingabe.version.trim() : "";
  if (!version || version.length > 64 || !KI_DS_VERSION_RE.test(version)) {
    return { ok: false, grund: "Die Version des KI-Datenschutzhinweises fehlt oder ist ungültig." };
  }
  if (version !== KI_DATENSCHUTZ_HINWEIS_VERSION) {
    return { ok: false, grund: `Der KI-Datenschutzhinweis ist nicht aktuell (erwartet Version ${KI_DATENSCHUTZ_HINWEIS_VERSION}).` };
  }
  if (eingabe.datum !== undefined && (!datumGueltig(eingabe.datum) || eingabe.datum > heute)) {
    return { ok: false, grund: "Das Datum der KI-Datenschutz-Zustimmung ist ungültig oder liegt in der Zukunft." };
  }
  if (eingabe.von !== undefined && !nameSauber(eingabe.von)) {
    return { ok: false, grund: "Der Name in der KI-Datenschutz-Zustimmung ist ungültig." };
  }
  const wert = { version, zugestimmt: /** @type {true} */ (true), datum: heute, von };
  if (!kiDatenschutzZustimmungGueltig(wert, heute.slice(0, 7))) {
    return { ok: false, grund: "Die KI-Datenschutz-Zustimmung konnte nicht gültig erstellt werden." };
  }
  return { ok: true, wert };
}

const monatNach = (monat) => {
  const z = Number(monat.slice(0, 4)) * 12 + Number(monat.slice(5, 7));
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const liste = (x) => (Array.isArray(x) ? x.filter(objekt) : []);
const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const ALIAS_FUER_KANON = Object.freeze({ pflege: "pflegeeinrichtungen", klinik: "krankenhaus" });

const paketAnzeige = (id) => (typeof id === "string" && Object.hasOwn(PAKET_ANZEIGENAMEN, id) ? PAKET_ANZEIGENAMEN[id] : id);

/**
 * Normalisiert eine Paketkennung (`krankenhaus` → `klinik`, `pflegeeinrichtungen` → `pflege`) gegen `v.pakete`.
 * Liefert fail-closed `null` bei `kern`, Prototyp-Schlüsseln, Nicht-Strings oder in `v.pakete` unbekannten Kennungen.
 */
function normalisierePaketIdFuerVersion(id, v) {
  if (typeof id !== "string" || id === "" || id === "kern" || PROTOTYP_SCHLUESSEL.has(id)) return null;
  const kanon = kanonischesPaket(id);
  if (typeof kanon !== "string" || kanon === "" || kanon === "kern" || PROTOTYP_SCHLUESSEL.has(kanon)) return null;
  const paketeMap = v && objekt(v.pakete) ? v.pakete : null;
  if (!paketeMap) return null;
  if (Object.hasOwn(paketeMap, kanon)) return kanon;
  const vAlias = v && objekt(v.paketAliase) && Object.hasOwn(v.paketAliase, kanon) ? v.paketAliase[kanon] : null;
  if (typeof vAlias === "string" && !PROTOTYP_SCHLUESSEL.has(vAlias) && Object.hasOwn(paketeMap, vAlias)) return vAlias;
  const stdAlias = Object.hasOwn(ALIAS_FUER_KANON, kanon) ? ALIAS_FUER_KANON[kanon] : null;
  if (stdAlias && Object.hasOwn(paketeMap, stdAlias)) return stdAlias;
  if (Object.hasOwn(paketeMap, id)) return id;
  return null;
}

/**
 * Monatsgesamtpreis (netto) eines Betriebs einschließlich regulärer Zustand-5-Branchenpakete mit Abrechnungsgrund
 * (dieselbe Arithmetik wie src/lib/fachlogik.js preis() und src/paketlogik.js mandantPaketkosten()).
 * @param {any} m @param {string} monat @param {string} heute
 * @param {{ freigaben?: any, registry?: readonly any[], kundenOverride?: Record<string, any>|null,
 *   addons?: string[], support?: string|null, creditNachbuchungen?: Array<{ id: string, menge: number, zustimmung?: any }>,
 *   einmalig?: Array<{ art?: string, id?: string, text?: string, betrag: number, menge?: number, einheit?: string, monat?: string|null }>,
 *   istFreimonat?: boolean, vertragsmonat?: number }} [o]
 *   `creditNachbuchungen` und `kundenOverride` sind rein serververtraute/vorvalidierte Eingaben; nie ungeprüft aus Client-Daten übernehmen.
 */
export function monatsRechnung(m, monat, heute, {
  freigaben = PAKET_FREIGABEN,
  registry = BRANCHENMODULE,
  kundenOverride = null,
  addons,
  support,
  creditNachbuchungen,
  einmalig,
  istFreimonat,
  vertragsmonat,
} = {}) {
  const versionId = preisversionImMonat(m, monat);
  const v = preisversion(versionId);
  const stichtag = `${monat}-01`;
  const personenStichtag = abrechnungsStichtag(monat, heute);
  const tarifId = tarifImMonat(m, monat);
  const tarifObj = tarifVon(v, tarifId);
  const pilot = pilotImZeitraum(m, stichtag);
  const pakete = [];
  if (Array.isArray(m.pakete)) {
    const gesehenKanon = new Set();
    for (const rohId of m.pakete) {
      const normId = normalisierePaketIdFuerVersion(rohId, v);
      if (!normId) continue;
      const gruppe = kanonischesPaket(normId);
      if (gesehenKanon.has(gruppe)) continue;
      if (paketIstGekuendigt(m, rohId, v, stichtag) || (normId !== rohId && paketIstGekuendigt(m, normId, v, stichtag))) continue;
      gesehenKanon.add(gruppe);
      pakete.push(normId);
    }
  }
  const aktiv = liste(m.personen).filter((p) => personAktivAm(p, personenStichtag));
  const standorte = liste(m.standorte).length ? liste(m.standorte) : [{ id: "s1" }];
  const einheiten = liste(m.einheiten);
  const standortPersonen = standorte.map((st) => {
    const ids = new Set(einheiten.filter((e) => (e.standortId || standorte[0].id) === st.id).map((e) => e.id));
    return aktiv.filter((p) => ids.has(einheitAm(p, personenStichtag))).length;
  });
  const planerEingabe = planerEingabenFuerTarif(m, tarifObj, personenStichtag);
  const inklusivRoh = inklusivPaketeVon(m);
  const inklusivPakete = Array.isArray(inklusivRoh)
    ? [...new Set(inklusivRoh.map((id) => normalisierePaketIdFuerVersion(id, v) || kanonischesPaket(id)))]
    : null;
  const pg = objekt(m.preisgestaltung) ? m.preisgestaltung : {};
  const effAddons = Array.isArray(addons) ? addons : (Array.isArray(pg.addons) ? pg.addons : undefined);
  const effSupport = support !== undefined ? support : (pg.support !== undefined ? pg.support : undefined);
  const einmaligRoh = Array.isArray(einmalig) ? einmalig : (Array.isArray(pg.einmalig) ? pg.einmalig : undefined);
  const effEinmalig = einmaligRoh
    ? einmaligRoh.filter((x) => objekt(x) && (x.monat === undefined || x.monat === null || x.monat === monat))
    : undefined;
  /* Serververtrauter Override-Kanal: `creditNachbuchungen` darf nur vorvalidiert vom Server übergeben werden;
     trägt ein Eintrag ein Feld `zustimmung`, wird es fail-closed geprüft. Bestandsdaten laufen nur über
     `intelligenceRechnungsEingaben` (strenge Zustimmungsprüfung). */
  const effNachbuchungen = Array.isArray(creditNachbuchungen)
    ? creditNachbuchungen.filter((x) => objekt(x) && (!Object.hasOwn(x, "zustimmung") || zustimmungGueltig(x.zustimmung, monat)))
    : undefined;
  let effOverride = objekt(kundenOverride) ? kundenOverride : null;
  if (effOverride && Array.isArray(effOverride.kostenloseLeistungen)) {
    const erweitert = [];
    for (const x of effOverride.kostenloseLeistungen) {
      if (typeof x !== "string" || PROTOTYP_SCHLUESSEL.has(x)) continue;
      if (!erweitert.includes(x)) erweitert.push(x);
      const kx = kanonischesPaket(x);
      if (kx !== x && !erweitert.includes(kx)) erweitert.push(kx);
      const ax = Object.hasOwn(ALIAS_FUER_KANON, kx) ? ALIAS_FUER_KANON[kx] : null;
      if (ax && !erweitert.includes(ax)) erweitert.push(ax);
    }
    effOverride = { ...effOverride, kostenloseLeistungen: erweitert };
  }
  const intelEingaben = intelligenceRechnungsEingaben(versionId, m, monat);
  return effektiverPreisAufloesen({
    versionId,
    kundenOverride: effOverride,
    eingabe: {
      tarif: tarifId,
      planer: planerEingabe.planer,
      betriebsleiter: planerEingabe.betriebsleiter,
      standortPersonen,
      pakete,
      ...(inklusivPakete !== null ? { inklusivPakete } : {}),
      ...(effAddons !== undefined ? { addons: effAddons } : {}),
      ...(effSupport !== undefined ? { support: effSupport } : {}),
      ...(effEinmalig !== undefined ? { einmalig: effEinmalig } : {}),
      berechenbar: (id) => !pilot && paketBuchbar(id, registry, freigaben) && abrechnungsGrund(m, id, stichtag, v.pakete[id]) !== null,
      ...rabattEingaben(versionId, m, monat),
      ...intelEingaben,
      ...(effNachbuchungen !== undefined ? { creditNachbuchungen: effNachbuchungen } : {}),
      ...(istFreimonat === true ? { istFreimonat: true } : {}),
      ...(Number.isInteger(vertragsmonat) && vertragsmonat >= 1 ? { vertragsmonat } : {}),
    },
  });
}

/** Warum dieser Betrieb nicht selbst buchen kann (Nr. 67 „Gesonderte Betreiberfreigabe“), sonst null. */
export function sonderfall(m, heute, freigaben = PAKET_FREIGABEN, registry = BRANCHENMODULE, kundenOverride = null) {
  void freigaben; void registry;
  if (!objekt(m)) return "Ungültige Betriebsdaten.";
  const pg = objekt(m.preisgestaltung) ? m.preisgestaltung : {};
  const monat = heute.slice(0, 7);
  if (kundenOverride && objekt(kundenOverride)) return "Für diesen Vertrag gilt ein individueller Sondervertrag.";
  if (pg.sonderpreis || Number(m.rabattGrund) > 0) return "Für diesen Vertrag gilt ein individueller Preis oder Rabatt.";
  if ((typeof pg.freiBis === "string" && pg.freiBis >= heute) || liste(pg.aussetzungen).some((a) => String(a.bis || a.von) >= monat))
    return "Für diesen Vertrag gilt eine Kulanzvereinbarung.";
  if (pg.pilot) return "Für diesen Vertrag läuft ein Pilotbetrieb.";
  /* W20-A2: Reguläre Zustand-5-Branchenpakete werden in monatsRechnung identisch zu preis() mitberechnet —
     keine pauschale Sperre mehr. Fail-closed nur noch bei unbekannten Paketkennungen. */
  if (Array.isArray(m.pakete) && m.pakete.some((id) => id !== "kern" && !paketBekannt(id)))
    return "Verträge mit unbekannten Branchenpaketen bearbeitet der Betreiber.";
  return null;
}

/** Läuft im Monat eine Jahresvorauszahlung? (Herabstufung und Kündigung darin sind nicht festgelegt.) */
const imJahr = (m, monat) => rabattEingaben(preisversionImMonat(m, monat), m, monat).zahlweise === "jahr";

const nein = (code, grund, sonder = false) => /** @type {any} */ ({ ok: false, code, grund, sonderfall: sonder, status: sonder ? 409 : 422 });
const sonderNein = (grund) => nein("BETREIBERFREIGABE", grund, true);

function upgradeDifferenzFuerSelbstbuchung(m, versionId, altGesamt, neuGesamt, wechselAm) {
  const j = objekt(m) && objekt(m.preisgestaltung) && objekt(m.preisgestaltung.jahresvorauszahlung)
    ? m.preisgestaltung.jahresvorauszahlung
    : null;
  if (!j || typeof j.ab !== "string" || !datumGueltig(j.ab) || !datumGueltig(wechselAm)) return null;
  const vertragsbeginn = typeof m.vertragsbeginn === "string" && datumGueltig(m.vertragsbeginn) ? m.vertragsbeginn : j.ab;
  const abschnitt = laufzeitAm({ vertragsbeginn, jahresAb: j.ab }, wechselAm);
  if (!abschnitt || abschnitt.art !== "jahr") return null;
  if (!Number.isFinite(altGesamt) || !Number.isFinite(neuGesamt) || neuGesamt < altGesamt) return null;
  const v = preisversion(versionId);
  const jahrProzent = v.rabatte && typeof v.rabatte.jahresvorauszahlungProzent === "number"
    ? v.rabatte.jahresvorauszahlungProzent
    : null;
  if (jahrProzent === null) return null;
  const pilotProzent = pilotImZeitraum(m, wechselAm)
    && v.rabatte && v.rabatte.pilot && typeof v.rabatte.pilot.prozent === "number"
    ? v.rabatte.pilot.prozent
    : 0;
  const effRabattProzent = Math.max(jahrProzent, pilotProzent);
  const vorauszahlungCent = typeof j.vorauszahlungCent === "number" && Number.isSafeInteger(j.vorauszahlungCent) && j.vorauszahlungCent >= 0
    ? j.vorauszahlungCent
    : undefined;
  const bereitsBasis = typeof j.bereitsAbgerechnetCent === "number" && Number.isSafeInteger(j.bereitsAbgerechnetCent) && j.bereitsAbgerechnetCent >= 0
    ? j.bereitsAbgerechnetCent
    : 0;
  const vorgemerktBasis = typeof j.vorgemerkteDifferenzCent === "number" && Number.isSafeInteger(j.vorgemerkteDifferenzCent) && j.vorgemerkteDifferenzCent >= 0
    ? j.vorgemerkteDifferenzCent
    : 0;
  return jahresUpgradeDifferenzTaggenau({
    altMonatsNetto: altGesamt,
    neuMonatsNetto: neuGesamt,
    zeitraumVon: abschnitt.von,
    zeitraumBis: abschnitt.bis,
    wechselAm,
    rabattProzent: effRabattProzent,
    ...(vorauszahlungCent !== undefined ? { vorauszahlungCent } : {}),
    bereitsAbgerechnetCent: bereitsBasis + vorgemerktBasis,
  });
}

/**
 * Rechnet eine Buchung, ohne zu schreiben. auftrag: { bereich: "tarif"|"intelligence"|"credits"|"paket", zu?, aktion?, kiDatenschutzZustimmung? }
 * (zu: Tarif-, Nachbuchungs- oder Paketkennung; bei intelligence null = kündigen; bei paket optional aktion: "buchen"|"abbestellen";
 * bei tarif/intelligence optional aktion: "zuruecknehmen" zum Zurückziehen einer noch nicht wirksamen Vormerkung).
 * Ergebnis ok: { felder (Änderung am Betrieb), ab, aktivAb, von, zu, preisAlt, preisNeu, istUpgrade?, sofort?, upgradeDifferenz?, istRuecknahme? }.
 * @param {any} m @param {any} auftrag
 * @param {{ heute: string, von: string, tarifwechsel: boolean, freigaben?: any, registry?: readonly any[], kundenOverride?: Record<string, any>|null, kiDatenschutzZustimmungPflicht?: boolean }} k   freigaben/registry: Einspritzung für Prüfungen
 * @returns {any}
 */
export function buchungRechnen(m, auftrag, k) {
  if (!objekt(m) || !objekt(auftrag) || !objekt(k) || typeof k.heute !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(k.heute)) {
    return nein("ANGABEN", "Ungültige Buchungsangaben.");
  }
  const { heute, von, tarifwechsel, freigaben = PAKET_FREIGABEN, registry = BRANCHENMODULE, kundenOverride = null, kiDatenschutzZustimmungPflicht = false } = k;
  const { bereich, zu, aktion, kiDatenschutzZustimmung } = auftrag;
  const jetzt = heute.slice(0, 7);
  const sonder = sonderfall(m, heute, freigaben, registry, kundenOverride);
  if (sonder) return sonderNein(sonder);
  const v = preisversion(AKTUELLE_PREISVERSION);
  const rang = v.tarife.map((t) => t.id);
  const folgeMonat = monatNach(jetzt);
  const aktuellerTarifHeute = tarifImMonat(m, jetzt, heute);
  const naechsterTarif = tarifImMonat(m, folgeMonat);
  const istTarifRuecknahme = bereich === "tarif" && aktion === "zuruecknehmen";
  const istIntelRuecknahme = bereich === "intelligence" && aktion === "zuruecknehmen";
  const zielRang = rang.indexOf(zu);
  const hoechsterTarifRang = Math.max(rang.indexOf(aktuellerTarifHeute), rang.indexOf(naechsterTarif));
  const istTarifHerabstufung = bereich === "tarif" && !istTarifRuecknahme
    && zielRang >= 0 && zielRang < hoechsterTarifRang;
  const istSofortTarifUpgrade = bereich === "tarif" && !istTarifRuecknahme && !istTarifHerabstufung
    && istTarifUpgrade(AKTUELLE_PREISVERSION, aktuellerTarifHeute, zu);
  const ab = (bereich === "credits" || istSofortTarifUpgrade || istTarifRuecknahme || istIntelRuecknahme) ? jetzt : folgeMonat;
  if (preisversionImMonat(m, ab) !== AKTUELLE_PREISVERSION)
    return sonderNein("Dieser Vertrag hat noch eine ältere Preisversion. Den Umstieg bearbeitet der Betreiber.");
  const zustimmung = { von, datum: heute };
  let felder, vorher, zielWert = zu;

  if (bereich === "tarif") {
    if (tarifwechsel !== true) return nein("NICHT_FREIGEGEBEN", "Der Tarifwechsel ist zurzeit nicht möglich.");
    if (istTarifRuecknahme) {
      const rZ = /** @type {any} */ (tarifVormerkungZuruecknehmen(m, { heute, von }));
      if (!rZ.ok) return rZ.code === TARIFWECHSEL_CODE.VERLAUF ? sonderNein(rZ.grund) : nein(rZ.code, rZ.grund);
      felder = rZ.felder;
      vorher = rZ.entfernt.zu_tarif;
      zielWert = rZ.felder.tarif;
    } else {
      vorher = istSofortTarifUpgrade ? aktuellerTarifHeute : tarifImMonat(m, ab);
      if (istTarifHerabstufung && imJahr(m, folgeMonat))
        return sonderNein("Eine Herabstufung während der Jahresvorauszahlung bearbeitet der Betreiber.");
      const w = /** @type {any} */ (tarifWechseln(m, {
        zu,
        zustimmung: "Selbstbuchung der Leitung",
        ab,
        ...(istSofortTarifUpgrade ? { sofort: true } : {}),
      }, { heute, von }));
      if (!w.ok) return w.code === PREISVERSION_CODE || w.code === TARIFWECHSEL_CODE.VERLAUF ? sonderNein(w.grund) : nein(w.code, w.grund);
      felder = w.felder;
    }
  } else if (bereich === "intelligence" || bereich === "credits") {
    const b = intelligenceBuchung(m);
    const pg = objekt(m.preisgestaltung) ? m.preisgestaltung : {};
    if (b && intelligenceBuchungFehler(b, AKTUELLE_PREISVERSION)) return sonderNein("Die gespeicherte Intelligence-Buchung muss der Betreiber prüfen.");
    let neu;
    let kiDsNorm = null;
    if (bereich === "credits") {
      if (!intelligenceImMonat(AKTUELLE_PREISVERSION, m, jetzt)) return nein("KEIN_TARIF", "Zusatzcredits gibt es nur mit einem laufenden Intelligence-Tarif.");
      if (kiDatenschutzZustimmung !== undefined) {
        const pr = normalisiereKiDatenschutzZustimmung(kiDatenschutzZustimmung, { heute, von });
        if (!pr.ok) return nein("KI_DATENSCHUTZ_ZUSTIMMUNG_FEHLT", /** @type {{ ok: false, grund: string }} */ (pr).grund);
        kiDsNorm = /** @type {{ ok: true, wert: any }} */ (pr).wert;
      }
      const zpId = v.creditZusatzpaket ? (v.creditZusatzpaket.id || "zusatz_500") : null;
      if (zu === undefined || zu === null || zu === zpId) {
        if (!v.creditZusatzpaket || !(Number.isFinite(v.creditZusatzpaket.apiBudgetErhoehung) && v.creditZusatzpaket.apiBudgetErhoehung > 0))
          return sonderNein("Für diese Preisversion ist kein Zusatzpaket mit bestätigtem API-Budget verfügbar.");
        neu = {
          ...b,
          zusatzpakete: [...liste(b.zusatzpakete), { monat: jetzt, anzahl: 1, zustimmung, ...(kiDsNorm ? { kiDatenschutzZustimmung: kiDsNorm } : {}) }],
        };
        vorher = b.tarif;
        zielWert = b.tarif;
      } else {
        const katalog = Array.isArray(v.creditNachbuchungen) ? v.creditNachbuchungen : [];
        const kat = typeof zu === "string" ? katalog.find((x) => x.id === zu) : null;
        if (!kat) return nein("PAKET_UNBEKANNT", "Unbekanntes Nachbuchungspaket.");
        const katBudget = typeof kat.apiBudgetErhoehung === "number" ? kat.apiBudgetErhoehung : kat.apiBudget;
        if (!(typeof katBudget === "number" && Number.isFinite(katBudget) && katBudget > 0))
          return sonderNein("Für dieses Nachbuchungspaket ist kein bestätigtes API-Budget verfügbar.");
        neu = {
          ...b,
          nachbuchungen: [...liste(b.nachbuchungen), { monat: jetzt, paketId: kat.id, anzahl: 1, zustimmung, ...(kiDsNorm ? { kiDatenschutzZustimmung: kiDsNorm } : {}) }],
        };
        vorher = b.tarif;
        zielWert = kat.id;
      }
    } else if (istIntelRuecknahme) {
      if (b && b.ab > jetzt) {
        const frueherListe = liste(b.frueher);
        vorher = b.tarif;
        if (frueherListe.length) {
          const letzter = frueherListe[frueherListe.length - 1];
          const restFrueher = frueherListe.slice(0, -1);
          const { bis: _bisAlt, ...ohneBis } = letzter;
          neu = {
            ...ohneBis,
            ...(b.zusatzpakete ? { zusatzpakete: b.zusatzpakete } : {}),
            ...(b.nachbuchungen ? { nachbuchungen: b.nachbuchungen } : {}),
            ...(restFrueher.length ? { frueher: restFrueher } : {}),
          };
          zielWert = neu.tarif;
        } else {
          neu = null;
          zielWert = null;
        }
      } else if (b && b.bis !== undefined && b.bis >= jetzt) {
        vorher = b.tarif;
        zielWert = b.tarif;
        const { bis: _bisEntf, ...weiter } = b;
        neu = weiter;
      } else {
        return nein("UNVERAENDERT", "Es ist keine künftige Intelligence-Änderung oder Kündigung vorgemerkt.");
      }
    } else {
      if (b && b.ab > jetzt) return nein("VORGEMERKT", "Es ist schon eine Änderung vorgemerkt. Sie muss erst wirksam sein; für Korrekturen vorab bitte den Betreiber kontaktieren.");
      const laeuft = b && (b.bis === undefined || b.bis >= jetzt) ? v.intelligence.find((t) => t.id === b.tarif) : null;
      vorher = laeuft ? laeuft.id : null;
      const ziel = v.intelligence.find((t) => t.id === zu) || null;
      if (zu !== null && !ziel) return nein("TARIF_UNBEKANNT", "Unbekannter Intelligence-Tarif.");
      if (zu === null && (!laeuft || b.bis !== undefined)) return nein("UNVERAENDERT", "Es läuft kein ungekündigter Intelligence-Tarif.");
      if (ziel && laeuft && ziel.id === laeuft.id && b.bis === undefined) return nein("UNVERAENDERT", "Dieser Tarif läuft schon.");
      if (laeuft && (zu === null || ziel.preis < laeuft.preis) && imJahr(m, ab))
        return sonderNein("Herabstufung oder Kündigung während der Jahresvorauszahlung bearbeitet der Betreiber.");
      if (zu !== null && (kiDatenschutzZustimmung !== undefined || kiDatenschutzZustimmungPflicht === true)) {
        const pr = normalisiereKiDatenschutzZustimmung(kiDatenschutzZustimmung, { heute, von });
        if (!pr.ok) return nein("KI_DATENSCHUTZ_ZUSTIMMUNG_FEHLT", /** @type {{ ok: false, grund: string }} */ (pr).grund);
        kiDsNorm = /** @type {{ ok: true, wert: any }} */ (pr).wert;
      }
      if (zu === null) neu = { ...b, bis: jetzt };
      else {
        const frueher = b ? [...liste(b.frueher), {
          tarif: b.tarif,
          ab: b.ab,
          bis: b.bis !== undefined && b.bis < jetzt ? b.bis : jetzt,
          zustimmung: b.zustimmung,
          ...(b.kiDatenschutzZustimmung !== undefined ? { kiDatenschutzZustimmung: b.kiDatenschutzZustimmung } : {}),
        }] : [];
        neu = {
          tarif: zu,
          ab,
          zustimmung,
          ...(kiDsNorm ? { kiDatenschutzZustimmung: kiDsNorm } : {}),
          ...(b && b.zusatzpakete ? { zusatzpakete: b.zusatzpakete } : {}),
          ...(b && b.nachbuchungen ? { nachbuchungen: b.nachbuchungen } : {}),
          ...(frueher.length ? { frueher } : {}),
        };
      }
    }
    if (neu !== null) {
      const f = intelligenceBuchungFehler(neu, AKTUELLE_PREISVERSION);
      if (f) return nein("BUCHUNG_UNGUELTIG", f);
      felder = { preisgestaltung: { ...pg, intelligence: neu } };
    } else {
      const pgOhneIntel = { ...pg };
      delete pgOhneIntel.intelligence;
      felder = { preisgestaltung: pgOhneIntel };
    }
  } else if (bereich === "paket") {
    const paketId = typeof zu === "string" && !PROTOTYP_SCHLUESSEL.has(zu) ? kanonischesPaket(zu) : null;
    const versionPaketId = paketId ? normalisierePaketIdFuerVersion(paketId, v) : null;
    if (typeof paketId !== "string" || !paketBekannt(paketId) || paketId === "kern" || !versionPaketId)
      return nein("PAKET_UNBEKANNT", "Unbekanntes Branchenpaket.");
    if (aktion !== undefined && aktion !== "buchen" && aktion !== "abbestellen")
      return nein("ANGABEN", "Unbekannte Paketaktion.");
    const gebucht = Array.isArray(m.pakete) ? m.pakete.filter((x) => typeof x === "string" && !PROTOTYP_SCHLUESSEL.has(x)) : [];
    const gebuchtAlias = gebucht.filter((id) => kanonischesPaket(id) === paketId);
    const hatPaket = gebuchtAlias.length > 0;
    const pg = objekt(m.preisgestaltung) ? m.preisgestaltung : {};
    const kuendigung = paketKuendigung(m, paketId);
    const kopiereKuendigungen = (kObj) => {
      const aus = {};
      if (objekt(kObj) && (Object.getPrototypeOf(kObj) === Object.prototype || Object.getPrototypeOf(kObj) === null)) {
        for (const id of Object.keys(kObj)) if (paketBekannt(id) && id !== "kern") aus[id] = kObj[id];
      }
      return aus;
    };
    const kuendigungEntfernen = (kObj, id) => {
      const kId = kanonischesPaket(id);
      const rest = kopiereKuendigungen(kObj);
      for (const k of Object.keys(rest)) if (kanonischesPaket(k) === kId) delete rest[k];
      const pgNeu = { ...pg };
      if (Object.keys(rest).length) pgNeu.paketKuendigungen = rest; else delete pgNeu.paketKuendigungen;
      return pgNeu;
    };
    const sollAbbestellen = aktion === "abbestellen" || (aktion === undefined && hatPaket);
    const nachPilotOhneGrund = hatPaket && !kuendigung
      && !pg.pilot && Array.isArray(pg.pilotHistorie) && pg.pilotHistorie.length > 0
      && abrechnungsGrund(m, paketId, `${ab}-01`, v.pakete[versionPaketId]) === null;
    if (sollAbbestellen) {
      if (!hatPaket) return nein("UNVERAENDERT", "Dieses Branchenpaket ist nicht gebucht.");
      if (kuendigung) {
        if (kuendigung.zum > jetzt)
          return nein("VORGEMERKT", "Für dieses Branchenpaket ist schon eine Kündigung vorgemerkt.");
        return nein("UNVERAENDERT", "Dieses Branchenpaket ist schon gekündigt.");
      }
      if (imJahr(m, ab))
        return sonderNein("Das Abbestellen eines Branchenpakets während der Jahresvorauszahlung bearbeitet der Betreiber.");
      if (typeof von !== "string" || !von.trim())
        return nein("ANGABEN", "Es fehlt, wer der Kündigung zugestimmt hat.");
      vorher = paketId;
      zielWert = null;
      const neuK = { ...kopiereKuendigungen(pg.paketKuendigungen), [paketId]: { bis: jetzt, zum: ab, von: von.trim(), datum: heute } };
      felder = { preisgestaltung: { ...pg, paketKuendigungen: neuK } };
    } else {
      if (hatPaket && !kuendigung && !nachPilotOhneGrund) return nein("UNVERAENDERT", "Dieses Branchenpaket ist schon gebucht.");
      if (!paketBuchbar(paketId, registry, freigaben))
        return nein("NICHT_FREIGEGEBEN", "Dieses Branchenpaket ist noch nicht buchbar.");
      if (typeof von !== "string" || !von.trim())
        return nein("ANGABEN", "Es fehlt, wer der Buchung zugestimmt hat.");
      vorher = null;
      zielWert = paketId;
      const hatStale = objekt(pg.paketKuendigungen)
        && Object.keys(pg.paketKuendigungen).some((k) => kanonischesPaket(k) === paketId);
      const pgNeu = (kuendigung || hatStale) ? kuendigungEntfernen(pg.paketKuendigungen, paketId) : null;
      if (hatPaket && kuendigung && kuendigung.zum > jetzt) {
        /* Laufendes Paket mit noch nicht wirksamer Kündigungsvormerkung: Vormerkung aufheben,
           bestehenden Abrechnungsgrund bewahren, damit der laufende Monat weiter abgerechnet wird. */
        const hatGrundAb = abrechnungsGrund({ ...m, ...(pgNeu ? { preisgestaltung: pgNeu } : {}) }, paketId, `${ab}-01`, v.pakete[versionPaketId]) !== null;
        if (hatGrundAb) {
          felder = { preisgestaltung: pgNeu };
        } else {
          const zielId = gebuchtAlias[0];
          const zielVersionId = normalisierePaketIdFuerVersion(zielId, v) || versionPaketId;
          const eintrag = { paket: zielId, datum: heute, preis: v.pakete[zielVersionId], intervall: ZUSTIMMUNG_INTERVALL, von: von.trim() };
          const altZust = Array.isArray(m.paketZustimmungen)
            ? m.paketZustimmungen.filter((e) => !(objekt(e) && kanonischesPaket(e.paket) === paketId))
            : [];
          felder = {
            paketZustimmungen: zustimmungenBereinigen([...altZust, eintrag], { pakete: gebucht }),
            preisgestaltung: pgNeu,
          };
        }
      } else {
        /* Neu buchen oder nach bereits wirksamer Kündigung neu starten (keine Rückwirkung, keine Alias-Duplikate). */
        const restPakete = [];
        const gesehenRest = new Set([paketId]);
        for (const id of gebucht) {
          const kId = kanonischesPaket(id);
          if (gesehenRest.has(kId)) continue;
          gesehenRest.add(kId);
          restPakete.push(istPaketAlias(id) ? kId : id);
        }
        const neuPakete = [...restPakete, paketId];
        const eintrag = { paket: paketId, datum: heute, preis: v.pakete[versionPaketId], intervall: ZUSTIMMUNG_INTERVALL, von: von.trim() };
        const altZust = Array.isArray(m.paketZustimmungen)
          ? m.paketZustimmungen.filter((e) => !(objekt(e) && kanonischesPaket(e.paket) === paketId))
          : [];
        const altGrund = Array.isArray(m.paketGrundlage)
          ? m.paketGrundlage.filter((e) => !(objekt(e) && kanonischesPaket(e.paket) === paketId))
          : null;
        felder = {
          pakete: neuPakete,
          paketZustimmungen: zustimmungenBereinigen([...altZust, eintrag], { pakete: neuPakete }),
          ...(altGrund && kuendigung ? { paketGrundlage: grundlageBereinigen(altGrund, { pakete: neuPakete }) } : {}),
          ...(pgNeu ? { preisgestaltung: pgNeu } : {}),
        };
      }
    }
  } else return nein("ANGABEN", "Unbekannter Buchungsbereich.");

  /* Vergleich im Wirkungsmonat: ohne und mit der Buchung */
  const alt = monatsRechnung(m, ab, heute, { freigaben, registry, kundenOverride });
  const neu = monatsRechnung({ ...m, ...felder }, ab, heute, { freigaben, registry, kundenOverride });
  if ((bereich === "tarif" || bereich === "paket")
    && (("individuellesAngebot" in alt && alt.individuellesAngebot) || ("individuellesAngebot" in neu && neu.individuellesAngebot))) {
    const teile = [];
    if (typeof v.individuellAb.planer === "number") teile.push(`${v.individuellAb.planer} gezählten Planern`);
    if (typeof v.individuellAb.aktiveMitarbeiter === "number") teile.push(`${v.individuellAb.aktiveMitarbeiter} aktiven Mitarbeitenden`);
    if (typeof v.individuellAb.standorte === "number") teile.push(`${v.individuellAb.standorte} Standorten`);
    else if (typeof v.individuellAb.zuschlagspflichtigeStandorte === "number") {
      teile.push(`${v.individuellAb.zuschlagspflichtigeStandorte} zuschlagspflichtigen Standorten`);
    }
    const grenzeText = teile.length > 1
      ? `${teile.slice(0, -1).join(", ")} oder ${teile[teile.length - 1]}`
      : (teile[0] || "der Individualgrenze");
    return sonderNein(`Ab ${grenzeText} bearbeitet der Betreiber den Vertrag.`);
  }
  const aktivAb = (bereich === "credits" || istSofortTarifUpgrade || istTarifRuecknahme || istIntelRuecknahme) ? heute : `${ab}-01`;
  const altZw = "zwischensumme" in alt ? Number(alt.zwischensumme) || 0 : 0;
  const altFest = "festbetrag" in alt ? Number(alt.festbetrag) || 0 : 0;
  const neuZw = "zwischensumme" in neu ? Number(neu.zwischensumme) || 0 : 0;
  const neuFest = "festbetrag" in neu ? Number(neu.festbetrag) || 0 : 0;
  const altBasisNetto = Math.max(0, Math.round((altZw - altFest) * 100) / 100);
  const neuBasisNetto = Math.max(0, Math.round((neuZw - neuFest) * 100) / 100);
  const upgradeDifferenz = istSofortTarifUpgrade && imJahr(m, jetzt)
    ? upgradeDifferenzFuerSelbstbuchung(m, AKTUELLE_PREISVERSION, altBasisNetto, neuBasisNetto, heute)
    : null;
  if (upgradeDifferenz && objekt(m.preisgestaltung) && objekt(m.preisgestaltung.jahresvorauszahlung)) {
    const pgVorher = objekt(felder.preisgestaltung) ? felder.preisgestaltung : (objekt(m.preisgestaltung) ? m.preisgestaltung : {});
    const jAlt = m.preisgestaltung.jahresvorauszahlung;
    const altVorgemerkt = typeof jAlt.vorgemerkteDifferenzCent === "number" && Number.isSafeInteger(jAlt.vorgemerkteDifferenzCent) && jAlt.vorgemerkteDifferenzCent >= 0
      ? jAlt.vorgemerkteDifferenzCent
      : 0;
    felder = {
      ...felder,
      preisgestaltung: {
        ...pgVorher,
        jahresvorauszahlung: {
          ...jAlt,
          vorgemerkteDifferenzCent: altVorgemerkt + upgradeDifferenz.differenzCent,
          rechnungErzeugt: false,
          zahlungAusgeloest: false,
        },
      },
    };
  }
  return {
    ok: true,
    felder,
    ab,
    aktivAb,
    von: vorher,
    zu: zielWert,
    preisAlt: alt.gesamt,
    preisNeu: neu.gesamt,
    ...(istSofortTarifUpgrade ? { istUpgrade: true, sofort: true } : {}),
    ...(istTarifRuecknahme || istIntelRuecknahme ? { istRuecknahme: true } : {}),
    ...(upgradeDifferenz ? { upgradeDifferenz } : {}),
  };
}

/** Die Auswahl für die Oberfläche: je Möglichkeit neuer Gesamtpreis oder der Grund, warum nicht. */
export function buchungsAngebot(m, k) {
  const v = preisversion(AKTUELLE_PREISVERSION);
  const jetzt = k.heute.slice(0, 7);
  const freigaben = k.freigaben ?? PAKET_FREIGABEN;
  const registry = k.registry ?? BRANCHENMODULE;
  const option = (bereich, zu, name, aktion = undefined) => {
    const r = buchungRechnen(m, { bereich, zu, ...(aktion ? { aktion } : {}) }, k);
    return {
      bereich,
      zu,
      name,
      ...(aktion ? { aktion } : {}),
      ...(r.ok ? {
        ab: r.ab,
        aktivAb: r.aktivAb,
        preisAlt: r.preisAlt,
        preisNeu: r.preisNeu,
        ...(r.istUpgrade ? { istUpgrade: true, sofort: true } : {}),
        ...(r.istRuecknahme ? { istRuecknahme: true } : {}),
        ...(r.upgradeDifferenz ? { upgradeDifferenz: r.upgradeDifferenz } : {}),
      } : { code: r.code, grund: r.grund, sonderfall: r.sonderfall }),
    };
  };
  const g = intelligenceImMonat(preisversionImMonat(m, jetzt), m, jetzt);
  const b = intelligenceBuchung(m);
  const tarifVorgemerkt = Array.isArray(m.tarifVerlauf)
    && m.tarifVerlauf.some((e) => objekt(e) && ((typeof e.ab === "string" && e.ab > jetzt) || (typeof e.abDatum === "string" && e.abDatum > k.heute)));
  const intelVorgemerkt = Boolean(b && ((typeof b.ab === "string" && b.ab > jetzt) || (typeof b.bis === "string" && b.bis >= jetzt)));
  const gebucht = Array.isArray(m.pakete) ? m.pakete.filter((x) => typeof x === "string") : [];
  const pkObj = objekt(m.preisgestaltung) && objekt(m.preisgestaltung.paketKuendigungen) ? m.preisgestaltung.paketKuendigungen : {};
  const kuendigungFuer = (id) => {
    const kId = kanonischesPaket(id);
    const key = Object.keys(pkObj).find((k) => kanonischesPaket(k) === kId && paketKuendigung(m, k) !== null);
    return key ? paketKuendigung(m, key) : null;
  };
  const gekuendigt = Object.fromEntries(gebucht.filter((id) => paketBekannt(id) && id !== "kern")
    .map((id) => [id, kuendigungFuer(id)]).filter(([, e]) => e !== null));
  const gekuendigtKanonisch = new Set(Object.keys(gekuendigt).map((id) => kanonischesPaket(id)));
  const abbestellGruppen = new Set();
  const abbestellOptionen = [];
  for (const id of gebucht) {
    if (id === "kern" || !paketBekannt(id) || !normalisierePaketIdFuerVersion(id, v)) continue;
    const kId = kanonischesPaket(id);
    if (gekuendigtKanonisch.has(kId) || abbestellGruppen.has(kId)) continue;
    abbestellGruppen.add(kId);
    abbestellOptionen.push(option("paket", id, `Branchenpaket ${paketAnzeige(id)} abbestellen`, "abbestellen"));
  }
  const abMonat = monatNach(jetzt);
  const pgAngebot = objekt(m.preisgestaltung) ? m.preisgestaltung : {};
  const hatBeendetenPilot = !pgAngebot.pilot && Array.isArray(pgAngebot.pilotHistorie) && pgAngebot.pilotHistorie.length > 0;
  const paketOptionen = [
    ...Object.keys(v.pakete)
      .filter((id) => id !== "kern" && paketBekannt(id) && !istPaketAlias(id)
        && (
          !gebucht.some((g) => kanonischesPaket(g) === id)
          || gekuendigtKanonisch.has(id)
          || (hatBeendetenPilot && abrechnungsGrund(m, id, `${abMonat}-01`, v.pakete[id]) === null)
        )
        && paketBuchbar(id, registry, freigaben))
      .map((id) => option("paket", id, `Branchenpaket ${paketAnzeige(id)} buchen`, "buchen")),
    ...abbestellOptionen,
  ];
  const optionen = [
    ...(k.tarifwechsel && tarifVorgemerkt ? [option("tarif", undefined, "Vorgemerkten Tarifwechsel zurücknehmen", "zuruecknehmen")] : []),
    ...(k.tarifwechsel ? v.tarife.filter((t) => t.id !== "individual" && t.id !== tarifImMonat(m, monatNach(jetzt))).map((t) => option("tarif", t.id, `Tarif ${t.name}`)) : []),
    ...(intelVorgemerkt ? [option("intelligence", undefined, b && b.bis !== undefined ? "Vorgemerkte Intelligence-Kündigung zurücknehmen" : "Vorgemerkte Intelligence-Änderung zurücknehmen", "zuruecknehmen")] : []),
    ...v.intelligence.filter((t) => !(b && b.tarif === t.id && b.bis === undefined)).map((t) => option("intelligence", t.id, t.credits === null ? `${t.name} (auf Anfrage)` : `${t.name}, ${t.credits} Credits je Monat`)),
    ...(b && b.bis === undefined ? [option("intelligence", null, "Intelligence kündigen")] : []),
    ...(g && v.creditZusatzpaket ? [option("credits", undefined, `${v.creditZusatzpaket.credits} Zusatzcredits, einmalig ${v.creditZusatzpaket.preis} € für ${jetzt}`)] : []),
    ...(g && Array.isArray(v.creditNachbuchungen)
      ? v.creditNachbuchungen
          .filter((nb) => nb && typeof nb.id === "string" && nb.id !== (v.creditZusatzpaket && v.creditZusatzpaket.id) && nb.id !== "zusatz_500")
          .filter((nb) => {
            const budget = typeof nb.apiBudgetErhoehung === "number" ? nb.apiBudgetErhoehung : nb.apiBudget;
            return typeof budget === "number" && Number.isFinite(budget) && budget > 0;
          })
          .map((nb) => option("credits", nb.id, `${nb.credits} Credits Nachbuchung, einmalig ${nb.preis} € für ${jetzt}`))
      : []),
    ...paketOptionen,
  ];
  const tarif = v.tarife.find((t) => t.id === tarifImMonat(m, jetzt, k.heute));
  return { hinweis: SELBSTBUCHUNG_HINWEIS, optionen, stand: { monat: jetzt, heute: k.heute, tarif: tarif ? tarif.name : null,
    intelligence: g ? { name: g.name, credits: g.creditsGesamt, zusatzCredits: g.zusatzCredits, nachbuchungCredits: g.nachbuchungEinheiten || 0 } : null,
    pakete: gebucht,
    ...(Object.keys(gekuendigt).length ? { paketKuendigungen: gekuendigt } : {}) } };
}

/* ---- Historie ---- */
const NULL_HASH = "0".repeat(64);
const hashEintrag = (e) => {
  const teile = [e.nr, e.art, e.am, e.person, e.zu, e.von, e.ab, e.preisAlt, e.preisNeu, e.vorher];
  if (e.kiDatenschutzZustimmung !== undefined) teile.push(e.kiDatenschutzZustimmung);
  if (e.aktivAb !== undefined) teile.push(["aktivAb", e.aktivAb]);
  if (e.idempotenzSchluessel !== undefined) teile.push(["idempotenzSchluessel", e.idempotenzSchluessel]);
  if (e.idempotenzSignatur !== undefined) teile.push(["idempotenzSignatur", e.idempotenzSignatur]);
  if (e.upgradeDifferenz !== undefined) teile.push(["upgradeDifferenz", e.upgradeDifferenz]);
  return createHash("sha256").update(JSON.stringify(teile)).digest("hex");
};
export const historieGueltig = (kette) => Array.isArray(kette) && kette.every((e, i) =>
  !!e && e.nr === i + 1 && e.vorher === (i ? kette[i - 1].hash : NULL_HASH) && e.hash === hashEintrag(e));

/** @param {any[]} kette @param {{ art: string, am: string, person: string, zu?: any, von?: any, ab?: any, preisAlt?: any, preisNeu?: any, kiDatenschutzZustimmung?: any, aktivAb?: any, idempotenzSchluessel?: string, idempotenzSignatur?: string, upgradeDifferenz?: any }} f */
export function historieAnhaengen(kette, f) {
  const e = { nr: kette.length + 1, art: f.art, am: f.am, person: f.person, zu: f.zu ?? null, von: f.von ?? null, ab: f.ab ?? null,
    preisAlt: f.preisAlt ?? null, preisNeu: f.preisNeu ?? null, vorher: kette.length ? kette[kette.length - 1].hash : NULL_HASH,
    ...(f.kiDatenschutzZustimmung !== undefined ? { kiDatenschutzZustimmung: f.kiDatenschutzZustimmung } : {}),
    ...(f.aktivAb !== undefined ? { aktivAb: f.aktivAb } : {}),
    ...(f.idempotenzSchluessel !== undefined ? { idempotenzSchluessel: f.idempotenzSchluessel } : {}),
    ...(f.idempotenzSignatur !== undefined ? { idempotenzSignatur: f.idempotenzSignatur } : {}),
    ...(f.upgradeDifferenz !== undefined ? { upgradeDifferenz: f.upgradeDifferenz } : {}) };
  return [...kette, { ...e, hash: hashEintrag(e) }];
}

const schluessel = (raum, mandantId) => `selbstbuchung:${vertragSchluessel(raum, mandantId).slice("vertrag:".length)}`;

/** @returns {Promise<{ok: true, kette: any[]} | {ok: false}>} */
export async function historieLesen(store, raum, mandantId) {
  try {
    const roh = await store.get(schluessel(raum, mandantId), { type: "json" });
    if (roh === null || roh === undefined) return { ok: true, kette: [] };
    return historieGueltig(roh.eintraege) ? { ok: true, kette: roh.eintraege } : { ok: false };
  } catch { return { ok: false }; }
}

export async function historieSchreiben(store, raum, mandantId, kette) {
  if (!historieGueltig(kette)) throw new Error("Selbstbuchung: Historie nicht unversehrt, nicht geschrieben");
  const alt = await historieLesen(store, raum, mandantId);
  if (!alt.ok) throw new Error("Selbstbuchung: gespeicherte Historie beschädigt, wird nicht überschrieben");
  await store.setJSON(schluessel(raum, mandantId), { eintraege: kette });
}
