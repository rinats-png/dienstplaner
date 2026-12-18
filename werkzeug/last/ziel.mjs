/* ==========================================================================
   W182 (F25, docs/acc45/F25-LASTABNAHME.md §4) — ZIEL DES NETZCLIENTS FÜR DIE LASTABNAHME

   Der Lastclient spricht genau EINE Instanz an, und nur eine Wegwerfinstanz. Drei Schritte, jeder gibt ein
   Ergebnis aus, das nur dieses Modul erzeugen kann (WeakSet, eingefroren):
     zielPruefen(url, {bestaetigung, loopbackPorts})  →  zielAufloesen(ziel, {lookup})  →  netzClient(token)

   - Sperrliste: centric-dienstplanung.de samt jeder Unterdomain (app., www., …) — immer abgelehnt, auch mit
     Bestätigung. Ein Name, der nur ähnlich aussieht, ist keine Unterdomain, braucht aber wie jeder Name die Marke.
   - Wegwerf-Marke: Der erste Namensteil beginnt mit „wegwerf-“ (z. B. wegwerf-last-150.example.org). Rohe
     IP-Adressen, Zugangsdaten in der URL, Pfade und andere Schemata als https werden abgelehnt.
   - Bestätigung: Der Ausführende tippt den Hostnamen ein zweites Mal (--bestaetigung=<host>).
   - Loopback (127.0.0.1, ::1, localhost) ist STANDARDMÄSSIG AUS. Über einen SSH-Tunnel oder auf dem VPS selbst
     erreicht Loopback die Produktion. Nur mit ausdrücklicher Port-Allowlist (loopbackPorts, CLI --loopback-port),
     ausdrücklichem Port in der URL und Bestätigung „host:port“; dann auch http.
   - Proxy: Ist HTTP_PROXY, HTTPS_PROXY, ALL_PROXY (jede Schreibweise) oder NODE_USE_ENV_PROXY gesetzt oder steht
     --use-env-proxy in execArgv bzw. NODE_OPTIONS, wird abgebrochen: Ein Proxy löst selbst auf und verbindet selbst.
   - DNS: Vor dem Lauf werden Ziel und Produktion EINMAL aufgelöst. Zeigt das Ziel auf eine Adresse der Produktion,
     oder ist eines von beiden nicht auflösbar, gibt es keinen Lauf (fail-closed).
   - Bindung (gegen DNS-Rebinding/TOCTOU): Der Client löst nie neu auf. Jede Verbindung geht über einen eigenen
     http(s)-Agenten mit `lookup`, der nur die geprüften Adressen liefert und sie dabei erneut gegen die beim Auflösen
     gesehenen Adressen der Produktion prüft. TLS prüft das Zertifikat weiter gegen den Namen.
     (Abweichung vom Review-Vorschlag „undici-Agent“: undici ist keine Abhängigkeit des Repos; node:http(s) mit
     `lookup` bindet genauso und braucht keine neue Abhängigkeit. Der globale fetch-Dispatcher wird nicht benutzt.)
   - Client: nur /api/… und /gesund, keine Umleitungen (3xx zählt als Fehler und wird nicht verfolgt).
   - Netzfehler (ENETUNREACH, ECONNREFUSED, ECONNRESET, Zeitüberschreitung, …) werfen nicht: Die Antwort ist Status 0
     mit `fehler` samt Code; der Aufrufer entscheidet (netz-lauf.mjs: Exit ≠ 0 mit Meldung, kein Absturz).
   - TESTHAKEN (W184): lookup, env, execArgv und anfrage gibt es NUR für Tests, nur unter dem Symbol
     Symbol.for("centric.last.testhaken") in den Optionen, und nur, wenn der Prozess unter Vitest läuft
     (process.env.VITEST). Als gewöhnliche Optionen werden sie abgewiesen. Der Lauf selbst setzt keinen davon.
   ========================================================================== */
import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { performance } from "node:perf_hooks";

export const SPERR_DOMAINS = Object.freeze(["centric-dienstplanung.de"]);
/** Namen, deren Adressen das Ziel nie teilen darf. */
export const SPERR_NAMEN = Object.freeze(["centric-dienstplanung.de", "app.centric-dienstplanung.de"]);
export const WEGWERF_MARKE = /^wegwerf-[a-z0-9-]*[a-z0-9]$/;
const LOOPBACK = new Map([["127.0.0.1", "127.0.0.1"], ["[::1]", "::1"], ["localhost", "127.0.0.1"]]);

