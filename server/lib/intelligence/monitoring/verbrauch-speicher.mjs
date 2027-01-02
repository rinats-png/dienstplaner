/* ==========================================================================
   INTELLIGENCE MONITORING — UNVERÄNDERLICHES VERBRAUCHS- & KOSTENBUCH (W-KIM-01)

   Reines Monitoring-Modul außerhalb von `gateway/`, `transport/` und
   `server/funktionen/*` (Strang-C-Importgraph):
   - KEINE Importe aus `gateway/`, `anbieter-live.mjs`, `http-transport.mjs`
     oder `gemini-laufzeit.mjs`.
   - KEINE `process.env`-Zugriffe, KEIN Netz, KEIN `ablage.mjs` / `raumsperre.mjs`.
   - KEIN zweiter konkurrierender Credit-/Budget-Durchsetzungszähler
     (`zaehlerspeicher.mjs` + `Limits` bleiben alleinig verbindlich).
   - KEINE Geheimnisse, Prompts, Antworttexte, Klarnamen, Personen-IDs,
     Schicht- oder Gesundheitsdaten im Kostenbuch.
   - Exakte ganzzahlige Mikroeuro-Arithmetik (safe integers, MIKRO_JE_EURO = 1_000_000).
   - Alle historischen Monate bleiben dauerhaft erhalten (kein Löschen beim Monatswechsel).
   - Historische Lücken werden transparent markiert (`historischeLuecken`),
     niemals als rückwirkende Einzelaufrufe erfunden.
   ========================================================================== */

import { kalendertagEcht } from "../../betriebszeit.mjs";
import { MIKRO_JE_EURO } from "../credits-vorgaben.mjs";

export { MIKRO_JE_EURO };

export const KOSTEN_EV_PRAEFIX = "ki:kosten:ev:";
export const KOSTEN_MONAT_PRAEFIX = "ki:kosten:monat:";
export const KOSTEN_SPERR_RAUM = "@ki-kosten";

export const ERLAUBTE_KATEGORIEN = Object.freeze(["kunde", "pilot", "demo", "test", "entwicklung"]);
export const ERLAUBTE_VERARBEITUNGSARTEN = Object.freeze(["synchron", "batch", "nachtlauf", "sonst"]);
export const ERLAUBTE_KOSTENQUELLEN = Object.freeze([
  "anbieter_usage",
  "batch_usage",
  "nicht_abgerechnet_prompt_block",
  "nicht_abgerechnet_fehler",
  "nicht_abgerechnet_vor_transport",
  "schaetzung_reservierung",
  "unbekannt",
]);
export const ERLAUBTE_STATUS = Object.freeze([
  "ok",
  "fehler",
  "zeit",
  "begrenzt",
  "nicht_verfuegbar",
  "ungueltig",
  "schema",
  "zu_gross",
  "nicht_freigegeben",
  "safety_block",
  "prompt_block",
  "vor_transport",
]);
export const ERLAUBTE_ABGLEICH_STATUS = Object.freeze(["offen", "abgeglichen", "abweichung", "nicht_relevant"]);

const KATEGORIEN_SET = new Set(ERLAUBTE_KATEGORIEN);
const VERARBEITUNG_SET = new Set(ERLAUBTE_VERARBEITUNGSARTEN);
const KOSTENQUELLEN_SET = new Set(ERLAUBTE_KOSTENQUELLEN);
const STATUS_SET = new Set(ERLAUBTE_STATUS);
const ABGLEICH_SET = new Set(ERLAUBTE_ABGLEICH_STATUS);
const PROTO_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

const TOKEN_FELDER = Object.freeze([
  "eingabeUncached",
  "cache",
  "toolUse",
  "eingabeGesamt",
  "ausgabeKandidaten",
  "thinking",
  "ausgabeGesamt",
  "gesamt",
]);
const TOKEN_FELDER_SET = new Set(TOKEN_FELDER);

const ERLAUBTE_EREIGNIS_FELDER = Object.freeze([
  "v",
  "vorgangId",
  "aufrufId",
  "mandantId",
  "betriebHash",
  "vertragId",
  "preisversion",
  "tarifId",
  "zusatzpaketeAnzahl",
  "kategorie",
  "funktionId",
  "funktionCode",
  "funktionTitel",
  "zeitpunktIso",
  "datumBerlin",
  "abrechnungsMonat",
  "anbieter",
  "protokoll",
  "modell",
  "modellVersion",
  "stufe",
  "verarbeitungsArt",
  "tokens",
  "creditsReserviert",
  "creditsVerbraucht",
  "kostenReserviertMikro",
  "kostenIstMikro",
  "kostenQuelle",
  "preisKatalogStand",
  "wechselkursEuroJeUsd",
  "regionalFaktor",
  "status",
  "httpStatus",
  "finishReason",
  "antwortzeitMs",
  "versuchNr",
  "wiederholungen",
  "abgleichStatus",
]);
export const OPTIONALE_EREIGNIS_FELDER = Object.freeze(["praxistestLaufId", "praxistestPhase"]);
const ALLE_EREIGNIS_FELDER_SET = new Set([...ERLAUBTE_EREIGNIS_FELDER, ...OPTIONALE_EREIGNIS_FELDER]);
const PRAXISTEST_PHASEN_SET = new Set(["erstlauf", "wiederholung", "belastungstest"]);

const FILTER_FELDER = Object.freeze([
  "mandantId",
  "betriebHash",
  "kategorie",
  "funktionCode",
  "funktionId",
  "modell",
  "tarifId",
  "status",
]);

