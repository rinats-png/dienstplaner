/* ==========================================================================
   ZAHLUNGSDIENSTLEISTER — ANBIETERUNABHÄNGIGER HTTPS-TRANSPORT-ADAPTER (66)

   Ergänzt `server/lib/zahlungsadapter.mjs` um einen separaten, fail-closed
   HTTPS-Transport-Adapter, ohne `zahlungsadapter.mjs` mit Netzcode zu belasten
   und ohne Live-Zahlungen oder Buchungen freizugeben:
     - LIVE_ZAHLUNG_FREIGEGEBEN = false und BUCHUNG_AKTIV = false bleiben hart.
     - Ohne `testModusNurPruefung: true` UND injiziertem `fetchFn` verweigern
       alle 8 Pflichtmethoden sofort mit `LIVE_GESPERRT` (0 Netzaufrufe).
     - `istMock` ist `true`, solange `LIVE_ZAHLUNG_FREIGEGEBEN === false`,
       damit `zahlungsadapterVertragPruefen` bestehen kann, ohne Live zu fingieren.
     - Keine Umgebungsvariablen (`process.env`), keine PSP-SDKs, keine
       Klartext-IBANs, BICs oder API-Schlüssel in Fehlern, Logs oder Audit.
     - HMAC-SHA256-Webhook-Prüfung mit Zeitfenster (Replay-Schutz) und
       konstanter Vergleichszeit (`timingSafeEqual`).
   ========================================================================== */

import { createHmac, timingSafeEqual } from "node:crypto";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ZAHLUNG_VERFAHREN,
  ADAPTER_FEHLERCODES,
  ibanNormalisieren,
  ibanMaskieren,
  auditDetailsBereinigen,
} from "./zahlungsadapter.mjs";

const PSP_STANDARD = Object.freeze({
  fristMs: 15_000,
  antwortBytesMax: 262_144,
  toleranzSek: 300,
  geheimnisMin: 24,
});

const HEADER_NAME_RE = /^[A-Za-z0-9-]+$/;
const HEX64_RE = /^[0-9a-f]{64}$/i;

function istGesperrteZielAdresse(hostRoh) {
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
    if (host.startsWith("::ffff:")) return istGesperrteZielAdresse(host.slice(7));
  }
  return false;
}

/**
 * Prüft eine PSP-Basis-URL strikt fail-closed (nur HTTPS, keine Credentials/Query/Hash/SSRF).
 * @param {unknown} roh
 * @returns {{ ok: true, url: string } | { ok: false, grund: string }}
 */
export function pspBasisUrlPruefen(roh) {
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
  if (istGesperrteZielAdresse(parsed.hostname)) return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
}

/**
 * Liefert ausschließlich Booleans und feste Statuscodes — nie Secrets oder URLs.
 * @param {Record<string, any>} [konfig]
 */
export function pspVerbindungStatus(konfig = {}) {
  const k = konfig && typeof konfig === "object" ? konfig : {};
  const urlOk = pspBasisUrlPruefen(k.basisUrl).ok;
  const schluesselOk = typeof k.apiSchluessel === "string" && k.apiSchluessel.trim().length >= PSP_STANDARD.geheimnisMin;
  const webhookOk = typeof k.webhookGeheimnis === "string" && k.webhookGeheimnis.trim().length >= PSP_STANDARD.geheimnisMin;
  const bereitFuerLive = Boolean(LIVE_ZAHLUNG_FREIGEGEBEN)
    && Boolean(BUCHUNG_AKTIV)
    && urlOk
    && schluesselOk
    && webhookOk;
  return Object.freeze({
    urlGueltig: urlOk,
    schluesselHinterlegt: schluesselOk,
    webhookGeheimnisHinterlegt: webhookOk,
    liveZahlungFreigegeben: LIVE_ZAHLUNG_FREIGEGEBEN,
    buchungAktiv: BUCHUNG_AKTIV,
    bereitFuerLive,
    code: bereitFuerLive ? "PSP_BEREIT" : ADAPTER_FEHLERCODES.LIVE_GESPERRT,
  });
}

/**
 * Prüft eine eingehende PSP-Webhook-Signatur (HMAC-SHA256 über `<zeitstempel>.<rohtext>`)
 * in konstanter Zeit und mit engem Replay-Zeitfenster. Gibt nie die Soll-Signatur zurück.
 * @param {{
 *   rohtext: string,
 *   signaturHeader: string,
 *   geheimnis: string,
 *   zeitstempelSek: number,
 *   jetztSek: number,
 *   toleranzSek?: number,
 * }} e
 */
