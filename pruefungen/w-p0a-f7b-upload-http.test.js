/* ==========================================================================
   W-P0A-F7B — HTTP-ROUTEN, LINEARZEIT-PDF-PRÜFUNG, ADAPTER-GATES & UI-KARTE
   Synthetische Daten; kein echtes Dateisystem für Uploads, kein Netz, keine
   externen APIs. Alle externen Tore (Scanner-Daemon, DSFA E-26, BE-02) bleiben
   im Produktions-Default strikt fail-closed.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  dateiPruefen,
  UPLOAD_GRENZEN,
  PDF_PAGES_MARKER_MAX,
  PDF_DICT_TIEFE_MAX,
  PDF_DICT_FENSTER_MAX,
} from "../server/lib/intelligence/upload/grenzen.mjs";
import {
  ADAPTER_STATUS,
  OCR_CODES,
  erzeugeStandardMalwareScannerAdapter,
  erzeugeMalwareScannerAdapter,
  istMalwareScannerBereit,
  erzeugeOcrPipelineAdapter,
} from "../server/lib/intelligence/upload/adapter.mjs";
import {
  erzeugeTestMalwareScannerAdapter,
  erzeugeTestOcrPipelineAdapter,
} from "../server/lib/intelligence/upload/scan-attrappe.mjs";
import { erzeugeUploadDienst } from "../server/lib/intelligence/upload/dienst.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { klarnamenLiveGate } from "../server/lib/intelligence/gateway/anbieter-live.mjs";

/* Lokaler Worktree-Symlink (dienstplaner-phaseb/node_modules) enthält @tabler/icons-react nicht;
   CentricIcon wird nur im SSR-Test ersetzt, sodass Icon/ICON_ALIAS und AltplanUploadPanel echt laufen. */
vi.mock("../src/icons/CentricIcon.jsx", () => ({
  CentricIcon: ({ name }) => h("span", { "data-icon": name, "aria-hidden": "true" }),
}));

import { AltplanUploadPanel } from "../src/ansichten/AltplanUploadPanel.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";

const pdf = (extra = "") => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n${extra}\n%%EOF`, "latin1");
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("synthetisch-png")]);
const jpg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("synthetisch-jpg")]);

let wurzel, laden, daten, uploadMod, B, schutz, grenzeAlt, kontoSchreiben, ablageSchluessel;
let nr = 0;
const T = {};

const anfrage = async (handler, pfad, {
  methode = "GET",
  token,
  herkunft = true,
  contentType,
  body,
  headers = {},
} = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    "x-forwarded-for": `10.12.${Math.floor(nr / 250)}.${nr % 250}`,
    ...headers,
  };
  if (herkunft === true && (methode === "POST" || methode === "DELETE")) {
    kopf.origin = `http://${WIRT}`;
  } else if (typeof herkunft === "string") {
    kopf.origin = herkunft;
  }
  if (contentType) kopf["content-type"] = contentType;
  if (token) kopf.authorization = `Bearer ${token}`;
  const init = { method: methode, headers: kopf };
  if (body !== undefined && methode !== "GET" && methode !== "HEAD") init.body = body;
  const res = await handler(new Request(`http://${WIRT}${pfad}`, init), {});
  const text = await res.text();
  let datenJson = {};
  try { datenJson = JSON.parse(text); } catch { /* leer */ }
  return { http: res.status, daten: datenJson, text, headers: res.headers };
};

const anmeldung = async (handler, code, rolle, person, mandantId, raum = "f7ba", extra = {}) => {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `${rolle} ${person}`,
    bestand: raum,
    rolle,
    person,
    betrieb: 0,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
    ...extra,
  });
  const res = await anfrage(handler, "/api/anmelden", {
    methode: "POST",
    contentType: "application/json",
    body: JSON.stringify({ zugangscode: code }),
  });
  expect(res.daten.token, res.text).toBeTruthy();
  return res.daten.token;
};

