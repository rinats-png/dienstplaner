/* VPS-Messung: gemeinsame Bausteine (synthetische Werte, Argumente, Zeit- und Anfragehilfen). Keine Geheimnisse:
   Alle Werte hier sind ausgedachte Messwerte ohne Bezug zu irgendeiner Umgebung. */
import http from "node:http";
import { performance } from "node:perf_hooks";

export const SYNTHETISCH = Object.freeze({
  pfeffer: "pfeffer-nur-zum-pruefen-vps-messung-0123456789",
  admin: "mess-admin-vps-0123456789012345678901",
  feedGeheim: "mess-feed-geheim-0123456789abcdef",
  raum: "mess-vps",
});

/** Umgebung des Messservers (Container und lokaler Trockenlauf): ohne Netz, ohne Zustellung, ohne Aufräumlauf. */
export const SERVER_UMGEBUNG = Object.freeze({
  CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: SYNTHETISCH.pfeffer, CENTRIC_ADMIN: SYNTHETISCH.admin,
  CENTRIC_LAUSCHADRESSE: "127.0.0.1", CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1",
  CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
});

export const monatPlus = (mon, n) => { const [j, m] = mon.split("-").map(Number); const z = j * 12 + (m - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`; };

export function argumente(arg) {
  const wert = (n, v) => { const i = arg.indexOf(n); return i < 0 ? v : arg[i + 1]; };
  const hat = (n) => arg.includes(n);
  return { wert, hat };
}

export const perzentil = (werte, p) => {
  if (!werte.length) return null;
  const s = [...werte].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
};
export const runden = (x, n = 0) => (x === null || x === undefined ? null : Math.round(x * 10 ** n) / 10 ** n);
export const zaehlen = (l) => l.reduce((a, x) => ((a[x] = (a[x] || 0) + 1), a), {});
export const schlafen = (ms) => new Promise((r) => setTimeout(r, ms));

/** Anfrage-Funktion gegen host:port; jede Anfrage mit eigener Absenderadresse im Kopf (Server vertraut 127.0.0.1). */
export function anfrageFuer(host, port) {
  let ip = 0;
  return (pfad, { methode = "GET", token, rumpf, zeitgrenzeMs = 120000 } = {}) => new Promise((fertig) => {
    const text = rumpf === undefined ? null : Buffer.from(JSON.stringify(rumpf));
    ip = (ip + 1) % 60000;
    const t0 = performance.now();
    let aus = false;
    const r = http.request({ host, port, path: pfad, method: methode, agent: false, headers: { origin: `http://${host}:${port}`,
      "x-forwarded-for": `10.${(ip >> 8) & 255}.${ip & 255}.5`, ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(text ? { "content-type": "application/json", "content-length": text.length } : {}) } }, (a) => {
      const teile = [];
      a.on("data", (d) => teile.push(d));
      a.on("end", () => { const roh = Buffer.concat(teile); let daten = null; try { daten = JSON.parse(roh); } catch { /* kein JSON */ }
        fertig({ status: a.statusCode, ms: performance.now() - t0, bytes: roh.length, daten, retry: Number(a.headers["retry-after"]) || null }); });
      a.on("error", () => fertig({ status: "abbruch", ms: performance.now() - t0, bytes: 0, daten: null }));
    });
    r.setTimeout(zeitgrenzeMs, () => { aus = true; r.destroy(); });
    r.on("error", (e) => fertig({ status: aus ? "zeitgrenze" : (e.code || "abbruch"), ms: performance.now() - t0, bytes: 0, daten: null }));
    if (text) r.write(text);
    r.end();
  });
}
