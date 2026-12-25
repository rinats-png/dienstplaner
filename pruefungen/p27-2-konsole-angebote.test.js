/* ==========================================================================
   P27-2 — Betreiberkonsole „Kaufmännisch“ (13 Bereiche), 7-Zustände-Workflow,
   Auswirkungsvorschau + 2FA, Angebotskonfigurator (§ 28), Crystal-PDF,
   Vertragsübernahme, Wachstumsschutz-UI Kunde & Betreiber, WP-I35 Mount,
   betr-detail / betr-grosskunden-uebersicht / testablauf Fixes.

   Ausschließlich synthetische Test-Fixtures — KEINE realen internen
   Individual-Staffeln!
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync, mkdtempSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  PREISVERSION_1219,
  PREISVERSION_2027,
  overrideImZeitraum,
  overrideRabattImZeitraum,
  preisCacheAktualisieren,
  preisCacheInvalidieren,
  preisRechnen,
  preisversion,
  preisversionBekannt,
} from "../server/lib/preise.mjs";
import { NAV_BETREIBER } from "../src/app/navigation.js";
import { KAUFMAENNISCH_BEREICHE, KaufmaennischKonsole } from "../src/komponenten/kaufmaennisch-konsole.jsx";
import { KaufmaennischAngebote } from "../src/komponenten/kaufmaennisch-angebote.jsx";
import { TarifwechselKarte } from "../src/komponenten/tarifwechsel-karte.jsx";
import { Testablauf } from "../src/ansichten/testablauf.jsx";
import { angebotPDF, pdfText } from "../server/lib/angebot-pdf.mjs";
import {
  PREISVERWALTUNG_VERSIONEN_KEY,
  PREISVERWALTUNG_HISTORIE_KEY,
  kundenOverrideSpeichern,
  kundenOverrideValidieren,
  preisverwaltungEntwuerfeLesen,
  preisverwaltungHistoriePruefen,
  preisverwaltungVertragKey,
} from "../server/lib/preisverwaltung.mjs";
import { getStore } from "../server/lib/ablage.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import { individualStaffelnLaden } from "../server/lib/individual-staffeln.mjs";
import {
  angebotRechnen,
  angebotHtmlRendern,
  grosskundenBehandeln as grosskundenHandler,
  pilotOverrideGueltigBis,
} from "../server/funktionen/grosskunden.mjs";
import { preisverwaltungBehandeln } from "../server/funktionen/preisverwaltung.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";

const memStore = () => {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async getMetadata() { return null; },
    async getWithMetadata(k) { return m.has(k) ? { data: structuredClone(m.get(k)), etag: "1", metadata: {} } : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) { m.delete(k); },
  };
};

const reqJson = (pfad, { methode = "GET", rumpf, headers = {} } = {}) => new Request(`http://${WIRT}${pfad}`, {
  method: methode,
  headers: {
    host: WIRT,
    origin: `http://${WIRT}`,
    ...(rumpf !== undefined ? { "content-type": "application/json" } : {}),
    ...headers,
  },
  ...(rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}),
});

const FEST_JETZT = Date.parse("2026-12-21T12:00:00Z");

const BETREIBER_FRISCH = {
  rolle: "betreiber",
  bestand: "haupt",
  konto: "p272-betreiber",
  name: "Betreiber P27-2",
  zweifaktor: true,
  seit: FEST_JETZT,
};
const BETREIBER_ALT = { ...BETREIBER_FRISCH, seit: FEST_JETZT - 30 * 60 * 1000 };
const BETREIBER_OHNE_2FA = { ...BETREIBER_FRISCH, zweifaktor: false };
const LEITUNG_A = {
  rolle: "leitung",
  bestand: "haupt",
  mandantId: "m-a",
  konto: "p272-leitung-a",
  name: "Leitung A",
  zweifaktor: true,
  seit: FEST_JETZT,
};
const MITARBEITER_A = {
  rolle: "mitarbeiter",
  bestand: "haupt",
  mandantId: "m-a",
  konto: "p272-ma-a",
  name: "MA A",
  seit: FEST_JETZT,
};

let datenDir;
let betreiberToken;
let betreiberOhne2faToken;
let leitungToken;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FEST_JETZT);
  datenDir = mkdtempSync(path.join(tmpdir(), "centric-p27-2-"));
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-p27-2-test-01234567890123456789";

  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  const { getStore } = await import("../server/lib/ablage.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  const { VERSION } = await import("../src/migration.js");

  const s = getStore({ name: "centric", consistency: "strong" });
  await B.bestandSchreiben(s, "haupt", {
    version: VERSION,
    mandanten: [
      {
        id: "m-a",
        name: "Synthetik Pflege GmbH",
        tarif: "basis",
        preisversion: PREISVERSION_1219,
        standorte: [{ id: "st-1", name: "Standort Nord", personen: 45 }],
        personen: Array.from({ length: 45 }, (_, i) => ({
          id: `p-${i}`,
          status: "aktiv",
          eintritt: "2025-01-01",
          rolle: i === 0 ? "leitung" : "mitarbeiter",
        })),
      },
      {
        id: "m-b",
        name: "Synthetik Logistik AG",
        tarif: "corporate",
        preisversion: PREISVERSION_2027,
        standorte: [{ id: "st-1", name: "Zentrale", personen: 520 }],
        personen: Array.from({ length: 520 }, (_, i) => ({
          id: `pb-${i}`,
          status: "aktiv",
          eintritt: "2025-01-01",
          rolle: "mitarbeiter",
        })),
      },
    ],
  }, { durch: "P27-2 Test" });

  betreiberToken = (await sitzungAnlegen({ ...BETREIBER_FRISCH }, 24 * 3600 * 1000)).token;
  betreiberOhne2faToken = (await sitzungAnlegen({ ...BETREIBER_OHNE_2FA }, 24 * 3600 * 1000)).token;
  leitungToken = (await sitzungAnlegen({ ...LEITUNG_A, person: "p-0", betrieb: 0 }, 24 * 3600 * 1000)).token;
});

afterAll(() => {
  vi.useRealTimers();
  if (datenDir) rmSync(datenDir, { recursive: true, force: true });
});

describe("P27-2 Architektur- & Sicherheits-Invarianten", () => {
  it("AKTUELLE_PREISVERSION ist 2026-12-24 (BE-02); NAV_BETREIBER bleibt exakt 19; alle 13 §-24-Bereiche vorhanden", () => {
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-24");
    expect(PREISVERSION_2027).toBe("2026-12-21");
    expect(NAV_BETREIBER).toHaveLength(19);
    expect(KAUFMAENNISCH_BEREICHE).toHaveLength(13);
    expect(KAUFMAENNISCH_BEREICHE.map((b) => b.id)).toEqual([
      "tarife", "branchenpakete", "intelligence", "zusatzleistungen", "dienstleistungen",
      "supportpakete", "rabatte", "vertraege", "wachstumsschutz", "preisversionen",
      "angebote", "kalkulation", "historie",
    ]);
  });

  it("0 Alt-Petrol & 0 Farbliterale in neuen CSS/JSX-Dateien; 0 reale interne Individual-Staffeln", () => {
    const dateien = [
      "src/crystal15/kaufmaennisch.css",
      "src/komponenten/kaufmaennisch-konsole.jsx",
      "src/komponenten/kaufmaennisch-angebote.jsx",
      "server/funktionen/preisverwaltung.mjs",
      "server/lib/angebot-pdf.mjs",
    ];
    for (const rel of dateien) {
      const text = readFileSync(path.join(WURZEL, rel), "utf8");
      expect(text, `${rel}: kein Alt-Petrol`).not.toMatch(/#017070|#0b6b6b|#0d9488/i);
      if (rel.startsWith("src/")) {
        expect(text, `${rel}: keine Hex-Farbliterale`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(text, `${rel}: kein individual-staffeln Import`).not.toMatch(/individual-staffeln\.mjs/);
      }
      /* Vertrauliche Individual-Staffeln duerfen nie fest verdrahtet sein */
      expect(text, `${rel}: keine fest verdrahtete Staffel-Konstante`).not.toMatch(/bisMitarbeiter\s*:\s*\d+/);
    }
  });

  it("individual-staffeln.mjs: O_NONBLOCK aktiv & fail-closed default []", async () => {
    const src = readFileSync(path.join(WURZEL, "server/lib/individual-staffeln.mjs"), "utf8");
    expect(src).toContain("O_NONBLOCK");
    const tmp = mkdtempSync(path.join(tmpdir(), "p272-fifo-"));
    const pfad = path.join(tmp, "staffeln.json");
    writeFileSync(pfad, JSON.stringify([{ bisMitarbeiter: 600, monatsNettoEuro: 1500 }]));
    chmodSync(pfad, 0o600);
    const r = await individualStaffelnLaden({ store: null, env: { CENTRIC_INDIVIDUAL_STAFFELN_DATEI: pfad }, sitzung: BETREIBER_FRISCH });
    rmSync(tmp, { recursive: true, force: true });
    expect(r.ok).toBe(true);
    expect(r.staffeln).toHaveLength(1);
    const leer = await individualStaffelnLaden({ store: null, env: {}, sitzung: BETREIBER_FRISCH });
    expect(leer.quelle).toBe("fallback");
    expect(leer.staffeln).toEqual([]);
  });

  it("preisverwaltung.mjs: korrupte nicht-Array historie wirft fail-closed", async () => {
    const st = memStore();
    await st.setJSON("preisverwaltung:vertraege:haupt:m-a", { format: 1, raum: "haupt", mandantId: "m-a", aktuell: null, historie: "kaputt" });
    await expect(kundenOverrideSpeichern(st, {
      raum: "haupt",
      mandantId: "m-a",
      override: { festpreis: 100, begruendung: "Test" },
      sitzung: BETREIBER_FRISCH,
      faktorPruefFn: async () => ({ aktiv: true }),
    })).rejects.toThrow(/beschädigt/);
  });

  it("P27-4: kundenOverrideSpeichern prüft globale Audit-Kette vorab & rollt key sicher zurück (inkl. Doppel-Fehler)", async () => {
    const key = preisverwaltungVertragKey("haupt", "m-atom");
    /* Fall 1a: Korrupter Hash in globaler Historie (key fehlt) */
    const stKorrupt = memStore();
    await stKorrupt.setJSON(PREISVERWALTUNG_HISTORIE_KEY, [{ nr: 1, hash: "falsch", vorher: "0".repeat(64) }]);
    await expect(kundenOverrideSpeichern(stKorrupt, {
      raum: "haupt",
      mandantId: "m-atom",
      override: { festpreis: 120, begruendung: "Darf nicht schreiben" },
      sitzung: BETREIBER_FRISCH,
      faktorPruefFn: async () => ({ aktiv: true }),
    })).rejects.toThrow(/Audit-Kette/);
    expect(await stKorrupt.get(key)).toBeNull();

    /* Fall 1b: Nicht-Array globale Historie (fehlerIndex === -1) lässt bestehenden key unverändert */
    const stNichtArray = memStore();
    const okVor = await kundenOverrideSpeichern(stNichtArray, {
      raum: "haupt",
      mandantId: "m-atom",
      override: { festpreis: 180, begruendung: "Bestand" },
      sitzung: BETREIBER_FRISCH,
      faktorPruefFn: async () => ({ aktiv: true }),
    });
    expect(okVor.ok).toBe(true);
    const bestandSnapshot = await stNichtArray.get(key);
    await stNichtArray.setJSON(PREISVERWALTUNG_HISTORIE_KEY, "kaputt");
    await expect(kundenOverrideSpeichern(stNichtArray, {
      raum: "haupt",
      mandantId: "m-atom",
      override: { festpreis: 220, begruendung: "Darf Bestand nicht ändern" },
      sitzung: BETREIBER_FRISCH,
      faktorPruefFn: async () => ({ aktiv: true }),
    })).rejects.toThrow(/Audit-Kette/);
    expect(await stNichtArray.get(key)).toEqual(bestandSnapshot);

    /* Fall 2a: Neuer Vertrag (key fehlte vorher) wird bei Schreibfehler auf globaler Historie per delete() entfernt */
    const basisNeu = memStore();
    const neuCalls = [];
    const failingNeu = {
      ...basisNeu,
      async setJSON(k, v) {
        neuCalls.push(`set:${k}`);
        if (k === PREISVERWALTUNG_HISTORIE_KEY) throw new Error("Disk full simulation");
        return basisNeu.setJSON(k, v);
      },
      async delete(k) {
        neuCalls.push(`del:${k}`);
        return basisNeu.delete(k);
      },
    };
    await expect(kundenOverrideSpeichern(failingNeu, {
      raum: "haupt",
      mandantId: "m-atom",
      override: { festpreis: 150, begruendung: "Rollback neu" },
      sitzung: BETREIBER_FRISCH,
      faktorPruefFn: async () => ({ aktiv: true }),
    })).rejects.toThrow(/Disk full simulation/);
    expect(neuCalls).toEqual([`set:${key}`, `set:${PREISVERWALTUNG_HISTORIE_KEY}`, `del:${key}`]);
    expect(await basisNeu.get(key)).toBeNull();

    /* Fall 2b: Bestehender Vertrag wird bei Schreibfehler auf globaler Historie exakt wiederhergestellt */
    const basisAlt = memStore();
    const okErst = await kundenOverrideSpeichern(basisAlt, {
      raum: "haupt",
      mandantId: "m-atom",
      override: { festpreis: 200, begruendung: "Ausgangsstand" },
      sitzung: BETREIBER_FRISCH,
      faktorPruefFn: async () => ({ aktiv: true }),
    });
    expect(okErst.ok).toBe(true);
    const snapshotAlt = await basisAlt.get(key);
    const altCalls = [];
    const failingAlt = {
      ...basisAlt,
      async setJSON(k, v) {
        altCalls.push(`set:${k}`);
        if (k === PREISVERWALTUNG_HISTORIE_KEY) throw new Error("Audit write failed");
        return basisAlt.setJSON(k, v);
      },
    };
    await expect(kundenOverrideSpeichern(failingAlt, {
      raum: "haupt",
      mandantId: "m-atom",
      override: { festpreis: 999, begruendung: "Muss zurückgerollt werden" },
      sitzung: BETREIBER_FRISCH,
      faktorPruefFn: async () => ({ aktiv: true }),
    })).rejects.toThrow(/Audit write failed/);
    expect(altCalls).toEqual([`set:${key}`, `set:${PREISVERWALTUNG_HISTORIE_KEY}`, `set:${key}`]);
    expect(await basisAlt.get(key)).toEqual(snapshotAlt);

    /* Fall 2c: Wenn Rollback selbst fehlschlägt, bleiben beide Fehler im AggregateError erhalten */
    const basisDoppel = memStore();
    const failingDoppel = {
      ...basisDoppel,
      async setJSON(k, v) {
        if (k === PREISVERWALTUNG_HISTORIE_KEY) throw new Error("ENOSPC audit");
        return basisDoppel.setJSON(k, v);
      },
      async delete() {
        throw new Error("EROFS rollback");
      },
    };
    let caught = null;
    try {
      await kundenOverrideSpeichern(failingDoppel, {
        raum: "haupt",
        mandantId: "m-atom",
        override: { festpreis: 333, begruendung: "Doppel-Fehler" },
        sitzung: BETREIBER_FRISCH,
        faktorPruefFn: async () => ({ aktiv: true }),
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(AggregateError);
    expect(caught.message).toMatch(/ENOSPC audit/);
    expect(caught.message).toMatch(/EROFS rollback/);
    expect(caught.errors).toHaveLength(2);
  });

  it("P27-4: preisverwaltungEntwuerfeLesen nutzt Allowlist ohne archiviert; /uebersicht behält archiviert in versionen", async () => {
    const st = memStore();
    await st.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, {
      v1: { id: "v1", status: "entwurf" },
      v2: { id: "v2", status: "in_pruefung" },
      v3: { id: "v3", status: "freigegeben" },
      v4: { id: "v4", status: "geplant" },
      v5: { id: "v5", status: "aktiv" },
      v6: { id: "v6", status: "abgeloest" },
      v7: { id: "v7", status: "archiviert" },
      v8: { id: "v8", status: "unbekannt" },
    });
    const res = await preisverwaltungEntwuerfeLesen(st, { sitzung: BETREIBER_FRISCH });
    expect(res.ok).toBe(true);
    expect(res.entwuerfe.map((v) => v.id).sort()).toEqual(["v1", "v2", "v3", "v4"]);

    const uebRes = await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/uebersicht"), {
      store: st, sitzungLesenFn: async () => ({ sitzung: BETREIBER_FRISCH }),
    });
    expect(uebRes.status).toBe(200);
    const ueb = await uebRes.json();
    expect(ueb.entwuerfe.map((v) => v.id).sort()).toEqual(["v1", "v2", "v3", "v4"]);
    expect(ueb.versionen.map((v) => v.id)).toContain("v7");
  });
});

