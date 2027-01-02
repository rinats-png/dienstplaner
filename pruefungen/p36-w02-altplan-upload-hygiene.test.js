/* ==========================================================================
   P36-W02 — F7B / ALTPLAN-UPLOAD HYGIENE, DOKU-SYNC & FAIL-CLOSED CLIENT-GATE

   Prüft:
     1. Kopfkommentar & Default-Gate in `server/funktionen/altplan-upload.mjs`:
        ALTPLAN_UPLOAD_AN === false, Dev-/Test-Opt-in CENTRIC_ALTPLAN_UPLOAD_LOKAL=true
        korrekt dokumentiert (kein veralteter Hinweis "nicht per Umgebung aktivierbar").
     2. `RECHTEMATRIX.md`-Abgleich: dokumentiert CENTRIC_ALTPLAN_UPLOAD_LOKAL=true,
        POST /:id/freigeben & /:id/uebernommen sowie die bewusste Nicht-Pflicht
        von `f7b.verworfen` in `PFLICHT_ARTEN` (Löschbereinigung darf nie blockieren).
     3. Serververtrag in `server/lib/intelligence/upload/dienst.mjs`:
        `f7b.hochgeladen`/`f7b.freigegeben` sind Pflichtaudit (fail-closed),
        `uebernommen()` löscht Bytes auch bei Audit-Ausfall sofort auf `null`.
     4. Client-Helfer in `src/speicher.js` (`altplanUploadFreigeben`,
        `altplanUploadUebernommen`): strikt fail-closed mit 0 Netzanfragen bei
        inaktivem Status, fehlendem Status, Notschalter, Demo-Sitzung oder
        ungültiger ID; korrekter POST-Aufruf bei aktivem Status + Nicht-Demo.
     5. `AltplanUploadPanel.jsx`: Delegiert an `src/speicher.js`, zeigt
        zustandsabhängig `Freigeben` (`geprueft`) bzw. `Vorschau abschließen & Upload löschen`
        (`freigegeben`), sperrt im Demo-Modus und bei `aktiviert !== true`
        mit 0 Netzanfragen und wahrt Crystal-1.5-/Touch-/WCAG-2.5.3-Invarianten.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../src/icons/CentricIcon.jsx", () => ({
  CentricIcon: ({ name }) => h("span", { "data-icon": name, "aria-hidden": "true" }),
}));

import { ALTPLAN_UPLOAD_AN, config as uploadConfig } from "../server/funktionen/altplan-upload.mjs";
import {
  DATEIFORMAT_MATRIX,
  dateiPruefen,
  erkenneUndPruefeBildformat,
} from "../server/lib/intelligence/upload/grenzen.mjs";
import { pruefeLokaleDokumentSicherheit } from "../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs";
import { erzeugeUploadDienst, UploadFehler } from "../server/lib/intelligence/upload/dienst.mjs";
import { erzeugeTestMalwareScannerAdapter } from "../server/lib/intelligence/upload/scan-attrappe.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import {
  abmelden,
  altplanUploadFreigeben,
  altplanUploadUebernommen,
  demoOeffnen,
} from "../src/speicher.js";
import {
  AltplanUploadPanel,
  standardDateiFreigeben,
  standardDateiHochladen,
  standardDateiUebernommen,
  standardDateiVerwerfen,
  standardStatusLaden,
} from "../src/ansichten/AltplanUploadPanel.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const GUELTIGE_ID = "P36W02Obj0000000001";
const AKTIVER_STATUS = Object.freeze({
  aktiviert: true,
  bereit: true,
  lokalBereit: true,
  notschalterAktiv: false,
  pruefart: "lokal_struktur",
  clamavAktiv: false,
});

const ALT_PETROL_HEX_RE = /#(?:0b7c7c|10222a|017070|0f766e|2c4e5c|3e6478)(?:[0-9a-f]{2})?(?![0-9a-f])/i;

afterEach(() => {
  abmelden(true);
  vi.unstubAllGlobals();
  delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
});

describe("P36-W02: Doku-Sync & Default-Gate (altplan-upload.mjs + RECHTEMATRIX.md)", () => {
  it("hält ALTPLAN_UPLOAD_AN=false und berichtigt den Kopfkommentar zum Dev-/Test-Opt-in", () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    expect(uploadConfig.aktiv("/api/altplan-upload/status")).toBe(true);
    expect(uploadConfig.aktiv("/api/altplan-upload")).toBe(false);
    expect(uploadConfig.aktiv(`/api/altplan-upload/${GUELTIGE_ID}/freigeben`)).toBe(false);
    expect(uploadConfig.aktiv(`/api/altplan-upload/${GUELTIGE_ID}/uebernommen`)).toBe(false);

    const kopf = lies("server/funktionen/altplan-upload.mjs").split("\n").slice(0, 35).join("\n");
    expect(kopf).toContain("ALTPLAN_UPLOAD_AN (`CENTRIC_ALTPLAN_UPLOAD_AN`) wird dynamisch gegen");
    expect(kopf).toContain("betreiber-freigaben");
    expect(kopf).toContain("Vorgabe AUS `false`");
    expect(kopf).toContain("CENTRIC_ALTPLAN_UPLOAD_LOKAL=true");
    expect(kopf).toContain("RECHTEMATRIX.md");
    expect(kopf).not.toContain("nicht per Umgebung aktivierbar");
  });

  it("synchronisiert RECHTEMATRIX.md für Opt-in, PFLICHT_ARTEN-Begründung und Nachweisdatei", () => {
    const matrix = lies("RECHTEMATRIX.md");
    const zeile = matrix.split("\n").find((z) => z.includes("/api/altplan-upload/:id/freigeben"));
    expect(zeile).toBeTruthy();
    expect(zeile).toContain("ALTPLAN_UPLOAD_AN = false");
    expect(zeile).toContain("CENTRIC_ALTPLAN_UPLOAD_LOKAL=true");
    expect(zeile).toContain("POST /:id/freigeben");
    expect(zeile).toContain("POST /:id/uebernommen");
    expect(zeile).toContain("PFLICHT_ARTEN");
    expect(zeile).toContain("f7b.hochgeladen");
    expect(zeile).toContain("f7b.freigegeben");
    expect(zeile).toContain("f7b.verworfen");
    expect(zeile).toContain("pruefungen/p36-w02-altplan-upload-hygiene.test.js");
  });
});

describe("P36-W02: Serververtrag PFLICHT_ARTEN (dienst.mjs)", () => {
  it("hält hochgeladen/freigegeben pflichtig, während uebernommen auch bei Audit-Ausfall sicher löscht", async () => {
    const quell = lies("server/lib/intelligence/upload/dienst.mjs");
    expect(quell).toContain('const PFLICHT_ARTEN = new Set(["f7b.hochgeladen", "f7b.freigegeben"]);');

    const speicher = erzeugeSpeicherAttrappe();
    let seq = 0;
    let auditWirftAuf = null;
    const dienst = erzeugeUploadDienst({
      schalter: () => true,
      speicher,
      scanner: erzeugeTestMalwareScannerAdapter({ modus: "erkennt" }),
      audit: (e) => {
        if (auditWirftAuf && e.art === auditWirftAuf) throw new Error("audit-ausfall");
      },
      jetzt: () => Date.parse("2026-12-26T10:00:00.000Z"),
      zufallId: () => `P36SvcObj${String(++seq).padStart(10, "0")}`,
    });
    const sitzung = { bestand: "p36", betrieb: "m1", person: "lt", rolle: "leitung" };
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF", "latin1");

    const eintrag = await dienst.hochladen(sitzung, { mime: "application/pdf", bytes: pdf });
    const geprueft = await dienst.pruefen(sitzung, eintrag.id);
    expect(geprueft.zustand).toBe("geprueft");

    auditWirftAuf = "f7b.freigegeben";
    await expect(dienst.freigeben(sitzung, eintrag.id)).rejects.toThrow(UploadFehler);
    const key = speicher.schluessel("f7b:").find((k) => k.endsWith(`:${eintrag.id}`));
    expect(speicher.roh(key).zustand).toBe("geprueft");
    expect(speicher.roh(key).bytes).not.toBeNull();

    auditWirftAuf = null;
    const freigegeben = await dienst.freigeben(sitzung, eintrag.id);
    expect(freigegeben.zustand).toBe("freigegeben");

    auditWirftAuf = "f7b.verworfen";
    const uebernommen = await dienst.uebernommen(sitzung, eintrag.id);
    expect(uebernommen).toMatchObject({ id: eintrag.id, zustand: "verworfen", grund: "uebernommen", ablauf: null });
    expect(speicher.roh(key).zustand).toBe("verworfen");
    expect(speicher.roh(key).grund).toBe("uebernommen");
    expect(speicher.roh(key).bytes).toBeNull();
  });
});

describe("P36-W02: Client-Helfer in src/speicher.js (fail-closed, 0 Netzanfragen wenn inaktiv/demo)", () => {
  it("blockiert alle Aufrufe ohne freigegebenen Status oder mit ungültiger ID ohne fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const inaktiveStatus = [
      undefined,
      null,
      {},
      { aktiv: true },
      { aktiviert: false, bereit: true, lokalBereit: true },
      { aktiviert: true, notschalterAktiv: true, lokalBereit: true },
      { aktiviert: true, bereit: false, lokalBereit: false },
    ];
    for (const status of inaktiveStatus) {
      await expect(altplanUploadFreigeben(GUELTIGE_ID, status)).rejects.toMatchObject({ status: 404, code: "UPLOAD_AUS" });
      await expect(altplanUploadUebernommen(GUELTIGE_ID, status)).rejects.toMatchObject({ status: 404, code: "UPLOAD_AUS" });
      await expect(standardDateiFreigeben(GUELTIGE_ID, status)).rejects.toMatchObject({ status: 404, code: "UPLOAD_AUS" });
      await expect(standardDateiUebernommen(GUELTIGE_ID, status)).rejects.toMatchObject({ status: 404, code: "UPLOAD_AUS" });
    }

    for (const schlechtId of ["", "kurz", "../etc/passwd", "ungueltig!zeichen", "a".repeat(65)]) {
      await expect(altplanUploadFreigeben(schlechtId, AKTIVER_STATUS)).rejects.toMatchObject({ status: 400, code: "UPLOAD_EINGABE" });
      await expect(altplanUploadUebernommen(schlechtId, AKTIVER_STATUS)).rejects.toMatchObject({ status: 400, code: "UPLOAD_EINGABE" });
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("verhindert im Demo-Modus jede Netzanfrage für Status, Upload, Verwerfen, Freigeben und Übernommen", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      token: "demo-token-nur-test",
      rolle: "leitung",
      person: "lt",
      betrieb: 0,
      name: "Demo Leitung",
      demo: true,
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await demoOeffnen("demo-1", false);
    fetchMock.mockClear();

    expect(await standardStatusLaden()).toBeNull();
    await expect(standardDateiHochladen({ type: "text/csv", size: 10 })).rejects.toThrow("Demo-Modus");
    await expect(standardDateiVerwerfen(GUELTIGE_ID)).rejects.toThrow("Demo-Modus");
    await expect(altplanUploadFreigeben(GUELTIGE_ID, AKTIVER_STATUS)).rejects.toMatchObject({ status: 403, code: "UPLOAD_AUS" });
    await expect(altplanUploadUebernommen(GUELTIGE_ID, AKTIVER_STATUS)).rejects.toMatchObject({ status: 403, code: "UPLOAD_AUS" });
    await expect(standardDateiFreigeben(GUELTIGE_ID, AKTIVER_STATUS)).rejects.toMatchObject({ status: 403, code: "UPLOAD_AUS" });
    await expect(standardDateiUebernommen(GUELTIGE_ID, AKTIVER_STATUS)).rejects.toMatchObject({ status: 403, code: "UPLOAD_AUS" });

    const html = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: { id: GUELTIGE_ID, zustand: "freigegeben", typ: "csv", groesse: 120, lokaleAuswertung: { plausibel: true } },
    }));
    expect(html).toContain("Deaktiviert");
    expect(html).toMatch(/aria-disabled="true"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Als Entwurf übernehmen \(nicht veröffentlicht\)"/);
    expect(html).not.toContain("Vorschau abschließen &amp; Upload löschen");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sendet bei aktivem Status POST same-origin und behandelt ungültige Antworten sowie Fehlercodes fail-closed", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (url, init) => {
      aufrufe.push({ url, method: init.method, credentials: init.credentials });
      const zustand = url.endsWith("/freigeben") ? "freigegeben" : "verworfen";
      return new Response(JSON.stringify({
        id: GUELTIGE_ID,
        zustand,
        typ: "csv",
        groesse: 120,
        grund: zustand === "verworfen" ? "uebernommen" : null,
        ablauf: null,
      }), { status: 200 });
    });

    const fr = await standardDateiFreigeben(GUELTIGE_ID, AKTIVER_STATUS);
    const ue = await standardDateiUebernommen(GUELTIGE_ID, AKTIVER_STATUS);
    expect(fr.zustand).toBe("freigegeben");
    expect(ue).toMatchObject({ id: GUELTIGE_ID, zustand: "verworfen", grund: "uebernommen" });
    expect(aufrufe).toEqual([
      { url: `/api/altplan-upload/${GUELTIGE_ID}/freigeben`, method: "POST", credentials: "same-origin" },
      { url: `/api/altplan-upload/${GUELTIGE_ID}/uebernommen`, method: "POST", credentials: "same-origin" },
    ]);

    vi.stubGlobal("fetch", async () => new Response(JSON.stringify([{ id: GUELTIGE_ID }]), { status: 200 }));
    await expect(altplanUploadFreigeben(GUELTIGE_ID, AKTIVER_STATUS)).rejects.toMatchObject({ code: "UPLOAD_FEHLER" });

    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({
      fehler: "Übergang im aktuellen Zustand nicht erlaubt.",
      code: "UPLOAD_ZUSTAND",
    }), { status: 409 }));
    await expect(altplanUploadUebernommen(GUELTIGE_ID, AKTIVER_STATUS)).rejects.toMatchObject({
      status: 409,
      code: "UPLOAD_ZUSTAND",
      message: "Übergang im aktuellen Zustand nicht erlaubt.",
    });
  });
});

describe("P36-W02: AltplanUploadPanel.jsx Zustandsbuttons, WCAG 2.5.3 & Crystal 1.5", () => {
  it("rendert Freigeben nur bei geprueft (initial gesperrt) und trennt Als Entwurf übernehmen von Upload verwerfen bei freigegeben", () => {
    const htmlGeprueft = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: { id: GUELTIGE_ID, zustand: "geprueft", typ: "csv", groesse: 120, lokaleAuswertung: { plausibel: true } },
    }));
    expect(htmlGeprueft).toContain("Freigeben");
    expect(htmlGeprueft).toContain('aria-label="Freigeben für die bestätigte Übernahme"');
    expect(htmlGeprueft).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Freigeben für die bestätigte Übernahme"/);
    expect(htmlGeprueft).not.toContain("Als Entwurf übernehmen");
    expect(htmlGeprueft).not.toContain("Vorschau abschließen &amp; Upload löschen");

    const htmlFreigegeben = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: { id: GUELTIGE_ID, zustand: "freigegeben", typ: "csv", groesse: 120, lokaleAuswertung: { plausibel: true } },
    }));
    expect(htmlFreigegeben).toContain("Als Entwurf übernehmen");
    expect(htmlFreigegeben).toContain('aria-label="Als Entwurf übernehmen (nicht veröffentlicht)"');
    expect(htmlFreigegeben).toContain("Upload verwerfen");
    expect(htmlFreigegeben).toContain('aria-label="Upload verwerfen: Entwurf und Originaldatei sofort löschen"');
    expect(htmlFreigegeben).not.toContain("Vorschau abschließen &amp; Upload löschen");
    expect(htmlFreigegeben).not.toContain('aria-label="Freigeben für die bestätigte Übernahme"');

    const htmlInaktiv = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: { aktiviert: false, bereit: true, lokalBereit: true },
      initialErgebnis: { id: GUELTIGE_ID, zustand: "freigegeben", typ: "csv", groesse: 120, lokaleAuswertung: { plausibel: true } },
    }));
    expect(htmlInaktiv).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Als Entwurf übernehmen \(nicht veröffentlicht\)"/);
    for (const [markup, sichtbar, minTreffer] of [
      [htmlGeprueft, "Freigeben", 1],
      [htmlGeprueft, "Verwerfen", 2],
      [htmlFreigegeben, "Als Entwurf übernehmen", 1],
      [htmlFreigegeben, "Upload verwerfen", 1],
    ]) {
      const treffer = [...markup.matchAll(new RegExp(`<button[^>]*aria-label="([^"]+)"[^>]*>(?:(?!</button>).)*?<span>${sichtbar}</span>`, "g"))];
      expect(treffer.length, `Button ${sichtbar} braucht aria-label (${minTreffer}x)`).toBe(minTreffer);
      for (const m of treffer) {
        expect(m[1].toLowerCase().startsWith(sichtbar.toLowerCase()), `${m[1]} startet nicht mit ${sichtbar}`).toBe(true);
      }
    }
  });

  it("wahrt Crystal-1.5-Tokens (0 Alt-Petrol, 0 Hex), >=44px Touch-Ziele und WCAG 2.5.3", () => {
    const src = lies("src/ansichten/AltplanUploadPanel.jsx");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(ALT_PETROL_HEX_RE);
    expect(src).not.toMatch(/transition\s*:\s*all|transitionProperty\s*:\s*["']all["']/i);
    expect(src).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
    expect(src).toMatch(/minHeight:\s*44/);
    expect(src).toMatch(/minWidth:\s*44/);
    expect(src).toContain("altplanUploadFreigeben");
    expect(src).toContain("altplanUploadUebernommen");
    expect(src).not.toContain("console.");
    expect(src).not.toMatch(/\/home\/[a-z0-9_-]+\//i);
  });
});

function baueWebpVp8l(breite, hoehe) {
  const buf = Buffer.alloc(25);
  buf.write("RIFF", 0, "latin1");
  buf.writeUInt32LE(17, 4);
  buf.write("WEBP", 8, "latin1");
  buf.write("VP8L", 12, "latin1");
  buf.writeUInt32LE(5, 16);
  buf[20] = 0x2f;
  const bits = ((breite - 1) & 0x3fff) | (((hoehe - 1) & 0x3fff) << 14);
  buf.writeUInt32LE(bits >>> 0, 21);
  return buf;
}

function baueTiff(breite, hoehe, { le = true, seiten = 1 } = {}) {
  const ifdGroesse = 2 + 2 * 12 + 4;
  const buf = Buffer.alloc(8 + seiten * ifdGroesse);
  const w16 = (off, v) => (le ? buf.writeUInt16LE(v, off) : buf.writeUInt16BE(v, off));
  const w32 = (off, v) => (le ? buf.writeUInt32LE(v, off) : buf.writeUInt32BE(v, off));
  buf.write(le ? "II" : "MM", 0, "latin1");
  w16(2, 42);
  w32(4, 8);
  for (let s = 0; s < seiten; s += 1) {
    const off = 8 + s * ifdGroesse;
    w16(off, 2);
    w16(off + 2, 0x0100); w16(off + 4, 4); w32(off + 6, 1); w32(off + 10, breite);
    w16(off + 14, 0x0101); w16(off + 16, 4); w32(off + 18, 1); w32(off + 22, hoehe);
    w32(off + 26, s + 1 < seiten ? off + ifdGroesse : 0);
  }
  return buf;
}

function baueBmp(breite, hoehe) {
  const pixelBytes = 4;
  const buf = Buffer.alloc(54 + pixelBytes);
  buf.write("BM", 0, "latin1");
  buf.writeUInt32LE(buf.length, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(breite, 18);
  buf.writeInt32LE(hoehe, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  return buf;
}

function baueHeic(breite, hoehe) {
  const box = (typ, payload) => {
    const b = Buffer.alloc(8 + payload.length);
    b.writeUInt32BE(b.length, 0);
    b.write(typ, 4, "latin1");
    payload.copy(b, 8);
    return b;
  };
  const ftyp = box("ftyp", Buffer.from("heic\x00\x00\x00\x00mif1heic", "latin1"));
  const ispePayload = Buffer.alloc(12);
  ispePayload.writeUInt32BE(breite, 4);
  ispePayload.writeUInt32BE(hoehe, 8);
  const ipco = box("ipco", box("ispe", ispePayload));
  const iprp = box("iprp", ipco);
  const meta = box("meta", Buffer.concat([Buffer.alloc(4), iprp]));
  return Buffer.concat([ftyp, meta]);
}

describe("ALT-03 / E-26: Inhaltsbasierte Erkennung & lokaler Sidecar-Decoder (WebP/TIFF/BMP/HEIC)", () => {
  it("erkennt WebP, TIFF (LE/BE), BMP und HEIC/HEIF sicher und markiert sie als lokal dekodierbar", () => {
    const faelle = [
      ["image/webp", "webp", baueWebpVp8l(800, 600)],
      ["image/tiff", "tiff", baueTiff(1024, 768, { le: true })],
      ["image/tiff", "tiff", baueTiff(640, 480, { le: false })],
      ["image/bmp", "bmp", baueBmp(320, 240)],
      ["image/heic", "heic", baueHeic(1200, 900)],
    ];
    for (const [mime, kurz, bytes] of faelle) {
      expect(DATEIFORMAT_MATRIX[mime].decoderUnterstuetzt).toBe(true);
      const erkannt = erkenneUndPruefeBildformat(bytes);
      expect(erkannt).toMatchObject({ ok: true, mime, kurz, decoderUnterstuetzt: true, grund: null });
      const gepr = dateiPruefen({ mime, bytes });
      expect(gepr).toMatchObject({ ok: true, mime, kurz, groesse: bytes.length });
      const strukt = pruefeLokaleDokumentSicherheit({ mime, bytes });
      expect(strukt).toMatchObject({
        ok: true,
        mime,
        kurz,
        nurLokalSidecar: true,
        metadatenBereinigungViaSidecar: true,
        befundCodes: [],
      });
    }
    expect(dateiPruefen({ mime: "image/heif", bytes: baueHeic(640, 480) })).toMatchObject({
      ok: true,
      mime: "image/heic",
      kurz: "heic",
    });
    expect(DATEIFORMAT_MATRIX["application/pdf"].decoderUnterstuetzt).toBe(true);
    expect(DATEIFORMAT_MATRIX["image/png"].decoderUnterstuetzt).toBe(true);
    expect(DATEIFORMAT_MATRIX["image/jpeg"].decoderUnterstuetzt).toBe(true);
  });

  it("blockiert Polyglots, Spoofing, Pixel-Bomben und TIFF-Seitenüberlauf fail-closed", () => {
    const svgWebp = Buffer.concat([baueWebpVp8l(100, 100), Buffer.from("<svg onload=x()>", "latin1")]);
    expect(dateiPruefen({ mime: "image/webp", bytes: svgWebp })).toMatchObject({ ok: false, code: "UPLOAD_AKTIV" });
    expect(dateiPruefen({ mime: "image/webp", bytes: baueBmp(100, 100) })).toMatchObject({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "image/webp", bytes: baueWebpVp8l(15_000, 100) })).toMatchObject({ ok: false, code: "UPLOAD_GROESSE" });
    expect(dateiPruefen({ mime: "image/bmp", bytes: baueBmp(10_000, 10_000) })).toMatchObject({ ok: false, code: "UPLOAD_GROESSE" });
    expect(dateiPruefen({ mime: "image/heic", bytes: baueHeic(15_000, 100) })).toMatchObject({ ok: false, code: "UPLOAD_GROESSE" });
    expect(dateiPruefen({ mime: "image/tiff", bytes: baueTiff(100, 100, { seiten: 51 }) })).toMatchObject({ ok: false, code: "UPLOAD_SEITEN" });
    // Auch PNG-Pixel-Bombe (IHDR > 12000 px) wird fail-closed abgewiesen
    const pngBombe = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(pngBombe, 0);
    pngBombe.writeUInt32BE(13, 8);
    pngBombe.write("IHDR", 12, "latin1");
    pngBombe.writeUInt32BE(20_000, 16);
    pngBombe.writeUInt32BE(20_000, 20);
    expect(dateiPruefen({ mime: "image/png", bytes: pngBombe })).toMatchObject({ ok: false, code: "UPLOAD_GROESSE" });
    // BMP/TIFF/HEIC als CSV getarnt werden als binär/Polyglot geblockt
    expect(pruefeLokaleDokumentSicherheit({ mime: "text/csv", bytes: baueBmp(10, 10) }).code).toBe("UPLOAD_TYP");
    expect(pruefeLokaleDokumentSicherheit({ mime: "text/csv", bytes: baueTiff(10, 10) }).code).toBe("UPLOAD_TYP");
    expect(pruefeLokaleDokumentSicherheit({ mime: "text/csv", bytes: baueHeic(10, 10) }).code).toBe("UPLOAD_TYP");
  });
});
