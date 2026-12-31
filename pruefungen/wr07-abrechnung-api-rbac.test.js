/* ==========================================================================
   WR-07 / W-R22 — Abrechnungs-API RBAC, 2FA, CSRF, Isolation & Fail-Closed

   Prüft `server/funktionen/abrechnung.mjs` vollständig ohne echte Zahlungen,
   ohne echte Kundendaten und mit fester Systemuhr (`vi.useFakeTimers` +
   `vi.setSystemTime`). Dummy-Werte nutzen ausschließlich `"0".repeat(32)`.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  ABRECHNUNG_PFADE,
  ABRECHNUNG_SPERRE,
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
  JSON_MAX_BYTES,
  DOWNLOAD_MAX_BYTES,
  erzeugeAbrechnungHandler,
  abrechnungBehandeln,
  config,
} from "../server/funktionen/abrechnung.mjs";
import { archivAblegen } from "../server/lib/abrechnung/rechnung-versand-archiv.mjs";
import { LIVE_ZAHLUNG_FREIGEGEBEN, BUCHUNG_AKTIV } from "../server/lib/zahlungsadapter.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../server/lib/sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";

const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T09:00:00.000Z";
const SYNTH_IBAN = "DE89370400440532013000";
const SYNTH_SECRET = "0".repeat(32);

let wurzel;
let store;
let B;

function baueReq(pfad, {
  methode = "GET",
  body = null,
  rohText = null,
  contentType = "application/json",
  origin = `http://${WIRT}`,
  headers = {},
} = {}) {
  const koepfe = {
    host: WIRT,
    ...headers,
  };
  if (methode === "POST" && origin !== null) koepfe.origin = origin;
  if (methode === "POST" && contentType !== null) koepfe["content-type"] = contentType;
  return new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: koepfe,
    body: methode === "POST"
      ? (rohText !== null ? rohText : JSON.stringify(body ?? {}))
      : undefined,
  });
}

function basisDeps(extra = {}) {
  const protokolle = [];
  const sitzung = extra.sitzung !== undefined
    ? extra.sitzung
    : { rolle: "betreiber", konto: "k-betreiber-1", zweifaktor: true };
  return {
    protokolle,
    deps: {
      store,
      jetztIso: FEST_ISO,
      sitzungLesenFn: async () => (sitzung ? { sitzung } : { sitzung: null }),
      sitzungBeendenFn: async () => {},
      merkmalAusFn: () => "merkmal-test",
      betreiberPflichtFn: () => true,
      faktorPruefFn: async () => ({ aktiv: true }),
      bremseFn: async () => ({ frei: true, wartet: 0 }),
      herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
      protokollFn: async (...eintrag) => { protokolle.push(eintrag); },
      ...extra.deps,
    },
  };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(FEST_ISO));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wr07-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_SECRET;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");

  const mkBetrieb = (id) => ({
    id,
    name: `Betrieb ${id}`,
    einheiten: [{ id: "e1" }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [{ id: "p1", vorname: "Test", nachname: "Person", rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
    abweichungen: {},
    abwesenheiten: [],
    nachrichten: [],
    notrufe: [],
    anfragen: [],
    einstellungen: {},
  });
  await B.bestandSchreiben(store, "qa-a", { version: 9, mandanten: [mkBetrieb("m-qa-a")] }, { durch: "Test" });
  await B.bestandSchreiben(store, "qa-b", { version: 9, mandanten: [mkBetrieb("m-qa-b")] }, { durch: "Test" });
}, 30000);

afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("WR-07 / W-R22 — Abrechnungs-API Sicherheit & Fail-Closed", () => {
  it("exportiert alle 12 Routen, Sperrkonstante, config und hält alle Live-Schalter hart geschlossen", () => {
    expect(ABRECHNUNG_SPERRE).toBe("@abrechnung");
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(ABRECHNUNG_PFADE).toEqual([
      "/api/abrechnung/uebersicht",
      "/api/abrechnung/kunden",
      "/api/abrechnung/vertraege",
      "/api/abrechnung/angebote",
      "/api/abrechnung/rechnungen",
      "/api/abrechnung/rechnungslauf",
      "/api/abrechnung/dokumente",
      "/api/abrechnung/mahnwesen",
      "/api/abrechnung/korrekturen",
      "/api/abrechnung/ausnahmen",
      "/api/abrechnung/excel-import",
      "/api/abrechnung/export",
    ]);
    expect(config).toEqual({ path: [...ABRECHNUNG_PFADE], lesegrenze: true });
  });

  it("weist unbekannte Pfade (404), falsche Methoden (405), fehlende Anmeldung (401) und fremde Rollen/Sonderflag-Sitzungen (403) ab", async () => {
    const { deps } = basisDeps();
    const h = erzeugeAbrechnungHandler(deps);

    expect((await h(baueReq("/api/abrechnung/unbekannt"))).status).toBe(404);
    expect((await h(baueReq("/api/abrechnung/uebersicht", { methode: "POST", body: {} }))).status).toBe(405);
    expect((await h(baueReq("/api/abrechnung/excel-import", { methode: "GET" }))).status).toBe(405);

    const hUnauth = erzeugeAbrechnungHandler(basisDeps({ sitzung: null }).deps);
    expect((await hUnauth(baueReq("/api/abrechnung/uebersicht"))).status).toBe(401);

    const verboten = [
      { rolle: "leitung", konto: "k-lt", zweifaktor: true },
      { rolle: "planer", konto: "k-pl", zweifaktor: true },
      { rolle: "kunde", konto: "k-ku", zweifaktor: true },
      { rolle: "betreiber", konto: "k-demo", zweifaktor: true, demo: true },
      { rolle: "betreiber", konto: "k-sup", zweifaktor: true, support: true },
      { rolle: "betreiber", konto: "k-sic", zweifaktor: true, nurSicherung: true },
      { rolle: "betreiber", konto: "k-int", zweifaktor: true, intelligence: true },
      { rolle: "betreiber", konto: "k-plh", zweifaktor: true, platzhalter: true },
    ];
    for (const s of verboten) {
      const hs = erzeugeAbrechnungHandler(basisDeps({ sitzung: s }).deps);
      const rGet = await hs(baueReq("/api/abrechnung/uebersicht"));
      const rPost = await hs(baueReq("/api/abrechnung/rechnungen", { methode: "POST", body: { aktion: "entwurf" } }));
      expect(rGet.status, JSON.stringify(s)).toBe(403);
      expect(rPost.status, JSON.stringify(s)).toBe(403);
    }
  });

  it("erzwingt Betreiber-2FA-Sitzung (401) und frischen 2FA-Faktor auf jeder POST-Route (403)", async () => {
    let beendet = 0;
    const hOhneSitzung2fa = erzeugeAbrechnungHandler(basisDeps({
      sitzung: { rolle: "betreiber", konto: "k-b", zweifaktor: false },
      deps: { sitzungBeendenFn: async () => { beendet += 1; } },
    }).deps);
    const r401 = await hOhneSitzung2fa(baueReq("/api/abrechnung/uebersicht"));
    expect(r401.status).toBe(401);
    expect((await r401.json()).code).toBe("ZWEIFAKTOR_PFLICHT");
    expect(beendet).toBe(1);

    const hOhneFrisch2fa = erzeugeAbrechnungHandler(basisDeps({
      deps: {
        faktorPruefFn: async () => ({ aktiv: false }),
        vertragFn: async () => ({ ok: true, daten: { erstellt: true } }),
      },
    }).deps);
    const r403 = await hOhneFrisch2fa(baueReq("/api/abrechnung/vertraege", {
      methode: "POST",
      body: { aktion: "anlegen" },
    }));
    expect(r403.status).toBe(403);
    expect((await r403.json()).code).toBe("ZWEIFAKTOR_EINRICHTEN");
  });

  it("erzwingt CSRF-Schutz, Rate-Limit, Content-Type, Byte-Grenze, JSON-Tiefe und Prototyp-Pollution-Schutz", async () => {
    const h = erzeugeAbrechnungHandler(basisDeps().deps);

    expect((await h(baueReq("/api/abrechnung/kunden", { methode: "POST", origin: "https://fremd.example", body: {} }))).status).toBe(403);
    expect((await h(baueReq("/api/abrechnung/kunden", { methode: "POST", contentType: "text/plain", rohText: "{}" }))).status).toBe(415);
    expect((await h(baueReq("/api/abrechnung/kunden", { methode: "POST", rohText: "{kaputt" }))).status).toBe(400);
    expect((await h(baueReq("/api/abrechnung/kunden", { methode: "POST", rohText: "[]" }))).status).toBe(400);
    expect((await h(baueReq("/api/abrechnung/kunden", { methode: "POST", rohText: `{"a":"${"x".repeat(JSON_MAX_BYTES)}"}` }))).status).toBe(413);
    expect((await h(baueReq("/api/abrechnung/kunden", { methode: "POST", rohText: `${"{\"a\":".repeat(70)}1${"}".repeat(70)}` }))).status).toBe(400);
    expect((await h(baueReq("/api/abrechnung/kunden", { methode: "POST", rohText: '{"__proto__":{"admin":true}}' }))).status).toBe(400);
    expect((await h(baueReq("/api/abrechnung/kunden", { methode: "POST", rohText: '{"nested":{"constructor":{"x":1}}}' }))).status).toBe(400);

    const hLimit = erzeugeAbrechnungHandler(basisDeps({
      deps: { bremseFn: async () => ({ frei: false, wartet: 45 }) },
    }).deps);
    const r429 = await hLimit(baueReq("/api/abrechnung/uebersicht"));
    expect(r429.status).toBe(429);
  });

  it("isoliert qaBetreiberRaum beim Lesen und sperrt Schreibzugriffe strikt mit 403 QA_RAUM_SCHREIBGESPERRT", async () => {
    const vorherQa = process.env.CENTRIC_QA_MODUS;
    process.env.CENTRIC_QA_MODUS = "1";
    let leseAufrufe = 0;
    try {
      const hQa = erzeugeAbrechnungHandler(basisDeps({
        sitzung: { rolle: "betreiber", konto: "k-qa", zweifaktor: true, bestand: "qa-a" },
        deps: {
          rechnungenLesenFn: async () => {
            leseAufrufe += 1;
            return {
              ok: true,
              daten: {
                eintraege: [
                  { id: "r-a", mandantId: "m-qa-a", raum: "qa-a", betragEuro: 100 },
                  { id: "r-b", mandantId: "m-qa-b", raum: "qa-b", betragEuro: 999 },
                  { id: "r-only-raum-b", raum: "qa-b", betragEuro: 555 },
                ],
              },
            };
          },
          rechnungFn: async () => ({ ok: true, daten: { geschrieben: true } }),
          vertraegeLesenFn: async () => ({ ok: true, daten: { mandantId: "m-qa-b", raum: "qa-b" } }),
          angeboteLesenFn: async () => ({ ok: true, daten: { raum: "qa-b" } }),
        },
      }).deps);

      // Query-Pre-Check weist fremden mandantId / raum vor Aufruf von leseFn ab
      const rQueryMandant = await hQa(baueReq("/api/abrechnung/rechnungen?mandantId=m-qa-b"));
      expect(rQueryMandant.status).toBe(403);
      const rQueryRaum = await hQa(baueReq("/api/abrechnung/rechnungen?raum=qa-b"));
      expect(rQueryRaum.status).toBe(403);
      expect(leseAufrufe).toBe(0);

      const rGet = await hQa(baueReq("/api/abrechnung/rechnungen"));
      expect(rGet.status).toBe(200);
      expect(leseAufrufe).toBe(1);
      const jGet = await rGet.json();
      expect(jGet.daten.eintraege).toEqual([{ id: "r-a", mandantId: "m-qa-a", raum: "qa-a", betragEuro: 100 }]);

      const rFremdObj = await hQa(baueReq("/api/abrechnung/vertraege"));
      expect(rFremdObj.status).toBe(403);

      const rFremdRaumOnly = await hQa(baueReq("/api/abrechnung/angebote"));
      expect(rFremdRaumOnly.status).toBe(403);

      const rPost = await hQa(baueReq("/api/abrechnung/rechnungen", {
        methode: "POST",
        body: { aktion: "entwurf" },
      }));
      expect(rPost.status).toBe(403);
      expect((await rPost.json()).code).toBe("QA_RAUM_SCHREIBGESPERRT");
    } finally {
      if (vorherQa === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = vorherQa;
    }
  });

  it("weist alle Live-Modi, Außenwirkungs-Flags und Excel-Import ohne Vorschau mit 403 LIVE_GESPERRT ab", async () => {
    let aufgerufen = 0;
    const zaehlen = async () => { aufgerufen += 1; return { ok: true }; };
    const h = erzeugeAbrechnungHandler(basisDeps({
      deps: {
        laufFn: zaehlen,
        dokumentFn: zaehlen,
        mahnFn: zaehlen,
        rechnungFn: zaehlen,
        excelVorschauFn: zaehlen,
        excelUebernehmenFn: zaehlen,
      },
    }).deps);

    const sperrFaelle = [
      ["/api/abrechnung/rechnungslauf", { modus: "produktiv" }],
      ["/api/abrechnung/rechnungslauf", { modus: "  LIVE  " }],
      ["/api/abrechnung/rechnungslauf", { aktion: "auto_lauf" }],
      ["/api/abrechnung/dokumente", { aktion: "versenden" }],
      ["/api/abrechnung/dokumente", { emailSenden: true }],
      ["/api/abrechnung/dokumente", { optionen: { emailSenden: true } }],
      ["/api/abrechnung/dokumente", { optionen: { emailSenden: "true" } }],
      ["/api/abrechnung/mahnwesen", { aktion: "mahnung_versenden" }],
      ["/api/abrechnung/mahnwesen", { autoMahnung: true }],
      ["/api/abrechnung/mahnwesen", { liste: [{ autoMahnung: "1" }] }],
      ["/api/abrechnung/rechnungen", { liveEinzug: true }],
      ["/api/abrechnung/rechnungen", { liveEinzug: 1 }],
      ["/api/abrechnung/excel-import", { aktion: "uebernehmen" }],
      ["/api/abrechnung/excel-import", { aktion: "uebernehmen", vorschauId: "vor-1", vorschauBestaetigt: false }],
    ];
    for (const [pfad, body] of sperrFaelle) {
      const r = await h(baueReq(pfad, { methode: "POST", body }));
      expect(r.status, `${pfad} ${JSON.stringify(body)}`).toBe(403);
      expect((await r.json()).code).toBe("LIVE_GESPERRT");
    }
    const rGetLive = await h(baueReq("/api/abrechnung/rechnungslauf?modus=Produktiv"));
    expect(rGetLive.status).toBe(403);
    expect((await rGetLive.json()).code).toBe("LIVE_GESPERRT");

    const rGetLiveFlag = await h(baueReq("/api/abrechnung/rechnungslauf?live=true"));
    expect(rGetLiveFlag.status).toBe(403);
    expect((await rGetLiveFlag.json()).code).toBe("LIVE_GESPERRT");

    const rGetModusBad = await h(baueReq("/api/abrechnung/rechnungslauf?modus=foo"));
    expect(rGetModusBad.status).toBe(400);
    expect((await rGetModusBad.json()).code).toBe("MODUS_UNGUELTIG");
    expect(aufgerufen).toBe(0);
  });

  it("antwortet bei explizit deaktivierten Fachmodulen (null) fail-closed mit 503 MODUL_NICHT_VERBUNDEN", async () => {
    const nullDeps = {
      kpiFn: null,
      kundenLesenFn: null,
      kundeFn: null,
      vertraegeLesenFn: null,
      vertragFn: null,
      angeboteLesenFn: null,
      angebotFn: null,
      rechnungenLesenFn: null,
      rechnungFn: null,
      laeufeLesenFn: null,
      laufFn: null,
      dokumenteLesenFn: null,
      dokumentFn: null,
      mahnwesenLesenFn: null,
      mahnFn: null,
      korrekturenLesenFn: null,
      korrekturFn: null,
      ausnahmenLesenFn: null,
      ausnahmeFn: null,
      excelVorschauFn: null,
      excelUebernehmenFn: null,
      exportFn: null,
    };
    const { deps } = basisDeps({ deps: nullDeps });
    for (const pfad of ABRECHNUNG_PFADE) {
      if (pfad === "/api/abrechnung/excel-import") {
        const r = await abrechnungBehandeln(baueReq(pfad, { methode: "POST", body: { aktion: "vorschau" } }), deps);
        expect(r.status, pfad).toBe(503);
        expect((await r.json()).code).toBe("MODUL_NICHT_VERBUNDEN");
      } else {
        const r = await abrechnungBehandeln(baueReq(pfad), deps);
        expect(r.status, pfad).toBe(503);
        expect((await r.json()).code).toBe("MODUL_NICHT_VERBUNDEN");
      }
    }
  });

  it("verdrahtet standardmäßig die echten server/lib/abrechnung/* Module (Übersicht, Vorschau-Lauf, Export, Excel-Import) und hält Live-Modi gesperrt", async () => {
    const { deps } = basisDeps();

    const rKpi = await abrechnungBehandeln(baueReq("/api/abrechnung/uebersicht?zeitraumVon=2026-12-01&zeitraumBis=2026-12-31"), deps);
    expect(rKpi.status).toBe(200);
    const jKpi = await rKpi.json();
    expect(jKpi.ok).toBe(true);
    expect(jKpi.bereich).toBe("uebersicht");
    expect(jKpi.daten.waehrung).toBe("EUR");
    expect(jKpi.daten.vertragsprognose.mrrCent).toBe(0);
    expect(jKpi.daten.forderungen.offenCent).toBe(0);
    expect(jKpi.sperren.AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);

    const rLaufVorschau = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        modus: "vorschau",
        monat: "2026-12",
        kunden: [{ raum: "raum-a", mandantId: "mand-a" }],
      },
    }), deps);
    expect(rLaufVorschau.status).toBe(200);
    const jLauf = await rLaufVorschau.json();
    expect(jLauf.ok).toBe(true);
    expect(jLauf.daten.modus).toBe("vorschau");
    expect(jLauf.daten.liveZaehlerVerbraucht).toBe(false);

    const rExport = await abrechnungBehandeln(baueReq("/api/abrechnung/export?art=offene_posten&format=csv&zeitraumVon=2026-12-01&zeitraumBis=2026-12-31"), deps);
    expect(rExport.status).toBe(200);
    const jExport = await rExport.json();
    expect(jExport.ok).toBe(true);
    expect(jExport.daten.mime).toContain("text/csv");
    expect(jExport.daten.dateiname).toContain("offene_posten");
    expect(jExport.daten.kodierung).toBe("utf8");
    expect(typeof jExport.daten.inhalt).toBe("string");

    const rExcelBad = await abrechnungBehandeln(baueReq("/api/abrechnung/excel-import", {
      methode: "POST",
      body: { aktion: "vorschau" },
    }), deps);
    expect(rExcelBad.status).toBe(422);
    expect((await rExcelBad.json()).code).toBe("XLSX_BASE64_UNGUELTIG");

    const rExcelNotZip = await abrechnungBehandeln(baueReq("/api/abrechnung/excel-import", {
      methode: "POST",
      body: { aktion: "vorschau", xlsxBase64: Buffer.from("kein-xlsx", "utf8").toString("base64") },
    }), deps);
    expect(rExcelNotZip.status).toBe(422);
    const jExcel = await rExcelNotZip.json();
    expect(jExcel.ok).toBe(false);
    expect(typeof jExcel.code).toBe("string");

    const rLaufLive = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "produktiv" },
    }), deps);
    expect(rLaufLive.status).toBe(403);
    expect((await rLaufLive.json()).code).toBe("LIVE_GESPERRT");

    const rLaufLiveGet = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf?modus=live"), deps);
    expect(rLaufLiveGet.status).toBe(403);
    expect((await rLaufLiveGet.json()).code).toBe("LIVE_GESPERRT");
  });

  it("verdrahtet standardmäßig Ausnahmen-Auflistung und sperrt automatische Mahnung fail-closed", async () => {
    const { deps } = basisDeps();

    const rAusn = await abrechnungBehandeln(baueReq("/api/abrechnung/ausnahmen"), deps);
    expect(rAusn.status).toBe(200);
    const jAusn = await rAusn.json();
    expect(jAusn.ok).toBe(true);
    expect(jAusn.daten.zusammenfassung.gesamt).toBe(0);
    expect(jAusn.daten.eintraege).toEqual([]);

    const rMahn = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "pruefen", stufe: 1, rechnungId: "r-1" },
    }), deps);
    expect(rMahn.status).toBe(403);
    expect((await rMahn.json()).code).toBe("AUTO_MAHNUNG_GESPERRT");
  });

  it("hält volle Pfad-Parität zwischen src/komponenten/abrechnung/*.jsx und ABRECHNUNG_PFADE (0x 404)", async () => {
    const uiVerz = path.resolve("src/komponenten/abrechnung");
    const dateien = (await readdir(uiVerz)).filter((f) => f.endsWith(".jsx"));
    const gefundenePfade = new Set();
    for (const datei of dateien) {
      const quelle = await readFile(path.join(uiVerz, datei), "utf8");
      for (const m of quelle.matchAll(/fetch\(\s*`\$\{(?:effApiBase|basisPfad)\}(\/[a-z0-9/_-]+)(?:\?[^`]*)?`/gi)) {
        gefundenePfade.add(`/api/abrechnung${m[1]}`);
      }
      for (const m of quelle.matchAll(/dokumentLaden\(\s*["'`](\/[a-z0-9/_-]+)(?:\?[^"'`]*)?["'`]/gi)) {
        gefundenePfade.add(`/api/abrechnung${m[1]}`);
      }
    }
    expect(gefundenePfade.size).toBeGreaterThanOrEqual(7);
    const { deps } = basisDeps();
    for (const pfad of [...gefundenePfade].sort()) {
      expect(ABRECHNUNG_PFADE, `nicht-kanonischer UI-Pfad: ${pfad}`).toContain(pfad);
      const methode = pfad === "/api/abrechnung/excel-import" ? "POST" : "GET";
      const res = await abrechnungBehandeln(
        baueReq(pfad, methode === "POST" ? { methode: "POST", body: { aktion: "vorschau" } } : {}),
        deps,
      );
      expect(res.status, `${methode} ${pfad}`).not.toBe(404);
      if (res.status >= 400) {
        const j = await res.json();
        expect(j.code, `${methode} ${pfad}`).not.toBe("NICHT_GEFUNDEN");
      }
    }
  });

  it("sichert GET gegen schreibenDep-Fallback, prüft rechnungLesen-Siegel/QA, schützt Base64 & QA-Dokumente und hält rechnungFn synchron", async () => {
    let writeAufgerufen = 0;
    const { deps } = basisDeps({
      deps: {
        vertragFn: async () => {
          writeAufgerufen += 1;
          return { ok: true, daten: { schreib: true } };
        },
      },
    });
    const rGetVt = await abrechnungBehandeln(baueReq("/api/abrechnung/vertraege"), deps);
    expect(rGetVt.status).toBe(200);
    expect(writeAufgerufen).toBe(0);

    // rechnungFn -> rechnungenLesenFn -> korrekturFn Konsistenz + rechnungLesen(?nummer=)
    const rCreate = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: {
        modus: "test",
        art: "einmalig",
        mandantId: "m-sync-1",
        vertragId: "vt-sync-1",
        abrechnungsMonat: "2026-12",
        ausstellungsDatum: "2026-12-28",
        ustSatz: 19,
        betreiber: { firma: "CENTRIC Test", anschrift: "Musterstr. 1, 10115 Berlin" },
        positionen: [{ text: "Testpaket", mengeZahl: 1, einzelCent: 10000 }],
      },
    }), basisDeps().deps);
    expect(rCreate.status).toBe(201);
    const jCreate = await rCreate.json();
    const rechnungsNr = jCreate.daten.rechnung.nummer;

    const rListe = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen"), basisDeps().deps);
    expect(rListe.status).toBe(200);
    const jListe = await rListe.json();
    expect(jListe.daten.eintraege.some((x) => x.id === rechnungsNr)).toBe(true);

    const rEinzel = await abrechnungBehandeln(baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(rechnungsNr)}`), basisDeps().deps);
    expect(rEinzel.status).toBe(200);
    expect((await rEinzel.json()).daten.eintrag.nummer).toBe(rechnungsNr);

    const rNichtDa = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen?nummer=TR-2026-9999"), basisDeps().deps);
    expect(rNichtDa.status).toBe(404);

    // Manipuliertes Siegel muss 409 SIEGEL_UNGUELTIG liefern
    const rawKey = `abrechnung:rechnung:${rechnungsNr}`;
    const original = await store.get(rawKey, { type: "json" });
    await store.setJSON(rawKey, { ...original, bruttoCent: original.bruttoCent + 1 });
    const rSiegel = await abrechnungBehandeln(baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(rechnungsNr)}`), basisDeps().deps);
    expect(rSiegel.status).toBe(409);
    expect((await rSiegel.json()).code).toBe("SIEGEL_UNGUELTIG");
    await store.setJSON(rawKey, original);

    // korrekturFn findet die synchronisierte Testrechnung
    const rKorr = await abrechnungBehandeln(baueReq("/api/abrechnung/korrekturen", {
      methode: "POST",
      body: {
        aktion: "storno",
        rechnungId: rechnungsNr,
        grund: "Vollstorno wegen Testkorrektur im E2E-Lauf.",
      },
    }), basisDeps().deps);
    expect(rKorr.status).toBe(201);
    expect((await rKorr.json()).daten.beleg.ursprungsRechnungId).toBe(rechnungsNr);

    // archId ohne mandantId -> 422
    const rOhneMand = await abrechnungBehandeln(baueReq("/api/abrechnung/dokumente?archId=recharch:abc:1"), basisDeps().deps);
    expect(rOhneMand.status).toBe(422);
    expect((await rOhneMand.json()).code).toBe("MANDANT_ID_FEHLT");

    // Base64-Integrität (enthält IBAN-Muster als Rohbytes) + 413-Limit
    const pdfPayload = Buffer.from(`%PDF-1.4\n${SYNTH_IBAN}\n%%EOF`, "utf8");
    const abgelegt = await archivAblegen(store, {
      mandantId: "m-dok-b64",
      vertragId: "vt-b64",
      rechnungNummer: "TR-2026-0007",
      jahr: 2026,
      monat: 12,
      pdf: pdfPayload,
      zeit: FEST_ISO,
    });
    expect(abgelegt.ok).toBe(true);
    const rPdf = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/dokumente?archId=${encodeURIComponent(abgelegt.eintrag.archId)}&mandantId=m-dok-b64&format=pdf`),
      basisDeps().deps,
    );
    expect(rPdf.status).toBe(200);
    const jPdf = await rPdf.json();
    expect(Buffer.from(jPdf.daten.inhaltBase64, "base64").equals(pdfPayload)).toBe(true);

    const grossPdf = await archivAblegen(store, {
      mandantId: "m-dok-b64",
      vertragId: "vt-b64",
      rechnungNummer: "TR-2026-0008",
      jahr: 2026,
      monat: 12,
      pdf: Buffer.alloc(DOWNLOAD_MAX_BYTES + 1, 0x41),
      zeit: FEST_ISO,
    });
    expect(grossPdf.ok).toBe(true);
    const r413 = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/dokumente?archId=${encodeURIComponent(grossPdf.eintrag.archId)}&mandantId=m-dok-b64&format=pdf`),
      basisDeps().deps,
    );
    expect(r413.status).toBe(413);
    expect((await r413.json()).code).toBe("ZU_GROSS");

    // Geteilter QA-Raum muss auf dokumenteLesenFn und rechnungenLesenFn?nummer= 403 liefern
    const mkBetrieb = (id) => ({
      id,
      name: `Betrieb ${id}`,
      einheiten: [{ id: "e1" }],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      personen: [{ id: "p1", vorname: "Test", nachname: "Person", rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      abweichungen: {},
      abwesenheiten: [],
      nachrichten: [],
      notrufe: [],
      anfragen: [],
      einstellungen: {},
    });
    await B.bestandSchreiben(store, "qa-shared-1", { version: 9, mandanten: [mkBetrieb("m-qa-shared")] }, { durch: "Test" });
    await B.bestandSchreiben(store, "qa-shared-2", { version: 9, mandanten: [mkBetrieb("m-qa-shared")] }, { durch: "Test" });
    const sharedDok = await archivAblegen(store, {
      mandantId: "m-qa-shared",
      vertragId: "vt-sh",
      rechnungNummer: "TR-2026-0009",
      jahr: 2026,
      monat: 12,
      pdf: Buffer.from("%PDF-1.4\nshared\n%%EOF", "utf8"),
      zeit: FEST_ISO,
    });
    expect(sharedDok.ok).toBe(true);
    const vorherQa = process.env.CENTRIC_QA_MODUS;
    process.env.CENTRIC_QA_MODUS = "1";
    try {
      const qaDeps = basisDeps({
        sitzung: { rolle: "betreiber", konto: "k-qa-shared", zweifaktor: true, bestand: "qa-shared-1" },
      }).deps;
      const rSharedDok = await abrechnungBehandeln(
        baueReq(`/api/abrechnung/dokumente?archId=${encodeURIComponent(sharedDok.eintrag.archId)}&mandantId=m-qa-shared&format=pdf`),
        qaDeps,
      );
      expect(rSharedDok.status).toBe(403);

      const rForeignRech = await abrechnungBehandeln(
        baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(rechnungsNr)}`),
        qaDeps,
      );
      expect(rForeignRech.status).toBe(403);
    } finally {
      if (vorherQa === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = vorherQa;
    }
  });

  it("läuft mit gemockten Fachmodulen sauber durch, maskiert IBANs und entfernt Secrets aus Eingabe/Antwort/Audit", async () => {
    let empfangeneEingabe = null;
    const { deps, protokolle } = basisDeps({
      deps: {
        kpiFn: async () => ({ ok: true, daten: { offenAnzahl: 2, hinweis: `Konto ${SYNTH_IBAN}` } }),
        vertragFn: async (ctx) => {
          empfangeneEingabe = ctx.daten;
          return {
            ok: true,
            status: 201,
            daten: {
              id: "vt-1",
              iban: SYNTH_IBAN,
              apiKey: SYNTH_SECRET,
              beschreibung: `Lastschrift ${SYNTH_IBAN}`,
            },
          };
        },
        excelUebernehmenFn: async () => ({ ok: true, daten: { uebernommen: 3 } }),
      },
    });
    const h = erzeugeAbrechnungHandler(deps);

    const rKpi = await h(baueReq("/api/abrechnung/uebersicht"));
    expect(rKpi.status).toBe(200);
    const tKpi = await rKpi.text();
    expect(tKpi).not.toContain(SYNTH_IBAN);
    expect(JSON.parse(tKpi).daten.hinweis).toContain("DE**...3000");

    const rVt = await h(baueReq("/api/abrechnung/vertraege", {
      methode: "POST",
      body: {
        aktion: "entwurf",
        modus: "vorschau",
        zweifaktorCode: "123456",
        secret: SYNTH_SECRET,
        kunde: "Muster GmbH",
      },
    }));
    expect(rVt.status).toBe(201);
    const tVt = await rVt.text();
    expect(tVt).not.toContain(SYNTH_IBAN);
    expect(tVt).not.toContain(SYNTH_SECRET);
    const jVt = JSON.parse(tVt);
    expect(jVt.daten.iban).toBe("DE**...3000");
    expect(jVt.daten.apiKey).toBe("[ENTFERNT]");
    expect(empfangeneEingabe).not.toHaveProperty("zweifaktorCode");
    expect(empfangeneEingabe).not.toHaveProperty("secret");
    expect(JSON.stringify(protokolle)).not.toContain(SYNTH_IBAN);
    expect(JSON.stringify(protokolle)).not.toContain(SYNTH_SECRET);

    const rImp = await h(baueReq("/api/abrechnung/excel-import", {
      methode: "POST",
      body: { aktion: "uebernehmen", vorschauId: "vor-abc-1", vorschauBestaetigt: true },
    }));
    expect(rImp.status).toBe(200);
    expect((await rImp.json()).daten).toEqual({ uebernommen: 3 });

    const hThrow = erzeugeAbrechnungHandler(basisDeps({
      deps: { kpiFn: async () => { throw new Error("internes-geheimnis-leakt-nie"); } },
    }).deps);
    const r500 = await hThrow(baueReq("/api/abrechnung/uebersicht"));
    expect(r500.status).toBe(500);
    expect(await r500.text()).not.toContain("internes-geheimnis-leakt-nie");
  });

  it("isoliert geteilte QA-Räume fail-closed auf /export, /uebersicht, /mahnwesen, /rechnungen?pruefeSiegel=1 und härtet URL/sitzungBeenden/Audit", async () => {
    const mkBetrieb = (id) => ({
      id,
      name: `Betrieb ${id}`,
      einheiten: [{ id: "e1" }],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      personen: [{ id: "p1", vorname: "Test", nachname: "Person", rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      abweichungen: {},
      abwesenheiten: [],
      nachrichten: [],
      notrufe: [],
      anfragen: [],
      einstellungen: {},
    });
    await B.bestandSchreiben(store, "qa-p1-1", { version: 9, mandanten: [mkBetrieb("m-p1-shared"), mkBetrieb("m-p1-solo")] }, { durch: "Test" });
    await B.bestandSchreiben(store, "qa-p1-2", { version: 9, mandanten: [mkBetrieb("m-p1-shared")] }, { durch: "Test" });

    // Rechnungen (einmal solo, einmal shared) erzeugen — vorherigen Buchhaltungszustand sichern
    const zustandKey = "abrechnung:buchhaltung:zustand";
    const vertraegeKey = "abrechnung:vertraege:zustand";
    const altZustand = await store.get(zustandKey, { type: "json" });
    const altVertraege = await store.get(vertraegeKey, { type: "json" });
    const vorherQa = process.env.CENTRIC_QA_MODUS;

    try {
      const rSolo = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
        methode: "POST",
        body: {
          modus: "test",
          art: "einmalig",
          mandantId: "m-p1-solo",
          vertragId: "vt-p1-solo",
          abrechnungsMonat: "2026-12",
          ausstellungsDatum: "2026-12-20",
          ustSatz: 19,
          betreiber: { firma: "CENTRIC Test", anschrift: "Musterstr. 1, 10115 Berlin" },
          positionen: [{ text: "Solo-Paket", mengeZahl: 1, einzelCent: 10000 }],
        },
      }), basisDeps().deps);
      expect(rSolo.status).toBe(201);
      const nrSolo = (await rSolo.json()).daten.rechnung.nummer;

      const rShared = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
        methode: "POST",
        body: {
          modus: "test",
          art: "einmalig",
          mandantId: "m-p1-shared",
          vertragId: "vt-p1-shared",
          abrechnungsMonat: "2026-12",
          ausstellungsDatum: "2026-12-20",
          ustSatz: 19,
          betreiber: { firma: "CENTRIC Test", anschrift: "Musterstr. 1, 10115 Berlin" },
          positionen: [{ text: "Shared-Geheim-Paket", mengeZahl: 1, einzelCent: 77700 }],
        },
      }), basisDeps().deps);
      expect(rShared.status).toBe(201);
      const nrShared = (await rShared.json()).daten.rechnung.nummer;

      // Echte (nicht-Test) Rechnungen fuer Export/KPI/Mahnwesen-Aggregatpruefung + Testrechnungen fuer ?pruefeSiegel=1 einspeisen
      const zustandJetzt = await store.get(zustandKey, { type: "json" });
      await store.setJSON(zustandKey, {
        ...zustandJetzt,
        rechnungen: [
          ...zustandJetzt.rechnungen,
          {
            id: "RE-P1-SOLO-001",
            rechnungsNummer: "RE-P1-SOLO-001",
            mandantId: "m-p1-solo",
            ausgestelltAm: "2026-12-01",
            faelligAm: "2026-12-15",
            nettoCent: 10000,
            bruttoCent: 11900,
            waehrung: "EUR",
            istEntwurf: false,
            istTestrechnung: false,
          },
          {
            id: "RE-P1-SHARED-001",
            rechnungsNummer: "RE-P1-SHARED-001",
            mandantId: "m-p1-shared",
            ausgestelltAm: "2026-12-01",
            faelligAm: "2026-12-15",
            nettoCent: 77700,
            bruttoCent: 92463,
            waehrung: "EUR",
            istEntwurf: false,
            istTestrechnung: false,
          },
        ],
        ereignisIds: [...(zustandJetzt.ereignisIds || []), "evt-fremd-qa-p1-2"],
      });
      await store.setJSON(vertraegeKey, [
        { vertragsId: "vt-p1-solo", mandantId: "m-p1-solo", raum: "qa-p1-1", status: "aktiv", monatspreisNettoCent: 10000 },
        { vertragsId: "vt-p1-shared-noraum", mandantId: "m-p1-shared", status: "aktiv", monatspreisNettoCent: 77700 },
      ]);

      process.env.CENTRIC_QA_MODUS = "1";
      const qaDeps = basisDeps({
        sitzung: { rolle: "betreiber", konto: "k-qa-p1", zweifaktor: true, bestand: "qa-p1-1" },
      }).deps;

      // 1) /export: darf nur solo (RE-P1-SOLO-001 / 11900) enthalten, niemals RE-P1-SHARED-001 / 92463 / ereignisId
      const rExport = await abrechnungBehandeln(
        baueReq("/api/abrechnung/export?art=offene_posten&format=csv&zeitraumVon=2026-12-01&zeitraumBis=2026-12-31"),
        qaDeps,
      );
      expect(rExport.status).toBe(200);
      const expText = (await rExport.json()).daten.inhalt;
      expect(expText).toContain("RE-P1-SOLO-001");
      expect(expText).toContain("11900");
      expect(expText).not.toContain("RE-P1-SHARED-001");
      expect(expText).not.toContain("92463");
      expect(expText).not.toContain("77700");
      expect(expText).not.toContain("evt-fremd-qa-p1-2");

      // 2) /uebersicht (KPI): darf nur solo zaehlen (10000 MRR, 11900 offen), nicht shared (77700 / 92463)
      const rKpi = await abrechnungBehandeln(
        baueReq("/api/abrechnung/uebersicht?zeitraumVon=2026-12-01&zeitraumBis=2026-12-31"),
        qaDeps,
      );
      expect(rKpi.status).toBe(200);
      const jKpi = await rKpi.json();
      expect(jKpi.daten.vertragsprognose.mrrCent).toBe(10000);
      expect(jKpi.daten.forderungen.offenCent).toBe(11900);

      // 3) /mahnwesen: darf nur solo enthalten, nicht shared
      const rMahn = await abrechnungBehandeln(
        baueReq("/api/abrechnung/mahnwesen?stichtag=2026-12-31"),
        qaDeps,
      );
      expect(rMahn.status).toBe(200);
      const jMahn = await rMahn.json();
      const mahnIds = jMahn.daten.rechnungenAuswahl.map((x) => x.id);
      expect(mahnIds).toContain("RE-P1-SOLO-001");
      expect(mahnIds).toContain(nrSolo);
      expect(mahnIds).not.toContain("RE-P1-SHARED-001");
      expect(mahnIds).not.toContain(nrShared);
      expect(jMahn.daten.summeOffenCent).toBe(11900 + 11900);
      expect(jMahn.daten.summeUeberfaelligCent).toBe(11900);
      expect(jMahn.daten.posten.map((p) => p.rechnungsNummer)).toContain("RE-P1-SOLO-001");
      expect(jMahn.daten.posten.map((p) => p.rechnungsNummer)).not.toContain("RE-P1-SHARED-001");

      // 4) /rechnungen?pruefeSiegel=1: solo erlaubt, raumloses shared ausgefiltert (nur nrSolo geprueft, RE-P1-SOLO-001 nicht im Einzelstore)
      const rSiegel = await abrechnungBehandeln(
        baueReq("/api/abrechnung/rechnungen?pruefeSiegel=1"),
        qaDeps,
      );
      expect(rSiegel.status).toBe(200);
      const jSiegel = await rSiegel.json();
      const siegelIds = jSiegel.daten.eintraege.map((x) => x.id);
      expect(siegelIds).toContain(nrSolo);
      expect(siegelIds).not.toContain(nrShared);
      expect(siegelIds).not.toContain("RE-P1-SHARED-001");
      expect(jSiegel.daten.siegelPruefung.gueltig).toBe(1);

      // 5) ?nummer= auf geteiltem Mandanten -> 403 vor globalem Leak
      const rSharedEinzel = await abrechnungBehandeln(
        baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(nrShared)}`),
        qaDeps,
      );
      expect(rSharedEinzel.status).toBe(403);

      // 6) P2: malformed URL -> 400 URL_UNGUELTIG
      const h = erzeugeAbrechnungHandler(basisDeps().deps);
      const rBadUrl = await h({ url: "http://[::1", method: "GET", headers: new Headers() });
      expect(rBadUrl.status).toBe(400);
      expect((await rBadUrl.json()).code).toBe("URL_UNGUELTIG");

      // 7) P2: sitzungBeendenFn Fehler -> 503 NICHT_VERFUEGBAR
      const hBeendenErr = erzeugeAbrechnungHandler(basisDeps({
        sitzung: { rolle: "betreiber", konto: "k-b", zweifaktor: false },
        deps: { sitzungBeendenFn: async () => { throw new Error("store-down"); } },
      }).deps);
      const r503 = await hBeendenErr(baueReq("/api/abrechnung/uebersicht"));
      expect(r503.status).toBe(503);
      expect((await r503.json()).code).toBe("NICHT_VERFUEGBAR");

      // 8) P2: Audit-Fehler auf Mutation wird strukturiert geloggt (nie still verschluckt)
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const hAuditErr = erzeugeAbrechnungHandler(basisDeps({
          deps: {
            protokollFn: async () => { throw new Error("audit-disk-full"); },
            vertragFn: async () => ({ ok: true, status: 201, daten: { id: "vt-audit-1" } }),
          },
        }).deps);
        const rMut = await hAuditErr(baueReq("/api/abrechnung/vertraege", {
          methode: "POST",
          body: { aktion: "anlegen" },
        }));
        expect(rMut.status).toBe(201);
        expect(errSpy).toHaveBeenCalledTimes(1);
        const logLine = String(errSpy.mock.calls[0][0]);
        expect(logLine).toContain("abrechnung_audit_fehler");
        expect(logLine).not.toContain("audit-disk-full");
      } finally {
        errSpy.mockRestore();
      }
    } finally {
      if (vorherQa === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = vorherQa;
      if (altZustand === null || altZustand === undefined) await store.delete?.(zustandKey);
      else await store.setJSON(zustandKey, altZustand);
      if (altVertraege === null || altVertraege === undefined) await store.delete?.(vertraegeKey);
      else await store.setJSON(vertraegeKey, altVertraege);
    }
  });

  it("rechnet Monats- und Jahreswechsel in /api/abrechnung/uebersicht & /angebote nach Europe/Berlin (statt UTC)", async () => {
    const angeboteKey = "abrechnung:angebote:zustand";
    const altAngebote = await store.get(angeboteKey, { type: "json" });
    try {
      const vorSilvester = erzeugeAbrechnungHandler(basisDeps({ deps: { jetztIso: "2026-12-31T22:59:59.000Z" } }).deps);
      const rVor = await vorSilvester(baueReq("/api/abrechnung/uebersicht"));
      const jVor = await rVor.json();
      expect(rVor.status).toBe(200);
      expect(jVor.daten).toMatchObject({ zeitraumVon: "2026-12-01", zeitraumBis: "2026-12-31", stichtag: "2026-12-31" });

      const nachSilvester = erzeugeAbrechnungHandler(basisDeps({ deps: { jetztIso: "2026-12-31T23:00:00.000Z" } }).deps);
      const rNach = await nachSilvester(baueReq("/api/abrechnung/uebersicht"));
      const jNach = await rNach.json();
      expect(rNach.status).toBe(200);
      expect(jNach.daten).toMatchObject({ zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", stichtag: "2027-01-31" });

      const sommerwechsel = erzeugeAbrechnungHandler(basisDeps({ deps: { jetztIso: "2026-03-31T22:00:00.000Z" } }).deps);
      const rSommer = await sommerwechsel(baueReq("/api/abrechnung/uebersicht"));
      const jSommer = await rSommer.json();
      expect(rSommer.status).toBe(200);
      expect(jSommer.daten).toMatchObject({ zeitraumVon: "2026-04-01", zeitraumBis: "2026-04-30", stichtag: "2026-04-30" });

      // Angebot mit gueltigBis 2026-03-31 darf um 2026-03-31T22:30:00Z (= 2026-04-01 00:30 CEST Berlin) nicht mehr bestätigt werden.
      const hAnlegen = erzeugeAbrechnungHandler(basisDeps({ deps: { jetztIso: "2026-03-20T10:00:00.000Z" } }).deps);
      const rNeu = await hAnlegen(baueReq("/api/abrechnung/angebote", {
        methode: "POST",
        body: {
          angebot: {
            angebotId: "ang-tz-1",
            raum: "raum-tz",
            mandantId: "m-tz-1",
            erstelltAm: "2026-03-20",
            gueltigBis: "2026-03-31",
            durch: "betreiber",
            tarifId: "basis",
            positionen: [{ id: "p1", art: "grundtarif", bezeichnung: "Basis-Paket", menge: 1, einzelpreisCent: 8900, intervall: "monatlich" }],
          },
        },
      }));
      expect(rNeu.status).toBe(201);
      const rSend = await hAnlegen(baueReq("/api/abrechnung/angebote", {
        methode: "POST",
        body: { aktion: "status", angebotId: "ang-tz-1", nach: "gesendet" },
      }));
      expect(rSend.status).toBe(200);

      const hNachMitternacht = erzeugeAbrechnungHandler(basisDeps({ deps: { jetztIso: "2026-03-31T22:30:00.000Z" } }).deps);
      const rAblauf = await hNachMitternacht(baueReq("/api/abrechnung/angebote", {
        methode: "POST",
        body: {
          aktion: "status",
          angebotId: "ang-tz-1",
          nach: "bestaetigt",
          bestaetigungNachweis: {
            art: "angebot_bestaetigung",
            referenz: "REF-TZ-1",
            bestaetigtAm: "2026-04-01",
            bestaetigtDurch: "kunde-tz",
          },
        },
      }));
      const jAblauf = await rAblauf.json();
      expect(rAblauf.status).toBe(422);
      expect(jAblauf.code).toBe("ANGEBOT_ABGELAUFEN");
    } finally {
      if (altAngebote === null || altAngebote === undefined) await store.delete?.(angeboteKey);
      else await store.setJSON(angeboteKey, altAngebote);
    }
  });
});