const person = (id, rolle, pnr) => ({
  id,
  vorname: `Anna${id}`,
  nachname: `Weberknecht${id}`,
  rolle,
  personalnummer: pnr,
  bereich: "ALLE",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

const betrieb = (id, pnr) => ({
  id,
  name: `Betrieb ${id}`,
  einheiten: [{ id: "e1" }],
  dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00" }],
  personen: [
    person("lt", "leitung", `${pnr}1`),
    person("pl", "planer", `${pnr}2`),
    person("ma", "mitarbeiter", `${pnr}3`),
    person("br", "betriebsrat", `${pnr}4`),
    person("sv", "subplaner", `${pnr}5`),
    person("kd", "kunde", `${pnr}6`),
    person("rl", "leitung", `${pnr}7`),
  ],
  abweichungen: {},
  abwesenheiten: [],
  nachrichten: [],
  notrufe: [],
  anfragen: [],
  einstellungen: {},
});

const baueTestHarness = (o = {}) => {
  const speicher = o.speicher || erzeugeSpeicherAttrappe();
  const auditEvents = [];
  const scannerAdapter = "scannerAdapter" in o
    ? o.scannerAdapter
    : erzeugeTestMalwareScannerAdapter({ modus: o.scanModus || "erkennt" });
  let seq = 0;
  const handler = uploadMod.erzeugeAltplanUploadHandler({
    store: laden,
    schalter: "schalter" in o ? o.schalter : () => true,
    scannerAdapter,
    dsfaFreigabe: "dsfaFreigabe" in o ? o.dsfaFreigabe : true,
    ocrAdapter: o.ocrAdapter,
    speicher,
    audit: o.audit || ((e) => { auditEvents.push(e); }),
    zufallId: () => `UploadObj${String(++seq).padStart(10, "0")}`,
    grenzen: o.grenzen,
  });
  return { handler, speicher, auditEvents, scannerAdapter };
};

const gueltigeBe02 = () => ({
  freigabe: true,
  avvBestaetigt: true,
  zdrBestaetigt: true,
  apiBudgetFreigegeben: true,
  monatsbudget: 250,
});

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-f7b-http-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenzeAlt = { ...schutz.GRENZEN.altplanupload };
  schutz.GRENZEN.altplanupload = { ...grenzeAlt, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  uploadMod = await import("../server/funktionen/altplan-upload.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");

  await B.bestandSchreiben(laden(), "f7ba", { version: 9, mandanten: [betrieb("m-a", "1000")] }, { durch: "Pruefung" });
  await B.bestandSchreiben(laden(), "f7bb", { version: 9, mandanten: [betrieb("m-b", "2000")] }, { durch: "Pruefung" });

  T.lt = await anmeldung(daten, "F7BA-LLLL-0001", "leitung", "lt", "m-a", "f7ba");
  T.pl = await anmeldung(daten, "F7BA-PPPP-0002", "planer", "pl", "m-a", "f7ba");
  T.lt2 = await anmeldung(daten, "F7BB-LLLL-0003", "leitung", "lt", "m-b", "f7bb");
  T.ma = await anmeldung(daten, "F7BA-MMMM-0004", "mitarbeiter", "ma", "m-a", "f7ba");
  T.br = await anmeldung(daten, "F7BA-BBBB-0005", "betriebsrat", "br", "m-a", "f7ba");
  T.sv = await anmeldung(daten, "F7BA-SSSS-0006", "subplaner", "sv", "m-a", "f7ba");
  T.betr = await anmeldung(daten, "F7BA-BTRB-0007", "betreiber", null, null, "f7ba");
  T.falsch = await anmeldung(daten, "F7BA-FFFF-0008", "leitung", "ma", "m-a", "f7ba");
  T.demo = await anmeldung(daten, "F7BA-DEMO-0009", "leitung", "lt", "m-a", "f7ba", { demo: true });
  T.kunde = await anmeldung(daten, "F7BA-KUND-0011", "kunde", "kd", "m-a", "f7ba");
  T.rate = await anmeldung(daten, "F7BA-RATE-0012", "leitung", "rl", "m-a", "f7ba");
}, 60000);

afterAll(async () => {
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  await rm(wurzel, { recursive: true, force: true });
});

afterEach(() => {
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  schutz.GRENZEN.altplanupload = { ...grenzeAlt, versuche: 100000 };
});

describe("Produktions-Default (fail-closed AUS)", () => {
  it("ALTPLAN_UPLOAD_AN ist false; config.aktiv lässt nur /status durch und sperrt Upload/Objektwege", () => {
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload/status")).toBe(true);
    expect(uploadMod.config.aktiv("/api/altplan-upload")).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload/UploadObj0000000001")).toBe(false);
  });

  it("Default-Handler: POST/GET/:id/DELETE/:id liefern 404; /status liefert fail-closed Booleans ohne Pfade/Secrets", async () => {
    const post = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: pdf(),
    });
    expect(post.http).toBe(404);
    expect(post.daten.code).toBe("UPLOAD_AUS");

    const getId = await anfrage(uploadMod.default, "/api/altplan-upload/UploadObj0000000001", { token: T.lt });
    expect(getId.http).toBe(404);

    const delId = await anfrage(uploadMod.default, "/api/altplan-upload/UploadObj0000000001", { methode: "DELETE", token: T.lt });
    expect(delId.http).toBe(404);

    // Auch POST auf einen unbekannten Unterweg darf bei Schalter AUS kein 405-Orakel liefern
    expect((await anfrage(uploadMod.default, "/api/altplan-upload/gibt-es-nicht-zz9", { methode: "POST", body: "{}" })).http).toBe(404);
    expect((await anfrage(uploadMod.default, "/api/altplan-upload/gibt-es-nicht-zz9", { methode: "POST", token: T.lt, body: "{}" })).http).toBe(404);

    const st = await anfrage(uploadMod.default, "/api/altplan-upload/status", { token: T.lt });
    expect(st.http).toBe(200);
    expect(st.daten).toMatchObject({
      aktiviert: false,
      bereit: false,
      uploadBereit: false,
      ocrBereit: false,
      schalterAn: false,
      notschalterAktiv: false,
      dsfaFreigabe: false,
      scannerKonfiguriert: false,
      scannerStatus: "nicht_verbunden",
      ocrStatus: "nicht_verbunden",
    });
    expect(st.daten.offeneTore).toEqual(expect.arrayContaining(["schalter_aus", "scanner_daemon", "E-26", "BE-02"]));
    expect(st.text).not.toMatch(/\/data|\/home|CENTRIC_|apiKey|secret|Anna|Weberknecht/i);
  });

  it("Default-Handler liefert 503 ohne Scanner oder ohne DSFA, selbst wenn schalter() wahr wäre", async () => {
    const ohneScanner = baueTestHarness({
      scannerAdapter: erzeugeStandardMalwareScannerAdapter(),
      dsfaFreigabe: true,
    });
    const r1 = await anfrage(ohneScanner.handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: pdf(),
    });
    expect(r1.http).toBe(503);
    expect(r1.daten.code).toBe("SCANNER_NICHT_KONFIGURIERT");
    expect(ohneScanner.speicher.groesse).toBe(0);

    const ohneDsfa = baueTestHarness({ dsfaFreigabe: false });
    const r2 = await anfrage(ohneDsfa.handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: pdf(),
    });
    expect(r2.http).toBe(503);
    expect(r2.daten.code).toBe("UPLOAD_DSFA_AUSSTEHEND");
    expect(ohneDsfa.speicher.groesse).toBe(0);
  });
});

