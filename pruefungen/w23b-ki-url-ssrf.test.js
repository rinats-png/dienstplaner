/* ==========================================================================
   W23b — KI-TRANSPORT SSRF-HÄRTUNG (url-pruefung.mjs, BE-02 Follow-up)
   Prüft `basisUrlPruefen`, `erzeugeHttpTransport` und `geminiLaufzeitStatus`
   gegen IPv4-mapped-IPv6-Bypasses (Hex, Dezimal, Langform), Zone-IDs,
   ::/96, fc00::/7, fe80::/10, ff00::/8, NAT64, 6to4, sämtliche gesperrten
   IPv4-Sonderbereiche, lokale Hostnamen sowie öffentliche Positivbeispiele.
   0 echte Netzaufrufe, 0 echte API-Schlüssel.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { basisUrlPruefen } from "../server/lib/intelligence/transport/url-pruefung.mjs";
import { erzeugeHttpTransport } from "../server/lib/intelligence/transport/http-transport.mjs";
import {
  GEMINI_ENV_NAMEN,
  geminiLaufzeitStatus,
} from "../server/lib/intelligence/transport/gemini-status.mjs";

const SYNTH_SCHLUESSEL = ["dummy", "test", "ki", "w23b", "0".repeat(14)].join("-");

describe("W23b KI-URL SSRF-Härtung (url-pruefung.mjs)", () => {
  it("sperrt IPv4-mapped und IPv4-translated IPv6 in Dezimal-, Hex- und Langform", () => {
    const gesperrteMapped = [
      // Loopback 127.0.0.0/8
      "https://[::ffff:127.0.0.1]/v1",
      "https://[::ffff:7f00:1]/v1",
      "https://[::ffff:7f00:0001]/v1",
      "https://[::ffff:7fff:fffe]/v1",
      "https://[0:0:0:0:0:ffff:7f00:1]/v1",
      "https://[0000:0000:0000:0000:0000:ffff:127.0.0.1]/v1",
      "https://[::FFFF:7F00:1]/v1",
      // Unspecified 0.0.0.0/8
      "https://[::ffff:0.0.0.0]/v1",
      "https://[::ffff:0:0]/v1",
      "https://[::ffff:0:1]/v1",
      "https://[::ffff:0.255.255.255]/v1",
      // Privat 10/8, 172.16/12, 192.168/16
      "https://[::ffff:10.0.0.1]/v1",
      "https://[::ffff:a00:1]/v1",
      "https://[::ffff:aff:ffff]/v1",
      "https://[::ffff:172.16.0.1]/v1",
      "https://[::ffff:ac10:1]/v1",
      "https://[::ffff:ac1f:ffff]/v1",
      "https://[::ffff:192.168.1.1]/v1",
      "https://[::ffff:c0a8:101]/v1",
      "https://[::ffff:c0a8:ffff]/v1",
      // Link-Local 169.254/16 (Cloud-Metadaten)
      "https://[::ffff:169.254.169.254]/latest/meta-data",
      "https://[::ffff:a9fe:a9fe]/latest/meta-data",
      // CGNAT 100.64/10
      "https://[::ffff:100.64.0.1]/v1",
      "https://[::ffff:6440:1]/v1",
      "https://[::ffff:647f:ffff]/v1",
      // IETF Protocol Assignments 192.0.0/24
      "https://[::ffff:192.0.0.1]/v1",
      "https://[::ffff:c000:1]/v1",
      // TEST-NET-1/2/3
      "https://[::ffff:192.0.2.1]/v1",
      "https://[::ffff:c000:201]/v1",
      "https://[::ffff:198.51.100.1]/v1",
      "https://[::ffff:c633:6401]/v1",
      "https://[::ffff:203.0.113.1]/v1",
      "https://[::ffff:cb00:7101]/v1",
      // Benchmarking 198.18/15
      "https://[::ffff:198.18.0.1]/v1",
      "https://[::ffff:c612:1]/v1",
      "https://[::ffff:198.19.255.255]/v1",
      "https://[::ffff:c613:ffff]/v1",
      // Multicast 224/4
      "https://[::ffff:224.0.0.1]/v1",
      "https://[::ffff:e000:1]/v1",
      "https://[::ffff:efff:ffff]/v1",
      // Reserved 240/4 inkl. Broadcast
      "https://[::ffff:240.0.0.1]/v1",
      "https://[::ffff:f000:1]/v1",
      "https://[::ffff:255.255.255.255]/v1",
      "https://[::ffff:ffff:ffff]/v1",
      // IPv4-translated ::ffff:0:0:0/96
      "https://[::ffff:0:127.0.0.1]/v1",
      "https://[::ffff:0:a9fe:a9fe]/v1",
      "https://[::ffff:0:7f00:1]/v1",
    ];

    for (const url of gesperrteMapped) {
      expect(basisUrlPruefen(url), url).toEqual({ ok: false, grund: "ZIEL_NICHT_ERLAUBT" });
    }
  });

  it("sperrt Zone-IDs in IPv6-URLs fail-closed", () => {
    const zoneUrls = [
      "https://[fe80::1%25eth0]/v1",
      "https://[fe80::1%eth0]/v1",
      "https://[2606:2800:220:1:248:1893:25c8:1946%25eth0]/v1",
      "https://[::1%25lo]/v1",
    ];

    for (const url of zoneUrls) {
      expect(basisUrlPruefen(url).ok, url).toBe(false);
    }
  });

  it("sperrt sämtliche direkten und URL-normalisierten gesperrten IPv4-Sonderbereiche", () => {
    const gesperrteIpv4 = [
      "https://0.0.0.0/v1",
      "https://0.1.2.3/v1",
      "https://10.0.0.1/v1",
      "https://10.255.255.254/v1",
      "https://100.64.0.0/v1",
      "https://100.127.255.255/v1",
      "https://127.0.0.1/v1",
      "https://127.0.0.1./v1",
      "https://127.255.255.254/v1",
      "https://169.254.169.254/latest",
      "https://172.16.0.0/v1",
      "https://172.31.255.255/v1",
      "https://192.0.0.0/v1",
      "https://192.0.0.255/v1",
      "https://192.0.2.1/v1",
      "https://192.168.0.1/v1",
      "https://198.18.0.1/v1",
      "https://198.19.255.255/v1",
      "https://198.51.100.1/v1",
      "https://203.0.113.1/v1",
      "https://224.0.0.1/v1",
      "https://239.255.255.255/v1",
      "https://240.0.0.1/v1",
      "https://255.255.255.255/v1",
      // Nicht-kanonische IPv4-Schreibweisen (Node URL-Parser normalisiert diese)
      "https://2130706433/v1",
      "https://0x7f000001/v1",
      "https://0177.0.0.1/v1",
      "https://127.1/v1",
      "https://2852039166/latest",
    ];

    for (const url of gesperrteIpv4) {
      expect(basisUrlPruefen(url), url).toEqual({ ok: false, grund: "ZIEL_NICHT_ERLAUBT" });
    }
  });

  it("sperrt ::/96, fc00::/7, fe80::/10, ff00::/8, NAT64, 6to4-Privat und lokale Hostnamen", () => {
    const gesperrteIpv6UndHosts = [
      // Unspecified, Loopback & ::/96 IPv4-compatible
      "https://[::]/v1",
      "https://[::1]/v1",
      "https://[0:0:0:0:0:0:0:0]/v1",
      "https://[0:0:0:0:0:0:0:1]/v1",
      "https://[::127.0.0.1]/v1",
      "https://[::7f00:1]/v1",
      "https://[::10.0.0.1]/v1",
      "https://[::8.8.8.8]/v1",
      "https://[::808:808]/v1",
      // ULA fc00::/7 (fc00..fdff)
      "https://[fc00::1]/v1",
      "https://[fcff:ffff::1]/v1",
      "https://[fd00::1]/v1",
      "https://[fdff:ffff::1]/v1",
      // Link-Local fe80::/10 (fe80..febf)
      "https://[fe80::1]/v1",
      "https://[fe81::1]/v1",
      "https://[fe9f::1]/v1",
      "https://[fea0::1]/v1",
      "https://[febf:ffff::1]/v1",
      // Multicast ff00::/8
      "https://[ff00::1]/v1",
      "https://[ff02::1]/v1",
      "https://[ff0e::1]/v1",
      "https://[ffff::1]/v1",
      // NAT64 well-known (64:ff9b::/96) privat & local-use (64:ff9b:1::/48)
      "https://[64:ff9b::127.0.0.1]/v1",
      "https://[64:ff9b::7f00:1]/v1",
      "https://[64:ff9b::a9fe:a9fe]/v1",
      "https://[64:ff9b::10.0.0.1]/v1",
      "https://[64:ff9b:1::1]/v1",
      "https://[64:ff9b:1:2::3]/v1",
      // 6to4 (2002::/16) mit eingebetteter privater/reservierter IPv4
      "https://[2002:7f00:1::1]/v1",
      "https://[2002:a9fe:a9fe::1]/v1",
      "https://[2002:c0a8:101::1]/v1",
      "https://[2002:0a00:0001::1]/v1",
      // Lokale Hostnamen (auch mit schließendem Punkt)
      "https://localhost/v1",
      "https://localhost./v1",
      "https://api.localhost/v1",
      "https://api.localhost./v1",
      "https://dienst.local/v1",
      "https://dienst.local./v1",
      "https://vault.internal/v1",
      "https://vault.internal./v1",
    ];

    for (const url of gesperrteIpv6UndHosts) {
      expect(basisUrlPruefen(url), url).toEqual({ ok: false, grund: "ZIEL_NICHT_ERLAUBT" });
    }
  });

  it("lässt öffentliche HTTPS-Hosts, öffentliche IPs und Blockgrenzen außerhalb der Sperrbereiche zu", () => {
    const erlaubte = [
      ["https://europe-west3-aiplatform.googleapis.com/v1/", "https://europe-west3-aiplatform.googleapis.com/v1"],
      ["https://generativelanguage.googleapis.com/v1beta", "https://generativelanguage.googleapis.com/v1beta"],
      ["https://beispiel.example/v1/messages/", "https://beispiel.example/v1/messages"],
      ["https://93.184.216.34/v1", "https://93.184.216.34/v1"],
      ["https://100.63.255.255/v1", "https://100.63.255.255/v1"],
      ["https://100.128.0.0/v1", "https://100.128.0.0/v1"],
      ["https://172.15.255.255/v1", "https://172.15.255.255/v1"],
      ["https://172.32.0.0/v1", "https://172.32.0.0/v1"],
      ["https://192.0.1.1/v1", "https://192.0.1.1/v1"],
      ["https://192.0.3.1/v1", "https://192.0.3.1/v1"],
      ["https://192.167.255.255/v1", "https://192.167.255.255/v1"],
      ["https://192.169.0.1/v1", "https://192.169.0.1/v1"],
      ["https://198.17.255.255/v1", "https://198.17.255.255/v1"],
      ["https://198.20.0.0/v1", "https://198.20.0.0/v1"],
      ["https://198.51.99.1/v1", "https://198.51.99.1/v1"],
      ["https://198.51.101.1/v1", "https://198.51.101.1/v1"],
      ["https://203.0.112.1/v1", "https://203.0.112.1/v1"],
      ["https://203.0.114.1/v1", "https://203.0.114.1/v1"],
      ["https://223.255.255.255/v1", "https://223.255.255.255/v1"],
      ["https://[::ffff:93.184.216.34]/v1", "https://[::ffff:5db8:d822]/v1"],
      ["https://[::ffff:5db8:d822]/v1", "https://[::ffff:5db8:d822]/v1"],
      ["https://[64:ff9b::93.184.216.34]/v1", "https://[64:ff9b::5db8:d822]/v1"],
      ["https://[2002:5db8:d822::1]/v1", "https://[2002:5db8:d822::1]/v1"],
      ["https://[2606:2800:220:1:248:1893:25c8:1946]/v1", "https://[2606:2800:220:1:248:1893:25c8:1946]/v1"],
      ["https://[2001:4860:4860::8888]/v1", "https://[2001:4860:4860::8888]/v1"],
      ["https://[fbff::1]/v1", "https://[fbff::1]/v1"],
      ["https://[fe7f::1]/v1", "https://[fe7f::1]/v1"],
      ["https://[fec0::1]/v1", "https://[fec0::1]/v1"],
    ];

    for (const [eingabe, erwartet] of erlaubte) {
      expect(basisUrlPruefen(eingabe), eingabe).toEqual({ ok: true, url: erwartet });
    }
  });

  it("erhält bestehende Fehlercodes für leere/ungültige URLs, Nicht-HTTPS, Zugangsdaten und Query/Hash", () => {
    expect(basisUrlPruefen("")).toEqual({ ok: false, grund: "URL_LEER" });
    expect(basisUrlPruefen("   ")).toEqual({ ok: false, grund: "URL_LEER" });
    expect(basisUrlPruefen(null)).toEqual({ ok: false, grund: "URL_LEER" });
    expect(basisUrlPruefen("keine-url")).toEqual({ ok: false, grund: "URL_UNGUELTIG" });
    expect(basisUrlPruefen("http://beispiel.example/v1")).toEqual({ ok: false, grund: "NUR_HTTPS" });
    expect(basisUrlPruefen("https://user:pass@beispiel.example/v1")).toEqual({ ok: false, grund: "ZUGANGSDATEN_IN_URL" });
    expect(basisUrlPruefen("https://beispiel.example/v1?x=1")).toEqual({ ok: false, grund: "QUERY_ODER_HASH_VERBOTEN" });
    expect(basisUrlPruefen("https://beispiel.example/v1#frag")).toEqual({ ok: false, grund: "QUERY_ODER_HASH_VERBOTEN" });
  });

  it("erzeugeHttpTransport und geminiLaufzeitStatus lehnen Bypass-URLs ohne jeden fetch-Aufruf ab", () => {
    const bypassZiele = [
      "https://[::ffff:127.0.0.1]/v1",
      "https://[::ffff:7f00:1]/v1",
      "https://[::ffff:a9fe:a9fe]/latest",
      "https://[fe81::1]/v1",
      "https://[ff02::1]/v1",
      "https://[::127.0.0.1]/v1",
      "https://[64:ff9b::a9fe:a9fe]/v1",
      "https://[64:ff9b:1::1]/v1",
      "https://[2002:7f00:1::1]/v1",
    ];

    for (const url of bypassZiele) {
      let aufrufe = 0;
      expect(() => erzeugeHttpTransport({
        basisUrl: url,
        fetchFn: async () => {
          aufrufe += 1;
          return new Response(JSON.stringify({}), { status: 200 });
        },
      }), url).toThrow("TRANSPORT_URL_UNGUELTIG");
      expect(aufrufe, url).toBe(0);

      const status = geminiLaufzeitStatus({
        [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
        [GEMINI_ENV_NAMEN.schluessel]: SYNTH_SCHLUESSEL,
        [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
        [GEMINI_ENV_NAMEN.projekt]: "centric-prod-synth-01",
        [GEMINI_ENV_NAMEN.region]: "europe-west3",
        [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-24",
        [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "100",
        [GEMINI_ENV_NAMEN.basisUrl]: url,
      });
      expect(status.bereit, url).toBe(false);
      expect(status.fehlend, url).toContain("BASIS_URL_UNGUELTIG");
    }
  });
});
