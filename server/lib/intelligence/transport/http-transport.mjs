/* ==========================================================================
   INTELLIGENCE — ANBIETERUNABHÄNGIGER HTTPS-TRANSPORT-ADAPTER (53)

   Verbindet `erzeugeLiveAnbieter` (gateway/anbieter-live.mjs) optional mit
   einem injizierten HTTPS-Endpunkt — ohne Umgebungsvariablen (`process.env`),
   ohne hart codierte Schlüssel, ohne Netzaufruf ohne explizite Freigabe und
   ohne Verdrahtung in `server.mjs` oder `server/funktionen/*`.

   Sicherheitsinvarianten:
   - Strikt HTTPS, keine Zugangsdaten/Query/Hash in der Basis-URL, SSRF-Sperre
     gegen localhost, .local/.internal sowie private/Loopback-/Link-Local-IPs.
   - Ohne injiziertes `fetchFn` UND `netzFreigabe === true` wird jeder Aufbau
     fail-closed verweigert (`TRANSPORT_GESPERRT`).
   - K5: Serialisierte Eingaben oberhalb `eingabeBytesMax` liefern sofort 413.
   - L4: Der Schlüssel gelangt ausschließlich in den ausgehenden Auth-Header,
     nie in URL, Anfragekörper, Fehlertexte oder Protokolle.
   - K6: `promptCaching: false`; gemeldete Cache-Schreib-/Lesetoken werden
     vollständig in `nutzung.eingabeToken` eingerechnet.
   - `redirect: "error"`, Frist per `AbortController`, harte Antwortbyte-Grenze.
   ========================================================================== */

export const TRANSPORT_PROTOKOLLE = Object.freeze([
  "anbieter_neutral",
  "anthropic_messages",
  "openai_kompatibel",
  "gemini_generate",
  "vertex_gemini",
]);

export const TRANSPORT_STANDARD = Object.freeze({
  fristMs: 30_000,
  eingabeBytesMax: 200_000,
  antwortBytesMax: 524_288,
  promptCaching: false,
});

const PROTOKOLL_SET = new Set(TRANSPORT_PROTOKOLLE);
const HEADER_NAME_RE = /^[A-Za-z0-9-]+$/;

import { basisUrlPruefen } from "./url-pruefung.mjs";

export { basisUrlPruefen };

function ganzeZahlOderNull(wert) {
  return typeof wert === "number" && Number.isInteger(wert) && wert >= 0 ? wert : null;
}

function jsonParsenSicher(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return null;
  try {
    const erg = JSON.parse(trimmed);
    return erg && typeof erg === "object" && !Array.isArray(erg) ? erg : null;
  } catch {
    return null;
  }
}

function ausgabeAusText(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  const geparst = jsonParsenSicher(trimmed);
  if (geparst && ("text" in geparst || "bausteine" in geparst)) {
    return geparst;
  }
  /* Ungültige oder schemafremde JSON-Objekte (z. B. "{kaputt" oder '{"foo":"bar"}') fail-closed ablehnen. */
  if (trimmed.startsWith("{")) return null;
  return { text };
}

function nutzlastBauen(protokoll, eingabe) {
  const nutzerInhalt = JSON.stringify({
    funktion: eingabe.funktion,
    stufe: eingabe.stufe,
    schemaVersion: eingabe.schemaVersion,
    paket: eingabe.paket ?? null,
    fremdtext: eingabe.fremdtext ?? null,
  });
  if (protokoll === "anthropic_messages") {
    return {
      model: eingabe.modell,
      max_tokens: eingabe.maxAusgabeTokens,
      messages: [{ role: "user", content: nutzerInhalt }],
    };
  }
  if (protokoll === "openai_kompatibel") {
    return {
      model: eingabe.modell,
      max_tokens: eingabe.maxAusgabeTokens,
      messages: [{ role: "user", content: nutzerInhalt }],
    };
  }
  if (protokoll === "gemini_generate" || protokoll === "vertex_gemini") {
    return {
      contents: [{ role: "user", parts: [{ text: nutzerInhalt }] }],
      generationConfig: { maxOutputTokens: eingabe.maxAusgabeTokens },
    };
  }
  return {
    modell: eingabe.modell,
    maxAusgabeTokens: eingabe.maxAusgabeTokens,
    funktion: eingabe.funktion,
    stufe: eingabe.stufe,
    schemaVersion: eingabe.schemaVersion,
    paket: eingabe.paket ?? null,
    fremdtext: eingabe.fremdtext ?? null,
  };
}