describe("Auth, Rollen, Herkunft, Rate-Limit und KI-Notschalter", () => {
  it("unauthentifiziert → 401 auf allen Wegen (inkl. /status)", async () => {
    const hTest = baueTestHarness();
    expect((await anfrage(hTest.handler, "/api/altplan-upload/status")).http).toBe(401);
    expect((await anfrage(hTest.handler, "/api/altplan-upload", { methode: "POST", contentType: "application/pdf", body: pdf() })).http).toBe(401);
    expect((await anfrage(hTest.handler, "/api/altplan-upload/UploadObj0000000001")).http).toBe(401);
    expect((await anfrage(hTest.handler, "/api/altplan-upload/UploadObj0000000001", { methode: "DELETE" })).http).toBe(401);
  });

  it("falsche Rollen und Sondersitzungen → 403; Leitung (org.edit) und Planung (plan.edit.all) → erlaubt", async () => {
    const hTest = baueTestHarness();
    for (const k of ["ma", "br", "sv", "betr", "falsch", "demo", "kunde"]) {
      expect((await anfrage(hTest.handler, "/api/altplan-upload/status", { token: T[k] })).http, `status:${k}`).toBe(403);
      expect((await anfrage(hTest.handler, "/api/altplan-upload", {
        methode: "POST", token: T[k], contentType: "application/pdf", body: pdf(),
      })).http, `post:${k}`).toBe(403);
    }
    expect((await anfrage(hTest.handler, "/api/altplan-upload/status", { token: T.lt })).http).toBe(200);
    expect((await anfrage(hTest.handler, "/api/altplan-upload/status", { token: T.pl })).http).toBe(200);
    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.pl, contentType: "application/pdf", body: pdf(),
    })).http).toBe(201);
  });

  it("Support- und weitere Sondersitzungen (auch mit Rolle leitung) bleiben strikt gesperrt", async () => {
    const hTest = baueTestHarness();
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const fremde = [
      ["support", { support: true }, 403],
      ["intelligence", { intelligence: true }, 403],
      ["platzhalter", { platzhalter: true }, 403],
      /* arbeitssitzungLesen weist nurSicherung ohne sicherungsschluessel schon mit 401 ab (fail-closed). */
      ["nurSicherung", { nurSicherung: true }, 401],
    ];
    for (const [name, flag, sollHttp] of fremde) {
      const { token } = await sitzungAnlegen(
        { bestand: "f7ba", name, rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-a", ...flag },
        2 * 3600 * 1000,
      );
      expect((await anfrage(hTest.handler, "/api/altplan-upload/status", { token })).http, `status:${name}`).toBe(sollHttp);
      expect((await anfrage(hTest.handler, "/api/altplan-upload", {
        methode: "POST", token, contentType: "application/pdf", body: pdf(),
      })).http, `post:${name}`).toBe(sollHttp);
    }
  });

  it("CSRF/Herkunft, Methodenprüfung, Rate-Limit und KI-Notschalter greifen", async () => {
    const hTest = baueTestHarness();
    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, herkunft: "https://angreifer.example", contentType: "application/pdf", body: pdf(),
    })).http).toBe(403);
    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, herkunft: "ungueltig", contentType: "application/pdf", body: pdf(),
    })).http).toBe(403);
    expect((await anfrage(hTest.handler, "/api/altplan-upload/status", { methode: "POST", token: T.lt })).http).toBe(405);
    expect((await anfrage(hTest.handler, "/api/altplan-upload", { methode: "DELETE", token: T.lt })).http).toBe(405);

    process.env.CENTRIC_KI_NOTSCHALTER = "f7ba/m-a";
    const st = await anfrage(hTest.handler, "/api/altplan-upload/status", { token: T.lt });
    expect(st.http).toBe(200);
    expect(st.daten).toMatchObject({ aktiviert: false, bereit: false, notschalterAktiv: true });
    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, contentType: "application/pdf", body: pdf(),
    })).http).toBe(404);
    delete process.env.CENTRIC_KI_NOTSCHALTER;

    schutz.GRENZEN.altplanupload = { versuche: 1, fenster: 60, sperre: 60, failClosed: true };
    const r1 = await anfrage(hTest.handler, "/api/altplan-upload/status", { token: T.rate });
    const r2 = await anfrage(hTest.handler, "/api/altplan-upload/status", { token: T.rate });
    expect(r1.http).toBe(200);
    expect(r2.http).toBe(429);
  });
});

