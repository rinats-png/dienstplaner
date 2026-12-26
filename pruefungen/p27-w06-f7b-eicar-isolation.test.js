/* ==========================================================================
   P27-W06 — F7B / 58 (FEHL-02-B): SIDECAR-ISOLATION & EICAR-ABLEHNUNG

   Prüft ohne laufenden Daemon und ohne Netz:
     1. Synthetische Compose-YAML-Invarianten in `werkzeug/dok-sidecar-pruefung.mjs`
        (gute Isolationskonfiguration sowie gezielte Negativfälle je Invariante,
        inkl. fehlender Compose-Datei → sauber übersprungen und CLI-Exitcodes).
     2. Ablehnung des dynamisch erzeugten EICAR-Prüfmusters über den lokalen
        ClamAV-Adapter (`pipeline.mjs`), `scanAusfuehrenMitBefund` (`scan.mjs`)
        und den Quarantäne-Upload-Dienst (`dienst.mjs`), bei `ALTPLAN_UPLOAD_AN === false`.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  EICAR_SHA256,
  INVARIANTE_CODES,
  OVERLAY_APP_SERVICES,
  OVERLAY_EXTERNE_NETZE,
  REPO_WURZEL,
  STANDARD_COMPOSE_PFAD,
  argsAuswerten,
  dokSidecarPruefungAusfuehren,
  erzeugeEicarTestPuffer,
  pruefeComposeDatei,
  pruefeComposeYaml,
  pruefeEicarAblehnungLokal,
} from "../werkzeug/dok-sidecar-pruefung.mjs";
import { erzeugeClamAvScannerAdapter } from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { scanAusfuehrenMitBefund, SCAN_CODES } from "../server/lib/intelligence/upload/scan.mjs";
import { erzeugeUploadDienst } from "../server/lib/intelligence/upload/dienst.mjs";
import { erzeugeSpeicherAttrappe, schluesselFuer } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";

const execFileAsync = promisify(execFile);
const CLI_PFAD = path.resolve("werkzeug/dok-sidecar-pruefung.mjs");
const CLAM_DIGEST = `sha256:${"a".repeat(64)}`;

const GUELTIGE_COMPOSE = `
# Kommentar: kein docker.sock mounten
name: centric-dok-lokal
services:
  clamav:
    image: clamav/clamav@${CLAM_DIGEST}
    pull_policy: never
    read_only: true
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
    expose:
      - "3310"
    networks:
      - dok-intern
    deploy:
      resources:
        limits:
          memory: 1024m
          cpus: "1.0"
  ocr:
    image: ghcr.io/beispiel/dok-ocr@\${OCR_IMAGE_DIGEST:?OCR_IMAGE_DIGEST fehlt}
    read_only: true
    privileged: false
    cap_drop:
      - ALL
    ports: []
    networks:
      dok-intern: {}
    mem_limit: 512m
    cpus: 0.5
networks:
  dok-intern:
    internal: true
`;

/** @type {string[]} */
const tempDirs = [];
afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function tempVerzeichnis() {
  const dir = await mkdtemp(path.join(tmpdir(), "centric-p27-w06-"));
  tempDirs.push(dir);
  return dir;
}

const codesVon = (res) => res.verletzungen.map((v) => v.code);