describe("P27-2 API: 7-Zustände-Workflow, Auswirkungsvorschau, Overrides, Wachstumsschutz & 2FA", () => {
  it("erfordert Authentifizierung (401) und weist Nicht-Betreiber (403) fail-closed ab", async () => {
    const st = memStore();
    expect((await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/uebersicht"), {
      store: st, sitzungLesenFn: async () => ({ sitzung: null }),
    })).status).toBe(401);
    expect((await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/uebersicht"), {
      store: st, sitzungLesenFn: async () => ({ sitzung: LEITUNG_A }),
    })).status).toBe(403);
    expect((await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/staffeln"), {
      store: st, sitzungLesenFn: async () => ({ sitzung: LEITUNG_A }),
    })).status).toBe(403);
    expect((await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/versionen", {
      methode: "POST", rumpf: { id: "v-x", gueltigAb: "2027-03-01", aenderungsgrund: "Test" },
    }), {
      store: st, sitzungLesenFn: async () => ({ sitzung: BETREIBER_ALT }),
    })).status).toBe(401);
  });

  it("durchläuft Entwurf -> In Prüfung -> Freigegeben -> Auswirkung -> Geplant/Aktiv (2FA) -> Abgelöst", async () => {
    const st = memStore();
    const call = (pfad, opts, sitzung = BETREIBER_FRISCH, faktorOk = true) =>
      preisverwaltungBehandeln(reqJson(pfad, opts), {
        store: st,
        heute: "2026-12-21",
        jetzt: "2026-12-21T10:00:00.000Z",
        sitzungLesenFn: async () => ({ sitzung }),
        betreiberFaktorFrischFn: async () => (faktorOk ? { aktiv: true } : { antwort: new Response(JSON.stringify({ fehler: "2FA fehlt" }), { status: 403 }) }),
      });

    const ov = await call("/api/preisverwaltung/uebersicht");
    expect(ov.status).toBe(200);
    const ovJson = await ov.json();
    expect(ovJson.buchungAktiv).toBe(false);
    expect(ovJson.zustaende).toHaveLength(7);
    expect(ovJson.rechtssperren.prioritySupportAktiv).toBe(false);
    expect(ovJson.rechtssperren.externeKiBudget).toBeNull();

    const entw = await call("/api/preisverwaltung/versionen", {
      methode: "POST",
      rumpf: { id: "v-p27-2-test", gueltigAb: "2027-02-01", aenderungsgrund: "Jahresplanung 2027", basisVersion: PREISVERSION_2027 },
    });
    expect(entw.status).toBe(201);

    /* Direkt auf aktiv über /status ist verboten */
    const block = await call("/api/preisverwaltung/versionen/status", {
      methode: "POST",
      rumpf: { versionId: "v-p27-2-test", zielStatus: "aktiv" },
    });
    expect(block.status).toBe(422);

    expect((await call("/api/preisverwaltung/versionen/status", {
      methode: "POST", rumpf: { versionId: "v-p27-2-test", zielStatus: "in_pruefung" },
    })).status).toBe(200);
    expect((await call("/api/preisverwaltung/versionen/status", {
      methode: "POST", rumpf: { versionId: "v-p27-2-test", zielStatus: "freigegeben" },
    })).status).toBe(200);

    const ausw = await call("/api/preisverwaltung/versionen/auswirkung", {
      methode: "POST", rumpf: { versionId: "v-p27-2-test" },
    });
    expect(ausw.status).toBe(200);
    expect((await ausw.json()).auswirkung.hinweis).toContain("Keine automatische Änderung");

    /* Veröffentlichung ohne 2FA -> 403 */
    const pubFail = await call("/api/preisverwaltung/versionen/veroeffentlichen", {
      methode: "POST", rumpf: { versionId: "v-p27-2-test", zweifaktor: "000000" },
    }, BETREIBER_FRISCH, false);
    expect(pubFail.status).toBe(403);

    /* Zukunft -> geplant */
    const pubPlan = await call("/api/preisverwaltung/versionen/veroeffentlichen", {
      methode: "POST", rumpf: { versionId: "v-p27-2-test", gueltigAb: "2027-02-01", zweifaktor: "123456" },
    });
    expect(pubPlan.status).toBe(200);
    expect((await pubPlan.json()).status).toBe("geplant");

    /* Am Gültigkeitstag -> aktiv + öffentlicher Snapshot ohne interne Staffeln */
    const pubAktiv = await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/versionen/veroeffentlichen", {
      methode: "POST", rumpf: { versionId: "v-p27-2-test", zweifaktor: "654321" },
    }), {
      store: st,
      heute: "2027-02-01",
      jetzt: "2027-02-01T08:00:00.000Z",
      sitzungLesenFn: async () => ({ sitzung: BETREIBER_FRISCH }),
      betreiberFaktorFrischFn: async () => ({ aktiv: true }),
    });
    expect(pubAktiv.status).toBe(200);
    const pubJson = await pubAktiv.json();
    expect(pubJson.status).toBe("aktiv");
    expect(pubJson.snapshot.buchungAktiv).toBe(false);
    expect(pubJson.snapshot.individual.aufAnfrage).toBe(true);
    expect(await st.get(PREISVERWALTUNG_VERSIONEN_KEY)).toBeTruthy();
  });

  it("Overrides (§ 25) & Wachstumsschutz-Overrides (§ 11) respektieren Mandantentrennung & 2FA", async () => {
    const st = getStore({ name: "centric", consistency: "strong" });
    const call = (pfad, opts, sitzung = BETREIBER_FRISCH) =>
      preisverwaltungBehandeln(reqJson(pfad, opts), {
        store: st,
        heute: "2026-12-21",
        sitzungLesenFn: async () => ({ sitzung }),
        betreiberFaktorFrischFn: async () => ({ aktiv: true }),
      });

    /* Override speichern & Mandant A darf eigenen lesen, Mandant B / MA nicht */
    const saved = await call("/api/preisverwaltung/overrides", {
      methode: "POST",
      rumpf: { raum: "haupt", mandantId: "m-a", override: { festpreis: 79, begruendung: "Synthetischer Sondervertrag" }, zweifaktor: "111222" },
    });
    expect(saved.status).toBe(200);

    const eigen = await call("/api/preisverwaltung/overrides?raum=haupt&mandantId=m-a", {}, { ...LEITUNG_A, person: "p-0", betrieb: 0 });
    expect(eigen.status).toBe(200);
    expect((await eigen.json()).vertrag.aktuell.festpreis).toBe(79);

    const fremd = await call("/api/preisverwaltung/overrides?raum=haupt&mandantId=m-b", {}, { ...LEITUNG_A, person: "p-0", betrieb: 0 });
    expect(fremd.status).toBe(403);
    const ma = await call("/api/preisverwaltung/overrides?raum=haupt&mandantId=m-a", {}, { ...MITARBEITER_A, person: "p-1", betrieb: 0 });
    expect(ma.status).toBe(403);

    /* Wachstumsschutz-Override */
    const wsOv = await call("/api/preisverwaltung/wachstumsschutz/override", {
      methode: "POST",
      rumpf: { raum: "haupt", mandantId: "m-a", override: { tage: 90, toleranzProzent: 15 }, begruendung: "Sonderkulanz", zweifaktor: "333444" },
    });
    expect(wsOv.status).toBe(200);
    expect((await wsOv.json()).override.tage).toBe(90);
  });
});

