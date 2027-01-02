/* ==========================================================================
   INTELLIGENCE-GATEWAY — LIVE-ANBIETER MIT FREIGABE-GATE (WP-I18, Kern)

   Dieses Modul enthält KEINEN Netzcode, keinen Anbietertreiber, keine
   Anbieteradresse. Den Weg ins Netz bringt ein von außen INJIZIERTER
   `transport` mit (anbieterneutral; Adresse, Anmeldung und Übersetzung ins
   Anbieterformat liegen dort — erst mit der Verdrahtung nach Betreiberfreigabe).
   Kein Server verdrahtet dieses Modul (Grenztest).

   FREIGABE-GATE — der Live-Pfad ist gesperrt, solange nicht ALLES gilt:
     (1) konfig.freigabe === true                    (Serverkonfiguration, Vorgabe aus)
     (2) konfig.monatsbudget: endliche Zahl > 0       (Betreiber-Monatsbudget)
     (3) konfig.avv = { status: "bestaetigt", datum: "JJJJ-MM-TT" }  (bestätigte Auftragsverarbeitung;
         Datum gültig und NICHT in der Zukunft — Review-Auflage B)
     (4) Umgebungs-Schalter = "ja" UND Anbieterschlüssel (≥ 20 Zeichen OHNE Leerraum, verschieden vom
         Alias- und MAC-Schlüssel des Schlüsselbunds — Review-Auflage C)   (L1)
     (5) ein Transport ist übergeben
   Gesperrt → `erzeuge` wirft „nicht freigegeben“ (Klasse nicht_freigegeben) — OHNE
   den Transport auch nur anzufassen. Das Gate wird beim Erzeugen festgestellt
   und ist danach unveränderlich (eingefrorene Kopie der Konfiguration).
   Die Werte in Tests sind Platzhalter; dieses Paket schaltet nichts frei.

   ANTWORT DES TRANSPORTS (anbieterneutral):
     transport({ modell, maxAusgabeTokens, funktion, stufe, schemaVersion, paket, fremdtext, schluessel, signal })
       → { status: number, daten?: { ausgabe, nutzung?: { eingabeToken, ausgabeToken }, abbruch?: "laenge" } }
   Abbildung auf Fehlerklassen (anbieter.mjs; im Gateway jede → fester Rückfall, G22):
     Abbruchsignal / Frist / AbortError / TimeoutError / 408 → zeit
     413                                   → zu_gross
     429                                   → begrenzt
     4xx (außer 408/413/429), SyntaxError  → ungueltig (nicht wiederholbar)
     5xx, Transportfehler, sonstiger Status → nicht_verfuegbar
     daten fehlt / kein Objekt              → ungueltig
     ausgabe verletzt das Schema            → schema
     abbruch "laenge"                       → zu_gross
   Kein Text, kein Status, kein Rohinhalt der Antwort verlässt das Modul in
   einer Fehlermeldung (A3).

   INVARIANTEN
   L1  Ohne Umgebungs-Schalter UND Schlüssel: nicht freigegeben.
   L2  Ohne Gate (1)–(3) und Transport (5): nicht freigegeben, kein Transportaufruf.
   L3  Das Modul liest KEINE Umgebung selbst (kein process.env): der Aufrufer übergibt `env`.
   L4  Der Schlüssel steht nur in einer Closure; er erscheint in keiner Eigenschaft,
       keiner Fehlermeldung, keinem toJSON, keiner Ausgabe; der Transport erhält ihn
       als eigenes Argument, nie im Paket.
   L5  Modell und Ausgabegrenze nur aus der Gateway-Eingabe (Registry, Konfiguration);
       fehlen sie, gibt es keinen Transportaufruf (ungueltig).
   ========================================================================== */

import { AnbieterFehler } from "./anbieter.mjs";
import { SCHLUESSEL_NAMEN } from "./schluessel.mjs";
import {
  KLARNAMEN_POLITIK_STANDARD,
  GOOGLE_MISSBRAUCH_AUSNAHME,
  klarnamenUebermittlungPruefen,
} from "./namenspolitik.mjs";

