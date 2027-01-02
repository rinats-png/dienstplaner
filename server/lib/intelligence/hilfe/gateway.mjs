/* ==========================================================================
   HILFE-ASSISTENT — PRODUKTIVE GEMINI-GATEWAY-ANBINDUNG (WP-I23 / W14, F9)

   Der einzige Ort, an dem der Hilfe-Assistent (assistent.mjs) und die
   Server-Route (server/funktionen/hilfe.mjs) das echte Google-Gemini-Gateway
   (BE-02) beziehen.

   Strikt fail-closed:
   - Geschlossenes BE-02-Gate (CENTRIC_KI_ANBIETER_LIVE !== "ja", fehlender
     Schlüssel, fehlendes AVV-Datum, fehlendes Monatsbudget, ungültige URL,
     fehlende Vertex-Konfig, fehlende EU-Datenresidenz), fehlender
     Schlüsselbund oder ausgeschaltete Schalter (Prozess-Modus !== "an",
     CENTRIC_HILFE_ASSISTENT !== "an") → strikt `null`, 0 Netzaufrufe,
     keine Attrappe, kein Fake-Ergebnis.
   - Keine Geheimnisse als Literal (alle Variablennamen kommen aus
     `GEMINI_ENV_NAMEN` bzw. den dynamischen Konstanten in `gateway/`),
     keine Protokollierung von Schlüsseln oder Frageinhalten.
   ========================================================================== */

import { AsyncLocalStorage } from "node:async_hooks";
import { getStore } from "../../ablage.mjs";
import { bestandLesen } from "../../bestand.mjs";
import { betriebstag } from "../../betriebszeit.mjs";
import { unterRaumsperre } from "../../raumsperre.mjs";
import { erzeugeKiLoeschkontrolle, erzeugeKlarnamenGateAdapter } from "../../ki-loeschkontrolle.mjs";
import { protokoll } from "../../schutz.mjs";
import { kiNotschalterGreift } from "../../schalter.mjs";
import { intelligenceErlaubt } from "../../ki-steuerung.mjs";
import { intelligenceImMonat } from "../../intelligence-buchung.mjs";
import { aktivePreisversionId, preisversionBekannt } from "../../preise.mjs";
import { bestandFuerRolle } from "../../rechte.mjs";
import { f8ImTarif } from "../../schichtmodell-analyse.mjs";
import { faktenquelleErzeugen } from "../../engine/rechenkern.mjs";
import { regelKonflikteFakten } from "../../vorgaben-konflikte.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { vergleichImLauf } from "../funktionen/aenderungs-kontext.mjs";
import { leitstandFaktenquelle } from "../funktionen/leitstand-fakten.mjs";
import { schichtmodellFaktenquelle } from "../funktionen/schichtmodell-fakten.mjs";
import { personalansatzFaktenquelle } from "../funktionen/personalansatz-fakten.mjs";
import { gutachtenFaktenquelle } from "../funktionen/gutachten.mjs";
import { planvorschlagFaktenquelle } from "../funktionen/planvorschlag-fakten.mjs";
import { rechenkernGegenrechnungErzeugen } from "../funktionen/rechenkern-gegenrechnung.mjs";
import { erzeugeAudit } from "../gateway/audit.mjs";
import { GatewayFehler } from "../gateway/codes.mjs";
import { modusAusUmgebung } from "../gateway/schalter.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../gateway/schluessel.mjs";
import { erzeugeZaehlerSpeicher } from "../gateway/zaehlerspeicher.mjs";
import { ermittleKategorie } from "../monitoring/kunden-zuordnung.mjs";
import { aufrufEreignisPruefen, erzeugeVerbrauchSpeicher } from "../monitoring/verbrauch-speicher.mjs";
import { ladeGuthabenStatus } from "../monitoring/guthaben-status.mjs";
import {
  PRAXISTEST_SCHLUESSEL,
  PRAXISTEST_MANDANT_PRAEFIX_RE,
  validierePraxistestKonfig,
  berechnePraxistestStatus,
  istPraxistestMandant,
  pruefePraxistestAufruf,
} from "../monitoring/praxistest-budget.mjs";
import { STARTSTUFE, startstufe } from "../gateway/router.mjs";
import { GEMINI_ENV_NAMEN, GEMINI_FUNKTIONS_KATALOG_19 } from "../transport/gemini-status.mjs";
import {
  geminiGatePruefen,
  erzeugeProduktivesGeminiGateway,
} from "../transport/gemini-server.mjs";
import {
  geminiKatalogParitaetPruefen,
  erzeugeProduktivenGeminiDispatcher,
} from "../transport/gemini-dispatcher.mjs";

export { erzeugeProduktivesGeminiGateway, erzeugeProduktivenGeminiDispatcher };

const HILFE_ENV_NAME = "CENTRIC_HILFE_ASSISTENT";
const NOTSCHALTER_ENV_NAME = "CENTRIC" + "_KI_NOTSCHALTER";
const MAX_ZUSATZPAKETE = 50;
const PARALLEL_JE_BETRIEB_STANDARD = 2;
const PARALLEL_JE_BETRIEB_MIN = 1;
const PARALLEL_JE_BETRIEB_MAX = 6;
const TARIFE_ERLAUBT = new Set(["intelligence", "plus", "max"]);
const BE02_FUNKTIONS_CODES = Object.freeze(
  GEMINI_FUNKTIONS_KATALOG_19.filter((e) => e.code !== "GATEWAY").map((e) => e.code),
);

const eigen = (o, k) => (o && typeof o === "object" && Object.hasOwn(o, k) ? o[k] : undefined);

/** Validiert `parallelJeBetrieb` inline (`1..6`, Default `2`; ohne Import aus `gateway/limits.mjs` wegen Import-Allowlist). */
function parallelJeBetriebValidieren(wert) {
  if (wert === undefined) return PARALLEL_JE_BETRIEB_STANDARD;
  if (typeof wert !== "number" || !Number.isSafeInteger(wert)
    || wert < PARALLEL_JE_BETRIEB_MIN || wert > PARALLEL_JE_BETRIEB_MAX) {
    return null;
  }
  return wert;
}