const MUSTER_MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const MUSTER_VORGANG = /^[A-Za-z0-9_-]{1,64}$/;
const MUSTER_AUFRUF = /^[A-Za-z0-9_.:-]{1,96}$/;
const MUSTER_MANDANT = /^[A-Za-z0-9._:-]{1,64}$/;
const MUSTER_HASH = /^[0-9a-f]{12,64}$/;
const MUSTER_VERTRAG = /^[A-Za-z0-9._:/-]{1,80}$/;
const MUSTER_PREISVERSION = /^[A-Za-z0-9._-]{1,40}$/;
const MUSTER_TARIF = /^[a-z0-9_-]{1,40}$/;
const MUSTER_FUNKTION_ID = /^[A-Za-z0-9_-]{1,24}$/;
const MUSTER_FUNKTION_CODE = /^[A-Z0-9_]{1,24}$/;
const MUSTER_ANBIETER = /^[a-z0-9][a-z0-9_.:-]{0,39}$/;
const MUSTER_PROTOKOLL = /^[a-z0-9][a-z0-9_.-]{0,39}$/;
const MUSTER_MODELL = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MUSTER_MODELL_VERSION = /^[A-Za-z0-9._:/-]{1,128}$/;
const MUSTER_FINISH = /^[A-Z0-9_]{1,64}$/;
const MUSTER_DATUM = /^\d{4}-\d{2}-\d{2}$/;
const MUSTER_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const GEHEIM_MUSTER = /(?:AIza[0-9A-Za-z_-]{10,}|(?<![A-Za-z0-9])sk-[0-9A-Za-z_-]{16,}|gh[pousr]_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|[Bb][Ee][Aa][Rr][Ee][Rr]\s+[A-Za-z0-9._~+/=-]{8,}|-----[Bb][Ee][Gg][Ii][Nn]|[Pp][Rr][Ii][Vv][Aa][Tt][Ee] [Kk][Ee][Yy]|[\r\n\0])/;

const MAX_TOKENS = 1_000_000_000;
const MAX_CREDITS = 100_000;
const MAX_MIKRO_JE_AUFRUF = 100_000 * MIKRO_JE_EURO;
const MAX_DAUER_MS = 3_600_000;
const MAX_VERSUCH = 100;
const MAX_GEFALTET_JE_MONAT = 100_000;
const MAX_EIMER_GRUPPEN = 20_000;
const MAX_LUECKEN_HINWEISE = 50;