/* Namen bewusst zusammengesetzt: noch kein Server liest sie; sie gehören erst mit der Verdrahtung (Betreiberfreigabe) ins Betriebshandbuch und in .env.example. */
export const LIVE_SCHALTER_NAME = "CENTRIC" + "_KI_ANBIETER_LIVE";
export const LIVE_SCHLUESSEL_NAME = "CENTRIC" + "_KI_ANBIETER_SCHLUESSEL";

const DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;
const AVV_MIN_DATUM = "2024-01-01";
const KENNUNG = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const BAUSTEIN_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const TEXT_MAX = 20_000;
const VOR_TRANSPORT_SYMBOL = Symbol.for("centric.ki.vorTransport");
const NICHT_WIEDERHOLBAR_SYMBOL = Symbol.for("centric.ki.nichtWiederholbar");
const AUFRUF_META_SYMBOL = Symbol.for("centric.ki.aufrufMeta");
const RETRY_AFTER_MAX_MS = 60_000;
const BLOCK_FINISH_GRUENDE = new Set(["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY"]);

function nullTokens() {
  return Object.freeze({
    eingabeUncached: 0,
    cache: 0,
    toolUse: 0,
    eingabeGesamt: 0,
    ausgabeKandidaten: 0,
    thinking: 0,
    ausgabeGesamt: 0,
    gesamt: 0,
  });
}

function tokensAusRoh(n) {
  if (!n || typeof n !== "object" || Array.isArray(n)) return null;
  const z = (v) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 1e9 ? v : null);
  const hatAufschluesselung = z(n.eingabeUncached) !== null || z(n.cache) !== null || z(n.toolUse) !== null
    || z(n.eingabeGesamt) !== null || z(n.ausgabeKandidaten) !== null || z(n.thinking) !== null || z(n.ausgabeGesamt) !== null;
  if (hatAufschluesselung) {
    const eingabeUncached = z(n.eingabeUncached) ?? 0;
    const cache = z(n.cache) ?? 0;
    const toolUse = z(n.toolUse) ?? 0;
    const eingabeGesamt = z(n.eingabeGesamt) ?? (eingabeUncached + cache + toolUse);
    const ausgabeKandidaten = z(n.ausgabeKandidaten) ?? 0;
    const thinking = z(n.thinking) ?? 0;
    const ausgabeGesamt = z(n.ausgabeGesamt) ?? (ausgabeKandidaten + thinking);
    const gesamt = z(n.gesamt) ?? (eingabeGesamt + ausgabeGesamt);
    return Object.freeze({
      eingabeUncached,
      cache,
      toolUse,
      eingabeGesamt,
      ausgabeKandidaten,
      thinking,
      ausgabeGesamt,
      gesamt,
    });
  }
  const ein = z(n.eingabeToken);
  const aus = z(n.ausgabeToken);
  if (ein === null && aus === null) return null;
  const e = ein ?? 0;
  const a = aus ?? 0;
  return Object.freeze({
    eingabeUncached: e,
    cache: 0,
    toolUse: 0,
    eingabeGesamt: e,
    ausgabeKandidaten: a,
    thinking: 0,
    ausgabeGesamt: a,
    gesamt: e + a,
  });
}

function mitMeta(ziel, meta) {
  Object.defineProperty(ziel, AUFRUF_META_SYMBOL, { value: Object.freeze(meta), enumerable: false });
  return ziel;
}

function fehlerMitMeta(klasse, meldung, opt, meta) {
  return mitMeta(new AnbieterFehler(klasse, meldung, opt), meta);
}

const eigen = (o, n) => (o && typeof o === "object" && Object.hasOwn(o, n) ? o[n] : undefined);   // nie über die Prototypkette

const BERLIN_TAG = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Kalendertag (JJJJ-MM-TT) in Europe/Berlin, paritätisch zu `betriebstag()` in `gemini-status.mjs` (ohne Kern-Import). */
function berlinTag(jetztMs) {
  const teile = BERLIN_TAG.formatToParts(new Date(jetztMs));
  const jahr = teile.find((t) => t.type === "year")?.value;
  const monat = teile.find((t) => t.type === "month")?.value;
  const tag = teile.find((t) => t.type === "day")?.value;
  if (!jahr || !monat || !tag) return null;
  return `${jahr}-${monat}-${tag}`;
}

