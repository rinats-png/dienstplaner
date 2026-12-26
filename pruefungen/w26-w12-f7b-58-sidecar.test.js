/* ==========================================================================
   W26-W12 — F7B / 58 FEHL-02-A: ISOLIERTE SIDECAR-COMPOSE-OVERLAY-PRÜFUNG
   & FAIL-CLOSED SIDECAR-ADAPTER-HOOK

   Prüft:
     1. `deploy/compose.dok-lokal.yml`: internes Netz `dok-isoliert`
        (`internal: true`, 0 Egress), `clamav` (GPL-2.0) und `ocr-lokal`
        (`tesseract` + `poppler`) mit `read_only: true`, `cap_drop: [ALL]`,
        `no-new-privileges:true`, strikten `mem_limit`/`cpus`/`pids_limit`,
        0 Host-Ports, Digest-Pins, `pull_policy: never` und G3-Lesbarkeit.
     2. `ALTPLAN_UPLOAD_AN` bleibt `false`; `.env.example` aktiviert nichts.
     3. `leseSidecarKonfig` & `erzeugeSidecarAdapterHook`: strikte interne
        Allowlist, fail-closed Rückfall auf `lokal_struktur` (`clamavAktiv: false`)
        mit klarem Hinweis ohne laufenden Daemon, echter Loopback-INSTREAM-Test
        (sauber, befall, Tiefenverteidigung, ungültige Antwort) & OCR-Sidecar.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import net from "node:net";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";
import {
  PRUEFART_LOKAL_STRUKTUR,
  SIDECAR_KONFIG_ENV,
  SIDECAR_CODES,
  SIDECAR_RUECKFALL_HINWEIS,
  leseSidecarKonfig,
  erzeugeSidecarAdapterHook,
  MIME_CSV,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { vorlageUnlesbar } from "../werkzeug/release-pruefung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OVERLAY_PFAD = path.join(WURZEL, "deploy", "compose.dok-lokal.yml");
const BASIS_COMPOSE_PFAD = path.join(WURZEL, "deploy", "compose.yml");
const ENV_EXAMPLE_PFAD = path.join(WURZEL, ".env.example");

const SAUBER_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF", "latin1");
const AKTIV_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/OpenAction<</S/JavaScript/JS(x)>>>>endobj\n%%EOF", "latin1");

function serviceBlock(yamlText, serviceName) {
  const teile = yamlText.split(/^services:\s*$/m);
  expect(teile.length).toBeGreaterThanOrEqual(2);
  const zeilen = teile[1].split(/^networks:\s*$/m)[0].split("\n");
  const start = zeilen.findIndex((z) => z === `  ${serviceName}:`);
  expect(start, `Service ${serviceName} fehlt`).toBeGreaterThanOrEqual(0);
  let ende = zeilen.length;
  for (let i = start + 1; i < zeilen.length; i += 1) {
    if (/^ {2}[a-zA-Z0-9_-]+:\s*$/.test(zeilen[i])) {
      ende = i;
      break;
    }
  }
  return zeilen.slice(start + 1, ende).join("\n");
}

function networksBlock(yamlText) {
  const teile = yamlText.split(/^networks:\s*$/m);
  expect(teile.length).toBeGreaterThanOrEqual(2);
  return teile[1];
}

const serverZumAufraeumen = [];
afterEach(async () => {
  while (serverZumAufraeumen.length > 0) {
    const s = serverZumAufraeumen.pop();
    await new Promise((resolve) => s.close(() => resolve()));
  }
});

function starteFakeClamd(antwortFn) {
  return new Promise((resolve) => {
    const srv = net.createServer((sock) => {
      const puffer = [];
      sock.on("data", (chunk) => {
        puffer.push(chunk);
        const alles = Buffer.concat(puffer);
        if (alles.subarray(0, 10).toString("latin1") === "zINSTREAM\0" && alles.length >= 14) {
          let off = 10;
          while (off + 4 <= alles.length) {
            const len = alles.readUInt32BE(off);
            off += 4;
            if (len === 0) {
              sock.end(antwortFn(alles));
              return;
            }
            if (off + len > alles.length) return;
            off += len;
          }
        }
      });
    });
    serverZumAufraeumen.push(srv);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      resolve({ host: "127.0.0.1", port: addr.port });
    });
  });
}

function holeGeschlossenenPort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

function starteFakeOcr(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(handler);
    serverZumAufraeumen.push(srv);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      resolve(`http://127.0.0.1:${addr.port}/ocr`);
    });
  });
}

describe("FEHL-02-A: deploy/compose.dok-lokal.yml Struktur & Härtung", () => {
  const overlay = readFileSync(OVERLAY_PFAD, "utf8");
  const basisCompose = readFileSync(BASIS_COMPOSE_PFAD, "utf8");
  const envExample = readFileSync(ENV_EXAMPLE_PFAD, "utf8");

  it("definiert internes Netz dok-isoliert (internal: true, 0 Egress) und 0 Host-Ports", () => {
    const netz = networksBlock(overlay);
    expect(netz).toMatch(/^ {2}dok-isoliert:\s*\n {4}internal:\s*true\b/m);
    expect(overlay).not.toMatch(/^\s*ports\s*:/m);
    expect(overlay).not.toMatch(/^\s*expose\s*:/m);
    expect(overlay).not.toMatch(/^\s*network_mode\s*:/m);
    expect(overlay).not.toMatch(/^\s*privileged\s*:\s*true/m);
    expect(vorlageUnlesbar(overlay, "compose")).toEqual([]);
  });

  it("härtet clamav und ocr-lokal mit read_only, cap_drop ALL, Limits und Digest-Pins", () => {
    const clam = serviceBlock(overlay, "clamav");
    const ocr = serviceBlock(overlay, "ocr-lokal");
    const web = serviceBlock(overlay, "centric-dp-web");

    for (const [name, blk, digestVar] of [
      ["clamav", clam, "CLAMAV_DIGEST"],
      ["ocr-lokal", ocr, "OCR_LOKAL_DIGEST"],
    ]) {
      expect(blk, `${name} image digest`).toMatch(new RegExp(`^ {4}image:\\s+\\S+@\\$\\{${digestVar}:\\?[^}]+\\}$`, "m"));
      expect(blk, `${name} pull_policy`).toMatch(/^ {4}pull_policy:\s*never$/m);
      expect(blk, `${name} read_only`).toMatch(/^ {4}read_only:\s*true$/m);
      expect(blk, `${name} cap_drop ALL`).toMatch(/^ {4}cap_drop:\s*\n {6}-\s*ALL$/m);
      expect(blk, `${name} no-new-privileges`).toMatch(/^ {4}security_opt:\s*\n {6}-\s*no-new-privileges:true$/m);
      expect(blk, `${name} non-root user`).toMatch(/^ {4}user:\s*"[1-9]\d*:[1-9]\d*"$/m);
      expect(blk, `${name} mem_limit`).toMatch(/^ {4}mem_limit:\s*\d+[mg]$/m);
      expect(blk, `${name} memswap_limit`).toMatch(/^ {4}memswap_limit:\s*\d+[mg]$/m);
      expect(blk, `${name} cpus`).toMatch(/^ {4}cpus:\s*"[0-9.]+"$/m);
      expect(blk, `${name} pids_limit`).toMatch(/^ {4}pids_limit:\s*\d+$/m);
      expect(blk, `${name} nur dok-isoliert`).toMatch(/^ {4}networks:\s*\n {6}-\s*dok-isoliert\s*$/m);
      expect(blk, `${name} kein proxy-Netz`).not.toMatch(/-\s*proxy\b/);
      expect(blk, `${name} kein Host-Port`).not.toMatch(/ports\s*:/);
      expect(blk, `${name} kein latest`).not.toMatch(/:latest\b/i);
    }

    expect(clam).toMatch(/CLAMAV_NO_FRESHCLAM:\s*"true"/);
    expect(clam).toMatch(/\.\/clamav-db:\/var\/lib\/clamav:ro/);
    expect(ocr).toMatch(/OMP_THREAD_LIMIT:\s*"1"/);
    expect(ocr).toMatch(/TESSERACT_LANG:\s*"deu"/);
    expect(web).toMatch(/^ {4}networks:\s*\n {6}-\s*proxy\s*\n {6}-\s*dok-isoliert\s*$/m);
    const envMatches = web.match(/^ {4}environment:\s*$/gm) || [];
    expect(envMatches).toHaveLength(1);
    const envBlock = web.split(/^ {4}environment:\s*$/m)[1].split(/^ {4}[a-zA-Z0-9_-]+:/m)[0];
    const envZeilen = envBlock.split("\n").filter((z) => z.trim() !== "");
    expect(envZeilen).toEqual([
      '      CENTRIC_ALTPLAN_CLAMAV_HOST: "clamav"',
      '      CENTRIC_ALTPLAN_CLAMAV_PORT: "3310"',
      '      CENTRIC_ALTPLAN_OCR_URL: "http://ocr-lokal:8080/ocr"',
    ]);
    expect(web).not.toMatch(/ALTPLAN_UPLOAD_AN|CENTRIC_ALTPLAN_UPLOAD_LOKAL|SECRET|TOKEN|PASSWORD|PASSWORT|API_KEY/i);
  });

  it("lässt ALTPLAN_UPLOAD_AN=false, Basis-deploy/compose.yml-Pins und .env.example-Vorgaben unangetastet", () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    expect(basisCompose).toContain("ghcr.io/rinats-png/dienstplaner@${IMAGE_DIGEST:?IMAGE_DIGEST fehlt");
    expect(basisCompose).toContain("pull_policy: never");
    for (const key of [
      "CLAMAV_DIGEST",
      "OCR_LOKAL_DIGEST",
      SIDECAR_KONFIG_ENV.clamavHost,
      SIDECAR_KONFIG_ENV.clamavPort,
      SIDECAR_KONFIG_ENV.ocrUrl,
    ]) {
      expect(envExample).toMatch(new RegExp(`^#\\s*${key}=`, "m"));
      expect(envExample).not.toMatch(new RegExp(`^\\s*${key}=`, "m"));
    }
  });
});

describe("FEHL-02-A: Sidecar-Adapter-Hook (strikt fail-closed & Pure-Node-Rückfall)", () => {
  it("leseSidecarKonfig erlaubt nur interne Ziele und weist externe URLs/Hosts/Ports ab", () => {
    expect(leseSidecarKonfig({})).toMatchObject({
      konfiguriert: false,
      clamavKonfiguriert: false,
      ocrKonfiguriert: false,
      clamavFehler: false,
      ocrFehler: false,
    });

    expect(leseSidecarKonfig({
      [SIDECAR_KONFIG_ENV.clamavHost]: "clamav",
      [SIDECAR_KONFIG_ENV.clamavPort]: "3310",
      [SIDECAR_KONFIG_ENV.ocrUrl]: "http://ocr-lokal:8080/ocr",
    })).toMatchObject({
      konfiguriert: true,
      clamavHost: "clamav",
      clamavPort: 3310,
      ocrUrl: "http://ocr-lokal:8080/ocr",
      clamavFehler: false,
      ocrFehler: false,
    });

    for (const badHost of ["example.com", "169.254.169.254", "10.0.0.5", "http://clamav"]) {
      const k = leseSidecarKonfig({ [SIDECAR_KONFIG_ENV.clamavHost]: badHost });
      expect(k.clamavKonfiguriert, badHost).toBe(false);
      expect(k.clamavFehler, badHost).toBe(true);
    }

    for (const badPort of ["0", "65536", "-1", "abc"]) {
      const k = leseSidecarKonfig({
        [SIDECAR_KONFIG_ENV.clamavHost]: "clamav",
        [SIDECAR_KONFIG_ENV.clamavPort]: badPort,
      });
      expect(k.clamavKonfiguriert, badPort).toBe(false);
      expect(k.clamavFehler, badPort).toBe(true);
    }

    for (const badUrl of [
      "https://example.com/ocr",
      "http://169.254.169.254/latest/meta-data",
      "http://user:pw@ocr-lokal:8080/ocr",
      "https://ocr-lokal:8080/ocr",
      "file:///etc/passwd",
      "http://ocr-lokal:8080/../secret",
      "http://ocr-lokal:8080/ocr?debug=1",
    ]) {
      const k = leseSidecarKonfig({ [SIDECAR_KONFIG_ENV.ocrUrl]: badUrl });
      expect(k.ocrKonfiguriert, badUrl).toBe(false);
      expect(k.ocrFehler, badUrl).toBe(true);
    }
  });

  it("fällt ohne konfigurierten Daemon sauber auf lokal_struktur mit klarem Hinweis zurück", async () => {
    const hook = erzeugeSidecarAdapterHook({ env: {} });
    expect(hook.pruefeStatus()).toMatchObject({
      konfiguriert: false,
      rueckfallPruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });

    const ok = await hook.pruefeDokument({ mime: MIME_CSV, bytes: Buffer.from("Name;2027-01-01\nPerson;F\n") });
    expect(ok).toMatchObject({
      urteil: "sauber",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarVerwendet: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.NICHT_KONFIGURIERT,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });

    const aktiv = await hook.pruefeDokument({ mime: "application/pdf", bytes: AKTIV_PDF });
    expect(aktiv).toMatchObject({
      urteil: "befall",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      rueckfall: true,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });

    const ocr = await hook.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(ocr).toMatchObject({
      verwendet: false,
      rueckfall: true,
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarCode: SIDECAR_CODES.NICHT_KONFIGURIERT,
      ergebnis: null,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
  });

  it("weist ungültige Ziele fail-closed ab, ohne den Sidecar aufzurufen", async () => {
    let aufrufe = 0;
    const hook = erzeugeSidecarAdapterHook({
      env: {
        [SIDECAR_KONFIG_ENV.clamavHost]: "evil.example.org",
        [SIDECAR_KONFIG_ENV.ocrUrl]: "https://evil.example.org/ocr",
      },
      clamavPruefer: async () => { aufrufe += 1; return { urteil: "sauber" }; },
      ocrAusfuehrer: async () => { aufrufe += 1; return { format: "text", inhalt: "x" }; },
    });

    const scan = await hook.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    const ocr = await hook.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(aufrufe).toBe(0);
    expect(scan).toMatchObject({
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.UNGUELTIGES_ZIEL,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(ocr).toMatchObject({
      verwendet: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.UNGUELTIGES_ZIEL,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
  });

  it("fällt bei nicht erreichbarem ClamAV-Port sauber auf lokal_struktur zurück ohne Fehler-Leak", async () => {
    const port = await holeGeschlossenenPort();
    const hook = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: "127.0.0.1", clamavPort: port },
      fristMs: 500,
    });
    const erg = await hook.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(erg).toMatchObject({
      urteil: "sauber",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarVerwendet: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(JSON.stringify(erg)).not.toContain("ECONNREFUSED");
  });

  it("nutzt echten Loopback-INSTREAM-ClamAV-Stub (sauber, befall, Tiefenverteidigung, Müllantwort)", async () => {
    const sauberSrv = await starteFakeClamd(() => "stream: OK\0");
    const hookSauber = erzeugeSidecarAdapterHook({ konfig: { clamavHost: sauberSrv.host, clamavPort: sauberSrv.port } });
    expect(await hookSauber.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF })).toMatchObject({
      urteil: "sauber",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      sidecarVerwendet: true,
      rueckfall: false,
    });
    /* Tiefenverteidigung: aktives PDF wird trotz sauberer ClamAV-Antwort abgewiesen. */
    expect(await hookSauber.pruefeDokument({ mime: "application/pdf", bytes: AKTIV_PDF })).toMatchObject({
      urteil: "befall",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      sidecarVerwendet: true,
      rueckfall: false,
    });

    const befallSrv = await starteFakeClamd(() => "stream: GEHEIME-SIGNATUR FOUND\0");
    const hookBefall = erzeugeSidecarAdapterHook({ konfig: { clamavHost: befallSrv.host, clamavPort: befallSrv.port } });
    const befallErg = await hookBefall.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(befallErg).toMatchObject({
      urteil: "befall",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      sidecarVerwendet: true,
      rueckfall: false,
    });
    expect(JSON.stringify(befallErg)).not.toContain("GEHEIME-SIGNATUR");

    const kaputtSrv = await starteFakeClamd(() => "INTERNER-FEHLER\0");
    const hookKaputt = erzeugeSidecarAdapterHook({ konfig: { clamavHost: kaputtSrv.host, clamavPort: kaputtSrv.port } });
    const kaputtErg = await hookKaputt.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(kaputtErg).toMatchObject({
      urteil: "sauber",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarVerwendet: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.FEHLER,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(JSON.stringify(kaputtErg)).not.toContain("INTERNER-FEHLER");
  });

  it("nutzt internen OCR-Sidecar und fällt bei Fehlern/HTTP-Status/MIME sauber zurück", async () => {
    const okUrl = await starteFakeOcr((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ format: "text", inhalt: "Name  2027-01-01\nPerson  F\n" }));
    });
    const hookOk = erzeugeSidecarAdapterHook({ konfig: { ocrUrl: okUrl } });
    const ocrOk = await hookOk.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(ocrOk).toMatchObject({
      verwendet: true,
      rueckfall: false,
      pruefart: "ocr_sidecar",
      clamavAktiv: false,
      ergebnis: { format: "text", quelle: "ocr_sidecar" },
    });

    const csvRueckfall = await hookOk.extrahiereDokument({ mime: MIME_CSV, bytes: Buffer.from("a;b\n") });
    expect(csvRueckfall).toMatchObject({ verwendet: false, rueckfall: true });

    const errUrl = await starteFakeOcr((req, res) => {
      res.writeHead(503, { "content-type": "text/plain" });
      res.end("interner stacktrace");
    });
    const hookErr = erzeugeSidecarAdapterHook({ konfig: { ocrUrl: errUrl } });
    const ocrErr = await hookErr.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(ocrErr).toMatchObject({
      verwendet: false,
      rueckfall: true,
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarCode: SIDECAR_CODES.FEHLER,
      ergebnis: null,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(JSON.stringify(ocrErr)).not.toContain("stacktrace");
  });
});