describe("P27-W06 — Dokument-Sidecar Compose-Invarianten", () => {
  it("akzeptiert eine vollständig isolierte, gepinnte synthetische Compose-Datei", () => {
    const res = pruefeComposeYaml(GUELTIGE_COMPOSE);
    expect(res.ok).toBe(true);
    expect(res.verletzungen).toEqual([]);
    expect(res.services).toEqual(["clamav", "ocr"]);
    expect(res.networks).toEqual(["dok-intern"]);
  });

  it("erkennt fehlende oder nicht-interne Netze sowie Host-Namespaces", () => {
    const ohneInternal = GUELTIGE_COMPOSE.replace("internal: true", "internal: false");
    expect(codesVon(pruefeComposeYaml(ohneInternal))).toContain(INVARIANTE_CODES.NETZWERK_NICHT_INTERN);

    const extern = GUELTIGE_COMPOSE.replace("internal: true", "external: true");
    expect(codesVon(pruefeComposeYaml(extern))).toContain(INVARIANTE_CODES.NETZWERK_NICHT_INTERN);

    const ohneNetze = GUELTIGE_COMPOSE.replace(/networks:\n  dok-intern:\n    internal: true\n/, "");
    expect(codesVon(pruefeComposeYaml(ohneNetze))).toContain(INVARIANTE_CODES.NETZWERK_FEHLT);

    const ohneServiceNetz = GUELTIGE_COMPOSE.replace("    networks:\n      - dok-intern\n", "");
    expect(codesVon(pruefeComposeYaml(ohneServiceNetz))).toContain(INVARIANTE_CODES.SERVICE_NETZWERK_FEHLT);

    const hostMode = GUELTIGE_COMPOSE.replace(
      "    networks:\n      - dok-intern",
      "    network_mode: host",
    );
    expect(codesVon(pruefeComposeYaml(hostMode))).toContain(INVARIANTE_CODES.NETWORK_MODE_UNZULAESSIG);

    const pidIpcHost = GUELTIGE_COMPOSE.replace(
      "    read_only: true\n    privileged: false",
      "    read_only: true\n    privileged: false\n    pid: host\n    ipc: host",
    );
    const codes = codesVon(pruefeComposeYaml(pidIpcHost));
    expect(codes).toContain(INVARIANTE_CODES.PID_MODE_HOST);
    expect(codes).toContain(INVARIANTE_CODES.IPC_MODE_HOST);
  });

  it("erkennt Host-ports (Kurz- & Langsyntax), privileged: true und docker.sock", () => {
    const shortPorts = GUELTIGE_COMPOSE.replace(
      '    expose:\n      - "3310"',
      '    ports:\n      - "127.0.0.1:3310:3310"',
    );
    expect(codesVon(pruefeComposeYaml(shortPorts))).toContain(INVARIANTE_CODES.HOST_PORTS_VERBOTEN);

    const longPorts = GUELTIGE_COMPOSE.replace(
      "    ports: []",
      "    ports:\n      - target: 8080\n        published: 8080",
    );
    expect(codesVon(pruefeComposeYaml(longPorts))).toContain(INVARIANTE_CODES.HOST_PORTS_VERBOTEN);

    const priv = GUELTIGE_COMPOSE.replace("privileged: false", "privileged: true");
    expect(codesVon(pruefeComposeYaml(priv))).toContain(INVARIANTE_CODES.PRIVILEGED_VERBOTEN);

    const sockShort = GUELTIGE_COMPOSE.replace(
      "    read_only: true\n    privileged: false",
      "    read_only: true\n    privileged: false\n    volumes:\n      - /var/run/docker.sock:/var/run/docker.sock:ro",
    );
    expect(codesVon(pruefeComposeYaml(sockShort))).toContain(INVARIANTE_CODES.DOCKER_SOCK_VERBOTEN);

    const sockLong = GUELTIGE_COMPOSE.replace(
      "    read_only: true\n    privileged: false",
      "    read_only: true\n    privileged: false\n    volumes:\n      - type: bind\n        source: /var/run/docker.sock\n        target: /var/run/docker.sock",
    );
    expect(codesVon(pruefeComposeYaml(sockLong))).toContain(INVARIANTE_CODES.DOCKER_SOCK_VERBOTEN);

    const sockEnv = GUELTIGE_COMPOSE.replace(
      "    read_only: true\n    privileged: false",
      "    read_only: true\n    privileged: false\n    environment:\n      DOCKER_HOST: unix:///var/run/docker.sock",
    );
    expect(codesVon(pruefeComposeYaml(sockEnv))).toContain(INVARIANTE_CODES.DOCKER_SOCK_VERBOTEN);
  });

  it("erkennt fehlendes cap_drop: [ALL], fehlendes read_only: true, fehlende Limits & ungepinnte Images", () => {
    const ohneCapDrop = GUELTIGE_COMPOSE.replace("    cap_drop: [ALL]\n", "");
    expect(codesVon(pruefeComposeYaml(ohneCapDrop))).toContain(INVARIANTE_CODES.CAP_DROP_ALL_FEHLT);

    const falschesCapDrop = GUELTIGE_COMPOSE.replace("cap_drop: [ALL]", "cap_drop: [NET_RAW]");
    expect(codesVon(pruefeComposeYaml(falschesCapDrop))).toContain(INVARIANTE_CODES.CAP_DROP_ALL_FEHLT);

    const ohneReadOnly = GUELTIGE_COMPOSE.replace("    read_only: true\n    cap_drop:", "    cap_drop:");
    expect(codesVon(pruefeComposeYaml(ohneReadOnly))).toContain(INVARIANTE_CODES.READ_ONLY_FEHLT);

    const readOnlyFalse = GUELTIGE_COMPOSE.replace("    read_only: true\n    privileged: false", "    read_only: false\n    privileged: false");
    expect(codesVon(pruefeComposeYaml(readOnlyFalse))).toContain(INVARIANTE_CODES.READ_ONLY_FEHLT);

    const ohneLimits = GUELTIGE_COMPOSE
      .replace("    mem_limit: 512m\n", "")
      .replace("    cpus: 0.5\n", "");
    const limitCodes = codesVon(pruefeComposeYaml(ohneLimits));
    expect(limitCodes).toContain(INVARIANTE_CODES.SPEICHER_LIMIT_FEHLT);
    expect(limitCodes).toContain(INVARIANTE_CODES.CPU_LIMIT_FEHLT);

    for (const unpinned of [
      "clamav/clamav:latest",
      "clamav/clamav:1.4.2",
      "clamav/clamav",
      "clamav/clamav@${CLAMAV_TAG}",
    ]) {
      const mod = GUELTIGE_COMPOSE.replace(`clamav/clamav@${CLAM_DIGEST}`, unpinned);
      expect(codesVon(pruefeComposeYaml(mod))).toContain(INVARIANTE_CODES.IMAGE_NICHT_GEPINNT);
    }

    const nurBuild = GUELTIGE_COMPOSE.replace(`image: clamav/clamav@${CLAM_DIGEST}`, "build: ./clamav");
    expect(codesVon(pruefeComposeYaml(nurBuild))).toContain(INVARIANTE_CODES.IMAGE_NICHT_GEPINNT);
  });

  it("weist leeres oder ungültiges YAML (inkl. Tabulator-Einrückung) fail-closed ab", () => {
    expect(codesVon(pruefeComposeYaml(""))).toContain(INVARIANTE_CODES.COMPOSE_UNGUELTIG);
    expect(codesVon(pruefeComposeYaml("services:\n\tclav: {}"))).toContain(INVARIANTE_CODES.COMPOSE_UNGUELTIG);
    expect(codesVon(pruefeComposeYaml("name: leer\n"))).toContain(INVARIANTE_CODES.COMPOSE_KEINE_SERVICES);
  });

  it("überspringt fehlende Compose-Datei sauber und liefert präzise CLI-Exitcodes", async () => {
    const dir = await tempVerzeichnis();
    const fehlend = path.join(dir, "nicht-vorhanden.yml");
    const skip = await pruefeComposeDatei(fehlend);
    expect(skip).toMatchObject({
      vorhanden: false,
      uebersprungen: true,
      ok: true,
      status: "uebersprungen",
    });

    const gesamtSkip = await dokSidecarPruefungAusfuehren({ composePfad: fehlend });
    expect(gesamtSkip.exitCode).toBe(0);
    expect(gesamtSkip.compose.status).toBe("uebersprungen");
    expect(gesamtSkip.eicar.ok).toBe(true);

    expect(STANDARD_COMPOSE_PFAD).toBe("deploy/compose.dok-lokal.yml");
    expect(argsAuswerten(["--compose"]).ok).toBe(false);
    expect(argsAuswerten(["--unbekannt"]).ok).toBe(false);

    const gutPfad = path.join(dir, "compose.gut.yml");
    const schlechtPfad = path.join(dir, "compose.schlecht.yml");
    await writeFile(gutPfad, GUELTIGE_COMPOSE, "utf8");
    await writeFile(schlechtPfad, GUELTIGE_COMPOSE.replace("internal: true", "internal: false"), "utf8");

    const cliGut = await execFileAsync(process.execPath, [CLI_PFAD, "--compose", gutPfad, "--json"]);
    const jsonGut = JSON.parse(cliGut.stdout);
    expect(jsonGut.ok).toBe(true);
    expect(jsonGut.compose.status).toBe("ok");
    expect(jsonGut.eicar.ok).toBe(true);

    let cliSchlechtCode = 0;
    let cliSchlechtOut = "";
    try {
      await execFileAsync(process.execPath, [CLI_PFAD, "--compose", schlechtPfad, "--json"]);
    } catch (err) {
      cliSchlechtCode = err.code;
      cliSchlechtOut = err.stdout;
    }
    expect(cliSchlechtCode).toBe(1);
    const jsonSchlecht = JSON.parse(cliSchlechtOut);
    expect(jsonSchlecht.compose.status).toBe("verletzt");
    expect(codesVon(jsonSchlecht.compose)).toContain(INVARIANTE_CODES.NETZWERK_NICHT_INTERN);

    let cliArgCode = 0;
    try {
      await execFileAsync(process.execPath, [CLI_PFAD, "--compose"]);
    } catch (err) {
      cliArgCode = err.code;
    }
    expect(cliArgCode).toBe(2);
  });

  it("prüft deploy/compose.dok-lokal.yml overlay-bewusst (0 Verletzungen) und bleibt bei Sidecar-/Netz-Verletzungen strikt", async () => {
    expect(OVERLAY_APP_SERVICES).toEqual(["centric-dp-web"]);
    expect(OVERLAY_EXTERNE_NETZE).toEqual(["proxy"]);
    expect(argsAuswerten(["--overlay", "--json"])).toEqual({
      ok: true,
      composePfad: null,
      json: true,
      overlay: true,
    });

    const overlayPfad = path.join(REPO_WURZEL, STANDARD_COMPOSE_PFAD);
    const overlayText = await readFile(overlayPfad, "utf8");

    const dateiErg = await pruefeComposeDatei(overlayPfad);
    expect(dateiErg).toMatchObject({
      vorhanden: true,
      uebersprungen: false,
      ok: true,
      status: "ok",
      verletzungen: [],
      services: ["centric-dp-web", "clamav", "ocr-lokal"],
      networks: ["proxy", "dok-isoliert"],
      overlayStubs: ["centric-dp-web"],
      externeNetze: ["proxy"],
    });

    const cliDefault = await execFileAsync(process.execPath, [CLI_PFAD, "--json"]);
    const jsonDefault = JSON.parse(cliDefault.stdout);
    expect(jsonDefault.ok).toBe(true);
    expect(jsonDefault.exitCode).toBe(0);
    expect(jsonDefault.compose.verletzungen).toEqual([]);
    expect(jsonDefault.eicar.ok).toBe(true);

    const cliOverlay = await execFileAsync(process.execPath, [CLI_PFAD, "--overlay", "--json"]);
    const jsonOverlay = JSON.parse(cliOverlay.stdout);
    expect(jsonOverlay.ok).toBe(true);
    expect(jsonOverlay.compose.verletzungen).toEqual([]);

    /* Negativ: internal: true auf dok-isoliert entfernt (Standard & explizit --overlay). */
    const ohneInternal = overlayText.replace("    internal: true", "    internal: false");
    for (const opts of [{}, { overlay: true }]) {
      const res = pruefeComposeYaml(ohneInternal, opts);
      expect(res.ok).toBe(false);
      expect(codesVon(res)).toContain(INVARIANTE_CODES.NETZWERK_NICHT_INTERN);
      expect(codesVon(res)).toContain(INVARIANTE_CODES.SERVICE_NETZWERK_FEHLT);
    }

    /* Negativ: cap_drop: [ALL] auf clamav bzw. ocr-lokal entfernt. */
    const clamOhneCapDrop = overlayText.replace("    cap_drop:\n      - ALL\n", "");
    expect(codesVon(pruefeComposeYaml(clamOhneCapDrop, { overlay: true }))).toContain(
      INVARIANTE_CODES.CAP_DROP_ALL_FEHLT,
    );
    const ocrStart = overlayText.indexOf("  ocr-lokal:");
    const ocrOhneCapDrop =
      overlayText.slice(0, ocrStart) +
      overlayText.slice(ocrStart).replace("    cap_drop:\n      - ALL\n", "");
    expect(codesVon(pruefeComposeYaml(ocrOhneCapDrop, { overlay: true }))).toContain(
      INVARIANTE_CODES.CAP_DROP_ALL_FEHLT,
    );

    /* Negativ: Sidecar an externes proxy-Netz gehängt. */
    const clamMitProxy = overlayText.replace(
      "    networks:\n      - dok-isoliert\n    healthcheck:\n      test: [\"CMD\", \"clamdscan\"",
      "    networks:\n      - dok-isoliert\n      - proxy\n    healthcheck:\n      test: [\"CMD\", \"clamdscan\"",
    );
    const proxyAufSidecar = pruefeComposeYaml(clamMitProxy, { overlay: true });
    expect(proxyAufSidecar.ok).toBe(false);
    expect(codesVon(proxyAufSidecar)).toContain(INVARIANTE_CODES.SERVICE_NETZWERK_FEHLT);

    /* Negativ: ALTPLAN_UPLOAD_AN im Overlay aktiviert oder durchgereicht. */
    for (const badEnv of [
      '      ALTPLAN_UPLOAD_AN: "true"\n',
      "      ALTPLAN_UPLOAD_AN: true\n",
      '      ALTPLAN_UPLOAD_AN: "1"\n',
    ]) {
      const mitUploadAn = overlayText.replace(
        '      CENTRIC_ALTPLAN_CLAMAV_HOST: "clamav"\n',
        `      CENTRIC_ALTPLAN_CLAMAV_HOST: "clamav"\n${badEnv}`,
      );
      expect(codesVon(pruefeComposeYaml(mitUploadAn, { overlay: true }))).toContain(
        INVARIANTE_CODES.ALTPLAN_UPLOAD_AKTIVIERT,
      );
    }
    const mitUploadList = overlayText.replace(
      '      CENTRIC_ALTPLAN_CLAMAV_HOST: "clamav"\n      CENTRIC_ALTPLAN_CLAMAV_PORT: "3310"\n      CENTRIC_ALTPLAN_OCR_URL: "http://ocr-lokal:8080/ocr"',
      '      - CENTRIC_ALTPLAN_CLAMAV_HOST=clamav\n      - ALTPLAN_UPLOAD_AN',
    );
    expect(codesVon(pruefeComposeYaml(mitUploadList, { overlay: true }))).toContain(
      INVARIANTE_CODES.ALTPLAN_UPLOAD_AKTIVIERT,
    );

    /* Negativ: centric-dp-web mit eigenem image: verliert Stub-Status (volle Härtungspflicht). */
    const webMitImage = overlayText.replace(
      "  centric-dp-web:\n",
      `  centric-dp-web:\n    image: ghcr.io/rinats-png/dienstplaner@${CLAM_DIGEST}\n`,
    );
    const webImageCodes = codesVon(pruefeComposeYaml(webMitImage));
    expect(webImageCodes).toContain(INVARIANTE_CODES.READ_ONLY_FEHLT);
    expect(webImageCodes).toContain(INVARIANTE_CODES.CAP_DROP_ALL_FEHLT);
    expect(webImageCodes).toContain(INVARIANTE_CODES.NETZWERK_NICHT_INTERN);

    /* Negativ: explizites overlay: false bleibt im Vollmodus strikt. */
    const strictErg = pruefeComposeYaml(overlayText, { overlay: false });
    expect(strictErg.ok).toBe(false);
    expect(codesVon(strictErg)).toContain(INVARIANTE_CODES.NETZWERK_NICHT_INTERN);
    expect(codesVon(strictErg)).toContain(INVARIANTE_CODES.IMAGE_NICHT_GEPINNT);

    /* Negativ: proxy-Netz mit unzulässigem Zusatzschlüssel oder ohne Stub. */
    const proxyManipuliert = overlayText.replace(
      "  proxy:\n    external: true",
      "  proxy:\n    external: true\n    internal: false",
    );
    expect(codesVon(pruefeComposeYaml(proxyManipuliert, { overlay: true }))).toContain(
      INVARIANTE_CODES.NETZWERK_NICHT_INTERN,
    );
    const nurWebStub = `
services:
  centric-dp-web:
    networks:
      - proxy
      - dok-isoliert
networks:
  proxy:
    external: true
  dok-isoliert:
    internal: true
`;
    expect(codesVon(pruefeComposeYaml(nurWebStub))).toContain(INVARIANTE_CODES.READ_ONLY_FEHLT);
  });
});

