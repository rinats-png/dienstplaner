/* ==========================================================================
   E-26: DOKUMENTENVERARBEITUNG — END-TO-END-VERTRÄGE (UI, API-CLIENT,
   VARIANTES C/D, SIGNATURFRISCHE, FORMATMATRIX & BETREIBERKONSOLE § 7)

   Rein synthetische Daten; kein Netz, keine echten Kundendokumente,
   keine PII oder Dateinamen im Betreiberstatus.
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

import {
  AltplanUploadPanel,
  standardDateiHochladen,
  standardDateiVerwerfen,
} from "../src/ansichten/AltplanUploadPanel.jsx";
import { BetreiberDokStatus } from "../src/komponenten/betreiber-dok-status.jsx";
import { BetreiberDatenschutz } from "../src/ansichten/betreiber-governance.jsx";
import {
  altplanBetriebEinstellungSetzen,
  altplanUploadEntwurfUebernehmen,
  altplanUploadEntwurfVorschau,
  altplanUploadUebernommen,
  betreiberDokStatusLesen,
  betreiberDokNotschalterSetzen,
} from "../src/speicher.js";
import { UPLOAD_GRENZEN, DATEIFORMAT_MATRIX } from "../server/lib/intelligence/upload/grenzen.mjs";
import { erzeugeUploadDienst } from "../server/lib/intelligence/upload/dienst.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { erzeugeTestMalwareScannerAdapter } from "../server/lib/intelligence/upload/scan-attrappe.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

const SAUBER_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "latin1");
const SITZ_LEITUNG = Object.freeze({ bestand: "e26a", betrieb: "m-1", person: "lt-1", rolle: "leitung" });
const AKTIVER_STATUS = Object.freeze({
  aktiviert: true,
  bereit: true,
  uploadBereit: true,
  lokalBereit: true,
  varianteC: true,
  betriebAktiviert: true,
  globalNotschalter: false,
  betriebNotschalter: false,
  signaturStatus: "ok",
  signaturAlterTage: 1.2,
  signaturAlterStunden: 28.8,
  pruefart: "clamav_sidecar",
  clamavAktiv: true,
  offeneTore: [],
  sperrgruende: [],
});

const BETREIBER_SITZ = Object.freeze({ rolle: "betreiber", zweifaktor: true });

function baueBetreiberDaten(override = {}) {
  return {
    ok: true,
    globalerStatus: "bereit",
    varianteC: true,
    schalter: {
      CENTRIC_ALTPLAN_UPLOAD_LOKAL: true,
      CENTRIC_DOK_FAIL_CLOSED_SCANNER: true,
      CENTRIC_DOK_ERZWINGE_DSFA: false,
      CENTRIC_DOK_DSFA_FREIGABE: false,
      ALTPLAN_UPLOAD_AN: false,
    },
    sidecars: {
      ocrKonfiguriert: true,
      clamavKonfiguriert: true,
      ocrErreichbar: true,
      clamavErreichbar: true,
      ocrCode: null,
      clamavCode: null,
      uploadBereit: true,
      auswertungBereit: true,
    },
    signatur: {
      signaturStatus: "ok",
      signaturAlterTage: 1.5,
      signaturAlterStunden: 36,
      letzteSignaturAktualisierung: "2027-01-01T08:00:00.000Z",
    },
    sperrgruende: ["dsfa_ausstehend"],
    notschalter: {
      global: { gesperrt: false, geaendertAm: null, geaendertDurch: null, grund: null },
      betriebe: [],
    },
    betriebe: [
      {
        mandantHash: "0123456789abcdef01234567",
        betriebAktiviert: true,
        automatisch: true,
        betriebNotschalter: false,
        effektivAktiv: true,
        sperrgruende: [],
        geaendertAm: null,
        revision: 0,
      },
    ],
    quarantaene: {
      offeneVorgaenge: 2,
      ueberfaelligeBereinigungen: 0,
      inhaltsleereNachweise: 5,
    },
    fehlerZaehler: {
      scanner_fehler: 1,
      scanner_signatur_veraltet: 0,
      ocr_fehler: 3,
      upload_fehler: 0,
      speicher_fehler: 0,
      frist_ueberfaellig: 0,
    },
    fehlerAktualisiertAm: "2027-01-01T12:00:00.000Z",
    ...override,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("E-26 (1): 24h-Obergrenze Originaldateien vs. 7d-Nachweisdeckel & sofortige Löschung", () => {
  it("trennt originalFristMaxMs (24h) sauber von nachweisFristMaxMs (7d) und lehnt längere Originalfristen ab", () => {
    expect(UPLOAD_GRENZEN.originalFristMaxMs).toBe(24 * 3_600_000);
    expect(UPLOAD_GRENZEN.nachweisFristMaxMs).toBe(7 * 24 * 3_600_000);
    expect(UPLOAD_GRENZEN.fristOffenVorgabeMs).toBe(24 * 3_600_000);
    expect(UPLOAD_GRENZEN.fristFreigegebenVorgabeMs).toBe(24 * 3_600_000);

    const speicher = erzeugeSpeicherAttrappe();
    expect(() => erzeugeUploadDienst({
      schalter: () => true,
      speicher,
      fristen: { offenMs: UPLOAD_GRENZEN.originalFristMaxMs + 1 },
    })).toThrow();
    expect(() => erzeugeUploadDienst({
      schalter: () => true,
      speicher,
      fristen: { freigegebenMs: UPLOAD_GRENZEN.originalFristMaxMs + 1 },
    })).toThrow();
  });

  it("löscht Bytes sofort bei uebernommen, verwerfen und scan_befall", async () => {
    const baue = (modus) => {
      const speicher = erzeugeSpeicherAttrappe();
      const scanner = erzeugeTestMalwareScannerAdapter({ modus });
      const dienst = erzeugeUploadDienst({
        schalter: () => true,
        speicher,
        scanner,
      });
      const findeRoh = (id) => {
        const key = speicher.schluessel("f7b:").find((k) => k.endsWith(`:${id}`));
        return key ? speicher.roh(key) : null;
      };
      return { dienst, findeRoh };
    };

    const okFall = baue("sauber");
    const u1 = await okFall.dienst.hochladen(SITZ_LEITUNG, { mime: "application/pdf", bytes: SAUBER_PDF });
    expect((await okFall.dienst.pruefen(SITZ_LEITUNG, u1.id)).zustand).toBe("geprueft");
    expect((await okFall.dienst.freigeben(SITZ_LEITUNG, u1.id)).zustand).toBe("freigegeben");
    const ue = await okFall.dienst.uebernommen(SITZ_LEITUNG, u1.id);
    expect(ue).toMatchObject({ zustand: "verworfen", grund: "uebernommen" });
    expect(okFall.findeRoh(u1.id).bytes).toBeNull();

    const abbrFall = baue("sauber");
    const u2 = await abbrFall.dienst.hochladen(SITZ_LEITUNG, { mime: "application/pdf", bytes: SAUBER_PDF });
    const vw = await abbrFall.dienst.verwerfen(SITZ_LEITUNG, u2.id);
    expect(vw).toMatchObject({ zustand: "verworfen", grund: "abbruch" });
    expect(abbrFall.findeRoh(u2.id).bytes).toBeNull();

    const befallFall = baue("befall");
    const u3 = await befallFall.dienst.hochladen(SITZ_LEITUNG, { mime: "application/pdf", bytes: SAUBER_PDF });
    const bf = await befallFall.dienst.pruefen(SITZ_LEITUNG, u3.id);
    expect(bf).toMatchObject({ zustand: "verworfen", grund: "scan_befall" });
    expect(befallFall.findeRoh(u3.id).bytes).toBeNull();
  });

  it("meldet bei Speicherfehler in altplanUploadUebernommen / standardDateiVerwerfen niemals Erfolg", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({
      fehler: "Speicherfehler",
      code: "SPEICHER_FEHLER",
    }), { status: 503 }));
    await expect(altplanUploadUebernommen("E26ValidUploadId0001", AKTIVER_STATUS)).rejects.toMatchObject({
      status: 503,
      code: "SPEICHER_FEHLER",
    });
    await expect(standardDateiVerwerfen("E26ValidUploadId0001")).rejects.toMatchObject({
      code: "SPEICHER_FEHLER",
    });
  });
});

describe("E-26 (2): Variante C, Variante D Rollen, Überschneidungen & Mitarbeiterzuordnung", () => {
  it("rendert Upload-Hinweis Variante D, 24h/7d-Grenzen, E26-D und E26-E ohne Vorab-Schwärzungszwang", () => {
    const html = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: "E26PanelObj00000001",
        typ: "csv",
        groesse: 512,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: false,
          unbekanntePersonenAnzahl: 1,
          schwaerzung: { ersatzAnzahl: 1, vorschauZeilen: ["[PERSON-1];01.01.2027;F"] },
          plausibilitaet: { fehlerCodes: ["MEHRDEUTIGE_PERSON", "UNBEKANNTE_PERSON"], warnungCodes: [] },
        },
      },
    }));
    expect(html).toContain("0 €, 0 Credits");
    expect(html).toContain("keine externe KI und kein Gemini-Aufruf");
    expect(html).toContain("Keine verpflichtende Vorab-Schwärzungsanwendung");
    expect(html).toContain("keine zusätzliche wiederkehrende Bestätigungsmaske");
    expect(html).toContain("Art. 9 DSGVO");
    expect(html).toContain("24-Stunden-Grenze");
    expect(html).toContain("Obergrenze 7 Tage");
    expect(html).toContain("data-altplan-ueberschneidung");
    expect(html).toContain('value="schuetzen"');
    expect(html).toContain('value="ueberspringen"');
    expect(html).toContain('value="ersetzen"');
    expect(html).toContain("Keine automatische Veröffentlichung");
    expect(html).toContain("data-altplan-zuordnung-hinweis");
    expect(html).toContain("keine Mitarbeiterkonten automatisch angelegt");
    expect(html).toContain("keine Einladungen versendet");
  });

  it("erlaubt leitung & planer, sperrt alle anderen Rollen und reserviert Variante-C-Umschaltung für leitung", () => {
    const htmlLeitung = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
    }));
    expect(htmlLeitung).not.toMatch(/<input[^>]*type="file"[^>]*disabled=""/);
    expect(htmlLeitung).toContain("data-altplan-betrieb-steuerung");
    expect(htmlLeitung).toContain("Für Betrieb deaktivieren");

    const htmlPlaner = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "planer",
      initialStatus: AKTIVER_STATUS,
    }));
    expect(htmlPlaner).not.toMatch(/<input[^>]*type="file"[^>]*disabled=""/);
    expect(htmlPlaner).not.toContain("data-altplan-betrieb-steuerung");
    expect(htmlPlaner).not.toContain("Für Betrieb deaktivieren");

    for (const fremdeRolle of ["mitarbeiter", "betriebsrat", "subplaner", "kunde", "betreiber"]) {
      const html = renderToStaticMarkup(h(AltplanUploadPanel, {
        rolle: fremdeRolle,
        initialStatus: AKTIVER_STATUS,
      }));
      expect(html, fremdeRolle).toMatch(/<input[^>]*type="file"[^>]*disabled=""/);
      expect(html, fremdeRolle).not.toContain("data-altplan-betrieb-steuerung");
    }
  });

  it("sperrt bei deaktiviertem Betrieb, Betriebs- oder Global-Notschalter fail-closed und sendet exakte Allowlist", async () => {
    for (const patch of [
      { betriebAktiviert: false, sperrgruende: ["betrieb_deaktiviert"] },
      { betriebNotschalter: true, sperrgruende: ["betrieb_notschalter"] },
      { globalNotschalter: true, sperrgruende: ["global_notschalter"] },
    ]) {
      const html = renderToStaticMarkup(h(AltplanUploadPanel, {
        rolle: "leitung",
        initialStatus: { ...AKTIVER_STATUS, ...patch },
      }));
      expect(html).toMatch(/<input[^>]*type="file"[^>]*disabled=""/);
    }

    const aufrufe = [];
    vi.stubGlobal("fetch", async (url, init) => {
      aufrufe.push({ url, method: init.method, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({
        varianteC: true,
        betriebAktiviert: false,
        aktiviert: false,
        sperrgruende: ["betrieb_deaktiviert"],
      }), { status: 200 });
    });
    const erg = await altplanBetriebEinstellungSetzen(false, { grund: "Wartung" });
    expect(erg.betriebAktiviert).toBe(false);
    expect(aufrufe).toEqual([{
      url: "/api/altplan-upload/betrieb-einstellung",
      method: "POST",
      body: { aktiviert: false, grund: "Wartung" },
    }]);
    await expect(altplanBetriebEinstellungSetzen("ja")).rejects.toMatchObject({ code: "UPLOAD_EINGABE" });
  });
});

describe("E-26 (3): Signatur-Frische (ok / warnung >4d / abgelaufen >7d mit 503) & Formatmatrix", () => {
  it("zeigt Warnung >4d bei erlaubtem Upload und Sperre >7d bei HTTP 503", async () => {
    const htmlOk = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "planer",
      initialStatus: { ...AKTIVER_STATUS, signaturStatus: "ok", signaturAlterTage: 2 },
    }));
    expect(htmlOk).not.toContain("data-altplan-signatur-hinweis");

    const htmlWarn = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "planer",
      initialStatus: { ...AKTIVER_STATUS, signaturStatus: "warnung", signaturAlterTage: 5.2 },
    }));
    expect(htmlWarn).toContain("data-altplan-signatur-hinweis");
    expect(htmlWarn).toContain("Virensignaturen veraltet");
    expect(htmlWarn).not.toMatch(/<input[^>]*type="file"[^>]*disabled=""/);

    const htmlAbgelaufen = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "planer",
      initialStatus: { ...AKTIVER_STATUS, signaturStatus: "abgelaufen", signaturAlterTage: 8.1 },
    }));
    expect(htmlAbgelaufen).toContain("data-altplan-signatur-hinweis");
    expect(htmlAbgelaufen).toContain('role="alert"');
    expect(htmlAbgelaufen).toContain("Virensignaturen abgelaufen");
    expect(htmlAbgelaufen).toMatch(/<input[^>]*type="file"[^>]*disabled=""/);

    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({
      code: "SIGNATUR_ABGELAUFEN",
      fehler: "Virensignaturen veraltet.",
    }), { status: 503 }));
    await expect(standardDateiHochladen({ type: "application/pdf", size: 64 })).rejects.toMatchObject({
      code: "SIGNATUR_ABGELAUFEN",
      message: expect.stringContaining("über 7 Tage"),
    });
  });

  it("akzeptiert PDF, PNG, JPEG, HEIC/HEIF, WebP, TIFF, BMP, CSV und XLSX inkl. mobiler Kamera", async () => {
    const html = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
    }));
    expect(html).toContain("PDF, PNG, JPEG, HEIC/HEIF, WebP, TIFF, BMP, CSV oder XLSX");
    expect(html).toContain('capture="environment"');
    for (const ext of [".webp", ".tif", ".tiff", ".bmp", ".heic", ".heif"]) {
      expect(html, ext).toContain(ext);
    }
    for (const mime of ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/tiff", "image/bmp", "image/heic"]) {
      expect(DATEIFORMAT_MATRIX[mime].decoderUnterstuetzt, mime).toBe(true);
    }

    const gesendet = [];
    vi.stubGlobal("fetch", async (url, init) => {
      gesendet.push({ url, ct: init.headers["content-type"] });
      return new Response(JSON.stringify({ id: "E26FormatObj0000001", zustand: "geprueft" }), { status: 201 });
    });
    for (const [type, name, erwartet] of [
      ["image/webp", "plan.webp", "image/webp"],
      ["image/tiff", "plan.tiff", "image/tiff"],
      ["", "scan.tif", "image/tiff"],
      ["image/bmp", "plan.bmp", "image/bmp"],
      ["image/heic", "foto.heic", "image/heic"],
      ["image/heif", "foto.heif", "image/heif"],
    ]) {
      await standardDateiHochladen({ type, name, size: 128 });
      expect(gesendet.at(-1)).toEqual({ url: "/api/altplan-upload", ct: erwartet });
    }
    await expect(standardDateiHochladen({ type: "image/svg+xml", name: "x.svg", size: 64 }))
      .rejects.toThrow("Erlaubt sind ausschließlich");
  });
});

describe("E-26 (4): Betreiberkonsole (§ 7), 0 PII/Inhalte, getrennte Schalter & 0 Inline-Styles", () => {
  it("rendert alle 13 §7-Punkte, getrennte Schalter und blendet injizierte Dokumentinhalte aus", () => {
    const html = renderToStaticMarkup(h(BetreiberDokStatus, {
      sitz: BETREIBER_SITZ,
      vorgabeDaten: baueBetreiberDaten({
        dateiname: "geheim-dienstplan-mueller.pdf",
        ocrText: "Anna Weberknecht Diagnose",
        dokumentInhalt: "VERTRAULICH-INHALT",
      }),
    }));
    expect(html).toContain("Keine Einsicht in Kundendokumente über die Betreiberkonsole.");
    expect(html).toContain("Global: Bereit");
    expect(html).toContain("OCR: verfügbar");
    expect(html).toContain("Scanner (ClamAV): verfügbar");
    expect(html).toContain("Signaturalter: 1,5 Tage (36 Std.)");
    expect(html).toContain("2027-01-01 08:00:00");
    for (const name of [
      "CENTRIC_ALTPLAN_UPLOAD_LOKAL",
      "CENTRIC_DOK_FAIL_CLOSED_SCANNER",
      "CENTRIC_DOK_ERZWINGE_DSFA",
      "CENTRIC_DOK_DSFA_FREIGABE",
      "ALTPLAN_UPLOAD_AN",
    ]) {
      expect(html, name).toContain(name);
    }
    expect(html).toMatch(/data-dok-schalter="CENTRIC_ALTPLAN_UPLOAD_LOKAL"[\s\S]*?>aktiv</);
    expect(html).toMatch(/data-dok-schalter="ALTPLAN_UPLOAD_AN"[\s\S]*?>aus</);
    expect(html).toContain("0123456789abcdef01234567");
    expect(html).toContain("DSFA-Freigabe ausstehend");
    expect(html).toContain("Offene Verarbeitungsvorgänge: <strong>2</strong>");
    expect(html).toContain("Überfällige Bereinigungen: <strong>0</strong>");
    expect(html).toContain("Scanner-Fehler: 1");
    expect(html).toContain("OCR-Fehler: 3");
    expect(html).toContain("Globaler Notschalter (frische 2FA Pflicht)");
    expect(html).toContain("Betriebsspezifische Sperr-/Freigabesteuerung (frische 2FA Pflicht)");

    expect(html).not.toContain("geheim-dienstplan-mueller.pdf");
    expect(html).not.toContain("Anna Weberknecht");
    expect(html).not.toContain("VERTRAULICH-INHALT");

    expect(renderToStaticMarkup(h(BetreiberDokStatus, {
      sitz: { rolle: "leitung" },
      vorgabeDaten: baueBetreiberDaten(),
    }))).toBe("");
    expect(renderToStaticMarkup(h(BetreiberDokStatus, {
      sitz: { rolle: "betreiber", zweifaktor: false },
      vorgabeDaten: baueBetreiberDaten(),
    }))).toBe("");

    const govHtml = renderToStaticMarkup(h(BetreiberDatenschutz, {
      sitz: BETREIBER_SITZ,
      vorgabeDaten: { meldungen: { vorfaelle: [] } },
      vorgabeDokStatus: baueBetreiberDaten(),
    }));
    expect(govHtml).toContain("data-betreiber-dok-status");
  });

  it("transportiert GET/POST exakt nach E26-1-Vertrag und erzwingt 2FA-Fehlerweitergabe", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (url, init) => {
      aufrufe.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      return new Response(JSON.stringify({ ok: true, bereich: "global", gesperrt: true }), { status: 200 });
    });
    expect((await betreiberDokStatusLesen()).ok).toBe(true);
    expect((await betreiberDokNotschalterSetzen({ globalGesperrt: true, grund: "Test", code: "123456" })).ok).toBe(true);
    expect(aufrufe).toEqual([
      { url: "/api/betreiber/dokumentenverarbeitung", method: "GET", body: null },
      {
        url: "/api/betreiber/dokumentenverarbeitung/notschalter",
        method: "POST",
        body: { globalGesperrt: true, grund: "Test", code: "123456" },
      },
    ]);

    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({
      fehler: "Frischer Code erforderlich.",
      zweifaktor: "erforderlich",
    }), { status: 401 }));
    await expect(betreiberDokNotschalterSetzen({ globalGesperrt: true, code: "" })).rejects.toMatchObject({
      status: 401,
      zweifaktor: "erforderlich",
    });
  });

  it("hält 0 Inline-Styles, 0 Hex-/RGB-Literale und 0 Verbotsmuster in BetreiberDokStatus und AltplanUploadPanel", () => {
    const dokSrc = lies("src/komponenten/betreiber-dok-status.jsx");
    expect(dokSrc).not.toMatch(/style=\{\{/);
    expect(dokSrc).not.toMatch(/style=\{/);
    expect(dokSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(dokSrc).not.toMatch(/rgba?\(/);
    expect(dokSrc).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
    expect(dokSrc).not.toContain("console.");
    expect(dokSrc).not.toMatch(/\/home\/[a-z0-9_-]+\//i);

    const govSrc = lies("src/ansichten/betreiber-governance.jsx");
    expect(govSrc).not.toMatch(/style=\{\{/);
    expect(govSrc).toContain("BetreiberDokStatus");

    const panelSrc = lies("src/ansichten/AltplanUploadPanel.jsx");
    expect(panelSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(panelSrc).not.toMatch(/transition\s*:\s*all|transitionProperty\s*:\s*["']all["']/i);
    expect(panelSrc).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
    expect(panelSrc).not.toContain("console.");
    expect(panelSrc).not.toMatch(/\/home\/[a-z0-9_-]+\//i);
  });
});

describe("E-26 (5): Scanner-Signatur unbekannt, 24h-Neustart-Bereinigung & Entwurfsübernahme (E26-D/E)", () => {
  it("rendert scanner_signatur_unbekannt in beiden Oberflächen und trennt Entwurfsübernahme von Vorschau-Abschluss", () => {
    const dokHtml = renderToStaticMarkup(h(BetreiberDokStatus, {
      sitz: BETREIBER_SITZ,
      vorgabeDaten: baueBetreiberDaten({ globalerStatus: "gesperrt", sperrgruende: ["scanner_signatur_unbekannt"] }),
    }));
    expect(dokHtml).toContain("Der geladene Stand der Virensignaturen ist unbekannt.");

    const panelFrei = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: "E26DraftObj00000001",
        typ: "csv",
        groesse: 256,
        zustand: "freigegeben",
        lokaleAuswertung: { plausibel: true, schwaerzung: { ersatzAnzahl: 0, vorschauZeilen: [] }, plausibilitaet: { fehlerCodes: [], warnungCodes: [] } },
      },
    }));
    expect(panelFrei).toContain("data-altplan-entwurf-import");
    expect(panelFrei).toContain("Entwurfsvorschau laden");
    expect(panelFrei).toContain("Als Entwurf übernehmen");
    expect(panelFrei).toContain("Upload verwerfen");
    expect(panelFrei).not.toContain("Vorschau abschließen &amp; Upload löschen");
    expect(panelFrei).toContain("ohne Veröffentlichung");
  });

  it("bewahrt entwurfGespeichert: true & bereinigungOffen: true bei 500 nach Speicherung und sendet normalisierte Entscheidungen", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (url, init) => {
      aufrufe.push({ url, method: init.method, body: JSON.parse(init.body) });
      if (url.endsWith("/entwurf-vorschau")) {
        return new Response(JSON.stringify({ bestaetigung: "a".repeat(64), planRevision: "3", uebernahmeMoeglich: true }), { status: 200 });
      }
      return new Response(JSON.stringify({
        fehler: "Entwurf gespeichert, Bereinigung fehlgeschlagen.",
        code: "UPLOAD_INTERN",
        entwurfGespeichert: true,
        bereinigungOffen: true,
        stand: "4",
        monate: [{ ym: "2027-02", basisVersion: 1, marke: null, zellen: 2 }],
        zellen: 2,
      }), { status: 500 });
    });

    const vs = await altplanUploadEntwurfVorschau("E26DraftObj00000001", AKTIVER_STATUS, {
      monat: "2027-02",
      ueberschneidungModus: "schuetzen",
    });
    expect(vs.planRevision).toBe("3");
    await expect(altplanUploadEntwurfUebernehmen("E26DraftObj00000001", AKTIVER_STATUS, {
      bestaetigung: "a".repeat(64),
      planRevision: "3",
      monat: "2027-02",
      monate: [{ ym: "2027-02", basisVersion: 1, marke: null }],
      ueberschneidungModus: "schuetzen",
      hinweiseBestaetigt: true,
    })).rejects.toMatchObject({
      status: 500,
      entwurfGespeichert: true,
      bereinigungOffen: true,
      stand: "4",
      zellen: 2,
    });
    expect(aufrufe[0].body).toEqual({ monat: "2027-02", ueberschneidungModus: "ergaenzen" });
    expect(aufrufe[1].body.entwurfSpeichern).toBe(true);
    expect(aufrufe[1].body.ueberschneidungModus).toBe("ergaenzen");
  });

  it("verdrahtet Wiederanlauf-Bereinigung & Shutdown in server.mjs und löscht OCR-Zwischenstände bei Verwerfen", async () => {
    const serverSrc = lies("server.mjs");
    expect(serverSrc).toContain("quarantaeneHandler?.aufraeumenStarten?.()");
    expect(serverSrc).toContain("jobVerfolgen(quarantaeneHandler?.aufraeumenStoppen?.())");

    const speicher = erzeugeSpeicherAttrappe();
    const dienst = erzeugeUploadDienst({
      schalter: () => true,
      speicher,
      scanner: erzeugeTestMalwareScannerAdapter({ modus: "sauber" }),
      audit: () => {},
    });
    const up = await dienst.hochladen(SITZ_LEITUNG, { mime: "application/pdf", bytes: SAUBER_PDF });
    await dienst.zusatzSpeichern(SITZ_LEITUNG, up.id, { ocrErgebnis: { format: "text", inhalt: "Name;2027-02-01\nP1;F", quelle: "ocr_sidecar" } });
    await dienst.pruefen(SITZ_LEITUNG, up.id);
    await dienst.freigeben(SITZ_LEITUNG, up.id);
    const stand = await dienst.arbeitsstandLesen(SITZ_LEITUNG, up.id);
    expect(stand.ocrErgebnis).toMatchObject({ format: "text", quelle: "ocr_sidecar" });
    await dienst.uebernommen(SITZ_LEITUNG, up.id);
    const key = speicher.schluessel("f7b:").find((k) => k.endsWith(`:${up.id}`));
    expect(speicher.roh(key)).toMatchObject({ zustand: "verworfen", bytes: null, ocrErgebnis: null });
  });
});