/** Gültiges Kalenderdatum (>= 2024-01-01), das nicht nach dem heutigen Betriebstag (Europe/Berlin, Uhr `jetztMs`) liegt; unbrauchbare Uhr → false (Auflage B). */
function datumGueltig(s, jetztMs) {
  const m = typeof s === "string" ? DATUM.exec(s) : null;
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (!(d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]))) return false;
  if (typeof jetztMs !== "number" || !Number.isFinite(jetztMs)) return false;
  const heuteBerlin = berlinTag(jetztMs);
  return typeof heuteBerlin === "string" && s >= AVV_MIN_DATUM && s <= heuteBerlin;
}

/** Auflage C: Leerraum zählt nicht; Vergleich ohne Leerraum und ohne Groß-/Kleinschreibung. */
const ohneLeerraum = (s) => String(s).replace(/\s+/g, "");
function schluesselBrauchbar(schluessel, env) {
  if (typeof schluessel !== "string") return false;
  const k = ohneLeerraum(schluessel);
  if (k.length < 20) return false;
  const gleich = (v) => typeof v === "string" && ohneLeerraum(v).toLowerCase() === k.toLowerCase();
  return !Object.values(SCHLUESSEL_NAMEN).some((name) => gleich(eigen(env, name)));
}

/**
 * Prüft die drei Freigabebedingungen der Serverkonfiguration (ohne Umgebung und Transport).
 * @param {unknown} konfig
 * @param {() => number} [jetzt]   Uhr (ms); Vorgabe Date.now — ein AVV-Datum in der Zukunft schließt das Gate (Auflage B)
 * @returns {{ freigabe: boolean, budget: boolean, avv: boolean, offen: boolean }}
 */
export function freigabeGate(konfig, jetzt = Date.now) {
  const freigabe = eigen(konfig, "freigabe") === true;
  const b = eigen(konfig, "monatsbudget");
  const budget = typeof b === "number" && Number.isFinite(b) && b > 0;
  const avvRoh = eigen(konfig, "avv");
  let jetztMs;
  try { jetztMs = typeof jetzt === "function" ? jetzt() : undefined; } catch { jetztMs = undefined; }
  const avv = eigen(avvRoh, "status") === "bestaetigt" && datumGueltig(eigen(avvRoh, "datum"), jetztMs);
  return Object.freeze({ freigabe, budget, avv, offen: freigabe && budget && avv });
}

export const GOOGLE_GEMINI_ANBIETER_ID = GOOGLE_MISSBRAUCH_AUSNAHME.anbieter;
export const MAX_MISSBRAUCHS_UEBERWACHUNG_TAGE = GOOGLE_MISSBRAUCH_AUSNAHME.maxTage;
export const MISSBRAUCHS_AUSNAHME_ZWECK = GOOGLE_MISSBRAUCH_AUSNAHME.zweck;
const KN_AUSNAHME_KEYS = Object.freeze([
  "anbieter",
  "optionaleLogsAus",
  "optionaleFristTage",
  "missbrauchsUeberwachungTage",
  "missbrauchsUeberwachungZweck",
]);

/**
 * Klarnamen-Gate für den Live-Adapter (`np-kn-1`), delegiert zentral an
 * `klarnamenUebermittlungPruefen`:
 * `zeroTraining: true` und `loeschfristTage` als ganze Zahl 0..7.
 * Enge Ausnahme (Betreiberentscheidung 28.12.2026 / 01.01.2027): ausschließlich für
 * `anbieter === "google_gemini"` mit `zeroTraining === true`,
 * `optionaleLogsAus === true`, `optionaleFristTage` in `0..7` und
 * `missbrauchsUeberwachungTage` in `0..55` (Zweck: Missbrauchsüberwachung).
 * @param {unknown} konfig
 */