function authHeaderBauen(protokoll, schluessel, customHeader) {
  const header = {
    "content-type": "application/json; charset=utf-8",
    accept: "application/json",
  };
  if (customHeader && HEADER_NAME_RE.test(customHeader)) {
    header[customHeader] = schluessel;
    return header;
  }
  if (protokoll === "anthropic_messages") {
    header["x-api-key"] = schluessel;
    header["anthropic-version"] = "2023-06-01";
    return header;
  }
  if (protokoll === "gemini_generate") {
    header["x-goog-api-key"] = schluessel;
    return header;
  }
  header.authorization = `Bearer ${schluessel}`;
  return header;
}

function abbruchNormieren(roh) {
  if (roh === undefined || roh === null || roh === "") return undefined;
  if (roh === "laenge" || roh === "max_tokens" || roh === "length" || roh === "MAX_TOKENS") return "laenge";
  if (roh === "stop" || roh === "end_turn" || roh === "STOP") return "stop";
  if (roh === "ende") return "ende";
  return "sonst";
}

function antwortNormieren(protokoll, daten) {
  if (!daten || typeof daten !== "object" || Array.isArray(daten)) return null;

  if (protokoll === "anthropic_messages") {
    const blocks = Array.isArray(daten.content) ? daten.content : [];
    const textTeile = blocks
      .filter((b) => b && typeof b === "object" && b.type === "text" && typeof b.text === "string")
      .map((b) => b.text);
    const ausgabe = ausgabeAusText(textTeile.join("\n"));
    if (!ausgabe) return null;
    const u = daten.usage && typeof daten.usage === "object" ? daten.usage : {};
    const basisEin = ganzeZahlOderNull(u.input_tokens) || 0;
    const cacheSchreib = ganzeZahlOderNull(u.cache_creation_input_tokens) || 0;
    const cacheLese = ganzeZahlOderNull(u.cache_read_input_tokens) || 0;
    const eingabeToken = basisEin + cacheSchreib + cacheLese;
    const ausgabeToken = ganzeZahlOderNull(u.output_tokens);
    const abbruch = abbruchNormieren(daten.stop_reason);
    return {
      ausgabe,
      nutzung: { eingabeToken, ausgabeToken: ausgabeToken ?? undefined },
      ...(abbruch ? { abbruch } : {}),
    };
  }

  if (protokoll === "openai_kompatibel") {
    const first = Array.isArray(daten.choices) ? daten.choices[0] : null;
    const msg = first && typeof first === "object" && first.message && typeof first.message === "object" ? first.message : null;
    const ausgabe = msg && typeof msg.content === "string" ? ausgabeAusText(msg.content) : null;
    if (!ausgabe) return null;
    const u = daten.usage && typeof daten.usage === "object" ? daten.usage : {};
    const basisEin = ganzeZahlOderNull(u.prompt_tokens) || 0;
    const details = u.prompt_tokens_details && typeof u.prompt_tokens_details === "object" ? u.prompt_tokens_details : {};
    const cached = ganzeZahlOderNull(details.cached_tokens) || 0;
    const ausgabeToken = ganzeZahlOderNull(u.completion_tokens);
    const abbruch = abbruchNormieren(first ? first.finish_reason : undefined);
    return {
      ausgabe,
      nutzung: { eingabeToken: basisEin + cached, ausgabeToken: ausgabeToken ?? undefined },
      ...(abbruch ? { abbruch } : {}),
    };
  }

  if (protokoll === "gemini_generate" || protokoll === "vertex_gemini") {
    if (daten.promptFeedback && typeof daten.promptFeedback === "object" && daten.promptFeedback.blockReason) return null;
    const cand = Array.isArray(daten.candidates) ? daten.candidates[0] : null;
    if (!cand || typeof cand !== "object") return null;
    const grund = cand.finishReason;
    if (grund !== undefined && grund !== null && grund !== "STOP" && grund !== "MAX_TOKENS") return null;
    const parts = cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
    const text = parts
      .filter((p) => p && typeof p === "object" && p.thought !== true && typeof p.text === "string")
      .map((p) => p.text)
      .join("\n");
    const ausgabe = ausgabeAusText(text);
    if (!ausgabe) return null;
    const u = daten.usageMetadata && typeof daten.usageMetadata === "object" ? daten.usageMetadata : {};
    const basisEin = ganzeZahlOderNull(u.promptTokenCount) || 0;
    const cached = ganzeZahlOderNull(u.cachedContentTokenCount) || 0;
    const basisAus = ganzeZahlOderNull(u.candidatesTokenCount);
    const thoughts = ganzeZahlOderNull(u.thoughtsTokenCount) || 0;
    const ausgabeToken = basisAus !== null ? basisAus + thoughts : (thoughts > 0 ? thoughts : undefined);
    const abbruch = abbruchNormieren(grund);
    return {
      ausgabe,
      nutzung: { eingabeToken: basisEin + cached, ausgabeToken },
      ...(abbruch ? { abbruch } : {}),
    };
  }

  if (!daten.ausgabe || typeof daten.ausgabe !== "object" || Array.isArray(daten.ausgabe)) return null;
  const u = daten.nutzung && typeof daten.nutzung === "object" ? daten.nutzung : {};
  const abbruch = abbruchNormieren(daten.abbruch);
  return {
    ausgabe: daten.ausgabe,
    nutzung: {
      eingabeToken: ganzeZahlOderNull(u.eingabeToken) ?? undefined,
      ausgabeToken: ganzeZahlOderNull(u.ausgabeToken) ?? undefined,
    },
    ...(abbruch ? { abbruch } : {}),
  };
}