/** Signatur der relevanten Konfigurationswerte (nur für Cache-Invalidierung im Speicher, nie geloggt/ausgegeben). */
function envSignatur(env, parallelJeBetrieb = PARALLEL_JE_BETRIEB_STANDARD) {
  return JSON.stringify([
    eigen(env, GEMINI_ENV_NAMEN.liveSchalter) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.schluessel) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.endpunkt) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.basisUrl) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.projekt) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.region) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.avvDatum) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.eurJeUsd) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.globalFreigabe) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.profil) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.entwicklungsReserveEuro) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.projektObergrenzeEuro) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.fensterBudgetEuro) ?? "",
    eigen(env, SCHLUESSEL_NAMEN.alias) ?? "",
    eigen(env, SCHLUESSEL_NAMEN.mac) ?? "",
    eigen(env, SCHLUESSEL_NAMEN.macVorher) ?? "",
    eigen(env, NOTSCHALTER_ENV_NAME) ?? "",
    eigen(env, "CENTRIC_DATEN") ?? "",
    eigen(env, "CENTRIC_ABLAGE") ?? "",
    parallelJeBetrieb,
  ]);
}

function globalNotschalterGesperrt(env) {
  const roh = String(eigen(env, NOTSCHALTER_ENV_NAME) ?? "").trim();
  if (roh === "" || roh === "false") return false;
  const liste = roh.split(/[\s,]+/).filter(Boolean);
  return !liste.length || !liste.every((e) => /^[^/=]+\/[^/=]+$/.test(e));
}

function schluesselbundAusEnvSicher(env) {
  try {
    return erzeugeSchluesselbund({ env });
  } catch {
    return null;
  }
}

/**
 * Diagnostiziert fehlende oder ungültige Alias-/MAC-Schlüssel (Q-6), strikt ohne
 * Geheimniswerte, Längen oder Präfixe. Verändert bestehende `null`-Rückgaben und
 * `geminiGatePruefen()` nicht.
 * @param {Record<string, string | undefined>} [env]
 * @returns {Readonly<{ ok: boolean, grund: null | "SCHLUESSELBUND_FEHLT" | "SCHLUESSELBUND_UNGUELTIG", fehlend: readonly string[] }>}
 */
export function kiSchluesselDiagnose(env = process.env) {
  const quelle = env && typeof env === "object" ? env : {};
  const fehlend = [];
  const aliasWert = eigen(quelle, SCHLUESSEL_NAMEN.alias);
  const macWert = eigen(quelle, SCHLUESSEL_NAMEN.mac);
  if (aliasWert === undefined || aliasWert === "") fehlend.push("ALIAS_SCHLUESSEL_FEHLT");
  if (macWert === undefined || macWert === "") fehlend.push("MAC_SCHLUESSEL_FEHLT");
  if (schluesselbundAusEnvSicher(quelle)) {
    return Object.freeze({ ok: true, grund: null, fehlend: Object.freeze([]) });
  }
  if (fehlend.length > 0) {
    return Object.freeze({ ok: false, grund: "SCHLUESSELBUND_FEHLT", fehlend: Object.freeze(fehlend) });
  }
  return Object.freeze({ ok: false, grund: "SCHLUESSELBUND_UNGUELTIG", fehlend: Object.freeze([]) });
}

/** @type {{ sig: string, produkt: any, zaehler: any, verbrauch: any, kiLaufStore: any, praxistestSnapshotSpeicher: AsyncLocalStorage<any>, kontext: Map<string, { tarif: string|null, zusatzpakete: number, aktiv: boolean, mandantId: string, preisversion: string|null, vertragId: string|null, kategorie: string, refs: number }> } | null} */
let prozessCache = null;
/** @type {{ sig: string, versprechen: Promise<any> } | null} */
let prozessLaden = null;
/** @type {WeakMap<object, { mandantId: string, istHilfe: boolean }>} */
const aufrufKontext = new WeakMap();
/** @type {AsyncLocalStorage<{ betriebKey: string, tarif: string|null, zusatzpakete: number }>} */
const tarifKontextSpeicher = new AsyncLocalStorage();
/** @type {AsyncLocalStorage<{ sicht: any, heute: string, imTarif: boolean, parameter?: any, planvorschlag?: { bericht: any, varianten?: any[] }, ausfaelle?: Array<{ datum: string, dienst: string | number }>, ausschluss?: Array<{ datum: string, personId: string | number }> }>} */
const aufrufFaktenSpeicher = new AsyncLocalStorage();

/**
 * Erzeugt die synchrone Laufzeit-Praxistest-Steuerung für `Limits` und
 * `gemini-laufzeit` aus dem pro-Aufruf geladenen Store-Snapshot (`AsyncLocalStorage`).
 * Strikt fail-closed: löst `betriebKey` (`${raum}|${idx}`) nur über den aktiven
 * `kontext`-Eintrag auf `mandantId` + `kategorie === "test"` auf; ohne gültigen
 * aktiven Snapshot, bei Widersprüchen, `kategorie === "kunde"`, Hard-Stop oder
 * abgelaufener TTL gilt immer `false` (reguläre Grenzen).
 * @param {{
 *   kontext: Map<string, { mandantId: string, kategorie: string, aktiv: boolean }>,
 *   snapshotSpeicher: AsyncLocalStorage<{ konfig: any, status: any, betriebKey: string, mandantId: string, kategorie: string } | null>,
 * }} opt
 */
