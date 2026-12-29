/* ==========================================================================
   W-KIM-07 — BETREIBER-API KI-KOSTEN, SICHERHEIT/RBAC/2FA, ZÄHLER, L-03 & L-04

   Geprüft:
   - `server/funktionen/ki-kosten.mjs`:
     * Auto-Load-Konfiguration (`config.path`), kein Import aus dem Sprachmodell-Gateway
     * Alle 7 Routen: 401 (unangemeldet, fehlende 2FA + Sitzungsende), 503 (Abbruchfehler),
       403 (Nicht-Betreiber, Demo/Sicherung/Intelligence/Platzhalter/Support), 405, 429
     * Sicherheitsheader (`cache-control: no-store`, `x-content-type-options: nosniff`)
     * POST: CSRF (`herkunftErlaubt`), frische Sitzung (< 20 Min.), Byte-Grenze (413),
       `zuTief` (400), Prototyp-/Tampering-Schlüssel (400), `betreiberFaktorFrisch`
       auf mutierenden Aktionen (`/google-import` bei `uebernehmen`, `/guthaben-stand`)
     * Pfad-Traversal-, Query- und Mandanten-Tampering-Abwehr
     * OWASP-CSV-Formelschutz (`=`, `+`, `-`, `@`, `\t`, `\r`)
     * Zero-PII- & Geheimnis-Bereinigung in JSON, CSV und Audit-Protokollen
     * Fail-closed 503 bei fehlenden Monitoring-Modulen
   - `server/funktionen/ki-loeschkontrolle.mjs`:
     * `zaehlerStandAusStore` erhält `kMonat` (`kostenMonatMikroEuro`) und `crTag` (`creditsTag`)
   - `server/funktionen/schichtmodell-analyse.mjs` (`W-KI-05A` `L-03`):
     * Post-KI `rollenSitzungOhneFaktor` beendet Sitzung und liefert 401
   - `server/funktionen/daten.mjs` (`W-KI-05A` `L-04`):
     * Role-Downgrade `leitung -> planer` während F4-Briefing liefert 403 statt 200
   ========================================================================== */
// zeit-ok: Session-Ablauf und Betriebstag-Prüfungen der HTTP-Handler gegen echte Server-Zeit
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import net from "node:net";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import {
  KI_KOSTEN_BASIS,
  config as kiKostenConfig,
  kiKostenBehandeln,
  csvZelleSicher,
} from "../server/funktionen/ki-kosten.mjs";
import { zaehlerStandAusStore } from "../server/funktionen/ki-loeschkontrolle.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const JETZT = Date.UTC(2026, 11, 28, 12, 0, 0);
const SYNTH_API_KEY = ["AIza", "SyFakeTestKey0123456789abcdef"].join("");
const SYNTH_BEARER = ["Bearer", "eyFakeTokenValue123456789"].join(" ");