describe("Validierung, Mandantenisolation, DELETE-Bereinigung und PII-Freiheit", () => {
  it("strikte Content-Length, Magic-Bytes, PDF-Aktiv-Sperre und Seitengrenze", async () => {
    const hTest = baueTestHarness();
    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, contentType: "application/pdf", body: pdf(),
      headers: { "content-length": String(UPLOAD_GRENZEN.bytesMax + 1) },
    })).http).toBe(413);
    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, contentType: "application/pdf", body: pdf(),
      headers: { "content-length": "kaputt" },
    })).http).toBe(400);
    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, contentType: "application/pdf", body: Buffer.alloc(0),
    })).http).toBe(400);
    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, contentType: "text/html", body: Buffer.from("<html>"),
    })).http).toBe(415);
    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, contentType: "application/pdf", body: png(),
    })).http).toBe(415);
    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, contentType: "image/png", body: Buffer.concat([Buffer.from("xx"), png()]),
    })).http).toBe(415);

    for (const aktiv of ["/JavaScript (alert(1))", "/J#61vaScript (x)", "/OpenAction 2 0 R", "/Launch /Win"]) {
      const r = await anfrage(hTest.handler, "/api/altplan-upload", {
        methode: "POST", token: T.lt, contentType: "application/pdf", body: pdf(aktiv),
      });
      expect(r.http, aktiv).toBe(422);
      expect(r.daten.code, aktiv).toBe("UPLOAD_AKTIV");
    }

    const rSeiten = await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, contentType: "application/pdf", body: pdf("1 0 obj<</Type/Pages/Count 51>>endobj"),
    });
    expect(rSeiten.http).toBe(422);
    expect(rSeiten.daten.code).toBe("UPLOAD_SEITEN");

    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, contentType: "image/png", body: png(),
    })).http).toBe(201);
    expect((await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST", token: T.lt, contentType: "image/jpeg", body: jpg(),
    })).http).toBe(201);
  });

  it("Mandantenisolation (404), DELETE löscht Bytes sofort und keine PII-/Pfad-Leaks in Antworten/Logs", async () => {
    const hTest = baueTestHarness();
    const up = await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: pdf("Anna Weberknecht Diagnose F32 /data/geheim.pdf"),
      headers: { "x-filename": "Krankmeldung_Anna_Weberknecht.pdf" },
    });
    expect(up.http).toBe(201);
    expect(up.daten).toMatchObject({ zustand: "neu", typ: "pdf", scanStatus: "ausstehend" });
    expect(up.text).not.toMatch(/Anna|Weberknecht|Diagnose|Krankmeldung|\/data/);

    const id = up.daten.id;
    expect((await anfrage(hTest.handler, `/api/altplan-upload/${id}`, { token: T.lt })).http).toBe(200);
    expect((await anfrage(hTest.handler, `/api/altplan-upload/${id}`, { token: T.lt2 })).http).toBe(404);
    expect((await anfrage(hTest.handler, "/api/altplan-upload/..%2fetc%2fpasswd", { token: T.lt })).http).toBe(404);
    expect((await anfrage(hTest.handler, `/api/altplan-upload/${id}`, { methode: "DELETE", token: T.lt2 })).http).toBe(404);
    expect((await anfrage(hTest.handler, `/api/altplan-upload/${id}`, { methode: "DELETE", token: T.lt, herkunft: "https://angreifer.example" })).http).toBe(403);

    const del = await anfrage(hTest.handler, `/api/altplan-upload/${id}`, { methode: "DELETE", token: T.lt });
    expect(del.http).toBe(200);
    expect(del.daten).toMatchObject({ id, zustand: "verworfen", grund: "abbruch", ablauf: null });
    const k = hTest.speicher.schluessel("f7b:")[0];
    expect(hTest.speicher.roh(k).bytes).toBeNull();

    // Idempotentes zweites DELETE
    expect((await anfrage(hTest.handler, `/api/altplan-upload/${id}`, { methode: "DELETE", token: T.lt })).http).toBe(200);
    expect(JSON.stringify(hTest.auditEvents)).not.toMatch(/Anna|Weberknecht|Diagnose|Krankmeldung|\/data|%PDF/);
  });

  it("dienst.statusFuerSitzung() weist unberechtigte Rollen ab, auch wenn Schalter aus ist", () => {
    const dienst = erzeugeUploadDienst({ schalter: () => false, speicher: erzeugeSpeicherAttrappe() });
    expect(() => dienst.statusFuerSitzung({ bestand: "r", betrieb: "m", person: "p", rolle: "mitarbeiter" })).toThrow();
    expect(() => dienst.statusFuerSitzung({ bestand: "r", betrieb: "m", person: "p", rolle: "leitung", demo: true })).toThrow();
    expect(() => dienst.statusFuerSitzung({ bestand: "r", betrieb: "m", person: "p", rolle: "leitung", nurSicherung: true })).toThrow();
    expect(dienst.statusFuerSitzung({ bestand: "r", betrieb: "m", person: "p", rolle: "leitung" })).toMatchObject({
      schalterAn: false,
      scannerKonfiguriert: false,
      scannerStatus: "SCANNER_NICHT_KONFIGURIERT",
    });
  });
});