export function erzeugeLaufzeitPraxistestSteuerung({ kontext, snapshotSpeicher }) {
  const aufloesen = (kennung, snap) => {
    if (!snap || typeof kennung !== "string") return null;
    const k = kennung.trim();
    if (!k) return null;
    if (snap.betriebKey && k === snap.betriebKey) {
      const eintrag = kontext.get(k);
      if (!eintrag || eintrag.aktiv !== true || eintrag.mandantId !== snap.mandantId) return null;
      if (eintrag.kategorie !== snap.kategorie || eintrag.kategorie !== "test") return null;
      return { mandantId: eintrag.mandantId, betriebMeta: { kategorie: eintrag.kategorie } };
    }
    if (k === snap.mandantId && PRAXISTEST_MANDANT_PRAEFIX_RE.test(k)) {
      if (snap.kategorie !== "test") return null;
      if (snap.betriebKey) {
        const eintrag = kontext.get(snap.betriebKey);
        if (!eintrag || eintrag.aktiv !== true || eintrag.mandantId !== k || eintrag.kategorie !== "test") {
          return null;
        }
      }
      for (const e of kontext.values()) {
        if (e && e.mandantId === k && e.kategorie !== "test") return null;
      }
      return { mandantId: k, betriebMeta: { kategorie: "test" } };
    }
    return null;
  };

  return Object.freeze({
    istTestMandant(kennung, t) {
      const snap = snapshotSpeicher.getStore();
      if (!snap || !snap.konfig || !snap.status || snap.status.erhoehteGrenzenWirksam !== true) return false;
      const auf = aufloesen(kennung, snap);
      if (!auf) return false;
      return istPraxistestMandant(auf.mandantId, auf.betriebMeta, snap.konfig, { jetzt: t }) === true;
    },
    pruefeUndGrenzen(kennung, kostenMaxMikro, t) {
      const snap = snapshotSpeicher.getStore();
      if (!snap || !snap.konfig || !snap.status || snap.status.erhoehteGrenzenWirksam !== true) {
        return { ok: false, grund: "praxistest_nicht_aktiv" };
      }
      const auf = aufloesen(kennung, snap);
      if (!auf) return { ok: false, grund: "mandant_nicht_freigegeben" };
      const pr = pruefePraxistestAufruf(snap.konfig, {
        mandantId: auf.mandantId,
        betriebMeta: auf.betriebMeta,
        phase: snap.konfig.aktivePhase,
        kostenMaxMikro,
        statusStand: snap.status,
        jetzt: t,
      });
      if (!pr.erlaubt) {
        return { ok: false, grund: pr.grund || "praxistest_hard_stop" };
      }
      return {
        ok: true,
        tagesKostenMikro: snap.konfig.tagesGrenzeMikro,
        monatsKostenMikro: Math.min(snap.konfig.gesamtBudgetMikro, snap.konfig.projektObergrenzeMikro),
      };
    },
  });
}

export async function ladePraxistestSnapshot(store, { mandantId, kategorie, betriebKey, jetztMs }) {
  if (kategorie !== "test" || typeof mandantId !== "string" || !PRAXISTEST_MANDANT_PRAEFIX_RE.test(mandantId)) {
    return null;
  }
  if (!store || typeof store.get !== "function") return null;
  let roh;
  try {
    roh = await store.get(PRAXISTEST_SCHLUESSEL, { type: "json" });
  } catch {
    return null;
  }
  if (roh === null || roh === undefined) return null;
  const geprueft = validierePraxistestKonfig(roh, { jetzt: jetztMs });
  if (!geprueft.ok) return null;
  const konfig = geprueft.konfig;
  if (konfig.status !== "aktiv") return null;
  const gueltigBisMs = Date.parse(konfig.gueltigBisIso);
  if (!Number.isFinite(gueltigBisMs) || jetztMs >= gueltigBisMs) return null;
  if (!konfig.erlaubteTestMandanten.includes(mandantId)) return null;
  if (typeof store.list !== "function") return null;

  let guthaben = null;
  try {
    guthaben = await ladeGuthabenStatus(store, { jetzt: () => jetztMs });
  } catch {
    return null;
  }
  if (guthaben && guthaben.status === "fehler") return null;

  const gesehen = new Set();
  const ereignisse = [];
  let blobs = [];
  try {
    const res = await store.list({ prefix: "ki:kosten:ev:" });
    blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
  } catch {
    return null;
  }
  for (const b of blobs) {
    if (!b || typeof b.key !== "string") continue;
    let rohEv;
    try {
      rohEv = await store.get(b.key, { type: "json" });
    } catch {
      return null;
    }
    const evGeprueft = aufrufEreignisPruefen(rohEv);
    if (!evGeprueft.ok) return null;
    const ev = evGeprueft.ereignis;
    if (gesehen.has(ev.aufrufId)) continue;
    gesehen.add(ev.aufrufId);
    ereignisse.push(ev);
  }

  const status = berechnePraxistestStatus(konfig, {
    ereignisse,
    guthaben,
    jetzt: jetztMs,
  });
  if (!status || status.erhoehteGrenzenWirksam !== true) return null;
  if (istPraxistestMandant(mandantId, { kategorie }, konfig, { jetzt: jetztMs }) !== true) return null;
  return { konfig, status, betriebKey, mandantId, kategorie };
}

function mandantTarifErmitteln(mandant, heute) {
  if (!mandant || typeof mandant !== "object"
    || mandant.demo === true || mandant.nurSicherung === true
    || mandant.intelligence === true || mandant.platzhalter === true) {
    return { tarif: null, zusatzpakete: 0 };
  }
  const monat = heute.slice(0, 7);
  const versionId = typeof mandant.preisversion === "string" && preisversionBekannt(mandant.preisversion)
    ? mandant.preisversion
    : aktivePreisversionId();
  const buchung = intelligenceImMonat(versionId, mandant, monat);
  const zusatzOk = Boolean(buchung && Number.isInteger(buchung.zusatzpakete) && buchung.zusatzpakete >= 0 && buchung.zusatzpakete <= MAX_ZUSATZPAKETE);
  const tarif = buchung && zusatzOk && TARIFE_ERLAUBT.has(buchung.tarif) ? buchung.tarif : null;
  const zusatzpakete = tarif ? buchung.zusatzpakete : 0;
  return { tarif, zusatzpakete };
}

function mitTarifKontext(sitzung, mandant, arbeit) {
  if (!sitzung || typeof sitzung !== "object" || typeof sitzung.bestand !== "string" || !sitzung.bestand
    || sitzung.demo === true || sitzung.nurSicherung === true || sitzung.intelligence === true || sitzung.platzhalter === true) {
    return tarifKontextSpeicher.run({ betriebKey: "", tarif: null, zusatzpakete: 0 }, arbeit);
  }
  if (typeof sitzung.mandantId === "string" && sitzung.mandantId
    && (!mandant || typeof mandant !== "object" || mandant.id !== sitzung.mandantId)) {
    return tarifKontextSpeicher.run({ betriebKey: "", tarif: null, zusatzpakete: 0 }, arbeit);
  }
  const bRoh = sitzung.betrieb;
  let idx = null;
  if (typeof bRoh === "number" && Number.isInteger(bRoh) && bRoh >= 0) idx = String(bRoh);
  else if (typeof bRoh === "string" && /^\d{1,6}$/.test(bRoh.trim())) idx = String(Number(bRoh.trim()));
  if (idx === null) return tarifKontextSpeicher.run({ betriebKey: "", tarif: null, zusatzpakete: 0 }, arbeit);
  const betriebKey = `${sitzung.bestand}|${idx}`;
  const { tarif, zusatzpakete } = mandantTarifErmitteln(mandant, betriebstag(new Date()));
  return tarifKontextSpeicher.run({ betriebKey, tarif, zusatzpakete }, arbeit);
}

