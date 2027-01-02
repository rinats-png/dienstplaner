/* ==========================================================================
   INTELLIGENCE-GATEWAY — ANBIETER-SCHNITTSTELLE (WP-I13)

   Der Vertrag, den jeder Anbieter-Adapter erfüllt (Attrappe, später der
   Live-Adapter aus WP-I18). Der Adapter bekommt STRUKTURIERTE Eingabe und
   liefert STRUKTURIERTE Ausgabe — nie Rohtext, den jemand weiterreicht.

     adapter = {
       id:        "attrappe" | …           // Kennung für Protokoll und Verzeichnis (Muster unten)
       modellOrt: "lokal" | "extern",      // aus Serverkonfiguration, nie aus der Anfrage
       erzeuge:   async ({ funktion, stufe, schemaVersion, paket, fremdtext, modellKennung, maxAusgabeTokens, signal })
                    → { ausgabe: object, nutzung?: { eingabeToken, ausgabeToken } }
     }

   Eingabe (WP-I18): `modellKennung` kommt aus der Model Registry (registry.modellFuer(stufe)) und
   `maxAusgabeTokens` aus der Gateway-Konfiguration (Ausgabegrenze) — beide setzt NUR das Gateway, nie
   die Anfrage. Ein Adapter verwendet genau diese Werte (Modell, max. Ausgabelänge) und keine eigenen.

   Fehlerklassen (AnbieterFehler.klasse) — JEDE führt im Gateway zum festen Rückfall, nie zu einer
   teureren Stufe (WP-I18 D); technische Wiederholungen nur in derselben Stufe:
     zeit               Zeitüberschreitung            — nicht wiederholen
     begrenzt           429 / Ratenbegrenzung         — technisch wiederholbar (gleiche Stufe)
     nicht_verfuegbar   Netz / 5xx / unbekannter Fehler — technisch wiederholbar (gleiche Stufe)
     ungueltig          abgebrochen/leer/unbrauchbar  — nicht wiederholen
     schema             Antwort verletzt das Schema   — nicht wiederholen
     zu_gross           Antwort über der Grenze       — nicht wiederholen (auch: Nutzung > maxAusgabeTokens; ohne
                        gemeldete Nutzung: serialisierte Antwort > maxAusgabeTokens Byte — fail closed, Review-Auflage A)
     nicht_freigegeben  Adapter ist nicht freigegeben — nie wiederholen

   INVARIANTEN (Review-Hinweis):
   A1  Der Adapter bekommt eine tief eingefrorene KOPIE; er kann Paket und
       Gateway-Zustand nicht verändern.
   A2  Der Adapter bekommt weder Sitzung, Rolle, Person, Betrieb, Raum noch
       Alias-Karte — nur Paket und bereinigten, gekapselten Fremdtext.
   A3  Fehlertexte eines Adapters werden NIE weitergereicht (sie könnten
       Eingabedaten oder Schlüssel enthalten); das Gateway kennt nur die Klasse.
   A5  Ein Adapter, der Frist/Abbruch überlebt, wird weiter verfolgt (ausstehend); sein Platz im Betrieb
       wird erst frei, wenn er wirklich endet (limits.abschliessen mit spaeter).
   A6  Ein äußeres Abbruchsignal (o.signal) bricht laufende Aufrufe sofort ab (Notschalter/Pause während des Aufrufs).
   A4  Jeder Aufruf hat eine Frist und ein AbortSignal; ein Adapter, der das
       Signal ignoriert, blockiert das Gateway trotzdem nicht (Promise.race).
   ========================================================================== */

import { KiFehler } from "../fehler.mjs";
import { deepFreeze } from "../felder.mjs";

export const ANBIETER_FEHLERKLASSEN = Object.freeze(["zeit", "begrenzt", "nicht_verfuegbar", "ungueltig", "schema", "zu_gross",
  "nicht_freigegeben"]);
/** Felder, die ein Adapter vom Gateway bekommt (WP-I18: inkl. Modellkennung und Ausgabegrenze), ohne `signal`. */
export const ANBIETER_EINGABE_FELDER = Object.freeze(["funktion", "stufe", "schemaVersion", "paket", "fremdtext", "modellKennung", "maxAusgabeTokens"]);
const WIEDERHOLBAR = new Set(["begrenzt", "nicht_verfuegbar"]);
const RETRY_AFTER_MAX_MS = 60_000;
const VOR_TRANSPORT_KLASSEN = new Set(["nicht_freigegeben", "begrenzt", "nicht_verfuegbar"]);
export const ANBIETER_ID_MUSTER = /^[a-z0-9][a-z0-9_.:-]{0,39}$/;
export const AUFRUF_META_SYMBOL = Symbol.for("centric.ki.aufrufMeta");