async function textBegrenztLesen(res, maxBytes) {
  const cl = res.headers && typeof res.headers.get === "function" ? res.headers.get("content-length") : null;
  if (cl !== null && /^\d+$/.test(cl.trim()) && Number(cl.trim()) > maxBytes) {
    return { zuGross: true, text: "" };
  }
  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    return { zuGross: true, text: "" };
  }
  return { zuGross: false, text };
}

/**
 * Erzeugt die anbieterneutrale Transportfunktion für `erzeugeLiveAnbieter`.
 * @param {{
 *   basisUrl: string,
 *   protokoll?: "anbieter_neutral" | "anthropic_messages" | "openai_kompatibel" | "gemini_generate" | "vertex_gemini",
 *   projekt?: string,
 *   region?: string,
 *   authKopf?: string,
 *   fristMs?: number,
 *   eingabeBytesMax?: number,
 *   antwortBytesMax?: number,
 *   fetchFn?: typeof fetch,
 *   netzFreigabe?: boolean,
 * }} o
 */
export function erzeugeHttpTransport(o) {
  const urlPruef = basisUrlPruefen(o && o.basisUrl);
  if (!urlPruef.ok) throw new Error("TRANSPORT_URL_UNGUELTIG");
  const protokoll = o && o.protokoll ? o.protokoll : "anbieter_neutral";
  if (!PROTOKOLL_SET.has(protokoll)) throw new Error("TRANSPORT_PROTOKOLL_UNGUELTIG");
  const projekt = o && typeof o.projekt === "string" ? o.projekt.trim() : "";
  const region = o && typeof o.region === "string" ? o.region.trim() : "europe-west3";
  if (protokoll === "vertex_gemini" && (!/^[a-z][a-z0-9-]{4,62}$/.test(projekt) || !/^[a-z0-9-]{2,32}$/.test(region))) {
    throw new Error("TRANSPORT_VERTEX_KONFIG_UNGUELTIG");
  }
  const hatInjiziertesFetch = !!(o && typeof o.fetchFn === "function");
  if (!hatInjiziertesFetch && !(o && o.netzFreigabe === true)) {
    throw new Error("TRANSPORT_GESPERRT");
  }
  const fetchImpl = hatInjiziertesFetch ? o.fetchFn : globalThis.fetch;
  if (typeof fetchImpl !== "function") throw new Error("TRANSPORT_GESPERRT");
  const fristMs = o && Number.isInteger(o.fristMs) && o.fristMs >= 50 && o.fristMs <= 120_000
    ? o.fristMs
    : TRANSPORT_STANDARD.fristMs;
  const eingabeBytesMax = o && Number.isInteger(o.eingabeBytesMax) && o.eingabeBytesMax >= 64
    ? o.eingabeBytesMax
    : TRANSPORT_STANDARD.eingabeBytesMax;
  const antwortBytesMax = o && Number.isInteger(o.antwortBytesMax) && o.antwortBytesMax >= 64
    ? o.antwortBytesMax
    : TRANSPORT_STANDARD.antwortBytesMax;
  const customHeader = o && typeof o.authKopf === "string" ? o.authKopf.trim() : "";

  return async function transport(eingabe) {
    if (!eingabe || typeof eingabe !== "object") return { status: 400 };
    if (typeof eingabe.schluessel !== "string" || eingabe.schluessel.trim().length < 20) {
      return { status: 401 };
    }
    const payloadText = JSON.stringify(nutzlastBauen(protokoll, eingabe));
    if (Buffer.byteLength(payloadText, "utf8") > eingabeBytesMax) {
      return { status: 413 };
    }
    const zielUrl = protokoll === "gemini_generate"
      ? `${urlPruef.url}/models/${encodeURIComponent(String(eingabe.modell || ""))}:generateContent`
      : protokoll === "vertex_gemini"
        ? `${urlPruef.url}/projects/${encodeURIComponent(projekt)}/locations/${encodeURIComponent(region)}/publishers/google/models/${encodeURIComponent(String(eingabe.modell || ""))}:generateContent`
        : urlPruef.url;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new DOMException("Frist", "TimeoutError")), fristMs);
    if (timer.unref) timer.unref();
    const aufExternAbbruch = () => ctrl.abort(new DOMException("Abbruch", "AbortError"));
    if (eingabe.signal) {
      if (eingabe.signal.aborted) {
        clearTimeout(timer);
        return { status: 408 };
      }
      eingabe.signal.addEventListener("abort", aufExternAbbruch, { once: true });
    }
    try {
      const res = await fetchImpl(zielUrl, {
        method: "POST",
        headers: authHeaderBauen(protokoll, eingabe.schluessel, customHeader),
        body: payloadText,
        redirect: "error",
        signal: ctrl.signal,
      });
      if (!res || !Number.isInteger(res.status)) return { status: 503 };
      if (res.status < 200 || res.status > 299) {
        return { status: res.status };
      }
      const gelesen = await textBegrenztLesen(res, antwortBytesMax);
      if (gelesen.zuGross) return { status: 413 };
      const rohJson = jsonParsenSicher(gelesen.text);
      if (!rohJson) return { status: 422 };
      const normiert = antwortNormieren(protokoll, rohJson);
      if (!normiert) return { status: 422 };
      return { status: res.status, daten: normiert };
    } catch (err) {
      if (ctrl.signal.aborted || (err && typeof err === "object" && (err.name === "AbortError" || err.name === "TimeoutError"))) {
        return { status: 408 };
      }
      return { status: 503 };
    } finally {
      clearTimeout(timer);
      if (eingabe.signal) eingabe.signal.removeEventListener("abort", aufExternAbbruch);
    }
  };
}