function mkAnfrage(pfad, { methode = "GET", body, herkunft = true, extraKopf = {} } = {}) {
  const kopf = { host: WIRT, ...extraKopf };
  if (herkunft) kopf.origin = typeof herkunft === "string" ? herkunft : `http://${WIRT}`;
  if (methode !== "GET" && methode !== "HEAD" && !kopf["content-type"]) kopf["content-type"] = "application/json";
  const init = { method: methode, headers: kopf };
  if (methode !== "GET" && methode !== "HEAD" && body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  return new Request(`http://${WIRT}${pfad}`, init);
}

function mkMonitoringDeps() {
  const verbrauchDaten = {
    monat: "2026-12",
    kostenGesamtEuro: 4.25,
    aufrufeGesamt: 42,
    creditsGesamt: 310,
    prompt: "GEHEIM_PROMPT_NIE_AUSGEBEN",
    antworttext: "GEHEIM_ANTWORT_NIE_AUSGEBEN",
    vorname: "Erika",
    nachname: "Musterfrau",
    krankheit: "GEHEIM_GESUNDHEIT",
    notiz: `Lecktest ${SYNTH_API_KEY}`,
  };
  return {
    verbrauchSpeicher: {
      verbrauchsUebersichtLesen: vi.fn(async () => verbrauchDaten),
      verbrauchsEintraegeFuerMandant: vi.fn(async ({ mandantId }) => ({ mandantId, kostenEuro: 1.5, credits: 100 })),
      verbrauchsExportLesen: vi.fn(async () => ({
        dateiname: "ki-kosten-2026-12.csv",
        zeilen: [
          {
            mandantId: "m-01",
            tarif: "intelligence",
            kostenEuro: 1.25,
            notiz: "=SUM(A1:A2)",
            plus: "+1+1",
            minus: "-cmd|calc",
            at: "@HYPERLINK(1)",
            tab: "\t=1+1",
            cr: "\r=2+2",
            prompt: "VERBOTEN_PROMPT",
            vorname: "Verboten",
            apiKey: SYNTH_API_KEY,
            bearerInfo: SYNTH_BEARER,
          },
        ],
      })),
    },
    kundenZuordnung: {
      kundenKostenListe: vi.fn(async ({ suche, tarif, warnstatus, sort, richtung }) => ({
        kunden: [
          {
            mandantId: "m-01",
            tarif: "intelligence",
            kostenEuro: 1.25,
            credits: 100,
            warnstatus: "ok",
            klarname: "GEHEIM_KLARNAME",
            email: "geheim@example.invalid",
          },
        ],
        filter: { suche, tarif, warnstatus, sort, richtung },
      })),
      kundenKostenDetail: vi.fn(async ({ mandantId }) => (
        mandantId === "m-01"
          ? { mandantId, tarif: "intelligence", kostenEuro: 1.25, dienstplan: "GEHEIM_DIENSTPLAN" }
          : null
      )),
    },
    wirtschaftlichkeit: {
      wirtschaftlichkeitBerechnen: vi.fn(async () => ({ umsatzEuro: 19, kostenEuro: 4.25, deckungsbeitragEuro: 14.75 })),
      simulationBerechnen: vi.fn(async ({ eingabe }) => ({ szenario: eingabe.szenario || "basis", margeProzent: 62 })),
    },
    googleAbgleich: {
      googleBillingImportVorschau: vi.fn(async () => ({ importId: "imp-001", zeilen: 3, differenzEuro: 0.12 })),
      googleBillingImportUebernehmen: vi.fn(async ({ importId }) => ({ importId, uebernommen: true, zeilen: 3 })),
      googleAbgleichStatusLesen: vi.fn(async () => ({ letzterImport: "2026-12-27", differenzEuro: 0.12 })),
    },
    guthabenStatus: {
      guthabenStatusLesen: vi.fn(async () => ({ restguthabenEuro: 65.75, projektObergrenzeEuro: 70 })),
      guthabenStandAktualisieren: vi.fn(async ({ eingabe }) => ({ ...eingabe, aktualisiert: true })),
    },
    budgetUeberwachung: {
      budgetUeberwachungAuswerten: vi.fn(async () => ({ stufe: "ok", warnungen: [] })),
    },
  };
}

function mkDeps({ sitzung, faktorFn, beendenFn, bremseFn, monitoring = mkMonitoringDeps(), protokollFn } = {}) {
  const logs = [];
  const defaultSitzung = {
    rolle: "betreiber",
    person: "op-1",
    zweifaktor: true,
    seit: JETZT - 60_000,
    demo: false,
  };
  return {
    logs,
    sitzungStore: { get: vi.fn(async () => null) },
    kiStore: { get: vi.fn(async () => null) },
    sitzungPruefen: vi.fn(async () => ({ sitzung: sitzung === undefined ? defaultSitzung : sitzung })),
    sitzungBeendenFn: beendenFn || vi.fn(async () => {}),
    bremseFn: bremseFn || vi.fn(async () => ({ frei: true, wartet: 0 })),
    betreiberFaktorFrischFn: faktorFn || vi.fn(async ({ code }) => (
      code === "123456"
        ? { aktiv: true }
        : { antwort: new Response(JSON.stringify({ fehler: "Zweiter Faktor ungültig." }), { status: 403, headers: { "content-type": "application/json" } }) }
    )),
    unterSperre: async (_r, fn) => fn(),
    jetzt: () => JETZT,
    env: {
      CENTRIC_KI_MONATSBUDGET_GESAMT: "10",
      CENTRIC_KI_TAGESBUDGET_GESAMT: "2",
      CENTRIC_KI_FENSTER_BUDGET_EURO: "0.50",
      CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
      CENTRIC_GEMINI_PROJEKT: "geheim-projekt-xyz",
      CENTRIC_KI_ANBIETER_SCHLUESSEL: SYNTH_API_KEY,
    },
    protokollFn: protokollFn || (async (...args) => { logs.push(args); return true; }),
    ...monitoring,
  };
}

function expectSicherheitsHeader(res) {
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
}

describe("ki-kosten.mjs: Modulkonfiguration & Strang-C-Grenze", () => {
  it("exportiert Betreiber-Pfadpräfix ohne Sprachmodell-Gateway-Import oder verbotene Pfade", async () => {
    expect(KI_KOSTEN_BASIS).toBe("/api/betreiber/ki-kosten");
    expect(kiKostenConfig.path).toEqual(["/api/betreiber/ki-kosten", "/api/betreiber/ki-kosten/*"]);
    const q = await readFile(path.join(WURZEL, "server/funktionen/ki-kosten.mjs"), "utf8");
    const musterGw = ["intelligence", "gateway"].join("/");
    const musterRoute = `"/${"ki"}"`;
    expect(q).not.toContain(musterGw);
    expect(q).not.toContain(musterRoute);
    expect(q).toContain("arbeitssitzungLesen");
    expect(q).not.toMatch(/\bsitzungLesen\b/);
  });
});

describe("ki-kosten.mjs: Authentifizierung, RBAC, 2FA, Sonderzugänge & Rate-Limit", () => {
  const alleRouten = [
    ["GET", "/api/betreiber/ki-kosten/uebersicht"],
    ["GET", "/api/betreiber/ki-kosten/kunden"],
    ["GET", "/api/betreiber/ki-kosten/kunden/m-01"],
    ["POST", "/api/betreiber/ki-kosten/simulation", { szenario: "test" }],
    ["POST", "/api/betreiber/ki-kosten/google-import", { modus: "vorschau", csv: "col\nval" }],
    ["POST", "/api/betreiber/ki-kosten/guthaben-stand", { restguthabenEuro: 50, zweifaktor: "123456" }],
    ["GET", "/api/betreiber/ki-kosten/export?format=json"],
  ];

  it("alle 7 Routen liefern 401 ohne Sitzung + Sicherheitsheader + Audit-Eintrag", async () => {
    for (const [methode, pfad, body] of alleRouten) {
      const deps = mkDeps({ sitzung: null });
      const res = await kiKostenBehandeln(mkAnfrage(pfad, { methode, body }), deps);
      expect(res.status, `${methode} ${pfad}`).toBe(401);
      expectSicherheitsHeader(res);
      expect(deps.logs.some((l) => l[0] === "ki-kosten" && l[2] === "abgewiesen")).toBe(true);
    }
  });

  it("alle 7 Routen beenden Betreibersitzung ohne 2FA und liefern 401", async () => {
    for (const [methode, pfad, body] of alleRouten) {
      const deps = mkDeps({
        sitzung: { rolle: "betreiber", person: "op-1", zweifaktor: false, seit: JETZT - 10_000 },
      });
      const res = await kiKostenBehandeln(mkAnfrage(pfad, { methode, body }), deps);
      expect(res.status, `${methode} ${pfad}`).toBe(401);
      expect(deps.sitzungBeendenFn).toHaveBeenCalledTimes(1);
      const json = await res.json();
      expect(json.zweifaktor).toBe("neu-anmelden");
      expectSicherheitsHeader(res);
    }
  });

  it("liefert 503 wenn das Beenden einer Betreibersitzung ohne 2FA scheitert", async () => {
    const deps = mkDeps({
      sitzung: { rolle: "betreiber", person: "op-1", zweifaktor: false, seit: JETZT - 10_000 },
      beendenFn: vi.fn(async () => { throw new Error("store down"); }),
    });
    const res = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht"), deps);
    expect(res.status).toBe(503);
    expectSicherheitsHeader(res);
  });

  it("sperrt alle Nicht-Betreiberrollen (403) und Sonderzugänge inkl. support (403)", async () => {
    for (const rolle of ["leitung", "planer", "subplaner", "betriebsrat", "mitarbeiter", "kunde"]) {
      const deps = mkDeps({ sitzung: { rolle, person: "p-1", zweifaktor: true, seit: JETZT - 10_000 } });
      const res = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht"), deps);
      expect(res.status, rolle).toBe(403);
      expectSicherheitsHeader(res);
    }
    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter", "support"]) {
      const deps = mkDeps({
        sitzung: { rolle: "betreiber", person: "op-1", zweifaktor: true, seit: JETZT - 10_000, [flag]: true },
      });
      const res = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht"), deps);
      expect(res.status, flag).toBe(403);
      expectSicherheitsHeader(res);
    }
  });

  it("erzwingt HTTP-Methoden (405) und Rate-Limit (429)", async () => {
    const deps = mkDeps();
    expect((await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht", { methode: "POST", body: {} }), deps)).status).toBe(405);
    expect((await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/guthaben-stand", { methode: "GET" }), deps)).status).toBe(405);
    const depsLimit = mkDeps({ bremseFn: vi.fn(async () => ({ frei: false, wartet: 45 })) });
    const res429 = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht"), depsLimit);
    expect(res429.status).toBe(429);
  });
});

describe("ki-kosten.mjs: POST-Schutz (CSRF, Frische, Tiefe, Tampering, frische 2FA)", () => {
  it("weist fremde Herkunft (403) und veraltete Sitzung >= 20 Min. (401) ab", async () => {
    const deps = mkDeps();
    const csrf = await kiKostenBehandeln(
      mkAnfrage("/api/betreiber/ki-kosten/guthaben-stand", {
        methode: "POST",
        herkunft: "https://angreifer.example",
        body: { restguthabenEuro: 50, zweifaktor: "123456" },
      }),
      deps,
    );
    expect(csrf.status).toBe(403);

    const depsAlt = mkDeps({
      sitzung: { rolle: "betreiber", person: "op-1", zweifaktor: true, seit: JETZT - 21 * 60_000 },
    });
    for (const pfad of ["/api/betreiber/ki-kosten/simulation", "/api/betreiber/ki-kosten/google-import", "/api/betreiber/ki-kosten/guthaben-stand"]) {
      const res = await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: { csv: "a\nb", restguthabenEuro: 1 } }), depsAlt);
      expect(res.status, pfad).toBe(401);
      expect((await res.json()).code).toBe("SITZUNG_NICHT_FRISCH");
    }
  });

  it("weist zu tiefe JSON-Rümpfe, Prototyp-Schlüssel, Tampering-Felder und Übergröße ab", async () => {
    const deps = mkDeps();
    let tief = { x: 1 };
    for (let i = 0; i < 70; i += 1) tief = { a: tief };
    expect((await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/simulation", { methode: "POST", body: tief }), deps)).status).toBe(400);
    expect((await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/simulation", { methode: "POST", body: '{"__proto__":{"x":1}}' }), deps)).status).toBe(400);
    for (const feld of ["rolle", "bestand", "raum", "admin", "support"]) {
      const res = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/simulation", { methode: "POST", body: { [feld]: "x" } }), deps);
      expect(res.status, feld).toBe(400);
    }
    const gross = JSON.stringify({ note: "x".repeat(20_000) });
    expect((await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/simulation", { methode: "POST", body: gross }), deps)).status).toBe(413);
  });

  it("erzwingt betreiberFaktorFrisch bei google-import uebernehmen und guthaben-stand", async () => {
    const deps = mkDeps();
    // Vorschau ohne TOTP-Code erlaubt (Session hat 2FA und ist frisch)
    const vorschau = await kiKostenBehandeln(
      mkAnfrage("/api/betreiber/ki-kosten/google-import", {
        methode: "POST",
        body: { modus: "vorschau", format: "csv", csv: "sku,cost\nflash,0.5" },
      }),
      deps,
    );
    expect(vorschau.status).toBe(200);
    expect(deps.betreiberFaktorFrischFn).not.toHaveBeenCalled();

    // Übernahme ohne gültigen TOTP -> 403
    const impBad = await kiKostenBehandeln(
      mkAnfrage("/api/betreiber/ki-kosten/google-import", {
        methode: "POST",
        body: { modus: "uebernehmen", importId: "imp-001", vorschauBestaetigt: true, zweifaktor: "000000" },
      }),
      deps,
    );
    expect(impBad.status).toBe(403);
    expect(deps.googleAbgleich.googleBillingImportUebernehmen).not.toHaveBeenCalled();

    // Übernahme ohne vorschauBestaetigt -> 400
    const impUnbest = await kiKostenBehandeln(
      mkAnfrage("/api/betreiber/ki-kosten/google-import", {
        methode: "POST",
        body: { modus: "uebernehmen", importId: "imp-001", zweifaktor: "123456" },
      }),
      deps,
    );
    expect(impUnbest.status).toBe(400);

    // Übernahme mit gültigem TOTP + Bestätigung + CSV -> 200
    const impOk = await kiKostenBehandeln(
      mkAnfrage("/api/betreiber/ki-kosten/google-import", {
        methode: "POST",
        body: { modus: "uebernehmen", importId: "imp-001", vorschauBestaetigt: true, csv: "sku,cost\nflash,0.5", zweifaktor: "123456" },
      }),
      deps,
    );
    expect(impOk.status).toBe(200);
    expect(deps.googleAbgleich.googleBillingImportUebernehmen).toHaveBeenCalledTimes(1);

    // Guthaben ohne gültigen TOTP -> 403
    const gutBad = await kiKostenBehandeln(
      mkAnfrage("/api/betreiber/ki-kosten/guthaben-stand", {
        methode: "POST",
        body: { restguthabenEuro: 60, zweifaktor: "999999" },
      }),
      deps,
    );
    expect(gutBad.status).toBe(403);
    expect(deps.guthabenStatus.guthabenStandAktualisieren).not.toHaveBeenCalled();

    // Ungültige Beträge -> 400
    const gutNeg = await kiKostenBehandeln(
      mkAnfrage("/api/betreiber/ki-kosten/guthaben-stand", {
        methode: "POST",
        body: { restguthabenEuro: -5, zweifaktor: "123456" },
      }),
      deps,
    );
    expect(gutNeg.status).toBe(400);

    // Guthaben ohne Quelle -> 400
    const gutOhneQuelle = await kiKostenBehandeln(
      mkAnfrage("/api/betreiber/ki-kosten/guthaben-stand", {
        methode: "POST",
        body: { restguthabenEuro: 60.5, stichtag: "2026-12-28", zweifaktor: "123456" },
      }),
      deps,
    );
    expect(gutOhneQuelle.status).toBe(400);

    // Guthaben mit gültigem TOTP + Quelle -> 200 + Audit-Log ohne TOTP-Code
    const gutOk = await kiKostenBehandeln(
      mkAnfrage("/api/betreiber/ki-kosten/guthaben-stand", {
        methode: "POST",
        body: { restguthabenEuro: 60.5, stichtag: "2026-12-28", quelle: "Google AI Studio Billing", zweifaktor: "123456" },
      }),
      deps,
    );
    expect(gutOk.status).toBe(200);
    expect(JSON.stringify(deps.logs)).not.toContain("123456");
    expect(deps.logs.some((l) => l[2] === "ok" && String(l[3]).includes("guthaben-stand"))).toBe(true);
  });
});

describe("ki-kosten.mjs: Pfad-Traversal, Mandanten-Isolation, CSV-Formelschutz, Zero-PII & 503", () => {
  it("blockiert Pfad-Traversal, Encodings und Mandanten-Widersprüche", async () => {
    const deps = mkDeps();
    for (const pfad of [
      "/api/betreiber/ki-kosten/kunden/..%2Fadmin",
      "/api/betreiber/ki-kosten/kunden/a%5cb",
      "/api/betreiber/ki-kosten/kunden/a/b",
      "/api/betreiber/ki-kosten/kunden/m.01",
      "/api/betreiber/ki-kosten/kunden/m-01?mandantId=m-02",
    ]) {
      const res = await kiKostenBehandeln(mkAnfrage(pfad), deps);
      expect(res.status, pfad).toBe(400);
    }
    expect((await kiKostenBehandeln({ url: `http://${WIRT}/api/betreiber/ki-kosten/kunden/%2e%2e`, method: "GET", headers: new Headers() }, deps)).status).toBe(400);
    expect([400, 404]).toContain((await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/kunden/%2e%2e"), deps)).status);
    expect((await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/kunden/m-01"), deps)).status).toBe(200);
    expect((await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/kunden/m-unbekannt"), deps)).status).toBe(404);
    expect((await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht?von=2026-02-30"), deps)).status).toBe(400);
    expect((await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht?von=2026-12-10&bis=2026-12-01"), deps)).status).toBe(400);
    expect((await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/export?format=xml"), deps)).status).toBe(400);
  });

  it("bereinigt PII/Prompts/Secrets in JSON und neutralisiert OWASP-Formeln im CSV-Export", async () => {
    const deps = mkDeps();
    const resUeb = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht"), deps);
    expect(resUeb.status).toBe(200);
    const txtUeb = await resUeb.text();
    for (const verboten of [
      "GEHEIM_PROMPT_NIE_AUSGEBEN",
      "GEHEIM_ANTWORT_NIE_AUSGEBEN",
      "Musterfrau",
      "GEHEIM_GESUNDHEIT",
      "geheim-projekt-xyz",
      SYNTH_API_KEY,
    ]) {
      expect(txtUeb).not.toContain(verboten);
    }
    expect(txtUeb).toContain("[ENTFERNT]");

    const resKunden = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/kunden?sort=kosten&richtung=desc"), deps);
    const txtKunden = await resKunden.text();
    expect(txtKunden).not.toContain("GEHEIM_KLARNAME");
    expect(txtKunden).not.toContain("geheim@example.invalid");

    const resCsv = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/export?format=csv&zeitraum=monat"), deps);
    expect(resCsv.status).toBe(200);
    expect(resCsv.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(resCsv.headers.get("content-disposition")).toContain("attachment;");
    expectSicherheitsHeader(resCsv);
    const csv = await resCsv.text();
    expect(csv).not.toContain("VERBOTEN_PROMPT");
    expect(csv).not.toContain(SYNTH_API_KEY);
    expect(csv).not.toContain(SYNTH_BEARER);
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain("'+1+1");
    expect(csv).toContain("'-cmd|calc");
    expect(csv).toContain("'@HYPERLINK(1)");
    expect(csv).toContain("'\t=1+1");
    expect(csv).toContain("'\r=2+2");

    expect(csvZelleSicher("=1+1")).toBe("'=1+1");
    expect(csvZelleSicher("+cmd")).toBe("'+cmd");
    expect(csvZelleSicher("-cmd")).toBe("'-cmd");
    expect(csvZelleSicher("@foo")).toBe("'@foo");
    expect(csvZelleSicher("\tfoo")).toBe("\"'\tfoo\"");
    expect(csvZelleSicher("\rfoo")).toBe("\"'\rfoo\"");
  });

  it("antwortet fail-closed mit 503 wenn ein Monitoring-Modul fehlt oder null ist", async () => {
    const deps = mkDeps({ monitoring: { ...mkMonitoringDeps(), verbrauchSpeicher: null } });
    const res = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht"), deps);
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("MODUL_NICHT_VERFUEGBAR");
    expectSicherheitsHeader(res);
  });

  it("maskiert und weist Geheimnismuster inkl. sk-[_-], ghp_, github_pat_, AKIA und AIza ab", async () => {
    const muster = [
      ["sk-proj", "-", "FakeKey0123456789abcdef"].join(""),
      ["sk-ant", "-", "FakeKey0123456789abcdef"].join(""),
      ["ghp", "_", "FakeToken0123456789abcdef"].join(""),
      ["github_pat", "_", "FakeToken0123456789abcdef"].join(""),
      ["AK", "IA", "0123456789ABCDEF"].join(""),
      ["AIza", "SyFakeTestKey0123456789abcdef"].join(""),
    ];
    for (const geheim of muster) {
      expect(csvZelleSicher(geheim), "csvZelleSicher").toBe("[ENTFERNT]");
    }
    expect(csvZelleSicher("ticket-2026-1234")).toBe("ticket-2026-1234");
    expect(csvZelleSicher("rechnung-2026-12")).toBe("rechnung-2026-12");

    const mon = mkMonitoringDeps();
    mon.verbrauchSpeicher.verbrauchsUebersichtLesen = vi.fn(async () => ({
      monat: "2026-12",
      notiz: muster.map((m, i) => `k${i}:${m}`).join(" "),
      einzel: Object.fromEntries(muster.map((m, i) => [`e${i}`, m])),
    }));
    mon.verbrauchSpeicher.verbrauchsExportLesen = vi.fn(async () => ({
      dateiname: "ki-kosten-2026-12.csv",
      zeilen: muster.map((m, i) => ({ mandantId: `m-0${i}`, hinweis: m, ref: "ticket-2026-1234" })),
    }));
    const deps = mkDeps({ monitoring: mon });

    const resUeb = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht"), deps);
    expect(resUeb.status).toBe(200);
    const txtUeb = await resUeb.text();
    const resCsv = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/export?format=csv&zeitraum=monat"), deps);
    expect(resCsv.status).toBe(200);
    const txtCsv = await resCsv.text();

    for (const geheim of muster) {
      expect(txtUeb, "json-uebersicht").not.toContain(geheim);
      expect(txtCsv, "csv-export").not.toContain(geheim);
      const resGut = await kiKostenBehandeln(
        mkAnfrage("/api/betreiber/ki-kosten/guthaben-stand", {
          methode: "POST",
          body: { restguthabenEuro: 60.5, stichtag: "2026-12-28", quelle: geheim, zweifaktor: "123456" },
        }),
        deps,
      );
      expect(resGut.status, "guthaben-quelle").toBe(400);
      expect((await resGut.json()).code).toBe("KI_KOSTEN_EINGABE");
    }
    expect(txtCsv).toContain("ticket-2026-1234");
    expect(deps.guthabenStatus.guthabenStandAktualisieren).not.toHaveBeenCalled();

    const resGutOk = await kiKostenBehandeln(
      mkAnfrage("/api/betreiber/ki-kosten/guthaben-stand", {
        methode: "POST",
        body: { restguthabenEuro: 60.5, stichtag: "2026-12-28", quelle: "ticket-2026-1234", zweifaktor: "123456" },
      }),
      deps,
    );
    expect(resGutOk.status).toBe(200);
  });
});

describe("ki-loeschkontrolle.mjs: zaehlerStandAusStore erhält kMonat und crTag", () => {
  it("übernimmt kMonat als kostenMonatMikroEuro und crTag als creditsTag sowie Legacy-Einträge", async () => {
    const hashA = "a".repeat(16);
    const hashB = "b".repeat(16);
    const hashC = "c".repeat(16);
    const store = {
      async get() {
        return {
          v: 2,
          betriebe: {
            [hashA]: { monat: "2026-12", tag: "2026-12-28", crMonat: 120, crTag: 15, kMonat: 485_000, aufrufe: 9 },
            [hashB]: { monat: "2026-12", tag: "2026-12-27", crMonat: 50, crTag: 12, kMonat: -100, aufrufe: 4 },
            [hashC]: { monat: "2026-12", credits: 30, aufrufe: 2 },
            badkey: { monat: "2026-12", crMonat: 1, aufrufe: 1 },
          },
        };
      },
    };
    const res = await zaehlerStandAusStore(store, "2026-12", "2026-12-28");
    expect(res.stand.betriebe[hashA]).toEqual({
      credits: 120,
      aufrufe: 9,
      kostenMonatMikroEuro: 485_000,
      creditsTag: 15,
    });
    // Negative Zwischensumme auf 0 gekappt, gestriger Tag liefert creditsTag 0
    expect(res.stand.betriebe[hashB]).toEqual({
      credits: 50,
      aufrufe: 4,
      kostenMonatMikroEuro: 0,
      creditsTag: 0,
    });
    expect(res.stand.betriebe[hashC]).toEqual({
      credits: 30,
      aufrufe: 2,
      kostenMonatMikroEuro: 0,
      creditsTag: 0,
    });
    expect(res.zaehlerStatus).toMatchObject({ status: "degradiert", monat: "2026-12", uebersprungen: 1 });
  });
});

describe("W-KI-05A L-03 & L-04: Post-KI 2FA- und Rollenprüfung", () => {
  let wurzel, laden, daten, schichtMod, kontoSchreiben, ablageSchluessel, B, schutz, loeschbuch, sitzungen, grenze;
  let seq = 0;
  const ENV_ALT = {};

  function envSetzen(key, wert) {
    if (!(key in ENV_ALT)) ENV_ALT[key] = process.env[key];
    if (wert === undefined) delete process.env[key]; else process.env[key] = wert;
  }

  function testMandant(id) {
    const am = "2026-12-01T08:00:00.000Z";
    const da = (did, start, ende, n) => ({
      id: did, kurz: did, name: `Dienst${did}`, start, ende, pause: 30,
      mindest: { mo_do: n, fr: n, sa: n, so: n },
    });
    return {
      id,
      name: `Haus ${id}`,
      bundesland: "HB",
      tarif: "enterprise",
      anker: "2026-01-05",
      zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
      einheiten: [{ id: "e1", name: "Gruppe 1", versatzTage: 0 }],
      personen: [
        { id: "lt", vorname: "Leit", nachname: "Test", rolle: "leitung", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p1", vorname: "Mita", nachname: "Eins", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p2", vorname: "Mita", nachname: "Zwei", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      qualifikationen: [],
      dienstarten: [da("F", "06:00", "14:00", 1), da("S", "14:00", "22:00", 1)],
      abweichungen: {
        "2026-12-28": { e1: { F: ["p1"], S: [] } },
      },
      abwesenheiten: [],
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        kiSteuerung: {
          betrieb: { an: true, am, vonRolle: "leitung" },
          funktionen: {
            F4: { an: true, am, vonRolle: "leitung" },
            F8: { an: true, am, vonRolle: "leitung" },
          },
          betriebsratFrage: { antwort: "nein", am, vonRolle: "leitung" },
        },
      },
    };
  }

  async function api(handler, pfad, { methode = "POST", body = {}, token, ctx = {} } = {}) {
    seq += 1;
    const kopf = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "content-type": "application/json",
      "x-forwarded-for": `10.77.0.${seq}`,
    };
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      body: JSON.stringify(body),
    }), ctx);
    let json = {};
    try { json = await res.json(); } catch { /* leer */ }
    return { status: res.status, json };
  }

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-wkim07-"));
    envSetzen("CENTRIC_DATEN", wurzel);
    envSetzen("CENTRIC_ABLAGE", "dateien");
    envSetzen("CENTRIC_PFEFFER", "w-kim-07-test-pfeffer-lang-genug-0123456789");
    envSetzen("CENTRIC_LEITSTAND_HINWEISE", "true");
    envSetzen("CENTRIC_KI_MODUS", "an");
    envSetzen("CENTRIC_KI_ANBIETER_LIVE", "ja");
    envSetzen("CENTRIC_KI_ANBIETER_SCHLUESSEL", "SYNTH-KEY-OHNE-ECHTWERT-0123456789abcdef");
    envSetzen("CENTRIC_GEMINI_ENDPUNKT", "vertex_gemini");
    envSetzen("CENTRIC_GEMINI_PROJEKT", "synth-test-projekt");
    envSetzen("CENTRIC_GEMINI_REGION", "europe-west3");
    envSetzen("CENTRIC_KI_AVV_DATUM", "2026-01-15");
    envSetzen("CENTRIC_KI_MONATSBUDGET_GESAMT", "10");
    envSetzen("CENTRIC_KI_NOTSCHALTER", undefined);
    envSetzen("CENTRIC_LOESCHBUCH", undefined);
    envSetzen("CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT", "1");
    vi.resetModules();
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    schutz = await import("../server/lib/schutz.mjs");
    loeschbuch = await import("../server/lib/loeschbuch.mjs");
    sitzungen = await import("../server/lib/sitzungen.mjs");
    grenze = await import("../server/lib/tarifzugriff.mjs");
    daten = (await import("../server/funktionen/daten.mjs")).default;
    schichtMod = await import("../server/funktionen/schichtmodell-analyse.mjs");
    schutz.GRENZEN.gutachten = { ...schutz.GRENZEN.gutachten, versuche: 100000 };
    schutz.GRENZEN.lesen = { ...schutz.GRENZEN.lesen, versuche: 100000 };
    loeschbuch.torLeeren?.();
    grenze.tarifCacheLeeren?.();
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(ENV_ALT)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    envSetzen("CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT", "1");
    envSetzen("CENTRIC_KI_MODUS", "an");
  });

  it("L-03: schichtmodell-analyse beendet Sitzung und gibt 401 bei post-KI rollenSitzungOhneFaktor", async () => {
    const raum = "kim07-l03";
    const m = testMandant("m-l03");
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Test" });
    const code = "L03A-B2C3-D4E5";
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: "Leitung L03", bestand: raum, rolle: "leitung", person: "lt", betrieb: 0, mandantId: m.id,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    // Vor dem KI-Aufruf ist 2FA-Pflicht für leitung noch aus -> Anmeldung klappt ohne zweifaktor
    envSetzen("CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT", "");
    const { token: tok } = await sitzungen.sitzungAnlegen({
      bestand: raum, rolle: "leitung", person: "lt", betrieb: 0, mandantId: m.id, zweifaktor: false,
    }, sitzungen.DAUER_STANDARD);
    const dispatcher = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => {
        // Während des KI-Laufs wird die 2FA-Pflicht für leitung aktiviert
        envSetzen("CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT", "1");
        return {
          ok: true,
          modus: "gemini_gateway",
          ergebnis: {
            status: "fertig",
            ergebnis: { text: "Schichtfolge ist am 2026-11-16 ausgewogen." },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          },
        };
      }),
    };
    const res = await api(schichtMod.default, "/api/schichtmodell-analyse", {
      token: tok,
      body: { stichtag: "2026-11-16" },
      ctx: { dispatcher },
    });
    expect(dispatcher.ausfuehren, JSON.stringify(res)).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(401);
    expect(res.json.zweifaktor).toBe("neu-anmelden");
    expect(await sitzungen.sitzungLesen(new Request(`http://${WIRT}/api/schichtmodell-analyse`, { headers: { authorization: `Bearer ${tok}` } }))).toBeNull();
  });

  it("L-04: F4-Leitungsbriefing gibt 403 statt 200 bei Role-Downgrade leitung -> planer während KI-Aufruf", async () => {
    const raum = "kim07-l04";
    const m = testMandant("m-l04");
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Test" });
    envSetzen("CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT", "");

    const { token: tok1 } = await sitzungen.sitzungAnlegen({
      bestand: raum, rolle: "leitung", person: "lt", betrieb: 0, mandantId: m.id, zweifaktor: false,
    }, sitzungen.DAUER_STANDARD);
    const downgrade = async () => {
      const g = await B.bestandLesen(laden(), raum);
      const neu = structuredClone(g.bestand);
      const person = neu.mandanten[0].personen.find((p) => p.id === "lt");
      person.rolle = "planer";
      await B.bestandSchreiben(laden(), raum, neu, { durch: "Downgrade" });
    };
    const dispMitEntwurf = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => {
        await downgrade();
        return {
          ok: true,
          modus: "gemini_gateway",
          ergebnis: {
            status: "fertig",
            ergebnis: { text: "Entwurf fuer die Leitung." },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          },
        };
      }),
    };
    const r1 = await api(daten, "/api/leitstand-hinweise", {
      token: tok1,
      body: { art: "briefing" },
      ctx: { dispatcher: dispMitEntwurf },
    });
    expect(dispMitEntwurf.ausfuehren, JSON.stringify(r1)).toHaveBeenCalledTimes(1);
    expect(r1.status).toBe(403);
    expect(r1.json.code).toBe("keine-berechtigung");

    // Zweiter Fall: Rolle wird zurück auf leitung gesetzt und fällt während KI-Call erneut auf planer (ohne KI-Entwurf)
    const g2 = await B.bestandLesen(laden(), raum);
    const reset = structuredClone(g2.bestand);
    reset.mandanten[0].personen.find((p) => p.id === "lt").rolle = "leitung";
    await B.bestandSchreiben(laden(), raum, reset, { durch: "Reset" });

    const { token: tok2 } = await sitzungen.sitzungAnlegen({
      bestand: raum, rolle: "leitung", person: "lt", betrieb: 0, mandantId: m.id, zweifaktor: false,
    }, sitzungen.DAUER_STANDARD);
    const dispNull = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => {
        await downgrade();
        return null;
      }),
    };
    const r2 = await api(daten, "/api/leitstand-hinweise", {
      token: tok2,
      body: { art: "briefing" },
      ctx: { dispatcher: dispNull },
    });
    expect(dispNull.ausfuehren).toHaveBeenCalledTimes(1);
    expect(r2.status).toBe(403);
    expect(r2.json.code).toBe("keine-berechtigung");
  });
});

describe("P0-2: Echtes server.mjs-Routing (längstes Präfix vor /api/*)", () => {
  it("leitet /api/betreiber/ki-kosten/* an ki-kosten.mjs statt daten.mjs weiter", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-p02-route-"));
    const dataDir = path.join(dir, "data");
    const zustandDir = path.join(dir, "zustand");
    await mkdir(dataDir, { recursive: true });
    await mkdir(zustandDir, { recursive: true });
    const port = await new Promise((resolve, reject) => {
      const s = net.createServer();
      s.unref();
      s.on("error", reject);
      s.listen(0, "127.0.0.1", () => {
        const a = s.address();
        s.close(() => resolve(typeof a === "object" && a ? a.port : 0));
      });
    });
    const basis = `http://127.0.0.1:${port}`;
    const pfeffer = randomBytes(24).toString("hex");
    const adminCode = "BETR-P02A-B3C4-D5E6";
    const env = {
      ...process.env,
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: String(port),
      CENTRIC_DATEN: dataDir,
      CENTRIC_ZUSTAND: zustandDir,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: pfeffer,
      CENTRIC_BETREIBER_CODE: adminCode,
      CENTRIC_MAIL_WEG: "aus",
      CENTRIC_AUFRAEUMEN: "aus",
      CENTRIC_KI_MODUS: "aus",
      CENTRIC_KI_ANBIETER_LIVE: "aus",
    };
    // Seed Betreiberkonto direkt in das isolierte dataDir
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const altDaten = process.env.CENTRIC_DATEN;
    const altAblage = process.env.CENTRIC_ABLAGE;
    const altPfeffer = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_DATEN = dataDir;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = pfeffer;
      await kontoSchreiben(getStore({ name: "centric", consistency: "strong" }), ablageSchluessel(adminCode), {
        name: "Betreiber P02", rolle: "betreiber", angelegt: "2026-01-01T00:00:00.000Z",
      });
    } finally {
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
      if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
    }

    const kind = spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "server.mjs")], {
      env, stdio: ["ignore", "pipe", "pipe"],
    });
    let srvLog = "";
    kind.stdout.on("data", (d) => { srvLog += d; });
    kind.stderr.on("data", (d) => { srvLog += d; });
    const ruf = (pfad, init = {}) => fetch(`${basis}${pfad}`, {
      ...init,
      headers: { origin: basis, "x-forwarded-for": "10.93.2.1", ...(init.headers || {}) },
    });
    try {
      let bereit = false;
      for (let i = 0; i < 60; i++) {
        try {
          const g = await fetch(`${basis}/gesund`);
          if (g.status === 200) { bereit = true; break; }
        } catch { /* warten */ }
        await new Promise((r) => setTimeout(r, 150));
      }
      expect(bereit, srvLog).toBe(true);

      // 1. Unangemeldet: 401 von ki-kosten.mjs (nicht 404 von daten.mjs)
      const rUnauth = await ruf("/api/betreiber/ki-kosten/uebersicht");
      expect(rUnauth.status).toBe(401);
      expect((await rUnauth.json()).fehler).toBe("Nicht angemeldet.");

      // 2. Betreiber-2FA einrichten und anmelden
      const beg = await ruf("/api/anmelden", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ zugangscode: adminCode, zweifaktorAktion: "beginnen" }),
      });
      expect(beg.status).toBe(200);
      const { geheimnis } = await beg.json();
      if (30_000 - (Date.now() % 30_000) < 6_000) await new Promise((r) => setTimeout(r, 6_200));
      let schritt = schrittZu(Date.now()) - 1;
      const totp = () => hotp(base32Dekodieren(geheimnis), ++schritt);
      const best = await ruf("/api/anmelden", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ zugangscode: adminCode, zweifaktorAktion: "bestaetigen", zweifaktor: totp() }),
      });
      expect(best.status).toBe(200);
      const login = await ruf("/api/anmelden", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ zugangscode: adminCode, zweifaktor: totp() }),
      });
      expect(login.status).toBe(200);
      const { token } = await login.json();
      const auth = { authorization: `Bearer ${token}` };

      // 3. Alle Hauptrouten unter /api/betreiber/ki-kosten/* landen in ki-kosten.mjs
      expect((await ruf("/api/betreiber/ki-kosten/uebersicht", { headers: auth })).status).toBe(200);
      expect((await ruf("/api/betreiber/ki-kosten/kunden", { headers: auth })).status).toBe(200);
      expect((await ruf("/api/betreiber/ki-kosten/export?format=csv", { headers: auth })).status).toBe(200);
      const rUnbek = await ruf("/api/betreiber/ki-kosten/unbekannt", { headers: auth });
      expect(rUnbek.status).toBe(404);
      expect((await rUnbek.json()).fehler).toBe("Unbekannter Pfad.");
    } finally {
      kind.kill("SIGTERM");
      await new Promise((r) => kind.once("exit", r));
      await rm(dir, { recursive: true, force: true });
    }
  }, 60000);
});

