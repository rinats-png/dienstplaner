/* ==========================================================================
   W-BUNDLE-AC — F7B / 58 LOKALE WERKZEUGSONDE, POST-DURCHSTICH & UI-TRANSPORT
   Synthetische Testdaten; kein Netz, kein echtes Dateisystem für Uploads.
   Alle produktiven Tore (ALTPLAN_UPLOAD_AN, Scanner, DSFA, BE-02) bleiben AUS.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  lokalAusfuehren,
  erzeugeLokalenVerarbeitungsAdapter,
  LokaleVerarbeitungFehler,
  LOKAL_CODES,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import {
  WERKZEUG_CODES,
  WERKZEUG_MELDUNGEN,
  werkzeugeSondieren,
  erzeugeWerkzeugProbe,
} from "../server/lib/intelligence/lokal-dokument/werkzeuge.mjs";
import { erzeugeTestMalwareScannerAdapter } from "../server/lib/intelligence/upload/scan-attrappe.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";

vi.mock("../src/icons/CentricIcon.jsx", () => ({
  CentricIcon: ({ name }) => h("span", { "data-icon": name, "aria-hidden": "true" }),
}));

import {
  AltplanUploadKarte,
  standardDateiHochladen,
  standardDateiVerwerfen,
} from "../src/komponenten/AltplanUploadKarte.jsx";

const WIRT = "127.0.0.1:3000";
const pdf = () => Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF", "latin1");

let wurzel, laden, daten, uploadMod, B, schutz, grenzeAlt, kontoSchreiben, ablageSchluessel;
let nr = 0;
const TOK = {};

const anfrage = async (handler, pfad, { methode = "GET", token, contentType, body, headers = {} } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, "x-forwarded-for": `10.14.${Math.floor(nr / 250)}.${nr % 250}`, ...headers };
  if (methode === "POST" || methode === "DELETE") kopf.origin = `http://${WIRT}`;
  if (contentType) kopf["content-type"] = contentType;
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    body: methode !== "GET" && methode !== "HEAD" ? body : undefined,
  }), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { http: res.status, daten: json, text };
};

const anmelden = async (handler, code, rolle, personId, mandantId) => {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `${rolle} ${personId}`,
    bestand: "f7b-lokal-raum",
    rolle,
    person: personId,
    betrieb: 0,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const res = await anfrage(handler, "/api/anmelden", {
    methode: "POST",
    contentType: "application/json",
    body: JSON.stringify({ zugangscode: code }),
  });
  expect(res.daten.token, res.text).toBeTruthy();
  return res.daten.token;
};

describe("lokalAusfuehren & werkzeuge.mjs (0 € Sonde, fail-closed, ohne Leaks)", () => {
  it("lokalAusfuehren sperrt unbekannte Binaries strikt vor Prozessstart", async () => {
    await expect(lokalAusfuehren("bash", ["-c", "echo nein"])).rejects.toMatchObject({
      code: LOKAL_CODES.EINGABE_UNGUELTIG,
    });
    await expect(lokalAusfuehren("../clamscan", ["--version"])).rejects.toMatchObject({
      code: LOKAL_CODES.EINGABE_UNGUELTIG,
    });
  });

  it("werkzeugeSondieren erkennt clamdscan, Fallback clamscan, fehlendes deu & fehlendes Poppler", async () => {
    const allesOk = await werkzeugeSondieren(async (bin, args) => {
      if (bin === "clamdscan") return { code: 0, stdout: "PONG" };
      if (bin === "tesseract" && args[0] === "--list-langs") return { code: 0, stdout: "eng\ndeu\n" };
      return { code: 0, stdout: "" };
    });
    expect(allesOk).toMatchObject({
      uploadBereit: true,
      auswertungBereit: true,
      clamav: { bereit: true, binaer: "clamdscan", code: null },
      tesseract: { bereit: true, code: null },
      poppler: { bereit: true, code: null },
      fehlend: [],
      meldungen: [],
    });

    const fallback = await werkzeugeSondieren(async (bin, args) => {
      if (bin === "clamdscan" && args[0] === "--ping") return { code: 2, stdout: "/geheimer/pfad" };
      if (bin === "clamdscan") return { code: 0, stdout: "" };
      if (bin === "clamscan") return { code: 0, stdout: "" };
      if (bin === "tesseract" && args[0] === "--list-langs") return { code: 0, stdout: "eng\n" };
      if (bin === "pdftoppm") throw new LokaleVerarbeitungFehler(LOKAL_CODES.WERKZEUG_FEHLT);
      return { code: 0, stdout: "" };
    });
    expect(fallback.uploadBereit).toBe(true);
    expect(fallback.clamav.binaer).toBe("clamscan");
    expect(fallback.auswertungBereit).toBe(false);
    expect(fallback.fehlend).toEqual([WERKZEUG_CODES.TESSERACT_SPRACHE_FEHLT, WERKZEUG_CODES.POPPLER_FEHLT]);
    expect(JSON.stringify(fallback)).not.toMatch(/geheimer|pfad|eng\n/);

    const clamdTot = await werkzeugeSondieren(async (bin, args) => {
      if (bin === "clamdscan" && args[0] === "--ping") return { code: 2, stdout: "" };
      if (bin === "clamdscan") return { code: 0, stdout: "" };
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.WERKZEUG_FEHLT);
    });
    expect(clamdTot.uploadBereit).toBe(false);
    expect(clamdTot.clamav.code).toBe(WERKZEUG_CODES.CLAMD_NICHT_ERREICHBAR);

    const leer = await werkzeugeSondieren(async () => {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.WERKZEUG_FEHLT);
    });
    expect(leer.uploadBereit).toBe(false);
    expect(leer.fehlend).toEqual([
      WERKZEUG_CODES.CLAMAV_FEHLT,
      WERKZEUG_CODES.TESSERACT_FEHLT,
      WERKZEUG_CODES.POPPLER_FEHLT,
    ]);
    expect(leer.meldungen).toContain(WERKZEUG_MELDUNGEN.LOKAL_CLAMAV_FEHLT);
  });

  it("erzeugeWerkzeugProbe bündelt parallele Anfragen und hält TTL ein", async () => {
    let aufrufe = 0;
    let zeit = 1000;
    const probe = erzeugeWerkzeugProbe({
      jetzt: () => zeit,
      ttlOkMs: 5000,
      ttlFehlerMs: 1000,
      ausfuehren: async (bin, args) => {
        aufrufe += 1;
        await new Promise((r) => setTimeout(r, 10));
        if (bin === "tesseract" && args[0] === "--list-langs") return { code: 0, stdout: "deu\n" };
        return { code: 0, stdout: "PONG" };
      },
    });
    const [a, b] = await Promise.all([probe(), probe()]);
    expect(a.auswertungBereit).toBe(true);
    expect(b.auswertungBereit).toBe(true);
    const nachErstlauf = aufrufe;
    expect(nachErstlauf).toBeGreaterThan(0);
    await probe();
    expect(aufrufe).toBe(nachErstlauf);
    zeit += 6000;
    await probe();
    expect(aufrufe).toBeGreaterThan(nachErstlauf);
  });
});

describe("POST /api/altplan-upload mit lokalem 0-€-Adapter & Werkzeugsonde", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-f7b-lokal-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-bundle-ac-test-0123456789";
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

    await B.bestandSchreiben(laden(), "f7b-lokal-raum", {
      version: 9,
      mandanten: [{
        id: "mandant-lokal-2026",
        name: "Synthetischer Betrieb",
        einheiten: [{ id: "einheit-nord" }],
        dienstarten: [{ id: "frueh", kurz: "F", name: "Fruehdienst", start: "06:00", ende: "14:00" }],
        personen: [{
          id: "person-leitung-01",
          vorname: "Sabine",
          nachname: "Musterberg",
          rolle: "leitung",
          personalnummer: "90001",
          bereich: "ALLE",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "einheit-nord" }],
        }],
        abweichungen: {},
        abwesenheiten: [],
        nachrichten: [],
        notrufe: [],
        anfragen: [],
        einstellungen: {},
      }],
    }, { durch: "Pruefung" });

    TOK.leitung = await anmelden(daten, "f7b-ac-leitung-code-001", "leitung", "person-leitung-01", "mandant-lokal-2026");
  });

  afterAll(async () => {
    if (schutz && grenzeAlt) schutz.GRENZEN.altplanupload = grenzeAlt;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("ALTPLAN_UPLOAD_AN bleibt false; lokaleVerarbeitung + Werkzeugsonde erscheinen in /status", async () => {
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);
    const hTest = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      schalter: () => false,
      werkzeugProbe: async () => ({
        uploadBereit: false,
        auswertungBereit: false,
        fehlend: [WERKZEUG_CODES.CLAMAV_FEHLT],
        meldungen: [WERKZEUG_MELDUNGEN.LOKAL_CLAMAV_FEHLT],
      }),
    });
    const st = await anfrage(hTest, "/api/altplan-upload/status", { token: TOK.leitung });
    expect(st.http).toBe(200);
    expect(st.daten.bereit).toBe(false);
    expect(st.daten.lokalBereit).toBe(false);
    expect(st.daten.lokaleWerkzeuge).toEqual({
      uploadBereit: false,
      auswertungBereit: false,
      fehlend: [WERKZEUG_CODES.CLAMAV_FEHLT],
      meldungen: [WERKZEUG_MELDUNGEN.LOKAL_CLAMAV_FEHLT],
    });
  });

  it("POST /api/altplan-upload nutzt lokalen 0-€-Adapter ohne Klartext-PII-Leaks", async () => {
    const lokalOk = erzeugeLokalenVerarbeitungsAdapter({
      scannerBereit: true,
      dsfaFreigabe: true,
      netzwerkIsoliert: true,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7 },
      ocrEngine: async () => ({
        format: "text",
        quelle: "pdftotext",
        inhalt: "Name\t01.12.2026\nSabine Musterberg\tF\n",
      }),
    });
    const hTest = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      schalter: () => true,
      dsfaFreigabe: true,
      scannerAdapter: erzeugeTestMalwareScannerAdapter({ modus: "erkennt" }),
      lokalAdapter: lokalOk,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      zufallId: () => "LokalObj0000000001",
    });

    const st = await anfrage(hTest, "/api/altplan-upload/status", { token: TOK.leitung });
    expect(st.http).toBe(200);
    expect(st.daten.lokalBereit).toBe(true);
    expect(st.daten.ocrBereit).toBe(false);
    expect(st.daten.bereit).toBe(true);

    const post = await anfrage(hTest, "/api/altplan-upload", {
      methode: "POST",
      token: TOK.leitung,
      contentType: "application/pdf",
      body: pdf(),
      headers: { "x-altplan-monat": "2026-12" },
    });
    expect(post.http).toBe(201);
    expect(post.daten.lokaleAuswertung).toMatchObject({
      verarbeitungsweg: "lokal_0eur",
      quelle: "pdftotext",
      format: "text",
      spaltenAnzahl: 2,
      zuordnungenAnzahl: 1,
      plausibel: true,
      fehlerAnzahl: 0,
    });
    expect(post.daten.lokaleAuswertung.vorschauHash).toMatch(/^[0-9a-f]{64}$/);
    expect(post.text).not.toMatch(/Sabine|Musterberg/);
  });

  it("POST liefert fail-closed 503 ohne Rohtext-Leak, wenn die lokale Engine fehlschlägt", async () => {
    const lokalKaputt = erzeugeLokalenVerarbeitungsAdapter({
      scannerBereit: true,
      dsfaFreigabe: true,
      netzwerkIsoliert: true,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7 },
      ocrEngine: async () => { throw new Error("Interner Pfad /geheim/daten"); },
    });
    const hTest = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      schalter: () => true,
      dsfaFreigabe: true,
      scannerAdapter: erzeugeTestMalwareScannerAdapter({ modus: "erkennt" }),
      lokalAdapter: lokalKaputt,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      zufallId: () => "LokalObj0000000002",
    });
    const post = await anfrage(hTest, "/api/altplan-upload", {
      methode: "POST",
      token: TOK.leitung,
      contentType: "application/pdf",
      body: pdf(),
    });
    expect(post.http).toBe(503);
    expect(post.daten.code).toBe(LOKAL_CODES.FEHLER);
    expect(post.text).not.toMatch(/geheim|daten/);
  });
});

describe("AltplanUploadKarte — Werkzeugmeldungen & Standard-HTTP-Transport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rendert feste Werkzeugmeldungen bei fehlenden lokalen Hilfsprogrammen", () => {
    const html = renderToStaticMarkup(h(AltplanUploadKarte, {
      initialStatus: {
        aktiviert: false,
        bereit: false,
        offeneTore: ["scanner_daemon", "E-26"],
        lokaleWerkzeuge: {
          uploadBereit: false,
          auswertungBereit: false,
          fehlend: [WERKZEUG_CODES.CLAMAV_FEHLT],
          meldungen: [WERKZEUG_MELDUNGEN.LOKAL_CLAMAV_FEHLT],
        },
      },
    }));
    expect(html).toContain(WERKZEUG_MELDUNGEN.LOKAL_CLAMAV_FEHLT);
  });

  it("standardDateiHochladen & standardDateiVerwerfen nutzen same-origin POST/DELETE fail-closed", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (url, init) => {
      aufrufe.push({ url, method: init.method, credentials: init.credentials });
      return new Response(JSON.stringify({ id: "LokalObj0000000009", zustand: "neu" }), { status: 201 });
    });
    const fakeDatei = { type: "application/pdf", size: 12 };
    const hoch = await standardDateiHochladen(fakeDatei);
    expect(hoch.id).toBe("LokalObj0000000009");
    await standardDateiVerwerfen("LokalObj0000000009");
    expect(aufrufe).toEqual([
      { url: "/api/altplan-upload", method: "POST", credentials: "same-origin" },
      { url: "/api/altplan-upload/LokalObj0000000009", method: "DELETE", credentials: "same-origin" },
    ]);

    vi.stubGlobal("fetch", async () => new Response("{}", { status: 503 }));
    await expect(standardDateiHochladen(fakeDatei)).rejects.toThrow("Das Hochladen ist derzeit nicht möglich.");
    await expect(standardDateiVerwerfen("LokalObj0000000009")).rejects.toThrow("Das Verwerfen ist fehlgeschlagen.");
    await expect(standardDateiVerwerfen("")).rejects.toThrow("Ungültige Kennung.");
  });
});
