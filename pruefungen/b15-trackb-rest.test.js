/* ==========================================================================
   W-B15 — Track-B Restlücken + W-B04 Upstream-Fix

   Deckt alle 11 Punkte ab:
     1. W-R12: GET /api/abrechnung/dokumente mandantenübergreifend für Nicht-QA-
        Betreiber, strikte QA-Isolierung, Mandant-Filter & "Archiv suchen" im UI.
     2. W-R09: laufFn lädt Kunden/aktive Verträge aus Store wenn daten.kunden
        leer/fehlt; UI normalisiert RECHNUNGSLAUF_TEST_KEY (`laeufe: { [monat] }`).
     3. W-R21: ausnahmeFn ersetzt WIEDERHOLUNG_OHNE_ADAPTER durch echten
        einzelKundeWiederholen-Adapter (test), 403 für produktiv, fail-closed
        für zahlungs_timeout, ehrliche Codes für versand/bankimport/sonstige.
     4. W-R13: zahlungVerbuchen auf POST /api/abrechnung/korrekturen
        (`aktion: "zahlung"`, kein neuer /api/*-Pfad!), idempotent via
        ereignisId, Live/Auto gesperrt; UI "Zahlung erfassen (Test)".
     5. W-R07/W-R08: rechnungFn erhält mwstCent, ustSatzProzent, positionen,
        siegel & vertragId in ABRECHNUNG_ZUSTAND_KEY (inkl. zustandErstellen).
     6. W-R03: vertragFn prüft kundenId-Referenz (422 KUNDE_UNBEKANNT).
     7. W-R19: angebotFn uebernehmen schreibt beide Keys atomar mit Rollback.
     8. W-R20: exportFn erzwingt DOWNLOAD_MAX_BYTES (413 ZU_GROSS).
     9. W-R11 UI: bare ?ansicht=versandstatus liefert Voraussetzungen ohne PII;
        UI rendert Versand-Sperre & erforderlicheUmgebungsvariablen.
    10. W-R22: RECHTEMATRIX.md dokumentiert 1 MiB JSON-Rumpf / 740 KiB .xlsx roh.
    11. W-B04: lebenszyklusPruefen erlaubt kuendigung_zurueckgenommen mit
        gueltigAb <= vorher.gueltigBis und prüft weiterhin die volle Hashkette.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ABRECHNUNG_PFADE,
  DOWNLOAD_MAX_BYTES,
  EXCEL_IMPORT_MAX_BYTES,
  erzeugeAbrechnungHandler,
  abrechnungBehandeln,
} from "../server/funktionen/abrechnung.mjs";
import { archivAblegen } from "../server/lib/abrechnung/rechnung-versand-archiv.mjs";
import { rechnungLesen } from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import { ausnahmeEintragen } from "../server/lib/abrechnung/ausnahme-warteschlange.mjs";
import { zustandErstellen } from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  vertragsLebenszyklusAnlegen,
  vertragsAenderungPlanen,
  lebenszyklusPruefen,
} from "../server/lib/abrechnung/vertrags-lebenszyklus.mjs";
import { angebotAnlegen, angebotStatusWechseln } from "../server/lib/abrechnung/angebote-uebernahme.mjs";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import {
  RechnungslaufArchivPanel,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
  laeufeAusApiNormalisieren,
} from "../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T09:00:00.000Z";
const SYNTH_SECRET = "0".repeat(32);

const NACHWEIS_OK = {
  art: "angebot_bestaetigung",
  referenz: "ANG-B15-001",
  bestaetigtAm: "2026-12-20",
  bestaetigtDurch: "betriebsleitung-test",
  vermerk: "Synthetische Testbestätigung",
};

let tmpDir;
let store;
let B;

function baueReq(pfad, { methode = "GET", body = null } = {}) {
  const headers = { host: WIRT };
  if (methode === "POST") {
    headers.origin = `http://${WIRT}`;
    headers["content-type"] = "application/json";
  }
  return new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    body: methode === "POST" ? JSON.stringify(body ?? {}) : undefined,
  });
}

function basisDeps(extra = {}) {
  const sitzung = extra.sitzung !== undefined
    ? extra.sitzung
    : { rolle: "betreiber", konto: "k-b15-betreiber", zweifaktor: true };
  return {
    store: extra.store || store,
    jetztIso: FEST_ISO,
    sitzungLesenFn: async () => (sitzung ? { sitzung } : { sitzung: null }),
    sitzungBeendenFn: async () => {},
    merkmalAusFn: () => "merkmal-b15",
    betreiberPflichtFn: () => true,
    faktorPruefFn: async () => ({ aktiv: true }),
    bremseFn: async () => ({ frei: true, wartet: 0 }),
    herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
    protokollFn: async () => {},
    ...extra.deps,
  };
}

function rechnungVorlage() {
  return {
    art: "einmalig",
    ausstellungsDatum: "2026-12-28",
    ustSatz: 19,
    betreiber: { firma: "CENTRIC Test GmbH", anschrift: "Musterweg 1, 10115 Berlin" },
    positionen: [{ text: "Testpaket B15", mengeZahl: 1, einzelCent: 10000 }],
  };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(FEST_ISO));
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-b15-"));
  process.env.CENTRIC_DATEN = tmpDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_SECRET;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
});

afterAll(async () => {
  vi.useRealTimers();
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

describe("W-B15 Track-B Restlücken & W-B04", () => {
  it("1. W-R12: listet Archivdokumente ohne mandantId mandantenübergreifend und hält QA-Räume isoliert", async () => {
    const pdfA = Buffer.from("%PDF-1.4\nTenant A\n%%EOF", "utf8");
    const pdfB = Buffer.from("%PDF-1.4\nTenant B\n%%EOF", "utf8");
    const pdfShared = Buffer.from("%PDF-1.4\nTenant Shared\n%%EOF", "utf8");

    const a = await archivAblegen(store, {
      mandantId: "m-b15-a",
      vertragId: "vt-a",
      jahr: "2026",
      monat: "12",
      rechnungNummer: "RE-B15-A",
      pdf: pdfA,
      zeit: FEST_ISO,
    });
    const b = await archivAblegen(store, {
      mandantId: "m-b15-b",
      vertragId: "vt-b",
      jahr: "2026",
      monat: "12",
      rechnungNummer: "RE-B15-B",
      pdf: pdfB,
      zeit: FEST_ISO,
    });
    await archivAblegen(store, {
      mandantId: "m-b15-shared",
      vertragId: "vt-s",
      jahr: "2026",
      monat: "12",
      rechnungNummer: "RE-B15-S",
      pdf: pdfShared,
      zeit: FEST_ISO,
    });
    expect(a.ok && b.ok).toBe(true);

    // Nicht-QA-Betreiber ohne mandantId sieht alle Mandanten
    const rAlle = await abrechnungBehandeln(baueReq("/api/abrechnung/dokumente"), basisDeps());
    expect(rAlle.status).toBe(200);
    const jAlle = await rAlle.json();
    const nummern = jAlle.daten.eintraege.map((e) => e.rechnungNummer);
    expect(nummern).toContain("RE-B15-A");
    expect(nummern).toContain("RE-B15-B");

    // Filter nach vertragId funktioniert auch ohne mandantId
    const rFilter = await abrechnungBehandeln(baueReq("/api/abrechnung/dokumente?vertragId=vt-a"), basisDeps());
    const jFilter = await rFilter.json();
    expect(jFilter.daten.eintraege.map((e) => e.rechnungNummer)).toEqual(["RE-B15-A"]);

    // QA-Raum-Isolation bleibt strikt fail-closed (geteilter Raum leer, fremder Mandant unsichtbar)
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
    await B.bestandSchreiben(store, "qa-b15-einzel", { version: 9, mandanten: [mkBetrieb("m-b15-a"), mkBetrieb("m-b15-shared")] }, { durch: "Test" });
    await B.bestandSchreiben(store, "qa-b15-zwei", { version: 9, mandanten: [mkBetrieb("m-b15-shared")] }, { durch: "Test" });
    const vorherQa = process.env.CENTRIC_QA_MODUS;
    process.env.CENTRIC_QA_MODUS = "1";
    try {
      const hQa = erzeugeAbrechnungHandler(basisDeps({
        sitzung: { rolle: "betreiber", konto: "k-qa-b15", zweifaktor: true, bestand: "qa-b15-einzel" },
      }));
      const rQa = await hQa(baueReq("/api/abrechnung/dokumente"));
      expect(rQa.status).toBe(200);
      const qaNummern = (await rQa.json()).daten.eintraege.map((e) => e.rechnungNummer);
      expect(qaNummern).toContain("RE-B15-A");
      expect(qaNummern).not.toContain("RE-B15-B");
      expect(qaNummern).not.toContain("RE-B15-S");
    } finally {
      if (vorherQa === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = vorherQa;
    }
  });

  it("2. W-R09: laufFn lädt Kunden & aktive Verträge aus Store; UI normalisiert RECHNUNGSLAUF_TEST_KEY", async () => {
    const kRes = await abrechnungBehandeln(baueReq("/api/abrechnung/kunden", {
      methode: "POST",
      body: {
        kunde: {
          kundeId: "kd-b15-lauf",
          mandantId: "m-b15-lauf",
          unternehmensname: "Klinik Lauf Test GmbH",
          rechnungsAnschrift: { strasse: "Teststr. 5", plz: "10115", ort: "Berlin", land: "DE" },
          rechnungsempfaenger: "rechnung@example.invalid",
        },
      },
    }), basisDeps());
    expect(kRes.status).toBe(201);

    const vRes = await abrechnungBehandeln(baueReq("/api/abrechnung/vertraege", {
      methode: "POST",
      body: {
        vertrag: {
          raum: "raum-b15",
          mandantId: "m-b15-lauf",
          kundenId: "kd-b15-lauf",
          vertragsId: "vt-b15-lauf",
          gueltigAb: "2026-12-01",
          tarifId: "pro",
          preisversion: AKTUELLE_PREISVERSION,
          standorte: 1,
          planer: 1,
          startStatus: "aktiv",
          vertraglicheGrundlage: NACHWEIS_OK,
        },
      },
    }), basisDeps());
    expect(vRes.status).toBe(201);

    // Ohne daten.kunden werden persistierte Kunden & aktive Verträge automatisch geladen
    const rLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        modus: "test",
        monat: "2026-12",
        abrechnungstag: 1,
        rechnungVorlage: rechnungVorlage(),
      },
    }), basisDeps());
    expect(rLauf.status).toBe(200);
    const jLauf = await rLauf.json();
    expect(jLauf.daten.ok).toBe(true);
    expect(jLauf.daten.monate[0].erstellt).toBeGreaterThanOrEqual(1);

    // Echte RECHNUNGSLAUF_TEST_KEY-Struktur aus GET /api/abrechnung/rechnungslauf
    const rGet = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf"), basisDeps());
    const jGet = await rGet.json();
    const norm = laeufeAusApiNormalisieren(jGet.daten);
    expect(norm.laeufe.length).toBeGreaterThanOrEqual(1);
    expect(norm.laeufe[0].monat).toBe("2026-12");
    expect(norm.laeufe[0].anzahl).toBeGreaterThanOrEqual(1);

    const html = renderToStaticMarkup(h(RechnungslaufArchivPanel, {
      demo: true,
      initialDaten: jGet.daten,
    }));
    expect(html).toContain("2026-12");
    expect(html).toContain("Kunden");
  });

  it("3. W-R21: ausnahmeFn nutzt echten einzelKundeWiederholen-Adapter, blockiert produktiv & zahlungs_timeout", async () => {
    const ausnLauf = await ausnahmeEintragen(store, {
      art: "rechnungslauf",
      raum: "raum-b15-w21",
      mandantId: "m-b15-w21",
      monat: "2026-11",
      fehlerCode: "TMP_FEHLER",
      meldung: "Synthetischer Lauf-Ausfall",
    }, { jetzt: FEST_ISO });
    const ausnTimeout = await ausnahmeEintragen(store, {
      art: "zahlungs_timeout",
      raum: "raum-b15-w21",
      mandantId: "m-b15-w21",
      monat: "2026-11",
      fehlerCode: "ZAHLUNG_TIMEOUT",
      meldung: "Unklare Zahlung",
    }, { jetzt: FEST_ISO });
    const ausnVersand = await ausnahmeEintragen(store, {
      art: "versand",
      raum: "raum-b15-w21",
      mandantId: "m-b15-w21",
      monat: "2026-11",
      fehlerCode: "SMTP_451",
      meldung: "Temporärer Versandfehler",
    }, { jetzt: FEST_ISO });
    expect(ausnLauf.ok && ausnTimeout.ok && ausnVersand.ok).toBe(true);

    // produktiv / live / prod / echt / vorschau -> 403 LIVE_GESPERRT (strikte Allowlist)
    for (const badModus of ["produktiv", "live", "prod", "echt", "vorschau"]) {
      const rProd = await abrechnungBehandeln(baueReq("/api/abrechnung/ausnahmen", {
        methode: "POST",
        body: { aktion: "wiederholen", id: ausnLauf.eintrag.id, modus: badModus },
      }), basisDeps());
      expect(rProd.status, badModus).toBe(403);
      expect((await rProd.json()).code, badModus).toBe("LIVE_GESPERRT");
    }

    // zahlungs_timeout -> niemals automatisch wiederholt (409 NICHT_WIEDERHOLBAR)
    const rTo = await abrechnungBehandeln(baueReq("/api/abrechnung/ausnahmen", {
      methode: "POST",
      body: { aktion: "wiederholen", id: ausnTimeout.eintrag.id, modus: "test" },
    }), basisDeps());
    expect(rTo.status).toBe(409);
    expect((await rTo.json()).code).toBe("NICHT_WIEDERHOLBAR");

    // versand -> ehrlicher Code (nicht mehr WIEDERHOLUNG_OHNE_ADAPTER)
    const rVers = await abrechnungBehandeln(baueReq("/api/abrechnung/ausnahmen", {
      methode: "POST",
      body: { aktion: "wiederholen", id: ausnVersand.eintrag.id, modus: "test", sofort: true },
    }), basisDeps());
    const jVers = await rVers.json();
    expect(rVers.status).toBe(409);
    expect(jVers.code).not.toBe("WIEDERHOLUNG_OHNE_ADAPTER");

    // rechnungslauf -> echter einzelKundeWiederholen-Durchlauf (lädt Vertrag automatisch) -> erledigt
    await abrechnungBehandeln(baueReq("/api/abrechnung/kunden", {
      methode: "POST",
      body: {
        kunde: {
          kundeId: "kd-b15-w21",
          mandantId: "m-b15-w21",
          unternehmensname: "Klinik W21 GmbH",
          rechnungsAnschrift: { strasse: "Weg 21", plz: "10115", ort: "Berlin", land: "DE" },
          rechnungsempfaenger: "w21@example.invalid",
        },
      },
    }), basisDeps());
    await abrechnungBehandeln(baueReq("/api/abrechnung/vertraege", {
      methode: "POST",
      body: {
        vertrag: {
          raum: "raum-b15-w21",
          mandantId: "m-b15-w21",
          kundenId: "kd-b15-w21",
          vertragsId: "vt-b15-w21",
          gueltigAb: "2026-11-01",
          tarifId: "pro",
          preisversion: AKTUELLE_PREISVERSION,
          standorte: 1,
          planer: 1,
          startStatus: "aktiv",
          vertraglicheGrundlage: NACHWEIS_OK,
        },
      },
    }), basisDeps());
    const rOk = await abrechnungBehandeln(baueReq("/api/abrechnung/ausnahmen", {
      methode: "POST",
      body: {
        aktion: "wiederholen",
        id: ausnLauf.eintrag.id,
        modus: "test",
        sofort: true,
        rechnungVorlage: rechnungVorlage(),
      },
    }), basisDeps());
    expect(rOk.status).toBe(200);
    const jOk = await rOk.json();
    expect(jOk.daten.ok).toBe(true);
    expect(jOk.daten.eintrag.status).toBe("erledigt");
  });

  it("4 & 5. W-R07/W-R08 + W-R13: bewahrt Steuer-/Positions-/Siegelfelder und verbucht idempotente Testzahlungen", async () => {
    // Kein neuer /api/*-Pfad hinzugefügt
    expect(ABRECHNUNG_PFADE).toHaveLength(12);

    const rRe = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: {
        ...rechnungVorlage(),
        modus: "test",
        mandantId: "m-b15-z",
        vertragId: "vt-b15-z",
        abrechnungsMonat: "2026-12",
      },
    }), basisDeps());
    expect(rRe.status).toBe(201);
    const jRe = await rRe.json();
    const nr = jRe.daten.rechnung.nummer;

    // Projektion in ABRECHNUNG_ZUSTAND_KEY enthält alle Felder (verlustfrei nach zustandErstellen)
    const rawZustand = await store.get("abrechnung:buchhaltung:zustand", { type: "json" });
    const reEintrag = rawZustand.rechnungen.find((r) => r.id === nr);
    expect(reEintrag).toBeDefined();
    expect(reEintrag.mwstCent).toBe(1900);
    expect(reEintrag.ustSatzProzent).toBe(19);
    expect(Array.isArray(reEintrag.positionen)).toBe(true);
    expect(reEintrag.positionen).toHaveLength(1);
    expect(reEintrag.siegel).toMatch(/^[a-f0-9]{64}$/);
    const klon = zustandErstellen(rawZustand).rechnungen.find((r) => r.id === nr);
    expect(klon.mwstCent).toBe(1900);
    expect(klon.ustSatzProzent).toBe(19);
    expect(klon.siegel).toBe(reEintrag.siegel);

    // W-R13: Strikte Allowlist fuer modus & quelle + Schutz vor Nicht-Testrechnungen
    for (const badModus of ["produktiv", "live", "prod", "echt", "vorschau"]) {
      const rLive = await abrechnungBehandeln(baueReq("/api/abrechnung/korrekturen", {
        methode: "POST",
        body: { aktion: "zahlung", modus: badModus, rechnungId: nr, betragCent: 11900, referenz: "REF-1" },
      }), basisDeps());
      expect(rLive.status, badModus).toBe(403);
      expect((await rLive.json()).code, badModus).toBe("LIVE_GESPERRT");
    }
    for (const badQuelle of ["auto", "bank", "sepa"]) {
      const rQuelle = await abrechnungBehandeln(baueReq("/api/abrechnung/korrekturen", {
        methode: "POST",
        body: { aktion: "zahlung", modus: "test", quelle: badQuelle, rechnungId: nr, betragCent: 11900, referenz: "REF-Q" },
      }), basisDeps());
      expect(rQuelle.status, badQuelle).toBe(403);
      expect((await rQuelle.json()).code, badQuelle).toBe("LIVE_GESPERRT");
    }
    const rMissing = await abrechnungBehandeln(baueReq("/api/abrechnung/korrekturen", {
      methode: "POST",
      body: { aktion: "zahlung", modus: "test", rechnungId: "RE-GIBTS-NICHT", betragCent: 1000, referenz: "REF-404" },
    }), basisDeps());
    expect(rMissing.status).toBe(404);
    expect((await rMissing.json()).code).toBe("NICHT_GEFUNDEN");

    const zMitNichtTest = {
      ...rawZustand,
      rechnungen: [
        ...rawZustand.rechnungen,
        {
          id: "RE-B15-PROD-BLOCK",
          rechnungsNummer: "RE-B15-PROD-BLOCK",
          mandantId: "m-b15-z",
          ausgestelltAm: "2026-12-28",
          nettoCent: 10000,
          bruttoCent: 11900,
          waehrung: "EUR",
          istEntwurf: false,
          istTestrechnung: false,
        },
      ],
    };
    await store.setJSON("abrechnung:buchhaltung:zustand", zMitNichtTest);
    const rNonTest = await abrechnungBehandeln(baueReq("/api/abrechnung/korrekturen", {
      methode: "POST",
      body: { aktion: "zahlung", modus: "test", rechnungId: "RE-B15-PROD-BLOCK", betragCent: 11900, referenz: "REF-PROD" },
    }), basisDeps());
    expect(rNonTest.status).toBe(403);
    expect((await rNonTest.json()).code).toBe("LIVE_GESPERRT");

    // Manuelle Testzahlung verbuchen + persistiertes istTestbuchung + Idempotenzschutz
    const rPay1 = await abrechnungBehandeln(baueReq("/api/abrechnung/korrekturen", {
      methode: "POST",
      body: {
        aktion: "zahlung",
        modus: "test",
        rechnungId: nr,
        betragCent: 11900,
        referenz: "TEST-REF-B15",
        ereignisId: "ev-b15-pay-1",
      },
    }), basisDeps());
    expect(rPay1.status).toBe(201);
    const jPay1 = await rPay1.json();
    expect(jPay1.daten.saldo.status).toBe("bezahlt");
    expect(jPay1.daten.istTestbuchung).toBe(true);
    expect(jPay1.daten.buchung.istTestbuchung).toBe(true);
    const zNachPay = await store.get("abrechnung:buchhaltung:zustand", { type: "json" });
    const buchungPersist = zNachPay.buchungen.find((b) => b.ereignisId === "ev-b15-pay-1");
    expect(buchungPersist?.istTestbuchung).toBe(true);

    const rPayDup = await abrechnungBehandeln(baueReq("/api/abrechnung/korrekturen", {
      methode: "POST",
      body: {
        aktion: "zahlung",
        modus: "test",
        rechnungId: nr,
        betragCent: 11900,
        referenz: "TEST-REF-B15",
        ereignisId: "ev-b15-pay-1",
      },
    }), basisDeps());
    expect(rPayDup.status).toBe(409);
    expect((await rPayDup.json()).code).toBe("DUPLIKAT_EREIGNIS");
  });

  it("6. W-R03: vertragFn weist unbekannte kundenId mit 422 KUNDE_UNBEKANNT ab", async () => {
    const r = await abrechnungBehandeln(baueReq("/api/abrechnung/vertraege", {
      methode: "POST",
      body: {
        vertrag: {
          raum: "raum-b15",
          mandantId: "m-b15-unbekannt",
          kundenId: "kd-gibt-es-nicht",
          vertragsId: "vt-b15-bad",
          gueltigAb: "2026-12-01",
          tarifId: "pro",
          preisversion: AKTUELLE_PREISVERSION,
          standorte: 1,
          planer: 1,
          vertraglicheGrundlage: NACHWEIS_OK,
        },
      },
    }), basisDeps());
    expect(r.status).toBe(422);
    expect((await r.json()).code).toBe("KUNDE_UNBEKANNT");
  });

  it("7. W-R19: angebotFn uebernehmen rollt beide Keys atomar zurück wenn Verträge-Write fehlschlägt", async () => {
    const ang = angebotAnlegen({
      angebotId: "ang-b15-atomic",
      raum: "raum-b15",
      mandantId: "m-b15-atomic",
      erstelltAm: "2026-12-20",
      gueltigBis: "2027-01-31",
      durch: "vertrieb-1",
      tarifId: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 1,
      positionen: [{ id: "pos-1", art: "grundtarif", bezeichnung: "Pro Grundtarif", menge: 1, einzelpreisCent: 19900, intervall: "monatlich" }],
    });
    expect(ang.ok).toBe(true);
    const gesendet = angebotStatusWechseln(ang.angebot, { nach: "gesendet", am: "2026-12-21", durch: "betreiber" });
    const bestaetigt = angebotStatusWechseln(gesendet.angebot, {
      nach: "bestaetigt",
      am: "2026-12-22",
      durch: "kunde",
      bestaetigungNachweis: NACHWEIS_OK,
    });
    expect(bestaetigt.ok).toBe(true);

    const datenMap = new Map([["abrechnung:angebote:zustand", [bestaetigt.angebot]]]);
    const fehlerStore = {
      async get(key) {
        return datenMap.has(key) ? structuredClone(datenMap.get(key)) : null;
      },
      async setJSON(key, val) {
        if (key === "abrechnung:vertraege:zustand") throw new Error("DISK_FULL");
        datenMap.set(key, structuredClone(val));
      },
      async delete(key) {
        datenMap.delete(key);
      },
    };

    const rFail = await abrechnungBehandeln(baueReq("/api/abrechnung/angebote", {
      methode: "POST",
      body: {
        aktion: "uebernehmen",
        angebotId: "ang-b15-atomic",
        vertragStartDatum: "2026-12-28",
        stichtag: "2026-12-28",
        bestaetigungNachweis: NACHWEIS_OK,
      },
    }), basisDeps({ store: fehlerStore }));
    expect(rFail.status).toBe(503);
    expect((await rFail.json()).code).toBe("ANGEBOT_UEBERNAHME_SPEICHERFEHLER");
    // Angebot muss auf den ursprünglichen Zustand zurückgerollt worden sein
    expect(datenMap.get("abrechnung:angebote:zustand")[0].status).toBe("bestaetigt");
    expect(datenMap.has("abrechnung:vertraege:zustand")).toBe(false);
  });

  it("8. W-R20: exportFn erzwingt DOWNLOAD_MAX_BYTES mit 413 ZU_GROSS", async () => {
    const grossText = "A".repeat(DOWNLOAD_MAX_BYTES + 10);
    const r = await abrechnungBehandeln(baueReq("/api/abrechnung/export?art=offene_posten&format=csv"), basisDeps({
      store: {
        async get(key) {
          if (key === "abrechnung:buchhaltung:zustand") {
            return {
              version: 1,
              rechnungen: [{
                id: "re-gross",
                mandantId: "m-gross",
                rechnungsNummer: grossText,
                ausgestelltAm: "2026-12-01",
                faelligAm: "2026-12-15",
                nettoCent: 100,
                bruttoCent: 100,
                waehrung: "EUR",
              }],
              korrekturBelege: [],
              buchungen: [],
              mahnverlauf: [],
              ereignisIds: [],
              audit: [],
            };
          }
          return null;
        },
        async setJSON() {},
      },
    }));
    expect(r.status).toBe(413);
    expect((await r.json()).code).toBe("ZU_GROSS");
  });

  it("9. W-R11 UI + W-R12 UI + W-R13 UI: versandstatus ohne PII, Mandant-Filter, Archiv suchen & Testzahlung", async () => {
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    const rVs = await abrechnungBehandeln(baueReq("/api/abrechnung/dokumente?ansicht=versandstatus"), basisDeps());
    expect(rVs.status).toBe(200);
    const jVs = await rVs.json();
    expect(jVs.daten.status).toBeNull();
    expect(jVs.daten.voraussetzungen.liveSchalterOffen).toBe(false);
    expect(jVs.daten.voraussetzungen.erforderlicheUmgebungsvariablen).toBeDefined();
    expect(JSON.stringify(jVs)).not.toContain(SYNTH_SECRET);

    const html = renderToStaticMarkup(h(RechnungslaufArchivPanel, {
      demo: true,
      bereich: "archiv",
      initialDaten: {
        archiv: [],
        versand: jVs.daten,
      },
    }));
    expect(html).toContain("Mandant filtern");
    expect(html).toContain("Archiv suchen");
    expect(html).toContain("Versand gesperrt (AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN=false)");
    expect(html).toContain("RESEND_API_KEY");
    expect(html).toContain("CENTRIC_SMTP_HOST");
    expect(html).toContain("Zahlung erfassen (Test)");

    // Keine literalen Checkmarks / Kreuze
    const srcPanel = readFileSync(path.join(WURZEL, "src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx"), "utf8");
    expect(srcPanel).not.toMatch(/[✓✕]/);
  });

  it("10. W-R22: RECHTEMATRIX.md stimmt mit EXCEL_IMPORT_MAX_BYTES (1 MiB JSON / 740 KiB .xlsx roh) überein", () => {
    expect(EXCEL_IMPORT_MAX_BYTES).toBe(1024 * 1024);
    const matrix = readFileSync(path.join(WURZEL, "RECHTEMATRIX.md"), "utf8");
    const zeile = matrix.split("\n").find((z) => z.includes("/api/abrechnung/excel-import"));
    expect(zeile).toContain("1 MiB");
    expect(zeile).toContain("740 KiB");
  });

  it("11. W-B04: lebenszyklusPruefen akzeptiert kuendigung_zurueckgenommen mit gueltigAb <= vorher.gueltigBis und wahrt Hashkette", () => {
    const start = vertragsLebenszyklusAnlegen({
      raum: "raum-wb04",
      mandantId: "m-wb04",
      erstelltAm: "2026-12-01",
      gueltigAb: "2026-12-01",
      durch: "betreiber-1",
      tarifId: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 1,
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(start.ok).toBe(true);
    const gekuendigt = vertragsAenderungPlanen(start.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-06-30",
      durch: "betreiber-1",
      grund: "kuendigung",
    });
    expect(gekuendigt.ok).toBe(true);
    const zurueck = vertragsAenderungPlanen(gekuendigt.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2027-02-01",
      gueltigBis: null,
      durch: "betreiber-1",
      grund: "kuendigung_zurueckgenommen",
    });
    expect(zurueck.ok).toBe(true);
    expect(lebenszyklusPruefen(zurueck.lebenszyklus)).toEqual({ ok: true });

    // Manipulierte Hashkette wird weiterhin fail-closed abgewiesen
    const manipuliert = structuredClone(zurueck.lebenszyklus);
    manipuliert.versionen[2].vermerk = "manipuliert";
    const bad = lebenszyklusPruefen(manipuliert);
    expect(bad.ok).toBe(false);
    expect(bad.code).toBe("HASH_ABWEICHUNG");
  });

  it("12. P1-Regression (REV-926): vertragStandAm Stichtag, Raum-Schluessel ohne Cross-Room-Fallback", async () => {
    const kundenAlt = (await store.get("abrechnung:kunden:zustand", { type: "json" })) || [];
    const vertraegeAlt = (await store.get("abrechnung:vertraege:zustand", { type: "json" })) || [];

    const gekStart = vertragsLebenszyklusAnlegen({
      raum: "raum-iso-a",
      mandantId: "m-iso-shared",
      vertragsId: "vt-iso-a",
      erstelltAm: "2026-11-01",
      gueltigAb: "2026-11-01",
      durch: "betreiber-1",
      tarifId: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 1,
      startStatus: "aktiv",
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(gekStart.ok).toBe(true);
    const gekMitZukunft = vertragsAenderungPlanen(gekStart.lebenszyklus, {
      heute: "2026-12-01",
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-01-31",
      durch: "betreiber-1",
      grund: "kuendigung",
      geplanterStatus: "gekuendigt",
    });
    expect(gekMitZukunft.ok).toBe(true);

    const zukunftVertrag = vertragsLebenszyklusAnlegen({
      raum: "raum-iso-c",
      mandantId: "m-iso-future",
      vertragsId: "vt-iso-future",
      erstelltAm: "2026-12-01",
      gueltigAb: "2027-02-01",
      durch: "betreiber-1",
      tarifId: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 1,
      startStatus: "aktiv",
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(zukunftVertrag.ok).toBe(true);

    const bVertrag = vertragsLebenszyklusAnlegen({
      raum: "raum-iso-b",
      mandantId: "m-iso-shared",
      vertragsId: "vt-iso-b",
      erstelltAm: "2026-11-01",
      gueltigAb: "2026-11-01",
      durch: "betreiber-1",
      tarifId: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 1,
      startStatus: "aktiv",
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(bVertrag.ok).toBe(true);

    await store.setJSON("abrechnung:kunden:zustand", [
      ...kundenAlt,
      {
        raum: "raum-iso-a",
        kundeId: "kd-iso-a",
        mandantId: "m-iso-shared",
        unternehmensname: "Geheim Raum A GmbH",
      },
    ]);
    await store.setJSON("abrechnung:vertraege:zustand", [
      ...vertraegeAlt,
      gekMitZukunft.lebenszyklus,
      zukunftVertrag.lebenszyklus,
      bVertrag.lebenszyklus,
    ]);

    const rVorschauDez = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "vorschau", monat: "2026-12", abrechnungstag: 1 },
    }), basisDeps());
    expect(rVorschauDez.status).toBe(200);
    const jDez = await rVorschauDez.json();
    const dezKunden = jDez.daten.monate[0].eintraege;
    const eintragA = dezKunden.find((e) => e.raum === "raum-iso-a" && e.mandantId === "m-iso-shared");
    const eintragB = dezKunden.find((e) => e.raum === "raum-iso-b" && e.mandantId === "m-iso-shared");
    expect(eintragA).toBeDefined();
    expect(eintragB).toBeDefined();
    expect(dezKunden.find((e) => e.mandantId === "m-iso-future")).toBeUndefined();

    const rLaufDez = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", abrechnungstag: 1, rechnungVorlage: rechnungVorlage() },
    }), basisDeps());
    expect(rLaufDez.status).toBe(200);
    const jLaufDez = await rLaufDez.json();
    const reNrA = jLaufDez.daten.monate[0].eintraege.find((e) => e.raum === "raum-iso-a" && e.mandantId === "m-iso-shared")?.rechnungsNr;
    const reNrB = jLaufDez.daten.monate[0].eintraege.find((e) => e.raum === "raum-iso-b" && e.mandantId === "m-iso-shared")?.rechnungsNr;
    expect(reNrA).toBeTruthy();
    expect(reNrB).toBeTruthy();
    const reA = (await rechnungLesen(store, reNrA))?.rechnung;
    const reB = (await rechnungLesen(store, reNrB))?.rechnung;
    expect(reA?.vertragId).toBe("vt-iso-a");
    expect(reA?.mandant).toBe("Geheim Raum A GmbH");
    expect(reB?.vertragId).toBe("vt-iso-b");
    expect(reB?.mandant).not.toBe("Geheim Raum A GmbH");

    // In 2027-02 ist der in 2027-01 gekuendigte Vertrag nicht mehr aktiv; Future-Vertrag aber ab 2027-02 aktiv
    const rVorschauFeb = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "vorschau", monat: "2027-02", abrechnungstag: 1 },
    }), basisDeps());
    expect(rVorschauFeb.status).toBe(200);
    const jFeb = await rVorschauFeb.json();
    const febKunden = jFeb.daten.monate[0].eintraege;
    expect(febKunden.find((e) => e.raum === "raum-iso-a" && e.mandantId === "m-iso-shared")).toBeUndefined();
    expect(febKunden.find((e) => e.mandantId === "m-iso-future")).toBeDefined();

    // ausnahmeFn ohne Cross-Room-Fallback: Raum C hat keinen Vertrag fuer m-iso-shared -> kein vt-iso-a & kein Geheim Raum A GmbH
    const ausnOhneFallback = await ausnahmeEintragen(store, {
      art: "rechnungslauf",
      raum: "raum-iso-ohne-vertrag",
      mandantId: "m-iso-shared",
      monat: "2026-12",
      fehlerCode: "TMP_FEHLER",
      meldung: "Raum ohne Vertrag fuer Cross-Room-Pruefung",
    }, { jetzt: FEST_ISO });
    expect(ausnOhneFallback.ok).toBe(true);
    const rAusnC = await abrechnungBehandeln(baueReq("/api/abrechnung/ausnahmen", {
      methode: "POST",
      body: {
        aktion: "wiederholen",
        id: ausnOhneFallback.eintrag.id,
        modus: "test",
        sofort: true,
        rechnungVorlage: rechnungVorlage(),
      },
    }), basisDeps());
    expect(rAusnC.status).toBe(422);
    const jAusnC = await rAusnC.json();
    expect(jAusnC.ok).toBe(false);
    expect(jAusnC.code).toBe("WIEDERHOLUNG_FEHLGESCHLAGEN");
    const ausnDoc = await store.get("abrechnung:ausnahmen:zustand", { type: "json" });
    const ausnC = ausnDoc.eintraege.find((e) => e.id === ausnOhneFallback.eintrag.id);
    expect(ausnC?.status).not.toBe("erledigt");
    expect(ausnC?.fehlerCode).not.toBe("OK");
  });

  it("13. W-R19: angeboteLesenFn liefert umwandlungFreigegeben=false; angebotFn uebernehmen ist idempotent über bestehendeVertraege", async () => {
    const ang = angebotAnlegen({
      angebotId: "ang-wr19-idem",
      raum: "raum-wr19",
      mandantId: "m-wr19-idem",
      erstelltAm: "2026-12-20",
      gueltigBis: "2027-01-31",
      durch: "vertrieb-1",
      tarifId: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 1,
      positionen: [{ id: "pos-1", art: "grundtarif", bezeichnung: "Pro Grundtarif", menge: 1, einzelpreisCent: 19900, intervall: "monatlich" }],
    });
    expect(ang.ok).toBe(true);
    const gesendet = angebotStatusWechseln(ang.angebot, { nach: "gesendet", am: "2026-12-21", durch: "betreiber" });
    const bestaetigt = angebotStatusWechseln(gesendet.angebot, {
      nach: "bestaetigt",
      am: "2026-12-22",
      durch: "kunde",
      bestaetigungNachweis: NACHWEIS_OK,
    });
    expect(bestaetigt.ok).toBe(true);

    const datenMap = new Map([["abrechnung:angebote:zustand", [bestaetigt.angebot]]]);
    const idemStore = {
      async get(key) {
        return datenMap.has(key) ? structuredClone(datenMap.get(key)) : null;
      },
      async setJSON(key, val) {
        datenMap.set(key, structuredClone(val));
      },
      async delete(key) {
        datenMap.delete(key);
      },
    };

    const rList = await abrechnungBehandeln(baueReq("/api/abrechnung/angebote"), basisDeps({ store: idemStore }));
    expect(rList.status).toBe(200);
    const jList = await rList.json();
    expect(jList.daten.umwandlungFreigegeben).toBe(false);

    const body = {
      aktion: "uebernehmen",
      angebotId: "ang-wr19-idem",
      vertragStartDatum: "2026-12-28",
      stichtag: "2026-12-28",
      bestaetigungNachweis: NACHWEIS_OK,
    };
    const r1 = await abrechnungBehandeln(baueReq("/api/abrechnung/angebote", { methode: "POST", body }), basisDeps({ store: idemStore }));
    expect(r1.status).toBe(200);
    const j1 = await r1.json();
    expect(j1.ok).toBe(true);
    expect(datenMap.get("abrechnung:vertraege:zustand")).toHaveLength(1);

    const r2 = await abrechnungBehandeln(baueReq("/api/abrechnung/angebote", { methode: "POST", body }), basisDeps({ store: idemStore }));
    expect(r2.status).toBe(200);
    const j2 = await r2.json();
    expect(j2.daten.idempotent).toBe(true);
    expect(datenMap.get("abrechnung:vertraege:zustand")).toHaveLength(1);

    const rMismatch = await abrechnungBehandeln(baueReq("/api/abrechnung/angebote", {
      methode: "POST",
      body: { ...body, vertragStartDatum: "2027-01-15" },
    }), basisDeps({ store: idemStore }));
    expect(rMismatch.status).toBe(409);
    expect((await rMismatch.json()).code).toBe("ANGEBOT_BEREITS_UEBERNOMMEN");
  });

  it("14. W-R08: rechnungenLesenFn paginiert pruefeSiegel=1 mit offset/limit <= 50 und weist ungültige Parameter fail-closed (422) ab", async () => {
    const rechnungen = Array.from({ length: 55 }, (_, i) => ({
      id: `RE-2026-${String(9001 + i)}`,
      rechnungsNummer: `RE-2026-${String(9001 + i)}`,
      mandantId: "m-wr08",
      ausgestelltAm: "2026-12-01",
      faelligAm: "2026-12-15",
      nettoCent: 1000,
      bruttoCent: 1190,
      waehrung: "EUR",
    }));
    const sMap = new Map([["abrechnung:buchhaltung:zustand", {
      version: 1,
      rechnungen,
      korrekturBelege: [],
      buchungen: [],
      mahnverlauf: [],
      ereignisIds: [],
      audit: [],
    }]]);
    const pStore = {
      async get(key) {
        return sMap.has(key) ? structuredClone(sMap.get(key)) : null;
      },
      async setJSON(key, val) {
        sMap.set(key, structuredClone(val));
      },
      async setJSONWennNeu(key, val) {
        if (sMap.has(key)) return { modified: false };
        sMap.set(key, structuredClone(val));
        return { modified: true };
      },
      async delete(key) {
        sMap.delete(key);
      },
    };

    // Standard-GET bleibt unverändert schnell ("unprueft_liste")
    const rPlain = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen"), basisDeps({ store: pStore }));
    expect(rPlain.status).toBe(200);
    const jPlain = await rPlain.json();
    expect(jPlain.daten.siegelPruefung.status).toBe("unprueft_liste");
    expect(jPlain.daten.eintraege[0].siegelStatus).toBe("unprueft_liste");

    // Ungültige Parameter -> fail-closed 422
    for (const qs of ["?pruefeSiegel=1&limit=51", "?pruefeSiegel=1&limit=0", "?pruefeSiegel=1&offset=-1", "?pruefeSiegel=1&offset=abc", "?pruefeSiegel=1&siegelOffset=1&offset=2", "?pruefeSiegel=1&siegelLimit=10&limit=20"]) {
      const rBad = await abrechnungBehandeln(baueReq(`/api/abrechnung/rechnungen${qs}`), basisDeps({ store: pStore }));
      expect(rBad.status, qs).toBe(422);
    }

    // Seite 1 (0..50)
    const rP1 = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen?pruefeSiegel=1&offset=0&limit=50"), basisDeps({ store: pStore }));
    expect(rP1.status).toBe(200);
    const jP1 = await rP1.json();
    expect(jP1.daten.siegelPruefung.offset).toBe(0);
    expect(jP1.daten.siegelPruefung.limit).toBe(50);
    expect(jP1.daten.siegelPruefung.gesamt).toBe(55);
    expect(jP1.daten.siegelPruefung.anzahlGeprueft).toBe(50);
    expect(jP1.daten.siegelPruefung.geprueftBis).toBe(50);
    expect(jP1.daten.siegelPruefung.naechsterOffset).toBe(50);
    expect(jP1.daten.siegelPruefung.hatWeitere).toBe(true);
    expect(jP1.daten.siegelPruefung.nichtGeprueftLimit).toBe(5);
    expect(jP1.daten.siegelPruefung.vollstaendig).toBe(false);
    expect(jP1.daten.eintraege[49].siegelStatus).toBe("nicht_gefunden");
    expect(jP1.daten.eintraege[50].siegelStatus).toBe("nicht_geprueft_limit");

    // Seite 2 (50..55)
    const rP2 = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen?pruefeSiegel=1&siegelOffset=50&siegelLimit=50"), basisDeps({ store: pStore }));
    expect(rP2.status).toBe(200);
    const jP2 = await rP2.json();
    expect(jP2.daten.siegelPruefung.offset).toBe(50);
    expect(jP2.daten.siegelPruefung.anzahlGeprueft).toBe(5);
    expect(jP2.daten.siegelPruefung.geprueftBis).toBe(55);
    expect(jP2.daten.siegelPruefung.naechsterOffset).toBeNull();
    expect(jP2.daten.siegelPruefung.hatWeitere).toBe(false);
    expect(jP2.daten.siegelPruefung.vollstaendig).toBe(false);
    expect(jP2.daten.eintraege[0].siegelStatus).toBe("unprueft_liste");
    expect(jP2.daten.eintraege[54].siegelStatus).toBe("nicht_gefunden");
  });
});
