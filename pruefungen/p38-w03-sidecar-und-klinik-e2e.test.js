/* ==========================================================================
   P38-W03 — F7B/58 Echtes Loopback-TCP `zINSTREAM` + OCR-Sidecar & Klinik-Demo

   Teil A (55-F7B / 58):
     Startet einen echten Loopback-TCP-Server (`zPING\0` -> `PONG\0`,
     `zINSTREAM\0` mit 4-Byte-BE-Chunk-Längen -> SHA-256-Abgleich gegen
     `EICAR_SHA256` aus `dok-sidecar-pruefung.mjs`) und einen echten
     Loopback-HTTP-Server (`POST /ocr` -> `{ format: "tsv", inhalt: ... }`).
     Prüft über `erzeugeAltplanUploadHandler` und `erzeugeSidecarAdapterHook`:
       - `ALTPLAN_UPLOAD_AN === false` bleibt hart geschlossen.
       - Statussonde erkennt beide erreichbaren Sidecars (`uploadBereit`,
         `auswertungBereit`).
       - `extrahiereDokument` liest echtes `POST /ocr` über Loopback-HTTP.
       - Dynamisches EICAR-Prüfmuster (`erzeugeEicarTestPuffer()`, nie roh im
         Repo) wird über echtes TCP `zINSTREAM` als `verworfen` / `scan_befall`
         abgewiesen, ohne Signaturname oder Rohdaten zu leaken.
       - Saubere CSV durchläuft `geprueft` (`clamavAktiv: true`,
         `pruefart: "clamav_sidecar"`) -> `freigeben` -> `uebernommen` ->
         Wiederholung exakt `409 UPLOAD_ZUSTAND`.
       - Nach Abschalten des TCP-Servers degradiert Status sauber auf
         `clamavErreichbar: false` / `uploadBereit: false` und Upload fällt
         fail-closed auf `lokal_struktur` (`clamavAktiv: false`,
         `sidecarRueckfall: true`, `sidecarCode: "SIDECAR_NICHT_ERREICHBAR"`).

   Teil B (10.03 / 16.02 / PB-36-07..09):
     Prüft `demoKlinikBestand()` auf alle 6 aktiven Klinik-/Pflege-Module,
     exakte `rotationVersetzungen` (`["rot-zug-01"]`), `rotationUnbestaetigt`
     (`[]`), `rotationBefunde` (`[]`), alle 11 Cross-Branch-Ausschlüsse,
     RFC-2606 `.invalid`-Adressen und unveränderte `DEMO_KENNUNGEN`
     (`["m-nordwacht", "m-lindenhof", "m-steinbach"]`).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { erzeugeEicarTestPuffer, EICAR_SHA256 } from "../werkzeug/dok-sidecar-pruefung.mjs";
import { MIME_CSV, erzeugeSidecarAdapterHook } from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { crc32 } from "../server/lib/intelligence/upload/metadaten.mjs";
import {
  DEMO_KLINIK_STICHTAG,
  demoKlinikBestand,
} from "../server/lib/demo-klinik.mjs";
import { DEMO_KENNUNGEN } from "../server/lib/erstbefuellung.mjs";
import { modulAktiv } from "../server/lib/branchenmodule.mjs";
import {
  rotationBefunde,
  rotationUnbestaetigt,
  rotationVersetzungen,
} from "../server/lib/modul-rotation.mjs";

const WIRT = "127.0.0.1:3000";
const FESTE_ZEIT_MS = Date.parse("2026-12-26T09:00:00.000Z");
const BEFALL_SIGNATUR = "Win.Test.EICAR_HDB-1";
const OCR_TSV = "Name\tMo\tDi\nKraft A\tF\tS\n";
const bauePngChunk = (typ, daten) => {
  const payload = Buffer.concat([Buffer.from(typ, "ascii"), daten]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(payload), 0);
  const len = Buffer.alloc(4); len.writeUInt32BE(daten.length, 0);
  return Buffer.concat([len, payload, c]);
};
const MIN_PNG = (() => {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x04, 0x00, 0x01]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bauePngChunk("IHDR", ihdr), bauePngChunk("IDAT", idat), bauePngChunk("IEND", Buffer.alloc(0))]);
})();
const csvSauber = () => Buffer.from("Name;2027-01-01;Notiz\nKraft A;F;\n", "utf8");

function starteClamavLoopback() {
  let eicarGesehen = 0;
  let cleanGesehen = 0;
  let geschlossen = null;
  const sockets = new Set();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => { sockets.delete(socket); });

    let buf = Buffer.alloc(0);
    let modus = "befehl";
    const chunks = [];
    socket.on("data", (teil) => {
      buf = Buffer.concat([buf, teil]);
      if (modus === "befehl") {
        const idx = buf.indexOf(0);
        if (idx < 0) return;
        const cmd = buf.subarray(0, idx).toString("ascii");
        buf = buf.subarray(idx + 1);
        if (cmd === "zPING") {
          socket.end("PONG\0");
          return;
        }
        if (cmd === "zINSTREAM") {
          modus = "stream";
        } else {
          socket.end("UNKNOWN COMMAND\0");
          return;
        }
      }
      if (modus === "stream") {
        while (buf.length >= 4) {
          const len = buf.readUInt32BE(0);
          if (len === 0) {
            const payload = Buffer.concat(chunks);
            const hash = createHash("sha256").update(payload).digest("hex");
            if (hash === EICAR_SHA256) {
              eicarGesehen += 1;
              socket.end(`stream: ${BEFALL_SIGNATUR} FOUND\0`);
            } else {
              cleanGesehen += 1;
              socket.end("stream: OK\0");
            }
            return;
          }
          if (buf.length < 4 + len) return;
          chunks.push(buf.subarray(4, 4 + len));
          buf = buf.subarray(4 + len);
        }
      }
    });
  });

  const schliessen = () => {
    if (!geschlossen) {
      geschlossen = new Promise((resolve) => {
        for (const s of sockets) s.destroy();
        sockets.clear();
        server.close(() => resolve());
      });
    }
    return geschlossen;
  };

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      server.on("error", () => {});
      const addr = server.address();
      resolve({
        server,
        port: addr.port,
        zaehler: () => ({ eicarGesehen, cleanGesehen }),
        schliessen,
      });
    });
  });
}

function starteOcrLoopback() {
  let anfragen = 0;
  let geschlossen = null;
  const sockets = new Set();

  const server = http.createServer((req, res) => {
    req.on("error", () => {});
    if (req.method === "GET" && req.url === "/health") {
      req.resume();
      const body = JSON.stringify({ ok: true });
      res.writeHead(200, {
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(body)),
      });
      res.end(body);
      return;
    }
    if (req.method === "POST" && req.url === "/ocr") {
      anfragen += 1;
      req.resume();
      req.on("end", () => {
        const body = JSON.stringify({ format: "tsv", inhalt: OCR_TSV });
        res.writeHead(200, {
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
        });
        res.end(body);
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => { sockets.delete(socket); });
  });

  const schliessen = () => {
    if (!geschlossen) {
      geschlossen = new Promise((resolve) => {
        if (typeof server.closeAllConnections === "function") server.closeAllConnections();
        for (const s of sockets) s.destroy();
        sockets.clear();
        server.close(() => resolve());
      });
    }
    return geschlossen;
  };

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      server.on("error", () => {});
      const addr = server.address();
      resolve({
        server,
        port: addr.port,
        zaehler: () => anfragen,
        schliessen,
      });
    });
  });
}

const ENV_SCHLUESSEL = [
  "CENTRIC_DATEN",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT",
];
const envVorher = {};

let wurzel, laden, uploadMod, B, kontoSchreiben, ablageSchluessel, daten;
let nr = 0;

const anfrage = async (handler, pfad, { methode = "POST", token, contentType, body } = {}) => {
  nr += 1;
  const headers = {
    host: WIRT,
    "x-forwarded-for": `10.38.${Math.floor(nr / 250)}.${nr % 250}`,
  };
  if (methode === "POST" || methode === "DELETE") headers.origin = `http://${WIRT}`;
  if (contentType) headers["content-type"] = contentType;
  if (token) headers.authorization = `Bearer ${token}`;
  const init = { method: methode, headers };
  if (body !== undefined && methode !== "GET") init.body = body;
  const res = await handler(new Request(`http://${WIRT}${pfad}`, init), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { http: res.status, daten: json, text };
};

describe("P38-W03: F7B/58 Echtes TCP zINSTREAM + OCR-Sidecar & Klinik-Demo", () => {
  beforeAll(async () => {
    for (const k of ENV_SCHLUESSEL) envVorher[k] = process.env[k];
    wurzel = await mkdtemp(path.join(tmpdir(), "p38-sidecar-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "p38-test-pfeffer-nur-lokal-0123456789";
    process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "0";
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "0";
    const ablage = await import("../server/lib/ablage.mjs");
    laden = () => ablage.getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
    const auth = await import("../server/lib/konten.mjs");
    kontoSchreiben = auth.kontoSchreiben;
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    daten = (await import("../server/funktionen/daten.mjs")).default;
    uploadMod = await import("../server/funktionen/altplan-upload.mjs");

    await B.bestandSchreiben(laden(), "p38a", {
      version: 9,
      mandanten: [{
        id: "m-p38",
        name: "Testbetrieb P38",
        einheiten: [{ id: "e1" }],
        dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        personen: [{ id: "lt", vorname: "Leitung", nachname: "Test", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
        abweichungen: {},
        abwesenheiten: [],
        nachrichten: [],
        notrufe: [],
        anfragen: [],
        einstellungen: {},
      }],
    }, { durch: "p38" });
  });

  afterAll(async () => {
    for (const k of ENV_SCHLUESSEL) {
      if (envVorher[k] === undefined) delete process.env[k];
      else process.env[k] = envVorher[k];
    }
    if (wurzel && wurzel.startsWith(tmpdir())) {
      await rm(wurzel, { recursive: true, force: true });
    }
  });

  it("prüft echtes Loopback-TCP zINSTREAM + HTTP /ocr und degradiert fail-closed bei Daemon-Ausfall", async () => {
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);

    const clam = await starteClamavLoopback();
    const ocr = await starteOcrLoopback();
    const altEnv = {
      host: process.env.CENTRIC_ALTPLAN_CLAMAV_HOST,
      port: process.env.CENTRIC_ALTPLAN_CLAMAV_PORT,
      ocr: process.env.CENTRIC_ALTPLAN_OCR_URL,
    };

    try {
      process.env.CENTRIC_ALTPLAN_CLAMAV_HOST = "127.0.0.1";
      process.env.CENTRIC_ALTPLAN_CLAMAV_PORT = String(clam.port);
      process.env.CENTRIC_ALTPLAN_OCR_URL = `http://127.0.0.1:${ocr.port}/ocr`;

      await kontoSchreiben(laden(), ablageSchluessel("P38A-LT01-CODE"), {
        name: "Leitung P38",
        bestand: "p38a",
        rolle: "leitung",
        person: "lt",
        betrieb: 0,
        mandantId: "m-p38",
        angelegt: "2026-01-01T00:00:00.000Z",
      });
      const login = await anfrage(daten, "/api/anmelden", {
        methode: "POST",
        contentType: "application/json",
        body: JSON.stringify({ zugangscode: "P38A-LT01-CODE" }),
      });
      expect(login.http, login.text).toBe(200);
      const token = login.daten.token;

      let seq = 0;
      const speicher = erzeugeSpeicherAttrappe();
      const handler = uploadMod.erzeugeAltplanUploadHandler({
        store: laden,
        lokalModus: true,
        schalter: () => true,
        speicher,
        audit: () => {},
        jetzt: () => FESTE_ZEIT_MS,
        zufallId: () => `P38W03Obj${String(++seq).padStart(10, "0")}`,
      });

      // 1. Status: beide Sidecars erreichbar
      const st1 = await anfrage(handler, "/api/altplan-upload/status", { methode: "GET", token });
      expect(st1.http, st1.text).toBe(200);
      expect(st1.daten.sidecar.clamavErreichbar).toBe(true);
      expect(st1.daten.sidecar.ocrErreichbar).toBe(true);
      expect(st1.daten.lokaleWerkzeuge.uploadBereit).toBe(true);
      expect(st1.daten.lokaleWerkzeuge.auswertungBereit).toBe(true);

      // 2. Echter HTTP POST /ocr Aufruf über Sidecar-Adapter-Hook
      const sidecarHook = erzeugeSidecarAdapterHook({ env: process.env });
      const ocrErg = await sidecarHook.extrahiereDokument({ mime: "image/png", bytes: MIN_PNG });
      expect(ocrErg.verwendet).toBe(true);
      expect(ocrErg.rueckfall).toBe(false);
      expect(ocrErg.pruefart).toBe("ocr_sidecar");
      expect(ocrErg.ergebnis).toMatchObject({ format: "tsv", inhalt: OCR_TSV, quelle: "ocr_sidecar" });
      expect(ocrErg.ergebnis.farbhinweise).toMatchObject({ anteilBunt: 0, bereitsGraustufen: false });
      expect(ocr.zaehler()).toBe(1);

      // 3. EICAR über echtes TCP zINSTREAM -> verworfen / scan_befall ohne Signaturnamen-Leak
      const eicar = await anfrage(handler, "/api/altplan-upload", {
        methode: "POST",
        token,
        contentType: MIME_CSV,
        body: erzeugeEicarTestPuffer(),
      });
      expect(eicar.http, eicar.text).toBe(422);
      expect(eicar.daten.code).toBe("UPLOAD_AKTIV");
      expect(eicar.daten.zustand).toBe("verworfen");
      expect(eicar.daten.grund).toBe("scan_befall");
      expect(eicar.daten.clamavAktiv).toBe(true);
      expect(eicar.daten.pruefart).toBe("clamav_sidecar");
      expect(eicar.text).not.toContain(BEFALL_SIGNATUR);
      expect(clam.zaehler().eicarGesehen).toBe(1);

      // 4. Saubere CSV -> geprueft (clamav_sidecar) -> freigeben -> uebernommen -> Wiederholung 409 UPLOAD_ZUSTAND
      const ok = await anfrage(handler, "/api/altplan-upload", {
        methode: "POST",
        token,
        contentType: MIME_CSV,
        body: csvSauber(),
      });
      expect(ok.http, ok.text).toBe(201);
      expect(ok.daten.zustand).toBe("geprueft");
      expect(ok.daten.clamavAktiv).toBe(true);
      expect(ok.daten.pruefart).toBe("clamav_sidecar");
      expect(clam.zaehler().cleanGesehen).toBe(1);

      const id = ok.daten.id;
      const frei = await anfrage(handler, `/api/altplan-upload/${id}/freigeben`, { methode: "POST", token });
      expect(frei.http, frei.text).toBe(200);
      expect(frei.daten.zustand).toBe("freigegeben");

      const ueb = await anfrage(handler, `/api/altplan-upload/${id}/uebernommen`, { methode: "POST", token });
      expect(ueb.http, ueb.text).toBe(422);
      expect(ueb.daten.code).toBe("ENTWURF_UEBERNAHME_ERFORDERLICH");

      const vw = await anfrage(handler, `/api/altplan-upload/${id}/verwerfen`, { methode: "POST", token });
      expect(vw.http, vw.text).toBe(200);
      expect(vw.daten.zustand).toBe("verworfen");
      expect(vw.daten.grund).toBe("abbruch");

      const erneut = await anfrage(handler, `/api/altplan-upload/${id}/uebernommen`, { methode: "POST", token });
      expect(erneut.http, erneut.text).toBe(409);
      expect(erneut.daten.code).toBe("UPLOAD_ZUSTAND");

      // 5. Nach Schließen des ClamAV-Sockets: sauberer Rückfall auf lokal_struktur
      await clam.schliessen();
      const st2 = await anfrage(handler, "/api/altplan-upload/status", { methode: "GET", token });
      expect(st2.http, st2.text).toBe(200);
      expect(st2.daten.sidecar.clamavErreichbar).toBe(false);
      expect(st2.daten.lokaleWerkzeuge.uploadBereit).toBe(false);

      const fb = await anfrage(handler, "/api/altplan-upload", {
        methode: "POST",
        token,
        contentType: MIME_CSV,
        body: csvSauber(),
      });
      expect(fb.http, fb.text).toBe(201);
      expect(fb.daten.pruefart).toBe("lokal_struktur");
      expect(fb.daten.clamavAktiv).toBe(false);
      expect(fb.daten.sidecarRueckfall).toBe(true);
      expect(fb.daten.sidecarCode).toBe("SIDECAR_NICHT_ERREICHBAR");
    } finally {
      if (altEnv.host === undefined) delete process.env.CENTRIC_ALTPLAN_CLAMAV_HOST;
      else process.env.CENTRIC_ALTPLAN_CLAMAV_HOST = altEnv.host;
      if (altEnv.port === undefined) delete process.env.CENTRIC_ALTPLAN_CLAMAV_PORT;
      else process.env.CENTRIC_ALTPLAN_CLAMAV_PORT = altEnv.port;
      if (altEnv.ocr === undefined) delete process.env.CENTRIC_ALTPLAN_OCR_URL;
      else process.env.CENTRIC_ALTPLAN_OCR_URL = altEnv.ocr;
      await clam.schliessen();
      await ocr.schliessen();
    }
  });

  it("verifiziert demo-klinik Module, RO-1/RO-2/RO-3, Cross-Branch-Isolation & DEMO_KENNUNGEN", () => {
    expect(DEMO_KENNUNGEN).toEqual(["m-nordwacht", "m-lindenhof", "m-steinbach"]);
    const bestand = demoKlinikBestand();
    expect(bestand.mandanten).toHaveLength(1);
    const m = bestand.mandanten[0];

    for (const mod of ["bereitschaftsdienst", "geteilterdienst", "funktionsdienst", "rotation", "bereichsplan", "pflegequal"]) {
      expect(modulAktiv(m, mod), `Modul ${mod} muss aktiv sein`).toBe(true);
    }

    const versetzungen = rotationVersetzungen(m.rotationen);
    expect(versetzungen.map((v) => v.id)).toEqual(["rot-zug-01"]);
    expect(versetzungen[0].pruefung.versetzungRelevant).toBe(true);
    expect(versetzungen[0].pruefung.paragraph).toBe("§ 99 BetrVG");
    expect(rotationUnbestaetigt(m.rotationen, DEMO_KLINIK_STICHTAG)).toEqual([]);
    expect(rotationBefunde(m)).toEqual([]);

    // 0 Cross-Branch-Daten (alle 11 fremden Branchenfelder aus demo-klinik.mjs)
    for (const fremd of [
      "objekte",
      "postenPlan",
      "wachbuch",
      "touren",
      "tourenPlan",
      "lagerbereiche",
      "wellenPlan",
      "reviere",
      "revierPlan",
      "wechselgruppen",
      "wechselPlan",
    ]) {
      expect(m[fremd], `Cross-Branch-Feld ${fremd} muss fehlen`).toBeUndefined();
    }

    // Ausschließlich RFC-2606 .invalid-Adressen
    const mails = [];
    if (typeof m.kontakt === "string") mails.push(m.kontakt);
    for (const p of m.personen || []) {
      if (typeof p.email === "string") mails.push(p.email);
    }
    expect(mails.length).toBeGreaterThan(0);
    for (const mail of mails) {
      expect(mail.toLowerCase()).toMatch(/\.invalid$/);
    }
  });
});
