/* ==========================================================================
   SURGE-W87 — `W79 #2` + `W81`

   1. `ocrZielPruefen` (über `leseSidecarKonfig` & `erzeugeSidecarAdapterHook`):
      Hex-, Dezimal-, Oktal- und Kurzformen von Loopback-IPs (z. B. `0x7f000001`,
      `2130706433`, `0177.0.0.1`, `127.1`) werden konsistent zu `clamavZielPruefen`
      strikt abgewiesen (`ocrKonfiguriert: false, ocrFehler: true`).
   2. `tagVon` (`server/lib/urlaubsfristen.mjs`):
      Exakte ISO-Prüfung (`YYYY-MM-DD` oder gültiger ISO-Zeitstempel mit `T`);
      Zeichenketten mit Nachsatz wie `"2026-01-01abc"` oder kaputtem `T`-Teil
      liefern strikt `null` statt still per `slice(0, 10)` gekürzt zu werden.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  SIDECAR_KONFIG_ENV,
  SIDECAR_CODES,
  leseSidecarKonfig,
  erzeugeSidecarAdapterHook,
} from "../server/lib/intelligence/lokal-dokument/sidecar.mjs";
import { tagVon } from "../server/lib/urlaubsfristen.mjs";

const ALTERNATIVE_LOOPBACK_HOSTS = [
  "0x7f000001",
  "0x7F000001",
  "0x7f.0.0.1",
  "0x7f.0x0.0x0.0x1",
  "2130706433",
  "0177.0.0.1",
  "0177.0000.0000.0001",
  "017700000001",
  "127.1",
  "127.0.1",
  "127.000.000.001",
  "127.0.0.1.",
  "localhost.",
  "[::1]",
];

describe("SURGE-W87 W79 #2 — ocrZielPruefen Loopback-IP-Normalisierung", () => {
  it("weist hex/dezimal/oktal/kurz Loopback-Hosts in OCR-URLs konsistent zu ClamAV ab", () => {
    for (const host of ALTERNATIVE_LOOPBACK_HOSTS) {
      const clamKonfig = leseSidecarKonfig({
        [SIDECAR_KONFIG_ENV.clamavHost]: host,
      });
      expect(clamKonfig.clamavKonfiguriert, `ClamAV sollte ${host} abweisen`).toBe(false);
      expect(clamKonfig.clamavFehler, `ClamAV sollte Fehler für ${host} setzen`).toBe(true);

      for (const url of [
        `http://${host}:8080/ocr`,
        `http://${host}/ocr`,
        `http://${host}`,
      ]) {
        const ocrKonfig = leseSidecarKonfig({
          [SIDECAR_KONFIG_ENV.ocrUrl]: url,
        });
        expect(ocrKonfig.ocrKonfiguriert, `OCR sollte ${url} abweisen`).toBe(false);
        expect(ocrKonfig.ocrFehler, `OCR sollte Fehler für ${url} setzen`).toBe(true);
        expect(ocrKonfig.ocrUrl, url).toBeNull();
        expect(ocrKonfig.ocrHealthUrl, url).toBeNull();
      }
    }
  });

  it("meldet UNGUELTIGES_ZIEL beim Sidecar-Hook für alternative Loopback-Schreibweisen", async () => {
    let ocrAufrufe = 0;
    const hook = erzeugeSidecarAdapterHook({
      konfig: { ocrUrl: "http://0x7f000001:8080/ocr" },
      ocrAusfuehrer: async () => {
        ocrAufrufe += 1;
        return { format: "text", inhalt: "verboten" };
      },
    });
    const erg = await hook.extrahiereDokument({
      mime: "application/pdf",
      bytes: Buffer.from("%PDF-1.4\n%%EOF\n", "latin1"),
    });
    expect(erg.verwendet).toBe(false);
    expect(erg.rueckfall).toBe(true);
    expect(erg.sidecarCode).toBe(SIDECAR_CODES.UNGUELTIGES_ZIEL);
    expect(ocrAufrufe).toBe(0);
  });

  it("erlaubt weiterhin exakt die freigegebenen internen OCR-Hosts", () => {
    for (const [url, erwartetUrl, erwartetHealth] of [
      ["http://ocr-lokal:8080/ocr", "http://ocr-lokal:8080/ocr", "http://ocr-lokal:8080/health"],
      ["http://OCR-LOKAL:8080/ocr", "http://ocr-lokal:8080/ocr", "http://ocr-lokal:8080/health"],
      ["http://centric-dok-ocr-lokal:8080/ocr", "http://centric-dok-ocr-lokal:8080/ocr", "http://centric-dok-ocr-lokal:8080/health"],
      ["http://127.0.0.1:8080/ocr", "http://127.0.0.1:8080/ocr", "http://127.0.0.1:8080/health"],
      ["http://localhost:8080/ocr", "http://localhost:8080/ocr", "http://localhost:8080/health"],
      ["http://127.0.0.1", "http://127.0.0.1/", "http://127.0.0.1/health"],
    ]) {
      const k = leseSidecarKonfig({ [SIDECAR_KONFIG_ENV.ocrUrl]: url });
      expect(k.ocrKonfiguriert, url).toBe(true);
      expect(k.ocrFehler, url).toBe(false);
      expect(k.ocrUrl, url).toBe(erwartetUrl);
      expect(k.ocrHealthUrl, url).toBe(erwartetHealth);
    }
  });
});

describe("SURGE-W87 W81 — urlaubsfristen.mjs tagVon strenge ISO-Prüfung", () => {
  it("weist Datumsstrings mit Müll-Nachsatz oder ungültigem T-Teil ab", () => {
    for (const ung of [
      "2026-01-01abc",
      "2026-01-01 ",
      "2026-01-01Z",
      "2026-01-01 12:00:00",
      "2026-01-01x12:00:00Z",
      "2026-01-01T",
      "2026-01-01Tnot-a-date",
      "2026-01-01T10:00:00Zabc",
      "2026-01-01T25:00:00Z",
      "2026-01-01T10:60:00Z",
      "2026-02-30",
      "2026-02-30T10:00:00.000Z",
      "",
      null,
      undefined,
      20260101,
    ]) {
      expect(tagVon(ung), `tagVon(${String(ung)}) sollte null sein`).toBeNull();
    }
  });

  it("akzeptiert gültiges YYYY-MM-DD und gültige volle ISO-Zeitstempel mit T", () => {
    expect(tagVon("2026-01-01")).toBe("2026-01-01");
    expect(tagVon("2024-02-29")).toBe("2024-02-29");
    expect(tagVon("2026-01-01T12:00:00Z")).toBe("2026-01-01");
    expect(tagVon("2026-01-01T12:00:00.000Z")).toBe("2026-01-01");
    expect(tagVon("2027-12-31T23:30:00.000Z")).toBe("2028-01-01");
    expect(tagVon("2026-06-15T22:30:00+00:00")).toBe("2026-06-16");
    expect(tagVon("2026-06-15T10:00:00+02:00")).toBe("2026-06-15");
  });
});