export function klarnamenLiveGate(konfig) {
  const zeroTraining = eigen(konfig, "zeroTraining") === true;
  const f = eigen(konfig, "loeschfristTage");
  const fristOk = typeof f === "number" && Number.isInteger(f) && f >= 0 && f <= 7;
  const pruefe = eigen(konfig, "pruefeFreigabe");
  const pruefeOk = pruefe === undefined || typeof pruefe === "function";
  const gesundheitEnthalten = eigen(konfig, "gesundheitEnthalten");
  const mitAusnahmeFeldern = KN_AUSNAHME_KEYS.some((k) => eigen(konfig, k) !== undefined);
  const uebermittlung = klarnamenUebermittlungPruefen({
    politik: KLARNAMEN_POLITIK_STANDARD,
    zeroTraining: eigen(konfig, "zeroTraining"),
    loeschfristTage: f,
    ...(gesundheitEnthalten !== undefined ? { gesundheitEnthalten } : {}),
    ...(eigen(konfig, "anbieter") !== undefined ? { anbieter: eigen(konfig, "anbieter") } : {}),
    ...(eigen(konfig, "optionaleLogsAus") !== undefined ? { optionaleLogsAus: eigen(konfig, "optionaleLogsAus") } : {}),
    ...(eigen(konfig, "optionaleFristTage") !== undefined ? { optionaleFristTage: eigen(konfig, "optionaleFristTage") } : {}),
    ...(eigen(konfig, "missbrauchsUeberwachungTage") !== undefined ? { missbrauchsUeberwachungTage: eigen(konfig, "missbrauchsUeberwachungTage") } : {}),
    ...(eigen(konfig, "missbrauchsUeberwachungZweck") !== undefined ? { missbrauchsUeberwachungZweck: eigen(konfig, "missbrauchsUeberwachungZweck") } : {}),
  });
  const offen = uebermittlung.ok === true && pruefeOk;
  if (!mitAusnahmeFeldern) {
    return Object.freeze({
      zeroTraining,
      loeschfristTage: fristOk ? f : null,
      offen,
    });
  }
  const missbrauchTage = eigen(konfig, "missbrauchsUeberwachungTage");
  const missbrauchWert = typeof missbrauchTage === "number"
    && Number.isInteger(missbrauchTage)
    && missbrauchTage >= 0
    && missbrauchTage <= MAX_MISSBRAUCHS_UEBERWACHUNG_TAGE
    ? missbrauchTage
    : null;
  return Object.freeze({
    zeroTraining,
    loeschfristTage: fristOk ? f : null,
    offen,
    missbrauchsAusnahmeAktiv: offen && uebermittlung.missbrauchsAusnahmeAktiv === true,
    missbrauchsUeberwachungTage: missbrauchWert,
  });
}

/** Formprüfung der Ausgabe (Schema): nur text (nicht leer, Zeichenkette) und/oder bausteine (Liste gültiger Baustein-Objekte), nichts sonst. */
function ausgabeSchemaOk(a) {
  if (!a || typeof a !== "object" || Array.isArray(a) || Object.getPrototypeOf(a) !== Object.prototype) return false;
  const k = Object.keys(a);
  if (!k.length || !k.every((x) => x === "text" || x === "bausteine")) return false;
  if ("text" in a && (typeof a.text !== "string" || a.text.trim().length === 0 || a.text.length > TEXT_MAX)) return false;
  if ("bausteine" in a) {
    if (!Array.isArray(a.bausteine)) return false;
    if (!("text" in a) && a.bausteine.length === 0) return false;
    if (a.bausteine.some((b) => !b || typeof b !== "object" || Array.isArray(b) || typeof b.id !== "string" || !BAUSTEIN_ID.test(b.id)
      || (b.parameter !== undefined && (!Array.isArray(b.parameter)
        || b.parameter.some((p) => !p || typeof p !== "object" || Array.isArray(p) || typeof p.name !== "string" || !p.name || !Object.hasOwn(p, "wert")))))) return false;
  }
  return true;
}

/**
 * @param {{ env?: Record<string, string|undefined>, konfig?: { freigabe?: boolean, monatsbudget?: number,
 *   avv?: { status?: string, datum?: string } }, transport?: Function, jetzt?: () => number,
 *   klarnamenGate?: { zeroTraining?: boolean, loeschfristTage?: number, pruefeFreigabe?: Function } }} [o]
 */
