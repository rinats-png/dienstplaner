/* ==========================================================================
   INTELLIGENCE — ENDPUNKT-URL-PRÜFUNG (HTTPS & SSRF-SCHUTZ, BE-02)

   Reine Hilfsfunktion ohne Netz, ohne Umgebungsvariablen und ohne Importe.
   Getrennt von `http-transport.mjs`, damit reine Statusmodule keine
   Transport- oder Gateway-Dateien in den Server-Importgraphen ziehen.
   ========================================================================== */

function istGesperrteIpv4Oktette(a, b, c, d) {
  if ([a, b, c, d].some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function ipv6ZuGliedern(host) {
  let normalisiert = host;
  const eingebettetV4 = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(normalisiert);
  if (eingebettetV4) {
    const oktette = eingebettetV4.slice(2).map(Number);
    if (oktette.some((x) => x > 255)) return null;
    const hoch = ((oktette[0] << 8) | oktette[1]).toString(16);
    const tief = ((oktette[2] << 8) | oktette[3]).toString(16);
    normalisiert = `${eingebettetV4[1]}${hoch}:${tief}`;
  }
  const doppelt = normalisiert.split("::");
  if (doppelt.length > 2) return null;
  let teile;
  if (doppelt.length === 2) {
    const links = doppelt[0] ? doppelt[0].split(":") : [];
    const rechts = doppelt[1] ? doppelt[1].split(":") : [];
    const fehlend = 8 - links.length - rechts.length;
    if (fehlend < 1) return null;
    teile = [...links, ...Array(fehlend).fill("0"), ...rechts];
  } else {
    teile = normalisiert.split(":");
  }
  if (teile.length !== 8) return null;
  const glieder = [];
  for (const teil of teile) {
    if (!/^[0-9a-f]{1,4}$/.test(teil)) return null;
    glieder.push(parseInt(teil, 16));
  }
  return glieder;
}

function istPrivateOderLokaleIp(hostRoh) {
  const host = String(hostRoh || "").replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, "");
  if (!host || host.includes("%")) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    return istGesperrteIpv4Oktette(Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4]));
  }
  if (host.includes(":")) {
    const g = ipv6ZuGliedern(host);
    if (!g) return true;
    // :: (unspecified), ::1 (loopback) und ::/96 (IPv4-compatible)
    if (g.slice(0, 6).every((x) => x === 0)) return true;
    // ::ffff:0:0/96 (IPv4-mapped IPv6, dezimal & hex)
    if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
      return istGesperrteIpv4Oktette(g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff);
    }
    // ::ffff:0:0:0/96 (IPv4-translated, RFC 2765)
    if (g.slice(0, 4).every((x) => x === 0) && g[4] === 0xffff && g[5] === 0) {
      return istGesperrteIpv4Oktette(g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff);
    }
    // NAT64 well-known (64:ff9b::/96) und local-use (64:ff9b:1::/48)
    if (g[0] === 0x0064 && g[1] === 0xff9b) {
      if (g[2] === 0x0001) return true;
      if (g.slice(2, 6).every((x) => x === 0)) {
        return istGesperrteIpv4Oktette(g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff);
      }
    }
    // Discard-Only (RFC 6666, 0100::/64)
    if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
    // Teredo (RFC 4380, 2001::/32), Benchmarking (RFC 5180, 2001:2::/48) und Dokumentation (RFC 3849, 2001:db8::/32)
    if (g[0] === 0x2001 && (g[1] === 0x0000 || (g[1] === 0x0002 && g[2] === 0x0000) || g[1] === 0x0db8)) return true;
    // 6to4 (2002::/16) — eingebettete IPv4 prüfen
    if (g[0] === 0x2002) {
      return istGesperrteIpv4Oktette(g[1] >> 8, g[1] & 0xff, g[2] >> 8, g[2] & 0xff);
    }
    // fc00::/7 (ULA: fc00..fdff), fe80::/10 (Link-Local: fe80..febf), ff00::/8 (Multicast)
    if ((g[0] & 0xfe00) === 0xfc00) return true;
    if ((g[0] & 0xffc0) === 0xfe80) return true;
    if ((g[0] & 0xff00) === 0xff00) return true;
    return false;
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
  const text = roh.trim();
  const rawHost = /^https:\/\/([^/?#:]+)(?::\d*)?(?:[/?#]|$)/i.exec(text)?.[1]?.toLowerCase() || "";
  if (/^(?:0x[0-9a-f]+|\d+|0[0-7]+\.[0-9.]+|\d+\.\d+)$/.test(rawHost)) return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return { ok: false, grund: "URL_UNGUELTIG" };
  }
  if (parsed.protocol !== "https:") return { ok: false, grund: "NUR_HTTPS" };
  if (parsed.username || parsed.password || /^https:\/\/[^/?#]*@/i.test(text)) return { ok: false, grund: "ZUGANGSDATEN_IN_URL" };
  if (parsed.search || parsed.hash || text.includes("?") || text.includes("#")) return { ok: false, grund: "QUERY_ODER_HASH_VERBOTEN" };
  if (istPrivateOderLokaleIp(parsed.hostname)) return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
}