describe("pdfSeitenOk: DoS-Schutz und Linearzeit auf 10 MB PDF", () => {
  it("10-MB-PDF mit vielen /Type /Pages Markern wird schnell und fail-closed abgewiesen", () => {
    const marker = "<</Type /Pages /Count 1>>";
    const kopf = Buffer.from("%PDF-1.4\n");
    const wiederholt = marker.repeat(PDF_PAGES_MARKER_MAX + 50);
    const fuell = " ".repeat(UPLOAD_GRENZEN.bytesMax - kopf.length - wiederholt.length - 6);
    const bytes = Buffer.from(`%PDF-1.4\n${wiederholt}${fuell}\n%%EOF`, "latin1");
    expect(bytes.length).toBeLessThanOrEqual(UPLOAD_GRENZEN.bytesMax);

    const start = performance.now();
    const erg = dateiPruefen({ mime: "application/pdf", bytes });
    const dauerMs = performance.now() - start;
    expect(erg.code).toBe("UPLOAD_SEITEN");
    expect(dauerMs).toBeLessThan(2000);
  });

  it("10-MB-PDF ohne Marker-Überlauf wird linear geprüft (ok) und zu tiefe / zu breite Wörterbücher fail-closed", () => {
    const gut = "<</Type /Pages /Resources <</Count 999>> /Count 10>>\n";
    const fuell = "A".repeat(UPLOAD_GRENZEN.bytesMax - 15 - gut.length);
    const okBytes = Buffer.from(`%PDF-1.4\n${gut}${fuell}\n%%EOF`, "latin1");
    expect(okBytes.length).toBe(UPLOAD_GRENZEN.bytesMax);
    const start = performance.now();
    expect(dateiPruefen({ mime: "application/pdf", bytes: okBytes }).ok).toBe(true);
    expect(performance.now() - start).toBeLessThan(2000);

    const zuTief = "<<".repeat(PDF_DICT_TIEFE_MAX + 2) + "/Type /Pages /Count 1" + ">>".repeat(PDF_DICT_TIEFE_MAX + 2);
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf(zuTief) }).code).toBe("UPLOAD_SEITEN");

    const zuBreit = "<</Type /Pages " + " ".repeat(PDF_DICT_FENSTER_MAX + 10) + "/Count 1>>";
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf(zuBreit) }).code).toBe("UPLOAD_SEITEN");

    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf("1 0 obj<</Count 51 /Type /Pages>>endobj") }).code).toBe("UPLOAD_SEITEN");
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf("1 0 obj<</Type /Pages /Count 51") }).code).toBe("UPLOAD_SEITEN");
  });
});