export function webhookSignaturPruefen(e) {
  if (!e || typeof e !== "object") return { ok: false, grund: "EINGABE_UNGUELTIG" };
  if (typeof e.geheimnis !== "string" || e.geheimnis.trim().length < PSP_STANDARD.geheimnisMin) {
    return { ok: false, grund: "GEHEIMNIS_SCHWACH" };
  }
  if (typeof e.rohtext !== "string" || !e.rohtext.length) {
    return { ok: false, grund: "ROHTEXT_LEER" };
  }
  if (typeof e.signaturHeader !== "string" || !HEX64_RE.test(e.signaturHeader.trim())) {
    return { ok: false, grund: "SIGNATUR_FORMAT" };
  }
  const toleranz = Number.isInteger(e.toleranzSek) && e.toleranzSek >= 1 && e.toleranzSek <= 3600
    ? e.toleranzSek
    : PSP_STANDARD.toleranzSek;
  if (!Number.isFinite(e.zeitstempelSek) || !Number.isFinite(e.jetztSek)) {
    return { ok: false, grund: "ZEITSTEMPEL_UNGUELTIG" };
  }
  if (Math.abs(e.jetztSek - e.zeitstempelSek) > toleranz) {
    return { ok: false, grund: "ZEITFENSTER_ABGELAUFEN" };
  }
  const soll = createHmac("sha256", e.geheimnis)
    .update(`${e.zeitstempelSek}.${e.rohtext}`, "utf8")
    .digest("hex");
  const istBuf = Buffer.from(e.signaturHeader.trim().toLowerCase(), "hex");
  const sollBuf = Buffer.from(soll, "hex");
  if (istBuf.length !== sollBuf.length || !timingSafeEqual(istBuf, sollBuf)) {
    return { ok: false, grund: "SIGNATUR_UNGUELTIG" };
  }
  return { ok: true, grund: null };
}

function gesperrtErgebnis() {
  return {
    ok: false,
    code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
    fehler: "Live-Zahlungsverkehr ist gesperrt.",
    buchungAktiv: BUCHUNG_AKTIV,
    liveZahlungFreigegeben: LIVE_ZAHLUNG_FREIGEGEBEN,
  };
}

function textBereinigt(wert, max = 120) {
  if (typeof wert !== "string") return null;
  const s = wert.trim();
  return s.length > 0 && s.length <= max ? s : null;
}

/**
 * Entfernt Geheimfelder, Klartext-IBANs und BICs rekursiv vor Rückgabe/Audit.
 * @param {unknown} wert
 * @param {string} geheimnis
 */
function sicherBereinigen(wert, geheimnis) {
  const sauber = auditDetailsBereinigen(wert);
  if (!geheimnis) return sauber;
  const json = JSON.stringify(sauber);
  if (!json || !json.includes(geheimnis)) return sauber;
  return JSON.parse(json.split(geheimnis).join("[ENTFERNT]"));
}

/**
 * Erzeugt einen anbieterunabhängigen PSP-HTTPS-Adapter gemäß `ADAPTER_PFLICHTMETHODEN`.
 * Solange `LIVE_ZAHLUNG_FREIGEGEBEN === false`, läuft ein HTTP-Aufruf ausschließlich bei
 * explizitem `testModusNurPruefung: true` UND injiziertem `fetchFn`.
 * @param {{
 *   anbieterId?: string,
 *   basisUrl?: string,
 *   apiSchluessel?: string,
 *   authKopf?: string,
 *   fristMs?: number,
 *   antwortBytesMax?: number,
 *   fetchFn?: typeof fetch,
 *   testModusNurPruefung?: boolean,
 *   audit?: (e: Record<string, any>) => void,
 * }} [o]
 */