const istObjekt = (w) => Boolean(w && typeof w === "object" && !Array.isArray(w));
const sicherInt = (v, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= min && v <= max;
const sicherText = (v, maxLen) => typeof v === "string" && v.length >= 1 && v.length <= maxLen && !GEHEIM_MUSTER.test(v);
const sicherOptionalText = (v, muster, maxLen) => v === null || (sicherText(v, maxLen) && muster.test(v));
const safeKey = (k) => (typeof k === "string" && k.length >= 1 && k.length <= 128 && !PROTO_SCHLUESSEL.has(k) ? k : "ohne");

function monatGueltig(m) {
  return typeof m === "string" && MUSTER_MONAT.test(m);
}

function tokensPruefen(t) {
  if (!istObjekt(t)) return "tokens_kein_objekt";
  const keys = Object.keys(t);
  if (keys.length !== TOKEN_FELDER.length) return "tokens_schluessel";
  for (const k of keys) {
    if (!TOKEN_FELDER_SET.has(k) || PROTO_SCHLUESSEL.has(k)) return `tokens_feld_verboten:${k}`;
    if (!sicherInt(t[k], 0, MAX_TOKENS)) return `tokens_wert_ungueltig:${k}`;
  }
  if (t.eingabeGesamt !== t.eingabeUncached + t.cache + t.toolUse) return "tokens_eingabe_inkonsistent";
  if (t.ausgabeGesamt !== t.ausgabeKandidaten + t.thinking) return "tokens_ausgabe_inkonsistent";
  return null;
}

/**
 * Prüft ein `KiAufrufEreignis` (v1) streng fail-closed.
 * Unbekannte Felder (insb. Prompts, Antworten, Klarnamen, Personen-IDs,
 * Schlüssel, Schicht- oder Gesundheitsdaten) führen sofort zur Ablehnung.
 *
 * @param {unknown} ev
 * @returns {{ ok: true, ereignis: Readonly<Record<string, any>> } | { ok: false, grund: string }}
 */
export function aufrufEreignisPruefen(ev) {
  if (!istObjekt(ev)) return { ok: false, grund: "ereignis_kein_objekt" };
  for (const k of Object.keys(ev)) {
    if (PROTO_SCHLUESSEL.has(k) || !ALLE_EREIGNIS_FELDER_SET.has(k)) {
      return { ok: false, grund: `feld_unbekannt_oder_verboten:${k}` };
    }
  }
  for (const k of ERLAUBTE_EREIGNIS_FELDER) {
    if (!Object.hasOwn(ev, k)) return { ok: false, grund: `feld_fehlt:${k}` };
  }
  if (ev.v !== 1) return { ok: false, grund: "version_ungueltig" };
  if (!sicherText(ev.vorgangId, 64) || !MUSTER_VORGANG.test(ev.vorgangId)) return { ok: false, grund: "vorgangId_ungueltig" };
  if (!sicherText(ev.aufrufId, 96) || !MUSTER_AUFRUF.test(ev.aufrufId)) return { ok: false, grund: "aufrufId_ungueltig" };
  if (!sicherOptionalText(ev.mandantId, MUSTER_MANDANT, 64)) return { ok: false, grund: "mandantId_ungueltig" };
  if (!sicherOptionalText(ev.betriebHash, MUSTER_HASH, 64)) return { ok: false, grund: "betriebHash_ungueltig" };
  if (!sicherOptionalText(ev.vertragId, MUSTER_VERTRAG, 80)) return { ok: false, grund: "vertragId_ungueltig" };
  if (!sicherOptionalText(ev.preisversion, MUSTER_PREISVERSION, 40)) return { ok: false, grund: "preisversion_ungueltig" };
  if (!sicherOptionalText(ev.tarifId, MUSTER_TARIF, 40)) return { ok: false, grund: "tarifId_ungueltig" };
  if (ev.zusatzpaketeAnzahl !== null && !sicherInt(ev.zusatzpaketeAnzahl, 0, 50)) return { ok: false, grund: "zusatzpakete_ungueltig" };
  if (typeof ev.kategorie !== "string" || !KATEGORIEN_SET.has(ev.kategorie)) return { ok: false, grund: "kategorie_ungueltig" };
  if (!sicherText(ev.funktionId, 24) || !MUSTER_FUNKTION_ID.test(ev.funktionId)) return { ok: false, grund: "funktionId_ungueltig" };
  if (!sicherText(ev.funktionCode, 24) || !MUSTER_FUNKTION_CODE.test(ev.funktionCode)) return { ok: false, grund: "funktionCode_ungueltig" };
  if (!sicherText(ev.funktionTitel, 100)) return { ok: false, grund: "funktionTitel_ungueltig" };
  if (!sicherText(ev.zeitpunktIso, 40) || !MUSTER_ISO.test(ev.zeitpunktIso) || !Number.isFinite(Date.parse(ev.zeitpunktIso))) {
    return { ok: false, grund: "zeitpunktIso_ungueltig" };
  }
  if (!kalendertagEcht(ev.datumBerlin)) return { ok: false, grund: "datumBerlin_ungueltig" };
  if (!monatGueltig(ev.abrechnungsMonat) || !ev.datumBerlin.startsWith(`${ev.abrechnungsMonat}-`)) {
    return { ok: false, grund: "abrechnungsMonat_inkonsistent" };
  }
  if (!sicherText(ev.anbieter, 40) || !MUSTER_ANBIETER.test(ev.anbieter)) return { ok: false, grund: "anbieter_ungueltig" };
  if (!sicherText(ev.protokoll, 40) || !MUSTER_PROTOKOLL.test(ev.protokoll)) return { ok: false, grund: "protokoll_ungueltig" };
  if (!sicherText(ev.modell, 64) || !MUSTER_MODELL.test(ev.modell)) return { ok: false, grund: "modell_ungueltig" };
  if (!sicherOptionalText(ev.modellVersion, MUSTER_MODELL_VERSION, 128)) return { ok: false, grund: "modellVersion_ungueltig" };
  if (ev.stufe !== null && ev.stufe !== 1 && ev.stufe !== 2 && ev.stufe !== 3) return { ok: false, grund: "stufe_ungueltig" };
  if (typeof ev.verarbeitungsArt !== "string" || !VERARBEITUNG_SET.has(ev.verarbeitungsArt)) return { ok: false, grund: "verarbeitungsArt_ungueltig" };

  const tokenFehler = tokensPruefen(ev.tokens);
  if (tokenFehler) return { ok: false, grund: tokenFehler };

  if (!sicherInt(ev.creditsReserviert, 0, MAX_CREDITS)) return { ok: false, grund: "creditsReserviert_ungueltig" };
  if (!sicherInt(ev.creditsVerbraucht, 0, MAX_CREDITS)) return { ok: false, grund: "creditsVerbraucht_ungueltig" };
  if (!sicherInt(ev.kostenReserviertMikro, 0, MAX_MIKRO_JE_AUFRUF)) return { ok: false, grund: "kostenReserviertMikro_ungueltig" };
  if (ev.kostenIstMikro !== null && !sicherInt(ev.kostenIstMikro, 0, MAX_MIKRO_JE_AUFRUF)) {
    return { ok: false, grund: "kostenIstMikro_ungueltig" };
  }
  if (typeof ev.kostenQuelle !== "string" || !KOSTENQUELLEN_SET.has(ev.kostenQuelle)) return { ok: false, grund: "kostenQuelle_ungueltig" };
  if (ev.preisKatalogStand !== null && (!sicherText(ev.preisKatalogStand, 10) || !MUSTER_DATUM.test(ev.preisKatalogStand) || !kalendertagEcht(ev.preisKatalogStand))) {
    return { ok: false, grund: "preisKatalogStand_ungueltig" };
  }
  if (ev.wechselkursEuroJeUsd !== null && (typeof ev.wechselkursEuroJeUsd !== "number" || !Number.isFinite(ev.wechselkursEuroJeUsd) || ev.wechselkursEuroJeUsd <= 0 || ev.wechselkursEuroJeUsd > 5)) {
    return { ok: false, grund: "wechselkursEuroJeUsd_ungueltig" };
  }
  if (ev.regionalFaktor !== null && (typeof ev.regionalFaktor !== "number" || !Number.isFinite(ev.regionalFaktor) || ev.regionalFaktor < 1 || ev.regionalFaktor > 3)) {
    return { ok: false, grund: "regionalFaktor_ungueltig" };
  }
  if (typeof ev.status !== "string" || !STATUS_SET.has(ev.status)) return { ok: false, grund: "status_ungueltig" };
  if (ev.httpStatus !== null && !sicherInt(ev.httpStatus, 100, 599)) return { ok: false, grund: "httpStatus_ungueltig" };
  if (!sicherOptionalText(ev.finishReason, MUSTER_FINISH, 64)) return { ok: false, grund: "finishReason_ungueltig" };
  if (!sicherInt(ev.antwortzeitMs, 0, MAX_DAUER_MS)) return { ok: false, grund: "antwortzeitMs_ungueltig" };
  if (!sicherInt(ev.versuchNr, 1, MAX_VERSUCH)) return { ok: false, grund: "versuchNr_ungueltig" };
  if (!sicherInt(ev.wiederholungen, 0, MAX_VERSUCH)) return { ok: false, grund: "wiederholungen_ungueltig" };
  if (typeof ev.abgleichStatus !== "string" || !ABGLEICH_SET.has(ev.abgleichStatus)) return { ok: false, grund: "abgleichStatus_ungueltig" };

  const hatPraxistestLaufId = Object.hasOwn(ev, "praxistestLaufId");
  const hatPraxistestPhase = Object.hasOwn(ev, "praxistestPhase");
  if (hatPraxistestLaufId && (!sicherOptionalText(ev.praxistestLaufId, MUSTER_VORGANG, 64) || PROTO_SCHLUESSEL.has(ev.praxistestLaufId))) {
    return { ok: false, grund: "praxistestLaufId_ungueltig" };
  }
  if (
    hatPraxistestPhase &&
    ev.praxistestPhase !== null &&
    (typeof ev.praxistestPhase !== "string" || !PRAXISTEST_PHASEN_SET.has(ev.praxistestPhase))
  ) {
    return { ok: false, grund: "praxistestPhase_ungueltig" };
  }
  if (
    ((hatPraxistestLaufId && ev.praxistestLaufId !== null) || (hatPraxistestPhase && ev.praxistestPhase !== null)) &&
    ev.kategorie !== "test"
  ) {
    return { ok: false, grund: "praxistest_nur_fuer_kategorie_test" };
  }

  const kopie = {
    v: 1,
    vorgangId: ev.vorgangId,
    aufrufId: ev.aufrufId,
    mandantId: ev.mandantId,
    betriebHash: ev.betriebHash,
    vertragId: ev.vertragId,
    preisversion: ev.preisversion,
    tarifId: ev.tarifId,
    zusatzpaketeAnzahl: ev.zusatzpaketeAnzahl,
    kategorie: ev.kategorie,
    funktionId: ev.funktionId,
    funktionCode: ev.funktionCode,
    funktionTitel: ev.funktionTitel,
    zeitpunktIso: ev.zeitpunktIso,
    datumBerlin: ev.datumBerlin,
    abrechnungsMonat: ev.abrechnungsMonat,
    anbieter: ev.anbieter,
    protokoll: ev.protokoll,
    modell: ev.modell,
    modellVersion: ev.modellVersion,
    stufe: ev.stufe,
    verarbeitungsArt: ev.verarbeitungsArt,
    tokens: Object.freeze({
      eingabeUncached: ev.tokens.eingabeUncached,
      cache: ev.tokens.cache,
      toolUse: ev.tokens.toolUse,
      eingabeGesamt: ev.tokens.eingabeGesamt,
      ausgabeKandidaten: ev.tokens.ausgabeKandidaten,
      thinking: ev.tokens.thinking,
      ausgabeGesamt: ev.tokens.ausgabeGesamt,
      gesamt: ev.tokens.gesamt,
    }),
    creditsReserviert: ev.creditsReserviert,
    creditsVerbraucht: ev.creditsVerbraucht,
    kostenReserviertMikro: ev.kostenReserviertMikro,
    kostenIstMikro: ev.kostenIstMikro,
    kostenQuelle: ev.kostenQuelle,
    preisKatalogStand: ev.preisKatalogStand,
    wechselkursEuroJeUsd: ev.wechselkursEuroJeUsd,
    regionalFaktor: ev.regionalFaktor,
    status: ev.status,
    httpStatus: ev.httpStatus,
    finishReason: ev.finishReason,
    antwortzeitMs: ev.antwortzeitMs,
    versuchNr: ev.versuchNr,
    wiederholungen: ev.wiederholungen,
    abgleichStatus: ev.abgleichStatus,
  };
  if (hatPraxistestLaufId) kopie.praxistestLaufId = ev.praxistestLaufId;
  if (hatPraxistestPhase) kopie.praxistestPhase = ev.praxistestPhase;
  return { ok: true, ereignis: Object.freeze(kopie) };
}

function leerTokens() {
  return {
    eingabeUncached: 0,
    cache: 0,
    toolUse: 0,
    eingabeGesamt: 0,
    ausgabeKandidaten: 0,
    thinking: 0,
    ausgabeGesamt: 0,
    gesamt: 0,
  };
}

function leerEimer() {
  return {
    aufrufe: 0,
    tokens: leerTokens(),
    creditsReserviert: 0,
    creditsVerbraucht: 0,
    kostenReserviertMikro: 0,
    kostenIstMikro: 0,
    kostenUnbekanntAnzahl: 0,
    kostenReserviertBeiUnbekanntMikro: 0,
    antwortzeitMsSumme: 0,
    antwortzeitMsMax: 0,
  };
}

function leerRollup(monat, jetztIso) {
  return {
    v: 1,
    monat,
    aktualisiertIso: jetztIso,
    gefaltetAufrufIds: [],
    gefaltetSchluessel: [],
    summen: leerEimer(),
    nachMandant: {},
    nachBetriebHash: {},
    nachKategorie: {},
    nachFunktion: {},
    nachFunktionId: {},
    nachModell: {},
    nachTarif: {},
    nachTag: {},
    nachStatus: {},
    nachPraxistestLauf: {},
    nachPraxistestPhase: {},
    historischeLuecken: {
      vorhanden: false,
      uebersprungeneEreignisse: 0,
      hinweise: [],
    },
  };
}

function eimerSummieren(ziel, ev) {
  ziel.aufrufe += 1;
  for (const f of TOKEN_FELDER) {
    ziel.tokens[f] += ev.tokens[f];
  }
  ziel.creditsReserviert += ev.creditsReserviert;
  ziel.creditsVerbraucht += ev.creditsVerbraucht;
  ziel.kostenReserviertMikro += ev.kostenReserviertMikro;
  if (ev.kostenIstMikro !== null) {
    ziel.kostenIstMikro += ev.kostenIstMikro;
  } else {
    ziel.kostenUnbekanntAnzahl += 1;
    ziel.kostenReserviertBeiUnbekanntMikro += ev.kostenReserviertMikro;
  }
  ziel.antwortzeitMsSumme += ev.antwortzeitMs;
  if (ev.antwortzeitMs > ziel.antwortzeitMsMax) {
    ziel.antwortzeitMsMax = ev.antwortzeitMs;
  }
}

function eimerHinzufuegen(ziel, quelle) {
  if (!quelle) return;
  ziel.aufrufe += quelle.aufrufe || 0;
  for (const f of TOKEN_FELDER) {
    ziel.tokens[f] += (quelle.tokens && quelle.tokens[f]) || 0;
  }
  ziel.creditsReserviert += quelle.creditsReserviert || 0;
  ziel.creditsVerbraucht += quelle.creditsVerbraucht || 0;
  ziel.kostenReserviertMikro += quelle.kostenReserviertMikro || 0;
  ziel.kostenIstMikro += quelle.kostenIstMikro || 0;
  ziel.kostenUnbekanntAnzahl += quelle.kostenUnbekanntAnzahl || 0;
  ziel.kostenReserviertBeiUnbekanntMikro += quelle.kostenReserviertBeiUnbekanntMikro || 0;
  ziel.antwortzeitMsSumme += quelle.antwortzeitMsSumme || 0;
  if ((quelle.antwortzeitMsMax || 0) > ziel.antwortzeitMsMax) {
    ziel.antwortzeitMsMax = quelle.antwortzeitMsMax || 0;
  }
}

function eimerKlonen(e) {
  const k = leerEimer();
  eimerHinzufuegen(k, e);
  return k;
}

function gruppeEimer(map, schluessel, extra) {
  const k = safeKey(schluessel);
  if (!Object.hasOwn(map, k)) {
    if (Object.keys(map).length >= MAX_EIMER_GRUPPEN) {
      throw new Error("Verbrauchsspeicher: Gruppenobergrenze erreicht");
    }
    map[k] = { ...(extra || {}), ...leerEimer() };
  }
  return map[k];
}

function eimerGueltig(e) {
  if (!istObjekt(e) || !istObjekt(e.tokens)) return false;
  if (!sicherInt(e.aufrufe) || !sicherInt(e.creditsReserviert) || !sicherInt(e.creditsVerbraucht)) return false;
  if (!sicherInt(e.kostenReserviertMikro) || !sicherInt(e.kostenIstMikro)) return false;
  if (!sicherInt(e.kostenUnbekanntAnzahl) || !sicherInt(e.kostenReserviertBeiUnbekanntMikro)) return false;
  if (!sicherInt(e.antwortzeitMsSumme) || !sicherInt(e.antwortzeitMsMax)) return false;
  return TOKEN_FELDER.every((f) => sicherInt(e.tokens[f]));
}

function gruppeGueltig(g) {
  if (!istObjekt(g)) return false;
  const entries = Object.entries(g);
  if (entries.length > MAX_EIMER_GRUPPEN) return false;
  return entries.every(([k, v]) => !PROTO_SCHLUESSEL.has(k) && eimerGueltig(v));
}

function rollupGueltig(r, erwarteterMonat) {
  if (!istObjekt(r) || r.v !== 1 || r.monat !== erwarteterMonat) return false;
  if (!Array.isArray(r.gefaltetAufrufIds) || r.gefaltetAufrufIds.length > MAX_GEFALTET_JE_MONAT) return false;
  if (!r.gefaltetAufrufIds.every((id) => typeof id === "string" && MUSTER_AUFRUF.test(id))) return false;
  if (!Array.isArray(r.gefaltetSchluessel) || r.gefaltetSchluessel.length > MAX_GEFALTET_JE_MONAT) return false;
  if (!r.gefaltetSchluessel.every((k) => typeof k === "string" && k.startsWith(KOSTEN_EV_PRAEFIX))) return false;
  if (!eimerGueltig(r.summen)) return false;
  for (const feld of [
    "nachMandant",
    "nachBetriebHash",
    "nachKategorie",
    "nachFunktion",
    "nachFunktionId",
    "nachModell",
    "nachTarif",
    "nachTag",
    "nachStatus",
  ]) {
    if (!gruppeGueltig(r[feld])) return false;
  }
  for (const feld of ["nachPraxistestLauf", "nachPraxistestPhase"]) {
    if (Object.hasOwn(r, feld) && r[feld] !== undefined && !gruppeGueltig(r[feld])) return false;
  }
  if (!istObjekt(r.historischeLuecken)) return false;
  if (typeof r.historischeLuecken.vorhanden !== "boolean") return false;
  if (!sicherInt(r.historischeLuecken.uebersprungeneEreignisse)) return false;
  if (!Array.isArray(r.historischeLuecken.hinweise)) return false;
  return true;
}

function rollupKlonen(r) {
  const klonGruppe = (g) => Object.fromEntries(
    Object.entries(g).map(([k, v]) => [k, { ...v, tokens: { ...v.tokens } }]),
  );
  return {
    v: 1,
    monat: r.monat,
    aktualisiertIso: r.aktualisiertIso,
    gefaltetAufrufIds: [...r.gefaltetAufrufIds],
    gefaltetSchluessel: [...r.gefaltetSchluessel],
    summen: eimerKlonen(r.summen),
    nachMandant: klonGruppe(r.nachMandant),
    nachBetriebHash: klonGruppe(r.nachBetriebHash),
    nachKategorie: klonGruppe(r.nachKategorie),
    nachFunktion: klonGruppe(r.nachFunktion),
    nachFunktionId: klonGruppe(r.nachFunktionId),
    nachModell: klonGruppe(r.nachModell),
    nachTarif: klonGruppe(r.nachTarif),
    nachTag: klonGruppe(r.nachTag),
    nachStatus: klonGruppe(r.nachStatus),
    nachPraxistestLauf: klonGruppe(istObjekt(r.nachPraxistestLauf) ? r.nachPraxistestLauf : {}),
    nachPraxistestPhase: klonGruppe(istObjekt(r.nachPraxistestPhase) ? r.nachPraxistestPhase : {}),
    historischeLuecken: {
      vorhanden: r.historischeLuecken.vorhanden,
      uebersprungeneEreignisse: r.historischeLuecken.uebersprungeneEreignisse,
      hinweise: [...r.historischeLuecken.hinweise],
    },
  };
}

function ereignisInRollupFalten(roll, ev) {
  eimerSummieren(roll.summen, ev);
  const mEimer = gruppeEimer(roll.nachMandant, ev.mandantId ?? "ohne", {
    mandantId: ev.mandantId,
    betriebHash: ev.betriebHash,
  });
  eimerSummieren(mEimer, ev);
  if (mEimer.betriebHash === null && ev.betriebHash !== null) mEimer.betriebHash = ev.betriebHash;

  eimerSummieren(gruppeEimer(roll.nachBetriebHash, ev.betriebHash ?? "ohne"), ev);
  eimerSummieren(gruppeEimer(roll.nachKategorie, ev.kategorie), ev);

  eimerSummieren(
    gruppeEimer(roll.nachFunktion, ev.funktionCode, {
      funktionId: ev.funktionId,
      funktionCode: ev.funktionCode,
      funktionTitel: ev.funktionTitel,
    }),
    ev,
  );
  eimerSummieren(
    gruppeEimer(roll.nachFunktionId, ev.funktionId, {
      funktionId: ev.funktionId,
      funktionCode: ev.funktionCode,
      funktionTitel: ev.funktionTitel,
    }),
    ev,
  );
  eimerSummieren(gruppeEimer(roll.nachModell, ev.modell), ev);
  eimerSummieren(gruppeEimer(roll.nachTarif, ev.tarifId ?? "ohne"), ev);
  eimerSummieren(gruppeEimer(roll.nachTag, ev.datumBerlin), ev);
  eimerSummieren(gruppeEimer(roll.nachStatus, ev.status), ev);
  if (!istObjekt(roll.nachPraxistestLauf)) roll.nachPraxistestLauf = {};
  if (!istObjekt(roll.nachPraxistestPhase)) roll.nachPraxistestPhase = {};
  if (ev.praxistestLaufId) {
    eimerSummieren(gruppeEimer(roll.nachPraxistestLauf, ev.praxistestLaufId), ev);
  }
  if (ev.praxistestPhase) {
    eimerSummieren(gruppeEimer(roll.nachPraxistestPhase, ev.praxistestPhase), ev);
  }
}

function ereignisSchluessel(ev) {
  const t13 = String(Math.floor(Date.parse(ev.zeitpunktIso))).padStart(13, "0");
  const nr = String(ev.versuchNr).padStart(2, "0");
  return `${KOSTEN_EV_PRAEFIX}${ev.abrechnungsMonat}:${t13}-${ev.vorgangId}-${nr}`;
}

function hinweisAnfuegen(luecken, text) {
  if (typeof text !== "string" || !text || GEHEIM_MUSTER.test(text)) return;
  const kurz = text.slice(0, 160);
  if (!luecken.hinweise.includes(kurz) && luecken.hinweise.length < MAX_LUECKEN_HINWEISE) {
    luecken.hinweise.push(kurz);
  }
  luecken.vorhanden = true;
}

function monatAusSchluessel(key, praefix) {
  if (typeof key !== "string" || !key.startsWith(praefix)) return null;
  const rest = key.slice(praefix.length, praefix.length + 7);
  return monatGueltig(rest) ? rest : null;
}

function filterAktiv(filter) {
  if (!istObjekt(filter)) return [];
  const aus = [];
  for (const k of FILTER_FELDER) {
    if (Object.hasOwn(filter, k) && filter[k] !== undefined && filter[k] !== null && filter[k] !== "") {
      aus.push([k, filter[k]]);
    }
  }
  return aus;
}

function filterPasstAufEreignis(ev, paare) {
  for (const [k, wert] of paare) {
    if (ev[k] !== wert) return false;
  }
  return true;
}

function gruppeFuerEinzelFilter(roll, feld, wert) {
  const k = safeKey(wert);
  if (feld === "mandantId") return Object.hasOwn(roll.nachMandant, k) ? roll.nachMandant[k] : null;
  if (feld === "betriebHash") return Object.hasOwn(roll.nachBetriebHash, k) ? roll.nachBetriebHash[k] : null;
  if (feld === "kategorie") return Object.hasOwn(roll.nachKategorie, k) ? roll.nachKategorie[k] : null;
  if (feld === "funktionCode") return Object.hasOwn(roll.nachFunktion, k) ? roll.nachFunktion[k] : null;
  if (feld === "funktionId") return Object.hasOwn(roll.nachFunktionId, k) ? roll.nachFunktionId[k] : null;
  if (feld === "modell") return Object.hasOwn(roll.nachModell, k) ? roll.nachModell[k] : null;
  if (feld === "tarifId") return Object.hasOwn(roll.nachTarif, k) ? roll.nachTarif[k] : null;
  if (feld === "status") return Object.hasOwn(roll.nachStatus, k) ? roll.nachStatus[k] : null;
  return null;
}

/**
 * Erzeugt das unveränderliche, append-only KI-Verbrauchs- & Kostenbuch.
 * @param {{
 *   store: { get: Function, setJSON: Function, list: Function, delete?: Function },
 *   unterSperre: (raum: string, arbeit: () => Promise<any>) => Promise<any>,
 *   jetzt?: () => number,
 * }} o
 */
export function erzeugeVerbrauchSpeicher(o) {
  const { store, unterSperre } = o || {};
  for (const m of ["get", "setJSON", "list"]) {
    if (!store || typeof store[m] !== "function") {
      throw new Error(`Verbrauchsspeicher: store.${m} fehlt`);
    }
  }
  if (typeof unterSperre !== "function") {
    throw new Error("Verbrauchsspeicher: unterSperre fehlt");
  }
  const jetzt = typeof o.jetzt === "function" ? o.jetzt : () => Date.now();
  const jetztIso = () => new Date(jetzt()).toISOString();

  /**
   * Speichert ein `KiAufrufEreignis` append-only und idempotent unter
   * `ki:kosten:ev:<YYYY-MM>:<t13>-<auftragId>-<aufrufNr>`.
   * Bestehende Ereignisse werden NIEMALS überschrieben.
   */
  async function erfassen(eingabe) {
    const geprueft = aufrufEreignisPruefen(eingabe);
    if (!geprueft.ok) {
      throw new Error(`Verbrauchsspeicher: Ereignis abgelehnt (${geprueft.grund})`);
    }
    const ev = geprueft.ereignis;
    const key = ereignisSchluessel(ev);
    const vorhanden = await store.get(key, { type: "json" });
    if (vorhanden !== null && vorhanden !== undefined) {
      if (istObjekt(vorhanden) && vorhanden.aufrufId === ev.aufrufId) {
        return Object.freeze({ ok: true, key, duplikat: true, ereignis: structuredClone(vorhanden) });
      }
      throw new Error("Verbrauchsspeicher: Schlüssel bereits mit anderer aufrufId belegt");
    }
    await store.setJSON(key, ev);
    return Object.freeze({ ok: true, key, duplikat: false, ereignis: ev });
  }

  /**
   * Faltet alle noch nicht gefalteten Ereignisse idempotent in die jeweiligen
   * Monats-Rollups (`ki:kosten:monat:<YYYY-MM>`).
   * Bewahrt ALLE historischen Monate dauerhaft und löscht keine Altdaten beim Monatswechsel.
   * Rohereignisse bleiben unverändert erhalten.
   */
  function zusammenfassen(opt = {}) {
    const filterMonat = opt && typeof opt.monat === "string" ? opt.monat : null;
    if (filterMonat !== null && !monatGueltig(filterMonat)) {
      return Promise.reject(new Error("Verbrauchsspeicher: Monat ungültig"));
    }
    const externeLuecken = opt && istObjekt(opt.historischeLuecken) ? opt.historischeLuecken : null;

    return unterSperre(KOSTEN_SPERR_RAUM, async () => {
      const praefix = filterMonat ? `${KOSTEN_EV_PRAEFIX}${filterMonat}:` : KOSTEN_EV_PRAEFIX;
      const liste = await store.list({ prefix: praefix });
      const keys = ((liste && liste.blobs) || []).map((b) => b.key).filter((k) => typeof k === "string").sort();

      /** @type {Map<string, string[]>} */
      const jeMonat = new Map();
      for (const key of keys) {
        const m = monatAusSchluessel(key, KOSTEN_EV_PRAEFIX);
        if (!m) continue;
        if (!jeMonat.has(m)) jeMonat.set(m, []);
        jeMonat.get(m).push(key);
      }
      if (filterMonat && !jeMonat.has(filterMonat)) jeMonat.set(filterMonat, []);
      if (externeLuecken) {
        for (const m of Object.keys(externeLuecken)) {
          if (monatGueltig(m) && (!filterMonat || m === filterMonat) && !jeMonat.has(m)) {
            jeMonat.set(m, []);
          }
        }
      }

      const ergebnisMonate = {};
      let neuGefaltet = 0;
      let duplikate = 0;
      let uebersprungen = 0;
      const lueckenGesamt = [];

      for (const monat of [...jeMonat.keys()].sort()) {
        const rollupKey = `${KOSTEN_MONAT_PRAEFIX}${monat}`;
        const rohRoll = await store.get(rollupKey, { type: "json" });
        let roll;
        if (rohRoll === null || rohRoll === undefined) {
          roll = leerRollup(monat, jetztIso());
        } else if (rollupGueltig(rohRoll, monat)) {
          roll = rollupKlonen(rohRoll);
        } else {
          throw new Error(`Verbrauchsspeicher: Monats-Rollup ${monat} beschädigt — keine Änderung`);
        }

        const schonSchluessel = new Set(roll.gefaltetSchluessel);
        const schonAufrufe = new Set(roll.gefaltetAufrufIds);
        let geaendert = rohRoll === null || rohRoll === undefined;

        for (const key of jeMonat.get(monat)) {
          if (schonSchluessel.has(key)) {
            duplikate += 1;
            continue;
          }
          const rohEv = await store.get(key, { type: "json" });
          if (rohEv === null || rohEv === undefined) continue;
          const geprueft = aufrufEreignisPruefen(rohEv);
          if (!geprueft.ok || geprueft.ereignis.abrechnungsMonat !== monat) {
            uebersprungen += 1;
            roll.historischeLuecken.uebersprungeneEreignisse += 1;
            hinweisAnfuegen(roll.historischeLuecken, `Ungültiges Ereignis übersprungen (${monat}).`);
            geaendert = true;
            continue;
          }
          const ev = geprueft.ereignis;
          if (schonAufrufe.has(ev.aufrufId)) {
            duplikate += 1;
            if (roll.gefaltetSchluessel.length >= MAX_GEFALTET_JE_MONAT) {
              throw new Error(`Verbrauchsspeicher: Schlüsselgrenze im Monat ${monat} erreicht`);
            }
            schonSchluessel.add(key);
            roll.gefaltetSchluessel.push(key);
            geaendert = true;
            continue;
          }
          if (roll.gefaltetAufrufIds.length >= MAX_GEFALTET_JE_MONAT || roll.gefaltetSchluessel.length >= MAX_GEFALTET_JE_MONAT) {
            throw new Error(`Verbrauchsspeicher: Rollup-Kapazität im Monat ${monat} erreicht`);
          }
          ereignisInRollupFalten(roll, ev);
          schonAufrufe.add(ev.aufrufId);
          schonSchluessel.add(key);
          roll.gefaltetAufrufIds.push(ev.aufrufId);
          roll.gefaltetSchluessel.push(key);
          neuGefaltet += 1;
          geaendert = true;
        }

        if (externeLuecken && Object.hasOwn(externeLuecken, monat)) {
          const hinweise = Array.isArray(externeLuecken[monat]) ? externeLuecken[monat] : [externeLuecken[monat]];
          for (const h of hinweise) {
            if (typeof h === "string" && h.trim()) {
              hinweisAnfuegen(roll.historischeLuecken, h.trim());
              geaendert = true;
            }
          }
        }

        if (geaendert) {
          roll.aktualisiertIso = jetztIso();
          await store.setJSON(rollupKey, roll);
        }
        ergebnisMonate[monat] = roll;
        if (roll.historischeLuecken.vorhanden) {
          lueckenGesamt.push({ monat, ...roll.historischeLuecken, hinweise: [...roll.historischeLuecken.hinweise] });
        }
      }

      return {
        monate: ergebnisMonate,
        neuGefaltet,
        duplikate,
        uebersprungen,
        historischeLuecken: lueckenGesamt,
      };
    });
  }

  /** Lädt den gespeicherten Rollup eines einzelnen Monats (`YYYY-MM`), oder `null` falls nicht vorhanden. */
  async function monatLaden(monat) {
    if (!monatGueltig(monat)) throw new Error("Verbrauchsspeicher: Monat ungültig");
    const roh = await store.get(`${KOSTEN_MONAT_PRAEFIX}${monat}`, { type: "json" });
    if (roh === null || roh === undefined) return null;
    if (!rollupGueltig(roh, monat)) throw new Error(`Verbrauchsspeicher: Monats-Rollup ${monat} beschädigt`);
    return rollupKlonen(roh);
  }

  /** Listet alle vorhandenen Monate (`YYYY-MM`) aus Rollups und Ereignissen aufsteigend auf. */
  async function verfuegbareMonate() {
    const [monatListe, evListe] = await Promise.all([
      store.list({ prefix: KOSTEN_MONAT_PRAEFIX }),
      store.list({ prefix: KOSTEN_EV_PRAEFIX }),
    ]);
    const menge = new Set();
    for (const b of (monatListe && monatListe.blobs) || []) {
      const m = monatAusSchluessel(b && b.key, KOSTEN_MONAT_PRAEFIX);
      if (m) menge.add(m);
    }
    for (const b of (evListe && evListe.blobs) || []) {
      const m = monatAusSchluessel(b && b.key, KOSTEN_EV_PRAEFIX);
      if (m) menge.add(m);
    }
    return [...menge].sort();
  }

  /**
   * Wertet einen Zeitraum (`YYYY-MM` oder `YYYY-MM-DD`) über alle betroffenen
   * Monate aus — inklusive optionaler Filter. Bei mehrdimensionalen Filtern oder
   * Tagesfilter + Attributfilter werden die unveränderlichen Einzelereignisse
   * direkt gelesen (exakte Kreuzaggregation ohne Schätzfehler).
   */
  async function zeitraumAuswerten(opt = {}) {
    const alle = await verfuegbareMonate();
    const vonRoh = opt && typeof opt.von === "string" && opt.von ? opt.von : null;
    const bisRoh = opt && typeof opt.bis === "string" && opt.bis ? opt.bis : null;
    const vonIstTag = vonRoh !== null && kalendertagEcht(vonRoh);
    const bisIstTag = bisRoh !== null && kalendertagEcht(bisRoh);
    const vonMonat = vonRoh === null ? null : (vonIstTag ? vonRoh.slice(0, 7) : (monatGueltig(vonRoh) ? vonRoh : null));
    const bisMonat = bisRoh === null ? null : (bisIstTag ? bisRoh.slice(0, 7) : (monatGueltig(bisRoh) ? bisRoh : null));
    if (vonRoh !== null && vonMonat === null) throw new Error("Verbrauchsspeicher: von ungültig");
    if (bisRoh !== null && bisMonat === null) throw new Error("Verbrauchsspeicher: bis ungültig");

    const filterPaare = filterAktiv(opt && opt.filter);
    const tagesFilter = vonIstTag || bisIstTag;
    const monateImFenster = alle.filter((m) => (vonMonat === null || m >= vonMonat) && (bisMonat === null || m <= bisMonat));

    const summen = leerEimer();
    const nachMonat = {};
    const nachKategorie = {};
    const nachFunktion = {};
    const nachModell = {};
    const nachStatus = {};
    const nachTag = {};
    const historischeLuecken = [];

    const direktAusEreignissen = (filterPaare.length >= 2) || (tagesFilter && filterPaare.length >= 1);

    for (const monat of monateImFenster) {
      const roll = await monatLaden(monat);
      if (roll && roll.historischeLuecken.vorhanden) {
        historischeLuecken.push({ monat, ...roll.historischeLuecken, hinweise: [...roll.historischeLuecken.hinweise] });
      }
      if (!direktAusEreignissen && roll) {
        if (filterPaare.length === 0 && !tagesFilter) {
          eimerHinzufuegen(summen, roll.summen);
          nachMonat[monat] = eimerKlonen(roll.summen);
          for (const [k, v] of Object.entries(roll.nachKategorie)) eimerHinzufuegen(gruppeEimer(nachKategorie, k), v);
          for (const [k, v] of Object.entries(roll.nachFunktion)) {
            eimerHinzufuegen(gruppeEimer(nachFunktion, k, { funktionId: v.funktionId, funktionCode: v.funktionCode, funktionTitel: v.funktionTitel }), v);
          }
          for (const [k, v] of Object.entries(roll.nachModell)) eimerHinzufuegen(gruppeEimer(nachModell, k), v);
          for (const [k, v] of Object.entries(roll.nachStatus)) eimerHinzufuegen(gruppeEimer(nachStatus, k), v);
          for (const [k, v] of Object.entries(roll.nachTag)) eimerHinzufuegen(gruppeEimer(nachTag, k), v);
          continue;
        }
        if (filterPaare.length === 1 && !tagesFilter) {
          const [feld, wert] = filterPaare[0];
          const treffer = gruppeFuerEinzelFilter(roll, feld, wert);
          if (treffer) {
            eimerHinzufuegen(summen, treffer);
            nachMonat[monat] = eimerKlonen(treffer);
          }
          continue;
        }
        if (filterPaare.length === 0 && tagesFilter) {
          const monatEimer = leerEimer();
          for (const [tag, v] of Object.entries(roll.nachTag)) {
            if ((vonIstTag && tag < vonRoh) || (bisIstTag && tag > bisRoh)) continue;
            eimerHinzufuegen(monatEimer, v);
            eimerHinzufuegen(gruppeEimer(nachTag, tag), v);
          }
          if (monatEimer.aufrufe > 0) {
            eimerHinzufuegen(summen, monatEimer);
            nachMonat[monat] = monatEimer;
          }
          continue;
        }
      }

      /* Exakter Ereignis-Scan (z. B. noch ungefalteter Monat oder kombinierte Filter) */
      const liste = await store.list({ prefix: `${KOSTEN_EV_PRAEFIX}${monat}:` });
      const keys = ((liste && liste.blobs) || []).map((b) => b.key).filter((k) => typeof k === "string").sort();
      const gesehen = new Set();
      const monatEimer = leerEimer();
      let uebersprungen = 0;
      for (const key of keys) {
        const rohEv = await store.get(key, { type: "json" });
        if (rohEv === null || rohEv === undefined) continue;
        const geprueft = aufrufEreignisPruefen(rohEv);
        if (!geprueft.ok) { uebersprungen += 1; continue; }
        const ev = geprueft.ereignis;
        if (gesehen.has(ev.aufrufId)) continue;
        gesehen.add(ev.aufrufId);
        if (vonIstTag && ev.datumBerlin < vonRoh) continue;
        if (bisIstTag && ev.datumBerlin > bisRoh) continue;
        if (filterPaare.length && !filterPasstAufEreignis(ev, filterPaare)) continue;
        eimerSummieren(monatEimer, ev);
        eimerSummieren(gruppeEimer(nachKategorie, ev.kategorie), ev);
        eimerSummieren(gruppeEimer(nachFunktion, ev.funktionCode, { funktionId: ev.funktionId, funktionCode: ev.funktionCode, funktionTitel: ev.funktionTitel }), ev);
        eimerSummieren(gruppeEimer(nachModell, ev.modell), ev);
        eimerSummieren(gruppeEimer(nachStatus, ev.status), ev);
        eimerSummieren(gruppeEimer(nachTag, ev.datumBerlin), ev);
      }
      if (uebersprungen > 0) {
        historischeLuecken.push({
          monat,
          vorhanden: true,
          uebersprungeneEreignisse: uebersprungen,
          hinweise: [`Ungültiges Ereignis übersprungen (${monat}).`],
        });
      }
      if (monatEimer.aufrufe > 0) {
        eimerHinzufuegen(summen, monatEimer);
        nachMonat[monat] = monatEimer;
      }
    }

    return Object.freeze({
      von: vonRoh,
      bis: bisRoh,
      monate: Object.freeze(monateImFenster),
      summen,
      nachMonat,
      nachKategorie,
      nachFunktion,
      nachModell,
      nachStatus,
      nachTag,
      historischeLuecken,
    });
  }

  return Object.freeze({
    erfassen,
    zusammenfassen,
    monatLaden,
    zeitraumAuswerten,
    verfuegbareMonate,
  });
}