describe("P27-W06 — Lokale EICAR-Ablehnung & fail-closed Quarantäne-Pipeline", () => {
  it("hält ALTPLAN_UPLOAD_AN strikt auf false", () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
  });

  it("erzeugt das exakte 68-Byte-Standardmuster dynamisch und prüft die Ablehnung ohne Daemon", async () => {
    const eicarBytes = erzeugeEicarTestPuffer();
    expect(eicarBytes.length).toBe(68);
    const digest = createHash("sha256").update(eicarBytes).digest("hex");
    expect(digest).toBe(EICAR_SHA256);

    const pruefung = await pruefeEicarAblehnungLokal();
    expect(pruefung).toMatchObject({
      ok: true,
      sha256: EICAR_SHA256,
      hashGueltig: true,
      keinLeak: true,
      befallErkannt: true,
      sauberAkzeptiert: true,
      failClosedUnverbunden: true,
      failClosedFehler: true,
    });
  });

  it("verwirft PDF-eingebettetes EICAR in der lokalen Upload-Quarantäne sofort (bytes = null)", async () => {
    const eicarBytes = erzeugeEicarTestPuffer();
    const pdfMitMuster = Buffer.concat([
      Buffer.from("%PDF-1.4\n%", "latin1"),
      eicarBytes,
      Buffer.from("\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "latin1"),
    ]);

    const scanner = erzeugeClamAvScannerAdapter({
      binaer: "clamdscan",
      ausfuehren: async (binaer, args, opts) => {
        expect(binaer).toBe("clamdscan");
        expect(args).toEqual(["--no-summary", "-"]);
        const eingabe = Buffer.isBuffer(opts.input) ? opts.input : Buffer.alloc(0);
        return eingabe.includes(eicarBytes)
          ? { code: 1, stdout: "stream: Pruefsignatur FOUND\n", stderr: "GEHEIM_STDERR" }
          : { code: 0, stdout: "stream: OK\n", stderr: "" };
      },
    });

    const direkt = await scanAusfuehrenMitBefund(scanner, pdfMitMuster);
    expect(direkt).toEqual({ urteil: "befall", code: SCAN_CODES.BEFALL });
    expect(JSON.stringify(direkt)).not.toContain("GEHEIM_STDERR");
    expect(JSON.stringify(direkt)).not.toContain("FOUND");

    const speicher = erzeugeSpeicherAttrappe();
    const auditEintraege = [];
    const dienst = erzeugeUploadDienst({
      schalter: () => true,
      speicher,
      scanner,
      audit: (e) => auditEintraege.push(e),
      zufallId: () => "EicarProbeObj00001",
    });
    const sitzung = { bestand: "test-raum", betrieb: "b1", person: "p1", rolle: "leitung" };
    const mandantHash = createHash("sha256").update(JSON.stringify([sitzung.bestand, sitzung.betrieb])).digest("hex").slice(0, 24);

    const hoch = await dienst.hochladen(sitzung, { mime: "application/pdf", bytes: pdfMitMuster });
    expect(hoch.zustand).toBe("neu");

    const nachScan = await dienst.pruefen(sitzung, hoch.id);
    expect(nachScan.zustand).toBe("verworfen");
    expect(nachScan.grund).toBe("scan_befall");

    const roh = speicher.roh(schluesselFuer(mandantHash, hoch.id));
    expect(roh.bytes).toBeNull();
    await expect(dienst.freigeben(sitzung, hoch.id)).rejects.toMatchObject({ code: "UPLOAD_ZUSTAND" });

    const auditText = JSON.stringify(auditEintraege);
    expect(auditText).not.toContain("GEHEIM_STDERR");
    expect(auditText).not.toContain("FOUND");
    expect(auditText).not.toContain(eicarBytes.toString("ascii"));
  });
});