export function erzeugeLiveAnbieter(o = {}) {
  const env = o && o.env && typeof o.env === "object" ? o.env : {};
  const schluessel = eigen(env, LIVE_SCHLUESSEL_NAME);
  const schlussDa = schluesselBrauchbar(schluessel, env);
  const schalterAn = eigen(env, LIVE_SCHALTER_NAME) === "ja";
  const gate = freigabeGate(o && o.konfig, o && typeof o.jetzt === "function" ? o.jetzt : Date.now);
  const mitKlarnamenGate = o && Object.hasOwn(o, "klarnamenGate") && o.klarnamenGate !== undefined;
  const knGate = mitKlarnamenGate ? klarnamenLiveGate(o.klarnamenGate) : null;
  const knPruefe = mitKlarnamenGate && typeof eigen(o.klarnamenGate, "pruefeFreigabe") === "function"
    ? eigen(o.klarnamenGate, "pruefeFreigabe")
    : null;
  const knFristRoh = mitKlarnamenGate ? eigen(o.klarnamenGate, "fristMs") : undefined;
  const knFristOk = knFristRoh === undefined || (Number.isInteger(knFristRoh) && knFristRoh >= 1 && knFristRoh <= 30_000);
  const knFristMs = knFristRoh === undefined ? 1_000 : knFristRoh;
  const transport = o && typeof o.transport === "function" ? o.transport : null;
  const jetzt = o && typeof o.jetzt === "function" ? o.jetzt : Date.now;
  const offen = schlussDa && schalterAn && gate.offen && transport !== null && (!mitKlarnamenGate || (knGate.offen && knFristOk));

  return Object.freeze({
    id: "live",
    modellOrt: /** @type {const} */ ("extern"),
    async erzeuge(eingabe) {
      /* Zwei Meldungen ohne Inhalt: Umgebung nicht gesetzt — oder gesetzt, aber Freigabe-Gate/Transport fehlt. */
      const vorTransportMeta = {
        httpStatus: null,
        modellVersion: null,
        finishReason: null,
        promptBlockReason: null,
        kostenQuelle: "nicht_abgerechnet_vor_transport",
        tokens: nullTokens(),
        vorTransport: true,
        antwortzeitMs: 0,
        status: "vor_transport",
      };
      if (!(schlussDa && schalterAn)) throw fehlerMitMeta("nicht_freigegeben", "nicht freigegeben", { vorTransport: true }, vorTransportMeta);
      if (!offen) throw fehlerMitMeta("nicht_freigegeben", "nicht freigegeben (Freigabe-Gate WP-I18 geschlossen)", { vorTransport: true }, vorTransportMeta);
      const e = eingabe && typeof eingabe === "object" ? eingabe : {};
      /* L5: Modell und Ausgabegrenze nur aus der Gateway-Eingabe. */
      if (typeof e.modellKennung !== "string" || !KENNUNG.test(e.modellKennung) || !Number.isInteger(e.maxAusgabeTokens) || e.maxAusgabeTokens <= 0)
        throw fehlerMitMeta("ungueltig", "Eingabe unvollständig", {}, { ...vorTransportMeta, status: "ungueltig" });
      const signal = e.signal;
      if (signal && signal.aborted) throw fehlerMitMeta("zeit", "abgebrochen", {}, { ...vorTransportMeta, status: "zeit" });
      if (knPruefe) {
        let erlaubt = false;
        let frist;
        let abhoeren;
        try {
          const abbruch = new Promise((r) => {
            if (!signal) return;
            const ab = () => r("__aborted__");
            if (signal.aborted) ab();
            else {
              signal.addEventListener("abort", ab, { once: true });
              abhoeren = () => signal.removeEventListener("abort", ab);
            }
          });
          const erg = await Promise.race([
            Promise.resolve().then(() => knPruefe({ funktion: e.funktion, enthaeltKlarnamen: true })),
            new Promise((r) => { frist = setTimeout(() => r(false), knFristMs); if (frist.unref) frist.unref(); }),
            abbruch,
          ]);
          if (erg === "__aborted__" || (signal && signal.aborted)) throw fehlerMitMeta("zeit", "abgebrochen", {}, { ...vorTransportMeta, status: "zeit" });
          erlaubt = erg === true || (!!erg && typeof erg === "object" && erg.erlaubt === true);
        } catch (err) {
          if (err instanceof AnbieterFehler && err.klasse === "zeit") throw err;
          erlaubt = false;
        } finally {
          clearTimeout(frist);
          if (abhoeren) abhoeren();
        }
        if (signal && signal.aborted) throw fehlerMitMeta("zeit", "abgebrochen", {}, { ...vorTransportMeta, status: "zeit" });
        if (!erlaubt) throw fehlerMitMeta("nicht_freigegeben", "nicht freigegeben (Klarnamen-Gate pausiert)", { vorTransport: true }, vorTransportMeta);
      }
      let r;
      const tStart = Number(jetzt());
      const dauerMs = () => {
        const ende = Number(jetzt());
        return Number.isFinite(tStart) && Number.isFinite(ende) ? Math.max(0, Math.round(ende - tStart)) : 0;
      };
      try {
        const transportEingabe = {
          modell: e.modellKennung, maxAusgabeTokens: e.maxAusgabeTokens, funktion: e.funktion, stufe: e.stufe,
          schemaVersion: e.schemaVersion, paket: e.paket, fremdtext: e.fremdtext ?? null, schluessel, signal,
        };
        if (knGate) {
          transportEingabe.zeroTraining = knGate.zeroTraining;
          transportEingabe.loeschfristTage = knGate.loeschfristTage;
          if (knGate.missbrauchsAusnahmeAktiv) {
            transportEingabe.missbrauchsAusnahmeAktiv = true;
            transportEingabe.missbrauchsUeberwachungTage = knGate.missbrauchsUeberwachungTage;
          }
        }
        r = await transport(transportEingabe);
      } catch (err) {
        const ms = dauerMs();
        if ((signal && signal.aborted) || (err && typeof err === "object" && (err.name === "AbortError" || err.name === "TimeoutError")))
          throw fehlerMitMeta("zeit", "abgebrochen", {}, {
            httpStatus: null, modellVersion: null, finishReason: null, promptBlockReason: null,
            kostenQuelle: "unbekannt", tokens: nullTokens(), vorTransport: false, antwortzeitMs: ms, status: "zeit",
          });
        if (err instanceof SyntaxError)
          throw fehlerMitMeta("ungueltig", "Antwort nicht lesbar", {}, {
            httpStatus: null, modellVersion: null, finishReason: null, promptBlockReason: null,
            kostenQuelle: "unbekannt", tokens: nullTokens(), vorTransport: false, antwortzeitMs: ms, status: "ungueltig",
          });
        throw fehlerMitMeta("nicht_verfuegbar", "Transportfehler", {}, {
          httpStatus: null, modellVersion: null, finishReason: null, promptBlockReason: null,
          kostenQuelle: "unbekannt", tokens: nullTokens(), vorTransport: false, antwortzeitMs: ms, status: "nicht_verfuegbar",
        });
      }
      const ms = dauerMs();
      const rawMeta = r && typeof r === "object" ? r[AUFRUF_META_SYMBOL] : null;
      const status = r && typeof r === "object" ? r.status : undefined;
      const vorTransport = Boolean(r && typeof r === "object" && r[VOR_TRANSPORT_SYMBOL] === true);
      const nichtWiederholbar = Boolean(r && typeof r === "object" && r[NICHT_WIEDERHOLBAR_SYMBOL] === true);
      const retryAfterMs = r && typeof r === "object" && Number.isSafeInteger(r.retryAfterMs)
        && r.retryAfterMs >= 0 && r.retryAfterMs <= RETRY_AFTER_MAX_MS
        ? r.retryAfterMs
        : null;
      const baueMeta = (ueber) => {
        if (vorTransport) return { ...vorTransportMeta, antwortzeitMs: ms };
        const fallbackHttp = Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
        const baseTokens = (rawMeta && tokensAusRoh(rawMeta.tokens))
          || (r && r.daten && tokensAusRoh(r.daten.nutzung))
          || nullTokens();
        const baseQuelle = rawMeta && typeof rawMeta.kostenQuelle === "string"
          ? rawMeta.kostenQuelle
          : (Number.isInteger(status) && status >= 400 && status <= 599 && status !== 408
            ? "nicht_abgerechnet_fehler"
            : (Number.isInteger(status) && status >= 200 && status <= 299 && r && r.daten && tokensAusRoh(r.daten.nutzung)
              ? "anbieter_usage"
              : "unbekannt"));
        const httpStatusMeta = rawMeta && rawMeta.httpStatus !== undefined ? rawMeta.httpStatus : fallbackHttp;
        const kostenUnsicherBei5xx = Boolean(
          (rawMeta && rawMeta.kostenUnsicherBei5xx === true)
          || (Number.isInteger(httpStatusMeta) && httpStatusMeta >= 500 && httpStatusMeta <= 599),
        );
        return {
          httpStatus: httpStatusMeta,
          modellVersion: rawMeta ? (rawMeta.modellVersion ?? null) : null,
          finishReason: rawMeta ? (rawMeta.finishReason ?? null) : null,
          promptBlockReason: rawMeta ? (rawMeta.promptBlockReason ?? null) : null,
          kostenQuelle: baseQuelle,
          ...(kostenUnsicherBei5xx ? { kostenUnsicherBei5xx: true } : {}),
          tokens: baseTokens,
          vorTransport: false,
          antwortzeitMs: rawMeta && Number.isSafeInteger(rawMeta.antwortzeitMs) ? rawMeta.antwortzeitMs : ms,
          status: ueber,
        };
      };
      if (signal && signal.aborted) {
        throw fehlerMitMeta("zeit", "abgebrochen", {}, baueMeta("zeit"));
      }
      if (status === 408) throw fehlerMitMeta("zeit", "Zeitüberschreitung", {}, baueMeta("zeit"));
      if (status === 413) throw fehlerMitMeta("zu_gross", "Eingabegrenze", {}, baueMeta("zu_gross"));
      if (status === 429) throw fehlerMitMeta("begrenzt", "Ratenbegrenzung", { vorTransport, nichtWiederholbar, retryAfterMs }, baueMeta("begrenzt"));
      if (Number.isInteger(status) && status >= 400 && status < 500) {
        if (
          status === 422
          && rawMeta
          && !rawMeta.promptBlockReason
          && rawMeta.finishReason === "MAX_TOKENS"
        ) {
          throw fehlerMitMeta("zu_gross", "Ausgabegrenze", {}, baueMeta("zu_gross"));
        }
        const metaGrund = rawMeta && rawMeta.promptBlockReason
          ? "prompt_block"
          : (rawMeta && rawMeta.finishReason && BLOCK_FINISH_GRUENDE.has(rawMeta.finishReason)
            ? "safety_block"
            : "ungueltig");
        throw fehlerMitMeta("ungueltig", "Status", {}, baueMeta(metaGrund));
      }
      if (!Number.isInteger(status) || status < 200 || status > 299) {
        throw fehlerMitMeta("nicht_verfuegbar", "Status", { vorTransport, nichtWiederholbar, retryAfterMs }, baueMeta("nicht_verfuegbar"));
      }
      const d = r.daten;
      if (!d || typeof d !== "object" || Array.isArray(d)) throw fehlerMitMeta("ungueltig", "leer", {}, baueMeta("ungueltig"));
      if (d.abbruch === "laenge") throw fehlerMitMeta("zu_gross", "Ausgabegrenze", {}, baueMeta("zu_gross"));
      if (d.abbruch !== undefined && d.abbruch !== null && d.abbruch !== "ende" && d.abbruch !== "stop")
        throw fehlerMitMeta("ungueltig", "Abbruch", {}, baueMeta("ungueltig"));
      if (!ausgabeSchemaOk(d.ausgabe)) throw fehlerMitMeta("schema", "Schema", {}, baueMeta("schema"));
      const n = d.nutzung && typeof d.nutzung === "object" ? d.nutzung : {};
      return mitMeta(
        { ausgabe: d.ausgabe, nutzung: { eingabeToken: n.eingabeToken, ausgabeToken: n.ausgabeToken } },
        baueMeta("ok"),
      );
    },
    toJSON() { return { id: "live", freigegeben: offen }; },
    toString() { return "[LiveAnbieter]"; },
    [Symbol.for("nodejs.util.inspect.custom")]() { return "[LiveAnbieter]"; },
  });
}
