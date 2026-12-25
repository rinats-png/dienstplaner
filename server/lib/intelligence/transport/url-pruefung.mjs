/* ==========================================================================
   INTELLIGENCE — ENDPUNKT-URL-PRÜFUNG (HTTPS & SSRF-SCHUTZ, BE-02)

   Reine Hilfsfunktion ohne Netz, ohne Umgebungsvariablen und ohne Importe.
   Getrennt von `http-transport.mjs`, damit reine Statusmodule keine
   Transport- oder Gateway-Dateien in den Server-Importgraphen ziehen.
   ========================================================================== */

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
