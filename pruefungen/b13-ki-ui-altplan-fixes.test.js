/* ==========================================================================
   W-B13 — Gezielte Verifikation für W-AUD-06:
   - F-04 (54-F3): creditsFreigabe-Verdrahtung auf AusfallVorschlag + speicher.js
   - F-05 (54-F10/F13/F14/F16/F17): Echte HTTP-Aufrufer & UI-Buttons (fail-closed)
   - F-07 (55-F7B): Persistenter Quarantäne-Speicher (ablage.mjs) ohne RAM-Attrappe
     + Verwerfen im nicht-lokalen 503-Fehlerpfad
   - F-19 (55-F7B): EXIF-/Metadaten-Bereinigung fail-closed (keine Rohbytes an OCR)
   Rein synthetische Daten; kein echtes Netz, keine echten KI-API-Kosten.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ERKLAERER_TEXTE,
  Erklaerung,
  erklaerungHolen,
} from "../src/ansichten/intelligence/Erklaerer.jsx";
import {
  GUTACHTEN_UI,
  gutachtenHolen,
} from "../src/ansichten/intelligence/Gutachten.jsx";
import {
  AUSFALL_SPRACHVORSCHLAG_CREDITS,
  AUSFALL_TEXTE,
  AusfallFormular,
  ausfallAusfuehren,
} from "../src/ansichten/intelligence/AusfallVorschlag.jsx";
import {
  FRAGEN_TEXTE,
  FragenFormular,
  FragenAntwort,
  fragenAusfuehren,
} from "../src/ansichten/intelligence/FragenAnDaten.jsx";
import {
  Personalansatz,
  PERSONALANSATZ_SERVER_TEXTE,
  personalansatzVomServer,
} from "../src/ansichten/personalansatz.jsx";
import {
  PLANVORSCHLAG_KI_CREDITS,
  PlanvorschlagErklaerungBereich,
  VORSCHLAG_TEXTE,
  planvorschlagErklaerungHolen,
} from "../src/ansichten/planer-vorschlag.jsx";
import {
  RegelSatz,
  RegelKonflikte,
  REGEL_SERVER_TEXTE,
  regelUebersetzenVomServer,
  regelKonflikteVomServer,
} from "../src/komponenten/vorgaben-hilfen.jsx";
import {
  ausfallLaden,
  personalansatzLaden,
  planvorschlagErklaerungLaden,
  regelUebersetzenLaden,
  regelKonflikteLaden,
} from "../src/speicher.js";
import { crc32 } from "../server/lib/intelligence/upload/metadaten.mjs";
import { erzeugeSidecarAdapterHook } from "../server/lib/intelligence/lokal-dokument/sidecar.mjs";
import { erzeugeTestMalwareScannerAdapter } from "../server/lib/intelligence/upload/scan-attrappe.mjs";
import { LokaleVerarbeitungFehler } from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";

const origFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = origFetch;
  vi.restoreAllMocks();
});

const be16 = (n) => Uint8Array.from([(n >>> 8) & 0xff, n & 0xff]);
const be32 = (n) => Uint8Array.from([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
const le16 = (n) => Uint8Array.from([n & 0xff, (n >>> 8) & 0xff]);
const le32 = (n) => Uint8Array.from([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]);

function pngChunk(typ, daten) {
  const typBuf = Buffer.from(typ, "ascii");
  const payload = Buffer.concat([typBuf, daten]);
  const c = crc32(payload);
  return Buffer.concat([Buffer.from(be32(daten.length)), payload, Buffer.from(be32(c))]);
}

function baueGueltigesPng(extraText = null) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x04, 0x00, 0x01]);
  const teile = [sig, pngChunk("IHDR", ihdr)];
  if (extraText) teile.push(pngChunk("tEXt", Buffer.from(extraText, "latin1")));
  teile.push(pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(teile);
}

function jpegSeg(marker, payload) {
  return Buffer.concat([Buffer.from([0xff, marker]), Buffer.from(be16(payload.length + 2)), payload]);
}

function baueJpegMitExifOrientierung(orientierung) {
  const tiff = Buffer.concat([
    Buffer.from("II", "ascii"),
    Buffer.from(le16(42)),
    Buffer.from(le32(8)),
    Buffer.from(le16(1)),
    Buffer.from(le16(0x0112)),
    Buffer.from(le16(3)),
    Buffer.from(le32(1)),
    Buffer.from(le16(orientierung)),
    Buffer.from(le16(0)),
    Buffer.from(le32(0)),
  ]);
  const app1 = jpegSeg(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "ascii"), tiff]));
  const app0 = jpegSeg(0xe0, Buffer.concat([Buffer.from("JFIF\0", "ascii"), Buffer.from([1, 1, 0, 0, 1, 0, 1, 0, 0])]));
  const dqt = jpegSeg(0xdb, Buffer.concat([Buffer.from([0x00]), Buffer.alloc(64, 1)]));
  const dht = jpegSeg(0xc4, Buffer.from([0x00, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05]));
  const sof0 = jpegSeg(0xc0, Buffer.from([8, 0, 1, 0, 1, 1, 1, 0x11, 0]));
  const sos = Buffer.concat([jpegSeg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([0x00])]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, app0, dqt, dht, sof0, sos, Buffer.from([0xff, 0xd9])]);
}

const mockFetchJson = (status, payload) => {
  const aufrufe = [];
  globalThis.fetch = vi.fn(async (url, init) => {
    aufrufe.push({ url: String(url), method: init?.method, body: init?.body });
    return new Response(JSON.stringify(payload), {
      status,
      headers: { "content-type": "application/json" },
    });
  });
  return aufrufe;
};

describe("F-04 (54-F3): creditsFreigabe auf AusfallVorschlag & speicher.js", () => {
  it("ausfallLaden leitet creditsFreigabe (0..40) nur bei gültiger Angabe weiter", async () => {
    const anfrage = { ausfaelle: [{ personId: "p1", von: "2026-11-04" }] };
    const a1 = mockFetchJson(200, { ergebnisse: [] });
    await ausfallLaden(anfrage);
    expect(a1).toHaveLength(1);
    expect(a1[0].url).toBe("/api/ausfallvorschlag");
    expect(a1[0].method).toBe("POST");
    expect(JSON.parse(a1[0].body)).toEqual(anfrage);

    const a2 = mockFetchJson(200, { ergebnisse: [] });
    await ausfallLaden(anfrage, { creditsFreigabe: AUSFALL_SPRACHVORSCHLAG_CREDITS });
    expect(JSON.parse(a2[0].body)).toEqual({ ...anfrage, creditsFreigabe: 8 });

    const a3 = mockFetchJson(200, { ergebnisse: [] });
    await ausfallLaden(anfrage, { creditsFreigabe: 99 });
    expect(JSON.parse(a3[0].body)).toEqual(anfrage);
  });

  it("ausfallAusfuehren gibt creditsFreigabe als 2. Parameter nur bei gültigem Integer 0..40 weiter", async () => {
    const anfrage = { ausfaelle: [{ personId: "p1", von: "2026-11-04" }] };
    const spy = vi.fn(async () => ({ status: 200, daten: { ergebnisse: [] } }));
    await ausfallAusfuehren(anfrage, spy, { creditsFreigabe: 8 });
    expect(spy).toHaveBeenCalledWith(anfrage, { creditsFreigabe: 8 });

    spy.mockClear();
    await ausfallAusfuehren(anfrage, spy, { creditsFreigabe: -1 });
    expect(spy).toHaveBeenCalledWith(anfrage);
  });

  it("AusfallFormular zeigt explizite Credit-Freigabe ohne KI-/Intelligence-Begriffe", () => {
    const ergebnis = {
      zusammenfassung: { verfuegbar: false, text: "Noch nicht verfügbar." },
      ergebnisse: [{ personId: "p1", datum: "2026-11-04", name: "Anna Test", status: "ok", direkt: [], nahe: [] }],
    };
    const basisProps = {
      rolle: "leitung",
      personen: [{ id: "p1", vorname: "Anna", nachname: "Test" }],
      personId: "p1",
      von: "2026-11-04",
      bis: "",
      busy: false,
      meldung: "",
      ergebnis,
      onPerson() {},
      onVon() {},
      onBis() {},
      onLos() {},
      onSprachBestaetigung() {},
      onSprachFreigeben() {},
    };
    const htmlZu = renderToStaticMarkup(h(AusfallFormular, { ...basisProps, sprachBestaetigungOffen: false }));
    expect(htmlZu).toContain('data-testid="ausfall-sprach-anfordern"');
    expect(htmlZu).toContain(AUSFALL_TEXTE.sprachKnopf);
    expect(htmlZu).not.toContain('data-testid="ausfall-sprach-bestaetigung"');
    expect(htmlZu).not.toMatch(/\bKI\b|Intelligence/i);

    const htmlOffen = renderToStaticMarkup(h(AusfallFormular, { ...basisProps, sprachBestaetigungOffen: true }));
    expect(htmlOffen).toContain('data-testid="ausfall-sprach-bestaetigung"');
    expect(htmlOffen).toContain('data-testid="ausfall-sprach-freigeben"');
    expect(htmlOffen).toContain(AUSFALL_TEXTE.sprachFreigeben);
    expect(htmlOffen).not.toMatch(/\bKI\b|Intelligence/i);

    const htmlFertig = renderToStaticMarkup(h(AusfallFormular, {
      ...basisProps,
      ergebnis: { ...ergebnis, zusammenfassung: { verfuegbar: true, text: "Entwurf", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false } } },
    }));
    expect(htmlFertig).not.toContain('data-testid="ausfall-sprach-anfordern"');
  });
});

describe("F-05 (54-F10/F13/F14/F16/F17): Echte HTTP-Aufrufer & UI-Verdrahtung", () => {
  it("speicher.js ruft alle 4 HTTP-Routen mit exakten Pfaden und Nutzlasten auf", async () => {
    const a1 = mockFetchJson(404, { fehler: "Gibt es nicht." });
    expect((await personalansatzLaden({ funktion: "F10", von: "2026-11-16", tage: 28 })).status).toBe(404);
    expect(a1[0]).toMatchObject({ url: "/api/personalansatz", method: "POST" });

    const a2 = mockFetchJson(200, { ok: true, erklaerung: ["Satz 1"] });
    const bericht = { ok: true, ym: "2026-11", kategorien: [] };
    expect((await planvorschlagErklaerungLaden({ bericht, ym: "2026-11" }, { creditsFreigabe: PLANVORSCHLAG_KI_CREDITS })).status).toBe(200);
    expect(a2[0]).toMatchObject({ url: "/api/planvorschlag-erklaerung", method: "POST" });
    expect(JSON.parse(a2[0].body)).toEqual({ bericht, ym: "2026-11", creditsFreigabe: 8 });

    const a3 = mockFetchJson(404, { fehler: "Gibt es nicht." });
    expect((await regelUebersetzenLaden({ satz: "Nach N kein F", id: "vg-1" })).status).toBe(404);
    expect(a3[0]).toMatchObject({ url: "/api/regel-uebersetzen", method: "POST" });
    expect(JSON.parse(a3[0].body)).toEqual({ satz: "Nach N kein F", id: "vg-1" });

    const a4 = mockFetchJson(200, { ok: true, funktion: "F17", konflikte: [] });
    expect((await regelKonflikteLaden()).status).toBe(200);
    expect(a4[0]).toMatchObject({ url: "/api/regel-konflikte", method: "POST", body: "{}" });
  });

  it("alle 4 Helfer arbeiten strikt fail-closed bei 404/403/429/Fehler (kein Schein-Erfolg)", async () => {
    expect(await personalansatzVomServer({ funktion: "F10" }, async () => ({ status: 404 }))).toEqual({ ergebnis: null, meldung: PERSONALANSATZ_SERVER_TEXTE.aus });
    expect(await personalansatzVomServer({ funktion: "F10" }, async () => ({ status: 403 }))).toEqual({ ergebnis: null, meldung: PERSONALANSATZ_SERVER_TEXTE.verboten });
    expect(await personalansatzVomServer({ funktion: "F14" }, async () => ({ status: 422 }))).toEqual({ ergebnis: null, meldung: PERSONALANSATZ_SERVER_TEXTE.nichtBildbar });
    expect(await personalansatzVomServer({ funktion: "F10" }, async () => { throw new Error("Netz"); })).toEqual({ ergebnis: null, meldung: PERSONALANSATZ_SERVER_TEXTE.fehler });

    const bericht = { ok: true, ym: "2026-11", kategorien: [] };
    expect(await planvorschlagErklaerungHolen({ bericht }, async () => ({ status: 404 }))).toEqual({ ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungAus });
    expect(await planvorschlagErklaerungHolen({ bericht }, async () => ({ status: 429 }))).toEqual({ ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungZuViele });
    const spyF13 = vi.fn(async () => ({ status: 200, daten: { ok: true, erklaerung: ["A"] } }));
    await planvorschlagErklaerungHolen({ bericht }, spyF13, { creditsFreigabe: 8 });
    expect(spyF13).toHaveBeenCalledWith({ bericht }, { creditsFreigabe: 8 });

    expect(await regelUebersetzenVomServer("Nach N kein F", "vg-1", async () => ({ status: 404 }))).toEqual({ ergebnis: null, meldung: REGEL_SERVER_TEXTE.aus });
    expect(await regelKonflikteVomServer(async () => ({ status: 404 }))).toEqual({ ergebnis: null, meldung: REGEL_SERVER_TEXTE.aus });
    expect(await regelKonflikteVomServer(async () => ({ status: 200, daten: { ok: true, konflikte: [] } }))).toEqual({
      ergebnis: { ok: true, konflikte: [] },
      meldung: REGEL_SERVER_TEXTE.okF17Leer,
    });
  });

  it("rendert Crystal-1.5 Server-Aktionsknöpfe in Personalansatz, PlanvorschlagErklaerungBereich, RegelSatz und RegelKonflikte", () => {
    const betrieb = {
      id: "m1",
      name: "Test",
      einheiten: [{ id: "e1", name: "E1", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } }],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 0, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
      personen: [1, 2, 3, 4, 5].map((i) => ({ id: `p${i}`, vorname: `V${i}`, nachname: `N${i}`, bereich: "e1", wochenstunden: 35, rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] })),
      zyklus: { tage: ["F"] },
      anker: "2026-11-16",
      abweichungen: {},
      abwesenheiten: [],
      vorgaben: [
        { id: "a", name: "a", status: "aktiv", regelart: "zaehlregel", parameter: { ereignis: "N", richtung: "mindestens", grenze: 8, fenster: { art: "kalendermonat" } }, geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" } },
        { id: "b", name: "b", status: "aktiv", regelart: "zaehlregel", parameter: { ereignis: "N", richtung: "hoechstens", grenze: 4, fenster: { art: "kalendermonat" } }, geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" } },
      ],
      einstellungen: {
        ruhezeit: 11,
        kiSteuerung: {
          betrieb: { an: true, am: "2026-12-01" },
          betriebsratFrage: { antwort: "nein", am: "2026-12-01" },
          funktionen: { F16: { an: true, am: "2026-12-01" }, F17: { an: true, am: "2026-12-01" } },
        },
      },
    };
    const paHtml = renderToStaticMarkup(h(Personalansatz, { sitz: { mandant: betrieb } }));
    expect(paHtml).toContain('data-testid="personalansatz-f10-server"');

    const f13Html = renderToStaticMarkup(h(PlanvorschlagErklaerungBereich, {
      state: { busy: false, kiOffen: true, ergebnis: null, meldung: "" },
      onLaden() {},
      onKiOffen() {},
      onKiFreigeben() {},
    }));
    expect(f13Html).toContain('data-testid="planvorschlag-erklaerung-laden"');
    expect(f13Html).toContain('data-testid="planvorschlag-ki-freigeben"');

    const f16Html = renderToStaticMarkup(h(RegelSatz, { sitz: { mandant: betrieb, person: { id: "p1", rolle: "leitung" } }, neueId: () => "vg-1", onUebernehmen() {}, start: "Nach N kein F" }));
    expect(f16Html).toContain('data-testid="regel-f16-server"');

    const f17Html = renderToStaticMarkup(h(RegelKonflikte, { sitz: { mandant: betrieb, person: { id: "p1", rolle: "leitung" } } }));
    expect(f17Html).toContain('data-testid="regel-f17-server"');
  });
});

describe("F-07 (55-F7B): Persistenter Quarantäne-Speicher & Cleanup auf 503", () => {
  it("altplan-upload.mjs importiert keine erzeugeSpeicherAttrappe", () => {
    const src = readFileSync(path.join(WURZEL, "server/funktionen/altplan-upload.mjs"), "utf8");
    expect(src).not.toContain("erzeugeSpeicherAttrappe");
  });

  it("persistiert Quarantäne über ablage.mjs zwischen zwei Handler-Instanzen, fällt fail-closed aus und räumt bei 503 auf", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-b13-f7b-"));
    const prevDaten = process.env.CENTRIC_DATEN;
    const prevAblage = process.env.CENTRIC_ABLAGE;
    const prevPfeffer = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-nur-b13-pruefung-0123456789";

      const { getStore } = await import("../server/lib/ablage.mjs");
      const laden = () => getStore({ name: "centric", consistency: "strong" });
      const B = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      const daten = (await import("../server/funktionen/daten.mjs")).default;
      const uploadMod = await import("../server/funktionen/altplan-upload.mjs");
      const schutz = await import("../server/lib/schutz.mjs");
      const grenzeAlt = { ...schutz.GRENZEN.altplanupload };
      schutz.GRENZEN.altplanupload = { ...grenzeAlt, versuche: 1000 };

      const mandant = {
        id: "mb13",
        name: "B13 Betrieb",
        einheiten: [{ id: "e1" }],
        dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        personen: [{ id: "lt", vorname: "Lena", nachname: "Test", rolle: "leitung", personalnummer: "1", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
        abweichungen: {},
        abwesenheiten: [],
        nachrichten: [],
        notrufe: [],
        anfragen: [],
        einstellungen: {},
      };
      await B.bestandSchreiben(laden(), "b13r", { version: 9, mandanten: [mandant] }, { durch: "Pruefung" });
      await kontoSchreiben(laden(), ablageSchluessel("B13-LT-CODE"), {
        name: "Leitung",
        bestand: "b13r",
        rolle: "leitung",
        person: "lt",
        betrieb: 0,
        mandantId: "mb13",
        angelegt: "2026-01-01T00:00:00.000Z",
      });

      const loginRes = await daten(new Request(`http://${WIRT}/api/anmelden`, {
        method: "POST",
        headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": "10.99.1.1" },
        body: JSON.stringify({ zugangscode: "B13-LT-CODE" }),
      }), {});
      const token = (await loginRes.json()).token;
      expect(token).toBeTruthy();

      const pdfBytes = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "latin1");
      const scanner = erzeugeTestMalwareScannerAdapter({ modus: "erkennt" });

      // Handler 1 ohne o.speicher -> schreibt persistent in ablage.mjs
      let seq = 0;
      const h1 = uploadMod.erzeugeAltplanUploadHandler({
        store: laden,
        schalter: () => true,
        scannerAdapter: scanner,
        dsfaFreigabe: true,
        audit: () => {},
        zufallId: () => `B13UploadObj${String(++seq).padStart(8, "0")}`,
      });
      const post1 = await h1(new Request(`http://${WIRT}/api/altplan-upload`, {
        method: "POST",
        headers: {
          host: WIRT,
          origin: `http://${WIRT}`,
          authorization: `Bearer ${token}`,
          "content-type": "application/pdf",
          "x-forwarded-for": "10.99.1.2",
        },
        body: pdfBytes,
      }));
      expect(post1.status).toBe(201);
      const created = await post1.json();
      expect(created.id).toBeTruthy();

      // Handler 2 (neue Instanz, kein geteilter RAM!) liest denselben Eintrag aus ablage.mjs
      const h2 = uploadMod.erzeugeAltplanUploadHandler({
        store: laden,
        schalter: () => true,
        scannerAdapter: scanner,
        dsfaFreigabe: true,
        audit: () => {},
      });
      const get2 = await h2(new Request(`http://${WIRT}/api/altplan-upload/${created.id}`, {
        method: "GET",
        headers: { host: WIRT, authorization: `Bearer ${token}`, "x-forwarded-for": "10.99.1.3" },
      }));
      expect(get2.status).toBe(200);
      expect((await get2.json()).id).toBe(created.id);

      // 503-Fehlerpfad bei lokalAdapter.auswerten(): Quarantäne-Eintrag wird verworfen (bytes === null)
      let seqErr = 10;
      const h503 = uploadMod.erzeugeAltplanUploadHandler({
        store: laden,
        schalter: () => true,
        scannerAdapter: scanner,
        dsfaFreigabe: true,
        lokalAdapter: {
          bereit: true,
          auswerten: async () => { throw new LokaleVerarbeitungFehler("LOKAL_FEHLER"); },
        },
        audit: () => {},
        zufallId: () => `B13UploadErr${String(++seqErr).padStart(8, "0")}`,
      });
      const errRes = await h503(new Request(`http://${WIRT}/api/altplan-upload`, {
        method: "POST",
        headers: {
          host: WIRT,
          origin: `http://${WIRT}`,
          authorization: `Bearer ${token}`,
          "content-type": "application/pdf",
          "x-forwarded-for": "10.99.1.4",
        },
        body: pdfBytes,
      }));
      expect(errRes.status).toBe(503);

      const st = laden();
      const { blobs } = await st.list({ prefix: "f7b:" });
      const errKey = blobs.map((b) => b.key).find((k) => k.endsWith(":B13UploadErr00000011"));
      expect(errKey).toBeTruthy();
      const errObj = await st.get(errKey, { type: "json" });
      expect(errObj.zustand).toBe("verworfen");
      expect(errObj.grund).toBe("abbruch");
      expect(errObj.bytes).toBeNull();

      // Fail-Closed ohne verfügbaren Store (kein RAM-Rückfall)
      const hKaputt = uploadMod.erzeugeAltplanUploadHandler({
        store: () => { throw new Error("STORE_AUS"); },
        schalter: () => true,
        scannerAdapter: scanner,
        dsfaFreigabe: true,
        audit: () => {},
      });
      const resKaputt = await hKaputt(new Request(`http://${WIRT}/api/altplan-upload`, {
        method: "POST",
        headers: {
          host: WIRT,
          origin: `http://${WIRT}`,
          authorization: `Bearer ${token}`,
          "content-type": "application/pdf",
          "x-forwarded-for": "10.99.1.5",
        },
        body: pdfBytes,
      }));
      expect(resKaputt.status).toBeGreaterThanOrEqual(500);

      schutz.GRENZEN.altplanupload = grenzeAlt;
      h1.aufraeumenStoppen();
      h2.aufraeumenStoppen();
      h503.aufraeumenStoppen();
      hKaputt.aufraeumenStoppen();
    } finally {
      if (prevDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = prevDaten;
      if (prevAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = prevAblage;
      if (prevPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = prevPfeffer;
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});

describe("F-19 (55-F7B): EXIF-/Metadaten-Bereinigung fail-closed vor OCR-Sidecar", () => {
  it("sendet niemals unbereinigte Originalbytes bei fehlgeschlagener Bereinigung und strippt PNG-tEXt-GPS", async () => {
    const empfangen = [];
    const srv = createServer((req, res) => {
      const teile = [];
      req.on("data", (c) => teile.push(c));
      req.on("end", () => {
        empfangen.push(Buffer.concat(teile));
        res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ format: "text", inhalt: "F 06:00-14:00" }));
      });
    });
    await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
    const addr = srv.address();
    const ocrUrl = `http://127.0.0.1:${addr.port}/ocr`;
    try {
      const hook = erzeugeSidecarAdapterHook({ konfig: { ocrUrl }, fristMs: 2000 });

      // 1. Defektes PNG (nur Magic) -> fail-closed UPLOAD_METADATEN, 0 HTTP-Aufrufe
      const kaputtPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("kaputt-exif-gps")]);
      const r1 = await hook.extrahiereDokument({ mime: "image/png", bytes: kaputtPng });
      expect(r1).toMatchObject({ verwendet: false, rueckfall: true, code: "UPLOAD_METADATEN", metadatenBereinigt: false, ergebnis: null });
      expect(empfangen).toHaveLength(0);

      // 2. JPEG mit EXIF-Orientierung !== 1 -> fail-closed UPLOAD_METADATEN, 0 HTTP-Aufrufe
      const exifJpg = baueJpegMitExifOrientierung(6);
      const r2 = await hook.extrahiereDokument({ mime: "image/jpeg", bytes: exifJpg });
      expect(r2).toMatchObject({ verwendet: false, rueckfall: true, code: "UPLOAD_METADATEN", metadatenBereinigt: false, ergebnis: null });
      expect(empfangen).toHaveLength(0);

      // 3. Gültiges PNG mit tEXt-GPS-Chunk -> bereinigt (metadatenBereinigt: true), OCR sieht kein GPS-Literal
      const gpsPng = baueGueltigesPng("Author\0GPS 52.5200,13.4050");
      const r3 = await hook.extrahiereDokument({ mime: "image/png", bytes: gpsPng });
      expect(r3).toMatchObject({ verwendet: true, rueckfall: false, metadatenBereinigt: true });
      expect(empfangen).toHaveLength(1);
      expect(empfangen[0].includes(Buffer.from("52.5200,13.4050"))).toBe(false);
    } finally {
      await new Promise((resolve) => srv.close(resolve));
    }
  });
});

describe("KI-Funktionen UX: Fehlercodes, Leerzustand & Rückfall-Hinweis bei Credit-Freigabe", () => {
  const gueltigerEntwurf = {
    verfuegbar: true,
    text: "Kurze geprüfte Zusammenfassung.",
    kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false },
  };

  it("F1/F2 Erklaerer: differenziert 400/403/404/429/503 und zeigt Leerzustand bei leeren Befunden/Sätzen", async () => {
    expect(await erklaerungHolen({}, async () => ({ status: 400 }))).toEqual({ ergebnis: null, meldung: ERKLAERER_TEXTE.ungueltig });
    expect(await erklaerungHolen({}, async () => ({ status: 403 }))).toEqual({ ergebnis: null, meldung: ERKLAERER_TEXTE.verboten });
    expect(await erklaerungHolen({}, async () => ({ status: 404 }))).toEqual({ ergebnis: null, meldung: ERKLAERER_TEXTE.aus });
    expect(await erklaerungHolen({}, async () => ({ status: 429 }))).toEqual({ ergebnis: null, meldung: ERKLAERER_TEXTE.zuViele });
    expect(await erklaerungHolen({}, async () => ({ status: 503 }))).toEqual({ ergebnis: null, meldung: ERKLAERER_TEXTE.voruebergehend });
    const leerHtml = renderToStaticMarkup(h(Erklaerung, { ergebnis: { saetze: [], befunde: [] } }));
    expect(leerHtml).toContain(ERKLAERER_TEXTE.leer);
  });

  it("F3 AusfallVorschlag: differenziert 403/503 (404 bleibt generisch), meldet Rückfall bei 8 Credits ohne KI-Texte", async () => {
    const anfrage = { ausfaelle: [{ personId: "p1", von: "2026-11-04" }] };
    expect(await ausfallAusfuehren(anfrage, async () => ({ status: 403 }))).toEqual({ ergebnis: null, meldung: AUSFALL_TEXTE.verboten });
    expect(await ausfallAusfuehren(anfrage, async () => ({ status: 404 }))).toEqual({ ergebnis: null, meldung: AUSFALL_TEXTE.fehler });
    expect(await ausfallAusfuehren(anfrage, async () => ({ status: 503 }))).toEqual({ ergebnis: null, meldung: AUSFALL_TEXTE.voruebergehend });

    const rueckfall = await ausfallAusfuehren(
      anfrage,
      async () => ({ status: 200, daten: { ergebnisse: [], zusammenfassung: { verfuegbar: false, text: "Nicht verfügbar." } } }),
      { creditsFreigabe: AUSFALL_SPRACHVORSCHLAG_CREDITS },
    );
    expect(rueckfall.meldung).toBe(AUSFALL_TEXTE.sprachRueckfall);
    expect(rueckfall.ergebnis).not.toBeNull();

    const okKi = await ausfallAusfuehren(
      anfrage,
      async () => ({ status: 200, daten: { ergebnisse: [], zusammenfassung: gueltigerEntwurf } }),
      { creditsFreigabe: AUSFALL_SPRACHVORSCHLAG_CREDITS },
    );
    expect(okKi.meldung).toBe("");
    for (const [k, w] of Object.entries(AUSFALL_TEXTE)) expect(w, k).not.toMatch(/\bKI\b|künstlich|Intelligence|Sprachmodell/i);
  });

  it("F18 Gutachten: differenziert 403/404/429/503 und meldet Rückfall bei 8 Credits ohne Zusammenfassung", async () => {
    expect(await gutachtenHolen("2026-12", async () => ({ status: 403 }))).toEqual({ ergebnis: null, meldung: GUTACHTEN_UI.verboten });
    expect(await gutachtenHolen("2026-12", async () => ({ status: 404 }))).toEqual({ ergebnis: null, meldung: GUTACHTEN_UI.aus });
    expect(await gutachtenHolen("2026-12", async () => ({ status: 429 }))).toEqual({ ergebnis: null, meldung: GUTACHTEN_UI.zuViele });
    expect(await gutachtenHolen("2026-12", async () => ({ status: 503 }))).toEqual({ ergebnis: null, meldung: GUTACHTEN_UI.voruebergehend });

    const rueckfall = await gutachtenHolen("2026-12", async () => ({ status: 200, daten: { konflikte: [] } }), { creditsFreigabe: 8 });
    expect(rueckfall.meldung).toBe(GUTACHTEN_UI.kiRueckfall);
    expect(rueckfall.ergebnis).toEqual({ konflikte: [] });

    const okKi = await gutachtenHolen("2026-12", async () => ({ status: 200, daten: { konflikte: [], zusammenfassung: gueltigerEntwurf } }), { creditsFreigabe: 8 });
    expect(okKi.meldung).toBe("");
  });

  it("F13 Planvorschlag-Erklärung: differenziert 400/503 und meldet Rückfall bei 8 Credits ohne KI-Entwurf", async () => {
    const bericht = { ok: true, ym: "2026-11", kategorien: [] };
    expect(await planvorschlagErklaerungHolen({ bericht }, async () => ({ status: 400 }))).toEqual({ ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungUngueltig });
    expect(await planvorschlagErklaerungHolen({ bericht }, async () => ({ status: 503 }))).toEqual({ ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungVoruebergehend });

    const rueckfall = await planvorschlagErklaerungHolen({ bericht }, async () => ({ status: 200, daten: { ok: true, erklaerung: ["A"], zusammenfassung: null } }), { creditsFreigabe: PLANVORSCHLAG_KI_CREDITS });
    expect(rueckfall.meldung).toBe(VORSCHLAG_TEXTE.erklaerungKiRueckfall);

    const okKi = await planvorschlagErklaerungHolen({ bericht }, async () => ({ status: 200, daten: { ok: true, erklaerung: ["A"], zusammenfassung: gueltigerEntwurf } }), { creditsFreigabe: PLANVORSCHLAG_KI_CREDITS });
    expect(okKi.meldung).toBe(VORSCHLAG_TEXTE.erklaerungOk);
  });

  it("F10/F14 Personalansatz: meldet 503 als vorübergehend nicht verfügbar", async () => {
    expect(await personalansatzVomServer({ funktion: "F10" }, async () => ({ status: 503 }))).toEqual({ ergebnis: null, meldung: PERSONALANSATZ_SERVER_TEXTE.voruebergehend });
  });

  it("F3/F18 Laufzeit-Schutz: Eingabewechsel setzt busy zurück und 8-Credit-Aufruf behält verbessert/ohneZahlen", () => {
    const wurzelDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const ausfallSrc = readFileSync(path.join(wurzelDir, "src/ansichten/intelligence/AusfallVorschlag.jsx"), "utf8");
    for (const name of ["waehlePerson", "waehleVon", "waehleBis", "waehleWeitere"]) {
      const m = new RegExp(`const ${name} = useCallback\\(([\\s\\S]*?)\\}, \\[\\]\\);`).exec(ausfallSrc);
      expect(m, name).not.toBeNull();
      expect(m[1], `${name} setzt laufNr`).toContain("laufNr.current += 1;");
      expect(m[1], `${name} setzt busy zurück`).toContain("setBusy(false);");
    }

    const gutachtenSrc = readFileSync(path.join(wurzelDir, "src/ansichten/intelligence/Gutachten.jsx"), "utf8");
    expect(gutachtenSrc).toMatch(/busy:\s*true[\s\S]{0,180}istKi \? \{ verbessert: prev\.verbessert, ohneZahlen: prev\.ohneZahlen \} : \{\}/);
    expect(gutachtenSrc).toMatch(/r\.ergebnis === null && istKi \? \{ verbessert: prev\.verbessert, ohneZahlen: prev\.ohneZahlen \} : \{\}/);
  });

  it("W26-03: 504/TimeoutError/AbortError liefern vorübergehend-Meldung, FragenFormular nutzt <form> & Tabellen-Region, AltplanUploadKarte sendet Bearer & Timeout", async () => {
    const mkErr = (name) => Object.assign(new Error(name), { name });
    const bericht = { ok: true, ym: "2026-11", kategorien: [] };
    const anfrage = { ausfaelle: [{ personId: "p1", von: "2026-11-04" }] };

    for (const laden of [
      async () => ({ status: 504 }),
      async () => { throw mkErr("TimeoutError"); },
      async () => { throw mkErr("AbortError"); },
    ]) {
      expect(await erklaerungHolen({}, laden)).toEqual({ ergebnis: null, meldung: ERKLAERER_TEXTE.voruebergehend });
      expect(await fragenAusfuehren({ frage: "Wer fehlt heute?" }, laden)).toEqual({ ergebnis: null, meldung: FRAGEN_TEXTE.geradeNichtVerfuegbar });
      expect(await ausfallAusfuehren(anfrage, laden)).toEqual({ ergebnis: null, meldung: AUSFALL_TEXTE.voruebergehend });
      expect(await gutachtenHolen("2026-12", laden)).toEqual({ ergebnis: null, meldung: GUTACHTEN_UI.voruebergehend });
      expect(await planvorschlagErklaerungHolen({ bericht }, laden)).toEqual({ ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungVoruebergehend });
    }

    const formHtml = renderToStaticMarkup(h(FragenFormular, {
      rolle: "leitung",
      katalog: [],
      frage: "",
      busy: false,
      meldung: "",
      ergebnis: null,
      onFrage: () => {},
      onLos: () => {},
    }));
    expect(formHtml).toContain("<form");
    expect(formHtml).toContain('type="submit"');

    const antwortHtml = renderToStaticMarkup(h(FragenAntwort, {
      rolle: "leitung",
      ergebnis: {
        status: "ok",
        abfrage: { id: "besetzung_tag", titel: "Besetzung am Tag" },
        antwort: { dienste: [{ dienst: "Früh", beginn: "06:00", ende: "14:00", ist: 1, soll: 2 }] },
      },
    }));
    expect(antwortHtml).toContain('role="region"');
    expect(antwortHtml).toContain('tabindex="0"');

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "u1" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("sessionStorage", {
      getItem: (k) => (k === "centric:token" ? "tok-synth-altplan-123456" : null),
      setItem: () => {},
      removeItem: () => {},
    });
    vi.resetModules();
    const { standardDateiHochladen, standardDateiVerwerfen } = await import("../src/komponenten/AltplanUploadKarte.jsx");
    await standardDateiHochladen(new Blob(["%PDF-1.4"], { type: "application/pdf" }));
    const [, uploadInit] = fetchMock.mock.calls[0];
    expect(uploadInit.headers.authorization).toBe("Bearer tok-synth-altplan-123456");
    expect(uploadInit.signal).toBeDefined();
    await standardDateiVerwerfen("upload_id_1234567890");
    const [, delInit] = fetchMock.mock.calls[1];
    expect(delInit.headers.authorization).toBe("Bearer tok-synth-altplan-123456");
  });
});