const META_KOSTENQUELLEN = new Set([
  "anbieter_usage",
  "batch_usage",
  "nicht_abgerechnet_prompt_block",
  "nicht_abgerechnet_fehler",
  "nicht_abgerechnet_vor_transport",
  "schaetzung_reservierung",
  "unbekannt",
]);
const META_STATUS_SET = new Set([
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
const META_VERSION_RE = /^[A-Za-z0-9._:/-]{1,128}$/;
const META_ENUM_RE = /^[A-Z0-9_]{1,64}$/;

const metaInt = (v, max = 1e9) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max ? v : 0);

function metaBereinigen(roh) {
  if (!roh || typeof roh !== "object" || Array.isArray(roh)) return null;
  const t = roh.tokens && typeof roh.tokens === "object" && !Array.isArray(roh.tokens) ? roh.tokens : null;
  const tokens = t ? Object.freeze({
    eingabeUncached: metaInt(t.eingabeUncached),
    cache: metaInt(t.cache),
    toolUse: metaInt(t.toolUse),
    eingabeGesamt: metaInt(t.eingabeGesamt),
    ausgabeKandidaten: metaInt(t.ausgabeKandidaten),
    thinking: metaInt(t.thinking),
    ausgabeGesamt: metaInt(t.ausgabeGesamt),
    gesamt: metaInt(t.gesamt),
  }) : null;
  const httpStatus = typeof roh.httpStatus === "number" && Number.isInteger(roh.httpStatus) && roh.httpStatus >= 100 && roh.httpStatus <= 599
    ? roh.httpStatus
    : null;
  const modellVersion = typeof roh.modellVersion === "string" && META_VERSION_RE.test(roh.modellVersion) ? roh.modellVersion : null;
  const finishReason = typeof roh.finishReason === "string" && META_ENUM_RE.test(roh.finishReason) ? roh.finishReason : null;
  const promptBlockReason = typeof roh.promptBlockReason === "string" && META_ENUM_RE.test(roh.promptBlockReason) ? roh.promptBlockReason : null;
  const kostenQuelle = typeof roh.kostenQuelle === "string" && META_KOSTENQUELLEN.has(roh.kostenQuelle) ? roh.kostenQuelle : "unbekannt";
  const kostenUnsicherBei5xx = Boolean(
    roh.kostenUnsicherBei5xx === true
    || (httpStatus !== null && httpStatus >= 500 && httpStatus <= 599),
  );
  const status = typeof roh.status === "string" && META_STATUS_SET.has(roh.status) ? roh.status : null;
  const antwortzeitMs = typeof roh.antwortzeitMs === "number" && Number.isSafeInteger(roh.antwortzeitMs) && roh.antwortzeitMs >= 0 && roh.antwortzeitMs <= 3_600_000
    ? roh.antwortzeitMs
    : null;
  return Object.freeze({
    httpStatus,
    modellVersion,
    finishReason,
    promptBlockReason,
    kostenQuelle,
    ...(kostenUnsicherBei5xx ? { kostenUnsicherBei5xx: true } : {}),
    tokens,
    vorTransport: roh.vorTransport === true,
    antwortzeitMs,
    status,
  });
}

function metaKopieren(ziel, quelle) {
  const m = quelle && typeof quelle === "object" ? metaBereinigen(quelle[AUFRUF_META_SYMBOL]) : null;
  if (m) Object.defineProperty(ziel, AUFRUF_META_SYMBOL, { value: m, enumerable: false });
  return ziel;
}

export class AnbieterFehler extends Error {
  /** @param {string} klasse @param {string} [meldung] @param {{ vorTransport?: boolean, nichtWiederholbar?: boolean, retryAfterMs?: number | null }} [optionen] */
  constructor(klasse, meldung = "Anbieterfehler", optionen = {}) {
    super(meldung);
    this.name = "AnbieterFehler";
    this.klasse = ANBIETER_FEHLERKLASSEN.includes(klasse) ? klasse : "nicht_verfuegbar";
    this.vorTransport = VOR_TRANSPORT_KLASSEN.has(this.klasse) && optionen?.vorTransport === true;
    this.nichtWiederholbar = optionen?.nichtWiederholbar === true;
    this.retryAfterMs = Number.isSafeInteger(optionen?.retryAfterMs)
      && optionen.retryAfterMs >= 0
      && optionen.retryAfterMs <= RETRY_AFTER_MAX_MS
      ? optionen.retryAfterMs
      : null;
  }
  get wiederholbar() { return !this.nichtWiederholbar && WIEDERHOLBAR.has(this.klasse); }
}

/** Jeder andere Fehler wird zu einer Klasse ohne seinen Text (A3). */
export function alsAnbieterFehler(e) {
  if (e instanceof AnbieterFehler) {
    const kopie = new AnbieterFehler(e.klasse, "Anbieterfehler", {
      vorTransport: e.vorTransport === true,
      nichtWiederholbar: e.nichtWiederholbar === true,
      retryAfterMs: e.retryAfterMs,
    });
    return metaKopieren(kopie, e);
  }
  return new AnbieterFehler("nicht_verfuegbar", "Anbieterfehler");
}

/** Prüft die Form eines Adapters, ohne ihn aufzurufen. */
export function anbieterPruefen(a) {
  if (!a || typeof a !== "object" || typeof a.erzeuge !== "function" || typeof a.id !== "string"
    || !ANBIETER_ID_MUSTER.test(a.id) || (a.modellOrt !== "lokal" && a.modellOrt !== "extern"))
    throw new KiFehler("KI_INTERN", "Anbieter ungültig.");
  return a;
}

const zahlOderNull = (n) => (typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1e9 ? Math.floor(n) : null);

/** Nutzungsangaben des Anbieters sind Fremdwerte: nur endliche, nicht negative Zahlen. */
export function nutzungBereinigen(n) {
  const o = n && typeof n === "object" ? n : {};
  return { eingabeToken: zahlOderNull(o.eingabeToken), ausgabeToken: zahlOderNull(o.ausgabeToken) };
}

/**
 * Review-Auflage A (WP-I18): Nachprüfung, wenn der Adapter keine Ausgabetoken meldet. Obere Schranke: Byte-basierte
 * Tokenizer erzeugen höchstens ein Token je UTF-8-Byte; liegt die serialisierte Ausgabe bei höchstens `max` Byte,
 * liegt sie sicher innerhalb der Grenze. Alles andere (länger, nicht serialisierbar) → false (fail closed).
 */
function ausgabeSicherInnerhalb(ausgabe, max) {
  let s;
  try { s = JSON.stringify(ausgabe); } catch { return false; }
  if (typeof s !== "string") return false;
  return new TextEncoder().encode(s).length <= max;
}

function einmal(anbieter, eingabe, ms, ausstehend, aussen) {
  const ctrl = new AbortController();
  let timer;
  let hoeren;
  const frist = new Promise((_, nein) => {
    timer = setTimeout(() => { ctrl.abort(new DOMException("Frist", "TimeoutError")); nein(new AnbieterFehler("zeit", "Frist")); }, Math.max(1, ms));
    if (timer && typeof timer.unref === "function") timer.unref();
    /* A6: Ein äußeres Abbruchsignal (Notschalter, Pause) bricht den laufenden Aufruf sofort ab. */
    if (aussen) {
      const ab = () => { ctrl.abort(new DOMException("Abbruch", "AbortError")); nein(new AnbieterFehler("zeit", "abgebrochen")); };
      if (aussen.aborted) ab(); else { aussen.addEventListener("abort", ab, { once: true }); hoeren = () => aussen.removeEventListener("abort", ab); }
    }
  });
  if (aussen && aussen.aborted) { clearTimeout(timer); return frist; }
  let lauf;
  try {
    lauf = Promise.resolve(anbieter.erzeuge({ ...eingabe, signal: ctrl.signal }));
  } catch (e) {
    lauf = Promise.reject(e);
  }
  /* A5: auch nach Frist/Abbruch merken, ob der Adapter wirklich noch läuft. */
  if (Array.isArray(ausstehend)) {
    const x = { fertig: false, p: null };
    x.p = lauf.then(() => { x.fertig = true; }, () => { x.fertig = true; });
    ausstehend.push(x);
  }
  return Promise.race([lauf, frist]).finally(() => { clearTimeout(timer); if (hoeren) hoeren(); });
}

/**
 * Ein Aufruf mit Frist und technischen Wiederholungen.
 * Wiederholt wird nur bei `begrenzt`/`nicht_verfuegbar`, höchstens
 * `maxWiederholungen` Mal und nur, wenn bis zur Deadline noch `minRestMs` bleiben.
 * @param {{ anbieter: any, eingabe: object, zeitJeVersuchMs: number, maxWiederholungen: number, deadline: number,
 *   minRestMs?: number, jetzt: () => number, schlafen: (ms: number) => Promise<void>,
 *   vorVersuch?: () => Promise<void>|void, aufVersuchEnde?: (info: any) => void, signal?: AbortSignal, ausstehend?: { fertig: boolean, p: Promise<void> }[] }} o
 * @returns {Promise<{ ausgabe: unknown, nutzung: { eingabeToken: number|null, ausgabeToken: number|null }, versuche: number }>}
 */
export async function aufrufen(o) {
  const { anbieter, eingabe, zeitJeVersuchMs, maxWiederholungen, deadline, jetzt, schlafen } = o;
  const minRest = o.minRestMs ?? 0;
  const kopie = deepFreeze(structuredClone(eingabe));
  const melden = (info) => {
    if (typeof o.aufVersuchEnde !== "function") return;
    try { o.aufVersuchEnde(info); } catch { /* Beobachter stört nie */ }
  };
  let versuch = 0;
  for (;;) {
    versuch++;
    const rest = deadline - jetzt();
    if (rest <= 0) throw new AnbieterFehler("zeit", "Frist");
    /* Vor JEDEM Versuch (nicht nur dem ersten): der Aufrufer prüft Schalter/Pause; seine Ausnahme geht unverändert nach oben. */
    if (typeof o.vorVersuch === "function") await o.vorVersuch();
    const versuchStart = jetzt();
    let schonGemeldet = false;
    const einmalMelden = (info) => {
      if (schonGemeldet) return;
      schonGemeldet = true;
      melden(info);
    };
    try {
      const r = await einmal(anbieter, kopie, Math.min(zeitJeVersuchMs, rest), o.ausstehend, o.signal);
      const dauerMs = Math.max(0, Math.round(jetzt() - versuchStart));
      if (!r || typeof r !== "object") {
        einmalMelden({ versuch, stufe: kopie.stufe, dauerMs, ok: false, fehlerKlasse: "ungueltig", vorTransport: false, nutzung: null, meta: null });
        throw new AnbieterFehler("ungueltig", "leer");
      }
      const nutzung = nutzungBereinigen(r.nutzung);
      const meta = metaBereinigen(r[AUFRUF_META_SYMBOL]);
      /* WP-I18/I15: eine Antwort über der Ausgabegrenze wird verworfen (nie gekürzt, nie eskaliert). */
      const max = kopie.maxAusgabeTokens;
      if (Number.isInteger(max) && max > 0) {
        if (nutzung.ausgabeToken !== null) {
          if (nutzung.ausgabeToken > max) {
            einmalMelden({ versuch, stufe: kopie.stufe, dauerMs, ok: false, fehlerKlasse: "zu_gross", vorTransport: false, nutzung, meta });
            throw new AnbieterFehler("zu_gross", "Ausgabegrenze");
          }
        } else if (!ausgabeSicherInnerhalb(r.ausgabe, max)) {
          /* Review-Auflage A: kein (brauchbarer) Zählwert → Nachprüfung der Antwortlänge; was nicht sicher
             innerhalb der Grenze liegt, gilt als Überschreitung (fail closed, nie ungeprüft durchlassen). */
          einmalMelden({ versuch, stufe: kopie.stufe, dauerMs, ok: false, fehlerKlasse: "zu_gross", vorTransport: false, nutzung, meta });
          throw new AnbieterFehler("zu_gross", "Ausgabegrenze");
        }
      }
      einmalMelden({ versuch, stufe: kopie.stufe, dauerMs, ok: true, fehlerKlasse: null, vorTransport: false, nutzung, meta });
      return { ausgabe: r.ausgabe, nutzung, versuche: versuch };
    } catch (e) {
      const f = alsAnbieterFehler(e);
      if (!schonGemeldet) {
        const dauerMs = Math.max(0, Math.round(jetzt() - versuchStart));
        einmalMelden({
          versuch,
          stufe: kopie.stufe,
          dauerMs,
          ok: false,
          fehlerKlasse: f.klasse,
          vorTransport: f.vorTransport === true,
          nutzung: null,
          meta: metaBereinigen(f[AUFRUF_META_SYMBOL]),
        });
      }
      const rest = deadline - jetzt();
      if (!f.wiederholbar || versuch > maxWiederholungen || rest < minRest) throw f;
      const backoff = 50 * 2 ** (versuch - 1);
      const warte = f.retryAfterMs !== null && f.retryAfterMs > 0 ? Math.max(backoff, f.retryAfterMs) : backoff;
      if (rest - warte <= 0 || rest - warte < minRest) throw f;
      await schlafen(warte);
    }
  }
}
