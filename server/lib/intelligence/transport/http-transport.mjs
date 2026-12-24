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

function istPrivateOderLokaleIp(hostRoh) {
  const host = hostRoh.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (v4.slice(1).some((x) => Number(x) > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (host.includes(":")) {
    if (host === "::" || host === "::1") return true;
    if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) return true;
    if (host.startsWith("::ffff:")) {
      return istPrivateOderLokaleIp(host.slice(7));
    }
  }
  return false;
}

/**
 * Prüft eine ausgehende Endpunkt-URL strikt fail-closed gegen Nicht-HTTPS,
 * eingebettete Zugangsdaten, Query/Hash sowie SSRF-Ziele.
 * @param {unknown} roh
 * @returns {{ ok: true, url: string } | { ok: false, grund: string }}
 */
export function basisUrlPruefen(roh) {
  if (typeof roh !== "string" || !roh.trim()) return { ok: false, grund: "URL_LEER" };
  let parsed;
  try {
    parsed = new URL(roh.trim());
  } catch {
    return { ok: false, grund: "URL_UNGUELTIG" };
  }
  if (parsed.protocol !== "https:") return { ok: false, grund: "NUR_HTTPS" };
  if (parsed.username || parsed.password) return { ok: false, grund: "ZUGANGSDATEN_IN_URL" };
  if (parsed.search || parsed.hash) return { ok: false, grund: "QUERY_ODER_HASH_VERBOTEN" };
  if (istPrivateOderLokaleIp(parsed.hostname)) return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
}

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
  const geparst = jsonParsenSicher(text);
  if (geparst && ("text" in geparst || "bausteine" in geparst)) {
    const aus = {};
    if ("text" in geparst) aus.text = geparst.text;
    if ("bausteine" in geparst) aus.bausteine = geparst.bausteine;
    return aus;
  }
  if (typeof text === "string" && text.trim().length > 0) {
    return { text };
  }
  return null;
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
  if (roh === undefined || roh === null) return undefined;
  if (roh === "laenge" || roh === "max_tokens" || roh === "length" || roh === "MAX_TOKENS") return "laenge";
  if (roh === "stop" || roh === "end_turn" || roh === "STOP") return "stop";
  if (roh === "ende") return "ende";
  return undefined;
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
    const cand = Array.isArray(daten.candidates) ? daten.candidates[0] : null;
    const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
    const text = parts.filter((p) => p && typeof p === "object" && typeof p.text === "string").map((p) => p.text).join("\n");
    const ausgabe = ausgabeAusText(text);
    if (!ausgabe) return null;
    const u = daten.usageMetadata && typeof daten.usageMetadata === "object" ? daten.usageMetadata : {};
    const basisEin = ganzeZahlOderNull(u.promptTokenCount) || 0;
    const cached = ganzeZahlOderNull(u.cachedContentTokenCount) || 0;
    const basisAus = ganzeZahlOderNull(u.candidatesTokenCount);
    const thoughts = ganzeZahlOderNull(u.thoughtsTokenCount) || 0;
    const ausgabeToken = basisAus !== null ? basisAus + thoughts : (thoughts > 0 ? thoughts : undefined);
    const abbruch = abbruchNormieren(cand ? cand.finishReason : undefined);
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
      if (!rohJson) return { status: 502 };
      const normiert = antwortNormieren(protokoll, rohJson);
      if (!normiert) return { status: 502 };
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