describe("Steckbare Scanner- und OCR-Adapter (fail-closed)", () => {
  it("Standard-Malware-Scanner bleibt nicht_verbunden; defekter Adapter wirft ohne Rohtext", async () => {
    const std = erzeugeStandardMalwareScannerAdapter();
    expect(istMalwareScannerBereit(std)).toBe(false);
    expect(std.pruefe).toBeNull();
    expect(std.pruefeStatus()).toEqual({
      zustand: ADAPTER_STATUS.NICHT_VERBUNDEN,
      verbunden: false,
      grund: "SCANNER_NICHT_KONFIGURIERT",
    });

    const dienst = erzeugeUploadDienst({ schalter: () => true, speicher: erzeugeSpeicherAttrappe(), scanner: std });
    const a = await dienst.hochladen({ bestand: "r", betrieb: "m", person: "p", rolle: "leitung" }, { mime: "application/pdf", bytes: pdf() });
    expect((await dienst.pruefen({ bestand: "r", betrieb: "m", person: "p", rolle: "leitung" }, a.id)).zustand).toBe("neu");

    const kaputt = erzeugeMalwareScannerAdapter({
      scanFn: async () => { throw new Error("Daemon-Fehler: Anna Weberknecht"); },
    });
    expect(istMalwareScannerBereit(kaputt)).toBe(true);
    await expect(kaputt.pruefe(pdf())).rejects.toThrow("SCAN_FEHLER");
  });

  it("OCR-Adapter bleibt ohne DSFA, BE-02, zeroTraining oder loeschfristTage 0..7 strikt fail-closed", async () => {
    const leer = erzeugeOcrPipelineAdapter({ klarnamenGatePruefer: klarnamenLiveGate });
    expect(leer.bereit).toBe(false);
    expect(leer.zustand).toBe(ADAPTER_STATUS.NICHT_VERBUNDEN);
    await expect(leer.auswerten({ mime: "image/png", bytes: png(), mandant: "a".repeat(24) })).rejects.toMatchObject({
      code: OCR_CODES.NICHT_VERBUNDEN,
    });

    const ohneBe02 = erzeugeTestOcrPipelineAdapter({
      dsfaFreigabe: true,
      be02: { ...gueltigeBe02(), avvBestaetigt: false },
      klarnamenGate: { zeroTraining: true, loeschfristTage: 0 },
      klarnamenGatePruefer: klarnamenLiveGate,
    });
    expect(ohneBe02.bereit).toBe(false);
    expect(ohneBe02.zustand).toBe(ADAPTER_STATUS.GESPERRT);
    await expect(ohneBe02.auswerten({ mime: "image/png", bytes: png(), mandant: "a".repeat(24) })).rejects.toMatchObject({
      code: OCR_CODES.BE02_FEHLT,
    });
    expect(ohneBe02.aufrufe).toHaveLength(0);

    const ohneZdr = erzeugeTestOcrPipelineAdapter({
      dsfaFreigabe: true,
      be02: { ...gueltigeBe02(), zdrBestaetigt: false },
      klarnamenGate: { zeroTraining: true, loeschfristTage: 0 },
      klarnamenGatePruefer: klarnamenLiveGate,
    });
    expect(ohneZdr.bereit).toBe(false);

    const ohneZeroTraining = erzeugeTestOcrPipelineAdapter({
      dsfaFreigabe: true,
      be02: gueltigeBe02(),
      klarnamenGate: { zeroTraining: false, loeschfristTage: 0 },
      klarnamenGatePruefer: klarnamenLiveGate,
    });
    expect(ohneZeroTraining.bereit).toBe(false);
    expect(ohneZeroTraining.grund).toBe(OCR_CODES.KLARNAMEN_GATE);

    const fristZuLang = erzeugeTestOcrPipelineAdapter({
      dsfaFreigabe: true,
      be02: gueltigeBe02(),
      klarnamenGate: { zeroTraining: true, loeschfristTage: 8 },
      klarnamenGatePruefer: klarnamenLiveGate,
    });
    expect(fristZuLang.bereit).toBe(false);
    expect(fristZuLang.grund).toBe(OCR_CODES.KLARNAMEN_GATE);

    // Laufzeit-Pause über pruefeFreigabe() sperrt trotz offener Konfigurations-Gates
    const pausiert = erzeugeTestOcrPipelineAdapter({
      dsfaFreigabe: true,
      be02: gueltigeBe02(),
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7, pruefeFreigabe: () => false },
      klarnamenGatePruefer: klarnamenLiveGate,
    });
    expect(pausiert.bereit).toBe(true);
    await expect(pausiert.auswerten({ mime: "image/png", bytes: png(), mandant: "a".repeat(24) })).rejects.toMatchObject({
      code: OCR_CODES.KLARNAMEN_GATE,
    });
    expect(pausiert.aufrufe).toHaveLength(0);

    // Nur wenn alle synthetischen Tore offen sind, läuft der Test-Adapter
    const offen = erzeugeTestOcrPipelineAdapter({
      dsfaFreigabe: true,
      be02: gueltigeBe02(),
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7, pruefeFreigabe: () => ({ erlaubt: true }) },
      klarnamenGatePruefer: klarnamenLiveGate,
      ergebnis: { zeilen: [["F"]] },
    });
    expect(offen.bereit).toBe(true);
    const erg = await offen.auswerten({ mime: "image/png", bytes: png(), mandant: "a".repeat(24) });
    expect(erg).toEqual({ status: "ok", ausgabe: { zeilen: [["F"]] } });
    expect(offen.aufrufe).toEqual([{
      mime: "image/png",
      laenge: png().length,
      mandant: "a".repeat(24),
      zeroTraining: true,
      loeschfristTage: 7,
    }]);
  });
});