describe("P27-2 Angebotskonfigurator (§ 28), Crystal-PDF & Vertragsübernahme", () => {
  it("angebotRechnen unterstützt §-28-Felder, erfindet keine Kosten, Priority-Gate geschlossen & interneNotiz nicht im PDF/HTML", () => {
    const erg = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "corporate",
      ansprechpartner: "Erika Beispiel",
      aktiveMitarbeiter: 420,
      planer: 8,
      betriebsleiter: 1,
      standortPersonen: [210, 210],
      pakete: ["rettungsdienst", "krankentransport"],
      addons: ["branding"],
      support: "priority",
      einrichtung: "corporateAb",
      services: [{ id: "beratung_stunde", menge: 2 }],
      intelligence: "assist",
      rabattArt: "jahr",
      freimonate: 1,
      vertragsdauerMonate: 24,
      kuendigungsfrist: "3 Monate",
    });
    expect(erg.ok).toBe(true);
    expect(erg.berechnung.buchungAktiv).toBe(false);
    expect(erg.berechnung.prioritySupportVorbehalt).toContain("Gate geschlossen");
    expect(erg.berechnung.deckungsbeitrag).toBeNull();
    expect(erg.berechnung.einmaligNetto).toBe(2499 + 2 * 119);
    expect(erg.berechnung.mrr).toBeGreaterThan(0);
    expect(erg.berechnung.gesamtvertragswertNetto).toBeGreaterThan(erg.berechnung.erstesJahrUmsatzNetto);

    const angebot = {
      id: "ang-pdf-1",
      nummer: "ANG-2026-0001",
      version: 1,
      mandantId: "m-a",
      mandantName: "Synthetik Pflege GmbH",
      titel: "Jahresangebot",
      status: "entwurf",
      gueltigBis: "2027-01-31",
      notiz: "Öffentlicher Hinweis",
      interneNotiz: "STRENG-VERTRAULICH-NUR-INTERN",
      erstelltAm: "2026-12-21T10:00:00.000Z",
      konfiguration: erg.konfiguration,
      berechnung: erg.berechnung,
    };

    const html = angebotHtmlRendern(angebot);
    expect(html).toContain("Öffentlicher Hinweis");
    expect(html).not.toContain("STRENG-VERTRAULICH-NUR-INTERN");

    const pdf = angebotPDF(angebot);
    const pdfStr = Buffer.from(pdf).toString("latin1");
    expect(pdfStr.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfStr).toContain("%%EOF");
    expect(pdfStr).toContain("ANG-2026-0001");
    expect(pdfStr).toContain("0.561 0.255 0.169 rg"); // Crystal #8f412b
    expect(pdfStr).toContain("1.000 0.690 0.400 rg"); // Crystal #ffb066
    expect(pdfStr).not.toContain("STRENG-VERTRAULICH-NUR-INTERN");
    expect(pdfText("Test (A) \\ B → €")).toBe("Test \\(A\\) \\\\ B -> \x80");
    expect(pdfText("A\u0081\u0090\u009fB")).toBe("AB");

    /* #7: effRabattProzent / effZahlweise spiegeln, manuellerFestpreis nullt rabatt, raw.einmalig=false gewinnt */
    const pilotErg = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "basis",
      planer: 2,
      betriebsleiter: 1,
      standortPersonen: [30],
      rabattArt: "pilot",
      individuellerRabattProzent: 0,
      positionen: [{ bezeichnung: "Pauschal-Abo", einheit: "pauschal", menge: 1, einzelpreis: 50, einmalig: false }],
    });
    expect(pilotErg.ok).toBe(true);
    expect(pilotErg.konfiguration.individuellerRabattProzent).toBe(20);
    expect(pilotErg.berechnung.sonderPosten[0].einmalig).toBe(false);

    const festErg = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "basis",
      planer: 2,
      betriebsleiter: 1,
      standortPersonen: [30],
      rabattArt: "pilot",
      manuellerFestpreis: 79,
    });
    expect(festErg.ok).toBe(true);
    expect(festErg.berechnung.rabatt).toBeNull();
  });

  it("GET /api/grosskunden/angebote/pdf & POST /api/grosskunden/angebote/uebernehmen (2FA, Idempotenz, Folgemonat)", async () => {
    const auth = { authorization: `Bearer ${betreiberToken}` };
    const authNo2fa = { authorization: `Bearer ${betreiberOhne2faToken}` };
    const authLeitung = { authorization: `Bearer ${leitungToken}` };

    const createRes = await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "POST",
      headers: auth,
      rumpf: {
        mandantId: "m-a",
        mandantName: "Synthetik Pflege GmbH",
        titel: "Übernahme-Test",
        gueltigBis: "2027-01-31",
        interneNotiz: "GEHEIM-INTERN-99",
        konfiguration: {
          preisversion: PREISVERSION_2027,
          tarif: "corporate",
          aktiveMitarbeiter: 200,
          planer: 5,
          betriebsleiter: 1,
          standortPersonen: [100, 100],
          rabattArt: "pilot",
          pakete: ["pflege"],
          addons: ["branding"],
          support: "standard",
          einrichtung: "business",
          services: [{ id: "begleiteter_import", menge: 1 }],
          positionen: [{ bezeichnung: "Sonderleistung", einheit: "Monat", menge: 1, einzelpreis: 25, einmalig: false }],
        },
      },
    }));
    expect(createRes.status).toBe(201);
    const { angebot } = await createRes.json();

    /* PDF: ohne 2FA -> 403, Leitung -> 403, Betreiber+2FA -> 200 application/pdf */
    expect((await grosskundenHandler(reqJson(`/api/grosskunden/angebote/pdf?id=${angebot.id}`, { headers: authNo2fa }))).status).toBe(403);
    expect((await grosskundenHandler(reqJson(`/api/grosskunden/angebote/pdf?id=${angebot.id}`, { headers: authLeitung }))).status).toBe(403);
    const pdfRes = await grosskundenHandler(reqJson(`/api/grosskunden/angebote/pdf?id=${angebot.id}`, { headers: auth }));
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toBe("application/pdf");
    expect(pdfRes.headers.get("content-disposition")).toContain("attachment");
    expect(pdfRes.headers.get("cache-control")).toBe("no-store");
    expect(pdfRes.headers.get("x-content-type-options")).toBe("nosniff");
    const bytes = new Uint8Array(await pdfRes.arrayBuffer());
    expect(Buffer.from(bytes).toString("latin1")).not.toContain("GEHEIM-INTERN-99");

    /* Übernahme vor Status angenommen -> 409 */
    const zuFrueh = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: angebot.id, zweifaktor: "123456" },
    }), { betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(zuFrueh.status).toBe(409);

    /* Status: entwurf -> gesendet -> angenommen */
    expect((await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "PUT", headers: auth, rumpf: { id: angebot.id, aktion: "status", status: "gesendet" },
    }))).status).toBe(200);
    expect((await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "PUT", headers: auth, rumpf: { id: angebot.id, aktion: "status", status: "angenommen" },
    }))).status).toBe(200);

    /* Übernahme ohne 2FA-Session -> 403; faktorPruefFn -> null -> fail-closed 403 */
    expect((await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: authNo2fa, rumpf: { id: angebot.id, zweifaktor: "123456" },
    }))).status).toBe(403);
    expect((await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: angebot.id, zweifaktor: "123456" },
    }), { betreiberFaktorFrischFn: async () => null })).status).toBe(403);

    /* #2: Store-Lesefehler / Schreibkonflikt -> 503 ohne uebernommenAm-Lockout */
    const realStore = getStore({ name: "centric", consistency: "strong" });
    const fehlerStore = {
      async get(k, o) {
        if (String(k).startsWith("kern:") || String(k).startsWith("bestand:")) throw new Error("STORE_DOWN");
        return realStore.get(k, o);
      },
      async setJSON(k, v) { return realStore.setJSON(k, v); },
      async delete(k) { return realStore.delete(k); },
    };
    const uebFail = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: angebot.id, zweifaktor: "123456" },
    }), { store: fehlerStore, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(uebFail.status).toBe(503);
    const listNachFail = await (await grosskundenHandler(reqJson("/api/grosskunden/angebote", { headers: auth }))).json();
    expect(listNachFail.items.find((x) => x.id === angebot.id).uebernommenAm).toBeUndefined();

    /* #2 + #3: Echte Übernahme mit TOTP-Replay-Schutz, bestandAktualisiert === true,
       Folgemonats-Schutz & vollständiger Rabatt-/Positionsübernahme */
    const genutzteCodes = new Set();
    const faktorReplay = async ({ code }) => {
      if (genutzteCodes.has(code)) {
        return { antwort: new Response(JSON.stringify({ fehler: "Code bereits verwendet." }), { status: 403, headers: { "content-type": "application/json" } }) };
      }
      genutzteCodes.add(code);
      return { aktiv: true };
    };
    const ueb1 = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: angebot.id, zweifaktor: "654321" },
    }), { betreiberFaktorFrischFn: faktorReplay });
    expect(ueb1.status).toBe(200);
    const j1 = await ueb1.json();
    expect(j1.idempotent).toBe(false);
    expect(j1.bestandAktualisiert).toBe(true);
    expect(j1.ab).toMatch(/^\d{4}-\d{2}-01$/);
    expect(j1.vorgemerktAb).toBe(j1.ab);
    expect(j1.buchungAktiv).toBe(false);
    expect(j1.vertrag.aktuell.gueltigAb).toBe("2027-01-01");
    expect(j1.vertrag.aktuell.gueltigBis).toBeUndefined();
    expect(j1.vertrag.aktuell.rabattGueltigBis).toBe("2027-12-31");
    expect(j1.vertrag.aktuell.sonderrabattProzent).toBe(20);
    expect(j1.vertrag.aktuell.rabattProzent).toBe(20);
    expect(overrideImZeitraum(j1.vertrag.aktuell, "2026-12-31")).toBe(false);
    expect(overrideImZeitraum(j1.vertrag.aktuell, "2027-01-01")).toBe(true);
    expect(overrideImZeitraum(j1.vertrag.aktuell, "2027-12-31")).toBe(true);
    expect(overrideImZeitraum(j1.vertrag.aktuell, "2028-01-01")).toBe(true);
    expect(overrideRabattImZeitraum(j1.vertrag.aktuell, "2026-12-31")).toBe(false);
    expect(overrideRabattImZeitraum(j1.vertrag.aktuell, "2027-01-01")).toBe(true);
    expect(overrideRabattImZeitraum(j1.vertrag.aktuell, "2027-12-31")).toBe(true);
    expect(overrideRabattImZeitraum(j1.vertrag.aktuell, "2028-01-01")).toBe(false);
    const pilotBasis = { tarif: "corporate", planer: 5, betriebsleiter: 1, standortPersonen: [100, 100], override: j1.vertrag.aktuell };
    const m1 = preisRechnen(PREISVERSION_2027, { ...pilotBasis, stichtag: "2027-01-01" });
    const m12 = preisRechnen(PREISVERSION_2027, { ...pilotBasis, stichtag: "2027-12-31" });
    const m13 = preisRechnen(PREISVERSION_2027, { ...pilotBasis, stichtag: "2028-01-01" });
    expect(m1.rabatt).toMatchObject({ prozent: 20 });
    expect(m1.gesamt).toBe(873.2);
    expect(m12.rabatt).toMatchObject({ prozent: 20 });
    expect(m12.gesamt).toBe(873.2);
    expect(m13.rabatt).toBeNull();
    expect(m13.overrideIgnoriert).toBeUndefined();
    expect(m13.posten.some((p) => p.text === "Sonderleistung" && p.betrag === 25)).toBe(true);
    expect(m13.posten.some((p) => p.id === "branding" && p.betrag === 49)).toBe(true);
    expect(m13.gesamt).toBe(1073);
    /* L-P1-05: Ist-Belegung des Angebots verkürzt NICHT die Corporate-Tarifgrenzen (nur explizite Overrides). */
    expect(j1.vertrag.aktuell.maxMitarbeiter).toBeUndefined();
    expect(j1.vertrag.aktuell.planerInklusive).toBeUndefined();
    expect(j1.vertrag.aktuell.betriebsleiterInklusive).toBeUndefined();
    expect(j1.vertrag.aktuell.standorteInklusive).toBeUndefined();
    expect(j1.vertrag.aktuell.supportPaket).toBe("standard");
    expect(j1.vertrag.aktuell.einrichtungsgebuehr).toBeGreaterThan(0);
    expect(j1.vertrag.aktuell.wiederkehrendeLeistungen.some((x) => x.text === "Sonderleistung")).toBe(true);
    expect(j1.vertrag.aktuell.einmaligeLeistungen.length).toBeGreaterThan(0);

    const kernNach = await realStore.get("kern:haupt", { type: "json" });
    const mA = kernNach.mandanten.find((x) => x.id === "m-a");
    expect(mA.tarif).toBe("basis");
    expect(mA.preisversion).toBe(PREISVERSION_1219);
    expect(mA.vorgemerkterTarifwechsel.zu_tarif).toBe("corporate");
    expect(mA.vorgemerkterTarifwechsel.abDatum).toBe(j1.ab);
    expect(mA.preisversionVorgemerkt.zu_version).toBe(PREISVERSION_2027);

    /* Idempotenz beim 2. Aufruf */
    const ueb2 = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: angebot.id, zweifaktor: "999888" },
    }), { betreiberFaktorFrischFn: faktorReplay });
    expect(ueb2.status).toBe(200);
    expect((await ueb2.json()).idempotent).toBe(true);
  });

  it("Review-Hardening: Serialisierung, 405-Header, Replay-Schutz, betrieb:0 leitung & korrupte WS-Historie", async () => {
    const auth = { authorization: `Bearer ${betreiberToken}` };

    /* #19: 405 mit no-store & nosniff */
    const m405 = await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/uebersicht", { methode: "POST", headers: auth }));
    expect(m405.status).toBe(405);
    expect(m405.headers.get("cache-control")).toBe("no-store");
    expect(m405.headers.get("x-content-type-options")).toBe("nosniff");

    /* #1: Parallele Preisversions-Entwürfe halten gültige SHA-256-Hashkette */
    const st = memStore();
    const batch = await Promise.all([1, 2, 3, 4].map((i) => preisverwaltungBehandeln(reqJson("/api/preisverwaltung/versionen", {
      methode: "POST",
      rumpf: { id: `2027-0${i}-01-par`, gueltigAb: `2027-0${i}-01`, aenderungsgrund: `Parallel ${i}` },
    }), { store: st, sitzungLesenFn: async () => ({ sitzung: BETREIBER_FRISCH }) })));
    expect(batch.every((r) => r.status === 201)).toBe(true);
    const hist = await st.get(PREISVERWALTUNG_HISTORIE_KEY);
    expect(hist).toHaveLength(4);
    expect(preisverwaltungHistoriePruefen(hist).ok).toBe(true);

    /* #18: TOTP-Replay auf /overrides */
    await st.setJSON(preisverwaltungVertragKey("haupt", "m-a"), { format: 1, raum: "haupt", mandantId: "m-a", aktuell: { rabattProzent: 5 }, historie: [] });
    const benutzt = new Set();
    const replayFn = async ({ code }) => {
      if (benutzt.has(code)) return { antwort: new Response(JSON.stringify({ fehler: "Replay" }), { status: 403 }) };
      benutzt.add(code);
      return { aktiv: true };
    };
    expect((await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/overrides", {
      methode: "POST",
      rumpf: { raum: "haupt", mandantId: "m-a", override: { rabattProzent: 10, begruendung: "Erstaufruf" }, zweifaktor: "112233" },
    }), { store: st, sitzungLesenFn: async () => ({ sitzung: BETREIBER_FRISCH }), betreiberFaktorFrischFn: replayFn })).status).toBe(200);
    expect((await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/overrides", {
      methode: "POST",
      rumpf: { raum: "haupt", mandantId: "m-a", override: { rabattProzent: 12, begruendung: "Replay" }, zweifaktor: "112233" },
    }), { store: st, sitzungLesenFn: async () => ({ sitzung: BETREIBER_FRISCH }), betreiberFaktorFrischFn: replayFn })).status).toBe(403);

    /* #5: leitung mit betrieb: 0 (ohne s.mandantId) darf eigenen Mandanten lesen, fremden nicht */
    const leitungNurBetrieb = {
      rolle: "leitung",
      bestand: "haupt",
      person: "p-0",
      betrieb: 0,
      konto: "p272-leitung-b0",
      zweifaktor: true,
      seit: FEST_JETZT,
    };
    const tokB0 = { authorization: `Bearer ${leitungToken}` };
    const ovEigen = await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/overrides"), {
      sitzungLesenFn: async () => ({ sitzung: leitungNurBetrieb }),
    });
    expect(ovEigen.status).toBe(200);
    expect((await ovEigen.json()).mandantId).toBe("m-a");
    const ovFremd = await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/overrides?mandantId=m-b", { headers: tokB0 }), {
      sitzungLesenFn: async () => ({ sitzung: leitungNurBetrieb }),
    });
    expect(ovFremd.status).toBe(403);

    /* #4: unreadable bestand -> fail-closed 503 für leitung */
    const defektBestandStore = {
      async get(k, o) {
        if (String(k).startsWith("kern:") || String(k).startsWith("bestand:")) throw new Error("KAPUTT");
        return st.get(k, o);
      },
      async setJSON(k, v) { return st.setJSON(k, v); },
    };
    expect((await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/overrides"), {
      store: defektBestandStore,
      sitzungLesenFn: async () => ({ sitzung: leitungNurBetrieb }),
    })).status).toBe(503);

    /* #8: korrupte Wachstumsschutz-Historie -> fail-closed 500 */
    await st.setJSON("preisverwaltung:wachstumsschutz:haupt:m-a", { historie: "keine-liste" });
    const wsKorrupt = await preisverwaltungBehandeln(reqJson("/api/preisverwaltung/wachstumsschutz/override", {
      methode: "POST",
      rumpf: { raum: "haupt", mandantId: "m-a", override: { tage: 90 }, begruendung: "Test", zweifaktor: "778899" },
    }), { store: st, sitzungLesenFn: async () => ({ sitzung: BETREIBER_FRISCH }), betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(wsKorrupt.status).toBe(500);

    /* Review #2 [MITTEL]: geworfene Exception in kundenOverrideSpeichern rollt Bestand zurück & setzt kein uebernommenAm */
    const rbStore = getStore({ name: "centric", consistency: "strong" });
    const rbBasis = await rbStore.get("kern:haupt", { type: "json" });
    await bestandSchreiben(rbStore, "haupt", {
      ...rbBasis,
      mandanten: [
        ...rbBasis.mandanten.filter((x) => x.id !== "m-rb"),
        { id: "m-rb", name: "Rollback GmbH", tarif: "basis", preisversion: AKTUELLE_PREISVERSION, personen: [] },
      ],
    }, { durch: "Rollback-Test" });
    const rbCreate = await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "POST",
      headers: auth,
      rumpf: {
        mandantId: "m-rb",
        mandantName: "Rollback GmbH",
        titel: "Rollback-Angebot",
        gueltigBis: "2027-01-31",
        konfiguration: {
          preisversion: PREISVERSION_2027,
          tarif: "corporate",
          aktiveMitarbeiter: 200,
          planer: 5,
          betriebsleiter: 1,
          standortPersonen: [100, 100],
          rabattArt: "pilot",
          manuellerFestpreis: 799,
        },
      },
    }), { store: rbStore });
    expect(rbCreate.status).toBe(201);
    const rbAng = (await rbCreate.json()).angebot;
    expect((await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "PUT", headers: auth, rumpf: { id: rbAng.id, aktion: "status", status: "gesendet" },
    }), { store: rbStore })).status).toBe(200);
    expect((await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "PUT", headers: auth, rumpf: { id: rbAng.id, aktion: "status", status: "angenommen" },
    }), { store: rbStore })).status).toBe(200);

    const throwStore = {
      async get(k, o) {
        if (k === preisverwaltungVertragKey("haupt", "m-rb")) throw new Error("OVERRIDE_CHAIN_BOOM");
        return rbStore.get(k, o);
      },
      async getMetadata(k) { return rbStore.getMetadata(k); },
      async getWithMetadata(k, o) { return rbStore.getWithMetadata(k, o); },
      async list(o) { return rbStore.list(o); },
      async setJSON(k, v, o) { return rbStore.setJSON(k, v, o); },
      async delete(k) { return rbStore.delete(k); },
    };
    const rbRes = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: rbAng.id, zweifaktor: "445566" },
    }), { store: throwStore, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(rbRes.status).toBe(500);
    const rbKern = await rbStore.get("kern:haupt", { type: "json" });
    const mRb = rbKern.mandanten.find((x) => x.id === "m-rb");
    expect(mRb.vorgemerkterTarifwechsel).toBeUndefined();
    expect(mRb.preisversionVorgemerkt).toBeUndefined();
    const rbAngebote = await rbStore.get("grosskunden:angebote", { type: "json" });
    expect(rbAngebote.items.find((x) => x.id === rbAng.id).uebernommenAm).toBeUndefined();

    /* Review #2 [NIEDRIG]: manuellerFestpreis übernimmt keine Rabattfelder in overrideDaten */
    const fpOk = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: rbAng.id, zweifaktor: "445566" },
    }), { store: rbStore, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(fpOk.status).toBe(200);
    const fpJson = await fpOk.json();
    expect(fpJson.vertrag.aktuell.festpreis).toBe(799);
    expect(fpJson.vertrag.aktuell.sonderrabattProzent).toBeUndefined();
    expect(fpJson.vertrag.aktuell.jahresrabattProzent).toBeUndefined();
    expect(fpJson.vertrag.aktuell.rabattProzent).toBeUndefined();
  });
});