const F3_TAG_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const F3_AUSSCHLUSS_MAX = 3000;
const F3_AUSSCHLUSS_FELDER = new Set(["kandidat.zulaessig", "kandidat.hinderung", "kandidat.spielraum", "ruhezeit.ist"]);

const istTag = (s) => typeof s === "string" && F3_TAG_ISO_RE.test(s)
  && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/**
 * Bindet den mandantengebundenen Fakten- und Gegenrechnungskontext (inkl. F3-`ausfaelle`/`ausschluss`, F14-`parameter` und F13-`planvorschlag`)
 * an den aktuellen asynchronen Gateway-Aufruf.
 * @template T
 * @param {{ sicht: any, heute: string, imTarif: boolean, parameter?: any, planvorschlag?: { bericht: any, varianten?: any[] }, ausfaelle?: Array<{ datum: string, dienst: string | number }>, ausschluss?: Array<{ datum: string, personId: string | number }> }} kontextWerte
 * @param {() => T} arbeit
 * @returns {T}
 */
export function mitAufrufFaktenKontext(kontextWerte, arbeit) {
  return aufrufFaktenSpeicher.run(kontextWerte, arbeit);
}

function f3AusfaelleFuerZeitraum(roh, zeitraum) {
  if (!Array.isArray(roh) || !zeitraum || !istTag(zeitraum.von) || !istTag(zeitraum.bis) || zeitraum.von > zeitraum.bis) return [];
  const gesehen = new Set();
  const aus = [];
  for (const eintrag of roh) {
    if (!eintrag || typeof eintrag !== "object") continue;
    if (!istTag(eintrag.datum) || eintrag.datum < zeitraum.von || eintrag.datum > zeitraum.bis) continue;
    if (typeof eintrag.dienst === "number") {
      if (!Number.isFinite(eintrag.dienst)) continue;
    } else if (typeof eintrag.dienst !== "string") {
      continue;
    }
    const dienst = String(eintrag.dienst);
    if (!dienst) continue;
    const key = `${eintrag.datum}|${dienst}`;
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    aus.push({ datum: eintrag.datum, dienst });
    if (aus.length >= 5) break;
  }
  return aus;
}

/**
 * RB-5 & Mehrfachausfall: Liest die (datum, personId)-Ausschlüsse für F3-Kandidatenfakten.
 * Rückgabe `null` bei ungültigem/überlaufendem Ausschluss (fail closed: keine F3-Ersatzkandidaten).
 */
function f3AusschlussFuerZeitraum(roh, zeitraum) {
  if (roh === undefined || roh === null) return new Set();
  if (!Array.isArray(roh) || roh.length > F3_AUSSCHLUSS_MAX) return null;
  if (!zeitraum || !istTag(zeitraum.von) || !istTag(zeitraum.bis) || zeitraum.von > zeitraum.bis) return null;
  const menge = new Set();
  for (const eintrag of roh) {
    if (!eintrag || typeof eintrag !== "object" || !istTag(eintrag.datum)) return null;
    if (typeof eintrag.personId === "number") {
      if (!Number.isFinite(eintrag.personId)) return null;
    } else if (typeof eintrag.personId !== "string" || !eintrag.personId) {
      return null;
    }
    if (eintrag.datum < zeitraum.von || eintrag.datum > zeitraum.bis) continue;
    menge.add(`${eintrag.datum}|${String(eintrag.personId)}`);
  }
  return menge;
}

export function erzeugeProzessFaktenUndGegenrechnung() {
  const heuteAktiv = () => aufrufFaktenSpeicher.getStore()?.heute ?? betriebstag(new Date());
  const kernQuelle = faktenquelleErzeugen({ heute: heuteAktiv, vergleich: vergleichImLauf });
  const leitstandQuelle = leitstandFaktenquelle(heuteAktiv);
  const schichtmodellQuelle = schichtmodellFaktenquelle(heuteAktiv);
  const gutachtenQuelle = gutachtenFaktenquelle(heuteAktiv);
  const planvorschlagQuelle = planvorschlagFaktenquelle(() => aufrufFaktenSpeicher.getStore()?.planvorschlag ?? null);
  const faktenquelle = (a) => {
    if (a.funktion === "F3") {
      const store = aufrufFaktenSpeicher.getStore();
      const ausfaelle = f3AusfaelleFuerZeitraum(store?.ausfaelle, a.zeitraum);
      if (!ausfaelle.length) return kernQuelle(a);
      const ausschluss = f3AusschlussFuerZeitraum(store?.ausschluss, a.zeitraum);
      if (ausschluss === null) return kernQuelle(a);
      const rohFakten = faktenquelleErzeugen({ heute: heuteAktiv, vergleich: vergleichImLauf, ausfaelle })(a);
      if (!ausschluss.size) return rohFakten;
      /* RB-5 & Mehrfachausfall: ausgeschlossene Personen dürfen am selben Tag weder als Kandidat noch als Near-Miss ins LLM-Paket. */
      return rohFakten.filter((f) => !(f.person !== undefined && f.datum !== undefined
        && F3_AUSSCHLUSS_FELDER.has(f.feld) && ausschluss.has(`${f.datum}|${String(f.person)}`)));
    }
    if (a.funktion === "F4" || a.funktion === "F11" || a.funktion === "F12") return leitstandQuelle(a);
    if (a.funktion === "F8") return schichtmodellQuelle(a);
    if (a.funktion === "F10" || a.funktion === "F14") {
      const ctx = aufrufFaktenSpeicher.getStore();
      return personalansatzFaktenquelle(heuteAktiv, {
        imTarif: ctx?.imTarif === true,
        ...(ctx?.parameter !== undefined ? { parameter: ctx.parameter } : {}),
      })(a);
    }
    if (a.funktion === "F17") {
      return [...kernQuelle(a), ...regelKonflikteFakten(a.sicht, a.zeitraum)];
    }
    if (a.funktion === "F18") {
      return [...kernQuelle(a), ...gutachtenQuelle(a)];
    }
    if (a.funktion === "F13") {
      const pv = planvorschlagQuelle(a);
      return pv.length ? [...kernQuelle(a), ...pv] : kernQuelle(a);
    }
    return kernQuelle(a);
  };
  const gegenrechnung = rechenkernGegenrechnungErzeugen({
    sichtFuer: () => aufrufFaktenSpeicher.getStore()?.sicht ?? null,
    heute: heuteAktiv,
    vergleich: vergleichImLauf,
    ausfaelle: (x) => {
      if (!(x && x.paket && x.paket.funktion === "F3")) return [];
      const store = aufrufFaktenSpeicher.getStore();
      if (f3AusschlussFuerZeitraum(store?.ausschluss, x.paket.zeitraum) === null) return [];
      return f3AusfaelleFuerZeitraum(store?.ausfaelle, x.paket.zeitraum);
    },
    personalansatz: () => {
      const ctx = aufrufFaktenSpeicher.getStore();
      return {
        imTarif: ctx?.imTarif === true,
        ...(ctx?.parameter !== undefined ? { parameter: ctx.parameter } : {}),
      };
    },
    planvorschlag: () => aufrufFaktenSpeicher.getStore()?.planvorschlag ?? null,
  });
  return { faktenquelle, gegenrechnung };
}