describe("W29-19 Security Additions: QA-Raum, 415/Content-Length/URL, importId-Bindung, 503 & hatSubstanz", () => {
  const mkMapStore = (entries = []) => {
    const map = new Map(entries);
    return {
      map,
      async get(k, opts) {
        if (!map.has(k)) return null;
        const v = map.get(k);
        return opts?.type === "json" ? structuredClone(v) : structuredClone(v);
      },
      async getMetadata(k) { return map.has(k) ? { etag: "1", metadata: { stand: 1 } } : null; },
      async getWithMetadata(k) { return map.has(k) ? { data: structuredClone(map.get(k)), etag: "1", metadata: { stand: 1 } } : null; },
      async setJSON(k, v) { map.set(k, structuredClone(v)); },
      async delete(k) { map.delete(k); },
      async list({ prefix = "" } = {}) {
        return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) };
      },
    };
  };

  it("QA-Raum: sperrt alle 3 POST-Routen mit 403 QA_RAUM_SCHREIBGESPERRT und filtert alle 4 GET-Routen streng auf (raum, mandantId) / betriebHash", async () => {
    const { erzeugeKiKostenDienst } = await import("../server/lib/intelligence/monitoring/ki-kosten-dienst.mjs");
    const { auditBetriebKennungFuer } = await import("../server/lib/intelligence/monitoring/kunden-zuordnung.mjs");
    const raumQa = "qa-abnahme";
    const raumFremd = "prod-fremd";
    const hashQa = auditBetriebKennungFuer(raumQa, 0);
    const hashFremd = auditBetriebKennungFuer(raumFremd, 0);
    const hauptStore = mkMapStore([
      [`kern:${raumQa}`, {
        version: 9,
        mandanten: [{ id: "m-dup", status: "aktiv", tarif: "basis", kategorie: "kunde", kiAktiv: true, pakete: ["intelligence"] }],
      }],
      [`kern:${raumFremd}`, {
        version: 9,
        mandanten: [
          { id: "m-dup", status: "aktiv", tarif: "max", kategorie: "kunde", kiAktiv: true, pakete: ["intelligence"] },
          { id: "m-fremd", status: "aktiv", tarif: "plus", kategorie: "kunde", kiAktiv: true, pakete: ["intelligence"] },
        ],
      }],
    ]);
    const mkEv = (id, mandantId, betriebHash, kostenIstMikro) => ({
      v: 1,
      vorgangId: `v-${id}`,
      aufrufId: `aufruf-${id}`,
      mandantId,
      betriebHash,
      vertragId: null,
      preisversion: "2026-12-24",
      tarifId: "intelligence",
      zusatzpaketeAnzahl: 0,
      kategorie: "kunde",
      funktionId: "F4",
      funktionCode: "F4",
      funktionTitel: "Leitungsbriefing",
      zeitpunktIso: "2026-12-28T10:00:00.000Z",
      datumBerlin: "2026-12-28",
      abrechnungsMonat: "2026-12",
      anbieter: "google_gemini",
      protokoll: "gemini_generate",
      modell: "gemini-3.5-flash-lite",
      modellVersion: null,
      stufe: 1,
      verarbeitungsArt: "synchron",
      tokens: {
        eingabeUncached: 100, cache: 0, toolUse: 0, eingabeGesamt: 100,
        ausgabeKandidaten: 50, thinking: 0, ausgabeGesamt: 50, gesamt: 150,
      },
      creditsReserviert: 1,
      creditsVerbraucht: 2,
      kostenReserviertMikro: kostenIstMikro,
      kostenIstMikro,
      kostenQuelle: "anbieter_usage",
      preisKatalogStand: "2026-12-28",
      wechselkursEuroJeUsd: 1.0,
      regionalFaktor: 1.0,
      status: "ok",
      httpStatus: 200,
      finishReason: "STOP",
      antwortzeitMs: 120,
      versuchNr: 1,
      wiederholungen: 0,
      abgleichStatus: "offen",
    });
    const kiStore = mkMapStore([
      ["ki:kosten:ev:2026-12:qa1", mkEv("qa1", "m-dup", hashQa, 100_000)],
      ["ki:kosten:ev:2026-12:fremd-dup", mkEv("fremd-dup", "m-dup", hashFremd, 500_000)],
      ["ki:kosten:ev:2026-12:fremd-only", mkEv("fremd-only", "m-fremd", auditBetriebKennungFuer(raumFremd, 1), 900_000)],
    ]);
    const dienst = erzeugeKiKostenDienst({ hauptStore });
    const deps = mkDeps({
      sitzung: { rolle: "betreiber", person: "qa-op", zweifaktor: true, seit: JETZT - 60_000, bestand: raumQa, demo: false },
      monitoring: dienst,
    });
    deps.sitzungStore = hauptStore;
    deps.kiStore = kiStore;
    deps.env = { ...deps.env, CENTRIC_QA_MODUS: "1" };

    // Alle 3 POST-Routen -> 403 QA_RAUM_SCHREIBGESPERRT
    for (const [pfad, body] of [
      ["/api/betreiber/ki-kosten/simulation", { zusatzKunden: 1 }],
      ["/api/betreiber/ki-kosten/google-import", { modus: "vorschau", format: "csv", csv: "sku,cost\na,1" }],
      ["/api/betreiber/ki-kosten/guthaben-stand", { restguthabenEuro: 10, quelle: "QA", zweifaktor: "123456" }],
    ]) {
      const res = await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body }), deps);
      expect(res.status, pfad).toBe(403);
      expect((await res.json()).code).toBe("QA_RAUM_SCHREIBGESPERRT");
    }

    // GET /uebersicht: nur QA-Raum-Ereignis (0.10 € statt 1.50 €)
    const rUeb = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht?zeitraum=monat"), deps);
    expect(rUeb.status).toBe(200);
    const ueb = await rUeb.json();
    expect(ueb.verbrauch.kostenIstMikro).toBe(100_000);
    expect(ueb.verbrauch.aufrufeGesamt).toBe(1);
    expect(ueb.googleSynchronisiert).toBe(false);

    // GET /kunden: kein m-fremd, nur m-dup aus qa-abnahme mit 1 Aufruf
    const rKunden = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/kunden?zeitraum=monat"), deps);
    expect(rKunden.status).toBe(200);
    const kl = await rKunden.json();
    expect(kl.kunden.map((k) => k.mandantId)).toEqual(["m-dup"]);
    expect(kl.kunden[0].aufrufe).toBe(1);
    expect(kl.kunden[0].kalkulierteKostenEuro).toBeCloseTo(0.1, 6);

    // GET /kunden/m-fremd -> 403 QA_RAUM_ZUGRIFF_VERWEIGERT
    const rFremd = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/kunden/m-fremd?zeitraum=monat"), deps);
    expect(rFremd.status).toBe(403);
    expect((await rFremd.json()).code).toBe("QA_RAUM_ZUGRIFF_VERWEIGERT");

    // GET /kunden/m-dup -> nur hashQa-Ereignis (nicht kollidierendes hashFremd!)
    const rDup = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/kunden/m-dup?zeitraum=monat"), deps);
    expect(rDup.status).toBe(200);
    const det = await rDup.json();
    expect(det.kunde.aufrufe).toBe(1);
    expect(det.kunde.kalkulierteKostenEuro).toBeCloseTo(0.1, 6);
    expect(Object.keys(det.nachBetriebHash)).toEqual([hashQa]);

    // GET /export: nur aufruf-qa1
    const rExp = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/export?format=csv&zeitraum=monat"), deps);
    expect(rExp.status).toBe(200);
    const csv = await rExp.text();
    expect(csv).toContain("aufruf-qa1");
    expect(csv).not.toContain("aufruf-fremd-dup");
    expect(csv).not.toContain("aufruf-fremd-only");
  });

  it("erzwingt Content-Type application/json (415), gültiges Content-Length (400), try/catch URL (400) & 503 bei fehlenden Modulen", async () => {
    const deps = mkDeps();
    const r415 = await kiKostenBehandeln(
      new Request(`http://${WIRT}/api/betreiber/ki-kosten/simulation`, {
        method: "POST",
        headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "text/plain" },
        body: JSON.stringify({ zusatzKunden: 1 }),
      }),
      deps,
    );
    expect(r415.status).toBe(415);

    const rLen = await kiKostenBehandeln(
      mkAnfrage("/api/betreiber/ki-kosten/simulation", {
        methode: "POST",
        extraKopf: { "content-length": "abc" },
        body: { zusatzKunden: 1 },
      }),
      deps,
    );
    expect(rLen.status).toBe(400);

    const rUrl = await kiKostenBehandeln({ url: "http://[::invalid", method: "GET", headers: new Headers() }, deps);
    expect(rUrl.status).toBe(400);

    const depsNoKunden = mkDeps({ monitoring: { ...mkMonitoringDeps(), kundenZuordnung: null } });
    const r503Ueb = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/uebersicht"), depsNoKunden);
    expect(r503Ueb.status).toBe(503);
    expect((await r503Ueb.json()).code).toBe("MODUL_NICHT_VERFUEGBAR");

    const r503Sim = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/simulation", { methode: "POST", body: { zusatzKunden: 1 } }), depsNoKunden);
    expect(r503Sim.status).toBe(503);
    expect((await r503Sim.json()).code).toBe("MODUL_NICHT_VERFUEGBAR");
  });

  it("erfordert nicht-leere serverseitig gebundene importId (TTL/Hash) bei google-import uebernehmen & erweitert hatSubstanz", async () => {
    const { erzeugeKiKostenDienst } = await import("../server/lib/intelligence/monitoring/ki-kosten-dienst.mjs");
    const kiStore = mkMapStore();
    const dienst = erzeugeKiKostenDienst();
    let now = JETZT;
    const deps = mkDeps({ monitoring: dienst });
    deps.kiStore = kiStore;
    deps.jetzt = () => now;

    const csv = [
      "Usage start time,Usage end time,Service description,SKU description,Currency,Cost,Credits",
      "2026-12-28T00:00:00-08:00,2026-12-28T01:00:00-08:00,Generative Language API,Gemini 3.5 Flash Lite Input,EUR,0.20,-0.05",
    ].join("\n");

    // Fehlendes / leeres importId -> 400 KI_KOSTEN_IMPORT_ID_FEHLT
    const rNoId = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/google-import", {
      methode: "POST",
      body: { modus: "uebernehmen", format: "csv", csv, vorschauBestaetigt: true, zweifaktor: "123456" },
    }), deps);
    expect(rNoId.status).toBe(400);
    expect((await rNoId.json()).code).toBe("KI_KOSTEN_IMPORT_ID_FEHLT");

    // Unbekannte importId ohne gespeicherte Vorschau -> 409 KI_KOSTEN_VORSCHAU_FEHLT
    const rNoPrev = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/google-import", {
      methode: "POST",
      body: { modus: "uebernehmen", importId: "gimp_deadbeef12345678", format: "csv", csv, vorschauBestaetigt: true, zweifaktor: "123456" },
    }), deps);
    expect(rNoPrev.status).toBe(409);
    expect((await rNoPrev.json()).code).toBe("KI_KOSTEN_VORSCHAU_FEHLT");

    // Vorschau erzeugt serverseitige Bindung
    const rPrev = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/google-import", {
      methode: "POST",
      body: { modus: "vorschau", format: "csv", csv },
    }), deps);
    expect(rPrev.status).toBe(200);
    const { importId } = await rPrev.json();

    // Veränderter CSV-Inhalt trotz alter importId -> 409 KI_KOSTEN_IMPORT_KONFLIKT
    const csvGeaendert = csv.replace("0.20", "0.99");
    const rHash = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/google-import", {
      methode: "POST",
      body: { modus: "uebernehmen", importId, format: "csv", csv: csvGeaendert, vorschauBestaetigt: true, zweifaktor: "123456" },
    }), deps);
    expect(rHash.status).toBe(409);
    expect((await rHash.json()).code).toBe("KI_KOSTEN_IMPORT_KONFLIKT");

    // Abgelaufene TTL (> 30 Min.) -> 409 KI_KOSTEN_VORSCHAU_ABGELAUFEN (bei frischer Sitzung)
    now = JETZT + 31 * 60_000;
    deps.sitzungPruefen = vi.fn(async () => ({
      sitzung: { rolle: "betreiber", person: "op-1", zweifaktor: true, seit: now - 60_000, demo: false },
    }));
    const rTtl = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/google-import", {
      methode: "POST",
      body: { modus: "uebernehmen", importId, format: "csv", csv, vorschauBestaetigt: true, zweifaktor: "123456" },
    }), deps);
    expect(rTtl.status).toBe(409);
    expect((await rTtl.json()).code).toBe("KI_KOSTEN_VORSCHAU_ABGELAUFEN");

    // P3 hatSubstanz: akzeptiert verbrauchBisherEuro, gcpGuthabenAnrechenbarEuro, reserviertAnderweitigEuro, projektObergrenzeEuro
    now = JETZT;
    deps.sitzungPruefen = vi.fn(async () => ({
      sitzung: { rolle: "betreiber", person: "op-1", zweifaktor: true, seit: now - 60_000, demo: false },
    }));
    for (const feld of ["verbrauchBisherEuro", "gcpGuthabenAnrechenbarEuro", "reserviertAnderweitigEuro", "projektObergrenzeEuro"]) {
      const rSub = await kiKostenBehandeln(mkAnfrage("/api/betreiber/ki-kosten/guthaben-stand", {
        methode: "POST",
        body: { [feld]: 10, quelle: "Cloud Billing", zweifaktor: "123456" },
      }), deps);
      expect(rSub.status, feld).toBe(200);
    }
  });
});