describe("P27-2 UI-Rendering: Kaufmännisch, WP-I35 Mount, Wachstumsschutz-UI & D1/Audit-Fixes", () => {
  it("rendert KaufmaennischKonsole mit allen 13 Bereichen & IntelligenceKontingentVorschau (WP-I35)", () => {
    const htmlTarife = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "tarife" }));
    expect(htmlTarife).toContain("1. Tarife &amp; Preise");
    expect(htmlTarife).toContain("13.</span><span>Änderungshistorie");
    expect(htmlTarife).toContain("buchungAktiv: false");

    const htmlIntel = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "intelligence" }));
    expect(htmlIntel).toContain("data-intelligence-kontingent");
    expect(htmlIntel).toContain("API-Budget aktiv (Betreiberansicht)");
    expect(htmlIntel).toContain("19,00");
    expect(htmlIntel).toContain("39,00");
    expect(htmlIntel).toContain("89,00");

    const htmlIntelHist = renderToStaticMarkup(h(KaufmaennischKonsole, {
      initialBereich: "intelligence",
      preisversionId: "2026-12-21",
    }));
    expect(htmlIntelHist).toContain("apiBudget: null");

    const htmlZusatz = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "zusatzleistungen" }));
    expect(htmlZusatz).toContain("Erweiterter API-Zugang (öffentlich entfernt");

    const htmlHist = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "historie" }));
    expect(htmlHist).toContain("Nicht geladen");
    expect(htmlHist).not.toContain("Hashkette intakt");

    const css = readFileSync(path.join(WURZEL, "src/crystal15/kaufmaennisch.css"), "utf8");
    expect(css).toContain("opacity: 1;");

    const htmlAng = renderToStaticMarkup(h(KaufmaennischAngebote, {
      heuteTag: "2026-12-21",
      uebersicht: { alleMandanten: [] },
      preisliste: { items: [] },
      angebote: { items: [], uebergaenge: {} },
      setFehler: () => {},
      setMeldung: () => {},
    }));
    expect(htmlAng).toContain("Angebotskonfigurator (§ 28)");
    expect(htmlAng).toContain("NICHT im PDF/HTML");
  });

  it("TarifwechselKarte zeigt 69-Tage-Wachstumsschutz für 2026-12-21 ohne Auto-Umstellung/Sperre", () => {
    const html = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { id: "m-1", tarif: "basis", preisversion: PREISVERSION_2027 },
      kennzahlen: { aktiveMitarbeiter: 52, standorte: 2, planer: 2 },
      stichtag: "2027-02-01",
    }));
    expect(html).toContain("data-testid=\"wachstumsschutz-kunde\"");
    expect(html).toContain("68 Resttage");
    expect(html).toContain("Tag 1");
    expect(html).toContain("Tag 30");
    expect(html).toContain("Tag 55");
    expect(html).toContain("Tag 62");
    expect(html).toContain("Tag 68");
    expect(html).toContain("Tag 69");
    expect(html).toContain("Tag 70");
    expect(html).toContain("Keine automatische Umstellung, keine rückwirkenden Gebühren, keine Sperrung.");
  });

  it("D1-Fixes: betr-detail Dopplung entfernt, betr-grosskunden-uebersicht ohne Dateipfad, testablauf 90-Tage-Frist", () => {
    const bdSrc = readFileSync(path.join(WURZEL, "src/ansichten/betreiberdetail.jsx"), "utf8");
    expect(bdSrc).toContain('/nicht berechnet/i.test(anzeige) ? "" : " Nicht berechnet."');

    const gkSrc = readFileSync(path.join(WURZEL, "src/ansichten/betreibergrosskunden.jsx"), "utf8");
    expect(gkSrc).not.toContain("<code>server/lib/planer-zaehlung.mjs</code>");
    expect(gkSrc).toContain("KaufmaennischKonsole");

    const taHtml = renderToStaticMarkup(h(Testablauf, {
      mandant: { status: "test", laeuftAb: "2026-12-01", name: "Demo" },
      darfEinrichten: true,
    }));
    expect(taHtml).toContain("90 Tage");
    expect(taHtml).not.toContain("es geht nichts verloren");
  });

  it("V4-A1 Ab-M13-Schutz: pilotOverrideGueltigBis (Kanten, kürzeres Ende, Fail-Closed) & uebernehmen-Laufzeit", async () => {
    /* Kalenderkanten: Jahreswechsel, 30-/31-Tage-Monat, Schaltjahr 2028, Nicht-Schaltjahr 2029 */
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12 })).toBe("2027-12-31");
    expect(pilotOverrideGueltigBis({ ab: "2026-12-01", pilotMonate: 12 })).toBe("2027-11-30");
    expect(pilotOverrideGueltigBis({ ab: "2027-02-01", pilotMonate: 12 })).toBe("2028-01-31");
    expect(pilotOverrideGueltigBis({ ab: "2027-03-01", pilotMonate: 12 })).toBe("2028-02-29");
    expect(pilotOverrideGueltigBis({ ab: "2028-03-01", pilotMonate: 12 })).toBe("2029-02-28");

    /* Kürzeres explizites Ende oder kürzere Vertragsdauer bleibt erhalten; längeres wird auf M12 gedeckelt */
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12, vertragsdauerMonate: 6 })).toBe("2027-06-30");
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12, vertragsdauerMonate: 24 })).toBe("2027-12-31");
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12, gueltigBis: "2027-04-30" })).toBe("2027-04-30");
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12, gueltigBis: "2028-06-30" })).toBe("2027-12-31");

    /* Fail-closed bei fehlender/ungültiger/überlaufender Dauer oder ungültigen Daten */
    for (const bad of [undefined, null, 0, -3, 1.5, "12", 121, 1e9]) {
      expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: bad }), String(bad)).toBeNull();
    }
    expect(pilotOverrideGueltigBis({ ab: "2027-01-15", pilotMonate: 12 })).toBeNull();
    expect(pilotOverrideGueltigBis({ ab: "2027-02-30", pilotMonate: 12 })).toBeNull();
    for (const badDauer of [0, 121, 1e9]) {
      expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12, vertragsdauerMonate: badDauer }), String(badDauer)).toBeNull();
    }
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12, gueltigBis: "2026-12-31" })).toBeNull();
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12, gueltigBis: "2027-02-30" })).toBeNull();

    /* overrideRabattImZeitraum & kundenOverrideValidieren fail-closed */
    expect(overrideRabattImZeitraum({ sonderrabattProzent: 20 }, undefined)).toBe(true);
    expect(overrideRabattImZeitraum({ gueltigAb: "2027-01-01", rabattGueltigBis: "2027-12-31" }, undefined)).toBe(false);
    expect(overrideRabattImZeitraum({ gueltigAb: "2027-01-01", rabattGueltigBis: "2027-12-31" }, "2027-02-30")).toBe(false);
    expect(overrideRabattImZeitraum({ gueltigAb: "2027-01-01", rabattGueltigBis: "2027-02-30" }, "2027-01-15")).toBe(false);
    expect(overrideRabattImZeitraum({ gueltigAb: "2028-01-01", rabattGueltigBis: "2027-12-31" }, "2027-12-31")).toBe(false);
    expect(kundenOverrideValidieren({ gueltigAb: "2027-01-01", rabattGueltigBis: "2027-12-31" }).ok).toBe(true);
    expect(kundenOverrideValidieren({ rabattGueltigBis: "2026-12-31", gueltigAb: "2027-01-01" }).ok).toBe(false);
    expect(kundenOverrideValidieren({ gueltigAb: "2027-01-01", rabattGueltigBis: "2027-02-30" }).ok).toBe(false);

    /* Sonderleistung (25 €/M) bleibt ab M13 erhalten -> 1024 € statt 999 € */
    const sonderOv = {
      gueltigAb: "2027-01-01",
      rabattGueltigBis: "2027-12-31",
      sonderrabattProzent: 20,
      rabattProzent: 20,
      wiederkehrendeLeistungen: [{ text: "Sonderleistung", betrag: 25, einheit: "Monat", menge: 1 }],
    };
    const sonderM13 = preisRechnen(PREISVERSION_2027, { tarif: "corporate", planer: 5, betriebsleiter: 1, standortPersonen: [100, 100], override: sonderOv, stichtag: "2028-01-01" });
    expect(sonderM13.rabatt).toBeNull();
    expect(sonderM13.overrideIgnoriert).toBeUndefined();
    expect(sonderM13.gesamt).toBe(1024);

    const auth = { authorization: `Bearer ${betreiberToken}` };
    const faktorOk = async () => ({ aktiv: true });
    const anlegenUndAnnehmen = async (mandantId, konfig) => {
      const c = await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
        methode: "POST",
        headers: auth,
        rumpf: { mandantId, mandantName: `Pilot ${mandantId}`, titel: `Pilot ${mandantId}`, gueltigBis: "2027-01-31", konfiguration: konfig },
      }));
      expect(c.status).toBe(201);
      const id = (await c.json()).angebot.id;
      expect((await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
        methode: "PUT", headers: auth, rumpf: { id, aktion: "status", status: "gesendet" },
      }))).status).toBe(200);
      expect((await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
        methode: "PUT", headers: auth, rumpf: { id, aktion: "status", status: "angenommen" },
      }))).status).toBe(200);
      return id;
    };

    /* 6-Monats-Pilotvertrag: kürzeres Ende 2027-06-30 wird nicht auf 2027-12-31 verlängert */
    const idKurz = await anlegenUndAnnehmen("m-pilot-6", {
      preisversion: PREISVERSION_2027,
      tarif: "basis",
      planer: 1,
      standortPersonen: [20],
      rabattArt: "pilot",
      vertragsdauerMonate: 6,
    });
    const uebKurz = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: idKurz, zweifaktor: "111222" },
    }), { betreiberFaktorFrischFn: faktorOk });
    expect(uebKurz.status).toBe(200);
    const jKurz = await uebKurz.json();
    expect(jKurz.vertrag.aktuell.gueltigAb).toBe("2027-01-01");
    expect(jKurz.vertrag.aktuell.gueltigBis).toBeUndefined();
    expect(jKurz.vertrag.aktuell.rabattGueltigBis).toBe("2027-06-30");
    expect(preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, override: jKurz.vertrag.aktuell, stichtag: "2027-06-30" }).rabatt?.prozent).toBe(20);
    expect(preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, override: jKurz.vertrag.aktuell, stichtag: "2027-07-01" }).rabatt).toBeNull();

    /* 24-Monats-Pilotvertrag: Pilotrabatt endet nach M12 (2027-12-31), Kapazität/Support/Sonderleistung bleiben ab M13 erhalten */
    const idLang = await anlegenUndAnnehmen("m-pilot-24", {
      preisversion: PREISVERSION_2027,
      tarif: "corporate",
      planer: 5,
      betriebsleiter: 1,
      standortPersonen: [100, 100],
      rabattArt: "pilot",
      vertragsdauerMonate: 24,
      maxMitarbeiterOverride: 450,
      support: "premium",
      positionen: [{ bezeichnung: "Sonderleistung", einheit: "Monat", menge: 1, einzelpreis: 25, einmalig: false }],
    });
    const uebLang = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: idLang, zweifaktor: "333444" },
    }), { betreiberFaktorFrischFn: faktorOk });
    expect(uebLang.status).toBe(200);
    const jLang = await uebLang.json();
    expect(jLang.vertrag.aktuell.gueltigBis).toBeUndefined();
    expect(jLang.vertrag.aktuell.rabattGueltigBis).toBe("2027-12-31");
    const langM12 = preisRechnen(PREISVERSION_2027, { tarif: "corporate", planer: 5, betriebsleiter: 1, standortPersonen: [100, 100], override: jLang.vertrag.aktuell, stichtag: "2027-12-31" });
    const langM13 = preisRechnen(PREISVERSION_2027, { tarif: "corporate", planer: 5, betriebsleiter: 1, standortPersonen: [100, 100], override: jLang.vertrag.aktuell, stichtag: "2028-01-01" });
    expect(langM12.rabatt?.prozent).toBe(20);
    expect(langM12.effektiveMaxMitarbeiter).toBe(450);
    expect(langM13.rabatt).toBeNull();
    expect(langM13.overrideIgnoriert).toBeUndefined();
    expect(langM13.effektiveMaxMitarbeiter).toBe(450);
    expect(langM13.posten.some((p) => p.art === "support" && p.id === "premium" && p.betrag === 149)).toBe(true);
    expect(langM13.posten.some((p) => p.text === "Sonderleistung" && p.betrag === 25)).toBe(true);
    expect(langM13.gesamt).toBe(1173);

    /* zahlweise: "jahr" + Pilot: M1..M12 gilt 20 % Pilot; ab M13 bleibt 10 % Jahresrabatt + Sonderleistung 25 € */
    const idJahr = await anlegenUndAnnehmen("m-pilot-jahr", {
      preisversion: PREISVERSION_2027,
      tarif: "corporate",
      planer: 5,
      betriebsleiter: 1,
      standortPersonen: [100, 100],
      rabattArt: "pilot",
      zahlweise: "jahr",
      positionen: [{ bezeichnung: "Sonderleistung", einheit: "Monat", menge: 1, einzelpreis: 25, einmalig: false }],
    });
    const uebJahr = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: idJahr, zweifaktor: "444555" },
    }), { betreiberFaktorFrischFn: faktorOk });
    expect(uebJahr.status).toBe(200);
    const jJahr = await uebJahr.json();
    expect(jJahr.vertrag.aktuell.gueltigBis).toBeUndefined();
    expect(jJahr.vertrag.aktuell.rabattGueltigBis).toBe("2027-12-31");
    expect(jJahr.vertrag.aktuell.jahresrabattProzent).toBe(10);
    const jahrM12 = preisRechnen(PREISVERSION_2027, { tarif: "corporate", planer: 5, betriebsleiter: 1, standortPersonen: [100, 100], zahlweise: "jahr", override: jJahr.vertrag.aktuell, stichtag: "2027-12-31" });
    const jahrM13 = preisRechnen(PREISVERSION_2027, { tarif: "corporate", planer: 5, betriebsleiter: 1, standortPersonen: [100, 100], zahlweise: "jahr", override: jJahr.vertrag.aktuell, stichtag: "2028-01-01" });
    expect(jahrM12.rabatt).toMatchObject({ prozent: 20 });
    expect(jahrM12.gesamt).toBe(824.2);
    expect(jahrM13.rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 10 });
    expect(jahrM13.gesamt).toBe(924.1);

    /* Preisversion mit pilot: null (2026-11-24) -> fail-closed 422 PILOT_DAUER_FEHLT ohne Schreibwirkung */
    const realStore = getStore({ name: "centric", consistency: "strong" });
    const vorAngebotDaten = await realStore.get("grosskunden:angebote", { type: "json" });
    try {
      const idPilotNull = await anlegenUndAnnehmen("m-pilot-null", {
        preisversion: ALTE_PREISVERSION,
        tarif: "basis",
        planer: 1,
        standortPersonen: [20],
        rabattArt: "pilot",
        individuellerRabattProzent: 15,
      });
      const uebPilotNull = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
        methode: "POST", headers: auth, rumpf: { id: idPilotNull, zweifaktor: "555666" },
      }), { store: realStore, betreiberFaktorFrischFn: faktorOk });
      expect(uebPilotNull.status).toBe(422);
      expect((await uebPilotNull.json()).code).toBe("PILOT_DAUER_FEHLT");
      expect(await realStore.get(preisverwaltungVertragKey("haupt", "m-pilot-null"), { type: "json" })).toBeNull();
      const angeboteDanach = await realStore.get("grosskunden:angebote", { type: "json" });
      expect(angeboteDanach.items.find((x) => x.id === idPilotNull).uebernommenAm).toBeUndefined();

      /* Dynamische Preisversion ohne/mit ungültigem oder überlaufendem pilot.monate wird im Cache fail-closed abgewiesen */
      for (const [suffix, pilotCfg] of [
        ["ohne", { prozent: 20 }],
        ["null-mon", { prozent: 20, monate: 0 }],
        ["zu-hoch", { prozent: 20, monate: 121 }],
        ["overflow", { prozent: 20, monate: 1e9 }],
      ]) {
        const dynId = `2027-02-01-pilot-${suffix}`;
        const basisDaten = structuredClone(preisversion(PREISVERSION_2027));
        delete basisDaten.id;
        basisDaten.rabatte.pilot = pilotCfg;
        preisCacheAktualisieren({
          versionen: { [dynId]: { status: "abgeloest", gueltigAb: "2027-02-01", daten: basisDaten } },
        });
        expect(preisversionBekannt(dynId), dynId).toBe(false);
        const abgelehnt = await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
          methode: "POST",
          headers: auth,
          rumpf: {
            mandantId: `m-dyn-${suffix}`,
            mandantName: "Dyn Pilot",
            titel: "Dyn Pilot",
            gueltigBis: "2027-01-31",
            konfiguration: { preisversion: dynId, tarif: "basis", planer: 1, standortPersonen: [20], rabattArt: "pilot" },
          },
        }), { store: realStore });
        expect(abgelehnt.status, dynId).toBe(422);
      }
    } finally {
      if (vorAngebotDaten !== null && vorAngebotDaten !== undefined) {
        await realStore.setJSON("grosskunden:angebote", vorAngebotDaten);
      } else {
        await realStore.delete("grosskunden:angebote");
      }
      preisCacheInvalidieren();
    }
  });
});