/* Nur dieses Modul legt Ergebnisse in diese Mengen; ein nachgebautes oder kopiertes Objekt ist nicht darin. */
const GEPRUEFT = new WeakSet();
const AUFGELOEST = new WeakSet();

const nein = (grund) => ({ ok: false, grund });
const ohnePunkt = (h) => String(h || "").toLowerCase().replace(/\.+$/, "");
const ohneKlammern = (h) => String(h).replace(/^\[|\]$/g, "");

/** Liegt der Name in der Sperrliste (gleich oder Unterdomain)? */
export function gesperrt(host) {
  const h = ohnePunkt(host);
  return SPERR_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`));
}

/**
 * Grund, warum die Umgebung einen Proxy benutzen könnte — oder null.
 * @param {Record<string, string | undefined>} [env] @param {string[]} [execArgv]
 */
export function proxyGrund(env = process.env, execArgv = process.execArgv) {
  for (const [k, v] of Object.entries(env || {})) {
    if (v === undefined || v === "") continue;
    if (/^(https?|all)_proxy$/i.test(k) || /^node_use_env_proxy$/i.test(k)) return `Proxy-Umgebung gesetzt (${k})`;
  }
  if ((execArgv || []).some((a) => /^--use-env-proxy\b/.test(a))) return "Proxy-Schalter --use-env-proxy in execArgv";
  const no = Object.entries(env || {}).find(([k]) => /^node_options$/i.test(k));
  if (no && /--use-env-proxy\b/.test(String(no[1]))) return "Proxy-Schalter --use-env-proxy in NODE_OPTIONS";
  return null;
}

const HAKEN = Symbol.for("centric.last.testhaken");
const HAKEN_NAMEN = ["lookup", "env", "execArgv", "anfrage"];
/** Testhaken aus den Optionen — nur unter Vitest; als gewöhnliche Optionen abgewiesen. */
function testhaken(o) {
  if (o && HAKEN_NAMEN.some((k) => Object.prototype.hasOwnProperty.call(o, k)))
    throw new Error(`${HAKEN_NAMEN.join("/")} sind Testhaken und keine Optionen des Laufs`);
  const h = o && o[HAKEN];
  if (!h) return {};
  if (!process.env.VITEST) throw new Error("Testhaken gelten nur in Tests (Vitest)");
  return h;
}

const fertig = (o, menge) => { const f = Object.freeze(o); menge.add(f); return f; };

/**
 * @param {string} url  Basis der Instanz, z. B. https://wegwerf-last-150.example.org
 * @param {{bestaetigung?: string, loopbackPorts?: number[]}} [o]
 */
export function zielPruefen(url, o = {}) {
  let u;
  try { u = new URL(String(url || "")); } catch { return nein("keine gültige URL"); }
  const host = ohnePunkt(u.hostname);
  if (gesperrt(host)) return nein(`Produktion (Sperrliste ${SPERR_DOMAINS.join(", ")}) — nie ein Lastziel`);
  if (u.username || u.password) return nein("Zugangsdaten in der URL");
  if ((u.pathname && u.pathname !== "/") || u.search || u.hash) return nein("nur die Basis der Instanz, ohne Pfad");
  if (LOOPBACK.has(host) || isIP(ohneKlammern(host)) && /^(127\.|::1$|0\.0\.0\.0$|::$)/.test(ohneKlammern(host))) {
    const ports = Array.isArray(o.loopbackPorts) ? o.loopbackPorts.map(Number) : [];
    if (!LOOPBACK.has(host)) return nein("Loopback nur als 127.0.0.1, [::1] oder localhost");
    if (!ports.length) return nein("Loopback ist ohne ausdrückliche Freigabe aus (--loopback-port=<port>) — ein Tunnel oder der VPS selbst erreicht die Produktion");
    if (u.protocol !== "http:" && u.protocol !== "https:") return nein("Schema nicht erlaubt");
    if (!u.port) return nein("Loopback nur mit ausdrücklichem Port in der URL");
    if (!ports.includes(Number(u.port))) return nein(`Loopback-Port ${u.port} ist nicht freigegeben`);
    if (ohnePunkt(o.bestaetigung) !== `${host}:${u.port}`) return nein("Loopback-Bestätigung fehlt oder stimmt nicht (--bestaetigung=<host>:<port>)");
    return fertig({ ok: true, basis: u.origin, host, loopback: true }, GEPRUEFT);
  }
  if (u.protocol !== "https:") return nein("nur https");
  if (isIP(ohneKlammern(host))) return nein("rohe IP-Adresse — eine Wegwerfinstanz braucht einen Namen mit Marke");
  const erster = host.split(".")[0];
  if (!WEGWERF_MARKE.test(erster) || !host.includes(".")) return nein("keine Wegwerfinstanz (erster Namensteil muss mit „wegwerf-“ beginnen)");
  if (ohnePunkt(o.bestaetigung) !== host) return nein("Bestätigung fehlt oder stimmt nicht (--bestaetigung=<hostname>)");
  return fertig({ ok: true, basis: u.origin, host, loopback: false }, GEPRUEFT);
}

/**
 * Löst Ziel und gesperrte Namen EINMAL auf. Teilen sie eine Adresse, oder ist eines nicht auflösbar: abgelehnt.
 * Ergebnis: ein eingefrorenes Token mit den geprüften Adressen — nur so entsteht ein netzClient.
 * @param {any} ziel  Ergebnis von zielPruefen
 * @param {object} [o]  nur Testhaken (siehe Kopf)
 */
export async function zielAufloesen(ziel, o = {}) {
  const h = testhaken(o);
  const proxy = proxyGrund(h.env ?? process.env, h.execArgv ?? process.execArgv);
  if (proxy) return nein(`${proxy} — der Proxy löste selbst auf und verbände selbst`);
  if (!ziel || !GEPRUEFT.has(ziel)) return nein("kein Ergebnis von zielPruefen");
  if (ziel.loopback) {
    return fertig({ ok: true, basis: ziel.basis, host: ziel.host, loopback: true,
      adressen: Object.freeze([LOOPBACK.get(ziel.host)]), produktion: Object.freeze([]) }, AUFGELOEST);
  }
  const lookup = h.lookup || ((n) => dnsLookup(n, { all: true }));
  const adressen = async (h) => {
    try { return new Set((await lookup(h)).map((a) => String(a.address)).filter((a) => isIP(a))); } catch { return new Set(); }
  };
  const zielAdr = await adressen(ziel.host);
  if (!zielAdr.size) return nein(`Ziel ${ziel.host} nicht auflösbar`);
  const prod = new Set();
  for (const n of SPERR_NAMEN) {
    const p = await adressen(n);
    if (!p.size) return nein(`${n} nicht auflösbar — ohne Vergleich mit der Produktion kein Lauf`);
    for (const a of p) prod.add(a);
    for (const a of zielAdr) if (p.has(a)) return nein(`Ziel zeigt auf eine Adresse der Produktion (${n})`);
  }
  return fertig({ ok: true, basis: ziel.basis, host: ziel.host, loopback: false,
    adressen: Object.freeze([...zielAdr]), produktion: Object.freeze([...prod]) }, AUFGELOEST);
}

/**
 * `lookup` für net.connect: liefert nur die geprüften Adressen des Tokens, nur für dessen Namen, und prüft sie erneut
 * gegen die Adressen der Produktion. Löst nie selbst auf.
 * @param {{host: string, adressen: readonly string[], produktion: readonly string[]}} t
 */
export function gebundenerLookup(t) {
  const name = ohneKlammern(ohnePunkt(t.host));
  const prod = new Set(t.produktion || []);
  return (hostname, options, cb) => {
    if (typeof options === "function") { cb = options; options = {}; }
    const fehler = (m) => cb(Object.assign(new Error(m), { code: "ENOTFOUND" }));
    if (ohneKlammern(ohnePunkt(hostname)) !== name) return fehler(`Verbindung zu ${hostname} nicht erlaubt (gebunden an ${t.host})`);
    const liste = [...(t.adressen || [])];
    if (!liste.length || liste.some((a) => !isIP(a))) return fehler("keine geprüfte Adresse");
    if (liste.some((a) => prod.has(a))) return fehler("gebundene Adresse gehört zur Produktion — abgebrochen");
    const fam = options && (options.family === 4 || options.family === 6) ? options.family : 0;
    const passend = liste.filter((a) => !fam || isIP(a) === fam);
    if (!passend.length) return fehler(`keine geprüfte IPv${fam}-Adresse`);
    if (options && options.all) return cb(null, passend.map((address) => ({ address, family: isIP(address) })));
    return cb(null, passend[0], isIP(passend[0]));
  };
}

/** Standardweg: node:http(s) mit eigenem Agenten (kein globaler Agent, kein Proxy) und gebundenem lookup. */
function anfrageMit(agent) {
  return (opts, rumpf) => new Promise((res, rej) => {
    const mod = opts.protocol === "https:" ? https : http;
    const req = mod.request({ ...opts, agent }, (r) => {
      const teile = [];
      r.on("data", (b) => teile.push(b));
      r.on("end", () => (r.complete ? res({ status: r.statusCode || 0, text: Buffer.concat(teile).toString("utf8") })
        : rej(Object.assign(new Error("Antwort abgebrochen"), { code: "ECONNRESET" }))));
      r.on("error", rej);
      r.on("aborted", () => rej(Object.assign(new Error("Antwort abgebrochen"), { code: "ECONNRESET" })));
    });
    req.on("error", rej);
    req.on("socket", (s) => s.on("error", () => { /* über req gemeldet; hier nur, damit kein unbehandelter Fehler bleibt */ }));
    req.setTimeout(120000, () => req.destroy(Object.assign(new Error("Zeitüberschreitung"), { code: "ETIMEDOUT" })));
    if (rumpf !== undefined) req.write(rumpf);
    req.end();
  });
}

const PFAD = /^\/(api\/[A-Za-z0-9/_-]*|gesund)(\?[A-Za-z0-9=&_.-]*)?$/;

/**
 * Ein Client, der nur das aufgelöste Ziel anspricht, verbunden nur mit dessen geprüften Adressen.
 * @param {any} token  Ergebnis von zielAufloesen (nicht nachbaubar)
 * @param {object} [o]  nur Testhaken (siehe Kopf)
 */
export function netzClient(token, o = {}) {
  const haken = testhaken(o);
  if (!token || token.ok !== true || !AUFGELOEST.has(token)) throw new Error("Kein Ziel aus zielAufloesen — der Client bestätigt sich nicht selbst");
  const env = haken.env ?? process.env, argv = haken.execArgv ?? process.execArgv;
  const proxy0 = proxyGrund(env, argv);
  if (proxy0) throw new Error(`${proxy0} — abgebrochen`);
  const basis = new URL(token.basis);
  const lookup = gebundenerLookup(token);
  const Agent = basis.protocol === "https:" ? https.Agent : http.Agent;
  const agent = new Agent({ keepAlive: true, maxSockets: 256, lookup });
  const anfrage = haken.anfrage || anfrageMit(agent);
  /**
   * @param {string} pfad  /api/… oder /gesund
   * @param {{methode?: string, token?: string, rumpf?: any}} [a]
   */
  async function ruf(pfad, { methode = "GET", token: sitzung, rumpf } = {}) {
    if (typeof pfad !== "string" || !PFAD.test(pfad) || pfad.includes("..")) throw new Error(`Pfad nicht erlaubt: ${pfad}`);
    const url = new URL(pfad, token.basis);
    if (url.origin !== token.basis) throw new Error("Anfrage verlässt das Ziel");
    const proxy = proxyGrund(env, argv);
    if (proxy) throw new Error(`${proxy} — abgebrochen`);
    /** @type {Record<string,string>} */
    const h = { origin: token.basis };
    if (sitzung) h.authorization = `Bearer ${sitzung}`;
    const text = rumpf === undefined ? undefined : JSON.stringify(rumpf);
    if (text !== undefined) { h["content-type"] = "application/json"; h["content-length"] = String(Buffer.byteLength(text)); }
    const t0 = performance.now();
    try {
      const r = await anfrage({ protocol: url.protocol, hostname: ohneKlammern(url.hostname), port: url.port || undefined,
        path: url.pathname + url.search, method: methode, headers: h, lookup, servername: isIP(ohneKlammern(url.hostname)) ? undefined : url.hostname }, text);
      if (r.status >= 300 && r.status < 400) return { status: 0, ms: performance.now() - t0, fehler: `Umleitung ${r.status} nicht verfolgt`, d: null, bytes: 0 };
      let d = null; try { d = JSON.parse(r.text); } catch { /* kein JSON */ }
      return { status: r.status, ms: performance.now() - t0, d, bytes: r.text.length };
    } catch (e) {
      const code = e && e.code ? String(e.code) : "";
      const text = String(e && e.message || e).slice(0, 200);
      return { status: 0, ms: performance.now() - t0, fehler: code && !text.includes(code) ? `${code} ${text}` : text, d: null, bytes: 0 };
    }
  }
  return { basis: token.basis, ruf, schliessen: () => agent.destroy() };
}