describe("Crystal-1.5-Frontend-Komponente AltplanUploadPanel.jsx", () => {
  it("rendert fail-closed Deaktiviert-Status mit DSGVO-Hinweisen und gesperrtem Input", () => {
    const html = renderToStaticMarkup(h(AltplanUploadPanel, {
      initialStatus: {
        aktiviert: false,
        bereit: false,
        offeneTore: ["scanner_daemon", "E-26", "BE-02"],
      },
    }));
    expect(html).toContain("Deaktiviert — Freigabe ausstehend");
    expect(html).toContain("Upload derzeit gesperrt:");
    expect(html).toContain("DSFA E-26 ausstehend");
    expect(html).toContain("AVV/Datenhaltung/Budget");
    expect(html).not.toContain("ZDR"); // kollision-ok: fester Fachbegriff ZDR im statischen UI-Label
    expect(html).toContain("55-Tage-Missbrauchskontrolle");
    expect(html).toContain("keine Zero-Data-Retention-Zusage");
    expect(html).not.toContain("(AVV, Zero-Data-Retention, Budget)");
    expect(html).toContain("Art. 9 DSGVO");
    expect(html).toContain("mandantenisolierte Quarantäne");
    expect(html).toContain("Bitte entfernen Sie vor dem Import Gesundheitsangaben, Abwesenheitsgründe und alle für die Schichtzuordnung entbehrlichen Spalten");
    expect(html).toContain("Obergrenze 7 Tage");
    expect(html).toContain('aria-disabled="true"');
    expect(html).toMatch(/<input[^>]*type="file"[^>]*disabled=""/);
  });

  it("aktiviert Upload-Vorbereitung nur bei Server-Status bereit === true", () => {
    const html = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: {
        aktiviert: true,
        bereit: true,
        offeneTore: [],
      },
    }));
    expect(html).toContain("Lokal bereit — kein externer Dienst");
    expect(html).not.toMatch(/<input[^>]*type="file"[^>]*disabled=""/);
    expect(html).not.toContain('aria-disabled="true"');
  });

  it("hält 0 Hex-Literale und alle Crystal-1.5-Pflichtgrenzen ein", () => {
    const src = readFileSync(path.join(WURZEL, "src/ansichten/AltplanUploadPanel.jsx"), "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(code).not.toMatch(/transition\s*:\s*all|transitionProperty\s*:\s*["']all["']/i);
    expect(code).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
    expect(code).not.toMatch(/onPaste[^\n]*preventDefault/);
    expect(code).toMatch(/var\(--v4-/);
  });
});

describe("PDF-Lexer-Haertung gegen >>-Bypass in Strings/Kommentaren (PR #832 P2-3)", () => {
  it("lehnt PDF mit (>>) /Count 999 und % >>\\n/Count 999 als UPLOAD_SEITEN (422) ab", async () => {
    const hTest = baueTestHarness();
    const pdfStringBypass = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Pages (>>) /Count 999 >>\nendobj\n%%EOF\n", "latin1");
    const r1 = await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: pdfStringBypass,
    });
    expect(r1.http).toBe(422);
    expect(r1.daten.code).toBe("UPLOAD_SEITEN");

    const pdfCommentBypass = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Pages % >>\n/Count 999 >>\nendobj\n%%EOF\n", "latin1");
    const r2 = await anfrage(hTest.handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: pdfCommentBypass,
    });
    expect(r2.http).toBe(422);
    expect(r2.daten.code).toBe("UPLOAD_SEITEN");
  });
});