async function ladeProduktFuerProzess(env, optionen = undefined) {
  if (optionen !== undefined && (!optionen || typeof optionen !== "object" || Array.isArray(optionen))) return null;
  const parallelJeBetrieb = parallelJeBetriebValidieren(optionen ? optionen.parallelJeBetrieb : undefined);
  if (parallelJeBetrieb === null) return null;
  const sig = envSignatur(env, parallelJeBetrieb);
  if (prozessCache && prozessCache.sig === sig) return prozessCache;
  if (prozessLaden && prozessLaden.sig === sig) return prozessLaden.versprechen;
  if (prozessCache && prozessCache.sig !== sig) prozessCache = null;

  const versprechen = (async () => {
    const bund = schluesselbundAusEnvSicher(env);
    if (!bund) return null;
    const kiLaufStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
    const zaehler = erzeugeZaehlerSpeicher({
      store: kiLaufStore,
      unterSperre: unterRaumsperre,
    });
    let verbrauch = null;
    try {
      verbrauch = erzeugeVerbrauchSpeicher({
        store: kiLaufStore,
        unterSperre: unterRaumsperre,
      });
    } catch {
      verbrauch = null;
    }
    const startStand = await zaehler.laden();
    const kontext = new Map();
    const praxistestSnapshotSpeicher = new AsyncLocalStorage();
    const praxistestSteuerung = erzeugeLaufzeitPraxistestSteuerung({
      kontext,
      snapshotSpeicher: praxistestSnapshotSpeicher,
    });
    const audit = erzeugeAudit({
      senke: (ereignis) => {
        void protokoll("ki", "system", "hilfe-gateway", JSON.stringify(ereignis)).catch(() => {});
      },
    });

    const { faktenquelle, gegenrechnung } = erzeugeProzessFaktenUndGegenrechnung();
    let klarnamenGate;
    try {
      const loeschkontrolle = erzeugeKiLoeschkontrolle({
        store: kiLaufStore,
        unterSperre: unterRaumsperre,
      });
      klarnamenGate = erzeugeKlarnamenGateAdapter(loeschkontrolle);
    } catch {
      klarnamenGate = () => ({ erlaubt: false, grund: "loeschkontrolle_nicht_verfuegbar" });
    }
    const produkt = erzeugeProduktivesGeminiGateway({
      env,
      schluesselbund: bund,
      audit,
      klarnamenGate,
      funktionenFreigegeben: BE02_FUNKTIONS_CODES,
      faktenquelle,
      gegenrechnung,
      praxistestSteuerung,
      parallelJeBetrieb,
      ladeBestand: async (raum) => {
        const gelesen = await bestandLesen(getStore({ name: "centric", consistency: "strong" }), raum);
        return gelesen && gelesen.bestand ? gelesen.bestand : null;
      },
      tarifFuer: (betriebKey) => {
        const eintrag = kontext.get(betriebKey);
        if (eintrag) return eintrag.tarif;
        const tk = tarifKontextSpeicher.getStore();
        return tk && tk.betriebKey === betriebKey ? tk.tarif : null;
      },
      zusatzpaketeFuer: (betriebKey) => {
        const eintrag = kontext.get(betriebKey);
        if (eintrag) return eintrag.zusatzpakete;
        const tk = tarifKontextSpeicher.getStore();
        return tk && tk.betriebKey === betriebKey ? tk.zusatzpakete : 0;
      },
      mandantIdFuer: (sitzung) => {
        const ak = sitzung && typeof sitzung === "object" ? aufrufKontext.get(sitzung) : null;
        if (ak) return ak.mandantId;
        const k = sitzung && typeof sitzung.bestand === "string"
          ? kontext.get(`${sitzung.bestand}|${String(sitzung.betrieb ?? "")}`)
          : null;
        return k ? k.mandantId : (sitzung && typeof sitzung.mandantId === "string" ? sitzung.mandantId : "");
      },
      betriebAktiv: (sitzung) => {
        if (!sitzung || typeof sitzung.bestand !== "string") return false;
        const ak = aufrufKontext.get(sitzung);
        if (!ak) return false;
        if (ak.istHilfe && eigen(process.env, HILFE_ENV_NAME) !== "an") return false;
        if (globalNotschalterGesperrt(process.env)) return false;
        if (kiNotschalterGreift(sitzung.bestand, ak.mandantId)) return false;
        const eintrag = kontext.get(`${sitzung.bestand}|${String(sitzung.betrieb ?? "")}`);
        return Boolean(eintrag && eintrag.aktiv && eintrag.mandantId === ak.mandantId);
      },
      schalter: {
        prozess: () => modusAusUmgebung(process.env),
        laufzeit: () => (!globalNotschalterGesperrt(process.env) ? "an" : "aus"),
      },
      senke: zaehler.senke,
      ...(verbrauch ? {
        aufrufProtokollSenke: (ereignis) => verbrauch.erfassen(ereignis).catch((err) => {
          const fehlerName = err && typeof err === "object" && typeof err.name === "string"
            ? err.name.slice(0, 64)
            : "Error";
          const fehlerCode = err && typeof err === "object" && typeof err.code === "string"
            ? err.code.slice(0, 64)
            : null;
          void protokoll("ki", "system", "verbrauch_erfassen_fehler", JSON.stringify({
            ereignis: "verbrauch_erfassen_fehler",
            fehlerName,
            ...(fehlerCode ? { fehlerCode } : {}),
          })).catch(() => {});
        }),
        aufrufMetaKontext: (sitzung) => {
          const ak = sitzung && typeof sitzung === "object" ? aufrufKontext.get(sitzung) : null;
          const betriebKey = sitzung && typeof sitzung.bestand === "string"
            ? `${sitzung.bestand}|${String(sitzung.betrieb ?? "")}`
            : "";
          const k = betriebKey ? kontext.get(betriebKey) : null;
          const kat = k && k.kategorie ? k.kategorie : "kunde";
          const mandantId = ak ? ak.mandantId : (k ? k.mandantId : null);
          const snap = praxistestSnapshotSpeicher.getStore();
          const ptAktiv = Boolean(
            kat === "test"
            && snap
            && snap.konfig
            && snap.status
            && snap.status.erhoehteGrenzenWirksam === true
            && snap.betriebKey === betriebKey
            && snap.mandantId === mandantId
            && snap.kategorie === "test"
            && typeof snap.konfig.laufId === "string"
            && typeof snap.konfig.aktivePhase === "string",
          );
          return {
            mandantId,
            vertragId: k ? (k.vertragId ?? null) : null,
            preisversion: k ? (k.preisversion ?? null) : null,
            tarifId: k ? (k.tarif ?? null) : null,
            zusatzpaketeAnzahl: k ? (k.zusatzpakete ?? 0) : 0,
            kategorie: kat,
            ...(ptAktiv ? {
              praxistestLaufId: snap.konfig.laufId,
              praxistestPhase: snap.konfig.aktivePhase,
            } : {}),
          };
        },
      } : {}),
      startStand,
    });

    if (!produkt) return null;
    const neu = { sig, produkt, zaehler, verbrauch, kiLaufStore, praxistestSnapshotSpeicher, kontext };
    if (envSignatur(process.env, parallelJeBetrieb) === sig) prozessCache = neu;
    return neu;
  })();

  prozessLaden = { sig, versprechen };
  try {
    return await versprechen;
  } finally {
    if (prozessLaden && prozessLaden.versprechen === versprechen) prozessLaden = null;
  }
}

