/* ==========================================================================
   W182 (F25, docs/acc45/F25-LASTABNAHME.md §4) — ZIEL DES NETZCLIENTS FÜR DIE LASTABNAHME

   Der Lastclient spricht genau EINE Instanz an, und nur eine Wegwerfinstanz:
   - Sperrliste: centric-dienstplanung.de samt jeder Unterdomain (app., www., …) — immer abgelehnt, auch mit
     Bestätigung. Ein Name, der nur ähnlich aussieht, ist keine Unterdomain, braucht aber wie jeder Name die Marke.
   - Wegwerf-Marke: Der erste Namensteil beginnt mit „wegwerf-“ (z. B. wegwerf-last-150.example.org). Rohe
     IP-Adressen, Zugangsdaten in der URL, Pfade und andere Schemata als https werden abgelehnt. Ausnahme ist
     Loopback (127.0.0.1, ::1, localhost) für lokale Proben, dort auch http.
   - Bestätigung: Der Ausführende tippt den Hostnamen ein zweites Mal (--bestaetigung=<host>). Kein Tippfehler,
     keine verwechselte Zeile aus der Shell-Historie.
   - DNS: Vor dem Lauf werden Ziel und Produktion aufgelöst. Zeigt das Ziel auf eine Adresse der Produktion, oder ist
     eines von beiden nicht auflösbar, gibt es keinen Lauf (fail-closed).
   - Client: Jede Anfrage geht an die geprüfte Basis, nur auf /api/… und /gesund, ohne Umleitungen
     (redirect: manual; 3xx zählt als Fehler und wird nicht verfolgt).
   ========================================================================== */
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { performance } from "node:perf_hooks";

export const SPERR_DOMAINS = Object.freeze(["centric-dienstplanung.de"]);
/** Namen, deren Adressen das Ziel nie teilen darf. */
export const SPERR_NAMEN = Object.freeze(["centric-dienstplanung.de", "app.centric-dienstplanung.de"]);
export const WEGWERF_MARKE = /^wegwerf-[a-z0-9-]*[a-z0-9]$/;
const LOOPBACK = new Set(["127.0.0.1", "::1", "[::1]", "localhost"]);

const nein = (grund) => ({ ok: false, grund });
const ohnePunkt = (h) => String(h || "").toLowerCase().replace(/\.+$/, "");

/** Liegt der Name in der Sperrliste (gleich oder Unterdomain)? */
export function gesperrt(host) {
  const h = ohnePunkt(host);
  return SPERR_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`));
}

/**
 * @param {string} url  Basis der Instanz, z. B. https://wegwerf-last-150.example.org
 * @param {{bestaetigung?: string}} [o]
 * @returns {{ok: true, basis: string, host: string, loopback: boolean} | {ok: false, grund: string}}
 */
export function zielPruefen(url, o = {}) {
  let u;
  try { u = new URL(String(url || "")); } catch { return nein("keine gültige URL"); }
  const host = ohnePunkt(u.hostname);
  if (gesperrt(host)) return nein(`Produktion (Sperrliste ${SPERR_DOMAINS.join(", ")}) — nie ein Lastziel`);
  if (u.username || u.password) return nein("Zugangsdaten in der URL");
  if ((u.pathname && u.pathname !== "/") || u.search || u.hash) return nein("nur die Basis der Instanz, ohne Pfad");
  const loopback = LOOPBACK.has(host);
  if (loopback) {
    if (u.protocol !== "http:" && u.protocol !== "https:") return nein("Schema nicht erlaubt");
    return { ok: true, basis: u.origin, host, loopback: true };
  }
  if (u.protocol !== "https:") return nein("nur https (außer Loopback)");
  if (isIP(host.replace(/^\[|\]$/g, ""))) return nein("rohe IP-Adresse — eine Wegwerfinstanz braucht einen Namen mit Marke");
  const erster = host.split(".")[0];
  if (!WEGWERF_MARKE.test(erster) || !host.includes(".")) return nein("keine Wegwerfinstanz (erster Namensteil muss mit „wegwerf-“ beginnen)");
  if (ohnePunkt(o.bestaetigung) !== host) return nein("Bestätigung fehlt oder stimmt nicht (--bestaetigung=<hostname>)");
  return { ok: true, basis: u.origin, host, loopback: false };
}

/**
 * Löst Ziel und gesperrte Namen auf. Teilen sie eine Adresse, oder ist eines nicht auflösbar: abgelehnt.
 * @param {string} host
 * @param {{lookup?: (h: string) => Promise<Array<{address: string}>>}} [o]
 */
export async function zielAufloesen(host, o = {}) {
  const lookup = o.lookup || ((h) => dnsLookup(h, { all: true }));
  const adressen = async (h) => { try { return new Set((await lookup(h)).map((a) => a.address)); } catch { return new Set(); } };
  const ziel = await adressen(host);
  if (!ziel.size) return nein(`Ziel ${host} nicht auflösbar`);
  for (const n of SPERR_NAMEN) {
    const p = await adressen(n);
    if (!p.size) return nein(`${n} nicht auflösbar — ohne Vergleich mit der Produktion kein Lauf`);
    for (const a of ziel) if (p.has(a)) return nein(`Ziel zeigt auf eine Adresse der Produktion (${n})`);
  }
  return { ok: true, adressen: [...ziel] };
}

const PFAD = /^\/(api\/[A-Za-z0-9/_-]*|gesund)(\?[A-Za-z0-9=&_.-]*)?$/;

/**
 * Ein Client, der nur das geprüfte Ziel anspricht.
 * @param {ReturnType<typeof zielPruefen>} ziel
 * @param {{fetch?: typeof fetch}} [o]
 */
export function netzClient(ziel, o = {}) {
  if (!ziel || ziel.ok !== true || !ziel.basis) throw new Error("Kein geprüftes Ziel");
  const nochmal = zielPruefen(ziel.basis, { bestaetigung: ziel.host });
  if (!nochmal.ok || nochmal.basis !== ziel.basis) throw new Error(`Ziel abgelehnt: ${nochmal.ok ? "verändert" : nochmal.grund}`);
  const holen = o.fetch || fetch;
  /**
   * @param {string} pfad  /api/… oder /gesund
   * @param {{methode?: string, token?: string, rumpf?: any}} [a]
   */
  async function ruf(pfad, { methode = "GET", token, rumpf } = {}) {
    if (typeof pfad !== "string" || !PFAD.test(pfad) || pfad.includes("..")) throw new Error(`Pfad nicht erlaubt: ${pfad}`);
    const url = new URL(pfad, ziel.basis);
    if (url.origin !== ziel.basis) throw new Error("Anfrage verlässt das Ziel");
    /** @type {Record<string,string>} */
    const h = { origin: ziel.basis };
    if (token) h.authorization = `Bearer ${token}`;
    if (rumpf !== undefined) h["content-type"] = "application/json";
    const t0 = performance.now();
    try {
      const r = await holen(url.href, { method: methode, headers: h, redirect: "manual",
        body: rumpf === undefined ? undefined : JSON.stringify(rumpf) });
      if (r.status >= 300 && r.status < 400) return { status: 0, ms: performance.now() - t0, fehler: `Umleitung ${r.status} nicht verfolgt`, d: null, bytes: 0 };
      const text = await r.text();
      let d = null; try { d = JSON.parse(text); } catch { /* kein JSON */ }
      return { status: r.status, ms: performance.now() - t0, d, bytes: text.length };
    } catch (e) {
      return { status: 0, ms: performance.now() - t0, fehler: String(e && e.message || e), d: null, bytes: 0 };
    }
  }
  return { basis: ziel.basis, ruf };
}