export function erzeugePspHttpAdapter(o = {}) {
  const cfg = o && typeof o === "object" ? o : {};
  const anbieterId = textBereinigt(cfg.anbieterId, 80) || "psp-http-neutral";
  const urlPruef = pspBasisUrlPruefen(cfg.basisUrl);
  const apiSchluessel = typeof cfg.apiSchluessel === "string" ? cfg.apiSchluessel.trim() : "";
  const customHeader = typeof cfg.authKopf === "string" ? cfg.authKopf.trim() : "";
  const fristMs = Number.isInteger(cfg.fristMs) && cfg.fristMs >= 50 && cfg.fristMs <= 60_000
    ? cfg.fristMs
    : PSP_STANDARD.fristMs;
  const antwortBytesMax = Number.isInteger(cfg.antwortBytesMax) && cfg.antwortBytesMax >= 64
    ? cfg.antwortBytesMax
    : PSP_STANDARD.antwortBytesMax;
  const hatFetchFn = typeof cfg.fetchFn === "function";
  const testAktiv = cfg.testModusNurPruefung === true && hatFetchFn;
  const liveErlaubt = Boolean(LIVE_ZAHLUNG_FREIGEGEBEN) && Boolean(BUCHUNG_AKTIV);
  const darfAufrufen = (liveErlaubt || testAktiv) && urlPruef.ok && apiSchluessel.length >= PSP_STANDARD.geheimnisMin;
  const fetchImpl = hatFetchFn ? cfg.fetchFn : globalThis.fetch;
  const auditFn = typeof cfg.audit === "function" ? cfg.audit : null;

  function protokollieren(aktion, ergebnis) {
    if (!auditFn) return;
    auditFn(sicherBereinigen({
      aktion,
      anbieterId,
      ok: ergebnis && ergebnis.ok === true,
      code: ergebnis && typeof ergebnis.code === "string" ? ergebnis.code : null,
      modus: testAktiv ? "test_http" : "mock",
    }, apiSchluessel));
  }

  async function senden(aktion, methode, pfad, { body = undefined, idempotenzKey = null } = {}) {
    if (!darfAufrufen) {
      const g = gesperrtErgebnis();
      protokollieren(aktion, g);
      return g;
    }
    const header = {
      accept: "application/json",
    };
    if (body !== undefined) header["content-type"] = "application/json; charset=utf-8";
    if (customHeader && HEADER_NAME_RE.test(customHeader)) {
      header[customHeader] = apiSchluessel;
    } else {
      header.authorization = `Bearer ${apiSchluessel}`;
    }
    const idem = textBereinigt(idempotenzKey, 128);
    if (idem) header["idempotency-key"] = idem;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new DOMException("Frist", "TimeoutError")), fristMs);
    if (timer.unref) timer.unref();
    try {
      const res = await fetchImpl(`${urlPruef.url}${pfad}`, {
        method: methode,
        headers: header,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal: ctrl.signal,
      });
      if (!res || !Number.isInteger(res.status)) {
        const erg = { ok: false, code: "PSP_NICHT_VERFUEGBAR", fehler: "Zahlungsdienstleister nicht erreichbar." };
        protokollieren(aktion, erg);
        return erg;
      }
      const text = await res.text();
      if (Buffer.byteLength(text, "utf8") > antwortBytesMax) {
        const erg = { ok: false, code: "PSP_ANTWORT_ZU_GROSS", fehler: "Antwort zu groß." };
        protokollieren(aktion, erg);
        return erg;
      }
      if (res.status < 200 || res.status > 299) {
        const erg = { ok: false, code: `PSP_HTTP_${res.status}`, fehler: "Anfrage vom Zahlungsdienstleister abgewiesen." };
        protokollieren(aktion, erg);
        return erg;
      }
      let daten = {};
      if (text.trim()) {
        try {
          daten = JSON.parse(text);
        } catch {
          const erg = { ok: false, code: "PSP_ANTWORT_UNGUELTIG", fehler: "Antwort nicht lesbar." };
          protokollieren(aktion, erg);
          return erg;
        }
      }
      const erg = sicherBereinigen({ ok: true, daten }, apiSchluessel);
      protokollieren(aktion, erg);
      return erg;
    } catch {
      const erg = {
        ok: false,
        code: ctrl.signal.aborted ? "PSP_ZEITUEBERSCHREITUNG" : "PSP_NICHT_VERFUEGBAR",
        fehler: "Zahlungsdienstleister nicht erreichbar.",
      };
      protokollieren(aktion, erg);
      return erg;
    } finally {
      clearTimeout(timer);
    }
  }

  function eingabeMitIbanPruefen(eingabe, aktion) {
    if (!eingabe || typeof eingabe !== "object") {
      const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ungültige Eingabe." };
      protokollieren(aktion, f);
      return { ok: false, antwort: f };
    }
    const iban = ibanNormalisieren(eingabe.iban);
    if (!iban) {
      const f = { ok: false, code: ADAPTER_FEHLERCODES.IBAN_UNGUELTIG, fehler: "Ungültige IBAN." };
      protokollieren(aktion, f);
      return { ok: false, antwort: f };
    }
    return { ok: true, iban, ibanMaskiert: ibanMaskieren(iban) };
  }

  return Object.freeze({
    anbieterId,
    name: "PSP HTTPS-Adapter (anbieterneutral)",
    istMock: !LIVE_ZAHLUNG_FREIGEGEBEN,
    modus: testAktiv ? "test_http" : "mock",
    unterstuetzteVerfahren: ZAHLUNG_VERFAHREN,
    buchungAktiv: BUCHUNG_AKTIV,
    liveZahlungFreigegeben: LIVE_ZAHLUNG_FREIGEGEBEN,

    async mandatErstellen(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("mandatErstellen", g);
        return g;
      }
      const check = eingabeMitIbanPruefen(eingabe, "mandatErstellen");
      if (!check.ok) return check.antwort;
      const body = {
        mandantId: eingabe.mandantId,
        iban: check.iban,
        bic: eingabe.bic ?? null,
        schema: eingabe.schema || "CORE",
        sequenztyp: eingabe.sequenztyp || "FRST",
      };
      return senden("mandatErstellen", "POST", "/mandate", {
        body,
        idempotenzKey: eingabe.idempotenzSchluessel,
      });
    },

    async mandatAktivieren(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("mandatAktivieren", g);
        return g;
      }
      const id = textBereinigt(eingabe && eingabe.mandatId, 80);
      if (!id) return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Mandatskennung fehlt." };
      return senden("mandatAktivieren", "POST", `/mandate/${encodeURIComponent(id)}/aktivieren`, {
        body: { mandantId: eingabe.mandantId ?? null },
        idempotenzKey: eingabe.idempotenzSchluessel,
      });
    },

    async mandatWiderrufen(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("mandatWiderrufen", g);
        return g;
      }
      const id = textBereinigt(eingabe && eingabe.mandatId, 80);
      if (!id) return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Mandatskennung fehlt." };
      return senden("mandatWiderrufen", "POST", `/mandate/${encodeURIComponent(id)}/widerrufen`, {
        body: { grund: textBereinigt(eingabe.grund, 120) || "widerruf" },
        idempotenzKey: eingabe.idempotenzSchluessel,
      });
    },

    async mandatPruefen(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("mandatPruefen", g);
        return g;
      }
      const id = textBereinigt(eingabe && eingabe.mandatId, 80);
      if (!id) return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Mandatskennung fehlt." };
      return senden("mandatPruefen", "GET", `/mandate/${encodeURIComponent(id)}`);
    },

    async vorabankuenigungErstellen(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("vorabankuenigungErstellen", g);
        return g;
      }
      const id = textBereinigt(eingabe && eingabe.mandatId, 80);
      if (!id || !Number.isInteger(eingabe.betragCent) || eingabe.betragCent < 1) {
        return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Angaben unvollständig." };
      }
      return senden("vorabankuenigungErstellen", "POST", `/mandate/${encodeURIComponent(id)}/vorankuendigungen`, {
        body: {
          betragCent: eingabe.betragCent,
          einzugsdatum: eingabe.einzugsdatum,
          waehrung: eingabe.waehrung || "EUR",
        },
        idempotenzKey: eingabe.idempotenzSchluessel,
      });
    },

    async einzugAnstossen(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("einzugAnstossen", g);
        return g;
      }
      const id = textBereinigt(eingabe && eingabe.mandatId, 80);
      if (!id || !Number.isInteger(eingabe.betragCent) || eingabe.betragCent < 1) {
        return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Angaben unvollständig." };
      }
      return senden("einzugAnstossen", "POST", "/einzuege", {
        body: {
          mandatId: id,
          vorankuendigungId: eingabe.vorankuendigungId ?? null,
          betragCent: eingabe.betragCent,
          waehrung: eingabe.waehrung || "EUR",
        },
        idempotenzKey: eingabe.idempotenzSchluessel,
      });
    },

    async ereignisVerarbeiten(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("ereignisVerarbeiten", g);
        return g;
      }
      return senden("ereignisVerarbeiten", "POST", "/ereignisse", {
        body: sicherBereinigen(eingabe, apiSchluessel),
        idempotenzKey: eingabe && eingabe.ereignisId,
      });
    },

    async zahlungZuordnen(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("zahlungZuordnen", g);
        return g;
      }
      return senden("zahlungZuordnen", "POST", "/zuordnungen", {
        body: sicherBereinigen(eingabe, apiSchluessel),
      });
    },
  });
}