async function mitMandantenKontext(sitzung, funktion, arbeit, zusatz = {}) {
  if (!geminiGatePruefen(process.env).offen) {
    prozessCache = null;
    prozessLaden = null;
    throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
  }
  if (modusAusUmgebung(process.env) !== "an" || globalNotschalterGesperrt(process.env)) {
    throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
  }
  if (funktion === "F9" && eigen(process.env, HILFE_ENV_NAME) !== "an") {
    throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
  }
  if (!sitzung || typeof sitzung !== "object" || typeof sitzung.bestand !== "string" || typeof sitzung.rolle !== "string") {
    throw new GatewayFehler("KI_EINGABE", "Sitzung ungültig.");
  }
  if (sitzung.demo === true || sitzung.nurSicherung === true || sitzung.intelligence === true || sitzung.platzhalter === true) {
    throw new GatewayFehler("KI_PAUSIERT", "Betrieb nicht verfügbar.");
  }
  const gelesen = await bestandLesen(getStore({ name: "centric", consistency: "strong" }), sitzung.bestand);
  const bestand = gelesen && gelesen.bestand;
  const idx = betriebIndexAusSitzung(sitzung, bestand);
  if (idx === null) throw new GatewayFehler("KI_PAUSIERT", "Betrieb nicht verfügbar.");
  const mandant = bestand.mandanten[idx];
  if (!mandant || typeof mandant !== "object") throw new GatewayFehler("KI_PAUSIERT", "Betrieb nicht verfügbar.");
  if (typeof sitzung.mandantId === "string" && sitzung.mandantId && mandant.id !== sitzung.mandantId) {
    throw new GatewayFehler("KI_PAUSIERT", "Betrieb stimmt nicht überein.");
  }
  if (kiNotschalterGreift(sitzung.bestand, mandant.id)) {
    throw new GatewayFehler("KI_AUS", "Intelligence ist für diesen Betrieb ausgeschaltet.");
  }
  const aktiv = intelligenceErlaubt(mandant, funktion, sitzung.rolle, { prozess: modusAusUmgebung(process.env) });
  if (!aktiv) throw new GatewayFehler("KI_PAUSIERT", "Intelligence ist für diesen Betrieb nicht freigegeben.");

  const heute = betriebstag(new Date());
  const { tarif, zusatzpakete } = mandantTarifErmitteln(mandant, heute);

  const eintrag = await ladeProduktFuerProzess(
    process.env,
    zusatz && zusatz.parallelJeBetrieb !== undefined ? { parallelJeBetrieb: zusatz.parallelJeBetrieb } : undefined,
  );
  if (!eintrag) throw new GatewayFehler("KI_AUS", "Intelligence ist nicht verfügbar.");

  const sichtBestand = bestandFuerRolle(bestand, { ...sitzung, betrieb: idx });
  const sicht = sichtBestand && Array.isArray(sichtBestand.mandanten) ? sichtBestand.mandanten[0] : null;
  const imTarif = f8ImTarif(mandant, heute);
  const mandantId = String(mandant.id || "");
  const betriebKey = `${sitzung.bestand}|${idx}`;
  const sitzungLokal = {
    ...sitzung,
    betrieb: idx,
    ...(typeof sitzung.person === "number" ? { person: String(sitzung.person) } : {}),
  };
  const vorher = eintrag.kontext.get(betriebKey);
  aufrufKontext.set(sitzungLokal, { mandantId, istHilfe: funktion === "F9" });
  const preisversion = typeof mandant.preisversion === "string" && preisversionBekannt(mandant.preisversion)
    ? mandant.preisversion
    : aktivePreisversionId();
  const vertragId = typeof mandant.vertragId === "string" && mandant.vertragId ? mandant.vertragId : null;
  const kategorie = ermittleKategorie(mandant);
  eintrag.kontext.set(betriebKey, {
    tarif,
    zusatzpakete,
    aktiv: true,
    mandantId,
    preisversion,
    vertragId,
    kategorie,
    refs: vorher ? vorher.refs + 1 : 1,
  });
  const ausfaelle = funktion === "F3" && zusatz && typeof zusatz === "object" ? zusatz.ausfaelle : undefined;
  const ausschluss = funktion === "F3" && zusatz && typeof zusatz === "object" ? zusatz.ausschluss : undefined;
  const parameter = funktion === "F14" && zusatz && typeof zusatz === "object" ? zusatz.parameter : undefined;
  const planvorschlag = funktion === "F13" && zusatz && typeof zusatz === "object" ? zusatz.planvorschlag : undefined;
  try {
    const praxistestSnapshot = await ladePraxistestSnapshot(eintrag.kiLaufStore, {
      mandantId,
      kategorie,
      betriebKey,
      jetztMs: Date.now(),
    });
    return await eintrag.praxistestSnapshotSpeicher.run(
      praxistestSnapshot,
      () => mitAufrufFaktenKontext(
        { sicht, heute, imTarif, ausfaelle, ausschluss, parameter, planvorschlag },
        () => arbeit(eintrag, sitzungLokal),
      ),
    );
  } finally {
    aufrufKontext.delete(sitzungLokal);
    const aktuell = eintrag.kontext.get(betriebKey);
    if (aktuell) {
      aktuell.refs -= 1;
      if (aktuell.refs <= 0) eintrag.kontext.delete(betriebKey);
    }
  }
}

