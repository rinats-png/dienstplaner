/* ==========================================================================
   W29-03B / W29-19 — P2/P3 Security-Hardening Regressionstests

   Prüft gezielt:
   1. `istFremdSitzung` & Route-Wege: `s.support === true` → 403
   2. `kiFrischFrei`: post-KI `rollenSitzungOhneFaktor` → Sitzung beendet + 401;
      post-KI Tarif-Prüfung (`R16`) fail-closed → 404
   3. `ki-loeschkontrolle`: `qaBetreiberRaum` → 403 `QA_RAUM_VERWEIGERT`,
      `s.support === true` → 403, zukünftiges `s.seit` → 401,
      Content-Type `415`, Byte-Limit `413`, Array/`__proto__` `400`,
      defekte URL `400`
   4. `einladung-stapel`: unauthentifiziert `{}` → 401 (vor Aktionsprüfung)
   5. `governance`: `bestandLesenStreng` wirft bei beschädigtem Bestand (500 statt 403)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const HOST = "127.0.0.1:3000";
const ORIGIN = `http://${HOST}`;
const RAUM = "w29-03b-sec-p2";

let wurzel;
let getStore;
let fragendatenBehandeln;
let erklaererBehandeln;
let nachrichtenwerkstattBehandeln;
let ausfallvorschlagBehandeln;
let gutachtenBehandeln;
let planaenderungenBehandeln;
let governanceBehandeln;
let kiLoeschkontrolleBehandeln;
let uebersichtHandler;
let anfrageDokumentierenHandler;
let stapelHandler;
let istFremdSitzung;
let kiFrischFrei;
let mitKiHinweis;
let KI_HINWEIS_CODES;
let sitzungAnlegen;
let sitzungLesen;

const reqMit = (pfad, { method = "GET", token = null, body = undefined, headers = {} } = {}) => new Request(`${ORIGIN}${pfad}`, {
  method,
  headers: {
    host: HOST,
    ...(method !== "GET" ? { origin: ORIGIN } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...headers,
  },
  ...(body !== undefined ? { body } : {}),
});

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w29-03b-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  ({ fragendatenBehandeln } = await import("../server/funktionen/fragendaten.mjs"));
  ({ erklaererBehandeln } = await import("../server/funktionen/erklaerer.mjs"));
  ({ nachrichtenwerkstattBehandeln } = await import("../server/funktionen/nachrichtenwerkstatt.mjs"));
  ({ ausfallvorschlagBehandeln } = await import("../server/funktionen/ausfallvorschlag.mjs"));
  ({ gutachtenBehandeln } = await import("../server/funktionen/gutachten.mjs"));
  ({ planaenderungenBehandeln } = await import("../server/funktionen/planaenderungen.mjs"));
  ({ governanceBehandeln } = await import("../server/funktionen/governance.mjs"));
  ({ kiLoeschkontrolleBehandeln, uebersichtHandler, anfrageDokumentierenHandler } = await import("../server/funktionen/ki-loeschkontrolle.mjs"));
  stapelHandler = (await import("../server/funktionen/einladung-stapel.mjs")).default;
  ({ istFremdSitzung, kiFrischFrei, mitKiHinweis, KI_HINWEIS_CODES } = await import("../server/lib/intelligence/transport/ki-route-schutz.mjs"));
  ({ sitzungAnlegen, sitzungLesen } = await import("../server/lib/sitzungen.mjs"));
});

afterAll(async () => {
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  delete process.env.CENTRIC_QA_MODUS;
  delete process.env.CENTRIC_DATEN;
  delete process.env.CENTRIC_ABLAGE;
  delete process.env.CENTRIC_PFEFFER;
  await rm(wurzel, { recursive: true, force: true });
});

const FESTE_ZEIT = new Date("2026-12-29T08:00:00Z");

describe("W29-03B / W29-19 Security-Hardening", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FESTE_ZEIT);
  });

  afterEach(() => {
    vi.useRealTimers();
  });
  it("istFremdSitzung sperrt support und sonstige Sonderzugänge", () => {
    expect(istFremdSitzung({ rolle: "leitung" })).toBe(false);
    expect(istFremdSitzung({ rolle: "leitung", support: true })).toBe(true);
    expect(istFremdSitzung({ rolle: "leitung", demo: true })).toBe(true);
    expect(istFremdSitzung({ rolle: "leitung", nurSicherung: true })).toBe(true);
    expect(istFremdSitzung({ rolle: "leitung", intelligence: true })).toBe(true);
    expect(istFremdSitzung({ rolle: "leitung", platzhalter: true })).toBe(true);
  });

  it("s.support === true wird auf allen gehärteten Intelligence-/Governance-Routen mit 403 abgewiesen", async () => {
    const { token } = await sitzungAnlegen({
      rolle: "leitung",
      bestand: RAUM,
      mandantId: "m1",
      person: "p1",
      support: true,
      zweifaktor: true,
    });
    const r = [
      await fragendatenBehandeln(reqMit("/api/fragendaten/status", { token })),
      await erklaererBehandeln(reqMit("/api/erklaerer/status", { token })),
      await nachrichtenwerkstattBehandeln(reqMit("/api/nachrichtenwerkstatt/status", { token })),
      await ausfallvorschlagBehandeln(reqMit("/api/ausfallvorschlag/status", { token })),
      await gutachtenBehandeln(reqMit("/api/gutachten/status", { token })),
      await planaenderungenBehandeln(reqMit("/api/planaenderungen/status", { token })),
      await governanceBehandeln(reqMit("/api/governance", { token })),
    ];
    for (const res of r) {
      expect(res.status).toBe(403);
    }
  });

  it("kiFrischFrei beendet Sitzung ohne 2FA (401) bei Hochstufung auf Pflichtrolle", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    await store.setJSON(`bestand:${RAUM}`, {
      mandanten: [{
        id: "m1",
        name: "Synthetik",
        personen: [{ id: "p1", rolle: "leitung" }],
        einstellungen: { ki: { an: true, funktionen: { F6: true }, mitbestimmungGeklaert: true } },
      }],
    });
    const { token } = await sitzungAnlegen({
      rolle: "mitarbeiter",
      bestand: RAUM,
      mandantId: "m1",
      person: "p1",
      zweifaktor: false,
    });
    const ergebnis = await kiFrischFrei({
      store,
      s: { rolle: "mitarbeiter", bestand: RAUM, mandantId: "m1", person: "p1", zweifaktor: false },
      sitzungsToken: token,
      rollen: new Set(["leitung", "planer"]),
      funktionen: ["F6"],
      pfad: "/api/fragendaten",
      art: "lesen",
      tarifPruefen: false,
    });
    expect(ergebnis.ok).toBe(false);
    expect(ergebnis.response.status).toBe(401);
    const body = await ergebnis.response.json();
    expect(body.zweifaktor).toBe("neu-anmelden");
    expect(await sitzungLesen(token)).toBeNull();
  });

  it("kiFrischFrei weist fehlende Tarifberechtigung R16 im strikten Modus fail-closed mit 404 ab", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const raumTarif = "w29-03b-tarif";
    const am = "2026-12-29T07:00:00Z";
    await store.setJSON(`bestand:${raumTarif}`, {
      mandanten: [{
        id: "m1",
        name: "Basis-Test",
        personen: [{ id: "p1", rolle: "leitung" }],
        preisgestaltung: { tarif: "basis", module: {}, zusatzpakete: [] },
        einstellungen: {
          kiSteuerung: {
            betrieb: { an: true, am },
            funktionen: { F6: { an: true, am } },
            betriebsratFrage: { antwort: "nein", am, vonRolle: "leitung" },
          },
        },
      }],
    });
    const ohneTarif = await kiFrischFrei({
      store,
      s: { rolle: "leitung", bestand: raumTarif, mandantId: "m1", person: "p1", zweifaktor: true },
      rollen: new Set(["leitung", "planer"]),
      funktionen: ["F6"],
      pfad: "/api/fragendaten",
      art: "lesen",
      tarifPruefen: false,
    });
    expect(ohneTarif.ok).toBe(true);
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    try {
      const ergebnis = await kiFrischFrei({
        store,
        s: { rolle: "leitung", bestand: raumTarif, mandantId: "m1", person: "p1", zweifaktor: true },
        rollen: new Set(["leitung", "planer"]),
        funktionen: ["F6"],
        pfad: "/api/fragendaten",
        art: "lesen",
        tarifPruefen: true,
      });
      expect(ergebnis.ok).toBe(false);
      expect(ergebnis.response.status).toBe(404);
    } finally {
      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    }
  });

  it("Q-2: kiFrischFrei liefert Post-Call-Tarif-Sperre mit 403, Post-Call-Credit-Sperre mit 402/KI_KONTINGENT und mitKiHinweis filtert strikt", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const raumQ2 = "w29-03b-q2";
    const am = "2026-12-29T07:00:00Z";
    await store.setJSON(`bestand:${raumQ2}`, {
      mandanten: [{
        id: "m1",
        name: "Basis-Q2-Test",
        personen: [{ id: "p1", rolle: "leitung" }],
        preisgestaltung: { tarif: "basis", module: {}, zusatzpakete: [] },
        einstellungen: {
          kiSteuerung: {
            betrieb: { an: true, am },
            funktionen: { F6: { an: true, am } },
            betriebsratFrage: { antwort: "nein", am, vonRolle: "leitung" },
          },
        },
      }],
    });

    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    try {
      const tarifPost = await kiFrischFrei({
        store,
        s: { rolle: "leitung", bestand: raumQ2, mandantId: "m1", person: "p1", zweifaktor: true },
        rollen: new Set(["leitung", "planer"]),
        funktionen: ["F6"],
        pfad: "/api/fragendaten",
        art: "lesen",
        tarifPruefen: true,
        creditsPruefen: () => false,
      });
      expect(tarifPost.ok).toBe(false);
      expect(tarifPost.response.status).toBe(403);
      expect((await tarifPost.response.json()).code).toBe("TARIF_FUNKTION_NICHT_ENTHALTEN");
    } finally {
      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    }

    const creditPost = await kiFrischFrei({
      store,
      s: { rolle: "leitung", bestand: raumQ2, mandantId: "m1", person: "p1", zweifaktor: true },
      rollen: new Set(["leitung", "planer"]),
      funktionen: ["F6"],
      pfad: "/api/fragendaten",
      art: "lesen",
      tarifPruefen: false,
      creditsPruefen: () => true,
    });
    expect(creditPost.ok).toBe(false);
    expect(creditPost.response.status).toBe(402);
    expect(await creditPost.response.json()).toEqual({
      ok: false,
      code: "KI_KONTINGENT",
      fehler: "Das monatliche Credit-Kontingent ist ausgeschöpft.",
      kiStatus: "credits_erschoepft",
      hinweisCode: "credits_erschoepft",
    });

    expect(mitKiHinweis({ ok: false }, KI_HINWEIS_CODES.creditsErschoepft))
      .toEqual({ ok: false, kiStatus: "credits_erschoepft", hinweisCode: "credits_erschoepft" });
    expect(mitKiHinweis({ ok: false }, KI_HINWEIS_CODES.limitErreicht))
      .toEqual({ ok: false, kiStatus: "limit_erreicht", hinweisCode: "limit_erreicht" });
    expect(mitKiHinweis({ ok: false }, "unbekannt")).toEqual({ ok: false });
  });

  it("ki-loeschkontrolle: qaBetreiberRaum 403, s.support 403, zukünftiges seit 401, CT/Größe/JSON/__proto__/URL", async () => {
    const depsBasis = {
      bremsePruefen: false,
      betreiberFaktorFrischFn: async () => ({ aktiv: true }),
      dienst: {
        uebersicht: async () => ({ ok: true, eintraege: [], zusammenfassung: {} }),
        anfrageDokumentieren: async () => ({ ok: true }),
      },
    };

    const rQa = await uebersichtHandler(
      reqMit("/api/betreiber/ki-loeschkontrolle"),
      {
        ...depsBasis,
        env: { CENTRIC_QA_MODUS: "1" },
        sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", bestand: "qa-abnahme", zweifaktor: true, seit: Date.now() } }),
      },
    );
    expect(rQa.status).toBe(403);
    expect((await rQa.json()).code).toBe("QA_RAUM_VERWEIGERT");

    const rSupport = await uebersichtHandler(
      reqMit("/api/betreiber/ki-loeschkontrolle"),
      {
        ...depsBasis,
        sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", support: true, zweifaktor: true, seit: Date.now() } }),
      },
    );
    expect(rSupport.status).toBe(403);

    const rZukunft = await anfrageDokumentierenHandler(
      reqMit("/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      {
        ...depsBasis,
        sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true, seit: Date.now() + 60_000 } }),
      },
    );
    expect(rZukunft.status).toBe(401);
    expect((await rZukunft.json()).code).toBe("SITZUNG_NICHT_FRISCH");

    const frischDeps = {
      ...depsBasis,
      sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true, seit: Date.now() } }),
    };

    const rCt = await anfrageDokumentierenHandler(
      reqMit("/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "{}",
      }),
      frischDeps,
    );
    expect(rCt.status).toBe(415);

    const rGross = await anfrageDokumentierenHandler(
      reqMit("/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pad: "x".repeat(4200) }),
      }),
      frischDeps,
    );
    expect(rGross.status).toBe(413);

    const rArray = await anfrageDokumentierenHandler(
      reqMit("/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "[]",
      }),
      frischDeps,
    );
    expect(rArray.status).toBe(400);

    const rProto = await anfrageDokumentierenHandler(
      reqMit("/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '{"__proto__":{"admin":true}}',
      }),
      frischDeps,
    );
    expect(rProto.status).toBe(400);

    const rUrl = await kiLoeschkontrolleBehandeln({ url: "http://[::1", method: "GET", headers: new Headers() }, frischDeps);
    expect(rUrl.status).toBe(400);
  });

  it("einladung-stapel weist unauthentifiziertes {} mit 401 vor der Aktionsprüfung ab", async () => {
    const r = await stapelHandler(reqMit("/api/einladung/stapel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }));
    expect(r.status).toBe(401);
  });

  it("governance liest über bestandLesenStreng (fail-closed 503 bei defektem Bestand)", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const raumKaputt = "w29-03b-kaputt";
    await store.set(`bestand:${raumKaputt}`, "{kein-gueltiges-json");
    const { token } = await sitzungAnlegen({
      rolle: "leitung",
      bestand: raumKaputt,
      mandantId: "m1",
      person: "p1",
      zweifaktor: true,
    });
    const r = await governanceBehandeln(reqMit("/api/governance", { token }));
    expect(r.status).toBe(503);
  });

  it("s.support === true wird auf allen 15 nachgehärteten Endpunkten abgewiesen; mitbestimmung liest streng (503)", async () => {
    const vorherMb = process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW;
    const vorherQa = process.env.CENTRIC_QA_MODUS;
    const vorherKi = process.env.CENTRIC_KI_MODUS;
    process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = "true";
    process.env.CENTRIC_QA_MODUS = "1";
    process.env.CENTRIC_KI_MODUS = "an";
    try {
      const [
        branchenregelwerke,
        hilfe,
        { lagerwellenBehandeln },
        mitbestimmung,
        { personalansatzBehandeln },
        planhistorie,
        { planvorschlagErklaerungBehandeln },
        qaTestausgang,
        { regelErklaererBehandeln },
        { revierkontrolleBehandeln },
        rueckmeldung,
        { schichtmodellAnalyseBehandeln },
        tourenplan,
        { wechselschichtBehandeln },
        { zahlungsstatusBehandeln },
      ] = await Promise.all([
        import("../server/funktionen/branchenregelwerke.mjs"),
        import("../server/funktionen/hilfe.mjs"),
        import("../server/funktionen/lagerwellen.mjs"),
        import("../server/funktionen/mitbestimmung.mjs"),
        import("../server/funktionen/personalansatz.mjs"),
        import("../server/funktionen/planhistorie.mjs"),
        import("../server/funktionen/planvorschlag-erklaerung.mjs"),
        import("../server/funktionen/qa-testausgang.mjs"),
        import("../server/funktionen/regel-erklaerer.mjs"),
        import("../server/funktionen/revierkontrolle.mjs"),
        import("../server/funktionen/rueckmeldung.mjs"),
        import("../server/funktionen/schichtmodell-analyse.mjs"),
        import("../server/funktionen/tourenplan.mjs"),
        import("../server/funktionen/wechselschicht.mjs"),
        import("../server/funktionen/zahlungsstatus.mjs"),
      ]);
      const { token } = await sitzungAnlegen({
        rolle: "leitung",
        bestand: RAUM,
        mandantId: "m1",
        person: "p1",
        support: true,
        zweifaktor: true,
      });
      const { token: btSup } = await sitzungAnlegen({
        rolle: "betreiber",
        bestand: null,
        mandantId: null,
        person: null,
        support: true,
        zweifaktor: true,
      });
      const ergebnisse = [
        ["branchenregelwerke", await branchenregelwerke.default(reqMit("/api/branchenregelwerke", { token }))],
        ["lagerwellen", await lagerwellenBehandeln(reqMit("/api/lagerwellen", { token }))],
        ["mitbestimmung", await mitbestimmung.default(reqMit("/api/mitbestimmung", { token }))],
        ["personalansatz", await personalansatzBehandeln(reqMit("/api/personalansatz", { method: "POST", token, body: "{}" }), true)],
        ["planhistorie", await planhistorie.default(reqMit("/api/planhistorie", { token }))],
        ["planvorschlag-erklaerung", await planvorschlagErklaerungBehandeln(reqMit("/api/planvorschlag-erklaerung", { method: "POST", token, body: "{}" }), true)],
        ["qa-testausgang:leitung", await qaTestausgang.default(reqMit("/api/qa/testausgang", { token }))],
        ["qa-testausgang:betreiber", await qaTestausgang.default(reqMit("/api/qa/testausgang", { token: btSup }))],
        ["regel-erklaerer", await regelErklaererBehandeln(reqMit("/api/regel-uebersetzen", { method: "POST", token, body: "{}" }))],
        ["revierkontrolle", await revierkontrolleBehandeln(reqMit("/api/revierkontrolle", { token }))],
        ["rueckmeldung", await rueckmeldung.default(reqMit("/api/rueckmeldungen", { token }))],
        ["schichtmodell-analyse", await schichtmodellAnalyseBehandeln(reqMit("/api/schichtmodell-analyse", { method: "POST", token, body: "{}" }))],
        ["tourenplan", await tourenplan.default(reqMit("/api/tourenplan", { token }))],
        ["wechselschicht", await wechselschichtBehandeln(reqMit("/api/wechselschicht", { token }))],
        ["zahlungsstatus:leitung", await zahlungsstatusBehandeln(reqMit("/api/zahlungsstatus", { token }))],
        ["zahlungsstatus:betreiber", await zahlungsstatusBehandeln(reqMit("/api/zahlungsstatus", { token: btSup }))],
      ];
      for (const [name, res] of ergebnisse) {
        expect(res.status, name).toBe(403);
      }
      const hilfeStatus = await hilfe.default(reqMit("/api/hilfe/status", { token }));
      expect(hilfeStatus.status).toBe(200);
      expect((await hilfeStatus.json()).modell).toBe(false);

      const store = getStore({ name: "centric", consistency: "strong" });
      const raumKaputt = "sec-p2-mb-kaputt";
      await store.set(`bestand:${raumKaputt}`, "{kein-gueltiges-json");
      const { token: tokKaputt } = await sitzungAnlegen({
        rolle: "leitung",
        bestand: raumKaputt,
        mandantId: "m1",
        person: "p1",
        zweifaktor: true,
      });
      const rMb = await mitbestimmung.default(reqMit("/api/mitbestimmung", { method: "POST", token: tokKaputt, body: JSON.stringify({ aktion: "anlegen" }) }));
      expect(rMb.status).toBe(503);
    } finally {
      if (vorherMb === undefined) delete process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW;
      else process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = vorherMb;
      if (vorherQa === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = vorherQa;
      if (vorherKi === undefined) delete process.env.CENTRIC_KI_MODUS;
      else process.env.CENTRIC_KI_MODUS = vorherKi;
    }
  });
});