function laufendesHilfeGateway() {
  const env = process.env;
  if (!geminiGatePruefen(env).offen) {
    prozessCache = null;
    prozessLaden = null;
    return null;
  }
  if (modusAusUmgebung(env) !== "an" || eigen(env, HILFE_ENV_NAME) !== "an") return null;
  if (globalNotschalterGesperrt(env)) return null;
  if (!schluesselbundAusEnvSicher(env)) return null;

  return Object.freeze({
    async ausfuehren(sitzung, anfrage) {
      return mitMandantenKontext(sitzung, "F9", (eintrag, sitzungLokal) =>
        eintrag.produkt.hilfeGateway().ausfuehren(sitzungLokal, anfrage),
      );
    },
  });
}

/**
 * Liefert den produktiven, fail-closed 19-Funktions-Dispatcher (BE-02) über den
 * gemeinsamen Prozess-Cache (`ladeProduktFuerProzess`, inkl. echtem Store,
 * Raumsperre, Audit, Zählerspeicher, Mandanten-Schaltern und §-2-Budget-Deckeln) —
 * oder strikt `null`, solange Gate, Schlüsselbund oder Prozess-/Notschalter
 * geschlossen sind (0 Netzaufrufe, keine Attrappe).
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {{ parallelJeBetrieb?: number }} [optionen]
 * @returns {{ status: () => any, ausfuehren: (eingabe: any) => Promise<any>, hilfeGateway: () => any } | null}
 */
export function laufenderKiDispatcher(env = process.env, optionen = undefined) {
  const hatOptionen = optionen !== undefined;
  if (hatOptionen && (!optionen || typeof optionen !== "object" || Array.isArray(optionen))) return null;
  const parallelJeBetrieb = parallelJeBetriebValidieren(hatOptionen ? optionen.parallelJeBetrieb : undefined);
  if (parallelJeBetrieb === null) return null;
  const istProzessEnv = env === process.env;
  if (!geminiGatePruefen(env).offen) {
    if (istProzessEnv) {
      prozessCache = null;
      prozessLaden = null;
    }
    return null;
  }
  if (modusAusUmgebung(env) !== "an") return null;
  if (globalNotschalterGesperrt(env)) return null;
  if (!schluesselbundAusEnvSicher(env)) return null;

  function status() {
    const envAktuell = istProzessEnv ? process.env : env;
    const gate = geminiGatePruefen(envAktuell);
    const schluesselDiag = kiSchluesselDiagnose(envAktuell);
    const bundOk = schluesselDiag.ok;
    if (!gate.offen || !bundOk) {
      if (istProzessEnv) {
        prozessCache = null;
        prozessLaden = null;
      }
    }
    const paritaet = geminiKatalogParitaetPruefen();
    const schalterAn = modusAusUmgebung(envAktuell) === "an" && !globalNotschalterGesperrt(envAktuell);
    return Object.freeze({
      bereit: Boolean(gate.offen && schalterAn && bundOk && paritaet.ok),
      fehlend: gate.fehlend,
      schluesselStatus: gate.status.schluesselStatus,
      schluesselbundOk: schluesselDiag.ok,
      schluesselbundGrund: schluesselDiag.grund,
      schluesselbundFehlend: schluesselDiag.fehlend,
      parallelJeBetrieb,
      authentifiziert: gate.status.authentifiziert,
      authentifizierungStatus: gate.status.authentifizierungStatus,
      anbieter: gate.status.anbieter,
      protokoll: gate.status.protokoll,
      region: gate.status.region,
      euDatenresidenz: gate.status.euDatenresidenz,
      paritaetOk: paritaet.ok,
    });
  }

  function hilfeGatewayFuerDispatcher() {
    return laufendesHilfeGateway();
  }

  async function ausfuehren(eingabe) {
    const funktion = eingabe && typeof eingabe.funktion === "string" ? eingabe.funktion.trim() : "";
    const rueckfall = eingabe && typeof eingabe.deterministischerRueckfall === "function"
      ? eingabe.deterministischerRueckfall
      : null;

    if (!funktion || !Object.hasOwn(STARTSTUFE, funktion)) {
      return Object.freeze({
        ok: false,
        modus: "abgelehnt",
        code: "FUNKTION_NICHT_IM_BE02_KATALOG",
        ergebnis: null,
      });
    }

    if (eingabe.anfrage !== undefined && (!eingabe.anfrage || typeof eingabe.anfrage !== "object" || Array.isArray(eingabe.anfrage))) {
      return Object.freeze({
        ok: false,
        modus: "abgelehnt",
        code: "ANFRAGE_UNGUELTIG",
        ergebnis: null,
      });
    }

    const envAktuell = istProzessEnv ? process.env : env;
    const gate = geminiGatePruefen(envAktuell);
    if (!gate.offen) {
      if (istProzessEnv) {
        prozessCache = null;
        prozessLaden = null;
      }
      if (rueckfall) {
        const ergebnis = await rueckfall();
        return Object.freeze({
          ok: true,
          modus: "deterministisch_rueckfall",
          grund: "GATE_GESCHLOSSEN",
          fehlend: gate.fehlend,
          ergebnis,
        });
      }
      return Object.freeze({
        ok: false,
        modus: "gesperrt",
        grund: "GATE_GESCHLOSSEN",
        fehlend: gate.fehlend,
        ergebnis: null,
      });
    }

    try {
      const anfrage = eingabe && eingabe.anfrage && typeof eingabe.anfrage === "object" ? eingabe.anfrage : {};
      const ausfaelle = funktion === "F3" && eingabe && typeof eingabe === "object" ? eingabe.ausfaelle : undefined;
      const ausschluss = funktion === "F3" && eingabe && typeof eingabe === "object" ? eingabe.ausschluss : undefined;
      const parameter = funktion === "F14" && eingabe && typeof eingabe === "object" ? eingabe.parameter : undefined;
      const planvorschlag = funktion === "F13" && eingabe && typeof eingabe === "object" ? eingabe.planvorschlag : undefined;
      const ergebnis = await mitMandantenKontext(
        eingabe.sitzung,
        funktion,
        (eintrag, sitzungLokal) => {
          const ziel = funktion === "F9" ? eintrag.produkt.hilfeGateway() : eintrag.produkt.gateway;
          return ziel.ausfuehren(sitzungLokal, { ...anfrage, funktion });
        },
        { ausfaelle, ausschluss, parameter, planvorschlag, ...(hatOptionen && optionen.parallelJeBetrieb !== undefined ? { parallelJeBetrieb } : {}) },
      );
      return Object.freeze({
        ok: true,
        modus: "gemini_gateway",
        funktion,
        stufe: startstufe(funktion),
        ergebnis,
      });
    } catch (err) {
      const grund = err && typeof err === "object" && typeof err.code === "string" && err.code
        ? err.code
        : "GATEWAY_FEHLER";
      if (rueckfall) {
        const ergebnis = await rueckfall();
        return Object.freeze({
          ok: true,
          modus: "deterministisch_rueckfall",
          grund,
          ergebnis,
        });
      }
      return Object.freeze({
        ok: false,
        modus: "fehler",
        grund,
        ergebnis: null,
      });
    }
  }

  return Object.freeze({ status, ausfuehren, hilfeGateway: hilfeGatewayFuerDispatcher });
}

/**
 * Lädt ausschließlich die gemeinsam gecachte Budget-/Kosten-/Funktionsbasis
 * für den nächtlichen Batch-Lauf (F4/F11/F12) über `ladeProduktFuerProzess`.
 * Strikt fail-closed: liefert `null`, sobald Gate, Prozessmodus, Notschalter
 * oder Schlüsselbund geschlossen sind (0 Netz-/Store-Aufrufe).
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {Promise<{ limits: any, kostenMaxJeStufe: (stufe: number, grenzen?: any) => number, funktionenFreigegeben: readonly string[], mitTarifKontext: (sitzung: any, mandant: any, arbeit: () => any) => any } | null>}
 */
export async function ladeNachtlaufBatchBasis(env = process.env) {
  if (!geminiGatePruefen(env).offen) {
    if (env === process.env) {
      prozessCache = null;
      prozessLaden = null;
    }
    return null;
  }
  if (modusAusUmgebung(env) !== "an" || globalNotschalterGesperrt(env)) return null;
  if (!schluesselbundAusEnvSicher(env)) return null;
  let eintrag;
  try {
    eintrag = await ladeProduktFuerProzess(env);
  } catch {
    return null;
  }
  const produkt = eintrag && eintrag.produkt;
  if (!produkt || !produkt.limits || !produkt.kostenrechner
    || typeof produkt.kostenrechner.kostenMaxJeStufe !== "function") {
    return null;
  }
  return Object.freeze({
    limits: produkt.limits,
    kostenMaxJeStufe: (stufe, grenzen) => produkt.kostenrechner.kostenMaxJeStufe(stufe, grenzen),
    funktionenFreigegeben: BE02_FUNKTIONS_CODES,
    mitTarifKontext,
  });
}

/**
 * Liefert das produktive, fail-closed Gemini-Hilfe-Gateway (F9) — oder strikt `null`,
 * wenn das BE-02-Gate (inkl. EU-Datenresidenz), der Schlüsselbund oder die Schalter
 * geschlossen sind.
 *
 * Mit explizitem `optionen`-Objekt (z. B. Tests mit injiziertem `fetchFn`) wird die
 * echte Gateway-Instanz über `erzeugeProduktivesGeminiGateway` gebaut (bei geschlossenem
 * Gate ebenfalls strikt `null`, 0 Netzaufrufe).
 *
 * @param {any} [optionen]
 * @returns {{ ausfuehren: (sitzung: any, anfrage: any) => Promise<any> } | null}
 */
export function hilfeGateway(optionen) {
  if (optionen === undefined) return laufendesHilfeGateway();
  if (!optionen || typeof optionen !== "object" || Array.isArray(optionen)) return null;
  if (Object.hasOwn(optionen, "parallelJeBetrieb") && parallelJeBetriebValidieren(optionen.parallelJeBetrieb) === null) {
    return null;
  }
  if (optionen.env && typeof optionen.env === "object" && Object.hasOwn(optionen.env, HILFE_ENV_NAME)
    && optionen.env[HILFE_ENV_NAME] !== "an") {
    return null;
  }
  const produkt = erzeugeProduktivesGeminiGateway({
    ...optionen,
    funktionenFreigegeben: ["F9"],
  });
  return produkt ? produkt.hilfeGateway() : null;
}
